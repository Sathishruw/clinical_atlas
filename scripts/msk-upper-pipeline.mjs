import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Box3, Group, Matrix4, MeshStandardMaterial } from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'

const sourceDirectory = process.argv[2]
if (!sourceDirectory) throw new Error('Usage: node scripts/msk-upper-pipeline.mjs <extracted BodyParts3D is-a OBJ directory>')

const outputDirectory = fileURLToPath(new URL('../public/anatomy/', import.meta.url))
const downloadDirectory = 'https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/'
const source = {
  name: 'BodyParts3D, Database Center for Life Science',
  release: '4.0',
  url: `${downloadDirectory}README_e.html`,
  archiveUrl: `${downloadDirectory}isa_BP3D_4.0_obj_99.zip`,
  license: 'CC BY 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
  note: 'Separate adult male upper-limb reference. The source mirrors left-side muscle and forearm membrane meshes. Geometry retains the source pose and original relative positions.',
  coordinateSystem: { unit: 'meter', up: '+Y', anterior: '+Z', anatomicalLeft: '+X' },
}

// BodyParts3D uses mm, +Z superior, +X patient left, −Y anterior.
const toAtlasCoordinates = new Matrix4().set(
  0.001, 0, 0, 0,
  0, 0, 0.001, 0,
  0, -0.001, 0, 0,
  0, 0, 0, 1,
)

const layers = {
  'upper-limb-muscles': {
    tissue: 'muscle',
    specifications: [
      { id: 'triceps', label: 'triceps brachii', aliases: ['triceps', 'tricep'], children: [
        { id: 'triceps-long', label: 'long head of triceps brachii', file: 'FJ1479', color: '#af5850' },
        { id: 'triceps-lateral', label: 'lateral head of triceps brachii', file: 'FJ1477', color: '#bf6759' },
        { id: 'triceps-medial', label: 'medial head of triceps brachii', file: 'FJ1480', color: '#8f554f' },
      ] },
      { id: 'biceps-brachii', label: 'biceps brachii', aliases: ['biceps', 'bicep'], children: [
        { id: 'biceps-long', label: 'long head of biceps brachii', file: 'FJ1478', color: '#b56558' },
        { id: 'biceps-short', label: 'short head of biceps brachii', file: 'FJ1512', color: '#ab5850' },
      ] },
      { id: 'deltoid', label: 'deltoid', children: [
        { id: 'deltoid-clavicular', label: 'clavicular part of the deltoid', file: 'FJ1468', color: '#bd766b' },
        { id: 'deltoid-acromial', label: 'acromial part of the deltoid', file: 'FJ1467', color: '#bd7767' },
        { id: 'deltoid-spinal', label: 'spinal part of the deltoid', file: 'FJ1513', color: '#a76155' },
      ] },
      { id: 'brachialis', label: 'brachialis', file: 'FJ1486' },
      { id: 'anconeus', label: 'anconeus', file: 'FJ1485' },
      { id: 'rotator-cuff', label: 'rotator cuff', children: [
        { id: 'supraspinatus', label: 'supraspinatus', file: 'FJ1506' },
        { id: 'infraspinatus', label: 'infraspinatus', file: 'FJ1500' },
        { id: 'subscapularis', label: 'subscapularis', file: 'FJ1504' },
        { id: 'teres-minor', label: 'teres minor', file: 'FJ1508' },
      ] },
      { id: 'teres-major', label: 'teres major', file: 'FJ1507' },
    ],
  },
  'upper-limb-bones': {
    tissue: 'bone',
    specifications: [
      { id: 'clavicle', label: 'clavicle', aliases: ['collarbone'], file: { right: 'FJ3362', left: 'FJ3237' } },
      { id: 'scapula', label: 'scapula', aliases: ['shoulder blade'], file: { right: 'FJ3384', left: 'FJ3279' } },
      { id: 'humerus', label: 'humerus', aliases: ['upper arm bone'], file: { right: 'FJ3368', left: 'FJ3262' } },
      { id: 'radius', label: 'radius', file: { right: 'FJ3349', left: 'FJ3277' } },
      { id: 'ulna', label: 'ulna', file: { right: 'FJ3391', left: 'FJ3286' } },
    ],
  },
  'upper-limb-connective': {
    tissue: 'ligament',
    specifications: [
      { id: 'forearm-interosseous-membrane', label: 'interosseous membrane of the forearm', file: 'FJ1476', aliases: ['forearm syndesmosis'] },
    ],
  },
}

