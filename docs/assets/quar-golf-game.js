/**
 * Feltway, mini golf on your floor: the course and how a ball rolls on it. Nine
 * holes of the demo's own design, each laid on the floor and played in
 * turn, and the ball's rolling, bouncing and dropping worked out here; the
 * drawing is in `quar-golf.js`. No Three.js: Node runs a whole round.
 *
 * Sizes are metres at the course's real size, and a ball and cup are a
 * real golf ball's and cup's (42.7 mm, 108 mm). A hole's own axes: x to the
 * right as the person stands at the tee, y up, z towards them; the tee is
 * at the origin and the hole runs away from them, along -z. The felt is
 * 2 cm above the floor (`FELT`), on boards of the course's own; the rails
 * stand 4.5 cm above the felt (`RAIL_HEIGHT`).
 *
 * The ball is worked out in steps of 1/480 s: it rolls on the felt,
 * slowing at its own rate on each surface and pulled down every slope as a
 * rolling ball is (5/7 of gravity along it); it bounces off rails, blocks,
 * posts and the gates and the windmill's sails as they move; it drops off
 * an edge with no rail and lands; it goes round the loop if fast enough to
 * stay on it; it drops into the cup if it falls far enough while over it,
 * and lips out otherwise. Off the felt it rolls on the real floor, and off
 * the real walls and furniture the page hands over (`setSurroundings`),
 * and then it is a stroke and played again from where it was putted; so is
 * a ball in the stream.
 */

/** The ball's radius, metres. */
export const BALL = 0.02135;
/** The cup's radius. */
export const CUP = 0.054;
/** How deep the cup is drawn, below the felt. */
export const CUP_DEPTH = 0.1;
/** The felt's top, above the floor. */
export const FELT = 0.02;
/** How high the rails stand above the felt beside them. */
export const RAIL_HEIGHT = 0.045;
/** How thick they are. */
export const RAIL_WIDTH = 0.03;
/** The water's top in the stream, above the floor. */
export const WATER = 0.008;
/** The fastest a putt sends the ball, metres a second. */
export const MAX_PUTT = 2.7;
/** The softest. */
export const MIN_PUTT = 0.08;
/** After this many strokes the ball is picked up, and the hole scored as this (a course's usual rule). */
export const MOST_STROKES = 6;

const G = 9.81;
/** A rolling ball is pulled down a slope by 5/7 of gravity along it. */
const ROLL = (5 / 7) * G;
const STEP = 1 / 480;
/** A frame counted up to this much: the ball keeps real time down to four frames a second. */
const LONGEST_FRAME = 0.25;
/** How fast each surface slows a rolling ball, metres a second each second. */
export const SLOWING = { felt: 0.55, wood: 0.45, metal: 0.4, floor: 0.35 };
/** Slower than this, the ball comes to rest (where the slope cannot move it). */
const REST = 0.012;
/** A step up higher than this stops the ball like a wall. */
const STEP_UP = 0.006;
/** A ball whose support falls away by more than this leaves the felt and flies. */
const DROP_AWAY = 0.004;
/** Falling this far while over the cup, the ball is in. */
const DROP_HOLED = 0.9 * BALL;
/** How lively each thing is. */
const BOUNCE = { rail: 0.72, block: 0.6, post: 0.85, gate: 0.55, sail: 0.45, wall: 0.55, furniture: 0.5, base: 0.4 };
/** Below this speed into something, no knock is heard. */
const HEARD = 0.12;
/** Off the felt, the ball is played again after this long, or once it rests. */
const OFF_FOR = 7;
/** Seconds for the stream to take a ball, and for the cup. */
const SINK_S = 0.8;
const CUP_S = 0.5;
/** The hole is done this long after the ball drops. */
const DONE_AFTER = 1.1;

// ------------------------------------------------------------------ small helpers

