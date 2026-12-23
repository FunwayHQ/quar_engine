/**
 * The grand saloon inside: its floor and pillars, the dashboard sweeping
 * round into the doors, the screens, the wheel, four seats in quilted
 * leather, the doors' trim, and what lies under the bonnet and in the boot.
 * A page hands its Three.js in.
 */
import {
  AXLES, WHEEL, TOP_RAIL, lerp, smooth, spline, sideAt, gridOf, steps, cut, mirrored, rolled,
} from './quar-car-body.js?v=b07d4f872a';
import { LINES, OPENS, meetLine, rearEdge } from './quar-car-panels.js?v=3e54e14d26';
import { badge, drawn, flipped, geometryOf, grain, put, quilting, roundedBox, screens, sheet } from './quar-car-parts.js?v=246f1e7529';

/** The pictures the cabin's materials wear: quilting, the wood's grain, the screens. */
export function dress(THREE, m) {
  const quilt = drawn(THREE, 256, 256, quilting, { colour: false });
  if (quilt) {
    quilt.wrapS = THREE.RepeatWrapping;
    quilt.wrapT = THREE.RepeatWrapping;
    quilt.repeat.set(2, 2);
    Object.assign(m.quilted, { bumpMap: quilt, bumpScale: 3, map: quilt });
  }
  const wood = drawn(THREE, 512, 64, grain);
  if (wood) m.wood.map = wood;
  const screen = drawn(THREE, 1024, 192, screens);
  if (screen) m.screen.emissiveMap = screen;
}

/** A shape along `path` (its points given by `at(u, v)`), closed round `v`. */
const tube = (THREE, along, round, at) => sheet(THREE, round, along, (u, v) => at(v, u * Math.PI * 2));

/**
 * The dashboard's section, from the windscreen's foot down to the knees:
 * [z, y, what it is made of from here to the next].
 */
const DASH = [
  [0.99, 0.872, 'darkLeather'], [0.86, 0.9, 'darkLeather'], [0.7, 0.925, 'darkLeather'], [0.625, 0.92, 'darkLeather'], [0.592, 0.9, 'darkLeather'], [0.588, 0.88, 'chrome'],
  [0.59, 0.876, 'wood'], [0.6, 0.84, 'wood'], [0.6, 0.802, 'chrome'], [0.596, 0.798, 'glow'], [0.592, 0.792, 'leather'],
  [0.566, 0.782, 'leather'], [0.554, 0.752, 'leather'], [0.566, 0.715, 'leather'], [0.61, 0.672, 'darkLeather'], [0.67, 0.6, 'darkLeather'], [0.76, 0.52, 'darkLeather'], [0.9, 0.46, 'darkLeather'],
];
/** How far the dashboard comes back at its ends, to run on into the doors. */
const wrap = (x) => -0.1 * Math.abs(x / 0.8) ** 3;

