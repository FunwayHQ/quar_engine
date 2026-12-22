/**
 * The shapes Quaylight is made of, from its plan: houses, roofs, quays,
 * bridges, the basilica and its tower, lamps, stalls and trees. Numbers only
 * (no Three.js): each shape is gathered in a `Soup` of triangles, and the
 * drawing (quar-quaylight.js) makes meshes of them and paints them.
 *
 * The plan's axes and metres. The base plate's bottom is at y = 0.
 */
import { BASILICA, BRIDGES, CITY, SQUARES, TOWER, corners, deckAt, groundAt, reachOf, seeded } from './quar-quaylight-plan.js?v=651beb8f8c';

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** A mesh with more corners than this draws wrongly on some chips (as the heart did): each soup is cut into pieces below it. */
export const PIECE_MOST = 16000;

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const unit = (v) => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

/** Colours as light (linear), from how a screen gives them. */
export const light = (hex) => [16, 8, 0].map((shift) => { const v = ((hex >> shift) & 255) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });

/** Triangles gathered with what each corner carries: place, facing, `uv`, colour, and four numbers of its own. */
export class Soup {
  constructor() { this.pieces = []; this.fresh(); }

  fresh() {
    if (this.now?.index.length) this.pieces.push(this.now);
    this.now = { position: [], normal: [], uv: [], color: [], extra: [], index: [] };
  }

  room(corners) { if (this.now.position.length / 3 + corners > PIECE_MOST) this.fresh(); return this.now.position.length / 3; }

  corner(p, n, uv, c, e) {
    const { now } = this;
    now.position.push(p[0], p[1], p[2]);
    now.normal.push(n[0], n[1], n[2]);
    now.uv.push(uv[0], uv[1]);
    now.color.push(c[0], c[1], c[2]);
    now.extra.push(e[0], e[1], e[2], e[3]);
  }

  /** Four corners in turn, anticlockwise from outside. */
  quad(a, b, c, d, { colour = [1, 1, 1], extra = ZERO, uv = SQUARE, normal = null } = {}) {
    const at = this.room(4);
    const n = normal ?? unit(cross(minus(b, a), minus(d, a)));
    [a, b, c, d].forEach((p, k) => this.corner(p, n, uv[k], colour, extra));
    this.now.index.push(at, at + 1, at + 2, at, at + 2, at + 3);
  }

  tri(a, b, c, { colour = [1, 1, 1], extra = ZERO, uv = SQUARE, normal = null } = {}) {
    const at = this.room(3);
    const n = normal ?? unit(cross(minus(b, a), minus(c, a)));
    [a, b, c].forEach((p, k) => this.corner(p, n, uv[k], colour, extra));
    this.now.index.push(at, at + 1, at + 2);
  }

  /** A grid of places (rows of points), smooth across it: `out(p, i, j)` a normal, or worked out. */
  sheet(rows, { colour = [1, 1, 1], extra = ZERO, uv = null, flip = false, tint = null } = {}) {
    const m = rows.length;
    const n = rows[0].length;
    const at = this.room(m * n);
    const facing = (i, j) => cross(minus(rows[j][Math.min(n - 1, i + 1)], rows[j][Math.max(0, i - 1)]), minus(rows[Math.min(m - 1, j + 1)][i], rows[Math.max(0, j - 1)][i]));
    for (let j = 0; j < m; j += 1) {
      for (let i = 0; i < n; i += 1) {
        // Where a row draws together to a point, its neighbour says which way it faces.
        let normal = facing(i, j);
        if (Math.hypot(...normal) < 1e-12) normal = facing(i, j ? j - 1 : 1);
        if (Math.hypot(...normal) < 1e-12) normal = [0, 1, 0];
        normal = unit(normal);
        if (flip) normal = normal.map((v) => -v);
        this.corner(rows[j][i], normal, uv ? uv(i, j) : [i / (n - 1), j / (m - 1)], tint ? tint(i, j) : colour, extra);
      }
    }
    for (let j = 0; j < m - 1; j += 1) {
      for (let i = 0; i < n - 1; i += 1) {
        const a = at + j * n + i;
        const [b, c, d] = [a + 1, a + n + 1, a + n];
        if (flip) this.now.index.push(a, c, b, a, d, c);
        else this.now.index.push(a, b, c, a, c, d);
      }
    }
  }

  /** A box about a middle, turned about up. `skip`: sides left out ('bottom', 'top'). */
  box(at, size, turn = 0, options = {}) {
    const [w, h, d] = size.map((v) => v / 2);
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const p = (x, y, z) => [at[0] + x * c + z * s, at[1] + y, at[2] - x * s + z * c];
    const v = [p(-w, -h, d), p(w, -h, d), p(w, h, d), p(-w, h, d), p(-w, -h, -d), p(w, -h, -d), p(w, h, -d), p(-w, h, -d)];
    const { skip = [] } = options;
    this.quad(v[0], v[1], v[2], v[3], options);
    this.quad(v[1], v[5], v[6], v[2], options);
    this.quad(v[5], v[4], v[7], v[6], options);
    this.quad(v[4], v[0], v[3], v[7], options);
    if (!skip.includes('top')) this.quad(v[3], v[2], v[6], v[7], options);
    if (!skip.includes('bottom')) this.quad(v[4], v[5], v[1], v[0], options);
  }

  /** A turned shape: `profile` of `[radius, height]` from the bottom up, about a place. */
  lathe(at, profile, sides = 8, { colour = [1, 1, 1], extra = ZERO, tint = null, turn = 0, squash = 1 } = {}) {
    const rows = profile.map(([r, y]) => Array.from({ length: sides + 1 }, (_, k) => { const a = (k / sides) * Math.PI * 2 + turn; return [at[0] + Math.sin(a) * r, at[1] + y, at[2] + Math.cos(a) * r * squash]; }));
    const first = this.now.position.length;
    this.sheet(rows, { colour, extra, tint: tint ? (i, j) => tint(j) : null });
    // Round, not by the sheet's own differences, which tear where a profile stands still.
    const { now } = this;
    const start = now.position.length === first ? 0 : now.position.length - rows.length * (sides + 1) * 3;
    profile.forEach(([r], j) => {
      const below = profile[Math.max(0, j - 1)];
      const above = profile[Math.min(profile.length - 1, j + 1)];
      const slope = [above[1] - below[1], below[0] - above[0]];
      for (let k = 0; k <= sides; k += 1) {
        const a = (k / sides) * Math.PI * 2 + turn;
        const n = unit([Math.sin(a) * slope[0], slope[1], Math.cos(a) * slope[0]]);
        const o = start + (j * (sides + 1) + k) * 3;
        now.normal[o] = n[0]; now.normal[o + 1] = n[1]; now.normal[o + 2] = n[2];
      }
      void r;
    });
  }

