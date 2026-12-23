/**
 * The WebXR back end: the browser's own AR (`immersive-ar`), where it has
 * it (Chrome and Samsung Internet on an Android phone with Google's ARCore;
 * headset browsers).
 *
 * The browser shows the camera picture, knows where the phone is, in
 * metres, and finds surfaces itself; Three.js's own WebXR support draws the
 * scene over the picture. This back end asks for what the session offers
 * (hit tests, required; anchors, plane detection, light estimation and the
 * page shown over the AR view, where the browser has them) and hands each
 * frame's answers on in the session's common shapes. The browser's "local"
 * space already is the session's world: Y up, the origin where the phone
 * was when the session began.
 *
 * On a headset the person aims with a controller or a hand: each one's ray
 * has a hit test source of its own, and the one that last acted (the
 * trigger, a pinch) is the line `aim()` answers for. A phone's taps are not
 * pointers: there the middle of the view is the aim.
 *
 * Where the page reads the camera's picture (to look for QR codes in it),
 * or takes photos and recordings, the browser is asked for camera access as
 * well; it then hands the page each frame's picture as a texture, which is
 * read back scaled down, or drawn behind the scene for a photo. Which way up
 * the texture comes is told from how it moves as the phone turns (`WayUp`).
 */

import type { Object3D, PerspectiveCamera, WebGLRenderTarget } from 'three';
import type { Backend, BackendHost, KeptAnchor } from '../backend';
import type {
  ARCameraFrame,
  ARCameraPicture,
  ARCapabilities,
  ARHit,
  ARBox,
  ARLight,
  ARMesh,
  ARPointer,
  ARSessionOptions,
  ARSurface,
  ARTrackingState,
  EngineDetails,
} from '../types';
import { ARSessionError } from '../errors';
import { canRecord } from '../capture';
import { intrinsicsFrom, pictureSizeFor } from '../picture';
import { conjugate, multiply, normalizeQuat, outsideOutline, rotate, turnHarmonics, unit, type Quat, type Vec3 } from '../world';
import { isThePages } from '../thePages';
import { CameraTextureReader } from './CameraTextureReader';
import { withoutProjectionLayers } from './layers';
import { WAY_UP_LONGEST, WayUp, greyOf } from './wayUp';
import { TurnMeter } from '../turning';

/** Light estimation, as browsers that have it describe it (not in `@types/webxr`). */
interface XRLightProbeLike {
  probeSpace: XRSpace;
}
interface XRLightEstimateLike {
  sphericalHarmonicsCoefficients?: Float32Array;
  primaryLightDirection?: DOMPointReadOnly;
  primaryLightIntensity?: DOMPointReadOnly;
}
type WithLight = XRSession & { requestLightProbe?: (options?: object) => Promise<XRLightProbeLike> };
type FrameWithLight = XRFrame & { getLightEstimate?: (probe: XRLightProbeLike) => XRLightEstimateLike | null };

/** Camera access, as browsers that have it describe it (not in `@types/webxr`). */
interface XRCameraLike {
  readonly width: number;
  readonly height: number;
}
type ViewWithCamera = XRView & { readonly camera?: XRCameraLike | null };
interface CameraBinding {
  getCameraImage(camera: XRCameraLike): WebGLTexture | null;
}
type BindingMaker = new (session: XRSession, context: WebGL2RenderingContext) => CameraBinding;

/** The longer side of the camera's pictures, unless the page says. */
const PICTURE_SIZE = 960;
/** Pictures that could not be read before camera pictures are given up for the session. */
const PICTURE_FAILURES = 3;
/** The view's turn is looked at in one frame of this many while the way up is learned (a copy of the picture is read only once it has turned enough). */
const WAY_UP_EVERY = 2;

/** A render target as Three.js makes one: the class is taken from the one it draws the browser's frames into. */
type RenderTargetMaker = new (width: number, height: number, options?: Record<string, unknown>) => WebGLRenderTarget;

/**
 * The options a photo's render target is made with: sRGB, as the screen
 * (Three.js draws into a target in linear light, and a target that stores
 * sRGB encodes it as it is written); smoothed edges and a depth buffer, as
 * the renderer's own; and a stencil buffer where the renderer's canvas has
 * one, so that a page that draws by the stencil (a doorway drawn first, a
 * world only where it was) photographs as it is seen.
 */
export function captureTargetOptions(context: { getContextAttributes(): WebGLContextAttributes | null } | null): Record<string, unknown> {
  return { colorSpace: 'srgb', samples: 4, depthBuffer: true, stencilBuffer: context?.getContextAttributes()?.stencil === true };
}

/** A pose as position and turn. */
interface Placement {
  p: Vec3;
  q: Quat;
}

const placementOf = (transform: XRRigidTransform): Placement => ({
  p: [transform.position.x, transform.position.y, transform.position.z],
  q: normalizeQuat([transform.orientation.x, transform.orientation.y, transform.orientation.z, transform.orientation.w]),
});

/** `a` followed by `b`: the placement of something placed at `b` relative to `a`. */
const chain = (a: Placement, b: Placement): Placement => ({
  p: add(a.p, rotate(a.q, b.p)),
  q: normalizeQuat(multiply(a.q, b.q)),
});

const inverse = (a: Placement): Placement => {
  const q = conjugate(a.q);
  const p = rotate(q, a.p);
  return { p: [-p[0], -p[1], -p[2]], q };
};

const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/** Whether a place has moved by more than a millimetre or a thousandth of a radian. */
const moved = (a: Placement, b: Placement): boolean =>
  Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1], a.p[2] - b.p[2]) > 1e-3 ||
  Math.abs(a.q[0] * b.q[0] + a.q[1] * b.q[1] + a.q[2] * b.q[2] + a.q[3] * b.q[3]) < Math.cos(5e-4);

/** How far below where the phone started a level surface must be to be taken for the floor, in metres. */
const FLOOR_BELOW = 0.3;

/**
 * A hit lies on a plane the browser has found if it is this close to the
 * plane, in metres, and no further than `NEAR_OUTLINE` outside its outline
 * (the browser's hit tests reach a little past the outlines it reports).
 */
const ON_PLANE = 0.03;
const NEAR_OUTLINE = 0.05;

/** A line of sight that is waited on: its hit test source, what it found last, and the frame it was last asked for in. */
interface Sight {
  source: XRHitTestSource | null;
  asked: number;
  hit: ARHit | null;
}

/**
 * Lines of sight through points other than the middle of the view, each
 * with a hit test source of its own that the browser answers every frame: a
 * finger dragging a thing asks through a new point in nearly every frame.
 * At most `MOST_SIGHTS` are kept, one more is set up every
 * `NEW_SIGHT_EVERY` frames at most (a point asked for meanwhile is answered
 * null, and asked again), and one not asked for in `SIGHT_FORGOTTEN`
 * frames is let go.
 */
const MOST_SIGHTS = 8;
const NEW_SIGHT_EVERY = 4;
const SIGHT_FORGOTTEN = 30;
/** The middle of the view, whose line of sight is kept from the start to the end. */
const MIDDLE = '0.500 0.500';

/** A controller or a hand the person may aim with, and what its ray lands on. */
interface Pointer {
  sight: Sight;
  /** Its ray in the world, in the frame last drawn. */
  ray: ARPointer | null;
}

/** A press that something drawn in the view took (`BackendHost.pressStart`). */
interface TakenPress {
  id: number;
  /** Its select came: the press was let go, not broken off. */
  selected: boolean;
}

interface HeldInXR {
  /** Where it was put, in the world. */
  at: Placement;
  anchor: XRAnchor | null;
  /** Where it sits against its anchor, from the anchor's first pose. */
  relative: Placement | null;
  /** The anchor is followed by the browser at present. */
  tracked: boolean;
  /** No anchor will come: it stays at `at`. */
  unanchored: boolean;
  /** Not yet asked for: waiting for a frame to ask in. */
  waiting: boolean;
}

