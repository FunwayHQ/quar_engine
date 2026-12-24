/**
 * The bodies of Bangerdome's nine: TestoRace's four trucks, woven coarser;
 * the grand saloon of the car demo as the Duke of Dent; and four made here, a
 * tow truck, a fire engine, a tractor and a three-wheeled van. Lists of
 * numbers in metres as large as the real thing, no Three.js: Node runs it.
 *
 * As in `quar-testorace-bodies.js`: x to the left, y up from the ground, z
 * the way it faces; and each has what comes off it (`PARTS`).
 */
import {
  BLACK, Build, DARK, GLASS, RUBBER, STEEL, bonnet, cabin, candy, covered, finely, gloss, grown, lamp, makeBody, matt, metal, onSide, packedAs, roundLamp, soft, strip,
} from './quar-testorace-bodies.js?v=3f004a88f0';
import {
  Cover, Hull, Sheet, along, ball, bent, block, box, cut, gridOf, lathe, lerp, lipped, placed, plate, reversed, ribbon, ring, shape, smooth, spline, steps, tube, unit,
} from './quar-testorace-shapes.js?v=3ee6a8cb18';
import { makePanels } from './quar-car-panels.js?v=3e54e14d26';
import { AXLES as CAR_AXLES, WHEEL as CAR_WHEEL } from './quar-car-body.js?v=b07d4f872a';

export { packedAs };

// ------------------------------------------------------------------ what the four share

/** Paint for the table: half metal, so that a colour stays bright where candy goes dark. */
const enamel = (hex, metalness = 0.32) => { const own = candy(hex); return { colour: own.colour, coat: [metalness, 0.24, 0, 1] }; };
/** A line of trim along the side through `zs`, in as many lengths as `free` leaves of it. */
function lines(hull, zs, y, free, how) {
  const runs = [[]];
  for (const z of zs) { if (free(z)) runs[runs.length - 1].push([z, typeof y === 'function' ? y(z) : y]); else if (runs[runs.length - 1].length) runs.push([]); }
  return runs.filter((run) => run.length > 1).map((run) => strip(hull, run, how));
}

/** How far inside the nearest of its arches (`[z, y, r]` each) a point is. */
const archesOf = (list) => (p, more = 0) => Math.max(...list.map(([z, y, r]) => r + more - Math.hypot(p[2] - z, p[1] - y)));

/** Its skin with the arches and a door cut into it, dark behind the door. */
function shell(build, hull, { paint, arch, door = null, cuts = [], fine = 0.09, coarse = 0.12, high = 0.09, sheet = 'side' }) {
  const grid = gridOf(hull, hull.columns(fine, coarse), hull.rows(high));
  const doorway = door ? shape(door) : () => 1;
  const inDoor = (p) => Math.max(doorway(p[2], p[1]), arch(p, 0.06));
  const skin = (p, s, v) => { let far = Math.max(arch(p), -inDoor(p)); for (const c of cuts) far = Math.max(far, -c(p, s, v)); return far; };
  const body = lipped(cut(grid, skin), { roll: 0.014, deep: 0.05 });
  build.both(body[0], paint, { sheet });
  build.both(body[1], soft(paint));
  if (door) {
    const leaf = lipped(cut(grid, grown(inDoor, -0.045)), { roll: 0.014, deep: 0.04 });
    build.both(leaf[0], paint, { to: 'left', sheet });
    build.both(leaf[1], soft(paint), { to: 'left' });
    build.both(cut(grid, grown(inDoor, 0.05), { lift: -0.07 }), DARK);
  }
  return grid;
}

/** The lip round an arch, and the dark of its inside. */
function round(build, hull, [z, y, r], { how = STEEL, half = 0.045, high = 0.035, from = 20, to = 160, x, deep = 0.45 } = {}) {
  build.both(strip(hull, steps(from, to, 14).map((d) => { const a = (d * Math.PI) / 180; return [z - Math.cos(a) * (r + half * 0.6), y + Math.sin(a) * (r + half * 0.6)]; }), { half, high }), how);
  const position = [], normal = [], index = [];
  const angles = steps(-8, 188, 16);
  for (const d of angles) {
    const a = (d * Math.PI) / 180, [c, s] = [Math.cos(a), Math.sin(a)];
    for (const wide of [x, x - deep]) { position.push(wide, y + s * r, z + c * r); normal.push(0, -s, -c); }
  }
  for (let k = 0; k < angles.length - 1; k += 1) { const i = k * 2; index.push(i, i + 1, i + 2, i + 2, i + 1, i + 3, i, i + 2, i + 1, i + 2, i + 3, i + 1); }
  build.both({ position, normal, index }, DARK);
}

/** What is under it: a dark floor, two beams, and an axle to each pair of wheels. */
function underneath(build, { from, to, y, half, axles }) {
  build.add(placed(block(half * 2, 0.14, to - from, 0.03), { at: [0, y, (from + to) / 2] }), DARK);
  build.both(tube([[half * 0.6, y - 0.1, from + 0.1], [half * 0.6, y - 0.1, to - 0.1]], 0.06, { sides: 6 }), metal(0x5a5f68, 0.4));
  build.add(axles.map(([z, x, r]) => tube([[-x + 0.1, r, z], [x - 0.1, r, z]], 0.07, { sides: 7 })), metal(0x6b7079, 0.36));
}

/** A pane or a cloth: `at(a, b)` over `cols` and `rows`, seen from both sides. */
function cloth(build, at, cols, rows, how, { to = 'body', back = how, turned = false } = {}) {
  const part = cut(gridOf(new Sheet(at, turned), cols, rows), () => -1);
  build.add(part, how, { to });
  build.add(reversed(part), back, { to });
}

const round2 = (n, at) => Array.from({ length: n }, (_, k) => at((k / n) * Math.PI * 2));

// ------------------------------------------------------------------ Tippy Tow

