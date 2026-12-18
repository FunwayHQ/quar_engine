/**
 * A QR code of known width set against the session's distances: placed
 * where the lines of sight through its corners and middle meet, its width
 * there and the camera's distance to it against what its printed size says.
 */

import {
  CHECK_LEAST_OPENING,
  DistanceCheck,
  diagonalsMeet,
  percentile,
  seenCode,
  whereLinesMeet,
} from '../../session/distanceCheck';
import type { QrReading, SeenCode } from '../../session/distanceCheck';

type Vec3 = [number, number, number];
type Quat = [number, number, number, number];

function about(axis: Vec3, angle: number): Quat {
  const n = Math.hypot(...axis);
  const s = Math.sin(angle / 2) / n;
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)];
}

function multiply(a: Quat, b: Quat): Quat {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

const conjugate = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];

function rotate(q: Quat, v: Vec3): Vec3 {
  const p = multiply(multiply(q, [v[0], v[1], v[2], 0]), conjugate(q));
  return [p[0], p[1], p[2]];
}

/** Numbers from -1 to 1, the same every run. */
function noise(seed: number): () => number {
  let x = seed;
  return () => {
    x = (x * 1103515245 + 12345) % 2147483648;
    return (x / 2147483648) * 2 - 1;
  };
}

/** A picture held upright, 432 x 960, with a lens of 830 px. */
const LENS = { fx: 830, fy: 830, cx: 216, cy: 480 };

/**
 * A code 14 cm wide standing upright on a wall, facing +Z, its middle at
 * `MIDDLE` (true metres): its corners, the code's own top left, top right,
 * bottom right and bottom left.
 */
const WIDTH = 0.14;
const MIDDLE: Vec3 = [0.1, 0.05, -0.6];
const CORNERS: Vec3[] = [
  [MIDDLE[0] - WIDTH / 2, MIDDLE[1] + WIDTH / 2, MIDDLE[2]],
  [MIDDLE[0] + WIDTH / 2, MIDDLE[1] + WIDTH / 2, MIDDLE[2]],
  [MIDDLE[0] + WIDTH / 2, MIDDLE[1] - WIDTH / 2, MIDDLE[2]],
  [MIDDLE[0] - WIDTH / 2, MIDDLE[1] - WIDTH / 2, MIDDLE[2]],
];

/** Where a point of the world is seen by a camera at `at`, turned by `turned` (camera axes, X right, Y up, looking along -Z, to the world). */
function seenAt(at: Vec3, turned: Quat, point: Vec3): [number, number] {
  const p = rotate(conjugate(turned), [point[0] - at[0], point[1] - at[1], point[2] - at[2]]);
  return [LENS.cx + (LENS.fx * p[0]) / -p[2], LENS.cy - (LENS.fy * p[1]) / -p[2]];
}

/**
 * The camera slid sideways from `from` to `to` metres along X, 60 cm in
 * front of the wall, bobbing up and down `bob` metres, turned a little to
 * keep the code in view, in a
 * world `unitsPerMetre` times as large as the room: what the session says of
 * each picture, and what the reader makes of the code in it (corners shifted
 * by up to `jitter` pixels).
 */
function slide(unitsPerMetre: number, { steps = 30, from = -0.15, to = 0.25, bob = 0.02, jitter = 0, seed = 3, text = 'https://engine.quar.pro/', middles = false } = {}) {
  const random = noise(seed);
  const views: { picture: typeof LENS & { position: Vec3; rotation: Quat }; code: SeenCode }[] = [];
  for (let i = 0; i < steps; i += 1) {
    const x = from + ((to - from) * i) / Math.max(1, steps - 1);
    const at: Vec3 = [x, bob * Math.sin(i), 0];
    const turned = multiply(about([0, 1, 0], -0.4 * (MIDDLE[0] - x)), about([1, 0, 0], 0.03));
    const shake = (p: [number, number]): [number, number] => [p[0] + jitter * random(), p[1] + jitter * random()];
    const corners = CORNERS.map((corner) => shake(seenAt(at, turned, corner)));
    const away = Math.hypot(MIDDLE[0] - at[0], MIDDLE[1] - at[1], MIDDLE[2] - at[2]);
    views.push({
      picture: { ...LENS, position: [at[0] * unitsPerMetre, at[1] * unitsPerMetre, at[2] * unitsPerMetre], rotation: turned },
      code: {
        corners,
        // Where its middle was seen, said by the reader; else where its
        // diagonals meet, which is the same place.
        ...(middles ? { middle: seenAt(at, turned, MIDDLE) } : {}),
        widthsAway: away / WIDTH,
        px: Math.hypot(corners[1][0] - corners[0][0], corners[1][1] - corners[0][1]),
        text,
      },
    });
  }
  return views;
}

