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
 * Shots: qr, target, bottle, sky, watch, glasses (these if none is named),
 * and the kite's own video's kite-flight and kite-delta (the kite in the
 * park's sky, kite-demo.html, flown by an autopilot that twists the phone).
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

  /**
   * The kite's video (below): the diamond launched on the third beat (1 s
   * into the cut), climbing, swooped left and right by twisting the phone,
   * then turned down into the park's trees, where it snags. Notes when it
   * was launched and when it snagged (`launchedAt`, `snaggedAt`, seconds
   * into the clip), which edit.mjs reads to put the launch on 1 s and the
   * snag on the downbeat at 10 s.
   */
  async 'kite-flight'(browser, how) {
    const { context, page } = await openKite(browser, how, { yaw: -48, pitch: 18 });
    // `trace`: [time, the kite's yaw and pitch on the panorama, the twist, its phase] every tenth of a second.
    const note = { page: 'kite-demo.html?seed=3', kite: 'diamond', camera: KITE_CAMERA, launchedAt: null, snaggedAt: null, ended: null, trace: [] };
    let launched = null;
    let pressing = false;
    const fly = async (t) => {
      // A finger on Launch, and the press on the third beat.
      if (launched === null && t >= 0.85 && !pressing) {
        pressing = true;
        await fingertip(page, await middleOf(page, 'launch-btn'));
      }
      if (launched === null && t >= 1.2) {
        await launchKite(page);
        launched = t;
        note.launchedAt = Number(t.toFixed(3));
      }
      if (launched !== null && pressing && t >= launched + 0.35) {
        pressing = false;
        await fingertip(page, null);
      }
      // The time in the cut, where the launch is at 1 s.
      const c = launched === null ? t - 0.2 : t - launched + 1;
      const aim = c < 2.6 ? null : c < 4.2 ? KITE_AIMS.left : c < 6.2 ? KITE_AIMS.right : c < 7.4 ? KITE_AIMS.up : KITE_AIMS.trees;
      const state = await page.evaluate((a) => window.kitePilot.fly(a), { t, aim });
      if (launched !== null && (!note.trace.length || t - note.trace[note.trace.length - 1][0] >= 0.1)) {
        note.trace.push([t, state.yaw, state.pitch, state.roll, state.phase, state.pageRoll, state.steering, state.nose, state.eye].map((v) => (typeof v === 'number' ? Number(v.toFixed(2)) : v)));
      }
      if (note.ended === null && launched !== null && state.phase !== 'flying') {
        note.ended = state.phase;
        if (state.phase === 'snagged') note.snaggedAt = Number(t.toFixed(3));
        else console.log(`  the kite came down (${state.phase}), not snagged, at ${t.toFixed(2)} s`);
      }
    };
    await screencast(page, { ...how.film('kite-flight'), quality: 100, crf: 10, tenBit: true, seconds: 17, during: fly, note });
    await context.close();
  },

  /**
   * The delta chosen and launched on the third beat of its shot (15 s into
   * the cut), climbing; a gust at 17.5 s lifts it, and the phone twisted to
   * the right sweeps it across. Notes when it was launched (`launchedAt`).
   */
  async 'kite-delta'(browser, how) {
    const { context, page } = await openKite(browser, how, { yaw: -22, pitch: 20 });
    const note = { page: 'kite-demo.html?seed=3', kite: 'delta', camera: KITE_CAMERA, launchedAt: null, gustAt: null, trace: [] };
    let launched = null;
    let finger = null;
    const show = async (where) => {
      if (where === finger) return;
      finger = where;
      await fingertip(page, where ? await middleOf(page, where) : null);
    };
    let chosen = false;
    const fly = async (t) => {
      if (t >= 0.2 && t < 0.62) await show('kite-delta');
      if (!chosen && t >= 0.45) {
        chosen = true;
        await page.click('#kite-delta');
        await page.mouse.move(200, 40);
      }
      if (t >= 0.62 && t < 0.8) await show(null);
      if (t >= 0.8 && launched === null) await show('launch-btn');
      if (launched === null && t >= 1.05) {
        await launchKite(page);
        launched = t;
        note.launchedAt = Number(t.toFixed(3));
      }
      if (launched !== null && t >= launched + 0.35) await show(null);
      const c = launched === null ? t + 14 : t - launched + 15;
      if (note.gustAt === null && launched !== null && c >= 17.5) {
        note.gustAt = Number(t.toFixed(3));
        await page.evaluate(() => {
          // A gust now, as the wind brings one every 7 to 17 s.
          const wind = window.quarDemo.flight.wind;
          wind.event = { type: 'gust', from: wind.time, length: 2.8, by: 1.55 };
          wind.untilEvent = 99;
          wind.news.push({ type: 'gust' });
        });
      }
      const aim = c >= 18.2 && c < 19.8 ? KITE_AIMS.across : null;
      const state = await page.evaluate((a) => window.kitePilot.fly(a), { t, aim, eye: { below: 11, most: 54 } });
      if (launched !== null && (!note.trace.length || t - note.trace[note.trace.length - 1][0] >= 0.1)) {
        note.trace.push([t, state.yaw, state.pitch, state.roll, state.phase, state.pageRoll, state.steering, state.nose].map((v) => (typeof v === 'number' ? Number(v.toFixed(2)) : v)));
      }
    };
    await screencast(page, { ...how.film('kite-delta'), quality: 100, crf: 10, tenBit: true, seconds: 7, during: fly, note });
    await context.close();
  },
};

