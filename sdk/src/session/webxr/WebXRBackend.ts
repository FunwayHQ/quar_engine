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
 * Where the page reads the camera's picture (to look for QR codes in it),
 * the browser is asked for camera access as well; it then hands the page
 * each frame's picture as a texture, which is read back scaled down.
 */

import type { Object3D } from 'three';
import type { Backend, BackendHost } from '../backend';
import type {
  ARCameraPicture,
  ARCapabilities,
  ARHit,
  ARLight,
  ARSessionOptions,
  ARSurface,
  ARTrackingState,
  EngineDetails,
} from '../types';
import { ARSessionError } from '../errors';
import { intrinsicsFrom, pictureSizeFor } from '../picture';
import { conjugate, multiply, normalizeQuat, rotate, unit, type Quat, type Vec3 } from '../world';
import { CameraTextureReader } from './CameraTextureReader';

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
const compose = (a: Placement, b: Placement): Placement => ({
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

/** A line of sight that is waited on: its hit test source and what it found last. */
interface Sight {
  source: XRHitTestSource | null;
  asked: boolean;
  hit: ARHit | null;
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
  readonly levelled = true;
  can: ARCapabilities = { surfaces: false, anchors: false, light: false, cameraPicture: false, overlay: false };
  tracking: ARTrackingState = 'starting';

  private session: XRSession | null = null;
  private space: XRReferenceSpace | null = null;
  private viewerSpace: XRReferenceSpace | null = null;
  /** The frame being drawn: valid only while it is. */
  private frame: XRFrame | null = null;
  private viewer: Placement | null = null;
  /** The inverse of the first view's projection, for lines of sight through other points of the screen. */
  private unproject: Float32Array | null = null;
  private readonly sights = new Map<string, Sight>();
  /** Each plane's number, and how it stood when it was last reported. */
  private readonly planes = new WeakMap<XRPlane, { id: number; time: number; at: Placement; version: number }>();
  private nextPlaneId = 1;
  private surfacesCache: ARSurface[] = [];
  private surfacesFrame = -1;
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
  private readonly onEnd = () => this.ended();
  private readonly onSelect = () => this.host.select();
  /** Taps on the page's own controls are not taps on the AR view. */
  private readonly onBeforeSelect = (event: Event) => {
    const target = event.target as Element | null;
    if (target && typeof target.closest === 'function' && target.closest('button, a, input, select, textarea, label, details, [role="button"], [data-xr-ui]')) {
      event.preventDefault();
    }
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
    let session: XRSession;
    try {
      // First thing: the browser grants AR only from inside a tap.
      session = await xr.requestSession('immersive-ar', {
        requiredFeatures: picture === 'needed' ? ['hit-test', 'camera-access'] : ['hit-test'],
        optionalFeatures: ['anchors', 'plane-detection', 'light-estimation', 'dom-overlay', ...(picture === 'wanted' ? ['camera-access'] : [])],
        domOverlay: { root: stage },
      });
    } catch (err) {
      throw new ARSessionError('The browser did not start its AR view.', err);
    }
    this.session = session;
    try {
      renderer.xr.enabled = true;
      renderer.xr.setReferenceSpaceType('local');
      await renderer.xr.setSession(session as unknown as Parameters<typeof renderer.xr.setSession>[0]);
      this.space = renderer.xr.getReferenceSpace();
      this.viewerSpace = await session.requestReferenceSpace('viewer');
    } catch (err) {
      await session.end().catch(() => undefined);
      this.session = null;
      throw new ARSessionError('The browser started its AR view but the scene could not be drawn in it.', err);
    }

    const enabled = Array.isArray(session.enabledFeatures) ? session.enabledFeatures : null;
    const has = (feature: string, fallback: boolean) => (enabled ? enabled.includes(feature) : fallback);
    const withLight = session as WithLight;
    this.can = {
      surfaces: has('plane-detection', false),
      anchors: has('anchors', typeof XRFrame !== 'undefined' && 'createAnchor' in XRFrame.prototype),
      light: has('light-estimation', false) && typeof withLight.requestLightProbe === 'function',
      // The picture is read back through WebGL 2, by the renderer's context.
      cameraPicture:
        Boolean(picture) &&
        has('camera-access', false) &&
        typeof (globalThis as { XRWebGLBinding?: unknown }).XRWebGLBinding === 'function' &&
        typeof WebGL2RenderingContext !== 'undefined' &&
        renderer.getContext() instanceof WebGL2RenderingContext,
      // The browser says it shows the page over the AR view only once it does.
      overlay: Boolean(session.domOverlayState),
    };
    if (picture === 'needed' && !this.can.cameraPicture) {
      // Granted, but not to be read here (no WebGL 2): the page cannot do
      // without it, and on 'auto' the engine runs instead.
      await session.end().catch(() => undefined);
      this.session = null;
      this.space = null;
      this.viewerSpace = null;
      renderer.xr.enabled = false;
      throw new ARSessionError('The browser\'s AR does not hand its camera picture to this page.');
    }
    if (this.can.light && withLight.requestLightProbe) {
      this.lightProbe = await withLight.requestLightProbe().catch(() => null);
      if (!this.lightProbe) this.can = { ...this.can, light: false };
    }
    session.addEventListener('end', this.onEnd);
    session.addEventListener('select', this.onSelect);
    stage.addEventListener('beforexrselect', this.onBeforeSelect);
    // The middle of the view is what pages aim with: ask for it at once.
    this.sight(0.5, 0.5);
  }

  async end(): Promise<void> {
    const session = this.session;
    if (!session) return;
    // The browser ends the session and says so ('end'), which lets go of
    // the rest; ending it twice is an error, which there is no need for.
    await session.end().catch(() => undefined);
    this.ended();
  }

  private ended(): void {
    const session = this.session;
    if (!session) return;
    session.removeEventListener('end', this.onEnd);
    session.removeEventListener('select', this.onSelect);
    this.options.stage.removeEventListener('beforexrselect', this.onBeforeSelect);
    for (const sight of this.sights.values()) sight.source?.cancel();
    this.sights.clear();
    for (const entry of this.held.values()) entry.anchor?.delete();
    this.held.clear();
    this.session = null;
    this.space = null;
    this.viewerSpace = null;
    this.frame = null;
    this.viewer = null;
    this.view = null;
    this.binding = null;
    this.reader?.dispose();
    this.reader = null;
    this.pictureFailures = 0;
    this.pictureOfFrame = undefined;
    this.lightProbe = null;
    this.lastLight = null;
    this.surfacesCache = [];
    this.tracking = 'starting';
    this.options.renderer.xr.enabled = false;
    this.host.ended();
  }

  update(_time: number, xrFrame: XRFrame | null): boolean {
    if (!xrFrame || !this.session || !this.space) return false;
    this.frame = xrFrame;
    this.frameCount += 1;
    const pose = xrFrame.getViewerPose(this.space);
    if (!pose) {
      this.tracking = 'lost';
      return false;
    }
    this.tracking = pose.emulatedPosition ? 'limited' : 'tracking';
    this.viewer = placementOf(pose.transform);
    const view = pose.views[0];
    this.view = view ?? null;
    if (view) this.unproject = invert4(view.projectionMatrix);

    // The camera as the page sees it in its callbacks. (Three.js puts the
    // views' own poses on it again when it draws.)
    const { camera } = this.options;
    camera.position.set(this.viewer.p[0], this.viewer.p[1], this.viewer.p[2]);
    camera.quaternion.set(this.viewer.q[0], this.viewer.q[1], this.viewer.q[2], this.viewer.q[3]);

    for (const sight of this.sights.values()) sight.hit = sight.source ? this.hitFrom(xrFrame, sight.source) : null;
    this.updateHeld(xrFrame);
    this.updateLight(xrFrame);
    return true;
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

  private readPicture(): ARCameraPicture | null {
    const { frame, view, session } = this;
    if (!this.can.cameraPicture || !frame || !view || !session) return null;
    const camera = (view as ViewWithCamera).camera;
    if (!camera || camera.width <= 0 || camera.height <= 0) return null;
    const { renderer } = this.options;
    const began = performance.now();
    // The frame's render target, which Three.js has set for drawing this frame.
    const target = renderer.getRenderTarget();
    try {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!this.binding) {
        // Three.js's own, where it draws through WebXR layers; else one of ours.
        const own = (renderer.xr.getBinding() as unknown as CameraBinding | null) ?? null;
        const Maker = (globalThis as unknown as { XRWebGLBinding: BindingMaker }).XRWebGLBinding;
        this.binding = own && typeof own.getCameraImage === 'function' ? own : new Maker(session, gl);
      }
      const texture = this.binding.getCameraImage(camera);
      if (!texture) return null;
      const size = pictureSizeFor(camera.width, camera.height, this.options.pictureSize ?? PICTURE_SIZE);
      if (!this.reader) this.reader = new CameraTextureReader(gl);
      // The browser does not say which way up its texture is: it is read as
      // WebGL draws, its first row the bottom of the picture.
      const data = this.reader.read(texture, size.width, size.height, true);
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
        orientationKnown: false,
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

  /** The line of sight through a point of the screen, asked for the first time it is wanted. */
  private sight(x: number, y: number): Sight | null {
    const key = `${x.toFixed(3)} ${y.toFixed(3)}`;
    let sight = this.sights.get(key);
    if (sight) return sight;
    const { session, viewerSpace } = this;
    if (!session || !viewerSpace || typeof session.requestHitTestSource !== 'function') return null;
    let offsetRay: XRRay | undefined;
    if (Math.abs(x - 0.5) > 1e-3 || Math.abs(y - 0.5) > 1e-3) {
      const direction = this.directionThrough(x, y);
      if (!direction || typeof XRRay === 'undefined') return null; // asked again next frame
      offsetRay = new XRRay({ x: 0, y: 0, z: 0, w: 1 }, { x: direction[0], y: direction[1], z: direction[2], w: 0 });
    }
    sight = { source: null, asked: true, hit: null };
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
      return { position: p, normal, upright: Math.abs(normal[1]) < 0.5, distance, kind: 'surface', surface: null, points: null };
    }
    return null;
  }

  hitTest(x: number, y: number): ARHit | null {
    const sight = this.sight(x, y);
    return sight ? sight.hit : null;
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
        known = { id: this.nextPlaneId, time: plane.lastChangedTime, at, version: 0 };
        this.nextPlaneId += 1;
        this.planes.set(plane, known);
      } else if (known.time !== plane.lastChangedTime || moved(known.at, at)) {
        known.time = plane.lastChangedTime;
        known.at = at;
        known.version += 1;
      }
      const id = known.id;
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
      found.push({
        id,
        upright: plane.orientation ? plane.orientation === 'vertical' : Math.abs(normal[1]) < 0.5,
        floor: false,
        centre: corners.length ? centre : at.p,
        normal,
        outline,
        area: Math.abs(area) / 2,
        changed: known.version,
        label: plane.semanticLabel ? String(plane.semanticLabel).toLowerCase() : null,
      });
    }
    // The floor: the one the browser calls the floor, or else the lowest
    // level surface facing up, well below where the phone started.
    const named = found.find((surface) => surface.label === 'floor');
    const floor = named || found
      .filter((surface) => !surface.upright && surface.normal[1] > 0.9 && surface.centre[1] < -FLOOR_BELOW)
      .sort((a, b) => a.centre[1] - b.centre[1])[0];
    if (floor) floor.floor = true;
    this.surfacesCache = found;
    return found;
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
      if (!entry.relative) entry.relative = compose(inverse(anchorAt), entry.at);
      const now = compose(anchorAt, entry.relative);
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
      harmonics: estimate.sphericalHarmonicsCoefficients ? Array.from(estimate.sphericalHarmonicsCoefficients) : null,
    };
  }

  light(): ARLight | null {
    return this.lastLight;
  }

  details(): EngineDetails | null {
    return null;
  }
}

/** The inverse of a 4x4 matrix in column order, or null if it has none. */
function invert4(m: Float32Array): Float32Array | null {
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
