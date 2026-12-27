/**
 * Roundkeep: is the picture still enough to be taken, and is the thing still
 * where the tracker says?
 *
 * - `Still` says how far the picture slides while it is taken. In a dim room
 *   the camera is open for nearly all of a frame, so what the picture slides
 *   from one frame to the next is how far everything in it is smeared. Of
 *   the first 84 pictures taken on an iPhone the close ones were smeared by 8
 *   to 10 pixels, and no training brings back what was lost there.
 * - `Follow` keeps an eye on the thing itself, from frame to frame. Where a
 *   tracker has little to hold on to it may take one place for another: on
 *   an iPhone it jumped by 20 centimetres behind the plain back of a figure
 *   on a cloth of equal squares, while the figure went on through the picture
 *   as before.
 *
 * Neither needs Three.js, the engine or the page.
 */

/** The side of the piece of picture that is held against another, in pixels. */
const SIDE = 112;
/** How far a piece is looked for, to each side. */
const REACH = 14;
const ALL = SIDE * SIDE;

/** Red, green and blue weighed as one grey. */
const greyOf = (data, i) => 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2];

/**
 * Where the piece `a` lies in `b`: `[x, y, unlikeness]` in pixels, to a
 * fraction of one; null where it went further than it is looked for.
 */
export function slide(a, b) {
  const unlike = (dx, dy, every) => {
    let sum = 0;
    let n = 0;
    for (let r = REACH; r < SIDE - REACH; r += every) {
      for (let c = REACH; c < SIDE - REACH; c += every) {
        sum += Math.abs(a[r * SIDE + c] - b[(r + dy) * SIDE + c + dx]);
        n += 1;
      }
    }
    return sum / n;
  };
  // Every other pixel first, then the ones round the best.
  let coarse = [0, 0, unlike(0, 0, 3)];
  for (let dy = -REACH; dy <= REACH; dy += 2) {
    for (let dx = -REACH; dx <= REACH; dx += 2) {
      const cost = unlike(dx, dy, 3);
      if (cost < coarse[2]) coarse = [dx, dy, cost];
    }
  }
  let [x, y, least] = [coarse[0], coarse[1], Infinity];
  for (let dy = Math.max(-REACH, coarse[1] - 1); dy <= Math.min(REACH, coarse[1] + 1); dy += 1) {
    for (let dx = Math.max(-REACH, coarse[0] - 1); dx <= Math.min(REACH, coarse[0] + 1); dx += 1) {
      const cost = unlike(dx, dy, 2);
      if (cost < least) [x, y, least] = [dx, dy, cost];
    }
  }
  if (Math.abs(x) === REACH || Math.abs(y) === REACH) return null;
  const [fx, fy] = betweenPixels(a, b, x, y);
  return [fx, fy, least];
}

/** The slide (x, y) to a fraction of a pixel, by the slopes of the picture, gone over three times. */
function betweenPixels(a, b, x, y) {
  let [fx, fy] = [x, y];
  for (let turn = 0; turn < 3; turn += 1) {
    const cx = Math.floor(fx);
    const cy = Math.floor(fy);
    const px = fx - cx;
    const py = fy - cy;
    let [xx, xy, yy, xt, yt] = [0, 0, 0, 0, 0];
    for (let r = REACH + 2; r < SIDE - REACH - 2; r += 1) {
      for (let c = REACH + 2; c < SIDE - REACH - 2; c += 1) {
        const i = r * SIDE + c;
        const k = (r + cy) * SIDE + c + cx;
        const there = (b[k] * (1 - px) + b[k + 1] * px) * (1 - py) + (b[k + SIDE] * (1 - px) + b[k + SIDE + 1] * px) * py;
        const off = there - a[i];
        // An edge that covers something else now says nothing about the slide.
        if (Math.abs(off) > 40) continue;
        const gx = 0.5 * (a[i + 1] - a[i - 1]);
        const gy = 0.5 * (a[i + SIDE] - a[i - SIDE]);
        xx += gx * gx;
        xy += gx * gy;
        yy += gy * gy;
        xt += gx * off;
        yt += gy * off;
      }
    }
    const det = xx * yy - xy * xy;
    if (!(det > 1e-3 * xx * yy)) return [fx, fy];
    fx -= (yy * xt - xy * yt) / det;
    fy -= (xx * yt - xy * xt) / det;
    if (!(Math.abs(fx - x) < 1 && Math.abs(fy - y) < 1)) return [x, y];
  }
  return [fx, fy];
}

