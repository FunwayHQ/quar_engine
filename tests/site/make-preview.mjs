// Makes docs/assets/quar-preview.jpg, the picture shown with a link to the
// site where the link is shared (Open Graph, `og:image`, 1200 x 630): the toy
// rocket standing on the table of the made-up room the desktop preview draws,
// with the logo and a line about QUAR beside it. Never a phone's camera
// picture.
//
//   cd tests/site && node make-preview.mjs [where-to-write.jpg]
//
// Run it again when the rocket, the made-up room or the logo changes. The
// words are those of PREVIEW_ALT in scripts/site_found.py: change both.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { serveFolder } from './serve.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const docs = path.resolve(here, '../../docs');
const out = path.resolve(process.argv[2] || path.join(docs, 'assets/quar-preview.jpg'));

const server = await serveFolder(docs, 0);
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  const problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/rocket-demo.html?tracking=preview`);
  await page.locator('#start-btn:not([disabled])').click({ timeout: 30_000 });
  await page.locator('#start').waitFor({ state: 'hidden', timeout: 30_000 });

  // Look down at the table, 1.6 m ahead and 75 cm below the eye, and put the pad on it.
  await drag(page, 0, -380);
  await page.locator('#place-btn:not([disabled])').click({ timeout: 10_000 });
  await page.locator('#rocket', { hasText: 'Ready' }).waitFor({ timeout: 10_000 });
  // Then look up a little, and to the left, so that the rocket stands right of
  // the middle with the window and the wall behind it.
  await drag(page, 330, 150);

  // The page's own controls go; the words go over the left of the picture.
  await page.addStyleTag({
    content: `
      .readout, .details, .hint, .actions, .capture-rail, .viewfinder, .start { display: none !important; }
      .preview-words {
        position: fixed; inset: 0 auto 0 0; width: 560px; z-index: 50;
        display: flex; flex-direction: column; justify-content: center; gap: 26px;
        padding: 0 56px 0 64px; box-sizing: border-box;
        background: linear-gradient(90deg, #130c22 0%, #130c22 68%, rgba(19, 12, 34, 0.82) 84%, rgba(19, 12, 34, 0) 100%);
        color: #f4f0ff; font-family: var(--font);
      }
      .preview-words img { width: 270px; height: auto; }
      .preview-words h1 { margin: 0; font-size: 46px; line-height: 1.08; font-weight: 700; letter-spacing: -0.01em; }
      .preview-words p { margin: 0; font-size: 23px; line-height: 1.4; color: #cfc5e8; max-width: 420px; }
    `,
  });
  await page.evaluate(() => {
    const words = document.createElement('div');
    words.className = 'preview-words';
    words.innerHTML =
      '<img src="assets/quar-logo.svg" alt="">' +
      "<h1>Markerless AR in the phone's browser</h1>" +
      '<p>No app to install. About 300 KB of WebAssembly, open source.</p>';
    document.body.append(words);
  });
  await page.waitForFunction(() => [...document.images].every((image) => image.complete));
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(600);
  await page.screenshot({ path: out, type: 'jpeg', quality: 88 });
  if (problems.length) throw new Error(`The page reported: ${problems.join('; ')}`);
  console.log(`Wrote ${path.relative(process.cwd(), out)}`);
} finally {
  await browser.close();
  server.close();
}

/** Drag the made-up room by (`dx`, `dy`) pixels, which turns the view the other way. */
async function drag(page, dx, dy) {
  const x = 700;
  const y = 340;
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 250));
  for (let i = 0; i < steps; i += 1) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx / steps, y + dy / steps, { steps: 12 });
    await page.mouse.up();
  }
}
