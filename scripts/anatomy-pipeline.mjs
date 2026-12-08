import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { BufferAttribute, BufferGeometry, Color, Matrix3, Matrix4, Quaternion, Vector3 } from 'three';
import { anatomyLayers } from './anatomy-structures.mjs';

const outputDirectory = fileURLToPath(new URL('../public/anatomy/', import.meta.url));
const meshoptExtension = 'EXT_meshopt_compression';
const sourceAssets = {
  male: {
    label: 'Male reference',
    file: 'male.glb',
    url: 'https://cdn.humanatlas.io/digital-objects/ref-organ/united-male/v1.10/assets/3d-vh-m-united.glb',
    sha256: 'fae3ac193835e9e24cd13a0d0f11e6788183b290b0691b9b83ec81d907d94581',
    spatialEntity: '#VHMaleOrgans',
  },
  female: {
    label: 'Female reference',
    file: 'female.glb',
    url: 'https://cdn.humanatlas.io/digital-objects/ref-organ/united-female/v1.10/assets/3d-vh-f-united.glb',
    sha256: '95f0c3d2f918582608692ca1139e8bdb18c147a16470e9ee9af8b276bd77c422',
    spatialEntity: '#VHFemaleOrgans',
  },
  crosswalk: {
    file: 'crosswalk.csv',
    url: 'https://cdn.humanatlas.io/digital-objects/ref-organ/asct-b-3d-models-crosswalk/v1.10/assets/asct-b-3d-models-crosswalk.csv',
    sha256: '54622d7ba5c8df15d8655c2af5ad6ebece45b74f61d894167e6fd9db9e66be06',
  },
};

function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

function readSource(directory, source) {
  const data = readFileSync(join(directory, source.file));
  if (sha256(data) !== source.sha256) {
    throw new Error(`Hash mismatch for ${source.file}. Obtain the pinned release from ${source.url}`);
  }
  return data;
}

function readGlb(bytes) {
  const jsonLength = bytes.readUInt32LE(12);
  if (bytes.toString('ascii', 0, 4) !== 'glTF' || bytes.readUInt32LE(4) !== 2
    || bytes.toString('ascii', 16, 20) !== 'JSON' || bytes.toString('ascii', 24 + jsonLength, 28 + jsonLength) !== 'BIN\0') {
    throw new Error('Expected a glTF 2.0 binary with one JSON and one binary chunk');
  }
  return {
    document: JSON.parse(bytes.toString('utf8', 20, 20 + jsonLength)),
    binary: bytes.subarray(28 + jsonLength),
  };
}

function crosswalkRows(bytes) {
  const rows = new Map();
  const lines = bytes.toString('utf8').split(/\r?\n/);
  const header = lines.findIndex((line) => line.startsWith('anatomical_structure_of,source_spatial_entity,node_name,'));
  if (header < 0) throw new Error('The anatomy crosswalk header was absent');
  for (const line of lines.slice(header + 1)) {
    const fields = [...(',' + line).matchAll(/,(?:"((?:[^"]|"")*)"|([^,]*))/g)]
      .map((match) => match[1]?.replaceAll('""', '"') ?? match[2]);
    const [, spatialEntity, name, label, concept] = fields;
    if (!name || !/^(?:UBERON|FMA):\d+$/.test(concept ?? '')) continue;
    const key = `${spatialEntity}:${name}`;
    const previous = rows.get(key);
    if (!previous) rows.set(key, { label, concept });
    else if (previous.concept !== concept) rows.set(key, { label });
  }
  return rows;
}

function sourceMatrices(document) {
  const matrices = Array(document.nodes.length);
  function visit(index, parent) {
    const node = document.nodes[index];
    const local = node.matrix ? new Matrix4().fromArray(node.matrix) : new Matrix4().compose(
      new Vector3(...(node.translation ?? [0, 0, 0])),
      new Quaternion(...(node.rotation ?? [0, 0, 0, 1])).normalize(),
      new Vector3(...(node.scale ?? [1, 1, 1])),
    );
    const world = parent.clone().multiply(local);
    matrices[index] = world;
    for (const child of node.children ?? []) visit(child, world);
  }
  for (const root of document.scenes[document.scene ?? 0].nodes) visit(root, new Matrix4());
  return matrices;
}

