/**
 * What stands about in Bangerdome's arenas and gets knocked over, what is
 * picked up, and what flies: each a packed piece in the dome's own metres
 * (`packedAs`). Shapes only, no Three.js.
 *
 * What stands has its foot at y 0; what is picked up or flies lies about its
 * own middle, its nose towards +z.
 */
import { finds as bottles } from './quar-testorace-arena.js?v=a1a6c7a5b3';
import { gloss, lamp, matt, metal, packedAs } from './quar-testorace-bodies.js?v=3f004a88f0';
import { along, ball, block, lathe, pillow, placed, plate, ring, tube } from './quar-testorace-shapes.js?v=3ee6a8cb18';

const at = (shape, x, y, z, more = {}) => placed(shape, { at: [x, y, z], ...more });
/** Turned about y by `a`, then set down. */
export const turned = (shape, a, x = 0, y = 0, z = 0) => placed(shape, { at: [x, y, z], x: [Math.cos(a), 0, -Math.sin(a)], y: [0, 1, 0], z: [Math.sin(a), 0, Math.cos(a)] });
const round = (n, how) => Array.from({ length: n }, (_, k) => how((k / n) * Math.PI * 2, k));
const bar = (a, b, r, sides = 5) => tube([a, b], r, { sides });

const IRON = matt(0x23302f, 0.5), WOOD = matt(0x8a5a33, 0.8), PLANK = matt(0xb98652, 0.8), CHROME = metal(0xd9dbe4, 0.18), BRASS = metal(0xe8b04a, 0.2), RUBBER = matt(0x15151a, 0.85);
const STONE = matt(0xcfc3ad, 0.85), STONE2 = matt(0xb3a58d, 0.88), WHITE = gloss(0xf6f1e6), RED = gloss(0xe2372f), WARM = lamp(0xffd08a, 1.7);

// ------------------------------------------------------------------ what can be knocked over

/** A lamp post of iron with two lanterns, for the town. */
const oldLamp = () => [
  [lathe([[0.0036, 0], [0.0036, 0.002], [0.0022, 0.004], [0.0014, 0.009], [0.0009, 0.012], [0.0008, 0.05], [0.0013, 0.0515], [0.0004, 0.058], [0, 0.06]], { sides: 9 }), IRON],
  ...[1, -1].flatMap((s) => [
    [tube([[0, 0.047, 0], [s * 0.003, 0.0505, 0], [s * 0.0072, 0.051, 0], [s * 0.0092, 0.048, 0]], 0.0006, { sides: 5 }), IRON],
    [at(lathe([[0.0011, 0], [0.0024, 0.0044]], { sides: 6 }), s * 0.0092, 0.0405, 0), WARM],
    [at(lathe([[0.0031, 0], [0.0018, 0.0016], [0.0004, 0.0032]], { sides: 6 }), s * 0.0092, 0.0449, 0), IRON],
  ]),
];

/** One for the car park: a mast with a flat head. */
const newLamp = () => [
  [at(block(0.006, 0.0022, 0.006, 0.0004), 0, 0.0011, 0), matt(0x55585f)],
  [bar([0, 0, 0], [0, 0.058, 0], 0.0008, 6), CHROME],
  ...[1, -1].map((s) => [at(block(0.012, 0.0011, 0.0036, 0.0003), s * 0.007, 0.0588, 0), matt(0x2c2e36)]),
  ...[1, -1].map((s) => [at(block(0.0104, 0.0004, 0.0028, 0), s * 0.007, 0.0581, 0), lamp(0xeaf3ff, 2)]),
];

