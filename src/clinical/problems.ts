import { CODE_SYSTEMS, ICD10CM_CATALOG, PATIENT_EDUCATION, TERMINOLOGY_RELEASE } from './catalog.ts'
import type { CatalogEntry } from './catalog.ts'
import { pairedRegions } from './anatomyMappings.ts'
import type { AnatomyRegionId, ClinicalProblem, CodeableConcept, ResolvedProblem } from './types.ts'

const codePattern = '[A-Z][0-9][A-Z0-9](?:\\.?[A-Z0-9]{1,4})?'
const entireCode = new RegExp(`^${codePattern}$`, 'i')
const codeThenLabel = new RegExp(`^(${codePattern})(?:\\s*[:;,–—-]\\s*|\\s+)(.+)$`, 'i')
const labelThenCode = new RegExp(`^(.+?)\\s+\\((${codePattern})\\)$`, 'i')

const icd10cmSystems = new Set([
  CODE_SYSTEMS.icd10cm,
  'https://hl7.org/fhir/sid/icd-10-cm',
  'http://terminology.hl7.org/CodeSystem/icd10CM',
  'urn:oid:2.16.840.1.113883.6.90',
])

const currentVersions = new Set<string>([
  TERMINOLOGY_RELEASE.version,
  TERMINOLOGY_RELEASE.effectiveDate,
  'FY2027',
  'FY 2027',
])

const activeStatuses = new Set(['active', 'recurrence', 'relapse'])
const historicalStatuses = new Set(['inactive', 'remission', 'resolved'])

const normalizeLabel = (label: string) => label.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const entriesByCode = new Map(ICD10CM_CATALOG.map((entry) => [entry.code, entry]))
const entriesByLabel = new Map(ICD10CM_CATALOG.flatMap((entry) => (
  [entry.title, entry.codeDisplay, ...entry.aliases].map((label) => [normalizeLabel(label), entry] as const)
)))

const tricepsPain = /^(?:(left|right) )?triceps?(?: brachii)?(?: muscle)? (?:pain|aches?)$/
const painInTriceps = /^(?:pain|aches?) (?:in|of) (?:the )?(?:(left|right) )?triceps?(?: brachii)?(?: muscle)?$/
const tricepsBodySite = /^(?:structure of (?:the )?)?(left|right) triceps?(?: brachii)?(?: muscle)?(?: structure)?$/
const achillesBodySite = /^(?:structure of (?:the )?)?(left|right) (?:achilles|calcaneal) tendon(?: structure)?$/
const tricepsPainMatch = (label: string) => tricepsPain.exec(label) ?? painInTriceps.exec(label)

function placeTricepsPain(result: ResolvedProblem, imported: boolean): ResolvedProblem | undefined {
  const { problem } = result
  const labels = [problem.label, ...problem.codings.flatMap(({ display }) => display ?? [])]
  const matchedLabels = labels.map(normalizeLabel).map(tricepsPainMatch).filter(match => match !== null)
  const matchedSites = imported ? problem.bodySites.flatMap(({ text }) => {
    const side = text && tricepsBodySite.exec(normalizeLabel(text))?.[1]
    return side ? [side] : []
  }) : []
  if (imported ? !matchedSites.length : !matchedLabels.length) return undefined

  const sides = new Set([...matchedSites, ...matchedLabels.map(match => match[1]).filter(Boolean)])
  const base = { ...result, ...PATIENT_EDUCATION.named.triceps, title: 'Triceps pain' }
  if (sides.size > 1) {
    return { ...base, visualStatus: 'conflict', visualMessage: 'The supplied details disagree about which triceps to show.' }
  }

  const [side] = sides
  if (side !== 'left' && side !== 'right') {
    return { ...base, visualStatus: 'ambiguous', visualMessage: 'The symptom identifies the triceps. The side is unspecified.' }
  }

  return {
    ...base,
    title: side === 'left' ? 'Left triceps pain' : 'Right triceps pain',
    visualStatus: 'mapped',
    visualMessage: `The supplied location identifies the ${side} triceps.`,
    regions: [`triceps.${side}`],
  }
}

// Restrict sided refinements to explicit body-site terms and known SNOMED CT body structures.
const bodySitesByCode = new Map<string, AnatomyRegionId>([
  ['6757004', 'knee.right'],
  ['82169009', 'knee.left'],
  ['72696002', 'knee.unspecified'],
  ['49076000', 'knee.unspecified'],
  ['78791008', 'hand.right'],
  ['85151006', 'hand.left'],
  ['85562004', 'hand.unspecified'],
])

type BodySiteRegion = AnatomyRegionId | 'arm.right' | 'arm.left' | 'leg.right' | 'leg.left'

