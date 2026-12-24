/**
 * Roundkeep: how high the level surface lies that one points at, from a few
 * pictures taken a little apart.
 *
 * The tracker's map has corners only, and a stool with a pale cloth has none:
 * the rug under it was found instead. Here a patch of the picture is laid on a
 * level plane at every height in turn and looked at from where the other
 * pictures were taken; at the right height they agree. No Three.js, no engine.
 */

/** Pictures this long on their longer side. */
export const LEVEL_LONG = 480;
/** Patches of so many samples a side, so many pixels apart. */
const SIDE = 9;
const STEP = 2;
const N = SIDE * SIDE;
/** Rows of patches further down the picture than the rest, in the reach of those. */
const BEFORE = [1.4, 1.8, 2.2, 2.6];
/** So many pictures are kept to look from. */
const KEPT = 8;

/**
 * A picture in greys with its camera: focal lengths `f` and middle `c` in its
 * own pixels, its place and its turn (a quaternion, as Three.js has cameras).
 */
export function greyPicture(pixels, w, h, { f, c, position, rotation, time = 0 }) {
  const g = new Float32Array(w * h);
  for (let i = 0, o = 0; i < g.length; i += 1, o += 4) g[i] = 0.3 * pixels[o] + 0.59 * pixels[o + 1] + 0.11 * pixels[o + 2];
  return stoodAt({ g, w, h, f, c, time }, position, rotation);
}

/** The picture's camera put there, turned so: its axes as columns, right, up and back. */
export function stoodAt(picture, position, [x, y, z, w]) {
  picture.position = [...position];
  picture.axes = [
    1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w),
    2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w),
    2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y),
  ];
  return picture;
}

/** Which way a pixel's line of sight goes. */
function sight({ f, c, axes: a }, u, v) {
  const x = (u - c[0]) / f[0];
  const y = -(v - c[1]) / f[1];
  return [a[0] * x + a[3] * y - a[6], a[1] * x + a[4] * y - a[7], a[2] * x + a[5] * y - a[8]];
}

/** The grey a place in the world has in a picture; NaN where it is not in it. */
function greyAt({ g, w, h, f, c, position: p, axes: a }, X, Y, Z) {
  const dx = X - p[0];
  const dy = Y - p[1];
  const dz = Z - p[2];
  const z = -(a[6] * dx + a[7] * dy + a[8] * dz);
  if (z < 0.02) return NaN;
  const u = c[0] + (f[0] * (a[0] * dx + a[1] * dy + a[2] * dz)) / z;
  const v = c[1] - (f[1] * (a[3] * dx + a[4] * dy + a[5] * dz)) / z;
  if (!(u >= 0 && v >= 0 && u < w - 1 && v < h - 1)) return NaN;
  const i = u | 0;
  const j = v | 0;
  const s = u - i;
  const t = v - j;
  const k = j * w + i;
  return (g[k] * (1 - s) + g[k + 1] * s) * (1 - t) + (g[k + w] * (1 - s) + g[k + w + 1] * s) * t;
}

/** Where a place in the world is in a picture that sees it. */
function pixelOf({ f, c, position: p, axes: a }, at) {
  const [dx, dy, dz] = at.map((value, i) => value - p[i]);
  const z = -(a[6] * dx + a[7] * dy + a[8] * dz);
  return [c[0] + (f[0] * (a[0] * dx + a[1] * dy + a[2] * dz)) / z, c[1] - (f[1] * (a[3] * dx + a[4] * dy + a[5] * dz)) / z];
}

/**
 * How well every height fits at a pixel of the picture `now`: for each, how
 * alike the patch is as the others see it (-1 to 1, the mean over them). Null
 * where the patch has nothing on it to compare.
 */
function fitsByHeight(now, others, u, v, heights) {
  const rays = [];
  const mine = new Float32Array(N);
  let sum = 0;
  for (let j = 0, k = 0; j < SIDE; j += 1) {
    for (let i = 0; i < SIDE; i += 1, k += 1) {
      const x = Math.round(u + (i - (SIDE - 1) / 2) * STEP);
      const y = Math.round(v + (j - (SIDE - 1) / 2) * STEP);
      if (x < 0 || y < 0 || x >= now.w || y >= now.h) return null;
      mine[k] = now.g[y * now.w + x];
      sum += mine[k];
      rays.push(sight(now, x, y));
    }
  }
  let own = 0;
  for (let k = 0; k < N; k += 1) {
    mine[k] -= sum / N;
    own += mine[k] * mine[k];
  }
  if (own < N * 2.5) return null;
  const [px, py, pz] = now.position;
  const theirs = new Float32Array(N);
  const scores = new Float32Array(heights.length);
  heights.forEach((height, m) => {
    let all = 0;
    let n = 0;
    for (const other of others) {
      let total = 0;
      let k = 0;
      for (; k < N; k += 1) {
        const [dx, dy, dz] = rays[k];
        const along = (height - py) / dy;
        if (!(along > 0)) break;
        const value = greyAt(other, px + dx * along, height, pz + dz * along);
        if (!(value >= 0)) break;
        theirs[k] = value;
        total += value;
      }
      if (k < N) continue;
      let both = 0;
      let his = 0;
      for (k = 0; k < N; k += 1) {
        const d = theirs[k] - total / N;
        both += d * mine[k];
        his += d * d;
      }
      all += his > 1 ? both / Math.sqrt(his * own) : 0;
      n += 1;
    }
    scores[m] = n ? all / n : -1;
  });
  return scores;
}

