/**
 * The grand saloon's body: its surfaces, and panels cut out of them. No
 * Three.js here, so Node can run it.
 *
 * Three surfaces make the left half; the right is its mirror image. `Skin`
 * wraps the lower body from the middle of the tail round the side to the
 * middle of the nose: a plan line, and at each place along it a section
 * through a dozen rails, each rail a smooth curve from end to end. `Top`
 * is the cabin: side glass, pillars, roof, screens. `Deck` lies between the
 * wings: the bonnet, or the boot's lid.
 *
 * A panel is a region of a surface, given by how far a point is outside its
 * edge (`cut`): trimmed there exactly, its edge rolled over by a few
 * millimetres and turned in, as pressed metal is, so that every shut line,
 * lamp and intake has a real edge with a light on it.
 *
 * The car's axes, in metres: the origin on the ground under its middle, +y
 * up, +z its front, +x its left side.
 */

export const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const along = (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];

/**
 * A smooth curve through `points` ([x, value], x rising), its bend unbroken
 * (a cubic spline): light runs along a panel without a kink. Its slope is
 * `from` at its beginning and `to` at its end where given, else its bend is
 * nothing there. Beyond its ends it goes straight on.
 */
export function spline(points, { from = null, to = null } = {}) {
  const n = points.length;
  const x = points.map((p) => p[0]), y = points.map((p) => p[1]);
  const h = Array.from({ length: n - 1 }, (_, i) => x[i + 1] - x[i]);
  const [a, b, c, d] = [0, 1, 2, 3].map(() => new Array(n).fill(0));
  for (let i = 1; i < n - 1; i += 1) {
    a[i] = h[i - 1];
    b[i] = 2 * (h[i - 1] + h[i]);
    c[i] = h[i];
    d[i] = 6 * ((y[i + 1] - y[i]) / h[i] - (y[i] - y[i - 1]) / h[i - 1]);
  }
  if (from === null) b[0] = 1;
  else { b[0] = 2 * h[0]; c[0] = h[0]; d[0] = 6 * ((y[1] - y[0]) / h[0] - from); }
  if (to === null) b[n - 1] = 1;
  else { a[n - 1] = h[n - 2]; b[n - 1] = 2 * h[n - 2]; d[n - 1] = 6 * (to - (y[n - 1] - y[n - 2]) / h[n - 2]); }
  for (let i = 1; i < n; i += 1) { const m = a[i] / b[i - 1]; b[i] -= m * c[i - 1]; d[i] -= m * d[i - 1]; }
  const bend = new Array(n).fill(0);
  bend[n - 1] = d[n - 1] / b[n - 1];
  for (let i = n - 2; i >= 0; i -= 1) bend[i] = (d[i] - c[i] * bend[i + 1]) / b[i];
  const slope = (i, end) => (y[i + 1] - y[i]) / h[i] + (end ? h[i] * (bend[i] + 2 * bend[i + 1]) : -h[i] * (2 * bend[i] + bend[i + 1])) / 6;
  return (at) => {
    if (at <= x[0]) return y[0] + (at - x[0]) * slope(0, false);
    if (at >= x[n - 1]) return y[n - 1] + (at - x[n - 1]) * slope(n - 2, true);
    let i = 0;
    while (at > x[i + 1]) i += 1;
    const t = at - x[i], u = x[i + 1] - at;
    return (bend[i] * u ** 3 + bend[i + 1] * t ** 3) / (6 * h[i]) + (y[i] / h[i] - (bend[i] * h[i]) / 6) * u + (y[i + 1] / h[i] - (bend[i + 1] * h[i]) / 6) * t;
  };
}

// ------------------------------------------------------------------ the plan

/** Its size, in metres. */
export const CAR = { length: 5.06, width: 1.98, height: 1.42, wheelbase: 3.06 };
export const AXLES = { front: 1.56, rear: -1.5 };
export const WHEEL = { radius: 0.368, rim: 0.284, width: 0.25, track: 0.836 };
/** The arches: a circle about the axle, a little above it. */
export const ARCH = { radius: 0.405, up: 0.012 };