function readSourceAccessor(document, binary, index, type) {
  const accessor = document.accessors[index];
  const view = document.bufferViews[accessor.bufferView];
  const offset = binary.byteOffset + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  if (accessor.sparse || view.buffer !== 0 || accessor.type !== type) {
    throw new Error(`Unsupported source accessor ${index}`);
  }
  if (type === 'VEC3' && accessor.componentType === 5126 && (view.byteStride ?? 12) === 12) {
    return new Float32Array(binary.buffer, offset, accessor.count * 3);
  }
  if (type === 'SCALAR' && accessor.componentType === 5123 && !view.byteStride) {
    return Uint32Array.from(new Uint16Array(binary.buffer, offset, accessor.count));
  }
  if (type === 'SCALAR' && accessor.componentType === 5125 && !view.byteStride) {
    return new Uint32Array(binary.buffer, offset, accessor.count);
  }
  throw new Error(`Unexpected layout for source accessor ${index}`);
}

function vectorArray(source, xyzTransform) {
  const data = new Float32Array(source.length);
  const vector = new Vector3();
  for (let offset = 0; offset < source.length; offset += 3) {
    vector.fromArray(source, offset);
    xyzTransform(vector).toArray(data, offset);
  }
  return data;
}

function boundsOf(positions) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let index = 0; index < positions.length; index += 3) {
    for (let axis = 0; axis < 3; axis += 1) {
      min[axis] = Math.min(min[axis], positions[index + axis]);
      max[axis] = Math.max(max[axis], positions[index + axis]);
    }
  }
  return { min, max };
}

function mergeBounds(entries) {
  return {
    min: [0, 1, 2].map((axis) => Math.min(...entries.map(({ min }) => min[axis]))),
    max: [0, 1, 2].map((axis) => Math.max(...entries.map(({ max }) => max[axis]))),
  };
}

function sourcePrimitives(document, binary, matrices, yOffset, nodeIndex) {
  const node = document.nodes[nodeIndex];
  const matrix = matrices[nodeIndex];
  const normalMatrix = new Matrix3().getNormalMatrix(matrix);
  const reverseWinding = matrix.determinant() < 0;
  return document.meshes[node.mesh].primitives.map((primitive) => {
    if ((primitive.mode ?? 4) !== 4 || primitive.indices === undefined) {
      throw new Error(`Expected indexed triangles in ${node.name}`);
    }
    const positions = vectorArray(readSourceAccessor(document, binary, primitive.attributes.POSITION, 'VEC3'),
      (vector) => { vector.applyMatrix4(matrix); vector.y += yOffset; return vector; });
    const normals = vectorArray(readSourceAccessor(document, binary, primitive.attributes.NORMAL, 'VEC3'),
      (vector) => vector.applyNormalMatrix(normalMatrix));
    const indices = new Uint32Array(readSourceAccessor(document, binary, primitive.indices, 'SCALAR'));
    if (reverseWinding) {
      for (let index = 0; index < indices.length; index += 3) {
        [indices[index + 1], indices[index + 2]] = [indices[index + 2], indices[index + 1]];
      }
    }
    return { positions, normals, indices };
  });
}

