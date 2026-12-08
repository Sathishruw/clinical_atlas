import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { Matrix3, Vector3 } from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { boundsOf, compactPrimitive, mergeBounds, modelGlb, repairMissingNormals, sha256 } from './anatomy-pipeline.mjs';

const output = fileURLToPath(new URL('../public/anatomy/', import.meta.url));
const dataset = JSON.parse(readFileSync(new URL('./msk-ligament-ankle-data.json', import.meta.url), 'utf8'));
const datasetUrl = 'https://huggingface.co/datasets/BoneHub/visible-human-3d-models';
const layer = 'ankle-foot';
const bones = [
  { name: 'talus', label: 'talus', aliases: ['ankle bone'] },
  { name: 'calcaneus', label: 'calcaneus', aliases: ['heel bone'] },
  { name: 'navicular', label: 'navicular', aliases: ['tarsal navicular'] },
];

const dirFlag = process.argv.indexOf('--source-dir');
const source = dirFlag < 0 ? undefined : process.argv[dirFlag + 1];
if (!source) throw new Error('Usage: node scripts/msk-ligament-ankle.mjs --source-dir path');
await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);

function meshFromSource(mesh, transform) {
  const subject = basename(dirname(dirname(mesh.path)));
  const file = basename(mesh.path);
  const data = readFileSync(join(source, subject, file));
  if (sha256(data) !== mesh.sha256) throw new Error(`Unrecognized source mesh for ${subject}/${file}`);

  const loader = new STLLoader();
  const sourceGeometry = loader.parse(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
  const rotation = new Matrix3().set(...transform.matrix.flat());
  if (Math.abs(rotation.determinant() - 1) > 1e-7) throw new Error(`Expected a rigid rotation for ${subject}/${file}`);
  const translation = new Vector3(...transform.translationMillimeters);
  const position = sourceGeometry.getAttribute('position');
  const normal = sourceGeometry.getAttribute('normal');
  const positions = new Float32Array(position.count * 3);
  const normals = new Float32Array(normal.count * 3);
  const vector = new Vector3();
  for (let vertex = 0; vertex < position.count; vertex += 1) {
    vector.fromBufferAttribute(position, vertex).applyMatrix3(rotation).add(translation).multiplyScalar(0.001)
      .toArray(positions, vertex * 3);
    vector.fromBufferAttribute(normal, vertex).applyMatrix3(rotation).normalize().toArray(normals, vertex * 3);
  }
  sourceGeometry.dispose();
  const geometry = compactPrimitive({ positions, normals, indices: Uint32Array.from({ length: position.count }, (_, index) => index) },
    { target: 1800, error: 0.004 });
  repairMissingNormals(geometry);
  return geometry;
}

function createModel(sex) {
  const glb = modelGlb();
  const structures = [];
  let triangles = 0;
  for (const [side, label] of [['left', 'Left'], ['right', 'Right']]) {
    const parentId = `ankle-${side}`;
    const parent = { id: parentId, label: `${label} ankle and nearby bones`, layer, nodeName: parentId,
      laterality: side, aliases: [`${side} ankle`, `${side} hindfoot`] };
    const root = { name: parentId, extras: { anatomyId: parentId, label: parent.label }, children: [] };
    glb.json.scenes[0].nodes.push(glb.json.nodes.push(root) - 1);
    structures.push(parent);
    const children = bones.map(bone => {
      const id = `${bone.name}-${side}`;
      const sourceMesh = dataset.meshes[sex][id];
      const transform = dataset.transforms[sex][side];
      const geometry = meshFromSource(sourceMesh, transform);
      triangles += geometry.indices.length / 3;
      const entry = { id, label: `${label} ${bone.label}`, layer, nodeName: id, parentId, tissue: 'bone',
        laterality: side, aliases: bone.aliases, sourceNodes: [basename(sourceMesh.path)], bounds: boundsOf(geometry.positions) };
      root.children.push(glb.json.nodes.push({ name: id, mesh: glb.mesh(id, 0xd4c5a6, geometry),
        extras: { anatomyId: id, label: entry.label } }) - 1);
      structures.push(entry);
      return entry;
    });
    parent.bounds = mergeBounds(children.map(child => child.bounds));
  }
  const file = `${sex}-${layer}.glb`;
  const bytes = glb.toBuffer();
  writeFileSync(join(output, file), bytes);
  return { label: sex === 'male' ? 'Male reference' : 'Female reference', structures,
    layers: { [layer]: { url: `/anatomy/${file}`, bytes: bytes.length, sha256: sha256(bytes), meshCount: bones.length * 2, triangles } } };
}

const manifest = {
  schemaVersion: 1,
  source: {
    name: 'BoneHub Visible Human 3D Models',
    release: `2026 · ${dataset.revision.slice(0, 7)}`,
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    url: datasetUrl,
    noticeUrl: '/anatomy/NOTICE.txt',
    note: 'CT-segmented ankle and nearby bones registered to the matched Visible Human reference leg. Registration is approximate.',
    inputs: Object.fromEntries(Object.entries(dataset.meshes).map(([sex, meshes]) => [sex,
      Object.fromEntries(Object.entries(meshes).map(([id, { path, sha256: hash }]) => [id,
        { url: `${datasetUrl}/resolve/${dataset.revision}/${path}`, sha256: hash, file: basename(path) }]))])),
    registration: dataset.transforms,
  },
  models: { male: createModel('male'), female: createModel('female') },
};
writeFileSync(join(output, 'lower-limb-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
