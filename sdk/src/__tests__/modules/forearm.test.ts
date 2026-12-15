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
import {
  ArmFollower,
  armInHand,
  bendOf,
  findForearm,
  FOREARM_RADII,
  forearmFrom,
  ForearmGauge,
  forearmLines,
  measureEvery,
  measureForearm,
  skinColour,
  straightArm,
  type ForearmLine,
  type Pixels,
} from '../../modules/hands/forearm';
import { handAxes, PALM_SHAPE, turn, type Lens, type Quat, type Vec3 } from '../../modules/hands/geometry';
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

describe('where the forearm runs', () => {
  const points = palmAt([0.01, -0.06, 0.42]);
  const handTurn = handAxes(points, 'right') as Quat;
  const wrist: Vec3 = [points[0], points[1], points[2]];
  const straight = straightArm(wrist, handTurn);
  const lines = forearmLines(points, LENS, 'right') as ForearmLine[];
  const disc = handDisc(points);
  const hand = { centre: disc.centre, radius: disc.radius };
  const wristSeen = seen(points, 0);
  const half = lines[0].half;
  const skinOf = (pixels: Pixels) => {
    const skin = skinColour(pixels, disc.palm, disc.palmRadius);
    if (!skin) throw new Error('No skin');
    return skin;
  };
  const project = (p: Vec3): [number, number] => [LENS.cx + (LENS.fx * p[0]) / p[2], LENS.cy + (LENS.fy * p[1]) / p[2]];
  const degrees = (radians: number) => (radians * 180) / Math.PI;

  /** An arm 1.2 times as wide as an average one, turned `angle` degrees in the picture from straight on, its middle `offset` half-widths to one side of the wrist. */
  function bent(angle: number, offset: number, background?: (x: number, y: number) => Colour) {
    const a = (angle * Math.PI) / 180;
    const along: [number, number] = [Math.sin(a), Math.cos(a)];
    const across: [number, number] = [along[1], -along[0]];
    const centre: [number, number] = [wristSeen[0] + across[0] * offset * half, wristSeen[1] + across[1] * offset * half];
    return { arm: { centre, along, half: 1.2 * half, from: 0, hand, background }, along, centre };
  }

  it('is found turned in the picture, and to one side of the wrist, and measured across its own width', () => {
    for (const angle of [0, 20, -20, 40, -40]) {
      for (const offset of [0, 0.6, -0.6]) {
        const { arm, along, centre } = bent(angle, offset);
        const pixels = drawArm(640, 480, arm);
        const found = findForearm(pixels, LENS, straight, skinOf(pixels));
        if (!found) throw new Error(`not found at ${angle} degrees, ${offset} to the side`);
        // Its line as seen runs along the drawn arm's middle.
        const from = project(found.axis.origin);
        const to = project([found.axis.origin[0] + found.axis.direction[0] * 0.03, found.axis.origin[1] + found.axis.direction[1] * 0.03, found.axis.origin[2] + found.axis.direction[2] * 0.03]);
        const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
        const seenAlong = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
        expect(degrees(Math.acos(Math.min(1, seenAlong[0] * along[0] + seenAlong[1] * along[1])))).toBeLessThan(2);
        const off = (from[0] - centre[0]) * along[1] - (from[1] - centre[1]) * along[0];
        expect(Math.abs(off) / half).toBeLessThan(0.1);
        // Bent from the hand's length as far as it is turned in the picture (the hand faces the camera).
        expect(Math.abs(degrees(Math.acos(Math.min(1, found.axis.direction[0] * straight.direction[0] + found.axis.direction[1] * straight.direction[1] + found.axis.direction[2] * straight.direction[2]))) - Math.abs(angle))).toBeLessThan(3);
        // As wide as it is drawn, measured square to it.
        expect(Math.abs(found.ratio / 1.2 - 1)).toBeLessThan(0.05);
        // Its cross-section turned with it: still square to it.
        expect(Math.abs(found.axis.x[0] * found.axis.direction[0] + found.axis.x[1] * found.axis.direction[1] + found.axis.x[2] * found.axis.direction[2])).toBeLessThan(1e-9);
        expect(Math.abs(found.axis.z[0] * found.axis.direction[0] + found.axis.z[1] * found.axis.direction[1] + found.axis.z[2] * found.axis.direction[2])).toBeLessThan(1e-9);
      }
    }
  });

  it('is found on a background with a grain', () => {
    const background = (x: number, y: number): Colour => [70 + 60 * grain(x, y), 80 + 60 * grain(y, x), 95 + 50 * grain(x + 3, y)];
    for (const [angle, offset] of [[30, 0.5], [-25, -0.4]]) {
      const { arm, along } = bent(angle, offset, background);
      const pixels = drawArm(640, 480, arm);
      const found = findForearm(pixels, LENS, straight, skinOf(pixels));
      if (!found) throw new Error(`not found at ${angle} degrees`);
      const from = project(found.axis.origin);
      const to = project(found.axis.origin.map((v, i) => v + found.axis.direction[i] * 0.03) as Vec3);
      const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
      expect(degrees(Math.acos(Math.min(1, ((to[0] - from[0]) * along[0] + (to[1] - from[1]) * along[1]) / length)))).toBeLessThan(3);
      expect(Math.abs(found.ratio / 1.2 - 1)).toBeLessThan(0.06);
    }
  });

  it('is not found in a sleeve, nor where no arm is', () => {
    const { arm } = bent(25, 0.3);
    const sleeved = drawArm(640, 480, { ...arm, sleeve: { from: 0, colour: [38, 40, 48], wider: 1.4 } });
    expect(findForearm(sleeved, LENS, straight, skinOf(sleeved))).toBeNull();
    const none = drawArm(640, 480, { ...arm, from: 1e6 });
    expect(findForearm(none, LENS, straight, skinOf(none))).toBeNull();
  });
});