/** A market stall under a striped awning, its fruit laid out. */
function stall() {
  const parts = [];
  const [w, d, high] = [0.017, 0.0125, 0.024];
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) parts.push([bar([x * w, 0, z * d], [x * w, high, z * d], 0.0007), WOOD]);
  parts.push([at(block(w * 2, 0.0085, 0.013, 0.0004), 0, 0.0053, -0.002), PLANK], [at(block(w * 2 + 0.002, 0.001, 0.0155, 0.0002), 0, 0.0102, -0.002), WOOD]);
  // The awning in stripes, with a scalloped edge towards the front.
  const n = 8;
  for (let k = 0; k < n; k += 1) {
    const x = -w * 1.08 + (k + 0.5) * ((w * 2.16) / n), wide = (w * 2.16) / n, how = k % 2 ? WHITE : RED;
    const slope = [0, Math.cos(0.34), Math.sin(0.34)], over = [0, -Math.sin(0.34), Math.cos(0.34)];
    parts.push([placed(block(wide, 0.0008, d * 2.35, 0), { at: [x, high + 0.0032, 0.001], x: [1, 0, 0], y: slope, z: over }), how]);
    parts.push([at(plate([[-wide / 2, 0], [-wide / 2, -0.0024], [-wide * 0.25, -0.0036], [wide * 0.25, -0.0036], [wide / 2, -0.0024], [wide / 2, 0]], 0.0005), x, high - 0.0014, d * 1.17), how]);
  }
  const FRUIT = [0xff8c1f, 0xd92b2b, 0x72b83a, 0xf3cf3a];
  for (let k = 0; k < 4; k += 1) {
    const x = -w * 0.75 + k * w * 0.5;
    parts.push([at(block(0.0074, 0.002, 0.0092, 0.0003), x, 0.0115, -0.002), WOOD]);
    for (let i = 0; i < 6; i += 1) parts.push([at(ball(0.0016, { sides: 6, rings: 4 }), x - 0.0021 + (i % 3) * 0.0021, 0.0132 + (i > 2 ? 0.0004 : 0), -0.0036 + Math.floor(i / 3) * 0.0032), gloss(FRUIT[k])]);
  }
  return parts;
}

/** A café table under its parasol, two chairs to it. */
function table() {
  const parts = [[bar([0, 0, 0], [0, 0.0235, 0], 0.0005), WHITE], [at(lathe([[0.0055, 0], [0.0055, 0.0008], [0, 0.0008]], { sides: 12 }), 0, 0.0085, 0), WHITE], [lathe([[0.0024, 0], [0.0024, 0.0006], [0, 0.0006]], { sides: 8 }), IRON]];
  const n = 8, R = 0.0112;
  round(n, (a, k) => {
    const b = a + (Math.PI * 2) / n;
    const [p, q] = [[Math.cos(a) * R, 0.0185, Math.sin(a) * R], [Math.cos(b) * R, 0.0185, Math.sin(b) * R]], top = [0, 0.0248, 0];
    const u = q.map((v, i) => v - p[i]), w = top.map((v, i) => v - p[i]);
    const c = [w[1] * u[2] - w[2] * u[1], w[2] * u[0] - w[0] * u[2], w[0] * u[1] - w[1] * u[0]], l = Math.hypot(...c);
    const n1 = c.map((v) => v / l);
    // Both of its sides.
    parts.push([{ position: [...p, ...top, ...q, ...p, ...q, ...top], normal: [...n1, ...n1, ...n1, ...n1.map((v) => -v), ...n1.map((v) => -v), ...n1.map((v) => -v)], index: [0, 1, 2, 3, 4, 5] }, k % 2 ? WHITE : gloss(0x1fa3a0)]);
  });
  for (const s of [1, -1]) {
    parts.push([at(block(0.0042, 0.0005, 0.0042, 0), 0, 0.0052, s * 0.0078), gloss(0xf0b53c)], [at(block(0.0042, 0.005, 0.0005, 0), 0, 0.0082, s * 0.0098), gloss(0xf0b53c)]);
    for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) parts.push([bar([x * 0.0018, 0, s * 0.0078 + z * 0.0018], [x * 0.0018, 0.0052, s * 0.0078 + z * 0.0018], 0.0003, 4), IRON]);
  }
  return parts;
}

/** A telephone box, blue-green, a lit sign round its top. */
function phone() {
  const TEAL = gloss(0x0f7d86);
  const parts = [[at(block(0.0128, 0.0018, 0.0128, 0.0003), 0, 0.0009, 0), IRON], [at(block(0.0118, 0.003, 0.0118, 0.0006), 0, 0.0286, 0), TEAL], [at(lathe([[0.0064, 0], [0.0048, 0.0016], [0, 0.0022]], { sides: 12 }), 0, 0.03, 0), TEAL], [at(block(0.0106, 0.0016, 0.0106, 0), 0, 0.0286, 0, { size: [1.13, 1, 1.13] }), WARM]];
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) parts.push([at(block(0.0013, 0.026, 0.0013, 0), x * 0.0052, 0.0145, z * 0.0052), TEAL]);
  for (const [a, way] of [[0, 1], [1, 1], [0, -1], [1, -1]]) {
    const face = (w, h, x, y, o, how) => parts.push([a ? at(block(0.0007, h, w, 0), way * o, y, x) : at(block(w, h, 0.0007, 0), x, y, way * o), how]);
    face(0.0092, 0.007, 0, 0.0052, 0.0051, TEAL);
    for (const y of [0.0125, 0.0165, 0.0205, 0.0245]) face(0.0092, 0.0005, 0, y - 0.0018, 0.0052, TEAL);
    face(0.0005, 0.019, 0, 0.0175, 0.0052, TEAL);
    face(0.0092, 0.0185, 0, 0.0175, 0.0046, { ...metal(0x9fd6dc, 0.06), coat: [0.7, 0.06, 0.12, 1] });
  }
  return parts;
}

