/**
 * The wild bees' rules: a colony of honeybees living in the cavity of a
 * wall, behind a hole opened in a real wall. Its combs and what is in
 * their cells, the queen, the workers and the drones and what each is
 * doing, the waggle dance, foragers flying out into the room and home
 * again, and a round of finding the queen. No Three.js and no page: the
 * page hands each step where the camera is and draws what this module
 * says. Node runs it.
 *
 * The hive's own axes, in metres at its real size: the origin at the
 * middle of the hole on the wall's face, +x across to the right as seen
 * from in front of the wall, +y up (plumb), +z out of the wall into the
 * room. The cavity lies behind, at z < 0.
 */

/** A seeded random number from 0 to 1 (mulberry32). */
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

// ------------------------------------------------------------ the wall

/**
 * The hole: an ellipse `rx` by `ry` (half its width and height), made
 * ragged by a few waves round its edge, each `[how many round, how far, where]`.
 */
export const HOLE = {
  rx: 0.2,
  ry: 0.26,
  jag: [[3, 0.035, 0.4], [4, 0.025, 2.1], [5, 0.03, 1.2], [7, 0.02, 4.0], [9, 0.014, 0.7], [13, 0.01, 2.6]],
};

/** The wall's skin round the hole: plaster, then the laths behind it, in metres. */
export const SKIN = { plaster: 0.013, depth: 0.024 };

/** The cavity between two studs, in the hive's axes. */
export const BAY = { left: -0.3, right: 0.3, top: 0.4, bottom: -0.52, back: -0.17, stud: 0.045 };

/** How thick a comb is, in metres. */
export const COMB_THICK = 0.025;

/** A cell's width across its flats, and its depth, in metres. */
export const CELL = { worker: 0.0054, drone: 0.0064 };
export const CELL_DEPTH = { worker: 0.0105, drone: 0.0135 };

/** The picture of each comb's cells: a texel a cell, the workers' cells in the first rows, the drones' below them. */
export const TEX = { width: 128, height: 256, workerRows: 192, droneRow: 192, droneRows: 64, droneCols: 64 };

/** What is in a cell (the picture's red channel). */
export const CONTENT = { empty: 0, egg: 1, larva: 2, capped: 3, nectar: 4, honey: 5, pollen: 6, emerging: 7 };

/** Pollen's colours, as foragers bring it home from different flowers. */
export const POLLEN = [
  [0.96, 0.78, 0.18], [0.95, 0.56, 0.12], [0.78, 0.55, 0.2], [0.68, 0.28, 0.14],
  [0.62, 0.7, 0.3], [0.72, 0.72, 0.66], [0.95, 0.9, 0.62],
];

/**
 * The three combs, hanging from the top of the cavity side by side,
 * parallel to the wall: where each hangs (`cx`, `top`), how long and wide
 * it is, how it leans, its middle `z`, where its honey ends (a share of
 * its length from the top), where its brood lies, and the corner where
 * the workers built bigger cells for drones.
 */
export const COMBS = [
  {
    cx: -0.02, lean: 0.03, top: 0.4, length: 0.62, halfWidth: 0.15, z: -0.05, honey: 0.3,
    brood: { x: -0.01, y: -0.03, rx: 0.11, ry: 0.13 }, drones: { side: 1, x: 0.075, top: -0.1 },
  },
  {
    cx: 0.05, lean: -0.02, top: 0.4, length: 0.7, halfWidth: 0.2, z: -0.085, honey: 0.3,
    brood: { x: 0.04, y: -0.05, rx: 0.13, ry: 0.16 }, drones: { side: 1, x: 0.15, top: -0.12 },
  },
  {
    cx: -0.06, lean: 0.01, top: 0.4, length: 0.66, halfWidth: 0.18, z: -0.12, honey: 0.42,
    brood: { x: -0.07, y: -0.04, rx: 0.1, ry: 0.13 }, drones: { side: -1, x: -0.15, top: -0.1 },
  },
];

/** How far round the hole's edge is from its mean, at an angle round its middle (as an ellipse is parametrised). */
export function holeScale(angle) {
  let s = 1;
  for (const [k, a, p] of HOLE.jag) s += a * Math.cos(k * angle + p);
  return s;
}

/** Whether a point of the wall's face lies in the hole, the hole grown by `grow` (a share). */
export function insideHole(x, y, grow = 0) {
  const u = x / HOLE.rx;
  const v = y / HOLE.ry;
  return Math.hypot(u, v) < holeScale(Math.atan2(v, u)) * (1 + grow);
}

/** The hole's edge as `n` points round it, anticlockwise as seen from in front. */
export function holeOutline(n = 96, scale = 1) {
  const points = [];
  for (let i = 0; i < n; i += 1) {
    const angle = (2 * Math.PI * i) / n;
    const r = holeScale(angle) * scale;
    points.push([HOLE.rx * r * Math.cos(angle), HOLE.ry * r * Math.sin(angle)]);
  }
  return points;
}

/** How far down a comb a height is: 0 where it hangs, 1 at its tip. */
export const alongComb = (comb, y) => (comb.top - y) / comb.length;

/** The middle of a comb across, at a height. */
export const combCentre = (comb, y) => comb.cx + comb.lean * alongComb(comb, y);

/** Half a comb's width at a height: a tongue, widest a third of the way down, round at its tip. */
export function combHalfWidth(comb, y) {
  const t = alongComb(comb, y);
  if (!(t >= 0 && t <= 1)) return 0;
  const shoulder = 0.84 + 0.16 * Math.sin((Math.min(1, t * 1.6) * Math.PI) / 2);
  const tip = t > 0.58 ? Math.sqrt(Math.max(0, 1 - ((t - 0.58) / 0.42) ** 2)) : 1;
  return comb.halfWidth * shoulder * tip;
}

/** Whether a point lies on a comb, `margin` in from its edge. */
export function insideComb(comb, x, y, margin = 0) {
  if (y > comb.top - margin) return false;
  const w = combHalfWidth(comb, y) - margin;
  return w > 0 && Math.abs(x - combCentre(comb, y)) < w;
}

/** A comb's edge as points, down its right side and up its left. */
export function combOutline(comb, n = 40) {
  const right = [];
  const left = [];
  for (let i = 0; i <= n; i += 1) {
    // Closer together towards the tip, where the edge turns.
    const t = Math.sin(((i / n) * Math.PI) / 2);
    const y = comb.top - t * comb.length;
    const c = combCentre(comb, y);
    const w = combHalfWidth(comb, y);
    right.push([c + w, y]);
    if (i < n) left.push([c - w, y]);
  }
  return [...right, ...left.reverse()];
}

/** Whether a point of a comb lies where the workers built drone cells. */
export function droneArea(comb, x, y) {
  const d = comb.drones;
  return (x - d.x) * d.side + 0.006 * Math.sin(y * 160 + comb.z * 50) > 0 && y < d.top + 0.006 * Math.sin(x * 140);
}

/** How far a point lies from the middle of a comb's brood, 1 at its edge. */
export function broodDistance(comb, x, y) {
  const b = comb.brood;
  return Math.hypot((x - b.x) / b.rx, (y - b.y) / b.ry);
}

const SQRT3 = Math.sqrt(3);

/**
 * The cell of a grid (`w` across its flats, `x0` and `y0` its top left)
 * that a point lies in: its axial numbers `q` and `r` (rows go down), and
 * its column and row in the comb's picture.
 */
export function hexAt(grid, x, y) {
  const lx = x - grid.x0;
  const ly = grid.y0 - y;
  const s = grid.w / SQRT3;
  const q = ((SQRT3 / 3) * lx - ly / 3) / s;
  const r = ((2 / 3) * ly) / s;
  const c = [q, -q - r, r];
  const rc = c.map((v) => Math.floor(v + 0.5));
  const d = rc.map((v, i) => Math.abs(v - c[i]));
  if (d[0] > d[1] && d[0] > d[2]) rc[0] = -rc[1] - rc[2];
  else if (d[1] > d[2]) rc[1] = -rc[0] - rc[2];
  else rc[2] = -rc[0] - rc[1];
  const [Q, , R] = rc;
  return { q: Q, r: R, col: Q + Math.floor(R / 2), row: R };
}

/** The middle of a cell of a grid, from its column and row. */
export function hexCentre(grid, col, row) {
  const q = col - Math.floor(row / 2);
  return [grid.x0 + grid.w * (q + row / 2), grid.y0 - 0.8660254 * grid.w * row];
}

