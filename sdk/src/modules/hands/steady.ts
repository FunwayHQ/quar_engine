/**
 * A followed hand kept steady from look to look: which of the two ways its
 * picture can be read is taken (`ReadingKeeper`), and its pose filtered
 * (`PoseFilter`), so that what is worn on it stays on it.
 *
 * MediaPipe's points are good where they are seen in the picture, and the
 * hand is put on their lines of sight (see `geometry.ts`); how far along
 * those lines it lies and how it is turned come from an average palm fitted
 * to them, which a palm nearly facing the camera leaves loose. On a phone's
 * video of a left hand turning over and back (2026-12-15) the wrist's place
 * across the picture shook by about 1.5 pixels from frame to frame, its
 * distance by 1% to 2% and the palm's tilt by 1 to 2 degrees; and five
 * times the hand went over to the other reading of its picture, tilted the
 * other way and a quarter further off or nearer, for a twentieth to half a
 * second. What was attached to the hand jumped, and grew or shrank, each time.
 *
 * The pose is filtered in the world's directions about the camera: the way
 * from the camera to the wrist, how far off the wrist is, and the hand's
 * turn, all in the session's world axes, so that the phone turning (which
 * moves the picture of a hand that stays still) changes none of them. Each
 * is a Kalman filter that takes the hand to keep its speed (or its rate of
 * turning), with what is measured across the picture (the way to the wrist,
 * the turn about the line of sight) trusted far more than what is measured
 * along the line of sight (its distance, its tilt), and a still hand
 * smoothed most. The phone travelling is taken for the hand moving: how far
 * the phone has travelled, in metres, is not always known.
 */

import { handAxes, turn, type HandInCamera, type HandPlacements, type HandSide, type Quat, type Vec3 } from './geometry';

// ------------------------------------------------------------ turns

const NO_TURN_Q: Quat = [0, 0, 0, 1];

/** `a` after `b`: the turn that turns by `b`, then by `a`. */
export function multiply(a: Quat, b: Quat): Quat {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
}

/** The turn back. */
export function inverse(q: Quat): Quat {
  return [-q[0], -q[1], -q[2], q[3]];
}

function normalised(q: Quat): Quat {
  const length = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / length, q[1] / length, q[2] / length, q[3] / length];
}

/** The turn about `w` by its length, in radians. */
export function turnOf(w: Vec3): Quat {
  const angle = Math.hypot(w[0], w[1], w[2]);
  if (angle < 1e-12) return normalised([w[0] / 2, w[1] / 2, w[2] / 2, 1]);
  const s = Math.sin(angle / 2) / angle;
  return [w[0] * s, w[1] * s, w[2] * s, Math.cos(angle / 2)];
}

/** The axis of `q` times its angle in radians, the shorter way round. */
export function axisAngle(q: Quat): Vec3 {
  let [x, y, z, w] = q;
  if (w < 0) [x, y, z, w] = [-x, -y, -z, -w];
  const s = Math.hypot(x, y, z);
  if (s < 1e-12) return [2 * x, 2 * y, 2 * z];
  const angle = 2 * Math.atan2(s, w);
  return [(x / s) * angle, (y / s) * angle, (z / s) * angle];
}

/** How far apart two turns are, in radians. */
export function turnBetween(a: Quat, b: Quat): number {
  const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);
  return 2 * Math.acos(Math.min(1, d));
}

/** From the camera's own axes (x right, y down, z ahead) to a Three.js camera's (x right, y up, z back): half a turn about x. */
const CAMERA_AXES: Quat = [1, 0, 0, 0];

/** From the camera's own axes to the world's, for a camera turned by `rotation` (from a Three.js camera's axes to the world's). */
export function cameraToWorld(rotation: Quat): Quat {
  return multiply(rotation, CAMERA_AXES);
}

// ------------------------------------------------------------ the filter

