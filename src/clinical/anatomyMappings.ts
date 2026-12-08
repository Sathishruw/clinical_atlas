import type { CatalogCode } from './terminology.ts'
import type { AnatomyRegionId } from './types.ts'

export const ANATOMY_REGIONS: Record<AnatomyRegionId, string> = {
  'knee.right': 'Right knee',
  'knee.left': 'Left knee',
  'knee.unspecified': 'Knee, side unspecified',
  airways: 'Airways',
  kidneys: 'Kidneys',
  uterus: 'Uterus',
  prostate: 'Prostate',
  head: 'Head',
  'hand.right': 'Right hand',
  'hand.left': 'Left hand',
  'hand.unspecified': 'Hand, side unspecified',
  'acl.right': 'Right anterior cruciate ligament (ACL)',
  'acl.left': 'Left anterior cruciate ligament (ACL)',
  'triceps.left': 'Left triceps brachii',
  'triceps.right': 'Right triceps brachii',
  'achilles.left': 'Left Achilles tendon',
  'achilles.right': 'Right Achilles tendon',
}

export const pairedRegions = {
  knee: { right: 'knee.right', left: 'knee.left' },
  hand: { right: 'hand.right', left: 'hand.left' },
  ACL: { right: 'acl.right', left: 'acl.left' },
  triceps: { right: 'triceps.right', left: 'triceps.left' },
  'Achilles tendon': { right: 'achilles.right', left: 'achilles.left' },
} as const satisfies Record<string, { right: AnatomyRegionId; left: AnatomyRegionId }>

export type Placement =
  | { kind: 'mapped'; region: AnatomyRegionId; summary: string }
  | { kind: 'ambiguous'; pairedRegion?: keyof typeof pairedRegions; summary: string }
  | { kind: 'systemic' | 'non-anatomic'; summary: string }

export const ANATOMY_MAPPINGS = {
  version: '1.4.0',
  entries: {
    'M25.561': { kind: 'mapped', region: 'knee.right', summary: 'The supplied problem identifies the right knee.' },
    'M25.562': { kind: 'mapped', region: 'knee.left', summary: 'The supplied problem identifies the left knee.' },
    'M25.569': { kind: 'ambiguous', pairedRegion: 'knee', summary: 'The knee is identified, but the side was not specified.' },
    'J45.909': { kind: 'mapped', region: 'airways', summary: 'The highlighted respiratory region provides context for the airways affected by asthma.' },
    'N18.31': { kind: 'mapped', region: 'kidneys', summary: 'The kidney system is displayed as anatomical context.' },
    I10: { kind: 'systemic', summary: 'This condition involves the circulatory system and has no single site to highlight.' },
    'E11.9': { kind: 'systemic', summary: 'This condition affects how the body regulates blood sugar and has no single site to highlight.' },
    'Z00.00': { kind: 'non-anatomic', summary: 'This code describes a reason for a visit, so no body region is highlighted.' },
    'D25.9': { kind: 'mapped', region: 'uterus', summary: 'The uterus is highlighted. The supplied problem does not specify a position within it.' },
    'N40.0': { kind: 'mapped', region: 'prostate', summary: 'The prostate is highlighted at its anatomical location.' },
    'M79.10': { kind: 'ambiguous', summary: 'The symptom identifies muscle pain. A muscle or body region was not specified.' },
    'R51.9': { kind: 'mapped', region: 'head', summary: 'The general head region is shown. This symptom does not specify a structure or cause.' },
    'M79.641': { kind: 'mapped', region: 'hand.right', summary: 'The supplied problem identifies the right hand.' },
    'M79.642': { kind: 'mapped', region: 'hand.left', summary: 'The supplied problem identifies the left hand.' },
    'M79.643': { kind: 'ambiguous', pairedRegion: 'hand', summary: 'The hand is identified, but the side was not specified.' },
    'S83.511A': { kind: 'mapped', region: 'acl.right', summary: 'The recorded sprain refers to the right ACL. The highlight shows its location on the reference model.' },
    'S83.512A': { kind: 'mapped', region: 'acl.left', summary: 'The recorded sprain refers to the left ACL. The highlight shows its location on the reference model.' },
    'S46.311A': { kind: 'mapped', region: 'triceps.right', summary: 'The right triceps is shown as an anatomical reference. The code covers muscle, fascia and tendon in that region.' },
    'S46.312A': { kind: 'mapped', region: 'triceps.left', summary: 'The left triceps is shown as an anatomical reference. The code covers muscle, fascia and tendon in that region.' },
    'M76.61': { kind: 'mapped', region: 'achilles.right', summary: 'The code identifies the right Achilles tendon.' },
    'M76.62': { kind: 'mapped', region: 'achilles.left', summary: 'The code identifies the left Achilles tendon.' },
  } satisfies Record<CatalogCode, Placement>,
} as const