const bench = () => [
  ...[-0.0021, 0, 0.0021].map((z) => [at(block(0.02, 0.0006, 0.0017, 0), 0, 0.0048, z), PLANK]),
  ...[0.0066, 0.0085].map((y) => [at(block(0.02, 0.0015, 0.0006, 0), 0, y, -0.0034), PLANK]),
  ...[1, -1].flatMap((s) => [[tube([[s * 0.0082, 0, 0.0024], [s * 0.0082, 0.0044, 0.0026], [s * 0.0082, 0.0044, -0.003], [s * 0.0082, 0.0094, -0.0039]], 0.0006, { sides: 4 }), IRON], [bar([s * 0.0082, 0, -0.0034], [s * 0.0082, 0.0044, -0.003], 0.0006, 4), IRON]]),
];

/** An oil drum: white where it takes its own colour (`TINTS`). */
const barrel = () => [
  [lathe([[0, 0.0002], [0.0051, 0.0002], [0.0054, 0.0008], [0.0052, 0.0014], [0.0052, 0.0038], [0.0055, 0.0043], [0.0052, 0.0048], [0.0052, 0.0077], [0.0055, 0.0082], [0.0052, 0.0087], [0.0052, 0.0111], [0.0054, 0.0117], [0.0051, 0.0122], [0.0047, 0.0118], [0, 0.0118]], { sides: 14 }), gloss(0xffffff)],
  [at(lathe([[0.0009, 0], [0.0009, 0.0007], [0, 0.0007]], { sides: 7 }), 0.0028, 0.0118, 0), CHROME],
  [lathe([[0.00535, 0.0052], [0.00535, 0.0073]], { sides: 14 }), WHITE],
];

/** A tyre on its edge, facing z. */
const tyre = () => [
  [at(lathe([[0.0056, -0.0032], [0.0088, -0.0036], [0.01, -0.0028], [0.0104, -0.0012], [0.0104, 0.0012], [0.01, 0.0028], [0.0088, 0.0036], [0.0056, 0.0032], [0.005, 0]], { sides: 20 }), 0, 0.0104, 0, { ...along([0, 0, 1]) }), RUBBER],
  ...round(14, (a) => [placed(block(0.0016, 0.0012, 0.0052, 0), { at: [Math.cos(a) * 0.0103, 0.0104 + Math.sin(a) * 0.0103, 0], x: [-Math.sin(a), Math.cos(a), 0], y: [Math.cos(a), Math.sin(a), 0], z: [0, 0, 1] }), RUBBER]),
];

const cone = () => [
  [at(block(0.0074, 0.0009, 0.0074, 0.0002), 0, 0.00045, 0), gloss(0xff6a13)],
  [lathe([[0.0028, 0.0008], [0.0021, 0.0034]], { sides: 12 }), gloss(0xff6a13)], [lathe([[0.0021, 0.0034], [0.0014, 0.006]], { sides: 12 }), WHITE], [lathe([[0.0014, 0.006], [0.0005, 0.0094], [0, 0.0096]], { sides: 12 }), gloss(0xff6a13)],
];

