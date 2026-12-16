/**
 * How fast the phone turns, for the advice to slow down.
 *
 * A turn is what moves the picture most. At 70 degrees across the longer
 * side of a frame 640 pixels long, a turn of 90 degrees a second moves the
 * picture 24 pixels from one frame to the next at 30 frames a second, and
 * smears it 12 pixels within an exposure of a sixtieth of a second: the
 * corners the tracker follows are then lost in the smear.
 *
 * The rate comes from the gyroscope where the page has its readings (the
 * engine), and otherwise from the turn between orientations a tenth of a
 * second apart (the browser's AR, whose pose follows the phone's own motion
 * sensors even where the picture fails; the engine without a gyroscope).
 */

/**
 * The turn rate, held for `TURN_HELD_MS`, beyond which the phone moves too
 * fast for the picture to be followed, in degrees a second. It lies between
 * what phones showed of ordinary use and what smears the picture. On ten
 * recordings from an iPhone and a Galaxy A51 (2026-12-11 to 16), held over a
 * fifth of a second, a hand looking about never turned faster than 50
 * degrees a second (one reading alone, 92). The swings of the arm that smear
 * the picture in the simulated rooms (`tests/placed_ground_truth.rs`, 80
 * degrees in 0.45 s) turn at 180 to 270.
 */
export const TOO_FAST_DEG_PER_S = 90;

/** How long a turn rate must be kept to count, in milliseconds: one reading alone is no reason to speak. */
export const TURN_HELD_MS = 200;

/** A reading older than this says nothing of the turn now (ms). */
const TURN_FRESH_MS = 300;

/** Readings are kept this long (ms). */
const TURN_KEPT_MS = 1000;

/** Turns between orientations further apart than this are not rates (ms). */
const TURN_LONGEST_GAP_MS = 500;

/**
 * A turn between orientations is measured over at least this long (ms). A
 * browser's AR can hand over the same pose in two frames running (a camera
 * at 30 frames a second under a screen drawn at 60), and the turn between
 * those two frames, none, says nothing of how fast the phone turns.
 */
const TURN_SPAN_MS = 100;

/**
 * Turn rates as they come, and the rate the phone has kept to lately
 * (`held`).
 *
 * ```ts
 * const turns = new TurnMeter();
 * addEventListener('devicemotion', (e) => {
 *   const r = e.rotationRate;
 *   if (r && r.alpha !== null && r.beta !== null && r.gamma !== null) turns.addRates(performance.now(), r.alpha, r.beta, r.gamma);
 * });
 * const tooFast = (turns.held() ?? 0) >= TOO_FAST_DEG_PER_S;
 * ```
 */
export class TurnMeter {
  private readonly times: number[] = [];
  private readonly rates: number[] = [];
  /** Orientations of the last `TURN_LONGEST_GAP_MS`, and when they were taken. */
  private readonly turnTimes: number[] = [];
  private readonly turns: [number, number, number, number][] = [];

  /** A turn rate in degrees a second at `time` (milliseconds, on `performance.now()`'s clock). */
  add(time: number, degreesPerSecond: number): void {
    if (!Number.isFinite(time) || !Number.isFinite(degreesPerSecond)) return;
    const n = this.times.length;
    if (n > 0 && time < this.times[n - 1]) return;
    this.times.push(time);
    this.rates.push(Math.abs(degreesPerSecond));
    while (this.times.length > 0 && this.times[0] < time - TURN_KEPT_MS) {
      this.times.shift();
      this.rates.shift();
    }
  }

  /**
   * A gyroscope's rates about three axes, in degrees a second, as a
   * `devicemotion` event gives them: how fast the phone turns is their
   * magnitude, whatever order the browser names the axes in.
   */
  addRates(time: number, a: number, b: number, c: number): void {
    this.add(time, Math.hypot(a, b, c));
  }

  /**
   * The orientation at `time` (a unit quaternion, `[x, y, z, w]`): the
   * rate is the turn since the latest orientation at least
   * `TURN_SPAN_MS` before it, over the time between.
   */
  addOrientation(time: number, q: ArrayLike<number>): void {
    const turn: [number, number, number, number] = [q[0], q[1], q[2], q[3]];
    if (!Number.isFinite(time) || !turn.every(Number.isFinite)) return;
    const n = this.turnTimes.length;
    if (n > 0 && !(time > this.turnTimes[n - 1])) return;
    let before = -1;
    for (let i = n - 1; i >= 0; i -= 1) {
      if (time - this.turnTimes[i] >= TURN_SPAN_MS) {
        before = i;
        break;
      }
    }
    if (before >= 0 && time - this.turnTimes[before] <= TURN_LONGEST_GAP_MS) {
      const was = this.turns[before];
      const dot = Math.min(1, Math.abs(was[0] * turn[0] + was[1] * turn[1] + was[2] * turn[2] + was[3] * turn[3]));
      const angle = 2 * Math.acos(dot);
      this.add(time, (angle * 180) / Math.PI / ((time - this.turnTimes[before]) / 1000));
    }
    this.turnTimes.push(time);
    this.turns.push(turn);
    while (this.turnTimes.length > 0 && this.turnTimes[0] < time - TURN_LONGEST_GAP_MS) {
      this.turnTimes.shift();
      this.turns.shift();
    }
  }

  /**
   * The rate the phone has kept to over the last `TURN_HELD_MS`, in degrees a
   * second: the least of the readings in that time and of the one before it.
   * Null where no reading has come for a moment, or the readings do not yet
   * reach that far back.
   */
  held(now: number = performance.now()): number | null {
    const n = this.times.length;
    if (n === 0 || now - this.times[n - 1] > TURN_FRESH_MS) return null;
    let least = Infinity;
    for (let i = n - 1; i >= 0; i -= 1) {
      least = Math.min(least, this.rates[i]);
      if (this.times[i] <= now - TURN_HELD_MS) return least;
    }
    return null;
  }

  /** Forget every reading. */
  reset(): void {
    this.times.length = 0;
    this.rates.length = 0;
    this.turnTimes.length = 0;
    this.turns.length = 0;
  }
}
