/**
 * What makes each of Bangerdome's arenas a place of its own: the skin of the
 * wall round it, what rises behind the viewers, the car park's upright
 * sides, the scrapyard's crane. Shapes only, as lists of `[shape, look]` in
 * the dome's metres; no Three.js.
 */
import { seeded } from './quar-shared.js?v=66e4bd7ac0';
import { quads } from './quar-testorace-arena.js?v=a1a6c7a5b3';
import { GLASS, gloss, lamp, matt, metal, packedAs } from './quar-testorace-bodies.js?v=3f004a88f0';
import { along, ball, block, lathe, placed, plate, tube } from './quar-testorace-shapes.js?v=3ee6a8cb18';
import { levels } from './quar-bangerdome-floor.js?v=855616b119';

const CHROME = metal(0xc9ccd6, 0.2), DARK = matt(0x17161d, 0.9);
const lerp = (a, b, t) => a + (b - a) * t;
/** From where to where of the way round something rises behind the viewers: evenly to either side of the back's middle. */
const BEHIND = [0.283, 0.8833];

/** Places round the dome as far apart as `apart`, `out` outside the wall's foot, from `from` to `to` of the way round. */
function evenly(round, apart, out = 0, from = 0, to = 1) {
  const n = 720, line = [];
  let far = 0, last = null;
  for (let k = 0; k <= n; k += 1) {
    const u = lerp(from, to, k / n) * round.sections, p = round.at(u, out);
    if (last) far += Math.hypot(p.x - last.x, p.z - last.z);
    last = p;
    line.push({ ...p, u, far });
  }
  const many = Math.max(1, Math.round(far / apart)), list = [];
  let i = 0;
  for (let k = 0; k < many; k += 1) { const goal = ((k + 0.5) * far) / many; while (line[i + 1].far < goal) i += 1; list.push(line[i]); }
  return Object.assign(list, { apart: far / many });
}
/** A shape set against the wall there: its x along the wall, its z into the dome. */
const facing = (shape, p, y = 0, in1 = 0, aside = 0) => placed(shape, { at: [p.x - p.nx * in1 - p.nz * aside, y, p.z - p.nz * in1 + p.nx * aside], x: [-p.nz, 0, p.nx], y: [0, 1, 0], z: [-p.nx, 0, -p.nz] });
/** Flat, its corners against the clock as seen, facing +z. */
const sheet = (w, h, x = 0, y = 0, z = 0) => ({ position: [x - w / 2, y - h / 2, z, x + w / 2, y - h / 2, z, x + w / 2, y + h / 2, z, x - w / 2, y + h / 2, z], normal: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], index: [0, 1, 2, 0, 2, 3] });

// ------------------------------------------------------------------ the scrapyard

const OLD = [0xc9483a, 0x3474b8, 0xd9a32c, 0x4a8f52, 0xd8d2c4, 0x8a4f9e, 0xc76a2a, 0x5a6a78, 0x9b3030, 0x2f8f94];
function heap(round) {
  const random = seeded(11);
  const parts = [];
  // Old cars pressed into bales, two high all the way round.
  for (let row = 0; row < 2; row += 1) {
    const list = evenly(round, 0.029, 0.004);
    for (const p of list) {
      const colour = Math.floor(random() * OLD.length);
      let y = row * 0.0163 + 0.0002;
      for (let k = 0; k < 4; k += 1) {
        const high = [0.0048, 0.0034, 0.0046, 0.0032][k], hex = random() < 0.62 ? OLD[colour] : random() < 0.5 ? 0x55565e : OLD[Math.floor(random() * OLD.length)];
        const wide = list.apart * (0.93 + random() * 0.08), deep = 0.009 + random() * 0.0028;
        const lean = (random() - 0.5) * 0.07;
        parts.push([facing(placed(block(wide, high, deep, 0), { x: [Math.cos(lean), Math.sin(lean), 0], y: [-Math.sin(lean), Math.cos(lean), 0] }), p, y + high / 2, 0, (random() - 0.5) * 0.0018), { ...gloss(hex), coat: [0.3, 0.42, 0, 0.35] }]);
        y += high;
      }
      if (random() < 0.4) parts.push([facing(block(0.0052, 0.0022, 0.002, 0), p, row * 0.0163 + 0.006 + random() * 0.006, 0.005, (random() - 0.5) * 0.016), CHROME]);
    }
  }
  return parts;
}

/** Where the heaps behind the viewers are: higher the further back. */
const heapsAt = (round) => evenly(round, 0.083, round.wall.thick + 5 * round.row.deep + 0.03, ...BEHIND).filter((p) => p.nz < 0.3);
const heapTop = (p) => { const back = Math.max(0, 0.3 - p.nz) / 1.3; return 0.06 + (0.062 + 0.02 * Math.sin(p.u * 9.7)) * back; };

/** Where old cars stand on each other on those heaps: `[x, y, z, turn, crush, look]`. */
export function stacks(round) {
  const random = seeded(5), list = [];
  for (const p of heapsAt(round)) for (const side of [-1, 1]) {
    const back = Math.max(0, 0.3 - p.nz) / 1.3, many = 2 + Math.round(back * 1.1 + random() * 1.6);
    let y = heapTop(p);
    for (let k = 0; k < many; k += 1) {
      const crush = 0.1 + random() * 0.5, out = (random() - 0.5) * 0.012, along = side * (0.0205 - k * 0.0016) + (random() - 0.5) * 0.008;
      list.push([p.x + p.nx * out - p.nz * along, y, p.z + p.nz * out + p.nx * along, Math.atan2(p.nx, p.nz) + Math.PI / 2 + (random() - 0.5) * 0.7, crush, Math.floor(random() * 8)]);
      y += 0.0128 * (1 - 0.52 * crush);
    }
  }
  return list;
}

