import { ANATOMY_MAPPINGS } from './anatomyMappings.ts'
import type { Placement } from './anatomyMappings.ts'
import { PATIENT_EDUCATION } from './patientEducation.ts'
import type { EducationEntry } from './patientEducation.ts'
import { CODE_SYSTEMS, TERMINOLOGY_RELEASE } from './terminology.ts'
import type { CatalogCode } from './terminology.ts'
import type { ClinicalProblem } from './types.ts'

export { ANATOMY_MAPPINGS, ANATOMY_REGIONS } from './anatomyMappings.ts'
export { PATIENT_EDUCATION } from './patientEducation.ts'
export { CODE_SYSTEMS, TERMINOLOGY_RELEASE } from './terminology.ts'

export interface CatalogEntry extends EducationEntry {
  code: string
  codeDisplay: string
  placement: Placement
}

const catalogCodes = Object.keys(TERMINOLOGY_RELEASE.entries) as CatalogCode[]

export const ICD10CM_CATALOG: CatalogEntry[] = catalogCodes.map((code) => ({
  code,
  codeDisplay: TERMINOLOGY_RELEASE.entries[code],
  ...PATIENT_EDUCATION.entries[code],
  placement: ANATOMY_MAPPINGS.entries[code],
}))

export const DEMO_PROBLEMS: ClinicalProblem[] = ICD10CM_CATALOG.map((entry) => ({
  id: `demo-${entry.code}`,
  label: entry.title,
  source: 'demo',
  codings: [{ system: CODE_SYSTEMS.icd10cm, version: TERMINOLOGY_RELEASE.version, code: entry.code, display: entry.codeDisplay }],
  bodySites: [],
}))

export const MUSCLE_CODE_EXAMPLES: ClinicalProblem[] = (['S46.311A', 'S46.312A', 'M76.61', 'M76.62', 'M79.10'] satisfies CatalogCode[])
  .map(code => DEMO_PROBLEMS.find(problem => problem.id === `demo-${code}`)!)

const tricepsExamples: ClinicalProblem[] = [
  { id: 'demo-left-triceps', label: 'Left triceps pain', source: 'demo', codings: [], bodySites: [] },
  { id: 'demo-right-triceps', label: 'Right triceps pain', source: 'demo', codings: [], bodySites: [] },
]

export const DEMO_CASES: { id: string; name: string; model: 'female' | 'male'; problems: ClinicalProblem[] }[] = [
  {
    id: 'female-reference',
    name: 'Female reference case',
    model: 'female',
    problems: ['M25.561', 'J45.909', 'D25.9', 'I10', 'E11.9']
      .map((code) => DEMO_PROBLEMS.find((problem) => problem.id === `demo-${code}`)!),
  },
  {
    id: 'male-reference',
    name: 'Male reference case',
    model: 'male',
    problems: ['M25.562', 'N18.31', 'N40.0', 'M25.569', 'Z00.00']
      .map((code) => DEMO_PROBLEMS.find((problem) => problem.id === `demo-${code}`)!),
  },
  {
    id: 'common-aches',
    name: 'Common aches',
    model: 'female',
    problems: [
      ...['R51.9', 'M79.10', 'M79.641', 'M79.642', 'M79.643']
        .map((code) => DEMO_PROBLEMS.find((problem) => problem.id === `demo-${code}`)!),
      ...tricepsExamples,
    ],
  },
  {
    id: 'knee-ligaments',
    name: 'Knee ligaments',
    model: 'female',
    problems: ['S83.511A', 'S83.512A']
      .map((code) => DEMO_PROBLEMS.find((problem) => problem.id === `demo-${code}`)!),
  },
]
