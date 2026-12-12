/**
 * Browser tests of the published site (docs/).
 *
 *   cd tests/site && npm ci && npx playwright install chromium && npx playwright test
 */
import { test, expect } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// Focal length, in pixels of a frame 960 px on its long side, of the 70
// degree lens the demos assume unless told otherwise.
const FOCAL_960 = 480 / Math.tan((35 * Math.PI) / 180);

const DEMOS = [
  '6dof-demo.html', 'ar-demo.html', 'hit-testing.html', 'rocket-demo.html', 'basic-tracking.html',
  'qr-target-demo.html', 'qr-tracking-demo.html', 'image-target-demo.html', 'lighting-estimation.html',
  'feature-demo.html', 'advanced-demo.html', 'worker-demo.html', 'record.html',
];

/** What the QR code on the landing page says: where the site lives. */
const LANDING_QR_SAYS = 'https://funwayhq.github.io/quar_engine/';

/** Collect what must not happen on a healthy page. */
function watch(page) {
  const problems = [];
  const requests = [];
  page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console error: ${message.text()}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) problems.push(`${response.status()} ${response.url()}`);
  });
  page.on('request', (request) => requests.push(request.url()));
  return { problems, requests };
}

/** Our own scripts, styles and engine files among the requests made. */
function siteAssets(requests, baseURL) {
  return requests
    .filter((url) => url.startsWith(baseURL))
    .filter((url) => /\.(js|css|wasm)(\?|$)/.test(url));
}

/**
 * Replace the camera with a canvas showing `picture` (a path on the site),
 * drawn `width` pixels wide in a 1280x720 frame, turned by `degrees` and
 * swaying a little so that consecutive frames differ.
 */
async function cameraShowing(page, picture, { width, degrees }) {
  await page.addInitScript(({ picture, width, degrees }) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const ctx = canvas.getContext('2d');
    const image = new Image();
    image.src = picture;
    const draw = (time) => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#c9c2b6';
      ctx.fillRect(0, 0, 1280, 720);
      // A few things on the "desk", so that the picture is not alone in view.
      ctx.fillStyle = '#5b7a9d'; ctx.fillRect(60, 80, 120, 60);
      ctx.fillStyle = '#a0522d'; ctx.fillRect(1080, 520, 140, 90);
      ctx.fillStyle = '#3c6e47'; ctx.fillRect(140, 560, 90, 90);
      if (image.complete && image.naturalWidth) {
        const height = (width * image.naturalHeight) / image.naturalWidth;
        ctx.translate(640 + 12 * Math.sin(time / 700), 360 + 6 * Math.cos(time / 900));
        ctx.rotate((degrees * Math.PI) / 180);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(-width / 2 - 16, -height / 2 - 16, width + 32, height + 32);
        ctx.drawImage(image, -width / 2, -height / 2, width, height);
      }
      requestAnimationFrame(draw);
    };
    requestAnimationFrame(draw);
    const stream = canvas.captureStream(30);
    navigator.mediaDevices.getUserMedia = async () => stream;
  }, { picture, width, degrees });
}

test('landing page: the live tracker runs and holds the cube', async ({ page, baseURL }) => {
  const { problems, requests } = watch(page);
  await page.goto('/index.html');
  await expect(page.locator('#live')).toHaveAttribute('data-state', 'tracking', { timeout: 30_000 });
  await page.waitForTimeout(3000);
  const drift = parseFloat(await page.locator('#live-drift').textContent());
  expect(drift).toBeGreaterThan(0);
  expect(drift).toBeLessThan(12);

  // No sideways scrolling on a phone.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBe(0);

  // Every script, stylesheet and engine file is requested by its version tag.
  const assets = siteAssets(requests, baseURL);
  expect(assets.length).toBeGreaterThan(4);
  expect(assets.filter((url) => !url.includes('?v='))).toEqual([]);
  expect(problems).toEqual([]);
});

test('landing page: every demo is linked', async ({ page }) => {
  await page.goto('/index.html');
  const links = await page.locator('a.demo-row').evaluateAll((rows) => rows.map((row) => row.getAttribute('href')));
  expect([...links].sort()).toEqual([...DEMOS].sort());
});

