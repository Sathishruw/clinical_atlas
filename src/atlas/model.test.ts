import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { DEMO_CASES, MUSCLE_CODE_EXAMPLES, resolveProblem } from '../clinical/index.ts'
import { ANATOMY_VIEWS, BONE_STUDY_ID, CLINICAL_ARM_BONES_LAYER, CLINICAL_LIMBS_LAYER, DEFAULT_LAYERS, initialJoint, initialStudyId, JOINT_STUDY_ID, loadAtlas, MUSCLE_STUDY_ID, ORGAN_STUDY_ID, studyFor, targetsFor } from './model.ts'
import type { AnatomyManifest, AnatomySupplement, AnatomyStudy, BodyModel } from './model.ts'

const manifest = JSON.parse(readFileSync(new URL('../../public/anatomy/manifest.json', import.meta.url), 'utf8')) as AnatomyManifest
const upper = JSON.parse(readFileSync(new URL('../../public/anatomy/upper-limb-manifest.json', import.meta.url), 'utf8')) as AnatomySupplement
const studies: AnatomyStudy[] = [{ id: 'upper-limb', label: 'Upper arm study', caption: 'Adult male regional reference', model: upper.models.male! }]
const bodies: BodyModel[] = ['male', 'female']

describe('diagnosis overlays on packaged anatomy', () => {
  it('opens the unified atlas first and keeps direct links and SMART launch behavior', () => {
    expect(ANATOMY_VIEWS.map(view => view.label)).toEqual(['Bones', 'Internal organs', 'Muscles', 'Joints & ligaments'])
    expect(initialStudyId('')).toBeUndefined()
    expect(initialStudyId('?view=bones')).toBe(BONE_STUDY_ID)
    expect(initialStudyId('?view=organs')).toBe(ORGAN_STUDY_ID)
    expect(initialStudyId('?view=muscles')).toBe(MUSCLE_STUDY_ID)
    expect(initialStudyId('?view=joints&joint=elbow&side=left')).toBe(JOINT_STUDY_ID)
    expect(initialJoint('?joint=elbow&side=left&reference=mri')).toEqual({ region: 'elbow', side: 'left', reference: 'mri' })
    expect(initialStudyId('?view=overview')).toBeUndefined()
    expect(initialStudyId('?smart=connected')).toBeUndefined()
  })

  it('finds each mapped demo problem in the corresponding reference body', () => {
    for (const example of DEMO_CASES) {
      for (const entry of example.problems.map(resolveProblem)) {
        const body = manifest.models[example.model]
        const study = studyFor(body, studies, entry.regions)
        const model = study?.model ?? body
        const targets = targetsFor(model, entry.regions)
        if (entry.visualStatus === 'mapped') {
          expect(targets.length, entry.title).toBeGreaterThan(0)
          for (const target of targets) expect(model.layers[target.layer]).toBeDefined()
        } else {
          expect(targets, entry.title).toEqual([])
        }
      }
    }
  })

  it.each(bodies)('shows side-specific hand pain and a head region on the %s body', body => {
    const model = manifest.models[body]
    expect(targetsFor(model, ['hand.left']).map(structure => structure.id)).toEqual(['hand-left'])
    expect(targetsFor(model, ['hand.right']).map(structure => structure.id)).toEqual(['hand-right'])
    expect(targetsFor(model, ['head']).map(structure => structure.id)).toEqual(['head-region'])
    expect(targetsFor(model, ['hand.unspecified'])).toEqual([])
  })

  it('keeps model-specific structures off the opposite reference body', () => {
    expect(targetsFor(manifest.models.male, ['uterus'])).toEqual([])
    expect(targetsFor(manifest.models.female, ['prostate'])).toEqual([])
  })

  it('loads isolated bones, organs, muscles, and the detailed arm study', async () => {
    const fetchAssets = vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
      const path = String(input)
      return new Response(readFileSync(new URL(`../../public${path}`, import.meta.url), 'utf8'))
    })
    try {
      const signal = new AbortController().signal
      const atlas = await loadAtlas(signal)
      expect(Object.keys(atlas.atlasSkeleton?.model.layers ?? {})).toEqual(['joint-bones'])
      expect(atlas.atlasSkeleton?.model.structures.map(structure => structure.id)).toContain('joint-bones-humerus-right')
      expect(DEFAULT_LAYERS).toEqual(expect.arrayContaining(['surface', 'body-regions', CLINICAL_LIMBS_LAYER, CLINICAL_ARM_BONES_LAYER]))
      for (const body of bodies) {
        const overview = atlas.manifest.models[body]
        const limbs = overview.structures.filter(structure => structure.layer === CLINICAL_LIMBS_LAYER)
        const armBones = overview.structures.filter(structure => structure.layer === CLINICAL_ARM_BONES_LAYER)
        expect(overview.layers[CLINICAL_LIMBS_LAYER]?.url).toBe(`/anatomy/${body}-clinical-limbs.glb`)
        expect(limbs.map(structure => structure.id).sort()).toEqual(['arm-left', 'arm-right', 'foot-left', 'foot-right', 'lower-leg-left', 'lower-leg-right'])
        expect(limbs.every(structure => structure.tissue === 'skin' && structure.source?.url === atlas.manifest.source.url)).toBe(true)
        expect(armBones.map(structure => structure.id).sort()).toEqual(['humerus-left', 'humerus-right', 'radius-left', 'radius-right', 'ulna-left', 'ulna-right'])
        expect(armBones.every(structure => structure.tissue === 'bone' && structure.parentId === `arm-${structure.laterality}` && structure.source?.note)).toBe(true)
        expect(overview.structures.filter(structure => /^femur-(left|right)$/.test(structure.id)).map(structure => structure.layer)).toEqual(['skeletal', 'skeletal'])
        const bones = atlas.pairedStudies[body].find(study => study.id === BONE_STUDY_ID)?.model
        expect(Object.keys(bones?.layers ?? {})).toEqual([BONE_STUDY_ID])
        expect(bones?.layers[BONE_STUDY_ID].url).toBe(`/anatomy/skeleton-${body}.glb`)
        expect(bones?.structures.map(structure => structure.id)).toEqual(expect.arrayContaining([
          'skeleton-skull-mandible', 'skeleton-vertebra-c1', 'skeleton-rib-1-left', 'skeleton-sacrum',
          'skeleton-humerus-left', 'skeleton-metacarpal-1-right', 'skeleton-femur-left', 'skeleton-metatarsal-1-right',
        ]))
        const organs = atlas.pairedStudies[body].find(study => study.id === ORGAN_STUDY_ID)?.model
        expect(Object.keys(organs?.layers ?? {}).sort()).toEqual(['cardiopulmonary', 'digestive', 'lymphatic', 'nervous', 'reproductive', 'urinary', 'vascular'])
        expect(organs?.structures.map(structure => structure.label)).toEqual(expect.arrayContaining(['Heart', 'Left kidney', 'Right kidney']))
        expect(targetsFor(organs, ['knee.right'])).toEqual([])
        expect(targetsFor(organs, ['kidneys'])).toHaveLength(2)
        const joints = atlas.jointStudies[body]
        expect(new Set(joints.map(study => study.region))).toEqual(new Set(['whole-body', 'shoulder', 'elbow', 'wrist', 'spine', 'hip', 'knee', 'ankle']))
        const rightElbow = joints.find(study => study.region === 'elbow' && study.side === 'right' && study.reference === 'atlas')
        expect(rightElbow?.model.onlyListedMeshes).toBe(true)
        expect(rightElbow?.model.structures.filter(structure => structure.tissue === 'bone').map(structure => structure.id)).toEqual([
          'joint-bones-humerus-right', 'joint-bones-radius-right', 'joint-bones-ulna-right',
        ])
        expect(rightElbow?.model.structures.filter(structure => structure.tissue === 'ligament')).toHaveLength(4)
        expect(rightElbow?.model.structures.every(structure => structure.laterality === 'right')).toBe(true)
        expect(joints.find(study => study.region === 'elbow' && study.side === 'left' && study.reference === 'mri')?.model.structures).toHaveLength(4)
        expect(joints.find(study => study.region === 'wrist')?.side).toBeUndefined()
        expect(joints.find(study => study.region === 'knee' && study.side === 'left')?.paired).toBe(true)
        expect(joints.find(study => study.region === 'ankle' && study.side === 'left')?.model.structures.map(structure => structure.id))
          .toContain('joint-ligaments-anterior-talofibular-ligament-left')
      }
      const muscles = atlas.studies.find(study => study.id === MUSCLE_STUDY_ID)
      expect(muscles?.caption).toBe('Adult male muscular reference')
      expect(Object.keys(muscles?.model.layers ?? {})).toEqual([MUSCLE_STUDY_ID])
      expect(muscles?.model.structures).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: 'muscle-body-triceps-brachii', studyId: MUSCLE_STUDY_ID, tissue: 'muscle' }),
        expect.objectContaining({ id: 'muscle-body-calcaneal-tendon', studyId: MUSCLE_STUDY_ID, tissue: 'tendon' }),
      ]))
      expect(atlas.manifest.models.female.layers).not.toHaveProperty(MUSCLE_STUDY_ID)
      expect(studyFor(atlas.manifest.models.female, atlas.studies, ['triceps.left'])?.id).toBe('upper-limb')
      expect(studyFor(atlas.manifest.models.female, atlas.studies, ['achilles.left'])?.id).toBe(MUSCLE_STUDY_ID)
      const demoTargets = Object.fromEntries(MUSCLE_CODE_EXAMPLES.map(problem => {
        const example = resolveProblem(problem)
        return [example.code, targetsFor(muscles?.model, example.regions).map(structure => structure.id)]
      }))
      expect(demoTargets).toEqual({
        'S46.311A': ['muscle-body-triceps-brachii-right'],
        'S46.312A': ['muscle-body-triceps-brachii-left'],
        'M76.61': ['muscle-body-calcaneal-tendon-right'],
        'M76.62': ['muscle-body-calcaneal-tendon-left'],
        'M79.10': [],
      })
    } finally { fetchAssets.mockRestore() }
  })
})
