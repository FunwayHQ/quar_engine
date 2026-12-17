// The sample model of the tutorial "A model of your own", hosted with the
// site (and in the tutorials' starter as model.glb, with its note as
// model.txt):
//
//   docs/assets/models/arm_chair_01-1k-1.glb
//
// Poly Haven's "Arm Chair 01" by Kirill Sannikov (CC0), as Poly Haven
// publishes it in glTF with its textures at 1K: a .gltf, its .bin and three
// JPEG pictures, each checked against the SHA-256 written here. They are
// packed into one binary glTF (GLB), the form a page loads in one request:
// the .bin and the pictures go into the GLB's binary chunk as they are, byte
// for byte (nothing is decoded or encoded again), and the JSON points at
// them there instead of at files beside it. One thing is added: the
// material's occlusion texture. Poly Haven packs ambient occlusion,
// roughness and metalness into one picture ("arm": red, green, blue), and
// their glTF uses it for roughness and metalness only; the occlusion in its
// red channel is what glTF's occlusionTexture reads.
//
//   npm run vendor:model              fetches the files from Poly Haven
//   npm run vendor:model -- <folder>  reads them from a folder they were
//                                     downloaded into, under Poly Haven's
//                                     names (ArmChair_01_1k.gltf, ...)
//
// Either way the GLB must come out as hosted, byte for byte: its SHA-256 is
// written here too.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const OUT = join(here, '..', 'docs', 'assets', 'models', 'arm_chair_01-1k-1.glb');
const SHA256 = '036b553cf2816ccf85d67de36d58fc0fb864689a872078c8cef298b1e4ed8cc8';

const POLY_HAVEN = 'https://dl.polyhaven.org/file/ph-assets/Models';
/** The glTF and the files it names, by the name it gives each, as read on 2026-12-17. */
const GLTF = {
  name: 'ArmChair_01_1k.gltf',
  url: `${POLY_HAVEN}/gltf/1k/ArmChair_01/ArmChair_01_1k.gltf`,
  sha256: '91e39d5b35f36c8074b7b6432f6fd77f5f1a257c4d6af3924c0b263eb674286b',
};
const NAMED = {
  'ArmChair_01.bin': {
    url: `${POLY_HAVEN}/gltf/4k/ArmChair_01/ArmChair_01.bin`,
    sha256: '42a4206ea8bb3f7c3c1500ca3e408e084e8687cd3cc9cbf095b3344e215e0db6',
  },
  'textures/Armchair_01_nor_gl_1k.jpg': {
    url: `${POLY_HAVEN}/jpg/1k/ArmChair_01/Armchair_01_nor_gl_1k.jpg`,
    sha256: 'f5e4a43a12e79537e53e27c2bd4c5296b3e191cd6b301afce9fafd9d38238dde',
  },
  'textures/Armchair_01_diff_1k.jpg': {
    url: `${POLY_HAVEN}/jpg/1k/ArmChair_01/Armchair_01_diff_1k.jpg`,
    sha256: 'db30fc9ab61ac50c91ab7573583d2855a2910df1ecade02b89e3e8ab8d4e4c2d',
  },
  'textures/Armchair_01_arm_1k.jpg': {
    url: `${POLY_HAVEN}/jpg/1k/ArmChair_01/Armchair_01_arm_1k.jpg`,
    sha256: 'd272c68e8180f2a381314ac0cef5a9165d15d951a0558cb40a17af71cf6a51c6',
  },
};

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** A file by its name in the glTF, from `folder` or from Poly Haven, checked. */
async function read(folder, name, { url, sha256: hash }) {
  let bytes;
  if (folder) {
    bytes = readFileSync(join(folder, name));
  } else {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    bytes = Buffer.from(await response.arrayBuffer());
  }
  const got = sha256(bytes);
  if (got !== hash) throw new Error(`${name}: SHA-256 ${got}, not ${hash} as named here`);
  return bytes;
}

/** Whole 4-byte words: GLB's chunks, and what is in its binary chunk, begin on them. */
const padTo4 = (length) => (4 - (length % 4)) % 4;

/**
 * The glTF (its JSON, parsed) and the files it names, packed into a GLB: its
 * one buffer first, then each picture, in the binary chunk.
 */
function pack(json, files) {
  if (json.buffers.length !== 1) throw new Error(`${json.buffers.length} buffers, where one was expected`);
  const parts = [];
  let length = 0;
  const append = (bytes) => {
    const at = length;
    const pad = Buffer.alloc(padTo4(bytes.length));
    parts.push(bytes, pad);
    length += bytes.length + pad.length;
    return at;
  };
  append(files[json.buffers[0].uri]);
  for (const image of json.images) {
    const bytes = files[image.uri];
    const byteOffset = append(bytes);
    json.bufferViews.push({ buffer: 0, byteOffset, byteLength: bytes.length });
    image.bufferView = json.bufferViews.length - 1;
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

const folder = process.argv[2] ? resolve(process.argv[2]) : null;
const gltf = await read(folder, GLTF.name, GLTF);
const json = JSON.parse(gltf.toString('utf8'));
const files = {};
for (const name of [...json.buffers.map((buffer) => buffer.uri), ...json.images.map((image) => image.uri)]) {
  if (!NAMED[name]) throw new Error(`${GLTF.name} names ${name}, which is not named here`);
  files[name] = await read(folder, name, NAMED[name]);
}

// The occlusion texture: the same picture as the roughness and metalness.
const [material] = json.materials;
if (json.materials.length !== 1 || material.occlusionTexture) throw new Error('the material is not as it was when this was written');
material.occlusionTexture = { index: material.pbrMetallicRoughness.metallicRoughnessTexture.index };

const glb = pack(json, files);
if (SHA256 && sha256(glb) !== SHA256) throw new Error(`the GLB came out with SHA-256 ${sha256(glb)}, not ${SHA256} as hosted`);
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, glb);
console.log(`docs/assets/models/arm_chair_01-1k-1.glb: ${glb.length} bytes, SHA-256 ${sha256(glb)}`);
