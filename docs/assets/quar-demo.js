/**
 * Shared helpers for the QUAR demo pages.
 *
 * They cover the parts every demo needs and that are easy to get subtly
 * wrong: starting the camera, grabbing frames at the engine's processing size
 * without distorting them, mapping engine coordinates back onto a cover-fitted
 * video, and keeping the on-screen readout in step with the tracking state.
 */

// The `?v=` tags are written by scripts/stamp-assets.py. They tie this file
// to the engine build it was published with, whatever a browser has cached.
const ENGINE_URL = new URL('../pkg/quar_engine.js?v=17add6dfca', import.meta.url);
const WASM_URL = new URL('../pkg/quar_engine_bg.wasm?v=17add6dfca', import.meta.url);

export const $ = (id) => document.getElementById(id);

/** An error whose message is written for the person holding the phone. */
export class DemoError extends Error {
  constructor(message, cause) {
    super(message);
    this.name = 'DemoError';
    this.cause = cause;
  }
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
 * Load Three.js through the page's import map. Loaded on demand so that a
 * blocked or slow CDN produces a message on the start screen instead of a
 * page whose button silently does nothing.
 */
export async function loadThree() {
  try {
    return await import('three');
  } catch (err) {
    throw new DemoError('The 3D library did not load. Check the connection and reload the page.', err);
  }
}

// --------------------------------------------------------------- camera

function cameraErrorMessage(err) {
  switch (err && err.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Camera access is blocked. Allow the camera for this site in the browser settings, then reload.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No camera was found on this device.';
    case 'NotReadableError':
    case 'AbortError':
      return 'The camera is in use by another app. Close it and try again.';
    default:
      return `The camera did not start (${(err && err.message) || err}).`;
  }
}

/**
 * Start the camera and return a playing <video> element.
 *
 * The element is meant to be shown as the backdrop (add it to the stage):
 * a visible, muted, inline video keeps delivering frames on iOS, and letting
 * the browser composite it costs nothing compared with redrawing it on a
 * canvas every frame.
 */
export async function startCamera({ facingMode = 'environment', width = 1280, height = 720 } = {}) {
  if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new DemoError('The camera only works on a secure page. Open this demo over https, or on localhost.');
  }

  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: facingMode }, width: { ideal: width }, height: { ideal: height } },
    });
  } catch (err) {
    throw new DemoError(cameraErrorMessage(err), err);
  }

  const video = document.createElement('video');
  video.className = 'stage-layer backdrop';
  video.muted = true;
  video.playsInline = true;
  video.setAttribute('muted', '');
  video.setAttribute('playsinline', '');
  video.srcObject = stream;

  try {
    await video.play();
    if (!video.videoWidth) {
      await new Promise((resolve) => video.addEventListener('loadedmetadata', resolve, { once: true }));
    }
  } catch (err) {
    stream.getTracks().forEach((track) => track.stop());
    throw new DemoError('The camera started but its picture could not be shown. Reload the page and try again.', err);
  }

  return { video, stream };
}

/**
 * Call `onChange` whenever the camera's frame size changes, which happens
 * when a phone is turned between portrait and landscape. Anything sized from
 * the video (the frame grabber, the tracker) has to be rebuilt then.
 */
export function onVideoResize(video, onChange) {
  let width = video.videoWidth;
  let height = video.videoHeight;
  video.addEventListener('resize', () => {
    if (video.videoWidth === width && video.videoHeight === height) return;
    width = video.videoWidth;
    height = video.videoHeight;
    if (width && height) onChange();
  });
}

/** Stop every track of a camera stream. */
export function stopCamera(stream) {
  if (stream) stream.getTracks().forEach((track) => track.stop());
}

/**
 * Call `onFrame(at, metadata)` once per new camera frame, not once per display
 * refresh. `at` is the time on the page's clock; `metadata` is what the
 * browser knows about the frame (capture and presentation times), or null
 * where it does not say.
 */
