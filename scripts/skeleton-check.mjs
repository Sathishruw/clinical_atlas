import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Box3, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { sha256 } from './anatomy-pipeline.mjs';

const directory = new URL('../public/anatomy/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('skeleton-manifest.json', directory), 'utf8'));
const { revision, meshes: sources } = JSON.parse(await readFile(new URL('./skeleton-sources.json', import.meta.url), 'utf8'));
const sourceHashes = new Map(sources.map(source => [source.path, source.sha256]));
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const sourceCoverage = {
  head: 2,
  'rib-cage': 25,
  pelvis: 3,
  'arm-left': 5,
  'arm-right': 5,
  'hand-left': 18,
  'hand-right': 18,
  'leg-left': 4,
  'leg-right': 4,
  'foot-left': 17,
  'foot-right': 17,
};

function checkGeometry(node) {
  const { index, attributes } = node.geometry;
  assert.ok(index.count >= 300 && index.count % 3 === 0, node.name);
  assert.equal(attributes.position.count, attributes.normal.count, node.name);
  for (const value of attributes.position.array) assert.ok(Number.isFinite(value), node.name);
  for (const value of index.array) assert.ok(value < attributes.position.count, node.name);
  const normal = new Vector3();
  for (let i = 0; i < attributes.normal.count; i += 1) {
    const length = normal.fromBufferAttribute(attributes.normal, i).length();
    assert.ok(length > 0.98 && length < 1.02, node.name);
  }
}

function centralPoint(box) {
  return box.getCenter(new Vector3());
}

assert.equal(manifest.schemaVersion, 1);
assert.equal(manifest.source.license, 'CC BY 4.0');
assert.equal(manifest.source.revision, revision);
assert.equal(manifest.source.noticeUrl, '/anatomy/skeleton-NOTICE.txt');
const licenseNotice = await readFile(new URL('skeleton-NOTICE.txt', directory), 'utf8');
assert.ok(licenseNotice.includes(revision));
assert.match(licenseNotice, /10\.57967\/hf\/10464/);
assert.match(licenseNotice, /10\.1038\/s41597-022-01905-2/);
assert.deepEqual(Object.keys(manifest.models).sort(), ['female', 'male']);
assert.equal(sourceHashes.size, 285);

for (const [sex, model] of Object.entries(manifest.models)) {
  const coverage = { ...sourceCoverage, spine: sex === 'male' ? 24 : 25 };
  const expectedParts = Object.values(coverage).reduce((total, count) => total + count, 0);
  const { url, bytes: expectedBytes, sha256: expectedHash } = model.layers['full-skeleton'];
  assert.equal(url, `/anatomy/skeleton-${sex}.glb`);
  const data = await readFile(new URL(`skeleton-${sex}.glb`, directory));
  assert.equal(data.length, expectedBytes);
  assert.ok(data.length < 2_500_000);
  assert.equal(sha256(data), expectedHash);
  const { scene } = await loader.parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '');
  scene.updateMatrixWorld(true);
  const entries = new Map(model.structures.map(structure => [structure.id, structure]));
  assert.equal(entries.size, model.structures.length, sex);
  assert.equal(entries.size, expectedParts + Object.keys(coverage).length, sex);

  let meshParts = 0;
  const usedPaths = new Set();
  const boxes = new Map();
  scene.traverse(node => {
    if (node === scene) return;
    const entry = entries.get(node.name);
    assert.ok(entry, node.name);
    assert.equal(entry.nodeName, node.name);
    assert.equal(node.userData.anatomyId, node.name);
    assert.equal(entry.layer, 'full-skeleton');
    assert.equal(entry.tissue, 'bone');
    const box = new Box3().setFromObject(node, true);
    boxes.set(node.name, box);
    for (const edge of ['min', 'max']) {
      assert.ok(box[edge].toArray().every((value, axis) => Math.abs(value - entry.bounds[edge][axis]) < 0.00004), node.name);
    }
    if (node.isMesh) {
      meshParts += 1;
      checkGeometry(node);
      assert.equal(node.parent.name, entry.parentId);
      assert.equal(entry.sourceNodes.length, 1);
      const [path] = entry.sourceNodes;
      const sourceDonor = sex === 'male' ? '01_Male' : '02_Female';
      assert.ok(path.startsWith(`visible_human_3d_models/CT/Mesh/${sourceDonor}/`));
      assert.equal(sourceHashes.get(path), entry.sourceSha256);
      assert.ok(!usedPaths.has(path), node.name);
      usedPaths.add(path);
    }
  });
  assert.equal(meshParts, expectedParts);
  assert.equal(usedPaths.size, expectedParts);
  assert.equal(boxes.size, entries.size);

  for (const [region, count] of Object.entries(coverage)) {
    assert.equal(scene.getObjectByName(`skeleton-group-${region}`).children.length, count, `${sex}/${region}`);
  }
  assert.equal(entries.has('skeleton-vertebra-l6'), sex === 'female');

  const wholeBody = new Box3().setFromObject(scene, true);
  assert.ok(Math.abs(wholeBody.min.y) < 0.00005);
  assert.ok(wholeBody.max.y > 1.60 && wholeBody.max.y < 1.95);
  assert.ok(wholeBody.max.y === boxes.get('skeleton-group-head').max.y);
  const sternum = centralPoint(boxes.get('skeleton-sternum'));
  const spine = centralPoint(boxes.get('skeleton-vertebra-t7'));
  const pelvis = centralPoint(boxes.get('skeleton-group-pelvis'));
  assert.ok(sternum.z > spine.z + 0.08, `${sex} front faces +Z`);
  assert.ok(sternum.y > pelvis.y + 0.25);
  for (const [side, sign] of [['left', 1], ['right', -1]]) {
    const sideCenter = id => centralPoint(boxes.get(`skeleton-${id}-${side}`));
    for (const bone of ['hip', 'femur', 'humerus', 'tibia', 'group-hand', 'group-foot']) {
      assert.ok(sign * sideCenter(bone).x > 0.02, `${sex}/${side}/${bone} is on the wrong side`);
    }
    assert.ok(sideCenter('patella').z > sideCenter('femur').z);
    assert.ok(sideCenter('group-foot').y < 0.10 && sideCenter('tibia').y > 0.20);
  }
  process.stdout.write(`${sex}: verified all ${meshParts} CT mesh nodes in ${Object.keys(coverage).length} regions (${data.length.toLocaleString('en-US')} bytes)\n`);
}
