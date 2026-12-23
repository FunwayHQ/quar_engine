/**
 * A grand saloon at its real size, made in the page: a car of the demo's
 * own design (no maker's, no badge, no name), five metres long, whose four
 * doors, bonnet and boot open on their hinges, in the paint chosen, with
 * its lights on or off and a cabin of leather, wood and screens inside.
 *
 * Nothing is downloaded: the body is lofted from its own lines, cut along
 * them into panels, and each panel given its edges, its inside and, for
 * the doors, its trim. Nothing here imports three: the page hands it in.
 *
 * The car's own axes, in metres: its origin on the ground under its middle,
 * y up, +z its front, +x its left side (a car facing you has its left on
 * your right).
 */

import { pictureTexture } from './quar-shared.js?v=bdd4c19e25';

/** Its size, in metres. */
export const CAR = {
  length: 5.06,
  width: 1.95,
  height: 1.445,
  wheelbase: 3.06,
};

/** The paints offered: a name, a colour, and how metallic and how rough it is under its clear coat. */
export const PAINTS = [
  { id: 'violet', name: 'Night violet', colour: '#3b2470', metal: 0.7, rough: 0.34, swatch: '#5a3aa0' },
  { id: 'black', name: 'Obsidian', colour: '#0b0b0e', metal: 0.5, rough: 0.3, swatch: '#121216' },
  { id: 'pearl', name: 'Pearl white', colour: '#e9e7e2', metal: 0.15, rough: 0.28, swatch: '#f1efe9' },
  { id: 'silver', name: 'Liquid silver', colour: '#a9adb3', metal: 0.9, rough: 0.3, swatch: '#b9bdc3' },
  { id: 'green', name: 'Forest green', colour: '#123526', metal: 0.6, rough: 0.33, swatch: '#1d4d38' },
  { id: 'red', name: 'Garnet', colour: '#5a0c16', metal: 0.6, rough: 0.32, swatch: '#86202d' },
  { id: 'blue', name: 'Deep sea blue', colour: '#0f2a52', metal: 0.7, rough: 0.33, swatch: '#1d4482' },
];

/** What opens, in the order the buttons give them: each its words. */
export const OPENINGS = [
  { id: 'frontLeft', name: 'Front left door', short: 'Front left' },
  { id: 'frontRight', name: 'Front right door', short: 'Front right' },
  { id: 'rearLeft', name: 'Rear left door', short: 'Rear left' },
  { id: 'rearRight', name: 'Rear right door', short: 'Rear right' },
  { id: 'bonnet', name: 'Bonnet', short: 'Bonnet' },
  { id: 'boot', name: 'Boot', short: 'Boot' },
];

/** How far each opens, in radians, and about which axis of its hinge. */
const OPEN_ANGLE = { door: (64 * Math.PI) / 180, bonnet: (52 * Math.PI) / 180, boot: (68 * Math.PI) / 180 };

/** How long a door takes to swing, in seconds (a spring, critically damped, settles in about this). */
const SWING_S = 1.1;

// ---------------------------------------------------------------------------
// Its lines: smooth curves through stations along its length.

/**
 * A curve through `points` ([z, value], z rising), smooth, never
 * overshooting between two stations (Fritsch and Carlson's monotone cubic),
 * flat beyond its ends.
 */
function curve(points) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const n = xs.length;
  const d = [];
  for (let i = 0; i < n - 1; i += 1) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  const m = new Array(n);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i += 1) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i += 1) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * d[i];
      m[i + 1] = t * b * d[i];
    }
  }
  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let k = 0;
    while (k < n - 2 && x > xs[k + 1]) k += 1;
    const h = xs[k + 1] - xs[k];
    const t = (x - xs[k]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[k] + (t3 - 2 * t2 + t) * h * m[k] + (-2 * t3 + 3 * t2) * ys[k + 1] + (t3 - t2) * h * m[k + 1];
  };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Where things are along its length (z, metres; +z its front). */
export const STATIONS = {
  nose: 2.53,
  tail: -2.53,
  /** Where the corners of its plan begin to round, front and rear, and how round. */
  cornerFront: 2.11,
  cornerRear: -2.11,
  cornerRadius: 0.42,
  frontAxle: 1.56,
  rearAxle: -1.5,
  /** The bonnet: from its front edge back to the cowl, under the windscreen. */
  bonnetFront: 2.4,
  bonnetBack: 1.04,
  cowl: 0.985,
  /** The front door, from the A-pillar's foot back to the B-pillar; the rear door on to the C-pillar. */
  doorFront: 0.965,
  doorMeet: -0.18,
  doorRear: -0.995,
  /** The windscreen, from the cowl up to the header; the glass roof; the rear window down to the boot. */
  header: 0.1,
  roofFront: 0.02,
  roofBack: -0.92,
  rearWindowTop: -0.98,
  rearWindowFoot: -1.765,
  /** The quarter glass behind the rear door. */
  quarterFront: -1.065,
  quarterBack: -1.4,
  /** The boot lid, from behind the rear window to above the tail. */
  bootFront: -1.8,
  bootBack: -2.43,
};

/** The wheels: radius of the tyre and of the rim, the tyre's width, how far out the wheel's middle stands. */
export const WHEEL = { radius: 0.365, rim: 0.267, width: 0.265, track: 0.835 };
/** The arches round the wheels: a circle about the axle. */
const ARCH = 0.392;

/** The underside, from the tail to the nose. */
const UNDER = curve([[-2.53, 0.3], [-2.3, 0.25], [-1.95, 0.17], [-1.6, 0.15], [1.8, 0.15], [2.2, 0.18], [2.53, 0.22]]);
/** Half its width at the widest, along its length (before the plan's corners round). */
const HALF_WIDTH = curve([[-2.53, 0.95], [-1.5, 0.975], [-0.6, 0.966], [0.5, 0.965], [1.56, 0.975], [2.53, 0.955]]);
/** The shoulder's crease along its sides. */
const SHOULDER = curve([[-2.53, 0.82], [-2.3, 0.865], [-1.5, 0.85], [-0.4, 0.815], [0.6, 0.8], [1.3, 0.79], [1.8, 0.775], [2.3, 0.73], [2.53, 0.71]]);
/** The beltline (the windows' sill) through the cabin, the tops of the wings before and after it. */
const BELT = curve([[-2.53, 0.92], [-2.3, 0.97], [-1.78, 0.968], [-1.1, 0.945], [0, 0.918], [0.985, 0.9], [1.6, 0.818], [2.3, 0.752], [2.53, 0.755]]);
/** The rails: the edges of the bonnet and boot, the A- and C-pillars, the roof's rails over the doors. */
const RAIL = curve([[-2.53, 0.945], [-2.3, 0.995], [-1.78, 0.992], [-1.4, 1.17], [-0.98, 1.345], [-0.3, 1.382], [0.08, 1.352], [0.5, 1.15], [0.985, 0.925], [1.6, 0.843], [2.3, 0.775], [2.53, 0.775]]);
/** How far in from its side the rails run (inboard of the half width). */
const RAIL_IN = curve([[-2.53, 0.13], [-1.78, 0.14], [-1.4, 0.2], [-0.98, 0.262], [-0.3, 0.262], [0.08, 0.258], [0.5, 0.205], [0.985, 0.13], [2.53, 0.13]]);
/** Its top along its middle: the boot, the rear window, the roof, the windscreen, the bonnet. */
const TOP = curve([[-2.53, 0.99], [-2.45, 1.03], [-2.3, 1.04], [-1.78, 1.03], [-1.4, 1.225], [-0.98, 1.408], [-0.3, 1.445], [0.08, 1.415], [0.5, 1.2], [0.985, 0.972], [1.6, 0.885], [2.3, 0.81], [2.53, 0.8]]);

/** How its plan rounds at the corners: its sides drawn in, front and rear, by this share. */
function planShare(z) {
  const { cornerFront, cornerRear, cornerRadius: r } = STATIONS;
  const past = z > cornerFront ? z - cornerFront : z < cornerRear ? cornerRear - z : 0;
  if (past <= 0) return 1;
  const w = HALF_WIDTH(z);
  return (w - r + Math.sqrt(Math.max(0, r * r - past * past))) / w;
}

/** The arch's height over the wheel at `z`, on the side, or -Infinity where there is none. */
function archAt(z) {
  for (const axle of [STATIONS.frontAxle, STATIONS.rearAxle]) {
    const dz = z - axle;
    if (Math.abs(dz) < ARCH) return WHEEL.radius + Math.sqrt(ARCH * ARCH - dz * dz);
  }
  return -Infinity;
}

/** Where its sides begin above the lower corner (the rocker's roll), at `z`. */
const sideFoot = (z) => UNDER(z) + 0.09;

/**
 * The car's skin across its left half at `z`, in bands of rows from the
 * middle of its underside round to the middle of its top: A the underside,
 * B the lower corner, C its side up to the shoulder, D from the shoulder to
 * the belt, E from the belt to the rails (the side glass in the cabin, the
 * tops of the wings before and after), F from the rails over to the middle
 * (the roof, the glass, the bonnet, the boot). Each band's rows are at
 * these shares of its way.
 */
const BANDS = [
  { name: 'A', rows: [0, 0.25, 0.5, 0.7, 0.85, 1] },
  { name: 'B', rows: [0, 0.34, 0.67, 1] },
  { name: 'C', rows: [0, 0.03, 0.08, 0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.93, 1] },
  { name: 'D', rows: [0, 0.12, 0.3, 0.55, 0.8, 1] },
  { name: 'E', rows: [0, 0.035, 0.065, 0.2, 0.35, 0.5, 0.65, 0.8, 0.9, 0.95, 1] },
  { name: 'F', rows: [0, 0.07, 0.14, 0.27, 0.42, 0.57, 0.71, 0.83, 0.93, 1] },
];

/** Each row of the half section: its band, its place in the band, and its share of the band's way. */
const ROWS = [];
for (const band of BANDS) {
  band.first = ROWS.length === 0 ? 0 : ROWS.length - 1;
  band.rows.forEach((share, k) => {
    if (k === 0 && ROWS.length > 0) return;
    ROWS.push({ band: band.name, k, share });
  });
}
/** Rows in the half section, from the underside's middle (0) to the top's middle (HALF). */
const HALF = ROWS.length - 1;
const bandOf = Object.fromEntries(BANDS.map((band) => [band.name, band]));
/** The row a band begins at. */
const rowAt = (band, k) => bandOf[band].first + k;

/** How far out the side stands, as a share of the half width, at a height `y` on it. */
function sideShare(y, z) {
  const foot = sideFoot(z);
  const shoulder = SHOULDER(z);
  // From the rocker out to the widest, half way up, then in a little to the shoulder.
  const widest = lerp(foot, shoulder, 0.45);
  if (y <= widest) return lerp(0.984, 1, Math.sin((Math.PI / 2) * clamp((y - foot) / (widest - foot), 0, 1)));
  const t = clamp((y - widest) / (shoulder - widest), 0, 1);
  return 1 - 0.016 * t * t;
}

/**
 * Where row `row` of the left half lies at `z`: [x, y], in the car's axes,
 * before the plan's corners and the ends' rounding.
 */
function rowPoint(row, z) {
  return bandPoint(ROWS[row].band, ROWS[row].share, z);
}

/** Where a point `f` of the way along band `band` lies at `z`: [x, y], on the left, before the corners and the ends. */
function bandPoint(band, f, z) {
  const w = HALF_WIDTH(z);
  const under = UNDER(z);
  const foot = sideFoot(z);
  switch (band) {
    case 'A':
      return [0.9 * w * f, under];
    case 'B': {
      // A quarter of an ellipse from the underside's edge up to the side's foot.
      const a = (Math.PI / 2) * (f - 1);
      return [0.9 * w + (0.984 - 0.9) * w * Math.cos(a), foot + (foot - under) * Math.sin(a)];
    }
    case 'C': {
      const start = Math.max(foot, archAt(z));
      const y = lerp(start, SHOULDER(z), f);
      return [w * sideShare(y, z), y];
    }
    case 'D': {
      // From the shoulder in to the belt, rounded a little outward.
      const y0 = SHOULDER(z);
      const y1 = BELT(z);
      const x0 = w * sideShare(y0, z);
      const x1 = w - 0.068;
      return [lerp(x0, x1, f) + 0.006 * Math.sin(Math.PI * f), lerp(y0, y1, f)];
    }
    case 'E': {
      // From the belt up to the rail: the side glass, bowed out a little.
      const x0 = w - 0.068;
      const x1 = w - RAIL_IN(z);
      return [lerp(x0, x1, f) + 0.018 * Math.sin(Math.PI * f) * smooth(0.95, 0.88, Math.abs(z) / 2.5), lerp(BELT(z), RAIL(z), f)];
    }
    default: {
      // From the rail over to the middle: steep at the rail, flat at the middle.
      const x0 = w - RAIL_IN(z);
      const y0 = RAIL(z);
      const y1 = TOP(z);
      const g = 1 - (1 - f) * (1 - f);
      return [x0 * (1 - f), lerp(y0, y1, lerp(g, f, 0.25))];
    }
  }
}

/**
 * A point of the skin at `z`, row `row`, on side `side` (+1 left, -1
 * right): the plan's corners drawn in, and the ends rounded over at the top
 * and under at the bottom.
 */
function skinPoint(row, z, side) {
  return placed(rowPoint(row, z), z, side);
}

/** A point of the skin by band and share of its way (`bandPoint`), on side `side`. */
export function pointAt(band, f, z, side = 1) {
  return placed(bandPoint(band, f, z), z, side);
}