describe('the arm\'s line in the hand\'s axes', () => {
  const handTurn = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3, -0.5, 0.8)).toArray() as Quat;
  const wrist: Vec3 = [0.05, -0.02, 0.4];

  it('is straight on from the hand where the arm runs so', () => {
    const line = armInHand(straightArm(wrist, handTurn), wrist, handTurn);
    expect(line.offset.map((v) => Math.abs(v)).every((v) => v < 1e-12)).toBe(true);
    expect(line.along[0]).toBeCloseTo(0, 12);
    expect(line.along[1]).toBeCloseTo(-1, 12);
    expect(line.along[2]).toBeCloseTo(0, 12);
  });

  it('turns the hand\'s axes the least way onto the arm', () => {
    expect(bendOf([0, -1, 0])).toEqual([0, 0, 0, 1]);
    for (const along of [[0.3, -0.9, 0.1], [-0.5, -0.5, 0.4], [0, -0.2, 0.9]] as Vec3[]) {
      const length = Math.hypot(...along);
      const u = along.map((v) => v / length);
      const q = bendOf(along);
      const turned = turn(q, [0, -1, 0]);
      for (let i = 0; i < 3; i += 1) expect(turned[i]).toBeCloseTo(u[i], 12);
      // About an axis square to both: the hand's y is turned no more than it must be.
      const angle = 2 * Math.acos(Math.min(1, Math.abs(q[3])));
      expect(angle).toBeCloseTo(Math.acos(-u[1]), 12);
    }
  });

  it('gives the forearm its place and turn in the world', () => {
    const width = { radii: [0.03, 0.022] as [number, number], measured: true };
    const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.2, 0.9, 0.1)).toArray() as Quat;
    const at: Vec3 = [1, 2, 3];
    // Straight on: the wrist, and the hand's own axes.
    expect(forearmFrom(width, null, at, rotation)).toEqual({ radii: [0.03, 0.022], measured: true, position: [1, 2, 3], rotation, seen: false });
    const line = { offset: [0.01, 0, -0.005] as Vec3, along: [0.5, -0.86, 0] as Vec3, seen: true };
    const forearm = forearmFrom(width, line, at, rotation);
    const offset = turn(rotation, line.offset);
    for (let i = 0; i < 3; i += 1) expect(forearm.position[i]).toBeCloseTo(at[i] + offset[i], 12);
    // The arm's -y runs along the arm, as the line says, turned into the world.
    const along = turn(forearm.rotation, [0, -1, 0]);
    const length = Math.hypot(...line.along);
    const want = turn(rotation, line.along.map((v) => v / length) as Vec3);
    for (let i = 0; i < 3; i += 1) expect(along[i]).toBeCloseTo(want[i], 12);
    expect(forearm.seen).toBe(true);
  });
});

