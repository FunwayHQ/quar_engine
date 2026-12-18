/**
 * Draws the room planner's catalogue pictures, docs/assets/room-planner-pieces.png:
 * every piece in a square of its own, in the catalogue's order, drawn by the
 * planner's own code (icons.html) in headless Chromium on this Mac's
 * graphics chip, with nothing behind it.
 *
 *   cd tests/site && node furniture/make-icons.mjs [where-to-write.png] [--cell 128] [--cpu]
 *
 * Draw them again whenever a piece or the catalogue's order changes (the
 * page shows the strip by each piece's place in the catalogue).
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
const out = path.resolve(process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : path.join(docs, 'assets/room-planner-pieces.png'));
const cell = Number(arg('cell', 128));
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
    if (message.type() === 'error') problems.push(message.text());
  });
  await page.route(`${origin}/icons.html*`, (route) => route.fulfill({ contentType: 'text/html', body: fs.readFileSync(path.join(here, 'icons.html')) }));
  await page.goto(`${origin}/icons.html?cell=${cell}`);
  await page.waitForFunction(() => window.drawn, null, { timeout: 180000 });
  const drawn = await page.evaluate(() => window.drawn);
  if (problems.length) throw new Error(problems.join('\n'));
  fs.writeFileSync(out, Buffer.from(drawn.url.split(',')[1], 'base64'));
  console.log(`${out}: ${drawn.names.join(', ')}, ${cell} px each`);
} finally {
  await browser.close();
  server.close();
}
