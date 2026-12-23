/**
 * The high-top: a court shoe in panels of leather on a cupsole, laced up to
 * the ankle; QUAR's badge on the ankle's side, its mark on the tongue, its
 * word on the heel.
 */

import { Shape, clamp, lerp, raised, MARK, sewn, smooth, stitched } from './quar-lacelight-shoemaker.js?v=305bae433d';
import { beside, collar, colour, common, drawShoe, laces, markOn, material, tongue, under, wall, wordOn } from './quar-lacelight-parts.js?v=fa596b5b56';

const ROUND = [
  [0.000, 0.004, 0.000, 0.1440, -0.0040],
  [0.0170, 0.0085, 0.0130, 0.1430, 0.0005],
  [0.0295, 0.028, 0.0285, 0.1420, 0.022],
  [0.0320, 0.064, 0.0345, 0.1435, 0.050],
  [0.0285, 0.104, 0.0315, 0.1450, 0.076],
  [0.0295, 0.144, 0.0225, 0.1330, 0.099],
  [0.0395, 0.184, 0.0175, 0.1085, 0.124],
  [0.0450, 0.215, 0.0145, 0.0885, 0.152],
  [0.0425, 0.247, 0.0115, 0.0725, 0.178],
  [0.0315, 0.2715, 0.0075, 0.0635, 0.1945],
  [0.0175, 0.2860, 0.0030, 0.0603, 0.2008],
  [0.0035, 0.2905, 0.000, 0.0597, 0.2020],
  [-0.0110, 0.2855, -0.0030, 0.0603, 0.2008],
  [-0.0245, 0.2680, -0.0075, 0.0635, 0.1945],
  [-0.0370, 0.244, -0.0115, 0.0725, 0.178],
  [-0.0433, 0.213, -0.0145, 0.0885, 0.152],
  [-0.0417, 0.181, -0.0175, 0.1085, 0.124],
  [-0.0370, 0.144, -0.0225, 0.1330, 0.099],
  [-0.0335, 0.104, -0.0315, 0.1450, 0.076],
  [-0.0322, 0.064, -0.0345, 0.1435, 0.050],
  [-0.0293, 0.028, -0.0285, 0.1420, 0.022],
  [-0.0170, 0.0085, -0.0130, 0.1430, 0.0005],
];
const N = ROUND.length;
const TOE = 11;

const SHAPE = {
  round: ROUND,
  top: [[-0.02, 0.0335], [0.06, 0.0320], [0.14, 0.0300], [0.21, 0.0290], [0.27, 0.0315], [0.296, 0.0345]],
  bottom: [[-0.03, 0.006], [0.0, 0.0008], [0.03, 0], [0.20, 0], [0.245, 0.0022], [0.275, 0.0070], [0.306, 0.0145]],
  belly: (s) => 0.0030 + 0.0045 * smooth(6, 9, s) * (1 - smooth(13, 16, s)),
  rise: 0.44,
  reach: 0.42,
};

/** Where the leg comes out: how high its rim stands (its tongue as well), how wide it is, and from where to where along the shoe. */
export const OPENING = { high: 0.155, wide: 0.066, back: -0.004, front: 0.110 };

export const WAYS = [
  { id: 'royal', name: 'Royal', base: '#f5f2fb', panel: '#6a31d6', dark: '#1c1130', sole: '#fbf9ff', line: '#6a31d6', gum: '#efe9fa', laces: '#ffffff', accent: '#c8ff3d', inside: '#2a1a4a' },
  { id: 'gum', name: 'Cream and gum', base: '#efe6d4', panel: '#d8c6a4', dark: '#7a5230', sole: '#f7f0e2', line: '#b98a56', gum: '#b5793e', laces: '#fbf5e8', accent: '#7b3fe4', inside: '#cbb795' },
  { id: 'night', name: 'Night', base: '#14111b', panel: '#231c33', dark: '#0c0a12', sole: '#17141f', line: '#a368f5', gum: '#100d17', laces: '#1c1826', accent: '#a368f5', inside: '#0c0a12' },
  { id: 'signal', name: 'Signal red', base: '#f7f4f2', panel: '#d9201f', dark: '#171214', sole: '#fdfbfa', line: '#171214', gum: '#d9201f', laces: '#171214', accent: '#ffffff', inside: '#2a1416' },
];