for (const demo of DEMOS) {
  test(`${demo}: starts with the camera and shows readings`, async ({ page, baseURL }) => {
    const { problems, requests } = watch(page);
    await page.goto(`/${demo}`);
    await expect(page.locator('#start')).toBeVisible();
    await expect(page.locator('.start-logo')).toBeVisible();
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#readout')).toBeVisible();
    await page.waitForTimeout(2500);

    const readout = await page.locator('.readout-values').innerText();
    expect(readout.replace(/\s+/g, ' ').trim().length).toBeGreaterThan(10);
    await expect(page.locator('#start-error')).toBeHidden();

    const assets = siteAssets(requests, baseURL);
    expect(assets.filter((url) => !url.includes('?v='))).toEqual([]);
    expect(problems).toEqual([]);
  });
}

test('a page whose script is stale says so instead of doing nothing', async ({ page }) => {
  // The helper script as an older deployment had it: without most of its exports.
  await page.route('**/quar-demo.js*', (route) => route.fulfill({
    status: 200,
    contentType: 'text/javascript',
    body: 'export const $ = (id) => document.getElementById(id);',
  }));
  await page.goto('/hit-testing.html');
  await expect(page.locator('#start-error')).toBeVisible();
  await expect(page.locator('#start-error')).toContainText('did not load completely');
});

test('QR detection: finds a real code, its size and its distance', async ({ page }) => {
  // The landing page's own QR code: 29 modules plus a 2 module margin,
  // drawn 330 px wide, so the code itself is 290 px of the 1280 px frame.
  await cameraShowing(page, '/assets/qr-landing.svg', { width: 330, degrees: 12 });
  const { problems } = watch(page);
  await page.goto('/qr-target-demo.html');
  await page.click('#start-btn');
  // Not only found: read. The code is turned 12 degrees in the picture.
  await expect(page.locator('#state')).toHaveText('Read', { timeout: 30_000 });
  await expect(page.locator('#says')).toHaveText(LANDING_QR_SAYS);
  await expect(page.locator('#open')).toHaveAttribute('href', LANDING_QR_SAYS);
  await page.click('.readout-more');
  await expect(page.locator('#modules')).toHaveText('29');
  await expect(page.locator('#level')).toHaveText(/^[LMQH]$/);

  // A 5 cm code seen through the 70 degree lens the demos assume:
  // distance = size x focal / side, with the frame processed 960 px wide
  // (focal 480 / tan 35 = 685.5 px) and the code 217.5 px across.
  const expected = (0.05 * FOCAL_960) / 217.5;
  const distance = parseFloat(await page.locator('#distance').textContent());
  expect(distance).toBeGreaterThan(expected * 0.9);
  expect(distance).toBeLessThan(expected * 1.1);
  expect(problems).toEqual([]);
});

test('QR anchor: an object is placed on the code', async ({ page }) => {
  await cameraShowing(page, '/assets/qr-landing.svg', { width: 330, degrees: -20 });
  const { problems } = watch(page);
  await page.goto('/qr-tracking-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#state')).toHaveText('Found', { timeout: 30_000 });
  // The camera here does not travel, so the tracker's scale cannot be
  // found, and the page goes on asking for a step to the side.
  await expect(page.locator('#scale')).toHaveText('Not yet');
  await expect(page.locator('#hint')).toContainText('to one side');
  await page.click('.readout-more');
  await expect(page.locator('#says')).toHaveText(LANDING_QR_SAYS);
  expect(problems).toEqual([]);
});

