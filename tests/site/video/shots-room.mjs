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
 * armchair, heart, lungs, Glasswell's for its own video (glass-place,
 * glass-play, glass-clear, glass-round, glass-close), Skidway's for its
 * own (kart-place, kart-lights, kart-drift, kart-sticks, kart-round), and
 * Icewell's (ice-cut, ice-drop, ice-strike, ice-reel, ice-landed),
 * Feltway's (golf-place, golf-putt, golf-next, golf-round), the bees'
 * (bees-open, bees-life, bees-queen, bees-drone, bees-out),
 * Brookboard's (brook-place, brook-play, brook-gate, brook-green),
 * Hoverlea's (fly-place, fly-sticks, fly-flip, fly-wall, fly-cut), and
 * Mogsworth's (cat-in, cat-stroke, cat-cup, cat-feather, cat-bowl,
 * cat-floor) and Quaylight's (quay-place, quay-life, quay-flood,
 * quay-bridge, quay-ship, quay-helm, quay-night) and the Red Mill's
 * (mill-place, mill-slide, mill-open, mill-floors, mill-tap, mill-evening,
 * mill-real) and Gyrolane's (gyro-place, gyro-lights, gyro-loop,
 * gyro-cross, gyro-roll, gyro-tower, gyro-fall, gyro-sticks, gyro-round)
 * and Highglass's (high-place, high-cars, high-dusk, high-ring, high-open,
 * high-rain, high-sticks, high-round)
 * (all of them if none is named). With --stills, a
 * few frames of each go to stills/ instead, for looking at the framing.
 */
import fs from 'node:fs';
import path from 'node:path';
import { launch, phonePage, hideChrome, setView, press, runFrames, sharpen, film, waitForQuiet, SITE, SHOTS as SHOTS_FOLDER, FPS, ease, easeInOut, lerp, lerp3 } from './lib.mjs';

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

// ------------------------------------------------------------- Glasswell

/** Where Glasswell's well is put down: on the table, a quarter of a metre in from its near edge, placed from straight in front. */
const WELL = [0, -0.75, -1.45];
const WELL_FROM = [0, -0.22, -0.85];

/**
 * Glasswell opened in the made-up room, its first pieces `kinds`, and (unless
 * `place` is false) its well put down on the table from in front, so that its
 * sides lie along the room's axes: x to the right, +z towards the phone.
 */
async function openGlasswell(browser, { kinds = [], place = true, from = WELL_FROM } = {}) {
  const { context, page } = await openRoom(browser, 'glasswell.html', '&seed=7');
  await page.evaluate((kinds) => {
    const { game } = window.quarDemo;
    if (kinds.length) game.queue(kinds);
  }, kinds);
  await runFrames(page, 20, () => setView(page, aim(from, WELL)));
  await until(page, () => !document.getElementById('place-btn')?.disabled && window.quarDemo.store.aim !== null, { what: 'the table under the square', tries: 600 });
  if (place) {
    await press(page, 'place-btn');
    await until(page, () => window.quarDemo.wellNow().placed, { what: 'the well' });
  }
  return { context, page };
}

/**
 * Settled cubes put straight into the well: `layers` from the floor up,
 * each four rows from the far side (z 0) to the near (z 3), each row four
 * cells from left to right, '#' a cube and '.' none. What the game draws
 * comes from its grid each frame, so this is what a game played that far
 * would show.
 */
function stackTheWell(page, layers) {
  return page.evaluate((layers) => {
    const { game, sizes } = window.quarDemo;
    layers.forEach((rows, y) => rows.forEach((row, z) => [...row].forEach((c, x) => {
      game.grid[(y * sizes.DEEP + z) * sizes.WIDE + x] = c === '#' ? 1 + ((x + 2 * z + 3 * y) % 9) : 0;
    })));
  }, layers);
}

/** A point `local` metres from the well's foot (x to the right, y up, z towards the phone it was placed from). */
function aboutTheWell(local) {
  return [WELL[0] + local[0], WELL[1] + local[1], WELL[2] + local[2]];
}

/**
 * An eye `times` as far from what it looks at: the upright cut keeps the
 * middle four fifths of the picture's height and its words cover the
 * bottom of that, so the well wants room round it.
 */
function backFrom(eye, look, times) {
  return eye.map((v, i) => look[i] + (v - look[i]) * times);
}

/** How much further back than they were framed the game's shots stand. */
const GLASS_BACK = 1.22;

/**
 * Fingertips on the view (CSS pixels on the page), drawn over it as a
 * phone's screen recording shows touches, and handed to the page as a
 * touch screen's pointer events.
 */
function touches(page, type, points) {
  return page.evaluate(({ type, points }) => {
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
    [...marks.children].forEach((dot, finger) => { dot.hidden = type === 'pointerup' || finger >= points.length; });
    const element = document.getElementById('scene');
    points.forEach(([x, y], finger) => {
      marks.children[finger].style.left = `${x}px`;
      marks.children[finger].style.top = `${y}px`;
      element.dispatchEvent(new PointerEvent(type, {
        pointerId: 140 + finger, pointerType: 'touch', isPrimary: finger === 0, clientX: x, clientY: y,
        button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1,
        bubbles: true, cancelable: true, composed: true,
      }));
    });
  }, { type, points });
}

/**
 * A gesture as the film's actions: fingers down at `from`, along `path(s)`
 * (s from 0 to 1, a list of points) frame by frame, and up at `to`; eased
 * unless `shape` says otherwise (a swipe goes at one speed: begun slowly,
 * the game takes its start for a slow drag nearer, as it should).
 */
function gesture(page, from, to, path, shape = easeInOut) {
  // On whole frames: the film runs an action at the first frame at or after
  // its time, and a lift that came a frame after the last move would be a
  // finger held still before it lifts (a swipe slowed to a drag).
  const first = Math.round(from * FPS);
  const last = Math.max(first + 1, Math.round(to * FPS));
  const actions = [{ at: first / FPS, run: () => touches(page, 'pointerdown', path(0)) }];
  for (let i = first + 1; i <= last; i += 1) {
    const s = (i - first) / (last - first);
    actions.push({ at: i / FPS, run: () => touches(page, 'pointermove', path(shape(s))) });
  }
  actions.push({ at: last / FPS, run: () => touches(page, 'pointerup', path(1)) });
  return actions;
}

/** Where the stage's share (`x`, `y`) is on the page, in CSS pixels. */
function onStage(page, x, y) {
  return page.evaluate(([x, y]) => {
    const stage = document.getElementById('stage').getBoundingClientRect();
    return [stage.left + x * stage.width, stage.top + y * stage.height];
  }, [x, y]);
}

/** The game as it stands, for the shots' notes. */
function gameNow(page) {
  return page.evaluate(() => {
    const { game } = window.quarDemo;
    return { ...game.getState(), piece: game.piece ? game.piece.cells.map((c) => [...c]) : null };
  });
}

const GLASS_SHOTS = {
  /** The square on the table, the well put down on it, and its first piece coming in. */
  async 'glass-place'(browser, stills) {
    const { context, page } = await openGlasswell(browser, { kinds: ['tee', 'hook', 'corner'], place: false });
    // The square is where the middle of the view meets the table: looking
    // at the spot until the well is put down there, then up to its middle.
    const view = (t) => aim(
      lerp3(backFrom([-0.1, -0.37, -0.95], WELL, 1.3), backFrom([0.04, -0.39, -0.99], aboutTheWell([0, 0.08, 0]), 1.45), t / 4.5),
      lerp3(WELL, aboutTheWell([0, 0.08, 0]), easeInOut((t - 1.1) / 1.6)),
    );
    await runFrames(page, 15, () => setView(page, view(0)));
    await film(page, {
      name: 'glass-place',
      seconds: 4.5,
      view,
      actions: [{ at: 0.9, run: () => press(page, 'place-btn') }],
      stills: stills && [0.3, 0.95, 1.5, 2.5, 4.4],
      note: { page: 'glasswell.html?tracking=preview', well: WELL },
    });
    console.log(`  glass-place: ${JSON.stringify(await gameNow(page))}`);
    await context.close();
  },

  /** A game under way: a finger slides the piece, a tap turns it, two fingers twist it, a swipe drops it. */
  async 'glass-play'(browser, stills) {
    const { context, page } = await openGlasswell(browser, { kinds: ['tee', 'corner', 'hook'] });
    await stackTheWell(page, [
      ['####', '##.#', '####', '#.##'],
      ['#.##', '.##.', '##.#', '.#.#'],
      ['..#.', '.#..', '#...', '....'],
    ]);
    // The tee comes in and falls a layer before the shot begins.
    await runFrames(page, 18);
    const look = aboutTheWell([0, 0.11, 0]);
    const view = move(backFrom([-0.2, -0.26, -0.93], look, GLASS_BACK), backFrom([-0.13, -0.27, -0.95], look, GLASS_BACK), look, look, 4.5, (s) => s);
    await runFrames(page, 4, () => setView(page, view(0)));
    const [cx, cy] = await onStage(page, 0.5, 0.55);
    const actions = [
      // A slide to the right.
      ...gesture(page, 0.3, 0.95, (s) => [[cx - 45 + 95 * s, cy]]),
      // A tap: a quarter turn about up.
      { at: 1.35, run: () => touches(page, 'pointerdown', [[cx + 20, cy - 10]]) },
      { at: 1.5, run: () => touches(page, 'pointerup', [[cx + 20, cy - 10]]) },
      // Two fingers turned 50 degrees: another.
      ...gesture(page, 1.9, 2.6, (s) => {
        const angle = ((-20 + 50 * s) * Math.PI) / 180;
        const half = [80 * Math.cos(angle), 80 * Math.sin(angle)];
        return [[cx - half[0], cy - half[1]], [cx + half[0], cy + half[1]]];
      }),
      // A quick swipe down: dropped.
      ...gesture(page, 3.05, 3.25, (s) => [[cx + 10, cy - 90 + 210 * s]], (s) => s),
    ];
    await film(page, {
      name: 'glass-play',
      seconds: 4.5,
      view,
      actions,
      stills: stills && [0.2, 0.9, 1.6, 2.6, 3.4, 4.4],
      note: { page: 'glasswell.html?tracking=preview', well: WELL },
    });
    console.log(`  glass-play: ${JSON.stringify(await gameNow(page))}`);
    await context.close();
  },

  /**
   * Four layers full but for one column; a long bar standing on end slid
   * over it and swiped down: four layers light and clear at once, two
   * seconds in (the music's downbeat, ten seconds into the video).
   */
  async 'glass-clear'(browser, stills) {
    const { context, page } = await openGlasswell(browser, { kinds: ['long', 'tee', 'corner'] });
    // The bar stood on end before the shot (a tip, as the page's buttons tip it).
    const bar = await page.evaluate(() => {
      const { game } = window.quarDemo;
      if (!game.turn('z', 1)) game.turn('x', 1);
      return game.piece.cells.map((c) => [...c]);
    });
    const [bx, , bz] = bar[0];
    if (bar.some((c) => c[0] !== bx || c[2] !== bz)) throw new Error(`the bar does not stand: ${JSON.stringify(bar)}`);
    // The column one to its right (or left, against the wall) is the gap.
    const gx = bx < 3 ? bx + 1 : bx - 1;
    // Above the four layers, a few cubes, none in the columns the bar falls through.
    const free = (rows) => rows.map((row, z) => [...row].map((c, x) => (z === bz && (x === gx || x === bx) ? '.' : c)).join(''));
    const full = Array.from({ length: 4 }, (_, z) => Array.from({ length: 4 }, (_, x) => (x === gx && z === bz ? '.' : '#')).join(''));
    await stackTheWell(page, [full, full, full, full, free(['#..#', '.#..', '..##', '#...']), free(['....', '..#.', '....', '.#..'])]);
    // Let it fall to the sixth layer first: its top then stands 10 cm above the rim.
    await until(page, () => Math.min(...window.quarDemo.game.piece.cells.map((c) => c[1])) <= 6, { frames: 1, what: 'the bar to fall' });
    const view = move(backFrom([0.19, -0.3, -0.86], aboutTheWell([0, 0.17, 0]), GLASS_BACK), backFrom([0.13, -0.29, -0.89], aboutTheWell([0, 0.15, 0]), GLASS_BACK), aboutTheWell([0, 0.17, 0]), aboutTheWell([0, 0.15, 0]), 4.5, (s) => s);
    await runFrames(page, 4, () => setView(page, view(0)));
    const [cx, cy] = await onStage(page, 0.5, 0.55);
    const side = gx > bx ? 1 : -1;
    const actions = [
      ...gesture(page, 0.45, 1.05, (s) => [[cx - side * 40 + side * 75 * s, cy - 20]]),
      // The swipe lifts at 1.97 s: the layers light on the downbeat.
      ...gesture(page, 1.8, 1.97, (s) => [[cx, cy - 110 + 220 * s]], (s) => s),
    ];
    await film(page, {
      name: 'glass-clear',
      seconds: 4.5,
      view,
      actions,
      stills: stills && [0.3, 1.1, 1.9, 2.0, 2.1, 2.3, 2.6, 3.2, 4.4],
      note: { page: 'glasswell.html?tracking=preview', well: WELL, clearsAt: 1.97 },
    });
    const after = await gameNow(page);
    console.log(`  glass-clear: ${JSON.stringify(after)}`);
    if (after.layers < 4) throw new Error(`only ${after.layers} layers cleared`);
    await context.close();
  },

  /** Walking round the table as the pieces fall: the well stays where it was put. */
  async 'glass-round'(browser, stills) {
    const { context, page } = await openGlasswell(browser, { kinds: ['step', 'corner', 'tee'] });
    await stackTheWell(page, [
      ['##.#', '####', '#.##', '####'],
      ['.#.#', '##..', '#.##', '.###'],
      ['..#.', '#...', '.#..', '..#.'],
    ]);
    await runFrames(page, 12);
    const look = aboutTheWell([0, 0.14, 0]);
    const view = (t) => {
      const s = easeInOut(t / 4.5);
      const around = ((lerp(-58, 52, s)) * Math.PI) / 180;
      const r = GLASS_BACK * lerp(0.66, 0.6, Math.sin(Math.PI * s));
      return aim(backFrom(aboutTheWell([0, 0.5 - 0.03 * Math.sin(Math.PI * s), 0]), look, GLASS_BACK).map((v, i) => v + [r * Math.sin(around), 0, r * Math.cos(around)][i]), look);
    };
    await runFrames(page, 4, () => setView(page, view(0)));
    await film(page, {
      name: 'glass-round',
      seconds: 4.5,
      view,
      stills: stills && [0, 1.5, 3, 4.4],
      note: { page: 'glasswell.html?tracking=preview', well: WELL },
    });
    console.log(`  glass-round: ${JSON.stringify(await wellPlace(page))}`);
    await context.close();
  },

  /** Close to the glass: the piece slid across, the faint copy of it below showing where it would land. */
  async 'glass-close'(browser, stills) {
    const { context, page } = await openGlasswell(browser, { kinds: ['corner', 'tee', 'hook'] });
    await stackTheWell(page, [
      ['####', '#.##', '####', '##.#'],
      ['##.#', '#..#', '.###', '#.##'],
      ['.#..', '#...', '..#.', '...#'],
    ]);
    await runFrames(page, 60);
    const view = move(backFrom([0.06, -0.41, -0.99], aboutTheWell([0, 0.17, 0]), 1.24), backFrom([0.02, -0.43, -1.04], aboutTheWell([0, 0.16, 0]), 1.24), aboutTheWell([0, 0.15, 0]), aboutTheWell([0, 0.14, 0]), 4.5, (s) => s);
    await runFrames(page, 4, () => setView(page, view(0)));
    const [cx, cy] = await onStage(page, 0.5, 0.55);
    const actions = [
      ...gesture(page, 0.5, 1.2, (s) => [[cx - 50 + 100 * s, cy]]),
      ...gesture(page, 2.0, 2.8, (s) => [[cx + 50 - 140 * s, cy + 5]]),
    ];
    await film(page, {
      name: 'glass-close',
      seconds: 4.5,
      view,
      actions,
      stills: stills && [0.2, 1.3, 2.9, 4.4],
      note: { page: 'glasswell.html?tracking=preview', well: WELL },
    });
    console.log(`  glass-close: ${JSON.stringify(await gameNow(page))}`);
    await context.close();
  },
};

/** Where the well is held and whether it is located, for the round shot's note. */
function wellPlace(page) {
  return page.evaluate(() => {
    const { position, held, located } = window.quarDemo.wellNow();
    return { position, held, located };
  });
}

Object.assign(SHOTS, GLASS_SHOTS);

// ----------------------------------------------------------------- Skidway

/** Where Skidway's track is put down: on the open floor between the table and the wall behind, placed from straight in front. */
const TRACK = [0, -1.5, -0.15];
const TRACK_FROM = [0, -0.5, 1.05];

/**
 * Skidway opened in the made-up room, and (unless `place` is false) its
 * track put down on the floor from in front, so that the set's axes are the
 * room's: x to the right, +z towards the phone, its start line on the near
 * straight, the karts running left to right along it.
 */
async function openSkidway(browser, { place = true, from = TRACK_FROM } = {}) {
  const { context, page } = await openRoom(browser, 'kart-demo.html', '&seed=4');
  await runFrames(page, 20, () => setView(page, aim(from, TRACK)));
  await until(page, () => !document.getElementById('place-btn').disabled && !document.getElementById('place-btn').hidden, { what: 'the floor under the outline', tries: 600 });
  if (place) {
    await press(page, 'place-btn');
    await until(page, () => window.quarDemo.kartNow().placed, { what: 'the track' });
  }
  return { context, page };
}

/** Places on the set (x along it, y up, z towards the phone it was put down from) in the room. */
function onTheSet(page, points) {
  return page.evaluate((points) => points.map(([x, y, z]) => window.quarDemo.set.toWorld(x, z, y).toArray()), points);
}

/** The race begun, every kart (yours too) driven by the race's own driver, and run until its first light is lit. */
async function toTheFirstLight(page) {
  await press(page, 'race-btn');
  await page.evaluate(() => {
    window.quarDemo.race.you.autopilot = true;
  });
  await until(page, () => window.quarDemo.race.lights >= 1, { frames: 1, what: 'the first light' });
}

/** The race as it stands, for the shots' notes. */
function raceNow(page) {
  return page.evaluate(() => {
    const { phase, clock, lap, place, stage, boost, karts } = window.quarDemo.kartNow();
    return { phase, clock: +clock.toFixed(2), lap, place, stage, boost: +boost.toFixed(2), karts: karts.map((kart) => ({ s: +kart.s.toFixed(2), lap: kart.lap })) };
  });
}

/**
 * A view that follows your kart round the track from behind and above,
 * eased so that it swings round a bend as a camera on a boom would: `back`
 * metres behind it along the track, `up` above, looking `ahead` metres
 * along. The kart's body turns across the view as it drifts.
 */
function chase(page, { back = 0.5, up = 0.32, ahead = 0.3, lag = 0.3 } = {}) {
  let cam = null;
  return async () => {
    const k = await page.evaluate(() => {
      const { race, set } = window.quarDemo;
      const you = race.you;
      const along = race.circuit.at(you.s + 0.08);
      return { at: set.toWorld(you.x, you.z).toArray(), along: [along.tx, 0, along.tz] };
    });
    const eye = [k.at[0] - k.along[0] * back, k.at[1] + up, k.at[2] - k.along[2] * back];
    const look = [k.at[0] + k.along[0] * ahead, k.at[1] + 0.02, k.at[2] + k.along[2] * ahead];
    if (!cam) cam = { eye, look };
    const a = 1 - Math.exp(-1 / FPS / lag);
    cam.eye = lerp3(cam.eye, eye, a);
    cam.look = lerp3(cam.look, look, Math.min(1, a * 1.6));
    return aim(cam.eye, cam.look);
  };
}

/**
 * Thumbs drawn over the page where a phone's screen recording shows
 * touches (drawn only: the touches themselves go by `touchScreen`): a pad
 * larger than a stick's knob, with a shadow, so that it reads as a thumb
 * on the knob and not as the knob itself.
 */
function fingertips(page, points) {
  return page.evaluate((points) => {
    let marks = document.getElementById('touches');
    if (!marks) {
      marks = document.createElement('div');
      marks.id = 'touches';
      marks.style.cssText = 'position: fixed; inset: 0; pointer-events: none; z-index: 1000;';
      for (let i = 0; i < 3; i += 1) {
        const dot = document.createElement('i');
        dot.style.cssText = 'position: absolute; width: 62px; height: 68px; margin: -30px 0 0 -31px; border-radius: 50% 50% 46% 46%; background: radial-gradient(circle at 50% 40%, rgba(255, 255, 255, 0.42), rgba(255, 236, 226, 0.22) 70%); border: 3px solid rgba(255, 255, 255, 0.92); box-shadow: 0 6px 16px rgba(0, 0, 0, 0.5), inset 0 -4px 8px rgba(0, 0, 0, 0.18);';
        marks.append(dot);
      }
      document.body.append(marks);
    }
    [...marks.children].forEach((dot, finger) => {
      dot.hidden = finger >= points.length;
      if (points[finger]) {
        dot.style.left = `${points[finger][0]}px`;
        dot.style.top = `${points[finger][1]}px`;
      }
    });
  }, points);
}

/**
 * Touches on the screen as the browser has them from a touch screen
 * (Chrome's own input, so that the page's sticks capture their fingers as
 * they would on a phone): `type` touchStart, touchMove or touchEnd, each
 * point [x, y] in CSS pixels, drawn as fingertips too.
 */
async function touchScreen(page, cdp, type, points) {
  await cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: type === 'touchEnd' ? [] : points.map(([x, y], id) => ({ x, y, id, radiusX: 12, radiusY: 12, force: 1 })),
  });
  await fingertips(page, type === 'touchEnd' ? [] : points);
}

/** The middle of an element, in CSS pixels. */
function middleOf(page, id) {
  return page.evaluate((id) => {
    const r = document.getElementById(id).getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  }, id);
}

const KART_SHOTS = {
  /** The outline on the floor, the track put down on it, and down to the grid where your kart waits. */
  async 'kart-place'(browser, stills) {
    const { context, page } = await openSkidway(browser, { place: false });
    const start = [0.3, -0.45, 1.12];
    let grid = null;
    let end = null;
    const view = async (t) => {
      if (!grid && t > 0.9) [grid, end] = await onTheSet(page, [[-0.2, 0.02, 0.62], [-0.72, 0.45, 1.12]]);
      if (!grid) return aim(lerp3(start, [0.26, -0.47, 1.1], t / 0.9), TRACK);
      // Looking a little nearer than the set's middle, so that it stands above the words.
      const s = easeInOut((t - 0.9) / 3.5);
      const near = [TRACK[0], TRACK[1], TRACK[2] + 0.3 * ease((t - 0.9) / 0.8)];
      return aim(lerp3([0.26, -0.47, 1.1], end, s), lerp3(near, grid, s));
    };
    await runFrames(page, 10, async () => setView(page, await view(0)));
    await film(page, {
      name: 'kart-place',
      seconds: 4.5,
      view,
      actions: [{ at: 0.6, run: () => press(page, 'place-btn') }],
      stills: stills && [0.3, 0.7, 1.2, 2.4, 4.4],
      note: { page: 'kart-demo.html?tracking=preview&seed=4', track: TRACK },
    });
    console.log(`  kart-place: ${JSON.stringify(await raceNow(page))}`);
    await context.close();
  },

  /** Low behind the grid: the gantry's lights, one a second, then green (3 s in), and the karts away. */
  async 'kart-lights'(browser, stills) {
    const { context, page } = await openSkidway(browser);
    const [from, to, look, lookTo] = await onTheSet(page, [[-1.0, 0.4, 0.84], [-0.86, 0.36, 0.76], [0.08, 0.04, 0.47], [0.2, 0.03, 0.42]]);
    await runFrames(page, 4, () => setView(page, aim(from, look)));
    await toTheFirstLight(page);
    const view = move(from, to, look, lookTo, 4.5, (s) => s);
    await film(page, {
      name: 'kart-lights',
      seconds: 4.5,
      view,
      stills: stills && [0.1, 1.1, 2.1, 3.05, 3.6, 4.4],
      note: { page: 'kart-demo.html?tracking=preview&seed=4', track: TRACK, goAt: 3 },
    });
    console.log(`  kart-lights: ${JSON.stringify(await raceNow(page))}`);
    await context.close();
  },

  /**
   * Following your kart into the long left-hander: it drifts from where the
   * bend begins, the sparks turning amber then violet, and lets go two
   * seconds in (the music's downbeat, ten seconds into the video): a boost.
   */
  async 'kart-drift'(browser, stills) {
    const { context, page } = await openSkidway(browser);
    await toTheFirstLight(page);
    await until(page, () => window.quarDemo.race.phase === 'racing' && window.quarDemo.race.you.s > 2.2 && window.quarDemo.race.you.s < 2.6, { frames: 1, tries: 2000, what: 'your kart to near the long left sweep' });
    // Your kart driven as the race's driver drives it, with the drift
    // button held while it is armed and in the bend.
    await page.evaluate(() => {
      const { race } = window.quarDemo;
      window.kartDrift = 'armed';
      race.you.autopilot = false;
      race.yourControl = function yourControl() {
        const c = this.rivalControl(this.you, 1 / 30);
        const drift = window.kartDrift === 'armed' && this.you.s >= 2.95 && this.you.s < 5.05;
        // Let go, the thumb eases the steering under half for a moment:
        // held further over, the race keeps the drift going by itself.
        const most = window.kartDrift === 'off' && this.you.drift ? 0.45 : 0.88;
        return { throttle: 1, steer: Math.max(-most, Math.min(most, c.steer)), drift, brake: false, use: this.input.use };
      };
    });
    await until(page, () => window.quarDemo.race.you.s > 2.72, { frames: 1, tries: 300, what: 'your kart to the sweep' });
    // High enough to pass over the start gantry (its beam 17 cm up) once the boost has taken the kart across the line.
    const view = chase(page, { back: 0.42, up: 0.36, ahead: 0.24, lag: 0.35 });
    const said = [];
    const note = (at) => ({ at, run: async (page, t) => said.push({ t: +t.toFixed(2), ...(await page.evaluate(() => { const { you } = window.quarDemo.race; return { s: +you.s.toFixed(2), stage: you.stage, boost: +you.boost.toFixed(2), kind: you.boostKind }; })) }) });
    await runFrames(page, 8, async () => setView(page, await view()));
    await film(page, {
      name: 'kart-drift',
      seconds: 4.5,
      view,
      actions: [note(0.5), note(1.5), note(1.95), { at: 2.0, run: () => page.evaluate(() => { window.kartDrift = 'off'; }) }, note(2.1), note(3)],
      stills: stills && [0.2, 0.8, 1.4, 1.95, 2.1, 2.6, 3.4, 4.4],
      note: { page: 'kart-demo.html?tracking=preview&seed=4', track: TRACK, boostAt: 2 },
    });
    console.log(`  kart-drift: ${JSON.stringify(said)}`);
    await context.close();
  },

  /**
   * Two thumbs on the transmitter's sticks, driving your kart from the grid
   * into the first bends: the steering each frame what the race's own
   * driver would ask for, eased, so that the right thumb moves as a
   * person's would; the view following from behind and above.
   */
  async 'kart-sticks'(browser, stills) {
    const { context, page } = await openSkidway(browser);
    await page.addStyleTag({ content: '#transmitter, #transmitter * { visibility: visible !important; } #sticks-said { visibility: hidden !important; }' });
    const cdp = await page.context().newCDPSession(page);
    const go = await middleOf(page, 'go-stick');
    const steer = await middleOf(page, 'steer-stick');
    const reach = 43;
    const view = chase(page, { back: 0.55, up: 0.52, ahead: 0.15, lag: 0.35 });
    await runFrames(page, 8, async () => setView(page, await view()));
    let thumb = 0;
    let push = 0;
    const touch = () => [[go[0], go[1] - reach * push], [steer[0] + reach * thumb, steer[1]]];
    const actions = [{ at: 0.3, run: () => touchScreen(page, cdp, 'touchStart', touch()) }];
    for (let i = 10; i <= 132; i += 1) {
      actions.push({
        at: i / FPS,
        run: async (page, t) => {
          // A calm driver's steering: towards the racing line a little
          // further ahead than the rivals look (the stick the other way round:
          // right is -1 in the race), kept short of full lock, which would
          // begin a drift by itself; the rivals' braking as the left thumb
          // eased back.
          const asked = await page.evaluate(() => {
            const { race } = window.quarDemo;
            const { you, circuit } = race;
            const look = 0.3 + 0.25 * you.speed;
            const ahead = circuit.at(you.s + look);
            const across = circuit.line[circuit.index(you.s + look)];
            const tx = ahead.x + ahead.lx * across - you.x;
            const tz = ahead.z + ahead.lz * across - you.z;
            const off = Math.atan2(-tz, tx) - you.heading;
            const steer = Math.max(-1, Math.min(1, Math.atan2(Math.sin(off), Math.cos(off)) * 1.8));
            return { steer, slow: race.rivalControl(you, 1 / 30).brake };
          });
          thumb += (Math.max(-0.85, Math.min(0.85, -asked.steer)) - thumb) * 0.6;
          push = t < 0.75 ? (t - 0.3) / 0.45 : push + ((asked.slow ? 0.35 : 1) - push) * 0.3;
          await touchScreen(page, cdp, 'touchMove', touch());
          if (process.env.QUAR_KART_LOG && i % 15 === 0) console.log(`    ${t.toFixed(2)} s: thumb ${thumb.toFixed(2)}, push ${push.toFixed(2)}, ${JSON.stringify(await page.evaluate(() => { const { race } = window.quarDemo; return { s: +race.you.s.toFixed(2), steer: +race.input.steer.toFixed(2), heading: +race.you.heading.toFixed(2), drift: race.you.drift }; }))}`);
        },
      });
    }
    actions.push({ at: 4.45, run: () => touchScreen(page, cdp, 'touchEnd', []) });
    await film(page, {
      name: 'kart-sticks',
      seconds: 4.5,
      view,
      actions,
      stills: stills && [0.2, 0.9, 2.0, 3.0, 4.0],
      note: { page: 'kart-demo.html?tracking=preview&seed=4', track: TRACK },
    });
    console.log(`  kart-sticks: ${JSON.stringify(await raceNow(page))}`);
    await context.close();
  },

  /** Walking round the track while the race runs: it stays where it was put. */
  async 'kart-round'(browser, stills) {
    const { context, page } = await openSkidway(browser);
    await toTheFirstLight(page);
    await until(page, () => window.quarDemo.race.phase === 'racing' && window.quarDemo.race.clock > 6, { frames: 2, tries: 1000, what: 'the race under way' });
    const [middle] = await onTheSet(page, [[0, 0, 0]]);
    const look = [middle[0], middle[1] + 0.05, middle[2]];
    const view = (t) => {
      const s = easeInOut(t / 4.5);
      const around = (lerp(-50, 35, s) * Math.PI) / 180;
      const r = lerp(1.45, 1.3, Math.sin(Math.PI * s));
      return aim([look[0] + r * Math.sin(around), look[1] + 0.62, look[2] + r * Math.cos(around)], look);
    };
    await runFrames(page, 4, () => setView(page, view(0)));
    await film(page, {
      name: 'kart-round',
      seconds: 4.5,
      view,
      stills: stills && [0, 1.5, 3, 4.4],
      note: { page: 'kart-demo.html?tracking=preview&seed=4', track: TRACK },
    });
    console.log(`  kart-round: ${JSON.stringify(await raceNow(page))}`);
    await context.close();
  },
};

