/**
 * Shared helpers for the QUAR demo pages.
 *
 * They cover the parts every demo needs and that are easy to get subtly
 * wrong: starting the camera, grabbing frames at the engine's processing size
 * without distorting them, mapping engine coordinates back onto a cover-fitted
 * video, and keeping the on-screen readout in step with the tracking state.
 */

// The `?v=` tags are written by scripts/build-site.py. They tie this file
// to the engine build it was published with, whatever a browser has cached.
const ENGINE_URL = new URL('../pkg/quar_engine.js?v=947db7ad69', import.meta.url);
const WASM_URL = new URL('../pkg/quar_engine_bg.wasm?v=947db7ad69', import.meta.url);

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
 * Load Three.js through the page's import map: a copy hosted with the site
 * (`assets/vendor/`, release 160, MIT), so the demos depend on no one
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

/**
 * Reads the camera's picture through WebGL: the frame is scaled down on the
 * graphics chip, and only the small picture is fetched from it.
 *
 * On many Android phones the camera's frame lives on the graphics chip.
 * Drawing it into an ordinary canvas that is kept in memory means fetching
 * the whole frame, at full size, before it is scaled, and that fetch is the
 * slow part: 77 ms a frame on a Galaxy A51, twice what the engine took.
 */
class GlFrameReader {
  constructor(video, width, height) {
    this.video = video;
    this.width = width;
    this.height = height;
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    const gl = this.canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false });
    if (!gl) throw new Error('No WebGL');
    this.gl = gl;
    this.lost = false;
    this.canvas.addEventListener('webglcontextlost', () => {
      this.lost = true;
    });

    const shader = (kind, source) => {
      const made = gl.createShader(kind);
      gl.shaderSource(made, source);
      gl.compileShader(made);
      if (!gl.getShaderParameter(made, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(made) || 'Shader did not compile');
      return made;
    };
    const program = gl.createProgram();
    // The picture's top row goes to the bottom of the drawing, because that
    // is the row `readPixels` hands back first.
    gl.attachShader(program, shader(gl.VERTEX_SHADER, 'attribute vec2 corner; varying vec2 at; void main() { at = corner * 0.5 + 0.5; gl_Position = vec4(corner, 0.0, 1.0); }'));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, 'precision mediump float; uniform sampler2D picture; varying vec2 at; void main() { gl_FragColor = vec4(texture2D(picture, at).rgb, 1.0); }'));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || 'Program did not link');
    gl.useProgram(program);

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(program, 'corner');
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);

    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.viewport(0, 0, width, height);
    if (gl.getError() !== gl.NO_ERROR) throw new Error('WebGL would not be set up');
  }

  /** The current frame as ImageData, or null if it could not be read this way. */
  read() {
    const gl = this.gl;
    if (this.lost) return null;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.video);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    const pixels = new Uint8ClampedArray(this.width * this.height * 4);
    gl.readPixels(0, 0, this.width, this.height, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(pixels.buffer));
    if (this.lost || gl.getError() !== gl.NO_ERROR) return null;
    return new ImageData(pixels, this.width, this.height);
  }

  free() {
    const lose = this.gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    this.lost = true;
  }
}

/**
 * Grabs camera frames as RGBA at the processing size.
 *
 * There are two ways of getting the picture out of the camera, and which is
 * the faster depends on the phone: through a canvas kept in memory (the
 * browser fetches the frame and scales it there), or through WebGL (the
 * frame is scaled on the graphics chip and only the small picture is
 * fetched). The first frames are read by turns one way and the other, and
 * the way that proves faster is kept; `way` says which ('canvas' or
 * 'webgl'). Both give the same picture to within what scaling leaves open.
 */
export class FrameGrabber {
  /** Each way is tried on this many frames before one is chosen. */
  static TRIALS = 6;

  constructor(video, maxSide = 640) {
    const { width, height } = processingSize(video.videoWidth, video.videoHeight, maxSide);
    this.video = video;
    this.width = width;
    this.height = height;
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    /** The way frames are read once the trial is over; until then, the way the last frame was read. */
    this.way = 'canvas';
    /** While both ways are on trial: how long each took, frame by frame. */
    this.trial = null;
    this.gl = null;
    try {
      this.gl = new GlFrameReader(video, width, height);
      this.trial = { frames: 0, canvas: [], webgl: [] };
    } catch (err) {
      // No WebGL to be had here: the canvas it is.
    }
  }