/** A mesh as WebXR's mesh detection gives it (`XRFrame.detectedMeshes`). */
interface XRMeshLike {
  readonly meshSpace: XRSpace;
  readonly vertices: Float32Array;
  readonly indices: Uint32Array;
  readonly lastChangedTime: number;
  readonly semanticLabel?: string;
}

type FrameWithMeshes = XRFrame & { readonly detectedMeshes?: Set<XRMeshLike> };

/** What a Meta Quest's browser adds to a session: its room setup and anchors kept between visits. */
type RoomSession = XRSession & {
  initiateRoomCapture?: () => Promise<void>;
  restorePersistentAnchor?: (handle: string) => Promise<XRAnchor>;
  deletePersistentAnchor?: (handle: string) => Promise<void>;
  readonly persistentAnchors?: ReadonlyArray<string> | Set<string>;
};

type PersistentAnchor = XRAnchor & { requestPersistentHandle?: () => Promise<string> };

interface KnownMesh {
  id: number;
  time: number;
  at: Placement;
  version: number;
  label: string | null;
  box: { centre: Vec3; size: Vec3 } | null;
  report: ARMesh | null;
}

/**
 * The box a mesh is, in its own axes, where it is one: every corner lies on
 * the bounds of all of them (within a millimetre), as a piece of furniture
 * of a Meta Quest's room setup does; else null.
 */
export function boxOfMesh(vertices: ArrayLike<number>): { centre: Vec3; size: Vec3 } | null {
  const count = Math.floor(vertices.length / 3);
  if (count < 8 || count > 64) return null;
  const low: Vec3 = [Infinity, Infinity, Infinity];
  const high: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count; i += 1) {
    for (let k = 0; k < 3; k += 1) {
      const v = vertices[3 * i + k];
      if (v < low[k]) low[k] = v;
      if (v > high[k]) high[k] = v;
    }
  }
  for (let i = 0; i < count; i += 1) {
    for (let k = 0; k < 3; k += 1) {
      const v = vertices[3 * i + k];
      if (Math.abs(v - low[k]) > BOX_WITHIN && Math.abs(v - high[k]) > BOX_WITHIN) return null;
    }
  }
  const size: Vec3 = [high[0] - low[0], high[1] - low[1], high[2] - low[2]];
  if (size.some((side) => !(side > BOX_WITHIN))) return null;
  return { centre: [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, (low[2] + high[2]) / 2], size };
}

/** How far a box's corner may lie off its bounds (`boxOfMesh`), in metres. */
const BOX_WITHIN = 0.001;

/** How long a held thing's anchor is waited for, to be kept (`keepAnchor`), in milliseconds. */
const KEEP_WAIT_MS = 4000;

/** Whether this browser offers AR sessions. */
export async function webxrSupported(): Promise<boolean> {
  const xr = typeof navigator !== 'undefined' ? navigator.xr : undefined;
  if (!xr || typeof xr.isSessionSupported !== 'function') return false;
  try {
    return await xr.isSessionSupported('immersive-ar');
  } catch {
    return false;
  }
}

export class WebXRBackend implements Backend {
  readonly name = 'webxr' as const;
  readonly units = 'metres' as const;
  readonly scaleFrom = 'metres' as const;
  readonly levelled = true;
  can: ARCapabilities = { surfaces: false, anchors: false, light: false, cameraPicture: false, overlay: false, worldSpace: false, photo: false, video: false, meshes: false, roomSetup: false, keep: false };
  tracking: ARTrackingState = 'starting';

  private session: XRSession | null = null;
  private space: XRReferenceSpace | null = null;
  private viewerSpace: XRReferenceSpace | null = null;
  /** The frame being drawn: valid only while it is. */
  private frame: XRFrame | null = null;
  private viewer: Placement | null = null;
  /** The turn between one viewer pose and the next. */
  private readonly turns = new TurnMeter();
  /** The inverse of the first view's projection, for lines of sight through other points of the screen. */
  private unproject: Float32Array | null = null;
  private readonly sights = new Map<string, Sight>();
  /** The frame in which the last line of sight through a point other than the middle was set up. */
  private lastNewSight = -Infinity;
  /** The controllers and hands (a headset's), each with its line of sight. */
  private readonly controllers = new Map<XRInputSource, Pointer>();
  /** The one the person aims with: the one that last acted, or the first found (the right hand's, if any). */
  private aiming: XRInputSource | null = null;
  /** Looks-and-pinches going on (a 'transient-pointer', as on Apple Vision Pro), with their rays this frame. */
  private readonly transient = new Map<XRInputSource, ARPointer | null>();
  /** Each input source's number (`ARPointer.id`). */
  private readonly numbers = new WeakMap<XRInputSource, number>();
  private nextNumber = 1;
  /** Presses taken by something drawn in the view, by the source pressing. */
  private readonly taken = new Map<XRInputSource, TakenPress>();
  /** Each plane's number, and how it stood when it was last reported. */
  private readonly planes = new WeakMap<XRPlane, { id: number; time: number; at: Placement; version: number; report: ARSurface | null }>();
  private nextPlaneId = 1;
  private surfacesCache: ARSurface[] = [];
  private surfacesFrame = -1;
  /** Each mesh's number, and how it stood when it was last reported. */
  private readonly meshesKnown = new WeakMap<XRMeshLike, KnownMesh>();
  private nextMeshId = 1;
  private meshesCache: ARMesh[] = [];
  private meshesFrame = -1;
  /** The room setup has been asked for in this session (once a session, on a Meta Quest). */
  private roomAsked = false;
  private frameCount = 0;
  private readonly held = new Map<Object3D, HeldInXR>();
  private lightProbe: XRLightProbeLike | null = null;
  private lastLight: ARLight | null = null;
  /** The first view of the frame being drawn: valid only while it is. */
  private view: XRView | null = null;
  private binding: CameraBinding | null = null;
  private reader: CameraTextureReader | null = null;
  private pictureFailures = 0;
  /** The picture read in the frame being drawn (undefined: not read yet). */
  private pictureOfFrame: ARCameraPicture | null | undefined = undefined;
  /** The browser's frame time, later for each frame (the camera's picture's time, for modules). */
  private frameTime = -Infinity;
  /** Which way up the camera's picture comes, where it is handed over at all. */
  private wayUp: WayUp | null = null;
  /** What a photo is drawn into, and the camera it is drawn from. */
  private captureTarget: WebGLRenderTarget | null = null;
  private captureCamera: PerspectiveCamera | null = null;
  private capturePixels = new Uint8Array(0);
  private captureImage: ImageData | null = null;
  /** The view's projection as it was when the lines of sight were asked for: across and down. */
  private seenBy: [number, number] = [0, 0];
  private readonly onEnd = () => this.ended();
  private readonly onInputs = (event: XRInputSourcesChangeEvent) => this.inputsChanged(event.added, event.removed);
  /**
   * A controller or a hand that acts becomes the one aimed with, before the
   * page hears of it; and the press is offered first to what is drawn in the
   * view (a panel of the page's controls), which may take it. Not a
   * phone's tap where the page is shown over the view: the page has heard
   * that finger itself, and would do what it asks for twice.
   */
  private readonly onSelectStart = (event: XRInputSourceEvent) => {
    const source = event.inputSource;
    const ray = this.rayOf(source, event.frame);
    // A press a panel takes leaves the aim with the hand it was with: one
    // hand can aim at the room while the other presses Place on the panel.
    const heard = source.targetRayMode === 'screen' && this.can.overlay;
    if (ray && !heard && this.host.pressStart(ray)) {
      this.taken.set(source, { id: ray.id, selected: false });
      return;
    }
    if (source.targetRayMode !== 'screen') this.aimWith(source);
  };
  private readonly onSelect = (event: XRInputSourceEvent) => {
    const source = event.inputSource;
    const taken = this.taken.get(source);
    if (taken) {
      taken.selected = true;
      return;
    }
    this.aimWith(source);
    this.host.select();
  };
  /** A press ends: let go (after its select) or broken off (the source lost). */
  private readonly onSelectEnd = (event: XRInputSourceEvent) => {
    const source = event.inputSource;
    const taken = this.taken.get(source);
    this.transient.delete(source);
    if (!taken) return;
    this.taken.delete(source);
    this.host.pressEnd(taken.id, this.rayOf(source, event.frame), taken.selected);
  };
  /** Taps on the page's own controls are not taps on the AR view. */
  private readonly onBeforeSelect = (event: Event) => {
    if (isThePages(event.target)) event.preventDefault();
  };

