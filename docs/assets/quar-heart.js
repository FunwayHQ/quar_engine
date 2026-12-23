import { pictureTexture, repainted } from './quar-shared.js?v=bdd4c19e25';

// The heart demo's model (heart-demo.html): a beating heart drawn from
// shapes, its chambers, valves and vessels, what smoking does to one of its
// arteries over the years, the heart attack that follows, and what stopping
// changes and what it does not.
//
// A teaching sketch: the shapes, the colours and the pace of the changes are
// drawn to show the idea, not measured from anyone's heart.
//
// Two frames. The heart's own (`h`): x from the right heart to the left
// (across the septum), y from the apex to the base, z out of the
// four-chamber plane towards the front of the heart; its origin the middle
// of the base, between the mitral and tricuspid valves. All the shapes are
// made there, and the beat moves them there. The model's (`m`), as the lungs
// have it: metres at life size, y up, +z the front of the body, +x the
// body's left (the viewer's right). In the body the heart lies turned: its
// apex down, forward and to the left. Nothing here imports Three.js: the page
// hands it over.

/** How high the top of the stand's rod, where the heart rests on it, stands above the table. */
export const ROD_TOP = 0.072;
/** How far apart two hearts stand side by side, middle to middle. */
export const SIDE_BY_SIDE = 0.2;

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** A repeatable stream of numbers from 0 to 1 (mulberry32). */
function numbers(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// The two frames.

const norm = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// The heart's axes in the model's, as it lies in the body: from base to
// apex down, forward and to the left; the septum facing back and to the
// left, the four-chamber plane facing up and forward.
const APEX_WAY = norm([0.6, -0.68, 0.42]);
const H_Y = APEX_WAY.map((v) => -v);
const H_X = (() => {
  const guess = [0.7, 0, -0.7];
  const along = dot(guess, H_Y);
  return norm(guess.map((v, i) => v - along * H_Y[i]));
})();
const H_Z = cross(H_X, H_Y);
/** The heart's axes in the model's: columns x, y, z of the turn from the heart's frame to the model's. */

/** A point of the model (from the middle of the base) in the heart's frame. */
function toHeart(m) {
  return [dot(m, H_X), dot(m, H_Y), dot(m, H_Z)];
}

// ---------------------------------------------------------------------------
// The shapes, in the heart's frame, in metres.

/** A point given in the body's frame (from the middle of the base), in the heart's. */
const toH = toHeart;
/** A point given in the heart's frame, in the body's. */
function toBody(h) {
  return [0, 1, 2].map((a) => h[0] * H_X[a] + h[1] * H_Y[a] + h[2] * H_Z[a]);
}

/** The left ventricle's long axis: a line along y through here (x, z). */
export const LV_AXIS = [0.012, -0.004];
/** Where the four-chamber cut is made: z in the heart's frame, through both valves to the ventricles. */
export const CUT_Z = -0.003;

/** The valves: where each sits in the heart's frame and how wide it is. */
export const VALVES = {
  mitral: { c: [0.02, 0.001, -0.01], r: 0.014 },
  tricuspid: { c: [-0.028, -0.003, 0.004], r: 0.0145 },
  aortic: { c: [0.003, 0.009, 0.012], r: 0.0118 },
  pulmonary: { c: [-0.002, 0.0056, 0.039], r: 0.0112 },
};

/** The body's own axes (x to its left, y up, z forward), in the heart's frame. */
const BODY_AXES_H = [toH([1, 0, 0]), toH([0, 1, 0]), toH([0, 0, 1])];
/** The atria's middles, in the heart's frame: each above its valve. */
const LA_CENTRE = [0.024, 0.018, -0.016];
const RA_CENTRE = [-0.033, 0.017, -0.004];

/** An ellipsoid turned by `axes` (unit vectors of its own x, y, z, in the heart's frame). */
function ellipsoidOf(c, radii, axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
  return { c, r: radii, u: axes[0], v: axes[1], w: axes[2] };
}
/** One given in the body's frame: its centre, radii along the body's axes, or along axes of its own. */
function bodyEllipsoid(c, radii, axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
  return ellipsoidOf(toH(c), radii, axes.map((a) => toH(norm(a))));
}
/** Axes for a shape that runs along `along` and lies flat across `flat` (body frame). */
function axesAlong(along, facing) {
  const u = norm(along);
  const a = dot(facing, u);
  const n = norm(facing.map((f, i) => f - a * u[i]));
  return [u, n, cross(u, n)];
}

/**
 * A flat pouch of a few lobes: each given in the body's frame as centre,
 * radii (long, thin, wide), the way it runs and the way its flat side
 * faces. With a sphere round them all, to tell quickly that a point is far.
 */
function auricle(lobes) {
  const list = lobes.map(([c, r, along, facing]) => bodyEllipsoid(c, r, axesAlong(along, facing)));
  const centre = [0, 1, 2].map((a) => list.reduce((sum, e) => sum + e.c[a], 0) / list.length);
  list.centre = centre;
  list.reach = Math.max(...list.map((e) => Math.hypot(...e.c.map((v, a) => v - centre[a])) + Math.max(...e.r)));
  return list;
}

/** Distance to an ellipsoid, as near as it matters near its surface (negative inside). */
function ellipsoidDistance(e, x, y, z, grow = 0) {
  const dx = x - e.c[0], dy = y - e.c[1], dz = z - e.c[2];
  const rx = e.r[0] + grow, ry = e.r[1] + grow, rz = e.r[2] + grow;
  const lx = (dx * e.u[0] + dy * e.u[1] + dz * e.u[2]) / rx;
  const ly = (dx * e.v[0] + dy * e.v[1] + dz * e.v[2]) / ry;
  const lz = (dx * e.w[0] + dy * e.w[1] + dz * e.w[2]) / rz;
  const k0 = Math.sqrt(lx * lx + ly * ly + lz * lz);
  const qx = lx / rx, qy = ly / ry, qz = lz / rz;
  const k1 = Math.sqrt(qx * qx + qy * qy + qz * qz);
  return k1 > 1e-9 ? (k0 * (k0 - 1)) / k1 : -Math.min(rx, ry, rz);
}

function smin(a, b, k) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
function smax(a, b, k) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + h * h * k * 0.25;
}

/** A round-ended cone from a (radius ra) to b (radius rb); cut flat at b if `flatEnd`. */
function segment(a, b, ra, rb, { flatEnd = false } = {}) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const length2 = dot(d, d);
  return {
    ax: a[0], ay: a[1], az: a[2], dx: d[0], dy: d[1], dz: d[2], length2, length: Math.sqrt(length2), ra, rb, flatEnd,
    bx: b[0], by: b[1], bz: b[2],
    lo: [Math.min(a[0], b[0]) - Math.max(ra, rb), Math.min(a[1], b[1]) - Math.max(ra, rb), Math.min(a[2], b[2]) - Math.max(ra, rb)],
    hi: [Math.max(a[0], b[0]) + Math.max(ra, rb), Math.max(a[1], b[1]) + Math.max(ra, rb), Math.max(a[2], b[2]) + Math.max(ra, rb)],
  };
}

/** Distance from a point to a tapered segment (negative inside). */
function segmentDistance(s, x, y, z) {
  const px = x - s.ax, py = y - s.ay, pz = z - s.az;
  let t = s.length2 > 0 ? (px * s.dx + py * s.dy + pz * s.dz) / s.length2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = px - s.dx * t, qy = py - s.dy * t, qz = pz - s.dz * t;
  let d = Math.sqrt(qx * qx + qy * qy + qz * qz) - (s.ra + (s.rb - s.ra) * t);
  if (s.flatEnd) {
    const beyond = ((x - s.bx) * s.dx + (y - s.by) * s.dy + (z - s.bz) * s.dz) / s.length;
    if (beyond > d) d = beyond;
  }
  return d;
}

/**
 * How far a segment set looks: further than this, a point is simply "far"
 * from it. Further than the mesher ever needs to know (MISS of the largest
 * block's half diagonal).
 */
const SEGMENT_REACH = 0.014;
const FAR = 0.05;

/**
 * Segments sorted into a grid of boxes, so that a point looks only at those
 * near it. `nearest` gives the distance to the nearest (FAR when none is
 * within SEGMENT_REACH).
 */
function segmentSet(list) {
  const box = 0.008;
  const buckets = new Map();
  for (const s of list) {
    const lo = s.lo.map((v) => Math.floor((v - SEGMENT_REACH) / box));
    const hi = s.hi.map((v) => Math.floor((v + SEGMENT_REACH) / box));
    for (let k = lo[2]; k <= hi[2]; k += 1) {
      for (let j = lo[1]; j <= hi[1]; j += 1) {
        for (let i = lo[0]; i <= hi[0]; i += 1) {
          const key = (i + 512) * 1048576 + (j + 512) * 1024 + (k + 512);
          let bucket = buckets.get(key);
          if (!bucket) buckets.set(key, (bucket = []));
          bucket.push(s);
        }
      }
    }
  }
  return {
    list,
    nearest(x, y, z) {
      const key = (Math.floor(x / box) + 512) * 1048576 + (Math.floor(y / box) + 512) * 1024 + (Math.floor(z / box) + 512);
      const bucket = buckets.get(key);
      let best = FAR;
      if (!bucket) return best;
      for (let i = 0; i < bucket.length; i += 1) {
        const d = segmentDistance(bucket[i], x, y, z);
        if (d < best) best = d;
      }
      return best;
    },
  };
}

/** Arteries carrying blood from the left heart are drawn red; from the right heart, and the veins into it, blue (as anatomical models colour them). */
const RED = 1;
const BLUE = 2;

/**
 * The great vessels, in the body's frame from the middle of the base: each a
 * line of points with radii, the wall's thickness, and the heart's side it
 * belongs to. All are cut a little way from the heart, open.
 */
function greatVessels() {
  const av = toBody(VALVES.aortic.c);
  const pv = toBody(VALVES.pulmonary.c);
  const la = toBody(LA_CENTRE);
  const ra = toBody(RA_CENTRE);
  const from = (base, x, y, z) => [base[0] + x, base[1] + y, base[2] + z];
  const arch = (x, y, z) => from(av, x, y, z);
  return [
    // The aorta: its root swollen by the three sinuses behind the valve, up
    // and to the right as the ascending aorta, over the pulmonary arteries
    // as the arch, back and to the left, and cut where it turns down.
    {
      name: 'aorta', kind: RED, wall: 0.0022, side: 'left',
      points: [
        [arch(0, -0.004, 0), 0.0128], [arch(-0.001, 0.006, 0.002), 0.0152], [arch(-0.004, 0.02, 0.005), 0.0138],
        [arch(-0.008, 0.038, 0.006), 0.0142], [arch(-0.008, 0.055, 0.001), 0.0138], [arch(-0.002, 0.066, -0.011), 0.0132],
        [arch(0.009, 0.068, -0.026), 0.0125], [arch(0.018, 0.06, -0.039), 0.012], [arch(0.022, 0.045, -0.046), 0.0116],
        [arch(0.023, 0.03, -0.049), 0.0114],
      ],
    },
    // Its three branches, cut a little way up: the brachiocephalic trunk,
    // the left common carotid and the left subclavian.
    {
      name: 'brachiocephalic trunk', kind: RED, wall: 0.0016, side: 'left',
      points: [[arch(-0.006, 0.058, -0.004), 0.0066], [arch(-0.013, 0.08, -0.003), 0.0062], [arch(-0.018, 0.096, -0.003), 0.006]],
    },
    {
      name: 'left common carotid', kind: RED, wall: 0.0014, side: 'left',
      points: [[arch(0.003, 0.064, -0.017), 0.0048], [arch(0.004, 0.084, -0.018), 0.0045], [arch(0.005, 0.1, -0.019), 0.0044]],
    },
    {
      name: 'left subclavian', kind: RED, wall: 0.0014, side: 'left',
      points: [[arch(0.012, 0.062, -0.03), 0.0054], [arch(0.018, 0.08, -0.034), 0.0051], [arch(0.025, 0.094, -0.036), 0.0049]],
    },
    // The pulmonary trunk: up and back from the top of the right ventricle
    // to where it divides under the arch.
    {
      name: 'pulmonary trunk', kind: BLUE, wall: 0.0018, side: 'right',
      points: [[from(pv, 0, -0.003, 0.001), 0.0118], [from(pv, 0, 0.006, 0.0), 0.0132], [from(pv, 0.002, 0.018, -0.008), 0.0128], [from(pv, 0.0, 0.026, -0.02), 0.0118]],
    },
    {
      name: 'right pulmonary artery', kind: BLUE, wall: 0.0016, side: 'right',
      points: [[from(pv, 0.0, 0.026, -0.02), 0.0096], [from(pv, -0.018, 0.028, -0.034), 0.009], [from(pv, -0.04, 0.026, -0.042), 0.0086], [from(pv, -0.058, 0.022, -0.046), 0.0084]],
    },
    {
      name: 'left pulmonary artery', kind: BLUE, wall: 0.0016, side: 'right',
      points: [[from(pv, 0.0, 0.026, -0.02), 0.0094], [from(pv, 0.014, 0.031, -0.03), 0.0088], [from(pv, 0.026, 0.03, -0.04), 0.0086]],
    },
    // The venae cavae into the right atrium, from above and from below.
    {
      name: 'superior vena cava', kind: BLUE, wall: 0.0016, side: 'right',
      points: [[from(ra, 0.0, 0.016, -0.009), 0.0098], [from(ra, 0.001, 0.045, -0.011), 0.0098], [from(ra, 0.002, 0.075, -0.012), 0.0096]],
    },
    {
      name: 'inferior vena cava', kind: BLUE, wall: 0.0016, side: 'right',
      points: [[from(ra, 0.002, -0.014, -0.014), 0.0118], [from(ra, 0.003, -0.032, -0.017), 0.0118], [from(ra, 0.004, -0.045, -0.019), 0.0116]],
    },
    // The four pulmonary veins into the back of the left atrium, two from
    // each lung.
    ...[
      [[-0.019, 0.009, -0.011], [-0.047, 0.015, -0.017]],
      [[-0.018, -0.008, -0.012], [-0.044, -0.014, -0.019]],
      [[0.017, 0.01, -0.012], [0.045, 0.016, -0.017]],
      [[0.018, -0.007, -0.013], [0.045, -0.012, -0.019]],
    ].map(([a, b]) => {
      // Cut short, a centimetre and a half or so out of the atrium.
      const end = [a[0] + (b[0] - a[0]) * 0.72, a[1] + (b[1] - a[1]) * 0.72, a[2] + (b[2] - a[2]) * 0.72 - 0.006];
      const middle = [(a[0] + end[0]) / 2, (a[1] + end[1]) / 2, (a[2] + end[2]) / 2];
      return {
        name: 'pulmonary vein', kind: RED, wall: 0.0014, side: 'left',
        points: [[from(la, ...a), 0.0068], [from(la, ...middle), 0.0064], [from(la, ...end), 0.0062]],
      };
    }),
  ];
}

/**
 * Everything the heart is made of, as shapes in the heart's frame. `cell` is
 * the size of the grid it will be drawn on: no wall is thinner than 2.2 of
 * them (a thinner one would come out full of holes).
 */
function anatomy(cell = 0.0013) {
  const least = 2.2 * cell;
  const v = VALVES;
  const shapes = {
    // The ventricles, as the left's blunt cone and the right's crescent round it.
    lv: ellipsoidOf([0.012, -0.03, -0.004], [0.031, 0.06, 0.03]),
    lvCavity: ellipsoidOf([0.013, -0.026, -0.004], [0.0205, 0.054, 0.0195]),
    rv: ellipsoidOf([-0.005, -0.022, -0.003], [0.04, 0.052, 0.029]),
    rvWall: Math.max(0.0042, least),
    // The atria, sitting on the ventricles' base above their valves, their
    // radii along the body's axes: the left one at the back, wide across and
    // flattened; the right one at the right side, tall between the two venae
    // cavae.
    la: ellipsoidOf(LA_CENTRE, [0.029, 0.019, 0.02], BODY_AXES_H),
    ra: ellipsoidOf(RA_CENTRE, [0.02, 0.026, 0.021], BODY_AXES_H),
    atrialWall: Math.max(0.003, least),
    // The auricles: flat pouches with a few lobes, the right one over the
    // root of the aorta, the left one beside the pulmonary trunk.
    raa: auricle([
      [[-0.027, 0.019, 0.025], [0.013, 0.0068, 0.012], [0.8, 0.25, 0.2], [-0.35, 0.15, 1]],
      [[-0.015, 0.024, 0.024], [0.011, 0.0058, 0.0095], [1, 0.1, -0.35], [-0.2, 0.25, 1]],
      [[-0.006, 0.028, 0.02], [0.0078, 0.0048, 0.007], [0.8, 0.3, -0.7], [0.5, 0.2, 1]],
      [[-0.021, 0.027, 0.029], [0.0068, 0.0045, 0.0062], [0.6, 0.7, 0.1], [-0.2, 0.1, 1]],
    ]),
    laa: auricle([
      [[0.024, 0.016, -0.02], [0.011, 0.0058, 0.0095], [0.45, 0.15, 0.9], [0.95, 0.1, -0.3]],
      [[0.031, 0.02, -0.008], [0.0095, 0.005, 0.0082], [0.25, 0.3, 1], [1, -0.1, -0.15]],
      [[0.031, 0.025, 0.003], [0.0068, 0.0042, 0.0062], [-0.15, 0.35, 1], [1, 0.1, 0.1]],
      [[0.036, 0.013, -0.006], [0.0065, 0.004, 0.0058], [0.3, -0.5, 0.8], [1, 0, -0.2]],
    ]),
  };
  const segments = { outer: [], left: [], right: [], muscle: [], red: [], redLumen: [], blue: [], blueLumen: [], fat: [] };
  // The outflow tracts: the right ventricle's funnel (the infundibulum) up
  // to the pulmonary valve, and the left's up to the aortic valve.
  const rvot = [-0.012, -0.016, 0.018];
  segments.outer.push(segment(rvot, v.pulmonary.c, 0.0168, 0.0118 + Math.max(0.002, least)));
  segments.right.push(segment(rvot, [v.pulmonary.c[0], v.pulmonary.c[1] + 0.003, v.pulmonary.c[2]], 0.0122, v.pulmonary.r));
  segments.left.push(segment([0.011, -0.016, 0.0], v.aortic.c, 0.0108, v.aortic.r));
  // Inside the auricles.
  // Papillary muscles holding the valves' cords: two in the left ventricle,
  // the right's anterior one, and the moderator band across to it.
  segments.muscle.push(
    segment([0.031, -0.056, 0.008], [0.026, -0.032, 0.006], 0.0062, 0.0042),
    segment([0.022, -0.058, -0.018], [0.019, -0.034, -0.014], 0.0062, 0.0042),
    segment([-0.034, -0.044, 0.016], [-0.031, -0.026, 0.012], 0.0052, 0.0034),
    segment([-0.011, -0.04, 0.008], [-0.033, -0.043, 0.015], 0.0026, 0.0026),
  );
  // The great vessels: outside and inside, and the lumen carried on past
  // the cut end, which leaves it open.
  const lines = [];
  for (const vessel of greatVessels()) {
    const points = vessel.points.map(([p, r]) => [toH(p), r]);
    const wall = Math.max(vessel.wall, least);
    lines.push({ ...vessel, points, wall });
    const outer = vessel.kind === RED ? segments.red : segments.blue;
    const lumen = vessel.kind === RED ? segments.redLumen : segments.blueLumen;
    for (let i = 0; i + 1 < points.length; i += 1) {
      const last = i + 2 === points.length;
      const [a, ra] = points[i];
      const [b, rb] = points[i + 1];
      outer.push(segment(a, b, ra, rb, { flatEnd: last }));
      const way = norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
      const past = last ? [b[0] + way[0] * 0.01, b[1] + way[1] * 0.01, b[2] + way[2] * 0.01] : b;
      lumen.push(segment(a, past, ra - wall, (last ? ra : rb) - wall));
    }
  }
  return { shapes, segments, lines, cell };
}

