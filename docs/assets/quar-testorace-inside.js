/**
 * What TestoRace's trucks have inside, for when they stand at their real size
 * with everything open (`quar-testorace-garage.js`): a driver's seat in the
 * middle of a cage of tubes, a wheel, dials and pedals, an engine to look
 * into, and what each of them carries in the back. Numbers only, no Three.js.
 * The race loads none of this.
 *
 * Axes and size as in `quar-testorace-shapes.js`: as large as the real
 * thing, the front +z, the left +x.
 */
import {
  along, ball, bent, block, coil, lathe, pillow, placed, plate, ring, steps, tube, unit,
} from './quar-testorace-shapes.js?v=3ee6a8cb18';

const TAU = Math.PI * 2;

/**
 * Each truck's own: where its cabin ends behind the seat (`back`) and in
 * front (`front`), how high its roof is (`roof`), where the bonnet is cut off
 * at the windscreen (`cowl`), and its colours inside.
 */
export const INSIDE = {
  quar: { back: -0.8, front: 1.04, roof: 3.02, half: 0.8, cowl: 1.2, seat: 0x7a3cff, cloth: 0x1c1826, belt: 0xf3f1fb, tubes: 0xe9e4ff, leads: 0x2de2c0 },
  dill: { back: -0.52, front: 1.2, roof: 3.12, half: 0.86, cowl: 1.56, seat: 0x2f9a30, cloth: 0x24301c, belt: 0xf2c230, tubes: 0xf2c230, leads: 0xf2c230 },
  granny: { back: -0.92, front: 1.0, roof: 3.02, half: 0.78, cowl: 1.12, seat: 0xff8fc0, cloth: 0xf4dfe6, belt: 0xfff6ee, tubes: 0xfff6ee, leads: 0xff76b4 },
  kettle: { back: -1.0, front: 0.56, roof: 2.92, half: 0.76, cowl: 0.72, seat: 0xa24a1c, cloth: 0x1a1412, belt: 0xf08a4b, tubes: 0xf08a4b, leads: 0xff4a16 },
};

/** The mark, as three blocks on a plane: `high` its height, `deep` how thick; drawn in x and y, its face +z. */
function mark(high, deep = 0.01) {
  const k = high / 150;
  return [[-36, 0, 32, 150], [36, 0, 32, 150], [0, -59, 42, 32]].map(([x, y, w, h]) => placed(block(w * k, h * k, deep, 0), { at: [x * k, y * k, 0] }));
}

/** A dial: its face lit, its ring, twelve marks and a needle; looking along `way`. */
function dial(add, at, way, r, share, { gloss, lamp, STEEL, BLACK }) {
  const seat = { at, ...along(way) };
  add(placed(lathe([[r * 1.1, -0.03], [r * 1.12, 0.012], [r * 1.02, 0.018], [r, 0.004]], { sides: 24 }), seat), STEEL);
  add(placed(lathe([[r, 0.003], [0, 0.003]], { sides: 24 }), seat), lamp(0xeaf2ff, 0.5));
  const { x, z } = along(way);
  const on = (a, far, out) => at.map((v, k) => v + (x[k] * Math.cos(a) + z[k] * Math.sin(a)) * far + unit(way)[k] * out);
  for (let k = 0; k < 9; k += 1) { const a = -0.75 * Math.PI + (k / 8) * 1.5 * Math.PI + Math.PI / 2; add(tube([on(a, r * 0.76, 0.005), on(a, r * 0.94, 0.005)], 0.0035, { sides: 4 }), BLACK); }
  const a = -0.75 * Math.PI + share * 1.5 * Math.PI + Math.PI / 2;
  add(tube([on(a + Math.PI, r * 0.18, 0.009), on(a, r * 0.8, 0.009)], [0.006, 0.0025], { sides: 5 }), gloss(0xff3a2e));
}

/**
 * The cabin: floor, walls, seat, belts, cage, wheel, dash, pedals and levers.
 * `build` the body being made, `looks` what the bodies' module makes its
 * colours with.
 */
