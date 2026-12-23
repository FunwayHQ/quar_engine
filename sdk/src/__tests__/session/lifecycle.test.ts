/**
 * Starting and ending a session on the browser's AR, and what its taps and
 * lines of sight do, against a stand-in for the browser's session. The real
 * thing is tried in the site's tests, on IWER; what is here is what an
 * emulator does not do by itself: a view closed as it opens, an end asked
 * for while the browser still asks the person, a tap on a page shown over
 * the view.
 */

import * as THREE from 'three';
import { ARSession } from '../../session/ARSession';
import { startCamera, watchCamera } from '../../session/engine/camera';
import type { ARPressTaker, ARSessionOptions } from '../../session/types';

const later = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

type XREvent = Event & { inputSource?: unknown; frame?: unknown };

/** A stand-in for the browser's AR session. */
class SessionStandIn extends EventTarget {
  ended = 0;
  readonly inputSources: unknown[] = [];
  readonly asked: Array<{ offsetRay?: { direction: { x: number; y: number; z: number } } }> = [];
  cancelled = 0;
  domOverlayState: { type: string } | null;
  requestLightProbe?: () => Promise<unknown>;

  constructor(readonly enabledFeatures: string[] = ['hit-test', 'anchors', 'dom-overlay'], readonly interactionMode = 'screen-space') {
    super();
    this.domOverlayState = enabledFeatures.includes('dom-overlay') ? { type: 'screen' } : null;
  }

  requestReferenceSpace(type: string) {
    return Promise.resolve({ type });
  }

  requestHitTestSource(options: { offsetRay?: { direction: { x: number; y: number; z: number } } }) {
    this.asked.push(options);
    return Promise.resolve({ cancel: () => { this.cancelled += 1; } });
  }

  async end() {
    this.ended += 1;
    this.dispatchEvent(new Event('end'));
  }

  /** An input source does something ('selectstart', 'select', 'selectend'). */
  input(type: string, inputSource: unknown, frame: unknown) {
    const event = new Event(type) as XREvent;
    Object.assign(event, { inputSource, frame });
    this.dispatchEvent(event);
  }
}

const placed = (p = [0, 0, 0]) => ({
  position: { x: p[0], y: p[1], z: p[2] },
  orientation: { x: 0, y: 0, z: 0, w: 1 },
  inverse: { matrix: new Float32Array(new THREE.Matrix4().makeTranslation(-p[0], -p[1], -p[2]).elements) },
});
const projection = (width: number, height: number) => new Float32Array(new THREE.PerspectiveCamera(60, width / height, 0.1, 100).projectionMatrix.elements);

function frameOf(session: SessionStandIn, view = projection(9, 16), planes?: Set<unknown>) {
  return {
    session,
    detectedPlanes: planes,
    getViewerPose: () => ({ transform: placed(), emulatedPosition: false, views: [{ projectionMatrix: view, transform: placed() }] }),
    getHitTestResults: () => [],
    getPose: () => ({ transform: placed(), emulatedPosition: false }),
  };
}

type Loop = (time: number, frame?: unknown) => void;

async function sessionOn(grant: () => Promise<SessionStandIn>, extra: Partial<ARSessionOptions> = {}) {
  Object.defineProperty(navigator, 'xr', { configurable: true, value: { isSessionSupported: () => Promise.resolve(true), requestSession: grant } });
  const loop: { now: Loop | null } = { now: null };
  const renderer = {
    setAnimationLoop: (given: Loop | null) => { loop.now = given; },
    render: jest.fn(),
    setSize: jest.fn(),
    getContext: () => ({}),
    getRenderTarget: () => null,
    setRenderTarget: jest.fn(),
    resetState: jest.fn(),
    xr: { enabled: false, setReferenceSpaceType: jest.fn(), setSession: () => Promise.resolve(), getReferenceSpace: () => ({ local: true }) },
  };
  const session = await ARSession.create({
    renderer: renderer as unknown as THREE.WebGLRenderer,
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(),
    stage: document.createElement('div'),
    prefer: 'webxr',
    ...extra,
  } as ARSessionOptions);
  return { session, renderer, loop };
}

beforeEach(() => {
  (globalThis as Record<string, unknown>).XRRay = class {
    constructor(readonly origin: unknown, readonly direction: unknown) {}
  };
});

afterEach(() => {
  Object.defineProperty(navigator, 'xr', { value: undefined, configurable: true });
  delete (globalThis as Record<string, unknown>).XRRay;
  jest.restoreAllMocks();
});