// The parts of the distance a point can be asked for: the chambers' outside,
// the fat, the vessels' outsides (red, blue), the insides of the left and
// right heart, the muscle in the cavities, and the whole.
const PART_COUNT = 9;
const P_BODY = 0, P_FAT = 1, P_RED = 2, P_BLUE = 3, P_LEFT = 4, P_RIGHT = 5, P_MUSCLE = 6, P_ALL = 7, P_OUTER = 8;

/** The smooth union of an auricle's lobes, grown (or shrunk) by `grow`. */
function lobes(list, x, y, z, grow) {
  // Far from all of them: as far as the sphere round them (no further than
  // they are, which is all that is asked so far off).
  const far = Math.hypot(x - list.centre[0], y - list.centre[1], z - list.centre[2]) - list.reach - grow;
  if (far > 0.01) return far;
  let d = ellipsoidDistance(list[0], x, y, z, grow);
  for (let i = 1; i < list.length; i += 1) d = smin(d, ellipsoidDistance(list[i], x, y, z, grow), 0.0035);
  return d;
}

function makeField(made) {
  const s = made.shapes;
  const sets = {};
  for (const key of Object.keys(made.segments)) sets[key] = segmentSet(made.segments[key]);
  const mitral = VALVES.mitral, tricuspid = VALVES.tricuspid;
  /** The heart's solid (muscle and the vessels' walls): negative inside. Fills `parts` if given. */
  return function field(x, y, z, parts) {
    // The ventricles: the left a blunt cone, the right a crescent round its
    // front and right; both end at the base.
    const lvOut = ellipsoidDistance(s.lv, x, y, z);
    const rvOut = ellipsoidDistance(s.rv, x, y, z);
    let body = smax(smin(lvOut, rvOut, 0.006), y - 0.005, 0.01);
    // The outflow funnel, the atria above, the auricles.
    body = smin(body, sets.outer.nearest(x, y, z), 0.006);
    const laOut = ellipsoidDistance(s.la, x, y, z);
    const raOut = ellipsoidDistance(s.ra, x, y, z);
    const raa = lobes(s.raa, x, y, z, 0);
    const laa = lobes(s.laa, x, y, z, 0);
    const atria = smin(smin(laOut, raOut, 0.006), Math.min(raa, laa), 0.005);
    body = smin(body, atria, 0.008);
    const fat = sets.fat.nearest(x, y, z);
    const red = sets.red.nearest(x, y, z);
    const blue = sets.blue.nearest(x, y, z);
    let outer = smin(body, fat, 0.004);
    outer = smin(outer, Math.min(red, blue), 0.004);

    // The chambers' insides, kept inside the outer surface by a wall's
    // thickness. The right ventricle's lies outside the left ventricle,
    // whose wall is the septum.
    const lvCav = smax(ellipsoidDistance(s.lvCavity, x, y, z), y, 0.006);
    const rvCav = smax(smax(rvOut + s.rvWall, -lvOut, 0.004), y + 0.001, 0.006);
    const w = s.atrialWall;
    const laCav = smin(laOut + w, lobes(s.laa, x, y, z, -w), 0.004);
    let raCav = smin(raOut + w, lobes(s.raa, x, y, z, -w), 0.004);
    raCav = smax(raCav, -(laOut + 0.0005), 0.002);
    const mv = Math.max(Math.hypot(x - mitral.c[0], z - mitral.c[2]) - mitral.r, Math.abs(y - mitral.c[1] - 0.003) - 0.009);
    const tv = Math.max(Math.hypot(x - tricuspid.c[0], z - tricuspid.c[2]) - tricuspid.r, Math.abs(y - tricuspid.c[1] - 0.003) - 0.009);
    let left = smin(smin(lvCav, laCav, 0.004), mv, 0.004);
    left = smin(left, sets.left.nearest(x, y, z), 0.004);
    let right = smin(smin(rvCav, raCav, 0.004), tv, 0.004);
    right = smin(right, sets.right.nearest(x, y, z), 0.004);
    // Never through the outer wall (measured without the base's cap, which
    // the openings between atria and ventricles pass through).
    const inside = smin(smin(lvOut, rvOut, 0.006), atria, 0.008) + Math.min(w, s.rvWall) * 0.9;
    left = Math.max(left, inside);
    right = Math.max(right, inside);
    left = smin(left, sets.redLumen.nearest(x, y, z), 0.003);
    right = smin(right, sets.blueLumen.nearest(x, y, z), 0.003);
    const cavity = Math.min(left, right);

    let solid = smax(outer, -cavity, 0.0015);
    // The muscles inside the ventricles, never out through the wall.
    const muscle = Math.max(sets.muscle.nearest(x, y, z), body + 0.003);
    solid = smin(solid, muscle, 0.003);
    if (parts) {
      parts[P_BODY] = body;
      parts[P_FAT] = fat;
      parts[P_RED] = red;
      parts[P_BLUE] = blue;
      parts[P_LEFT] = left;
      parts[P_RIGHT] = right;
      parts[P_MUSCLE] = muscle;
      parts[P_ALL] = solid;
      parts[P_OUTER] = outer;
    }
    return solid;
  };
}

/** The point on a part's surface nearest `p`, found by stepping along the field's slope. */
function ontoSurface(field, p, { steps = 12, part = P_BODY } = {}) {
  const parts = new Float64Array(PART_COUNT);
  const at = (x, y, z) => {
    field(x, y, z, parts);
    return parts[part];
  };
  let [x, y, z] = p;
  const e = 0.0004;
  const slope = () => {
    const gx = (at(x + e, y, z) - at(x - e, y, z)) / (2 * e);
    const gy = (at(x, y + e, z) - at(x, y - e, z)) / (2 * e);
    const gz = (at(x, y, z + e) - at(x, y, z - e)) / (2 * e);
    return [gx, gy, gz];
  };
  for (let i = 0; i < steps; i += 1) {
    const d = at(x, y, z);
    if (Math.abs(d) < 1e-6) break;
    const [gx, gy, gz] = slope();
    const g2 = gx * gx + gy * gy + gz * gz || 1;
    x -= (d * gx) / g2;
    y -= (d * gy) / g2;
    z -= (d * gz) / g2;
  }
  return { point: [x, y, z], normal: norm(slope()), distance: at(x, y, z) };
}

// ---------------------------------------------------------------------------
// From distances to a surface: the field is sampled on a grid, finely only
// near the surface, and a vertex is put in every cell the surface passes
// through (surface nets), joined across the grid's edges it crosses.

/** Cells along a block's side: the field is first sampled at the blocks' corners, then halved down to cells only where the surface may be. */
const BLOCK = 8;
/** How far a cube's corners must all be from the surface, as a share of its half-diagonal, for the surface to be taken to miss it. */
const MISS = 1.35;

/**
 * The surface where `field` is zero within `box` (`[x0, y0, z0, x1, y1, z1]`),
 * on a grid of `cell` metres: positions and triangles. `field` is negative
 * inside, and about a distance near the surface.
 */
export function meshField(field, box, cell) {
  const n = [0, 1, 2].map((a) => Math.ceil((box[a + 3] - box[a]) / cell / BLOCK) * BLOCK + 1);
  const [nx, ny, nz] = n;
  const sy = nx, sz = nx * ny;
  const values = new Float32Array(nx * ny * nz).fill(NaN);
  const x0 = box[0], y0 = box[1], z0 = box[2];
  const sample = (i, j, k) => {
    const at = i + j * sy + k * sz;
    let v = values[at];
    if (v !== v) {
      v = field(x0 + i * cell, y0 + j * cell, z0 + k * cell);
      values[at] = v;
    }
    return v;
  };
  // Cubes of the grid halved down to single cells wherever the surface may
  // pass through them; the cells reached are the ones to look at.
  const ready = [];
  const refine = (i0, j0, k0, size) => {
    let inside = false, outside = false, nearest = Infinity;
    for (let c = 0; c < 8; c += 1) {
      const v = sample(i0 + (c & 1) * size, j0 + ((c >> 1) & 1) * size, k0 + ((c >> 2) & 1) * size);
      if (v < 0) inside = true;
      else outside = true;
      const a = Math.abs(v);
      if (a < nearest) nearest = a;
    }
    if (!(inside && outside) && nearest > MISS * size * cell * 0.866) return;
    if (size === 1) {
      ready.push(i0, j0, k0);
      return;
    }
    const half = size / 2;
    for (let c = 0; c < 8; c += 1) refine(i0 + (c & 1) * half, j0 + ((c >> 1) & 1) * half, k0 + ((c >> 2) & 1) * half, half);
  };
  for (let k = 0; k + 1 < nz; k += BLOCK) {
    for (let j = 0; j + 1 < ny; j += BLOCK) {
      for (let i = 0; i + 1 < nx; i += BLOCK) refine(i, j, k, BLOCK);
    }
  }
  // A vertex in every cell the surface passes through: where the crossings
  // of its edges are, on average.
  const cellVertex = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
  const cx = 1, cy = nx - 1, cz = (nx - 1) * (ny - 1);
  const positions = [];
  const cells = [];
  const corner = new Float32Array(8);
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let b = 0; b < ready.length; b += 3) {
    const i = ready[b], j = ready[b + 1], k = ready[b + 2];
    let mask = 0;
    for (let c = 0; c < 8; c += 1) {
      const v = values[(i + (c & 1)) + (j + ((c >> 1) & 1)) * sy + (k + ((c >> 2) & 1)) * sz];
      corner[c] = v;
      if (v < 0) mask |= 1 << c;
    }
    if (mask === 0 || mask === 255) continue;
    let px = 0, py = 0, pz = 0, count = 0;
    for (const [a, e] of EDGES) {
      const va = corner[a], vb = corner[e];
      if ((va < 0) === (vb < 0)) continue;
      const t = va / (va - vb);
      px += (a & 1) + ((e & 1) - (a & 1)) * t;
      py += ((a >> 1) & 1) + (((e >> 1) & 1) - ((a >> 1) & 1)) * t;
      pz += ((a >> 2) & 1) + (((e >> 2) & 1) - ((a >> 2) & 1)) * t;
      count += 1;
    }
    cellVertex[i * cx + j * cy + k * cz] = positions.length / 3;
    positions.push(x0 + (i + px / count) * cell, y0 + (j + py / count) * cell, z0 + (k + pz / count) * cell);
    cells.push(i, j, k);
  }
  // Faces: across every grid edge the surface crosses, the four cells about it.
  const index = [];
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    const p = positions;
    const d02 = (p[a * 3] - p[c * 3]) ** 2 + (p[a * 3 + 1] - p[c * 3 + 1]) ** 2 + (p[a * 3 + 2] - p[c * 3 + 2]) ** 2;
    const d13 = (p[b * 3] - p[d * 3]) ** 2 + (p[b * 3 + 1] - p[d * 3 + 1]) ** 2 + (p[b * 3 + 2] - p[d * 3 + 2]) ** 2;
    let tris = d02 <= d13 ? [a, b, c, a, c, d] : [a, b, d, b, c, d];
    if (flip) tris = [tris[0], tris[2], tris[1], tris[3], tris[5], tris[4]];
    index.push(...tris);
  };
  const cellAt = (i, j, k) => (i < 0 || j < 0 || k < 0 || i >= nx - 1 || j >= ny - 1 || k >= nz - 1 ? -1 : cellVertex[i * cx + j * cy + k * cz]);
  for (let v = 0; v < cells.length; v += 3) {
    const i = cells[v], j = cells[v + 1], k = cells[v + 2];
    // The cell's lowest corner is the point (i, j, k); its three edges from
    // there are each shared by this cell and three others.
    const here = values[i + j * sy + k * sz] < 0;
    if (here !== (values[i + 1 + j * sy + k * sz] < 0)) {
      quad(cellAt(i, j - 1, k - 1), cellAt(i, j, k - 1), cellAt(i, j, k), cellAt(i, j - 1, k), !here);
    }
    if (here !== (values[i + (j + 1) * sy + k * sz] < 0)) {
      quad(cellAt(i - 1, j, k - 1), cellAt(i - 1, j, k), cellAt(i, j, k), cellAt(i, j, k - 1), !here);
    }
    if (here !== (values[i + j * sy + (k + 1) * sz] < 0)) {
      quad(cellAt(i - 1, j - 1, k), cellAt(i, j - 1, k), cellAt(i, j, k), cellAt(i - 1, j, k), !here);
    }
  }
  return { positions: new Float32Array(positions), index: new Uint32Array(index) };
}

// ---------------------------------------------------------------------------
// The grooves between the chambers, the fat in them, and the coronary
// vessels along them.

/** Where a ray from `origin` along `way` first leaves a part (inside it at the start), or null. */
function leaving(field, origin, way, part = P_BODY, reach = 0.09) {
  const parts = new Float64Array(PART_COUNT);
  const at = (t) => {
    field(origin[0] + way[0] * t, origin[1] + way[1] * t, origin[2] + way[2] * t, parts);
    return parts[part];
  };
  const step = 0.002;
  let before = at(0);
  for (let t = step; t <= reach; t += step) {
    const value = at(t);
    if (before < 0 && value >= 0) {
      let a = t - step, b = t;
      for (let i = 0; i < 12; i += 1) {
        const m = (a + b) / 2;
        if (at(m) < 0) a = m;
        else b = m;
      }
      const u = (a + b) / 2;
      return [origin[0] + way[0] * u, origin[1] + way[1] * u, origin[2] + way[2] * u];
    }
    before = value;
  }
  return null;
}

const DEG = Math.PI / 180;
/** The way out from the left ventricle's axis at an angle (degrees; 0 towards +x, 90 towards +z). */
const around = (deg) => [Math.cos(deg * DEG), 0, Math.sin(deg * DEG)];

/** On the outside of the chambers, straight out from the left ventricle's axis at a height. */
function onVentricles(field, deg, y) {
  return leaving(field, [LV_AXIS[0], y, LV_AXIS[1]], around(deg));
}

/**
 * The groove between the two ventricles at a height: where, going round the
 * left ventricle's axis between two angles, the surfaces of the two
 * ventricles meet. Null where they do not (below the right one's tip).
 */
function crease(field, shapes, y, from, to) {
  const score = (deg) => {
    const p = onVentricles(field, deg, y);
    if (!p) return null;
    return { deg, p, g: Math.abs(ellipsoidDistance(shapes.lv, ...p) - ellipsoidDistance(shapes.rv, ...p)) };
  };
  let best = null;
  for (let deg = from; deg <= to; deg += 5) {
    const s = score(deg);
    if (s && (!best || s.g < best.g)) best = s;
  }
  if (!best) return null;
  for (let deg = best.deg - 4; deg <= best.deg + 4; deg += 1) {
    const s = score(deg);
    if (s && s.g < best.g) best = s;
  }
  return best.g < 0.0025 ? best : null;
}

/**
 * The groove between the atria and the ventricles (the coronary sulcus) at
 * an angle round the base (degrees; 0 towards +x, 90 towards +z): where the
 * outside comes in furthest, between just below the base and just above.
 */
function sulcus(field, deg) {
  let best = null;
  for (let y = -0.001; y <= 0.0095; y += 0.0015) {
    const p = leaving(field, [0, y, 0], around(deg));
    if (!p) continue;
    const r = Math.hypot(p[0], p[2]);
    if (!best || r < best.r) best = { r, p };
  }
  return best ? best.p : null;
}

/** Numbers from `from` to `to` (inclusive) in about `step`s. */
function span(from, to, step) {
  const n = Math.max(1, Math.round(Math.abs(to - from) / step));
  return Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
}

/** The fat and the vessels' courses, found on the chambers' surface. */
function grooveLines(field, shapes) {
  const aiv = [];
  const piv = [];
  for (let y = -0.002; y >= -0.074; y -= 0.004) {
    const a = crease(field, shapes, y, 60, 165);
    if (a) aiv.push(a);
    const b = crease(field, shapes, y, -165, -60);
    if (b) piv.push(b);
  }
  const ring = (from, to) => span(from, to, 6).map((deg) => ({ deg, p: sulcus(field, deg) })).filter((r) => r.p);
  return { aiv, piv, rightRing: ring(108, 266), leftRing: ring(72, -96) };
}

/** A point of a surface and its outward normal, from a point near it. */
function onto(field, p, part) {
  return ontoSurface(field, p, { part, steps: 10 });
}

/**
 * Capsules of fat along the grooves, sunk part way into them: the
 * coronary sulcus all round but where the great arteries leave, the two
 * interventricular grooves (thinning towards the apex) and the right
 * ventricle's lower edge.
 */
function fatAlong(field, lines) {
  const fat = [];
  const chain = (points, radius) => {
    const centres = [];
    for (let i = 0; i < points.length; i += 1) {
      const { point, normal } = onto(field, points[i], P_BODY);
      const r = typeof radius === 'function' ? radius(i / Math.max(1, points.length - 1)) : radius;
      centres.push([point.map((v, a) => v - normal[a] * 0.45 * r), r]);
    }
    for (let i = 0; i + 1 < centres.length; i += 1) fat.push(segment(centres[i][0], centres[i + 1][0], centres[i][1], centres[i + 1][1]));
  };
  chain(lines.rightRing.map((r) => r.p), (t) => 0.0052 + 0.001 * Math.sin(Math.PI * t));
  chain(lines.leftRing.map((r) => r.p), (t) => 0.0048 + 0.0012 * Math.sin(Math.PI * t));
  chain(lines.aiv.map((a) => a.p), (t) => 0.0042 * (1 - 0.6 * t));
  chain(lines.piv.map((a) => a.p), (t) => 0.004 * (1 - 0.6 * t));
  // The acute margin: down the right ventricle's lower edge.
  const margin = span(-0.006, -0.052, 0.006).map((y) => onVentricles(field, 205, y)).filter(Boolean);
  chain(margin, (t) => 0.0032 * (1 - 0.5 * t));
  return fat;
}

/** Arteries (red), the narrowed one, and veins (blue), as the coronary tubes are told apart in the shader. */
const LAD = 0;
const ARTERY = 1;
const VEIN = 2;

/**
 * The coronary arteries and the cardiac veins, each a line of points with
 * radii on the outside of the heart (fat included), in the heart's frame.
 */