export function cabinInside(build, id, looks) {
  const { gloss, matt, metal, lamp, STEEL, BLACK, DARK } = looks;
  const own = INSIDE[id];
  const { back, front, roof, half } = own;
  const cloth = matt(own.cloth, 0.92), seatLook = matt(own.seat, 0.7), trim = metal(own.tubes, 0.14), dull = matt(0x15141a, 0.85);
  const add = (list, how) => build.add(list, how);
  const long = front - back, mid = (front + back) / 2;

  // The tub: a ribbed floor of metal, a wall behind and one in front, sills.
  add(placed(block(half * 2 + 0.16, 0.05, long, 0.01), { at: [0, 1.76, mid] }), dull);
  add(steps(back + 0.12, front - 0.1, 0.14).map((z) => placed(block(half * 2, 0.012, 0.035, 0.004), { at: [0, 1.79, z] })), metal(0x5d5a66, 0.45));
  add(placed(block(half * 2, 0.7, 0.05, 0.01), { at: [0, 2.07, back] }), cloth);
  add([-0.5, -0.17, 0.17, 0.5].map((x) => placed(pillow(0.26, 0.56, 0.04, 0.018), { at: [x * half * 1.24, 2.08, back + 0.035] })), seatLook);
  add(placed(block(half * 2 + 0.04, 0.68, 0.05, 0.01), { at: [0, 2.05, front] }), dull);

  // The seat, a shell and its cushions, in the middle.
  const z0 = { kettle: -0.34, dill: 0.14 }[id] ?? -0.12;
  add(placed(pillow(0.62, 0.09, 0.62, 0.04), { at: [0, 1.93, z0] }), BLACK);
  add([placed(pillow(0.4, 0.12, 0.54, 0.05), { at: [0, 2.0, z0 + 0.01] })], cloth);
  build.both(placed(pillow(0.13, 0.2, 0.6, 0.06), { at: [0.27, 2.02, z0] }), seatLook);
  const lean = unit([0, 0.97, -0.24]);
  const up = { y: lean, x: [1, 0, 0] };
  const onBack = (x, y, out) => [x, 2.0 + lean[1] * y - lean[2] * out, z0 - 0.27 + lean[2] * y + lean[1] * out];
  add(placed(pillow(0.62, 0.76, 0.08, 0.038), { at: onBack(0, 0.4, -0.05), ...up }), BLACK);
  add(steps(0.14, 0.58, 0.11).map((y) => placed(pillow(0.36, 0.105, 0.09, 0.042), { at: onBack(0, y, 0.02), ...up })), cloth);
  build.both(placed(pillow(0.12, 0.6, 0.2, 0.058), { at: onBack(0.25, 0.34, 0.04), ...up }), seatLook);
  add(placed(pillow(0.34, 0.2, 0.13, 0.06), { at: onBack(0, 0.86, 0.02), ...up }), seatLook);
  build.both(placed(pillow(0.08, 0.18, 0.2, 0.038), { at: onBack(0.19, 0.86, 0.06), ...up }), seatLook);
  add(mark(0.1).map((part) => placed(part, { at: onBack(0, 0.86, 0.088), ...up, z: [0, -lean[2], lean[1]] })), lamp(0xf4eeff, 0.5));
  // Five belts and their buckle.
  const belt = gloss(own.belt), buckle = onBack(0, 0.13, 0.16);
  const strap = (from, to, wide = 0.05) => { const d = [0, 1, 2].map((k) => to[k] - from[k]), n = Math.hypot(...d); return placed(block(wide, n, 0.008, 0.002), { at: from.map((v, k) => v + d[k] / 2), ...(() => { const y = d.map((v) => v / n); const x = unit([y[1], -y[0], 0.0001]); return { y, x: Math.abs(y[1]) > 0.5 ? unit([1, -y[0] / y[1], 0]) : x }; })() }); };
  for (const s of [1, -1]) {
    add([strap(onBack(s * 0.09, 0.74, 0.07), onBack(s * 0.085, 0.4, 0.085)), strap(onBack(s * 0.085, 0.4, 0.085), buckle), strap([s * 0.24, 2.05, z0 - 0.12], buckle)], belt);
  }
  add(strap([0, 2.07, z0 + 0.12], buckle), belt);
  add(placed(lathe([[0, 0.02], [0.034, 0.016], [0.04, 0]].reverse(), { sides: 16 }), { at: buckle, ...along([0, 0.35, 0.94]) }), STEEL);

  // The cage: a hoop behind the seat, one round the windscreen, bars between them.
  const hoop = id === 'kettle' ? -0.72 : id === 'granny' ? -0.62 : back + 0.12;
  const [wide, high] = [half - 0.13, roof - 0.12];
  const tight = wide - 0.12;
  build.both([
    tube(bent([[wide, 1.78, hoop], [wide, 2.5, hoop], [tight, high, hoop], [0, high + 0.02, hoop]], 0.12), 0.03, { sides: 8, ends: false }),
    tube(bent([[tight, high, hoop], [tight, high, front - 0.86], [wide, 2.46, front - 0.24], [wide, 1.8, front - 0.12]], 0.14), 0.026, { sides: 8 }),
    tube([[wide, 2.34, hoop], [0, 1.95, hoop]], 0.02, { sides: 6, ends: false }),
  ], trim);
  add(tube([[-tight, high, front - 0.86], [tight, high, front - 0.86]], 0.026, { sides: 8, ends: false }), trim);

  // The dash: a hump over the dials, a row of switches, a screen of light.
  const dz = front - 0.2;
  add(placed(pillow(half * 2 - 0.04, 0.16, 0.34, 0.07, 4), { at: [0, 2.42, dz + 0.06] }), cloth);
  add(placed(pillow(0.62, 0.2, 0.2, 0.08, 4), { at: [0, 2.49, dz + 0.02] }), dull);
  const face = [0, 0.18, -0.98];
  dial(add, [0.12, 2.49, dz - 0.09], face, 0.072, 0.66, looks);
  dial(add, [-0.12, 2.49, dz - 0.09], face, 0.072, 0.3, looks);
  dial(add, [0.27, 2.47, dz - 0.085], face, 0.036, 0.5, looks);
  dial(add, [-0.27, 2.47, dz - 0.085], face, 0.036, 0.72, looks);
  add(steps(-0.6, -0.42, 0.045).concat(steps(0.42, 0.6, 0.045)).flatMap((x) => [placed(lathe([[0.014, 0], [0.014, 0.01], [0, 0.01]], { sides: 10 }), { at: [x, 2.42, dz - 0.115], ...along([0, 0, -1]) }), tube([[x, 2.42, dz - 0.12], [x, 2.435, dz - 0.16]], 0.005, { sides: 5 })]), STEEL);
  add([[-0.56, 0xff3a2e], [-0.47, 0x2de2c0], [0.47, 0xffc930], [0.56, 0x7a5cff]].map(([x, hex]) => [placed(ball(0.013, { sides: 8, rings: 5 }), { at: [x, 2.468, dz - 0.105] }), hex]).map(([part, hex]) => { build.add(part, lamp(hex, 1.2)); return null; }).filter(Boolean), BLACK);

  // The wheel on its column, the mark on its hub.
  const tilt = unit([0, 0.42, -0.9]), hub = [0, 2.33, dz - 0.34];
  const seat = { at: hub, ...along(tilt) };
  add(placed(ring(0.185, 0.0185, { sides: 32, tubes: 8 }), seat), id === 'granny' ? gloss(0xfff6ee) : BLACK);
  add(tube([hub, hub.map((v, k) => v - tilt[k] * 0.42)], 0.028, { sides: 8 }), STEEL);
  const { x: wx, z: wz } = along(tilt);
  add([Math.PI * 0.5, Math.PI * 1.17, Math.PI * 1.83].map((a) => tube([hub, hub.map((v, k) => v + (wx[k] * Math.cos(a) + wz[k] * Math.sin(a)) * 0.18)], [0.02, 0.012], { sides: 6 })), STEEL);
  add(placed(lathe([[0, 0.03], [0.045, 0.024], [0.055, 0]].reverse(), { sides: 18 }), seat), seatLook);

  // Two levers beside the seat, three pedals, a bottle for fires.
  add([tube(bent([[-0.44, 1.8, z0 + 0.2], [-0.44, 2.12, z0 + 0.18], [-0.4, 2.24, z0 + 0.14]], 0.05), 0.012, { sides: 6 }), tube([[0.44, 1.8, z0 + 0.24], [0.44, 2.2, z0 + 0.14]], 0.014, { sides: 6 })], STEEL);
  add(placed(ball(0.034, { sides: 14, rings: 9 }), { at: [-0.4, 2.26, z0 + 0.135] }), id === 'dill' ? gloss(0x4fae22) : gloss(own.belt));
  add(placed(lathe([[0.02, -0.07], [0.024, 0.06], [0, 0.07]], { sides: 10 }), { at: [0.44, 2.22, z0 + 0.135], ...along([0, 0.97, -0.24]) }), gloss(0xff3a2e));
  add([-0.18, 0, 0.18].map((x) => placed(block(x > 0.1 ? 0.075 : 0.09, 0.15, 0.014, 0.006), { at: [x, 1.94, front - 0.2], y: unit([0, 0.86, 0.5]), x: [1, 0, 0] })), STEEL);
  add([-0.18, 0, 0.18].map((x) => tube([[x, 1.95, front - 0.19], [x, 2.2, front - 0.05]], 0.01, { sides: 5 })), BLACK);
  const red = { at: [-half + 0.14, 1.84, z0 - 0.3], ...along([0, 1, 0]) };
  add(placed(lathe([[0, 0], [0.055, 0.004], [0.06, 0.03], [0.06, 0.27], [0.03, 0.32], [0.018, 0.33], [0.018, 0.36], [0, 0.36]], { sides: 16 }), red), gloss(0xe02b22));
  add(placed(block(0.09, 0.025, 0.03, 0.008), { at: [-half + 0.14, 2.21, z0 - 0.3] }), BLACK);

  // And something of their own.
  if (id === 'quar') {
    add(placed(pillow(0.24, 0.14, 0.02, 0.01), { at: [0.36, 2.6, dz + 0.02] }), BLACK);
    add(mark(0.1, 0.004).map((part) => placed(part, { at: [0.36, 2.6, dz + 0.007], x: [-1, 0, 0], z: [0, 0, -1] })), lamp(0xb98bff, 1.4));
  } else if (id === 'dill') {
    // One small pickle hanging from the roof.
    add(tube([[0, roof - 0.02, 0.36], [0, roof - 0.2, 0.36]], 0.003, { sides: 4 }), BLACK);
    add(placed(ball(1, { sides: 12, rings: 8 }), { at: [0, roof - 0.27, 0.36], size: [0.03, 0.075, 0.03] }), gloss(0x4fae22));
  } else if (id === 'granny') wool(build, [0.52, 1.9, z0 + 0.3], 0.13, 0x36d6c8, looks, { needles: true });
  else cup(build, [0.42, 2.5, dz + 0.04], 1, looks);
  void DARK;
}

