import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { AnatomyManifest, AnatomySupplement } from './model.ts'
import { searchStructures, tissueOf } from './structureSearch.ts'

const atlas = JSON.parse(readFileSync(new URL('../../public/anatomy/manifest.json', import.meta.url), 'utf8')) as AnatomyManifest
const arm = JSON.parse(readFileSync(new URL('../../public/anatomy/upper-limb-manifest.json', import.meta.url), 'utf8')) as AnatomySupplement

describe('named structure search', () => {
  it.each(Object.values(atlas.models))('finds side-specific ligament aliases in $label', ({ structures }) => {
    const [acl] = searchStructures(structures, 'ACL right', '', 'ligament')
    expect(acl?.id).toBe('knee-acl-right')
    const [mcl] = searchStructures(structures, 'left MCL', '', 'ligament')
    expect(mcl?.label).toMatch(/left .*collateral ligament/i)
  })

  it('filters named substructures by tissue as well as system', () => {
    const anatomy = atlas.models.female.structures
    const tendons = searchStructures(anatomy, '', 'skeletal', 'tendon')
    expect(tendons.some(structure => /right quadriceps tendon/i.test(structure.label))).toBe(true)
    expect(tendons.every(structure => tissueOf(structure) === 'tendon')).toBe(true)
  })

  it('finds the entire triceps before its heads, with side and name used together', () => {
    const muscles = arm.models.male!.structures
    const [triceps] = searchStructures(muscles, 'triceps left', '', 'muscle')
    expect(triceps?.id).toBe('triceps-left')
    expect(searchStructures(muscles, 'medial triceps left', '', 'muscle').map(structure => structure.id)).toContain('triceps-medial-left')
  })
})