function crate() {
  const parts = [[at(block(0.0116, 0.0116, 0.0116, 0), 0, 0.0065, 0), matt(0x7c5230)]];
  for (const [a, way] of [[0, 1], [1, 1], [0, -1], [1, -1]]) {
    const face = (w, h, x, y, tilt = 0) => {
      const one = placed(block(w, h, 0.0007, 0), { x: [Math.cos(tilt), Math.sin(tilt), 0], y: [-Math.sin(tilt), Math.cos(tilt), 0] });
      parts.push([a ? placed(one, { at: [way * 0.0061, 0.0065 + y, x], x: [0, 0, -way], y: [0, 1, 0], z: [way, 0, 0] }) : placed(one, { at: [x, 0.0065 + y, way * 0.0061], x: [way, 0, 0], y: [0, 1, 0], z: [0, 0, way] }), PLANK]);
    };
    for (const y of [0.0051, -0.0051]) face(0.0128, 0.0022, 0, y);
    for (const x of [0.0051, -0.0051]) face(0.0022, 0.0128, x, 0);
    face(0.0022, 0.0115, 0, 0, 0.785);
  }
  for (const x of [-0.0048, -0.0016, 0.0016, 0.0048]) parts.push([at(block(0.0028, 0.0007, 0.0126, 0), x, 0.0127, 0), PLANK]);
  return parts;
}

/** A piece of the fence at a roof's edge, along x: a striped board below, wire net above it. */
function post() {
  const parts = [], high = 0.037, half = 0.0285;
  for (const s of [1, -1]) parts.push([bar([s * (half - 0.0007), 0, 0], [s * (half - 0.0007), high, 0], 0.0008), CHROME], [bar([s * (half - 0.0007), 0, 0.0062], [s * (half - 0.0007), 0.013, 0], 0.0006, 4), CHROME]);
  for (const y of [high - 0.0004, 0.0122]) parts.push([bar([-half, y, 0], [half, y, 0], 0.0005, 4), CHROME]);
  // The net: wires one way and the other.
  const [low, top] = [0.0122, high], n = 9;
  for (let k = -3; k < n; k += 1) for (const s of [1, -1]) {
    const [a, b] = [-half + (k * 2 * half) / n, -half + ((k + 3.9) * 2 * half) / n], cut = (x) => Math.min(half, Math.max(-half, x)), up = (x) => low + ((x - a) / (b - a)) * (top - low);
    const [p, q] = [cut(a), cut(b)];
    if (q - p > 0.002) parts.push([tube([[s * p, up(p), 0], [s * q, up(q), 0]], 0.00022, { sides: 3, ends: false }), CHROME]);
  }
  for (let k = 0; k < 9; k += 1) parts.push([at(plate([[-0.0031, -0.0024], [0.0031, -0.0024], [0.0031, 0.0024], [-0.0031, 0.0024]].map(([a, b]) => [a + b * 0.7, b]), 0.0008), -0.0248 + k * 0.0062, 0.0082, 0.0004), k % 2 ? WHITE : gloss(0xf0441f)], [at(plate([[-0.0031, -0.0024], [0.0031, -0.0024], [0.0031, 0.0024], [-0.0031, 0.0024]].map(([a, b]) => [a - b * 0.7, b]), 0.0008), -0.0248 + k * 0.0062, 0.0082, -0.0012), k % 2 ? WHITE : gloss(0xf0441f)]);
  for (const s of [1]) parts.push([at(ball(0.0014, { sides: 8, rings: 5 }), s * (half - 0.0007), high + 0.0008, 0), lamp(0xffa21a, 2)]);
  return parts;
}

/** A palm: a leaning trunk in rings, a crown of leaves, coconuts. */
function palm() {
  const parts = [];
  const line = Array.from({ length: 9 }, (_, k) => { const t = k / 8; return [0.012 * t * t, 0.05 * t, 0.002 * Math.sin(t * 3)]; });
  parts.push([tube(line, line.map((_, k) => 0.0021 - 0.0009 * (k / 8)), { sides: 7 }), matt(0x8d6a42, 0.9)]);
  for (let k = 1; k < 8; k += 1) parts.push([placed(lathe([[0.0023 - k * 0.0001, -0.0004], [0.0025 - k * 0.0001, 0.0004]], { sides: 7 }), { at: line[k], ...along([line[k][0] - line[k - 1][0], line[k][1] - line[k - 1][1], line[k][2] - line[k - 1][2]]) }), matt(0x6e4f30, 0.9)]);
  const top = line[8];
  round(9, (a, k) => {
    const long = 0.022 + 0.004 * (k % 3), droop = 0.5 + 0.22 * (k % 2);
    const position = [], normal = [], index = [];
    const n = 7, c = [Math.cos(a), Math.sin(a)];
    for (let i = 0; i <= n; i += 1) {
      const t = i / n, out = long * t, y = 0.007 * Math.sin(t * 2.2) - droop * long * t * t, wide = 0.0046 * Math.sin(Math.min(1, t * 1.25 + 0.12) * Math.PI) ** 0.7 + 0.0002;
      const middle = [top[0] + c[0] * out, top[1] + y, top[2] + c[1] * out];
      for (const s of [-1, 0, 1]) { position.push(middle[0] - c[1] * wide * s, middle[1] - Math.abs(s) * wide * 0.55, middle[2] + c[0] * wide * s); normal.push(-c[1] * s * 0.45 + c[0] * 0.2, 0.88, c[0] * s * 0.45 + c[1] * 0.2); }
      if (i) { const q = i * 3; for (const s of [0, 1]) index.push(q - 3 + s, q - 2 + s, q + s, q + s, q - 2 + s, q + 1 + s, q - 3 + s, q + s, q - 2 + s, q + s, q + 1 + s, q - 2 + s); }
    }
    parts.push([{ position, normal, index }, gloss(k % 2 ? 0x3f9a3a : 0x57b548)]);
  });
  round(3, (a) => parts.push([at(ball(0.0017, { sides: 8, rings: 5 }), top[0] + Math.cos(a) * 0.002, top[1] - 0.0014, top[2] + Math.sin(a) * 0.002), matt(0x5a3a20)]));
  return parts;
}