const bodySitesByLabel = new Map<string, BodySiteRegion>([
  ['right knee', 'knee.right'],
  ['right knee joint', 'knee.right'],
  ['structure of right knee region', 'knee.right'],
  ['left knee', 'knee.left'],
  ['left knee joint', 'knee.left'],
  ['structure of left knee region', 'knee.left'],
  ['knee', 'knee.unspecified'],
  ['knee joint', 'knee.unspecified'],
  ['knee region structure', 'knee.unspecified'],
  ['right hand', 'hand.right'],
  ['structure of right hand', 'hand.right'],
  ['structure of right hand body structure', 'hand.right'],
  ['left hand', 'hand.left'],
  ['structure of left hand', 'hand.left'],
  ['structure of left hand body structure', 'hand.left'],
  ['hand', 'hand.unspecified'],
  ['hand structure', 'hand.unspecified'],
  ['right acl', 'acl.right'],
  ['right anterior cruciate ligament', 'acl.right'],
  ['left acl', 'acl.left'],
  ['left anterior cruciate ligament', 'acl.left'],
  ['right arm', 'arm.right'],
  ['right upper arm', 'arm.right'],
  ['left arm', 'arm.left'],
  ['left upper arm', 'arm.left'],
  ['right leg', 'leg.right'],
  ['right lower leg', 'leg.right'],
  ['left leg', 'leg.left'],
  ['left lower leg', 'leg.left'],
])

const enclosingPairedSites: Partial<Record<AnatomyRegionId, BodySiteRegion>> = {
  'acl.right': 'knee.right',
  'acl.left': 'knee.left',
  'triceps.right': 'arm.right',
  'triceps.left': 'arm.left',
  'achilles.right': 'leg.right',
  'achilles.left': 'leg.left',
}

export function normalizeIcd10cmCode(input: string): string | undefined {
  const code = input.trim().toUpperCase()
  if (!entireCode.test(code)) return undefined

  const unpunctuated = code.replace('.', '')
  return unpunctuated.length <= 3 ? unpunctuated : `${unpunctuated.slice(0, 3)}.${unpunctuated.slice(3)}`
}

export function parseProblemLines(input: string): ClinicalProblem[] {
  const lines = input.split(/[\r\n;]+/).map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()).filter(Boolean)

  return lines.flatMap((line) => {
    const tokens = line.split(/[,\s]+/).filter(Boolean)
    const values = tokens.every((token) => entireCode.test(token)) ? tokens : [line]

    return values.map((value) => {
      const prefix = value.match(codeThenLabel)
      const suffix = value.match(labelThenCode)
      const code = entireCode.test(value) ? value : prefix?.[1] ?? suffix?.[2]
      const label = prefix?.[2] ?? suffix?.[1] ?? value

      return {
        id: `manual-${globalThis.crypto.randomUUID()}`,
        label: label.trim(),
        source: 'manual',
        codings: code ? [{ system: CODE_SYSTEMS.icd10cm, code, display: label === code ? undefined : label.trim() }] : [],
        bodySites: [],
      }
    })
  })
}

function labeledBodySite(text: string): BodySiteRegion | undefined {
  const label = normalizeLabel(text)
  const triceps = tricepsBodySite.exec(label)?.[1]
  if (triceps === 'left' || triceps === 'right') return `triceps.${triceps}`
  const achilles = achillesBodySite.exec(label)?.[1]
  if (achilles === 'left' || achilles === 'right') return `achilles.${achilles}`
  return bodySitesByLabel.get(label)
}

function matchedBodySites(bodySites: CodeableConcept[]): Set<BodySiteRegion> {
  const matches = new Set<BodySiteRegion>()

  for (const bodySite of bodySites) {
    for (const coding of bodySite.codings) {
      if (coding.system !== CODE_SYSTEMS.snomed) continue

      const region = bodySitesByCode.get(coding.code)
      if (region) matches.add(region)
    }

    const region = bodySite.text && labeledBodySite(bodySite.text)
    if (region) matches.add(region)
  }

  return matches
}

function byExactCode(problem: ClinicalProblem) {
  const icdCodings = problem.codings.filter(({ system }) => system && icd10cmSystems.has(system))
  const codes = new Set(icdCodings.map(({ code }) => normalizeIcd10cmCode(code) ?? code))
  const [code] = codes
  const hasSupportedVersion = icdCodings.some(({ version }) => !version || currentVersions.has(version.toUpperCase()))

  return {
    code,
    conflicted: codes.size > 1,
    entry: code && hasSupportedVersion ? entriesByCode.get(code) : undefined,
    unsupportedVersion: Boolean(code && !hasSupportedVersion),
  }
}

