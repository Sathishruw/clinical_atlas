import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { boundsOf, compactPrimitive, mergeBounds, modelGlb, repairMissingNormals, sha256 } from './anatomy-pipeline.mjs';

const output = new URL('../public/anatomy/', import.meta.url);
const { revision, meshes } = JSON.parse(readFileSync(new URL('./skeleton-sources.json', import.meta.url), 'utf8'));
const sourceUrl = 'https://huggingface.co/datasets/BoneHub/visible-human-3d-models';
const boneColor = 0xdbc9aa;
const layer = 'full-skeleton';
const sides = ['left', 'right'];
const groups = {
  head: { label: 'Skull', aliases: ['head bones'] },
  spine: { label: 'Spine', aliases: ['spinal column', 'vertebral column', 'backbone'] },
  'rib-cage': { label: 'Rib cage', aliases: ['ribs', 'thoracic cage', 'thorax'] },
  pelvis: { label: 'Pelvis', aliases: ['pelvic girdle', 'hip bones'] },
};
const limbGroups = {
  arm: ['arm and shoulder', 'upper limb', 'shoulder', 'elbow', 'forearm', 'wrist'],
  hand: ['hand', 'carpus', 'fingers'],
  leg: ['leg', 'lower limb', 'thigh', 'knee'],
  foot: ['foot and ankle', 'tarsus', 'toes', 'ankle'],
};
for (const [region, [label, ...aliases]] of Object.entries(limbGroups)) {
  for (const side of sides) {
    groups[`${region}-${side}`] = {
      label: `${capitalize(side)} ${label}`,
      laterality: side,
      aliases: [region, ...aliases, ...aliases.map(alias => `${side} ${alias}`)],
    };
  }
}

const aliasesByBone = {
  'skull-cranial-maxilla': ['cranium', 'cranial bones', 'maxilla', 'upper jaw'],
  'skull-mandible': ['jaw', 'jawbone', 'lower jaw'],
  sacrum: ['coccyx', 'tailbone'],
  sternum: ['breastbone'],
  clavicle: ['collarbone', 'collar bone'],
  scapula: ['shoulder blade'],
  humerus: ['upper arm bone'],
  hip: ['hip bone', 'coxal bone', 'os coxae', 'ilium', 'ischium', 'pubis'],
  femur: ['thighbone', 'thigh bone'],
  patella: ['kneecap', 'knee cap'],
  tibia: ['shinbone', 'shin bone'],
  calcaneus: ['heel bone', 'heel'],
  talus: ['ankle bone'],
};
const anatomicalLabels = {
  'skull-cranial-maxilla': 'Cranial bones and maxilla',
  'skull-mandible': 'Mandible',
  sacrum: 'Sacrum and coccyx',
  hip: 'Hip bone',
};
const fingerNames = ['thumb', 'index finger', 'middle finger', 'ring finger', 'little finger'];
const toeNames = ['big toe', 'second toe', 'third toe', 'fourth toe', 'little toe'];
const ordinal = ['first', 'second', 'third', 'fourth', 'fifth'];
const spineRegions = { C: 'cervical', T: 'thoracic', L: 'lumbar' };
const regionGroups = { UPPER_EXTREMITY: 'arm', LOWER_EXTREMITY: 'leg', HAND: 'hand', FOOT: 'foot' };
const anatomicalOrder = new Intl.Collator('en', { numeric: true });

function capitalize(text) {
  return text[0].toUpperCase() + text.slice(1);
}

function sourceSegment({ path, sha256: hash }) {
  const [donor, region, file] = path.split('/').slice(-3);
  const labelStem = file.slice(0, -4).toLowerCase().replaceAll('_', '-');
  const regionSide = sides.find(side => region.endsWith(`_${side.toUpperCase()}`));
  const laterality = regionSide ?? sides.find(side => labelStem.endsWith(`-${side}`));
  const stem = laterality ? labelStem.slice(0, -laterality.length - 1) : labelStem;
  const sex = { '01_Male': 'male', '02_Female': 'female' }[donor];
  const sourceRegion = regionSide ? region.slice(0, -regionSide.length - 1) : region;
  const limb = regionGroups[sourceRegion];
  const group = limb ? `${limb}-${laterality}` : { SKULL: 'head', SPINAL_COLUMN: 'spine', THORAX: 'rib-cage' }[sourceRegion];
  if (!sex || !group || !groups[group]) throw new Error(`Unrecognized CT mesh path ${path}`);
  const parentId = `skeleton-group-${stem === 'hip' || stem === 'sacrum' ? 'pelvis' : group}`;
  const { label, aliases } = segmentLabel(stem, laterality);
  const id = `skeleton-${labelStem}`;
  return { id, label, nodeName: id, laterality, layer, tissue: 'bone', parentId, aliases, sourceNodes: [path], sourceSha256: hash, path, sex, stem, group };
}

