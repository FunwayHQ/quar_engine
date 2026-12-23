/**
 * Quaylight's boats and the people in them, as shapes (no Three.js): each in
 * axes of its own, its bow along +z, y = 0 at its waterline, +x on its left.
 * `extra` is `[kind, a, b, c]` for the paint: 1 a window that is lit at night,
 * 2 cloth that moves in the wind, 3 varnished wood, 0 paint as it is.
 */
import { Soup, light } from './quar-quaylight-build.js?v=7d02315182';

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));

const PAINT = [0, 0, 0, 0];
const WINDOW = [1, 0, 0, 0];
const CLOTH = [2, 0, 0, 0];
const VARNISH = [3, 0, 0, 0];
const BLACK = light(0x14161c);
const GOLD = light(0xd9a63a);
const CREAM = light(0xf1e7d2);
const WHITE = light(0xf6f4ee);
const MAHOGANY = light(0x8f4a22);
const PINE = light(0xc08a52);
const STEEL = light(0xc9d0d4);

/** A line of numbers through `[t, value]` points, smooth between them. */
const through = (points) => (t) => {
  let i = 0;
  while (i < points.length - 2 && t > points[i + 1][0]) i += 1;
  const [a, b] = [points[i], points[i + 1]];
  const u = clamp((t - a[0]) / (b[0] - a[0] || 1));
  return lerp(a[1], b[1], u * u * (3 - 2 * u));
};

/**
 * A hull from its stations: how wide (`beam`), how deep (`keel`) and how high
 * its sides are (`sheer`) from stern (t 0) to bow (t 1). `full`: from 1, round,
 * to 4, square. Gives the line of its rail.
 */
function hull(soup, { long, beam, keel, sheer, full = 1.6, n = 22, m = 7, colour, top = null, band = 0.25, extra = PAINT, deck = null, sunk = 0.0006, rail = null, thick = 0.00035 }) {
  const at = (k) => { const t = k / n; return { z: (t - 0.5) * long, b: Math.max(0.00002, beam(t) / 2), k: keel(t), s: sheer(t) }; };
  const stations = Array.from({ length: n + 1 }, (_, k) => at(k));
  for (const side of [1, -1]) {
    const rows = Array.from({ length: m + 1 }, (_, j) => stations.map(({ z, b, k, s }) => { const a = (j / m) * (Math.PI / 2); return [side * b * Math.sin(a) ** (1 / full), k + (s - k) * (1 - Math.cos(a) ** (2 / full)), z]; }));
    soup.sheet(rows, { extra, flip: side > 0, tint: (i, j) => (top && j / m > 1 - band ? top : colour) });
  }
  if (deck) soup.sheet([1, -1].map((side) => stations.map(({ z, b, s }) => [side * Math.max(0, b - 0.0002), s - sunk, z])), { colour: deck, extra: VARNISH, flip: false });
  if (rail) for (const side of [1, -1]) for (let k = 0; k < n; k += 1) { const [a, b] = [stations[k], stations[k + 1]]; soup.bar([side * a.b, a.s, a.z], [side * b.b, b.s, b.z], thick, { colour: rail, extra, sides: 5 }); }
  return stations;
}

/** A person, `tall` high, their feet at a place. */
export function figure(soup, at, { tall = 0.0086, coat = light(0x35507a), legs = light(0x22242c), skin = light(0xd9a27c), hat = null, turn = 0, arms = null, striped = false } = {}) {
  const [x, y, z] = at;
  const u = tall / 8.6;
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  const on = (a, b, d) => [x + (a * c + d * s) * u, y + b * u, z + (-a * s + d * c) * u];
  for (const k of [-1, 1]) soup.bar(on(k * 0.45, 0, 0), on(k * 0.36, 3.9, 0), 0.42 * u, { colour: legs, sides: 5 });
  const chest = striped ? 5 : 1;
  for (let k = 0; k < chest; k += 1) soup.lathe(on(0, 3.7 + k * (3.1 / chest), 0), [[(0.95 + 0.1 * k / chest) * u, 0], [(k === chest - 1 ? 0.9 : 1.02) * u, (3.1 / chest) * u], ...(k === chest - 1 ? [[0.3 * u, (3.1 / chest + 0.3) * u]] : [])], 7, { colour: striped ? (k % 2 ? WHITE : light(0xb0262c)) : coat, squash: 0.72, turn });
  soup.lathe(on(0, 7.0, 0), [[0.3 * u, 0], [0.62 * u, 0.4 * u], [0.68 * u, 0.85 * u], [0.45 * u, 1.35 * u], [0, 1.5 * u]], 7, { colour: skin });
  if (hat) soup.lathe(on(0, 8.05, 0), [[1.25 * u, 0], [1.2 * u, 0.1 * u], [0.72 * u, 0.12 * u], [0.68 * u, 0.62 * u], [0, 0.66 * u]], 9, { colour: hat });
  const hands = arms ?? [[-1.15, 3.9, 0.3], [1.15, 3.9, 0.3]];
  hands.forEach((hand, k) => { const side = k ? 1 : -1; const elbow = [(side * 1.25 + hand[0]) / 2 + side * 0.25, (6.4 + hand[1]) / 2 - 0.2, hand[2] / 2]; soup.bar(on(side * 0.92, 6.5, 0), on(...elbow), 0.28 * u, { colour: striped ? WHITE : coat, sides: 4 }); soup.bar(on(...elbow), on(...hand), 0.23 * u, { colour: striped ? WHITE : coat, sides: 4 }); });
}