Object.assign(SHOTS, KART_SHOTS);

// ----------------------------------------------------------------- Icewell

/** Where Icewell's hole is cut: on the open floor in front of the table, cut from in front. */
const HOLE_AT = [0, -1.5, -0.2];
const HOLE_FROM = [0.22, -0.42, 0.98];
/**
 * Leaning over the hole from its -x side. A fish that comes to the jig
 * comes from +x (`offer`), and anything 0.9 m down is seen through the
 * hole only from the side away from it: looked at from in front, the
 * near rim hid it.
 */
const OVER_THE_HOLE = [-0.24, -0.98, -0.17];
const INTO_THE_LAKE = [0.1, -2.25, -0.21];

/**
 * Icewell opened in the made-up room, its jig to go down to `depth`, and
 * (unless `place` is false) the hole cut where the outline lands, from
 * `from`. The game's own random choices come from its seed, and the fish
 * the shots show are sent to the jig (`offer`), so that every take is the
 * same.
 */
async function openIcewell(browser, { place = true, from = HOLE_FROM, depth = 'shallow' } = {}) {
  const { context, page } = await openRoom(browser, 'icewell.html', '&seed=3&detail=full');
  await page.evaluate((depth) => document.querySelector(`[data-depth="${depth}"]`).click(), depth);
  await runFrames(page, 20, () => setView(page, aim(from, HOLE_AT)));
  await until(page, () => !document.getElementById('place-btn').disabled && !document.getElementById('place-btn').hidden, { what: 'the floor under the outline', tries: 600 });
  if (place) {
    await press(page, 'place-btn');
    await until(page, () => window.quarDemo.icewellNow().placed, { what: 'the ice' });
  }
  return { context, page };
}

/** The game as it stands, for the shots' notes. */
function fishingNow(page) {
  return page.evaluate(() => {
    const { game, icewellNow } = window.quarDemo;
    const { phase, tension, reel, depth, root, lifted } = icewellNow();
    const visitor = game.visitor ? { kind: game.visitor.kind, state: game.visitor.state } : null;
    const hooked = game.hooked ? { out: +game.hooked.out.toFixed(2), doing: game.hooked.doing, stamina: +game.hooked.stamina.toFixed(2) } : null;
    return { phase, tension: +(tension ?? 0).toFixed(2), reel: +(reel ?? 0).toFixed(2), depth, root: root.map((v) => +v.toFixed(3)), lifted, visitor, hooked };
  });
}

/** The jig let down and run until it is down (not filmed), the game's own school swimming meanwhile. */
async function jigDown(page) {
  await page.evaluate(() => window.quarDemo.game.drop());
  await until(page, () => window.quarDemo.game.state().phase === 'waiting', { frames: 2, what: 'the jig to go down' });
}

/** R held or let go, as a person reeling with the keyboard would (the page reels while it is held). */
function holdR(page, on) {
  return page.evaluate((on) => {
    document.body.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { key: 'r', code: 'KeyR', bubbles: true, cancelable: true, composed: true }));
  }, on);
}

/**
 * A fingertip on the reel's dial, drawn as `fingertips` draws a thumb, and
 * handed to the dial as a touch's pointer events (the dial follows them
 * itself, on its own element).
 */
function onTheDial(page, type, point) {
  return page.evaluate(({ type, point }) => {
    const reel = document.getElementById('reel');
    reel.dispatchEvent(new PointerEvent(type, {
      pointerId: 171, pointerType: 'touch', isPrimary: true, clientX: point[0], clientY: point[1],
      button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1,
      bubbles: true, cancelable: true, composed: true,
    }));
  }, { type, point }).then(() => fingertips(page, type === 'pointerup' ? [] : [point]));
}

/** What a shot shows of the page's own fishing controls: the tension meter and the dial, or the card of a catch. */
const SHOW_FIGHT = '#fight, #fight * { visibility: visible !important; } #fight #hold-btn { visibility: hidden !important; }';
const SHOW_CARD = '#catch-card, #catch-card * { visibility: visible !important; }';

/** The fish the video lands: a dawnscale of 34 cm, rose and green, from the shallows. */
const SHOWN_FISH = ['dawnscale', 34];

const ICE_SHOTS = {
  /** The outline on the floor, the hole cut through the ice on the second beat, and the view brought over it, looking down into the lake. */
  async 'ice-cut'(browser, stills) {
    const { context, page } = await openIcewell(browser, { place: false });
    const start = [0.3, -0.4, 1.02];
    const settled = [0.27, -0.42, 0.98];
    // Round to the hole's -x side and over it, the eye a little above where the next shots take it.
    const over = [OVER_THE_HOLE[0] - 0.02, OVER_THE_HOLE[1] + 0.05, OVER_THE_HOLE[2] + 0.01];
    const view = (t) => {
      const s = easeInOut((t - 1.1) / 3.9);
      const round = Math.sin(s * Math.PI) * 0.45;
      const eye = lerp3(lerp3(start, settled, Math.min(1, t / 1.1)), over, s);
      return aim([eye[0] - round, eye[1], eye[2]], lerp3(HOLE_AT, INTO_THE_LAKE, s));
    };
    await runFrames(page, 10, () => setView(page, view(0)));
    await film(page, {
      name: 'ice-cut',
      seconds: 5.5,
      view,
      actions: [{ at: 0.625, run: () => press(page, 'place-btn') }],
      stills: stills && [0.3, 0.7, 1.4, 2.8, 4.2, 5.0],
      note: { page: 'icewell.html?tracking=preview&seed=3&detail=full', hole: HOLE_AT, cutAt: 0.625 },
    });
    console.log(`  ice-cut: ${JSON.stringify(await fishingNow(page))}`);
    await context.close();
  },

  /** Looking down the hole: a finger swipes down, the jig drops in on the second beat and sinks through the light. */
  async 'ice-drop'(browser, stills) {
    const { context, page } = await openIcewell(browser);
    await runFrames(page, 30);
    const view = move(OVER_THE_HOLE, [OVER_THE_HOLE[0] + 0.03, OVER_THE_HOLE[1] - 0.03, OVER_THE_HOLE[2]], INTO_THE_LAKE, [INTO_THE_LAKE[0], INTO_THE_LAKE[1] - 0.1, INTO_THE_LAKE[2]], 3.5, (s) => s);
    await runFrames(page, 4, () => setView(page, view(0)));
    const [cx, cy] = await onStage(page, 0.5, 0.48);
    await film(page, {
      name: 'ice-drop',
      seconds: 3.5,
      view,
      // A quick swipe down that lifts on the second beat: dropped.
      actions: gesture(page, 0.45, 0.625, (s) => [[cx + 6, cy - 100 + 230 * s]], (s) => s),
      stills: stills && [0.3, 0.6, 0.9, 1.4, 2.0, 3.3],
      note: { page: 'icewell.html?tracking=preview&seed=3&detail=full', hole: HOLE_AT, dropAt: 0.625 },
    });
    console.log(`  ice-drop: ${JSON.stringify(await fishingNow(page))}`);
    await context.close();
  },

  /**
   * A dawnscale comes to the jig, nibbles twice (the float twitches), and
   * bites (the float goes under); a tap strikes a third of a second later.
   * The cut starts the clip so that the strike falls on the downbeat ten
   * seconds into the video (`struckAt` in its note).
   */
  async 'ice-strike'(browser, stills) {
    const { context, page } = await openIcewell(browser);
    await jigDown(page);
    await page.evaluate(([kind, cm]) => window.quarDemo.offer(kind, cm, { nibbles: 2 }), SHOWN_FISH);
    await runFrames(page, 2);
    const view = move([OVER_THE_HOLE[0] + 0.03, OVER_THE_HOLE[1] - 0.03, OVER_THE_HOLE[2]], [OVER_THE_HOLE[0] + 0.07, OVER_THE_HOLE[1] - 0.07, OVER_THE_HOLE[2] + 0.01], INTO_THE_LAKE, [INTO_THE_LAKE[0] + 0.02, INTO_THE_LAKE[1] - 0.05, INTO_THE_LAKE[2]], 7, (s) => s);
    await runFrames(page, 4, () => setView(page, view(0)));
    const [cx, cy] = await onStage(page, 0.56, 0.62);
    const events = [];
    let biting = null;
    let struck = null;
    const actions = [];
    for (let i = 0; i < 7 * FPS; i += 1) {
      actions.push({
        at: i / FPS,
        run: async (page, t) => {
          const state = await page.evaluate(() => {
            const { game } = window.quarDemo;
            return { visitor: game.visitor?.state ?? null, phase: game.state().phase };
          });
          if (events.at(-1)?.state !== `${state.phase}/${state.visitor}`) events.push({ t: +t.toFixed(3), state: `${state.phase}/${state.visitor}` });
          if (state.visitor === 'biting' && biting === null) biting = t;
          if (biting !== null && struck === null && t >= biting + 0.33) {
            struck = t;
            await touches(page, 'pointerdown', [[cx, cy]]);
          } else if (struck !== null && t > struck && t < struck + 0.1) {
            await touches(page, 'pointerup', [[cx, cy]]);
          }
        },
      });
    }
    await film(page, {
      name: 'ice-strike',
      seconds: 7,
      view,
      actions,
      stills: stills && [0.5, 1.5, 2.5, 3.0, 3.5, 4.0, 4.5, 5.5, 6.5],
      note: { page: 'icewell.html?tracking=preview&seed=3&detail=full', hole: HOLE_AT, fish: SHOWN_FISH },
    });
    const now = await fishingNow(page);
    console.log(`  ice-strike: bit at ${biting?.toFixed(3)} s, struck at ${struck?.toFixed(3)} s; ${JSON.stringify(events)}; ${JSON.stringify(now)}`);
    if (struck === null || now.phase !== 'fighting') throw new Error('the strike did not hook the fish');
    const notes = path.join(SHOTS_FOLDER, 'ice-strike.json');
    if (!stills) fs.writeFileSync(notes, JSON.stringify({ ...JSON.parse(fs.readFileSync(notes, 'utf8')), bitAt: biting, struckAt: struck + 1 / FPS }, null, 2));
    await context.close();
  },

  /**
   * The fight: a finger winds the reel's dial round, easing off while the
   * line pulls hard; the tension meter and the dial at the foot of the
   * picture, the fish fighting below the hole.
   */
  async 'ice-reel'(browser, stills) {
    const { context, page } = await openIcewell(browser);
    await page.addStyleTag({ content: SHOW_FIGHT });
    await jigDown(page);
    await page.evaluate(([kind, cm]) => window.quarDemo.offer(kind, cm), SHOWN_FISH);
    await until(page, () => window.quarDemo.game.visitor?.state === 'biting', { frames: 1, what: 'the bite' });
    await page.evaluate(() => window.quarDemo.game.lift());
    await runFrames(page, 12);
    const look = [HOLE_AT[0] + 0.12, HOLE_AT[1] - 0.45, HOLE_AT[2] - 0.02];
    const view = move([-0.42, -0.78, -0.12], [-0.36, -0.84, -0.14], look, [look[0], look[1] - 0.06, look[2]], 5.5, (s) => s);
    await runFrames(page, 4, () => setView(page, view(0)));
    const [rx, ry] = await middleOf(page, 'reel');
    const radius = await page.evaluate(() => document.getElementById('reel').getBoundingClientRect().width * 0.34);
    // Wound clockwise, about a turn and a half a second; half that while the line pulls hard.
    let angle = -Math.PI / 2;
    const at = () => [rx + radius * Math.cos(angle), ry + radius * Math.sin(angle)];
    const said = [];
    const actions = [{ at: 0.2, run: () => onTheDial(page, 'pointerdown', at()) }];
    for (let i = 7; i < 5.3 * FPS; i += 1) {
      actions.push({
        at: i / FPS,
        run: async (page, t) => {
          const { tension } = await page.evaluate(() => window.quarDemo.game.state());
          const turns = tension > 0.8 ? 0.55 : tension > 0.6 ? 1.1 : 1.6;
          angle += (turns * 2 * Math.PI) / FPS;
          await onTheDial(page, 'pointermove', at());
          if (i % 15 === 0) said.push({ t: +t.toFixed(2), tension: +tension.toFixed(2) });
        },
      });
    }
    actions.push({ at: 5.35, run: () => onTheDial(page, 'pointerup', at()) });
    await film(page, {
      name: 'ice-reel',
      seconds: 5.5,
      view,
      actions,
      stills: stills && [0.3, 1.5, 2.8, 4.0, 5.2],
      note: { page: 'icewell.html?tracking=preview&seed=3&detail=full', hole: HOLE_AT, fish: SHOWN_FISH },
    });
    console.log(`  ice-reel: ${JSON.stringify(said)}; ${JSON.stringify(await fishingNow(page))}`);
    await context.close();
  },

  /**
   * The fish brought to the hole and lifted out onto the ice, where it
   * flaps beside it; the card says it is new to the log. Reeled with R
   * before and while filming, let go while the line pulls hard.
   */
  async 'ice-landed'(browser, stills) {
    const { context, page } = await openIcewell(browser);
    await page.addStyleTag({ content: SHOW_CARD });
    await jigDown(page);
    await page.evaluate(([kind, cm]) => window.quarDemo.offer(kind, cm), SHOWN_FISH);
    await until(page, () => window.quarDemo.game.visitor?.state === 'biting', { frames: 1, what: 'the bite' });
    await page.evaluate(() => window.quarDemo.game.lift());
    // Reeled in, easing off while the line pulls hard, until the fish is nearly at the hole.
    let held = null;
    const reelAsAPerson = async () => {
      const { tension, phase } = await page.evaluate(() => window.quarDemo.game.state());
      const want = phase === 'fighting' && tension < 0.78;
      if (want !== held) {
        held = want;
        await holdR(page, want);
      }
    };
    for (let i = 0; i < 2400; i += 1) {
      const { phase, out } = await page.evaluate(() => ({ phase: window.quarDemo.game.state().phase, out: window.quarDemo.game.hooked?.out ?? 9 }));
      if (phase !== 'fighting') throw new Error(`the fight ended before the shot: ${phase}`);
      if (out < 0.62) break;
      await runFrames(page, 1, reelAsAPerson);
    }
    const look = [HOLE_AT[0] + 0.05, HOLE_AT[1] + 0.1, HOLE_AT[2] - 0.3];
    const view = move([0.22, -0.8, 0.56], [0.18, -0.84, 0.48], look, look, 4.5, (s) => s);
    await runFrames(page, 2, () => setView(page, view(0)));
    const actions = [];
    for (let i = 0; i < 4.5 * FPS; i += 1) actions.push({ at: i / FPS, run: reelAsAPerson });
    let landedAt = null;
    actions.push(...Array.from({ length: 4.5 * FPS }, (_, i) => ({
      at: i / FPS,
      run: async (page, t) => {
        if (landedAt === null && (await page.evaluate(() => window.quarDemo.game.state().phase)) !== 'fighting') landedAt = t;
      },
    })));
    await film(page, {
      name: 'ice-landed',
      seconds: 4.5,
      view,
      actions,
      stills: stills && [0.2, 0.8, 1.4, 2.0, 2.6, 3.4, 4.4],
      note: { page: 'icewell.html?tracking=preview&seed=3&detail=full', hole: HOLE_AT, fish: SHOWN_FISH },
    });
    console.log(`  ice-landed: out of the fight at ${landedAt?.toFixed(2)} s; ${JSON.stringify(await fishingNow(page))}`);
    await context.close();
  },
};

Object.assign(SHOTS, ICE_SHOTS);

// ----------------------------------------------------------------- Feltway

/**
 * Where Feltway's holes are put down: the outline's middle on the open
 * floor to the left of the table, its tee towards the back wall, so that
 * a hole 2.25 m long runs along -z clear of the table's legs.
 */
const GOLF_AT = [-1.75, -1.5, -0.9];
const GOLF_FROM = [-1.75, -0.2, 1.15];
/** The Loop (hole 8), holed in one: straight along it, as hard as 0.8 (a window of 0.76 to 0.86 and half a degree either way, in Node). */
const LOOP_ACE = { direction: [0, -1], strength: 0.8 };

/**
 * Feltway opened in the made-up room at hole `hole` (1 to 9), and (unless
 * `place` is false) the hole put down where its outline lands, from `from`.
 */
async function openFeltway(browser, { hole = 8, place = true, from = GOLF_FROM } = {}) {
  const { context, page } = await openRoom(browser, 'golf-demo.html', `&hole=${hole}`);
  await runFrames(page, 20, () => setView(page, aim(from, GOLF_AT)));
  await until(page, () => !document.getElementById('place-btn').disabled && !document.getElementById('place-btn').hidden, { what: 'the floor under the outline', tries: 600 });
  if (place) {
    await press(page, 'place-btn');
    await until(page, () => window.quarDemo.golfNow().placed && !window.quarDemo.golfNow().changing, { what: 'the hole' });
  }
  return { context, page };
}

/** A point of the hole (its own axes) in the world. */
function holePoint(page, local) {
  return page.evaluate((local) => window.quarDemo.course.toWorld(...local).toArray(), local);
}

/** The round as it stands, for the shots' notes. */
function golfNow(page) {
  return page.evaluate(() => {
    const now = window.quarDemo.golfNow();
    return { hole: now.name, strokes: now.strokes, holed: now.holed, resting: now.resting, done: now.done, card: now.card && now.card.title, ball: now.ballInWorld.map((v) => +v.toFixed(3)), scale: now.scale };
  });
}

/**
 * Where a finger goes down and where it lets go to putt `direction` (in the
 * hole's axes) as hard as `strength`, from the view as it is: down on the
 * ball, let go on the felt's level behind it, as far away as the page takes
 * for that strength (`PULL_FULL_SHARE` of the stage's shorter side). The
 * page reads the way from where the two meet the ball's level, so both are
 * put there exactly.
 */
function pullFor(page, direction, strength) {
  return page.evaluate(({ direction, strength }) => {
    const { session, course, game } = window.quarDemo;
    const rect = session.stage.getBoundingClientRect();
    const onPage = (x, y, z) => {
      const seen = session.seenAt(course.toWorld(x, y, z).toArray());
      return seen && [rect.left + seen[0] * rect.width, rect.top + seen[1] * rect.height];
    };
    const ball = game.state().ball;
    const from = onPage(ball.x, ball.y, ball.z);
    const want = strength * 0.42 * Math.min(rect.width, rect.height);
    let near = 0;
    let far = 3;
    let to = from;
    for (let i = 0; i < 60; i += 1) {
      const k = (near + far) / 2;
      const there = onPage(ball.x - direction[0] * k, ball.y, ball.z - direction[1] * k);
      // Out of sight (behind the eye) is too far.
      if (there && Math.hypot(there[0] - from[0], there[1] - from[1]) < want) {
        near = k;
        to = there;
      } else far = k;
    }
    const pixels = Math.hypot(to[0] - from[0], to[1] - from[1]);
    if (Math.abs(pixels - want) > 1) throw new Error(`a pull of ${want.toFixed(0)} px does not fit the view (${pixels.toFixed(0)} px)`);
    return { from, to, pixels };
  }, { direction, strength });
}

/** The card after a hole, shown with its buttons (the rest of the chrome stays hidden). */
const SHOW_HOLE_CARD = '#actions, #hole-card, #hole-card * { visibility: visible !important; } #actions > :not(#hole-card) { visibility: hidden !important; }';

