/**
 * Small things many of the demos need, kept in one place: painted pictures
 * that outlive the graphics they were drawn on, a store that may be refused,
 * and the sounds' rest. No imports: a page hands its Three.js in.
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