/**
 * The lowest level of what is seen round the pixel, from the patches' votes: a
 * thing's own patches spread upwards from the top it stands on, so from the
 * height most of them give one goes down from vote to vote while they go on
 * without a gap, to the last height that many of them share. Null where too few
 * say anything.
 */
function lowestLevel(votes, wide) {
  if (votes.length < 5) return null;
  const about = (at) => votes.reduce((sum, { height, worth }) => sum + worth * Math.max(0, 1 - Math.abs(height - at) / wide), 0);
  const by = votes.map(({ height }) => ({ height, all: about(height) })).sort((a, b) => a.height - b.height);
  const most = Math.max(...by.map(({ all }) => all));
  if (most < 0.8) return null;
  let best = by.findIndex(({ all }) => all === most);
  let last = by[best].height;
  for (let i = best - 1; i >= 0 && last - by[i].height < 3 * wide; i -= 1) {
    last = by[i].height;
    if (by[i].all <= 0.3 * most) continue;
    while (i > 0 && by[i - 1].all > by[i].all) i -= 1;
    best = i;
    last = by[best].height;
  }
  const level = by[best].height;
  let sum = 0;
  let all = 0;
  for (const { height, worth } of votes) {
    if (Math.abs(height - level) >= wide) continue;
    sum += height * worth;
    all += worth;
  }
  return sum / all;
}

const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** The pictures kept, and the looking, a few patches at a time so that no frame of the page waits for it. */
export class Levels {
  /** `letGo` is told of each picture that is no longer kept. */
  constructor(letGo = () => {}) {
    this.letGo = letGo;
    this.pictures = [];
    this.clear();
  }

  clear() {
    this.pictures.forEach(this.letGo);
    this.pictures = [];
    this.forgetHeight();
  }

  forgetHeight() {
    this.work = null;
    this.looks = [];
    /** The level's height, once most of the last looks agree on one. */
    this.height = null;
  }

  /** Everything in the world became so many times as large. */
  rescale(factor) {
    for (const picture of this.pictures) picture.position = picture.position.map((v) => v * factor);
    this.looks = this.looks.map(({ height, time }) => ({ height: height === null ? null : height * factor, time }));
    if (this.height !== null) this.height *= factor;
    this.work = null;
  }

  /** Whether a picture from here would show anything new, of something `far` off: none was taken from about here, or none of late. */
  wants(position, far, time) {
    return this.pictures.every((picture) => apart(picture.position, position) > 0.025 * far || time - picture.time > 2500);
  }

  /** Kept, in the place of older ones from about there. */
  keep(picture, far) {
    this.pictures = this.pictures.filter((old) => {
      const stays = apart(old.position, picture.position) > 0.025 * far;
      if (!stays) this.letGo(old);
      return stays;
    });
    this.pictures.push(picture);
    if (this.pictures.length > KEPT) this.letGo(this.pictures.shift());
  }

  /** Begins to look at the pixel (u, v) of `now` and `reach` pixels round it, at the heights between `from` and `to`. */
  begin(now, u, v, { from, to, reach, far, cells = 7 }) {
    // Three that are well to the side, but not so far that things look
    // otherwise from there. Of the last four seconds where there are two: as
    // it begins the tracker is still finding out how large its steps are, and
    // what it said before does not fit what it says after.
    const beside = this.pictures.filter((picture) => {
      const off = apart(picture.position, now.position);
      return picture !== now && off > 0.02 * far && off < 0.35 * far;
    });
    const late = beside.filter(({ time }) => now.time - time < 4000);
    const others = (late.length > 1 ? late : beside)
      .sort((a, b) => apart(b.position, now.position) - apart(a.position, now.position))
      .slice(0, 3);
    if (!others.length || !(to > from)) return;
    const count = Math.min(72, Math.max(24, Math.round((to - from) / (0.012 * far))));
    const at = [];
    for (let j = 0; j < cells; j += 1) {
      for (let i = 0; i < cells; i += 1) at.push([(2 * i) / (cells - 1) - 1, (2 * j) / (cells - 1) - 1]);
    }
    // And nearer to the person: a wide thing hides all of its table round where
    // one points, and what it stands on shows only before it.
    for (const y of BEFORE) for (let i = 0; i < 5; i += 1) at.push([(i - 2) * 0.6, y]);
    const heights = Array.from({ length: count }, (_, m) => from + ((to - from) * m) / (count - 1));
    this.work = { now, others, u, v, reach, far, heights, at, votes: [] };
  }

