/**
 * How fast the phone turns, for the advice to slow down: rates as they
 * come, kept only where the phone has kept to them for a fifth of a second,
 * from the gyroscope or from the turn between orientations a tenth of a
 * second apart.
 */
import {
  FRAME_RATE_SMOOTHING_MS,
  FrameRate,
  TOO_FAST_DEG_PER_FRAME,
  TOO_FAST_DEG_PER_S,
  TURN_HELD_MS,
  TurnMeter,
  tooFastFor,
} from '../../session/turning';

/** Readings of one rate every `every` ms from `from` to `to`. */
function steady(meter: TurnMeter, from: number, to: number, rate: number, every = 1000 / 60): void {
  for (let t = from; t <= to + 1e-9; t += every) meter.add(t, rate);
}

/** A turn of `degrees` about the vertical, as a quaternion [x, y, z, w]. */
function aboutUp(degrees: number): [number, number, number, number] {
  const half = (degrees * Math.PI) / 360;
  return [0, Math.sin(half), 0, Math.cos(half)];
}

describe('the turn rate kept to', () => {
  it('is the least rate of the last fifth of a second', () => {
    const meter = new TurnMeter();
    steady(meter, 0, 300, 140);
    expect(meter.held(300)).toBeCloseTo(140, 9);
    // A turn slowing down reads as its slowest moment in that time.
    meter.add(310, 120);
    meter.add(320, 100);
    expect(meter.held(320)).toBeCloseTo(100, 9);
  });

  it('is not moved by one reading alone', () => {
    const meter = new TurnMeter();
    steady(meter, 0, 400, 20);
    meter.add(410, 400);
    expect(meter.held(410)).toBeCloseTo(20, 9);
    expect(meter.held(410)! < TOO_FAST_DEG_PER_S).toBe(true);
  });

  it('says nothing until the readings reach back a fifth of a second, nor once they stop', () => {
    const meter = new TurnMeter();
    expect(meter.held(0)).toBeNull();
    steady(meter, 0, TURN_HELD_MS - 20, 150);
    expect(meter.held(TURN_HELD_MS - 20)).toBeNull();
    meter.add(TURN_HELD_MS, 150);
    expect(meter.held(TURN_HELD_MS)).toBeCloseTo(150, 9);
    // No reading for longer than 0.3 s: the turn now is not known.
    expect(meter.held(TURN_HELD_MS + 299)).toBeCloseTo(150, 9);
    expect(meter.held(TURN_HELD_MS + 301)).toBeNull();
  });

  it('takes a gyroscope\'s three rates as their magnitude, whatever their order', () => {
    const a = new TurnMeter();
    const b = new TurnMeter();
    for (let t = 0; t <= 250; t += 16) {
      a.addRates(t, 60, -80, 0);
      b.addRates(t, 0, 60, 80);
    }
    expect(a.held(250)).toBeCloseTo(100, 9);
    expect(b.held(250)).toBeCloseTo(100, 9);
  });

  it('takes the turn between orientations a tenth of a second apart over the time between them', () => {
    const meter = new TurnMeter();
    // 120 degrees a second, a pose every 33 ms, from an orientation tilted
    // about another axis (the rate is the turn between, not about one axis).
    const tilt: [number, number, number, number] = [Math.sin(0.3), 0, 0, Math.cos(0.3)];
    for (let t = 0; t <= 400; t += 33) {
      const [x, y, z, w] = aboutUp((120 * t) / 1000);
      const [tx, , , tw] = tilt;
      // tilt * turn
      meter.addOrientation(t, [tw * x + tx * w, tw * y - tx * z, tw * z + tx * y, tw * w - tx * x]);
    }
    expect(meter.held(396)).toBeCloseTo(120, 6);
  });

  it('is not misled by a pose handed over twice', () => {
    // A camera at 30 frames a second under a screen drawn at 60: every
    // pose comes in two frames running. Frame by frame the phone would
    // seem to stop every other frame.
    const meter = new TurnMeter();
    const frame = 1000 / 60;
    for (let k = 0; k <= 40; k += 1) {
      const posed = Math.floor(k / 2) * 2 * frame;
      meter.addOrientation(k * frame, aboutUp((120 * posed) / 1000));
    }
    const held = meter.held(40 * frame)!;
    expect(held).toBeGreaterThan(100);
    expect(held).toBeLessThan(140);
    expect(held >= TOO_FAST_DEG_PER_S).toBe(true);
  });

  it('reads an orientation and its negative as the same one', () => {
    const meter = new TurnMeter();
    for (let t = 0; t <= 400; t += 33) {
      const q = aboutUp(10);
      meter.addOrientation(t, (t / 33) % 2 ? q : q.map((v) => -v));
    }
    expect(meter.held(396)).toBeCloseTo(0, 6);
  });

  it('takes no rate across a gap of more than half a second, nor from readings that go back in time', () => {
    const meter = new TurnMeter();
    meter.addOrientation(0, aboutUp(0));
    meter.addOrientation(600, aboutUp(90));
    meter.addOrientation(590, aboutUp(80));
    meter.addOrientation(Number.NaN, aboutUp(80));
    expect(meter.held(600)).toBeNull();
    meter.add(700, 50);
    meter.add(650, 500);
    meter.add(Number.NaN, 500);
    meter.add(920, 60);
    expect(meter.held(920)).toBeCloseTo(50, 9);
  });

  it('forgets everything when reset', () => {
    const meter = new TurnMeter();
    steady(meter, 0, 300, 140);
    meter.reset();
    expect(meter.held(300)).toBeNull();
    meter.addOrientation(310, aboutUp(0));
    meter.addOrientation(340, aboutUp(3));
    expect(meter.held(340)).toBeNull();
  });
});

