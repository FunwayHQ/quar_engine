/**
 * The made-up room all round in a headset's VR view: for a headset whose
 * browser has VR (`immersive-vr`) and no AR, as Apple Vision Pro's Safari
 * has. The desktop preview's room (`preview/room.ts`) is drawn into each eye
 * before Three.js draws the page's scene over it, at its real size, its
 * floor on the real floor where the browser knows where that is
 * (`local-floor`); the person walks and looks round in it with their own
 * body. The floor, the walls and the table top are found as they come into
 * view, as at a desk, and hit tests land on them; what is held stays put.
 *
 * Aimed as a headset's AR is: with the controller or hand that last acted
 * where there is one (a Meta Quest's, with `?tracking=vr`), else with the
 * middle of the view; and while a look-and-pinch lasts (Apple Vision Pro's
 * 'transient-pointer'), along where the eyes looked as the fingers met. A
 * press goes first to what is drawn in the view and takes it (the panel of
 * the page's controls, `Gestures`), as on the browser's AR.
 *
 * The room's depth is not the scene's: what the scene draws stands in front
 * of the room's surfaces, as it does in front of the camera's picture on a
 * phone (a door to the sea, a lake under the ice and a hive in a wall show
 * through them). The room's surfaces hide what is behind them only through
 * `RoomOccluder`, as a Quest's room does.
 *
 * No camera picture, no photos or video, no light estimate, nothing kept
 * between visits. Not tried on a headset of any kind: written against the
 * WebXR specification and tried on IWER.
 */

import type { Object3D } from 'three';
import type { Backend, BackendHost } from '../backend';
import type {
  ARCameraFrame,
  ARCameraPicture,
  ARCapabilities,
  ARHit,
  ARLight,
  ARPointer,
  ARSessionOptions,
  ARSurface,
  ARTrackingState,
  EngineDetails,
} from '../types';
import { ARSessionError } from '../errors';
import { normalizeQuat, rotate, unit, type Quat, type Vec3 } from '../world';
import { withoutProjectionLayers } from '../webxr/layers';
import { invert4 } from '../webxr/WebXRBackend';
import { roomPainter, type MadeUpRoomPainter } from '../preview/furnished';
import { multiply4, roomProjection } from '../preview/painter';
import { FLOOR_Y, Finding, landing } from '../preview/room';

interface Placement {
  p: Vec3;
  q: Quat;
}

const placementOf = (transform: XRRigidTransform): Placement => ({
  p: [transform.position.x, transform.position.y, transform.position.z],
  q: normalizeQuat([transform.orientation.x, transform.orientation.y, transform.orientation.z, transform.orientation.w]),
});

/** A press that something drawn in the view took (`BackendHost.pressStart`). */
interface TakenPress {
  id: number;
  /** Its select came: the press was let go, not broken off. */
  selected: boolean;
}

/** Whether this browser offers a VR view (`immersive-vr`). */
export async function vrSupported(): Promise<boolean> {
  const xr = typeof navigator !== 'undefined' ? navigator.xr : undefined;
  if (!xr || typeof xr.isSessionSupported !== 'function') return false;
  try {
    return await xr.isSessionSupported('immersive-vr');
  } catch {
    return false;
  }
}

/**
 * Whether a browser's user agent is WebKit's own (Safari, on a Mac, an
 * iPhone or Apple Vision Pro), not Chromium's, Firefox's or a Quest's.
 */
export function webKitAgent(agent = typeof navigator !== 'undefined' ? navigator.userAgent : ''): boolean {
  return /AppleWebKit\//.test(agent) && !/Chrome|Chromium|CriOS|Edg\/|EdgiOS|Firefox|FxiOS|OculusBrowser|SamsungBrowser|Quest/.test(agent);
}

/**
 * Whether 'auto' takes the made-up room in VR: a WebKit browser with VR and
 * no AR, which Apple Vision Pro's Safari is (called once AR has been found
 * wanting). A Quest's browser has AR, and keeps it.
 */