/** The square piece round (u, v) of a picture that was read, in greys, and where it begins. */
function piece({ data, width, height }, u, v) {
  const x = Math.round(Math.min(width - SIDE, Math.max(0, u - SIDE / 2)));
  const y = Math.round(Math.min(height - SIDE, Math.max(0, v - SIDE / 2)));
  const grey = new Float32Array(ALL);
  for (let r = 0; r < SIDE; r += 1) {
    for (let c = 0; c < SIDE; c += 1) grey[r * SIDE + c] = greyOf(data, ((y + r) * width + x + c) * 4);
  }
  return { grey, x, y };
}

/** How much a piece has in it: how far its greys lie from their mean. */
function contrast(grey) {
  let sum = 0;
  for (const value of grey) sum += value;
  const mean = sum / grey.length;
  let away = 0;
  for (const value of grey) away += Math.abs(value - mean);
  return away / grey.length;
}

export class Still {
  constructor() {
    this.canvas = Object.assign(document.createElement('canvas'), { width: SIDE, height: SIDE });
    this.before = null;
  }

  forget() {
    this.before = null;
  }

  /**
   * How far the piece of the frame round (u, v), in the camera's own pixels,
   * slid since the frame before: `slid` in pixels of the full picture for a
   * thirtieth of a second, `Infinity` where it went further than it is looked
   * for, null where nothing can be told; and `edges`, how sharp it is.
   *
   * `image` is the picture itself, or a small copy of it that was read already
   * (`{ data, width, height }`), the tracker's: reading the full one in every
   * frame took an iPhone from 30 to 21 frames a second and warmed it until
   * the tracker lost its place.
   */
  look(image, width, height, u, v, time) {
    const read = Boolean(image.data);
    // How many of the camera's pixels there are to one of the piece.
    const step = read ? width / image.width : Math.max(1, Math.round(Math.max(width, height) / 960));
    const scale = read ? step : 1;
    const whole = read ? SIDE : SIDE * step;
    const { before } = this;
    const cornerOf = (at, size) => Math.round(Math.min(size / scale - whole, Math.max(0, at / scale - whole / 2)));
    let [x, y] = [cornerOf(u, width), cornerOf(v, height)];
    // Its corner stays while it is near by: nothing is then lost by rounding.
    if (before && Math.hypot(before.x - x, before.y - y) < (6 * step) / scale) [x, y] = [before.x, before.y];
    const grey = read ? this.fromCopy(image, x, y) : this.fromPicture(image, x, y, whole);
    let edges = 0;
    for (let r = 0; r < SIDE - 1; r += 1) {
      for (let c = 0; c < SIDE - 1; c += 1) {
        const i = r * SIDE + c;
        edges += (grey[i + 1] - grey[i]) ** 2 + (grey[i + SIDE] - grey[i]) ** 2;
      }
    }
    edges /= ALL;
    this.before = { grey, x, y, time };
    if (!before || time <= before.time || time - before.time >= 250) return { slid: null, edges };
    // The very same picture once more says nothing: the camera had no new one.
    if (x === before.x && y === before.y && grey.every((value, i) => value === before.grey[i])) {
      this.before = before;
      return { slid: null, edges };
    }
    const off = slide(before.grey, grey);
    if (!off) return { slid: Infinity, edges };
    const far = Math.hypot(off[0] * step + (x - before.x) * scale, off[1] * step + (y - before.y) * scale);
    return { slid: (far * 33.3) / (time - before.time), edges };
  }

