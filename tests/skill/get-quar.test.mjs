// The QUAR skill's get-quar.mjs (plugins/quar/skills/ar-pages/scripts):
// what it writes, from a checkout and from GitHub (a stand-in server, so
// that the test needs no network), and that the folder it fills, which is
// meant to be published, says nothing of this machine; the tutorials' pages
// it puts beside the files (--page); that it comes through a proxy where one
// is named, fetches through git from github.com alone where GitHub's files
// cannot be reached (a stand-in repository on this machine), and says what
// else to try where neither can be.
//
//   node --test tests/skill/get-quar.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const script = path.join(repo, 'plugins', 'quar', 'skills', 'ar-pages', 'scripts', 'get-quar.mjs');

const SESSION = ['docs/assets/quar-sdk.js', 'quar/quar-sdk.js'];
const FILES = [
  SESSION,
  ['docs/assets/quar-sdk.d.ts', 'quar/quar-sdk.d.ts'],
  ['docs/pkg/quar_engine.js', 'quar/pkg/quar_engine.js'],
  ['docs/pkg/quar_engine_bg.wasm', 'quar/pkg/quar_engine_bg.wasm'],
  ['docs/pkg/quar_engine.d.ts', 'quar/pkg/quar_engine.d.ts'],
  ['LICENSE', 'quar/LICENSE.txt'],
];
const THREE = [
  ['docs/assets/vendor/three.module.min.js', 'vendor/three.module.min.js'],
  ['docs/assets/vendor/GLTFLoader.min.js', 'vendor/GLTFLoader.min.js'],
  ['docs/assets/vendor/RoomEnvironment.min.js', 'vendor/RoomEnvironment.min.js'],
  ['docs/assets/vendor/LICENSE-three.txt', 'vendor/LICENSE-three.txt'],
];
/** The model the model tutorial's page loads, and the note of where it came from. */
const MODEL = [
  ['docs/assets/models/arm_chair_01-1k-1.glb', 'model.glb'],
  ['docs/assets/models/arm_chair_01-1k-1.txt', 'model.txt'],
];
const AFRAME = [
  ['docs/assets/vendor/aframe.min.js', 'vendor/aframe.min.js'],
  ['docs/assets/vendor/LICENSE-aframe.txt', 'vendor/LICENSE-aframe.txt'],
];

/** Whether git is on this machine (the route through git is tested only where it is). */
const HAS_GIT = spawnSync('git', ['--version']).status === 0;

/** Where a machine names a proxy (see PROXY_NAMES in get-quar.mjs). */
const PROXY_NAMES = ['https_proxy', 'HTTPS_PROXY', 'http_proxy', 'HTTP_PROXY', 'no_proxy', 'NO_PROXY', 'NODE_USE_ENV_PROXY'];

/** Whether this Node's fetch goes through a proxy named in the environment (Node 24.0 and 22.21 on). */
const NODE_GOES_THROUGH_PROXIES = (() => {
  const [major, minor] = process.versions.node.split('.').map(Number);
  return major >= 24 || (major === 22 && minor >= 21);
})();

/**
 * Run get-quar.mjs; resolves to its exit code and what it printed. It runs
 * without this machine's proxy, if any: a test names one itself. Its git,
 * unless a test gives it a repository, is pointed at one that is not
 * there, so that no test fetches from github.com.
 */
function getQuar(args, env = {}) {
  const inherited = { ...process.env, QUAR_FROM: '', QUAR_GIT: 'file:///nowhere/quar-git-for-tests' };
  for (const name of PROXY_NAMES) delete inherited[name];
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [script, ...args], { env: { ...inherited, ...env } });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

function emptyFolder() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'get-quar-'));
}

/** A port on this machine that nothing answers on. */
async function closedPort() {
  const server = createServer();
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address();
  await new Promise((done) => server.close(done));
  return port;
}