describe('too fast for the frames the tracker keeps up with', () => {
  it('is 3 degrees a frame, and 90 degrees a second at most', () => {
    expect(TOO_FAST_DEG_PER_FRAME).toBe(3);
    expect(tooFastFor(30)).toBeCloseTo(90, 12);
    expect(tooFastFor(20)).toBeCloseTo(60, 12);
    expect(tooFastFor(15)).toBeCloseTo(45, 12);
    expect(tooFastFor(8.5)).toBeCloseTo(25.5, 12);
    expect(tooFastFor(5)).toBeCloseTo(15, 12);
    // Faster than 30 frames a second: the picture is smeared all the same.
    expect(tooFastFor(60)).toBe(TOO_FAST_DEG_PER_S);
  });

  it('is 90 degrees a second where the frame rate is not known', () => {
    for (const unknown of [undefined, null, 0, -4, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(tooFastFor(unknown)).toBe(TOO_FAST_DEG_PER_S);
    }
  });
});

describe('frames a second lately', () => {
  /** Frames at the given gaps (ms), from `from`; the time of the last. */
  function frames(rate: FrameRate, gaps: number[], from = 0): number {
    let t = from;
    rate.add(t);
    for (const gap of gaps) {
      t += gap;
      rate.add(t);
    }
    return t;
  }

  it('says nothing until the frames counted cover a second', () => {
    const rate = new FrameRate();
    expect(rate.perSecond()).toBeNull();
    frames(rate, Array(29).fill(1000 / 30));
    expect(rate.perSecond()).toBeNull();
    rate.add(1000 + 1e-6);
    expect(rate.perSecond()).toBeCloseTo(30, 6);
  });

  it('counts frames that come unevenly as they come', () => {
    // 50 ms, then 150, and so on: ten a second.
    const rate = new FrameRate();
    frames(rate, Array(60).fill(0).map((_, i) => (i % 2 ? 150 : 50)));
    expect(rate.perSecond()!).toBeGreaterThan(9.5);
    expect(rate.perSecond()!).toBeLessThan(10.5);
  });

  it('does not jump from one frame to the next', () => {
    // A phone's tracker at about 8.5 a second, each gap 80 to 160 ms.
    const rate = new FrameRate();
    let seed = 7;
    const gaps = Array(200).fill(0).map(() => {
      seed = (seed * 16807) % 2147483647;
      return 80 + (80 * seed) / 2147483647;
    });
    let t = 0;
    rate.add(t);
    let before: number | null = null;
    let largest = 0;
    for (const gap of gaps) {
      t += gap;
      rate.add(t);
      const now = rate.perSecond();
      if (before !== null && now !== null) largest = Math.max(largest, Math.abs(now - before));
      before = now;
    }
    // Each frame moves it by under a frame a second (3 degrees a second of
    // the turn too fast for it).
    expect(largest).toBeLessThan(1);
    expect(rate.perSecond()!).toBeGreaterThan(7);
    expect(rate.perSecond()!).toBeLessThan(10);
  });

  it('follows a tracker that slows down within a few seconds', () => {
    const rate = new FrameRate();
    const t = frames(rate, Array(90).fill(1000 / 30));
    expect(rate.perSecond()).toBeCloseTo(30, 6);
    // From 30 a second to 5: within about the smoothing time, most of the way.
    frames(rate, Array(Math.round((2 * FRAME_RATE_SMOOTHING_MS) / 200)).fill(200), t + 200);
    expect(rate.perSecond()!).toBeLessThan(8);
    expect(rate.perSecond()!).toBeGreaterThan(5);
  });

  it('does not count a pause as frames come slowly, nor frames out of order', () => {
    const rate = new FrameRate();
    const t = frames(rate, Array(60).fill(1000 / 30));
    // The page hidden for three seconds.
    frames(rate, Array(5).fill(1000 / 30), t + 3000);
    expect(rate.perSecond()).toBeCloseTo(30, 6);
    rate.add(t + 3000);
    rate.add(Number.NaN);
    expect(rate.perSecond()).toBeCloseTo(30, 6);
  });

  it('forgets every frame when reset', () => {
    const rate = new FrameRate();
    frames(rate, Array(60).fill(1000 / 30));
    rate.reset();
    expect(rate.perSecond()).toBeNull();
    // Five a second afresh: nothing until they cover a second.
    frames(rate, Array(4).fill(200), 5000);
    expect(rate.perSecond()).toBeNull();
    rate.add(5000 + 5 * 200);
    expect(rate.perSecond()).toBeCloseTo(5, 6);
  });
});
