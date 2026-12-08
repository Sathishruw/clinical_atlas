import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptEncoder } from 'meshoptimizer';
import { BufferAttribute, BufferGeometry, Matrix3, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { boundsOf, compactPrimitive, modelGlb, repairMissingNormals, sha256 } from './anatomy-pipeline.mjs';

const directory = new URL('../public/anatomy/', import.meta.url);
const upper = JSON.parse(readFileSync(new URL('upper-limb-manifest.json', directory), 'utf8'));
const model = upper.models.male;
const crop = { minY: 0.89, maxY: 1.16 };
const layers = {
  'elbow-bones': { sourceLayer: 'upper-limb-bones', stems: ['humerus', 'radius', 'ulna'], color: 0xd2c4a4 },
  'elbow-connective': { sourceLayer: 'upper-limb-connective', stems: ['forearm-interosseous-membrane'], color: 0x95a59e },
};

// The capture's coordinate system is preserved. Intersections with the section plane
// are interpolated on the existing triangles and remain open at the display edge.
function clipAtY(polygon, cutY, keepAbove) {
  return polygon.flatMap((end, index) => {
    const start = polygon[(index + polygon.length - 1) % polygon.length];
    const startInside = keepAbove ? start.position.y >= cutY : start.position.y <= cutY;
    const endInside = keepAbove ? end.position.y >= cutY : end.position.y <= cutY;
    const clipped = [];
    if (startInside !== endInside) {
      const t = (cutY - start.position.y) / (end.position.y - start.position.y);
      const position = start.position.clone().lerp(end.position, t);
      position.y = cutY;
      clipped.push({ position, normal: start.normal.clone().lerp(end.normal, t).normalize() });
    }
    if (endInside) clipped.push(end);
    return clipped;
  });
}

function cropStructure(node) {
  const positions = [];
  const normals = [];
  node.traverse(mesh => {
    if (!mesh.isMesh) return;
    const { index, attributes } = mesh.geometry;
    const normalMatrix = new Matrix3().getNormalMatrix(mesh.matrixWorld);
    function vertex(corner) {
      const i = index ? index.getX(corner) : corner;
      return {
        position: new Vector3().fromBufferAttribute(attributes.position, i).applyMatrix4(mesh.matrixWorld),
        normal: new Vector3().fromBufferAttribute(attributes.normal, i).applyNormalMatrix(normalMatrix),
      };
    }
    for (let i = 0; i < (index?.count ?? attributes.position.count); i += 3) {
      const triangle = [vertex(i), vertex(i + 1), vertex(i + 2)];
      const polygon = clipAtY(clipAtY(triangle, crop.minY, true), crop.maxY, false);
      for (let next = 1; next < polygon.length - 1; next += 1) {
        for (const { position, normal } of [polygon[0], polygon[next], polygon[next + 1]]) {
          positions.push(...position.toArray());
          normals.push(...normal.toArray());
        }
      }
    }
  });
  if (!positions.length) throw new Error(`The elbow section excluded ${node.name}`);
  const section = new BufferGeometry();
  section.setAttribute('position', new BufferAttribute(Float32Array.from(positions), 3));
  section.setAttribute('normal', new BufferAttribute(Float32Array.from(normals), 3));
  const welded = mergeVertices(section, 0.0000001);
  const geometry = compactPrimitive({
    positions: welded.attributes.position.array,
    normals: welded.attributes.normal.array,
    indices: Uint32Array.from(welded.index.array),
  }, { target: welded.index.count / 3 });
  repairMissingNormals(geometry);
  return geometry;
}

const anatomy = { label: 'BodyParts3D adult male elbow reference', layers: {}, structures: [] };
const source = {
  name: upper.source.name,
  release: upper.source.release,
  url: upper.source.url,
  license: upper.source.license,
  licenseUrl: upper.source.licenseUrl,
  noticeUrl: '/anatomy/elbow-NOTICE.txt',
  note: 'Cropped BodyParts3D adult male elbow reference in source pose. The left forearm membrane uses the source’s mirrored mesh.',
  crop,
  inputAssets: {},
};
const loader = new GLTFLoader();
await MeshoptEncoder.ready;
for (const [layer, { sourceLayer, stems, color }] of Object.entries(layers)) {
  const asset = model.layers[sourceLayer];
  const path = asset.url.split('/').at(-1);
  const bytes = readFileSync(new URL(path, directory));
  if (bytes.length !== asset.bytes || sha256(bytes) !== asset.sha256) throw new Error(`Unexpected source asset ${path}`);
  const { scene } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  scene.updateMatrixWorld(true);
  source.inputAssets[path] = asset.sha256;
  const glb = modelGlb();
  for (const side of ['left', 'right']) {
    for (const stem of stems) {
      const input = model.structures.find(part => part.id === `${stem}-${side}`);
      const node = input && scene.getObjectByName(input.nodeName);
      if (!node) throw new Error(`Missing elbow source structure ${stem}-${side}`);
      const { id: inputId, sourceNodes, concept, label, tissue, aliases } = input;
      const id = `elbow-${inputId}`;
      const geometry = cropStructure(node);
      glb.json.scenes[0].nodes.push(glb.json.nodes.push({
        name: id,
        mesh: glb.mesh(id, color, geometry),
        extras: { anatomyId: id, label },
      }) - 1);
      anatomy.structures.push({ id, label, layer, nodeName: id, laterality: side, tissue, concept, sourceNodes,
        aliases: [...(aliases ?? []), `${side} elbow`, 'elbow'], bounds: boundsOf(geometry.positions) });
    }
  }
  const binary = glb.toBuffer();
  const file = `${layer}.glb`;
  writeFileSync(new URL(file, directory), binary);
  anatomy.layers[layer] = { url: `/anatomy/${file}`, bytes: binary.length, sha256: sha256(binary) };
}
writeFileSync(new URL('elbow-manifest.json', directory), `${JSON.stringify({ schemaVersion: 1, source, models: { male: anatomy } }, null, 2)}\n`);