/** A ball of wool, wound; two needles through it. */
function wool(build, at, r, hex, { matt, metal, gloss }, { needles = false } = {}) {
  build.add(placed(ball(r * 0.96, { sides: 18, rings: 12 }), { at }), matt(hex, 0.95));
  for (const [ax, k] of [[[1, 0.2, 0], 0], [[0.2, 1, 0.4], 1], [[0, 0.3, 1], 2]]) {
    const { x, y, z } = along(unit(ax));
    for (const off of [-0.45, -0.15, 0.15, 0.45]) {
      const turn = Math.sqrt(1 - off * off) * r;
      build.add(tube(Array.from({ length: 20 }, (_, q) => { const a = (q / 20) * TAU; return at.map((v, n) => v + y[n] * off * r + x[n] * Math.cos(a) * turn + z[n] * Math.sin(a) * turn); }), r * 0.075, { sides: 5, closed: true }), matt([hex, hex, hex][k], 0.95));
    }
  }
  if (needles) for (const s of [1, -1]) {
    const from = [at[0] + s * r * 1.3, at[1] + r * 1.9, at[2] - r * 0.2];
    build.add(tube([from, [at[0] - s * r * 0.7, at[1] - r * 0.4, at[2] + r * 0.2]], [0.007, 0.005], { sides: 6 }), metal(0xffd98a, 0.14));
    build.add(placed(ball(0.016, { sides: 10, rings: 6 }), { at: from }), gloss(0xfff6ee));
  }
}