/** The skin's outward normal by band and share, from its neighbours. */
export function normalAt(band, f, z, side = 1) {
  const e = 1e-3;
  const za = Math.min(z + e, STATIONS.nose);
  const zb = Math.max(z - e, STATIONS.tail);
  const fa = Math.min(f + e, 1);
  const fb = Math.max(f - e, 0);
  const pz = pointAt(band, f, za, side);
  const mz = pointAt(band, f, zb, side);
  const pf = pointAt(band, fa, z, side);
  const mf = pointAt(band, fb, z, side);
  const a = [pz[0] - mz[0], pz[1] - mz[1], pz[2] - mz[2]];
  const b = [pf[0] - mf[0], pf[1] - mf[1], pf[2] - mf[2]];
  // Up the band on the left, down it on the right: outward is (band way) x (length way) on the left.
  const n = [b[1] * a[2] - b[2] * a[1], b[2] * a[0] - b[0] * a[2], b[0] * a[1] - b[1] * a[0]];
  const l = Math.hypot(...n) || 1;
  return n.map((v) => (side * v) / l);
}

/** How far the end faces bulge out at their middle, front and rear. */
const BULGE = { front: 0.075, rear: 0.05 };

/**
 * A point of the face at the nose (`end` 1) or the tail (-1): at band
 * `band`'s share `f`, `t` of the way across from the left side (0) to the
 * right (1).
 */
export function capPoint(end, band, f, t) {
  const z = end > 0 ? STATIONS.nose : STATIONS.tail;
  const p = pointAt(band, f, z, 1);
  const s = 1 - (2 * t - 1) ** 2;
  // The bulge is greatest across the face's middle height, less over the top and under the chin.
  const lo = UNDER(z);
  const hi = TOP(z);
  const h = clamp((p[1] - lo) / (hi - lo), 0, 1);
  const shape = Math.sin(Math.PI * clamp(h * 1.05, 0, 1)) ** 0.6;
  const bulge = (end > 0 ? BULGE.front : BULGE.rear) * s * shape;
  return [lerp(p[0], -p[0], t), p[1], p[2] + end * bulge];
}

/** The end face's outward normal there. */
export function capNormal(end, band, f, t) {
  const e = 1e-3;
  const a = capPoint(end, band, f, Math.min(1, t + e));
  const b = capPoint(end, band, f, Math.max(0, t - e));
  const c = capPoint(end, band, Math.min(1, f + e), t);
  const d = capPoint(end, band, Math.max(0, f - e), t);
  const u = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const v = [c[0] - d[0], c[1] - d[1], c[2] - d[2]];
  let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  if (n[2] * end < 0) n = n.map((x) => -x);
  const l = Math.hypot(...n) || 1;
  return n.map((x) => x / l);
}

/** How far in from each side of an end face (a share of its width) its edge at `x` from the middle is, at band `band`'s share `f`. */
export function capShare(end, band, f, x) {
  const z = end > 0 ? STATIONS.nose : STATIONS.tail;
  const reach = pointAt(band, f, z, 1)[0];
  return clamp((1 - x / Math.max(reach, 1e-6)) / 2, 0, 0.5);
}

/** A point of the skin at `z` placed: the plan's corners drawn in, and the ends rounded and leaning. */
function placed([x, y], z, side) {
  const share = planShare(z);
  const lo0 = UNDER(z);
  const hi0 = TOP(z);
  // The ends round over: the top drops and the bottom rises in their last few centimetres.
  const front = z > 0;
  const reach = front ? STATIONS.nose - z : z - STATIONS.tail;
  const overR = front ? 0.07 : 0.08;
  const underR = 0.05;
  const over = reach < overR ? overR * (1 - Math.sqrt(1 - ((overR - reach) / overR) ** 2)) : 0;
  const under = reach < underR ? underR * (1 - Math.sqrt(1 - ((underR - reach) / underR) ** 2)) : 0;
  const lo = lo0 + under;
  const hi = hi0 - over;
  const yy = lo + ((y - lo0) * (hi - lo)) / (hi0 - lo0);
  // The faces at the ends lean: the nose's top and its chin drawn back
  // under the bonnet's edge, the tail's top and its diffuser drawn in.
  let lean = 0;
  if (z > 1.9) {
    const w = smooth(1.9, STATIONS.nose, z);
    lean = -w * (0.1 * smooth(0.5, 0.8, yy) + 0.06 * smooth(0.42, 0.2, yy));
  } else if (z < -1.9) {
    const w = smooth(-1.9, STATIONS.tail, z);
    lean = w * (0.07 * smooth(0.7, 1.0, yy) + 0.08 * smooth(0.52, 0.3, yy));
  }
  return [side * x * share, yy, z + lean];
}

/** The stations its columns stand at: closer at the rounded ends, and on every line a panel is cut along. */
function columns() {
  const S = STATIONS;
  const at = new Set();
  // The rounded corners, by equal turns of the plan.
  const turns = 22;
  for (let k = 0; k <= turns; k += 1) {
    const s = Math.sin(((k / turns) * Math.PI) / 2);
    at.add(+(S.cornerFront + S.cornerRadius * s).toFixed(5));
    at.add(+(S.cornerRear - S.cornerRadius * s).toFixed(5));
  }
  // Every line a panel is cut along, and where the arches meet the rockers.
  for (const z of [S.bonnetFront, S.bonnetBack, S.cowl, S.doorFront, S.doorMeet, S.doorRear, S.header, S.roofFront, S.roofBack,
    S.rearWindowTop, S.rearWindowFoot, S.quarterFront, S.quarterBack, S.bootFront, S.bootBack]) at.add(z);
  for (const axle of [S.frontAxle, S.rearAxle]) {
    const reach = Math.sqrt(ARCH * ARCH - (sideFoot(axle) - WHEEL.radius) ** 2);
    at.add(+(axle - reach).toFixed(5));
    at.add(+(axle + reach).toFixed(5));
  }
  // The black trims at the doors' ends: the mirror's sail, the B- and C-pillars.
  at.add(S.doorFront - 0.13);
  at.add(S.doorMeet + 0.045);
  at.add(S.doorMeet - 0.045);
  at.add(S.doorRear + 0.04);
  // Between them, no more than 2.2 cm apart.
  const sorted = [...at].sort((a, b) => a - b);
  const all = [];
  for (let k = 0; k < sorted.length - 1; k += 1) {
    const a = sorted[k];
    const b = sorted[k + 1];
    const steps = Math.max(1, Math.ceil((b - a) / 0.022));
    for (let s = 0; s < steps; s += 1) all.push(a + ((b - a) * s) / steps);
  }
  all.push(sorted[sorted.length - 1]);
  return all.filter((z, k) => k === 0 || z - all[k - 1] > 1e-4);
}

// ---------------------------------------------------------------------------
// Its panels: each cell of the skin belongs to one, or to none.

/** The panels that open, and which side of the car each is on. */
const OPENS = {
  frontLeft: { kind: 'door', side: 1, from: STATIONS.doorMeet, to: STATIONS.doorFront },
  rearLeft: { kind: 'door', side: 1, from: STATIONS.doorRear, to: STATIONS.doorMeet },
  frontRight: { kind: 'door', side: -1, from: STATIONS.doorMeet, to: STATIONS.doorFront },
  rearRight: { kind: 'door', side: -1, from: STATIONS.doorRear, to: STATIONS.doorMeet },
  bonnet: { kind: 'bonnet', from: STATIONS.bonnetBack, to: STATIONS.bonnetFront },
  boot: { kind: 'boot', from: STATIONS.bootBack, to: STATIONS.bootFront },
};

/**
 * What the cell between columns at `z0` and `z1`, rows `row` and `row + 1`
 * of side `side`, is: { part, look } (a panel's name, or 'body'; and its
 * look: paint, glass, roof glass, chrome, black, under, cowl), or null
 * where there is none (the wheels' wells).
 */
function cellOf(row, z0, z1, side) {
  const S = STATIONS;
  const z = (z0 + z1) / 2;
  const { band, k } = ROWS[row];
  const arch = archAt(z) > sideFoot(z);
  if (band === 'A') {
    if (arch && k >= 3) return null;
    return { part: 'body', look: 'under' };
  }
  if (band === 'B') return arch ? null : { part: 'body', look: 'paint' };
  const door = side > 0 ? (z > S.doorMeet && z < S.doorFront ? 'frontLeft' : z > S.doorRear && z < S.doorMeet ? 'rearLeft' : null)
    : (z > S.doorMeet && z < S.doorFront ? 'frontRight' : z > S.doorRear && z < S.doorMeet ? 'rearRight' : null);
  if (band === 'C') return { part: door && k >= 2 ? door : 'body', look: 'paint' };
  if (band === 'D') return { part: door ?? 'body', look: 'paint' };
  if (band === 'E') {
    if (door) {
      // Its belt in chrome, its glass, its frame in chrome and black; black
      // where the doors meet, and at the front door's foot, where its
      // mirror stands.
      const atEnd = door.startsWith('front') ? z < S.doorMeet + 0.045 || z > S.doorFront - 0.13 : z > S.doorMeet - 0.045 || z < S.doorRear + 0.04;
      if (k === 0) return { part: door, look: 'chrome' };
      if (k === 9) return { part: door, look: 'black' };
      if (k === 8) return { part: door, look: atEnd ? 'black' : 'chrome' };
      return { part: door, look: atEnd ? 'black' : 'glass' };
    }
    // The quarter glass behind the rear doors, framed as the doors are.
    if (z < S.doorRear && z > S.quarterBack) {
      if (k === 0 || k === 8) return { part: 'body', look: z > S.quarterFront ? 'black' : 'chrome' };
      if (k === 9) return { part: 'body', look: 'black' };
      return { part: 'body', look: z > S.quarterFront ? 'black' : 'glass' };
    }
    return { part: 'body', look: 'paint' };
  }
  // F: over the top.
  if (z > S.bonnetBack && z < S.bonnetFront) return { part: 'bonnet', look: 'paint' };
  if (z > S.bootBack && z < S.bootFront) return { part: 'boot', look: 'paint' };
  if (k >= 2) {
    if (z > S.cowl && z <= S.bonnetBack) return { part: 'body', look: 'cowl' };
    if (z > S.header && z < S.cowl) return { part: 'body', look: 'glass' };
    if (z > S.roofBack && z < S.roofFront) return { part: 'body', look: 'roof' };
    if (z > S.rearWindowFoot && z < S.rearWindowTop) return { part: 'body', look: 'glass' };
  }
  return { part: 'body', look: 'paint' };
}

/** Looks that are glass: see-through, sunk into their frames, with no edges or inside of their own. */
const GLASS = new Set(['glass', 'roof']);

/** How deep each panel's edges go in, in metres: a door's thickness, the bonnet's, the body's own edges. */
const DEPTH = { body: 0.03, door: 0.085, bonnet: 0.035, boot: 0.035 };
/** The gap at a shut line, in metres: half of it taken off each side. */
const SHUT_GAP = 0.0045;
/** How far glass sits in from the skin about it. */
const GLASS_SUNK = 0.008;

/**
 * The skin, made: every point at every column and row, both halves, with
 * its normal (smooth within the bands above and below the shoulder's
 * crease, so that the crease is crisp), and which cell belongs to what.
 */
function makeSkin() {
  const zs = columns();
  const nz = zs.length;
  // Rows round the whole section: 0..HALF on the left, back down to 0 on
  // the right (a row index r >= HALF on the right is HALF - (r - HALF)).
  const around = 2 * HALF;
  const point = new Float32Array(nz * (around + 1) * 3);
  const rowOf = (r) => (r <= HALF ? r : 2 * HALF - r);
  const sideOf = (r) => (r <= HALF ? 1 : -1);
  for (let i = 0; i < nz; i += 1) {
    for (let r = 0; r <= around; r += 1) {
      const p = skinPoint(rowOf(r), zs[i], r === around ? 1 : sideOf(r));
      point.set(r === around ? skinPoint(0, zs[i], 1) : p, (i * (around + 1) + r) * 3);
    }
  }
  const at = (i, r) => (i * (around + 1) + r) * 3;
  // The cells, side by side round the section: cell (i, c) between columns
  // i and i+1, rows c and c+1 of the way round.
  const cells = [];
  for (let i = 0; i < nz - 1; i += 1) {
    for (let c = 0; c < around; c += 1) {
      const side = c < HALF ? 1 : -1;
      const row = side > 0 ? c : 2 * HALF - c - 1;
      cells.push(cellOf(row, zs[i], zs[i + 1], side));
    }
  }
  const cell = (i, c) => (i < 0 || i >= nz - 1 ? undefined : cells[i * around + (((c % around) + around) % around)]);
  // The shoulder's crease: rows below it (bands A to C) are smoothed apart
  // from those above it.
  const crease = rowAt('D', 0);
  const upper = (c) => {
    const row = c < HALF ? c : 2 * HALF - c - 1;
    return row >= crease;
  };
  // Normals for each point, once from the cells below the crease and once
  // from those above (the same where a point is not on it).
  const normals = [new Float32Array(point.length), new Float32Array(point.length)];
  const a = [0, 0, 0];
  const b = [0, 0, 0];
  for (let i = 0; i < nz - 1; i += 1) {
    for (let c = 0; c < around; c += 1) {
      if (!cell(i, c)) continue;
      const p00 = at(i, c);
      const p10 = at(i + 1, c);
      const p01 = at(i, c + 1);
      const p11 = at(i + 1, c + 1);
      // Across the cell's diagonals: its normal, weighted by its area.
      for (let q = 0; q < 3; q += 1) {
        a[q] = point[p11 + q] - point[p00 + q];
        b[q] = point[p01 + q] - point[p10 + q];
      }
      // Rows run up the left side and down the right, columns from the
      // tail to the nose: outward is (row way) x (column way) on both.
      const n0 = a[1] * b[2] - a[2] * b[1];
      const n1 = a[2] * b[0] - a[0] * b[2];
      const n2 = a[0] * b[1] - a[1] * b[0];
      const set = normals[upper(c) ? 1 : 0];
      for (const p of [p00, p10, p01, p11]) {
        set[p] -= n0;
        set[p + 1] -= n1;
        set[p + 2] -= n2;
      }
    }
  }
  for (const set of normals) {
    for (let p = 0; p < set.length; p += 3) {
      const l = Math.hypot(set[p], set[p + 1], set[p + 2]) || 1;
      set[p] /= l;
      set[p + 1] /= l;
      set[p + 2] /= l;
    }
  }
  // A point off the crease takes the normal its cells gave, whichever set that was in.
  const merged = new Float32Array(point.length);
  for (let p = 0; p < merged.length; p += 3) {
    const lower = normals[0];
    const up = normals[1];
    const useUp = Math.abs(lower[p]) + Math.abs(lower[p + 1]) + Math.abs(lower[p + 2]) < 0.5;
    const from = useUp ? up : lower;
    merged[p] = from[p];
    merged[p + 1] = from[p + 1];
    merged[p + 2] = from[p + 2];
  }
  return { zs, nz, around, point, normals, merged, at, cell, upper, rowOf };
}