function seeAll(check: DistanceCheck, views: ReturnType<typeof slide>): void {
  for (const { picture, code } of views) check.see(picture, code);
}

describe('DistanceCheck', () => {
  it('places the code where its lines of sight meet, and measures the world\'s metre by its width and by the distance to it', () => {
    const check = new DistanceCheck();
    // A world whose distances read 6% long.
    seeAll(check, slide(1.06));
    const measure = check.measure(WIDTH);
    expect(measure.sightings).toBe(30);
    expect(measure.waitingFor).toBeNull();
    for (let i = 0; i < 3; i += 1) expect(measure.middle![i]).toBeCloseTo(MIDDLE[i] * 1.06, 6);
    for (let k = 0; k < 4; k += 1) {
      for (let i = 0; i < 3; i += 1) expect(measure.corners![k][i]).toBeCloseTo(CORNERS[k][i] * 1.06, 6);
    }
    expect(measure.width).toBeCloseTo(WIDTH * 1.06, 6);
    for (const side of measure.sides!) expect(side).toBeCloseTo(WIDTH * 1.06, 6);
    expect(measure.byWidth).toBeCloseTo(1.06, 6);
    expect(measure.byDistance).toBeCloseTo(1.06, 6);
    expect(measure.low).toBeCloseTo(1.06, 6);
    expect(measure.high).toBeCloseTo(1.06, 6);
    // Slid 40 cm, 60 cm from the wall: the lines of sight to its middle open
    // about 37 degrees.
    expect((measure.opening * 180) / Math.PI).toBeGreaterThan(30);
    expect((measure.opening * 180) / Math.PI).toBeLessThan(45);
    // About 60 cm from it, seen nearly 200 pixels across.
    expect(measure.away).toBeGreaterThan(0.58);
    expect(measure.away).toBeLessThan(0.7);
    expect(measure.px).toBeGreaterThan(160);
    expect(measure.px).toBeLessThan(200);
    expect(check.text).toBe('https://engine.quar.pro/');
  });

  it('measures within a percent from sightings half a pixel out, and says how far they spread', () => {
    const check = new DistanceCheck();
    seeAll(check, slide(0.94, { steps: 60, jitter: 0.5 }));
    const measure = check.measure(WIDTH);
    expect(measure.waitingFor).toBeNull();
    expect(Math.abs(measure.byWidth! - 0.94)).toBeLessThan(0.01);
    expect(Math.abs(measure.byDistance! - 0.94)).toBeLessThan(0.01);
    expect(measure.low!).toBeLessThan(measure.byDistance!);
    expect(measure.high!).toBeGreaterThan(measure.byDistance!);
    expect(measure.high! - measure.low!).toBeLessThan(0.03);
  });

  it('leaves out a corner misread now and then', () => {
    const check = new DistanceCheck();
    const views = slide(1, { steps: 40, jitter: 0.2 });
    // Three times the top right corner was found 12 px off.
    for (const i of [5, 17, 29]) {
      const [x, y] = views[i].code.corners[1] as [number, number];
      views[i].code = { ...views[i].code, corners: views[i].code.corners.map((c, k) => (k === 1 ? [x + 12, y - 4] : c)) };
    }
    seeAll(check, views);
    const measure = check.measure(WIDTH);
    for (let i = 0; i < 3; i += 1) expect(Math.abs(measure.corners![1][i] - CORNERS[1][i])).toBeLessThan(0.002);
    expect(Math.abs(measure.byWidth! - 1)).toBeLessThan(0.01);
  });

  it('waits for ten sightings, and for the camera to have moved about the code', () => {
    const check = new DistanceCheck();
    seeAll(check, slide(1).slice(0, 9));
    let measure = check.measure(WIDTH);
    expect(measure.waitingFor).toBe('sightings');
    expect(measure.byDistance).toBeNull();
    expect(measure.byWidth).toBeNull();
    // Its distance by its size is known from the first sighting.
    expect(measure.away).toBeGreaterThan(0.58);

    // Slid a centimetre, 60 cm off: the lines open about one degree.
    check.forget();
    seeAll(check, slide(1, { from: 0.1, to: 0.11, bob: 0, steps: 40 }));
    measure = check.measure(WIDTH);
    expect(measure.sightings).toBe(40);
    expect(measure.waitingFor).toBe('opening');
    expect(measure.opening).toBeGreaterThan(0);
    expect(measure.opening).toBeLessThan(CHECK_LEAST_OPENING);
    expect(measure.middle).toBeNull();
    expect(measure.byDistance).toBeNull();
    expect(measure.byWidth).toBeNull();

    // Then slid on: enough.
    seeAll(check, slide(1, { from: 0.11, to: 0.2, bob: 0, steps: 20 }));
    measure = check.measure(WIDTH);
    expect(measure.waitingFor).toBeNull();
    expect(measure.byDistance).toBeCloseTo(1, 6);
  });

  it('starts afresh when the world is made larger, and measures by the sightings after it alone', () => {
    const check = new DistanceCheck();
    // In the tracker's own units, then put in metres: every position 1.5
    // times as large from then on.
    seeAll(check, slide(1, { steps: 20 }));
    expect(check.measure(WIDTH).byDistance).toBeCloseTo(1, 6);
    check.rescaled();
    expect(check.sightings).toBe(0);
    // What the code says is kept.
    expect(check.text).toBe('https://engine.quar.pro/');
    seeAll(check, slide(1.5, { steps: 5, from: 0.25, to: 0.2 }));
    expect(check.measure(WIDTH).waitingFor).toBe('sightings');
    seeAll(check, slide(1.5, { steps: 15, from: 0.2, to: -0.1 }));
    const measure = check.measure(WIDTH);
    expect(measure.sightings).toBe(20);
    expect(measure.byDistance).toBeCloseTo(1.5, 6);
    expect(measure.byWidth).toBeCloseTo(1.5, 6);
    // Had the sightings before been kept, they would have pulled it apart.
    const mixed = new DistanceCheck();
    seeAll(mixed, slide(1, { steps: 20 }));
    seeAll(mixed, slide(1.5, { steps: 20, from: 0.25, to: -0.1 }));
    expect(Math.abs(mixed.measure(WIDTH).byWidth! - 1.5)).toBeGreaterThan(0.05);
  });

  it('measures by the distance while a corner has been seen in too few pictures, and by the width once it has', () => {
    /** Thirty pictures, the top right corner seen in six of them. */
    const fewer = (middles: boolean) => slide(1.02, { steps: 30, middles }).map((view, i) => (i % 5 === 0 ? view : {
      ...view,
      code: { ...view.code, corners: view.code.corners.map((corner, k) => (k === 1 ? null : corner)) },
    }));
    const check = new DistanceCheck();
    seeAll(check, fewer(false));
    // Its middle is where the diagonals meet, so only the six pictures with
    // all four corners give it...
    expect(check.measure(WIDTH).waitingFor).toBe('sightings');
    // ...unless the reader says where its middle was seen.
    check.forget();
    seeAll(check, fewer(true));
    let measure = check.measure(WIDTH);
    expect(measure.waitingFor).toBeNull();
    expect(measure.byDistance).toBeCloseTo(1.02, 6);
    expect(measure.corners).toBeNull();
    expect(measure.width).toBeNull();
    expect(measure.byWidth).toBeNull();
    // Seen in ten pictures more, it is placed.
    seeAll(check, slide(1.02, { steps: 10, from: 0.2, to: -0.1 }));
    measure = check.measure(WIDTH);
    expect(measure.byWidth).toBeCloseTo(1.02, 6);
    expect(measure.byDistance).toBeCloseTo(1.02, 6);
  });

  it('begins afresh for another code, and forgets everything for a new world', () => {
    const check = new DistanceCheck();
    seeAll(check, slide(1, { steps: 12 }));
    expect(check.sightings).toBe(12);
    seeAll(check, slide(1, { steps: 3, text: 'Another code' }));
    expect(check.sightings).toBe(3);
    expect(check.text).toBe('Another code');
    check.forget();
    expect(check.sightings).toBe(0);
    expect(check.text).toBeNull();
  });

  it('keeps the latest sightings only', () => {
    const check = new DistanceCheck({ most: 25 });
    seeAll(check, slide(1, { steps: 40 }));
    expect(check.sightings).toBe(25);
    expect(check.measure(WIDTH).byDistance).toBeCloseTo(1, 6);
  });
});

