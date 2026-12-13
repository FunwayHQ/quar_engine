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
const ENGINE_URL = new URL('../pkg/quar_engine.js?v=85b78ae736', import.meta.url);
const WASM_URL = new URL('../pkg/quar_engine_bg.wasm?v=85b78ae736', import.meta.url);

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
  // Where the page watches the gyroscope, the new tracker gets its readings;
  // and likewise the orientation sensor's, from which it learns which way is
  // up.
  if (motionWatcher) motionWatcher.feed(tracker);
  if (orientationWatcher) orientationWatcher.feed(tracker);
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
 * (`watchOrientation` and `watchMotion` make it themselves). Resolves to whether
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
 * What a `deviceorientation` event says, in the form the engine takes it
 * (`push_orientation`): the time, the three angles exactly as the browser
 * names them (NaN where it gives none) and the screen's angle. Null when the
 * event has no tilt to report. Nothing is converted here on purpose: the
 * engine works out which way is up from the raw readings itself.
 */
export function orientationReading(event, now = performance.now()) {
  if (typeof event.beta !== 'number' || typeof event.gamma !== 'number') return null;
  const t = Math.abs(event.timeStamp - now) < 1000 ? event.timeStamp : now;
  return {
    t,
    alpha: typeof event.alpha === 'number' ? event.alpha : Number.NaN,
    beta: event.beta,
    gamma: event.gamma,
    angle: screenAngle(),
  };
}

let orientationWatcher = null;

/**
 * Hand the phone's orientation sensor to the tracker, which learns from it
 * which way is up.
 *
 * The tracker's world is the camera's own frame at the moment it starts, so
 * "down" in that world is wherever the bottom of the screen pointed.
 * Anything that should be level (a floor, a grid), and telling a floor from
 * a wall, needs the real direction of gravity, which the sensor knows. The
 * engine puts the readings of the last seconds together
 * (`tracker.get_up()`, `tracker.up_source()`).
 *
 * Call this first thing in the start handler (iOS grants the sensor only
 * from inside a tap), before creating a tracker. Every tracker made with
 * `newTracker` afterwards receives the readings, as does anything passed to
 * `feed` (an object with a `push_orientation` method).
 *
 * Returns `{ feed(sink), onEvent(callback), readings }`.
 */
export async function watchOrientation() {
  if (orientationWatcher) return orientationWatcher;
  const sinks = new Set();
  const listeners = [];
  const watcher = {
    /** Number of readings handed on so far. */
    readings: 0,
    feed(sink) {
      sinks.add(sink);
    },
    /** Call `callback(event, reading, fed)` for every orientation event, after the trackers have had it. */
    onEvent(callback) {
      listeners.push(callback);
    },
  };
  orientationWatcher = watcher;
  if (!window.DeviceOrientationEvent || !(await requestSensorAccess())) return watcher;

  window.addEventListener('deviceorientation', (event) => {
    const reading = orientationReading(event);
    let fed = false;
    if (reading) {
      for (const sink of sinks) {
        try {
          sink.push_orientation(reading.t, reading.alpha, reading.beta, reading.gamma, reading.angle);
          fed = true;
        } catch (err) {
          sinks.delete(sink); // a tracker that has been freed
        }
      }
      if (fed) watcher.readings += 1;
    }
    for (const callback of listeners) callback(event, reading, fed);
  });
  return watcher;
}

// ------------------------------------------------------------- surfaces

/** A point or direction of the engine's world (X right, Y down, Z forward) in the scene's axes. */
export const toScene = (v) => [v[0], -v[1], -v[2]];

/**
 * Which way is up in the scene's axes (X right, Y up, Z towards the
 * viewer), by the tracker: from the orientation sensor once it has been
 * heard from, the top of the first picture until then.
 */
export function sceneUp(tracker) {
  return toScene(tracker.get_up());
}

/** Where "up" comes from, in words for a readout. */
export function upLabel(tracker) {
  switch (tracker.up_source()) {
    case 'sensor': return 'Motion sensor';
    case 'told': return 'As set';
    default: return 'The screen (hold the phone upright when you start)';
  }
}

