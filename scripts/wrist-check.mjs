import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { Box3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

const directory = new URL('../public/anatomy/', import.meta.url)
const manifest = JSON.parse(readFileSync(new URL('wrist-manifest.json', directory), 'utf8'))
const model = manifest.models.male
const byId = new Map(model.structures.map(structure => [structure.id, structure]))
const loader = new GLTFLoader()

assert.equal(manifest.schemaVersion, 1)
assert.equal(manifest.source.license, 'CC BY 4.0')
assert.equal(byId.size, 37)
assert.equal(Object.keys(manifest.source.sourceFiles).length, 35)
assert.deepEqual(Object.keys(model.layers), ['wrist-bones', 'wrist-ligaments', 'wrist-cartilage'])

for (const [layer, asset] of Object.entries(model.layers)) {
  const bytes = readFileSync(new URL(asset.url.split('/').at(-1), directory))
  assert.equal(bytes.length, asset.bytes)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), asset.sha256)
  const { scene } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '')
  for (const structure of model.structures.filter(item => item.layer === layer)) {
    const node = scene.getObjectByName(structure.nodeName)
    assert.ok(node, structure.id)
    assert.equal(node.userData.anatomyId, structure.id)
    if (structure.parentId) assert.equal(node.parent.name, structure.parentId)
    assert.equal(structure.laterality, undefined)
    const bounds = new Box3().setFromObject(node)
    assert.deepEqual(bounds.min.toArray(), structure.bounds.min)
    assert.deepEqual(bounds.max.toArray(), structure.bounds.max)
    if (structure.sourceNodes) {
      assert.ok(manifest.source.sourceFiles[structure.sourceNodes[0]], structure.id)
      assert.ok(node.children.length > 0, structure.id)
      for (const child of node.children) {
        assert.ok(child.isMesh && child.geometry.index.count > 0, structure.id)
        assert.equal(child.geometry.index.count % 3, 0, structure.id)
        assert.equal(child.geometry.attributes.normal.count, child.geometry.attributes.position.count, structure.id)
      }
    }
  }
}

const count = parent => model.structures.filter(structure => structure.parentId === parent).length
assert.equal(count('wrist-ligaments'), 15)
assert.equal(count('forearm-ligaments'), 6)

const center = (id, axis) => {
  const { min, max } = byId.get(id).bounds
  return (min[axis] + max[axis]) / 2
}
assert.ok(center('wrist-ligament-prul1', 2) > center('wrist-ligament-drul1', 2))
assert.ok(center('wrist-ligament-poc', 1) > center('wrist-ligament-dob', 1))
assert.ok(center('wrist-bone-radius', 0) > center('wrist-bone-ulna', 0))
assert.ok(center('wrist-bone-lunate', 1) < center('wrist-bone-radius', 1))

console.log('Verified 11 bone, 21 ligament, and 3 articular meshes plus 2 regional groups in the published wrist reference.')