  constructor(private readonly options: ARSessionOptions, private readonly host: BackendHost) {}

  get ready(): boolean {
    return this.session !== null && this.frame !== null;
  }

  async start(): Promise<void> {
    const xr = navigator.xr;
    if (!xr) throw new ARSessionError('This browser has no AR of its own.');
    const { renderer, stage } = this.options;
    const picture = this.options.cameraPicture;
    // Camera access is asked for where the page reads the picture, and for
    // photos (`capture`), which put the scene on it. (On 2026-12-14 photos
    // stopped asking for a few hours, while an Android phone's AR view was
    // black for every page, camera access or not: a restart of the phone
    // cleared it, and with camera access asked for, photos then worked.)
    const wantsCamera = picture === 'wanted' || (picture !== 'needed' && this.options.capture === true);
    let session: XRSession;
    try {
      // First thing: the browser grants AR only from inside a tap.
      session = await xr.requestSession('immersive-ar', {
        requiredFeatures: picture === 'needed' ? ['hit-test', 'camera-access'] : ['hit-test'],
        optionalFeatures: ['anchors', 'plane-detection', 'mesh-detection', 'light-estimation', 'dom-overlay', ...(wantsCamera ? ['camera-access'] : [])],
        domOverlay: { root: stage },
      });
    } catch (err) {
      throw new ARSessionError('The browser did not start its AR view.', err);
    }
    this.session = session;
    // Heard from the first: the person may close the view as it opens.
    session.addEventListener('end', this.onEnd);
    const mustBeOpen = () => {
      if (this.session !== session) throw new ARSessionError('The AR view was closed before it had started.');
    };
    /** The view let go of again, by this page: no news to anyone. */
    const giveUp = async () => {
      session.removeEventListener('end', this.onEnd);
      await session.end().catch(() => undefined);
      this.session = null;
      this.space = null;
      this.viewerSpace = null;
      this.lightProbe = null;
      renderer.xr.enabled = false;
    };
    try {
      renderer.xr.enabled = true;
      renderer.xr.setReferenceSpaceType('local');
      // Three.js is given the older single layer unless the page asks for
      // projection layers (`layers.ts`).
      const draw = () => renderer.xr.setSession(session as unknown as Parameters<typeof renderer.xr.setSession>[0]);
      await (this.options.projectionLayers === true ? draw() : withoutProjectionLayers(draw));
      mustBeOpen();
      // From here on after Three.js's own: as the session ends it puts its
      // size and its loop back, and only then does the page hear of it.
      session.removeEventListener('end', this.onEnd);
      session.addEventListener('end', this.onEnd);
      this.space = renderer.xr.getReferenceSpace();
      const viewer = await session.requestReferenceSpace('viewer');
      mustBeOpen();
      this.viewerSpace = viewer;
    } catch (err) {
      const closed = this.session !== session;
      await giveUp();
      if (closed) throw new ARSessionError('The AR view was closed before it had started.', err);
      throw new ARSessionError('The browser started its AR view but the scene could not be drawn in it.', err);
    }

    const enabled = Array.isArray(session.enabledFeatures) ? session.enabledFeatures : null;
    const has = (feature: string, fallback: boolean) => (enabled ? enabled.includes(feature) : fallback);
    const withLight = session as WithLight;
    // The picture is read back, and drawn behind a photo, through WebGL 2, by
    // the renderer's context.
    const readable =
      Boolean(picture || this.options.capture) &&
      has('camera-access', false) &&
      typeof (globalThis as { XRWebGLBinding?: unknown }).XRWebGLBinding === 'function' &&
      typeof WebGL2RenderingContext !== 'undefined' &&
      renderer.getContext() instanceof WebGL2RenderingContext;
    this.can = {
      surfaces: has('plane-detection', false),
      anchors: has('anchors', typeof XRFrame !== 'undefined' && 'createAnchor' in XRFrame.prototype),
      light: has('light-estimation', false) && typeof withLight.requestLightProbe === 'function',
      cameraPicture: Boolean(picture) && readable,
      // The browser says it shows the page over the AR view only once it does.
      overlay: Boolean(session.domOverlayState),
      worldSpace: (session as XRSession & { interactionMode?: string }).interactionMode === 'world-space',
      photo: readable,
      video: readable && canRecord(),
      meshes: has('mesh-detection', false),
      roomSetup: typeof (session as RoomSession).initiateRoomCapture === 'function',
      // A browser that can give a kept anchor back can keep one (each
      // anchor's own `requestPersistentHandle` is asked for when it is
      // kept: the page's `XRAnchor` need not be the session's class).
      keep: has('anchors', false) && typeof (session as RoomSession).restorePersistentAnchor === 'function',
    };
    this.roomAsked = false;
    this.wayUp = readable && this.options.learnCameraWayUp !== false ? new WayUp() : null;
    if (picture === 'needed' && !this.can.cameraPicture) {
      // Granted, but not to be read here (no WebGL 2): the page cannot do
      // without it, and on 'auto' the engine runs instead.
      await giveUp();
      throw new ARSessionError('The browser\'s AR does not hand its camera picture to this page.');
    }
    if (this.can.light && withLight.requestLightProbe) {
      const probe = await withLight.requestLightProbe().catch(() => null);
      mustBeOpen();
      this.lightProbe = probe;
      if (!probe) this.can = { ...this.can, light: false };
    }
    session.addEventListener('select', this.onSelect);
    session.addEventListener('selectstart', this.onSelectStart);
    session.addEventListener('selectend', this.onSelectEnd);
    session.addEventListener('inputsourceschange', this.onInputs);
    stage.addEventListener('beforexrselect', this.onBeforeSelect);
    // The middle of the view is what a phone aims with: ask for it at once.
    // So are the controllers and hands there are already.
    this.sight(0.5, 0.5);
    this.inputsChanged(session.inputSources ? [...session.inputSources] : [], []);
  }

  async end(): Promise<void> {
    const session = this.session;
    if (!session) return;
    // The browser ends the session and says so ('end'), which lets go of
    // the rest; ending it twice is an error, which there is no need for.
    await session.end().catch(() => undefined);
    // (Another may have begun as the page heard of the end.)
    if (this.session === session) this.ended();
  }