/** A stand-in for GitHub that has every file at `commit`, as main. */
async function standInGitHub(t, commit) {
  const asked = [];
  const github = createServer((request, response) => {
    asked.push(request.url);
    if (request.url === '/repos/FunwayHQ/quar_engine/commits/main') {
      response.writeHead(200, { 'content-type': 'text/plain' });
      response.end(`${commit}\n`);
      return;
    }
    const prefix = `/FunwayHQ/quar_engine/${commit}/`;
    const file = request.url.startsWith(prefix) ? request.url.slice(prefix.length) : null;
    if (!file || !fs.existsSync(path.join(repo, file))) {
      response.writeHead(404);
      response.end('404: Not Found');
      return;
    }
    response.writeHead(200);
    response.end(fs.readFileSync(path.join(repo, file)));
  });
  await new Promise((done) => github.listen(0, '127.0.0.1', done));
  t.after(() => github.close());
  return { base: `http://127.0.0.1:${github.address().port}`, port: github.address().port, asked };
}

/**
 * A stand-in for github.com's git: a repository on this machine with one
 * commit of the files get-quar.mjs may fetch, as the checkout has them, and
 * one file it must not (a partial clone and a sparse checkout leave it be).
 * Served as github.com serves, a partial clone and any commit asked for.
 */
function standInGitRepository(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'get-quar-repo-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const pages = fs.readdirSync(path.join(repo, 'site', 'tutorials', 'pages'))
    .filter((name) => name.endsWith('.html')).map((name) => `site/tutorials/pages/${name}`);
  const files = [...FILES, ...THREE, ...AFRAME, ...MODEL].map(([from]) => from)
    .concat('docs/assets/demo-target.jpg', pages);
  for (const file of files) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.copyFileSync(path.join(repo, file), path.join(dir, file));
  }
  fs.writeFileSync(path.join(dir, 'not-wanted.txt'), 'never fetched');
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('-c', 'user.name=QUAR tests', '-c', 'user.email=tests@quar.invalid', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'files');
  git('config', 'uploadpack.allowFilter', 'true');
  git('config', 'uploadpack.allowAnySHA1InWant', 'true');
  return { url: `file://${dir}`, commit: git('rev-parse', 'HEAD') };
}

/** Every file under `folder`, as paths relative to it with forward slashes. */
function filesIn(folder) {
  return fs.readdirSync(folder, { recursive: true })
    .filter((name) => fs.statSync(path.join(folder, name)).isFile())
    .map((name) => name.split(path.sep).join('/'))
    .sort();
}

function sameAsRepository(folder, pairs) {
  for (const [from, to] of pairs) {
    assert.ok(fs.readFileSync(path.join(repo, from)).equals(fs.readFileSync(path.join(folder, to))), `${to} is ${from}`);
  }
}

/**
 * A tutorial's finished page as the repository has it, without the lines
 * that only mark its parts (the rule scripts/site_tutorials.py builds by),
 * and how many such lines it has.
 */
function withoutMarkers(name) {
  const marker = /^\s*(?:\/\/|<!--|\/\*)\s*\[\/?[a-z0-9-]+\]\s*(?:-->|\*\/)?\s*$/;
  const lines = fs.readFileSync(path.join(repo, 'site', 'tutorials', 'pages', `${name}.html`), 'utf8').split('\n');
  const kept = lines.filter((line) => !marker.test(line));
  return { text: kept.join('\n'), dropped: lines.length - kept.length };
}

/** What SOURCE.txt must never hold: where this machine keeps things. */
function saysNothingOfThisMachine(text, folder) {
  for (const place of [repo, folder, os.homedir(), os.tmpdir(), fs.realpathSync(os.tmpdir())]) {
    assert.ok(!text.includes(place), `SOURCE.txt names ${place}`);
  }
  const user = os.userInfo().username;
  if (user.length >= 4) assert.ok(!text.includes(user), 'SOURCE.txt names this machine\'s user');
}

