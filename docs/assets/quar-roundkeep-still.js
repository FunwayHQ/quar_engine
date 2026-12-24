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
   * side that is seen, as far off as what one sees there.
   */
  look(copy, time, { to, turned, middle, near }) {
    const ring = to(middle);
    // The ring may have left the picture: the thing must be in it.
    const [u, v] = this.at ?? ring ?? [-1, -1];
    if (!ring || u < 0 || v < 0 || u > copy.width || v > copy.height) {
      this.forget();
      return null;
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
   * Has the thing gone from the ring, or did only the piece that is followed
   * creep away? What the place looked like before any of it is looked for at
   * both: 'thing' where it is rather where it was followed to, 'ring' where it
   * is still where the ring is, null where it is at neither.
   */
  against(copy) {
    const old = this.past[0]?.grey;
    if (!old) return null;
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
}