/**
 * What the line of sight through a point of the stage lands on, in the
 * scene's axes: `{ kind, surface, position, normal, distance, upright,
 * points }` or null. `x` and `y` are in pixels of the frames the tracker is
 * given (`grabber.width / 2, grabber.height / 2` is the middle of the
 * picture, where the demos draw their ring). `kind` is 'surface' (a floor,
 * table top or wall the engine has found), 'points' (mapped points that lie
 * level together but are not a surface yet) or 'beyond' (a floor or wall
 * continued past what is mapped of it).
 */
export function landingAt(tracker, x, y) {
  const landing = tracker.hit_test(x, y);
  if (!landing) return null;
  return { ...landing, position: toScene(landing.position), normal: toScene(landing.normal) };
}

/**
 * How something hangs on a wall: `{ across, plumb, out }`, unit vectors at
 * right angles to one another. `out` is the way the wall faces (`normal`),
 * `plumb` is `up` taken along the wall, and `across` runs level along it,
 * to the right for someone facing the wall. They are the X, Y and Z of
 * whatever is hung. For a surface that faces straight up or down there is
 * no "up" along it; the far side of the scene stands in. Null for a normal
 * that is none.
 */
export function wallAxes(normal, up) {
  const unit = (v) => {
    const length = Math.hypot(v[0], v[1], v[2]);
    return length > 1e-9 ? [v[0] / length, v[1] / length, v[2] / length] : null;
  };
  const out = unit(normal);
  if (!out) return null;
  const along = (v) => {
    const off = v[0] * out[0] + v[1] * out[1] + v[2] * out[2];
    const flat = [v[0] - off * out[0], v[1] - off * out[1], v[2] - off * out[2]];
    return Math.hypot(...flat) > 1e-3 ? unit(flat) : null;
  };
  const plumb = along(up) || along([0, 0, -1]) || along([1, 0, 0]);
  const across = [
    plumb[1] * out[2] - plumb[2] * out[1],
    plumb[2] * out[0] - plumb[0] * out[2],
    plumb[0] * out[1] - plumb[1] * out[0],
  ];
  return { across, plumb, out };
}

/**
 * Draws the surfaces the engine has found: each as its outline with a faint
 * fill, floors and table tops in one colour, walls in another. Add `group`
 * to the scene and call `update(tracker)` every few frames.
 */
export class SurfaceOutlines {
  constructor(THREE, { level = 0x7ee0a8, floor = 0x4dd68c, upright = 0xffb84d, fill = 0.14 } = {}) {
    this.THREE = THREE;
    this.group = new THREE.Group();
    this.colours = { level, floor, upright };
    this.fill = fill;
    /** What is drawn, by surface id: `{ line, face, changed, kind }`. */
    this.shapes = new Map();
    /** How many surfaces were drawn at the last update: `{ level, upright }`. */
    this.count = { level: 0, upright: 0 };
    /**
     * The surface the engine takes for the floor, if it has found one:
     * `{ id, centre, normal }` in the scene's axes (the normal points up).
     */
    this.floor = null;
  }

  update(tracker) {
    const { THREE } = this;
    const surfaces = tracker.surfaces();
    const seen = new Set();
    this.count = { level: 0, upright: 0 };
    this.floor = null;
    for (const surface of surfaces) {
      seen.add(surface.id);
      this.count[surface.upright ? 'upright' : 'level'] += 1;
      if (surface.floor) this.floor = { id: surface.id, centre: toScene(surface.centre), normal: toScene(surface.normal) };
      const kind = surface.upright ? 'upright' : surface.floor ? 'floor' : 'level';
      let shape = this.shapes.get(surface.id);
      if (shape && shape.changed === surface.changed && shape.kind === kind) continue;
      if (!shape) {
        const line = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: this.colours[kind] }));
        const face = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({
          color: this.colours[kind], transparent: true, opacity: this.fill, side: THREE.DoubleSide, depthWrite: false,
        }));
        // Their bounds change as the surface grows.
        line.frustumCulled = false;
        face.frustumCulled = false;
        shape = { line, face, changed: -1, kind };
        this.shapes.set(surface.id, shape);
        this.group.add(face, line);
      }
      const corners = new Float32Array(surface.outline.length);
      for (let i = 0; i < surface.outline.length; i += 3) {
        corners[i] = surface.outline[i];
        corners[i + 1] = -surface.outline[i + 1];
        corners[i + 2] = -surface.outline[i + 2];
      }
      // The outline runs round the surface without turning back on itself
      // (it is the hull of the surface's points), so a fan of triangles
      // from its first corner fills it.
      const position = new THREE.BufferAttribute(corners, 3);
      const fan = [];
      for (let corner = 1; corner + 1 < corners.length / 3; corner += 1) fan.push(0, corner, corner + 1);
      shape.line.geometry.setAttribute('position', position);
      shape.face.geometry.setAttribute('position', position);
      shape.face.geometry.setIndex(fan);
      shape.line.material.color.setHex(this.colours[kind]);
      shape.face.material.color.setHex(this.colours[kind]);
      shape.changed = surface.changed;
      shape.kind = kind;
    }
    for (const [id, shape] of this.shapes) {
      if (!seen.has(id)) this.remove(id, shape);
    }
  }

  /** Forget what was drawn: the tracker has started a new world. */
  clear() {
    for (const [id, shape] of this.shapes) this.remove(id, shape);
    this.count = { level: 0, upright: 0 };
    this.floor = null;
  }

  remove(id, shape) {
    for (const part of [shape.line, shape.face]) {
      this.group.remove(part);
      part.geometry.dispose();
      part.material.dispose();
    }
    this.shapes.delete(id);
  }
}

