/**
 * The made-up room in a headset's VR view: when a session chooses it, what
 * happens where it does not start, and how it is aimed (a controller, the
 * middle of the view, a look-and-pinch).
 *
 * The browser and the renderer here are stand-ins, and so is the room's
 * drawing (WebGL): the back end's work in a real browser is tested in the
 * site's tests, on IWER (a Quest 3 with `?tracking=vr`, and a headset with
 * VR and no AR, aimed by looking and pinching).
 */

import * as THREE from 'three';

jest.mock('../../session/preview/painter', () => {
  const actual = jest.requireActual('../../session/preview/painter');
  return {
    ...actual,
    RoomPainter: jest.fn().mockImplementation(() => ({ clearShared: () => false, drawView: jest.fn(), dispose: jest.fn() })),
  };
});

import { ARSession, preferenceFromAddress } from '../../session/ARSession';
import { PreviewBackend } from '../../session/preview/PreviewBackend';
import { VRBackend, vrInsteadOfAR, vrSupported, webKitAgent } from '../../session/vr/VRBackend';
import { FIND_AFTER } from '../../session/preview/room';
import type { BackendHost } from '../../session/backend';
import type { ARPointer, ARSessionOptions } from '../../session/types';

const AGENTS = {
  // Apple Vision Pro's Safari gives a Mac's user agent.
  visionPro: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
  iPhone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1',
  chrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36',
  chromeOnIPhone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/147.0 Mobile/15E148 Safari/604.1',
  quest: 'Mozilla/5.0 (X11; Linux x86_64; Quest 3) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/33.0.0.x.x.x Chrome/126.0.6478.122 VR Safari/537.36',
  firefox: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.7; rv:140.0) Gecko/20100101 Firefox/140.0',
  edge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36 Edg/147.0.0.0',
};

function agent(text: string): void {
  jest.spyOn(navigator, 'userAgent', 'get').mockReturnValue(text);
}

/** A browser that offers the session modes given. */
function browserOffering(modes: string[], requestSession: jest.Mock = jest.fn()) {
  const xr = { isSessionSupported: jest.fn(async (mode: string) => modes.includes(mode)), requestSession };
  Object.defineProperty(navigator, 'xr', { value: xr, configurable: true });
  return xr;
}

function renderer() {
  return {
    setAnimationLoop: jest.fn(),
    render: jest.fn(),
    setSize: jest.fn(),
    setPixelRatio: jest.fn(),
    getContext: jest.fn(() => ({})),
    resetState: jest.fn(),
    getRenderTarget: jest.fn(() => null),
    setRenderTarget: jest.fn(),
    autoClearColor: true,
    xr: { enabled: false, setReferenceSpaceType: jest.fn(), setSession: jest.fn(async () => undefined), getReferenceSpace: jest.fn(() => ({ local: true })), setReferenceSpace: jest.fn() },
  };
}

function options(extra: Partial<ARSessionOptions> = {}) {
  const made = renderer();
  return {
    renderer: made,
    options: {
      renderer: made as unknown as THREE.WebGLRenderer,
      scene: new THREE.Scene(),
      camera: new THREE.PerspectiveCamera(),
      stage: document.createElement('div'),
      ...extra,
    } as ARSessionOptions,
  };
}

afterEach(() => {
  Object.defineProperty(navigator, 'xr', { value: undefined, configurable: true });
  jest.restoreAllMocks();
});

describe('whose browser is WebKit\'s', () => {
  it('Safari on a Mac, an iPhone and Apple Vision Pro', () => {
    expect(webKitAgent(AGENTS.visionPro)).toBe(true);
    expect(webKitAgent(AGENTS.iPhone)).toBe(true);
  });

  it('not Chromium\'s (Chrome, Edge, Chrome on an iPhone, a Quest\'s), nor Firefox\'s', () => {
    for (const name of ['chrome', 'chromeOnIPhone', 'quest', 'firefox', 'edge'] as const) expect(webKitAgent(AGENTS[name])).toBe(false);
  });
});

