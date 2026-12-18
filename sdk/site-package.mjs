// The npm package's own files, as the site carries them for the React
// tutorial's zip (docs/assets/quar-engine/): the zip holds the package as a
// folder, installed from there (`"quar-engine": "file:./quar-engine"`) until
// it is on npm. Run by `npm run build:site` after `rollup -c` has built
// dist/; CI checks that what is committed is what the sources build.
//
// ES modules only: the CommonJS build (dist/quar-sdk.cjs) is left out, and
// so is the package.json's `main` and `require` that name it. The engine's
// files are the site's own (docs/pkg), which the zip puts in engine/; the
// licence is the repository's. The README is README.txt here, since GitHub
// Pages would make a page of a README.md.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const sdk = dirname(fileURLToPath(import.meta.url));
const out = join(sdk, '..', 'docs', 'assets', 'quar-engine');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const read = (path) => readFileSync(join(sdk, path), 'utf8');
// Without the line that names a source map: the maps are not carried.
const withoutMap = (text) => text.replace(/\n\/\/# sourceMappingURL=\S+\s*$/, '\n');

const pkg = JSON.parse(read('package.json'));
const exports = structuredClone(pkg.exports);
delete exports['.'].require;
const carried = {
  name: pkg.name,
  version: pkg.version,
  description: pkg.description,
  type: pkg.type,
  module: pkg.module,
  types: pkg.types,
  exports,
  sideEffects: pkg.sideEffects,
  keywords: pkg.keywords,
  author: pkg.author,
  license: pkg.license,
  repository: pkg.repository,
  homepage: pkg.homepage,
  bugs: pkg.bugs,
  peerDependencies: pkg.peerDependencies,
  peerDependenciesMeta: pkg.peerDependenciesMeta,
  engines: pkg.engines,
};
writeFileSync(join(out, 'package.json'), `${JSON.stringify(carried, null, 2)}\n`);
writeFileSync(join(out, 'README.txt'), read('README.md'));
for (const name of ['load.js', 'load.d.ts', 'worker.js']) writeFileSync(join(out, name), read(name));
for (const name of ['quar-sdk.esm.js', 'quar-sdk.d.ts', 'quar-react.js', 'quar-react.d.ts']) {
  writeFileSync(join(out, name), withoutMap(read(join('dist', name))));
}
console.log('docs/assets/quar-engine/');
