/**
 * Gaussian splats (splat-demo.html): a potted plant trained on this site's
 * own machine, or a splat the visitor chooses (PLY or SPZ), read on this
 * device and sent nowhere, drawn by World Labs' Spark.
 *
 * - `readSplat` reads the visitor's file.
 * - `SplatPiece` stands a splat on its base in a holder (what is placed,
 *   held, turned and sized): turned upright as its file needs, its units
 *   said, its base found from the middles of its splats with the strays
 *   left out, and a soft shadow painted under it (a splat brings its light
 *   with it, baked in, and casts no shadow of its own).
 *
 * - `SplatBudget` fits how many splats a splat drawn lighter keeps to the
 *   device: fewer while frames come slower than it aims for, more while
 *   they come faster.
 *
 * Handed the page's Three.js and Spark's SplatMesh; imports neither.
 */

import { pictureTexture } from './quar-shared.js?v=66e4bd7ac0';

/**
 * The plant: "Potted Plant 02" by Rico Cilliers, from Poly Haven (CC0),
 * rendered from 240 places round it and trained into a splat on this site's
 * own machine (tests/site/splat/, and the note beside the file).
 */
export const PLANT = {
  address: 'assets/models/potted_plant_02-1.spz',
  name: 'Potted plant',
};

/**
 * Which way is up in a splat's file. Every trainer and app writes its own:
 * Y up as Three.js has it, Y down as the cameras of most trainers have it,
 * or Z up. `turn` takes the file's axes to the holder's, Y up (a quaternion,
 * x, y, z, w).
 */
export const UPRIGHT = [
  { id: 'y-up', words: 'Y up', turn: [0, 0, 0, 1] },
  { id: 'y-down', words: 'Y down', turn: [1, 0, 0, 0] },
  { id: 'z-up', words: 'Z up', turn: [-Math.SQRT1_2, 0, 0, Math.SQRT1_2] },
];

/**
 * What a splat's numbers are in. A capture made by a phone's app is often in
 * metres; one trained from photographs alone has no units at all, and is
 * then shown as large as `UNSIZED` across its longest side, to be sized by
 * hand.
 */
export const UNITS = [
  { id: 'metres', words: 'Metres' },
  { id: 'none', words: 'No units' },
];
export const UNSIZED = 1;

/**
 * Which splats say where a splat stands and how large it is: those at least
 * this opaque (a trained splat's faint strays are left out), and of those
 * the middle 98% across and 99% up; then every one of them within `NEAR`
 * of that box (as a share of its longest side), so that the tips of its
 * leaves count and strays further off do not.
 */
const OPAQUE_ENOUGH = 0.2;
const ACROSS = [0.01, 0.99];
const UP = [0.005, 0.995];
const NEAR = 0.15;

/** How dark the shadow painted under it is at its middle (0 to 1). */
const SHADOW_DARKNESS = 0.5;

/**
 * Read a splat the visitor chose: a .ply or .spz file, read on this device;
 * nothing is sent anywhere. Resolves to `{ bytes, name, fileName }`, or
 * rejects with an error whose message is for people.
 */
export async function readSplat(files) {
  const file = [...files].find((each) => /\.(ply|spz)$/i.test(each.name));
  if (!file) throw new Error('it is not a .ply or .spz file');
  const bytes = new Uint8Array(await file.arrayBuffer());
  return { bytes, name: nameOf(file.name), fileName: file.name };
}

/** A file's name without its extension. */
function nameOf(file) {
  return file.replace(/\.(ply|spz)$/i, '') || 'Splat';
}

/** A length in metres, in words: millimetres under a centimetre, centimetres under a metre, metres above. */
export function lengthWords(metres) {
  if (metres < 0.01) return `${(metres * 1000).toFixed(1)} mm`;
  if (metres < 1) return `${Math.round(metres * 100)} cm`;
  if (metres < 10) return `${metres.toFixed(2)} m`;
  return `${Math.round(metres)} m`;
}

/** A size in metres, width by height by depth, in words. */
export function sizeWords(size) {
  return `${lengthWords(size.x)} wide, ${lengthWords(size.y)} high, ${lengthWords(size.z)} deep`;
}

