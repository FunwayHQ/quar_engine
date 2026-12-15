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
//   docs/assets/models/<name>.task  each model, from Google's model storage.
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
// used. (The runtime is 11.2 MB, the face model 3.8 MB and the hand model 7.8 MB: a tag that changed
// with every publication of the site would have them fetched again each time.)
//
// `npm run vendor:mediapipe` copies the runtime again, and fetches a file
// only where it is missing or is not the one named here.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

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

const models = join(docs, 'models');
mkdirSync(models, { recursive: true });
for (const model of MODELS) {
  console.log(`${model.file}: ${await fetched(join(models, model.file), model.url, model.sha256)}`);
}