const dot3 = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The inverse of a symmetric 3x3 matrix (row by row), or null. */
function inverse3(m: Float64Array): Float64Array | null {
  const [a, b, c, , e, f, , , i] = m;
  const d = m[3];
  const g = m[6];
  const h = m[7];
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (!(Math.abs(det) > 1e-300)) return null;
  const out = new Float64Array(9);
  out[0] = A / det;
  out[1] = -(b * i - c * h) / det;
  out[2] = (b * f - c * e) / det;
  out[3] = B / det;
  out[4] = (a * i - c * g) / det;
  out[5] = -(a * f - c * d) / det;
  out[6] = C / det;
  out[7] = -(a * h - b * g) / det;
  out[8] = (a * e - b * d) / det;
  return out;
}

/** The variance a I + (b - a) s s^T: `a` across the unit direction `s`, `b` along it. */
function acrossAndAlong(s: Vec3, a: number, b: number): Float64Array {
  const R = new Float64Array(9);
  for (let i = 0; i < 3; i += 1) {
    for (let j = 0; j < 3; j += 1) R[i * 3 + j] = (i === j ? a : 0) + (b - a) * s[i] * s[j];
  }
  return R;
}

/**
 * A Kalman filter's sums for something that keeps its rate (a place and its
 * speed, a turn and its rate of turning), three of each: the variance of
 * how far the estimate may be out, 6 by 6. The estimate itself is kept by
 * whoever uses it, who applies the corrections.
 */
class Steady3 {
  private readonly P = new Float64Array(36);

  start(variance: Float64Array, rateVariance: number): void {
    this.P.fill(0);
    for (let i = 0; i < 3; i += 1) {
      for (let j = 0; j < 3; j += 1) this.P[i * 6 + j] = variance[i * 3 + j];
      this.P[(3 + i) * 6 + 3 + i] = rateVariance;
    }
  }

  /** `dt` seconds on, the rate changing at random by `q` (its square per second). */
  predict(dt: number, q: number): void {
    const P = this.P;
    const next = new Float64Array(36);
    for (let i = 0; i < 3; i += 1) {
      for (let j = 0; j < 3; j += 1) {
        const a = P[i * 6 + j];
        const b = P[i * 6 + 3 + j];
        const c = P[(3 + i) * 6 + j];
        const d = P[(3 + i) * 6 + 3 + j];
        const same = i === j ? 1 : 0;
        next[i * 6 + j] = a + dt * (b + c) + dt * dt * d + (same * q * dt * dt * dt) / 3;
        next[i * 6 + 3 + j] = b + dt * d + (same * q * dt * dt) / 2;
        next[(3 + i) * 6 + j] = c + dt * d + (same * q * dt * dt) / 2;
        next[(3 + i) * 6 + 3 + j] = d + same * q * dt;
      }
    }
    P.set(next);
  }

  /** How far out the estimate is expected to be, with a measurement of variance `R`: S = P + R (3 by 3). */
  expected(R: Float64Array): Float64Array {
    const S = new Float64Array(9);
    for (let i = 0; i < 3; i += 1) for (let j = 0; j < 3; j += 1) S[i * 3 + j] = this.P[i * 6 + j] + R[i * 3 + j];
    return S;
  }

  /** Take in a measurement `y` away from the estimate, of variance `R`: the correction to the estimate (3) and to its rate (3). */
  correct(y: Vec3, R: Float64Array): Float64Array | null {
    const P = this.P;
    const Si = inverse3(this.expected(R));
    if (!Si) return null;
    // K = P H^T S^-1, H = [I 0].
    const K = new Float64Array(18);
    for (let r = 0; r < 6; r += 1) {
      for (let c = 0; c < 3; c += 1) {
        let sum = 0;
        for (let k = 0; k < 3; k += 1) sum += P[r * 6 + k] * Si[k * 3 + c];
        K[r * 3 + c] = sum;
      }
    }
    const delta = new Float64Array(6);
    for (let r = 0; r < 6; r += 1) delta[r] = K[r * 3] * y[0] + K[r * 3 + 1] * y[1] + K[r * 3 + 2] * y[2];
    // Joseph's form: (I - K H) P (I - K H)^T + K R K^T.
    const IKH = new Float64Array(36);
    for (let r = 0; r < 6; r += 1) {
      for (let c = 0; c < 6; c += 1) IKH[r * 6 + c] = (r === c ? 1 : 0) - (c < 3 ? K[r * 3 + c] : 0);
    }
    const left = new Float64Array(36);
    for (let r = 0; r < 6; r += 1) {
      for (let c = 0; c < 6; c += 1) {
        let sum = 0;
        for (let k = 0; k < 6; k += 1) sum += IKH[r * 6 + k] * P[k * 6 + c];
        left[r * 6 + c] = sum;
      }
    }
    for (let r = 0; r < 6; r += 1) {
      for (let c = r; c < 6; c += 1) {
        let sum = 0;
        for (let k = 0; k < 6; k += 1) sum += left[r * 6 + k] * IKH[c * 6 + k];
        for (let i = 0; i < 3; i += 1) for (let j = 0; j < 3; j += 1) sum += K[r * 3 + i] * R[i * 3 + j] * K[c * 3 + j];
        P[r * 6 + c] = sum;
        P[c * 6 + r] = sum;
      }
    }
    return delta;
  }
}