/** A tow truck with round wings and a smile, its crane leaning over its tail. */
function tow() {
  const build = new Build();
  build.fit = 0.8;
  const paint = enamel(0x0fc3c8), cream = gloss(0xfff4dc), amber = lamp(0xffa21a, 1.9), warn = gloss(0xffb21f);
  const wheels = [[1.95, 0.64, 0.75], [-1.55, 0.64, 0.75]];
  const arch = archesOf(wheels);
  const lid = new Cover((x, z) => {
    const across = Math.abs(x);
    const hood = spline([[0.2, 1.98], [1.0, 1.98], [1.7, 1.94], [2.3, 1.84], [2.7, 1.72], [2.95, 1.62]])(z) - 0.3 * across ** 2.4 + 0.035 * smooth(0.12, 0.02, across);
    return lerp(1.34, hood, smooth(-0.42, -0.2, z));
  });
  const wing = (deep) => (z) => deep * (Math.exp(-(((z - 1.95) / 0.62) ** 2)) + 0.8 * Math.exp(-(((z + 1.55) / 0.6) ** 2)));
  const slim = (k) => [[-3, 1.12 * k], [-0.4, 1.12 * k], [0.4, 1.06 * k], [1.2, 0.92 * k], [2.8, 0.74 * k]];
  const hull = new Hull({
    plan: { half: 1.12, front: [2.1, 2.9, 2.7], rear: [2.55, 3.02, 4] },
    rails: [
      { half: slim(0.92), front: [2.0, 2.74], rear: [2.5, 2.88], high: 0.66, bulge: wing(0.1) },
      { half: slim(1), front: [2.1, 2.88], rear: [2.55, 3.0], high: 0.62, sharp: 0.6, bulge: wing(0.2) },
      { half: slim(1.02), front: [2.12, 2.96], rear: [2.56, 3.04], high: 0.86, bulge: wing(0.24) },
      { half: slim(1.02), front: [2.12, 2.98], rear: [2.56, 3.04], high: 1.14, bulge: wing(0.2) },
      { half: slim(1), front: [2.08, 2.94], rear: [2.56, 3.02], high: [[-3, 1.32], [-0.5, 1.32], [0, 1.5], [2.9, 1.4]], bulge: wing(0.06), sharp: 0.35 },
      { half: slim(0.93), front: [1.96, 2.78], rear: [2.5, 2.94], on: lid.high },
    ],
  });
  lid.round(hull);
  // A wide smile of a grille.
  const smile = (p) => { if (p[2] < 1.9) return 1; const y = p[1] - 1.05 - 0.42 * p[0] * p[0]; return box(p[0], y, 0, 0, 0.56, 0.15 - 0.1 * (p[0] / 0.56) ** 2, 0.03); };
  const grid = shell(build, hull, { paint, arch, cuts: [smile], door: [[-0.32, 0.8], [0.88, 0.8], [0.98, 1.1], [0.92, 1.62], [-0.32, 1.62]] });
  build.both(cut(grid, grown(smile, 0.008), { lift: -0.07 }), DARK);
  build.both(cut(gridOf(hull, hull.columns(0.03, 0.4, hull.round - 0.8), hull.rows(0.04, 1, 4)), (p) => Math.max(smile(p) + 0.012, 0.03 - Math.abs(((p[0] / 0.13) % 1) - 0.5) * 0.13), { lift: -0.03 }), STEEL);
  for (const one of wheels) round(build, hull, one, { x: 1.12, how: cream, half: 0.05, from: 34, to: 146 });
  // Its lamps, wide awake.
  roundLamp(build, [0.62, 1.52, 2.72], [0.1, 0.06, 1], 0.23, { deep: 0.22 });
  build.both(placed(lathe([[0.26, -0.3], [0.265, -0.1], [0.25, 0]], { sides: 16 }), { at: [0.62, 1.52, 2.7], ...along([0.1, 0.06, 1]) }), paint);
  // A cream line along its side.
  build.both(lines(hull, steps(-2.8, 1.15, 0.13), 1.2, (z) => arch([0, 1.2, z], 0.1) < 0, { half: 0.045, high: 0.012 }), cream);
  bonnet(build, lid, paint, { from: 0.95 });
  // Under it: a dark bay, an engine with its fan.
  build.add(placed(block(1.24, 0.5, 1.9, 0.05), { at: [0, 1.1, 1.75] }), DARK);
  build.add([placed(block(0.5, 0.3, 0.9, 0.05), { at: [0, 1.46, 1.6] }), placed(lathe([[0.3, 0], [0.3, 0.05], [0, 0.06]], { sides: 14 }), { at: [0, 1.4, 2.16], ...along([0, 0, 1]) })], metal(0x6b7079, 0.36));
  build.add(steps(-0.3, 0.3, 0.2).map((z) => placed(lathe([[0.05, 0], [0.05, 0.1], [0, 0.11]], { sides: 7 }), { at: [0, 1.6, 1.6 + z] })), warn);
  // The bed: chequered plate, a rail round it, lockers with latches.
  build.add(covered(lid, -3, 0.3, { step: 0.16, wide: 1.2 }), metal(0x565c66, 0.42));
  build.both(tube(bent([[1.06, 1.42, -0.55], [1.06, 1.42, -2.8], [0.5, 1.42, -2.96]], 0.14), 0.04, { sides: 7 }), STEEL);
  build.both([-0.62, -2.5].map((z) => placed(block(0.26, 0.34, 0.36, 0.04), { at: [0.9, 1.52, z] })), warn);
  build.both([-0.62, -2.5].map((z) => placed(block(0.02, 0.08, 0.1, 0.01), { at: [1.04, 1.54, z] })), STEEL);
  // The crane: two arms to a point over the tail, stays, a drum with its rope, a hook.
  const tip = [0, 2.86, -2.86];
  build.both([tube([[0.62, 1.36, -0.95], [0.1, tip[1], tip[2]]], [0.095, 0.075], { sides: 8 }), tube([[0.62, 1.36, -2.35], [0.34, 2.08, -1.9]], 0.05, { sides: 7 })], warn);
  build.both(steps(0.2, 0.8, 0.2).map((t) => placed(block(0.2, 0.05, 0.2, 0.01), { at: [lerp(0.62, 0.1, t), lerp(1.36, tip[1], t), lerp(-0.95, tip[2], t)], ...along([-0.52, 1.5, -1.91]) })), BLACK);
  build.add([tube([[-0.36, 2.08, -1.9], [0.36, 2.08, -1.9]], 0.05, { sides: 7 }), tube([[-0.14, tip[1], tip[2]], [0.14, tip[1], tip[2]]], 0.13, { sides: 14 })], STEEL);
  build.add(placed(lathe([[0.2, -0.32], [0.2, -0.28], [0.13, -0.27], [0.13, 0.27], [0.2, 0.28], [0.2, 0.32]], { sides: 14 }), { at: [0, 1.6, -1.05], ...along([1, 0, 0]) }), STEEL);
  build.add(tube([[0, 1.72, -1.1], [0, tip[1] + 0.12, tip[2] + 0.05]], 0.016, { sides: 4 }), BLACK);
  build.add([
    tube([[0, tip[1], tip[2] - 0.1], [0, 2.3, tip[2] - 0.1]], 0.018, { sides: 4 }),
    tube([[0, 2.32, -2.96], [0, 2.18, -2.96], [0, 2.02, -3.04], [0, 1.92, -2.96], [0, 1.94, -2.82], [0, 2.04, -2.78]], [0.06, 0.055, 0.055, 0.05, 0.04, 0.02], { sides: 8 }),
  ], STEEL);
  // The cab.
  const top = new Cover((x, z) => 2.86 - 0.1 * (x / 0.8) ** 2 - 0.12 * ((z - 0.26) / 0.7) ** 2);
  const house = new Hull({
    plan: { half: 0.98, front: [0.5, 1.12, 2.7], rear: [0.02, 0.42, 3] },
    rails: [
      { half: 1.0, front: [0.52, 1.18], rear: [0.04, 0.42], on: (x, z) => lid.high(x, z) - 0.04 },
      { half: 0.97, front: [0.46, 1.06], rear: [0.02, 0.4], high: 2.2 },
      { half: 0.89, front: [0.36, 0.86], rear: [0, 0.34], high: 2.6 },
      { half: 0.82, front: [0.3, 0.78], rear: [-0.04, 0.28], on: top.high },
      { half: 0.6, front: [0.2, 0.6], rear: [-0.08, 0.16], on: top.high },
    ],
  });
  top.round(house);
  const [a, b] = [house.at(-0.16, 1), house.at(0.66, 1)];
  cabin(build, house, top, { panes: [[a, b, 0.5, 1.92], [b + 0.17, 2 * house.round - b - 0.17, 0.46, 1.94], [-a + 0.3, a - 0.3, 0.9, 1.8]], frameLook: paint, roofLook: cream, rise: 0.36, r: 0.09, step: 0.09 });
  // Its light: a bar with two amber lamps, on the roof.
  build.add(placed(block(1.2, 0.08, 0.24, 0.03), { at: [0, 2.9, 0.3] }), BLACK, { to: 'topper' });
  build.both(placed(lathe([[0.15, 0], [0.16, 0.04], [0.14, 0.2], [0.07, 0.27], [0, 0.28]], { sides: 14 }), { at: [0.4, 2.93, 0.3] }), amber, { to: 'topper' });
  build.add(placed(ball(0.1, { sides: 12, rings: 8 }), { at: [0, 3.0, 0.3] }), STEEL, { to: 'topper' });
  // A bumper with two buffers, one behind.
  build.add(tube(bent([[-1.06, 0.72, 2.3], [-0.9, 0.7, 2.94], [0.9, 0.7, 2.94], [1.06, 0.72, 2.3]], 0.3), 0.1, { sides: 10 }), STEEL, { to: 'bumper' });
  build.both(placed(lathe([[0.08, 0], [0.09, 0.12], [0.15, 0.13], [0.15, 0.19], [0, 0.2]], { sides: 14 }), { at: [0.46, 0.74, 3.0], ...along([0, 0, 1]) }), BLACK, { to: 'bumper' });
  build.add(tube([[-1.0, 0.72, -3.06], [1.0, 0.72, -3.06]], 0.08, { sides: 8 }), STEEL);
  build.both(placed(block(0.2, 0.12, 0.05, 0.02), { at: [0.78, 1.06, -3.05] }), lamp(0xff2a1c, 1.7));
  underneath(build, { from: -2.9, to: 2.6, y: 0.72, half: 0.72, axles: [[1.95, 1.05, 0.58], [-1.55, 1.05, 0.58]] });
  return build.done();
}