test('a target of known size gives the tracker its scale, and keeps its place out of view', async ({ page }) => {
  // The helper behind the QR anchor demo, on a made-up session: a tracker
  // whose world has 2.5 units to the metre, a target lying on a desk, and a
  // camera that moves about while the detector reports the target with 1%
  // of noise. (An image target's pose has the same form as a QR code's.)
  await page.goto('/qr-tracking-demo.html');
  const result = await page.evaluate(async () => {
    const { TargetAnchor } = await import('./assets/quar-demo.js');
    const rotate = (q, v) => {
      const [x, y, z, w] = q;
      const t = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])];
      return [v[0] + w * t[0] + (y * t[2] - z * t[1]), v[1] + w * t[1] + (z * t[0] - x * t[2]), v[2] + w * t[2] + (x * t[1] - y * t[0])];
    };
    const multiply = (a, b) => [
      a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
      a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
      a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
      a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
    ];
    const conjugate = (q) => [-q[0], -q[1], -q[2], q[3]];
    const about = (axis, angle) => {
      const s = Math.sin(angle / 2) / Math.hypot(...axis);
      return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)];
    };
    const unitsPerMetre = 2.5;
    const target = [0.3, -0.5, -1.2]; // in the tracker's world
    const targetTurn = about([1, 0.2, 0], -1.1);
    let seed = 3;
    const noise = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648 - 0.5;
    };
    const anchor = new TargetAnchor();
    const sighting = (k) => {
      const camera = [0.25 * Math.sin(k / 15), 0.05 * Math.sin(k / 9), 0.1 * (1 - Math.cos(k / 20))];
      const turn = about([0.3, 1, 0.1], 0.15 * Math.sin(k / 12));
      const seen = rotate(conjugate(turn), target.map((v, i) => (v - camera[i]) / unitsPerMetre));
      return [camera, turn, seen.map((v) => v * (1 + 0.01 * noise())), multiply(conjugate(turn), targetTurn)];
    };
    // One sighting says nothing about scale, nor do several from one place.
    const first = anchor.see(...sighting(0));
    for (let k = 0; k < 5; k += 1) anchor.see(...sighting(0));
    const still = anchor.unitsPerMetre;
    let knownFrom = -1;
    for (let k = 1; k < 90; k += 1) {
      if (anchor.see(...sighting(k)) && knownFrom < 0) knownFrom = k;
    }
    const off = Math.hypot(...anchor.position.map((v, i) => v - target[i]));
    const turned = 2 * Math.acos(Math.min(1, Math.abs(multiply(conjugate(anchor.rotation), targetTurn)[3])));
    const units = anchor.unitsPerMetre;
    // A new tracker is a new world: everything learned about the old one goes.
    anchor.forget();
    return { first, still, knownFrom, units, off, turned, afterForgetting: [anchor.position, anchor.unitsPerMetre] };
  });
  expect(result.first).toBe(false);
  expect(result.still).toBeNull();
  // Known within the first second of moving, and right to 3%.
  expect(result.knownFrom).toBeGreaterThan(0);
  expect(result.knownFrom).toBeLessThan(30);
  expect(result.units).toBeGreaterThan(2.5 * 0.97);
  expect(result.units).toBeLessThan(2.5 * 1.03);
  // The target is where it is, to 2 cm of the tracker's units, and turned as it is.
  expect(result.off).toBeLessThan(0.02);
  expect(result.turned).toBeLessThan(0.01);
  expect(result.afterForgetting).toEqual([null, null]);
});

test('image target: finds the demo picture and not something else', async ({ page }) => {
  await cameraShowing(page, '/assets/demo-target.jpg', { width: 440, degrees: -8 });
  const { problems } = watch(page);
  await page.goto('/image-target-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#state')).toHaveText('Found', { timeout: 30_000 });
  const matches = parseInt(await page.locator('#matches').textContent(), 10);
  expect(matches).toBeGreaterThan(15);

  // A 15 cm picture seen 220 px wide in the 640 px frame (focal 457 px).
  const expected = (0.15 * FOCAL_960 * (640 / 960)) / 220;
  const distance = parseFloat(await page.locator('#distance').textContent());
  expect(distance).toBeGreaterThan(expected * 0.88);
  expect(distance).toBeLessThan(expected * 1.12);
  expect(problems).toEqual([]);
});

test('image target: a QR code is not mistaken for the picture', async ({ page }) => {
  await cameraShowing(page, '/assets/qr-landing.svg', { width: 330, degrees: 5 });
  await page.goto('/image-target-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await page.waitForTimeout(4000);
  await expect(page.locator('#state')).toHaveText('Looking');
});

test('hit testing: the floor follows gravity, not the screen', async ({ page }) => {
  // A phone tilted 45 degrees down: the level floor 1.2 m below is then
  // 1.2 / sin(45) = 1.7 m along the view.
  await page.addInitScript(() => {
    setInterval(() => {
      window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: 45, gamma: 0 }));
    }, 40);
  });
  const { problems } = watch(page);
  await page.goto('/hit-testing.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
  const aim = parseFloat(await page.locator('#aim').textContent());
  expect(aim).toBeGreaterThan(1.3);
  expect(aim).toBeLessThan(2.2);
  await page.click('.readout-more');
  await expect(page.locator('#level')).toHaveText('Motion sensor');
  await page.click('.readout-more');
  await page.click('#place-btn');
  await expect(page.locator('#placed')).toHaveText('1');
  expect(problems).toEqual([]);
});