function pieces(p, shape) {
  p('base').sheet(N * 8, 30, (a, b) => shape.upper(b, a * N), { flip: true, pattern: (a, b) => [shape.run(a * N), b * shape.height(a * N)], shade: (a, b) => 0.55 + 0.45 * smooth(0, 0.08, b) });
  p('lining').sheet(N * 5, 14, (a, b) => shape.upper(0.05 + 0.95 * b, a * N, -0.0006 - 0.0034 * smooth(0.4, 3, Math.abs(a * N - TOE))), { pattern: (a, b) => [shape.run(a * N), b * 0.14], shade: (a, b) => 0.16 + 0.84 * smooth(0.3, 1, b) ** 1.5 });
  collar(p('collar'), shape, (s) => lerp(0.0012, 0.0062, 1 - smooth(3.6, 4.6, s)));
  const near = (s) => Math.abs(s - TOE);
  // The panels, one lying on another: the toe's guard, the quarters with the eyestay, the heel, the ankle's band.
  const stay = (s) => lerp(0.86, 0.60, smooth(1.8, 6.4, near(s)));
  sewn(p('panel'), shape, { s0: 4.55, s1: N - 4.55, low: stay, high: () => 1, thick: 0.0016, cells: 90, rows: 8 });
  const guard = (s) => lerp(0.44, 0.03, smooth(0.5, 4.7, near(s)) ** 0.9);
  sewn(p('panel'), shape, { s0: 6.2, s1: N - 6.2, low: () => 0, high: guard, thick: 0.0014, cells: 70, rows: 9 });
  // QUAR's mark as a panel of its own, as tall as the side, leaning forward out of the sole.
  markOn(p('dark'), shape, { z: 0.121, size: 0.066, lift: 0.0305, lean: 0.34, thick: 0.0013 });
  const heel = (s) => { const d = Math.abs(s - N); return lerp(0.50, 0.03, smooth(0.3, 4.1, d) ** 0.85); };
  sewn(p('panel'), shape, { s0: N - 4.1, s1: N + 4.1, low: () => 0, high: heel, thick: 0.0024, cells: 64, rows: 11 });
  sewn(p('dark'), shape, { s0: N - 0.85, s1: N + 0.85, low: () => 0.47, high: () => 0.985, thick: 0.0020, cells: 24, rows: 10 });
  const lines = [
    [(t) => { const s = lerp(4.68, N - 4.68, t); return [stay(s) + 0.018, s]; }],
    [(t) => { const s = lerp(6.9, N - 6.9, t); return [guard(s) - 0.020, s]; }],
    [(t) => { const s = lerp(7.2, N - 7.2, t); return [guard(s) - 0.045, s]; }],
    [(t) => { const s = lerp(N - 3.4, N + 3.4, t); return [heel(s) - 0.018, s]; }],
  ];
  for (const [line] of lines) stitched(p('thread'), shape, line, { stitch: 0.0025, gap: 0.0011, thread: 0.0006, off: 0.0017 });
  // Holes punched in the toes.
  for (let row = 0; row < 4; row += 1) for (let k = -4; k <= 4; k += 1) {
    if (Math.abs(k) + row > 5) continue;
    const [s, u] = [TOE + k * (0.34 + row * 0.05) + (row % 2) * 0.17, 0.58 + row * 0.072];
    const c = shape.upper(u, s, 0.00035);
    const [a, b] = [shape.upper(u, s + 0.08, 0.00035), shape.upper(u + 0.03, s, 0.00035)];
    const [e, f] = [a, b].map((q) => { const v = q.map((x, i) => x - c[i]); const l = Math.hypot(...v); return v.map((x) => x / l); });
    p('hole').sheet(10, 1, (x, y) => { const q = x * Math.PI * 2; return c.map((v, i) => v + (e[i] * Math.cos(q) + f[i] * Math.sin(q)) * 0.00105 * (1 - y)); }, { flip: false });
  }
  // The badge on the ankle's outer and inner side: a ring, and QUAR's mark in it.
  for (const side of [1, -1]) {
    const s0 = side > 0 ? 3.35 : N - 3.35;
    const step = shape.run(3.85) - shape.run(2.85);
    const tall = shape.height(s0);
    const on = (x, y, off) => shape.upper(clamp(0.775 + y / tall, 0, 0.985), s0 + (side * x) / (step * 1.0), off);
    const disc = 0.0150;
    p('dark').sheet(36, 8, (a, b) => { const q = a * Math.PI * 2; const r = disc * (1 - b); return on(Math.cos(q) * r, Math.sin(q) * r, 0.0018 * Math.sqrt(1 - (1 - clamp(b / 0.12)) ** 2) - 0.0003); }, { flip: side > 0, vs: [0, 0.02, 0.06, 0.12, 0.3, 0.5, 0.7, 0.9, 1], pattern: (a, b) => [a * 0.05, b * 0.015] });
    const ring = Array.from({ length: 41 }, (_, k) => { const q = (k / 40) * Math.PI * 2; return on(Math.cos(q) * disc * 0.86, Math.sin(q) * disc * 0.86, 0.0019); });
    p('mark').band(ring, ring.map((q, k) => { const a = (k / 40) * Math.PI * 2; const far = on(Math.cos(a) * disc * 0.86, Math.sin(a) * disc * 0.86, 0.004); return q.map((v, i) => (far[i] - v) / 0.0021); }), 0.0008, 0.0008, { sides: 6, closed: true });
    raised(p('mark'), MARK, (x, y, off) => on((x * 0.0152) / 204, (y * 0.0152) / 204, off + 0.0016), { thick: 0.0011, flip: side > 0, edge: 7 });
  }
  wordOn(p, shape, { u: 0.30, size: 0.0250, base: 0.0023, step: 0.0170 });
  laces(p, shape, tongue(p, shape, { top: 4.25, more: 0.030, bend: 0.35, wide: 0.0275, badgeSize: 0.0200 }), { rows: [0.0135, 0.031, 0.0485, 0.066, 0.0835, 0.101, 0.1185], bow: 0.92 });
  sole(p, shape);
}

