// World Labs' Spark, the renderer of Gaussian splats, for the site's splat
// demo and tutorial, hosted with it:
//
//   docs/assets/vendor/spark/<version>/spark.module.min.js  its module, from
//     the @sparkjsdev/spark of package.json's devDependencies, without the
//     line at its end naming its source map, which is not hosted;
//   docs/assets/vendor/spark/<version>/LICENSE.txt  its licence (MIT, World
//     Labs Technologies), from the same package.
//
// What is copied is checked against the SHA-256 written here, so that a newer
// version cannot slip in unnoticed, and a module that names an address of
// any server (http:// or https://) is refused: Spark makes its workers from
// blob: addresses and carries its WebAssembly inside the module, so nothing
// of it comes from anywhere but the page's own server.
//
// The module imports `three` and `three/addons/postprocessing/Pass.js` (its
// FullScreenQuad), which a page's import map turns into the site's own
// Three.js and docs/assets/vendor/Pass.min.js (built from the same release
// of Three.js by `npm run vendor:three`, rollup.three.config.js): one
// Three.js for the page and the renderer.
//
// Named by its version and never changed in place, so a page names it
// without the site's version tag, as it names MediaPipe: a new version is a
// new folder (the module is 2.9 MB, about 1 MB gzipped, and a tag that
// changed with every publication of the site would have it fetched again
// each time).
//
// `npm run vendor:spark` copies it again.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = join(here, 'node_modules', '@sparkjsdev', 'spark');
const { version } = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8'));

/** Each version that may be hosted: its module and licence as the package has them, read on 2026-12-18. */
const RELEASES = {
  '2.4.0': {
    module: 'a2f01f68dbcd5e060d55348f803e509fc789b97904e01b98763fcf0314351aaf',
    licence: '51829693e5dccd9ca1daa093991faac3aaa93238eb8fd5f5cb4130af85791d64',
  },
};

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

function main() {
  const release = RELEASES[version];
  if (!release) {
    throw new Error(`@sparkjsdev/spark ${version} is not one this script knows: read its module, then add its hashes to RELEASES`);
  }
  const module = readFileSync(join(pkg, 'dist', 'spark.module.min.js'));
  const licence = readFileSync(join(pkg, 'LICENSE'));
  if (sha256(module) !== release.module) throw new Error(`spark.module.min.js of ${version} is not the one read on 2026-12-18`);
  if (sha256(licence) !== release.licence) throw new Error(`Spark's LICENSE of ${version} is not the one read on 2026-12-18`);
  const text = module.toString('utf8');
  const addresses = text.match(/https?:\/\/[^\s"'`)]*/g);
  if (addresses) throw new Error(`Spark ${version} names addresses of other servers: ${[...new Set(addresses)].join(', ')}`);
  // Its own source map, named on the module's last line, is not hosted.
  const ending = /\n\/\/# sourceMappingURL=spark\.module\.min\.js\.map\s*$/;
  if (!ending.test(text)) throw new Error('spark.module.min.js does not end by naming its source map, as 2.4.0 does');
  const folder = join(here, '..', 'docs', 'assets', 'vendor', 'spark', version);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'spark.module.min.js'), text.replace(ending, '\n'));
  writeFileSync(join(folder, 'LICENSE.txt'), licence);
  console.log(`Spark ${version} copied to docs/assets/vendor/spark/${version}/`);
}

main();