test('from a checkout: the session, the engine and Three.js as the repository has them, and a worker that loads them', async () => {
  const folder = emptyFolder();
  fs.writeFileSync(path.join(folder, 'index.html'), 'the page');
  const run = await getQuar([folder, '--from', repo]);
  assert.equal(run.code, 0, run.stderr);
  sameAsRepository(folder, [...FILES, ...THREE]);
  const worker = fs.readFileSync(path.join(folder, 'quar', 'quar-engine-worker.js'), 'utf8');
  assert.match(worker, /^import init, \* as engine from '\.\/pkg\/quar_engine\.js';$/m);
  assert.match(worker, /^import \{ serveTracker \} from '\.\/quar-sdk\.js';$/m);
  assert.match(worker, /^serveTracker\(init\(\)\.then\(\(\) => engine\)\);$/m);
  // The bundle offers what the worker calls.
  assert.match(fs.readFileSync(path.join(repo, SESSION[0]), 'utf8'), /export\s*\{[^}]*\bserveTracker\b/);
  // Nothing else in the folder is touched, and A-Frame is not wanted.
  assert.equal(fs.readFileSync(path.join(folder, 'index.html'), 'utf8'), 'the page');
  assert.deepEqual(filesIn(folder), [
    'index.html', ...[...FILES, ...THREE].map(([, to]) => to), 'quar/SOURCE.txt', 'quar/quar-engine-worker.js',
  ].sort());
  const source = fs.readFileSync(path.join(folder, 'quar', 'SOURCE.txt'), 'utf8');
  assert.match(source, /^These files came from a checkout of the QUAR repository/);
  saysNothingOfThisMachine(source, folder);
  fs.rmSync(folder, { recursive: true, force: true });
});

test('--aframe adds A-Frame, and --no-three leaves Three.js out', async () => {
  const folder = emptyFolder();
  const run = await getQuar([folder, '--from', repo, '--aframe', '--no-three']);
  assert.equal(run.code, 0, run.stderr);
  sameAsRepository(folder, [...FILES, ...AFRAME]);
  assert.equal(fs.existsSync(path.join(folder, 'vendor', 'three.module.min.js')), false);
  fs.rmSync(folder, { recursive: true, force: true });
});

test('from GitHub: every file from the one commit the branch names, and SOURCE.txt says which', async (t) => {
  const commit = 'a'.repeat(40);
  const asked = [];
  const github = createServer((request, response) => {
    asked.push({ path: request.url, accept: request.headers.accept });
    if (request.url === '/repos/FunwayHQ/quar_engine/commits/main') {
      response.writeHead(200, { 'content-type': 'text/plain' });
      response.end(`${commit}\n`);
      return;
    }
    if (request.url.startsWith('/repos/')) {
      response.writeHead(422);
      response.end('{"message":"No commit found"}');
      return;
    }
    const prefix = `/FunwayHQ/quar_engine/${commit}/`;
    const file = request.url.startsWith(prefix) ? request.url.slice(prefix.length) : null;
    // A commit from before the declarations were built has none.
    if (!file || file.endsWith('.d.ts') || !fs.existsSync(path.join(repo, file))) {
      response.writeHead(404);
      response.end('404: Not Found');
      return;
    }
    response.writeHead(200);
    response.end(fs.readFileSync(path.join(repo, file)));
  });
  await new Promise((done) => github.listen(0, '127.0.0.1', done));
  t.after(() => github.close());
  const base = `http://127.0.0.1:${github.address().port}`;

  const folder = emptyFolder();
  const run = await getQuar([folder], { QUAR_GITHUB: base });
  assert.equal(run.code, 0, run.stderr);
  assert.equal(asked[0].path, '/repos/FunwayHQ/quar_engine/commits/main');
  assert.equal(asked[0].accept, 'application/vnd.github.sha');
  for (const { path: where } of asked.slice(1)) assert.ok(where.startsWith(`/FunwayHQ/quar_engine/${commit}/`), where);
  sameAsRepository(folder, [...FILES, ...THREE].filter(([from]) => !from.endsWith('.d.ts')));
  assert.equal(fs.existsSync(path.join(folder, 'quar', 'quar-sdk.d.ts')), false);
  assert.match(run.stderr, /docs\/assets\/quar-sdk\.d\.ts is not there at main; going on without quar\/quar-sdk\.d\.ts/);
  const source = fs.readFileSync(path.join(folder, 'quar', 'SOURCE.txt'), 'utf8');
  assert.match(source, new RegExp(`^These files came from https://github\\.com/FunwayHQ/quar_engine at main \\(commit ${commit}\\), on \\d{4}-\\d\\d-\\d\\d,`));
  saysNothingOfThisMachine(source, folder);

  // A ref the repository does not have is said so, and nothing is written.
  const nowhere = emptyFolder();
  const refused = await getQuar([nowhere, '--ref', 'no-such-branch'], { QUAR_GITHUB: base });
  assert.equal(refused.code, 1);
  assert.match(refused.stderr, /there is no no-such-branch in FunwayHQ\/quar_engine/);
  assert.deepEqual(filesIn(nowhere), []);
  for (const made of [folder, nowhere]) fs.rmSync(made, { recursive: true, force: true });
});