/** A cup of tea on its saucer. */
function cup(build, at, k, { gloss, matt, metal }) {
  const china = gloss(0xfbf4ea);
  const on = { at, ...along([0, 1, 0]) };
  const sized = (list) => list.map(([r, y]) => [r * k, y * k]);
  build.add(placed(lathe(sized([[0, 0], [0.045, 0], [0.085, 0.012], [0.088, 0.016], [0.045, 0.006], [0, 0.006]]), { sides: 22 }), on), china);
  build.add(placed(lathe(sized([[0.02, 0.006], [0.026, 0.012], [0.046, 0.04], [0.05, 0.075], [0.046, 0.075], [0.042, 0.042], [0, 0.02]]), { sides: 22 }), on), china);
  build.add(placed(lathe(sized([[0.045, 0.064], [0, 0.064]]), { sides: 18 }), on), matt(0x9a4a16, 0.2));
  build.add(placed(ring(0.021 * k, 0.005 * k, { sides: 14, tubes: 5 }), { at: [at[0] + 0.06 * k, at[1] + 0.044 * k, at[2]], x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0] }), china);
  build.add(placed(ring(0.05 * k, 0.0022 * k, { sides: 22, tubes: 4 }), { ...on, at: [at[0], at[1] + 0.075 * k, at[2]] }), metal(0xf08a4b, 0.12));
}

