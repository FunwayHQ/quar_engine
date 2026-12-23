// The site's React demos (site/react/*.tsx), each built by Vite into one
// script of its own in docs/assets (quar-sticky-notes.js, quar-room-planner.js),
// with React, React Three Fiber and the React layer (sdk/src/react) in it.
// Three.js and the session stay outside it: the page's import map hands it
// the site's own copies (`three`, and `quar-engine` as quar-sdk.js), the very
// modules quar-demo.js and the rest of the page use. `npm run build:site`
// runs it; CI checks that what is committed is what the sources build.
//
// The React tutorial's project (site/tutorials/projects/<name>/) is built the
// same way from its own sources, into quar-tutorial-<name>.js, for its
// finished page on the site; there `quar-engine/load` is the site's own
// (docs/assets/quar-engine-load.js). A reader builds the same sources with
// the package's own files.
import { build } from 'vite';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const sdk = dirname(fileURLToPath(import.meta.url));
const site = join(sdk, '..', 'site', 'react');
const assets = join(sdk, '..', 'docs', 'assets');

export const DEMOS = ['sticky-notes', 'room-planner', 'glasswell'];
export const PROJECTS = ['sticky-notes', 'table-game'];
const only = process.env.QUAR_DEMOS?.split(',');

const builds = [
  ...DEMOS.map((name) => ({ name, out: `quar-${name}`, root: site, entry: join(site, `${name}.tsx`), from: `site/react/${name}.tsx` })),
  ...PROJECTS.map((name) => {
    const root = join(sdk, '..', 'site', 'tutorials', 'projects', name);
    return { name: `tutorial-${name}`, out: `quar-tutorial-${name}`, root, entry: join(root, 'src', 'main.tsx'), from: `site/tutorials/projects/${name}/src` };
  }),
];

/** The packages that went into the scripts, by where they lie: their licences ask to travel with copies. */
const used = new Map();
const noteLicences = {
  name: 'note-licences',
  generateBundle(_options, bundle) {
    for (const chunk of Object.values(bundle)) {
      for (const id of Object.keys(chunk.modules ?? {})) {
        const found = id.match(/^.*\/node_modules\/(?:@[^/]+\/)?[^/]+(?=\/)/);
        if (found) used.set(found[0].split('/node_modules/').pop(), found[0].replace(/^\0/, ''));
      }
    }
  },
};

for (const { out, root, entry, from } of builds.filter((b) => !only || only.includes(b.name))) {
  await build({
    configFile: false,
    root,
    logLevel: 'warn',
    mode: 'production',
    plugins: [noteLicences],
    resolve: {
      alias: [
        { find: /^quar-engine\/react$/, replacement: join(sdk, 'src', 'react', 'index.ts') },
        // The sources are outside sdk/, where these are installed.
        { find: /^(react|react-dom|@react-three\/fiber)(\/.*)?$/, replacement: `${join(sdk, 'node_modules')}/$1$2` },
      ],
    },
    build: {
      outDir: assets,
      emptyOutDir: false,
      copyPublicDir: false,
      modulePreload: false,
      reportCompressedSize: false,
      chunkSizeWarningLimit: 1500,
      rolldownOptions: {
        input: { [out]: entry },
        external: ['three', /^three\/addons\//, 'quar-engine', 'quar-engine/load'],
        // The page imports what the entry exports: kept.
        preserveEntrySignatures: 'strict',
        output: {
          format: 'es',
          entryFileNames: '[name].js',
          postBanner: `// Built from ${from} by \`npm run build:site\` (in sdk/). Do not edit by hand.\n// With React, React Three Fiber and what they use (MIT): vendor/LICENSE-react.txt.`,
        },
      },
    },
  });
  console.log(`docs/assets/${out}.js`);
}

if (!only) {
  const licences = [...used].sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, folder]) => {
    const { version, license, author, repository } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
    const file = readdirSync(folder).find((one) => /^licen[cs]e(\.|$)/i.test(one));
    // (React Three Fiber's package brings none: what it says of itself, then.)
    const words = file
      ? readFileSync(join(folder, file), 'utf8').replace(/\r\n/g, '\n').trim()
      : `The package holds no licence file. It says of itself: ${license} licence, by ${author?.name ?? author},\n${(repository?.url ?? repository).replace(/^git\+/, '')}. The MIT licence's text is under the others here.`;
    if (!file && license !== 'MIT') throw new Error(`${name} has no licence file to pass on`);
    return `${name} ${version}\n${'-'.repeat(name.length + version.length + 1)}\n\n${words}\n`;
  });
  writeFileSync(join(assets, 'vendor', 'LICENSE-react.txt'), [
    'What the scripts of the pages written with React hold besides QUAR:',
    'quar-sticky-notes.js, quar-room-planner.js, quar-glasswell.js,',
    'quar-tutorial-sticky-notes.js and quar-tutorial-table-game.js.',
    'Written by sdk/build-react-demos.mjs.',
    '',
    ...licences,
  ].join('\n'));
  console.log(`docs/assets/vendor/LICENSE-react.txt: ${used.size} packages`);
}
