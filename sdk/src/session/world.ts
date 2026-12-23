/**
 * The session's world, and the arithmetic that puts things into it.
 *
 * Both back ends describe one world: Y points up (against gravity), the
 * origin is where the phone was when the session started, and -Z is the way
 * it faced then, levelled. On the browser's own AR (WebXR) that is the
 * "local" reference space as the browser gives it. On the engine it has to
 * be made: the engine's world is the first camera frame in computer-vision
 * axes (X right, Y down, Z forward), aligned with the screen however the
 * phone was held, and the engine learns from the orientation sensor which
 * way is really up in it. `Levelling` turns the one into the other.
 *
 * Vectors are `[x, y, z]`, quaternions `[x, y, z, w]`, as the engine and
 * WebXR both hand them out. Nothing here needs Three.js.
 */

/** A point or a direction, `[x, y, z]`. */
export type Vec3 = [number, number, number];

/** A rotation, as a unit quaternion `[x, y, z, w]`. */
export type Quat = [number, number, number, number];

export const IDENTITY: Quat = [0, 0, 0, 1];

/** The rotation that turns by `b` first and then by `a`. */
export function multiply(a: ArrayLike<number>, b: ArrayLike<number>): Quat {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

/** The opposite turn. */
export function conjugate(q: ArrayLike<number>): Quat {
  return [-q[0], -q[1], -q[2], q[3]];
}

/** `v` turned by `q`. */
export function rotate(q: ArrayLike<number>, v: ArrayLike<number>): Vec3 {
  const x = q[0];
  const y = q[1];
  const z = q[2];
  const w = q[3];
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [
    v[0] + w * tx + (y * tz - z * ty),
    v[1] + w * ty + (z * tx - x * tz),
    v[2] + w * tz + (x * ty - y * tx),
  ];
}

/**
 * Light from all round, as nine spherical harmonics coefficients of RGB (27
 * numbers, in Three.js's order: the constant, then y, z, x, then xy, yz,
 * 3z²-1, xz, x²-y²), turned by `q`: light that came from a direction comes
 * from that direction turned. The first band is a vector, turned as one;
 * the second is a quadratic form d·Qd with Q symmetric and traceless, turned
 * as R Q Rᵀ.
 */
export function turnHarmonics(q: Quat, harmonics: ArrayLike<number>): number[] {
  const out = Array.from(harmonics);
  const r = (v: Vec3) => rotate(q, v);
  // Three.js's basis constants for the second band.
  const a = 1.092548;
  const b = 0.315392;
  const c = 0.546274;
  for (let channel = 0; channel < 3; channel += 1) {
    const at = (i: number) => harmonics[3 * i + channel];
    // The first band: the vector (x, y, z) is coefficients 3, 1, 2.
    const [x, y, z] = r([at(3), at(1), at(2)]);
    out[3 * 3 + channel] = x;
    out[3 * 1 + channel] = y;
    out[3 * 2 + channel] = z;
    // The second band as a matrix.
    const xy = (a * at(4)) / 2;
    const yz = (a * at(5)) / 2;
    const xz = (a * at(7)) / 2;
    const Q = [
      [-b * at(6) + c * at(8), xy, xz],
      [xy, -b * at(6) - c * at(8), yz],
      [xz, yz, 2 * b * at(6)],
    ];
    // R Q Rᵀ: the columns of R are the turned axes.
    const R = [r([1, 0, 0]), r([0, 1, 0]), r([0, 0, 1])];
    const turned = [0, 1, 2].map((i) =>
      [0, 1, 2].map((j) => {
        let sum = 0;
        for (let k = 0; k < 3; k += 1) for (let l = 0; l < 3; l += 1) sum += R[k][i] * Q[k][l] * R[l][j];
        return sum;
      }),
    );
    out[3 * 4 + channel] = (2 * turned[0][1]) / a;
    out[3 * 5 + channel] = (2 * turned[1][2]) / a;
    out[3 * 7 + channel] = (2 * turned[0][2]) / a;
    out[3 * 6 + channel] = turned[2][2] / (2 * b);
    out[3 * 8 + channel] = (turned[0][0] - turned[1][1]) / (2 * c);
  }
  return out;
}

export function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

export function length(v: Vec3): number {
  return Math.hypot(v[0], v[1], v[2]);
}

/** `v` made one long, or null if it is (nearly) nothing. */
export function unit(v: Vec3): Vec3 | null {
  const l = length(v);
  return l > 1e-9 ? [v[0] / l, v[1] / l, v[2] / l] : null;
}

/** The quaternion made one long; the identity if it is nothing. */
export function normalizeQuat(q: Quat): Quat {
  const l = Math.hypot(q[0], q[1], q[2], q[3]);
  return l > 1e-12 ? [q[0] / l, q[1] / l, q[2] / l, q[3] / l] : [0, 0, 0, 1];
}

/**
 * The rotation that takes the axes X, Y and Z to `x`, `y` and `z` (unit
 * vectors at right angles, `x` = `y` x `z`).
 */
export function fromBasis(x: Vec3, y: Vec3, z: Vec3): Quat {
  // The matrix with x, y, z as its columns, to a quaternion (Shepperd).
  const m00 = x[0], m01 = y[0], m02 = z[0];
  const m10 = x[1], m11 = y[1], m12 = z[1];
  const m20 = x[2], m21 = y[2], m22 = z[2];
  const trace = m00 + m11 + m22;
  let q: Quat;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1);
    q = [(m21 - m12) * s, (m02 - m20) * s, (m10 - m01) * s, 0.25 / s];
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s];
  } else {
    const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
    q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s];
  }
  return normalizeQuat(q);
}

