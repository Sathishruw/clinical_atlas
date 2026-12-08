import { describe, expect, it } from 'vitest'
import { ANATOMY_MAPPINGS, CODE_SYSTEMS, DEMO_CASES, DEMO_PROBLEMS, ICD10CM_CATALOG, MUSCLE_CODE_EXAMPLES, PATIENT_EDUCATION, TERMINOLOGY_RELEASE, importFhirConditions, parseProblemLines, resolveProblem } from './index.ts'

const clinicalSystem = 'http://terminology.hl7.org/CodeSystem/condition-clinical'
const verificationSystem = 'http://terminology.hl7.org/CodeSystem/condition-ver-status'
const status = (system: string, code: string) => ({ coding: [{ system, code }] })

function condition(changes: Record<string, unknown> = {}) {
  return {
    resourceType: 'Condition',
    id: 'knee-problem',
    subject: { reference: 'Patient/example' },
    code: { coding: [{ system: CODE_SYSTEMS.icd10cm, code: 'M25.561' }] },
    clinicalStatus: status(clinicalSystem, 'active'),
    verificationStatus: status(verificationSystem, 'confirmed'),
    ...changes,
  }
}

function bundle(...resources: unknown[]) {
  return { resourceType: 'Bundle', type: 'collection', entry: resources.map((resource) => ({ resource })) }
}

