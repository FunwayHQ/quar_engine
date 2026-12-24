#!/usr/bin/env node
// Puts QUAR's files in a folder, beside the page that uses them:
//
//   node get-quar.mjs <folder> [--ref <tag, branch or commit>] [--from <checkout>] [--via git] [--aframe] [--no-three] [--page <name> ...]
//
// It writes two folders inside <folder> and touches nothing else there:
//
//   quar/    the AR session (quar-sdk.js, with its declarations in
//            quar-sdk.d.ts), the engine (pkg/quar_engine.js, its
//            WebAssembly and its declarations), a worker script that runs
//            the engine off the page (quar-engine-worker.js), the licence,
//            and SOURCE.txt, which says where all this came from
//   vendor/  Three.js r187 with its glTF loader (GLTFLoader.min.js) and its
//            soft room (RoomEnvironment.min.js), and with --aframe A-Frame 1.8, as the QUAR site hosts them, with their
//            licences (--no-three leaves Three.js out)
//
// but for the pages asked for with --page: each of QUAR's tutorials ends in
// a finished page, written for a folder laid out as this one is, which the
// QUAR site's tests run. --page qr-code puts that
// tutorial's page beside the folders as qr-code.html, from the same commit,
// with what it needs besides (A-Frame, the picture a page looks for, as
// picture.jpg, or the model a page loads, as model.glb, with a note of where
// it came from, model.txt). A page, picture or model already in <folder> is
// never written over.
// The pages of the optional modules (faces, hands, the sky, places on a map)
// and of splats need files this script does not fetch, and are refused, with
// a word on which of the tutorials' downloads holds them.
//
// The files come from the QUAR repository on GitHub, at the branch main
// unless --ref names another branch, a tag or a commit, all of them from one
// commit (the session and the engine have to be built from the same one);
// or from a checkout of the repository on this machine (--from, or the
// QUAR_FROM environment variable). Needs Node 18 or later.
//
// From GitHub they come from raw.githubusercontent.com (and the commit a
// branch names from api.github.com). Where those cannot be reached and git
// is on this machine, they come through git from github.com alone, as much
// of the repository as these files need (--via git does that from the
// start): a sandbox that lets out only to github.com, as the Claude app's
// does, then still has them. Nothing is written until every file is read.
//
// Where this machine names a proxy (HTTPS_PROXY, HTTP_PROXY or their
// lower-case forms, as a sandbox may), the files come through it on Node
// 22.21 and later: the script runs itself again with NODE_USE_ENV_PROXY=1,
// without which Node's fetch goes straight out.
//
// For tests only: QUAR_GITHUB, a server that answers in place of both
// raw.githubusercontent.com and api.github.com, and QUAR_GIT, a repository
// git fetches from in place of github.com's.
import fs from 'node:fs/promises';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPOSITORY = 'FunwayHQ/quar_engine';
const RAW = process.env.QUAR_GITHUB || 'https://raw.githubusercontent.com';
const API = process.env.QUAR_GITHUB || 'https://api.github.com';
const GIT = process.env.QUAR_GIT || `https://github.com/${REPOSITORY}.git`;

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
// a page cannot do without it (declarations are for reading and editors, and
// the glTF loader and the soft room are for pages that load models; a ref
// from before they were added has none).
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
  ['docs/assets/vendor/GLTFLoader.min.js', 'vendor/GLTFLoader.min.js', false],
  ['docs/assets/vendor/RoomEnvironment.min.js', 'vendor/RoomEnvironment.min.js', false],
  ['docs/assets/vendor/LICENSE-three.txt', 'vendor/LICENSE-three.txt', true],
];
const AFRAME = [
  ['docs/assets/vendor/aframe.min.js', 'vendor/aframe.min.js', true],
  ['docs/assets/vendor/LICENSE-aframe.txt', 'vendor/LICENSE-aframe.txt', true],
];

