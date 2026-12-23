/**
 * The domino run's rules and how its dominoes fall, without Three.js (Node
 * runs a whole run): dominoes stood along lines drawn on the floor, a fork
 * into two, stairs up onto a box and down again, and three finales (a bell
 * rung, a ball sent rolling, a flag raised); tipped over, they fall one on
 * the next, worked out in steps of 1/240 s; and the same fall again, in
 * slow motion, to the last digit.
 *
 * Everything is in the run's own axes, in metres: y up, the floor at
 * y = 0, x and z along the floor. A domino stands on its base and falls
 * forward, the way it faces, turning about the front edge of its base: its
 * one way to move is how far it has turned (`turn`, 0 standing, about pi/2
 * lying on its face). Where it meets another, the two push each other at
 * that point, each about its own edge.
 */

/** A domino's size, in metres: a toppling domino a little larger than the usual 48 by 24 by 7.5 mm, to be seen on a floor. */
export const DOMINO = { height: 0.064, width: 0.032, thick: 0.01 };
/** From one domino's middle to the next's, along the run. */
export const SPACING = 0.04;
/** The most dominoes a run can have. */
export const MOST = 500;
/** A stroke that begins this near an open end of the run carries the run on from there. */
export const CONNECT = 0.08;
/** A domino is not stood nearer than this to another (but the one it follows). */
export const MIN_APART = 0.03;
/** Where a drawn line turns more sharply than this between two dominoes, it is eased: the run would break there. */
export const MAX_TURN = (28 * Math.PI) / 180;
/** The rules are worked out in steps of this many seconds. */
export const STEP_S = 1 / 240;
/** Stairs: steps up, each this much higher, one domino on each, a box on top with dominoes on it, and as many steps down. */
export const STAIRS = { steps: 4, rise: 0.015, landing: 4, width: 0.072, down: 0.054 };
/** A fork: two branches of this many dominoes, turning out to this angle each way. */
export const FORK = { length: 7, spread: (38 * Math.PI) / 180 };
/** The finales a run can end on. */
export const FINALES = ['bell', 'ball', 'flag'];
/** The ball sent rolling: its radius, the block it waits on, and the ramp down from it. */
export const BALL = { radius: 0.014, block: 0.034, top: 0.03, ramp: 0.13, least: 0.25, most: 0.8, slowing: 0.9, rolls: 0.5 };
/** The paddle that a bell's or a flag's last domino strikes. */
export const PADDLE = { width: 0.05, thick: 0.008, height: 0.08 };

const G = 9.81;
const { height: H, width: W, thick: T } = DOMINO;
/** Each domino turns about its edge as a slab: its moment there over its mass. */
const MOMENT = (H * H + T * T) / 3;
/** Contacts: how far apart two dominoes may be and still be met in this step, how far they may sink in, how hard they bounce. */
const SKIN = 0.0008;
const SPECULATE = 0.006;
const SLOP = 0.0003;
const PUSH_OUT = 0.25;
const BOUNCE = 0.08;
/** A domino on the floor (or a step) bounces this much. */
const FLOOR_BOUNCE = 0.12;
/** No domino turns faster than this (radians a second): one falling freely from standing reaches about 21 on its face. */
const MOST_SPIN = 40;
/** It slows by this share each second as it turns (the air, and its edge on the floor). */
const DRAG = 0.25;
/** The contacts are put right this many times a step. */
const ITERATIONS = 6;
/** A domino that moves less than this (radians) for this long is let rest. */
const STILL = 0.003;
const STILL_FOR_S = 0.3;
/** Landing faster than this (its top's speed, metres a second) it bounces; slower, it simply comes to rest. */
const LANDS_AT = 0.25;
/** Last step's push on a contact still there is given again at the start of this one, by this share. */
const WARM = 0.9;
/** A domino turned this far has fallen. */
const FALLEN = 0.9;
/** Nothing fallen for this long, whatever still stirs is let rest. */
const QUIET_S = 3;
/** The grid the dominoes are looked up in. */
const CELL = 0.09;

/** A seeded random number generator: the same seed gives the same numbers. */
export function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

const unit = (x, z) => {
  const l = Math.hypot(x, z) || 1;
  return [x / l, z / l];
};
const turned = ([x, z], a) => [x * Math.cos(a) - z * Math.sin(a), x * Math.sin(a) + z * Math.cos(a)];
const angleBetween = ([ax, az], [bx, bz]) => Math.atan2(ax * bz - az * bx, ax * bx + az * bz);

/**
 * A domino: where its base stands (`x`, `y`, `z`, its base's middle), the
 * way it faces and falls (`fx`, `fz`), how far it has turned and how fast.
 */
function makeDomino(x, y, z, fx, fz, action) {
  return { x, y, z, fx, fz, turn: 0, spin: 0, flat: Math.PI / 2, awake: false, still: 0, rest: 0, fell: false, action };
}

/** The pivot (the front edge's middle) and the axis it turns about. */
function frame(d) {
  return {
    px: d.x + (d.fx * T) / 2,
    py: d.y,
    pz: d.z + (d.fz * T) / 2,
    // The axis: up x forward, so that a positive turn tips the top forward.
    kx: d.fz,
    kz: -d.fx,
    c: Math.cos(d.turn),
    s: Math.sin(d.turn),
  };
}

/** A point given in a domino's own axes (`a` across, `b` forward, `c` up, from its pivot), in the run's. */
function toRun(d, f, a, b, c) {
  const along = b * f.c + c * f.s;
  const up = c * f.c - b * f.s;
  return [f.px + f.kx * a + d.fx * along, f.py + up, f.pz + f.kz * a + d.fz * along];
}

