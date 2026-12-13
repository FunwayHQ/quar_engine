/**
 * The engine back end: the camera through `getUserMedia`, the picture
 * behind a transparent canvas, and the Rust engine working out where the
 * phone is.
 *
 * This is the path the site's demos proved on an iPhone, moved here
 * unchanged in what it does: frames at the camera's own aspect ratio with
 * their capture time, read through a canvas or through WebGL (whichever is
 * faster on the phone), the gyroscope and the orientation sensor handed over
 * raw, the gyroscope's reading remembered between visits, the field of view
 * kept per device, and what is placed kept on the engine's anchors. What is
 * new is that everything comes out in the session's world, levelled by the
 * engine's own idea of up. Where the page reads the camera's picture, it is
 * read from the same camera frame as the tracker's, at a size of its own.
 */

import type { Object3D } from 'three';
import type { Landing, Surface, WasmTracker6DoF } from '../../ar/Tracker6DoF';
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
  EngineSource,
} from '../types';
import { ARSessionError } from '../errors';
import { coverFieldOfViewY } from '../../utils/CoordinateSystem';
import { Levelling, flipYZ, type Vec3 } from '../world';
import { EngineAnchors } from './anchors';
import { onVideoFrame, onVideoResize, startCamera, stopCamera, type VideoFrameInfo } from './camera';
import { FrameGrabber, coverRect } from './frames';
import { watchMotion, watchOrientation, type MotionWatcher } from './sensors';
import { engineFocal, newTracker, trackFrame, unfeedTracker, type EngineModule } from './tracker';

/** Followed points from which tracking counts as sure, and as going on at all. */
const SURE_POINTS = 40;
const SOME_POINTS = 8;
/** The longer side of the camera's pictures, unless the page says. */
const PICTURE_SIZE = 960;

/** The engine's surfaces, in the session's world. */
export function surfacesInWorld(surfaces: Surface[], levelling: Levelling): ARSurface[] {
  return surfaces.map((surface) => {
    const outline: number[] = [];
    for (let i = 0; i + 2 < surface.outline.length; i += 3) {
      outline.push(...levelling.fromEngine([surface.outline[i], surface.outline[i + 1], surface.outline[i + 2]]));
    }
    return {
      id: surface.id,
      upright: surface.upright,
      floor: surface.floor,
      centre: levelling.fromEngine(surface.centre),
      normal: levelling.fromEngine(surface.normal),
      outline,
      area: surface.area,
      changed: surface.changed,
      label: null,
    };
  });
}

/** What the engine's line of sight landed on, in the session's world. */
export function landingInWorld(landing: Landing, levelling: Levelling): ARHit {
  return {
    position: levelling.fromEngine(landing.position),
    normal: levelling.fromEngine(landing.normal),
    upright: landing.upright,
    distance: landing.distance,
    kind: landing.kind,
    surface: landing.surface ?? null,
    points: typeof landing.points === 'number' ? landing.points : null,
  };
}

async function loadEngine(source: EngineSource | undefined): Promise<EngineModule> {
  if (!source) throw new ARSessionError('This page has no tracking engine to run.');
  if (typeof source !== 'function') return source;
  try {
    return await source();
  } catch (err) {
    // A loader's own message, where it wrote one for people, is kept.
    if (err instanceof ARSessionError) throw err;
    throw new ARSessionError('The tracking engine did not load. Check the connection and reload the page.', err);
  }
}

/** Frames, engine time and picture-reading time, averaged over half a second. */
class Meter {
  fps = 0;
  ms = 0;
  grab = 0;
  camera: number | null = null;
  private frames = 0;
  private total = 0;
  private grabbing = 0;
  private presented: number | null = null;
  private since = performance.now();

  tick(processMs: number, grabMs: number, metadata: VideoFrameInfo | null): void {
    this.frames += 1;
    this.total += processMs;
    this.grabbing += grabMs;
    const count = metadata ? metadata.presentedFrames : undefined;
    if (typeof count === 'number' && this.presented === null) this.presented = count;
    const now = performance.now();
    const elapsed = now - this.since;
    if (elapsed < 500) return;
    this.fps = (this.frames * 1000) / elapsed;
    this.ms = this.total / this.frames;
    this.grab = this.grabbing / this.frames;
    this.camera = typeof count === 'number' && this.presented !== null ? ((count - this.presented) * 1000) / elapsed : null;
    this.frames = 0;
    this.total = 0;
    this.grabbing = 0;
    this.presented = typeof count === 'number' ? count : null;
    this.since = now;
  }
}

