import { defineConfig } from '@playwright/test';

// QUAR_SITE_PORT lets a second copy of the repository (a git worktree) run
// these tests at the same time: the server below is reused when one is
// already up on the port, and it would serve the other copy's pages.
const PORT = Number(process.env.QUAR_SITE_PORT) || 8799;

// The pages are tested as they are published: the docs/ folder behind a plain
// web server, in a phone-sized Chromium whose camera is Chromium's built-in
// fake (a moving test pattern) unless a test supplies its own picture.
export default defineConfig({
  testDir: '.',
  timeout: process.env.CI ? 180_000 : 90_000,
  workers: 2,
  // How long a check may take to come true. GitHub's machines have no
  // graphics chip and draw these pages at a frame or two a second: an
  // animation of a second can take ten there.
  expect: { timeout: process.env.CI ? 25_000 : 5_000 },
  // On CI, failures are also written as annotations of the run, which can
  // be read without signing in (the run's logs cannot).
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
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
    command: `node serve.mjs ../../docs ${PORT}`,
    url: `http://127.0.0.1:${PORT}/index.html`,
    reuseExistingServer: true,
  },
});
