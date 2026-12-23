// Google's MediaPipe for the site's optional modules, hosted with it:
//
//   docs/assets/vendor/mediapipe/<version>/  the runtime, from the
//     @mediapipe/tasks-vision of package.json's devDependencies: its module
//     (vision_bundle.mjs, hosted as vision_bundle.js, since a server that
//     does not know .mjs sends it with a type a browser refuses for a module,
//     and without the line naming its source map, which is not hosted) and
//     the WebAssembly with its loader, as they are; and its licence (Apache
//     2.0), which the package leaves out, from MediaPipe's repository at the
//     same release.
//   docs/assets/vendor/mediapipe/objectron/<version>/  Google's Objectron,
//     for the shoes: seven files of @mediapipe/objectron as npm has them
//     (its own runtime, from before the tasks', and its model of sneakers;
//     not the models of chairs, cups and cameras), and the same licence.
//   docs/assets/models/<name>.task  each model, from Google's model storage.
//   docs/assets/models/sky_segmenter-8thwall-float16-1.tflite  8th Wall's
//     sky model (MIT), from their repository at one commit, with the
//     metadata MediaPipe's image segmenter needs written into it
//     (tflite-metadata.mjs: the picture's values scaled to 0..1, as 8th
//     Wall's engine scales them); and their licence beside it.
//
// What is fetched is checked against the SHA-256 written here.
//
// Why 0.10.35: from 1.0.0 on, MediaPipe's tasks send Google metrics from the
// visitor's browser (an address in vision_bundle.mjs, odml.pa.googleapis.com,
// sent to every minute and when a task closes), and Google's notice asks the
// page to get its visitors' consent first. 0.10.35 is the last release
// without it, and finds faces exactly as 1.4.0 does (the same model; the
// same points and pose, to every digit compared, in a drawn test). Chosen by the
// user on 2026-12-15. This script refuses a runtime that names that
// address, so a newer version cannot slip in unnoticed.
//
// Both are named by their version and never changed in place, so a page
// names them without the site's version tag: a new version is a new folder
// or a new name, and a browser keeps the old ones for as long as they are
// used. (The runtime is 11.2 MB, the face model 3.8 MB, the hand model 7.8 MB and the sky model 2.5 MB: a tag that changed
// with every publication of the site would have them fetched again each time.)
//
// `npm run vendor:mediapipe` copies the runtime again, and fetches a file
// only where it is missing or is not the one named here.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describeModel, withSegmenterMetadata } from './tflite-metadata.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const docs = join(here, '..', 'docs', 'assets');
const pkg = join(here, 'node_modules', '@mediapipe', 'tasks-vision');
const { version } = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8'));

/** MediaPipe's repository at each release whose runtime may be hosted, for its licence. */
const RELEASES = {
  '0.10.35': {
    licence: 'https://raw.githubusercontent.com/google-ai-edge/mediapipe/v0.10.35/LICENSE',
    sha256: '8707eef0533987efc5b155d64761eeb6e20793f50b9bd1a68dad1cf4719d0ed8',
  },
};

/** The models, each as Google's storage has it, with its hash as read on 2026-12-15. */
const MODELS = [
  {
    file: 'face_landmarker-float16-1.task',
    url: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
    sha256: '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff',
  },
  {
    file: 'hand_landmarker-float16-1.task',
    url: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
    sha256: 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1',
  },
];

/** 8th Wall's repository at the commit the sky model is taken from (2026-12-04). */
const EIGHTH_WALL = '8thwall/8thwall/ca19df562879772ce77a3a3797384b7de51462f9';

/**
 * The sky model: 8th Wall's (`reality/engine/semantics/data/`, the model
 * their sky effects ran, which their engine names "semanticsnetportrait"),
 * hashed as fetched and as written here with its metadata.
 */
const SKY = {
  file: 'sky_segmenter-8thwall-float16-1.tflite',
  url: `https://media.githubusercontent.com/media/${EIGHTH_WALL}/reality/engine/semantics/data/semantics_mobilenetv3_separable_quarter_fp16.tflite`,
  fetched: 'b25bebe3ec1b7390feec937d1e4eafb3d6f2104d584a738c0bdf6486030b70a0',
  sha256: 'bc9ca6c23b4f1c9636933baee9f3df06c53e2f72a38ea30d55cfe92b4be933f0',
  metadata: {
    name: 'Sky segmenter (8th Wall)',
    description: '8th Wall\'s semantics model: how likely each pixel of an upright portrait picture (144 by 256) is to show the sky, and 19 other classes. Metadata added by QUAR Engine so that MediaPipe scales the picture to 0..1, as 8th Wall\'s engine does.',
    licence: 'MIT (Copyright 2026 Niantic Spatial, Inc.)',
    mean: 0,
    std: 255,
  },
  licence: {
    file: 'LICENSE-8thwall.txt',
    url: `https://raw.githubusercontent.com/${EIGHTH_WALL}/LICENSE`,
    sha256: '0a320756838ccfc28f5652e81e9d20dec1a23428c1841d9d378af5f44c7b5cde',
  },
};

