import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'

const input = process.argv[2]
if (!input) throw new Error('Usage: node scripts/msk-body-pipeline.mjs <directory with muscles.glb and anatomy.ts>')

const revision = '1c746c36d12a78c5f3fd452dbe5d29ae869cad04'
const repository = 'https://github.com/organui/muscles-3d'
const blob = `${repository}/blob/${revision}`
const raw = `https://raw.githubusercontent.com/organui/muscles-3d/${revision}`
const source = {
  name: 'BodyParts3D, Database Center for Life Science, curated by OrganUI',
  release: '3.0 (20110915)',
  license: 'CC BY-SA 2.1 Japan',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/2.1/jp/deed.en',
  url: `${blob}/docs/MODEL_PROVENANCE.md`,
  note: 'Adult male educational muscle reference. The triceps and Achilles tendons have selectable sides. Other paired structures generally display together.',
  noticeUrl: '/anatomy/muscle-body-NOTICE.txt',
  inputs: {
    'muscles.glb': { url: `${raw}/public/models/muscles.glb`, sha256: '615ed2cf0d5ca9aa63f30bb806a65c740ed2ab057463a19505e19eff2bf207ce' },
    'anatomy.ts': { url: `${raw}/src/anatomy.ts`, sha256: '0f662d70f744a751c8291f2f71326bf239d7817404d0cbe9e2c93a9e694415b1' },
  },
}

const hash = bytes => createHash('sha256').update(bytes).digest('hex')
function sourceFile(name) {
  const bytes = readFileSync(join(input, name))
  assert.equal(hash(bytes), source.inputs[name].sha256, `Source checksum mismatch: ${name}`)
  return bytes
}

// Read the pinned catalogue as data. Do not execute source application code.
const catalogue = ts.createSourceFile('anatomy.ts', sourceFile('anatomy.ts').toString(), ts.ScriptTarget.Latest, false, ts.ScriptKind.TS)
const definitions = catalogue.statements.filter(ts.isVariableStatement).flatMap(statement => [...statement.declarationList.declarations])
const catalogueData = definitions.find(declaration => ts.isIdentifier(declaration.name) && declaration.name.text === 'source')?.initializer
assert.ok(catalogueData && ts.isArrayLiteralExpression(catalogueData))
const groups = new Map()
const metadata = new Map(catalogueData.elements.map(element => {
  assert.ok(ts.isObjectLiteralExpression(element))
  const fields = new Map(element.properties.filter(ts.isPropertyAssignment).map(property => [property.name.text, property.initializer]))
  const field = key => {
    const value = fields.get(key)
    assert.ok(value && ts.isStringLiteral(value), `Catalogue field ${key}`)
    return value.text
  }
  return [field('id'), { name: field('name'), group: field('group') }]
}))

const original = sourceFile('muscles.glb')
assert.equal(original.readUInt32LE(0), 0x46546c67)
assert.equal(original.readUInt32LE(4), 2)
assert.equal(original.readUInt32LE(8), original.length)
assert.equal(original.readUInt32LE(16), 0x4e4f534a)
const binOffset = 20 + original.readUInt32LE(12)
const data = JSON.parse(original.subarray(20, binOffset).toString())
assert.equal(original.readUInt32LE(binOffset + 4), 0x004e4942)
const binary = original.subarray(binOffset + 8)
const binaryParts = [binary]
let binaryLength = binary.length
const sourceRoots = data.scenes[data.scene ?? 0].nodes
assert.equal(sourceRoots.length, metadata.size)

const layer = 'muscle-body'
const prefix = 'muscle-body-'
const materialKind = { 'calcaneal-tendon': 'tendon', 'linea-alba': 'connective tissue', 'epicranial-aponeurosis': 'connective tissue' }
const nameAliases = {
  'calcaneal-tendon': ['Achilles tendon'],
  'triceps-brachii': ['triceps', 'tricep'],
  'biceps-brachii': ['biceps', 'bicep'],
  'pectoralis-major': ['pecs', 'chest muscle'],
  'rectus-abdominis': ['abs', 'abdominal muscle'],
  'latissimus-dorsi': ['lats'],
  'gluteus-maximus': ['glutes'],
  gastrocnemius: ['calf muscle'],
}
const bilateralLabels = { 'calcaneal-tendon': 'Achilles tendon', 'triceps-brachii': 'triceps brachii' }
const subdivisions = new Map()

