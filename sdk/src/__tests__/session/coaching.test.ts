/**
 * Coaching: which advice a session as it stands calls for, the most
 * pressing first, and how advice is settled in time so that it neither
 * flickers nor lingers.
 */

import { Object3D } from 'three';
import {
  Coaching,
  COACHING_GONE_AFTER_MS,
  COACHING_SETTLE_MS,
  COACHING_SHOWN_AT_LEAST_MS,
  COACHING_WORDS,
  HEADSET_COACHING_WORDS,
  SettledAdvice,
  adviceFor,
  coachingState,
  slowDownAdvice,
} from '../../session/coaching';
import { TOO_FAST_DEG_PER_S } from '../../session/turning';
import type { CoachedSession, CoachingAdvice, CoachingState } from '../../session/coaching';

/** An engine session tracking well, with a map, nothing held, nothing found. */
function engine(extra: Partial<CoachingState> = {}): CoachingState {
  return {
    backend: 'engine',
    tracking: 'tracking',
    mapPoints: 120,
    held: 0,
    unlocated: 0,
    surfacesReported: true,
    level: 0,
    upright: 0,
    units: 'assumed',
    metresWaitingFor: 'motion',
    metresProgress: 0,
    turnRate: 20,
    ...extra,
  };
}

function webxr(extra: Partial<CoachingState> = {}): CoachingState {
  return engine({ backend: 'webxr', mapPoints: null, units: 'metres', metresWaitingFor: '', ...extra });
}

const topic = (advice: CoachingAdvice | null) => (advice ? advice.topic : null);