  /** Goes on looking for about so many milliseconds. True while there is still something to do. */
  busy(ms) {
    const { work } = this;
    if (!work) return false;
    const until = performance.now() + ms;
    while (work.at.length) {
      this.patch(work, work.at.pop());
      if (work.at.length && performance.now() > until) return true;
    }
    this.work = null;
    this.conclude(work);
    return false;
  }

  /** One patch's vote: the height at which it fits best, worth more the less any other fits. */
  patch(work, [x, y]) {
    const { heights, now, others } = work;
    const scores = fitsByHeight(now, others, work.u + x * work.reach, work.v + y * work.reach, heights);
    if (!scores) return;
    const count = heights.length;
    let best = 0;
    for (let m = 1; m < count; m += 1) if (scores[m] > scores[best]) best = m;
    if (scores[best] < 0.7 || best === 0 || best === count - 1) return;
    // The next best that is not on the same slope: where another height fits
    // as well, the patch says nothing.
    let low = best;
    let high = best;
    while (low > 0 && scores[low - 1] <= scores[low]) low -= 1;
    while (high < count - 1 && scores[high + 1] <= scores[high]) high += 1;
    let next = -1;
    for (let m = 0; m < count; m += 1) if ((m < low || m > high) && scores[m] > next) next = scores[m];
    const worth = Math.min(1, (scores[best] - next) * 4) * Math.exp(-1.2 * (x * x + Math.min(1, y * y)));
    if (worth > 0.02) work.votes.push({ height: heights[best], worth });
  }

  /** Three of the last five looks (of the last six seconds: a slow phone takes one a second) have to say something, and most of them the same. */
  conclude({ votes, far, now }) {
    const height = lowestLevel(votes, 0.025 * far);
    this.looks = [...this.looks, { height, time: now.time }].filter(({ time }) => now.time - time < 6000).slice(-5);
    // Nothing agrees: the oldest picture was perhaps taken before the tracker
    // knew well where it was, and being furthest off it would be asked every time.
    if (height === null && this.pictures.length > 2) this.letGo(this.pictures.shift());
    const said = this.looks.map((look) => look.height).filter((v) => v !== null).sort((a, b) => a - b);
    const middle = said[said.length >> 1];
    const agree = said.filter((v) => Math.abs(v - middle) < 0.09 * far).length;
    this.height = said.length >= 3 && agree > said.length / 2 ? middle : null;
  }
}

/** The second look: from so many pictures on, of the first so many; how near its looks have to be to one another, and from how much on it counts, in shares of how far off the ring is. */
const FIRST = 4;
const MOST = 8;
const ALIKE = 0.04;
const LOWER = 0.05;

/**
 * The level once more, from the first pictures of the walk. They were taken much
 * further apart than those one aims by, and say it better: a truck's bonnet was
 * taken for the table 15 cm under it, and the ring lay right only for as long as
 * one stood still.
 *
 * Only a lower level counts. What a thing has of level parts stands above what
 * it stands on, never below: where the pictures agree on something higher than
 * the ring, it may well be the thing.
 */
export class SecondLook {
  constructor() {
    this.levels = new Levels();
    this.clear();
  }

  clear() {
    this.levels.clear();
    this.said = [];
    this.over = false;
  }

  /**
   * Goes on for about `ms`. `pictures`: of `greyPicture`, in the order taken,
   * with their places as they are now; `foot`: the ring's middle. How much
   * lower the level is, once, in the world's units; else nought.
   */
  go(pictures, foot, ms) {
    const { levels, said } = this;
    if (this.over) return 0;
    if (!levels.work) {
      const now = pictures[said.length];
      if (pictures.length < 3 || !now || said.length >= MOST) return 0;
      const far = apart(now.position, foot);
      const [u, v] = pixelOf(now, foot);
      levels.pictures = pictures.slice(0, MOST);
      levels.looks = [];
      this.look = { foot: foot[1], far };
      levels.begin(now, u, v, { from: foot[1] - 0.6 * far, to: foot[1] + 0.4 * far, reach: 0.13 * now.f[0], far });
      if (!levels.work) said.push(null);
      return 0;
    }
    if (levels.busy(ms)) return 0;
    const { foot: at, far } = this.look;
    const height = levels.looks.at(-1)?.height ?? null;
    said.push(height === null ? null : (height - at) / far);
    if (said.length < FIRST) return 0;
    const heights = said.filter((one) => one !== null).sort((a, b) => a - b);
    const middle = heights[heights.length >> 1];
    const agree = heights.filter((one) => Math.abs(one - middle) < ALIKE).length;
    this.over = said.length >= MOST || (agree >= 3 && agree >= 0.7 * said.length);
    return agree >= 3 && agree >= 0.7 * said.length && middle < -LOWER ? -middle * far : 0;
  }
}