/** What the filter is told of a look. */
export interface PoseMeasure {
  /** The look's time, in milliseconds. */
  time: number;
  /** The wrist's place from the camera, in the world's axes, in metres. */
  wrist: Vec3;
  /** The hand's turn, from its own axes to the world's. */
  rotation: Quat;
  /** The camera's focal length, in pixels. */
  focal: number;
}

export interface PoseFilterOptions {
  /** 0 to 1: 0 takes every look as it is, 1 smooths the most. 0.5 unless given. */
  smoothing?: number;
}

/** How far the way to the wrist is taken to be out, in pixels of the picture. */
const ACROSS_PX = 2;
/** ...and how far off it is, as a share of that. */
const ALONG_SHARE = 0.04;
/** How far the hand's tilt is taken to be out, and its turn about the line of sight, in radians. */
const TILT = (3 * Math.PI) / 180;
const ROLL = (1 * Math.PI) / 180;
/**
 * How fast the way to the wrist may change its rate at random while the
 * hand is still, in pixels of the picture squared a second cubed, and how
 * much more it may for each radian a second squared of its rate (a hand
 * that moves may move otherwise; a still hand is smoothed most), at a
 * smoothing of 0.5. Likewise how far off it is (as a share of that) and
 * the hand's rate of turning (in radians).
 */
const STILL_PX = 1000;
const MOVING = 2;
const STILL_TURNING = 0.1;
const TURNING = 3;
/** A look whose distance is this many of its expected spreads from the estimate, or whose turn is (squared, over its three ways), is not believed. */
const ALONG_GATE = 4;
const TURN_GATE = 5;
/** Looks not believed this many times running, for this long at least, are believed: the hand did move so. */
const DOUBTED_LOOKS = 4;
const DOUBTED_MS = 200;
/** How far the rates may be out when a hand is first seen: of the way to it (radians a second), of how far off it is (a share a second) and of its turn. */
const FIRST_AIMING = 1;
const FIRST_NEARING = 1;
const FIRST_TURNING = 3;

/**
 * The same sums for one number that keeps its rate (the variance of the
 * estimate and of its rate, and how the two go together).
 */
class Steady1 {
  private a = 0;
  private b = 0;
  private d = 0;

  start(variance: number, rateVariance: number): void {
    this.a = variance;
    this.b = 0;
    this.d = rateVariance;
  }

  predict(dt: number, q: number): void {
    this.a += 2 * dt * this.b + dt * dt * this.d + (q * dt * dt * dt) / 3;
    this.b += dt * this.d + (q * dt * dt) / 2;
    this.d += q * dt;
  }

  expected(R: number): number {
    return this.a + R;
  }

  /** The correction to the estimate and to its rate, for a measurement `y` away of variance `R`. */
  correct(y: number, R: number): [number, number] {
    const S = this.a + R;
    const [k0, k1] = [this.a / S, this.b / S];
    [this.a, this.b, this.d] = [(1 - k0) * this.a, (1 - k0) * this.b, this.d - k1 * this.b];
    return [k0 * y, k1 * y];
  }
}

