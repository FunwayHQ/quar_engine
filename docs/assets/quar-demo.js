/**
 * Shared helpers for the QUAR demo pages.
 *
 * The demos that place things in the room run on the SDK's AR session
 * (`quar-sdk.js`); the ones that show the engine's insides drive the engine
 * themselves, with these helpers: the page's chrome and readout, the camera
 * and the frames, the motion sensors and the tracker's setup (all four the
 * SDK's own code, re-exported), overlays drawn over a cover-fitted video,
 * and a target of known size placed in the tracker's world.
 */

import {
  ARSession,
  ARSessionError,
  CameraBackdrop,
  COACHING_WORDS,
  Coaching as SessionCoaching,
  FrameRate,
  PointerRay,
  RoomOccluder,
  SettledAdvice,
  SizeGauge,
  XRPanel,
  backdropFromAddress,
  coverRect,
  currentMotionWatcher,
  engineFocal,
  furnishMadeUpRoom,
  onVideoFrame as onEachVideoFrame,
  preferenceFromAddress,
  slowDownAdvice,
  startCamera,
  stopCamera,
  threadFromAddress,
  watchCamera,
} from './quar-sdk.js?v=42bb890cbe';

// The camera, the frames, the motion sensors and the tracker's setup are the
// SDK's (sdk/src/session/engine/, built into quar-sdk.js): the demos that
// show the engine's insides run the same code as the AR session does.
export {
  CameraBackdrop,
  DEFAULT_FIELD_OF_VIEW,
  FrameGrabber,
  FrameRate,
  backdropFromAddress,
  cameraFieldOfView,
  coverRect,
  engineFocal,
  frameTime,
  gyroLabel,
  gyroReadingGiven,
  newTracker,
  noteGyroReading,
  onVideoResize,
  orientationReading,
  processingSize,
  rememberedGyroReading,
  requestSensorAccess,
  rotationReading,
  screenAngle,
  setCameraFieldOfView,
  SettledAdvice,
  slowDownAdvice,
  startCamera,
  stopCamera,
  TOO_FAST_DEG_PER_FRAME,
  TOO_FAST_DEG_PER_S,
  tooFastFor,
  trackFrame,
  TurnMeter,
  wallAxes,
  watchCamera,
  watchMotion,
  watchOrientation,
} from './quar-sdk.js?v=42bb890cbe';

// The `?v=` tags are written by scripts/build-site.py. They tie this file
// to the engine build it was published with, whatever a browser has cached.
const ENGINE_URL = new URL('../pkg/quar_engine.js?v=8d38335e1e', import.meta.url);
const WASM_URL = new URL('../pkg/quar_engine_bg.wasm?v=39899678c5', import.meta.url);
/** The worker that runs the session's tracker off the page's main thread, where it runs there. */
const TRACKER_WORKER_URL = new URL('./quar-engine-worker.js?v=cc41fd03af', import.meta.url);

import { pictureTexture } from './quar-shared.js?v=66e4bd7ac0';

export {
  chosenDetail, deviceStore, drawPixels, keepOnDevice, mayJudge, pictureTexture, readKept, restSounds, SlowFrames,
} from './quar-shared.js?v=66e4bd7ac0';

export const $ = (id) => document.getElementById(id);

/**
 * An error whose message is written for the person holding the phone: the
 * SDK's own (`ARSessionError`), so that what the camera and the session say
 * shows on the start screen the same way.
 */
export const DemoError = ARSessionError;

/**
 * Whether an error's message is written for the person: the SDK's own,
 * from `quar-sdk.js` or from an optional module (`quar-face.js` carries a
 * copy of the same class, so it is told by its name).
 */
function forPeople(err) {
  return Boolean(err) && (err instanceof DemoError || err.name === 'ARSessionError');
}

/** Load and initialise the WASM engine. */
export async function loadEngine() {
  try {
    const engine = await import(ENGINE_URL.href);
    await engine.default({ module_or_path: WASM_URL });
    return engine;
  } catch (err) {
    throw new DemoError('The tracking engine did not load. Check the connection and reload the page.', err);
  }
}

/**
 * Load Three.js through the page's import map: a copy hosted with the site
 * (`assets/vendor/`, release 187, MIT), so the demos depend on no one
 * else's server. Loaded on demand so that a failure produces a message on
 * the start screen instead of a page whose button silently does nothing.
 */
export async function loadThree() {
  try {
    return await import('three');
  } catch (err) {
    throw new DemoError('The 3D library did not load. Check the connection and reload the page.', err);
  }
}

// --------------------------------------------------------------- frames

/**
 * Call `onFrame(at, metadata)` once per new camera frame, not once per display
 * refresh (`at` is the time on the page's clock, `metadata` what the browser
 * says of the frame, or null). An error in `onFrame` stops the frames and
 * says so on the page. Returns a function that stops them.
 */
export function onVideoFrame(video, onFrame) {
  return onEachVideoFrame(video, onFrame, (err) => {
    console.error(err);
    setState('lost', 'Stopped');
    const hint = $('hint');
    if (hint) {
      hint.hidden = false;
      hint.textContent = 'The demo stopped after an error. Reload the page to restart it.';
    }
  });
}

// ------------------------------------------------------------- geometry

/** Size of the stage in CSS pixels. */
export function stageSize() {
  const rect = $('stage').getBoundingClientRect();
  return { width: rect.width, height: rect.height };
}

/**
 * Maps points of the processed frame onto the stage, where the video is
 * shown cover-fitted. Returns a function `(x, y) => [stageX, stageY]` and
 * the scale factor between the two.
 */
export function stageMapper(frameWidth, frameHeight) {
  const { width, height } = stageSize();
  const rect = coverRect(frameWidth, frameHeight, width, height);
  const map = (x, y) => [rect.x + x * rect.scale, rect.y + y * rect.scale];
  map.scale = rect.scale;
  return map;
}