/** Under the bonnet: what the engine has besides its block: leads, belt, throats, a radiator, a battery, hoses. `y`, `z` where the block's middle is. */
export function bayInside(build, id, { y, z, blower }, looks) {
  const { gloss, matt, metal, STEEL, BLACK } = looks;
  const own = INSIDE[id];
  const lead = gloss(own.leads), black = matt(0x131318, 0.6);
  // Four leads to each bank, a cap they come from.
  build.add(placed(lathe([[0.055, 0], [0.055, 0.07], [0.04, 0.1], [0, 0.1]], { sides: 14 }), { at: [0, y + 0.22, z - 0.42] }), gloss(0xe0482e));
  build.both(steps(-0.3, 0.3, 0.2).map((on, k) => tube(bent([[0.02, y + 0.31, z - 0.42], [0.1 + 0.01 * k, y + 0.36, z - 0.38], [0.2, y + 0.33, z + on - 0.06], [0.31, y + 0.27, z + on]], 0.06), 0.009, { sides: 5 })), lead);
  // Bolts along the covers.
  build.both(steps(-0.34, 0.34, 0.17).map((on) => placed(lathe([[0.016, 0], [0.016, 0.016], [0, 0.018]], { sides: 6 }), { at: [0.325, y + 0.29, z + on], ...along([0.72, 0.7, 0]) })), STEEL);
  // The belt: over the blower's wheel, the crank's and the one that turns the water.
  const front = z + 0.47;
  const wheels = [[0, y + (blower ? 0.38 : 0.2), 0.13], [0.0, y - 0.16, 0.1], [0.19, y + 0.02, 0.075], [-0.2, y + 0.04, 0.07]];
  for (const [x, up, r] of wheels) build.add(placed(lathe([[r, -0.025], [r * 1.08, -0.028], [r * 1.08, 0.03], [r, 0.03], [r * 0.4, 0.012], [0, 0.02]], { sides: 22 }), { at: [x, up, front], ...along([0, 0, 1]) }), STEEL);
  build.add(tube([[0.135, y + (blower ? 0.38 : 0.2), front], [0.262, y + 0.03, front], [0.2, y - 0.06, front], [0.06, y - 0.255, front], [-0.06, y - 0.255, front], [-0.2, y - 0.04, front], [-0.268, y + 0.05, front], [-0.13, y + (blower ? 0.42 : 0.24), front], [-0.05, y + (blower ? 0.51 : 0.33), front], [0.06, y + (blower ? 0.51 : 0.33), front]], 0.014, { sides: 5, closed: true }), black);
  // The throats it breathes through.
  if (blower) build.both([-0.18, 0.02].map((on) => placed(lathe([[0.04, 0], [0.036, 0.04], [0.05, 0.07], [0.056, 0.075], [0.046, 0.06], [0.03, 0.02], [0, 0.02]], { sides: 16 }), { at: [0.085, y + 0.49, z + on] })), STEEL);
  // A radiator across the nose, its fan, its hoses.
  const rz = Math.min(z + 0.72, { quar: 2.3, dill: 2.12, granny: 2.16, kettle: 2.2 }[id]);
  const wide = id === 'kettle' ? 0.52 : 0.86;
  build.add(placed(block(wide, 0.5, 0.05, 0.01), { at: [0, y, rz] }), black);
  build.add(steps(-wide / 2 + 0.03, wide / 2 - 0.03, 0.035).map((x) => placed(block(0.008, 0.46, 0.058, 0), { at: [x, y, rz] })), metal(0x8a8f99, 0.35));
  build.add([1, -1].map((s) => placed(block(wide + 0.03, 0.05, 0.08, 0.02), { at: [0, y + s * 0.27, rz] })), STEEL);
  build.add(placed(ring(0.2, 0.012, { sides: 26, tubes: 6 }), { at: [0, y, rz - 0.06], ...along([0, 0, 1]) }), black);
  build.add(Array.from({ length: 6 }, (_, k) => { const a = (k / 6) * TAU; return placed(block(0.05, 0.18, 0.006, 0.002), { at: [Math.cos(a) * 0.1, y + Math.sin(a) * 0.1, rz - 0.062], y: [Math.cos(a), Math.sin(a), 0], x: unit([-Math.sin(a), Math.cos(a), 0.6]) }); }), black);
  build.add([tube(bent([[wide / 2 - 0.08, y + 0.27, rz - 0.02], [wide / 2 - 0.1, y + 0.32, z + 0.55], [0.16, y + 0.24, z + 0.42]], 0.08), 0.026, { sides: 8 }), tube(bent([[-wide / 2 + 0.08, y - 0.25, rz - 0.03], [-0.3, y - 0.22, z + 0.5], [-0.19, y - 0.02, z + 0.44]], 0.08), 0.026, { sides: 8 })], lead);
  if (id === 'kettle') return;
  // A battery and a box of fuses, either side at the back.
  build.add(placed(block(0.2, 0.18, 0.26, 0.012), { at: [0.62, y + 0.06, z - 0.32] }), black);
  build.add(placed(block(0.2, 0.02, 0.26, 0.006), { at: [0.62, y + 0.16, z - 0.32] }), gloss(own.belt));
  build.add([[0.57, 0xff3a2e], [0.67, 0x2a2a33]].map(([x]) => placed(lathe([[0.014, 0], [0.012, 0.03], [0, 0.03]], { sides: 10 }), { at: [x, y + 0.17, z - 0.4] })), STEEL);
  build.add(tube(bent([[0.57, y + 0.2, z - 0.4], [0.5, y + 0.26, z - 0.3], [0.34, y + 0.1, z - 0.26]], 0.05), 0.012, { sides: 6 }), gloss(0xff3a2e));
  build.add(placed(lathe([[0, 0], [0.075, 0.004], [0.08, 0.02], [0.08, 0.17], [0.05, 0.2], [0.03, 0.2], [0.03, 0.225], [0, 0.225]], { sides: 16 }), { at: [-0.62, y - 0.02, z - 0.3] }), gloss(0xf4f4f6));
  build.add(placed(lathe([[0.034, 0], [0.034, 0.03], [0, 0.034]], { sides: 12 }), { at: [-0.62, y + 0.2, z - 0.3] }), gloss(own.leads));
  void BLACK;
}