/** Someone sitting. */
function sitter(soup, [x, y, z], coat, hat = null) {
  soup.lathe([x, y, z], [[0.0011, 0], [0.0012, 0.0012], [0.0009, 0.0033], [0.0003, 0.0036]], 7, { colour: coat });
  soup.lathe([x, y + 0.0036, z], [[0.0003, 0], [0.00068, 0.0005], [0.0006, 0.0012], [0, 0.0016]], 7, { colour: light(0xd9a27c) });
  if (hat) soup.lathe([x, y + 0.0049, z], [[0.0011, 0], [0.0007, 0.0001], [0.0006, 0.0006], [0, 0.0007]], 8, { colour: hat });
  soup.bar([x - 0.0005, y + 0.0004, z + 0.0004], [x - 0.0005, y + 0.0004, z + 0.0024], 0.0005, { colour: light(0x2a2f3c), sides: 4 });
  soup.bar([x + 0.0005, y + 0.0004, z + 0.0004], [x + 0.0005, y + 0.0004, z + 0.0024], 0.0005, { colour: light(0x2a2f3c), sides: 4 });
}

const crate = (soup, at, size, colour, turn = 0) => soup.box(at, size, turn, { colour, extra: VARNISH, skip: ['bottom'] });

/** Pieces of a boat: `body`, and what moves on it by itself, each with where it turns. */
export const SHAPES = {
  gondola() {
    const body = new Soup();
    const L = 0.044;
    const B = 0.0078;
    const sheer = through([[0, 0.0088], [0.08, 0.0054], [0.24, 0.0031], [0.55, 0.0026], [0.8, 0.0034], [0.93, 0.0062], [1, 0.0098]]);
    const keel = through([[0, 0.0066], [0.1, 0.0014], [0.25, -0.0012], [0.7, -0.0012], [0.9, 0.0018], [1, 0.0076]]);
    const beam = through([[0, 0.0004], [0.1, 0.0026], [0.32, 0.0068], [0.52, B], [0.72, 0.0066], [0.9, 0.0026], [1, 0.0003]]);
    hull(body, { long: L, beam, keel, sheer, full: 1.5, colour: BLACK, top: light(0x1d2028), rail: light(0x2a2d36), deck: light(0x1a1512), sunk: 0.0011, thick: 0.0003 });
    // The bow's steel comb and the stern's curl.
    const bow = L / 2 - 0.0003;
    body.bar([0, 0.0042, bow - 0.0012], [0, 0.0112, bow + 0.0006], 0.00042, { colour: STEEL, sides: 5 });
    body.bar([0, 0.0112, bow + 0.0006], [0, 0.0129, bow - 0.0006], 0.0005, { colour: STEEL, sides: 5, thin: 0.0002 });
    for (let k = 0; k < 6; k += 1) body.bar([0, 0.0052 + k * 0.00085, bow - 0.0009 + k * 0.0002], [0, 0.0052 + k * 0.00085, bow + 0.0011 + k * 0.0002], 0.0002, { colour: STEEL, sides: 4 });
    body.bar([0, 0.0086, -L / 2 + 0.0002], [0, 0.0106, -L / 2 + 0.0014], 0.0004, { colour: STEEL, sides: 5, thin: 0.0002 });
    // Gold along its sides, red cushions, and two who are being rowed.
    for (const side of [1, -1]) { for (const z of [0.0125, -0.0085]) body.lathe([side * 0.0021, 0.0037, z], [[0.0002, 0], [0.0005, 0.0005], [0.0002, 0.0012], [0, 0.0014]], 6, { colour: GOLD }); body.bar([side * 0.0037, 0.0021, -0.009], [side * 0.0037, 0.0021, 0.009], 0.00016, { colour: GOLD, sides: 4 }); }
    const RED = light(0x9c1f2e);
    body.box([0, 0.0022, -0.0012], [0.0052, 0.0014, 0.0032], 0, { colour: RED });
    body.box([0, 0.0041, -0.0029], [0.0056, 0.0036, 0.0007], 0, { colour: RED });
    body.box([0, 0.0061, -0.0029], [0.006, 0.0004, 0.0009], 0, { colour: GOLD });
    sitter(body, [-0.0013, 0.0027, -0.0011], light(0x3f6f8f));
    sitter(body, [0.0013, 0.0027, -0.0011], light(0xd8c06a), light(0xf0e4c4));
    // The oar's crutch.
    body.bar([-0.0033, 0.0026, -0.0118], [-0.0039, 0.0058, -0.0116], 0.0004, { colour: PINE, sides: 5 });
    const man = new Soup();
    figure(man, [0, 0, 0], { striped: true, legs: light(0x15171d), hat: light(0xe8d28a), turn: -0.35, arms: [[-1.7, 4.7, 1.6], [-0.7, 5.1, 1.9]] });
    const oar = new Soup();
    oar.bar([0, 0, 0.0095], [0, 0, -0.0135], 0.00022, { colour: PINE, extra: VARNISH, sides: 5 });
    oar.box([0, 0, -0.0165], [0.0003, 0.0011, 0.0066], 0, { colour: PINE, extra: VARNISH });
    return { body, parts: [{ name: 'man', soup: man, at: [0.0006, 0.0048, -0.0146] }, { name: 'oar', soup: oar, at: [-0.0039, 0.0058, -0.0116] }], lamps: [[0, 0.0066, 0.0174]], load: { at: [0, 0.0027, 0.0052], room: [0.0044, 0.0052] } };
  },

  taxi() {
    const body = new Soup();
    const L = 0.036;
    const sheer = through([[0, 0.0031], [0.4, 0.0032], [0.75, 0.0042], [1, 0.0056]]);
    const keel = through([[0, -0.0022], [0.6, -0.0024], [0.85, -0.001], [1, 0.0046]]);
    const beam = through([[0, 0.0094], [0.35, 0.0112], [0.65, 0.0104], [0.86, 0.0056], [1, 0.0003]]);
    hull(body, { long: L, beam, keel, sheer, full: 2, colour: WHITE, top: MAHOGANY, band: 0.45, rail: light(0xb8702f), deck: MAHOGANY, sunk: 0.0002, extra: VARNISH });
    body.quad([0.0047, -0.0022, -L / 2], [-0.0047, -0.0022, -L / 2], [-0.0047, 0.0031, -L / 2], [0.0047, 0.0031, -L / 2], { colour: MAHOGANY, extra: VARNISH });
    // The cabin: windows all round under a white roof, the pilot's seat before it, a well behind.
    const cab = [0.0, 0.0054, -0.0036];
    body.box(cab, [0.0084, 0.0042, 0.0122], 0, { colour: light(0x32424a), extra: WINDOW, skip: ['bottom', 'top'] });
    for (const z of [-0.0098, -0.0056, -0.0014, 0.0026]) for (const side of [1, -1]) body.bar([side * 0.0043, 0.0033, z], [side * 0.0043, 0.0076, z], 0.00032, { colour: MAHOGANY, extra: VARNISH, sides: 4 });
    body.sheet([-1, -0.5, 0, 0.5, 1].map((k) => Array.from({ length: 6 }, (_, i) => [k * 0.0048, 0.0076 + 0.0007 * (1 - k * k), lerp(-0.0108, 0.0034, i / 5)])), { colour: WHITE, flip: true });
    body.quad([0.0038, 0.0036, 0.0098], [-0.0038, 0.0036, 0.0098], [-0.0034, 0.0064, 0.0078], [0.0034, 0.0064, 0.0078], { colour: light(0x8fb4c0), extra: WINDOW, normal: [0, 0.5, 0.86] });
    body.quad([-0.0038, 0.0036, 0.0098], [0.0038, 0.0036, 0.0098], [0.0034, 0.0064, 0.0078], [-0.0034, 0.0064, 0.0078], { colour: light(0x8fb4c0), extra: WINDOW, normal: [0, -0.5, -0.86] });
    figure(body, [0.0012, 0.0014, 0.0058], { tall: 0.0074, coat: WHITE, legs: light(0x1d2a48), hat: null, arms: [[-0.8, 4.6, 1.8], [0.8, 4.6, 1.8]] });
    body.box([0, 0.0035, -0.0142], [0.0076, 0.0012, 0.0022], 0, { colour: light(0xe6d9bd) });
    sitter(body, [0.0016, 0.0031, -0.0138], light(0xa33a4b));
    body.bar([0, 0.0052, L / 2 - 0.0012], [0, 0.0074, L / 2 - 0.0016], 0.00016, { colour: STEEL, sides: 4 });
    const flag = new Soup();
    flag.sheet([0, 1].map((j) => Array.from({ length: 6 }, (_, i) => [0, 0.0022 - j * 0.0022, -i * 0.0009])), { extra: CLOTH, tint: (i) => (i < 2 ? light(0x2a5fa0) : i < 4 ? WHITE : light(0xd9962c)) });
    body.bar([0, 0.003, -L / 2 + 0.0006], [0, 0.0088, -L / 2 - 0.0006], 0.00014, { colour: PINE, sides: 4 });
    return { body, parts: [{ name: 'flag', soup: flag, at: [0, 0.0064, -L / 2 - 0.0005] }], lamps: [[0, 0.0078, L / 2 - 0.0016], [0, 0.0088, -L / 2 - 0.0006]], load: { at: [0, 0.0042, 0.0126], room: [0.0036, 0.0034] } };
  },

  barge() {
    const body = new Soup();
    const L = 0.05;
    const sheer = through([[0, 0.0044], [0.2, 0.0037], [0.7, 0.0037], [0.9, 0.0054], [1, 0.0068]]);
    const keel = through([[0, -0.001], [0.12, -0.0032], [0.8, -0.0032], [0.93, -0.001], [1, 0.0052]]);
    const beam = through([[0, 0.0098], [0.12, 0.0134], [0.4, 0.0145], [0.78, 0.0138], [0.93, 0.0078], [1, 0.0008]]);
    const GREEN = light(0x2f6a58);
    hull(body, { long: L, beam, keel, sheer, full: 2.7, colour: GREEN, top: light(0xe0c56a), band: 0.2, rail: light(0xb8472f), deck: light(0x8c6b48), sunk: 0.0014, thick: 0.00048 });
    body.quad([0.0049, -0.001, -L / 2], [-0.0049, -0.001, -L / 2], [-0.0049, 0.0044, -L / 2], [0.0049, 0.0044, -L / 2], { colour: GREEN });
    // A wheelhouse aft, its funnel, a derrick, and coils of rope.
    body.box([0, 0.0058, -0.0166], [0.0076, 0.0064, 0.0072], 0, { colour: WHITE, skip: ['bottom'] });
    for (const [x, z, w, d] of [[0, -0.01295, 0.006, 0.0002], [0.0039, -0.0166, 0.0002, 0.0052], [-0.0039, -0.0166, 0.0002, 0.0052], [0, -0.0203, 0.0052, 0.0002]]) body.box([x, 0.0069, z], [w, 0.0024, d], 0, { colour: light(0x33424a), extra: WINDOW });
    body.box([0, 0.0093, -0.0164], [0.0088, 0.0005, 0.0086], 0, { colour: light(0xb8472f) });
    body.lathe([0.002, 0.0094, -0.0184], [[0.0008, 0], [0.0008, 0.003], [0.001, 0.0031], [0.001, 0.0038], [0.0006, 0.0038]], 8, { colour: BLACK });
    body.bar([0, 0.0026, 0.0145], [0, 0.0102, 0.0138], 0.0004, { colour: PINE, extra: VARNISH, sides: 5 });
    body.bar([0, 0.0044, 0.0139], [0.0026, 0.0086, 0.0052], 0.00028, { colour: PINE, extra: VARNISH, sides: 5 });
    body.lathe([-0.0026, 0.0032, 0.0172], [[0.0014, 0], [0.0016, 0.0004], [0.0014, 0.0008], [0.0008, 0.0008], [0.0008, 0.0002]], 9, { colour: light(0xd2b98a) });
    for (const side of [1, -1]) for (const z of [-0.012, 0.0, 0.011]) body.lathe([side * 0.0073, 0.0006, z], [[0.0004, 0], [0.0007, 0.0006], [0.0007, 0.0018], [0.0003, 0.0024], [0, 0.0024]], 6, { colour: BLACK });
    figure(body, [-0.0032, 0.0024, -0.0098], { tall: 0.0082, coat: light(0x2f4d74), hat: light(0x22262e) });
    return { body, parts: [], lamps: [[0, 0.0108, 0.0138], [0, 0.0104, -0.0166]], load: { at: [0, 0.0025, 0.0006], room: [0.0104, 0.0186] } };
  },

  bus() {
    const body = new Soup();
    const L = 0.082;
    const sheer = through([[0, 0.0046], [0.3, 0.0044], [0.8, 0.0046], [1, 0.0062]]);
    const keel = through([[0, -0.002], [0.1, -0.0042], [0.85, -0.0042], [0.95, -0.002], [1, 0.004]]);
    const beam = through([[0, 0.0128], [0.1, 0.0172], [0.3, 0.0185], [0.75, 0.0184], [0.9, 0.0142], [0.97, 0.0076], [1, 0.0028]]);
    const YELLOW = light(0xe9b11f);
    hull(body, { long: L, beam, keel, sheer, full: 3, colour: light(0x20232c), top: WHITE, band: 0.42, rail: YELLOW, deck: light(0x8f9a9c), sunk: 0.0004, thick: 0.0005, n: 30 });
    body.quad([0.0064, -0.002, -L / 2], [-0.0064, -0.002, -L / 2], [-0.0064, 0.0046, -L / 2], [0.0064, 0.0046, -L / 2], { colour: light(0x20232c) });
    const cabin = (z0, z1) => {
      const mid = (z0 + z1) / 2;
      const long = z1 - z0;
      body.box([0, 0.0056, mid], [0.0148, 0.0028, long], 0, { colour: WHITE, skip: ['bottom', 'top'] });
      body.box([0, 0.0088, mid], [0.0146, 0.0038, long - 0.0002], 0, { colour: light(0x2c3b43), extra: WINDOW, skip: ['bottom', 'top'] });
      const n = Math.round(long / 0.0052);
      for (let k = 0; k <= n; k += 1) for (const side of [1, -1]) body.bar([side * 0.0074, 0.0068, lerp(z0, z1, k / n)], [side * 0.0074, 0.0108, lerp(z0, z1, k / n)], 0.00034, { colour: WHITE, sides: 4 });
      body.sheet([-1, -0.6, 0, 0.6, 1].map((k) => Array.from({ length: 4 }, (_, i) => [k * 0.0082, 0.0108 + 0.0009 * (1 - k * k), lerp(z0 - 0.0008, z1 + 0.0008, i / 3)])), { colour: WHITE, flip: true });
      for (const side of [1, -1]) body.box([side * 0.0081, 0.0108, mid], [0.0004, 0.0009, long + 0.0016], 0, { colour: YELLOW });
    };
    cabin(-0.0355, -0.0062);
    cabin(0.0052, 0.0245);
    // The landing deck between the cabins, open under its roof, with people standing.
    for (const [y, flip] of [[0.01045, true], [0.0102, false]]) body.sheet([-1, -0.6, 0, 0.6, 1].map((k) => Array.from({ length: 3 }, (_, i) => [k * 0.0079, y + 0.0009 * (1 - k * k), lerp(-0.0064, 0.0054, i / 2)])), { colour: WHITE, flip });
    for (const side of [1, -1]) for (const z of [-0.0055, 0.0045]) body.bar([side * 0.0074, 0.0044, z], [side * 0.0074, 0.0104, z], 0.0003, { colour: WHITE, sides: 4 });
    [[-0.0044, -0.0022, 0x8f3b4a], [0.0012, 0.0018, 0x3f6f8f], [0.0046, -0.0028, 0xd2b04a], [-0.0012, -0.0034, 0x4a7a56], [0.0036, 0.0024, 0x5a4a7a]].forEach(([x, z, coat], k) => figure(body, [x, 0.0042, z], { tall: 0.0066 - 0.0003 * (k % 3), coat: light(coat), turn: k * 1.7 }));
    // The bridge in front, over it a number board, and a mast.
    body.box([0, 0.0074, 0.0292], [0.0088, 0.0062, 0.0066], 0, { colour: WHITE, skip: ['bottom'] });
    body.box([0, 0.0088, 0.0292], [0.0092, 0.0026, 0.007], 0, { colour: light(0x2c3b43), extra: WINDOW, skip: ['bottom', 'top'] });
    body.box([0, 0.0108, 0.0292], [0.0098, 0.0006, 0.0076], 0, { colour: YELLOW });
    body.box([0, 0.0119, 0.0322], [0.0054, 0.0018, 0.0004], 0, { colour: light(0xf4d56a), extra: WINDOW });
    body.bar([0, 0.011, 0.0282], [0, 0.0135, 0.0282], 0.00022, { colour: STEEL, sides: 4 });
    for (const z of [-0.0385, 0.0375]) body.lathe([0, 0.0044, z], [[0.0012, 0], [0.0014, 0.0004], [0.0005, 0.0006], [0.0005, 0.0014], [0, 0.0015]], 7, { colour: YELLOW });
    return { body, parts: [], lamps: [[0, 0.0138, 0.0282], [0, 0.0122, -0.0352]], load: null };
  },

  ship() {
    const body = new Soup();
    const L = 0.112;
    const sheer = through([[0, 0.0158], [0.14, 0.0142], [0.2, 0.0106], [0.5, 0.0092], [0.78, 0.0104], [0.84, 0.0124], [1, 0.0146]]);
    const keel = through([[0, 0.003], [0.08, -0.0058], [0.75, -0.0062], [0.92, -0.003], [1, 0.009]]);
    const beam = through([[0, 0.0138], [0.14, 0.0196], [0.4, 0.0245], [0.68, 0.0236], [0.86, 0.0146], [0.96, 0.0052], [1, 0.0006]]);
    const OAK = light(0x5a3420);
    hull(body, { long: L, beam, keel, sheer, full: 1.9, colour: OAK, top: light(0x24303c), band: 0.16, rail: light(0xd9b464), deck: light(0xb78f5e), sunk: 0.0022, thick: 0.0005, n: 34, m: 9, extra: VARNISH });
    // A cream band with dark ports, the stern's windows and its gilding.
    for (const side of [1, -1]) {
      for (let k = 0; k < 30; k += 1) { const f = (t) => { const b = beam(t) / 2; const y = lerp(keel(t), sheer(t), 0.66); return [side * (b * 0.985 + 0.0003), y, (t - 0.5) * L]; }; const [a, b] = [f(0.05 + k * 0.03), f(0.05 + (k + 1) * 0.03)]; const [p, q] = side > 0 ? [b, a] : [a, b]; body.quad([p[0], p[1] - 0.0009, p[2]], [q[0], q[1] - 0.0009, q[2]], [q[0], q[1] + 0.0009, q[2]], [p[0], p[1] + 0.0009, p[2]], { colour: CREAM }); }
      for (let k = 0; k < 8; k += 1) { const t = 0.2 + k * 0.078; const b = beam(t) / 2; body.box([side * (b * 0.985 + 0.0004), lerp(keel(t), sheer(t), 0.66), (t - 0.5) * L], [0.0004, 0.0012, 0.0014], 0, { colour: light(0x20140e) }); }
    }
    const stern = -L / 2;
    body.quad([0.0069, 0.003, stern], [-0.0069, 0.003, stern], [-0.0069, 0.0158, stern], [0.0069, 0.0158, stern], { colour: OAK, extra: VARNISH });
    for (let k = -2; k <= 2; k += 1) body.box([k * 0.0024, 0.0109, stern - 0.0002], [0.0016, 0.0026, 0.0004], 0, { colour: light(0x3a3226), extra: WINDOW });
    for (const y of [0.0088, 0.0131]) body.box([0, y, stern - 0.0003], [0.0132, 0.0006, 0.0006], 0, { colour: GOLD });
    body.lathe([0, 0.0162, stern - 0.0006], [[0.0004, 0], [0.0009, 0.0006], [0.0009, 0.002], [0.0003, 0.0027], [0, 0.003]], 6, { colour: GOLD, extra: WINDOW });
    // The cabin's top aft, hatches, the boat on deck, and the wheel.
    body.box([0, 0.0126, -0.0438], [0.0146, 0.0014, 0.0188], 0, { colour: light(0xb78f5e), extra: VARNISH });
    for (const z of [-0.0085, 0.0185]) crate(body, [0, 0.0082, z], [0.0068, 0.0014, 0.0064], light(0x7a5636));
    body.lathe([0, 0.0139, -0.0402], [[0.0002, 0], [0.0002, 0.002]], 5, { colour: OAK });
    for (let k = 0; k < 8; k += 1) { const a = (k / 8) * Math.PI * 2; body.bar([0, 0.0162, -0.0402], [Math.cos(a) * 0.0017, 0.0162 + Math.sin(a) * 0.0017, -0.0402], 0.00013, { colour: PINE, sides: 3 }); }
    figure(body, [0, 0.0133, -0.0424], { tall: 0.0088, coat: light(0x1f3358), hat: light(0x1a1c22), arms: [[-1.2, 4.9, 1.8], [1.2, 4.9, 1.8]] });
    figure(body, [0.005, 0.0074, 0.0075], { coat: light(0xd8d0bc), legs: light(0x5a4a38), turn: 1.2 });
    figure(body, [-0.0045, 0.0076, 0.0282], { coat: light(0x7a2f2a), legs: light(0x2a2c34), turn: -0.6 });
    // The bowsprit, two masts with their yards, and the rigging.
    const ROPE = light(0x3c3025);
    const rope = (a, b, r = 0.00012) => body.bar(a, b, r, { colour: ROPE, sides: 3 });
    const tip = [0, 0.0232, L / 2 + 0.0175];
    body.bar([0, 0.0136, L / 2 - 0.006], tip, 0.0007, { colour: PINE, extra: VARNISH, sides: 6, thin: 0.0003 });
    const sails = new Soup();
    const masts = [[0.0215, 0.0855], [-0.0205, 0.094]];
    for (const [z, tall] of masts) {
      body.bar([0, 0.002, z], [0, tall, z - 0.0018], 0.0011, { colour: PINE, extra: VARNISH, sides: 7, thin: 0.00034 });
      const yards = [0.026, 0.046, 0.0635, 0.078];
      const wide = [0.0205, 0.0172, 0.0132, 0.0092];
      yards.forEach((y, k) => {
        body.bar([-wide[k], y, z + 0.0011], [wide[k], y, z + 0.0011], 0.00042, { colour: PINE, extra: VARNISH, sides: 5 });
        if (k === 3) return;
        // Each sail hangs from the yard above it and bellies to the wind.
        const [y1, y0, w1, w0] = [yards[k + 1] - 0.0008, y + 0.0014, wide[k + 1] * 0.93, wide[k] * 0.93];
        const rows = Array.from({ length: 6 }, (_, j) => { const v = j / 5; const w = lerp(w0, w1, v); return Array.from({ length: 9 }, (_, i) => { const u = i / 4 - 1; return [u * w, lerp(y0, y1, v) + 0.0016 * (1 - v) * (1 - u * u), z + 0.0016 + 0.0042 * Math.sin(Math.PI * (0.12 + 0.8 * v)) * (1 - u * u * 0.72)]; }); });
        sails.sheet(rows, { colour: k === 1 ? light(0xf2e8d3) : light(0xeee2ca), extra: CLOTH, flip: true });
      });
      for (const side of [1, -1]) for (let k = 0; k < 4; k += 1) rope([side * 0.0118, 0.0092, z - 0.002 - k * 0.0021], [side * 0.0006, 0.058, z - 0.001]);
      for (const side of [1, -1]) for (let k = 1; k < 9; k += 1) { const t = k / 10; const p = (j) => [side * lerp(0.0118, 0.0006, t), lerp(0.0092, 0.058, t), lerp(z - 0.002 - j * 0.0021, z - 0.001, t)]; rope(p(0), p(3), 0.00008); }
      rope([0, tall - 0.003, z - 0.0018], [0, 0.0148, z - 0.034 < stern ? stern + 0.001 : z - 0.034]);
    }
    rope([0, 0.0825, masts[0][0] - 0.0016], tip);
    rope([0, 0.058, masts[0][0] - 0.001], [0, 0.0186, L / 2 + 0.006]);
    rope([0, 0.09, masts[1][0] - 0.0016], [0, 0.058, masts[0][0] - 0.001]);
    // The jibs, three-cornered between the foremast and the bowsprit.
    for (const [low, high, back] of [[tip, [0, 0.074, masts[0][0]], [0, 0.0245, 0.0365]], [[0, 0.0186, L / 2 + 0.006], [0, 0.056, masts[0][0]], [0, 0.0205, 0.0315]]]) {
      const rows = Array.from({ length: 6 }, (_, j) => { const v = j / 5; return Array.from({ length: 6 }, (_, i) => { const u = i / 5; const a = low.map((q, k) => lerp(q, high[k], v)); const b = back.map((q, k) => lerp(q, high[k], v)); return [0.0034 * Math.sin(Math.PI * u) * (1 - v), lerp(a[1], b[1], u) + 0.0008, lerp(a[2], b[2], u) - 0.0008]; }); });
      sails.sheet(rows, { colour: light(0xf2e8d3), extra: CLOTH });
    }
    const flags = new Soup();
    const pennant = (y, z, long, colours) => flags.sheet([0, 1].map((j) => Array.from({ length: 9 }, (_, i) => [0, y - j * 0.0024 * (1 - i / 10), z - (i / 8) * long])), { extra: CLOTH, tint: (i, j) => colours[j] });
    pennant(0.0938, masts[1][0] - 0.0018, 0.0165, [light(0x9a4fd8), light(0xcdb2f5)]);
    pennant(0.0853, masts[0][0] - 0.0018, 0.0125, [light(0xe9b11f), light(0xf4d98a)]);
    return { body, parts: [{ name: 'sails', soup: sails, at: [0, 0, 0] }, { name: 'flag', soup: flags, at: [0, 0, 0] }], lamps: [[0, 0.0176, stern - 0.0006], [0, 0.0248, L / 2 + 0.0165], [0, 0.03, masts[1][0] + 0.002]], load: { at: [0, 0.0072, 0.005], room: [0.0105, 0.011] } };
  },
};

