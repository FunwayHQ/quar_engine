/**
 * The running sneaker: an engineered knit on a deep, cut foam sole; a sewn
 * eyestay, a thin toe guard and a moulded heel; QUAR's mark raised on the
 * sides, its word on the heel, its badge on the tongue.
 */

import { Shape, clamp, lerp, sewn, smooth, stitched } from './quar-lacelight-shoemaker.js?v=305bae433d';
import { collar, colour, common, drawShoe, laces, markOn, material, tongue, under, wall, wordOn } from './quar-lacelight-parts.js?v=fa596b5b56';

/** Where the upper leaves the sole [x, z], and the opening's edge above it [x, y, z]. */
const ROUND = [
  [0.000, 0.004, 0.000, 0.1075, -0.0055],
  [0.0165, 0.0085, 0.0125, 0.1040, -0.0012],
  [0.0285, 0.028, 0.0260, 0.0890, 0.024],
  [0.0310, 0.064, 0.0300, 0.0745, 0.062],
  [0.0265, 0.104, 0.0290, 0.0820, 0.097],
  [0.0275, 0.144, 0.0215, 0.0915, 0.121],
  [0.0385, 0.184, 0.0150, 0.0815, 0.147],
  [0.0445, 0.215, 0.0125, 0.0720, 0.170],
  [0.0415, 0.247, 0.0100, 0.0640, 0.189],
  [0.0300, 0.2715, 0.0065, 0.0585, 0.2005],
  [0.0165, 0.2870, 0.0028, 0.0565, 0.2053],
  [0.0035, 0.2925, 0.000, 0.0560, 0.2065],
  [-0.0100, 0.2865, -0.0028, 0.0565, 0.2053],
  [-0.0235, 0.2690, -0.0065, 0.0585, 0.2005],
  [-0.0360, 0.244, -0.0100, 0.0640, 0.189],
  [-0.0428, 0.213, -0.0125, 0.0720, 0.170],
  [-0.0412, 0.181, -0.0150, 0.0815, 0.147],
  [-0.0362, 0.144, -0.0215, 0.0915, 0.121],
  [-0.0325, 0.104, -0.0290, 0.0795, 0.097],
  [-0.0312, 0.064, -0.0300, 0.0715, 0.062],
  [-0.0283, 0.028, -0.0255, 0.0865, 0.024],
  [-0.0165, 0.0085, -0.0125, 0.1040, -0.0012],
];
const N = ROUND.length;
const TOE = 11;

const SHAPE = {
  round: ROUND,
  top: [[-0.02, 0.059], [0.01, 0.056], [0.06, 0.045], [0.12, 0.0385], [0.18, 0.0335], [0.235, 0.0310], [0.27, 0.0320], [0.296, 0.0365]],
  bottom: [[-0.03, 0.026], [-0.006, 0.010], [0.022, 0.0015], [0.06, 0], [0.13, 0.0008], [0.195, 0], [0.235, 0.0030], [0.27, 0.0105], [0.306, 0.0225]],
  belly: (s) => 0.0040 + 0.0032 * smooth(6, 9, s) * (1 - smooth(13, 16, s)),
  rise: 0.42,
  reach: 0.5,
};

/** Its colours: the knit from heel to toe, what is sewn on, the foam's two layers, the marks and stitches, the laces. */
/** Where the leg comes out: how high its rim stands (its tongue as well), how wide it is, and from where to where along the shoe. */
export const OPENING = { high: 0.110, wide: 0.060, back: -0.004, front: 0.115 };

