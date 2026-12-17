/**
 * The shots filmed in real time before simulated cameras: the QR anchor's
 * tower on a code and the image target's frame on a picture, both lying on a
 * drawn desk (`cameraOverADesk` in fakes.mjs), the band round a label on a
 * bottle (the site tests' `cameraShowing` with `round`, on a drawn bottle:
 * `cameraShowingABottle`), and from the site tests themselves the park's sky
 * turned to night (`cameraInAPark`), the watch on a drawn hand
 * (`cameraShowingAHand`) and the glasses on the drawn head
 * (`cameraShowingAFace`). Their cameras, the engine in its worker and
 * MediaPipe run by the clock, so these are filmed with Chromium's screencast
 * and resampled to 30 frames a second (`screencast` in lib.mjs).
 *
 *   node tests/site/video/shots-camera.mjs [--stills] [--hd] [--now] [shot ...]
 *
 * --hd films at 1080 by 2400 for the vertical cut, slowed and mixed (below);
 * --now does not wait for a run of the site tests to end.
 *
 * Shots: qr, target, bottle, sky, watch, glasses (all if none is named).
 */
import { cameraOverADesk, cameraShowingABottle, cameraInAPark, cameraShowingAHand, cameraShowingAFace } from './fakes.mjs';
import { launch, phonePage, hideChrome, screencast, waitForQuiet, SITE } from './lib.mjs';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Wait in the page until `test()` holds, or fail saying `what`. */
async function until(page, test, what, timeout = 120_000, arg = undefined) {
  try {
    await page.waitForFunction(test, arg, { timeout, polling: 100 });
  } catch (error) {
    throw new Error(`waited too long for ${what}: ${error.message.split('\n')[0]}`);
  }
}

async function start(page, address) {
  await page.goto(`${SITE}/${address}`);
  await page.locator('#start-btn:not([disabled])').waitFor({ timeout: 180_000 });
  await page.click('#start-btn');
  await page.locator('#start').waitFor({ state: 'hidden', timeout: 180_000 });
}

const text = (id) => document.getElementById(id)?.textContent ?? '';