/** What a boat has been loaded with: people sitting, or crates and barrels. */
export function loadShape(kind, load) {
  const soup = new Soup();
  if (kind === 'people') {
    [[-1, -0.6, 0xb03a5b], [1, -0.6, 0xf0e4c4], [-1, 0.7, 0x3d8a5a], [1, 0.7, 0x5a6fb0]].forEach(([x, z, coat], k) => sitter(soup, [x * 0.0012, 0, z * 0.0018], light(coat), k % 3 === 1 ? light(0x2a2f3c) : null));
    soup.box([0, 0.0006, -0.0042], [0.0026, 0.0014, 0.0013], 0.2, { colour: light(0x7a4a2a) });
  } else {
    const tone = [0xb98b52, 0xa87a44, 0xc79a60].map(light);
    let k = 0;
    for (const z of [-1, 0, 1]) for (const x of [-1, 1]) { crate(soup, [x * 0.0021, 0.0013, z * 0.0046], [0.0034, 0.0026, 0.0038], tone[k % 3], (k % 2) * 0.06); k += 1; }
    crate(soup, [0.0004, 0.0036, -0.0036], [0.0032, 0.0022, 0.0034], tone[1], 0.2);
    const fill = { lemons: 0xf2c62e, oranges: 0xef7f1e, flowers: 0xd84a7a, 'fresh bread': 0xc98a3e }[load];
    if (fill) for (let i = 0; i < 9; i += 1) soup.lathe([0.0021 + ((i % 3) - 1) * 0.0009, 0.0026, 0.0046 + (Math.floor(i / 3) - 1) * 0.001], [[0.0002, 0], [0.0005, 0.0003], [0.0004, 0.0007], [0, 0.0009]], 6, { colour: light(fill) });
    for (const x of [-1, 1]) soup.lathe([x * 0.0024, 0, 0.0086], [[0.0011, 0], [0.0014, 0.0012], [0.0014, 0.002], [0.0011, 0.0032], [0, 0.0032]], 9, { colour: light(0x7a5636) });
  }
  return soup;
}

