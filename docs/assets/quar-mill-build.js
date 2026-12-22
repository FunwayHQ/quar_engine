/**
 * The Red Mill of Chisinau as it may have stood after 1902, built from its
 * measures: read off photographs of the building as it is (Wikimedia Commons,
 * 2017 to 2024, flattened to scale), an aerial picture and its bricks. No
 * photograph is used in it. Metres; x to the right as its front is seen, y up
 * from the pavement, +z out of the front (to the north-east, 52.7 degrees).
 *
 * `ruin` builds it as it stands now: the great roof gone, the windows walled
 * up with rubble, iron ties round every floor, an awning over the pavement.
 */
export const MILL = {
  half: 8.15, deep: 5.85, wing: 5.2, wingFront: 5.45, wingBack: -4.8,
  ledge: 6.67, eave: 14.93, ridge: 17.55, wingEave: 10, wingRidge: 12.2,
  front: 52.7, latitude: 47.034494, longitude: 28.838136,
};
const COURSE = 0.0751;
export const PARTS = ['brick', 'lime', 'stone', 'clay', 'roof', 'timber', 'paint', 'lattice', 'glass', 'iron', 'door', 'rubble', 'sheet', 'plaster', 'vine'];

export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const hash = (a, b = 0, c = 0) => { const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return s - Math.floor(s); };

/** Triangles of one material: places, normals, picture places in metres, a tone for each. */
class Soup {
  constructor() { this.position = []; this.normal = []; this.uv = []; this.color = []; this.index = []; }

  poly(points, normal, uvs, tone, triangles) {
    const at = this.position.length / 3;
    points.forEach((p, i) => { this.position.push(...p); this.normal.push(...normal); this.uv.push(...uvs[i]); this.color.push(...tone); });
    for (const t of triangles) {
      // (Whichever way round its corners were given, it faces the way its normal does.)
      const c = cross(sub(points[t[1]], points[t[0]]), sub(points[t[2]], points[t[0]])); const same = c[0] * normal[0] + c[1] * normal[1] + c[2] * normal[2] >= 0;
      this.index.push(at + t[0], at + t[same ? 1 : 2], at + t[same ? 2 : 1]);
    }
  }
}

export const makeSoups = (ids) => Object.fromEntries(ids.map((id) => [id, new Soup()]));
/** What stones, boards and walls are made with: each adds its triangles to the soup of its material. */
export function shaper(soups, triangulate) {
  const grey = (v) => [v, v, v];
  /** A flat side of the building: `o` where its middle meets the pavement, `u` to the right as it is seen, `n` out of it. */
  const face = (o, u, n, uv = 0) => ({ o, u, n, uv, at: (a, b, d = 0) => [o[0] + u[0] * a + n[0] * d, o[1] + b, o[2] + u[2] * a + n[2] * d] });
  /** A quad seen from its front, anticlockwise. */
  const quad = (id, a, b, c, d, { tone = 1, uv = null, normal = null } = {}) => {
    const n = normal ?? unit(cross(sub(b, a), sub(d, a))); const l = Math.hypot(...sub(b, a)); const h = Math.hypot(...sub(d, a));
    const o = uv ?? [0, 0]; soups[id].poly([a, b, c, d], n, [[o[0], o[1]], [o[0] + l, o[1]], [o[0] + l, o[1] + h], [o[0], o[1] + h]], Array.isArray(tone) ? tone : grey(tone), [[0, 1, 2], [0, 2, 3]]);
  };
  /** A wall with openings cut in it. */
  const wall = (id, f, outline, holes, d = 0) => {
    const all = [outline, ...holes].flat(); const T = triangulate(outline, holes);
    soups[id].poly(all.map(([a, b]) => f.at(a, b, d)), f.n, all.map(([a, b]) => [a + f.uv, b]), grey(1), T);
  };
  /** A stone or a beam: a box with its edges worn off. Corner `o`, sides along `a`, `b`, `c` (a x b = c's way). */
  const box = (id, o, a, b, c, { worn = 0.008, tone = 1, seed = 0, skip = null } = {}) => {
    const L = [a, b, c].map((v) => Math.hypot(...v)); const D = [a, b, c].map(unit); const w = Math.min(worn, ...L.map((l) => l * 0.4)); const uv = [hash(seed, 1) * 3, hash(seed, 2) * 3];
    const p = (i, j, k) => add(o, D[0].map((_, q) => D[0][q] * i + D[1][q] * j + D[2][q] * k));
    const [X, Y, Z] = L; const lo = w; const S = soups[id]; const t = Array.isArray(tone) ? tone : grey(tone);
    const F = [
      ['+z', D[2], [p(lo, lo, Z), p(X - w, lo, Z), p(X - w, Y - w, Z), p(lo, Y - w, Z)], X, Y], ['-z', D[2].map((v) => -v), [p(X - w, lo, 0), p(lo, lo, 0), p(lo, Y - w, 0), p(X - w, Y - w, 0)], X, Y],
      ['+x', D[0], [p(X, lo, Z - w), p(X, lo, lo), p(X, Y - w, lo), p(X, Y - w, Z - w)], Z, Y], ['-x', D[0].map((v) => -v), [p(0, lo, lo), p(0, lo, Z - w), p(0, Y - w, Z - w), p(0, Y - w, lo)], Z, Y],
      ['+y', D[1], [p(lo, Y, Z - w), p(X - w, Y, Z - w), p(X - w, Y, lo), p(lo, Y, lo)], X, Z], ['-y', D[1].map((v) => -v), [p(lo, 0, lo), p(X - w, 0, lo), p(X - w, 0, Z - w), p(lo, 0, Z - w)], X, Z],
    ];
    for (const [name, n, q, l, h] of F) if (!skip?.includes(name)) S.poly(q, n, [[uv[0], uv[1]], [uv[0] + l, uv[1]], [uv[0] + l, uv[1] + h], [uv[0], uv[1] + h]], t, [[0, 1, 2], [0, 2, 3]]);
    if (w > 0.002) {
      // The worn edges, sloping between two faces.
      const E = [];
      const e = (n1, n2, a1, a2, a3, a4) => E.push([unit(add(n1, n2)), [a1, a2, a3, a4]]);
      const m = (v) => v.map((k) => -k);
      e(D[2], D[0], p(X - w, lo, Z), p(X, lo, Z - w), p(X, Y - w, Z - w), p(X - w, Y - w, Z)); e(D[2], m(D[0]), p(0, lo, Z - w), p(lo, lo, Z), p(lo, Y - w, Z), p(0, Y - w, Z - w));
      e(D[2], D[1], p(lo, Y - w, Z), p(X - w, Y - w, Z), p(X - w, Y, Z - w), p(lo, Y, Z - w)); e(D[2], m(D[1]), p(lo, 0, Z - w), p(X - w, 0, Z - w), p(X - w, lo, Z), p(lo, lo, Z));
      e(D[0], D[1], p(X, Y - w, Z - w), p(X, Y - w, lo), p(X - w, Y, lo), p(X - w, Y, Z - w)); e(m(D[0]), D[1], p(0, Y - w, lo), p(0, Y - w, Z - w), p(lo, Y, Z - w), p(lo, Y, lo));
      e(D[0], m(D[1]), p(X - w, 0, Z - w), p(X - w, 0, lo), p(X, lo, lo), p(X, lo, Z - w)); e(m(D[0]), m(D[1]), p(lo, 0, lo), p(lo, 0, Z - w), p(0, lo, Z - w), p(0, lo, lo));
      for (const [n, q] of E) S.poly(q, n, q.map((_, i) => [uv[0] + (i % 3 ? l0(q) : 0), uv[1] + (i > 1 ? w : 0)]), t.map((v) => v * 1.04), [[0, 1, 2], [0, 2, 3]]);
      for (const i of [0, 1]) for (const j of [0, 1]) for (const k of [0, 1]) { const far = (on, l) => (on ? l : 0); const near = (on, l) => (on ? l - w : w); S.poly([p(far(i, X), near(j, Y), near(k, Z)), p(near(i, X), far(j, Y), near(k, Z)), p(near(i, X), near(j, Y), far(k, Z))], unit(add(add(D[0].map((v) => (i ? v : -v)), D[1].map((v) => (j ? v : -v))), D[2].map((v) => (k ? v : -v)))), [uv, [uv[0] + w, uv[1]], [uv[0], uv[1] + w]], t, [[0, 1, 2]]); }
    }
  };
  const l0 = (q) => Math.hypot(...sub(q[1], q[0]));
  /** The same on a side of the building: from u0 to u1, v0 to v1, d0 to d1 out of it. */
  const block = (id, f, u0, u1, v0, v1, d0, d1, more) => box(id, f.at(u0, v0, d0), f.u.map((v) => v * (u1 - u0)), [0, v1 - v0, 0], f.n.map((v) => v * (d1 - d0)), more);
  /** A flat shape stood out from a side: its front and its edges. */
  const slab = (id, f, shape, d0, d1, { tone = 1, seed = 0, back = false } = {}) => {
    const T = triangulate(shape, []); const uv = [hash(seed, 3) * 3, hash(seed, 4) * 3]; const t = Array.isArray(tone) ? tone : grey(tone);
    soups[id].poly(shape.map(([a, b]) => f.at(a, b, d1)), f.n, shape.map(([a, b]) => [a + uv[0], b + uv[1]]), t, T);
    if (back) soups[id].poly(shape.map(([a, b]) => f.at(a, b, d0)), f.n.map((v) => -v), shape.map(([a, b]) => [a + uv[0], b + uv[1]]), t, T.map((q) => [q[0], q[2], q[1]]));
    shape.forEach(([a, b], i) => { const [c, e] = shape[(i + 1) % shape.length]; quad(id, f.at(a, b, d0), f.at(c, e, d0), f.at(c, e, d1), f.at(a, b, d1), { tone: t, uv }); });
  };
  /** A beam from one place to another, `w` wide and `h` deep, its top turned towards `up`. */
  const beam = (id, a, b, w, h, { up = [0, 1, 0], ...more } = {}) => {
    const c = sub(b, a); const s = unit(cross(up, c)); const t = unit(cross(c, s));
    box(id, add(a, s.map((v, i) => -v * w / 2 - t[i] * h / 2)), s.map((v) => v * w), t.map((v) => v * h), c, { worn: 0.004, ...more });
  };

  return { grey, face, quad, wall, box, block, slab, beam };
}