function union(bounds) {
  return {
    min: [0, 1, 2].map(axis => Math.min(...bounds.map(box => box.min[axis]))),
    max: [0, 1, 2].map(axis => Math.max(...bounds.map(box => box.max[axis]))),
  }
}

function addBufferView(bytes, target, byteStride) {
  const padding = (4 - binaryLength % 4) % 4
  if (padding) binaryParts.push(Buffer.alloc(padding))
  const index = data.bufferViews.length
  data.bufferViews.push({ buffer: 0, byteOffset: binaryLength + padding, byteLength: bytes.length, target, byteStride })
  binaryParts.push(bytes)
  binaryLength += padding + bytes.length
  return index
}

function splitBySide(node, entry, originalName) {
  const [primitive, extraPrimitive] = data.meshes[node.mesh].primitives
  const positions = data.accessors[primitive.attributes.POSITION]
  const normals = data.accessors[primitive.attributes.NORMAL]
  const indices = data.accessors[primitive.indices]
  const vertexView = data.bufferViews[positions.bufferView]
  const indexView = data.bufferViews[indices.bufferView]
  assert.ok(!extraPrimitive && primitive.mode === 4 && Object.keys(primitive.attributes).length === 2)
  assert.ok(positions.type === 'VEC3' && positions.componentType === 5126 && positions.byteOffset === 0)
  assert.ok(normals.type === 'VEC3' && normals.componentType === 5126 && normals.byteOffset === 12)
  assert.ok(positions.bufferView === normals.bufferView && positions.count === normals.count && vertexView.byteStride === 24)
  assert.ok(indices.type === 'SCALAR' && indices.componentType === 5123 && indices.count % 3 === 0 && indexView.byteStride === undefined)
  const sides = { left: { vertices: [], indices: [] }, right: { vertices: [], indices: [] } }
  const vertexReferences = []
  for (let index = 0; index < positions.count; index++) {
    const byteOffset = vertexView.byteOffset + index * vertexView.byteStride
    // The upstream atlas faces +Z. Anterior viewing therefore puts anatomical left on +X.
    const x = binary.readFloatLE(byteOffset)
    assert.ok(Math.abs(x) > 1e-6, `Midline vertex in ${originalName}`)
    const side = x > 0 ? 'left' : 'right'
    vertexReferences.push({ side, localIndex: sides[side].vertices.length })
    sides[side].vertices.push(byteOffset)
  }
  const indicesStart = (indexView.byteOffset ?? 0) + (indices.byteOffset ?? 0)
  for (let index = 0; index < indices.count; index += 3) {
    const refs = [0, 1, 2].map(offset => vertexReferences[binary.readUInt16LE(indicesStart + (index + offset) * 2)])
    const { side } = refs[0]
    assert.ok(refs.every(ref => ref.side === side), `Midline triangle in ${originalName}`)
    sides[side].indices.push(...refs.map(ref => ref.localIndex))
  }

  const childNodes = []
  const children = Object.entries(sides).map(([side, { vertices, indices: sideIndices }]) => {
    assert.ok(vertices.length > 0 && sideIndices.length > 0)
    const id = `${entry.id}-${side}`
    const label = `${side === 'left' ? 'Left' : 'Right'} ${bilateralLabels[originalName]}`
    const vertexBytes = Buffer.concat(vertices.map(offset => binary.subarray(offset, offset + vertexView.byteStride)))
    const indexBytes = Buffer.alloc(sideIndices.length * 2)
    sideIndices.forEach((index, i) => indexBytes.writeUInt16LE(index, i * 2))
    const bounds = union(vertices.map(offset => {
      const point = [0, 4, 8].map(coordinate => binary.readFloatLE(offset + coordinate))
      return { min: point, max: point }
    }))
    const vertexBufferView = addBufferView(vertexBytes, 34962, vertexView.byteStride)
    const indexBufferView = addBufferView(indexBytes, 34963)
    const firstAccessor = data.accessors.length
    data.accessors.push(
      { ...positions, ...bounds, bufferView: vertexBufferView, count: vertices.length },
      { ...normals, bufferView: vertexBufferView, count: vertices.length },
      { ...indices, bufferView: indexBufferView, byteOffset: 0, count: sideIndices.length },
    )
    const meshIndex = data.meshes.length
    data.meshes.push({ name: id, primitives: [{ ...primitive, attributes: { POSITION: firstAccessor, NORMAL: firstAccessor + 1 }, indices: firstAccessor + 2 }] })
    childNodes.push(data.nodes.length)
    data.nodes.push({ name: id, mesh: meshIndex, extras: { anatomyId: id, derivedFrom: entry.id } })
    return {
      id, label, layer, nodeName: id, tissue: entry.tissue, laterality: side, parentId: entry.id,
      aliases: (entry.aliases ?? []).map(alias => `${side} ${alias}`), derivedFrom: entry.id, bounds,
    }
  })
  assert.deepEqual(union(children.map(child => child.bounds)), entry.bounds)
  delete node.mesh
  node.children = childNodes
  return children
}