/** Under it all: the shafts to the axles, the pipes, a pan of oil; seen by whoever looks under. */
export function belowInside(build, looks) {
  const { metal, STEEL } = looks;
  for (const s of [1, -1]) {
    build.add(tube([[0.05, 1.16, s * 0.34], [0.12, 1.0, s * 1.5]], 0.05, { sides: 10 }), STEEL);
    build.add([[0.05, 1.16, s * 0.36], [0.12, 1.0, s * 1.47]].map((at) => placed(ball(0.075, { sides: 12, rings: 8 }), { at })), metal(0x8d9299, 0.3));
  }
  build.add(placed(block(0.34, 0.16, 0.6, 0.04), { at: [0, 1.42, 1.2] }), metal(0x3a3d44, 0.4));
}

/** A jar of pickles: `at` its foot. Its glass goes with the panes. */
function jar(build, at, r, high, seed, { gloss, metal, GLASS }) {
  const on = { at, ...along([0, 1, 0]) };
  build.add(placed(lathe([[0, 0], [r * 0.94, 0.004], [r, 0.03], [r, high * 0.78], [r * 0.78, high * 0.88], [r * 0.78, high * 0.92]], { sides: 18 }), on), GLASS);
  build.add(placed(lathe([[r * 0.84, high * 0.89], [r * 0.86, high * 0.9], [r * 0.86, high], [0, high * 1.005]], { sides: 18 }), on), metal([0xe0b13a, 0xd6402e, 0x2f9a30][seed % 3], 0.2));
  build.add(placed(lathe([[r * 0.93, 0.02], [r * 0.93, high * 0.74], [0, high * 0.74]], { sides: 14 }), on), gloss(0xa9c25a));
  const n = 5;
  for (let k = 0; k < n; k += 1) {
    const a = (k / n) * TAU + seed;
    build.add(placed(ball(1, { sides: 9, rings: 7 }), { at: [at[0] + Math.cos(a) * r * 0.68, at[1] + high * 0.4, at[2] + Math.sin(a) * r * 0.68], y: unit([Math.cos(a) * 0.12, 1, Math.sin(a + 1) * 0.12]), x: [1, 0, 0], size: [r * 0.33, high * 0.33, r * 0.33] }), gloss(0x4a9a24));
  }
  // Its label, a leaf of paper round the front.
  build.add(placed(lathe([[r * 1.01, high * 0.3], [r * 1.01, high * 0.62]], { sides: 18 }), on), gloss(0xf6edc8));
}