/**
 * How a splat's budget is fitted to the device (2026-12-20). On the iPhone
 * 13 Pro the statue (788,946 splats) was drawn 20 or 21 times a second to
 * 500,000 splats and 37 to 41 to 250,000: a frame's time there goes on the
 * splats drawn, about 0.093 ms for each thousand, so fewer is faster in
 * proportion. Another phone draws them faster or slower.
 *
 * - `AIM`: the frames a second it aims for (the user's choice).
 * - Frames are counted over a second at a time (`WINDOW_MS`), from
 *   `SETTLE_MS` after the budget last changed, the slowest `TRIM` of them
 *   left out (a hiccup, one frame held up, is not slow drawing); a gap
 *   between frames longer than `PAUSE_MS` is a pause (the page held up,
 *   hidden, a file read), and begins the count again. Under four frames a
 *   second nothing is fitted.
 * - Slower than `SLOW` of the aim in `SLOW_COUNTS` counts running (one
 *   alone can be a hiccup: on this Mac a single slow second took the statue
 *   from 212,000 splats to 180,000 for 3% more frames): fewer, in proportion
 *   to how much slower, by `LOWER_MOST` to `LOWER_LEAST` at a time, from the
 *   splats drawn where that is fewer than the budget.
 * - Faster than `FAST` of the aim, for `RAISE_AFTER_MS` since the last
 *   change, with the splat in view all the while and drawn up to its budget
 *   (`BINDING`):
 *   more, by `RAISE` at a time. Between the two nothing changes: by the
 *   iPhone's figures that span is 1.17 times, wider than a step up, so the
 *   budget settles rather than going up and down.
 * - Fewer splats that did not make the frames come `GAINED` faster: what
 *   sets the pace is something else (a phone saving its battery draws 30
 *   frames a second at most; a browser's AR may draw at 30). The budget goes
 *   back, and the aim is held under that pace until frames come `UNCAPPED`
 *   faster than it, or for `CAP_FORGOTTEN_MS`.
 * - Between `LEAST` and `MOST` splats. `MOST` is Spark's own on an iPhone.
 */
export const BUDGET = {
  AIM: 36,
  START: 250_000,
  LEAST: 100_000,
  MOST: 1_500_000,
  WINDOW_MS: 1000,
  SETTLE_MS: 600,
  PAUSE_MS: 250,
  TRIM: 0.05,
  SLOW: 0.97,
  SLOW_COUNTS: 2,
  FAST: 1.12,
  LOWER_LEAST: 0.85,
  LOWER_MOST: 0.6,
  RAISE: 1.08,
  RAISE_AFTER_MS: 2000,
  BINDING: 0.85,
  GAINED: 1.05,
  CAP_SHARE: 0.95,
  UNCAPPED: 1.1,
  CAP_FORGOTTEN_MS: 120_000,
};

/**
 * How many splats a splat drawn lighter keeps (Spark's `lodSplatCount`),
 * fitted to the device as it draws (`BUDGET` says how). `frame(time, {
 * drawn, steady, inView })` with every frame drawn while the splat is shown
 * lighter: `drawn` the splats drawn (Spark's `numSplats`, or every splat
 * while it is not drawn lighter), `steady` false while nothing should be
 * judged (its lighter version being made, the splat not shown), `inView`
 * whether it is in view. It returns true where `value` changed. `fix(value)`
 * holds it at a number (an address's `?budget=`, the tests); `fit()` fits
 * again.
 */
export class SplatBudget {
  constructor({ start = BUDGET.START, aim = BUDGET.AIM, least = BUDGET.LEAST, most = BUDGET.MOST } = {}) {
    this.aim = aim;
    this.least = least;
    this.most = most;
    this.value = Math.round(Math.min(most, Math.max(least, start)));
    this.fitting = true;
    this.fps = null;          // frames a second over the last count
    this.capped = null;       // the pace something else sets, while it does: { fps, at }
    this.changes = 0;
    this.last = null;         // the time of the frame before
    this.from = 0;            // counting begins then
    this.began = null;        // when the count began
    this.gaps = [];           // the gaps between the frames of the count
    this.away = false;        // the splat out of view at some time in the count
    this.slow = [];           // the counts running that were slow
    this.changedAt = -Infinity;
    this.lowered = null;      // the budget and pace before the last lowering, until judged
  }

  /** Held at `value` splats, not fitted. */
  fix(value) {
    this.fitting = false;
    this.value = Math.round(value);
    this.lowered = null;
    this.began = null;
  }

