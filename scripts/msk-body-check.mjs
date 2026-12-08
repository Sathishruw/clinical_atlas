import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { Box3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

const directory = new URL('../public/anatomy/', import.meta.url)
const manifest = JSON.parse(readFileSync(new URL('muscle-body-manifest.json', directory), 'utf8'))
const attribution = readFileSync(new URL('muscle-body-NOTICE.txt', directory), 'utf8')
const model = manifest.models.male
assert.equal(manifest.schemaVersion, 1)
assert.deepEqual(Object.keys(manifest.models), ['male'])
assert.equal(manifest.source.license, 'CC BY-SA 2.1 Japan')
assert.ok(attribution.includes(manifest.source.licenseUrl))

const [asset] = Object.values(model.layers)
const bytes = readFileSync(new URL(asset.url.split('/').at(-1), directory))
assert.equal(bytes.length, asset.bytes)
assert.equal(createHash('sha256').update(bytes).digest('hex'), asset.sha256)
const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
const { scene } = await new GLTFLoader().parseAsync(buffer, '')

const structures = new Map(model.structures.map(structure => [structure.id, structure]))
assert.equal(structures.size, 196)
assert.equal(structures.size, model.structures.length)
const regions = model.structures.filter(structure => !structure.parentId)
assert.equal(regions.length, 15)
for (const name of ['Neck', 'Back', 'Chest', 'Abdomen', 'Shoulder', 'Forearm', 'Hip', 'Thigh', 'Lower leg', 'Foot']) {
  assert.ok(regions.some(region => region.label === name), name)
}

for (const structure of structures.values()) {
  const node = scene.getObjectByName(structure.nodeName)
  assert.ok(node, structure.id)
  assert.equal(node.userData.anatomyId, structure.id)
  if (structure.parentId) {
    assert.equal(node.parent.name, structure.parentId)
    if (!node.isMesh) {
      assert.equal(node.children.length, 2, structure.id)
      assert.ok(node.children.every(child => structures.get(child.name)?.derivedFrom === structure.id))
    } else {
      assert.equal(node.geometry.index.count % 3, 0)
      assert.equal(node.geometry.attributes.position.count, node.geometry.attributes.normal.count)
      assert.ok(node.geometry.attributes.position.count > 0)
    }
  }
  const bounds = new Box3().setFromObject(node)
  assert.ok(!bounds.isEmpty(), structure.id)
  for (const bound of ['min', 'max']) {
    bounds[bound].toArray().forEach((value, axis) => {
      assert.ok(Number.isFinite(value) && Math.abs(value - structure.bounds[bound][axis]) < 0.000001, structure.id)
    })
  }
}

const wholeBodyBounds = new Box3().setFromObject(scene)
assert.ok(Math.abs(wholeBodyBounds.min.y) < 0.000001)
assert.ok(wholeBodyBounds.max.y > 1.4 && wholeBodyBounds.max.y < 2)

function bilateral(id) {
  const part = structures.get(`muscle-body-${id}`)
  assert.ok(part && part.bounds.min[0] < 0 && part.bounds.max[0] > 0, id)
  return part
}

const triceps = bilateral('triceps-brachii')
const biceps = bilateral('biceps-brachii')
const anteriorMidpoint = ({ bounds }) => (bounds.min[2] + bounds.max[2]) / 2
assert.ok(anteriorMidpoint(biceps) > anteriorMidpoint(triceps), 'Triceps must be posterior to biceps')
for (const id of ['deltoid', 'pectoralis-major', 'rectus-abdominis', 'gluteus-maximus', 'gastrocnemius', 'calcaneal-tendon']) bilateral(id)
assert.equal(structures.get('muscle-body-calcaneal-tendon').tissue, 'tendon')

for (const [bodyPart, tissue, expectedTriangles] of [
  ['triceps-brachii', 'muscle', { left: 1884, right: 2124 }],
  ['calcaneal-tendon', 'tendon', { left: 422, right: 502 }],
]) {
  const parentId = `muscle-body-${bodyPart}`
  for (const [side, triangleCount] of Object.entries(expectedTriangles)) {
    const child = structures.get(`${parentId}-${side}`)
    assert.equal(child.tissue, tissue)
    assert.equal(child.parentId, parentId)
    assert.equal(child.laterality, side)
    assert.equal(child.derivedFrom, parentId)
    assert.ok(side === 'left' ? child.bounds.min[0] > 0 : child.bounds.max[0] < 0)
    const node = scene.getObjectByName(child.nodeName)
    for (let index = 0; index < node.geometry.attributes.position.count; index++) {
      const x = node.geometry.attributes.position.getX(index)
      assert.ok(side === 'left' ? x > 0 : x < 0)
    }
    assert.equal(node.geometry.index.count / 3, triangleCount)
  }
}
console.log('Verified 181 named whole-body structures, 15 region nodes, and the separately selectable triceps and Achilles sides in the Three.js loader.')
