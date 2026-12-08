import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Box3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { sha256 } from './anatomy-pipeline.mjs'

const directory = new URL('../public/anatomy/', import.meta.url)
const manifest = JSON.parse(await readFile(new URL('joint-reference-manifest.json', directory), 'utf8'))
const model = manifest.models.male
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const structures = new Map(model.structures.map(structure => [structure.id, structure]))
assert.equal(structures.size, model.structures.length)
assert.equal(manifest.source.license, 'CC BY-SA 4.0')
assert.deepEqual(Object.keys(manifest.models), ['male'])
assert.deepEqual(Object.keys(model.layers), ['joint-bones', 'joint-ligaments'])

for (const [layer, asset] of Object.entries(model.layers)) {
  const bytes = await readFile(new URL(asset.url.split('/').at(-1), directory))
  assert.equal(bytes.length, asset.bytes)
  assert.equal(sha256(bytes), asset.sha256)
  const { scene } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')
  scene.updateMatrixWorld(true)
  let meshes = 0
  scene.traverse(node => { if (node.isMesh) meshes++ })
  assert.equal(meshes, asset.meshCount)

  for (const entry of model.structures.filter(structure => structure.layer === layer)) {
    const node = scene.getObjectByName(entry.nodeName)
    assert.equal(node?.userData.anatomyId, entry.id)
    if (entry.sourceNodes?.length) {
      assert.ok(node.isMesh && node.geometry.index.count >= 9, entry.id)
      assert.ok(node.geometry.attributes.normal.count === node.geometry.attributes.position.count, entry.id)
    } else {
      assert.ok(node.children.every(child => structures.get(child.name)?.parentId === entry.id), entry.id)
    }
    if (entry.parentId) assert.equal(node.parent.name, entry.parentId)
    const bounds = new Box3().setFromObject(node, true)
    for (const edge of ['min', 'max']) assert.ok(bounds[edge].toArray().every((value, axis) => (
      Math.abs(value - entry.bounds[edge][axis]) < 0.00005
    )), entry.id)
  }
}

const actualLigaments = model.structures.filter(s => s.tissue === 'ligament')
assert.equal(actualLigaments.length, 258)
for (const [side, sign] of [['left', 1], ['right', -1]]) {
  for (const region of ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle']) {
    const group = structures.get(`joint-region-${region}-${side}`)
    assert.ok(group, `${region} ${side} is missing`)
    assert.ok(sign * (group.bounds.min[0] + group.bounds.max[0]) > 0)
    assert.ok(actualLigaments.some(s => s.parentId === group.id && s.laterality === side))
  }
  for (const name of ['anterior-talofibular-ligament', 'posterior-talofibular-ligament', 'calcaneofibular-ligament']) {
    assert.equal(structures.get(`joint-ligaments-${name}-${side}`)?.parentId, `joint-region-ankle-${side}`)
  }
  const elbow = structures.get(`joint-region-elbow-${side}`)
  const elbowStructures = model.structures.filter(item => item.parentId === elbow.id)
  assert.equal(elbowStructures.filter(item => item.tissue === 'ligament').length, 4)
  assert.equal(elbowStructures.filter(item => item.tissue === 'joint capsule').length, 1)
  for (const bone of ['humerus', 'radius', 'ulna']) {
    const { bounds, tissue } = structures.get(`joint-bones-${bone}-${side}`)
    assert.equal(tissue, 'bone')
    assert.ok(bounds.min[1] < elbow.bounds.max[1] && bounds.max[1] > elbow.bounds.min[1])
  }
}
assert.ok(actualLigaments.some(s => s.parentId === 'joint-region-spine'))
console.log('Joint atlas: verified 226 skeletal meshes and 266 articular meshes, including 258 selectable ligament surfaces.')