// Three's GLB exporter uses FileReader for binary Blob output.
if (!globalThis.FileReader) {
  globalThis.FileReader = class {
    async readAsArrayBuffer(blob) {
      this.result = await blob.arrayBuffer()
      this.onloadend?.()
    }
  }
}

const loader = new OBJLoader()
const exporter = new GLTFExporter()
const anatomy = { label: 'BodyParts3D adult male reference', layers: {}, structures: [] }
const sourceFiles = {}
const tissueColors = { muscle: '#af6d61', bone: '#c7c1a5', ligament: '#b3bdaf' }
const hash = bytes => createHash('sha256').update(bytes).digest('hex')

function addStructure(parent, spec, layer, tissue, side, parentId) {
  const id = `${spec.id}-${side}`
  const label = `${side === 'left' ? 'Left' : 'Right'} ${spec.label}`
  const node = new Group()
  node.name = id
  node.userData = { anatomyId: id, label }
  parent.add(node)
  const entry = { id, label, layer, nodeName: id, laterality: side, tissue }
  if (spec.aliases) entry.aliases = spec.aliases.flatMap(alias => [alias, `${side} ${alias}`])
  if (parentId) entry.parentId = parentId
  anatomy.structures.push(entry)
  for (const child of spec.children ?? []) addStructure(node, child, layer, tissue, side, id)
  if (spec.file) {
    const representation = typeof spec.file === 'string' ? spec.file + (side === 'left' ? 'M' : '') : spec.file[side]
    const filename = `${representation}.obj`
    const obj = readFileSync(join(sourceDirectory, filename), 'utf8')
    if (!obj.includes('# Compatibility version : 4.0') || !obj.includes(`# File ID : ${representation}\n`)) {
      throw new Error(`Unexpected BodyParts3D source header for ${filename}`)
    }
    const concept = /^# Concept ID : FMA(\d+)$/m.exec(obj)
    if (!concept) throw new Error(`Missing FMA concept for ${filename}`)
    entry.concept = `FMA:${concept[1]}`
    entry.sourceNodes = [representation]
    sourceFiles[filename] = hash(obj)
    const imported = loader.parse(obj)
    for (const mesh of imported.children) {
      if (!mesh.isMesh) throw new Error(`Unexpected non-mesh OBJ object in ${filename}`)
      mesh.name = `${id}-geometry`
      mesh.geometry.applyMatrix4(toAtlasCoordinates)
      mesh.geometry = mergeVertices(mesh.geometry, 0.000001)
      mesh.material = new MeshStandardMaterial({ color: spec.color ?? tissueColors[tissue], roughness: 0.83 })
      node.add(mesh)
    }
  }
  const box = new Box3().setFromObject(node)
  if (box.isEmpty()) throw new Error(`No triangles for ${id}`)
  entry.bounds = { min: box.min.toArray(), max: box.max.toArray() }
  if (side === 'left' ? box.min.x <= 0 : box.max.x >= 0) throw new Error(`Invalid laterality for ${id}`)
}

for (const [layer, { tissue, specifications }] of Object.entries(layers)) {
  const group = new Group()
  for (const side of ['left', 'right']) {
    for (const specification of specifications) addStructure(group, specification, layer, tissue, side)
  }
  const binary = Buffer.from(await exporter.parseAsync(group, { binary: true }))
  const filename = `${layer}.glb`
  anatomy.layers[layer] = { url: `/anatomy/${filename}`, bytes: binary.length, sha256: hash(binary) }
  writeFileSync(join(outputDirectory, filename), binary)
}

const manifest = { schemaVersion: 1, source: { ...source, sourceFiles }, models: { male: anatomy } }
writeFileSync(join(outputDirectory, 'upper-limb-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
console.log(`Created ${anatomy.structures.length} selectable structures across ${Object.keys(layers).length} upper-limb layers.`)