/**
 * The skin's panels as meshes' data: for each part (the body, each door,
 * the bonnet, the boot), its cells' points, each look's triangles, its
 * edges (walls going in from its shut lines and frames) and, for what
 * opens, its inner face, shifted into place by the panel's gap.
 */
function makePanels(skin) {
  const { nz, around, point, normals, at, cell, upper } = skin;
  const parts = new Map();
  const partOf = (name) => {
    if (!parts.has(name)) parts.set(name, { name, cells: [] });
    return parts.get(name);
  };
  for (let i = 0; i < nz - 1; i += 1) {
    for (let c = 0; c < around; c += 1) {
      const what = cell(i, c);
      if (what) partOf(what.part).cells.push({ i, c, look: what.look });
    }
  }
  const kindOf = (name) => (OPENS[name] ? OPENS[name].kind : 'body');
  // Whether the cell (i, c) is solid skin of part `name`.
  const solidOf = (i, c, name) => {
    const what = cell(i, c);
    return Boolean(what) && what.part === name && !GLASS.has(what.look);
  };
  const out = [];
  for (const part of parts.values()) {
    const kind = kindOf(part.name);
    const depth = DEPTH[kind];
    // Its own copies of the points it uses: one per point and smoothing
    // band, shifted in at its shut lines.
    const index = new Map();
    const position = [];
    const normal = [];
    const uv = [];
    const colour = [];
    const pointOf = (i, r, up, sunk) => {
      const key = `${i},${r},${up ? 1 : 0},${sunk ? 1 : 0}`;
      if (index.has(key)) return index.get(key);
      const p = at(i, r);
      const set = normals[up ? 1 : 0];
      let n = [set[p], set[p + 1], set[p + 2]];
      if (Math.abs(n[0]) + Math.abs(n[1]) + Math.abs(n[2]) < 0.5) n = [normals[up ? 0 : 1][p], normals[up ? 0 : 1][p + 1], normals[up ? 0 : 1][p + 2]];
      const v = [point[p], point[p + 1], point[p + 2]];
      // At a shut line (cells about it of another part that opens, or
      // this one opens): drawn back into its own panel by half the gap.
      const about = [[i - 1, r - 1], [i, r - 1], [i - 1, r], [i, r]];
      let ownX = 0;
      let ownY = 0;
      let ownZ = 0;
      let shut = false;
      for (const [ci, cc] of about) {
        const what = cell(ci, cc);
        const mine = what && what.part === part.name;
        if (mine) {
          // Towards the middle of this cell.
          const m = [at(ci, cc), at(ci + 1, cc), at(ci, cc + 1), at(ci + 1, cc + 1)];
          ownX += (point[m[0]] + point[m[1]] + point[m[2]] + point[m[3]]) / 4 - v[0];
          ownY += (point[m[0] + 1] + point[m[1] + 1] + point[m[2] + 1] + point[m[3] + 1]) / 4 - v[1];
          ownZ += (point[m[0] + 2] + point[m[1] + 2] + point[m[2] + 2] + point[m[3] + 2]) / 4 - v[2];
        } else if (what && what.part !== part.name && (part.name !== 'body' || what.part !== 'body')) {
          shut = true;
        }
      }
      if (shut) {
        // Along the skin only: what is along the normal is taken out.
        const along = ownX * n[0] + ownY * n[1] + ownZ * n[2];
        ownX -= along * n[0];
        ownY -= along * n[1];
        ownZ -= along * n[2];
        const l = Math.hypot(ownX, ownY, ownZ) || 1;
        v[0] += (ownX / l) * (SHUT_GAP / 2);
        v[1] += (ownY / l) * (SHUT_GAP / 2);
        v[2] += (ownZ / l) * (SHUT_GAP / 2);
        // And turned in a little, as a pressed edge is.
        v[0] -= n[0] * 0.0012;
        v[1] -= n[1] * 0.0012;
        v[2] -= n[2] * 0.0012;
      }
      if (sunk) {
        v[0] -= n[0] * GLASS_SUNK;
        v[1] -= n[1] * GLASS_SUNK;
        v[2] -= n[2] * GLASS_SUNK;
      }
      const id = position.length / 3;
      position.push(...v);
      normal.push(...n);
      const row = r <= HALF ? r : 2 * HALF - r;
      uv.push(v[2], row / HALF);
      colour.push(...insideColour(row, v[1], kind));
      index.set(key, id);
      return id;
    };
    // The skin's triangles, by look.
    const looks = new Map();
    const inside = [];
    for (const { i, c, look } of part.cells) {
      const up = upper(c);
      const sunk = GLASS.has(look);
      const q = [pointOf(i, c, up, sunk), pointOf(i + 1, c, up, sunk), pointOf(i, c + 1, up, sunk), pointOf(i + 1, c + 1, up, sunk)];
      if (!looks.has(look)) looks.set(look, []);
      // Wound so that the outside faces out.
      looks.get(look).push(q[0], q[2], q[1], q[1], q[2], q[3]);
      if (!sunk) inside.push(q[0], q[2], q[1], q[1], q[2], q[3]);
    }
    // Its edges: walls going in, where a solid cell of this part meets a
    // cell that is not (another part, glass, or nothing), and its inner face
    // for what opens.
    const walls = { position: [], normal: [], colour: [], index: [] };
    const wall = (a, b, shade, deep) => {
      // From the edge a-b (points of the part) straight in, by `deep`.
      const pa = position.slice(a * 3, a * 3 + 3);
      const pb = position.slice(b * 3, b * 3 + 3);
      const na = normal.slice(a * 3, a * 3 + 3);
      const nb = normal.slice(b * 3, b * 3 + 3);
      // The wall faces away from the cell it edges.
      const e = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
      const face = (nn) => {
        const f = [e[1] * nn[2] - e[2] * nn[1], e[2] * nn[0] - e[0] * nn[2], e[0] * nn[1] - e[1] * nn[0]];
        const l = Math.hypot(...f) || 1;
        return [f[0] / l, f[1] / l, f[2] / l];
      };
      const fa = face(na);
      const fb = face(nb);
      const base = walls.position.length / 3;
      walls.position.push(...pa, ...pb, pa[0] - na[0] * deep, pa[1] - na[1] * deep, pa[2] - na[2] * deep, pb[0] - nb[0] * deep, pb[1] - nb[1] * deep, pb[2] - nb[2] * deep);
      walls.normal.push(...fa, ...fb, ...fa, ...fb);
      const [top, foot] = shade;
      walls.colour.push(top, top, top, top, top, top, foot, foot, foot, foot, foot, foot);
      walls.index.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    };
    for (const { i, c, look } of part.cells) {
      if (GLASS.has(look)) continue;
      const up = upper(c);
      // The four sides of the cell: the cell beyond each, and the side's two
      // points in the order that makes the wall face away from this cell.
      const sides = [
        [i, c - 1, [i + 1, c], [i, c]],
        [i, c + 1, [i, c + 1], [i + 1, c + 1]],
        [i - 1, c, [i, c], [i, c + 1]],
        [i + 1, c, [i + 1, c + 1], [i + 1, c]],
      ];
      for (const [bi, bc, p0, p1] of sides) {
        if (solidOf(bi, bc, part.name)) continue;
        const beyond = cell(bi, bc);
        // The section closes on itself, and the body's ends meet its caps.
        if (beyond === undefined) continue;
        // The body meets its own glass flush with a narrow frame; panels
        // that open meet everything with their full thickness.
        const ownGlass = beyond && beyond.part === part.name && GLASS.has(beyond.look);
        const deep = kind === 'body' ? (ownGlass ? 0.025 : beyond ? DEPTH.body : 0.022) : depth;
        if (kind === 'body' && beyond && beyond.part === 'body' && !GLASS.has(beyond.look)) continue;
        // Edges round glass are the glass's black frame; the rest are painted, darker as they go in.
        const shade = ownGlass || (beyond && GLASS.has(beyond.look)) || look !== 'paint' ? [0.015, 0.01] : [0.7, 0.18];
        wall(pointOf(p0[0], p0[1], up, false), pointOf(p1[0], p1[1], up, false), shade, deep);
      }
    }
    // The inner face of what opens: its solid cells again, as far in as its
    // edges go, facing in.
    const inner = { position: [], normal: [], colour: [], index: [] };
    if (kind !== 'body') {
      const map = new Map();
      const innerOf = (id, row) => {
        if (map.has(id)) return map.get(id);
        const n = normal.slice(id * 3, id * 3 + 3);
        const p = position.slice(id * 3, id * 3 + 3);
        const k = inner.position.length / 3;
        inner.position.push(p[0] - n[0] * depth, p[1] - n[1] * depth, p[2] - n[2] * depth);
        inner.normal.push(-n[0], -n[1], -n[2]);
        inner.colour.push(...trimColour(row, p[1], kind));
        map.set(id, k);
        return k;
      };
      for (const { i, c, look } of part.cells) {
        if (GLASS.has(look)) continue;
        const up = upper(c);
        const row = c < HALF ? c : 2 * HALF - c - 1;
        const q = [pointOf(i, c, up, false), pointOf(i + 1, c, up, false), pointOf(i, c + 1, up, false), pointOf(i + 1, c + 1, up, false)].map((id) => innerOf(id, row));
        inner.index.push(q[0], q[1], q[2], q[1], q[3], q[2]);
      }
    }
    out.push({ name: part.name, kind, position, normal, uv, colour, looks, inside, walls, inner });
  }
  return out;
}

/** What the inside of the shell looks like, by row and height: carpet low, trim, a pale headliner overhead. */
function insideColour(row, y, kind) {
  if (kind === 'bonnet' || kind === 'boot') return linear(0x1c1c1f);
  if (row >= rowAt('F', 0) && y > 1.2) return linear(LEATHER.headliner);
  if (row >= rowAt('E', 0)) return linear(0x161517);
  return linear(LEATHER.carpet);
}

/** A door's trim inside: carpet low, leather at the elbow, a black frame round the window. */
function trimColour(row, y, kind) {
  if (kind !== 'door') return linear(0x2a2a2d);
  if (row >= rowAt('E', 0)) return linear(0x121214);
  if (y > 0.66) return linear(LEATHER.dark);
  if (y > 0.47) return linear(LEATHER.tan);
  return linear(LEATHER.carpet);
}

/** The cabin's colours, as the eye sees them. */
const LEATHER = { tan: 0x87492a, dark: 0x2b211c, carpet: 0x231f1c, headliner: 0xd9d1c4, wood: 0x5a3a22 };

/** A colour given as the eye sees it (sRGB), as linear light: [r, g, b]. */
function linear(hex) {
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return [lin(((hex >> 16) & 255) / 255), lin(((hex >> 8) & 255) / 255), lin((hex & 255) / 255)];
}

/**
 * A box with rounded edges: `w`, `h`, `d` its size, `r` how round, about
 * its middle. Made from a box of many faces with each point pushed out
 * onto the rounding.
 */