describe('the advice a session calls for', () => {
  it('asks to slow down while the phone turns too fast, before anything else', () => {
    const fast = { turnRate: TOO_FAST_DEG_PER_S + 30 };
    expect(topic(adviceFor(engine(fast)))).toBe('tooFast');
    expect(adviceFor(engine(fast))?.words).toBe('Slow down: the phone is moving too fast to follow.');
    expect(adviceFor(engine(fast))?.progress).toBeNull();
    // Whatever else is wanted: the smeared picture is the cause.
    expect(topic(adviceFor(engine({ ...fast, tracking: 'lost', held: 1, unlocated: 1, mapPoints: 0 })))).toBe('tooFast');
    expect(topic(adviceFor(webxr({ ...fast, tracking: 'starting' })))).toBe('tooFast');
    expect(topic(adviceFor(engine({ turnRate: TOO_FAST_DEG_PER_S })))).toBe('tooFast');
    // Below it, or not known: nothing to say about it.
    expect(adviceFor(engine({ turnRate: TOO_FAST_DEG_PER_S - 1 }))).toBeNull();
    expect(adviceFor(engine({ turnRate: null }))).toBeNull();
    expect(adviceFor(engine(fast), { words: { tooFast: 'Easy now.' } })?.words).toBe('Easy now.');
  });

  it('gives the advice to slow down by itself, for pages that drive the engine themselves', () => {
    expect(slowDownAdvice(null)).toBeNull();
    expect(slowDownAdvice(undefined)).toBeNull();
    expect(slowDownAdvice(TOO_FAST_DEG_PER_S - 0.5)).toBeNull();
    expect(slowDownAdvice(TOO_FAST_DEG_PER_S)).toEqual({ topic: 'tooFast', words: COACHING_WORDS.tooFast, progress: null });
    expect(slowDownAdvice(200, 'Slower, please.')?.words).toBe('Slower, please.');
    expect(slowDownAdvice(200, { words: 'Slower, please.' })?.words).toBe('Slower, please.');
  });

  it('goes by the frames the tracker keeps up with, where the page says: 3 degrees a frame, 90 degrees a second at most', () => {
    // At 30 frames a second and more, as without a frame rate.
    expect(slowDownAdvice(89.9, { framesPerSecond: 30 })).toBeNull();
    expect(topic(slowDownAdvice(90, { framesPerSecond: 30 }))).toBe('tooFast');
    expect(slowDownAdvice(89.9, { framesPerSecond: 60 })).toBeNull();
    // Fewer frames: the picture moves further between two of them.
    expect(slowDownAdvice(59.9, { framesPerSecond: 20 })).toBeNull();
    expect(topic(slowDownAdvice(60, { framesPerSecond: 20 }))).toBe('tooFast');
    expect(slowDownAdvice(44.9, { framesPerSecond: 15 })).toBeNull();
    expect(topic(slowDownAdvice(45, { framesPerSecond: 15 }))).toBe('tooFast');
    expect(slowDownAdvice(14.9, { framesPerSecond: 5 })).toBeNull();
    expect(topic(slowDownAdvice(15, { framesPerSecond: 5 }))).toBe('tooFast');
    expect(slowDownAdvice(15, { framesPerSecond: 5, words: 'Slower.' })?.words).toBe('Slower.');
    // Not known: 90.
    expect(slowDownAdvice(60, { framesPerSecond: null })).toBeNull();
    expect(slowDownAdvice(60, {})).toBeNull();
  });

  it('on the engine, asks to slow down by the frames its tracker keeps up with; on the browser\'s AR, from 90 degrees a second', () => {
    const at = (fps: number | null, turnRate: number) => topic(adviceFor(engine({ turnRate, trackingRate: fps })));
    expect([at(30, 89), at(30, 90)]).toEqual([null, 'tooFast']);
    expect([at(20, 59), at(20, 60)]).toEqual([null, 'tooFast']);
    expect([at(15, 44), at(15, 45)]).toEqual([null, 'tooFast']);
    expect([at(5, 14), at(5, 15)]).toEqual([null, 'tooFast']);
    // Not yet known, or left out of a page's own state: 90.
    expect([at(null, 89), at(null, 90)]).toEqual([null, 'tooFast']);
    expect(topic(adviceFor(engine({ turnRate: 60 })))).toBeNull();
    // The browser's AR keeps up with its own frames, whatever a state says.
    expect(topic(adviceFor(webxr({ turnRate: 60, trackingRate: 5 })))).toBeNull();
    expect(topic(adviceFor(webxr({ turnRate: 90, trackingRate: 5 })))).toBe('tooFast');
  });

  it('never asks to slow down in the desktop preview, which says no turn rate', () => {
    const preview = engine({ backend: 'preview', mapPoints: null, units: 'metres', metresWaitingFor: '', turnRate: null, trackingRate: null });
    expect(adviceFor(preview)).toBeNull();
  });

  it('asks for detail while the engine has too few points', () => {
    expect(topic(adviceFor(engine({ tracking: 'lost' })))).toBe('detail');
    expect(topic(adviceFor(engine({ tracking: 'limited' })))).toBe('detail');
    expect(adviceFor(engine({ tracking: 'lost' }))?.words).toBe(COACHING_WORDS.detail);
    expect(adviceFor(engine())).toBeNull();
  });

  it('asks for a little travel while the engine has no map, unless the page says not to', () => {
    expect(topic(adviceFor(engine({ mapPoints: 0 })))).toBe('depth');
    expect(adviceFor(engine({ mapPoints: 0 }), { depth: false })).toBeNull();
    // The browser maps by itself.
    expect(adviceFor(webxr({ mapPoints: 0 }))).toBeNull();
  });

  it('asks to look back while something placed is not located, before anything but the tracker itself', () => {
    expect(topic(adviceFor(engine({ held: 2, unlocated: 1, mapPoints: 0 })))).toBe('lookBack');
    expect(topic(adviceFor(engine({ held: 2, unlocated: 1, tracking: 'lost' })))).toBe('detail');
    expect(adviceFor(engine({ held: 2, unlocated: 0 }))).toBeNull();
    expect(topic(adviceFor(webxr({ held: 1, unlocated: 1 })))).toBe('lookBack');
  });

  it('asks for the kind of surface the page places things on, until one is found', () => {
    const level = adviceFor(engine(), { surfaces: 'level' });
    expect(topic(level)).toBe('surfaces');
    expect(level?.words).toMatch(/floor or a table/);
    expect(adviceFor(engine({ level: 1 }), { surfaces: 'level' })).toBeNull();
    // A wall is not what a page of level surfaces wants, nor a floor what a page of walls wants.
    expect(topic(adviceFor(engine({ upright: 2 }), { surfaces: 'level' }))).toBe('surfaces');
    expect(adviceFor(engine({ level: 3 }), { surfaces: 'upright' })?.words).toMatch(/wall/);
    expect(adviceFor(engine({ upright: 1 }), { surfaces: 'any' })).toBeNull();
    expect(adviceFor(webxr(), { surfaces: 'any' })?.words).toBe(COACHING_WORDS.surfaces);
    // Not where the browser's AR does not report surfaces: its hit tests land on them all the same.
    expect(adviceFor(webxr({ surfacesReported: false }), { surfaces: 'upright' })).toBeNull();
    // Surfaces are found in the map: the map is asked for first.
    expect(topic(adviceFor(engine({ mapPoints: 0 }), { surfaces: 'level' }))).toBe('depth');
  });

  it('asks for the motion that measures distances, with how far the measure has come', () => {
    const waiting = adviceFor(engine({ level: 1 }), { surfaces: 'level', metres: true });
    expect(waiting).toEqual({ topic: 'metres', words: COACHING_WORDS.metres, progress: 0 });
    const measuring = adviceFor(engine({ metresWaitingFor: '', metresProgress: 0.5 }), { metres: true });
    expect(measuring?.progress).toBe(0.5);
    // Not where nothing the person does would help, nor once measured, nor on WebXR.
    expect(adviceFor(engine({ metresWaitingFor: 'readings' }), { metres: true })).toBeNull();
    expect(adviceFor(engine({ metresWaitingFor: 'times' }), { metres: true })).toBeNull();
    expect(adviceFor(engine({ units: 'metres', metresWaitingFor: '' }), { metres: true })).toBeNull();
    expect(adviceFor(webxr(), { metres: true })).toBeNull();
    // Not unless the page wants distances.
    expect(adviceFor(engine())).toBeNull();
  });

  it('asks the browser\'s AR to be moved slowly until it tracks', () => {
    expect(topic(adviceFor(webxr({ tracking: 'starting' })))).toBe('slowly');
    expect(topic(adviceFor(webxr({ tracking: 'lost' })))).toBe('slowly');
    const limited = adviceFor(webxr({ tracking: 'limited' }));
    expect(topic(limited)).toBe('detail');
    expect(limited?.words).toMatch(/slowly/);
    expect(adviceFor(webxr())).toBeNull();
  });

  it('on a headset never asks to slow down, and speaks of looking and pointing, not of a phone', () => {
    const headset = (extra: Partial<CoachingState> = {}) => webxr({ worldSpace: true, ...extra });
    // A head turned fast is followed by the headset itself.
    expect(adviceFor(headset({ turnRate: TOO_FAST_DEG_PER_S + 90 }))).toBeNull();
    expect(topic(adviceFor(webxr({ worldSpace: false, turnRate: TOO_FAST_DEG_PER_S + 90 })))).toBe('tooFast');
    expect(adviceFor(headset({ tracking: 'starting' }))?.words).toBe('Look slowly round the room.');
    expect(adviceFor(headset({ tracking: 'limited' }))?.words).toBe('Look at something with more detail, in good light.');
    expect(adviceFor(headset({ held: 1, unlocated: 1 }))?.words).toBe('Look back at where you placed things.');
    expect(adviceFor(headset(), { surfaces: 'level' })?.words).toBe('Point a controller at the floor or a table.');
    expect(adviceFor(headset(), { surfaces: 'upright' })?.words).toBe('Point a controller at a wall.');
    expect(adviceFor(headset(), { surfaces: 'any' })?.words).toBe('Point a controller at a floor, a table or a wall.');
    // None of the usual words on a headset speaks of a phone or a camera.
    for (const words of Object.values(HEADSET_COACHING_WORDS)) expect(words).not.toMatch(/phone|camera/);
    // The page's own words still go first.
    expect(adviceFor(headset({ held: 1, unlocated: 1 }), { words: { lookBack: 'Look back at the heart.' } })?.words).toBe('Look back at the heart.');
    // The engine is never a headset's.
    expect(topic(adviceFor(engine({ worldSpace: true, turnRate: TOO_FAST_DEG_PER_S + 30 })))).toBe('tooFast');
  });

  it('in VR aimed by looking and pinching, speaks of looking', () => {
    const vr = (extra: Partial<CoachingState> = {}) => webxr({ backend: 'vr', worldSpace: true, gaze: true, ...extra });
    expect(adviceFor(vr(), { surfaces: 'level' })?.words).toBe('Look at the floor or a table.');
    expect(adviceFor(vr(), { surfaces: 'upright' })?.words).toBe('Look at a wall.');
    expect(adviceFor(vr(), { surfaces: 'any' })?.words).toBe('Look at a floor, a table or a wall.');
    // The room never loses its place for want of detail.
    expect(adviceFor(vr({ tracking: 'limited' }))).toBeNull();
    // With a controller to aim, as a headset's AR.
    expect(adviceFor(vr({ gaze: false }), { surfaces: 'level' })?.words).toBe('Point a controller at the floor or a table.');
  });

  it('uses the page\'s own words where it gives them', () => {
    const advice = adviceFor(engine({ held: 1, unlocated: 1 }), { words: { lookBack: 'Point the camera back at the picture.' } });
    expect(advice?.words).toBe('Point the camera back at the picture.');
  });
});

