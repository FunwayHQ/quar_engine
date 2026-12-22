/**
 * Quaylight's plan: a small city of canals, about 1:200, worked out once as
 * the page opens. Where the water's edge is, the bridges, the squares, the
 * houses, the landing stages, how high the ground lies, and where a person can
 * walk. No Three.js: Node can draw it.
 *
 * The city's axes: metres, the origin at its middle on what it stands on, x to
 * the right, y up, z towards the person who put it down.
 */

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Numbers that come out the same from the same seed. */
export function seeded(seed) {
  let s = (Math.floor(seed) * 48271 + 11) % 2147483647 || 1;
  return () => {
    s = (s * 48271) % 2147483647;
    return s / 2147483647;
  };
}

/**
 * The block the city stands on: half its width and depth, and its heights over
 * the table: the canals' bed, the water at its usual level, the quays, how far
 * the ground rises inland, and how far a high water comes up.
 */
export const CITY = { x: 0.5, z: 0.4, bed: 0.012, water: 0.044, quay: 0.0515, rise: 0.0085, tide: 0.009 };

/** The canals: the line down the middle of each, and half its width. */
export const CANALS = [
  { id: 'grand', name: 'the Grand Canal', half: 0.058, line: [[-0.66, 0.1], [-0.5, 0.115], [-0.36, 0.13], [-0.21, 0.07], [-0.07, -0.055], [0.08, -0.095], [0.21, -0.015], [0.31, 0.12], [0.42, 0.235], [0.66, 0.31]] },
  { id: 'scaletta', name: 'Little Stair Canal', half: 0.0235, line: [[-0.355, 0.115], [-0.345, -0.02], [-0.27, -0.13], [-0.225, -0.25], [-0.25, -0.56]] },
  { id: 'lanterna', name: 'Lantern Canal', half: 0.0225, line: [[0.07, -0.09], [0.055, -0.2], [0.115, -0.3], [0.1, -0.56]] },
  { id: 'fornace', name: 'Ovens Canal', half: 0.0235, line: [[-0.215, 0.07], [-0.2, 0.17], [-0.11, 0.245], [0.02, 0.215], [0.13, 0.24], [0.2, 0.3], [0.33, 0.31]] },
  { id: 'gatto', name: "Cat's Canal", half: 0.0215, line: [[-0.115, 0.24], [-0.135, 0.32], [-0.12, 0.56]] },
  { id: 'vetro', name: 'Glass Canal', half: 0.0225, line: [[0.235, 0.0], [0.33, -0.075], [0.35, -0.17], [0.44, -0.225], [0.66, -0.215]] },
  { id: 'nebbia', name: 'Fog Canal', half: 0.02, line: [[-0.33, -0.05], [-0.43, -0.09], [-0.66, -0.075]] },
  { id: 'sale', name: 'Salt Canal', half: 0.021, line: [[0.11, -0.29], [0.22, -0.245], [0.345, -0.16]] },
];

/** Open water where the Grand Canal meets the lagoon: `[x, z, radius]`. */
export const BASIN = [[0.45, 0.36, 0.17], [0.36, 0.42, 0.12]];

/** A smooth line through points, `per` steps to each stretch. */
export function smoothLine(points, per = 10) {
  const out = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const b = points[i];
    const c = points[i + 1];
    const a = points[i - 1] ?? [2 * b[0] - c[0], 2 * b[1] - c[1]];
    const d = points[i + 2] ?? [2 * c[0] - b[0], 2 * c[1] - b[1]];
    for (let k = 0; k < per; k += 1) {
      const t = k / per;
      out.push([0, 1].map((n) => 0.5 * (2 * b[n] + (c[n] - a[n]) * t + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t * t + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t * t * t)));
    }
  }
  out.push([...points[points.length - 1]]);
  return out;
}