/** A point of the run's axes in a domino's own. */
function toDomino(d, f, x, y, z) {
  const rx = x - f.px;
  const ry = y - f.py;
  const rz = z - f.pz;
  const a = rx * f.kx + rz * f.kz;
  const F = rx * d.fx + rz * d.fz;
  return [a, F * f.c - ry * f.s, F * f.s + ry * f.c];
}

/** A direction given in a domino's own axes, in the run's. */
function directionToRun(d, f, a, b, c) {
  const along = b * f.c + c * f.s;
  return [f.kx * a + d.fx * along, c * f.c - b * f.s, f.kz * a + d.fz * along];
}

/** The lever a push at `p` along `n` has on a domino: how far it turns it, per push. */
function lever(d, f, p, n) {
  const rx = p[0] - f.px;
  const ry = p[1] - f.py;
  const rz = p[2] - f.pz;
  // k . (r x n), with k = (kx, 0, kz).
  return f.kx * (ry * n[2] - rz * n[1]) + f.kz * (rx * n[1] - ry * n[0]);
}

/**
 * Where a point of the run lies against one face of a domino's slab: its
 * back (`'back'`, met by the top front edge of the one behind) or its front
 * (`'front'`, met by the top back edge of the one ahead), or its top end,
 * whichever it has gone less far into. Null where it is not in or just
 * before that face. A depth under 0 is a gap: met early (`SPECULATE`), so
 * that an edge moving fast cannot pass through a domino in one step. Its
 * sides are never met: a domino slides past another's side.
 */
function intoSlab(d, f, p, face) {
  const [a, b, c] = toDomino(d, f, p[0], p[1], p[2]);
  if (Math.abs(a) > W / 2 + SKIN || c < -SKIN || c > H + SKIN) return null;
  const into = face === 'back' ? b + T : -b;
  if (into < -SPECULATE || into > T) return null;
  const top = H - c;
  if (into > 0 && top >= 0 && top < into) return { depth: top, normal: directionToRun(d, f, 0, 0, 1), face: 't' };
  return { depth: into, normal: directionToRun(d, f, 0, face === 'back' ? -1 : 1, 0), face: face === 'back' ? 'k' : 'n' };
}

/** The points of a domino's top front edge, in its own axes. */
const TOP_FRONT = [-W / 2, -W / 4, 0, W / 4, W / 2].map((a) => [a, 0, H]);
const TOP_BACK = [-W / 2, 0, W / 2].map((a) => [a, -T, H]);

/**
 * A run of dominoes on the floor: built by strokes drawn across the floor
 * and pieces added to its ends, tipped over, worked out step by step, and
 * played again in slow motion.
 *
 * Building: `beginStroke(x, z)`, `extendStroke(x, z)` (gives the dominoes
 * stood), `endStroke()`; `addFork()`, `addStairs()`, `addFinale(kind)` at
 * the end the run was last carried to (`current`); `undo()`, `clear()`.
 * Falling: `tip(index)`, `tipStarts()`, `step(dt)`, `take()` (what
 * happened: stood, tip, hit, land, fell, bell, ball, ballStop, flag,
 * settled), `standUp()`, `replay()`. `state()` says how it stands.
 */
export class Run {
  constructor() {
    this.dominoes = [];
    /** Ground that is not the floor: the stairs' blocks, each `{ x, z, fx, fz, along, across, top }`. */
    this.blocks = [];
    /** What a falling domino can strike that is not a domino: the finales, each `{ kind, x, z, fx, fz, ... }`. */
    this.finales = [];
    /** The open ends the run can be carried on from (indices of their last dominoes), and the one it was last carried to. */
    this.ends = [];
    this.current = null;
    /** The first domino of each line not drawn on from an end: what Tip it over pushes. */
    this.starts = [];
    this.actions = [];
    this.events = [];
    this.stroke = null;
    this.grid = new Map();
    this.pairs = new Set();
    this.warm = new Map();
    this.clock = 0;
    this.steps = 0;
    this.left = 0;
    this.tips = [];
    this.began = null;
    this.lastFall = null;
    this.replaying = false;
    this.schedule = [];
    this.moving = false;
    this.settled = null;
    this.ball = null;
  }

  // ---------------------------------------------------------------- building

  get count() {
    return this.dominoes.length;
  }

  /** Whether dominoes can be added: none has fallen or is falling. */
  get building() {
    return !this.moving && !this.dominoes.some((d) => d.turn > 1e-6) && !this.finales.some((f) => f.struck);
  }

  /** The floor's height here: the stairs' blocks stand on it. */
  groundAt(x, z) {
    let top = 0;
    for (const block of this.blocks) {
      const dx = x - block.x;
      const dz = z - block.z;
      const along = dx * block.fx + dz * block.fz;
      const across = -dx * block.fz + dz * block.fx;
      if (Math.abs(along) <= block.along && Math.abs(across) <= block.across) top = Math.max(top, block.top);
    }
    return top;
  }

  /** Whether a finale stands here (with a margin). */
  finaleAt(x, z, margin = 0.02) {
    for (const finale of this.finales) {
      const dx = x - finale.x;
      const dz = z - finale.z;
      const along = dx * finale.fx + dz * finale.fz;
      const across = -dx * finale.fz + dz * finale.fx;
      if (along > finale.from - margin && along < finale.to + margin && Math.abs(across) < finale.across + margin) return true;
    }
    return false;
  }

  /** Whether a domino could stand here: not on the stairs or a finale, and not too near another (but `except`). */
  roomAt(x, z, except = new Set()) {
    if (this.groundAt(x, z) > 0 || this.finaleAt(x, z)) return false;
    return !this.near(x, z, MIN_APART, except);
  }

  near(x, z, reach, except = new Set()) {
    for (const [i, d] of this.dominoes.entries()) {
      if (except.has(i)) continue;
      if (Math.abs(d.x - x) < reach && Math.abs(d.z - z) < reach && Math.hypot(d.x - x, d.z - z) < reach) return true;
    }
    return false;
  }