describe('seenCode', () => {
  const reading: QrReading = {
    corner_tl_x: 100, corner_tl_y: 100,
    corner_tr_x: 200, corner_tr_y: 102,
    corner_br_x: 198, corner_br_y: 205,
    corner_bl_x: 101, corner_bl_y: 199,
    size_pixels: 101,
    pose_tx: 0.03, pose_ty: -0.04, pose_tz: 0.6,
    has_pose: true, decoded: true, tilt_measured: true,
    text: 'https://engine.quar.pro/',
  };

  it('takes the reader\'s corners and its distance, in widths of the code', () => {
    const seen = seenCode(reading, 0.14)!;
    expect(seen.corners).toEqual([[100, 100], [200, 102], [198, 205], [101, 199]]);
    expect(seen.middle).toEqual(diagonalsMeet(seen.corners as [number, number][]));
    expect(seen.widthsAway).toBeCloseTo(Math.hypot(0.03, 0.04, 0.6) / 0.14, 9);
    expect(seen.px).toBe(101);
    expect(seen.text).toBe('https://engine.quar.pro/');
    expect(seenCode(reading)!.widthsAway).toBeCloseTo(Math.hypot(0.03, 0.04, 0.6), 9);
  });

  it('leaves out a code that did not read, whose tilt was not measured, or without a pose', () => {
    expect(seenCode({ ...reading, decoded: false })).toBeNull();
    expect(seenCode({ ...reading, tilt_measured: false })).toBeNull();
    expect(seenCode({ ...reading, has_pose: false })).toBeNull();
  });
});

