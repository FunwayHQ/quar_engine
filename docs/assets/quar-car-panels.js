/**
 * The grand saloon's panels, cut out of its body's surfaces: what is paint,
 * glass, black or chrome, what opens and with what, and the holes its lamps
 * and intakes lie in. No Three.js here.
 *
 * Every shape is drawn on the surface it is cut from. On the lower body `s`
 * runs round the plan from the middle of the tail and `q` back from the
 * middle of the nose; `z` is along the car and `y` up, all in metres.
 */
import {
  AXLES, WHEEL, ARCH, ROUND, TOP_RAIL, Skin, Top, Deck,
  lerp, smooth, spline, sideAt, shape, drawnThrough, both, either, box, gridOf, steps, cut, rolled, ribbon, mirrored, reversed, seat,
} from './quar-car-body.js?v=b46c918691';

/** Half the gap at what opens, and half a seam between panels that do not. */
const SHUT = 0.0021;
const SEAM = 0.0012;

/** What opens: which side of the car it is on (0 across it). */
export const OPENS = {
  frontLeft: { kind: 'door', side: 1, front: true },
  rearLeft: { kind: 'door', side: 1, front: false },
  frontRight: { kind: 'door', side: -1, front: true },
  rearRight: { kind: 'door', side: -1, front: false },
  bonnet: { kind: 'bonnet', side: 0 },
  boot: { kind: 'boot', side: 0 },
};
/** Where the doors' shut lines are: the front one's front edge, where the two meet, the rear one's back edge; and where the bonnet and the boot's lid begin. */
export const LINES = { front: 0.965, meet: -0.17, rear: -1.05, cowl: 1.062, lid: -1.888, sill: 0.205 };

// ------------------------------------------------------------------ the shapes

const frontLine = (y) => LINES.front + 0.055 * smooth(0.1, 1.0, y) - 0.035;
const meetLine = (y) => LINES.meet + 0.02 * (y - 0.6);
/** The back edge of the rear door: round the arch, then up into the glass. */
const rearEdge = drawnRight([[0.1, -1.075], [0.22, -1.05], [0.38, -1.038], [0.52, -1.06], [0.64, -1.112], [0.76, -1.156], [0.9, -1.176], [0.96, -1.166], [1.1, -1.1], [1.25, -1.015], [1.45, -0.9]]);
function drawnRight(points) { return spline(points); }

const frontDoor = (z, y) => Math.max(z - frontLine(y), meetLine(y) - z, LINES.sill - y);
const rearDoor = (z, y) => both(Math.max(z - meetLine(y), LINES.sill - y), rearEdge(y) - z, 0.03);

/** The side windows' whole opening, seen from the side: [z, y]. */
const beltLine = spline([[-1.5, 0.952], [-1.1, 0.944], [-0.6, 0.927], [-0.15, 0.917], [0.5, 0.907], [0.95, 0.9]]);
const windowLine = (() => {
  const line = [];
  for (const z of [0.9, 0.7, 0.5, 0.25, 0, -0.3, -0.6, -0.9, -1.1, -1.26]) line.push([z, beltLine(z) + 0.014, z === 0.9]);
  line.push([-1.385, 1.0], [-1.372, 1.052], [-1.22, 1.156], [-1.05, 1.222], [-0.8, 1.278], [-0.4, 1.31], [-0.05, 1.302], [0.2, 1.238], [0.45, 1.138], [0.7, 1.017]);
  return drawnThrough(line, 7);
})();
const windows = shape(windowLine);
/** The strip of bright metal round them. */
const BRIGHT = 0.011;

/** The arches, a circle over each wheel. */
const arch = (z, y, more = 0) => Math.min(
  ...[AXLES.front, AXLES.rear].map((axle) => Math.hypot(z - axle, y - WHEEL.radius - ARCH.up) - ARCH.radius - more),
);

