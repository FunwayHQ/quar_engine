/**
 * The shots filmed in the desktop preview's made-up room (`?tracking=preview`),
 * on Playwright's faked clock: every frame is drawn at its own time, whatever
 * the machine's speed, and photographed (`film` in lib.mjs). The view is moved
 * by script through the preview's own controls (`PreviewControls`: where the
 * eye is, how far it has turned, how far it looks up), and the pages' own
 * buttons place, open and launch.
 *
 *   node tests/site/video/shots-room.mjs [--stills] [shot ...]
 *
 * Shots: portal, phones-left, phones-right, hit, railway, rocket, wall,
 * armchair, heart, lungs (all of them if none is named). With --stills, a
 * few frames of each go to stills/ instead, for looking at the framing.
 */
import { launch, phonePage, hideChrome, setView, press, runFrames, sharpen, film, waitForQuiet, SITE, FPS, ease, easeInOut, lerp, lerp3 } from './lib.mjs';

/** The view from `from` looking at `to`, as the preview's controls take it. */
function aim(from, to) {
  const d = to.map((v, i) => v - from[i]);
  return { position: from, yaw: Math.atan2(-d[0], -d[2]), pitch: Math.atan2(d[1], Math.hypot(d[0], d[2])) };
}

/** A view that moves from one place to another, looking from one point to another, eased. */
function move(from, to, lookFrom, lookTo, seconds, shape = easeInOut) {
  return (t) => {
    const s = shape(t / seconds);
    return aim(lerp3(from, to, s), lerp3(lookFrom, lookTo, s));
  };
}

/** Open a demo in the made-up room, the clock paused before its start, started, its chrome hidden. */
async function openRoom(browser, file, query = '') {
  const { context, page } = await phonePage(browser, { clock: true });
  await page.goto(`${SITE}/${file}?tracking=preview${query}`);
  await page.locator('#start-btn:not([disabled])').waitFor({ timeout: 120_000 });
  const now = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(now + 200);
  await page.click('#start-btn');
  for (let i = 0; i < 200; i += 1) {
    await runFrames(page, 2);
    const started = await page.evaluate(() => {
      const start = document.getElementById('start');
      return Boolean(window.quarDemo?.session?.backendInUse?.controls) && (start.hidden || getComputedStyle(start).display === 'none');
    });
    if (started) break;
    if (i === 199) throw new Error(`${file} did not start in the made-up room`);
  }
  await sharpen(page);
  await hideChrome(page);
  return { context, page };
}

/** Run frames until `ready()` (evaluated in the page) holds, giving the page real time between. */
async function until(page, ready, { frames = 4, tries = 300, what = 'it' } = {}) {
  for (let i = 0; i < tries; i += 1) {
    if (await page.evaluate(ready)) return;
    await runFrames(page, frames);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`waited too long for ${what}`);
}

const enabled = (id) => `!document.getElementById('${id}').disabled && !document.getElementById('${id}').hidden`;

// ------------------------------------------------------------------- shots

