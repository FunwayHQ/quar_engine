/**
 * A followed hand kept steady: the turns it is reckoned in, the filter on
 * its pose, and which reading of its picture is kept. The follower itself,
 * on hands placed from what a model would say, is tested with the hands.
 */

import { axisAngle, cameraToWorld, inverse, multiply, PoseFilter, ReadingKeeper, turnBetween, turnOf } from '../../modules/hands/steady';
import { turn, type Quat, type Vec3 } from '../../modules/hands/geometry';

const deg = Math.PI / 180;

/** A random number from -0.5 to 0.5, the same every run. */
function noise(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647 - 0.5;
  };
}

/** How far a place is from another across the line of sight to it, in pixels of a camera of focal length `focal`. */
function pixelsApart(a: Vec3, b: Vec3, focal: number): number {
  const length = Math.hypot(...b);
  const along = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / length;
  const across = Math.hypot(a[0] - (b[0] / length) * along, a[1] - (b[1] / length) * along, a[2] - (b[2] / length) * along);
  return (across / length) * focal;
}

describe('turns', () => {
  it('turn about an axis by its length, and back', () => {
    const w: Vec3 = [0.3, -0.5, 0.2];
    const back = axisAngle(turnOf(w));
    for (let k = 0; k < 3; k += 1) expect(back[k]).toBeCloseTo(w[k], 12);
    expect(axisAngle(turnOf([0, 0, 0]))).toEqual([0, 0, 0]);
    // The shorter way round.
    const most = axisAngle(turnOf([0, 0, 1.5 * Math.PI]));
    expect(most[2]).toBeCloseTo(-0.5 * Math.PI, 12);
  });

  it('put one after another, and say how far apart they are', () => {
    const a = turnOf([0, 0, 30 * deg]);
    const b = turnOf([90 * deg, 0, 0]);
    // `a` after `b`: x turned onto... first b (x stays), then a (x turns 30 degrees about z).
    const x = turn(multiply(a, b), [1, 0, 0]);
    expect(x[0]).toBeCloseTo(Math.cos(30 * deg), 12);
    expect(x[1]).toBeCloseTo(Math.sin(30 * deg), 12);
    // y: b takes it onto z, which a leaves.
    const y = turn(multiply(a, b), [0, 1, 0]);
    expect(y[2]).toBeCloseTo(1, 12);
    expect(turnBetween(a, multiply(a, inverse(b)))).toBeCloseTo(90 * deg, 9);
    expect(turnBetween(a, [-a[0], -a[1], -a[2], -a[3]])).toBeCloseTo(0, 6);
  });

  it('carry the camera\'s own axes into the world\'s, by a Three.js camera\'s turn', () => {
    // Unturned, a Three.js camera looks down -z with y up; the camera's own z is ahead and its y down.
    const ahead = turn(cameraToWorld([0, 0, 0, 1]), [0, 0, 1]);
    const down = turn(cameraToWorld([0, 0, 0, 1]), [0, 1, 0]);
    expect(ahead).toEqual([0, 0, -1].map((v) => expect.closeTo(v, 12)));
    expect(down).toEqual([0, -1, 0].map((v) => expect.closeTo(v, 12)));
    // Turned a quarter to the left about y: it looks down -x.
    const left = turnOf([0, 90 * deg, 0]);
    expect(turn(cameraToWorld(left), [0, 0, 1])).toEqual([-1, 0, 0].map((v) => expect.closeTo(v, 12)));
  });
});

