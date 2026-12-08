import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { MeshoptEncoder } from 'meshoptimizer'
import { Matrix3, Matrix4, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { boundsOf, modelGlb, sha256 } from './anatomy-pipeline.mjs'

const directory = new URL('../public/anatomy/', import.meta.url)
const layer = 'clinical-arm-bones'
const jointAtlas = JSON.parse(readFileSync(new URL('joint-reference-manifest.json', directory)))
const clinicalAtlas = JSON.parse(readFileSync(new URL('manifest.json', directory)))
const boneReference = jointAtlas.models.male
const input = boneReference.layers['joint-bones']
const inputBytes = readFileSync(new URL('joint-bones.glb', directory))
assert.equal(sha256(inputBytes), input.sha256)

// Metres in the original Z-Anatomy atlas. The humeral head center is fitted
// to the proximal articular surface. The other points are the centers of the
// elbow articulation and distal radial/ulnar surfaces in the same pose.
const sourceLandmarks = {
  shoulder: [0.16795, 1.3834, -0.02638],
  elbow: [0.216, 1.102, -0.036],
  wrist: [0.2593, 0.8629, 0.0144],
  lateral: [1, 0, 0],
}

// Independent placement from HRA skin cross-sections at each joint, with the
// transverse wrist axis constrained by the radial/thumb side. The forearm
// landmarks were refined against skin coverage on the female reference.
const targetLandmarks = {
  male: {
    left: { shoulder: [0.185, 1.49, -0.03], elbow: [0.271, 1.225, -0.024], wrist: [0.378, 1.034, -0.008], shoulderLateral: [0.77, 0.47, 0.43], wristLateral: [0.77, 0.47, 0.43] },
    right: { shoulder: [-0.180, 1.49, -0.03], elbow: [-0.267, 1.225, -0.025], wrist: [-0.382, 1.032, -0.009], shoulderLateral: [-0.76, 0.49, 0.43], wristLateral: [-0.76, 0.49, 0.43] },
  },
  female: {
    left: { shoulder: [0.171, 1.35, -0.105], elbow: [0.241, 1.10, -0.08], wrist: [0.35238, 0.89704, -0.04522], shoulderLateral: [0.68, 0.47, 0.56], wristLateral: [0.68, 0.47, 0.3301] },
    right: { shoulder: [-0.185, 1.35, -0.107], elbow: [-0.252, 1.10, -0.08], wrist: [-0.36410, 0.89686, -0.04465], shoulderLateral: [-0.68, 0.47, 0.56], wristLateral: [-0.68, 0.47, 0.3477] },
  },
}

const boneSpecs = {
  humerus: { frame: 'upperArm', aliases: ['upper arm bone'] },
  radius: { frame: 'forearm', aliases: ['forearm bone', 'thumb-side forearm bone'] },
  ulna: { frame: 'forearm', aliases: ['forearm bone', 'little-finger-side forearm bone'] },
}

const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  .parseAsync(inputBytes.buffer.slice(inputBytes.byteOffset, inputBytes.byteOffset + inputBytes.byteLength), '')
scene.updateMatrixWorld(true)
await MeshoptEncoder.ready

function frame(from, to, lateral) {
  const longitudinal = to.clone().sub(from).normalize()
  const anterior = new Vector3().crossVectors(longitudinal, lateral).normalize()
  const transverse = new Vector3().crossVectors(anterior, longitudinal)
  return new Matrix4().makeBasis(transverse, longitudinal, anterior)
}

function placement(from, to, fromLateral, targetFrom, targetTo, targetLateral) {
  const scale = targetFrom.distanceTo(targetTo) / from.distanceTo(to)
  const rotation = frame(targetFrom, targetTo, targetLateral).multiply(frame(from, to, fromLateral).transpose())
  assert.ok(Math.abs(rotation.determinant() - 1) < 1e-8)
  const offset = targetTo.clone().sub(to.clone().applyMatrix4(rotation).multiplyScalar(scale))
  const matrix = rotation.scale(new Vector3(scale, scale, scale)).setPosition(offset)
  return { scale, matrix }
}

function geometryOf(mesh, matrix) {
  const { position, normal } = mesh.geometry.attributes
  assert.ok(position && normal && mesh.geometry.index)
  const world = matrix.clone().multiply(mesh.matrixWorld)
  const normalMatrix = new Matrix3().getNormalMatrix(world)
  const positions = new Float32Array(position.count * 3)
  const normals = new Float32Array(normal.count * 3)
  const point = new Vector3()
  for (let i = 0; i < position.count; ++i) {
    point.fromBufferAttribute(position, i).applyMatrix4(world).toArray(positions, i * 3)
    point.fromBufferAttribute(normal, i).applyNormalMatrix(normalMatrix).toArray(normals, i * 3)
  }
  return { positions, normals, indices: Uint32Array.from(mesh.geometry.index.array) }
}

const registration = {}
const models = {}
for (const [body, bodyLandmarks] of Object.entries(targetLandmarks)) {
  registration[body] = {}
  const model = clinicalAtlas.models[body]
  const skinFile = model.layers.surface
  assert.equal(sha256(readFileSync(new URL(`${body}-surface.glb`, directory))), skinFile.sha256)
  const glb = modelGlb()
  const structures = []
  for (const [side, landmarks] of Object.entries(bodyLandmarks)) {
    const sign = side === 'left' ? 1 : -1
    const native = Object.fromEntries(Object.entries(sourceLandmarks).map(([key, [x, y, z]]) => [key, new Vector3(x * sign, y, z)]))
    const placed = Object.fromEntries(Object.entries(landmarks).map(([key, xyz]) => [key, new Vector3(...xyz)]))
    const frames = {
      upperArm: placement(native.shoulder, native.elbow, native.lateral, placed.shoulder, placed.elbow, placed.shoulderLateral),
      forearm: placement(native.elbow, native.wrist, native.lateral, placed.elbow, placed.wrist, placed.wristLateral),
    }
    registration[body][side] = {
      ...landmarks,
      placements: Object.fromEntries(Object.entries(frames).map(([key, { matrix, scale }]) => [key, { scale, matrix: matrix.toArray() }])),
    }
    for (const [name, { frame: key, aliases }] of Object.entries(boneSpecs)) {
      const id = `${name}-${side}`
      const reference = boneReference.structures.find(structure => structure.id === `joint-bones-${id}`)
      const mesh = reference && scene.getObjectByName(reference.nodeName)
      assert.ok(mesh?.isMesh, `Missing source mesh ${id}`)
      const geometry = geometryOf(mesh, frames[key].matrix)
      const { concept, label, sourceNodes, sourceOwner, tissue } = reference
      const parentId = `arm-${side}`
      structures.push({ id, label, layer, nodeName: id, parentId, laterality: side, concept, tissue,
        aliases, sourceNodes, sourceOwner, derivedFrom: reference.id, bounds: boundsOf(geometry.positions) })
      glb.json.scenes[0].nodes.push(glb.json.nodes.push({ name: id, mesh: glb.mesh(id, 0xd4c5a6, geometry),
        extras: { anatomyId: id, label } }) - 1)
    }
  }
  const file = `${body}-${layer}.glb`
  const output = glb.toBuffer()
  writeFileSync(new URL(file, directory), output)
  models[body] = { label: model.label, structures, layers: { [layer]: { url: `/anatomy/${file}`, bytes: output.length, sha256: sha256(output) } } }
}

const source = {
  ...jointAtlas.source,
  noticeUrl: '/anatomy/clinical-arm-bones-NOTICE.txt',
  note: 'Z-Anatomy bone surfaces fitted to the Clinical atlas skin using shoulder, elbow, and wrist landmarks. Their placement is approximate and the source bones come from a separate adult male reference.',
  packagedBoneSource: input,
  targetSkin: Object.fromEntries(Object.entries(clinicalAtlas.models).map(([body, model]) => [body, model.layers.surface])),
  sourceLandmarks,
  registration,
}

writeFileSync(new URL(`${layer}-manifest.json`, directory), `${JSON.stringify({ schemaVersion: 1, source, models }, null, 2)}\n`)