describe('choosing the made-up room in VR', () => {
  it('reads ?tracking=vr', () => {
    expect(preferenceFromAddress('?tracking=vr')).toBe('vr');
  });

  it('asks the browser for immersive VR', async () => {
    const xr = browserOffering(['immersive-vr']);
    await expect(vrSupported()).resolves.toBe(true);
    expect(xr.isSessionSupported).toHaveBeenCalledWith('immersive-vr');
    browserOffering([]);
    await expect(vrSupported()).resolves.toBe(false);
    Object.defineProperty(navigator, 'xr', { value: undefined, configurable: true });
    await expect(vrSupported()).resolves.toBe(false);
    await expect(ARSession.supportsVR()).resolves.toBe(false);
  });

  it('runs by itself where WebKit\'s browser has VR and no AR, as Apple Vision Pro\'s Safari', async () => {
    agent(AGENTS.visionPro);
    browserOffering(['inline', 'immersive-vr']);
    await expect(vrInsteadOfAR()).resolves.toBe(true);
    const session = await ARSession.create(options().options);
    expect(session.backend).toBe('vr');
    expect(session.units).toBe('metres');
    expect(session.scaleFrom).toBe('metres');
    expect(session.levelled).toBe(true);
    expect(session.can).toMatchObject({ surfaces: true, anchors: true, worldSpace: true, overlay: false, cameraPicture: false, photo: false, video: false, light: false, keep: false });
  });

  it('leaves a browser with AR to its AR, and any other browser to the engine', async () => {
    agent(AGENTS.visionPro);
    browserOffering(['immersive-vr', 'immersive-ar']);
    expect((await ARSession.create(options().options)).backend).toBe('webxr');
    // A Quest's browser has AR, and keeps it.
    agent(AGENTS.quest);
    expect((await ARSession.create(options().options)).backend).toBe('webxr');
    // Chrome on a computer with a VR headset plugged in: the engine, as before.
    agent(AGENTS.chrome);
    browserOffering(['immersive-vr']);
    expect((await ARSession.create(options().options)).backend).toBe('engine');
  });

  it('is not chosen for a page that cannot do without the camera\'s picture', async () => {
    agent(AGENTS.visionPro);
    browserOffering(['immersive-vr']);
    expect((await ARSession.create(options({ cameraPicture: 'needed' }).options)).backend).toBe('engine');
    expect((await ARSession.create(options({ cameraPicture: 'wanted' }).options)).backend).toBe('vr');
  });

  it('runs where asked for on any browser with VR, and the room on the page where there is none', async () => {
    agent(AGENTS.quest);
    browserOffering(['immersive-vr', 'immersive-ar']);
    expect((await ARSession.create(options({ prefer: 'vr' }).options)).backend).toBe('vr');
    browserOffering([]);
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect((await ARSession.create(options({ prefer: 'vr' }).options)).backend).toBe('preview');
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/no VR view/));
  });

  it('runs the room on the page where the VR view does not start, but not for a page that needs the camera\'s picture', async () => {
    agent(AGENTS.visionPro);
    browserOffering(['immersive-vr'], jest.fn(() => Promise.reject(new DOMException('No', 'NotAllowedError'))));
    const previewStart = jest.spyOn(PreviewBackend.prototype, 'start').mockResolvedValue(undefined);
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const session = await ARSession.create(options().options);
    expect(session.backend).toBe('vr');
    await session.start();
    expect(session.backend).toBe('preview');
    expect(previewStart).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/VR view did not start/), expect.anything());
    // Asked for VR with the camera's picture needed: refused, with words for people.
    const needing = await ARSession.create(options({ prefer: 'vr', cameraPicture: 'needed' }).options);
    expect(needing.backend).toBe('vr');
    await expect(needing.start()).rejects.toThrow('a VR view has none');
    expect(needing.running).toBe(false);
  });
});

// ------------------------------------------------------------------ the back end on a stand-in browser

type V3 = [number, number, number];

/** To six places, without minus zero. */
const round = (v: readonly number[] | undefined) => v?.map((x) => Number(x.toFixed(6)) + 0);
type Q = [number, number, number, number];

/** A pitch (looking down for a negative angle), then a yaw. */
function looking(pitchDeg: number, yawDeg = 0): Q {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler((pitchDeg * Math.PI) / 180, (yawDeg * Math.PI) / 180, 0, 'YXZ'));
  return [q.x, q.y, q.z, q.w];
}

function rigid(p: V3, q: Q) {
  const inverse = new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion(...q), new THREE.Vector3(1, 1, 1)).invert();
  return { position: { x: p[0], y: p[1], z: p[2] }, orientation: { x: q[0], y: q[1], z: q[2], w: q[3] }, inverse: { matrix: new Float32Array(inverse.elements) } };
}

