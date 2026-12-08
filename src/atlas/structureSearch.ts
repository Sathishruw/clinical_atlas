import type { Structure } from './model.ts'

export const TISSUES = {
  muscle: 'Muscles',
  ligament: 'Ligaments',
  tendon: 'Tendons',
  bone: 'Bones',
  cartilage: 'Cartilage',
  nerve: 'Nerves',
  vessel: 'Blood vessels',
} as const

export type Tissue = keyof typeof TISSUES

const singleTissue: Record<Tissue, string> = {
  muscle: 'Muscle', ligament: 'Ligament', tendon: 'Tendon', bone: 'Bone',
  cartilage: 'Cartilage', nerve: 'Nerve', vessel: 'Blood vessel',
}

const names = [
  [/\bligaments?\b/i, 'ligament'],
  [/\btendons?\b/i, 'tendon'],
  [/\bmuscles?\b/i, 'muscle'],
  [/\bcartilage\b|\bmeniscus\b/i, 'cartilage'],
  [/\bbones?\b|\bfemur\b|\btibia\b|\bfibula\b|\bpatella\b/i, 'bone'],
  [/\bnerves?\b/i, 'nerve'],
  [/\barter(?:y|ies)\b|\bveins?\b/i, 'vessel'],
] as const

export function tissueOf(structure: Structure): Tissue | undefined {
  if (structure.tissue && Object.hasOwn(TISSUES, structure.tissue)) return structure.tissue as Tissue
  if (structure.tissue === 'meniscus') return 'cartilage'
  if (structure.tissue) return undefined
  return names.find(([pattern]) => pattern.test(structure.label))?.[1]
}

export function tissueLabel(structure: Structure) {
  const tissue = tissueOf(structure)
  return tissue ? singleTissue[tissue] : undefined
}

const normalize = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
const tokenize = (value: string) => normalize(value).match(/[\p{L}\p{N}]+/gu) ?? []

export function searchStructures(structures: Structure[], query: string, layer: string, tissue: Tissue | '') {
  const queryTerms = tokenize(query)
  const byId = new Map(structures.map(structure => [structure.id, structure]))
  const results: { structure: Structure; rank: number }[] = []
  for (const structure of structures) {
    if (layer && structure.layer !== layer || tissue && tissueOf(structure) !== tissue) continue
    if (queryTerms.length === 0) {
      if (layer || tissue || !structure.parentId) results.push({ structure, rank: 0 })
      continue
    }
    const description = [structure.label, structure.concept ?? '', ...structure.aliases ?? [], tissueLabel(structure) ?? ''].join(' ')
    const direct = tokenize(description)
    const parent = structure.parentId ? byId.get(structure.parentId) : undefined
    const context = parent ? [...direct, ...tokenize(parent.label)] : direct
    if (!queryTerms.every(term => context.some(word => word.includes(term)))) continue
    const label = normalize(structure.label)
    const wants = queryTerms.join(' ')
    const rank = label === wants ? 3 : direct.some(word => word === wants) || label.includes(wants) ? 2 : queryTerms.every(term => direct.some(word => word.startsWith(term))) ? 1 : 0
    results.push({ structure, rank })
  }
  if (queryTerms.length) results.sort((left, right) => right.rank - left.rank
    || Number(Boolean(left.structure.parentId)) - Number(Boolean(right.structure.parentId))
    || left.structure.label.localeCompare(right.structure.label))
  return results.map(result => result.structure)
}