/**
 * The kite in the real sky (kite-demo.html) over the park's panorama, flown
 * as a person would: an autopilot of the video's own (`kitePilot`, put in
 * the page) twists the phone (`window.skyCam.roll`) to turn the kite's nose
 * towards where it is to go, and the eye follows the kite a moment behind.
 * The aims are the panorama's yaw and pitch: the clump of trees stands from
 * -82 to -62 degrees and up to 12, a lone tree from -38 to -30, open sky
 * above them and to the right.
 */
const KITE_CAMERA = "the site tests' cameraInAPark: Poly Haven's Rooitou Park (CC0), its roll twisting the phone";
const KITE_AIMS = {
  left: { yaw: -74, pitch: 30 },
  right: { yaw: -30, pitch: 30 },
  up: { yaw: -50, pitch: 34 },
  trees: { yaw: -71, pitch: 5 },
  across: { yaw: 0, pitch: 40 },
};

/**
 * The page's chrome hidden as for the other shots, but for its buttons, the
 * twist and the card (`#actions`); Bring it in hidden too, so that the four
 * that steer and let out the line stand alone at the foot of the picture.
 */
const KITE_CHROME = `
  #start, .start, #readout, .readout, #details, .details, #hint, .hint, #dock, .dock, #kite-arrow, #land-btn,
  .viewfinder, .capture-rail, .capture-sheet, .capture-flash, #loading-view, #preview-link, .start-preview {
    visibility: hidden !important;
  }
`;

async function openKite(browser, how, { yaw, pitch }) {
  const { context, page } = await phonePage(browser);
  await cameraInAPark(page, { yaw, pitch, width: how.hd ? 864 : 432, height: how.hd ? 1920 : 960, fovY: 70 });
  await start(page, 'kite-demo.html?seed=3');
  await until(page, () => window.quarDemo?.kiteNow?.().ready, 'the sky to be found and the kite ready to launch', 180_000);
  // A few more looks at the sky before the shot.
  await wait(how.hd ? 4000 : 2000);
  await page.addStyleTag({ content: KITE_CHROME });
  await page.evaluate(kitePilot, { slow: how.slow });
  return { context, page };
}

/** Launch pressed, and the wind kept from bringing gusts or lulls of its own while the shot is choreographed. */
async function launchKite(page) {
  const [x, y] = await middleOf(page, 'launch-btn');
  await page.mouse.click(x, y);
  // The mouse taken up off the buttons: left there, it lights the one under it (`.btn:hover`).
  await page.mouse.move(x, 40);
  await page.evaluate(() => {
    const wind = window.quarDemo.flight.wind;
    wind.untilEvent = 99;
    wind.untilShift = 99;
  });
}

