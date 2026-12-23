/**
 * The session's choice of back end, what it says before it starts, and
 * what happens when the browser's AR does not start.
 *
 * The browser and the renderer here are stand-ins. The session's work on a
 * real one is tested in the site's tests: on the engine with a camera in a
 * made-up room, on WebXR with IWER (an emulator of the WebXR interface that
 * others wrote).
 */

import * as THREE from 'three';
import { ARSession, preferenceFromAddress } from '../../session/ARSession';
import { ARSessionError } from '../../session/errors';
import { SurfaceOutlines } from '../../session/SurfaceOutlines';
import { captureTargetOptions, webxrSupported } from '../../session/webxr/WebXRBackend';
import type { ARFrame, ARHit, ARPointer, ARPressTaker, ARSessionOptions, ARSurface } from '../../session/types';

type XRStandIn = {
  isSessionSupported: jest.Mock;
  requestSession: jest.Mock;
};

function browserWithAR(supported: boolean | Error, requestSession: () => Promise<unknown> = () => Promise.reject(new DOMException('No', 'NotAllowedError'))): XRStandIn {
  const xr: XRStandIn = {
    isSessionSupported: jest.fn(() => (supported instanceof Error ? Promise.reject(supported) : Promise.resolve(supported))),
    requestSession: jest.fn(requestSession),
  };
  Object.defineProperty(navigator, 'xr', { value: xr, configurable: true });
  return xr;
}

function browserWithoutAR(): void {
  Object.defineProperty(navigator, 'xr', { value: undefined, configurable: true });
}

function options(extra: Partial<ARSessionOptions> = {}) {
  const renderer = {
    setAnimationLoop: jest.fn(),
    render: jest.fn(),
    setSize: jest.fn(),
    setPixelRatio: jest.fn(),
    xr: { enabled: false, setReferenceSpaceType: jest.fn(), setSession: jest.fn(), getReferenceSpace: jest.fn() },
  };
  return {
    renderer,
    options: {
      renderer: renderer as unknown as THREE.WebGLRenderer,
      scene: new THREE.Scene(),
      camera: new THREE.PerspectiveCamera(),
      stage: document.createElement('div'),
      ...extra,
    } as ARSessionOptions,
  };
}

afterEach(() => {
  browserWithoutAR();
  jest.restoreAllMocks();
});

describe('preferenceFromAddress', () => {
  it('reads ?tracking=engine, ?tracking=webxr and ?tracking=preview, and nothing else', () => {
    expect(preferenceFromAddress('?tracking=engine')).toBe('engine');
    expect(preferenceFromAddress('?a=1&tracking=webxr')).toBe('webxr');
    expect(preferenceFromAddress('?tracking=preview')).toBe('preview');
    expect(preferenceFromAddress('?tracking=other')).toBe('auto');
    expect(preferenceFromAddress('')).toBe('auto');
  });
});

describe('the desktop preview', () => {
  it('runs only where it is asked for, without asking the browser for its AR', async () => {
    const xr = browserWithAR(true);
    const preview = await ARSession.create(options({ prefer: 'preview' }).options);
    expect(preview.backend).toBe('preview');
    expect(xr.isSessionSupported).not.toHaveBeenCalled();
    expect(preview.units).toBe('metres');
    expect(preview.levelled).toBe(true);
    expect(preview.can.cameraPicture).toBe(false);
    // 'auto' takes the browser's AR where it has it, never the preview.
    expect((await ARSession.create(options().options)).backend).toBe('webxr');
    browserWithoutAR();
    expect((await ARSession.create(options().options)).backend).toBe('engine');
  });

  it('refuses a page that cannot do without the camera\'s picture', async () => {
    browserWithoutAR();
    const session = await ARSession.create(options({ prefer: 'preview', cameraPicture: 'needed' }).options);
    await expect(session.start()).rejects.toThrow('no camera picture');
    expect(session.running).toBe(false);
  });
});