/** Size an overlay canvas to the stage (device-pixel sharp) and return its 2D context, scaled to CSS pixels. */
export function fitOverlay(canvas) {
  const { width, height } = stageSize();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(width * dpr);
  const h = Math.round(height * dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return ctx;
}

/**
 * Vertical field of view (degrees) for a Three.js camera whose image must
 * line up with the cover-fitted video: the engine's assumed focal length,
 * carried through the same scaling as the video.
 */
export function overlayFovY(frameWidth, frameHeight) {
  const { height } = stageSize();
  const focalOnStage = engineFocal(frameWidth, frameHeight) * stageMapper(frameWidth, frameHeight).scale;
  return (2 * Math.atan(height / (2 * focalOnStage)) * 180) / Math.PI;
}

/**
 * Apply an engine pose to a Three.js camera.
 *
 * The engine reports the camera's orientation and position in the world in
 * computer-vision axes (X right, Y down, Z forward); Three.js uses X right,
 * Y up, Z backward. Flipping Y and Z converts one into the other.
 */
export function applyPose(camera, pose) {
  const q = pose.rotation;
  const t = pose.translation;
  camera.quaternion.set(q[0], -q[1], -q[2], q[3]);
  camera.position.set(t[0], -t[1], -t[2]);
}

// ------------------------------------------------- a target in the world

// A target of known size kept in the world, and which way up to look at the
// browser's camera picture: the SDK's (sdk/src/session/targets.ts).
export { PictureWay, TargetAnchor } from './quar-sdk.js?v=42bb890cbe';

// ------------------------------------------------------ a target's size

/** Where the size a code is printed at is kept between visits. */
const CODE_SIZE_KEY = 'quar-code-size';

/** The size a code is printed at: `wireTargetSize` for the QR demos (5 cm until set). */
export function wireCodeSize(input, output, changed = () => {}) {
  return wireTargetSize(input, output, changed, { key: CODE_SIZE_KEY, cm: 5 });
}

/** How long typing in a size's field must pause before the size is taken. */
const TYPING_PAUSE_MS = 800;

/**
 * The size a target is printed at (or shown at, on a screen), from 1 cm to
 * a metre, to the millimetre. On a slider (`input`), each step makes it the
 * same share larger, since a millimetre is a lot on a 3 cm code and nothing
 * on a 60 cm one. `output` shows it: a number field in centimetres, where it
 * can be typed too (a finger on a slider a few centimetres long cannot set
 * a millimetre), or an `<output>`. Typed, a size is taken once the typing
 * pauses or the field is left; one that is not taken is said in the field's
 * note, the element its `aria-describedby` names (145 typed for 14.5 cm,
 * say). The size is kept on the device for the next visit, under `key`
 * (`cm` until set). `changed` is called with the size in metres whenever it
 * is set. Returns a function that gives the size in metres.
 */
export function wireTargetSize(input, output, changed = () => {}, { key, cm: firstCm }) {
  // Slider position p stands for 10^(p / 100) cm, to the millimetre. A step
  // of 0.05 makes it 0.12% larger: every millimetre up to 87 cm.
  const cmAt = (position) => Math.round(10 ** (Number(position) / 100) * 10) / 10;
  const positionOf = (size) => String(Math.round(2000 * Math.log10(size)) / 20);
  const field = output instanceof HTMLInputElement ? output : null;
  const note = field ? document.getElementById(field.getAttribute('aria-describedby') ?? '') : null;
  let cm = firstCm;
  try {
    // Kept in centimetres, to the millimetre (whole ones until 2026-12-18).
    const kept = parseFloat(localStorage.getItem(key));
    if (kept >= 1 && kept <= 100) cm = Math.round(kept * 10) / 10;
  } catch {
    // No storage here (a private window): each visit starts afresh.
  }
  const show = () => {
    input.setAttribute('aria-valuetext', `${cm} cm`);
    if (field) field.value = String(cm);
    else output.textContent = `${cm} cm`;
  };
  const say = (words) => {
    if (note) note.textContent = words;
    if (!field) return;
    if (words) field.setAttribute('aria-invalid', 'true');
    else field.removeAttribute('aria-invalid');
  };
  const take = (size) => {
    cm = size;
    try {
      localStorage.setItem(key, String(cm));
    } catch {
      // Not kept: it is set again next time.
    }
    changed(cm / 100);
  };
  input.min = '0';
  input.max = '200';
  input.step = '0.05';
  input.value = positionOf(cm);
  show();
  input.addEventListener('input', () => {
    take(cmAt(input.value));
    show();
    say('');
  });
  if (!field) return () => cm / 100;

  let typingPause = 0;
  const typed = (left) => {
    clearTimeout(typingPause);
    const size = parseFloat(field.value);
    if (field.validity.badInput) {
      // Not a number the browser can read (a stray letter; or 14. on the way
      // to 14.5 where the decimal separator is a comma, since Chromium reads
      // it as 14 where it is a point): said once the field is left, and what
      // was typed is left to put right.
      if (left) say('Type a number, such as 14.5.');
    } else if (!Number.isFinite(size)) {
      // Nothing typed: the size in use is shown again once the field is left.
      if (left) show();
      say('');
    } else if (size > 1000) {
      say('At most 100 cm, a metre.');
    } else if (size > 100) {
      // 145 for 145 mm, say: 14.5 is what to type.
      say(`Type it in centimetres: ${size / 10} for ${size} mm.`);
    } else if (size < 1) {
      say('At least 1 cm.');
    } else {
      say('');
      const rounded = Math.round(size * 10) / 10;
      if (rounded !== cm) {
        take(rounded);
        input.value = positionOf(cm);
        input.setAttribute('aria-valuetext', `${cm} cm`);
        // For a page that acts once the slider is let go.
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
      // What was typed is left as it is while the field has it.
      if (left) show();
    }
  };
  field.addEventListener('input', () => {
    clearTimeout(typingPause);
    typingPause = setTimeout(() => typed(false), TYPING_PAUSE_MS);
  });
  // Left, or Enter pressed. On leaving there is not always a change: what
  // the browser cannot read and the field emptied both read as nothing.
  field.addEventListener('change', () => typed(true));
  field.addEventListener('blur', () => typed(true));
  return () => cm / 100;
}

// -------------------------------------------------------------- readout

/** Tracking state: 'tracking' | 'searching' | 'lost'. Colours the brackets and the state word. */
export function setState(state, label) {
  const stage = $('stage');
  if (stage && stage.dataset.state !== state) stage.dataset.state = state;
  const el = $('state');
  if (el && label !== undefined && el.textContent !== label) el.textContent = label;
}

/** Write a value into the readout only when it changed (avoids layout work every frame). */
export function setText(id, text) {
  const el = typeof id === 'string' ? $(id) : id;
  if (el && el.textContent !== text) el.textContent = text;
}

/** A line of news for `#said`, which a screen reader reads out. */
export const say = (words) => setText('said', words);

/** Keeps the height of the controls at the foot as `--foot` on the stage, so that the photo and record buttons stand above them. */
export function measureFoot(foot = $('actions')) {
  new ResizeObserver(() => {
    $('stage').style.setProperty('--foot', `${Math.round(foot.offsetHeight)}px`);
  }).observe(foot);
}

/** Leave the start screen and show the running chrome. */
export function showRunning() {
  $('start').hidden = true;
  for (const id of ['readout', 'actions', 'hint']) {
    const el = $(id);
    if (el) el.hidden = false;
  }
  setState('searching');
}

/** Wire the "More" button that opens the details panel. */
export function wireReadout() {
  const more = document.querySelector('.readout-more');
  const details = $('details');
  if (!more || !details) return;
  more.addEventListener('click', () => {
    const open = details.hidden;
    details.hidden = !open;
    more.setAttribute('aria-expanded', String(open));
  });
}

/**
 * Keys that drive something for as long as they are held. `keys` names them by
 * their codes (`{ ArrowUp: 'go', KeyW: 'go', Enter: 'use' }`); `once` holds what
 * a name does at a press instead (`{ use: () => {} }`); `active()` says whether
 * the keyboard drives now; `changed(on)` is told whenever a key is pressed or
 * let go, `on('go')` being 1 or 0; `begun()` at each press.
 *
 * Taken before the made-up room walks with them. The browser's own shortcuts
 * are left to it; so are fields being typed into, Space and Enter on a button,
 * and the arrows on a stick that has the focus. A key let go is always heard,
 * whatever has happened since it was pressed: one that was not once drove a
 * kart off by itself as the track was put down again. `letGo()` lets go of all.
 */
export function heldKeys({ keys, once = {}, active, changed, begun = () => {} }) {
  const held = new Set();
  const on = (name) => ([...held].some((code) => keys[code] === name) ? 1 : 0);
  const letGo = () => {
    held.clear();
    changed(on);
  };
  window.addEventListener('keydown', (event) => {
    const name = keys[event.code];
    if (!name || event.ctrlKey || event.metaKey || event.altKey || !active()) return;
    const { target } = event;
    if (target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName ?? '')) return;
    if (/^(Space|Enter|NumpadEnter)$/.test(event.code) && target?.closest?.('button, a, [role="switch"]')) return;
    if (/^Arrow/.test(event.code) && target?.closest?.('.stick')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    begun();
    if (once[name]) {
      if (!event.repeat) once[name]();
      return;
    }
    held.add(event.code);
    changed(on);
  }, true);
  window.addEventListener('keyup', (event) => {
    if (!held.delete(event.code)) return;
    event.preventDefault();
    changed(on);
  }, true);
  window.addEventListener('blur', letGo);
  return { letGo };
}

/** What to undo if the demo does not start, or its camera goes: the last first, once. */
const undoing = [];

/** Have `undo` called if the start fails half way, or the camera goes while the demo runs. */
export function undoLater(undo) {
  undoing.push(undo);
}

function undoAll() {
  while (undoing.length > 0) {
    try {
      undoing.pop()();
    } catch (err) {
      console.warn(err);
    }
  }
}

/** Stop the demo and say why on its start screen, whose button then loads the page afresh. */
export function stopDemo(err) {
  undoAll();
  for (const id of ['readout', 'actions', 'hint', 'details']) {
    const el = $(id);
    if (el) el.hidden = true;
  }
  delete $('stage').dataset.state;
  $('start').hidden = false;
  const errorBox = $('start-error');
  if (errorBox) {
    errorBox.textContent = forPeople(err) ? err.message : `The demo stopped (${(err && err.message) || err}).`;
    errorBox.hidden = false;
  }
  const button = $('start-btn');
  button.disabled = false;
  button.textContent = 'Start again';
  button.dataset.over = 'true';
}

/**
 * The camera, for a demo that drives the engine itself (one on the AR
 * session has the session's): its video stood in the stage, and watched, so
 * that a camera another app or a call takes away brings the start screen
 * back, with the reason, instead of a picture that stands still. Let go of,
 * video and all, if the rest of the start fails. `close` lets it go.
 */
export async function openCamera(options) {
  const { video, stream } = await startCamera(options);
  $('stage').prepend(video);
  const unwatch = watchCamera(video, stream, stopDemo);
  let open = true;
  const close = () => {
    if (!open) return;
    open = false;
    unwatch();
    stopCamera(stream);
    video.remove();
  };
  undoLater(close);
  return { video, stream, close };
}

/**
 * On an iPhone the video alone reaches the screen about a frame before what
 * is drawn for it: the frame the tracker is given is drawn in step with the
 * scene instead, on a canvas over the video. Null where that cannot be had,
 * or where the address says `?backdrop=video`: the video then shows.
 */
export function drawInStep(video) {
  if (backdropFromAddress() === 'video') return null;
  const backdrop = new CameraBackdrop();
  if (!backdrop.works) {
    backdrop.dispose();
    return null;
  }
  video.after(backdrop.canvas);
  undoLater(() => backdrop.canvas.remove());
  return backdrop;
}

/**
 * Standard start button behaviour: disable it, run `start`, and if that
 * fails put the reason on the start screen instead of an alert box, with
 * what it had begun undone (`undoLater`), so that a second try begins afresh.
 */
export function wireStart(start) {
  const button = $('start-btn');
  const label = button.textContent;
  const errorBox = $('start-error');
  wireReadout();

  button.addEventListener('click', async () => {
    if (button.dataset.over) {
      location.reload();
      return;
    }
    button.disabled = true;
    button.textContent = 'Starting…';
    if (errorBox) errorBox.hidden = true;
    try {
      await start();
    } catch (err) {
      console.error(err);
      undoAll();
      if (errorBox) {
        errorBox.textContent =
          forPeople(err) ? err.message : `The demo did not start (${(err && err.message) || err}).`;
        errorBox.hidden = false;
      }
      button.disabled = false;
      button.textContent = label;
    }
  });
}

// ------------------------------------------------- demos on the AR session

/**
 * What a demo that places things in the room needs before the tap: Three.js,
 * a renderer on the page's `#scene` canvas, a scene, a camera, and the AR
 * session on the back end this browser offers (the browser's own AR where it
 * has it, the engine elsewhere; `?tracking=engine` or `?tracking=webxr` in
 * the address chooses). On Chromium's browsers the engine's tracker runs in
 * a worker (`quar-engine-worker.js`), elsewhere on the page; `?thread=page`
 * or `?thread=worker` chooses. All of it is made before the tap, so that the
 * tap can start the session at once: the browser grants its AR, the camera
 * and, on an iPhone, the motion sensors only from inside one. With
 * `stencil`, the renderer's canvas has a stencil buffer (Three.js gives it
 * none unless asked): the portal demo draws its sea only where its doorway
 * has been drawn. With `antialias` false, its edges are not smoothed: the
 * splat demo's splats, blended many deep, took two to five times as long to draw
 * smoothed on a laptop's Intel chip (tests/site/splat/draw-cost.mjs).
 * `pixelRatio` is the most device pixels it draws to a CSS pixel (2 unless
 * given): the splat demo draws 1.5, since a splat that fills the view costs
 * by the pixel.
 *
 * On a headset, where nothing of the page is shown over the AR view, the
 * page's hint, its readings and its buttons are drawn on a panel in the view
 * (`XRPanel`), with whatever else the page marks `data-xr-panel`; `panel`
 * gives other elements (a selector), or false for none.
 *
 * On a headset whose browser reports the room's meshes (a Meta Quest with
 * its room set up), the room's real things are drawn into the depth alone
 * (`RoomOccluder`), so that a real wall, couch or table hides what stands
 * behind it; `room` false leaves them out (the door to the sea and the
 * painting draw worlds that lie beyond the room's walls).
 */
export const PANEL_FROM = '.hint, .readout-values, .actions, [data-xr-panel]';

export async function prepareSession({ near = 0.01, far = 100, stencil = false, antialias = true, pixelRatio = 2, panel = PANEL_FROM, room = true, ...options } = {}) {
  const THREE = await loadThree();
  const renderer = new THREE.WebGLRenderer({ canvas: $('scene'), alpha: true, antialias, stencil });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, pixelRatio));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, near, far);
  // `options`: the session's own (`cameraPicture`, `pictureSize`, ...).
  const session = await ARSession.create({ renderer, scene, camera, stage: $('stage'), ...sessionOptions(options) });
  // On a headset, the ray of the controller or hand the person aims with,
  // to where it lands: the headset's browser draws none for the page.
  // Nothing on a phone.
  const pointer = new PointerRay(THREE);
  scene.add(pointer.object);
  session.onFrame(() => pointer.update(session));
  const prepared = { THREE, renderer, scene, camera, session, panel: null, occluder: null };
  if (room) {
    prepared.occluder = new RoomOccluder(THREE);
    scene.add(prepared.occluder.object);
    session.onFrame(() => prepared.occluder.update(session));
  }
  if (panel) {
    prepared.panel = new XRPanel(THREE, session, { from: panel });
    scene.add(prepared.panel.object);
  }
  // For a look from the browser's console, and for the site's tests.
  window.quarDemo = prepared;
  return prepared;
}

// ------------------------------------------------------ the face module

/**
 * Where the site hosts what the face module (`quar-face.js`) runs: Google's
 * MediaPipe 0.10.35 and its face model, named by their versions and so
 * without the site's version tag (see `sdk/vendor-mediapipe.mjs`). With the
 * two large files' sizes in bytes, so that the demo can say how far they
 * have come: GitHub Pages compresses them, and the length it gives is then
 * the compressed one.
 */
export const FACE_FILES = {
  mediapipe: {
    bundle: 'assets/vendor/mediapipe/0.10.35/vision_bundle.js',
    loader: 'assets/vendor/mediapipe/0.10.35/vision_wasm_internal.js',
    wasm: 'assets/vendor/mediapipe/0.10.35/vision_wasm_internal.wasm',
    wasmSize: 11153617,
  },
  model: 'assets/models/face_landmarker-float16-1.task',
  modelSize: 3758596,
};

/**
 * The face session's options as the face demos give them, with `options`
 * added: where MediaPipe and the model are, and where the model runs as the
 * address says (`?delegate=gpu` or `?delegate=cpu`; the graphics chip where
 * the browser can, unless).
 */
export function faceSessionOptions(options = {}) {
  const delegate = new URLSearchParams(location.search).get('delegate');
  return { ...FACE_FILES, ...(delegate === 'gpu' || delegate === 'cpu' ? { delegate } : {}), ...options };
}

/**
 * What the face demo needs before the tap: Three.js, a renderer on the
 * page's `#scene` canvas, a scene, a camera, and the face session (from the
 * face module, loaded here and nowhere else), whose model starts loading at
 * once. As `prepareSession` does for the AR session.
 */