export async function vrInsteadOfAR(): Promise<boolean> {
  return webKitAgent() && (await vrSupported());
}

export class VRBackend implements Backend {
  readonly name = 'vr' as const;
  readonly units = 'metres' as const;
  readonly scaleFrom = 'metres' as const;
  readonly levelled = true;
  readonly can: ARCapabilities = {
    surfaces: true,
    anchors: true,
    light: false,
    cameraPicture: false,
    overlay: false,
    worldSpace: true,
    photo: false,
    video: false,
    meshes: false,
    roomSetup: false,
    keep: false,
  };
  tracking: ARTrackingState = 'starting';

  private session: XRSession | null = null;
  private space: XRReferenceSpace | null = null;
  private viewer: Placement | null = null;
  private painter: MadeUpRoomPainter | null = null;
  private readonly finding = new Finding();
  private readonly held = new Set<Object3D>();
  /** Whether the room's floor is on the real floor (`local-floor` granted). */
  private floorKnown = false;
  /** The renderer's colour clear as the page had it: off while the room is drawn under the scene. */
  private autoClearColor: boolean | null = null;
  private lastTime: number | null = null;
  private frames = 0;
  /** The inverse of the first view's projection, for lines of sight through points of the view. */
  private unproject: Float32Array | null = null;
  private readonly view = new Float32Array(16);
  private readonly projection = new Float32Array(16);
  private readonly viewProjection = new Float32Array(16);
  /** The controllers and hands, each with its ray in the frame last drawn. */
  private readonly controllers = new Map<XRInputSource, ARPointer | null>();
  /** The one the person aims with: the one that last acted, or the first found (the right hand's, if any). */
  private aiming: XRInputSource | null = null;
  /** Looks-and-pinches going on, with their rays. */
  private readonly transient = new Map<XRInputSource, ARPointer | null>();
  /** The look-and-pinch begun last, while it lasts: what is aimed with where no controller is. */
  private pinching: XRInputSource | null = null;
  private readonly numbers = new WeakMap<XRInputSource, number>();
  private nextNumber = 1;
  /** Presses taken by something drawn in the view, by the source pressing. */
  private readonly taken = new Map<XRInputSource, TakenPress>();

  private readonly onEnd = () => this.ended();
  private readonly onInputs = (event: XRInputSourcesChangeEvent) => this.inputsChanged(event.added, event.removed);
  private readonly onSelectStart = (event: XRInputSourceEvent) => {
    const source = event.inputSource;
    const ray = this.rayOf(source, event.frame);
    if (source.targetRayMode === 'transient-pointer') {
      this.pinching = source;
      this.transient.set(source, ray);
    }
    if (ray && this.host.pressStart(ray)) {
      this.taken.set(source, { id: ray.id, selected: false });
      return;
    }
    this.aimWith(source);
  };
  private readonly onSelect = (event: XRInputSourceEvent) => {
    const source = event.inputSource;
    // Where the eyes and the hand are as the fingers part: what the page's select aims along.
    if (this.transient.has(source)) this.transient.set(source, this.rayOf(source, event.frame) ?? this.transient.get(source) ?? null);
    const taken = this.taken.get(source);
    if (taken) {
      taken.selected = true;
      return;
    }
    this.aimWith(source);
    this.host.select();
  };
  private readonly onSelectEnd = (event: XRInputSourceEvent) => {
    const source = event.inputSource;
    const taken = this.taken.get(source);
    this.transient.delete(source);
    if (this.pinching === source) this.pinching = null;
    if (!taken) return;
    this.taken.delete(source);
    this.host.pressEnd(taken.id, this.rayOf(source, event.frame), taken.selected);
  };

  constructor(private readonly options: ARSessionOptions, private readonly host: BackendHost) {}

  get ready(): boolean {
    return this.session !== null && this.viewer !== null;
  }