/** A line with the distance along it: `at(s)` a place and its way (0 is +z, a quarter turn +x), `nearest(x, z)` how far along and off it a place is. */
export class Course {
  constructor(line) {
    this.line = line;
    this.s = [0];
    for (let i = 1; i < line.length; i += 1) this.s.push(this.s[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
    this.long = this.s[this.s.length - 1];
  }

  at(s) {
    const { line } = this;
    const v = clamp(s, 0, this.long);
    let lo = 0;
    let hi = line.length - 2;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (this.s[m] <= v) lo = m;
      else hi = m - 1;
    }
    const [a, b] = [line[lo], line[lo + 1]];
    const t = (v - this.s[lo]) / (this.s[lo + 1] - this.s[lo] || 1);
    return { x: lerp(a[0], b[0], t), z: lerp(a[1], b[1], t), way: Math.atan2(b[0] - a[0], b[1] - a[1]) };
  }

  nearest(x, z) {
    let best = { off: Infinity, s: 0 };
    for (let i = 1; i < this.line.length; i += 1) {
      const a = this.line[i - 1];
      const b = this.line[i];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1));
      const off = Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
      if (off < best.off) best = { off, s: lerp(this.s[i - 1], this.s[i], t) };
    }
    return best;
  }
}

/** Every canal as a course, with its `id`, `name` and `half`. */
export const COURSES = CANALS.map(({ id, name, half, line }) => Object.assign(new Course(smoothLine(line)), { id, name, half }));
export const courseOf = (id) => COURSES.find((course) => course.id === id);

/** The smaller of two, rounded off where they meet. */
const roundMin = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (h * h * h * k) / 6;
};

/** Beyond this from any water, how far it is no longer matters. */
const INLAND = 0.14;

/**
 * How far every place is from the water's edge, on a grid read between its
 * points: under 0 on the water, over 0 on land (metres; exact near an edge).
 */
export class Shore {
  constructor({ cell = 0.004, margin = 0.14 } = {}) {
    this.cell = cell;
    this.x0 = -CITY.x - margin;
    this.z0 = -CITY.z - margin;
    this.nx = Math.round((2 * (CITY.x + margin)) / cell) + 1;
    this.nz = Math.round((2 * (CITY.z + margin)) / cell) + 1;
    const { nx, nz } = this;
    this.d = new Float32Array(nx * nz).fill(INLAND);
    const one = new Float32Array(nx * nz);
    for (const { line, half } of COURSES) {
      one.fill(INLAND + half);
      for (let k = 1; k < line.length; k += 1) {
        const a = line[k - 1];
        const b = line[k];
        const dx = b[0] - a[0];
        const dz = b[1] - a[1];
        const long = dx * dx + dz * dz || 1;
        const far = INLAND + half;
        const from = (v, w, start, most) => [clamp(Math.floor((Math.min(v, w) - far - start) / cell), 0, most), clamp(Math.ceil((Math.max(v, w) + far - start) / cell), 0, most)];
        const [i0, i1] = from(a[0], b[0], this.x0, nx - 1);
        const [j0, j1] = from(a[1], b[1], this.z0, nz - 1);
        for (let j = j0; j <= j1; j += 1) {
          const ez = this.z0 + j * cell - a[1];
          for (let i = i0; i <= i1; i += 1) {
            const ex = this.x0 + i * cell - a[0];
            const t = clamp((ex * dx + ez * dz) / long);
            const off = Math.hypot(ex - dx * t, ez - dz * t);
            const o = j * nx + i;
            if (off < one[o]) one[o] = off;
          }
        }
      }
      for (let o = 0; o < one.length; o += 1) this.d[o] = roundMin(this.d[o], one[o] - half, 0.022);
    }
    for (const [x, z, r] of BASIN) {
      for (let j = 0; j < nz; j += 1) for (let i = 0; i < nx; i += 1) this.d[j * nx + i] = roundMin(this.d[j * nx + i], Math.hypot(this.x0 + i * cell - x, this.z0 + j * cell - z) - r, 0.05);
    }
  }