export class EngineBackend implements Backend {
  readonly name = 'engine' as const;
  readonly units = 'assumed' as const;
  readonly can: ARCapabilities;
  tracking: ARTrackingState = 'starting';

  private engine: EngineModule | null = null;
  private video: HTMLVideoElement | null = null;
  private stream: MediaStream | null = null;
  private grabber: FrameGrabber | null = null;
  /** For the camera's pictures, where the page reads them. */
  private pictureGrabber: FrameGrabber | null = null;
  /** The picture of the last camera frame tracked, until a frame is drawn with it. */
  private picture: ARCameraPicture | null = null;
  /** The picture of the frame being drawn, if a new one came with it. */
  private pictureNow: ARCameraPicture | null = null;
  private tracker: WasmTracker6DoF | null = null;
  private motion: MotionWatcher | null = null;
  private readonly levelling = new Levelling();
  private stopFrames: (() => void) | null = null;
  private stopResize: (() => void) | null = null;
  private readonly fitToStage = () => this.fit();
  private readonly anchors = new EngineAnchors(this.levelling);
  private surfacesCache: ARSurface[] = [];
  private surfacesAt = -1;
  /** Frames tracked by this tracker. */
  private frames = 0;
  private posed = false;
  /** A camera frame has been tracked since the last frame drawn. */
  private fresh = false;
  private points = 0;
  private readonly meter = new Meter();

  constructor(private readonly options: ARSessionOptions, private readonly host: BackendHost) {
    this.can = { surfaces: true, anchors: true, light: false, cameraPicture: Boolean(options.cameraPicture), overlay: true };
  }

  get levelled(): boolean {
    return Boolean(this.tracker && this.tracker.up_source() !== 'assumed');
  }

  get ready(): boolean {
    return this.tracker !== null;
  }

  async start(): Promise<void> {
    // The sensors first, while the tap that started this still counts:
    // iOS grants them only from inside one.
    this.motion = await watchMotion();
    await watchOrientation();
    this.engine = await loadEngine(this.options.engine);
    const { video, stream } = await startCamera();
    this.video = video;
    this.stream = stream;
    this.options.stage.prepend(video);
    this.makeTracker();
    // A phone turned between portrait and landscape gives frames of
    // another shape: a new tracker, and a new world.
    this.stopResize = onVideoResize(video, () => {
      this.makeTracker();
      this.host.reset();
    });
    window.addEventListener('resize', this.fitToStage);
    this.stopFrames = onVideoFrame(
      video,
      (at, metadata) => this.track(at, metadata),
      (err) => this.host.error(err)
    );
  }

  async end(): Promise<void> {
    this.stopFrames?.();
    this.stopFrames = null;
    this.stopResize?.();
    this.stopResize = null;
    window.removeEventListener('resize', this.fitToStage);
    stopCamera(this.stream);
    this.stream = null;
    this.video?.remove();
    this.video = null;
    this.dropTracker();
    this.grabber?.free();
    this.grabber = null;
    this.pictureGrabber?.free();
    this.pictureGrabber = null;
    this.tracking = 'starting';
  }

  update(): boolean {
    const fresh = this.fresh;
    this.fresh = false;
    this.pictureNow = this.picture;
    this.picture = null;
    return fresh;
  }

  afterFrame(): void {
    this.pictureNow = null;
  }

  cameraPicture(): ARCameraPicture | null {
    return this.pictureNow;
  }

  /** A new tracker for frames of the video's present size: a new world. */
  private makeTracker(): void {
    const video = this.video;
    const engine = this.engine;
    if (!video || !engine) return;
    this.dropTracker();
    this.grabber?.free();
    this.grabber = new FrameGrabber(video, this.options.processingSize ?? 640);
    this.pictureGrabber?.free();
    this.pictureGrabber = this.options.cameraPicture ? new FrameGrabber(video, this.options.pictureSize ?? PICTURE_SIZE) : null;
    this.tracker = newTracker(engine, this.grabber.width, this.grabber.height, this.options.fieldOfView);
    this.levelling.reset();
    this.anchors.use(this.tracker);
    const { camera } = this.options;
    camera.position.set(0, 0, 0);
    camera.quaternion.identity();
    this.fit();
  }

  private dropTracker(): void {
    this.anchors.use(null);
    this.surfacesCache = [];
    this.surfacesAt = -1;
    this.frames = 0;
    this.posed = false;
    this.fresh = false;
    this.picture = null;
    this.pictureNow = null;
    this.points = 0;
    this.tracking = 'starting';
    if (this.tracker) {
      unfeedTracker(this.tracker);
      this.tracker.free?.();
      this.tracker = null;
    }
  }

