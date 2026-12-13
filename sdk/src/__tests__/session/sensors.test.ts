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
