export type AnatomyRegionId =
  | 'knee.right'
  | 'knee.left'
  | 'knee.unspecified'
  | 'airways'
  | 'kidneys'
  | 'uterus'
  | 'prostate'
  | 'head'
  | 'hand.right'
  | 'hand.left'
  | 'hand.unspecified'
  | 'acl.right'
  | 'acl.left'
  | 'triceps.left'
  | 'triceps.right'
  | 'achilles.left'
  | 'achilles.right'

export type ProblemSource = 'demo' | 'manual' | 'fhir-file' | 'smart'

export interface Coding {
  system?: string
  version?: string
  code: string
  display?: string
  userSelected?: boolean
}

export interface CodeableConcept {
  text?: string
  codings: Coding[]
}

export interface Quantity {
  value?: number
  comparator?: string
  unit?: string
  system?: string
  code?: string
}

export type ConditionTime =
  | { kind: 'dateTime' | 'string'; value: string }
  | { kind: 'age'; value: Quantity }
  | { kind: 'period'; value: { start?: string; end?: string } }
  | { kind: 'range'; value: { low?: Quantity; high?: Quantity } }

export interface ClinicalProblem {
  id: string
  label: string
  source: ProblemSource
  sourceResourceId?: string
  codings: Coding[]
  bodySites: CodeableConcept[]
  categories?: CodeableConcept[]
  clinicalStatus?: string
  verificationStatus?: string
  clinicalStatusConcept?: CodeableConcept
  verificationStatusConcept?: CodeableConcept
  hasUnrecognizedModifiers?: boolean
  recordedDate?: string
  onset?: ConditionTime
  abatement?: ConditionTime
}

export type VisualStatus =
  | 'mapped'
  | 'ambiguous'
  | 'systemic'
  | 'non-anatomic'
  | 'unverified'
  | 'historical'
  | 'conflict'
  | 'unmapped'

export interface ResolvedProblem {
  problem: ClinicalProblem
  title: string
  code?: string
  codeDisplay?: string
  explanation?: string
  educationUrl?: string
  visualStatus: VisualStatus
  visualMessage: string
  regions: AnatomyRegionId[]
}

export interface FhirImportOptions {
  patientId?: string
  issuer?: string
  source?: 'fhir-file' | 'smart'
}

export interface FhirImportResult {
  problems: ClinicalProblem[]
  warnings: string[]
  error?: string
}