  /** Make the camera see what the stage shows of the picture. */
  private fit(): void {
    const { grabber, tracker } = this;
    if (!grabber || !tracker) return;
    const { renderer, camera, stage } = this.options;
    const { width, height } = stage.getBoundingClientRect();
    if (width <= 0 || height <= 0) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.fov = coverFieldOfViewY(grabber.width, grabber.height, width, height, tracker.get_field_of_view());
    camera.updateProjectionMatrix();
  }

  /** One camera frame: to the tracker, and the pose and what is held into the world. */
  private track(at: number, metadata: VideoFrameInfo | null): void {
    const { grabber, tracker } = this;
    if (!grabber || !tracker) return;
    const grabStart = performance.now();
    const frame = grabber.grab();
    const began = performance.now();
    const pose = trackFrame(tracker, frame, at, metadata);
    this.meter.tick(performance.now() - began, began - grabStart, metadata);
    this.frames += 1;

    // Level the world by the engine's latest idea of up, once it has one
    // from the orientation sensor (or was told).
    if (tracker.up_source() !== 'assumed') this.levelling.levelBy(flipYZ(tracker.get_up()));

    if (pose) {
      const { camera } = this.options;
      const p = this.levelling.fromEngine(pose.translation);
      const q = this.levelling.fromEngineQuat(pose.rotation);
      camera.position.set(p[0], p[1], p[2]);
      camera.quaternion.set(q[0], q[1], q[2], q[3]);
      this.posed = true;
      // The picture of the same camera frame, with the pose just found.
      const pictures = this.pictureGrabber;
      if (pictures) {
        const reading = performance.now();
        const image = pictures.grab();
        const focal = engineFocal(image.width, image.height, tracker.get_field_of_view());
        this.picture = {
          // The same bytes, as the engine's detectors take them.
          data: new Uint8Array(image.data.buffer, image.data.byteOffset, image.data.byteLength),
          width: image.width,
          height: image.height,
          fx: focal,
          fy: focal,
          cx: image.width / 2,
          cy: image.height / 2,
          position: p,
          rotation: q,
          orientationKnown: true,
          readMs: performance.now() - reading,
        };
      }
    }
    this.fresh = true;
    this.anchors.update();

    this.points = tracker.tracked_points();
    if (!this.posed) this.tracking = 'starting';
    else if (this.points >= SURE_POINTS) this.tracking = 'tracking';
    else if (this.points >= SOME_POINTS) this.tracking = 'limited';
    else this.tracking = 'lost';
  }

  hitTest(x: number, y: number): ARHit | null {
    const { grabber, tracker } = this;
    if (!grabber || !tracker || !this.posed) return null;
    // From a point of the stage to a pixel of the frames the tracker is
    // given: the picture covers the stage, centred.
    const { width, height } = this.options.stage.getBoundingClientRect();
    if (width <= 0 || height <= 0) return null;
    const rect = coverRect(grabber.width, grabber.height, width, height);
    const px = (x * width - rect.x) / rect.scale;
    const py = (y * height - rect.y) / rect.scale;
    const landing = tracker.hit_test(px, py);
    return landing ? landingInWorld(landing, this.levelling) : null;
  }

  surfaces(): ARSurface[] {
    const tracker = this.tracker;
    if (!tracker) return [];
    // The engine looks for surfaces a few times a second; once per tracked
    // frame is as often as they can change.
    if (this.surfacesAt !== this.frames) {
      this.surfacesCache = surfacesInWorld(tracker.surfaces(), this.levelling);
      this.surfacesAt = this.frames;
    }
    return this.surfacesCache;
  }

  up(): Vec3 {
    return this.tracker ? this.levelling.fromEngine(this.tracker.get_up()) : [0, 1, 0];
  }

  hold(object: Object3D): boolean {
    return this.anchors.hold(object);
  }

  release(object: Object3D): void {
    this.anchors.release(object);
  }

  releaseAll(): void {
    this.anchors.releaseAll();
  }

  holds(object: Object3D): boolean {
    return this.anchors.holds(object);
  }

  located(object: Object3D): boolean {
    return this.anchors.located(object);
  }

  light(): ARLight | null {
    return null;
  }

  details(): EngineDetails | null {
    const tracker = this.tracker;
    if (!tracker) return null;
    return {
      points: this.points,
      engineMs: this.meter.ms,
      grabMs: this.meter.grab,
      frameWay: this.grabber ? this.grabber.way : 'canvas',
      fps: this.meter.fps,
      cameraFps: this.meter.camera,
      gyro: this.motion ? this.motion.label(tracker) : 'None',
      up: tracker.up_source(),
      mapPoints: tracker.map_point_count(),
      tracker,
    };
  }
}
