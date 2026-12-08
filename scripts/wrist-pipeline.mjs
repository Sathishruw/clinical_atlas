import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { Box3, DoubleSide, Group, Matrix4, Mesh, MeshStandardMaterial } from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js'
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'

const archive = process.argv[2]
if (!archive) throw new Error('Usage: node scripts/wrist-pipeline.mjs <forearm_model.zip>')

const outputDirectory = new URL('../public/anatomy/', import.meta.url)
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const archiveSha256 = '9e88aaf7a87722019f8f947ccfc3fdf84d259715936d00ddd2ba2f713c436ee3'
if (digest(readFileSync(archive)) !== archiveSha256) throw new Error('The Zenodo source archive checksum did not match the pinned release.')

const source = {
  name: 'Hamze et al. – A 3D geometric model for the human forearm',
  release: '2020 · v1',
  license: 'CC BY 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
  url: 'https://zenodo.org/records/3728255',
  note: 'A single forearm research model. The ligament surfaces were modeled by the authors around anatomical attachment sites. Structures retain their relative pose in the source model.',
  archiveSha256,
}

const bones = [
  ['Radius', 'Radius', ['forearm bone']],
  ['Ulna', 'Ulna', ['forearm bone']],
  ['Scaphoid', 'Scaphoid'],
  ['Lunate', 'Lunate'],
  ['Triquetrum', 'Triquetrum'],
  ['Pisiform', 'Pisiform'],
  ['Trapezium', 'Trapezium'],
  ['Trapezoid', 'Trapezoid'],
  ['Capitate', 'Capitate'],
  ['Hamate', 'Hamate'],
  ['MetaCarpal', 'Metacarpals (grouped)', ['hand bones']],
]

const wristLigaments = [
  ['DRCL1', 'Dorsal radiocarpal ligament (bundle 1)', ['DRC']],
  ['DRCL2', 'Dorsal radiocarpal ligament (bundle 2)', ['DRC']],
  ['DRUL1', 'Dorsal radioulnar ligament (bundle 1)', ['TFCC']],
  ['DRUL2', 'Dorsal radioulnar ligament (bundle 2)', ['TFCC']],
  ['PRUL1', 'Palmar radioulnar ligament (bundle 1)', ['volar radioulnar ligament', 'TFCC']],
  ['PRUL2', 'Palmar radioulnar ligament (bundle 2)', ['volar radioulnar ligament', 'TFCC']],
  ['PUCL1', 'Palmar ulnocarpal ligament (bundle 1)', ['volar ulnocarpal ligament']],
  ['PUCL2', 'Palmar ulnocarpal ligament (bundle 2)', ['volar ulnocarpal ligament']],
  ['PUCL3', 'Palmar ulnocarpal ligament (bundle 3)', ['volar ulnocarpal ligament']],
  ['LRLL', 'Long radiolunate ligament'],
  ['SRLL', 'Short radiolunate ligament'],
  ['RCOL', 'Radial collateral ligament of the wrist'],
  ['RCAL', 'Radiocapitate ligament', ['radioscaphocapitate ligament']],
  ['UCL', 'Ulnar collateral ligament of the wrist'],
  ['ULL', 'Ulnolunate ligament'],
]

const forearmLigaments = [
  ['POC', 'Proximal oblique cord', ['oblique ligament', 'ligament of Weitbrecht']],
  ['DOAC', 'Dorsal oblique accessory cord'],
  ['CBP', 'Central band (proximal part)'],
  ['CBD', 'Central band (distal part)'],
  ['AB', 'Accessory band'],
  ['DOB', 'Distal oblique bundle', ['distal oblique band']],
]

const cartilage = [
  ['disc', 'Triangular fibrocartilage disc', ['TFCC', 'articular disc']],
  ['radius_cartilage', 'Distal radius articular cartilage'],
  ['ulna_cartilage', 'Distal ulna articular cartilage'],
]

// Rotate the shared source coordinate frame to Y-up, with the palmar side forward.
const toAtlasCoordinates = new Matrix4().set(
  0, -0.001, 0, 0.133,
  0, 0, -0.001, -0.114,
  0.001, 0, 0, 0.010,
  0, 0, 0, 1,
)