  /** The open end nearest a point, within `CONNECT`, or null. */
  endNear(x, z) {
    let best = null;
    let nearest = CONNECT;
    for (const end of this.ends) {
      const d = this.dominoes[end];
      const apart = Math.hypot(d.x - x, d.z - z);
      if (apart < nearest) {
        nearest = apart;
        best = end;
      }
    }
    return best;
  }

  snapshot() {
    return { ends: this.ends.slice(), current: this.current, starts: this.starts.slice() };
  }

  /** A new domino stood (and told). */
  stand(x, y, z, fx, fz, action) {
    const d = makeDomino(x, y, z, fx, fz, action);
    this.dominoes.push(d);
    const index = this.dominoes.length - 1;
    this.events.push({ type: 'stood', index, of: this.dominoes.length });
    return index;
  }

  /** A line begun at a point of the floor: from an open end within reach, or a new line. */
  beginStroke(x, z) {
    if (!this.building || this.count >= MOST) return false;
    const end = this.endNear(x, z);
    const before = this.snapshot();
    const from = end === null ? null : this.dominoes[end];
    this.stroke = {
      before,
      end,
      first: this.count,
      // The line as drawn, and how far along it the last domino was stood.
      points: [from ? [from.x, from.z] : [x, z]],
      at: 0,
      last: from ? [from.x, from.z] : null,
      way: from ? [from.fx, from.fz] : null,
      placed: [],
      full: false,
    };
    if (from) this.stroke.points.push([x, z]);
    return true;
  }

  /**
   * The line drawn on to a point: dominoes stood along it, each a spacing
   * from the last, walking forward along the line as drawn (never back), a
   * turn sharper than `MAX_TURN` between two cut inside. Gives the indices
   * of the dominoes stood.
   */
  extendStroke(x, z) {
    const stroke = this.stroke;
    if (!stroke) return [];
    const points = stroke.points;
    const [px, pz] = points[points.length - 1];
    if (Math.hypot(x - px, z - pz) < 0.002) return [];
    points.push([x, z]);
    const stood = [];
    for (let guard = 0; guard < 400; guard += 1) {
      if (!stroke.last) {
        // A new line's first domino where it began, facing the way it goes once it has gone a little way.
        const ahead = this.pointAt(stroke, SPACING * 0.5);
        if (!ahead) break;
        const [sx, sz] = points[0];
        const way = unit(ahead[0] - sx, ahead[1] - sz);
        stroke.last = [sx, sz];
        stroke.way = way;
        if (this.roomAt(sx, sz)) {
          const index = this.stand(sx, 0, sz, way[0], way[1], this.actions.length);
          stroke.placed.push(index);
          stood.push(index);
        }
        continue;
      }
      // Where the last domino stands against the line (never back along it), and a spacing on from there.
      stroke.at = this.nearestAlong(stroke, stroke.last);
      const ahead = this.pointAt(stroke, stroke.at + SPACING);
      if (!ahead) break;
      const [lx, lz] = stroke.last;
      let way = unit(ahead[0] - lx, ahead[1] - lz);
      const turn = angleBetween(stroke.way, way);
      if (Math.abs(turn) > MAX_TURN) way = turned(stroke.way, Math.sign(turn) * MAX_TURN);
      const nx = lx + way[0] * SPACING;
      const nz = lz + way[1] * SPACING;
      if (this.count >= MOST) {
        stroke.full = true;
        break;
      }
      const previous = stroke.placed.length ? stroke.placed[stroke.placed.length - 1] : stroke.end;
      const except = new Set();
      if (previous !== null) except.add(previous);
      if (this.roomAt(nx, nz, except)) {
        const index = this.stand(nx, 0, nz, way[0], way[1], this.actions.length);
        // The one before faces between the way it came and the way the line goes on.
        if (previous !== null && stroke.placed.length) {
          const p = this.dominoes[previous];
          const between = unit(p.fx + way[0], p.fz + way[1]);
          p.fx = between[0];
          p.fz = between[1];
        }
        stroke.placed.push(index);
        stood.push(index);
      }
      stroke.last = [nx, nz];
      stroke.way = way;
    }
    return stood;
  }

  /** The point `at` along the line as drawn, or null if it does not reach so far yet. */
  pointAt(stroke, at) {
    const points = stroke.points;
    let walked = 0;
    for (let k = 1; k < points.length; k += 1) {
      const [ax, az] = points[k - 1];
      const [bx, bz] = points[k];
      const length = Math.hypot(bx - ax, bz - az);
      if (walked + length >= at && length > 1e-9) {
        const t = Math.max(0, at - walked) / length;
        return [ax + (bx - ax) * t, az + (bz - az) * t];
      }
      walked += length;
    }
    return null;
  }

  /** How far along the line its point nearest `from` lies, looking only ahead of `stroke.at`, and not far ahead. */
  nearestAlong(stroke, [fx, fz]) {
    const points = stroke.points;
    const from = stroke.at;
    const to = from + 2 * SPACING;
    let walked = 0;
    let best = from;
    let nearest = Infinity;
    for (let k = 1; k < points.length && walked <= to; k += 1) {
      const [ax, az] = points[k - 1];
      const [bx, bz] = points[k];
      const length = Math.hypot(bx - ax, bz - az);
      if (length > 1e-9 && walked + length >= from) {
        const dx = (bx - ax) / length;
        const dz = (bz - az) / length;
        const t0 = Math.max(0, from - walked);
        const t1 = Math.min(length, to - walked);
        const t = Math.max(t0, Math.min(t1, (fx - ax) * dx + (fz - az) * dz));
        const apart = Math.hypot(ax + dx * t - fx, az + dz * t - fz);
        if (apart < nearest) {
          nearest = apart;
          best = walked + t;
        }
      }
      walked += length;
    }
    return best;
  }