describe('a session as coaching reads it', () => {
  it('counts surfaces by kind and what is held but not located', () => {
    const [a, b, c] = [new Object3D(), new Object3D(), new Object3D()];
    const session: CoachedSession = {
      running: true,
      backend: 'engine',
      tracking: 'tracking',
      can: { surfaces: true },
      details: { mapPoints: 40, metresWaitingFor: 'motion', metresProgress: 0.25 },
      units: 'assumed',
      surfaces: [{ upright: false }, { upright: true }, { upright: true }],
      held: [a, b, c],
      located: (object) => object !== b,
      turnRate: 35,
      trackingRate: 8.5,
    };
    expect(coachingState(session)).toEqual({
      backend: 'engine',
      tracking: 'tracking',
      mapPoints: 40,
      held: 3,
      unlocated: 1,
      surfacesReported: true,
      level: 1,
      upright: 2,
      units: 'assumed',
      metresWaitingFor: 'motion',
      metresProgress: 0.25,
      turnRate: 35,
      trackingRate: 8.5,
      worldSpace: false,
      gaze: false,
      roomEmpty: false,
    });
    // A headset's view: says so.
    expect(coachingState({ ...session, backend: 'webxr', can: { surfaces: true, worldSpace: true } }).worldSpace).toBe(true);
    // In VR: aimed by looking until a controller points, and while a look-and-pinch lasts.
    const inVR = { ...session, backend: 'vr' as const, can: { surfaces: true, worldSpace: true } };
    const ray = { id: 1, origin: [0, 0, 0] as [number, number, number], direction: [0, 0, -1] as [number, number, number], hand: 'right' as const };
    expect(coachingState({ ...inVR, pointer: () => null }).gaze).toBe(true);
    expect(coachingState({ ...inVR, pointer: () => ({ ...ray, transient: true }) }).gaze).toBe(true);
    expect(coachingState({ ...inVR, pointer: () => ray }).gaze).toBe(false);
    expect(coachingState({ ...session, backend: 'webxr', pointer: () => null }).gaze).toBe(false);
    // A session that does not say how fast the phone turns never asks to slow down.
    const { turnRate: _unsaid, ...older } = session;
    expect(coachingState(older).turnRate).toBeNull();
    // One that does not say how many frames a second it tracks: 90 degrees a second.
    const { trackingRate: _untold, ...noRate } = session;
    expect(coachingState(noRate).trackingRate).toBeNull();
  });
});