// ------------------------------------------------------------------ Wet Blanket

/** A fire engine that would rather not: heavy lids over its lamps, a mouth turned down, and a wet blanket over its back. */
function fire() {
  const build = new Build();
  build.fit = 0.7;
  const red = enamel(0xe8251c, 0.4), cream = gloss(0xfff4e2), brass = metal(0xffc65a, 0.12), blue = matt(0x4f8fd8, 0.9);
  const wheels = [[2.45, 0.68, 0.78], [-1.35, 0.68, 0.72], [-2.6, 0.68, 0.72]];
  const arch = archesOf(wheels);
  const lid = new Cover((x) => 1.98 - 0.02 * x * x);
  const hull = new Hull({
    plan: { half: 1.26, front: [3.1, 3.62, 3.2], rear: [3.35, 3.62, 5] },
    rails: [
      { half: 1.16, front: [3.0, 3.44], rear: [3.3, 3.52], high: 0.62 },
      { half: 1.25, front: [3.08, 3.58], rear: [3.34, 3.6], high: 0.58, sharp: 0.7 },
      { half: 1.29, front: [3.1, 3.66], rear: [3.35, 3.63], high: 0.84 },
      { half: 1.29, front: [3.1, 3.68], rear: [3.35, 3.63], high: 1.5 },
      { half: 1.27, front: [3.08, 3.62], rear: [3.35, 3.62], high: 1.9 },
      { half: 1.24, front: [3.04, 3.56], rear: [3.34, 3.6], on: lid.high },
    ],
  });
  lid.round(hull);
  // Its mouth: turned down at the corners.
  const mouth = (p) => { if (p[2] < 2.8) return 1; const y = p[1] - 0.98 + 0.5 * p[0] * p[0]; return box(p[0], y, 0, 0, 0.52, 0.12 - 0.07 * (p[0] / 0.52) ** 2, 0.03); };
  // Three lockers along its side, their shutters down.
  const lockers = [[-0.52, 0.62, 0.82, 1.8], [0.72, 1.44, 0.82, 1.8], [-3.3, -3.24, 0, 0]].slice(0, 2);
  const locker = (p) => Math.min(...lockers.map(([a, b, low, high]) => box(p[2], p[1], (a + b) / 2, (low + high) / 2, (b - a) / 2, (high - low) / 2, 0.05)));
  const grid = shell(build, hull, { paint: red, arch, cuts: [mouth, locker], fine: 0.1, coarse: 0.14, door: [[1.62, 1.52], [1.62, 0.84], [1.7, 0.8], [2.9, 0.8], [2.9, 1.84], [1.62, 1.84]] });
  build.both(cut(grid, grown(mouth, 0.008), { lift: -0.07 }), DARK);
  build.both(cut(gridOf(hull, hull.columns(0.035, 0.4, hull.round - 0.8), hull.rows(0.03, 1, 4)), (p) => Math.max(mouth(p) + 0.012, 0.022 - Math.abs(((p[1] / 0.08) % 1) - 0.5) * 0.08), { lift: -0.03 }), STEEL);
  const slats = gridOf(hull, steps(hull.at(-0.6), hull.at(1.5), 0.2), hull.rows(0.026, 2, 4.4));
  build.both(cut(slats, (p) => locker(p) + 0.01, { lift: -0.03 }), metal(0xaab0b8, 0.3));
  build.both(cut(slats, (p) => Math.max(locker(p) + 0.012, 0.018 - Math.abs(((p[1] / 0.13) % 1) - 0.5) * 0.13), { lift: -0.018 }), STEEL);
  for (const one of wheels) round(build, hull, one, { x: 1.24, how: cream, half: 0.04, from: 10, to: 170 });
  // A band of cream along it.
  build.both(cut(grid, (p) => Math.abs(p[1] - 1.88) - 0.05, { lift: 0.008 }), cream);
  // Tired lamps: lids down over them, sloping outwards.
  roundLamp(build, [0.84, 1.42, 3.7], [0.1, 0, 1], 0.26, { deep: 0.2, glow: lamp(0xfff3da, 1.6) });
  const way = unit([0.1, 0, 1]), tilt = 0.42;
  const lidUp = unit([Math.sin(tilt), Math.cos(tilt), 0.1]);
  build.both(placed(cut(gridOf(new Sheet((a, b) => [0.31 * Math.cos(a) * Math.cos(b), 0.31 * Math.sin(b), 0.31 * Math.sin(a) * Math.cos(b)], true), steps(0, Math.PI, 0.26), steps(0, 1.56, 0.26)), () => -1), { at: [0.84, 1.45, 3.66], x: unit([lidUp[1], -lidUp[0], 0]), y: lidUp, z: way }), red);
  build.add(covered(lid, -3.7, 3.7, { step: 0.3, wide: 1.4 }), DARK);

  // Behind: the box with its tank, lower than the cab, a rail along its top.
  const up = new Cover((x, z) => 2.56 - 0.03 * x * x + 0 * z);
  const back = new Hull({
    plan: { half: 1.2, front: [1.1, 1.36, 5], rear: [3.35, 3.56, 5] },
    rails: [
      { half: 1.24, front: [1.12, 1.4], rear: [3.35, 3.6], high: 1.95 },
      { half: 1.24, front: [1.12, 1.4], rear: [3.35, 3.58], high: 2.44 },
      { half: 1.18, front: [1.08, 1.34], rear: [3.3, 3.5], on: up.high },
    ],
  });
  up.round(back);
  build.both(cut(gridOf(back, back.columns(0.2, 0.3), back.rows(0.16)), () => -1), red, { sheet: 'side' });
  build.add(covered(up, -3.6, 1.45, { step: 0.4, wide: 1.4 }), metal(0x8b919a, 0.4));
  build.both(tube(bent([[1.1, 2.66, 0.95], [1.1, 2.66, -3.36], [0.5, 2.66, -3.42]], 0.12), 0.035, { sides: 6 }), brass);
  // The cannon on its turntable.
  build.add([placed(lathe([[0.3, 0], [0.3, 0.07], [0.16, 0.1], [0.14, 0.3], [0, 0.32]], { sides: 16 }), { at: [0, 2.56, 0.86] })], brass);
  build.add([tube([[0, 2.92, 0.62], [0, 3.0, 1.0], [0, 3.16, 1.72]], [0.13, 0.1, 0.075], { sides: 12 }), placed(ring(0.09, 0.03, { sides: 14 }), { at: [0, 3.17, 1.74], ...along([0, 0.22, 1]) })], brass);
  // The ladder.
  const rung = (t) => [lerp(0.4, -3.95, t), lerp(2.84, 3.0, t)];
  build.both(tube([[0.34, rung(0)[1], rung(0)[0]], [0.34, rung(1)[1], rung(1)[0]]], 0.045, { sides: 6 }), STEEL, { to: 'topper' });
  build.add(steps(0.04, 0.96, 0.077).map((t) => tube([[-0.34, rung(t)[1], rung(t)[0]], [0.34, rung(t)[1], rung(t)[0]]], 0.028, { sides: 5, ends: false })), STEEL, { to: 'topper' });
  build.both([0.12, 0.8].map((t) => tube([[0.34, 2.56, rung(t)[0]], [0.34, rung(t)[1], rung(t)[0]]], 0.03, { sides: 5 })), STEEL, { to: 'topper' });
  // The blanket: wet wool over its back, checked, dripping at its hem.
  const hem = (z) => 1.36 + 0.09 * Math.sin(z * 5.1) + 0.05 * Math.sin(z * 11 + 1);
  const drape = (a, b, lift = 0) => {
    // a across it, -1 to 1; b along the engine.
    const side = Math.sign(a), t = Math.abs(a), low = hem(b * 1.02 + side);
    const fold = 0.035 * Math.sin(b * 9 + side * 2) * smooth(0.5, 1, t);
    if (t < 0.56) return [side * lerp(0, 1.24, t / 0.56), 2.62 + lift + 0.03 * Math.sin(b * 6) + 0.05 * (1 - smooth(0.2, 0.5, t)), b];
    const q = (t - 0.56) / 0.44;
    return [side * (1.29 + lift + 0.05 * q + fold), lerp(2.6, low, q) , b + 0.05 * q * Math.sin(b * 4)];
  };
  const [from, to] = [-2.75, -1.35];
  cloth(build, (a, b) => drape(a, b), steps(-1, 1, 0.075), steps(from, to, 0.14), blue, { back: matt(0x2f5f9c, 0.95), turned: true });
  for (const z of [from + 0.22, (from + to) / 2, to - 0.22]) cloth(build, (a, b) => drape(a, b, 0.014), steps(-1, 1, 0.09), [z - 0.07, z + 0.07], gloss(0xe8f1ff), { turned: true });
  build.both([0.25, 0.7, 1.12].map((t) => { const z = lerp(from, to, t * 0.9), [x, y] = drape(1, z); return placed(lathe([[0, -0.07], [0.04, -0.045], [0.045, -0.015], [0, 0.07]], { sides: 8 }), { at: [x, y - 0.1, z] }); }), look2(0x9fd4ff));

  // The cab: glass nearly all round.
  const top = new Cover((x, z) => 3.04 - 0.07 * (x / 1.1) ** 2 - 0.05 * ((z - 2.4) / 1) ** 2);
  const house = new Hull({
    plan: { half: 1.2, front: [3.0, 3.5, 3], rear: [-1.6, -1.5, 5] },
    rails: [
      { half: 1.25, front: [3.04, 3.56], rear: [-1.62, -1.5], high: 1.95 },
      { half: 1.24, front: [3.0, 3.52], rear: [-1.62, -1.5], high: 2.08 },
      { half: 1.17, front: [2.86, 3.32], rear: [-1.64, -1.54], high: 2.86 },
      { half: 1.1, front: [2.78, 3.2], rear: [-1.68, -1.6], on: top.high },
      { half: 0.9, front: [2.6, 3.0], rear: [-1.76, -1.7], on: top.high },
    ],
  });
  top.round(house);
  const [a, b] = [house.at(1.78, 1.5), house.at(2.86, 1.5)];
  cabin(build, house, top, { panes: [[a, b, 1.1, 1.84], [b + 0.16, 2 * house.round - b - 0.16, 1.06, 1.86]], frameLook: red, roofLook: cream, rise: 0.72, r: 0.09, step: 0.11 });
  // Two blue lights that turn, and a bell.
  build.both([placed(lathe([[0.17, 0], [0.17, 0.05]], { sides: 14 }), { at: [0.72, 2.98, 2.5] })], STEEL);
  build.both([placed(lathe([[0.14, 0.05], [0.14, 0.18], [0.08, 0.25], [0, 0.26]], { sides: 14 }), { at: [0.72, 2.98, 2.5] })], lamp(0x2f7bff, 2.1));
  build.add(placed(lathe([[0.17, 0], [0.13, 0.05], [0.1, 0.16], [0.06, 0.22], [0, 0.23]], { sides: 16 }), { at: [0.0, 1.5, 3.84] }), brass, { to: 'bonnet' });
  build.add([tube([[0, 1.76, 3.6], [0, 1.8, 3.84], [0, 1.72, 3.84]], 0.025, { sides: 5 }), placed(ball(0.04, { sides: 8, rings: 5 }), { at: [0, 1.48, 3.84] })], STEEL, { to: 'bonnet' });
  build.add([placed(block(2.5, 0.24, 0.2, 0.06), { at: [0, 0.62, 3.72] })], cream, { to: 'bumper' });
  build.both(steps(0.25, 1.05, 0.4).map((x) => placed(block(0.16, 0.25, 0.21, 0.05), { at: [x, 0.62, 3.722] })), red, { to: 'bumper' });
  build.add(placed(block(2.4, 0.14, 0.2, 0.04), { at: [0, 0.6, -3.66] }), STEEL);
  build.both(placed(block(0.14, 0.34, 0.05, 0.02), { at: [1.02, 1.3, -3.62] }), lamp(0xff2a1c, 1.7));
  underneath(build, { from: -3.4, to: 3.3, y: 0.78, half: 0.8, axles: [[2.45, 1.1, 0.62], [-1.35, 1.1, 0.62], [-2.6, 1.1, 0.62]] });
  return build.done();
}
const look2 = (hex) => ({ ...gloss(hex), coat: [0, 0.08, 0.15, 1] });