/** The clock tower: a foot of stone, a clock on each side, a belfry, a spire of copper. */
function tower() {
  const parts = [];
  const COPPER = gloss(0x3f9b86), wide = 0.034;
  const box = (w, h, y, how, r = 0.0006) => parts.push([at(block(w, h, w, r), 0, y + h / 2, 0), how]);
  box(wide + 0.012, 0.004, 0, STONE2);
  box(wide + 0.006, 0.008, 0.004, STONE2, 0.0012);
  box(wide, 0.066, 0.012, STONE);
  box(wide + 0.005, 0.003, 0.05, STONE2);
  box(wide + 0.006, 0.0032, 0.078, STONE2);
  box(wide + 0.002, 0.03, 0.081, STONE);
  box(wide + 0.009, 0.0034, 0.111, STONE2);
  // Stones at its corners.
  for (let k = 0; k < 7; k += 1) for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) parts.push([at(block(k % 2 ? 0.0062 : 0.0084, 0.0042, k % 2 ? 0.0084 : 0.0062, 0.0004), x * (wide / 2 - 0.0026), 0.016 + k * 0.0052, z * (wide / 2 - 0.0026)), STONE2]);
  for (let side = 0; side < 4; side += 1) {
    const a = (side * Math.PI) / 2;
    const face = (shape, x, y, out, how) => { const one = placed(shape, { at: [x, y, out] }); parts.push([turned(one, a), how]); };
    // A door or a window below, windows above, the clock.
    const arched = (w, h) => [[-w / 2, 0], [w / 2, 0], [w / 2, h], ...round(12, (t) => t).slice(1, 6).map((t) => [Math.cos(t) * (w / 2), h + Math.sin(t) * (w / 2)]), [-w / 2, h]];
    if (side === 0) { face(plate(arched(0.0135, 0.0165), 0.0008), 0, 0.012, wide / 2, STONE2); face(plate(arched(0.0105, 0.0155), 0.0012), 0, 0.012, wide / 2, matt(0x5b3a22)); }
    for (const x of side ? [-0.0076, 0.0076] : [-0.0125, 0.0125]) face(plate(arched(0.0046, 0.009), 0.0008), x, 0.02, wide / 2, lamp(0xffca7a, 0.8));
    for (const x of [-0.009, 0, 0.009]) face(plate(arched(0.0046, 0.0105), 0.0008), x, 0.0575, wide / 2, lamp(0xffca7a, 0.8));
    const out = (wide + 0.002) / 2;
    const clock = (profile, how, sides = 26) => parts.push([turned(placed(lathe(profile, { sides }), { at: [0, 0.096, out], ...along([0, 0, 1]) }), a), how]);
    clock([[0.0122, 0], [0.0122, 0.0012], [0.0108, 0.0016]], BRASS);
    clock([[0.0109, 0.0009], [0, 0.0009]], lamp(0xfff4d8, 0.85));
    for (let k = 0; k < 12; k += 1) { const t = (k * Math.PI) / 6; face(placed(block(k % 3 ? 0.0006 : 0.001, 0.0022, 0.0004, 0), { x: [Math.cos(t), Math.sin(t), 0], y: [-Math.sin(t), Math.cos(t), 0] }), -Math.sin(t) * 0.0091, 0.096 + Math.cos(t) * 0.0091, out + 0.0011, IRON); }
    for (const [t, long, w] of [[0.9, 0.0082, 0.0009], [-1.1, 0.0056, 0.0013]]) face(placed(block(w, long, 0.0004, 0), { x: [Math.cos(t), Math.sin(t), 0], y: [-Math.sin(t), Math.cos(t), 0] }), -Math.sin(t) * long * 0.45, 0.096 + Math.cos(t) * long * 0.45, out + 0.0015, IRON);
  }
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) parts.push([at(block(0.0046, 0.017, 0.0046, 0.0003), x * 0.0125, 0.1228, z * 0.0125), STONE], [at(lathe([[0.0026, 0], [0, 0.0085]], { sides: 6 }), x * 0.0175, 0.1144, z * 0.0175), COPPER]);
  parts.push([at(lathe([[0.0062, 0], [0.0052, 0.0024], [0.0036, 0.0062], [0.0014, 0.0078], [0, 0.0078]], { sides: 14 }), 0, 0.1185, 0), BRASS]);
  box(0.0325, 0.0026, 0.1312, STONE2);
  parts.push([placed(lathe([[0.0228, 0], [0.0172, 0.0068], [0.0062, 0.0245], [0.0006, 0.0355]], { sides: 4, flat: true }), { at: [0, 0.1338, 0], x: [Math.SQRT1_2, 0, Math.SQRT1_2], y: [0, 1, 0], z: [-Math.SQRT1_2, 0, Math.SQRT1_2] }), COPPER]);
  parts.push([bar([0, 0.166, 0], [0, 0.176, 0], 0.0004), BRASS], [at(ball(0.0011, { sides: 8, rings: 5 }), 0, 0.1692, 0), BRASS], [at(plate([[-0.004, 0], [0.004, 0], [0.0052, 0.0016], [0.004, 0.0012], [-0.004, 0.0012]], 0.0004), 0, 0.173, 0), BRASS]);
  return parts;
}

