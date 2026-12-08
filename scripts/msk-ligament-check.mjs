import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Box3, Raycaster, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { sha256 } from './anatomy-pipeline.mjs';

const directory = new URL('../public/anatomy/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('lower-limb-manifest.json', directory), 'utf8'));
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const direction = new Vector3(0.0031, 0.001, 1).normalize();
const near = (a, b) => Math.abs(a - b) < 0.00004;

async function decode(name) {
  const bytes = await readFile(new URL(name, directory));
  const { scene } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  scene.updateMatrixWorld(true);
  return { scene, bytes };
}

function insideSkin(mesh, skin) {
  const { index, attributes } = mesh.geometry;
  const positions = attributes.position;
  const ray = new Raycaster();
  const point = new Vector3();
  const vertex = new Vector3();
  const stride = Math.max(1, Math.floor(index.count / 3 / 96)) * 3;
  let inside = 0;
  let samples = 0;
  for (let start = 0; start < index.count; start += stride) {
    point.set(0, 0, 0);
    for (let offset = 0; offset < 3; offset += 1) point.add(vertex.fromBufferAttribute(positions, index.getX(start + offset)));
    ray.set(point.multiplyScalar(1 / 3).applyMatrix4(mesh.matrixWorld), direction);
    if (ray.intersectObject(skin, false).length % 2 === 1) inside += 1;
    samples += 1;
  }
  return inside / samples;
}

assert.equal(manifest.schemaVersion, 1);
assert.equal(manifest.source.license, 'CC BY 4.0');
assert.deepEqual(Object.keys(manifest.models).sort(), ['female', 'male']);
for (const [sex, model] of Object.entries(manifest.models)) {
  const layer = model.layers['ankle-foot'];
  const { scene, bytes } = await decode(`${sex}-ankle-foot.glb`);
  const { scene: body } = await decode(`${sex}-surface.glb`);
  const skin = body.getObjectByName('skin');
  const entries = new Map(model.structures.map(structure => [structure.id, structure]));
  assert.equal(bytes.length, layer.bytes);
  assert.equal(layer.sha256, sha256(bytes));
  assert.equal(entries.size, 8);
  assert.ok(layer.bytes < 100_000);
  for (const [side, sign] of [['left', 1], ['right', -1]]) {
    const registration = manifest.source.registration[sex][side].distalMillimeters;
    for (const anchor of ['tibia', 'fibula']) {
      assert.ok(registration[anchor].median < 4 && registration[anchor].p95 < 8);
    }
    const group = scene.getObjectByName(`ankle-${side}`);
    assert.equal(group.children.length, 3);
    for (const bone of ['talus', 'calcaneus', 'navicular']) {
      const id = `${bone}-${side}`;
      const entry = entries.get(id);
      const node = group.getObjectByName(id);
      assert.ok(node?.isMesh, `${sex}/${id} has no segmentation`);
      assert.equal(entry.laterality, side);
      assert.equal(entry.tissue, 'bone');
      assert.equal(entry.parentId, group.name);
      assert.match(entry.sourceNodes[0], new RegExp(`${bone}_${side}\\.stl$`, 'i'));
      assert.match(manifest.source.inputs[sex][id].sha256, /^[a-f0-9]{64}$/);
      const bounds = new Box3().setFromObject(node, true);
      assert.ok(sign * bounds.getCenter(new Vector3()).x > 0.08, `${sex}/${id} is on the wrong side`);
      assert.ok(bounds.min.y >= 0 && bounds.max.y < 0.115, `${sex}/${id} belongs near the ankle`);
      for (const edge of ['min', 'max']) assert.ok(bounds[edge].toArray().every((value, axis) => near(value, entry.bounds[edge][axis])));
      const containment = insideSkin(node, skin);
      assert.ok(containment >= 0.93, `${sex}/${id} is detached from the skin (${containment.toFixed(2)})`);
    }
  }
  process.stdout.write(`${sex}: verified 6 registered ankle and foot bone meshes (${bytes.length.toLocaleString('en-US')} bytes)\n`);
}