  at(x, z) {
    const { nx, d } = this;
    const u = clamp((x - this.x0) / this.cell, 0, nx - 1.001);
    const v = clamp((z - this.z0) / this.cell, 0, this.nz - 1.001);
    const i = Math.floor(u);
    const j = Math.floor(v);
    const a = u - i;
    const b = v - j;
    const o = j * nx + i;
    return (d[o] * (1 - a) + d[o + 1] * a) * (1 - b) + (d[o + nx] * (1 - a) + d[o + nx + 1] * a) * b;
  }

  /** Which way the land lies from a place: a unit vector. */
  way(x, z) {
    const h = this.cell;
    const gx = this.at(x + h, z) - this.at(x - h, z);
    const gz = this.at(x, z + h) - this.at(x, z - h);
    const long = Math.hypot(gx, gz) || 1;
    return [gx / long, gz / long];
  }
}

/**
 * The bridges, each across its canal `s` metres along it. Two rise, in two
 * leaves, over the Grand Canal; the others are arches of stone. `clear`: how
 * high over the usual water a boat may stand to go under.
 */
export const BRIDGES = [
  { id: 'palace', name: 'Palace Bridge', canal: 'grand', s: 0.302, rises: true, wide: 0.03, clear: 0.0155 },
  { id: 'lamplighters', name: "Lamplighters' Bridge", canal: 'grand', s: 0.7, rises: true, wide: 0.03, clear: 0.0155 },
  { id: 'steps', name: 'the Bridge of Steps', canal: 'scaletta', s: 0.23, wide: 0.015, clear: 0.0165 },
  { id: 'wool', name: 'Wool Bridge', canal: 'scaletta', s: 0.41, wide: 0.014, clear: 0.0165 },
  { id: 'lantern', name: 'Lantern Bridge', canal: 'lanterna', s: 0.17, wide: 0.015, clear: 0.0165 },
  { id: 'ovens', name: "Bakers' Bridge", canal: 'fornace', s: 0.175, wide: 0.015, clear: 0.0165 },
  { id: 'glass', name: 'the Bridge of Two Wells', canal: 'fornace', s: 0.375, wide: 0.015, clear: 0.0165 },
  { id: 'cat', name: "Cat's Bridge", canal: 'gatto', s: 0.12, wide: 0.013, clear: 0.0165 },
  { id: 'mirror', name: 'Mirror Bridge', canal: 'vetro', s: 0.105, wide: 0.015, clear: 0.0165 },
  { id: 'fog', name: 'Fog Bridge', canal: 'nebbia', s: 0.145, wide: 0.013, clear: 0.0165 },
  { id: 'salt', name: 'Salt Bridge', canal: 'sale', s: 0.13, wide: 0.013, clear: 0.0165 },
].map((bridge) => {
  const course = courseOf(bridge.canal);
  const { x, z, way } = course.at(bridge.s);
  return { rises: false, ...bridge, x, z, way, half: course.half };
});

/** The squares, kept clear of houses, and what stands on each. The first is the great one, and the lowest. */
export const SQUARES = [
  { id: 'piazza', name: 'the Piazza', at: [0.105, 0.105], r: 0.07, low: 0.0035, has: 'basilica' },
  { id: 'market', name: 'the Market', at: [-0.055, 0.105], r: 0.034, low: 0.002, has: 'market' },
  { id: 'back', name: 'Plane Tree Square', at: [-0.09, -0.23], r: 0.036, low: 0, has: 'tree' },
  { id: 'west', name: 'Well Square', at: [-0.42, -0.24], r: 0.034, low: 0, has: 'well' },
  { id: 'east', name: 'Rope Square', at: [0.42, -0.075], r: 0.034, low: 0, has: 'tree' },
  { id: 'south', name: 'Cooper Square', at: [-0.33, 0.29], r: 0.036, low: 0, has: 'well' },
  { id: 'point', name: 'the Point', at: [0.02, 0.325], r: 0.03, low: 0, has: 'tree' },
];

/** The basilica and its bell tower on the great square, in the city's axes. */
export const BASILICA = { x: 0.128, z: 0.062, turn: 0.18, w: 0.062, d: 0.044 };
export const TOWER = { x: 0.062, z: 0.082, w: 0.0135, tall: 0.128 };