const named = sourceRoots.map(index => {
  const node = data.nodes[index]
  const info = metadata.get(node.name)
  assert.ok(info && !node.children && !node.matrix && !node.scale && !node.translation && !node.rotation, node.name)
  assert.equal(node.name, node.extras?.structureId)
  const bounds = union(data.meshes[node.mesh].primitives.map(primitive => data.accessors[primitive.attributes.POSITION]))
  const originalName = node.name
  const id = `${prefix}${originalName}`
  node.name = id
  node.extras.anatomyId = id
  const entry = { id, label: info.name, layer, nodeName: id, tissue: materialKind[originalName] ?? 'muscle', bounds }
  if (node.extras.fma) entry.concept = node.extras.fma.replace(/^FMA(\d+)$/, 'FMA:$1')
  if (node.extras.sources) entry.sourceNodes = node.extras.sources
  if (nameAliases[originalName]) entry.aliases = nameAliases[originalName]
  if (Object.hasOwn(bilateralLabels, originalName)) subdivisions.set(id, splitBySide(node, entry, originalName))
  if (!groups.has(info.group)) groups.set(info.group, [])
  groups.get(info.group).push({ index, entry })
  return entry
})

// The upstream display scales source millimetres by 0.004. Rescale to metres
// for Clinical Twin's camera and align the feet with the atlas floor.
const scale = 0.25
const floor = union(named.map(entry => entry.bounds)).min[1] * scale
const transform = point => [point[0] * scale, point[1] * scale - floor, point[2] * scale]
for (const entry of [...named, ...[...subdivisions.values()].flat()]) {
  entry.bounds = { min: transform(entry.bounds.min), max: transform(entry.bounds.max) }
}

const anatomy = { label: 'Whole-body muscle reference', layers: {}, structures: [] }
const regionIndices = []
for (const [label, items] of groups) {
  const id = `${prefix}region-${label.toLowerCase().replaceAll(' ', '-')}`
  const bounds = union(items.map(({ entry }) => entry.bounds))
  anatomy.structures.push({ id, label, layer, nodeName: id, bounds })
  regionIndices.push(data.nodes.length)
  data.nodes.push({ name: id, children: items.map(({ index }) => index), extras: { anatomyId: id } })
  for (const { entry } of items) anatomy.structures.push({ ...entry, parentId: id }, ...(subdivisions.get(entry.id) ?? []))
}

const rootIndex = data.nodes.length
data.nodes.push({ name: 'muscle-body-root', translation: [0, -floor, 0], scale: [scale, scale, scale], children: regionIndices })
data.scenes[data.scene ?? 0].nodes = [rootIndex]
data.buffers[0].byteLength = binaryLength
const binaryChunk = Buffer.concat([...binaryParts, Buffer.alloc((4 - binaryLength % 4) % 4)])
const binaryHeader = Buffer.alloc(8)
binaryHeader.writeUInt32LE(binaryChunk.length, 0)
binaryHeader.writeUInt32LE(0x004e4942, 4)
const json = Buffer.from(JSON.stringify(data))
const padded = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 0x20)])
const header = Buffer.alloc(20)
header.writeUInt32LE(0x46546c67, 0)
header.writeUInt32LE(2, 4)
header.writeUInt32LE(header.length + padded.length + 8 + binaryChunk.length, 8)
header.writeUInt32LE(padded.length, 12)
header.writeUInt32LE(0x4e4f534a, 16)
const model = Buffer.concat([header, padded, binaryHeader, binaryChunk])

const directory = new URL('../public/anatomy/', import.meta.url)
anatomy.layers[layer] = { url: `/anatomy/${layer}.glb`, bytes: model.length, sha256: hash(model) }
writeFileSync(new URL(`${layer}.glb`, directory), model)
const manifest = { schemaVersion: 1, source, models: { male: anatomy } }
writeFileSync(new URL(`${layer}-manifest.json`, directory), `${JSON.stringify(manifest, null, 2)}\n`)
console.log(`Created the whole-body study with ${anatomy.structures.length - groups.size} named structures in ${groups.size} regions (${model.length} bytes).`)
