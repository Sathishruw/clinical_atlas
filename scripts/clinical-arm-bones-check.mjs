import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Box3, Matrix4, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { sha256 } from './anatomy-pipeline.mjs'

const directory = new URL('../public/anatomy/', import.meta.url)
const manifest = JSON.parse(readFileSync(new URL('clinical-arm-bones-manifest.json', directory)))
const clinicalAtlas = JSON.parse(readFileSync(new URL('manifest.json', directory)))
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const sideSign = { left: 1, right: -1 }
const source = manifest.source
const layer = 'clinical-arm-bones'

async function loadAsset(descriptor) {
  const bytes = readFileSync(new URL(descriptor.url.split('/').at(-1), directory))
  assert.equal(bytes.length, descriptor.bytes)
  assert.equal(sha256(bytes), descriptor.sha256)
  const { scene } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')
  scene.updateMatrixWorld(true)
  return scene
}

function meshVertices(mesh) {
  const position = mesh.geometry.attributes.position
  return Array.from({ length: position.count }, (_, index) => (
    new Vector3().fromBufferAttribute(position, index).applyMatrix4(mesh.matrixWorld)
  ))
}

function buildContainment(mesh, vertices) {
  // Index triangles in 1 cm cells along the ray's projection. A vertical ray
  // from each sampled point then only needs to test intersecting skin facets.
  const cellSize = 0.01
  const cells = new Map()
  const key = (x, y) => `${x}:${y}`
  const cell = coordinate => Math.floor(coordinate / cellSize)
  const indices = mesh.geometry.index.array
  for (let i = 0; i < indices.length; i += 3) {
    const a = vertices[indices[i]]
    const b = vertices[indices[i + 1]]
    const c = vertices[indices[i + 2]]
    const bx = b.x - a.x
    const by = b.y - a.y
    const cx = c.x - a.x
    const cy = c.y - a.y
    const determinant = bx * cy - by * cx
    if (Math.abs(determinant) < 1e-12) continue
    const xEnd = cell(Math.max(a.x, b.x, c.x))
    const yEnd = cell(Math.max(a.y, b.y, c.y))
    const facet = { a, b, c, bx, by, cx, cy, determinant }
    for (let x = cell(Math.min(a.x, b.x, c.x)); x <= xEnd; x++) {
      for (let y = cell(Math.min(a.y, b.y, c.y)); y <= yEnd; y++) {
        const id = key(x, y)
        if (!cells.has(id)) cells.set(id, [])
        cells.get(id).push(facet)
      }
    }
  }
  return function inside(point) {
    const intersections = []
    for (const { a, b, c, bx, by, cx, cy, determinant } of cells.get(key(cell(point.x), cell(point.y))) ?? []) {
      const px = point.x - a.x
      const py = point.y - a.y
      const u = (px * cy - py * cx) / determinant
      const v = (bx * py - by * px) / determinant
      if (u >= -1e-8 && v >= -1e-8 && u + v <= 1 + 1e-8) {
        const z = a.z + (b.z - a.z) * u + (c.z - a.z) * v
        if (z > point.z + 1e-6) intersections.push(z)
      }
    }
    intersections.sort((a, b) => a - b)
    return intersections.filter((z, index) => index === 0 || z - intersections[index - 1] > 1e-6).length % 2 === 1
  }
}

function sampledCentres(mesh, vertices) {
  const indices = mesh.geometry.index.array
  const centres = []
  for (let offset = 0; offset < indices.length; offset += 3) {
    const centre = vertices[indices[offset]].clone().add(vertices[indices[offset + 1]]).add(vertices[indices[offset + 2]]).divideScalar(3)
    centres.push(centre)
  }
  return centres
}

function elbowGap(first, second, elbow) {
  const nearby = points => points.filter(point => point.distanceToSquared(elbow) < 0.045 ** 2)
  let clearance = Infinity
  for (const point of nearby(first)) {
    for (const neighbor of nearby(second)) clearance = Math.min(clearance, point.distanceToSquared(neighbor))
  }
  return Math.sqrt(clearance)
}