/** How high the ground lies: the quays lowest, the squares let down a little, higher inland. */
export function groundAt(shore, x, z) {
  let y = CITY.quay + CITY.rise * smoothstep(0.012, 0.075, shore.at(x, z));
  for (const { at, r, low } of SQUARES) if (low) y = lerp(CITY.quay + CITY.rise * 0.12 - low * 0.35, y, smoothstep(r * 0.75, r * 1.35, Math.hypot(x - at[0], z - at[1])));
  return y;
}

/** The land's edges as closed lines of `[x, z]`, points about `step` apart, the block's own edge among them. */
export function shoreLines(shore, step = 0.0055) {
  const nx = Math.round((2 * CITY.x) / step);
  const nz = Math.round((2 * CITY.z) / step);
  const sx = (2 * CITY.x) / nx;
  const sz = (2 * CITY.z) / nz;
  const OUT = -1e-4;
  const v = new Float32Array((nx + 1) * (nz + 1));
  for (let j = 0; j <= nz; j += 1) {
    for (let i = 0; i <= nx; i += 1) {
      const d = shore.at(-CITY.x + i * sx, -CITY.z + j * sz);
      v[j * (nx + 1) + i] = i === 0 || j === 0 || i === nx || j === nz ? Math.min(OUT, d) : d;
    }
  }
  const at = (i, j) => v[j * (nx + 1) + i];
  const cuts = new Map();
  const next = new Map();
  // Where the edge crosses a side of the grid: `down` a side along z, else along x.
  const cut = (i, j, down) => {
    const key = `${i},${j},${down}`;
    if (!cuts.has(key)) {
      const a = at(i, j);
      const b = down ? at(i, j + 1) : at(i + 1, j);
      let t = a / (a - b);
      // Land at the block's edge goes right up to it.
      if (a < 0 && a >= OUT * 1.01) t = 0;
      if (b < 0 && b >= OUT * 1.01) t = 1;
      cuts.set(key, down ? [-CITY.x + i * sx, -CITY.z + (j + t) * sz] : [-CITY.x + (i + t) * sx, -CITY.z + j * sz]);
    }
    return key;
  };
  for (let j = 0; j < nz; j += 1) {
    for (let i = 0; i < nx; i += 1) {
      const land = [at(i, j) > 0, at(i + 1, j) > 0, at(i + 1, j + 1) > 0, at(i, j + 1) > 0];
      const side = [() => cut(i, j, 0), () => cut(i + 1, j, 1), () => cut(i, j + 1, 0), () => cut(i, j, 1)];
      for (let k = 0; k < 4; k += 1) {
        if (!land[k] || land[(k + 1) % 4]) continue;
        let m = k;
        while (land[m]) m = (m + 3) % 4;
        next.set(side[k](), side[m]());
      }
    }
  }
  const lines = [];
  const done = new Set();
  for (const first of next.keys()) {
    const line = [];
    for (let key = first; key !== undefined && !done.has(key); key = next.get(key)) {
      done.add(key);
      line.push(cuts.get(key));
    }
    const kept = line.filter((p, i) => { const q = line[(i + 1) % line.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > step * 0.12; });
    if (kept.length > 5 && Math.abs(areaOf(kept)) > 4e-4) lines.push(kept);
  }
  return lines;
}

export function areaOf(line) {
  return line.reduce((sum, [x, z], i) => { const [u, w] = line[(i + 1) % line.length]; return sum + x * w - u * z; }, 0) / 2;
}

/** The four corners on the ground of something `w` wide and `d` deep, turned (its own +z the way `turn`). */
export function corners({ x, z, w, d, turn }, more = 0) {
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => {
    const a = u * (w / 2 + more);
    const b = v * (d / 2 + more);
    return [x + a * c + b * s, z - a * s + b * c];
  });
}

