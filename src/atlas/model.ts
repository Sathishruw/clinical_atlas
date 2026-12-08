import type { AnatomyRegionId } from '../clinical/index.ts'

export type BodyModel = 'male' | 'female'
export type Vector = [number, number, number]
export type Bounds = { min: Vector; max: Vector }

export interface AnatomySource {
  name: string
  release: string
  license: string
  licenseUrl: string
  url: string
  note?: string
  noticeUrl?: string
}

export interface Structure {
  id: string
  label: string
  layer: string
  nodeName: string
  parentId?: string
  concept?: string
  laterality?: 'left' | 'right'
  tissue?: string
  aliases?: string[]
  source?: AnatomySource
  studyId?: string
  bounds: Bounds
}

export interface AnatomyModel {
  label: string
  layers: Record<string, { url: string; bytes: number; sha256: string }>
  structures: Structure[]
  onlyListedMeshes?: boolean
  cameraBounds?: Bounds
}

export interface AnatomyManifest {
  schemaVersion: 1
  source: AnatomySource
  models: Record<BodyModel, AnatomyModel>
}

export interface AnatomySupplement {
  schemaVersion: 1
  source: AnatomySource
  models: Partial<Record<BodyModel, AnatomyModel>>
}

export interface AnatomyStudy {
  id: string
  label: string
  model: AnatomyModel
  caption: string
}

export const BONE_STUDY_ID = 'full-skeleton'
export const ORGAN_STUDY_ID = 'internal-organs'
export const MUSCLE_STUDY_ID = 'muscle-body'
export const JOINT_STUDY_ID = 'joints'
export const CLINICAL_LIMBS_LAYER = 'clinical-limbs'
export const CLINICAL_ARM_BONES_LAYER = 'clinical-arm-bones'
export const DEFAULT_SKIN_OPACITY = 0.5

export function isBodyRegionLayer(id: string) {
  return id === 'body-regions' || id === CLINICAL_LIMBS_LAYER
}

export const ANATOMY_VIEWS = [
  { query: 'bones', id: BONE_STUDY_ID, label: 'Bones' },
  { query: 'organs', id: ORGAN_STUDY_ID, label: 'Internal organs' },
  { query: 'muscles', id: MUSCLE_STUDY_ID, label: 'Muscles' },
  { query: 'joints', id: JOINT_STUDY_ID, label: 'Joints & ligaments' },
] as const

export type AnatomyViewId = typeof ANATOMY_VIEWS[number]['id']

export const JOINTS = [
  { id: 'whole-body', label: 'Whole body' }, { id: 'shoulder', label: 'Shoulder' }, { id: 'elbow', label: 'Elbow' }, { id: 'wrist', label: 'Wrist and forearm' },
  { id: 'spine', label: 'Spine' }, { id: 'hip', label: 'Hip' }, { id: 'knee', label: 'Knee' }, { id: 'ankle', label: 'Ankle' },
] as const
export type JointRegion = typeof JOINTS[number]['id']
export type Side = 'left' | 'right'
export type JointReference = 'atlas' | 'mri'

export interface JointStudy extends AnatomyStudy {
  region: JointRegion
  side?: Side
  paired: boolean
  notice: string
  reference: JointReference
}

const ORGAN_LAYERS = new Set(['cardiopulmonary', 'digestive', 'urinary', 'nervous', 'vascular', 'lymphatic', 'reproductive'])
export const PATIENT_ATLAS_SYSTEMS: { id: 'skin' | 'bones' | 'muscles' | 'organs'; label: string; layers: string[] }[] = [
  { id: 'skin', label: 'Skin', layers: ['surface'] },
  { id: 'bones', label: 'Bones', layers: ['skeletal', CLINICAL_ARM_BONES_LAYER, 'ankle-foot'] },
  { id: 'muscles', label: 'Muscles', layers: ['muscular'] },
  { id: 'organs', label: 'Organs', layers: [...ORGAN_LAYERS] },
]

export function initialStudyId(search: string) {
  const params = new URLSearchParams(search)
  const view = params.get('view')
  if (view === 'overview' || params.has('smart')) return undefined
  return ANATOMY_VIEWS.find(preset => preset.query === view)?.id
}

export function initialJoint(search: string) {
  const params = new URLSearchParams(search)
  const region = JOINTS.find(joint => joint.id === params.get('joint'))?.id ?? 'elbow'
  const side: Side = params.get('side') === 'left' ? 'left' : 'right'
  const reference: JointReference = params.get('reference') === 'mri' ? 'mri' : 'atlas'
  return { region, side, reference }
}