describe('Curated terminology', () => {
  it('combines independently versioned ICD-10-CM, anatomy, and patient education datasets', () => {
    expect(TERMINOLOGY_RELEASE).toMatchObject({ version: '2027', effectiveDate: '2026-10-01' })
    expect(ANATOMY_MAPPINGS.version).toMatch(/^\d+\.\d+\.\d+$/)
    expect(PATIENT_EDUCATION.version).toMatch(/^\d+\.\d+\.\d+$/)
    expect(ICD10CM_CATALOG).toEqual(Object.entries(TERMINOLOGY_RELEASE.entries).map(([rawCode, codeDisplay]) => {
      const code = rawCode as keyof typeof TERMINOLOGY_RELEASE.entries
      return { code, codeDisplay, placement: ANATOMY_MAPPINGS.entries[code], ...PATIENT_EDUCATION.entries[code] }
    }))
  })

  it('exercises mapped, systemic, unspecified, and encounter distinctions across the synthetic cases', () => {
    expect(DEMO_PROBLEMS).toHaveLength(21)
    expect(new Set(DEMO_CASES.flatMap(({ problems }) => problems.filter(({ codings }) => codings.length > 0).map(({ id }) => id))).size).toBe(17)
    expect(DEMO_CASES[0].id).toBe('female-reference')
    const commonAches = DEMO_CASES.find(({ id }) => id === 'common-aches')?.problems ?? []
    expect(commonAches).toHaveLength(7)
    expect(commonAches.slice(-2).map(resolveProblem).map(({ code, regions }) => [code, regions])).toEqual([
      [undefined, ['triceps.left']], [undefined, ['triceps.right']],
    ])
    expect(DEMO_CASES.find(({ id }) => id === 'knee-ligaments')?.problems.map(({ codings }) => codings[0].code)).toEqual(['S83.511A', 'S83.512A'])
    expect(Object.fromEntries(DEMO_PROBLEMS.map(resolveProblem).map((result) => [result.code, [result.visualStatus, result.regions]]))).toEqual({
      'M25.561': ['mapped', ['knee.right']],
      'M25.562': ['mapped', ['knee.left']],
      'M25.569': ['ambiguous', []],
      'J45.909': ['mapped', ['airways']],
      'N18.31': ['mapped', ['kidneys']],
      I10: ['systemic', []],
      'E11.9': ['systemic', []],
      'Z00.00': ['non-anatomic', []],
      'D25.9': ['mapped', ['uterus']],
      'N40.0': ['mapped', ['prostate']],
      'M79.10': ['ambiguous', []],
      'R51.9': ['mapped', ['head']],
      'M79.641': ['mapped', ['hand.right']],
      'M79.642': ['mapped', ['hand.left']],
      'M79.643': ['ambiguous', []],
      'S83.511A': ['mapped', ['acl.right']],
      'S83.512A': ['mapped', ['acl.left']],
      'S46.311A': ['mapped', ['triceps.right']],
      'S46.312A': ['mapped', ['triceps.left']],
      'M76.61': ['mapped', ['achilles.right']],
      'M76.62': ['mapped', ['achilles.left']],
    })
  })

  it('matches common symptom names without assigning an ICD-10-CM code or guessing a body site', () => {
    const symptoms = parseProblemLines('muscle pain\n muscle ache\nmyalgia\nhead aches\nleft hand pain\nhand pain')
    const results = symptoms.map(resolveProblem)

    expect(results.map(({ visualStatus, regions }) => [visualStatus, regions])).toEqual([
      ['ambiguous', []], ['ambiguous', []], ['ambiguous', []], ['mapped', ['head']], ['mapped', ['hand.left']], ['ambiguous', []],
    ])
    expect(results.every(({ code, educationUrl }) => code === undefined && educationUrl?.startsWith('https://medlineplus.gov/'))).toBe(true)
  })

  it('accepts mixed pasted codes and problem labels without assigning codes to free text', () => {
    const input = '1. m25561, j45.909\n• CKD\nE11.9 – Diabetes\nA chart label without a curated match\nUnknown (A00.0)'
    const problems = parseProblemLines(input)
    const result = problems.map(resolveProblem)

    expect(problems).toHaveLength(6)
    expect(problems[0].codings[0].code).toBe('m25561')
    expect(result[0]).toMatchObject({ code: 'M25.561', regions: ['knee.right'] })
    expect(result[1]).toMatchObject({ code: 'J45.909', regions: ['airways'] })
    expect(result[2]).toMatchObject({ code: undefined, regions: ['kidneys'] })
    expect(result[3]).toMatchObject({ code: 'E11.9', visualStatus: 'systemic' })
    expect(result[4]).toMatchObject({ title: 'A chart label without a curated match', visualStatus: 'unmapped' })
    expect(result[5]).toMatchObject({ code: 'A00.0', title: 'Unknown', visualStatus: 'unmapped' })
    expect(new Set(problems.map(({ id }) => id)).size).toBe(problems.length)
    expect(resolveProblem(parseProblemLines('Left knee pain (M25.561)')[0])).toMatchObject({ visualStatus: 'conflict', regions: [] })
  })

  it('recognizes exact triceps symptoms with explicit laterality and leaves plain text uncoded', () => {
    const input = 'Left triceps pain\nPain in the right triceps\nLeft triceps brachii muscle ache\nTriceps pain\nM79.10: Pain in right triceps brachii muscle\nPossible pain in the left triceps\nM79.18: Left triceps pain'
    const results = parseProblemLines(input).map(resolveProblem)

    expect(results.map(({ code, visualStatus, regions }) => [code, visualStatus, regions])).toEqual([
      [undefined, 'mapped', ['triceps.left']],
      [undefined, 'mapped', ['triceps.right']],
      [undefined, 'mapped', ['triceps.left']],
      [undefined, 'ambiguous', []],
      ['M79.10', 'mapped', ['triceps.right']],
      [undefined, 'unmapped', []],
      ['M79.18', 'unmapped', []],
    ])
  })

  it('provides sided triceps and Achilles code examples and a nonlocalized myalgia example', () => {
    expect(MUSCLE_CODE_EXAMPLES.map(resolveProblem).map(({ code, regions }) => [code, regions])).toEqual([
      ['S46.311A', ['triceps.right']], ['S46.312A', ['triceps.left']],
      ['M76.61', ['achilles.right']], ['M76.62', ['achilles.left']], ['M79.10', []],
    ])
    expect(parseProblemLines('s46311a M7662').map(resolveProblem).map(({ regions }) => regions)).toEqual([['triceps.right'], ['achilles.left']])
    expect(resolveProblem(parseProblemLines('Left Achilles tendonitis')[0])).toMatchObject({ code: undefined, visualStatus: 'mapped', regions: ['achilles.left'] })
    expect(resolveProblem(parseProblemLines('Triceps strain')[0])).toMatchObject({ code: undefined, visualStatus: 'unmapped', regions: [] })
    expect(resolveProblem(parseProblemLines('M76.60')[0])).toMatchObject({ visualStatus: 'unmapped', regions: [] })
    expect(resolveProblem(parseProblemLines('Left triceps pain (S46.311A)')[0])).toMatchObject({ visualStatus: 'conflict', regions: [] })
    expect(resolveProblem(parseProblemLines('Achilles tendinitis, left leg (M76.61)')[0])).toMatchObject({ visualStatus: 'conflict', regions: [] })
  })
})

