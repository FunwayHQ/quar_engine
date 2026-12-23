/**
 * The leather boots: a slip-on ankle boot with stretch at the sides, a sewn
 * welt and a stacked heel. The leather is painted darker at the toe and the
 * heel, as polish leaves it; QUAR's mark is a small plate of brass, and its
 * word is woven into the pull at the back.
 */

import { Tall, WORD, add, along, clamp, lerp, raised, sewn, smooth, stitched } from './quar-lacelight-shoemaker.js?v=305bae433d';
import { beside, collar, colour, common, drawShoe, markOn, material, rounded, under, wall } from './quar-lacelight-parts.js?v=fa596b5b56';

const ROUND = [
  [0.000, 0.006], [0.0165, 0.0105], [0.0275, 0.030], [0.0285, 0.064], [0.0235, 0.104], [0.0245, 0.144], [0.0360, 0.184], [0.0420, 0.215], [0.0385, 0.247], [0.0265, 0.2755], [0.0145, 0.2910],
  [0.0020, 0.2960], [-0.0105, 0.2905], [-0.0230, 0.2730], [-0.0345, 0.244], [-0.0415, 0.213], [-0.0395, 0.181], [-0.0340, 0.144], [-0.0300, 0.104], [-0.0287, 0.064], [-0.0268, 0.030], [-0.0165, 0.0105],
].map(([x, z]) => [x, z, x, 0.1, z]);
const N = ROUND.length;
const HEEL = 0.0740;

const SHAPE = {
  round: ROUND,
  // The sole's upper edge and its underside; under the heel stands the stack.
  top: [[-0.02, 0.0330], [0.05, 0.0320], [0.09, 0.0285], [0.135, 0.0200], [0.185, 0.0130], [0.24, 0.0135], [0.27, 0.0170], [0.30, 0.0225]],
  bottom: [[-0.02, 0.0262], [0.05, 0.0255], [0.09, 0.0220], [0.135, 0.0128], [0.185, 0.0052], [0.215, 0.0042], [0.24, 0.0055], [0.27, 0.0092], [0.30, 0.0150]],
  foot: 0.002,
  rings: [
    { in: -0.0012, y: along([[-0.02, 0.054], [0.06, 0.050], [0.12, 0.040], [0.19, 0.030], [0.24, 0.0300], [0.27, 0.0310], [0.30, 0.0345]]) },
    { in: along([[-0.02, 0.0010], [0.06, 0.0020], [0.13, 0.0035], [0.20, 0.0075], [0.25, 0.0085], [0.275, 0.0100], [0.30, 0.0150]]), y: along([[-0.02, 0.076], [0.06, 0.071], [0.13, 0.066], [0.19, 0.057], [0.24, 0.0460], [0.27, 0.0420], [0.30, 0.0430]]) },
    { z: 0.0990, long: 0.0985, wide: 0.0265, back: 0.0950, front: 0.0690, side: 0.0865 },
    { z: 0.0720, long: 0.0690, wide: 0.0285, back: 0.1140, front: 0.1080, side: 0.1090 },
    { z: 0.0590, long: 0.0565, wide: 0.0315, back: 0.1360, front: 0.1380, side: 0.1340 },
    { z: 0.0560, long: 0.0580, wide: 0.0350, back: 0.1700, front: 0.1720, side: 0.1640 },
  ],
};

/** Where the leg comes out: how high its rim stands, how wide it is, and from where to where along the shoe. */
export const OPENING = { high: 0.167, wide: 0.070, back: -0.002, front: 0.114 };

export const WAYS = [
  { id: 'chestnut', name: 'Chestnut', leather: ['#9a5226', '#4a1f0c'], stretch: '#22130d', welt: '#8a5a30', edge: '#3a1c0c', heel: '#44230f', thread: '#e2c08d', metal: '#d9a441', inside: '#8a5c34', pull: '#22130d', word: '#e2c08d' },
  { id: 'black', name: 'Black', leather: ['#29252e', '#0b090d'], stretch: '#0c0a0e', welt: '#1b181e', edge: '#0d0b0f', heel: '#121014', thread: '#4a4550', metal: '#cfd2da', inside: '#3a2c4e', pull: '#4a1fb8', word: '#ffffff' },
  { id: 'oxblood', name: 'Oxblood', leather: ['#741626', '#2c060e'], stretch: '#14070a', welt: '#6d3a26', edge: '#2a120e', heel: '#321711', thread: '#c98a6a', metal: '#d9a441', inside: '#8c5b45', pull: '#14070a', word: '#e7b48f' },
  { id: 'violet', name: 'Violet patent', leather: ['#6a31d6', '#2c0d78'], stretch: '#150a29', welt: '#2c1a52', edge: '#150a29', heel: '#1c1036', thread: '#c8ff3d', metal: '#e9e4f7', inside: '#c8ff3d', pull: '#150a29', word: '#c8ff3d', gloss: 1 },
];

