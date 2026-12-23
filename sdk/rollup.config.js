import resolve from '@rollup/plugin-node-resolve';
import commonjs from '@rollup/plugin-commonjs';
import typescript from '@rollup/plugin-typescript';
import dts from 'rollup-plugin-dts';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const packageJson = require('./package.json');

const REACT_EXTERNAL = ['react', 'react/jsx-runtime', '@react-three/fiber', 'three', 'quar-engine'];

export default [
  // Main bundle (ESM and CJS)
  {
    input: 'src/index.ts',
    output: [
      {
        file: packageJson.main,
        format: 'cjs',
        sourcemap: true,
      },
      {
        file: packageJson.module,
        format: 'esm',
        sourcemap: true,
      },
    ],
    plugins: [
      resolve(),
      commonjs(),
      typescript({
        tsconfig: './tsconfig.json',
        declaration: true,
        declarationDir: 'dist/types',
      }),
    ],
    external: ['three'],
  },
  // Type definitions bundle
  {
    input: 'dist/types/index.d.ts',
    output: [{ file: 'dist/quar-sdk.d.ts', format: 'es' }],
    plugins: [dts()],
  },
  // The React layer (`quar-engine/react`), ES modules only. It names the
  // session as readers do, by the package's name, which is the bundle
  // beside it here; React, React Three Fiber and Three.js are the page's.
  {
    input: 'src/react/index.ts',
    output: {
      file: 'dist/quar-react.js',
      format: 'es',
      sourcemap: true,
      paths: { 'quar-engine': './quar-sdk.esm.js' },
    },
    plugins: [
      typescript({
        tsconfig: './tsconfig.json',
        declaration: false,
        declarationDir: undefined,
      }),
    ],
    external: REACT_EXTERNAL,
  },
  {
    input: 'dist/types/react/index.d.ts',
    output: [{ file: 'dist/quar-react.d.ts', format: 'es', paths: { 'quar-engine': './quar-sdk.js' } }],
    plugins: [dts()],
    external: REACT_EXTERNAL,
  },
];