const GOLF_SHOTS = {
  /** The Loop's outline on the floor, put down on the third beat, the hole rising out of the floor; the view comes down behind the tee. */
  async 'golf-place'(browser, stills) {
    const { context, page } = await openFeltway(browser, { place: false });
    const settled = [GOLF_FROM[0] + 0.05, GOLF_FROM[1] - 0.05, GOLF_FROM[2] - 0.04];
    const behind = [-1.62, -0.74, 0.88];
    const look = [GOLF_AT[0], GOLF_AT[1], GOLF_AT[2] - 0.1];
    const view = (t) => {
      const s = easeInOut((t - 1.6) / 2.4);
      const eye = lerp3(lerp3(GOLF_FROM, settled, Math.min(1, t / 1.6)), behind, s);
      return aim(eye, lerp3(GOLF_AT, look, s));
    };
    await runFrames(page, 10, () => setView(page, view(0)));
    await film(page, {
      name: 'golf-place',
      seconds: 4.5,
      view,
      actions: [{ at: 1.0, run: () => press(page, 'place-btn') }],
      stills: stills && [0.3, 0.9, 1.3, 1.7, 2.5, 3.5, 4.3],
      note: { page: 'golf-demo.html?tracking=preview&hole=8', at: GOLF_AT, placedAt: 1.0 },
    });
    console.log(`  golf-place: ${JSON.stringify(await golfNow(page))}`);
    await context.close();
  },

  /**
   * Behind the ball: a finger presses it and pulls back, holds, and lets go;
   * the ball runs up the funnel, round the loop and into the cup, and the
   * card says a hole in one. The cut starts the clip so that the ball drops
   * on the downbeat ten seconds into the video (`holedAt` in its note).
   */
  async 'golf-putt'(browser, stills) {
    const { context, page } = await openFeltway(browser);
    await page.addStyleTag({ content: SHOW_HOLE_CARD });
    const tee = await holePoint(page, [0, 0.02, 0]);
    const cup = await holePoint(page, [0.08, 0.02, -1.8]);
    // Low behind the tee for the pull, held still while the finger is down;
    // then up and along beside the hole as the ball runs, ending over the cup.
    // The ball low in the picture with the finger below it, the loop above
    // (the cut shows the lower four fifths of the picture, the words at the top).
    const pullEye = [tee[0] + 0.02, tee[1] + 0.53, tee[2] + 0.85];
    const pullLook = await holePoint(page, [0, 0, -0.64]);
    const endEye = [cup[0] + 0.32, cup[1] + 0.62, cup[2] + 0.72];
    // Let go here, the ball drops about 1.33 s later: just after 6 s, which
    // the cut puts on 10 s (puttIn in edit.mjs).
    const RELEASE = 4.7;
    const view = (t) => {
      if (t < RELEASE) {
        const s = easeInOut(t / 1.4);
        return aim([pullEye[0], pullEye[1] + 0.06 * (1 - s), pullEye[2] + 0.1 * (1 - s)], pullLook);
      }
      const s = easeInOut((t - RELEASE) / 2.4);
      return aim(lerp3(pullEye, endEye, s), lerp3(pullLook, cup, s));
    };
    await runFrames(page, 6, () => setView(page, view(0)));
    await runFrames(page, 50, () => setView(page, view(1.4)));
    const { from, to } = await pullFor(page, LOOP_ACE.direction, LOOP_ACE.strength);
    await runFrames(page, 4, () => setView(page, view(0)));
    let releasedAt = null;
    let holedAt = null;
    const actions = [
      // Down on the ball, pulled back over a second, held, let go.
      ...gesture(page, 1.9, RELEASE, (s) => { const k = easeInOut(Math.min(1, s / 0.45)); return [[lerp(from[0], to[0], k), lerp(from[1], to[1], k)]]; }, (s) => s),
    ];
    for (let i = 0; i < 9 * FPS; i += 1) {
      actions.push({
        at: i / FPS,
        run: async (page, t) => {
          const { strokes, holed } = await page.evaluate(() => window.quarDemo.game.state());
          // Read before this frame is drawn: what is seen in it happened in the frame before.
          // The pull lets go in an action before these, so it is read in its own frame.
          if (releasedAt === null && strokes > 0) releasedAt = t;
          if (holedAt === null && holed) holedAt = t - 1 / FPS;
        },
      });
    }
    await film(page, {
      name: 'golf-putt',
      seconds: 9,
      view,
      actions,
      stills: stills && [0.5, 1.8, 2.6, 3.6, 4.6, 4.9, 5.2, 5.5, 5.8, 6.2, 7.0, 8.0, 8.9],
      note: { page: 'golf-demo.html?tracking=preview&hole=8', at: GOLF_AT, putt: LOOP_ACE },
    });
    const now = await golfNow(page);
    console.log(`  golf-putt: let go at ${releasedAt?.toFixed(3)} s, into the cup at ${holedAt?.toFixed(3)} s; ${JSON.stringify(now)}`);
    if (holedAt === null || now.strokes !== 1) throw new Error('the putt was not a hole in one');
    const notes = path.join(SHOTS_FOLDER, 'golf-putt.json');
    if (!stills) fs.writeFileSync(notes, JSON.stringify({ ...JSON.parse(fs.readFileSync(notes, 'utf8')), releasedAt, holedAt }, null, 2));
    await context.close();
  },

  /**
   * The Loop holed in one (putted through the page, off camera), its card;
   * a finger presses Next hole on the third beat, the Loop sinks into the
   * floor and the Hilltop rises where it stood.
   */
  async 'golf-next'(browser, stills) {
    const { context, page } = await openFeltway(browser);
    await page.addStyleTag({ content: SHOW_HOLE_CARD });
    // From behind the tee and well above it, the whole hole upright in the
    // picture (the cut shows its lower four fifths, the card at the foot).
    const middle = await holePoint(page, [0.05, 0, -1.0]);
    const look = await holePoint(page, [0.05, 0, -1.25]);
    const eye = [middle[0] + 0.2, middle[1] + 1.15, middle[2] + 1.45];
    const view = (t) => aim([eye[0] - 0.06 * easeInOut(t / 4.5), eye[1] - 0.05 * easeInOut(t / 4.5), eye[2] - 0.1 * easeInOut(t / 4.5)], look);
    await runFrames(page, 4, () => setView(page, view(0)));
    await page.evaluate(({ direction, strength }) => window.quarDemo.putt(direction, strength), LOOP_ACE);
    await until(page, () => Boolean(window.quarDemo.golfNow().card), { what: 'the card', frames: 2 });
    await runFrames(page, 20, () => setView(page, view(0)));
    const next = await middleOf(page, 'next-btn');
    await film(page, {
      name: 'golf-next',
      seconds: 4.5,
      view,
      actions: [
        { at: 0.43, run: () => fingertips(page, [next]) },
        { at: 0.6, run: () => press(page, 'next-btn') },
        { at: 0.77, run: () => fingertips(page, []) },
      ],
      stills: stills && [0.2, 0.7, 1.0, 1.3, 1.6, 1.9, 2.4, 3.2, 4.3],
      note: { page: 'golf-demo.html?tracking=preview&hole=8', at: GOLF_AT, next: 0.6 },
    });
    console.log(`  golf-next: ${JSON.stringify(await golfNow(page))}`);
    await context.close();
  },

  /**
   * The Windmill: walked round from in front of it to its side while a
   * putt (on the second beat) goes up to its door. The strength is chosen
   * in the page from the game as it stands, trying each on a copy of it
   * stepped as the page's clock steps it, so that the ball goes through.
   */
  async 'golf-round'(browser, stills) {
    const { context, page } = await openFeltway(browser, { hole: 7 });
    // From in front of it round to its right (the open floor towards the
    // table), high enough to see over its roof to the cup as the ball comes.
    const mill = await holePoint(page, [0, 0.05, -1.35]);
    const radius = 1.6;
    const height = 1.0;
    const at = (degrees) => {
      const a = (degrees * Math.PI) / 180;
      return [mill[0] + radius * Math.sin(a), mill[1] + height, mill[2] + radius * Math.cos(a)];
    };
    const view = (t) => aim(at(20 + 45 * easeInOut(t / 4.5)), mill);
    await runFrames(page, 30, () => setView(page, view(0)));
    const PUTT_AT = 0.5;
    const putt = async () => {
      const chosen = await page.evaluate(async ({ frames }) => {
        const { Golf } = await import('./assets/quar-golf-game.js');
        const { game } = window.quarDemo;
        const tries = [];
        for (let strength = 0.56; strength <= 0.9; strength += 0.01) {
          const trial = new Golf({ hole: game.hole.index });
          trial.time = game.time;
          trial.putt([0, -1], strength);
          let holed = false;
          for (let i = 0; i < 120 && !holed; i += 1) {
            trial.step(frames[i % frames.length]);
            holed = trial.take().some((event) => event.type === 'holed');
          }
          if (holed) tries.push(+strength.toFixed(2));
        }
        const strength = tries.length ? tries[Math.floor(tries.length / 2)] : 0.66;
        window.quarDemo.putt([0, -1], strength);
        return { strength, holing: tries };
      }, { frames: [0.033, 0.033, 0.034] });
      console.log(`  golf-round: putted as hard as ${chosen.strength} (holed in trials at ${chosen.holing.join(', ') || 'none'})`);
    };
    await film(page, {
      name: 'golf-round',
      seconds: 4.5,
      view,
      actions: [{ at: PUTT_AT, run: putt }],
      stills: stills && [0.2, 0.7, 0.9, 1.1, 1.3, 1.5, 1.7, 1.9, 2.2, 2.6, 3.4, 4.3],
      note: { page: 'golf-demo.html?tracking=preview&hole=7', at: GOLF_AT, putt: PUTT_AT },
    });
    console.log(`  golf-round: ${JSON.stringify(await golfNow(page))}`);
    await context.close();
  },
};

Object.assign(SHOTS, GOLF_SHOTS);

// -------------------------------------------------------------- the bees

/**
 * Where the bees' wall is opened, as the site test opens it: the made-up
 * room's back wall, 1.4 m to the right of its middle at eye height, from
 * 1.2 m in front of it. The hive's axes then run as the room's (across +x,
 * up +y, out of the wall +z).
 */
const BEE_WALL = [1.4, 0, -4.5];
const BEE_FROM = [1.4, 0, -3.3];
/** A point of the hive (its own axes, metres) in the room. */
const beeAt = ([x, y, z]) => [BEE_WALL[0] + x, BEE_WALL[1] + y, BEE_WALL[2] + z];

/**
 * Helpers put in the bees' page: where a bee is seen on the page and where
 * a tap there chooses her; and foragers sent out of the hole past the eye,
 * each on a flight of the shot's own (`Colony.takeOff`'s lift off the comb
 * and out of the hole, then past the eye on one side and away), chosen
 * ahead with how long after take-off she passes the eye, flown as
 * `Colony.fly` flies her (slow by the comb, quicker out in the room).
 */
function beeHelpers(page) {
  return page.evaluate(async () => {
    const demo = window.quarDemo;
    // Path holds no state of the colony's, so a copy of its module does as well as the page's.
    const { Path } = await import(new URL('assets/quar-bees-life.js', document.baseURI).href);
    const smooth = (x) => {
      const t = Math.max(0, Math.min(1, x));
      return t * t * (3 - 2 * t);
    };
    const toHive = (world) => {
      const { hive, THREE } = demo;
      return hive.lineInHive(new THREE.Vector3(...world), new THREE.Vector3(0, 0, -1)).origin;
    };
    const stage = () => demo.session.stage.getBoundingClientRect();
    const pickAt = (fx, fy) => {
      const { hive, session, colony, THREE } = demo;
      const sight = session.lineOfSight(fx, fy);
      const line = hive.lineInHive(new THREE.Vector3(...sight.origin), new THREE.Vector3(...sight.direction));
      return colony.pick(line.origin, line.direction);
    };
    // Out of the hole and up in front of the eye, where she swings to and
    // fro against the plaster above the hole as a forager on her orientation
    // flight does (`swings`: each [aside, up, short of the eye], metres from
    // the eye), then past the eye on `side` (1 its right, -1 its left) and
    // away behind it. The colony keeps her 0.3 m from the eye
    // (`KEEP_FROM_EYE`) and sets her pace.
    const pathFor = (bee, eye, { swings, side }) => {
      const { colony } = demo;
      const start = [bee.x, bee.y, colony.combs[bee.comb].face + 0.003];
      const exit = colony.holePoint(bee.x, bee.y);
      const last = swings[swings.length - 1];
      return [
        start, [start[0], start[1] + 0.004, start[2] + 0.012], [exit[0], exit[1], -0.012], [exit[0] * 0.8, exit[1] * 0.8 + 0.02, 0.1],
        ...swings.map(([x, y, back]) => [eye[0] + x, eye[1] + y, eye[2] - back]),
        [eye[0] + side * 0.24, eye[1] + last[1] * 0.6, eye[2] - 0.02],
        [eye[0] + side * 0.9, eye[1] + 0.5, eye[2] + 1.5],
        [eye[0] + side * 1.6, eye[1] + 0.9, eye[2] + 3.0],
      ];
    };
    // How long after take-off she passes the eye (comes level with it, 5 cm
    // short), flown as `Colony.fly` flies her: slow by the comb, quicker out
    // in the room.
    const leadOf = (points, eye) => {
      const path = new Path(points);
      let s = 0;
      let t = 0;
      for (;;) {
        const p = path.at(s).position;
        if (p[2] >= eye[2] - 0.05 || s >= path.length) return t;
        s += (0.16 + 0.69 * smooth((Math.hypot(p[0], p[1], Math.max(0, p[2])) - 0.06) / 0.5)) / 30;
        t += 1 / 30;
      }
    };
    const planned = new Set();
    window.__bees = {
      /** Where a point of the hive is seen on the page, in CSS pixels. */
      onPage(local) {
        const { hive, session } = demo;
        const seen = session.seenAt(hive.toWorld(local).toArray());
        const r = stage();
        return seen && [r.left + seen[0] * r.width, r.top + seen[1] * r.height];
      },
      /** A point of the page a tap at which chooses the bee `id` (her middle, or near it), or null. */
      tapOn(id) {
        const { colony } = demo;
        const bee = colony.bees.find((b) => b.id === id);
        const at = this.onPage(colony.pose(bee).position);
        if (!at) return null;
        const r = stage();
        for (const radius of [0, 3, 6, 9, 12, 15]) {
          for (let k = 0; k < (radius ? 12 : 1); k += 1) {
            const x = at[0] + radius * Math.cos((k * Math.PI) / 6);
            const y = at[1] + radius * Math.sin((k * Math.PI) / 6);
            const met = pickAt((x - r.left) / r.width, (y - r.top) / r.height);
            if (met && met.bee.id === id) return [x, y];
          }
        }
        return null;
      },
      /** A bee of `caste` on the front comb, seen through the hole from the eye as it is and choosable by a tap, nearest `near` (the hive's axes). */
      seenBee(caste, near) {
        const { colony, hive, camera } = demo;
        const eye = hive.eyeIn(camera);
        const r = stage();
        return colony.bees
          .filter((b) => b.caste === caste && b.comb === 0 && !b.flight && !b.away)
          .map((b) => ({ bee: b, at: colony.pose(b).position }))
          .filter(({ at }) => colony.seen(at, eye))
          .sort((a, b) => Math.hypot(a.at[0] - near[0], a.at[1] - near[1]) - Math.hypot(b.at[0] - near[0], b.at[1] - near[1]))
          .map(({ bee, at }) => ({ id: bee.id, at, tap: this.tapOn(bee.id) }))
          .find(({ tap }) => tap && tap[0] > r.left + 0.15 * r.width && tap[0] < r.right - 0.15 * r.width) || null;
      },
      /** A worker to send out past the eye (where the eye will be then, in the room) by `swings` and `side`: her number and how long she takes to pass. She is one near the comb's edge below her first swing. */
      plan({ eye, swings, side }) {
        const { colony } = demo;
        const at = toHive(eye);
        const [x, y] = swings[0];
        const aside = Math.hypot(x, y) || 1;
        const from = [(0.13 * x) / aside, (0.16 * y) / aside];
        const retinue = new Set(colony.retinue);
        const bee = colony.bees
          .filter((b) => b.caste === 'worker' && b.comb === 0 && !b.flight && !b.away && b.job !== 'emerge' && !retinue.has(b) && !planned.has(b.id))
          .sort((a, b) => Math.hypot(a.x - from[0], a.y - from[1]) - Math.hypot(b.x - from[0], b.y - from[1]))[0];
        planned.add(bee.id);
        return { id: bee.id, lead: leadOf(pathFor(bee, at, { swings, side }), at) };
      },
      /** Send the worker planned out of the hole, past the eye. */
      launch({ id, eye, swings, side }) {
        const { colony } = demo;
        const bee = colony.bees.find((b) => b.id === id);
        if (bee.flight || bee.away) return false;
        const points = pathFor(bee, toHive(eye), { swings, side });
        colony.takeOff(bee, 'forage');
        bee.flight.path = new Path(points);
        return true;
      },
      /** How far each bee named is short of the eye (along out of the wall, metres; null where she is not flying out). */
      shortOfEye(ids) {
        const { colony, hive, camera } = demo;
        const eye = hive.eyeIn(camera);
        return ids.map((id) => {
          const bee = colony.bees.find((b) => b.id === id);
          if (!bee || !bee.flight) return null;
          return eye[2] - colony.pose(bee).position[2];
        });
      },
    };
  });
}

/** The bees' page opened in the made-up room (seed 3, in full), the wall opened unless `open` is false. */
async function openBees(browser, { open = true, from = BEE_FROM } = {}) {
  const { context, page } = await openRoom(browser, 'bee-hive.html', '&seed=3&detail=full');
  await runFrames(page, 20, () => setView(page, aim(from, BEE_WALL)));
  await until(page, () => !document.getElementById('place-btn').disabled, { what: 'the wall under the outline', tries: 600 });
  await beeHelpers(page);
  if (open) {
    await press(page, 'place-btn');
    await until(page, () => window.quarDemo.beesNow().placed, { what: 'the wall opened' });
  }
  return { context, page };
}

/** The colony as it stands, for the shots' notes. */
function beesNow(page) {
  return page.evaluate(() => {
    const now = window.quarDemo.beesNow();
    return { placed: now.placed, root: now.root.map((v) => +v.toFixed(3)), scale: now.scale, card: now.card, found: now.found, chosen: now.drawn.chosen, closeUp: Boolean(now.drawn.closeUp) };
  });
}

/**
 * Foragers sent out past the eye at the times given (seconds into the
 * shot), each `{ at, swings, side }` (`pathFor`), the view as `view(t)` has it: the
 * film's actions that launch them (each her lead earlier), and a watch
 * that notes when each passed the eye.
 */
async function foragersOut(page, view, passes) {
  const plans = [];
  for (const pass of passes) {
    const eye = view(pass.at).position;
    plans.push({ ...pass, eye, ...await page.evaluate((p) => window.__bees.plan(p), { eye, swings: pass.swings, side: pass.side }) });
  }
  const passed = plans.map(() => null);
  const actions = plans.map((plan) => ({
    at: Math.max(0, Math.round((plan.at - plan.lead) * FPS) / FPS),
    run: async () => {
      if (!await page.evaluate((p) => window.__bees.launch(p), plan)) console.log(`  a forager (${plan.id}) could not take off`);
    },
  }));
  return { plans, passed, actions, watch: async (t) => {
    const short = await page.evaluate((ids) => window.__bees.shortOfEye(ids), plans.map((plan) => plan.id));
    // QUAR_BEE_TRACE=1: where each forager is, in the hive's axes and on the page, frame by frame.
    if (process.env.QUAR_BEE_TRACE) {
      const where = await page.evaluate((ids) => ids.map((id) => {
        const { colony } = window.quarDemo;
        const bee = colony.bees.find((b) => b.id === id);
        if (!bee?.flight) return null;
        const p = colony.pose(bee).position;
        return { p: p.map((v) => +v.toFixed(3)), page: window.__bees.onPage(p)?.map(Math.round) };
      }), plans.map((plan) => plan.id));
      console.log(`    ${t.toFixed(2)} ${JSON.stringify(where)}`);
    }
    short.forEach((d, i) => {
      if (passed[i] === null && d !== null && d <= 0.05) passed[i] = t - 1 / FPS;
    });
  } };
}

/** The page's own cards in view: the search's clock, the queen found, a bee's card (the cut's words at the top). */
const SHOW_BEE_CARDS = '#actions, #clock, #found-card, #found-card *, #card, #card * { visibility: visible !important; } #actions > :not(#clock):not(#found-card):not(#card) { visibility: hidden !important; }';

const BEE_SHOTS = {
  /** The outline of a hole on the wall, opened on the third beat, and the view coming in close to it. */
  async 'bees-open'(browser, stills) {
    const { context, page } = await openBees(browser, { open: false });
    const near = [BEE_WALL[0] - 0.02, BEE_WALL[1] - 0.03, BEE_WALL[2] + 0.68];
    const view = (t) => {
      const s = easeInOut((t - 1.4) / 2.9);
      return aim(lerp3([BEE_FROM[0] + 0.03 * Math.min(1, t / 1.4), BEE_FROM[1], BEE_FROM[2]], near, s), lerp3(BEE_WALL, beeAt([-0.01, -0.04, -0.06]), s));
    };
    await runFrames(page, 10, () => setView(page, view(0)));
    await film(page, {
      name: 'bees-open',
      seconds: 4.5,
      view,
      actions: [{ at: 1.0, run: () => press(page, 'place-btn') }],
      stills: stills && [0.3, 0.9, 1.1, 1.6, 2.4, 3.2, 4.3],
      note: { page: 'bee-hive.html?tracking=preview&seed=3&detail=full', wall: BEE_WALL, openedAt: 1.0 },
    });
    console.log(`  bees-open: ${JSON.stringify(await beesNow(page))}`);
    await context.close();
  },

  /**
   * Close on the front comb, its cells and the bees on it, drawing back as
   * a forager lifts off its top and flies out over the plaster past the
   * camera (past it 2.7 s in, which the cut puts on 6.2 s: `BEES.life`).
   */
  async 'bees-life'(browser, stills) {
    const { context, page } = await openBees(browser);
    // Close on the comb, then drawing back, still by 2 s, as the forager
    // comes out, so that she swings against the plaster above the hole where
    // her flight puts her (nearer while the eye still moved, she swung at the
    // top of the picture).
    const view = (t) => {
      const s = easeInOut(t / 2.0);
      return aim(lerp3(beeAt([-0.05, -0.01, 0.4]), beeAt([0.0, -0.02, 0.8]), s), lerp3(beeAt([-0.02, -0.03, -0.05]), beeAt([0.0, 0.0, -0.05]), s));
    };
    await runFrames(page, 30 * 2, () => setView(page, view(0)));
    const out = await foragersOut(page, view, [
      { at: 2.7, side: 1, swings: [[-0.03, 0.2, 0.52], [0.07, 0.17, 0.4], [-0.07, 0.15, 0.35], [0.05, 0.13, 0.31]] },
    ]);
    const actions = [...out.actions];
    for (let i = 0; i < 6.5 * FPS; i += 1) actions.push({ at: i / FPS, run: (page, t) => out.watch(t) });
    await film(page, {
      name: 'bees-life',
      seconds: 6.5,
      view,
      actions,
      stills: stills && [0.5, 1.5, 2.2, 2.5, 2.7, 2.9, 3.4, 4.5, 6.3],
      note: { page: 'bee-hive.html?tracking=preview&seed=3&detail=full', wall: BEE_WALL, foragers: out.plans },
    });
    console.log(`  bees-life: the forager past the eye at ${out.passed[0]?.toFixed(3)} s (planned 2.7)`);
    if (out.passed[0] === null) throw new Error('the forager never passed the eye');
    const notes = path.join(SHOTS_FOLDER, 'bees-life.json');
    if (!stills) fs.writeFileSync(notes, JSON.stringify({ ...JSON.parse(fs.readFileSync(notes, 'utf8')), passedAt: out.passed[0] }, null, 2));
    await context.close();
  },

  /**
   * Find the queen: the search begun at the start, the view looking over
   * the brood to where she is; a finger taps her two seconds in (the cut
   * puts the card's chime on 10 s: `queenIn`), and she is shown close up.
   */
  async 'bees-queen'(browser, stills) {
    const { context, page } = await openBees(browser);
    await page.addStyleTag({ content: SHOW_BEE_CARDS });
    const brood = beeAt([-0.01, -0.03, -0.05]);
    const from = beeAt([0.0, -0.01, 0.5]);
    let queen = null;
    const view = (t) => {
      if (!queen) return aim(from, brood);
      const s = easeInOut((t - 0.25) / 1.4);
      const look = lerp3(brood, queen, s);
      const eye = lerp3(from, [queen[0] * 0.6 + from[0] * 0.4, queen[1] * 0.6 + from[1] * 0.4, from[2] - 0.06], s);
      const drift = easeInOut((t - 2.4) / 2.6);
      return aim([eye[0] + 0.03 * drift, eye[1] + 0.015 * drift, eye[2] + 0.04 * drift], look);
    };
    await runFrames(page, 30 * 2, () => setView(page, view(0)));
    let tap = null;
    let foundAt = null;
    const actions = [
      {
        at: 0,
        run: async () => {
          await page.evaluate(() => window.quarDemo.startSearch());
          const local = await page.evaluate(() => window.quarDemo.colony.pose(window.quarDemo.colony.queen).position);
          queen = beeAt(local);
        },
      },
      {
        at: 1.8,
        run: async () => {
          tap = await page.evaluate(() => window.__bees.tapOn(window.quarDemo.colony.queen.id));
          if (!tap) throw new Error('the queen cannot be tapped from here');
          await touches(page, 'pointerdown', [tap]);
        },
      },
      { at: 2.0, run: () => touches(page, 'pointerup', [tap]) },
    ];
    for (let i = 0; i < 6.5 * FPS; i += 1) {
      actions.push({
        at: i / FPS,
        run: async (page, t) => {
          if (foundAt === null && await page.evaluate(() => Boolean(window.quarDemo.beesNow().found))) foundAt = t - 1 / FPS;
        },
      });
    }
    await film(page, {
      name: 'bees-queen',
      seconds: 6.5,
      view,
      actions,
      stills: stills && [0.2, 1.0, 1.8, 2.0, 2.2, 2.6, 3.4, 4.5, 6.3],
      note: { page: 'bee-hive.html?tracking=preview&seed=3&detail=full', wall: BEE_WALL, tapped: 2.0 },
    });
    const now = await beesNow(page);
    console.log(`  bees-queen: tapped at ${JSON.stringify(tap)}, found at ${foundAt?.toFixed(3)} s; ${JSON.stringify(now)}`);
    if (foundAt === null) throw new Error('the queen was not found');
    const notes = path.join(SHOTS_FOLDER, 'bees-queen.json');
    if (!stills) fs.writeFileSync(notes, JSON.stringify({ ...JSON.parse(fs.readFileSync(notes, 'utf8')), foundAt, queen }, null, 2));
    await context.close();
  },

  /** A drone on the comb tapped half a second in (12.5 s in the cut), and shown close up, turning. */
  async 'bees-drone'(browser, stills) {
    const { context, page } = await openBees(browser);
    await page.addStyleTag({ content: SHOW_BEE_CARDS });
    // Drones keep to the lower right of the front comb, where their cells are.
    const toward = [0.09, -0.12, -0.05];
    const from = beeAt([0.05, -0.06, 0.45]);
    await runFrames(page, 30 * 2, () => setView(page, aim(from, beeAt(toward))));
    const drone = await page.evaluate((near) => window.__bees.seenBee('drone', near), toward);
    if (!drone) throw new Error('no drone can be tapped from here');
    const look = beeAt(drone.at);
    const view = (t) => {
      const s = easeInOut((t - 0.8) / 3.6);
      return aim([from[0] - 0.04 * s, from[1] + 0.02 * s, from[2] + 0.05 * s], lerp3(look, beeAt([drone.at[0] - 0.02, drone.at[1] + 0.03, drone.at[2]]), s));
    };
    await runFrames(page, 10, () => setView(page, view(0)));
    let tap = null;
    let chosenAt = null;
    const actions = [
      {
        at: 0.3,
        run: async () => {
          tap = await page.evaluate((id) => window.__bees.tapOn(id), drone.id);
          if (!tap) throw new Error('the drone walked out from under the finger');
          await touches(page, 'pointerdown', [tap]);
        },
      },
      { at: 0.5, run: () => touches(page, 'pointerup', [tap]) },
    ];
    for (let i = 0; i < 4.5 * FPS; i += 1) {
      actions.push({
        at: i / FPS,
        run: async (page, t) => {
          if (chosenAt === null && await page.evaluate(() => window.quarDemo.beesNow().drawn.chosen !== null)) chosenAt = t - 1 / FPS;
        },
      });
    }
    await film(page, {
      name: 'bees-drone',
      seconds: 4.5,
      view,
      actions,
      stills: stills && [0.2, 0.45, 0.6, 1.0, 1.8, 2.8, 4.3],
      note: { page: 'bee-hive.html?tracking=preview&seed=3&detail=full', wall: BEE_WALL, drone: drone.id, tapped: 0.5 },
    });
    const now = await beesNow(page);
    console.log(`  bees-drone: drone ${drone.id} tapped at ${JSON.stringify(tap)}, chosen at ${chosenAt?.toFixed(3)} s; ${JSON.stringify(now)}`);
    if (now.chosen !== drone.id) throw new Error(`bee ${now.chosen} was chosen, not the drone (${drone.id})`);
    await context.close();
  },

  /**
   * Foragers out of the hole one after another, each past the camera on
   * one side or the other, past it 2.8, 3.4, 4.0, 4.6 and 5.2 s in (the cut
   * starts the clip 2.5 s in: 16.3 to 18.7 s, where the music buzzes).
   */
  async 'bees-out'(browser, stills) {
    const { context, page } = await openBees(browser);
    const view = move(beeAt([0.04, -0.06, 0.85]), beeAt([0.08, -0.08, 0.95]), beeAt([0.0, -0.01, -0.04]), beeAt([0.0, 0.01, -0.04]), 7.0, (s) => s);
    await runFrames(page, 30 * 2, () => setView(page, view(0)));
    const out = await foragersOut(page, view, [
      { at: 2.8, side: -1, swings: [[-0.08, 0.24, 0.5], [0.04, 0.19, 0.38]] },
      { at: 3.4, side: 1, swings: [[0.09, 0.22, 0.48], [-0.03, 0.17, 0.36]] },
      { at: 4.0, side: -1, swings: [[-0.02, 0.26, 0.55], [0.07, 0.2, 0.4], [-0.05, 0.16, 0.33]] },
      { at: 4.6, side: 1, swings: [[0.06, 0.23, 0.5], [-0.06, 0.18, 0.37]] },
      { at: 5.2, side: -1, swings: [[-0.08, 0.2, 0.45], [0.05, 0.16, 0.34]] },
    ]);
    const actions = [...out.actions];
    for (let i = 0; i < 7.0 * FPS; i += 1) actions.push({ at: i / FPS, run: (page, t) => out.watch(t) });
    await film(page, {
      name: 'bees-out',
      seconds: 7.0,
      view,
      actions,
      stills: stills && [2.5, 2.7, 3.1, 3.3, 3.7, 3.9, 4.4, 4.9, 5.1],
      note: { page: 'bee-hive.html?tracking=preview&seed=3&detail=full', wall: BEE_WALL, foragers: out.plans },
    });
    console.log(`  bees-out: past the eye at ${out.passed.map((t) => t?.toFixed(2)).join(', ')} s (planned ${out.plans.map((p) => p.at).join(', ')})`);
    await context.close();
  },
};

