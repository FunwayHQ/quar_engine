// The room planner's furniture (site/react/room-planner.tsx), hosted with
// the site:
//
//   docs/assets/models/<id>-1k-1.glb, each with its note <id>-1k-1.txt
//
// Poly Haven's models (CC0), as Poly Haven publishes them in glTF with
// their textures at 1K: a .gltf, its .bin and its JPEG pictures, each
// checked against the SHA-256 in vendor-furniture.json. Each is packed into
// one binary glTF (GLB), as sdk/vendor-model.mjs packs the tutorials'
// armchair: the .bin and the pictures go into the GLB's binary chunk as they
// are, byte for byte, and the JSON points at them there. One thing is
// added: each material's occlusion texture, from the picture that already
// holds its roughness and metalness (Poly Haven's "arm": ambient occlusion
// in red, roughness in green, metalness in blue).
//
//   npm run vendor:furniture            fetches the files from Poly Haven and
//                                       checks them, and each GLB, against
//                                       vendor-furniture.json
//   npm run vendor:furniture -- --record
//                                       reads Poly Haven's API afresh and
//                                       writes vendor-furniture.json from
//                                       what it fetches (a new model, or a
//                                       new version of one)
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const MODELS = join(here, '..', 'docs', 'assets', 'models');
const MANIFEST = join(here, 'vendor-furniture.json');

/** The pieces, by Poly Haven's id, with what the planner calls them and what each is in words. */
export const FURNITURE = [
  { id: 'sofa_02', words: 'a buttoned (Chesterfield) sofa in black leather on turned wooden feet' },
  { id: 'mid_century_lounge_chair', words: 'a mid-century swivel lounge chair in brown leather, on a five-star foot' },
  { id: 'modern_arm_chair_01', words: 'an armchair of pale wood with black leather cushions' },
  { id: 'modern_coffee_table_01', words: 'a low coffee table, a concrete top on folded oak legs' },
  { id: 'side_table_01', words: 'a side table of pale oak with a shelf below' },
  { id: 'modern_wooden_cabinet', words: 'a long, low sideboard in walnut with slatted doors, on black metal legs' },
  { id: 'wooden_display_shelves_01', words: 'cube shelves of pale wood, with fabric boxes in the bottom row' },
  { id: 'potted_plant_02', words: 'a plant with broad, veined leaves in a terracotta pot' },
];

const API = 'https://api.polyhaven.com';
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