function unit3(v: Vec3): Vec3 {
  const length = Math.hypot(v[0], v[1], v[2]);
  return length > 1e-12 ? [v[0] / length, v[1] / length, v[2] / length] : [0, 0, -1];
}

/**
 * The pose of one hand, filtered (see the top of this file). `measure` takes
 * a look and gives the pose to draw; `predict` says where the hand is
 * expected at a time, for the next look to be read by.
 *
 * The wrist is kept as the way to it from the camera (a direction in the
 * world's axes, which the picture is sure of) and how far off it is (which
 * it is not), each filtered on its own: kept as one point, a hand moved
 * across the picture by a tenth of its distance in a look was taken for one
 * a third nearer.
 */
export class PoseFilter {
  private readonly smoothing: number;
  private started_ = false;
  /** The way to the wrist from the camera (a unit vector), and how fast it turns. */
  private aim: Vec3 = [0, 0, -1];
  private aimRate: Vec3 = [0, 0, 0];
  /** How far off the wrist is (its logarithm, of metres), and how fast that changes. */
  private far = 0;
  private farRate = 0;
  private rotation: Quat = NO_TURN_Q;
  private turning: Vec3 = [0, 0, 0];
  private readonly aimed = new Steady3();
  private readonly distance = new Steady1();
  private readonly turn = new Steady3();
  private time = 0;
  private doubted = 0;
  private doubtedSince = 0;

  constructor(options: PoseFilterOptions = {}) {
    this.smoothing = Math.max(0, Math.min(1, options.smoothing ?? 0.5));
  }

  /** Whether it has a pose. */
  get started(): boolean {
    return this.started_;
  }

  /** Forget the pose: the next look starts afresh. */
  reset(): void {
    this.started_ = false;
    this.doubted = 0;
  }

  /** The wrist's place and the hand's turn expected at `time` (milliseconds), or null before any look. */
  predict(time: number): { wrist: Vec3; rotation: Quat } | null {
    if (!this.started_) return null;
    const dt = Math.max(0, Math.min(0.5, (time - this.time) / 1000));
    const aim = unit3([this.aim[0] + this.aimRate[0] * dt, this.aim[1] + this.aimRate[1] * dt, this.aim[2] + this.aimRate[2] * dt]);
    const far = Math.exp(this.far + this.farRate * dt);
    return {
      wrist: [aim[0] * far, aim[1] * far, aim[2] * far],
      rotation: normalised(multiply(turnOf([this.turning[0] * dt, this.turning[1] * dt, this.turning[2] * dt]), this.rotation)),
    };
  }

