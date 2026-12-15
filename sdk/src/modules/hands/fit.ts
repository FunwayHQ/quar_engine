/**
 * Fitting points of a known shape to where they were seen, for the hands
 * module (see `handInCamera` in `geometry.ts`): the place alone that puts
 * them on their lines of sight (`slideOntoSight`), the turn and place
 * together (`placeOnSight`, Levenberg-Marquardt), and the turn that best
 * lays one set of points on another (`bestTurn`, Horn's method).
 *
 * Lines of sight are in the camera's own axes (x right, y down, z ahead),
 * given as x and y over z.
 */

export type Vec3 = [number, number, number];

/** A turn, as a 3x3 matrix given row by row. */
export type Turn = [number, number, number, number, number, number, number, number, number];

/** A line of sight: x over z and y over z. */
export type Sight = [number, number];

/** A turn and a place: a point p of the shape goes to `turn` p + `at`. */
export interface Placement {
  turn: Turn;
  at: Vec3;
}

export const NO_TURN: Turn = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** No point may come nearer the camera than this, in metres. */
const NEAREST = 0.01;

export function turned(R: Turn, v: Vec3): Vec3 {
  return [
    R[0] * v[0] + R[1] * v[1] + R[2] * v[2],
    R[3] * v[0] + R[4] * v[1] + R[5] * v[2],
    R[6] * v[0] + R[7] * v[1] + R[8] * v[2],
  ];
}

/** `A` after `B`: the turn that turns by `B`, then by `A`. */
export function after(A: Turn, B: Turn): Turn {
  const C = new Array<number>(9).fill(0);
  for (let i = 0; i < 3; i += 1) {
    for (let j = 0; j < 3; j += 1) {
      C[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j];
    }
  }
  return C as Turn;
}

/** The turn back. */
export function undone(R: Turn): Turn {
  return [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]];
}

/** The turn about `w` by its length, in radians. */
export function turnAbout(w: Vec3): Turn {
  const angle = Math.hypot(w[0], w[1], w[2]);
  if (angle < 1e-12) return [1, -w[2], w[1], w[2], 1, -w[0], -w[1], w[0], 1];
  const [x, y, z] = [w[0] / angle, w[1] / angle, w[2] / angle];
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const v = 1 - c;
  return [
    c + x * x * v, x * y * v - z * s, x * z * v + y * s,
    y * x * v + z * s, c + y * y * v, y * z * v - x * s,
    z * x * v - y * s, z * y * v + x * s, c + z * z * v,
  ];
}

/** How far `R` turns, in radians. */
export function angleOf(R: Turn): number {
  return Math.acos(Math.max(-1, Math.min(1, (R[0] + R[4] + R[8] - 1) / 2)));
}

/** The turn that takes the camera's line of sight straight ahead (0, 0, 1) to `direction` the shortest way. */
export function turnFromAhead(direction: Vec3): Turn {
  const length = Math.hypot(direction[0], direction[1], direction[2]);
  if (!(length > 0)) return NO_TURN.slice() as Turn;
  const d: Vec3 = [direction[0] / length, direction[1] / length, direction[2] / length];
  // The axis is (0, 0, 1) x d.
  const axis: Vec3 = [-d[1], d[0], 0];
  const sin = Math.hypot(axis[0], axis[1]);
  if (sin < 1e-12) return d[2] > 0 ? (NO_TURN.slice() as Turn) : turnAbout([Math.PI, 0, 0]);
  const angle = Math.atan2(sin, d[2]);
  return turnAbout([(axis[0] / sin) * angle, (axis[1] / sin) * angle, 0]);
}

function middleOf(points: readonly Vec3[]): Vec3 {
  const middle: Vec3 = [0, 0, 0];
  for (const p of points) {
    middle[0] += p[0] / points.length;
    middle[1] += p[1] / points.length;
    middle[2] += p[2] / points.length;
  }
  return middle;
}

/**
 * The move that puts points on their lines of sight, without turning them,
 * by least squares, or null where there is none (every point in one place).
 */