const SHOTS = {
  /** The door to the sea swings open; a slow push towards the doorway, the sea's light spilling onto the floor. */
  async portal(browser, stills) {
    const { context, page } = await openRoom(browser, 'portal-demo.html', '&detail=full');
    // Placed as the site test places it: left of the table, by the wall
    // behind, on the floor 2.6 m ahead (the door at x -1.8, z -1.45).
    const from = [-1.8, 0, 1.15];
    await runFrames(page, 20, () => setView(page, aim(from, [-1.8, -1.5, -1.45])));
    await until(page, () => /^The floor/.test(document.getElementById('aim').textContent), { what: 'the floor under the outline' });
    await press(page, 'place-btn');
    const door = [-1.8, -0.5, -1.45];
    const view = move([-2.0, -0.02, 1.35], [-1.82, -0.12, 0.05], [-1.8, -0.42, -1.45], [-1.8, -0.5, -1.45], 5, (s) => ease(s * 0.85 + 0.15 * s * s));
    await runFrames(page, 45, () => setView(page, view(0)));
    await film(page, {
      name: 'portal',
      seconds: 5.5,
      view,
      actions: [{ at: 0.35, run: () => press(page, 'open-btn') }],
      stills: stills && [0, 0.6, 1.5, 3, 4.9],
      note: { page: 'portal-demo.html?tracking=preview&detail=full', door },
    });
    await context.close();
  },

  /** The toy ship in its tank on the table: the same page, as one phone sees it (from the left). */
  async 'phones-left'(browser, stills) {
    await shipTake(browser, stills, 'phones-left', [-0.36, -0.34, -1.02], [-0.22, -0.3, -1.06]);
  },

  /** And as another phone sees it (from the right). */
  async 'phones-right'(browser, stills) {
    await shipTake(browser, stills, 'phones-right', [0.4, -0.36, -1.05], [0.26, -0.32, -1.1]);
  },

  /** Hit testing: the surfaces outlined as they are found, the ring landing on the table. */
  async hit(browser, stills) {
    const { context, page } = await openRoom(browser, 'hit-testing.html');
    // Nothing found yet: the session has just begun.
    const view = (t) => {
      const s = easeInOut((t - 0.55) / 1.35);
      return aim(lerp3([0.05, 0, 0.1], [0.02, -0.08, -0.3], s), lerp3([0.2, -0.75, -4.5], [0.05, -0.75, -1.55], s));
    };
    await film(page, {
      name: 'hit',
      seconds: 3,
      view,
      stills: stills && [0, 0.3, 0.6, 1.2, 1.8, 2.4],
      note: { page: 'hit-testing.html?tracking=preview' },
    });
    await context.close();
  },

  /** The toy railway on the table at its real size, its trains running. */
  async railway(browser, stills) {
    const { context, page } = await openRoom(browser, 'railway-demo.html');
    const from = [0, -0.05, -0.55];
    await runFrames(page, 20, () => setView(page, aim(from, [0, -0.75, -1.6])));
    await until(page, () => /75 cm above the floor/.test(document.getElementById('aim').textContent), { what: 'the table under the outline' });
    await press(page, 'place-btn');
    // The outer train leaves the station: let both run a while first.
    const view = move([-0.62, -0.28, -0.82], [-0.38, -0.26, -0.72], [0.02, -0.74, -1.62], [0.08, -0.74, -1.64], 3, (s) => s);
    await runFrames(page, 30 * 5, () => setView(page, view(0)));
    await film(page, {
      name: 'railway',
      seconds: 3,
      view,
      stills: stills && [0, 1.5, 2.9],
      note: { page: 'railway-demo.html?tracking=preview' },
    });
    await context.close();
  },

  /** The toy rocket lifting off the floor. */
  async rocket(browser, stills) {
    const { context, page } = await openRoom(browser, 'rocket-demo.html');
    const pad = [1.7, -1.5, -1.25];
    const stand = [1.55, 0, 0.35];
    await runFrames(page, 20, () => setView(page, aim(stand, pad)));
    await until(page, () => !document.getElementById('place-btn').disabled, { what: 'the floor under the ring' });
    await press(page, 'place-btn');
    await runFrames(page, 45);
    // The view follows the rocket up, as a hand holding the phone would: it
    // looks a little above the rocket's feet, catching up a quarter of the
    // way each frame.
    const rocketFeet = () => page.evaluate(() => {
      const { session, THREE } = window.quarDemo;
      // The launch site: floor, pad, the rocket, smoke, ...
      const site = session.held[0];
      return site.children[2].getWorldPosition(new THREE.Vector3()).toArray();
    });
    let look = null;
    const view = async (t) => {
      const feet = await rocketFeet();
      const wanted = [lerp(pad[0], feet[0], 0.85), feet[1] + 0.3, lerp(pad[2], feet[2], 0.85)];
      look = look ? lerp3(look, wanted, 0.22) : wanted;
      return aim(lerp3([1.48, -0.62, 0.12], [1.44, -0.52, 0.26], ease(t / 3)), look);
    };
    await runFrames(page, 4, async () => setView(page, await view(0)));
    // Launched 1.5 s before the shot: the engine lights on "one" just
    // before it begins, and the rocket lifts off 0.6 s in.
    await press(page, 'launch-btn');
    await runFrames(page, Math.round(1.5 * FPS), async () => setView(page, await view(0)));
    await film(page, {
      name: 'rocket',
      seconds: 3,
      view,
      stills: stills && [0, 0.5, 1, 1.5, 2, 2.5],
      note: { page: 'rocket-demo.html?tracking=preview', pad },
    });
    await context.close();
  },

  /** A picture hung on a wall beside the window: it stays on the wall as the view moves past. */
  async wall(browser, stills) {
    const { context, page } = await openRoom(browser, 'wall-demo.html');
    // The left wall, between the window (z -3.3 to -1.5) and the back of the
    // room, 1.45 m above the floor.
    // (A wall is found once 3 of the 25 points of a grid over it, 1.2 m
    // apart along it, have been in view 0.4 s: z -0.3 is one of them.)
    const spot = [-3, -0.02, -0.95];
    await runFrames(page, 20, () => setView(page, aim([-1.4, 0, -0.3], spot)));
    await until(page, () => !document.getElementById('hang-btn').disabled, { what: 'a wall under the ring' });
    await press(page, 'hang-btn');
    // From further along the wall, looking along it towards the window, then
    // stepping towards the picture: it stays where it was hung, plumb, as the
    // wall turns in the view.
    const view = move([-1.65, -0.02, 0.45], [-1.8, -0.06, -0.15], [-3, -0.08, -1.05], [-3, -0.08, -1.1], 3, (s) => s);
    await runFrames(page, 10, () => setView(page, view(0)));
    await film(page, {
      name: 'wall',
      seconds: 3,
      view,
      stills: stills && [0, 1.5, 2.9],
      note: { page: 'wall-demo.html?tracking=preview' },
    });
    await context.close();
  },

  /**
   * The armchair placed on the floor, a little over half its size, then
   * pinched up to its real size, where the pinch catches: two fingertips
   * drawn where the fingers are, the page's badge saying the size.
   */
  async armchair(browser, stills) {
    const { context, page } = await openRoom(browser, 'model-demo.html');
    // Its turn and size buttons are the page's chrome too; the badge stays.
    await page.addStyleTag({ content: '.adjust-rail { visibility: hidden !important; }' });
    // On the floor to the right of the table, placed from where it is filmed,
    // so that it faces the phone.
    const spot = [1.2, -1.5, -0.55];
    const eye = [0.45, -0.12, 1.25];
    await runFrames(page, 20, () => setView(page, aim(eye, spot)));
    await until(page, () => !document.getElementById('place-btn').disabled && window.quarDemo.modelNow().ring !== null, { what: 'the floor under the ring', tries: 600 });
    await press(page, 'place-btn');
    await runFrames(page, 10);
    await page.evaluate(() => window.quarDemo.gestures.setShare(0.55));
    await runFrames(page, 10);
    const at = await page.evaluate(() => window.quarDemo.modelNow().at);
    // Looking at the chair's middle as it will stand at its real size, a
    // little lower: from a step to the left, drifting right.
    const look = [at[0], at[1] + 0.42, at[2]];
    const view = move([0.38, -0.12, 1.28], [0.52, -0.14, 1.18], look, look, 3.5, (s) => s);
    await runFrames(page, 10, () => setView(page, view(0)));
    // The fingers about where the chair is seen as the pinch begins, from
    // 110 px apart to 236 px (a pinch's dead zone of 4% given back, a little
    // past its real size, where it catches), at a slant as a hand holds them.
    const centre = await page.evaluate((point) => {
      const seen = window.quarDemo.session.seenAt(point);
      const stage = document.getElementById('stage').getBoundingClientRect();
      return [stage.left + seen[0] * stage.width, stage.top + seen[1] * stage.height];
    }, [at[0], at[1] + 0.3, at[2]]);
    const DOWN = 0.45;
    const UP = 2.15;
    const SPREAD = [0.5, 1.95];
    const fingersAt = (t) => {
      const s = easeInOut((t - SPREAD[0]) / (SPREAD[1] - SPREAD[0]));
      const apart = lerp(110, 236, s);
      const angle = (-32 * Math.PI) / 180;
      const half = [(apart / 2) * Math.cos(angle), (apart / 2) * Math.sin(angle)];
      return [[centre[0] - half[0], centre[1] - half[1]], [centre[0] + half[0], centre[1] + half[1]]];
    };
    const fingers = (type, points) => page.evaluate(({ type, points }) => {
      // Two fingertips drawn over the view, as a phone's screen recording shows touches.
      let marks = document.getElementById('touches');
      if (!marks) {
        marks = document.createElement('div');
        marks.id = 'touches';
        marks.style.cssText = 'position: fixed; inset: 0; pointer-events: none; z-index: 1000;';
        for (let i = 0; i < 2; i += 1) {
          const dot = document.createElement('i');
          dot.style.cssText = 'position: absolute; width: 46px; height: 46px; margin: -23px 0 0 -23px; border-radius: 50%; background: rgba(255, 255, 255, 0.34); border: 2px solid rgba(255, 255, 255, 0.8); box-shadow: 0 2px 10px rgba(0, 0, 0, 0.3);';
          marks.append(dot);
        }
        document.body.append(marks);
      }
      marks.hidden = type === 'pointerup';
      const element = document.getElementById('scene');
      points.forEach(([x, y], finger) => {
        marks.children[finger].style.left = `${x}px`;
        marks.children[finger].style.top = `${y}px`;
        element.dispatchEvent(new PointerEvent(type, {
          pointerId: 100 + finger,
          pointerType: 'touch',
          isPrimary: finger === 0,
          clientX: x,
          clientY: y,
          button: type === 'pointermove' ? -1 : 0,
          buttons: type === 'pointerup' ? 0 : 1,
          bubbles: true,
          cancelable: true,
          composed: true,
        }));
      });
    }, { type, points });
    const actions = [{ at: DOWN, run: () => fingers('pointerdown', fingersAt(DOWN)) }];
    for (let i = Math.ceil(DOWN * FPS) + 1; i < UP * FPS; i += 1) {
      actions.push({ at: i / FPS, run: () => fingers('pointermove', fingersAt(i / FPS)) });
    }
    actions.push({ at: UP, run: () => fingers('pointerup', fingersAt(UP)) });
    await film(page, {
      name: 'armchair',
      seconds: 3.5,
      view,
      actions,
      stills: stills && [0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.4],
      note: { page: 'model-demo.html?tracking=preview', at },
    });
    const after = await page.evaluate(() => window.quarDemo.modelNow());
    console.log(`  armchair: its share ${after.share.toFixed(3)}, caught ${after.caught}, held ${after.holds}`);
    await context.close();
  },

  /** The heart beating on the table at life size, then cut open. */
  async heart(browser, stills) {
    const { context, page } = await openRoom(browser, 'heart-demo.html', '&detail=full');
    const from = [0.05, -0.15, -0.6];
    await runFrames(page, 10, () => setView(page, aim(from, [0, -0.75, -1.5])));
    await until(page, () => !document.getElementById('place-btn').disabled, { what: 'the heart to be made', frames: 2, tries: 600 });
    await press(page, 'place-btn');
    // It grows up from its stand: let it.
    await runFrames(page, 30 * 4);
    const at = await page.evaluate(() => window.quarDemo.display?.root.position.toArray() ?? null);
    const foot = at ?? [0, -0.75, -1.5];
    const heart = [foot[0], foot[1] + 0.2, foot[2]];
    // Close, as a person leaning over the table would look: the heart about
    // a third of the picture's height, going a little way round it.
    const view = (t) => {
      const s = t / 6;
      const around = lerp(-0.3, 0.22, s);
      const r = lerp(0.34, 0.29, ease(s));
      return aim([heart[0] + r * Math.sin(around), heart[1] + 0.07, heart[2] + r * Math.cos(around)], [heart[0], heart[1] - 0.01, heart[2]]);
    };
    await runFrames(page, 6, () => setView(page, view(0)));
    await film(page, {
      name: 'heart',
      seconds: 6,
      view,
      actions: [{ at: 2.5, run: () => page.evaluate(() => {
        const input = document.getElementById('view-cut');
        input.checked = true;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }) }],
      stills: stills && [0, 1.2, 2.5, 3.2, 4, 5.9],
      note: { page: 'heart-demo.html?tracking=preview&detail=full', foot },
    });
    await context.close();
  },

  /** The lungs on the table at life size, through forty years of smoking. */
  async lungs(browser, stills) {
    const { context, page } = await openRoom(browser, 'lungs-demo.html', '&detail=full');
    const from = [0.05, -0.1, -0.55];
    await runFrames(page, 10, () => setView(page, aim(from, [0, -0.75, -1.5])));
    await until(page, () => !document.getElementById('place-btn').disabled, { what: 'the lungs to be placeable', frames: 2, tries: 600 });
    await press(page, 'place-btn');
    await runFrames(page, 30 * 4);
    const at = await page.evaluate(() => window.quarDemo.display?.root.position.toArray() ?? null);
    const foot = at ?? [0, -0.75, -1.5];
    // The middle of the pair, a little above where it stands, and close.
    const lungs = [foot[0], foot[1] + 0.16, foot[2]];
    const view = (t) => {
      const s = t / 3;
      const around = lerp(0.3, -0.05, s);
      const r = lerp(0.6, 0.53, ease(s));
      return aim([lungs[0] + r * Math.sin(around), lungs[1] + 0.06, lungs[2] + r * Math.cos(around)], lungs);
    };
    await runFrames(page, 6, () => setView(page, view(0)));
    // The story's slider, from no years to forty years of smoking, as a hand would drag it.
    const years = (t) => Math.round(600 * ease(Math.min(1, Math.max(0, (t - 0.2) / 2.5))));
    await film(page, {
      name: 'lungs',
      seconds: 3,
      view: (t) => view(t),
      actions: Array.from({ length: 90 }, (_, i) => ({
        at: i / FPS,
        run: () => page.evaluate((value) => {
          const input = document.getElementById('years');
          if (String(value) === input.value) return;
          input.value = String(value);
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }, years(i / FPS)),
      })),
      stills: stills && [0, 1, 2, 2.9],
      note: { page: 'lungs-demo.html?tracking=preview&detail=full', foot },
    });
    await context.close();
  },
};

