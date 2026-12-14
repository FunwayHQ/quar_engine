#!/usr/bin/env node
// Puts QUAR's files in a folder, beside the page that uses them:
//
//   node get-quar.mjs <folder> [--ref <tag, branch or commit>] [--from <checkout>] [--aframe] [--no-three]
//
// It writes two folders inside <folder> and touches nothing else there:
//
//   quar/    the AR session (quar-sdk.js, with its declarations in
//            quar-sdk.d.ts), the engine (pkg/quar_engine.js, its
//            WebAssembly and its declarations), a worker script that runs
//            the engine off the page (quar-engine-worker.js), the licence,
//            and SOURCE.txt, which says where all this came from
//   vendor/  Three.js r187, and with --aframe A-Frame 1.8, as the QUAR site
//            hosts them, with their licences (--no-three leaves Three.js out)
//
// The files come from the QUAR repository on GitHub, at the branch main
// unless --ref names another branch, a tag or a commit, all of them from one
// commit (the session and the engine have to be built from the same one);
// or from a checkout of the repository on this machine (--from, or the
// QUAR_FROM environment variable). Needs Node 18 or later.
//
// Where this machine names a proxy (HTTPS_PROXY, HTTP_PROXY or their
// lower-case forms, as a sandbox may), the files come through it on Node
// 22.21 and later: the script runs itself again with NODE_USE_ENV_PROXY=1,
// without which Node's fetch goes straight out.
//
// For tests only: QUAR_GITHUB, a server that answers in place of both
// raw.githubusercontent.com and api.github.com.
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPOSITORY = 'FunwayHQ/quar_engine';
const RAW = process.env.QUAR_GITHUB || 'https://raw.githubusercontent.com';
const API = process.env.QUAR_GITHUB || 'https://api.github.com';

// A machine that reaches the internet only through a proxy names it in the
// environment. Node's fetch goes through it only where NODE_USE_ENV_PROXY is
// 1 (added in Node 24.0 and 22.21), and straight out otherwise, which such a
// machine refuses.
const [NODE_MAJOR, NODE_MINOR] = process.versions.node.split('.').map(Number);
const NODE_GOES_THROUGH_PROXIES = NODE_MAJOR >= 24 || (NODE_MAJOR === 22 && NODE_MINOR >= 21);
const toldToUseProxies = () => NODE_GOES_THROUGH_PROXIES
  && (process.env.NODE_USE_ENV_PROXY === '1' || process.execArgv.includes('--use-env-proxy'));

/**
 * The variable that names the proxy Node's fetch takes to `url`, if one is
 * named: an https address takes HTTPS_PROXY and failing that HTTP_PROXY, a
 * plain http one HTTP_PROXY only; the lower-case names come first.
 */
function proxyFor(url) {
  const plain = ['http_proxy', 'HTTP_PROXY'];
  const names = new URL(url).protocol === 'https:' ? ['https_proxy', 'HTTPS_PROXY', ...plain] : plain;
  return names.find((name) => process.env[name]);
}

// Where a file is in the repository, where it goes in <folder>, and whether
// a page cannot do without it (declarations are for reading and editors; a
// ref from before they were built has none).
const QUAR = [
  ['docs/assets/quar-sdk.js', 'quar/quar-sdk.js', true],
  ['docs/assets/quar-sdk.d.ts', 'quar/quar-sdk.d.ts', false],
  ['docs/pkg/quar_engine.js', 'quar/pkg/quar_engine.js', true],
  ['docs/pkg/quar_engine_bg.wasm', 'quar/pkg/quar_engine_bg.wasm', true],
  ['docs/pkg/quar_engine.d.ts', 'quar/pkg/quar_engine.d.ts', false],
  ['LICENSE', 'quar/LICENSE.txt', true],
];
const THREE = [
  ['docs/assets/vendor/three.module.min.js', 'vendor/three.module.min.js', true],
  ['docs/assets/vendor/LICENSE-three.txt', 'vendor/LICENSE-three.txt', true],
];
const AFRAME = [
  ['docs/assets/vendor/aframe.min.js', 'vendor/aframe.min.js', true],
  ['docs/assets/vendor/LICENSE-aframe.txt', 'vendor/LICENSE-aframe.txt', true],
];

// The worker the session's `engineWorker` option names. The engine and the
// session are found beside it, so it is written here rather than copied
// from the site, whose folders are laid out differently.
const WORKER = `// The QUAR engine's tracker in a worker (the AR session's \`engineWorker\`).
// On a slow phone the engine takes most of every camera frame; here it
// leaves the page free to be handed the motion sensors' readings.
import init, * as engine from './pkg/quar_engine.js';
import { serveTracker } from './quar-sdk.js';

serveTracker(init().then(() => engine));
`;

function usage(problem) {
  if (problem) console.error(`get-quar: ${problem}`);
  console.error('Usage: node get-quar.mjs <folder> [--ref <tag, branch or commit>] [--from <checkout>] [--aframe] [--no-three]');
  process.exit(2);
}

function readArguments(args) {
  const options = { folder: null, ref: 'main', from: process.env.QUAR_FROM || null, aframe: false, three: true };
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--ref') options.ref = args[(i += 1)] ?? usage('--ref needs a value');
    else if (arg === '--from') options.from = args[(i += 1)] ?? usage('--from needs a value');
    else if (arg === '--aframe') options.aframe = true;
    else if (arg === '--no-three') options.three = false;
    else if (arg === '--help' || arg === '-h') usage();
    else if (arg.startsWith('-')) usage(`unknown option ${arg}`);
    else if (options.folder === null) options.folder = arg;
    else usage(`one folder only, not also ${arg}`);
  }
  if (options.folder === null) usage('which folder?');
  return options;
}