describe('ending a session that is still starting', () => {
  it('ends the AR view as soon as the browser has granted it, and start() says so', async () => {
    const browsers = new SessionStandIn();
    let grant: () => void = () => undefined;
    const { session, loop, renderer } = await sessionOn(() => new Promise((resolve) => { grant = () => resolve(browsers); }));
    const ends = jest.fn();
    session.onEnd(ends);
    const started = session.start();
    const refused = expect(started).rejects.toThrow('ended before it had started');
    await later();
    const ended = session.end();
    grant();
    await refused;
    await ended;
    expect(session.running).toBe(false);
    expect(browsers.ended).toBe(1);
    expect(loop.now).toBeNull();
    expect(renderer.xr.enabled).toBe(false);
    // It never ran, so there is no end of it to tell.
    expect(ends).not.toHaveBeenCalled();
  });

  it('gives whoever starts it twice the same start', async () => {
    const browsers = new SessionStandIn();
    const asked = jest.fn(() => Promise.resolve(browsers));
    const { session } = await sessionOn(asked);
    await Promise.all([session.start(), session.start()]);
    expect(asked).toHaveBeenCalledTimes(1);
    expect(session.running).toBe(true);
  });

  it('does not run where the person closes the view while it opens, nor start the engine in its place', async () => {
    const browsers = new SessionStandIn(['hit-test', 'light-estimation', 'dom-overlay']);
    browsers.requestLightProbe = async () => {
      await later(10);
      throw new Error('InvalidStateError');
    };
    const { session, loop } = await sessionOn(() => Promise.resolve(browsers), { prefer: 'auto' });
    const started = session.start();
    const refused = expect(started).rejects.toThrow('closed before it had started');
    await later(2);
    await browsers.end();
    await refused;
    expect([session.running, session.backend, loop.now]).toEqual([false, 'webxr', null]);
    // It can be started again.
    const next = new SessionStandIn();
    Object.assign(navigator.xr as object, { requestSession: () => Promise.resolve(next) });
    await session.start();
    expect(session.running).toBe(true);
  });

  it('rejects with what a callback threw in a frame drawn meanwhile, and ends the view', async () => {
    const browsers = new SessionStandIn(['hit-test', 'light-estimation', 'dom-overlay']);
    browsers.requestLightProbe = async () => {
      await later(10);
      return {};
    };
    const { session, loop } = await sessionOn(() => Promise.resolve(browsers));
    const callback = jest.fn(() => { throw new Error('the page\'s own'); });
    session.onFrame(callback);
    const refused = expect(session.start()).rejects.toThrow('the page\'s own');
    await later(2);
    loop.now?.(16, frameOf(browsers));
    loop.now?.(32, frameOf(browsers));
    await refused;
    expect(callback).toHaveBeenCalledTimes(1);
    expect([session.running, browsers.ended, loop.now]).toEqual([false, 1, null]);
  });

  it('started again from onEnd, runs', async () => {
    const first = new SessionStandIn();
    const second = new SessionStandIn();
    const given = [first, second];
    const { session, loop } = await sessionOn(() => Promise.resolve(given.shift() as SessionStandIn));
    await session.start();
    let again: Promise<void> | null = null;
    session.onEnd(() => { again ??= session.start(); });
    await session.end();
    await again;
    await later(2);
    expect(session.running).toBe(true);
    expect(loop.now).not.toBeNull();
    expect([first.ended, second.ended]).toEqual([1, 0]);
  });
});