/** A seeded random number generator (mulberry32). */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A rectangle from (x0, z0) to (x1, z1). */
export function rect(x0, z0, x1, z1) {
  return [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
}

export function insidePolygon(x, z, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const [xi, zi] = polygon[i];
    const [xj, zj] = polygon[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** The point of segment a-b nearest (x, z), and where along it (0 to 1). */
function nearestOn(ax, az, bx, bz, x, z) {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
  return { x: ax + dx * t, z: az + dz * t, t };
}

function edgesOf(polygon) {
  const edges = [];
  for (let i = 0; i < polygon.length; i += 1) edges.push([polygon[i], polygon[(i + 1) % polygon.length]]);
  return edges;
}

function centroid(polygon) {
  let x = 0;
  let z = 0;
  for (const [px, pz] of polygon) {
    x += px;
    z += pz;
  }
  return [x / polygon.length, z / polygon.length];
}

// ------------------------------------------------------------------ the holes

/**
 * The nine holes. Each is a list of pieces in its own axes, metres:
 * - `ground`: what the ball rolls on, each a polygon, at a height (`y`) or
 *   rising along a ramp (`ramp: { from, to, y0, y1 }`, the height going
 *   from y0 at `from` to y1 at `to`, level beyond either end), of `felt`,
 *   `wood` (the bridge) or `water` (the stream, which takes the ball).
 *   Later pieces lie over earlier ones (the bridge over the stream).
 * - `rails`: polylines the rails stand along, on the felt's edge, their
 *   wood on the side away from the felt (`out`: 'left' or 'right' of the
 *   way the line runs, seen from above).
 * - `blocks`: wooden blocks standing on the felt (polygons, `height`).
 * - `posts`: rubber posts (`at`, `radius`).
 * - `gates`: blocks sliding to and fro (`shape` about its middle, `at`,
 *   `along` the way it slides, `reach` either way, `period`, `phase`).
 * - `windmill`: a mill straddling the lane, its sails turning across the
 *   mouth of the tunnel through its base.
 * - `loop`: a loop of track the ball goes round if it is fast enough.
 * - `cup`, `tee`, and `route` (the way to play it, for the aim and tests).
 * - `outline`: the course's footprint on the floor.
 */
export const HOLES = [
  {
    id: 'first',
    name: 'First Putt',
    par: 2,
    tee: [0, 0],
    cup: [0, -1.38],
    route: [[0, 0], [0, -1.38]],
    ground: [{ polygon: rect(-0.23, 0.15, 0.23, -1.62), y: FELT, surface: 'felt' }],
    rails: [{ points: [[-0.23, 0.15], [0.23, 0.15], [0.23, -1.62], [-0.23, -1.62]], closed: true }],
    tip: 'A straight one to begin: as hard as it takes to reach the cup.',
  },
  {
    id: 'dogleg',
    name: 'The Dogleg',
    par: 2,
    tee: [0, 0],
    cup: [0.7, -1.03],
    route: [[0, 0], [0, -1.03], [0.7, -1.03]],
    ground: [{
      polygon: [[-0.23, 0.15], [0.23, 0.15], [0.23, -0.8], [0.95, -0.8], [0.95, -1.26], [-0.23, -1.26]],
      y: FELT,
      surface: 'felt',
    }],
    rails: [{ points: [[-0.23, 0.15], [0.23, 0.15], [0.23, -0.8], [0.95, -0.8], [0.95, -1.26], [-0.23, -1.26]], closed: true }],
    // A bank across the far corner, to play off.
    blocks: [{ polygon: [[-0.23, -1.26], [-0.02, -1.26], [-0.23, -1.05]], height: RAIL_HEIGHT, bounce: 0.78, kind: 'bank' }],
    tip: 'Play it off the bank in the far corner, or lay up at the turn.',
  },
  {
    id: 'ramp',
    name: 'Up the Ramp',
    par: 2,
    tee: [0, 0],
    cup: [0, -1.42],
    route: [[0, 0], [0, -1.42]],
    ground: [
      { polygon: rect(-0.23, 0.15, 0.23, -0.72), y: FELT, surface: 'felt' },
      { polygon: rect(-0.23, -0.72, 0.23, -1.12), ramp: { from: [0, -0.72], to: [0, -1.12], y0: FELT, y1: FELT + 0.07 }, surface: 'felt' },
      { polygon: rect(-0.23, -1.12, 0.23, -1.7), y: FELT + 0.07, surface: 'felt' },
    ],
    // No rail at the back of the top: too hard, and the ball goes over.
    rails: [
      { points: [[-0.23, -1.7], [-0.23, 0.15], [0.23, 0.15], [0.23, -1.7]], closed: false },
    ],
    tip: 'Hard enough to climb the ramp, soft enough to stay on top.',
  },
  {
    id: 'gates',
    name: 'The Gates',
    par: 2,
    tee: [0, 0],
    cup: [0, -1.45],
    route: [[0, 0], [-0.11, -0.79], [0, -1.45]],
    ground: [{ polygon: rect(-0.25, 0.15, 0.25, -1.72), y: FELT, surface: 'felt' }],
    rails: [{ points: [[-0.25, 0.15], [0.25, 0.15], [0.25, -1.72], [-0.25, -1.72]], closed: true }],
    // A wall across with two gaps, and a gate sliding between them.
    blocks: [
      { polygon: rect(-0.25, -0.76, -0.17, -0.82), height: 0.07, kind: 'wall' },
      { polygon: rect(-0.05, -0.76, 0.05, -0.82), height: 0.07, kind: 'wall' },
      { polygon: rect(0.17, -0.76, 0.25, -0.82), height: 0.07, kind: 'wall' },
    ],
    gates: [{ shape: rect(-0.065, 0.025, 0.065, -0.025), at: [0, -0.725], along: [1, 0], reach: 0.11, period: 3.2, phase: 0, height: 0.06 }],
    tip: 'Wait for a gap to open, then go.',
  },
  {
    id: 'stream',
    name: 'Over the Stream',
    par: 3,
    tee: [0, 0],
    cup: [-0.08, -1.62],
    route: [[0, 0], [0.085, -0.62], [0.085, -1.32], [-0.08, -1.62]],
    ground: [
      { polygon: rect(-0.25, 0.15, 0.25, -0.85), y: FELT, surface: 'felt' },
      { polygon: rect(-0.25, -0.85, 0.25, -1.13), y: WATER, surface: 'water' },
      { polygon: rect(-0.25, -1.13, 0.25, -1.88), y: FELT, surface: 'felt' },
      // The bridge: a little hump of planks, no rails.
      { polygon: rect(0.02, -0.83, 0.15, -0.91), ramp: { from: [0, -0.83], to: [0, -0.91], y0: FELT, y1: FELT + 0.014 }, surface: 'wood', bridge: true },
      { polygon: rect(0.02, -0.91, 0.15, -1.07), y: FELT + 0.014, surface: 'wood', bridge: true },
      { polygon: rect(0.02, -1.07, 0.15, -1.15), ramp: { from: [0, -1.07], to: [0, -1.15], y0: FELT + 0.014, y1: FELT }, surface: 'wood', bridge: true },
    ],
    rails: [{ points: [[-0.25, 0.15], [0.25, 0.15], [0.25, -1.88], [-0.25, -1.88]], closed: true }],
    tip: 'Cross on the bridge. Miss it, and the stream takes the ball.',
  },
  {
    id: 'bumpers',
    name: 'Bumpers',
    par: 2,
    tee: [0, 0],
    cup: [0, -1.48],
    route: [[0, 0], [-0.2, -0.62], [-0.2, -1.28], [0, -1.48]],
    ground: [{ polygon: rect(-0.3, 0.15, 0.3, -1.75), y: FELT, surface: 'felt' }],
    rails: [{ points: [[-0.3, 0.15], [0.3, 0.15], [0.3, -1.75], [-0.3, -1.75]], closed: true }],
    posts: [
      { at: [0, -0.72], radius: 0.026 },
      { at: [-0.12, -0.94], radius: 0.026 },
      { at: [0.12, -0.94], radius: 0.026 },
      { at: [0, -1.16], radius: 0.026 },
      { at: [-0.24, -1.12], radius: 0.022 },
      { at: [0.24, -1.12], radius: 0.022 },
    ],
    tip: 'Thread the posts, or bounce off them.',
  },
  {
    id: 'windmill',
    name: 'The Windmill',
    par: 3,
    tee: [0, 0],
    cup: [0, -1.75],
    route: [[0, 0], [0, -1.75]],
    ground: [{ polygon: rect(-0.25, 0.15, 0.25, -2.0), y: FELT, surface: 'felt' }],
    rails: [{ points: [[-0.25, 0.15], [0.25, 0.15], [0.25, -2.0], [-0.25, -2.0]], closed: true }],
    blocks: [
      { polygon: rect(-0.25, -0.95, -0.045, -1.25), height: 0.26, kind: 'mill' },
      { polygon: rect(0.045, -0.95, 0.25, -1.25), height: 0.26, kind: 'mill' },
    ],
    windmill: {
      at: [0, -0.95],
      sails: { plane: -0.928, hub: 0.2, from: 0.025, to: 0.19, width: 0.052, count: 4, speed: 1.1 },
      tunnel: 0.045,
      depth: 0.3,
    },
    tip: 'Time it so the sails let the ball through the door.',
  },
  {
    id: 'loop',
    name: 'The Loop',
    par: 3,
    tee: [0, 0],
    cup: [0.08, -1.8],
    route: [[0, 0], [0, -0.95], [0.08, -1.2], [0.08, -1.8]],
    ground: [{ polygon: rect(-0.25, 0.15, 0.25, -2.1), y: FELT, surface: 'felt' }],
    rails: [{ points: [[-0.25, 0.15], [0.25, 0.15], [0.25, -2.1], [-0.25, -2.1]], closed: true }],
    blocks: [
      // The funnel into the loop's mouth, and the walls of the way out of it
      // (the ball comes out 8 cm to the right of where it went in).
      { polygon: [[-0.25, -0.45], [-0.03, -0.75], [-0.03, -1.04], [0.055, -1.04], [0.055, -1.2], [-0.25, -1.2]], height: RAIL_HEIGHT, kind: 'funnel' },
      { polygon: [[0.25, -0.45], [0.25, -1.2], [0.11, -1.2], [0.11, -0.93], [0.03, -0.93], [0.03, -0.75]], height: RAIL_HEIGHT, kind: 'funnel' },
    ],
    loop: { at: [0, -0.95], along: [0, -1], radius: 0.08, shift: 0.08, half: 0.03 },
    tip: 'Firmly: too soft, and the ball rolls back out of the loop.',
  },
  {
    id: 'hilltop',
    name: 'The Hilltop',
    par: 3,
    tee: [0, 0],
    cup: [0.12, -2.02],
    route: [[0, 0], [0, -1.3], [0, -1.62], [0.12, -2.02]],
    ground: [
      { polygon: rect(-0.28, 0.15, 0.28, -0.8), y: FELT, surface: 'felt' },
      { polygon: rect(-0.28, -0.8, 0.28, -1.15), ramp: { from: [0, -0.8], to: [0, -1.15], y0: FELT, y1: FELT + 0.06 }, surface: 'felt' },
      { polygon: rect(-0.28, -1.15, 0.28, -2.28), y: FELT + 0.06, surface: 'felt' },
    ],
    rails: [{ points: [[-0.28, 0.15], [0.28, 0.15], [0.28, -2.28], [-0.28, -2.28]], closed: true }],
    blocks: [
      { polygon: rect(-0.28, -1.59, -0.07, -1.65), height: 0.07, kind: 'wall' },
      { polygon: rect(0.07, -1.59, 0.28, -1.65), height: 0.07, kind: 'wall' },
    ],
    posts: [
      { at: [-0.16, -1.36], radius: 0.026 },
      { at: [0.16, -1.36], radius: 0.026 },
    ],
    gates: [{ shape: rect(-0.06, 0.022, 0.06, -0.022), at: [0, -1.56], along: [1, 0], reach: 0.13, period: 2.6, phase: 0.3, height: 0.06 }],
    tip: 'Up the hill, past the gate, and down into the cup.',
  },
];

for (const [index, hole] of HOLES.entries()) {
  hole.index = index;
  hole.blocks ||= [];
  hole.posts ||= [];
  hole.gates ||= [];
  // The footprint on the floor: every piece of ground.
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (const piece of hole.ground) {
    for (const [x, z] of piece.polygon) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
  }
  const r = RAIL_WIDTH;
  hole.box = { x0: x0 - r, x1: x1 + r, z0: z0 - r, z1: z1 + r };
  hole.outline = hole.id === 'dogleg'
    ? [[-0.23 - r, 0.15 + r], [0.23 + r, 0.15 + r], [0.23 + r, -0.8 + r], [0.95 + r, -0.8 + r], [0.95 + r, -1.26 - r], [-0.23 - r, -1.26 - r]]
    : rect(x0 - r, z1 + r, x1 + r, z0 - r);
}

/** What stands on each hole stands on its ground: how high, worked out once for the rules and the drawing alike. */
for (const hole of HOLES) {
  for (const block of hole.blocks) {
    const [cx, cz] = centroid(block.polygon);
    block.base = groundAt(hole, cx, cz).y;
  }
  for (const post of hole.posts) post.base = groundAt(hole, post.at[0], post.at[1]).y;
  for (const gate of hole.gates) {
    gate.base = groundAt(hole, gate.at[0], gate.at[1]).y;
    gate.edges = edgesOf(gate.shape);
  }
}

export const PAR = HOLES.reduce((sum, hole) => sum + hole.par, 0);

// ------------------------------------------------------------------ the ground

function heightOf(piece, x, z) {
  if (!piece.ramp) return piece.y;
  const { from, to, y0, y1 } = piece.ramp;
  const dx = to[0] - from[0];
  const dz = to[1] - from[1];
  const t = Math.max(0, Math.min(1, ((x - from[0]) * dx + (z - from[1]) * dz) / (dx * dx + dz * dz)));
  return y0 + (y1 - y0) * t;
}

function slopeOf(piece, x, z) {
  if (!piece.ramp) return [0, 0];
  const { from, to, y0, y1 } = piece.ramp;
  const dx = to[0] - from[0];
  const dz = to[1] - from[1];
  const l2 = dx * dx + dz * dz;
  const t = ((x - from[0]) * dx + (z - from[1]) * dz) / l2;
  if (t <= 0 || t >= 1) return [0, 0];
  return [((y1 - y0) * dx) / l2, ((y1 - y0) * dz) / l2];
}

/** The ground a hole has at (x, z): the topmost piece there, or the real floor. */
export function groundAt(hole, x, z) {
  for (let i = hole.ground.length - 1; i >= 0; i -= 1) {
    const piece = hole.ground[i];
    if (insidePolygon(x, z, piece.polygon)) {
      return { y: heightOf(piece, x, z), slope: slopeOf(piece, x, z), surface: piece.surface, piece };
    }
  }
  return { y: 0, slope: [0, 0], surface: 'floor', piece: null };
}

/** The highest ground within `reach` of (x, z): what a rail there stands beside. */
function highestNear(hole, x, z, reach = 0.04) {
  let best = 0;
  for (const [dx, dz] of [[0, 0], [reach, 0], [-reach, 0], [0, reach], [0, -reach]]) {
    const ground = groundAt(hole, x + dx, z + dz);
    if (ground.surface !== 'floor') best = Math.max(best, ground.y);
  }
  return best || FELT;
}

// ------------------------------------------------------------------ what the ball meets

/**
 * Everything the ball can bounce off on a hole, built once: the rails cut
 * into short pieces (each with its top where it stands), the blocks' and
 * posts' sides, and the edges of the ground where it steps up.
 */
function buildColliders(hole) {
  const segments = [];
  const add = (a, b, top, bottom, bounce, what) => segments.push({ ax: a[0], az: a[1], bx: b[0], bz: b[1], top, bottom, bounce, what });
  for (const rail of hole.rails) {
    const points = rail.closed ? [...rail.points, rail.points[0]] : rail.points;
    for (let i = 0; i + 1 < points.length; i += 1) {
      const [a, b] = [points[i], points[i + 1]];
      const pieces = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.08));
      for (let k = 0; k < pieces; k += 1) {
        const p = [a[0] + ((b[0] - a[0]) * k) / pieces, a[1] + ((b[1] - a[1]) * k) / pieces];
        const q = [a[0] + ((b[0] - a[0]) * (k + 1)) / pieces, a[1] + ((b[1] - a[1]) * (k + 1)) / pieces];
        const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
        add(p, q, highestNear(hole, mid[0], mid[1]) + RAIL_HEIGHT, 0, BOUNCE.rail, 'rail');
      }
    }
  }
  for (const block of hole.blocks) {
    for (const [a, b] of edgesOf(block.polygon)) add(a, b, block.base + block.height, 0, block.bounce ?? BOUNCE.block, block.kind === 'mill' ? 'mill' : 'block');
  }
  // Where the ground steps up: a wall for a ball below it.
  const steps = [];
  for (const piece of hole.ground) {
    if (piece.surface === 'water') continue;
    for (const [a, b] of edgesOf(piece.polygon)) steps.push({ ax: a[0], az: a[1], bx: b[0], bz: b[1], piece });
  }
  return { segments, steps };
}

// ------------------------------------------------------------------ a hole played

/**
 * One hole, played: `putt(direction, strength)` from where the ball rests,
 * `step(dt)` to roll it on, `take()` for what happened, `state()` for where
 * everything is. The gates and the windmill's sails move whether or not
 * the ball does.
 */
export class Golf {
  constructor({ hole = 0 } = {}) {
    this.hole = HOLES[hole] ?? HOLES[0];
    this.colliders = buildColliders(this.hole);
    this.time = 0;
    this.events = [];
    this.strokes = 0;
    this.penalties = 0;
    this.walls = [];
    this.boxes = [];
    this.done = false;
    this.holed = false;
    this.score = null;
    this.since = 0;
    this.touched = [];
    this.placeBall(this.hole.tee[0], this.hole.tee[1]);
    this.from = [this.hole.tee[0], this.hole.tee[1]];
  }

  placeBall(x, z) {
    const ground = groundAt(this.hole, x, z);
    this.ball = {
      x, z, y: ground.y + BALL, vx: 0, vz: 0, vy: 0,
      mode: 'rest', overCup: false, drop: 0, fall: 0, off: false, loop: null, sink: null, surface: ground.surface,
    };
  }

  /**
   * The real walls and furniture about the course, in the hole's axes and
   * metres: walls as segments [ax, az, bx, bz] and furniture as boxes
   * { x, z, halfX, halfZ, angle } (turned by `angle` about up).
   */
  setSurroundings({ walls = [], boxes = [] } = {}) {
    this.walls = walls;
    this.boxes = boxes;
  }

  get resting() {
    return this.ball.mode === 'rest' && !this.done;
  }

  /** Putt from where the ball rests: `direction` [x, z] (any length), `strength` 0 to 1. */
  putt(direction, strength) {
    if (!this.resting) return false;
    const length = Math.hypot(direction[0], direction[1]);
    if (!(length > 0)) return false;
    const speed = MIN_PUTT + Math.max(0, Math.min(1, strength)) * (MAX_PUTT - MIN_PUTT);
    const b = this.ball;
    b.vx = (direction[0] / length) * speed;
    b.vz = (direction[1] / length) * speed;
    b.vy = 0;
    b.mode = 'rolling';
    b.off = false;
    this.strokes += 1;
    this.from = [b.x, b.z];
    this.touched = [];
    this.emit({ type: 'putt', strength, speed, strokes: this.strokes });
    return true;
  }

  /** Where the gate is now, and how fast it slides. */
  gateAt(gate, time = this.time) {
    const w = (Math.PI * 2) / gate.period;
    const s = Math.sin(w * time + gate.phase * Math.PI * 2);
    const c = Math.cos(w * time + gate.phase * Math.PI * 2);
    return {
      x: gate.at[0] + gate.along[0] * gate.reach * s,
      z: gate.at[1] + gate.along[1] * gate.reach * s,
      vx: gate.along[0] * gate.reach * w * c,
      vz: gate.along[1] * gate.reach * w * c,
    };
  }

  /** How far round the windmill's sails have turned (radians). */
  sailsAt(time = this.time) {
    const mill = this.hole.windmill;
    return mill ? mill.sails.speed * time : 0;
  }

  step(dt) {
    let left = Math.min(LONGEST_FRAME, Math.max(0, dt));
    while (left > 1e-9) {
      const h = Math.min(STEP, left);
      left -= h;
      this.time += h;
      this.advance(h);
    }
  }

  emit(event) {
    this.events.push({ ...event, at: this.time });
  }

  take() {
    const events = this.events;
    this.events = [];
    return events;
  }

  // ---------------------------------------------------------------- one step

  advance(h) {
    const b = this.ball;
    if (this.done) return;
    if (this.holed) {
      this.since += h;
      if (b.sink) this.sinkInCup(h);
      if (this.since >= DONE_AFTER) this.finish(this.strokes);
      return;
    }
    switch (b.mode) {
      case 'rest':
        // A gate or a sail can push a ball at rest.
        if (this.meet(h, true)) {
          b.mode = 'rolling';
        }
        return;
      case 'loop':
        this.roundTheLoop(h);
        return;
      case 'water':
        b.sink.t += h;
        b.y = WATER + BALL * (0.4 - b.sink.t);
        if (b.sink.t >= SINK_S) this.playAgain('water');
        return;
      default:
        break;
    }
    const before = { x: b.x, z: b.z };
    const ground = groundAt(this.hole, b.x, b.z);
    const support = ground.y;
    if (b.mode === 'rolling' && support < b.y - BALL - DROP_AWAY) {
      b.mode = 'air';
      b.vy = 0;
    }
    if (b.mode === 'air') {
      b.vy -= G * h;
      b.y += b.vy * h;
    } else {
      // Rolling: down any slope, slowed by the surface.
      const speed = Math.hypot(b.vx, b.vz);
      const pull = [-ROLL * ground.slope[0], -ROLL * ground.slope[1]];
      const slowing = SLOWING[ground.surface] ?? SLOWING.felt;
      if (speed < REST && Math.hypot(pull[0], pull[1]) <= slowing) {
        b.vx = 0;
        b.vz = 0;
        if (!b.overCup) {
          this.cameToRest(ground);
          return;
        }
      } else {
        b.vx += pull[0] * h;
        b.vz += pull[1] * h;
        const now = Math.hypot(b.vx, b.vz);
        if (now > 0) {
          const slower = Math.max(0, now - slowing * h) / now;
          b.vx *= slower;
          b.vz *= slower;
        }
      }
      if (!b.overCup) b.y = support + BALL;
    }
    b.x += b.vx * h;
    b.z += b.vz * h;

    if (this.intoTheLoop(before)) return;
    this.meet(h, false);
    if (this.overTheCup(h)) return;

    const under = groundAt(this.hole, b.x, b.z);
    b.surface = under.surface;
    if (b.mode === 'air') {
      if (b.y - BALL <= under.y) {
        b.y = under.y + BALL;
        if (this.landsInTheCup()) return;
        if (under.surface === 'water') {
          this.intoTheWater();
          return;
        }
        const down = -b.vy;
        if (down > 0.35) {
          b.vy = down * 0.25;
          this.emit({ type: 'drop', speed: down, surface: under.surface });
        } else {
          b.vy = 0;
          b.mode = 'rolling';
          if (down > 0.05) this.emit({ type: 'drop', speed: down, surface: under.surface });
        }
      }
    } else if (under.surface === 'water') {
      this.intoTheWater();
      return;
    }
    if (under.surface === 'floor' && b.mode === 'rolling' && !b.off) {
      b.off = true;
      b.offFor = 0;
      this.emit({ type: 'off' });
    }
    if (b.off) {
      b.offFor += h;
      const far = Math.hypot(b.x - this.hole.tee[0], b.z - this.hole.tee[1]) > 6;
      if (b.offFor > OFF_FOR || far) this.playAgain('off');
    }
  }

  cameToRest(ground) {
    const b = this.ball;
    b.mode = 'rest';
    b.vy = 0;
    if (b.off || ground.surface === 'floor') {
      this.playAgain('off');
      return;
    }
    this.emit({ type: 'rest', strokes: this.strokes });
    if (this.strokes >= MOST_STROKES) {
      this.emit({ type: 'pickedUp', strokes: MOST_STROKES });
      this.finish(MOST_STROKES);
    }
  }

  /** In the stream, or off the course: a stroke, and the ball back where it was putted from. */
  playAgain(why) {
    this.penalties += 1;
    this.strokes += 1;
    this.placeBall(this.from[0], this.from[1]);
    this.emit({ type: 'again', why, strokes: this.strokes });
    if (this.strokes >= MOST_STROKES) {
      this.emit({ type: 'pickedUp', strokes: MOST_STROKES });
      this.finish(MOST_STROKES);
    }
  }

  intoTheWater() {
    const b = this.ball;
    b.mode = 'water';
    b.vx = 0;
    b.vz = 0;
    b.vy = 0;
    b.sink = { t: 0 };
    this.emit({ type: 'splash' });
  }

  finish(score) {
    if (this.done) return;
    this.done = true;
    this.score = Math.min(MOST_STROKES, score);
    this.emit({ type: 'holeDone', score: this.score, par: this.hole.par, strokes: this.strokes });
  }

  // ---------------------------------------------------------------- the cup

  /**
   * Over the cup the ball has nothing under it and falls: if it falls far
   * enough before it is past, it is in; otherwise it catches the far lip,
   * is turned aside and slowed.
   */
  overTheCup(h) {
    const b = this.ball;
    const [cx, cz] = this.hole.cup;
    const d = Math.hypot(b.x - cx, b.z - cz);
    if (b.mode !== 'rolling') {
      b.overCup = false;
      return false;
    }
    if (d < CUP) {
      if (!b.overCup) {
        b.overCup = true;
        b.fall = 0;
        b.drop = 0;
      }
      b.fall += G * h;
      b.drop += b.fall * h;
      b.y = groundAt(this.hole, cx, cz).y + BALL - b.drop;
      if (b.drop >= DROP_HOLED) {
        this.inTheCup();
        return true;
      }
      return false;
    }
    if (b.overCup) {
      b.overCup = false;
      const share = Math.min(1, b.drop / DROP_HOLED);
      // Turned away from the cup's middle, by how far it had dropped.
      const speed = Math.hypot(b.vx, b.vz);
      if (speed > 0) {
        const side = Math.sign((b.x - cx) * b.vz - (b.z - cz) * b.vx) || 1;
        const turn = -side * 0.6 * share;
        const [c, s] = [Math.cos(turn), Math.sin(turn)];
        const vx = b.vx * c - b.vz * s;
        const vz = b.vx * s + b.vz * c;
        const slower = 1 - 0.35 * share;
        b.vx = vx * slower;
        b.vz = vz * slower;
      }
      b.y = groundAt(this.hole, b.x, b.z).y + BALL;
      b.drop = 0;
      b.fall = 0;
      if (share > 0.05) this.emit({ type: 'lip', speed });
    }
    return false;
  }

  inTheCup() {
    const b = this.ball;
    this.holed = true;
    this.since = 0;
    this.emit({ type: 'holed', strokes: this.strokes, speed: Math.hypot(b.vx, b.vz) });
    b.mode = 'cup';
    b.sink = { t: 0, from: [b.x, b.y, b.z] };
    b.overCup = false;
  }

  /** A ball coming down out of the air lands in the cup if its middle is well over it. */
  landsInTheCup() {
    const b = this.ball;
    const [cx, cz] = this.hole.cup;
    if (Math.hypot(b.x - cx, b.z - cz) > CUP - 0.3 * BALL || Math.hypot(b.vx, b.vz) > 1.2) return false;
    this.inTheCup();
    return true;
  }

  sinkInCup(h) {
    const b = this.ball;
    b.sink.t += h;
    const [cx, cz] = this.hole.cup;
    const base = groundAt(this.hole, cx, cz).y;
    const t = Math.min(1, b.sink.t / CUP_S);
    const ease = t * t * (3 - 2 * t);
    const [fx, fy, fz] = b.sink.from;
    b.x = fx + (cx - fx) * ease;
    b.z = fz + (cz - fz) * ease;
    b.y = fy + (base - CUP_DEPTH + BALL + 0.004 - fy) * Math.min(1, t * t * 1.2);
    b.vx = 0;
    b.vz = 0;
  }

  // ---------------------------------------------------------------- the loop

  loopAxes() {
    const loop = this.hole.loop;
    const [dx, dz] = loop.along;
    return { dx, dz, lx: -dz, lz: dx };
  }

  /** Into the loop: forward through its mouth, or backwards through where it comes out. */
  intoTheLoop(before) {
    const loop = this.hole.loop;
    const b = this.ball;
    if (!loop || b.mode !== 'rolling') return false;
    const { dx, dz, lx, lz } = this.loopAxes();
    const along = (x, z) => (x - loop.at[0]) * dx + (z - loop.at[1]) * dz;
    const across = (x, z) => (x - loop.at[0]) * lx + (z - loop.at[1]) * lz;
    const was = along(before.x, before.z);
    const now = along(b.x, b.z);
    const lateral = across(b.x, b.z);
    const forward = b.vx * dx + b.vz * dz;
    if (was < 0 && now >= 0 && forward > 0 && Math.abs(lateral) <= loop.half + 0.006) {
      b.loop = { phi: 0, v: forward };
      b.mode = 'loop';
      this.emit({ type: 'loopIn', speed: forward });
      this.placeOnLoop();
      return true;
    }
    if (was > 0 && now <= 0 && forward < 0 && Math.abs(lateral - loop.shift) <= loop.half + 0.006) {
      b.loop = { phi: Math.PI * 2, v: forward };
      b.mode = 'loop';
      this.emit({ type: 'loopIn', speed: -forward });
      this.placeOnLoop();
      return true;
    }
    return false;
  }

  roundTheLoop(h) {
    const loop = this.hole.loop;
    const b = this.ball;
    const state = b.loop;
    const sin = Math.sin(state.phi);
    const cos = Math.cos(state.phi);
    // Held on to the track only while fast enough over the top half; else it slides back.
    if (cos < 0 && state.v * state.v < -G * loop.radius * cos && !state.slipped) {
      state.slipped = true;
      state.v = -state.v * 0.5;
      this.emit({ type: 'loopSlip' });
    }
    state.v += (-ROLL * sin - Math.sign(state.v) * SLOWING.metal) * h;
    state.phi += (state.v / loop.radius) * h;
    if (state.phi >= Math.PI * 2) {
      this.outOfTheLoop(true, state.v);
      return;
    }
    if (state.phi <= 0) {
      this.outOfTheLoop(false, state.v);
      return;
    }
    if (Math.abs(state.v) < 0.02 && Math.abs(sin) < 0.05 && cos > 0) {
      // Rocked to a stop at the bottom: out at the mouth.
      this.outOfTheLoop(false, -0.05);
      return;
    }
    this.placeOnLoop();
  }

  placeOnLoop() {
    const loop = this.hole.loop;
    const b = this.ball;
    const { phi } = b.loop;
    const { dx, dz, lx, lz } = this.loopAxes();
    const along = loop.radius * Math.sin(phi);
    const across = loop.shift * Math.min(1, Math.max(0, phi / (Math.PI * 2)));
    b.x = loop.at[0] + dx * along + lx * across;
    b.z = loop.at[1] + dz * along + lz * across;
    b.y = groundAt(this.hole, loop.at[0], loop.at[1]).y + BALL + loop.radius * (1 - Math.cos(phi));
  }

  outOfTheLoop(through, v) {
    const loop = this.hole.loop;
    const b = this.ball;
    const { dx, dz, lx, lz } = this.loopAxes();
    const across = through ? loop.shift : 0;
    const along = through ? 0.002 : -0.002;
    b.x = loop.at[0] + dx * along + lx * across;
    b.z = loop.at[1] + dz * along + lz * across;
    b.y = groundAt(this.hole, b.x, b.z).y + BALL;
    b.vx = dx * v;
    b.vz = dz * v;
    b.mode = 'rolling';
    const made = through && !b.loop.slipped;
    b.loop = null;
    this.emit({ type: through ? 'loopDone' : 'loopBack', made });
  }

  // ---------------------------------------------------------------- bouncing

  /**
   * Everything the ball meets this step: rails, blocks, posts, the gates
   * and the sails as they move, steps up in the ground, real walls and
   * furniture. Returns whether anything moving pushed it.
   */
  meet(h, resting) {
    const b = this.ball;
    let pushed = false;
    const bottom = b.y - BALL;
    const top = b.y + BALL;
    if (!resting) {
      for (const s of this.colliders.segments) {
        if (bottom >= s.top - 0.002 || top <= s.bottom) continue;
        this.againstSegment(s.ax, s.az, s.bx, s.bz, 0, 0, s.bounce, s.what);
      }
      for (const post of this.hole.posts) {
        if (bottom >= post.base + 0.05) continue;
        const dx = b.x - post.at[0];
        const dz = b.z - post.at[1];
        const d = Math.hypot(dx, dz);
        const reach = BALL + post.radius;
        if (d < reach && d > 1e-9) this.resolve(dx / d, dz / d, reach - d, 0, 0, BOUNCE.post, 'post');
      }
      // A step up in the ground: a wall for a ball below it.
      const ground = groundAt(this.hole, b.x, b.z);
      for (const step of this.colliders.steps) {
        const near = nearestOn(step.ax, step.az, step.bx, step.bz, b.x, b.z);
        const d = Math.hypot(b.x - near.x, b.z - near.z);
        if (d >= BALL) continue;
        if (ground.piece === step.piece || insidePolygon(b.x, b.z, step.piece.polygon)) continue;
        const height = heightOf(step.piece, near.x, near.z);
        if (height <= bottom + STEP_UP) continue;
        // Only where the ground under the ball is lower than the step.
        if (ground.y + STEP_UP >= height) continue;
        if (d > 1e-9) this.resolve((b.x - near.x) / d, (b.z - near.z) / d, BALL - d, 0, 0, BOUNCE.base, 'base');
      }
      // Real walls and furniture.
      for (const [ax, az, bx, bz] of this.walls) this.againstSegment(ax, az, bx, bz, 0, 0, BOUNCE.wall, 'wall');
      for (const box of this.boxes) this.againstBox(box);
    }
    // The gates, sliding.
    for (const gate of this.hole.gates) {
      if (bottom >= gate.base + gate.height) continue;
      const at = this.gateAt(gate);
      for (const [a, c] of gate.edges) {
        if (this.againstSegment(a[0] + at.x, a[1] + at.z, c[0] + at.x, c[1] + at.z, at.vx, at.vz, BOUNCE.gate, 'gate')) pushed = true;
      }
    }
    // The windmill's sails, turning across the tunnel's mouth.
    const mill = this.hole.windmill;
    if (mill) {
      for (const sail of this.sailCrossings()) {
        if (this.againstSegment(sail.x0, mill.sails.plane, sail.x1, mill.sails.plane, sail.vx, 0, BOUNCE.sail, 'sail', 0.004)) pushed = true;
      }
    }
    return pushed && resting;
  }

  /**
   * Where each sail crosses the height of the ball's middle, in front of
   * the mill: a short piece across the lane, and how fast it sweeps.
   */
  sailCrossings(time = this.time, y = this.ball.y) {
    const mill = this.hole.windmill;
    const s = mill.sails;
    const base = groundAt(this.hole, mill.at[0], mill.at[1]).y;
    const hubY = base + s.hub;
    const level = y - hubY;
    const out = [];
    const turn = this.sailsAt(time);
    for (let k = 0; k < s.count; k += 1) {
      const angle = turn + (k * Math.PI * 2) / s.count;
      // Along the sail: (sin, -cos) from straight down; across it: (cos, sin).
      const along = [Math.sin(angle), -Math.cos(angle)];
      const across = [Math.cos(angle), Math.sin(angle)];
      const corners = [];
      for (const [r, u] of [[s.from, -s.width / 2], [s.to, -s.width / 2], [s.to, s.width / 2], [s.from, s.width / 2]]) {
        corners.push([along[0] * r + across[0] * u, along[1] * r + across[1] * u]);
      }
      const xs = [];
      for (let i = 0; i < 4; i += 1) {
        const [ax, ay] = corners[i];
        const [bx, by] = corners[(i + 1) % 4];
        if ((ay - level) * (by - level) <= 0 && ay !== by) xs.push(ax + ((level - ay) * (bx - ax)) / (by - ay));
      }
      if (xs.length < 2) continue;
      const x0 = mill.at[0] + Math.min(...xs);
      const x1 = mill.at[0] + Math.max(...xs);
      // A sail turning one way sweeps a point below the hub the other way: dx/dt = -w (y - hub).
      out.push({ x0, x1, vx: -s.speed * level, sail: k });
    }
    return out;
  }

  againstSegment(ax, az, bx, bz, vx, vz, bounce, what, thick = 0) {
    const b = this.ball;
    const near = nearestOn(ax, az, bx, bz, b.x, b.z);
    const dx = b.x - near.x;
    const dz = b.z - near.z;
    const d = Math.hypot(dx, dz);
    const reach = BALL + thick;
    if (d >= reach) return false;
    let nx;
    let nz;
    if (d > 1e-9) {
      nx = dx / d;
      nz = dz / d;
    } else {
      // On the line: out the way it moves from.
      nx = -(bz - az);
      nz = bx - ax;
      const l = Math.hypot(nx, nz) || 1;
      nx /= l;
      nz /= l;
      if (nx * (b.vx - vx) + nz * (b.vz - vz) > 0) {
        nx = -nx;
        nz = -nz;
      }
    }
    return this.resolve(nx, nz, reach - d, vx, vz, bounce, what);
  }

  againstBox(box) {
    const b = this.ball;
    const c = Math.cos(box.angle);
    const s = Math.sin(box.angle);
    const lx = (b.x - box.x) * c + (b.z - box.z) * s;
    const lz = -(b.x - box.x) * s + (b.z - box.z) * c;
    const nx = Math.max(-box.halfX, Math.min(box.halfX, lx));
    const nz = Math.max(-box.halfZ, Math.min(box.halfZ, lz));
    let dx = lx - nx;
    let dz = lz - nz;
    let d = Math.hypot(dx, dz);
    let depth = BALL - d;
    if (d < 1e-9) {
      // Inside it: out through the nearest side.
      const gaps = [box.halfX - Math.abs(lx), box.halfZ - Math.abs(lz)];
      if (gaps[0] < gaps[1]) {
        dx = Math.sign(lx) || 1;
        dz = 0;
        depth = BALL + gaps[0];
      } else {
        dx = 0;
        dz = Math.sign(lz) || 1;
        depth = BALL + gaps[1];
      }
      d = 1;
    }
    if (depth <= 0) return false;
    const ux = dx / d;
    const uz = dz / d;
    return this.resolve(ux * c - uz * s, ux * s + uz * c, depth, 0, 0, BOUNCE.furniture, 'furniture');
  }

  /** Pushed out along (nx, nz) by `depth`, and bounced off something moving at (vx, vz). */
  resolve(nx, nz, depth, vx, vz, bounce, what) {
    const b = this.ball;
    b.x += nx * depth;
    b.z += nz * depth;
    const rx = b.vx - vx;
    const rz = b.vz - vz;
    const into = rx * nx + rz * nz;
    if (into >= 0) return vx !== 0 || vz !== 0;
    const tx = rx - into * nx;
    const tz = rz - into * nz;
    b.vx = vx + tx * 0.96 - into * bounce * nx;
    b.vz = vz + tz * 0.96 - into * bounce * nz;
    if (-into > HEARD) {
      this.emit({ type: 'knock', what, speed: -into });
      if (!this.touched.includes(what)) this.touched.push(what);
    }
    return true;
  }

  // ---------------------------------------------------------------- what is seen

  /** Which way to aim by default: along the route, towards its next point past the ball. */
  aim() {
    const b = this.ball;
    const route = this.hole.route;
    // The route's point nearest ahead of the ball's progress along it.
    let best = route.length - 1;
    let bestD = Infinity;
    for (let i = 0; i + 1 < route.length; i += 1) {
      const near = nearestOn(route[i][0], route[i][1], route[i + 1][0], route[i + 1][1], b.x, b.z);
      const d = Math.hypot(near.x - b.x, near.z - b.z);
      if (d < bestD - 1e-6) {
        bestD = d;
        best = i + 1;
      }
    }
    let [tx, tz] = route[best];
    if (Math.hypot(tx - b.x, tz - b.z) < 0.05 && best + 1 < route.length) [tx, tz] = route[best + 1];
    const dx = tx - b.x;
    const dz = tz - b.z;
    const l = Math.hypot(dx, dz) || 1;
    return [dx / l, dz / l];
  }

  /**
   * How far the ball could roll along `direction` from where it rests before
   * it touches a rail, a block, a post, a step up, or a real wall or piece of
   * furniture: up to `length`. The aim's line stops there. (Gates and sails
   * move, and are left out.)
   */
  clearAlong(direction, length) {
    const b = this.ball;
    const [dx, dz] = direction;
    let clear = length;
    const bottom = b.y - BALL;
    const along = (ax, az, bx, bz, reach) => {
      // Where the ball's middle, moving along the line, first comes within `reach` of the segment.
      const steps = Math.ceil(length / 0.01);
      for (let i = 1; i <= steps; i += 1) {
        const t = (i / steps) * length;
        if (t >= clear) return;
        const x = b.x + dx * t;
        const z = b.z + dz * t;
        const near = nearestOn(ax, az, bx, bz, x, z);
        if (Math.hypot(x - near.x, z - near.z) < reach) {
          clear = Math.max(0, t - 0.01);
          return;
        }
      }
    };
    const box = [Math.min(b.x, b.x + dx * length) - 0.1, Math.max(b.x, b.x + dx * length) + 0.1, Math.min(b.z, b.z + dz * length) - 0.1, Math.max(b.z, b.z + dz * length) + 0.1];
    const nearby = (ax, az, bx, bz) => Math.max(ax, bx) >= box[0] && Math.min(ax, bx) <= box[1] && Math.max(az, bz) >= box[2] && Math.min(az, bz) <= box[3];
    for (const s of this.colliders.segments) {
      if (bottom >= s.top - 0.002 || !nearby(s.ax, s.az, s.bx, s.bz)) continue;
      along(s.ax, s.az, s.bx, s.bz, BALL);
    }
    for (const post of this.hole.posts) along(post.at[0], post.at[1], post.at[0], post.at[1], BALL + post.radius);
    for (const step of this.colliders.steps) {
      if (!nearby(step.ax, step.az, step.bx, step.bz)) continue;
      const mid = [(step.ax + step.bx) / 2, (step.az + step.bz) / 2];
      if (heightOf(step.piece, mid[0], mid[1]) > bottom + STEP_UP + 0.004) along(step.ax, step.az, step.bx, step.bz, BALL);
    }
    for (const [ax, az, bx, bz] of this.walls) along(ax, az, bx, bz, BALL);
    return clear;
  }

  /**
   * A strength to start the aim from: enough to roll on level felt to the
   * route's next point (the cup, once it is next), and a little past it.
   */
  suggestedStrength() {
    const b = this.ball;
    const route = this.hole.route;
    const [ax, az] = this.aim();
    let reach = Math.hypot(this.hole.cup[0] - b.x, this.hole.cup[1] - b.z);
    for (const [x, z] of route) {
      const along = (x - b.x) * ax + (z - b.z) * az;
      const across = Math.abs((x - b.x) * az - (z - b.z) * ax);
      if (along > 0.05 && across < 0.03) {
        reach = Math.min(reach, along);
        break;
      }
    }
    // Through the loop: fast enough at its mouth to go round it.
    const loop = this.hole.loop;
    if (loop) {
      const [lx, lz] = loop.at;
      const before = (b.x - lx) * loop.along[0] + (b.z - lz) * loop.along[1];
      const along = (lx - b.x) * ax + (lz - b.z) * az;
      const across = Math.abs((lx - b.x) * az - (lz - b.z) * ax);
      if (before < 0 && along > 0 && across < loop.half) {
        const round = Math.sqrt(5 * G * loop.radius) * 1.04;
        const speed = Math.sqrt(round * round + 2 * SLOWING.felt * along);
        return Math.max(0, Math.min(1, (speed - MIN_PUTT) / (MAX_PUTT - MIN_PUTT)));
      }
    }
    return strengthFor(reach * 1.1 + 0.05);
  }

  state() {
    const b = this.ball;
    const hole = this.hole;
    return {
      hole: hole.index,
      id: hole.id,
      name: hole.name,
      par: hole.par,
      strokes: this.strokes,
      penalties: this.penalties,
      done: this.done,
      holed: this.holed,
      score: this.score,
      resting: this.resting,
      time: this.time,
      ball: {
        x: b.x, y: b.y, z: b.z, mode: b.mode, speed: Math.hypot(b.vx, b.vz), surface: b.surface,
        off: b.off, loop: b.loop ? { phi: b.loop.phi, v: b.loop.v } : null,
        sinking: b.mode === 'water' ? b.sink.t / SINK_S : 0,
      },
      gates: hole.gates.map((gate) => this.gateAt(gate)),
      sails: this.sailsAt(),
      touched: this.touched.slice(),
    };
  }
}

/** The strength (0 to 1) that rolls a ball `distance` metres on level felt and no further. */
export function strengthFor(distance) {
  const speed = Math.sqrt(2 * SLOWING.felt * Math.max(0, distance));
  return Math.max(0, Math.min(1, (speed - MIN_PUTT) / (MAX_PUTT - MIN_PUTT)));
}

// ------------------------------------------------------------------ a round, and the scorecard

/** Words for a score against par. */
export function scoreWords(score, par) {
  if (score === 1) return 'A hole in one!';
  const off = score - par;
  return {
    '-3': 'An albatross!', '-2': 'An eagle!', '-1': 'A birdie!', 0: 'Par.', 1: 'A bogey.', 2: 'A double bogey.',
  }[off] ?? (off > 0 ? `${off} over par.` : `${-off} under par!`);
}

/** Over or under par, in a few characters: "E", "+2", "-1". */
export function toPar(strokes, par) {
  const off = strokes - par;
  return off === 0 ? 'E' : off > 0 ? `+${off}` : `${off}`;
}

export const CARD_KEY = 'quar-golf-card';

/**
 * The scorecard kept on the device: the best score on each hole, the best
 * round of nine, and how many rounds have been played.
 */
export class Scorecard {
  constructor(storage = null) {
    this.storage = storage;
    this.holes = HOLES.map(() => null);
    this.best = null;
    this.rounds = 0;
    this.load();
  }

  load() {
    if (!this.storage) return;
    try {
      const kept = JSON.parse(this.storage.getItem(CARD_KEY) || 'null');
      if (!kept || typeof kept !== 'object') return;
      if (Array.isArray(kept.holes)) {
        this.holes = HOLES.map((_, i) => (Number.isInteger(kept.holes[i]) && kept.holes[i] > 0 ? kept.holes[i] : null));
      }
      if (kept.best && Number.isInteger(kept.best.total) && Array.isArray(kept.best.strokes)) this.best = kept.best;
      if (Number.isInteger(kept.rounds)) this.rounds = kept.rounds;
    } catch {
      // Unreadable: begun afresh.
    }
  }

  save() {
    if (!this.storage) return;
    try {
      this.storage.setItem(CARD_KEY, JSON.stringify({ holes: this.holes, best: this.best, rounds: this.rounds }));
    } catch {
      // Not kept.
    }
  }

  /** A hole played: whether it is the best on that hole yet. */
  noteHole(index, score) {
    const previous = this.holes[index];
    const best = previous === null || score < previous;
    if (best) this.holes[index] = score;
    this.save();
    return { best, previous };
  }

  /** A round of nine played: whether it is the best yet. */
  noteRound(strokes) {
    const total = strokes.reduce((sum, s) => sum + s, 0);
    const previous = this.best ? this.best.total : null;
    const best = previous === null || total < previous;
    this.rounds += 1;
    if (best) this.best = { total, strokes: strokes.slice() };
    this.save();
    return { best, previous, total };
  }

  clear() {
    this.holes = HOLES.map(() => null);
    this.best = null;
    this.rounds = 0;
    this.save();
  }
}