// Where QUAR's tutorials keep their finished pages in the repository.
const TUTORIAL_PAGES = 'site/tutorials/pages';
// A line of a tutorial page that only marks a part of it for the tutorial's
// text (`// [name]`, `<!-- [/name] -->`, `/* [name] */`), left out as the
// site's downloads leave it out.
const MARKER = /^\s*(?:\/\/|<!--|\/\*)\s*\[\/?[a-z0-9-]+\]\s*(?:-->|\*\/)?\s*$/;
// A file a page names beside it, such as './quar/quar-sdk.js'.
const BESIDE = /["'](\.\/[^"'?#\s]+)["']/g;
// What a tutorial page may name besides QUAR's files and the libraries, and
// where it is in the repository: the picture that the picture tutorial
// looks for and the walls tutorial hangs, and the model that the model
// tutorial loads.
const PAGE_FILES = {
  'picture.jpg': 'docs/assets/demo-target.jpg',
  'model.glb': 'docs/assets/models/arm_chair_01-1k-1.glb',
};
// What goes beside such a file, and where it is in the repository: the
// model's note (where it came from, its author and its licence). Written
// only where the file itself is: never beside a model of the person's own.
const ALONG_WITH = {
  'model.glb': [['model.txt', 'docs/assets/models/arm_chair_01-1k-1.txt']],
};

// What the tutorials' pages need that this script does not fetch, and the
// download on the tutorials' pages that holds the page with all of it.
const DOWNLOADS = [
  [/^(quar\/quar-(face|hands)\.|models\/(face|hand)_)/, 'Download faces and hands'],
  [/^(quar\/quar-sky\.|models\/sky_)/, 'Download the sky'],
  [/^(quar\/quar-shoes[.-]|vendor\/mediapipe\/objectron\/)/, 'Download the shoes'],
  [/^quar\/quar-geo\./, 'Download the starter'],
  [/^(vendor\/spark\/|splat\.)/, 'Download the splat'],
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
  console.error('Usage: node get-quar.mjs <folder> [--ref <tag, branch or commit>] [--from <checkout>] [--via git] [--aframe] [--no-three] [--page <name> ...]');
  process.exit(2);
}

function readArguments(args) {
  const options = { folder: null, ref: 'main', from: process.env.QUAR_FROM || null, git: false, aframe: false, three: true, pages: [] };
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--ref') options.ref = args[(i += 1)] ?? usage('--ref needs a value');
    else if (arg === '--from') options.from = args[(i += 1)] ?? usage('--from needs a value');
    else if (arg === '--via') {
      const via = args[(i += 1)];
      if (via !== 'git') usage('--via takes git');
      options.git = true;
    }
    else if (arg === '--page') {
      const name = args[(i += 1)] ?? usage('--page needs the name of a tutorial page, such as qr-code');
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) usage(`--page takes the name of a tutorial page, such as qr-code, not ${name}`);
      if (!options.pages.includes(name)) options.pages.push(name);
    } else if (arg === '--aframe') options.aframe = true;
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
    throw unreachable(`could not reach ${new URL(url).host} (${why}). ${proxy}`
      + 'A checkout of the QUAR repository on this machine can be copied from instead: --from <checkout>.');
  }
}

/** An error that says GitHub's files could not be had from where they were asked for (git may still have them). */
function unreachable(message) {
  const err = new Error(message);
  err.unreachable = true;
  return err;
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
  if (!response.ok) throw unreachable(`${url} answered ${response.status} ${response.statusText}`);
  return Buffer.from(await response.arrayBuffer());
}

/**
 * The tutorial pages asked for, without their marker lines, each with the
 * files it names besides QUAR's and the libraries' (read here too), and
 * what goes beside them. Turns on A-Frame, or Three.js, where a page needs
 * it. Refuses a page that needs a file this script does not fetch, before
 * anything is written.
 */