Object.assign(SHOTS, BEE_SHOTS);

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

// -------------------------------------------------------------- Brookboard

/** Where the eye stands as the board is put down on the table, and where it looks. */
const BROOK_FROM = [0, -0.12, -0.55];
const BROOK_AT = [0, -0.75, -1.55];

/**
 * Brookboard opened in the made-up room and (unless `place` is false) put
 * down on the table. `at` is then a place on the board, in its own axes
 * (across, up from the table, out of it), in the room.
 */
async function openBrook(browser, { place = true } = {}) {
  const { context, page } = await openRoom(browser, 'brookboard.html', '&detail=full');
  // The sheets lie over the view; the water drawn finer, for the close shots.
  await page.addStyleTag({ content: '.sheet { display: none !important; }' });
  await page.evaluate(() => {
    const { view } = window.quarDemo;
    view.field.setSize(Math.round(view.fieldSize[0] * 150), Math.round(view.fieldSize[1] * 150));
  });
  await runFrames(page, 20, () => setView(page, aim(BROOK_FROM, BROOK_AT)));
  await until(page, () => !document.getElementById('place-btn').disabled, { what: 'the table under the outline', tries: 600 });
  let root = null;
  const at = (across, up, out) => [root[0] + across, root[1] + up, root[2] + out];
  const put = async () => {
    await press(page, 'place-btn');
    root = await page.evaluate(() => window.quarDemo.brookboardNow().root);
  };
  if (place) await put();
  else root = await page.evaluate(() => window.quarDemo.brookboardNow().ring);
  return { context, page, at, put };
}

/** A level set up with its pieces, the water let run for so many seconds before the shot. */
async function brookLevel(page, level, pieces, seconds, view) {
  await page.evaluate(([level, pieces]) => {
    const { game, loadLevel, openTap } = window.quarDemo;
    loadLevel(level - 1);
    for (const piece of pieces) if (!game.set(...piece)) throw new Error(`could not set ${piece}`);
    openTap();
  }, [level, pieces]);
  await runFrames(page, Math.round(seconds * FPS), () => setView(page, view(0)));
}

const brookNow = (page) => page.evaluate(() => {
  const { game, level } = window.quarDemo.brookboardNow();
  return { level, running: game.running, caught: game.caught, open: game.open, lost: game.lost };
});

const BROOK_SHOTS = {
  /** The outline on the table, the board put down a second in, the view coming in to it. */
  async 'brook-place'(browser, stills) {
    const { context, page, at, put } = await openBrook(browser, { place: false });
    const far = [0.10, 0.02, -0.30];
    const view = (t) => {
      const s = easeInOut((t - 0.9) / 3.0);
      return aim(lerp3(far, at(0.02, 0.34, 0.82), s), lerp3(at(0, 0.12, 0), at(0, 0.27, 0), s));
    };
    await runFrames(page, 10, () => setView(page, view(0)));
    await film(page, {
      name: 'brook-place',
      seconds: 4.5,
      view,
      actions: [{ at: 1.0, run: put }],
      stills: stills && [0.3, 0.9, 1.2, 2.2, 3.9],
      note: { page: 'brookboard.html?tracking=preview&detail=full', placedAt: 1.0 },
    });
    await context.close();
  },

  /** Level 1 played: a finger sets two chutes, and the tap is opened so that the glass is full to its mark 6 s in. */
  async 'brook-play'(browser, stills) {
    const { context, page, at } = await openBrook(browser);
    const view = (t) => {
      const s = easeInOut((t - 2.6) / 4.6);
      return aim(lerp3(at(0.02, 0.34, 0.82), at(0.10, 0.25, 0.66), s), lerp3(at(0, 0.27, 0), at(0.035, 0.19, 0), s));
    };
    await runFrames(page, 10, () => setView(page, view(0)));
    const cell = (c, r) => page.evaluate(([c, r]) => {
      const { view, session } = window.quarDemo;
      const seen = session.seenAt(view.toWorld(view.middle(c, r)).toArray());
      const stage = session.stage.getBoundingClientRect();
      return [stage.left + seen[0] * stage.width, stage.top + seen[1] * stage.height];
    }, [c, r]);
    const tap = (seconds, c, r) => {
      let where = null;
      return [
        { at: seconds - 0.16, run: async () => { where = await cell(c, r); await touches(page, 'pointerdown', [where]); } },
        { at: seconds, run: () => touches(page, 'pointerup', [where]) },
      ];
    };
    let rightAt = null;
    const actions = [...tap(0.5, 2, 1), ...tap(1.2, 3, 3), { at: 1.93, run: () => press(page, 'tap-btn') }];
    for (let i = 0; i < 8.5 * FPS; i += 1) {
      actions.push({ at: i / FPS, run: async (page, t) => { if (rightAt === null && (await brookNow(page)).caught[0][0] >= 40) rightAt = t - 1 / FPS; } });
    }
    await film(page, {
      name: 'brook-play',
      seconds: 8.5,
      view,
      actions,
      stills: stills && [0.4, 0.9, 1.6, 2.6, 4.0, 6.0, 7.9],
      note: { page: 'brookboard.html?tracking=preview&detail=full', set: [0.5, 1.2], opened: 1.93 },
    });
    console.log(`  brook-play: the glass at its mark at ${rightAt?.toFixed(3)} s (wanted 6.0); ${JSON.stringify(await brookNow(page))}`);
    if (rightAt === null) throw new Error('the glass was never filled to its mark');
    await context.close();
  },

  /** Level 9: the bucket tips 1.57 s in, its rush turns the heavy wheel, and the gate opens 2 s in. */
  async 'brook-gate'(browser, stills) {
    const { context, page, at } = await openBrook(browser);
    const view = (t) => aim(lerp3(at(-0.08, 0.36, 0.76), at(0.08, 0.27, 0.74), easeInOut(t / 4.2)), lerp3(at(-0.005, 0.27, 0), at(0.01, 0.23, 0), easeInOut(t / 4.2)));
    await brookLevel(page, 9, [['chute', 3, 0, 1], ['split', 4, 1, 1], ['chute', 3, 2, -1], ['chute', 5, 2, 1], ['bucket', 2, 3, -1], ['chute', 1, 5, -1]], 2.13, view);
    let openAt = null;
    const actions = [];
    for (let i = 0; i < 4.5 * FPS; i += 1) actions.push({ at: i / FPS, run: async (page, t) => { if (openAt === null && (await brookNow(page)).open.length) openAt = t - 1 / FPS; } });
    await film(page, {
      name: 'brook-gate',
      seconds: 4.5,
      view,
      actions,
      stills: stills && [0.2, 1.4, 1.8, 2.3, 3.2, 3.9],
      note: { page: 'brookboard.html?tracking=preview&detail=full&level=9' },
    });
    console.log(`  brook-gate: the gate open at ${openAt?.toFixed(3)} s (wanted 2.0)`);
    await context.close();
  },

  /** Level 10, close: blue and yellow through the gate, and green in the glass, seen from one side to the other. */
  async 'brook-green'(browser, stills) {
    const { context, page, at } = await openBrook(browser);
    const view = (t) => {
      const s = easeInOut((t - 0.6) / 3.5);
      return aim(lerp3(at(-0.04, 0.35, 0.68), at(0.20, 0.18, 0.40), s), lerp3(at(0.03, 0.28, 0), at(0.05, 0.125, 0.01), s));
    };
    await brookLevel(page, 10, [['chute', 1, 0, 1], ['chute', 5, 0, -1], ['split', 2, 1, 1], ['chute', 4, 1, -1], ['chute', 1, 2, -1], ['chute', 3, 2, 1]], 1.6, view);
    await film(page, {
      name: 'brook-green',
      seconds: 4.5,
      view,
      stills: stills && [0.1, 1.0, 1.8, 2.6, 3.3, 3.9],
      note: { page: 'brookboard.html?tracking=preview&detail=full&level=10' },
    });
    console.log(`  brook-green: ${JSON.stringify(await brookNow(page))}`);
    await context.close();
  },
};
Object.assign(SHOTS, BROOK_SHOTS);

// ---------------------------------------------------------------- Hoverlea

/** Where Hoverlea's pad is put down: the open floor to the right of the table. */
const FLY_PAD = [1.5, -1.5, -2.2];
/** A place in the pad's own axes (its front to the phone), in the room. */
const flyAt = (x, y, z) => [FLY_PAD[0] + x, FLY_PAD[1] + y, FLY_PAD[2] + z];

/**
 * Hoverlea opened in the made-up room with one of its aircraft and (unless
 * `place` is false) its pad put down, in free flight. From then on
 * `window.__fly(t, dt, craft, pilot)`, where there is one, holds the sticks
 * (or has the page's own pilot hold them) before each step, `t` counted from
 * `begin`; what it writes in `window.__marks` is when things happened.
 */
async function openHoverlea(browser, { craft, place = true, query = '' }) {
  const { context, page } = await openRoom(browser, 'hoverlea.html', `&seed=3&craft=${craft}${query}`);
  await page.addStyleTag({ content: '.sheet, .result { display: none !important; }' });
  const from = [FLY_PAD[0], -0.1, FLY_PAD[2] + 1.9];
  await runFrames(page, 20, () => setView(page, aim(from, FLY_PAD)));
  await until(page, () => !document.getElementById('place-btn').disabled, { what: 'the floor under the pad', tries: 600 });
  await page.evaluate(() => {
    const { craft, pilot } = window.quarDemo;
    const step = craft.step.bind(craft);
    window.__marks = {};
    window.__t = 0;
    craft.step = (dt) => {
      window.__t += dt;
      window.__fly?.(window.__t, dt, craft, pilot);
      step(dt);
    };
  });
  const put = async () => {
    await press(page, 'place-btn');
    await page.evaluate(() => window.quarDemo.take(null));
  };
  if (place) await put();
  /** Who flies it from here, with the wall on the right (3 m from the room's middle) to hit. */
  const fly = (plan) => page.evaluate(([plan, wall]) => {
    const { craft } = window.quarDemo;
    craft.field.set({ walls: [{ from: [wall, -5], to: [wall, 5], top: 2.6 }] });
    craft.field.set = () => {};
    // eslint-disable-next-line no-eval
    window.__fly = (0, eval)(`(${plan})`);
  }, [plan.toString(), 3 - FLY_PAD[0]]);
  /** In the air at once, hovering where it is put, so that a shot need not wait for it. */
  const aloft = (at) => page.evaluate((at) => {
    const { craft } = window.quarDemo;
    craft.start();
    craft.position = [...at];
    craft.phase = 'on';
    craft.grounded = false;
    if (craft.hover) craft.omega = craft.hover.omega;
    else craft.motors.fill(0.4);
  }, at);
  const begin = () => page.evaluate(() => { window.__t = 0; window.__marks = {}; });
  const marks = () => page.evaluate(() => window.__marks);
  return { context, page, put, fly, aloft, begin, marks };
}

/**
 * A view that turns after the aircraft a moment behind it: `eye(t, look)` and
 * `beside(t)`, what is added to where it looks, in the pad's own axes.
 */
function flyChase(page, { eye, beside = () => [0, 0, 0], lag = 0.2 }) {
  let look = null;
  return async (t) => {
    const at = await page.evaluate(() => [...window.quarDemo.craft.position]);
    const wanted = at.map((v, i) => v + beside(t)[i]);
    look = look ? lerp3(look, wanted, 1 - Math.exp(-1 / FPS / lag)) : wanted;
    return aim(flyAt(...eye(t, look)), flyAt(...look));
  };
}

/** What a shot found out about when things happened in it, for the cut (`hoverleaIns` and `mogsworthIns` in edit.mjs). */
function noteMarks(name, marks) {
  console.log(`  ${name}: ${JSON.stringify(marks)}`);
  const notes = path.join(SHOTS_FOLDER, `${name}.json`);
  if (fs.existsSync(notes)) fs.writeFileSync(notes, JSON.stringify({ ...JSON.parse(fs.readFileSync(notes, 'utf8')), marks }, null, 2));
}

const FLY_SHOTS = {
  /** The footprint on the floor, the pad put down a second in, the 5-inch quadcopter spun up at 1.9 s and away. */
  async 'fly-place'(browser, stills) {
    const { context, page, put, fly, begin } = await openHoverlea(browser, { craft: 'quad', place: false, query: '&help=level' });
    const view = (t) => {
      const s = easeInOut((t - 0.9) / 3.1);
      return aim(lerp3([FLY_PAD[0] + 0.1, -0.1, FLY_PAD[2] + 1.7], flyAt(0.42, 0.62, 0.88), s), lerp3(FLY_PAD, flyAt(0, 0.5, 0), s));
    };
    await runFrames(page, 10, () => setView(page, view(0)));
    await fly((t, dt, craft, pilot) => {
      if (craft.phase === 'on') pilot.fly(dt, { at: [0, 0.62, 0], heading: 0.5, speed: 1 });
    });
    await film(page, {
      name: 'fly-place',
      seconds: 4.5,
      view,
      actions: [{ at: 0, run: begin }, { at: 1.0, run: put }, { at: 1.9, run: () => press(page, 'main-btn') }],
      stills: stills && [0.3, 0.9, 1.3, 2.6, 3.2, 3.9],
      note: { page: 'hoverlea.html?tracking=preview&craft=quad', placedAt: 1.0 },
    });
    await context.close();
  },

  /** "Show me": the palm quadcopter flies its square, the page's own sticks moving as it does. */
  async 'fly-sticks'(browser, stills) {
    const { context, page } = await openHoverlea(browser, { craft: 'whoop' });
    await page.addStyleTag({ content: '#left-stick, #left-stick *, #right-stick, #right-stick * { visibility: visible !important; }' });
    await page.evaluate(() => {
      window.quarDemo.take('square');
      window.quarDemo.showMe();
    });
    const high = await page.evaluate(() => window.quarDemo.craft.spec.field.high);
    const view = flyChase(page, { eye: (t, look) => [look[0] * 0.8 + lerp(-0.06, 0.06, t / 4), high + 0.2, look[2] + 0.55], beside: () => [0, 0.09, 0], lag: 0.16 });
    await runFrames(page, Math.round(4.2 * FPS), async () => setView(page, await view(0)));
    await film(page, {
      name: 'fly-sticks',
      seconds: 4.5,
      view,
      stills: stills && [0.1, 1.2, 2.4, 3.6],
      note: { page: 'hoverlea.html?tracking=preview&craft=whoop', lesson: 'square' },
    });
    await context.close();
  },

  /** The 5-inch quadcopter pops up and rolls right over, with no help, about two seconds in. */
  async 'fly-flip'(browser, stills) {
    const { context, page, fly, aloft, begin, marks } = await openHoverlea(browser, { craft: 'quad', query: '&help=level&feel=quick' });
    await aloft([-0.5, 0.55, 0.1]);
    await fly((t, dt, craft, pilot) => {
      const marks = window.__marks;
      const up = 1 - 2 * (craft.rotation[0] ** 2 + craft.rotation[2] ** 2);
      if (!marks.pop) {
        pilot.fly(dt, { at: [t < 0.2 ? -0.5 : 0, 0.55, 0.1], heading: 0.35, speed: 0.6 });
        if (window.__go && t >= 1.45) marks.pop = t;
      } else if (t < marks.pop + 0.22) craft.sticks = { throttle: 0.75, yaw: 0, pitch: 0, roll: 0 };
      else if (!marks.over) {
        craft.help = 'rate';
        craft.sticks = { throttle: -0.5, yaw: 0, pitch: 0, roll: 1 };
        if (up < 0 && !marks.under) marks.under = t;
        if (up < -0.97 && !marks.flip) marks.flip = t;
        if (marks.under && up > 0.75) marks.over = t;
      } else {
        craft.help = 'level';
        pilot.fly(dt, { at: [0, 0.8, 0.1], heading: 0.35, speed: 1.5 });
      }
    });
    const view = flyChase(page, { eye: (t) => { const s = easeInOut(t / 5); return [lerp(-0.55, 0.45, s), lerp(0.5, 0.62, s), lerp(1.25, 1.1, s)]; }, beside: () => [0, 0.06, 0], lag: 0.14 });
    await runFrames(page, 60, async () => setView(page, await view(0)));
    await film(page, {
      name: 'fly-flip',
      seconds: 5,
      view,
      actions: [{ at: 0, run: async () => { await begin(); await page.evaluate(() => { window.__go = true; }); } }],
      stills: stills && [0.1, 1.6, 1.8, 1.9, 2.0, 2.1, 2.3, 3.2],
      note: { page: 'hoverlea.html?tracking=preview&craft=quad&help=level&feel=quick' },
    });
    noteMarks('fly-flip', await marks());
    await context.close();
  },

  /** Flown at the wall about two seconds in: propellers broken, bits on the floor, and it lies there. */
  async 'fly-wall'(browser, stills) {
    const { context, page, fly, aloft, begin, marks } = await openHoverlea(browser, { craft: 'quad', query: '&help=level&feel=quick' });
    await aloft([-0.7, 0.75, 0.1]);
    await fly((t, dt, craft, pilot) => {
      const marks = window.__marks;
      if (craft.phase === 'crashed') {
        if (!marks.crash) marks.crash = t;
        return;
      }
      if (!window.__go || t < 1.1) pilot.fly(dt, { at: [-0.7, 0.75, 0.1], heading: -0.9 });
      else {
        pilot.fly(dt, { at: [4, 0.8, 0.1], heading: -1.2, speed: 3.4 });
      }
    });
    const view = flyChase(page, { eye: (t) => lerp3([-0.5, 0.95, 1.4], [0.55, 0.72, 0.98], easeInOut((t - 0.8) / 1.6)), beside: () => [0, 0.05, 0], lag: 0.07 });
    await runFrames(page, 60, async () => setView(page, await view(0)));
    await film(page, {
      name: 'fly-wall',
      seconds: 5.5,
      view,
      actions: [{ at: 0, run: async () => { await begin(); await page.evaluate(() => { window.__go = true; }); } }],
      stills: stills && [0.2, 1.5, 1.9, 2.1, 2.3, 2.6, 3.4, 4.2],
      note: { page: 'hoverlea.html?tracking=preview&craft=quad&help=level&feel=quick' },
    });
    noteMarks('fly-wall', await marks());
    await context.close();
  },

  /** The 450 helicopter, its motor cut in the air: down on what its rotor has left, and softly. */
  async 'fly-cut'(browser, stills) {
    const { context, page, fly, aloft, begin, marks } = await openHoverlea(browser, { craft: 'heli', query: '&help=level' });
    await aloft([0, 1.55, 0]);
    await fly((t, dt, craft, pilot) => {
      const marks = window.__marks;
      pilot.flare = [5, 1.5, 0, 0.5];
      if (!marks.cut) {
        pilot.fly(dt, { at: [0, 1.55, 0], heading: 0.75 });
        if (window.__go && t >= 1.3) {
          craft.cut();
          marks.cut = t;
        }
      } else {
        pilot.autorotate(dt);
        if (craft.grounded && !marks.down) marks.down = t;
      }
    });
    const view = (t) => {
      const down = easeInOut((t - 1.35) / 1.5);
      return aim(lerp3(flyAt(-0.7, 1.0, 1.55), flyAt(-0.55, 0.55, 1.5), easeInOut(t / 4)), lerp3(flyAt(0.1, 1.45, 0), flyAt(0.1, 0.22, 0), down));
    };
    await runFrames(page, 120, () => setView(page, view(0)));
    await film(page, {
      name: 'fly-cut',
      seconds: 5,
      view,
      actions: [{ at: 0, run: async () => { await begin(); await page.evaluate(() => { window.__go = true; }); } }],
      stills: stills && [0.2, 1.2, 1.7, 2.2, 2.7, 3.2, 3.9],
      note: { page: 'hoverlea.html?tracking=preview&craft=heli&help=level' },
    });
    noteMarks('fly-cut', { ...await marks(), phase: await page.evaluate(() => window.quarDemo.craft.phase) });
    await context.close();
  },
};
Object.assign(SHOTS, FLY_SHOTS);

// ---------------------------------------------------------------- Mogsworth

/** Where Mogsworth is let in: the open floor to the right of the table. */
const CAT_IN = [1.5, -1.5, -1.0];

/**
 * Mogsworth opened in the made-up room, its table and walls found, and
 * (unless `place` is false) let in. `have(script)` gives him something to do,
 * a generator's body run with `life` (his own: `hold`, `go`, `push` ...);
 * `window.__marks` notes when his news came, from `begin` on.
 */
async function openMogsworth(browser, { coat = 'tabby', place = true } = {}) {
  const { context, page } = await openRoom(browser, 'mogsworth.html', `&seed=3&detail=full&coat=${coat}`);
  for (const [from, to] of [[[0, 0, 0], [0, -1, -1.6]], [[0, 0, 0.6], [0, 0, -4]], [[1, 0, 0], [3, -0.4, 0]], [[1.1, 0, 0.7], CAT_IN]]) await runFrames(page, 26, () => setView(page, aim(from, to)));
  await until(page, () => !document.getElementById('place-btn').disabled, { what: 'the floor to let him in on' });
  const letIn = async () => {
    await press(page, 'place-btn');
    await page.evaluate(() => {
      const { life } = window.quarDemo;
      window.__marks = [];
      const say = life.say.bind(life);
      window.__began = life.age;
      life.say = (kind, more) => { window.__marks.push([+(life.age - window.__began).toFixed(3), kind]); say(kind, more); };
      window.__have = (body) => {
        // eslint-disable-next-line no-new-func
        const make = new Function('life', `return (function* () { ${body} }());`);
        life.name = 'wander';
        life.script = make(life);
      };
    });
  };
  if (place) {
    await letIn();
    await runFrames(page, 4);
  }
  const have = (body) => page.evaluate((body) => window.__have(body), body);
  const begin = () => page.evaluate(() => { window.__marks.length = 0; window.__began = window.quarDemo.life.age; });
  const marks = () => page.evaluate(() => Object.fromEntries(window.__marks.map(([t, kind]) => [kind, t]).reverse()));
  /** Places in his own axes (across, up, ahead of where he stands), in the room. */
  const his = (points) => page.evaluate((points) => {
    const { life, toWorld } = window.quarDemo;
    const [s, c] = [Math.sin(life.heading), Math.cos(life.heading)];
    return points.map(([x, y, z]) => toWorld([life.at[0] + x * c + z * s, life.at[1] + y, life.at[2] - x * s + z * c]));
  }, points);
  /** Where parts of him (or places in the room) are seen, in CSS pixels. */
  const seen = (points = null) => page.evaluate((points) => {
    const { life, set, session, toWorld } = window.quarDemo;
    const all = points ?? set.parts(life).slice(0, 5).map((part) => toWorld([part.at[0], part.at[1] + part.r * 0.55, part.at[2]]));
    return all.map((at) => { const p = session.seenAt(at); return p && [p[0] * innerWidth, p[1] * innerHeight]; });
  }, points);
  return { context, page, letIn, have, begin, marks, his, seen };
}

/** A point `share` of the way along a line of points. */
function alongLine(points, share) {
  const at = Math.max(0, Math.min(0.9999, share)) * (points.length - 1);
  const i = Math.floor(at);
  return points[i].map((v, k) => lerp(v, points[i + 1][k], at - i));
}