function compactPrimitive({ positions, normals, indices }, spec) {
  const targetIndices = (spec.target ?? 1250) * 3;
  let triangles = indices;
  if (indices.length > targetIndices) {
    const weld = MeshoptSimplifier.generatePositionRemap(positions, 3);
    const summedNormals = Float32Array.from(normals);
    for (let vertex = 0; vertex < weld.length; vertex += 1) {
      const merged = weld[vertex];
      if (merged === vertex) continue;
      for (let axis = 0; axis < 3; axis += 1) {
        summedNormals[merged * 3 + axis] += normals[vertex * 3 + axis];
      }
    }
    const vertexNormal = new Vector3();
    for (let vertex = 0; vertex < weld.length; vertex += 1) {
      if (weld[vertex] !== vertex) continue;
      const offset = vertex * 3;
      vertexNormal.fromArray(summedNormals, offset);
      if (vertexNormal.lengthSq() > 1e-12) vertexNormal.normalize().toArray(normals, offset);
    }
    for (let index = 0; index < indices.length; index += 1) {
      indices[index] = weld[indices[index]];
    }
    [triangles] = MeshoptSimplifier.simplify(indices, positions, 3, targetIndices, spec.error ?? 0.012, ['Permissive']);
  }
  return compactIndexedMesh({ positions, normals, indices: triangles });
}

function compactIndexedMesh({ positions, normals, indices }) {
  const [remap, count] = MeshoptEncoder.reorderMesh(indices, true, true);
  const compactPositions = new Float32Array(count * 3);
  const compactNormals = new Float32Array(count * 3);
  for (let sourceIndex = 0; sourceIndex < remap.length; sourceIndex += 1) {
    if (remap[sourceIndex] >= count) continue;
    const start = sourceIndex * 3;
    compactPositions.set(positions.subarray(start, start + 3), remap[sourceIndex] * 3);
    compactNormals.set(normals.subarray(start, start + 3), remap[sourceIndex] * 3);
  }
  return { positions: compactPositions, normals: compactNormals, indices };
}

// Cutoffs for the landmark positions in each reference body's source pose, in meters.
const surfaceCuts = {
  male: { head: 1.574, leftWrist: 0.87, rightWrist: 0.87, handFloor: 0.78 },
  female: { head: 1.423, leftWrist: 0.764, rightWrist: 0.775, handFloor: 0.67 },
};

function selectSurfaceTriangles(surface, sex, spec) {
  const { positions, normals, indices } = surface;
  const cut = surfaceCuts[sex];
  const side = spec.laterality === 'right' ? -1 : 1;
  const wrist = spec.laterality === 'right' ? cut.rightWrist : cut.leftWrist;
  function inside(vertex) {
    const x = positions[vertex * 3] * side;
    const y = positions[vertex * 3 + 1];
    if (spec.id === 'head-region') return y >= cut.head;
    return x >= 0.28 && y >= cut.handFloor && y <= wrist + 0.45 * x;
  }
  const selected = [];
  for (let index = 0; index < indices.length; index += 3) {
    const a = indices[index];
    const b = indices[index + 1];
    const c = indices[index + 2];
    if (inside(a) && inside(b) && inside(c)) selected.push(a, b, c);
  }
  if (selected.length === 0) throw new Error(`Missing ${sex} surface triangles for ${spec.id}`);
  return compactIndexedMesh({ positions, normals, indices: Uint32Array.from(selected) });
}

function mergePrimitives(primitives) {
  if (primitives.length === 1) return primitives[0];
  const vertexFloats = primitives.reduce((sum, item) => sum + item.positions.length, 0);
  const indicesLength = primitives.reduce((sum, item) => sum + item.indices.length, 0);
  const positions = new Float32Array(vertexFloats);
  const normals = new Float32Array(vertexFloats);
  const indices = new Uint32Array(indicesLength);
  let positionStart = 0;
  let indexStart = 0;
  for (const item of primitives) {
    positions.set(item.positions, positionStart);
    normals.set(item.normals, positionStart);
    for (let index = 0; index < item.indices.length; index += 1) {
      indices[indexStart + index] = item.indices[index] + positionStart / 3;
    }
    positionStart += item.positions.length;
    indexStart += item.indices.length;
  }
  return { positions, normals, indices };
}