const SHOTS = {
  /** The QR anchor: a tower stood on the landing page's code. */
  async qr(browser, how) {
    const { context, page } = await phonePage(browser);
    // The code's dark square 5 cm wide (the demo's size until set), its quiet zone round it.
    await cameraOverADesk(page, { picture: '/assets/demo-qr.svg', printed: 0.05 * (33 / 25), height: 0.115, pitch: 50, sway: [0.012, 0.008], period: 7 * how.slow, frame: how.hd ? [1080, 1920] : [720, 1280] });
    await start(page, 'qr-tracking-demo.html');
    await until(page, () => document.getElementById('state').textContent === 'Found', 'the code to be found');
    await wait(2500);
    await hideChrome(page);
    await screencast(page, { ...how.film('qr'), seconds: 3.5, stills: how.stills && [0, 1.5, 3], note: { page: 'qr-tracking-demo.html', camera: 'a camera of known lens looking down at a desk with the landing page\'s code on it, drawn (cameraOverADesk in fakes.mjs)' } });
    await context.close();
  },

  /** The image target: its frame laid on the demo picture. */
  async target(browser, how) {
    const { context, page } = await phonePage(browser);
    // The picture 15 cm wide, the demo's size until set.
    await cameraOverADesk(page, { picture: '/assets/demo-target.jpg', printed: 0.15, height: 0.25, pitch: 55, sway: [0.01, 0.008], period: 7.5 * how.slow, frame: how.hd ? [1080, 1920] : [720, 1280] });
    await start(page, 'image-target-demo.html');
    await until(page, () => document.getElementById('how').textContent === 'Followed from the look before', 'the picture to be followed');
    await wait(2000);
    await hideChrome(page);
    await screencast(page, { ...how.film('target'), seconds: 3.5, stills: how.stills && [0, 1.5, 3], note: { page: 'image-target-demo.html', camera: 'a camera of known lens looking down at a desk with the demo picture on it, drawn (cameraOverADesk in fakes.mjs)' } });
    await context.close();
  },

  /** The demo picture as a label round a bottle 8 cm across, and the band round it. */
  async bottle(browser, how) {
    const { context, page } = await phonePage(browser);
    await cameraShowingABottle(page, '/assets/demo-target.jpg', { round: { radius: 0.04, width: 0.15, distance: 0.3 }, slow: how.slow });
    await page.goto(`${SITE}/image-target-demo.html`);
    await page.locator('#start-btn:not([disabled])').waitFor({ timeout: 60_000 });
    // 8 cm across is position 11 (2.5 + 0.5 x 11 cm), as the site test sets it.
    await page.evaluate(() => {
      const input = document.getElementById('round');
      input.value = '11';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.click('#start-btn');
    await page.locator('#start').waitFor({ state: 'hidden', timeout: 60_000 });
    await until(page, () => document.getElementById('how').textContent === 'Followed from the look before', 'the label to be followed');
    await wait(2000);
    await hideChrome(page);
    await screencast(page, { ...how.film('bottle'), seconds: 3.5, stills: how.stills && [0, 1.5, 3], note: { page: 'image-target-demo.html', round: '8.0 cm across', camera: "the site tests' cameraShowing with { round } (the demo picture round a bottle), upright, with a glass bottle drawn under it on a desk (cameraShowingABottle in fakes.mjs)" } });
    await context.close();
  },

  /** The park's sky turned to night, with the Moon where the phone points. */
  async sky(browser, how) {
    const { context, page } = await phonePage(browser);
    await cameraInAPark(page, { yaw: -70, pitch: 30, width: how.hd ? 864 : 432, height: how.hd ? 1920 : 960, fovY: 70 });
    await start(page, 'sky-demo.html');
    await until(page, () => {
      const { sky, session } = window.quarDemo;
      return sky.ready && sky.share > 0.05 && session.levelled;
    }, 'the sky to be found and the world levelled', 180_000);
    // The real sky first: the flying group with nothing in it.
    await page.evaluate(() => {
      const { looks } = window.quarDemo;
      looks.chosen.flying.clear();
      looks.show('flying');
    });
    // Looked over first, as a person would: the view the turn ends at, then
    // the one it begins at. The module keeps the sky it has seen all round
    // (its map); turning into sky it has never seen, it leaves a strip of
    // daylight at the edge the view turns towards until its next look.
    const settle = how.hd ? 5000 : 2500;
    await page.evaluate(() => { window.skyCam.yaw = -56; window.skyCam.pitch = 22; });
    await wait(settle);
    await page.evaluate(() => { window.skyCam.yaw = -70; window.skyCam.pitch = 30; });
    await wait(settle);
    await hideChrome(page);
    let switched = false;
    const turn = async (t) => {
      // A slow turn to the right and down a little, as a hand would.
      const s = Math.min(1, t / 5.5);
      const eased = s * s * (3 - 2 * s);
      if (!switched && t >= 0.5) {
        switched = true;
        await page.evaluate(() => window.quarDemo.looks.show('night'));
      }
      await page.evaluate((view) => {
        window.skyCam.yaw = view.yaw;
        window.skyCam.pitch = view.pitch;
      }, { yaw: -70 + 14 * eased, pitch: 30 - 8 * eased });
    };
    // The night is dark gradients: JPEGs at their best and a 10-bit clip, or
    // the glow round the Moon comes out in rings (8 bits of 4:2:0 at crf 12).
    await screencast(page, { ...how.film('sky'), quality: 100, crf: 8, tenBit: true, seconds: 5.5, during: turn, stills: how.stills && [0, 1, 2.5, 4, 5.4], note: { page: 'sky-demo.html', camera: "the site tests' cameraInAPark: Poly Haven's Rooitou Park (CC0)" } });
    await context.close();
  },

  /** The watch on the back of a drawn right hand. */
  async watch(browser, how) {
    const { context, page } = await phonePage(browser);
    // Its fingers leaning 12 degrees towards the camera: upright, the top of
    // the drawn forearm shows as a pale ring under the strap (the drawn hand
    // and its forearm are two shapes).
    const pose = { side: 'right', yaw: 180, pitch: Number(process.env.QUAR_WATCH_PITCH || -12), roll: 0, at: [0, 0.01, -0.34] };
    // A frame the shape of the phone's stage, so that none of it is cropped away.
    await cameraShowingAHand(page, { width: how.hd ? 864 : 540, height: how.hd ? 1920 : 1200, fovY: 70, poses: [pose] });
    await start(page, 'hands-demo.html');
    await until(page, () => window.quarDemo.hands.hands.length > 0, 'the hand to be found', 180_000);
    await until(page, () => window.quarDemo.looks.fitted.right?.arm > 0, 'the watch to be fitted', 60_000);
    await wait(2500);
    await hideChrome(page);
    const sway = async (t) => {
      await page.evaluate((p) => {
        window.handPoses = [p];
      }, { ...pose, yaw: 180 + 7 * Math.sin((2 * Math.PI * t) / 5), roll: 4 * Math.sin((2 * Math.PI * t) / 7) });
    };
    await screencast(page, { ...how.film('watch'), seconds: 3.5, during: sway, stills: how.stills && [0, 1.5, 3], note: { page: 'hands-demo.html', camera: "the site tests' cameraShowingAHand: the WebXR input profiles' generic right hand, drawn" } });
    await context.close();
  },

  /** Glasses (and the demo's hat) on the drawn head. */
  async glasses(browser, how) {
    const { context, page } = await phonePage(browser);
    await cameraShowingAFace(page, { width: 540, height: 1200 });
    await page.addInitScript(() => {
      window.facePose = { yaw: 0, pitch: 0, roll: 0, at: [0, -1.5, -50] };
    });
    await start(page, 'face-demo.html');
    await until(page, () => window.quarDemo.session.state === 'found', 'the face to be found', 180_000);
    await wait(2500);
    await hideChrome(page);
    const turn = async (t) => {
      await page.evaluate((p) => {
        window.facePose = p;
      }, {
        yaw: 14 * Math.sin((2 * Math.PI * t) / 4.5),
        pitch: 3 * Math.sin((2 * Math.PI * t) / 3.1),
        roll: 3 * Math.sin((2 * Math.PI * t) / 5.3),
        at: [0, -1.5, -50],
      });
    };
    await screencast(page, { ...how.film('glasses'), seconds: 3.5, during: turn, stills: how.stills && [0, 1.5, 3], note: { page: 'face-demo.html', look: 'Glasses and hat (the demo\'s first look)', camera: "the site tests' cameraShowingAFace: MediaPipe's mean face, drawn" } });
    await context.close();
  },
};

const args = process.argv.slice(2);
const stills = args.includes('--stills');
// --hd: 1080 by 2400 pixels (the browser's own scale forced to 2.5), played
// SLOW times slower than shown and put back together with each frame mixed
// from the two either side of it, into <shot>-hd.mp4. The screencast cannot
// keep up with 1080 by 2400 in real time (5 to 15 frames a second here).
const hd = args.includes('--hd');
const SLOW = Number(process.env.QUAR_VIDEO_SLOW || 3);
const how = {
  stills,
  hd,
  slow: hd ? SLOW : 1,
  film: (name) => (hd ? { name: `${name}-hd`, slow: SLOW, blend: true, quality: 90 } : { name }),
};
const names = args.filter((arg) => !arg.startsWith('--'));
const chosen = names.length ? names : Object.keys(SHOTS);
if (!args.includes('--now')) await waitForQuiet('filming in real time');
const browser = await launch(hd ? { scale: 2.5 } : {});
try {
  const failed = [];
  for (const name of chosen) {
    if (!SHOTS[name]) throw new Error(`no shot called ${name}`);
    // Another agent's test run may have begun since: let it finish first.
    if (!args.includes('--now')) await waitForQuiet(`filming ${name}`);
    console.log(`${name}${stills ? ' (stills)' : ''}`);
    // A shot that fails is said and left; the others are still filmed.
    try {
      await SHOTS[name](browser, how);
    } catch (error) {
      console.log(`  ${name} FAILED: ${error.message}`);
      failed.push(name);
    }
  }
  if (failed.length) {
    console.log(`not filmed: ${failed.join(' ')}`);
    process.exitCode = 1;
  }
} finally {
  await browser.close();
}
