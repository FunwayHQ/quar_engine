/**
 * The landing page's live engine, filmed frame by frame: the real tracker,
 * in its worker, on the simulated room, the page's own drawing and readings.
 *
 * The landing page runs its loop by the screen (`tick` in quar-hero.js); here
 * the same module is served with that loop replaced by a step that Node
 * drives, one thirtieth of a second of the camera's path per frame, on
 * Playwright's faked clock (so the readings, averaged over half a second,
 * change as often as on the site). The engine's own time a frame is measured
 * as it runs, on this machine. The first round of the path (15 s) goes by
 * unfilmed, as it would before anyone looked; the shot is taken from the
 * second, where the map built on the first holds the cube.
 *
 *   node tests/site/video/shot-engine.mjs [--stills]
 */
import fs from 'node:fs';
import path from 'node:path';
import { launch, SITE, REPO, FPS, encoder, checkDisk, waitForQuiet, SHOTS, OUT } from './lib.mjs';

const WIDTH = 760; // the figure's width in CSS pixels
const DPR = 2;
const PRE_ROLL = 450; // a round of the path: 15 s at 30 frames a second
const SECONDS = 10.5;
const stills = process.argv.includes('--stills');

const LOOP = '// ------------------------------------------------------------------- loop';
const hero = fs.readFileSync(path.join(REPO, 'docs', 'assets', 'quar-hero.js'), 'utf8');
if (!hero.includes(LOOP)) throw new Error('quar-hero.js has changed: its loop is not where this script looks for it');
const driven = `${hero.slice(0, hero.indexOf(LOOP))}
// Driven frame by frame for the video (tests/site/video/shot-engine.mjs): the
// page's own drawing and readings, each frame a thirtieth of a second along
// the camera's path, the tracker never restarted after the first.
let runner = null;
window.__hero = {
  ready: startEngine().then((started) => {
    runner = started;
    setState('searching', 'Starting');
    return true;
  }),
  async frame(k) {
    const phase = ((TWO_PI * ((k * 1000) / 30)) / SIM.period) % TWO_PI;
    const result = await runner.step(phase, k === 0);
    draw(phase, result.pose || IDENTITY_POSE);
    record(performance.now(), phase, result);
    return { points: result.points, ms: result.ms, state: figure.dataset.state, label: fields.state.textContent };
  },
};
draw(0, IDENTITY_POSE);
`;

const CSS = `
  html, body { background: #130c22 !important; }
  body * { visibility: hidden !important; }
  #live, #live * { visibility: visible !important; }
  #live {
    position: fixed !important; left: 0 !important; top: 0 !important; z-index: 9999 !important;
    width: ${WIDTH}px !important; max-width: none !important; margin: 0 !important; padding: 8px 0 4px !important;
    background: #130c22 !important;
  }
  #live-toggle { visibility: hidden !important; }
  #live-caption { display: none !important; }
`;

if (!process.argv.includes('--now')) await waitForQuiet('filming the live engine');
const browser = await launch();
const context = await browser.newContext({ viewport: { width: WIDTH + 80, height: 1000 }, deviceScaleFactor: DPR });
const page = await context.newPage();
page.on('pageerror', (error) => console.log(`  page error: ${error.message}`));
page.on('console', (message) => {
  if (message.type() === 'error' || message.type() === 'warning') console.log(`  console: ${message.text()}`);
});
await page.route(/\/assets\/quar-hero\.js/, (route) => route.fulfill({ contentType: 'text/javascript', body: driven }));
await page.clock.install();
await page.goto(`${SITE}/index.html`);
await page.addStyleTag({ content: CSS });
await page.waitForFunction(() => window.__hero);
await page.evaluate(() => window.__hero.ready);
await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
await page.evaluate(() => document.fonts.ready);

const box = await page.locator('#live').boundingBox();
const clip = { x: 0, y: 0, width: WIDTH, height: Math.ceil(box.height) };
const frames = Math.round(SECONDS * FPS);
const clipFile = path.join(SHOTS, 'engine.mp4');
if (!stills) checkDisk();
const out = stills ? null : encoder(clipFile);
const states = {};
let points = Infinity;
const engineMs = [];
const began = Date.now();
for (let k = 0; k < PRE_ROLL + frames; k += 1) {
  await page.clock.runFor(Math.round(((k + 1) * 1000) / FPS) - Math.round((k * 1000) / FPS));
  const result = await page.evaluate((k) => window.__hero.frame(k), k);
  if (k < PRE_ROLL) continue;
  states[result.label] = (states[result.label] || 0) + 1;
  points = Math.min(points, result.points);
  engineMs.push(result.ms);
  const i = k - PRE_ROLL;
  if (stills) {
    if (i % 90 === 0) {
      fs.mkdirSync(path.join(OUT, 'stills'), { recursive: true });
      await page.screenshot({ path: path.join(OUT, 'stills', `engine-${(i / FPS).toFixed(2)}.jpg`), type: 'jpeg', quality: 80, clip });
    }
    continue;
  }
  await out.write(await page.screenshot({ type: 'jpeg', quality: 95, clip }));
}
if (out) await out.end();
await browser.close();
const took = (Date.now() - began) / 1000;
engineMs.sort((a, b) => a - b);
const note = {
  name: 'engine', clip: clipFile, frames, fps: FPS, seconds: SECONDS, filmed: new Date().toISOString(), took,
  page: 'index.html (its live view, quar-hero.js driven frame by frame)',
  camera: "the landing page's simulated room (quar-sim.js), the real engine in hero-worker.js",
  from: `frame ${PRE_ROLL} of the path (its second round)`,
  states, fewestPoints: points, engineMsMedian: engineMs[Math.floor(engineMs.length / 2)],
};
if (!stills) fs.writeFileSync(path.join(SHOTS, 'engine.json'), JSON.stringify(note, null, 2));
console.log(`  engine: ${frames} frames in ${took.toFixed(0)} s; ${JSON.stringify(states)}, fewest points ${points}, engine ${note.engineMsMedian.toFixed(1)} ms typically`);