/** A projection of 90 degrees each way, as a headset's eye has about. */
const PROJECTION = new Float32Array(new THREE.Matrix4().makePerspective(-0.1, 0.1, 0.1, -0.1, 0.1, 100).elements);

interface Source { handedness: string; targetRayMode: string; targetRaySpace: object; profiles: string[] }

function source(targetRayMode: string, handedness = 'none'): Source {
  return { handedness, targetRayMode, targetRaySpace: { of: targetRayMode }, profiles: [] };
}

/** A headset: its head where `head` says, each source pointing where `rays` says. */
function headset() {
  const state = { head: { p: [0, 0, 0] as V3, q: looking(0) }, rays: new Map<object, { p: V3; q: Q }>() };
  const frame = {
    getViewerPose: () => ({
      transform: rigid(state.head.p, state.head.q),
      emulatedPosition: false,
      views: [{ projectionMatrix: PROJECTION, transform: rigid(state.head.p, state.head.q) }],
    }),
    getPose: (space: object) => {
      const ray = state.rays.get(space);
      return ray ? { transform: rigid(ray.p, ray.q) } : null;
    },
  };
  const session = Object.assign(new EventTarget(), {
    inputSources: [] as Source[],
    renderState: { baseLayer: null },
    requestReferenceSpace: jest.fn(() => Promise.reject(new DOMException('No', 'NotSupportedError'))),
    end: jest.fn(async () => {
      session.dispatchEvent(new Event('end'));
    }),
  });
  const send = (type: string, inputSource: Source) => session.dispatchEvent(Object.assign(new Event(type), { inputSource, frame }));
  return { state, frame, session, send };
}

function host(taken = false) {
  return {
    reset: jest.fn(),
    rescaled: jest.fn(),
    ended: jest.fn(),
    select: jest.fn(),
    pressStart: jest.fn((_ray: ARPointer) => taken),
    pressEnd: jest.fn(),
    error: jest.fn(),
  } satisfies BackendHost;
}

async function started(made = headset(), told = host()) {
  browserOffering(['immersive-vr'], jest.fn(async () => made.session));
  const { options: given, renderer: madeRenderer } = options();
  const backend = new VRBackend(given, told);
  await backend.start();
  return { backend, headset: made, host: told, renderer: madeRenderer, camera: given.camera };
}

/** Frames enough for what is in view to be found (`FIND_AFTER`), a tenth of a second apart. */
function frames(backend: VRBackend, frame: unknown, from = 0) {
  const count = Math.ceil(FIND_AFTER / 0.1) + 2;
  for (let i = 0; i <= count; i += 1) backend.update(from + i * 100, frame as XRFrame);
  return from + count * 100;
}