test('level surfaces are found in the map, and only offered where their points are', async ({ page }) => {
  // The demos find the floor with the engine's plane detector from the
  // tracker's map. Here the map is made up: a floor 1.1 below the camera and
  // a table top 0.5 below it, seen by a phone tilted 30 degrees down, with a
  // wall behind them.
  await page.goto('/hit-testing.html');
  const found = await page.evaluate(async () => {
    const demo = await import('./assets/quar-demo.js');
    const engine = await demo.loadEngine();
    // "Up" in the scene's axes for a phone tilted down by 30 degrees.
    const tilt = (30 * Math.PI) / 180;
    const up = [0, Math.cos(tilt), Math.sin(tilt)];
    const side = [1, 0, 0];
    const back = [0, -Math.sin(tilt), Math.cos(tilt)]; // level, pointing at the viewer
    let seed = 7;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    // A point `across` to the right, `height` up and `depth` ahead of the camera.
    const scenePoint = (across, height, depth) => [0, 1, 2].map((c) => across * side[c] + height * up[c] - depth * back[c]);
    const inEngineAxes = (points) => new Float64Array(points.flatMap((p) => [p[0], -p[1], -p[2]]));
    const tracker = (points) => ({ get_map_points: () => inEngineAxes(points), get_scale: () => 1.5 });

    const floor = Array.from({ length: 60 }, () => scenePoint(3 * random() - 1.5, -1.1 + 0.02 * (random() - 0.5), 2 + 2 * random()));
    const table = Array.from({ length: 30 }, () => scenePoint(0.8 * random() - 1.4, -0.5 + 0.02 * (random() - 0.5), 1 + 0.6 * random()));
    const wall = Array.from({ length: 40 }, () => scenePoint(3 * random() - 1.5, -1.1 + 2.2 * random(), 4.1 + 0.02 * random()));
    const finder = new demo.LevelFinder(engine);
    const count = finder.find(tracker([...floor, ...table, ...wall]), up);
    const layers = finder.layers.map((layer) => ({ below: layer.below, count: layer.count }));

    // Lines of sight from the camera: to the middle of the floor, to the
    // table, and to a place at the table's height that is not on the table.
    const towards = (target) => {
      const length = Math.hypot(...target);
      return target.map((v) => v / length);
    };
    const landsOn = (target) => {
      const layer = finder.under([0, 0, 0], towards(target));
      return layer ? layer.below : null;
    };
    const onFloor = landsOn(scenePoint(0, -1.1, 3));
    const onTable = landsOn(scenePoint(-1, -0.5, 1.3));
    // Past the table's edge the line goes on down to the floor.
    const pastTable = landsOn(scenePoint(0.4, -0.5, 1.3));
    // Straight down at the camera's feet nothing is mapped.
    const atFeet = landsOn(scenePoint(0, -1.1, 0.1));

    // The map of a phone in a hand is never quite true: the same floor,
    // mapped a few hundredths higher at its far end than at its near end.
    // Across the whole map that is no longer one layer of points; under the
    // line of sight it is still a floor, at the height it has there.
    const slope = (depth) => -1.1 + 0.05 * (depth - 2);
    const sloping = Array.from({ length: 160 }, () => {
      const depth = 2 + 3 * random();
      return scenePoint(3 * random() - 1.5, slope(depth) + 0.02 * (random() - 0.5), depth);
    });
    finder.find(tracker(sloping), up);
    const near = finder.under([0, 0, 0], towards(scenePoint(0, slope(2.3), 2.3)));
    const far = finder.under([0, 0, 0], towards(scenePoint(0, slope(4.6), 4.6)));
    const onSlope = { near: near && near.below, far: far && far.below, nearIs: -slope(2.3), farIs: -slope(4.6) };

    // Between the full looks the finder takes in what has been mapped
    // since: a floor that was not there at the last look is found after
    // `watch`, not before.
    finder.find(tracker(wall), up);
    const beforeWatch = landsOn(scenePoint(0, -1.1, 3));
    finder.watch(tracker([...wall, ...floor]));
    const afterWatch = landsOn(scenePoint(0, -1.1, 3));

    // Where the engine says which points are well placed, those are gone
    // by; a floor that only roughly placed points show is still found.
    const sorted = (points, settled) => ({
      get_map_points: () => inEngineAxes(points),
      get_settled_map_points: () => inEngineAxes(settled),
      get_scale: () => 1.5,
    });
    const roughFloor = floor.map((p) => [0, 1, 2].map((c) => p[c] + 0.2 * up[c])); // the same floor, mapped 0.2 too high
    finder.find(sorted([...floor, ...roughFloor.slice(0, 20)], floor), up);
    const byTheWellPlaced = landsOn(scenePoint(0, -1.1, 3));
    finder.find(sorted([...table, ...floor], table), up);
    const byAllWhereNeeded = landsOn(scenePoint(0, -1.1, 3));

    // A wall alone is not a floor, nor is a line of points at one height
    // along its foot. An empty map (a new tracker) holds nothing.
    const wallOnly = finder.find(tracker(wall), up);
    const atTheWall = landsOn(scenePoint(0, -0.4, 4.1));
    const skirting = Array.from({ length: 40 }, () => scenePoint(3 * random() - 1.5, -1.1 + 0.01 * random(), 4.1 + 0.02 * random()));
    const line = finder.find(tracker([...wall, ...skirting]), up);
    const atItsFoot = landsOn(scenePoint(0, -1.1, 4.1));
    const empty = finder.find(tracker([]), up);
    finder.free();
    return {
      count, layers, onFloor, onTable, pastTable, atFeet, onSlope, beforeWatch, afterWatch,
      byTheWellPlaced, byAllWhereNeeded, wallOnly, atTheWall, line, atItsFoot, empty,
    };
  });
  expect(found.count).toBe(2);
  expect(found.layers[0].below).toBeGreaterThan(1.05);
  expect(found.layers[0].below).toBeLessThan(1.15);
  expect(found.layers[0].count).toBeGreaterThanOrEqual(50);
  expect(found.layers[1].below).toBeGreaterThan(0.45);
  expect(found.layers[1].below).toBeLessThan(0.55);
  // What a line of sight lands on goes by the points about the place itself.
  expect(Math.abs(found.onFloor - 1.1)).toBeLessThan(0.02);
  expect(Math.abs(found.onTable - 0.5)).toBeLessThan(0.02);
  expect(Math.abs(found.pastTable - 1.1)).toBeLessThan(0.02);
  expect(found.atFeet).toBeNull();
  expect(Math.abs(found.onSlope.near - found.onSlope.nearIs)).toBeLessThan(0.03);
  expect(Math.abs(found.onSlope.far - found.onSlope.farIs)).toBeLessThan(0.04);
  expect(found.onSlope.near - found.onSlope.far).toBeGreaterThan(0.06);
  expect(found.beforeWatch).toBeNull();
  expect(Math.abs(found.afterWatch - 1.1)).toBeLessThan(0.02);
  expect(Math.abs(found.byTheWellPlaced - 1.1)).toBeLessThan(0.02);
  expect(Math.abs(found.byAllWhereNeeded - 1.1)).toBeLessThan(0.02);
  expect(found.wallOnly).toBe(0);
  expect(found.atTheWall).toBeNull();
  expect(found.line).toBe(0);
  expect(found.atItsFoot).toBeNull();
  expect(found.empty).toBe(0);
});