if (!globalThis.FileReader) {
  globalThis.FileReader = class {
    async readAsArrayBuffer(blob) {
      this.result = await blob.arrayBuffer()
      this.onloadend?.()
    }
  }
}

const obj = new OBJLoader()
const ply = new PLYLoader()
const exporter = new GLTFExporter()
const model = { label: 'Wrist and forearm research model', layers: {}, structures: [] }
const sourceFiles = {}
const colors = { bone: '#dbc9aa', ligament: '#77a799', cartilage: '#7b9dba' }

function register(group, id, label, layer, metadata) {
  group.name = id
  group.userData = { anatomyId: id, label }
  const box = new Box3().setFromObject(group)
  if (box.isEmpty()) throw new Error(`No geometry for ${id}`)
  model.structures.push({ id, label, nodeName: id, layer, ...metadata, bounds: { min: box.min.toArray(), max: box.max.toArray() } })
}

function addSurface(group, kind, layer, id, path, label, aliases = [], parentId) {
  const sourcePath = `forearm_model/${path}`
  const bytes = execFileSync('unzip', ['-p', archive, sourcePath], { maxBuffer: 2_000_000 })
  sourceFiles[sourcePath] = digest(bytes)
  const node = new Group()
  const decoded = path.endsWith('.obj')
    ? obj.parse(bytes.toString('utf8')).children.map(mesh => mesh.geometry)
    : [ply.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))]

  for (const surface of decoded) {
    surface.deleteAttribute('normal')
    surface.applyMatrix4(toAtlasCoordinates)
    const geometry = mergeVertices(surface, 0.000001)
    geometry.computeVertexNormals()
    node.add(new Mesh(geometry, new MeshStandardMaterial({ color: colors[kind], roughness: 0.79, side: DoubleSide })))
  }
  group.add(node)
  register(node, id, label, layer, { tissue: kind, aliases, parentId, sourceNodes: [sourcePath] })
}

async function save(layer, group) {
  const filename = `${layer}.glb`
  const bytes = Buffer.from(await exporter.parseAsync(group, { binary: true }))
  model.layers[layer] = { url: `/anatomy/${filename}`, bytes: bytes.length, sha256: digest(bytes) }
  writeFileSync(new URL(filename, outputDirectory), bytes)
}

const boneGroup = new Group()
for (const [file, label, aliases] of bones) {
  addSurface(boneGroup, 'bone', 'wrist-bones', `wrist-bone-${file.toLowerCase()}`, `bones/${file}.obj`, label, aliases)
}
await save('wrist-bones', boneGroup)

const jointGroups = new Group()
for (const [id, label, entries, aliases] of [
  ['wrist-ligaments', 'Wrist ligaments', wristLigaments, ['carpal ligaments', 'wrist joint']],
  ['forearm-ligaments', 'Forearm interosseous membrane', forearmLigaments, ['forearm ligaments', 'radioulnar syndesmosis']],
]) {
  const group = new Group()
  jointGroups.add(group)
  for (const [file, label, aliases] of entries) {
    addSurface(group, 'ligament', 'wrist-ligaments', `wrist-ligament-${file.toLowerCase()}`, `ligaments/${file}.obj`, label, [file, ...aliases ?? []], id)
  }
  register(group, id, label, 'wrist-ligaments', { tissue: 'region', aliases })
}
await save('wrist-ligaments', jointGroups)

const cartilageGroup = new Group()
for (const [file, label, aliases] of cartilage) {
  addSurface(cartilageGroup, 'cartilage', 'wrist-cartilage', `wrist-${file.replaceAll('_', '-')}`, `discs/${file}_pt609.ply`, label, aliases)
}
await save('wrist-cartilage', cartilageGroup)

const manifest = { schemaVersion: 1, source: { ...source, sourceFiles }, models: { male: model } }
writeFileSync(new URL('wrist-manifest.json', outputDirectory), `${JSON.stringify(manifest, null, 2)}\n`)
console.log(`Packaged ${model.structures.length} selectable structures in ${Object.keys(model.layers).length} wrist and forearm layers.`)