/** The cabin itself: what stays when the doors swing. */
export function cabin(THREE, m, { skin, top }) {
  const group = new THREE.Group();
  group.name = 'cabin';
  const box = (w, h, d, r = 0.02, n = 3) => roundedBox(THREE, w, h, d, Math.min(r, w / 2, h / 2, d / 2), n);
  const add = (geometry, material, at, turn, name) => put(THREE, group, geometry, material, at, turn, name);
  // The floor, the wall before the feet and the one behind the seats.
  add(box(1.62, 0.08, 2.34, 0.02), m.carpet, [0, 0.215, -0.13], undefined, 'floor');
  add(sheet(THREE, 2, 4, (u, v) => [lerp(-1, 1, 1 - u) * lerp(0.86, 0.76, v), lerp(0.2, 0.86, v), lerp(1.0, 1.02, v)]), m.plasticBoth, undefined, undefined, 'front wall');
  add(sheet(THREE, 2, 4, (u, v) => [lerp(-1, 1, u) * lerp(0.86, 0.79, v), lerp(0.2, 0.955, v), lerp(-1.16, -1.36, v)]), m.plasticBoth, undefined, undefined, 'back wall');
  for (const side of [1, -1]) {
    // The sill, with its tread plates, and the sides behind the wheels' wells.
    add(box(0.17, 0.13, 2.02, 0.025), m.plastic, [side * 0.84, 0.143, -0.04], undefined, 'sill');
    for (const [z, long, word] of [[0.42, 0.62, true], [-0.56, 0.46, false]]) {
      add(box(0.085, 0.005, long, 0.002, 2), m.brushed, [side * 0.866, 0.2095, z], undefined, 'tread plate');
      if (!word) continue;
      const mark = badge(THREE, (x, y) => [[0, 0, -side], [-side, 0, 0], [0, 1, 0], [side * (0.866 - y), 0.212, z - side * x]], { word: true, high: 0.024, thick: 0.0008 });
      mark.traverse((bar) => { if (bar.isMesh) bar.material = m.black; });
      group.add(mark);
    }
    add(sheet(THREE, 1, 3, (u, v) => [side * lerp(0.8, 0.83, v), lerp(0.2, 0.83, v), lerp(0.92, 1.05, side > 0 ? u : 1 - u)]), m.plasticBoth, undefined, undefined, 'kick panel');
    add(sheet(THREE, 3, 4, (u, v) => [side * lerp(0.74, 0.795, v), lerp(0.24, 0.93, v), lerp(-1.0, -1.5, side > 0 ? 1 - u : u)]), m.sideTrim, undefined, undefined, 'rear side');
  }
  // The pillars between the doors: up the side, and on along the glass to the roof.
  const low = gridOf(skin, steps(sideAt(-0.27), sideAt(-0.07), 0.05), steps(2, TOP_RAIL, 0.25));
  const high = gridOf(top, steps(-0.26, -0.06, 0.05), steps(0, 0.98, 0.1));
  const pillar = (p) => Math.abs(p[2] - meetLine(p[1])) - 0.052;
  for (const part of [cut(low, pillar, { lift: -0.07 }), cut(high, pillar, { lift: -0.036 })]) {
    const edge = rolled(part, { roll: 0.003, deep: 0.03, steps: 1 });
    for (const one of [part, mirrored(part), edge, mirrored(edge)]) add(geometryOf(THREE, one), m.blackBoth, undefined, undefined, 'pillar');
  }

  // The dashboard, swept from door to door.
  const X = 0.815;
  let from = 0;
  for (let k = 1; k <= DASH.length; k += 1) {
    if (k < DASH.length && DASH[k][2] === DASH[from][2] && k < DASH.length - 1) continue;
    const rows = DASH.slice(from, Math.min(k, DASH.length - 1) + 1);
    const look = DASH[from][2];
    add(sheet(THREE, 40, rows.length - 1, (u, v) => {
      const [z, y] = rows[Math.round(v * (rows.length - 1))];
      const x = lerp(X, -X, u);
      return [x, y, z + (z < 0.9 ? wrap(x) : 0)];
    }), m[look], undefined, undefined, `dash ${look}`).geometry.computeVertexNormals();
    from = k;
    if (k >= DASH.length - 1) break;
  }
  // Its ends, seen when a door is open.
  for (const side of [1, -1]) {
    const rows = DASH.map(([z, y]) => [side * X, y, z + (z < 0.9 ? wrap(X) : 0)]);
    const position = [side * X, 0.7, 0.86, ...rows.flat()], index = [];
    for (let k = 1; k < rows.length; k += 1) index.push(0, k, k + 1);
    add(geometryOf(THREE, { position, index }), m.darkLeather, undefined, undefined, 'dash end');
  }
  // Air comes through a slit under its edge, all along it.
  for (const [x, w] of [[0.62, 0.2], [-0.62, 0.2], [0, 0.34]]) add(box(w, 0.012, 0.012, 0.004, 2), m.black, [x, 0.862, 0.592 + wrap(x)], [0, Math.sign(x) * -0.2 * (x ? 1 : 0), 0], 'vent');
  // The screens: one sheet of glass from before the driver to past the middle, curved with the dash.
  const glass = (front, k) => (u, v) => {
    const x = lerp(-0.2, 0.68, u) * 1;
    const [cx, w] = [0.24, 0.44];
    const at = cx + (x - cx) * k;
    const y = lerp(0.93, 1.07, 0.5 + (v - 0.5) * k * (w > 0 ? 1 : 1));
    return [at, y, 0.655 + 0.32 * (y - 0.93) - 0.1 * Math.abs((at - cx) / w) ** 2.4 - front];
  };
  add(flipped(sheet(THREE, 24, 4, glass(0.004, 1))), m.black, undefined, undefined, 'screens');
  add(sheet(THREE, 24, 4, glass(-0.012, 0.99)), m.black, undefined, undefined, 'screens back');
  const picture = sheet(THREE, 24, 2, (u, v) => { const [x, y, z] = glass(0.0052, 0.965)(1 - u, v); return [x, y, z]; });
  add(picture, m.screen, undefined, undefined, 'screen picture');
  add(box(0.12, 0.05, 0.05, 0.02), m.black, [0.24, 0.918, 0.668], undefined, 'screens foot');

  // The bridge between the front seats, falling from the dash.
  const spine = spline([[-0.34, 0.6], [0.0, 0.612], [0.3, 0.64], [0.6, 0.77]]);
  const bridge = (z, wide, thick) => (v, a) => {
    const power = (c, p) => Math.sign(c) * Math.abs(c) ** p;
    const at = lerp(-0.36, 0.62, v), end = 1 - 0.25 * Math.max(0, 1 - v * 12) ** 2;
    return [wide * end * power(Math.cos(a), 0.35), spine(at) - thick + thick * power(Math.sin(a), 0.35) + z, at];
  };
  add(tube(THREE, 24, 28, bridge(0, 0.125, 0.07)), m.darkLeather, undefined, undefined, 'bridge');
  add(sheet(THREE, 2, 16, (u, v) => { const z = lerp(0.06, 0.52, v); return [lerp(0.095, -0.095, u), spine(z) + 0.0025, z]; }), m.wood, undefined, undefined, 'bridge wood');
  for (const side of [1, -1]) add(sheet(THREE, 1, 16, (u, v) => { const z = lerp(0.05, 0.53, v); return [side * lerp(0.099, 0.095, side > 0 ? u : 1 - u), spine(z) + 0.0035, z]; }), m.brushedBoth, undefined, undefined, 'bridge line');
  add(box(0.2, 0.055, 0.32, 0.026), m.leather, [0, 0.628, -0.19], [-0.03, 0, 0], 'armrest');
  add(new THREE.CylinderGeometry(0.027, 0.03, 0.028, 40), m.chrome, [0, spine(0.17) + 0.014, 0.17], [0.08, 0, 0], 'dial');
  add(new THREE.TorusGeometry(0.0285, 0.0016, 6, 40).rotateX(Math.PI / 2), m.glow, [0, spine(0.17) + 0.005, 0.17], [0.08, 0, 0], 'dial light');
  add(new THREE.CylinderGeometry(0.0225, 0.0225, 0.004, 32), m.black, [0, spine(0.17) + 0.0285, 0.17], [0.08, 0, 0], 'dial top');
  for (const z of [0.34, 0.45]) add(new THREE.TorusGeometry(0.038, 0.004, 8, 36).rotateX(Math.PI / 2), m.chrome, [0, spine(z) + 0.006, z], [-Math.atan((spine(z + 0.01) - spine(z - 0.01)) / 0.02), 0, 0], 'cup');

  // The steering wheel, before the driver (left-hand drive: on the car's left): flat below, two spokes, QUAR's mark in its middle.
  const wheel = new THREE.Group();
  wheel.name = 'steering wheel';
  wheel.position.set(0.39, 0.862, 0.4);
  wheel.rotation.x = 0.38;
  const rim = tube(THREE, 72, 12, (v, a) => {
    const t = -v * Math.PI * 2;
    const r = 0.182, y = Math.sin(t);
    const c = [r * Math.cos(t) * 1.02, y < -0.62 ? r * (-0.62 + (y + 0.62) * 0.35) : r * y];
    const out = [Math.cos(t), Math.sin(t)];
    return [c[0] + out[0] * 0.0155 * Math.cos(a), c[1] + out[1] * 0.0155 * Math.cos(a), 0.018 * Math.sin(a)];
  });
  put(THREE, wheel, rim, m.darkLeather, undefined, undefined, 'wheel rim');
  put(THREE, wheel, roundedBox(THREE, 0.135, 0.092, 0.05, 0.024, 4), m.darkLeather, [0, -0.012, -0.008], undefined, 'wheel hub');
  for (const side of [1, -1]) {
    put(THREE, wheel, roundedBox(THREE, 0.115, 0.034, 0.018, 0.008, 2), m.black, [side * 0.12, -0.006, 0.004], [0, 0, side * -0.08], 'spoke');
    put(THREE, wheel, roundedBox(THREE, 0.1, 0.004, 0.02, 0.002, 1), m.brushed, [side * 0.12, -0.025, 0.004], [0, 0, side * -0.08], 'spoke line');
  }
  const mark = badge(THREE, (x, y) => [[-1, 0, 0], [0, 1, 0], [0, 0, -1], [-x, y - 0.012, -0.0335]], { high: 0.026, thick: 0.0012 });
  mark.traverse((bar) => { if (bar.isMesh) bar.material = m.chrome; });
  wheel.add(mark);
  put(THREE, wheel, new THREE.CylinderGeometry(0.036, 0.05, 0.24, 20).rotateX(Math.PI / 2), m.darkLeather, [0, -0.01, 0.13], undefined, 'column');
  group.add(wheel);
  for (const [x, w] of [[0.34, 0.075], [0.47, 0.05]]) add(box(w, 0.1, 0.012, 0.005, 2), m.brushed, [x, 0.36, 0.83], [-0.5, 0, 0], 'pedal');

  for (const side of [1, -1]) {
    group.add(seat(THREE, m, side * 0.39, 0.0, true));
    group.add(seat(THREE, m, side * 0.39, -0.83, false));
  }
  // Between the back seats, and the shelf behind them.
  add(box(0.24, 0.34, 0.5, 0.05), m.darkLeather, [0, 0.42, -0.78], undefined, 'rear middle');
  add(box(0.2, 0.05, 0.36, 0.024), m.leather, [0, 0.605, -0.76], [-0.05, 0, 0], 'rear armrest');
  add(sheet(THREE, 12, 6, (u, v) => { const z = lerp(-1.24, -1.84, v); const x = lerp(0.8, 0.62, smooth(-1.3, -1.84, z)); return [lerp(x, -x, u), 0.952 - 0.006 * v, z]; }), m.darkLeather, undefined, undefined, 'shelf');
  for (const side of [1, -1]) add(new THREE.CircleGeometry(0.06, 32).rotateX(-Math.PI / 2), m.brushed, [side * 0.46, 0.9515, -1.5], [0.01, 0, 0], 'speaker');
  return group;
}