function roundedBox(THREE, w, h, d, r, steps = 4) {
  const geometry = new THREE.BoxGeometry(w, h, d, steps * 2, steps * 2, steps * 2);
  const position = geometry.attributes.position;
  const inner = [w / 2 - r, h / 2 - r, d / 2 - r];
  const v = [0, 0, 0];
  for (let k = 0; k < position.count; k += 1) {
    v[0] = position.getX(k);
    v[1] = position.getY(k);
    v[2] = position.getZ(k);
    const c = v.map((x, a) => clamp(x, -inner[a], inner[a]));
    const o = v.map((x, a) => x - c[a]);
    const l = Math.hypot(...o) || 1;
    position.setXYZ(k, c[0] + (o[0] / l) * r, c[1] + (o[1] / l) * r, c[2] + (o[2] / l) * r);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** A picture drawn on a canvas, as a texture: `draw(context, width, height)`. */
function drawn(THREE, width, height, draw, { colour = true } = {}) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const texture = pictureTexture(THREE, canvas);
  if (colour) texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** Quilted leather: diamonds pressed in, stitched at their seams; grey, to be tinted by the material and used as its bumps. */
function quilting(ctx, w, h) {
  ctx.fillStyle = '#d8d8d8';
  ctx.fillRect(0, 0, w, h);
  const cell = w / 4;
  for (let y = -cell; y < h + cell; y += cell) {
    for (let x = -cell; x < w + cell; x += cell) {
      const g = ctx.createRadialGradient(x + cell / 2, y + cell / 2, 2, x + cell / 2, y + cell / 2, cell * 0.62);
      g.addColorStop(0, '#f2f2f2');
      g.addColorStop(1, '#a8a8a8');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(x + cell / 2, y);
      ctx.lineTo(x + cell, y + cell / 2);
      ctx.lineTo(x + cell / 2, y + cell);
      ctx.lineTo(x, y + cell / 2);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.strokeStyle = '#707070';
  ctx.lineWidth = 2;
  ctx.setLineDash([3, 3]);
  for (let k = -4; k <= 8; k += 1) {
    ctx.beginPath();
    ctx.moveTo(k * cell, 0);
    ctx.lineTo(k * cell + h, h);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(k * cell, 0);
    ctx.lineTo(k * cell - h, h);
    ctx.stroke();
  }
}

/** The wood's grain, along its length. */
function grain(ctx, w, h) {
  ctx.fillStyle = '#5b3a22';
  ctx.fillRect(0, 0, w, h);
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let k = 0; k < 90; k += 1) {
    const y = random() * h;
    const wave = 2 + random() * 6;
    ctx.strokeStyle = `rgba(${random() < 0.5 ? '40,22,12' : '120,82,50'},${0.15 + random() * 0.3})`;
    ctx.lineWidth = 0.6 + random() * 2.2;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 8) ctx.lineTo(x, y + Math.sin(x / (40 + random() * 4) + k) * wave);
    ctx.stroke();
  }
}

/**
 * The screens across the dash, drawn: the instruments before the driver,
 * the middle screen with a map of streets and what plays. Made up: no
 * maker's marks.
 */
function screens(ctx, w, h) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#0d0b16');
  g.addColorStop(1, '#05040a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // The instruments, on the left (the driver's side): the speed in a ring.
  const cx = w * 0.17;
  const cy = h * 0.55;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#2a2440';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(cx, cy, h * 0.36, Math.PI * 0.8, Math.PI * 2.2);
  ctx.stroke();
  ctx.strokeStyle = '#8f6bff';
  ctx.beginPath();
  ctx.arc(cx, cy, h * 0.36, Math.PI * 0.8, Math.PI * 1.35);
  ctx.stroke();
  ctx.fillStyle = '#f2eefc';
  ctx.font = `600 ${Math.round(h * 0.26)}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText('0', cx, cy + h * 0.08);
  ctx.font = `${Math.round(h * 0.07)}px sans-serif`;
  ctx.fillStyle = '#b3a8d8';
  ctx.fillText('km/h', cx, cy + h * 0.2);
  ctx.fillText('P  R  N  D', w * 0.38, h * 0.85);
  ctx.fillStyle = '#7fe0b0';
  ctx.fillText('412 km', w * 0.38, h * 0.3);
  // The middle screen: streets, a route, and what plays.
  const x0 = w * 0.52;
  ctx.fillStyle = '#100e1c';
  ctx.fillRect(x0, h * 0.06, w * 0.46, h * 0.88);
  ctx.strokeStyle = '#2c2846';
  ctx.lineWidth = 3;
  let seed = 3;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let k = 0; k < 16; k += 1) {
    ctx.beginPath();
    const y = h * (0.1 + random() * 0.8);
    ctx.moveTo(x0, y);
    ctx.bezierCurveTo(x0 + w * 0.15, y + (random() - 0.5) * h * 0.5, x0 + w * 0.3, y + (random() - 0.5) * h * 0.5, x0 + w * 0.46, h * (0.1 + random() * 0.8));
    ctx.stroke();
  }
  ctx.strokeStyle = '#8f6bff';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(x0 + w * 0.06, h * 0.82);
  ctx.bezierCurveTo(x0 + w * 0.14, h * 0.5, x0 + w * 0.28, h * 0.62, x0 + w * 0.38, h * 0.2);
  ctx.stroke();
  ctx.fillStyle = '#f2eefc';
  ctx.beginPath();
  ctx.arc(x0 + w * 0.06, h * 0.82, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(16,14,28,0.9)';
  ctx.fillRect(x0 + w * 0.29, h * 0.66, w * 0.16, h * 0.24);
  ctx.fillStyle = '#d9d1f2';
  ctx.textAlign = 'left';
  ctx.font = `${Math.round(h * 0.07)}px sans-serif`;
  ctx.fillText('Night drive', x0 + w * 0.3, h * 0.76);
  ctx.fillStyle = '#8f6bff';
  ctx.fillRect(x0 + w * 0.3, h * 0.82, w * 0.09, 4);
  ctx.fillStyle = '#3a3456';
  ctx.fillRect(x0 + w * 0.39, h * 0.82, w * 0.05, 4);
}

// ---------------------------------------------------------------------------
// The car, made.

/** A mesh's data as Three's geometry: positions, normals, and what else is given. */
function geometryOf(THREE, { position, normal, uv, colour, index }) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  if (uv) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (colour) geometry.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
  if (index) geometry.setIndex(index);
  return geometry;
}

/**
 * The most points one mesh may have. On an AMD Radeon Pro 5300M through
 * Metal a mesh with large buffers draws wrongly (the heart came out torn):
 * every mesh here is cut into pieces no larger than the heart's.
 */
export const PIECE_MOST = 16384;

/** A geometry cut into pieces of at most `most` points each, each keeping its material groups. */
function inPieces(THREE, geometry, most = PIECE_MOST) {
  const count = geometry.attributes.position.count;
  if (count <= most) return [geometry];
  const index = geometry.index ? geometry.index.array : Array.from({ length: count }, (_, k) => k);
  const groups = geometry.groups.length ? geometry.groups : [{ start: 0, count: index.length, materialIndex: 0 }];
  const names = Object.keys(geometry.attributes);
  const pieces = [];
  let map = new Map();
  let triangles = [];
  const flush = () => {
    if (!triangles.length) return;
    const piece = new THREE.BufferGeometry();
    for (const name of names) {
      const source = geometry.attributes[name];
      const size = source.itemSize;
      const array = new Float32Array(map.size * size);
      for (const [old, now] of map) for (let k = 0; k < size; k += 1) array[now * size + k] = source.array[old * size + k];
      piece.setAttribute(name, new THREE.BufferAttribute(array, size));
    }
    const indices = [];
    let material = -1;
    let start = 0;
    for (const [a, b, c, m] of triangles) {
      if (m !== material) {
        if (material >= 0) piece.addGroup(start, indices.length - start, material);
        material = m;
        start = indices.length;
      }
      indices.push(a, b, c);
    }
    piece.addGroup(start, indices.length - start, material);
    piece.setIndex(indices);
    pieces.push(piece);
    map = new Map();
    triangles = [];
  };
  for (const group of groups) {
    for (let t = group.start; t < group.start + group.count; t += 3) {
      const corner = [index[t], index[t + 1], index[t + 2]];
      const fresh = new Set(corner.filter((v) => !map.has(v))).size;
      if (map.size + fresh > most) flush();
      const ids = corner.map((v) => {
        if (!map.has(v)) map.set(v, map.size);
        return map.get(v);
      });
      triangles.push([...ids, group.materialIndex]);
    }
  }
  flush();
  return pieces;
}

/**
 * The meshes under `group` that do not move apart, put together: one mesh
 * for each material (cut into pieces), placed as they were in `group`.
 * Fewer meshes are fewer draws, which a phone feels more than points.
 */
function merged(THREE, group, { cast = true } = {}) {
  group.updateMatrixWorld(true);
  const inverse = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const byMaterial = new Map();
  group.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const matrix = new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld);
    const geometry = mesh.geometry;
    const count = geometry.index ? geometry.index.count : geometry.attributes.position.count;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const groups = Array.isArray(mesh.material) && geometry.groups.length ? geometry.groups : [{ start: 0, count, materialIndex: 0 }];
    for (const range of groups) {
      const material = materials[range.materialIndex];
      if (!byMaterial.has(material)) byMaterial.set(material, []);
      byMaterial.get(material).push({ geometry, matrix, range });
    }
  });
  const out = new THREE.Group();
  out.name = group.name;
  const normalMatrix = new THREE.Matrix3();
  const v = new THREE.Vector3();
  for (const [material, entries] of byMaterial) {
    const position = [];
    const normal = [];
    const uv = [];
    const colour = [];
    const index = [];
    const coloured = Boolean(material.vertexColors);
    for (const { geometry, matrix, range } of entries) {
      normalMatrix.getNormalMatrix(matrix);
      const base = position.length / 3;
      const p = geometry.attributes.position;
      const n = geometry.attributes.normal;
      const t = geometry.attributes.uv;
      const c = geometry.attributes.color;
      for (let k = 0; k < p.count; k += 1) {
        v.fromBufferAttribute(p, k).applyMatrix4(matrix);
        position.push(v.x, v.y, v.z);
        if (n) v.fromBufferAttribute(n, k).applyMatrix3(normalMatrix).normalize();
        else v.set(0, 1, 0);
        normal.push(v.x, v.y, v.z);
        uv.push(t ? t.getX(k) : 0, t ? t.getY(k) : 0);
        if (coloured) colour.push(c ? c.getX(k) : 1, c ? c.getY(k) : 1, c ? c.getZ(k) : 1);
      }
      // A turn that mirrors (a negative scale) would turn the triangles inside out.
      const flip = matrix.determinant() < 0;
      const source = geometry.index ? geometry.index.array : null;
      for (let k = range.start; k < range.start + range.count; k += 3) {
        const a = source ? source[k] : k;
        const b = source ? source[k + 1] : k + 1;
        const cc = source ? source[k + 2] : k + 2;
        if (flip) index.push(base + a, base + cc, base + b);
        else index.push(base + a, base + b, base + cc);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    if (coloured) geometry.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
    geometry.setIndex(index);
    for (const piece of inPieces(THREE, geometry)) {
      piece.clearGroups();
      const mesh = new THREE.Mesh(piece, material);
      mesh.name = `${group.name} (${material.name || 'merged'})`;
      mesh.castShadow = cast && !material.transparent;
      mesh.receiveShadow = true;
      out.add(mesh);
    }
  }
  return out;
}

/** The car's materials, made once; the paint and the lights change. */
function makeMaterials(THREE) {
  const paint = new THREE.MeshPhysicalMaterial({ color: 0x3b2470, metalness: 0.7, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.035 });
  return {
    paint,
    wall: new THREE.MeshStandardMaterial({ color: 0x3b2470, vertexColors: true, metalness: 0.4, roughness: 0.5 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x10161b, metalness: 0, roughness: 0.02, clearcoat: 1, clearcoatRoughness: 0.02, transparent: true, opacity: 0.42, depthWrite: false }),
    roof: new THREE.MeshPhysicalMaterial({ color: 0x040507, metalness: 0.1, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.02 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xdfe3e8, metalness: 1, roughness: 0.07 }),
    black: new THREE.MeshPhysicalMaterial({ color: 0x050506, metalness: 0.2, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.03 }),
    cowl: new THREE.MeshStandardMaterial({ color: 0x0c0c0d, roughness: 0.75 }),
    under: new THREE.MeshStandardMaterial({ color: 0x101012, roughness: 0.92 }),
    inside: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, side: THREE.BackSide }),
    trim: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 }),
    tyre: new THREE.MeshStandardMaterial({ color: 0x18181a, roughness: 0.8 }),
    rim: new THREE.MeshPhysicalMaterial({ color: 0xc3c7cc, metalness: 1, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.05 }),
    barrel: new THREE.MeshStandardMaterial({ color: 0x3a3c40, metalness: 0.9, roughness: 0.45 }),
    disc: new THREE.MeshStandardMaterial({ color: 0x6b6d70, metalness: 0.95, roughness: 0.38 }),
    caliper: new THREE.MeshPhysicalMaterial({ color: 0x7a4cff, metalness: 0.2, roughness: 0.3, clearcoat: 1 }),
    mirror: new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.02 }),
    lens: new THREE.MeshPhysicalMaterial({ color: 0x07080a, metalness: 0.3, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.02 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0x2a2c30, emissive: 0xf4f7ff, emissiveIntensity: 0, roughness: 0.3 }),
    beam: new THREE.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 1, roughness: 0.12, emissive: 0xfff6e8, emissiveIntensity: 0 }),
    tailLens: new THREE.MeshPhysicalMaterial({ color: 0x1a0306, metalness: 0.2, roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.02 }),
    tail: new THREE.MeshStandardMaterial({ color: 0x3a0a0e, emissive: 0xff1a2a, emissiveIntensity: 0, roughness: 0.4 }),
    grille: new THREE.MeshPhysicalMaterial({ color: 0x060607, metalness: 0.4, roughness: 0.14, clearcoat: 1 }),
    intake: new THREE.MeshStandardMaterial({ color: 0x0a0a0b, roughness: 0.6, metalness: 0.2 }),
    well: new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.95, side: THREE.DoubleSide }),
    blackBoth: new THREE.MeshStandardMaterial({ color: 0x0a0a0b, roughness: 0.35, side: THREE.DoubleSide }),
    leather: new THREE.MeshPhysicalMaterial({ color: LEATHER.tan, roughness: 0.55, sheen: 0.4, sheenRoughness: 0.6, sheenColor: 0xffe3c8 }),
    quilted: new THREE.MeshPhysicalMaterial({ color: LEATHER.tan, roughness: 0.55, sheen: 0.4, sheenRoughness: 0.6, sheenColor: 0xffe3c8 }),
    darkLeather: new THREE.MeshPhysicalMaterial({ color: LEATHER.dark, roughness: 0.6, sheen: 0.3, sheenRoughness: 0.7 }),
    carpet: new THREE.MeshStandardMaterial({ color: LEATHER.carpet, roughness: 1 }),
    wood: new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.08 }),
    screen: new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.08, metalness: 0.2, emissive: 0xffffff, emissiveIntensity: 0.7 }),
    glow: new THREE.MeshStandardMaterial({ color: 0x1a1030, emissive: 0x9a7bff, emissiveIntensity: 0.4 }),
    plastic: new THREE.MeshStandardMaterial({ color: 0x1b1b1e, roughness: 0.7 }),
    bay: new THREE.MeshStandardMaterial({ color: 0x232327, roughness: 0.8, side: THREE.DoubleSide }),
    luggage: new THREE.MeshPhysicalMaterial({ color: 0x6e3f24, roughness: 0.5, sheen: 0.3 }),
  };
}

/** This many triangles in a row share a box: near one another, as the car's shapes are laid. */
const IN_A_BOX = 48;

/**
 * A mesh's triangles for lines of sight: in boxes of `IN_A_BOX`, so that a line
 * is tried only against the few it passes. On a headset the car is asked twice
 * a frame where a controller points: tried against all of its 185,000
 * triangles, that took 12 ms each time on a laptop.
 */
function solid(mesh) {
  const { geometry } = mesh;
  const at = geometry.attributes.position.array;
  const index = geometry.index?.array ?? null;
  const count = (index ? index.length : at.length / 3) / 3;
  const boxes = new Float32Array(Math.ceil(count / IN_A_BOX) * 6);
  for (let k = 0; k < boxes.length; k += 6) boxes.fill(Infinity, k, k + 3).fill(-Infinity, k + 3, k + 6);
  for (let i = 0; i < count * 3; i += 1) {
    const p = 3 * (index ? index[i] : i);
    const k = 6 * Math.floor(i / (3 * IN_A_BOX));
    for (let a = 0; a < 3; a += 1) {
      const v = at[p + a];
      if (v < boxes[k + a]) boxes[k + a] = v;
      if (v > boxes[k + a + 3]) boxes[k + a + 3] = v;
    }
  }
  const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  return { mesh, at, index, count, boxes, material };
}

/** What a line (arrays, in the world) meets first of `solids`: `{ solid, distance }` or null. */
function nearestMet(THREE, solids, origin, direction) {
  const start = new THREE.Vector3().fromArray(origin);
  const way = new THREE.Vector3().fromArray(direction).normalize();
  const [back, ray] = [new THREE.Matrix4(), new THREE.Ray()];
  const [a, b, c, hit] = [0, 1, 2, 3].map(() => new THREE.Vector3());
  let best = null;
  for (const one of solids) {
    if (!one.mesh.visible) continue;
    // The line in the part's own axes, its direction as long as the world's
    // unit is there, so that distances along it are the world's.
    back.copy(one.mesh.matrixWorld).invert();
    ray.origin.copy(start).applyMatrix4(back);
    ray.direction.copy(way).transformDirection(back);
    const unit = one.mesh.matrixWorld.getMaxScaleOnAxis();
    const oneSided = one.material.side === THREE.FrontSide;
    const [ox, oy, oz] = [ray.origin.x, ray.origin.y, ray.origin.z];
    const [ix, iy, iz] = [1 / ray.direction.x, 1 / ray.direction.y, 1 / ray.direction.z];
    for (let k = 0; k * 6 < one.boxes.length; k += 1) {
      const p = k * 6;
      const x0 = (one.boxes[p] - ox) * ix;
      const x1 = (one.boxes[p + 3] - ox) * ix;
      const y0 = (one.boxes[p + 1] - oy) * iy;
      const y1 = (one.boxes[p + 4] - oy) * iy;
      const z0 = (one.boxes[p + 2] - oz) * iz;
      const z1 = (one.boxes[p + 5] - oz) * iz;
      const enter = Math.max(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1), 0);
      const leave = Math.min(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1));
      if (enter > leave + 1e-6 || (best && enter * unit > best.distance)) continue;
      for (let t = k * IN_A_BOX; t < Math.min(one.count, (k + 1) * IN_A_BOX); t += 1) {
        a.fromArray(one.at, 3 * (one.index ? one.index[3 * t] : 3 * t));
        b.fromArray(one.at, 3 * (one.index ? one.index[3 * t + 1] : 3 * t + 1));
        c.fromArray(one.at, 3 * (one.index ? one.index[3 * t + 2] : 3 * t + 2));
        if (!ray.intersectTriangle(a, b, c, oneSided, hit)) continue;
        const distance = hit.distanceTo(ray.origin) * unit;
        if (!best || distance < best.distance) best = { solid: one, distance };
      }
    }
  }
  return best;
}

/**
 * The car: `root`, its origin on the ground under its middle, +z its
 * front; its doors, bonnet and boot on hinges (`open`, `toggle`); its
 * paint (`setPaint`) and lights (`setLights`); `update(dt)` swings what is
 * opening. `partAlong(origin, direction)` says which opening a line of
 * sight meets first, in the car's own axes.
 */
export class GrandSaloon {
  constructor(THREE) {
    this.THREE = THREE;
    this.root = new THREE.Group();
    this.root.name = 'grand saloon';
    this.materials = makeMaterials(THREE);
    this.looks = {
      paint: this.materials.paint,
      glass: this.materials.glass,
      roof: this.materials.roof,
      chrome: this.materials.chrome,
      black: this.materials.black,
      cowl: this.materials.cowl,
      under: this.materials.under,
    };
    /** Each opening: its hinge (a group turned about it), how far it is open (0 to 1), and where it is going. */
    this.openings = {};
    /** The meshes a line of sight is tested against, each with the opening it belongs to (or none). */
    this.pickable = [];
    this.paint = PAINTS[0].id;
    this.lights = false;
    this.dress();
    this.build();
    // Its box with everything shut, in its own axes and metres: what a press must meet.
    this.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.root, true);
    this.box = { min: box.min.toArray(), max: box.max.toArray() };
    // Its size as a maker gives it, the mirrors left out: width, height and
    // length (the bumpers stand out past the body's own length).
    const body = new THREE.Box3();
    this.root.traverse((part) => {
      if (part.isMesh && !/ fittings$/.test(part.parent?.name ?? '')) body.expandByObject(part, true);
    });
    this.size = body.getSize(new THREE.Vector3()).toArray();
    this.makeShadow();
    this.makeGlow();
    this.setPaint(this.paint);
    this.setLights(false);
  }

  /**
   * Its own light and shadow: a sun from above, ahead and to its left, whose
   * shadow falls on the real floor (a plane that shows only shadow), and a
   * soft shade right under it, where no sun reaches.
   */
  makeShadow() {
    const THREE = this.THREE;
    const sun = new THREE.DirectionalLight(0xfff4e6, 1.5);
    sun.position.set(2.2, 6, 3);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.radius = 3;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    this.root.add(sun, sun.target);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2),
      new THREE.ShadowMaterial({ opacity: 0.34 }),
    );
    ground.name = 'shadow';
    ground.receiveShadow = true;
    ground.position.y = -0.002;
    this.root.add(ground);
    // The shade under it: darkest under the sills, fading a hand's width beyond.
    const shade = new THREE.Mesh(
      new THREE.PlaneGeometry(CAR.width + 0.5, CAR.length + 0.5).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: 0x000000,
        transparent: true,
        depthWrite: false,
        opacity: 0.72,
        alphaMap: drawn(THREE, 128, 256, (g, w, h) => {
          g.fillStyle = '#000';
          g.fillRect(0, 0, w, h);
          // Blurred by its own shadow, drawn a canvas away so that only the shadow lands.
          g.shadowColor = '#fff';
          g.shadowBlur = w * 0.14;
          g.shadowOffsetX = 2 * w;
          g.fillStyle = '#fff';
          const x = (0.25 / (CAR.width + 0.5)) * w;
          const y = (0.25 / (CAR.length + 0.5)) * h;
          const r = w * 0.18;
          g.beginPath();
          g.roundRect(x - 2 * w, y, w - 2 * x, h - 2 * y, r);
          g.fill();
        }, { colour: false }),
      }),
    );
    shade.name = 'shade';
    shade.renderOrder = -1;
    shade.position.y = 0.001;
    this.root.add(shade);
    this.sun = sun;
    this.ground = ground;
    this.shade = shade;
    this.fitShadow(1);
  }

  /**
   * The sun's own camera, which says where its shadow is worked out, kept
   * round the car as it is made larger or smaller: it is in the world's
   * units, not the car's.
   */
  fitShadow(scale) {
    const view = this.sun.shadow.camera;
    const reach = 3.3 * Math.max(scale, 1e-6);
    view.left = view.bottom = -reach;
    view.right = view.top = reach;
    view.near = 0.05 * reach;
    view.far = 5 * reach;
    view.updateProjectionMatrix();
    this.shadowScale = scale;
  }

  /**
   * The light its lamps throw on the floor: white pools ahead, a red glow
   * behind. Drawn as light, added to what is there, so that over the
   * camera's picture they brighten it and darken nothing.
   */
  makeGlow() {
    const THREE = this.THREE;
    const asLight = {
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    };
    const pool = (colour, draw) => new THREE.MeshBasicMaterial({ color: colour, map: drawn(THREE, 128, 256, draw, { colour: false }), ...asLight });
    const ahead = new THREE.Mesh(
      new THREE.PlaneGeometry(3.2, 3.6).rotateX(-Math.PI / 2),
      pool(0xfff2dc, (g, w, h) => {
        g.fillStyle = '#000';
        g.fillRect(0, 0, w, h);
        for (const x of [0.3, 0.7]) {
          // A pool for each lamp, widening and fading as it goes.
          // The canvas's top row lies nearest the car once the plane is laid flat.
          const shine = g.createRadialGradient(x * w, 0, 0, x * w, 0, h * 0.95);
          shine.addColorStop(0, 'rgba(255,255,255,0.2)');
          shine.addColorStop(0.3, 'rgba(255,255,255,0.08)');
          shine.addColorStop(1, 'rgba(255,255,255,0)');
          g.fillStyle = shine;
          g.globalCompositeOperation = 'lighter';
          g.fillRect(0, 0, w, h);
        }
      }),
    );
    ahead.position.set(0, 0.003, CAR.length / 2 + 1.75);
    const behind = new THREE.Mesh(
      new THREE.PlaneGeometry(2.4, 1.2).rotateX(-Math.PI / 2),
      pool(0xff2030, (g, w, h) => {
        g.fillStyle = '#000';
        g.fillRect(0, 0, w, h);
        // Behind the car its bottom row is nearest.
        const shine = g.createRadialGradient(w / 2, h, 0, w / 2, h, h);
        shine.addColorStop(0, 'rgba(255,255,255,0.22)');
        shine.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = shine;
        g.fillRect(0, 0, w, h);
      }),
    );
    behind.position.set(0, 0.003, -CAR.length / 2 - 0.55);
    this.glow = new THREE.Group();
    this.glow.name = 'glow';
    this.glow.add(ahead, behind);
    this.glow.visible = false;
    this.root.add(this.glow);
  }

  /**
   * What a line from `origin` along `direction` (in the world) meets first
   * on the car: `{ opening, distance }`, `opening` the id of a door, the
   * bonnet or the boot, or null for the rest of it; null where it meets
   * nothing of the car. Its shadow, shade and glow are not the car.
   */
  partAlong(origin, direction) {
    this.root.updateMatrixWorld(true);
    this.solids ??= this.solidParts();
    const met = nearestMet(this.THREE, this.solids, origin, direction);
    return met && { opening: met.solid.opening, distance: met.distance };
  }

  /** Every part a line can meet, with what of the car it opens with, its triangles in boxes (`solid`). */
  solidParts() {
    const skip = new Set([this.ground, this.shade, ...this.glow.children]);
    const solids = [];
    this.root.traverse((mesh) => {
      if (!mesh.isMesh || skip.has(mesh)) return;
      let opening = null;
      for (let part = mesh; part && part !== this.root && !opening; part = part.parent) {
        opening = Object.values(this.openings).find((each) => each.hinge === part)?.name ?? null;
      }
      solids.push({ ...solid(mesh), opening });
    });
    return solids;
  }

  /**
   * How far along the line the car's box (everything shut, grown by
   * `margin` in the world's units) is entered, 0 where it starts inside, or
   * null where it passes the box by.
   */
  boxAlong(origin, direction, margin = 0) {
    const THREE = this.THREE;
    this.root.updateMatrixWorld(true);
    const scale = this.root.scale.x || 1;
    const back = new THREE.Matrix4().copy(this.root.matrixWorld).invert();
    const o = new THREE.Vector3().fromArray(origin).applyMatrix4(back);
    const d = new THREE.Vector3().fromArray(direction).normalize().transformDirection(back);
    const grow = margin / scale;
    const box = new THREE.Box3(new THREE.Vector3().fromArray(this.box.min).subScalar(grow), new THREE.Vector3().fromArray(this.box.max).addScalar(grow));
    if (box.containsPoint(o)) return 0;
    const at = new THREE.Ray(o, d).intersectBox(box, new THREE.Vector3());
    return at ? at.distanceTo(o) * scale : null;
  }

  build() {
    const THREE = this.THREE;
    const skin = makeSkin();
    const panels = makePanels(skin);
    for (const panel of panels) {
      const holder = this.holderFor(panel.name);
      for (const mesh of this.meshesOf(panel)) {
        holder.add(mesh);
        this.pickable.push({ mesh, opening: panel.name === 'body' ? null : panel.name });
      }
    }
    this.root.add(merged(THREE, this.caps()));
    this.root.add(merged(THREE, this.lamps()));
    this.root.add(merged(THREE, this.wheels()));
    this.body.add(merged(THREE, this.cabin(), { cast: false }));
    this.body.add(merged(THREE, this.bays(), { cast: false }));
    // What each door carries: its trim inside, its mirror, its handle.
    for (const name of ['frontLeft', 'rearLeft', 'frontRight', 'rearRight']) {
      const fitted = this.fittings(name);
      fitted.add(this.doorTrim(name));
      const put = merged(THREE, fitted);
      this.openings[name].inner.add(put);
      for (const mesh of put.children) this.pickable.push({ mesh, opening: name });
    }
    for (const { mesh } of this.pickable) {
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mesh.castShadow = materials.every((material) => !material.transparent);
      mesh.receiveShadow = true;
    }
  }

  /** The group a part goes in: the body's, or a hinge's for what opens. */
  holderFor(name) {
    const THREE = this.THREE;
    if (name === 'body') {
      if (!this.body) {
        this.body = new THREE.Group();
        this.body.name = 'body';
        this.root.add(this.body);
      }
      return this.body;
    }
    if (this.openings[name]) return this.openings[name].inner;
    const how = OPENS[name];
    const hinge = new THREE.Group();
    hinge.name = `${name} hinge`;
    const inner = new THREE.Group();
    // The hinge: a door's at its front edge, just outside the skin; the
    // bonnet's at its back edge, under the skin; the boot's at its front.
    let at;
    let axis;
    let angle;
    if (how.kind === 'door') {
      const front = how.to - 0.012;
      const [x] = rowPoint(rowAt('C', 8), how.to);
      at = new THREE.Vector3(how.side * (x * planShare(how.to) + 0.006), 0, front);
      axis = new THREE.Vector3(0, 1, 0);
      angle = -how.side * OPEN_ANGLE.door;
    } else if (how.kind === 'bonnet') {
      at = new THREE.Vector3(0, TOP(how.from) - 0.035, how.from + 0.01);
      axis = new THREE.Vector3(1, 0, 0);
      angle = -OPEN_ANGLE.bonnet;
    } else {
      at = new THREE.Vector3(0, TOP(how.to) - 0.035, how.to - 0.01);
      axis = new THREE.Vector3(1, 0, 0);
      angle = OPEN_ANGLE.boot;
    }
    hinge.position.copy(at);
    inner.position.copy(at).negate();
    hinge.add(inner);
    this.root.add(hinge);
    this.openings[name] = { name, hinge, inner, axis, angle, open: 0, speed: 0, wanted: 0 };
    return inner;
  }

  /** A panel's meshes: its skin in each look, its inside, its edges, and the inner face of what opens. */
  meshesOf(panel) {
    const THREE = this.THREE;
    const meshes = [];
    const looks = [...panel.looks.keys()];
    const index = [];
    const geometry = geometryOf(THREE, panel);
    looks.forEach((look, k) => {
      const triangles = panel.looks.get(look);
      geometry.addGroup(index.length, triangles.length, k);
      index.push(...triangles);
    });
    geometry.setIndex(index);
    for (const piece of inPieces(THREE, geometry)) {
      const skinMesh = new THREE.Mesh(piece, looks.map((look) => this.looks[look]));
      skinMesh.name = `${panel.name} skin`;
      meshes.push(skinMesh);
    }
    if (panel.inside.length) {
      const inside = new THREE.BufferGeometry();
      for (const name of ['position', 'normal', 'color']) inside.setAttribute(name, geometry.getAttribute(name));
      inside.setIndex(panel.inside);
      for (const piece of inPieces(THREE, inside)) {
        piece.clearGroups();
        const mesh = new THREE.Mesh(piece, this.materials.inside);
        mesh.name = `${panel.name} inside`;
        meshes.push(mesh);
      }
    }
    if (panel.walls.index.length) {
      const mesh = new THREE.Mesh(geometryOf(THREE, panel.walls), this.materials.wall);
      mesh.name = `${panel.name} edges`;
      meshes.push(mesh);
    }
    if (panel.inner.index.length) {
      const mesh = new THREE.Mesh(geometryOf(THREE, panel.inner), this.materials.trim);
      mesh.name = `${panel.name} inner face`;
      meshes.push(mesh);
    }
    return meshes;
  }

  /**
   * The faces at the nose and the tail, closing the skin's ends: laid out
   * as a grid between the two sides, leaning as the ends lean and bulging
   * out between them, so that they shade smoothly.
   */
  caps() {
    const THREE = this.THREE;
    const group = new THREE.Group();
    group.name = 'ends';
    const across = 18;
    for (const end of [1, -1]) {
      const position = [];
      for (let r = 0; r <= HALF; r += 1) {
        const { band, share } = ROWS[r];
        for (let k = 0; k <= across; k += 1) position.push(...capPoint(end, band, share, k / across));
      }
      const index = [];
      const w = across + 1;
      for (let r = 0; r < HALF; r += 1) {
        for (let k = 0; k < across; k += 1) {
          const a = r * w + k;
          const b = a + 1;
          const c = a + w;
          const d = c + 1;
          if (end > 0) index.push(a, c, b, b, c, d);
          else index.push(a, b, c, b, d, c);
        }
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
      geometry.setIndex(index);
      geometry.computeVertexNormals();
      const mesh = new THREE.Mesh(geometry, this.materials.paint);
      mesh.name = end > 0 ? 'nose' : 'tail';
      group.add(mesh);
    }
    return group;
  }

  /**
   * A patch lying on the skin: over `z` from `z0` to `z1` on band `band`,
   * from share `f0(u)` to `f1(u)` of its way across (`u` 0 to 1 along it),
   * `lift` out from the skin; on side `side`. Its rows and columns as given.
   */
  patch(band, z0, z1, f0, f1, lift, side, { along = 24, rows = 4 } = {}) {
    const THREE = this.THREE;
    const position = [];
    const normal = [];
    const uv = [];
    for (let a = 0; a <= along; a += 1) {
      const u = a / along;
      const z = lerp(z0, z1, u);
      for (let b = 0; b <= rows; b += 1) {
        const v = b / rows;
        const f = lerp(f0(u), f1(u), v);
        const p = pointAt(band, f, z, side);
        const n = normalAt(band, f, z, side);
        position.push(p[0] + n[0] * lift, p[1] + n[1] * lift, p[2] + n[2] * lift);
        normal.push(...n);
        uv.push(u, v);
      }
    }
    const index = [];
    const w = rows + 1;
    for (let a = 0; a < along; a += 1) {
      for (let b = 0; b < rows; b += 1) {
        const p00 = a * w + b;
        const p10 = p00 + w;
        const p01 = p00 + 1;
        const p11 = p10 + 1;
        // Up the band and along it: outward on the left; the other way round on the right.
        if (side > 0) index.push(p00, p01, p10, p10, p01, p11);
        else index.push(p00, p10, p01, p10, p11, p01);
      }
    }
    return geometryOf(THREE, { position, normal, uv, index });
  }

  /**
   * A strip across an end face: between band `band`'s shares `f0` and `f1`,
   * across from `t0` to `1 - t0` of the face's width (`t0(f)` may say it
   * row by row), `lift` out from it.
   */
  across(end, band, f0, f1, t0, lift, { cols = 24, rows = 4 } = {}) {
    const THREE = this.THREE;
    const edge = typeof t0 === 'function' ? t0 : () => t0;
    const position = [];
    const normal = [];
    const uv = [];
    for (let b = 0; b <= rows; b += 1) {
      const f = lerp(f0, f1, b / rows);
      const t = edge(f);
      for (let a = 0; a <= cols; a += 1) {
        const u = lerp(t, 1 - t, a / cols);
        const p = capPoint(end, band, f, u);
        const n = capNormal(end, band, f, u);
        position.push(p[0] + n[0] * lift, p[1] + n[1] * lift, p[2] + n[2] * lift);
        normal.push(...n);
        uv.push(a / cols, b / rows);
      }
    }
    const index = [];
    const w = cols + 1;
    for (let b = 0; b < rows; b += 1) {
      for (let a = 0; a < cols; a += 1) {
        const p00 = b * w + a;
        const p01 = p00 + 1;
        const p10 = p00 + w;
        const p11 = p10 + 1;
        if (end > 0) index.push(p00, p10, p01, p01, p10, p11);
        else index.push(p00, p01, p10, p01, p11, p10);
      }
    }
    return geometryOf(THREE, { position, normal, uv, index });
  }

  /**
   * Its lamps: slim headlamps on the front corners joined by a blade of
   * light across the nose, and a band of light across the tail wrapping
   * round its corners, each a dark lens with its light inside; the grille,
   * the air intake and the diffuser.
   */
  lamps() {
    const THREE = this.THREE;
    const group = new THREE.Group();
    group.name = 'lamps';
    const m = this.materials;
    const add = (geometry, material, name) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = name;
      group.add(mesh);
      return mesh;
    };
    const nose = STATIONS.nose;
    const tail = STATIONS.tail;
    // Headlamps: in band C's upper part, tapering back from the nose.
    for (const side of [1, -1]) {
      const z0 = 1.98;
      add(this.patch('C', z0, nose - 0.0005, (u) => lerp(0.9, 0.73, smooth(0, 0.7, u)), (u) => lerp(0.93, 0.975, smooth(0, 0.5, u)), 0.003, side), m.lens, 'headlamp');
      // The light along its top edge, and three small lenses below it.
      add(this.patch('C', z0 + 0.04, nose - 0.0005, (u) => lerp(0.915, 0.925, u), (u) => lerp(0.928, 0.955, u), 0.005, side, { rows: 2 }), m.lamp, 'daylight');
      for (let k = 0; k < 3; k += 1) {
        const zc = nose - 0.05 - k * 0.055;
        add(this.patch('C', zc - 0.018, zc + 0.018, () => 0.79, () => 0.86, 0.0045, side, { along: 6, rows: 3 }), m.beam, 'beam');
      }
      // The tail lamp: in band D, wrapping the rear corners.
      add(this.patch('D', tail + 0.0005, -2.2, () => 0.08, (u) => lerp(0.62, 0.4, u), 0.003, side), m.tailLens, 'tail lamp');
      add(this.patch('D', tail + 0.0005, -2.24, () => 0.26, () => 0.36, 0.005, side, { rows: 2 }), m.tail, 'tail light');
    }
    // Across the nose: the blade of light over a dark lens, joining the
    // headlamps; the grille under it, closed, in gloss black with fine
    // slats; the intake low down, and a lip of chrome under that.
    const tight = (inset) => (f) => capShare(1, 'C', f, pointAt('C', f, STATIONS.nose, 1)[0] - inset);
    add(this.across(1, 'C', 0.73, 0.975, tight(0.001), 0.003), m.lens, 'nose lens');
    add(this.across(1, 'C', 0.928, 0.955, tight(0), 0.005, { rows: 2 }), m.lamp, 'blade');
    add(this.across(1, 'C', 0.38, 0.66, (f) => capShare(1, 'C', f, lerp(0.36, 0.44, (f - 0.38) / 0.28)), 0.004, { rows: 6 }), m.grille, 'grille');
    add(this.across(1, 'C', 0.66, 0.675, () => capShare(1, 'C', 0.66, 0.445), 0.005, { rows: 1 }), m.chrome, 'grille top');
    add(this.across(1, 'C', 0.07, 0.22, (f) => capShare(1, 'C', f, lerp(0.42, 0.5, (f - 0.07) / 0.15)), 0.004), m.intake, 'intake');
    add(this.across(1, 'C', 0.045, 0.06, () => capShare(1, 'C', 0.05, 0.5), 0.005, { rows: 1 }), m.chrome, 'lip');
    // Across the tail: its band of light over a dark lens, and the diffuser.
    const tailTight = (inset) => (f) => capShare(-1, 'D', f, pointAt('D', f, STATIONS.tail, 1)[0] - inset);
    add(this.across(-1, 'D', 0.18, 0.46, tailTight(0.001), 0.003), m.tailLens, 'tail lens');
    add(this.across(-1, 'D', 0.28, 0.34, tailTight(0), 0.005, { rows: 2 }), m.tail, 'tail band');
    add(this.across(-1, 'C', 0.02, 0.2, (f) => capShare(-1, 'C', f, lerp(0.62, 0.66, (f - 0.02) / 0.18)), 0.004), m.intake, 'diffuser');
    add(this.across(-1, 'C', 0.2, 0.215, () => capShare(-1, 'C', 0.2, 0.62), 0.005, { rows: 1 }), m.chrome, 'diffuser trim');
    // The wells the wheels turn in.
    for (const z of [STATIONS.frontAxle, STATIONS.rearAxle]) {
      for (const side of [1, -1]) add(this.well(z, side), m.well, 'wheel well');
    }
    return group;
  }

  /** A wheel's well: the arch's lining, from the rocker round over the wheel and down to the rocker, and its inner wall. */
  well(axle, side) {
    const THREE = this.THREE;
    const inner = 0.6;
    const outer = WHEEL.track + 0.12;
    const foot = sideFoot(axle);
    const radius = ARCH - 0.004;
    // From where the arch meets the rocker behind the wheel, over it, to in front.
    const low = Math.asin(clamp((foot - 0.03 - WHEEL.radius) / radius, -1, 1));
    const from = low;
    const to = Math.PI - low;
    const steps = 40;
    const position = [];
    const index = [];
    for (let k = 0; k <= steps; k += 1) {
      const a = lerp(from, to, k / steps);
      const y = WHEEL.radius + radius * Math.sin(a);
      const z = axle + radius * Math.cos(a);
      position.push(side * inner, y, z, side * outer, y, z);
    }
    for (let k = 0; k < steps; k += 1) {
      const a = 2 * k;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    // The wall on its inner side: the arch's shape filled down to the rocker.
    const base = position.length / 3;
    position.push(side * inner, foot - 0.03, axle);
    for (let k = 0; k <= steps; k += 1) {
      const a = lerp(from, to, k / steps);
      position.push(side * inner, WHEEL.radius + radius * Math.sin(a), axle + radius * Math.cos(a));
    }
    for (let k = 0; k < steps; k += 1) index.push(base, base + 1 + k, base + 2 + k);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    return geometry;
  }

  /** Four wheels: tyres, rims of five split spokes, the brakes behind them. */
  wheels() {
    const THREE = this.THREE;
    const group = new THREE.Group();
    group.name = 'wheels';
    const m = this.materials;
    const half = WHEEL.width / 2;
    const R = WHEEL.radius;
    // The tyre's section, turned about its axle.
    const section = [
      [WHEEL.rim - 0.006, -half + 0.012], [WHEEL.rim + 0.02, -half], [0.315, -half - 0.004], [R - 0.022, -half + 0.004], [R - 0.006, -half + 0.022],
      [R, -half + 0.05], [R, half - 0.05], [R - 0.006, half - 0.022], [R - 0.022, half - 0.004], [0.315, half + 0.004], [WHEEL.rim + 0.02, half], [WHEEL.rim - 0.006, half - 0.012],
    ].map(([r, a]) => new THREE.Vector2(r, a));
    const tyre = new THREE.LatheGeometry(section, 96).rotateZ(-Math.PI / 2);
    // The rim's face: five pairs of spokes, its hub dished in.
    const face = this.rimFace();
    const barrel = new THREE.CylinderGeometry(WHEEL.rim - 0.01, WHEEL.rim - 0.01, WHEEL.width - 0.03, 64, 1, true).rotateZ(Math.PI / 2);
    const lip = new THREE.TorusGeometry(WHEEL.rim - 0.004, 0.007, 8, 96).rotateY(Math.PI / 2);
    const disc = new THREE.CylinderGeometry(0.2, 0.2, 0.032, 64).rotateZ(Math.PI / 2);
    const hat = new THREE.CylinderGeometry(0.1, 0.1, 0.05, 32).rotateZ(Math.PI / 2);
    const caliper = new THREE.TorusGeometry(0.168, 0.034, 10, 16, 1.0).scale(1, 1, 1.5).rotateY(Math.PI / 2);
    const cap = new THREE.CylinderGeometry(0.036, 0.036, 0.012, 32).rotateZ(Math.PI / 2);
    for (const [axle, z] of [['front', STATIONS.frontAxle], ['rear', STATIONS.rearAxle]]) {
      for (const side of [1, -1]) {
        const wheel = new THREE.Group();
        wheel.name = `${axle} ${side > 0 ? 'left' : 'right'} wheel`;
        wheel.position.set(side * WHEEL.track, R, z);
        // Its outer face towards +x on the left, -x on the right.
        if (side < 0) wheel.rotation.y = Math.PI;
        const turning = new THREE.Group();
        turning.add(new THREE.Mesh(tyre, m.tyre));
        const rim = new THREE.Mesh(face, m.rim);
        rim.position.x = half - 0.045;
        turning.add(rim);
        const lipMesh = new THREE.Mesh(lip, m.rim);
        lipMesh.position.x = half - 0.02;
        turning.add(lipMesh);
        turning.add(new THREE.Mesh(barrel, m.barrel));
        const capMesh = new THREE.Mesh(cap, m.black);
        capMesh.position.x = half - 0.075;
        turning.add(capMesh);
        // Turned a little, each its own way, as a parked car's are.
        turning.rotation.x = (axle === 'front' ? 0.4 : 1.3) * side;
        wheel.add(turning);
        const discMesh = new THREE.Mesh(disc, m.disc);
        discMesh.position.x = -0.03;
        wheel.add(discMesh);
        const hatMesh = new THREE.Mesh(hat, m.barrel);
        hatMesh.position.x = -0.005;
        wheel.add(hatMesh);
        const caliperMesh = new THREE.Mesh(caliper, m.caliper);
        caliperMesh.position.x = -0.03;
        // Behind the axle and above it, on both sides of the car.
        caliperMesh.rotation.x = side > 0 ? 2.1 : -2.1 + Math.PI;
        wheel.add(caliperMesh);
        group.add(wheel);
      }
    }
    return group;
  }

  /** A rim's face: a disc with five pairs of spokes, its hub dished in, facing +x. */
  rimFace() {
    const THREE = this.THREE;
    const outer = WHEEL.rim - 0.004;
    const shape = new THREE.Shape();
    shape.absarc(0, 0, outer, 0, Math.PI * 2, false);
    const spokeAt = (k) => (k * 2 * Math.PI) / 5;
    const halfWidth = (r) => 0.016 + 0.006 * (1 - r / outer);
    const windowBetween = (a0, a1, r0, r1) => {
      const hole = new THREE.Path();
      const steps = 10;
      // Out along one spoke's edge, round under the rim, back in along the next.
      for (let k = 0; k <= steps; k += 1) {
        const r = lerp(r0, r1, k / steps);
        const a = a0 + halfWidth(r) / r;
        if (k === 0) hole.moveTo(r * Math.cos(a), r * Math.sin(a));
        else hole.lineTo(r * Math.cos(a), r * Math.sin(a));
      }
      const b0 = a0 + halfWidth(r1) / r1;
      const b1 = a1 - halfWidth(r1) / r1;
      for (let k = 1; k <= steps; k += 1) {
        const a = lerp(b0, b1, k / steps);
        hole.lineTo(r1 * Math.cos(a), r1 * Math.sin(a));
      }
      for (let k = 1; k <= steps; k += 1) {
        const r = lerp(r1, r0, k / steps);
        const a = a1 - halfWidth(r) / r;
        hole.lineTo(r * Math.cos(a), r * Math.sin(a));
      }
      const c0 = a1 - halfWidth(r0) / r0;
      const c1 = a0 + halfWidth(r0) / r0;
      for (let k = 1; k < steps; k += 1) {
        const a = lerp(c0, c1, k / steps);
        hole.lineTo(r0 * Math.cos(a), r0 * Math.sin(a));
      }
      hole.closePath();
      return hole;
    };
    const split = 0.12;
    for (let k = 0; k < 5; k += 1) {
      const a = spokeAt(k);
      // The slit between a pair's two spokes, and the window to the next pair.
      shape.holes.push(windowBetween(a - split, a + split, 0.13, outer - 0.026));
      shape.holes.push(windowBetween(a + split, spokeAt(k + 1) - split, 0.085, outer - 0.022));
    }
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.005, bevelSegments: 2, curveSegments: 48 });
    // Dished: the hub sits further in than the rim.
    const position = geometry.attributes.position;
    for (let k = 0; k < position.count; k += 1) {
      const r = Math.hypot(position.getX(k), position.getY(k));
      position.setZ(k, position.getZ(k) - 0.045 * Math.max(0, 1 - r / outer) ** 1.5);
    }
    geometry.computeVertexNormals();
    // Its face, made along +z, turned to face +x.
    geometry.rotateY(Math.PI / 2);
    return geometry;
  }

  /** What door `name` carries outside: a mirror on a front door, and its handle, flush under the shoulder near its back edge. */
  fittings(name) {
    const THREE = this.THREE;
    const m = this.materials;
    const how = OPENS[name];
    const side = how.side;
    const group = new THREE.Group();
    group.name = `${name} fittings`;
    if (name.startsWith('front')) {
      // The mirror, on the black sail at the door's foot.
      const zm = STATIONS.doorFront - 0.085;
      const base = pointAt('E', 0.25, zm, side);
      const mirror = new THREE.Group();
      mirror.position.set(base[0] + side * 0.135, base[1] + 0.055, zm - 0.02);
      const shell = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), m.paint);
      shell.scale.set(0.11, 0.06, 0.055);
      mirror.add(shell);
      const face = new THREE.Mesh(new THREE.CircleGeometry(1, 32), m.mirror);
      face.scale.set(0.1, 0.052, 1);
      face.position.z = -0.03;
      face.rotation.y = Math.PI;
      mirror.add(face);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.025, 0.05), m.black);
      arm.position.set(-side * 0.09, -0.04, 0.01);
      mirror.add(arm);
      group.add(mirror);
    }
    const z = name.startsWith('front') ? STATIONS.doorMeet + 0.2 : STATIONS.doorRear + 0.18;
    const f = 0.86;
    const p = pointAt('C', f, z, side);
    const n = normalAt('C', f, z, side);
    const bar = new THREE.Mesh(new THREE.CapsuleGeometry(0.009, 0.15, 4, 12).rotateX(Math.PI / 2), m.chrome);
    bar.position.set(p[0] + n[0] * 0.004, p[1] + n[1] * 0.004, p[2] + n[2] * 0.004);
    bar.lookAt(bar.position.x + n[0], bar.position.y + n[1], bar.position.z + n[2]);
    bar.rotateZ(Math.PI / 2);
    bar.scale.set(1, 1, 0.5);
    group.add(bar);
    return group;
  }

  /** The pictures the cabin's materials wear: quilting, the wood's grain, the screens. */
  dress() {
    const THREE = this.THREE;
    const m = this.materials;
    const quilt = drawn(THREE, 256, 256, quilting, { colour: false });
    if (quilt) {
      quilt.wrapS = THREE.RepeatWrapping;
      quilt.wrapT = THREE.RepeatWrapping;
      quilt.repeat.set(2, 2);
      m.quilted.bumpMap = quilt;
      m.quilted.bumpScale = 3;
      m.quilted.map = quilt;
    }
    const wood = drawn(THREE, 512, 64, grain);
    if (wood) m.wood.map = wood;
    const screen = drawn(THREE, 1024, 192, screens);
    if (screen) m.screen.emissiveMap = screen;
  }

  /** A mesh of `geometry` in `material`, placed, turned (x, y, z in radians) and named; `into` the group it goes in. */
  piece(into, geometry, material, at, turn = [0, 0, 0], name = '') {
    const THREE = this.THREE;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...at);
    mesh.rotation.set(...turn);
    mesh.name = name;
    into.add(mesh);
    return mesh;
  }

  /**
   * The cabin: the carpet, the sills, the B-pillars, the console, the
   * dashboard with its wood, its glow and its screens, the steering wheel,
   * four seats in quilted leather and the shelf behind them.
   */
  cabin() {
    const THREE = this.THREE;
    const m = this.materials;
    const group = new THREE.Group();
    group.name = 'cabin';
    const box = (w, h, d, r = 0.02, steps = 3) => roundedBox(THREE, w, h, d, Math.min(r, w / 2, h / 2, d / 2), steps);
    // The floor, and the sills under the doors.
    this.piece(group, box(1.6, 0.1, 2.13, 0.02), m.carpet, [0, 0.22, -0.015], undefined, 'floor');
    for (const side of [1, -1]) {
      this.piece(group, box(0.2, 0.18, 2.1, 0.03), m.plastic, [side * 0.82, 0.24, -0.02], undefined, 'sill');
      this.piece(group, box(0.12, 0.004, 0.5, 0.002), m.chrome, [side * 0.84, 0.332, 0.45], undefined, 'tread plate');
      this.piece(group, box(0.12, 0.004, 0.45, 0.002), m.chrome, [side * 0.84, 0.332, -0.6], undefined, 'tread plate');
      // The B-pillar, from the sill up into the roof's rail, inside the doors' frames.
      group.add(this.pillar(STATIONS.doorMeet, side));
    }
    // The console between the front seats, rising to the dash.
    const consoleShape = new THREE.Shape();
    consoleShape.moveTo(-0.3, 0);
    consoleShape.lineTo(-0.3, 0.33);
    consoleShape.quadraticCurveTo(0.2, 0.35, 0.45, 0.4);
    consoleShape.lineTo(0.66, 0.6);
    consoleShape.lineTo(0.66, 0);
    consoleShape.closePath();
    const consoleBody = new THREE.ExtrudeGeometry(consoleShape, { depth: 0.22, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 3, curveSegments: 12 });
    consoleBody.translate(0, 0, -0.11);
    consoleBody.rotateY(-Math.PI / 2);
    this.piece(group, consoleBody, m.darkLeather, [0, 0.27, 0], undefined, 'console');
    this.piece(group, box(0.2, 0.06, 0.34, 0.025), m.leather, [0, 0.62, -0.17], undefined, 'armrest');
    this.piece(group, box(0.16, 0.012, 0.36, 0.005), m.wood, [0, 0.656, 0.2], [0.11, 0, 0], 'console wood');
    const dial = new THREE.CylinderGeometry(0.028, 0.03, 0.03, 40);
    this.piece(group, dial, m.chrome, [0, 0.69, 0.18], [0.11, 0, 0], 'dial');
    this.piece(group, new THREE.CylinderGeometry(0.02, 0.02, 0.004, 32), m.glow, [0, 0.707, 0.18], [0.11, 0, 0], 'dial light');
    // The dashboard: a slab under the windscreen, its face in dark leather,
    // a band of wood across it, a line of light under the wood, vents.
    const dash = box(1.66, 0.3, 0.42, 0.06, 4);
    this.piece(group, dash, m.darkLeather, [0, 0.8, 0.82], undefined, 'dash');
    this.piece(group, box(1.6, 0.05, 0.03, 0.008), m.wood, [0, 0.79, 0.615], undefined, 'dash wood');
    this.piece(group, box(1.6, 0.006, 0.01, 0.002), m.glow, [0, 0.76, 0.612], undefined, 'dash light');
    this.piece(group, box(1.5, 0.02, 0.02, 0.006), m.chrome, [0, 0.86, 0.62], undefined, 'vents');
    this.piece(group, box(1.62, 0.16, 0.2, 0.05), m.darkLeather, [0, 0.62, 0.86], undefined, 'dash lower');
    // The screens: one sheet of glass across the dash, from before the driver to the middle and past it.
    const glass = box(0.9, 0.16, 0.012, 0.01);
    const sheet = this.piece(group, glass, m.black, [0.18, 0.99, 0.66], [0.22, 0, 0], 'screens');
    const face = new THREE.PlaneGeometry(0.88, 0.15);
    // Its picture faces the cabin (-z), with the driver's instruments on the driver's side (+x).
    face.rotateY(Math.PI);
    this.piece(sheet, face, m.screen, [0, 0, -0.0065], undefined, 'screen picture');
    // The steering wheel, before the driver (left-hand drive: on the car's left).
    const wheel = new THREE.Group();
    wheel.name = 'steering wheel';
    wheel.position.set(0.38, 0.86, 0.42);
    wheel.rotation.x = 0.36;
    wheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.017, 16, 64), m.darkLeather));
    const hub = new THREE.Mesh(roundedBox(THREE, 0.12, 0.09, 0.05, 0.02, 3), m.darkLeather);
    hub.position.z = -0.012;
    wheel.add(hub);
    for (const [ax, ay, len] of [[1, -0.25, 0.12], [-1, -0.25, 0.12]]) {
      const spoke = new THREE.Mesh(roundedBox(THREE, len, 0.03, 0.02, 0.008, 2), m.chrome);
      spoke.position.set(ax * 0.115, ay * 0.04, 0.012);
      wheel.add(spoke);
    }
    const lower = new THREE.Mesh(roundedBox(THREE, 0.03, 0.12, 0.02, 0.008, 2), m.darkLeather);
    lower.position.set(0, -0.11, 0.012);
    wheel.add(lower);
    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.3, 16), m.darkLeather);
    column.rotation.x = Math.PI / 2;
    column.position.z = 0.16;
    wheel.add(column);
    group.add(wheel);
    // The seats.
    for (const side of [1, -1]) group.add(this.seat(side * 0.38, 0.0, 'front'));
    for (const side of [1, -1]) group.add(this.seat(side * 0.4, -0.78, 'rear'));
    // The rear armrest between them, and the shelf behind.
    this.piece(group, box(0.26, 0.38, 0.42, 0.05), m.quilted, [0, 0.46, -0.78], undefined, 'rear middle');
    this.piece(group, box(1.62, 0.025, 0.5, 0.01), m.darkLeather, [0, 0.99, -1.52], [-0.06, 0, 0], 'shelf');
    for (const side of [1, -1]) this.piece(group, new THREE.CircleGeometry(0.06, 32), m.chrome, [side * 0.5, 1.004, -1.55], [-Math.PI / 2 - 0.06, 0, 0], 'speaker');
    group.traverse((part) => {
      if (part.isMesh) {
        part.castShadow = true;
        part.receiveShadow = true;
      }
    });
    return group;
  }

  /** A seat at `x`, its cushion's middle at `z`: a cushion, a back leaning back, a headrest, in quilted leather with dark sides. */
  seat(x, z, row) {
    const THREE = this.THREE;
    const m = this.materials;
    const group = new THREE.Group();
    group.name = `${row} seat`;
    group.position.set(x, 0, z);
    const front = row === 'front';
    const width = front ? 0.52 : 0.56;
    const box = (w, h, d, r) => roundedBox(THREE, w, h, d, r, 3);
    // The cushion: its quilted middle between two bolsters.
    this.piece(group, box(width * 0.62, 0.1, 0.5, 0.04), m.quilted, [0, front ? 0.5 : 0.47, 0.02], [-0.06, 0, 0], 'cushion');
    for (const s of [1, -1]) this.piece(group, box(width * 0.2, 0.14, 0.54, 0.05), m.leather, [s * width * 0.41, front ? 0.5 : 0.47, 0.02], [-0.06, 0, 0], 'bolster');
    this.piece(group, box(width, 0.16, 0.5, 0.04), m.darkLeather, [0, front ? 0.39 : 0.36, 0.0], undefined, 'base');
    // The back, leaning back.
    const back = new THREE.Group();
    back.position.set(0, front ? 0.52 : 0.48, -0.25);
    back.rotation.x = front ? -0.3 : -0.22;
    this.piece(back, box(width * 0.62, 0.6, 0.09, 0.04), m.quilted, [0, 0.31, 0.02], undefined, 'back');
    for (const s of [1, -1]) this.piece(back, box(width * 0.2, 0.6, 0.13, 0.05), m.leather, [s * width * 0.41, 0.3, 0.02], [0, s * -0.25, 0], 'back bolster');
    this.piece(back, box(width, 0.62, 0.07, 0.03), m.darkLeather, [0, 0.31, -0.05], undefined, 'shell');
    this.piece(back, box(width * 0.5, 0.18, 0.1, 0.045), m.leather, [0, front ? 0.72 : 0.64, 0.0], undefined, 'headrest');
    if (front) {
      // A screen on its back for whoever sits behind.
      const picture = new THREE.PlaneGeometry(0.2, 0.12);
      picture.rotateY(Math.PI);
      this.piece(back, picture, m.screen, [0, 0.5, -0.087], undefined, 'rear screen');
    }
    group.add(back);
    return group;
  }

  /** The B-pillar on side `side` at `z`: from the sill into the roof's rail, set in behind the doors. */
  pillar(z, side) {
    const THREE = this.THREE;
    const position = [];
    const index = [];
    const rows = [];
    const bands = [['C', 0.08], ['C', 0.3], ['C', 0.6], ['C', 1], ['D', 0.5], ['D', 1], ['E', 0.3], ['E', 0.6], ['E', 1]];
    for (const [band, f] of bands) {
      const p = pointAt(band, f, z, side);
      const n = normalAt(band, f, z, side);
      rows.push({ p, n });
    }
    const half = 0.05;
    const inset = [DEPTH.door + 0.004, DEPTH.door + 0.08];
    // Four corners of its section at each row: front and back, outer and inner.
    for (const { p, n } of rows) {
      for (const dz of [half, -half]) {
        for (const deep of inset) position.push(p[0] - n[0] * deep, p[1] - n[1] * deep, p[2] + dz);
      }
    }
    for (let r = 0; r < rows.length - 1; r += 1) {
      const a = r * 4;
      const b = a + 4;
      // Its outer face, its inner face, its front and its back.
      const faces = [[0, 2], [3, 1], [1, 0], [2, 3]];
      for (const [i, j] of faces) index.push(a + i, b + i, a + j, a + j, b + i, b + j);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, side > 0 ? this.materials.black : this.materials.black);
    mesh.material = this.materials.blackBoth;
    mesh.name = 'B-pillar';
    return mesh;
  }

  /** What is under the bonnet and the lid of the boot: a lined tub in each, a bag in the one at the front, a case in the boot. */
  bays() {
    const THREE = this.THREE;
    const m = this.materials;
    const group = new THREE.Group();
    group.name = 'bays';
    const tub = (x, y0, y1, z0, z1) => {
      const geometry = new THREE.BoxGeometry(2 * x, y1 - y0, z1 - z0);
      // Open at the top: its top's two triangles left out.
      const index = [...geometry.index.array];
      const top = geometry.groups[2];
      index.splice(top.start, top.count);
      geometry.setIndex(index);
      geometry.clearGroups();
      geometry.translate(0, (y0 + y1) / 2, (z0 + z1) / 2);
      return geometry;
    };
    // The front: between the wheels' wells, under the bonnet.
    this.piece(group, tub(0.56, 0.42, 0.82, 1.08, 2.28), m.bay, [0, 0, 0], undefined, 'front bay');
    for (const side of [1, -1]) {
      // A deck from the tub's edge out to the skin, either side.
      const deck = new THREE.PlaneGeometry(0.32, 1.25).rotateX(-Math.PI / 2);
      this.piece(group, deck, m.bay, [side * 0.72, 0.76, 1.68], undefined, 'bay deck');
    }
    this.piece(group, roundedBox(THREE, 0.62, 0.2, 0.42, 0.06, 3), m.luggage, [0, 0.53, 1.62], [0, 0.08, 0], 'bag');
    this.piece(group, roundedBox(THREE, 0.5, 0.025, 0.06, 0.012, 2), m.darkLeather, [0, 0.64, 1.62], [0, 0.08, 0], 'bag handle');
    // The boot.
    this.piece(group, tub(0.84, 0.42, 0.98, -2.34, -1.92), m.bay, [0, 0, 0], undefined, 'boot');
    this.piece(group, new THREE.PlaneGeometry(1.7, 0.6).rotateX(-Math.PI / 2), m.carpet, [0, 0.43, -2.13], undefined, 'boot floor');
    this.piece(group, roundedBox(THREE, 0.7, 0.26, 0.36, 0.05, 3), m.luggage, [0.25, 0.56, -2.13], [0, -0.1, 0], 'case');
    this.piece(group, roundedBox(THREE, 0.3, 0.03, 0.05, 0.012, 2), m.chrome, [0.25, 0.7, -2.13], [0, -0.1, 0], 'case handle');
    group.traverse((part) => {
      if (part.isMesh) part.receiveShadow = true;
    });
    return group;
  }

  /** A door's trim inside: an armrest, a pull, a band of wood with light under it, a speaker. */
  doorTrim(name) {
    const THREE = this.THREE;
    const m = this.materials;
    const how = OPENS[name];
    const side = how.side;
    const group = new THREE.Group();
    group.name = `${name} trim`;
    const z0 = how.from + 0.09;
    const z1 = how.to - (name.startsWith('front') ? 0.2 : 0.08);
    const zc = (z0 + z1) / 2;
    const len = z1 - z0;
    // How far in the door's inner face is, about the elbow's height.
    const innerX = (y) => {
      const f = clamp((y - sideFoot(zc)) / (SHOULDER(zc) - sideFoot(zc)), 0, 1);
      const [x] = pointAt('C', f, zc, 1);
      return x - DEPTH.door;
    };
    const elbow = 0.63;
    const xa = innerX(elbow);
    this.piece(group, roundedBox(THREE, 0.07, 0.05, len * 0.8, 0.022, 3), m.leather, [side * (xa - 0.03), elbow, zc + 0.02], undefined, 'armrest');
    this.piece(group, roundedBox(THREE, 0.012, 0.03, len * 0.95, 0.005, 2), m.wood, [side * (innerX(0.76) - 0.006), 0.76, zc], undefined, 'door wood');
    this.piece(group, roundedBox(THREE, 0.006, 0.004, len * 0.95, 0.002, 2), m.glow, [side * (innerX(0.74) - 0.004), 0.738, zc], undefined, 'door light');
    this.piece(group, roundedBox(THREE, 0.025, 0.02, 0.14, 0.008, 2), m.chrome, [side * (innerX(0.72) - 0.02), 0.72, zc + len * 0.25], undefined, 'pull');
    const speaker = new THREE.CircleGeometry(0.065, 40).rotateY(side > 0 ? -Math.PI / 2 : Math.PI / 2);
    this.piece(group, speaker, m.chrome, [side * (innerX(0.42) - 0.004), 0.42, z1 - 0.12], undefined, 'speaker');
    return group;
  }

  /** The paint (`PAINTS`' id). */
  setPaint(id) {
    const paint = PAINTS.find((each) => each.id === id) ?? PAINTS[0];
    this.paint = paint.id;
    const { paint: material, wall } = this.materials;
    material.color.set(paint.colour);
    material.metalness = paint.metal;
    material.roughness = paint.rough;
    wall.color.set(paint.colour).multiplyScalar(1.4);
  }

  /** Open (`true`) or close an opening; it swings there in `update`. */
  open(id, wanted = true) {
    const opening = this.openings[id];
    if (opening) opening.wanted = wanted ? 1 : 0;
  }

  toggle(id) {
    const opening = this.openings[id];
    if (opening) this.open(id, opening.wanted < 0.5);
  }

  isOpen(id) {
    return Boolean(this.openings[id]) && this.openings[id].wanted > 0.5;
  }

  /** Each frame: what opens or closes swings on, as a spring that settles without bouncing. */
  update(dt) {
    const scale = this.root.scale.x;
    if (scale !== this.shadowScale) this.fitShadow(scale);
    const step = Math.min(dt, 0.1);
    const w = 8 / SWING_S;
    for (const opening of Object.values(this.openings)) {
      const x = opening.open - opening.wanted;
      if (Math.abs(x) < 1e-4 && Math.abs(opening.speed) < 1e-4) {
        if (opening.open !== opening.wanted) this.turn(opening, opening.wanted);
        opening.speed = 0;
        continue;
      }
      const a = -w * w * x - 2 * w * opening.speed;
      opening.speed += a * step;
      this.turn(opening, opening.open + opening.speed * step);
    }
  }

  /** An opening turned on its hinge to `share` of the way open. */
  turn(opening, share) {
    opening.open = share;
    opening.hinge.quaternion.setFromAxisAngle(opening.axis, opening.angle * share);
  }

  /** Its lights on or off: the blade, the headlamps' beams and the tail band lit. */
  setLights(on) {
    this.lights = Boolean(on);
    const m = this.materials;
    m.lamp.emissiveIntensity = on ? 3.2 : 0.05;
    m.beam.emissiveIntensity = on ? 2.4 : 0;
    m.tail.emissiveIntensity = on ? 2.6 : 0.08;
    if (this.glow) this.glow.visible = this.lights;
  }
}

/**
 * Where the car will stand, drawn on the floor before it is placed: its
 * footprint as a band round a rounded rectangle, in its own axes and metres
 * (+z its front), with a chevron at the front to say which way it will face.
 */
export function carOutline(THREE, { colour = 0xeef0ff } = {}) {
  const hw = CAR.width / 2;
  const hl = CAR.length / 2;
  const r = 0.42;
  const band = 0.03;
  const shape = (grow) => {
    const path = new THREE.Shape();
    const w = hw + grow;
    const l = hl + grow;
    const rr = r + grow;
    path.moveTo(-w + rr, -l);
    path.lineTo(w - rr, -l);
    path.quadraticCurveTo(w, -l, w, -l + rr);
    path.lineTo(w, l - rr);
    path.quadraticCurveTo(w, l, w - rr, l);
    path.lineTo(-w + rr, l);
    path.quadraticCurveTo(-w, l, -w, l - rr);
    path.lineTo(-w, -l + rr);
    path.quadraticCurveTo(-w, -l, -w + rr, -l);
    return path;
  };
  const outer = shape(band / 2);
  outer.holes.push(new THREE.Path(shape(-band / 2).getPoints(24).reverse()));
  const material = new THREE.MeshBasicMaterial({ color: colour, side: THREE.DoubleSide, transparent: true, opacity: 0.85, depthWrite: false });
  const group = new THREE.Group();
  group.name = 'car outline';
  // Shapes are drawn in x and y, laid flat with y along the car's +z.
  const flat = (geometry) => geometry.rotateX(Math.PI / 2);
  group.add(new THREE.Mesh(flat(new THREE.ShapeGeometry(outer, 24)), material));
  const chevron = new THREE.Shape();
  chevron.moveTo(-0.32, hl - 0.62);
  chevron.lineTo(0, hl - 0.3);
  chevron.lineTo(0.32, hl - 0.62);
  chevron.lineTo(0.32, hl - 0.74);
  chevron.lineTo(0, hl - 0.42);
  chevron.lineTo(-0.32, hl - 0.74);
  chevron.closePath();
  group.add(new THREE.Mesh(flat(new THREE.ShapeGeometry(chevron)), material));
  group.renderOrder = 2;
  return group;
}