  /** A round bar between two places. */
  bar(a, b, r, { colour = [1, 1, 1], extra = ZERO, sides = 5, thin = r } = {}) {
    const way = unit(minus(b, a));
    const u = unit(cross(way, Math.abs(way[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
    const v = cross(way, u);
    const at = this.room((sides + 1) * 2);
    for (const [p, far] of [[a, r], [b, thin]]) for (let k = 0; k <= sides; k += 1) { const t = (k / sides) * Math.PI * 2; const n = [0, 1, 2].map((i) => u[i] * Math.cos(t) + v[i] * Math.sin(t)); this.corner([0, 1, 2].map((i) => p[i] + n[i] * far), n, [k / sides, far === r ? 0 : 1], colour, extra); }
    for (let k = 0; k < sides; k += 1) { const o = at + k; this.now.index.push(o, o + 1, o + sides + 2, o, o + sides + 2, o + sides + 1); }
  }

  /** The pieces, done with. */
  done() { this.fresh(); this.now = null; return this.pieces; }
}
const ZERO = [0, 0, 0, 0];
const SQUARE = [[0, 0], [1, 0], [1, 1], [0, 1]];

// ------------------------------------------------------------------- colours

const PLASTER = { ochre: 0xd3a558, salmon: 0xd99c82, terracotta: 0xbd7252, cream: 0xe9dcbc, rose: 0xcf9c94, brick: 0xa3604c, apricot: 0xe2b283, sand: 0xd6c39c, dusk: 0xac9090 };
export const STONE = light(0xe9e2d2);
const WOOD = light(0x6b4a30);
const IRON = light(0x20312f);

/** What a wall is, for the paint: a house's front, a palace's, a side or back, a church's, a tower's; 8 more where it stands in the water. */
export const WALL = { house: 0, palace: 1, side: 2, plain: 3, church: 4, tower: 5, wet: 8 };

// -------------------------------------------------------------------- houses

/** Every house: `walls`, `roofs`, `stone` (cornices, sills, balconies) and where its chimneys stand. */
export function buildHouses(plan, { walls, roofs, stone }) {
  const chimneys = [];
  const lines = [];
  for (const house of plan.houses) {
    const rand = seeded(house.seed + 17);
    const { w, d, h, turn, kind } = house;
    const y0 = house.wet ? CITY.bed : house.y - 0.0035;
    const top = house.y + h;
    const pts = corners(house);
    const colour = light(PLASTER[house.plaster]).map((v) => v * (0.88 + 0.2 * rand()));
    const wall = (a, b, long, code) => walls.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], top, b[1]], [a[0], top, a[1]], {
      colour, extra: [long, h, house.seed % 997, code + (house.wet ? WALL.wet : 0)], uv: [[0, y0 - house.y], [long, y0 - house.y], [long, h], [0, h]],
    });
    const front = kind === 'palace' ? WALL.palace : WALL.house;
    wall(pts[3], pts[2], w, front);
    wall(pts[2], pts[1], d, WALL.side);
    wall(pts[1], pts[0], w, kind === 'palace' ? WALL.side : WALL.house);
    wall(pts[0], pts[3], d, WALL.side);

    // The cornice under the eaves.
    const lip = kind === 'palace' ? 0.0012 : 0.0008;
    const band = kind === 'palace' ? 0.0016 : 0.001;
    const ring = corners(house, lip);
    for (let i = 0; i < 4; i += 1) {
      const [a, b] = [ring[(i + 1) % 4], ring[i]];
      stone.quad([a[0], top - band, a[1]], [b[0], top - band, b[1]], [b[0], top + 0.0002, b[1]], [a[0], top + 0.0002, a[1]], { colour: STONE });
      const [e, f] = [pts[(i + 1) % 4], pts[i]];
      stone.quad([e[0], top - band - lip, e[1]], [f[0], top - band - lip, f[1]], [b[0], top - band, b[1]], [a[0], top - band, a[1]], { colour: STONE });
    }

    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const place = (x, y, z) => [house.x + x * c + z * s, y, house.z - x * s + z * c];
    const tone = [0.86, 0.97, 1.08][Math.floor(rand() * 3)] * (0.9 + 0.2 * rand());
    const tiles = [light(0xa5654a), light(0xb37a5b), light(0x96594a)][Math.floor(rand() * 3)].map((v) => v * tone);
    const eave = lip + 0.0009;
    const across = w > d;
    const half = [across ? w / 2 + eave : d / 2 + eave, across ? d / 2 + eave : w / 2 + eave];
    // In the roof's own axes: `u` along the ridge, `v` across it.
    const on = (u, y, v) => (across ? place(u, y, v) : place(v, y, -u));
    const rise = half[1] * (0.5 + 0.12 * rand());
    const slope = Math.hypot(half[1], rise);
    const y = top + 0.0002;
    if (house.roof === 'terrace') {
      roofs.quad(on(-half[0] + eave, y, half[1] - eave), on(half[0] - eave, y, half[1] - eave), on(half[0] - eave, y, -half[1] + eave), on(-half[0] + eave, y, -half[1] + eave), { colour: light(0xb9ab95), extra: [0, 0, 0, 1], uv: [[0, 0], [half[0] * 2, 0], [half[0] * 2, half[1] * 2], [0, half[1] * 2]] });
      const t = 0.0009;
      for (const [u, v, long, thin] of [[0, half[1] - eave, half[0] * 2, t], [0, -half[1] + eave, half[0] * 2, t], [half[0] - eave, 0, t, half[1] * 2], [-half[0] + eave, 0, t, half[1] * 2]]) stone.box(on(u, y + 0.0009, v), [long, 0.0018, thin], across ? turn : turn + Math.PI / 2, { colour, skip: ['bottom'] });
      // A wooden platform for the washing and the evening.
      const p = 0.0052;
      for (const [u, v] of [[-p, -p], [p, -p], [p, p], [-p, p]]) stone.bar(on(u, y, v), on(u, y + 0.0078, v), 0.0003, { colour: WOOD, sides: 4 });
      stone.box(on(0, y + 0.0048, 0), [p * 2.2, 0.0004, p * 2.2], turn, { colour: WOOD });
      for (const v of [-p, p]) stone.bar(on(-p, y + 0.0076, v), on(p, y + 0.0076, v), 0.00026, { colour: WOOD, sides: 4 });
      lines.push({ a: on(-p, y + 0.0074, 0), b: on(p, y + 0.0074, 0), seed: house.seed });
    } else {
      const hip = house.roof === 'hip' ? Math.min(half[1], half[0] * 0.94) : 0;
      const run = half[0] - hip;
      const faces = { colour: tiles, extra: [half[0] * 2, slope, house.seed % 997, 0] };
      const ridge = y + rise;
      roofs.quad(on(-half[0], y, half[1]), on(half[0], y, half[1]), on(run, ridge, 0), on(-run, ridge, 0), { ...faces, uv: [[0, 0], [half[0] * 2, 0], [half[0] + run, slope], [half[0] - run, slope]] });
      roofs.quad(on(half[0], y, -half[1]), on(-half[0], y, -half[1]), on(-run, ridge, 0), on(run, ridge, 0), { ...faces, uv: [[0, 0], [half[0] * 2, 0], [half[0] + run, slope], [half[0] - run, slope]] });
      if (hip) {
        const side = Math.hypot(hip, rise);
        for (const e of [1, -1]) roofs.tri(on(e * half[0], y, e * half[1]), on(e * half[0], y, -e * half[1]), on(e * run, ridge, 0), { ...faces, uv: [[0, 0], [half[1] * 2, 0], [half[1], side]] });
      } else {
        const wide = across ? d : w;
        for (const e of [1, -1]) {
          const u = e * (half[0] - eave);
          const lift = rise * (wide / 2 / half[1]);
          walls.tri(on(u, top, e * (wide / 2)), on(u, top, -e * (wide / 2)), on(u, top + lift, 0), { colour, extra: [wide, h, house.seed % 997, WALL.plain], uv: [[0, h], [wide, h], [wide / 2, h + lift]] });
        }
      }
      // The ridge's own tiles.
      stone.bar(on(-run, ridge, 0), on(run, ridge, 0), 0.0005, { colour: tiles.map((v) => v * 1.08), sides: 5 });
      if (hip) for (const [e, f] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) stone.bar(on(e * run, ridge, 0), on(e * half[0], y + 0.0001, f * half[1]), 0.0004, { colour: tiles.map((v) => v * 1.05), sides: 4 });
      const count = 1 + Math.floor(rand() * (kind === 'palace' ? 3.2 : 2.1));
      for (let k = 0; k < count; k += 1) {
        const u = (rand() - 0.5) * 1.5 * Math.max(run, half[0] * 0.3);
        const v = (rand() < 0.5 ? 1 : -1) * half[1] * (0.3 + 0.42 * rand());
        const from = y + rise * (1 - Math.abs(v) / half[1]) - 0.001;
        chimneys.push({ at: on(u, from, v), tall: 0.0062 + 0.0036 * rand() + rise * 0.35, wide: 0.0009 + 0.0004 * rand(), colour: rand() < 0.4 ? light(0xe6d8c0) : colour, kind: Math.floor(rand() * 2) });
      }
      // A window in the roof of some.
      if (!hip && rand() < 0.3) {
        const v = half[1] * 0.55;
        const base = y + rise * (1 - v / half[1]);
        const size = 0.0042;
        const mid = on((rand() - 0.5) * run, base + size * 0.28, v);
        walls.box(mid, [size, size, size * 1.2], across ? turn : turn + Math.PI / 2, { colour, extra: [size, size, house.seed % 997, WALL.plain], skip: ['bottom'] });
        const facing = across ? turn : turn + Math.PI / 2;
        const f = [mid[0] + Math.sin(facing) * size * 0.61, mid[1], mid[2] + Math.cos(facing) * size * 0.61];
        stone.box(f, [size * 0.5, size * 0.6, 0.0002], facing, { colour: light(0x2c3438) });
      }
    }

    if (kind === 'palace') {
      // The balcony before the great windows, on its brackets.
      const floor = h / house.floors;
      const long = w * 0.36;
      const at = house.y + floor * 1.06;
      stone.box(place(0, at, d / 2 + 0.0014), [long, 0.0006, 0.0028], turn, { colour: STONE });
      stone.box(place(0, at + 0.0026, d / 2 + 0.0026), [long, 0.0004, 0.0004], turn, { colour: STONE });
      const posts = Math.max(5, Math.round(long / 0.0013));
      for (let k = 0; k <= posts; k += 1) stone.bar(place(lerp(-long / 2, long / 2, k / posts), at, d / 2 + 0.0026), place(lerp(-long / 2, long / 2, k / posts), at + 0.0026, d / 2 + 0.0026), 0.00018, { colour: STONE, sides: 4 });
    }
    // The stone step where a door opens on the water.
    if (house.wet) for (const [k, deep] of [[0, 0.0034], [1, 0.0021]]) stone.box(place(0, CITY.water - 0.0006 + k * 0.0016, d / 2 + deep / 2), [0.0068, 0.0016, deep], turn, { colour: STONE.map((v) => v * 0.8) });
  }
  return { chimneys, lines };
}

// ---------------------------------------------------------- the quays and block

/** The quays' walls down into the water and their stone edge, the block's cut sides, and the plate it all stands on. */
export function buildQuays(plan, { quay, stone, plate }) {
  const edgeAt = (x, z) => Math.abs(Math.abs(x) - CITY.x) < 0.0012 || Math.abs(Math.abs(z) - CITY.z) < 0.0012;
  for (const line of plan.lines) {
    const n = line.length;
    // The way out from the land at each corner.
    const out = line.map((p, i) => { const a = line[(i + n - 1) % n]; const b = line[(i + 1) % n]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; });
    const sign = Math.sign(plan.shore.at(line[3][0] + out[3][0] * 0.004, line[3][1] + out[3][1] * 0.004) - plan.shore.at(line[3][0], line[3][1])) <= 0 ? 1 : -1;
    let long = 0;
    for (let i = 0; i < n; i += 1) {
      const a = line[i];
      const b = line[(i + 1) % n];
      const cut = edgeAt(...a) && edgeAt(...b);
      const ya = groundAt(plan.shore, ...a);
      const yb = groundAt(plan.shore, ...b);
      const s = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const pa = out[i].map((v) => v * sign);
      const pb = out[(i + 1) % n].map((v) => v * sign);
      const [p, q, up, uq, np, nq] = sign > 0 ? [b, a, yb, ya, pb, pa] : [a, b, ya, yb, pa, pb];
      const at = quay.room(4);
      const extra = [cut ? 1 : 0, 0, 0, 0];
      const uv = [[long, 0], [long + s, 0], [long + s, 1], [long, 1]];
      [[p, CITY.bed - 0.001, np], [q, CITY.bed - 0.001, nq], [q, uq, nq], [p, up, np]].forEach(([c, y, m], k) => quay.corner([c[0], y, c[1]], [m[0], 0, m[1]], [uv[k][0], y], [1, 1, 1], extra));
      quay.now.index.push(at, at + 1, at + 2, at, at + 2, at + 3);
      long += s;
      // The edge stones, a little proud of the wall and of the paving.
      if (!cut) {
        const IN = 0.0022;
        const LIP = 0.0005;
        const UP = 0.0004;
        const ring = [[p, np, up], [q, nq, uq]].map(([c, m, y]) => ({ outer: [c[0] + m[0] * LIP, y + UP, c[1] + m[1] * LIP], inner: [c[0] - m[0] * IN, y + UP, c[1] - m[1] * IN], low: [c[0] + m[0] * LIP, y - 0.0013, c[1] + m[1] * LIP] }));
        stone.quad(ring[0].low, ring[1].low, ring[1].outer, ring[0].outer, { colour: STONE });
        stone.quad(ring[0].outer, ring[1].outer, ring[1].inner, ring[0].inner, { colour: STONE });
      }
    }
  }
  // The plate: a frame of dark wood round the block, its edges eased.
  const { x, z } = CITY;
  const rim = 0.011;
  const tall = CITY.bed + 0.002;
  const profile = [[rim, 0], [rim, tall * 0.62], [rim - 0.0016, tall * 0.8], [rim - 0.0046, tall], [0.0006, tall], [0.0006, CITY.bed - 0.002]];
  const ring = profile.map(([o, y]) => [[-x - o, y, z + o], [x + o, y, z + o], [x + o, y, -z - o], [-x - o, y, -z - o]]);
  let far = 0;
  for (let k = 0; k < profile.length - 1; k += 1) {
    const step = Math.hypot(profile[k + 1][0] - profile[k][0], profile[k + 1][1] - profile[k][1]);
    for (let i = 0; i < 4; i += 1) {
      const j = (i + 1) % 4;
      const wide = i % 2 ? 2 * z : 2 * x;
      plate.quad(ring[k][i], ring[k][j], ring[k + 1][j], ring[k + 1][i], { uv: [[0, far], [wide, far], [wide, far + step], [0, far + step]] });
    }
    far += step;
  }
}

/** The ground as one sheet over the whole block, cut to the land by the paint. */
export function buildGround(plan, ground) {
  const nx = 124;
  const nz = 100;
  const rows = [];
  for (let j = 0; j <= nz; j += 1) rows.push(Array.from({ length: nx + 1 }, (_, i) => { const x = lerp(-CITY.x, CITY.x, i / nx); const z = lerp(CITY.z, -CITY.z, j / nz); return [x, groundAt(plan.shore, x, z), z]; }));
  ground.sheet(rows, { uv: (i, j) => [rows[j][i][0], rows[j][i][2]] });
}

// ------------------------------------------------------------------- bridges

/** The stone arches: deck, steps, the arch below and balustrades. */
export function buildArches(plan, { deck, stone }) {
  for (const bridge of BRIDGES) {
    if (bridge.rises) continue;
    const { x, z, way, wide, half } = bridge;
    const c = Math.cos(way);
    const s = Math.sin(way);
    const on = (u, y, v) => [x + u * c + v * s, y, z - u * s + v * c];
    const reach = reachOf(bridge);
    const steps = 26;
    const top = (u) => CITY.water + deckAt(bridge, u);
    const soffit = (u) => { const t = clamp(Math.abs(u) / (half - 0.0008)); return CITY.water - 0.006 + (bridge.clear + 0.006) * Math.sqrt(Math.max(0, 1 - t ** 2.4)); };
    const us = Array.from({ length: steps + 1 }, (_, k) => lerp(-reach, reach, k / steps));
    deck.sheet([wide / 2, -wide / 2].map((v) => us.map((u) => on(u, top(u), v))), { uv: (i, j) => [us[i], j ? wide / 2 : -wide / 2], extra: [1, 0, 0, 0] });
    for (const side of [1, -1]) {
      const v = side * wide / 2;
      const inner = us.filter((u) => Math.abs(u) < half);
      const edge = [-half + 0.0008, ...inner, half - 0.0008];
      const face = (list, low) => { for (let k = 0; k < list.length - 1; k += 1) { const [a, b] = side > 0 ? [list[k], list[k + 1]] : [list[k + 1], list[k]]; stone.quad(on(a, low(a), v), on(b, low(b), v), on(b, top(b), v), on(a, top(a), v), { colour: light(0xc98d6c) }); } };
      face(edge, soffit);
      face([-reach, -half + 0.0008], () => CITY.quay - 0.002);
      face([half - 0.0008, reach], () => CITY.quay - 0.002);
      // The arch's ring of white stone, and the parapet's rail on its balusters.
      const rim = (at, y, r) => stone.bar(at[0], at[1], r, { colour: STONE, sides: 4 });
      for (let k = 0; k < edge.length - 1; k += 1) rim([on(edge[k], soffit(edge[k]) + 0.0003, v), on(edge[k + 1], soffit(edge[k + 1]) + 0.0003, v)], 0, 0.0005);
      for (let k = 0; k < us.length - 1; k += 1) {
        const [a, b] = [us[k], us[k + 1]];
        stone.bar(on(a, top(a) + 0.0036, v * 0.96), on(b, top(b) + 0.0036, v * 0.96), 0.00042, { colour: STONE, sides: 4 });
        stone.bar(on(a, top(a) + 0.0002, v * 0.98), on(b, top(b) + 0.0002, v * 0.98), 0.0005, { colour: STONE, sides: 4 });
        stone.bar(on(a, top(a), v * 0.96), on(a, top(a) + 0.0036, v * 0.96), 0.00026, { colour: STONE, sides: 4 });
        stone.bar(on((a + b) / 2, top((a + b) / 2), v * 0.96), on((a + b) / 2, top((a + b) / 2) + 0.0036, v * 0.96), 0.0002, { colour: STONE, sides: 4 });
      }
      for (const u of [-reach, reach]) stone.lathe(on(u, top(u), v * 0.96), [[0.001, 0], [0.001, 0.004], [0.0013, 0.0042], [0.0013, 0.0047], [0.0005, 0.0053], [0, 0.0054]], 6, { colour: STONE });
    }
    // The arch seen from below.
    const under = Array.from({ length: 15 }, (_, k) => lerp(-half + 0.0008, half - 0.0008, k / 14));
    deck.sheet([-wide / 2, wide / 2].map((v) => under.map((u) => on(u, soffit(u), v))), { uv: (i, j) => [under[i], j * wide], extra: [2, 0, 0, 0] });
  }
}

/** Where a rising bridge's leaf turns: from the middle, and how high over the water. */
export const HINGE = { from: 0.0025, down: 0.0036 };
/** How far a leaf lifts (radians). */
export const LEAF_TURN = 1.2;

/**
 * One leaf of a rising bridge in axes of its own: the hinge at the origin, the
 * leaf along -u towards the middle of the canal. `long` its length.
 */
export function buildLeaf(bridge, { deck, stone }) {
  const { half, wide } = bridge;
  const hinge = half + HINGE.from;
  const y0 = deckAt(bridge, hinge) - HINGE.down;
  const n = 14;
  const us = Array.from({ length: n + 1 }, (_, k) => lerp(hinge, 0.0002, k / n));
  // The leaf's own x runs from the hinge out over the water.
  const on = (u, y, v) => [hinge - u, y, v];
  const top = (u) => deckAt(bridge, u) - y0 - HINGE.down * 0;
  const thick = (u) => lerp(0.0011, 0.0042, smoothstep(0, 1, u / hinge));
  deck.sheet([wide / 2, -wide / 2].map((v) => us.map((u) => on(u, top(u), v))), { uv: (i, j) => [us[i], j ? wide / 2 : -wide / 2], extra: [3, 0, 0, 0] });
  const girder = light(0x2f5a56);
  const pale = light(0x6fa39a);
  for (const side of [1, -1]) {
    const v = side * wide / 2;
    for (let k = 0; k < n; k += 1) {
      const [a, b] = side > 0 ? [us[k], us[k + 1]] : [us[k + 1], us[k]];
      stone.quad(on(a, top(a) - thick(a), v), on(b, top(b) - thick(b), v), on(b, top(b) + 0.0004, v), on(a, top(a) + 0.0004, v), { colour: girder });
      stone.bar(on(us[k], top(us[k]) - thick(us[k]), v), on(us[k + 1], top(us[k + 1]) - thick(us[k + 1]), v), 0.0004, { colour: pale, sides: 4 });
      // The railing: posts, a rail, and crosses between.
      const r = (u, up) => on(u, top(u) + up, v * 0.965);
      stone.bar(r(us[k], 0), r(us[k], 0.0042), 0.00028, { colour: IRON, sides: 4 });
      stone.bar(r(us[k], 0.0042), r(us[k + 1], 0.0042), 0.0003, { colour: IRON, sides: 4 });
      stone.bar(r(us[k], 0.0004), r(us[k + 1], 0.0038), 0.00013, { colour: IRON, sides: 3 });
      stone.bar(r(us[k], 0.0038), r(us[k + 1], 0.0004), 0.00013, { colour: IRON, sides: 3 });
    }
  }
  // The underside, and the ribs under it, seen when it stands open.
  deck.sheet([-wide / 2, wide / 2].map((v) => us.map((u) => on(u, top(u) - thick(u) * 0.72, v))), { uv: (i, j) => [us[i], j * wide], extra: [4, 0, 0, 0] });
  for (const v of [-0.3, 0, 0.3]) for (let k = 0; k < n; k += 1) stone.bar(on(us[k], top(us[k]) - thick(us[k]), v * wide), on(us[k + 1], top(us[k + 1]) - thick(us[k + 1]), v * wide), 0.0005, { colour: girder, sides: 4 });
  for (let k = 1; k < n; k += 2) stone.bar(on(us[k], top(us[k]) - thick(us[k]) * 0.9, -wide / 2), on(us[k], top(us[k]) - thick(us[k]) * 0.9, wide / 2), 0.0004, { colour: pale, sides: 4 });
  // Its end.
  stone.quad(on(0.0002, top(0) - 0.0011, wide / 2), on(0.0002, top(0) - 0.0011, -wide / 2), on(0.0002, top(0), -wide / 2), on(0.0002, top(0), wide / 2), { colour: girder });
  return { y0, hinge, lamps: [0.28, 0.68].flatMap((t) => [1, -1].map((side) => { const u = hinge * (1 - t); return on(u, top(u), side * wide * 0.482); })) };
}

/** What stands still of a rising bridge: its ramps, its piers with the keeper's little houses, and where its barriers and lamps are. */
export function buildPiers(bridge, { deck, stone, walls, roofs }) {
  const { x, z, way, wide, half } = bridge;
  const c = Math.cos(way);
  const s = Math.sin(way);
  const on = (u, y, v) => [x + u * c + v * s, y, z - u * s + v * c];
  const top = (u) => CITY.water + deckAt(bridge, u);
  const reach = reachOf(bridge);
  const hinge = half + HINGE.from;
  const lamps = [];
  const barriers = [];
  for (const end of [1, -1]) {
    const us = Array.from({ length: 9 }, (_, k) => end * lerp(hinge, reach, k / 8));
    const rows = [wide / 2, -wide / 2].map((v) => us.map((u) => on(u, top(u), v)));
    deck.sheet(rows, { uv: (i, j) => [us[i], j ? wide / 2 : -wide / 2], extra: [1, 0, 0, 0], flip: end < 0 });
    for (const side of [1, -1]) {
      const v = side * wide / 2;
      for (let k = 0; k < 8; k += 1) {
        const flip = (side > 0) === (end > 0);
        const [a, b] = flip ? [us[k], us[k + 1]] : [us[k + 1], us[k]];
        stone.quad(on(a, CITY.quay - 0.003, v), on(b, CITY.quay - 0.003, v), on(b, top(b), v), on(a, top(a), v), { colour: STONE.map((q) => q * 0.86) });
        stone.bar(on(us[k], top(us[k]) + 0.0034, v), on(us[k + 1], top(us[k + 1]) + 0.0034, v), 0.0005, { colour: STONE, sides: 4 });
        stone.bar(on(us[k], top(us[k]), v), on(us[k], top(us[k]) + 0.0034, v), 0.0003, { colour: STONE, sides: 4 });
      }
      // The piers out of the water, their heads of stone and a lamp on each.
      const pier = on(end * (half - 0.0015), 0, side * (wide / 2 + 0.0035));
      const y = top(end * hinge);
      stone.lathe([pier[0], CITY.bed, pier[2]], [[0.0052, 0], [0.0052, y - CITY.bed - 0.002], [0.006, y - CITY.bed - 0.0015], [0.006, y - CITY.bed + 0.0005], [0.0046, y - CITY.bed + 0.001], [0.0044, y - CITY.bed + 0.0042], [0.005, y - CITY.bed + 0.0046], [0.005, y - CITY.bed + 0.0054], [0, y - CITY.bed + 0.0056]], 8, { colour: STONE.map((q) => q * 0.94), turn: way + Math.PI / 8 });
      lamps.push({ at: [pier[0], y + 0.0056, pier[2]], tall: 0.0115 });
    }
    // The keeper's house: glass all round under a small green roof.
    const hut = on(end * (half + 0.0105), 0, end * (wide / 2 + 0.0062));
    const base = groundAt_(bridge, end);
    walls.box([hut[0], base + 0.0045, hut[2]], [0.0075, 0.011, 0.0075], way, { colour: light(0xeadfca), extra: [0.0075, 0.011, 401 + (end > 0 ? 1 : 2), WALL.house], uv: [[0, 0], [0.0075, 0], [0.0075, 0.011], [0, 0.011]], skip: ['bottom', 'top'] });
    roofs.lathe([hut[0], base + 0.0098, hut[2]], [[0.0064, 0], [0.0062, 0.0004], [0.0034, 0.0032], [0.0008, 0.0052], [0.0003, 0.0078], [0, 0.0079]], 8, { colour: light(0x5f9a86), extra: [0, 0, 0, 2], turn: way + Math.PI / 8 });
    for (const side of [1, -1]) barriers.push({ at: on(end * (reach - 0.004), top(end * (reach - 0.004)), side * (wide / 2 - 0.0012)), way: way + (side > 0 ? Math.PI : 0) });
  }
  return { lamps, barriers };
}
const groundAt_ = () => CITY.quay;

// ----------------------------------------------------- the basilica, its tower

/** The basilica on the great square: a nave, five domes, a front of arches, and the tower with its bell and clock. */
export function buildLandmarks(plan, { walls, roofs, stone, gold }) {
  const { x, z, turn, w, d } = BASILICA;
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  const y = groundAt(plan.shore, x, z) - 0.001;
  const on = (u, up, v) => [x + u * c + v * s, y + up, z - u * s + v * c];
  const marble = light(0xf0e8da);
  const pale = light(0xe3cdb8);
  const lead = light(0x8fa7a6);
  const wall = (at, size, code = WALL.church) => walls.box(on(...at), size, turn, { colour: pale, extra: [size[0], size[1], 77, code], uv: [[0, 0], [size[0], 0], [size[0], size[1]], [0, size[1]]], skip: ['bottom'] });
  // Its front looks down the square, towards the person who put the city down.
  wall([0, 0.011, 0], [w, 0.022, d]);
  wall([0, 0.0255, -0.001], [w * 0.74, 0.008, d * 0.74]);
  stone.box(on(0, 0.0222, 0), [w + 0.0016, 0.0009, d + 0.0016], turn, { colour: marble });
  // Five doorways under round arches, gold in each, and pointed gables over them.
  for (let k = -2; k <= 2; k += 1) {
    const u = (k * w) / 5.4;
    const r = k === 0 ? 0.0052 : 0.0042;
    const tall = k === 0 ? 0.0092 : 0.0078;
    const face = d / 2;
    for (const [grow, out, colour, soup] of [[1.24, 0.0011, marble, stone], [1.0, 0.0015, light(0xd9a441), gold], [0.78, 0.0018, light(0x33231c), stone]]) {
      const arc = Array.from({ length: 13 }, (_, i) => { const a = Math.PI * (1 - i / 12); return [Math.cos(a) * r * grow, tall + Math.sin(a) * r * grow]; });
      const outline = [[-r * grow, 0], ...arc.slice(0), [r * grow, 0]];
      for (let i = 0; i < outline.length - 1; i += 1) soup.tri(on(u, 0.0001, face + out), on(u + outline[i + 1][0], outline[i + 1][1], face + out), on(u + outline[i][0], outline[i][1], face + out), { colour, normal: [s, 0, c] });
    }
    for (const side of [-1, 1]) stone.bar(on(u + side * r * 1.3, 0, face + 0.0022), on(u + side * r * 1.3, tall, face + 0.0022), 0.0006, { colour: marble, sides: 6 });
    const gable = on(u, 0.0222, face - 0.001);
    stone.tri(on(u - r * 1.25, 0.0226, face + 0.0004), on(u + r * 1.25, 0.0226, face + 0.0004), on(u, 0.0226 + r * 1.35, face + 0.0004), { colour: marble, normal: [s, 0, c] });
    stone.tri(on(u + r * 1.25, 0.0226, face - 0.0008), on(u - r * 1.25, 0.0226, face - 0.0008), on(u, 0.0226 + r * 1.35, face - 0.0008), { colour: marble, normal: [-s, 0, -c] });
    gold.lathe([gable[0], y + 0.0226 + r * 1.3, gable[2]], [[0.0004, 0], [0.0005, 0.001], [0, 0.002]], 5, { colour: light(0xf0c050) });
  }
  // Domes on their drums: the middle one highest.
  for (const [u, v, r, up] of [[0, 0, 0.0116, 0.0295], [w * 0.31, 0, 0.0082, 0.0275], [-w * 0.31, 0, 0.0082, 0.0275], [0, d * 0.3, 0.0082, 0.0275], [0, -d * 0.3, 0.0082, 0.0275]]) {
    const at = on(u, up - 0.0065, v);
    walls.lathe(at, [[r * 0.98, 0], [r * 0.98, 0.0065]], 20, { colour: pale, extra: [r * 6.2, 0.0065, 31, WALL.church] });
    stone.lathe([at[0], at[1] + 0.0065, at[2]], [[r * 1.06, 0], [r * 1.06, 0.0007], [r, 0.0009]], 20, { colour: marble });
    const dome = Array.from({ length: 11 }, (_, k) => { const t = k / 10; const a = t * Math.PI / 2; return [r * Math.cos(a) * (1 + 0.1 * Math.sin(a * 2)), 0.0009 + r * 1.16 * Math.sin(a) + 0.0014 * t ** 6]; });
    roofs.lathe([at[0], at[1] + 0.0065, at[2]], dome, 24, { colour: lead, extra: [0, 0, 0, 2] });
    const tip = at[1] + 0.0065 + 0.0009 + r * 1.16 + 0.0012;
    stone.lathe([at[0], tip, at[2]], [[0.0016, 0], [0.0015, 0.0022], [0.0018, 0.0024], [0.0006, 0.0038], [0, 0.0039]], 8, { colour: marble });
    gold.lathe([at[0], tip + 0.0038, at[2]], [[0.0002, 0], [0.0008, 0.0009], [0.0002, 0.0018], [0.00015, 0.0042], [0, 0.0043]], 6, { colour: light(0xf0c050) });
  }

  // The bell tower: brick ribs, a white belfry with open arches, a green spire and a gold star.
  const t = TOWER;
  const base = groundAt(plan.shore, t.x, t.z) - 0.001;
  const shaft = t.tall * 0.6;
  walls.box([t.x, base + shaft / 2, t.z], [t.w, shaft, t.w], 0, { colour: light(0xa9543a), extra: [t.w, shaft, 5, WALL.tower], uv: [[0, 0], [t.w, 0], [t.w, shaft], [0, shaft]], skip: ['bottom', 'top'] });
  stone.box([t.x, base + 0.002, t.z], [t.w + 0.003, 0.004, t.w + 0.003], 0, { colour: STONE, skip: ['bottom'] });
  const bell = base + shaft;
  stone.box([t.x, bell + 0.0009, t.z], [t.w + 0.0026, 0.0018, t.w + 0.0026], 0, { colour: marble });
  const open = 0.0135;
  for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) stone.box([t.x + i * (t.w / 2 - 0.0012), bell + 0.0018 + open / 2, t.z + j * (t.w / 2 - 0.0012)], [0.0024, open, 0.0024], 0, { colour: marble });
  for (const k of [-1, 1]) for (const [dx, dz] of [[1, 0], [0, 1]]) stone.bar([t.x + dx * k * 0.0019 + dz * (t.w / 2 - 0.0008), bell + 0.0018, t.z + dz * k * 0.0019 + dx * (t.w / 2 - 0.0008)], [t.x + dx * k * 0.0019 + dz * (t.w / 2 - 0.0008), bell + 0.0018 + open, t.z + dz * k * 0.0019 + dx * (t.w / 2 - 0.0008)], 0.0004, { colour: marble, sides: 5 });
  for (const k of [-1, 1]) for (const [dx, dz] of [[1, 0], [0, 1]]) stone.bar([t.x + dx * k * 0.0019 - dz * (t.w / 2 - 0.0008), bell + 0.0018, t.z + dz * k * 0.0019 - dx * (t.w / 2 - 0.0008)], [t.x + dx * k * 0.0019 - dz * (t.w / 2 - 0.0008), bell + 0.0018 + open, t.z + dz * k * 0.0019 - dx * (t.w / 2 - 0.0008)], 0.0004, { colour: marble, sides: 5 });
  const crown = bell + 0.0018 + open;
  stone.box([t.x, crown + 0.001, t.z], [t.w + 0.0028, 0.002, t.w + 0.0028], 0, { colour: marble });
  const attic = 0.0105;
  walls.box([t.x, crown + 0.002 + attic / 2, t.z], [t.w * 0.94, attic, t.w * 0.94], 0, { colour: light(0xc06a4a), extra: [t.w * 0.94, 0.0039, 6, WALL.tower], uv: [[0, 0], [t.w * 0.94, 0], [t.w * 0.94, attic], [0, attic]], skip: ['bottom'] });
  stone.box([t.x, crown + 0.002 + attic + 0.0005, t.z], [t.w + 0.001, 0.001, t.w + 0.001], 0, { colour: marble });
  const foot = crown + 0.003 + attic;
  const spire = 0.027;
  const q = t.w * 0.47;
  const tip = [t.x, foot + spire, t.z];
  const base4 = [[-q, q], [q, q], [q, -q], [-q, -q]].map(([a, b]) => [t.x + a, foot, t.z + b]);
  for (let k = 0; k < 4; k += 1) roofs.tri(base4[k], base4[(k + 1) % 4], tip, { colour: light(0x4f8f7c), extra: [0, 0, 0, 2], uv: [[0, 0], [q * 2, 0], [q, spire]] });
  gold.lathe([t.x, foot + spire - 0.0006, t.z], [[0.0002, 0], [0.0012, 0.0013], [0.0002, 0.0026], [0.00016, 0.0062], [0, 0.0063]], 7, { colour: light(0xf4c84e) });
  return {
    bell: { at: [t.x, bell + 0.0018 + open * 0.86, t.z], r: 0.0031 },
    clock: { y: base + shaft - 0.0095, r: 0.0042, x: t.x, z: t.z, out: t.w / 2 + 0.0003 },
    top: foot + spire,
  };
}

