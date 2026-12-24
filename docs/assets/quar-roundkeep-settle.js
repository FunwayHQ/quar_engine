/**
 * Roundkeep: the solver's room laid back on the engine's.
 *
 * The engine says where the camera was for every picture, to about a
 * centimetre. The trainer's own solver (structure from motion) begins there
 * and works out the lens and the last pixels of every place from the pictures
 * themselves; but its room has any size and may lie at any slant. Here it is
 * laid back, upright and in the engine's units: turned by the mean of what the
 * cameras say, then sized and moved until their places meet.
 *
 * Cameras are world to camera, `{ R, t }`, R by rows.
 */

const transposed = (R) => [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]];
const times = (A, B) => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c]));
const turnedBy = (R, v) => [0, 1, 2].map((r) => R[r * 3] * v[0] + R[r * 3 + 1] * v[1] + R[r * 3 + 2] * v[2]);
const mean = (list) => [0, 1, 2].map((k) => list.reduce((sum, v) => sum + v[k], 0) / list.length);

/** Where a camera is. */
export const eyeOf = ({ R, t }) => turnedBy(transposed(R), t).map((v) => -v);

/** The turn nearest to a matrix: Newton's way to its orthogonal part. */
function turnNearest(M) {
  let A = M;
  for (let k = 0; k < 30; k += 1) {
    const [a, b, c, d, e, f, g, h, i] = A;
    const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
    // Its inverse, transposed.
    const back = [e * i - f * h, f * g - d * i, d * h - e * g, c * h - b * i, a * i - c * g, b * g - a * h, b * f - c * e, c * d - a * f, a * e - b * d];
    A = A.map((v, j) => (v + back[j] / det) / 2);
  }
  return A;
}

/**
 * `recon` (the solver's; changed in place) laid on `given`, the engine's
 * cameras by picture. Says how far its places then lie from the engine's (`off`
 * in the middle, `most`), in the engine's units, and for how many `cameras`.
 */
export function settle(recon, given) {
  const pairs = recon.cams.map((cam) => [cam, given[cam.imgIdx]]).filter(([, theirs]) => theirs);
  const n = pairs.length;
  const turns = pairs.map(([cam, theirs]) => times(transposed(theirs.R), cam.R));
  const turn = turnNearest(turns.reduce((sum, m) => sum.map((v, i) => v + m[i])).map((v) => v / n));
  const from = pairs.map(([cam]) => turnedBy(turn, eyeOf(cam)));
  const to = pairs.map(([, theirs]) => eyeOf(theirs));
  const a = mean(from);
  const b = mean(to);
  let both = 0;
  let own = 0;
  from.forEach((v, i) => {
    for (let k = 0; k < 3; k += 1) {
      both += (v[k] - a[k]) * (to[i][k] - b[k]);
      own += (v[k] - a[k]) ** 2;
    }
  });
  const size = both / own;
  const move = b.map((v, k) => v - size * a[k]);
  const off = from.map((v, i) => Math.hypot(...v.map((x, k) => x * size + move[k] - to[i][k]))).sort((x, y) => x - y);
  for (const cam of recon.cams) {
    const R = times(cam.R, transposed(turn));
    const moved = turnedBy(R, move);
    cam.t = cam.t.map((v, k) => v * size - moved[k]);
    cam.R = R;
  }
  for (const point of recon.points) point.X = turnedBy(turn, point.X).map((v, k) => v * size + move[k]);
  return { size, off: off[n >> 1], most: off.at(-1), cameras: n };
}

/** So many pictures have to say the same of the lens before it is taken to be the phone's, */
const LENS_BY = 20;

/** and no phone's camera sees more or less along the longer side of its picture than this (degrees). */
const LENSES = [50, 85];

/**
 * What the phone's camera sees along the longer side of its picture, in
 * degrees, by a scan that was settled: the lens the solver found (`f`, pixels
 * of a picture `longer` pixels long) for `placed` of `count` pictures. The
 * tracker assumes 70 until it is told, and with a lens two or three degrees
 * off a walk all the way round drifts more (after one round in a made-up room
 * 3.0 cm in place of 2.0 on one cloth, 2.9 in place of 2.6 on another). Null
 * where the scan does not say it well enough.
 */
export function lensSeen({ f, longer, placed, count }) {
  const degrees = (2 * Math.atan(longer / 2 / f) * 180) / Math.PI;
  return placed >= LENS_BY && placed >= 0.9 * count && degrees > LENSES[0] && degrees < LENSES[1] ? Math.round(degrees * 10) / 10 : null;
}

/** Pictures from within so many degrees round the thing are held against each other. */
const TOGETHER = Math.cos((70 * Math.PI) / 180);

/**
 * Which pictures the solver holds against each other: each with the sixteen
 * taken nearest to it, and with every third of the rest from a side less than
 * 70 degrees away. Where the camera was is known, so not all of them need be:
 * for 75 pictures that is half as many pairs, and the same places.
 */
export function picturePairs(cameras) {
  const eyes = cameras.map(eyeOf);
  const ways = eyes.map((eye) => {
    const far = Math.hypot(...eye);
    return eye.map((v) => v / far);
  });
  const pairs = new Map();
  eyes.forEach((eye, i) => {
    eyes
      .map((other, j) => ({
        j,
        off: Math.hypot(...eye.map((v, k) => v - other[k])),
        along: ways[i].reduce((sum, v, k) => sum + v * ways[j][k], 0),
      }))
      .filter(({ j }) => j !== i)
      .sort((x, y) => x.off - y.off)
      .filter(({ along }, k) => k < 16 || (k % 3 === 0 && along > TOGETHER))
      .forEach(({ j }) => pairs.set(Math.min(i, j) * 1000 + Math.max(i, j), [Math.min(i, j), Math.max(i, j)]));
  });
  return [...pairs.values()].sort((x, y) => x[0] - y[0] || x[1] - y[1]);
}