describe('webxrSupported', () => {
  it('asks the browser for immersive AR', async () => {
    const xr = browserWithAR(true);
    await expect(webxrSupported()).resolves.toBe(true);
    expect(xr.isSessionSupported).toHaveBeenCalledWith('immersive-ar');
  });

  it('says no where the browser has no AR, or cannot say', async () => {
    browserWithoutAR();
    await expect(webxrSupported()).resolves.toBe(false);
    browserWithAR(false);
    await expect(webxrSupported()).resolves.toBe(false);
    browserWithAR(new Error('SecurityError'));
    await expect(webxrSupported()).resolves.toBe(false);
  });
});

describe('a photo\'s render target on the browser\'s AR', () => {
  const context = (attributes: WebGLContextAttributes | null) => ({ getContextAttributes: () => attributes });

  it('has a stencil buffer where the renderer\'s canvas has one', () => {
    expect(captureTargetOptions(context({ stencil: true }))).toEqual({ colorSpace: 'srgb', samples: 4, depthBuffer: true, stencilBuffer: true });
  });

  it('has none where the canvas has none, or cannot say', () => {
    expect(captureTargetOptions(context({ stencil: false })).stencilBuffer).toBe(false);
    expect(captureTargetOptions(context({})).stencilBuffer).toBe(false);
    expect(captureTargetOptions(context(null)).stencilBuffer).toBe(false);
    expect(captureTargetOptions(null).stencilBuffer).toBe(false);
  });
});

describe('ARSession.create', () => {
  it('runs on the browser\'s own AR where there is one, in metres and level', async () => {
    browserWithAR(true);
    const session = await ARSession.create(options().options);
    expect(session.backend).toBe('webxr');
    expect(session.units).toBe('metres');
    expect(session.scaleFrom).toBe('metres');
    expect(session.levelled).toBe(true);
  });

  it('runs on the engine where there is none, in its own units', async () => {
    browserWithoutAR();
    const session = await ARSession.create(options().options);
    expect(session.backend).toBe('engine');
    expect(session.units).toBe('assumed');
    expect(session.scaleFrom).toBe('scene');
    expect(session.levelled).toBe(false);
  });

  it('keeps how high the phone is held, as the page gives it and changes it, and nothing that is not a height', async () => {
    browserWithoutAR();
    const told = await ARSession.create(options({ phoneHeight: 1.3 }).options);
    expect(told.phoneHeight).toBe(1.3);
    // Not sized until the engine has found a floor.
    expect(told.scaleFrom).toBe('scene');
    told.phoneHeight = 1.5;
    expect(told.phoneHeight).toBe(1.5);
    told.phoneHeight = -1;
    expect(told.phoneHeight).toBeNull();
    told.phoneHeight = Number.NaN;
    expect(told.phoneHeight).toBeNull();
    expect((await ARSession.create(options().options)).phoneHeight).toBeNull();
    expect((await ARSession.create(options({ phoneHeight: 0 }).options)).phoneHeight).toBeNull();
    // The browser's AR is in metres whatever the page says.
    browserWithAR(true);
    const browser = await ARSession.create(options({ phoneHeight: 1.3 }).options);
    expect(browser.phoneHeight).toBe(1.3);
    expect(browser.scaleFrom).toBe('metres');
  });

  it('runs on the engine when asked to, without asking the browser', async () => {
    const xr = browserWithAR(true);
    const session = await ARSession.create(options({ prefer: 'engine' }).options);
    expect(session.backend).toBe('engine');
    expect(xr.isSessionSupported).not.toHaveBeenCalled();
  });

  it('says so when WebXR is asked for and there is none', async () => {
    browserWithoutAR();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const session = await ARSession.create(options({ prefer: 'webxr' }).options);
    expect(session.backend).toBe('engine');
    expect(warn).toHaveBeenCalled();
  });

  it('reports nothing before it starts', async () => {
    browserWithoutAR();
    const session = await ARSession.create(options().options);
    expect(session.running).toBe(false);
    expect(session.tracking).toBe('starting');
    expect(session.hitTest()).toBeNull();
    expect(session.surfaces).toEqual([]);
    expect(session.floor).toBeNull();
    expect(session.light).toBeNull();
    expect(session.details).toBeNull();
    expect(session.hold(new THREE.Object3D())).toBe(false);
    expect(session.held).toEqual([]);
    expect(session.recording).toBeNull();
  });

  it('takes no photo and makes no recording before it starts', async () => {
    browserWithoutAR();
    const session = await ARSession.create(options().options);
    await expect(session.photo()).rejects.toThrow('has not started');
    expect(() => session.record()).toThrow('has not started');
    // The engine can take photos of what it shows.
    expect(session.can.photo).toBe(true);
  });
});

