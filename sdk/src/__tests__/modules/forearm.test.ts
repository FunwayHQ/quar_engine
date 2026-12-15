/**
 * The forearm seen in the picture: where an average arm would be seen
 * behind a hand's wrist, how wide the arm in a picture is against it, and
 * the readings weighed from look to look.
 *
 * The pictures are drawn (`drawnArm.ts`). The module was also tried on a
 * phone's video of a hand (2026-12-15, on this machine only): see the
 * changelog.
 */

import * as THREE from 'three';
import { FOREARM_RADII, ForearmGauge, forearmLines, measureForearm, skinColour, type ForearmLine, type Pixels } from '../../modules/hands/forearm';
import { PALM_SHAPE, type Lens, type Vec3 } from '../../modules/hands/geometry';
import { armAlong, drawArm, grain, type Colour } from './drawnArm';

const LENS: Lens = { width: 640, height: 480, fx: 500, fy: 500, cx: 320, cy: 240 };

/**
 * A right hand's wrist and four knuckles (enough for its axes), its palm to
 * the camera and its fingers up, turned by `turn` about its own length, at
 * `at` (camera axes: x right, y down, z ahead). The points of a hand of 21,
 * the rest at the wrist.
 */
function palmAt(at: Vec3, turn = 0): number[] {
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn);
  // PALM_SHAPE is in the hand's axes: x towards the thumb, y along the hand, z out of the palm; the camera's y is down and z away.
  const palm = PALM_SHAPE.map(([x, y, z]) => new THREE.Vector3(x, -y, -z).applyQuaternion(q));
  const points = new Array(21).fill(palm[0]);
  [5, 9, 13, 17].forEach((index, k) => (points[index] = palm[k + 1]));
  return points.flatMap((p: THREE.Vector3) => [p.x + at[0], p.y + at[1], p.z + at[2]]);
}

function seen(points: number[], i: number): [number, number] {
  return [LENS.cx + (LENS.fx * points[i * 3]) / points[i * 3 + 2], LENS.cy + (LENS.fy * points[i * 3 + 1]) / points[i * 3 + 2]];
}

/** Where the palm's colour is taken from (as the hands module takes it), and a disc of skin about the hand. */
function handDisc(points: number[]): { centre: [number, number]; radius: number; palm: [number, number]; palmRadius: number } {
  const wrist = seen(points, 0);
  const knuckle = seen(points, 9);
  const length = Math.hypot(knuckle[0] - wrist[0], knuckle[1] - wrist[1]);
  const palm: [number, number] = [wrist[0] + (knuckle[0] - wrist[0]) * 0.4, wrist[1] + (knuckle[1] - wrist[1]) * 0.4];
  return { centre: [(wrist[0] + knuckle[0]) / 2, (wrist[1] + knuckle[1]) / 2], radius: 0.6 * length, palm, palmRadius: 0.075 * length };
}

function measured(pixels: Pixels, lines: ForearmLine[], points: number[]) {
  const disc = handDisc(points);
  const skin = skinColour(pixels, disc.palm, disc.palmRadius);
  if (!skin) throw new Error('No skin');
  return measureForearm(pixels, lines, skin);
}