describe('the arm\'s line followed from look to look', () => {
  const line = (degrees: number, offset = 0) => {
    const a = (degrees * Math.PI) / 180;
    return { offset: [offset, 0, 0] as Vec3, along: [Math.sin(a), -Math.cos(a), 0] as Vec3 };
  };
  const angleOf = (along: Vec3) => (Math.atan2(along[0], -along[1]) * 180) / Math.PI;

  it('is straight on until the arm is seen twice alike, then follows it by halves, going over to each reading in a quarter of a second', () => {
    const arm = new ArmFollower();
    expect(arm.line(0)).toBeNull();
    expect(arm.due(0)).toBe(true);
    arm.note(null, 0);
    expect(arm.due(100)).toBe(false);
    expect(arm.due(200)).toBe(true);
    expect(arm.line(200)).toBeNull();
    // One reading alone is not believed: anything that looks like an arm once could give it.
    arm.note(line(20, 0.01), 200);
    expect(arm.line(200)).toBeNull();
    arm.note(line(22, 0.01), 400);
    // Believed now: the two together, gone over to from straight on.
    const setting = arm.line(400);
    expect(setting?.seen).toBe(true);
    expect(angleOf(setting?.along as Vec3)).toBeCloseTo(0, 9);
    expect(angleOf(arm.line(525)?.along as Vec3)).toBeCloseTo(10.5, 9);
    expect(arm.line(525)?.offset[0]).toBeCloseTo(0.005, 12);
    const first = arm.line(650);
    expect(angleOf(first?.along as Vec3)).toBeCloseTo(21, 9);
    expect(first?.offset[0]).toBeCloseTo(0.01, 12);
    // The next, with the one before it that agrees, taken in by half, and
    // gone over to from where the line stood.
    arm.note(line(15, 0.006), 800);
    expect(angleOf(arm.line(800)?.along as Vec3)).toBeCloseTo(21, 9);
    const second = arm.line(1050);
    expect(angleOf(second?.along as Vec3)).toBeGreaterThan(19);
    expect(angleOf(second?.along as Vec3)).toBeLessThan(20.5);
    expect(second?.offset[0]).toBeCloseTo(0.009, 12);
    // One that neither of the last two agrees with is not taken.
    arm.note(line(45, 0.009), 1200);
    expect(angleOf(arm.line(1450)?.along as Vec3)).toBeCloseTo(angleOf(second?.along as Vec3), 9);
    // A reading while the line is going over: from where it is shown, with no step.
    arm.note(line(16, 0.008), 1400);
    const before = angleOf(arm.line(1500)?.along as Vec3);
    expect(before).toBeLessThan(angleOf(second?.along as Vec3));
    arm.note(line(16, 0.008), 1500);
    expect(angleOf(arm.line(1500)?.along as Vec3)).toBeCloseTo(before, 9);
  });

  it('takes no reading that none of the last two agrees with, and goes over whole to a far one that two agree on', () => {
    const arm = new ArmFollower();
    arm.note(line(0), 0);
    arm.note(line(0), 200);
    // Far, and alone: not taken.
    arm.note(line(40), 400);
    expect(angleOf(arm.line(400)?.along as Vec3)).toBeCloseTo(0, 9);
    // Another that agrees with neither of the last two: still not.
    arm.note(line(-35), 600);
    expect(angleOf(arm.line(600)?.along as Vec3)).toBeCloseTo(0, 9);
    // Two alike, far from the line kept: taken whole.
    arm.note(line(-38), 800);
    expect(angleOf(arm.line(1050)?.along as Vec3)).toBeCloseTo(-36.5, 9);
    // A step of 3 cm to the side, alone, is not taken either.
    arm.note(line(-36.5, 0.03), 1200);
    expect(arm.line(1200)?.offset[0]).toBeCloseTo(0, 12);
    // Nor are two alike a second and more apart.
    arm.note(line(10), 1400);
    arm.note(line(10), 2500);
    expect(angleOf(arm.line(2500)?.along as Vec3)).toBeCloseTo(-36.5, 9);
  });

  it('is kept two seconds after it was last seen, then goes back to straight on over a second', () => {
    const arm = new ArmFollower();
    arm.note(line(30, 0.02), 0);
    arm.note(line(30, 0.02), 200);
    arm.note(null, 1200);
    expect(arm.line(2200)).toMatchObject({ seen: true });
    expect(angleOf(arm.line(2200)?.along as Vec3)).toBeCloseTo(30, 9);
    const fading = arm.line(2700);
    expect(fading?.seen).toBe(false);
    expect(angleOf(fading?.along as Vec3)).toBeGreaterThan(10);
    expect(angleOf(fading?.along as Vec3)).toBeLessThan(20);
    expect(fading?.offset[0]).toBeCloseTo(0.01, 12);
    expect(arm.line(3200)).toBeNull();
    // Seen again: twice alike, and gone over to from straight on.
    arm.note(line(-10), 3400);
    expect(arm.line(3400)).toBeNull();
    arm.note(line(-10), 3600);
    expect(angleOf(arm.line(3850)?.along as Vec3)).toBeCloseTo(-10, 9);
  });
});