function makeStudy(id: string, label: string, caption: string, model: AnatomyModel, source: AnatomySource): AnatomyStudy {
  const structures = model.structures.map(structure => ({ ...structure, studyId: id, source: structure.source ?? source }))
  return { id, label, caption, model: { ...model, structures } }
}

function jointStudy(region: JointRegion, side: Side | undefined, model: AnatomyModel, structures: Structure[], source: AnatomySource,
  caption: string, notice: string, options: { paired?: boolean; cameraBounds?: Bounds; reference?: JointReference } = {}): JointStudy {
  const layerIds = new Set(structures.map(structure => structure.layer))
  const layers = Object.fromEntries(Object.entries(model.layers).filter(([id]) => layerIds.has(id)))
  const label = side ? `${side === 'left' ? 'Left' : 'Right'} ${region}` : JOINTS.find(joint => joint.id === region)!.label
  return {
    ...makeStudy(JOINT_STUDY_ID, label, caption, { label: model.label, layers, structures, onlyListedMeshes: true, cameraBounds: options.cameraBounds }, source),
    region, side, paired: Boolean(options.paired), notice, reference: options.reference ?? 'atlas',
  }
}

function kneeStudy(body: BodyModel, side: Side, model: AnatomyModel, source: AnatomySource) {
  const prefix = 'knee-'
  const knee = model.structures.find(structure => structure.id === `${prefix}${side}`)
  if (!knee) return undefined
  const kneeIds = new Set([`femur-${side}`, `tibia-${side}`, `fibula-${side}`])
  const structures = model.structures.filter(structure => (
    (structure.id.startsWith(prefix) && structure.id.endsWith(`-${side}`)) || kneeIds.has(structure.id)
  )).map(structure => kneeIds.has(structure.id) ? { ...structure, parentId: undefined } : structure)
  const caption = `${body === 'male' ? 'Male' : 'Female'} knee reference`
  return jointStudy('knee', side, model, structures, source, caption, '/anatomy/NOTICE.txt', { paired: true, cameraBounds: knee.bounds })
}

function armJointStudies(region: 'elbow' | 'wrist', supplement: AnatomySupplement | undefined, notice: string) {
  const model = supplement?.models.male ?? supplement?.models.female
  if (!supplement || !model) return []
  const studies: JointStudy[] = []
  for (const side of ['right', 'left'] as const) {
    const structures = model.structures.filter(structure => structure.laterality === side)
    if (!structures.length) continue
    studies.push(jointStudy(region, side, model, structures, supplement.source, model.label, notice, { reference: region === 'elbow' ? 'mri' : 'atlas' }))
  }
  if (region === 'wrist' && !studies.length && model.structures.length) {
    const cameraBounds = model.structures.find(structure => structure.id === 'wrist-ligaments')?.bounds
    studies.push(jointStudy(region, undefined, model, model.structures, supplement.source, model.label, notice, { cameraBounds }))
  }
  return studies
}

const atlasJointNotice = '/anatomy/joint-reference-NOTICE.txt'
const atlasJointCaption = 'Z-Anatomy adult male reference'
const atlasJointBones = {
  shoulder: ['clavicle', 'scapula', 'humerus'],
  elbow: ['humerus', 'radius', 'ulna'],
  hip: ['hip-bone', 'femur'],
  ankle: ['tibia', 'fibula', 'talus', 'calcaneus', 'cuboid-bone', 'navicular-bone', 'medial-cuneiform-bone',
    'intermediate-cuneiform-bone', 'lateral-cuneiform-bone', 'first-metatarsal-bone', 'second-metatarsal-bone',
    'third-metatarsal-bone', 'fourth-metatarsal-bone', 'fifth-metatarsal-bone'],
} as const

