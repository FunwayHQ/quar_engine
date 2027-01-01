/**
 * The gauge of how well sizes are known: when it is shown, what it says, how
 * long a page holds on for it. (What it is for on a phone is tested in the
 * site's tests, on the engine in the made-up room.)
 */

import { SIZE_GAUGE_FULL_MS, SizeGauge, sizeExactness, type GaugedSession } from '../../session/SizeGauge';

type Stand = { -readonly [K in keyof GaugedSession]: GaugedSession[K] };

const onTheEngine = (waitingFor = 'motion', progress = 0): Stand => ({
  running: true, backend: 'engine', units: 'assumed', details: { metresWaitingFor: waitingFor, metresProgress: progress },
});

const animate = jest.fn();
const cancel = jest.fn();
beforeEach(() => {
  animate.mockReset().mockReturnValue({ cancel });
  cancel.mockReset();
  Object.defineProperty(Element.prototype, 'animate', { value: animate, configurable: true });
});

const lit = (gauge: SizeGauge): number => Number(gauge.element.getAttribute('aria-valuenow'));
const shown = (gauge: SizeGauge): boolean => gauge.element.style.display !== 'none';

describe('SizeGauge', () => {
  it('measures while the engine waits for the motion, fills, is seen full, and goes', () => {
    const gauge = new SizeGauge();
    const session = onTheEngine();
    expect(gauge.update(session, 0)).toBe('measuring');
    expect(shown(gauge)).toBe(false);
    gauge.update(session, 700);
    expect(shown(gauge)).toBe(true);
    expect(animate).toHaveBeenCalledTimes(1);
    expect(lit(gauge)).toBe(0);
    session.details = { metresWaitingFor: '', metresProgress: 0.9 };
    for (let now = 800; now < 2800; now += 100) gauge.update(session, now);
    expect(lit(gauge)).toBeGreaterThan(40);
    expect(lit(gauge)).toBeLessThan(95);
    session.units = 'metres';
    for (let now = 2800; now < 2800 + SIZE_GAUGE_FULL_MS; now += 100) expect(gauge.update(session, now)).toBe('measured');
    expect(lit(gauge)).toBe(100);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(gauge.update(session, 2800 + SIZE_GAUGE_FULL_MS)).toBeNull();
    expect(shown(gauge)).toBe(false);
    expect(gauge.update(session, 9000)).toBeNull();
  });

  it('is seen full where the page draws only twice a second', () => {
    const gauge = new SizeGauge();
    const session = onTheEngine('', 0.5);
    for (let now = 0; now <= 3000; now += 500) gauge.update(session, now);
    session.units = 'metres';
    gauge.update(session, 3500);
    gauge.update(session, 4000);
    gauge.update(session, 4500);
    expect(lit(gauge)).toBe(100);
  });

  it('has a page hold on, but not for ever', () => {
    const gauge = new SizeGauge({ patience: 5000 });
    const session = onTheEngine();
    expect(gauge.holdOn).toBe(false);
    gauge.update(session, 1000);
    expect(gauge.holdOn).toBe(true);
    gauge.update(session, 5900);
    expect(gauge.holdOn).toBe(true);
    gauge.update(session, 6000);
    expect(gauge.holdOn).toBe(false);
    expect(gauge.state).toBe('measuring');
    expect(shown(gauge)).toBe(true);
    // A new world, measured anew.
    gauge.reset();
    gauge.update(session, 7000);
    expect(gauge.holdOn).toBe(true);
    session.units = 'metres';
    gauge.update(session, 7900);
    expect(gauge.holdOn).toBe(false);
    const never = new SizeGauge({ patience: 0 });
    never.update(onTheEngine(), 0);
    expect(never.holdOn).toBe(false);
  });

  it('has a page wait a moment for the motion readings, shows nothing of it, and rides out a gap in them', () => {
    const gauge = new SizeGauge();
    const session = onTheEngine('readings');
    for (const now of [0, 700, 1400]) {
      expect(gauge.update(session, now)).toBe('measuring');
      expect(gauge.holdOn).toBe(true);
      expect(shown(gauge)).toBe(false);
    }
    // None come: nothing to wait for.
    expect(gauge.update(session, 1500)).toBeNull();
    expect(gauge.holdOn).toBe(false);
    expect(shown(gauge)).toBe(false);
    // They come after all, and stop for a second.
    session.details = { metresWaitingFor: 'motion', metresProgress: 0.8 };
    gauge.update(session, 2000);
    gauge.update(session, 3000);
    expect(shown(gauge)).toBe(true);
    session.details = null;
    gauge.update(session, 3100);
    expect(gauge.update(session, 4000)).toBe('measuring');
    expect(shown(gauge)).toBe(true);
    expect(gauge.holdOn).toBe(true);
    expect(gauge.update(session, 6000)).toBe('measuring');
    expect(gauge.update(session, 6200)).toBeNull();
    expect(shown(gauge)).toBe(false);
    expect(gauge.holdOn).toBe(false);
    // Back once more: 15 s in all, not 15 s again.
    session.details = { metresWaitingFor: 'motion', metresProgress: 0.8 };
    gauge.update(session, 14_000);
    expect(gauge.holdOn).toBe(true);
    gauge.update(session, 15_100);
    expect(gauge.holdOn).toBe(false);
  });

  it('says nothing where there is nothing to measure', () => {
    const gauge = new SizeGauge();
    const stands: Stand[] = [
      { ...onTheEngine(), running: false },
      { ...onTheEngine(), backend: 'webxr', units: 'metres', details: null },
      { ...onTheEngine(), backend: 'preview', units: 'metres', details: null },
      { ...onTheEngine(), units: 'metres' },
    ];
    for (const stand of stands) {
      for (const now of [0, 1000, 2000]) expect(gauge.update(stand, now)).toBeNull();
      expect(shown(gauge)).toBe(false);
      expect(gauge.holdOn).toBe(false);
    }
  });

  it('known at once: no gauge, and no word of it', () => {
    const gauge = new SizeGauge();
    const session = onTheEngine('', 0.9);
    gauge.update(session, 0);
    gauge.update(session, 300);
    session.units = 'metres';
    expect(gauge.update(session, 400)).toBeNull();
    expect(shown(gauge)).toBe(false);
  });

  it('stands still between two arrowheads for who wants less motion', () => {
    Object.defineProperty(window, 'matchMedia', { value: () => ({ matches: true }), configurable: true });
    const gauge = new SizeGauge({ label: 'Wie groß alles ist' });
    gauge.update(onTheEngine(), 0);
    gauge.update(onTheEngine(), 1000);
    const [frames] = animate.mock.calls[0] as [Array<{ transform: string }>];
    expect(new Set(frames.map((frame) => frame.transform)).size).toBe(1);
    expect(gauge.element.querySelectorAll('path')).toHaveLength(2);
    expect(gauge.element.getAttribute('aria-label')).toBe('Wie groß alles ist');
    Reflect.deleteProperty(window, 'matchMedia');
  });

  it('grows as evenly as the phone is moved', () => {
    expect(sizeExactness(0)).toBe(0);
    expect(sizeExactness(1)).toBe(1);
    expect(sizeExactness(0.5)).toBeCloseTo(0.091, 3);
    expect(sizeExactness(1.2)).toBe(1);
  });
});