  /** The line done: an action that Undo takes back, if it stood any dominoes. Gives how many. */
  endStroke() {
    const stroke = this.stroke;
    this.stroke = null;
    if (!stroke || !stroke.placed.length) return 0;
    const first = stroke.placed[0];
    const last = stroke.placed[stroke.placed.length - 1];
    this.ends = this.ends.filter((end) => end !== stroke.end);
    if (stroke.end === null) this.starts.push(first);
    this.ends.push(last);
    this.current = last;
    this.actions.push({ type: 'stroke', from: stroke.first, before: stroke.before, blocks: 0, finales: 0 });
    this.reindex();
    this.findFlats();
    return stroke.placed.length;
  }

  /** The end pieces are added to, and its way. */
  endFor() {
    if (this.current === null || !this.ends.includes(this.current)) return null;
    const d = this.dominoes[this.current];
    return { index: this.current, x: d.x, z: d.z, way: [d.fx, d.fz] };
  }

  /** Dominoes for a piece, if there is room for them all; otherwise none, and the reason. */
  standAll(spots, action, end) {
    if (this.count + spots.length > MOST) return 'full';
    const except = new Set([end]);
    for (const [x, , z] of spots) {
      if (this.finaleAt(x, z) || this.near(x, z, MIN_APART, except)) return 'room';
    }
    return spots.map(([x, y, z, fx, fz]) => this.stand(x, y, z, fx, fz, action));
  }

  /**
   * A fork at the end: two branches turning out either way, the first
   * domino of each standing where the end's top edge strikes it. The run
   * is carried on from the left branch; draw on from either.
   */
  addFork() {
    const end = this.endFor();
    if (!end || !this.building) return 'end';
    const before = this.snapshot();
    const spots = [];
    const branches = [];
    for (const side of [1, -1]) {
      // Side +1 is to the left of the way the run goes (anticlockwise from above).
      const left = turned(end.way, (side * Math.PI) / 2);
      let way = turned(end.way, side * 0.26);
      let x = end.x + end.way[0] * SPACING * 0.92 + left[0] * W * 0.56;
      let z = end.z + end.way[1] * SPACING * 0.92 + left[1] * W * 0.56;
      const branch = [];
      for (let k = 0; k < FORK.length; k += 1) {
        branch.push(spots.length);
        spots.push([x, 0, z, way[0], way[1]]);
        const angle = Math.min(FORK.spread, 0.26 + 0.13 * (k + 1));
        way = turned(end.way, side * angle);
        x += way[0] * SPACING;
        z += way[1] * SPACING;
      }
      branches.push(branch);
    }
    const stood = this.standAll(spots, this.actions.length, end.index);
    if (typeof stood === 'string') return stood;
    // Each branch's dominoes face along it.
    for (const branch of branches) this.faceAlong(branch.map((k) => stood[k]), end.way);
    const [left, right] = branches.map((branch) => stood[branch[branch.length - 1]]);
    this.ends = this.ends.filter((e) => e !== end.index).concat([left, right]);
    this.current = left;
    this.actions.push({ type: 'fork', from: stood[0], before, blocks: 0, finales: 0 });
    this.reindex();
    this.findFlats();
    this.events.push({ type: 'built', what: 'fork' });
    return stood;
  }

  /** Dominoes in a row each faced between the way it came and the way the row goes on. */
  faceAlong(indices, from) {
    let came = from;
    for (let k = 0; k < indices.length; k += 1) {
      const d = this.dominoes[indices[k]];
      const next = this.dominoes[indices[k + 1]];
      const on = next ? unit(next.x - d.x, next.z - d.z) : came;
      const way = unit(came[0] + on[0], came[1] + on[1]);
      d.fx = way[0];
      d.fz = way[1];
      came = on;
    }
  }

  /**
   * Stairs at the end: steps up, a domino on each, a box on top with
   * dominoes along it, and steps down to the floor again. On the way down
   * they stand further apart (`STAIRS.down`): at the usual spacing the top
   * of one would pass over the next, standing a step lower.
   */
  addStairs() {
    const end = this.endFor();
    if (!end || !this.building) return 'end';
    const before = this.snapshot();
    const { steps, rise, landing, width, down } = STAIRS;
    const [fx, fz] = end.way;
    // How high each domino stands, and how far along from the end.
    const tops = [];
    const alongs = [];
    let along = 0;
    for (let n = 0; n < steps; n += 1) {
      along += SPACING;
      tops.push((n + 1) * rise);
      alongs.push(along);
    }
    for (let n = 1; n < landing; n += 1) {
      along += SPACING;
      tops.push(steps * rise);
      alongs.push(along);
    }
    for (let n = steps - 1; n >= 0; n -= 1) {
      along += down;
      tops.push(n * rise);
      alongs.push(along);
    }
    const spots = tops.map((top, k) => [end.x + fx * alongs[k], top, end.z + fz * alongs[k], fx, fz]);
    // Room on the floor for the whole flight, and for the domino after it.
    const reach = along + SPACING;
    for (let s = SPACING / 2; s <= reach; s += SPACING / 4) {
      const x = end.x + fx * s;
      const z = end.z + fz * s;
      for (const across of [-width / 2, 0, width / 2]) {
        const cx = x - fz * across;
        const cz = z + fx * across;
        if (this.finaleAt(cx, cz) || this.groundAt(cx, cz) > 0 || this.near(cx, cz, MIN_APART, new Set([end.index]))) return 'room';
      }
    }
    const stood = this.standAll(spots, this.actions.length, end.index);
    if (typeof stood === 'string') return stood;
    // The blocks: each step a block from the floor, from halfway to the domino before to halfway to the next.
    const blocks = [];
    tops.forEach((top, k) => {
      if (top <= 0) return;
      const from = (alongs[k] + (k ? alongs[k - 1] : 0)) / 2;
      const to = (alongs[k] + alongs[k + 1]) / 2;
      const middle = (from + to) / 2;
      blocks.push({ x: end.x + fx * middle, z: end.z + fz * middle, fx, fz, along: (to - from) / 2, across: width / 2, top });
    });
    this.blocks.push(...blocks);
    const last = stood[stood.length - 1];
    this.ends = this.ends.filter((e) => e !== end.index).concat([last]);
    this.current = last;
    this.actions.push({ type: 'stairs', from: stood[0], before, blocks: blocks.length, finales: 0 });
    this.reindex();
    this.findFlats();
    this.events.push({ type: 'built', what: 'stairs' });
    return stood;
  }