  fromCopy({ data, width }, x, y) {
    const grey = new Float32Array(ALL);
    for (let r = 0; r < SIDE; r += 1) {
      for (let c = 0; c < SIDE; c += 1) grey[r * SIDE + c] = greyOf(data, ((y + r) * width + x + c) * 4);
    }
    return grey;
  }

  fromPicture(image, x, y, whole) {
    const context = this.canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(image, x, y, whole, whole, 0, 0, SIDE, SIDE);
    const { data } = context.getImageData(0, 0, SIDE, SIDE);
    const grey = new Float32Array(ALL);
    for (let i = 0; i < ALL; i += 1) grey[i] = greyOf(data, i * 4);
    return grey;
  }
}

/**
 * Only what came together within so many milliseconds counts as a jump.
 * Followed from frame to frame the piece creeps away from its place by itself,
 * by half a ring in three or four seconds at worst over eleven recordings from
 * phones in which the tracker was right all along; a jump is there at once.
 */
const WINDOW_MS = 1500;
/** A piece less like the next frame than this share of what is in it was not found. */
const FOUND = 0.6;

/**
 * The ground round the ring, which is asked before the ring is moved: sixteen
 * pieces of it, each by where its middle is and `GROUND_WIDE` across, in
 * halves of the ring; read `GROUND_SIDE` times across, every `GROUND_MS`, and
 * kept for as long as `GROUND_KEPT_MS`.
 */
const GROUND = [1.25, 1.8].flatMap((far, k) =>
  Array.from({ length: 8 }, (_, i) => (i + k / 2) * (Math.PI / 4)).map((a) => [far * Math.cos(a), far * Math.sin(a)]),
);
const GROUND_WIDE = 0.4;
const GROUND_SIDE = 20;
const GROUND_MS = 200;
const GROUND_KEPT_MS = 2200;
/** A piece of the ground needs this much in it, in greys, and is known again where it is this much like what it was (1 is the same). */
const GROUND_PLAIN = 3;
const GROUND_ALIKE = 0.6;
/** Where no ground can be told apart: a tracker's jump comes nearly all within so many frames. */
const SUDDEN_FRAMES = 4;
const SUDDEN = 0.6;

/**
 * The piece of the ground (x, z) from the ring's middle, in metres, and
 * `wide` across, seen from straight above whatever the camera looks from:
 * its greys about their mean, with a length of 1. Null where not all of it is
 * in the picture, or it is plain. `lie` is how the ground lies before the
 * camera: the ring's middle, and a metre along x and along z.
 */
function groundAt({ data, width, height }, { middle, x: across, z: along, focal, cx, cy }, x, z, wide) {
  const grey = new Float32Array(GROUND_SIDE * GROUND_SIDE);
  let sum = 0;
  for (let i = 0; i < grey.length; i += 1) {
    const a = x + wide * ((i % GROUND_SIDE) / (GROUND_SIDE - 1) - 0.5);
    const b = z + wide * (Math.floor(i / GROUND_SIDE) / (GROUND_SIDE - 1) - 0.5);
    const [px, py, pz] = [0, 1, 2].map((k) => middle[k] + a * across[k] + b * along[k]);
    if (pz > -0.02) return null;
    const u = cx - (focal * px) / pz;
    const v = cy + (focal * py) / pz;
    if (!(u >= 0 && v >= 0 && u < width - 1 && v < height - 1)) return null;
    const [left, top] = [Math.floor(u), Math.floor(v)];
    const at = (top * width + left) * 4;
    const [p, q] = [u - left, v - top];
    grey[i] = (greyOf(data, at) * (1 - p) + greyOf(data, at + 4) * p) * (1 - q) + (greyOf(data, at + 4 * width) * (1 - p) + greyOf(data, at + 4 * width + 4) * p) * q;
    sum += grey[i];
  }
  const mean = sum / grey.length;
  let long = 0;
  for (let i = 0; i < grey.length; i += 1) {
    grey[i] -= mean;
    long += grey[i] * grey[i];
  }
  long = Math.sqrt(long);
  if (long < GROUND_PLAIN * GROUND_SIDE) return null;
  for (let i = 0; i < grey.length; i += 1) grey[i] /= long;
  return grey;
}

