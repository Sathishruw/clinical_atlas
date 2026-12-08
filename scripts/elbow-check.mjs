import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Box3, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { sha256 } from './anatomy-pipeline.mjs';

const directory = new URL('../public/anatomy/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('elbow-manifest.json', directory), 'utf8'));
const upper = JSON.parse(await readFile(new URL('upper-limb-manifest.json', directory), 'utf8'));
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const anatomy = manifest.models.male;
const sourceAnatomy = upper.models.male;
const attribution = await readFile(new URL('elbow-NOTICE.txt', directory), 'utf8');
const expectedLayers = { 'elbow-bones': 6, 'elbow-connective': 2 };
const nodes = new Map();

assert.equal(manifest.schemaVersion, 1);
assert.deepEqual(Object.keys(manifest.models), ['male']);
assert.equal(manifest.source.license, 'CC BY 4.0');
assert.equal(manifest.source.noticeUrl, '/anatomy/elbow-NOTICE.txt');
assert.ok(attribution.includes(manifest.source.licenseUrl));
assert.equal(anatomy.structures.length, 8);
assert.equal(new Set(anatomy.structures.map(entry => entry.id)).size, 8);
assert.deepEqual(Object.keys(anatomy.layers), Object.keys(expectedLayers));

async function decode(path, expectedBytes, hash) {
  const data = await readFile(new URL(path.split('/').at(-1), directory));
  assert.equal(data.length, expectedBytes);
  assert.equal(sha256(data), hash);
  const { scene } = await loader.parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '');
  scene.updateMatrixWorld(true);
  return scene;
}

const tolerance = 0.00003;
for (const [layer, asset] of Object.entries(anatomy.layers)) {
  const scene = await decode(asset.url, asset.bytes, asset.sha256);
  assert.equal(scene.children.length, expectedLayers[layer]);
  for (const node of scene.children) {
    const entry = anatomy.structures.find(part => part.id === node.name);
    assert.ok(entry && node.isMesh, node.name);
    assert.equal(entry.nodeName, node.name);
    assert.equal(node.userData.anatomyId, entry.id);
    assert.equal(entry.layer, layer);
    assert.equal(entry.tissue, layer === 'elbow-bones' ? 'bone' : 'ligament');
    const sourcePart = sourceAnatomy.structures.find(part => `elbow-${part.id}` === entry.id);
    assert.ok(sourcePart, node.name);
    assert.deepEqual(entry.sourceNodes, sourcePart.sourceNodes);
    assert.equal(entry.concept, sourcePart.concept);
    assert.equal(entry.laterality, sourcePart.laterality);
    const sourceAsset = sourceAnatomy.layers[sourcePart.layer];
    assert.equal(manifest.source.inputAssets[sourceAsset.url.split('/').at(-1)], sourceAsset.sha256);

    const { index, attributes } = node.geometry;
    assert.equal(index.count % 3, 0);
    assert.ok(index.count > 300, node.name);
    assert.equal(attributes.position.count, attributes.normal.count);
    assert.ok(attributes.position.array.every(Number.isFinite), node.name);
    const box = new Box3().setFromObject(node, true);
    assert.ok(!box.isEmpty(), node.name);
    assert.ok(box.min.y >= manifest.source.crop.minY - tolerance, node.name);
    assert.ok(box.max.y <= manifest.source.crop.maxY + tolerance, node.name);
    assert.ok(entry.laterality === 'left' ? box.min.x > 0 : box.max.x < 0, node.name);
    for (const edge of ['min', 'max']) {
      assert.ok(box[edge].toArray().every((value, axis) => Math.abs(value - entry.bounds[edge][axis]) < tolerance), node.name);
    }
    nodes.set(entry.id, node);
  }
}
assert.equal(nodes.size, 8);

function jointVertices(node, distal) {
  const points = [];
  node.traverse(mesh => {
    if (!mesh.isMesh) return;
    const { position } = mesh.geometry.attributes;
    for (let i = 0; i < position.count; i += 1) {
      const point = new Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      if (distal ? point.y < 1.07 : point.y > 1.00) points.push(point);
    }
  });
  assert.ok(points.length > 10, node.name);
  return points;
}

function closestVertices(humerus, forearm) {
  let distanceSquared = Infinity;
  const humerusPoints = jointVertices(humerus, true);
  for (const forearmPoint of jointVertices(forearm, false)) {
    for (const humerusPoint of humerusPoints) {
      distanceSquared = Math.min(distanceSquared, humerusPoint.distanceToSquared(forearmPoint));
    }
  }
  return Math.sqrt(distanceSquared);
}

const sourceBones = sourceAnatomy.layers['upper-limb-bones'];
const parent = await decode(sourceBones.url, sourceBones.bytes, sourceBones.sha256);
for (const side of ['left', 'right']) {
  for (const forearm of ['radius', 'ulna']) {
    const before = closestVertices(parent.getObjectByName(`humerus-${side}`), parent.getObjectByName(`${forearm}-${side}`));
    const after = closestVertices(nodes.get(`elbow-humerus-${side}`), nodes.get(`elbow-${forearm}-${side}`));
    assert.ok(Math.abs(after - before) < tolerance, `${side} humerus and ${forearm} alignment changed`);
    assert.ok(after < 0.006, `${side} humerus and ${forearm} are separated`);
  }
}
console.log('Verified 8 bilateral elbow study structures, cropped geometry, source attribution, and preserved joint spacing.');