  async start(): Promise<void> {
    if (this.options.cameraPicture === 'needed') {
      throw new ARSessionError('This page reads the camera\'s picture, and a VR view has none: try it on a phone.');
    }
    const xr = navigator.xr;
    if (!xr) throw new ARSessionError('This browser has no VR view.');
    const { renderer } = this.options;
    let session: XRSession;
    try {
      // First thing: the browser grants VR only from inside a tap.
      session = await xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor'] });
    } catch (err) {
      throw new ARSessionError('The browser did not start its VR view.', err);
    }
    this.session = session;
    // Heard from the first: the person may close the view as it opens.
    session.addEventListener('end', this.onEnd);
    const mustBeOpen = () => {
      if (this.session !== session) throw new ARSessionError('The VR view was closed before it had started.');
    };
    try {
      renderer.xr.enabled = true;
      renderer.xr.setReferenceSpaceType('local');
      // The older single layer: the room is drawn into its framebuffer.
      await withoutProjectionLayers(() => renderer.xr.setSession(session as unknown as Parameters<typeof renderer.xr.setSession>[0]));
      mustBeOpen();
      // From here on after Three.js's own: as the session ends it puts its
      // size and its loop back, and only then does the page hear of it.
      session.removeEventListener('end', this.onEnd);
      session.addEventListener('end', this.onEnd);
      let space = renderer.xr.getReferenceSpace();
      // The room's floor on the real one where the browser knows where that
      // is: the session's origin then stands 1.5 m above the floor, under
      // where the head was, facing the way it faced.
      const floor = await session.requestReferenceSpace('local-floor').catch(() => null);
      mustBeOpen();
      this.floorKnown = false;
      if (floor && typeof XRRigidTransform === 'function') {
        space = floor.getOffsetReferenceSpace(new XRRigidTransform({ x: 0, y: -FLOOR_Y, z: 0 }));
        renderer.xr.setReferenceSpace(space);
        this.floorKnown = true;
      }
      this.space = space;
      this.painter = roomPainter(renderer.getContext());
      renderer.resetState();
    } catch (err) {
      const closed = this.session !== session;
      session.removeEventListener('end', this.onEnd);
      await session.end().catch(() => undefined);
      this.painter?.dispose();
      this.painter = null;
      this.session = null;
      this.space = null;
      renderer.xr.enabled = false;
      if (closed) throw new ARSessionError('The VR view was closed before it had started.', err);
      throw new ARSessionError('The browser started its VR view but the room could not be drawn in it.', err);
    }
    // The room is drawn first in each frame; the scene's colour clear would wipe it.
    this.autoClearColor = renderer.autoClearColor;
    renderer.autoClearColor = false;
    this.finding.reset();
    this.frames = 0;
    this.lastTime = null;
    session.addEventListener('select', this.onSelect);
    session.addEventListener('selectstart', this.onSelectStart);
    session.addEventListener('selectend', this.onSelectEnd);
    session.addEventListener('inputsourceschange', this.onInputs);
    this.inputsChanged(session.inputSources ? [...session.inputSources] : [], []);
  }

  async end(): Promise<void> {
    const session = this.session;
    if (!session) return;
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
    this.controllers.clear();
    this.aiming = null;
    this.transient.clear();
    this.pinching = null;
    for (const taken of this.taken.values()) this.host.pressEnd(taken.id, null, false);
    this.taken.clear();
    this.held.clear();
    this.finding.reset();
    const { renderer } = this.options;
    this.painter?.dispose();
    this.painter = null;
    if (this.autoClearColor !== null) renderer.autoClearColor = this.autoClearColor;
    this.autoClearColor = null;
    this.session = null;
    this.space = null;
    this.viewer = null;
    this.unproject = null;
    this.tracking = 'starting';
    renderer.xr.enabled = false;
    this.host.ended();
  }