// ------------------------------------------------------------------ Ploughman's Punch

/** A tractor under a straw hat, a plough before it and a bale behind. */
function plough() {
  const build = new Build();
  const yellow = enamel(0xffbe0a, 0.15), green = gloss(0x2f8f3a), iron = metal(0x4a4f57, 0.36), straw = matt(0xeac768, 0.95), red = gloss(0xd8342a);
  const lid = new Cover((x, z) => 2.02 + 0.03 * z - 0.55 * Math.abs(x) ** 2.4 - 0.3 * smooth(1.5, 2.02, z) ** 2);
  const hull = new Hull({
    plan: { half: 0.48, front: [1.45, 1.98, 3], rear: [0.35, 0.5, 6] },
    rails: [
      { half: 0.36, front: [1.4, 1.84], rear: [0.35, 0.48], high: 1.04 },
      { half: 0.45, front: [1.44, 1.94], rear: [0.35, 0.5], high: 1.06, sharp: 0.6 },
      { half: 0.5, front: [1.46, 2.0], rear: [0.35, 0.5], high: 1.36 },
      { half: 0.5, front: [1.44, 1.98], rear: [0.35, 0.5], high: [[-0.5, 1.78], [1.4, 1.8], [2, 1.7]] },
      { half: 0.43, front: [1.38, 1.88], rear: [0.35, 0.48], on: lid.high },
    ],
  });
  lid.round(hull);
  const nose = (p) => (p[2] < 1.55 ? 1 : box(p[0], p[1], 0, 1.42, 0.32, 0.26, 0.1));
  const grid = shell(build, hull, { paint: yellow, arch: () => -1, cuts: [nose], fine: 0.07, coarse: 0.08, high: 0.08 });
  build.both(cut(grid, grown(nose, 0.008), { lift: -0.06 }), DARK);
  build.both(steps(0.1, 1.3, 0.15).map((z) => placed(block(0.02, 0.3, 0.07, 0), { at: [hull.point(...onSide(hull, z, 1.48))[0], 1.48, z] })), DARK);
  build.both(cut(gridOf(hull, hull.columns(0.02, 0.3, hull.round - 0.45), hull.rows(0.06, 1, 4)), (p) => Math.max(nose(p) + 0.012, 0.02 - Math.abs(((p[0] / 0.09) % 1) - 0.5) * 0.09), { lift: -0.02 }), STEEL);
  build.both(strip(hull, steps(-0.4, 1.4, 0.2).map((z) => [z, 1.76]), { half: 0.035, high: 0.014 }), green);
  bonnet(build, lid, yellow, { from: -0.42 });
  // Lamps like eyes on short stalks.
  build.both(tube([[0.42, 1.62, 1.62], [0.66, 1.72, 1.66]], 0.035, { sides: 6 }), iron);
  roundLamp(build, [0.68, 1.74, 1.76], [0.05, 0.02, 1], 0.19, {});
  build.both(placed(lathe([[0, -0.24], [0.1, -0.21], [0.18, -0.1], [0.2, -0.02]], { sides: 16 }), { at: [0.68, 1.74, 1.76], ...along([0.05, 0.02, 1]) }), yellow);
  // Its iron: engine, gearbox, the axle before and the one behind.
  build.add([placed(block(0.62, 0.5, 1.7, 0.06), { at: [0, 0.98, 0.8] }), placed(block(0.7, 0.66, 1.5, 0.1), { at: [0, 1.0, -0.8] }), tube([[-0.86, 0.6, 1.35], [0.86, 0.6, 1.35]], 0.09, { sides: 8 }), tube([[-1.1, 1.02, -1.05], [1.1, 1.02, -1.05]], [0.16, 0.16], { sides: 10 })], iron);
  build.both([tube([[0.3, 1.24, 1.0], [0.5, 1.26, 0.9], [0.56, 1.1, 0.5], [0.56, 0.9, -0.2]], 0.05, { sides: 7 }), placed(lathe([[0.1, 0], [0.1, 0.26], [0, 0.28]], { sides: 12 }), { at: [0.42, 0.92, 0.35] })], STEEL);
  // The wings over the wheels behind: they come off, as doors do.
  const wing = (lift) => (a, b) => [lerp(0.8, 1.56, a), 1.02 + (1.16 + lift - 0.05 * a * a) * Math.sin(b), -1.05 + (1.16 + lift - 0.05 * a * a) * Math.cos(b)];
  const over = gridOf(new Sheet(wing(0)), steps(0, 1, 0.25), steps(0.42, 2.9, 0.16));
  const skin = cut(over, () => -1);
  build.both(skin, yellow, { to: 'left' });
  build.both(reversed(cut(gridOf(new Sheet(wing(-0.02)), steps(0, 1, 0.5), steps(0.42, 2.9, 0.3)), () => -1)), DARK, { to: 'left' });
  build.both(tube(steps(0.42, 2.9, 0.18).map((b) => wing(-0.01)(1, b)), 0.035, { sides: 6 }), green, { to: 'left' });
  // The wing's inner cheek.
  build.both(cut(gridOf(new Sheet((r, b) => [0.8, 1.02 + r * Math.sin(b), -1.05 + r * Math.cos(b)]), steps(0.45, 1.16, 0.24), steps(0.42, 2.9, 0.22)), () => -1), yellow, { to: 'left' });
  build.both(reversed(cut(gridOf(new Sheet((r, b) => [0.795, 1.02 + r * Math.sin(b), -1.05 + r * Math.cos(b)]), steps(0.45, 1.16, 0.24), steps(0.42, 2.9, 0.22)), () => -1)), soft(yellow), { to: 'left' });
  // A seat on a spring, a wheel to steer by.
  build.add([placed(block(1.5, 0.08, 1.2, 0.03), { at: [0, 1.34, -0.95] })], iron);
  build.add([placed(block(0.62, 0.14, 0.56, 0.06), { at: [0, 1.74, -1.1] }), placed(block(0.6, 0.5, 0.12, 0.05), { at: [0, 2.04, -1.4] })], red);
  build.add([tube([[0, 1.36, -1.1], [0, 1.7, -1.1]], 0.08, { sides: 8 }), tube([[0, 1.9, -0.42], [0, 2.26, -0.62]], 0.03, { sides: 6 })], STEEL);
  build.add(placed(ring(0.24, 0.028, { sides: 20, tubes: 6 }), { at: [0, 2.28, -0.63], ...along([0, 1, -0.55]) }), BLACK);
  // Its stack, smoking beside the hat.
  build.add([tube([[-0.24, 1.96, 0.9], [-0.24, 2.7, 0.9]], 0.06, { sides: 9 }), tube([[-0.24, 2.2, 0.9], [-0.24, 2.5, 0.9]], 0.1, { sides: 10 })], STEEL);
  // Four posts, and the hat.
  build.both([tube([[0.42, 1.86, -0.3], [0.5, 2.96, -0.42]], 0.035, { sides: 6 }), tube([[0.62, 1.38, -1.5], [0.52, 2.96, -1.34]], 0.035, { sides: 6 })], iron);
  const brim = (a, r) => [r * Math.cos(a) * 1.02, 3.02 + 0.13 * smooth(0.6, 1.2, r) * Math.sin(2 * a + 0.6) - 0.1 * smooth(0.55, 1.2, r), -0.86 + r * Math.sin(a) * 1.1];
  const edge = round2(36, (a) => brim(a, 1.18 + 0.02 * Math.sin(a * 13)));
  const ringed = steps(0, Math.PI * 2, 0.26);
  cloth(build, (a, r) => brim(a, r), ringed, steps(0, 1.18, 0.2), straw, { to: 'topper', back: matt(0xb8923f, 0.95), turned: false });
  build.add(tube(edge, 0.035, { sides: 5, closed: true }), matt(0xc79f48, 0.95), { to: 'topper' });
  build.add([0.42, 0.78].map((r) => tube(round2(30, (a) => { const p = brim(a, r); return [p[0], p[1] + 0.012, p[2]]; }), 0.014, { sides: 4, closed: true })), matt(0xc79f48, 0.95), { to: 'topper' });
  build.add(placed(lathe([[0.62, 0], [0.6, 0.16], [0.56, 0.36], [0.44, 0.47], [0.2, 0.45], [0, 0.41]], { sides: 22 }), { at: [0, 3.0, -0.86], size: [1, 1, 1.12] }), straw, { to: 'topper' });
  build.add(placed(lathe([[0.635, 0.02], [0.62, 0.15]], { sides: 22 }), { at: [0, 3.0, -0.86], size: [1, 1, 1.12] }), red, { to: 'topper' });
  build.add([placed(plate([[0, 0], [0.34, -0.1], [0.4, -0.02], [0.3, 0.02], [0.36, 0.1]], 0.02, 0.004), { at: [0.62, 3.08, -0.7], x: [0.5, -0.1, 0.86], y: [0, 1, 0] })], red, { to: 'topper' });
  // The bale it carries.
  build.add(placed(block(1.24, 0.58, 0.66, 0.07), { at: [0, 1.62, -2.2] }), straw);
  build.both(placed(block(0.045, 0.6, 0.68, 0.02), { at: [0.34, 1.62, -2.2] }), red);
  build.both([tube([[0.42, 1.22, -1.4], [0.42, 1.26, -2.5]], 0.05, { sides: 6 })], iron);
  // The plough: two curved blades to a point before it.
  const blade = (a, b) => { const x = a * 1.46, back2 = Math.abs(a) * 0.52, curl = 0.26 * (1 - Math.sin((b * Math.PI) / 2)); return [x, 0.16 + 0.98 * b, 2.62 - back2 - 0.3 * Math.sin(b * Math.PI) * 0.8 + curl * 0.2 + 0.08 * b * b]; };
  const cols = [-1, -0.75, -0.5, -0.25, -0.004, 0.004, 0.25, 0.5, 0.75, 1];
  cloth(build, blade, cols, steps(0, 1, 0.125), STEEL, { to: 'bumper', back: iron, turned: false });
  build.add([tube(cols.map((a) => blade(a, 1)), 0.05, { sides: 7 }), tube(cols.map((a) => blade(a, 0)), 0.045, { sides: 6 })], red, { to: 'bumper' });
  build.both(tube([[0.32, 0.9, 1.3], [0.5, 0.66, 2.08]], 0.07, { sides: 7 }), iron);
  build.both(placed(block(0.12, 0.12, 0.05, 0.02), { at: [0.98, 1.75, -2.02] }), lamp(0xff2a1c, 1.6));
  return build.done();
}