/** Whether two such stand in each other's way. */
export function overlap(a, b, gap = 0) {
  if (Math.hypot(a.x - b.x, a.z - b.z) > (Math.hypot(a.w, a.d) + Math.hypot(b.w, b.d)) / 2 + gap) return false;
  const p = corners(a, gap / 2);
  const q = corners(b, gap / 2);
  for (const turn of [a.turn, a.turn + Math.PI / 2, b.turn, b.turn + Math.PI / 2]) {
    const ux = Math.cos(turn);
    const uz = -Math.sin(turn);
    const reach = (list) => { const v = list.map(([x, z]) => x * ux + z * uz); return [Math.min(...v), Math.max(...v)]; };
    const m = reach(p);
    const n = reach(q);
    if (m[1] <= n[0] || n[1] <= m[0]) return false;
  }
  return true;
}

/** How far a place is from the outline of such a thing (0 inside it). */
function farFrom({ x, z, w, d, turn }, px, pz) {
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  const u = (px - x) * c - (pz - z) * s;
  const v = (px - x) * s + (pz - z) * c;
  return Math.hypot(Math.max(0, Math.abs(u) - w / 2), Math.max(0, Math.abs(v) - d / 2));
}

/** Kinds of a house's outside: colours of plaster, as shares of light in linear red, green and blue. */
export const PLASTERS = ['ochre', 'salmon', 'terracotta', 'cream', 'rose', 'brick', 'apricot', 'sand', 'dusk'];

/**
 * The houses: a row along the water's edges, facing it, some straight out of
 * the water and some behind a quay, then rows behind them. Each is `{ x, z, w,
 * d, turn, h, kind, front, roof, plaster, seed }`: its front is its own +z, `h`
 * its walls' height over the ground it stands on.
 */