/** A seat at `x`, its cushion's middle at `z`: shaped as one is, its middle quilted between smooth bolsters, its back leaning back. */
function seat(THREE, m, x, z, front) {
  const group = new THREE.Group();
  group.name = front ? 'front seat' : 'rear seat';
  group.position.set(x, 0, z);
  const wide = front ? 0.265 : 0.275;
  /** A pad: `length` long, its face to +y, `half(v)` wide, bolsters `raise` high at its sides, `thick` deep; its middle and its sides apart. */
  const pad = (length, half, raise, thick, face) => {
    const n = 26, along = 18;
    const top = (i, v) => {
      const u = lerp(-1, 1, i / n), w = half(v);
      const side = smooth(0.58, 0.8, Math.abs(u)) * (1 - smooth(0.9, 1.0, Math.abs(u)) * 0.75);
      const end = Math.min(1, Math.min(v, 1 - v) * 9);
      const round = Math.sqrt(Math.max(0, 1 - (1 - end) ** 2));
      const fall = Math.sqrt(Math.max(0, 1 - smooth(0.86, 1, Math.abs(u)) ** 2));
      return [u * w, (face(u, v) + raise(v) * side) * 1 - thick * 0.55 * (1 - round * fall), v * length];
    };
    const geometry = (i0, i1) => {
      const g = sheet(THREE, i1 - i0, along, (a, v) => { const [px, py, pz] = top(lerp(i0, i1, 1 - a), v); return [px, py, pz]; });
      return g;
    };
    const parts = new THREE.Group();
    const [a, b] = [Math.round(n * 0.2), Math.round(n * 0.8)];
    put(THREE, parts, geometry(a, b), m.quilted, undefined, undefined, 'quilted');
    put(THREE, parts, geometry(0, a), m.leather, undefined, undefined, 'bolster');
    put(THREE, parts, geometry(b, n), m.leather, undefined, undefined, 'bolster');
    // Its other side: a shell.
    put(THREE, parts, sheet(THREE, 14, along, (u, v) => {
      const a = lerp(-1, 1, u), w = half(v);
      const end = Math.min(1, Math.min(v, 1 - v) * 9);
      return [a * w, -thick * (0.55 + 0.45 * Math.sqrt(Math.max(0, 1 - a ** 6)) * Math.sqrt(Math.max(0, 1 - (1 - end) ** 2))), v * length];
    }), m.shell, undefined, undefined, 'shell');
    return parts;
  };
  const cushion = pad(0.54, () => wide, () => 0.045, 0.2, (u, v) => -0.02 * Math.sin(v * Math.PI) - 0.02 * smooth(0.85, 1, v));
  cushion.position.set(0, front ? 0.545 : 0.52, -0.26);
  cushion.rotation.x = -0.09;
  group.add(cushion);
  const long = front ? 0.66 : 0.6;
  const back = new THREE.Group();
  back.position.set(0, front ? 0.55 : 0.52, front ? -0.2 : -0.19);
  back.rotation.x = front ? -0.3 : -0.26;
  const rest = pad(long, (v) => wide * lerp(1, 0.8, smooth(0.45, 1, v)), (v) => 0.055 * smooth(1.0, 0.6, v), 0.115, (u, v) => 0.018 * Math.sin(v * Math.PI));
  // Its length up, its face forwards.
  rest.quaternion.set(0, Math.SQRT1_2, Math.SQRT1_2, 0);
  back.add(rest);
  const head = roundedBox(THREE, 0.25, 0.165, 0.095, 0.044, 4);
  put(THREE, back, head, m.leather, [0, long + 0.085, -0.02], [0.12, 0, 0], 'headrest');
  for (const s of [1, -1]) put(THREE, back, new THREE.CylinderGeometry(0.006, 0.006, 0.08, 8), m.chrome, [s * 0.05, long, -0.03], undefined, 'headrest rod');
  if (front) {
    // A screen on its back for whoever sits behind.
    put(THREE, back, roundedBox(THREE, 0.23, 0.14, 0.012, 0.006, 2), m.black, [0, 0.46, -0.12], undefined, 'rear screen glass');
    const picture = new THREE.PlaneGeometry(0.21, 0.12).rotateY(Math.PI);
    put(THREE, back, picture, m.screen, [0, 0.46, -0.1268], undefined, 'rear screen');
    put(THREE, group, roundedBox(THREE, 0.42, 0.14, 0.44, 0.03, 2), m.plastic, [0, 0.29, -0.02], undefined, 'seat foot');
  } else put(THREE, group, roundedBox(THREE, 0.52, 0.2, 0.46, 0.03, 2), m.darkLeather, [0, 0.33, -0.03], undefined, 'seat foot');
  group.add(back);
  return group;
}

