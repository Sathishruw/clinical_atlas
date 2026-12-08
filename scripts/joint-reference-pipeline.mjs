import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'
import { Matrix3, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { boundsOf, compactPrimitive, mergeBounds, modelGlb, repairMissingNormals, sha256 } from './anatomy-pipeline.mjs'

const input = process.argv[2]
if (!input) throw new Error('Usage: node scripts/joint-reference-pipeline.mjs <directory with the three source files>')

const cdn = 'https://cdn.ana3d.app/atlases/z-anatomy'
const noticeUrl = '/anatomy/joint-reference-NOTICE.txt'
const output = new URL('../public/anatomy/', import.meta.url)
const asset = (file, hash) => ({ file, url: `${cdn}/${file}`, sha256: hash })
const source = {
  name: 'Z-Anatomy and Open3DModel, converted by Ana3D',
  release: 'Ana3D Z-Anatomy atlas',
  license: 'CC BY-SA 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
  url: 'https://ana3d.app/en/atlas/z-anatomy/',
  noticeUrl,
  note: 'Adult male educational atlas from Z-Anatomy with contributions by Open3DModel. The bones and ligament surfaces retain their shared atlas coordinates. They are independent of the separate CT skeletons.',
  inputs: {
    manifest: asset('manifest.json', '81cd307aae22a3d70d5892bf6b99003e626879e3fc706086a09adb67e5af1a78'),
    skeletal: asset('skeletal-df122668.glb', 'df12266826bfe9cdb144521c06cc342815a480b1bb9305c23e811c49b6dbb8b3'),
    articular: asset('articular-60f38772.glb', '60f387725ffbb171999837d33f4de41d126d449bd6cc018c7272f20ee35fab0a'),
  },
}

const elbowTissues = /^(Annular_ligament_of_radius|Radial_collateral_ligament|Ulnar_collateral_ligament|Quadrate_ligament|Articular_capsule_of_elbow_joint)$/
const regions = {
  shoulder: /acromio|clavicular|conoid|coracohumeral|glenohumeral|transverse_scapular|transverse_humeral|^Trapezoid_ligament$/i,
  elbow: elbowTissues,
  forearm: /interosseous_membrane_of_forearm/i,
  wrist: /carpal|radio-ulnar|capitohamate|lunotriquetral|piso|scapho|triquetro|trapeziotrapezoidal|trapezoideocapitate|ulnocapitate|ulnolunate|ulnotriquetral|interphalangeal.*hand|Palmar_interphalangeal|wrist/i,
  hip: /sacro-iliac|femoral|pubic_ligament|sacrospinous|sacrotuberous|acetabular|iliolumbar|intercornual|capsule_of_hip/i,
  knee: /cruciate|fibular_head|popliteal|popliteofibular|meniscotibial|meniscopatellar|tibial_collateral|fibular_collateral|ligament_of_knee|capsule_of_knee/i,
  ankle: /talofibular|talocalcaneal|tibiofibular|tibiotalar|tibiocalcaneal|tibionavicular|tarsal|cuneo|cuboideo|calcaneocuboid|calcaneonavicular|calcaneofibular|talonavicular|long_plantar|intersesamoid|interphalangeal.*foot|plantar_interphalangeal|capsule_of_ankle/i,
  spine: /longitudinal_ligament|interspinous|intertransverse|costotransverse|of_head_of_rib|ligamenta_flava|nuchal_ligament|supraspinous/i,
}
const regionLabels = {
  shoulder: 'shoulder ligaments', elbow: 'elbow ligaments', forearm: 'forearm connective tissue',
  wrist: 'wrist and hand ligaments', hip: 'hip and pelvic ligaments', knee: 'knee ligaments',
  ankle: 'ankle and foot ligaments', spine: 'spine and rib ligaments',
}
const nicknames = {
  Anterior_cruciate_ligament: ['ACL'],
  Posterior_cruciate_ligament: ['PCL'],
  Fibular_collateral_ligament: ['LCL', 'lateral collateral ligament of the knee'],
  Deep_part_of_tibial_collateral_ligament: ['MCL', 'medial collateral ligament of the knee'],
  Superficial_part_of_tibial_collateral_ligament: ['MCL', 'medial collateral ligament of the knee'],
  Anterior_talofibular_ligament: ['ATFL', 'lateral ankle ligament'],
  Posterior_talofibular_ligament: ['PTFL', 'lateral ankle ligament'],
  Calcaneofibular_ligament: ['CFL', 'lateral ankle ligament'],
  Plantar_calcaneonavicular_ligament: ['spring ligament'],
  Ulnar_collateral_ligament: ['UCL', 'medial collateral ligament of the elbow'],
  Radial_collateral_ligament: ['RCL', 'lateral collateral ligament of the elbow'],
  Annular_ligament_of_radius: ['annular ligament of the elbow'],
}

function sourceFile(key) {
  const spec = source.inputs[key]
  const bytes = readFileSync(join(input, spec.file))
  assert.equal(sha256(bytes), spec.sha256, `Unexpected source file ${spec.file}`)
  return bytes
}

const catalogue = JSON.parse(sourceFile('manifest'))
assert.equal(catalogue.atlas, 'z-anatomy')
assert.equal(catalogue.license, 'CC-BY-SA-4.0')
await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready])
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)