  /** The current camera frame as ImageData (`width` x `height`). */
  grab() {
    if (!this.trial) return this.way === 'webgl' ? this.throughWebgl() || this.throughCanvas() : this.throughCanvas();

    const way = this.trial.frames % 2 === 0 ? 'canvas' : 'webgl';
    const began = performance.now();
    const frame = way === 'webgl' ? this.throughWebgl() : this.throughCanvas();
    if (!frame) return this.throughCanvas(); // WebGL gave up, and the trial with it
    this.trial[way].push(performance.now() - began);
    this.trial.frames += 1;
    this.way = way;
    if (this.trial.frames >= 2 * FrameGrabber.TRIALS) {
      // The first reading each way pays for setting up; the later ones tell.
      const typical = (times) => {
        const later = times.slice(Math.floor(times.length / 3)).sort((a, b) => a - b);
        return later[Math.floor(later.length / 2)];
      };
      this.settle(typical(this.trial.webgl) < typical(this.trial.canvas) ? 'webgl' : 'canvas');
    }
    return frame;
  }

  /** Keep to one way from here on. */
  settle(way) {
    this.way = way === 'webgl' && this.gl ? 'webgl' : 'canvas';
    this.trial = null;
    if (this.way === 'canvas' && this.gl) {
      this.gl.free();
      this.gl = null;
    }
  }

  throughCanvas() {
    this.ctx.drawImage(this.video, 0, 0, this.width, this.height);
    return this.ctx.getImageData(0, 0, this.width, this.height);
  }