/** One take of the toy ship (A-Frame) on the table, from `from` drifting to `to`. */
async function shipTake(browser, stills, name, from, to) {
  const { context, page } = await openRoom(browser, 'ship-demo.html');
  await runFrames(page, 20, () => setView(page, aim([0, -0.05, -0.5], [0, -0.75, -1.6])));
  await until(page, () => !document.getElementById('place-btn').disabled, { what: 'the table under the ring' });
  await press(page, 'place-btn');
  await runFrames(page, 30 * 3);
  const tank = [0, -0.68, -1.6];
  const view = move(from, to, tank, [tank[0], tank[1] - 0.02, tank[2]], 5.5, (s) => s);
  await runFrames(page, 5, () => setView(page, view(0)));
  await film(page, {
    name,
    seconds: 5.5,
    view,
    stills: stills && [0, 2.5, 5.4],
    note: { page: 'ship-demo.html?tracking=preview' },
  });
  await context.close();
}

// -------------------------------------------------------------------- main

const args = process.argv.slice(2);
const stills = args.includes('--stills');
const names = args.filter((arg) => !arg.startsWith('--'));
const chosen = names.length ? names : Object.keys(SHOTS);
if (!args.includes('--now')) await waitForQuiet('filming in the made-up room');
const browser = await launch();
try {
  const failed = [];
  for (const name of chosen) {
    if (!SHOTS[name]) throw new Error(`no shot called ${name}`);
    // Another agent's test run may have begun since: let it finish first.
    if (!args.includes('--now')) await waitForQuiet(`filming ${name}`);
    console.log(`${name}${stills ? ' (stills)' : ''}`);
    // A shot that fails is said and left; the others are still filmed.
    try {
      await SHOTS[name](browser, stills);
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
