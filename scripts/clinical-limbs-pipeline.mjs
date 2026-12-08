import { readFile, writeFile } from 'node:fs/promises';
import { MeshoptEncoder } from 'meshoptimizer';
import { Matrix3, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { boundsOf, compactPrimitive, modelGlb, sha256 } from './anatomy-pipeline.mjs';

const anatomy = new URL('../public/anatomy/', import.meta.url);
const layer = 'clinical-limbs';
const atlas = JSON.parse(await readFile(new URL('manifest.json', anatomy), 'utf8'));
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

// Coordinates in meters, measured against the source skin in each reference pose.
const armLandmarks = {
  male: { axillaY: 1.23, axillaX: 0.245, shoulderY: 1.53, wristIntercept: { left: 0.87, right: 0.87 } },
  female: { axillaY: 1.15, axillaX: 0.215, shoulderY: 1.39, wristIntercept: { left: 0.764, right: 0.775 } },
};
const terms = {
  arm: { label: 'arm surface', aliases: ['upper limb', 'upper arm', 'forearm', 'elbow'] },
  'lower-leg': { label: 'lower leg surface', aliases: ['lower leg', 'shin', 'calf'] },
  foot: { label: 'foot surface', aliases: ['foot', 'ankle', 'heel', 'toes'] },
};

function skinGeometry(scene, name) {
  const node = scene.getObjectByName(name);
  const mesh = node?.isMesh ? node : node?.children[0];
  if (!mesh?.isMesh || !mesh.geometry.index) throw new Error(`No indexed skin geometry at ${name}`);
  const { attributes, index } = mesh.geometry;
  const positions = new Float32Array(attributes.position.count * 3);
  const normals = new Float32Array(positions.length);
  const normalMatrix = new Matrix3().getNormalMatrix(mesh.matrixWorld);
  const vector = new Vector3();
  for (let vertex = 0; vertex < attributes.position.count; vertex += 1) {
    vector.fromBufferAttribute(attributes.position, vertex).applyMatrix4(mesh.matrixWorld).toArray(positions, vertex * 3);
    vector.fromBufferAttribute(attributes.normal, vertex).applyNormalMatrix(normalMatrix).toArray(normals, vertex * 3);
  }
  return { positions, normals, indices: Uint32Array.from(index.array) };
}

function skinSubset({ positions, normals, indices }, contains) {
  const included = new Uint8Array(positions.length / 3);
  for (let vertex = 0; vertex < included.length; vertex += 1) {
    const offset = vertex * 3;
    included[vertex] = Number(contains(positions[offset], positions[offset + 1]));
  }
  const selected = [];
  for (let offset = 0; offset < indices.length; offset += 3) {
    const a = indices[offset];
    const b = indices[offset + 1];
    const c = indices[offset + 2];
    if (included[a] && included[b] && included[c]) selected.push(a, b, c);
  }
  if (selected.length < 3) throw new Error('A limb boundary excluded the entire skin surface.');
  return compactPrimitive({ positions, normals, indices: Uint32Array.from(selected) }, { target: selected.length / 3 });
}

const source = {
  ...atlas.source,
  note: 'Named regions are open subsets of the Clinical atlas skin surface in its existing pose. The shoulder, wrist, knee, and ankle boundaries are approximate anatomical landmarks.',
  packagedSkin: {},
};
const models = {};
await MeshoptEncoder.ready;
for (const [body, model] of Object.entries(atlas.models)) {
  const surface = model.layers.surface;
  const skin = model.structures.find(structure => structure.id === 'skin');
  const sourcePath = new URL(surface.url.split('/').at(-1), anatomy);
  const bytes = await readFile(sourcePath);
  if (!skin || bytes.length !== surface.bytes || sha256(bytes) !== surface.sha256) throw new Error(`Skin source changed for ${body}.`);
  source.packagedSkin[body] = surface;
  const { scene } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  scene.updateMatrixWorld(true);
  const geometry = skinGeometry(scene, skin.nodeName);
  const glb = modelGlb();
  const { axillaY, axillaX, shoulderY, wristIntercept } = armLandmarks[body];
  const structures = [];
  for (const [side, sign] of [['left', 1], ['right', -1]]) {
    const { bounds: tibia } = model.structures.find(structure => structure.id === `tibia-${side}`);
    const subsets = {
      arm: (x, y) => {
        const lateral = sign * x;
        const trunkEdge = axillaX - Math.max(0, y - axillaY) * 0.13;
        const beyondWrist = lateral >= 0.28 && y <= wristIntercept[side] + 0.45 * lateral;
        return y > wristIntercept[side] + 0.10 && y <= shoulderY && lateral >= trunkEdge && !beyondWrist;
      },
      'lower-leg': (x, y) => sign * x > 0.025 && y >= tibia.min[1] && y <= tibia.max[1],
      foot: (x, y) => sign * x > 0.025 && y < tibia.min[1],
    };
    for (const [region, contains] of Object.entries(subsets)) {
      const id = `${region}-${side}`;
      const label = `${side === 'left' ? 'Left' : 'Right'} ${terms[region].label}`;
      const part = skinSubset(geometry, contains);
      glb.json.scenes[0].nodes.push(glb.json.nodes.push({
        name: id,
        mesh: glb.mesh(id, 0x82919d, part),
        extras: { anatomyId: id, label },
      }) - 1);
      structures.push({
        id, label, layer, nodeName: id, tissue: 'skin', laterality: side, aliases: terms[region].aliases, derivedFrom: skin.id,
        sourceNodes: skin.sourceNodes, bounds: boundsOf(part.positions),
      });
    }
  }
  const file = `${body}-${layer}.glb`;
  const output = glb.toBuffer();
  await writeFile(new URL(file, anatomy), output);
  models[body] = { label: model.label, layers: { [layer]: { url: `/anatomy/${file}`, bytes: output.length, sha256: sha256(output) } }, structures };
}

await writeFile(new URL(`${layer}-manifest.json`, anatomy), `${JSON.stringify({ schemaVersion: 1, source, models }, null, 2)}\n`);
