// The session as the site's demos load it: docs/assets/quar-sdk.js, one ES
// module with nothing outside it (the page hands it Three.js and the
// engine); and the optional modules, each a file of its own that shares what
// it needs of the session's code, a copy of it, so that it needs nothing else
// loaded. Each is minified, with its declarations beside it (.d.ts, the
// comments kept) for an editor and for anyone reading what it offers.
// `npm run build:site`, which `make site` and `make pages` run; CI checks
// that the copies in docs/ are what the sources build.
import resolve from '@rollup/plugin-node-resolve';
import terser from '@rollup/plugin-terser';
import typescript from '@rollup/plugin-typescript';
import dts from 'rollup-plugin-dts';

const BUNDLES = [
  // The AR session.
  { name: 'quar-sdk', from: 'session' },
  // Faces. MediaPipe is not in it, nor in the next two: the page names where
  // MediaPipe and the model are hosted.
  { name: 'quar-face', from: 'modules/face' },
  // Hands: rides on a session the page has made (the AR session's back camera
  // or the face session's front camera).
  { name: 'quar-hands', from: 'modules/hands' },
  // The sky: rides on the AR session.
  { name: 'quar-sky', from: 'modules/sky' },
  // Places on a map in the AR session's world, from the phone's GPS and
  // compass. No model.
  { name: 'quar-geo', from: 'modules/geo' },
  // Shoes on a person's feet: rides on the AR session. Google's Objectron is
  // not in it: the page names where it is hosted.
  { name: 'quar-shoes', from: 'modules/shoes' },
  // What it runs beside the page: a classic worker, since Objectron comes as
  // scripts. Nothing to import, and so no declarations.
  { name: 'quar-shoes-worker', from: 'modules/shoes', file: 'worker', format: 'iife' },
];

const BY = 'by `npm run build:site` (in sdk/). Do not edit by hand.';

export default BUNDLES.flatMap(({ name, from, file = 'index', format = 'es' }) => [{
  input: `src/${from}/${file}.ts`,
  output: {
    file: `../docs/assets/${name}.js`,
    format,
    banner: `// Built from sdk/src/${from} ${BY}`,
  },
  plugins: [
    resolve(),
    typescript({
      tsconfig: './tsconfig.json',
      compilerOptions: { declaration: false, declarationDir: undefined, sourceMap: false, outDir: '../docs/assets' },
    }),
    terser({ format: { comments: /^ Built from sdk/ } }),
  ],
  // Three.js is only ever named for its types.
  external: ['three'],
}, ...(format === 'es' ? [{
  input: `src/${from}/index.ts`,
  output: {
    file: `../docs/assets/${name}.d.ts`,
    format: 'es',
    banner: `// The declarations of ${name}.js, built from sdk/src/${from} ${BY}`,
  },
  plugins: [dts({ tsconfig: './tsconfig.json' })],
  external: ['three'],
}] : [])]);