describe('where an average forearm would be seen', () => {
  it('lies behind the wrist, along the hand, as wide as an average arm at that distance', () => {
    const points = palmAt([0.02, -0.05, 0.4]);
    const lines = forearmLines(points, LENS, 'right');
    if (!lines) throw new Error('no lines');
    expect(lines.map((line) => line.at)).toEqual([0.015, 0.02, 0.025, 0.03, 0.035, 0.04, 0.045].map((at) => expect.closeTo(at, 9)));
    const wrist = seen(points, 0);
    for (const line of lines) {
      // Straight below the wrist in the picture (the fingers are up), the arm running down.
      expect(line.centre[0]).toBeCloseTo(wrist[0], 6);
      expect(line.centre[1]).toBeCloseTo(wrist[1] + (LENS.fy * line.at) / points[2], 6);
      expect(line.along[1]).toBeCloseTo(1, 6);
      expect(Math.abs(line.across[0])).toBeCloseTo(1, 4);
      // Seen across its width, a little narrower for the line of sight slanting through it.
      expect(line.half / ((LENS.fx * FOREARM_RADII[0]) / points[2])).toBeGreaterThan(0.995);
      expect(line.half / ((LENS.fx * FOREARM_RADII[0]) / points[2])).toBeLessThan(1.005);
    }
  });

  it('is as wide as the arm is thick where it is seen from the side', () => {
    const points = palmAt([0, 0, 0.4], Math.PI / 2);
    const lines = forearmLines(points, LENS, 'right');
    if (!lines) throw new Error('no lines');
    expect(lines).toHaveLength(7);
    for (const line of lines) {
      const depth = points[2];
      expect(line.half / ((LENS.fx * FOREARM_RADII[1]) / depth)).toBeGreaterThan(0.97);
      expect(line.half / ((LENS.fx * FOREARM_RADII[1]) / depth)).toBeLessThan(1.03);
    }
    // Twice as wide an arm is seen twice as wide.
    const wider = forearmLines(points, LENS, 'right', [FOREARM_RADII[0] * 2, FOREARM_RADII[1] * 2]) as ForearmLine[];
    expect(wider[3].half / lines[3].half).toBeCloseTo(2, 6);
  });

  it('says nothing of an arm behind the camera, or of a hand whose axes cannot be told', () => {
    expect(forearmLines(palmAt([0, 0, -0.4]), LENS, 'right')).toEqual([]);
    expect(forearmLines(new Array(63).fill(0.1), LENS, 'right')).toBeNull();
  });
});

describe('how wide the forearm is seen', () => {
  const points = palmAt([0.01, -0.06, 0.42]);
  const lines = forearmLines(points, LENS, 'right') as ForearmLine[];
  const disc = handDisc(points);
  const hand = { centre: disc.centre, radius: disc.radius };

  it('is the arm\'s width against an average arm\'s, on a plain background', () => {
    for (const ratio of [0.75, 1, 1.3, 1.6]) {
      const reading = measured(drawArm(640, 480, armAlong(lines, ratio, { hand })), lines, points);
      expect(reading).not.toBeNull();
      expect(reading?.ratio).toBeCloseTo(ratio, 1);
      expect(Math.abs((reading?.ratio as number) / ratio - 1)).toBeLessThan(0.04);
      expect(reading?.lines).toEqual([7, 7]);
    }
  });

  it('is found where the arm is not quite where an average one would be, or not quite along it', () => {
    const first = lines[0];
    const shifted = { ...armAlong(lines, 1.25, { hand }), centre: [first.centre[0] + 0.3 * first.half, first.centre[1]] as [number, number] };
    const reading = measured(drawArm(640, 480, shifted), lines, points);
    expect(reading).not.toBeNull();
    expect(Math.abs((reading?.ratio as number) / 1.25 - 1)).toBeLessThan(0.04);
    // The arm's middle 0.3 of a half-width to one side: one edge further out, the other nearer.
    expect(Math.abs((reading?.edges[1] as number) - (reading?.edges[0] as number))).toBeGreaterThan(0.5);
    const angle = (6 * Math.PI) / 180;
    const turned = { ...armAlong(lines, 1.25, { hand }), along: [Math.sin(angle), Math.cos(angle)] as [number, number] };
    const slanted = measured(drawArm(640, 480, turned), lines, points);
    // Across the lines, a slanting arm is wider by 1 / cos(angle).
    expect(Math.abs((slanted?.ratio as number) / (1.25 / Math.cos(angle)) - 1)).toBeLessThan(0.05);
  });

  it('is found on a background with a grain, or striped, or as warm as skin', () => {
    const backgrounds: Array<[string, (x: number, y: number) => Colour]> = [
      ['grain', (x, y) => [70 + 60 * grain(x, y), 80 + 60 * grain(y, x), 95 + 50 * grain(x + 3, y)]],
      ['stripes across the arm', (_x, y) => (Math.floor(y / 9) % 2 ? [60, 66, 80] : [150, 156, 170])],
      ['a wooden floor', (x, y) => [150 + 30 * grain(x, y >> 3), 96 + 20 * grain(x, y >> 3), 58 + 12 * grain(x, y >> 3)]],
      ['a white wall', () => [236, 236, 230]],
    ];
    for (const [name, background] of backgrounds) {
      const reading = measured(drawArm(640, 480, armAlong(lines, 1.3, { hand, background })), lines, points);
      if (!reading) throw new Error(`not found on ${name}`);
      expect(Math.abs(reading.ratio / 1.3 - 1)).toBeLessThan(0.05);
    }
  });

  it('is not a sleeve, nor the background where no arm is', () => {
    const sleeve = { from: -lines[0].half, colour: [38, 40, 48] as Colour, wider: 1.4 };
    expect(measured(drawArm(640, 480, armAlong(lines, 1.2, { hand, sleeve })), lines, points)).toBeNull();
    // A light sleeve, close to the background: still not skin.
    const pale = { from: -lines[0].half, colour: [170, 176, 190] as Colour, wider: 1.5 };
    expect(measured(drawArm(640, 480, armAlong(lines, 1.2, { hand, sleeve: pale })), lines, points)).toBeNull();
    // The hand alone, its arm out of the picture.
    const noArm = { ...armAlong(lines, 1.2, { hand }), from: 1e6 };
    expect(measured(drawArm(640, 480, noArm), lines, points)).toBeNull();
  });

  it('needs both of the arm\'s edges: not one, the other out of the picture', () => {
    const nearEdge = lines[0].half * 0.4;
    const moved = lines.map((line) => ({ ...line, centre: [line.centre[0] - lines[0].centre[0] + nearEdge, line.centre[1]] as [number, number] }));
    const pixels = drawArm(640, 480, armAlong(moved, 1.2));
    const skin = skinColour(pixels, [nearEdge + 5, moved[3].centre[1]], 4);
    if (!skin) throw new Error('No skin');
    expect(measureForearm(pixels, moved, skin)).toBeNull();
  });
});

