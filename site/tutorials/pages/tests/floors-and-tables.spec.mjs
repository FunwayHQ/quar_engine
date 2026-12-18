// Tests of floors-and-tables.html, without a phone: in the made-up
// room, on the browser's own AR as Meta's IWER plays a phone, and on
// QUAR's engine with the browser's fake camera.
//   npx playwright test
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// [watch]
// Anything the page reports as an error fails the test.
function watch(page) {
  const problems = [];
  page.on('pageerror', (err) => problems.push(err.message));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  return problems;
}
// [/watch]

// [read]
// What the page holds, read in the page: every finished page puts
// its session on window.ar.
function held(page) {
  return page.evaluate(() => window.ar.session.held.map(
    (thing) => thing.position.toArray()));
}

// Where the page's ring lies, or null while it is hidden.
function ring(page) {
  return page.evaluate(() => {
    const found = window.ar.scene.children.find(
      (child) => child.geometry?.type === 'RingGeometry');
    return found?.visible ? found.position.toArray() : null;
  });
}

function apart(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}
// [/read]

// [start]
async function start(page) {
  await expect(page.locator('#start-btn')).toBeEnabled();
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden();
}
// [/start]

// [room]
test('in the made-up room: a box placed on the table stays on it',
  async ({ page }) => {
    const problems = watch(page);
    await page.goto('/floors-and-tables.html?tracking=preview');
    await start(page);
    // Ahead is a wall, 4.5 m away: the page asks to point lower.
    await expect(page.locator('#hint')).toHaveText(/That is a wall/);

    // A drag up the view looks down, at the table 75 cm high.
    const box = await page.locator('#stage').boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 360, { steps: 12 });
    await page.mouse.up();
    // The room finds the table once it has been in view a moment, and
    // the ring then lies on it: 1.5 m below the start, then 75 cm up.
    await expect.poll(async () => (await ring(page))?.[1],
      { timeout: 10_000 }).toBeCloseTo(-1.5 + 0.75, 3);

    await page.click('#place-btn');
    const [placed] = await held(page);
    // The floor is 1.5 m below the start, the table top 75 cm up,
    // and the box's middle 6 cm above that.
    expect(placed[1]).toBeCloseTo(-1.5 + 0.75 + 0.06, 3);

    // Walk a step to the right with D: the box stays where it was.
    await page.keyboard.down('KeyD');
    await page.waitForTimeout(500);
    await page.keyboard.up('KeyD');
    expect(apart((await held(page))[0], placed)).toBeLessThan(1e-6);
    expect(problems).toEqual([]);
  });
// [/room]

// [phone]
// Meta's IWER plays a phone with AR of its own, in a furnished
// office (IWER's synthetic room): hit tests, anchors, planes.
const PHONE = {
  name: 'Phone',
  controllerConfig: undefined,
  supportedSessionModes: ['inline', 'immersive-ar'],
  supportedFeatures: ['viewer', 'local', 'local-floor', 'hit-test',
    'anchors', 'plane-detection', 'dom-overlay'],
  supportedFrameRates: [60],
  isSystemKeyboardSupported: false,
  internalNominalFrameRate: 60,
  environmentBlendModes: { 'immersive-ar': 'alpha-blend' },
  interactionMode: 'screen-space',
};

const installed = (name) => fileURLToPath(
  new URL(`./node_modules/${name}`, import.meta.url));

async function phoneInARoom(page) {
  await page.addInitScript(
    { path: installed('iwer/build/iwer.min.js') });
  await page.addInitScript(
    { path: installed('@iwer/sem/build/iwer-sem.min.js') });
  const room = JSON.parse(readFileSync(
    installed('@iwer/sem/captures/office_small.json'), 'utf8'));
  await page.addInitScript(({ phone, room }) => {
    const device = new IWER.XRDevice(
      { ...phone, userAgent: navigator.userAgent },
      { stereoEnabled: false });
    device.installRuntime({ forceInstall: true });
    device.installSEM(IWER_SEM.SyntheticEnvironmentModule);
    device.sem.loadEnvironment(room);
    window.xrDevice = device;
  }, { phone: PHONE, room });
}

// Where the phone is, in metres from where it started, and how far
// it looks down, in degrees.
function holdPhone(page, { x = 0, z = 0, down = 0 }) {
  return page.evaluate(({ x, z, down }) => {
    const half = (-down * Math.PI) / 360;
    const { position, quaternion } = window.xrDevice;
    position.set(x, position.y, z);
    quaternion.set(Math.sin(half), 0, 0, Math.cos(half));
  }, { x, z, down });
}

// IWER draws its view over the page: a button is pressed in the page.
function press(page, id) {
  return page.locator(`#${id}`).evaluate((button) => button.click());
}
// [/phone]

// [webxr]
test('on the browser\'s own AR: a box on the floor stays put',
  async ({ page }) => {
    await phoneInARoom(page);
    const problems = watch(page);
    await page.goto('/floors-and-tables.html');
    await start(page);
    expect(await page.evaluate(() => window.ar.session.backend))
      .toBe('webxr');

    // Straight down at the office's floor, 1.55 m below the phone.
    await holdPhone(page, { x: 0.5, z: 0.5, down: 90 });
    await expect.poll(async () => {
      const at = await ring(page);
      return at && apart(at, [0.5, -1.55, 0.5]);
    }, { timeout: 10_000 }).toBeLessThan(0.02);
    await press(page, 'place-btn');
    const [placed] = await held(page);
    // The box is 12 cm high: its middle 6 cm above the floor.
    expect(apart(placed, [0.5, -1.49, 0.5])).toBeLessThan(0.02);

    // Half a metre aside, looking down less steeply: it stays.
    await holdPhone(page, { x: 1, z: 0.5, down: 60 });
    await page.waitForTimeout(1000);
    expect(apart((await held(page))[0], placed)).toBeLessThan(0.001);

    // Leaving the AR view brings the start screen back.
    await page.evaluate(() => window.ar.session.end());
    await expect(page.locator('#start')).toBeVisible();
    expect(problems).toEqual([]);
  });
// [/webxr]

// [engine]
// The browser's fake camera shows a moving test pattern, with nothing
// in it to map: QUAR's engine starts and runs, and finds nothing.
test('on QUAR\'s engine: it starts, and runs without an error',
  async ({ page }) => {
    const problems = watch(page);
    await page.goto('/floors-and-tables.html?tracking=engine');
    await start(page);
    expect(await page.evaluate(() => window.ar.session.backend))
      .toBe('engine');
    await page.waitForTimeout(3000);
    expect(await page.evaluate(() => window.ar.session.running))
      .toBe(true);
    expect(problems).toEqual([]);
  });
// [/engine]
