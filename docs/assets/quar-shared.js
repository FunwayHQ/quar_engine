/**
 * Small things many of the demos need, kept in one place: painted pictures
 * that outlive the graphics they were drawn on, a store that may be refused,
 * the sounds' rest, seeded numbers. No imports: a page hands its Three.js in.
 * (`quar-demo.js` passes them on.)
 */

// ------------------------------------------------------------------ pictures

/**
 * A painted canvas as a texture that keeps its picture. The browser may take
 * a page's graphics away and give them back empty (a phone does, from a page
 * in the background; headless Chromium, half a second into a page), and a
 * canvas then comes back blank: dominoes, asphalt and felt were once drawn
 * black for it. Three.js sends every texture again by itself once the
 * graphics are back, so all it takes is a picture that is still there: the
 * canvas's pixels, read as it is painted. The canvas is not kept.
 *
 * A picture painted again as the page goes on (a sign, a label) is sent with
 * `repainted`.
 */
export function pictureTexture(THREE, canvas) {
  return new THREE.CanvasTexture(pixelsOf(canvas));
}

/** A texture made by `pictureTexture` given its picture as it is painted now, on a canvas of the same size. */
export function repainted(texture, canvas) {
  texture.image = pixelsOf(canvas);
  texture.needsUpdate = true;
}

const pixelsOf = (canvas) => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);

// ------------------------------------------------------------------ the store

/**
 * What a page keeps on the device (`localStorage`), or null where the browser
 * keeps nothing: with cookies and site data blocked, only reading
 * `window.localStorage` throws, and a page that read it bare as it loaded
 * stopped there, its Start button dead.
 */
export function deviceStore() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** What is kept on the device under `key`, or null. */
export function readKept(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Keep `value` on the device under `key`, or with null forget it. Whether it was. */
export function keepOnDevice(key, value) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

// ------------------------------------------------------------------ how finely

/**
 * How finely a page draws: 'full', or 'lite' on a device it has found slow
 * (or that the person set so): as the address says (`?detail=full|lite`),
 * else as kept on the device under `key`, else in full.
 */
export function chosenDetail(key) {
  const asked = askedDetail();
  if (asked) return asked;
  return readKept(key) === 'lite' ? 'lite' : 'full';
}

/**
 * Whether the page may judge by its frames that this device is slow, and draw
 * lighter from then on: not where the address says how to draw, nor where the
 * person has asked for full detail themselves. (Only they do: a page keeps
 * nothing but 'lite' by itself.)
 */
export function mayJudge(key) {
  return !askedDetail() && readKept(key) !== 'full';
}

/**
 * How fast this device draws, judged once from the first seconds of a thing
 * being there: from `from` to `to` seconds after it was made, by the middle
 * one of the gaps between frames. (The first moments, when pictures and
 * programs may still be on their way, do not count.)
 *
 * `slow(now)`, asked in every frame, is true once, if the middle gap is
 * longer than `gap` milliseconds; with fewer than `fewest` frames to judge
 * by, nothing is said.
 */
export class SlowFrames {
  constructor({ from = 0.6, to = 3.6, gap = 45, fewest = 1 } = {}) {
    Object.assign(this, { from, to, gap, fewest });
    this.start = performance.now();
    this.last = null;
    this.gaps = [];
  }

  slow(now) {
    if (!this.gaps) return false;
    const age = (now - this.start) / 1000;
    if (this.last !== null && age > this.from) this.gaps.push(now - this.last);
    this.last = now;
    if (age < this.to) return false;
    const gaps = this.gaps.sort((a, b) => a - b);
    this.gaps = null;
    return gaps.length >= this.fewest && gaps[Math.floor(gaps.length / 2)] > this.gap;
  }
}

function askedDetail() {
  const asked = new URLSearchParams(location.search).get('detail');
  return asked === 'lite' || asked === 'full' ? asked : null;
}

/**
 * Draw at `full` device pixels to each of the page's, or lighter, at one: what
 * makes a view that costs by the pixel lighter. The view of a browser's own AR
 * or VR has its size from its start: there it holds from the next one on, at
 * six tenths of the pixels each way.
 */
export function drawPixels(renderer, lighter, full) {
  const set = () => {
    renderer.setPixelRatio(lighter ? 1 : full);
    renderer.xr.setFramebufferScaleFactor(lighter ? 0.6 : 1);
  };
  if (!renderer.xr.isPresenting) set();
  else {
    const ended = () => {
      renderer.xr.removeEventListener('sessionend', ended);
      set();
    };
    renderer.xr.addEventListener('sessionend', ended);
  }
}

// ------------------------------------------------------------------ sounds

/**
 * Sounds that rest when nobody is there to hear them: while the page is
 * hidden (another tab, another app, the phone locked), and once the session
 * has ended. A demo's beds (an engine, the wind, a hum) loop, and are steered
 * from its frames, which stop just then: left alone they went on as they last
 * were. Back in view, they go on; and where the phone took the sound away
 * meanwhile (a call: Safari's 'interrupted'), it is asked for again.
 *
 * `sounds` is anything with a `context` (an AudioContext, null until the
 * first tap has made one).
 */
export function restSounds(sounds, session) {
  let asked = -Infinity; // when the sound was last asked for again
  const settle = () => {
    const { context } = sounds;
    if (!context || context.state === 'closed') return;
    const heard = !document.hidden && session.running;
    if (!heard && context.state === 'running') context.suspend().catch(() => {});
    if (heard && context.state !== 'running' && performance.now() - asked > 1000) {
      asked = performance.now();
      context.resume().catch(() => {});
    }
  };
  document.addEventListener('visibilitychange', () => {
    asked = -Infinity;
    settle();
  });
  session.onEnd(settle);
  // Once a session has begun again, or the phone gives the sound back.
  session.onFrame(settle);
}

// --------------------------------------------------- numbers and materials

/** Random numbers from 0 up to 1, the same each time from the same seed (mulberry32). */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * What makes a material light added to the picture: its colours are added,
 * and the canvas's alpha, which says where the camera shows, stays as it is.
 */
export function asLight(THREE, material = {}) {
  return Object.assign(material, {
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
}

/** A box with rounded edges and corners of radius `r`, in `segments` steps to an edge's half. */
export function roundedBox(THREE, w, h, d, r, segments = 2) {
  const n = segments * 2 + 1;
  const geometry = new THREE.BoxGeometry(1, 1, 1, n, n, n);
  const radius = Math.min(r, w / 2, h / 2, d / 2);
  const half = 0.5 / n;
  const inner = [w / 2 - radius, h / 2 - radius, d / 2 - radius];
  const p = geometry.attributes.position;
  const normal = geometry.attributes.normal;
  const v = new THREE.Vector3();
  const out = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 1) {
    v.fromBufferAttribute(p, i);
    const sign = [Math.sign(v.x), Math.sign(v.y), Math.sign(v.z)];
    out.set(v.x - sign[0] * half, v.y - sign[1] * half, v.z - sign[2] * half).normalize();
    p.setXYZ(i, inner[0] * sign[0] + out.x * radius, inner[1] * sign[1] + out.y * radius, inner[2] * sign[2] + out.z * radius);
    normal.setXYZ(i, out.x, out.y, out.z);
  }
  return geometry;
}