describe('ARSession.start', () => {
  it('runs the engine instead when the browser\'s AR does not start', async () => {
    const xr = browserWithAR(true);
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    // An engine that does not load, so that the engine back end stops early
    // and says why: the point is which back end was tried.
    const { renderer, options: given } = options({ engine: () => Promise.reject(new Error('offline')) });
    const session = await ARSession.create(given);
    expect(session.backend).toBe('webxr');

    const started = session.start();
    await expect(started).rejects.toThrow(ARSessionError);
    await expect(started).rejects.toThrow('The tracking engine did not load');
    expect(xr.requestSession).toHaveBeenCalledWith('immersive-ar', expect.objectContaining({ requiredFeatures: ['hit-test'] }));
    expect(session.backend).toBe('engine');
    expect(warn).toHaveBeenCalled();
    expect(session.running).toBe(false);
    // The loop was set before the AR began, and taken away again.
    expect(typeof renderer.setAnimationLoop.mock.calls[0][0]).toBe('function');
    expect(renderer.setAnimationLoop).toHaveBeenLastCalledWith(null);
  });

  it('does not run the engine instead when the browser\'s AR was asked for', async () => {
    browserWithAR(true);
    const { renderer, options: given } = options({ prefer: 'webxr' });
    const session = await ARSession.create(given);
    await expect(session.start()).rejects.toThrow('The browser did not start its AR view.');
    expect(session.backend).toBe('webxr');
    expect(renderer.setAnimationLoop).toHaveBeenLastCalledWith(null);
  });

  it('says plainly when there is no engine to run', async () => {
    browserWithoutAR();
    const session = await ARSession.create(options().options);
    await expect(session.start()).rejects.toThrow('This page has no tracking engine to run.');
  });
});