/** The leather's picture: its colour, polished darker at the toe and the heel, a little uneven, with fine creases where it bends. */
function paint(canvas, way, shape) {
  const ctx = canvas.getContext('2d');
  const [w, h] = [canvas.width, canvas.height];
  const [light, dark] = way.leather;
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, w, h);
  const cloud = (x, y, rx, ry, colour, much) => {
    ctx.save(); ctx.translate(x, y); ctx.scale(rx, ry);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, colour); g.addColorStop(1, `${colour}00`);
    ctx.globalAlpha = much; ctx.fillStyle = g; ctx.fillRect(-1, -1, 2, 2); ctx.restore();
  };
  cloud(w / 2, h, w * 0.20, h * 0.72, dark, 0.95);
  cloud(w / 2, h, w * 0.12, h * 0.42, dark, 0.7);
  for (const x of [0, w]) cloud(x, h, w * 0.18, h * 0.85, dark, 0.95);
  const low = ctx.createLinearGradient(0, h, 0, h * 0.72);
  low.addColorStop(0, dark); low.addColorStop(1, `${dark}00`);
  ctx.fillStyle = low; ctx.fillRect(0, 0, w, h);
  // Uneven, as hide takes a dye.
  let a = 7;
  const rand = () => { a = (Math.imul(a, 48271) >>> 0) % 2147483647; return a / 2147483647; };
  for (let k = 0; k < 260; k += 1) cloud(rand() * w, rand() * h, w * (0.01 + 0.03 * rand()), h * (0.03 + 0.09 * rand()), k % 2 ? dark : '#ffffff', k % 2 ? 0.10 : 0.035);
  // Creases across the ball, where the foot bends.
  ctx.lineCap = 'round';
  for (let k = 0; k < 22; k += 1) {
    const [s, side] = [lerp(6.2, 8.6, rand()), rand() < 0.5];
    const x = ((side ? N - s : s) / N) * w;
    const y = h * lerp(0.72, 0.52, rand());
    ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + (rand() - 0.5) * w * 0.02, y - h * 0.08, x + (side ? -1 : 1) * w * (0.006 + 0.03 * rand()), y - h * (0.10 + 0.14 * rand()));
    ctx.strokeStyle = dark; ctx.globalAlpha = 0.30; ctx.lineWidth = w * 0.0011; ctx.stroke();
  }
  ctx.globalAlpha = 1;
  void shape;
}

