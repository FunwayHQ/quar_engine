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
  await expect(page.locator('#state')).toHaveText('Found', { timeout: 30_000 });
  await page.click('.readout-more');
  await expect(page.locator('#modules')).toHaveText('29');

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
  await expect(page.locator('#hint')).toBeHidden();
  expect(problems).toEqual([]);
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