describe('the layer Three.js draws through on the browser\'s AR', () => {
  // Stand-ins for the browser's classes. Three.js takes a projection layer
  // where they offer one: release 160 where the render state has `layers`,
  // releases 184 and 187 where the binding can make one.
  class RenderState {
    get layers(): unknown[] {
      return [];
    }
  }
  class Binding {
    createProjectionLayer(): unknown {
      return {};
    }
  }
  const browser = globalThis as unknown as Record<string, unknown>;

  beforeEach(() => {
    browser.XRRenderState = RenderState;
    browser.XRWebGLBinding = Binding;
  });

  afterEach(() => {
    delete browser.XRRenderState;
    delete browser.XRWebGLBinding;
  });

  /** What the browser offered Three.js while it was handed the session (which then fails here). */
  async function offeredWith(extra: Partial<ARSessionOptions>) {
    const end = jest.fn(() => Promise.resolve());
    browserWithAR(true, () => Promise.resolve({ end, addEventListener: jest.fn(), removeEventListener: jest.fn() }));
    const { renderer, options: given } = options({ prefer: 'webxr', ...extra });
    let offered: { layers: boolean; projection: boolean } | null = null;
    renderer.xr.setSession = jest.fn(() => {
      offered = { layers: 'layers' in RenderState.prototype, projection: 'createProjectionLayer' in Binding.prototype };
      return Promise.reject(new Error('not drawn here'));
    });
    const session = await ARSession.create(given);
    await expect(session.start()).rejects.toThrow('could not be drawn');
    expect(end).toHaveBeenCalled();
    // The browser's classes are as they were, though the handover failed.
    expect('layers' in RenderState.prototype).toBe(true);
    expect('createProjectionLayer' in Binding.prototype).toBe(true);
    expect(new RenderState().layers).toEqual([]);
    return offered;
  }

  it('is the older single layer, with camera access asked for or not', async () => {
    expect(await offeredWith({})).toEqual({ layers: false, projection: false });
    expect(await offeredWith({ capture: true })).toEqual({ layers: false, projection: false });
    expect(await offeredWith({ cameraPicture: 'wanted' })).toEqual({ layers: false, projection: false });
    expect(await offeredWith({ cameraPicture: 'needed', capture: true })).toEqual({ layers: false, projection: false });
    expect(await offeredWith({ projectionLayers: false })).toEqual({ layers: false, projection: false });
  });

  it('is left to Three.js where the page asks for projection layers', async () => {
    expect(await offeredWith({ projectionLayers: true })).toEqual({ layers: true, projection: true });
    expect(await offeredWith({ cameraPicture: 'wanted', projectionLayers: true })).toEqual({ layers: true, projection: true });
  });

  /** The features the session asks the browser's AR for, made with `extra`. */
  async function askedWith(extra: Partial<ARSessionOptions>) {
    const xr = browserWithAR(true, () => Promise.reject(new DOMException('No', 'NotAllowedError')));
    const session = await ARSession.create(options({ prefer: 'webxr', ...extra }).options);
    await expect(session.start()).rejects.toThrow('did not start');
    return xr.requestSession.mock.calls[0][1] as { requiredFeatures: string[]; optionalFeatures: string[] };
  }

  it('asks for camera access for photos, where the browser may refuse it', async () => {
    const asked = await askedWith({ capture: true });
    expect(asked.requiredFeatures).not.toContain('camera-access');
    expect(asked.optionalFeatures).toContain('camera-access');
  });

  it('does not ask for camera access where nothing needs the picture', async () => {
    const asked = await askedWith({});
    expect(asked.requiredFeatures).not.toContain('camera-access');
    expect(asked.optionalFeatures).not.toContain('camera-access');
    // A page that cannot do without the picture makes it a condition.
    const needed = await askedWith({ cameraPicture: 'needed', capture: true });
    expect(needed.requiredFeatures).toContain('camera-access');
    expect(needed.optionalFeatures).not.toContain('camera-access');
  });
});

/** A back end that starts at once and always has a pose: for what the session does around it. */
function fakeBackend(extra: Record<string, unknown> = {}) {
  return {
    name: 'engine',
    units: 'assumed',
    levelled: true,
    tracking: 'tracking',
    ready: true,
    can: { surfaces: true, anchors: true, light: false, cameraPicture: false, overlay: true, photo: true, video: false },
    start: jest.fn(() => Promise.resolve()),
    end: jest.fn(() => Promise.resolve()),
    update: jest.fn(() => true),
    afterFrame: jest.fn(),
    compose: jest.fn((canvas: HTMLCanvasElement) => {
      canvas.width = 4;
      canvas.height = 3;
      return true;
    }),
    hitTest: jest.fn(() => null),
    aim: jest.fn(() => null),
    pointer: jest.fn(() => null),
    surfaces: jest.fn(() => []),
    up: jest.fn(() => [0, 1, 0]),
    hold: jest.fn(() => true),
    release: jest.fn(),
    releaseAll: jest.fn(),
    holds: jest.fn(() => false),
    heldObjects: jest.fn(() => []),
    located: jest.fn(() => true),
    light: jest.fn(() => null),
    details: jest.fn(() => null),
    turnRate: jest.fn((): number | null => null),
    trackingRate: jest.fn((): number | null => null),
    cameraPicture: jest.fn(() => null),
    ...extra,
  };
}