function pieces(p, shape) {
  p('leather').sheet(N * 9, 44, (a, b) => shape.upper(b, a * N), { flip: true, pattern: (a, b) => [shape.run(a * N), b * shape.height(a * N)], shade: (a, b) => 0.5 + 0.5 * smooth(0, 0.06, b) });
  p('lining').sheet(N * 5, 16, (a, b) => shape.upper(0.5 + 0.5 * b, a * N, -0.0030), { pattern: (a, b) => [shape.run(a * N), b * 0.15], shade: (a, b) => 0.12 + 0.88 * smooth(0, 1, b) ** 1.5 });
  collar(p('edge'), shape, () => 0.0013);
  // The stretch at the sides, a tongue-shaped inset; the leather is folded and sewn round it.
  for (const side of [1, -1]) {
    const mid = side > 0 ? 5.35 : N - 5.35;
    const half = 1.42;
    const low = (s) => 0.60 + 0.40 * clamp(Math.abs(s - mid) / half) ** 3.2;
    const [from, to] = [mid - half * 0.985, mid + half * 0.985];
    sewn(p('stretch'), shape, { s0: from, s1: to, low, high: () => 1, thick: 0.0007, cells: 44, rows: 14 });
    const line = (off) => (t) => { const q = lerp(-1, 1, t); return [Math.max(0.05, 0.60 - off * 1.2 + (0.40 + off * 1.2) * Math.abs(q) ** 3.2) , mid + q * (half + off * 3.0)]; };
    const rim = Array.from({ length: 61 }, (_, k) => line(0.004)(k / 60)).map(([u, s]) => shape.upper(clamp(u, 0, 0.995), s, 0.0006));
    p('edge').band(rim, rim.map((q, k) => { const [u, s] = line(0.004)(k / 60); return shape.upper(clamp(u, 0, 0.995), s, 0.003).map((v, i) => (v - q[i]) / 0.0024); }), 0.0022, 0.0012, { sides: 8 });
    for (const off of [0.016, 0.027]) stitched(p('thread'), shape, (t) => { const [u, s] = line(off)(lerp(0.02, 0.98, t)); return [Math.min(u, 0.985), s]; }, { stitch: 0.0022, gap: 0.0010, thread: 0.0005, off: 0.0004 });
  }
  // The heel's counter, sewn over the seam.
  const counter = (s) => { const d = Math.abs(s - N); return lerp(0.40, 0.02, smooth(0.2, 3.6, d)); };
  sewn(p('leather2'), shape, { s0: N - 3.6, s1: N + 3.6, low: () => 0, high: counter, thick: 0.0012, cells: 60, rows: 10 });
  for (const off of [0.014, 0.030]) stitched(p('thread'), shape, (t) => { const s = lerp(N - 3.0, N + 3.0, t); return [counter(s) - off, s]; }, { stitch: 0.0022, gap: 0.0010, thread: 0.0005, off: 0.0014 });
  // The pull at the back: a woven loop, with the word on it.
  const spine = (t) => {
    // Up the outside, over, and down inside.
    const out = 0.0022;
    if (t < 0.45) return shape.upper(lerp(0.70, 1, t / 0.45), 0, out);
    const [a, b] = [shape.upper(1, 0, out), shape.upper(1, 0, -0.0055)];
    if (t < 0.75) { const q = ((t - 0.45) / 0.30) * Math.PI; return [0, a[1] + 0.017 * Math.sin(q), lerp(a[2], b[2], (1 - Math.cos(q)) / 2)]; }
    return shape.upper(lerp(1, 0.80, (t - 0.75) / 0.25), 0, -0.0055);
  };
  const strap = Array.from({ length: 49 }, (_, k) => spine(k / 48));
  p('pull').band(strap, strap.map((q, k) => { const [a, b] = [strap[Math.max(0, k - 1)], strap[Math.min(48, k + 1)]]; const v = [0, b[1] - a[1], b[2] - a[2]]; const l = Math.hypot(...v); return [0, v[2] / l, -v[1] / l]; }), 0.0185, 0.0013, { sides: 14 });
  for (const [name, way] of [['word', -1], ['wordLeft', 1]]) {
    const scale = 0.0150 / 670;
    raised(p(name), WORD, (x, y, off) => { const q = shape.upper(0.835 + (y * scale) / shape.height(0), 0, 0.0030 + off); return [way * x * scale, q[1], q[2]]; }, { thick: 0.0005, flip: way > 0, edge: 6 });
  }
  markOn(p('metal'), shape, { z: 0.052, sides: [-1], size: 0.0135, lift: 0.0200, lean: 0, thick: 0.0011, base: 0.0010 });
  sole(p, shape);
}

