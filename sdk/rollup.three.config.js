// Three.js for the site, as one minified file:
// docs/assets/vendor/three.module.min.js, with its licence beside it.
//
// Three.js no longer publishes minified builds, and its module build imports
// its core from a second file. One file keeps the site's import maps, its
// version tags and the skill's get-quar.mjs as they were, and is about 2.5
// times smaller to download than the two published files (gzipped: 419 KB
// for r187 as published). The version is the one in package.json
// (devDependencies); `npm run vendor:three` builds the file again.
import terser from '@rollup/plugin-terser';
import { copyFileSync } from 'node:fs';

export default {
  input: 'node_modules/three/build/three.module.js',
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
};