/** One person of the crowd, their feet at the origin, facing +z: the paint moves the legs (`extra` 1 and 2) and dyes the coat (`extra.y` 1). */
export function walker() {
  const soup = new Soup();
  const u = 0.001;
  for (const k of [-1, 1]) soup.bar([k * 0.42 * u, 0, 0], [k * 0.36 * u, 3.9 * u, 0], 0.4 * u, { colour: light(0x2a2c36), extra: [k > 0 ? 1 : 2, 0, 0, 0], sides: 5 });
  soup.lathe([0, 3.5 * u, 0], [[1.12 * u, 0], [1.0 * u, 1.5 * u], [1.02 * u, 3.0 * u], [0.3 * u, 3.5 * u]], 8, { colour: [1, 1, 1], extra: [0, 1, 0, 0], squash: 0.7 });
  for (const k of [-1, 1]) soup.bar([k * 1.0 * u, 6.4 * u, 0], [k * 1.2 * u, 3.7 * u, 0.2 * u], 0.27 * u, { colour: [0.86, 0.86, 0.86], extra: [k > 0 ? 4 : 3, 1, 0, 0], sides: 4 });
  soup.lathe([0, 7 * u, 0], [[0.3 * u, 0], [0.62 * u, 0.4 * u], [0.68 * u, 0.9 * u], [0.5 * u, 1.35 * u], [0, 1.55 * u]], 8, { colour: light(0xd9a27c), extra: [0, 0, 1, 0] });
  soup.lathe([0, 7.75 * u, -0.08 * u], [[0.72 * u, 0], [0.7 * u, 0.4 * u], [0.42 * u, 0.82 * u], [0, 0.9 * u]], 8, { colour: light(0x3a2a20), extra: [0, 0, 2, 0] });
  return soup;
}