  private ended(): void {
    const session = this.session;
    if (!session) return;
    session.removeEventListener('end', this.onEnd);
    session.removeEventListener('select', this.onSelect);
    session.removeEventListener('selectstart', this.onSelectStart);
    session.removeEventListener('selectend', this.onSelectEnd);
    session.removeEventListener('inputsourceschange', this.onInputs);
    this.options.stage.removeEventListener('beforexrselect', this.onBeforeSelect);
    for (const sight of this.sights.values()) sight.source?.cancel();
    this.sights.clear();
    for (const pointer of this.controllers.values()) pointer.sight.source?.cancel();
    this.controllers.clear();
    this.aiming = null;
    this.transient.clear();
    // Presses taken and never ended: broken off with the session.
    for (const taken of this.taken.values()) this.host.pressEnd(taken.id, null, false);
    this.taken.clear();
    for (const entry of this.held.values()) entry.anchor?.delete();
    this.held.clear();
    this.meshesCache = [];
    this.session = null;
    this.space = null;
    this.viewerSpace = null;
    this.frame = null;
    this.viewer = null;
    this.turns.reset();
    this.view = null;
    this.binding = null;
    this.reader?.dispose();
    this.reader = null;
    this.pictureFailures = 0;
    this.pictureOfFrame = undefined;
    this.wayUp = null;
    this.captureTarget?.dispose();
    this.captureTarget = null;
    this.captureCamera = null;
    this.capturePixels = new Uint8Array(0);
    this.captureImage = null;
    this.lightProbe = null;
    this.lastLight = null;
    this.surfacesCache = [];
    this.tracking = 'starting';
    this.options.renderer.xr.enabled = false;
    this.host.ended();
  }

  update(time: number, xrFrame: XRFrame | null): boolean {
    if (!xrFrame || !this.session || !this.space) return false;
    this.frame = xrFrame;
    this.frameTime = Math.max(time, this.frameTime + 1);
    this.frameCount += 1;
    const pose = xrFrame.getViewerPose(this.space);
    if (!pose) {
      this.tracking = 'lost';
      return false;
    }
    this.tracking = pose.emulatedPosition ? 'limited' : 'tracking';
    this.viewer = placementOf(pose.transform);
    this.turns.addOrientation(time, this.viewer.q);
    const view = pose.views[0];
    this.view = view ?? null;
    if (view) {
      this.unproject = invert4(view.projectionMatrix);
      this.noteView(view.projectionMatrix);
    }

    // The camera as the page sees it in its callbacks. (Three.js puts the
    // views' own poses on it again when it draws; A-Frame's Three.js puts
    // them on the camera entity, which is then the pose target.)
    const camera = this.options.poseTarget ?? this.options.camera;
    camera.position.set(this.viewer.p[0], this.viewer.p[1], this.viewer.p[2]);
    camera.quaternion.set(this.viewer.q[0], this.viewer.q[1], this.viewer.q[2], this.viewer.q[3]);

    for (const [key, sight] of this.sights) {
      if (key !== MIDDLE && this.frameCount - sight.asked > SIGHT_FORGOTTEN) {
        sight.source?.cancel();
        this.sights.delete(key);
        continue;
      }
      sight.hit = sight.source ? this.hitFrom(xrFrame, sight.source) : null;
    }
    for (const [source, pointer] of this.controllers) {
      pointer.sight.hit = pointer.sight.source ? this.hitFrom(xrFrame, pointer.sight.source) : null;
      const ray = xrFrame.getPose(source.targetRaySpace, this.space);
      if (!ray) {
        pointer.ray = null;
        continue;
      }
      pointer.ray = this.rayFrom(source, ray);
    }
    for (const source of this.transient.keys()) this.transient.set(source, this.rayOf(source, xrFrame));
    this.updateHeld(xrFrame);
    this.updateLight(xrFrame);
    if (view && this.wayUp?.learning && this.frameCount % WAY_UP_EVERY === 0) this.learnWayUp(view);
    return true;
  }

  /**
   * This frame's camera picture as a texture, with the camera's size, where
   * the browser hands one over. Throws where it cannot be had.
   */
  private cameraTexture(view: XRView): { texture: WebGLTexture; camera: XRCameraLike } | null {
    const { session } = this;
    const camera = (view as ViewWithCamera).camera;
    if (!session || !camera || camera.width <= 0 || camera.height <= 0) return null;
    if (!this.binding) {
      const { renderer } = this.options;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      // Three.js's own, where it draws through WebXR layers; else one of ours.
      const own = (renderer.xr.getBinding() as unknown as CameraBinding | null) ?? null;
      const Maker = (globalThis as unknown as { XRWebGLBinding: BindingMaker }).XRWebGLBinding;
      this.binding = own && typeof own.getCameraImage === 'function' ? own : new Maker(session, gl);
    }
    const texture = this.binding.getCameraImage(camera);
    return texture ? { texture, camera } : null;
  }

  private textureReader(): CameraTextureReader {
    this.reader ??= new CameraTextureReader(this.options.renderer.getContext() as WebGL2RenderingContext);
    return this.reader;
  }

  /**
   * A small grey copy of this frame's picture for `WayUp`, read as WebGL
   * draws, where the view has turned enough since the last.
   */
  private learnWayUp(view: XRView): void {
    const wayUp = this.wayUp;
    const camera = (view as ViewWithCamera).camera;
    if (!wayUp || !camera || camera.width <= 0 || camera.height <= 0) return;
    const size = pictureSizeFor(camera.width, camera.height, WAY_UP_LONGEST);
    const { fx, fy } = intrinsicsFrom(view.projectionMatrix, size.width, size.height);
    const rotation = placementOf(view.transform).q;
    if (!wayUp.wants(rotation, fx, fy)) return;
    const { renderer } = this.options;
    const target = renderer.getRenderTarget();
    try {
      const found = this.cameraTexture(view);
      if (!found) return;
      const data = this.textureReader().read(found.texture, size.width, size.height, true);
      wayUp.note(greyOf(data, size.width, size.height), rotation, fx, fy);
    } catch (err) {
      // Learned another time, or not at all: the picture is then read as
      // WebGL draws, as before.
      console.warn('[QUAR] The camera\'s picture could not be read to tell which way up it comes.', err);
      this.wayUp = null;
    } finally {
      renderer.resetState();
      renderer.setRenderTarget(target);
    }
  }

  afterFrame(): void {
    this.frame = null;
    this.view = null;
    this.pictureOfFrame = undefined;
  }

  cameraPicture(): ARCameraPicture | null {
    // Read once a frame, however often it is asked for.
    if (this.pictureOfFrame === undefined) this.pictureOfFrame = this.readPicture();
    return this.pictureOfFrame;
  }

  /**
   * The camera's picture of this frame, once it is known which way up the
   * browser hands it over (`WayUp`, from how it moves as the phone turns,
   * or remembered): a module that finds a hand in a picture turned over
   * would find a mirrored hand, and put it upside down.
   */
  cameraFrame(): ARCameraFrame | null {
    const picture = this.cameraPicture();
    if (!picture || !picture.orientationKnown || typeof ImageData === 'undefined') return null;
    const { data, width, height } = picture;
    return {
      image: new ImageData(new Uint8ClampedArray(data.buffer as ArrayBuffer, data.byteOffset, data.byteLength), width, height),
      width,
      height,
      fx: picture.fx,
      fy: picture.fy,
      cx: picture.cx,
      cy: picture.cy,
      position: picture.position,
      rotation: picture.rotation,
      time: this.frameTime,
    };
  }