test('how the gyroscope is read is remembered for the next tracker, and forgotten if the engine drops it', async ({ page }) => {
  await page.goto('/basic-tracking.html');
  const result = await page.evaluate(async () => {
    const demo = await import('./assets/quar-demo.js');
    const engine = await demo.loadEngine();
    localStorage.removeItem('quar-gyro-reading');

    // Nothing remembered: a new tracker is told nothing.
    const first = demo.newTracker(engine, 360, 640);
    const toldAtFirst = demo.gyroReadingGiven(first);
    first.free();

    // A tracker that has the gyroscope in use: what it found is kept once a
    // second (every 30 frames).
    const state = { status: 'used', order: 'webkit', delay: 38.24 };
    const running = {
      gyro_status: () => state.status,
      gyro_axis_order: () => state.order,
      gyro_delay_ms: () => state.delay,
    };
    for (let i = 0; i < 29; i += 1) demo.noteGyroReading(running);
    const tooSoon = localStorage.getItem('quar-gyro-reading');
    demo.noteGyroReading(running);
    const kept = JSON.parse(localStorage.getItem('quar-gyro-reading'));
    const remembered = demo.rememberedGyroReading();

    // The next tracker is given it, and has the gyroscope from its first reading.
    const second = demo.newTracker(engine, 360, 640);
    const toldNext = demo.gyroReadingGiven(second);
    second.push_rotation_rate(1000, 1, 2, 3, 0);
    const statusNext = second.gyro_status();
    const orderNext = second.gyro_axis_order();
    second.free();

    // The engine drops the reading: it is not worth handing on.
    state.status = 'checking';
    for (let i = 0; i < 30; i += 1) demo.noteGyroReading(running);
    const afterDrop = localStorage.getItem('quar-gyro-reading');

    // Nonsense in storage is nothing remembered.
    localStorage.setItem('quar-gyro-reading', '{"order":"sideways","delay":40}');
    const nonsense = demo.rememberedGyroReading();
    localStorage.removeItem('quar-gyro-reading');
    return { toldAtFirst, tooSoon, kept, remembered, toldNext, statusNext, orderNext, afterDrop, nonsense };
  });
  expect(result.toldAtFirst).toBeNull();
  expect(result.tooSoon).toBeNull();
  expect(result.kept).toEqual({ order: 'webkit', delay: 38.2 });
  expect(result.remembered).toEqual({ order: 'webkit', delay: 38.2 });
  expect(result.toldNext).toEqual({ order: 'webkit', delay: 38.2 });
  expect(result.statusNext).toBe('used');
  expect(result.orderNext).toBe('webkit');
  expect(result.afterDrop).toBeNull();
  expect(result.nonsense).toBeNull();
});