export function layHouses(shore, lines, seed = 7) {
  const rand = seeded(seed);
  const houses = [];
  const stands = [{ x: BASILICA.x, z: BASILICA.z, w: BASILICA.w + 0.02, d: BASILICA.d + 0.02, turn: BASILICA.turn }, { x: TOWER.x, z: TOWER.z, w: TOWER.w + 0.012, d: TOWER.w + 0.012, turn: 0 }];

  const fits = (house, off) => {
    const pts = corners(house);
    for (let i = 0; i < 4; i += 1) {
      for (const t of [0, 0.34, 0.67]) {
        const x = lerp(pts[i][0], pts[(i + 1) % 4][0], t);
        const z = lerp(pts[i][1], pts[(i + 1) % 4][1], t);
        if (Math.abs(x) > CITY.x - 0.003 || Math.abs(z) > CITY.z - 0.003 || shore.at(x, z) < off) return false;
      }
    }
    for (const { at, r } of SQUARES) if (farFrom(house, at[0], at[1]) < r) return false;
    // The way on to a bridge is kept open.
    for (const bridge of BRIDGES) {
      const lane = { x: bridge.x, z: bridge.z, turn: bridge.way, w: 2 * (bridge.half + 0.054), d: bridge.wide * 0.5 + 0.007 };
      if (overlap(house, lane)) return false;
    }
    if (stands.some((other) => overlap(house, other))) return false;
    return !houses.some((other) => overlap(house, other, 0.0004));
  };

  /** A row of houses along a line of the shore, `back` from the water. */
  const row = (line, back) => {
    const closed = [...line, line[0]];
    const course = new Course(closed);
    const first = back < 0.01;
    let s = 0;
    let stretch = 0;
    let walk = 0;
    while (s < course.long) {
      // For a stretch the houses stand in the water, for the next a quay runs in front of them.
      if (s >= stretch) {
        stretch = s + 0.07 + 0.12 * rand();
        walk = first && rand() < 0.52 ? 0.0085 + 0.003 * rand() : 0.0008;
      }
      const quay = first ? walk : back + 0.003 * rand();
      const palace = first && rand() < 0.2;
      let laid = null;
      const tries = palace ? [0.045 + 0.014 * rand(), 0.034, 0.026, 0.019] : [0.022 + 0.017 * rand(), 0.021, 0.0165];
      for (const w of tries) {
        const { x, z } = course.at(s + w / 2);
        if (Math.abs(x) > CITY.x - 0.006 || Math.abs(z) > CITY.z - 0.006) break;
        const [gx, gz] = shore.way(x, z);
        const d = (palace ? 0.034 : 0.025) + 0.015 * rand();
        const house = { x: x + gx * (quay + d / 2), z: z + gz * (quay + d / 2), w, d, turn: Math.atan2(-gx, -gz) };
        if (fits(house, first ? quay * 0.5 + 0.0002 : quay * 0.8)) { laid = house; break; }
      }
      if (!laid) { s += 0.004; continue; }
      const grand = palace && laid.w > 0.032;
      const floors = grand ? 3 + Math.floor(rand() * 1.6) : 2 + Math.floor(rand() * 2.9);
      laid.floors = floors;
      laid.h = floors * (grand ? 0.0142 : 0.0106) + 0.0032 + 0.003 * rand() - (first ? 0 : 0.002);
      laid.kind = grand ? 'palace' : 'house';
      laid.front = first;
      laid.wet = first && quay < 0.004;
      laid.roof = grand || rand() < 0.36 ? 'hip' : rand() < 0.16 ? 'terrace' : 'gable';
      laid.plaster = PLASTERS[Math.floor(rand() * PLASTERS.length)];
      laid.seed = Math.floor(rand() * 1e6);
      houses.push(laid);
      // Most stand wall to wall; now and then an alley runs back between two.
      s += laid.w + (rand() < 0.17 ? 0.0052 : 0.0007);
    }
  };

  for (const line of lines) row(line, 0);
  for (const back of [0.05, 0.081, 0.112, 0.143, 0.17]) for (const line of lines) row(line, back);
  // What is still empty is filled with small houses, an alley's width left between them.
  for (let k = 0; k < 9000; k += 1) {
    const x = (rand() * 2 - 1) * (CITY.x - 0.012);
    const z = (rand() * 2 - 1) * (CITY.z - 0.012);
    const d = shore.at(x, z);
    if (d < 0.022) continue;
    const [gx, gz] = shore.way(x, z);
    const house = { x, z, w: 0.017 + 0.014 * rand(), d: 0.017 + 0.012 * rand(), turn: Math.atan2(-gx, -gz) + (rand() < 0.3 ? Math.PI / 2 : 0) };
    if (houses.some((other) => overlap(house, other, 0.0046)) || !fits(house, 0.01)) continue;
    const floors = 2 + Math.floor(rand() * 2.4);
    houses.push({ ...house, floors, h: floors * 0.0106 + 0.0014 + 0.0028 * rand(), kind: 'house', front: false, wet: false, roof: rand() < 0.4 ? 'hip' : rand() < 0.12 ? 'terrace' : 'gable', plaster: PLASTERS[Math.floor(rand() * PLASTERS.length)], seed: Math.floor(rand() * 1e6) });
  }
  for (const house of houses) house.y = groundAt(shore, house.x, house.z);
  return houses;
}

/** The landing stages, each at a place along its canal: `side` 1 is on the right as the canal's line runs. */
const STAGES = [
  { id: 'palace', name: 'Palace Steps', canal: 'grand', s: 0.375, side: 1 },
  { id: 'fish', name: 'the Fish Quay', canal: 'grand', s: 0.53, side: -1 },
  { id: 'piazza', name: 'the Piazza', canal: 'grand', s: 0.86, side: 1 },
  { id: 'rope', name: 'Rope Walk', canal: 'grand', s: 0.965, side: -1 },
  { id: 'west', name: 'West Gate', canal: 'grand', s: 0.215, side: -1 },
  { id: 'stair', name: 'Little Stair', canal: 'scaletta', s: 0.33, side: -1 },
  { id: 'lantern', name: 'Lantern Stage', canal: 'lanterna', s: 0.27, side: 1 },
  { id: 'ovens', name: 'the Ovens', canal: 'fornace', s: 0.245, side: 1 },
  { id: 'market', name: 'Market Stage', canal: 'fornace', s: 0.3, side: -1 },
  { id: 'cat', name: "Cat's Corner", canal: 'gatto', s: 0.07, side: -1 },
  { id: 'glass', name: 'the Glassworks', canal: 'vetro', s: 0.235, side: -1 },
  { id: 'fog', name: 'Fog Stage', canal: 'nebbia', s: 0.09, side: 1 },
];