  /**
   * A finale at the end, which ends it: a bell (its striker's paddle where
   * the next domino would stand), a ball waiting on a block to be knocked
   * down its ramp, or a flag raised when its paddle is struck.
   */
  addFinale(kind) {
    const end = this.endFor();
    if (!end || !this.building || !FINALES.includes(kind)) return 'end';
    const before = this.snapshot();
    const [fx, fz] = end.way;
    const finale = { kind, fx, fz, struck: false, at: null, x: 0, z: 0, from: 0, to: 0, across: 0 };
    if (kind === 'ball') {
      // The block's near face a little nearer than the next domino would stand: the end's top edge meets the ball.
      const near = SPACING * 0.62;
      finale.x = end.x + fx * near;
      finale.z = end.z + fz * near;
      finale.from = 0;
      finale.to = BALL.block + BALL.ramp;
      finale.across = BALL.block / 2;
    } else {
      // The paddle where the next domino would stand.
      finale.x = end.x + fx * SPACING;
      finale.z = end.z + fz * SPACING;
      finale.from = -PADDLE.thick;
      finale.to = kind === 'bell' ? 0.095 : 0.06;
      finale.across = kind === 'bell' ? 0.045 : 0.04;
    }
    // Room for it: no domino in its way, and none on the floor where the ball would roll.
    const length = kind === 'ball' ? finale.to + BALL.rolls : finale.to;
    for (let s = finale.from; s <= length; s += 0.01) {
      for (const across of [-finale.across, 0, finale.across]) {
        const x = finale.x + fx * s - fz * across;
        const z = finale.z + fz * s + fx * across;
        if (this.near(x, z, MIN_APART, new Set([end.index])) || this.groundAt(x, z) > 0 || this.finaleAt(x, z, 0)) return 'room';
      }
    }
    this.finales.push(finale);
    this.ends = this.ends.filter((e) => e !== end.index);
    this.current = this.ends.length ? this.ends[this.ends.length - 1] : null;
    this.actions.push({ type: 'finale', from: this.count, before, blocks: 0, finales: 1, kind });
    this.reindex();
    this.findFlats();
    this.events.push({ type: 'built', what: kind });
    return [];
  }

  /** The last line or piece taken away. */
  undo() {
    if (!this.building || this.stroke) return false;
    const action = this.actions.pop();
    if (!action) return false;
    this.dominoes.length = action.from;
    this.blocks.length -= action.blocks;
    this.finales.length -= action.finales;
    this.ends = action.before.ends;
    this.current = action.before.current;
    this.starts = action.before.starts;
    this.reindex();
    this.findFlats();
    this.events.push({ type: 'undone', what: action.type });
    return true;
  }

  /** Everything taken away. */
  clear() {
    this.dominoes = [];
    this.blocks = [];
    this.finales = [];
    this.ends = [];
    this.current = null;
    this.starts = [];
    this.actions = [];
    this.stroke = null;
    this.tips = [];
    this.schedule = [];
    this.replaying = false;
    this.moving = false;
    this.settled = null;
    this.ball = null;
    this.began = null;
    this.lastFall = null;
    this.reindex();
  }

  /** The grid the dominoes are looked up in, made again. */
  reindex() {
    this.grid = new Map();
    for (const [i, d] of this.dominoes.entries()) {
      const key = `${Math.floor(d.x / CELL)},${Math.floor(d.z / CELL)}`;
      if (!this.grid.has(key)) this.grid.set(key, []);
      this.grid.get(key).push(i);
    }
  }

  /** The dominoes within a cell of a domino's own (and those about it). */
  around(d) {
    const cx = Math.floor(d.x / CELL);
    const cz = Math.floor(d.z / CELL);
    const found = [];
    for (let i = -1; i <= 1; i += 1) {
      for (let j = -1; j <= 1; j += 1) {
        const there = this.grid.get(`${cx + i},${cz + j}`);
        if (there) found.push(...there);
      }
    }
    return found;
  }

  /**
   * How far each domino can turn before its face or top meets the floor or
   * a step ahead: a quarter turn on the floor, less onto a step up, more
   * off the edge of a step down.
   */
  findFlats() {
    // With no step within its reach a domino falls as any does on the floor:
    // worked out once. (Each one worked out afresh took 30 ms for a run of
    // 500 at every line, piece and undo.)
    const reach = Math.hypot(H + T, W);
    for (const d of this.dominoes) {
      const clear = !d.y && !this.blocks.some((block) => Math.hypot(d.x - block.x, d.z - block.z) < reach + Math.hypot(block.along, block.across));
      if (clear) this.floorFlat ??= this.flatOf(d);
      d.flat = clear ? this.floorFlat : this.flatOf(d);
    }
  }