function coronaryLines(field, lines, made) {
  const { aiv, piv, rightRing, leftRing } = lines;
  const aorta = made.lines.find((l) => l.name === 'aorta');
  const [sinus, sinusRadius] = aorta.points[1];
  const out = (from, towards, r) => {
    const w = norm([towards[0] - from[0], towards[1] - from[1], towards[2] - from[2]]);
    return from.map((v, a) => v + w[a] * r);
  };
  const at = (list, deg) => list.reduce((best, r) => (Math.abs(r.deg - deg) < Math.abs(best.deg - deg) ? r : best));
  const lv = (deg, y) => onVentricles(field, deg, y);
  const top = aiv[0].p;
  const lastAiv = aiv[aiv.length - 1];
  // The left main stem: from the aorta's left sinus to where it divides,
  // at the top of the anterior groove.
  const ostiumLeft = out(sinus, top, sinusRadius * 0.92);
  const divide = [(ostiumLeft[0] + top[0]) / 2, (ostiumLeft[1] + top[1]) / 2 + 0.003, (ostiumLeft[2] + top[2]) / 2];
  const lad = [
    [ostiumLeft, 0.0022], [divide, 0.0021],
    ...aiv.map((a, i) => [a.p, 0.0019 - 0.0007 * (i / aiv.length)]),
    ...[[lastAiv.deg + 10, -0.08], [lastAiv.deg + 25, -0.086], [lastAiv.deg + 55, -0.088], [lastAiv.deg + 85, -0.086]]
      .map(([deg, y]) => [lv(deg, y), 0.001]),
  ];
  const divideDeg = Math.atan2(divide[2], divide[0]) / DEG;
  const lcxRing = leftRing.filter((r) => r.deg < divideDeg - 6 && r.deg > -70);
  const lcx = [[divide, 0.002], ...lcxRing.map((r, i) => [r.p, 0.0018 - 0.0006 * (i / lcxRing.length)])];
  // The right coronary artery: from the right sinus, round the right side
  // in its groove to the back, where the posterior descending artery leaves
  // it for the groove behind.
  const rightStart = at(rightRing, 112).p;
  const ostiumRight = out(sinus, rightStart, sinusRadius * 0.92);
  const rca = [[ostiumRight, 0.0021], ...rightRing.filter((r) => r.deg <= 262).map((r, i, list) => [r.p, 0.002 - 0.0005 * (i / list.length)])];
  const crux = at(rightRing, 262).p;
  const pda = [[crux, 0.0014], ...piv.filter((a) => a.p[1] > -0.062).map((a, i, list) => [a.p, 0.0013 - 0.0005 * (i / list.length)])];
  // Branches: two diagonals over the left ventricle's front, a marginal
  // branch down its side, and one down the right ventricle's edge.
  const fromLad = (y) => aiv.reduce((best, a) => (Math.abs(a.p[1] - y) < Math.abs(best.p[1] - y) ? a : best));
  const d1 = fromLad(-0.014);
  const d2 = fromLad(-0.036);
  const diagonal1 = [[d1.p, 0.0012], [lv(d1.deg - 30, -0.03), 0.0011], [lv(d1.deg - 55, -0.048), 0.0009], [lv(d1.deg - 68, -0.062), 0.0007]];
  const diagonal2 = [[d2.p, 0.0011], [lv(d2.deg - 28, -0.052), 0.0009], [lv(d2.deg - 50, -0.068), 0.0007]];
  const om0 = at(leftRing, 8).p;
  const marginalLeft = [[om0, 0.0013], [lv(2, -0.02), 0.0012], [lv(-6, -0.042), 0.001], [lv(-12, -0.064), 0.0008]];
  const am0 = at(rightRing, 196).p;
  const marginalRight = [[am0, 0.0011], [lv(200, -0.022), 0.001], [lv(204, -0.04), 0.0009], [lv(208, -0.056), 0.0007]];
  // The veins beside them: the great cardiac vein up the anterior groove
  // and round the left into the coronary sinus at the back; the middle
  // cardiac vein up the posterior groove; the small one round the right.
  const beside = (list, turn, lift) => list.map((a) => [lv(a.deg + turn, a.p[1] + lift) || a.p]);
  const gcv = [
    ...beside(aiv.slice(0, Math.max(2, aiv.length - 4)).reverse(), 9, 0).map(([q], i, list) => [q, 0.0012 + 0.0006 * (i / list.length)]),
    ...leftRing.filter((r) => r.deg < divideDeg - 2 && r.deg > -84).map((r) => [r.p.map((v, a) => v + (a === 1 ? 0.0035 : 0)), 0.002]),
  ];
  const sinusRing = rightRing.filter((r) => r.deg >= 240).reverse();
  const cs = [
    ...leftRing.filter((r) => r.deg <= -84).map((r) => [r.p.map((v, a) => v + (a === 1 ? 0.004 : 0)), 0.0032]),
    ...sinusRing.map((r) => [r.p.map((v, a) => v + (a === 1 ? 0.004 : 0)), 0.0036]),
  ];
  const mcv = beside(piv.filter((a) => a.p[1] > -0.058).reverse(), -9, 0).map(([q], i, list) => [q, 0.001 + 0.0006 * (i / list.length)]);
  const scv = rightRing.filter((r) => r.deg >= 175 && r.deg <= 250).map((r) => [r.p.map((v, a) => v + (a === 1 ? 0.0032 : 0)), 0.0009]);
  return [
    { name: 'left anterior descending artery', kind: LAD, points: lad },
    { name: 'circumflex artery', kind: ARTERY, points: lcx },
    { name: 'right coronary artery', kind: ARTERY, points: rca },
    { name: 'posterior descending artery', kind: ARTERY, points: pda },
    { name: 'diagonal branch', kind: ARTERY, points: diagonal1 },
    { name: 'diagonal branch', kind: ARTERY, points: diagonal2 },
    { name: 'marginal branch', kind: ARTERY, points: marginalLeft },
    { name: 'acute marginal branch', kind: ARTERY, points: marginalRight },
    { name: 'great cardiac vein', kind: VEIN, points: gcv },
    { name: 'coronary sinus', kind: VEIN, points: cs },
    { name: 'middle cardiac vein', kind: VEIN, points: mcv },
    { name: 'small cardiac vein', kind: VEIN, points: scv },
  ].map((vessel) => ({ ...vessel, points: vessel.points.filter(([q]) => q) }));
}

/** A smooth line through points (Catmull-Rom), every `step` metres or so, with radii carried along. */
function smoothLine(points, step) {
  const out = [];
  const n = points.length;
  if (n < 2) return points.map(([q, r]) => ({ p: q, r }));
  const get = (i) => points[Math.max(0, Math.min(n - 1, i))];
  for (let i = 0; i + 1 < n; i += 1) {
    const [p0] = get(i - 1);
    const [p1, r1] = get(i);
    const [p2, r2] = get(i + 1);
    const [p3] = get(i + 2);
    const length = Math.hypot(p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]);
    const pieces = Math.max(1, Math.ceil(length / step));
    for (let k = 0; k < pieces; k += 1) {
      const t = k / pieces;
      const t2 = t * t, t3 = t2 * t;
      const q = [0, 1, 2].map((a) => 0.5 * (2 * p1[a] + (-p0[a] + p2[a]) * t + (2 * p0[a] - 5 * p1[a] + 4 * p2[a] - p3[a]) * t2 + (-p0[a] + 3 * p1[a] - 3 * p2[a] + p3[a]) * t3));
      out.push({ p: q, r: r1 + (r2 - r1) * t });
    }
  }
  const [last, rLast] = points[n - 1];
  out.push({ p: last, r: rLast });
  return out;
}

/**
 * A tube along a line ({ p, r }), `sides` round, closed at both ends:
 * positions, normals, and for each vertex how far along the line it is,
 * the line's radius there and the vessel's kind.
 */
