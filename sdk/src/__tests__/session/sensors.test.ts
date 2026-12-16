/**
 * The gyroscope's readings as the page is handed them: how many a second,
 * and the longest gap, which "More" shows and which tell why the gyroscope
 * check is still waiting on a slow phone.
 */
import { watchMotion } from '../../session/engine/sensors';

describe('the rate of gyroscope readings', () => {
  let clock = 0;

  beforeAll(() => {
    // jsdom has no motion events of its own.
    (window as unknown as { DeviceMotionEvent: unknown }).DeviceMotionEvent = class extends Event {};
    jest.spyOn(performance, 'now').mockImplementation(() => clock);
  });

  afterAll(() => {
    jest.restoreAllMocks();
  });

  function reading(at: number): void {
    clock = at;
    const event = new Event('devicemotion') as Event & { rotationRate: unknown };
    event.rotationRate = { alpha: 10, beta: 5, gamma: 1 };
    window.dispatchEvent(event);
  }

  it('is counted over the last two seconds, also when the readings come in bunches', async () => {
    const watcher = await watchMotion();
    const fed: number[] = [];
    watcher.feed({ push_rotation_rate: (t: number) => fed.push(t) });
    expect(watcher.rate(0)).toBeNull();

    // Five a second, but handed over in bunches of five: a page busy with
    // each frame is handed what came meanwhile all at once.
    for (let second = 0; second < 4; second += 1) {
      for (let k = 0; k < 5; k += 1) reading(1000 + 1000 * second + 700 + 10 * k);
    }
    expect(fed).toHaveLength(20);
    // A moment after a bunch: ten readings in the last two seconds. (The
    // oldest of them came 1.3 s ago, which, taken for the span, made it
    // look like 7.7 a second.)
    const rate = watcher.rate(4800);
    expect(rate).not.toBeNull();
    expect(rate!.perSecond).toBeCloseTo(5, 5);
    expect(rate!.longestGap).toBeCloseTo(960, 5);
  });
});

describe('the accelerometer\'s readings', () => {
  let clock = 0;

  beforeAll(() => {
    (window as unknown as { DeviceMotionEvent: unknown }).DeviceMotionEvent = class extends Event {};
    jest.spyOn(performance, 'now').mockImplementation(() => clock);
  });

  afterAll(() => {
    jest.restoreAllMocks();
  });

  /** A motion event at `at` on the page's clock, stamped 2 ms later by the browser. */
  function motion(at: number, fields: Record<string, unknown>): void {
    clock = at;
    const event = Object.assign(new Event('devicemotion'), fields);
    Object.defineProperty(event, 'timeStamp', { value: at + 2 });
    window.dispatchEvent(event);
  }

  it('go raw to the trackers that take them, with the time and screen angle of the rates', async () => {
    const watcher = await watchMotion();
    const rates: number[][] = [];
    const accelerations: number[][] = [];
    const ratesOnly: number[][] = [];
    const told: Array<{ fed: boolean; handed: { t: number; angle: number } | null; rates: boolean }> = [];
    watcher.feed({
      push_rotation_rate: (...args: number[]) => rates.push(args),
      push_acceleration: (...args: number[]) => accelerations.push(args),
    });
    // A tracker that takes no accelerometer readings is handed the rates alone.
    watcher.feed({ push_rotation_rate: (...args: number[]) => ratesOnly.push(args) });
    watcher.onEvent((_event, reading, fed, handed) => told.push({ fed, handed, rates: reading !== null }));
    const before = watcher.readings;

    motion(10000, {
      rotationRate: { alpha: 1, beta: 2, gamma: 3 },
      acceleration: { x: 0.1, y: null, z: -0.2 },
      accelerationIncludingGravity: { x: 0.3, y: -9.6, z: 0.5 },
    });
    expect(rates).toEqual([[10002, 1, 2, 3, 0]]);
    expect(ratesOnly).toEqual([[10002, 1, 2, 3, 0]]);
    // Nothing converted: a value the browser did not give is NaN.
    expect(accelerations).toEqual([[10002, 0.1, NaN, -0.2, 0.3, -9.6, 0.5, 0]]);

    // An event with acceleration and no rates (a phone without a gyroscope).
    motion(10016, { rotationRate: null, acceleration: null, accelerationIncludingGravity: { x: 0, y: -9.8, z: 0 } });
    expect(rates).toHaveLength(1);
    expect(accelerations[1]).toEqual([10018, NaN, NaN, NaN, 0, -9.8, 0, 0]);

    // An event with neither.
    motion(10032, { rotationRate: null, acceleration: null, accelerationIncludingGravity: null });
    expect(accelerations).toHaveLength(2);

    // What a recording notes: each event, whether a tracker took anything of
    // it, and the time it was handed over with.
    expect(told).toEqual([
      { fed: true, handed: { t: 10002, angle: 0 }, rates: true },
      { fed: true, handed: { t: 10018, angle: 0 }, rates: false },
      { fed: false, handed: null, rates: false },
    ]);
    expect(watcher.readings - before).toBe(2);
  });
});

describe('how fast the phone turns, by the gyroscope', () => {
  let clock = 0;

  beforeAll(() => {
    (window as unknown as { DeviceMotionEvent: unknown }).DeviceMotionEvent = class extends Event {};
    jest.spyOn(performance, 'now').mockImplementation(() => clock);
  });

  afterAll(() => {
    jest.restoreAllMocks();
  });

  function rates(at: number, alpha: number, beta: number, gamma: number): void {
    clock = at;
    const event = new Event('devicemotion') as Event & { rotationRate: unknown };
    event.rotationRate = { alpha, beta, gamma };
    window.dispatchEvent(event);
  }

  it('is the rates\' magnitude kept to over a fifth of a second, and unknown once they stop', async () => {
    const watcher = await watchMotion();
    // WebKit's order or the standard's: the magnitude is the same.
    for (let t = 50000; t <= 50300; t += 1000 / 60) rates(t, 90, 0, 120);
    expect(watcher.turning(50300)).toBeCloseTo(150, 9);
    for (let t = 50310; t <= 50600; t += 1000 / 60) rates(t, 3, 4, 0);
    expect(watcher.turning(50600)).toBeCloseTo(5, 9);
    expect(watcher.turning(51000)).toBeNull();
  });
});