  compose(canvas: HTMLCanvasElement, longest: number): boolean {
    const { view } = this;
    if (!this.can.photo || !view) return false;
    const { renderer, scene } = this.options;
    // The frame's render target, which Three.js has drawn this frame into:
    // the scene is drawn again, into a target of the picture's size.
    const drawingTo = renderer.getRenderTarget();
    const xrEnabled = renderer.xr.enabled;
    const autoClear = renderer.autoClear;
    let size: { width: number; height: number };
    let pixels: Uint8Array;
    try {
      const found = this.cameraTexture(view);
      if (!found) return false;
      size = pictureSizeFor(found.camera.width, found.camera.height, longest);
      const target = this.captureTargetFor(size.width, size.height, drawingTo);
      const camera = this.captureCameraFor(view);
      // Three.js would draw with the browser's views while it presents.
      renderer.xr.enabled = false;
      renderer.setRenderTarget(target);
      // The camera's picture, the right way up as far as that is known, as
      // the backdrop. The target stores sRGB: the picture is given to it in
      // linear light, as the scene is.
      this.textureReader().paint(found.texture, size.width, size.height, !(this.wayUp?.turnedOver ?? false), true);
      renderer.resetState();
      renderer.setRenderTarget(target);
      renderer.autoClear = false;
      // Depth and stencil cleared, the picture kept: the stencil may hold
      // what the last photo's page drew into it.
      renderer.clear(false, true, true);
      renderer.render(scene, camera);
      if (this.capturePixels.length !== size.width * size.height * 4) this.capturePixels = new Uint8Array(size.width * size.height * 4);
      pixels = this.capturePixels;
      renderer.readRenderTargetPixels(target, 0, 0, size.width, size.height, pixels);
    } finally {
      renderer.xr.enabled = xrEnabled;
      renderer.autoClear = autoClear;
      renderer.resetState();
      renderer.setRenderTarget(drawingTo);
    }
    if (canvas.width !== size.width || canvas.height !== size.height) {
      canvas.width = size.width;
      canvas.height = size.height;
    }
    const context = canvas.getContext('2d');
    if (!context) return false;
    // The drawing's first row is its bottom.
    // (Kept from one frame to the next: a recording asks for one in each, 5 MB at a phone camera's size.)
    let image = this.captureImage;
    if (!image || image.width !== size.width || image.height !== size.height) {
      image = context.createImageData(size.width, size.height);
      this.captureImage = image;
    }
    const row = size.width * 4;
    for (let y = 0; y < size.height; y += 1) image.data.set(pixels.subarray((size.height - 1 - y) * row, (size.height - y) * row), y * row);
    context.putImageData(image, 0, 0);
    return true;
  }

  /**
   * The render target a photo is drawn into, `width` x `height`, made again
   * when the size changes. Its class is Three.js's own, taken from the target
   * it draws the browser's frames into: the SDK does not load Three.js.
   */
  private captureTargetFor(width: number, height: number, drawingTo: WebGLRenderTarget | null): WebGLRenderTarget {
    const kept = this.captureTarget;
    if (kept && kept.width === width && kept.height === height) return kept;
    const Maker = (drawingTo as { constructor?: RenderTargetMaker } | null)?.constructor;
    if (!drawingTo || typeof Maker !== 'function') throw new ARSessionError('A photo cannot be drawn here: Three.js draws the browser\'s frames in a way this does not know.');
    kept?.dispose();
    this.captureTarget = new Maker(width, height, captureTargetOptions(this.options.renderer.getContext()));
    return this.captureTarget;
  }

  /** A camera with the view's own pose and projection, which the picture is aligned with. */
  private captureCameraFor(view: XRView): PerspectiveCamera {
    let camera = this.captureCamera;
    if (!camera) {
      // The page's camera without what hangs on it. Its own class, since the
      // SDK does not load Three.js; `copy` and not `clone`, since a camera's
      // `clone` copies its children whatever it is given (only `copy` takes
      // the choice).
      const Camera = this.options.camera.constructor as new () => PerspectiveCamera;
      camera = new Camera().copy(this.options.camera, false);
      camera.matrixAutoUpdate = false;
      camera.matrixWorldAutoUpdate = false;
      this.captureCamera = camera;
    }
    camera.matrixWorld.fromArray(view.transform.matrix);
    camera.matrix.copy(camera.matrixWorld);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    camera.projectionMatrix.fromArray(view.projectionMatrix);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    return camera;
  }

  private readPicture(): ARCameraPicture | null {
    const { frame, view, session } = this;
    if (!this.can.cameraPicture || !frame || !view || !session) return null;
    const { renderer } = this.options;
    const began = performance.now();
    // The frame's render target, which Three.js has set for drawing this frame.
    const target = renderer.getRenderTarget();
    try {
      const found = this.cameraTexture(view);
      if (!found) return null;
      const size = pictureSizeFor(found.camera.width, found.camera.height, this.options.pictureSize ?? PICTURE_SIZE);
      // The browser does not say which way up its texture is. Until it is
      // known (`WayUp`), the picture is read as WebGL draws, its first row
      // the bottom of the picture.
      const wayUp = this.wayUp;
      wayUp?.recall(began);
      const known = wayUp?.known ?? false;
      const data = this.textureReader().read(found.texture, size.width, size.height, !(wayUp?.turnedOver ?? false));
      const { fx, fy, cx, cy } = intrinsicsFrom(view.projectionMatrix, size.width, size.height);
      const at = placementOf(view.transform);
      this.pictureFailures = 0;
      return {
        data,
        width: size.width,
        height: size.height,
        fx,
        fy,
        cx,
        cy,
        position: at.p,
        rotation: at.q,
        orientationKnown: known,
        readMs: performance.now() - began,
      };
    } catch (err) {
      this.pictureFailures += 1;
      if (this.pictureFailures >= PICTURE_FAILURES) {
        console.warn('[QUAR] The camera\'s picture could not be read in the browser\'s AR; no more are asked for.', err);
        this.can = { ...this.can, cameraPicture: false };
      }
      return null;
    } finally {
      // Three.js takes stock of WebGL's state again, and draws to the
      // frame's render target as before.
      renderer.resetState();
      renderer.setRenderTarget(target);
    }
  }

  /**
   * The view as it is now. Turned between portrait and landscape, it sees
   * other ways through the same points of the screen: the lines of sight
   * asked for through them are let go, to be asked for afresh. The middle's
   * stays the middle's.
   */
  private noteView(projection: ArrayLike<number>): void {
    const [across, down] = this.seenBy;
    // (A lens that focuses changes its view by a little: that is no other view.)
    const near = (now: number, then: number) => Math.abs(now - then) < 0.05 * Math.abs(now);
    if (near(projection[0], across) && near(projection[5], down)) return;
    this.seenBy = [projection[0], projection[5]];
    for (const [key, sight] of this.sights) {
      if (key === MIDDLE) continue;
      sight.source?.cancel();
      this.sights.delete(key);
    }
  }

  /** The line of sight through a point of the screen, asked for the first time it is wanted. */
  private sight(x: number, y: number): Sight | null {
    const key = `${x.toFixed(3)} ${y.toFixed(3)}`;
    let sight = this.sights.get(key);
    if (sight) {
      sight.asked = this.frameCount;
      return sight;
    }
    const { session, viewerSpace } = this;
    if (!session || !viewerSpace || typeof session.requestHitTestSource !== 'function') return null;
    let offsetRay: XRRay | undefined;
    if (key !== MIDDLE) {
      // One more at a time, and the one asked for least lately makes room.
      if (this.frameCount - this.lastNewSight < NEW_SIGHT_EVERY) return null;
      const others = [...this.sights].filter(([k]) => k !== MIDDLE);
      if (others.length >= MOST_SIGHTS) {
        const [oldest, least] = others.reduce((a, b) => (b[1].asked < a[1].asked ? b : a));
        least.source?.cancel();
        this.sights.delete(oldest);
      }
      const direction = this.directionThrough(x, y);
      if (!direction || typeof XRRay === 'undefined') return null; // asked again next frame
      offsetRay = new XRRay({ x: 0, y: 0, z: 0, w: 1 }, { x: direction[0], y: direction[1], z: direction[2], w: 0 });
      this.lastNewSight = this.frameCount;
    }
    sight = { source: null, asked: this.frameCount, hit: null };
    this.sights.set(key, sight);
    const made = sight;
    const request = session.requestHitTestSource(offsetRay ? { space: viewerSpace, offsetRay } : { space: viewerSpace });
    if (!request) return sight;
    request.then(
      (source) => {
        if (this.sights.get(key) === made) made.source = source;
        else source.cancel();
      },
      (err: unknown) => console.warn('A hit test could not be set up', err)
    );
    return sight;
  }