describe('whereLinesMeet', () => {
  it('finds the point lines of sight pass through, leaving out one that misses it', () => {
    const point: Vec3 = [0.3, -0.2, -1.5];
    const lines = [-0.2, -0.1, 0, 0.1, 0.2, 0.3].map((x) => {
      const from: Vec3 = [x, 0, 0];
      const way = [point[0] - x, point[1], point[2]];
      const n = Math.hypot(...way);
      return { from, along: way.map((v) => v / n) as Vec3 };
    });
    // One that passes 10 cm off.
    const off = [point[0] + 0.1 - 0.05, point[1], point[2]];
    const n = Math.hypot(off[0] - 0.05, off[1], off[2]);
    lines.push({ from: [0.05, 0, 0], along: [(off[0] - 0.05) / n, off[1] / n, off[2] / n] });
    const met = whereLinesMeet(lines)!;
    expect(met.kept).toBe(6);
    for (let i = 0; i < 3; i += 1) expect(met.point[i]).toBeCloseTo(point[i], 9);
    // From 50 cm apart, 1.5 m off: about 19 degrees.
    expect((met.opening * 180) / Math.PI).toBeGreaterThan(17);
    expect((met.opening * 180) / Math.PI).toBeLessThan(21);
  });

  it('says nothing of lines that are all one', () => {
    expect(whereLinesMeet([{ from: [0, 0, 0], along: [0, 0, -1] }, { from: [0, 0, 1], along: [0, 0, -1] }])).toBeNull();
  });
});

describe('percentile', () => {
  it('takes the value as the replay does', () => {
    const values = [5, 1, 4, 2, 3, 6, 9, 8, 7, 10];
    expect(percentile(values, 0.5)).toBe(6);
    expect(percentile(values, 0.1)).toBe(2);
    expect(percentile(values, 0.9)).toBe(10);
    expect(percentile([], 0.5)).toBeNaN();
  });
});
