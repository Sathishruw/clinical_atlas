import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { Box3, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const atlasDirectory = new URL('../public/anatomy/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('manifest.json', atlasDirectory), 'utf8'));
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const near = (a, b, tolerance = 0.00004) => Math.abs(a - b) <= tolerance;
const midpoint = ({ min, max }, axis) => (min[axis] + max[axis]) / 2;

function assertSurfaceSubset(source, regions) {
  // Separately encoded component exponents can introduce micrometer-level differences.
  const cellSize = 0.00004;
  const cells = new Map();
  const cell = (point) => point.map((value) => Math.floor(value / cellSize));
  const key = (x, y, z) => [x, y, z].join('/');
  const position = (attribute, index) => [attribute.getX(index), attribute.getY(index), attribute.getZ(index)];
  for (let index = 0; index < source.count; index += 1) {
    const point = position(source, index);
    const id = key(...cell(point));
    const points = cells.get(id) ?? [];
    points.push(point);
    cells.set(id, points);
  }
  for (const [id, region] of regions) {
    for (let index = 0; index < region.count; index += 1) {
      const point = position(region, index);
      const [x, y, z] = cell(point);
      let found = false;
      for (const dx of [-1, 0, 1]) {
        for (const dy of [-1, 0, 1]) {
          for (const dz of [-1, 0, 1]) {
            const nearby = cells.get(key(x + dx, y + dy, z + dz)) ?? [];
            found ||= nearby.some((sourcePoint) => sourcePoint.every((value, axis) => near(value, point[axis])));
          }
        }
      }
      assert.ok(found, `${id} contains geometry detached from the reference skin`);
    }
  }
}

assert.equal(manifest.schemaVersion, 1);
assert.equal(manifest.source.coordinateSystem.anatomicalLeft, '+X');
assert.match(await readFile(new URL('NOTICE.txt', atlasDirectory), 'utf8'), /Creative Commons Attribution 4\.0/);

for (const [sex, model] of Object.entries(manifest.models)) {
  let bytes = 0;
  const surface = new Map();
  const structures = new Map(model.structures.map((structure) => [structure.id, structure]));
  assert.equal(structures.size, model.structures.length, `${sex} repeats structure IDs`);
  for (const [layer, asset] of Object.entries(model.layers)) {
    const glb = await readFile(new URL(basename(asset.url), atlasDirectory));
    assert.equal(glb.length, asset.bytes);
    assert.equal(createHash('sha256').update(glb).digest('hex'), asset.sha256);
    const { scene } = await loader.parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '');
    scene.updateMatrixWorld(true);
    const objects = new Map();
    let triangleCount = 0;
    let meshCount = 0;
    scene.traverse((object) => {
      if (object === scene) return;
      if (object.userData.anatomyId) {
        assert.ok(!objects.has(object.name), `${sex}/${layer} repeats node ${object.name}`);
        objects.set(object.name, object);
      } else {
        assert.ok(object.isMesh && object.parent.userData.anatomyId,
          `Mesh ${object.name} has no selectable parent`);
      }
      if (!object.isMesh) return;
      assert.ok(!object.children.length, `Toggling ${object.name} could hide selectable descendants`);
      meshCount += 1;
      const { index, attributes } = object.geometry;
      assert.ok(index.count >= 3 && index.count % 3 === 0);
      triangleCount += index.count / 3;
      for (const vertexIndex of index.array) {
        assert.ok(vertexIndex < attributes.position.count, `${object.name} has an out-of-range vertex index`);
      }
      for (let vertex = 0; vertex < attributes.normal.count; vertex += 1) {
        const normal = new Vector3().fromBufferAttribute(attributes.normal, vertex);
        assert.ok(near(normal.length(), 1, 0.002), `${object.name} has an invalid normal`);
      }
    });
    const expected = [...structures.values()].filter((structure) => structure.layer === layer);
    assert.equal(objects.size, expected.length);
    assert.equal(meshCount, asset.meshCount);
    assert.equal(triangleCount, asset.triangles);
    for (const structure of expected) {
      const object = objects.get(structure.nodeName);
      assert.ok(object, `Missing ${sex}/${layer}/${structure.nodeName}`);
      assert.equal(object.userData.anatomyId, structure.id);
      assert.equal(object.parent === scene ? undefined : object.parent.name, structure.parentId);
      const bounds = new Box3().setFromObject(object, true);
      for (const key of ['min', 'max']) {
        assert.ok(bounds[key].toArray().every((value, axis) => near(value, structure.bounds[key][axis])),
          `Decoded ${key} bounds disagree for ${sex}/${structure.id}`);
      }
      if (layer === 'surface' || layer === 'body-regions') {
        surface.set(structure.id, object.geometry.getAttribute('position'));
      }
    }
    bytes += glb.length;
  }
  const bounds = (id) => {
    assert.ok(structures.has(id), `Missing ${sex}/${id}`);
    return structures.get(id).bounds;
  };
  const skin = bounds('skin');
  assert.ok(near(skin.min[1], 0, 0.001) && skin.max[1] > 1.6 && skin.max[1] < 1.9);
  const head = bounds('head-region');
  const leftHand = bounds('hand-left');
  const rightHand = bounds('hand-right');
  assert.ok(near(head.max[1], skin.max[1]) && near(leftHand.max[0], skin.max[0]) && near(rightHand.min[0], skin.min[0]));
  assert.ok(head.min[1] > 0.85 * skin.max[1] && head.min[0] > -0.12 && head.max[0] < 0.12);
  assert.ok(leftHand.min[0] > 0.3 && rightHand.max[0] < -0.3 && leftHand.max[1] < 1.1 && rightHand.max[1] < 1.1);
  assert.deepEqual([...surface.keys()].sort(), ['hand-left', 'hand-right', 'head-region', 'skin']);
  const skinGeometry = surface.get('skin');
  surface.delete('skin');
  for (const id of surface.keys()) assert.equal(structures.get(id).derivedFrom, 'skin');
  assertSurfaceSubset(skinGeometry, surface);
  for (const pair of ['lung', 'kidney', 'knee', 'kidney-cortex', 'renal-pelvis', 'femur', 'knee-patella']) {
    assert.ok(midpoint(bounds(`${pair}-left`), 0) > 0.01);
    assert.ok(midpoint(bounds(`${pair}-right`), 0) < -0.01);
  }
  const kneeTissues = {
    'knee-acl': 'ligament', 'knee-pcl': 'ligament', 'knee-lcl': 'ligament', 'knee-mcl': 'ligament',
    'knee-anterolateral-ligament': 'ligament', 'knee-patellar-ligament': 'ligament',
    'knee-quadriceps-tendon': 'tendon', 'knee-meniscus': 'cartilage', 'knee-articular-cartilage': 'cartilage',
  };
  for (const [side, sign] of [['left', 1], ['right', -1]]) {
    const nodes = new Set();
    for (const [stem, tissue] of Object.entries(kneeTissues)) {
      const id = `${stem}-${side}`;
      const member = structures.get(id);
      assert.equal(member?.tissue, tissue, `${sex}/${id} must have its own ${tissue} mesh`);
      assert.equal(member?.laterality, side);
      assert.ok(sign * midpoint(bounds(id), 0) > 0.01);
      assert.equal(member.sourceNodes.length, 1);
      assert.ok(!nodes.has(member.sourceNodes[0]), `${sex}/${id} repeats a knee source node`);
      nodes.add(member.sourceNodes[0]);
    }
    assert.equal(structures.get(`rectus-femoris-${side}`)?.tissue, 'muscle');
    assert.equal(structures.get(`eye-superior-rectus-${side}`)?.tissue, 'muscle');
    assert.ok(midpoint(bounds(`knee-quadriceps-tendon-${side}`), 1) > midpoint(bounds(`knee-patellar-ligament-${side}`), 1));
  }
  assert.ok(midpoint(bounds('brain'), 1) > midpoint(bounds('trachea'), 1));
  assert.ok(midpoint(bounds('trachea'), 1) > midpoint(bounds('heart'), 1));
  assert.ok(midpoint(bounds('heart'), 1) > midpoint(bounds('kidneys'), 1));
  assert.ok(midpoint(bounds('kidneys'), 1) > midpoint(bounds('bladder'), 1));
  assert.ok(midpoint(bounds('bladder'), 1) > midpoint(bounds('knee-left'), 1));
  assert.equal(structures.has('uterus'), sex === 'female');
  assert.equal(structures.has('prostate'), sex === 'male');
  assert.ok(bytes < 3_000_000, `${sex} exceeds the 3 MB geometry budget`);
  process.stdout.write(`${sex}: decoded and checked ${Object.keys(model.layers).length} layers, ${structures.size} structures, ${bytes.toLocaleString('en-US')} bytes\n`);
}

assert.deepEqual(Object.keys(manifest.models).sort(), ['female', 'male']);

await import('./msk-ligament-check.mjs');