function tube(line, sides, kind, into) {
  const { positions, normals, along, radius, kinds, around, index } = into;
  const base = positions.length / 3;
  const n = line.length;
  // Frames carried along the line without twisting.
  let tangent = norm(line[1].p.map((v, a) => v - line[0].p[a]));
  let side = norm(cross(tangent, Math.abs(tangent[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  let travelled = 0;
  for (let i = 0; i < n; i += 1) {
    const here = line[i].p;
    if (i > 0) travelled += Math.hypot(here[0] - line[i - 1].p[0], here[1] - line[i - 1].p[1], here[2] - line[i - 1].p[2]);
    const next = line[Math.min(n - 1, i + 1)].p;
    const prev = line[Math.max(0, i - 1)].p;
    const t = norm([next[0] - prev[0], next[1] - prev[1], next[2] - prev[2]]);
    const k = dot(side, t);
    side = norm(side.map((v, a) => v - k * t[a]));
    tangent = t;
    const up = cross(tangent, side);
    for (let j = 0; j < sides; j += 1) {
      const a = (2 * Math.PI * j) / sides;
      const nrm = [0, 1, 2].map((c) => Math.cos(a) * side[c] + Math.sin(a) * up[c]);
      positions.push(...here.map((v, c) => v + nrm[c] * line[i].r));
      normals.push(...nrm);
      along.push(travelled);
      radius.push(line[i].r);
      kinds.push(kind);
      around.push(j / sides);
    }
  }
  for (let i = 0; i + 1 < n; i += 1) {
    for (let j = 0; j < sides; j += 1) {
      const a = base + i * sides + j;
      const b = base + i * sides + ((j + 1) % sides);
      index.push(a, b, a + sides, b, b + sides, a + sides);
    }
  }
  // Closed ends.
  for (const [end, way] of [[0, -1], [n - 1, 1]]) {
    const centre = positions.length / 3;
    const t = norm(line[Math.min(n - 1, end + (way > 0 ? 0 : 1))].p.map((v, a) => v - line[Math.max(0, end - (way > 0 ? 1 : 0))].p[a]));
    positions.push(...line[end].p);
    normals.push(...t.map((v) => v * way));
    along.push(end === 0 ? 0 : travelled);
    radius.push(line[end].r);
    kinds.push(kind);
    around.push(0);
    for (let j = 0; j < sides; j += 1) {
      const a = base + end * sides + j;
      const b = base + end * sides + ((j + 1) % sides);
      if (way > 0) index.push(centre, a, b);
      else index.push(centre, b, a);
    }
  }
  return travelled;
}

function newTubes() {
  return { positions: [], normals: [], along: [], radius: [], kinds: [], around: [], index: [] };
}
function packTubes(t) {
  return {
    position: new Float32Array(t.positions), normal: new Float32Array(t.normals), along: new Float32Array(t.along),
    radius: new Float32Array(t.radius), kind: new Float32Array(t.kinds), around: new Float32Array(t.around), index: new Uint32Array(t.index),
  };
}

/** How far along the narrowed artery (from its start) the plaque that closes it sits. */
const PLAQUE_ALONG = 0.028;

// ---------------------------------------------------------------------------
// The valves: each leaflet a sheet between its attachment and its free edge,
// drawn closed, and open as a morph target; the atrioventricular valves with
// their cords down to the papillary muscles.

/** Two unit vectors square to `n` and to each other. */
function squareTo(n) {
  const a = norm(cross(n, Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  return [a, cross(n, a)];
}

/**
 * A valve's leaflets. `n` is the way blood goes through it. Semilunar
 * valves (three pockets hanging back from the artery's wall) or
 * atrioventricular ones (leaflets from a ring, hanging into the ventricle
 * when open, meeting when shut). Pushes closed and open positions.
 */
function leaflets(into, { c, r, n, kind, cusps, start = 0, arcs = null, which }) {
  const [e1, e2] = squareTo(n);
  const point = (angle, radial, axial) => [0, 1, 2].map((a) => c[a] + (Math.cos(angle) * e1[a] + Math.sin(angle) * e2[a]) * radial + n[a] * axial);
  const NU = 14, NV = 7;
  const shares = arcs || Array.from({ length: cusps }, () => 1 / cusps);
  let from = start;
  const commissures = [];
  for (const share of shares) {
    commissures.push(from);
    from += share * 2 * Math.PI;
  }
  for (let k = 0; k < cusps; k += 1) {
    const a0 = commissures[k];
    const a1 = k + 1 < cusps ? commissures[k + 1] : commissures[0] + 2 * Math.PI;
    const base = into.closed.length / 3;
    for (let j = 0; j <= NV; j += 1) {
      const v = j / NV;
      for (let i = 0; i <= NU; i += 1) {
        const u = i / NU;
        const angle = a0 + (a1 - a0) * u;
        let attach, shut, open;
        if (kind === 'semilunar') {
          // Attached in a U down the wall, the free edge across to the middle.
          attach = point(angle, r, -0.85 * r * (1 - (2 * u - 1) ** 2));
          const towards = u < 0.5 ? a0 : a1;
          const inward = Math.abs(2 * u - 1);
          shut = point(towards, r * inward ** 0.9, -0.08 * r);
          open = point(angle, 0.86 * r, 0.12 * r);
        } else {
          attach = point(angle, r, 0);
          if (cusps === 2) {
            // Two leaflets meeting along a line across the ring.
            const c0 = point(a0, r, 0), c1 = point(a1, r, 0);
            const middle = [0, 1, 2].map((a) => c0[a] + (c1[a] - c0[a]) * u);
            const bow = point(0, 0, 0.18 * r);
            shut = [0, 1, 2].map((a) => middle[a] + (bow[a] - c[a]));
          } else {
            const towards = u < 0.5 ? a0 : a1;
            shut = point(towards, r * Math.abs(2 * u - 1) ** 0.9, 0.16 * r);
          }
          // Open, each leaflet hangs into the ventricle, longest in its
          // middle, so that they part at the commissures.
          open = point(angle, (0.74 + 0.12 * (1 - Math.sin(Math.PI * u))) * r, (0.3 + 0.95 * Math.sin(Math.PI * u) ** 0.6) * r);
        }
        const sag = Math.sin(Math.PI * v) * Math.sin(Math.PI * u);
        const lerp = (a, b, t) => [0, 1, 2].map((x) => a[x] + (b[x] - a[x]) * t);
        let qs = lerp(attach, shut, v);
        let qo = lerp(attach, open, v);
        if (kind === 'semilunar') {
          qs = qs.map((x, a) => x - n[a] * 0.32 * r * sag);
        } else {
          // Shut, the leaflets dome back towards the atrium a little; open,
          // they billow out.
          qs = qs.map((x, a) => x - n[a] * 0.2 * r * sag);
          const out = norm([qo[0] - c[0], qo[1] - c[1], qo[2] - c[2]].map((x, a) => x - n[a] * dot([qo[0] - c[0], qo[1] - c[1], qo[2] - c[2]], n)));
          qo = qo.map((x, a) => x + out[a] * 0.1 * r * sag);
        }
        into.closed.push(...qs);
        into.open.push(...qo);
        into.which.push(which);
        into.edge.push(v);
      }
    }
    for (let j = 0; j < NV; j += 1) {
      for (let i = 0; i < NU; i += 1) {
        const a = base + j * (NU + 1) + i;
        into.index.push(a, a + 1, a + NU + 1, a + 1, a + NU + 2, a + NU + 1);
      }
    }
    // The free edge's points, for the cords.
    if (kind !== 'semilunar') {
      for (const u of [0.18, 0.38, 0.62, 0.82]) {
        const at = base + NV * (NU + 1) + Math.round(u * NU);
        into.edges.push({ at, valve: which });
      }
    }
  }
}

/** Thin cords from the leaflets' free edges down to the nearest papillary muscle tip, moving with the edge. */
function cords(into, tips) {
  const sides = 4;
  const radius = 0.00035;
  for (const { at, valve } of into.edges) {
    const shut = into.closed.slice(at * 3, at * 3 + 3);
    const open = into.open.slice(at * 3, at * 3 + 3);
    const list = tips[valve];
    const tip = list.reduce((best, t) => (Math.hypot(...t.map((v, a) => v - shut[a])) < Math.hypot(...best.map((v, a) => v - shut[a])) ? t : best));
    const base = into.closed.length / 3;
    for (const [end, endOpen] of [[shut, open], [tip, tip]]) {
      const way = norm(tip.map((v, a) => v - shut[a]));
      const [e1, e2] = squareTo(way);
      for (let j = 0; j < sides; j += 1) {
        const ang = (2 * Math.PI * j) / sides;
        const off = [0, 1, 2].map((a) => (Math.cos(ang) * e1[a] + Math.sin(ang) * e2[a]) * radius);
        into.closed.push(...end.map((v, a) => v + off[a]));
        into.open.push(...endOpen.map((v, a) => v + off[a]));
        into.which.push(valve);
        into.edge.push(2);
      }
    }
    for (let j = 0; j < sides; j += 1) {
      const a = base + j, b = base + ((j + 1) % sides);
      into.index.push(a, b, a + sides, b, b + sides, a + sides);
    }
  }
}

/** Normals of a mesh from its triangles, weighted by their areas. */
function normalsOf(positions, index) {
  const normals = new Float32Array(positions.length);
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3;
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const i of [a, b, c]) {
      normals[i] += nx;
      normals[i + 1] += ny;
      normals[i + 2] += nz;
    }
  }
  for (let i = 0; i < normals.length; i += 3) {
    const l = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1;
    normals[i] /= l;
    normals[i + 1] /= l;
    normals[i + 2] /= l;
  }
  return normals;
}

/** Which valve a leaflet belongs to: the shader opens each at its time. */
const MITRAL = 0, TRICUSPID = 1, AORTIC = 2, PULMONARY = 3;

function valveMeshes(made) {
  const v = VALVES;
  const av = { closed: [], open: [], which: [], edge: [], index: [], edges: [] };
  const sl = { closed: [], open: [], which: [], edge: [], index: [], edges: [] };
  const flow = (line) => norm(line.points[1][0].map((x, a) => x - line.points[0][0][a]));
  const aorta = made.lines.find((l) => l.name === 'aorta');
  const trunk = made.lines.find((l) => l.name === 'pulmonary trunk');
  // Into the ventricles: down their long axis, leaning towards the apex.
  const intoLeft = norm([-0.08, -1, 0.05]);
  const intoRight = norm([0.12, -1, 0.04]);
  leaflets(av, { c: v.mitral.c, r: v.mitral.r * 0.97, n: intoLeft, kind: 'atrioventricular', cusps: 2, start: 0.6, arcs: [0.42, 0.58], which: MITRAL });
  leaflets(av, { c: v.tricuspid.c, r: v.tricuspid.r * 0.97, n: intoRight, kind: 'atrioventricular', cusps: 3, start: 0.3, which: TRICUSPID });
  leaflets(sl, { c: v.aortic.c, r: v.aortic.r * 0.98, n: flow(aorta), kind: 'semilunar', cusps: 3, start: 0.4, which: AORTIC });
  leaflets(sl, { c: v.pulmonary.c, r: v.pulmonary.r * 0.98, n: flow(trunk), kind: 'semilunar', cusps: 3, start: 1.1, which: PULMONARY });
  // The papillary muscles' tips (the upper ends of the muscles in the field),
  // and for the tricuspid valve the septum too.
  const muscles = made.segments.muscle;
  const tipOf = (s) => [s.bx, s.by, s.bz];
  cords(av, { [MITRAL]: [tipOf(muscles[0]), tipOf(muscles[1])], [TRICUSPID]: [tipOf(muscles[2]), [-0.014, -0.024, 0.006], [-0.03, -0.03, -0.012]] });
  const pack = (m) => {
    const index = new Uint32Array(m.index);
    const closed = new Float32Array(m.closed);
    const open = new Float32Array(m.open);
    return {
      position: closed, normal: normalsOf(closed, index), openPosition: open, openNormal: normalsOf(open, index),
      which: new Float32Array(m.which), edge: new Float32Array(m.edge), index,
    };
  };
  return { av: pack(av), sl: pack(sl) };
}

// ---------------------------------------------------------------------------
// The blood's ways through the heart, for the see-through view: from the
// veins into an atrium, through its valve into the ventricle, down towards
// the apex, up and out through the next valve into the artery.

function bloodPaths(made) {
  const line = (name) => made.lines.filter((l) => l.name === name);
  const inner = (l, i) => l.points[i][1] - l.wall;
  const reversed = (l) => l.points.slice().reverse().map(([q], i, list) => [q, inner(l, list.length - 1 - i)]);
  const forward = (l, from = 0) => l.points.slice(from).map(([q], i) => [q, inner(l, from + i)]);
  const v = VALVES;
  const paths = [];
  // The right heart.
  const trunk = line('pulmonary trunk')[0];
  const rightOut = [line('right pulmonary artery')[0], line('left pulmonary artery')[0]];
  const rightThrough = [
    [RA_CENTRE, 0.014],
    [[v.tricuspid.c[0], v.tricuspid.c[1] + 0.005, v.tricuspid.c[2]], 0.011],
    [[v.tricuspid.c[0] + 0.002, v.tricuspid.c[1] - 0.012, v.tricuspid.c[2]], 0.011],
    [[-0.026, -0.042, 0.0], 0.009],
    [[-0.019, -0.03, 0.012], 0.01],
    [[-0.012, -0.016, 0.018], 0.01],
  ];
  for (const vein of [line('superior vena cava')[0], line('inferior vena cava')[0]]) {
    for (const artery of rightOut) {
      const points = [...reversed(vein), ...rightThrough, [v.pulmonary.c, 0.009], ...forward(trunk, 1), ...forward(artery, 1)];
      paths.push({ side: 'right', points, av: reversed(vein).length + 1, sl: reversed(vein).length + rightThrough.length });
    }
  }
  // The left heart.
  const aorta = line('aorta')[0];
  const branches = ['brachiocephalic trunk', 'left common carotid', 'left subclavian'].map((n) => line(n)[0]);
  const leftThrough = [
    [LA_CENTRE, 0.014],
    [[v.mitral.c[0], v.mitral.c[1] + 0.005, v.mitral.c[2]], 0.011],
    [[v.mitral.c[0] - 0.001, v.mitral.c[1] - 0.014, v.mitral.c[2]], 0.012],
    [[0.016, -0.05, -0.006], 0.011],
    [[0.014, -0.032, -0.002], 0.011],
    [[0.011, -0.016, 0.0], 0.009],
  ];
  const veins = line('pulmonary vein');
  veins.forEach((vein, k) => {
    // Out by the aorta itself, or one of its branches.
    const ways = [forward(aorta, 1), ...branches.map((b) => [...forward(aorta, 1).slice(0, 5), ...forward(b, 0)])];
    for (const out of ways) {
      const points = [...reversed(vein), ...leftThrough, [v.aortic.c, 0.0095], ...out];
      paths.push({ side: 'left', points, av: reversed(vein).length + 1, sl: reversed(vein).length + leftThrough.length, weight: out === ways[0] ? 2 : 1, vein: k });
    }
  });
  // Lengths along each path, and where its valves are.
  return paths.map((path) => {
    const lengths = [0];
    for (let i = 1; i < path.points.length; i += 1) {
      const [a] = path.points[i - 1];
      const [b] = path.points[i];
      lengths.push(lengths[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
    }
    const total = lengths[lengths.length - 1];
    return {
      side: path.side,
      weight: path.weight || 1,
      points: new Float32Array(path.points.flatMap(([q]) => q)),
      radii: new Float32Array(path.points.map(([, r]) => Math.max(0.002, r))),
      lengths: new Float32Array(lengths),
      total,
      av: lengths[path.av] / total,
      sl: lengths[path.sl] / total,
    };
  });
}

// ---------------------------------------------------------------------------
// The four-chamber cut: what lies in the cutting plane, for the cut face.

/** The cut map's reach in the heart's frame (x0, y0, width, height) and its texels across and up. */
const CUT_RECT = [-0.075, -0.1, 0.145, 0.215];
const CUT_TEXELS = [256, 380];

/**
 * For each texel of the cutting plane: how far it is inside the outside
 * (red) and from the nearest cavity (green), in tenths of a millimetre up to
 * 25.5 mm, and what it is (blue: muscle 0, fat 128, a vessel's wall 255);
 * alpha 255 where there is tissue.
 */
function cutMap(field) {
  const [w, h] = CUT_TEXELS;
  const texel = CUT_RECT[2] / w;
  const data = new Uint8Array(w * h * 4);
  const parts = new Float64Array(PART_COUNT);
  for (let j = 0; j < h; j += 1) {
    const y = CUT_RECT[1] + ((j + 0.5) / h) * CUT_RECT[3];
    for (let i = 0; i < w; i += 1) {
      const x = CUT_RECT[0] + ((i + 0.5) / w) * CUT_RECT[2];
      const solid = field(x, y, CUT_Z, parts);
      const at = (j * w + i) * 4;
      if (solid > 2 * texel) continue;
      const outside = -parts[P_OUTER];
      const cavity = Math.min(parts[P_LEFT], parts[P_RIGHT]);
      data[at] = Math.min(255, Math.max(0, Math.round(outside * 10000)));
      data[at + 1] = Math.min(255, Math.max(0, Math.round(cavity * 10000)));
      const vessel = Math.min(parts[P_RED], parts[P_BLUE]);
      const fat = parts[P_FAT];
      data[at + 2] = vessel < Math.min(parts[P_BODY], fat) - 0.0005 && vessel < 0.001 ? 255 : fat < 0.0004 && fat < parts[P_BODY] + 0.002 ? 128 : 0;
      // How much of the texel is tissue, from how far its middle lies from
      // the surface: read between texels, the edge follows the surface.
      data[at + 3] = Math.round(255 * Math.min(1, Math.max(0, 0.5 - solid / texel)));
    }
  }
  return { width: w, height: h, data, rect: CUT_RECT.slice() };
}

// ---------------------------------------------------------------------------
// Everything put together: the arrays the page's Three.js geometries are
// made from. No Three.js here, so that it can run in a worker.

/** How finely each detail is drawn. */
const DETAILS = {
  full: { cell: 0.00125, sides: 9, step: 0.0011 },
  lite: { cell: 0.0017, sides: 6, step: 0.0016 },
};

/** The box the heart is drawn in, in its own frame. */
const BOX = [-0.09, -0.1, -0.085, 0.085, 0.125, 0.125];

/**
 * All the heart's shapes as arrays: the heart itself (its tissue told apart
 * per vertex), the coronary vessels, the narrowed artery's lumen, the
 * valves, the blood's paths, the cut map, and its lowest point as it lies
 * in the body.
 */
export function buildHeartData({ detail = 'full' } = {}) {
  const d = DETAILS[detail] || DETAILS.full;
  const made = anatomy(d.cell);
  const bare = makeField(made);
  const lines = grooveLines(bare, made.shapes);
  made.segments.fat = fatAlong(bare, lines);
  const field = makeField(made);

  // The heart: its surface, and what each vertex is.
  const mesh = meshField(field, BOX, d.cell);
  const count = mesh.positions.length / 3;
  const tissue = new Float32Array(count * 4);
  const side = new Float32Array(count);
  const parts = new Float64Array(PART_COUNT);
  for (let i = 0; i < count; i += 1) {
    const x = mesh.positions[i * 3], y = mesh.positions[i * 3 + 1], z = mesh.positions[i * 3 + 2];
    field(x, y, z, parts);
    const body = parts[P_BODY], fat = parts[P_FAT], red = parts[P_RED], blue = parts[P_BLUE];
    const nearest = Math.min(body, fat, red, blue);
    const share = (v) => Math.max(0, 1 - (v - nearest) / 0.0012);
    const sBody = share(body), sFat = share(fat), sRed = share(red), sBlue = share(blue);
    const sum = sBody + sFat + sRed + sBlue || 1;
    const cavity = Math.min(parts[P_LEFT], parts[P_RIGHT]);
    // On a cavity's wall (or a muscle inside one) rather than the outside.
    const inner = Math.min(1, Math.max(0, (-cavity - parts[P_OUTER] + 0.0006) / 0.0012));
    const muscle = parts[P_MUSCLE] < 0.0008 ? 1 : 0;
    tissue[i * 4] = (sFat / sum) * (1 - inner);
    tissue[i * 4 + 1] = (sRed / sum) * (1 - inner);
    tissue[i * 4 + 2] = (sBlue / sum) * (1 - inner);
    tissue[i * 4 + 3] = Math.max(inner, muscle);
    side[i] = parts[P_LEFT] < parts[P_RIGHT] ? 1 : -1;
  }
  const normal = normalsOf(mesh.positions, mesh.index);
  // How much of the room each vertex sees: little in a groove, a crease or
  // deep in a chamber, where other surfaces stand close in front of it.
  const shade = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    let open = 0;
    for (const reach of [0.003, 0.008]) {
      const x = mesh.positions[i * 3] + normal[i * 3] * reach;
      const y = mesh.positions[i * 3 + 1] + normal[i * 3 + 1] * reach;
      const z = mesh.positions[i * 3 + 2] + normal[i * 3 + 2] * reach;
      open += Math.min(1, Math.max(0, field(x, y, z) / reach));
    }
    shade[i] = 1 - open / 2;
  }
  // As it lies in the body: its lowest and highest points, and its
  // middle, under which the stand holds it.
  let lowestY = Infinity;
  let highestY = -Infinity;
  const middle = [0, 0, 0];
  let counted = 0;
  for (let i = 0; i < count; i += 1) {
    const m = toBody([mesh.positions[i * 3], mesh.positions[i * 3 + 1], mesh.positions[i * 3 + 2]]);
    lowestY = Math.min(lowestY, m[1]);
    highestY = Math.max(highestY, m[1]);
    // The chambers count, not the vessels above them.
    if (m[1] < 0.03) {
      for (let a = 0; a < 3; a += 1) middle[a] += m[a];
      counted += 1;
    }
  }
  for (let a = 0; a < 3; a += 1) middle[a] /= Math.max(1, counted);
  // Straight down from there to the heart's underside (in the heart's frame).
  const down = toHeart([0, -1, 0]);
  const support = leaving(field, toHeart([middle[0], 0, middle[2]]), down, P_OUTER, 0.12) || toHeart([middle[0], lowestY, middle[2]]);

  // The coronary vessels, lifted to lie on the surface, half sunk in it.
  const coronaries = coronaryLines(field, lines, made).map((vessel) => ({
    ...vessel,
    points: vessel.points.map(([q, r]) => {
      const { point, normal: n } = onto(field, q, P_OUTER);
      return [point.map((v, a) => v + n[a] * 0.35 * r), r];
    }),
  }));
  const tubes = newTubes();
  const lumen = newTubes();
  for (const vessel of coronaries) {
    if (vessel.points.length < 2) continue;
    const smoothed = smoothLine(vessel.points, d.step);
    tube(smoothed, d.sides, vessel.kind, tubes);
    if (vessel.kind === LAD) {
      // The narrowed artery's lumen: the blood inside it, seen through it.
      tube(smoothed.map(({ p: q, r }) => ({ p: q, r: r * 0.62 })), d.sides, LAD, lumen);
    }
  }
  // Where the plaque is, in the heart's frame, and how high: the muscle
  // below it is what the artery feeds.
  const ladLine = smoothLine(coronaries[0].points, d.step);
  let plaque = ladLine[0].p;
  let travelled = 0;
  for (let i = 1; i < ladLine.length; i += 1) {
    travelled += Math.hypot(...ladLine[i].p.map((v, a) => v - ladLine[i - 1].p[a]));
    if (travelled >= PLAQUE_ALONG) {
      plaque = ladLine[i].p;
      break;
    }
  }

  return {
    detail,
    cell: d.cell,
    heart: {
      pieces: inPieces({ position: [mesh.positions, 3], normal: [normal, 3], tissue: [tissue, 4], side: [side, 1], shade: [shade, 1] }, mesh.index),
    },
    coronaries: packTubes(tubes),
    lumen: packTubes(lumen),
    valves: valveMeshes(made),
    paths: bloodPaths(made),
    cut: cutMap(field),
    // Where the stand's rod meets the heart, in the model's frame (from the
    // middle of the base), and how far the heart reaches above and below it.
    support: toBody(support),
    below: toBody(support)[1] - lowestY,
    above: highestY - toBody(support)[1],
    plaque,
  };
}

/**
 * How many vertices a piece of the heart's surface has at most. A few
 * graphics chips draw a mesh wrongly once its buffers grow large: on an AMD
 * Radeon Pro 5300M through Metal (Chromium, 2026-12-14) the surface came
 * out torn, splintered and open, at 104,878 vertices and at the lighter
 * drawing's 55,184 alike, while meshes with buffers of a quarter of a
 * megabyte drew rightly. Pieces of 16,384 vertices keep every buffer to
 * 262 KB at most (the tissue's, four numbers a vertex, is the largest).
 */
export const PIECE_MOST = 16384;

/**
 * A mesh cut into pieces of at most `most` vertices, each with arrays of its
 * own and 16-bit indices, its triangles taken in order. A vertex on the edge
 * between two pieces is in both, so nothing moves apart: the beat moves each
 * by where it is. `attributes`: name to [array, numbers per vertex].
 */
export function inPieces(attributes, index, most = PIECE_MOST) {
  const [position, size] = attributes.position;
  const local = new Int32Array(position.length / size).fill(-1);
  const pieces = [];
  let begun = 0;
  while (begun < index.length) {
    const taken = [];
    let end = begun;
    for (; end < index.length; end += 3) {
      let fresh = 0;
      for (let k = 0; k < 3; k += 1) if (local[index[end + k]] < 0) fresh += 1;
      if (taken.length + fresh > most) break;
      for (let k = 0; k < 3; k += 1) {
        const v = index[end + k];
        if (local[v] < 0) {
          local[v] = taken.length;
          taken.push(v);
        }
      }
    }
    const piece = { index: new Uint16Array(end - begun) };
    for (let i = begun; i < end; i += 1) piece.index[i - begun] = local[index[i]];
    for (const [name, [array, width]] of Object.entries(attributes)) {
      const out = new array.constructor(taken.length * width);
      for (let i = 0; i < taken.length; i += 1) {
        for (let c = 0; c < width; c += 1) out[i * width + c] = array[taken[i] * width + c];
      }
      piece[name] = out;
    }
    for (const v of taken) local[v] = -1;
    pieces.push(piece);
    begun = end;
  }
  return pieces;
}

/** The typed arrays in what `buildHeartData` gives, to hand them over without copying. */
function transferables(data, list = []) {
  if (ArrayBuffer.isView(data)) list.push(data.buffer);
  else if (Array.isArray(data)) data.forEach((v) => transferables(v, list));
  else if (data && typeof data === 'object') Object.values(data).forEach((v) => transferables(v, list));
  return list;
}

// In a worker (this module started as one by `buildHeartKit`), make the
// arrays when asked and hand them back.
if (typeof WorkerGlobalScope !== 'undefined' && typeof self !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.addEventListener('message', (event) => {
    if (!event.data || event.data.type !== 'build') return;
    try {
      const data = buildHeartData({ detail: event.data.detail });
      self.postMessage({ type: 'built', data }, transferables(data));
    } catch (error) {
      self.postMessage({ type: 'failed', message: String(error && error.message ? error.message : error) });
    }
  });
}

// ---------------------------------------------------------------------------
// The story: years of smoking narrow the artery that runs down the front of
// the heart (the left anterior descending artery) with plaque; the plaque
// breaks open, a clot closes the artery, and the muscle it feeds dies (a
// heart attack); in hospital the artery is opened again; the dead muscle
// becomes a scar; the smoker stops. On one slider, from 0 to 1.

/** Where the smoking ends and the heart attack begins. */
export const ATTACK_AT = 0.5;
/** Where the stay in hospital begins, and where the weeks after it end. */
const HOSPITAL_AT = 0.62;
const HEALED_AT = 0.7;
export const YEARS_SMOKING = 30;
export const YEARS_STOPPED = 20;

/**
 * The heart at a point of the story (0 to 1): which part of it, how many
 * years into it, and what has happened: `plaque` (how far the artery is
 * narrowed), `clot` (closed by a clot), `stent` (opened again),
 * `ischaemia` (the muscle it feeds starved of blood: pale, and stopped),
 * `necrosis` (dead: dark), `scar` (healed into a scar), `dead` (how far that
 * muscle has stopped moving), and the heart's `rate` in beats a minute.
 */
export function heartState(at) {
  const v = Math.min(1, Math.max(0, at));
  const plaque = 0.82 * Math.pow(smooth(0.04, ATTACK_AT, v), 1.25);
  const clot = smooth(ATTACK_AT, ATTACK_AT + 0.02, v) * (1 - smooth(HOSPITAL_AT, HOSPITAL_AT + 0.015, v));
  const stent = smooth(HOSPITAL_AT, HOSPITAL_AT + 0.015, v);
  const ischaemia = smooth(ATTACK_AT + 0.015, ATTACK_AT + 0.04, v);
  const dead = smooth(ATTACK_AT + 0.015, ATTACK_AT + 0.035, v);
  const necrosis = smooth(ATTACK_AT + 0.055, HOSPITAL_AT - 0.01, v);
  const scar = smooth(HOSPITAL_AT + 0.02, HEALED_AT, v);
  const common = { at: v, plaque, clot, stent, ischaemia, dead, necrosis, scar };
  if (v <= ATTACK_AT) {
    const years = (YEARS_SMOKING * v) / ATTACK_AT;
    return { ...common, phase: years === 0 ? 'never' : 'smoking', years, rate: 68 + 8 * smooth(0, ATTACK_AT, v) };
  }
  if (v <= HOSPITAL_AT) {
    // Minutes to hours, drawn slowly: the artery closes, the muscle stops,
    // then dies.
    return { ...common, phase: 'attack', years: YEARS_SMOKING, rate: 92 };
  }
  if (v <= HEALED_AT) return { ...common, phase: 'healing', years: 0, rate: 80 - 6 * smooth(HOSPITAL_AT, HEALED_AT, v) };
  const years = (YEARS_STOPPED * (v - HEALED_AT)) / (1 - HEALED_AT);
  return { ...common, phase: 'stopped', years, rate: 74 - 4 * smooth(0, 3, years) };
}

/** Where the story is, in words: a short title and what is happening. */
export function stageWords(state) {
  const years = Math.round(state.years);
  const count = (n) => `${n} ${n === 1 ? 'year' : 'years'}`;
  if (state.phase === 'never') {
    return {
      title: 'Never smoked',
      short: 'Never smoked',
      words: 'The heart is a pump of muscle. The coronary arteries on its surface bring that muscle its own blood, rich in oxygen.',
    };
  }
  if (state.phase === 'smoking') {
    const title = `Smoking for ${count(Math.max(1, years))}`;
    const short = `Smoked ${count(Math.max(1, years))}`;
    if (state.years <= 8) {
      return { title, short, words: 'Smoke damages the lining of the arteries and makes the blood clot more easily. Fatty plaque starts to build up in the artery walls.' };
    }
    if (state.years <= 20) {
      return { title, short, words: 'The plaque grows and narrows the artery down the front of the heart. Blood still gets through, but less of it.' };
    }
    return { title, short, words: 'The artery is badly narrowed. On exertion the muscle it feeds may not get enough blood, which can cause chest pain (angina).' };
  }
  if (state.phase === 'attack') {
    if (state.necrosis < 0.05) {
      return {
        title: 'A heart attack', short: 'Heart attack',
        words: 'The plaque breaks open and a clot forms on it, closing the artery. Within minutes the muscle it feeds goes pale and stops moving, while the rest of the heart beats on.',
      };
    }
    return {
      title: 'A heart attack, hours later', short: 'Heart attack',
      words: 'Without blood the muscle dies, a little more with every minute until the artery is opened. This is why every minute counts: call an ambulance.',
    };
  }
  if (state.phase === 'healing') {
    if (state.scar < 0.3) {
      return {
        title: 'In hospital', short: 'In hospital',
        words: 'A thin tube is passed into the artery, the clot is cleared and a small mesh tube (a stent) holds it open. Blood flows again, but dead muscle cannot come back.',
      };
    }
    return {
      title: 'The weeks after', short: 'Weeks after',
      words: 'The dead muscle is replaced by a scar: pale, thinner and stiff. It does not squeeze, so the heart pumps less well than before.',
    };
  }
  const title = years === 0 ? 'Just stopped, after 30 years' : `Stopped ${count(years)} ago`;
  const short = years === 0 ? 'Just stopped' : `Stopped ${count(years)} ago`;
  if (state.years < 3) {
    return { title, short, words: 'Stopping smoking is one of the best things a person can do after a heart attack. The risk of another one starts to fall within months.' };
  }
  return { title, short, words: 'Years on, the risk of heart disease keeps falling, towards that of someone who never smoked. The scar and the plaque already there stay.' };
}

/**
 * One beat, from the start of the atria's squeeze (phase 0 to 1): how far
 * the atria and the ventricles are squeezed, and how far the valves between
 * them (atrioventricular) and those out of the ventricles (semilunar) are
 * open. The valves between them shut as the ventricles begin to squeeze
 * (the first heart sound), those out of them open once the pressure has
 * risen, and shut as the ventricles relax (the second sound).
 */
export function beatAt(phase) {
  const f = ((phase % 1) + 1) % 1;
  return {
    atrial: smooth(0, 0.07, f) * (1 - smooth(0.08, 0.16, f)),
    squeeze: smooth(0.13, 0.42, f) * (1 - smooth(0.47, 0.66, f)),
    av: Math.min(1, Math.max(0, 1 - smooth(0.12, 0.155, f) + smooth(0.6, 0.64, f))),
    sl: smooth(0.19, 0.225, f) * (1 - smooth(0.48, 0.515, f)),
  };
}
/**
 * Where in a beat the heart sounds come: the first and the second as their
 * valves shut, and, where it is heard, the fourth, as the atria push blood
 * into a stiffened ventricle.
 */
export const SOUNDS = { fourth: 0.025, first: 0.14, second: 0.5 };

// ---------------------------------------------------------------------------
// The kit: the arrays made in a worker (they take a second or more), then
// made into Three.js geometries on the page.

/** The arrays of `buildHeartData`, made in a worker where the browser can start this module as one. */
function heartData(detail) {
  return new Promise((resolve, reject) => {
    const here = () => {
      try {
        resolve(buildHeartData({ detail }));
      } catch (error) {
        reject(error);
      }
    };
    let worker;
    try {
      worker = new Worker(import.meta.url, { type: 'module' });
    } catch {
      here();
      return;
    }
    worker.addEventListener('message', (event) => {
      worker.terminate();
      if (event.data && event.data.type === 'built') resolve(event.data.data);
      else here();
    });
    worker.addEventListener('error', (event) => {
      event.preventDefault();
      worker.terminate();
      here();
    });
    worker.postMessage({ type: 'build', detail });
  });
}

/**
 * Everything the hearts are drawn from: their geometries, the blood's ways
 * through them, the cut map and the stand. `detail` 'full' or 'lite' (a
 * coarser surface, for slow phones). Resolves once made.
 */
export async function buildHeartKit(THREE, { detail = 'full' } = {}) {
  const data = await heartData(detail === 'lite' ? 'lite' : 'full');
  const attribute = (array, size) => new THREE.BufferAttribute(array, size);
  // The surface in pieces (see PIECE_MOST), drawn together.
  const heart = data.heart.pieces.map((piece) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', attribute(piece.position, 3));
    g.setAttribute('normal', attribute(piece.normal, 3));
    g.setAttribute('aTissue', attribute(piece.tissue, 4));
    g.setAttribute('aSide', attribute(piece.side, 1));
    g.setAttribute('aShade', attribute(piece.shade, 1));
    g.setIndex(attribute(piece.index, 1));
    g.computeBoundingSphere();
    return g;
  });
  const tubes = (t) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', attribute(t.position, 3));
    g.setAttribute('normal', attribute(t.normal, 3));
    g.setAttribute('aAlong', attribute(t.along, 1));
    g.setAttribute('aRadius', attribute(t.radius, 1));
    g.setAttribute('aKind', attribute(t.kind, 1));
    g.setAttribute('aAround', attribute(t.around, 1));
    g.setIndex(attribute(t.index, 1));
    return g;
  };
  const valves = (v) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', attribute(v.position, 3));
    g.setAttribute('normal', attribute(v.normal, 3));
    g.setAttribute('aEdge', attribute(v.edge, 1));
    g.morphAttributes.position = [attribute(v.openPosition, 3)];
    g.morphAttributes.normal = [attribute(v.openNormal, 3)];
    g.setIndex(attribute(v.index, 1));
    return g;
  };
  const cut = new THREE.DataTexture(data.cut.data, data.cut.width, data.cut.height, THREE.RGBAFormat);
  cut.magFilter = THREE.LinearFilter;
  cut.minFilter = THREE.LinearFilter;
  cut.needsUpdate = true;
  return {
    detail: data.detail,
    heart,
    coronaries: tubes(data.coronaries),
    lumen: tubes(data.lumen),
    av: valves(data.valves.av),
    sl: valves(data.valves.sl),
    paths: data.paths,
    cut: { texture: cut, rect: data.cut.rect },
    support: data.support,
    below: data.below,
    above: data.above,
    plaque: data.plaque,
    ...heartStand(THREE),
  };
}

/** Where the plaque sits along the narrowed artery, and how long it is, for the shaders. */
const PLAQUE_LENGTH = 0.011;

// ---------------------------------------------------------------------------
// The stand: a round foot of black lacquer, and a steel rod up from its
// middle to a ball under the heart, on which the heart can turn.

const FOOT_SCALE = 0.72;
/** The radius of the stand's foot. */
export const FOOT_RADIUS = 0.0965 * FOOT_SCALE;

function heartStand(THREE) {
  const rim = [[0, 0], [0.091, 0], [0.095, 0.0015], [0.0965, 0.005], [0.0955, 0.0095], [0.092, 0.0135], [0.087, 0.0155], [0.06, 0.0165], [0, 0.0168]];
  const foot = new THREE.LatheGeometry(rim.map(([r, y]) => new THREE.Vector2(r * FOOT_SCALE, y * 0.85)), 64);
  const footTop = 0.0168 * 0.85;
  const boss = new THREE.CylinderGeometry(0.0085, 0.011, 0.008, 36).translate(0, footTop + 0.004, 0);
  const rod = new THREE.CylinderGeometry(0.0032, 0.0032, ROD_TOP - footTop - 0.01, 20, 1, true).translate(0, footTop + 0.008 + (ROD_TOP - footTop - 0.01) / 2, 0);
  const collar = new THREE.CylinderGeometry(0.0046, 0.0046, 0.004, 24).translate(0, ROD_TOP - 0.0055, 0);
  const ball = new THREE.SphereGeometry(0.0052, 24, 14).translate(0, ROD_TOP - 0.0012, 0);
  for (const g of [foot, boss, rod, collar, ball]) g.deleteAttribute('uv');
  return { foot: mergeGeometries(THREE, [foot, boss]), steel: mergeGeometries(THREE, [rod, collar, ball]) };
}

/** Geometries with positions and normals only, as one. */
function mergeGeometries(THREE, geometries) {
  let vertices = 0;
  let indices = 0;
  for (const g of geometries) {
    vertices += g.attributes.position.count;
    indices += g.index ? g.index.count : g.attributes.position.count;
  }
  const position = new Float32Array(vertices * 3);
  const normal = new Float32Array(vertices * 3);
  const index = new Uint32Array(indices);
  let v = 0;
  let i = 0;
  for (const g of geometries) {
    position.set(g.attributes.position.array, v * 3);
    normal.set(g.attributes.normal.array, v * 3);
    const count = g.index ? g.index.count : g.attributes.position.count;
    for (let k = 0; k < count; k += 1) index[i + k] = v + (g.index ? g.index.getX(k) : k);
    v += g.attributes.position.count;
    i += count;
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(position, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  merged.setIndex(new THREE.BufferAttribute(index, 1));
  return merged;
}

/** A soft dark ring on the table round the stand's foot, where little light reaches. */
function contactShadow(THREE) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const glow = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  glow.addColorStop(0, 'rgba(0, 0, 0, 0.62)');
  glow.addColorStop(0.5, 'rgba(0, 0, 0, 0.5)');
  glow.addColorStop(0.62, 'rgba(0, 0, 0, 0.22)');
  glow.addColorStop(0.8, 'rgba(0, 0, 0, 0.05)');
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 128, 128);
  const texture = pictureTexture(THREE, canvas);
  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry(FOOT_RADIUS * 3.2, FOOT_RADIUS * 3.2).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false }),
  );
  blob.position.y = 0.0006;
  blob.renderOrder = -1;
  return blob;
}