export class Follow {
  constructor() {
    this.forget();
  }

  forget() {
    /** The frame before: its piece, and where the ring had the thing. */
    this.before = null;
    /** Where the thing is in the picture, by following it. */
    this.at = null;
    this.sum = [0, 0];
    this.from = [0, 0];
    this.past = [];
    /** The ground round the ring, as it was seen lately. */
    this.ground = [];
  }

  /** Everything in the world became so many times as large (it was put in metres): not a jump. */
  rescale(factor) {
    for (const point of [this.before?.middle, this.before?.near]) point?.multiplyScalar(factor);
  }

  /**
   * How far the thing is from where the ring has it, in pixels of `copy` (the
   * small picture); null where that cannot be told.
   *
   * `to(point)` says where a point of the room is in this frame, `turned(point)`
   * where it would be had the camera only turned since the frame before;
   * `middle` is the thing's foot as the ring has it and `near` a point of the
   * side that is seen, as far off as what one sees there. `lie` is how the
   * ground lies before the camera (`groundAt`), and `half` the ring's half.
   */
  look(copy, time, { to, turned, middle, near, lie, half }) {
    const ring = to(middle);
    // The ring may have left the picture: the thing must be in it.
    const [u, v] = this.at ?? ring ?? [-1, -1];
    if (!ring || u < 0 || v < 0 || u > copy.width || v > copy.height) {
      this.forget();
      return null;
    }
    this.lie = lie;
    this.half = half;
    if (!(time - this.ground.at(-1)?.time < GROUND_MS)) {
      this.ground.push({ time, half, pieces: GROUND.map(([x, z]) => groundAt(copy, lie, x * half, z * half, GROUND_WIDE * half)) });
      while (time - this.ground[0].time > GROUND_KEPT_MS) this.ground.shift();
    }
    const off = this.found(copy, time, to, turned, ring);
    this.at ??= ring;
    const here = piece(copy, ...this.at);
    this.before = {
      ...here, time, off, middle: middle.clone(), near: near.clone(), middleAt: ring, nearAt: to(near) ?? ring, contrast: contrast(here.grey),
    };
    return off;
  }

  /** The piece of the frame before, looked for in this one. */
  found(copy, time, to, turned, ring) {
    const { before } = this;
    if (!before || time <= before.time || time - before.time >= 250) return null;
    const near = to(before.near);
    if (!to(before.middle) || !near) return null;
    // Looked for where the ring says it went, and where it would be had the
    // camera only turned: after a jump the ring's word is worth nothing.
    const way = [near[0] - before.nearAt[0], near[1] - before.nearAt[1]];
    const ways = [way];
    const still = turned(before.middle);
    if (still && Math.hypot(still[0] - before.middleAt[0] - way[0], still[1] - before.middleAt[1] - way[1]) > 5) {
      ways.push([still[0] - before.middleAt[0], still[1] - before.middleAt[1]]);
    }
    let best = null;
    for (const [dx, dy] of ways) {
      const next = piece(copy, before.x + SIDE / 2 + dx, before.y + SIDE / 2 + dy);
      const slid = slide(before.grey, next.grey);
      if (slid && (!best || slid[2] < best[2])) best = [next.x + slid[0] - before.x, next.y + slid[1] - before.y, slid[2]];
    }
    if (!best || best[2] >= FOUND * before.contrast) {
      this.at = [ring[0] + (before.off?.[0] ?? 0), ring[1] + (before.off?.[1] ?? 0)];
      return null;
    }
    // What it slid beyond the way the room did is the tracker's doing.
    this.sum = [this.sum[0] + best[0] - way[0], this.sum[1] + best[1] - way[1]];
    this.past.push({ time, sum: this.sum, grey: before.grey });
    while (time - this.past[0].time > WINDOW_MS) this.from = this.past.shift().sum;
    const off = [this.sum[0] - this.from[0], this.sum[1] - this.from[1]];
    this.at = [ring[0] + off[0], ring[1] + off[1]];
    return off;
  }