function segmentLabel(stem, side) {
  const prefix = side ? `${capitalize(side)} ` : '';
  const definition = /^(vertebra|rib|metacarpal|metatarsal|phalange-hand|phalange-foot)-([ctl]?\d+)$/.exec(stem);
  if (definition) {
    const [, kind, token] = definition;
    if (kind === 'vertebra') {
      const level = token.toUpperCase();
      const region = spineRegions[level[0]];
      const namedVertebra = { C1: 'atlas', C2: 'axis' }[level];
      return { label: `${level} vertebra`, aliases: [`${region} vertebra`, `${level} ${region} vertebra`, ...(namedVertebra ? [namedVertebra] : [])] };
    }
    if (kind === 'rib') return { label: `${prefix}rib ${token}`, aliases: [`rib ${token}`] };
    const index = Number(token) - 1;
    if (kind === 'metacarpal' || kind === 'metatarsal') {
      return { label: `${prefix}${ordinal[index]} ${kind}`, aliases: [`${kind} ${token}`] };
    }
    const digit = kind === 'phalange-hand' ? fingerNames[index] : toeNames[index];
    return { label: `${prefix}${digit} phalanges`, aliases: [digit, `${side} ${digit}`, 'phalanx'] };
  }
  const word = (anatomicalLabels[stem] ?? stem.replaceAll('-', ' ')).toLowerCase();
  const label = prefix ? prefix + word : capitalize(word);
  const synonyms = aliasesByBone[stem] ?? [];
  const aliases = side ? [word, ...synonyms, ...synonyms.map(alias => `${side} ${alias}`)] : synonyms;
  return { label, aliases };
}

function readSegment(directory, { path, sourceSha256 }) {
  const bytes = readFileSync(join(directory, path));
  if (sha256(bytes) !== sourceSha256) throw new Error(`Pinned source checksum failed for ${path}`);
  const triangles = bytes.readUInt32LE(80);
  if (!triangles || 84 + triangles * 50 !== bytes.length) throw new Error(`Expected binary STL in ${path}`);
  return { bytes, triangles };
}

function sourceBounds({ bytes, triangles }) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let face = 0; face < triangles; face += 1) {
    const record = 84 + face * 50;
    for (let vertex = 0; vertex < 3; vertex += 1) {
      const offset = record + 12 + vertex * 12;
      for (let axis = 0; axis < 3; axis += 1) {
        const value = bytes.readFloatLE(offset + axis * 4);
        min[axis] = Math.min(min[axis], value);
        max[axis] = Math.max(max[axis], value);
      }
    }
  }
  return { min, max };
}

function placement(directory, segments) {
  const sacrum = sourceBounds(readSegment(directory, segments.find(segment => segment.stem === 'sacrum')));
  const feet = segments.filter(segment => segment.group.startsWith('foot-'));
  return {
    centerX: (sacrum.min[0] + sacrum.max[0]) / 2,
    centerDepth: (sacrum.min[1] + sacrum.max[1]) / 2,
    floor: Math.min(...feet.map(segment => sourceBounds(readSegment(directory, segment)).min[2])),
  };
}

function toMesh({ bytes, triangles }, { centerX, centerDepth, floor }) {
  const positions = new Float32Array(triangles * 9);
  const normals = new Float32Array(positions.length);
  const indices = new Uint32Array(triangles * 3);
  for (let face = 0; face < triangles; face += 1) {
    const source = 84 + face * 50;
    const normalX = bytes.readFloatLE(source);
    const normalY = bytes.readFloatLE(source + 8);
    const normalZ = -bytes.readFloatLE(source + 4);
    for (let corner = 0; corner < 3; corner += 1) {
      const vertex = face * 3 + corner;
      const input = source + 12 + corner * 12;
      const output = vertex * 3;
      positions[output] = (bytes.readFloatLE(input) - centerX) / 1_000;
      positions[output + 1] = (bytes.readFloatLE(input + 8) - floor) / 1_000;
      positions[output + 2] = (centerDepth - bytes.readFloatLE(input + 4)) / 1_000;
      normals[output] = normalX;
      normals[output + 1] = normalY;
      normals[output + 2] = normalZ;
      indices[vertex] = vertex;
    }
  }
  return { positions, normals, indices };
}