  flatOf(d) {
    const saved = d.turn;
    let flat = 2.3;
    const heights = [0.25, 0.5, 0.75, 1].map((share) => share * H);
    for (let turn = 0.02; turn <= 2.3; turn += 0.01) {
      d.turn = turn;
      const f = frame(d);
      let blocked = false;
      for (const a of [-W / 2, 0, W / 2]) {
        for (const c of heights) {
          const p = toRun(d, f, a, 0, c);
          if (p[1] < this.groundAt(p[0], p[2]) - 1e-4) blocked = true;
        }
        const back = toRun(d, f, a, -T, H);
        if (back[1] < this.groundAt(back[0], back[2]) - 1e-4) blocked = true;
      }
      if (blocked) {
        flat = turn - 0.01;
        break;
      }
    }
    d.turn = saved;
    return Math.min(flat, 2.3);
  }

  // ---------------------------------------------------------------- falling

  /** A push that tips a standing domino over. */
  tip(index, { told = true } = {}) {
    const d = this.dominoes[index];
    if (!d || d.turn > 0.01 || d.awake) return false;
    // A little more than it takes to bring its middle over its front edge.
    const over = Math.hypot(H / 2, T / 2) - H / 2;
    d.spin = 1.6 * Math.sqrt((2 * G * over) / MOMENT);
    d.awake = true;
    d.still = 0;
    d.rest = 0;
    if (this.began === null) {
      this.began = this.steps;
      // A fall of its own: the pushes of the one before are not part of it.
      if (!this.replaying) this.tips = [];
    }
    if (!this.replaying) this.tips.push({ at: this.steps - this.began, index });
    this.moving = true;
    this.settled = null;
    if (told) this.events.push({ type: 'tip', index });
    return true;
  }

  /** Every line's first domino tipped over. */
  tipStarts() {
    let tipped = 0;
    for (const start of this.starts) if (this.tip(start)) tipped += 1;
    return tipped;
  }

  /** Everything stood up again, as it was built. */
  standUp() {
    for (const d of this.dominoes) {
      Object.assign(d, { turn: 0, spin: 0, awake: false, still: 0, rest: 0, fell: false });
    }
    this.warm = new Map();
    for (const finale of this.finales) {
      finale.struck = false;
      finale.at = null;
    }
    this.ball = null;
    this.pairs = new Set();
    this.moving = false;
    this.settled = null;
    this.began = null;
    this.lastFall = null;
    this.schedule = [];
    this.replaying = false;
    this.events.push({ type: 'stoodUp' });
  }

  /**
   * The fall played again from the start: stood up, then tipped as it was,
   * at the same steps. Worked out the same way, it falls the same way to
   * the last digit; the page runs it at a quarter of the time.
   */
  replay() {
    const tips = this.tips.slice();
    if (!tips.length) return false;
    this.standUp();
    this.replaying = true;
    this.schedule = tips;
    this.began = this.steps;
    this.moving = true;
    this.events.push({ type: 'replay' });
    return true;
  }

  /** Time goes on: in steps of `STEP_S`, what was left over kept for the next. */
  step(dt) {
    this.left += Math.min(dt, 0.25);
    while (this.left >= STEP_S) {
      this.left -= STEP_S;
      this.once();
    }
  }

  /** One step. */
  once() {
    this.steps += 1;
    this.clock += STEP_S;
    if (!this.moving) return;
    // Tips played again as they were.
    if (this.replaying) {
      while (this.schedule.length && this.schedule[0].at <= this.steps - this.began) {
        const { index } = this.schedule.shift();
        this.tip(index, { told: true });
      }
    }
    const awake = [];
    for (const [i, d] of this.dominoes.entries()) if (d.awake) awake.push(i);
    // Gravity, about each one's front edge; then the floor and its base hold it.
    for (const i of awake) {
      const d = this.dominoes[i];
      const pull = (G / MOMENT) * ((H / 2) * Math.sin(d.turn) - (T / 2) * Math.cos(d.turn));
      d.spin += pull * STEP_S;
      d.spin *= 1 - DRAG * STEP_S;
      this.limit(i, d);
    }
    // Where they meet.
    const contacts = [];
    for (const i of awake) {
      const d = this.dominoes[i];
      const fd = frame(d);
      for (const j of this.around(d)) {
        if (j === i) continue;
        const e = this.dominoes[j];
        if (Math.abs(e.x - d.x) > H + 0.03 || Math.abs(e.z - d.z) > H + 0.03) continue;
        const fe = frame(e);
        // This one's top front edge into the other, and the other's top back edge into this one.
        this.meet(contacts, i, d, fd, j, e, fe, TOP_FRONT, 'back');
        if (!e.awake || j > i) this.meet(contacts, j, e, fe, i, d, fd, TOP_BACK, 'front');
      }
      for (const [k, finale] of this.finales.entries()) this.meetFinale(contacts, i, d, fd, k, finale);
    }
    // Pushes: last step's first, then put right a few times over.
    const warm = new Map();
    for (const contact of contacts) {
      const was = this.warm.get(contact.key);
      if (was && was.n[0] * contact.n[0] + was.n[1] * contact.n[1] + was.n[2] * contact.n[2] > 0.95) this.give(contact, was.total * WARM);
    }
    for (let round = 0; round < ITERATIONS; round += 1) {
      for (const contact of contacts) this.push(contact);
    }
    for (const contact of contacts) if (contact.total > 0) warm.set(contact.key, { total: contact.total, n: contact.n });
    this.warm = warm;
    // Then each turns as far as it now spins.
    for (const i of awake) {
      const d = this.dominoes[i];
      d.spin = Math.max(-MOST_SPIN, Math.min(MOST_SPIN, d.spin));
      d.turn += d.spin * STEP_S;
      if (d.turn < 0) {
        d.turn = 0;
        if (d.spin < 0) d.spin = 0;
      }
      if (d.turn > d.flat) {
        d.turn = d.flat;
        if (d.spin > 0) d.spin = 0;
      }
      if (!d.fell && d.turn > FALLEN) {
        d.fell = true;
        this.lastFall = this.steps;
        this.events.push({ type: 'fell', index: i });
      }
      if (Math.abs(d.turn - d.rest) < STILL) d.still += STEP_S;
      else {
        d.rest = d.turn;
        d.still = 0;
      }
    }
    // Let still ones rest, unless what they lean on still moves.
    const leaning = new Set();
    for (const contact of contacts) {
      if (contact.j === null) continue;
      if (this.dominoes[contact.j].still < STILL_FOR_S) leaning.add(contact.i);
      if (this.dominoes[contact.i].still < STILL_FOR_S) leaning.add(contact.j);
    }
    for (const i of awake) {
      const d = this.dominoes[i];
      if (d.still >= STILL_FOR_S && !leaning.has(i)) {
        d.awake = false;
        d.spin = 0;
      }
    }
    this.rollBall();
    // Nothing fallen for a while, and no ball rolling: whatever still stirs is let rest.
    const quiet = this.lastFall !== null && this.steps - this.lastFall > QUIET_S / STEP_S && !this.schedule.length;
    if (quiet && !(this.ball && this.ball.rolling)) {
      for (const d of this.dominoes) {
        d.awake = false;
        d.spin = 0;
      }
    }
    const still = !this.dominoes.some((d) => d.awake) && !(this.ball && this.ball.rolling) && !this.schedule.length;
    if (still) this.settle();
  }