// ---------------------------------------------------------------------------
// The beat, in the shaders: every point of the heart is moved from where it
// is at rest, in the heart's own frame. Below the base, the ventricles: the
// wall squeezed in about the left ventricle's axis (keeping its volume, so
// it thickens as the cavity narrows; the right ventricle's free wall moving
// in a little more), twisted (the apex one way, the base a little the other)
// and the base drawn down towards the apex, which hardly moves; above it,
// the atria stretched as their floor goes down, and squeezed a little of
// their own just before. Muscle the narrowed artery feeds stops moving in a
// heart attack (`uDead`).

const glsl = (n) => (Number.isInteger(n) ? n.toFixed(1) : String(n));
/** Round the left ventricle's axis, the middle of the artery's territory: from the front over to the septum. */
const TERRITORY_TURN = 115 * DEG;

const BEAT_COMMON = /* glsl */ `
uniform float uSqueeze;
uniform float uAtrial;
uniform float uDead;
const vec2 HEART_LV_AXIS = vec2(${glsl(LV_AXIS[0])}, ${glsl(LV_AXIS[1])});
const vec3 HEART_LA = vec3(${LA_CENTRE.map(glsl).join(', ')});
const vec3 HEART_RA = vec3(${RA_CENTRE.map(glsl).join(', ')});
const float HEART_APEX = -0.09;
// How much of the muscle (0 to 1) the narrowed artery feeds: the front of
// the left ventricle's wall and the front of the septum, below where the
// artery is narrowed, and the whole of the apex. The turn round the axis
// is measured from the artery's side as an angle from 0 to pi (atan of a
// cross and a dot product), which cannot wrap round.
float heartTerritory(vec3 h) {
  vec2 r = h.xz - HEART_LV_AXIS;
  float y = clamp((h.y + 0.03) / 0.06, -1.0, 1.0);
  float outer = 0.031 * sqrt(max(0.0, 1.0 - y * y));
  float wall = 1.0 - smoothstep(outer - 0.001, outer + 0.0025, length(r));
  vec2 way = vec2(${glsl(Math.cos(TERRITORY_TURN))}, ${glsl(Math.sin(TERRITORY_TURN))});
  float off = abs(atan(way.x * r.y - way.y * r.x, dot(way, r) + 1e-9));
  float sector = 1.0 - smoothstep(1.35, 1.75, off);
  float below = 1.0 - smoothstep(-0.026, -0.014, h.y);
  float apex = 1.0 - smoothstep(-0.07, -0.056, h.y);
  return wall * below * max(sector, apex);
}
vec3 heartBeat(vec3 h) {
  float s = uSqueeze * (1.0 - uDead * heartTerritory(h));
  float ventricle = 1.0 - smoothstep(-0.006, 0.004, h.y);
  vec2 r = h.xz - HEART_LV_AXIS;
  float r2 = dot(r, r);
  float len = sqrt(r2);
  // The cavity's radius at this height; inside it everything narrows
  // alike, outside it each ring of the wall keeps its area.
  float yc = min(h.y, -0.026);
  float q = (yc + 0.026) / 0.054;
  float cavity = 0.0205 * sqrt(max(0.0, 1.0 - q * q));
  float k = 0.5 * cavity * cavity * s * ventricle;
  float narrowed = sqrt(max(r2 - k * min(1.0, r2 / max(cavity * cavity, 1e-8)), 0.0));
  float y = clamp((h.y + 0.03) / 0.06, -1.0, 1.0);
  float outer = 0.031 * sqrt(max(0.0, 1.0 - y * y));
  narrowed = max(narrowed - 0.004 * s * ventricle * smoothstep(outer, outer + 0.006, len), 0.0);
  vec2 moved = r * (narrowed / max(len, 1e-9));
  float along = clamp((h.y - HEART_APEX) / -HEART_APEX, 0.0, 1.0);
  float turn = s * ventricle * mix(-0.13, 0.05, along);
  float c = cos(turn);
  float sn = sin(turn);
  vec3 p = h;
  p.xz = HEART_LV_AXIS + vec2(c * moved.x + sn * moved.y, -sn * moved.x + c * moved.y);
  float descent = uSqueeze * mix(0.016, 0.011, smoothstep(-0.03, 0.01, h.x));
  p.y -= descent * (h.y < 0.0 ? along : 1.0 - smoothstep(0.0, 0.045, h.y));
  float atria = smoothstep(-0.004, 0.006, h.y) * uAtrial * 0.09;
  p += (HEART_LA - h) * atria * (1.0 - smoothstep(0.018, 0.036, distance(h, HEART_LA)));
  p += (HEART_RA - h) * atria * (1.0 - smoothstep(0.018, 0.036, distance(h, HEART_RA)));
  return p;
}
`;
// The normal of a surface after the beat, from how the beat moves two
// points beside each vertex.
const BEAT_NORMAL = /* glsl */ `
vec3 heartMoved = heartBeat(position);
if (dot(objectNormal, objectNormal) > 0.25) {
  vec3 t1 = normalize(cross(objectNormal, abs(objectNormal.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 t2 = cross(objectNormal, t1);
  vec3 a = heartBeat(position + t1 * 0.001) - heartMoved;
  vec3 b = heartBeat(position + t2 * 0.001) - heartMoved;
  vec3 turned = cross(a, b);
  if (dot(turned, turned) > 1e-14) objectNormal = normalize(turned);
}
`;

const NOISE_COMMON = /* glsl */ `
float heartHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
vec3 heartHash3(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
float heartNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(heartHash(i), heartHash(i + vec3(1.0, 0.0, 0.0)), f.x), mix(heartHash(i + vec3(0.0, 1.0, 0.0)), heartHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(heartHash(i + vec3(0.0, 0.0, 1.0)), heartHash(i + vec3(1.0, 0.0, 1.0)), f.x), mix(heartHash(i + vec3(0.0, 1.0, 1.0)), heartHash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
    f.z);
}
// The nearest and second nearest of points scattered one to a cell, and
// the nearest one's own number: the lobules of fat and their borders.
vec4 heartCells(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  float d1 = 9.0;
  float d2 = 9.0;
  vec3 nearest = i;
  for (int z = -1; z <= 1; z++) {
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec3 g = vec3(float(x), float(y), float(z));
        vec3 r = g + 0.15 + 0.7 * heartHash3(i + g) - f;
        float d = dot(r, r);
        if (d < d1) { d2 = d1; d1 = d; nearest = i + g; }
        else if (d < d2) { d2 = d; }
      }
    }
  }
  return vec4(sqrt(d1), sqrt(d2), 0.0, heartHash(nearest + 5.17));
}
vec3 heartLinear(vec3 c) { return pow(c, vec3(2.2)); }
// A normal tilted by the slope of a relief (bump mapping without texture
// coordinates), in millimetres to stay well inside a phone's precision.
vec3 heartPerturb(vec3 surfPos, vec3 n, vec2 dHdxy, float faceDir) {
  vec3 sx = dFdx(surfPos);
  vec3 sy = dFdy(surfPos);
  vec3 r1 = cross(sy, n);
  vec3 r2 = cross(n, sx);
  float det = dot(sx, r1) * faceDir;
  vec3 grad = sign(det) * (dHdxy.x * r1 + dHdxy.y * r2);
  return normalize(abs(det) * n - grad);
}
`;