  /** The way through a point of the screen, in the viewer's own axes. */
  private directionThrough(x: number, y: number): Vec3 | null {
    const m = this.unproject;
    if (!m) return null;
    const nx = 2 * x - 1;
    const ny = 1 - 2 * y;
    // A point on the near plane, back through the projection.
    const px = m[0] * nx + m[4] * ny - m[8] + m[12];
    const py = m[1] * nx + m[5] * ny - m[9] + m[13];
    const pz = m[2] * nx + m[6] * ny - m[10] + m[14];
    const pw = m[3] * nx + m[7] * ny - m[11] + m[15];
    if (Math.abs(pw) < 1e-12) return null;
    return unit([px / pw, py / pw, pz / pw]);
  }

  private hitFrom(frame: XRFrame, source: XRHitTestSource): ARHit | null {
    const space = this.space;
    if (!space || !this.viewer) return null;
    for (const result of frame.getHitTestResults(source)) {
      const pose = result.getPose(space);
      if (!pose) continue;
      const { p, q } = placementOf(pose.transform);
      // A hit test result's Y axis is the surface's normal.
      const normal = rotate(q, [0, 1, 0]);
      const distance = Math.hypot(p[0] - this.viewer.p[0], p[1] - this.viewer.p[1], p[2] - this.viewer.p[2]);
      return { position: p, normal, upright: Math.abs(normal[1]) < 0.5, distance, kind: 'surface', surface: this.surfaceUnder(p), points: null };
    }
    return null;
  }

  /**
   * The plane found that a hit lies on (the nearest, where planes overlap),
   * or null: the browser's hit tests do not say, and where it reports no
   * planes there is none to name.
   */
  private surfaceUnder(p: Vec3): number | null {
    let best: { id: number; off: number } | null = null;
    for (const surface of this.surfaces()) {
      const [n, c] = [surface.normal, surface.centre];
      const off = Math.abs((p[0] - c[0]) * n[0] + (p[1] - c[1]) * n[1] + (p[2] - c[2]) * n[2]);
      if (off > ON_PLANE || (best && off >= best.off)) continue;
      if (outsideOutline(surface.outline, n, p) > NEAR_OUTLINE) continue;
      best = { id: surface.id, off };
    }
    return best ? best.id : null;
  }

  hitTest(x: number, y: number): ARHit | null {
    const sight = this.sight(x, y);
    return sight ? sight.hit : null;
  }

  aim(): ARHit | null {
    const pointer = this.aiming ? this.controllers.get(this.aiming) : undefined;
    return pointer ? pointer.sight.hit : this.hitTest(0.5, 0.5);
  }

  pointer(): ARPointer | null {
    const pointer = this.aiming ? this.controllers.get(this.aiming) : undefined;
    return pointer ? pointer.ray : null;
  }

  pointers(): ARPointer[] {
    const rays: ARPointer[] = [];
    for (const pointer of this.controllers.values()) if (pointer.ray) rays.push(pointer.ray);
    for (const ray of this.transient.values()) if (ray) rays.push(ray);
    return rays;
  }

  /** Where `source` points in `xrFrame`, in the session's world; null where the browser does not say. */
  private rayOf(source: XRInputSource, xrFrame: XRFrame | null | undefined): ARPointer | null {
    const space = this.space;
    if (!xrFrame || !space) return null;
    if (source.targetRayMode === 'transient-pointer' && !this.transient.has(source)) this.transient.set(source, null);
    let pose: XRPose | null | undefined;
    try {
      pose = xrFrame.getPose(source.targetRaySpace, space);
    } catch {
      // A frame that is no longer active (an event's, read late).
      pose = null;
    }
    return pose ? this.rayFrom(source, pose) : null;
  }

  private rayFrom(source: XRInputSource, pose: XRPose): ARPointer {
    let id = this.numbers.get(source);
    if (id === undefined) {
      id = this.nextNumber++;
      this.numbers.set(source, id);
    }
    const at = placementOf(pose.transform);
    // A target ray points along its space's -Z (the turn is of unit length).
    const hand = source.handedness === 'left' || source.handedness === 'right' ? source.handedness : 'none';
    const ray: ARPointer = { origin: at.p, direction: rotate(at.q, [0, 0, -1]), hand, id };
    if (source.targetRayMode === 'transient-pointer') ray.transient = true;
    return ray;
  }

  /**
   * Controllers and hands come and go (put down, picked up, hands seen or
   * not). Each one that points ('tracked-pointer': not a phone's taps, nor
   * a look) gets a hit test source along its ray.
   */
  private inputsChanged(added: readonly XRInputSource[], removed: readonly XRInputSource[]): void {
    for (const source of removed) {
      this.controllers.get(source)?.sight.source?.cancel();
      this.controllers.delete(source);
      if (this.aiming === source) this.aiming = null;
      this.transient.delete(source);
      // Its selectend should come first; where it does not, the press is broken off.
      const taken = this.taken.get(source);
      if (taken) {
        this.taken.delete(source);
        this.host.pressEnd(taken.id, null, false);
      }
    }
    const session = this.session;
    for (const source of added) {
      if (source.targetRayMode !== 'tracked-pointer' || this.controllers.has(source) || !session || typeof session.requestHitTestSource !== 'function') continue;
      const pointer: Pointer = { sight: { source: null, asked: this.frameCount, hit: null }, ray: null };
      this.controllers.set(source, pointer);
      const request = session.requestHitTestSource({ space: source.targetRaySpace });
      request?.then(
        (made) => {
          if (this.controllers.get(source) === pointer) pointer.sight.source = made;
          else made.cancel();
        },
        (err: unknown) => console.warn('A hit test along a controller\'s ray could not be set up', err)
      );
    }
    if (!this.aiming || !this.controllers.has(this.aiming)) {
      const all = [...this.controllers.keys()];
      this.aiming = all.find((source) => source.handedness === 'right') ?? all[0] ?? null;
    }
  }

  /** Aim with `source` from now on, if it is a controller or a hand. */
  private aimWith(source: XRInputSource | undefined): void {
    if (source && this.controllers.has(source)) this.aiming = source;
  }

