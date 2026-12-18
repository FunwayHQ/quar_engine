import { defineConfig } from 'vite';

// [config]
export default defineConfig({
  // QUAR finds its engine's WebAssembly and its worker beside its
  // own files: Vite must serve the package as it is, not bundle it
  // beforehand with the other dependencies.
  optimizeDeps: { exclude: ['quar-engine'] },
  // The tracker's worker is a module, as the page is.
  worker: { format: 'es' },
  // Paths relative to the page: dist/ works in any folder of a site.
  base: './',
  // Three.js alone is about 700 KB: one script is fine at this size.
  build: { chunkSizeWarningLimit: 1600 },
});
// [/config]
