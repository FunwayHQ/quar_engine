// The session as the site's demos load it: docs/assets/quar-sdk.js, one ES
// module with nothing outside it (the page hands it Three.js and the
// engine). `npm run build:site`, which `make site` and `make pages` run;
// CI checks that the copy in docs/ is what the sources build.
import resolve from '@rollup/plugin-node-resolve';
import typescript from '@rollup/plugin-typescript';
import dts from 'rollup-plugin-dts';

export default [{
  input: 'src/session/index.ts',
  output: {
    file: '../docs/assets/quar-sdk.js',
    format: 'es',
    banner: '// Built from sdk/src/session by `npm run build:site` (in sdk/). Do not edit by hand.',
  },
  plugins: [
    resolve(),
    typescript({
      tsconfig: './tsconfig.json',
      compilerOptions: { declaration: false, declarationDir: undefined, sourceMap: false, outDir: '../docs/assets' },
    }),
  ],
  // Three.js is only ever named for its types.
  external: ['three'],
}, {
  // Its declarations beside it (docs/assets/quar-sdk.d.ts), for an editor
  // and for anyone reading what the bundle offers, exactly.
  input: 'src/session/index.ts',
  output: {
    file: '../docs/assets/quar-sdk.d.ts',
    format: 'es',
    banner: '// The declarations of quar-sdk.js, built from sdk/src/session by `npm run build:site` (in sdk/). Do not edit by hand.',
  },
  plugins: [dts({ tsconfig: './tsconfig.json' })],
  external: ['three'],
}, {
  // The face module (docs/assets/quar-face.js), an optional module of its
  // own: it shares the session's camera, photo and A-Frame code, a copy of
  // it, so that it needs nothing else loaded. MediaPipe is not in it: the
  // page names where MediaPipe and the model are hosted.
  input: 'src/modules/face/index.ts',
  output: {
    file: '../docs/assets/quar-face.js',
    format: 'es',
    banner: '// Built from sdk/src/modules/face by `npm run build:site` (in sdk/). Do not edit by hand.',
  },
  plugins: [
    resolve(),
    typescript({
      tsconfig: './tsconfig.json',
      compilerOptions: { declaration: false, declarationDir: undefined, sourceMap: false, outDir: '../docs/assets' },
    }),
  ],
  external: ['three'],
}, {
  input: 'src/modules/face/index.ts',
  output: {
    file: '../docs/assets/quar-face.d.ts',
    format: 'es',
    banner: '// The declarations of quar-face.js, built from sdk/src/modules/face by `npm run build:site` (in sdk/). Do not edit by hand.',
  },
  plugins: [dts({ tsconfig: './tsconfig.json' })],
  external: ['three'],
}, {
  // The hands module (docs/assets/quar-hands.js), another optional module:
  // it rides on a session the page has made (the AR session's back camera or
  // the face session's front camera), and carries only what it needs of the
  // session's code. MediaPipe is not in it either.
  input: 'src/modules/hands/index.ts',
  output: {
    file: '../docs/assets/quar-hands.js',
    format: 'es',
    banner: '// Built from sdk/src/modules/hands by `npm run build:site` (in sdk/). Do not edit by hand.',
  },
  plugins: [
    resolve(),
    typescript({
      tsconfig: './tsconfig.json',
      compilerOptions: { declaration: false, declarationDir: undefined, sourceMap: false, outDir: '../docs/assets' },
    }),
  ],
  external: ['three'],
}, {
  input: 'src/modules/hands/index.ts',
  output: {
    file: '../docs/assets/quar-hands.d.ts',
    format: 'es',
    banner: '// The declarations of quar-hands.js, built from sdk/src/modules/hands by `npm run build:site` (in sdk/). Do not edit by hand.',
  },
  plugins: [dts({ tsconfig: './tsconfig.json' })],
  external: ['three'],
}, {
  // The sky module (docs/assets/quar-sky.js), the third optional module: it
  // rides on the AR session, and is handed the page's Three.js where it
  // draws. MediaPipe and the model are not in it.
  input: 'src/modules/sky/index.ts',
  output: {
    file: '../docs/assets/quar-sky.js',
    format: 'es',
    banner: '// Built from sdk/src/modules/sky by `npm run build:site` (in sdk/). Do not edit by hand.',
  },
  plugins: [
    resolve(),
    typescript({
      tsconfig: './tsconfig.json',
      compilerOptions: { declaration: false, declarationDir: undefined, sourceMap: false, outDir: '../docs/assets' },
    }),
  ],
  external: ['three'],
}, {
  input: 'src/modules/sky/index.ts',
  output: {
    file: '../docs/assets/quar-sky.d.ts',
    format: 'es',
    banner: '// The declarations of quar-sky.js, built from sdk/src/modules/sky by `npm run build:site` (in sdk/). Do not edit by hand.',
  },
  plugins: [dts({ tsconfig: './tsconfig.json' })],
  external: ['three'],
}, {
  // The location module (docs/assets/quar-geo.js), the fourth optional
  // module: places on a map in the AR session's world, from the phone's GPS
  // and compass. No three, no model.
  input: 'src/modules/geo/index.ts',
  output: {
    file: '../docs/assets/quar-geo.js',
    format: 'es',
    banner: '// Built from sdk/src/modules/geo by `npm run build:site` (in sdk/). Do not edit by hand.',
  },
  plugins: [
    resolve(),
    typescript({
      tsconfig: './tsconfig.json',
      compilerOptions: { declaration: false, declarationDir: undefined, sourceMap: false, outDir: '../docs/assets' },
    }),
  ],
}, {
  input: 'src/modules/geo/index.ts',
  output: {
    file: '../docs/assets/quar-geo.d.ts',
    format: 'es',
    banner: '// The declarations of quar-geo.js, built from sdk/src/modules/geo by `npm run build:site` (in sdk/). Do not edit by hand.',
  },
  plugins: [dts({ tsconfig: './tsconfig.json' })],
}];