/**
 * Keeps Three.js objects on the engine's anchors.
 *
 * The tracker revises its own past. When it finds its way back to a part of
 * its map that it had drifted away from, what it mapped in between is moved
 * by the drift that is taken out; an object that was placed in between has
 * to move with it, or it ends up beside the wall it was hung on. The engine
 * does that for anything placed on an anchor (`place_anchor`), and says
 * where each anchor is now (`anchor_pose`).
 *
 * `use(tracker)` with every new tracker, `hold(object)` once an object has
 * been put where it belongs, and `update()` once a frame, after the tracker
 * has had the frame. An object's own `position` and `quaternion` are taken
 * for its place in the scene: it has to sit in the scene itself, or in a
 * group that is nowhere but at the scene's origin, unturned.
 */
export class Anchors {
  constructor() {
    this.tracker = null;
    /** object -> `{ id, turned }`: its anchor, and how it was turned when it was put there. */
    this.held = new Map();
  }

  /** Work with this tracker from here on. A new tracker is a new world: nothing held is in it. */
  use(tracker) {
    this.tracker = tracker;
    this.held.clear();
  }

  /** Keep `object` where it is now (scene axes). Returns whether the engine took it. */
  hold(object) {
    if (!this.tracker) return false;
    this.release(object);
    const p = object.position;
    // The engine's axes have Y down and Z forward.
    const id = this.tracker.place_anchor(p.x, -p.y, -p.z);
    if (id === undefined || id === null) return false;
    this.held.set(object, { id, turned: object.quaternion.clone() });
    return true;
  }

  /** Stop keeping `object` in place. */
  release(object) {
    const entry = this.held.get(object);
    if (!entry) return;
    this.tracker.remove_anchor(entry.id);
    this.held.delete(object);
  }

  /** Stop keeping anything in place. */
  releaseAll() {
    for (const entry of this.held.values()) this.tracker.remove_anchor(entry.id);
    this.held.clear();
  }

  /** Whether `object` is being kept in place. */
  holds(object) {
    return this.held.has(object);
  }

  /**
   * Whether the tracker knows where `object` is against what it sees now.
   * It does not while it stands on a part of its map that it has not yet
   * tied to the part the object was placed on (after a swing of the arm
   * that smeared the picture, say): the object is then drawn at its best
   * guess, and put right when its own surroundings are seen again.
   */
  located(object) {
    const entry = this.held.get(object);
    const pose = entry ? this.tracker.anchor_pose(entry.id) : null;
    return Boolean(pose && pose.located);
  }

  /** Put every held object where its anchor is now. */
  update() {
    for (const [object, entry] of this.held) {
      const pose = this.tracker.anchor_pose(entry.id);
      if (!pose) continue;
      object.position.set(pose.position[0], -pose.position[1], -pose.position[2]);
      // How the world has been turned under the anchor since (none, as a
      // rule), and then the object's own turn.
      const q = pose.rotation;
      object.quaternion.set(q[0], -q[1], -q[2], q[3]).multiply(entry.turned);
    }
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