/** What each carries behind: in its bed, its van or its boot. `region` its opening. */
export function backInside(build, id, looks) {
  const { gloss, matt, metal, lamp, candy, STEEL, BLACK, DARK } = looks;
  if (id === 'quar') {
    // A box of tools and a spare set of springs, tied down behind the bottles.
    build.add(placed(block(0.52, 0.22, 0.26, 0.02), { at: [0, 2.12, -1.06] }), candy(0x9a5cff));
    build.add([-0.14, 0.14].map((x) => placed(block(0.05, 0.06, 0.012, 0.004), { at: [x, 2.14, -1.195] })), STEEL);
    build.add(tube(bent([[-0.12, 2.24, -1.06], [-0.12, 2.29, -1.06], [0.12, 2.29, -1.06], [0.12, 2.24, -1.06]], 0.03), 0.01, { sides: 6 }), STEEL);
    build.add(placed(coil(0.09, 0.02, { turns: 5, each: 12, sides: 6 }), { at: [0.52, 2.02, -1.1], size: [1, 0.34, 1] }), gloss(0x8640ff));
    build.add(placed(coil(0.09, 0.02, { turns: 5, each: 12, sides: 6 }), { at: [-0.52, 2.02, -1.1], size: [1, 0.34, 1] }), gloss(0x8640ff));
  } else if (id === 'dill') {
    // The shop: a floor, walls of cream, shelves of jars, a barrel, a lamp.
    const cream = matt(0xf0e6bf, 0.8), wood = matt(0xa9713a, 0.6);
    build.add(placed(block(1.7, 0.05, 1.95, 0.01), { at: [0, 1.76, -1.48] }), wood);
    build.add(placed(block(1.74, 1.42, 0.04, 0.01), { at: [0, 2.44, -0.57] }), cream);
    for (const s of [1, -1]) {
      for (const [y, tall] of [[2.17, 0.34], [2.6, 0.3]]) {
        build.add(placed(block(0.24, 0.03, 1.5, 0.006), { at: [s * 0.72, y - 0.015, -1.42] }), wood);
        build.add(tube([[s * 0.6, y + 0.1, -2.16], [s * 0.6, y + 0.1, -0.68]], 0.01, { sides: 5 }), STEEL);
        const many = Math.round(1.4 / 0.25);
        for (let k = 0; k < many; k += 1) jar(build, [s * 0.72, y, -2.04 + k * 0.25], 0.1, tall, k + (s > 0 ? 3 : 0) + Math.round(y * 7), looks);
      }
      build.add(placed(block(0.5, 0.38, 1.76, 0.012), { at: [s * 0.68, 1.96, -1.49] }), cream);
      build.add([-1.02, -1.42, -1.82].map((z) => placed(pillow(0.014, 0.3, 0.36, 0.006), { at: [s * 0.427, 1.955, z] })), matt(0x3f8f35, 0.6));
      build.add([-1.02, -1.42, -1.82].map((z) => placed(ball(0.017, { sides: 10, rings: 6 }), { at: [s * 0.408, 2.03, z - 0.12] })), STEEL);
      build.add([-2.16, -0.68].map((z) => tube([[s * 0.6, 2.14, z], [s * 0.6, 2.94, z]], 0.014, { sides: 6 })), STEEL);
    }
    build.both(placed(pillow(0.5, 0.62, 0.03, 0.014), { at: [0.33, 1.99, -2.41] }), cream, { to: 'back', other: 'back2' });
    const barrel = [[0, 0], [0.2, 0], [0.23, 0.1], [0.245, 0.24], [0.23, 0.38], [0.2, 0.48], [0.185, 0.48], [0.185, 0.44], [0, 0.44]];
    build.add(placed(lathe(barrel, { sides: 20 }), { at: [0, 1.79, -0.92] }), wood);
    build.add([0.1, 0.38].map((y) => placed(ring(0.234, 0.012, { sides: 24, tubes: 5 }), { at: [0, 1.79 + y, -0.92] })), STEEL);
    build.add([[0.06, 0.05], [-0.07, -0.02], [0.02, -0.09]].map(([x, z], k) => placed(ball(1, { sides: 10, rings: 7 }), { at: [x, 2.26, -0.92 + z], y: unit([Math.sin(k * 2), 0.7, Math.cos(k * 2)]), x: [1, 0, 0], size: [0.045, 0.1, 0.045] })), gloss(0x4a9a24));
    build.add(placed(lathe([[0, 0], [0.07, 0.004], [0.075, 0.03]].reverse(), { sides: 18 }), { at: [0, 3.1, -1.5] }), lamp(0xffe9b0, 1.6));
  } else if (id === 'granny') {
    const lining = matt(0xf4c9d8, 0.95);
    well(build, { z: [-2.36, -1.5], half: 0.61, low: 1.78, high: [2.21, 2.42] }, lining);
    build.both(placed(pillow(0.2, 0.36, 0.8, 0.04), { at: [0.53, 1.94, -1.92] }), lining);
    // A basket of wool, a tin of biscuits, a cushion.
    const basket = matt(0xc58b4a, 0.8);
    build.add([0, 1, 2, 3, 4].map((k) => placed(ring(0.2 + 0.012 * k, 0.017, { sides: 26, tubes: 5 }), { at: [0.19, 1.83 + 0.034 * k, -1.93] })), basket);
    build.add(placed(lathe([[0.2, 0], [0, 0]], { sides: 20 }), { at: [0.19, 1.82, -1.93] }), basket);
    [[0.12, 1.97, -1.86, 0.095, 0xff5a8a], [0.28, 1.97, -1.92, 0.09, 0xffd24a], [0.17, 1.98, -2.04, 0.085, 0x7a5cff], [0.2, 2.09, -1.93, 0.085, 0x36d6c8]].forEach(([x, y, z, r, hex], k) => wool(build, [x, y, z], r, hex, looks, { needles: k === 3 }));
    build.add(placed(lathe([[0, 0], [0.17, 0], [0.17, 0.13], [0.176, 0.13], [0.176, 0.17], [0.16, 0.18], [0, 0.185]], { sides: 26 }), { at: [-0.22, 1.81, -1.76] }), candy(0x3a63c8));
    build.add(placed(ring(0.177, 0.006, { sides: 26, tubes: 5 }), { at: [-0.22, 1.945, -1.76] }), metal(0xffd98a, 0.14));
    build.add(placed(pillow(0.36, 0.12, 0.32, 0.058, 4), { at: [-0.21, 1.86, -2.16] }), matt(0xff76b4, 0.9));
  } else {
    well(build, { z: [-2.08, -1.54], half: 0.4, low: 1.93, high: [2.2, 2.38] }, matt(0x3a1c10, 0.9));
    cup(build, [0.22, 1.95, -1.7], 1.5, looks);
    cup(build, [0.22, 1.95, -1.94], 1.5, looks);
    // A small pot, of course.
    const copper = metal(0xf08a4b, 0.11), at = [-0.16, 1.945, -1.82];
    build.add(placed(lathe([[0, 0], [0.09, 0], [0.13, 0.05], [0.13, 0.11], [0.09, 0.17], [0.05, 0.18], [0.045, 0.2], [0.02, 0.21], [0.02, 0.225], [0, 0.235]], { sides: 22 }), { at }), copper);
    build.add(tube(bent([[at[0] + 0.11, at[1] + 0.07, at[2]], [at[0] + 0.19, at[1] + 0.09, at[2]], [at[0] + 0.23, at[1] + 0.18, at[2]]], 0.05), [0.03, 0.026, 0.024, 0.022, 0.02, 0.018, 0.017, 0.016, 0.015, 0.014].slice(0, bent([[0, 0, 0], [1, 0, 0], [1, 1, 0]], 0.05).length), { sides: 9 }), copper);
    build.add(tube(bent([[at[0] - 0.08, at[1] + 0.16, at[2]], [at[0] - 0.2, at[1] + 0.17, at[2]], [at[0] - 0.2, at[1] + 0.05, at[2]], [at[0] - 0.12, at[1] + 0.04, at[2]]], 0.05), 0.011, { sides: 7 }), BLACK);
  }
  void DARK;
}