/** One of them, of few corners, for there are many: as long and as high as an old car on the ground, so that it is crushed the same way. */
export function heaped() {
  const both = (list) => [...list, ...list.map((four) => four.map(([x, y, z]) => [-x, y, z]))];
  // Each face looks away from its middle, however its corners were told.
  const out = (list) => list.map((four) => {
    const [a, d, c] = four, u = c.map((v, k) => v - d[k]), w = a.map((v, k) => v - d[k]), at = four.reduce((sum, v) => sum.map((o, k) => o + v[k] / 4), [0, 0, 0]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    return n[0] * at[0] + n[1] * (at[1] - 0.45) + n[2] * at[2] * 0.3 > 0 ? [...four].reverse() : four;
  });
  // Its outline from the side, back to front, and how wide it is there.
  const line = [[-1.745, 0.34, 0.68], [-1.72, 0.6, 0.72], [-1.1, 0.66, 0.77], [0.72, 0.66, 0.77], [1.66, 0.56, 0.7], [1.745, 0.32, 0.66]];
  const shell = [], side = [], glass = [], rims = [];
  const sill = (z, half) => [half, 0.2, z];
  for (let k = 0; k < line.length - 1; k += 1) {
    const [[z0, y0, w0], [z1, y1, w1]] = [line[k], line[k + 1]];
    shell.push([[-w0, y0, z0], [-w1, y1, z1], [w1, y1, z1], [w0, y0, z0]]);
    side.push([sill(z0 * 0.98, w0 * 1.02), [w0, y0, z0], [w1, y1, z1], sill(z1 * 0.98, w1 * 1.02)]);
  }
  shell.push([[-0.68, 0.2, -1.71], [-0.68, 0.34, -1.745], [0.68, 0.34, -1.745], [0.68, 0.2, -1.71]], [[0.66, 0.2, 1.71], [0.66, 0.32, 1.745], [-0.66, 0.32, 1.745], [-0.66, 0.2, 1.71]]);
  // The cabin: its roof, its panes all round, between them its pillars.
  const [foot, head] = [[[0.66, 0.65, -1.12], [0.66, 0.65, 0.72]], [[0.5, 1.06, -0.72], [0.5, 1.06, 0.22]]];
  shell.push([[-0.5, 1.06, -0.72], [-0.5, 1.06, 0.22], [0.5, 1.06, 0.22], [0.5, 1.06, -0.72]]);
  side.push([foot[0], head[0], head[1], foot[1]]);
  shell.push([[-0.66, 0.65, -1.12], [-0.5, 1.06, -0.72], [0.5, 1.06, -0.72], [0.66, 0.65, -1.12]], [[0.66, 0.65, 0.72], [0.5, 1.06, 0.22], [-0.5, 1.06, 0.22], [-0.66, 0.65, 0.72]]);
  const pane = ([a, b, c, d], out) => { const middle = [0, 1, 2].map((i) => (a[i] + b[i] + c[i] + d[i]) / 4); return [a, b, c, d].map((p) => p.map((v, i) => middle[i] + (v - middle[i]) * 0.82 + out[i])); };
  glass.push(pane(shell.at(-2), [0, 0.008, -0.01]), pane(shell.at(-1), [0, 0.008, 0.01]));

  const panes = [[[0.66, 0.65, -1.0], [0.5, 1.06, -0.66], [0.5, 1.06, -0.24], [0.66, 0.65, -0.2]], [[0.66, 0.65, -0.2], [0.5, 1.06, -0.24], [0.5, 1.06, 0.2], [0.66, 0.65, 0.62]]].map((four) => pane(four, [0.012, 0.004, 0]));
  for (const z of [-1.1, 1.08]) for (let k = 0; k < 3; k += 1) {
    const at = (a) => [0.8, 0.25 + 0.25 * Math.sin(a), z + 0.25 * Math.cos(a)], a = (k / 6) * Math.PI * 2;
    rims.push([at(a), at(a + Math.PI / 3), at(a + Math.PI), at(a + (Math.PI * 4) / 3)]);
  }
  return packedAs([[quads(out([...shell, ...both(side)])), gloss(0xffffff)], [quads(out([...glass, ...both(panes)])), GLASS], [quads(out(both(rims))), matt(0x17171c, 0.9)]]);
}

/** What they lie on: pressed cars, tyres, tin, all of it leaning. */
function heaps(round) {
  const random = seeded(17), parts = [];
  for (const p of heapsAt(round)) {
    const top = heapTop(p);
    for (let y = -0.012, k = 0; y < top - 0.002; k += 1) {
      const high = Math.min(top - y, 0.009 + random() * 0.006), wide = 0.078 - 0.03 * ((y + 0.012) / (top + 0.012)), hex = random() < 0.7 ? OLD[Math.floor(random() * OLD.length)] : 0x55565e;
      parts.push([facing(block(wide * (0.86 + random() * 0.2), high, 0.03, 0.0012), p, y + high / 2, (random() - 0.5) * 0.007, (random() - 0.5) * 0.01), { ...gloss(hex), coat: [0.3, 0.5, 0, 0.25] }]);
      y += high;
    }
    // Tyres and a sheet of tin thrown on.
    for (let k = 0; k < 2; k += 1) { const a = (random() - 0.5) * 0.06; parts.push([facing(placed(lathe([[0.004, -0.0022], [0.0075, -0.0026], [0.0082, 0], [0.0075, 0.0026], [0.004, 0.0022]], { sides: 12 }), { x: [1, 0, 0], y: [0, 0.35, 0.94], z: [0, -0.94, 0.35] }), p, 0.02 + random() * 0.03, 0.017, a), matt(0x17171c, 0.9)]); }
  }
  return parts;
}

/** The crane's parts: what stands still, and what turns with its arm (which lies along +x from the mast's top, y 0 there). */
export const CRANE = { high: 0.335, long: 0.78, over: 0.0105 };
export function crane([x, z]) {
  const YELLOW = gloss(0xf5b21c), mast = [], arm = [];
  const lattice = (list, at, long, step, half, how, r = 0.0009) => {
    const corners = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
    for (const [a, b] of corners) list.push([tube([at(0, a * half, b * half), at(long, a * half, b * half)], r * 1.35, { sides: 5 }), how]);
    const n = Math.round(long / step);
    for (let k = 0; k < n; k += 1) corners.forEach(([a, b], i) => { const [c, d] = corners[(i + 1) % 4]; const flip = (k + i) % 2; list.push([tube([at((k * long) / n, (flip ? a : c) * half, (flip ? b : d) * half), at(((k + 1) * long) / n, (flip ? c : a) * half, (flip ? d : b) * half)], r * 0.75, { sides: 3, ends: false }), how]); });
  };
  mast.push([placed(block(0.05, 0.014, 0.05, 0.002), { at: [x, -0.005, z] }), matt(0x77757c)]);
  lattice(mast, (t, a, b) => [x + a, t, z + b], CRANE.high - 0.012, 0.021, 0.0085, YELLOW);
  mast.push([placed(lathe([[0.0135, 0], [0.0135, 0.005], [0.011, 0.007], [0, 0.007]], { sides: 18 }), { at: [x, CRANE.high - 0.013, z] }), DARK]);
  // The arm: three-sided, thinner towards its end; its cab, the short arm behind with its weight, the ropes over the top.
  const high = 0.013;
  const chord = (t, k) => [t, [0, 0, high][k] * (1 - 0.35 * (t / CRANE.long)), [0.0062, -0.0062, 0][k]];
  for (let k = 0; k < 3; k += 1) arm.push([tube([chord(-0.15, k), chord(CRANE.long, k)], 0.0012, { sides: 5 }), YELLOW]);
  const n = 44;
  for (let k = 0; k < n; k += 1) {
    const [a, b] = [-0.15 + (k * (CRANE.long + 0.15)) / n, -0.15 + ((k + 1) * (CRANE.long + 0.15)) / n];
    for (const s of [0, 1]) arm.push([tube([chord(a, k % 2 ? s : 2), chord(b, k % 2 ? 2 : s)], 0.0007, { sides: 3, ends: false }), YELLOW]);
    arm.push([tube([chord(a, k % 2), chord(b, (k + 1) % 2)], 0.0006, { sides: 3, ends: false }), YELLOW]);
  }
  arm.push([tube([[0, 0.05, 0], [CRANE.long * 0.55, high * 0.8, 0]], 0.0005, { sides: 4 }), CHROME], [tube([[0, 0.05, 0], [-0.14, high, 0]], 0.0005, { sides: 4 }), CHROME]);
  for (const s of [1, -1]) arm.push([tube([[0.007, 0.004, s * 0.006], [0, 0.051, 0]], 0.0011, { sides: 5 }), YELLOW], [tube([[-0.007, 0.004, s * 0.006], [0, 0.051, 0]], 0.0011, { sides: 5 }), YELLOW]);
  arm.push([placed(block(0.026, 0.026, 0.015, 0.0015), { at: [-0.13, -0.009, 0] }), matt(0x6d6b73)], [placed(block(0.0262, 0.004, 0.0152, 0), { at: [-0.13, -0.003, 0] }), YELLOW]);
  arm.push([placed(block(0.018, 0.016, 0.013, 0.002), { at: [0.013, -0.011, 0.0132] }), YELLOW], [placed(block(0.0125, 0.0092, 0.0134, 0.0012), { at: [0.0175, -0.0098, 0.0133] }), { ...metal(0x6fb6d0, 0.05), coat: [0.7, 0.05, 0.25, 1] }]);
  arm.push([placed(ball(0.002, { sides: 8, rings: 5 }), { at: [CRANE.long, 0.0105, 0] }), lamp(0xff3020, 2.4)], [placed(ball(0.002, { sides: 8, rings: 5 }), { at: [0, 0.053, 0] }), lamp(0xff3020, 2.4)]);
  // The trolley under it, and the magnet, about the middle of its underside.
  const trolley = [[placed(block(0.014, 0.004, 0.015, 0.0008), { at: [0, -0.003, 0] }), DARK]];
  const magnet = [
    [lathe([[0.0215, 0], [0.0225, 0.0012], [0.0225, 0.006], [0.0205, 0.0078], [0.012, 0.0098], [0.0045, 0.0122], [0, 0.0122]], { sides: 28 }), gloss(0xe2372f)],
    [placed(lathe([[0, 0.0003], [0.0085, 0.0003], [0.009, 0], [0.0175, 0], [0.018, 0.0003], [0.0215, 0.0003]].reverse().map(([r, y]) => [r, y]), { sides: 28 }), {}), CHROME],
    [lathe([[0.02262, 0.0022], [0.02262, 0.005]], { sides: 28 }), gloss(0xffd23a)],
    ...[0, 1, 2].map((k) => { const a = (k / 3) * Math.PI * 2; return [tube([[Math.cos(a) * 0.015, 0.0088, Math.sin(a) * 0.015], [0, 0.026, 0]], 0.0007, { sides: 4 }), CHROME]; }),
    [placed(ball(0.0024, { sides: 10, rings: 6 }), { at: [0, 0.027, 0] }), CHROME],
  ];
  return { mast, arm, trolley, magnet };
}

// ------------------------------------------------------------------ the car park

/** Upright sides: open floors to the street with columns and lights within, plain walls to the ramps. */
function storeys(arena) {
  const parts = [];
  const plain = [], dark = [], shines = [], slab = [], edge = [];
  const random = seeded(3);
  for (const { a, b, low, high } of levels(arena).sides) {
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (long < 1e-4) continue;
    const t = [(b[0] - a[0]) / long, (b[1] - a[1]) / long], n = [-t[1], t[0]];
    const at = (s, y, out = 0) => [a[0] + t[0] * s + n[0] * out, y, a[1] + t[1] * s + n[1] * out];
    // (Its lower side is where `n` points: `a` lies on the left from there.)
    const face = (list, s0, s1, y0, y1, out, y2 = y0, y3 = y1) => list.push([at(s0, y0, out), at(s0, y1, out), at(s1, y3, out), at(s1, y2, out)]);
    face(plain, 0, long, low[0], high[0], 0, low[1], high[1]);
    const level = Math.abs(low[0] - low[1]) < 1e-4 && Math.abs(high[0] - high[1]) < 1e-4;
    if (!level || high[0] - low[0] < 0.03 || long < 0.03) { if (level) face(edge, 0, long, high[0] - 0.0036, high[0], 0.0004); continue; }
    const floors = Math.round((high[0] - low[0]) / 0.0355), each = (high[0] - low[0]) / floors;
    for (let f = 0; f < floors; f += 1) {
      const y = low[0] + f * each;
      face(dark, 0.004, long - 0.004, y + 0.0075, y + each - 0.0075, 0.0003);
      face(shines, 0.006, long - 0.006, y + each - 0.0098, y + each - 0.0084, 0.0005);
      face(slab, 0, long, y + each - 0.0072, y + each - 0.0002, 0.0009);
      face(slab, 0, long, y + 0.0002, y + 0.0072, 0.0009);
      const many = Math.max(1, Math.round(long / 0.042));
      for (let k = 0; k <= many; k += 1) { const s = Math.min(long - 0.0022, Math.max(0.0022, (k * long) / many)); face(slab, s - 0.0022, s + 0.0022, y + 0.007, y + each - 0.007, 0.001); }
      // Cars that are parked in there: their roofs and lamps.
      for (let k = 0; k < many; k += 1) if (random() < 0.6) {
        const s = ((k + 0.5) * long) / many, hex = OLD[Math.floor(random() * OLD.length)];
        const own = [[], []];
        face(own[0], s - 0.0105, s + 0.0105, y + 0.0076, y + 0.0128, 0.0006);
        face(own[0], s - 0.0068, s + 0.0068, y + 0.0128, y + 0.0164, 0.0006);
        face(own[1], s - 0.0095, s - 0.0068, y + 0.0098, y + 0.0116, 0.0008);
        face(own[1], s + 0.0068, s + 0.0095, y + 0.0098, y + 0.0116, 0.0008);
        parts.push([quads(own[0]), matt(hex, 0.6)], [quads(own[1]), lamp(random() < 0.5 ? 0xffe2b0 : 0xff4a3a, 0.9)]);
      }
    }
    face(edge, 0, long, high[0] - 0.0036, high[0], 0.0013);
  }
  parts.push([quads(plain), matt(0x9a9ba3, 0.85)], [quads(dark), matt(0x1b1c26, 0.95)], [quads(shines), lamp(0xdfeaff, 1.1)], [quads(slab), matt(0xb7b8c0, 0.8)], [quads(edge), gloss(0xffc32b)]);
  return parts;
}

const SHOPS = [0xb5533c, 0xd8c3a0, 0x5f7f8f, 0x8a5a48, 0xc9a24a, 0x6b8b6a, 0x77728a, 0xd07a4f];
const AWNINGS = [0xe2372f, 0x1fa3a0, 0xf0b53c, 0x8f4bff, 0x2f79c4];
function street(round) {
  const random = seeded(21), parts = [];
  const list = evenly(round, 0.056, -0.0005);
  list.forEach((p, k) => {
    const w = list.apart, hex = SHOPS[k % SHOPS.length], awning = AWNINGS[Math.floor(random() * AWNINGS.length)];
    parts.push([facing(sheet(w * 1.01, 0.034), p, 0.017, 0), matt(hex, 0.8)]);
    parts.push([facing(sheet(w * 1.01, 0.0028), p, 0.0325, 0.0007), matt(0xe7e0d2, 0.7)], [facing(sheet(w * 1.01, 0.0012), p, 0.0178, 0.0006), matt(0xe7e0d2, 0.7)]);
    // Below a shop's window and its door, above the windows of who lives there.
    const door = random() < 0.5 ? 1 : -1;
    parts.push([facing(sheet(w * 0.56, 0.0095), p, 0.0078, 0.0005, -door * w * 0.14), lamp(random() < 0.5 ? 0xffd694 : 0xcfe9ff, 0.55)]);
    parts.push([facing(sheet(0.0088, 0.0135), p, 0.0068, 0.0005, door * w * 0.32), matt(0x2c2430, 0.6)], [facing(sheet(0.0062, 0.0062), p, 0.0094, 0.0008, door * w * 0.32), lamp(0xffd694, 0.5)]);
    parts.push([facing(placed(block(w * 0.62, 0.0008, 0.0058, 0), { x: [1, 0, 0], y: [0, 0.88, 0.47], z: [0, -0.47, 0.88] }), p, 0.0148, 0.0028, -door * w * 0.14), gloss(awning)]);
    for (let i = 0; i < 4; i += 1) { const x = (i - 1.5) * w * 0.235, lit = random() < 0.55; parts.push([facing(sheet(0.0078, 0.0092), p, 0.0249, 0.0004, x), matt(0xe7e0d2, 0.7)], [facing(sheet(0.0062, 0.0076), p, 0.0249, 0.0008, x), lit ? lamp(0xffcb7c, 0.7) : metal(0x55687c, 0.1)]); }
  });
  return parts;
}

/** Towers of offices behind the viewers. */
function skyline(round) {
  const random = seeded(9), parts = [];
  for (const p of evenly(round, 0.052, round.wall.thick + 5 * round.row.deep + 0.024, ...BEHIND)) {
    if (p.nz > 0.3) continue;
    const back = Math.max(0, 0.3 - p.nz) / 1.3, high = lerp(0.1, 0.19, back) * (0.72 + 0.45 * random()), w = 0.036 + random() * 0.012, d = 0.03;
    const hex = [0x3b4a63, 0x58506e, 0x2f5566, 0x6a5a5c, 0x444a5a][Math.floor(random() * 5)];
    parts.push([facing(block(w, high, d, 0.0008), p, high / 2 - 0.012, 0), { ...matt(hex, 0.5), coat: [0.25, 0.35, 0, 0.6] }]);
    parts.push([facing(block(w * 0.55, 0.01, d * 0.5, 0.0006), p, high - 0.008, 0), matt(0x2a2c38)]);
    if (random() < 0.5) parts.push([facing(tube([[0, 0, 0], [0, 0.032, 0]], 0.0006, { sides: 4 }), p, high - 0.006, 0), CHROME], [facing(ball(0.0015, { sides: 6, rings: 4 }), p, high + 0.026, 0), lamp(0xff3020, 2.4)]);
    const [cols, rows] = [4 + Math.floor(random() * 2), Math.floor((high - 0.02) / 0.0125)];
    const warm = random() < 0.6 ? 0xffd08a : 0xbfe2ff, lit = [], not = [];
    for (let i = 0; i < cols; i += 1) for (let j = 0; j < rows; j += 1) (random() < 0.5 ? lit : not).push([i, j]);
    const windows = (some, how) => { for (const [i, j] of some) parts.push([facing(sheet((w * 0.86) / cols - 0.0018, 0.0075), p, 0.0 + j * 0.0125 + 0.008, d / 2 + 0.0003, (i - (cols - 1) / 2) * ((w * 0.9) / cols)), how]); };
    windows(lit, lamp(warm, 0.75));
    windows(not, metal(0x6d86a6, 0.08));
  }
  return parts;
}

// ------------------------------------------------------------------ the town

const HOUSES = [0xe9b9a0, 0xf0d9a4, 0xa9c8c2, 0xe08f77, 0xcfd6b0, 0xc7b6d8, 0xf3ead8, 0x8fb1cf];
const TILES = [0xb4492f, 0x9c3f34, 0x6b5148, 0xc05a35];
function houses(round) {
  const random = seeded(31), parts = [];
  const list = evenly(round, 0.044, -0.0005);
  list.forEach((p, k) => {
    const w = list.apart, hex = HOUSES[(k * 3 + Math.floor(random() * 2)) % HOUSES.length], WOOD = matt([0x5b3a22, 0x3d5f4a, 0x7d2f2a, 0x39506b][k % 4], 0.6), TRIM = matt(0xfbf6ea, 0.75);
    parts.push([facing(sheet(w * 1.01, 0.034), p, 0.017), matt(hex, 0.85)], [facing(sheet(w * 1.01, 0.0035), p, 0.0018, 0.0006), matt(0x9c9186, 0.9)], [facing(sheet(w * 1.01, 0.0024), p, 0.0327, 0.0008), TRIM]);
    parts.push([facing(sheet(0.0012, 0.034), p, 0.017, 0.0007, w / 2), TRIM]);
    const door = [-1, 0, 1][Math.floor(random() * 3)];
    for (let i = -1; i <= 1; i += 1) {
      const x = i * w * 0.31;
      if (i === door) { parts.push([facing(sheet(0.0098, 0.0148), p, 0.0074, 0.0006, x), TRIM], [facing(sheet(0.0076, 0.0136), p, 0.0068, 0.001, x), WOOD], [facing(sheet(0.0044, 0.0036), p, 0.0112, 0.0013, x), lamp(0xffd08a, 0.7)]); } else {
        parts.push([facing(sheet(0.0088, 0.0086), p, 0.009, 0.0006, x), TRIM], [facing(sheet(0.0068, 0.0068), p, 0.009, 0.001, x), lamp(0xffd08a, random() < 0.7 ? 0.65 : 0.15)]);
        for (const s of [1, -1]) parts.push([facing(sheet(0.003, 0.0084), p, 0.009, 0.0011, x + s * 0.0058), WOOD]);
      }
      const lit = random() < 0.6;
      parts.push([facing(sheet(0.0084, 0.0098), p, 0.0238, 0.0006, x), TRIM], [facing(sheet(0.0064, 0.0078), p, 0.0238, 0.001, x), lit ? lamp(0xffd08a, 0.65) : metal(0x6c8496, 0.1)]);
      for (const s of [1, -1]) parts.push([facing(sheet(0.0028, 0.0094), p, 0.0238, 0.0011, x + s * 0.0055), WOOD]);
      // Flowers on the sill.
      if (random() < 0.6) { parts.push([facing(block(0.0088, 0.0016, 0.0022, 0), p, 0.0186, 0.0018, x), matt(0x6e4a30)]); for (let q = 0; q < 4; q += 1) parts.push([facing(ball(0.0011, { sides: 5, rings: 3 }), p, 0.0199, 0.002, x + (q - 1.5) * 0.0021), gloss([0xe2335e, 0xffc42e, 0xff6fae][(q + k) % 3])]); }
    }
  });
  return parts;
}

/** Gabled houses that look over the viewers' heads. */
function gables(round) {
  const random = seeded(13), parts = [];
  const list = evenly(round, 0.062, round.wall.thick + 5 * round.row.deep + 0.026, ...BEHIND);
  list.forEach((p, k) => {
    if (p.nz > 0.3) return;
    const back = Math.max(0, 0.3 - p.nz) / 1.3, high = lerp(0.075, 0.142, back) * (0.9 + 0.24 * random()), w = list.apart * 0.96, d = 0.034, up = w * (0.52 + 0.16 * random());
    const wall = matt(HOUSES[(k * 5) % HOUSES.length], 0.85), tiles = matt(TILES[Math.floor(random() * 4)], 0.75), TRIM = matt(0xfbf6ea, 0.75);
    // The front with its gable, straight or in steps; the roof's two sides behind it.
    const h = w / 2, stepped = random() < 0.45;
    const gable = stepped ? [[-h, high], [-h * 0.72, high], [-h * 0.72, high + up * 0.32], [-h * 0.44, high + up * 0.32], [-h * 0.44, high + up * 0.64], [-h * 0.16, high + up * 0.64], [-h * 0.16, high + up * 1.04], [h * 0.16, high + up * 1.04], [h * 0.16, high + up * 0.64], [h * 0.44, high + up * 0.64], [h * 0.44, high + up * 0.32], [h * 0.72, high + up * 0.32], [h * 0.72, high], [h, high]].reverse() : [[h, high], [0, high + up], [-h, high]];
    parts.push([facing(plate([[-h, -0.012], [h, -0.012], ...gable], d), p, 0, -d / 2), wall]);
    const l = Math.hypot(h, up);
    if (!stepped) for (const s of [1, -1]) parts.push([facing(placed(block(l * 1.07, 0.0018, d + 0.005, 0), { at: [s * h * 0.53, high + up * 0.48, 0], x: [h / l, (-s * up) / l, 0], y: [(s * up) / l, h / l, 0] }), p, 0, 0), tiles]);
    // Windows: rows of them, one up in the gable.
    const rows = Math.max(1, Math.floor((high - 0.052) / 0.019) + 1);
    const pane = (x, y, a, b) => { parts.push([facing(sheet(a + 0.0022, b + 0.0022), p, y, d / 2 + 0.0004, x), TRIM], [facing(sheet(a, b), p, y, d / 2 + 0.0008, x), random() < 0.62 ? lamp(0xffd08a, 0.75) : metal(0x6c8496, 0.1)], [facing(sheet(0.0008, b), p, y, d / 2 + 0.001, x), TRIM]); };
    for (let j = 0; j < rows; j += 1) for (let i = -1; i <= 1; i += 1) pane(i * w * 0.29, high - 0.009 - j * 0.019, 0.0085, 0.0112);
    pane(0, high + up * 0.3, 0.0078, 0.0102);
    if (random() < 0.6) parts.push([facing(block(0.0062, 0.02, 0.0062, 0.0004), p, high + up * 0.62, -0.005, w * 0.27), matt(0x9a5442, 0.9)]);
  });
  return parts;
}

// ------------------------------------------------------------------ the island

const ROCK = [0x3a3236, 0x2c2629, 0x463b3d, 0x332a2e];
function columns(round) {
  const random = seeded(17), parts = [];
  // Fire behind, columns of basalt before it.
  parts.push([quads(Array.from({ length: round.sections * 2 }, (_, k) => { const [a, b] = [round.at(k / 2, 0.0015), round.at((k + 1) / 2, 0.0015)]; return [[a.x, -0.012, a.z], [a.x, 0.024, a.z], [b.x, 0.024, b.z], [b.x, -0.012, b.z]]; })), lamp(0xff5a14, 1.5)]);
  for (const p of evenly(round, 0.0102, 0.004)) {
    const high = 0.0265 + 0.0085 * random(), r = 0.0053 + random() * 0.0009, turn = random() * 6;
    const one = lathe([[r, -0.012], [r, high - 0.0008], [r * 0.82, high], [0, high]], { sides: 6, flat: true });
    parts.push([facing(placed(one, { x: [Math.cos(turn), 0, Math.sin(turn)], y: [0, 1, 0], z: [-Math.sin(turn), 0, Math.cos(turn)] }), p, 0, (random() - 0.5) * 0.002), matt(ROCK[Math.floor(random() * 4)], 0.7)]);
  }
  return parts;
}

/** A range of mountains behind the viewers, fire in the mouths of the highest. */
function peaks(round) {
  const random = seeded(29), parts = [];
  // Great ones far apart, lesser ones before and between them; broad along the stands, shallow behind them.
  for (const [apart, out, tall, broad] of [[0.16, 0.036, 1, 1], [0.071, 0.022, 0.72, 0.56]]) evenly(round, apart, round.wall.thick + 5 * round.row.deep + out, ...BEHIND).forEach((p, k) => {
    if (p.nz > 0.3) return;
    const back = Math.max(0, 0.35 - p.nz) / 1.35, burns = tall === 1 && k % 2 === 1;
    const high = lerp(0.115, 0.205, back) * tall * (burns ? 1.08 : 0.74 + 0.4 * random()), r = broad * (0.088 + 0.02 * random());
    const n = 11, turn = random() * 6;
    const profile = burns ? [[1, -0.012], [0.94, high * 0.2], [0.78, high * 0.45], [0.6, high * 0.66], [0.43, high * 0.84], [0.31, high], [0.22, high * 0.97], [0, high * 0.955]] : [[1, -0.012], [0.93, high * 0.2], [0.76, high * 0.45], [0.55, high * 0.66], [0.33, high * 0.84], [0.12, high * 0.97], [0, high]];
    const cone = lathe(profile.map(([a, y]) => [a * r, y]), { sides: n, flat: true });
    // Rough: each corner a little in or out, up or down.
    const rough = new Map();
    for (let q = 0; q < cone.position.length; q += 3) {
      const [x, y, z] = [0, 1, 2].map((i) => cone.position[q + i]), key = `${Math.round((((Math.atan2(z, x) / 6.2832 + 1.001) % 1) * n)) % n},${Math.round(y * 2e3)}`;
      if (!rough.has(key)) rough.set(key, [0.78 + 0.46 * random(), (random() - 0.5) * 0.09 * high]);
      const [a, b] = rough.get(key);
      cone.position[q] = x * a;
      cone.position[q + 1] = y + (y > 0 && y < high * 0.95 ? b : 0);
      cone.position[q + 2] = z * a;
    }
    const spun = placed(cone, { x: [Math.cos(turn), 0, Math.sin(turn)], y: [0, 1, 0], z: [-Math.sin(turn), 0, Math.cos(turn)] });
    parts.push([facing(faceted(placed(spun, { size: [1, 1, 0.4] })), p), { ...matt(ROCK[k % 4], 0.8), coat: [0, 0.8, burns ? 0.5 : 0.26, 0] }]);
    if (!burns) return;
    parts.push([facing(placed(ball(1, { sides: 12, rings: 5 }), { at: [0, high * 0.988, 0], size: [r * 0.33, 0.0052, r * 0.135] }), p), lamp(0xffa030, 2.4)]);
    for (const [s, drop] of [[-0.62, 0.4], [0.06, 0.62], [0.55, 0.3]]) {
      const line = [1.0, 0.9, 0.78, 0.66, 0.55, 0.44].filter((t) => t > 1 - drop).map((t, i) => { const wide = [0.31, 0.4, 0.52, 0.63, 0.74, 0.84][i], x = s * wide * 0.72 + (i % 2 ? 0.035 : -0.03); return [r * x, high * t, r * 0.4 * Math.sqrt(Math.max(0, (wide * 1.09) ** 2 - x * x)) + 0.0012]; });
      parts.push([facing(tube(line, line.map((_, i) => 0.0034 - i * 0.0003), { sides: 6 }), p), lamp(0xff6a18, 2.2)]);
    }
  });
  return parts;
}

/** The same shape with a hard edge between all its flat sides. */
function faceted({ position, index }) {
  const out = { position: [], normal: [], index: [] };
  for (let k = 0; k < index.length; k += 3) {
    const [a, b, c] = [0, 1, 2].map((i) => position.slice(index[k + i] * 3, index[k + i] * 3 + 3));
    const [u, w] = [b.map((v, i) => v - a[i]), c.map((v, i) => v - a[i])];
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n);
    if (l < 1e-12) continue;
    for (const p of [a, b, c]) { out.index.push(out.position.length / 3); out.position.push(...p); out.normal.push(...n.map((v) => v / l)); }
  }
  return out;
}

