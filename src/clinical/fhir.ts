import type { ClinicalProblem, CodeableConcept, Coding, ConditionTime, FhirImportOptions, FhirImportResult, Quantity } from './types.ts'

type JsonObject = Record<string, unknown>

interface PatientReference {
  id: string
  base?: string
}

const patientPath = /^Patient\/([A-Za-z0-9.-]{1,64})(?:\/_history\/[A-Za-z0-9.-]{1,64})?$/
const absolutePatientPath = /\/Patient\/([A-Za-z0-9.-]{1,64})(?:\/_history\/[A-Za-z0-9.-]{1,64})?$/
const resourceId = /^[A-Za-z0-9.-]{1,64}$/
const clinicalStatusSystem = 'http://terminology.hl7.org/CodeSystem/condition-clinical'
const verificationStatusSystem = 'http://terminology.hl7.org/CodeSystem/condition-ver-status'

function object(value: unknown): JsonObject | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : undefined
}

function string(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined
}

function items(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function coding(value: unknown): Coding[] {
  const raw = object(value)
  const code = string(raw?.code)
  if (!raw || !code) return []

  return [{
    code,
    system: string(raw.system),
    version: string(raw.version),
    display: string(raw.display),
    userSelected: typeof raw.userSelected === 'boolean' ? raw.userSelected : undefined,
  }]
}

function concept(value: unknown): CodeableConcept[] {
  const raw = object(value)
  if (!raw) return []

  const text = string(raw.text)
  const codings = items(raw.coding).flatMap(coding)
  return text || codings.length ? [{ text, codings }] : []
}

function status(value: CodeableConcept | undefined, system: string): string | undefined {
  const codes = new Set(value?.codings.filter((coding) => coding.system === system).map(({ code }) => code))
  return codes.size === 1 ? Array.from(codes)[0] : undefined
}

function quantity(input: unknown): Quantity | undefined {
  const value = object(input)
  if (!value) return undefined

  return {
    value: typeof value.value === 'number' && Number.isFinite(value.value) ? value.value : undefined,
    comparator: string(value.comparator),
    unit: string(value.unit),
    system: string(value.system),
    code: string(value.code),
  }
}

function conditionTime(resource: JsonObject, prefix: 'onset' | 'abatement'): ConditionTime | undefined {
  const dateTime = string(resource[`${prefix}DateTime`])
  if (dateTime) return { kind: 'dateTime', value: dateTime }

  const text = string(resource[`${prefix}String`])
  if (text) return { kind: 'string', value: text }

  const age = quantity(resource[`${prefix}Age`])
  if (age) return { kind: 'age', value: age }

  const period = object(resource[`${prefix}Period`])
  if (period) return { kind: 'period', value: { start: string(period.start), end: string(period.end) } }

  const range = object(resource[`${prefix}Range`])
  if (range) return { kind: 'range', value: { low: quantity(range.low), high: quantity(range.high) } }
}

function url(input: string, origin?: string): URL | undefined {
  try {
    const url = new URL(input, origin)
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash) {
      return url
    }
  } catch {
    return undefined
  }
}

function reference(value: string, aliases: Map<string, PatientReference>, issuer?: URL): PatientReference | undefined {
  const local = aliases.get(value)
  if (local) return local

  const relative = value.match(patientPath)
  if (relative) return { id: relative[1] }

  const absolute = url(value, value.startsWith('/') ? issuer?.origin : undefined)
  const path = absolute?.pathname.match(absolutePatientPath)
  if (absolute && path && path.index !== undefined) {
    return { id: path[1], base: absolute.origin + absolute.pathname.slice(0, path.index) }
  }
}