/** A little noise, the same for the same place. */
function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Smooth noise over a plane, from 0 to 1. */
function smoothNoise(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** One comb: its place and shape, and every cell's content in a picture the page draws it by. */
export class Comb {
  constructor(index, spec, random) {
    Object.assign(this, spec);
    this.index = index;
    /** Its face towards the room, where its bees walk. */
    this.face = spec.z + COMB_THICK / 2;
    this.cells = new Uint8Array(TEX.width * TEX.height * 4);
    this.worker = { w: CELL.worker, x0: spec.cx - 64 * CELL.worker, y0: spec.top + 0.003, row0: 0, rows: TEX.workerRows, cols: TEX.width, drones: false };
    const dw = CELL.drone;
    this.drone = {
      w: dw,
      x0: spec.drones.side > 0 ? spec.drones.x - 0.012 : spec.drones.x - TEX.droneCols * dw + 0.012,
      y0: spec.drones.top + 0.012,
      row0: TEX.droneRow,
      rows: TEX.droneRows,
      cols: TEX.droneCols,
      drones: true,
    };
    /** Each time a cell changes, this goes up: the page uploads the picture again. */
    this.version = 0;
    this.fill(random);
  }

  /** The grid a point of the comb is in: the drones' cells or the workers'. */
  gridAt(x, y) {
    return droneArea(this, x, y) ? this.drone : this.worker;
  }

  /** The cell a point lies in, with what is in it. */
  cellAt(x, y) {
    const grid = this.gridAt(x, y);
    const { col, row } = hexAt(grid, x, y);
    if (col < 0 || col >= grid.cols || row < 0 || row >= grid.rows) return null;
    return this.cell(grid, col, row);
  }

  cell(grid, col, row) {
    const i = ((grid.row0 + row) * TEX.width + col) * 4;
    const [x, y] = hexCentre(grid, col, row);
    return { grid, col, row, x, y, content: this.cells[i], level: this.cells[i + 1], hue: this.cells[i + 2], depth: this.cells[i + 3] };
  }

  /** Put something in a cell. */
  set(grid, col, row, content, level = 0, hue = null) {
    const i = ((grid.row0 + row) * TEX.width + col) * 4;
    this.cells[i] = content;
    this.cells[i + 1] = Math.max(0, Math.min(255, Math.round(level)));
    if (hue !== null) this.cells[i + 2] = hue;
    this.version += 1;
  }

  /** The cell nearest a point, within `reach`, whose content passes `wanted`; or null. */
  cellNear(x, y, wanted, reach = 0.03) {
    let best = null;
    let bestDistance = Infinity;
    for (const grid of [this.worker, this.drone]) {
      const steps = Math.ceil(reach / (grid.w * 0.85)) + 1;
      const middle = hexAt(grid, x, y);
      for (let row = middle.row - steps; row <= middle.row + steps; row += 1) {
        if (row < 0 || row >= grid.rows) continue;
        for (let col = middle.col - steps; col <= middle.col + steps; col += 1) {
          if (col < 0 || col >= grid.cols) continue;
          const cell = this.cell(grid, col, row);
          if (cell.depth === 0 || droneArea(this, cell.x, cell.y) !== grid.drones) continue;
          const distance = Math.hypot(cell.x - x, cell.y - y);
          if (distance > reach || distance >= bestDistance || !wanted(cell)) continue;
          best = cell;
          bestDistance = distance;
        }
      }
    }
    return best;
  }

  /** Every cell as a wild colony lays its comb out: honey above, a band of pollen, brood below, new wax at the tip. */
  fill(random) {
    for (const grid of [this.worker, this.drone]) {
      for (let row = 0; row < grid.rows; row += 1) {
        for (let col = 0; col < grid.cols; col += 1) {
          const i = ((grid.row0 + row) * TEX.width + col) * 4;
          const [x, y] = hexCentre(grid, col, row);
          this.cells[i + 2] = Math.floor(random() * 256);
          if (droneArea(this, x, y) !== grid.drones || !insideComb(this, x, y, -grid.w)) {
            this.cells[i] = CONTENT.empty;
            this.cells[i + 3] = 0;
            continue;
          }
          const t = alongComb(this, y);
          // New cells at the tip are shallow: the workers are still drawing them out.
          this.cells[i + 3] = Math.round(255 * Math.max(0.12, Math.min(1, (1 - t) / 0.09)));
          const [content, level] = grid.drones ? this.droneCell(x, y, t, random) : this.workerCell(x, y, t, random);
          this.cells[i] = content;
          this.cells[i + 1] = level;
          if (content === CONTENT.pollen) this.cells[i + 2] = this.pollenHue(x, y, random);
        }
      }
    }
    this.version += 1;
  }

  /** Pollen of one colour lies in patches: one flower at a time, a forager at a time. */
  pollenHue(x, y, random) {
    const patch = smoothNoise(x * 60 + this.index * 7, y * 60);
    return Math.min(POLLEN.length - 1, Math.floor(patch * POLLEN.length * 0.999 + (random() < 0.15 ? random() * 2 : 0))) % POLLEN.length;
  }

  workerCell(x, y, t, random) {
    if (t > 0.9) return [CONTENT.empty, 0];
    const e = broodDistance(this, x, y) + 0.08 * (smoothNoise(x * 90, y * 90) - 0.5);
    if (e < 1) {
      if (random() < 0.06) return [CONTENT.empty, 0];
      // Rings of brood of one age, as the queen laid her way round.
      const age = 21 * ((0.62 + 0.8 * e + 0.06 * random()) % 1);
      if (age < 3) return [CONTENT.egg, (age / 3) * 255];
      if (age < 9) return [CONTENT.larva, ((age - 3) / 6) * 255];
      return [CONTENT.capped, ((age - 9) / 12) * 255];
    }
    const band = this.honey + 0.04 * (smoothNoise(x * 40, 3) - 0.5);
    if (t < band) return random() < 0.08 && t > band - 0.03 ? [CONTENT.nectar, 200 + random() * 55] : [CONTENT.honey, 255];
    if (t < band + 0.07) return random() < 0.15 ? [CONTENT.empty, 0] : [CONTENT.nectar, 130 + random() * 120];
    if (e < 1.4 && y > this.brood.y) return random() < 0.12 ? [CONTENT.empty, 0] : [CONTENT.pollen, 110 + random() * 140];
    const roll = random();
    if (roll < 0.55) return [CONTENT.empty, 0];
    if (roll < 0.85) return [CONTENT.nectar, 60 + random() * 150];
    return [CONTENT.pollen, 80 + random() * 120];
  }

  droneCell(x, y, t, random) {
    if (t > 0.9) return [CONTENT.empty, 0];
    const roll = random();
    const age = random() * 24;
    if (roll < 0.1) return [CONTENT.empty, 0];
    if (age < 3) return [CONTENT.egg, (age / 3) * 255];
    if (age < 10) return [CONTENT.larva, ((age - 3) / 7) * 255];
    return [CONTENT.capped, ((age - 10) / 14) * 255];
  }
}

// ------------------------------------------------------------ the bees

/** The three kinds of bee in a colony, what tells them apart, and what is true of each. */
export const CASTES = {
  queen: {
    name: 'The queen',
    length: 0.02,
    speed: 0.006,
    tells: 'Longer than the rest, with a long tapering abdomen her wings reach only halfway down, and workers in a ring round her, facing her.',
    facts: [
      'About 20 mm long, the longest bee in the colony; there is one queen.',
      'She lays up to about 2,000 eggs a day in summer, one to a cell.',
      '16 days from egg to adult, fed royal jelly all her life as a larva; she can live 2 to 5 years.',
      'Early in life she mates in flight with about 10 to 20 drones, and keeps their sperm for the rest of her life.',
      'Workers in her retinue feed her, groom her and spread her scent through the colony.',
    ],
  },
  worker: {
    name: 'A worker',
    length: 0.013,
    speed: 0.012,
    tells: 'Smaller, striped to the tip of her pointed abdomen, her wings reaching nearly to its end.',
    facts: [
      '12 to 15 mm long, and female, as is every bee doing the colony\'s work.',
      '21 days from egg to adult; she lives about 6 weeks in summer, and months through the winter.',
      'Her jobs follow her age: cleaning cells, nursing larvae, making wax and building comb, guarding, then from about 3 weeks old, foraging.',
      'She carries pollen home in baskets on her hind legs, and fans her wings to dry nectar into honey of about 18% water.',
      'Her waggle dance tells the others where food is: its angle from straight up is the food\'s angle from the sun, and the waggle\'s length its distance.',
    ],
  },
  drone: {
    name: 'A drone',
    length: 0.016,
    speed: 0.008,
    tells: 'Stout and blunt, with huge eyes that meet on top of his head.',
    facts: [
      'A male, about 15 to 17 mm long, with huge eyes that meet on top of his head.',
      'He has no sting and does none of the colony\'s work; workers feed him.',
      '24 days from egg to adult; he grows from an egg the queen leaves unfertilised.',
      'He flies out on warm afternoons to mate with a queen from another colony, and dies doing so.',
      'In autumn the workers push the drones out of the colony.',
    ],
  },
};

/** How many bees of each kind live on each comb, and hang in chains, at each drawing. */
export const POPULATION = {
  full: { combs: [{ workers: 228, drones: 14 }, { workers: 112, drones: 10 }, { workers: 46, drones: 2 }], festoon: [5, 5, 4], foragers: 14 },
  lite: { combs: [{ workers: 120, drones: 8 }, { workers: 50, drones: 5 }, { workers: 18, drones: 1 }], festoon: [4, 3], foragers: 9 },
};

/** The ring of workers round the queen, and the bees following a dance. */
const RETINUE = 8;
const FOLLOWERS = 5;
/** How far round the queen her retinue stands, from her middle, in metres. */
const RETINUE_RADIUS = 0.0125;

/** Where the dance is danced on the front comb. */
export const DANCE_FLOOR = [0.035, -0.12];

/** How long a dance's waggle run lasts for a distance: about a second a kilometre. */
export const waggleSeconds = (metres) => Math.max(0.25, Math.min(2.2, metres / 1000));

/** The time a forager is away, out of sight, in seconds. */
const AWAY_S = [6, 14];

/** How far from the hole a forager is seen to vanish, in metres. */
const FAR = 3.0;

/** A forager keeps this far from the eye, in metres. */
export const KEEP_FROM_EYE = 0.3;

/** How long the queen's piping lasts, in seconds. */
export const PIPING_S = 2.6;

/** The round of finding the queen: a hint after this long, and a plainer one after that. */
export const SEARCH_HINTS = [20, 40];

/** Where the quickest find of the queen is kept on the device. */
export const BEST_KEY = 'quar-bees-best';

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const length = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => {
  const l = length(a);
  return l > 1e-12 ? scale(a, 1 / l) : [0, 0, 0];
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const smooth = (x) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};
/** An angle brought within half a turn either way. */
const wrap = (a) => ((((a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;

/** A walk through points, smooth (centripetal Catmull-Rom), measured along its length. */
export class Path {
  constructor(points, perSegment = 20) {
    const p = [points[0], ...points, points[points.length - 1]];
    this.samples = [];
    for (let i = 1; i < p.length - 2; i += 1) {
      const [p0, p1, p2, p3] = [p[i - 1], p[i], p[i + 1], p[i + 2]];
      const t0 = 0;
      const t1 = t0 + Math.max(1e-4, Math.sqrt(length(sub(p1, p0))));
      const t2 = t1 + Math.max(1e-4, Math.sqrt(length(sub(p2, p1))));
      const t3 = t2 + Math.max(1e-4, Math.sqrt(length(sub(p3, p2))));
      for (let k = i === 1 ? 0 : 1; k <= perSegment; k += 1) {
        const t = t1 + ((t2 - t1) * k) / perSegment;
        const a1 = add(scale(p0, (t1 - t) / (t1 - t0)), scale(p1, (t - t0) / (t1 - t0)));
        const a2 = add(scale(p1, (t2 - t) / (t2 - t1)), scale(p2, (t - t1) / (t2 - t1)));
        const a3 = add(scale(p2, (t3 - t) / (t3 - t2)), scale(p3, (t - t2) / (t3 - t2)));
        const b1 = add(scale(a1, (t2 - t) / (t2 - t0)), scale(a2, (t - t0) / (t2 - t0)));
        const b2 = add(scale(a2, (t3 - t) / (t3 - t1)), scale(a3, (t - t1) / (t3 - t1)));
        this.samples.push(add(scale(b1, (t2 - t) / (t2 - t1)), scale(b2, (t - t1) / (t2 - t1))));
      }
    }
    this.along = [0];
    for (let i = 1; i < this.samples.length; i += 1) this.along.push(this.along[i - 1] + length(sub(this.samples[i], this.samples[i - 1])));
    this.length = this.along[this.along.length - 1];
  }

  /** The place `s` metres along, and the way it goes there. */
  at(s) {
    const d = Math.max(0, Math.min(this.length, s));
    let lo = 0;
    let hi = this.along.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (this.along[m] <= d) lo = m;
      else hi = m;
    }
    const span = this.along[hi] - this.along[lo];
    const f = span > 1e-9 ? (d - this.along[lo]) / span : 0;
    const a = this.samples[lo];
    const b = this.samples[hi];
    return { position: mix(a, b, f), tangent: unit(sub(b, a)) };
  }
}

/**
 * Where a bee is and which way she faces, in the hive's axes: `position`,
 * `forward` (the way her head points), `up` (out of her back), and `size`
 * (how large she is drawn: shrinking only far off in the room).
 */
export function beePose(bee, combs) {
  if (bee.flight) return bee.flight.pose;
  if (bee.festoon) return bee.festoon.pose;
  const comb = combs[bee.comb];
  const forward = [Math.sin(bee.heading), Math.cos(bee.heading), 0];
  let up = [0, 0, 1];
  let f = forward;
  // Into a cell: head first (a nurse, an inspector, the queen choosing a
  // cell), or abdomen first (the queen laying, a forager packing pollen).
  const dip = bee.dip;
  let position = [bee.x, bee.y, comb.face + 0.0024 * (CASTES[bee.caste].length / 0.013)];
  if (dip !== 0) {
    const angle = 0.5 * dip;
    f = add(scale(forward, Math.cos(angle)), scale(up, -Math.sin(angle)));
    up = add(scale(up, Math.cos(angle)), scale(forward, Math.sin(angle)));
    position = add(position, add(scale(forward, 0.002 * dip), [0, 0, -0.002 * Math.abs(dip)]));
  }
  return { position, forward: f, up, size: 1 };
}

/** Words for a dance: how far, and which way from the sun. */
export function danceWords(dance) {
  const metres = dance.metres >= 1000 ? `${(dance.metres / 1000).toFixed(1)} km` : `${Math.round(dance.metres / 50) * 50} m`;
  const degrees = Math.round((dance.angle * 180) / Math.PI / 5) * 5;
  let way;
  if (Math.abs(degrees) <= 5) way = 'straight towards the sun';
  else if (Math.abs(degrees) >= 175) way = 'straight away from the sun';
  else way = `${Math.abs(degrees)}° to the ${degrees > 0 ? 'right' : 'left'} of the sun`;
  return `food about ${metres} away, ${way}`;
}

/** How many days old the larva in a cell is: a larva is fed for about six. */
const larvaDays = (cell) => Math.max(1, Math.round(1 + (cell.level / 255) * 5));

/** What a bee is doing, in words. */
export function doingWords(bee, colony) {
  const larva = (cell) => `${larvaDays(cell)} day${larvaDays(cell) > 1 ? 's' : ''}`;
  if (bee.flight) {
    const { kind } = bee.flight;
    if (bee.caste === 'drone') return kind === 'return' ? 'Flying home from a drone congregation area.' : 'Flying off to a drone congregation area, to look for a queen.';
    if (kind === 'orient') return 'A young bee\'s orientation flight: hovering in front of home, learning where it is.';
    if (kind === 'return') return bee.pollen ? 'Flying home with pollen in the baskets on her hind legs.' : 'Flying home with nectar in her honey stomach.';
    return 'Flying out to forage.';
  }
  if (bee.festoon) return 'Festooning: hanging in a chain where new comb is being built.';
  if (bee.caste === 'queen') {
    if (bee.piping && colony.time < bee.piping) return 'Piping: a call of a long toot and short ones, pressing her thorax to the comb. Queens pipe mostly before a swarm.';
    if (bee.job === 'lay') return 'Laying an egg in a cell.';
    if (bee.job === 'inspect') return 'Checking that a cell is clean before she lays in it.';
    return 'Walking over the brood, looking for empty cells to lay in.';
  }
  if (bee.caste === 'drone') return bee.job === 'rest' ? 'Resting; the workers will feed him.' : 'Wandering the comb, waiting for a warm afternoon to fly.';
  switch (bee.job) {
    case 'nurse': return bee.cell ? `Nursing: feeding a larva ${larva(bee.cell)} old.` : 'Nursing larvae.';
    case 'inspect': return 'Checking a cell.';
    case 'cap': return 'Capping a cell of ripe honey with wax.';
    case 'fan': return 'Fanning: moving air through the nest to dry the nectar.';
    case 'build': return 'Building comb with wax from glands under her abdomen.';
    case 'groom': return 'Grooming.';
    case 'rest': return 'Resting.';
    case 'dance': return `Dancing: ${danceWords(colony.dance)}.`;
    case 'follow': return 'Following a dancer, to learn where the food is.';
    case 'attend': return 'In the queen\'s retinue: feeding and grooming her.';
    case 'unload': return bee.pollen ? 'Back from foraging: packing pollen into a cell.' : 'Back from foraging: putting nectar in a cell.';
    case 'emerge': return 'Just grown: chewing her way out of her cell.';
    default: return bee.forager ? 'A forager, resting before her next flight.' : 'Walking over the comb.';
  }
}

/**
 * The colony: its combs, its bees and what they do, the dance, and the
 * round of finding the queen. `step(dt, { eye, unit })` moves it on: `eye`
 * is where the camera is in the hive's axes, `unit` how many metres a unit
 * of them is (1 at the hive's real size), so that foragers keep their
 * distance from the eye in the room.
 */
export class Colony {
  constructor({ seed = 1, detail = 'full' } = {}) {
    this.random = seeded(seed);
    this.detail = detail;
    this.time = 0;
    this.combs = COMBS.map((spec, index) => new Comb(index, spec, this.random));
    this.bees = [];
    this.events = [];
    this.counts = { laid: 0, packed: 0, stored: 0, capped: 0, emerged: 0, out: 0, home: 0, dances: 0 };
    this.search = null;
    this.nextId = 1;
    this.paused = false;
    this.dance = this.newDance();
    this.nextDance = null;
    this.nextEmerge = 6 + this.random() * 8;
    this.nextDrone = 20 + this.random() * 30;
    /** The queen's piping: a call of long and short toots, now and then. */
    this.nextPipe = 30 + this.random() * 25;
    this.populate();
    this.most = this.bees.length;
  }

  // ------------------------------------------------------ making the colony

  newDance() {
    const r = this.random;
    return { angle: (r() * 2 - 1) * 2.6, metres: 250 + r() * 2200, since: this.time };
  }

  /** A worker, a drone or the queen standing on a comb. */
  bee(caste, comb, x, y, more = {}) {
    const bee = {
      id: this.nextId++,
      caste,
      comb,
      x,
      y,
      heading: this.random() * Math.PI * 2,
      home: [x, y],
      job: 'walk',
      timer: this.random() * 4,
      speed: 0,
      dip: 0,
      wing: 0,
      waggle: 0,
      raise: 0,
      walking: 0,
      phase: this.random() * 100,
      pollen: 0,
      pollenHue: 0,
      age: 1 + Math.floor(this.random() * 35),
      flight: null,
      away: null,
      festoon: null,
      forager: false,
      cell: null,
      ...more,
    };
    this.bees.push(bee);
    return bee;
  }

  /** A place on a comb, mostly where it is seen through the hole. */
  placeOn(comb, seen = 0.85, margin = 0.012) {
    const c = this.combs[comb];
    for (let tries = 0; tries < 400; tries += 1) {
      const y = c.top - c.length * (0.08 + 0.9 * this.random());
      const w = combHalfWidth(c, y);
      const x = combCentre(c, y) + (this.random() * 2 - 1) * w;
      if (!insideComb(c, x, y, margin)) continue;
      if (this.random() < seen && !this.seenFromAhead(comb, x, y)) continue;
      return [x, y];
    }
    return [c.cx, c.top - c.length * 0.6];
  }

  /** Whether a point of a comb is seen through the hole from straight in front, not hidden by the combs before it. */
  seenFromAhead(comb, x, y) {
    if (!insideHole(x, y, -0.06)) return false;
    for (let i = 0; i < comb; i += 1) if (insideComb(this.combs[i], x, y, -0.004)) return false;
    return true;
  }

  populate() {
    const plan = POPULATION[this.detail] || POPULATION.full;
    const r = this.random;
    plan.combs.forEach((count, comb) => {
      for (let i = 0; i < count.workers; i += 1) {
        const [x, y] = this.placeOn(comb);
        this.bee('worker', comb, x, y);
      }
      for (let i = 0; i < count.drones; i += 1) {
        const c = this.combs[comb];
        // Drones keep near the brood, and their own cells.
        let [x, y] = this.placeOn(comb);
        if (r() < 0.5) {
          const d = c.drones;
          const near = [d.x + d.side * 0.03, d.top - 0.05];
          if (insideComb(c, near[0], near[1], 0.015)) [x, y] = [near[0] + (r() - 0.5) * 0.06, near[1] + (r() - 0.5) * 0.06];
          if (!insideComb(c, x, y, 0.01)) [x, y] = this.placeOn(comb);
        }
        this.bee('drone', comb, x, y);
      }
    });
    // The queen, on the brood of the front comb where she is seen.
    const front = this.combs[0];
    this.queen = this.bee('queen', 0, front.brood.x + 0.02, front.brood.y + 0.02, { job: 'walk', timer: 2 });
    const workers = this.bees.filter((bee) => bee.caste === 'worker' && bee.comb === 0);
    // Her retinue.
    this.retinue = workers.slice(0, RETINUE);
    this.retinue.forEach((bee, i) => {
      bee.job = 'attend';
      bee.slot = (2 * Math.PI * i) / RETINUE;
      bee.x = this.queen.x + RETINUE_RADIUS * Math.cos(bee.slot);
      bee.y = this.queen.y + RETINUE_RADIUS * Math.sin(bee.slot);
    });
    // The dancer and those following her.
    this.dancer = workers[RETINUE];
    Object.assign(this.dancer, { job: 'dance', x: DANCE_FLOOR[0], y: DANCE_FLOOR[1], heading: this.dance.angle });
    this.startCircuit(this.dancer);
    this.followers = workers.slice(RETINUE + 1, RETINUE + 1 + FOLLOWERS);
    this.followers.forEach((bee, i) => {
      bee.job = 'follow';
      bee.slot = i;
      bee.x = DANCE_FLOOR[0] + (r() - 0.5) * 0.02;
      bee.y = DANCE_FLOOR[1] - 0.012;
    });
    // Foragers: workers of the front comb who fly out and home again.
    const busy = new Set([...this.retinue, this.dancer, ...this.followers]);
    const rest = workers.filter((bee) => !busy.has(bee));
    for (let i = 0; i < plan.foragers && i < rest.length; i += 1) {
      const bee = rest[rest.length - 1 - i];
      bee.forager = true;
      bee.age = 22 + Math.floor(r() * 18);
      bee.timer = 1 + r() * 10 + i * 0.8;
    }
    // Fanners and builders.
    for (const bee of rest.slice(0, 7)) {
      bee.job = 'fan';
      bee.timer = 8 + r() * 15;
    }
    for (const bee of rest.slice(7, 20)) {
      const c = this.combs[0];
      const y = c.top - c.length * (0.88 + 0.08 * r());
      const w = combHalfWidth(c, y) * 0.8;
      Object.assign(bee, { job: 'build', x: combCentre(c, y) + (r() * 2 - 1) * w, y, timer: 20 + r() * 30, age: 12 + Math.floor(r() * 6) });
      bee.home = [bee.x, bee.y];
    }
    // Chains hanging from the front comb's tip, where it is being built.
    const tip = this.combs[0];
    const tipY = tip.top - tip.length;
    plan.festoon.forEach((count, chain) => {
      const t = (chain + 0.5) / plan.festoon.length;
      const y = tipY + tip.length * 0.06;
      const x = combCentre(tip, y) + (t * 2 - 1) * combHalfWidth(tip, y) * 0.7;
      for (let i = 0; i < count; i += 1) {
        const bee = this.bee('worker', 0, x, y, { job: 'festoon', age: 14 });
        bee.festoon = { chain, link: i, top: [x, y + 0.004, tip.face - 0.006], pose: null, sway: r() * 6 };
      }
    });
  }

  /** Fewer bees, for a slow phone: every other one that is doing nothing in particular. */
  lighten() {
    const keep = new Set([this.queen, ...this.retinue, this.dancer, ...this.followers]);
    let skip = false;
    this.bees = this.bees.filter((bee) => {
      if (keep.has(bee) || bee.forager || bee.festoon || bee.flight || bee.away || bee.job === 'emerge') return true;
      skip = !skip;
      return !skip;
    });
    this.detail = 'lite';
    this.most = this.bees.length;
  }

  // ------------------------------------------------------ steps

  step(dt, { eye = [0, 0, 1.2], unit: metresPerUnit = 1 } = {}) {
    if (this.paused) return;
    let left = Math.min(0.25, Math.max(0, dt));
    while (left > 1e-6) {
      const h = Math.min(1 / 30, left);
      this.time += h;
      this.tick(h, eye, metresPerUnit);
      left -= h;
    }
  }

  tick(dt, eye, metresPerUnit) {
    if (this.search && !this.search.found) {
      this.search.elapsed += dt;
      for (let i = this.search.hints; i < SEARCH_HINTS.length; i += 1) {
        if (this.search.elapsed >= SEARCH_HINTS[i]) {
          this.search.hints = i + 1;
          this.events.push({ type: 'hint', level: i + 1 });
        }
      }
    }
    if (this.time - this.dance.since > 24) {
      // Taken up at the end of the circuit she is on (`danceStep`): changed in
      // the middle of a run, it had her leap across the comb.
      this.nextDance ??= this.newDance();
    }
    this.nextEmerge -= dt;
    if (this.nextEmerge <= 0) {
      this.nextEmerge = 14 + this.random() * 12;
      this.beginEmerging();
    }
    this.nextPipe -= dt;
    if (this.nextPipe <= 0) {
      this.nextPipe = 50 + this.random() * 40;
      this.queen.piping = this.time + PIPING_S;
      this.events.push({ type: 'piping', toots: 3 + Math.floor(this.random() * 4) });
    }
    this.nextDrone -= dt;
    if (this.nextDrone <= 0) {
      this.nextDrone = 45 + this.random() * 35;
      const drones = this.bees.filter((bee) => bee.caste === 'drone' && bee.comb === 0 && !bee.flight && !bee.away);
      if (drones.length > 0 && !this.bees.some((bee) => bee.caste === 'drone' && (bee.flight || bee.away))) this.takeOff(drones[Math.floor(this.random() * drones.length)], 'forage');
    }
    for (const bee of this.bees) {
      if (bee.away) {
        if (this.time >= bee.away.until) this.comeHome(bee);
        continue;
      }
      if (bee.flight) this.fly(bee, dt, eye, metresPerUnit);
      else if (bee.festoon) this.hang(bee);
      else if (bee.caste === 'queen') this.queenStep(bee, dt);
      else this.walkerStep(bee, dt);
    }
    this.keepApart();
  }

  /** A capped cell in view whose bee is grown begins to open, and a new bee comes out of it. */
  beginEmerging() {
    if (this.bees.length > 900) return;
    const comb = this.combs[0];
    for (let tries = 0; tries < 60; tries += 1) {
      const [x, y] = [(this.random() * 2 - 1) * 0.13, -0.2 + this.random() * 0.3];
      if (!this.seenFromAhead(0, x, y)) continue;
      const cell = comb.cellNear(x, y, (c) => c.content === CONTENT.capped && !c.grid.drones, 0.02);
      if (!cell) continue;
      comb.set(cell.grid, cell.col, cell.row, CONTENT.emerging, 0);
      this.emerging = { cell, since: this.time };
      this.events.push({ type: 'emerging', x: cell.x, y: cell.y });
      return;
    }
  }

  /** Steps for a bee on a comb: walking, and whatever job she is at. */
  walkerStep(bee, dt) {
    const comb = this.combs[bee.comb];
    const caste = CASTES[bee.caste];
    bee.timer -= dt;
    bee.wing = Math.max(0, bee.wing - dt * 3);
    let target = null;
    let walk = 0;
    switch (bee.job) {
      case 'attend': {
        const q = this.queen;
        const slot = bee.slot + q.heading * 0.3;
        target = [q.x + RETINUE_RADIUS * Math.cos(slot), q.y + RETINUE_RADIUS * Math.sin(slot)];
        bee.dip = 0;
        bee.facing = Math.atan2(q.x - bee.x, q.y - bee.y);
        break;
      }
      case 'dance':
        this.danceStep(bee, dt);
        return;
      case 'follow': {
        const d = this.dancer;
        const behind = [Math.sin(d.heading), Math.cos(d.heading)];
        const side = (bee.slot - (FOLLOWERS - 1) / 2) * 0.0075;
        target = [d.x - behind[0] * 0.012 + behind[1] * side, d.y - behind[1] * 0.012 - behind[0] * side];
        bee.facing = Math.atan2(d.x - bee.x, d.y - bee.y);
        break;
      }
      case 'emerge': {
        const f = Math.min(1, (this.time - bee.born) / 2.4);
        bee.dip = 1.2 * (1 - f);
        bee.walking = f < 1 ? 0.6 : 0;
        if (f >= 1) {
          bee.job = 'walk';
          bee.timer = 2;
        }
        return;
      }
      case 'fan':
        bee.wing = 1;
        bee.raise = Math.min(1, bee.raise + dt * 2);
        bee.walking = 0;
        if (bee.timer <= 0) this.chooseJob(bee);
        return;
      case 'build':
        bee.walking = 0.25;
        bee.raise = 0;
        bee.heading += Math.sin(this.time * 1.7 + bee.phase) * dt * 0.6;
        if (bee.timer <= 0) {
          bee.timer = 15 + this.random() * 20;
          bee.heading += (this.random() - 0.5) * 1.5;
        }
        return;
      case 'nurse':
      case 'inspect':
      case 'cap':
      case 'unload':
      case 'lay':
        if (bee.cell && Math.hypot(bee.cell.x - bee.x, bee.cell.y - bee.y) > 0.004) {
          target = [bee.cell.x - Math.sin(bee.heading) * 0.0035, bee.cell.y - Math.cos(bee.heading) * 0.0035];
          bee.dip = Math.max(0, bee.dip - dt * 2);
          if (Math.hypot(target[0] - bee.x, target[1] - bee.y) > 0.003) break;
        }
        bee.walking = 0;
        bee.dip += ((bee.job === 'cap' ? 0.3 : bee.job === 'unload' && bee.pollen ? 0.6 : 1) - bee.dip) * Math.min(1, dt * 3);
        bee.raise = bee.job === 'nurse' ? 0.25 + 0.15 * Math.sin(this.time * 5 + bee.phase) : 0;
        if (bee.timer <= 0) this.finishJob(bee);
        return;
      case 'rest':
      case 'groom':
        bee.walking = bee.job === 'groom' ? 0.3 : 0;
        bee.dip = Math.max(0, bee.dip - dt * 2);
        bee.raise = Math.max(0, bee.raise - dt * 2);
        if (bee.timer <= 0) this.chooseJob(bee);
        return;
      default: {
        // Walking: a wander that keeps to the comb and near her own part of it.
        bee.raise = Math.max(0, bee.raise - dt * 2);
        bee.dip = Math.max(0, bee.dip - dt * 2);
        bee.heading += (this.random() - 0.5) * dt * 5;
        const away = Math.hypot(bee.x - bee.home[0], bee.y - bee.home[1]);
        if (away > 0.07) bee.heading = turnTowards(bee.heading, Math.atan2(bee.home[0] - bee.x, bee.home[1] - bee.y), dt * 2);
        if (!insideComb(comb, bee.x, bee.y, 0.014)) bee.heading = turnTowards(bee.heading, Math.atan2(combCentre(comb, bee.y) - bee.x, comb.top - comb.length * 0.55 - bee.y), dt * 4);
        walk = caste.speed * (0.6 + 0.4 * Math.sin(this.time * 0.8 + bee.phase) ** 2);
        if (bee.timer <= 0) {
          if (bee.forager && bee.comb === 0) {
            this.takeOff(bee, bee.age > 26 || this.random() < 0.6 ? 'forage' : 'orient');
            return;
          }
          this.chooseJob(bee);
        }
      }
    }
    if (target) {
      const dx = target[0] - bee.x;
      const dy = target[1] - bee.y;
      const d = Math.hypot(dx, dy);
      const step = Math.min(d, caste.speed * 1.6 * dt);
      if (d > 1e-5) {
        bee.x += (dx / d) * step;
        bee.y += (dy / d) * step;
      }
      bee.walking = Math.min(1, d / 0.004);
      const face = bee.facing ?? Math.atan2(dx, dy);
      bee.heading = turnTowards(bee.heading, d > 0.003 ? Math.atan2(dx, dy) : face, dt * 5);
      return;
    }
    bee.walking = walk > 0 ? 1 : 0;
    bee.x += Math.sin(bee.heading) * walk * dt;
    bee.y += Math.cos(bee.heading) * walk * dt;
  }

  /** What a bee does next, by what is in the cells about her. */
  chooseJob(bee) {
    const comb = this.combs[bee.comb];
    const r = this.random();
    bee.cell = null;
    bee.raise = 0;
    if (bee.caste === 'drone') {
      bee.job = r < 0.45 ? 'rest' : 'walk';
      bee.timer = 4 + this.random() * 10;
      return;
    }
    if (r < 0.32) {
      const cell = comb.cellNear(bee.x, bee.y, (c) => c.content === CONTENT.larva, 0.025);
      if (cell) return this.toCell(bee, 'nurse', cell, 4 + this.random() * 5);
    }
    if (r < 0.5) {
      const cell = comb.cellNear(bee.x, bee.y, (c) => c.content !== CONTENT.honey && c.content !== CONTENT.emerging, 0.02);
      if (cell) return this.toCell(bee, 'inspect', cell, 2 + this.random() * 3);
    }
    if (r < 0.56) {
      const cell = comb.cellNear(bee.x, bee.y, (c) => c.content === CONTENT.nectar && c.level > 235, 0.04);
      if (cell) return this.toCell(bee, 'cap', cell, 6 + this.random() * 4);
    }
    const fanners = this.bees.filter((b) => b.job === 'fan').length;
    if (r < 0.62 && fanners < 7 && bee.comb === 0) {
      bee.job = 'fan';
      bee.timer = 10 + this.random() * 15;
      return;
    }
    if (r < 0.8) {
      bee.job = r < 0.7 ? 'groom' : 'rest';
      bee.timer = 3 + this.random() * 6;
      return;
    }
    bee.job = 'walk';
    bee.timer = 3 + this.random() * 7;
  }

  toCell(bee, job, cell, seconds) {
    bee.job = job;
    bee.cell = cell;
    bee.timer = seconds;
    bee.heading = Math.atan2(cell.x - bee.x, cell.y - bee.y);
  }

  /** A job at a cell done: what it changes in the cell. */
  finishJob(bee) {
    const comb = this.combs[bee.comb];
    const cell = bee.cell && comb.cell(bee.cell.grid, bee.cell.col, bee.cell.row);
    if (cell && bee.job === 'cap' && cell.content === CONTENT.nectar) {
      comb.set(cell.grid, cell.col, cell.row, CONTENT.honey, 255);
      this.counts.capped += 1;
      this.events.push({ type: 'capped', comb: comb.index, x: cell.x, y: cell.y });
    }
    if (cell && bee.job === 'unload') {
      if (bee.pollen) {
        const level = cell.content === CONTENT.pollen ? cell.level + 70 : 90;
        comb.set(cell.grid, cell.col, cell.row, CONTENT.pollen, Math.min(250, level), bee.pollenHue);
        this.counts.packed += 1;
        this.events.push({ type: 'packed', comb: comb.index, x: cell.x, y: cell.y, hue: bee.pollenHue });
      } else {
        const level = cell.content === CONTENT.nectar ? cell.level + 50 : 80;
        comb.set(cell.grid, cell.col, cell.row, CONTENT.nectar, Math.min(250, level));
        this.counts.stored += 1;
        this.events.push({ type: 'stored', comb: comb.index, x: cell.x, y: cell.y });
      }
      bee.pollen = 0;
      bee.timer = 6 + this.random() * 10;
    }
    bee.cell = null;
    bee.dip = Math.max(0, bee.dip);
    if (bee.forager) {
      bee.job = 'walk';
      bee.timer = Math.max(bee.timer, 4 + this.random() * 8);
      return;
    }
    this.chooseJob(bee);
  }

  // ------------------------------------------------------ the queen

  queenStep(queen, dt) {
    const comb = this.combs[0];
    queen.timer -= dt;
    if (queen.goal) {
      // Up to the cell she has chosen, at her own pace.
      const [x, y, heading] = queen.goal;
      const left = Math.hypot(x - queen.x, y - queen.y);
      const pace = CASTES.queen.speed * dt;
      queen.walking = 0.7;
      queen.heading = turnTowards(queen.heading, heading, dt * 4);
      queen.x += (x - queen.x) * Math.min(1, pace / Math.max(left, 1e-9));
      queen.y += (y - queen.y) * Math.min(1, pace / Math.max(left, 1e-9));
      if (left <= pace) queen.goal = null;
      queen.timer = 1.6; // for looking into it, once she is there
      return;
    }
    if (queen.job === 'inspect' || queen.job === 'turn' || queen.job === 'lay') {
      queen.walking = queen.job === 'turn' ? 0.7 : 0;
      if (queen.job === 'inspect') queen.dip += (0.9 - queen.dip) * Math.min(1, dt * 3);
      if (queen.job === 'turn') {
        queen.dip = Math.max(0, queen.dip - dt * 2);
        queen.heading = turnTowards(queen.heading, queen.turnTo, dt * 2.4);
        // She turns round about the cell, so that her abdomen comes over it.
        const back = [Math.sin(queen.heading), Math.cos(queen.heading)];
        queen.x += ((queen.cell.x + back[0] * 0.007) - queen.x) * Math.min(1, dt * 3);
        queen.y += ((queen.cell.y + back[1] * 0.007) - queen.y) * Math.min(1, dt * 3);
      }
      if (queen.job === 'lay') queen.dip += (-1 - queen.dip) * Math.min(1, dt * 2.5);
      if (queen.timer > 0) return;
      if (queen.job === 'inspect') {
        queen.job = 'turn';
        queen.turnTo = wrap(queen.heading + Math.PI);
        queen.timer = 1.1;
        return;
      }
      if (queen.job === 'turn') {
        queen.job = 'lay';
        queen.timer = 2.4;
        return;
      }
      const cell = comb.cell(queen.cell.grid, queen.cell.col, queen.cell.row);
      if (cell.content === CONTENT.empty) {
        comb.set(cell.grid, cell.col, cell.row, CONTENT.egg, 0);
        this.counts.laid += 1;
        this.events.push({ type: 'laid', x: cell.x, y: cell.y });
      }
      queen.job = 'walk';
      queen.cell = null;
      queen.timer = 4 + this.random() * 5;
      return;
    }
    queen.dip += (0 - queen.dip) * Math.min(1, dt * 2);
    queen.heading += (this.random() - 0.5) * dt * 2.5;
    // She keeps to the brood, where she is seen through the hole.
    const b = comb.brood;
    const outside = broodDistance(comb, queen.x, queen.y) > 0.8 || !this.seenFromAhead(0, queen.x, queen.y);
    if (outside) queen.heading = turnTowards(queen.heading, Math.atan2(b.x - queen.x, b.y - queen.y), dt * 2.5);
    const walk = CASTES.queen.speed * (0.5 + 0.5 * Math.sin(this.time * 0.6 + queen.phase) ** 2);
    queen.walking = 0.7;
    queen.x += Math.sin(queen.heading) * walk * dt;
    queen.y += Math.cos(queen.heading) * walk * dt;
    if (queen.timer <= 0) {
      const cell = comb.cellNear(queen.x, queen.y, (c) => c.content === CONTENT.empty && !c.grid.drones && broodDistance(comb, c.x, c.y) < 1, 0.02);
      if (cell) {
        queen.job = 'inspect';
        queen.cell = cell;
        const heading = Math.atan2(cell.x - queen.x, cell.y - queen.y);
        queen.goal = [cell.x - Math.sin(heading) * 0.0072, cell.y - Math.cos(heading) * 0.0072, heading];
      } else {
        queen.timer = 2 + this.random() * 3;
      }
    }
  }

  // ------------------------------------------------------ the dance

  startCircuit(bee) {
    bee.circuit = { at: [bee.x, bee.y], start: this.time, side: bee.circuit ? -bee.circuit.side : 1 };
  }

  /** The waggle run, straight at the dance's angle from up, then round to its start on alternate sides. */
  danceStep(bee, dt) {
    const run = waggleSeconds(this.dance.metres);
    const loop = 1.3;
    const c = bee.circuit;
    const t = this.time - c.start;
    const speed = 0.011;
    const angle = this.dance.angle;
    const along = [Math.sin(angle), Math.cos(angle)];
    const runLength = run * speed;
    bee.dip = 0;
    bee.walking = 1;
    bee.raise = 0;
    if (t < run) {
      bee.waggle = 1;
      bee.wing = 0.35;
      const wobble = 0.0012 * Math.sin(this.time * 2 * Math.PI * 13);
      bee.x = c.at[0] + along[0] * speed * t + along[1] * wobble;
      bee.y = c.at[1] + along[1] * speed * t - along[0] * wobble;
      bee.heading = turnTowards(bee.heading, angle, dt * 12);
      return;
    }
    bee.waggle = 0;
    bee.wing = 0;
    if (t < run + loop) {
      // Round a half circle back to the start, beside the run.
      const f = (t - run) / loop;
      const end = [c.at[0] + along[0] * runLength, c.at[1] + along[1] * runLength];
      const mid = [(c.at[0] + end[0]) / 2, (c.at[1] + end[1]) / 2];
      const across = [along[1] * c.side, -along[0] * c.side];
      const radius = runLength / 2;
      const a = Math.PI * f;
      bee.x = mid[0] + along[0] * radius * Math.cos(a) + across[0] * radius * 0.9 * Math.sin(a);
      bee.y = mid[1] + along[1] * radius * Math.cos(a) + across[1] * radius * 0.9 * Math.sin(a);
      bee.heading = Math.atan2(-along[0] * Math.sin(a) + across[0] * 0.9 * Math.cos(a), -along[1] * Math.sin(a) + across[1] * 0.9 * Math.cos(a));
      return;
    }
    bee.x = c.at[0];
    bee.y = c.at[1];
    if (this.nextDance) {
      this.dance = { ...this.nextDance, since: this.time };
      this.nextDance = null;
      this.counts.dances += 1;
      this.events.push({ type: 'dance', dance: { ...this.dance } });
    }
    this.startCircuit(bee);
  }

  // ------------------------------------------------------ flying

  /** A bee leaves the comb by the hole, to forage far off or to learn where home is. */
  takeOff(bee, kind) {
    const comb = this.combs[bee.comb];
    const r = this.random;
    const start = [bee.x, bee.y, comb.face + 0.003];
    const exit = this.holePoint(bee.x, bee.y);
    const points = [start, add(start, [0, 0.004, 0.012]), [exit[0], exit[1], -0.012], [exit[0] * 0.8, exit[1] * 0.8 + 0.03, 0.1]];
    if (kind === 'orient') {
      const side = r() < 0.5 ? 1 : -1;
      const reach = [0.25, 0.42, 0.62, 0.48, 0.32];
      reach.forEach((d, i) => {
        const s = i % 2 === 0 ? side : -side;
        points.push([s * (0.2 + d * 0.6), (r() - 0.4) * 0.25, d]);
      });
      const back = this.holePoint(bee.x, bee.y);
      points.push([back[0] * 0.8, back[1] * 0.8, 0.12]);
      const land = this.landing(0);
      points.push([back[0], back[1], -0.012], add(land, [0, -0.004, 0.012]), land);
    } else {
      const a = (r() * 2 - 1) * 0.9;
      const e = -0.15 + r() * 0.55;
      const bend = [(r() * 2 - 1) * 0.45, (r() - 0.3) * 0.3, 0.55 + r() * 0.3];
      points.push(bend, [FAR * Math.sin(a) * Math.cos(e), FAR * Math.sin(e), FAR * Math.cos(a) * Math.cos(e)]);
    }
    bee.flight = { kind, path: new Path(points), s: 0, avoid: [0, 0, 0], pose: null, last: null, bank: 0 };
    bee.job = 'fly';
    bee.wing = 1;
    bee.walking = 0;
    bee.dip = 0;
    bee.raise = 0;
    this.counts.out += 1;
    this.events.push({ type: 'out', id: bee.id, kind, caste: bee.caste });
    this.placeFlight(bee, 0, [0, 0, 1.2], 1);
  }

  /** A point within the hole, near where a bee is on the comb. */
  holePoint(x, y) {
    let px = Math.max(-HOLE.rx * 0.55, Math.min(HOLE.rx * 0.55, x * 0.7));
    let py = Math.max(-HOLE.ry * 0.55, Math.min(HOLE.ry * 0.4, y * 0.7));
    if (!insideHole(px, py, -0.35)) [px, py] = [0, -0.04];
    return [px, py];
  }

  /** Where a forager lands coming home: low on the front comb, in view. */
  landing(comb) {
    const [x, y] = this.placeOn(comb, 1, 0.02);
    const c = this.combs[comb];
    return [x, Math.min(y, 0.05), c.face + 0.003];
  }

  /** Away out of sight, until she comes home. */
  goAway(bee) {
    bee.flight = null;
    bee.away = { until: this.time + AWAY_S[0] + this.random() * (AWAY_S[1] - AWAY_S[0]) * (bee.caste === 'drone' ? 2 : 1) };
  }

  /** Home from far off, with pollen or nectar. */
  comeHome(bee) {
    const r = this.random;
    const a = (r() * 2 - 1) * 0.9;
    const e = -0.1 + r() * 0.5;
    const far = [FAR * Math.sin(a) * Math.cos(e), FAR * Math.sin(e), FAR * Math.cos(a) * Math.cos(e)];
    const land = this.landing(0);
    const into = this.holePoint(land[0], land[1]);
    const bend = [(r() * 2 - 1) * 0.4, (r() - 0.3) * 0.25, 0.5 + r() * 0.3];
    const points = [far, bend, [into[0] * 0.8, into[1] * 0.8, 0.12], [into[0], into[1], -0.012], add(land, [0, -0.004, 0.012]), land];
    bee.away = null;
    if (bee.caste === 'worker') {
      bee.pollen = r() < 0.7 ? 1 : 0;
      bee.pollenHue = Math.floor(r() * POLLEN.length);
    }
    bee.flight = { kind: 'return', path: new Path(points), s: 0, avoid: [0, 0, 0], pose: null, last: null, bank: 0 };
    bee.comb = 0;
    this.events.push({ type: 'back', id: bee.id, caste: bee.caste, pollen: bee.pollen });
    this.placeFlight(bee, 0, [0, 0, 1.2], 1);
  }

  /** Flying on along her path: slower near the hole, keeping her distance from the eye. */
  fly(bee, dt, eye, metresPerUnit) {
    const f = bee.flight;
    const here = f.pose ? f.pose.position : f.path.at(f.s).position;
    const fromHole = Math.hypot(here[0], here[1], Math.max(0, here[2]));
    const fast = f.kind === 'orient' ? 0.32 : bee.caste === 'drone' ? 1.1 : 0.85;
    const speed = 0.16 + (fast - 0.16) * smooth((fromHole - 0.06) / 0.5);
    f.s += speed * dt;
    this.placeFlight(bee, dt, eye, metresPerUnit);
    if (f.s < f.path.length) return;
    if (f.kind === 'forage') {
      this.goAway(bee);
      return;
    }
    // Landed: on the comb again.
    const end = f.path.samples[f.path.samples.length - 1];
    bee.flight = null;
    bee.comb = 0;
    bee.x = end[0];
    bee.y = end[1];
    bee.wing = 1;
    bee.home = [bee.x, bee.y];
    this.counts.home += 1;
    this.events.push({ type: 'landed', id: bee.id, caste: bee.caste, pollen: bee.pollen });
    if (bee.caste === 'drone') {
      bee.job = 'rest';
      bee.timer = 6;
      return;
    }
    const comb = this.combs[0];
    const cell = bee.pollen
      ? comb.cellNear(bee.x, bee.y, (c) => !c.grid.drones && (c.content === CONTENT.empty || (c.content === CONTENT.pollen && c.level < 200)) && broodDistance(comb, c.x, c.y) > 0.95, 0.09)
      : comb.cellNear(bee.x, bee.y, (c) => !c.grid.drones && (c.content === CONTENT.empty || (c.content === CONTENT.nectar && c.level < 220)) && broodDistance(comb, c.x, c.y) > 1, 0.12);
    if (cell) this.toCell(bee, 'unload', cell, 3);
    else {
      bee.job = 'walk';
      bee.pollen = 0;
      bee.timer = 5 + this.random() * 8;
    }
    if (bee.forager && bee.job === 'walk') bee.timer = Math.max(bee.timer, 5);
  }

  /** Where a flying bee is drawn: along her path, out of the eye's way, banked into her turns. */
  placeFlight(bee, dt, eye, metresPerUnit) {
    const f = bee.flight;
    const { position, tangent } = f.path.at(f.s);
    // Kept out of the eye's way, the offset eased in and out.
    const keep = KEEP_FROM_EYE / Math.max(1e-6, metresPerUnit);
    const off = sub(position, eye);
    const d = length(off);
    let want = [0, 0, 0];
    if (d < keep && position[2] > 0) want = sub(add(eye, scale(unit(off.every((v) => v === 0) ? [0, 0, 1] : off), keep)), position);
    f.avoid = mix(f.avoid, want, Math.min(1, dt * 8 || 1));
    const at = add(position, f.avoid);
    // Facing along the path; on an orientation flight, facing home while out in front of it.
    let forward = tangent;
    const hovering = f.kind === 'orient' && f.s > 0.15 && f.s < f.path.length - 0.18;
    if (hovering) forward = unit([-at[0], -at[1] * 0.3, -at[2]]);
    if (length(forward) < 0.5) forward = [0, 0, 1];
    // Up: the hive's up, or out of the comb near it, banked by the turn.
    const nearComb = Math.min(f.s, f.path.length - f.s);
    const onComb = 1 - smooth(nearComb / 0.03);
    let up = mix([0, 1, 0], [0, 0, 1], onComb);
    if (f.last) {
      const turn = cross(f.last, forward);
      f.bank += (Math.max(-0.6, Math.min(0.6, -turn[1] / Math.max(1e-3, dt) * 0.15)) - f.bank) * Math.min(1, dt * 4);
    }
    f.last = forward;
    const right = unit(cross(forward, up));
    up = unit(cross(right, forward));
    up = unit(add(scale(up, Math.cos(f.bank)), scale(right, Math.sin(f.bank))));
    // Far out in the room she grows smaller to nothing, as if gone.
    const size = smooth((FAR - length(at)) / 0.4);
    f.pose = { position: at, forward, up, size };
  }

  // ------------------------------------------------------ the chains

  hang(bee) {
    const h = bee.festoon;
    bee.wing = 0;
    bee.walking = 0.15;
    const sway = 0.003 * Math.sin(this.time * 0.9 + h.sway + h.link * 0.4);
    const position = [h.top[0] + sway * h.link * 0.4, h.top[1] - 0.009 * (h.link + 0.5), h.top[2] + 0.002 * Math.sin(this.time * 0.7 + h.link)];
    h.pose = { position, forward: [0, 1, 0], up: [0, 0, 1], size: 1 };
  }

  // ------------------------------------------------------ keeping apart

  /** Bees on a comb push one another apart, as bees on a crowded comb do. */
  keepApart() {
    const cells = new Map();
    const size = 0.012;
    // (A whole number for each square: named by a string, this took most of a step.)
    const square = (comb, x, y) => (comb * 1024 + x + 512) * 1024 + y + 512;
    for (const bee of this.bees) {
      if (bee.flight || bee.away || bee.festoon) continue;
      const key = square(bee.comb, Math.floor(bee.x / size), Math.floor(bee.y / size));
      let list = cells.get(key);
      if (!list) cells.set(key, (list = []));
      list.push(bee);
    }
    for (const bee of this.bees) {
      if (bee.flight || bee.away || bee.festoon) continue;
      const gx = Math.floor(bee.x / size);
      const gy = Math.floor(bee.y / size);
      const reach = CASTES[bee.caste].length * 0.62;
      for (let i = -1; i <= 1; i += 1) {
        for (let j = -1; j <= 1; j += 1) {
          const list = cells.get(square(bee.comb, gx + i, gy + j));
          if (!list) continue;
          for (const other of list) {
            if (other.id <= bee.id) continue;
            const dx = other.x - bee.x;
            const dy = other.y - bee.y;
            const apart = Math.max(reach, CASTES[other.caste].length * 0.62);
            const d2 = dx * dx + dy * dy;
            if (d2 >= apart * apart || d2 < 1e-12) continue;
            const d = Math.sqrt(d2);
            const push = (apart - d) * 0.25;
            // The queen, a dancer and a bee at a cell hold their ground.
            const fixed = (b) => b.caste === 'queen' || b.job === 'dance' || b.job === 'emerge' || (b.cell && b.dip > 0.4);
            const [mb, mo] = fixed(bee) ? [0, 1] : fixed(other) ? [1, 0] : [0.5, 0.5];
            bee.x -= (dx / d) * push * mb * 2;
            bee.y -= (dy / d) * push * mb * 2;
            other.x += (dx / d) * push * mo * 2;
            other.y += (dy / d) * push * mo * 2;
          }
        }
      }
    }
    // A cell opening: its bee comes out once its cap is chewed away.
    if (this.emerging) {
      const { cell, since } = this.emerging;
      const comb = this.combs[0];
      const progress = Math.min(1, (this.time - since) / 7);
      comb.set(cell.grid, cell.col, cell.row, CONTENT.emerging, progress * 255);
      if (progress >= 1) {
        comb.set(cell.grid, cell.col, cell.row, CONTENT.empty, 0);
        const bee = this.bee('worker', 0, cell.x, cell.y, { job: 'emerge', age: 0, heading: Math.PI + (this.random() - 0.5), born: this.time, dip: 1.2 });
        bee.home = [cell.x, cell.y];
        this.emerging = null;
        this.counts.emerged += 1;
        this.makeRoom();
        this.events.push({ type: 'emerged', id: bee.id, x: cell.x, y: cell.y });
      }
    }
  }

  // ------------------------------------------------------ seeing and choosing

  /**
   * A colony keeps its number: for one come out of her cell, one on the
   * combs behind, as far from the hole as any, is let go, out of sight.
   */
  makeRoom() {
    if (this.bees.length <= this.most) return;
    const plain = this.bees.filter((bee) => bee.caste === 'worker' && bee.comb > 0
      && !bee.forager && !bee.festoon && !bee.flight && !bee.away);
    if (plain.length === 0) return;
    const gone = plain.reduce((far, bee) => (Math.hypot(bee.x, bee.y) > Math.hypot(far.x, far.y) ? bee : far));
    this.bees = this.bees.filter((bee) => bee !== gone);
  }

  /** Every bee's pose, where she is drawn. */
  pose(bee) {
    return beePose(bee, this.combs);
  }

  /**
   * Whether a point of the hive is seen from `eye` (both in the hive's
   * axes): in the room, or through the hole and past the combs in front.
   */
  seen(point, eye) {
    if (point[2] >= 0) return true;
    if (eye[2] <= 0) return false;
    const d = sub(point, eye);
    const at = (z) => add(eye, scale(d, (z - eye[2]) / d[2]));
    const face = at(0);
    if (!insideHole(face[0], face[1])) return false;
    for (const comb of this.combs) {
      if (comb.face <= point[2] + 0.001) continue;
      const p = at(comb.face);
      if (insideComb(comb, p[0], p[1], -0.002)) return false;
    }
    return true;
  }

  /**
   * The bee a line of sight points at (`origin` and `direction` in the
   * hive's axes): the one nearest the line, within `within` radians of it
   * (and a little more than her own size), and seen; or null.
   */
  pick(origin, direction, within = 0.035) {
    const dir = unit(direction);
    let best = null;
    let bestScore = Infinity;
    for (const bee of this.bees) {
      if (bee.away) continue;
      const pose = this.pose(bee);
      if (!pose || pose.size < 0.2) continue;
      const to = sub(pose.position, origin);
      const along = dot(to, dir);
      if (along <= 0.02) continue;
      const off = length(sub(to, scale(dir, along)));
      const reach = Math.max(CASTES[bee.caste].length * 0.7, along * within);
      if (off > reach || !this.seen(pose.position, origin)) continue;
      // The queen counts a little nearer than she is: in a crowd, the one sought.
      const score = off / reach + along * 0.02 - (bee.caste === 'queen' ? 0.15 : 0);
      if (score < bestScore) {
        best = { bee, distance: along, off };
        bestScore = score;
      }
    }
    return best;
  }

  /** The cell a line of sight meets, on the first comb it reaches through the hole; or null. */
  cellAlong(origin, direction) {
    const d = unit(direction);
    if (origin[2] <= 0 || d[2] >= 0) return null;
    const at = (z) => add(origin, scale(d, (z - origin[2]) / d[2]));
    const face = at(0);
    if (!insideHole(face[0], face[1])) return null;
    for (const comb of this.combs) {
      const p = at(comb.face);
      if (!insideComb(comb, p[0], p[1], 0.002)) continue;
      const cell = comb.cellAt(p[0], p[1]);
      return cell && cell.depth > 0 ? { comb: comb.index, point: p, cell } : null;
    }
    return null;
  }

  /** Every bee of a kind. */
  of(caste) {
    return this.bees.filter((bee) => bee.caste === caste);
  }

  byId(id) {
    return this.bees.find((bee) => bee.id === id) || null;
  }

  // ------------------------------------------------------ finding the queen

  /** A round of finding the queen begins: she is somewhere new on the front comb, where she can be seen. */
  startSearch() {
    const queen = this.queen;
    const comb = this.combs[0];
    for (let tries = 0; tries < 200; tries += 1) {
      const x = comb.brood.x + (this.random() * 2 - 1) * comb.brood.rx * 0.8;
      const y = comb.brood.y + (this.random() * 2 - 1) * comb.brood.ry * 0.75;
      if (!this.seenFromAhead(0, x, y) || !insideHole(x, y, -0.25) || Math.hypot(x - queen.x, y - queen.y) < 0.05) continue;
      Object.assign(queen, { x, y, job: 'walk', cell: null, dip: 0, timer: 3, heading: this.random() * Math.PI * 2 });
      break;
    }
    for (const bee of this.retinue) {
      bee.x = queen.x + RETINUE_RADIUS * Math.cos(bee.slot);
      bee.y = queen.y + RETINUE_RADIUS * Math.sin(bee.slot);
    }
    this.search = { elapsed: 0, hints: 0, found: false, tries: 0 };
    this.events.push({ type: 'search' });
  }

  stopSearch() {
    this.search = null;
  }

  /** A bee chosen during the round: whether she is the queen. */
  chosen(bee) {
    if (!this.search || this.search.found) return null;
    this.search.tries += 1;
    if (bee.caste === 'queen') {
      this.search.found = true;
      const seconds = this.search.elapsed;
      this.events.push({ type: 'found', seconds, tries: this.search.tries });
      return { found: true, seconds };
    }
    this.events.push({ type: 'notQueen', caste: bee.caste });
    return { found: false, caste: bee.caste };
  }

  /** What has happened since this was last asked. */
  take() {
    const events = this.events;
    this.events = [];
    return events;
  }

  state() {
    const on = this.bees.filter((bee) => !bee.flight && !bee.away);
    const flying = this.bees.filter((bee) => bee.flight);
    const outside = flying.filter((bee) => bee.flight.pose && bee.flight.pose.position[2] > 0);
    return {
      time: this.time,
      detail: this.detail,
      bees: this.bees.length,
      workers: this.bees.filter((bee) => bee.caste === 'worker').length,
      drones: this.bees.filter((bee) => bee.caste === 'drone').length,
      queens: this.bees.filter((bee) => bee.caste === 'queen').length,
      onCombs: on.length,
      flying: flying.length,
      outside: outside.length,
      away: this.bees.filter((bee) => bee.away).length,
      withPollen: flying.filter((bee) => bee.pollen).length,
      queen: { id: this.queen.id, x: this.queen.x, y: this.queen.y, job: this.queen.job, piping: Boolean(this.queen.piping && this.time < this.queen.piping), position: this.pose(this.queen).position },
      dancer: { id: this.dancer.id, job: this.dancer.job, angle: this.dance.angle, metres: this.dance.metres, waggle: this.dancer.waggle, words: danceWords(this.dance) },
      retinue: this.retinue.map((bee) => bee.id),
      followers: this.followers.map((bee) => bee.id),
      counts: { ...this.counts },
      search: this.search && { ...this.search },
      emerging: Boolean(this.emerging),
    };
  }
}

/** Turn an angle towards another, by no more than `most`. */
function turnTowards(from, to, most) {
  const d = wrap(to - from);
  return from + Math.max(-most, Math.min(most, d));
}

// ------------------------------------------------------------ what is in a cell

/** What is in a cell, in words: a title, a sentence, and something true of it. */
export function cellWords(cell) {
  const drone = cell.grid.drones;
  const kind = drone ? 'drone' : 'worker';
  const days = (share, from, span) => Math.max(1, Math.round(from + share * span));
  const level = cell.level / 255;
  const size = drone
    ? 'A drone cell: 6.4 mm across, against a worker cell\'s 5.4. The workers build the bigger cells, and the queen lays an unfertilised egg in each.'
    : 'A worker cell, 5.4 mm across. Six walls of wax, each a tenth of a millimetre thin, tipped slightly up so that nothing runs out.';
  switch (cell.content) {
    case CONTENT.egg:
      return { title: 'An egg', words: `Laid ${days(level, 0, 2)} day${days(level, 0, 2) > 1 ? 's' : ''} ago, standing on end at the bottom of the cell. It hatches on the third day.`, fact: drone ? 'Unfertilised, so it will be a drone.' : 'The queen checks each cell is clean before she lays in it.', extra: size };
    case CONTENT.larva: {
      const d = larvaDays(cell);
      return { title: `A ${kind === 'drone' ? 'drone' : 'worker'} larva, ${d} day${d > 1 ? 's' : ''} old`, words: 'Nurse bees feed it many times an hour: royal jelly for its first days, then pollen and honey.', fact: 'A larva grows about 1,500 times heavier in six days.', extra: size };
    }
    case CONTENT.capped:
      return { title: drone ? 'Capped drone brood' : 'Capped brood', words: drone ? 'A drone pupa in its cocoon, under a domed cap of wax. He comes out on the 24th day after the egg was laid.' : 'A pupa in its cocoon under a wax cap, turning into a bee. She comes out 12 days after the cell was capped.', fact: 'The caps are wax and pollen, porous so that the pupa can breathe.', extra: size };
    case CONTENT.emerging:
      return { title: 'A bee coming out', words: 'A new bee chewing her way out through her wax cap.', fact: 'Her first jobs will be cleaning cells, then nursing larvae.', extra: size };
    case CONTENT.nectar:
      return { title: 'Nectar', words: 'Nectar being made into honey. Workers add enzymes, and fan their wings over it until it is about 18% water.', fact: 'Fresh nectar can be 70 to 80% water.', extra: size };
    case CONTENT.honey:
      return { title: 'Honey', words: 'Ripe honey, sealed under a cap of wax to keep.', fact: 'Sealed honey keeps for years: it is too sweet and dry for anything to grow in it.', extra: size };
    case CONTENT.pollen:
      return { title: 'Pollen', words: 'Packed in by foragers, a load at a time, each colour from a different kind of flower.', fact: 'Stored pollen, called bee bread, is the colony\'s protein, fed to the larvae.', extra: size };
    default:
      return { title: 'An empty cell', words: 'Cleaned and polished by young workers, ready for an egg or for nectar.', fact: 'Comb is made of wax from glands under a worker\'s abdomen.', extra: size };
  }
}

// ------------------------------------------------------------ the quickest find

/** The quickest the queen has been found, kept on the device. */
export class QueenRecords {
  constructor(storage = null) {
    this.storage = storage;
    this.best = null;
    this.found = 0;
    this.day = null;
    this.read();
  }

  read() {
    if (!this.storage) return;
    try {
      const kept = JSON.parse(this.storage.getItem(BEST_KEY) || 'null');
      if (!kept || typeof kept !== 'object') return;
      const best = Number(kept.best);
      this.best = Number.isFinite(best) && best > 0 ? best : null;
      const found = Math.floor(Number(kept.found));
      this.found = found > 0 ? found : 0;
      this.day = typeof kept.day === 'string' ? kept.day : null;
    } catch {
      this.best = null;
      this.found = 0;
    }
  }

  write() {
    if (!this.storage) return;
    try {
      this.storage.setItem(BEST_KEY, JSON.stringify({ version: 1, best: this.best, found: this.found, day: this.day }));
    } catch {
      // A full or refused store: the record lasts this visit.
    }
  }

  /** The queen found in `seconds`: whether it is the quickest yet. */
  note(seconds, when = new Date()) {
    const previous = this.best;
    this.found += 1;
    const record = previous === null || seconds < previous;
    if (record) {
      this.best = Math.round(seconds * 10) / 10;
      this.day = `${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, '0')}-${String(when.getDate()).padStart(2, '0')}`;
    }
    this.write();
    return { record, previous, best: this.best };
  }
}

/** Seconds in words: "12.4 s", or "1 min 05 s". */
export function secondsWords(seconds) {
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  const m = Math.floor(seconds / 60);
  return `${m} min ${String(Math.floor(seconds - m * 60)).padStart(2, '0')} s`;
}