  /**
   * Has the thing gone from the ring by `move` (across and along the ground,
   * in metres), or did only the piece that is followed creep away? 'thing',
   * 'ring', or null where that cannot be told.
   *
   * The ground is asked first. A thing that stands up slides through the
   * picture otherwise than its foot does: on an iPhone that was lowered from
   * above a figure to its face the piece crept from its foot up to its head,
   * and the ring, which had been right, was thrown 38 centimetres after it.
   * The carpet round it lay where it had lain all the while.
   */
  against(copy, move) {
    const old = this.past[0]?.grey;
    if (!old) return null;
    const ground = this.groundSays(copy, move);
    if (ground) return ground;
    const piece = this.pieceSays(copy, old);
    return piece !== 'ring' && !this.sudden() ? 'ring' : piece;
  }

  /** By the ground round the ring: where does it lie now, against two seconds ago? */
  groundSays(copy, move) {
    const [then] = this.ground;
    if (!then || this.before.time - then.time < WINDOW_MS) return null;
    const { lie, half } = this;
    // Looked for up to a fifth of the ring's half round each place, first by
    // big steps, then by small ones.
    const alike = (old, x, z) => {
      let best = [-1, x, z];
      for (const step of [0.05 * half, 0.0125 * half]) {
        const [, a, b] = best;
        const reach = step > 0.02 * half ? 4 : 3;
        for (let i = -reach; i <= reach; i += 1) {
          for (let k = -reach; k <= reach; k += 1) {
            const now = groundAt(copy, lie, a + i * step, b + k * step, GROUND_WIDE * half);
            if (!now) continue;
            let sum = 0;
            for (let n = 0; n < now.length; n += 1) sum += now[n] * old[n];
            if (sum > best[0]) best = [sum, a + i * step, b + k * step];
          }
        }
      }
      return best[0];
    };
    let [stayed, gone] = [0, 0];
    then.pieces.forEach((old, i) => {
      if (!old) return;
      const [x, z] = GROUND[i].map((share) => share * half);
      const [here, there] = [alike(old, x, z), alike(old, x + move[0], z + move[1])];
      if (Math.max(here, there) < GROUND_ALIKE) return;
      if (here > there) stayed += 1;
      else gone += 1;
    });
    if (stayed + gone < 2) return null;
    return gone > stayed ? 'thing' : 'ring';
  }

  /** By the piece itself: what the place looked like before any of it is looked for where it was followed to, and where the ring is. */
  pieceSays(copy, old) {
    const { middleAt } = this.before;
    // Each looked round as far as half the way to the other, and no further than 30 pixels.
    const reach = Math.min(30, Math.hypot(this.at[0] - middleAt[0], this.at[1] - middleAt[1]) / 2);
    const [here, there] = [this.at, middleAt].map(([u, v]) => {
      let least = Infinity;
      if (u < 0 || v < 0 || u > copy.width || v > copy.height) return least;
      for (const a of [-18, 0, 18]) {
        for (const b of [-18, 0, 18]) {
          const one = piece(copy, u + a, v + b);
          const slid = slide(old, one.grey);
          if (!slid) continue;
          const away = Math.hypot(one.x + SIDE / 2 + slid[0] - u, one.y + SIDE / 2 + slid[1] - v);
          if (away <= reach + 1) least = Math.min(least, slid[2]);
        }
      }
      return least;
    });
    if (here < 0.75 * there) return 'thing';
    return there < Infinity ? 'ring' : null;
  }

  /** Whether it went nearly all of the way at once, as it does where the tracker jumps. */
  sudden() {
    const { past, sum, from } = this;
    const all = Math.hypot(sum[0] - from[0], sum[1] - from[1]);
    return past.some((one, i) => {
      const before = past[i - SUDDEN_FRAMES]?.sum ?? from;
      return Math.hypot(one.sum[0] - before[0], one.sum[1] - before[1]) > SUDDEN * all;
    });
  }
}