export function slideOntoSight(points: readonly Vec3[], sights: readonly Sight[]): Vec3 | null {
  // (p + t).x = rx (p + t).z and the same for y: rows [1, 0, -rx] t = rx z - x and [0, 1, -ry] t = ry z - y.
  let a02 = 0;
  let a12 = 0;
  let a22 = 0;
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  const n = Math.min(points.length, sights.length);
  for (let i = 0; i < n; i += 1) {
    const [rx, ry] = sights[i];
    const [x, y, z] = points[i];
    const ex = rx * z - x;
    const ey = ry * z - y;
    a02 -= rx;
    a12 -= ry;
    a22 += rx * rx + ry * ry;
    b0 += ex;
    b1 += ey;
    b2 -= rx * ex + ry * ey;
  }
  return solveSymmetric3(n, 0, a02, n, a12, a22, b0, b1, b2);
}

/** The solution of a symmetric 3x3 system given by its upper triangle, or null where it has none. */
export function solveSymmetric3(
  a00: number, a01: number, a02: number,
  a11: number, a12: number, a22: number,
  b0: number, b1: number, b2: number
): Vec3 | null {
  const c00 = a11 * a22 - a12 * a12;
  const c01 = a02 * a12 - a01 * a22;
  const c02 = a01 * a12 - a02 * a11;
  const det = a00 * c00 + a01 * c01 + a02 * c02;
  if (!(Math.abs(det) > 1e-12)) return null;
  const c11 = a00 * a22 - a02 * a02;
  const c12 = a01 * a02 - a00 * a12;
  const c22 = a00 * a11 - a01 * a01;
  return [
    (c00 * b0 + c01 * b1 + c02 * b2) / det,
    (c01 * b0 + c11 * b1 + c12 * b2) / det,
    (c02 * b0 + c12 * b1 + c22 * b2) / det,
  ];
}

/**
 * The turn that best lays `from` on `to` (each about its own middle, point
 * for point), by Horn's method: the quaternion that is the leading
 * eigenvector of his 4x4 matrix.
 */
export function bestTurn(from: readonly Vec3[], to: readonly Vec3[]): Turn {
  const cf = middleOf(from);
  const ct = middleOf(to);
  const S = new Array<number>(9).fill(0);
  for (let i = 0; i < Math.min(from.length, to.length); i += 1) {
    const a = [from[i][0] - cf[0], from[i][1] - cf[1], from[i][2] - cf[2]];
    const b = [to[i][0] - ct[0], to[i][1] - ct[1], to[i][2] - ct[2]];
    for (let r = 0; r < 3; r += 1) for (let c = 0; c < 3; c += 1) S[r * 3 + c] += a[r] * b[c];
  }
  const [xx, xy, xz, yx, yy, yz, zx, zy, zz] = S;
  const N = [
    [xx + yy + zz, yz - zy, zx - xz, xy - yx],
    [yz - zy, xx - yy - zz, xy + yx, zx + xz],
    [zx - xz, xy + yx, -xx + yy - zz, yz + zy],
    [xy - yx, zx + xz, yz + zy, -xx - yy + zz],
  ];
  const [w, x, y, z] = leadingEigenvector4(N);
  return [
    w * w + x * x - y * y - z * z, 2 * (x * y - w * z), 2 * (x * z + w * y),
    2 * (x * y + w * z), w * w - x * x + y * y - z * z, 2 * (y * z - w * x),
    2 * (x * z - w * y), 2 * (y * z + w * x), w * w - x * x - y * y + z * z,
  ];
}