async function readPages(options, where) {
  const ours = new Set([...QUAR, ...THREE, ...AFRAME].map(([, place]) => place).concat('quar/quar-engine-worker.js'));
  const pages = [];
  const files = new Map();
  const alongside = new Map();
  for (const name of options.pages) {
    const bytes = await readFromRepository(`${TUTORIAL_PAGES}/${name}.html`, options);
    if (bytes === null) throw new Error(`there is no tutorial page ${name} in the repository at ${where}`);
    const text = bytes.toString('utf8').split('\n').filter((line) => !MARKER.test(line)).join('\n');
    const named = [...new Set([...text.matchAll(BESIDE)].map((found) => found[1].slice(2)))];
    const missing = named.filter((file) => !ours.has(file) && !Object.hasOwn(PAGE_FILES, file));
    if (missing.length) {
      const download = DOWNLOADS.find(([files]) => missing.some((file) => files.test(file)));
      throw new Error(`${name}.html needs ${missing.join(', ')}, which get-quar.mjs does not fetch`
        + (download ? `. The page and all it needs come in one of the downloads of QUAR's tutorials ("${download[1]}")` : ''));
    }
    if (named.some((file) => AFRAME.some(([, place]) => place === file))) options.aframe = true;
    if (named.some((file) => THREE.some(([, place]) => place === file)) && !options.three) {
      console.warn(`get-quar: ${name}.html loads Three.js; fetching it after all`);
      options.three = true;
    }
    for (const file of named.filter((place) => Object.hasOwn(PAGE_FILES, place) && !files.has(place))) {
      const found = await readFromRepository(PAGE_FILES[file], options);
      if (found === null) throw new Error(`${PAGE_FILES[file]} is not in the repository at ${where}`);
      files.set(file, found);
      const more = [];
      for (const [place, from] of ALONG_WITH[file] ?? []) {
        const bytes = await readFromRepository(from, options);
        if (bytes === null) throw new Error(`${from} is not in the repository at ${where}`);
        more.push([place, bytes]);
      }
      alongside.set(file, more);
    }
    pages.push({ name, text });
  }
  return { pages, files, alongside };
}

/** Writes `bytes` at `place` in `folder`, unless a file is there already; says whether it did. */
async function writeNew(folder, place, bytes, written) {
  try {
    await fs.writeFile(path.join(folder, place), bytes, { flag: 'wx' });
    written.push(place);
    return true;
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
    console.warn(`get-quar: ${place} is there already; kept as it is`);
    return false;
  }
}

/** Which commit a checkout stands at, where git can say. */
function commitOf(checkout) {
  try {
    return execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

/** Whether git is on this machine. */
function hasGit() {
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/**
 * A checkout, in a folder of its own, of the files this script may read at
 * `ref`, fetched by git from github.com (or QUAR_GIT) alone: one commit,
 * without the history, and of its files only these (a partial clone and a
 * sparse checkout). Its commit too.
 */
function checkoutWithGit(ref) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'get-quar-git-'));
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const wanted = [
    ...[...QUAR, ...THREE, ...AFRAME].map(([file]) => file),
    `${TUTORIAL_PAGES}/*.html`,
    ...Object.values(PAGE_FILES),
    ...Object.values(ALONG_WITH).flat().map(([, file]) => file),
  ];
  try {
    git('init', '-q');
    git('remote', 'add', 'origin', GIT);
    git('-c', 'protocol.version=2', 'fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', ref);
    const commit = git('rev-parse', 'FETCH_HEAD');
    git('config', 'core.sparseCheckout', 'true');
    writeFileSync(path.join(dir, '.git', 'info', 'sparse-checkout'), wanted.map((file) => `/${file}\n`).join(''));
    git('checkout', '-q', commit);
    return { dir, commit };
  } catch (err) {
    rmSync(dir, { recursive: true, force: true });
    const lines = String(err.stderr ?? '').split('\n').map((line) => line.trim()).filter(Boolean);
    const fatal = lines.find((line) => line.startsWith('fatal:'));
    const said = (fatal ? fatal.slice('fatal:'.length).trim() : lines.pop()) || err.message;
    throw new Error(`git could not fetch ${ref} from ${GIT.startsWith('file:') ? 'the repository it was given' : new URL(GIT).host} (${said})`);
  }
}