export async function prepareFaceSession({ near = 0.01, far = 20, ...options } = {}) {
  const THREE = await loadThree();
  let face;
  try {
    face = await import('./quar-face.js?v=4acd87fdc3');
  } catch (err) {
    throw new DemoError('The face module did not load. Check the connection and reload the page.', err);
  }
  const renderer = new THREE.WebGLRenderer({ canvas: $('scene'), alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(63, 1, near, far);
  const session = await face.FaceSession.create({ THREE, renderer, scene, camera, stage: $('stage'), ...faceSessionOptions(options) });
  const prepared = { THREE, renderer, scene, camera, session, face };
  window.quarDemo = prepared;
  return prepared;
}

// ------------------------------------------------------ the hands module

/**
 * Where the site hosts what the hands module (`quar-hands.js`) runs: the
 * face module's MediaPipe, shared, and MediaPipe's hand model, named by its
 * version like the face model, with its size in bytes for the same reason.
 */
export const HANDS_FILES = {
  mediapipe: FACE_FILES.mediapipe,
  model: 'assets/models/hand_landmarker-float16-1.task',
  modelSize: 7819105,
};

/**
 * The hands' options as the demos give them, with `options` added: where
 * MediaPipe and the model are, and where the model runs as the address says
 * (`?delegate=gpu` or `?delegate=cpu`).
 */
export function handsOptions(options = {}) {
  const delegate = new URLSearchParams(location.search).get('delegate');
  return { ...HANDS_FILES, ...(delegate === 'gpu' || delegate === 'cpu' ? { delegate } : {}), ...options };
}

/**
 * What the hands demo needs before the tap: Three.js, one renderer, scene
 * and camera, and on them two sessions, the AR session for the back camera
 * (with its camera's picture, which the hands are looked for in on the
 * browser's AR) and a face session without faces for the front camera, of
 * which one runs at a time; then the hands, looked for in whichever runs.
 * The hands and face modules are loaded here and nowhere else, and the
 * hand model starts loading at once. `session`, `front` and `hands`: more
 * options for each.
 */
export async function prepareHands({ near = 0.01, far = 50, session: back = {}, front: forFront = {}, hands: forHands = {} } = {}) {
  const THREE = await loadThree();
  let handsModule;
  let faceModule;
  try {
    [handsModule, faceModule] = await Promise.all([import('./quar-hands.js?v=99b92122ab'), import('./quar-face.js?v=4acd87fdc3')]);
  } catch (err) {
    throw new DemoError('The hands module did not load. Check the connection and reload the page.', err);
  }
  const renderer = new THREE.WebGLRenderer({ canvas: $('scene'), alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, near, far);
  const stage = $('stage');
  const session = await ARSession.create({
    renderer, scene, camera, stage,
    ...sessionOptions({ cameraPicture: 'needed', pictureSize: 640, ...back }),
  });
  const front = await faceModule.FaceSession.create({ THREE, renderer, scene, camera, stage, faces: 0, ...forFront });
  const hands = await handsModule.Hands.create({ session: [session, front], ...handsOptions(forHands) });
  const prepared = { THREE, renderer, scene, camera, session, front, hands, module: handsModule, face: faceModule };
  window.quarDemo = prepared;
  return prepared;
}

// ---------------------------------------------------- the location module

/**
 * Where the desktop preview's made-up room stands in for a place on the map,
 * having no GPS and no compass: the courtyard of the Royal Observatory at
 * Greenwich, on the prime meridian, with the room's -Z (where the view faces
 * at the start) 25 degrees east of north. `?at=latitude,longitude,heading`
 * in the address puts the room at another place, and on the engine or the
 * browser's AR stands in for the phone's own GPS and compass as well (for
 * trying a page at a desk).
 */
export const STAND_IN = { latitude: 51.47787, longitude: -0.00147, heading: 25 };

/** The stand-in the address asks for (`?at=`), or the made-up room's. */
export function standInFromAddress() {
  const at = new URLSearchParams(window.location.search).get('at');
  if (at) {
    const [latitude, longitude, heading = 0] = at.split(',').map(Number);
    if (Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 && Number.isFinite(heading)) {
      return { latitude, longitude, heading, always: true };
    }
  }
  return { ...STAND_IN };
}

/**
 * The location module (`quar-geo.js`), made on a prepared session before the
 * tap: `prepared.geo`, and the module as `prepared.places`. Start both from
 * the tap with `startWithGeo` (as `wireSessionStart`'s `start`).
 */
export async function prepareGeo(prepared, options = {}) {
  let module;
  try {
    module = await import('./quar-geo.js?v=f1a06b71e9');
  } catch (err) {
    throw new DemoError('The location module did not load. Check the connection and reload the page.', err);
  }
  const geo = await module.Geo.create({ session: prepared.session, standIn: standInFromAddress(), ...options });
  prepared.geo = geo;
  prepared.places = module;
  window.quarDemo = prepared;
  return prepared;
}

/** Start the session and the location module, from the tap: the session first, then the GPS, both asked in it. */
export function startWithGeo(prepared) {
  const started = prepared.session.start();
  prepared.geo.start();
  // Refused, or failed: the page does not go on asking where the person is.
  started.catch(() => prepared.geo.stop());
  return started;
}

/** A distance on the ground in words: 8 m, 340 m, 1.2 km, 1,724 km. */
export function distanceWords(metres) {
  if (!Number.isFinite(metres)) return '';
  if (metres < 10) return `${metres.toFixed(1)} m`;
  if (metres < 1000) return `${Math.round(metres)} m`;
  if (metres < 10000) return `${(metres / 1000).toFixed(1)} km`;
  return `${Math.round(metres / 1000).toLocaleString('en-GB')} km`;
}

const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

/** A compass bearing (degrees clockwise from north) as one of eight points: north-east. */
export function bearingWords(degrees) {
  if (!Number.isFinite(degrees)) return '';
  return POINTS[Math.round((((degrees % 360) + 360) % 360) / 45) % 8];
}

/**
 * What the location module needs of the person, in words for the hint, or
 * '' once it knows where the world lies on the map. While north is not
 * known: turning on the spot where there is a compass (it is checked
 * against the tracking as the phone turns), walking where there is none
 * (north then comes from the walk alone).
 */
export function geoAdvice(geo) {
  switch (geo.state) {
    case 'asking':
      return 'Allow this page to know where you are: the browser asks once.';
    case 'refused':
      return 'This page may not know where you are. Allow location for this site in the browser\'s settings, then reload.';
    case 'unavailable':
      return 'This phone cannot say where it is just now. Turn location services on, or go out of doors.';
    case 'waiting': {
      const details = geo.details;
      if (!details.fixes) return 'Finding where you are. Under open sky it takes a few seconds.';
      if (!details.fixesKept && details.lastAccuracy > geo.worstAccuracy) {
        return `Your place is known only to about ${distanceWords(details.lastAccuracy)}. Allow this browser your precise location in the phone\'s settings, or go out of doors.`;
      }
      if (!details.compass) return 'Finding north: walk 20 metres or so in a straight line, the phone held up.';
      return 'Finding north: hold the phone up and turn slowly round.';
    }
    default:
      return '';
  }
}

/** What the location module is doing, for "More": every `[data-geo]` row. */
export function showGeoDetails(geo) {
  const d = geo.details;
  const rows = {
    state: {
      off: 'Not started', asking: 'Asking', waiting: d.fixes ? 'Finding north' : 'Waiting for the GPS',
      ready: 'Known', refused: 'Not allowed', unavailable: 'Not available',
    }[d.state] + (d.error && d.state !== 'ready' ? ` (${d.error})` : ''),
    north: geo.headingFrom === 'stand-in' ? 'Stands in for a compass'
      : d.headingFrom === 'none' ? 'Not yet'
        : `${{ compass: 'The compass', walk: 'The walk', both: 'The compass and the walk' }[d.headingFrom]}, ±${Math.max(1, Math.round(d.headingSpread ?? 0))}°`
          + (d.compassOverruled ? ' (the compass left out: the walk says otherwise)' : ''),
    compass: d.compass === 'absolute' ? 'The phone\'s orientation against the Earth'
      : d.compass === 'webkit' ? `Safari's compass, as the ${d.compassReading === 'top' ? 'top\'s' : d.compassReading === 'either' ? 'more level axis\'s' : 'camera\'s'} heading`
        : geo.headingFrom === 'stand-in' ? 'None in the made-up room' : 'None heard',
    declination: d.declination === null ? 'Not yet'
      : `${Math.abs(d.declination).toFixed(1)}° ${d.declination >= 0 ? 'east' : 'west'} of true north`,
    fixes: geo.headingFrom === 'stand-in' ? 'A place stands in'
      : `${d.fixes} heard, ${d.fixesKept} kept` + (d.lastAccuracy !== null ? `, the last to ${Math.round(d.lastAccuracy)} m` : ''),
    place: d.placeSpread === null ? 'Not yet' : `Within about ${distanceWords(Math.max(1, d.placeSpread))}`,
    walked: `${distanceWords(d.walked)}`,
  };
  for (const [key, words] of Object.entries(rows)) {
    for (const el of document.querySelectorAll(`[data-geo="${key}"]`)) setText(el, words);
  }
}

/**
 * The session's options as every demo gives them, with `options` added: the
 * engine as this page loads it, the back end and the tracker's thread as
 * the address chooses (`?tracking=`, `?thread=`, and `?backdrop=video` for
 * the camera's video as the browser plays it), and the worker script that
 * runs the tracker off the page's main thread.
 */
export function sessionOptions(options = {}) {
  return {
    engine: loadEngine, prefer: preferenceFromAddress(), engineWorker: TRACKER_WORKER_URL,
    engineThread: threadFromAddress(), backdrop: backdropFromAddress(), ...cameraFromAddress(), ...layersFromAddress(),
    ...sizesFromAddress(), ...options,
  };
}

/**
 * Lighter frames for a slow phone, as the address says, and only where it
 * asks for the engine as well (`?tracking=engine`): `?video=640` asks
 * the camera for a picture 640 pixels across (1280 unless given), and
 * `?frames=480` gives the engine's tracker frames 480 across (640). Each
 * frame is then cheaper to read and to track, and the picture softer.
 * Added on 2026-12-16 for the Galaxy A51, where the tracker in its worker
 * took about 130 ms a frame while the camera brought one every 111, so that
 * it took only every other frame: a way to compare sizes there by hand. The
 * user's rule for any default that follows: lighter frames only where the
 * engine was asked for, and only on a phone that proves slow. "Picture
 * sizes" under "More" says what was used.
 */
function sizesFromAddress() {
  const address = new URLSearchParams(location.search);
  if (preferenceFromAddress() !== 'engine') return {};
  const size = (name, least, most) => {
    const value = Number(address.get(name));
    return Number.isInteger(value) && value >= least && value <= most ? value : undefined;
  };
  const sizes = {};
  const video = size('video', 320, 1920);
  const frames = size('frames', 240, 960);
  if (video) sizes.cameraSize = video;
  if (frames) sizes.processingSize = frames;
  return sizes;
}

/**
 * `?layers=projection` in the address lets Three.js draw the browser's AR
 * through a projection layer where the browser offers them, as the demos
 * did until 2026-12-14; otherwise the session gives it the older single
 * layer. To compare the two on a phone: "Drawn through" in "More" says which
 * was used.
 */
function layersFromAddress() {
  return new URLSearchParams(location.search).get('layers') === 'projection' ? { projectionLayers: true } : {};
}

/**
 * Camera access on the browser's AR, as the address says. The placing demos
 * ask for it for their photos (`capture`), and the QR anchor and the image
 * target cannot do without it. Three switches, to tell on a phone what the
 * camera's picture does: `?camera=on` asks for it as a picture for the page
 * to read as well (`cameraPicture: 'wanted'`), `?camera=layers` with a
 * projection layer (as every demo did on the morning of 2026-12-14), and
 * `?camera=quiet` without reading the picture until a photo is taken (the
 * way up it comes is then not learned).
 */
function cameraFromAddress() {
  switch (new URLSearchParams(location.search).get('camera')) {
    case 'on': return { cameraPicture: 'wanted' };
    case 'layers': return { cameraPicture: 'wanted', projectionLayers: true };
    case 'quiet': return { cameraPicture: 'wanted', learnCameraWayUp: false };
    default: return {};
  }
}

/**
 * Whether a game should wait for `thing`, held by the session: the tracking
 * is unsure where it stands (`located`), or has lost the picture, and it is
 * not ahead of the phone. Ahead, it is drawn where it is taken to be, and the
 * person sees it and plays with it: over a dim, plain cloth the engine may
 * never be sure of it again, and a game that waited for that stood still in
 * full view (Brookboard on an iPhone, 2026-12-22: the tap opened, and no
 * water came). `middle` is the thing's middle in its own axes.
 */
export function waitsFor(session, thing, middle = [0, 0, 0]) {
  if (session.located(thing) && session.tracking !== 'lost') return false;
  const sight = session.lineOfSight(0.5, 0.5);
  if (!sight) return true;
  const m = thing.matrixWorld.elements;
  const way = [0, 1, 2].map((i) => m[i] * middle[0] + m[4 + i] * middle[1] + m[8 + i] * middle[2] + m[12 + i] - sight.origin[i]);
  const ahead = way.reduce((sum, v, i) => sum + v * sight.direction[i], 0);
  return ahead < AHEAD_COS * Math.hypot(...way);
}

/** Within 60 degrees of the middle of the view: some of a thing on a table or the floor is then in it. */
const AHEAD_COS = 0.5;

/**
 * Whether the session shows the made-up room in place of the real one: at a
 * desk (the preview), or all round in a headset's VR view.
 */
export function inTheMadeUpRoom(session) {
  return session.backend === 'preview' || session.backend === 'vr';
}

/** Which back end runs the session, in words for a readout. */
export function backendLabel(session) {
  if (session.backend === 'preview') return 'A made-up room (preview)';
  if (session.backend === 'vr') return 'A made-up room, in VR';
  return session.backend === 'webxr' ? 'The browser\'s own AR (WebXR)' : 'The QUAR engine';
}

/** Where the session's "up" comes from, in words for a readout. */
export function levelLabel(session) {
  if (session.backend === 'webxr') return 'The browser\'s AR';
  if (inTheMadeUpRoom(session)) return 'The made-up room';
  const details = session.details;
  switch (details && details.up) {
    case 'sensor': return 'Motion sensor';
    case 'told': return 'As set';
    default: return 'The screen (hold the phone upright when you start)';
  }
}

/** On the floor within this height above it, in metres: a rug, a mat, the floor's own unevenness. */
const ON_THE_FLOOR = 0.08;

/** A height in metres, in words: "72 cm", "1.10 m". */
export function heightWords(metres) {
  return metres < 1 ? `${Math.round(metres * 100)} cm` : `${metres.toFixed(2)} m`;
}

/**
 * What a hit lands on, for the demos that place things: whether it is the
 * floor, something level above the floor (a table top, a seat, a shelf),
 * something level with no floor found yet to say how high it is, or a wall.
 * `unitsPerMetre` is how many of the session's units make a metre, or null
 * where that is not known (the height is then not given in centimetres).
 * Returns `{ what, above, words, short }`: `what` is 'floor', 'raised',
 * 'level', 'wall' or null (no hit); `above` the height above the floor in
 * metres where it can be said; `words` for "More" and `short` for the
 * readout.
 */
export function landingOn(session, hit, unitsPerMetre = session.units === 'metres' ? 1 : null) {
  if (!hit) return { what: null, above: null, words: 'Nothing', short: 'Nothing' };
  if (hit.upright) return { what: 'wall', above: null, words: 'A wall', short: 'Wall' };
  const floor = session.floor;
  const height = session.aboveFloor(hit.position);
  if (height === null) return { what: 'level', above: null, words: 'Something level', short: 'Level' };
  const metres = unitsPerMetre ? height / unitsPerMetre : null;
  const onFloor = (floor && hit.surface === floor.id)
    || Math.abs(metres !== null ? metres : height / hit.distance) < (metres !== null ? ON_THE_FLOOR : 0.05);
  if (onFloor) return { what: 'floor', above: 0, words: 'The floor', short: 'Floor' };
  // Lower than the surface taken for the floor: that was a table top, and
  // this may be the floor itself, not yet found.
  if (height < 0) return { what: 'level', above: null, words: 'Something level', short: 'Level' };
  if (metres === null) return { what: 'raised', above: null, words: 'Something level above the floor', short: 'Above floor' };
  return { what: 'raised', above: metres, words: `Something level, ${heightWords(metres)} above the floor`, short: `${heightWords(metres)} up` };
}

/**
 * A ring of dashes, lying flat (in the X-Z plane), from `inner` to `outer`:
 * the ring the demos draw where they take the floor to be without having
 * found it.
 */
export function dashedRing(THREE, inner, outer, { dashes = 16, colour = 0xeef0ff } = {}) {
  const ring = new THREE.Group();
  const material = new THREE.MeshBasicMaterial({ color: colour, side: THREE.DoubleSide, transparent: true, opacity: 0.75 });
  for (let i = 0; i < dashes; i += 1) {
    const geometry = new THREE.RingGeometry(inner, outer, 4, 1, (2 * Math.PI * i) / dashes, (1.1 * Math.PI) / dashes);
    ring.add(new THREE.Mesh(geometry.rotateX(-Math.PI / 2), material));
  }
  return ring;
}

/**
 * A line straight down from a place to the floor, dashed, with how far that
 * is written beside it where it can be said: what a marker on a table top
 * stands on, against the floor. `down` is the way down (a THREE.Vector3),
 * `height` how far, both in the session's units; `size` how large a metre's
 * worth of label is; `words` the label, or null for none. Returns a group to
 * put at the place.
 */
export function heightLine(THREE, down, height, size, words) {
  const group = new THREE.Group();
  const geometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), down.clone().normalize().multiplyScalar(height)]);
  const line = new THREE.Line(geometry, new THREE.LineDashedMaterial({ color: 0xeef0ff, dashSize: 0.025 * size, gapSize: 0.018 * size, transparent: true, opacity: 0.85 }));
  line.computeLineDistances();
  group.add(line);
  // A foot where it meets the floor.
  const foot = new THREE.Mesh(
    new THREE.RingGeometry(0.012 * size, 0.02 * size, 24).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xeef0ff, side: THREE.DoubleSide, transparent: true, opacity: 0.85 }),
  );
  foot.position.copy(down.clone().normalize().multiplyScalar(height));
  foot.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), down.clone().normalize().negate());
  group.add(foot);
  if (words) {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [256, 96];
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'rgba(14, 10, 30, 0.78)';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(8, 12, 240, 72, 22);
    else ctx.rect(8, 12, 240, 72);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 44px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(words, 128, 50);
    const texture = pictureTexture(THREE, canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true }));
    label.scale.set(0.12 * size, 0.045 * size, 1);
    label.position.copy(down.clone().normalize().multiplyScalar(height / 2));
    label.renderOrder = 10;
    group.add(label);
  }
  return group;
}