/** Put in the page: the kite's clock slowed as the shot is, and the autopilot. */
function kitePilot({ slow }) {
  const demo = window.quarDemo;
  const DEG = Math.PI / 180;
  if (slow !== 1) {
    // Filmed `slow` times slower than shown (screencast's `slow`): the
    // kite, its line and its tails go by the shot's time, not the page's.
    const flight = Object.getPrototypeOf(demo.flight);
    const step = flight.step;
    flight.step = function (dt, input) {
      return step.call(this, dt / slow, input);
    };
    const view = Object.getPrototypeOf(demo.view);
    const update = view.update;
    view.update = function (dt, options) {
      return update.call(this, dt / slow, options);
    };
  }
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (a) => {
    const l = Math.hypot(...a) || 1;
    return a.map((v) => v / l);
  };
  const wrap = (degrees) => ((((degrees + 180) % 360) + 360) % 360) - 180;
  const headingOf = (d) => Math.atan2(d[0], -d[2]) / DEG;
  const { camera } = demo;
  camera.updateMatrixWorld();
  const e = camera.matrixWorld.elements;
  // The panorama's yaw of the session's world's headings.
  const offset = window.skyCamNow.yaw - headingOf([-e[8], -e[9], -e[10]]);
  let last = null;
  let look = null;
  // The twist the phone has: it goes over to the one wanted at a hand's pace
  // (150 degrees a second of the shot), and the kite turns by it, not by the one wanted.
  let twisted = 0;
  const TWIST_RATE = 150;
  window.kitePilot = {
    offset,
    /** Where the kite is, as the panorama's yaw and pitch. */
    kiteAt() {
      const d = demo.flight.direction;
      return { yaw: offset + headingOf(d), pitch: Math.asin(clamp(d[1], -1, 1)) / DEG };
    },
    /** The twist that turns the kite's nose towards the panorama's (yaw, pitch). */
    twistTowards(yaw, pitch, gain = 0.6, most = 30) {
      const flight = demo.flight;
      const d = flight.direction;
      const h = (yaw - offset) * DEG;
      const p = pitch * DEG;
      const to = [Math.sin(h) * Math.cos(p), Math.sin(p), -Math.cos(h) * Math.cos(p)];
      const along = dot(to, d);
      const way = unit([to[0] - d[0] * along, to[1] - d[1] * along, to[2] - d[2] * along]);
      const up = flight.upward();
      const right = cross(d, up);
      const want = Math.atan2(dot(way, right), dot(way, up)) / DEG;
      return clamp(wrap(want - flight.noseAngle) * gain, -most, most);
    },
    /**
     * One step of the shot (`t` its time): the twist towards `aim` (or none),
     * and the eye a moment behind the kite, `eye.below` degrees under it and
     * no higher than `eye.most`.
     */
    fly({ t, aim, eye = { below: 4, most: 36 } }) {
      const dt = last === null ? 0 : Math.max(0, t - last);
      last = t;
      const flight = demo.flight;
      if (look === null) look = { yaw: window.skyCamNow.yaw, pitch: window.skyCamNow.pitch };
      const kite = this.kiteAt();
      const flying = flight.phase === 'flying';
      const wanted = aim && flying ? this.twistTowards(aim.yaw, aim.pitch) : 0;
      twisted += clamp(wanted - twisted, -TWIST_RATE * dt, TWIST_RATE * dt);
      const roll = twisted;
      if (flight.phase !== 'ready' && flight.phase !== 'over') {
        const share = 1 - Math.exp(-dt / 0.45);
        look.yaw += wrap(kite.yaw - look.yaw) * share;
        // Held low enough that the trees and houses stay in the foot of the
        // picture: the engine follows the twist from them (the park camera gives
        // no gyroscope, and looking into the clear sky the twist came through at a
        // degree a second). Under the kite, which stays below the words.
        look.pitch += (clamp(kite.pitch - eye.below, 9, eye.most) - look.pitch) * (1 - Math.exp(-dt / 0.3));
      }
      // The phone moved here, not eased there by the park camera (which goes
      // at 30 degrees a second of real time, a third of that in a slowed shot).
      for (const to of [window.skyCam, window.skyCamNow]) {
        to.yaw = look.yaw;
        to.pitch = look.pitch;
        to.roll = roll;
      }
      const seen = demo.kiteNow();
      return { phase: flight.phase, ...kite, eye: look.pitch, roll, nose: flying ? flight.noseAngle : null, height: flight.height, pageRoll: seen.roll, steering: seen.steering };
    },
  };
}

/** The middle of an element, in CSS pixels. */
function middleOf(page, id) {
  return page.evaluate((id) => {
    const r = document.getElementById(id).getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  }, id);
}

/** A fingertip drawn at [x, y] in CSS pixels, or taken away (null). */
function fingertip(page, point) {
  return page.evaluate((point) => {
    let dot = document.getElementById('fingertip');
    if (!dot) {
      dot = document.createElement('i');
      dot.id = 'fingertip';
      dot.style.cssText = 'position: fixed; z-index: 1000; pointer-events: none; width: 62px; height: 68px; margin: -30px 0 0 -31px; border-radius: 50% 50% 46% 46%; background: radial-gradient(circle at 50% 40%, rgba(255, 255, 255, 0.42), rgba(255, 236, 226, 0.22) 70%); border: 3px solid rgba(255, 255, 255, 0.92); box-shadow: 0 6px 16px rgba(0, 0, 0, 0.5), inset 0 -4px 8px rgba(0, 0, 0, 0.18);';
      document.body.append(dot);
    }
    dot.hidden = !point;
    if (point) {
      dot.style.left = `${point[0]}px`;
      dot.style.top = `${point[1]}px`;
    }
  }, point);
}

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
// Unnamed, QUAR's own video's shots (the kite's are named by make-kite.sh).
const chosen = names.length ? names : ['qr', 'target', 'bottle', 'sky', 'watch', 'glasses'];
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