async function readLayer(key) {
  const data = sourceFile(key)
  const { scene } = await loader.parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '')
  scene.updateMatrixWorld(true)
  const entries = new Map()
  // Three sanitizes some node names. The labels are taken from the pinned glTF,
  // and node order and owner are checked against the corresponding decoded mesh.
  const document = JSON.parse(data.toString('utf8', 20, 20 + data.readUInt32LE(12)))
  const nodes = document.scenes[document.scene ?? 0].nodes.map(index => document.nodes[index])
  assert.equal(scene.children.length, nodes.length)
  for (const [index, node] of nodes.entries()) {
    const mesh = scene.children[index]
    assert.ok(mesh.isMesh && mesh.userData.owner === node.extras.owner, node.name)
    assert.equal(catalogue.elements[node.name]?.group, key)
    const plain = node.name.replace(/-[a-f0-9]{8}$/, '')
    const side = plain.endsWith('.l') ? 'left' : plain.endsWith('.r') ? 'right' : undefined
    const name = side ? plain.slice(0, -2) : plain
    entries.set(node.name, { mesh, name, side, owner: node.extras.owner, nodeName: node.name })
  }
  return [...entries.values()]
}

const [bones, articular] = await Promise.all([readLayer('skeletal'), readLayer('articular')])

function geometryOf(mesh, target) {
  const position = mesh.geometry.attributes.position
  const normal = mesh.geometry.attributes.normal
  const index = mesh.geometry.index
  assert.ok(position && normal && index && position.count === normal.count, mesh.name)
  const positions = new Float32Array(position.count * 3)
  const normals = new Float32Array(normal.count * 3)
  const point = new Vector3()
  const normalMatrix = new Matrix3().getNormalMatrix(mesh.matrixWorld)
  for (let vertex = 0; vertex < position.count; vertex++) {
    point.fromBufferAttribute(position, vertex).applyMatrix4(mesh.matrixWorld).toArray(positions, vertex * 3)
    point.fromBufferAttribute(normal, vertex).applyNormalMatrix(normalMatrix).toArray(normals, vertex * 3)
  }
  assert.ok(mesh.matrixWorld.determinant() > 0, mesh.name)
  const indices = Uint32Array.from({ length: index.count }, (_, i) => index.getX(i))
  const geometry = compactPrimitive({ positions, normals, indices }, { target, error: 0.002 })
  repairMissingNormals(geometry)
  return geometry
}

const humanName = name => name.replaceAll(/_+/g, ' ').trim().replace(/^Vertebra (.+)$/, '$1 vertebra')
const slug = name => name.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const capitalize = name => name[0].toUpperCase() + name.slice(1)
const tissueOf = name => /capsule/i.test(name) ? 'joint capsule' : /membrane/i.test(name) ? 'connective tissue' : 'ligament'
const boneTissue = name => /cartilage/i.test(name) ? 'cartilage' : 'bone'
const boneColor = 0xd5c5a5
const ligamentColor = 0x59979a
const capsuleColor = 0x9ab7bb