// ------------------------------------------------------------------ Third Wheel

/** A van on three wheels, wound up by the key on its roof. */
function van() {
  const build = new Build();
  const blue = enamel(0x2f86ff, 0.4), cream = gloss(0xfff4dc), brass = metal(0xffc65a, 0.1);
  const wheels = [[-1.0, 0.44, 0.52]];
  const arch = archesOf(wheels);
  const lid = new Cover((x, z) => lerp(1.2, spline([[0.6, 1.2], [1.0, 1.16], [1.4, 1.02], [1.7, 0.86]])(z), smooth(0.4, 0.8, z)) - 0.16 * Math.abs(x) ** 2.2);
  const plan = (k) => [[-1.8, 0.8 * k], [-0.6, 0.86 * k], [0.4, 0.82 * k], [1.0, 0.68 * k], [1.7, 0.52 * k]];
  const hull = new Hull({
    plan: { half: 0.86, front: [0.7, 1.72, 2.2], rear: [1.4, 1.76, 3.4] },
    rails: [
      { half: plan(0.86), front: [0.62, 1.52], rear: [1.34, 1.64], high: 0.36 },
      { half: plan(0.98), front: [0.7, 1.7], rear: [1.4, 1.76], high: 0.33, sharp: 0.6 },
      { half: plan(1.06), front: [0.72, 1.78], rear: [1.4, 1.8], high: 0.58 },
      { half: plan(1.07), front: [0.72, 1.78], rear: [1.4, 1.8], high: 0.84 },
      { half: plan(1.03), front: [0.68, 1.7], rear: [1.4, 1.78], high: [[-1.8, 1.14], [0.6, 1.14], [1.7, 0.98]], sharp: 0.3 },
      { half: plan(0.95), front: [0.6, 1.56], rear: [1.36, 1.7], on: lid.high },
    ],
  });
  lid.round(hull);
  const grid = shell(build, hull, { paint: blue, arch, fine: 0.08, coarse: 0.09, high: 0.07, door: [[-0.24, 0.42], [0.62, 0.42], [0.74, 0.7], [0.66, 1.1], [-0.24, 1.1]] });
  round(build, hull, wheels[0], { x: 0.86, how: cream, half: 0.035, deep: 0.36, from: 10, to: 170 });
  // Cream below its waist line, all round.
  build.both(cut(grid, (p) => Math.max(arch(p, 0.03), p[1] - 0.62 + 0.0 * p[2], 0.4 - p[1]), { lift: 0.008 }), cream);
  build.both(lines(hull, steps(-1.6, 1.3, 0.12), 0.64, (z) => arch([0, 0.64, z], 0.07) < 0, { half: 0.022, high: 0.018 }), STEEL);
  // Two lamps close together: surprised, always.
  roundLamp(build, [0.4, 0.92, 1.56], [0.16, 0.1, 1], 0.2, { deep: 0.14 });
  build.both(placed(lathe([[0.2, -0.3], [0.235, -0.12], [0.225, -0.01]], { sides: 16 }), { at: [0.4, 0.92, 1.56], ...along([0.16, 0.1, 1]) }), blue);
  // A small round mouth.
  build.add(placed(ring(0.09, 0.03, { sides: 16 }), { at: [0, 0.76, 1.8], ...along([0, 0.1, 1]) }), STEEL);
  build.add(placed(lathe([[0.09, 0], [0, 0.01]], { sides: 14 }), { at: [0, 0.76, 1.79], ...along([0, 0.1, 1]) }), DARK);
  bonnet(build, lid, blue, { from: 0.86 });
  build.add(covered(lid, -1.8, 0.9, { step: 0.3, wide: 1 }), DARK);
  // Under its bonnet: what the key winds, a drum with its spring and two cogs.
  build.add(placed(block(0.9, 0.3, 0.8, 0.05), { at: [0, 0.68, 1.16] }), DARK);
  const cog = (at, r, how) => { const seat = { at, ...along([0.1, 1, 0.12]) }; build.add([placed(lathe([[r, 0], [r, 0.05], [r * 0.4, 0.06], [r * 0.3, 0.1], [0, 0.11]], { sides: 14 }), seat), ...round2(9, (t) => placed(block(r * 0.3, 0.05, r * 0.26, 0), { at: [at[0] + (r + 0.02) * Math.cos(t), at[1] + 0.025, at[2] + (r + 0.02) * Math.sin(t)], x: [Math.cos(t), 0, Math.sin(t)], y: [0, 1, 0] }))], how); };
  cog([0.12, 0.86, 1.12], 0.2, brass);
  cog([-0.2, 0.84, 1.3], 0.13, STEEL);
  const top = new Cover((x, z) => 2.26 - 0.1 * (x / 0.66) ** 2 - 0.09 * ((z + 0.42) / 1.1) ** 2);
  const house = new Hull({
    plan: { half: 0.82, front: [0.5, 1.02, 2.5], rear: [1.34, 1.7, 3.4] },
    rails: [
      { half: 0.84, front: [0.52, 1.08], rear: [1.36, 1.72], on: (x, z) => lid.high(x, z) - 0.03 },
      { half: 0.82, front: [0.46, 0.96], rear: [1.34, 1.7], high: 1.56 },
      { half: 0.74, front: [0.3, 0.66], rear: [1.28, 1.58], high: 2.02 },
      { half: 0.66, front: [0.2, 0.54], rear: [1.2, 1.48], on: top.high },
      { half: 0.46, front: [0.06, 0.34], rear: [1.04, 1.28], on: top.high },
    ],
  });
  top.round(house);
  const [a, b] = [house.at(-0.16, 1), house.at(0.5, 1)];
  cabin(build, house, top, { panes: [[a, b, 0.5, 1.86], [b + 0.14, 2 * house.round - b - 0.14, 0.44, 1.9], [-a + 1.05, a - 1.05, 0.7, 1.8]], frameLook: blue, roofLook: cream, sheet: 'side', rise: 0.38, r: 0.08, step: 0.08 });
  // The key that winds it, on its roof.
  build.add([placed(lathe([[0.16, 0], [0.15, 0.05], [0.07, 0.07], [0.05, 0.3], [0.07, 0.32], [0.07, 0.36], [0, 0.37]], { sides: 14 }), { at: [0, 2.24, -0.6] })], brass, { to: 'topper' });
  const loop = (side) => round2(18, (t) => [side * (0.2 + 0.19 * Math.cos(t)), 2.68 + 0.15 * Math.sin(t), -0.6]);
  build.add([tube(loop(1), 0.05, { sides: 7, closed: true }), tube(loop(-1), 0.05, { sides: 7, closed: true })], brass, { to: 'topper' });
  build.add(tube(bent([[-0.62, 0.42, 1.34], [-0.4, 0.4, 1.8], [0.4, 0.4, 1.8], [0.62, 0.42, 1.34]], 0.22), 0.055, { sides: 8 }), STEEL, { to: 'bumper' });
  build.add(tube([[-0.72, 0.42, -1.82], [0.72, 0.42, -1.82]], 0.05, { sides: 7 }), STEEL);
  build.both(placed(lathe([[0.08, 0], [0.075, 0.03], [0, 0.05]], { sides: 12 }), { at: [0.66, 0.86, -1.72], ...along([0.1, 0, -1]) }), lamp(0xff2a1c, 1.7));
  // Its fork before, its axle behind.
  build.add(placed(block(1.0, 0.1, 2.4, 0.03), { at: [0, 0.5, -0.3] }), DARK);
  build.both(tube([[0.17, 0.4, 1.2], [0.17, 0.72, 1.12]], 0.035, { sides: 6 }), STEEL);
  build.add([tube([[-0.18, 0.4, 1.2], [0.18, 0.4, 1.2]], 0.04, { sides: 6 }), tube([[-0.7, 0.4, -1.0], [0.7, 0.4, -1.0]], 0.05, { sides: 6 })], STEEL);
  return build.done();
}