describe('the VR back end', () => {
  it('starts a VR view with the floor where the browser knows it, and draws the room under the scene', async () => {
    const { backend, headset: made, renderer: madeRenderer } = await started();
    const asked = (navigator.xr as unknown as { requestSession: jest.Mock }).requestSession;
    expect(asked).toHaveBeenCalledWith('immersive-vr', { optionalFeatures: ['local-floor'] });
    expect(madeRenderer.xr.enabled).toBe(true);
    expect(madeRenderer.xr.setReferenceSpaceType).toHaveBeenCalledWith('local');
    expect(made.session.requestReferenceSpace).toHaveBeenCalledWith('local-floor');
    // The room is drawn first in each frame: the scene's colour clear is off meanwhile.
    expect(madeRenderer.autoClearColor).toBe(false);
    // Ready once the browser has given a frame with the head's pose.
    expect(backend.ready).toBe(false);
    backend.update(0, made.frame as never);
    expect(backend.ready).toBe(true);
    await backend.end();
    expect(madeRenderer.autoClearColor).toBe(true);
    expect(madeRenderer.xr.enabled).toBe(false);
  });

  it('puts the head\'s pose on the camera, and finds what comes into view', async () => {
    const { backend, headset: made, camera } = await started();
    made.state.head = { p: [0.2, 0.1, -0.3], q: looking(-60) };
    expect(backend.surfaces()).toEqual([]);
    frames(backend, made.frame);
    expect(round(camera.position.toArray())).toEqual([0.2, 0.1, -0.3]);
    expect(backend.tracking).toBe('tracking');
    expect(backend.surfaces().map((surface) => surface.label)).toContain('floor');
  });

  it('aims with the middle of the view until something else aims', async () => {
    const { backend, headset: made } = await started();
    made.state.head = { p: [0, 0, 0], q: looking(-90) };
    frames(backend, made.frame);
    expect(backend.pointer()).toBeNull();
    const hit = backend.aim();
    expect(round(hit?.position)).toEqual([0, -1.5, 0]);
    expect(hit?.upright).toBe(false);
  });

  it('aims along a look-and-pinch while it lasts, marked transient, and a pinch is the page\'s select', async () => {
    const { backend, headset: made, host: told } = await started();
    made.state.head = { p: [0, 0, 0], q: looking(-90) };
    const time = frames(backend, made.frame);
    const pinch = source('transient-pointer');
    // Where the eyes looked as the fingers met: down and ahead.
    made.state.rays.set(pinch.targetRaySpace, { p: [0, 0, 0], q: looking(-45) });
    made.send('selectstart', pinch as never);
    const ray = backend.pointer();
    expect(ray?.transient).toBe(true);
    expect(round(ray?.direction)).toEqual([0, -0.707107, -0.707107]);
    expect(backend.pointers()).toEqual([ray]);
    expect(told.pressStart).toHaveBeenCalledWith(ray);
    expect(round(backend.aim()?.position)).toEqual([0, -1.5, -1.5]);
    // The ray follows the hand as the pinch goes on.
    made.state.rays.set(pinch.targetRaySpace, { p: [0, 0, 0], q: looking(-45, 90) });
    backend.update(time + 100, made.frame as never);
    expect(round(backend.aim()?.position)).toEqual([-1.5, -1.5, 0]);
    // Let go: the page's select, along where it ended; then the middle again.
    made.send('select', pinch as never);
    expect(told.select).toHaveBeenCalledTimes(1);
    made.send('selectend', pinch as never);
    expect(backend.pointer()).toBeNull();
    expect(backend.pointers()).toEqual([]);
    expect(told.pressEnd).not.toHaveBeenCalled();
  });

  it('hands a pinch that something in the view takes to it, and not to the page', async () => {
    const { backend, headset: made, host: told } = await started(headset(), host(true));
    frames(backend, made.frame);
    const pinch = source('transient-pointer');
    made.state.rays.set(pinch.targetRaySpace, { p: [0, 0, 0], q: looking(-20) });
    made.send('selectstart', pinch as never);
    const id = backend.pointer()?.id;
    made.send('select', pinch as never);
    made.send('selectend', pinch as never);
    expect(told.select).not.toHaveBeenCalled();
    expect(told.pressEnd).toHaveBeenCalledWith(id, expect.objectContaining({ transient: true }), true);
  });

  it('aims with a controller where there is one, the right one first, then the one that last acted', async () => {
    const made = headset();
    const left = source('tracked-pointer', 'left');
    const right = source('tracked-pointer', 'right');
    made.session.inputSources = [left, right];
    made.state.rays.set(left.targetRaySpace, { p: [-0.2, -0.3, -0.2], q: looking(-90) });
    made.state.rays.set(right.targetRaySpace, { p: [0.2, -0.3, -0.2], q: looking(-90) });
    const { backend, host: told } = await started(made);
    frames(backend, made.frame);
    expect(backend.pointer()).toMatchObject({ hand: 'right' });
    expect(backend.pointer()?.transient).toBeUndefined();
    expect(round(backend.aim()?.position)).toEqual([0.2, -1.5, -0.2]);
    made.send('selectstart', left as never);
    made.send('select', left as never);
    made.send('selectend', left as never);
    expect(told.select).toHaveBeenCalledTimes(1);
    expect(backend.pointer()).toMatchObject({ hand: 'left' });
    // A controller gone: the other.
    made.session.dispatchEvent(Object.assign(new Event('inputsourceschange'), { added: [], removed: [left] }));
    expect(backend.pointer()).toMatchObject({ hand: 'right' });
  });

  it('keeps what is held where it is, and lets go of everything when the view ends', async () => {
    const { backend, headset: made, host: told } = await started();
    const thing = new THREE.Object3D();
    expect(backend.hold(thing)).toBe(true);
    expect(backend.holds(thing)).toBe(true);
    expect(backend.located(thing)).toBe(true);
    // The person leaves the VR view.
    await made.session.end();
    expect(told.ended).toHaveBeenCalledTimes(1);
    expect(backend.holds(thing)).toBe(false);
    expect(backend.ready).toBe(false);
  });
});
