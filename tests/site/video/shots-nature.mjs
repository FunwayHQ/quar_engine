/**
 * The TestoRace trucks at their real size out in the open, for their video:
 * each stands in a photograph of a landscape (`nature.js`), the camera going
 * round one way and the truck turning the other, so that the land slides over
 * its paint. Not filmed by a phone, and said so in the cut's corner.
 *
 *   node tests/site/video/shots-nature.mjs [shot ...] [--stills] [--now]
 *
 * The photographs are from Poly Haven (CC0; https://polyhaven.com/a/<name>):
 * goegap (Greg Zaal), alps_field and spiaggia_di_mondello (Andreas Mischok),
 * snowy_park_01 (Oleksiy Yakovlyev), sunset_in_the_chalk_quarry (Sergej
 * Majboroda). They are not in the repository: put each one's tonemapped JPG
 * at 8192 by 4096 in $QUAR_VIDEO_OUT/nature/<name>.jpg.
 */
import fs from 'node:fs';
import path from 'node:path';
import { HERE, OUT, SHOTS, SITE, FPS, checkDisk, encoder, launch, waitForQuiet } from './lib.mjs';

const [WIDE, HIGH] = [1080, 1920];

/**
 * `turn` the photograph (degrees), `sun` and the rest for `Nature`. At `t`
 * from 0 to 1 the camera stands `round` degrees round from the front, `off`
 * metres away and `high` up, looking `at` metres up; the truck is turned `yaw`.
 * `does` is called with the garage at each time in seconds.
 */
const NATURE = {
  /** Low in the desert, Quarter Ton turning towards the light. */
  'nat-quar': { truck: 'quar', photo: 'goegap', turn: 262, seconds: 2.6, round: [-16, 14], yaw: [44, 40], off: [14.6, 12.6], high: [0.9, 1.6], at: [2.0, 1.95], revs: [[0.9, 1.5]] },
  /** The alpine meadow, the mountain going by behind Big Dill. */
  'nat-dill': { truck: 'dill', photo: 'alps_field', turn: 185, seconds: 2.6, round: [16, -14], yaw: [-46, -42], off: [14.8, 13.2], high: [1.5, 1.9], at: [2.2, 2.2] },
  /** The beach, Granny Smash showing her fins, then her smile. */
  'nat-granny': { truck: 'granny', photo: 'spiaggia_di_mondello', turn: 205, seconds: 2.6, round: [-18, 12], yaw: [58, 40], off: [14.4, 13], high: [1.9, 1.4], at: [2.0, 2.0] },
  /** The snowy park, Kettle Black on the boil. */
  'nat-kettle': { truck: 'kettle', photo: 'snowy_park_01', turn: 215, seconds: 2.6, round: [18, -12], yaw: [-54, -40], off: [14.4, 12.8], high: [1.2, 1.7], at: [2.2, 2.2], engine: true, revs: [[0.5, 1.6]], light: 0.9, sun: 1.2, soft: 7, dark: 0.26 },
  /** The quarry at sunset: lights on, and everything opens. */
  'nat-open': { truck: 'quar', photo: 'sunset_in_the_chalk_quarry', turn: 0, seconds: 4.6, round: [-40, -8], yaw: [12, -46], off: [14.2, 12.4], high: [2.6, 2.1], at: [1.95, 1.9], lights: true, opens: [[0.5, 'left'], [0.85, 'right'], [1.2, 'bonnet'], [1.55, 'back']], sun: 2, lift: 22 },
};