const CAT_SHOTS = {
  /** The ring on the floor, Mogsworth let in on the third beat, looking round, and saying so at 3.2 s. */
  async 'cat-in'(browser, stills) {
    const { context, page, letIn, begin, marks, his } = await openMogsworth(browser, { place: false });
    const from = [1.05, -0.32, 0.62];
    let near = null;
    const view = async (t) => {
      if (!near && t > 1.05) near = await his([[0.38, 0.34, 0.68], [0, 0.13, 0.06]]);
      if (!near) return aim(from, CAT_IN);
      const s = easeInOut((t - 1.1) / 2.7);
      return aim(lerp3(from, near[0], s), lerp3(CAT_IN, near[1], s));
    };
    await runFrames(page, 10, async () => setView(page, await view(0)));
    await film(page, {
      name: 'cat-in',
      seconds: 4.5,
      view,
      actions: [{ at: 1.0, run: async () => { await letIn(); await begin(); } }],
      stills: stills && [0.4, 1.2, 2, 3, 3.4, 4.2],
      note: { page: 'mogsworth.html?tracking=preview&seed=3', letInAt: 1.0 },
    });
    noteMarks('cat-in', await marks());
    await context.close();
  },

  /** The ginger one, stroked along his back with a fingertip on the phone's screen: his eyes shut, and he purrs. */
  async 'cat-stroke'(browser, stills) {
    const { context, page, have, begin, marks, his, seen } = await openMogsworth(browser, { coat: 'ginger' });
    const cdp = await context.newCDPSession(page);
    await have("life.look = 'person'; while (true) yield* life.hold('sit', 60);");
    const [a, b, look] = await his([[0.42, 0.33, 0.6], [0.36, 0.3, 0.63], [0, 0.14, 0.05]]);
    const view = (t) => aim(lerp3(a, b, easeInOut(t / 4.5)), look);
    await runFrames(page, 70, () => setView(page, view(0)));
    // Three strokes from his head to his hips, the finger lifted between them.
    const STROKES = [[0.25, 1.55], [1.95, 3.2], [3.55, 4.9]];
    let down = false;
    const finger = async (t) => {
      const now = STROKES.find(([from, to]) => t >= from && t <= to);
      if (!now) {
        if (down) await touchScreen(page, cdp, 'touchEnd', []);
        down = false;
        return;
      }
      const at = alongLine(await seen(), easeInOut((t - now[0]) / (now[1] - now[0])));
      await touchScreen(page, cdp, down ? 'touchMove' : 'touchStart', [at]);
      down = true;
    };
    await film(page, {
      name: 'cat-stroke',
      seconds: 4.5,
      view: async (t) => {
        await finger(t);
        if (process.env.QUAR_CAT_LOG && Math.round(t * 30) % 6 === 0) console.log(`    ${t.toFixed(2)} s: ${JSON.stringify(await page.evaluate(() => { const { life } = window.quarDemo; return { name: life.name, act: life.act, where: life.touched?.where, ago: +(life.age - (life.touched?.at ?? 0)).toFixed(2), stroked: +life.stroked.toFixed(2), purring: +life.purring.toFixed(2), annoyed: +(life.annoyed ?? 0).toFixed(2) }; }))}`);
        return view(t);
      },
      actions: [{ at: 0, run: begin }],
      stills: stills && [0.3, 0.9, 1.4, 2.4, 3.1, 3.9],
      note: { page: 'mogsworth.html?tracking=preview&seed=3&coat=ginger' },
    });
    noteMarks('cat-stroke', { ...await marks(), purring: await page.evaluate(() => window.quarDemo.life.purring) });
    await context.close();
  },

  /** On the table: a push at the cup, a look at you, and another: over the edge (noted, for 10 s of the cut). */
  async 'cat-cup'(browser, stills) {
    const { context, page, have, begin, marks, his } = await openMogsworth(browser);
    // Behind the cup, which already stands near the edge, two pushes from the end.
    await page.evaluate(() => {
      const { life } = window.quarDemo;
      const { cup, tops } = life.room;
      const slid = cup.toEdge - 0.052;
      cup.at = [cup.at[0] + cup.out[0] * slid, cup.at[1], cup.at[2] + cup.out[1] * slid];
      cup.slid = slid;
      cup.again = 1e9;
      life.on = tops.find((top) => top.id === cup.top);
      life.heading = Math.atan2(cup.out[0], cup.out[1]);
      life.at = [cup.at[0] - cup.out[0] * 0.3, cup.at[1], cup.at[2] - cup.out[1] * 0.3];
    });
    await have("life.look = 'cup'; while (true) yield* life.hold('sit', 60);");
    const [eye, eye2, look, back, lower] = await his([[0.44, 0.17, 0.72], [0.5, 0.14, 0.76], [0.02, 0.09, 0.21], [0.74, 0.34, 1.16], [0.02, -0.17, 0.26]]);
    await runFrames(page, 60, () => setView(page, aim(eye, look)));
    let fell = null;
    const view = async (t) => {
      fell ??= (await marks()).knocked ?? null;
      const s = easeInOut(t / 6);
      const down = fell === null ? 0 : Math.sin(Math.PI * Math.max(0, Math.min(1, (t - fell) / 1.5))) ** 0.6;
      return aim(lerp3(lerp3(eye, eye2, s), back, down), lerp3(look, lower, down));
    };
    await film(page, {
      name: 'cat-cup',
      seconds: 7.7,
      view,
      actions: [{ at: 0, run: async () => {
        await begin();
        await have(`const { cup } = life.room; const way = Math.atan2(cup.out[0], cup.out[1]); const back = (far) => [cup.at[0] - Math.sin(way) * far, 0, cup.at[2] - Math.cos(way) * far];
          for (const step of [0.024, 0.034, 0.03, 0.03]) {
            if (cup.fallen) break;
            yield* life.across(back(0.275 - step)); life.look = 'cup'; yield* life.hold('sit', 0.45);
            life.act = 'tap'; life.since = 0; life.detail = {}; let met = false;
            while (life.since < 0.62) { const paw = 0.12 + 0.114 * Math.sin(Math.PI * Math.min(1, life.since / 0.56)) + 0.041; const more = paw - Math.hypot(life.at[0] - cup.at[0], life.at[2] - cup.at[2]);
              if (more > 0 && !cup.fallen) { if (!met) { met = true; life.say('tap'); } cup.at = [cup.at[0] + cup.out[0] * more, cup.at[1], cup.at[2] + cup.out[1] * more]; cup.slid += more; if (cup.slid >= cup.toEdge) { cup.fallen = true; life.say('knocked', { at: [...cup.at] }); } }
              yield; }
            if (!cup.fallen) { life.look = 'person'; yield* life.hold('sit', 0.75); }
          }
          life.look = 'cup'; yield* life.hold('sit', 1.35); life.look = 'person'; yield* life.hold('sit', 60);`);
      } }],
      stills: stills && [3.6, 4.4, 5.0, 5.4, 5.6, 5.8, 6.2, 7.0, 7.4],
      note: { page: 'mogsworth.html?tracking=preview&seed=3' },
    });
    noteMarks('cat-cup', await marks());
    await context.close();
  },

  /** The black and white one after the feather, led with a fingertip on the floor: he springs, and has it (noted, for 14 s). */
  async 'cat-feather'(browser, stills) {
    const { context, page, have, begin } = await openMogsworth(browser, { coat: 'tuxedo' });
    const cdp = await context.newCDPSession(page);
    await page.evaluate(() => { const { life } = window.quarDemo; life.room.bowl.at = [0.9, 0, -0.6]; window.quarDemo.set.bowl.root.position.set(0.9, 0, -0.6); life.at = [-0.3, 0, -0.1]; life.heading = 1.2; });
    await have("while (true) yield* life.hold('sit', 60);");
    const [eye, eye2, look, path] = await page.evaluate(() => {
      const { toWorld } = window.quarDemo;
      return [toWorld([0.2, 0.42, 1.08]), toWorld([0.26, 0.34, 0.98]), toWorld([0.05, 0.08, 0.14]), [[0.55, 0.02, 0.3], [0.32, 0.02, 0.36], [0.12, 0.02, 0.26], [0.2, 0.02, 0.1], [0.42, 0.02, 0.12], [0.46, 0.02, 0.24], [0.34, 0.02, 0.3], [0.2, 0.02, 0.26], [0.16, 0.02, 0.16]].map(toWorld)];
    });
    const view = (t) => aim(lerp3(eye, eye2, easeInOut(t / 7)), look);
    await runFrames(page, 40, () => setView(page, view(0)));
    await press(page, 'play-btn');
    let down = false;
    const lead = async (t) => {
      const [at] = await page.evaluate(([p]) => { const { session } = window.quarDemo; const q = session.seenAt(p); return [[q[0] * innerWidth, q[1] * innerHeight]]; }, [alongLine(path, t / 9)]);
      await touchScreen(page, cdp, down ? 'touchMove' : 'touchStart', [at]);
      down = true;
    };
    await film(page, {
      name: 'cat-feather',
      seconds: 9,
      view: async (t) => { await lead(t); return view(t); },
      actions: [
        { at: 0, run: begin },
        // So that he lands a little over two seconds in, on the downbeat at 14 s.
        { at: 0.4, run: () => page.evaluate(() => { const { life } = window.quarDemo; life.wants.play = 0.95; life.toyBores = 0; life.begin('hunt'); }) },
      ],
      stills: stills && [0.4, 1.2, 1.7, 2.0, 2.2, 2.5, 3, 3.6, 4.2],
      note: { page: 'mogsworth.html?tracking=preview&seed=3&coat=tuxedo' },
    });
    const all = await page.evaluate(() => window.__marks.filter(([, kind]) => ['pounced', 'missed', 'jump', 'land'].includes(kind)));
    console.log(`  cat-feather: ${JSON.stringify(all)}`);
    // The first catch with two seconds of stalking before it and two of play after.
    const caught = all.find(([t, kind]) => kind === 'pounced' && t >= 2 && t <= 6.6) ?? all.find(([, kind]) => kind === 'pounced');
    noteMarks('cat-feather', { pounced: caught ? caught[0] - 0.32 : null });
    await context.close();
  },

  /** The Siamese at his bowl, close. */
  async 'cat-bowl'(browser, stills) {
    const { context, page, have, his } = await openMogsworth(browser, { coat: 'siamese' });
    await page.evaluate(() => { const { life } = window.quarDemo; const at = life.room.bowl.at; life.at = [at[0] - 0.19, 0, at[2]]; life.heading = Math.PI / 2; life.bowl = 4; });
    await have("life.act = 'eat'; life.since = 0; life.detail = {}; let bite = 0; while (true) { bite -= life.dt; if (bite < 0) { bite = 0.42; life.say('crunch'); } yield; }");
    const [a, b, look] = await his([[0.42, 0.24, 0.52], [0.36, 0.22, 0.55], [0, 0.075, 0.1]]);
    await runFrames(page, 60, () => setView(page, aim(a, look)));
    await film(page, {
      name: 'cat-bowl',
      seconds: 2.5,
      view: (t) => aim(lerp3(a, b, easeInOut(t / 2.5)), look),
      stills: stills && [0.2, 1.2, 2.2],
      note: { page: 'mogsworth.html?tracking=preview&seed=3&coat=siamese' },
    });
    await context.close();
  },

  /** On the floor beside a tray that is too full for him, looking at you; it lands a second in, and at 2.4 s he strolls off as if it were someone else's. */
  async 'cat-floor'(browser, stills) {
    const { context, page, have, his } = await openMogsworth(browser);
    await page.evaluate(() => {
      const { life, set } = window.quarDemo;
      life.tray = 3;
      life.at = [-0.1, 0, 0.1];
      life.heading = 0.35;
      life.room.tray = { at: [-0.66, 0, -0.28], turn: 0.5 };
      set.tray.root.position.set(-0.66, 0, -0.28);
    });
    await have("life.look = 'person'; while (true) yield* life.hold('squat', 60, { kind: 'poo' });");
    const [a, b, look, left, near, off] = await his([[0.7, 0.32, 0.3], [0.64, 0.29, 0.32], [0, 0.125, 0.05], [0, 0.03, -0.135], [0.3, 0.17, 0.06], [0.1, 0, 1.3]]);
    const wayOff = await page.evaluate((p) => window.quarDemo.set.root.worldToLocal(new window.quarDemo.THREE.Vector3(...p)).toArray(), off);
    // Once he has gone, in on what he has left.
    const view = (t) => { const s = easeInOut((t - 2.5) / 1.4); return aim(lerp3(lerp3(a, b, easeInOut(t / 4)), near, s), lerp3(look, left, s)); };
    await runFrames(page, 60, () => setView(page, view(0)));
    await film(page, {
      name: 'cat-floor',
      seconds: 4.5,
      view,
      actions: [
        { at: 1.0, run: () => page.evaluate(() => {
          const { life } = window.quarDemo;
          life.mess = [{ kind: 'poo', at: [life.at[0] - 0.135 * Math.sin(life.heading), 0, life.at[2] - 0.135 * Math.cos(life.heading)], turn: 1.1 }];
        }) },
        { at: 2.4, run: () => have(`life.look = null; yield* life.hold('stand', 0.35); yield* life.go([${wayOff.map((v) => v.toFixed(3)).join(', ')}], { pace: 0.5 }); yield* life.hold('sit', 60);`) },
      ],
      stills: stills && [0.3, 0.9, 1.2, 2.2, 2.8, 3.3, 3.9],
      note: { page: 'mogsworth.html?tracking=preview&seed=3' },
    });
    await context.close();
  },
};
Object.assign(SHOTS, CAT_SHOTS);

// -------------------------------------------------- Quaylight, a canal city

/** A place of the city's axes in the made-up room: it stands on the table's middle at its real size. */
const quayAt = (x, y, z) => [x, -0.75 + y, -1.6 + z];

/**
 * Quaylight in the made-up room at full detail, put on the table unless
 * `place` is false, at `hour`, its clock stopped. `run(seconds)` lets the
 * city go on by itself first; `city(body)` runs a piece of code on the city.
 */
async function openQuaylight(browser, { hour = 16.5, place = true, run = 0, high = false } = {}) {
  const { context, page } = await openRoom(browser, 'quaylight.html', '&seed=3&detail=full');
  const table = aim([0, 0.05, -0.55], [0, -0.75, -1.6]);
  await runFrames(page, 30, () => setView(page, table));
  await until(page, () => !document.getElementById('place-btn').disabled && window.quarDemo.quaylightNow().fitted, { what: 'the table under the outline' });
  const city = (body, arg) => page.evaluate(([body, arg]) => {
    // eslint-disable-next-line no-new-func
    return new Function('city', 'quay', 'arg', body)(window.quarDemo.city, window.quarDemo.quay, arg);
  }, [body, arg]);
  await city('city.hour = arg; city.passing = false; city.strikes = 0;', hour);
  if (place) {
    await press(page, 'place-btn');
    await runFrames(page, 4);
    if (high) await city('city.high = true; city.walkways = 1; city.tide = 0.2;');
    for (let s = 0; s < run; s += 1) await city('for (let k = 0; k < 30; k += 1) { city.step(1 / 30); city.take(); }');
  }
  return { context, page, city };
}

/** A view from one place of the city's axes to another, eased: `eyes` and `looks` are pairs. */
const overCity = (eyes, looks, seconds, shape = easeInOut) => (t) => {
  const s = shape(Math.min(1, t / seconds));
  return aim(quayAt(...lerp3(eyes[0], eyes[1], s)), quayAt(...lerp3(looks[0], looks[1], s)));
};

const QUAY_SHOTS = {
  /** The outline squared up with the table, the city put down on the third beat, a slow drift round and down to it. */
  async 'quay-place'(browser, stills) {
    const { context, page } = await openQuaylight(browser, { place: false });
    const view = (t) => {
      const s = easeInOut((t - 0.7) / 3.6);
      return aim(lerp3([0.02, 0.1, -0.62], quayAt(-0.34, 0.5, 0.62), s), lerp3(quayAt(0, 0.02, 0.02), quayAt(0.02, 0.0, 0.03), s));
    };
    await runFrames(page, 8, () => setView(page, view(0)));
    await film(page, {
      name: 'quay-place',
      seconds: 4.5,
      view,
      actions: [{ at: 1.0, run: () => press(page, 'place-btn') }],
      stills: stills && [0.5, 1.3, 2.4, 4.2],
      note: { page: 'quaylight.html?tracking=preview&seed=3' },
    });
    await context.close();
  },

  /** Over the Grand Canal in the afternoon: a rowing boat leaving the market's steps, people on the great square, the tower's clock. */
  async 'quay-life'(browser, stills) {
    const { context, page, city } = await openQuaylight(browser, { hour: 16.2, run: 12 });
    await city(`const boat = city.boats.find((one) => one.id === 'civetta'); const stage = city.plan.stages.find((one) => one.id === 'market');
      const [x, z] = stage.berth(boat.beam, boat.long); Object.assign(boat, { state: 'moored', stage, wait: 0, x, z, way: stage.way }); city.sendOff(boat);`);
    const view = overCity([[0.115, 0.19, -0.185], [0.095, 0.17, -0.165]], [[0.1, 0.035, 0.03], [0.1, 0.04, 0.04]], 2.6, (t) => t);
    await runFrames(page, 20, () => setView(page, view(0)));
    await film(page, {
      name: 'quay-life', seconds: 2.5, view,
      stills: stills && [0.2, 1.2, 2.3],
      note: { page: 'quaylight.html?tracking=preview&seed=3' },
    });
    await context.close();
  },

  /** High water over the great square (four times as fast as it comes): the walkways, the church, the tower. */
  async 'quay-flood'(browser, stills) {
    const { context, page } = await openQuaylight(browser, { hour: 9.4, run: 3, high: true });
    const view = overCity([[0.05, 0.2, 0.3], [0.07, 0.17, 0.27]], [[0.1, 0.045, 0.1], [0.1, 0.05, 0.1]], 2.6, (t) => t);
    await runFrames(page, 12, () => setView(page, view(0)));
    await film(page, {
      name: 'quay-flood', seconds: 2.5,
      view: async (t) => { await page.evaluate((v) => { window.quarDemo.city.tide = v; }, Math.min(1, 0.22 + t * 0.27)); return view(t); },
      stills: stills && [0, 1.2, 2.4],
      note: { page: 'quaylight.html?tracking=preview&seed=3' },
    });
    await context.close();
  },

  /** The Palace Bridge rung for: its bell, people clearing it, the barriers, and its two leaves up; the ship comes on. Notes when they begin to rise. */
  async 'quay-bridge'(browser, stills) {
    const { context, page, city } = await openQuaylight(browser, { hour: 17.4, run: 8 });
    // The ship a little way off, on its way to it.
    await city(`const bridge = city.bridge('palace'); const white = city.boats.find((one) => one.kind === 'ship'); const course = city.plan.courses.find((one) => one.id === 'grand');
      const p = course.at(bridge.s + arg); Object.assign(white, { state: 'moored', stage: null, wait: 1e9, x: p.x, z: p.z, way: p.way + Math.PI, v: 0.02 });`, 0.2);
    await city('city.toggle(city.bridge("palace"));');
    const view = overCity([[-0.545, 0.165, 0.15], [-0.52, 0.125, 0.125]], [[-0.33, 0.05, 0.12], [-0.32, 0.062, 0.12]], 5.4);
    let rises = null;
    await runFrames(page, 6, () => setView(page, view(0)));
    await film(page, {
      name: 'quay-bridge', seconds: 6.5,
      view: async (t) => { if (rises === null && await city('return city.bridge("palace").state === "rising";')) rises = +t.toFixed(3); return view(t); },
      stills: stills && [0.3, 1.8, 2.8, 4, 5.6],
      note: { page: 'quaylight.html?tracking=preview&seed=3' },
    });
    noteMarks('quay-bridge', { rises });
    await context.close();
  },

  /** The white ship between the raised leaves, seen from low over the water. */
  async 'quay-ship'(browser, stills) {
    const { context, page, city } = await openQuaylight(browser, { hour: 17.7, run: 4 });
    await city(`const bridge = city.bridge('palace'); Object.assign(bridge, { lift: 1, state: 'up', kept: true }); const white = city.boats.find((one) => one.kind === 'ship'); const course = city.plan.courses.find((one) => one.id === 'grand');
      const p = course.at(bridge.s + 0.075); Object.assign(white, { state: 'moored', stage: null, x: p.x, z: p.z, way: p.way + Math.PI, v: 0.03 }); city.lay(white, city.chart.at('grand', 0.02)); white.state = 'under way';`);
    const [x, z, way] = await city('const { x, z, way } = city.bridge("palace"); return [x, z, way];');
    const back = (d, side, up) => [x - Math.sin(way) * d + Math.cos(way) * side, up, z - Math.cos(way) * d - Math.sin(way) * side];
    const view = overCity([back(0.15, 0.02, 0.078), back(0.14, 0.018, 0.072)], [[x, 0.08, z], [x, 0.086, z]], 2.6, (t) => t);
    await runFrames(page, 14, () => setView(page, view(0)));
    await film(page, {
      name: 'quay-ship', seconds: 2.5, view,
      stills: stills && [0.1, 1.2, 2.4],
      note: { page: 'quaylight.html?tracking=preview&seed=3' },
    });
    await context.close();
  },

  /** A launch under two thumbs along the Grand Canal, the page's own sticks touched (the foot of the phone's picture). */
  async 'quay-helm'(browser, stills) {
    const { context, page, city } = await openQuaylight(browser, { hour: 17.9, run: 6 });
    await page.addStyleTag({ content: '#transmitter, #transmitter * { visibility: visible !important; } #sticks-said { visibility: hidden !important; }' });
    await city(`const boat = city.boats.find((one) => one.id === 'lucciola'); const p = city.plan.courses.find((one) => one.id === 'grand').at(0.36); for (const other of city.boats) if (other !== boat && Math.hypot(other.x - p.x, other.z - p.z) < 0.3) Object.assign(other, { state: 'gone', wait: 30, course: null });
      Object.assign(boat, { state: 'moored', stage: null, x: p.x, z: p.z, way: p.way });`);
    await page.evaluate(() => window.quarDemo.takeHelm('lucciola'));
    const cdp = await page.context().newCDPSession(page);
    const go = await middleOf(page, 'go-stick');
    const steer = await middleOf(page, 'steer-stick');
    const reach = 43;
    // Behind the boat and above it, a moment behind.
    let eye = null;
    let look = null;
    const view = async () => {
      const [x, z, way] = await city('const { x, z, way } = city.helm; return [x, z, way];');
      const [s, c] = [Math.sin(way), Math.cos(way)];
      const at = [x - s * 0.13, 0.2, z - c * 0.13 + 0.05];
      const to = [x + s * 0.03, 0.03, z + c * 0.03];
      eye = eye ? lerp3(eye, at, 0.06) : at;
      look = look ? lerp3(look, to, 0.12) : to;
      return aim(quayAt(...eye), quayAt(...look));
    };
    await runFrames(page, 12, async () => setView(page, await view()));
    let thumb = 0;
    let push = 0;
    const touch = () => [[go[0], go[1] - reach * push], [steer[0] + reach * thumb, steer[1]]];
    const actions = [{ at: 0.2, run: () => touchScreen(page, cdp, 'touchStart', touch()) }];
    for (let i = 7; i <= 132; i += 1) {
      actions.push({
        at: i / FPS,
        run: async (page, t) => {
          const off = await city(`const course = city.plan.courses.find((one) => one.id === 'grand'); const { helm } = city; let best = 0, far = 1e9;
            for (let s = 0; s < course.long; s += 0.005) { const p = course.at(s); const d = Math.hypot(p.x - helm.x, p.z - helm.z); if (d < far) { far = d; best = s; } }
            const to = course.at(Math.min(course.long, best + 0.075)); const off = Math.atan2(to.x - helm.x, to.z - helm.z) - helm.way; return Math.atan2(Math.sin(off), Math.cos(off));`);
          thumb += (Math.max(-0.9, Math.min(0.9, -off * 1.9)) - thumb) * 0.35;
          push = Math.min(1, (t - 0.2) / 0.5);
          await touchScreen(page, cdp, 'touchMove', touch());
        },
      });
    }
    await film(page, {
      name: 'quay-helm', seconds: 4.5, view, actions,
      stills: stills && [0.4, 1.4, 2.6, 4.2],
      note: { page: 'quaylight.html?tracking=preview&seed=3' },
    });
    await context.close();
  },

  /** From sunset into night over the water: the lamps and windows light, and their light lies on the canal. */
  async 'quay-night'(browser, stills) {
    const { context, page } = await openQuaylight(browser, { hour: 18.5, run: 10 });
    const view = overCity([[-0.26, 0.3, 0.42], [-0.18, 0.13, 0.05]], [[0.03, 0.03, 0.0], [0.0, 0.052, -0.09]], 4.4);
    await runFrames(page, 12, () => setView(page, view(0)));
    await film(page, {
      name: 'quay-night', seconds: 4.5,
      view: async (t) => { await page.evaluate((h) => { window.quarDemo.city.hour = h; }, lerp(18.5, 21.2, easeInOut(Math.min(1, t / 2.8)))); return view(t); },
      stills: stills && [0, 1.2, 2.2, 3.2, 4.4],
      note: { page: 'quaylight.html?tracking=preview&seed=3' },
    });
    await context.close();
  },
};
Object.assign(SHOTS, QUAY_SHOTS);

// --------------------------------------------- Moara Roșie, the Red Mill

/** A place of the mill's own metres in the made-up room: it stands on the table at one to forty, its front to the phone. */
const MILL_FOOT = [0, -0.75, -1.55];
const millAt = (x, y, z) => [MILL_FOOT[0] + x / 40, MILL_FOOT[1] + y / 40, MILL_FOOT[2] + z / 40];
/** A view from one place of the mill's to another, eased: `eyes` and `looks` are pairs. */
const roundMill = (eyes, looks, seconds, shape = easeInOut) => (t) => {
  const s = shape(Math.max(0, Math.min(1, t / seconds)));
  return aim(millAt(...lerp3(eyes[0], eyes[1], s)), millAt(...lerp3(looks[0], looks[1], s)));
};

/**
 * The Red Mill in the made-up room at full detail, in English, put down on
 * the table unless `place` is false: `years` (0 today, 1 is 1902), `open`
 * its front already opened. `shows` are the page's own controls left on the
 * view.
 */
async function openMill(browser, { place = true, years = 1, hours = 0, open = false, shows = [], query = '' } = {}) {
  const { context, page } = await openRoom(browser, 'moara-rosie.html', `&lang=en&detail=full${query}`);
  if (shows.length) await page.addStyleTag({ content: shows.map((id) => `#${id}, #${id} * { visibility: visible !important; }`).join(' ') });
  const table = aim([0, -0.05, -0.62], MILL_FOOT);
  await runFrames(page, 24, () => setView(page, table));
  if (place) {
    await until(page, () => !document.getElementById('place-btn').disabled, { what: 'the table under the outline' });
    await press(page, 'place-btn');
    await page.evaluate(([years, hours, open]) => { const q = window.quarDemo; q.setYears(years); q.setHours(hours); if (open) q.look(true); }, [years, hours, open]);
    await runFrames(page, open ? 90 : 6);
  }
  return { context, page };
}

/** A fingertip drawn on one of the page's sliders, which goes where it goes. */
async function slider(page, id, share, down) {
  await page.evaluate(([id, share, down]) => {
    let mark = document.getElementById('slide-touch');
    if (!mark) {
      mark = document.createElement('i');
      mark.id = 'slide-touch';
      mark.style.cssText = 'position: fixed; width: 46px; height: 46px; margin: -23px 0 0 -23px; border-radius: 50%; background: rgba(255, 255, 255, 0.34); border: 2px solid rgba(255, 255, 255, 0.8); box-shadow: 0 2px 10px rgba(0, 0, 0, 0.3); pointer-events: none; z-index: 1000;';
      document.body.append(mark);
    }
    const input = document.getElementById(id);
    if (down) { input.value = String(share); input.dispatchEvent(new Event('input', { bubbles: true })); }
    const box = input.getBoundingClientRect();
    const thumb = 16;
    mark.hidden = !down;
    mark.style.left = `${box.left + thumb / 2 + share * (box.width - thumb)}px`;
    mark.style.top = `${box.top + box.height / 2}px`;
  }, [id, share, down]);
}

/** A slider drawn from `a` to `b` between two times, frame by frame. */
function sliding(page, id, from, to, a, b) {
  const actions = [];
  const first = Math.round(from * FPS);
  const last = Math.round(to * FPS);
  for (let i = first; i <= last; i += 1) actions.push({ at: i / FPS, run: () => slider(page, id, lerp(a, b, easeInOut((i - first) / (last - first))), true) });
  actions.push({ at: (last + 6) / FPS, run: () => slider(page, id, b, false) });
  return actions;
}

const MILL_NOTE = { page: 'moara-rosie.html?tracking=preview&lang=en&detail=full' };