function targetTriangles(stem, group) {
  if (stem === 'skull-cranial-maxilla') return 12_000;
  if (stem === 'skull-mandible') return 5_000;
  if (['sacrum', 'hip', 'scapula', 'femur', 'tibia', 'humerus'].includes(stem)) return 3_000;
  if (group.startsWith('foot-') || group.startsWith('hand-')) return 900;
  return 1_750;
}

function compareSegments(a, b) {
  if (a.group === 'spine' && b.group === 'spine' && a.stem.startsWith('vertebra') && b.stem.startsWith('vertebra')) {
    const bySpine = Object.keys(spineRegions).indexOf(a.stem[9].toUpperCase()) - Object.keys(spineRegions).indexOf(b.stem[9].toUpperCase());
    if (bySpine) return bySpine;
  }
  return anatomicalOrder.compare(a.stem, b.stem);
}

function addSkeleton(sex, directory, segments) {
  const scene = modelGlb();
  const origin = placement(directory, segments);
  const structures = [];
  let triangleCount = 0;
  for (const [group, description] of Object.entries(groups)) {
    const parentId = `skeleton-group-${group}`;
    const children = [];
    const root = scene.json.nodes.push({ name: parentId, children: [], extras: { anatomyId: parentId } }) - 1;
    scene.json.scenes[0].nodes.push(root);
    const regionalSegments = segments.filter(item => item.parentId === parentId).sort(compareSegments);
    for (const { path, sex: _sex, stem, group: segmentGroup, ...segment } of regionalSegments) {
      const geometry = compactPrimitive(toMesh(readSegment(directory, { path, sourceSha256: segment.sourceSha256 }), origin),
        { target: targetTriangles(stem, segmentGroup), error: 0.006 });
      repairMissingNormals(geometry);
      triangleCount += geometry.indices.length / 3;
      const mesh = scene.mesh(segment.id, boneColor, geometry);
      const node = scene.json.nodes.push({ name: segment.id, mesh, extras: { anatomyId: segment.id } }) - 1;
      scene.json.nodes[root].children.push(node);
      children.push({ ...segment, bounds: boundsOf(geometry.positions) });
    }
    if (children.length === 0) throw new Error(`No CT segmentations in ${sex}/${group}`);
    structures.push({ id: parentId, nodeName: parentId, ...description, layer, tissue: 'bone', bounds: mergeBounds(children.map(child => child.bounds)) },
      ...children);
  }
  const binary = scene.toBuffer();
  const file = `skeleton-${sex}.glb`;
  writeFileSync(new URL(file, output), binary);
  process.stdout.write(`${sex}: ${segments.length} source meshes, ${triangleCount} output triangles, ${binary.length} bytes\n`);
  return {
    label: `${capitalize(sex)} CT skeleton`,
    layers: { [layer]: { url: `/anatomy/${file}`, bytes: binary.length, sha256: sha256(binary) } },
    structures,
  };
}

const sourceDirectory = process.argv.includes('--source-dir') && process.argv[process.argv.indexOf('--source-dir') + 1];
if (!sourceDirectory) throw new Error('Usage: node scripts/skeleton-pipeline.mjs --source-dir path');
await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const allSegments = meshes.map(sourceSegment);
const models = Object.fromEntries(['male', 'female'].map(sex => [sex, addSkeleton(sex, sourceDirectory,
  allSegments.filter(segment => segment.sex === sex))]));
writeFileSync(new URL('skeleton-manifest.json', output), JSON.stringify({
  schemaVersion: 1,
  source: {
    name: 'BoneHub Visible Human 3D Models',
    release: `2026 · ${revision.slice(0, 7)}`,
    revision,
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    url: sourceUrl,
    noticeUrl: '/anatomy/skeleton-NOTICE.txt',
    note: 'CT-segmented Visible Human bones in their source pose. The source groups phalanges by digit and has incomplete elbow surfaces. See the dataset for the full coverage limits.',
    coordinateSystem: { unit: 'meter', up: '+Y', anterior: '+Z', anatomicalLeft: '+X', origin: 'floor at the lowest source foot surface' },
  },
  models,
}, null, 2) + '\n');