describe('the pose of a hand, filtered', () => {
  const focal = 720;

  it('takes out the jitter of a still hand, in its place, its distance and its turn', () => {
    const random = noise(3);
    const filter = new PoseFilter();
    const wrist: Vec3 = [0.03, -0.02, -0.32];
    const rotation = turnOf([20 * deg, -30 * deg, 10 * deg]);
    const seen = { across: [] as number[], far: [] as number[], turned: [] as number[] };
    const shown = { across: [] as number[], far: [] as number[], turned: [] as number[] };
    for (let i = 0; i < 90; i += 1) {
      // Two pixels across, 4% in distance and 3 degrees of turn, at random.
      const scale = 1 + 0.08 * random();
      const look: Vec3 = [(wrist[0] + (4 / focal) * 0.32 * random()) * scale, (wrist[1] + (4 / focal) * 0.32 * random()) * scale, wrist[2] * scale];
      const lookTurn = multiply(turnOf([6 * deg * random(), 6 * deg * random(), 6 * deg * random()]), rotation);
      const out = filter.measure({ time: i * 33, wrist: look, rotation: lookTurn, focal });
      expect(out.believed).toBe(true);
      if (i < 30) continue;
      seen.across.push(pixelsApart(look, wrist, focal));
      seen.far.push(Math.abs(Math.hypot(...look) / Math.hypot(...wrist) - 1));
      seen.turned.push(turnBetween(lookTurn, rotation) / deg);
      shown.across.push(pixelsApart(out.wrist, wrist, focal));
      shown.far.push(Math.abs(Math.hypot(...out.wrist) / Math.hypot(...wrist) - 1));
      shown.turned.push(turnBetween(out.rotation, rotation) / deg);
    }
    // Across the picture about halved (more would lag behind the picture of the wrist), the distance to a quarter, the turn about halved.
    const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
    expect(mean(shown.across)).toBeLessThan(0.65 * mean(seen.across));
    expect(mean(shown.far)).toBeLessThan(0.4 * mean(seen.far));
    expect(mean(shown.turned)).toBeLessThan(0.65 * mean(seen.turned));
  });

  it('follows a hand that moves across the picture, comes nearer and turns, without falling behind', () => {
    const filter = new PoseFilter();
    let worstAcross = 0;
    let worstFar = 0;
    let worstTurn = 0;
    for (let i = 0; i < 30; i += 1) {
      const t = i / 30;
      // Across at 20 cm a second, nearer at 10 cm a second, turning at 60 degrees a second.
      const wrist: Vec3 = [-0.1 + 0.2 * t, 0.02, -(0.4 - 0.1 * t)];
      const rotation = turnOf([0, 60 * deg * t, 0]);
      const out = filter.measure({ time: t * 1000, wrist, rotation, focal });
      if (i < 10) continue;
      worstAcross = Math.max(worstAcross, pixelsApart(out.wrist, wrist, focal));
      worstFar = Math.max(worstFar, Math.abs(Math.hypot(...out.wrist) / Math.hypot(...wrist) - 1));
      worstTurn = Math.max(worstTurn, turnBetween(out.rotation, rotation) / deg);
    }
    // 0.07 px, 0.6% and none when this was written.
    expect(worstAcross).toBeLessThan(0.5);
    expect(worstFar).toBeLessThan(0.01);
    expect(worstTurn).toBeLessThan(1);
  });

  it('does not take a hand moved across the picture for one coming nearer', () => {
    const filter = new PoseFilter();
    for (let i = 0; i < 30; i += 1) {
      // Ten centimetres across in one look, at 40 cm: its distance from the camera grows by 3%, smoothed.
      const x = i < 20 ? 0.002 * (i % 2 ? 1 : -1) : 0.1;
      const out = filter.measure({ time: 100 + i * 33, wrist: [x, 0, -0.4], rotation: [0, 0, 0, 1], focal: 500 });
      expect(Math.abs(Math.hypot(...out.wrist) / Math.hypot(x, 0, 0.4) - 1)).toBeLessThan(0.03);
      if (i >= 23) expect(Math.abs(out.wrist[0] - 0.1)).toBeLessThan(0.002);
    }
  });

  it('does not believe a jump in distance or turn for a moment, and does once it lasts', () => {
    const filter = new PoseFilter();
    const rotation = turnOf([0, 0, 0]);
    const at = (i: number): Vec3 => [0.001 * i, 0, -0.3];
    for (let i = 0; i < 30; i += 1) filter.measure({ time: i * 33, wrist: at(i), rotation, focal });
    // Two looks a quarter further off, and turned 40 degrees: not believed, though where it is seen across the picture is taken.
    for (let i = 30; i < 32; i += 1) {
      const out = filter.measure({ time: i * 33, wrist: at(i).map((v) => v * 1.25) as Vec3, rotation: turnOf([40 * deg, 0, 0]), focal });
      expect(out.believed).toBe(false);
      expect(Math.abs(Math.hypot(...out.wrist) / 0.3 - 1)).toBeLessThan(0.01);
      expect(turnBetween(out.rotation, rotation) / deg).toBeLessThan(1);
      expect(pixelsApart(out.wrist, at(i), focal)).toBeLessThan(1);
    }
    // Back as it was: believed again.
    expect(filter.measure({ time: 32 * 33, wrist: at(32), rotation, focal }).believed).toBe(true);
    // A quarter further off for good: after four looks and a fifth of a second, taken.
    let out = filter.measure({ time: 33 * 33, wrist: [0.033 * 1.25, 0, -0.375], rotation, focal });
    expect(out.believed).toBe(false);
    for (let i = 34; i < 40; i += 1) {
      out = filter.measure({ time: i * 33, wrist: [0.001 * i * 1.25, 0, -0.375], rotation, focal });
      expect(out.believed).toBe(false);
    }
    out = filter.measure({ time: 40 * 33, wrist: [0.04 * 1.25, 0, -0.375], rotation, focal });
    expect(out.believed).toBe(true);
    expect(Math.hypot(...out.wrist)).toBeCloseTo(Math.hypot(0.04 * 1.25, 0.375), 6);
  });

  it('gives every look as it is, with no smoothing', () => {
    const filter = new PoseFilter({ smoothing: 0 });
    const random = noise(5);
    for (let i = 0; i < 10; i += 1) {
      const wrist: Vec3 = [random(), random(), -1 + random()];
      const rotation = turnOf([random(), random(), random()]);
      const out = filter.measure({ time: i * 33, wrist, rotation, focal });
      for (let k = 0; k < 3; k += 1) expect(out.wrist[k]).toBeCloseTo(wrist[k], 12);
      expect(turnBetween(out.rotation, rotation)).toBeLessThan(1e-6);
    }
  });

  it('says where it expects the hand next, and nothing before its first look or once reset', () => {
    const filter = new PoseFilter();
    expect(filter.predict(0)).toBeNull();
    for (let i = 0; i < 30; i += 1) filter.measure({ time: i * 33, wrist: [0.2 * (i / 30), 0, -0.3], rotation: turnOf([0, 0, 0.5 * (i / 30)]), focal });
    const next = filter.predict(30 * 33) as { wrist: Vec3; rotation: Quat };
    expect(next.wrist[0]).toBeCloseTo(0.2, 2);
    expect(axisAngle(next.rotation)[2]).toBeCloseTo(0.5, 1);
    filter.reset();
    expect(filter.started).toBe(false);
    expect(filter.predict(31 * 33)).toBeNull();
  });
});