/** What door `name` carries inside: its cap under the glass, armrest, pull, a band of wood with light under it, a pocket, a speaker. */
export function doorTrim(THREE, m, name, { skin, top }) {
  const { side, front } = OPENS[name];
  const group = new THREE.Group();
  group.name = `${name} trim`;
  const add = (geometry, material, at, turn, what) => put(THREE, group, geometry, material, at, turn, what);
  const [z0, z1] = front ? [LINES.meet + 0.02, 0.925] : [-1.045, LINES.meet - 0.02];
  /** On its inner face at `z`, `y` up, `out` further in: the skin's own surface, set in. */
  const face = (z, y, out = 0) => {
    const s = sideAt(z);
    let [lo, hi] = [2, TOP_RAIL];
    for (let k = 0; k < 24; k += 1) { const mid = (lo + hi) / 2; if (skin.point(s, mid)[1] < y) lo = mid; else hi = mid; }
    const p = skin.point(s, (lo + hi) / 2);
    return [side * (p[0] - 0.068 - out), y, p[2]];
  };
  const turn = (geometry) => (side > 0 ? geometry : flipped(geometry));
  /** A band along the door between two heights, standing `out` from it, its section rounded. */
  const band = (a, b, low, high, out, material, what, n = 28) => add(turn(sheet(THREE, n, 8, (u, v) => {
    const z = lerp(a, b, u), t = v * Math.PI;
    const [bottom, top] = [low(z), high(z)];
    const ends = Math.min(1, Math.min(u, 1 - u) * n * 0.5);
    return face(z, (bottom + top) / 2 - ((top - bottom) / 2) * Math.cos(t), out * Math.sin(t) ** 0.6 * ends);
  })), material, undefined, undefined, what);
  const len = z1 - z0;
  const rise = (z) => 0.02 * ((z - z0) / len);
  band(z0 + 0.03, z1 - 0.05, (z) => 0.735 + rise(z), (z) => 0.79 + rise(z), 0.012, m.wood, 'door wood');
  band(z0 + 0.03, z1 - 0.05, (z) => 0.728 + rise(z), (z) => 0.735 + rise(z), 0.008, m.glow, 'door light');
  band(z0 + 0.06, z1 - (front ? 0.26 : 0.16), () => 0.6, () => 0.668, 0.062, m.leather, 'armrest');
  band(z0 + 0.1, z0 + 0.1 + len * 0.62, () => 0.3, () => 0.39, 0.035, m.darkLeather, 'pocket');
  const [px, py, pz] = face(z0 + len * 0.66, 0.703, 0.018);
  add(roundedBox(THREE, 0.012, 0.016, 0.13, 0.005, 2), m.chrome, [px, py, pz], undefined, 'pull');
  const [sx, sy, sz] = face(z1 - 0.13, 0.42, 0.004);
  add(new THREE.CircleGeometry(0.068, 40).rotateY(side > 0 ? -Math.PI / 2 : Math.PI / 2), m.brushed, [sx, sy, sz], [0, 0, side * 0.12], 'speaker');
  // Its cap: from the leather up to the glass.
  const cap = sheet(THREE, 24, 5, (u, v) => {
    const z = lerp(front ? z0 - 0.015 : rearEdge(0.9) + 0.012, front ? 0.93 : z1 + 0.012, u);
    const low = face(z, 0.82, 0), above = top.point(z, 0.03);
    const t = v * (Math.PI / 2);
    return [lerp(low[0], side * (above[0] - 0.026), 1 - Math.cos(t)), lerp(low[1], above[1] - 0.004, Math.sin(t)), z];
  });
  add(turn(cap), m.darkLeather, undefined, undefined, 'door cap');
  return group;
}

