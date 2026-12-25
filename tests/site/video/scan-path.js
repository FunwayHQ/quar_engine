/**
 * The walk of Roundkeep's video: where the phone is at each moment, for the
 * room it is drawn in (`scan-room.html`), the sensors made up with it and the
 * script that films it (`shots-scan.mjs`). Some seconds of aiming at the thing's
 * foot, then once round it at half height, once from high up, looking down on
 * it, and once from low down, nearly level with it.
 */
/** Pictures a second of the walk's own time, how long the aiming and one round last, and all of it (some moments more than are needed). */
export const RATE = 20;
export const AIMING = 7;
export const ROUND = 29;
export const SECONDS = AIMING + 3 * ROUND + 1;
/** How high the table's top is, in metres. */
export const TOP = 0.46;

const TAU = Math.PI * 2;
const DEG = 180 / Math.PI;
const soft = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

export function view(t) {
  const walked = Math.max(0, t - AIMING);
  // (It gets under way over a second and a half.)
  const on = walked < 1.5 ? (walked * walked) / 3 : walked - 0.75;
  const round = 0.62 + (on / ROUND) * TAU;
  const step = Math.min(1, walked);
  const still = 1 - step;
  const near = Math.max(0, 1 - t / 2.2);
  // From one height to the next in the last and the first moments of a round.
  const [up, down] = [soft((walked - ROUND + 2) / 4), soft((walked - 2 * ROUND + 2.5) / 5)];
  const rise = (34 + 25 * up - 46 * down + 2.4 * Math.sin(round * 1.5)) / DEG + 0.1 * near;
  const off = 0.7 + 0.3 * near * near + 0.02 * Math.sin(round * 2 + 0.4) + step * 0.006 * Math.sin(TAU * 0.9 * t) - 0.03 * up;
  const far = off * Math.cos(rise);
  const high = TOP + off * Math.sin(rise) + step * 0.008 * Math.sin(TAU * 1.8 * t) + still * 0.01 * Math.sin(TAU * 0.31 * t);
  const side = round + still * (0.12 * Math.sin(TAU * 0.2 * t) + 0.3 * near);
  return {
    position: [far * Math.sin(side), high, far * Math.cos(side)],
    target: [0.012 * Math.sin(round * 3), TOP + 0.07 + 0.006 * Math.sin(TAU * 0.23 * t), 0.012 * Math.cos(round * 2)],
  };
}

/**
 * A person walks from stop to stop: the walk's own time after `t` seconds,
 * its speed smooth and nearly nothing for a third of each 1.7 seconds.
 */
const F = (a) => (0.65 / 1.5 / 3.7) * (1.5 * a - 2 * Math.sin(a) + Math.sin(2 * a) / 4);
export const walkTime = (t) => (t < AIMING ? t : AIMING + F(2.12 + 3.7 * (t - AIMING)) - F(2.12));