async function sessionOn(backend: ReturnType<typeof fakeBackend>, extra: Partial<ARSessionOptions> = {}) {
  browserWithoutAR();
  const made = options(extra);
  const session = await ARSession.create(made.options);
  (session as any).backendInUse = backend;
  return { session, renderer: made.renderer };
}

describe('ARSession.hitTest and pointer', () => {
  const ahead: ARHit = { position: [0, -1.5, -2], normal: [0, 1, 0], upright: false, distance: 2.5, kind: 'surface', surface: 1, points: null };
  const aside: ARHit = { ...ahead, position: [1, -1.5, -2] };
  const right: ARPointer = { id: 1, origin: [0.2, -0.3, -0.2], direction: [0, -0.6, -0.8], hand: 'right' };

  it('asks where the person aims without arguments, and through a point of the stage with them', async () => {
    const backend = fakeBackend({ aim: jest.fn(() => ahead), hitTest: jest.fn(() => aside), pointer: jest.fn(() => right) });
    const { session } = await sessionOn(backend);
    // Not running: nothing is hit, and nothing points.
    expect(session.hitTest()).toBeNull();
    expect(session.pointer()).toBeNull();
    (session as any).isRunning = true;
    expect(session.hitTest()).toBe(ahead);
    expect(backend.aim).toHaveBeenCalledTimes(1);
    expect(backend.hitTest).not.toHaveBeenCalled();
    expect(session.hitTest(0.25, 0.75)).toBe(aside);
    expect(backend.hitTest).toHaveBeenLastCalledWith(0.25, 0.75);
    // One given: the other in the middle.
    session.hitTest(0.25);
    expect(backend.hitTest).toHaveBeenLastCalledWith(0.25, 0.5);
    session.hitTest(undefined, 0.75);
    expect(backend.hitTest).toHaveBeenLastCalledWith(0.5, 0.75);
    expect(backend.aim).toHaveBeenCalledTimes(1);
    expect(session.pointer()).toBe(right);
  });

  it('keeps the aim in the room while the pointer is on a panel, and hands the panel its presses', async () => {
    let aimed: ARHit | null = ahead;
    const backend = fakeBackend({ aim: jest.fn(() => aimed), pointer: jest.fn(() => right) });
    const { session } = await sessionOn(backend);
    (session as any).isRunning = true;
    let panelAt: number | null = null;
    const presses: string[] = [];
    const panel: ARPressTaker = {
      meets: () => panelAt,
      pressStart: (ray) => {
        if (panelAt === null) return false;
        presses.push(`start ${ray.id}`);
        return true;
      },
      pressEnd: (id, _ray, completed) => presses.push(`end ${id} ${completed}`),
    };
    const stop = session.takePresses(panel);
    const host = (session as any).host;
    // Off the panel: the room, and presses are not the panel's.
    expect(session.hitTest()).toBe(ahead);
    expect(session.metAlong(right)).toBeNull();
    expect(host.pressStart(right)).toBe(false);
    // On it, nearer than the room: the aim stays where it was in the room,
    // and the panel takes the press, to the end.
    panelAt = 0.5;
    aimed = aside;
    expect(session.hitTest()).toBe(ahead);
    expect(session.metAlong(right)).toBe(0.5);
    expect(host.pressStart(right)).toBe(true);
    host.pressEnd(1, right, true);
    expect(presses).toEqual(['start 1', 'end 1 true']);
    // Behind what the room is hit at, the panel does not count.
    panelAt = 3;
    expect(session.hitTest()).toBe(aside);
    // A press the panel holds when it stops taking them is broken off.
    panelAt = 0.5;
    expect(host.pressStart(right)).toBe(true);
    stop();
    expect(presses).toEqual(['start 1', 'end 1 true', 'start 1', 'end 1 false']);
    expect(session.metAlong(right)).toBeNull();
    expect(session.hitTest()).toBe(aside);
  });

  it('offers a press first to what its ray meets nearest, then to the rest, the latest given first', async () => {
    const backend = fakeBackend({ aim: jest.fn(() => ahead), pointer: jest.fn(() => right) });
    const { session } = await sessionOn(backend);
    (session as any).isRunning = true;
    const asked: string[] = [];
    const taker = (name: string, at: () => number | null, takes = true): ARPressTaker => ({
      meets: at,
      pressStart: () => {
        asked.push(name);
        return takes;
      },
      pressEnd: () => undefined,
    });
    // A thing placed 2 along the ray, a panel in front of it at 0.5: given
    // after the panel, the thing would be asked first; the panel is nearer.
    let thingAt: number | null = 2;
    let panelAt: number | null = 0.5;
    session.takePresses(taker('panel', () => panelAt, false));
    session.takePresses(taker('thing', () => thingAt));
    session.takePresses(taker('anything', () => null, false));
    const host = (session as any).host;
    expect(host.pressStart(right)).toBe(true);
    expect(asked).toEqual(['panel', 'thing']);
    host.pressEnd(right.id, right, true);
    // The panel moved behind the thing: the thing first.
    asked.length = 0;
    panelAt = 3;
    expect(host.pressStart(right)).toBe(true);
    expect(asked).toEqual(['thing']);
    host.pressEnd(right.id, right, true);
    // Neither met: offered to all, the latest given first.
    asked.length = 0;
    thingAt = null;
    panelAt = null;
    expect(host.pressStart(right)).toBe(true);
    expect(asked).toEqual(['anything', 'thing']);
  });
});