  /**
   * A domino at the end of its turn: on its face on the floor (or a step),
   * it bounces if it lands fast and otherwise rests there; back on its
   * base, it stands.
   */
  limit(i, d) {
    if (d.turn >= d.flat - 1e-6 && d.spin > 0) {
      const speed = d.spin * H;
      if (speed > LANDS_AT) {
        this.events.push({ type: 'land', index: i, speed });
        d.spin = -FLOOR_BOUNCE * d.spin;
      } else d.spin = 0;
    } else if (d.turn <= 1e-6 && d.spin < 0) d.spin = 0;
  }

  /** Points of one domino (`points`, in its own axes) that are in or touching another: contacts. */
  meet(contacts, i, d, fd, j, e, fe, points, face) {
    for (const [n, [a, b, c]] of points.entries()) {
      const p = toRun(d, fd, a, b, c);
      const into = intoSlab(e, fe, p, face);
      if (!into) continue;
      contacts.push({
        i, j, p, n: into.normal, depth: into.depth,
        li: lever(d, fd, p, into.normal),
        lj: lever(e, fe, p, into.normal),
        total: 0,
        key: `${i}:${j}:${into.face}${n}`,
        pair: `${i}:${j}`,
      });
    }
  }

  /** A falling domino's top edge against a finale: a paddle stands fast; the ball is sent rolling. */
  meetFinale(contacts, i, d, fd, k, finale) {
    if (finale.kind === 'ball') {
      if (finale.struck) return;
      const bx = finale.x + finale.fx * BALL.radius * 1.05;
      const bz = finale.z + finale.fz * BALL.radius * 1.05;
      const by = BALL.top + BALL.radius;
      for (const [a, b, c] of TOP_FRONT) {
        const p = toRun(d, fd, a, b, c);
        if (Math.hypot(p[0] - bx, p[1] - by, p[2] - bz) > BALL.radius + 0.001) continue;
        // The edge's speed, along the run.
        const r = [p[0] - fd.px, p[1] - fd.py, p[2] - fd.pz];
        const vx = d.spin * (-fd.kz * r[1]);
        const vz = d.spin * (fd.kx * r[1]);
        const along = Math.max(0, vx * finale.fx + vz * finale.fz);
        finale.struck = true;
        finale.at = this.steps;
        this.ball = { finale: k, s: BALL.radius * 1.05, v: Math.max(BALL.least, Math.min(BALL.most, along * 0.6)), rolling: true, turned: 0 };
        this.events.push({ type: 'ball', speed: this.ball.v });
        return;
      }
      return;
    }
    // A paddle: a thin upright slab across the run, its near face at the finale's place.
    for (const [a, b, c] of TOP_FRONT) {
      const p = toRun(d, fd, a, b, c);
      const dx = p[0] - finale.x;
      const dz = p[2] - finale.z;
      const along = dx * finale.fx + dz * finale.fz;
      const across = -dx * finale.fz + dz * finale.fx;
      if (Math.abs(across) > PADDLE.width / 2 || p[1] > PADDLE.height || along > PADDLE.thick || along < -SKIN) continue;
      const n = [-finale.fx, 0, -finale.fz];
      contacts.push({ i, j: null, p, n, depth: along, li: lever(d, fd, p, n), lj: 0, total: 0, key: `${i}:f${k}:${a}`, pair: null });
      if (!finale.struck) {
        finale.struck = true;
        finale.at = this.steps;
        this.events.push({ type: finale.kind, speed: Math.abs(d.spin) * H });
      }
      // It has fallen, as far as it can: onto the finale.
      if (!d.fell) {
        d.fell = true;
        this.lastFall = this.steps;
        this.events.push({ type: 'fell', index: i });
      }
    }
  }

  /** A contact's levers on its two dominoes, with one held at the end of its turn taken as immovable that way. */
  levers(contact) {
    const d = this.dominoes[contact.i];
    const e = contact.j === null ? null : this.dominoes[contact.j];
    let li = contact.li;
    let lj = contact.lj;
    // One that lies on the floor, or stands on its base, cannot be pushed further that way.
    if (d.turn >= d.flat - 1e-5 && li > 0) li = 0;
    if (d.turn <= 1e-5 && li < 0) li = 0;
    if (e) {
      if (e.turn >= e.flat - 1e-5 && lj < 0) lj = 0;
      if (e.turn <= 1e-5 && lj > 0) lj = 0;
    }
    return [li, lj, d, e];
  }