async function fetchBytes(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

async function fetchJson(url) {
  return JSON.parse((await fetchBytes(url)).toString('utf8'));
}

/** Whole 4-byte words: GLB's chunks, and what is in its binary chunk, begin on them. */
const padTo4 = (length) => (4 - (length % 4)) % 4;

/** The glTF (its JSON, parsed) and the files it names, packed into a GLB: its buffers first, then each picture, in the binary chunk. */
function pack(json, files) {
  const parts = [];
  let length = 0;
  const append = (bytes) => {
    const at = length;
    const pad = Buffer.alloc(padTo4(bytes.length));
    parts.push(bytes, pad);
    length += bytes.length + pad.length;
    return at;
  };
  const starts = json.buffers.map((buffer) => append(files[buffer.uri]));
  for (const view of json.bufferViews) {
    view.byteOffset = (view.byteOffset ?? 0) + starts[view.buffer];
    view.buffer = 0;
  }
  for (const image of json.images ?? []) {
    const bytes = files[image.uri];
    const byteOffset = append(bytes);
    json.bufferViews.push({ buffer: 0, byteOffset, byteLength: bytes.length });
    image.bufferView = json.bufferViews.length - 1;
    image.mimeType = image.uri.endsWith('.png') ? 'image/png' : 'image/jpeg';
    delete image.uri;
  }
  json.buffers = [{ byteLength: length }];
  const bin = Buffer.concat(parts);
  const text = Buffer.from(JSON.stringify(json), 'utf8');
  const jsonChunk = Buffer.concat([text, Buffer.alloc(padTo4(text.length), 0x20)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // glTF
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonChunk.length + 8 + bin.length, 8);
  const chunk = (type, data) => {
    const head = Buffer.alloc(8);
    head.writeUInt32LE(data.length, 0);
    head.writeUInt32LE(type, 4);
    return [head, data];
  };
  return Buffer.concat([header, ...chunk(0x4e4f534a, jsonChunk), ...chunk(0x004e4942, bin)]);
}

/** Each material's occlusion from its "arm" picture, where it has one and no occlusion of its own: the materials changed. */
function addOcclusion(json) {
  let changed = 0;
  for (const material of json.materials ?? []) {
    const texture = material.pbrMetallicRoughness?.metallicRoughnessTexture;
    if (!texture || material.occlusionTexture) continue;
    const image = json.images[json.textures[texture.index].source];
    if (!/_arm_/i.test(image.uri ?? '')) continue;
    material.occlusionTexture = { index: texture.index, ...(texture.texCoord ? { texCoord: texture.texCoord } : {}) };
    changed += 1;
  }
  return changed;
}

/** Triangles, from the meshes' indices (or their positions, where a primitive has none). */
function triangles(json) {
  let count = 0;
  for (const mesh of json.meshes ?? []) {
    for (const primitive of mesh.primitives) {
      const accessor = json.accessors[primitive.indices ?? primitive.attributes.POSITION];
      count += Math.floor(accessor.count / 3);
    }
  }
  return count;
}

const sizeWords = (n) => n.toLocaleString('en-GB');
const metres = (mm) => (mm >= 1000 ? `${(mm / 1000).toFixed(2)} m` : `${Math.round(mm / 10)} cm`);

function note(piece, entry, json, glb) {
  const [w, d, h] = entry.dimensions;
  const lines = [
    `${entry.out}`,
    '',
    `"${entry.name}" by ${entry.authors.join(' and ')}, from Poly Haven: ${piece.words},`,
    `${metres(w)} wide, ${metres(d)} deep and ${metres(h)} high, in metres, its front`,
    `facing +z. ${sizeWords(triangles(json))} triangles, with its pictures at 1024 by 1024 (JPEG).`,
    'A piece of the room planner (site/react/room-planner.tsx), which loads it',
    "with Three.js's GLTFLoader (../vendor/GLTFLoader.min.js).",
    '',
    `From:     https://polyhaven.com/a/${piece.id}, the glTF with 1K textures,`,
    `          as Poly Haven's API lists it (${API}/files/${piece.id})`,
    `Read:     ${entry.read} (sdk/vendor-furniture.mjs checks every file's SHA-256`,
    '          against sdk/vendor-furniture.json)',
    'Fetched:  SHA-256 of each file, as fetched',
  ];
  for (const file of entry.files) {
    lines.push(`  ${file.name.padEnd(44)} ${sizeWords(file.size).padStart(10)} bytes`, `    ${file.sha256}`, `    ${file.url}`);
  }
  lines.push(
    '',
    'Changed here (sdk/vendor-furniture.mjs, `npm run vendor:furniture`):',
    '- Packed into one binary glTF (GLB), so that a page loads it in one',
    '  request: the .bin and the pictures are in its binary chunk as fetched,',
    '  byte for byte (nothing decoded or encoded again), and the JSON names',
    '  them there instead of as files beside it.',
  );
  if (entry.occlusion) {
    lines.push(
      "- Each material's occlusion texture added, from the picture that holds",
      '  its roughness and metalness (Poly Haven\'s "arm": ambient occlusion in',
      '  red, roughness in green, metalness in blue), whose red channel is',
      "  where glTF's occlusionTexture reads it.",
    );
  }
  lines.push(
    "Nothing else: the mesh, its size and its pictures are Poly Haven's.",
    `Size:     ${sizeWords(glb.length)} bytes as hosted`,
    `SHA-256:  ${sha256(glb)} as hosted`,
    '',
    'Licence: CC0 1.0 Universal (public domain dedication), as Poly Haven',
    'publishes all its assets: https://polyhaven.com/license and',
    'https://creativecommons.org/publicdomain/zero/1.0/. No credit is required;',
    'it is given here because it is due.',
    '',
  );
  return lines.join('\n');
}

const record = process.argv.includes('--record');
const manifest = record ? {} : JSON.parse(readFileSync(MANIFEST, 'utf8'));
mkdirSync(MODELS, { recursive: true });

for (const piece of FURNITURE) {
  let entry = manifest[piece.id];
  if (record) {
    const [info, listing] = await Promise.all([fetchJson(`${API}/info/${piece.id}`), fetchJson(`${API}/files/${piece.id}`)]);
    const gltf = listing.gltf['1k'].gltf;
    entry = {
      name: info.name,
      authors: Object.keys(info.authors),
      dimensions: info.dimensions.map((mm) => Math.round(mm)),
      read: new Date().toISOString().slice(0, 10),
      out: `${piece.id.toLowerCase()}-1k-1.glb`,
      files: [
        { name: gltf.url.split('/').pop(), url: gltf.url },
        ...Object.entries(gltf.include ?? {}).map(([name, file]) => ({ name, url: file.url })),
      ],
    };
  }
  const files = {};
  for (const file of entry.files) {
    const bytes = await fetchBytes(file.url);
    const got = sha256(bytes);
    if (record) Object.assign(file, { size: bytes.length, sha256: got });
    else if (got !== file.sha256) throw new Error(`${piece.id}: ${file.name} came with SHA-256 ${got}, not ${file.sha256}`);
    files[file.name] = bytes;
  }
  const json = JSON.parse(files[entry.files[0].name].toString('utf8'));
  for (const uri of [...json.buffers.map((b) => b.uri), ...(json.images ?? []).map((i) => i.uri)]) {
    if (!files[uri]) throw new Error(`${piece.id}: the glTF names ${uri}, which is not among its files`);
  }
  const occlusion = addOcclusion(json);
  const glb = pack(json, files);
  if (record) Object.assign(entry, { occlusion, glbSize: glb.length, glbSha256: sha256(glb) });
  else if (sha256(glb) !== entry.glbSha256) throw new Error(`${piece.id}: the GLB came out with SHA-256 ${sha256(glb)}, not ${entry.glbSha256}`);
  writeFileSync(join(MODELS, entry.out), glb);
  writeFileSync(join(MODELS, entry.out.replace(/\.glb$/, '.txt')), note(piece, entry, json, glb));
  manifest[piece.id] = entry;
  console.log(`docs/assets/models/${entry.out}: ${sizeWords(glb.length)} bytes, ${triangles(json)} triangles, ${occlusion} occlusion added`);
}

if (record) writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