/** An arena's wall and what rises behind its viewers, `round` the dome's stands (`roundOf`). */
export function setting(id, round, arena) {
  if (id === 'heap') return [...heap(round), ...heaps(round)];
  if (id === 'deck') return [...street(round), ...storeys(arena), ...skyline(round)];
  if (id === 'town') return [...houses(round), ...gables(round)];
  return [...columns(round), ...peaks(round)];
}

// ------------------------------------------------------------------ the dome itself

const IRON = { ...matt(0x23232c, 0.45), coat: [0.55, 0.34, 0, 0.4] }, AMBER = gloss(0xffb21a);
/** Its ribs, from behind over the arena to a ring, open to the one who watches. `{ parts, bulbs }`, bulbs `[x, y, z, how far up, which rib]`. */
export const CROWN = { x: 0, y: 0.5, z: -0.13, r: 0.075 };
export function ribs(round) {
  const parts = [], bulbs = [], lines = [];
  // (Wider apart in the middle of the back, where the big screen hangs between two of them.)
  const sides = [0.072, 0.107, 0.143, 0.186, 0.2384], stand = [...sides.map((o) => -o).reverse(), ...sides], many = stand.length;
  for (let k = 0; k < many; k += 1) {
    const u = (0.58335 + stand[k]) * round.sections, s = Math.floor(u) % round.sections;
    const out = round.wall.thick + round.rowsAt(s) * round.row.deep + 0.008, base = round.at(u, out), y0 = round.row.first + round.rowsAt(s) * round.row.high;
    const away = Math.hypot(base.x - CROWN.x, base.z - CROWN.z), to = [CROWN.x + ((base.x - CROWN.x) / away) * CROWN.r, CROWN.y, CROWN.z + ((base.z - CROWN.z) / away) * CROWN.r];
    const line = Array.from({ length: 17 }, (_, i) => { const t = (i / 16) * (Math.PI / 2); return [lerp(base.x, to[0], 1 - Math.cos(t)), lerp(y0, to[1], Math.sin(t)), lerp(base.z, to[2], 1 - Math.cos(t))]; });
    lines.push(line);
    parts.push([tube([[base.x, -0.012, base.z], ...line], 0.0028, { sides: 7 }), IRON], [placed(block(0.013, 0.016, 0.013, 0.0012), { at: [base.x, -0.004, base.z] }), AMBER]);
    for (let i = 1; i < 16; i += 1) {
      const [p, q] = [line[i], line[i + 1]], d = q.map((v, a) => v - p[a]), l = Math.hypot(...d), inward = [CROWN.x - p[0], 0.1 - p[1], CROWN.z + 0.1 - p[2]], w = Math.hypot(...inward);
      void l;
      bulbs.push([...p.map((v, a) => v + (inward[a] / w) * 0.0036), i / 16, k]);
    }
  }
  // Rings that hold them together, the crown.
  for (const i of [5, 10]) for (let k = 0; k < many - 1; k += 1) if (i === 10 || k !== many / 2 - 1) parts.push([tube([lines[k][i], lines[k + 1][i]], 0.0013, { sides: 5, ends: false }), IRON]);
  const crown = (r, y, thick, how) => parts.push([tube(Array.from({ length: 36 }, (_, k) => { const a = (k / 36) * Math.PI * 2; return [CROWN.x + Math.cos(a) * r, CROWN.y + y, CROWN.z + Math.sin(a) * r]; }), thick, { sides: 6, closed: true }), how]);
  crown(CROWN.r, 0, 0.0036, IRON);
  crown(CROWN.r - 0.003, -0.0036, 0.0012, lamp(0xffb21a, 1.8));
  void along;
  return { parts, bulbs };
}
/** The stands in the dome's own colours. */
export const STANDS = { step: matt(0x3a3f4e, 0.88), front: matt(0x15161d, 0.9), stair: matt(0xa9aebb, 0.8), back: { ...matt(0x23262f, 0.5), coat: [0.4, 0.4, 0, 0.5] }, post: gloss(0xffb21a), shines: lamp(0xff8a2a, 1.8), top: matt(0x6c707d, 0.8) };