describe('taps and lines of sight on the browser\'s AR', () => {
  const finger = { targetRayMode: 'screen', targetRaySpace: {}, handedness: 'none' };
  const taker = (): ARPressTaker & { pressStart: jest.Mock; pressEnd: jest.Mock } => ({ meets: () => 1, pressStart: jest.fn(() => true), pressEnd: jest.fn() });

  it.each([
    ['a phone\'s tap is the page\'s own where the page is shown over the view', ['hit-test', 'dom-overlay'], 0, 1],
    ['a press taker has it where the page is not', ['hit-test'], 1, 0],
  ])('%s', async (_what, features, taken, selects) => {
    const browsers = new SessionStandIn(features as string[]);
    const { session, loop } = await sessionOn(() => Promise.resolve(browsers));
    await session.start();
    const press = taker();
    session.takePresses(press);
    const select = jest.fn();
    session.onSelect(select);
    const frame = frameOf(browsers);
    loop.now?.(16, frame);
    for (const type of ['selectstart', 'select', 'selectend']) browsers.input(type, finger, frame);
    expect(press.pressStart).toHaveBeenCalledTimes(taken as number);
    expect(press.pressEnd).toHaveBeenCalledTimes(taken as number);
    expect(select).toHaveBeenCalledTimes(selects as number);
  });

  it('asks afresh for a point of the screen once the phone is turned, and keeps the middle\'s', async () => {
    const browsers = new SessionStandIn();
    const { session, loop } = await sessionOn(() => Promise.resolve(browsers));
    session.onFrame(() => { session.hitTest(0.5, 0.75); });
    await session.start();
    let time = 0;
    const draw = (count: number, view: Float32Array) => {
      for (let i = 0; i < count; i += 1) loop.now?.((time += 16), frameOf(browsers, view));
    };
    const down = () => browsers.asked.filter((each) => each.offsetRay).map((each) => {
      const { x, y, z } = (each.offsetRay as { direction: { x: number; y: number; z: number } }).direction;
      return Math.round((Math.atan2(-y, Math.hypot(x, z)) * 1800) / Math.PI) / 10;
    });
    draw(20, projection(9, 16));
    await later();
    expect(down()).toEqual([16.1]);
    // A lens that focuses is no turn.
    draw(20, projection(9.1, 16));
    expect(down()).toHaveLength(1);
    const wide = new Float32Array(new THREE.PerspectiveCamera(36, 16 / 9, 0.1, 100).projectionMatrix.elements);
    draw(20, wide);
    await later();
    expect(down()).toEqual([16.1, 9.2]);
    expect(browsers.cancelled).toBe(1);
    expect(browsers.asked.filter((each) => !each.offsetRay)).toHaveLength(1);
  });

  it('works a plane out again only when it has changed', async () => {
    const browsers = new SessionStandIn(['hit-test', 'plane-detection', 'dom-overlay']);
    const { session, loop } = await sessionOn(() => Promise.resolve(browsers));
    await session.start();
    let read = 0;
    const plane = {
      lastChangedTime: 1,
      orientation: 'horizontal',
      semanticLabel: 'Table',
      planeSpace: {},
      get polygon() {
        read += 1;
        return [[0, 0], [1, 0], [1, 2], [0, 2]].map(([x, z]) => ({ x, y: 0, z }));
      },
    };
    const planes = new Set([plane]);
    const seen = (time: number) => {
      let surfaces: unknown[] = [];
      const off = session.onFrame(() => { surfaces = session.surfaces; });
      loop.now?.(time, frameOf(browsers, undefined, planes));
      off();
      return surfaces;
    };
    const [first] = seen(16) as Array<{ changed: number; area: number; label: string }>;
    expect([first.area, first.label, first.changed]).toEqual([2, 'table', 0]);
    expect(seen(32)[0]).toBe(first);
    expect(read).toBe(1);
    plane.lastChangedTime = 2;
    expect((seen(48)[0] as { changed: number }).changed).toBe(1);
    expect(read).toBe(2);
  });
});

describe('a camera that is taken away', () => {
  const setUp = () => {
    const track = Object.assign(new EventTarget(), { stop: jest.fn() });
    const stream = { getVideoTracks: () => [track], getTracks: () => [track] } as unknown as MediaStream;
    const video = document.createElement('video');
    const play = jest.fn(() => Promise.resolve());
    let paused = false;
    Object.defineProperty(video, 'paused', { get: () => paused });
    video.play = play;
    return { track, stream, video, play, pause: () => { paused = true; } };
  };

  it('is told once, in words for people', () => {
    const { track, stream, video } = setUp();
    const gone = jest.fn();
    watchCamera(video, stream, gone);
    track.dispatchEvent(new Event('ended'));
    track.dispatchEvent(new Event('ended'));
    expect(gone).toHaveBeenCalledTimes(1);
    expect(gone.mock.calls[0][0].message).toContain('another app or a call');
  });

  it('is played on when it is back, or the page is, if the browser left it paused', () => {
    const { track, stream, video, play, pause } = setUp();
    const stop = watchCamera(video, stream, jest.fn());
    track.dispatchEvent(new Event('unmute'));
    expect(play).not.toHaveBeenCalled();
    pause();
    track.dispatchEvent(new Event('unmute'));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(play).toHaveBeenCalledTimes(2);
    stop();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(play).toHaveBeenCalledTimes(2);
  });

  it('is not asked for on a page that may not have one', async () => {
    await expect(startCamera()).rejects.toThrow('secure page');
  });
});