/** Every file wanted, read: QUAR's and the libraries' (where they go, and their bytes), and the pages asked for with theirs. Nothing is written. */
async function gather(options, where) {
  const { pages, files, alongside } = await readPages(options, where);
  const wanted = [...QUAR, ...(options.three ? THREE : []), ...(options.aframe ? AFRAME : [])];
  const read = [];
  for (const [file, place, needed] of wanted) {
    const bytes = await readFromRepository(file, options);
    if (bytes === null) {
      if (needed) throw new Error(`${file} is not in the repository at ${where}`);
      console.warn(`get-quar: ${file} is not there at ${where}; going on without ${place}`);
      continue;
    }
    read.push([place, bytes]);
  }
  return { pages, files, alongside, read };
}

/** Every file wanted, fetched by git into a checkout of its own, read, and the checkout let go; and where they came from. */
async function gatherWithGit(options) {
  const { dir, commit } = checkoutWithGit(options.ref);
  try {
    const gathered = await gather({ ...options, from: dir }, options.ref);
    const source = `https://github.com/${REPOSITORY} at ${options.ref}${commit !== options.ref ? ` (commit ${commit})` : ''}, through git`;
    return { ...gathered, source };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function main() {
  const options = readArguments(process.argv.slice(2));
  const folder = path.resolve(options.folder);
  // Where the files come from, said without this machine's own paths: the
  // folder is meant to be published.
  let gathered;
  if (options.from) {
    const commit = commitOf(options.from);
    gathered = { ...(await gather(options, 'the checkout')), source: `a checkout of the QUAR repository${commit ? ` at commit ${commit}` : ''}` };
  } else if (options.git) {
    gathered = await gatherWithGit(options);
  } else {
    goThroughTheProxy();
    try {
      const commit = await commitOnGitHub(options.ref);
      gathered = await gather({ ...options, at: commit ?? options.ref }, options.ref);
      gathered.source = `https://github.com/${REPOSITORY} at ${options.ref}${commit && commit !== options.ref ? ` (commit ${commit})` : ''}`;
    } catch (err) {
      if (!err.unreachable) throw err;
      if (!hasGit()) throw new Error(`${err.message} Nor is git on this machine, which could have fetched them from github.com alone.`);
      console.warn(`get-quar: ${err.message.split(' (')[0]}; fetching through git from github.com instead`);
      try {
        gathered = await gatherWithGit(options);
      } catch (again) {
        throw new Error(`${err.message} Then ${again.message}.`);
      }
    }
  }
  const { pages, files, alongside, read, source } = gathered;

  const written = [];
  for (const [place, bytes] of read) {
    const target = path.join(folder, place);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, bytes);
    written.push(place);
  }
  await fs.writeFile(path.join(folder, 'quar/quar-engine-worker.js'), WORKER);
  written.push('quar/quar-engine-worker.js');

  await fs.writeFile(path.join(folder, 'quar/SOURCE.txt'), [
    `These files came from ${source}, on ${new Date().toISOString().slice(0, 10)},`,
    'put here by get-quar.mjs (the script of the QUAR skill for AI assistants).',
    'To bring them up to date, run it again: it replaces quar/ and vendor/',
    'file by file.',
    ...(pages.length ? [
      '',
      `Asked for with --page: ${pages.map(({ name }) => `${name}.html`).join(', ')}, the finished`,
      `${pages.length > 1 ? 'pages of QUAR\'s tutorials' : 'page of a QUAR tutorial'} (site/tutorials/pages/ in the repository),`,
      'from the same commit. A page, picture or model already beside these',
      'folders is never written over: once there, it is the site\'s own.',
    ] : []),
    '',
  ].join('\n'));
  written.push('quar/SOURCE.txt');

  for (const [place, bytes] of files) {
    if (!(await writeNew(folder, place, bytes, written))) continue;
    for (const [beside, more] of alongside.get(place)) await writeNew(folder, beside, more, written);
  }
  for (const { name, text } of pages) await writeNew(folder, `${name}.html`, text, written);

  console.log(`get-quar: wrote ${written.length} files into ${folder}:`);
  for (const place of written) console.log(`  ${place}`);
}

main().catch((err) => {
  console.error(`get-quar: ${err.message}`);
  process.exit(1);
});