/** The landing stages in place: on the quay's edge (`x`, `z`, `out` the way to the water) and where a boat lies (`berth(beam)`). */
export function layStages(shore) {
  return STAGES.map((stage) => {
    const course = courseOf(stage.canal);
    const { x, z, way } = course.at(stage.s);
    // The right of the way the canal runs.
    const right = [-Math.cos(way) * stage.side, Math.sin(way) * stage.side];
    let far = 0;
    while (far < 0.2 && shore.at(x + right[0] * far, z + right[1] * far) < 0) far += 0.0005;
    const edge = [x + right[0] * far, z + right[1] * far];
    const out = [-right[0], -right[1]];
    // A longer boat lies further off where the quay bends towards it.
    const lie = (beam, long) => {
      for (let off = beam / 2 + 0.0085; ; off += 0.001) {
        const at = [edge[0] + out[0] * off, edge[1] + out[1] * off];
        if (off > 0.045 || [-0.5, -0.25, 0, 0.25, 0.5].every((k) => shore.at(at[0] + Math.sin(way) * k * long, at[1] + Math.cos(way) * k * long) < -beam / 2 - 0.0015)) return at;
      }
    };
    return { ...stage, x: edge[0], z: edge[1], out, way, berth: (beam, long = 0.044) => lie(beam, long) };
  });
}

/** The way across a bridge at `u` from its middle (metres): how high its deck is over the water at its usual level. */
export function deckAt(bridge, u) {
  const { half, rises, clear } = bridge;
  const quay = CITY.quay - CITY.water;
  const reach = half + (rises ? 0.04 : 0.017);
  const t = clamp(Math.abs(u) / reach);
  const top = clear + (rises ? 0.0052 : 0.0034);
  if (rises) return lerp(top, quay + 0.0006, smoothstep(half / reach - 0.12, 1, t));
  return quay + 0.0004 + (top - quay) * (1 - t * t) ** 1.35;
}

/** How far a bridge reaches either side of its middle, over the quays as well. */
export const reachOf = (bridge) => bridge.half + (bridge.rises ? 0.04 : 0.017);

/**
 * Where a person can walk: a grid of the ground outside the houses, joined
 * over the bridges. `field(goal)` gives the way to a goal from everywhere.
 */
