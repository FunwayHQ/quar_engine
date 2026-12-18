/**
 * The session's world: the engine's axes flipped to a scene's, then turned
 * so that up is +Y and the start's heading, levelled, is -Z.
 */

import { Levelling, angleOf, conjugate, flipYZ, flipYZQuat, multiply, outsideOutline, rotate, turnHarmonics, wallAxes } from '../../session/world';
import type { Quat, Vec3 } from '../../session/world';

const close = (a: ArrayLike<number>, b: ArrayLike<number>, digits = 9) => {
  expect(a.length).toBe(b.length);
  for (let i = 0; i < a.length; i += 1) expect(a[i]).toBeCloseTo(b[i], digits);
};

/** Up in scene axes for a phone pitched `down` radians below level at the start. */
const upPitchedDown = (down: number): Vec3 => [0, Math.cos(down), Math.sin(down)];

/** Same turn, whichever sign the quaternion has. */
const sameTurn = (a: Quat, b: Quat) => expect(angleOf(multiply(conjugate(a), b))).toBeLessThan(1e-6);

describe('flipYZ', () => {
  it('changes the sign of Y and Z, both ways', () => {
    expect(flipYZ([1, 2, 3])).toEqual([1, -2, -3]);
    expect(flipYZ(flipYZ([1, 2, 3]))).toEqual([1, 2, 3]);
    expect(flipYZQuat([0.1, 0.2, 0.3, 0.9])).toEqual([0.1, -0.2, -0.3, 0.9]);
  });

  it('turns a vector the same way in either axes', () => {
    // A quarter turn about the engine's Y (down), flipped, is a quarter
    // turn about the scene's Y (up) the other way about.
    const s = Math.SQRT1_2;
    const engineTurn: Quat = [0, s, 0, s];
    const v: Vec3 = [1, 0.5, 2];
    close(flipYZ(rotate(engineTurn, v)), rotate(flipYZQuat(engineTurn), flipYZ(v)));
  });
});

describe('Levelling', () => {
  it('only flips the axes until it is told which way is up', () => {
    const levelling = new Levelling();
    close(levelling.fromEngine([1, 2, 3]), [1, -2, -3]);
    close(levelling.toEngine([1, -2, -3]), [1, 2, 3]);
  });

  it('makes up +Y, and keeps the heading at the start ahead', () => {
    const down = 0.4;
    const levelling = new Levelling();
    expect(levelling.levelBy(upPitchedDown(down))).toBe(true);
    // Up, as the scene had it, is the world's up.
    close(rotate(levelling.turn, upPitchedDown(down)), [0, 1, 0]);
    // The camera at the start looked ahead (-Z) and down.
    close(levelling.fromEngine([0, 0, 1]), [0, -Math.sin(down), -Math.cos(down)]);
    // Its right stays right.
    close(levelling.fromEngine([1, 0, 0]), [1, 0, 0]);
  });

  it('goes there and back', () => {
    const levelling = new Levelling();
    levelling.levelBy([0.2, 0.9, 0.3]);
    const p: Vec3 = [0.3, -1.2, 2.5];
    close(levelling.toEngine(levelling.fromEngine(p)), p);
    const q: Quat = [0.1, 0.7, -0.2, 0.68];
    sameTurn(levelling.fromScene(levelling.toScene(q)), q.map((c) => c / Math.hypot(...q)) as Quat);
  });

  it('turns a pose the way it turns points', () => {
    const levelling = new Levelling();
    levelling.levelBy([0.1, 0.95, 0.25]);
    const pose: Quat = [0.05, 0.3, 0.02, 0.95].map((c, _, all) => c / Math.hypot(...all)) as Quat;
    const v: Vec3 = [0.2, -0.4, 1];
    // A direction of the camera, turned by the pose in the engine's world and
    // then levelled, is the same as the levelled pose turning it in scene axes.
    close(levelling.fromEngine(rotate(pose, v)), rotate(levelling.fromEngineQuat(pose), flipYZ(v)));
  });

  it('chooses the heading once: a better idea of up does not swing it round', () => {
    const levelling = new Levelling();
    levelling.levelBy(upPitchedDown(0.4));
    // Up refined a little, sideways as well.
    expect(levelling.levelBy([0.03, Math.cos(0.42), Math.sin(0.42)])).toBe(true);
    const ahead = levelling.fromEngine([0, 0, 1]);
    // Still mostly ahead, and no more than the refinement off it.
    expect(-ahead[2]).toBeGreaterThan(0.9);
    expect(Math.abs(Math.atan2(ahead[0], -ahead[2]))).toBeLessThan(0.05);
  });

  it('ignores an up that has not changed', () => {
    const levelling = new Levelling();
    levelling.levelBy(upPitchedDown(0.4));
    expect(levelling.levelBy(upPitchedDown(0.4))).toBe(false);
    expect(levelling.levelBy([0, 0, 0])).toBe(false);
  });

  it('takes the top of the first picture for ahead when the phone started looking straight down', () => {
    const levelling = new Levelling();
    levelling.levelBy([0, 0, 1]);
    close(levelling.fromEngine([0, -1, 0]), [0, 0, -1]);
    close(levelling.fromEngine([0, 0, 1]), [0, -1, 0]);
  });

  it('starts again at reset', () => {
    const levelling = new Levelling();
    levelling.levelBy(upPitchedDown(0.4));
    levelling.reset();
    close(levelling.fromEngine([1, 2, 3]), [1, -2, -3]);
  });
});