/** What carries a wreck out and a car in: four rotors, a lamp, a drum for its rope. */
export function lifter() {
  const parts = [[placed(block(0.021, 0.0075, 0.021, 0.0022), { at: [0, 0, 0] }), gloss(0xffb21a)], [placed(block(0.0212, 0.0018, 0.0212, 0), { at: [0, 0.0006, 0] }), DARK], [placed(lathe([[0.0036, -0.0066], [0.0036, -0.0036]], { sides: 12 }), {}), CHROME], [placed(ball(0.0024, { sides: 10, rings: 6 }), { at: [0, 0.0044, 0] }), lamp(0xff3a20, 2.6)]];
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const at = [x * 0.021, 0.0035, z * 0.021];
    parts.push([tube([[x * 0.008, 0.001, z * 0.008], at], 0.0013, { sides: 6 }), DARK], [placed(lathe([[0.0021, -0.0028], [0.0021, 0.0012], [0, 0.0018]], { sides: 10 }), { at }), CHROME]);
    parts.push([placed(lathe([[0.0126, -0.0006], [0.0136, -0.0006], [0.0136, 0.0016], [0.0126, 0.0016], [0.0126, -0.0006]], { sides: 20 }), { at }), DARK]);
    for (const turn of [0.4, 0.4 + Math.PI / 2]) parts.push([placed(block(0.0235, 0.0005, 0.0022, 0), { at: [at[0], at[1] + 0.0014, at[2]], x: [Math.cos(turn), 0, Math.sin(turn)], y: [0, 1, 0] }), matt(0xd6d9e2, 0.5)]);
  }
  return parts;
}