  surfaces(): ARSurface[] {
    const frame = this.frame;
    const space = this.space;
    if (!frame || !space || this.surfacesFrame === this.frameCount) return this.surfacesCache;
    this.surfacesFrame = this.frameCount;
    let planes: Set<XRPlane> | undefined;
    try {
      planes = frame.detectedPlanes;
    } catch {
      planes = undefined;
    }
    if (!planes) return this.surfacesCache;
    const found: ARSurface[] = [];
    for (const plane of planes) {
      const pose = frame.getPose(plane.planeSpace, space);
      if (!pose) continue;
      const at = placementOf(pose.transform);
      // A plane's outline is given against the plane's own place, which the
      // browser may move without counting it a change: either makes it new.
      let known = this.planes.get(plane);
      if (!known) {
        known = { id: this.nextPlaneId, time: plane.lastChangedTime, at, version: 0, report: null };
        this.nextPlaneId += 1;
        this.planes.set(plane, known);
      } else if (known.time !== plane.lastChangedTime || moved(known.at, at)) {
        known.time = plane.lastChangedTime;
        known.at = at;
        known.version += 1;
        known.report = null;
      }
      const id = known.id;
      if (known.report) {
        // As it was: nothing of it is worked out again.
        found.push(known.report);
        continue;
      }
      // The polygon lies in the plane's own X-Z plane; a closing corner
      // that repeats the first is left out.
      const corners = plane.polygon.map((point) => [point.x, point.y, point.z] as Vec3);
      if (corners.length > 1) {
        const [a, b] = [corners[0], corners[corners.length - 1]];
        if (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1e-6) corners.pop();
      }
      const outline: number[] = [];
      const centre: Vec3 = [0, 0, 0];
      for (const corner of corners) {
        const p = add(at.p, rotate(at.q, corner));
        outline.push(p[0], p[1], p[2]);
        centre[0] += p[0] / corners.length;
        centre[1] += p[1] / corners.length;
        centre[2] += p[2] / corners.length;
      }
      let area = 0;
      for (let i = 0; i < corners.length; i += 1) {
        const [a, b] = [corners[i], corners[(i + 1) % corners.length]];
        area += a[0] * b[2] - b[0] * a[2];
      }
      const normal = rotate(at.q, [0, 1, 0]);
      known.report = {
        id,
        upright: plane.orientation ? plane.orientation === 'vertical' : Math.abs(normal[1]) < 0.5,
        floor: false,
        centre: corners.length ? centre : at.p,
        normal,
        outline,
        area: Math.abs(area) / 2,
        changed: known.version,
        label: plane.semanticLabel ? String(plane.semanticLabel).toLowerCase() : null,
      };
      found.push(known.report);
    }
    // The floor: the one the browser calls the floor, or else the lowest
    // level surface facing up, well below where the phone started.
    const named = found.find((surface) => surface.label === 'floor');
    const floor = named || found
      .filter((surface) => !surface.upright && surface.normal[1] > 0.9 && surface.centre[1] < -FLOOR_BELOW)
      .sort((a, b) => a.centre[1] - b.centre[1])[0];
    for (const surface of found) surface.floor = surface === floor;
    this.surfacesCache = found;
    return found;
  }

  meshes(): ARMesh[] {
    const frame = this.frame as FrameWithMeshes | null;
    const space = this.space;
    if (!frame || !space || this.meshesFrame === this.frameCount) return this.meshesCache;
    this.meshesFrame = this.frameCount;
    let meshes: Set<XRMeshLike> | undefined;
    try {
      meshes = frame.detectedMeshes;
    } catch {
      meshes = undefined;
    }
    if (!meshes) return this.meshesCache;
    const found: ARMesh[] = [];
    for (const mesh of meshes) {
      const pose = frame.getPose(mesh.meshSpace, space);
      if (!pose) continue;
      const at = placementOf(pose.transform);
      let known = this.meshesKnown.get(mesh);
      if (!known || known.time !== mesh.lastChangedTime) {
        // New, or changed in shape: what it is is worked out again.
        const label = mesh.semanticLabel ? String(mesh.semanticLabel).toLowerCase() : null;
        const box = label === 'global mesh' ? null : boxOfMesh(mesh.vertices);
        known = { id: known?.id ?? this.nextMeshId++, time: mesh.lastChangedTime, at, version: (known?.version ?? -1) + 1, label, box, report: null };
        this.meshesKnown.set(mesh, known);
      } else if (moved(known.at, at)) {
        known.at = at;
        known.version += 1;
        known.report = null;
      }
      if (!known.report) {
        const { box } = known;
        const inWorld: ARBox | null = box ? { centre: add(at.p, rotate(at.q, box.centre)), rotation: [...at.q] as Quat, size: [...box.size] as Vec3 } : null;
        known.report = {
          id: known.id,
          label: known.label,
          room: known.label === 'global mesh' || (!box && mesh.vertices.length / 3 > 64),
          position: [...at.p] as Vec3,
          rotation: [...at.q] as Quat,
          vertices: mesh.vertices,
          indices: mesh.indices,
          box: inWorld,
          changed: known.version,
        };
      }
      found.push(known.report);
    }
    this.meshesCache = found;
    return found;
  }

  /** A Meta Quest's room setup, from inside the AR view: once a session, as its browser allows. */
  async setUpRoom(): Promise<boolean> {
    const session = this.session as RoomSession | null;
    if (!session || !this.can.roomSetup || this.roomAsked || typeof session.initiateRoomCapture !== 'function') return false;
    this.roomAsked = true;
    try {
      await session.initiateRoomCapture();
      return true;
    } catch (err) {
      console.warn('[QUAR] The headset did not start its room setup.', err);
      return false;
    }
  }

  /**
   * Make the anchor `object` is held on last beyond the session (a Meta
   * Quest's persistent anchors), once the browser has made it and placed it:
   * its handle, and where the thing sits against it.
   */
  async keepAnchor(object: Object3D): Promise<KeptAnchor | null> {
    if (!this.can.keep) return null;
    const entry = this.held.get(object);
    if (!entry) return null;
    const until = Date.now() + KEEP_WAIT_MS;
    while ((!entry.anchor || !entry.relative) && !entry.unanchored && Date.now() < until && this.held.get(object) === entry) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const anchor = entry.anchor as PersistentAnchor | null;
    const relative = entry.relative;
    if (this.held.get(object) !== entry || !anchor || !relative || typeof anchor.requestPersistentHandle !== 'function') return null;
    try {
      const handle = await anchor.requestPersistentHandle();
      return typeof handle === 'string' && handle ? { handle, relative: { p: [...relative.p] as Vec3, q: [...relative.q] as Quat } } : null;
    } catch (err) {
      console.warn('[QUAR] The browser did not keep the anchor.', err);
      return null;
    }
  }

  /** Hold `object` on an anchor kept before, where the browser gives it back. */
  async bringBack(object: Object3D, kept: KeptAnchor): Promise<boolean> {
    const session = this.session as RoomSession | null;
    if (!session || !this.can.keep || typeof session.restorePersistentAnchor !== 'function') return false;
    let anchor: XRAnchor;
    try {
      anchor = await session.restorePersistentAnchor(kept.handle);
    } catch {
      return false;
    }
    if (this.session !== session) {
      anchor.delete();
      return false;
    }
    this.release(object);
    this.held.set(object, {
      at: { p: [object.position.x, object.position.y, object.position.z], q: normalizeQuat([object.quaternion.x, object.quaternion.y, object.quaternion.z, object.quaternion.w]) },
      anchor,
      relative: { p: [...kept.relative.p] as Vec3, q: normalizeQuat([...kept.relative.q] as Quat) },
      tracked: false,
      unanchored: false,
      waiting: false,
    });
    return true;
  }

  async forgetAnchor(handle: string): Promise<void> {
    const session = this.session as RoomSession | null;
    if (!session || typeof session.deletePersistentAnchor !== 'function') return;
    try {
      await session.deletePersistentAnchor(handle);
    } catch {
      // Already gone.
    }
  }

  keptHandles(): string[] | null {
    const session = this.session as RoomSession | null;
    if (!session || !this.can.keep) return null;
    try {
      const handles = session.persistentAnchors;
      return handles ? [...handles] : null;
    } catch {
      return null;
    }
  }

  up(): Vec3 {
    return [0, 1, 0];
  }

  hold(object: Object3D): boolean {
    if (!this.session) return false;
    this.release(object);
    const at: Placement = {
      p: [object.position.x, object.position.y, object.position.z],
      q: normalizeQuat([object.quaternion.x, object.quaternion.y, object.quaternion.z, object.quaternion.w]),
    };
    const entry: HeldInXR = { at, anchor: null, relative: null, tracked: false, unanchored: !this.can.anchors, waiting: this.can.anchors };
    this.held.set(object, entry);
    if (this.frame) this.anchor(object, entry, this.frame);
    return true;
  }