// The heart's surface: muscle under a wet, glossy epicardium, faintly
// streaked along its fibres; yellow fat in small lobules along the grooves;
// the great vessels coloured as textbooks colour them (red where the blood
// carries oxygen, blue where it does not); inside the chambers a smooth
// lining, ridged in the ventricles. Where the narrowed artery's muscle
// starves: pale, then dark and mottled as it dies, then a grey-white scar,
// thinner than the wall was. HEART_CLEAN leaves the story out (the heart
// that never smoked); HEART_LITE the finest detail and the relief.
const HEART_VERTEX_HEAD = /* glsl */ `
attribute vec4 aTissue;
attribute float aSide;
attribute float aShade;
uniform float uScar;
varying vec3 vHeartPlace;
varying vec4 vHeartTissue;
varying float vHeartSide;
varying float vHeartShade;
varying float vHeartTerritory;
${BEAT_COMMON}
`;
const HEART_VERTEX_PLACE = /* glsl */ `
vHeartPlace = position;
vHeartTissue = aTissue;
vHeartSide = aSide;
vHeartShade = aShade;
#ifdef HEART_CLEAN
  vHeartTerritory = 0.0;
#else
  vHeartTerritory = heartTerritory(position);
#endif
// A scar is thinner than the muscle it replaced: its outside sinks in.
vec3 transformed = heartMoved - objectNormal * (0.0025 * uScar * vHeartTerritory * (1.0 - aTissue.w) * (1.0 - aTissue.x));
`;
const HEART_FRAGMENT_HEAD = /* glsl */ `
uniform float uSeeThrough;
uniform float uModelScale;
uniform float uIschaemia;
uniform float uNecrosis;
uniform float uScar;
varying vec3 vHeartPlace;
varying vec4 vHeartTissue;
varying float vHeartSide;
varying float vHeartShade;
varying float vHeartTerritory;
float heartRelief;
float heartInner;
float heartScar;
const vec2 HEART_AXIS = vec2(${glsl(LV_AXIS[0])}, ${glsl(LV_AXIS[1])});
${NOISE_COMMON}
`;
const HEART_FRAGMENT_BODY = /* glsl */ `
{
  vec3 p = vHeartPlace;
  float fat = vHeartTissue.x;
  float red = vHeartTissue.y;
  float blue = vHeartTissue.z;
  float inner = vHeartTissue.w;
  float muscle = clamp(1.0 - fat - red - blue - inner, 0.0, 1.0);
  float wide = heartNoise(p * 45.0);
  float mottle = heartNoise(p * 170.0 + 3.1);
  #ifdef HEART_LITE
    float fine = 0.5;
    float streaks = 0.5;
  #else
    float fineFade = 1.0 - smoothstep(0.35, 0.9, length(fwidth(p * 800.0)));
    float fine = mix(0.5, heartNoise(p * 800.0), fineFade);
    // The muscle's fibres, seen faintly through the epicardium: running
    // obliquely down and round the ventricles.
    vec2 r = p.xz - HEART_AXIS;
    vec3 circum = normalize(vec3(-r.y, 0.0, r.x) + vec3(0.0, 1e-6, 0.0));
    vec3 fibre = normalize(0.5 * circum - vec3(0.0, 0.866, 0.0));
    vec3 across = normalize(cross(fibre, vec3(r.x, 0.0, r.y) + vec3(0.0, 1e-6, 0.0)));
    float streakFade = 1.0 - smoothstep(0.3, 0.8, fwidth(dot(p, across) * 1500.0));
    float streaks = mix(0.5, heartNoise(vec3(dot(p, across) * 1500.0, dot(p, fibre) * 90.0, p.y * 30.0)), streakFade);
  #endif

  // The muscle: a deep red, uneven, a little browner in places.
  float patches = heartNoise(p * 18.0 + 5.3);
  vec3 flesh = mix(heartLinear(vec3(0.4, 0.085, 0.08)), heartLinear(vec3(0.6, 0.15, 0.13)), clamp(0.15 + 0.55 * wide + 0.3 * mottle, 0.0, 1.0));
  flesh = mix(flesh, heartLinear(vec3(0.46, 0.14, 0.12)), 0.35 * smoothstep(0.45, 0.8, patches));
  flesh *= (0.93 + 0.1 * fine) * (0.93 + 0.14 * streaks);
  // Small vessels under the epicardium: a fine dark network over the muscle.
  float network = 0.0;
  #ifndef HEART_LITE
    float twig = heartNoise(p * vec3(190.0, 60.0, 190.0) + vec3(1.3, 7.1, 2.9));
    float twigLine = 1.0 - smoothstep(0.0, 0.012 + 1.2 * fwidth(twig), abs(twig - 0.5));
    float vein = heartNoise(p * vec3(80.0, 26.0, 80.0) + vec3(4.1, 0.7, 9.3));
    float veinLine = 1.0 - smoothstep(0.0, 0.01 + 1.2 * fwidth(vein), abs(vein - 0.5));
    network = max(twigLine * 0.28 * smoothstep(0.4, 0.7, heartNoise(p * 40.0 + 2.2)), veinLine * 0.4 * smoothstep(0.45, 0.75, heartNoise(p * 25.0 + 8.8)));
    flesh = mix(flesh, heartLinear(vec3(0.26, 0.04, 0.1)), network * muscle);
  #endif
  // Fat in the grooves: yellow, in small lobules with paler borders.
  vec4 lobule = fat > 0.01 ? heartCells(p * 480.0 + (vec3(wide, mottle, fine) - 0.5) * 0.8) : vec4(0.3, 1.0, 0.0, 0.5);
  float lobuleEdge = lobule.y - lobule.x;
  vec3 fatColour = mix(heartLinear(vec3(0.9, 0.7, 0.32)), heartLinear(vec3(0.98, 0.84, 0.5)), 0.35 + 0.5 * lobule.w);
  fatColour = mix(fatColour, heartLinear(vec3(1.0, 0.93, 0.74)), 0.25 * (1.0 - smoothstep(0.0, 0.12, lobuleEdge)));
  // The great vessels, coloured as textbooks colour them.
  vec3 artery = mix(heartLinear(vec3(0.66, 0.17, 0.16)), heartLinear(vec3(0.76, 0.27, 0.24)), wide) * (0.95 + 0.08 * fine);
  vec3 veinColour = mix(heartLinear(vec3(0.28, 0.33, 0.56)), heartLinear(vec3(0.37, 0.43, 0.66)), wide) * (0.95 + 0.08 * fine);
  // Inside the chambers and the vessels: a smooth lining, a little paler;
  // seen through, red on the left (blood with oxygen) and blue on the right.
  vec3 lining = heartLinear(vec3(0.74, 0.36, 0.33));
  lining = mix(lining, vHeartSide > 0.0 ? heartLinear(vec3(0.86, 0.16, 0.14)) : heartLinear(vec3(0.24, 0.32, 0.8)), 0.75 * uSeeThrough);
  #ifndef HEART_LITE
    // The ridges of muscle that line the ventricles, along their length.
    float ridges = heartNoise(vec3(p.x * 700.0, p.y * 90.0, p.z * 700.0));
    lining *= mix(1.0, 0.8 + 0.3 * ridges, (1.0 - smoothstep(-0.03, -0.004, p.y)) * (1.0 - uSeeThrough));
  #endif
  vec3 colour = flesh * muscle + fatColour * fat + artery * red + veinColour * blue + lining * inner;
  heartInner = inner;
  heartScar = 0.0;

  #ifndef HEART_CLEAN
    // The muscle the narrowed artery feeds: pale when starved of blood,
    // dark and mottled as it dies, grey-white once healed into a scar.
    float edgeNoise = heartNoise(p * 140.0 + 7.3);
    float t = smoothstep(0.2, 0.7, vHeartTerritory + 0.3 * (edgeNoise - 0.5)) * (muscle + inner);
    vec3 pale = heartLinear(vec3(0.7, 0.5, 0.48)) * (0.94 + 0.1 * wide);
    float blotch = 0.65 * heartNoise(p * 70.0 + 9.1) + 0.35 * mottle;
    vec3 dark = mix(heartLinear(vec3(0.2, 0.045, 0.11)), heartLinear(vec3(0.36, 0.08, 0.16)), smoothstep(0.3, 0.75, blotch));
    vec3 scar = mix(heartLinear(vec3(0.72, 0.64, 0.62)), heartLinear(vec3(0.82, 0.76, 0.73)), clamp(0.3 * streaks + 0.3 * fine + 0.4 * wide, 0.0, 1.0));
    scar = mix(scar, heartLinear(vec3(0.6, 0.34, 0.33)), 0.35 * smoothstep(0.5, 0.85, 0.6 * mottle + 0.4 * wide));
    colour = mix(colour, pale, t * uIschaemia * (1.0 - uNecrosis));
    colour = mix(colour, dark, t * uNecrosis * (1.0 - uScar));
    colour = mix(colour, scar, t * uScar);
    heartScar = t * uScar;
  #endif

  diffuseColor.rgb = colour;
  roughnessFactor = mix(mix(0.42, 0.36, fat), 0.55, heartScar);
  // The relief, in metres: lobules of fat domed between their borders,
  // a fine grain, the fibres, a scar puckered.
  heartRelief = 0.0003 * fat * smoothstep(0.0, 0.4, lobuleEdge) + 0.00005 * (fine - 0.5) + 0.00008 * (streaks - 0.5) * muscle
    + 0.00014 * (mottle - 0.5) + 0.00008 * network * muscle - 0.0004 * heartScar * heartNoise(p * 330.0);
}
`;
const HEART_FRAGMENT_NORMAL = /* glsl */ `
#ifndef HEART_LITE
{
  vec2 slope = vec2(dFdx(heartRelief), dFdy(heartRelief)) * uModelScale * 1000.0;
  normal = heartPerturb(-vViewPosition * 1000.0, normal, slope * 0.6, faceDirection);
}
#endif
{
  // Seen through, the outline stays: the wall is clearer where it faces the eye.
  float facing = abs(dot(normalize(normal), normalize(vViewPosition)));
  diffuseColor.a = mix(diffuseColor.a, 1.0, uSeeThrough * pow(1.0 - facing, 2.0) * 0.8);
}
`;
const HEART_FRAGMENT_CLEARCOAT = /* glsl */ `
#if defined(USE_CLEARCOAT) && !defined(HEART_LITE)
{
  vec2 slope = vec2(dFdx(heartRelief), dFdy(heartRelief)) * uModelScale * 1000.0;
  clearcoatNormal = heartPerturb(-vViewPosition * 1000.0, clearcoatNormal, slope, faceDirection);
}
#endif
`;
const HEART_FRAGMENT_MATERIAL = /* glsl */ `
#ifdef USE_SHEEN
  material.sheenColor *= 1.0 - 0.7 * heartScar;
#endif
`;
// In the grooves and creases, and inside the chambers, less of the room's
// light reaches.
const HEART_FRAGMENT_SHADE = /* glsl */ `
{
  float shade = (1.0 - 0.75 * vHeartShade) * (1.0 - 0.35 * heartInner * (1.0 - uSeeThrough));
  reflectedLight.indirectDiffuse *= shade;
  reflectedLight.indirectSpecular *= shade;
  #ifdef USE_CLEARCOAT
    clearcoatSpecularIndirect *= shade;
  #endif
  #ifdef USE_SHEEN
    sheenSpecularIndirect *= shade;
  #endif
}
`;
const SOFT_HIGHLIGHTS = /* glsl */ `
outgoingLight = mix(outgoingLight, 0.8 + 0.2 * (1.0 - exp(-(outgoingLight - 0.8) / 0.2)), step(0.8, outgoingLight));
`;

// The cut face. Where a line of sight goes in through the cut, the first
// thing it meets is the inside of the heart's far wall: that is drawn (the
// heart's surface again, its inner side), shaded as the cut face would be
// where the line of sight crossed the cut. The beat moves the heart; the
// cut stays, so the point of the heart at rest that lies there now is
// found by undoing the beat (three steps of a fixed-point iteration), and
// what it is (muscle, fat, a vessel's wall, how far from the outside and
// from a chamber) is read from the cut map made when the heart was.
const CAP_VERTEX_HEAD = /* glsl */ `
varying vec3 vCapWorld;
`;
const CAP_VERTEX_BODY = /* glsl */ `
vCapWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
`;
const CAP_FRAGMENT_HEAD = /* glsl */ `
uniform highp mat4 projectionMatrix;
uniform sampler2D uCutMap;
uniform vec4 uCutRect;
uniform vec4 uPlane;
uniform mat4 uWorldToHeart;
uniform float uIschaemia;
uniform float uNecrosis;
uniform float uScar;
uniform float uModelScale;
varying vec3 vCapWorld;
vec3 capView;
vec3 capHeart;
float capFine;
${BEAT_COMMON}
${NOISE_COMMON}
// The muscle's bundles run round the chambers.
float capBundles(vec2 h) {
  vec2 roundWay = normalize(h - vec2(HEART_LV_AXIS.x, -0.026) + 1e-6);
  return heartNoise(vec3(dot(h, roundWay) * 1400.0, dot(h, vec2(-roundWay.y, roundWay.x)) * 160.0, 1.7));
}
// How the cut face stands up and sinks, in metres: bundles and grain (as
// far as a pixel can show them), fat lobules, a groove along the lining.
float capRelief(vec2 h) {
  vec4 cut = textureLod(uCutMap, clamp((h - uCutRect.xy) / uCutRect.zw, 0.001, 0.999), 0.0);
  float fat = smoothstep(0.3, 0.6, cut.b) * (1.0 - smoothstep(0.75, 0.9, cut.b));
  float lining = (1.0 - smoothstep(0.00025, 0.0007, cut.g * 0.0255)) * cut.a;
  float relief = -0.0002 * lining;
  if (fat > 0.01) {
    vec4 lobule = heartCells(vec3(h * 480.0, 2.3));
    relief += 0.00025 * fat * smoothstep(0.0, 0.4, lobule.y - lobule.x);
  }
  if (capFine > 0.01) {
    relief += capFine * (0.00005 * (capBundles(h) - 0.5) + 0.00003 * (heartNoise(vec3(h * 900.0, 4.2)) - 0.5));
  }
  return relief;
}
`;
const CAP_FRAGMENT_BODY = /* glsl */ `
{
  // Seen from the side the heart was kept on, the cut cannot be seen.
  if (dot(uPlane.xyz, cameraPosition) + uPlane.w > 0.0) discard;
  // Where the line of sight crossed the cut, and where that point of the
  // heart lies when it is at rest.
  vec3 sight = vCapWorld - cameraPosition;
  vec3 capWorld = cameraPosition - sight * (dot(uPlane.xyz, cameraPosition) + uPlane.w) / dot(uPlane.xyz, sight);
  vec3 seen = (uWorldToHeart * vec4(capWorld, 1.0)).xyz;
  capView = (viewMatrix * vec4(capWorld, 1.0)).xyz;
  vec3 h = seen;
  for (int i = 0; i < 3; i++) h = seen - (heartBeat(h) - h);
  capHeart = h;
  vec2 uv = clamp((h.xy - uCutRect.xy) / uCutRect.zw, 0.001, 0.999);
  vec4 cut = textureLod(uCutMap, uv, 0.0);
  // How much of the heart a pixel covers here, roughly (a phone's screen
  // about a thousand pixels high): detail finer than that is left out.
  float pixel = -capView.z * 2.0 / (projectionMatrix[1][1] * 1000.0 * max(uModelScale, 1e-4));
  float fromOutside = cut.r * 0.0255;
  float fromCavity = cut.g * 0.0255;
  float fat = smoothstep(0.3, 0.6, cut.b) * (1.0 - smoothstep(0.75, 0.9, cut.b));
  float vessel = smoothstep(0.8, 0.95, cut.b);
  float known = cut.a;

  // The muscle cut across: a deep red, in bundles running round the
  // chambers, finely grained.
  float wide = heartNoise(h * 45.0);
  capFine = 1.0 - smoothstep(0.35, 0.9, pixel * 1400.0);
  #ifdef HEART_LITE
    float bundles = 0.5;
    float grain = 0.5;
    capFine = 0.0;
  #else
    float bundles = mix(0.5, capBundles(h.xy), capFine);
    float grain = mix(0.5, heartNoise(vec3(h.xy * 900.0, 4.2)), capFine);
  #endif
  vec3 colour = mix(heartLinear(vec3(0.44, 0.09, 0.09)), heartLinear(vec3(0.62, 0.17, 0.15)), clamp(0.3 + 0.4 * wide + 0.3 * bundles, 0.0, 1.0));
  colour *= 0.92 + 0.14 * grain;
  // Fat under the epicardium and in the grooves; the walls of the great
  // vessels, pale.
  vec4 lobule = fat > 0.01 ? heartCells(vec3(h.xy * 480.0, 2.3)) : vec4(0.3, 1.0, 0.0, 0.5);
  vec3 fatColour = mix(heartLinear(vec3(0.9, 0.72, 0.36)), heartLinear(vec3(0.98, 0.86, 0.54)), lobule.w);
  colour = mix(colour, fatColour, fat * known);
  colour = mix(colour, heartLinear(vec3(0.88, 0.72, 0.68)), vessel * known);
  // The lining of the chambers and the epicardium: thin, pale lines.
  float lining = (1.0 - smoothstep(0.00025, 0.0007, fromCavity)) * known;
  float epicardium = (1.0 - smoothstep(0.0002, 0.0006, fromOutside)) * known;
  colour = mix(colour, heartLinear(vec3(0.86, 0.62, 0.58)), max(lining, epicardium) * 0.7);

  float scarHere = 0.0;
  #ifndef HEART_CLEAN
    // Through the whole thickness of the wall where the artery's muscle
    // died: pale, then dark, then the scar's grey-white streaks.
    float t = smoothstep(0.2, 0.7, heartTerritory(h) + 0.3 * (heartNoise(h * 140.0 + 7.3) - 0.5)) * (1.0 - fat) * (1.0 - vessel);
    vec3 pale = heartLinear(vec3(0.68, 0.48, 0.46));
    vec3 dark = mix(heartLinear(vec3(0.2, 0.045, 0.11)), heartLinear(vec3(0.36, 0.08, 0.16)), smoothstep(0.3, 0.75, heartNoise(h * 70.0 + 9.1)));
    vec3 scar = mix(heartLinear(vec3(0.72, 0.64, 0.62)), heartLinear(vec3(0.86, 0.8, 0.77)), bundles);
    scar = mix(scar, heartLinear(vec3(0.58, 0.3, 0.3)), 0.3 * smoothstep(0.5, 0.85, heartNoise(h * 90.0 + 1.9)));
    colour = mix(colour, pale, t * uIschaemia * (1.0 - uNecrosis));
    colour = mix(colour, dark, t * uNecrosis * (1.0 - uScar));
    colour = mix(colour, scar, t * uScar);
    scarHere = t * uScar;
  #endif

  diffuseColor.rgb = colour;
  roughnessFactor = mix(mix(0.5, 0.4, fat), 0.6, scarHere);

  // The cut face lies on the cut: nothing beyond it shows through it.
  if (known > 0.5) {
    vec4 clip = projectionMatrix * vec4(capView, 1.0);
    gl_FragDepth = clamp(0.5 + 0.5 * clip.z / clip.w, 0.0, 1.0);
  } else {
    gl_FragDepth = gl_FragCoord.z;
  }
}
`;
const CAP_FRAGMENT_FACING = /* glsl */ `
normal = normalize((viewMatrix * vec4(-uPlane.xyz, 0.0)).xyz);
nonPerturbedNormal = normal;
`;
const CAP_FRAGMENT_NORMAL = /* glsl */ `
#ifndef HEART_LITE
{
  // The slope of the relief along the cut's two directions, measured on
  // the cut, tilts the face's normal.
  vec3 alongX = normalize((viewMatrix * vec4(uWorldToHeart[0][0], uWorldToHeart[1][0], uWorldToHeart[2][0], 0.0)).xyz);
  vec3 alongY = normalize((viewMatrix * vec4(uWorldToHeart[0][1], uWorldToHeart[1][1], uWorldToHeart[2][1], 0.0)).xyz);
  const float apart = 0.00012;
  float here = capRelief(capHeart.xy);
  float slopeX = (capRelief(capHeart.xy + vec2(apart, 0.0)) - here) / apart;
  float slopeY = (capRelief(capHeart.xy + vec2(0.0, apart)) - here) / apart;
  normal = normalize(normal - slopeX * alongX - slopeY * alongY);
}
#endif
`;

// The coronary vessels on the surface: arteries red, veins a dark blue.
// The narrowed artery swells where its plaque is, pale yellow; seen
// through, its wall is clear and the blood inside it shows, narrowing to
// nothing as the plaque and then the clot close it, and the stent's mesh
// where it was opened.
const TUBE_VERTEX_HEAD = /* glsl */ `
attribute float aAlong;
attribute float aRadius;
attribute float aKind;
attribute float aAround;
uniform float uPlaque;
uniform float uClot;
uniform float uStent;
uniform float uScar;
varying float vTubeAlong;
varying float vTubeKind;
varying float vTubeAround;
varying float vTubePlaque;
${BEAT_COMMON}
float tubePlaque(float along) {
  return 1.0 - smoothstep(0.0, ${glsl(PLAQUE_LENGTH / 2)}, abs(along - ${glsl(PLAQUE_ALONG)}));
}
`;
const TUBE_VERTEX_BODY = /* glsl */ `
vTubeAlong = aAlong;
vTubeKind = aKind;
vTubeAround = aAround;
vTubePlaque = aKind < 0.5 ? tubePlaque(aAlong) : 0.0;
// Over a scar, the wall has thinned: the vessels on it sink with it.
vec3 rested = position - normalize(position - vec3(0.013, -0.026, -0.004)) * 0.0025 * uScar * heartTerritory(position);
#ifdef TUBE_LUMEN
  // The blood inside: narrowed by the plaque, closed by the clot, held
  // open by the stent.
  float closed = vTubePlaque * clamp(uPlaque * (1.0 - 0.8 * uStent) + uClot, 0.0, 1.0);
  vec3 transformed = heartBeat(rested - normal * aRadius * 0.62 * closed * 0.97);
#else
  vec3 transformed = heartBeat(rested + normal * aRadius * 0.4 * vTubePlaque * uPlaque);
#endif
`;
const TUBE_FRAGMENT_HEAD = /* glsl */ `
uniform float uPlaque;
uniform float uClot;
uniform float uStent;
uniform float uSeeThrough;
varying float vTubeAlong;
varying float vTubeKind;
varying float vTubeAround;
varying float vTubePlaque;
float tubeMetal;
`;
const TUBE_FRAGMENT_BODY = /* glsl */ `
{
  vec3 artery = pow(vec3(0.78, 0.13, 0.11), vec3(2.2));
  vec3 vein = pow(vec3(0.26, 0.22, 0.46), vec3(2.2));
  vec3 colour = vTubeKind > 1.5 ? vein : artery;
  tubeMetal = 0.0;
  #ifdef TUBE_LUMEN
    // Blood: dark where the clot is.
    colour = mix(pow(vec3(0.72, 0.05, 0.05), vec3(2.2)), pow(vec3(0.22, 0.02, 0.03), vec3(2.2)), vTubePlaque * uClot);
  #else
    #ifndef HEART_CLEAN
      // The plaque, pale yellow through the swollen wall.
      colour = mix(colour, pow(vec3(0.92, 0.82, 0.55), vec3(2.2)), smoothstep(0.1, 0.6, vTubePlaque) * smoothstep(0.1, 0.6, uPlaque) * 0.8);
      // Seen through: the wall clear, but the stent's mesh.
      float diamonds = min(abs(fract(vTubeAlong * 900.0 + vTubeAround * 6.0) - 0.5), abs(fract(vTubeAlong * 900.0 - vTubeAround * 6.0) - 0.5));
      float wire = (1.0 - smoothstep(0.06, 0.06 + fwidth(vTubeAlong * 900.0) * 1.5, diamonds)) * step(0.05, vTubePlaque) * uStent * uSeeThrough;
      colour = mix(colour, vec3(0.75, 0.76, 0.8), wire);
      tubeMetal = wire;
      diffuseColor.a = mix(diffuseColor.a, 1.0, wire);
    #endif
  #endif
  diffuseColor.rgb = colour;
  roughnessFactor = mix(0.35, 0.25, tubeMetal);
}
`;
const TUBE_FRAGMENT_METAL = /* glsl */ `
metalnessFactor = max(metalnessFactor, tubeMetal);
`;