/** The eigenvector of the largest eigenvalue of a symmetric 4x4 matrix, by Jacobi's method. */
function leadingEigenvector4(matrix: number[][]): [number, number, number, number] {
  const a = matrix.map((row) => row.slice());
  const v = [
    [1, 0, 0, 0],
    [0, 1, 0, 0],
    [0, 0, 1, 0],
    [0, 0, 0, 1],
  ];
  for (let sweep = 0; sweep < 50; sweep += 1) {
    let off = 0;
    let scale = 0;
    for (let p = 0; p < 4; p += 1) {
      scale += a[p][p] * a[p][p];
      for (let q = p + 1; q < 4; q += 1) off += a[p][q] * a[p][q];
    }
    if (off <= 1e-30 * (scale + 1e-300)) break;
    for (let p = 0; p < 3; p += 1) {
      for (let q = p + 1; q < 4; q += 1) {
        if (a[p][q] === 0) continue;
        const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < 4; k += 1) {
          const [kp, kq] = [a[k][p], a[k][q]];
          a[k][p] = c * kp - s * kq;
          a[k][q] = s * kp + c * kq;
        }
        for (let k = 0; k < 4; k += 1) {
          const [pk, qk] = [a[p][k], a[q][k]];
          a[p][k] = c * pk - s * qk;
          a[q][k] = s * pk + c * qk;
        }
        for (let k = 0; k < 4; k += 1) {
          const [kp, kq] = [v[k][p], v[k][q]];
          v[k][p] = c * kp - s * kq;
          v[k][q] = s * kp + c * kq;
        }
      }
    }
  }
  let best = 0;
  for (let i = 1; i < 4; i += 1) if (a[i][i] > a[best][best]) best = i;
  const q: [number, number, number, number] = [v[0][best], v[1][best], v[2][best], v[3][best]];
  const length = Math.hypot(...q) || 1;
  return q.map((value) => value / length) as [number, number, number, number];
}

/** What `placeOnSight` found: the placement, and how far the points fall from their lines of sight. */
export interface Fitted extends Placement {
  /** The root mean square of how far each point falls from its line of sight, as x and y over z. */
  misfit: number;
}

export interface PlaceOnSightOptions {
  /**
   * What the distances in the picture (x and y over z) are multiplied by
   * before they are weighed against `hold`: the points' distance over their
   * size makes them shares of the shape's size there.
   */
  scale?: number;
  /** A turn to keep to where the picture says little, and how strongly (per sin squared of the angle away from it). */
  heldTo?: Turn;
  hold?: number;
  iterations?: number;
}

/**
 * The turn and place of `points` (a shape, in its own axes) that put them
 * on `sights` (where each was seen), from `start`, by Levenberg-Marquardt:
 * the least squares of how far each falls from its line of sight in the
 * picture, plus `hold` times the sine squared of the angle to `heldTo`.
 * Null where no placement keeps every point in front of the camera.
 */