  update(time: number, xrFrame: XRFrame | null): boolean {
    if (!xrFrame || !this.session || !this.space) return false;
    const pose = xrFrame.getViewerPose(this.space);
    if (!pose) {
      this.tracking = 'lost';
      return false;
    }
    this.tracking = pose.emulatedPosition ? 'limited' : 'tracking';
    const seconds = this.lastTime === null ? 0 : Math.min(0.1, Math.max(0, (time - this.lastTime) / 1000));
    this.lastTime = time;
    this.frames += 1;
    this.viewer = placementOf(pose.transform);
    // The camera as the page sees it in its callbacks (Three.js puts each
    // eye's own pose on its cameras as it draws).
    const camera = this.options.poseTarget ?? this.options.camera;
    camera.position.set(this.viewer.p[0], this.viewer.p[1], this.viewer.p[2]);
    camera.quaternion.set(this.viewer.q[0], this.viewer.q[1], this.viewer.q[2], this.viewer.q[3]);

    const first = pose.views[0];
    if (first) {
      this.unproject = invert4(first.projectionMatrix);
      // What of the room comes into view is found, as at a desk.
      roomProjection(first.projectionMatrix, this.projection);
      this.view.set(first.transform.inverse.matrix);
      multiply4(this.projection, this.view, this.viewProjection);
      const at = first.transform.position;
      this.finding.look(seconds, [at.x, at.y, at.z], this.viewProjection, this.frames);
    }
    for (const source of this.controllers.keys()) this.controllers.set(source, this.rayOf(source, xrFrame));
    for (const source of this.transient.keys()) this.transient.set(source, this.rayOf(source, xrFrame) ?? this.transient.get(source) ?? null);
    this.drawRoom(pose);
    return true;
  }

  /**
   * The room into each eye's part of the browser's framebuffer, before the
   * scene: cleared to the room's colour, then drawn. Three.js's state is
   * put back as it was (`resetState`, its render target bound again), and it
   * clears only the depth and stencil before it draws the scene
   * (`autoClearColor` is off meanwhile).
   */
  private drawRoom(pose: XRViewerPose): void {
    const { painter, session } = this;
    const layer = session?.renderState.baseLayer;
    if (!painter || !layer) return;
    const { renderer } = this.options;
    const gl = renderer.getContext();
    const target = renderer.getRenderTarget();
    try {
      gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
      if (!painter.clearShared()) return;
      for (const view of pose.views) {
        const viewport = layer.getViewport(view);
        if (!viewport || viewport.width <= 0 || viewport.height <= 0) continue;
        painter.drawView(view.projectionMatrix, view.transform.inverse.matrix as Float32Array, [viewport.x, viewport.y, viewport.width, viewport.height]);
      }
    } finally {
      renderer.resetState();
      renderer.setRenderTarget(target);
    }
  }

  afterFrame(): void {
    // Nothing kept for one frame only.
  }

  /** The way through a point of the first eye's view, in the viewer's own axes. */
  private directionThrough(x: number, y: number): Vec3 | null {
    const m = this.unproject;
    if (!m) return null;
    const nx = 2 * x - 1;
    const ny = 1 - 2 * y;
    const px = m[0] * nx + m[4] * ny - m[8] + m[12];
    const py = m[1] * nx + m[5] * ny - m[9] + m[13];
    const pz = m[2] * nx + m[6] * ny - m[10] + m[14];
    const pw = m[3] * nx + m[7] * ny - m[11] + m[15];
    if (Math.abs(pw) < 1e-12) return null;
    return unit([px / pw, py / pw, pz / pw]);
  }

  /** What a line lands on in the room: a surface found, a leg or an edge of the table; null elsewhere. */
  private landingAlong(origin: Vec3, direction: Vec3): ARHit | null {
    return landing(origin, direction, (id) => this.finding.has(id));
  }

  hitTest(x: number, y: number): ARHit | null {
    const { viewer } = this;
    if (!viewer) return null;
    const local = this.directionThrough(x, y);
    return local ? this.landingAlong(viewer.p, rotate(viewer.q, local)) : null;
  }

  aim(): ARHit | null {
    const ray = this.pointer();
    return ray ? this.landingAlong(ray.origin, ray.direction) : this.hitTest(0.5, 0.5);
  }