export const WAYS = [
  { id: 'dusk', name: 'Violet dusk', knit: ['#38179a', '#7a3be8', '#b56bff'], trim: '#150a29', foam: '#f4efff', low: '#7a2fe0', accent: '#c8ff3d', laces: '#efe6ff', inside: '#160c28', rubber: '#17102a' },
  { id: 'bone', name: 'Bone', knit: ['#d9d0c0', '#efe8db', '#faf6ee'], trim: '#c4b194', foam: '#fdfaf3', low: '#e9dfcc', accent: '#7b3fe4', laces: '#fffdf8', inside: '#8f8270', rubber: '#a8703c' },
  { id: 'ink', name: 'Ink', knit: ['#15121d', '#262032', '#443a5c'], trim: '#0b0910', foam: '#1b1822', low: '#8f49ec', accent: '#b57bff', laces: '#17141f', inside: '#08070c', rubber: '#0a090d' },
  { id: 'ember', name: 'Ember', knit: ['#7a1230', '#f0452f', '#ffb35c'], trim: '#3a0b1d', foam: '#fff4ea', low: '#ff7a3c', accent: '#ffffff', laces: '#ffe9d6', inside: '#2a0914', rubber: '#2a0d16' },
];

/** The knit's picture for the whole upper, `a` round it from the heel, `b` up it: its colours, and the open mesh over the toes. */
function paintKnit(canvas, way, shape) {
  const ctx = canvas.getContext('2d');
  const [w, h] = [canvas.width, canvas.height];
  const [heel, middle, toe] = way.knit;
  const round = ctx.createLinearGradient(0, 0, w, 0);
  for (const [t, c] of [[0, heel], [0.16, heel], [0.32, middle], [0.5, toe], [0.68, middle], [0.84, heel], [1, heel]]) round.addColorStop(t, c);
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = round;
  ctx.fillRect(0, 0, w, h);
  // Deeper towards the sole.
  const up = ctx.createLinearGradient(0, h, 0, 0);
  up.addColorStop(0, 'rgba(10, 4, 24, 0.42)');
  up.addColorStop(0.35, 'rgba(10, 4, 24, 0)');
  ctx.fillStyle = up;
  ctx.fillRect(0, 0, w, h);
  const total = shape.run(N);
  // Holes in rows across the toes and down the sides, smaller as they go.
  for (let row = 0; row < 60; row += 1) {
    for (let k = 0; k < 230; k += 1) {
      const x = ((k + (row % 2) / 2) / 230) * total;
      const a = x / total;
      const s = a * N;
      const tall = shape.height(s);
      const y = row * 0.0021 + 0.013;
      if (y > tall * 0.9) continue;
      const toes = 1 - smooth(1.6, 5.6, Math.abs(s - TOE));
      const b = y / tall;
      const open = toes * smooth(0.12, 0.35, b) * (1 - smooth(0.66, 0.84, b));
      const r = 0.00085 * Math.sqrt(open);
      if (r < 0.00022) continue;
      ctx.beginPath();
      ctx.ellipse(a * w, h - b * h, (r / total) * w, (r / tall) * h, 0, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(8, 3, 18, ${0.35 + 0.45 * open})`;
      ctx.fill();
    }
  }
  // Ribs knitted from the sole up to the laces, where the foot is held.
  for (const side of [0, 1]) for (let k = 0; k < 9; k += 1) {
    const s0 = 4.5 + k * 0.42;
    ctx.beginPath();
    for (let i = 0; i <= 24; i += 1) {
      const b = i / 24;
      const s = s0 + (5.0 + k * 0.33 - s0) * b + 0.35 * Math.sin(b * Math.PI);
      const x = ((side ? N - s : s) / N) * w;
      if (i) ctx.lineTo(x, h - b * h); else ctx.moveTo(x, h);
    }
    ctx.lineWidth = w * 0.0021;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.13)';
    ctx.stroke();
    ctx.lineWidth = w * 0.0009;
    ctx.strokeStyle = 'rgba(8, 3, 18, 0.35)';
    ctx.stroke();
  }
}

/** The shoe's pieces, by what each is made of. */
function pieces(p, shape) {
  const rows = Array.from({ length: 31 }, (_, k) => k / 30);
  p('knit').sheet(N * 9, 30, (a, b) => shape.upper(b, a * N), {
    flip: true, vs: rows, pattern: (a, b) => [shape.run(a * N), b * shape.height(a * N)], shade: (a, b) => 0.5 + 0.5 * smooth(0, 0.10, b),
  });
  p('lining').sheet(N * 5, 14, (a, b) => shape.upper(0.05 + 0.95 * b, a * N, -0.0006 - 0.0029 * smooth(0.4, 3, Math.abs(a * N - TOE))), {
    pattern: (a, b) => [shape.run(a * N), b * 0.1], shade: (a, b) => 0.18 + 0.82 * smooth(0.35, 1, b) ** 1.5,
  });
  collar(p('collar'), shape, (s) => lerp(0.0010, 0.0050, 1 - smooth(3.7, 5.1, s)) - 0.0012 * Math.exp(-((s / 0.9) ** 2)));

  // The eyestay, narrow, along both sides of the laces and round their foot.
  const stay = { s0: 4.86, s1: N - 4.86, low: (s) => lerp(0.885, 0.765, smooth(2.2, 5.9, Math.abs(s - TOE))), high: () => 1.0, thick: 0.0015, cells: 90, rows: 7 };
  sewn(p('trim'), shape, stay);
  // A thin guard round the toes and a moulded cup round the heel, both running out along the sole.
  sewn(p('trim'), shape, { s0: 6.7, s1: N - 6.7, low: () => 0, high: (s) => lerp(0.30, 0.035, smooth(0.3, 4.2, Math.abs(s - TOE))), thick: 0.0010, cells: 70, rows: 9 });
  sewn(p('trim'), shape, { s0: N - 4.5, s1: N + 4.5, low: () => 0, high: (s) => { const d = Math.abs(s - N); return lerp(0.70, 0.04, smooth(0.35, 4.4, d)) + 0.05 * Math.exp(-((d - 1.6) ** 2)); }, thick: 0.0022, cells: 76, rows: 12 });
  stitched(p('thread'), shape, (t) => { const s = lerp(stay.s0 + 0.10, stay.s1 - 0.10, t); return [stay.low(s) + 0.022, s]; }, { stitch: 0.0024, gap: 0.0010, thread: 0.0006 });

  // QUAR's mark, large, leaning forward, on both sides of the middle; its word across the heel.
  markOn(p('mark'), shape, { z: 0.122 });
  wordOn(p, shape);
  laces(p, shape, tongue(p, shape), { rows: [0.0135, 0.029, 0.0445, 0.059, 0.073, 0.085] });
  sole(p, shape);
}

/** How far the foam stands out from under the upper: `b` from the ground (0) to its top (1). */
function flare(z, b) {
  const heel = 1 - smooth(-0.004, 0.10, z);
  const ball = smooth(0.165, 0.215, z) * (1 - smooth(0.245, 0.290, z));
  const tip = smooth(0.265, 0.297, z);
  return 0.0042 - 0.0026 * tip * smooth(0.35, 1, b) + 0.0072 * heel * (1 - smooth(0.25, 0.95, b)) + 0.0030 * ball * (1 - 0.5 * b);
}

function sole(p, shape) {
  const [bottom, top] = [(z) => shape.bottom(z) + 0.0030, (z) => shape.top(z)];
  // Two layers of foam. The line between them climbs from the toes, dives under the arch and rises round the heel.
  const line = (z) => 0.36 + 0.16 * (1 - smooth(-0.01, 0.075, z)) + 0.22 * Math.exp(-(((z - 0.128) / 0.034) ** 2)) - 0.03 * smooth(0.2, 0.28, z);
  const split = (z) => lerp(bottom(z), top(z), line(z));
  const rims = (t, low, high) => Math.sqrt(1 - (1 - clamp(t / low)) ** 2) * Math.sqrt(1 - (1 - clamp((1 - t) / high)) ** 2);
  // The upper layer: smooth, waisted at the arch, with long cuts at the heel.
  wall(p('foam'), shape, {
    low: split, high: top, vs: Array.from({ length: 27 }, (_, k) => k / 26), shade: (z, t) => 0.60 + 0.40 * smooth(0, 0.16, t),
    out: (z, t) => {
      const cuts = [0.36, 0.62].reduce((sum, m) => sum + Math.exp(-(((t - m) / 0.055) ** 2)), 0) * 0.0017 * (1 - smooth(0.055, 0.135, z));
      const arch = Math.exp(-(((z - 0.130) / 0.036) ** 2));
      return -0.0045 + (flare(z, lerp(line(z), 1, t)) + 0.0045 - 0.0042 * arch * (1 - t)) * rims(t, 0.10, 0.20) - cuts;
    },
  });
  // The lower one: standing out further, ribbed upright towards the toes like a bellows.
  wall(p('low'), shape, {
    low: bottom, high: split, cells: 14, vs: [0, 0.03, 0.08, 0.16, 0.26, 0.36, 0.46, 0.56, 0.66, 0.76, 0.84, 0.90, 0.95, 0.985, 1], tile: 0.02, shade: (z, t) => 0.62 + 0.38 * smooth(0, 0.4, t),
    out: (z, t, s) => {
      const ribs = smooth(0.15, 0.21, z) * 0.0013 * (0.5 + 0.5 * Math.cos(shape.run(s) * 1150)) * smooth(0.12, 0.35, t) * (1 - smooth(0.7, 0.92, t));
      return -0.0045 + (flare(z, line(z) * t) + 0.0063 + 0.0012 * (1 - smooth(0.02, 0.10, z))) * rims(t, 0.30, 0.16) - ribs;
    },
  });
  // The rubber: a thin rim, and a tread of slanted bars.
  const rim = (z) => flare(z, 0) - 0.0012;
  wall(p('rubber'), shape, { low: (z) => shape.bottom(z), high: (z) => shape.bottom(z) + 0.0042, cells: 7, vs: [0, 0.25, 0.5, 0.75, 1], tile: 0.004, out: (z, t) => rim(z) - 0.010 * smooth(0.6, 1, t) + 0.0008 * Math.sin(t * Math.PI) });
  const tread = (x, z) => { const v = Math.abs(((((z * 58 + Math.abs(x) * 24) % 1) + 1) % 1) - 0.5) * 2; return 0.0017 * (1 - smooth(0.26, 0.40, v)); };
  under(p('rubber'), shape, { rim, y: (x, z, b) => shape.bottom(z) + tread(x, z) * (1 - smooth(0.9, 1, b)) });
  under(p('insole'), shape, { rim: () => -0.0006, y: (x, z, b) => shape.top(z) - 0.0035 + 0.005 * b ** 3, cells: 5, rows: 10, up: true, shade: (b) => 0.75 - 0.35 * b });
}

const model = {
  id: 'runner',
  ways: WAYS,
  shape: () => new Shape(SHAPE),
  pieces,
  painted: 'knit',
  paint: paintKnit,
  materials: (THREE) => ({
    ...common(THREE),
    knit: material(THREE, 'knit', { roughness: 0.88, sheen: 0.28, sheenRoughness: 0.4 }, 1.0),
    trim: material(THREE, 'leather', { roughness: 0.46, clearcoat: 0.25, clearcoatRoughness: 0.42 }, 0.32),
    mark: material(THREE, null, { roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.12 }),
    foam: material(THREE, 'foam', { roughness: 0.62, sheen: 0.2 }, 0.35),
    low: material(THREE, 'foam', { roughness: 0.34, clearcoat: 0.55, clearcoatRoughness: 0.3 }, 0.2),
    rubber: material(THREE, 'rubber', { roughness: 0.6 }, 0.8),
  }),
  dress: (THREE, m, w) => colour(THREE, m, {
    collar: w.trim, tongue: w.trim, lining: w.inside, insole: w.inside, trim: w.trim, mark: w.accent, thread: w.accent, tip: w.accent, eyelet: w.accent, laces: w.laces, foam: w.foam, low: w.low, rubber: w.rubber,
  }, { knit: w.knit[1], collar: w.trim, tongue: w.trim, laces: w.trim }),
};

/** The runner, for one foot. */
export const draw = (THREE, options) => drawShoe(THREE, model, options);