export function placeOnSight(points: readonly Vec3[], sights: readonly Sight[], start: Placement, options: PlaceOnSightOptions = {}): Fitted | null {
  const n = Math.min(points.length, sights.length);
  const scale = options.scale ?? 1;
  const heldTo = options.heldTo;
  const hold = heldTo ? options.hold ?? 0 : 0;
  const iterations = options.iterations ?? 40;
  const offTurn = (R: Turn): Vec3 => {
    // The turn from heldTo to R: (E - E^T) / 2 holds sin(angle) times its axis.
    const E = after(R, undone(heldTo as Turn));
    return [(E[7] - E[5]) / 2, (E[2] - E[6]) / 2, (E[3] - E[1]) / 2];
  };
  const sightCost = (R: Turn, t: Vec3): number => {
    let cost = 0;
    for (let i = 0; i < n; i += 1) {
      const p = turned(R, points[i]);
      const z = p[2] + t[2];
      if (!(z > NEAREST)) return Infinity;
      const u = scale * ((p[0] + t[0]) / z - sights[i][0]);
      const v = scale * ((p[1] + t[1]) / z - sights[i][1]);
      cost += u * u + v * v;
    }
    return cost;
  };
  const costOf = (R: Turn, t: Vec3): number => {
    let cost = sightCost(R, t);
    if (hold > 0 && Number.isFinite(cost)) {
      const e = offTurn(R);
      cost += hold * (e[0] * e[0] + e[1] * e[1] + e[2] * e[2]);
    }
    return cost;
  };
  let R = start.turn.slice() as Turn;
  let t = start.at.slice() as Vec3;
  let cost = costOf(R, t);
  if (!Number.isFinite(cost)) return null;
  let damping = 1e-3;
  const JtJ = new Float64Array(36);
  const Jtr = new Float64Array(6);
  const Ju = new Float64Array(6);
  const Jv = new Float64Array(6);
  for (let iteration = 0; iteration < iterations; iteration += 1) {
    JtJ.fill(0);
    Jtr.fill(0);
    for (let i = 0; i < n; i += 1) {
      const a = turned(R, points[i]);
      const x = a[0] + t[0];
      const y = a[1] + t[1];
      const z = a[2] + t[2];
      const iz = 1 / z;
      const ru = scale * (x * iz - sights[i][0]);
      const rv = scale * (y * iz - sights[i][1]);
      // d(u)/dX = scale (1/z, 0, -x/z^2), d(v)/dX = scale (0, 1/z, -y/z^2);
      // a small turn w moves the point by w x a: dX/dw = -[a]x; dX/dt = I.
      const ux = scale * iz;
      const uz = -scale * x * iz * iz;
      const vy = scale * iz;
      const vz = -scale * y * iz * iz;
      Ju[0] = uz * a[1];
      Ju[1] = ux * a[2] - uz * a[0];
      Ju[2] = -ux * a[1];
      Ju[3] = ux;
      Ju[4] = 0;
      Ju[5] = uz;
      Jv[0] = vz * a[1] - vy * a[2];
      Jv[1] = -vz * a[0];
      Jv[2] = vy * a[0];
      Jv[3] = 0;
      Jv[4] = vy;
      Jv[5] = vz;
      for (let r = 0; r < 6; r += 1) {
        Jtr[r] += Ju[r] * ru + Jv[r] * rv;
        for (let c = 0; c < 6; c += 1) JtJ[r * 6 + c] += Ju[r] * Ju[c] + Jv[r] * Jv[c];
      }
    }
    if (hold > 0) {
      // For a small turn away, the angle to heldTo grows by it.
      const e = offTurn(R);
      for (let k = 0; k < 3; k += 1) {
        JtJ[k * 6 + k] += hold;
        Jtr[k] += hold * e[k];
      }
    }
    let moved = false;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const A = Array.from({ length: 6 }, (_, r) => Array.from({ length: 6 }, (__, c) => JtJ[r * 6 + c] + (r === c ? damping * JtJ[r * 6 + r] + 1e-15 : 0)));
      const step = solve6(A, Array.from(Jtr, (value) => -value));
      if (!step) break;
      const Rn = after(turnAbout([step[0], step[1], step[2]]), R);
      const tn: Vec3 = [t[0] + step[3], t[1] + step[4], t[2] + step[5]];
      const costN = costOf(Rn, tn);
      if (costN < cost) {
        const small = Math.hypot(step[0], step[1], step[2]) < 1e-9 && Math.hypot(step[3], step[4], step[5]) < 1e-11;
        R = Rn;
        t = tn;
        const gain = cost - costN;
        cost = costN;
        damping = Math.max(1e-9, damping / 3);
        moved = !small && gain > 1e-14 * (cost + 1e-30);
        break;
      }
      damping *= 4;
    }
    if (!moved) break;
  }
  const sight = sightCost(R, t);
  if (!Number.isFinite(sight)) return null;
  return { turn: R, at: t, misfit: Math.sqrt(sight / Math.max(1, n)) / scale };
}

/** The solution of a 6x6 system by Gaussian elimination with partial pivoting, or null where it has none. */
function solve6(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c += 1) {
    let pivot = c;
    for (let r = c + 1; r < n; r += 1) if (Math.abs(M[r][c]) > Math.abs(M[pivot][c])) pivot = r;
    if (!(Math.abs(M[pivot][c]) > 1e-300)) return null;
    [M[c], M[pivot]] = [M[pivot], M[c]];
    for (let r = c + 1; r < n; r += 1) {
      const f = M[r][c] / M[c][c];
      if (f === 0) continue;
      for (let k = c; k <= n; k += 1) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r -= 1) {
    let sum = M[r][n];
    for (let k = r + 1; k < n; k += 1) sum -= M[r][k] * x[k];
    x[r] = sum / M[r][r];
  }
  return x.every(Number.isFinite) ? x : null;
}
