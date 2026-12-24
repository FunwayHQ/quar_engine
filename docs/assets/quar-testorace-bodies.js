/**
 * The bodies of TestoRace's four monster trucks, made from nothing: QUAR's
 * own pickup, a pickle maker's van, a granny's saloon, a kettle of a hot rod.
 * No maker's shape and no known truck's. Numbers only, no Three.js: Node can
 * make them.
 *
 * Each comes in the parts the race takes off it (`PARTS`), every point with
 * its colour, its coat (how metal, how rough, how much it shines by itself,
 * how thick the clear lacquer over it) and its place on the truck's sheet of
 * drawings (`quar-testorace-trucks.js` paints it): seen from the left, from
 * the right, from above.
 *
 * Whole (`makeBody(id, inside)`), as they stand at their real size in the
 * garage, their doors, bonnets and backs are parts of their own on hinges,
 * their windows are glass one sees through, and `inside`
 * (`quar-testorace-inside.js`) fits them out. The race never asks for it.
 *
 * Axes and size as in `quar-testorace-shapes.js`: as large as the real thing.
 */
import {
  Cover, Hull, along, ball, bent, block, both, box, clamp, coil, cut, either, finely, gridOf, joined, lathe, lerp, lipped, mirrored, pair, piece, placed, plate, reversed, ribbon, ring, rolled, shape, smooth, spline, steps, tube, unit,
} from './quar-testorace-shapes.js?v=3ee6a8cb18';

/** The body, and what comes off it (`PANELS` in the race). */
export const PARTS = ['body', 'bonnet', 'left', 'topper', 'right', 'bumper'];
/** What a whole truck is in: its body, and what is on hinges (a bonnet or a back may be in two halves). */
export const OPENS = ['body', 'left', 'right', 'bonnet', 'bonnet2', 'back', 'back2'];
/** Its axles and wheels, as large as the real thing: where the wheels' middles are, how large they are. */
export const AXLE = { z: 1.67, x: 1.444, y: 0.978, radius: 0.978, wide: 1.06 };
/** The middle of its weight, over the ground as it stands. */
export const MIDDLE = 1.437;

// ------------------------------------------------------------------ the sheet

/** The sheet of drawings, in points: how many to a metre, and where on it each side lies. */
export const SHEET = { size: 1024, scale: 1024 / 5.4, long: 5.4, top: 3.13, side: 328, across: 0.939, plan: 356 };
const PLACE = {
  left: ([, y, z]) => [(SHEET.long / 2 - z) * SHEET.scale, (SHEET.top - y) * SHEET.scale],
  right: ([, y, z]) => [(z + SHEET.long / 2) * SHEET.scale, SHEET.side + (SHEET.top - y) * SHEET.scale],
  above: ([x, , z]) => [(z + SHEET.long / 2) * SHEET.scale, 2 * SHEET.side + (SHEET.across - x) * SHEET.scale],
  none: () => [6, 1019],
};

// -------------------------------------------------------------- what it is made of