function recordLayer(prefix, suffix, entries, config, structures) {
  const layer = `${prefix}-${suffix}`
  const glb = modelGlb()
  const roots = glb.json.scenes[0].nodes
  const groups = new Map()
  const recorded = new Set()

  for (const entry of entries) {
    const { name, mesh, owner, side, nodeName } = entry
    const id = [layer, slug(name), side].filter(Boolean).join('-')
    assert.ok(!recorded.has(id), `Duplicate structure ID ${id}`)
    recorded.add(id)
    const baseLabel = humanName(name)
    const label = side ? `${capitalize(side)} ${baseLabel.toLowerCase().replace(/\bacl\b/i, 'ACL')}` : capitalize(baseLabel)
    const tissue = config.tissue(name)
    const geometry = geometryOf(mesh, config.target)
    const bounds = boundsOf(geometry.positions)
    const group = config.group?.(entry)
    const concept = /^(FMA|TA2):\d+$/.test(owner) ? owner : undefined
    assert.ok(geometry.indices.length >= 9, nodeName)

    const structure = { id, label, layer, nodeName: id, parentId: group?.id, concept, laterality: side, tissue, bounds,
      sourceNodes: [nodeName], sourceOwner: owner, aliases: nicknames[name] }
    const index = glb.json.nodes.push({ name: id, mesh: glb.mesh(id, config.color(tissue), geometry), extras: { anatomyId: id, label } }) - 1
    structures.push(structure)
    if (group) {
      if (!groups.has(group.id)) groups.set(group.id, { group, indices: [], bounds: [] })
      const parent = groups.get(group.id)
      parent.indices.push(index)
      parent.bounds.push(bounds)
    } else roots.push(index)
  }

  for (const { group, indices, bounds } of groups.values()) {
    const { id, label, side } = group
    roots.push(glb.json.nodes.push({ name: id, children: indices, extras: { anatomyId: id, label } }) - 1)
    structures.push({ id, label, layer, nodeName: id, laterality: side, bounds: mergeBounds(bounds) })
  }
  const bytes = glb.toBuffer()
  const file = `${layer}.glb`
  writeFileSync(new URL(file, output), bytes)
  return [layer, { url: `/anatomy/${file}`, bytes: bytes.length, sha256: sha256(bytes), meshCount: recorded.size }]
}

function jointGroup({ name, side }) {
  const region = Object.keys(regions).find(region => regions[region].test(name))
  if (!region) return
  const sidedRegion = region === 'spine' ? undefined : side
  const id = ['joint-region', region, sidedRegion].filter(Boolean).join('-')
  const label = sidedRegion ? `${capitalize(sidedRegion)} ${regionLabels[region]}` : capitalize(regionLabels[region])
  return { id, label, side: sidedRegion }
}

function makeModel(prefix, title, boneEntries, ligamentEntries, bonesGroup, ligamentGroup) {
  const structures = []
  const layers = Object.fromEntries([
    recordLayer(prefix, 'bones', boneEntries, {
      tissue: boneTissue, target: 3500, color: () => boneColor, group: bonesGroup,
    }, structures),
    recordLayer(prefix, 'ligaments', ligamentEntries, {
      tissue: tissueOf, target: 1500, color: tissue => tissue === 'ligament' ? ligamentColor : capsuleColor,
      group: ligamentGroup,
    }, structures),
  ])
  const manifest = { schemaVersion: 1, source, models: { male: { label: title, layers, structures } } }
  writeFileSync(new URL(`${prefix}-reference-manifest.json`, output), JSON.stringify(manifest, null, 2) + '\n')
  console.log(`${title}: ${boneEntries.length} bones and ${ligamentEntries.length} connective tissue meshes`)
}

const boneContext = bones.filter(({ name }) => !/(Arytenoid|Corniculate|alar_cartilage|nasal_septal_cartilage|sinus_of|cells_of_ethmoid|canine|molar|incisor)/i.test(name))
const connective = articular.filter(entry => /ligament|capsule_of_(elbow|hip|knee|ankle)|interosseous_membrane_of_forearm/i.test(entry.name) && jointGroup(entry))
makeModel('joint', 'Joint and ligament reference', boneContext, connective, undefined, jointGroup)