test('where a proxy is named, the files come through it', {
  skip: !NODE_GOES_THROUGH_PROXIES && `Node ${process.version} does not go through a proxy (22.21 and later do)`,
}, async (t) => {
  const commit = 'b'.repeat(40);
  const github = await standInGitHub(t, commit);
  // A stand-in proxy. Node's fetch goes through one by a tunnel (CONNECT),
  // to a plain http address too.
  const tunnelled = [];
  const proxy = createServer((request, response) => {
    response.writeHead(405);
    response.end();
  });
  proxy.on('connect', (request, socket, head) => {
    tunnelled.push(request.url);
    const [host, port] = request.url.split(':');
    const onward = net.connect(Number(port), host, () => {
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      onward.write(head);
      onward.pipe(socket);
      socket.pipe(onward);
    });
    onward.on('error', () => socket.destroy());
    socket.on('error', () => onward.destroy());
  });
  await new Promise((done) => proxy.listen(0, '127.0.0.1', done));
  t.after(() => proxy.close());

  const folder = emptyFolder();
  const run = await getQuar([folder], { QUAR_GITHUB: github.base, HTTP_PROXY: `http://127.0.0.1:${proxy.address().port}` });
  assert.equal(run.code, 0, run.stderr);
  assert.match(run.stderr, /going through the proxy named in HTTP_PROXY/);
  sameAsRepository(folder, [...FILES, ...THREE]);
  assert.ok(github.asked.length > 0);
  assert.ok(tunnelled.length > 0, 'nothing went through the proxy');
  for (const to of tunnelled) assert.equal(to, `127.0.0.1:${github.port}`);
  fs.rmSync(folder, { recursive: true, force: true });
});

test('where GitHub cannot be reached, it says what else to try', async () => {
  const nowhere = `http://127.0.0.1:${await closedPort()}`;
  const host = nowhere.slice('http://'.length).replace(/\./g, '\\.');
  const folder = emptyFolder();
  const run = await getQuar([folder], { QUAR_GITHUB: nowhere });
  assert.equal(run.code, 1);
  assert.match(run.stderr, new RegExp(`get-quar: could not reach ${host} \\(ECONNREFUSED\\)\\. A checkout of the QUAR repository on this machine can be copied from instead: --from <checkout>\\.`));
  if (HAS_GIT) {
    assert.match(run.stderr, /fetching through git from github\.com instead/);
    assert.match(run.stderr, /Then git could not fetch main from the repository it was given \('\/nowhere\/quar-git-for-tests' does not appear to be a git repository\)\./);
  }
  assert.deepEqual(filesIn(folder), []);

  // With a proxy named, which cannot be reached either: what it says
  // depends on whether this Node goes through one.
  const proxied = await getQuar([folder], { QUAR_GITHUB: nowhere, HTTP_PROXY: `http://127.0.0.1:${await closedPort()}` });
  assert.equal(proxied.code, 1);
  assert.match(proxied.stderr, NODE_GOES_THROUGH_PROXIES
    ? /Node was told to go through the proxy named in HTTP_PROXY\./
    : /A proxy is named in HTTP_PROXY, and Node v[\d.]+ does not go through one: Node 22\.21 and later do\./);
  assert.deepEqual(filesIn(folder), []);
  fs.rmSync(folder, { recursive: true, force: true });
});