  /** Fitted again, from where it is. */
  fit() {
    this.fitting = true;
  }

  /** The aim, held under a pace something else sets. */
  aimNow() {
    return this.capped === null ? this.aim : Math.min(this.aim, this.capped.fps * BUDGET.CAP_SHARE);
  }

  /** Counting begins again, once `SETTLE_MS` has gone by. */
  settle(time) {
    this.began = null;
    this.gaps = [];
    this.away = false;
    this.slow = [];
    this.from = time + BUDGET.SETTLE_MS;
  }

  frame(time, { drawn, steady = true, inView = true }) {
    if (!this.fitting) return false;
    const gap = this.last === null ? 0 : time - this.last;
    this.last = time;
    if (!steady || gap > BUDGET.PAUSE_MS) {
      this.settle(time);
      return false;
    }
    if (time < this.from) return false;
    if (this.began === null) {
      this.began = time;
      this.gaps = [];
      this.away = !inView;
      return false;
    }
    this.gaps.push(gap);
    if (!inView) this.away = true;
    if (time - this.began < BUDGET.WINDOW_MS) return false;
    const gaps = this.gaps.sort((a, b) => a - b).slice(0, this.gaps.length - Math.ceil(this.gaps.length * BUDGET.TRIM));
    const fps = gaps.length > 0 ? (gaps.length * 1000) / gaps.reduce((sum, each) => sum + each, 0) : 0;
    const seen = !this.away;
    this.began = time;
    this.gaps = [];
    this.away = !inView;
    return this.judge(time, fps, drawn, seen);
  }

  judge(time, fps, drawn, inView) {
    this.fps = fps;
    if (this.capped && (fps > this.capped.fps * BUDGET.UNCAPPED || time - this.capped.at > BUDGET.CAP_FORGOTTEN_MS)) this.capped = null;
    const aim = this.aimNow();
    if (fps < aim * BUDGET.SLOW) {
      this.slow.push(fps);
      if (this.slow.length < BUDGET.SLOW_COUNTS) return false;
      const slow = this.slow.reduce((sum, each) => sum + each, 0) / this.slow.length;
      this.slow = [];
      const lowered = this.lowered;
      this.lowered = null;
      // Fewer did not make it faster: the pace is set elsewhere.
      if (lowered && slow < lowered.fps * BUDGET.GAINED) {
        this.capped = { fps: Math.max(slow, lowered.fps), at: time };
        return this.set(lowered.value, time);
      }
      const from = Math.min(this.value, drawn);
      if (from <= this.least) return false;
      const step = Math.min(BUDGET.LOWER_LEAST, Math.max(BUDGET.LOWER_MOST, slow / aim));
      this.lowered = { value: this.value, fps: slow };
      return this.set(from * step, time);
    }
    this.slow = [];
    this.lowered = null;
    if (fps >= aim * BUDGET.FAST && inView && drawn >= this.value * BUDGET.BINDING && time - this.changedAt >= BUDGET.RAISE_AFTER_MS) {
      return this.set(this.value * BUDGET.RAISE, time);
    }
    return false;
  }

  set(value, time) {
    const next = Math.round(Math.min(this.most, Math.max(this.least, value)) / 1000) * 1000;
    if (next === this.value) {
      this.lowered = null;
      return false;
    }
    this.value = next;
    this.changes += 1;
    this.changedAt = time;
    this.settle(time);
    return true;
  }
}

/** The value at share `p` (0 to 1) of numbers sorted from the least. */
function at(sorted, p) {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))))];
}

export class SplatPiece {
  constructor(THREE, SplatMesh) {
    this.THREE = THREE;
    this.SplatMesh = SplatMesh;
    /** What is placed, held, turned and sized: its origin the middle of the splat's base. */
    this.root = new THREE.Group();
    this.root.name = 'splat-piece';
    /** The splat turned upright, in metres, its base at the holder's origin. */
    this.inner = new THREE.Group();
    this.root.add(this.inner);
    this.mesh = null;
    this.name = '';
    /** How many splats it has, and its spherical harmonics' degree. */
    this.count = 0;
    /** The middles of the splats opaque enough to say where it stands, in the file's own axes and units. */
    this.middles = null;
    this.upright = UPRIGHT[0].id;
    this.units = UNITS[0].id;
    /** Metres per unit of the file (1 in metres; for no units, whatever makes its longest side `UNSIZED`). */
    this.factor = 1;
    /** Its size at its real size, in metres: width, height, depth. */
    this.size = new THREE.Vector3();
    /** Its box in the holder's own axes before the holder's scale: what fingers must meet to take it. */
    this.box = null;
    this.shadow = this.makeShadow();
    this.root.add(this.shadow);
    /** Splats kept to be shown again (the plant): not let go of when another is shown. */
    this.kept = new Set();
  }