assert.equal(source.license, 'CC BY-SA 4.0')
const sourceBones = await loadAsset(source.packagedBoneSource)
for (const [body, model] of Object.entries(manifest.models)) {
  assert.equal(model.structures.length, 6)
  const [scene, targetScene] = await Promise.all([loadAsset(model.layers[layer]), loadAsset(source.targetSkin[body])])
  const targetSkin = clinicalAtlas.models[body].structures.find(structure => structure.id === 'skin')
  const skinNode = targetScene.getObjectByName(targetSkin.nodeName)
  const skinMesh = skinNode.isMesh ? skinNode : skinNode.children.find(child => child.isMesh)
  const skinVertices = meshVertices(skinMesh)
  const orient = [point => point, point => new Vector3(point.y, point.z, point.x), point => new Vector3(point.z, point.x, point.y)]
  // Independent axes avoid ambiguous intersections at seams in the reference shell.
  const directedChecks = orient.map(project => buildContainment(skinMesh, skinVertices.map(project)))
  const insideSkin = point => directedChecks.filter((inside, index) => inside(orient[index](point))).length >= 2
  const geometries = new Map()

  for (const entry of model.structures) {
    const id = entry.id
    assert.ok(['left', 'right'].includes(entry.laterality), id)
    assert.equal(entry.parentId, `arm-${entry.laterality}`)
    assert.equal(entry.tissue, 'bone')
    const node = scene.getObjectByName(entry.nodeName)
    const original = sourceBones.getObjectByName(entry.derivedFrom)
    assert.equal(node.userData.anatomyId, id)
    assert.ok(node.isMesh && original.isMesh)
    assert.deepEqual(node.geometry.index.array, original.geometry.index.array)
    const { matrix, scale } = source.registration[body][entry.laterality].placements[id.startsWith('humerus') ? 'upperArm' : 'forearm']
    const transform = new Matrix4().fromArray(matrix)
    assert.ok(scale > 0.8 && scale < 1.15)
    assert.ok(Math.abs(transform.determinant() - scale ** 3) < 1e-8)
    for (const axisScale of new Vector3().setFromMatrixScale(transform)) assert.ok(Math.abs(axisScale - scale) < 1e-8)
    const points = meshVertices(node)
    const originalPoints = meshVertices(original)
    assert.equal(points.length, originalPoints.length)
    assert.ok(points.every((point, index) => point.distanceTo(originalPoints[index].applyMatrix4(transform)) < 0.00005), id)
    // Check triangle centres as well as vertices for any part of a face
    // extending through a narrow skin contour between its three vertices.
    const samples = points.concat(sampledCentres(node, points))
    const outside = samples.filter(point => !insideSkin(point)).length
    assert.equal(outside, 0, `${body} ${id}: ${outside} points outside the reference skin`)
    assert.ok(points.every(point => sideSign[entry.laterality] * point.x > 0), id)
    const bounds = new Box3().setFromPoints(points)
    for (const edge of ['min', 'max']) assert.ok(bounds[edge].distanceTo(new Vector3(...entry.bounds[edge])) < 0.00005, id)
    geometries.set(id, { points, inside: buildContainment(node, points) })
  }

  for (const side of Object.keys(sideSign)) {
    const { elbow } = source.registration[body][side]
    const humerus = geometries.get(`humerus-${side}`)
    for (const name of ['radius', 'ulna']) {
      const forearm = geometries.get(`${name}-${side}`)
      const gap = elbowGap(humerus.points, forearm.points, new Vector3(...elbow))
      assert.ok(gap < 0.005, `${body} ${side} ${name} does not articulate near the elbow`)
      const insideHumerus = forearm.points.filter(humerus.inside).length / forearm.points.length
      const insideForearm = humerus.points.filter(forearm.inside).length / humerus.points.length
      assert.ok(Math.max(insideHumerus, insideForearm) < 0.035, `${body} ${side} ${name} clashes at the elbow: ${insideHumerus}, ${insideForearm}`)
    }
  }
  console.log(`Verified six ${body} arm bones against the source topology, elbow articulation, and Clinical atlas skin.`)
}