/** Google's Objectron: the package's files a page that looks for shoes needs, hashed as read on 2026-12-23. */
const OBJECTRON = {
  version: '0.4.1675468480',
  files: {
    'objectron.js': 'c75e1f1694af83546bbcd768dc593f6b1bc9f33ece3cd419f3b389d0d6c17b9f',
    'objectron.binarypb': 'c2b2dd996eee7a6d64d73aa286da82cca7dc45511876c71b891ecb6aaaca7670',
    'object_detection_3d_sneakers.tflite': '4eb1633d646a43ae979ba497487e95dbf89f97406ed02200ae39ae46b0a0543d',
    'objectron_solution_packed_assets.data': '470986ca5df183f41698da6de74b027d838fe289d77b5ab094497d350bee664e',
    'objectron_solution_packed_assets_loader.js': 'f02290c5690349e6ea47b318792777f143cbf11bc300ed0d650af6967eb1a4f6',
    'objectron_solution_simd_wasm_bin.js': 'd752cffd4dc0d15796430ca0663ec664204815794525fec9a475fd8281901e87',
    'objectron_solution_simd_wasm_bin.wasm': 'c76dcb672f30c9fd91e9e03c6dec1a6bb3f9e0e0cf4e14d4d7e6bcc9065d434c',
  },
};

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** `path` as named (`url`, `hash`): fetched only where it is missing or not that file. */
async function fetched(path, url, hash) {
  if (existsSync(path) && sha256(readFileSync(path)) === hash) return 'as named';
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const got = sha256(bytes);
  if (got !== hash) throw new Error(`${url}: SHA-256 ${got}, not ${hash} as named here`);
  writeFileSync(path, bytes);
  return `fetched, ${bytes.length} bytes`;
}

const release = RELEASES[version];
if (!release) throw new Error(`MediaPipe ${version}: not a release named here (see RELEASES)`);
const bundle = readFileSync(join(pkg, 'vision_bundle.mjs'), 'utf8');
if (bundle.includes('odml.pa.googleapis.com')) {
  throw new Error(`MediaPipe ${version} sends metrics to Google (odml.pa.googleapis.com): not hosted (see the top of this file)`);
}

const runtime = join(docs, 'vendor', 'mediapipe', version);
mkdirSync(runtime, { recursive: true });
writeFileSync(join(runtime, 'vision_bundle.js'), bundle.replace(/\n\/\/# sourceMappingURL=\S+\s*$/, '\n'));
for (const [from, to] of [
  ['wasm/vision_wasm_internal.js', 'vision_wasm_internal.js'],
  ['wasm/vision_wasm_internal.wasm', 'vision_wasm_internal.wasm'],
]) {
  copyFileSync(join(pkg, from), join(runtime, to));
}
console.log(`MediaPipe ${version}: docs/assets/vendor/mediapipe/${version}/`);
console.log(`  LICENSE.txt: ${await fetched(join(runtime, 'LICENSE.txt'), release.licence, release.sha256)}`);

const objectron = join(docs, 'vendor', 'mediapipe', 'objectron', OBJECTRON.version);
mkdirSync(objectron, { recursive: true });
console.log(`Objectron ${OBJECTRON.version}: docs/assets/vendor/mediapipe/objectron/${OBJECTRON.version}/`);
for (const [file, hash] of Object.entries(OBJECTRON.files)) {
  console.log(`  ${file}: ${await fetched(join(objectron, file), `https://cdn.jsdelivr.net/npm/@mediapipe/objectron@${OBJECTRON.version}/${file}`, hash)}`);
}
console.log(`  LICENSE.txt: ${await fetched(join(objectron, 'LICENSE.txt'), release.licence, release.sha256)}`);

const models = join(docs, 'models');
mkdirSync(models, { recursive: true });
for (const model of MODELS) {
  console.log(`${model.file}: ${await fetched(join(models, model.file), model.url, model.sha256)}`);
}

// The sky model: fetched as 8th Wall keep it, checked, its metadata written
// in, and checked again.
const skyPath = join(models, SKY.file);
if (existsSync(skyPath) && sha256(readFileSync(skyPath)) === SKY.sha256) {
  console.log(`${SKY.file}: as named`);
} else {
  const response = await fetch(SKY.url);
  if (!response.ok) throw new Error(`${SKY.url}: ${response.status}`);
  const original = new Uint8Array(await response.arrayBuffer());
  if (sha256(original) !== SKY.fetched) throw new Error(`${SKY.url}: SHA-256 ${sha256(original)}, not ${SKY.fetched} as named here`);
  const about = describeModel(original);
  const shape = (tensor) => `${tensor.type} [${tensor.shape.join(', ')}]`;
  if (shape(about.inputs[0]) !== 'float32 [1, 256, 144, 3]' || shape(about.outputs[0]) !== 'float32 [1, 256, 144, 20]') {
    throw new Error(`${SKY.file}: takes ${shape(about.inputs[0])} and gives ${shape(about.outputs[0])}, not the sky model's shapes`);
  }
  const written = withSegmenterMetadata(original, SKY.metadata);
  if (sha256(written) !== SKY.sha256) throw new Error(`${SKY.file}: written with SHA-256 ${sha256(written)}, not ${SKY.sha256} as named here`);
  writeFileSync(skyPath, written);
  console.log(`${SKY.file}: fetched (${original.length} bytes) and written with its metadata (${written.length} bytes)`);
}
console.log(`${SKY.licence.file}: ${await fetched(join(models, SKY.licence.file), SKY.licence.url, SKY.licence.sha256)}`);