function atlasJointStudies(supplement: AnatomySupplement | undefined) {
  const model = supplement?.models.male
  if (!supplement || !model) return []
  const studies = [jointStudy('whole-body', undefined, model, model.structures, supplement.source, atlasJointCaption, atlasJointNotice)]
  const structuresById = new Map(model.structures.map(structure => [structure.id, structure]))
  for (const { id: region } of JOINTS) {
    if (region === 'knee' || region === 'wrist' || region === 'whole-body') continue
    const sides: (Side | undefined)[] = region === 'spine' ? [undefined] : ['right', 'left']
    for (const side of sides) {
      const suffix = side ? `${region}-${side}` : region
      const group = structuresById.get(`joint-region-${suffix}`)
      if (!group) continue
      const contextBones = region === 'spine' ? model.structures.filter(structure => /^joint-bones-(vertebra-|atlas-c1|axis-c2|sacrum|coccyx)|^joint-bones-.*-rib-/.test(structure.id)).map(structure => structure.id)
        : [...atlasJointBones[region].map(bone => `joint-bones-${bone}-${side}`), ...(region === 'hip' ? ['joint-bones-sacrum'] : [])]
      const roots = new Set([group.id, ...contextBones])
      const structures = model.structures.filter(structure => {
        let current: Structure | undefined = structure
        while (current) {
          if (roots.has(current.id)) return true
          current = current.parentId ? structuresById.get(current.parentId) : undefined
        }
        return false
      })
      const { min, max } = group.bounds
      const margin = region === 'elbow' ? 0.32 : 0.10
      const cameraBounds = {
        min: min.map((coordinate, axis) => coordinate - (max[axis] - coordinate) * margin) as Vector,
        max: max.map((coordinate, axis) => coordinate + (coordinate - min[axis]) * margin) as Vector,
      }
      studies.push(jointStudy(region, side, model, structures, supplement.source, atlasJointCaption, atlasJointNotice, { cameraBounds }))
    }
  }
  return studies
}

async function readManifest<T extends { schemaVersion: 1; source: AnatomySource; models: object }>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal })
  if (!response.ok) throw new Error('The anatomy manifest is unavailable.')
  const data = await response.json() as T
  if (data.schemaVersion !== 1 || !data.source || !data.models) throw new Error('The anatomy manifest is invalid.')
  return data
}

export async function loadAtlas(signal: AbortSignal) {
  const [manifest, upper, lower, limbs, armBones, muscles, skeleton, elbow, wrist, joints] = await Promise.all([
    readManifest<AnatomyManifest>('/anatomy/manifest.json', signal),
    readManifest<AnatomySupplement>('/anatomy/upper-limb-manifest.json', signal).catch(() => undefined),
    readManifest<AnatomySupplement>('/anatomy/lower-limb-manifest.json', signal).catch(() => undefined),
    readManifest<AnatomySupplement>('/anatomy/clinical-limbs-manifest.json', signal).catch(() => undefined),
    readManifest<AnatomySupplement>('/anatomy/clinical-arm-bones-manifest.json', signal).catch(() => undefined),
    readManifest<AnatomySupplement>('/anatomy/muscle-body-manifest.json', signal).catch(() => undefined),
    readManifest<AnatomySupplement>('/anatomy/skeleton-manifest.json', signal).catch(() => undefined),
    readManifest<AnatomySupplement>('/anatomy/elbow-manifest.json', signal).catch(() => undefined),
    readManifest<AnatomySupplement>('/anatomy/wrist-manifest.json', signal).catch(() => undefined),
    readManifest<AnatomySupplement>('/anatomy/joint-reference-manifest.json', signal).catch(() => undefined),
  ])
  if (!manifest.models.male || !manifest.models.female) throw new Error('A reference body is missing.')
  for (const extension of [lower, limbs, armBones]) {
    if (!extension) continue
    for (const body of ['male', 'female'] as const) {
      const supplement = extension.models[body]
      if (!supplement) continue
      Object.assign(manifest.models[body].layers, supplement.layers)
      manifest.models[body].structures.push(...supplement.structures.map(structure => ({ ...structure, source: extension.source })))
    }
  }
  const studies: AnatomyStudy[] = []
  if (upper?.models.male) {
    studies.push(makeStudy('upper-limb', 'Upper arm study', 'Adult male regional reference', upper.models.male, upper.source))
  }
  if (muscles?.models.male) {
    studies.push(makeStudy(MUSCLE_STUDY_ID, 'Muscular system', 'Adult male muscular reference', muscles.models.male, muscles.source))
  }
  const pairedStudies: Record<BodyModel, AnatomyStudy[]> = { male: [], female: [] }
  const atlasBones = joints?.models.male?.layers['joint-bones']
  const atlasSkeleton = joints && atlasBones && joints.models.male ? makeStudy(BONE_STUDY_ID, 'Skeletal system', atlasJointCaption, {
    label: 'Atlas skeleton', layers: { 'joint-bones': atlasBones }, structures: joints.models.male.structures.filter(structure => structure.layer === 'joint-bones'),
  }, joints.source) : undefined
  const elbows = armJointStudies('elbow', elbow, '/anatomy/elbow-NOTICE.txt')
  const regionalStudies = [...atlasJointStudies(joints), ...elbows, ...armJointStudies('wrist', wrist, '/anatomy/wrist-NOTICE.txt')]
  const jointStudies: Record<BodyModel, JointStudy[]> = { male: [], female: [] }
  for (const body of ['male', 'female'] as const) {
    const reference = body === 'male' ? 'Male' : 'Female'
    const model = manifest.models[body]
    const layers = Object.fromEntries(Object.entries(model.layers).filter(([id]) => ORGAN_LAYERS.has(id)))
    const structures = model.structures.filter(structure => ORGAN_LAYERS.has(structure.layer))
    pairedStudies[body].push(makeStudy(ORGAN_STUDY_ID, 'Internal organs', `${reference} organ reference`, { label: model.label, layers, structures }, manifest.source))
    if (skeleton?.models[body]) {
      pairedStudies[body].push(makeStudy(BONE_STUDY_ID, 'Skeletal system', `${reference} CT skeleton`, skeleton.models[body], skeleton.source))
    }
    jointStudies[body].push(...regionalStudies)
    for (const side of ['right', 'left'] as const) {
      const knee = kneeStudy(body, side, model, manifest.source)
      if (knee) jointStudies[body].push(knee)
    }
  }
  return { manifest, studies, pairedStudies, atlasSkeleton, jointStudies }
}