/** A fountain of two bowls. Its water is drawn by who draws it. */
const fountain = () => [
  [lathe([[0.036, 0], [0.036, 0.0024], [0.0335, 0.0034], [0.0335, 0.0085], [0.0352, 0.0095], [0.0352, 0.0112], [0.0318, 0.0112], [0.0318, 0.004]], { sides: 36 }), STONE],
  [lathe([[0.0318, 0.0088], [0, 0.0088]], { sides: 30 }), { ...metal(0x2f8fa6, 0.05), coat: [0.55, 0.05, 0.08, 1] }],
  [lathe([[0.007, 0.004], [0.007, 0.0085], [0.0036, 0.011], [0.0028, 0.017], [0.0046, 0.0195], [0.0162, 0.0232], [0.0175, 0.0246], [0.0166, 0.0252], [0.0155, 0.0242]], { sides: 24 }), STONE],
  [lathe([[0.0156, 0.0242], [0, 0.0242]], { sides: 22 }), { ...metal(0x2f8fa6, 0.05), coat: [0.55, 0.05, 0.08, 1] }],
  [lathe([[0.0032, 0.0236], [0.0018, 0.027], [0.0026, 0.0295], [0.0012, 0.0312], [0, 0.0312]], { sides: 12 }), BRASS],
  ...round(8, (a) => [at(ball(0.0022, { sides: 8, rings: 5 }), Math.cos(a) * 0.0336, 0.0124, Math.sin(a) * 0.0336), STONE2]),
];

const MAKERS = { lamp: oldLamp, stall, table, phone, bench, barrel, tyre, cone, crate, post, palm, tower, fountain };
/** One of `THINGS`, as it looks in an arena. */
export const thing = (type, arena) => packedAs(type === 'lamp' && arena === 'deck' ? newLamp() : MAKERS[type]());
/** Colours that those made white are given, one after another. */
export const TINTS = { barrel: [0xe0592a, 0x2f79c4, 0xe0b32c, 0x3f9d5c] };

// ------------------------------------------------------------------ what is picked up, and what flies

