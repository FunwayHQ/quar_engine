/**
 * What may have been behind the Red Mill's walls about 1902: floors on oak
 * posts, a steam engine, its belts, three pairs of stones, two roller mills,
 * reels that sift, a hoist for the sacks. How it was truly fitted out is not
 * known: this is a steam mill of the time, not a record of this one.
 * Shapes only, no Three.js. Metres, in the mill's own axes.
 */
import { MILL, makeSoups, shaper, hash } from './quar-mill-build.js?v=8672607db9';

/** The front is opened as far back as this. */
export const CUT = 5.02;
export const FLOORS = [0.06, 3.32, 6.96, 10.86, 14.74];
const PARTS = ['timber', 'boards', 'iron', 'black', 'brass', 'plaster', 'brick', 'lime', 'stone', 'sack', 'cloth', 'belt', 'fire', 'lamp', 'glassy'];
const TAU = Math.PI * 2;
/** The trap in every floor that the sacks go up through: from and to along the front (between two joists, the one between them cut), and back to front (three boards). */
const TRAP = { x0: 0.56, x1: 1.34, z0: 3.51, z1: 4.416 };

export function buildInside(triangulate) {
  const still = makeSoups(PARTS); const S = shaper(still, triangulate); const moving = []; const belts = []; const lamps = []; const slots = FLOORS.map(() => []); const M = MILL; const X = M.half - 0.6; const Z = M.deep - 0.6; const wx = -M.half - M.wing + 0.6; const [ZA, ZB] = [M.wingBack + 0.6, M.wingFront - 0.6];
  /** A turned shape about an axis through `c`: `rows` of [along, radius], along x, y or z. */
  const turned = (T, id, c, axis, rows, { n = 20, tone = 1, sharp = true } = {}) => {
    const [a, b, k] = axis === 'x' ? [1, 2, 0] : axis === 'y' ? [2, 0, 1] : [0, 1, 2]; const at = (t, [h, r]) => { const p = [0, 0, 0]; p[k] = c[k] + h; p[a] = c[a] + Math.cos(t) * r; p[b] = c[b] + Math.sin(t) * r; return p; };
    for (let j = 0; j + 1 < rows.length; j += 1) { const [h0, r0] = rows[j]; const [h1, r1] = rows[j + 1]; const l = Math.hypot(h1 - h0, r1 - r0); if (l < 1e-6) continue; for (let i = 0; i < n; i += 1) { const t0 = (i / n) * TAU; const t1 = ((i + 1) / n) * TAU; const m = (t0 + t1) / 2; const nn = [0, 0, 0]; nn[k] = -(r1 - r0) / l; nn[a] = (Math.cos(m) * (h1 - h0)) / l; nn[b] = (Math.sin(m) * (h1 - h0)) / l; const P = [at(t0, rows[j]), at(t1, rows[j]), at(t1, rows[j + 1]), at(t0, rows[j + 1])]; T[id].poly(P, nn, [[(t0 / TAU) * 3, h0], [(t1 / TAU) * 3, h0], [(t1 / TAU) * 3, h1], [(t0 / TAU) * 3, h1]], S.grey(tone * (sharp ? 1 : 1)), [[0, 1, 2], [0, 2, 3]]); } }
  };
  const rod = (T, id, c, axis, from, to, r, more) => turned(T, id, c, axis, [[from, 0], [from, r], [to, r], [to, 0]], { n: 12, ...more });
  /** A wheel with a rim, a hub and spokes, about z, its middle at the origin of its own soup. */
  const wheel = (T, r, wide, { spokes = 6, id = 'black', rim = 0.09, web = false } = {}) => {
    turned(T, id, [0, 0, 0], 'z', [[-wide / 2, r - rim], [-wide / 2, r], [wide / 2, r], [wide / 2, r - rim], [-wide / 2, r - rim]], { n: 36 }); turned(T, id, [0, 0, 0], 'z', [[-wide * 0.62, 0], [-wide * 0.62, 0.09], [wide * 0.62, 0.09], [wide * 0.62, 0]], { n: 12 }); const Q = shaper(T, triangulate);
    if (web) turned(T, id, [0, 0, 0], 'z', [[0.012, r - rim], [0.012, 0], [-0.012, 0], [-0.012, r - rim]], { n: 24 }); else for (let i = 0; i < spokes; i += 1) { const a = (i / spokes) * TAU; Q.beam(id, [Math.cos(a) * 0.05, Math.sin(a) * 0.05, 0], [Math.cos(a) * (r - rim * 0.6), Math.sin(a) * (r - rim * 0.6), 0], 0.045 + r * 0.02, 0.05, { up: [0, 0, 1], worn: 0.006 }); }
  };
  /** Something that turns (or slides): its own soup about its own place. */
  const move = (at, how, make) => { const T = makeSoups(PARTS); make(T, shaper(T, triangulate)); moving.push({ at, ...how, soups: T }); };
  /** A flat belt round two wheels in one upright plane. */
  const belt = (a, ra, b, rb, z, rate, wide = 0.16) => {
    const dx = b[0] - a[0]; const dy = b[1] - a[1]; const d = Math.hypot(dx, dy); const base = Math.atan2(dy, dx); const lean = Math.acos((ra - rb) / d); const P = []; const arc = (c, r, t0, t1) => { const n = 14; for (let i = 0; i <= n; i += 1) { const t = t0 + ((t1 - t0) * i) / n; P.push([c[0] + Math.cos(t) * r, c[1] + Math.sin(t) * r, Math.cos(t), Math.sin(t)]); } };
    arc(a, ra + 0.008, base + lean, base + TAU - lean); arc(b, rb + 0.008, base - lean, base + lean); const T = makeSoups(['belt']); let s = 0; const n = P.length;
    for (let i = 0; i < n; i += 1) { const p = P[i]; const q = P[(i + 1) % n]; const l = Math.hypot(q[0] - p[0], q[1] - p[1]); for (const [side, o] of [[1, 0.006], [-1, -0.006]]) { const N = [((p[2] + q[2]) / 2) * side, ((p[3] + q[3]) / 2) * side, 0]; const e = (v, zz) => [v[0] + v[2] * o, v[1] + v[3] * o, zz]; T.belt.poly([e(p, z - wide / 2), e(q, z - wide / 2), e(q, z + wide / 2), e(p, z + wide / 2)], N, [[s, 0], [s + l, 0], [s + l, 1], [s, 1]], [1, 1, 1], [[0, 1, 2], [0, 2, 3]]); } s += l; }
    // Where it goes through a floor, the boards are cut for it.
    FLOORS.forEach((y, k) => { for (let i = 0; i < n; i += 1) { const p = P[i]; const q = P[(i + 1) % n]; if ((p[1] - y) * (q[1] - y) >= 0) continue; const x = p[0] + ((q[0] - p[0]) * (y - p[1])) / (q[1] - p[1]); slots[k].push({ x0: x - 0.11, x1: x + 0.11, z0: z - wide / 2 - 0.05, z1: z + wide / 2 + 0.05 }); } });
    belts.push({ rate, soups: T });
  };

  /* ------------------------------------------------- walls from within, floors */

  const seen = (f, from, to, top, holes) => { S.wall('plaster', f, [[from, 0], [to, 0], ...top], holes.map((h) => h.map((p) => [...p]))); };
  const hole = (u, y0, y1, w = 0.86) => [[u + w / 2 + 0.1, y0 - 0.05], [u - w / 2 - 0.1, y0 - 0.05], [u - w / 2 - 0.1, y1 + 0.04], [u + w / 2 + 0.1, y1 + 0.04]];
  const splay = (f, u, y0, y1, w = 0.86, deep = 0.42) => { const h = hole(u, y0, y1, w); const inner = [[u + w / 2, y0], [u - w / 2, y0], [u - w / 2, y1], [u + w / 2, y1]]; h.forEach((p, i) => { const j = (i + 1) % 4; S.quad('plaster', f.at(...h[j]), f.at(...p), f.at(...inner[i], -deep), f.at(...inner[j], -deep), { tone: 0.86 }); }); return h; };
  const back = S.face([0, 0, -Z], [1, 0, 0], [0, 0, 1]); const west = S.face([X, 0, 0], [0, 0, 1], [-1, 0, 0]); const east = S.face([-X, 0, 0], [0, 0, -1], [1, 0, 0]); const eave = M.eave;
  const bw = [5.8, 3.1, 0.55, -2.65, -5.9]; const rows = [[7.35, 8.47], [11.28, 12.42]];
  seen(back, -X, X, [[X, eave], [-X, eave]], [...bw.flatMap((u) => rows.map(([a, b]) => splay(back, u, a, b))), splay(back, 5.8, 4.05, 5.35), splay(back, 3.1, 4.05, 5.35)]);
  const peak = M.ridge - 0.02; const g = (z) => peak - 0.45 * Math.abs(z); const we = [3.25, 0.05, -3.2];
  seen(west, -Z, Z, [[Z, g(Z)], [0, peak], [-Z, g(Z)]], [...we.flatMap((u) => [...rows, [4.05, 5.35], [0.95, 2.1]].map(([a, b]) => splay(west, u, a, b))), splay(west, 0.62, 14.83, 15.95, 0.5), splay(west, -0.6, 14.83, 15.95, 0.5)]);
  seen(east, -Z, Z, [[Z, g(Z)], [0, peak], [-Z, g(Z)]], [[[1.55, 0.06], [0.45, 0.06], [0.45, 2.25], [1.55, 2.25]], splay(east, 0.9, 14.83, 15.95, 0.5), splay(east, -0.4, 14.83, 15.95, 0.5)]);
  // The wing's three walls, and the mill's own end wall as the wing sees it.
  const mid = (ZA + ZB) / 2; const hw = (ZB - ZA) / 2; const wr = M.wingRidge - 0.16; const wt = [[hw, 9.9], [0, wr], [-hw, 9.9]];
  const wg = S.face([wx, 0, mid], [0, 0, -1], [1, 0, 0]); seen(wg, -hw, hw, wt, [splay(wg, 0.68, 9.8, 10.85, 0.58), splay(wg, -0.55, 9.8, 10.85, 0.58)]); const wb = S.face([0, 0, ZA], [1, 0, 0], [0, 0, 1]); seen(wb, wx, -M.half, [[-M.half, 9.9], [wx, 9.9]], [splay(wb, -10.5, 7.25, 8.4)]);
  // (With the way through to the mill.)
  S.wall('plaster', S.face([-M.half, 0, 0], [0, 0, 1], [-1, 0, 0]), [[ZA, 0], [ZB, 0], [ZB, 9.9], [mid, wr], [ZA, 9.9]], [[[-0.45, 0.06], [-1.55, 0.06], [-1.55, 2.25], [-0.45, 2.25]]]);
  // Where the front was cut away: the walls' own thickness, stone below and brick above.
  const cut = (x0, x1, top) => { const f = S.face([0, 0, CUT - 0.012], [1, 0, 0], [0, 0, 1]); const G = M.ledge; S.wall('lime', f, [[x0, 0], [x1, 0], [x1, G], [x0, G]], []); S.wall('brick', f, [[x0, G], [x1, G], [x1, top], [x0, top]], []); };
  cut(X, M.half, g(CUT) + 0.1); cut(-M.half, -X, g(CUT) + 0.1); cut(wx - 0.6, wx, 9.95);
  const posts = [-4.55, -1.5, 1.5, 4.55]; const lines = [-1.9, 1.95];
  FLOORS.forEach((y, k) => {
    // Joists, two great beams on the posts. (The boards are laid last, round what goes through them.)
    if (!k) return; const joist = (x, z0, z1, i) => S.box('timber', [x - 0.05, y - 0.27, z0], [0.1, 0, 0], [0, 0.22, 0], [0, 0, z1 - z0], { worn: 0.006, tone: 0.8 + 0.25 * hash(i, k, 7), seed: i });
    for (let i = 0; i < 25; i += 1) { const x = -X + 0.2 + (i / 24) * (2 * X - 0.4); if (x - 0.05 > TRAP.x0 + 0.06 && x < TRAP.x1) { joist(x, -Z, TRAP.z0 - 0.08, i); joist(x, TRAP.z1 + 0.08, CUT - 0.01, i); } else joist(x, -Z, CUT - 0.01, i); }
    // The joist cut at the trap rests on two short ones across, and a third carries the ends of the boards.
    for (const z of [TRAP.z0 - 0.08, TRAP.z1]) S.box('timber', [TRAP.x0 + 0.1, y - 0.27, z], [1.13, 0, 0], [0, 0.22, 0], [0, 0, 0.08], { worn: 0.006, tone: 0.88, seed: k }); joist(TRAP.x1 + 0.05, TRAP.z0, TRAP.z1, 40 + k);
    for (const z of lines) S.box('timber', [-X, y - 0.57, z - 0.14], [2 * X, 0, 0], [0, 0.3, 0], [0, 0, 0.28], { worn: 0.016, tone: 0.78, seed: k });
    const y0 = FLOORS[k - 1]; for (const x of posts) for (const z of lines) { S.box('timber', [x - 0.12, y0, z - 0.12], [0.24, 0, 0], [0, y - 0.57 - y0, 0], [0, 0, 0.24], { worn: 0.03, tone: 0.9, seed: x + k }); S.box('timber', [x - 0.45, y - 0.7, z - 0.12], [0.9, 0, 0], [0, 0.13, 0], [0, 0, 0.24], { worn: 0.03, tone: 0.86, seed: x }); for (const s of [-1, 1]) S.beam('timber', [x + s * 0.1, y - 1.25, z], [x + s * 0.55, y - 0.72, z], 0.11, 0.11, { up: [0, 0, 1], tone: 0.84 }); }
  });
  // The wing's floors.
  [[0.06, 'stone'], [3.32, 'boards'], [6.96, 'boards']].forEach(([y, id], k) => { S.box(id, [wx, y - (k ? 0.05 : 0.2), ZA], [-M.half - wx, 0, 0], [0, k ? 0.05 : 0.2, 0], [0, 0, CUT - ZA - 0.01], { worn: 0.004, tone: 0.92, seed: k }); if (k) for (let i = 0; i < 8; i += 1) S.box('timber', [wx + 0.15 + i * 0.52, y - 0.27, ZA], [0.1, 0, 0], [0, 0.22, 0], [0, 0, CUT - ZA - 0.01], { worn: 0.006, tone: 0.85, seed: i }); });
  // The roof's timbers.
  for (const x of [-6.6, -3.3, 0, 3.3, 6.6]) { for (const s of [-1, 1]) { S.beam('timber', [x, peak - 0.2, 0], [x, g(Z) - 0.12, s * Z], 0.16, 0.2); S.beam('timber', [x, 15.2, s * 0.4], [x, peak - 1.05, s * 2.1], 0.12, 0.12); } S.beam('timber', [x, 14.75, 0], [x, peak - 0.15, 0], 0.18, 0.18, { up: [1, 0, 0] }); }
  // Steep stairs, one over another, at the end by the street corner.
  for (let k = 0; k < 4; k += 1) { const y0 = FLOORS[k]; const y1 = FLOORS[k + 1]; const n = 14; const z0 = -3.9; const z1 = -0.4; for (const x of [6.25, 7.15]) S.beam('timber', [x, y0, z0], [x, y1, z1], 0.05, 0.24); for (let i = 1; i < n; i += 1) S.box('boards', [6.25, y0 + ((y1 - y0) * i) / n - 0.02, z0 + ((z1 - z0) * i) / n - 0.11], [0.9, 0, 0], [0, 0.035, 0], [0, 0, 0.22], { worn: 0.006, tone: 0.95, seed: i }); }

  /* -------------------------------------------------------------- the engine */

  const RATE = 5.2; // radians a second: fifty turns a minute
  const fly = [2.35, 1.72, 2.5]; const R = 1.45; const crank = 0.36; const bed = 0.55; const cy = fly[1]; const headX = -2.7;
  S.box('brick', [-3.75, 0.06, 1.55], [5.1, 0, 0], [0, bed, 0], [0, 0, 0.95], { worn: 0.03 }); S.box('brick', [1.9, 0.06, 2.95], [0.9, 0, 0], [0, 1.25, 0], [0, 0, 0.4], { worn: 0.03 }); S.box('black', [-3.6, 0.61, 1.72], [5.0, 0, 0], [0, 0.42, 0], [0, 0, 0.6], { worn: 0.03 });
  turned(still, 'black', [headX, cy, 2.02], 'x', [[-0.62, 0], [-0.62, 0.36], [-0.52, 0.4], [-0.52, 0.33], [0.52, 0.33], [0.52, 0.4], [0.62, 0.36], [0.62, 0]], { n: 28 }); turned(still, 'brass', [headX, cy, 2.02], 'x', [[-0.2, 0.332], [-0.2, 0.345], [-0.12, 0.345], [-0.12, 0.332]], { n: 28 }); turned(still, 'brass', [headX, cy, 2.02], 'x', [[0.62, 0.12], [0.74, 0.1], [0.74, 0.04]], { n: 16 });
  S.box('black', [headX - 0.42, cy + 0.36, 1.86], [0.84, 0, 0], [0, 0.26, 0], [0, 0, 0.32], { worn: 0.03 }); S.box('black', [headX - 0.5, 1.0, 1.8], [1.0, 0, 0], [0, 0.42, 0], [0, 0, 0.44], { worn: 0.03 }); for (const y of [cy - 0.17, cy + 0.13]) S.box('iron', [-1.75, y, 1.9], [1.5, 0, 0], [0, 0.05, 0], [0, 0, 0.24], { worn: 0.006 }); for (const x of [-1.75, -0.3]) S.box('iron', [x, 1.0, 1.88], [0.08, 0, 0], [0, cy - 0.8, 0], [0, 0, 0.28], { worn: 0.01 });
  rod(still, 'black', [headX, cy + 0.6, 2.02], 'y', 0, 0.9, 0.055); S.beam('black', [headX, cy + 1.46, 2.02], [headX, cy + 1.46, -4.2], 0.11, 0.11); S.beam('black', [headX, cy + 1.46, -4.15], [-9.6, cy + 1.46, -3.2], 0.11, 0.11); for (const z of [1.95, 2.85]) S.box('black', [fly[0] - 0.17, z > 2 ? 1.31 : 1.03, z - 0.02], [0.34, 0, 0], [0, cy - (z > 2 ? 1.24 : 0.96), 0], [0, 0, 0.26], { worn: 0.02 });
  move(fly, { axis: 'z', rate: RATE }, (T) => { wheel(T, R, 0.34, { spokes: 6, rim: 0.2 }); rod(T, 'iron', [0, 0, 0], 'z', -0.62, 1.0, 0.07); turned(T, 'iron', [0, 0, -0.56], 'z', [[-0.05, 0], [-0.05, 0.2], [0.05, 0.2], [0.05, 0]], { n: 20 }); rod(T, 'iron', [crank, 0, 0], 'z', -0.66, -0.5, 0.05); shaper(T, triangulate).box('iron', [-0.12, -0.1, -0.61], [crank + 0.22, 0, 0], [0, 0.2, 0], [0, 0, 0.09], { worn: 0.02 }); });
  // The cross-head slides, and the long rod swings between it and the crank: the drawing works those two out.
  const reach = 2.35; move([0, cy, 2.02], { slide: { crank, reach, at: fly[0] }, rate: RATE }, (T, Q) => { Q.box('iron', [-0.16, -0.12, -0.14], [0.32, 0, 0], [0, 0.24, 0], [0, 0, 0.28], { worn: 0.02 }); rod(T, 'brass', [0, 0, 0], 'z', -0.17, 0.17, 0.055); rod(T, 'iron', [0, 0, 0], 'x', -1.5, -0.1, 0.035); });
  move([0, cy, 1.92], { swing: { crank, reach, at: fly[0] }, rate: RATE }, (T, Q) => { Q.box('iron', [0, -0.05, -0.035], [reach, 0, 0], [0, 0.1, 0], [0, 0, 0.07], { worn: 0.02 }); for (const x of [0, reach]) turned(T, 'brass', [x, 0, 0], 'z', [[-0.06, 0], [-0.06, 0.1], [0.06, 0.1], [0.06, 0]], { n: 16 }); });
  move([0.6, 2.55, 2.02], { axis: 'y', rate: RATE * 1.7 }, (T, Q) => { rod(T, 'brass', [0, 0, 0], 'y', -0.45, 0.3, 0.02); for (const s of [-1, 1]) { Q.beam('brass', [0, 0.28, 0], [s * 0.24, -0.02, 0], 0.018, 0.018, { up: [0, 0, 1] }); turned(T, 'brass', [s * 0.25, -0.07, 0], 'y', [[-0.07, 0], [-0.05, 0.05], [0, 0.07], [0.05, 0.05], [0.07, 0]], { n: 14 }); } }); S.box('black', [0.5, 1.03, 1.92], [0.2, 0, 0], [0, 1.1, 0], [0, 0, 0.2], { worn: 0.02 });

  /* -------------------------------------------------- shafts, wheels and belts */

  const A = [-0.9, 5.95]; const B = [1.1, 9.8]; const C = [-0.75, 13.7]; const ra = 0.62; const rb = 0.42; const rA = (RATE * R) / ra; const rB = (rA * 0.36) / rb; const rC = (rB * 0.34) / rb; const pull = (at, z, r, rate, more) => move([at[0], at[1], z], { axis: 'z', rate }, (T) => wheel(T, r, 0.2, { spokes: 5, ...more }));
  const shaft = (at, rate, from = -4.4, to = 4.3) => { move([at[0], at[1], 0], { axis: 'z', rate }, (T, Q) => { rod(T, 'iron', [0, 0, 0], 'z', from, to, 0.042); Q.box('iron', [-0.015, 0.04, from + 0.5], [0.03, 0, 0], [0, 0.02, 0], [0, 0, 0.3], { worn: 0.003 }); }); for (const z of [-3.6, 0.1, 3.75]) { S.box('black', [at[0] - 0.07, at[1] + 0.03, z - 0.06], [0.14, 0, 0], [0, 0.52, 0], [0, 0, 0.12], { worn: 0.02 }); S.box('black', [at[0] - 0.13, at[1] - 0.1, z - 0.07], [0.26, 0, 0], [0, 0.16, 0], [0, 0, 0.14], { worn: 0.03 }); } };
  shaft(A, rA); shaft(B, rB); shaft(C, rC); pull(A, fly[2], ra, rA); belt([fly[0], cy], R, A, ra, fly[2], RATE * R); pull(A, 3.1, 0.36, rA); pull(B, 3.1, rb, rB); belt(A, 0.36, B, rb, 3.1, rA * 0.36); pull(B, 2.6, 0.34, rB); pull(C, 2.6, rb, rC); belt(B, 0.34, C, rb, 2.6, rB * 0.34);
  // Three pairs of stones in their round cases, turned from above; the grain comes down to them from the floor over them.
  const cross = [A[0], 5.62, 0.62]; const rX = rA * 0.8; move([0, cross[1], cross[2]], { axis: 'x', rate: rX }, (T) => { rod(T, 'iron', [0, 0, 0], 'x', -7.0, -0.7, 0.04); for (const x of [-6.35, -4.55, -2.75]) turned(T, 'black', [x + 0.24, 0, 0], 'x', [[-0.05, 0], [-0.05, 0.13], [0.04, 0.2], [0.05, 0]], { n: 22 }); }); for (const x of [-6.9, -5.45, -3.65, -1.2]) S.box('black', [x - 0.05, cross[1] - 0.06, cross[2] - 0.08], [0.1, 0, 0], [0, 0.85, 0], [0, 0, 0.16], { worn: 0.02 });
  for (const x of [-6.35, -4.55, -2.75]) {
    const z = 0.62; const y = FLOORS[1]; S.box('timber', [x - 0.75, y, z - 0.75], [1.5, 0, 0], [0, 0.34, 0], [0, 0, 1.5], { worn: 0.02, tone: 0.9, seed: x }); turned(still, 'boards', [x, y + 0.34, z], 'y', [[0, 0.66], [0.5, 0.64], [0.52, 0.6], [0.52, 0.16]], { n: 26 }); for (const h of [0.08, 0.42]) turned(still, 'black', [x, y + 0.34 + h, z], 'y', [[-0.02, 0.655], [-0.02, 0.672], [0.02, 0.672], [0.02, 0.655]], { n: 26 });
    move([x, 0, z], { axis: 'y', rate: rX * 0.65 }, (T, Q) => { turned(T, 'stone', [0, y + 0.88, 0], 'y', [[-0.3, 0.6], [-0.02, 0.6], [-0.02, 0.12]], { n: 26 }); rod(T, 'iron', [0, 0, 0], 'y', y + 0.6, cross[1] - 0.02, 0.035); turned(T, 'black', [0, cross[1] - 0.16, 0], 'y', [[-0.06, 0], [-0.06, 0.3], [0.03, 0.26], [0.03, 0]], { n: 26 }); Q.box('iron', [-0.17, y + 0.86, -0.03], [0.34, 0, 0], [0, 0.03, 0], [0, 0, 0.06], { worn: 0.004 }); });
    for (const [a, b] of [[-0.42, -0.42], [0.42, -0.42], [0.42, 0.42], [-0.42, 0.42]]) S.box('timber', [x + a - 0.03, y + 0.86, z + b - 0.03], [0.06, 0, 0], [0, 0.72, 0], [0, 0, 0.06], { worn: 0.006 });
    const H = [[0.4, 1.58], [0.13, 1.12]]; for (let i = 0; i < 4; i += 1) { const s = [[-1, 1], [1, 1], [1, -1], [-1, -1]]; const p = s[i]; const q = s[(i + 1) % 4]; const at = (v, k) => [x + v[0] * H[k][0], y + H[k][1], z + 0.02 + v[1] * H[k][0]]; for (const flip of [0, 1]) { const Q4 = [at(p, 1), at(q, 1), at(q, 0), at(p, 0)]; S.quad('boards', ...(flip ? [Q4[1], Q4[0], Q4[3], Q4[2]] : Q4), { tone: 0.9 }); } }
    S.beam('boards', [x + 0.3, y + 1.5, z - 0.25], [x + 0.3, FLOORS[2] + 0.1, z - 0.55], 0.17, 0.17); S.beam('boards', [x + 0.5, y + 0.45, z + 0.55], [x + 0.75, 1.35, z + 1.6], 0.15, 0.15); S.box('sack', [x + 0.55, 0.06, z + 1.4], [0.42, 0, 0], [0, 1.2, 0], [0, 0, 0.38], { worn: 0.13, tone: 1, seed: x });
  }
  // Two roller mills, the new thing from abroad, on the other side.
  const E = [4.35, 5.95]; const rE = rA * 1.0; pull(A, -0.4, 0.4, rA); shaft(E, rE, -1.2, 3.4); pull(E, -0.4, 0.4, rE); belt(A, 0.4, E, 0.4, -0.4, rA * 0.4, 0.13);
  for (const [x, z] of [[3.35, 1.55], [5.35, 1.55]]) { const y = FLOORS[1]; S.box('iron', [x - 0.55, y, z - 0.6], [1.1, 0, 0], [0, 0.95, 0], [0, 0, 1.0], { worn: 0.05, tone: [0.35, 0.62, 0.5] }); S.box('boards', [x - 0.4, y + 0.95, z - 0.5], [0.8, 0, 0], [0, 0.42, 0], [0, 0, 0.8], { worn: 0.03, tone: 1.1 }); for (const s of [-1, 1]) turned(still, 'brass', [x + s * 0.27, y + 0.62, z + 0.41], 'z', [[0, 0.12], [0.03, 0.1], [0.03, 0]], { n: 20 }); const w = [x, y + 0.5]; pull(w, z + 0.62, 0.3, (rE * 0.36) / 0.3); pull(E, z + 0.62, 0.36, rE); belt(E, 0.36, w, 0.3, z + 0.62, rE * 0.36, 0.13); S.beam('boards', [x, y + 1.3, z - 0.1], [x + (x < 4 ? -0.2 : 0.2), FLOORS[2] + 0.1, z - 0.6], 0.18, 0.18); }
  // Grain bins on the floor above, and the square trunks of the elevators from the ground to the top.
  for (const [x0, x1] of [[-7.2, -2.0], [2.6, 6.0]]) { const y = FLOORS[2]; const z0 = -0.9; const z1 = 1.35; const n = Math.round((x1 - x0) / 0.24); for (let i = 0; i < n; i += 1) { const x = x0 + (i / n) * (x1 - x0); for (const z of [z0, z1]) S.box('boards', [x + 0.002, y, z], [(x1 - x0) / n - 0.004, 0, 0], [0, 2.1, 0], [0, 0, 0.04], { worn: 0.004, tone: 0.82 + 0.3 * hash(i, z, x0), seed: i }); } for (const x of [x0, x1]) S.box('boards', [x - 0.02, y, z0], [0.04, 0, 0], [0, 2.1, 0], [0, 0, z1 - z0], { worn: 0.004, tone: 0.9 }); for (const h of [0.35, 1.7]) S.box('timber', [x0 - 0.05, y + h, z1 + 0.04], [x1 - x0 + 0.1, 0, 0], [0, 0.12, 0], [0, 0, 0.08], { worn: 0.01, tone: 0.8 }); S.box('sack', [x0 + 0.05, y + 1.75, z0 + 0.05], [x1 - x0 - 0.1, 0, 0], [0, 0.14, 0], [0, 0, z1 - z0 - 0.1], { worn: 0.05, tone: [1.15, 0.86, 0.45] }); }
  for (const x of [-1.95, 2.05, 6.55]) for (const d of [0, 0.36]) { S.box('boards', [x + d, 0.3, -3.1], [0.24, 0, 0], [0, 13.2, 0], [0, 0, 0.24], { worn: 0.01, tone: 0.95 + 0.1 * d, seed: x + d }); if (!d) { S.box('boards', [x - 0.06, 13.4, -3.2], [0.72, 0, 0], [0, 0.55, 0], [0, 0, 0.44], { worn: 0.05 }); S.box('boards', [x - 0.06, 0.06, -3.2], [0.72, 0, 0], [0, 0.5, 0], [0, 0, 0.44], { worn: 0.03 }); } }
  // Two six-sided reels, covered with silk, turning slowly in their frames.
  for (const [x, s] of [[-4.2, 1], [4.0, -1]]) {
    const y = FLOORS[3] + 1.35; const z = 1.5; const r = 0.78; const rate = 1.7 * s;
    for (const zz of [z - 1.75, z + 1.45]) { for (const a of [-1.05, 1.05]) S.box('timber', [x + a - 0.06, FLOORS[3], zz], [0.12, 0, 0], [0, 2.35, 0], [0, 0, 0.12], { worn: 0.012 }); for (const h of [0.3, 1.3, 2.25]) S.box('timber', [x - 1.05, FLOORS[3] + h, zz + 0.01], [2.1, 0, 0], [0, 0.1, 0], [0, 0, 0.1], { worn: 0.012 }); } for (const a of [-1.05, 1.05]) for (const h of [0.3, 2.25]) S.box('timber', [x + a - 0.05, FLOORS[3] + h, z - 1.7], [0.1, 0, 0], [0, 0.1, 0], [0, 0, 3.2], { worn: 0.012 });
    move([x, y, z], { axis: 'z', rate }, (T, Q) => { rod(T, 'iron', [0, 0, 0], 'z', -1.9, 1.95, 0.035); for (let i = 0; i < 6; i += 1) { const a = (i / 6) * TAU; const b = ((i + 1) / 6) * TAU; const p = [Math.cos(a) * r, Math.sin(a) * r]; const q = [Math.cos(b) * r, Math.sin(b) * r]; Q.beam('timber', [p[0], p[1], -1.45], [p[0], p[1], 1.25], 0.05, 0.05); for (const zz of [-1.4, -0.1, 1.2]) { Q.beam('timber', [0, 0, zz], [p[0], p[1], zz], 0.035, 0.05, { up: [0, 0, 1] }); Q.beam('timber', [p[0], p[1], zz], [q[0], q[1], zz], 0.04, 0.05, { up: [0, 0, 1] }); } for (const k of [1, 0.985]) Q.quad('cloth', ...(k === 1 ? [[p[0], p[1], 1.2], [q[0], q[1], 1.2], [q[0], q[1], -1.4], [p[0], p[1], -1.4]] : [[q[0] * k, q[1] * k, 1.2], [p[0] * k, p[1] * k, 1.2], [p[0] * k, p[1] * k, -1.4], [q[0] * k, q[1] * k, -1.4]]), { tone: 0.92 + 0.1 * hash(i, x) }); } });
    const wz = z + 1.85; pull([x, y], wz, 0.55, rate); const rc = (Math.abs(rate) * 0.55) / rC; pull(C, wz, Math.max(0.1, rc), rC * s, { web: true, rim: 0.03 }); belt(C, Math.max(0.1, rc), [x, y], 0.55, wz, rate * 0.55, 0.11);
    S.box('boards', [x - 0.95, FLOORS[3] + 0.02, z - 1.6], [1.9, 0, 0], [0, 0.26, 0], [0, 0, 2.9], { worn: 0.02, tone: 1.05 });
  }
  // The sack hoist: a drum under the ridge, traps in every floor, a sack on its way up.
  const hoist = [0.72, 16.25, 4.05]; move(hoist, { axis: 'z', hoist: 0.22 }, (T) => { turned(T, 'timber', [0, 0, 0], 'z', [[-0.5, 0], [-0.5, 0.3], [-0.44, 0.3], [-0.44, 0.22], [0.3, 0.22], [0.3, 0.3], [0.36, 0.3], [0.36, 0]], { n: 18 }); }); for (const z of [3.5, 4.5]) { S.beam('timber', [0.72, 14.75, z], [0.72, 16.3, z], 0.12, 0.12, { up: [1, 0, 0] }); }
  // Its trap in each floor: a kerb round the hole, and two leaves of two boards folded back beside it, on iron straps.
  for (const y of FLOORS.slice(1)) {
    const { x0, x1, z0, z1 } = TRAP; const long = z1 - z0; const half = (x1 - x0) / 2; const kerb = 0.05;
    for (const z of [z0 - kerb, z1]) S.box('timber', [x0 - kerb, y, z], [x1 - x0 + 2 * kerb, 0, 0], [0, 0.07, 0], [0, 0, kerb], { worn: 0.008, tone: 1.06, seed: z }); for (const x of [x0 - kerb, x1]) S.box('timber', [x, y, z0], [kerb, 0, 0], [0, 0.07, 0], [0, 0, long], { worn: 0.008, tone: 1.0, seed: x });
    for (const s of [-1, 1]) { const hinge = s < 0 ? x0 - kerb - 0.01 : x1 + kerb + 0.01; for (let i = 0; i < 2; i += 1) { const a = hinge + s * (i * half) / 2; S.box('timber', [Math.min(a, a + (s * half) / 2) + 0.003, y, z0 + 0.02], [half / 2 - 0.006, 0, 0], [0, 0.045, 0], [0, 0, long - 0.04], { worn: 0.008, tone: 1.12 + 0.1 * i, seed: i + s }); } for (const z of [z0 + 0.14, z1 - 0.2]) S.box('iron', [Math.min(hinge, hinge + s * (half - 0.04)), y + 0.045, z], [half - 0.04, 0, 0], [0, 0.012, 0], [0, 0, 0.06], { worn: 0.003, tone: 0.4 }); }
  }
  move([0.94, 0, 4.05], { lift: { from: 0.3, to: 14.9, top: 16.2, seconds: 26 } }, (T, Q) => { Q.box('sack', [-0.25, 0, -0.2], [0.5, 0, 0], [0, 1.0, 0], [0, 0, 0.4], { worn: 0.14 }); turned(T, 'sack', [0, 1.0, 0], 'y', [[-0.08, 0.14], [0.06, 0.05], [0.16, 0.09]], { n: 10 }); });
  // Sacks stacked by the wall and set about, a barrow, a pair of scales.
  const pile = (x0, z0, cols, rowsUp, y, seed) => { for (let j = 0; j < rowsUp; j += 1) for (let i = 0; i < cols - (j % 2); i += 1) S.box('sack', [x0 + (i + (j % 2) * 0.5) * 0.82, y + j * 0.3, z0 + 0.06 * hash(i, j, seed)], [0.8, 0, 0], [0, 0.32, 0], [0, 0, 0.5], { worn: 0.13, tone: 0.9 + 0.16 * hash(i, j, seed), seed: i + j * 9 + seed }); };
  pile(4.1, 3.4, 4, 4, 0.06, 1); pile(4.3, 2.8, 3, 2, 0.06, 2); pile(-7.3, 3.6, 3, 3, 0.06, 3); pile(-6.9, 3.6, 4, 3, FLOORS[3], 4); pile(2.4, 3.7, 3, 2, FLOORS[2], 5); pile(-6.6, 3.8, 4, 2, FLOORS[2], 6); pile(-6.5, 2.4, 6, 2, FLOORS[4], 7); pile(2.9, 2.2, 5, 2, FLOORS[4], 8); pile(-12.3, 2.9, 4, 4, 3.32, 9); pile(-12.4, 2.6, 4, 3, 6.96, 10);

  /* ---------------------------- the floors' boards, round what goes through */

  FLOORS.forEach((y, k) => {
    const id = k ? 'boards' : 'stone'; const deep = k ? 0.05 : 0.2; const n = k ? 34 : 9; const open = k ? [TRAP, ...slots[k]] : [];
    for (let i = 0; i < n; i += 1) {
      let pieces = [[-X, X, -Z + (i / n) * (CUT + Z), -Z + ((i + 1) / n) * (CUT + Z)]];
      for (const h of open) pieces = pieces.flatMap(([x0, x1, z0, z1]) => { if (h.x1 <= x0 || h.x0 >= x1 || h.z1 <= z0 + 0.004 || h.z0 >= z1 - 0.004) return [[x0, x1, z0, z1]]; return [[x0, h.x0, z0, z1], [h.x1, x1, z0, z1], [Math.max(x0, h.x0), Math.min(x1, h.x1), z0, h.z0], [Math.max(x0, h.x0), Math.min(x1, h.x1), h.z1, z1]].filter(([a, b, c, d]) => b - a > 0.02 && d - c > 0.02); });
      for (const [x0, x1, z0, z1] of pieces) S.box(id, [x0, y - deep, z0 + 0.002], [x1 - x0, 0, 0], [0, deep, 0], [0, 0, z1 - z0 - 0.004], { worn: 0.004, tone: 0.82 + 0.26 * hash(i, k, 3), seed: i + k * 40 });
    }
  });

  /* ------------------------------------------------- the boiler, in the wing */

  { const x = -10.75; const z1 = 3.1; S.box('brick', [x - 1.35, 0.06, -2.6], [2.7, 0, 0], [0, 2.05, 0], [0, 0, z1 + 2.6], { worn: 0.03 }); turned(still, 'black', [x, 1.5, z1 - 0.05], 'z', [[0, 0.98], [0.1, 0.96], [0.14, 0.86], [0.14, 0]], { n: 32 }); turned(still, 'iron', [x, 1.5, z1 - 0.05], 'z', [[0.1, 1.0], [0.135, 0.99], [0.135, 0.9], [0.13, 0.89]], { n: 32, tone: 0.55 });
    for (let i = 0; i < 24; i += 1) { const a = (i / 24) * TAU; turned(still, 'iron', [x + Math.cos(a) * 0.945, 1.5 + Math.sin(a) * 0.945, z1 + 0.08], 'z', [[0, 0.026], [0.018, 0.018], [0.024, 0]], { n: 6, tone: 0.7 }); }
    for (const a of [-0.4, 0.4]) { S.slab('iron', S.face([x + a, 0.72, z1 + 0.09], [1, 0, 0], [0, 0, 1]), [[-0.3, 0], [0.3, 0], [0.3, 0.42], [0.18, 0.56], [-0.18, 0.56], [-0.3, 0.42]], 0, 0.05, { tone: 0.42 }); S.slab('fire', S.face([x + a, 0.72, z1 + 0.142], [1, 0, 0], [0, 0, 1]), [[-0.2, 0.08], [0.2, 0.08], [0.2, 0.34], [0.1, 0.44], [-0.1, 0.44], [-0.2, 0.34]], 0, 0.004); for (let k = -1; k < 2; k += 1) S.box('iron', [x + a + k * 0.1 - 0.012, 0.78, z1 + 0.147], [0.024, 0, 0], [0, 0.4, 0], [0, 0, 0.014], { worn: 0.003, tone: 0.35 }); }
    turned(still, 'brass', [x, 2.08, z1 + 0.1], 'z', [[0, 0.13], [0.05, 0.13], [0.05, 0]], { n: 20 }); turned(still, 'cloth', [x, 2.08, z1 + 0.152], 'z', [[0, 0.1], [0.002, 0]], { n: 20 }); for (const a of [-0.42, 0.42]) { S.beam('brass', [x + a, 1.62, z1 + 0.13], [x + a, 1.98, z1 + 0.13], 0.03, 0.03, { up: [1, 0, 0] }); } S.box('iron', [x - 0.24, 1.42, z1 + 0.09], [0.48, 0, 0], [0, 0.2, 0], [0, 0, 0.03], { worn: 0.01, tone: 0.5 }); rod(still, 'black', [x, 2.3, -3.4], 'y', -0.3, 1.0, 0.3); S.box('black', [x - 0.55, 0.06, 3.95], [0.9, 0, 0], [0, 0.32, 0], [0, 0, 0.55], { worn: 0.08, tone: 0.5 }); S.box('black', [x - 0.55, 0.06, 0.0], [0, 0, 0].map((_, i) => (i ? 0 : 0.01)), [0, 0.01, 0], [0, 0, 0.01]); lamps.push([x + 1.5, 2.75, 3.7]); }
  for (const [x, y, z] of [[-5.4, 2.62, 3.4], [-0.2, 2.62, 3.4], [5.2, 2.62, 3.4], [-5.45, 6.25, 3.3], [1.6, 6.25, 3.3], [-3.4, 10.1, 3.4], [4.6, 10.1, 3.4], [-1.9, 13.95, 3.4], [6.6, 13.95, 3.2], [-10.6, 6.25, 3.4], [2.2, 16.2, 2.4]]) lamps.push([x, y, z]);
  for (const [x, y, z] of lamps) { S.beam('iron', [x, y + 0.12, z], [x, y + 0.55, z], 0.012, 0.012, { up: [1, 0, 0] }); turned(still, 'lamp', [x, y, z], 'y', [[-0.1, 0.02], [-0.08, 0.07], [0.02, 0.075], [0.09, 0.03]], { n: 12 }); turned(still, 'black', [x, y + 0.1, z], 'y', [[0.02, 0.2], [0.08, 0.04]], { n: 16 }); turned(still, 'cloth', [x, y + 0.095, z], 'y', [[0.08, 0.04], [0.02, 0.2]], { n: 16 }); }
  const lean = (T) => { for (const id of Object.keys(T)) if (!T[id].index.length) delete T[id]; return T; };
  return { still: lean(still), moving: moving.map((m) => ({ ...m, soups: lean(m.soups) })), belts, lamps, rate: RATE };
}
