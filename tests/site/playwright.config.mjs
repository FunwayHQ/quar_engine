import { defineConfig } from '@playwright/test';

const PORT = 8799;

// The pages are tested as they are published: the docs/ folder behind a plain
// web server, in a phone-sized Chromium whose camera is Chromium's built-in
// fake (a moving test pattern) unless a test supplies its own picture.
export default defineConfig({
  testDir: '.',
  timeout: 90_000,
  workers: 2,
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    permissions: ['camera'],
    launchOptions: {
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist',
      ],
    },
  },
  webServer: {
    command: `python3 -m http.server ${PORT} --bind 127.0.0.1 --directory ../../docs`,
    url: `http://127.0.0.1:${PORT}/index.html`,
    reuseExistingServer: true,
    stderr: 'ignore', // the server logs every request there
  },
});