  /** Take in a look; gives the pose to draw and whether the look's distance and turn were believed. */
  measure(look: PoseMeasure): { wrist: Vec3; rotation: Quat; believed: boolean } {
    const aim = unit3(look.wrist);
    const far = Math.log(Math.max(1e-6, Math.hypot(...look.wrist)));
    if (this.smoothing <= 0 || !this.started_) {
      this.start(look, aim, far);
      return { ...this.pose(), believed: true };
    }
    const dt = Math.max(0.001, Math.min(0.5, (look.time - this.time) / 1000));
    this.time = look.time;
    // On.
    const scale = 10 ** (4 * (0.5 - this.smoothing));
    const pixel = 1 / Math.max(1, look.focal);
    const still = STILL_PX * pixel * pixel;
    this.aimed.predict(dt, scale * (still + MOVING * dot3(this.aimRate, this.aimRate)));
    this.aim = unit3([this.aim[0] + this.aimRate[0] * dt, this.aim[1] + this.aimRate[1] * dt, this.aim[2] + this.aimRate[2] * dt]);
    this.distance.predict(dt, scale * (still + MOVING * this.farRate * this.farRate));
    this.far += this.farRate * dt;
    this.turn.predict(dt, scale * (STILL_TURNING + TURNING * dot3(this.turning, this.turning)));
    this.rotation = normalised(multiply(turnOf([this.turning[0] * dt, this.turning[1] * dt, this.turning[2] * dt]), this.rotation));
    // The look against the estimate: how much further or nearer, and how far turned.
    const farOff = far - this.far;
    const farVariance = ALONG_SHARE * ALONG_SHARE;
    const turned = axisAngle(multiply(look.rotation, inverse(this.rotation)));
    const turnVariance = acrossAndAlong(aim, TILT * TILT, ROLL * ROLL);
    const turnExpected = inverse3(this.turn.expected(turnVariance));
    let turnOff = 0;
    if (turnExpected) {
      for (let i = 0; i < 3; i += 1) for (let j = 0; j < 3; j += 1) turnOff += turned[i] * turnExpected[i * 3 + j] * turned[j];
    }
    const believed = (farOff * farOff) / this.distance.expected(farVariance) <= ALONG_GATE * ALONG_GATE && turnOff <= TURN_GATE * TURN_GATE;
    if (!believed) {
      if (this.doubted === 0) this.doubtedSince = look.time;
      this.doubted += 1;
      if (this.doubted >= DOUBTED_LOOKS && look.time - this.doubtedSince >= DOUBTED_MS) {
        // Not believed for long enough: the hand did turn, or move, so.
        this.start(look, aim, far);
        return { ...this.pose(), believed: true };
      }
    } else {
      this.doubted = 0;
    }
    // The way to the wrist always: the picture is sure of that.
    const across = ACROSS_PX * ACROSS_PX * pixel * pixel;
    const aimDelta = this.aimed.correct([aim[0] - this.aim[0], aim[1] - this.aim[1], aim[2] - this.aim[2]], acrossAndAlong(aim, across, across));
    if (aimDelta) {
      this.aim = unit3([this.aim[0] + aimDelta[0], this.aim[1] + aimDelta[1], this.aim[2] + aimDelta[2]]);
      const rate: Vec3 = [this.aimRate[0] + aimDelta[3], this.aimRate[1] + aimDelta[4], this.aimRate[2] + aimDelta[5]];
      // Turning, not lengthening.
      const along = dot3(rate, this.aim);
      this.aimRate = [rate[0] - along * this.aim[0], rate[1] - along * this.aim[1], rate[2] - along * this.aim[2]];
    }
    // How far off it is, and its turn, only where believed.
    if (believed) {
      const [farDelta, farRateDelta] = this.distance.correct(farOff, farVariance);
      this.far += farDelta;
      this.farRate += farRateDelta;
      const turnDelta = this.turn.correct(turned, turnVariance);
      if (turnDelta) {
        this.rotation = normalised(multiply(turnOf([turnDelta[0], turnDelta[1], turnDelta[2]]), this.rotation));
        for (let k = 0; k < 3; k += 1) this.turning[k] += turnDelta[3 + k];
      }
    }
    return { ...this.pose(), believed };
  }

  private pose(): { wrist: Vec3; rotation: Quat } {
    const far = Math.exp(this.far);
    return { wrist: [this.aim[0] * far, this.aim[1] * far, this.aim[2] * far], rotation: this.rotation.slice() as Quat };
  }

  private start(look: PoseMeasure, aim: Vec3, far: number): void {
    this.started_ = true;
    this.aim = aim;
    this.aimRate = [0, 0, 0];
    this.far = far;
    this.farRate = 0;
    this.rotation = normalised(look.rotation);
    this.turning = [0, 0, 0];
    const across = (ACROSS_PX / Math.max(1, look.focal)) ** 2;
    this.aimed.start(acrossAndAlong(aim, across, across), FIRST_AIMING * FIRST_AIMING);
    this.distance.start(ALONG_SHARE * ALONG_SHARE, FIRST_NEARING * FIRST_NEARING);
    this.turn.start(acrossAndAlong(aim, TILT * TILT, ROLL * ROLL), FIRST_TURNING * FIRST_TURNING);
    this.time = look.time;
    this.doubted = 0;
  }
}

// ------------------------------------------------------------ which reading

/**
 * The picture plainly says one reading rather than the other where the
 * other's palm falls further from where it was seen by this share of the
 * palm's length, and this many times as far. Less than that is no evidence:
 * an average palm fitted to a real one falls a few pixels from it either
 * way, and on the phone's video the reading that fitted better by 2 to 4
 * pixels of a 180-pixel palm changed back and forth while the hand lay
 * still. Where the model's turn went over to the other reading, its palm
 * fell 11 to 16 pixels from where it was seen, against 4 to 6.
 */