const MILL_SHOTS = {
  /** The outline on the table; the mill as it stands today put down on the third beat, and the view coming down to its walls. */
  async 'mill-place'(browser, stills) {
    const { context, page } = await openMill(browser, { place: false });
    const view = (t) => {
      const s = easeInOut((t - 0.9) / 3.4);
      return aim(lerp3([0.02, 0.0, -0.6], millAt(9, 9, 27), s), lerp3(MILL_FOOT, millAt(0.5, 8.6, 0), s));
    };
    await runFrames(page, 8, () => setView(page, view(0)));
    await until(page, () => !document.getElementById('place-btn').disabled, { what: 'the table under the outline' });
    await film(page, {
      name: 'mill-place', seconds: 4.5, view,
      actions: [{ at: 1.0, run: async () => { await press(page, 'place-btn'); await page.evaluate(() => window.quarDemo.setYears(0)); } }],
      stills: stills && [0.5, 1.4, 2.6, 4.2],
      note: MILL_NOTE,
    });
    await context.close();
  },

  /** A thumb on the page's own slider, from today back to 1902 (the foot of the phone's picture). */
  async 'mill-slide'(browser, stills) {
    const { context, page } = await openMill(browser, { years: 0, shows: ['year-row'] });
    const view = roundMill([[-6, 11, 40], [2, 10.4, 37]], [[-2.2, 9.6, 0], [-2, 9.4, 0]], 4.5, (t) => t);
    await runFrames(page, 10, () => setView(page, view(0)));
    await film(page, {
      name: 'mill-slide', seconds: 4.5, view,
      actions: sliding(page, 'year', 0.4, 3.3, 0, 1),
      stills: stills && [0.2, 1.3, 1.9, 2.6, 4.2],
      note: MILL_NOTE,
    });
    await context.close();
  },

  /** The front asked to open at 1.6 s: it goes from left to right two seconds in, and the engine behind it is running. */
  async 'mill-open'(browser, stills) {
    const { context, page } = await openMill(browser);
    const view = (t) => (t < 2 ? roundMill([[1.5, 8.6, 32], [1.2, 8.6, 30.5]], [[0.6, 8.2, 0], [0.6, 8.2, 0]], 2, (x) => x)(t)
      : roundMill([[1.2, 8.6, 30.5], [0.8, 8.2, 24]], [[0.6, 8.2, 0], [0.6, 7.6, 0]], 2.5)(t - 2));
    await runFrames(page, 10, () => setView(page, view(0)));
    await film(page, {
      name: 'mill-open', seconds: 4.5, view,
      actions: [{ at: 1.6, run: () => page.evaluate(() => window.quarDemo.look(true)) }],
      stills: stills && [0.2, 1.9, 2.1, 2.3, 2.6, 4.2],
      note: MILL_NOTE,
    });
    await context.close();
  },

  /** From the steam engine and its flywheel up past the stones, the bins and the reels, all turning. */
  async 'mill-floors'(browser, stills) {
    const { context, page } = await openMill(browser, { open: true });
    const view = (t) => (t < 1.5 ? roundMill([[4.6, 3.0, 11.6], [3.6, 3.0, 11.4]], [[1.6, 1.6, 2], [1.0, 1.7, 2]], 1.5, (x) => x)(t)
      : roundMill([[3.6, 3.0, 11.4], [0.6, 14.2, 13.5]], [[1.0, 1.7, 2], [0.2, 12.2, 1]], 2.9)(t - 1.5));
    await runFrames(page, 20, () => setView(page, view(0)));
    await film(page, {
      name: 'mill-floors', seconds: 4.5, view,
      stills: stills && [0.1, 1.3, 2.4, 3.2, 4.3],
      note: MILL_NOTE,
    });
    await context.close();
  },

  /** The tower tapped with a finger, and its card. */
  async 'mill-tap'(browser, stills) {
    const { context, page } = await openMill(browser, { shows: ['card'] });
    const view = roundMill([[4, 11.4, 32], [3, 11.4, 31]], [[-0.6, 9.6, 0], [-0.6, 9.5, 0]], 2.5, (t) => t);
    await runFrames(page, 20, () => setView(page, view(0)));
    await setView(page, view(0.4));
    const at = await page.evaluate((point) => { const { session } = window.quarDemo; const seen = session.seenAt(point); const stage = document.getElementById('stage').getBoundingClientRect(); return [stage.left + seen[0] * stage.width, stage.top + seen[1] * stage.height]; }, millAt(0.9, 12.4, 6.1));
    await film(page, {
      name: 'mill-tap', seconds: 2.5, view,
      actions: gesture(page, 0.4, 0.55, () => [at]),
      stills: stills && [0.1, 0.45, 0.9, 2.2],
      note: MILL_NOTE,
    });
    console.log(`  mill-tap: its card says ${await page.evaluate(() => document.getElementById('card-title').textContent)}`);
    await context.close();
  },

  /** A thumb on the hour's slider: the sun goes down over it, and the lamps are lit behind its windows. */
  async 'mill-evening'(browser, stills) {
    const { context, page } = await openMill(browser, { shows: ['hour-row'] });
    const view = roundMill([[13, 9.5, 33], [3, 8.6, 31]], [[-1.0, 9.6, 0], [-1.4, 9.3, 0]], 4.5);
    await runFrames(page, 10, () => setView(page, view(0)));
    await film(page, {
      name: 'mill-evening', seconds: 4.5, view,
      actions: sliding(page, 'hour', 0.3, 2.9, 0, 1),
      stills: stills && [0.1, 1.2, 1.9, 2.6, 4.2],
      note: MILL_NOTE,
    });
    await context.close();
  },

  /** At its own place and its real size, from 32 m before its front: its lines first, as they are laid over the real walls, then the mill of 1902 in them. */
  async 'mill-real'(browser, stills) {
    const { context, page } = await openMill(browser, { place: false, query: '&where=site&at=47.034668,28.838471,232.7' });
    await until(page, () => window.quarDemo.millNow().mode === 'lining' && window.quarDemo.millNow().place, { what: 'the mill by the map' });
    const root = await page.evaluate(() => window.quarDemo.millNow().root);
    const view = (t) => { const s = t / 2.5; return aim([0.5 - 0.7 * s, 0, 0.6 - 0.2 * s], [root[0] - 2.4, root[1] + 13.4, root[2]]); };
    await runFrames(page, 20, () => setView(page, view(0)));
    await film(page, {
      name: 'mill-real', seconds: 2.5, view,
      actions: [{ at: 0.75, run: () => page.evaluate(() => { const q = window.quarDemo; q.standThere(); q.setYears(1); }) }],
      stills: stills && [0.1, 0.9, 2.4],
      note: { page: 'moara-rosie.html?tracking=preview&lang=en&detail=full&where=site&at=47.034668,28.838471,232.7' },
    });
    await context.close();
  },
};
Object.assign(SHOTS, MILL_SHOTS);

// ----------------------------------------------------------------- Gyrolane

/**
 * Gyrolane opened in the made-up room with a track put down on the open
 * floor (unless `place` is false), everybody driven by the robots' own
 * driver once a race is on. `begin` starts the clock of `window.__marks`,
 * in which `watch` (a function of the time, the race and the marks, run in
 * the page after every frame) writes when things happened, so that the cut
 * can line them up with the music.
 */
async function openGyrolane(browser, { track = 'loop', place = true, from = TRACK_FROM, seed = 4, banner = false } = {}) {
  const { context, page } = await openRoom(browser, 'gyrolane.html', `&seed=${seed}&track=${track}`);
  if (!banner) await page.addStyleTag({ content: '#banner { visibility: hidden !important; }' });
  await runFrames(page, 20, () => setView(page, aim(from, TRACK)));
  await until(page, () => !document.getElementById('place-btn').disabled && !document.getElementById('place-btn').hidden, { what: 'the floor under the outline', tries: 600 });
  await page.evaluate(() => {
    window.__marks = {};
    window.__t = 0;
    window.quarDemo.session.onFrame(({ delta }) => {
      window.__t += delta;
      window.__watch?.(window.__t, window.quarDemo.race, window.__marks);
    });
    /** A robot put somewhere on the track, standing and on its way at `v`. */
    window.__put = (n, s, v = 0.95, d = 0) => {
      const { race } = window.quarDemo;
      const bot = race.bots[n];
      race.stand(bot);
      Object.assign(bot, { parked: false, s: race.ribbon.wrap(s), d, h: 0, vh: 0, v, slip: 0, psi: 0, pitch: 0, pitchRate: 0, roll: 0, rollRate: 0, flip: 0, flipping: false, flips: 0, springing: false, fresh: 0, shaken: 0, item: null, roulette: 0, bias: d, dares: false });
    };
  });
  const placeIt = () => press(page, 'place-btn');
  if (place) {
    await placeIt();
    await until(page, () => window.quarDemo.gyroNow().placed, { what: 'the track' });
  }
  /** Places on the track (as it is laid out: x along its front, y up, z towards the phone) in the room. */
  const onIt = (points) => page.evaluate((points) => points.map((at) => window.quarDemo.set.toWorld(at).toArray()), points);
  const watch = (body) => page.evaluate((body) => { window.__watch = new Function('t', 'race', 'marks', body); }, body);
  const begin = () => page.evaluate(() => { window.__t = 0; window.__marks = {}; });
  const marks = () => page.evaluate(() => window.__marks);
  /** A race on, past its lights, then `body` run in the page to put everybody where the shot wants them. */
  const racing = async (body = '') => {
    await press(page, 'race-btn');
    await page.evaluate(() => { window.quarDemo.race.you.autopilot = true; });
    await until(page, () => window.quarDemo.race.phase === 'racing', { frames: 3, tries: 400, what: 'the race' });
    if (body) await page.evaluate((body) => new Function('race', 'put', body)(window.quarDemo.race, window.__put), body);
  };
  return { context, page, placeIt, onIt, watch, begin, marks, racing };
}

/** Where a robot is now, and which way its track runs there, in the room. */
function robotAt(page, n = 0) {
  return page.evaluate((n) => {
    const { race, set } = window.quarDemo;
    const bot = race.bots[n];
    const { at } = race.pose(bot);
    const q = race.ribbon.at(bot.s);
    const zero = set.toWorld([0, 0, 0]);
    return { at: set.toWorld(at).toArray(), along: set.toWorld(q.T).sub(zero).toArray() };
  }, n);
}

/** A view from a place that keeps looking at a robot, as a head turns after it: `share` of the way from `rest` to it, eased by `lag` seconds. */
function lookAfter(page, { eye, rest, n = 0, share = 0.7, lag = 0.16 }) {
  let look = null;
  return async (t) => {
    const { at } = await robotAt(page, n);
    const wanted = lerp3(rest, at, typeof share === 'function' ? share(t) : share);
    look = look ? lerp3(look, wanted, 1 - Math.exp(-1 / FPS / lag)) : wanted;
    return aim(typeof eye === 'function' ? eye(t) : eye, look);
  };
}

const GYRO_SHOTS = {
  /** The outline on the floor, Big Loop put down on it on 1 s, and down to Quar at the line, looking round. */
  async 'gyro-place'(browser, stills) {
    const { context, page, placeIt } = await openGyrolane(browser, { place: false });
    const from = [0.24, -0.4, 1.2];
    let at = null;
    let end = null;
    const view = async (t) => {
      if (!at && t > 1.1) {
        [at, end] = await page.evaluate(() => {
          const { set, race } = window.quarDemo;
          const bot = race.pose(race.you).at;
          // Face on, through the arch.
          return [[bot[0], bot[1] + 0.085, bot[2]], [bot[0] + 0.52, bot[1] + 0.19, bot[2] + 0.07]].map((p) => set.toWorld(p).toArray());
        });
      }
      const drift = lerp3(from, [0.16, -0.44, 1.14], Math.min(1, t / 1.1));
      if (!at) return aim(drift, TRACK);
      const s = easeInOut((t - 1.1) / 3.2);
      return aim(lerp3(drift, end, s), lerp3(TRACK, at, ease((t - 1.1) / 2.2)));
    };
    await runFrames(page, 10, async () => setView(page, await view(0)));
    await film(page, {
      name: 'gyro-place', seconds: 4.5, view,
      actions: [{ at: 0.97, run: placeIt }],
      stills: stills && [0.3, 1.1, 2, 3, 4.2],
      note: { page: 'gyrolane.html?tracking=preview&seed=4' },
    });
    await context.close();
  },

  /** Low in front of the four on the grid, balancing; the lights, a second apart, green 3 s in, and away past the phone. */
  async 'gyro-lights'(browser, stills) {
    const { context, page, onIt } = await openGyrolane(browser, { banner: true });
    const [eye, near, rest] = await onIt([[0.04, 0.21, 0.9], [-0.04, 0.17, 0.84], [-0.47, 0.09, 0.45]]);
    const view = lookAfter(page, { eye: (t) => lerp3(eye, near, easeInOut(t / 3)), rest, share: (t) => ease((t - 2.9) / 0.4), lag: 0.1 });
    await press(page, 'race-btn');
    await page.evaluate(() => { window.quarDemo.race.you.autopilot = true; });
    await until(page, () => window.quarDemo.race.lights >= 1, { frames: 1, what: 'the first light' });
    await film(page, {
      name: 'gyro-lights', seconds: 4.5, view,
      stills: stills && [0.1, 1.5, 3, 3.4, 3.8, 4.3],
      note: { page: 'gyrolane.html?tracking=preview&seed=4', goAt: 3 },
    });
    await context.close();
  },

  /** Quar over the chevrons and right round the loop, Biscuit after it; `top` is when it hangs from the top. */
  async 'gyro-loop'(browser, stills) {
    const { context, page, onIt, watch, begin, marks, racing } = await openGyrolane(browser);
    await racing(`
      const [from] = race.ribbon.rolls[0];
      put(0, from - 1.55, 0.95); put(2, from - 1.86, 0.95, 0.03); put(1, from - 3.4, 0.9); put(3, from - 3.7, 0.9);`);
    await watch(`
      const { you, ribbon } = race;
      if (!marks.top && you.mode === 'ride' && ribbon.near(you.s).N[1] < -0.985) marks.top = t;
      if (you.falls) marks.fell = t;`);
    const [eye, close, rest] = await onIt([[-0.06, 0.36, 0.42], [0.18, 0.2, 0.26], [0.2, 0.17, -0.33]]);
    const view = lookAfter(page, { eye: (t) => lerp3(eye, close, easeInOut(t / 2.4)), rest, share: (t) => (t < 2.6 ? lerp(0.72, 0.3, easeInOut((t - 0.8) / 0.8)) : lerp(0.3, 0.75, easeInOut((t - 2.6) / 0.7))) });
    await runFrames(page, 3, async () => setView(page, await view(0)));
    await begin();
    await film(page, {
      name: 'gyro-loop', seconds: 5.5, view,
      stills: stills && [0.3, 1, 1.4, 1.8, 2.2, 2.6, 3.2, 4],
      note: { page: 'gyrolane.html?tracking=preview&seed=4' },
    });
    noteMarks('gyro-loop', await marks());
    await context.close();
  },

  /** Crossover: Quar flies over its own road as Tock rides through under it; `over` is the middle of the gap. */
  async 'gyro-cross'(browser, stills) {
    const { context, page, onIt, watch, begin, marks, racing } = await openGyrolane(browser, { track: 'cross' });
    await racing(`
      const { ribbon } = race;
      const [from, to] = ribbon.jumps[0].gap;
      const middle = ribbon.at((from + to) / 2);
      // The road under it: the sample nearest the gap's middle as seen from above, lower down.
      const under = ribbon.samples.filter((q) => q.P[1] < middle.P[1] - 0.1).sort((a, b) => Math.hypot(a.P[0] - middle.P[0], a.P[2] - middle.P[2]) - Math.hypot(b.P[0] - middle.P[0], b.P[2] - middle.P[2]))[0].s;
      put(0, from - 1.5, 0.93); put(3, under - 1.62, 0.93); put(2, from - 2.4, 0.93); put(1, under - 2.35, 0.9);`);
    await watch(`
      const { you, ribbon } = race;
      const [from, to] = ribbon.jumps[0].gap;
      if (!marks.over && ribbon.within(you.s, [(from + to) / 2, to])) { marks.over = t; marks.mode = you.mode; marks.under = race.pose(race.bots[3]).at.map((v) => +v.toFixed(2)); }
      if (you.falls) marks.fell = t;`);
    const [eye, close, look] = await onIt([[-0.42, 0.34, 0.66], [-0.3, 0.27, 0.56], [0.02, 0.15, 0.02]]);
    const view = (t) => aim(lerp3(eye, close, easeInOut(t / 3.5)), look);
    await runFrames(page, 3, () => setView(page, view(0)));
    await begin();
    await film(page, {
      name: 'gyro-cross', seconds: 4, view,
      stills: stills && [0.8, 1.2, 1.5, 1.7, 1.9, 2.4],
      note: { page: 'gyrolane.html?tracking=preview&seed=4&track=cross' },
    });
    noteMarks('gyro-cross', await marks());
    await context.close();
  },

  /** Three of them through the corkscrew towards the phone, one behind the other, seen from its end; `upside` is when Quar hangs from it. */
  async 'gyro-roll'(browser, stills) {
    const { context, page, onIt, watch, begin, marks, racing } = await openGyrolane(browser, { track: 'roll' });
    await racing(`
      const [from] = race.ribbon.rolls[0];
      put(2, from - 0.72, 0.95, -0.02); put(0, from - 0.95, 0.95); put(3, from - 1.2, 0.95, 0.02); put(1, from - 2.6, 0.9);`);
    await watch(`
      const { you, ribbon } = race;
      if (!marks.upside && you.mode === 'ride' && ribbon.near(you.s).N[1] < -0.97) marks.upside = t;
      if (you.falls) marks.fell = t;`);
    const [eye, close, look] = await onIt([[-0.76, 0.42, -0.17], [-0.68, 0.38, -0.15], [0.1, 0.2, -0.45]]);
    const view = lookAfter(page, { eye: (t) => lerp3(eye, close, easeInOut(t / 3)), rest: look, share: (t) => lerp(0.35, 0.85, ease((t - 1.5) / 0.6)), lag: 0.1 });
    await runFrames(page, 3, async () => setView(page, await view(0)));
    await begin();
    await film(page, {
      name: 'gyro-roll', seconds: 4, view,
      stills: stills && [0.5, 1, 1.3, 1.6, 1.9, 2.3],
      note: { page: 'gyrolane.html?tracking=preview&seed=4&track=roll' },
    });
    noteMarks('gyro-roll', await marks());
    await context.close();
  },

  /** Off the top of the tower and down over the town; `lip` is when Quar leaves it, `landed` when it is down. */
  async 'gyro-tower'(browser, stills) {
    const { context, page, onIt, watch, begin, marks, racing } = await openGyrolane(browser, { track: 'tower' });
    await racing(`
      const { gap: [from] } = race.ribbon.jumps[0];
      put(0, from - 1.35, 0.9); put(2, from - 1.75, 0.9, 0.02); put(1, from - 3.2, 0.85); put(3, from - 3.6, 0.85);`);
    await watch(`
      const { you, ribbon } = race;
      const { gap, landing } = ribbon.jumps[0];
      if (!marks.lip && ribbon.within(you.s, gap)) marks.lip = t;
      if (marks.lip && !marks.landed && you.mode === 'ride' && ribbon.apart(gap[1], you.s) > -0.05 && t > marks.lip + 0.2) marks.landed = t;
      if (you.falls) marks.fell = t;`);
    const [eye, close, rest] = await onIt([[0.04, 0.44, 0.52], [-0.06, 0.29, 0.44], [0.02, 0.26, -0.3]]);
    const view = lookAfter(page, { eye: (t) => lerp3(eye, close, easeInOut((t - 0.6) / 2)), rest, share: 0.7, lag: 0.1 });
    await runFrames(page, 3, async () => setView(page, await view(0)));
    await begin();
    await film(page, {
      name: 'gyro-tower', seconds: 4.5, view,
      stills: stills && [0.6, 1.2, 1.5, 1.8, 2.1, 2.6, 3.2],
      note: { page: 'gyrolane.html?tracking=preview&seed=4&track=tower' },
    });
    noteMarks('gyro-tower', await marks());
    await context.close();
  },

  /** Grumble loses its balance on the waves, tumbles, and gets up again; `fell` is when it goes, `up` when it stands. */
  async 'gyro-fall'(browser, stills) {
    const { context, page, onIt, watch, begin, marks, racing } = await openGyrolane(browser);
    await racing(`
      const [, after] = race.ribbon.rolls[0];
      put(1, after - 0.05, 0.5); put(0, after - 2.6, 0.9); put(2, after - 3.0, 0.9); put(3, after - 3.4, 0.9);`);
    const [eye, close, rest] = await onIt([[-0.02, 0.3, 0.3], [-0.12, 0.2, 0.17], [-0.2, 0.05, -0.2]]);
    const view = lookAfter(page, { eye: (t) => lerp3(eye, close, easeInOut(t / 2.4)), rest, n: 1, share: 0.9, lag: 0.12 });
    await runFrames(page, 2, async () => setView(page, await view(0)));
    // (Its fall counted from the shot's beginning.)
    await begin();
    await watch(`
      const bot = race.bots[1];
      if (!marks.fell && t >= 0.62) { bot.rollRate = 1; bot.pitchRate = 0; race.fall(bot, 'balance'); marks.fell = t; }
      if (marks.fell && !marks.up && bot.mode === 'ride') marks.up = t;`);
    await film(page, {
      name: 'gyro-fall', seconds: 4, view,
      stills: stills && [0.3, 0.8, 1.1, 1.5, 2, 2.4, 2.8],
      note: { page: 'gyrolane.html?tracking=preview&seed=4' },
    });
    noteMarks('gyro-fall', await marks());
    await context.close();
  },

  /**
   * Two thumbs on the sticks (Chrome's own touches, drawn as fingertips),
   * the left one up, the right one steering Quar over the jump and into
   * the bend after it: the foot of the phone's picture, the transmitter in view.
   */
  async 'gyro-sticks'(browser, stills) {
    const { context, page, racing } = await openGyrolane(browser);
    await page.addStyleTag({ content: '#transmitter, #transmitter * { visibility: visible !important; } #sticks-said { visibility: hidden !important; }' });
    await racing(`
      const { ramp } = race.ribbon.jumps[0];
      put(0, ramp[0] - 0.5, 0.92); put(2, ramp[0] - 0.12, 0.92, 0.03); put(3, ramp[0] - 2.2, 0.9); put(1, ramp[0] - 2.6, 0.9);
      race.you.autopilot = false;`);
    const cdp = await page.context().newCDPSession(page);
    const go = await middleOf(page, 'go-stick');
    const steer = await middleOf(page, 'steer-stick');
    const reach = 43;
    let cam = null;
    const view = async () => {
      const { at, along } = await robotAt(page);
      const eye = [at[0] - along[0] * 0.5, at[1] + 0.46, at[2] - along[2] * 0.5];
      const look = [at[0] + along[0] * 0.14, at[1] - 0.02, at[2] + along[2] * 0.14];
      const a = 1 - Math.exp(-1 / FPS / 0.3);
      cam = cam ? { eye: lerp3(cam.eye, eye, a), look: lerp3(cam.look, look, a * 1.6) } : { eye, look };
      return aim(cam.eye, cam.look);
    };
    let thumb = 0;
    const touch = () => [[go[0], go[1] - reach], [steer[0] + reach * thumb, steer[1]]];
    await touchScreen(page, cdp, 'touchStart', touch());
    await runFrames(page, 6, async () => setView(page, await view()));
    const actions = [];
    for (let i = 0; i <= 88; i += 1) {
      actions.push({ at: i / FPS, run: async () => {
        // Its own driver's steering, by the thumb (right is minus in the race).
        const asked = await page.evaluate(() => { const { race } = window.quarDemo; return race.rivalControl(race.you, 1 / 30).steer; });
        thumb += (Math.max(-0.9, Math.min(0.9, -asked * 1.6)) - thumb) * 0.5;
        await touchScreen(page, cdp, 'touchMove', touch());
      } });
    }
    await film(page, {
      name: 'gyro-sticks', seconds: 3, view, actions,
      stills: stills && [0.1, 0.8, 1.5, 2.2, 2.8],
      note: { page: 'gyrolane.html?tracking=preview&seed=4' },
    });
    console.log(`  gyro-sticks: ${JSON.stringify(await page.evaluate(() => ({ falls: window.quarDemo.race.you.falls, s: window.quarDemo.race.you.s, input: window.quarDemo.race.input })))}`);
    await context.close();
  },

  /** Walking round Corkscrew as the race runs: it stays where it was put. */
  async 'gyro-round'(browser, stills) {
    const { context, page, onIt, racing } = await openGyrolane(browser, { track: 'roll' });
    await racing(`
      const { ramp } = race.ribbon.jumps[0];
      put(2, ramp[0] - 1.05, 0.93); put(0, ramp[0] - 1.35, 0.93); put(3, ramp[0] - 1.75, 0.93, 0.03); put(1, ramp[0] - 2.1, 0.9);`);
    const [middle] = await onIt([[0, 0.08, 0]]);
    const view = (t) => {
      const s = easeInOut(t / 3.4);
      const around = (lerp(-42, 26, s) * Math.PI) / 180;
      const r = lerp(1.5, 1.36, Math.sin(Math.PI * s));
      return aim([middle[0] + r * Math.sin(around), middle[1] + 0.62, middle[2] + r * Math.cos(around)], middle);
    };
    await runFrames(page, 4, () => setView(page, view(0)));
    await film(page, {
      name: 'gyro-round', seconds: 3.4, view,
      stills: stills && [0, 1, 2, 3.2],
      note: { page: 'gyrolane.html?tracking=preview&seed=4&track=roll' },
    });
    await context.close();
  },
};
Object.assign(SHOTS, GYRO_SHOTS);

// --------------------------------------------------------------- Highglass

/** The glass city on the made-up room's table: as large as fits it, its middle at the table's; a place in its own axes, in the room. */
const HIGH_SCALE = 0.93945;
const highAt = (x, y, z) => [x * HIGH_SCALE, -0.75 + y * HIGH_SCALE, -1.6 + z * HIGH_SCALE];

/**
 * Highglass in the made-up room at full detail, put on the table unless
 * `place` is false, at `hour`, its clock stopped, `rain`, `fog` and `wet` as
 * told, and `run` seconds gone by. `city(body, arg)` runs a piece of code on it.
 */