describe('the forearm weighed from look to look', () => {
  it('is an average arm until four readings over half a second agree, then theirs for good', () => {
    const gauge = new ForearmGauge();
    expect(gauge.forearm()).toEqual({ radii: [...FOREARM_RADII], measured: false });
    expect(gauge.due(0)).toBe(true);
    gauge.note(1.1, 0);
    expect(gauge.due(150)).toBe(false);
    expect(gauge.due(200)).toBe(true);
    gauge.note(null, 200);
    gauge.note(1.14, 200);
    gauge.note(1.55, 300);
    gauge.note(1.07, 400);
    // Three readings within a tenth of their middle, and one far off: not yet.
    expect(gauge.forearm().measured).toBe(false);
    expect(gauge.settled).toBeNull();
    gauge.note(1.11, 600);
    // Four agree, over 600 ms: the middle of those that agree is taken, the one far off left out.
    const set = gauge.forearm();
    expect(set.measured).toBe(true);
    expect(gauge.settled).toBeCloseTo(1.11, 9);
    expect(set.radii[0]).toBeCloseTo(FOREARM_RADII[0] * 1.11, 9);
    expect(set.radii[1]).toBeCloseTo(FOREARM_RADII[1] * 1.11, 9);
    // Once set it is not measured again, and readings of another width change nothing.
    expect(gauge.due(5000)).toBe(false);
    for (let t = 800; t <= 4000; t += 200) gauge.note(0.95, t);
    expect(gauge.forearm()).toEqual(set);
  });

  it('waits for readings that agree over half a second, however many come at once', () => {
    const gauge = new ForearmGauge();
    for (let t = 0; t <= 400; t += 100) gauge.note(1.2, t);
    expect(gauge.settled).toBeNull();
    gauge.note(1.2, 500);
    expect(gauge.settled).toBeCloseTo(1.2, 9);
  });

  it('lets readings older than two seconds go', () => {
    const gauge = new ForearmGauge();
    gauge.note(1.2, 0);
    gauge.note(1.2, 200);
    gauge.note(1.2, 400);
    // The fourth agrees, but two seconds after the first: of those kept, too few.
    gauge.note(1.2, 2300);
    gauge.note(1.2, 2500);
    gauge.note(1.2, 2700);
    expect(gauge.settled).toBeNull();
    gauge.note(1.2, 2900);
    expect(gauge.settled).toBeCloseTo(1.2, 9);
  });

  // On the phone's video the arm read up to 1.73 times an average one with
  // the back of the hand to the camera, where it was about 1.1: the wrist
  // widening into the hand, a loose sleeve over the rest of the arm.
  it('is measured less often where measuring is slow, but often enough to be set', () => {
    expect(measureEvery(1)).toBe(200);
    expect(measureEvery(15)).toBe(300);
    expect(measureEvery(NaN)).toBe(200);
    // A measure that takes 100 ms: once in 600 ms, and four still fit in the two seconds kept.
    const every = measureEvery(100);
    expect(every).toBe(600);
    const gauge = new ForearmGauge();
    let readings = 0;
    for (let t = 0; t <= 3000 && gauge.settled === null; t += 33) {
      if (!gauge.due(t, every)) continue;
      gauge.note(1.1, t);
      readings += 1;
    }
    expect(gauge.settled).toBeCloseTo(1.1, 9);
    expect(readings).toBe(4);
  });

  it('is kept between 0.8 and 1.25 times an average arm', () => {
    const wide = new ForearmGauge();
    for (let t = 0; t <= 600; t += 200) wide.note(1.65, t);
    expect(wide.settled).toBeCloseTo(1.25, 9);
    expect(wide.forearm()).toEqual({ radii: [FOREARM_RADII[0] * 1.25, FOREARM_RADII[1] * 1.25], measured: true });
    const thin = new ForearmGauge();
    for (let t = 0; t <= 600; t += 200) thin.note(0.65, t);
    expect(thin.settled).toBeCloseTo(0.8, 9);
  });
});