export const LAYER_LABELS: Record<string, string> = {
  surface: 'Skin',
  skeletal: 'Bones and joints',
  cardiopulmonary: 'Heart, lungs, and airways',
  digestive: 'Digestive organs',
  urinary: 'Urinary system',
  vascular: 'Blood vessels',
  nervous: 'Brain and spinal cord',
  reproductive: 'Reproductive organs',
  lymphatic: 'Lymphatic organs',
  sensory: 'Sensory organs',
  muscular: 'Selected muscles',
  'muscle-body': 'Whole-body muscles',
  'full-skeleton': 'Skeleton',
  'upper-limb-muscles': 'Arm and shoulder muscles',
  'upper-limb-bones': 'Arm and shoulder bones',
  'upper-limb-connective': 'Arm connective tissues',
  'elbow-bones': 'Elbow bones',
  'elbow-connective': 'Forearm connective tissue',
  'wrist-bones': 'Wrist bones',
  'wrist-ligaments': 'Wrist ligaments',
  'wrist-cartilage': 'Wrist cartilage',
  'joint-bones': 'Joint bones',
  'joint-ligaments': 'Joint ligaments',
  'lower-limb': 'Lower-limb anatomy',
  'ankle-foot': 'Ankle and foot bones',
  ligaments: 'Ligaments',
  tendons: 'Tendons',
  'body-regions': 'Body regions',
  'clinical-limbs': 'Body regions',
  'clinical-arm-bones': 'Arm bones',
}

export const DEFAULT_LAYERS = ['surface', 'body-regions', CLINICAL_LIMBS_LAYER, 'skeletal', CLINICAL_ARM_BONES_LAYER,
  'cardiopulmonary', 'digestive', 'urinary', 'nervous']

const anatomyTargets: Partial<Record<AnatomyRegionId, string[]>> = {
  'knee.right': ['knee-right'],
  'knee.left': ['knee-left'],
  airways: ['trachea', 'bronchus-left', 'bronchus-right'],
  kidneys: ['kidney-left', 'kidney-right'],
  uterus: ['uterus'],
  prostate: ['prostate'],
  head: ['head-region'],
  'hand.left': ['hand-left'],
  'hand.right': ['hand-right'],
  'acl.left': ['knee-acl-left'],
  'acl.right': ['knee-acl-right'],
  'triceps.left': ['triceps-left', 'muscle-body-triceps-brachii-left'],
  'triceps.right': ['triceps-right', 'muscle-body-triceps-brachii-right'],
  'achilles.left': ['muscle-body-calcaneal-tendon-left'],
  'achilles.right': ['muscle-body-calcaneal-tendon-right'],
}

export function targetsFor(model: AnatomyModel | undefined, regions: AnatomyRegionId[]): Structure[] {
  const ids = new Set(regions.flatMap(region => anatomyTargets[region] ?? []))
  return model?.structures.filter(structure => ids.has(structure.id)) ?? []
}

export function studyFor(model: AnatomyModel | undefined, studies: AnatomyStudy[], regions: AnatomyRegionId[]) {
  if (!regions.length || targetsFor(model, regions).length) return undefined
  return studies.find(study => targetsFor(study.model, regions).length > 0)
}

export function layerLabel(id: string): string {
  return LAYER_LABELS[id] ?? id.replaceAll('-', ' ').replace(/^./, char => char.toUpperCase())
}