// ------------------------------------------------------------------ small things

/** Lamps, mooring poles, landing stages, wells, trees, stalls, café tables, and where washing hangs over a canal. */
export function buildSmall(plan, { stone, cloth, green }, rough = seeded(41)) {
  const { shore, walks, stages, houses, lines } = plan;
  const lamps = [];
  const poles = [];
  const washing = [];
  const free = (x, z) => { const o = walks.cellOf(x, z); return o >= 0 && walks.kind[o] === 1; };
  const nearBridge = (x, z, more) => BRIDGES.some((bridge) => Math.hypot(x - bridge.x, z - bridge.z) < bridge.half + more && Math.abs((x - bridge.x) * Math.sin(bridge.way) + (z - bridge.z) * Math.cos(bridge.way)) < bridge.wide / 2 + 0.004);

  // A lamp every few steps along the quays that people walk on.
  for (const line of lines) {
    let since = 0.02;
    for (let i = 0; i < line.length; i += 1) {
      const a = line[i];
      const b = line[(i + 1) % line.length];
      since += Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (since < 0.036) continue;
      const [gx, gz] = shore.way(...a);
      const at = [a[0] + gx * 0.0032, a[1] + gz * 0.0032];
      if (Math.abs(a[0]) > CITY.x - 0.008 || Math.abs(a[1]) > CITY.z - 0.008 || !free(...at) || nearBridge(...a, 0.03)) continue;
      since = 0;
      lamps.push({ at: [at[0], groundAt(shore, ...at), at[1]], tall: 0.0125 });
    }
  }
  for (const { at, r, has } of SQUARES) {
    const count = has === 'basilica' ? 9 : 4;
    for (let k = 0; k < count; k += 1) {
      const a = (k / count) * Math.PI * 2 + 0.4;
      const x = at[0] + Math.sin(a) * r * 0.86;
      const z = at[1] + Math.cos(a) * r * 0.86;
      if (free(x, z) && !lamps.some((lamp) => Math.hypot(lamp.at[0] - x, lamp.at[2] - z) < 0.018)) lamps.push({ at: [x, groundAt(shore, x, z), z], tall: 0.0135 });
    }
  }
  // A lantern at the head of each arch.
  for (const bridge of BRIDGES) if (!bridge.rises) for (const side of [1, -1]) { const u = side * reachOf(bridge) * 0.98; const v = side * bridge.wide * 0.48; lamps.push({ at: [bridge.x + u * Math.cos(bridge.way) + v * Math.sin(bridge.way), CITY.water + deckAt(bridge, u) + 0.0046, bridge.z - u * Math.sin(bridge.way) + v * Math.cos(bridge.way)], tall: 0.0085 }); }

  const STRIPES = [[light(0xb8322a), light(0xf3ead8)], [light(0x2a5fa0), light(0xf3ead8)], [light(0x2f7a58), light(0xf3ead8)], [light(0xd59a2c), light(0x2d3a52)]];
  // The landing stages: planks on piles, a lantern, and striped poles to lie between.
  for (const stage of stages) {
    const { x, z, out } = stage;
    const turn = Math.atan2(out[0], out[1]);
    const y = CITY.water + 0.0036;
    const deep = 0.0075;
    stone.box([x + out[0] * deep / 2, y, z + out[1] * deep / 2], [0.022, 0.0009, deep], turn, { colour: light(0x8a6a48) });
    const across = [Math.cos(turn), -Math.sin(turn)];
    for (const k of [-1, 1]) {
      const p = [x + across[0] * k * 0.0098 + out[0] * deep * 0.92, z + across[1] * k * 0.0098 + out[1] * deep * 0.92];
      stone.bar([p[0], CITY.bed, p[1]], [p[0], y + 0.0045, p[1]], 0.0006, { colour: WOOD, sides: 5 });
      poles.push({ at: [x + across[0] * k * 0.0165 + out[0] * 0.0068, 0, z + across[1] * k * 0.0165 + out[1] * 0.0068], tall: 0.0165 + 0.003 * rough(), colours: STRIPES[stages.indexOf(stage) % 4] });
    }
    lamps.push({ at: [x + across[0] * 0.0085 + out[0] * 0.0012, y, z + across[1] * 0.0085 + out[1] * 0.0012], tall: 0.0115 });
  }
  for (const house of houses) {
    if (!house.wet || house.kind !== 'palace') continue;
    const s = Math.sin(house.turn);
    const c = Math.cos(house.turn);
    const colours = STRIPES[house.seed % 4];
    for (const k of [-1.5, -0.5, 0.5, 1.5]) { const u = k * house.w * 0.24; const v = house.d / 2 + 0.0075 + (Math.abs(k) > 1 ? 0 : 0.0018); poles.push({ at: [house.x + u * c + v * s, 0, house.z - u * s + v * c], tall: 0.0155 + 0.004 * rough(), colours }); }
  }
  for (const { at, tall, colours } of poles) {
    const lean = [(rough() - 0.5) * 0.0016, (rough() - 0.5) * 0.0016];
    const n = 12;
    const from = CITY.water - 0.004;
    for (let k = 0; k < n; k += 1) { const p = (t) => [at[0] + lean[0] * t, from + (tall + 0.004) * t, at[2] + lean[1] * t]; stone.bar(p(k / n), p((k + 1) / n), 0.00062, { colour: colours[k % 2], sides: 6 }); }
    stone.lathe([at[0] + lean[0], from + tall + 0.004, at[2] + lean[1]], [[0.0008, 0], [0.0008, 0.0006], [0.0004, 0.0011], [0, 0.0014]], 6, { colour: colours[0] });
  }

  // Trees, wells, stalls and tables on the squares.
  const tree = (x, z, size) => {
    const y = groundAt(shore, x, z);
    stone.bar([x, y - 0.0005, z], [x + 0.0006, y + size * 0.8, z], 0.0009, { colour: light(0x7a6650), sides: 6, thin: 0.0005 });
    for (let k = 0; k < 13; k += 1) {
      const a = k * 2.4;
      const r = size * 0.115 * Math.sqrt(k) * (0.9 + 0.3 * rough());
      green.lathe([x + Math.sin(a) * r, y + size * (0.98 - 0.045 * k * (0.6 + 0.6 * rough())), z + Math.cos(a) * r], leafy(size * (0.2 + 0.09 * rough())), 7, { colour: [light(0x5c8a43), light(0x4c7a3c), light(0x74994c)][k % 3], extra: [rough() * 6, 0, 0, 0], turn: rough() * 3 });
    }
  };
  for (const { at, r, has, id } of SQUARES) {
    const y = groundAt(shore, ...at);
    if (has === 'well') { stone.lathe([at[0], y, at[1]], [[0.0052, 0], [0.0052, 0.0008], [0.0044, 0.0009], [0.0044, 0.0017], [0.0025, 0.0018], [0.0023, 0.003], [0.0028, 0.0046], [0.0028, 0.0052], [0.0021, 0.0052], [0.002, 0.004]], 10, { colour: STONE }); stone.lathe([at[0], y + 0.0042, at[1]], [[0.002, 0], [0, 0.0001]], 10, { colour: light(0x18262a) }); }
    if (has === 'tree') { stone.lathe([at[0], y, at[1]], [[0.0068, 0], [0.0068, 0.0014], [0.006, 0.0015], [0.0058, 0.0009], [0, 0.0009]], 14, { colour: STONE }); tree(at[0], at[1], 0.0215); }
    if (id === 'west' || id === 'south' || id === 'back') for (const [dx, dz] of [[-0.6, 0.45], [0.62, -0.38]]) if (free(at[0] + dx * r, at[1] + dz * r)) tree(at[0] + dx * r, at[1] + dz * r, 0.0155);
    if (has === 'market') {
      const cloths = [light(0xc7432f), light(0x2f6e8f), light(0xd9962c), light(0x3d8a5a), light(0xb03a5b)];
      const fruit = [light(0xe2571e), light(0xf2b01e), light(0x9ab83a), light(0xb8202e), light(0x7a3f8c)];
      for (let k = 0; k < 6; k += 1) {
        const a = (k / 6) * Math.PI * 2 + 0.3;
        const [sx, sz] = [at[0] + Math.sin(a) * r * 0.55, at[1] + Math.cos(a) * r * 0.55];
        stall(stone, cloth, [sx, groundAt(shore, sx, sz), sz], a + Math.PI / 2 * 0 + Math.PI, cloths[k % 5], fruit, rough);
      }
    }
    if (has === 'basilica') {
      // The café's tables under their white umbrellas along one side of the square.
      for (let k = 0; k < 9; k += 1) {
        const px = at[0] - r * 0.62 + (k % 3) * 0.0105;
        const pz = at[1] + r * 0.42 + Math.floor(k / 3) * 0.0098;
        if (!free(px, pz)) continue;
        const py = groundAt(shore, px, pz);
        stone.lathe([px, py, pz], [[0.0009, 0], [0.0002, 0.0002], [0.0002, 0.0034], [0.0018, 0.0035], [0.0018, 0.0038], [0, 0.0038]], 8, { colour: light(0xd8d2c4) });
        stone.bar([px, py + 0.0038, pz], [px, py + 0.0115, pz], 0.00016, { colour: WOOD, sides: 4 });
        cloth.lathe([px, py + 0.0092, pz], [[0.0044, 0], [0.0043, 0.0004], [0.0002, 0.0026], [0, 0.0026]], 8, { colour: k % 2 ? light(0xf4ecdc) : light(0xe8cf9a) });
        for (const q of [0.7, 2.8, 4.9]) stone.box([px + Math.sin(q + k) * 0.0031, py + 0.0011, pz + Math.cos(q + k) * 0.0031], [0.0013, 0.0022, 0.0013], q + k, { colour: light(0x7b2f2a) });
      }
      // A tall column on the waterfront with the city's gold cat on it, looking out for boats.
      const p = [at[0] + 0.012, at[1] - 0.098];
      if (shore.at(...p) > 0.004) { const py = groundAt(shore, ...p); stone.lathe([p[0], py, p[1]], [[0.0046, 0], [0.0046, 0.001], [0.0036, 0.0011], [0.0036, 0.0021], [0.0016, 0.0025], [0.00135, 0.0235], [0.0024, 0.0246], [0.0024, 0.0254], [0, 0.0255]], 10, { colour: STONE }); }
    }
  }
  // Small gardens behind the houses.
  let planted = 0;
  for (let k = 0; k < 900 && planted < 26; k += 1) {
    const x = (rough() * 2 - 1) * (CITY.x - 0.02);
    const z = (rough() * 2 - 1) * (CITY.z - 0.02);
    if (shore.at(x, z) < 0.03 || SQUARES.some((square) => Math.hypot(x - square.at[0], z - square.at[1]) < square.r + 0.004)) continue;
    if (![[0, 0], [0.006, 0], [-0.006, 0], [0, 0.006], [0, -0.006]].every(([a, b]) => free(x + a, z + b))) continue;
    tree(x, z, 0.011 + 0.005 * rough());
    planted += 1;
  }

  // Washing across the narrow canals, from window to window.
  for (const course of plan.courses) {
    if (course.id === 'grand') continue;
    for (let s = 0.03; s < course.long - 0.03 && washing.length < 13; s += 0.043) {
      const { x, z, way } = course.at(s);
      if (Math.abs(x) > CITY.x - 0.03 || Math.abs(z) > CITY.z - 0.03 || nearBridge(x, z, 0.0) || BRIDGES.some((bridge) => Math.hypot(x - bridge.x, z - bridge.z) < 0.028)) continue;
      const ends = [1, -1].map((side) => { for (let far = course.half * 0.8; far < course.half + 0.02; far += 0.0008) { const p = [x + Math.cos(way) * far * side, z - Math.sin(way) * far * side]; const house = houses.find((one) => { const dx = p[0] - one.x; const dz = p[1] - one.z; const c = Math.cos(one.turn); const q = Math.sin(one.turn); return Math.abs(dx * c - dz * q) < one.w / 2 && Math.abs(dx * q + dz * c) < one.d / 2; }); if (house) return { p, high: house.y + house.h }; } return null; });
      if (!ends[0] || !ends[1]) continue;
      const y = Math.min(ends[0].high, ends[1].high) - 0.007 - 0.006 * rough();
      if (y < CITY.water + 0.026) continue;
      washing.push({ a: [ends[0].p[0], y, ends[0].p[1]], b: [ends[1].p[0], y + 0.001, ends[1].p[1]], seed: Math.floor(rough() * 1e5) });
    }
  }
  return { lamps, washing };
}