/** A pigeon at 1:200 would be a dot: these are twice as large. Its wings (`extra.x` 5 and 6) beat in the paint. */
export function pigeon() {
  const soup = new Soup();
  const u = 0.001;
  const grey = light(0x7d8794);
  soup.sheet([[0, 0.02], [0.32, 0.2], [0.46, 0.5], [0.34, 0.8], [0.04, 1]].map(([r, t]) => Array.from({ length: 7 }, (_, k) => { const a = (k / 6) * Math.PI * 2; return [Math.cos(a) * r * u, (0.75 + Math.sin(a) * r * 0.9) * u, (t - 0.55) * 2.5 * u]; })), { colour: grey });
  soup.lathe([0, 1.15 * u, 1.0 * u], [[0.1 * u, -0.2 * u], [0.27 * u, 0.05 * u], [0.2 * u, 0.38 * u], [0, 0.45 * u]], 6, { colour: light(0x4f6d6a) });
  soup.bar([0, 1.3 * u, 1.15 * u], [0, 1.24 * u, 1.55 * u], 0.08 * u, { colour: light(0xd9962c), sides: 3, thin: 0.02 * u });
  for (const k of [-1, 1]) { soup.tri([k * 0.25 * u, 1.05 * u, 0.55 * u], [k * 0.25 * u, 1.05 * u, -0.7 * u], [k * 2.3 * u, 1.05 * u, -0.45 * u], { colour: light(0x9aa4b0), extra: [k > 0 ? 5 : 6, 0, 0, 0], normal: [0, 1, 0] }); soup.tri([k * 0.25 * u, 1.05 * u, 0.55 * u], [k * 2.3 * u, 1.05 * u, -0.45 * u], [k * 1.9 * u, 1.05 * u, 0.3 * u], { colour: light(0x9aa4b0), extra: [k > 0 ? 5 : 6, 0, 0, 0], normal: [0, 1, 0] }); }
  soup.tri([-0.3 * u, 0.85 * u, -1.0 * u], [0.3 * u, 0.85 * u, -1.0 * u], [0, 0.8 * u, -2.1 * u], { colour: light(0x5c6570), normal: [0, 1, 0] });
  return soup;
}