  /**
   * Load a splat from an address, or from the bytes of a file (`fileName`
   * says what kind it is), and show it, standing on its base, upright as
   * `upright` says, in `units`. The one shown before is let go (and its
   * memory freed, unless it was kept). `progress(share)` is told how far
   * loading has come where the length is known. `wanted()` says whether it is
   * still to be shown once it has come: if not, it is loaded and left at that
   * (or freed, unless `keep`). Resolves to the SplatMesh.
   */
  async load({ address = null, bytes = null, fileName = '', name = 'Splat', upright = 'y-up', units = 'metres', keep = false, progress = () => {}, wanted = () => true } = {}) {
    const options = address
      ? { url: address, onProgress: (event) => event.lengthComputable && event.total > 0 && progress(Math.min(event.loaded / event.total, 0.99)) }
      : { fileBytes: bytes, fileName };
    const mesh = new this.SplatMesh(options);
    try {
      await mesh.initialized;
    } catch (err) {
      mesh.dispose();
      throw new Error(readableError(err));
    }
    if (!(mesh.numSplats > 0)) {
      mesh.dispose();
      throw new Error('it has no splats');
    }
    if (wanted()) this.show(mesh, name, { upright, units, keep });
    else if (!keep) mesh.dispose();
    return mesh;
  }

  /** Show `mesh`, a splat already loaded. */
  show(mesh, name, { upright = 'y-up', units = 'metres', keep = false } = {}) {
    this.hideSplat();
    if (!mesh.userData.quarMiddles) mesh.userData.quarMiddles = middlesOf(mesh);
    this.mesh = mesh;
    this.name = name;
    // Its own splats: once Spark draws it lighter, `numSplats` is how many it draws.
    this.count = mesh.packedSplats?.numSplats ?? mesh.numSplats;
    this.middles = mesh.userData.quarMiddles;
    if (keep) this.kept.add(mesh);
    this.inner.add(mesh);
    this.upright = upright;
    this.units = units;
    this.measure();
  }

  /** Let go of the splat shown. */
  hideSplat() {
    const mesh = this.mesh;
    if (!mesh) return;
    this.inner.remove(mesh);
    if (!this.kept.has(mesh)) mesh.dispose();
    this.mesh = null;
    this.middles = null;
    this.count = 0;
    this.box = null;
  }

  /** Which way is up in its file (`UPRIGHT`' id). */
  setUpright(id) {
    this.upright = UPRIGHT.some((each) => each.id === id) ? id : UPRIGHT[0].id;
    this.measure();
  }

  /** What its numbers are in (`UNITS`' id). */
  setUnits(id) {
    this.units = UNITS.some((each) => each.id === id) ? id : UNITS[0].id;
    this.measure();
  }