/** The lamps across the nose: a slit in its middle, opening into the headlamps, drawn out to a point along the wing. [q, y] */
export const visor = shape(drawnThrough([
  [0, 0.656], [0.25, 0.658], [0.5, 0.668], [0.75, 0.689], [0.98, 0.726], [1.18, 0.758], [1.345, 0.777, true],
  [1.2, 0.727], [1.05, 0.674], [0.92, 0.632], [0.76, 0.605], [0.6, 0.597], [0.49, 0.601], [0.4, 0.612], [0.25, 0.613], [0, 0.613], [-0.25, 0.613], [-0.4, 0.62], [-0.4, 0.65], [-0.25, 0.658],
], 8));
/** The intake below, and the slots at the corners that lead air round the wheels. */
const grown = (corners, r) => { const d = shape(corners); return (x, y) => d(x, y) - r; };
const mouth = grown([[-0.6, 0.232], [0.48, 0.232], [0.575, 0.352], [0.5, 0.388], [-0.5, 0.388]], 0.014);
const slot = grown([[0.775, 0.262], [0.86, 0.262], [0.952, 0.452], [0.915, 0.452]], 0.011);
/** From the headlamp down to the arch: where the bumper meets the wing. */
const bumperSeam = (q, y) => (Math.abs((q - 1.075) * 0.66 + (y - 0.575) * 0.75) - SEAM);

/** The band of light across the tail, its ends drawn out along the wings. [s, y] */
export const band = shape(drawnThrough([
  [0, 0.873], [0.4, 0.875], [0.8, 0.88], [1.05, 0.878], [1.25, 0.858], [1.42, 0.828, true],
  [1.2, 0.813], [0.95, 0.808], [0.6, 0.812], [0.3, 0.813], [0, 0.813], [-0.3, 0.813], [-0.5, 0.843], [-0.3, 0.873],
], 8));
/** The part of the tail that opens with the boot's lid; the plate's place; the diffuser; the reflectors. */
const LID = { half: 0.63, foot: 0.7 };
const lidFace = (s, y) => box(s, y, 0, 1.0, LID.half, 1.0 - LID.foot, 0.035);
const plate = (s, y) => box(s, y, 0, 0.585, 0.272, 0.066, 0.012);
const diffuser = shape([[-1, 0], [0.95, 0], [0.82, 0.27], [0.66, 0.392], [0.6, 0.414], [-1, 0.414]]);
const reflector = (s, y) => box(s, y - 0.05 * (s - 0.8), 0.8, 0.452, 0.1, 0.008, 0.007);
const rearSeam = (s, y) => Math.abs((s - 1.2) * 0.42 + (y - 0.66) * 0.9) - SEAM;
/** The flap over the charging socket. */
const flap = (z, y) => Math.abs(box(z, y, -1.745, 0.795, 0.062, 0.05, 0.03)) - SEAM;

/** A handle lies flush in each door. */
const HANDLE = { front: [-0.035, 0.797], rear: [-1.02, 0.822] };
const handle = (z, y, front) => { const [a, b] = HANDLE[front ? 'front' : 'rear']; return box(z, y - 0.02 * (a - z), a, b, 0.088, 0.0125, 0.012); };

/** The dark canopy between the painted rails: how far `x`, across the cabin at `z`, is outside it. */
const fromRail = (w, z, top) => (w <= 1 ? 1 : 0.05 + 0.028 * smooth(-0.9, -1.8, z) - (Math.min(w, 2 - Math.max(0, w - 2)) - 1) * top.section(z).rail[0] * 1.03);
const cowlEdge = (x) => 1.036 - 0.1 * Math.abs(x / 0.8) ** 2.2;
const screenFoot = (x) => -1.876 + 0.05 * Math.abs(x / 0.7) ** 2.4;
const header = (x) => 0.045 - 0.07 * Math.abs(x / 0.62) ** 2.2;
const roofEnd = (x) => -1.07 + 0.05 * Math.abs(x / 0.62) ** 2.2;