// ------------------------------------------------------------------ the Duke of Dent

/** How much larger the saloon is made for the dome, and how much higher it stands. */
const DUKE = { size: 1.2, up: 0.1 };
const DUKE_WEARS = {
  paint: () => enamel(0xf2dda2, 0.55), black: () => BLACK, chrome: () => metal(0xffd98a, 0.1), glass: () => GLASS, roof: () => candy(0x5b1f2e), lamp: () => lamp(0xfff3da, 1.8), tail: () => lamp(0xff2a1c, 1.7),
  housing: () => DARK, tailHousing: () => DARK, dark: () => DARK, cowl: () => DARK,
};
/** What of the saloon is not seen on a table, or costs more points than it shows. */
const UNSEEN = /edges|frame|inside|lining|foot|slot wall|plate|cover|handle|daylight edges/;

/** The grand saloon of the car demo, grown old: a top hat, a monocle, a moustache. */
function duke() {
  const build = new Build();
  build.fit = 0.9;
  const { size, up } = DUKE;
  const on = (part) => placed(part, { at: [0, up, 0], size });
  const goes = { frontLeft: 'left', rearLeft: 'body', frontRight: 'right', rearRight: 'body', bonnet: 'bonnet', boot: 'body', body: 'body' };
  for (const one of makePanels({ detail: 0.3 })) {
    if (!one?.part || UNSEEN.test(one.name) || !DUKE_WEARS[one.look]) continue;
    build.add(on(one.part), DUKE_WEARS[one.look](), { to: goes[one.to] ?? 'body', sheet: 'none' });
  }
  // Behind a door, and under the bonnet: dark.
  build.add(placed(block(1.9, 0.5, 4.1, 0.1), { at: [0, 0.6 + up, -0.1] }), DARK);
  build.add(placed(block(1.3, 0.34, 1.7, 0.1), { at: [0, 1.1 + up, -0.5] }), DARK);
  const gold = metal(0xffd98a, 0.09), silk = { ...matt(0x15131a, 0.3), coat: [0.2, 0.3, 0, 0.7] };
  // The hat, a little to one side.
  const lean = unit([0.16, 1, -0.08]);
  const seat = { at: [0.16, 1.78, -0.42], ...along(lean) };
  build.add([
    placed(lathe([[0.42, 0], [0.7, 0.02], [0.74, 0.06], [0.72, 0.085], [0.44, 0.06], [0.42, 0.08], [0.41, 0.4], [0.47, 0.78], [0.47, 0.8], [0.44, 0.82], [0, 0.82]], { sides: 24 }), seat),
  ], silk, { to: 'topper' });
  build.add(placed(lathe([[0.425, 0.08], [0.42, 0.2]], { sides: 24 }), seat), candy(0xa51f3c), { to: 'topper' });
  // Round lamps in his nose, and a monocle before one, on its chain.
  roundLamp(build, [0.86, 0.95, 2.72], [0.5, 0.1, 1], 0.17, { ringLook: gold, deep: 0.16 });
  const eye = [0.94, 0.97, 2.88], out = { at: eye, ...along([0.62, 0.12, 1]) };
  build.add([placed(ring(0.2, 0.032, { sides: 24, tubes: 7 }), out)], gold, { to: 'bonnet' });
  build.add(placed(lathe([[0.19, 0], [0, 0.03]], { sides: 18 }), out), { ...GLASS, coat: [0, 0.05, 0.5, 1], colour: [0.6, 0.75, 0.8] }, { to: 'bonnet' });
  build.add(tube([[1.02, 0.84, 2.78], [1.12, 0.6, 2.6], [1.18, 0.56, 2.3], [1.2, 0.72, 2.04]], 0.014, { sides: 4 }), gold, { to: 'bonnet' });
  // A moustache for a bumper, waxed and curled.
  const curl = [[0, 0.62, 3.1], [0.22, 0.56, 3.12], [0.5, 0.5, 3.04], [0.8, 0.52, 2.86], [1.02, 0.64, 2.68], [1.08, 0.8, 2.6], [1.0, 0.86, 2.64], [0.94, 0.8, 2.7]];
  build.both(tube(bent(curl, 0.06, 2), bent(curl, 0.06, 2).map((_, k, all) => { const t = k / (all.length - 1); return 0.03 + 0.12 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 1.02)) * (1 - 0.55 * t); }), { sides: 9 }), { ...matt(0x3a2418, 0.45), coat: [0, 0.4, 0, 0.6] }, { to: 'bumper' });
  build.add(tube([[-0.9, 0.44, 2.86], [0.9, 0.44, 2.86]], 0.05, { sides: 7 }), gold);
  build.add(tube([[-0.95, 0.5, -3.02], [0.95, 0.5, -3.02]], 0.06, { sides: 7 }), gold);
  return build.done();
}