  /**
   * Turn the splat upright, find its base and its size from the middles of
   * its splats (the strays left out), and stand it on its base at the
   * holder's origin, in metres.
   */
  measure() {
    const THREE = this.THREE;
    const mesh = this.mesh;
    if (!mesh || !this.middles) return;
    const turn = new THREE.Quaternion().fromArray(UPRIGHT.find((each) => each.id === this.upright).turn);
    // The middles turned upright, still in the file's units.
    const { x, y, z } = this.middles;
    const n = x.length;
    const xs = new Float32Array(n);
    const ys = new Float32Array(n);
    const zs = new Float32Array(n);
    const v = new THREE.Vector3();
    for (let i = 0; i < n; i += 1) {
      v.set(x[i], y[i], z[i]).applyQuaternion(turn);
      xs[i] = v.x;
      ys[i] = v.y;
      zs[i] = v.z;
    }
    const sorted = [xs.slice().sort(), ys.slice().sort(), zs.slice().sort()];
    const middle = new THREE.Box3(
      new THREE.Vector3(at(sorted[0], ACROSS[0]), at(sorted[1], UP[0]), at(sorted[2], ACROSS[0])),
      new THREE.Vector3(at(sorted[0], ACROSS[1]), at(sorted[1], UP[1]), at(sorted[2], ACROSS[1])),
    );
    const reach = middle.getSize(new THREE.Vector3());
    const near = middle.clone().expandByScalar(NEAR * Math.max(reach.x, reach.y, reach.z));
    // Every middle within reach of the middle box: its whole extent.
    const low = new THREE.Vector3(Infinity, Infinity, Infinity);
    const high = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
    for (let i = 0; i < n; i += 1) {
      v.set(xs[i], ys[i], zs[i]);
      if (!near.containsPoint(v)) continue;
      low.min(v);
      high.max(v);
    }
    const own = high.clone().sub(low);
    const longest = Math.max(own.x, own.y, own.z, 1e-9);
    this.factor = this.units === 'none' ? UNSIZED / longest : 1;
    this.size.copy(own).multiplyScalar(this.factor);
    // Its base, the middle of the bottom of that box, at the holder's origin.
    const base = new THREE.Vector3((low.x + high.x) / 2, low.y, (low.z + high.z) / 2);
    mesh.quaternion.copy(turn);
    this.inner.scale.setScalar(this.factor);
    this.inner.position.copy(base).multiplyScalar(-this.factor);
    mesh.position.set(0, 0, 0);
    mesh.updateMatrixWorld(true);
    this.box = {
      min: [(low.x - base.x) * this.factor, 0, (low.z - base.z) * this.factor],
      max: [(high.x - base.x) * this.factor, (high.y - low.y) * this.factor, (high.z - base.z) * this.factor],
    };
    // The shadow as large as its footprint, and a little more.
    this.shadow.scale.set(Math.max(this.size.x, 1e-3) * 1.3, 1, Math.max(this.size.z, 1e-3) * 1.3);
    this.shadow.position.set((this.box.min[0] + this.box.max[0]) / 2, 0, (this.box.min[2] + this.box.max[2]) / 2);
  }

  /**
   * A soft shadow under it, painted: a splat casts none of its own, and the
   * light it was captured in is in its colours. A disc of darkness that
   * fades to nothing at its edge, drawn before the splat and on top of the
   * floor, writing no depth.
   */
  makeShadow() {
    const THREE = this.THREE;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const g = canvas.getContext('2d');
    const fade = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    fade.addColorStop(0, `rgba(0, 0, 0, ${SHADOW_DARKNESS})`);
    fade.addColorStop(0.45, `rgba(0, 0, 0, ${SHADOW_DARKNESS * 0.75})`);
    fade.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = fade;
    g.fillRect(0, 0, 128, 128);
    const texture = pictureTexture(THREE, canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: texture, color: 0x000000, transparent: true, depthWrite: false, toneMapped: false }),
    );
    shadow.name = 'splat-shadow';
    // A hair above the floor it lies on, and drawn before the splat.
    shadow.position.y = 1e-3;
    shadow.renderOrder = -1;
    return shadow;
  }
}

/**
 * The middles of a splat's splats that are opaque enough to say where it
 * stands (all of them where too few are), as three arrays of numbers.
 */
function middlesOf(mesh) {
  const x = [];
  const y = [];
  const z = [];
  const all = { x: [], y: [], z: [] };
  mesh.forEachSplat((index, centre, scales, quaternion, opacity) => {
    if (opacity >= OPAQUE_ENOUGH) {
      x.push(centre.x);
      y.push(centre.y);
      z.push(centre.z);
    } else if (all.x.length < 100000) {
      all.x.push(centre.x);
      all.y.push(centre.y);
      all.z.push(centre.z);
    }
  });
  if (x.length >= 100) return { x: Float32Array.from(x), y: Float32Array.from(y), z: Float32Array.from(z) };
  return {
    x: Float32Array.from([...x, ...all.x]),
    y: Float32Array.from([...y, ...all.y]),
    z: Float32Array.from([...z, ...all.z]),
  };
}

/** What went wrong in reading a splat, in words. */
function readableError(err) {
  const message = (err && err.message) || String(err);
  if (/file type|Unknown|unsupported|magic|header/i.test(message)) return 'it is not a splat this page can read';
  return message;
}