  /** One contact's push: enough that the two stop closing on each other (and come apart if sunk in), never pulling. */
  push(contact) {
    const [li, lj, d, e] = this.levers(contact);
    const weight = li * li + lj * lj;
    if (weight < 1e-12) return;
    const closing = d.spin * li - (e ? e.spin * lj : 0);
    if (contact.first === undefined) contact.first = closing;
    let wanted;
    if (contact.depth < 0) wanted = contact.depth / STEP_S;
    else {
      wanted = (PUSH_OUT * Math.max(0, contact.depth - SLOP)) / STEP_S;
      if (contact.first < -0.05) wanted = Math.max(wanted, -BOUNCE * contact.first);
    }
    const need = ((wanted - closing) * MOMENT) / weight;
    const total = Math.max(0, contact.total + need);
    this.give(contact, total - contact.total);
  }

  /** A push given on a contact: each domino turned by its lever. */
  give(contact, given) {
    if (Math.abs(given) < 1e-12) return;
    const [li, lj, d, e] = this.levers(contact);
    contact.total += given;
    d.spin += (li * given) / MOMENT;
    if (!e) return;
    e.spin -= (lj * given) / MOMENT;
    if (!e.awake && given > 1e-7) {
      e.awake = true;
      e.still = 0;
      e.rest = e.turn;
    }
    if (given > 1e-6 && !this.pairs.has(contact.pair)) {
      this.pairs.add(contact.pair);
      this.events.push({ type: 'hit', index: contact.i, other: contact.j, speed: Math.abs(Math.min(0, contact.first ?? 0)) });
    }
  }

  /** The ball, along its block, down its ramp and over the floor, slowed as it rolls. */
  rollBall() {
    const ball = this.ball;
    if (!ball || !ball.rolling) return;
    const { slope } = this.ballGround(ball.s);
    // A rolling ball: five sevenths of gravity down the slope, and the floor's drag.
    const a = (5 / 7) * G * Math.sin(slope) - BALL.slowing * Math.sign(ball.v);
    ball.v += a * STEP_S;
    ball.s += ball.v * STEP_S;
    ball.turned += (ball.v * STEP_S) / BALL.radius;
    if (Math.abs(ball.v) < 0.015 && slope < 0.01) {
      ball.rolling = false;
      ball.v = 0;
      this.events.push({ type: 'ballStop', at: ball.s });
    }
  }

  /** Under the ball, `s` along from where it waited: its height and the slope down. */
  ballGround(s) {
    // Its middle over the block's top, then over the ramp down from its far edge.
    const flat = BALL.block;
    if (s <= flat) return { y: BALL.top, slope: 0 };
    const down = s - flat;
    if (down < BALL.ramp) {
      const slope = Math.atan2(BALL.top, BALL.ramp);
      return { y: BALL.top * (1 - down / BALL.ramp), slope };
    }
    return { y: 0, slope: 0 };
  }

  /** Where the ball is, in the run's axes, and how far it has turned. */
  ballPlace() {
    const finale = this.finales.find((f) => f.kind === 'ball');
    if (!finale) return null;
    const s = this.ball ? this.ball.s : BALL.radius * 1.05;
    const { y } = this.ballGround(s);
    return {
      x: finale.x + finale.fx * s,
      y: y + BALL.radius,
      z: finale.z + finale.fz * s,
      turned: this.ball ? this.ball.turned : 0,
      fx: finale.fx,
      fz: finale.fz,
      rolling: Boolean(this.ball && this.ball.rolling),
      speed: this.ball ? Math.abs(this.ball.v) : 0,
    };
  }

  settle() {
    if (!this.moving) return;
    this.moving = false;
    const fallen = this.dominoes.filter((d) => d.fell).length;
    const seconds = this.lastFall === null || this.began === null ? 0 : (this.lastFall - this.began) * STEP_S;
    this.settled = { fallen, of: this.count, seconds, finales: this.finales.filter((f) => f.struck).map((f) => f.kind), replayed: this.replaying };
    this.replaying = false;
    this.events.push({ type: 'settled', ...this.settled });
  }

  /** What has happened since it was last asked, told once. */
  take() {
    const events = this.events;
    this.events = [];
    return events;
  }

  /** Where a domino's corners are, in the run's axes (for the page to draw it). */
  pose(index) {
    const d = this.dominoes[index];
    const f = frame(d);
    return { pivot: [f.px, f.py, f.pz], axis: [f.kx, 0, f.kz], turn: d.turn, way: [d.fx, d.fz] };
  }

  /** A point of a domino in the run's axes: `a` across, `b` forward, `c` up, from its pivot. */
  pointOf(index, a, b, c) {
    const d = this.dominoes[index];
    return toRun(d, frame(d), a, b, c);
  }

  state() {
    const fallen = this.dominoes.filter((d) => d.fell).length;
    return {
      count: this.count,
      fallen,
      moving: this.moving,
      building: this.building,
      replaying: this.replaying,
      drawing: Boolean(this.stroke),
      ends: this.ends.slice(),
      current: this.current,
      starts: this.starts.slice(),
      actions: this.actions.map((action) => action.type),
      blocks: this.blocks.length,
      finales: this.finales.map((f) => ({ kind: f.kind, struck: f.struck })),
      settled: this.settled,
      seconds: this.began === null ? 0 : ((this.lastFall ?? this.steps) - this.began) * STEP_S,
      awake: this.dominoes.filter((d) => d.awake).length,
      ball: this.ballPlace(),
    };
  }
}