// ------------------------------------------------------------------ all nine

const MADE = { duke, tow, fire, plough, van };
/** How the trucks are woven for the dome, beside the race's four: rounds and shells. */
const TRUCKS_WOVEN = [0.62, 1.75], OWN_WOVEN = [0.85, 1.35];

/** The body of one of the nine (`KINDS`): `{ pieces, where }`, as TestoRace's. */
export const bodyOf = (id) => (MADE[id] ? finely(OWN_WOVEN[0], MADE[id], OWN_WOVEN[1]) : finely(TRUCKS_WOVEN[0], () => makeBody(id), TRUCKS_WOVEN[1]));

// ------------------------------------------------------------------ their wheels

/** A road tyre and what is in it, 1 in radius, its axle along x; `wide` its half width. */
export const roadTyre = (wide = 0.3) => [[placed(lathe([[0.62, -wide], [0.9, -wide * 1.06], [0.98, -wide * 0.86], [1, -wide * 0.5], [1, -wide * 0.12], [0.965, -wide * 0.1], [0.965, wide * 0.1], [1, wide * 0.12], [1, wide * 0.5], [0.98, wide * 0.86], [0.9, wide * 1.06], [0.62, wide]], { sides: 26 }), along([1, 0, 0])), RUBBER]];

const dish = (wide, profile, how, sides = 22) => [placed(lathe(profile.map(([r, h]) => [r, wide * h]), { sides }), along([1, 0, 0])), how];
/** What is in each one's tyres: 1 in radius, `wide` its half width, its outer face towards +x. */
export const HUBS = {
  duke: (wide) => [dish(wide, [[0.66, 0.9], [0.63, 1.04], [0.58, 0.9]], metal(0xffd98a, 0.1)), dish(wide, [[0.58, 0.9], [0.5, 0.5], [0.2, 0.62], [0.16, 1.0], [0, 1.08]], gloss(0xfff4dc)), ...round2(20, (t) => [tube([[wide * 0.92, 0.1 * Math.cos(t), 0.1 * Math.sin(t)], [wide * 0.86, 0.6 * Math.cos(t + 0.3), 0.6 * Math.sin(t + 0.3)]], 0.014, { sides: 4 }), metal(0xffd98a, 0.1)])],
  tow: (wide) => [dish(wide, [[0.66, 0.9], [0.62, 1.02], [0.56, 0.7]], STEEL), dish(wide, [[0.56, 0.7], [0.36, 0.86], [0.3, 1.1], [0.18, 1.22], [0, 1.26]], gloss(0xfff4dc)), ...round2(6, (t) => [placed(ball(0.055, { sides: 8, rings: 5 }), { at: [wide * 0.92, 0.45 * Math.cos(t), 0.45 * Math.sin(t)] }), STEEL])],
  fire: (wide) => [dish(wide, [[0.66, 0.9], [0.62, 1.02], [0.54, 0.4]], STEEL), dish(wide, [[0.54, 0.4], [0.32, 0.46], [0.28, 1.0], [0.2, 1.16], [0, 1.18]], candy(0xee3528)), ...round2(8, (t) => [placed(ball(0.05, { sides: 8, rings: 5 }), { at: [wide * 0.5, 0.43 * Math.cos(t), 0.43 * Math.sin(t)] }), STEEL])],
  plough: (wide) => [dish(wide, [[0.66, 0.92], [0.62, 1.0], [0.54, 0.36]], gloss(0xd8342a)), dish(wide, [[0.54, 0.36], [0.34, 0.5], [0.24, 0.86], [0.18, 0.96], [0, 0.98]], gloss(0xd8342a)), ...round2(6, (t) => [placed(ball(0.055, { sides: 8, rings: 5 }), { at: [wide * 0.56, 0.4 * Math.cos(t), 0.4 * Math.sin(t)] }), STEEL])],
  van: (wide) => [dish(wide, [[0.66, 0.9], [0.62, 1.04], [0.54, 0.86]], gloss(0xfff4dc)), dish(wide, [[0.54, 0.86], [0.4, 1.04], [0.16, 1.14], [0, 1.16]], STEEL)],
};

export { CAR_AXLES, CAR_WHEEL, DUKE, ribbon };
