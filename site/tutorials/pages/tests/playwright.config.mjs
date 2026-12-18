import { defineConfig } from '@playwright/test';

// [config]
// The starter's pages, served from the folder above this one, opened
// in a Chromium the size of a phone. PORT=8200 to use another port.
const PORT = Number(process.env.PORT) || 8123;

export default defineConfig({
  testDir: '.',
  timeout: 60_000,
  // Each test as it goes, and a report to read after:
  // npx playwright show-report
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    permissions: ['camera'],
    launchOptions: {
      args: [
        // A camera of the browser's own: a moving test pattern.
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        // WebGL drawn by the processor, where there is no
        // graphics chip (on a server, say).
        '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist',
      ],
    },
  },
  webServer: {
    command: `node serve.mjs .. ${PORT}`,
    url: `http://127.0.0.1:${PORT}/index.html`,
    reuseExistingServer: true,
  },
});
// [/config]