/** How long the hint says that something was set on the ground found under it, in milliseconds. */
const SET_NEWS_MS = 3000;
/** Two looks at the ground under a thing agree where they would put it within this share of its distance... */
const LOOKS_AGREE = 0.05;
/** ...the first of them no older than this, in milliseconds. */
const LOOK_FRESH_MS = 1000;
/** Ground this near where a thing stands, as a share of its distance, is the ground it stands on already. */
const ALREADY_ON_IT = 0.03;
/** Ground more than this many times nearer or further than where a thing stands is not believed. */
const MOST_OFF = 4;
/** The stage is asked about in squares this many CSS pixels a side: the middle of the one a thing's base is seen in. */
const ASK_IN_SQUARES_PX = 12;

/** How long a held thing takes to grow or shrink into a new size, in milliseconds (`Growth`). */
export const GROW_MS = 800;

/**
 * A held thing grown or shrunk into a new scale over `GROW_MS`, rather than
 * set at once: eased in and out, and even on a log scale, so that twice as
 * large takes as long as half as large. For a page that puts a thing back to
 * its real size when the world changes size (`onRescale`: the session has
 * just made it as much larger as the world). `to(object, scale)` begins
 * from the scale it has now; `stop(object)` ends it where it stands, and
 * `finish(object)` at the scale asked for. Where the session changes its
 * scale while it grows (the world rescaled again), the growth is carried
 * along. At once where the person has asked for less motion. As `Gestures`
 * does for what fingers hold (the user's word on 2026-12-18, after the
 * splat on an iPhone: "it was a jump").
 */
export class Growth {
  constructor(session, ms = GROW_MS) {
    this.ms = ms;
    this.growing = new Map();
    session.onFrame(() => this.step());
  }

  to(object, scale) {
    const from = object.scale.x;
    const lessMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (lessMotion || !(from > 0) || !(scale > 0) || Math.abs(Math.log(scale / from)) < 0.01) {
      this.growing.delete(object);
      object.scale.setScalar(scale);
      return;
    }
    this.growing.set(object, { from, to: scale, start: performance.now(), last: from });
  }

  /** Whether it is growing. */
  grows(object) {
    return this.growing.has(object);
  }

  stop(object) {
    this.growing.delete(object);
  }

  finish(object) {
    const growth = this.growing.get(object);
    if (!growth) return;
    this.growing.delete(object);
    object.scale.setScalar(growth.to * (object.scale.x / growth.last));
  }

  step() {
    const now = performance.now();
    for (const [object, growth] of this.growing) {
      // Made larger by the session meanwhile: both ends with it.
      const carried = object.scale.x / growth.last;
      if (Math.abs(carried - 1) > 1e-9) {
        growth.from *= carried;
        growth.to *= carried;
      }
      const t = Math.min((now - growth.start) / this.ms, 1);
      const eased = t * t * (3 - 2 * t);
      const scale = t === 1 ? growth.to : growth.from * (growth.to / growth.from) ** eased;
      object.scale.setScalar(scale);
      growth.last = scale;
      if (t === 1) this.growing.delete(object);
    }
  }
}

/**
 * Things put down on a floor taken to be there, before the engine had found
 * anything under them (the dashed outline or ring), set on the ground it
 * finds under them later.
 *
 * Until the engine has found something level under the ring, the demos take
 * the floor to be a set distance below where the phone started, in the
 * tracker's own units, which are not metres: one unit is whatever makes the
 * scene's typical point 1.5 units away. A floor 1.4 m below a phone that
 * looks a few steps ahead is nearer than that, so a thing put down on the
 * guess stands further off than the floor it seems to stand on, and slides
 * partly with the phone as it moves. Sizing the world afterwards (by the
 * phone's height, or in metres) makes the thing as much larger with it, so
 * it keeps that depth.
 *
 * Once the engine finds level ground where a thing's base is seen (a
 * surface, a level patch of mapped points, or a floor's plane continued;
 * never a wall), in two looks that agree, the thing is moved along the line
 * of sight from where the camera is then, through its base, onto that
 * ground: its base stays where it is seen. The nearest level ground on that
 * line is taken, a table top in front of the floor included, since that is
 * what the base is seen on. A base out of view waits until it is in view.
 * The thing is then held by the session at its new place, and never moved
 * by this again. On a plain floor the engine never finds, it stays on the
 * guess.
 *
 * `watch(object, { base, set })` as a thing is put down on the guess (and
 * held by the session): `base()` gives where it stands (a THREE.Vector3 in
 * the world; its position unless given), and `set(ground)` puts it on the
 * ground found and sizes it by the page's own rules, from `{ position,
 * normal, distance, landing, moved, on }` (the place for its base, the
 * ground's normal, its distance from the camera, the hit as the session
 * gives it with that place, whether it moved, and `landingOn`'s answer);
 * returning false leaves it waiting. `update()` once a tracked frame;
 * `forget(object)` or `clear()` when it is taken up or a new world begins.
 * `hint(name)` is what the hint over the view should say about it.
 */
export class GuessedFloor {
  constructor(THREE, session, camera, { stage = $('stage') } = {}) {
    this.THREE = THREE;
    this.session = session;
    this.camera = camera;
    this.stage = stage;
    this.watched = new Map();
    /** What was set, for the hint and the tests: `{ name, time, from, to, eye, moved, on, kind }`. */
    this.events = [];
  }

  /** Watch a thing that stands on the guess (see above). */
  watch(object, { base = null, set }) {
    this.watched.set(object, { base: base ?? (() => object.position.clone()), set, look: null });
  }

  /** It was taken up: no longer watched. */
  forget(object) {
    this.watched.delete(object);
  }

  /** Nothing watched, nothing to say: a new world, or everything taken up. */
  clear() {
    this.watched.clear();
    this.events = [];
  }

  /** Whether a thing still stands on the guess. */
  waits(object) {
    return this.watched.has(object);
  }

  /** How many things still stand on the guess. */
  get waiting() {
    return this.watched.size;
  }

  /** Whether something was set on the ground found under it a moment ago. */
  get news() {
    return this.recent().length > 0;
  }