/** The angle of a turn, in radians (0 to pi). */
export function angleOf(q: Quat): number {
  return 2 * Math.acos(Math.min(1, Math.abs(normalizeQuat(q)[3])));
}

/**
 * From the engine's axes (X right, Y down, Z forward) to a scene's (X
 * right, Y up, Z towards the viewer): Y and Z change sign. The same rule
 * takes a scene's axes back to the engine's.
 */
export function flipYZ(v: ArrayLike<number>): Vec3 {
  return [v[0], -v[1], -v[2]];
}

/** A turn in the engine's axes as the same turn in a scene's, and back. */
export function flipYZQuat(q: ArrayLike<number>): Quat {
  return [q[0], -q[1], -q[2], q[3]];
}

/**
 * How the engine's world is turned to make the session's.
 *
 * The engine's world, with Y and Z flipped (`flipYZ`), is a scene aligned
 * with the screen at the first frame. Turned by `turn`, it is levelled:
 * the engine's latest idea of up is +Y, and the way the camera faced at the
 * first frame, taken level, is -Z. Nothing is scaled and the origin stays
 * where the phone started.
 *
 * Up is the engine's to refine (it puts the orientation sensor's readings
 * of about ten seconds together), so the turn is worked out again whenever
 * up changes. Everything the session reports goes through the same turn in
 * the same frame, so what is held in place keeps its place against the
 * picture; only a thing left at fixed world coordinates turns about the
 * origin by the (small) change.
 */
export class Levelling {
  /** Scene axes to the session's world. */
  turn: Quat = [0, 0, 0, 1];
  /** The session's world to scene axes. */
  back: Quat = [0, 0, 0, 1];
  /** Up, in scene axes, that the turn was made for. */
  private up: Vec3 = [0, 1, 0];
  /**
   * The way taken as straight ahead at the start, in scene axes: where the
   * first frame's camera looked, or, if that was straight up or down, the
   * top of its picture. Chosen once, so that the heading cannot jump.
   */
  private ahead: Vec3 | null = null;

  /** Start again: a new tracker is a new world. */
  reset(): void {
    this.turn = [0, 0, 0, 1];
    this.back = [0, 0, 0, 1];
    this.up = [0, 1, 0];
    this.ahead = null;
  }

  /**
   * Level by `upScene` (up in scene axes, as `flipYZ(tracker.get_up())`
   * gives it). Returns whether the turn changed.
   */
  levelBy(upScene: ArrayLike<number>): boolean {
    const up = unit([upScene[0], upScene[1], upScene[2]]);
    if (!up) return false;
    if (this.ahead && dot(up, this.up) > Math.cos(1e-5)) return false;
    if (!this.ahead) {
      // Straight ahead is the camera's view at the start, unless that is
      // nearly along up; then it is the top of the first picture.
      const view: Vec3 = [0, 0, -1];
      const flat = length(subtractAlong(view, up));
      this.ahead = flat > 0.2 ? view : [0, 1, 0];
    }
    const ahead = unit(subtractAlong(this.ahead, up));
    if (!ahead) return false;
    const back: Vec3 = [-ahead[0], -ahead[1], -ahead[2]];
    const right = cross(up, back);
    // The rotation with right, up and back as its axes takes the session's
    // world to the scene; the levelling is the other way about.
    this.back = fromBasis(right, up, back);
    this.turn = conjugate(this.back);
    this.up = up;
    return true;
  }