test('toy rocket: the pad goes down on the floor, the rocket flies and comes back', async ({ page }) => {
  test.setTimeout(120_000);
  // A phone tilted 45 degrees down sees the level floor 1.2 m below it.
  await page.addInitScript(() => {
    setInterval(() => {
      window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: 45, gamma: 0 }));
    }, 40);
  });
  const { problems } = watch(page);
  await page.goto('/rocket-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });

  // First the floor: nothing to launch until the pad is down.
  await expect(page.locator('#rocket')).toHaveText('Aiming');
  await expect(page.locator('#launch-btn')).toBeHidden();
  await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
  await page.click('#place-btn');
  await expect(page.locator('#place-btn')).toBeHidden();
  await expect(page.locator('#rocket')).toHaveText('Ready');
  await expect(page.locator('#launch-btn')).toBeEnabled({ timeout: 10_000 });

  // It leaves the pad, opens its parachute, and stands on the pad again.
  await page.click('#launch-btn');
  await expect(page.locator('#launch-btn')).toBeDisabled();
  await expect(page.locator('#rocket')).toHaveText('Parachute', { timeout: 30_000 });
  expect(parseFloat(await page.locator('#height').textContent())).toBeGreaterThan(0.3);
  await expect(page.locator('#rocket')).toHaveText('Ready', { timeout: 30_000 });
  await expect(page.locator('#height')).toHaveText('0.0 m');
  await expect(page.locator('#launch-btn')).toBeEnabled();

  // Moving the pad goes back to aiming.
  await page.click('#move-btn');
  await expect(page.locator('#rocket')).toHaveText('Aiming');
  await expect(page.locator('#place-btn')).toBeVisible();
  expect(problems).toEqual([]);
});