  /** Ask the browser for an anchor where `object` was put. */
  private anchor(object: Object3D, entry: HeldInXR, frame: XRFrame): void {
    entry.waiting = false;
    const space = this.space;
    if (!space || typeof frame.createAnchor !== 'function' || typeof XRRigidTransform === 'undefined') {
      entry.unanchored = true;
      return;
    }
    const { p, q } = entry.at;
    const asked = frame.createAnchor(new XRRigidTransform({ x: p[0], y: p[1], z: p[2] }, { x: q[0], y: q[1], z: q[2], w: q[3] }), space);
    if (!asked) {
      entry.unanchored = true;
      return;
    }
    asked.then(
      (anchor) => {
        if (this.held.get(object) === entry) entry.anchor = anchor;
        else anchor.delete();
      },
      () => {
        entry.unanchored = true;
      }
    );
  }

  private updateHeld(frame: XRFrame): void {
    const space = this.space;
    if (!space) return;
    for (const [object, entry] of this.held) {
      if (entry.waiting) this.anchor(object, entry, frame);
      if (!entry.anchor) continue;
      entry.tracked = !frame.trackedAnchors || frame.trackedAnchors.has(entry.anchor);
      const pose = entry.tracked ? frame.getPose(entry.anchor.anchorSpace, space) : undefined;
      if (!pose) {
        entry.tracked = false;
        continue;
      }
      const anchorAt = placementOf(pose.transform);
      if (!entry.relative) entry.relative = chain(inverse(anchorAt), entry.at);
      const now = chain(anchorAt, entry.relative);
      object.position.set(now.p[0], now.p[1], now.p[2]);
      object.quaternion.set(now.q[0], now.q[1], now.q[2], now.q[3]);
    }
  }

  release(object: Object3D): void {
    const entry = this.held.get(object);
    if (!entry) return;
    entry.anchor?.delete();
    this.held.delete(object);
  }

  releaseAll(): void {
    for (const entry of this.held.values()) entry.anchor?.delete();
    this.held.clear();
  }

  holds(object: Object3D): boolean {
    return this.held.has(object);
  }

  heldObjects(): Object3D[] {
    return [...this.held.keys()];
  }

  located(object: Object3D): boolean {
    const entry = this.held.get(object);
    if (!entry) return false;
    // Without an anchor it stays where it was put, in a world the browser
    // keeps in place itself.
    return entry.unanchored || entry.anchor === null || entry.tracked;
  }

  private updateLight(frame: XRFrame): void {
    const probe = this.lightProbe;
    const space = this.space;
    const estimate = probe ? (frame as FrameWithLight).getLightEstimate?.(probe) : null;
    if (!probe || !space || !estimate) return;
    const pose = frame.getPose(probe.probeSpace, space);
    const turn = pose ? placementOf(pose.transform).q : ([0, 0, 0, 1] as Quat);
    const d = estimate.primaryLightDirection;
    const i = estimate.primaryLightIntensity;
    const direction = d ? unit(rotate(turn, [d.x, d.y, d.z])) : null;
    this.lastLight = {
      direction,
      intensity: i ? [i.x, i.y, i.z] : [0, 0, 0],
      // In the probe's space, as the direction is: turned into the world.
      harmonics: estimate.sphericalHarmonicsCoefficients ? turnHarmonics(turn, estimate.sphericalHarmonicsCoefficients) : null,
    };
  }

  light(): ARLight | null {
    return this.lastLight;
  }

  /** By the turn between the viewer's poses, which the browser keeps following by its motion sensors. */
  turnRate(now: number): number | null {
    return this.turns.held(now);
  }

  /** The browser's AR keeps up with its own frames: too fast is 90 degrees a second there. */
  trackingRate(): number | null {
    return null;
  }

  details(): EngineDetails | null {
    return null;
  }

  /** The browser's world is in metres: a phone's height has nothing to size. */
  setPhoneHeight(): void {}
}

/** The inverse of a 4x4 matrix in column order, or null if it has none. */
export function invert4(m: Float32Array): Float32Array | null {
  const inv = new Float32Array(16);
  inv[0] = m[5] * m[10] * m[15] - m[5] * m[11] * m[14] - m[9] * m[6] * m[15] + m[9] * m[7] * m[14] + m[13] * m[6] * m[11] - m[13] * m[7] * m[10];
  inv[4] = -m[4] * m[10] * m[15] + m[4] * m[11] * m[14] + m[8] * m[6] * m[15] - m[8] * m[7] * m[14] - m[12] * m[6] * m[11] + m[12] * m[7] * m[10];
  inv[8] = m[4] * m[9] * m[15] - m[4] * m[11] * m[13] - m[8] * m[5] * m[15] + m[8] * m[7] * m[13] + m[12] * m[5] * m[11] - m[12] * m[7] * m[9];
  inv[12] = -m[4] * m[9] * m[14] + m[4] * m[10] * m[13] + m[8] * m[5] * m[14] - m[8] * m[6] * m[13] - m[12] * m[5] * m[10] + m[12] * m[6] * m[9];
  inv[1] = -m[1] * m[10] * m[15] + m[1] * m[11] * m[14] + m[9] * m[2] * m[15] - m[9] * m[3] * m[14] - m[13] * m[2] * m[11] + m[13] * m[3] * m[10];
  inv[5] = m[0] * m[10] * m[15] - m[0] * m[11] * m[14] - m[8] * m[2] * m[15] + m[8] * m[3] * m[14] + m[12] * m[2] * m[11] - m[12] * m[3] * m[10];
  inv[9] = -m[0] * m[9] * m[15] + m[0] * m[11] * m[13] + m[8] * m[1] * m[15] - m[8] * m[3] * m[13] - m[12] * m[1] * m[11] + m[12] * m[3] * m[9];
  inv[13] = m[0] * m[9] * m[14] - m[0] * m[10] * m[13] - m[8] * m[1] * m[14] + m[8] * m[2] * m[13] + m[12] * m[1] * m[10] - m[12] * m[2] * m[9];
  inv[2] = m[1] * m[6] * m[15] - m[1] * m[7] * m[14] - m[5] * m[2] * m[15] + m[5] * m[3] * m[14] + m[13] * m[2] * m[7] - m[13] * m[3] * m[6];
  inv[6] = -m[0] * m[6] * m[15] + m[0] * m[7] * m[14] + m[4] * m[2] * m[15] - m[4] * m[3] * m[14] - m[12] * m[2] * m[7] + m[12] * m[3] * m[6];
  inv[10] = m[0] * m[5] * m[15] - m[0] * m[7] * m[13] - m[4] * m[1] * m[15] + m[4] * m[3] * m[13] + m[12] * m[1] * m[7] - m[12] * m[3] * m[5];
  inv[14] = -m[0] * m[5] * m[14] + m[0] * m[6] * m[13] + m[4] * m[1] * m[14] - m[4] * m[2] * m[13] - m[12] * m[1] * m[6] + m[12] * m[2] * m[5];
  inv[3] = -m[1] * m[6] * m[11] + m[1] * m[7] * m[10] + m[5] * m[2] * m[11] - m[5] * m[3] * m[10] - m[9] * m[2] * m[7] + m[9] * m[3] * m[6];
  inv[7] = m[0] * m[6] * m[11] - m[0] * m[7] * m[10] - m[4] * m[2] * m[11] + m[4] * m[3] * m[10] + m[8] * m[2] * m[7] - m[8] * m[3] * m[6];
  inv[11] = -m[0] * m[5] * m[11] + m[0] * m[7] * m[9] + m[4] * m[1] * m[11] - m[4] * m[3] * m[9] - m[8] * m[1] * m[7] + m[8] * m[3] * m[5];
  inv[15] = m[0] * m[5] * m[10] - m[0] * m[6] * m[9] - m[4] * m[1] * m[10] + m[4] * m[2] * m[9] + m[8] * m[1] * m[6] - m[8] * m[2] * m[5];
  const det = m[0] * inv[0] + m[1] * inv[4] + m[2] * inv[8] + m[3] * inv[12];
  if (Math.abs(det) < 1e-12) return null;
  for (let i = 0; i < 16; i += 1) inv[i] /= det;
  return inv;
}