export function onVideoFrame(video, onFrame) {
  let stopped = false;
  const run = (at, metadata) => {
    if (stopped) return false;
    try {
      onFrame(at, metadata);
      return true;
    } catch (err) {
      stopped = true;
      console.error(err);
      setState('lost', 'Stopped');
      const hint = $('hint');
      if (hint) {
        hint.hidden = false;
        hint.textContent = 'The demo stopped after an error. Reload the page to restart it.';
      }
      return false;
    }
  };

  if ('requestVideoFrameCallback' in HTMLVideoElement.prototype) {
    const step = (at, metadata) => {
      if (run(at, metadata)) video.requestVideoFrameCallback(step);
    };
    video.requestVideoFrameCallback(step);
  } else {
    let lastTime = -1;
    const step = () => {
      if (video.currentTime !== lastTime) {
        lastTime = video.currentTime;
        if (!run(performance.now(), null)) return;
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  return () => {
    stopped = true;
  };
}

// ------------------------------------------------------------- geometry

/** Rectangle that makes a `sw x sh` source cover a `dw x dh` box, centred. */
export function coverRect(sw, sh, dw, dh) {
  const scale = Math.max(dw / sw, dh / sh);
  const w = sw * scale;
  const h = sh * scale;
  return { x: (dw - w) / 2, y: (dh - h) / 2, w, h, scale };
}

/**
 * Size at which frames are handed to the engine: the video's own aspect
 * ratio, longest side at most `maxSide`. Squashing a 16:9 frame into 640x480
 * (as the demos used to) gives the engine non-square pixels it does not
 * expect.
 */
export function processingSize(videoWidth, videoHeight, maxSide = 640) {
  const k = Math.min(1, maxSide / Math.max(videoWidth, videoHeight));
  return {
    width: Math.max(2, Math.round((videoWidth * k) / 2) * 2),
    height: Math.max(2, Math.round((videoHeight * k) / 2) * 2),
  };
}

/** Grabs camera frames as RGBA at the processing size, reusing one canvas. */
export class FrameGrabber {
  constructor(video, maxSide = 640) {
    const { width, height } = processingSize(video.videoWidth, video.videoHeight, maxSide);
    this.video = video;
    this.width = width;
    this.height = height;
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
  }

  /** The current camera frame as ImageData (`width` x `height`). */
  grab() {
    this.ctx.drawImage(this.video, 0, 0, this.width, this.height);
    return this.ctx.getImageData(0, 0, this.width, this.height);
  }
}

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
 * Field of view of a phone's main camera along the longer side of the frame,
 * in degrees. Measured on an iPhone: its camera and its gyroscope agree at
 * about 70. It is also the engine's own default.
 */
export const DEFAULT_FIELD_OF_VIEW = 70;

const FIELD_OF_VIEW_KEY = 'quar.fieldOfView';

/**
 * The field of view the demos take this device's camera to have. A value set
 * with `setCameraFieldOfView` is remembered on this device, for all demos.
 */
export function cameraFieldOfView() {
  try {
    const stored = Number(localStorage.getItem(FIELD_OF_VIEW_KEY));
    if (stored >= 30 && stored <= 120) return stored;
  } catch (err) {
    // No storage (private browsing, or a worker): the default will do.
  }
  return DEFAULT_FIELD_OF_VIEW;
}

/** Remember another field of view for this device's camera. */
export function setCameraFieldOfView(degrees) {
  try {
    localStorage.setItem(FIELD_OF_VIEW_KEY, String(degrees));
  } catch (err) {
    console.warn('The field of view could not be saved on this device.', err);
  }
}

/**
 * A 6DoF tracker for frames of this size, told the field of view of this
 * device's camera. The lens angle matters: assume it ten degrees too narrow
 * and the pose is several times shakier.
 */
export function newTracker(engine, width, height) {
  const tracker = new engine.Tracker6DoFHandle(width, height);
  tracker.set_field_of_view(cameraFieldOfView());
  return tracker;
}

/**
 * Focal length, in pixels of the processed frame, for the field of view the
 * demos assume (`cameraFieldOfView`). Detectors that take intrinsics are
 * given this, and overlays are drawn with it.
 */
export function engineFocal(frameWidth, frameHeight) {
  const halfAngle = (cameraFieldOfView() * Math.PI) / 360;
  return Math.max(frameWidth, frameHeight) / 2 / Math.tan(halfAngle);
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

// -------------------------------------------------------------- gravity

/**
 * Which way is up.
 *
 * The tracker's world is the camera's own frame at the moment it starts, so
 * "down" in that world is wherever the bottom of the screen pointed. Anything
 * that should be level (a floor, a grid) needs the real direction of gravity,
 * which the phone's orientation sensor knows.
 *
 * Call this first thing in the start handler: iOS only grants access to the
 * sensor from inside a tap. Returns `{ up() }`, where `up()` gives the
 * direction opposite to gravity as `[x, y, z]` in the axes a Three.js scene
 * has when the tracker starts (X right, Y up, Z towards the viewer, all
 * relative to the screen), or `null` when there is no sensor to ask.
 */
export async function watchGravity() {
  const none = { up: () => null };
  const Orientation = window.DeviceOrientationEvent;
  if (!Orientation) return none;
  if (typeof Orientation.requestPermission === 'function') {
    try {
      if ((await Orientation.requestPermission()) !== 'granted') return none;
    } catch (err) {
      console.warn('Orientation sensor not available', err);
      return none;
    }
  }

  let latest = null;
  window.addEventListener('deviceorientation', (event) => {
    if (event.beta === null || event.gamma === null) return;
    latest = { beta: event.beta, gamma: event.gamma };
  });

  return {
    up() {
      if (!latest) return null;
      // Up in the device's own axes (X right, Y to the top edge, Z out of the
      // screen), from the tilt angles front-to-back (beta) and side-to-side (gamma).
      const beta = (latest.beta * Math.PI) / 180;
      const gamma = (latest.gamma * Math.PI) / 180;
      const x = -Math.cos(beta) * Math.sin(gamma);
      const y = Math.sin(beta);
      const z = Math.cos(beta) * Math.cos(gamma);
      // The picture is drawn upright for however the phone is turned.
      const turned = screen.orientation ? screen.orientation.angle : window.orientation || 0;
      const angle = (turned * Math.PI) / 180;
      return [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle), z];
    },
  };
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
 * Standard start button behaviour: disable it, run `start`, and if that
 * fails put the reason on the start screen instead of an alert box.
 */
export function wireStart(start) {
  const button = $('start-btn');
  const label = button.textContent;
  const errorBox = $('start-error');
  wireReadout();

  button.addEventListener('click', async () => {
    button.disabled = true;
    button.textContent = 'Starting…';
    if (errorBox) errorBox.hidden = true;
    try {
      await start();
    } catch (err) {
      console.error(err);
      if (errorBox) {
        errorBox.textContent =
          err instanceof DemoError ? err.message : `The demo did not start (${(err && err.message) || err}).`;
        errorBox.hidden = false;
      }
      button.disabled = false;
      button.textContent = label;
    }
  });
}

/** Rolling frame rate and engine time, refreshed twice a second. */
export class Meter {
  constructor() {
    this.fps = 0;
    this.ms = 0;
    this.frames = 0;
    this.total = 0;
    this.since = performance.now();
  }

  /** Record one processed frame; returns true when `fps` / `ms` were refreshed. */
  tick(processMs) {
    this.frames += 1;
    this.total += processMs;
    const now = performance.now();
    const elapsed = now - this.since;
    if (elapsed < 500) return false;
    this.fps = (this.frames * 1000) / elapsed;
    this.ms = this.total / this.frames;
    this.frames = 0;
    this.total = 0;
    this.since = now;
    return true;
  }
}