export function buildMill(triangulate, { ruin = false } = {}) {
  const M = MILL; const soups = makeSoups(PARTS); const { grey, face, quad, wall, box, block, slab, beam } = shaper(soups, triangulate);

  /* ---------------------------------------------------------------- openings */

  /** The top of an opening at `u` from its middle: flat, a low arch, or round. */
  const topAt = (o, u, w = o.w, y1 = o.y1) => {
    if (o.top === 'round') return y1 - w / 2 + Math.sqrt(Math.max(0, (w / 2) ** 2 - u * u));
    if (o.top === 'low') { const r = (w * w / 4 + o.rise ** 2) / (2 * o.rise); return y1 - r + Math.sqrt(Math.max(0, r * r - u * u)); }
    return y1;
  };
  /** An opening's edge, anticlockwise, drawn in by `inset`. */
  const edgeOf = (o, inset = 0) => {
    if (o.top === 'ring') return Array.from({ length: 24 }, (_, i) => { const a = (i / 24) * Math.PI * 2; return [o.u + Math.cos(a) * (o.w / 2 - inset), (o.y0 + o.y1) / 2 + Math.sin(a) * (o.w / 2 - inset)]; });
    const w = o.w - 2 * inset; const y1 = o.y1 - inset; const n = o.top === 'flat' ? 1 : o.top === 'round' ? 14 : 8; const P = [[o.u - w / 2, o.y0 + inset], [o.u + w / 2, o.y0 + inset]];
    for (let i = 0; i <= n; i += 1) { const u = o.top === 'round' ? Math.cos((i / n) * Math.PI) * w / 2 : w / 2 - (i / n) * w; P.push([o.u + u, topAt(o, u, w, y1)]); }
    return P;
  };
  let panes = 0;
  /** What fills it: the reveal, a frame, its bars and its panes, each pane set a little differently. */
  const window = (f, o, { deep = 0.2, jamb = 'brick', frame = 'paint', across = 2, up = 3, tone = 1, bars = 0.026 } = {}) => {
    const E = edgeOf(o); const n = E.length; const F = 0.055;
    E.forEach(([a, b], i) => { const [c, d] = E[(i + 1) % n]; const below = i === 0 && o.top !== 'ring'; quad(below ? 'stone' : jamb, f.at(c, d, -deep), f.at(a, b, -deep), f.at(a, b, 0), f.at(c, d, 0), { tone: below ? 0.8 : 0.82, uv: [a, b] }); });
    const I = edgeOf(o, F); const D = -deep + 0.045;
    E.forEach((p, i) => { const j = (i + 1) % n; const q = E[j]; const r = I[j]; const s = I[i]; quad(frame, f.at(...p, D), f.at(...q, D), f.at(...r, D), f.at(...s, D), { tone, normal: f.n }); quad(frame, f.at(...s, D), f.at(...r, D), f.at(...r, -deep - 0.02), f.at(...s, -deep - 0.02), { tone: tone * 0.9 }); });
    const w = o.w - 2 * F; const y0 = o.y0 + F; const inner = { ...o, y0, y1: o.y1 - F, w }; const H = o.y1 - F - y0; const mid = (o.y0 + o.y1) / 2;
    const top = (u) => (o.top === 'ring' ? mid + Math.sqrt(Math.max(0, (w / 2) ** 2 - u * u)) : topAt(inner, u, w, o.y1 - F)); const foot = (u) => (o.top === 'ring' ? mid - Math.sqrt(Math.max(0, (w / 2) ** 2 - u * u)) : y0);
    for (let i = 1; i < across; i += 1) { const u = -w / 2 + (i / across) * w; const wide = across === 2 ? bars * 1.7 : bars; block(frame, f, o.u + u - wide / 2, o.u + u + wide / 2, foot(u) - 0.01, top(u) + 0.01, -deep - 0.01, -deep + (across === 2 ? 0.045 : 0.03), { worn: 0.004, tone }); }
    for (let i = 1; i < up; i += 1) { const v = y0 + (i / up) * H; const half = o.top === 'ring' ? Math.sqrt(Math.max(0, (w / 2) ** 2 - (v - mid) ** 2)) : w / 2; block(frame, f, o.u - half - 0.005, o.u + half + 0.005, v - bars / 2, v + bars / 2, -deep - 0.01, -deep + 0.026, { worn: 0.004, tone }); }
    for (let i = 0; i < across; i += 1) for (let j = 0; j < up; j += 1) {
      const u0 = -w / 2 + (i / across) * w; const u1 = u0 + w / across; const v0 = y0 + (j / up) * H; const v1 = v0 + H / up; const k = 6; panes += 1;
      const lean = (hash(panes, 7) - 0.5) * 0.05; const turn = (hash(panes, 8) - 0.5) * 0.05; const nn = unit([f.n[0] + f.u[0] * lean, turn, f.n[2] + f.u[2] * lean]); const P = []; const U = [];
      for (let q = 0; q <= k; q += 1) { const u = u0 + (q / k) * (u1 - u0); P.push([u, Math.min(Math.max(v0, foot(u)), top(u))]); }
      for (let q = k; q >= 0; q -= 1) { const u = u0 + (q / k) * (u1 - u0); P.push([u, Math.max(Math.min(v1, top(u)), foot(u))]); }
      const T = []; for (let q = 0; q < k; q += 1) T.push([q, q + 1, 2 * k + 1 - q - 1], [q, 2 * k - q, 2 * k + 1 - q]);
      for (const [u, v] of P) U.push([(u - u0) / (u1 - u0), (v - v0) / (v1 - v0)]);
      soups.glass.poly(P.map(([u, v]) => f.at(o.u + u, v, -deep)), nn, U, [hash(panes, 9), hash(panes, 10), hash(panes, 11)], T);
    }
  };
  /** A window as it is now: what is left of its frame, and stones laid in behind it. */
  const walledUp = (f, o, { deep = 0.2, jamb = 'brick', frame = 'paint', across = 2, up = 3, left = 1 } = {}) => {
    const E = edgeOf(o); const n = E.length; E.forEach(([a, b], i) => { const [c, d] = E[(i + 1) % n]; const below = i === 0 && o.top !== 'ring'; quad(below ? 'stone' : jamb, f.at(c, d, -deep - 0.12), f.at(a, b, -deep - 0.12), f.at(a, b, 0), f.at(c, d, 0), { tone: 0.62, uv: [a, b] }); });
    slab('rubble', f, edgeOf(o, -0.02), -deep - 0.2, -deep - 0.13, { tone: 0.2, seed: o.u });
    if (o.kind === 'light' || o.kind === 'eye') return; let y = o.y0; let r = 0;
    while (y < o.y1 - 0.06) { const h = Math.min(0.13 + 0.11 * hash(r, o.u, o.y0), o.y1 - y); let u = -o.w / 2; let q = 0; while (u < o.w / 2 - 0.03) { let w = 0.16 + 0.2 * hash(q, r, o.u + 3); if (o.w / 2 - u - w < 0.1) w = o.w / 2 - u; const roof = Math.min(topAt(o, u + 0.01), topAt(o, u + w - 0.01)); const y1 = Math.min(y + h, roof); if (y1 - y > 0.04) block('rubble', f, o.u + u + 0.004, o.u + u + w - 0.004, y + 0.004, y1 - 0.003, -deep - 0.16, -deep - 0.05 + 0.07 * hash(q, r, o.u), { worn: 0.036, tone: [0.62, 0.61, 0.6].map((v) => v * (0.72 + 0.6 * hash(q, r, o.y0 + 9))), seed: q + r * 7 + o.u }); u += w; q += 1; } y += h; r += 1; }
    if (hash(o.u, o.y0, 41) > left) return; const F = 0.055; const I = edgeOf(o, F); const D = -deep + 0.06; const t = 0.62;
    E.forEach((p, i) => { const j = (i + 1) % n; quad(frame, f.at(...p, D), f.at(...E[j], D), f.at(...I[j], D), f.at(...I[i], D), { tone: t, normal: f.n }); quad(frame, f.at(...I[i], D), f.at(...I[j], D), f.at(...I[j], D - 0.06), f.at(...I[i], D - 0.06), { tone: t * 0.8 }); });
    if (frame !== 'lattice') return; const w = o.w - 2 * F; const H = o.y1 - o.y0 - 2 * F;
    for (let i = 1; i < across; i += 1) { const u = -w / 2 + (i / across) * w; block(frame, f, o.u + u - 0.013, o.u + u + 0.013, o.y0 + F, topAt(o, u) - F, D - 0.03, D, { worn: 0.004, tone: t }); }
    for (let i = 1; i < up; i += 1) { const v = o.y0 + F + (i / up) * H; block(frame, f, o.u - w / 2, o.u + w / 2, v - 0.013, v + 0.013, D - 0.03, D - 0.005, { worn: 0.004, tone: t }); }
  };
  const fill = ruin ? walledUp : window;
  let stones = 0;
  const pale = () => { stones += 1; const v = 0.88 + 0.2 * hash(stones, 5); const w = 0.03 * (hash(stones, 6) - 0.5); return [v + w, v, v - w * 1.4]; };
  /** Round a window in the brick: a hood of narrow stones, two blocks on either side, a sill of stones set side by side. */
  const surround = (f, o) => {
    const h = o.w / 2; const r = (h * h + o.rise ** 2) / (2 * o.rise); const cy = o.y1 - r; const half = Math.asin(h / r); const reach = half * 1.12; const N = 9; const thick = 0.25;
    for (let i = 0; i < N; i += 1) {
      const a = -reach + (i / N) * 2 * reach + 0.0016; const b = -reach + ((i + 1) / N) * 2 * reach - 0.0016; const at = (t, q) => [o.u + Math.sin(t) * q, cy + Math.cos(t) * q];
      slab('stone', f, [at(a, r), at(b, r), at(b, r + thick + 0.012 * (hash(stones, 1) - 0.5)), at(a, r + thick)], -0.03, 0.05 + 0.012 * hash(stones, 2), { tone: pale(), seed: stones });
    }
    const spring = cy + Math.cos(reach) * r; const x1 = Math.sin(reach) * r;
    for (const s of [-1, 1]) {
      const span = (from, to) => (s > 0 ? [o.u + from, o.u + to] : [o.u - to, o.u - from]);
      block('stone', f, ...span(x1 + 0.003, h + 0.35), spring - 0.02, spring + thick - 0.03, -0.03, 0.055, { worn: 0.014, tone: pale(), seed: stones });
      for (const at of [0.62, 0.22]) block('stone', f, ...span(h - 0.004, h + 0.34), o.y0 + at * (o.y1 - o.y0) - 0.02, o.y0 + at * (o.y1 - o.y0) + 0.205, -0.03, 0.055, { worn: 0.014, tone: pale(), seed: stones });
    }
    let u = o.u - h - 0.38; const end = o.u + h + 0.38; while (u < end - 0.02) { let w = 0.16 + 0.12 * hash(stones, 3); if (end - u - w < 0.12) w = end - u; block('stone', f, u, u + w - 0.004, o.y0 - 0.115, o.y0 + 0.006, -0.05, 0.085, { worn: 0.012, tone: pale(), seed: stones }); u += w; }
  };
  /** Round a gable light: a ring of stones down both sides, and a sill. */
  const archivolt = (f, o, wide = 0.145) => {
    const r = o.w / 2; const cy = o.y1 - r; const N = 9;
    for (let i = 0; i < N; i += 1) { const a = (i / N) * Math.PI + 0.008; const b = ((i + 1) / N) * Math.PI - 0.008; const at = (t, q) => [o.u + Math.cos(t) * q, cy + Math.sin(t) * q]; slab('stone', f, [at(a, r), at(a, r + wide), at((a + b) / 2, r + wide + 0.004), at(b, r + wide), at(b, r), at((a + b) / 2, r)], -0.03, 0.04 + 0.012 * hash(stones, 2), { tone: pale(), seed: stones }); }
    const rows = Math.max(2, Math.round((cy - o.y0) / 0.16)); for (let i = 0; i < rows; i += 1) for (const s of [-1, 1]) { const v = o.y0 + (i / rows) * (cy - o.y0); const [a, b] = s > 0 ? [o.u + r, o.u + r + wide] : [o.u - r - wide, o.u - r]; block('stone', f, a, b, v + 0.002, v + (cy - o.y0) / rows - 0.002, -0.03, 0.045, { worn: 0.01, tone: pale(), seed: stones }); }
    block('stone', f, o.u - r - wide - 0.06, o.u + r + wide + 0.06, o.y0 - 0.1, o.y0 + 0.004, -0.05, 0.08, { worn: 0.012, tone: pale(), seed: stones });
  };
  const ringOf = (f, o, wide = 0.13) => { const r = o.w / 2; const cy = (o.y0 + o.y1) / 2; for (let i = 0; i < 12; i += 1) { const a = (i / 12) * Math.PI * 2 + 0.01; const b = ((i + 1) / 12) * Math.PI * 2 - 0.01; const at = (t, q) => [o.u + Math.cos(t) * q, cy + Math.sin(t) * q]; slab('stone', f, [at(a, r), at(a, r + wide), at(b, r + wide), at(b, r)], -0.03, 0.045, { tone: pale(), seed: stones }); } };
  /** Over a window in the white wall: a flat arch of bricks set on end, fanning out, a long and a short one in turn, in their mortar. */
  const lintel = (f, o) => {
    const N = 13; const h = o.w / 2 + 0.03; const tall = 0.415; const lean = 0.15; const top = o.y1 + tall; const y = (k) => topAt(o, Math.max(-o.w / 2, Math.min(o.w / 2, k * h))) + 0.003;
    slab('lime', f, [[o.u - h, y(-1)], [o.u, y(0)], [o.u + h, y(1)], [o.u + h + lean, top], [o.u - h - lean, top]], -0.02, 0.012, { tone: 0.8 });
    for (let i = 0; i < N; i += 1) {
      const a = -1 + (i / N) * 2; const b = -1 + ((i + 1) / N) * 2; const split = i % 2 ? 0.34 : 0.665; const g = 0.0045; const at = (k, t) => [o.u + k * (h + lean * t), y(k) + (top - y(k)) * t];
      for (const [t0, t1] of [[0, split - 0.011], [split + 0.011, 1]]) { const t = 0.8 + 0.34 * hash(i, o.u, o.y0 + t0); const P = [at(a, t0), at(b, t0), at(b, t1), at(a, t1)]; P[0][0] += g; P[3][0] += g; P[1][0] -= g; P[2][0] -= g; slab('clay', f, P, -0.02, 0.022 + 0.006 * hash(i, 3, o.u + t0), { tone: [t, t * (0.92 + 0.12 * hash(i, 9, o.u)), t * 0.96], seed: i + o.u + t0 }); }
    }
  };

  /* ------------------------------------------------------------------ sides */

  const { half: X, deep: Z, wing: A, ledge: G } = M;
  const low = (u, y0, y1, more = {}) => ({ u, y0, y1, w: 0.86, top: 'low', rise: 0.07, kind: 'low', ...more });
  const brickWindow = (u, y0, y1) => ({ u, y0, y1, w: 0.86, top: 'low', rise: 0.1, kind: 'brick' });
  const light = (u, y0, y1, w) => ({ u, y0, y1, w, top: 'round', kind: 'light' });
  const eye = (u, y, w = 0.46) => ({ u, y0: y - w / 2, y1: y + w / 2, w, top: 'ring', kind: 'eye' });
  const two = (u) => [brickWindow(u, 7.35, 8.47), brickWindow(u, 11.28, 12.42)];
  const below = (u) => [low(u, 4.05, 5.35), low(u, 0.95, 2.1)];
  const FOOT = -0.6;
  /** One side: its white wall below, its brick above, its windows and their stones. `top` is the brick's outline above the ledge. */
  const side = (f, from, to, top, openings, { doors = [] } = {}) => {
    const lows = openings.filter((o) => o.y0 < G); const highs = openings.filter((o) => o.y0 > G);
    wall('lime', f, [[from, FOOT], [to, FOOT], [to, G], [from, G]], [...lows, ...doors].map((o) => edgeOf(o).reverse()), 0.03);
    wall('brick', f, [[from, G], [to, G], ...top], highs.map((o) => edgeOf(o).reverse()));
    for (const o of lows) { const g = { ...f, at: (a, b, d = 0) => f.at(a, b, d + 0.03) }; fill(g, o, { deep: 0.24, jamb: 'lime', frame: 'lattice', across: o.w > 0.7 ? 3 : 2, up: o.y1 - o.y0 > 1.2 ? 5 : o.y1 - o.y0 > 0.8 ? 4 : 2 }); if (o.w > 0.7) { lintel(g, o); block('stone', g, o.u - 0.5, o.u + 0.5, o.y0 - 0.1, o.y0 + 0.004, -0.06, 0.05, { worn: 0.012, tone: pale(), seed: stones }); } }
    for (const o of highs) { fill(f, o, { deep: 0.17, left: 0.6, across: 2, up: o.kind === 'brick' ? 4 : o.kind === 'light' ? 4 : 2, bars: o.kind === 'brick' ? 0.026 : 0.022 }); if (o.kind === 'brick') surround(f, o); else if (o.kind === 'light') archivolt(f, o); else ringOf(f, o); }
    // The ledge between the two: a stone course that throws the rain off, and one of brick over it.
    let u = from; while (u < to - 0.01) { let w = 0.5 + 0.35 * hash(stones, 2); if (to - u - w < 0.3) w = to - u; block('stone', f, u + 0.002, u + w - 0.002, G - 0.13, G + 0.02, -0.05, 0.1, { worn: 0.02, tone: pale(), seed: stones }); u += w; }
    block('brick', f, from, to, G + 0.02, G + 0.02 + COURSE * 2, -0.05, 0.05, { worn: 0.006 });
    // The foot of the wall, a hand proud.
    block('lime', f, from, to, FOOT, 0.42, -0.05, 0.1, { worn: 0.03, tone: 0.86 });
    for (const o of doors) {
      const g = { ...f, at: (a, b, d = 0) => f.at(a, b, d + 0.03) }; const E = edgeOf(o); E.forEach(([a, b], i) => { const [c, d] = E[(i + 1) % E.length]; quad(i ? 'lime' : 'stone', g.at(c, d, -0.3), g.at(a, b, -0.3), g.at(a, b, 0), g.at(c, d, 0), { tone: 0.82, uv: [a, b] }); });
      const n = 7; for (let i = 0; i < n; i += 1) if (!ruin || hash(i, 77) > 0.25) block('door', g, o.u - o.w / 2 + (i / n) * o.w + 0.002, o.u - o.w / 2 + ((i + 1) / n) * o.w - 0.002, o.y0, o.y1 + 0.02, -0.34, -0.26, { worn: 0.006, tone: 0.85 + 0.25 * hash(i, 21), seed: i });
      slab('plaster', g, edgeOf(o, -0.02), -0.41, -0.39, { tone: 0.04 }); if (!ruin) for (const y of [0.42, 1.75]) block('iron', g, o.u - o.w / 2 + 0.03, o.u + o.w / 2 - 0.14, o.y0 + y, o.y0 + y + 0.06, -0.265, -0.25, { worn: 0.003 });
      lintel(g, { ...o, top: 'low' }); block('stone', f, o.u - o.w / 2 - 0.25, o.u + o.w / 2 + 0.25, FOOT, o.y0, -0.1, 0.42, { worn: 0.02, tone: pale(), seed: stones });
    }
  };
  const front = face([0, 0, Z], [1, 0, 0], [0, 0, 1], 20); const back = face([0, 0, -Z], [-1, 0, 0], [0, 0, -1], 60);
  const west = face([X, 0, 0], [0, 0, -1], [1, 0, 0], 40); const east = face([-X, 0, 0], [0, 0, 1], [-1, 0, 0], 80);
  const eave = M.eave; const T0 = 1.8; const T1 = 0.25;
  const broken = (a, b, y0) => { const P = []; const n = Math.round((b - a) / 0.4); for (let i = n; i >= 0; i -= 1) { const u = a + (i / n) * (b - a); const y = y0 - 0.32 - 3 * COURSE * Math.floor(2.2 * hash(i, a, 5)) / 2; P.push([u, y]); if (i) P.push([u - (b - a) / n + 0.001, y]); } return P; };
  const level = (a, b) => (ruin ? broken(a, b, eave) : [[b, eave], [a, eave]]);
  // The front, on either side of its tower.
  side(front, T0 - 0.02, X, level(T0 - 0.02, X), [...two(3.3), ...two(5.8), ...below(3.3), ...below(5.8)]);
  side(front, -X, -T0 + 0.02, level(-X, -T0 + 0.02), [...two(-3.4), ...two(-5.95), ...below(-3.4), ...below(-5.95)]);
  const tower = face([0, 0, Z + T1], [1, 0, 0], [0, 0, 1], 20); const peak = 17.28; const shoulder = 16.3;
  side(tower, -T0, T0, [[T0, shoulder], [0, peak], [-T0, shoulder]], [...two(0), ...below(0), light(0, 14.85, 16.12, 0.56)]);
  for (const s of [-1, 1]) { const f = face([s * T0, 0, Z], [0, 0, -s], [s, 0, 0], 33); const [a, b] = s > 0 ? [-T1, 0.02] : [-0.02, T1]; wall('lime', f, [[a, FOOT], [b, FOOT], [b, G], [a, G]], [], 0.0); /* Above the eaves it runs back under its own roof. */ const low = eave - 0.35; wall('brick', f, s > 0 ? [[a, G], [b, G], [b, low], [b + 2.4, low], [b + 2.4, shoulder], [a, shoulder]] : [[a, G], [b, G], [b, shoulder], [a - 2.4, shoulder], [a - 2.4, low], [a, low]], []); }
  // The end to the north-west, and the one over the wing.
  const slope = 0.475; const crest = M.ridge + 0.23; const gable = [[Z, eave], [Z - 0.72, eave], [Z - 0.72, crest - slope * (Z - 0.72)], [0, crest], [-Z + 0.72, crest - slope * (Z - 0.72)], [-Z + 0.72, eave], [-Z, eave]];
  const gableTo = (f, openings) => side(f, -Z, Z, gable, openings);
  gableTo(west, [-3.25, -0.05, 3.2].flatMap((u) => [...two(u), ...below(u)]).concat([light(-0.62, 14.83, 15.95, 0.5), light(0.6, 14.83, 15.95, 0.5)]));
  gableTo(east, [light(-0.9, 14.83, 15.95, 0.5), light(0.4, 14.83, 15.95, 0.5)]);
  // The back, to the yard.
  side(back, -X, X, level(-X, X), [...[-5.8, -3.1, -0.55, 2.65, 5.9].flatMap(two), low(-5.8, 4.05, 5.35), low(-3.1, 4.05, 5.35), low(2, 4.1, 4.85, { w: 0.46, rise: 0.03 }), low(6.15, 4.95, 5.5, { w: 0.56, rise: 0.03 }), low(5.8, 1.25, 1.75, { w: 0.6, rise: 0.03 })]);
  // The wing.
  const mid = (M.wingFront + M.wingBack) / 2; const hw = (M.wingFront - M.wingBack) / 2; const we = M.wingEave; const wx = -X - A;
  const wf = face([-X - A / 2, 0, M.wingFront], [1, 0, 0], [0, 0, 1], 100); const wb = face([-X - A / 2, 0, M.wingBack], [-1, 0, 0], [0, 0, -1], 120); const wg = face([wx, 0, mid], [0, 0, 1], [-1, 0, 0], 140);
  const k = -X - A / 2;
  side(wf, -A / 2, A / 2, [[A / 2, we], [-A / 2, we]], [brickWindow(-10.93 - k, 7.3, 8.4), low(-10.95 - k, 4.05, 5.35), eye(-12.15 - k, 9.22), eye(-9.62 - k, 9.22)], { doors: [{ u: -10.95 - k, y0: 0.32, y1: 2.35, w: 0.98, top: 'low', rise: 0.07 }] });
  side(wb, -A / 2, A / 2, [[A / 2, we], [-A / 2, we]], [brickWindow(10.5 + k, 7.25, 8.4), eye(9.25 + k + 0.15, 9.25), eye(11.85 + k, 9.25)]);
  side(wg, -hw, hw, [[hw, we], [0, M.wingRidge - 0.06], [-hw, we]], [light(-0.68, 9.8, 10.85, 0.58), light(0.55, 9.8, 10.85, 0.58)]);

  /* ----------------------------------------------------------- corner stones */

  const corner = (x, z, sx, sz, from, to, reach = 0) => {
    const each = COURSE * 3; let n = 0;
    for (let y = from; y + each * 0.9 < to; y += each, n += 1) { const long = n % 2; const lx = (long ? 0.5 : 0.27) + 0.05 * (hash(n, x, z) - 0.5); const lz = reach || (long ? 0.27 : 0.5) + 0.05 * (hash(n, z, x) - 0.5); const p = 0.018; box('stone', [sx > 0 ? x - lx : x - p, y + 0.002, sz > 0 ? z - lz : z - p], [lx + p, 0, 0], [0, each - 0.004, 0], [0, 0, lz + p], { worn: 0.012, tone: pale(), seed: stones }); }
    n = 0; for (let y = 0.42; y < G - 0.35; y += 0.31, n += 1) { const lx = n % 2 ? 0.55 : 0.34; const lz = reach || (n % 2 ? 0.34 : 0.55); const p = 0.042; box('lime', [sx > 0 ? x - lx : x - p, y + 0.003, sz > 0 ? z - lz : z - p], [lx + p, 0, 0], [0, 0.304, 0], [0, 0, lz + p], { worn: 0.016, tone: 0.97 + 0.06 * hash(n, x, z), seed: n + x }); }
  };
  const Q = G + 0.02 + COURSE * 2;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) corner(sx * X, sz * Z, sx, sz, Q, 14.55);
  for (const s of [-1, 1]) corner(s * T0, Z + T1, s, 1, Q, shoulder - 0.1, T1);
  corner(wx, M.wingFront, -1, 1, Q, we - 0.1); corner(wx, M.wingBack, -1, -1, Q, we - 0.1);

  /* --------------------------------------------------- eaves, posts and roofs */

  const cornice = (f, from, to, y) => { if (ruin && y > 12) return; block('brick', f, from, to, y - 0.38, y - 0.23, -0.05, 0.045, { worn: 0.004 }); const n = Math.round((to - from) / 0.27); for (let i = 0; i < n; i += 1) { const u = from + ((i + 0.25) / n) * (to - from); block('clay', f, u, u + 0.13, y - 0.23, y - 0.15, -0.05, 0.085, { worn: 0.003, tone: 0.85 + 0.25 * hash(i, from, y), seed: i }); } block('brick', f, from, to, y - 0.15, y, -0.05, 0.12, { worn: 0.004 }); };
  cornice(front, T0, X - 0.75, eave); cornice(front, -X + 0.75, -T0, eave); cornice(back, -X + 0.75, X - 0.75, eave); cornice(wf, -A / 2, A / 2, we); cornice(wb, -A / 2, A / 2, we);
  // The four posts: a square of brick, a cap that steps out, a pointed stone.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const w = 0.74; const x = sx > 0 ? X - w : -X; const z = sz > 0 ? Z - w : -Z; const at = (o, y, h, id, more) => box(id, [x - o, y, z - o], [w + 2 * o, 0, 0], [0, h, 0], [0, 0, w + 2 * o], more);
    at(0.004, 14.55, 0.8, 'brick', { worn: 0.004 }); at(0.045, 15.35, COURSE, 'clay', { worn: 0.004 }); at(0.09, 15.35 + COURSE, COURSE, 'clay', { worn: 0.004, tone: 0.94 }); at(0.13, 15.35 + 2 * COURSE, 0.09, 'stone', { worn: 0.014, tone: pale() });
    const y = 15.35 + 2 * COURSE + 0.09; const o = 0.05; const P = [[x - o, y, z + w + o], [x + w + o, y, z + w + o], [x + w + o, y, z - o], [x - o, y, z - o]]; const tip = [x + w / 2, y + 0.46, z + w / 2];
    P.forEach((p, i) => { const q = P[(i + 1) % 4]; soups.stone.poly([p, q, tip], unit(cross(sub(q, p), sub(tip, p))), [[0, 0], [w, 0], [w / 2, 0.6]], pale(), [[0, 1, 2]]); });
    block('stone', sx > 0 ? west : east, ...(sx > 0 ? [-sz * Z + (sz > 0 ? 0.0 : -w), -sz * Z + (sz > 0 ? w : 0)] : [sz * Z - (sz > 0 ? w : 0), sz * Z + (sz > 0 ? 0 : w)]), 14.5, 14.6, -0.3, 0.05, { worn: 0.012, tone: pale(), seed: stones });
  }
  // Sheet iron on the tops of the two gables.
  if (!ruin) for (const [f, y0, sl, h] of [[west, crest, slope, Z - 0.72], [east, crest, slope, Z - 0.72]]) for (const s of [-1, 1]) { const a = f.at(0, y0 + 0.02, -0.2); const b = f.at(s * h, y0 + 0.02 - sl * h, -0.2); beam('roof', a, b, 0.5, 0.035, { tone: 0.85 }); }
  /** One slope of a roof: sheets with standing seams from the ridge (a to b) down to the eaves (d to c), boards beneath, rafters' ends. */
  const pitch = (a, b, c, d, { seams = 0.62, rafters = 0.85, tail = 0.6 } = {}) => {
    const roof = ruin ? 'sheet' : 'roof';
    const n0 = unit(cross(sub(d, a), sub(b, a))); const n = n0[1] < 0 ? n0.map((v) => -v) : n0; const long = Math.hypot(...sub(b, a)); const lerp = (p, q, t) => p.map((v, i) => v + (q[i] - v) * t); const off = (p, h) => add(p, n.map((v) => v * h));
    const flip = n0[1] < 0; const Q4 = flip ? [a, b, c, d] : [b, a, d, c]; const q = Q4.map((p) => off(p, 0.045)); const l = Math.hypot(...sub(q[3], q[0]));
    soups[roof].poly(q, n, [[0, 0], [long, 0], [long, l], [0, l]], grey(1), flip ? [[0, 2, 1], [0, 3, 2]] : [[0, 2, 1], [0, 3, 2]]);
    const u = q.map((p) => add(p, n.map((v) => -v * 0.07))); soups.timber.poly([u[0], u[1], u[2], u[3]], n.map((v) => -v), [[0, 0], [0, long], [l, long], [l, 0]], grey(0.72), [[0, 1, 2], [0, 2, 3]]);
    q.forEach((p, i) => { const e = (i + 1) % 4; quad(roof, u[i], u[e], q[e], p, { tone: 0.8, normal: unit(sub(add(p, q[e]).map((v) => v / 2), q[0].map((_, k) => (q[0][k] + q[1][k] + q[2][k] + q[3][k]) / 4))) }); });
    const N = Math.max(1, Math.round(long / seams)); for (let i = 0; i <= N; i += 1) { const t = Math.min(0.998, Math.max(0.002, i / N)); beam(roof, off(lerp(a, b, t), 0.065), off(lerp(d, c, t), 0.065), 0.022, 0.05, { up: n, tone: 1.06, worn: 0.004 }); }
    beam('timber', off(d, 0.0), off(c, 0.0), 0.03, 0.15, { up: n, tone: 0.8 });
    const R = Math.max(2, Math.round(long / rafters)); for (let i = 0; i <= R; i += 1) { const t = 0.012 + (i / R) * 0.976; const foot = lerp(d, c, t); const head = lerp(a, b, t); const w = unit(sub(head, foot)); beam('timber', off(add(foot, w.map((v) => v * 0.03)), -0.075), off(add(foot, w.map((v) => v * tail * 1.25)), -0.075), 0.09, 0.12, { up: n, tone: 0.75 + 0.2 * hash(i, long), seed: i }); }
  };
  const tw = 2.5; const ts = 0.53; const tr = 17.62; const te = tr - ts * tw;
  const R0 = M.ridge; const sl = 0.45; const meet = (R0 - te) / sl; const over = 0.55; const ez = Z + over; const ey = R0 - sl * ez; const xe = X - 0.36;
  // The back slope whole; the front in two, on either side of the tower's own roof.
  if (!ruin) {
  pitch([-xe, R0, 0], [xe, R0, 0], [xe, ey, -ez], [-xe, ey, -ez]);
  pitch([-xe, R0, 0], [xe, R0, 0], [xe, R0 - sl * meet, meet], [-xe, R0 - sl * meet, meet], { rafters: 99, tail: 0.01 });
  pitch([tw - 0.1, R0 - sl * meet, meet], [xe, R0 - sl * meet, meet], [xe, ey, ez], [tw - 0.1, ey, ez]); pitch([-xe, R0 - sl * meet, meet], [-tw + 0.1, R0 - sl * meet, meet], [-tw + 0.1, ey, ez], [-xe, ey, ez]);
  for (const s of [-1, 1]) { const a = 1.7; const b = tw; pitch([s * a, R0 - sl * meet, meet], [s * b, R0 - sl * meet, meet], [s * b, ey, ez], [s * a, ey, ez], { rafters: 99, tail: 0.01 }); }
  }
  // The tower's roof, open-timbered, standing out over its gable.
  const tz = Z + T1 + 0.52; for (const s of [-1, 1]) pitch([0, tr, ruin ? 3.6 : 0], [0, tr, tz], [s * tw, te, tz], [s * tw, te, ruin ? 3.6 : 0], { rafters: 0.6, tail: 0.6 });
  beam('roof', [0, tr + 0.07, ruin ? 3.6 : -0.1], [0, tr + 0.07, tz + 0.02], 0.26, 0.05); if (!ruin) beam('roof', [-xe, R0 + 0.07, 0], [xe, R0 + 0.07, 0], 0.26, 0.05);
  const zt = tz - 0.06;
  for (const s of [-1, 1]) {
    beam('timber', [0, tr - 0.1, zt], [s * (tw - 0.02), te - 0.1, zt], 0.07, 0.2, { up: [0, 0, 1], tone: 0.95 }); beam('timber', [0, tr - 0.17, Z + T1 + 0.1], [s * 1.9, tr - 0.17 - ts * 1.9, Z + T1 + 0.1], 0.1, 0.14, { up: [0, 0, 1], tone: 0.8 });
    // The bracket under each eave: a post on the wall, a beam out, a strut, and a cross between them.
    const y = te - 0.02; const z0 = Z + T1; beam('timber', [s * 1.78, y - 0.72, z0 + 0.06], [s * 1.78, y + 0.36, z0 + 0.06], 0.1, 0.1, { up: [1, 0, 0] }); beam('timber', [s * 1.72, y, zt], [s * (tw - 0.05), y, zt], 0.08, 0.1); beam('timber', [s * 1.78, y - 0.02, z0], [s * 1.78, y - 0.02, zt + 0.03], 0.1, 0.1); beam('timber', [s * 1.78, y - 0.66, z0 + 0.07], [s * 1.78, y - 0.06, zt - 0.02], 0.075, 0.075); beam('timber', [s * 1.8, y - 0.6, z0 + 0.1], [s * (tw - 0.14), y - 0.06, z0 + 0.28], 0.07, 0.07);
    beam('timber', [s * 0.62, tr - 0.2 - ts * 0.62, zt], [s * 0.02, tr - 0.2 - ts * 0.62 - 0.02, zt], 0.07, 0.09, { up: [0, 0, 1] });
  }
  beam('timber', [0, tr + 0.02, zt], [0, tr - 1.02, zt], 0.1, 0.1, { up: [0, 0, 1], worn: 0.012 }); box('timber', [-0.075, tr - 1.12, zt - 0.075], [0.15, 0, 0], [0, 0.1, 0], [0, 0, 0.15], { worn: 0.03 });
  // Stones stepping up under it like teeth.
  for (const s of [-1, 1]) for (let i = 0; i < 10; i += 1) { const u = 0.1 + i * 0.168; const y = peak - ((peak - shoulder) / T0) * (u + 0.09); const [a, b] = s > 0 ? [u, u + 0.11] : [-u - 0.11, -u]; block('stone', tower, a, b, y - 0.24, y - 0.04, -0.03, 0.07, { worn: 0.008, tone: pale(), seed: stones }); block('stone', tower, s > 0 ? u - 0.03 : -u - 0.142, s > 0 ? u + 0.142 : -u + 0.03, y - 0.04, y + 0.1, -0.03, 0.1, { worn: 0.008, tone: pale(), seed: stones }); }
  // The wing's roof.
  const wo = 0.42; const wr = M.wingRidge + 0.1; const wsl = (wr - we - 0.06) / hw; const wz = hw + wo; const wy = wr - wsl * wz; const x0 = wx - 0.42; const x1 = -X;
  pitch([x0, wr, mid], [x1, wr, mid], [x1, wy, mid + wz], [x0, wy, mid + wz]); pitch([x0, wr, mid], [x1, wr, mid], [x1, wy, mid - wz], [x0, wy, mid - wz]); beam('roof', [x0, wr + 0.07, mid], [x1, wr + 0.07, mid], 0.26, 0.05);
  for (const s of [-1, 1]) beam('timber', [x0 + 0.04, wr - 0.08, mid], [x0 + 0.04, wy - 0.08, mid + s * wz], 0.06, 0.2, { up: [1, 0, 0], tone: 0.95 });
  /** What a hundred years have added and left: ties, an awning, a ladder, a hoist's cabin, burnt rafters, torn sheets, creeper. */
  function remains() {
    const TIES = [1.31, 3.29, 5.25, 7.02, 8.87, 10.92, 12.86, 14.55]; const p = 0.07;
    const tie = (a, b, n) => { beam('iron', a, b, 0.035, 0.065, { worn: 0.004, tone: 0.8 }); const m = Math.max(1, Math.round(Math.hypot(...sub(b, a)) / 4)); for (let i = 0; i < m; i += 1) { const t = (i + 0.5) / m; const c = a.map((v, k) => v + (b[k] - v) * t); const d = unit(sub(b, a)); beam('iron', add(c, d.map((v) => -v * 0.2)), add(c, d.map((v) => v * 0.2)), 0.07, 0.11, { tone: 0.7 }); } };
    for (const y of TIES) {
      const F = [[T0, Z + p], [X + p, Z + p], [X + p, -Z - p], [-X - (y < 9.6 ? 0 : p), -Z - p]]; for (let i = 0; i < 3; i += 1) tie([F[i][0], y, F[i][1]], [F[i + 1][0], y, F[i + 1][1]]); tie([-X, y, Z + p], [-T0, y, Z + p]); tie([-T0 - p, y, Z + T1 + p], [T0 + p, y, Z + T1 + p]);
      if (y < 9.6) { tie([-X, y, M.wingBack - p], [wx - p, y, M.wingBack - p]); tie([wx - p, y, M.wingBack - p], [wx - p, y, M.wingFront + p]); tie([wx - p, y, M.wingFront + p], [-X, y, M.wingFront + p]); } else tie([-X - p, y, -Z - p], [-X - p, y, Z + p]);
      for (const [x, z] of [[X + p, Z + p], [X + p, -Z - p], [-X - p, Z + p], [-T0 - p, Z + T1 + p], [T0 + p, Z + T1 + p], ...(y < 9.6 ? [[wx - p, M.wingFront + p], [wx - p, M.wingBack - p]] : [])]) box('iron', [x - 0.07, y - 0.09, z - 0.07], [0.14, 0, 0], [0, 0.18, 0], [0, 0, 0.14], { worn: 0.01, tone: 0.7 });
    }
    // The awning along the street, sheets on angle iron.
    const ax = [-9.4, 7.2]; const n = 8; for (let i = 0; i <= n; i += 1) { const x = ax[0] + (i / n) * (ax[1] - ax[0]); const y = 3.2 + 0.03 * i; beam('iron', [x, y + 0.34, Z + 0.1], [x, y + 0.02, Z + 1.95], 0.05, 0.05); beam('iron', [x, y - 0.85, Z + 0.1], [x, y + 0.12, Z + 1.35], 0.05, 0.05); if (i < n) { const x1 = ax[0] + ((i + 1) / n) * (ax[1] - ax[0]); quad('sheet', [x, y + 0.05, Z + 1.98], [x1, y + 0.08, Z + 1.98], [x1, y + 0.4, Z + 0.08], [x, y + 0.37, Z + 0.08], { tone: 0.55 + 0.25 * hash(i, 61) }); quad('sheet', [x1, y + 0.07, Z + 1.98], [x, y + 0.04, Z + 1.98], [x, y + 0.36, Z + 0.08], [x1, y + 0.39, Z + 0.08], { tone: 0.35 }); beam('iron', [x, y + 0.02, Z + 1.96], [x1, y + 0.05, Z + 1.96], 0.04, 0.06); } }
    // The iron ladder at the back and its two landings.
    const lx = 1.75; const lz = -Z - 0.75; for (const x of [lx, lx - 0.55]) beam('iron', [x, 3.6, lz], [x, 15.6, lz], 0.05, 0.05, { up: [1, 0, 0] }); for (let y = 3.8; y < 15.5; y += 0.34) beam('iron', [lx, y, lz], [lx - 0.55, y, lz], 0.025, 0.025);
    for (const y of [7.25, 11.15]) { box('sheet', [lx, y, -Z - 1.1], [1.75, 0, 0], [0, 0.05, 0], [0, 0, 1.05], { worn: 0.004, tone: 0.35 }); for (const x of [lx + 0.05, lx + 0.9, lx + 1.72]) { beam('iron', [x, y, -Z - 1.08], [x, y + 1, -Z - 1.08], 0.03, 0.03, { up: [1, 0, 0] }); beam('iron', [x, y - 0.75, -Z - 0.02], [x, y, -Z - 1.05], 0.05, 0.05); } for (const h of [0.5, 1]) beam('iron', [lx, y + h, -Z - 1.08], [lx + 1.75, y + h, -Z - 1.08], 0.03, 0.03); }
    // The boarded cabin of a hoist, on the wing's roof at the back.
    const c0 = -11.6; const c1 = -8.45; const cz = M.wingBack + 0.05; const cd = 2.6; for (const [a, b] of [[[c0, cz], [c1, cz]], [[c0, cz + cd], [c0, cz]], [[c1, cz + cd], [c0, cz + cd]]]) { const m = 9; for (let i = 0; i < m; i += 1) { const q = (t) => [a[0] + (b[0] - a[0]) * t, 0, a[1] + (b[1] - a[1]) * t]; if (a[1] === b[1] && b[0] > a[0] && i > 0 && i < 8 && i !== 4) { const [l, r] = [q(i / m), q((i + 1) / m)]; for (const [e, h] of [[l, r], [r, l]]) quad('door', [e[0], 9.9, e[2]], [h[0], 9.9, h[2]], [h[0], 10.65, h[2]], [e[0], 10.65, e[2]], { tone: 0.55 }); continue; } const [l, r] = [q(i / m + 0.004), q((i + 1) / m - 0.004)]; for (const [e, h] of [[l, r], [r, l]]) quad('door', [e[0], 9.9, e[2]], [h[0], 9.9, h[2]], [h[0], 12.25, h[2]], [e[0], 12.25, e[2]], { tone: 0.45 + 0.25 * hash(i, a[0], 3) }); } }
    for (const s of [0, 1]) for (const under of [0, 1]) { const z0 = s ? cz - 0.4 : cz + cd + 0.3; const q = [[c0 - 0.35, 12.2, z0], [c1 + 0.3, 12.2, z0], [c1 + 0.3, 12.78, cz + cd / 2], [c0 - 0.35, 12.78, cz + cd / 2]].map((v) => [v[0], v[1] - under * 0.02, v[2]]); quad('sheet', ...(s === under ? q : [q[1], q[0], q[3], q[2]]), { tone: under ? 0.25 : 0.55 }); }
    // Rafters left at the eaves, charred, and torn sheets hanging on to them.
    const rag = (x, z, s, i) => { const len = 0.7 + 1.9 * hash(i, z, 13); const y = eave - 0.25; const lift = 0.12 + 0.62 * hash(i, z, 14); beam('timber', [x, y - 0.02, z + s * 0.45], [x + 0.35 * (hash(i, 15) - 0.5), y + lift * len, z - s * len], 0.1, 0.12, { tone: 0.16 + 0.12 * hash(i, 16) }); };
    for (let i = 0; i < 17; i += 1) { const x = -X + 0.9 + (i / 16) * (2 * X - 1.8); if (hash(i, 21) > 0.35) rag(x, -Z, -1, i); if (Math.abs(x) > 2.4 && hash(i, 22) > 0.25) rag(x, Z, 1, i + 40); }
    for (let i = 0; i < 15; i += 1) { const back = i > 7; const x = back ? 7 - i * 0.62 + 4.6 : 2.6 + i * 0.68; const z = back ? -Z : Z; const s = back ? -1 : 1; const y = eave - 0.2; const d = 0.55 + 0.75 * hash(i, 31); const t = 0.16 + 0.22 * hash(i, 32); const q = [[x, y - 0.12, z + s * 0.75], [x + 0.72, y - 0.1, z + s * (0.5 + 0.3 * hash(i, 33))], [x + 0.7, y + t, z - s * d], [x + 0.02, y + t + 0.05, z - s * d * 0.8]]; quad('sheet', ...(back ? [q[1], q[0], q[3], q[2]] : q), { tone: 0.3 + 0.2 * hash(i, 34) }); quad('sheet', ...(back ? q : [q[1], q[0], q[3], q[2]]), { tone: 0.2 }); }
    // Creeper: leaves by the thousand, thickest near the ground, over the wing's end, the back's left and the corner by the street.
    const leaf = (f, u, v, d, red, i) => { const s = 0.045 + 0.05 * hash(i, 3, v); const a = hash(i, 5, u) * 6.28; const tip = 0.5 * (hash(i, 6) - 0.5); const c = f.at(u, v, d); const U = [Math.cos(a) * f.u[0] + f.n[0] * tip, Math.sin(a), Math.cos(a) * f.u[2] + f.n[2] * tip]; const V = [-Math.sin(a) * f.u[0], Math.cos(a), -Math.sin(a) * f.u[2]]; const at = (x, y) => add(c, U.map((q, k) => q * x * s + V[k] * y * s)); const t = 0.55 + 0.6 * hash(i, 7, u); const tone = red > hash(i, 8) ? [0.36 * t, 0.045 * t, 0.045 * t] : hash(i, 9) > 0.45 ? [0.13 * t, 0.16 * t, 0.06 * t] : [0.26 * t, 0.16 * t, 0.07 * t]; soups.vine.poly([at(-0.2, -0.9), at(0.95, 0.1), at(0, 1), at(-0.95, 0.2)], unit(add(f.n, [0, 0.35 + 0.5 * (hash(i, 4) - 0.5), 0])), [[0, 0], [1, 0], [1, 1], [0, 1]], tone, [[0, 1, 2], [0, 2, 3]]); };
    const creep = (f, n, from, to, top, red, seed) => { for (let i = 0, k = 0; k < n && i < n * 5; i += 1) { const u = from + (to - from) * hash(i, seed, 1); const h = top(u) * (0.86 + 0.28 * hash(Math.floor(u * 3), seed, 2)); const v = h * hash(i, seed, 3) ** 0.72; if (h < 0.3) continue; k += 1; leaf(f, u, v, 0.08 + 0.2 * hash(i, seed, 4), red, i + seed * 997); } };
    creep(wg, 11000, -hw - 0.1, 2.9, (u) => (u < 0.2 ? 7.1 : u < 2.2 ? 5.9 : 4.4), 0.93, 1); creep(back, 6500, -X + 0.2, -3.2, (u) => 4.9 + 0.5 * Math.sin(u * 2), 0.12, 2); creep(back, 1900, 0.1, 1.6, () => 6.4, 0.08, 3); creep(front, 1100, -6.6, -3.0, (u) => 6.4 + 1.6 * Math.max(0, 1 - Math.abs(u + 4.7)), 0.04, 4);
  }
  // Rain pipes, down the corners beside the tower and where the wing meets the mill.
  const pipe = (x, z, y0, y1, out) => { const n = 10; const r = 0.055; for (let i = 0; i < n; i += 1) { const a = (i / n) * Math.PI * 2; const b = ((i + 1) / n) * Math.PI * 2; const p = (t, y) => [x + Math.cos(t) * r, y, z + Math.sin(t) * r]; soups.iron.poly([p(b, y0), p(a, y0), p(a, y1), p(b, y1)], [Math.cos((a + b) / 2), 0, Math.sin((a + b) / 2)], [[0, 0], [0.03, 0], [0.03, 1], [0, 1]], grey(1), [[0, 1, 2], [0, 2, 3]]); } for (let y = y0 + 0.6; y < y1; y += 2.1) box('iron', [x - 0.075, y, z - 0.075], [0.15, 0, 0], [0, 0.04, 0], [0, 0, 0.15], { worn: 0.004 }); beam('iron', [x, y1 - 0.02, z], add([x, y1 + 0.28, z], out), 0.1, 0.1); };
  if (!ruin) { pipe(T0 + 0.16, Z + 0.17, 0.3, 14.3, [0, 0, 0.3]); pipe(-T0 - 0.16, Z + 0.17, 0.3, 14.3, [0, 0, 0.3]); pipe(-X - 0.16, M.wingFront + 0.17, 0.3, 9.5, [0, 0, 0.2]); }
  if (ruin) remains();
  for (const id of PARTS) if (!soups[id].index.length) delete soups[id];
  return soups;
}