  /** Null, with WebGL given up for good, if the frame could not be read that way. */
  throughWebgl() {
    const frame = this.gl ? this.gl.read() : null;
    if (!frame) this.settle('canvas');
    return frame;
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

const GYRO_READING_KEY = 'quar-gyro-reading';

/**
 * How the engine read this device's gyroscope the last time it worked that
 * out (`{ order, delay }`: which axis each rate belongs to, and how many
 * milliseconds after the motion it shows a frame is stamped), or null.
 */
export function rememberedGyroReading() {
  try {
    const stored = JSON.parse(localStorage.getItem(GYRO_READING_KEY));
    const known = stored && (stored.order === 'standard' || stored.order === 'webkit');
    if (known && Number.isFinite(stored.delay) && stored.delay >= -20 && stored.delay <= 150) {
      return { order: stored.order, delay: stored.delay };
    }
  } catch (err) {
    // No storage, or nothing sensible in it: the engine works it out afresh.
  }
  return null;
}

/** What each tracker was told about the gyroscope when it was made, and what it has said since. */
const gyroReadingsGiven = new WeakMap();
const gyroNotes = new WeakMap();

/** The reading a tracker made by `newTracker` was given to begin with, or null. */
export function gyroReadingGiven(tracker) {
  return gyroReadingsGiven.get(tracker) || null;
}

/**
 * Keep up with how a tracker reads the gyroscope, so that the next tracker
 * (on this page or on the next visit) can begin where this one got to. Call
 * it after a frame; `trackFrame` does. Working out how to read the gyroscope
 * takes the engine the first second or so of a session, and until it has, a
 * camera carried past a floor takes its own travel for turning.
 *
 * A reading the engine has dropped again is forgotten here too.
 */
export function noteGyroReading(tracker) {
  const note = gyroNotes.get(tracker) || { frames: 0, status: 'none', kept: null };
  gyroNotes.set(tracker, note);
  note.frames += 1;
  if (note.frames % 30 !== 0) return;
  const status = tracker.gyro_status();
  try {
    if (status === 'used') {
      const reading = { order: tracker.gyro_axis_order(), delay: Math.round(tracker.gyro_delay_ms() * 10) / 10 };
      const changed = !note.kept || note.kept.order !== reading.order || Math.abs(note.kept.delay - reading.delay) >= 1;
      if (changed && Number.isFinite(reading.delay)) {
        localStorage.setItem(GYRO_READING_KEY, JSON.stringify(reading));
        note.kept = reading;
      }
    } else if (note.status === 'used') {
      localStorage.removeItem(GYRO_READING_KEY);
      note.kept = null;
    }
  } catch (err) {
    // No storage: every session then works the reading out for itself.
  }
  note.status = status;
}

/**
 * A 6DoF tracker for frames of this size, told the field of view of this
 * device's camera and, if the engine has worked it out on this device
 * before, how to read its gyroscope. The lens angle matters: assume it ten
 * degrees too narrow and the pose is several times shakier.
 */
export function newTracker(engine, width, height) {
  const tracker = new engine.Tracker6DoFHandle(width, height);
  tracker.set_field_of_view(cameraFieldOfView());
  const reading = rememberedGyroReading();
  if (reading && typeof tracker.set_gyro_reading === 'function' && tracker.set_gyro_reading(reading.order, reading.delay)) {
    gyroReadingsGiven.set(tracker, reading);
  }
  // Where the page watches the gyroscope, the new tracker gets its readings.
  if (motionWatcher) motionWatcher.feed(tracker);
  return tracker;
}

/**
 * When the camera captured a frame, on the page's clock, as far as the
 * browser says. `at` and `metadata` are what `onVideoFrame` hands over.
 * Browsers that report a capture time give a steadier clock than the moment
 * the page happened to be told (on an iPhone the latter wanders by 10 ms and
 * more), and the gyroscope has to be lined up with the picture to within a
 * few milliseconds.
 */
export function frameTime(at, metadata) {
  const captured = metadata ? metadata.captureTime : undefined;
  // A capture time on some other clock would be worse than none.
  return typeof captured === 'number' && captured <= at + 50 && captured >= at - 500 ? captured : at;
}

/**
 * Give a tracker a frame together with the time it was captured, and return
 * the pose. Use this instead of `tracker.process_frame`: without the time the
 * engine cannot use the gyroscope.
 */
export function trackFrame(tracker, frame, at, metadata) {
  const pose = tracker.process_frame_at(frame.data, frame.width, frame.height, frameTime(at, metadata));
  noteGyroReading(tracker);
  return pose;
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

// -------------------------------------------------------------- sensors

let sensorAccess = null;

/**
 * Ask for the motion and orientation sensors, once. iOS grants them only
 * from inside a tap and asks the person; elsewhere there is nothing to ask.
 * The first call must therefore come first thing in the start handler
 * (`watchGravity` and `watchMotion` make it themselves). Resolves to whether
 * the sensors may be used.
 */
export function requestSensorAccess() {
  if (!sensorAccess) {
    const asks = [];
    for (const Kind of [window.DeviceMotionEvent, window.DeviceOrientationEvent]) {
      if (Kind && typeof Kind.requestPermission === 'function') {
        asks.push(Kind.requestPermission().catch((err) => {
          console.warn('Motion sensors not available', err);
          return 'denied';
        }));
      }
    }
    sensorAccess = Promise.all(asks).then((answers) => answers.every((answer) => answer === 'granted'));
  }
  return sensorAccess;
}

/** How far the screen is turned from the device's natural position, in degrees. */
export function screenAngle() {
  if (typeof screen !== 'undefined' && screen.orientation) return screen.orientation.angle;
  return typeof window !== 'undefined' && typeof window.orientation === 'number' ? window.orientation : 0;
}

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
/**
 * Which way is up, in the scene's axes as the screen shows them (X right, Y
 * up, Z towards the viewer), from a `deviceorientation` reading: the tilt
 * front-to-back (`beta`) and side-to-side (`gamma`), in degrees, and the
 * angle the screen is turned by.
 */
export function upFromTilt(betaDegrees, gammaDegrees, screenDegrees) {
  // Up in the device's own axes (X right, Y to the top edge, Z out of the
  // screen).
  const beta = (betaDegrees * Math.PI) / 180;
  const gamma = (gammaDegrees * Math.PI) / 180;
  const x = -Math.cos(beta) * Math.sin(gamma);
  const y = Math.sin(beta);
  const z = Math.cos(beta) * Math.cos(gamma);
  // The picture is drawn upright for however the phone is turned.
  const angle = (screenDegrees * Math.PI) / 180;
  return [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle), z];
}

export async function watchGravity() {
  const none = { up: () => null };
  if (!window.DeviceOrientationEvent || !(await requestSensorAccess())) return none;

  let latest = null;
  window.addEventListener('deviceorientation', (event) => {
    if (event.beta === null || event.gamma === null) return;
    latest = { beta: event.beta, gamma: event.gamma };
  });

  return {
    up() {
      return latest ? upFromTilt(latest.beta, latest.gamma, screenAngle()) : null;
    },
  };
}

/**
 * Finds level surfaces (a floor, a table top) in the tracker's map, and says
 * what a line of sight lands on.
 *
 * Until the map shows a surface, a demo has to take the floor's height on
 * trust (a set distance below the phone). Where the map holds a level patch
 * of points, that patch is where the engine's own world has the surface, and
 * things stood on it stay put as the phone moves about. The map only forms
 * once the camera has travelled a little, so this takes a step or two to the
 * side while looking at the surface.
 *
 * `find` gives the overview: the heights at which mapped points gather
 * across the whole map (`layers`). `under` answers for one line of sight,
 * and goes by the mapped points around the place where that line comes
 * down, not by the overview: a map made by a phone in a hand is never quite
 * true, and a floor that it has a few hundredths higher at one end of a room
 * than at the other is still, under the ring, the floor.
 */
export class LevelFinder {
  constructor(engine) {
    this.detector = new engine.PlaneDetectorHandle();
    this.detector.set_min_inliers(LevelFinder.FEWEST);
    this.band = null;
    this.scale = 1.5;
    this.up = [0, 1, 0];
    /** Two level directions at right angles to each other, and the mapped points below the origin. */
    this.side = [1, 0, 0];
    this.ahead = [0, 0, 1];
    this.points = [];
    this.rough = [];
    this.toldUp = false;
    /**
     * The surfaces found at the last look, the one with most points first:
     * `below` is how far under the tracker's origin it lies (in the
     * tracker's units), `count` how many mapped points lie on it, `points`
     * where they are (scene axes: X right, Y up, Z towards the viewer).
     */
    this.layers = [];
  }

  /** A surface must rest on at least this many mapped points. */
  static FEWEST = 12;

  /** No more than this many surfaces are looked for. */
  static MOST = 3;

  /** A line of sight lands on a surface if this many mapped points at one height are near where it lands. */
  static NEAR = 5;

  /**
   * ... and how many when roughly placed points have to be counted to see
   * it. Their distances are uncertain enough for a few of them on a cabinet
   * front to pass for a ledge half way up it (seen on a recording, on five
   * to nine points; the floor behind showed on twelve and more).
   */
  static NEAR_ROUGHLY = 10;

  /** "Near" is within this share of the distance along the line of sight. */
  static REACH = 0.2;

  /** "At one height" is within this many bands (a band is 3% of the scene distance). */
  static LEVEL = 3;

  /**
   * Look again. `up` is the direction opposite to gravity in the tracker's
   * world, in the scene's axes: what `watchGravity().up()` gave at the
   * moment the tracker was created, not what it gives now (that follows the
   * phone as it tilts). Null means the screen's own up at that moment.
   * Returns how many surfaces are known.
   */
  find(tracker, up) {
    this.scale = tracker.get_scale();
    const length = up ? Math.hypot(up[0], up[1], up[2]) : 0;
    this.up = length > 0 ? [up[0] / length, up[1] / length, up[2] / length] : [0, 1, 0];
    this.toldUp = true;
    this.take(tracker);
    // The overview goes by the well-placed points if they are enough to show
    // a surface at all, otherwise by every point.
    const enough = this.points.length >= 3 * LevelFinder.FEWEST;
    this.layers = this.layersOf(enough ? this.points : this.rough, this.scale);
    return this.layers.length;
  }

  /**
   * Take in the map as it is now, for `under` to go by. Cheap enough for
   * every few frames, and worth it: while the phone travels, the points
   * under the ring are the ones mapped a moment ago. (`find` does this too,
   * and looks for surfaces across the whole map besides, which costs more.)
   */
  watch(tracker) {
    if (!this.toldUp) return; // `find` says which way is up
    this.scale = tracker.get_scale();
    this.take(tracker);
  }

  /**
   * Take in the tracker's map: the points whose place is known well
   * (`points`), where the engine says which those are, and all of them
   * (`rough`). A point is first mapped from two views close together, which
   * places it only roughly; surfaces are measured by the well-placed ones
   * wherever there are enough of them, and by all of them where there are
   * not (a scene far away, of which the camera has seen little from the
   * side).
   */
  take(tracker) {
    const all = tracker.get_map_points();
    const settled = typeof tracker.get_settled_map_points === 'function' ? tracker.get_settled_map_points() : all;
    this.rough = this.below(all, this.up, this.scale);
    this.points = settled.length === all.length ? this.rough : this.below(settled, this.up, this.scale);
  }

  /**
   * The mapped points clearly below where the camera started, lowest first,
   * each as `{ scene, height, level }`: in the scene's axes, how high along
   * `up`, and turned until up is the Y axis (which is how the plane detector
   * wants it). The map is in the engine's axes (Y down, Z forward).
   */
  below(map, up, scale) {
    // Two directions at right angles to up and to each other.
    const any = Math.abs(up[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1];
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    let side = cross(any, up);
    const sideLength = Math.hypot(side[0], side[1], side[2]);
    side = side.map((v) => v / sideLength);
    const ahead = cross(side, up);
    this.side = side;
    this.ahead = ahead;
    const below = [];
    for (let i = 0; i + 2 < map.length; i += 3) {
      const scene = [map[i], -map[i + 1], -map[i + 2]];
      const height = scene[0] * up[0] + scene[1] * up[1] + scene[2] * up[2];
      if (height > -0.1 * scale) continue;
      below.push({
        scene,
        height,
        level: [scene[0] * side[0] + scene[1] * side[1] + scene[2] * side[2], height, scene[0] * ahead[0] + scene[1] * ahead[1] + scene[2] * ahead[2]],
      });
    }
    return below.sort((a, b) => a.height - b.height);
  }

  /** Forget what was found: the tracker has started a new world. */
  forget() {
    this.layers = [];
    this.points = [];
    this.rough = [];
    this.toldUp = false;
  }

  /**
   * The level surface a line of sight lands on, going by the mapped points
   * around the place where it comes down: `{ below, count, rough }`, how far
   * under the tracker's origin the surface is there (in the tracker's
   * units), how many mapped points say so, and whether roughly placed
   * points had to be counted to find it. `origin` and `direction` are in
   * the scene's axes. Null if the line lands on nothing that is mapped.
   *
   * A mapped point bears on the line if the line, at that point's own
   * height, passes close to it. Points on a level surface that bear on it
   * share a height and lie about the place where the line meets them; where
   * two heights qualify (a table top, and the floor beyond its edge), the
   * line has met the nearer first. Points up a wall bear on it at every
   * height and gather at none, and those along its foot lie in a row: a
   * surface has to spread both ways.
   */
  under(origin, direction) {
    // By the well-placed points if they show a surface there; if not, by all.
    const surface = this.surfaceAmong(this.points, origin, direction, LevelFinder.NEAR);
    if (surface || this.rough === this.points) return surface && { ...surface, rough: false };
    const roughly = this.surfaceAmong(this.rough, origin, direction, LevelFinder.NEAR_ROUGHLY);
    return roughly && { ...roughly, rough: true };
  }

  /**
   * `under`, going by the given mapped points (as `below` prepares them);
   * a surface has to show on at least `fewest` of them.
   */
  surfaceAmong(points, origin, direction, fewest) {
    const u = this.up;
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const descent = dot(direction, u);
    if (descent >= -1e-6) return null; // not looking down
    const height = dot(origin, u);
    const near = [];
    for (const point of points) {
      const along = (point.height - height) / descent;
      if (along <= 0) continue;
      const reach = Math.max(LevelFinder.REACH * along, 0.08 * this.scale);
      const off = [0, 1, 2].map((k) => point.scene[k] - origin[k] - along * direction[k]);
      if (Math.hypot(off[0], off[1], off[2]) <= reach) {
        near.push({ height: point.height, reach, across: dot(off, this.side), away: dot(off, this.ahead) });
      }
    }
    if (near.length < fewest) return null;
    near.sort((a, b) => b.height - a.height); // the highest is the first the line passes

    // Every run of points within one level's thickness of each other that is
    // a surface: enough of them, spread both ways about the line.
    const thick = LevelFinder.LEVEL * 0.03 * this.scale;
    const patches = [];
    for (let i = 0, j = 0; i < near.length; i += 1) {
      while (j < near.length && near[i].height - near[j].height <= thick) j += 1;
      const count = j - i;
      if (count < fewest) continue;
      const run = near.slice(i, j);
      const mean = (pick) => run.reduce((sum, p) => sum + pick(p), 0) / count;
      const [ma, mw] = [mean((p) => p.across), mean((p) => p.away)];
      const [saa, sww, saw] = [
        mean((p) => (p.across - ma) ** 2), mean((p) => (p.away - mw) ** 2), mean((p) => (p.across - ma) * (p.away - mw)),
      ];
      // The narrower of the two widths of the patch (the smaller root of its spread).
      const narrow = Math.sqrt(Math.max(0, (saa + sww) / 2 - Math.hypot((saa - sww) / 2, saw)));
      if (narrow < 0.15 * mean((p) => p.reach)) continue;
      patches.push({ top: near[i].height, bottom: near[j - 1].height, count, middle: run[Math.floor(count / 2)].height });
    }
    if (patches.length === 0) return null;
    // The fullest patch is a surface. One that lies clear above it is another, nearer one.
    const fullest = patches.reduce((best, patch) => (patch.count > best.count ? patch : best));
    const nearer = patches.filter((patch) => patch.bottom > fullest.top + thick);
    const chosen = nearer.length ? nearer.reduce((best, patch) => (patch.count > best.count ? patch : best)) : fullest;
    return { below: -chosen.middle, count: chosen.count };
  }

  /**
   * The level surfaces among mapped points below the origin (as `below`
   * prepares them). `scale` is the tracker's scene distance, which sets how
   * big its units are and with them how thick a layer of points may be.
   */
  layersOf(points, scale = 1.5) {
    const layers = [];
    const band = 0.03 * scale; // half the thickness a layer of points may have
    let below = points;
    if (below.length < LevelFinder.FEWEST) return layers;
    if (this.band !== band) {
      this.detector.set_inlier_threshold(band);
      this.band = band;
    }

    while (layers.length < LevelFinder.MOST && below.length >= LevelFinder.FEWEST) {
      // Points on a level surface share a height. Find the height at which
      // most of them gather: the layer, two bands thick, holding the most.
      let first = 0;
      let count = 0;
      for (let i = 0, j = 0; i < below.length; i += 1) {
        while (j < below.length && below[j].height <= below[i].height + 2 * band) j += 1;
        if (j - i > count) {
          count = j - i;
          first = i;
        }
      }
      // It has to stand out. Points scattered over a wall also put some in
      // every layer; a floor puts several times as many in one.
      const range = below[below.length - 1].height - below[0].height;
      const byChance = range > 2 * band ? (below.length * 2 * band) / range : 0;
      if (count < LevelFinder.FEWEST || (range > 8 * band && count < 2.5 * byChance)) break;
      const layer = below.slice(first, first + count);
      below = [...below.slice(0, first), ...below.slice(first + count)];

      // Whether the layer is a surface, and a level one, is for the
      // engine's plane detector to say: points at one height along the foot
      // of a wall are in a line, not on a floor.
      const found = this.detector.detect_planes(new Float64Array(layer.flatMap((point) => point.level)));
      let surface = null;
      for (let k = 0; k < found; k += 1) {
        const plane = this.detector.get_plane(k);
        if (!plane) continue;
        const isLevel = Math.abs(plane.normal_y) >= 0.96;
        const isWide = Math.min(plane.width, plane.height) >= 0.2 * scale;
        if (isLevel && isWide && plane.inlier_count >= LevelFinder.FEWEST && (!surface || plane.inlier_count > surface.count)) {
          surface = { below: -plane.center_y, count: plane.inlier_count };
        }
        plane.free();
      }
      if (surface) {
        layers.push({
          ...surface,
          points: layer.filter((point) => Math.abs(point.height + surface.below) <= 2 * band).map((point) => point.scene),
        });
      }
    }
    return layers.sort((a, b) => b.count - a.count);
  }

  free() {
    this.detector.free();
  }
}

// ------------------------------------------------- a target in the world

const rotate = (q, v) => {
  // v turned by the quaternion q = [x, y, z, w].
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [
    v[0] + w * tx + (y * tz - z * ty),
    v[1] + w * ty + (z * tx - x * tz),
    v[2] + w * tz + (x * ty - y * tx),
  ];
};
const multiply = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const conjugate = (q) => [-q[0], -q[1], -q[2], q[3]];
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/**
 * Keeps a target of known size (a QR code, a registered picture) in the
 * tracker's world, and works out how many of the tracker's units make a
 * metre.
 *
 * The target's detector says where the target is from the camera, in metres
 * (its printed size is known). The tracker says where the camera is in a
 * world of its own, in units of its own: one camera cannot measure distance.
 * One sighting ties the two together in direction but not in size. Two
 * sightings from different places do both: the camera moved so many metres
 * by the target's account and so many units by the tracker's. With that
 * known, the target has a place in the tracker's world, and what stands on
 * it can stay there after the target has left the view.
 *
 * Everything here is in the scene's axes (X right, Y up, Z towards the
 * viewer), as `applyPose` gives the camera and as a target's pose reads once
 * its Y and Z are negated.
 */
export class TargetAnchor {
  constructor() {
    this.forget();
  }

  /** Start over: the tracker has begun a new world. */
  forget() {
    this.sightings = [];
    /** How many of the tracker's units make a metre; null until two sightings far enough apart agree. */
    this.unitsPerMetre = null;
    /** Where the target is in the tracker's world (null until first seen), and how it is turned. */
    this.position = null;
    this.rotation = null;
  }

  /**
   * A frame in which the target was seen. `cameraPosition` and
   * `cameraRotation` (a quaternion [x, y, z, w]) are the tracker's pose;
   * `targetPosition` (metres) and `targetRotation` are the target as seen
   * from the camera. Returns whether the scale is known.
   */
  see(cameraPosition, cameraRotation, targetPosition, targetRotation) {
    // Where the camera is as the target has it: in the target's own axes,
    // in metres.
    const fromTarget = rotate(conjugate(targetRotation), targetPosition.map((v) => -v));
    const away = Math.hypot(...targetPosition);
    const last = this.sightings[this.sightings.length - 1];
    // Sightings are kept a couple of centimetres apart, forty at most.
    if (!last || distance(last.fromTarget, fromTarget) >= 0.02) {
      this.sightings.push({ camera: [...cameraPosition], fromTarget, away });
      if (this.sightings.length > 40) this.sightings.shift();
      this.measure();
    }

    // The target's place in the tracker's world, by this sighting. Before
    // the scale is known any scale puts it in the right place on screen for
    // this very frame, which is all that can be asked.
    const scale = this.unitsPerMetre ?? 1;
    const offset = rotate(cameraRotation, targetPosition.map((v) => v * scale));
    this.position = cameraPosition.map((v, i) => v + offset[i]);
    this.rotation = multiply(cameraRotation, targetRotation);
    return this.unitsPerMetre !== null;
  }

  /**
   * How many of the tracker's units the camera travelled for each metre the
   * target saw it travel, over every pair of sightings far enough apart for
   * the difference to stand clear of the noise in either. The middle value
   * is taken, once there are a few and they agree.
   */
  measure() {
    const ratios = [];
    for (let i = 0; i < this.sightings.length; i += 1) {
      for (let j = i + 1; j < this.sightings.length; j += 1) {
        const a = this.sightings[i];
        const b = this.sightings[j];
        const metres = distance(a.fromTarget, b.fromTarget);
        if (metres < Math.max(0.04, 0.08 * Math.min(a.away, b.away))) continue;
        const units = distance(a.camera, b.camera);
        if (units > 0) ratios.push(units / metres);
      }
    }
    if (ratios.length < 3) return;
    ratios.sort((a, b) => a - b);
    const at = (share) => ratios[Math.min(ratios.length - 1, Math.floor(share * ratios.length))];
    const middle = at(0.5);
    // The middle half of them within a third of the middle value: they agree.
    if (at(0.75) - at(0.25) <= 0.33 * middle) this.unitsPerMetre = middle;
  }
}

/**
 * What a `devicemotion` event says about turning, in the form the engine
 * takes it (`push_rotation_rate`): the time, the three rates exactly as the
 * browser names them, and the screen's angle. Null when the event carries no
 * rates. Nothing is converted here on purpose: browsers disagree about which
 * axis each rate belongs to, and the engine works that out itself.
 */
export function rotationReading(event, now = performance.now()) {
  const rate = event.rotationRate;
  if (!rate || typeof rate.alpha !== 'number' || typeof rate.beta !== 'number' || typeof rate.gamma !== 'number') return null;
  // The event's own time, where it is on the page's clock (some browsers
  // have stamped these events with the time of day instead).
  const t = Math.abs(event.timeStamp - now) < 1000 ? event.timeStamp : now;
  return { t, alpha: rate.alpha, beta: rate.beta, gamma: rate.gamma, angle: screenAngle() };
}

let motionWatcher = null;

/**
 * Hand the phone's gyroscope to the tracker.
 *
 * The camera alone cannot tell a sideways step past a wall from a turn; the
 * gyroscope can, and it keeps the orientation going when the picture gives
 * nothing to hold on to. The engine does not take it on trust: it first
 * checks the readings against the camera's own turning, and reports the
 * outcome as `tracker.gyro_status()`.
 *
 * Call this first thing in the start handler (iOS grants the sensor only
 * from inside a tap), before creating a tracker. Every tracker made with
 * `newTracker` afterwards receives the readings, as does anything passed to
 * `feed` (an object with a `push_rotation_rate` method, for instance one
 * that forwards to a worker). Frames must then be given with `trackFrame`,
 * so that the engine knows when each was captured.
 *
 * Returns `{ feed(sink), onEvent(callback), readings, status(tracker),
 * label(tracker), rate() }`.
 */
export async function watchMotion() {
  if (motionWatcher) return motionWatcher;
  const sinks = new Set();
  const listeners = [];
  const arrivals = []; // when the last readings were handed on, on the page's clock
  const watcher = {
    /** Number of readings handed on so far. */
    readings: 0,
    feed(sink) {
      sinks.add(sink);
    },
    /** Call `callback(event, reading, fed)` for every motion event, after the trackers have had it. */
    onEvent(callback) {
      listeners.push(callback);
    },
    /** 'none' | 'checking' | 'used' | 'rejected', for a tracker that is being fed. */
    status(tracker) {
      return watcher.readings > 0 && tracker ? tracker.gyro_status() : 'none';
    },
    /**
     * The same in words for a readout. While the engine is still checking
     * the gyroscope, it says what the check is waiting for.
     */
    label(tracker) {
      const status = watcher.status(tracker);
      const waiting = status === 'checking' && typeof tracker.gyro_waiting_for === 'function' ? tracker.gyro_waiting_for() : '';
      return gyroLabel(status, waiting);
    },
    /**
     * How the readings have been coming in over the last two seconds:
     * `{ perSecond, longestGap }` (the gap in milliseconds, counting the
     * time since the latest one), or null if none came. A page that is
     * busy with a frame is not handed readings meanwhile, and the engine
     * cannot follow a turn across gaps of more than a tenth of a second.
     */
    rate(now = performance.now()) {
      while (arrivals.length && arrivals[0] < now - 2000) arrivals.shift();
      if (arrivals.length === 0) return null;
      let longestGap = now - arrivals[arrivals.length - 1];
      for (let i = 1; i < arrivals.length; i += 1) longestGap = Math.max(longestGap, arrivals[i] - arrivals[i - 1]);
      const span = Math.max(250, Math.min(2000, now - arrivals[0]));
      return { perSecond: (arrivals.length * 1000) / span, longestGap };
    },
  };
  motionWatcher = watcher;
  if (!window.DeviceMotionEvent || !(await requestSensorAccess())) return watcher;

  window.addEventListener('devicemotion', (event) => {
    const reading = rotationReading(event);
    let fed = false;
    if (reading) {
      for (const sink of sinks) {
        try {
          sink.push_rotation_rate(reading.t, reading.alpha, reading.beta, reading.gamma, reading.angle);
          fed = true;
        } catch (err) {
          sinks.delete(sink); // a tracker that has been freed
        }
      }
      if (fed) {
        watcher.readings += 1;
        arrivals.push(performance.now());
        if (arrivals.length > 400) arrivals.shift();
      }
    }
    for (const callback of listeners) callback(event, reading, fed);
  });
  return watcher;
}

/**
 * Words for the gyroscope's status in a readout. `waiting` is what the
 * engine's check is waiting for (`tracker.gyro_waiting_for()`), if anything.
 */
export function gyroLabel(status, waiting = '') {
  switch (status) {
    case 'used': return 'In use';
    case 'checking':
      switch (waiting) {
        case 'turning': return 'Checking: turn the phone a little';
        case 'readings': return 'Checking: its readings come too far apart';
        case 'matches': return 'Checking: too few points in view';
        case 'times': return 'Checking: frames come without their times';
        default: return 'Checking';
      }
    case 'rejected': return 'Left out';
    default: return 'None';
  }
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
}
