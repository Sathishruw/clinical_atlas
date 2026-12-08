export const CODE_SYSTEMS = {
  icd10cm: 'http://hl7.org/fhir/sid/icd-10-cm',
  snomed: 'http://snomed.info/sct',
} as const

export const TERMINOLOGY_RELEASE = {
  label: 'FY 2027 ICD-10-CM',
  version: '2027',
  effectiveDate: '2026-10-01',
  sourceUrl: 'https://www.cdc.gov/nchs/icd/icd-10-cm/files.html',
  entries: {
    'M25.561': 'Pain in right knee',
    'M25.562': 'Pain in left knee',
    'M25.569': 'Pain in unspecified knee',
    'J45.909': 'Unspecified asthma, uncomplicated',
    'N18.31': 'Chronic kidney disease, stage 3a',
    I10: 'Essential (primary) hypertension',
    'E11.9': 'Type 2 diabetes mellitus without complications',
    'Z00.00': 'Encounter for general adult medical examination without abnormal findings',
    'D25.9': 'Leiomyoma of uterus, unspecified',
    'N40.0': 'Benign prostatic hyperplasia without lower urinary tract symptoms',
    'M79.10': 'Myalgia, unspecified site',
    'R51.9': 'Headache, unspecified',
    'M79.641': 'Pain in right hand',
    'M79.642': 'Pain in left hand',
    'M79.643': 'Pain in unspecified hand',
    'S83.511A': 'Sprain of anterior cruciate ligament of right knee, initial encounter',
    'S83.512A': 'Sprain of anterior cruciate ligament of left knee, initial encounter',
    'S46.311A': 'Strain of muscle, fascia and tendon of triceps, right arm, initial encounter',
    'S46.312A': 'Strain of muscle, fascia and tendon of triceps, left arm, initial encounter',
    'M76.61': 'Achilles tendinitis, right leg',
    'M76.62': 'Achilles tendinitis, left leg',
  },
} as const

export type CatalogCode = keyof typeof TERMINOLOGY_RELEASE.entries
