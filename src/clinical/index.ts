export { ANATOMY_MAPPINGS, ANATOMY_REGIONS, CODE_SYSTEMS, DEMO_CASES, DEMO_PROBLEMS, ICD10CM_CATALOG, MUSCLE_CODE_EXAMPLES, PATIENT_EDUCATION, TERMINOLOGY_RELEASE } from './catalog.ts'
export { importFhirConditions } from './fhir.ts'
export { normalizeIcd10cmCode, parseProblemLines, resolveProblem } from './problems.ts'
export type { AnatomyRegionId, ClinicalProblem, CodeableConcept, Coding, ConditionTime, FhirImportOptions, FhirImportResult, ProblemSource, Quantity, ResolvedProblem, VisualStatus } from './types.ts'