describe('ARSession.turnRate', () => {
  it('is the back end\'s while the session runs, and unknown otherwise', async () => {
    const backend = fakeBackend({ turnRate: jest.fn((): number | null => 135) });
    const { session } = await sessionOn(backend);
    expect(session.turnRate).toBeNull();
    expect(backend.turnRate).not.toHaveBeenCalled();
    (session as any).isRunning = true;
    expect(session.turnRate).toBe(135);
    // Asked with the page's clock, for the readings of the last moment.
    expect(typeof backend.turnRate.mock.calls[0][0]).toBe('number');
  });
});

describe('ARSession.trackingRate', () => {
  it('is the back end\'s while the session runs, and unknown otherwise', async () => {
    const backend = fakeBackend({ trackingRate: jest.fn((): number | null => 8.5) });
    const { session } = await sessionOn(backend);
    expect(session.trackingRate).toBeNull();
    expect(backend.trackingRate).not.toHaveBeenCalled();
    (session as any).isRunning = true;
    expect(session.trackingRate).toBe(8.5);
  });
});

describe('ARSession.aboveFloor', () => {
  const floor: ARSurface = {
    id: 3, upright: false, floor: true, centre: [0.4, -1.5, -1.2], normal: [0, 1, 0],
    outline: [], area: 6, changed: 1, label: null,
  };
  const table: ARSurface = { ...floor, id: 4, floor: false, centre: [0, -0.8, -1], area: 0.6 };

  it('says how high a place is above the floor found, along up', async () => {
    const { session } = await sessionOn(fakeBackend({ surfaces: jest.fn(() => [table, floor]) }));
    (session as any).isRunning = true;
    expect(session.aboveFloor([0.1, -0.8, -1.1])).toBeCloseTo(0.7, 10);
    expect(session.aboveFloor([2, -1.5, -4])).toBeCloseTo(0, 10);
  });

  it('goes by up where the world is not yet levelled', async () => {
    const tilted: [number, number, number] = [0, Math.SQRT1_2, Math.SQRT1_2];
    const { session } = await sessionOn(fakeBackend({ surfaces: jest.fn(() => [floor]), up: jest.fn(() => tilted) }));
    (session as any).isRunning = true;
    expect(session.aboveFloor([0.4, -1.5 + Math.SQRT1_2, -1.2 + Math.SQRT1_2])).toBeCloseTo(1, 10);
  });

  it('is null until a floor has been found', async () => {
    const { session } = await sessionOn(fakeBackend({ surfaces: jest.fn(() => [table]) }));
    (session as any).isRunning = true;
    expect(session.aboveFloor([0, -0.8, -1])).toBeNull();
  });
});