/** A well with a floor and four walls, seen from inside; `high` its walls at the back and in front. */
function well(build, { z: [from, to], half, low, high: [behind, ahead] }, how) {
  const mid = (from + to) / 2;
  build.add([
    placed(block(half * 2, 0.03, to - from, 0.004), { at: [0, low, mid] }),
    ...[1, -1].map((s) => placed(plate([[from, low], [to, low], [to, ahead], [from, behind]], 0.03), { at: [s * half - 0.015, 0, 0], x: [0, 0, 1], y: [0, 1, 0], z: [1, 0, 0] })),
    placed(block(half * 2, behind - low, 0.03, 0.004), { at: [0, (low + behind) / 2, from] }),
    placed(block(half * 2, ahead - low, 0.03, 0.004), { at: [0, (low + ahead) / 2, to] }),
  ], how);
}

/** Everything a truck is fitted with but its doors: `engine` where its block is. */
export function fit(build, id, engine, looks) {
  cabinInside(build, id, looks);
  bayInside(build, id, engine, looks);
  belowInside(build, looks);
  backInside(build, id, looks);
}

/** Quarter Ton's bed: walls, and the inside of the tailgate. */
export function bedInside(build, { matt, metal, BLACK }) {
  const wall = matt(0x17151f, 0.6);
  build.both(placed(block(0.03, 0.54, 1.66, 0.006), { at: [0.735, 2.2, -1.6] }), wall);
  build.add(placed(block(1.46, 0.54, 0.03, 0.006), { at: [0, 2.2, -0.77] }), wall);
  build.add(placed(block(1.34, 0.66, 0.03, 0.01), { at: [0, 2.06, -2.46] }), BLACK, { to: 'back' });
  build.add([-0.4, 0, 0.4].map((x) => placed(block(0.3, 0.5, 0.02, 0.008), { at: [x, 2.06, -2.44] })), metal(0x55505f, 0.35), { to: 'back' });
}

/** What the inside of a door has: a panel, a net, a strap to pull, a lever; on the left one, `x` where its skin is. */
export function doorInside(build, id, { zs, ys, x }, looks) {
  const { matt, metal, STEEL } = looks;
  const own = INSIDE[id];
  const [a, b] = [Math.min(...zs) + 0.17, Math.max(...zs) - 0.2], [low, high] = [Math.min(...ys) + 0.14, Math.max(...ys) - 0.14];
  const mid = (a + b) / 2, y = (low + high) / 2;
  build.both(placed(pillow(0.03, high - low, b - a, 0.014), { at: [x - 0.07, y, mid] }), matt(own.cloth, 0.92), { to: 'left' });
  build.both(placed(pillow(0.04, (high - low) * 0.4, (b - a) * 0.8, 0.019), { at: [x - 0.085, y + 0.12, mid] }), matt(own.seat, 0.7), { to: 'left' });
  build.both(tube(bent([[x - 0.095, y - 0.08, mid - 0.14], [x - 0.14, y - 0.08, mid - 0.12], [x - 0.14, y - 0.08, mid + 0.12], [x - 0.095, y - 0.08, mid + 0.14]], 0.03), 0.012, { sides: 6 }), metal(own.tubes, 0.14), { to: 'left' });
  build.both(tube([[x - 0.1, y - 0.02, b - 0.14], [x - 0.12, y - 0.02, b - 0.26]], 0.01, { sides: 6 }), STEEL, { to: 'left' });
}