  /** The controller or hand aimed with; else a look-and-pinch while it lasts. */
  pointer(): ARPointer | null {
    const controller = this.aiming ? this.controllers.get(this.aiming) : undefined;
    if (controller) return controller;
    return this.pinching ? this.transient.get(this.pinching) ?? null : null;
  }

  pointers(): ARPointer[] {
    const rays: ARPointer[] = [];
    for (const ray of this.controllers.values()) if (ray) rays.push(ray);
    for (const ray of this.transient.values()) if (ray) rays.push(ray);
    return rays;
  }

  /** Where `source` points in `xrFrame`, in the session's world; null where the browser does not say. */
  private rayOf(source: XRInputSource, xrFrame: XRFrame | null | undefined): ARPointer | null {
    const space = this.space;
    if (!xrFrame || !space) return null;
    let pose: XRPose | null | undefined;
    try {
      pose = xrFrame.getPose(source.targetRaySpace, space);
    } catch {
      // A frame that is no longer active (an event's, read late).
      pose = null;
    }
    if (!pose) return null;
    let id = this.numbers.get(source);
    if (id === undefined) {
      id = this.nextNumber++;
      this.numbers.set(source, id);
    }
    const at = placementOf(pose.transform);
    const hand = source.handedness === 'left' || source.handedness === 'right' ? source.handedness : 'none';
    const ray: ARPointer = { origin: at.p, direction: rotate(at.q, [0, 0, -1]), hand, id };
    if (source.targetRayMode === 'transient-pointer') ray.transient = true;
    return ray;
  }

  /** Controllers and hands come and go; each that points ('tracked-pointer') is followed. */
  private inputsChanged(added: readonly XRInputSource[], removed: readonly XRInputSource[]): void {
    for (const source of removed) {
      this.controllers.delete(source);
      if (this.aiming === source) this.aiming = null;
      this.transient.delete(source);
      if (this.pinching === source) this.pinching = null;
      const taken = this.taken.get(source);
      if (taken) {
        this.taken.delete(source);
        this.host.pressEnd(taken.id, null, false);
      }
    }
    for (const source of added) {
      if (source.targetRayMode === 'tracked-pointer' && !this.controllers.has(source)) this.controllers.set(source, null);
    }
    if (!this.aiming || !this.controllers.has(this.aiming)) {
      const all = [...this.controllers.keys()];
      this.aiming = all.find((source) => source.handedness === 'right') ?? all[0] ?? null;
    }
  }

  /** Aim with `source` from now on, if it is a controller or a hand. */
  private aimWith(source: XRInputSource): void {
    if (this.controllers.has(source)) this.aiming = source;
  }

  surfaces(): ARSurface[] {
    return this.session ? this.finding.surfaces : [];
  }

  up(): Vec3 {
    return [0, 1, 0];
  }

  /** What is held stays put: nothing here ever puts its world right. */
  hold(object: Object3D): boolean {
    this.held.add(object);
    return true;
  }

  release(object: Object3D): void {
    this.held.delete(object);
  }

  releaseAll(): void {
    this.held.clear();
  }

  holds(object: Object3D): boolean {
    return this.held.has(object);
  }

  heldObjects(): Object3D[] {
    return [...this.held];
  }

  located(object: Object3D): boolean {
    return this.held.has(object);
  }

  light(): ARLight | null {
    return null;
  }

  /** A headset follows a turn of the head by itself. */
  turnRate(): number | null {
    return null;
  }

  trackingRate(): number | null {
    return null;
  }

  details(): EngineDetails | null {
    return null;
  }

  /** The room is in metres: a phone's height has nothing to size. */
  setPhoneHeight(): void {}

  /** Whether the room's floor stands on the real floor (the browser said where that is). */
  get onTheRealFloor(): boolean {
    return this.floorKnown;
  }

  cameraPicture(): ARCameraPicture | null {
    return null;
  }

  cameraFrame(): ARCameraFrame | null {
    return null;
  }

  /** No photos in VR. */
  compose(): boolean {
    return false;
  }
}