// The valves' leaflets: pale, thin and a little translucent at their free
// edges; the cords to the papillary muscles whiter.
const VALVE_VERTEX_HEAD = /* glsl */ `
attribute float aEdge;
varying float vValveEdge;
${BEAT_COMMON}
`;
const VALVE_VERTEX_BODY = /* glsl */ `
vValveEdge = aEdge;
transformed = heartBeat(transformed);
`;
const VALVE_FRAGMENT_HEAD = /* glsl */ `
varying float vValveEdge;
`;
const VALVE_FRAGMENT_BODY = /* glsl */ `
// Pinker at the ring they hang from, yellower along their free edges.
diffuseColor.rgb *= vValveEdge > 1.5 ? vec3(1.04, 1.02, 1.0)
  : mix(vec3(0.9, 0.72, 0.7), vec3(1.0), smoothstep(0.0, 0.45, vValveEdge)) * mix(vec3(1.0), vec3(1.02, 0.94, 0.84), smoothstep(0.6, 1.0, vValveEdge));
`;

// The blood, seen through: small drops carried along the ways through the
// heart, red where they carry oxygen and blue where they do not, moved by
// the beat as the walls about them are.
const BLOOD_VERTEX = /* glsl */ `
attribute float aOxygen;
uniform float uSize;
uniform float uHalfHeight;
varying float vOxygen;
#include <common>
#include <clipping_planes_pars_vertex>
${BEAT_COMMON}
void main() {
  vOxygen = aOxygen;
  vec3 transformed = heartBeat(position);
  vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  float scale = length(modelMatrix[0].xyz);
  gl_PointSize = max(1.0, uSize * scale * projectionMatrix[1][1] * uHalfHeight / -mvPosition.z);
  #include <clipping_planes_vertex>
}
`;
const BLOOD_FRAGMENT = /* glsl */ `
uniform float uAmount;
varying float vOxygen;
#include <common>
#include <clipping_planes_pars_fragment>
void main() {
  #include <clipping_planes_fragment>
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float r = dot(c, c);
  if (r > 1.0) discard;
  vec3 colour = mix(vec3(0.16, 0.3, 0.95), vec3(0.95, 0.1, 0.08), vOxygen);
  // A little rounded: lighter in the middle.
  colour *= 0.75 + 0.45 * (1.0 - r);
  gl_FragColor = vec4(colour, uAmount * (1.0 - smoothstep(0.6, 1.0, r)));
}
`;

/** How many drops of blood go round each side of the heart. */
const BLOOD_DROPS = { full: 260, lite: 140 };

/**
 * The drops of blood: each on one of the ways through its side of the
 * heart, held back by a valve while it is shut, quick through the
 * ventricle and out once the valves out of it open.
 */
class Blood {
  constructor(THREE, kit, { lite = false, uniforms }) {
    this.paths = kit.paths;
    const perSide = BLOOD_DROPS[lite ? 'lite' : 'full'];
    const random = numbers(97);
    this.drops = [];
    for (const side of ['right', 'left']) {
      const ways = this.paths.map((p, i) => ({ p, i })).filter(({ p }) => p.side === side);
      const total = ways.reduce((sum, { p }) => sum + p.weight, 0);
      for (let k = 0; k < perSide; k += 1) {
        this.drops.push({ side, ways, total, path: 0, u: random(), offset: [random() - 0.5, random() - 0.5, random() - 0.5], random });
        this.choose(this.drops[this.drops.length - 1]);
      }
    }
    this.position = new Float32Array(this.drops.length * 3);
    const oxygen = new Float32Array(this.drops.length);
    this.drops.forEach((d, i) => { oxygen[i] = d.side === 'left' ? 1 : 0; });
    const geometry = new THREE.BufferGeometry();
    this.attribute = new THREE.BufferAttribute(this.position, 3);
    this.attribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', this.attribute);
    geometry.setAttribute('aOxygen', new THREE.BufferAttribute(oxygen, 1));
    this.uniforms = { ...uniforms, uSize: { value: 0.0026 }, uHalfHeight: { value: 400 }, uAmount: { value: 0 } };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: BLOOD_VERTEX,
      fragmentShader: BLOOD_FRAGMENT,
      transparent: true,
      depthWrite: false,
      clipping: true,
    });
    this.points = new THREE.Points(geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 1;
    this.points.visible = false;
    const size = new THREE.Vector2();
    this.points.onBeforeRender = (renderer) => {
      renderer.getDrawingBufferSize(size);
      this.uniforms.uHalfHeight.value = size.y / 2;
    };
    // Spread them along their ways as they would be after a while.
    for (let i = 0; i < 40; i += 1) this.step(0.05, { av: 1, sl: 1 });
  }

  /** A way through its side for a drop that starts again, the commoner ways more often. */
  choose(drop) {
    let pick = drop.random() * drop.total;
    for (const { p, i } of drop.ways) {
      pick -= p.weight;
      if (pick <= 0) {
        drop.path = i;
        return;
      }
    }
    drop.path = drop.ways[drop.ways.length - 1].i;
  }

  /** Carry the drops on `delta` seconds, the valves as open as `beat` says. */
  step(delta, beat) {
    for (const drop of this.drops) {
      const path = this.paths[drop.path];
      const { av, sl } = path;
      let speed;
      // In metres a second, along the way (a sketch, slower than blood is).
      if (drop.u < av) speed = 0.012 + 0.07 * beat.av;
      else if (drop.u < sl) speed = 0.05 * beat.av + 0.3 * beat.sl;
      else speed = 0.02 + 0.3 * beat.sl;
      let u = drop.u + (speed * delta) / path.total;
      if (drop.u < av && u >= av && beat.av < 0.3) u = av - 0.002 - 0.01 * drop.random();
      if (drop.u < sl && u >= sl && beat.sl < 0.3) u = sl - 0.002 - 0.02 * drop.random();
      if (u >= 1) {
        u = 0;
        this.choose(drop);
      }
      drop.u = u;
    }
  }

  /** Where each drop is, in the heart's frame, for the drawing. */
  write() {
    this.drops.forEach((drop, i) => {
      const path = this.paths[drop.path];
      const want = drop.u * path.total;
      const { lengths, points, radii } = path;
      let k = 1;
      while (k < lengths.length - 1 && lengths[k] < want) k += 1;
      const span = lengths[k] - lengths[k - 1] || 1;
      const t = Math.min(1, Math.max(0, (want - lengths[k - 1]) / span));
      const r = (radii[k - 1] + (radii[k] - radii[k - 1]) * t) * 1.5;
      for (let a = 0; a < 3; a += 1) {
        this.position[i * 3 + a] = points[(k - 1) * 3 + a] + (points[k * 3 + a] - points[(k - 1) * 3 + a]) * t + drop.offset[a] * r;
      }
    });
    this.attribute.needsUpdate = true;
  }
}

// ---------------------------------------------------------------------------
// One heart on its stand.

/** How far the cut sweeps: from beyond the heart in front of the four-chamber plane down to it. */
const CUT_FROM = 0.1;
/** How far the heart turns on its rod for the cut: its four-chamber plane towards the viewer. */
const CUT_TURN = -Math.atan2(H_Z[0], H_Z[2]);

/**
 * One heart on its stand, set by `setState` to a point of the story,
 * beating as `update` is called. `group` is what to place; the stand's
 * foot is its origin.
 */
export class Heart {
  constructor(THREE, kit, { label = null, clean = false } = {}) {
    this.THREE = THREE;
    this.kit = kit;
    this.clean = clean;
    this.group = new THREE.Group();
    // The heart turns on the ball at the top of the rod; `body` holds it
    // in its own frame, its support on the ball.
    this.model = new THREE.Group();
    this.model.position.set(0, ROD_TOP, 0);
    this.turn = new THREE.Group();
    this.body = new THREE.Group();
    const axes = new THREE.Matrix4().makeBasis(
      new THREE.Vector3(...H_X), new THREE.Vector3(...H_Y), new THREE.Vector3(...H_Z),
    );
    this.body.quaternion.setFromRotationMatrix(axes);
    this.body.position.set(-kit.support[0], -kit.support[1], -kit.support[2]);
    this.turn.add(this.body);
    this.model.add(this.turn);
    this.group.add(this.model);

    // Shared by everything that beats.
    this.beatUniforms = {
      uSqueeze: { value: 0 },
      uAtrial: { value: 0 },
      uDead: { value: 0 },
    };
    this.storyUniforms = {
      uIschaemia: { value: 0 },
      uNecrosis: { value: 0 },
      uScar: { value: 0 },
      uPlaque: { value: 0 },
      uClot: { value: 0 },
      uStent: { value: 0 },
      uSeeThrough: { value: 0 },
      uModelScale: { value: 1 },
    };
    const uniforms = { ...this.beatUniforms, ...this.storyUniforms };

    // The cut: a plane that keeps what lies behind the four-chamber plane
    // (in the heart's frame, z less than the cut's), in the world's frame
    // for the renderer; and the plane that rises as the heart is placed.
    this.cutPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 10);
    this.bodyPlane = new THREE.Plane();
    this.revealPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 100);
    this.groupPlane = new THREE.Plane();
    this.revealAt = 1;
    const clipping = [this.cutPlane, this.revealPlane];

    // The heart: a wet film over the tissue (the clearcoat) and light
    // scattered back out of it at grazing angles (the sheen, red).
    this.heartMaterial = new THREE.MeshPhysicalMaterial({
      color: 0xffffff, roughness: 0.42, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.12,
      sheen: 1, sheenRoughness: 0.45, sheenColor: new THREE.Color(0.5, 0.13, 0.11),
    });
    if (clean) this.heartMaterial.defines.HEART_CLEAN = '';
    this.heartMaterial.clippingPlanes = clipping;
    this.heartMaterial.clipShadows = true;
    this.heartMaterial.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = patch(shader.vertexShader, [
        ['#include <common>', `#include <common>\n${HEART_VERTEX_HEAD}`],
        ['#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${BEAT_NORMAL}`],
        ['#include <begin_vertex>', HEART_VERTEX_PLACE],
      ]);
      shader.fragmentShader = patch(shader.fragmentShader, [
        ['#include <common>', `#include <common>\n${HEART_FRAGMENT_HEAD}`],
        ['#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${HEART_FRAGMENT_BODY}`],
        ['#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${HEART_FRAGMENT_NORMAL}`],
        ['#include <clearcoat_normal_fragment_begin>', `#include <clearcoat_normal_fragment_begin>\n${HEART_FRAGMENT_CLEARCOAT}`],
        ['#include <lights_physical_fragment>', `#include <lights_physical_fragment>\n${HEART_FRAGMENT_MATERIAL}`],
        ['#include <aomap_fragment>', `#include <aomap_fragment>\n${HEART_FRAGMENT_SHADE}`],
        ['#include <opaque_fragment>', `${SOFT_HIGHLIGHTS}\n#include <opaque_fragment>`],
      ]);
    };
    // The shadow it throws beats with it.
    this.depthMaterial = new THREE.MeshDepthMaterial();
    this.depthMaterial.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.beatUniforms);
      shader.vertexShader = patch(shader.vertexShader, [
        ['#include <common>', `#include <common>\n${BEAT_COMMON}`],
        ['#include <begin_vertex>', 'vec3 transformed = heartBeat(position);'],
      ]);
    };
    this.surface = new THREE.Group();
    for (const piece of kit.heart) {
      const mesh = new THREE.Mesh(piece, this.heartMaterial);
      mesh.castShadow = true;
      mesh.customDepthMaterial = this.depthMaterial;
      mesh.renderOrder = 2;
      mesh.frustumCulled = false;
      this.surface.add(mesh);
    }
    this.body.add(this.surface);

    // The cut face: the heart's surface again, its inner side, after it.
    this.capUniforms = {
      ...uniforms,
      uCutMap: { value: kit.cut.texture },
      uCutRect: { value: new THREE.Vector4(...kit.cut.rect) },
      uPlane: { value: new THREE.Vector4() },
      uWorldToHeart: { value: new THREE.Matrix4() },
    };
    const capUniforms = this.capUniforms;
    this.capMaterial = new THREE.MeshPhysicalMaterial({
      color: 0xffffff, roughness: 0.5, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.18, side: THREE.BackSide,
    });
    if (clean) this.capMaterial.defines.HEART_CLEAN = '';
    this.capMaterial.clippingPlanes = clipping;
    this.capMaterial.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, capUniforms);
      shader.vertexShader = patch(shader.vertexShader, [
        ['#include <common>', `#include <common>\n${HEART_VERTEX_HEAD}\n${CAP_VERTEX_HEAD}`],
        ['#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${BEAT_NORMAL}`],
        ['#include <begin_vertex>', HEART_VERTEX_PLACE],
        ['#include <project_vertex>', `#include <project_vertex>\n${CAP_VERTEX_BODY}`],
      ]);
      shader.fragmentShader = patch(shader.fragmentShader, [
        ['#include <common>', `#include <common>\n${CAP_FRAGMENT_HEAD}`],
        ['#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${CAP_FRAGMENT_BODY}`],
        ['#include <normal_fragment_begin>', `#include <normal_fragment_begin>\n${CAP_FRAGMENT_FACING}`],
        ['#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${CAP_FRAGMENT_NORMAL}`],
        ['#include <opaque_fragment>', `${SOFT_HIGHLIGHTS}\n#include <opaque_fragment>`],
      ]);
    };
    this.cap = new THREE.Group();
    for (const piece of kit.heart) {
      const mesh = new THREE.Mesh(piece, this.capMaterial);
      mesh.renderOrder = 3;
      mesh.frustumCulled = false;
      this.cap.add(mesh);
    }
    this.cap.visible = false;
    this.body.add(this.cap);

    // The coronary vessels, and the blood inside the narrowed one.
    const tubeMaterial = (lumen) => {
      const m = new THREE.MeshPhysicalMaterial({
        color: 0xffffff, roughness: 0.35, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.15,
      });
      if (clean) m.defines.HEART_CLEAN = '';
      if (lumen) m.defines.TUBE_LUMEN = '';
      m.clippingPlanes = clipping;
      m.clipShadows = true;
      m.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = patch(shader.vertexShader, [
          ['#include <common>', `#include <common>\n${TUBE_VERTEX_HEAD}`],
          ['#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${BEAT_NORMAL}`],
          ['#include <begin_vertex>', TUBE_VERTEX_BODY],
        ]);
        shader.fragmentShader = patch(shader.fragmentShader, [
          ['#include <common>', `#include <common>\n${TUBE_FRAGMENT_HEAD}`],
          ['#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${TUBE_FRAGMENT_BODY}`],
          ['#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${TUBE_FRAGMENT_METAL}`],
          ['#include <opaque_fragment>', `${SOFT_HIGHLIGHTS}\n#include <opaque_fragment>`],
        ]);
      };
      return m;
    };
    this.tubeMaterial = tubeMaterial(false);
    this.lumenMaterial = tubeMaterial(true);
    this.coronaries = new THREE.Mesh(kit.coronaries, this.tubeMaterial);
    this.coronaries.castShadow = true;
    this.coronaries.renderOrder = 2;
    this.coronaries.frustumCulled = false;
    this.lumen = new THREE.Mesh(kit.lumen, this.lumenMaterial);
    this.lumen.renderOrder = 1;
    this.lumen.visible = false;
    this.lumen.frustumCulled = false;
    this.body.add(this.lumen, this.coronaries);

    // The valves: both atrioventricular valves in one, both semilunar in
    // another, each opened by its morph target.
    this.valveMaterial = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0xd2b9aa), roughness: 0.5, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.2,
      side: THREE.DoubleSide, sheen: 0.5, sheenRoughness: 0.5, sheenColor: new THREE.Color(0.7, 0.5, 0.45),
    });
    this.valveMaterial.clippingPlanes = clipping;
    this.valveMaterial.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.beatUniforms);
      shader.vertexShader = patch(shader.vertexShader, [
        ['#include <common>', `#include <common>\n${VALVE_VERTEX_HEAD}`],
        ['#include <project_vertex>', `${VALVE_VERTEX_BODY}\n#include <project_vertex>`],
      ]);
      shader.fragmentShader = patch(shader.fragmentShader, [
        ['#include <common>', `#include <common>\n${VALVE_FRAGMENT_HEAD}`],
        ['#include <color_fragment>', `#include <color_fragment>\n${VALVE_FRAGMENT_BODY}`],
      ]);
    };
    this.av = new THREE.Mesh(kit.av, this.valveMaterial);
    this.sl = new THREE.Mesh(kit.sl, this.valveMaterial);
    for (const v of [this.av, this.sl]) {
      v.morphTargetInfluences = [0];
      v.renderOrder = 1;
      v.frustumCulled = false;
      v.visible = false;
      this.body.add(v);
    }

    // The blood, seen through.
    this.blood = new Blood(THREE, kit, { lite: kit.detail === 'lite', uniforms: this.beatUniforms });
    this.blood.material.clippingPlanes = [this.revealPlane];
    this.body.add(this.blood.points);

    // The stand: black lacquer, and steel (a metal shows little but the
    // room it reflects, at the scene's strength: its colour carries the 1.3
    // times as much it is meant to reflect).
    const lacquer = new THREE.MeshPhysicalMaterial({
      color: 0x16131b, roughness: 0.38, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.08,
    });
    const steel = new THREE.MeshStandardMaterial({ color: new THREE.Color(0xc4c6ce).multiplyScalar(1.3), roughness: 0.3, metalness: 1 });
    for (const m of [lacquer, steel]) {
      m.clippingPlanes = [this.revealPlane];
      m.clipShadows = true;
    }
    this.stand = new THREE.Group();
    const foot = new THREE.Mesh(kit.foot, lacquer);
    const rod = new THREE.Mesh(kit.steel, steel);
    foot.castShadow = rod.castShadow = true;
    foot.receiveShadow = true;
    this.contact = contactShadow(THREE);
    this.foot = foot;
    this.stand.add(foot, rod, this.contact);
    this.group.add(this.stand);

    this.label = label ? makeLabel(THREE, label) : null;
    if (this.label) {
      this.label.position.set(0, ROD_TOP + kit.above + 0.03, 0);
      this.group.add(this.label);
    }

    this.view = 'outside';
    this.seeThrough = 0;
    this.seeThroughWanted = 0;
    this.cutWanted = 0;
    this.cutAmount = 0;
    this.phase = 0;
    this.state = heartState(0);
    this.setState(this.state);
  }

  /** Show a point of the story (`heartState`). */
  setState(state) {
    this.state = state;
    if (this.clean) return;
    const u = this.storyUniforms;
    u.uIschaemia.value = state.ischaemia;
    u.uNecrosis.value = state.necrosis;
    u.uScar.value = state.scar;
    u.uPlaque.value = state.plaque;
    u.uClot.value = state.clot;
    u.uStent.value = state.stent;
    this.beatUniforms.uDead.value = state.dead;
  }

  /** Beats a minute: the story's, or a calm 68 for the heart that never smoked. */
  get rate() {
    return this.clean ? 68 : this.state.rate;
  }

  /**
   * How the heart is shown: 'outside'; 'through', see-through, with its
   * valves and the blood going through it; or 'cut', turned on its rod and
   * cut open along its four chambers.
   */
  setView(view) {
    this.view = view === 'through' || view === 'cut' ? view : 'outside';
    this.seeThroughWanted = this.view === 'through' ? 1 : 0;
    this.cutWanted = this.view === 'cut' ? 1 : 0;
  }

  /** Whether the stand is shown; without it the heart's support is at the group's origin. */
  setStand(on) {
    this.stand.visible = on;
    this.model.position.y = on ? ROD_TOP : 0;
  }

  /** Grow up from the stand (or from the heart's lowest point, without it), from now on. */
  reveal() {
    this.revealAt = 0;
    this.drawReveal();
  }

  drawReveal() {
    const t = this.revealAt;
    const bottom = this.stand.visible ? 0 : this.model.position.y - this.kit.below - 0.01;
    const top = this.model.position.y + this.kit.above + 0.01;
    const height = t >= 1 ? 100 : bottom + (top - bottom) * (1 - (1 - t) ** 3);
    this.group.updateWorldMatrix(true, false);
    this.groupPlane.set(this.groupPlane.normal.set(0, -1, 0), height);
    this.revealPlane.copy(this.groupPlane).applyMatrix4(this.group.matrixWorld);
    this.contact.material.opacity = smooth(0, 0.35, t);
    if (this.label) this.label.material.opacity = smooth(0.75, 1, t);
  }

  /** Less detail, for a slow phone: no relief, no finest grain, no sheen. Nothing moves or changes size. */
  setLite(lite) {
    for (const m of [this.heartMaterial, this.capMaterial]) {
      if (lite === 'HEART_LITE' in m.defines) continue;
      if (lite) m.defines.HEART_LITE = '';
      else delete m.defines.HEART_LITE;
      m.needsUpdate = true;
    }
    this.heartMaterial.sheen = lite ? 0 : 1;
    for (const piece of this.surface.children) piece.castShadow = !lite;
  }

  /** A new title on the label, where there is one. */
  setLabel(text) {
    if (this.label) this.label.userData.write(text);
  }

  /** Beat, and move towards the view asked for, `delta` seconds on; `period` is how long one beat takes. */
  update(delta, period) {
    this.revealAt = Math.min(1, this.revealAt + delta / 1.1);
    this.drawReveal();
    this.phase = (this.phase + delta / period) % 1;
    const beat = beatAt(this.phase);
    this.beat = beat;
    const u = this.beatUniforms;
    u.uSqueeze.value = beat.squeeze;
    u.uAtrial.value = beat.atrial;
    this.av.morphTargetInfluences[0] = beat.av;
    this.sl.morphTargetInfluences[0] = beat.sl;

    // Faster out of see-through on the way to the cut, which waits for it.
    const step = Math.min(1, delta * (this.cutWanted ? 8 : 4));
    const before = this.seeThrough;
    this.seeThrough += (this.seeThroughWanted - this.seeThrough) * step;
    if (Math.abs(this.seeThroughWanted - this.seeThrough) < 0.01) this.seeThrough = this.seeThroughWanted;
    if (this.seeThrough !== before || this.seeThrough !== this.drawnSeeThrough) this.drawSeeThrough();
    if (this.seeThrough > 0) {
      // The blood moves at the beat's own pace, slowed with it.
      this.blood.step(delta * (0.88 / period), beat);
      this.blood.write();
    }

    // The heart turns on its rod and the cut sweeps down to its four
    // chambers in a second or so, and back.
    const cutting = this.cutWanted && this.seeThrough === 0;
    this.cutAmount = Math.min(1, Math.max(0, this.cutAmount + (cutting ? delta / 1.3 : -delta / 0.8)));
    this.drawCut();
  }

  drawCut() {
    const t = this.cutAmount;
    const on = t > 0;
    this.cap.visible = on;
    // The valves show inside the opened heart, and seen through.
    this.av.visible = this.sl.visible = on || this.seeThrough > 0;
    const eased = t * t * (3 - 2 * t);
    this.turn.rotation.y = CUT_TURN * smooth(0, 0.6, t);
    const z = on ? CUT_FROM + (CUT_Z - CUT_FROM) * smooth(0.25, 1, t) : 10;
    this.body.updateWorldMatrix(true, false);
    this.bodyPlane.set(this.bodyPlane.normal.set(0, 0, -1), eased > 0 ? z : 10);
    this.cutPlane.copy(this.bodyPlane).applyMatrix4(this.body.matrixWorld);
    const u = this.capUniforms;
    u.uPlane.value.set(this.cutPlane.normal.x, this.cutPlane.normal.y, this.cutPlane.normal.z, this.cutPlane.constant);
    u.uWorldToHeart.value.copy(this.body.matrixWorld).invert();
  }

  drawSeeThrough() {
    const t = this.seeThrough;
    this.drawnSeeThrough = t;
    const through = t > 0;
    for (const m of [this.heartMaterial, this.tubeMaterial]) {
      if (m.transparent !== through) {
        m.transparent = through;
        m.depthWrite = !through;
        m.needsUpdate = true;
      }
    }
    this.heartMaterial.opacity = 1 - 0.8 * t;
    this.tubeMaterial.opacity = 1 - 0.75 * t;
    this.storyUniforms.uSeeThrough.value = t;
    this.lumen.visible = through && !this.clean;
    this.blood.points.visible = through;
    this.blood.uniforms.uAmount.value = t;
    this.av.visible = this.sl.visible = through || this.cutAmount > 0;
  }
}