async function openHighglass(browser, { hour = 15, place = true, run = 6, rain = 0, fog = 0, wet = 0 } = {}) {
  const { context, page } = await openRoom(browser, 'highglass.html', '&seed=5&detail=full');
  const table = aim([0, 0.05, -0.55], [0, -0.75, -1.6]);
  await runFrames(page, 30, () => setView(page, table));
  await until(page, () => !document.getElementById('place-btn').disabled && window.quarDemo.highglassNow().fitted, { what: 'the table under the outline' });
  const city = (body, arg) => page.evaluate(([body, arg]) => {
    // eslint-disable-next-line no-new-func
    return new Function('city', 'glass', 'plan', 'arg', body)(window.quarDemo.city, window.quarDemo.glass, window.quarDemo.plan, arg);
  }, [body, arg]);
  await city('city.hour = arg; city.passing = false;', hour);
  if (place) {
    // The room looked round first, for the glass to mirror.
    await press(page, 'place-btn');
    for (const [yaw, pitch] of [[0.9, -0.1], [2.1, 0.1], [3.4, -0.1], [4.6, 0.1], [5.6, -0.2]]) await runFrames(page, 24, () => setView(page, { position: [0, 0.05, -0.55], yaw, pitch }));
    for (let s = 0; s < run; s += 1) await city('for (let k = 0; k < 30; k += 1) { city.step(1 / 30); city.take(); }');
    await city('Object.assign(city, arg, { raining: arg.rain > 0, foggy: arg.fog > 0 });', { rain, fog, wet });
  }
  /** Something noted in every frame filmed: `body` is given the seconds since `begin`, and `marks` to write to. */
  const watch = (body) => page.evaluate((body) => {
    window.__marks = {};
    window.__t = 0;
    const each = new Function('t', 'city', 'plan', 'marks', body);
    window.quarDemo.session.onFrame(({ delta }) => { window.__t += delta; each(window.__t, window.quarDemo.city, window.quarDemo.plan, window.__marks); });
  }, body);
  const begin = () => page.evaluate(() => { window.__t = 0; window.__marks = {}; });
  const marks = () => page.evaluate(() => window.__marks);
  return { context, page, city, watch, begin, marks };
}

/** A view from one place of the city to another, eased: `eyes` and `looks` are pairs. */
const overHigh = (eyes, looks, seconds, shape = easeInOut) => (t) => {
  const s = shape(Math.min(1, t / seconds));
  return aim(highAt(...lerp3(eyes[0], eyes[1], s)), highAt(...lerp3(looks[0], looks[1], s)));
};
const even = (t) => t;

const HIGH_SHOTS = {
  /** The outline on the table, the city put down on the third beat (1.25 s), and down to its front between the towers. */
  async 'high-place'(browser, stills) {
    const { context, page } = await openHighglass(browser, { place: false, hour: 14.6 });
    const view = (t) => {
      const s = easeInOut((t - 0.9) / 4.0);
      return aim(lerp3([0.02, 0.1, -0.5], highAt(-0.3, 0.42, 0.98), s), lerp3(highAt(0, 0.12, 0.02), highAt(0.02, 0.24, 0), s));
    };
    await runFrames(page, 8, () => setView(page, view(0)));
    await film(page, {
      name: 'high-place', seconds: 5.2, view,
      actions: [{ at: 1.25, run: () => press(page, 'place-btn') }],
      stills: stills && [0.6, 1.6, 3, 5],
      note: { page: 'highglass.html?tracking=preview&seed=5' },
    });
    await context.close();
  },

  /** Beside two lanes of the front street in the afternoon: cars go by from one side to the other. */
  async 'high-cars'(browser, stills) {
    const { context, page } = await openHighglass(browser, { hour: 16.4, run: 9 });
    const view = overHigh([[0.2, 0.215, 0.53], [0.13, 0.205, 0.5]], [[0.12, 0.2, 0.1], [0.14, 0.2, 0.1]], 2.7, even);
    await runFrames(page, 12, () => setView(page, view(0)));
    await film(page, { name: 'high-cars', seconds: 2.7, view, stills: stills && [0.1, 0.8, 1.6, 2.4], note: { page: 'highglass.html?tracking=preview&seed=5' } });
    await context.close();
  },

  /** From late afternoon into the night while it is watched: the windows and the signs come on. */
  async 'high-dusk'(browser, stills) {
    const { context, page, city } = await openHighglass(browser, { hour: 17.2 });
    const view = overHigh([[-0.62, 0.3, 0.86], [-0.52, 0.27, 0.8]], [[-0.02, 0.27, 0], [0, 0.27, 0]], 2.7, even);
    await runFrames(page, 12, () => setView(page, view(0)));
    await film(page, {
      name: 'high-dusk', seconds: 2.7,
      view: async (t) => { await city('city.setHour(arg);', lerp(17.2, 21.4, Math.min(1, t / 2.4))); return view(t); },
      stills: stills && [0, 0.8, 1.6, 2.5],
      note: { page: 'highglass.html?tracking=preview&seed=5' },
    });
    await context.close();
  },

  /**
   * A dart flown along the avenue, through the Ring, and on between the towers,
   * seen from behind it, over wet streets: by the controls a person has,
   * pushed towards a line of places (`marks.through`: when it is in the Ring).
   */
  async 'high-ring'(browser, stills) {
    const { context, page, city, watch, begin, marks } = await openHighglass(browser, { hour: 21.6, wet: 1 });
    await city(`
      const darts = city.cars.filter((car) => car.kind === 'dart');
      const dart = darts.find((car) => car.paint === 5) ?? darts.find((car) => car.paint === 1) ?? darts[0];
      city.takeCar(dart.id);
      Object.assign(city.taxi, { x: 0.5, y: 0.215, z: 0.53, way: -1.6, move: [-0.27, 0, 0] });
      // Only it: what else flies there makes way.
      city.touchCars = () => {};
      city.nextCall = () => null;
      city.left = 1e9;
      city.job = null;`);
    await page.evaluate(() => {
      const LINE = [[0.5, 0.215, 0.53], [0.33, 0.205, 0.53], [0.215, 0.195, 0.47], [0.17, 0.175, 0.34], [0.168, 0.16, 0.12], [0.164, 0.158, 0.006], [0.152, 0.165, -0.11], [0.118, 0.185, -0.212], [0.05, 0.205, -0.238], [-0.09, 0.24, -0.254], [-0.24, 0.285, -0.248], [-0.33, 0.33, -0.235], [-0.34, 0.4, -0.12]];
      const { city } = window.quarDemo;
      let at = 0;
      const place = (s) => { const i = Math.min(LINE.length - 2, Math.floor(s)); const f = Math.min(1, s - i); return LINE[i].map((v, k) => v + (LINE[i + 1][k] - v) * f); };
      const fly = city.fly.bind(city);
      city.fly = () => {
        const { taxi } = city;
        while (at < LINE.length - 1.01 && Math.hypot(...place(at).map((v, k) => v - [taxi.x, taxi.y, taxi.z][k])) < 0.075) at += 0.02;
        const to = place(at).map((v, k) => v - [taxi.x, taxi.y, taxi.z][k]);
        const far = Math.hypot(...to) || 1;
        fly((to[0] / far), Math.max(-1, Math.min(1, (to[1] / far) * 1.7)), (to[2] / far));
      };
    });
    await watch('if (marks.through === undefined && city.taxi.z < plan.ring.z) marks.through = t; marks.bumps = (marks.bumps ?? 0) + (city.taxi.hit > 0.49 ? 1 : 0);');
    let cam = null;
    const view = async () => {
      const { at, move } = await city('const t = city.taxi; return { at: [t.x, t.y, t.z], move: t.move };');
      const long = Math.hypot(...move) || 1;
      const way = move.map((v) => v / long);
      const eye = [at[0] - way[0] * 0.086, at[1] - way[1] * 0.06 + 0.026, at[2] - way[2] * 0.086];
      const look = [at[0] + way[0] * 0.1, at[1] + way[1] * 0.08 + 0.012, at[2] + way[2] * 0.1];
      const a = 1 - Math.exp(-1 / FPS / 0.13);
      cam = cam ? { eye: lerp3(cam.eye, eye, a), look: lerp3(cam.look, look, Math.min(1, a * 1.5)) } : { eye, look };
      return aim(highAt(...cam.eye), highAt(...cam.look));
    };
    await runFrames(page, 3, async () => setView(page, await view()));
    await begin();
    await film(page, { name: 'high-ring', seconds: 6.4, view, stills: stills && [0.3, 1.4, 2.2, 2.8, 3.6, 4.6, 5.6], note: { page: 'highglass.html?tracking=preview&seed=5' } });
    noteMarks('high-ring', await marks());
    await context.close();
  },

  /** Tidewell from beside the city at night: its glass clears from the street up, the fish and the people in it. */
  async 'high-open'(browser, stills) {
    const { context, page, city } = await openHighglass(browser, { hour: 21.3, wet: 0.4 });
    const view = overHigh([[0.72, 0.15, -0.12], [0.585, 0.255, -0.17]], [[0.365, 0.12, -0.292], [0.365, 0.235, -0.292]], 2.7);
    await runFrames(page, 10, () => setView(page, view(0)));
    await film(page, {
      name: 'high-open', seconds: 2.7, view,
      actions: [{ at: 0.1, run: () => city("city.open('tidewell');") }],
      stills: stills && [0, 0.7, 1.4, 2.5],
      note: { page: 'highglass.html?tracking=preview&seed=5' },
    });
    await context.close();
  },

  /** Rain at night, low over the front street: the signs mirrored in it. */
  async 'high-rain'(browser, stills) {
    const { context, page } = await openHighglass(browser, { hour: 22.6, rain: 1, wet: 1, run: 9 });
    const view = overHigh([[-0.02, 0.125, 0.63], [0.0, 0.105, 0.56]], [[0.035, 0.065, 0.1], [0.045, 0.07, 0.1]], 2.7, even);
    await runFrames(page, 20, () => setView(page, view(0)));
    await film(page, { name: 'high-rain', seconds: 2.7, view, stills: stills && [0.1, 1.3, 2.5], note: { page: 'highglass.html?tracking=preview&seed=5' } });
    await context.close();
  },

  /** Two thumbs on the page's own sticks bring somebody home: down on the pad, and paid (`marks.paid`). */
  async 'high-sticks'(browser, stills) {
    const { context, page, city, watch, begin, marks } = await openHighglass(browser, { hour: 20.9 });
    await page.addStyleTag({ content: '#transmitter, #transmitter * { visibility: visible !important; } #next-btn, #next-btn * { visibility: hidden !important; } #fare, #fare * { visibility: visible !important; } #sticks-said { visibility: hidden !important; }' });
    await city(`
      const cab = city.cars.find((car) => car.kind === 'cab' && car.mode === 'lane');
      window.quarDemo.takeCar(cab.id);
      for (let k = 0; k < 90; k += 1) city.step(1 / 60);
      const { job } = city;
      const { padBy } = plan;
      Object.assign(job, { state: 'aboard', from: padBy.stack, to: padBy.baths, wish: 'gentle', board: 0, seconds: 6, long: 0.62, par: 12, bumps: 0, shaken: 0 });
      job.who.name = 'Juno';
      city.waiting = city.waiting.filter((who) => who !== job.who);
      Object.assign(city.taxi, { x: -0.33, y: 0.25, z: 0.45, pad: null, way: 1.5, move: [0.05, 0, 0], ask: [0, 0, 0] });
      city.touchCars = () => {};
      city.take();`);
    await page.evaluate(() => { window.__pilot = new window.quarDemo.Pilot(window.quarDemo.city); });
    await watch("if (marks.paid === undefined && city.job === null) marks.paid = t; if (marks.down === undefined && city.taxi.pad) marks.down = t;");
    const cdp = await page.context().newCDPSession(page);
    const climb = await middleOf(page, 'climb-stick');
    const fly = await middleOf(page, 'fly-stick');
    const reach = 40;
    let cam = null;
    const view = async () => {
      const at = await city('const t = city.taxi; return [t.x, t.y, t.z];');
      const eye = [at[0] * 0.85 - 0.01, at[1] * 0.8 + 0.13, at[2] + 0.21];
      const look = [at[0], at[1] - 0.045, at[2] - 0.02];
      const a = 1 - Math.exp(-1 / FPS / 0.3);
      cam = cam ? { eye: lerp3(cam.eye, eye, a), look: lerp3(cam.look, look, a) } : { eye, look };
      return aim(highAt(...cam.eye), highAt(...cam.look));
    };
    let thumbs = [0, 0, 0];
    const touch = () => [[climb[0], climb[1] - reach * thumbs[2]], [fly[0] + reach * thumbs[0], fly[1] - reach * thumbs[1]]];
    await touchScreen(page, cdp, 'touchStart', touch());
    await runFrames(page, 3, async () => setView(page, await view()));
    await begin();
    const actions = [];
    for (let i = 0; i <= 180; i += 1) {
      actions.push({ at: i / FPS, run: async () => {
        // What the Pilot would ask, as pushes of the sticks seen from here: across and away.
        const asked = await page.evaluate(() => {
          const { camera, city, THREE } = window.quarDemo;
          if (!city.job) return [0, 0, 0];
          const [x, y, z] = window.__pilot.steer(0.85);
          const away = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).setY(0).normalize();
          const right = new THREE.Vector3(-away.z, 0, away.x);
          return [x * right.x + z * right.z, x * away.x + z * away.z, y];
        });
        thumbs = thumbs.map((v, k) => v + (Math.max(-1, Math.min(1, asked[k])) - v) * 0.45);
        await touchScreen(page, cdp, 'touchMove', touch());
      } });
    }
    await film(page, { name: 'high-sticks', seconds: 6, view, actions, stills: stills && [0.2, 1.4, 2.6, 3.8, 5, 5.9], note: { page: 'highglass.html?tracking=preview&seed=5' } });
    noteMarks('high-sticks', await marks());
    await context.close();
  },

  /** Walking round the whole city at night, a little fog between the towers: it stays where it was put. */
  async 'high-round'(browser, stills) {
    const { context, page } = await openHighglass(browser, { hour: 22, wet: 0.6, fog: 0.26 });
    const middle = highAt(0, 0.23, 0);
    const view = (t) => {
      const s = t / 2.7;
      const around = (lerp(-34, 22, s) * Math.PI) / 180;
      return aim([middle[0] + 1.12 * Math.sin(around), middle[1] + 0.28, middle[2] + 1.12 * Math.cos(around)], middle);
    };
    await runFrames(page, 10, () => setView(page, view(0)));
    await film(page, { name: 'high-round', seconds: 2.7, view, stills: stills && [0, 0.9, 1.8, 2.6], note: { page: 'highglass.html?tracking=preview&seed=5' } });
    await context.close();
  },
};
Object.assign(SHOTS, HIGH_SHOTS);

// --------------------------------------------------------------- TestoRace

/** The middle of the made-up room's table top, where the arena goes. */
const RING = [0, -0.75, -1.6];
/** Just before the table, looking down on it. */
const RING_FROM = [0.12, -0.02, -0.55];

/**
 * TestoRace in the made-up room, its arena on the table (unless `place` is
 * false), a race on (`racing`), everyone driven by the trucks' own driver.
 * `race` is then moved on by the page alone, frame by frame. `put` in the
 * page's code sets a truck on the way: number `n` at `s`, on its way at `v`,
 * `d` to the left of the middle, `flips` over the next jump.
 */
async function openTesto(browser, { track = 'dust', truck = 'quar', place = true, night = false } = {}) {
  const { context, page } = await openRoom(browser, 'testorace.html', `&seed=4&detail=full&track=${track}&truck=${truck}`);
  // (The words over the view, "Go!" and the like, are the page's own: the cut says its own.)
  await page.addStyleTag({ content: '#banner { visibility: hidden !important; }' });
  await runFrames(page, 20, () => setView(page, aim(RING_FROM, RING)));
  await until(page, () => !document.getElementById('place-btn').disabled && window.quarDemo.testoNow().fitted, { what: 'the table under the outline', tries: 600 });
  await page.evaluate(() => {
    window.__marks = {};
    window.__t = 0;
    window.quarDemo.session.onFrame(({ delta }) => {
      window.__t += delta;
      window.__watch?.(window.__t, window.quarDemo.race, window.__marks);
    });
    window.__put = (n, s, v, d = 0, flips = false) => {
      const { race } = window.quarDemo;
      const one = race.trucks[n];
      race.standAt(one, race.course.wrap(s), d);
      const q = race.course.at(one.s);
      Object.assign(one, { v: [q.tx * v, 0, q.tz * v], speed: v, along: s, furthest: s, lane: d, nitro: flips ? 1 : 0.2, plan: flips ? 'flip' : null, planned: -1, lostParts: 0, harm: 0 });
      const jump = race.course.jumps.find((j) => { const far = race.course.apart(one.s, j.lip); return far > 0 && far < 0.6; });
      if (jump) one.planned = jump.s + one.laps * 100;
    };
  });
  const placeIt = () => press(page, 'place-btn');
  if (place) {
    await placeIt();
    await until(page, () => window.quarDemo.testoNow().placed, { what: 'the arena' });
    if (night) { await page.evaluate(() => window.quarDemo.setNight(true)); await runFrames(page, 60); }
  }
  const onIt = (points) => page.evaluate((points) => points.map((at) => window.quarDemo.set.toWorld(at).toArray()), points);
  const watch = (body) => page.evaluate((body) => { window.__watch = new Function('t', 'race', 'marks', body); }, body);
  const begin = () => page.evaluate(() => { window.__t = 0; window.__marks = {}; });
  const marks = () => page.evaluate(() => window.__marks);
  /** Past the lights at once, everyone put where the shot wants them. */
  const racing = async (body = '') => {
    await press(page, 'race-btn');
    await page.evaluate((body) => {
      const { race } = window.quarDemo;
      race.autopilot = true;
      Object.assign(race, { phase: 'racing', clock: 0, left: 0 });
      new Function('race', 'put', body)(race, window.__put);
    }, body);
  };
  return { context, page, placeIt, onIt, watch, begin, marks, racing };
}

/** Where a truck is now, and which way it goes, in the room. */
function truckAt(page, n = 0) {
  return page.evaluate((n) => {
    const { race, set } = window.quarDemo;
    const truck = race.trucks[n];
    const q = race.course.at(truck.s);
    const zero = set.toWorld([0, 0, 0]);
    return { at: set.toWorld(truck.p).toArray(), along: set.toWorld([q.tx, 0, q.tz]).sub(zero).normalize().toArray() };
  }, n);
}

/** Looking after a truck, as a head turns: `share` of the way from `rest` to it, eased by `lag` seconds. */
function lookAfterTruck(page, { eye, rest, n = 0, share = 0.7, lag = 0.12 }) {
  let look = null;
  return async (t) => {
    const { at } = await truckAt(page, n);
    const wanted = lerp3(rest, at, typeof share === 'function' ? share(t) : share);
    look = look ? lerp3(look, wanted, 1 - Math.exp(-1 / FPS / lag)) : wanted;
    return aim(typeof eye === 'function' ? eye(t) : eye, look);
  };
}

const TESTO_SHOTS = {
  /** The outline on the table, the arena put down on it at 1 s, and down over the low stand, the trucks at play. */
  async 'testo-place'(browser, stills) {
    const { context, page, placeIt, onIt } = await openTesto(browser, { place: false });
    let [middle, end, look] = [null, null, null];
    const view = async (t) => {
      if (!middle && t > 1.1) [middle, end] = await onIt([[0, 0.02, 0], [0.12, 0.34, 0.56]]);
      const drift = lerp3(RING_FROM, [0.06, -0.08, -0.62], Math.min(1, t / 1.1));
      if (!middle) return aim(drift, RING);
      // Turning after Kettle Black, who leads.
      const wanted = lerp3(middle, (await truckAt(page, 3)).at, 0.6 * easeInOut((t - 1.1) / 1.6));
      look = look ? lerp3(look, wanted, 1 - Math.exp(-1 / FPS / 0.3)) : RING;
      return aim(lerp3(drift, end, easeInOut((t - 1.1) / 3.2)), look);
    };
    await runFrames(page, 10, async () => setView(page, await view(0)));
    await film(page, {
      name: 'testo-place', seconds: 4.6, view,
      actions: [{ at: 0.97, run: placeIt }],
      stills: stills && [0.3, 1.1, 1.8, 2.4, 3, 3.5, 4, 4.4],
      note: { page: 'testorace.html?tracking=preview&seed=4&detail=full' },
    });
    await context.close();
  },

  /** Low before the four at the line: the lights, a second apart, green 3 s in, and away past the phone; `go` is the green. */
  async 'testo-lights'(browser, stills) {
    const { context, page, onIt, watch, begin, marks } = await openTesto(browser);
    const [eye, near, rest] = await onIt([[0.04, 0.13, 0.33], [-0.05, 0.07, 0.31], [-0.29, 0.03, 0.22]]);
    const view = lookAfterTruck(page, { eye: (t) => lerp3(eye, near, easeInOut(t / 3)), rest, share: (t) => 0.8 * ease((t - 3.1) / 0.4), lag: 0.1 });
    await runFrames(page, 3, async () => setView(page, await view(0)));
    await press(page, 'race-btn');
    await page.evaluate(() => { window.quarDemo.race.autopilot = true; });
    await begin();
    await watch("if (!marks.go && race.phase === 'racing') marks.go = t;");
    await film(page, {
      name: 'testo-lights', seconds: 5, view,
      stills: stills && [0.3, 1.5, 3, 3.3, 3.7, 4.2, 4.8],
      note: { page: 'testorace.html?tracking=preview&seed=4&detail=full' },
    });
    noteMarks('testo-lights', await marks());
    await context.close();
  },

  /** Quarter Ton off the ramp, not fast enough, and down on the row of old cars; `crush` is when the first gives way. */
  async 'testo-crush'(browser, stills) {
    const { context, page, onIt, watch, begin, marks, racing } = await openTesto(browser);
    await racing('const { lip } = race.course.jumps[0]; put(0, lip - 0.25, 0.4); put(1, lip + 0.9, 0.4, 0.015); put(2, lip + 1.2, 0.4); put(3, lip + 1.5, 0.4); race.autopilot = false; Object.defineProperty(race.input, "throttle", { get: () => 0.3, set() {} });');
    await watch('if (!marks.crush && race.course.cars.slice(0, 5).some((car) => car.crush > 0.2)) marks.crush = t;');
    const [eye, close, rest] = await onIt([[0.36, 0.1, 0.33], [0.3, 0.065, 0.31], [0.1, 0.03, 0.22]]);
    const view = lookAfterTruck(page, { eye: (t) => lerp3(eye, close, easeInOut(t / 2.6)), rest, share: 0.35 });
    await runFrames(page, 2, async () => setView(page, await view(0)));
    await begin();
    await film(page, {
      name: 'testo-crush', seconds: 4.5, view,
      stills: stills && [0.4, 0.9, 1.2, 1.5, 1.8, 2.1, 2.5, 3],
      note: { page: 'testorace.html?tracking=preview&seed=4&detail=full' },
    });
    noteMarks('testo-crush', await marks());
    await context.close();
  },

  /** Crossfire: Quarter Ton turns over backwards above the crossing, Granny Smash over it the other way; `upside` is when its wheels are up, `landed` when it is down. */
  async 'testo-flip'(browser, stills) {
    const { context, page, onIt, watch, begin, marks, racing } = await openTesto(browser, { track: 'cross' });
    await racing();
    // Run-ups tried on the shot's own frame times, until one lands a backflip; then set up again for the camera.
    const found = await page.evaluate(() => {
      const { race } = window.quarDemo;
      const [{ lip }] = race.course.jumps;
      const set = ([v, back, behind]) => {
        race.start(5);
        Object.assign(race, { phase: 'racing', clock: 0, left: 0 });
        window.__put(0, lip - back, v, 0, true);
        window.__put(2, lip - back - behind, 0.45, 0, true);
        window.__put(1, lip + 1.05, 0.4);
        window.__put(3, lip + 1.4, 0.4);
      };
      const times = [];
      for (const count of [2, 135]) for (let i = 0; i < count; i += 1) times.push((Math.round(((i + 1) * 1000) / 30) - Math.round((i * 1000) / 30)) / 1000);
      for (const back of [0.7, 0.75, 0.65, 0.8]) {
        for (const behind of [0.9, 0.7, 1.1]) {
          for (let v = 0.36; v < 0.62; v += 0.02) {
            set([v, back, behind]);
            let [flips, wrecks] = [0, 0];
            for (const dt of times) {
              race.step(dt);
              for (const event of race.takeEvents()) {
                if (event.bot === 0 && event.type === 'stunt' && event.kind === 'backflip') flips += 1;
                if (event.type === 'wreck') wrecks += 1;
              }
            }
            if (flips && !wrecks) { set([v, back, behind]); return { v, back, behind }; }
          }
        }
      }
      return null;
    });
    if (!found) throw new Error('no run-up lands a backflip');
    console.log(`  testo-flip: run up from ${JSON.stringify(found)}`);
    await watch(`
      const { you } = race;
      if (!marks.upside && Math.abs(you.turnedBy) > Math.PI * 0.9) marks.upside = t;
      if (marks.upside && !marks.landed && you.on > 1) { marks.landed = t; marks.stunts = you.stunts; }`);
    const [eye, close, rest] = await onIt([[0.1, 0.075, 0.25], [0.07, 0.06, 0.2], [0.0, 0.085, 0]]);
    const view = lookAfterTruck(page, { eye: (t) => lerp3(eye, close, easeInOut(t / 2.6)), rest, share: 0.55 });
    await runFrames(page, 2, async () => setView(page, await view(0)));
    await begin();
    await film(page, {
      name: 'testo-flip', seconds: 4.5, view,
      stills: stills && [0.4, 0.8, 1.1, 1.3, 1.5, 1.7, 2, 2.5],
      note: { page: 'testorace.html?tracking=preview&seed=4&detail=full&track=cross' },
    });
    noteMarks('testo-flip', await marks());
    await context.close();
  },

  /** Cold Crush after dark: along the stands as the floodlights come on and the pack goes by. */
  async 'testo-night'(browser, stills) {
    const { context, page, onIt, racing } = await openTesto(browser, { track: 'snow' });
    await racing('put(0, 0.05, 0.4); put(3, -0.2, 0.4, 0.015); put(2, -0.45, 0.4, -0.015); put(1, 1.35, 0.4);');
    const [middle, low, rise] = await onIt([[0, 0.05, 0], [-0.55, 0.3, 0.72], [0.42, 0.36, 0.78]]);
    const view = (t) => aim(lerp3(low, rise, easeInOut(t / 3.6)), middle);
    await runFrames(page, 2, () => setView(page, view(0)));
    await film(page, {
      name: 'testo-night', seconds: 3.6, view,
      actions: [{ at: 0.44, run: () => page.evaluate(() => window.quarDemo.setNight(true)) }],
      stills: stills && [0.1, 0.8, 1.4, 2, 2.8, 3.5],
      note: { page: 'testorace.html?tracking=preview&seed=4&detail=full&track=snow' },
    });
    await context.close();
  },

  /**
   * Two thumbs on the sticks (Chrome's own touches, drawn as fingertips),
   * the left one up, the right one steering Quarter Ton round Mudslinger,
   * the phone following it: the foot of the phone's picture.
   */
  async 'testo-sticks'(browser, stills) {
    const { context, page, racing } = await openTesto(browser, { track: 'mud' });
    await page.addStyleTag({ content: '#transmitter, #transmitter * { visibility: visible !important; } #sticks-said { visibility: hidden !important; }' });
    await racing('put(0, -0.1, 0.38); put(2, 0.16, 0.38, 0.02); put(3, 0.36, 0.38, -0.02); put(1, -0.5, 0.38);');
    const cdp = await page.context().newCDPSession(page);
    const go = await middleOf(page, 'go-stick');
    const steer = await middleOf(page, 'steer-stick');
    const reach = 43;
    let cam = null;
    const view = async () => {
      const { at, along } = await truckAt(page);
      const eye = [at[0] - along[0] * 0.34, at[1] + 0.3, at[2] - along[2] * 0.34];
      const look = [at[0] + along[0] * 0.1, at[1] - 0.03, at[2] + along[2] * 0.1];
      const a = 1 - Math.exp(-1 / FPS / 0.35);
      cam = cam ? { eye: lerp3(cam.eye, eye, a), look: lerp3(cam.look, look, a * 1.5) } : { eye, look };
      return aim(cam.eye, cam.look);
    };
    let thumb = 0;
    const touch = () => [[go[0], go[1] - reach], [steer[0] + reach * thumb, steer[1]]];
    await touchScreen(page, cdp, 'touchStart', touch());
    await runFrames(page, 6, async () => setView(page, await view()));
    await page.evaluate(() => { window.quarDemo.race.autopilot = false; });
    const actions = [];
    for (let i = 0; i <= 88; i += 1) {
      actions.push({ at: i / FPS, run: async () => {
        // Its own driver's steering, by the thumb (right is minus in the race).
        const asked = await page.evaluate(() => {
          const { race } = window.quarDemo;
          const { you } = race;
          const was = { ...you.control };
          race.think(you, 0);
          const { steer } = you.control;
          Object.assign(you.control, was);
          return steer;
        });
        thumb += (Math.max(-0.95, Math.min(0.95, -asked * 1.2)) - thumb) * 0.5;
        await touchScreen(page, cdp, 'touchMove', touch());
      } });
    }
    await film(page, {
      name: 'testo-sticks', seconds: 3, view, actions,
      stills: stills && [0.1, 0.8, 1.5, 2.2, 2.8],
      note: { page: 'testorace.html?tracking=preview&seed=4&detail=full&track=mud' },
    });
    await context.close();
  },
};
Object.assign(SHOTS, TESTO_SHOTS);

