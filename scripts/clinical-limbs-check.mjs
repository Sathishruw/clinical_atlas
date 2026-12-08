import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Box3, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { sha256 } from './anatomy-pipeline.mjs';

const directory = new URL('../public/anatomy/', import.meta.url);
const layer = 'clinical-limbs';
const manifest = JSON.parse(await readFile(new URL(`${layer}-manifest.json`, directory), 'utf8'));
const atlas = JSON.parse(await readFile(new URL('manifest.json', directory), 'utf8'));
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const tolerance = 0.00004;
const cell = coordinate => Math.floor(coordinate / tolerance);
const key = (x, y, z) => `${x}/${y}/${z}`;
const triangleKey = (a, b, c) => [a, b, c].sort((left, right) => left - right).join('/');
const expected = ['arm-left', 'arm-right', 'foot-left', 'foot-right', 'lower-leg-left', 'lower-leg-right'];

async function decode(asset) {
  const bytes = await readFile(new URL(asset.url.split('/').at(-1), directory));
  assert.equal(bytes.length, asset.bytes);
  assert.equal(sha256(bytes), asset.sha256);
  const { scene } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  scene.updateMatrixWorld(true);
  return scene;
}

function meshFor(node) {
  const mesh = node?.isMesh ? node : node?.children[0];
  assert.ok(mesh?.isMesh && mesh.geometry.index);
  return mesh;
}

function worldPositions(mesh) {
  const position = mesh.geometry.attributes.position;
  return Array.from({ length: position.count }, (_, index) =>
    new Vector3().fromBufferAttribute(position, index).applyMatrix4(mesh.matrixWorld));
}

for (const body of ['male', 'female']) {
  const model = manifest.models[body];
  const sourceAsset = atlas.models[body].layers.surface;
  assert.deepEqual(sourceAsset, manifest.source.packagedSkin[body]);
  const [sourceScene, regionScene] = await Promise.all([decode(sourceAsset), decode(model.layers[layer])]);
  const sourceMesh = meshFor(sourceScene.getObjectByName('skin'));
  const sourcePositions = worldPositions(sourceMesh);
  const cells = new Map();
  for (let index = 0; index < sourcePositions.length; index += 1) {
    const { x, y, z } = sourcePositions[index];
    const id = key(cell(x), cell(y), cell(z));
    const points = cells.get(id) ?? [];
    points.push(index);
    cells.set(id, points);
  }
  const sourceIndices = sourceMesh.geometry.index.array;
  const sourceTriangles = new Set();
  for (let offset = 0; offset < sourceIndices.length; offset += 3) {
    sourceTriangles.add(triangleKey(sourceIndices[offset], sourceIndices[offset + 1], sourceIndices[offset + 2]));
  }
  assert.deepEqual(model.structures.map(structure => structure.id).sort(), expected);
  for (const structure of model.structures) {
    assert.equal(structure.derivedFrom, 'skin');
    const node = regionScene.getObjectByName(structure.nodeName);
    assert.equal(node?.userData.anatomyId, structure.id);
    const mesh = meshFor(node);
    const positions = worldPositions(mesh);
    const bounds = new Box3().setFromPoints(positions);
    for (const end of ['min', 'max']) {
      assert.ok(bounds[end].toArray().every((value, axis) => Math.abs(value - structure.bounds[end][axis]) <= tolerance));
    }
    assert.ok(structure.laterality === 'left' ? bounds.min.x > 0 : bounds.max.x < 0);
    const candidates = positions.map(point => {
      const [x, y, z] = point.toArray().map(cell);
      const nearby = [];
      for (const dx of [-1, 0, 1]) {
        for (const dy of [-1, 0, 1]) {
          for (const dz of [-1, 0, 1]) {
            nearby.push(...(cells.get(key(x + dx, y + dy, z + dz)) ?? []));
          }
        }
      }
      return nearby.filter(index => sourcePositions[index].distanceToSquared(point) <= tolerance ** 2);
    });
    const indices = mesh.geometry.index.array;
    assert.ok(indices.length >= 3000, `${body}/${structure.id} has too little surface geometry`);
    for (let offset = 0; offset < indices.length; offset += 3) {
      const a = candidates[indices[offset]];
      const b = candidates[indices[offset + 1]];
      const c = candidates[indices[offset + 2]];
      assert.ok(a.some(first => b.some(second => c.some(third => sourceTriangles.has(triangleKey(first, second, third))))),
        `${body}/${structure.id} contains a triangle outside the clinical reference skin`);
    }
  }
  console.log(`Verified all six ${body} limb surfaces against the original reference skin triangles.`);
}