describe('FHIR R4 Condition import', () => {
  it('preserves chart labels, alternate codings, sites, statuses, and dates', () => {
    const code = {
      text: 'Documented knee pain',
      coding: [
        { system: CODE_SYSTEMS.snomed, code: '123456', display: 'External term' },
        { system: CODE_SYSTEMS.icd10cm, version: '2027', code: 'M25.561', display: 'Original display', userSelected: true },
      ],
    }
    const bodySite = { text: 'Right knee', coding: [{ system: CODE_SYSTEMS.snomed, code: '6757004' }] }
    const { problems, error } = importFhirConditions(condition({ code, bodySite: [bodySite], onsetAge: { value: 50, unit: 'years' }, recordedDate: '2026-11-25' }))

    expect(error).toBeUndefined()
    expect(problems[0]).toMatchObject({
      label: 'Documented knee pain', sourceResourceId: 'knee-problem', codings: code.coding,
      bodySites: [{ text: 'Right knee', codings: bodySite.coding }], clinicalStatus: 'active',
      verificationStatus: 'confirmed', onset: { kind: 'age', value: { value: 50, unit: 'years' } }, recordedDate: '2026-11-25',
    })
    expect(resolveProblem(problems[0])).toMatchObject({ code: 'M25.561', regions: ['knee.right'] })
  })

  it('refines an unspecified knee only from explicit location and suppresses contradictory laterality', () => {
    const code = { coding: [{ system: CODE_SYSTEMS.icd10cm, code: 'M25.569' }] }
    const knownLeftSite = [{ coding: [{ system: CODE_SYSTEMS.snomed, code: '82169009' }] }]
    const { problems } = importFhirConditions(bundle(
      condition({ code, bodySite: knownLeftSite }),
      condition({ id: 'conflict', bodySite: knownLeftSite }),
      condition({ id: 'free-text-side', code, bodySite: [{ text: 'Possible right or left knee' }] }),
    ))

    expect(problems.map(resolveProblem).map(({ visualStatus, regions }) => [visualStatus, regions])).toEqual([
      ['mapped', ['knee.left']], ['conflict', []], ['ambiguous', []],
    ])
  })

  it('requires an exact compatible body site when refining unspecified hand pain', () => {
    const code = (value: string) => ({ coding: [{ system: CODE_SYSTEMS.icd10cm, code: value }] })
    const { problems } = importFhirConditions(bundle(
      condition({ id: 'hand-right', code: code('M79.643'), bodySite: [{ coding: [{ system: CODE_SYSTEMS.snomed, code: '78791008' }] }] }),
      condition({ id: 'hand-left', code: code('M79.643'), bodySite: [{ text: 'Left hand' }] }),
      condition({ id: 'hand-conflict', code: code('M79.642'), bodySite: [{ text: 'Right hand' }] }),
      condition({ id: 'hand-approximate', code: code('M79.643'), bodySite: [{ text: 'Possibly left hand' }] }),
      condition({ id: 'hand-paired', code: code('M79.643'), bodySite: [{ text: 'Right hand' }, { text: 'Left hand' }] }),
      condition({ id: 'myalgia', code: code('M79.10'), bodySite: [{ text: 'Right hand' }] }),
    ))

    expect(problems.map(resolveProblem).map(({ visualStatus, regions }) => [visualStatus, regions])).toEqual([
      ['mapped', ['hand.right']], ['mapped', ['hand.left']], ['conflict', []], ['ambiguous', []], ['conflict', []], ['ambiguous', []],
    ])
    expect(resolveProblem(parseProblemLines('Left hand pain (M79.641)')[0])).toMatchObject({ visualStatus: 'conflict', regions: [] })
  })

  it('uses confirmed ACL injury codes for one side without inferring the ligament from generic pain or an unspecified site', () => {
    const code = (value: string) => ({ coding: [{ system: CODE_SYSTEMS.icd10cm, code: value }] })
    const { problems } = importFhirConditions(bundle(
      condition({ id: 'right-acl', code: code('S83511a'), bodySite: [{ text: 'Right knee' }] }),
      condition({ id: 'left-acl', code: code('S83.512A') }),
      condition({ id: 'wrong-knee', code: code('S83.511A'), bodySite: [{ text: 'Left knee' }] }),
      condition({ id: 'wrong-ligament', code: code('S83.512A'), bodySite: [{ text: 'Right anterior cruciate ligament' }] }),
      condition({ id: 'unspecified-acl', code: code('S83.519A') }),
    ))

    expect(problems.map(resolveProblem).map(({ visualStatus, regions }) => [visualStatus, regions])).toEqual([
      ['mapped', ['acl.right']], ['mapped', ['acl.left']], ['conflict', []], ['conflict', []], ['unmapped', []],
    ])
    expect(resolveProblem(parseProblemLines('Right knee pain')[0]).regions).toEqual(['knee.right'])
    expect(resolveProblem(parseProblemLines('ACL injury')[0]).regions).toEqual([])
  })

  it('suppresses sided muscle or tendon highlights with a contradictory imported anatomical site', () => {
    const code = (value: string) => ({ coding: [{ system: CODE_SYSTEMS.icd10cm, code: value }] })
    const { problems } = importFhirConditions(bundle(
      condition({ id: 'right-triceps', code: code('S46.311A'), bodySite: [{ text: 'Right upper arm' }] }),
      condition({ id: 'wrong-arm', code: code('S46.311A'), bodySite: [{ text: 'Left upper arm' }] }),
      condition({ id: 'wrong-triceps', code: code('S46.311A'), bodySite: [{ text: 'Structure of the left triceps brachii muscle' }] }),
      condition({ id: 'left-achilles', code: code('M76.62'), bodySite: [{ text: 'Left calcaneal tendon' }] }),
      condition({ id: 'wrong-leg', code: code('M76.62'), bodySite: [{ text: 'Right lower leg' }] }),
      condition({ id: 'wrong-achilles', code: code('M76.62'), bodySite: [{ text: 'Right Achilles tendon' }] }),
    ))

    expect(problems.map(resolveProblem).map(({ visualStatus, regions }) => [visualStatus, regions])).toEqual([
      ['mapped', ['triceps.right']], ['conflict', []], ['conflict', []],
      ['mapped', ['achilles.left']], ['conflict', []], ['conflict', []],
    ])
  })

  it('refines confirmed active myalgia to the triceps only with an exact FHIR BodySite.text', () => {
    const code = { coding: [{ system: CODE_SYSTEMS.icd10cm, code: 'M79.10' }] }
    const options = [
      condition({ id: 'left-triceps', code, bodySite: [{ text: 'Left triceps brachii' }] }),
      condition({ id: 'right-triceps', code, bodySite: [{ text: 'Structure of the right triceps brachii muscle' }] }),
      condition({ id: 'both', code, bodySite: [{ text: 'Left triceps' }, { text: 'Right triceps' }] }),
      condition({ id: 'contradictory-display', code: { ...code, text: 'Right triceps pain' }, bodySite: [{ text: 'Left triceps' }] }),
      condition({ id: 'nonspecific', code, bodySite: [{ text: 'Triceps' }, { text: 'Left arm' }] }),
      condition({ id: 'label-only', code: { ...code, text: 'Left triceps pain' } }),
      condition({ id: 'provisional-triceps', code, bodySite: [{ text: 'Left triceps' }], verificationStatus: status(verificationSystem, 'provisional') }),
    ]
    const { problems } = importFhirConditions(bundle(...options))
    expect(problems.map(resolveProblem).map(({ visualStatus, regions }) => [visualStatus, regions])).toEqual([
      ['mapped', ['triceps.left']], ['mapped', ['triceps.right']], ['conflict', []], ['conflict', []],
      ['ambiguous', []], ['ambiguous', []], ['unverified', []],
    ])
  })

  it('retains historic and unverified records without active highlights', () => {
    const { problems } = importFhirConditions(bundle(
      condition({ verificationStatus: undefined }),
      condition({ id: 'provisional', verificationStatus: status(verificationSystem, 'provisional') }),
      condition({ id: 'refuted', verificationStatus: status(verificationSystem, 'refuted') }),
      condition({ id: 'resolved', clinicalStatus: status(clinicalSystem, 'resolved'), abatementPeriod: { start: '2025' } }),
      condition({ id: 'modified', modifierExtension: [{ url: 'https://example.test/unknown' }] }),
    ))

    expect(problems.map(resolveProblem).map(({ visualStatus, regions }) => [visualStatus, regions])).toEqual([
      ['unverified', []], ['unverified', []], ['unverified', []], ['historical', []], ['unverified', []],
    ])
    expect(problems[3].abatement).toMatchObject({ kind: 'period', value: { start: '2025' } })
  })

  it('rejects mixed subjects, malformed imports, and absolute references outside a SMART launch base', () => {
    const source = { source: 'smart' as const, patientId: 'example', issuer: 'https://ehr.example.test/fhir/r4/' }
    const wrongId = condition({ subject: { reference: 'Patient/another' } })
    const wrongBase = condition({ subject: { reference: 'https://ehr.example.test/other/Patient/example' } })
    const correctBase = condition({ subject: { reference: '/fhir/r4/Patient/example/_history/v1' } })

    for (const result of [
      importFhirConditions(bundle(condition(), wrongId)),
      importFhirConditions(wrongBase, source),
      importFhirConditions(condition({ subject: { reference: '/Patient/example' } }), source),
      importFhirConditions(condition({ subject: undefined }), source),
      importFhirConditions({ resourceType: 'Bundle', entry: {} }),
    ]) {
      expect(result.error).toBeTruthy()
      expect(result.problems).toEqual([])
    }
    expect(importFhirConditions(correctBase, source).problems).toHaveLength(1)
    expect(importFhirConditions(bundle()).error).toBeUndefined()
  })

  it('handles URN subject references and safely deduplicates repeated Condition resources', () => {
    const fullUrl = 'urn:uuid:example-patient'
    const record = { resource: condition({ subject: { reference: fullUrl } }) }
    const imported = importFhirConditions({
      resourceType: 'Bundle', type: 'collection',
      entry: [{ fullUrl, resource: { resourceType: 'Patient', id: 'example' } }, record, record],
    })

    expect(imported.error).toBeUndefined()
    expect(imported.problems).toHaveLength(1)
    expect(imported.warnings).toHaveLength(1)
  })

  it('does not borrow current-release overlays for explicit unsupported versions or disagreeing code alternatives', () => {
    const coding = { system: CODE_SYSTEMS.icd10cm, code: 'M25.561', version: '2000' }
    const { problems } = importFhirConditions(bundle(
      condition({ code: { coding: [coding] } }),
      condition({ id: 'multiple-codes', code: { coding: [coding, { ...coding, code: 'M25.562' }] } }),
    ))

    expect(problems.map(resolveProblem).map(({ visualStatus, regions }) => [visualStatus, regions])).toEqual([
      ['unmapped', []], ['conflict', []],
    ])
  })
})