describe('the frame loop', () => {
  it('is run by the session unless the page runs it: the page\'s callbacks, then the drawing', async () => {
    const backend = fakeBackend();
    const { session, renderer } = await sessionOn(backend);
    const order: string[] = [];
    session.onFrame(() => order.push('frame'));
    renderer.render.mockImplementation(() => order.push('drawn'));
    backend.afterFrame.mockImplementation(() => order.push('after'));
    await session.start();
    const loop = renderer.setAnimationLoop.mock.calls[0][0];
    loop(1000);
    expect(order).toEqual(['frame', 'drawn', 'after']);
    // That loop is the session's own: a page is not to drive it too.
    expect(() => session.beforeDraw(1016)).toThrow(ARSessionError);
    expect(() => session.afterDraw(1016)).toThrow(ARSessionError);
    await session.end();
    expect(renderer.setAnimationLoop).toHaveBeenLastCalledWith(null);
  });

  it('is left to a page that runs it itself (loop: \'page\'), which calls beforeDraw and afterDraw', async () => {
    const backend = fakeBackend();
    const { session, renderer } = await sessionOn(backend, { loop: 'page' });
    const frames: ARFrame[] = [];
    session.onFrame((frame) => frames.push(frame));
    expect(session.beforeDraw(900)).toBe(false);
    session.afterDraw(900);
    expect(backend.update).not.toHaveBeenCalled();

    await session.start();
    expect(renderer.setAnimationLoop).not.toHaveBeenCalled();
    const xrFrame = {} as XRFrame;
    expect(session.beforeDraw(1000, xrFrame)).toBe(true);
    expect(backend.update).toHaveBeenLastCalledWith(1000, xrFrame);
    session.afterDraw(1000);
    expect(backend.afterFrame).toHaveBeenCalledTimes(2);
    expect(session.beforeDraw(1020)).toBe(true);
    expect(backend.update).toHaveBeenLastCalledWith(1020, null);
    session.afterDraw(1020);
    expect(frames).toEqual([
      { time: 1000, delta: 0, tracked: true },
      { time: 1020, delta: 0.02, tracked: true },
    ]);
    // The page draws.
    expect(renderer.render).not.toHaveBeenCalled();

    const ended = jest.fn();
    session.onEnd(ended);
    await session.end();
    expect(ended).toHaveBeenCalledTimes(1);
    expect(renderer.setAnimationLoop).not.toHaveBeenCalled();
    expect(session.beforeDraw(1040)).toBe(false);
  });

  it('takes no part in a frame until the back end has a pose, and still lets it finish the frame', async () => {
    const backend = fakeBackend({ ready: false });
    const { session } = await sessionOn(backend, { loop: 'page' });
    const onFrame = jest.fn();
    session.onFrame(onFrame);
    await session.start();
    expect(session.beforeDraw(1000)).toBe(false);
    session.afterDraw(1000);
    expect(onFrame).not.toHaveBeenCalled();
    expect(backend.afterFrame).toHaveBeenCalledTimes(1);
  });

  it('takes a photo from a frame the page drew, once it is drawn', async () => {
    jest.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, callback: BlobCallback, type?: string) {
      callback(new Blob(['a photo'], { type: type ?? 'image/png' }));
    });
    const backend = fakeBackend();
    const { session } = await sessionOn(backend, { loop: 'page' });
    await session.start();
    const photo = session.photo();
    session.beforeDraw(1000);
    expect(backend.compose).not.toHaveBeenCalled();
    session.afterDraw(1000);
    expect(backend.compose).toHaveBeenCalledTimes(1);
    await expect(photo).resolves.toBeInstanceOf(Blob);
  });

  it('stops when a callback fails, and says why, as when it runs the loop itself', async () => {
    const backend = fakeBackend();
    const { session } = await sessionOn(backend, { loop: 'page' });
    const failed = jest.fn();
    session.onError(failed);
    session.onFrame(() => {
      throw new Error('a page\'s mistake');
    });
    await session.start();
    expect(session.beforeDraw(1000)).toBe(false);
    session.afterDraw(1000);
    expect(failed).toHaveBeenCalledWith(new Error('a page\'s mistake'));
    expect(session.running).toBe(false);
    expect(backend.end).toHaveBeenCalled();
    expect(backend.afterFrame).toHaveBeenCalledTimes(1);
  });
});