/** A ref as it goes in an address: each part encoded, the slashes of a branch's name kept. */
const inAddress = (ref) => ref.split('/').map(encodeURIComponent).join('/');

/**
 * The commit a ref names on GitHub, so that every file is fetched from the
 * same one even if the branch moves meanwhile; the ref itself where GitHub
 * will not say (it allows sixty such questions an hour from one address).
 */
async function commitOnGitHub(ref) {
  if (/^[0-9a-f]{40}$/.test(ref)) return ref;
  try {
    const response = await fetch(`${API}/repos/${REPOSITORY}/commits/${inAddress(ref)}`, {
      headers: { accept: 'application/vnd.github.sha', 'user-agent': 'get-quar' },
    });
    if (response.status === 404 || response.status === 422) throw new Error(`there is no ${ref} in ${REPOSITORY}`);
    const sha = (await response.text()).trim();
    if (response.ok && /^[0-9a-f]{40}$/.test(sha)) return sha;
  } catch (err) {
    if (err.message.startsWith('there is no')) throw err;
  }
  console.warn(`get-quar: GitHub did not say which commit ${ref} is; fetching each file at ${ref}`);
  return null;
}

/**
 * Where a proxy is named and this Node could go through it but has not been
 * told to, runs this script again told to, and ends with that run's status.
 */
function goThroughTheProxy() {
  const named = proxyFor(RAW);
  if (!named || !NODE_GOES_THROUGH_PROXIES || toldToUseProxies()) return;
  console.warn(`get-quar: going through the proxy named in ${named} (NODE_USE_ENV_PROXY=1)`);
  const again = spawnSync(process.execPath, [fileURLToPath(import.meta.url), ...process.argv.slice(2)], {
    stdio: 'inherit',
    env: { ...process.env, NODE_USE_ENV_PROXY: '1' },
  });
  process.exit(again.status ?? 1);
}

/** fetch, where a server that cannot be reached is said so in words a person can act on. */
async function fetchFrom(url, init) {
  try {
    return await fetch(url, init);
  } catch (err) {
    // A refused connection has a code; a proxy that turns the request away
    // gives only a message ("Request was cancelled.", and a code of 0).
    const why = (typeof err.cause?.code === 'string' && err.cause.code) || err.cause?.message || err.message;
    const named = proxyFor(url);
    const proxy = !named ? ''
      : toldToUseProxies() ? `Node was told to go through the proxy named in ${named}. `
      : `A proxy is named in ${named}, and Node ${process.version} does not go through one: Node 22.21 and later do. `;
    throw new Error(`could not reach ${new URL(url).host} (${why}). ${proxy}`
      + 'A checkout of the QUAR repository on this machine can be copied from instead: --from <checkout>.');
  }
}

/** The bytes of a file of the repository, or null where it has none. */
async function readFromRepository(file, { from, at }) {
  if (from) {
    try {
      return await fs.readFile(path.join(from, file));
    } catch (err) {
      if (err.code === 'ENOENT') return null;
      throw err;
    }
  }
  const url = `${RAW}/${REPOSITORY}/${inAddress(at)}/${file}`;
  const response = await fetchFrom(url, { headers: { 'user-agent': 'get-quar' } });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`${url} answered ${response.status} ${response.statusText}`);
  return Buffer.from(await response.arrayBuffer());
}

/** Which commit a checkout stands at, where git can say. */
function commitOf(checkout) {
  try {
    return execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

async function main() {
  const options = readArguments(process.argv.slice(2));
  const folder = path.resolve(options.folder);
  // Where the files come from, said without this machine's own paths: the
  // folder is meant to be published.
  let source;
  if (options.from) {
    const commit = commitOf(options.from);
    source = `a checkout of the QUAR repository${commit ? ` at commit ${commit}` : ''}`;
  } else {
    goThroughTheProxy();
    const commit = await commitOnGitHub(options.ref);
    options.at = commit ?? options.ref;
    source = `https://github.com/${REPOSITORY} at ${options.ref}${commit && commit !== options.ref ? ` (commit ${commit})` : ''}`;
  }
  const where = options.from ? 'the checkout' : options.ref;

  const wanted = [...QUAR, ...(options.three ? THREE : []), ...(options.aframe ? AFRAME : [])];
  const written = [];
  for (const [file, place, needed] of wanted) {
    const bytes = await readFromRepository(file, options);
    if (bytes === null) {
      if (needed) throw new Error(`${file} is not in the repository at ${where}`);
      console.warn(`get-quar: ${file} is not there at ${where}; going on without ${place}`);
      continue;
    }
    const target = path.join(folder, place);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, bytes);
    written.push(place);
  }
  await fs.writeFile(path.join(folder, 'quar/quar-engine-worker.js'), WORKER);
  written.push('quar/quar-engine-worker.js');

  await fs.writeFile(path.join(folder, 'quar/SOURCE.txt'), [
    `These files came from ${source}, on ${new Date().toISOString().slice(0, 10)},`,
    'put here by get-quar.mjs (the QUAR skill for Claude Code). To bring them',
    'up to date, run it again: it replaces quar/ and vendor/ file by file.',
    '',
  ].join('\n'));
  written.push('quar/SOURCE.txt');

  console.log(`get-quar: wrote ${written.length} files into ${folder}:`);
  for (const place of written) console.log(`  ${place}`);
}

main().catch((err) => {
  console.error(`get-quar: ${err.message}`);
  process.exit(1);
});
