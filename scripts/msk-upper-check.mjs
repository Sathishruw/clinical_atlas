import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { Box3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

const directory = new URL('../public/anatomy/', import.meta.url)
const manifest = JSON.parse(readFileSync(new URL('upper-limb-manifest.json', directory), 'utf8'))
const model = manifest.models.male
assert.equal(manifest.schemaVersion, 1)
assert.equal(manifest.source.license, 'CC BY 4.0')

const structures = new Map(model.structures.map(structure => [structure.id, structure]))
assert.equal(structures.size, model.structures.length)
const scenes = new Map()

for (const [layer, asset] of Object.entries(model.layers)) {
  const bytes = readFileSync(new URL(asset.url.split('/').at(-1), directory))
  assert.equal(bytes.length, asset.bytes)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), asset.sha256)
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  const { scene } = await new GLTFLoader().parseAsync(buffer, '')
  scenes.set(layer, scene)
  scene.traverse(node => {
    if (!node.isMesh) return
    const { position, normal } = node.geometry.attributes
    assert.ok(position.count > 0 && normal.count === position.count, node.name)
    assert.equal(node.geometry.index.count % 3, 0, node.name)
  })
}

for (const structure of structures.values()) {
  const scene = scenes.get(structure.layer)
  const node = scene.getObjectByName(structure.nodeName)
  assert.ok(node, structure.id)
  assert.equal(node.userData.anatomyId, structure.id)
  if (structure.parentId) assert.equal(node.parent.name, structure.parentId)
  const bounds = new Box3().setFromObject(node)
  assert.ok(!bounds.isEmpty(), structure.id)
  assert.ok(structure.laterality === 'left' ? bounds.min.x > 0 : bounds.max.x < 0, structure.id)
  for (const side of ['min', 'max']) {
    bounds[side].toArray().forEach((value, axis) => {
      assert.ok(Math.abs(value - structure.bounds[side][axis]) < 0.000001, structure.id)
    })
  }
}

function depth(id) {
  const { min, max } = structures.get(id).bounds
  return (min[2] + max[2]) / 2
}

for (const side of ['left', 'right']) {
  const tricepsId = `triceps-${side}`
  const headIds = ['long', 'lateral', 'medial'].map(head => `triceps-${head}-${side}`)
  assert.deepEqual(model.structures.filter(structure => structure.parentId === tricepsId).map(structure => structure.id), headIds)
  assert.ok(depth(tricepsId) < depth(`humerus-${side}`), `${side} triceps should be posterior to the humerus`)
  assert.ok(depth(`biceps-brachii-${side}`) > depth(`humerus-${side}`), `${side} biceps should be anterior to the humerus`)
}

console.log(`Verified ${structures.size} upper-limb entries and three separately selectable triceps heads on each side.`)