test('record a session: the file replays to exactly the poses that were shown', async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  await page.addInitScript(() => {
    setInterval(() => {
      const t = performance.now() / 1000;
      window.dispatchEvent(new DeviceMotionEvent('devicemotion', {
        rotationRate: { alpha: 5 * Math.sin(t), beta: 12 * Math.cos(2 * t), gamma: 20 * Math.sin(3 * t) },
        acceleration: { x: 0, y: 0, z: 0 },
        accelerationIncludingGravity: { x: 0.1, y: -9.7, z: 0.9 },
        interval: 16,
      }));
    }, 16);
  });
  const { problems } = watch(page);
  await page.goto('/record.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await page.click('#record-btn');
  await expect(page.locator('#save-link')).toBeVisible({ timeout: 60_000 });

  const download = page.waitForEvent('download');
  await page.click('#save-link');
  const file = testInfo.outputPath('recording.zip');
  await (await download).saveAs(file);

  const { replay } = await import(path.join(repo, 'tools', 'replay.mjs'));
  const lines = [];
  const result = await replay({
    file, pkg: null, smoothing: null, scale: null, fov: null, fovSearch: false, gyro: null, slide: false, csv: null,
  }, (line) => lines.push(line));
  // How many frames fit in the 8 seconds depends on how busy the machine is
  // (a loaded headless browser manages fewer than ten a second); what
  // matters is that those recorded replay exactly.
  expect(result.session.frames.length).toBeGreaterThan(20);
  expect(result.session.sensors.motion.length).toBeGreaterThan(10);

  // The page hands the gyroscope to the engine, and the recording says which
  // readings the engine had been given before each frame.
  expect(result.session.settings.gyro).toBe(true);
  const fields = result.session.sensors.motionFields;
  const fedTime = fields.indexOf('fedTime');
  expect(fedTime).toBeGreaterThan(0);
  expect(result.session.sensors.motion.filter((sample) => sample[fedTime] !== null).length).toBeGreaterThan(10);
  expect(result.session.frames.every((frame) => typeof frame.motionSeq === 'number' && typeof frame.time === 'number')).toBe(true);
  expect(result.shown.gyroUse.exact).toBe(true);
  expect(['checking', 'used', 'rejected']).toContain(result.session.frames.at(-1).gyro);

  expect(result.asRecorded).toBe(true);
  expect(lines.join('\n')).toContain('Matches the poses recorded on the device exactly');
  expect(problems).toEqual([]);
});