function condition(resource: JsonObject, source: 'fhir-file' | 'smart', index: number): ClinicalProblem {
  const [problemCode] = concept(resource.code)
  const codings = problemCode?.codings ?? []
  const [clinicalStatusConcept] = concept(resource.clinicalStatus)
  const [verificationStatusConcept] = concept(resource.verificationStatus)
  const sourceResourceId = string(resource.id)

  return {
    id: `${source}-${index + 1}`,
    sourceResourceId,
    label: problemCode?.text ?? codings.find((coding) => coding.userSelected)?.display ?? codings[0]?.display ?? codings[0]?.code ?? 'Unnamed problem',
    source,
    codings,
    bodySites: items(resource.bodySite).flatMap(concept),
    categories: items(resource.category).flatMap(concept),
    clinicalStatus: status(clinicalStatusConcept, clinicalStatusSystem),
    verificationStatus: status(verificationStatusConcept, verificationStatusSystem),
    clinicalStatusConcept,
    verificationStatusConcept,
    hasUnrecognizedModifiers: items(resource.modifierExtension).length > 0 || undefined,
    recordedDate: string(resource.recordedDate),
    onset: conditionTime(resource, 'onset'),
    abatement: conditionTime(resource, 'abatement'),
  }
}

export function importFhirConditions(value: unknown, options: FhirImportOptions = {}): FhirImportResult {
  const source = options.source ?? 'fhir-file'
  const root = object(value)
  const error = (message: string) => ({ problems: [], warnings: [], error: message })

  if (!root || (root.resourceType !== 'Condition' && root.resourceType !== 'Bundle')) {
    return error('Choose a FHIR R4 Condition or a Bundle containing Conditions.')
  }

  if (root.resourceType === 'Bundle' && root.entry !== undefined && !Array.isArray(root.entry)) {
    return error('The FHIR Bundle has an invalid entry list.')
  }

  if (source === 'smart' && (!options.patientId || !resourceId.test(options.patientId) || !options.issuer)) {
    return error('The SMART launch did not establish patient context.')
  }

  const issuer = options.issuer ? url(options.issuer) : undefined
  if (options.issuer && !issuer) return error('The FHIR base URL is invalid.')

  const entries = root.resourceType === 'Condition'
    ? [{ resource: root } as JsonObject]
    : items(root.entry).map(object).filter((entry) => entry !== undefined)
  const aliases = new Map<string, PatientReference>()
  const warnings: string[] = []

  for (const entry of entries) {
    const resource = object(entry.resource)
    const fullUrl = string(entry.fullUrl)
    const id = string(resource?.id)
    if (resource?.resourceType !== 'Patient' || !fullUrl?.startsWith('urn:uuid:') || !id || !resourceId.test(id)) continue

    if (aliases.has(fullUrl) && aliases.get(fullUrl)?.id !== id) return error('The Bundle has conflicting patient references.')
    aliases.set(fullUrl, { id })
  }

  const problems: ClinicalProblem[] = []
  const sourceIds = new Set<string>()
  let patientId = options.patientId
  let subjectBase = issuer ? issuer.href.replace(/\/+$/, '') : undefined
  let duplicateCount = 0
  let otherCount = 0

  for (const entry of entries) {
    const resource = object(entry.resource)
    if (resource?.resourceType !== 'Condition') {
      if (resource?.resourceType !== 'Patient') otherCount++
      continue
    }

    const subjectReference = string(object(resource.subject)?.reference)
    const subject = subjectReference && reference(subjectReference, aliases, issuer)
    if (!subject) return error('A Condition is missing a usable patient subject reference.')
    if ((patientId && subject.id !== patientId) || (subjectBase && subject.base && subject.base !== subjectBase)) {
      return error('The file contains a Condition for a different patient context.')
    }

    patientId ??= subject.id
    subjectBase ??= subject.base

    const problem = condition(resource, source, problems.length)
    if (problem.sourceResourceId && sourceIds.has(problem.sourceResourceId)) {
      duplicateCount++
      continue
    }

    if (problem.sourceResourceId) sourceIds.add(problem.sourceResourceId)
    problems.push(problem)
  }

  if (otherCount) warnings.push('The Bundle contains entries that are outside this Condition import.')
  if (duplicateCount) warnings.push('Duplicate Condition resource IDs were skipped.')
  return { problems, warnings }
}
