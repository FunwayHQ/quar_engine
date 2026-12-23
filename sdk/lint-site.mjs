// Reads the scripts the site's pages run, as `npm run lint` reads the SDK's:
// every script written in a page (docs/, as built from site/) and every module
// of docs/assets written by hand. A name declared twice, used but never brought
// in, or brought in and never used is said here in seconds; in a browser it is
// a page whose Start button does nothing. The site's tests, its tools and what
// builds it are read with them. `npm run lint:site`; CI runs it.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const docs = join(root, 'docs');
const list = (folder, ending) => readdirSync(join(docs, folder)).filter((name) => name.endsWith(ending)).sort().map((name) => join(docs, folder, name));

const linter = (env, globals = {}) => new ESLint({
  useEslintrc: false,
  overrideConfig: {
    env: { browser: true, es2022: true, ...env },
    globals: { AFRAME: 'readonly', ...globals },
    parserOptions: { ecmaVersion: 2022, sourceType: 'module' },
    rules: {
      'no-undef': 'error',
      'no-unused-vars': ['error', { args: 'after-used', argsIgnorePattern: '^_', caughtErrors: 'none' }],
      'no-dupe-keys': 'error',
      'no-dupe-class-members': 'error',
      'no-unreachable': 'error',
      'no-const-assign': 'error',
      'no-self-assign': 'error',
    },
  },
});
// (A sound of the heart's runs on the browser's audio thread.)
const inAPage = linter({ worker: true }, { AudioWorkletProcessor: 'readonly', registerProcessor: 'readonly', currentTime: 'readonly', currentFrame: 'readonly', sampleRate: 'readonly' });
// (A test's functions run in the page too, where IWER may be installed.)
const inNode = linter({ node: true }, { IWER: 'readonly', IWER_SEM: 'readonly' });

const pieces = [];
for (const file of [join(docs, 'index.html'), ...list('.', '.html').filter((name) => !name.endsWith('index.html')), ...list('tutorials/try', '.html')]) {
  const page = readFileSync(file, 'utf8');
  for (const script of page.matchAll(/<script(?: type="module")?>([\s\S]*?)<\/script>/g)) {
    // (At its own lines and columns in the page.)
    const before = page.slice(0, script.index + script[0].indexOf('>') + 1);
    pieces.push({ file, by: inAPage, text: before.replace(/[^\n]/g, ' ') + script[1] });
  }
}
// What a build writes says so in its first lines, or is a list of files.
const built = /^\/\/ Built from |^\/\*\*?[^]*?Do not edit/;
for (const file of list('assets', '.js')) {
  const text = readFileSync(file, 'utf8');
  if (!built.test(text.slice(0, 600)) && !file.endsWith('quar-starter-files.js')) pieces.push({ file, by: inAPage, text });
}

for (const folder of ['tests/site', 'tests/site/video', 'tests/site/video/music', 'tests/site/splat', 'tests/site/painting', 'tests/site/furniture', 'tests/skill', 'tests/wasm', 'tools', 'plugins/quar/skills/ar-pages/scripts', 'sdk']) {
  for (const name of readdirSync(join(root, folder)).filter((one) => /\.m?js$/.test(one)).sort()) {
    const file = join(root, folder, name);
    pieces.push({ file, by: inNode, text: readFileSync(file, 'utf8') });
  }
}

let problems = 0;
for (const { file, by, text } of pieces) {
  const [{ messages }] = await by.lintText(text, { filePath: join(root, 'sdk', 'site-script.js') });
  for (const { line, column, message } of messages) {
    problems += 1;
    console.log(`${relative(root, file)}:${line}:${column} ${message}`);
  }
}
if (problems > 0) {
  console.log(`${problems} problem${problems === 1 ? '' : 's'} in the scripts.`);
  process.exit(1);
}
console.log(`The scripts read well: ${pieces.length} of them.`);