  recent(now = performance.now()) {
    return this.events.filter((event) => now - event.time < SET_NEWS_MS);
  }

  /**
   * What the hint should say, for things called `one` (and `many`): that
   * one was set on the ground found, for a few seconds after; while one
   * waits, how to have the ground under it found; else nothing.
   */
  hint(one, many = `${one}s`, now = performance.now()) {
    const recent = this.recent(now);
    if (recent.length > 0) {
      const on = recent.at(-1).on === 'floor' ? 'the floor' : 'level ground';
      return `${recent.length > 1 ? `The ${many} are` : `The ${one} is`} now on ${on} the engine found.`;
    }
    if (this.watched.size === 0) return '';
    return `Move the phone a step to the side to find the floor under the ${this.watched.size > 1 ? many : one}.`;
  }

  /**
   * Once a tracked frame: looks for the ground under each thing that waits,
   * and sets those it has found. Returns them.
   */
  update(now = performance.now()) {
    const done = [];
    if (this.watched.size === 0) return done;
    const { THREE, session, camera } = this;
    const box = this.stage ? this.stage.getBoundingClientRect() : null;
    if (!box || box.width <= 0 || box.height <= 0) return done;
    camera.updateMatrixWorld();
    const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
    // A point of the stage as the middle of its square: asked about frame
    // after frame while the base is seen in it (the engine in a worker
    // answers a point from the frame after it is first asked about).
    const square = (share, size) => Math.min(1, ((Math.floor((share * size) / ASK_IN_SQUARES_PX) + 0.5) * ASK_IN_SQUARES_PX) / size);
    for (const [object, watched] of [...this.watched]) {
      const base = watched.base();
      // In view: in front of the camera, and on the stage.
      if (base.clone().applyMatrix4(camera.matrixWorldInverse).z >= 0) continue;
      const seen = base.clone().project(camera);
      if (Math.abs(seen.x) > 1 || Math.abs(seen.y) > 1) continue;
      const landing = session.hitTest(square((seen.x + 1) / 2, box.width), square((1 - seen.y) / 2, box.height));
      if (!landing || landing.upright) continue;
      // Where the line of sight through the base meets that ground.
      const normal = new THREE.Vector3().fromArray(landing.normal).normalize();
      const ray = base.clone().sub(eye);
      const across = ray.dot(normal);
      if (Math.abs(across) < 1e-9) continue;
      const share = new THREE.Vector3().fromArray(landing.position).sub(eye).dot(normal) / across;
      if (!(share > 1 / MOST_OFF && share < MOST_OFF)) continue;
      const moved = Math.abs(share - 1) > ALREADY_ON_IT;
      const at = moved ? eye.clone().addScaledVector(ray, share) : base.clone();
      const distance = at.distanceTo(eye);
      const look = watched.look;
      watched.look = { at, time: now };
      if (!look || now - look.time > LOOK_FRESH_MS || look.at.distanceTo(at) > LOOKS_AGREE * distance) continue;
      const hit = { ...landing, position: at.toArray(), distance };
      const ground = { position: at, normal, distance, landing: hit, moved, on: landingOn(session, hit) };
      if (watched.set(ground) === false) {
        watched.look = null;
        continue;
      }
      this.watched.delete(object);
      // Held again where it is now: on the engine, an anchor there.
      session.hold(object);
      this.events.push({ name: object.name, time: now, from: base.toArray(), to: at.toArray(), eye: eye.toArray(), moved, on: ground.on.what, kind: landing.kind });
      if (this.events.length > 16) this.events.shift();
      done.push(object);
    }
    return done;
  }

  /** For the tests: how many wait, and what was set. */
  state() {
    return { waiting: this.watched.size, events: this.events.map((event) => ({ ...event })) };
  }
}

const TRACKING_WORDS = {
  engine: { tracking: 'Tracking', limited: 'Few features', lost: 'No features', starting: 'Starting' },
  webxr: { tracking: 'Tracking', limited: 'Limited', lost: 'Lost', starting: 'Starting' },
  preview: { tracking: 'Preview', limited: 'Preview', lost: 'Preview', starting: 'Starting' },
  vr: { tracking: 'In VR', limited: 'In VR', lost: 'Lost', starting: 'Starting' },
};

/**
 * How the measure of distances stands, in words for a readout: the browser's
 * AR measures them; the engine does once the phone has been moved about,
 * and says what it waits for until then.
 */
export function distancesLabel(session) {
  if (session.backend === 'webxr') return 'In metres, by the browser\'s AR';
  if (inTheMadeUpRoom(session)) return 'In metres, in the made-up room';
  const details = session.details;
  if (!details) return 'Not started';
  return metresWords(details.units, details.metresWaitingFor, Boolean(details.sensorRate), details.metresMeasuredAgain);
}

/**
 * The engine's measure of distances in words, from what the tracker says of
 * it (`units()`, `metres_waiting_for()`), whether motion readings come, and
 * how many times a part of its map has been measured again since
 * (`metres_measured_again()`).
 */
export function metresWords(units, waiting, readingsCome, again = 0) {
  if (units === 'metres') {
    if (!(again > 0)) return 'In metres, from the phone\'s motion';
    return `In metres, from the phone's motion (measured again ${again === 1 ? 'once' : `${again} times`})`;
  }
  switch (waiting) {
    case 'motion': return 'Move the phone side to side';
    case 'readings': return readingsCome ? 'Motion readings come too far apart' : 'No motion readings';
    case 'times': return 'Frames come without their times';
    case 'tracking': return 'Waiting for steady tracking';
    default: return 'Measuring: keep moving the phone';
  }
}

/** How well sizes are known, drawn in the hint (the engine; elsewhere the world is in metres from the start). */
const gauge = new SizeGauge();
/** Whose sizes the gauge is of: the session, its coaching, whether the page has wanted them, and whether it holds on for them. */
let sizing = null;
/** A hit was last kept from the page for want of sizes then (ms). */
let heldBackAt = -Infinity;
/** What to do about it is said for so long after (ms): the floor comes and goes at first. */
const HELD_BACK_FOR = 1200;
/** Since when something has stood (ms). */
let standsSince = null;
/** Once something stands, sizes are asked for no longer than this (ms); the page has more to say. */
const SIZES_ASKED_FOR = 30_000;

/**
 * The SDK's coaching, and for a page that puts things in the room the gauge
 * of how well sizes are known (`showHint`). On the engine, until they are,
 * the session's hit tests give such a page nothing to put its first thing
 * on: put down sooner, it would be of a guessed size, and change it under
 * the person's eyes. They are held back for 15 seconds at most
 * (`SizeGauge.holdOn`), and not at all with `holdOn: false`. A page whose
 * thing has a size of its own (a printed code or picture) asks for neither
 * travel nor metres (`depth: false`), and gets no gauge.
 */
export class Coaching extends SessionCoaching {
  constructor(session, { holdOn = true, ...options } = {}) {
    super(session, options);
    const mine = { session, holdOn, wanted: false, coaching: this };
    this.sizing = mine;
    sizing = mine;
    if (!holdOn || !(session instanceof ARSession)) return;
    const { hitTest } = session;
    session.hitTest = function heldBack(...where) {
      const hit = hitTest.apply(this, where);
      return hit && waitsForSizes(this) ? null : hit;
    };
  }

  /** As the page's options stand: it says so itself, or it puts things in the room. */
  get wantsSizes() {
    const { metres, depth } = this.options;
    return Boolean(metres ?? depth !== false);
  }

  update(now = performance.now()) {
    if (this.wantsSizes) this.sizing.wanted = true;
    return super.update(now);
  }
}

/**
 * Whether the page's first thing had better wait, for sizes are being
 * measured: asked where there would be a place for it, and the hint then
 * says what to do. (Its session's hit tests ask by themselves; a page that
 * takes a floor to be there where none is found yet asks before it does.)
 */
export function waitsForSizes(session) {
  // (A page asks for its first hit before it has asked for any coaching.)
  if (sizing?.session !== session || !(sizing.wanted || sizing.coaching.wantsSizes) || !sizing.holdOn || session.held.length) return false;
  const now = performance.now();
  gauge.update(session, now);
  if (!gauge.holdOn) return false;
  heldBackAt = now;
  return true;
}

/**
 * The hint's words, beside the gauge, which stands over them while it has
 * something to show. (Roundkeep has words of its own and no coaching: it
 * reads `gauge` and calls this by itself.)
 */
export { gauge };
export function sayInHint(el, words, gauged) {
  let said = el.querySelector(':scope > .hint-words');
  if (!said) {
    said = document.createElement('span');
    said.className = 'hint-words';
    el.replaceChildren(gauge.element, said);
  }
  setText(said, words);
  el.classList.toggle('is-gauged', gauged);
}

/**
 * The hint over the view (`#hint`), from the session's coaching (`advice`,
 * what `Coaching.update()` gave for this frame) and the page's own words.
 * Coaching comes first where the tracker needs something done (more detail,
 * a look back at what was placed, a little travel, a surface); then what the
 * page says about where to aim (`aim`); then coaching's asking for the
 * motion that measures sizes; then the page's last word (`otherwise`), which
 * comes first once something stands. While sizes are being measured the
 * gauge of how far that has come (`SizeGauge`) stands over the words, unless
 * the tracker needs something else done. The hint carries the topic of the
 * coaching it shows (`data-coaching`), which draws a small phone making the
 * motion asked for.
 */
export function showHint(advice, { aim = '', otherwise = '' } = {}) {
  const el = $('hint');
  if (!el) return;
  const now = performance.now();
  const { session, holdOn } = sizing?.wanted ? sizing : { session: null, holdOn: false };
  const sizes = session ? gauge.update(session, now) : null;
  const stands = Boolean(session?.held.length);
  if (stands) standsSince ??= now;
  else standsSince = null;
  // (Advice lingers a moment once it is no longer wanted; by then sizes are known.)
  const asked = advice?.topic === 'metres' && (!session || sizes === 'measuring') ? advice : null;
  const first = advice?.topic === 'metres' ? null : advice;
  const page = (words) => (words ? { topic: null, words, progress: null } : null);
  const tired = stands && holdOn && now - standsSince > SIZES_ASKED_FOR;
  const shown = first
    ?? (sizes === 'measured' && !stands ? page('Measured') : null)
    ?? (sizes === 'measuring' && now - heldBackAt < HELD_BACK_FOR ? { topic: 'metres', words: COACHING_WORDS.metres, progress: session.details?.metresProgress ?? 0 } : null)
    ?? page(aim)
    ?? (stands && holdOn ? page(otherwise) : null)
    ?? (tired ? null : asked)
    ?? page(otherwise);
  el.hidden = !shown;
  if (!shown) return;
  const gauged = sizes !== null && !tired && (!first || first.topic === 'depth' || first.topic === 'surfaces');
  sayInHint(el, headsetRuns ? forHeadset(shown.words, { gaze: aimedByLooking() }) : shown.words, gauged);
  if (shown.topic) {
    if (el.dataset.coaching !== shown.topic) el.dataset.coaching = shown.topic;
  } else if (el.dataset.coaching) {
    delete el.dataset.coaching;
  }
  if (shown.progress !== null) el.style.setProperty('--progress', shown.progress.toFixed(3));
  else el.style.removeProperty('--progress');
}

/**
 * Whether the session that runs is a headset's (`can.worldSpace`): no page
 * over its view, aimed with a controller. Set by `wireSessionStart`.
 */
let headsetRuns = false;
/** The session that runs, while one does (`wireSessionStart`). */
let runningSession = null;

/** Whether the demo's session runs on a headset now. */
export function onAHeadset() {
  return headsetRuns;
}

/**
 * Whether the headset is aimed by looking and pinching now: the made-up room
 * in VR with no controller (Apple Vision Pro's way, `transient-pointer`).
 * With a controller (a Quest on `?tracking=vr`), the controller's words.
 */
export function aimedByLooking(session = runningSession) {
  if (!session || session.backend !== 'vr' || !session.running) return false;
  const ray = session.pointer();
  return !ray || Boolean(ray.transient);
}

/**
 * The demos' words as said on a headset, where nothing is held in the hand
 * but a controller: what they say of a phone, its camera, taps and fingers,
 * put as looking and pointing, a trigger and the panel's buttons.
 */