/** Half its plan: a line from the middle of the tail (0, z) round the side to the middle of the nose, straight along the doors, rounded at the ends without a break in its bend. */
const PLAN = { half: 0.948, front: { from: 1.2, to: 2.515, power: 2.9 }, rear: { from: -1.2, to: -2.5, power: 3.3 } };
function planLine() {
  const points = [];
  const end = ({ from, to, power }, steps) => Array.from({ length: steps + 1 }, (_, k) => {
    // Even steps of the angle, as on an ellipse.
    const a = (k / steps) * (Math.PI / 2);
    const [c, s] = [Math.cos(a), Math.sin(a)];
    return [PLAN.half * c ** (2 / power), from + (to - from) * s ** (2 / power)];
  });
  points.push(...end(PLAN.rear, 400).reverse());
  points.push(...end(PLAN.front, 400));
  const at = [0];
  for (let i = 1; i < points.length; i += 1) at.push(at[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  return { points, at, length: at[at.length - 1] };
}
const line = planLine();
/** How long half the plan is, along its line. */
export const ROUND = line.length;

/** The plan at `s` along it: [x, z], and outward [nx, nz]. */
export function planAt(s) {
  const { points, at } = line;
  const find = (v) => {
    const w = clamp(v, 0, ROUND);
    let [lo, hi] = [0, at.length - 1];
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (at[mid] <= w) lo = mid; else hi = mid; }
    const t = (w - at[lo]) / (at[hi] - at[lo] || 1);
    return [lerp(points[lo][0], points[hi][0], t), lerp(points[lo][1], points[hi][1], t)];
  };
  const [x, z] = find(s);
  // Its way, over 6 cm: mirrored past the middle of an end.
  const e = 0.03;
  const beyond = (v) => { const p = find(v < 0 ? -v : v > ROUND ? 2 * ROUND - v : v); return v < 0 || v > ROUND ? [-p[0], p[1]] : p; };
  const [a, b] = [beyond(s - e), beyond(s + e)];
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  const l = Math.hypot(dx, dz) || 1;
  return { x, z, nx: dz / l, nz: -dx / l };
}
/** Where along the plan's side a `z` is. */
export function sideAt(z) {
  let [lo, hi] = [0, ROUND];
  for (let k = 0; k < 50; k += 1) { const mid = (lo + hi) / 2; if (planAt(mid).z < z) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}
/** Where along the plan at an end an `x` is. */
export function endAt(x, front) {
  let [lo, hi] = front ? [ROUND / 2, ROUND] : [0, ROUND / 2];
  for (let k = 0; k < 50; k += 1) { const mid = (lo + hi) / 2; if ((planAt(mid).x < x) === front) hi = mid; else lo = mid; }
  return (lo + hi) / 2;
}

// --------------------------------------------------------------- the lower body

/**
 * Its sections, at places along the plan: for each rail how far out from the
 * plan it lies and how high, in millimetres. From under the sill up to
 * the edge where the bonnet, the glass or the boot's lid begins.
 */
const PLACES = {
  tail: 0, tailInner: endAt(0.5, false), tailCorner: endAt(0.8, false), rearWing: sideAt(-2.02), rearAxle: sideAt(-1.5), rearDoor: sideAt(-0.8),
  middle: sideAt(-0.15), frontDoor: sideAt(0.62), frontWing: sideAt(1.05), frontAxle: sideAt(1.56), frontFlank: sideAt(1.98), noseCorner: endAt(0.72, true), noseInner: endAt(0.42, true), nose: ROUND,
};
const [T, TI, TC, RW, RA, RD, MI, FD, FW, FA, FF, NC, NI, NO] = Object.keys(PLACES);
/** Rail by rail, place by place: [out, high]. */
const RAILS = [
  // Under: the edge of the floor.
  { [T]: [-330, 300], [TI]: [-320, 290], [TC]: [-240, 245], [RW]: [-190, 190], [RA]: [-170, 160], [RD]: [-170, 150], [MI]: [-170, 150], [FD]: [-170, 150], [FW]: [-170, 150], [FA]: [-180, 150], [FF]: [-200, 150], [NC]: [-230, 150], [NI]: [-260, 152], [NO]: [-270, 155] },
  // The foot: the sill's lower edge, the splitter, the diffuser's edge.
  { [T]: [-60, 288], [TI]: [-60, 280], [TC]: [-44, 236], [RW]: [-26, 186], [RA]: [-14, 160], [RD]: [-12, 150], [MI]: [-12, 150], [FD]: [-12, 150], [FW]: [-12, 150], [FA]: [-10, 150], [FF]: [-6, 148], [NC]: [2, 146], [NI]: [6, 150], [NO]: [8, 154] },
  // The blade above it.
  { [T]: [-22, 330], [TI]: [-22, 322], [TC]: [-10, 280], [RW]: [6, 228], [RA]: [10, 200], [RD]: [12, 190], [MI]: [12, 190], [FD]: [12, 190], [FW]: [12, 190], [FA]: [12, 188], [FF]: [12, 184], [NC]: [16, 178], [NI]: [18, 180], [NO]: [18, 184] },
  // The sill's own bulge ends in a line that rises to the rear wheel.
  { [T]: [-8, 400], [TI]: [-8, 394], [TC]: [0, 364], [RW]: [16, 390], [RA]: [34, 420], [RD]: [20, 392], [MI]: [15, 350], [FD]: [13, 322], [FW]: [14, 300], [FA]: [20, 300], [FF]: [12, 290], [NC]: [0, 270], [NI]: [-4, 262], [NO]: [-4, 262] },
  // Over it the doors are drawn in.
  { [T]: [0, 500], [TI]: [0, 494], [TC]: [8, 470], [RW]: [26, 480], [RA]: [42, 496], [RD]: [0, 482], [MI]: [-17, 452], [FD]: [-20, 432], [FW]: [-6, 424], [FA]: [32, 430], [FF]: [20, 418], [NC]: [2, 392], [NI]: [-2, 380], [NO]: [-2, 378] },
  // The widest, over the arches.
  { [T]: [-2, 610], [TI]: [-2, 604], [TC]: [8, 592], [RW]: [32, 592], [RA]: [48, 592], [RD]: [16, 584], [MI]: [-3, 572], [FD]: [-6, 566], [FW]: [8, 570], [FA]: [42, 572], [FF]: [26, 548], [NC]: [0, 500], [NI]: [-8, 480], [NO]: [-8, 476] },
  // The line along its side: a crease from the headlamp to the tail lamp.
  { [T]: [-16, 742], [TI]: [-14, 744], [TC]: [0, 748], [RW]: [22, 748], [RA]: [40, 742], [RD]: [24, 728], [MI]: [12, 716], [FD]: [12, 706], [FW]: [18, 698], [FA]: [36, 690], [FF]: [16, 664], [NC]: [-12, 612], [NI]: [-24, 588], [NO]: [-26, 582] },
  // Over the line, a shelf of light.
  { [T]: [-34, 800], [TI]: [-32, 804], [TC]: [-18, 810], [RW]: [4, 812], [RA]: [22, 806], [RD]: [2, 788], [MI]: [-10, 776], [FD]: [-10, 764], [FW]: [-6, 752], [FA]: [12, 742], [FF]: [-10, 712], [NC]: [-36, 654], [NI]: [-48, 628], [NO]: [-52, 620] },
  // The shoulder.
  { [T]: [-50, 890], [TI]: [-48, 892], [TC]: [-36, 896], [RW]: [-16, 892], [RA]: [-4, 880], [RD]: [-24, 856], [MI]: [-32, 842], [FD]: [-32, 830], [FW]: [-32, 818], [FA]: [-30, 806], [FF]: [-52, 766], [NC]: [-84, 700], [NI]: [-100, 672], [NO]: [-104, 664] },
  // The belt, or the wing's crown.
  { [T]: [-16, 988], [TI]: [-20, 988], [TC]: [-44, 978], [RW]: [-62, 952], [RA]: [-56, 930], [RD]: [-68, 908], [MI]: [-74, 894], [FD]: [-76, 882], [FW]: [-86, 866], [FA]: [-104, 846], [FF]: [-136, 798], [NC]: [-168, 730], [NI]: [-184, 704], [NO]: [-188, 698] },
  // The edge the bonnet, the glass or the boot's lid meets.
  { [T]: [-92, 990], [TI]: [-98, 990], [TC]: [-132, 984], [RW]: [-148, 972], [RA]: [-126, 954], [RD]: [-88, 916], [MI]: [-88, 900], [FD]: [-90, 888], [FW]: [-138, 884], [FA]: [-216, 868], [FF]: [-240, 822], [NC]: [-250, 756], [NI]: [-262, 730], [NO]: [-266, 724] },
];
/** How sharp each rail is, place by place where it changes: 0 rounded, 1 a crease. */
const SHARP = [
  0, 0.9, 1,
  spline([[PLACES.tail, 0], [PLACES.rearWing, 0], [PLACES.rearDoor, 0.8], [PLACES.middle, 0.9], [PLACES.frontDoor, 0.8], [PLACES.frontAxle, 0], [PLACES.noseCorner, 0], [PLACES.nose, 0]]),
  0, 0,
  spline([[PLACES.tail, 0.5], [PLACES.rearWing, 0.75], [PLACES.middle, 0.9], [PLACES.frontAxle, 0.75], [PLACES.noseCorner, 0.3], [PLACES.nose, 0.2]]),
  0, 0,
  spline([[PLACES.tail, 1], [PLACES.tailInner, 1], [PLACES.tailCorner, 0.7], [PLACES.rearWing, 0.1], [PLACES.rearAxle, 0], [PLACES.nose, 0]]),
  0,
].map((v) => (typeof v === 'number' ? () => v : (s) => clamp(v(s))));

/** The bonnet's height: crowned, a raised middle between two creases that draw together to the nose. */
const bonnetMiddle = spline([[0.9, 0.968], [1.05, 0.954], [1.3, 0.934], [1.6, 0.9], [1.9, 0.852], [2.1, 0.8], [2.249, 0.728], [2.4, 0.63]]);
const bonnetDrop = spline([[0.9, 0.1], [1.05, 0.108], [1.56, 0.086], [1.95, 0.072], [2.1, 0.05], [2.25, 0.02]]);
/** How far from the middle its creases are. */
const ridgeAt = (z) => lerp(0.4, 0.24, smooth(1.0, 2.25, z));
function bonnetHigh(x, z) {
  const across = Math.abs(x);
  const ridge = ridgeAt(z);
  return bonnetMiddle(z) - Math.max(0, bonnetDrop(z)) * across ** 2.2 + 0.012 * smooth(ridge * 1.12, ridge * 0.97, across) * smooth(2.24, 1.9, z) * smooth(0.98, 1.2, z);
}
/** The boot lid's: nearly flat, its end a lip turned up. */
const bootMiddle = spline([[-2.55, 0.99], [-2.4, 0.991], [-2.25, 0.997], [-2.05, 1.007], [-1.85, 1.016], [-1.6, 1.022]]);
const bootHigh = (x, z) => bootMiddle(z) - 0.034 * Math.abs(x) ** 2.2;

const rails = RAILS.map((rail) => {
  const at = (k) => spline(Object.entries(PLACES).map(([name, s]) => [s, rail[name][k] / 1000]), { from: 0, to: 0 });
  return { out: at(0), high: at(1) };
});

/** The section's rows: [segment, share of it], each crease taken a few millimetres to its either side, so that it is rounded as pressed metal is. */
const CREASE = 0.0035;

export class Skin {
  constructor() {
    /** Its columns and rows, taken in turn, go round it the other way: seen from inside. */
    this.turned = true;
    this.kept = new Map();
  }

  /** The rails at `s`: `p` out and high, `a` and `b` how the section leaves each and comes to the next (its slope by its length), `plan`. */
  section(s) {
    const key = Math.round(s * 1e6);
    let kept = this.kept.get(key);
    if (kept) return kept;
    const n = rails.length;
    const plan = planAt(s);
    const p = new Float64Array(n * 2);
    for (let i = 0; i < n; i += 1) { p[i * 2] = rails[i].out(s); p[i * 2 + 1] = rails[i].high(s); }
    // Its upper edge lies on what it meets: the bonnet, or the boot's lid.
    const last = n * 2 - 2;
    const x = plan.x + plan.nx * p[last], z = plan.z + plan.nz * p[last];
    p[last + 1] = lerp(lerp(p[last + 1], bonnetHigh(x, z), smooth(0.82, 1.06, z)), bootHigh(x, z), smooth(-1.5, -1.85, z));
    const long = new Float64Array(n - 1);
    for (let i = 0; i < n - 1; i += 1) long[i] = Math.hypot(p[i * 2 + 2] - p[i * 2], p[i * 2 + 3] - p[i * 2 + 1]);
    const [a, b] = [new Float64Array(n * 2), new Float64Array(n * 2)];
    for (let i = 0; i < n; i += 1) {
      const sharp = SHARP[i](s);
      for (let k = 0; k < 2; k += 1) {
        const back = i > 0 ? (p[i * 2 + k] - p[i * 2 - 2 + k]) / long[i - 1] : 0;
        const on = i < n - 1 ? (p[i * 2 + 2 + k] - p[i * 2 + k]) / long[i] : back;
        // Rounded: weighed by how near the next rail is, as a drawn curve is.
        const round = i === 0 ? on : i === n - 1 ? back : (back * long[i] + on * long[i - 1]) / (long[i - 1] + long[i]);
        if (i > 0) b[(i - 1) * 2 + k] = lerp(round, back, sharp) * long[i - 1];
        if (i < n - 1) a[i * 2 + k] = lerp(round, on, sharp) * long[i];
      }
    }
    kept = { p, a, b, plan, long };
    this.kept.set(key, kept);
    return kept;
  }

  /** A point at `s` round the plan and `v` up the section (a rail's number, and the share of the way to the next). */
  point(s, v) {
    // Past the middle of an end, the other half.
    const q = s < 0 ? -s : s > ROUND ? 2 * ROUND - s : s;
    const side = q === s ? 1 : -1;
    const { p, a, b, plan } = this.section(q);
    const i = clamp(Math.floor(v), 0, rails.length - 2), t = v - i, j = i * 2;
    const t2 = t * t, t3 = t2 * t;
    const h0 = 2 * t3 - 3 * t2 + 1, h1 = t3 - 2 * t2 + t, h2 = 3 * t2 - 2 * t3, h3 = t3 - t2;
    const out = h0 * p[j] + h1 * a[j] + h2 * p[j + 2] + h3 * b[j];
    const high = h0 * p[j + 1] + h1 * a[j + 1] + h2 * p[j + 3] + h3 * b[j + 1];
    return [side * (plan.x + plan.nx * out), high, plan.z + plan.nz * out];
  }

  normal(s, v) {
    const e = 1e-3;
    const top = RAILS.length - 1;
    // On one side of a crease only.
    const rail = Math.round(v);
    const near = Math.abs(v - rail) < 1e-4 && rail > 0 && rail < top;
    const [lo, hi] = near ? [v - e, v + e] : [Math.max(v - e, Math.min(top - 1, Math.floor(v))), Math.min(v + e, Math.min(top, Math.floor(v) + 1))];
    const a = sub(this.point(s + 0.004, v), this.point(s - 0.004, v));
    const b = sub(this.point(s, hi), this.point(s, lo));
    return unit(cross(b, a));
  }

  /** The rows of a grid over it, `step` metres apart, from rail `from` to rail `to`. */
  rows(step, from = 0, to = RAILS.length - 1) {
    const rows = [];
    const middle = this.section(sideAt(0));
    for (let i = from; i < to; i += 1) {
      const long = Math.max(middle.long[i], this.section(ROUND).long[i], this.section(0).long[i]);
      const steps = Math.max(2, Math.ceil(long / step));
      const crease = CREASE / Math.max(0.02, middle.long[i]);
      for (let k = 0; k < steps; k += 1) rows.push(i + (k === 0 && i > 0 ? crease : k / steps));
      if (i + 1 < RAILS.length - 1) rows.push(i + 1 - crease);
    }
    rows.push(to);
    return [...new Set(rows)].sort((a, b) => a - b);
  }

  /** The columns of a grid over it from `from` to `to`, `fine` metres apart at the ends, `coarse` along the doors. */
  columns(fine, coarse, from = 0, to = ROUND) {
    const cols = [from];
    while (cols[cols.length - 1] < to - 1e-6) {
      const s = cols[cols.length - 1];
      const z = Math.abs(planAt(s).z);
      cols.push(Math.min(to, s + lerp(coarse, fine, smooth(1.75, 2.1, z))));
    }
    const last = cols.length - 1;
    if (last > 1 && cols[last] - cols[last - 1] < fine / 3) cols.splice(last - 1, 1);
    return cols;
  }
}

// ------------------------------------------------------------------ the cabin

/** The roof's rail over the doors, down the screen's pillar to the cowl and down the rear pillar to the deck: how high, and how far out. */
const railHigh = spline([[-1.9, 1.0], [-1.6, 1.104], [-1.25, 1.226], [-0.85, 1.316], [-0.4, 1.36], [0.02, 1.34], [0.4, 1.216], [0.75, 1.05], [1.05, 0.903]]);
const railOut = spline([[-1.9, 0.72], [-1.6, 0.704], [-1.25, 0.688], [-0.85, 0.672], [-0.4, 0.664], [0.02, 0.672], [0.4, 0.702], [0.75, 0.742], [1.05, 0.79]]);
/** Its top along its middle. */
const topHigh = spline([[-1.9, 1.02], [-1.6, 1.158], [-1.25, 1.292], [-0.85, 1.38], [-0.4, 1.418], [0.02, 1.402], [0.4, 1.29], [0.75, 1.122], [1.05, 0.952]]);

/** The cabin over the belt: sections straight across, from the belt (w 0) over the roof's rail (1) to the middle (2). */
export class Top {
  constructor(skin) {
    this.turned = true;
    this.skin = skin;
    this.kept = new Map();
  }

  section(z) {
    const key = Math.round(z * 1e6);
    let kept = this.kept.get(key);
    if (kept) return kept;
    // The belt: the edge of the lower body, where the glass begins.
    const s = sideAt(z);
    let belt = this.skin.point(s, RAILS.length - 1);
    // The plan's turn moves the edge a little along: found again where it is at this z.
    let q = s;
    for (let k = 0; k < 6; k += 1) { q += z - belt[2]; belt = this.skin.point(q, RAILS.length - 1); }
    const before = this.skin.point(q, RAILS.length - 1.02);
    const rail = [railOut(z), railHigh(z)];
    const top = [0, topHigh(z)];
    // It leaves the belt upright along the doors, and as the wing's own skin goes on into the rear pillar.
    const wing = unit([belt[0] - before[0], belt[1] - before[1], 0]);
    const chord = unit([rail[0] - belt[0], rail[1] - belt[1], 0]);
    const flow = smooth(-1.06, -1.4, z);
    const first = unit([lerp(chord[0] + 0.16, wing[0], flow), lerp(chord[1], wing[1], flow), 0]);
    // Over the rail: a tight, round shoulder.
    const over = unit([lerp(chord[0], -1, 0.42), lerp(chord[1], 0.2, 0.42), 0]);
    kept = { belt, rail, top, first, over };
    this.kept.set(key, kept);
    return kept;
  }

  point(z, w) {
    const side = w > 2 ? -1 : 1;
    const v = w > 2 ? 4 - w : w;
    const { belt, rail, top, first, over } = this.section(z);
    const between = (a, b, da, db, t) => {
      const [t2, t3] = [t * t, t * t * t];
      return [0, 1].map((k) => (2 * t3 - 3 * t2 + 1) * a[k] + (t3 - 2 * t2 + t) * da[k] + (3 * t2 - 2 * t3) * b[k] + (t3 - t2) * db[k]);
    };
    let p;
    if (v <= 1) {
      const l = Math.hypot(rail[0] - belt[0], rail[1] - belt[1]);
      p = between(belt, rail, first.map((x) => x * l), over.map((x) => x * l * 0.8), v);
    } else {
      const l = rail[0];
      const rise = top[1] - rail[1];
      p = between(rail, top, over.map((x) => x * Math.min(l * 0.62, Math.max(0.12, rise * 5.4))), [-l * 1.06, 0], v - 1);
    }
    return [side * p[0], p[1], z];
  }

  normal(z, w) {
    const e = 2e-3;
    const a = sub(this.point(z + e, w), this.point(z - e, w));
    const b = sub(this.point(z, w + e), this.point(z, Math.max(0, w - e)));
    return unit(cross(b, a));
  }
}

// ---------------------------------------------------- the bonnet and the boot's lid

/** What lies between the wings, from its edge to the middle: a height over the ground (`x` across, `z` along). */
export class Deck {
  constructor(skin, { front }) {
    this.front = front;
    this.high = front ? bonnetHigh : bootHigh;
    const [a, b] = front ? [sideAt(0.7), ROUND] : [0, sideAt(-1.2)];
    /** Its edge, where the lower body ends: [x, z], and its other half. */
    const half = Array.from({ length: 121 }, (_, k) => { const p = skin.point(lerp(a, b, k / 120), RAILS.length - 1); return [p[0], p[2]]; });
    this.edge = shape([...half, ...half.map(([x, z]) => [-x, z]).reverse()]);
  }

  /** At `z` along it, `u` across: the bonnet's columns draw together to the nose as its creases do, so that they lie along them. */
  point(z, u) {
    const x = u * (this.front ? ridgeAt(z) / 0.4 : 1);
    return [x, this.high(x, z), z];
  }

  normal(z, u) {
    const e = 1.5e-3, x = u * (this.front ? ridgeAt(z) / 0.4 : 1);
    return unit([(this.high(x - e, z) - this.high(x + e, z)) / (2 * e), 1, (this.high(x, z - e) - this.high(x, z + e)) / (2 * e)]);
  }
}

// ---------------------------------------------------------------- regions, and cutting

/** How far outside a box round `c`, half `h` in size, its corners rounded by `r`. */
export const box = (x, y, cx, cy, hx, hy, r) => {
  const [a, b] = [Math.abs(x - cx) - hx + r, Math.abs(y - cy) - hy + r];
  return Math.min(Math.max(a, b), 0) + Math.hypot(Math.max(a, 0), Math.max(b, 0)) - r;
};
/** In both, in either, in the first and not in the second; `r` rounds the corner between. */
export const both = (a, b, r = 0) => (r > 0 ? Math.min(0, Math.max(a + r, b + r)) + Math.hypot(Math.max(a + r, 0), Math.max(b + r, 0)) - r : Math.max(a, b));
export const either = (a, b, r = 0) => -both(-a, -b, r);
/**
 * How far outside a many-sided shape ([x, y] corners, in turn either way).
 * Near its edge only: it is worked out ahead on squares of 2 cm which of the
 * corners' lines come near, and further off a coarse answer does.
 */
export function shape(corners) {
  const n = corners.length;
  const line = new Float64Array(n * 5);
  for (let i = 0, j = n - 1; i < n; j = i, i += 1) {
    const [ax, ay] = corners[j], [ex, ey] = [corners[i][0] - ax, corners[i][1] - ay];
    line.set([ax, ay, ex, ey, 1 / (ex * ex + ey * ey || 1)], i * 5);
  }
  const [x0, x1] = [Math.min(...corners.map((c) => c[0])), Math.max(...corners.map((c) => c[0]))];
  const [y0, y1] = [Math.min(...corners.map((c) => c[1])), Math.max(...corners.map((c) => c[1]))];
  const measure = (x, y, only) => {
    let d = Infinity;
    for (let k = 0; k < (only ? only.length : n); k += 1) {
      const i = (only ? only[k] : k) * 5;
      const wx = x - line[i], wy = y - line[i + 1];
      const t = clamp((wx * line[i + 2] + wy * line[i + 3]) * line[i + 4]);
      const gx = wx - line[i + 2] * t, gy = wy - line[i + 3] * t;
      const g = gx * gx + gy * gy;
      if (g < d) d = g;
    }
    return Math.sqrt(d);
  };
  const holds = (x, y) => {
    let inside = false;
    for (let i = 0; i < n; i += 1) {
      const ay = line[i * 5 + 1], by = ay + line[i * 5 + 3];
      if ((ay > y) !== (by > y) && x < (line[i * 5 + 2] * (y - ay)) / (by - ay) + line[i * 5]) inside = !inside;
    }
    return inside;
  };
  const SQUARE = 0.02, reach = SQUARE * 0.7072;
  const wide = Math.ceil((x1 - x0) / SQUARE) + 1;
  const squares = new Map();
  return (x, y) => {
    const off = Math.max(x0 - x, x - x1, y0 - y, y - y1);
    if (off > 0) return off > 0.02 ? off : measure(x, y);
    const [i, j] = [Math.floor((x - x0) / SQUARE), Math.floor((y - y0) / SQUARE)];
    const key = j * wide + i;
    let square = squares.get(key);
    if (square === undefined) {
      const [cx, cy] = [x0 + (i + 0.5) * SQUARE, y0 + (j + 0.5) * SQUARE];
      const d = measure(cx, cy);
      // Away from the edge a square is all in or all out; else the lines that may be nearest within it.
      if (d > reach + 0.018) square = holds(cx, cy) ? reach - d : d - reach;
      else {
        square = [];
        for (let k = 0; k < n; k += 1) if (measure(cx, cy, [k]) <= d + 2 * reach) square.push(k);
      }
      squares.set(key, square);
    }
    if (typeof square === 'number') return square;
    const d = measure(x, y, square);
    return holds(x, y) ? -d : d;
  };
}
/** A smooth closed line through `points`, as many corners: for shapes drawn by a few points. */
export function drawnThrough(points, each = 10) {
  const n = points.length, out = [];
  for (let i = 0; i < n; i += 1) {
    const [a, b, c, d] = [points[(i - 1 + n) % n], points[i], points[(i + 1) % n], points[(i + 2) % n]];
    // A corner (marked by a third value) is kept: the line does not round it.
    const ta = b[2] ? [c[0] - b[0], c[1] - b[1]] : [(c[0] - a[0]) / 2, (c[1] - a[1]) / 2];
    const tb = c[2] ? [c[0] - b[0], c[1] - b[1]] : [(d[0] - b[0]) / 2, (d[1] - b[1]) / 2];
    for (let k = 0; k < each; k += 1) {
      const t = k / each, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((q) => (2 * t3 - 3 * t2 + 1) * b[q] + (t3 - 2 * t2 + t) * ta[q] + (3 * t2 - 2 * t3) * c[q] + (t3 - t2) * tb[q]));
    }
  }
  return out;
}

/** A surface's points at `cols` by `rows`, to cut parts out of. */
export function gridOf(surface, cols, rows) {
  const points = [];
  for (const a of cols) for (const b of rows) points.push(surface.point(a, b));
  return { surface, cols, rows, points };
}
/** A finer or a smaller grid's columns or rows: from `a` to `b` in steps of at most `step`. */
export const steps = (a, b, step) => {
  const n = Math.max(1, Math.ceil(Math.abs(b - a) / step));
  return Array.from({ length: n + 1 }, (_, k) => lerp(a, b, k / n));
};

/**
 * The part of a grid's surface where `outside(point, a, b)` is below
 * nothing: `{ position, normal, index, edge }`, `edge` the
 * pairs of points along its cut, each pair with the part on its left as
 * seen from outside, `places` where on the surface each point is. `lift`
 * moves it out along its normal.
 */
export function cut({ surface, cols, rows, points }, outside, { lift = 0 } = {}) {
  const w = cols.length, h = rows.length;
  const far = new Float64Array(w * h).fill(-1);
  if (outside) {
    for (let i = 0; i < w; i += 1) {
      for (let j = 0; j < h; j += 1) far[i * h + j] = outside(points[i * h + j], cols[i], rows[j]) || -1e-9;
    }
  }
  const position = [], normal = [], index = [], edge = [], places = [];
  const kept = new Map();
  const add = (key, a, b, p) => {
    if (kept.has(key)) return kept.get(key);
    const n = surface.normal(a, b);
    const at = p ?? surface.point(a, b);
    const id = position.length / 3;
    position.push(at[0] + n[0] * lift, at[1] + n[1] * lift, at[2] + n[2] * lift);
    normal.push(...n);
    places.push([a, b]);
    kept.set(key, id);
    return id;
  };
  const corner = (i, j) => add(i * h + j, cols[i], rows[j], points[i * h + j]);
  // Where the cut crosses the line between two of the grid's points.
  const between = (i0, j0, i1, j1) => {
    const [k0, k1] = [i0 * h + j0, i1 * h + j1];
    const key = k0 < k1 ? `${k0} ${k1}` : `${k1} ${k0}`;
    if (kept.has(key)) return kept.get(key);
    let [lo, hi] = far[k0] < 0 ? [0, 1] : [1, 0];
    const f = (t) => { const a = lerp(cols[i0], cols[i1], t), b = lerp(rows[j0], rows[j1], t); return outside(surface.point(a, b), a, b); };
    let [flo, fhi] = far[k0] < 0 ? [far[k0], far[k1]] : [far[k1], far[k0]];
    let t = 0;
    for (let k = 0; k < 7; k += 1) {
      t = k % 3 === 2 ? (lo + hi) / 2 : lo + ((hi - lo) * flo) / (flo - fhi);
      const v = f(t);
      if (Math.abs(v) < 2e-5) break;
      if (v < 0) { lo = t; flo = v; } else { hi = t; fhi = v; }
    }
    return add(key, lerp(cols[i0], cols[i1], t), lerp(rows[j0], rows[j1], t));
  };
  for (let i = 0; i < w - 1; i += 1) {
    for (let j = 0; j < h - 1; j += 1) {
      // Round the cell as seen from outside, against the clock: along the rows' way last.
      const ring = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
      const inside = ring.map(([a, b]) => far[a * h + b] < 0);
      const count = inside.filter(Boolean).length;
      if (!count) continue;
      if (count === 4) {
        const q = ring.map(([a, b]) => corner(a, b));
        // Along the shorter way across.
        const [d0, d1] = [Math.hypot(...sub(points[i * h + j], points[(i + 1) * h + j + 1])), Math.hypot(...sub(points[(i + 1) * h + j], points[i * h + j + 1]))];
        if (d0 <= d1) index.push(q[0], q[1], q[2], q[0], q[2], q[3]);
        else index.push(q[0], q[1], q[3], q[1], q[2], q[3]);
        continue;
      }
      const many = [];
      const cuts = [];
      for (let k = 0; k < 4; k += 1) {
        const [a, b] = [ring[k], ring[(k + 1) % 4]];
        if (inside[k]) many.push(corner(...a));
        if (inside[k] !== inside[(k + 1) % 4]) {
          const id = between(...a, ...b);
          many.push(id);
          cuts.push([id, inside[k]]);
        }
      }
      for (let k = 1; k < many.length - 1; k += 1) if (many[0] !== many[k] && many[k] !== many[k + 1]) index.push(many[0], many[k], many[k + 1]);
      // It leaves the part at one cut and comes back at the next.
      for (let k = 0; k < cuts.length; k += 1) if (cuts[k][1]) edge.push([cuts[k][0], cuts[(k + 1) % cuts.length][0]]);
    }
  }
  const ways = edge.filter(([a, b]) => a !== b);
  if (surface.turned) {
    for (let k = 0; k < index.length; k += 3) [index[k + 1], index[k + 2]] = [index[k + 2], index[k + 1]];
    for (const pair of ways) pair.reverse();
  }
  return { position, normal, index, edge: ways, places };
}

/**
 * A cut's edge, rolled over and turned in: `roll` how round, `deep` how far
 * it goes in after that. As a strip of its own, `{ position, normal, index }`,
 * from the cut on. `out` 1 rolls away from the part (a panel's own edge).
 * `even`: a long piece of the edge says more than a short one which way is
 * away from it; a wide roll is ragged without it.
 */
export function rolled(part, { roll = 0.0028, deep = 0.02, steps = 3, lean = 0, even = false } = {}) {
  const { position, normal, edge } = part;
  const at = (k) => [position[k * 3], position[k * 3 + 1], position[k * 3 + 2]];
  const up = (k) => [normal[k * 3], normal[k * 3 + 1], normal[k * 3 + 2]];
  // Away from the part, in its surface, at each point of its edge.
  const away = new Map();
  for (const [a, b] of edge) {
    const long = sub(at(b), at(a)), way = unit(long);
    const says = even ? Math.hypot(...long) : 1;
    for (const k of [a, b]) {
      const o = unit(cross(way, up(k)));
      const sum = away.get(k) ?? [0, 0, 0];
      away.set(k, along(sum, o, says));
    }
  }
  const out = { position: [], normal: [], index: [], uv: [] };
  const first = new Map();
  const rows = steps + 2;
  for (const [k, sum] of away) {
    const o = unit(sum), n = up(k), p = at(k);
    first.set(k, out.position.length / 3);
    for (let i = 0; i <= steps; i += 1) {
      const a = (i / steps) * (Math.PI / 2);
      const [c, s] = [Math.cos(a), Math.sin(a)];
      out.position.push(...along(along(p, o, roll * s), n, -roll * (1 - c)));
      out.normal.push(...unit(along([n[0] * c, n[1] * c, n[2] * c], o, s)));
      out.uv.push(0, i / rows);
    }
    out.position.push(...along(along(p, o, roll - lean * deep), n, -roll - deep));
    out.normal.push(...unit(along(o, n, lean)));
    out.uv.push(0, 1);
  }
  for (const [a, b] of edge) {
    const [i, j] = [first.get(a), first.get(b)];
    for (let k = 0; k < rows - 1; k += 1) out.index.push(i + k, i + k + 1, j + k, j + k, i + k + 1, j + k + 1);
  }
  return out;
}

/** The same on the car's other side: x turned about, and the triangles with it. */
export function mirrored({ position, normal, index, ...more }) {
  const turn = (list) => list.map((v, k) => (k % 3 === 0 ? -v : v));
  const other = [];
  for (let k = 0; k < index.length; k += 3) other.push(index[k], index[k + 2], index[k + 1]);
  return { ...more, position: turn(position), normal: turn(normal), index: other };
}

/** Several as one. */
export function joined(parts) {
  const out = { position: [], normal: [], index: [], uv: [], colour: [] };
  for (const part of parts) {
    const base = out.position.length / 3;
    const n = part.position.length / 3;
    for (const v of part.position) out.position.push(v);
    for (const v of part.normal) out.normal.push(v);
    for (const v of part.index) out.index.push(base + v);
    for (let k = 0; k < n * 2; k += 1) out.uv.push(part.uv?.[k] ?? 0);
  }
  return out;
}

/** Seen from the other side: the inside of a panel. */
export function reversed({ position, normal, index, ...more }) {
  const other = [];
  for (let k = 0; k < index.length; k += 3) other.push(index[k], index[k + 2], index[k + 1]);
  return { ...more, position, normal: normal.map((v) => -v), index: other };
}

/** Where a small thing sits on a surface: `[across, up, out, at]`, across along the car's side towards its front (or an end towards the left). */
export function seat(surface, a, b, lift = 0) {
  const out = surface.normal(a, b), at = surface.point(a, b);
  const e = 0.004;
  const way = sub(surface.point(a + e, b), surface.point(a - e, b));
  let up = unit(cross(out, unit(way)));
  if (up[1] < 0) up = up.map((v) => -v);
  return [unit(cross(up, out)), up, out, along(at, out, lift)];
}

/**
 * A strip of trim along `path` (places on `surface`), `half` its width and
 * `high` how far it stands out, rounded over; in as many runs as `keep`
 * (a place on the path, yes or no) leaves of it. With `deep`, a flat bar
 * instead, as deep as that, in from the surface.
 */
export function ribbon(surface, path, { half, high = 0, deep = 0, keep = () => true, closed = false }) {
  const n = path.length;
  const at = path.map(([a, b]) => ({ p: surface.point(a, b), out: surface.normal(a, b), kept: keep(a, b) }));
  // Its section: across, out, and which way that point faces.
  const over = [[-1, -0.6], [-0.92, 0.45], [-0.6, 0.86], [0, 1], [0.6, 0.86], [0.92, 0.45], [1, -0.6]].map(([w, h]) => [w * half, h * high, w * 1.2, h + 0.7]);
  const [t, b] = [high, high - deep];
  const bar = [[-1, t, 0, 1], [1, t, 0, 1], [1, t, 1, 0], [1, b, 1, 0], [1, b, 0, -1], [-1, b, 0, -1], [-1, b, -1, 0], [-1, t, -1, 0]].map(([w, h, ...way]) => [w * half, h, ...way]);
  const round = deep ? bar : over;
  const position = [], normal = [], index = [];
  at.forEach(({ p, out }, i) => {
    const [a, b] = closed ? [at[(i - 1 + n) % n], at[(i + 1) % n]] : [at[Math.max(0, i - 1)], at[Math.min(n - 1, i + 1)]];
    const side = unit(cross(unit(sub(b.p, a.p)), out));
    for (const [w, h, sideways, outwards] of round) {
      position.push(...along(along(p, side, w), out, h));
      normal.push(...unit(along([out[0] * outwards, out[1] * outwards, out[2] * outwards], side, sideways)));
    }
  });
  const m = round.length;
  for (let i = 0; i < (closed ? n : n - 1); i += 1) {
    const j = (i + 1) % n;
    if (!at[i].kept || !at[j].kept) continue;
    for (let k = 0; k < m - 1; k += deep ? 2 : 1) index.push(i * m + k, j * m + k, i * m + k + 1, i * m + k + 1, j * m + k, j * m + k + 1);
  }
  return { position, normal, index };
}

export const TOP_RAIL = RAILS.length - 1;
export { PLACES, railHigh, railOut, topHigh, bonnetHigh, bootHigh, sub, cross, unit, along };