describe('wallAxes', () => {
  it('hangs things plumb on a wall, facing out', () => {
    const axes = wallAxes([0, 0, 1], [0, 1, 0])!;
    close(axes.across, [1, 0, 0]);
    close(axes.plumb, [0, 1, 0]);
    close(axes.out, [0, 0, 1]);
  });

  it('keeps plumb on a wall that leans a little', () => {
    const axes = wallAxes([0, 0.2, 1], [0, 1, 0])!;
    expect(axes.plumb[1]).toBeGreaterThan(0.97);
    expect(Math.abs(axes.plumb[0])).toBeLessThan(1e-9);
  });

  it('on a floor, has the far side stand in for up', () => {
    const axes = wallAxes([0, 1, 0], [0, 1, 0])!;
    close(axes.plumb, [0, 0, -1]);
    close(axes.out, [0, 1, 0]);
  });

  it('gives nothing for a normal that is none', () => {
    expect(wallAxes([0, 0, 0], [0, 1, 0])).toBeNull();
  });
});

describe('outsideOutline', () => {
  // A table top a metre by 60 cm, 70 cm above a floor 1.5 below the start.
  const top = [-0.5, -0.8, -1, 0.5, -0.8, -1, 0.5, -0.8, -1.6, -0.5, -0.8, -1.6];
  const level: Vec3 = [0, 1, 0];

  it('is 0 inside an outline, and how far outside in its plane otherwise', () => {
    expect(outsideOutline(top, level, [0, -0.8, -1.3])).toBe(0);
    expect(outsideOutline(top, level, [0.45, -0.8, -1.05])).toBe(0);
    expect(outsideOutline(top, level, [0.7, -0.8, -1.3])).toBeCloseTo(0.2, 10);
    expect(outsideOutline(top, level, [0.8, -0.8, -0.6])).toBeCloseTo(0.5, 10);
    // Height above the plane does not count: that is for the caller.
    expect(outsideOutline(top, level, [0, -1.5, -1.3])).toBe(0);
  });

  it('works the same for an outline the other way round, and for a wall', () => {
    const reversed = [-0.5, -0.8, -1.6, 0.5, -0.8, -1.6, 0.5, -0.8, -1, -0.5, -0.8, -1];
    expect(outsideOutline(reversed, level, [0, -0.8, -1.3])).toBe(0);
    expect(outsideOutline(reversed, level, [0.7, -0.8, -1.3])).toBeCloseTo(0.2, 10);
    // A wall 3 m ahead, facing the start, from the floor to 2.5 m up.
    const wall = [-2, -1.5, -3, 2, -1.5, -3, 2, 1, -3, -2, 1, -3];
    expect(outsideOutline(wall, [0, 0, 1], [1, 0, -3])).toBe(0);
    expect(outsideOutline(wall, [0, 0, 1], [1, 1.4, -3])).toBeCloseTo(0.4, 10);
  });

  it('is Infinity for an outline that is no outline', () => {
    expect(outsideOutline([0, 0, 0, 1, 0, 0], level, [0, 0, 0])).toBe(Infinity);
    expect(outsideOutline(top, [0, 0, 0], [0, -0.8, -1.3])).toBe(Infinity);
  });
});

describe('turnHarmonics', () => {
  /** Light from all round in a direction, by Three.js's basis (SphericalHarmonics3.getBasisAt). */
  const lightFrom = (harmonics: number[], d: Vec3, channel: number) => {
    const [x, y, z] = d;
    const basis = [0.282095, 0.488603 * y, 0.488603 * z, 0.488603 * x, 1.092548 * x * y, 1.092548 * y * z, 0.315392 * (3 * z * z - 1), 1.092548 * x * z, 0.546274 * (x * x - y * y)];
    return basis.reduce((sum, value, i) => sum + value * harmonics[3 * i + channel], 0);
  };
  const random = (seed: number) => () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647 - 0.5;
  };

  test('light that came from a direction comes from that direction turned, in every channel', () => {
    const next = random(7);
    for (let round = 0; round < 20; round += 1) {
      const harmonics = Array.from({ length: 27 }, next);
      const axis = [next(), next(), next()];
      const norm = Math.hypot(...axis);
      const half = next() * Math.PI;
      const q: Quat = [(axis[0] / norm) * Math.sin(half), (axis[1] / norm) * Math.sin(half), (axis[2] / norm) * Math.sin(half), Math.cos(half)];
      const turned = turnHarmonics(q, harmonics);
      for (let k = 0; k < 10; k += 1) {
        const raw: Vec3 = [next(), next(), next()];
        const length = Math.hypot(...raw);
        const d: Vec3 = [raw[0] / length, raw[1] / length, raw[2] / length];
        for (let channel = 0; channel < 3; channel += 1) {
          expect(lightFrom(turned, rotate(q, d), channel)).toBeCloseTo(lightFrom(harmonics, d, channel), 9);
        }
      }
    }
  });

  test('no turn leaves them as they were; the constant never changes', () => {
    const harmonics = Array.from({ length: 27 }, (_, i) => Math.sin(i + 1));
    close(turnHarmonics([0, 0, 0, 1], harmonics), harmonics, 12);
    const turned = turnHarmonics([0, Math.sin(0.6), 0, Math.cos(0.6)], harmonics);
    close(turned.slice(0, 3), harmonics.slice(0, 3), 12);
  });
});