/** Under the bonnet and the boot's lid: a lined tub in each, a cover with QUAR's mark and a bag at the front, cases in the boot; the wheels' wells; the floor under it all. */
export function bays(THREE, m, { skin, bonnet }) {
  const group = new THREE.Group();
  group.name = 'bays';
  const add = (geometry, material, at, turn, name) => put(THREE, group, geometry, material, at, turn, name);
  /** An open tub: `half(z)` wide, from `y0` up to `y1(z)`. */
  const tub = (z0, z1, half, y0, y1, look) => {
    for (const side of [1, -1]) add(sheet(THREE, 12, 2, (u, v) => { const z = lerp(z0, z1, u); return [side * half(z), lerp(y0, y1(z), v), z]; }), look, undefined, undefined, 'tub side');
    for (const z of [z0, z1]) add(sheet(THREE, 6, 2, (u, v) => [lerp(-half(z), half(z), u), lerp(y0, y1(z), v), z]), look, undefined, undefined, 'tub end');
    add(sheet(THREE, 4, 8, (u, v) => { const z = lerp(z0, z1, v); return [lerp(-half(z), half(z), u), y0, z]; }), look, undefined, undefined, 'tub floor');
  };
  // The deck round the front one, just under the bonnet: gloss black, falling to the nose.
  const deck = (x, z) => lerp(0.845, 0.665, smooth(1.0, 2.35, z)) - 0.02 * x * x;
  const inner = (z) => lerp(0.47, 0.34, smooth(1.2, 2.1, z));
  tub(1.2, 1.98, inner, 0.42, (z) => deck(0.4, z), m.bay);
  const edge = (z) => { let [lo, hi] = [sideAt(0.9), sideAt(2.05)]; for (let k = 0; k < 20; k += 1) { const mid = (lo + hi) / 2; if (skin.point(mid, TOP_RAIL)[2] < z) lo = mid; else hi = mid; } return skin.point((lo + hi) / 2, TOP_RAIL)[0] + 0.05; };
  for (const side of [1, -1]) add(sheet(THREE, 8, 20, (u, v) => { const z = lerp(1.03, 1.98, v); const x = lerp(z < 1.2 || z > 1.98 ? 0 : inner(z), edge(z), u); return [side * x, deck(x, z), z]; }), m.deck, undefined, undefined, 'bay deck');
  add(sheet(THREE, 14, 8, (u, v) => { const z = lerp(1.98, 2.26, v), x = lerp(-0.6, 0.6, u) * lerp(1, 0.55, v); return [x, deck(x, z), z]; }), m.deck, undefined, undefined, 'bay front');
  add(sheet(THREE, 10, 3, (u, v) => { const z = lerp(1.03, 1.2, v), x = lerp(-0.7, 0.7, u); return [x, deck(x, z) + 0.002, z]; }), m.deck, undefined, undefined, 'bay back');
  const mark = badge(THREE, (x, y) => [[1, 0, 0], [0, 0.124, -0.992], [0, 0.992, 0.124], [x, deck(x, 2.09 - y) + 0.0015, 2.09 - y]], { word: true, high: 0.05, thick: 0.002 });
  mark.traverse((bar) => { if (bar.isMesh) bar.material = m.chrome; });
  group.add(mark);
  add(roundedBox(THREE, 0.56, 0.21, 0.44, 0.06, 3), m.luggage, [0, 0.53, 1.58], [0, 0.06, 0], 'bag');
  for (const x of [-0.17, 0.17]) add(roundedBox(THREE, 0.03, 0.216, 0.446, 0.012, 2), m.darkLeather, [x, 0.53, 1.58 - x * 0.06], [0, 0.06, 0], 'bag strap');
  add(roundedBox(THREE, 0.16, 0.02, 0.03, 0.01, 2), m.darkLeather, [0, 0.65, 1.58], [0, 0.06, 0], 'bag handle');
  // Between it and the cabin, up to the bonnet's hinge.
  add(sheet(THREE, 14, 2, (u, v) => { const x = lerp(0.79, -0.79, u); return [x, lerp(0.8, bonnet.high(x, 1.04) - 0.014, v), 1.036]; }), m.well, undefined, undefined, 'bay wall');
  // The boot.
  tub(-2.33, -1.62, (z) => lerp(0.7, 0.55, smooth(-2.1, -2.33, z)), 0.44, (z) => lerp(0.93, 0.688, smooth(-2.2, -2.3, z)), m.bay);
  add(new THREE.PlaneGeometry(1.36, 0.68).rotateX(-Math.PI / 2), m.carpet, [0, 0.446, -1.98], undefined, 'boot floor');
  add(roundedBox(THREE, 0.72, 0.27, 0.44, 0.05, 3), m.luggage, [0.24, 0.585, -1.98], [0, -0.08, 0], 'case');
  add(roundedBox(THREE, 0.42, 0.2, 0.36, 0.05, 3), m.leather, [-0.4, 0.55, -2.02], [0, 0.18, 0], 'second case');
  for (const x of [0.02, 0.46]) add(roundedBox(THREE, 0.03, 0.276, 0.446, 0.012, 2), m.darkLeather, [x, 0.585, -1.98 + (x - 0.24) * 0.08], [0, -0.08, 0], 'case strap');
  // The wells the wheels turn in.
  for (const axle of [AXLES.front, AXLES.rear]) for (const side of [1, -1]) add(well(THREE, axle, side), m.well, undefined, undefined, 'wheel well');
  // The floor, seen under the doors and the nose.
  const under = (x, z) => 0.152 + 0.12 * smooth(-1.9, -2.44, z);
  add(sheet(THREE, 2, 24, (u, v) => { const z = lerp(-2.4, 2.3, v); return [lerp(-0.6, 0.6, 1 - u), under(0, z), z]; }), m.well, undefined, undefined, 'under');
  for (const side of [1, -1]) {
    add(sheet(THREE, 1, 6, (u, v) => { const z = lerp(-1.06, 1.12, v); return [side * lerp(0.58, 0.79, u), 0.152, z]; }), m.well, undefined, undefined, 'under');
    add(sheet(THREE, 1, 6, (u, v) => { const z = lerp(1.99, 2.24, v); return [side * lerp(0.0, 0.72, u) * lerp(1, 0.5, v), 0.156, z]; }), m.well, undefined, undefined, 'under');
  }
  return group;
}

/** A wheel's well: the arch's lining round over the wheel, and its inner wall. */
function well(THREE, axle, side) {
  const radius = 0.403, y0 = WHEEL.radius + 0.012;
  const from = -0.62, to = Math.PI + 0.62;
  const [inner, outer] = [0.6, 0.958];
  const lining = sheet(THREE, 40, 3, (u, v) => { const a = lerp(from, to, u); return [side * lerp(inner, outer, v), Math.max(0.15, y0 + radius * Math.sin(a)), axle + radius * Math.cos(a)]; });
  const position = [...lining.attributes.position.array], index = [...lining.index.array];
  const base = position.length / 3;
  position.push(side * inner, y0, axle);
  for (let k = 0; k <= 40; k += 1) { const a = lerp(from, to, k / 40); position.push(side * inner, Math.max(0.15, y0 + radius * Math.sin(a)), axle + radius * Math.cos(a)); }
  for (let k = 0; k < 40; k += 1) index.push(base, base + 1 + k, base + 2 + k);
  return geometryOf(THREE, { position, index });
}