/** Replacements in a shader's source, each of which must be found (Three's chunks change between releases). */
function patch(source, replacements) {
  let out = source;
  for (const [from, to] of replacements) {
    if (!out.includes(from)) throw new Error(`The heart's shader expects ${from}, which this Three.js does not have.`);
    out = out.replace(from, to);
  }
  return out;
}

/** A small sign that faces the viewer, for a heart shown beside another. */
function makeLabel(THREE, text) {
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const texture = pictureTexture(THREE, canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
  sprite.scale.set(0.16, 0.032, 1);
  sprite.renderOrder = 3;
  sprite.userData.write = (words) => {
    if (sprite.userData.text === words) return;
    sprite.userData.text = words;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = '600 108px system-ui, -apple-system, "Segoe UI", sans-serif';
    const width = Math.min(canvas.width - 16, ctx.measureText(words).width + 128);
    ctx.fillStyle = 'rgba(19, 12, 34, 0.78)';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect((canvas.width - width) / 2, 28, width, 200, 100);
    else ctx.rect((canvas.width - width) / 2, 28, width, 200);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(words, canvas.width / 2, 132, canvas.width - 144);
    repainted(texture, canvas);
  };
  sprite.userData.write(text);
  return sprite;
}

/** How long one beat takes in slow motion, in seconds. */
export const SLOW_BEAT = 4;

/**
 * What the page places: the heart for the story, a healthy heart beside it
 * when asked to compare, their light, and the shadow they throw on the
 * table. `root` is what to hold in place; its origin is the stands' foot
 * (or, without the stands, where the heart rests on the rod).
 */
export class HeartDisplay {
  constructor(THREE, kit) {
    this.THREE = THREE;
    this.kit = kit;
    this.root = new THREE.Group();
    this.story = new Heart(THREE, kit, { label: 'Never smoked' });
    this.healthy = new Heart(THREE, kit, { label: 'Never smoked', clean: true });
    this.healthy.group.visible = false;
    this.story.label.visible = false;
    this.root.add(this.story.group, this.healthy.group);

    // Its own light, as the lungs have it: a warm key light from above and
    // in front that throws a shadow on the table, a cooler one from behind
    // that draws the outline, and light from all round.
    this.root.add(new THREE.HemisphereLight(0xffffff, 0x9a7468, 0.6));
    this.light = new THREE.DirectionalLight(0xfff3e8, 1.7);
    this.light.position.set(0.25, 0.9, 0.55);
    this.light.castShadow = true;
    this.light.shadow.mapSize.set(1024, 1024);
    this.light.shadow.bias = -0.0005;
    this.light.shadow.normalBias = 0.01;
    this.rim = new THREE.DirectionalLight(0xe6ecff, 1.1);
    this.rim.position.set(-0.5, 0.55, -0.75);
    this.root.add(this.light, this.light.target, this.rim, this.rim.target);
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.2, 0.8).rotateX(-Math.PI / 2),
      new THREE.ShadowMaterial({ opacity: 0.28 }),
    );
    this.shadow.position.y = 0.001;
    this.shadow.receiveShadow = true;
    this.root.add(this.shadow);
    this.comparing = false;
    this.detail = 'full';
    this.slow = false;
    this.sound = null;
    this.setStand(true);
  }

  /**
   * How much is drawn: 'full', or 'lite' for a slow phone (less detail in
   * the tissue, no shadow cast by the light). Nothing moves or changes size.
   */
  setDetail(detail) {
    this.detail = detail === 'lite' ? 'lite' : 'full';
    const lite = this.detail === 'lite';
    this.story.setLite(lite);
    this.healthy.setLite(lite);
    this.showShadow();
  }

  setState(state) {
    this.state = state;
    this.story.setState(state);
    this.story.setLabel(stageWords(state).short);
    if (this.sound) this.sound.setState(state);
  }

  /** 'outside', 'through' (see-through) or 'cut' (cut open), for both hearts. */
  setView(view) {
    this.story.setView(view);
    this.healthy.setView(view);
  }

  setStand(on) {
    this.onStand = on;
    this.story.setStand(on);
    this.healthy.setStand(on);
    this.showShadow();
  }

  /**
   * The shadow drawn or not. The light goes on counting as one that casts:
   * without that, every material here would be compiled again.
   */
  showShadow() {
    const drawn = this.detail === 'full';
    this.shadow.visible = this.onStand && drawn;
    this.light.shadow.autoUpdate = drawn;
    this.story.foot.receiveShadow = this.healthy.foot.receiveShadow = drawn;
  }

  /**
   * The other ways the hearts may come to be drawn, for `makeReady`: see-through,
   * and with less detail, as a slow phone has them from a few seconds on.
   */
  ways() {
    const hearts = [this.story, this.healthy];
    const through = () => {
      const were = hearts.map((heart) => heart.seeThrough);
      const see = (amounts) => hearts.forEach((heart, i) => {
        heart.seeThrough = amounts[i];
        heart.drawSeeThrough();
      });
      see([1, 1]);
      return () => see(were);
    };
    const lighter = () => {
      const was = this.detail;
      this.setDetail('lite');
      return () => this.setDetail(was);
    };
    const both = () => {
      const [fuller, solid] = [lighter(), through()];
      return () => {
        solid();
        fuller();
      };
    };
    return this.detail === 'lite' ? [through] : [through, lighter, both];
  }

  /** One beat over `SLOW_BEAT` seconds, or at the hearts' own rates. */
  setSlow(on) {
    this.slow = on;
  }

  /** The heart sounds (a `HeartSound`), following the story's heart, or null. */
  setSound(sound) {
    if (this.sound && this.sound !== sound) this.sound.rest();
    this.sound = sound;
    if (sound && this.state) sound.setState(this.state);
  }

  /**
   * A healthy heart to the left of the story's, each with its label: the
   * story's heart moves aside and the healthy one grows up beside it.
   */
  setCompare(on) {
    if (on === this.comparing) return;
    this.comparing = on;
    this.healthy.group.visible = on;
    this.story.label.visible = on;
    this.healthy.group.position.x = -SIDE_BY_SIDE / 2;
    if (on) {
      this.healthy.cutAmount = this.story.cutAmount;
      this.healthy.phase = this.story.phase;
      this.healthy.reveal();
    }
  }

  /** The heart (or hearts) grow up from the stand, from now on. */
  reveal() {
    this.story.group.position.x = this.comparing ? SIDE_BY_SIDE / 2 : 0;
    this.story.reveal();
    if (this.comparing) this.healthy.reveal();
  }

  /** A frame: `delta` seconds since the last, drawn at `time` (`performance.now()`'s clock). */
  update(delta, time) {
    const x = this.story.group.position;
    const wanted = this.comparing ? SIDE_BY_SIDE / 2 : 0;
    x.x += (wanted - x.x) * Math.min(1, delta * 7);
    if (Math.abs(wanted - x.x) < 0.0005) x.x = wanted;
    const period = (heart) => (this.slow ? SLOW_BEAT : 60 / heart.rate);
    this.story.update(delta, period(this.story));
    // The sounds are played on the audio thread, by a clock of its own: it
    // is told where the beat drawn is.
    if (this.sound) this.sound.follow(this.story.phase, period(this.story), time);
    if (this.comparing) this.healthy.update(delta, period(this.healthy));
    else {
      this.healthy.cutAmount = this.story.cutAmount;
      this.healthy.phase = this.story.phase;
    }
    // The shadow's reach, and the relief drawn on the tissue, follow the
    // size the model is drawn at.
    const scale = this.root.getWorldScale(new this.THREE.Vector3()).x;
    this.story.storyUniforms.uModelScale.value = scale;
    this.healthy.storyUniforms.uModelScale.value = scale;
    const camera = this.light.shadow.camera;
    const reach = 0.4 * scale;
    if (camera.right !== reach) {
      camera.left = -reach;
      camera.right = reach;
      camera.top = reach;
      camera.bottom = -reach;
      camera.near = 0.01 * scale;
      camera.far = 3 * scale;
      camera.updateProjectionMatrix();
    }
  }
}

/** The module that plays the heart sounds, on the browser's audio thread. */
const SOUND_MODULE = './quar-heart-sound.js?v=d5c6b86f28';
/** About how long after a frame is drawn it is seen: one frame at 60 a second (ms). */
const SEEN_AFTER = 16;
/** How often the audio thread is told where the beat is, at most (ms), unless the beat's length changes. */
const TELL_EVERY = 50;

/**
 * On Safari: how the page's sound goes with the phone's other sounds.
 * 'playback' is a video's way (heard with the phone on silent), 'auto' the
 * browser's own choice.
 */
function setAudioSession(type) {
  try {
    if (globalThis.navigator && navigator.audioSession) navigator.audioSession.type = type;
  } catch {
    // Not settable in this browser.
  }
}

/**
 * The heart sounds: the first ("lub") as the valves between the atria and
 * the ventricles shut, the second ("dub") as those out of the ventricles
 * shut, and, in a heart attack, the fourth, low and soft, just before the
 * first. Each is made once and played at every beat on the browser's audio
 * thread (`quar-heart-sound.js`, an AudioWorklet), by a clock of its own
 * that follows the beat drawn (`follow`): nothing the page does can hold
 * them up. Off until asked for; the browser lets a page make sound only
 * from a tap, so `start` must be called from one.
 */
export class HeartSound {
  constructor() {
    this.context = null;
    this.node = null;
    this.on = false;
    /** 'off', 'starting', 'on', 'unavailable' (this browser cannot play them on its audio thread) or 'failed'. */
    this.status = 'off';
    /** Called when `status` changes. */
    this.onStatus = null;
    /** The sounds played lately, as the audio thread tells of them: `{ sound, at, beat, error }`, `at` in the audio's time. */
    this.heard = [];
    /** Where in a beat each sound comes, and how loud each is (0 to 1). */
    this.phases = SOUNDS;
    this.loud = { first: 1, second: 1, fourth: 0 };
    /** The module's address, version tag and all. */
    this.module = new URL(SOUND_MODULE, import.meta.url).href;
    this.told = -Infinity;
    this.toldPeriod = 0;
  }

  /** Whether this browser can play the sounds on its audio thread. */
  static get possible() {
    return typeof AudioContext === 'function' && typeof AudioWorkletNode === 'function' && 'audioWorklet' in AudioContext.prototype;
  }

  setStatus(status) {
    if (status === this.status) return;
    this.status = status;
    if (this.onStatus) this.onStatus(status);
  }

  /** Begin (from a tap). False where this browser cannot play them. */
  start() {
    if (this.status === 'failed') return false;
    if (!HeartSound.possible) {
      this.setStatus('unavailable');
      return false;
    }
    // The person asked for the sound: on an iPhone, played as a video's is.
    setAudioSession('playback');
    if (!this.context) {
      this.context = new AudioContext();
      // Nothing to hear while the page is hidden.
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) this.context.suspend().catch(() => {});
        else if (this.on) this.context.resume().catch(() => {});
      });
    }
    this.context.resume().catch(() => {});
    this.on = true;
    clearTimeout(this.quieting);
    if (this.node) this.setStatus('on');
    else this.load();
    return true;
  }

  async load() {
    if (this.loading) return;
    this.loading = true;
    this.setStatus('starting');
    try {
      await this.context.audioWorklet.addModule(this.module);
      this.node = new AudioWorkletNode(this.context, 'quar-heart-sound', {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        processorOptions: { sounds: this.phases, voices: this.loud },
      });
      this.node.port.onmessage = (event) => this.hear(event.data);
      this.node.connect(this.context.destination);
      this.setStatus(this.on ? 'on' : 'off');
    } catch (error) {
      console.error('The heart sounds could not be started', error);
      this.on = false;
      this.setStatus('failed');
    }
  }

  /** Stop: faded out on the audio thread, then the audio let go. */
  stop() {
    this.on = false;
    this.rest();
    if (this.status === 'on' || this.status === 'starting') this.setStatus('off');
    if (!this.context) return;
    setAudioSession('auto');
    clearTimeout(this.quieting);
    this.quieting = setTimeout(() => {
      if (!this.on && this.context.state === 'running') this.context.suspend().catch(() => {});
    }, 150);
  }

  /** The heart is not shown: faded out until it is followed again. */
  rest() {
    if (this.node) this.node.port.postMessage({ type: 'rest' });
  }

  /**
   * The beat drawn: at `phase` (0 to 1) of a beat `period` seconds long, in
   * the frame of time `time` (`performance.now()`'s clock, as the frame
   * loop gives it; now if not given). Called with every frame drawn; the
   * audio thread is told a few times a second, and at once when the beat's
   * length changes.
   */
  follow(phase, period, time) {
    if (!this.on || !this.node || this.context.state !== 'running') return;
    const now = performance.now();
    if (now - this.told < TELL_EVERY && Math.abs(period - this.toldPeriod) < 0.01 * period) return;
    this.told = now;
    this.toldPeriod = period;
    // The frame's own time: the phase was worked out for it. The first frame
    // after the page was held up carries the time it was due, from before
    // the hold, and the phase goes with that time, not with now. Only a time
    // on another clock altogether is put aside.
    const frame = Number.isFinite(time) && Math.abs(now - time) < 60_000 ? time : now;
    this.node.port.postMessage({ type: 'beat', phase, period, at: this.heardAt(frame + SEEN_AFTER) });
  }

  /** The audio's time that is heard at `ms` (in `performance.now()`'s time). */
  heardAt(ms) {
    const c = this.context;
    if (typeof c.getOutputTimestamp === 'function') {
      const stamp = c.getOutputTimestamp();
      if (stamp.performanceTime > 0) return stamp.contextTime + (ms - stamp.performanceTime) / 1000;
    }
    return c.currentTime - (c.outputLatency || 0) - (c.baseLatency || 0) + (ms - performance.now()) / 1000;
  }

  /**
   * How loud each sound is at this point of the story. In a heart attack
   * the starved muscle squeezes weakly (a softer first sound) and is stiff
   * (the fourth sound), until the scar has formed; the scar does not
   * squeeze, and the first sound stays a little softer.
   */
  setState(state) {
    const attack = state.ischaemia * (1 - state.scar);
    const loud = { first: 1 - 0.3 * attack - 0.15 * state.scar, second: 1, fourth: 0.55 * attack };
    if (['first', 'second', 'fourth'].every((kind) => Math.abs(loud[kind] - this.loud[kind]) < 0.005)) return;
    this.loud = loud;
    if (this.node) this.node.port.postMessage({ type: 'voice', ...loud });
  }

  hear(data) {
    if (!data || data.type !== 'sound') return;
    this.heard.push(data);
    if (this.heard.length > 40) this.heard.shift();
  }
}