test('6DoF demo: the field of view is adjustable and remembered', async ({ page }) => {
  const { problems } = watch(page);
  await page.goto('/6dof-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await page.click('.readout-more');
  await expect(page.locator('#fov-value')).toHaveText('70°');
  // Smoothing is off unless asked for, and with no motion sensor here the
  // gyroscope is reported as absent.
  await expect(page.locator('#smoothing-value')).toHaveText('Off');
  await expect(page.locator('#gyro')).toHaveText('None');

  await page.locator('#fov').fill('64');
  await page.locator('#fov').dispatchEvent('change');
  await expect(page.locator('#fov-value')).toHaveText('64°');

  // Another demo, same device: it starts from the remembered value.
  await page.goto('/6dof-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await page.click('.readout-more');
  await expect(page.locator('#fov-value')).toHaveText('64°');
  expect(problems).toEqual([]);
});

test('6DoF demo: the readout says where the time of a frame goes and what the gyroscope check is waiting for', async ({ page }) => {
  // A phone whose page is handed the gyroscope's readings five times a
  // second (a slow phone, busy with every frame): the engine cannot follow
  // the turn between two of them, and the page says so in words.
  await page.addInitScript(() => {
    setInterval(() => {
      window.dispatchEvent(new DeviceMotionEvent('devicemotion', {
        rotationRate: { alpha: 20 * Math.sin(performance.now() / 300), beta: 10, gamma: 5 },
        interval: 16,
      }));
    }, 200);
  });
  await cameraShowing(page, 'assets/demo-target.jpg', { width: 520, degrees: 0 });
  const { problems } = watch(page);
  await page.goto('/6dof-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await page.click('.readout-more');

  await expect(page.locator('#gyro')).toHaveText('Checking: its readings come too far apart', { timeout: 20_000 });
  const readings = await page.locator('#gyro-readings').innerText();
  const told = readings.match(/^(\d+) a second, up to (\d+) ms apart$/);
  expect(told, readings).not.toBeNull();
  expect(Number(told[1])).toBeLessThanOrEqual(7);
  expect(Number(told[2])).toBeGreaterThanOrEqual(150);
  // How long reading the picture out of the camera takes, how many frames
  // are tracked, and how many the camera delivered (where the browser says).
  await expect(page.locator('#grab')).toHaveText(/^\d+\.\d ms(, through (WebGL|a canvas))?$/);
  await expect(page.locator('#fps')).toHaveText(/^\d+$/);
  await expect(page.locator('#camera-fps')).toHaveText(/^(\d+|Not told)$/);
  expect(problems).toEqual([]);
});

test('the words for the gyroscope check', async ({ page }) => {
  await page.goto('/basic-tracking.html');
  const words = await page.evaluate(async () => {
    const { gyroLabel } = await import('./assets/quar-demo.js');
    return ['none', 'used', 'rejected'].map((status) => gyroLabel(status))
      .concat(['', 'turning', 'readings', 'matches', 'times', 'something new'].map((waiting) => gyroLabel('checking', waiting)));
  });
  expect(words).toEqual([
    'None', 'In use', 'Left out',
    'Checking', 'Checking: turn the phone a little', 'Checking: its readings come too far apart',
    'Checking: too few points in view', 'Checking: frames come without their times', 'Checking',
  ]);
});

test('camera frames are read the faster of two ways, and both give the same picture', async ({ page }) => {
  await cameraShowing(page, 'assets/demo-target.jpg', { width: 520, degrees: 0 });
  const { problems } = watch(page);
  await page.goto('/basic-tracking.html');
  const result = await page.evaluate(async () => {
    const demo = await import('./assets/quar-demo.js');
    const { video } = await demo.startCamera();
    document.body.append(video);
    await new Promise((resolve) => setTimeout(resolve, 600)); // let a picture arrive
    const grabber = new demo.FrameGrabber(video);
    const hadWebgl = Boolean(grabber.gl);

    // The same frame read both ways, one straight after the other.
    const canvas = grabber.throughCanvas();
    const webgl = grabber.gl ? grabber.gl.read() : null;
    let total = 0;
    let brightest = 0;
    let darkest = 255;
    if (webgl) {
      for (let i = 0; i < canvas.data.length; i += 4) {
        total += Math.abs(canvas.data[i + 1] - webgl.data[i + 1]);
        brightest = Math.max(brightest, webgl.data[i + 1]);
        darkest = Math.min(darkest, webgl.data[i + 1]);
      }
    }
    // Upside down, the two would differ by a great deal more than this:
    // compare the top half of one with the bottom half of the other.
    let flipped = 0;
    if (webgl) {
      const rowBytes = grabber.width * 4;
      for (let row = 0; row < grabber.height; row += 1) {
        const other = grabber.height - 1 - row;
        for (let x = 0; x < rowBytes; x += 4) flipped += Math.abs(canvas.data[row * rowBytes + x + 1] - webgl.data[other * rowBytes + x + 1]);
      }
    }
    const pixels = canvas.data.length / 4;

    // Then frames as a page takes them: by turns for the trial, after
    // which one way is kept.
    const ways = [];
    const sizes = new Set();
    for (let i = 0; i < 16; i += 1) {
      const frame = grabber.grab();
      sizes.add(`${frame.width}x${frame.height}x${frame.data.length}`);
      ways.push(grabber.trial ? 'trial' : grabber.way);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    return {
      hadWebgl, size: `${grabber.width}x${grabber.height}`, sizes: [...sizes],
      apart: webgl ? total / pixels : null, flippedApart: webgl ? flipped / pixels : null, contrast: brightest - darkest, ways,
    };
  });
  expect(result.hadWebgl).toBe(true);
  expect(result.size).toBe('640x360');
  expect(result.sizes).toEqual([`640x360x${640 * 360 * 4}`]);
  // The picture has something in it, and the two readings agree to within
  // what scaling leaves open (a couple of grey levels on average).
  expect(result.contrast).toBeGreaterThan(100);
  expect(result.apart).toBeLessThan(3);
  expect(result.flippedApart).toBeGreaterThan(5 * result.apart + 5);
  // On trial for the first twelve frames, then settled on one way.
  expect(result.ways.slice(0, 11)).toEqual(Array(11).fill('trial'));
  expect(['canvas', 'webgl']).toContain(result.ways[11]);
  expect(new Set(result.ways.slice(11)).size).toBe(1);
  expect(problems).toEqual([]);
});