describe('SurfaceOutlines', () => {
  const floor: ARSurface = {
    id: 1, upright: false, floor: true, centre: [0, -1.5, -1], normal: [0, 1, 0],
    outline: [-1, -1.5, 0, 1, -1.5, 0, 1, -1.5, -2, -1, -1.5, -2], area: 4, changed: 10, label: 'floor',
  };
  const wall: ARSurface = {
    id: 2, upright: true, floor: false, centre: [0, 0, -3], normal: [0, 0, 1],
    outline: [-1, -1, -3, 1, -1, -3, 1, 1, -3, -1, 1, -3, -1.2, 0, -3], area: 4.4, changed: 12, label: null,
  };

  it('draws each surface as an outline with a fill, and counts them', () => {
    const outlines = new SurfaceOutlines(THREE);
    outlines.update([floor, wall]);
    expect(outlines.group.children).toHaveLength(4);
    expect(outlines.count).toEqual({ level: 1, upright: 1 });
    expect(outlines.floor).toEqual({ id: 1, centre: [0, -1.5, -1], normal: [0, 1, 0] });
    const shape = outlines.shapes.get(2)!;
    expect(shape.line.geometry.getAttribute('position').count).toBe(5);
    // A fan of triangles from the first corner: three of them for five corners.
    expect(Array.from(shape.face.geometry.getIndex()!.array)).toEqual([0, 1, 2, 0, 2, 3, 0, 3, 4]);
    expect(shape.line.material.color.getHex()).toBe(outlines.colours.upright);
    expect(outlines.shapes.get(1)!.line.material.color.getHex()).toBe(outlines.colours.floor);
  });

  it('draws a surface again only when it has changed, and lets go of one that is gone', () => {
    const outlines = new SurfaceOutlines(THREE);
    outlines.update([floor, wall]);
    const drawn = outlines.shapes.get(1)!.line.geometry.getAttribute('position');
    outlines.update([floor, wall]);
    expect(outlines.shapes.get(1)!.line.geometry.getAttribute('position')).toBe(drawn);
    outlines.update([{ ...floor, changed: 11, outline: [...floor.outline, -1.2, -1.5, -1] }, wall]);
    expect(outlines.shapes.get(1)!.line.geometry.getAttribute('position').count).toBe(5);
    outlines.update([wall]);
    expect(outlines.shapes.has(1)).toBe(false);
    expect(outlines.group.children).toHaveLength(2);
    expect(outlines.floor).toBeNull();
    outlines.clear();
    expect(outlines.group.children).toHaveLength(0);
  });

  it('recolours a table top that turns out to be the floor', () => {
    const outlines = new SurfaceOutlines(THREE);
    outlines.update([{ ...floor, floor: false }]);
    expect(outlines.shapes.get(1)!.line.material.color.getHex()).toBe(outlines.colours.level);
    outlines.update([floor]);
    expect(outlines.shapes.get(1)!.line.material.color.getHex()).toBe(outlines.colours.floor);
  });
});