function sole(p, shape) {
  const welt = (z) => 0.0050 + 0.0010 * smooth(0.15, 0.22, z) - 0.0024 * Math.exp(-(((z - 0.125) / 0.030) ** 2)) - 0.0015 * (1 - smooth(0.02, 0.07, z));
  const lip = (t) => Math.sqrt(1 - (1 - 2 * Math.min(t, 1 - t)) ** 4);
  const mid = (z) => lerp(shape.bottom(z), shape.top(z), 0.56);
  // The welt, a strip of leather, and under it the sole's edge, waxed.
  wall(p('welt'), shape, { low: mid, high: (z) => shape.top(z) + 0.0004, vs: [0, 0.05, 0.15, 0.3, 0.5, 0.7, 0.85, 0.95, 1], out: (z, t) => -0.002 + (welt(z) + 0.002) * lip(t) });
  p('welt').sheet(N * 8, 3, (a, b) => { const s = a * N; const z = shape.sole(s)[1]; return beside(shape, s, shape.top(z) + 0.0005 - 0.0010 * b ** 4, lerp(-0.001, welt(z) - 0.0002, b)); }, { flip: false, pattern: (a, b) => [shape.run(a * N), b * 0.006], shade: (a, b) => 0.55 + 0.45 * smooth(0, 0.6, b) });
  wall(p('sole'), shape, { low: (z) => shape.bottom(z), high: mid, vs: [0, 0.08, 0.25, 0.5, 0.75, 0.92, 1], out: (z, t) => -0.002 + (welt(z) + 0.0014) * lip(t) });
  under(p('sole'), shape, { rim: (z) => welt(z) - 0.0022, y: (x, z) => shape.bottom(z) + 0.0001, cells: 7, rows: 10 });
  // Its stitches, standing in the welt from the waist round the toes.
  const [from, to] = [4.3, N - 4.3];
  const far = [shape.run(from), shape.run(to)];
  const at = (d) => { let [lo, hi] = [0, N]; for (let i = 0; i < 22; i += 1) { const m = (lo + hi) / 2; if (shape.run(m) < d) lo = m; else hi = m; } return lo; };
  const count = Math.round((far[1] - far[0]) / 0.0040);
  for (let k = 0; k < count; k += 1) {
    const list = [0, 0.34, 0.68].map((t, i) => { const s = at(lerp(far[0], far[1], (k + t) / count)); const z = shape.sole(s)[1]; return beside(shape, s, shape.top(z) + (i === 1 ? 0.0009 : 0.0002), welt(z) * 0.56); });
    p('thread').band(list, list.map(() => [0, 1, 0]), 0.0008, 0.0007, { sides: 5 });
  }
  // The heel: lifts of leather one on another, a little narrower towards the ground, on rubber.
  const heelAt = (() => { let [lo, hi] = [0, 8]; for (let i = 0; i < 24; i += 1) { const m = (lo + hi) / 2; if (shape.sole(m)[1] < HEEL) lo = m; else hi = m; } return lo; })();
  const edge = (a, t) => {
    // Round the back, and straight across the front, hollowed a little.
    const lean = lerp(-0.0008, 0.0030, t);
    if (a < 0.8) { const s = lerp(-heelAt, heelAt, a / 0.8); return beside(shape, s, 0, lean); }
    const [q, r] = [beside(shape, heelAt, 0, lean), beside(shape, -heelAt, 0, lean)];
    const k = (a - 0.8) / 0.2;
    return [lerp(q[0], r[0], k), 0, lerp(q[2], r[2], k) - 0.0045 * Math.sin(Math.PI * k) - 0.004 * (1 - t)];
  };
  const stack = (piece, low, high, rows, shade) => piece.sheet(110, rows, (a, b) => { const t = lerp(low, high, b); const [x, , z] = edge(a, t); return [x, t * (shape.bottom(z) + 0.0024), z]; }, { flip: true, pattern: (a, b) => [a * 0.2, lerp(low, high, b) * 0.026], shade: (a, b) => shade(lerp(low, high, b)) });
  stack(p('stack'), 0.20, 1, 40, (t) => 1 - 0.45 * Math.exp(-(((((t * 5) % 1) - 0.02) / 0.05) ** 2)) - 0.25 * (1 - smooth(0.2, 0.3, t)));
  stack(p('rubber'), 0, 0.20, 4, () => 1);
  p('rubber').sheet(110, 8, (a, b) => { const [x, , z] = edge(a, 0); return [lerp(0, x, b), 0, lerp(0.038, z, b)]; }, { flip: true, pattern: (a, b) => { const [x, , z] = edge(a, 0); return [x * b, z * b]; } });
  under(p('insole'), shape, { rim: () => -0.0006, y: (x, z, b) => shape.top(z) + 0.0015 + 0.004 * b ** 3, cells: 5, rows: 10, up: true, shade: (b) => 0.6 - 0.35 * b });
  void add; void rounded;
}

const model = {
  id: 'boots',
  ways: WAYS,
  shape: () => new Tall(SHAPE),
  pieces,
  painted: 'leather',
  paint,
  materials: (THREE) => {
    const hide = (more = {}) => material(THREE, 'leather', { roughness: 0.40, clearcoat: 0.5, clearcoatRoughness: 0.28, ...more }, 0.28);
    const { lining, insole, thread } = common(THREE);
    return {
      lining, insole, thread,
      leather: hide(), leather2: hide(), edge: hide({ roughness: 0.5, clearcoat: 0.2 }),
      stretch: material(THREE, 'elastic', { roughness: 0.95 }, 1),
      pull: material(THREE, 'canvas', { roughness: 0.9 }, 0.7),
      mark: material(THREE, null, { roughness: 0.7 }),
      metal: material(THREE, null, { roughness: 0.22, metalness: 1 }),
      welt: material(THREE, 'leather', { roughness: 0.6 }, 0.4),
      sole: material(THREE, 'leather', { roughness: 0.38, clearcoat: 0.3 }, 0.2),
      stack: material(THREE, 'leather', { roughness: 0.42, clearcoat: 0.35 }, 0.25),
      rubber: material(THREE, 'rubber', { roughness: 0.8 }, 0.8),
    };
  },
  dress: (THREE, m, w) => {
    colour(THREE, m, { leather: '#ffffff', leather2: w.leather[1], edge: w.leather[1], lining: w.inside, insole: w.inside, thread: w.thread, stretch: w.stretch, pull: w.pull, mark: w.word, metal: w.metal, welt: w.welt, sole: w.edge, stack: w.heel, rubber: '#141216' });
    for (const name of ['leather', 'leather2']) { m[name].clearcoat = w.gloss ?? 0.5; m[name].clearcoatRoughness = w.gloss ? 0.06 : 0.28; m[name].roughness = w.gloss ? 0.25 : 0.40; m[name].normalScale.setScalar(w.gloss ? 0.10 : 0.28); }
  },
};

export const draw = (THREE, options) => drawShoe(THREE, model, options);