describe('which reading of a hand\'s picture is kept', () => {
  const tilted = turnOf([35 * deg, 0, 0]);
  const other = turnOf([-35 * deg, 0, 0]);

  it('reads a new hand as the model has it, unless the picture plainly says otherwise', () => {
    const keeper = new ReadingKeeper();
    expect(keeper.choose(0, { turn: tilted, misfit: 4 }, { turn: other, misfit: 3 }, null, 200)).toEqual({ reading: 'model', switched: false });
    keeper.reset();
    expect(keeper.choose(0, { turn: tilted, misfit: 14 }, { turn: other, misfit: 5 }, null, 200)).toEqual({ reading: 'mirror', switched: false });
    // Without the other reading, the model's.
    expect(keeper.choose(33, { turn: tilted, misfit: 14 }, null, tilted, 200)).toEqual({ reading: 'model', switched: false });
  });

  it('keeps the reading nearer the turn expected while the model\'s turn goes over for a moment', () => {
    const keeper = new ReadingKeeper();
    // The model has gone over: its reading is the one tilted the other way, and the expected turn is the first.
    for (let i = 0; i < 10; i += 1) {
      expect(keeper.choose(i * 33, { turn: other, misfit: 4 }, { turn: tilted, misfit: 4.5 }, tilted, 200)).toEqual({ reading: 'mirror', switched: false });
    }
    // Back as it was.
    expect(keeper.choose(330, { turn: tilted, misfit: 4 }, { turn: other, misfit: 4.5 }, tilted, 200)).toEqual({ reading: 'model', switched: false });
  });

  it('goes over to the other reading where the picture plainly says it, four looks running', () => {
    const keeper = new ReadingKeeper();
    const look = (i: number) => keeper.choose(i * 33, { turn: tilted, misfit: 15 }, { turn: other, misfit: 5 }, tilted, 200);
    for (let i = 0; i < 3; i += 1) expect(look(i)).toEqual({ reading: 'model', switched: false });
    expect(look(3)).toEqual({ reading: 'mirror', switched: true });
    // Five looks a second: four looks as well.
    keeper.reset();
    const slow = (i: number) => keeper.choose(i * 200, { turn: tilted, misfit: 15 }, { turn: other, misfit: 5 }, tilted, 200);
    for (let i = 0; i < 3; i += 1) expect(slow(i).switched).toBe(false);
    expect(slow(3).switched).toBe(true);
  });

  it('goes over to the model\'s reading once the model has said it for two seconds', () => {
    const keeper = new ReadingKeeper();
    let went = -1;
    for (let i = 0; i < 120 && went < 0; i += 1) {
      const chosen = keeper.choose(i * 33, { turn: other, misfit: 4 }, { turn: tilted, misfit: 4 }, tilted, 200);
      if (chosen.switched) {
        expect(chosen.reading).toBe('model');
        went = i * 33;
      }
    }
    expect(went).toBeGreaterThan(1900);
    expect(went).toBeLessThan(3000);
  });

  it('does not count a slight difference in fit, or evidence that has faded', () => {
    const keeper = new ReadingKeeper();
    // 3 pixels of a 200-pixel palm: no evidence.
    for (let i = 0; i < 20; i += 1) expect(keeper.choose(i * 100, { turn: tilted, misfit: 7 }, { turn: other, misfit: 4 }, tilted, 200).reading).toBe('model');
    // Two looks of plain evidence, a second and a half apart: each has faded before the next.
    keeper.reset();
    expect(keeper.choose(0, { turn: tilted, misfit: 15 }, { turn: other, misfit: 5 }, tilted, 200).switched).toBe(false);
    expect(keeper.choose(1500, { turn: tilted, misfit: 15 }, { turn: other, misfit: 5 }, tilted, 200).switched).toBe(false);
    expect(keeper.choose(3000, { turn: tilted, misfit: 15 }, { turn: other, misfit: 5 }, tilted, 200).switched).toBe(false);
  });
});