  /** A point or direction of the engine's world, in the session's world. */
  fromEngine(v: ArrayLike<number>): Vec3 {
    return rotate(this.turn, flipYZ(v));
  }

  /** A turn of the engine's world (a pose's rotation), in the session's world. */
  fromEngineQuat(q: ArrayLike<number>): Quat {
    return normalizeQuat(multiply(this.turn, flipYZQuat(q)));
  }

  /** A point or direction of the session's world, in the engine's. */
  toEngine(v: Vec3): Vec3 {
    return flipYZ(rotate(this.back, v));
  }

  /** A turn in the session's world as the same turn in scene axes. */
  toScene(q: Quat): Quat {
    return normalizeQuat(multiply(this.back, q));
  }

  /** A turn in scene axes, in the session's world. */
  fromScene(q: Quat): Quat {
    return normalizeQuat(multiply(this.turn, q));
  }
}

/** `v` without its part along the unit vector `u`. */
function subtractAlong(v: Vec3, u: Vec3): Vec3 {
  const along = dot(v, u);
  return [v[0] - along * u[0], v[1] - along * u[1], v[2] - along * u[2]];
}

/**
 * How something hangs on a wall: `{ across, plumb, out }`, unit vectors at
 * right angles to one another. `out` is the way the wall faces (`normal`),
 * `plumb` is `up` taken along the wall, and `across` runs level along it, to
 * the right for someone facing the wall. They are the X, Y and Z of whatever
 * is hung. For a surface that faces straight up or down there is no "up"
 * along it; the far side of the scene stands in. Null for a normal that is
 * none.
 */
export function wallAxes(normal: ArrayLike<number>, up: ArrayLike<number>): { across: Vec3; plumb: Vec3; out: Vec3 } | null {
  const out = unit([normal[0], normal[1], normal[2]]);
  if (!out) return null;
  const along = (v: Vec3): Vec3 | null => {
    const off = dot(v, out);
    const flat: Vec3 = [v[0] - off * out[0], v[1] - off * out[1], v[2] - off * out[2]];
    return length(flat) > 1e-3 ? unit(flat) : null;
  };
  const plumb = along([up[0], up[1], up[2]]) || along([0, 0, -1]) || along([1, 0, 0]);
  if (!plumb) return null;
  return { across: cross(plumb, out), plumb, out };
}

/**
 * How far `point` lies outside an outline, measured in the outline's own
 * plane: `outline` is its corners in order round it (`[x, y, z, x, y, z,
 * ...]`, as an `ARSurface` gives them) and `normal` the way the surface
 * faces. 0 for a point inside it, Infinity for an outline of fewer than
 * three corners.
 */
export function outsideOutline(outline: ArrayLike<number>, normal: ArrayLike<number>, point: ArrayLike<number>): number {
  const n = unit([normal[0], normal[1], normal[2]]);
  const corners = Math.floor(outline.length / 3);
  if (!n || corners < 3) return Infinity;
  // Two directions in the plane, and each corner by them.
  const u = unit(Math.abs(n[0]) < 0.9 ? cross([1, 0, 0], n) : cross([0, 0, 1], n));
  if (!u) return Infinity;
  const v = cross(n, u);
  const flat = (x: number, y: number, z: number): [number, number] => [x * u[0] + y * u[1] + z * u[2], x * v[0] + y * v[1] + z * v[2]];
  const [px, py] = flat(point[0], point[1], point[2]);
  let inside = false;
  let nearest = Infinity;
  for (let i = 0, j = corners - 1; i < corners; j = i, i += 1) {
    const [ax, ay] = flat(outline[3 * i], outline[3 * i + 1], outline[3 * i + 2]);
    const [bx, by] = flat(outline[3 * j], outline[3 * j + 1], outline[3 * j + 2]);
    if (ay > py !== by > py && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) inside = !inside;
    const [ex, ey] = [bx - ax, by - ay];
    const span = ex * ex + ey * ey;
    const along = span > 0 ? Math.min(1, Math.max(0, ((px - ax) * ex + (py - ay) * ey) / span)) : 0;
    nearest = Math.min(nearest, Math.hypot(px - ax - along * ex, py - ay - along * ey));
  }
  return inside ? 0 : nearest;
}