function sole(p, shape) {
  const top = (z) => shape.top(z) + 0.0035;
  const out = (z) => 0.0055 + 0.0012 * smooth(0.15, 0.24, z) - 0.0020 * smooth(0.272, 0.292, z);
  const low = (z) => shape.bottom(z) + 0.0030;
  const lip = (t) => Math.sqrt(1 - (1 - clamp((1 - t) / 0.09)) ** 2);
  // The cup's wall, leaning in a little; a groove for the stitches, and a stripe.
  wall(p('sole'), shape, {
    low, high: top, cells: 9, tile: 0.03, vs: [0, 0.04, 0.10, 0.17, 0.19, 0.22, 0.25, 0.27, 0.45, 0.62, 0.70, 0.73, 0.76, 0.79, 0.82, 0.88, 0.91, 0.94, 0.97, 0.99, 1],
    out: (z, t) => (out(z) + 0.0014 * (1 - t)) * lerp(0.02, 1, lip(t)) - 0.0011 * Math.exp(-(((t - 0.76) / 0.022) ** 2)) - 0.0008 * Math.exp(-(((t - 0.22) / 0.02) ** 2)),
    shade: (z, t) => 1 - 0.35 * Math.exp(-(((t - 0.22) / 0.03) ** 2)) - 0.2 * Math.exp(-(((t - 0.76) / 0.03) ** 2)),
  });
  wall(p('line'), shape, { low: (z) => lerp(low(z), top(z), 0.33), high: (z) => lerp(low(z), top(z), 0.43), cells: 9, vs: [0, 0.1, 0.5, 0.9, 1], out: (z, t) => out(z) + 0.0014 * 0.62 + 0.0006 * Math.sin(Math.PI * clamp(t * 1.0)) - 0.0002 });
  // Stitched all round.
  const run = shape.run(N);
  const count = Math.round(run / 0.0056);
  for (let k = 0; k < count; k += 1) {
    const s = (d) => { let [lo, hi] = [0, N]; for (let i = 0; i < 22; i += 1) { const m = (lo + hi) / 2; if (shape.run(m) < d) lo = m; else hi = m; } return lo; };
    const [a, b] = [s((k / count) * run), s(((k + 0.68) / count) * run)];
    const list = [0, 1, 2].map((i) => { const q = lerp(a, b, i / 2); const z = shape.sole(q)[1]; return beside(shape, q, lerp(low(z), top(z), 0.76), out(z) + (i === 1 ? 0.0002 : -0.0004)); });
    p('stitch').band(list, list.map(() => shape.out(a)), 0.0009, 0.0009, { sides: 5 });
  }
  const rim = (z) => out(z) + 0.0016;
  wall(p('gum'), shape, { low: (z) => shape.bottom(z), high: (z) => shape.bottom(z) + 0.0046, cells: 7, vs: [0, 0.3, 0.6, 0.85, 1], tile: 0.004, out: (z, t) => rim(z) - 0.008 * smooth(0.65, 1, t) });
  // Rings under the ball, waves elsewhere.
  under(p('gum'), shape, { rim, cells: 9, rows: 30, y: (x, z, b) => { const r = Math.hypot(x, (z - 0.205) * 0.8); const v = r < 0.03 ? 0.5 + 0.5 * Math.cos(r * 1100) : 0.5 + 0.5 * Math.cos((z + 0.006 * Math.cos(x * 160)) * 900); return shape.bottom(z) + 0.0014 * smooth(0.35, 0.65, v) * (1 - smooth(0.9, 1, b)); } });
  under(p('insole'), shape, { rim: () => -0.0006, y: (x, z, b) => shape.top(z) - 0.0030 + 0.005 * b ** 3, cells: 5, rows: 10, up: true, shade: (b) => 0.7 - 0.35 * b });
}

