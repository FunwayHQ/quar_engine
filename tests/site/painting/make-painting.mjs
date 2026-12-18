/**
 * Paints the harbour of the demo "A picture that comes alive" as the picture
 * to show or print, docs/assets/harbour-painting.jpg: the scene of
 * docs/assets/quar-painting.js drawn from where a viewer would stand, by the
 * module's own paintingPixels, in headless Chromium on this Mac's graphics
 * chip, given a canvas's weave and the painter's mark (paint.html).
 *
 *   cd tests/site && node painting/make-painting.mjs [where-to-write.jpg] [--width 1600] [--cpu]
 *
 * Paint it again whenever the harbour changes: the picture found in the
 * camera's picture has to be the harbour drawn over it, and a site test
 * compares the two ("the painting is the harbour").
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { serveFolder } from '../serve.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const docs = path.resolve(here, '../../../docs');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const out = path.resolve(process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : path.join(docs, 'assets/harbour-painting.jpg'));
const width = Number(arg('width', 1600));
const supersample = Number(arg('supersample', 3));
const weave = arg('weave', 'on');
// The Mac's graphics chip, through ANGLE's Metal; --cpu draws with SwiftShader.
const args = process.argv.includes('--cpu')
  ? ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
  : ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu'];

const server = await serveFolder(docs, 0);
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ args });
try {
  const page = await browser.newPage();
  const problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') problems.push(message.text());
  });
  await page.route(`${origin}/paint.html*`, (route) => route.fulfill({ contentType: 'text/html', body: fs.readFileSync(path.join(here, 'paint.html')) }));
  await page.goto(`${origin}/paint.html?width=${width}&supersample=${supersample}&weave=${weave}`);
  const painted = await page.evaluate(() => window.painted);
  if (problems.length) throw new Error(problems.join('\n'));
  fs.writeFileSync(out, Buffer.from(painted.url.split(',')[1], 'base64'));
  console.log(`${out}: ${painted.width} x ${painted.height}, drawn in ${Math.round(painted.ms)} ms`);
} finally {
  await browser.close();
  server.close();
}