function repairMissingNormals({ positions, normals, indices }) {
  const invalid = [];
  const normal = new Vector3();
  for (let offset = 0; offset < normals.length; offset += 3) {
    if (normal.fromArray(normals, offset).lengthSq() < 0.5) invalid.push(offset);
  }
  if (invalid.length === 0) return;
  const geometry = new BufferGeometry()
    .setAttribute('position', new BufferAttribute(positions, 3))
    .setIndex(new BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  const repaired = geometry.getAttribute('normal').array;
  for (const offset of invalid) {
    normal.fromArray(repaired, offset);
    if (normal.lengthSq() < 0.5) normal.set(0, 1, 0);
    normal.toArray(normals, offset);
  }
  geometry.dispose();
}

function matchingNodes(document, names) {
  return document.nodes.flatMap((node, index) =>
    names.some((name) => typeof name === 'string' ? node.name === name : name.test(node.name)) ? [index] : []);
}

function anatomyMeshes(document, roots, branch) {
  const result = new Set();
  function visit(index) {
    const node = document.nodes[index];
    const type = node.extras?.node_type;
    if (node.mesh !== undefined && (!type || type === 'mesh' || type === 'surface')) result.add(index);
    if (branch) {
      for (const child of node.children ?? []) visit(child);
    }
  }
  for (const root of roots) visit(root);
  return result;
}

function structureTree(document, specs) {
  return specs.flatMap((spec) => {
    const children = structureTree(document, spec.children ?? []);
    const roots = matchingNodes(document, spec.names ?? []);
    const selected = anatomyMeshes(document, roots, spec.branch);
    const claimed = new Set(children.flatMap((child) => [...child.claimed]));
    const meshNodes = [...selected].filter((node) => !claimed.has(node));
    for (const node of meshNodes) claimed.add(node);
    if (claimed.size === 0) {
      if (spec.optional) return [];
      throw new Error(`No source geometry selected for ${spec.id}`);
    }
    return [{ spec, children, meshNodes, roots, claimed }];
  });
}

function modelGlb() {
  const json = {
    asset: { version: '2.0', generator: 'Clinical Twin anatomy pipeline' },
    scene: 0,
    scenes: [{ nodes: [] }],
    nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [],
    extensionsUsed: [meshoptExtension],
    extensionsRequired: [meshoptExtension],
  };
  let virtualOffset = 0;
  let binaryOffset = 0;
  const parts = [];

  function accessor(array, count, stride, mode, fields) {
    const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
    const attributes = mode === 'ATTRIBUTES';
    const input = attributes
      ? MeshoptEncoder.encodeFilterExp(array, count, stride, 18, 'SharedComponent')
      : bytes;
    const compressed = MeshoptEncoder.encodeGltfBuffer(input, count, stride, mode);
    const padding = (4 - compressed.byteLength % 4) % 4;
    const bufferView = json.bufferViews.push({
      buffer: 1, byteOffset: virtualOffset, byteLength: bytes.byteLength,
      ...(attributes ? { byteStride: stride } : {}),
      target: attributes ? 34962 : 34963,
      extensions: { [meshoptExtension]: {
        buffer: 0, byteOffset: binaryOffset, byteLength: compressed.byteLength,
        count, byteStride: stride, mode, ...(attributes ? { filter: 'EXPONENTIAL' } : {}),
      } },
    }) - 1;
    virtualOffset += bytes.byteLength + (4 - bytes.byteLength % 4) % 4;
    binaryOffset += compressed.byteLength + padding;
    parts.push(Buffer.from(compressed), Buffer.alloc(padding));
    return json.accessors.push({ bufferView, count, ...fields }) - 1;
  }

  function mesh(name, color, geometry) {
    const { positions, normals, colors } = geometry;
    const vertexCount = positions.length / 3;
    const indices = vertexCount <= 65_536 ? Uint16Array.from(geometry.indices) : geometry.indices;
    const bounds = boundsOf(positions);
    const materialColor = new Color(color);
    const material = json.materials.push({
      name,
      pbrMetallicRoughness: {
        baseColorFactor: [...materialColor.toArray(), 1],
        metallicFactor: 0, roughnessFactor: 0.82,
      },
      doubleSided: true,
    }) - 1;
    return json.meshes.push({
      name,
      primitives: [{
        attributes: {
          POSITION: accessor(positions, vertexCount, 12, 'ATTRIBUTES', { type: 'VEC3', componentType: 5126, ...bounds }),
          NORMAL: accessor(normals, vertexCount, 12, 'ATTRIBUTES', { type: 'VEC3', componentType: 5126 }),
          ...(colors ? { COLOR_0: accessor(colors, vertexCount, 12, 'ATTRIBUTES', { type: 'VEC3', componentType: 5126 }) } : {}),
        },
        indices: accessor(indices, indices.length, indices.BYTES_PER_ELEMENT, 'TRIANGLES', {
          type: 'SCALAR', componentType: indices instanceof Uint16Array ? 5123 : 5125,
        }),
        material,
      }],
    }) - 1;
  }

  function toBuffer() {
    json.buffers = [
      { byteLength: binaryOffset },
      { byteLength: virtualOffset, extensions: { [meshoptExtension]: { fallback: true } } },
    ];
    const encoded = Buffer.from(JSON.stringify(json));
    const padding = Buffer.alloc((4 - encoded.length % 4) % 4, 0x20);
    const jsonLength = encoded.length + padding.length;
    const header = Buffer.alloc(20);
    header.write('glTF');
    header.writeUInt32LE(2, 4);
    header.writeUInt32LE(28 + jsonLength + binaryOffset, 8);
    header.writeUInt32LE(jsonLength, 12);
    header.write('JSON', 16);
    const binaryHeader = Buffer.alloc(8);
    binaryHeader.writeUInt32LE(binaryOffset);
    binaryHeader.write('BIN\0', 4);
    return Buffer.concat([header, encoded, padding, binaryHeader, ...parts]);
  }

  return { json, mesh, toBuffer };
}

function buildModel(sex, asset, directory, crosswalk) {
  const { document, binary } = readGlb(readSource(directory, asset));
  const matrices = sourceMatrices(document);
  const [skin] = matchingNodes(document, [sex === 'male' ? 'VH_M_skin' : 'VH_F_skin']);
  const skinBounds = boundsOf(sourcePrimitives(document, binary, matrices, 0, skin)[0].positions);
  const yOffset = -skinBounds.min[1];
  const atlas = { label: asset.label, layers: {}, structures: [] };
  const allMeshes = new Set();
  let surface;
  for (const [layer, specs] of Object.entries(anatomyLayers(sex))) {
    const glb = modelGlb();
    const counts = { meshCount: 0, triangles: 0 };
    function addStructure(tree, parentId) {
      const { spec, children, roots, meshNodes } = tree;
      const index = glb.json.nodes.length;
      const node = { name: spec.id };
      glb.json.nodes.push(node);

      const sourceNodes = roots.map((root) => document.nodes[root].name);
      const concept = spec.concept ?? (!spec.derivedFrom && sourceNodes.length === 1
        ? crosswalk.get(`${asset.spatialEntity}:${sourceNodes[0]}`)?.concept
          ?? document.nodes[roots[0]].extras?.ontologyid
        : undefined);
      const entry = {
        id: spec.id, label: spec.label, layer, nodeName: spec.id,
        ...(parentId ? { parentId } : {}),
        ...(spec.laterality ? { laterality: spec.laterality } : {}),
        ...(spec.tissue ? { tissue: spec.tissue } : {}),
        ...(spec.aliases ? { aliases: spec.aliases } : {}),
        ...(spec.derivedFrom ? { derivedFrom: spec.derivedFrom } : {}),
        ...(/^(?:UBERON|FMA):\d+$/.test(concept ?? '') ? { concept } : {}),
        ...(sourceNodes.length > 0 ? { sourceNodes } : {}),
      };
      node.extras = { anatomyId: spec.id, label: spec.label, ...(entry.concept ? { concept: entry.concept } : {}) };
      atlas.structures.push(entry);
      const bounds = [];
      let geometryNode;

      if (meshNodes.length > 0) {
        let geometry;
        if (spec.derivedFrom) {
          geometry = selectSurfaceTriangles(surface, sex, spec);
        } else {
          const primitives = meshNodes.flatMap((meshNode) => {
            if (allMeshes.has(meshNode)) throw new Error(`Duplicate source mesh ${document.nodes[meshNode].name} for ${spec.id}`);
            allMeshes.add(meshNode);
            return sourcePrimitives(document, binary, matrices, yOffset, meshNode).map((item) => compactPrimitive(item, spec));
          });
          geometry = mergePrimitives(primitives);
        }
        repairMissingNormals(geometry);
        if (spec.id === 'skin') surface = geometry;
        const mesh = glb.mesh(spec.id, spec.color, geometry);
        if (children.length) {
          // The renderable surface must have its own visibility when a descendant is isolated.
          geometryNode = glb.json.nodes.push({ name: spec.id + '-geometry', mesh }) - 1;
        } else {
          node.mesh = mesh;
        }
        counts.meshCount += 1;
        counts.triangles += geometry.indices.length / 3;
        bounds.push(boundsOf(geometry.positions));
      }
      if (children.length) {
        const descendants = children.map((child) => addStructure(child, spec.id));
        node.children = descendants.map((item) => item.index);
        if (geometryNode !== undefined) node.children.unshift(geometryNode);
        bounds.push(...descendants.map((item) => item.bounds));
      }
      entry.bounds = mergeBounds(bounds);
      return { index, bounds: entry.bounds };
    }
    glb.json.scenes[0].nodes = structureTree(document, specs).map((structure) => addStructure(structure).index);
    const data = glb.toBuffer();
    const file = `${sex}-${layer}.glb`;
    writeFileSync(join(outputDirectory, file), data);
    atlas.layers[layer] = { url: `/anatomy/${file}`, bytes: data.length, sha256: sha256(data), ...counts };
    process.stdout.write(`${file}: ${counts.meshCount} meshes, ${counts.triangles.toLocaleString('en-US')} triangles, ${data.length.toLocaleString('en-US')} bytes\n`);
  }
  return atlas;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const sourceDirectory = process.argv[process.argv.indexOf('--source-dir') + 1];
  if (!process.argv.includes('--source-dir') || !sourceDirectory) {
    throw new Error('Usage: node scripts/anatomy-pipeline.mjs --source-dir path');
  }
  await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
  mkdirSync(outputDirectory, { recursive: true });
  const crosswalk = crosswalkRows(readSource(sourceDirectory, sourceAssets.crosswalk));
  const models = Object.fromEntries(['male', 'female'].map((sex) => [sex,
    buildModel(sex, sourceAssets[sex], sourceDirectory, crosswalk)]));
  writeFileSync(join(outputDirectory, 'manifest.json'), JSON.stringify({
    schemaVersion: 1,
    source: {
      name: 'HuBMAP Human Reference Atlas 3D Reference Object Library',
      release: 'HRA v2.5 · United v1.10',
      license: 'CC BY 4.0',
      licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
      url: 'https://humanatlas.io/3d-reference-library',
      noticeUrl: '/anatomy/NOTICE.txt',
      coordinateSystem: { unit: 'meter', up: '+Y', anterior: '+Z', anatomicalLeft: '+X', origin: 'floor' },
      inputs: Object.fromEntries(Object.entries(sourceAssets).map(([id, { url, sha256, file }]) => [id, { url, sha256, file }])),
    },
    models,
  }, null, 2) + '\n');
}

export { boundsOf, compactPrimitive, mergeBounds, modelGlb, repairMissingNormals, sha256 };