const leafy = (r) => [[0, -r * 0.62], [r * 0.6, -r * 0.5], [r * 0.95, -r * 0.05], [r * 0.82, r * 0.42], [r * 0.42, r * 0.74], [0, r * 0.84]];

/** A market stall: four posts, a striped awning, and crates of fruit. */
function stall(stone, cloth, at, turn, colour, fruit, rand) {
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  const on = (x, y, z) => [at[0] + x * c + z * s, at[1] + y, at[2] - x * s + z * c];
  const [w, d] = [0.0058, 0.0036];
  for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) stone.bar(on(i * w, 0, j * d), on(i * w, j > 0 ? 0.0078 : 0.0092, j * d), 0.0002, { colour: WOOD, sides: 4 });
  const n = 6;
  const white = light(0xf6efe2);
  for (let k = 0; k < n; k += 1) {
    const [a, b] = [lerp(-w, w, k / n), lerp(-w, w, (k + 1) / n)];
    const tint = k % 2 ? white : colour;
    cloth.quad(on(a, 0.0076, d * 1.35), on(b, 0.0076, d * 1.35), on(b, 0.0094, -d), on(a, 0.0094, -d), { colour: tint });
    cloth.quad(on(a, 0.0064, d * 1.36), on(b, 0.0064, d * 1.36), on(b, 0.0076, d * 1.35), on(a, 0.0076, d * 1.35), { colour: tint });
  }
  stone.box(on(0, 0.0016, 0), [w * 1.9, 0.0032, d * 1.5], turn, { colour: WOOD });
  for (let k = 0; k < 5; k += 1) stone.box(on(lerp(-w, w, (k + 0.5) / 5), 0.0036, 0), [w * 0.33, 0.0011, d * 1.35], turn, { colour: fruit[(k + Math.floor(rand() * 5)) % 5] });
}