const HEADSET_WORDS = [
  [/\bPoint the camera back (at|towards) /g, 'Look back $1 '],
  [/\bPoint the camera at something with (more )?detail/g, 'Look at something with $1detail'],
  [/\bPoint the camera down at /g, 'Point a controller down at '],
  [/\bRaise the phone to a wall\b/g, 'Point a controller at a wall'],
  [/\bPoint (?:the camera )?at ([^.,]*?)(?:,? and (?:move it a little to the side|move a step to the side|take a step sideways|move the phone a little to one side))?(?=[.,])/g, 'Point a controller at $1'],
  [/, or tap the view\./g, ', or pull a trigger.'],
  [/^Drag it with one finger\. Turn it and pinch it smaller or larger with two, or use the turn and size buttons\.$/, 'Hold a trigger on it to move it. Turn it and size it with the buttons.'],
  [/^Swipe up to shoot, or tap\.$/, 'Pull a trigger to shoot along the controller.'],
  [/^Drag to slide the piece, tap to turn it, swipe down to drop it\.$/, 'Pull a trigger to drop the piece. Slide and turn it with the buttons.'],
];

/**
 * The headset's words as said where it is aimed by looking and pinching
 * (`aimedByLooking`): a controller pointed is a look, a trigger pulled a
 * pinch, a trigger held a pinch held while the hand moves.
 */
const GAZE_WORDS = [
  [/\bPoint a controller (down )?/g, 'Look $1'],
  [/\bpoint at (her|him|it|them)\b/g, 'look at $1'],
  [/\bHold (?:a|the) trigger on (.+?) to move it\b/g, 'Pinch $1 and move your hand to move it'],
  [/\bHold a trigger and draw\b/g, 'Pinch, and move your hand to draw'],
  [/, hold the trigger,/g, ', pinch it,'],
  [/\blet go of the trigger\b/g, 'open your fingers'],
  [/\balong the controller\b/g, 'where you look'],
  [/\bpull (?:a|the) trigger on (an? \w+)/g, 'look at $1 and pinch'],
  [/\bPull (?:a|the) trigger\b/g, 'Pinch'],
  [/\bpull (?:a|the) trigger\b/g, 'pinch'],
  [/\bwith (?:a|the) trigger\b/g, 'with a pinch'],
  [/\b(?:a|the) trigger\b/g, 'a pinch'],
  [/\bcontrollers?\b/g, 'hand'],
];

/** `words` as said on a headset (`HEADSET_WORDS`), and where it is aimed by looking (`GAZE_WORDS`). */
export function forHeadset(words, { gaze = false } = {}) {
  let said = words;
  for (const [phone, headset] of HEADSET_WORDS) said = said.replace(phone, headset);
  if (gaze) for (const [trigger, pinch] of GAZE_WORDS) said = said.replace(trigger, pinch);
  return said;
}

/**
 * The advice to slow down, for a page that says what it says by itself (the
 * hands, and the demos that drive the engine themselves), settled
 * as coaching settles its advice. `rate` gives how fast the phone turns, in
 * degrees a second: a session's `turnRate`, or by default the gyroscope's
 * (`watchMotion` must have been called). `framesPerSecond` gives how many
 * frames a second the tracker keeps up with (a session's `trackingRate`, or
 * a `Meter`'s `lately`): too fast is then 3 degrees a frame, at most 90
 * degrees a second; by default, and where it gives null, 90. Call what it
 * gives once a frame, and show its advice before the page's own words:
 * `showHint(slowDown(), { otherwise })`.
 */
export function slowDownCoach(rate = () => currentMotionWatcher()?.turning() ?? null, framesPerSecond = () => null) {
  const settled = new SettledAdvice();
  return (now = performance.now()) => settled.settle(slowDownAdvice(rate(), { framesPerSecond: framesPerSecond() }), now);
}

/** Colour the brackets by how the session's tracking stands, and say it. */
export function showTracking(session) {
  const state = session.tracking;
  setState(state === 'tracking' ? 'tracking' : state === 'lost' ? 'lost' : 'searching', TRACKING_WORDS[session.backend][state]);
}

/**
 * The engine's own readings in a demo's "More" panel, in the elements marked
 * `data-engine`: where the tracker runs (`thread`), its time per frame
 * (`ms`), frames tracked per second (`frames`), reading the picture
 * (`grab`), the gyroscope (`gyro`), how often its readings come
 * (`readings`) and how the measure of distances stands (`distances`). On a
 * slow phone these say where the time goes.
 */
function showEngineDetails(session) {
  const details = session.details;
  if (!details) return;
  const rate = details.sensorRate;
  const words = {
    thread: details.thread === 'worker' ? 'In a worker' : 'On the page',
    backdrop: details.backdrop === 'frame' ? 'Drawn in step with the tracker' : 'Shown by the browser as it comes',
    ms: `${details.engineMs.toFixed(1)} ms`,
    frames: details.cameraFps === null ? details.fps.toFixed(0) : `${details.fps.toFixed(0)} of the camera's ${details.cameraFps.toFixed(0)}`,
    grab: `${details.grabMs.toFixed(1)} ms, ${{ webgl: 'through WebGL', worker: 'in the worker' }[details.frameWay] ?? 'through a canvas'}`,
    gyro: details.gyro,
    readings: rate ? `${rate.perSecond.toFixed(0)} a second, up to ${rate.longestGap.toFixed(0)} ms apart` : 'None',
    sizes: details.frameSize && details.videoSize
      ? `Tracked at ${details.frameSize.width} × ${details.frameSize.height}, from the camera's ${details.videoSize.width} × ${details.videoSize.height}`
      : 'Not started',
    distances: distancesLabel(session),
  };
  for (const el of document.querySelectorAll('[data-engine]')) {
    const text = words[el.dataset.engine];
    if (text !== undefined && el.textContent !== text) el.textContent = text;
  }
}

/** Show what belongs to the back end that runs (`data-backend="engine"` or `"webxr"`), and name it (`#backend`). */
function showBackend(session) {
  addBrowserRows();
  for (const el of document.querySelectorAll('[data-backend]')) el.hidden = el.dataset.backend !== session.backend;
  setText('backend', backendLabel(session));
}

/**
 * Rows of "More" after "Tracking by", on the browser's AR only: the
 * browser and its version (`#xr-browser`), the layer Three.js draws the
 * scene through (`#xr-layer`), and the features the browser granted the
 * session (`#xr-features`: camera access among them or not), how many
 * frames it drew in the last half second or so (`#xr-frames`), and the last
 * error nothing caught (`#xr-error`). An Android phone's AR view went
 * black in every demo on 2026-12-14 and again on 2026-12-18, the phone's AR
 * getting no camera picture until a restart: frames drawn, no error, and a
 * ring that never lands say so; a screenshot of these says what ran.
 */
/**
 * The last error that nothing caught, for "More" on the browser's AR
 * (`#xr-error`): a phone shows no console, and one thrown where the
 * browser's AR runs its frames can stop them without a word.
 */
let uncaught = null;
window.addEventListener('error', (event) => {
  uncaught = event.message || String(event.error);
});
window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason;
  uncaught = (reason && reason.message) || String(reason);
});
/** The renderer's count of frames drawn, and when it was read: how many it draws a second (`#xr-frames`). */
let drawnCount = null;

function addBrowserRows() {
  const backend = $('backend');
  const row = backend && backend.closest('div');
  if (!row || $('xr-layer')) return;
  const rowOf = (term, id) => {
    const div = document.createElement('div');
    div.dataset.backend = 'webxr';
    div.hidden = true;
    div.innerHTML = `<dt>${term}</dt><dd id="${id}">Not started</dd>`;
    return div;
  };
  row.after(
    rowOf('Browser', 'xr-browser'),
    rowOf('Drawn through', 'xr-layer'),
    rowOf('AR features', 'xr-features'),
    rowOf('Drawn a second', 'xr-frames'),
    rowOf('Last error', 'xr-error'),
  );
}

/** The browser and its version, in words: "Chrome 159", "Samsung Internet 27". */
function browserWords() {
  const agent = navigator.userAgent;
  const named = [['Samsung Internet', /SamsungBrowser\/(\d+)/], ['Meta Quest Browser', /OculusBrowser\/(\d+)/], ['Chrome', /(?:Chrome|CriOS)\/(\d+)/]];
  for (const [name, pattern] of named) {
    const found = agent.match(pattern);
    if (found) return `${name} ${found[1]}`;
  }
  return 'Not known';
}

/**
 * Fills the browser's rows of "More" (`addBrowserRows`). The layer is read
 * from the browser's own account of what it draws (the session's render
 * state), which takes in what Three.js gave it from the next frame on.
 */
function showBrowserDetails(prepared) {
  if (prepared.session.backend !== 'webxr' || !$('xr-layer')) return;
  const xr = prepared.renderer.xr.getSession();
  if (!xr) return;
  const { layers, baseLayer } = xr.renderState;
  setText('xr-browser', browserWords());
  setText('xr-layer', layers && layers.length > 0 ? 'A projection layer' : baseLayer ? 'The older single layer' : 'Nothing yet');
  // The reference spaces are features too, and always there: left out.
  const granted = Array.isArray(xr.enabledFeatures) ? xr.enabledFeatures.filter((name) => !['viewer', 'local', 'local-floor'].includes(name)) : null;
  setText('xr-features', granted ? granted.join(', ') || 'None' : 'The browser does not say');
  const frame = prepared.renderer.info.render.frame;
  const now = performance.now();
  if (drawnCount && now > drawnCount.at) {
    setText('xr-frames', `${Math.round(((frame - drawnCount.frame) * 1000) / (now - drawnCount.at))} frames`);
  }
  drawnCount = { frame, at: now };
  setText('xr-error', uncaught ?? 'None');
}

/** Whether this is a desktop: a mouse or a trackpad, that can hover. */
function onADesktop() {
  return typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches;
}

/**
 * Under the start button: on a desktop, the way into the made-up room
 * (`?tracking=preview`) for a page that can run there (not one that needs
 * the camera's picture); in the room, how to move about in it.
 */
function offerThePreview(session, button) {
  if (document.querySelector('.start-preview')) return;
  const line = document.createElement('p');
  line.className = 'start-preview';
  if (session.backend === 'vr') {
    line.textContent = 'In VR, a made-up room stands all round you at its real size: look round and walk about in it, and look at something and pinch to choose it.';
  } else if (session.backend === 'preview') {
    line.innerHTML = 'In the made-up room, drag to look round and walk with <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> or the arrow keys; <kbd>Q</kbd> and <kbd>E</kbd> crouch and rise.';
  } else {
    if (!onADesktop() || session.can.cameraPicture) return;
    const address = new URLSearchParams(location.search);
    address.set('tracking', 'preview');
    const link = document.createElement('a');
    link.href = `?${address}`;
    link.id = 'preview-link';
    link.textContent = 'No phone to hand? Try it in a made-up room';
    line.append(link);
  }
  button.insertAdjacentElement('afterend', line);
}

/**
 * The made-up room as it is furnished (`quar-made-up-room.js`, and its file
 * in `models/`, 4.4 MB): the two fetched together.
 */
function fetchTheRoom() {
  const file = new URL('./models/made_up_room-1.bin', import.meta.url).href;
  return import('./quar-made-up-room.js?v=932776f1d3').then(({ MadeUpRoom }) => MadeUpRoom.load(file));
}

/** What the address says of the room: 'furnished' or 'painted', whatever this computer makes of it; null, as it can. */
const ROOM_ASKED = new URLSearchParams(location.search).get('room');
/** The room waited for this long behind the start screen (ms); the painted one is drawn where it is not there by then. */
const ROOM_WITHIN = 20_000;
/** A million pixels of it drawn in this long at most (ms), or the painted one is: a headset draws it for two eyes. */
const ROOM_PACE = 20;
/** On its way at once where the address asks for the made-up room. */
let roomComing = ['preview', 'vr'].includes(preferenceFromAddress()) && ROOM_ASKED !== 'painted' ? fetchTheRoom() : null;
roomComing?.catch(() => undefined);

