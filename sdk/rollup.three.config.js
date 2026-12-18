// Three.js for the site, as minified files hosted with it, with its licence
// beside them (docs/assets/vendor/LICENSE-three.txt):
//
//   docs/assets/vendor/three.module.min.js  Three.js itself, in one file.
//   docs/assets/vendor/GLTFLoader.min.js    its glTF loader
//     (examples/jsm/loaders/GLTFLoader.js), with the two pieces of its
//     examples it imports (BufferGeometryUtils' toTrianglesDrawMode and
//     SkeletonUtils' clone), and Three.js itself left out: the loader
//     imports it as `three`, which a page's import map turns into the page's
//     own copy, so that the page and the loader share one Three.js (models
//     made by another copy fail its `instanceof` checks).
//   docs/assets/vendor/RoomEnvironment.min.js  its soft room
//     (examples/jsm/environments/RoomEnvironment.js): a room of bright
//     panels for PMREMGenerator to make an environment of, which models
//     reflect and are lit by; Three.js left out as for the loader.
//   docs/assets/vendor/Pass.min.js          examples/jsm/postprocessing/Pass.js
//     (Pass and FullScreenQuad), which Spark, the splat renderer hosted in
//     vendor/spark/ (sdk/vendor-spark.mjs), imports as
//     `three/addons/postprocessing/Pass.js`; Three.js left out as for the
//     loader.
//
// Three.js no longer publishes minified builds, and its module build imports
// its core from a second file. One file keeps the site's import maps, its
// version tags and the skill's get-quar.mjs as they were, and is about 2.5
// times smaller to download than the two published files (gzipped: 419 KB
// for r187 as published). The version is the one in package.json
// (devDependencies); `npm run vendor:three` builds both files again.
import terser from '@rollup/plugin-terser';
import { copyFileSync, readFileSync } from 'node:fs';

const THREE = 'node_modules/three/build/three.module.js';
// Three.js's own licence comment, at the top of its build: the loader's
// sources have none, and keep it in the file hosted.
const LICENCE = readFileSync(THREE, 'utf8').match(/^\/\*\*\n \* @license\n[\s\S]*?\*\//)[0];

export default [
  {
    input: THREE,
    output: { file: '../docs/assets/vendor/three.module.min.js', format: 'es' },
    plugins: [
      terser({ format: { comments: /@license/ } }),
      {
        name: 'licence',
        writeBundle() {
          copyFileSync('node_modules/three/LICENSE', '../docs/assets/vendor/LICENSE-three.txt');
        },
      },
    ],
  },
  {
    input: 'node_modules/three/examples/jsm/loaders/GLTFLoader.js',
    external: ['three'],
    output: { file: '../docs/assets/vendor/GLTFLoader.min.js', format: 'es', banner: LICENCE },
    plugins: [terser({ format: { comments: /@license/ } })],
  },
  {
    input: 'node_modules/three/examples/jsm/environments/RoomEnvironment.js',
    external: ['three'],
    output: { file: '../docs/assets/vendor/RoomEnvironment.min.js', format: 'es', banner: LICENCE },
    plugins: [terser({ format: { comments: /@license/ } })],
  },
  {
    input: 'node_modules/three/examples/jsm/postprocessing/Pass.js',
    external: ['three'],
    output: { file: '../docs/assets/vendor/Pass.min.js', format: 'es', banner: LICENCE },
    plugins: [terser({ format: { comments: /@license/ } })],
  },
];