const model = {
  id: 'hightop',
  ways: WAYS,
  shape: () => new Shape(SHAPE),
  pieces,
  materials: (THREE) => {
    const hide = (more = {}) => material(THREE, 'leather', { roughness: 0.52, clearcoat: 0.18, clearcoatRoughness: 0.5, ...more }, 0.5);
    return {
      ...common(THREE),
      base: hide(), panel: hide(), dark: hide({ roughness: 0.42, clearcoat: 0.35 }),
      hole: material(THREE, null, { roughness: 1, color: '#07050b' }),
      stitch: material(THREE, null, { roughness: 0.75 }),
      mark: material(THREE, null, { roughness: 0.24, clearcoat: 1, clearcoatRoughness: 0.12 }),
      sole: material(THREE, 'rubber', { roughness: 0.55, clearcoat: 0.12, clearcoatRoughness: 0.5 }, 0.5),
      line: material(THREE, null, { roughness: 0.4, clearcoat: 0.4 }),
      gum: material(THREE, 'rubber', { roughness: 0.6 }, 0.8),
    };
  },
  dress: (THREE, m, w) => colour(THREE, m, {
    base: w.base, panel: w.panel, dark: w.dark, collar: w.panel, tongue: w.base, lining: w.inside, insole: w.inside, mark: w.accent, thread: w.base, stitch: w.line, tip: w.accent, eyelet: w.accent, laces: w.laces, sole: w.sole, line: w.line, gum: w.gum,
  }, { collar: w.panel, tongue: w.base, laces: w.laces }),
};

export const draw = (THREE, options) => drawShoe(THREE, model, options);