function placeEntry(result: ResolvedProblem, entry: CatalogEntry): ResolvedProblem {
  const { placement } = entry

  if (placement.kind === 'mapped') {
    const pair = Object.entries(pairedRegions).find(([, { right, left }]) => placement.region === right || placement.region === left)
    if (pair) {
      const [bodyPart, { right, left }] = pair
      const opposite = placement.region === right ? left : right
      const oppositeSide = opposite === left ? 'left' : 'right'
      const labels = [result.problem.label, ...result.problem.codings.flatMap(({ display }) => display ?? [])]
      const conflictingLabel = labels.some((label) => {
        const normalized = normalizeLabel(label)
        if (bodyPart === 'triceps' && tricepsPainMatch(normalized)?.[1] === oppositeSide) return true
        const entry = entriesByLabel.get(normalized)
        return entry?.placement.kind === 'mapped' && entry.placement.region === opposite
      })
      const sites = matchedBodySites(result.problem.bodySites)
      const enclosingSite = enclosingPairedSites[opposite]
      if (sites.has(opposite) || (enclosingSite && sites.has(enclosingSite)) || conflictingLabel) {
        return { ...result, visualStatus: 'conflict', visualMessage: `The supplied details disagree about which ${bodyPart} to show.` }
      }
    }

    return { ...result, visualStatus: placement.kind, visualMessage: placement.summary, regions: [placement.region] }
  }

  if (placement.kind === 'ambiguous' && placement.pairedRegion) {
    const bodyPart = placement.pairedRegion
    const { right, left } = pairedRegions[bodyPart]
    const bodySites = matchedBodySites(result.problem.bodySites)
    const matchesRight = bodySites.has(right)
    const matchesLeft = bodySites.has(left)

    if (matchesRight && matchesLeft) {
      return { ...result, visualStatus: 'conflict', visualMessage: `More than one side was recorded for this unspecified ${bodyPart} problem.` }
    }

    if (matchesRight || matchesLeft) {
      return {
        ...result,
        visualStatus: 'mapped',
        visualMessage: `The recorded body site identifies the ${matchesRight ? 'right' : 'left'} ${bodyPart}.`,
        regions: [matchesRight ? right : left],
      }
    }
  }

  return { ...result, visualStatus: placement.kind, visualMessage: placement.summary }
}

export function resolveProblem(problem: ClinicalProblem): ResolvedProblem {
  const exact = byExactCode(problem)
  const imported = problem.source === 'fhir-file' || problem.source === 'smart'
  const entry = exact.conflicted ? undefined : exact.entry ?? (problem.codings.length === 0 ? entriesByLabel.get(normalizeLabel(problem.label)) : undefined)
  const result: ResolvedProblem = {
    problem,
    title: entry?.title ?? problem.label,
    code: exact.conflicted ? undefined : exact.code ?? problem.codings[0]?.code,
    codeDisplay: exact.entry && !exact.conflicted ? exact.entry.codeDisplay : problem.codings[0]?.display,
    explanation: entry?.explanation,
    educationUrl: entry?.educationUrl,
    visualStatus: 'unmapped',
    visualMessage: 'No reviewed anatomical mapping is available for this problem.',
    regions: [],
  }

  if (exact.conflicted) {
    return { ...result, visualStatus: 'conflict', visualMessage: 'This record contains more than one ICD-10-CM code for the same problem.' }
  }

  if (imported) {
    if (problem.hasUnrecognizedModifiers) {
      return { ...result, visualStatus: 'unverified', visualMessage: 'The source record includes clinical modifiers this viewer cannot interpret.' }
    }

    if (problem.verificationStatus === 'entered-in-error' || problem.verificationStatus === 'refuted') {
      return { ...result, visualStatus: 'unverified', visualMessage: 'The record marks this problem as entered in error or refuted.' }
    }

    if (problem.abatement || (problem.clinicalStatus && historicalStatuses.has(problem.clinicalStatus))) {
      return { ...result, visualStatus: 'historical', visualMessage: 'The source record identifies this as a historical problem.' }
    }

    if (problem.verificationStatus !== 'confirmed' || !problem.clinicalStatus || !activeStatuses.has(problem.clinicalStatus)) {
      return { ...result, visualStatus: 'unverified', visualMessage: 'The source record does not establish a confirmed, active problem.' }
    }
  }

  if (exact.unsupportedVersion) {
    return { ...result, visualMessage: `This release is outside the ${TERMINOLOGY_RELEASE.label} atlas catalog.` }
  }

  if (entry?.code === 'M79.10' || (!imported && !problem.codings.length)) {
    const triceps = placeTricepsPain(result, imported)
    if (triceps) return triceps
  }

  return entry ? placeEntry(result, entry) : result
}