describe('the forearm weighed from look to look', () => {
  it('is an average arm until readings agree, then theirs, and then follows them', () => {
    const gauge = new ForearmGauge();
    expect(gauge.forearm(0)).toEqual({ radii: [...FOREARM_RADII], measured: false });
    expect(gauge.due(0)).toBe(true);
    gauge.note(1.3, 0);
    expect(gauge.due(150)).toBe(false);
    expect(gauge.due(200)).toBe(true);
    gauge.note(null, 200);
    gauge.note(1.34, 400);
    expect(gauge.forearm(400).measured).toBe(false);
    // Three readings within an eighth of their middle.
    gauge.note(1.27, 600);
    const first = gauge.forearm(600);
    expect(first.measured).toBe(true);
    expect(first.radii[0]).toBeCloseTo(FOREARM_RADII[0] * 1.3, 9);
    expect(first.radii[1]).toBeCloseTo(FOREARM_RADII[1] * 1.3, 9);
    // One reading far off changes nothing.
    gauge.note(1.75, 800);
    expect(gauge.settled).toBeCloseTo(1.3, 9);
    // Readings of another width, once they are most of the last two seconds', are eased towards.
    let shown = 1.3;
    for (let t = 1000; t <= 1800; t += 200) {
      gauge.note(1.1, t);
      shown = gauge.forearm(t).radii[0] / FOREARM_RADII[0];
    }
    expect(gauge.settled).toBeCloseTo(1.1, 9);
    expect(shown).toBeLessThan(1.25);
    expect(shown).toBeGreaterThan(1.15);
    expect(gauge.forearm(5000).radii[0] / FOREARM_RADII[0]).toBeCloseTo(1.1, 3);
    // The arm out of sight for a while: the width stays.
    for (let t = 5200; t <= 9000; t += 200) gauge.note(null, t);
    expect(gauge.forearm(9000)).toEqual({ radii: [expect.closeTo(FOREARM_RADII[0] * 1.1, 3), expect.closeTo(FOREARM_RADII[1] * 1.1, 3)], measured: true });
  });

  it('starts from what was measured lately on the same side', () => {
    const gauge = new ForearmGauge(1.2);
    expect(gauge.forearm(0)).toEqual({ radii: [expect.closeTo(FOREARM_RADII[0] * 1.2, 9), expect.closeTo(FOREARM_RADII[1] * 1.2, 9)], measured: true });
  });
});