/** In the page: the garage, and `window.shot(name)` which makes ready and `window.draw(t)` which draws. */
async function stage(browser) {
  const page = await browser.newPage({ viewport: { width: 400, height: 400 } });
  page.on('pageerror', (error) => console.log(`  page error: ${error.message}`));
  const types = { js: 'text/javascript', jpg: 'image/jpeg', html: 'text/html' };
  await page.route('**/__nature/**', (route) => {
    const name = path.basename(new URL(route.request().url()).pathname);
    const kind = name.split('.').pop();
    const body = kind === 'html'
      ? '<!doctype html><script type="importmap">{"imports":{"three":"/assets/vendor/three.module.min.js"}}</script><canvas id="view"></canvas>'
      : fs.readFileSync(kind === 'js' ? path.join(HERE, name) : path.join(OUT, 'nature', name));
    return route.fulfill({ contentType: types[kind], body });
  });
  await page.goto(`${SITE}/__nature/page.html`);
  await page.evaluate(async ([wide, high]) => {
    const THREE = await import('three');
    const { Garage } = await import('/assets/quar-testorace-garage.js');
    const { prepareRenderer } = await import('/assets/quar-room.js');
    const { Nature } = await import('/__nature/nature.js');
    // The same picture each time it is filmed: the smoke's own chances from a seed.
    let seed = 7;
    Math.random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('view'), antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(wide, high, false);
    prepareRenderer(THREE, renderer, new THREE.Scene())();
    const garage = await Garage.make(THREE, {});
    garage.root.visible = true;
    const camera = new THREE.PerspectiveCamera(46, wide / high, 0.05, 300);
    const mix = ([a, b], t) => a + (b - a) * t;
    const radians = Math.PI / 180;
    window.shot = async (one) => {
      const image = new Image();
      image.src = `/__nature/${one.photo}.jpg`;
      await image.decode();
      const scene = new THREE.Scene();
      const nature = new Nature(THREE, renderer, scene, image, one);
      scene.add(garage.root);
      garage.choose(one.truck);
      garage.reflect(nature.picture);
      garage.setLights(Boolean(one.lights));
      if (one.engine || one.revs) garage.setEngine(true);
      let was = 0;
      const draw = (t) => {
        // Even all the way: the cut comes in and goes out in the middle of the move.
        const s = t / one.seconds;
        const around = mix(one.round, s) * radians, off = mix(one.off, s);
        camera.position.set(Math.sin(around) * off, mix(one.high, s), Math.cos(around) * off);
        camera.lookAt(0, mix(one.at, s), 0);
        garage.root.rotation.y = mix(one.yaw, s) * radians;
        garage.root.updateMatrixWorld(true);
        nature.shine(garage);
        for (const [at, id] of one.opens ?? []) if (t >= at) garage.openings[id].wanted = 1;
        garage.rev((one.revs ?? []).some(([from, to]) => t >= from && t < to));
        garage.update(Math.max(0, t - was), camera, high);
        was = t;
        renderer.shadowMap.needsUpdate = true;
        renderer.render(scene, camera);
      };
      // The engine running and the steam risen before the first picture.
      for (let k = 0; k < 60; k += 1) garage.update(1 / 30, camera, high);
      draw(0);
      window.draw = (t) => { draw(t); return document.getElementById('view').toDataURL('image/jpeg', 0.96).split(',')[1]; };
    };
  }, [WIDE, HIGH]);
  return page;
}

const args = process.argv.slice(2);
const stills = args.includes('--stills');
const names = args.filter((arg) => !arg.startsWith('--'));
if (!args.includes('--now')) await waitForQuiet('filming the landscapes');
const browser = await launch();
try {
  const page = await stage(browser);
  for (const name of names.length ? names : Object.keys(NATURE)) {
    const one = NATURE[name];
    if (!one) throw new Error(`no shot called ${name}`);
    await page.evaluate((one) => window.shot(one), one);
    const frames = Math.round(one.seconds * FPS);
    if (stills) {
      fs.mkdirSync(path.join(OUT, 'stills'), { recursive: true });
      for (const s of [0, 0.33, 0.66, 1]) {
        const t = Math.round(s * (frames - 1)) / FPS;
        fs.writeFileSync(path.join(OUT, 'stills', `${name}-${s.toFixed(2)}.jpg`), Buffer.from(await page.evaluate((t) => window.draw(t), t), 'base64'));
      }
      console.log(`  ${name}: stills`);
      continue;
    }
    checkDisk();
    const began = Date.now();
    const clip = path.join(SHOTS, `${name}.mp4`);
    const out = encoder(clip);
    for (let i = 0; i < frames; i += 1) await out.write(Buffer.from(await page.evaluate((t) => window.draw(t), i / FPS), 'base64'));
    await out.end();
    fs.writeFileSync(path.join(SHOTS, `${name}.json`), JSON.stringify({ name, clip, frames, fps: FPS, seconds: one.seconds, filmed: new Date().toISOString(), photograph: one.photo }, null, 2));
    console.log(`  ${name}: ${frames} frames, ${(fs.statSync(clip).size / 1e6).toFixed(1)} MB in ${((Date.now() - began) / 1000).toFixed(0)} s`);
  }
} finally {
  await browser.close();
}