test('where GitHub\'s files cannot be reached, git fetches them from github.com alone, all from the one commit', {
  skip: !HAS_GIT && 'git is not on this machine',
}, async (t) => {
  const stand = standInGitRepository(t);
  const nowhere = `http://127.0.0.1:${await closedPort()}`;
  const folder = emptyFolder();
  const run = await getQuar([folder, '--page', 'model', '--aframe'], { QUAR_GITHUB: nowhere, QUAR_GIT: stand.url });
  assert.equal(run.code, 0, run.stderr);
  assert.match(run.stderr, /could not reach 127\.0\.0\.1:\d+; fetching through git from github\.com instead/);
  sameAsRepository(folder, [...FILES, ...THREE, ...AFRAME, ...MODEL]);
  assert.equal(fs.readFileSync(path.join(folder, 'model.html'), 'utf8'), withoutMarkers('model').text);
  assert.deepEqual(filesIn(folder), [
    ...[...FILES, ...THREE, ...AFRAME, ...MODEL].map(([, to]) => to), 'model.html', 'quar/SOURCE.txt', 'quar/quar-engine-worker.js',
  ].sort());
  const source = fs.readFileSync(path.join(folder, 'quar', 'SOURCE.txt'), 'utf8');
  assert.match(source, new RegExp(`^These files came from https://github\\.com/FunwayHQ/quar_engine at main \\(commit ${stand.commit}\\), through git, on \\d{4}-\\d{2}-\\d{2},`));
  saysNothingOfThisMachine(source, folder);
  // The checkout git made is let go.
  assert.deepEqual(fs.readdirSync(os.tmpdir()).filter((name) => name.startsWith('get-quar-git-')
    && fs.statSync(path.join(os.tmpdir(), name)).mtimeMs >= Date.now() - 60_000), []);
  fs.rmSync(folder, { recursive: true, force: true });
});

test('--via git fetches through git from the start, a commit asked for by its hash too', {
  skip: !HAS_GIT && 'git is not on this machine',
}, async (t) => {
  const stand = standInGitRepository(t);
  const github = await standInGitHub(t, 'd'.repeat(40));
  const folder = emptyFolder();
  const run = await getQuar([folder, '--via', 'git', '--ref', stand.commit, '--page', 'walls'], { QUAR_GITHUB: github.base, QUAR_GIT: stand.url });
  assert.equal(run.code, 0, run.stderr);
  assert.deepEqual(github.asked, [], 'nothing was asked of GitHub\'s other servers');
  sameAsRepository(folder, [...FILES, ...THREE, ['docs/assets/demo-target.jpg', 'picture.jpg']]);
  assert.equal(fs.readFileSync(path.join(folder, 'walls.html'), 'utf8'), withoutMarkers('walls').text);
  assert.match(fs.readFileSync(path.join(folder, 'quar', 'SOURCE.txt'), 'utf8'),
    new RegExp(`^These files came from https://github\\.com/FunwayHQ/quar_engine at ${stand.commit}, through git,`));
  const wrong = await getQuar([folder, '--via', 'svn']);
  assert.equal(wrong.code, 2);
  assert.match(wrong.stderr, /--via takes git/);
  fs.rmSync(folder, { recursive: true, force: true });
});