const PLAINLY_SHARE = 0.03;
const PLAINLY_TIMES = 1.8;
/** A look in which the picture plainly says the other reading counts this much towards going over to it (four looks running, at thirty looks a second). */
const PICTURE_COUNTS = 0.34;
/** What the picture has said fades over this long (milliseconds). */
const EVIDENCE_FADES_MS = 1000;
/** The model's own turn of the palm, while it gives the other reading, counts this much a second towards going over to it (two seconds of it, unbroken, alone). */
const MODEL_RATE = 0.5;

/** The reading taken. */
export type Reading = 'model' | 'mirror';

/**
 * Which of the two readings of a hand's picture to take, look after look.
 * A hand turns smoothly, so the reading nearer the turn expected from the
 * looks before is taken, and goes on being taken while the hand turns over
 * and back; the model's own turn of the palm, which went over to the other
 * reading for a twentieth to half a second at a time on the phone's video,
 * is then no matter. The other is taken where the picture plainly says it
 * (four looks running, see `PLAINLY_SHARE`), or where the model has said it
 * for two seconds unbroken, or the two together. A new hand is read as the
 * model has it, unless the picture plainly says otherwise.
 */
export class ReadingKeeper {
  /** What the picture has said for the other reading, faded. */
  private picture = 0;
  /** What the model has said for the other reading since it last gave the one kept. */
  private model = 0;
  private time: number | null = null;

  /** Forget: the next look is a new hand's. */
  reset(): void {
    this.picture = 0;
    this.model = 0;
    this.time = null;
  }

  /**
   * The reading to take at `time` (milliseconds), from the two (`model` and
   * `mirror`, their turns in the world's axes), the turn expected (null for
   * a new hand) and how long the palm is seen in pixels. `switched` is true
   * where the hand goes over to the reading that is not the nearer the turn
   * expected.
   */
  choose(
    time: number,
    model: { turn: Quat | null; misfit: number },
    mirror: { turn: Quat | null; misfit: number } | null,
    expected: Quat | null,
    palmPixels: number
  ): { reading: Reading; switched: boolean } {
    const dt = this.time === null ? 0 : Math.max(0, time - this.time);
    this.time = time;
    this.picture *= Math.exp(-dt / EVIDENCE_FADES_MS);
    if (!mirror || !mirror.turn || !model.turn) return { reading: 'model', switched: false };
    const palm = Math.max(1, palmPixels);
    const plainly = (worse: number, better: number): boolean => worse - better >= PLAINLY_SHARE * palm && worse >= PLAINLY_TIMES * better;
    if (!expected) {
      this.picture = 0;
      this.model = 0;
      return { reading: plainly(model.misfit, mirror.misfit) ? 'mirror' : 'model', switched: false };
    }
    const kept: Reading = turnBetween(model.turn, expected) <= turnBetween(mirror.turn, expected) ? 'model' : 'mirror';
    const other: Reading = kept === 'model' ? 'mirror' : 'model';
    const keptMisfit = kept === 'model' ? model.misfit : mirror.misfit;
    const otherMisfit = kept === 'model' ? mirror.misfit : model.misfit;
    // The picture's word, either way.
    if (plainly(keptMisfit, otherMisfit)) this.picture += PICTURE_COUNTS;
    else if (plainly(otherMisfit, keptMisfit)) this.picture = Math.max(0, this.picture - PICTURE_COUNTS);
    // The model's word, while it gives the other reading (a gap between looks counting for half a second at most); gone once it gives the one kept.
    this.model = other === 'model' ? this.model + MODEL_RATE * (Math.min(500, dt) / 1000) : 0;
    if (this.picture + this.model >= 1) {
      this.picture = 0;
      this.model = 0;
      return { reading: other, switched: true };
    }
    return { reading: kept, switched: false };
  }
}

// ------------------------------------------------------------ the two together

/** Where the camera was for a look: its place and turn, as a session's camera frame gives them. */
export interface CameraPose {
  position: readonly number[];
  rotation: readonly number[];
}