export class Walks {
  constructor(shore, houses, cell = 0.0032) {
    this.cell = cell;
    this.nx = Math.floor((2 * CITY.x) / cell);
    this.nz = Math.floor((2 * CITY.z) / cell);
    const { nx, nz } = this;
    this.kind = new Uint8Array(nx * nz);   // 0 no way, 1 the ground, 2 and up on a bridge (2 + its number)
    this.y = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j += 1) {
      for (let i = 0; i < nx; i += 1) {
        const [x, z] = this.middle(i, j);
        const d = shore.at(x, z);
        if (d > 0.0022 && Math.abs(x) < CITY.x - 0.004 && Math.abs(z) < CITY.z - 0.004) {
          this.kind[j * nx + i] = 1;
          this.y[j * nx + i] = groundAt(shore, x, z);
        }
      }
    }
    const shut = (thing, more) => this.over(thing, more, (o) => { this.kind[o] = 0; });
    for (const house of houses) shut(house, 0.0009);
    shut(BASILICA, 0.002);
    shut({ x: TOWER.x, z: TOWER.z, w: TOWER.w, d: TOWER.w, turn: 0 }, 0.002);
    BRIDGES.forEach((bridge, n) => {
      const reach = reachOf(bridge);
      this.over({ x: bridge.x, z: bridge.z, turn: bridge.way, w: 2 * reach, d: bridge.wide - 0.004 }, 0, (o, x, z) => {
        const u = (x - bridge.x) * Math.cos(bridge.way) - (z - bridge.z) * Math.sin(bridge.way);
        this.kind[o] = 2 + n;
        this.y[o] = CITY.water + deckAt(bridge, u);
      });
      // Its sides are walls: no stepping on or off over the parapet.
      for (const side of [-1, 1]) {
        const off = side * (bridge.wide / 2 + 0.001);
        this.over({ x: bridge.x + off * Math.sin(bridge.way), z: bridge.z + off * Math.cos(bridge.way), turn: bridge.way, w: 2 * reach - 0.004, d: 0.0034 }, 0, (o) => { if (this.kind[o] === 1) this.kind[o] = 0; });
      }
    });
    this.join();
  }

  middle(i, j) { return [-CITY.x + (i + 0.5) * this.cell, -CITY.z + (j + 0.5) * this.cell]; }

  cellOf(x, z) {
    const i = Math.floor((x + CITY.x) / this.cell);
    const j = Math.floor((z + CITY.z) / this.cell);
    return i < 0 || j < 0 || i >= this.nx || j >= this.nz ? -1 : j * this.nx + i;
  }

  over(thing, more, tell) {
    const far = Math.hypot(thing.w, thing.d) / 2 + more + this.cell;
    const i0 = Math.max(0, Math.floor((thing.x - far + CITY.x) / this.cell));
    const i1 = Math.min(this.nx - 1, Math.ceil((thing.x + far + CITY.x) / this.cell));
    const j0 = Math.max(0, Math.floor((thing.z - far + CITY.z) / this.cell));
    const j1 = Math.min(this.nz - 1, Math.ceil((thing.z + far + CITY.z) / this.cell));
    for (let j = j0; j <= j1; j += 1) for (let i = i0; i <= i1; i += 1) { const [x, z] = this.middle(i, j); if (farFrom(thing, x, z) <= more) tell(j * this.nx + i, x, z); }
  }

  /** The largest part that hangs together: `main` its cells; the rest is shut. */
  join() {
    const part = new Int32Array(this.kind.length).fill(-1);
    let best = [];
    for (let o = 0; o < part.length; o += 1) {
      if (!this.kind[o] || part[o] >= 0) continue;
      const cells = [o];
      part[o] = o;
      for (let k = 0; k < cells.length; k += 1) for (const n of this.around(cells[k])) if (this.kind[n] && part[n] < 0) { part[n] = o; cells.push(n); }
      if (cells.length > best.length) best = cells;
    }
    const kept = new Set(best);
    for (let o = 0; o < this.kind.length; o += 1) if (!kept.has(o)) this.kind[o] = 0;
    this.main = best.filter((o) => this.kind[o] === 1);
  }

  around(o) {
    const i = o % this.nx;
    const out = [];
    if (i > 0) out.push(o - 1);
    if (i < this.nx - 1) out.push(o + 1);
    if (o >= this.nx) out.push(o - this.nx);
    if (o < this.kind.length - this.nx) out.push(o + this.nx);
    return out;
  }

  /** How many steps it is to a goal (a cell) from everywhere. */
  field(goal) {
    const far = new Uint16Array(this.kind.length).fill(65535);
    const cells = [goal];
    far[goal] = 0;
    for (let k = 0; k < cells.length; k += 1) for (const n of this.around(cells[k])) if (this.kind[n] && far[n] === 65535) { far[n] = far[cells[k]] + 1; cells.push(n); }
    return far;
  }
}

/** Everything of the plan, worked out once. */
export function makePlan(seed = 7) {
  const shore = new Shore();
  const lines = shoreLines(shore);
  const houses = layHouses(shore, lines, seed);
  return { shore, lines, houses, stages: layStages(shore), walks: new Walks(shore, houses), courses: COURSES, bridges: BRIDGES, squares: SQUARES };
}