/**
 * The made-up room furnished for a session that runs in one (the preview,
 * VR), ready to draw when this resolves: fetched, its pictures decoded and
 * uploaded, its shaders compiled. The session's own painted room stands in
 * where the file does not come, or this computer draws it too slowly.
 * Never rejects.
 */
async function furnishTheRoom(session) {
  if (ROOM_ASKED === 'painted') return;
  const gl = session.backend === 'vr' ? session.renderer.getContext() : undefined;
  let late;
  const tooLate = new Promise((_, reject) => {
    late = setTimeout(() => reject(new Error('it took too long to come')), ROOM_WITHIN);
  });
  try {
    roomComing ??= fetchTheRoom();
    const painter = await Promise.race([roomComing.then((room) => room.ready(gl)), tooLate]);
    const pace = painter.pace();
    if (pace > ROOM_PACE && ROOM_ASKED !== 'furnished') throw new Error(`a million pixels of it take ${pace.toFixed(0)} ms here`);
    const room = await roomComing;
    furnishMadeUpRoom((context) => room.painter(context));
  } catch (err) {
    roomComing = null;
    console.info(`[QUAR] The made-up room is the plain one: ${err.message}.`);
  } finally {
    clearTimeout(late);
    if (gl) session.renderer.resetState();
  }
}

/** The session the room setup button asks (`wireRoomSetup`). */
let roomSession = null;

/**
 * On a headset whose room seems not to be set up (`session.roomEmpty`), and
 * whose browser can start its room setup from the AR view
 * (`can.roomSetup`, a Meta Quest): a "Set up the room" button among the
 * page's own, drawn on the panel in the view. Pressed once a session, as
 * the browser allows.
 */
function wireRoomSetup(session) {
  roomSession = session;
  let button = $('room-setup');
  if (!button) {
    button = document.createElement('button');
    button.type = 'button';
    button.id = 'room-setup';
    button.className = 'btn';
    button.textContent = 'Set up the room';
    button.dataset.xrPanel = '';
    button.hidden = true;
    ($('actions') ?? $('stage')).append(button);
    button.addEventListener('click', () => {
      button.hidden = true;
      button.dataset.asked = 'yes';
      if (roomSession) roomSession.setUpRoom();
    });
  }
  delete button.dataset.asked;
  button.hidden = true;
}

/** The room setup button shown while it is wanted. */
function showRoomSetup(session) {
  const button = $('room-setup');
  if (!button) return;
  button.hidden = !(session.running && session.can.roomSetup && session.roomEmpty && !button.dataset.asked);
}

/**
 * The start button of a demo on the AR session. `ready` is the promise of
 * what the page prepares before the tap (`prepareSession`); the button
 * waits for it. A tap starts the session at once, then `started(prepared)`
 * runs. If the session ends by itself (the person leaves the browser's AR
 * view), the start screen shows again and `ended(prepared)` runs; a second
 * tap starts afresh.
 *
 * A page with more than one session (the hands demo: one for the back
 * camera, one for the front) names them all (`sessions(prepared)`); the tap
 * starts `prepared.session` unless `start(prepared)` starts another, and
 * while the page moves from one to another (`switching()` true) the end of
 * one does not bring the start screen back. Where that move fails, the page
 * calls `backToStart(err)` on what this returns.
 */
export function wireSessionStart(ready, { started, ended, start, sessions, switching } = {}) {
  const button = $('start-btn');
  let label = button.textContent;
  const errorBox = $('start-error');
  wireReadout();
  let prepared = null;
  const showError = (err) => {
    console.error(err);
    if (!errorBox) return;
    errorBox.textContent = forPeople(err) ? err.message : `The demo did not start (${(err && err.message) || err}).`;
    errorBox.hidden = false;
  };

  button.disabled = true;
  let readings = null;
  ready.then(async (p) => {
    const { session } = p;
    if (session instanceof ARSession && inTheMadeUpRoom(session)) {
      button.textContent = 'Getting the room ready…';
      await furnishTheRoom(session);
      button.textContent = label;
    }
    prepared = p;
    // The AR session's own: which back end runs, and the made-up room.
    if (session instanceof ARSession) {
      showBackend(session);
      offerThePreview(session, button);
      // A headset with VR and no AR: the made-up room, all round.
      if (session.backend === 'vr') {
        label = 'Start in VR';
        button.textContent = label;
      }
    }
    for (const each of sessions ? sessions(p) : [session]) watchTheEnd(p, each);
    button.disabled = false;
  }, showError);

  /** The start screen again, as when the session ends. */
  function backToStart(p) {
    clearInterval(readings);
    headsetRuns = false;
    runningSession = null;
    $('start').hidden = false;
    for (const id of ['readout', 'actions', 'hint', 'details']) {
      const el = $(id);
      if (el) el.hidden = true;
    }
    const more = document.querySelector('.readout-more');
    if (more) more.setAttribute('aria-expanded', 'false');
    setState('idle');
    button.disabled = false;
    button.textContent = label;
    if (ended) ended(p);
  }

  /** When `session` ends, by itself or after an error. */
  function watchTheEnd(p, session) {
    session.onEnd(() => {
      // Moving to another of the page's sessions: no start screen.
      if (switching && switching()) return;
      backToStart(p);
    });
    session.onError((err) => {
      console.error(err);
      setState('lost', 'Stopped');
      const hint = $('hint');
      if (hint) {
        hint.hidden = false;
        hint.textContent = 'The demo stopped after an error. Reload the page to restart it.';
      }
    });
  }

  button.addEventListener('click', async () => {
    if (!prepared) return;
    button.disabled = true;
    button.textContent = 'Starting…';
    if (errorBox) errorBox.hidden = true;
    try {
      // First, while the tap still counts.
      await (start ? start(prepared) : prepared.session.start());
      headsetRuns = Boolean(prepared.session?.can?.worldSpace);
      gauge.reset();
      runningSession = prepared.session instanceof ARSession ? prepared.session : null;
      showRunning();
      clearInterval(readings);
      if (prepared.session instanceof ARSession) {
        // Where the browser's AR did not start after all, the engine runs.
        showBackend(prepared.session);
        wireRoomSetup(prepared.session);
        readings = setInterval(() => {
          showEngineDetails(prepared.session);
          showBrowserDetails(prepared);
          showRoomSetup(prepared.session);
        }, 500);
      }
      if (started) started(prepared);
    } catch (err) {
      showError(err);
      button.disabled = false;
      button.textContent = label;
    }
  });

  return {
    /** Back to the start screen, saying why (a page whose move to another session failed). */
    backToStart(err) {
      if (prepared) backToStart(prepared);
      if (err) showError(err);
    },
  };
}

/** A file name for a capture taken now: `quar-photo-20261214-081530.jpg`. */
function captureName(kind, type) {
  const now = new Date();
  const two = (n) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
  const ending = type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : type.includes('jpeg') ? 'jpg' : type.includes('mp4') ? 'mp4' : 'webm';
  return `quar-${kind}-${stamp}.${ending}`;
}

/** Seconds as minutes and seconds: 0:07. */
const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/**
 * Photos and recordings of the AR view (the session's `photo()` and
 * `record()`): a shutter and a record button down the right edge of the
 * view, a flash when a photo is taken, and a sheet with what was taken, to
 * share, save or close. Call once the session is made. The buttons show
 * while it runs where the back end can take photos (`can.photo`); a row in
 * "More" says what can be taken, and why not where nothing can. `session`
 * may be several (the hands demo's two cameras): the one that runs takes
 * them.
 *
 * `dock`: an element of the page's own to hold the buttons, first in it,
 * instead of the right edge of the view; the page then places them (the
 * lungs demo stands them on its story's panel, so the two never meet).
 */
export function wireCapture(sessions, { dock = null } = {}) {
  const all = Array.isArray(sessions) ? sessions : [sessions];
  /** The session that runs, or the first. */
  const running = () => all.find((each) => each.running) ?? all[0];
  const stage = $('stage');
  const rail = document.createElement('div');
  rail.className = 'capture-rail';
  rail.id = 'capture';
  rail.hidden = true;
  rail.innerHTML = `
    <button class="capture-btn capture-photo" type="button" id="photo-btn"><i aria-hidden="true"></i><span>Photo</span></button>
    <button class="capture-btn capture-record" type="button" id="record-btn" aria-pressed="false"><i aria-hidden="true"></i><span>Record</span></button>`;
  const flash = document.createElement('div');
  flash.className = 'capture-flash';
  flash.setAttribute('aria-hidden', 'true');
  const sheet = document.createElement('section');
  sheet.className = 'capture-sheet';
  sheet.id = 'capture-sheet';
  sheet.setAttribute('role', 'dialog');
  sheet.hidden = true;
  sheet.innerHTML = `
    <div class="capture-view"></div>
    <p class="capture-caption" id="capture-caption"></p>
    <div class="capture-actions">
      <button class="btn btn-primary" type="button" id="share-btn">Share</button>
      <a class="btn" id="save-btn" href="#" download>Save</a>
      <button class="btn" type="button" id="capture-close-btn">Close</button>
    </div>`;
  if (dock) {
    stage.append(flash, sheet);
    dock.prepend(rail);
  } else {
    stage.append(flash, rail, sheet);
  }
  const photoButton = rail.querySelector('#photo-btn');
  const recordButton = rail.querySelector('#record-btn');
  const recordLabel = recordButton.querySelector('span');
  const view = sheet.querySelector('.capture-view');
  const caption = sheet.querySelector('#capture-caption');
  const share = sheet.querySelector('#share-btn');
  const save = sheet.querySelector('#save-btn');

  // A row in "More": what can be taken here.
  const list = document.querySelector('#details dl');
  let said = null;
  if (list) {
    const row = document.createElement('div');
    row.innerHTML = '<dt>Photos and video</dt><dd data-capture>Not started</dd>';
    list.append(row);
    said = row.querySelector('dd');
  }

  let recording = null;
  let url = null;
  let file = null;

  const close = () => {
    sheet.hidden = true;
    view.replaceChildren();
    if (url) URL.revokeObjectURL(url);
    url = null;
    file = null;
    const session = running();
    rail.hidden = !(session.running && session.can.photo);
  };

  /** The sheet with what was taken, or with why nothing was. */
  const show = (kind, blob, words) => {
    close();
    sheet.hidden = false;
    rail.hidden = true;
    if (!blob) {
      sheet.setAttribute('aria-label', kind === 'photo' ? 'No photo' : 'No video');
      caption.textContent = words;
      share.hidden = true;
      save.hidden = true;
      return;
    }
    url = URL.createObjectURL(blob);
    file = new File([blob], captureName(kind, blob.type), { type: blob.type });
    const media = document.createElement(kind === 'photo' ? 'img' : 'video');
    if (kind === 'photo') {
      media.alt = 'The photo just taken';
    } else {
      Object.assign(media, { controls: true, loop: true, muted: true, playsInline: true, autoplay: true });
    }
    media.src = url;
    view.append(media);
    sheet.setAttribute('aria-label', kind === 'photo' ? 'Photo' : 'Video');
    caption.textContent = words;
    save.href = url;
    save.download = file.name;
    save.hidden = false;
    share.hidden = !(navigator.canShare && navigator.canShare({ files: [file] }));
    // Where it cannot be shared, saving it is what the sheet is for.
    save.classList.toggle('btn-primary', share.hidden);
  };

  const finish = async () => {
    const made = recording;
    recording = null;
    recordButton.setAttribute('aria-pressed', 'false');
    recordLabel.textContent = 'Record';
    photoButton.disabled = false;
    try {
      const seconds = made.seconds;
      const video = await made.stop();
      show('video', video, `Video, ${clock(seconds)}`);
    } catch (err) {
      console.error(err);
      show('video', null, (err && err.message) || 'No video could be made.');
    }
  };

  photoButton.addEventListener('click', async () => {
    photoButton.disabled = true;
    flash.classList.remove('on');
    // Again from the start: a second photo flashes too.
    void flash.offsetWidth;
    flash.classList.add('on');
    try {
      const photo = await running().photo();
      show('photo', photo, 'Photo');
    } catch (err) {
      console.error(err);
      show('photo', null, (err && err.message) || 'No photo could be taken.');
    } finally {
      photoButton.disabled = false;
    }
  });

  recordButton.addEventListener('click', () => {
    if (recording) {
      finish();
      return;
    }
    try {
      recording = running().record();
    } catch (err) {
      console.error(err);
      show('video', null, (err && err.message) || 'No video can be made here.');
      return;
    }
    recordButton.setAttribute('aria-pressed', 'true');
    recordLabel.textContent = 'Stop 0:00';
    photoButton.disabled = true;
  });

  share.addEventListener('click', async () => {
    if (!file) return;
    try {
      await navigator.share({ files: [file] });
    } catch (err) {
      // Closed without sharing: nothing to say.
      if (!err || err.name !== 'AbortError') console.error(err);
    }
  });
  sheet.querySelector('#capture-close-btn').addEventListener('click', close);

  let shownTime = '';
  for (const session of all) watch(session);

  function watch(session) {
    session.onFrame(() => {
      if (sheet.hidden) rail.hidden = !session.can.photo;
      if (said) {
        const { photo, video } = session.can;
        // The row is "Photos and video": which of them can be taken here.
        const words = video
          ? 'Both'
          : photo
            ? 'Photos only: this browser cannot record video'
            : session.backend === 'webxr'
              ? 'Neither: the browser\'s AR keeps its camera picture to itself'
              : session.backend === 'vr'
                ? 'Neither: the room in VR is made up'
                : 'Neither here';
        if (said.textContent !== words) said.textContent = words;
      }
      if (recording) {
        const time = `Stop ${clock(recording.seconds)}`;
        if (time !== shownTime) recordLabel.textContent = shownTime = time;
        // Stopped by itself (an error): what was made is shown.
        if (!recording.recording) finish();
      }
    });
    session.onEnd(() => {
      rail.hidden = true;
      // The AR view closed while recording: the video made so far is shown.
      if (recording) finish();
    });
  }
}