/** The rocket: its nose +z. */
const rocket = () => [
  [placed(lathe([[0, -0.0098], [0.0024, -0.0098], [0.0031, -0.007], [0.0031, 0.0045], [0.0026, 0.0066]], { sides: 14 }), along([0, 0, 1])), WHITE],
  [placed(lathe([[0.0026, 0.0066], [0.0014, 0.0096], [0, 0.0108]], { sides: 14 }), along([0, 0, 1])), RED],
  [placed(lathe([[0.00325, -0.0012], [0.00325, 0.0014]], { sides: 14 }), along([0, 0, 1])), RED],
  ...round(4, (a) => [placed(plate([[0.0026, -0.0092], [0.0066, -0.0112], [0.0066, -0.0076], [0.0028, -0.0034]], 0.0006), { at: [0, 0, 0], x: [Math.cos(a), Math.sin(a), 0], y: [0, 0, 1] }), RED]),
];

/** A mine: a dome with studs, its lamp on top. */
export const mine = () => [
  [at(lathe([[0.0074, -0.0024], [0.0084, -0.0012], [0.0078, 0.0006], [0.0052, 0.0026], [0, 0.0032]], { sides: 18 }), 0, 0, 0), matt(0x2c2f3a, 0.45)],
  [lathe([[0.0085, -0.0016], [0.0085, -0.0006]], { sides: 18 }), gloss(0xffb21a)],
  ...round(6, (a) => [placed(lathe([[0.0011, 0], [0.0008, 0.0022], [0, 0.0024]], { sides: 7 }), { at: [Math.cos(a) * 0.0058, 0.0014, Math.sin(a) * 0.0058], ...along([Math.cos(a) * 0.7, 1, Math.sin(a) * 0.7]) }), CHROME]),
  [at(ball(0.0016, { sides: 9, rings: 6 }), 0, 0.0038, 0), lamp(0xff2a1a, 2.6)],
];

/** A gun of six barrels. */
const gun = () => [
  ...round(6, (a) => [placed(lathe([[0.0009, -0.002], [0.0009, 0.0105], [0.0005, 0.0105], [0.0005, 0.009]], { sides: 7 }), { at: [Math.cos(a) * 0.0021, Math.sin(a) * 0.0021, 0], ...along([0, 0, 1]) }), CHROME]),
  [placed(lathe([[0, -0.0096], [0.0036, -0.0096], [0.0042, -0.0082], [0.0042, -0.003], [0.0034, -0.0018], [0, -0.0018]], { sides: 14 }), along([0, 0, 1])), gloss(0xe2372f)],
  [placed(lathe([[0.0032, 0.0062], [0.0034, 0.0066], [0.0034, 0.0074], [0.0032, 0.0078]], { sides: 12 }), along([0, 0, 1])), BRASS],
  [at(block(0.0042, 0.0046, 0.005, 0.0006), 0, -0.0048, -0.0056), matt(0x24262f)],
];

/** Fireworks: a bundle of rockets in party paper. */
const fireworks = () => [[0, 0.0016, 0x8f4bff], [0.0042, 0, 0xff5f9e], [-0.0042, 0, 0x22c3c0], [0.0021, -0.0036, 0xffc42e], [-0.0021, -0.0036, 0x43b92f]].flatMap(([x, z, hex], k) => [
  [at(lathe([[0, -0.0078], [0.0021, -0.0078], [0.0021, 0.0046]], { sides: 10 }), x, 0, z), gloss(hex)], [at(lathe([[0.0027, 0.0046], [0, 0.0096]], { sides: 10 }), x, 0, z), k % 2 ? WHITE : BRASS],
  [at(lathe([[0.00215, -0.003], [0.00215, -0.001]], { sides: 10 }), x, 0, z), WHITE],
]);

/** An oil can with a long spout. */
const oil = () => [
  [lathe([[0, -0.0088], [0.0066, -0.0088], [0.007, -0.0078], [0.007, 0.001], [0.0058, 0.0032], [0.0016, 0.0058], [0.0016, 0.0074], [0, 0.0074]], { sides: 18 }), gloss(0x1b1d26)],
  [lathe([[0.00715, -0.0062], [0.00715, -0.0008]], { sides: 18 }), gloss(0xffb21a)],
  [tube([[0, 0.006, 0], [0.0022, 0.0098, 0], [0.0088, 0.0112, 0]], [0.0012, 0.001, 0.0005], { sides: 7 }), CHROME],
  [tube([[-0.0058, 0.0026, 0], [-0.0104, 0.0022, 0], [-0.0106, -0.0042, 0], [-0.0068, -0.0052, 0]], 0.0008, { sides: 6 }), CHROME],
];