/** A colour as light. */
const light = (hex) => [16, 8, 0].map((shift) => { const s = ((hex >> shift) & 255) / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
const look = (hex, metal, rough, clear = 0, glow = 0) => ({ colour: light(hex), coat: [metal, rough, glow, clear] });
/** Bright metal under tinted lacquer; plain paint under clear lacquer; and the rest. */
export const candy = (hex) => look(hex, 0.9, 0.06, 1);
export const gloss = (hex) => look(hex, 0, 0.42, 1);
export const metal = (hex, rough = 0.16) => look(hex, 1, rough);
export const matt = (hex, rough = 0.78) => look(hex, 0, rough);
export const lamp = (hex, glow = 2.2) => look(hex, 0, 0.3, 0.6, glow);
/** The same where its edge is turned in: darker and duller, so that a gap is a line and does not glitter. */
const soft = (how) => ({ colour: how.colour.map((v) => v * 0.3), coat: [how.coat[0] * 0.5, 0.5, 0, how.coat[3] * 0.2] });
const GLASS = look(0x15181f, 1, 0.045, 1);
/** Glass one sees through: a mesh of its own (`paint`'s `pane`). */
const PANE = { ...look(0x1a2028, 0, 0.05, 1), pane: true };
const BLACK = matt(0x0c0c10, 0.6);
const RUBBER = matt(0x101013, 0.86);
const DARK = matt(0x060608, 0.95);
const STEEL = metal(0xd4d8de, 0.14);

/** What the makers of what is inside colour it with. */
const LOOKS = { gloss, matt, metal, lamp, candy, STEEL, BLACK, DARK, GLASS: PANE };

class Build {
  /** `whole` what fits out a truck at its real size (`quar-testorace-inside.js`), or null for the race's. */
  constructor(whole = null) {
    this.whole = whole;
    const names = whole ? OPENS : PARTS;
    this.parts = Object.fromEntries(names.map((name) => [name, []]));
    this.panes = Object.fromEntries(names.map((name) => [name, []]));
    /** How much smaller than itself it is drawn on its sheet: 1, less for one too long for it. */
    this.fit = 1;
    /** Whole: where each part is hinged: `{ at, axis, angle }`, the angle it opens to. */
    this.hinges = {};
  }

  /** `list` (a part or several) in `how` it looks, on `to`, drawn on from the sheet's `side`. */
  add(list, how, { to = 'body', sheet = 'none' } = {}) {
    const lists = how.pane ? this.panes : this.parts;
    for (const part of [list].flat()) (lists[to] ?? lists.body).push({ part, how, sheet, fit: this.fit });
    return this;
  }

  /** On both sides of the truck: `sheet: 'side'` is each side's own. `to` may be a door; `other` where the right one goes. */
  both(list, how, { to = 'body', sheet = 'none', other = to === 'left' ? 'right' : to } = {}) {
    const parts = [list].flat();
    this.add(parts, how, { to, sheet: sheet === 'side' ? 'left' : sheet });
    return this.add(parts.map(mirrored), how, { to: other, sheet: sheet === 'side' ? 'right' : sheet });
  }

  /** A hinge on the left, and its mirror image on the right. */
  hinged(name, other, { at, axis, angle }) {
    this.hinges[name] = { at, axis, angle };
    this.hinges[other] = { at: [-at[0], at[1], at[2]], axis, angle: axis[0] ? angle : -angle };
  }

  /**
   * As lists of numbers: `pieces`, each `{ position, normal, tint, coat, part,
   * uv, index }` of at most `MOST` points, `part` a number in `PARTS`; and
   * `where` each part that comes off is: `{ piece, start, count }` of its index.
   */
  done() {
    if (this.whole) return { hinges: this.hinges, parts: Object.fromEntries(OPENS.map((name) => [name, { solid: inPieces(this.parts[name]), panes: inPieces(this.panes[name]) }])) };
    const pieces = [], where = {};
    let open = null;
    PARTS.forEach((name, part) => {
      const list = this.parts[name];
      const sum = list.reduce((n, one) => n + one.part.position.length / 3, 0);
      // What comes off stays in one piece; the body goes into as many as it needs.
      if (part > 0 && open.points + sum > MOST) { open = { points: 0, corners: 0, list: [] }; pieces.push(open); }
      if (part > 0) where[name] = { piece: pieces.length - 1, start: open.corners, count: list.reduce((n, one) => n + one.part.index.length, 0) };
      for (const one of list) {
        const points = one.part.position.length / 3;
        if (!open || open.points + points > MOST) { open = { points: 0, corners: 0, list: [] }; pieces.push(open); }
        open.list.push({ ...one, number: part });
        open.points += points;
        open.corners += one.part.index.length;
      }
    });
    return { where, pieces: pieces.map(packed) };
  }
}

/** The most points in one mesh: see `quar-car.js`. */
const MOST = 16384;

function packed({ points, corners, list }) {
  const out = { position: new Float32Array(points * 3), normal: new Float32Array(points * 3), tint: new Float32Array(points * 3), coat: new Float32Array(points * 4), part: new Float32Array(points), uv: new Float32Array(points * 2), index: new Uint16Array(corners) };
  let [p, i] = [0, 0];
  for (const { part, how, sheet, number, fit = 1 } of list) {
    const n = part.position.length / 3;
    out.position.set(part.position, p * 3);
    out.normal.set(part.normal, p * 3);
    out.part.fill(number, p, p + n);
    for (let k = 0; k < n; k += 1) {
      out.tint.set(how.colour, (p + k) * 3);
      out.coat.set(how.coat, (p + k) * 4);
      const [x, y] = PLACE[sheet]([part.position[k * 3] * fit, part.position[k * 3 + 1] * fit, part.position[k * 3 + 2] * fit]);
      out.uv[(p + k) * 2] = clamp(x / SHEET.size, 0.001, 0.999);
      out.uv[(p + k) * 2 + 1] = 1 - y / SHEET.size;
    }
    for (let k = 0; k < part.index.length; k += 1) out.index[i + k] = part.index[k] + p;
    p += n;
    i += part.index.length;
  }
  return out;
}

/** A list of parts in pieces of at most `MOST` points each. */
export function inPieces(list) {
  const pieces = [];
  let open = null;
  for (const one of list) {
    const points = one.part.position.length / 3;
    if (!open || open.points + points > MOST) { open = { points: 0, corners: 0, list: [] }; pieces.push(open); }
    open.list.push({ number: 0, sheet: 'none', ...one });
    open.points += points;
    open.corners += one.part.index.length;
  }
  return pieces.map(packed);
}

/** One part, or several, in one look, packed the same way: for wheels and springs. */
export function packedAs(list) {
  return packed({ points: list.reduce((n, [part]) => n + part.position.length / 3, 0), corners: list.reduce((n, [part]) => n + part.index.length, 0), list: list.map(([part, how]) => ({ part, how, sheet: 'none', number: 0 })) });
}

// ------------------------------------------------------------------ what they share

const ARCH = { y: 1.12, r: 0.98 };
/** How far inside the nearer wheel's arch a point is. */
const arch = (p, more = 0) => ARCH.r + more - Math.min(Math.hypot(p[2] - AXLE.z, p[1] - ARCH.y), Math.hypot(p[2] + AXLE.z, p[1] - ARCH.y));
const grown = (f, by) => (p, s, v) => f(p, s, v) - by;

/** Where on a hull's side the place at `z`, `y` is: [s, v]. */
function onSide(hull, z, y) {
  let [s, v] = [hull.at(z), hull.top / 2];
  for (let k = 0; k < 6; k += 1) {
    let [lo, hi] = [0, hull.top];
    for (let q = 0; q < 24; q += 1) { const mid = (lo + hi) / 2; if (hull.point(s, mid)[1] < y) lo = mid; else hi = mid; }
    v = (lo + hi) / 2;
    s = hull.at(z, v);
  }
  return [s, v];
}
/** A strip along the hull's side through places [z, y]. */
const strip = (hull, places, how) => ribbon(hull, places.map(([z, y]) => onSide(hull, z, y)), how);
/** The lips round the arches. */
function lips(hull, { half = 0.05, high = 0.035, from = 20, to = 160, wheels = [1, -1], r = ARCH.r } = {}) {
  return wheels.map((sign) => strip(hull, steps(from, to, 10).map((d) => {
    const a = (d * Math.PI) / 180;
    return [sign * AXLE.z + Math.cos(a) * (r + half * 0.6) * -1, ARCH.y + Math.sin(a) * (r + half * 0.6)];
  }), { half, high }));
}
/** The dark round of each arch, inwards from the body's side: from the door over the wheel to where the body ends. */
function liners(half, { wheels = [1, -1], deep = 0.5, from = 24, to = 128 } = {}) {
  return wheels.map((sign) => {
    const position = [], normal = [], index = [];
    const angles = steps(from, to, 12.7);
    angles.forEach((d) => {
      const a = (d * Math.PI) / 180, [c, s] = [-sign * Math.cos(a), Math.sin(a)];
      for (const x of [half, half - deep]) { position.push(x, ARCH.y + s * ARCH.r, sign * AXLE.z + c * ARCH.r); normal.push(0, -s, -c); }
    });
    for (let k = 0; k < angles.length - 1; k += 1) { const i = k * 2; index.push(i, i + 1, i + 2, i + 2, i + 1, i + 3, i, i + 2, i + 1, i + 2, i + 3, i + 1); }
    return { position, normal, index };
  });
}

/** The frame of tubes the body stands on, its box of gears and the bars it is towed by. */
function frame(build, how, { half = 0.44, low = 1.18, high = 1.6 } = {}) {
  const side = [
    tube(bent([[half, high, -2.25], [half, low + 0.06, -1.5], [half, low, -0.8], [half, low, 0.8], [half, low + 0.06, 1.5], [half, high, 2.25]], 0.25), 0.052, { sides: 8 }),
    tube([[half, high, -2.25], [half, high, 2.25]], 0.05, { sides: 8 }),
    ...[-0.85, 0, 0.85].map((z) => tube([[half, low, z], [half, high, z]], 0.036, { sides: 6, ends: false })),
    ...[[-0.85, 0], [0.85, 0], [-0.85, -1.62], [0.85, 1.62]].map(([a, b]) => tube([[half, low, a], [half, high, b]], 0.03, { sides: 6, ends: false })),
  ];
  build.both(side, how);
  build.add([-2.0, -0.85, 0, 0.85, 2.0].flatMap((z) => [
    tube([[-half, high, z], [half, high, z]], 0.036, { sides: 6, ends: false }),
    ...(Math.abs(z) < 1 ? [tube([[-half, low, z], [half, low, z]], 0.036, { sides: 6, ends: false })] : []),
  ]), how);
  build.add(placed(block(0.46, 0.34, 0.62, 0.05), { at: [0, 1.2, 0] }), metal(0x8d9299, 0.32));
  // The floor of it all.
  build.add(placed(block(1.3, 0.1, 4.3, 0.03), { at: [0, 1.68, 0] }), DARK);
}

/** The engine between the front wheels: a block, two banks of four, pipes, a blower with its belt. */
function engine(build, { covers = STEEL, pipes = STEEL, to = 'body', blower = true, y = 1.98, z = 1.55 } = {}) {
  const at = (x, up, on) => [x, y + up, z + on];
  build.add([placed(block(0.5, 0.42, 0.86, 0.04), { at: at(0, 0, 0) })], metal(0x3a3d44, 0.4), { to });
  const lean = unit([0.72, 0.7, 0]);
  build.both([
    placed(block(0.24, 0.16, 0.84, 0.04), { at: at(0.27, 0.2, 0), x: [lean[1], -lean[0], 0], y: lean }),
  ], covers, { to });
  build.both(steps(-0.3, 0.3, 0.2).map((on) => tube(bent([at(0.36, 0.1, on), at(0.52, 0.12, on), at(0.6, -0.06, on - 0.05), at(0.62, -0.3, on - 0.2)], 0.1), 0.042, { sides: 7 })), pipes, { to });
  if (!blower) return;
  build.add([placed(block(0.34, 0.24, 0.66, 0.05), { at: at(0, 0.38, 0) }), ...steps(-0.24, 0.24, 0.12).map((on) => placed(block(0.38, 0.2, 0.03, 0.01), { at: at(0, 0.39, on) }))], STEEL, { to });
  build.add(placed(lathe([[0, 0], [0.13, 0], [0.13, 0.05], [0, 0.05]], { sides: 18 }), { at: at(0, 0.38, 0.36), ...along([0, 0, 1]) }), BLACK, { to });
}

/** A round lamp in its ring, looking along `way`. */
function roundLamp(build, at, way, r, { ringLook = STEEL, glow = lamp(0xfff3da, 1.7), to = 'body', deep = 0.09 } = {}) {
  const seat = { at, ...along(way) };
  build.both(placed(lathe([[r * 0.86, -deep], [r * 1.12, -deep], [r * 1.14, 0], [r * 1.06, 0.035], [r * 0.94, 0.03], [r * 0.88, -0.01]], { sides: 22 }), seat), ringLook, { to });
  build.both(placed(lathe([[r * 0.92, -0.01], [r * 0.62, 0.032]], { sides: 22 }), seat), { ...glow, coat: [0, 0.25, glow.coat[2] * 0.42, 1] }, { to });
  build.both(placed(lathe([[r * 0.62, 0.032], [r * 0.36, 0.05], [0, 0.056]], { sides: 22 }), seat), glow, { to });
}

/** How far apart a whole truck's panels are cut, and how round their edges are: between them a dark line of a centimetre. */
const LINE = 0.026, EDGE = { roll: 0.008, deep: 0.05, steps: 3 };
/** A part of a part's edge: where `keep` says so of a place [x, y, z]. */
const edged = (part, keep) => ({ ...part, edge: part.edge.filter(([k]) => keep([0, 1, 2].map((q) => part.position[k * 3 + q]))) });

/**
 * The lower body's sides, doors and arches: what every truck has. `own` are
 * places cut out of its skin for what the truck has of its own (lamps, a
 * grille); `behind` (whole) what opens at its back: `{ inside, to, other }`.
 */
function sides(build, hull, { door, paint, cuts = [], fine = 0.08, coarse = 0.1, sheet = 'side', sill = null, behind = null, lined = 1.7 }) {
  const { whole } = build;
  if (whole) return wholeSides(build, hull, { door, paint, cuts, sheet, behind, lined });
  const grid = gridOf(hull, hull.columns(fine, coarse), hull.rows(0.075));
  const doorway = shape(door);
  const inDoor = (p) => Math.max(doorway(p[2], p[1]), arch(p, 0.1));
  const skin = (p, s, v) => { let far = Math.max(arch(p), -inDoor(p)); for (const c of cuts) far = Math.max(far, -c(p, s, v)); return far; };
  const body = cut(grid, skin);
  const edge = lipped(body, { roll: 0.012, deep: 0.05 });
  build.both(edge[0], paint, { sheet });
  build.both(edge[1], soft(paint));
  const leaf = lipped(cut(grid, grown(inDoor, -0.05)), { roll: 0.012, deep: 0.04 });
  build.both(leaf[0], paint, { to: 'left', sheet });
  build.both(leaf[1], soft(paint), { to: 'left' });
  // Behind the door: dark, with a bar across.
  build.both(cut(grid, grown(inDoor, 0.05), { lift: -0.07 }), DARK);
  const zs = door.map((c) => c[0]), ys = door.map((c) => c[1]);
  const [a, b, y] = [Math.min(...zs) + 0.12, Math.max(...zs) - 0.12, (Math.min(...ys) + Math.max(...ys)) / 2];
  build.both([tube([[0.86, y + 0.2, a], [0.86, y - 0.2, b]], 0.035, { sides: 6 }), tube([[0.86, y - 0.2, a], [0.86, y + 0.2, b]], 0.035, { sides: 6 })], sill ?? STEEL);
  return grid;
}

/** The same of a whole truck: its doors are cut right up through its belt, lined, and hinged at their front edges. */
function wholeSides(build, hull, { door, paint, cuts, sheet, behind, lined }) {
  const { whole } = build;
  const grid = gridOf(hull, hull.columns(0.045, 0.06), hull.rows(0.045));
  // Nothing of the side is left over a door: its top corners are drawn up past the belt.
  const top = Math.max(...door.map((c) => c[1]));
  const tall = door.flatMap(([z, y]) => (y > top - 0.06 ? (z > 0 ? [[z, y], [z - 0.01, 2.8]] : [[z + 0.01, 2.8], [z, y]]) : [[z, y]]));
  const doorway = shape(tall);
  const inDoor = (p) => Math.max(doorway(p[2], p[1]), arch(p, 0.06));
  build.inDoor = inDoor;
  const back = behind?.inside ?? (() => 1);
  const skin = (p, s, v) => { let far = Math.max(arch(p), -inDoor(p), -back(p)); for (const c of cuts) far = Math.max(far, -c(p, s, v)); return far; };
  const [body, bodyEdge] = lipped(cut(grid, skin), EDGE);
  build.both(body, paint, { sheet });
  build.both(bodyEdge, soft(paint));
  const own = whole.INSIDE[build.id];
  const lining = matt(own.cloth, 0.95);
  // Lined, but for what stands up behind its cabin: a fin is thinner than its lining is deep.
  build.both(reversed(cut(grid, (p, s, v) => (p[2] < -1 && v > hull.top - lined ? 1 : skin(p, s, v) + 0.004), { lift: -0.052 })), DARK);
  const [leaf, leafEdge] = lipped(cut(grid, grown(inDoor, -LINE)), EDGE);
  build.both(leaf, paint, { to: 'left', sheet });
  build.both(leafEdge, soft(paint), { to: 'left' });
  build.both(reversed(cut(grid, grown(inDoor, -LINE), { lift: -0.05 })), lining, { to: 'left' });
  if (behind) {
    const outside = (p, s, v) => { let far = Math.max(back(p) + LINE, behind.other ? LINE / 2 - p[0] : -1); for (const c of cuts) far = Math.max(far, -c(p, s, v)); return far; };
    const [gate, gateEdge] = lipped(cut(grid, outside), EDGE);
    build.both(gate, paint, { to: 'back', other: behind.other ?? 'back', sheet });
    build.both(gateEdge, soft(paint), { to: 'back', other: behind.other ?? 'back' });
    build.both(reversed(cut(grid, outside, { lift: -0.05 })), DARK, { to: 'back', other: behind.other ?? 'back' });
  }
  // The hinge, just under the skin at the door's front edge; the handle near its back one.
  const zs = door.map((c) => c[0]), ys = door.map((c) => c[1]);
  const [from, to, low, high] = [Math.min(...zs), Math.max(...zs), Math.min(...ys), Math.max(...ys)];
  const at = hull.point(...onSide(hull, to - 0.05, (low + high) / 2));
  build.hinged('left', 'right', { at: [at[0] - 0.02, 0, to - 0.03], axis: [0, 1, 0], angle: (-66 * Math.PI) / 180 });
  const [s, v] = onSide(hull, from + 0.24, high - 0.13), out = hull.normal(s, v);
  const seat = (z, lift) => { const p = hull.point(...onSide(hull, z, high - 0.13)); return p.map((c, k) => c + out[k] * lift); };
  build.both(tube(bent([seat(from + 0.14, -0.01), seat(from + 0.15, 0.035), seat(from + 0.33, 0.035), seat(from + 0.34, -0.01)], 0.02), 0.013, { sides: 8 }), STEEL, { to: 'left' });
  whole.doorInside(build, build.id, { zs, ys, x: hull.point(...onSide(hull, 0, (low + high) / 2))[0] }, LOOKS);
  return grid;
}

/** A line of trim along the side ([z, y] places): on a whole truck in as many lengths as its doors cut it into. */
function trimmed(build, hull, places, how, look3) {
  if (!build.whole) { build.both(strip(hull, places, how), look3); return; }
  const fine = places.flatMap(([z, y], k) => (k === places.length - 1 ? [[z, y]] : steps(0, 1, 0.5).slice(0, -1).map((t) => [lerp(z, places[k + 1][0], t), lerp(y, places[k + 1][1], t)])));
  const far = ([z, y]) => build.inDoor([0, y, z]);
  const meets = (a, b, by) => { let [lo, hi] = [0, 1]; const f = (t) => far([lerp(a[0], b[0], t), lerp(a[1], b[1], t)]) - by; const first = f(0) < 0; for (let k = 0; k < 24; k += 1) { const mid = (lo + hi) / 2; if ((f(mid) < 0) === first) lo = mid; else hi = mid; } return [lerp(a[0], b[0], lo), lerp(a[1], b[1], lo)]; };
  for (const [to, by, sign] of [['body', 0.006, 1], ['left', -LINE - 0.004, -1]]) {
    const on = (p) => sign * (far(p) - by) > 0;
    let run = [];
    fine.forEach((p, k) => {
      const next = fine[k + 1];
      if (on(p)) run.push(p);
      if (next && on(p) !== on(next)) run.push(meets(p, next, by));
      if (run.length > 1 && (!next || (on(p) && !on(next)))) { build.both(strip(hull, run, how), look3, { to }); run = []; }
    });
  }
}

/** The cabin: its frame, its panes, its roof. `panes` places round it `[from, to, low, high]` in metres round and in rails up; `top` its roof's cover. */
function cabin(build, hull, top, { panes, frameLook, roofLook, roofSheet = 'above', sheet = 'none', step = 0.07, rise = 0.3, glass = GLASS, trim = STEEL, r = 0.07, gap = 0.012, doors = 1, behind = null }) {
  if (build.whole) step = 0.04;
  const holes = panes.map(([a, b, low, high]) => (p, s, v) => box(s, v * rise, (a + b) / 2, ((low + high) / 2) * rise, (b - a) / 2, ((high - low) / 2) * rise, r));
  const any = (p, s, v) => { let far = Infinity; for (const h of holes) far = Math.min(far, h(p, s, v)); return far; };
  const grid = gridOf(hull, hull.columns(step), hull.rows(step));
  // On a whole truck a door goes up round its panes (the first `doors` of them), and the back may open.
  let goes = () => ({});
  if (build.whole) goes = wholeCabin(build, hull, grid, { panes, any, holes, frameLook, sheet, rise, r, gap, doors, behind });
  else {
    const shell = lipped(cut(grid, (p, s, v) => -any(p, s, v)), { roll: 0.016, deep: 0.03 });
    build.both(shell[0], frameLook, { sheet });
    build.both(shell[1], soft(frameLook));
    build.both(cut(grid, grown(any, gap), { lift: -0.02 }), glass);
  }
  // A bright line round each pane.
  for (const [n, [a, b, low, high]] of panes.entries()) {
    const [cx, cy, hx, hy] = [(a + b) / 2, ((low + high) / 2) * rise, (b - a) / 2, ((high - low) / 2) * rise];
    const line = [];
    for (const [sx, sy, from] of [[1, 1, 0], [-1, 1, 90], [-1, -1, 180], [1, -1, 270]]) for (const d of [0, 30, 60, 90]) { const t = ((from + d) * Math.PI) / 180; line.push([cx + sx * (hx - r) + r * Math.cos(t), cy + sy * (hy - r) + r * Math.sin(t)]); }
    const path = line.flatMap(([s, y], k) => { const [u, w] = line[(k + 1) % line.length]; const n = Math.max(1, Math.round(Math.hypot(u - s, w - y) / 0.09)); return Array.from({ length: n }, (_, q) => [lerp(s, u, q / n), lerp(y, w, q / n) / rise]); });
    const whole = path.every(([s]) => s > 0.005 && s < hull.round - 0.005);
    // One across the middle is mirrored there: its half ends on the middle line.
    const half = whole ? path : (() => {
      const inside = path.map(([s]) => s <= hull.round && s >= 0), start = inside.findIndex((v, k) => v && !inside[(k - 1 + path.length) % path.length]);
      const mine = path.map((_, k) => path[(start + k) % path.length]).slice(0, inside.filter(Boolean).length);
      const middle = b > hull.round ? hull.round : 0;
      return [[middle, mine[0][1]], ...mine, [middle, mine[mine.length - 1][1]]];
    })();
    build.both(ribbon(hull, half, { half: 0.022, high: 0.018, closed: whole }), trim, goes(n));
  }
  const [zs, xs] = [hull.outline().map((c) => c[1]), hull.outline().map((c) => c[0])];
  const over = gridOf(top, steps(Math.min(...zs), Math.max(...zs), build.whole ? 0.05 : 0.08), steps(Math.min(...xs), Math.max(...xs), build.whole ? 0.05 : 0.08));
  build.add(cut(over, (p) => top.outside(p)), roofLook, { sheet: roofSheet });
  if (build.whole) build.add(reversed(cut(over, (p) => top.outside(p), { lift: -0.035 })), matt(build.whole.INSIDE[build.id].cloth, 0.95));
}

/** A whole truck's cabin: its frame, its lining and its glass, each on what it opens with. Gives where pane `n` is. */
function wholeCabin(build, hull, grid, { panes, any, holes, frameLook, sheet, rise, r, gap, doors, behind }) {
  const [from, to, high] = [Math.min(...panes.slice(0, doors).map((p) => p[0])) - 0.075, Math.max(...panes.slice(0, doors).map((p) => p[1])) + 0.075, (Math.max(...panes.slice(0, doors).map((p) => p[3])) + 0.24) * rise];
  const door = (p, s, v) => box(s, v * rise, (from + to) / 2, (high - 1) / 2, (to - from) / 2, (high + 1) / 2, r + 0.04);
  const back = behind?.inside ?? (() => 1);
  const lining = matt(build.whole.INSIDE[build.id].cloth, 0.95);
  const leaves = [
    [{}, (p, s, v) => Math.max(-door(p, s, v), -back(p))],
    [{ to: 'left' }, (p, s, v) => door(p, s, v) + LINE],
    ...(behind ? [[{ to: 'back', other: behind.other ?? 'back' }, (p) => Math.max(back(p) + LINE, behind.other ? LINE / 2 - p[0] : -1)]] : []),
  ];
  const mine = panes.map(([a, b, low, up], n) => (n < doors ? 1 : behind && back(hull.point((a + b) / 2, (low + up) / 2)) < 0 ? 2 : 0));
  leaves.forEach(([where, outside], k) => {
    const [shell, edge] = lipped(cut(grid, (p, s, v) => Math.max(-any(p, s, v), outside(p, s, v))), { roll: 0.009, deep: 0.03, steps: 3 });
    build.both(shell, frameLook, { ...where, sheet });
    build.both(edge, soft(frameLook), where);
    build.both(reversed(cut(grid, (p, s, v) => Math.max(-any(p, s, v) - 0.006, outside(p, s, v)), { lift: -0.034 })), lining, where);
    const its = holes.filter((_, n) => mine[n] === k);
    if (its.length) build.both(cut(grid, (p, s, v) => { let far = Infinity; for (const h of its) far = Math.min(far, h(p, s, v)); return far - gap; }, { lift: -0.018 }), PANE, where);
  });
  return (n) => leaves[mine[n]][0];
}

/** A cover's part between `from` and `to` along it: the bonnet, or what lies behind the cabin. */
function covered(cover, from, to, { gap = 0, holes = null, step = from > 0 ? 0.05 : 0.09, wide = 1.02 } = {}) {
  const grid = gridOf(cover, steps(from, to, step), steps(-wide, wide, step));
  return cut(grid, (p) => { const far = Math.max(cover.outside(p) + gap, from + gap - p[2], p[2] - to + gap); return holes ? Math.max(far, -holes(p)) : far; });
}

/** The race's bonnet: from under the windscreen to the nose, dark in the line round it. */
function bonnet(build, lid, paint, { from, holes = null }) {
  const hood = lipped(covered(lid, from, 2.7, { gap: 0.04, holes }), { roll: 0.014, deep: 0.05 });
  build.add(hood[0], paint, { to: 'bonnet', sheet: 'above' });
  build.add(hood[1], soft(paint), { to: 'bonnet' });
  build.add(under(lid, 0.5), DARK, { to: 'bonnet' });
}

/** Its dark underside, seen in the line round it. */
const under = (cover, from) => cut(gridOf(cover, steps(from, 2.7, 0.11), steps(-1.02, 1.02, 0.11)), (p) => cover.outside(p) + 0.004, { lift: -0.045 });

/**
 * What lies on top of a whole truck: the deck round the cabin; the bonnet
 * from `cowl` on, lined, in one or in `halves` that open to the sides; the
 * channel it lies in; and `lids` further back, each `{ inside, at }`, `at`
 * where it is hinged.
 */
function decks(build, lid, house, { paint, cowl, vents = null, holes = [], lids = [], halves = null, sheet = 'above' }) {
  const room = shape(house.outline(0));
  // Over a door, what lies between the cabin and the side goes with the door.
  const over = (p, by = 0) => Math.max(build.inDoor([0, 2.45, p[2]]) + by, 0.4 - Math.abs(p[0]));
  const open = [(p) => room(p[0], p[2]) + 0.06, over, ...holes, ...lids.map((one) => one.inside)];
  const any = (p) => Math.min(...open.map((f) => f(p)));
  const deck = covered(lid, -2.7, cowl, { holes: any, step: 0.04 });
  build.add(deck, paint, { sheet });
  const ledge = cut(gridOf(lid, steps(-1, 1.1, 0.04), steps(0.5, 1.02, 0.02)), (p) => Math.max(lid.outside(p), over(p, LINE), -room(p[0], p[2]) - 0.03));
  if (ledge.index.length) build.both(ledge, paint, { to: 'left', sheet });
  build.add(rolled(edged(deck, (p) => lid.outside(p) < -0.012), { ...EDGE, even: true }), soft(paint));
  const all = gridOf(lid, steps(-2.7, 2.7, 0.045), steps(-1.02, 1.02, 0.045));
  build.add(reversed(cut(all, (p) => Math.max(lid.outside(p) + 0.01, p[2] - cowl, -any(p)), { lift: -0.045 })), DARK);
  // The channel round the bay, for the bonnet to lie on.
  build.add(cut(all, (p) => Math.max(lid.outside(p) + 0.002, -lid.outside(p) - 0.075, cowl - p[2]), { lift: -0.045 }), soft(paint));
  build.add(reversed(cut(all, (p) => Math.max(lid.outside(p) + 0.002, -lid.outside(p) - 0.075, cowl - p[2]), { lift: -0.05 })), DARK);
  const fine = gridOf(lid, steps(cowl, 2.7, 0.03), steps(-1.02, 1.02, 0.03));
  const hood = (p) => Math.max(lid.outside(p) + 0.022, cowl + 0.022 - p[2], vents ? -vents(p) : -1);
  const leaf = (outside, to, ground, how = paint) => {
    const [skin, edge] = lipped(cut(ground, outside), EDGE);
    build.add(skin, how, { to, sheet });
    build.add(edge, soft(how), { to });
    build.add(reversed(cut(ground, outside, { lift: -0.04 })), soft(how), { to });
    // A frame pressed into its underside.
    build.add(reversed(cut(ground, (p) => Math.max(outside(p) + 0.09, -outside(p) - 0.15), { lift: -0.052 })), soft(how), { to });
  };
  const back = [0, lid.high(0, cowl) - 0.03, cowl + 0.02];
  if (halves) {
    leaf((p) => Math.max(hood(p), 0.03 - p[0]), 'bonnet', fine);
    leaf((p) => Math.max(hood(p), 0.03 + p[0]), 'bonnet2', fine);
    // Each on its outer edge, which draws in towards the nose: what stands in the middle (a spout) is cleared.
    const [a, b] = halves.map(([x, z]) => [x, lid.high(x, z) - 0.02, z]);
    build.hinges.bonnet = { at: a, axis: unit(b.map((v, k) => v - a[k])), angle: (-98 * Math.PI) / 180 };
    build.hinges.bonnet2 = { at: [-a[0], a[1], a[2]], axis: unit([a[0] - b[0], b[1] - a[1], b[2] - a[2]]), angle: (98 * Math.PI) / 180 };
  } else {
    leaf(hood, 'bonnet', fine);
    build.hinges.bonnet = { at: back, axis: [1, 0, 0], angle: (-54 * Math.PI) / 180 };
  }
  for (const { inside, at, angle } of lids) {
    leaf((p) => Math.max(lid.outside(p) + 0.022, inside(p) + LINE), 'back', gridOf(lid, steps(-2.6, -1.2, 0.03), steps(-1.02, 1.02, 0.03)));
    build.hinges.back = { at: [0, lid.high(0, at) - 0.03, at], axis: [1, 0, 0], angle };
  }
}

const mark = (x, y, high) => { const k = high / 150; return Math.min(box(Math.abs(x), y, 36 * k, 0, 16 * k, 75 * k, 0.002), box(x, y, 0, -59 * k, 52 * k, 16 * k, 0.002)); };

// ------------------------------------------------------------------ Quarter Ton

/** QUAR's own: a pickup in violet chrome, a line of light across its nose with the mark in it. */
function quar(whole) {
  const build = new Build(whole);
  build.id = 'quar';
  const violet = candy(0x9a5cff);
  const white = gloss(0xf3f1fb);
  const lid = new Cover((x, z) => {
    const across = Math.abs(x);
    const hood = spline([[0.3, 2.545], [1.1, 2.53], [1.8, 2.47], [2.3, 2.375], [2.7, 2.24]])(z) - 0.1 * across ** 2.2 + 0.055 * smooth(0.5, 0.42, across + 0.05 * (z - 1)) * smooth(2.5, 2.0, z);
    const bed = 2.5 + 0.05 * smooth(-1.9, -2.5, z);
    return lerp(bed, hood, smooth(-0.3, 0.35, z));
  });
  const swell = (deep) => (z) => deep * (Math.exp(-(((Math.abs(z) - AXLE.z) / 0.62) ** 2)));
  const hull = new Hull({
    plan: { half: 0.93, front: [1.85, 2.6, 3.4], rear: [2.05, 2.56, 4.2] },
    rails: [
      { half: 0.76, front: [1.7, 2.4], rear: [1.9, 2.42], high: 1.5 },
      { half: 0.9, front: [1.82, 2.52], rear: [2.0, 2.5], high: 1.48, sharp: 0.8 },
      { half: 0.95, front: [1.86, 2.6], rear: [2.05, 2.55], high: 1.64, bulge: swell(0.07) },
      { half: 0.95, front: [1.86, 2.64], rear: [2.05, 2.56], high: 1.95, bulge: swell(0.14) },
      { half: 0.975, front: [1.84, 2.6], rear: [2.05, 2.58], high: [[-2.6, 2.3], [-1.2, 2.25], [0, 2.2], [1.6, 2.18], [2.6, 2.2]], bulge: swell(0.12), sharp: 0.85 },
      { half: 0.93, front: [1.8, 2.54], rear: [2.03, 2.56], high: [[-2.6, 2.46], [-1.2, 2.41], [0, 2.4], [1.6, 2.36], [2.6, 2.3]], bulge: swell(0.07) },
      { half: 0.85, front: [1.74, 2.44], rear: [2.0, 2.52], on: lid.high, bulge: swell(0.03) },
    ],
  });
  lid.round(hull);
  // The nose: a band of black glass, the line of light in it.
  const nose = (p) => (p[2] < 1.7 ? 1 : box(p[0], p[1], 0, 2.07, 0.84, 0.17, 0.09));
  // Its tailgate, as wide as the bed.
  const gate = (p) => (p[2] > -2 ? 1 : box(p[0], p[1], 0, 2.4, 0.7, 0.72, 0.03));
  const grid = sides(build, hull, { door: [[-0.7, 1.44], [0.72, 1.44], [0.84, 2.0], [0.7, 2.34], [-0.62, 2.34], [-0.82, 2.0]], paint: violet, cuts: [nose], sill: metal(0xcfc6ff), behind: whole && { inside: gate } });
  build.both(cut(grid, grown(nose, 0.012), { lift: -0.03 }), GLASS);
  const beam = (p) => (p[2] < 1.7 ? 1 : Math.min(Math.max(box(Math.abs(p[0]), p[1], 0.51, 2.07, 0.29, 0.026, 0.02)), mark(p[0], p[1] - 2.07, 0.25)));
  const lampGrid = gridOf(hull, hull.columns(0.02, 0.4, hull.round - 1.35), hull.rows(0.02, 3, 4.9));
  build.both(cut(lampGrid, beam, { lift: -0.012 }), lamp(0xf1e8ff, 2.6));
  // The tail: a line of red as wide as it is.
  const tail = (p) => (p[2] > -2 ? 1 : box(p[0], p[1], 0, 2.16, 0.82, 0.045, 0.04));
  const tailGrid = gridOf(hull, hull.columns(0.03, 0.4, 0, 1.2), hull.rows(0.025, 3, 5));
  if (whole) {
    build.both(cut(tailGrid, (p) => Math.max(tail(p), gate(p) + LINE + 0.006), { lift: 0.012 }), lamp(0xff2b4a, 1.8), { to: 'back' });
    build.both(cut(tailGrid, (p) => Math.max(tail(p), 0.006 - gate(p)), { lift: 0.012 }), lamp(0xff2b4a, 1.8));
  } else build.both(cut(tailGrid, tail, { lift: 0.012 }), lamp(0xff2b4a, 1.8));
  build.both(lips(hull, { half: 0.055, high: 0.045 }), BLACK);
  build.both(liners(0.93), DARK);
  trimmed(build, hull, steps(-0.72, 0.76, 0.12).map((z) => [z, 1.55]), { half: 0.035, high: 0.03 }, metal(0xe8e2ff, 0.1));

  // The bonnet, with two vents.
  const vents = (p) => Math.min(...[1.36, 1.5, 1.64].map((z) => box(Math.abs(p[0]) - 0.1 * (p[2] - z), p[2], 0.31, z, 0.13, 0.036, 0.03)));
  if (!whole) bonnet(build, lid, violet, { from: 0.5, holes: vents });
  // The bed: open, with two bottles of nitro and a cage.
  const well = (p) => box(p[0], p[2], 0, -1.6, 0.72, 0.84, 0.1);
  if (!whole) {
    const rim = covered(lid, -2.7, 0.7, { holes: well });
    build.add(rim, violet, { sheet: 'above' });
    build.add(rolled(rim, { roll: 0.03, deep: 0.5, steps: 2 }), BLACK);
  }
  build.add([placed(block(1.5, 0.06, 1.74, 0.01), { at: [0, 1.98, -1.6] })], matt(0x17151f, 0.6));
  build.add(steps(-0.6, 0.6, 0.2).map((x) => placed(block(0.05, 0.03, 1.62, 0.01), { at: [x, 2.02, -1.6] })), metal(0x55505f, 0.35));
  for (const x of [0.36, -0.36]) {
    const seat = { at: [x, 2.2, -2.2], ...along([0, 0, 1]) };
    build.add(placed(lathe([[0, 0], [0.14, 0.02], [0.17, 0.09], [0.17, 0.86], [0.13, 0.98], [0.05, 1.04], [0.05, 1.12], [0, 1.12]], { sides: 18 }), seat), candy(0x2de2c0));
    build.add([0.2, 0.7].map((z) => placed(lathe([[0.172, 0], [0.185, 0], [0.185, 0.05], [0.172, 0.05]], { sides: 18 }), { ...seat, at: [x, 2.2, -2.2 + z] })), STEEL);
  }
  const bar = metal(0xe9e4ff, 0.1);
  build.both([
    tube(bent([[0.78, 2.44, -0.78], [0.7, 2.98, -0.86], [0.66, 2.9, -1.3], [0.74, 2.5, -2.3]], 0.16), 0.045),
    tube([[0.69, 2.9, -1.05], [0, 2.5, -1.95]], 0.032, { sides: 6 }),
  ], bar);
  build.add([tube(bent([[-0.7, 2.96, -0.88], [-0.6, 3.0, -0.88], [0.6, 3.0, -0.88], [0.7, 2.96, -0.88]], 0.1), 0.045), tube([[-0.66, 2.88, -1.36], [0.66, 2.88, -1.36]], 0.036, { sides: 6 })], bar);

  // The cabin.
  const top = new Cover((x, z) => 3.13 - 0.07 * (x / 0.6) ** 2 - 0.09 * ((z + 0.12) / 0.55) ** 2);
  const house = new Hull({
    plan: { half: 0.84, front: [0.55, 1.1, 3], rear: [0.42, 0.72, 4] },
    rails: [
      { half: 0.87, front: [0.55, 1.16], rear: [0.42, 0.74], on: (x, z) => lid.high(x, z) - 0.03 },
      { half: 0.83, front: [0.42, 0.98], rear: [0.42, 0.73], high: 2.72 },
      { half: 0.71, front: [0.16, 0.56], rear: [0.4, 0.67], high: 3.0 },
      { half: 0.62, front: [0.08, 0.42], rear: [0.36, 0.6], on: top.high },
      { half: 0.5, front: [0.0, 0.28], rear: [0.3, 0.5], on: top.high },
    ],
  });
  top.round(house);
  const [a, b] = [house.at(-0.5, 1), house.at(0.5, 1)];
  cabin(build, house, top, { panes: [[a, b, 0.42, 1.78], [b + 0.12, 2 * house.round - b - 0.12, 0.32, 1.84], [-a + 0.2, a - 0.2, 0.55, 1.7]], frameLook: violet, roofLook: violet });
  if (whole) {
    decks(build, lid, house, { paint: violet, cowl: whole.INSIDE.quar.cowl, vents, holes: [well, (p) => (p[2] > -2.36 ? 1 : Math.abs(p[0]) - 0.7)] });
    whole.bedInside(build, LOOKS);
    build.hinges.back = { at: [0, 1.7, -2.5], axis: [1, 0, 0], angle: (-86 * Math.PI) / 180 };
  }
  // Five lamps over the screen.
  build.add(tube([[-0.56, 3.13, 0.3], [0.56, 3.13, 0.3]], 0.03, { sides: 6 }), BLACK);
  for (const x of [-0.44, -0.22, 0, 0.22, 0.44]) {
    const seat = { at: [x, 3.2, 0.28], ...along([0, 0.08, 1]) };
    build.add(placed(lathe([[0, -0.1], [0.07, -0.08], [0.1, 0], [0.105, 0.05], [0.085, 0.05]], { sides: 14 }), seat), BLACK);
    build.add(placed(lathe([[0.088, 0.045], [0.05, 0.06], [0, 0.065]], { sides: 14 }), seat), lamp(0xfffaf0, 2.2));
  }
  // The wing at the back: what comes off last.
  const blade = plate([[-0.3, 0], [-0.1, 0.05], [0.14, 0.055], [0.26, 0.03], [0.3, 0], [0.1, -0.012]], 1.9, 0.008);
  build.add(placed(blade, { at: [0.95, 3.12, -2.2], x: [0, 0.2, 0.98], y: [0, 0.98, -0.2], z: [-1, 0, 0] }), violet, { to: 'topper', sheet: 'above' });
  build.both([
    placed(plate([[-0.34, -0.16], [0.3, -0.1], [0.36, 0.1], [-0.36, 0.16]], 0.03, 0.006), { at: [0.93, 3.12, -2.2], x: [0, 0, 1], y: [0, 1, 0], z: [1, 0, 0] }),
  ], white, { to: 'topper' });
  build.both([placed(plate([[-0.1, -0.44], [0.06, -0.44], [0.16, 0.66], [0.0, 0.66]], 0.035, 0.006), { at: [0.5, 2.46, -2.3], x: [0, 0, 1], y: [0, 1, 0], z: [1, 0, 0] })], BLACK, { to: 'topper' });

  // The bars before its nose.
  build.add([
    tube(bent([[-0.72, 1.42, 2.3], [-0.72, 1.4, 2.72], [-0.52, 1.72, 2.78], [0.52, 1.72, 2.78], [0.72, 1.4, 2.72], [0.72, 1.42, 2.3]], 0.16), 0.055),
    tube([[-0.68, 1.42, 2.72], [0.68, 1.42, 2.72]], 0.045),
    ...[-0.28, 0.28].map((x) => tube([[x, 1.42, 2.72], [x, 1.72, 2.78]], 0.035, { sides: 6 })),
  ], bar, { to: 'bumper' });
  build.add(placed(plate([[-0.6, -0.12], [0.6, -0.12], [0.7, 0.12], [-0.7, 0.12]], 0.05, 0.01), { at: [0, 1.5, 2.66], x: [1, 0, 0], y: [0, 1, 0.1], z: [0, -0.1, 1] }), white, { to: 'bumper' });
  build.add(tube(bent([[-0.6, 1.55, -2.35], [-0.6, 1.5, -2.62], [0.6, 1.5, -2.62], [0.6, 1.55, -2.35]], 0.1), 0.05), bar);
  frame(build, metal(0xe9e4ff, 0.12));
  engine(build, { covers: violet });
  whole?.fit(build, 'quar', { y: 1.98, z: 1.55, blower: true }, LOOKS);
  build.both([tube(bent([[0.6, 1.62, 1.2], [0.8, 1.42, 0.7], [0.86, 1.4, -0.6]], 0.15), 0.06), tube([[0.86, 1.4, -0.6], [0.92, 1.4, -0.78]], [0.075, 0.09], { sides: 10 })], STEEL);
  return build.done();
}

// ------------------------------------------------------------------ Big Dill

/** A pickle maker's van, round as a jar, and what it sells on its roof, not pleased. */
function dill(whole) {
  const build = new Build(whole);
  build.id = 'dill';
  const green = candy(0x4fd23c);
  const cream = gloss(0xf6edc8);
  const lid = new Cover((x, z) => {
    const hood = spline([[0.6, 2.62], [1.2, 2.6], [1.7, 2.5], [2.1, 2.34], [2.4, 2.12], [2.6, 1.9]])(z) - 0.15 * Math.abs(x) ** 2.3;
    return lerp(2.44, hood, smooth(0.0, 0.7, z));
  });
  const swell = (deep) => (z) => deep * (Math.exp(-(((Math.abs(z) - AXLE.z) / 0.66) ** 2)));
  const hull = new Hull({
    plan: { half: 0.95, front: [1.4, 2.5, 2.5], rear: [1.95, 2.5, 3.6] },
    rails: [
      { half: 0.78, front: [1.3, 2.28], rear: [1.85, 2.34], high: 1.5 },
      { half: 0.92, front: [1.4, 2.42], rear: [1.92, 2.45], high: 1.48, sharp: 0.6 },
      { half: 0.97, front: [1.42, 2.52], rear: [1.95, 2.5], high: 1.64, bulge: swell(0.07) },
      { half: 0.98, front: [1.42, 2.56], rear: [1.95, 2.52], high: 1.92, bulge: swell(0.14) },
      { half: 0.985, front: [1.36, 2.5], rear: [1.95, 2.52], high: [[-2.5, 2.24], [0, 2.22], [1.6, 2.22], [2.5, 2.14]], bulge: swell(0.1) },
      { half: 0.95, front: [1.26, 2.36], rear: [1.95, 2.5], high: [[-2.5, 2.4], [0, 2.4], [1.6, 2.38], [2.4, 2.26]], bulge: swell(0.04) },
      { half: 0.88, front: [1.16, 2.2], rear: [1.92, 2.46], on: lid.high },
    ],
  });
  lid.round(hull);
  const [lx, ly] = [0.6, 2.12];
  // Its teeth.
  const jaw = (p) => (p[2] < 1.4 ? 1 : box(p[0], p[1] - 0.16 * p[0] * p[0], 0, 1.78, 0.62, 0.115, 0.1));
  // Its two doors at the back, each as wide as half the shop.
  const shop = (p) => (p[2] > -1.8 ? 1 : box(p[0], p[1], 0, 2.32, 0.64, 0.7, 0.06));
  const hole = whole && { inside: shop, other: 'back2' };
  const grid = sides(build, hull, { door: [[-0.3, 1.44], [0.72, 1.44], [0.86, 2.0], [0.8, 2.36], [-0.34, 2.36]], paint: green, cuts: [jaw], behind: hole });
  build.both(cut(grid, grown(jaw, 0.01), { lift: -0.09 }), DARK);
  build.both(cut(gridOf(hull, hull.columns(0.028, 0.4, hull.round - 1.1), hull.rows(0.026, 2, 4)), (p) => {
    const y = p[1] - 0.16 * p[0] * p[0] - 1.78;
    const tooth = ((Math.abs(p[0]) / 0.155) % 1) - 0.5;
    return Math.max(jaw(p) + 0.03, Math.abs(tooth) * 0.155 - 0.064, 0.012 - Math.abs(y));
  }, { lift: -0.04 }), cream);
  const eyeAt = (() => { let [lo, hi] = [hull.round - 1.6, hull.round]; for (let k = 0; k < 40; k += 1) { const mid = (lo + hi) / 2; if (hull.point(mid, 4)[0] > lx) lo = mid; else hi = mid; } let [a, b] = [2, 6]; for (let k = 0; k < 40; k += 1) { const mid = (a + b) / 2; if (hull.point(lo, mid)[1] < ly) a = mid; else b = mid; } return [lo, a]; })();
  const front = hull.normal(...eyeAt), eyes = hull.point(...eyeAt);
  const look3 = unit([front[0] * 0.55, front[1] * 0.4, front[2]]);
  build.both(placed(ball(0.225, { sides: 20, rings: 12 }), { at: eyes.map((v, k) => v - look3[k] * 0.14) }), green);
  roundLamp(build, eyes.map((v, k) => v + look3[k] * 0.06), look3, 0.19, { deep: 0.1 });
  // The lids over its lamps, drawn down to the middle: the grudge.
  const seat = along(look3);
  const brow = lathe(Array.from({ length: 7 }, (_, k) => { const t = (k / 6) * (Math.PI / 2); return [0.255 * Math.cos(t), 0.17 * Math.sin(t)]; }), { sides: 22 });
  const slope = { index: [], position: brow.position, normal: brow.normal };
  for (let k = 0; k < brow.index.length; k += 3) {
    const y = (q) => brow.position[brow.index[k + q] * 3 + 2], x = (q) => brow.position[brow.index[k + q] * 3];
    if ([0, 1, 2].every((q) => -y(q) + 0.42 * x(q) > 0.02)) slope.index.push(brow.index[k], brow.index[k + 1], brow.index[k + 2]);
  }
  build.both(placed(slope, { at: eyes.map((v, k) => v + look3[k] * 0.07), ...seat }), green);
  build.both(lips(hull, { half: 0.06, high: 0.05 }), cream);
  build.both(liners(0.95), DARK);
  trimmed(build, hull, steps(-2.42, 1.4, 0.16).map((z) => [z, 2.3]), { half: 0.03, high: 0.03 }, STEEL);
  const tail = (p) => (p[2] > -1.9 ? 1 : box(p[0], p[1], 0.74, 2.0, 0.08, 0.17, 0.08));
  build.both(cut(gridOf(hull, hull.columns(0.03, 0.4, 0, 1.1), hull.rows(0.03, 2, 5)), tail, { lift: 0.02 }), lamp(0xff3a2e, 1.6));

  if (!whole) bonnet(build, lid, green, { from: 0.62 });

  // The van behind: cream, a jar's shoulders.
  const top = new Cover((x, z) => 3.3 - 0.075 * (x / 0.7) ** 2 - 0.11 * ((z + 0.72) / 1.45) ** 4);
  const house = new Hull({
    plan: { half: 0.9, front: [0.75, 1.5, 2.8], rear: [1.95, 2.45, 3.4] },
    rails: [
      { half: 0.89, front: [0.72, 1.52], rear: [1.95, 2.46], on: (x, z) => lid.high(x, z) - 0.03 },
      { half: 0.93, front: [0.7, 1.4], rear: [1.95, 2.48], high: 2.72 },
      { half: 0.89, front: [0.5, 1.12], rear: [1.92, 2.42], high: 3.06 },
      { half: 0.78, front: [0.36, 0.92], rear: [1.82, 2.28], on: top.high },
      { half: 0.62, front: [0.2, 0.7], rear: [1.66, 2.08], on: top.high },
    ],
  });
  top.round(house);
  const [a, b] = [house.at(-0.2, 1), house.at(0.68, 1)];
  cabin(build, house, top, { panes: [[a, b, 0.42, 1.66], [b + 0.13, 2 * house.round - b - 0.13, 0.42, 1.76], [0.1, 0.5, 0.6, 1.6]], frameLook: cream, roofLook: cream, sheet: 'side', rise: 0.33, behind: hole });
  if (whole) {
    decks(build, lid, house, { paint: green, cowl: whole.INSIDE.dill.cowl, holes: [(p) => Math.max(shop([p[0], 2.3, p[2]]), -1)] });
    build.hinged('back', 'back2', { at: [0.64, 0, -2.47], axis: [0, 1, 0], angle: (-112 * Math.PI) / 180 });
    build.both(tube(bent([[0.07, 2.3, -2.5], [0.07, 2.3, -2.55], [0.07, 2.1, -2.55], [0.07, 2.1, -2.5]], 0.02), 0.013, { sides: 8 }), STEEL, { to: 'back', other: 'back2' });
  }
  // A rail round the roof.
  build.add(tube(house.outline(4, 14).slice(0, -1).filter((c, k, list) => k === 0 || Math.hypot(c[0] - list[k - 1][0], c[1] - list[k - 1][1]) > 0.02).map(([x, z]) => [x * 1.05, 3.4, z]), 0.026, { sides: 6, closed: true }), STEEL);
  build.both(steps(-2.0, 0.4, 0.6).map((z) => tube([[0.62, 3.2, z], [0.65, 3.4, z]], 0.022, { sides: 6 })), STEEL);

  // The pickle: bent, warty, cross.
  const skin = candy(0x4fae22);
  // Closer together towards its ends, which are round.
  const ends = steps(-1, 1, 0.1).map((t) => Math.sin((t * Math.PI) / 2));
  const spine = ends.map((t) => [0.0, 3.72 + 0.16 * t * t, -0.85 + 1.02 * t]);
  const thick = ends.map((t) => 0.36 * Math.sqrt(Math.max(0, 1 - Math.abs(t) ** 2.7)) + 0.002);
  build.add(tube(spine, thick, { sides: 18, ends: false }), skin, { to: 'topper' });
  let seed = 11;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const warts = [];
  for (let k = 0; k < 34; k += 1) {
    const t = -0.9 + 1.7 * ((k + 0.5) / 34), turn = k * 2.399 + random() * 0.5;
    const r = 0.36 * Math.sqrt(1 - Math.abs(t) ** 2.7);
    const out = [Math.cos(turn), Math.sin(turn), 0];
    if (t > 0.55 && Math.sin(turn) > -0.2) continue;
    warts.push(placed(ball(0.042 + 0.02 * random(), { sides: 7, rings: 4 }), { at: [out[0] * r, 3.72 + 0.16 * t * t + out[1] * r, -0.85 + 1.02 * t] }));
  }
  build.add(warts, candy(0x7fd13a), { to: 'topper' });
  build.both([placed(ball(0.115, { sides: 14, rings: 9 }), { at: [0.135, 3.98, -0.13] })], gloss(0xffffff), { to: 'topper' });
  build.both([placed(ball(0.055, { sides: 10, rings: 6 }), { at: [0.12, 3.985, -0.04] })], BLACK, { to: 'topper' });
  build.both([placed(block(0.27, 0.075, 0.13, 0.03), { at: [0.15, 4.08, -0.08], ...along([-0.42, 0.9, 0.12], [0, 0, 1]) })], candy(0x1f6d1a), { to: 'topper' });
  build.add(tube(bent([[-0.16, 3.72, 0.14], [-0.08, 3.79, 0.19], [0.08, 3.79, 0.19], [0.16, 3.72, 0.14]], 0.06), 0.02, { sides: 6 }), DARK, { to: 'topper' });
  build.add([placed(block(0.7, 0.1, 0.1, 0.03), { at: [0, 3.36, -0.4] }), placed(block(0.7, 0.1, 0.1, 0.03), { at: [0, 3.36, -1.3] })], STEEL, { to: 'topper' });

  build.add([
    tube(bent([[-0.8, 1.5, 2.0], [-0.74, 1.42, 2.42], [-0.3, 1.36, 2.68], [0.3, 1.36, 2.68], [0.74, 1.42, 2.42], [0.8, 1.5, 2.0]], 0.3), 0.075, { sides: 10 }),
  ], STEEL, { to: 'bumper' });
  build.both([placed(ball(0.12, { sides: 12, rings: 8 }), { at: [0.3, 1.38, 2.68], size: [0.7, 1.1, 1] })], STEEL, { to: 'bumper' });
  build.add(tube(bent([[-0.7, 1.52, -2.3], [-0.7, 1.46, -2.58], [0.7, 1.46, -2.58], [0.7, 1.52, -2.3]], 0.12), 0.06), STEEL);
  frame(build, gloss(0xf2c230));
  // (Whole, its bonnet is short and low: the engine sits further forward.)
  const sits = whole ? { y: 1.68, z: 1.96 } : { y: 1.82 };
  engine(build, { covers: gloss(0xf2c230), ...sits });
  whole?.fit(build, 'dill', { ...sits, blower: true }, LOOKS);
  // Two stacks behind the cabin's corners.
  build.both([tube(bent([[0.6, 1.62, 1.0], [0.92, 1.5, 0.6], [0.97, 1.5, 0.1]], 0.12), 0.055), tube([[0.97, 1.5, 0.1], [1.0, 1.5, -0.1]], [0.07, 0.085], { sides: 10 })], STEEL);
  return build.done();
}

// ------------------------------------------------------------------ Granny Smash

/** A saloon in pink chrome with fins, spectacles on its lamps, and a bun with two needles through it. */
function granny(whole) {
  const build = new Build(whole);
  build.id = 'granny';
  const pink = candy(0xff76b4);
  const pearl = gloss(0xfff6ee);
  const lid = new Cover((x, z) => {
    const across = Math.abs(x);
    const hood = spline([[0.3, 2.58], [1.0, 2.58], [1.6, 2.52], [2.1, 2.36], [2.4, 2.16], [2.6, 1.96]])(z) - 0.17 * across ** 2.2 + 0.03 * smooth(0.1, 0.02, across) * smooth(2.5, 2.2, z);
    const boot = spline([[-2.7, 2.12], [-2.4, 2.26], [-1.9, 2.42], [-1.4, 2.5], [-0.6, 2.54]])(z) - 0.13 * across ** 2.2;
    return lerp(boot, hood, smooth(-0.3, 0.3, z));
  });
  const swell = (deep) => (z) => deep * (Math.exp(-(((Math.abs(z) - AXLE.z) / 0.66) ** 2)));
  // Her fins rise at the corners alone: the tail between them is low.
  const rise = spline([[-2.66, 2.78], [-2.3, 2.66], [-1.7, 2.49], [-0.9, 2.39], [0, 2.37], [1.6, 2.38], [2.4, 2.24]]);
  const fin = (z, x) => lerp(rise(z), 2.3, smooth(-1.9, -2.5, z) * smooth(0.86, 0.56, Math.abs(x)));
  const hull = new Hull({
    plan: { half: 0.94, front: [1.4, 2.55, 2.6], rear: [1.55, 2.62, 2.8] },
    rails: [
      { half: 0.78, front: [1.3, 2.34], rear: [1.45, 2.4], high: 1.5 },
      { half: 0.91, front: [1.38, 2.48], rear: [1.52, 2.54], high: 1.48, sharp: 0.6 },
      { half: 0.965, front: [1.42, 2.58], rear: [1.55, 2.62], high: 1.66, bulge: swell(0.07) },
      { half: 0.975, front: [1.42, 2.6], rear: [1.55, 2.64], high: 1.94, bulge: swell(0.13) },
      { half: 0.96, front: [1.38, 2.52], rear: [1.55, 2.62], high: [[-2.6, 2.3], [-1.8, 2.24], [0, 2.18], [1.6, 2.2], [2.5, 2.12]], bulge: swell(0.1) },
      { half: [[-2.6, 0.99], [-1.8, 0.97], [-0.8, 0.93], [2.5, 0.93]], front: [1.3, 2.38], rear: [1.55, 2.66], high: fin, bulge: swell(0.04), sharp: (z) => smooth(-1.1, -1.9, z) },
      { half: [[-2.6, 0.72], [-1.8, 0.78], [-0.8, 0.86], [2.5, 0.85]], front: [1.18, 2.2], rear: [1.45, 2.44], on: lid.high },
    ],
  });
  lid.round(hull);
  const [lx, ly] = [0.55, 2.12];
  // A smile for a grille.
  const smile = (p) => { if (p[2] < 1.4) return 1; const y = p[1] - 1.74 - 0.34 * p[0] * p[0]; return box(p[0], y, 0, 0, 0.56, 0.085 - 0.06 * (p[0] / 0.56) ** 2, 0.02); };
  const grid = sides(build, hull, { door: [[-0.66, 1.44], [0.7, 1.44], [0.84, 2.0], [0.74, 2.33], [-0.62, 2.33], [-0.8, 2.0]], paint: pink, cuts: [smile], lined: 2.5 });
  build.both(cut(grid, grown(smile, 0.008), { lift: -0.07 }), DARK);
  build.both(cut(gridOf(hull, hull.columns(0.022, 0.4, hull.round - 1.0), hull.rows(0.022, 2, 4)), (p) => Math.max(smile(p) + 0.012, 0.024 - Math.abs(((p[0] / 0.085) % 1) - 0.5) * 0.085), { lift: -0.03 }), STEEL);
  const find = (x, y) => { let [lo, hi] = [hull.round - 1.7, hull.round]; for (let k = 0; k < 40; k += 1) { const mid = (lo + hi) / 2; if (hull.point(mid, 4)[0] > x) lo = mid; else hi = mid; } let [a, b] = [1.5, 6]; for (let k = 0; k < 40; k += 1) { const mid = (a + b) / 2; if (hull.point(lo, mid)[1] < y) a = mid; else b = mid; } return [lo, a]; };
  build.both(ribbon(hull, steps(0, 0.6, 0.075).map((x) => find(x, 1.74 + 0.34 * x * x + 0.105 - 0.06 * (x / 0.56) ** 2)), { half: 0.026, high: 0.035 }), STEEL);
  build.both(ribbon(hull, steps(0, 0.6, 0.075).map((x) => find(x, 1.74 + 0.34 * x * x - 0.105 + 0.06 * (x / 0.56) ** 2)), { half: 0.026, high: 0.035 }), STEEL);
  const eyeAt = find(lx, ly), front = hull.normal(...eyeAt), eyes = hull.point(...eyeAt);
  const way = unit([front[0] * 0.4, front[1] * 0.3, front[2]]);
  build.both(placed(ball(0.2, { sides: 20, rings: 12 }), { at: eyes.map((v, k) => v - way[k] * 0.13) }), pink);
  roundLamp(build, eyes.map((v, k) => v + way[k] * 0.06), way, 0.17, { deep: 0.1, ringLook: pearl });
  // Her spectacles.
  const seat = along(way), before = eyes.map((v, k) => v + way[k] * 0.16);
  build.both(placed(ring(0.27, 0.028, { sides: 28 }), { at: before, ...seat }), metal(0xffd98a, 0.1));
  const inner = [before[0] - 0.265, before[1] + 0.03, before[2] + 0.06];
  build.add(tube(bent([[inner[0], inner[1], inner[2]], [inner[0] * 0.6, inner[1] + 0.09, inner[2] + 0.05], [-inner[0] * 0.6, inner[1] + 0.09, inner[2] + 0.05], [-inner[0], inner[1], inner[2]]], 0.12), 0.026, { sides: 7 }), metal(0xffd98a, 0.1));
  const temple = onSide(hull, 1.55, 2.3), hinge = hull.point(...temple);
  build.both(tube(bent([[before[0] + 0.26, before[1] + 0.05, before[2] - 0.05], [hinge[0] + 0.04, 2.22, 2.0], [hinge[0] + 0.05, 2.3, 1.2]], 0.3, 6), 0.022, { sides: 6 }), metal(0xffd98a, 0.1));
  build.both(lips(hull, { half: 0.045, high: 0.035 }), STEEL);
  build.both(liners(0.93), DARK);
  // A chrome line along her side, dipping behind the door.
  trimmed(build, hull, steps(-2.45, 1.45, 0.13).map((z) => [z, 2.09 + 0.05 * Math.sin((z + 0.4) * 1.5) + 0.12 * smooth(-1.0, -2.4, z)]).filter(([z, y]) => arch([0, y, z], 0.08) < 0), { half: 0.024, high: 0.028 }, STEEL);
  // Lamps like lipsticks under the fins.
  build.both([-0.0, 0.17].map((down) => {
    const [s, v] = onSide(hull, -2.52, 2.42 - down);
    const at = hull.point(s, v);
    return placed(lathe([[0.075, -0.12], [0.075, 0], [0.066, 0.05], [0, 0.13]], { sides: 14 }), { at: [Math.min(at[0], 0.86), at[1], -2.6], ...along([0, 0, -1]) });
  }), lamp(0xff2244, 1.6));

  if (!whole) {
    bonnet(build, lid, pink, { from: 0.5 });
    build.add(covered(lid, -2.7, 0.7), pink, { sheet: 'above' });
  }
  // A bird on her bonnet.
  build.add([
    tube([[0, 2.42, 2.2], [0, 2.5, 2.1], [0, 2.52, 1.9]], [0.02, 0.05, 0.012], { sides: 8 }),
  ], STEEL, { to: 'bonnet' });
  build.both(placed(plate([[0, 0], [0.24, -0.16], [0.28, -0.12], [0.1, 0.1]], 0.02, 0.004), { at: [0.02, 2.5, 2.06], x: [0.94, 0.34, 0], y: [0, 0, 1], z: [0.34, -0.94, 0] }), STEEL, { to: 'bonnet' });

  // The cabin: a bubble under a pearl roof.
  const top = new Cover((x, z) => 3.17 - 0.1 * (x / 0.6) ** 2 - 0.13 * ((z + 0.12) / 0.7) ** 2);
  const house = new Hull({
    plan: { half: 0.8, front: [0.3, 1.0, 2.4], rear: [0.45, 1.25, 2.4] },
    rails: [
      { half: 0.81, front: [0.32, 1.08], rear: [0.5, 1.36], on: (x, z) => lid.high(x, z) - 0.03 },
      { half: 0.8, front: [0.26, 0.92], rear: [0.46, 1.2], high: 2.76 },
      { half: 0.68, front: [0.1, 0.58], rear: [0.34, 0.86], high: 3.0 },
      { half: 0.62, front: [0.05, 0.48], rear: [0.28, 0.76], on: top.high },
      { half: 0.48, front: [0.0, 0.32], rear: [0.2, 0.58], on: top.high },
    ],
  });
  top.round(house);
  const [a, m, b] = [house.at(-0.62, 1), house.at(-0.1, 1), house.at(0.42, 1)];
  cabin(build, house, top, { panes: [[a, m - 0.045, 0.4, 1.74], [m + 0.045, b, 0.4, 1.74], [b + 0.11, 2 * house.round - b - 0.11, 0.36, 1.78], [-a + 0.13, a - 0.13, 0.4, 1.74]], frameLook: pearl, roofLook: pearl, r: 0.09, doors: 2 });
  if (whole) decks(build, lid, house, { paint: pink, cowl: whole.INSIDE.granny.cowl, lids: [{ inside: (p) => box(p[0], p[2], 0, -1.94, 0.6, 0.42, 0.1), at: -1.5, angle: (62 * Math.PI) / 180 }] });
  // Her hair: a bun of silver, wound up, two needles through it and the wool on one.
  const hair = metal(0xe9e6f2, 0.2);
  const bun = [];
  const at = [0, 3.04, -0.22];
  const wound = Array.from({ length: 66 }, (_, k) => { const t = k / 65, turn = t * Math.PI * 2 * 3.4; const r = 0.4 * Math.sqrt(1 - t) + 0.03; return [at[0] + r * Math.cos(turn), at[1] + 0.12 + 0.4 * t ** 0.8, at[2] + r * Math.sin(turn)]; });
  bun.push(tube(wound, wound.map((_, k) => 0.115 - 0.03 * (k / 65)), { sides: 8 }));
  bun.push(placed(ball(1, { sides: 16, rings: 8 }), { at: [at[0], at[1] + 0.14, at[2]], size: [0.4, 0.3, 0.4] }));
  build.add(bun, hair, { to: 'topper' });
  for (const [from, to, tip] of [[[-0.66, 3.52, -0.5], [0.66, 3.36, 0.12], 0x36d6c8], [[0.62, 3.6, -0.56], [-0.62, 3.34, 0.16], 0xffd24a]]) {
    build.add(tube([from, to], [0.026, 0.02], { sides: 7 }), metal(0xffd98a, 0.14), { to: 'topper' });
    build.add(placed(ball(0.075, { sides: 12, rings: 8 }), { at: from }), candy(tip), { to: 'topper' });
  }

  build.add([
    tube(bent([[-0.86, 1.5, 1.95], [-0.8, 1.46, 2.42], [-0.3, 1.4, 2.72], [0.3, 1.4, 2.72], [0.8, 1.46, 2.42], [0.86, 1.5, 1.95]], 0.32), 0.07, { sides: 10 }),
    placed(lathe([[0, 0.1], [0.05, 0.09], [0.085, 0.02], [0.09, 0]].reverse(), { sides: 16 }), { at: [0.36, 1.42, 2.74], ...along([0, 0, 1]) }),
    placed(lathe([[0, 0.1], [0.05, 0.09], [0.085, 0.02], [0.09, 0]].reverse(), { sides: 16 }), { at: [-0.36, 1.42, 2.74], ...along([0, 0, 1]) }),
  ], STEEL, { to: 'bumper' });
  build.add(tube(bent([[-0.8, 1.5, -2.1], [-0.76, 1.46, -2.62], [0.76, 1.46, -2.62], [0.8, 1.5, -2.1]], 0.2), 0.062), STEEL);
  frame(build, gloss(0xfff6ee));
  engine(build, { covers: pink, y: 1.82 });
  whole?.fit(build, 'granny', { y: 1.82, z: 1.55, blower: true }, LOOKS);
  build.both([tube(bent([[0.6, 1.62, 1.0], [0.84, 1.44, 0.6], [0.88, 1.42, -0.6]], 0.12), 0.05), tube([[0.88, 1.42, -0.6], [0.94, 1.42, -0.8]], [0.06, 0.085], { sides: 10 })], STEEL);
  return build.done();
}

// ------------------------------------------------------------------ Kettle Black

/** A hot rod on the boil: black chrome and copper, a spout out of its bonnet, a lid and a handle over its roof. */
function kettle(whole) {
  const build = new Build(whole);
  build.id = 'kettle';
  const black = look(0x30323c, 1, 0.07, 1);
  const copper = metal(0xf08a4b, 0.11);
  const lid = new Cover((x, z) => {
    const across = Math.abs(x);
    const hood = spline([[0.2, 2.6], [0.9, 2.6], [1.6, 2.54], [2.2, 2.46], [2.6, 2.38]])(z) - 0.34 * across ** 2.3;
    const back = spline([[-2.6, 1.98], [-2.2, 2.2], [-1.7, 2.4], [-1.1, 2.52], [-0.4, 2.56]])(z) - 0.16 * across ** 2.4;
    return lerp(back, hood, smooth(-0.3, 0.2, z));
  });
  const wide = (k) => [[-2.5, 0.83 * k], [-1.4, 0.92 * k], [-0.4, 0.92 * k], [0.4, 0.86 * k], [1.2, 0.7 * k], [2.5, 0.5 * k]];
  const hull = new Hull({
    plan: { half: 0.88, front: [1.7, 2.45, 3.6], rear: [1.3, 2.42, 2.6] },
    rails: [
      { half: wide(0.84), front: [1.6, 2.3], rear: [1.2, 2.2], high: 1.52 },
      { half: wide(0.96), front: [1.7, 2.4], rear: [1.3, 2.32], high: 1.5, sharp: 0.7 },
      { half: wide(1.01), front: [1.7, 2.46], rear: [1.3, 2.42], high: 1.66 },
      { half: wide(1.04), front: [1.7, 2.48], rear: [1.3, 2.46], high: 1.96 },
      { half: wide(1.03), front: [1.7, 2.46], rear: [1.3, 2.42], high: [[-2.5, 2.06], [-1.4, 2.2], [0, 2.24], [2.4, 2.18]], sharp: 0.6 },
      { half: wide(0.97), front: [1.66, 2.43], rear: [1.25, 2.3], high: [[-2.5, 2.16], [-1.4, 2.34], [0, 2.42], [2.4, 2.34]] },
      { half: wide(0.86), front: [1.6, 2.38], rear: [1.15, 2.14], on: lid.high },
    ],
  });
  lid.round(hull);
  const nose = (p) => (p[2] < 2.1 ? 1 : box(p[0], p[1], 0, 2.04, 0.3 + 0.1 * (p[1] - 2.04), 0.3, 0.2));
  // (Whole, its doors end over the pipes, to swing clear of them.)
  const foot = whole ? 1.6 : 1.44;
  const grid = sides(build, hull, { door: [[-0.74, foot], [0.42, foot], [0.5, 2.0], [0.42, 2.38], [-0.66, 2.38], [-0.84, 2.0]], paint: black, cuts: [nose], sill: copper });
  build.both(cut(grid, grown(nose, 0.008), { lift: -0.08 }), DARK);
  build.both(cut(gridOf(hull, hull.columns(0.02, 0.4, hull.round - 0.6), hull.rows(0.03, 1, 6)), (p) => Math.max(nose(p) + 0.01, Math.abs(((Math.abs(p[0]) / 0.075) % 1) - 0.5) * 0.075 - 0.02), { lift: -0.02 }), copper);
  // Its frame, a copper line round it.
  const frameLine = [];
  for (let k = 0; k <= 18; k += 1) {
    const t = -Math.PI / 2 + (k / 18) * Math.PI;
    const [x, y] = [0.32 * Math.sign(Math.cos(t)) * Math.abs(Math.cos(t)) ** 0.55, 0.32 * Math.sign(Math.sin(t)) * Math.abs(Math.sin(t)) ** 0.7];
    frameLine.push([Math.max(0, x * (1 + 0.2 * y)), 2.04 + y, 2.52 - 0.12 * (Math.abs(x) / 0.4) ** 3]);
  }
  build.both(tube(frameLine, 0.04, { sides: 8, ends: false }), copper);
  // Round lamps on stalks.
  build.both(tube([[0.34, 2.02, 2.2], [0.66, 2.0, 2.3]], 0.03, { sides: 7 }), copper);
  roundLamp(build, [0.7, 2.04, 2.42], [0, 0.02, 1], 0.17, { ringLook: copper });
  build.both(placed(lathe([[0, -0.26], [0.09, -0.24], [0.16, -0.14], [0.19, -0.05]], { sides: 18 }), { at: [0.7, 2.04, 2.42], ...along([0, 0.02, 1]) }), black);
  build.both(liners(0.9, { wheels: [-1], to: 104 }), DARK);
  build.both(lips(hull, { half: 0.045, high: 0.04, wheels: [-1], from: 24, to: 156 }), copper);
  const tail = (p) => (p[2] > -1.6 ? 1 : Math.hypot(p[0] - 0.56, p[1] - 1.86) - 0.1);
  build.both(cut(gridOf(hull, hull.columns(0.025, 0.4, 0, 1.2), hull.rows(0.025, 1, 5)), tail, { lift: 0.025 }), lamp(0xff4a1e, 1.9));

  // The bonnet: a hole for the spout, louvres, copper hinges.
  const hole = (p) => Math.hypot(p[0], p[2] - 1.55) - 0.25;
  if (!whole) {
    bonnet(build, lid, black, { from: 0.4, holes: hole });
    build.add(covered(lid, -2.6, 0.6), black, { sheet: 'above' });
    build.add(tube(steps(0.5, 2.34, 0.2).map((z) => [0, lid.high(0, z) + 0.004, z]).filter((p) => p[2] < 1.25 || p[2] > 1.85), 0.018, { sides: 5 }), copper, { to: 'bonnet' });
  } else for (const [a, b] of [[0.7, 1.3], [1.82, 2.4]]) build.add(tube(steps(a, b, 0.1).map((z) => [0, lid.high(0, z) - 0.004, z]), 0.026, { sides: 8 }), copper);
  // The spout: a swan's neck, its mouth forward.
  const neck = [[0, 2.3, 1.42], [0, 2.62, 1.5], [0, 2.84, 1.72], [0, 2.98, 1.98], [0, 3.14, 2.16], [0, 3.24, 2.22]];
  const curve = neck.flatMap((p, i) => (i === neck.length - 1 ? [p] : steps(0, 0.75, 0.25).map((t) => {
    const [o, a, b, c] = [neck[Math.max(0, i - 1)], p, neck[i + 1], neck[Math.min(neck.length - 1, i + 2)]];
    return [0, 1, 2].map((k) => 0.5 * (2 * a[k] + (b[k] - o[k]) * t + (2 * o[k] - 5 * a[k] + 4 * b[k] - c[k]) * t * t + (3 * a[k] - o[k] - 3 * b[k] + c[k]) * t ** 3));
  })));
  const girth = spline([[0, 0.27], [0.25, 0.22], [0.5, 0.15], [0.8, 0.105], [0.93, 0.1], [1, 0.135]]);
  build.add(tube(curve, curve.map((_, k) => girth(k / (curve.length - 1))), { sides: 18, ends: false }), copper);
  // Its mouth: a rounded lip, and the dark of its inside.
  const [end, before] = [curve[curve.length - 1], curve[curve.length - 2]];
  const mouth = { at: end, ...along([0, end[1] - before[1], end[2] - before[2]]) };
  build.add(placed(ring(0.135, 0.022, { sides: 24 }), mouth), copper);
  build.add(placed(lathe([[0.03, -0.12], [0.09, -0.07], [0.125, 0.004]].reverse(), { sides: 18 }), mouth), DARK);
  build.add([placed(lathe([[0.29, 0], [0.31, 0.02], [0.3, 0.06], [0.25, 0.07]], { sides: 22 }), { at: [0, 2.5, 1.5], ...along([0, 1, 0.12]) })], metal(0xffc08a, 0.1));
  // Four pipes out of each side, together under the door.
  build.both(steps(0.95, 1.7, 0.25).map((z, k) => tube(bent([[0.4, 2.16, z], [0.86, 2.2, z], [0.93, 2.0, z - 0.1], [0.98, 1.72 - 0.015 * k, 0.72 + 0.03 * k], [1.0, 1.5, 0.45]], 0.16, 5), 0.05, { sides: 8 })), copper);
  build.both([tube([[1.0, 1.52, 0.5], [1.02, 1.46, 0.2], [1.02, 1.44, -0.5]], [0.08, 0.095, 0.095], { sides: 12 }), tube([[1.02, 1.44, -0.5], [1.06, 1.44, -0.74]], [0.095, 0.12], { sides: 12 })], copper);

  // The cabin, cut low.
  const top = new Cover((x, z) => 3.06 - 0.09 * (x / 0.6) ** 2 - 0.1 * ((z + 0.42) / 0.6) ** 2);
  const house = new Hull({
    plan: { half: 0.8, front: [0.1, 0.62, 3], rear: [0.75, 1.35, 2.6] },
    rails: [
      { half: 0.83, front: [0.12, 0.66], rear: [0.78, 1.5], on: (x, z) => lid.high(x, z) - 0.03 },
      { half: 0.8, front: [0.06, 0.56], rear: [0.74, 1.34], high: 2.72 },
      { half: 0.69, front: [-0.06, 0.32], rear: [0.62, 1.08], high: 2.93 },
      { half: 0.61, front: [-0.12, 0.22], rear: [0.56, 0.98], on: top.high },
      { half: 0.48, front: [-0.2, 0.06], rear: [0.48, 0.8], on: top.high },
    ],
  });
  top.round(house);
  const [a, b] = [house.at(-0.62, 1), house.at(0.1, 1)];
  cabin(build, house, top, { panes: [[a, b, 0.5, 1.7], [b + 0.14, 2 * house.round - b - 0.14, 0.46, 1.74], [-a + 0.42, a - 0.42, 0.6, 1.6]], frameLook: black, roofLook: black, trim: copper, rise: 0.24, r: 0.06 });
  if (whole) decks(build, lid, house, { paint: black, cowl: whole.INSIDE.kettle.cowl, vents: hole, halves: [[0.67, 0.75], [0.46, 2.3]], lids: [{ inside: (p) => box(p[0], p[2], 0, -1.82, 0.46, 0.25, 0.08), at: -1.54, angle: (62 * Math.PI) / 180 }] });
  // The kettle's lid on the roof with its knob, and the handle over it.
  build.add([
    placed(lathe([[0.46, 0], [0.48, 0.02], [0.46, 0.06], [0.34, 0.12], [0.16, 0.16], [0.06, 0.17], [0.05, 0.23]], { sides: 30 }), { at: [0, 3.0, -0.42] }),
    placed(ball(0.1, { sides: 16, rings: 10 }), { at: [0, 3.3, -0.42] }),
  ], copper, { to: 'topper' });
  const arc = steps(-1, 1, 0.125).map((t) => [0, 2.5 + 1.02 * Math.sqrt(Math.max(0, 1 - Math.abs(t) ** 2.4)), -0.42 + 0.98 * t]);
  build.both(tube(arc.map(([, y, z]) => [0.62 - 0.1 * (y - 2.5), y, z]), 0.03, { sides: 7 }), copper, { to: 'topper' });
  build.add(tube([[-0.5, 3.52, -0.42], [0.5, 3.52, -0.42]], 0.028, { sides: 7 }), copper, { to: 'topper' });
  build.add(placed(lathe([[0.03, -0.42], [0.07, -0.4], [0.085, -0.2], [0.085, 0.2], [0.07, 0.4], [0.03, 0.42]], { sides: 14 }), { at: [0, 3.52, -0.42], ...along([1, 0, 0]) }), gloss(0x17120f), { to: 'topper' });

  build.add([
    tube(bent([[-0.44, 1.5, 2.1], [-0.44, 1.46, 2.62], [0.44, 1.46, 2.62], [0.44, 1.5, 2.1]], 0.16), 0.05),
    tube([[-0.7, 1.46, 2.6], [0.7, 1.46, 2.6]], 0.05),
    ...[-0.7, 0.7].map((x) => placed(ball(0.075, { sides: 12, rings: 8 }), { at: [x, 1.46, 2.6] })),
  ], copper, { to: 'bumper' });
  build.add(tube(bent([[-0.5, 1.55, -2.1], [-0.5, 1.5, -2.5], [0.5, 1.5, -2.5], [0.5, 1.55, -2.1]], 0.12), 0.05), copper);
  frame(build, copper, { half: 0.4 });
  engine(build, { covers: copper, pipes: DARK, blower: false, y: 1.95, z: 1.4 });
  whole?.fit(build, 'kettle', { y: 1.95, z: 1.4, blower: false }, LOOKS);
  return build.done();
}

const MAKERS = { quar, dill, granny, kettle };
/** The body of one of the four (`TRUCKS` in `quar-testorace-race.js`), part by part; whole with `inside` (`quar-testorace-inside.js`) in it. */
export const makeBody = (id, inside = null) => (inside ? finely(1.5, () => MAKERS[id](inside)) : MAKERS[id](null));

export { finely, DARK, BLACK, RUBBER, STEEL, GLASS, Build, bonnet, cabin, coil, covered, either, both, grown, onSide, piece, pair, joined, roundLamp, soft, strip };
