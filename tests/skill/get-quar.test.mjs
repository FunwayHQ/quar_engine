// The QUAR skill's get-quar.mjs (plugins/quar/skills/ar-pages/scripts):
// what it writes, from a checkout and from GitHub (a stand-in server, so
// that the test needs no network), and that the folder it fills, which is
// meant to be published, says nothing of this machine.
//
//   node --test tests/skill/get-quar.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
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
  ['docs/assets/vendor/LICENSE-three.txt', 'vendor/LICENSE-three.txt'],
];
const AFRAME = [
  ['docs/assets/vendor/aframe.min.js', 'vendor/aframe.min.js'],
  ['docs/assets/vendor/LICENSE-aframe.txt', 'vendor/LICENSE-aframe.txt'],
];

/** Run get-quar.mjs; resolves to its exit code and what it printed. */
function getQuar(args, env = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [script, ...args], { env: { ...process.env, QUAR_FROM: '', ...env } });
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
  assert.match(fs.readFileSync(path.join(repo, SESSION[0]), 'utf8'), /export \{[^}]*\bserveTracker\b/);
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

test('without a folder it says how it is used', async () => {
  const run = await getQuar([]);
  assert.equal(run.code, 2);
  assert.match(run.stderr, /get-quar: which folder\?/);
  assert.match(run.stderr, /Usage: node get-quar\.mjs <folder>/);
  const unknown = await getQuar(['somewhere', '--colour']);
  assert.equal(unknown.code, 2);
  assert.match(unknown.stderr, /unknown option --colour/);
});