/** The glove at the end of its spring: its knuckles +z. */
export const glove = () => [
  [at(pillow(0.0118, 0.0112, 0.0108, 0.0048, 3), 0, 0, 0.0036), gloss(0xe22a38)],
  [placed(pillow(0.0046, 0.0052, 0.009, 0.0022, 2), { at: [0.0062, 0.0008, 0.0004], x: [Math.cos(0.4), 0, -Math.sin(0.4)], y: [0, 1, 0] }), gloss(0xe22a38)],
  [placed(lathe([[0.0042, -0.0056], [0.0046, -0.0048], [0.0046, -0.0014], [0.004, -0.0006]], { sides: 14 }), along([0, 0, 1])), WHITE],
];
const packedGlove = () => [...glove(), ...round(3, () => 0).map((_, k) => [placed(ring(0.0036, 0.0006, { sides: 14, tubes: 5 }), { at: [0, 0, -0.0068 - k * 0.0018], ...along([0, 0.12, 1]) }), CHROME])];

/** A magnet as everyone draws one, its ends up. */
export const magnet = () => {
  const line = [[-0.0058, 0.0062, 0], [-0.0058, 0, 0], ...round(16, (a) => a).slice(1, 8).map((a) => [-Math.cos(a) * 0.0058, -Math.sin(a) * 0.0058, 0]), [0.0058, 0, 0], [0.0058, 0.0062, 0]];
  return [[tube(line, 0.0026, { sides: 10 }), gloss(0xe2372f)], ...[1, -1].map((s) => [at(lathe([[0.0027, 0], [0.0027, 0.0036], [0, 0.0036]], { sides: 10 }), s * 0.0058, 0.0062, 0), CHROME])];
};

/** The pickle of Big Dill's mortar, the cork of the Duke's bottle. */
export const pickle = () => [
  [placed(ball(1, { sides: 12, rings: 9 }), { at: [0, 0, 0], size: [0.0036, 0.0036, 0.0078] }), gloss(0x5f9c2e)],
  ...round(5, (a, k) => [0.003, 0, -0.003].map((z, i) => [at(ball(0.0007, { sides: 5, rings: 3 }), Math.cos(a + i * 0.5) * 0.0035 * Math.sqrt(1 - (z / 0.0078) ** 2), Math.sin(a + i * 0.5) * 0.0035 * Math.sqrt(1 - (z / 0.0078) ** 2), z), gloss(k % 2 ? 0x7fb944 : 0x4a7f22)])).flat(),
];
export const cork = () => [
  [placed(lathe([[0, -0.0052], [0.0027, -0.0052], [0.0027, 0.0012], [0.0036, 0.0026], [0.0038, 0.0052], [0.0026, 0.007], [0, 0.0076]], { sides: 14 }), along([0, 0, 1])), matt(0xd2a56d, 0.85)],
  [placed(lathe([[0.0028, -0.0002], [0.0031, 0.0009]], { sides: 14 }), along([0, 0, 1])), BRASS],
];

/** The hook on its chain. */
export const hook = () => [
  [at(lathe([[0.0011, 0], [0.0011, 0.003], [0, 0.003]], { sides: 7 }), 0, 0.0032, 0), CHROME],
  [tube([[0, 0.0036, 0], [0, 0.0012, 0], [0.0024, -0.001, 0], [0.0022, -0.0038, 0], [-0.0004, -0.005, 0], [-0.0028, -0.0034, 0], [-0.003, -0.0012, 0]], [0.0009, 0.001, 0.0013, 0.0014, 0.0013, 0.001, 0.0004], { sides: 7 }), BRASS],
];

/** The models of `FINDS`. */
export function findShapes() {
  const { nitro, repair } = bottles();
  return { rockets: packedAs(rocket()), mines: packedAs(mine()), gun: packedAs(gun()), fireworks: packedAs(fireworks()), oil: packedAs(oil()), glove: packedAs(packedGlove()), magnet: packedAs(magnet()), nitro, repair };
}
/** What `Arms.shots` draws, by its `type`, and what lies in wait. */
export const shotShapes = () => ({ rocket: packedAs(rocket()), pickle: packedAs(pickle()), cork: packedAs(cork()), mine: packedAs(mine()), glove: packedAs(glove()), hook: packedAs(hook()) });