/**
 * A shape in dots, drawn on a canvas of its own while a model loads
 * (`show(loading)`, with a session's `loading`): MediaPipe's mean face for
 * the face demo, an open hand for the hands demo. The dots light in turn
 * from the top of the shape down or from its foot up (`from`) as the files
 * come, with a line along where they have reached; while the model is being
 * started a line runs over the shape again and again. A shape that turns
 * (`turn`) does so a little from side to side while it waits. Once the
 * model is ready it turns to face out and stands still, or fades away
 * (`fade`). Where the visitor asks for less motion it neither turns nor
 * runs a line.
 */
export class LoadingDots {
  /**
   * `points`: the shape, [x, y, z] each, in centimetres, y up and z towards
   * the viewer. `height`: the shape's height as a share of the canvas's
   * (less where the canvas is narrow); `middle`: where its middle stands, as
   * a share of the canvas's height down; `halo`: a dark rim round each dot,
   * for drawing over the camera's picture; `dots`: their size, as a share of
   * the shape's height.
   */
  constructor(canvas, points, { from = 'top', fade = false, halo = false, turn = true, height = 0.86, middle = 0.5, dots = 0.0065 } = {}) {
    this.canvas = canvas;
    this.context = canvas.getContext('2d');
    this.fade = fade;
    this.halo = halo;
    this.turn = turn;
    this.dots = dots;
    this.height = height;
    this.middle = middle;
    const xs = points.map((p) => p[0]);
    const middleX = (Math.max(...xs) + Math.min(...xs)) / 2;
    // About the middle across, so that a turn turns it about itself.
    this.points = points.map(([x, y, z]) => [x - middleX, y, z]);
    const count = this.points.length;
    const ys = this.points.map((p) => p[1]);
    const zs = this.points.map((p) => p[2]);
    this.top = Math.max(...ys);
    this.bottom = Math.min(...ys);
    this.across = Math.max(...xs) - Math.min(...xs);
    this.deep = [Math.min(...zs), Math.max(...zs)];
    // The order the dots light in: from the top down, or from the foot up.
    const down = from !== 'bottom';
    const order = this.points.map((_, i) => i).sort((a, b) => (down ? this.points[b][1] - this.points[a][1] : this.points[a][1] - this.points[b][1]));
    this.rank = new Float32Array(count);
    order.forEach((i, k) => {
      this.rank[i] = (k + 0.5) / count;
    });
    this.heightAt = order.map((i) => this.points[i][1]);
    this.loading = { stage: 'fetching', share: 0 };
    this.still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    this.began = performance.now();
    this.readyAt = null;
    this.frame = 0;
  }

  /** How loading stands: a session's `loading`. */
  show(loading) {
    if (loading.stage === 'ready' && this.loading.stage !== 'ready') this.readyAt = performance.now();
    if (loading.stage !== 'ready') this.readyAt = null;
    this.loading = loading;
    this.wake();
  }

  /** Whether it is drawn at all (its canvas is hidden otherwise). */
  set visible(on) {
    this.canvas.hidden = !on;
    if (on) {
      this.wake();
    } else if (this.frame) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    }
  }

  get visible() {
    return !this.canvas.hidden;
  }

  wake() {
    if (!this.frame && this.visible) this.frame = requestAnimationFrame((now) => this.draw(now));
  }

  /** The height on the shape, in centimetres, that a share of the dots has reached, in the order they light. */
  reached(share) {
    const last = this.points.length - 1;
    const k = Math.min(last, Math.max(0, share * this.points.length - 0.5));
    const below = Math.floor(k);
    const above = Math.min(last, below + 1);
    return this.heightAt[below] + (this.heightAt[above] - this.heightAt[below]) * (k - below);
  }

  draw(now) {
    this.frame = 0;
    const canvas = this.canvas;
    const ratio = Math.min(window.devicePixelRatio || 1, 2.5);
    const width = Math.round(canvas.clientWidth * ratio);
    const height = Math.round(canvas.clientHeight * ratio);
    if (!width || !height || !this.context) return;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const context = this.context;
    context.clearRect(0, 0, width, height);

    const { stage, share } = this.loading;
    const since = now - this.began;
    // Settling once ready: the turn eases out, and a face that fades goes.
    const settled = this.readyAt === null ? 0 : Math.min(1, (now - this.readyAt) / 700);
    const ease = settled * settled * (3 - 2 * settled);
    const opacity = this.fade ? 1 - ease : 1;
    if (opacity <= 0) {
      this.visible = false;
      return;
    }
    const swing = this.still || !this.turn ? 0 : 1 - ease;
    const yaw = 0.42 * swing * Math.sin((2 * Math.PI * since) / 6500);
    const pitch = 0.07 * swing * Math.sin((2 * Math.PI * since) / 9100);

    // How far the dots are lit, and where the line runs.
    const fetching = stage === 'fetching';
    const lit = fetching ? (share ?? 0) : 1;
    let line = null;
    if (fetching && share !== null && share > 0 && share < 1) line = share;
    else if (!this.still && (stage === 'starting' || (fetching && share === null))) line = ((since / 1900) % 1.25) - 0.1;

    const faceHeight = this.top - this.bottom;
    const scale = Math.min((this.height * height) / faceHeight, (0.86 * width) / this.across);
    const ox = width / 2;
    const oy = this.middle * height;
    const mid = (this.top + this.bottom) / 2;
    const radius = Math.max(1.1 * ratio, faceHeight * scale * this.dots);
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const [near, far] = [this.deep[1], this.deep[0]];

    const dim = new Path2D();
    const halo = new Path2D();
    const bright = new Path2D();
    const depth = [new Path2D(), new Path2D(), new Path2D(), new Path2D()];
    this.points.forEach((p, i) => {
      const x = p[0] * cy + p[2] * sy;
      const z = -p[0] * sy + p[2] * cy;
      const y = p[1] - mid;
      const y2 = y * cp - z * sp;
      const z2 = y * sp + z * cp;
      const sx = ox + x * scale;
      const syy = oy - y2 * scale;
      const rank = this.rank[i];
      if (this.halo) {
        halo.moveTo(sx + radius + 0.5 * ratio, syy);
        halo.arc(sx, syy, radius + 0.5 * ratio, 0, 2 * Math.PI);
      }
      if (line !== null && Math.abs(rank - line) < 0.025) {
        bright.moveTo(sx + radius * 1.35, syy);
        bright.arc(sx, syy, radius * 1.35, 0, 2 * Math.PI);
      } else if (rank < lit) {
        const nearness = (z2 - far) / (near - far);
        const bucket = depth[Math.max(0, Math.min(3, Math.floor(nearness * 4)))];
        bucket.moveTo(sx + radius, syy);
        bucket.arc(sx, syy, radius, 0, 2 * Math.PI);
      } else {
        dim.moveTo(sx + radius, syy);
        dim.arc(sx, syy, radius, 0, 2 * Math.PI);
      }
    });

    context.globalAlpha = opacity;
    if (this.halo) {
      context.fillStyle = 'rgba(19, 12, 34, 0.5)';
      context.fill(halo);
    }
    context.fillStyle = 'rgba(205, 178, 245, 0.2)';
    context.fill(dim);
    // Nearer dots brighter; over the camera's picture, all of them bright enough to see.
    const [faint, step] = this.halo ? [0.72, 0.09] : [0.45, 0.18];
    depth.forEach((path, k) => {
      context.fillStyle = `rgba(205, 178, 245, ${faint + step * k})`;
      context.fill(path);
    });
    if (line !== null && line > 0 && line < 1) {
      // Along where the dots have reached, a little wider than the shape.
      const at = oy - (this.reached(line) - mid) * cp * scale;
      const half = (this.across / 2 + 1.2) * scale;
      context.strokeStyle = 'rgba(238, 240, 255, 0.55)';
      context.lineWidth = Math.max(1, 0.6 * ratio);
      context.beginPath();
      context.moveTo(ox - half, at);
      context.lineTo(ox + half, at);
      context.stroke();
    }
    context.fillStyle = '#eef0ff';
    context.fill(bright);
    context.globalAlpha = 1;

    // Moving while it waits; still once settled, or where less motion is asked for.
    const moving = !this.still && (stage === 'fetching' || stage === 'starting');
    if (moving || (this.readyAt !== null && settled < 1)) this.wake();
  }
}

/**
 * Rolling frame rate and engine time, refreshed twice a second; and the
 * frame rate counted over about a second and a half, as the session counts
 * the frames its tracker keeps up with (`lately`, which the advice to slow
 * down goes by: it does not jump from one frame to the next).
 */
export class Meter {
  constructor() {
    this.fps = 0;
    this.ms = 0;
    this.rate = new FrameRate();
    /** Milliseconds per frame spent reading the picture out of the camera, where the page says. */
    this.grab = 0;
    /** Frames the camera handed the browser per second, where the browser says; else null. */
    this.camera = null;
    this.frames = 0;
    this.total = 0;
    this.grabbing = 0;
    this.presented = null;
    this.since = performance.now();
  }

  /**
   * Record one processed frame; returns true when the figures were
   * refreshed. `processMs` is the engine's time for it. `more` may say how
   * long reading the picture took (`grabMs`) and pass on what the browser
   * told about the frame (`metadata`, as `onVideoFrame` hands it over),
   * which is where the camera's own frame rate comes from.
   */
  tick(processMs, more = {}) {
    this.frames += 1;
    this.total += processMs;
    this.grabbing += more.grabMs || 0;
    const count = more.metadata ? more.metadata.presentedFrames : undefined;
    if (typeof count === 'number' && this.presented === null) this.presented = count;
    const now = performance.now();
    this.rate.add(now);
    const elapsed = now - this.since;
    if (elapsed < 500) return false;
    this.fps = (this.frames * 1000) / elapsed;
    this.ms = this.total / this.frames;
    this.grab = this.grabbing / this.frames;
    this.camera = typeof count === 'number' && this.presented !== null ? ((count - this.presented) * 1000) / elapsed : null;
    this.frames = 0;
    this.total = 0;
    this.grabbing = 0;
    this.presented = typeof count === 'number' ? count : null;
    this.since = now;
    return true;
  }

  /** Frames a second lately, counted over about a second and a half; null for the first second. */
  get lately() {
    return this.rate.perSecond();
  }
}