test('--page puts a tutorial\'s finished page beside the files, without its marker lines, with what it needs, and never over the person\'s own', async () => {
  const folder = emptyFolder();
  const run = await getQuar([folder, '--from', repo, '--page', 'qr-code', '--page', 'picture', '--page', 'aframe']);
  assert.equal(run.code, 0, run.stderr);
  for (const name of ['qr-code', 'picture', 'aframe']) {
    const { text, dropped } = withoutMarkers(name);
    assert.ok(dropped > 0, `${name}.html has marker lines in the repository`);
    const page = fs.readFileSync(path.join(folder, `${name}.html`), 'utf8');
    assert.equal(page, text, `${name}.html is the tutorial's page without its marker lines`);
    // Everything it loads from beside it is there.
    for (const [, file] of page.matchAll(/["'](\.\/[^"'?#\s]+)["']/g)) {
      assert.ok(fs.existsSync(path.join(folder, file)), `${name}.html names ${file}`);
    }
  }
  // The picture the picture tutorial looks for, and A-Frame for its page.
  sameAsRepository(folder, [...FILES, ...THREE, ...AFRAME, ['docs/assets/demo-target.jpg', 'picture.jpg']]);
  const source = fs.readFileSync(path.join(folder, 'quar', 'SOURCE.txt'), 'utf8');
  assert.match(source, /Asked for with --page: qr-code\.html, picture\.html, aframe\.html, the finished\npages of QUAR's tutorials/);
  saysNothingOfThisMachine(source);

  // Again, over a page and a picture of the person's own: both are kept.
  fs.writeFileSync(path.join(folder, 'qr-code.html'), 'my page');
  fs.writeFileSync(path.join(folder, 'picture.jpg'), 'my picture');
  const again = await getQuar([folder, '--from', repo, '--page', 'qr-code', '--page', 'picture']);
  assert.equal(again.code, 0, again.stderr);
  assert.equal(fs.readFileSync(path.join(folder, 'qr-code.html'), 'utf8'), 'my page');
  assert.equal(fs.readFileSync(path.join(folder, 'picture.jpg'), 'utf8'), 'my picture');
  assert.match(again.stderr, /qr-code\.html is there already; kept as it is/);
  assert.match(again.stderr, /picture\.jpg is there already; kept as it is/);

  // A page that loads Three.js brings it, --no-three or not.
  const without = emptyFolder();
  const three = await getQuar([without, '--from', repo, '--no-three', '--page', 'walls']);
  assert.equal(three.code, 0, three.stderr);
  assert.match(three.stderr, /walls\.html loads Three\.js; fetching it after all/);
  sameAsRepository(without, THREE);
  for (const made of [folder, without]) fs.rmSync(made, { recursive: true, force: true });
});

test('--page model brings the model the page loads and its note, and never a note beside a model of the person\'s own', async () => {
  const folder = emptyFolder();
  const run = await getQuar([folder, '--from', repo, '--page', 'model']);
  assert.equal(run.code, 0, run.stderr);
  const { text } = withoutMarkers('model');
  assert.equal(fs.readFileSync(path.join(folder, 'model.html'), 'utf8'), text);
  for (const [, file] of text.matchAll(/["'](\.\/[^"'?#\s]+)["']/g)) {
    assert.ok(fs.existsSync(path.join(folder, file)), `model.html names ${file}`);
  }
  // The loader comes with Three.js; the model and its note beside the page.
  sameAsRepository(folder, [...FILES, ...THREE, ...MODEL]);
  assert.deepEqual(filesIn(folder), [
    ...[...FILES, ...THREE, ...MODEL].map(([, to]) => to), 'model.html', 'quar/SOURCE.txt', 'quar/quar-engine-worker.js',
  ].sort());
  assert.match(fs.readFileSync(path.join(folder, 'quar', 'SOURCE.txt'), 'utf8'), /A page, picture or model already beside these\nfolders is never written over/);

  // Beside a model of the person's own: it is kept, and no note of another
  // model is put beside it.
  const own = emptyFolder();
  fs.writeFileSync(path.join(own, 'model.glb'), 'my model');
  const again = await getQuar([own, '--from', repo, '--page', 'model']);
  assert.equal(again.code, 0, again.stderr);
  assert.equal(fs.readFileSync(path.join(own, 'model.glb'), 'utf8'), 'my model');
  assert.equal(fs.existsSync(path.join(own, 'model.txt')), false);
  assert.match(again.stderr, /model\.glb is there already; kept as it is/);
  for (const made of [folder, own]) fs.rmSync(made, { recursive: true, force: true });
});

test('--page refuses, before writing anything, a page that needs files it does not fetch, and a page that is not there', async () => {
  const folder = emptyFolder();
  // Each says which of the tutorials' downloads holds the page with all it needs.
  for (const [page, needs, download] of [
    ['hands', 'quar/quar-face.js, quar/quar-hands.js', 'Download faces and hands'],
    ['sky', 'quar/quar-sky.js', 'Download the sky'],
    ['shoes', 'quar/quar-shoes.js', 'Download the shoes'],
    ['places', 'quar/quar-geo.js', 'Download the starter'],
    ['splat', 'vendor/spark/', 'Download the splat'],
  ]) {
    const refused = await getQuar([folder, '--from', repo, '--page', page]);
    assert.equal(refused.code, 1, page);
    assert.ok(refused.stderr.includes(`${page}.html needs `) && refused.stderr.includes(needs) && refused.stderr.includes(`which get-quar.mjs does not fetch. `) && refused.stderr.includes(`("${download}")`), refused.stderr);
  }
  const missing = await getQuar([folder, '--from', repo, '--page', 'no-such-page']);
  assert.equal(missing.code, 1);
  assert.match(missing.stderr, /there is no tutorial page no-such-page in the repository at the checkout/);
  assert.deepEqual(filesIn(folder), []);
  const named = await getQuar([folder, '--from', repo, '--page', '../walls']);
  assert.equal(named.code, 2);
  assert.match(named.stderr, /--page takes the name of a tutorial page, such as qr-code, not \.\.\/walls/);
  fs.rmSync(folder, { recursive: true, force: true });
});

test('from GitHub, a tutorial\'s page comes from the same commit as the files', async (t) => {
  const commit = 'c'.repeat(40);
  const github = await standInGitHub(t, commit);
  const folder = emptyFolder();
  const run = await getQuar([folder, '--page', 'walls', '--page', 'model'], { QUAR_GITHUB: github.base });
  assert.equal(run.code, 0, run.stderr);
  for (const file of ['site/tutorials/pages/walls.html', 'site/tutorials/pages/model.html', 'docs/assets/demo-target.jpg', ...MODEL.map(([from]) => from), 'docs/assets/quar-sdk.js']) {
    assert.ok(github.asked.includes(`/FunwayHQ/quar_engine/${commit}/${file}`), `${file} asked for at the commit`);
  }
  for (const name of ['walls', 'model']) assert.equal(fs.readFileSync(path.join(folder, `${name}.html`), 'utf8'), withoutMarkers(name).text);
  sameAsRepository(folder, [...FILES, ...THREE, ...MODEL, ['docs/assets/demo-target.jpg', 'picture.jpg']]);
  fs.rmSync(folder, { recursive: true, force: true });
});

test('without a folder it says how it is used', async () => {
  const run = await getQuar([]);
  assert.equal(run.code, 2);
  assert.match(run.stderr, /get-quar: which folder\?/);
  assert.match(run.stderr, /Usage: node get-quar\.mjs <folder>/);
  const unknown = await getQuar(['somewhere', '--colour']);
  assert.equal(unknown.code, 2);
  assert.match(unknown.stderr, /unknown option --colour/);
});