// -------------------------------------------------------------- cut, one by one

/**
 * All of them: `[{ to, look, name, part }]`, `to` what they move with
 * ('body', or an opening's name) and `look` their material's name; made a
 * few at a time (a generator), so that a page stays alive meanwhile.
 * `detail` 1 for the full number of points, less for fewer.
 */
export function* makePanels({ detail = 1 } = {}) {
  const skin = new Skin(), top = new Top(skin), bonnet = new Deck(skin, { front: true }), lid = new Deck(skin, { front: false });
  yield { surfaces: { skin, top, bonnet, lid } };
  const step = (v) => v / detail;
  const whole = gridOf(skin, skin.columns(step(0.018), step(0.042)), skin.rows(step(0.026)));
  yield null;
  const rows = whole.rows;
  /** A part of the lower body between two places round it, its grid as fine as asked. */
  const patch = (from, to, y0, y1, fine) => {
    const v = (y, s) => { let [lo, hi] = [0, TOP_RAIL]; for (let k = 0; k < 24; k += 1) { const m = (lo + hi) / 2; if (skin.point(s, m)[1] < y) lo = m; else hi = m; } return (lo + hi) / 2; };
    const middle = (from + to) / 2;
    const [a, b] = [Math.min(v(y0, from), v(y0, middle), v(y0, to)) - 0.15, Math.max(v(y1, from), v(y1, middle), v(y1, to)) + 0.15];
    return gridOf(skin, steps(from, to, fine), steps(Math.max(0, a), Math.min(TOP_RAIL, b), fine / 0.085));
  };
  const both2 = function* (to, look, name, part) {
    yield { to, look, name, part };
    yield { to, look, name, part: mirrored(part) };
  };
  /** The same for a pair of doors. */
  const doors = function* (front, look, name, part) {
    yield { to: front ? 'frontLeft' : 'rearLeft', look, name, part };
    yield { to: front ? 'frontRight' : 'rearRight', look, name, part: mirrored(part) };
  };

  // --- the lower body
  const q = (s) => ROUND - s;
  const nose = (p) => p[2] > 1.2;
  const tail = (p) => p[2] < -1.2;
  const onSide = (p) => Math.abs(p[2]) < 1.35;
  const doorsOut = (p) => (onSide(p) ? Math.max(-frontDoor(p[2], p[1]), -rearDoor(p[2], p[1])) + SHUT : -1);
  const blackPart = (p, s, v) => (tail(p) ? either((v - 2) * 0.05, diffuser(s, p[1])) : (v - 2) * 0.05);
  const paint = (p, s, v) => {
    let d = Math.max(-arch(p[2], p[1]), doorsOut(p), -blackPart(p, s, v) + SEAM);
    // Its upper edge, at the bonnet and the boot's lid: just short of them, so that it is rolled over.
    if (p[2] > 1.02 || p[2] < -1.87) d = Math.max(d, (v - TOP_RAIL) * 0.08 + SHUT);
    if (nose(p)) d = Math.max(d, -visor(q(s), p[1]), -mouth(q(s), p[1]), -slot(q(s), p[1]), visor(q(s), p[1]) > 0 && p[1] < 0.7 ? -bumperSeam(q(s), p[1]) : -1);
    if (tail(p)) {
      const l = lidFace(s, p[1]);
      d = Math.max(d, -l + SHUT, -band(s, p[1]), -plate(s, p[1]), -reflector(s, p[1]), -flap(p[2], p[1]), band(s, p[1]) > 0 && p[1] < 0.82 && s > 0.9 ? -rearSeam(s, p[1]) : -1);
    }
    return d;
  };
  const body = cut(whole, paint);
  yield* both2('body', 'paint', 'body', body);
  yield* both2('body', 'paint', 'body edges', rolled(body, { deep: 0.03, steps: 2 }));
  const coarse = gridOf(skin, skin.columns(0.05, 0.09), skin.rows(0.07));
  yield* both2('body', 'inside', 'body inside', reversed(cut(coarse, paint, { lift: -0.004 })));
  const blade = gridOf(skin, skin.columns(step(0.026), step(0.07)), [...rows.filter((v) => v <= 2), 2]);
  const under = (p, s, v) => Math.max(-arch(p[2], p[1]), blackPart(p, s, v));
  yield* both2('body', 'black', 'diffuser', cut(gridOf(skin, steps(0, 1.0, step(0.022)), rows.filter((v) => v >= 2 && v < 5)), (p, s) => Math.max(-arch(p[2], p[1]), diffuser(s, p[1]))));
  const black = cut(blade, under);
  yield* both2('body', 'black', 'sill', black);
  yield* both2('body', 'black', 'sill edges', rolled(black, { deep: 0.03 }));
  // A line of bright metal along the top of the blade, from the nose to the tail's black part.
  const line = cut(gridOf(skin, skin.columns(step(0.026), step(0.07)), steps(1.92, 2.09, 0.05)), (p, s, v) => Math.max(-arch(p[2], p[1], 0.01), Math.abs(v - 2.0) * 0.05 - 0.0028, 0.86 - s), { lift: 0.0025 });
  yield* both2('body', 'chrome', 'sill line', line);
  yield* both2('body', 'chrome', 'sill line edges', rolled(line, { roll: 0.0015, deep: 0.003, steps: 1 }));

  // --- the doors, with their handles
  for (const front of [true, false]) {
    const shape = front ? frontDoor : rearDoor;
    const outer = (p) => (onSide(p) ? Math.max(shape(p[2], p[1]) + SHUT, p[1] > 0.6 ? -handle(p[2], p[1], front) + SHUT / 2 : -1, -arch(p[2], p[1], 0.02)) : 1);
    const door = cut(whole, outer);
    yield* doors(front, 'paint', 'door', door);
    yield* doors(front, 'paint', 'door edges', rolled(door, { deep: 0.062, steps: 2 }));
    const [z, y] = HANDLE[front ? 'front' : 'rear'];
    const bar = cut(patch(sideAt(z - 0.1), sideAt(z + 0.1), y - 0.02, y + 0.02, 0.007), (p) => handle(p[2], p[1], front) + SHUT / 2, { lift: 0.0015 });
    yield* doors(front, 'chrome', 'handle', bar);
    yield* doors(front, 'chrome', 'handle edges', rolled(bar, { roll: 0.002, deep: 0.012 }));
    // Its inner face, dressed in leather, down to the sill.
    const inner = cut(coarse, (p) => (onSide(p) ? Math.max(shape(p[2], p[1]) + 0.022, -arch(p[2], p[1], 0.03)) : 1), { lift: -0.066 });
    yield* doors(front, 'doorLeather', 'door inside', reversed(inner));
  }

  // --- the bonnet and the boot's lid
  const across = [...steps(0, 0.37, step(0.03)), ...steps(0.378, 0.458, step(0.008)), ...steps(0.49, 1.3, step(0.03))];
  const deckOf = (deck, from, to, outside) => cut(gridOf(deck, steps(from, to, step(0.024)), across), (p) => Math.max(deck.edge(p[0], p[2]) + SHUT, outside(p)));
  const bonnetSkin = deckOf(bonnet, LINES.cowl - 0.01, 2.3, (p) => LINES.cowl - p[2]);
  yield* both2('bonnet', 'paint', 'bonnet', bonnetSkin);
  yield* both2('bonnet', 'paint', 'bonnet edges', rolled(bonnetSkin, { deep: 0.022 }));
  yield* both2('bonnet', 'lining', 'bonnet inside', reversed(cut(gridOf(bonnet, steps(LINES.cowl, 2.3, 0.05), steps(0, 1.3, 0.05)), (p) => Math.max(bonnet.edge(p[0], p[2]) + 0.012, LINES.cowl + 0.012 - p[2]), { lift: -0.024 })));
  // (Its back edge has no gap of its own: the lid's face on the tail goes on from it.)
  const lidOut = (p) => Math.max(p[2] - LINES.lid, Math.abs(p[0]) > 0.545 || p[2] > -2.25 ? lid.edge(p[0], p[2]) + SHUT : lid.edge(p[0], p[2]) - 0.0004);
  const lidSkin = cut(gridOf(lid, steps(-2.45, LINES.lid + 0.01, step(0.022)), steps(0, 0.86, step(0.024))), lidOut);
  yield* both2('boot', 'paint', 'lid', lidSkin);
  const tailCols = steps(0, 0.72, step(0.02));
  const face = cut(gridOf(skin, tailCols, rows.filter((v) => v > 5)), (p, s) => Math.max(lidFace(s, p[1]) + SHUT, -band(s, p[1])));
  yield* both2('boot', 'paint', 'lid face', face);
  yield* both2('boot', 'paint', 'lid edges', rolled(face, { deep: 0.02 }));
  // (Only its sides and its front edge are turned in.)
  yield* both2('boot', 'paint', 'lid sides', rolled({ ...lidSkin, edge: lidSkin.edge.filter(([a, b]) => [a, b].every((k) => Math.abs(lidSkin.position[k * 3]) > 0.54 || lidSkin.position[k * 3 + 2] > -2.2)) }, { deep: 0.02 }));
  yield* both2('boot', 'lining', 'lid inside', reversed(cut(gridOf(lid, steps(-2.42, LINES.lid, 0.05), steps(0, 0.86, 0.05)), (p) => Math.max(lid.edge(p[0], p[2]) + 0.012, p[2] - LINES.lid + 0.012), { lift: -0.022 })));
  yield* both2('boot', 'lining', 'lid face inside', reversed(cut(gridOf(skin, steps(0, 0.64, 0.05), rows.filter((v) => v > 5)), (p, s) => lidFace(s, p[1]) + 0.012, { lift: -0.05 })));

  // --- the cabin
  const zs = steps(-1.9, 1.05, step(0.03));
  const ws = [0, 0.008, 0.02, 0.036, 0.055, ...steps(0.075, 1, step(0.075)), ...steps(1, 2, step(0.045)).slice(1)];
  const over = gridOf(top, zs, ws);
  const canopy = (p, z, w) => Math.max(fromRail(w, z, top), z - cowlEdge(p[0]), screenFoot(p[0]) - z);
  const cowl = (p, z, w) => Math.max(fromRail(w, z, top) - 0.03, cowlEdge(p[0]) - z);
  const side = (w) => w < 1.02;
  /** Under the windows, from the doors' upper edge to the glass: the doors' own. */
  const under2 = (z, y) => both(both(y - beltLine(z) - 0.03, z - frontLine(y)), rearEdge(y) - z);
  const upper = cut(over, (p, z, w) => Math.max(side(w) ? Math.max(-windows(z, p[1]) + BRIGHT + 0.002, -under2(z, p[1]) + SHUT) : -1, w > 0.9 ? Math.max(-canopy(p, z, w), -cowl(p, z, w)) + SEAM : -1));
  yield* both2('body', 'paint', 'rails', upper);
  yield* both2('body', 'paint', 'rail edges', rolled(upper, { deep: 0.03 }));
  // Under the line where the cabin is set onto the body: their grids do not share its points, and light came through between them.
  yield* both2('body', 'paint', 'rail foot', ribbon(top, steps(-1.88, 1.05, 0.03).map((z) => [z, 0]), { half: 0.006, high: -0.0012, deep: 0.003, keep: (z, w) => under2(z, top.point(z, w)[1]) > 0.015 }));
  yield* both2('body', 'cowl', 'cowl', cut(gridOf(top, steps(0.9, 1.05, 0.02), steps(1, 2, 0.05)), cowl, { lift: -0.006 }));
  // The windscreen and the rear one are clear in their middles; round them, and over the roof, the glass is black.
  const wind = (p, z, w) => both(both(fromRail(w, z, top) + 0.028, z - cowlEdge(p[0]) + 0.05, 0.05), header(p[0]) + 0.03 - z, 0.05);
  const rearScreen = (p, z, w) => both(both(fromRail(w, z, top) + 0.034, screenFoot(p[0]) + 0.04 - z, 0.05), z - roofEnd(p[0]) + 0.03, 0.05);
  const roof = cut(over, (p, z, w) => (w < 0.98 ? 1 : Math.max(canopy(p, z, w), -wind(p, z, w), -rearScreen(p, z, w))), { lift: -0.0015 });
  yield* both2('body', 'roof', 'canopy', roof);
  yield* both2('body', 'roof', 'canopy edges', rolled(roof, { roll: 0.0015, deep: 0.004, steps: 1 }));
  yield* both2('body', 'glass', 'windscreen', cut(over, (p, z, w) => (w < 0.98 || z < -0.2 ? 1 : wind(p, z, w)), { lift: -0.0015 }));
  yield* both2('body', 'glass', 'rear screen', cut(over, (p, z, w) => (w < 0.98 || z > -0.9 ? 1 : rearScreen(p, z, w)), { lift: -0.0015 }));
  // Inside: its lining, everywhere but where the glass is.
  const lining = cut(gridOf(top, steps(-1.88, 1.0, 0.06), [...steps(0, 1, 0.12), ...steps(1, 2, 0.08).slice(1)]), (p, z, w) => Math.max(side(w) ? -windows(z, p[1]) + 0.016 : -1, w > 0.98 ? Math.max(-wind(p, z, w), -rearScreen(p, z, w), z - cowlEdge(p[0]) + 0.05) : -1), { lift: -0.03 });
  yield* both2('body', 'headliner', 'lining', reversed(lining));
  // The side windows: the bright strip round them, a black border, the glass; each door's own, and the small one behind.
  const fine = gridOf(top, steps(-1.42, 0.94, step(0.02)), steps(0, 1, step(0.055)));
  const parts = [
    [true, (z, y) => Math.max(frontDoor(z, y), -1)],
    [false, (z, y) => Math.max(rearDoor(z, y), -1)],
    [null, (z, y) => Math.max(z - rearEdge(y), -1)],
  ];
  /** The windows' outline on the cabin's surface, moved `out` from their edge. */
  const outline = (out) => windowLine.map(([z, y], i) => {
    const n = windowLine.length, [a, b] = [windowLine[(i - 1 + n) % n], windowLine[(i + 1) % n]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const turn = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
    const sign = windows(z + turn[0] * 0.004, y + turn[1] * 0.004) > 0 ? 1 : -1;
    const [az, ay] = [z + turn[0] * sign * out, y + turn[1] * sign * out];
    let [lo, hi] = [0, 1];
    for (let k = 0; k < 24; k += 1) { const w = (lo + hi) / 2; if (top.point(az, w)[1] < ay) lo = w; else hi = w; }
    return [az, (lo + hi) / 2];
  });
  /** What parts one pane from the next: a black pillar where the doors meet, a slim bar before the small pane. */
  const bars = (z, y) => Math.min(Math.abs(z - meetLine(y)) - 0.05, Math.abs(z - rearEdge(y)) - 0.021, Math.max(0.745 - z, -1) + (y < 1.2 ? 0 : 1));
  for (const [front, part] of parts) {
    const own = (z, y) => part(z, y) + SHUT;
    const put = front === null ? (look, name, piece) => both2('body', look, name, piece) : (look, name, piece) => doors(front, look, name, piece);
    const keep = (z, w) => own(z, top.point(z, w)[1]) < 0;
    if (front !== null) {
      const sill = cut(gridOf(top, steps(front ? -0.2 : -1.2, front ? 0.99 : -0.14, 0.03), steps(0, 0.16, 0.02)), (p, z) => Math.max(own(z, p[1]), p[1] - beltLine(z) - 0.03, -windows(z, p[1]) + BRIGHT / 2));
      yield* put('paint', 'window sill', sill);
      yield* put('paint', 'window sill edges', rolled(sill, { deep: 0.03, steps: 2 }));
    }
    yield* put('chrome', 'window strip', ribbon(top, outline(BRIGHT / 2), { half: BRIGHT / 2 + 0.0005, high: 0.004, closed: true, keep }));
    yield* put('black', 'window frame', ribbon(top, outline(-0.0085), { half: 0.0095, high: 0.0006, deep: 0.03, closed: true, keep }));
    for (const lift of [0, -0.03]) {
      const bar = cut(fine, (p, z) => Math.max(own(z, p[1]), windows(z, p[1]) + 0.006, bars(z, p[1])), { lift });
      yield* put('black', 'window bar', lift ? reversed(bar) : bar);
      if (!lift) yield* put('black', 'window bar edges', rolled(bar, { roll: 0.001, deep: 0.03, steps: 1 }));
    }
    yield* put('glass', 'window', cut(fine, (p, z) => Math.max(own(z, p[1]), windows(z, p[1]) + 0.014, -bars(z, p[1]) - 0.002), { lift: -0.006 }));
  }

  // --- the lamps, the mouth, the slots and the plate: each its hole's wall, its bottom, and what covers it
  const deep = function* ({ grid, region, to = 'body', floor, floorLook, cover = null, coverLook = null, wallLook = 'housing', name }) {
    const rim = cut(grid, (p, s) => region(s, p[1]) + 0.0008);
    yield* both2(to, wallLook, `${name} wall`, rolled({ ...rim, edge: rim.edge.map(([a, b]) => [b, a]), normal: rim.normal }, { roll: 0.0004, deep: floor, steps: 1 }));
    yield* both2(to, floorLook, `${name} floor`, cut(grid, (p, s) => region(s, p[1]) - 0.002, { lift: -floor }));
    if (coverLook) yield* both2(to, coverLook, `${name} cover`, cut(grid, (p, s) => region(s, p[1]) + 0.0016, { lift: cover }));
  };
  const front = patch(ROUND - 1.36, ROUND, 0.58, 0.79, step(0.013));
  yield* deep({ grid: front, region: (s, y) => visor(q(s), y), floor: 0.05, floorLook: 'housing', cover: -0.0015, coverLook: 'lampGlass', name: 'headlamp' });
  /** The light in them: a line across the nose that opens at each side into QUAR's mark, a U. */
  const U = { q: 0.735, y: 0.644, half: 0.175, high: 0.034 };
  const lampLight = (s, y) => {
    const a = q(s);
    const lean = y - 0.13 * smooth(0.55, 1.0, a) * (a - 0.62) * 1.35;
    const ring = Math.abs(box(a, lean, U.q, U.y + 0.02, U.half, U.high + 0.02, 0.012)) - 0.0042;
    const line = Math.max(Math.abs(y - lerp(0.632, 0.634, a)) - 0.0036, a - (U.q - U.half));
    return Math.min(Math.max(ring, lean - U.y - U.high), line);
  };
  const lit = gridOf(skin, steps(ROUND - 0.95, ROUND, step(0.008)), steps(5.8, 8.2, step(0.05)));
  const light = cut(lit, (p, s) => Math.max(lampLight(s, p[1]), visor(q(s), p[1]) + 0.003), { lift: -0.013 });
  yield* both2('body', 'lamp', 'daylight', light);
  yield* both2('body', 'lamp', 'daylight edges', rolled(light, { roll: 0.001, deep: 0.012, steps: 1 }));

  const low = patch(ROUND - 0.66, ROUND, 0.21, 0.41, step(0.018));
  yield* deep({ grid: low, region: (s, y) => mouth(q(s), y), floor: 0.075, floorLook: 'dark', wallLook: 'black', name: 'intake' });
  // Fins across it, each lying along the nose's own curve.
  for (let k = 0; k < 6; k += 1) {
    const y0 = 0.243 + k * 0.0272;
    const fin = cut(gridOf(skin, steps(ROUND - 0.62, ROUND, 0.03), steps(2.2, 5.2, 0.06)), (p, s) => Math.max(Math.abs(p[1] - y0) - 0.0042, mouth(q(s), p[1]) + 0.002), { lift: -0.022 });
    yield* both2('body', k === 0 || k === 5 ? 'chrome' : 'black', 'fin', fin);
    yield* both2('body', 'black', 'fin edges', rolled(fin, { roll: 0.0015, deep: 0.03, steps: 1 }));
  }
  yield* deep({ grid: patch(ROUND - 1.02, ROUND - 0.7, 0.22, 0.49, step(0.014)), region: (s, y) => slot(q(s), y), floor: 0.06, floorLook: 'dark', wallLook: 'black', name: 'slot' });

  // The tail's band is parted where the lid opens: its middle goes up with it.
  const back = patch(0, 1.44, 0.79, 0.9, step(0.014));
  const inner = (s, y) => Math.max(band(s, y), s - LID.half + SHUT);
  const outer = (s, y) => Math.max(band(s, y), LID.half + SHUT - s);
  const tailLight = (s, y) => {
    const along = (line) => Math.abs(y - line) - 0.0032;
    const end = Math.max(Math.abs(box(s, y, 1.0, 0.86, 0.2, 0.034, 0.012)) - 0.004, y - 0.868 - 0.02 * (1.0 - s));
    return Math.max(Math.min(Math.max(Math.min(along(0.83), along(0.856)), s - 0.8), end), band(s, y) + 0.005);
  };
  const red = gridOf(skin, steps(0, 1.36, step(0.009)), steps(7.05, 8.2, step(0.05)));
  for (const [to, region, name] of [['body', outer, 'tail lamp'], ['boot', inner, 'tail band']]) {
    yield* deep({ grid: back, region, to, floor: 0.035, floorLook: 'tailHousing', cover: -0.0015, coverLook: 'tailGlass', name });
    const part = cut(red, (p, s) => Math.max(tailLight(s, p[1]), region(s, p[1]) + 0.002), { lift: -0.009 });
    yield* both2(to, 'tail', `${name} light`, part);
    yield* both2(to, 'tail', `${name} light edges`, rolled(part, { roll: 0.001, deep: 0.01, steps: 1 }));
  }
  yield* deep({ grid: patch(0, 0.32, 0.5, 0.67, step(0.02)), region: plate, floor: 0.02, floorLook: 'black', wallLook: 'black', name: 'plate' });
  yield* deep({ grid: patch(0.66, 0.94, 0.42, 0.49, step(0.012)), region: reflector, floor: 0.006, floorLook: 'reflector', wallLook: 'black', name: 'reflector' });
}

/** Places for the small things put on it: seats (`seat`) on its surfaces. */
export function seats({ skin, top, bonnet }) {
  const at = (s, y, lift = 0) => { let [lo, hi] = [0, TOP_RAIL]; for (let k = 0; k < 30; k += 1) { const m = (lo + hi) / 2; if (skin.point(s, m)[1] < y) lo = m; else hi = m; } return seat(skin, s, (lo + hi) / 2, lift); };
  return {
    beams: [0.645, 0.735, 0.825].map((a, k) => at(ROUND - a, 0.646 + 0.016 * k * k * 0.6, -0.02)),
    nose: at(ROUND, 0.694, 0),
    plate: at(0, 0.585, -0.016),
    word: at(0, 0.757, 0),
    wing: at(sideAt(1.075), 0.752, 0),
    mirror: top.point(0.8, 0.02),
    bonnet,
  };
}
export { frontLine, meetLine, rearEdge, beltLine, windows, cowlEdge };