/** A followed hand, steadied, for one look. */
export interface SteadiedHand {
  /** The 21 points in the camera's own axes (x right, y down, z ahead), in metres: each on the line of sight it was seen on, at the depth the steadied pose gives it; the wrist where the steadied pose has it. */
  points: Float64Array;
  /** The wrist's place in the world. */
  wrist: Vec3;
  /** The hand's turn, from its own axes to the world's. */
  rotation: Quat;
  /** Which reading of the picture was taken, and the placement it gave (not steadied). */
  reading: Reading;
  placed: HandInCamera;
}

/**
 * One followed hand: the reading kept and the pose filtered, look after
 * look (see the top of this file).
 */
export class HandFollower {
  private readonly keeper = new ReadingKeeper();
  private readonly filter: PoseFilter;

  constructor(options: PoseFilterOptions = {}) {
    this.filter = new PoseFilter(options);
  }

  /** Steady the hand placed in a look at `time` (milliseconds), seen by a camera at `camera`, of focal length `focal` (pixels). Null where it cannot be told how the hand is turned. */
  follow(placements: HandPlacements, side: HandSide, camera: CameraPose, focal: number, time: number): SteadiedHand | null {
    const toWorld = cameraToWorld([camera.rotation[0], camera.rotation[1], camera.rotation[2], camera.rotation[3]]);
    const turnOfPlaced = (placed: HandInCamera): Quat | null => {
      const inCamera = placed.turn ?? handAxes(placed.points, side);
      return inCamera ? multiply(toWorld, inCamera) : null;
    };
    const modelTurn = turnOfPlaced(placements.model);
    const mirrorTurn = placements.mirror ? turnOfPlaced(placements.mirror) : null;
    const expected = this.filter.predict(time);
    const { reading, switched } = this.keeper.choose(
      time,
      { turn: modelTurn, misfit: placements.model.misfit },
      placements.mirror ? { turn: mirrorTurn, misfit: placements.mirror.misfit } : null,
      expected ? expected.rotation : null,
      placements.palmPixels
    );
    const placed = reading === 'mirror' && placements.mirror ? placements.mirror : placements.model;
    const rotation = reading === 'mirror' && mirrorTurn ? mirrorTurn : modelTurn;
    if (!rotation) return null;
    // Gone over to the other reading: its pose starts afresh, rather than swinging through the poses between.
    if (switched) this.filter.reset();
    const p = placed.points;
    const wristInCamera: Vec3 = [p[0], p[1], p[2]];
    const steady = this.filter.measure({ time, wrist: turn(toWorld, wristInCamera), rotation, focal });
    // Back into the camera's axes: the wrist, and each point on its own line of sight at the depth the steadied pose gives it.
    const fromWorld = inverse(toWorld);
    const wrist = turn(fromWorld, steady.wrist);
    const handTurn = multiply(fromWorld, steady.rotation);
    const placedTurn = multiply(fromWorld, rotation);
    const back = inverse(placedTurn);
    const count = p.length / 3;
    const points = new Float64Array(p.length);
    points[0] = wrist[0];
    points[1] = wrist[1];
    points[2] = wrist[2];
    for (let i = 1; i < count; i += 1) {
      // The point in the hand's own axes, as placed, then where the steadied pose puts it: its depth only.
      const own = turn(back, [p[i * 3] - p[0], p[i * 3 + 1] - p[1], p[i * 3 + 2] - p[2]]);
      const at = turn(handTurn, own);
      const depth = Math.max(0.01, wrist[2] + at[2]);
      const z = p[i * 3 + 2];
      points[i * 3] = (p[i * 3] / z) * depth;
      points[i * 3 + 1] = (p[i * 3 + 1] / z) * depth;
      points[i * 3 + 2] = depth;
    }
    const position = camera.position;
    return {
      points,
      wrist: [steady.wrist[0] + position[0], steady.wrist[1] + position[1], steady.wrist[2] + position[2]],
      rotation: steady.rotation,
      reading,
      placed,
    };
  }

  /** Forget the hand: the next look starts afresh. */
  reset(): void {
    this.keeper.reset();
    this.filter.reset();
  }
}
