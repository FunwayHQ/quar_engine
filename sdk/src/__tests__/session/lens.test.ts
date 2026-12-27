/**
 * The camera's field of view: the one set, the one the engine found on this
 * device before, and what a new tracker is told of it.
 */

import { FIELD_OF_VIEW_KEY, cameraFieldOfView, lensMayBeOff, newTracker, noteLens, setCameraFieldOfView } from '../../session/engine/tracker';
import type { EngineModule } from '../../session/engine/tracker';

const kept = new Map<string, string>();
const heard: string[] = [];

/** As much of the engine's tracker as is asked here. */
class StandIn {
  set_field_of_view(degrees: number): boolean {
    heard.push(`lens ${degrees}`);
    return true;
  }

  set_finding_the_lens(within: number): void {
    heard.push(`finds within ${within}`);
  }
}

const engine = { Tracker6DoFHandle: StandIn } as unknown as EngineModule;

/** So many frames of a tracker that says this of its lens. */
function frames(count: number, degrees: number, doubt: number, tracker = { degrees, doubt, get_field_of_view: () => tracker.degrees, lens_doubt: () => tracker.doubt }) {
  Object.assign(tracker, { degrees, doubt });
  for (let i = 0; i < count; i += 1) noteLens(tracker);
  return tracker;
}

beforeEach(() => {
  kept.clear();
  heard.length = 0;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) },
  });
});

afterEach(() => {
  delete (globalThis as { localStorage?: unknown }).localStorage;
});

describe('the lens', () => {
  it('is a guess of 70 degrees until one is found, and then that one, and as sure as the engine was of it', () => {
    expect([cameraFieldOfView(), lensMayBeOff()]).toEqual([70, 0.05]);
    frames(30, 66.234, 0.02147);
    expect([cameraFieldOfView(), lensMayBeOff()]).toEqual([66.23, 0.0215]);
  });

  it('is the one set for this device, whatever is found, and no other is looked for', () => {
    setCameraFieldOfView(74);
    frames(30, 66, 0.02);
    expect(kept.get(FIELD_OF_VIEW_KEY)).toBe('74');
    expect([cameraFieldOfView(), lensMayBeOff()]).toEqual([74, 0]);
  });

  it('is not kept until it is found, nor where it cannot be a camera\'s', () => {
    frames(60, 66, NaN);
    frames(60, 4, 0.02);
    expect([cameraFieldOfView(), lensMayBeOff()]).toEqual([70, 0.05]);
  });

  it('is kept again as the engine makes more of it', () => {
    const tracker = frames(30, 68, 0.03);
    frames(29, 67.1, 0.02, tracker);
    expect(cameraFieldOfView()).toBe(68);
    frames(1, 67.1, 0.02, tracker);
    expect([cameraFieldOfView(), lensMayBeOff()]).toEqual([67.1, 0.02]);
  });

  it('is looked for 2% either way at the least, however sure the engine was of it', () => {
    frames(30, 65.82, 0.0076);
    expect([cameraFieldOfView(), lensMayBeOff()]).toEqual([65.82, 0.02]);
  });

  it('does without a place to keep it, without sense in what is kept, and without an engine that finds it', () => {
    kept.set('quar.lensFound', 'seventy');
    expect([cameraFieldOfView(), lensMayBeOff()]).toEqual([70, 0.05]);
    delete (globalThis as { localStorage?: unknown }).localStorage;
    frames(30, 66, 0.02);
    expect(cameraFieldOfView()).toBe(70);
    for (let i = 0; i < 30; i += 1) noteLens({ get_field_of_view: () => 66 });
  });
});

describe('a new tracker', () => {
  it('is told the lens, and looks for another only where it is asked to', () => {
    frames(30, 66, 0.02);
    newTracker(engine, 640, 480);
    newTracker(engine, 640, 480, 72);
    newTracker(engine, 640, 480, undefined, lensMayBeOff());
    expect(heard).toEqual(['lens 66', 'lens 72', 'lens 66', 'finds within 0.02']);
  });
});
