// Puts the engine and the licence in the package before it is packed
// (`npm pack` and `npm publish` run this, as `prepack`): the engine as the
// site serves it (../docs/pkg, built by `make site`), and QUAR's licence.
// Neither copy is committed.
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = join(here, '..', 'docs', 'pkg');
const engine = join(here, 'engine');
rmSync(engine, { recursive: true, force: true });
mkdirSync(engine);
for (const name of ['quar_engine.js', 'quar_engine.d.ts', 'quar_engine_bg.wasm', 'quar_engine_bg.wasm.d.ts']) {
  copyFileSync(join(pkg, name), join(engine, name));
}
copyFileSync(join(here, '..', 'LICENSE'), join(here, 'LICENSE'));
console.log('The engine and the licence are in the package.');