// -------------------------------------------------------------- Bangerdome

/**
 * Bangerdome in the made-up room, its dome on the table (unless `place` is
 * false), `arena`, `mode` and the vehicle that is yours chosen by the address.
 * `fight` begins a bout past its lights, everyone driven by their own drivers
 * but those that `script` in the page's code drives: `script[id] = (car, t) =>
 * control`. `put(id, x, z, turn, v, more)` sets one down on its way, `turn` in
 * degrees (0 to the right, 90 away from the one who watches); `mark(type)`
 * keeps when a thing told first happens; `away(...ids)` puts others aside.
 */
async function openBanger(browser, { arena = 'heap', mode = 'battle', car = 'quar', place = true, night = false } = {}) {
  const { context, page } = await openRoom(browser, 'bangerdome.html', `&seed=4&detail=full&arena=${arena}&mode=${mode}&car=${car}`);
  // (The words over the view, "Knocked out!" and the like, are the page's own: the cut says its own.)
  await page.addStyleTag({ content: '#banner { visibility: hidden !important; }' });
  await runFrames(page, 20, () => setView(page, aim(RING_FROM, RING)));
  await until(page, () => !document.getElementById('place-btn').disabled && window.quarDemo.domeNow().fitted, { what: 'the table under the outline', tries: 600 });
  await page.evaluate(async () => {
    const { stand } = await import('/assets/quar-bangerdome-drive.js');
    window.__marks = {};
    window.__t = 0;
    window.__script = {};
    window.quarDemo.session.onFrame(({ delta }) => { window.__t += delta; window.__watch?.(window.__t, window.quarDemo.bout, window.__marks); });
    /** Notes what a bout tells, and lets the script drive whom it names. */
    window.__led = () => {
      const { bout } = window.quarDemo;
      if (bout.led) return bout;
      bout.led = true;
      const [tell, think] = [bout.tell.bind(bout), bout.think.bind(bout)];
      bout.tell = (type, car, more) => {
        const id = car === null ? null : typeof car === 'number' ? car : car.id;
        const name = id === null ? type : `${type}${id}`;
        if (window.__marks[name] === undefined) window.__marks[name] = +window.__t.toFixed(3);
        if (type === 'burst') (window.__marks.bursts ??= []).push(+window.__t.toFixed(3));
        tell(type, car, more);
      };
      bout.think = (car, h) => { const lead = window.__script[car.id]; if (lead) Object.assign(car.control, { throttle: 0, steer: 0, nitro: false, fire: false, trick: false }, lead(car, window.__t, bout)); else think(car, h); };
      return bout;
    };
    window.__put = (id, x, z, turn, v = 0, more = {}) => {
      const { bout } = window.quarDemo;
      const car = bout.by(id);
      const a = (turn * Math.PI) / 180;
      stand(car, bout.ground, x, z, a);
      Object.assign(car, { v: [Math.cos(a) * v, 0, -Math.sin(a) * v], speed: v, safe: 0, nitro: 1, mode: 'drive' }, more);
      return car;
    };
  });
  const placeIt = () => press(page, 'place-btn');
  if (place) {
    await placeIt();
    await until(page, () => window.quarDemo.domeNow().placed, { what: 'the dome' });
    if (night) { await page.evaluate(() => window.quarDemo.setNight(true)); await runFrames(page, 60); }
  }
  const onIt = (points) => page.evaluate((points) => points.map((at) => window.quarDemo.set.toWorld(at).toArray()), points);
  const begin = () => page.evaluate(() => { window.__t = 0; for (const key of Object.keys(window.__marks)) delete window.__marks[key]; });
  const marks = () => page.evaluate(() => window.__marks);
  const watch = (body) => page.evaluate((body) => { window.__watch = new Function('t', 'bout', 'marks', body); }, body);
  /** Past the lights at once, `sits` left out, everyone put where the shot wants them. */
  const fight = async (body = '', { sits = 8, lights = false } = {}) => {
    await press(page, 'race-btn');
    await runFrames(page, 2);
    await page.evaluate(([body, sits, lights]) => {
      const bout = window.__led();
      bout.start(5, sits);
      bout.autopilot = true;
      if (!lights) Object.assign(bout, { phase: 'on', clock: 1, left: 0 });
      new Function('bout', 'put', 'script', body)(bout, window.__put, window.__script);
      bout.takeEvents();
      // (Nor "Ready?" on the big screen.)
      if (!lights) Object.assign(window.quarDemo.set, { message: null, shown: null });
    }, [body, sits, lights]);
  };
  return { context, page, placeIt, onIt, begin, marks, watch, fight };
}

/** Where a vehicle is now, in the room. */
const carAt = (page, id) => page.evaluate((id) => { const { bout, set } = window.quarDemo; return set.toWorld(bout.by(id).p).toArray(); }, id);

/** Looking after a vehicle, as a head turns: `share` of the way from `rest` to it, eased by `lag` seconds. */
function lookAfterCar(page, { eye, rest, id = 0, share = 0.6, lag = 0.12 }) {
  let look = null;
  return async (t) => {
    const wanted = lerp3(typeof rest === 'function' ? rest(t) : rest, await carAt(page, id), typeof share === 'function' ? share(t) : share);
    look = look ? lerp3(look, wanted, 1 - Math.exp(-1 / FPS / lag)) : wanted;
    return aim(typeof eye === 'function' ? eye(t) : eye, look);
  };
}

/** A shot of a bout: opened, set up by `body`, filmed from `from` to `to` (in the dome's metres), its marks kept. */
async function filmBout(browser, stills, name, { open = {}, body, sits, from, to = from, look, id = null, share = 0.4, lag = 0.12, seconds = 2.4, over = 2, before = 0, at = [0.1, 0.5, 0.9, 1.2, 1.5, 1.9, 2.3], actions = [], watching = null }) {
  const { context, page, onIt, begin, marks, fight, watch } = await openBanger(browser, open);
  await fight(body, { sits });
  const [eye, close, rest] = await onIt([from, to, look]);
  const path = (t) => lerp3(eye, close, easeInOut(t / over));
  const view = id === null ? (t) => aim(path(t), rest) : lookAfterCar(page, { eye: path, rest, id, share, lag });
  if (watching) await watch(watching);
  await runFrames(page, before + 1, async () => setView(page, await view(0)));
  await begin();
  await film(page, { name, seconds, view, actions: actions.map((one) => ({ ...one, run: () => one.run(page) })), stills: stills && at, note: { page: `bangerdome.html?tracking=preview&seed=4&detail=full&arena=${open.arena ?? 'heap'}` } });
  noteMarks(name, await marks());
  await context.close();
}

/** (In a shot's script.) Everyone not named goes round at the back, out of its way; `clear` takes what stands or lies between two corners. */
const REST = 'const clear = (x1, z1, x2, z2) => { const { things, finds } = bout.ground; const into = ({ x, z }) => x > x1 && x < x2 && z > z1 && z < z2; for (const one of things) if (into(one)) one.state = "gone"; for (const one of finds) if (into(one)) Object.assign(one, { what: null, gone: -99 }); }; const rest = (...ids) => bout.cars.filter((car) => !ids.includes(car.id)).forEach((car, k) => { put(car.id, -0.3 + k * 0.12, -0.22 - 0.03 * (k % 2), k % 2 ? 0 : 180, 0.2); });';

const BANGER_SHOTS = {
  /** Quarter Ton and Tippy Tow at each other, head-on; `bang0` when they meet. */
  'banger-ram': (browser, stills) => filmBout(browser, stills, 'banger-ram', {
    body: `${REST} rest(0, 5); clear(-0.4, 0.09, 0.4, 0.4);
      put(0, -0.25, 0.14, 0, 0.42, { harm: 0.48, lostParts: 2 }); put(5, 0.25, 0.14, 180, 0.42, { harm: 0.48, lostParts: 2 });
      script[0] = (car, t) => ({ throttle: t < 0.6 ? 1 : 0, nitro: t < 0.5 }); script[5] = script[0];`,
    from: [0.035, 0.085, 0.35], to: [0.015, 0.07, 0.34], look: [0.012, 0.036, 0.14], seconds: 2, at: [0.15, 0.3, 0.45, 0.55, 0.7, 0.9, 1.2, 1.6],
  }),

  /** A rocket out of Quarter Ton's launcher, and Kettle Black is no more; `out3`. */
  'banger-out': (browser, stills) => filmBout(browser, stills, 'banger-out', {
    body: `${REST} rest(0, 3); clear(-0.4, 0.09, 0.4, 0.4);
      put(0, -0.27, 0.2, 8, 0.3, { item: 'rockets', uses: 3 }); put(3, 0.03, 0.15, 200, 0.14, { harm: 0.97, lostParts: 4 });
      script[0] = (car, t) => ({ throttle: 0.5, fire: t > 0.2 && t < 0.3 }); script[3] = () => ({ throttle: 0.4 });`,
    from: [0.1, 0.055, 0.345], to: [0.06, 0.075, 0.33], look: [0.0, 0.05, 0.14], id: 3, share: 0.6, seconds: 2.2, at: [0, 0.2, 0.35, 0.45, 0.6, 0.8, 1.1, 1.5],
  }),

  /** The outline on the table, the dome put down on it at 1 s, and in over its low side, the cars at play. */
  async 'banger-place'(browser, stills) {
    const { context, page, placeIt, onIt } = await openBanger(browser, { place: false });
    let [middle, end] = [null, null];
    const view = async (t) => {
      if (!middle && t > 1.1) {
        [middle, end] = await onIt([[0, 0.05, 0], [0.1, 0.4, 0.66]]);
        await page.evaluate(() => { window.__led().autopilot = true; });
      }
      const drift = lerp3(RING_FROM, [0.08, -0.04, -0.58], Math.min(1, t / 1.1));
      if (!middle) return aim(drift, RING);
      const s = easeInOut((t - 1.1) / 2.6);
      return aim(lerp3(drift, end, s), lerp3(RING, middle, s));
    };
    await runFrames(page, 10, async () => setView(page, await view(0)));
    await film(page, { name: 'banger-place', seconds: 3.8, view, actions: [{ at: 0.97, run: placeIt }], stills: stills && [0.3, 1.1, 1.5, 2, 2.6, 3.2, 3.7], note: { page: 'bangerdome.html?tracking=preview&seed=4&detail=full' } });
    await context.close();
  },

  /** All eight round Toppleton's fountain: the last lights, green (`go`), and everyone to the middle. */
  async 'banger-lights'(browser, stills) {
    const { context, page, onIt, begin, marks, fight } = await openBanger(browser, { arena: 'town', mode: 'derby' });
    await fight(`for (const car of bout.cars) script[car.id] = (one) => {
        const f = bout.arms.facing(one), [x, , z] = one.p, l = Math.hypot(x, z) || 1;
        if (window.__marks.go === undefined || window.__t - window.__marks.go > 1.1) return { throttle: window.__marks.go === undefined ? 0 : -0.6 };
        return { throttle: 1, nitro: true, steer: Math.max(-1, Math.min(1, 3 * (f[0] * (z / l) - f[1] * (x / l)) * 1)) };
      };`, { lights: true });
    const [eye, near, rest] = await onIt([[0.1, 0.36, 0.74], [0.03, 0.19, 0.44], [0, 0.0, 0.0]]);
    const view = (t) => aim(lerp3(eye, near, easeInOut((t - 0.8) / 3.4)), rest);
    await runFrames(page, 2, () => setView(page, view(0)));
    await begin();
    await film(page, { name: 'banger-lights', seconds: 5, view, stills: stills && [1.6, 2.9, 3.2, 3.5, 3.8, 4, 4.3, 4.8], note: { page: 'bangerdome.html?tracking=preview&seed=4&detail=full&arena=town' } });
    noteMarks('banger-lights', await marks());
    await context.close();
  },

  /** A rocket down the square, and Third Wheel up in the air; `burst0`. */
  'banger-rocket': (browser, stills) => filmBout(browser, stills, 'banger-rocket', {
    open: { arena: 'town' },
    body: `${REST} rest(0, 8); clear(0.03, -0.16, 0.34, 0.4);
      put(0, 0.11, 0.21, 97, 0.1, { item: 'rockets', uses: 3 }); put(8, 0.23, -0.03, 180, 0.17, { harm: 0.35, lostParts: 1 });
      script[0] = (car, t) => ({ throttle: t < 0.8 ? 0.15 : 0, fire: t > 0.5 && t < 0.6 }); script[8] = () => ({ throttle: 0.3 });`,
    sits: 7, from: [0.12, 0.09, 0.35], to: [0.125, 0.08, 0.34], look: [0.085, 0.02, 0.0], id: 8, share: 0.2, seconds: 2.6,
  }),

  /** Duke of Dent's glove, and Third Wheel is elsewhere; `burst4`. */
  'banger-glove': (browser, stills) => filmBout(browser, stills, 'banger-glove', {
    open: { car: 'duke' },
    body: `${REST} rest(4, 8); clear(-0.4, 0.09, 0.4, 0.4);
      put(4, -0.17, 0.16, 0, 0.1, { item: 'glove', uses: 2 }); put(8, -0.01, 0.16, 15, 0.02, { harm: 0.3, lostParts: 1 });
      script[4] = (car, t) => ({ throttle: t < 0.85 ? 0.3 : 0, fire: t > 0.8 && t < 0.9 }); script[8] = () => ({ throttle: 0.04 });`,
    sits: 7, from: [-0.06, 0.075, 0.35], to: [-0.03, 0.07, 0.34], look: [-0.065, 0.034, 0.15], id: 8, share: 0.22, lag: 0.16, seconds: 2.6,
  }),

  /** Three pickles out of Big Dill, one after the other, by floodlight; `bursts`. */
  'banger-pickles': (browser, stills) => filmBout(browser, stills, 'banger-pickles', {
    open: { arena: 'town', car: 'dill', night: true },
    body: `${REST} rest(1, 2, 6); clear(-0.4, 0.06, 0.4, 0.4);
      put(1, -0.17, 0.2, 10, 0.1, { rests: 0 }); put(2, 0.05, 0.14, 170, 0.05, { harm: 0.3 }); put(6, 0.13, 0.19, 120, 0.05, { harm: 0.3 });
      script[1] = (car, t) => ({ throttle: 0.2, trick: t > 0.3 && t < 0.4 }); script[2] = () => ({ throttle: 0.1 }); script[6] = script[2];`,
    from: [-0.07, 0.1, 0.35], to: [-0.04, 0.085, 0.335], look: [-0.045, 0.045, 0.13], seconds: 2.8,
  }),

  /** The crane has found Granny Smash; `grabbed2`. */
  'banger-crane': (browser, stills) => filmBout(browser, stills, 'banger-crane', {
    body: `${REST} rest(2);
      put(2, 0.17, 0.13, 200, 0, { harm: 0.2 }); script[2] = (car, t) => ({ steer: car.mode === 'held' ? Math.sign(Math.sin(t * 9)) * 0.4 : 0 });
`,
    // (Up it goes, and not down again before the shot is over.)
    watching: `const { crane } = bout;
      if (!marks.sent) Object.assign(crane, { p: [0.17, 0.17, 0.13], for: 0, seen: {} }, t > 0.26 ? { phase: 'drops', holds: 2 } : { phase: 'roams' });
      if (t > 0.26) marks.sent ??= t;
      if (crane.phase === 'carries') Object.assign(crane, { to: 4, tugs: 0 });`,
    from: [0.05, 0.05, 0.345], to: [0.0, 0.045, 0.34], look: [0.15, 0.06, 0.1], id: 2, share: 0.65, lag: 0.2, seconds: 2.6,
  }),

  /** Top Deck: off the upper level, a tractor after it, and down onto the lower one; `off` when it goes, `thud` when it lands. */
  'banger-edge': (browser, stills) => filmBout(browser, stills, 'banger-edge', {
    open: { arena: 'deck', car: 'duke' },
    body: `${REST} rest(4, 7);
      for (const thing of bout.ground.things) if (Math.abs(thing.x) < 0.2 && thing.z > -0.1 && thing.z < 0.28) thing.state = 'gone';
      put(4, 0.03, -0.17, 269, 0.42, { harm: 0.3, lostParts: 1 }); put(7, 0.03, -0.27, 269, 0.27, { nitro: 1 });
      script[4] = (car, t) => ({ throttle: car.p[2] < 0.12 ? 1 : 0, nitro: car.p[2] < 0.12 }); script[7] = (car, t) => ({ throttle: car.p[2] < -0.1 ? 1 : -1 });`,
    watching: "const car = bout.by(4); if (marks.off === undefined && car.p[2] > 0.09) marks.off = t; if (marks.off !== undefined && marks.thud === undefined && car.on > 0 && t > marks.off + 0.1) marks.thud = t;",
    from: [-0.1, 0.075, 0.285], to: [-0.11, 0.07, 0.28], look: [0.045, 0.08, 0.09], id: 4, share: 0.4, seconds: 2.4,
  }),

  /** Toppleton's clock tower comes down over whoever is there; `fallen2`. */
  'banger-tower': (browser, stills) => filmBout(browser, stills, 'banger-tower', {
    open: { arena: 'town', car: 'granny' },
    body: `${REST} rest(2, 5);
      bout.cars.forEach((car, k) => { if (car.id !== 2 && car.id !== 5) put(car.id, 0.12 + 0.06 * (k % 4), -0.2 + 0.1 * (k % 3), 180 * (k % 2), 0.2); });
      clear(-0.3, 0.0, 0.0, 0.3); clear(-0.2, -0.15, -0.05, 0.1);
      put(2, -0.2, -0.05, 250, 0.05, { harm: 0.1 }); put(5, -0.36, -0.06, 280, 0.1, { harm: 0.75, lostParts: 4 });
      script[2] = () => ({ throttle: 0.05 }); script[5] = () => ({ throttle: 0.05 });
      const tower = bout.ground.things.find((thing) => thing.type === 'tower'); bout.topple(tower, [0.5, 0.866], 2);`,
    from: [-0.03, 0.075, 0.2], to: [-0.05, 0.07, 0.17], look: [-0.2, 0.07, -0.13], seconds: 3, over: 2.6, at: [0, 0.4, 0.8, 1.1, 1.4, 1.7, 2.1, 2.6],
  }),

  /** Mount Grumble late in its bout, by night: what is left of the island. */
  'banger-lava': (browser, stills) => filmBout(browser, stills, 'banger-lava', {
    open: { arena: 'volcano', night: true },
    body: `bout.clock = 70; bout.ground.lava = bout.ground.arena.lava(70, 90);
      const n = bout.cars.length; bout.cars.forEach((car, k) => { const a = (k / n) * Math.PI * 2 + 0.3; put(car.id, 0.2 * Math.cos(a), 0.16 * Math.sin(a), -((a * 180) / Math.PI) - 90 + 20 * (k % 3), 0.2, { harm: 0.2 + 0.08 * k, lostParts: 1 + (k % 4), item: ['rockets', 'fireworks', 'gun', 'glove'][k % 4], uses: 3 }); });`,
    before: 20, from: [-0.2, 0.2, 0.54], to: [0.1, 0.17, 0.5], look: [0, 0.03, 0], seconds: 2.6, over: 2.6,
  }),
  /**
   * Two thumbs on the sticks and a finger between them (Chrome's own touches,
   * drawn as fingertips): a rocket fired, then the bounce, the phone following
   * Quarter Ton; the foot of the phone's picture. `pressed` holds when.
   */
  async 'banger-sticks'(browser, stills) {
    const { context, page, begin, marks, fight } = await openBanger(browser, { arena: 'town' });
    await page.addStyleTag({ content: '#transmitter, #transmitter * { visibility: visible !important; } #sticks-said { visibility: hidden !important; }' });
    await fight(`${REST} rest(0, 2, 5); clear(-0.3, 0.05, 0.3, 0.2);
      put(0, -0.3, 0.13, 0, 0.3, { item: 'rockets', uses: 3, rests: 0 }); put(2, 0.05, 0.14, 160, 0.1, { harm: 0.4 }); put(5, 0.22, 0.08, 200, 0.05);
      for (const car of bout.cars) script[car.id] = () => ({ throttle: 0.22, steer: 0.1 });`);
    await page.evaluate(() => { window.quarDemo.bout.autopilot = false; });
    const cdp = await page.context().newCDPSession(page);
    const [go, steer, fire, trick] = [await middleOf(page, 'go-stick'), await middleOf(page, 'steer-stick'), await middleOf(page, 'fire-btn'), await middleOf(page, 'trick-btn')];
    let cam = null;
    const view = async () => {
      const { at, along } = await page.evaluate(() => {
        const { bout, set } = window.quarDemo;
        const [x, z] = bout.arms.facing(bout.you), zero = set.toWorld([0, 0, 0]);
        return { at: set.toWorld([bout.you.p[0], 0.02, bout.you.p[2]]).toArray(), along: set.toWorld([x, 0, z]).sub(zero).normalize().toArray() };
      });
      const eye = [at[0] - along[0] * 0.2, at[1] + 0.15, at[2] - along[2] * 0.2 + 0.06];
      const look = [at[0] + along[0] * 0.12, at[1] - 0.02, at[2] + along[2] * 0.12];
      const a = 1 - Math.exp(-1 / FPS / 0.4);
      cam = cam ? { eye: lerp3(cam.eye, eye, a), look: lerp3(cam.look, look, a * 1.4) } : { eye, look };
      return aim(cam.eye, cam.look);
    };
    let [thumb, t] = [0, 0];
    const touch = () => [[go[0], go[1] - 40], [steer[0] + 40 * thumb, steer[1]], ...(t > 0.66 && t < 0.9 ? [fire] : t > 1.8 && t < 2.05 ? [trick] : [])];
    await touchScreen(page, cdp, 'touchStart', touch());
    await runFrames(page, 4, async () => setView(page, await view()));
    await begin();
    let held = 2;
    const actions = Array.from({ length: 90 }, (_, i) => ({ at: i / FPS, run: async () => {
      t = i / FPS;
      // Straight on at whoever is ahead, then round the square.
      const asked = await page.evaluate((t) => {
        const { bout } = window.quarDemo, { you } = bout, [fx, fz] = bout.arms.facing(you);
        const to = t < 1 ? bout.by(2).p : [0.27, 0, -0.1], [dx, dz] = [to[0] - you.p[0], to[2] - you.p[2]], l = Math.hypot(dx, dz) || 1;
        return 2.4 * (fx * (dz / l) - fz * (dx / l));
      }, t);
      thumb += (Math.max(-0.9, Math.min(0.9, asked)) - thumb) * 0.4;
      const points = touch();
      // (Chrome lifts no single finger of several: all of them are, and the two put down again before the next frame.)
      if (points.length < held) await touchScreen(page, cdp, 'touchEnd', []);
      await touchScreen(page, cdp, points.length === held ? 'touchMove' : 'touchStart', points);
      held = points.length;
    } }));
    await film(page, { name: 'banger-sticks', seconds: 3, view, actions, stills: stills && [0.1, 0.7, 1, 1.3, 1.9, 2.3, 2.8], note: { page: 'bangerdome.html?tracking=preview&seed=4&detail=full&arena=town' } });
    noteMarks('banger-sticks', await marks());
    await context.close();
  },

  /** A derby's last knock-out, and at once again on the big screen, slowly, near by; `again` is when the slow one hits. */
  async 'banger-replay'(browser, stills) {
    const { context, page, onIt, begin, marks, fight, watch } = await openBanger(browser, { mode: 'derby', night: true });
    await fight(`${REST} for (const car of bout.cars) if (car.id !== 0 && car.id !== 5) { bout.outs += 1; Object.assign(car, { out: bout.outs, outFor: 60, mode: 'gone', harm: 1 }); }
      for (const thing of bout.ground.things) if (Math.abs(thing.z - 0.16) < 0.06 && Math.abs(thing.x) < 0.3) thing.state = 'gone';
      put(0, -0.34, 0.17, 0, 0.3, { harm: 0.55, lostParts: 3 }); put(5, 0.3, 0.17, 186, 0.2, { harm: 0.97, lostParts: 5 });
      script[0] = (car, t) => ({ throttle: bout.phase === 'on' ? 1 : -0.4, nitro: bout.phase === 'on' }); script[5] = () => ({ throttle: 0.7 });`);
    await watch('const { set } = window.quarDemo; const one = set.replay; if (one && marks.begins === undefined) marks.begins = t; if (one && marks.again === undefined && one.at >= one.hit) marks.again = t;');
    const [eye, near, rest] = await onIt([[0.04, 0.26, 0.2], [0.01, 0.28, 0.02], [0, 0.25, -0.4]]);
    // Until the slow one is about to be shown: the page's own way there.
    await begin();
    await runFrames(page, 4, () => setView(page, aim(eye, rest)));
    await until(page, () => window.__marks.begins !== undefined, { frames: 1, tries: 400, what: 'the replay' });
    await begin();
    const view = (t) => aim(lerp3(eye, near, easeInOut(t / 4.5)), rest);
    await film(page, { name: 'banger-replay', seconds: 5, view, stills: stills && [0.3, 0.9, 1.4, 1.9, 2.4, 2.9, 3.4, 4.2], note: { page: 'bangerdome.html?tracking=preview&seed=4&detail=full' } });
    noteMarks('banger-replay', await marks());
    await context.close();
  },
};
Object.assign(SHOTS, BANGER_SHOTS);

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