describe('advice settled in time', () => {
  const detail: CoachingAdvice = { topic: 'detail', words: COACHING_WORDS.detail, progress: null };
  const lookBack: CoachingAdvice = { topic: 'lookBack', words: COACHING_WORDS.lookBack, progress: null };
  const metres = (progress: number): CoachingAdvice => ({ topic: 'metres', words: COACHING_WORDS.metres, progress });
  const idle: CoachedSession = {
    running: true,
    backend: 'engine',
    tracking: 'tracking',
    can: { surfaces: true },
    details: null,
    units: 'assumed',
    surfaces: [],
    held: [],
    located: () => true,
  };

  it('shows the advice to slow down at once, and keeps it long enough to be read', () => {
    const tooFast = slowDownAdvice(TOO_FAST_DEG_PER_S + 50)!;
    const coaching = new Coaching(idle);
    coaching.settle(detail, 0);
    // In place of advice still settling, from the first frame it is wanted.
    expect(coaching.settle(tooFast, 400)).toEqual(tooFast);
    // The swing is over in half a second; the words stay.
    expect(coaching.settle(null, 900)).toEqual(tooFast);
    expect(coaching.settle(detail, 400 + COACHING_SHOWN_AT_LEAST_MS - 1)).toEqual(tooFast);
    expect(coaching.settle(detail, 400 + COACHING_SHOWN_AT_LEAST_MS + COACHING_SETTLE_MS.detail)).toEqual(detail);
  });

  it('settles a page\'s own advice without a session', () => {
    const tooFast = slowDownAdvice(TOO_FAST_DEG_PER_S + 50)!;
    const settled = new SettledAdvice();
    expect(settled.settle(tooFast, 0)).toEqual(tooFast);
    expect(settled.settle(null, COACHING_SHOWN_AT_LEAST_MS - 1)).toEqual(tooFast);
    expect(settled.settle(null, COACHING_SHOWN_AT_LEAST_MS + COACHING_GONE_AFTER_MS)).toBeNull();
    expect(settled.advice).toBeNull();
    expect(settled.settle(tooFast, 10000)).toEqual(tooFast);
    settled.reset();
    expect(settled.advice).toBeNull();
  });

  it('shows advice only once it has been wanted for a moment', () => {
    const coaching = new Coaching(idle);
    expect(coaching.settle(detail, 0)).toBeNull();
    expect(coaching.settle(detail, COACHING_SETTLE_MS.detail - 1)).toBeNull();
    expect(coaching.settle(detail, COACHING_SETTLE_MS.detail)).toEqual(detail);
    expect(coaching.advice).toEqual(detail);
  });

  it('starts the wait again after a break', () => {
    const coaching = new Coaching(idle);
    coaching.settle(detail, 0);
    coaching.settle(null, 500);
    // Wanted again from here.
    const back = 600;
    expect(coaching.settle(detail, back)).toBeNull();
    expect(coaching.settle(detail, back + COACHING_SETTLE_MS.detail - 1)).toBeNull();
    expect(coaching.settle(detail, back + COACHING_SETTLE_MS.detail)).toEqual(detail);
  });

  it('keeps advice shown for a while, and through a brief break', () => {
    const coaching = new Coaching(idle);
    const shownAt = COACHING_SETTLE_MS.detail;
    coaching.settle(detail, 0);
    coaching.settle(detail, shownAt);
    // No longer wanted, but shown only a moment ago.
    expect(coaching.settle(null, shownAt + 100)).toEqual(detail);
    expect(coaching.settle(null, shownAt + COACHING_SHOWN_AT_LEAST_MS - 1)).toEqual(detail);
    expect(coaching.settle(null, shownAt + COACHING_SHOWN_AT_LEAST_MS)).toBeNull();

    // Shown long ago and wanted until a moment ago: a brief break does not hide it.
    const later = new Coaching(idle);
    later.settle(detail, 0);
    later.settle(detail, shownAt);
    later.settle(detail, 10_000);
    expect(later.settle(null, 10_000 + COACHING_GONE_AFTER_MS - 1)).toEqual(detail);
    expect(later.settle(detail, 10_000 + COACHING_GONE_AFTER_MS)).toEqual(detail);
    // A page held up between two updates: no time unwanted yet.
    expect(later.settle(null, 20_000)).toEqual(detail);
    expect(later.settle(null, 20_000 + COACHING_GONE_AFTER_MS - 1)).toEqual(detail);
    expect(later.settle(null, 20_000 + COACHING_GONE_AFTER_MS)).toBeNull();
  });

  it('keeps the advice to slow down through a page held up while the phone turns', () => {
    const settled = new SettledAdvice();
    const tooFast = slowDownAdvice(150)!;
    for (let t = 0; t <= 2500; t += 16) settled.settle(tooFast, t);
    // The page is held up for a second; the first frame after it finds no
    // fresh reading of the turn yet...
    expect(settled.settle(slowDownAdvice(null), 3500)).toEqual(tooFast);
    // ...and the next, one.
    expect(settled.settle(tooFast, 3516)).toEqual(tooFast);
    // Let go once the turn has stopped for 0.7 s of frames.
    let t = 3516;
    while (t < 3516 + COACHING_GONE_AFTER_MS) {
      t += 16;
      expect(settled.settle(slowDownAdvice(0), t)).toEqual(tooFast);
    }
    expect(settled.settle(slowDownAdvice(0), t + 16)).toBeNull();
  });

  it('puts other advice in its place once that has settled', () => {
    const coaching = new Coaching(idle);
    coaching.settle(lookBack, 0);
    coaching.settle(lookBack, COACHING_SETTLE_MS.lookBack);
    // Still wanted a frame ago; then the tracker loses its points, and for a
    // moment the old advice stands.
    const lost = 5000;
    coaching.settle(lookBack, lost - 16);
    expect(coaching.settle(detail, lost)).toEqual(lookBack);
    expect(coaching.settle(detail, lost + COACHING_SETTLE_MS.detail)).toEqual(detail);
  });

  it('gives the advice shown as it now stands', () => {
    const coaching = new Coaching(idle);
    coaching.settle(metres(0), 0);
    expect(coaching.settle(metres(0.25), COACHING_SETTLE_MS.metres)?.progress).toBe(0.25);
    expect(coaching.settle(metres(0.5), COACHING_SETTLE_MS.metres + 100)?.progress).toBe(0.5);
  });

  it('reads the session in each update, and says nothing while it does not run', () => {
    const held = new Object3D();
    let located = false;
    let running = true;
    const session: CoachedSession = {
      get running() {
        return running;
      },
      backend: 'engine',
      tracking: 'tracking',
      can: { surfaces: true },
      details: { mapPoints: 80, metresWaitingFor: 'readings', metresProgress: 0 },
      units: 'assumed',
      surfaces: [],
      held: [held],
      located: () => located,
    };
    const coaching = new Coaching(session, { words: { lookBack: 'Point the camera back at the picture.' } });
    expect(coaching.update(0)).toBeNull();
    expect(coaching.update(COACHING_SETTLE_MS.lookBack)?.words).toBe('Point the camera back at the picture.');
    located = true;
    expect(coaching.update(COACHING_SETTLE_MS.lookBack + 100)).not.toBeNull();
    expect(coaching.update(60_000)).toBeNull();
    located = false;
    coaching.update(70_000);
    running = false;
    expect(coaching.update(70_000 + COACHING_SETTLE_MS.lookBack)).toBeNull();
    expect(coaching.advice).toBeNull();
  });

  it('asks a slow tracker\'s phone to slow down sooner, by the frames the session says it keeps up with', () => {
    let trackingRate: number | null = 30;
    const session: CoachedSession = {
      running: true,
      backend: 'engine',
      tracking: 'tracking',
      can: { surfaces: true },
      details: { mapPoints: 80, metresWaitingFor: '', metresProgress: 0 },
      units: 'assumed',
      surfaces: [],
      held: [],
      located: () => true,
      turnRate: 40,
      get trackingRate() {
        return trackingRate;
      },
    };
    const coaching = new Coaching(session);
    expect(coaching.update(0)).toBeNull();
    // At 10 frames a second, 40 degrees a second is 4 degrees a frame.
    trackingRate = 10;
    expect(coaching.update(100)?.topic).toBe('tooFast');
  });
});
