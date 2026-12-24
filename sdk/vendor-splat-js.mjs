// Splat.js (github.com/arrival-space/splat.js, MIT, Stratum1 GmbH), which trains
// a Gaussian splat in the browser on WebGPU, for Roundkeep, hosted with the site:
//
//   docs/assets/vendor/splat-js/<commit>/splat.module.min.js  what Roundkeep uses
//     of it (`createSession`, `parseCameras`) as one ES module with no imports;
//   featworker.js, pairworker.js  its two workers, beside it, where the module
//     looks for them;
//   LICENSE.txt  its licence, and what was changed.
//
// It is on no package registry, so it is built from a checkout of the commit
// named here, refused if it is another one or has changes of its own:
//
//   git clone https://github.com/arrival-space/splat.js <folder>
//   git -C <folder> checkout b2959ff4db68b783b14b0762c1fab5ad26ac58c9
//   npm run vendor:splat-js -- <folder>
//
// Three lines are changed on the way (`CHANGES`), each of which must be found
// exactly once. A module that names an address of any server is refused. Named
// by its commit and never changed in place, as Spark is by its version.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rollup } from 'rollup';
import terser from '@rollup/plugin-terser';

const COMMIT = 'b2959ff4db68b783b14b0762c1fab5ad26ac58c9';
/** The licence as it was read on 2026-12-24. */
const LICENCE = '18624e1299d279fd21e41745d3e7c7a61bbb1fe55940ce384fb9dbd60f1d4964';

const CHANGES = [
  {
    file: 'gs/trainer.js',
    why: 'Splats that `keepOut` names neither split nor are dropped: the room round a thing, while the thing itself is sharpened.',
    from: /( {6}if \(prot && i >= prot\.from && i < prot\.to\) continue;\n)/g,
    to: '$1      if (this.keepOut?.(params[b], params[b + 1], params[b + 2])) continue;\n',
  },
  {
    file: 'sfm/gpumatch.js',
    why: 'About twenty pairs of pictures go to the graphics chip at a time instead of all of them: an iPhone took the chip away from a command that long.',
    from: /const CHUNK_WORDS = 24_000_000;/g,
    to: 'const CHUNK_WORDS = 120_000;',
  },
  {
    file: 'sfm/sfm.js',
    why: 'Which pictures are held against each other can be said (`opts.pairs`): where the camera was is known already.',
    from: /const pairs = buildPairs\(n, /g,
    to: 'const pairs = opts.pairs ?? buildPairs(n, ',
  },
];

const here = dirname(fileURLToPath(import.meta.url));
const checkout = process.argv[2];
if (!checkout) throw new Error('say where the checkout of Splat.js is: npm run vendor:splat-js -- <folder>');
const git = (...words) => execFileSync('git', ['-C', checkout, ...words], { encoding: 'utf8' }).trim();
if (git('rev-parse', 'HEAD') !== COMMIT) throw new Error(`the checkout is not at ${COMMIT}`);
if (git('status', '--porcelain', '--', 'src', 'LICENSE')) throw new Error('the checkout has changes of its own');
const licence = readFileSync(join(checkout, 'LICENSE'), 'utf8');
if (createHash('sha256').update(licence).digest('hex') !== LICENCE) throw new Error("Splat.js's LICENSE is not the one read on 2026-12-24");

const src = join(checkout, 'src');
const made = new Map();

/** The changes above, put into the files as they are read. */
const changed = {
  name: 'changes',
  transform(code, id) {
    let out = code;
    for (const change of CHANGES) {
      if (id !== join(src, ...change.file.split('/'))) continue;
      const found = out.match(change.from)?.length ?? 0;
      if (found !== 1) throw new Error(`${change.file}: what is to be changed was found ${found} times`);
      out = out.replace(change.from, change.to);
      made.set(change, true);
    }
    return { code: out, map: null };
  },
};

/** The part of it that the site uses, by its two names. */
const entry = {
  name: 'entry',
  resolveId: (id) => (id === 'entry' ? id : null),
  load: (id) => (id === 'entry'
    ? `export { createSession } from ${JSON.stringify(join(src, 'session.js'))};\nexport { parseCameras } from ${JSON.stringify(join(src, 'io', 'cameras.js'))};\n`
    : null),
};

async function build(input) {
  const bundle = await rollup({
    input,
    plugins: [entry, changed, terser({ format: { comments: false } })],
    onwarn(warning) { throw new Error(warning.message); },
  });
  const { output } = await bundle.generate({ format: 'es', inlineDynamicImports: true });
  await bundle.close();
  if (output.length !== 1 || output[0].imports.length) throw new Error(`${input}: not one module with no imports`);
  const { code } = output[0];
  const addresses = code.match(/https?:\/\/[^\s"'`)]*/g);
  if (addresses) throw new Error(`${input} names addresses of other servers: ${[...new Set(addresses)].join(', ')}`);
  return code;
}

const folder = join(here, '..', 'docs', 'assets', 'vendor', 'splat-js', COMMIT.slice(0, 7));
mkdirSync(folder, { recursive: true });
for (const [input, name] of [['entry', 'splat.module.min.js'], [join(src, 'sfm', 'featworker.js'), 'featworker.js'], [join(src, 'sfm', 'pairworker.js'), 'pairworker.js']]) {
  const code = await build(input);
  writeFileSync(join(folder, name), code);
  console.log(`${name}: ${Math.round(code.length / 1000)} KB`);
}
if (made.size !== CHANGES.length) throw new Error('not every change was made');
writeFileSync(join(folder, 'LICENSE.txt'), `${licence.trimEnd()}

---
Splat.js, github.com/arrival-space/splat.js, commit ${COMMIT},
bundled and minified by sdk/vendor-splat-js.mjs of QUAR Engine, with these changes:

${CHANGES.map(({ file, why }) => `- src/${file}: ${why}`).join('\n')}
`);
console.log(`Splat.js ${COMMIT.slice(0, 7)} built into docs/assets/vendor/splat-js/${COMMIT.slice(0, 7)}${sep}`);
