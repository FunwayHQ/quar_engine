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
 *
 * The tracker runs in a worker where the page gives a worker script for it
 * (`engineWorker`) and the browser is one of Chromium's (`engineThread`
 * 'auto'). On a slow Android phone the engine took most of every frame on
 * the page's main thread, and the browser then handed the page next to no
 * sensor readings. The page hands the worker the camera's own frames, unread,
 * with their capture time, and the worker reads them (`TrackerWorker`,
 * `videoframe.ts`); where the browser cannot hand a frame over, or the worker
 * cannot read it, the page reads the frames itself as it does without a
 * worker and hands over the pixels.
 */

import type { Object3D } from 'three';
import type { Landing, Surface, WasmTracker6DoF } from '../../ar/Tracker6DoF';
import type { Backend, BackendHost } from '../backend';
import type {
  ARCameraFrame,
  ARCameraPicture,
  ARCapabilities,
  ARHit,
  ARLight,
  ARPointer,
  ARScaleFrom,
  ARSessionOptions,
  ARSurface,
  ARTrackingState,
  EngineDetails,
  EngineSource,
} from '../types';
import { ARSessionError } from '../errors';
import { canRecord } from '../capture';
import { pictureSizeFor } from '../picture';
import { coverFieldOfViewY } from '../../utils/CoordinateSystem';
import { Levelling, flipYZ, type Vec3 } from '../world';
import { EngineAnchors } from './anchors';
import { frameTime, onVideoFrame, onVideoResize, startCamera, stopCamera, watchCamera, type VideoFrameInfo } from './camera';
import { watchStage } from '../stage';
import { FrameGrabber, coverRect, processingSize } from './frames';
import { TrackerWorker } from './remote';
import { Thumbnails, type Grey } from './videoframe';
import { CameraBackdrop } from './backdrop';
import { HeightSizing, floorSeen } from './height';
import { FrameRate, TurnMeter } from '../turning';
import type { FrameResult, FrameUnread } from './worker';
import { watchMotion, watchOrientation, type MotionWatcher, type OrientationWatcher } from './sensors';
import {
  cameraFieldOfView,
  engineFocal,
  keepsItsWorld,
  newTracker,
  lensMayBeOff,
  noteLens,
  noteGyroReading,
  rememberedGyroReading,
  trackFrame,
  unfeedTracker,
  type EngineModule,
} from './tracker';

/** Followed points from which tracking counts as sure, and as going on at all. */
const SURE_POINTS = 40;
const SOME_POINTS = 8;
/** The longer side of the camera's pictures, unless the page says. */
const PICTURE_SIZE = 960;
/** Pictures are read while the page has asked for one within this long (milliseconds). */
const PICTURE_INTEREST_MS = 1500;
/** While which way up the camera's frames come is not told: a small picture of the page's to tell it by at most this often, and this many before the page reads the frames itself. */
const THUMBNAIL_EVERY_MS = 500;
const MOST_THUMBNAILS = 20;
/**
 * How long the picture drawn behind the scene waits for the tracker's answer
 * before the newest camera frame is shown as it is (a worker held up).
 */
const BACKDROP_PATIENCE_MS = 400;
/**
 * A camera that has given no frame for this long, while the page has drawn
 * this many (so that it is not the page that was held up), shows nothing to
 * track: the tracking is lost until it does.
 */
const SILENT_MS = 2000;
const SILENT_DRAWS = 20;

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

/** Whether this browser is one of Chromium's (Chrome, Samsung Internet, Edge, ...): the only ones that say so through `userAgentData`. */
function chromium(): boolean {
  return typeof navigator !== 'undefined' && 'userAgentData' in navigator;
}

/** A number the engine gives NaN for where it has none, as null. */
function finiteOrNull(value: number): number | null {
  return Number.isFinite(value) ? value : null;
}

/** What the tracker said after a frame, wherever it runs. */
interface Outcome {
  pose: { rotation: ArrayLike<number>; translation: ArrayLike<number> } | null;
  /** Up in the engine's axes, once it is known from more than the first picture; else null. */
  up: ArrayLike<number> | null;
  points: number;
  /** The world's units after the frame ('metres' or 'assumed'). */
  units: string;
  /**
   * With this frame the world was made this many times larger (put in
   * metres), or the part of the map the tracker stands on (measured again);
   * else 0.
   */
  rescaled: number;
  /** The field of view the frame was tracked with, in degrees. */
  fieldOfView: number;
}

/** What the worker said after a frame, as the page's own tracker would have said it. */
function remoteOutcome(result: FrameResult): Outcome {
  return {
    pose: result.pose,
    up: result.upSource !== 'assumed' ? result.up : null,
    points: result.points,
    units: result.metres.units,
    rescaled: result.metres.applied,
    fieldOfView: result.fieldOfView,
  };
}

/** A camera picture as read, before it is given its pose. */
interface ReadPicture {
  image: ImageData;
  readMs: number;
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
  readonly can: ARCapabilities;
  tracking: ARTrackingState = 'starting';

  private engine: EngineModule | null = null;
  /** The tracker's worker, where the tracker runs in one; null where it runs on the page. */
  private remote: TrackerWorker | null = null;
  /**
   * How the worker is given camera frames: as the camera's own, read there
   * ('camera'), or as pixels the page reads ('pixels'). The first where the
   * browser can hand frames over, until the worker cannot read them.
   */
  private frameSource: 'camera' | 'pixels' = 'pixels';
  /** Small pictures of the video, to tell which way up the camera's frames come. */
  private thumbnails: Thumbnails | null = null;
  private thumbnailAt = -Infinity;
  private thumbnailsTaken = 0;
  private lastUnread = '';
  /** A tracker has been made for the present frames (on the page or in the worker). */
  private made = false;
  /** The field of view the tracker was given. */
  private fieldOfView = 70;
  private video: HTMLVideoElement | null = null;
  /** The camera's picture drawn in step with the scene (`backdrop`: 'frame'); null where the video shows. */
  private backdrop: CameraBackdrop | null = null;
  /** The turn between one pose and the next, where the gyroscope's readings do not come. */
  private readonly turns = new TurnMeter();
  /** When the last camera frame came (`performance.now()`). */
  private frameCameAt = -Infinity;
  private stream: MediaStream | null = null;
  private grabber: FrameGrabber | null = null;
  /** For the camera's pictures, where the page reads them. */
  private pictureGrabber: FrameGrabber | null = null;
  /** The video's width and height as these read it. */
  private shape: [number, number] = [0, 0];
  /** The picture of the last camera frame tracked, until a frame is drawn with it. */
  private picture: ARCameraPicture | null = null;
  /** The picture of the frame being drawn, if a new one came with it. */
  private pictureNow: ARCameraPicture | null = null;
  /** When the video's latest frame was taken, until the next frame drawn; then that frame's, for modules (`cameraFrame`). */
  private videoAt: number | null = null;
  /** When the page last asked for the camera's picture: pictures are read while it does. */
  private pictureAsked = -Infinity;
  private videoNow: number | null = null;
  private lastVideoAt = -Infinity;
  /** The tracker, where it runs on the page. */
  private tracker: WasmTracker6DoF | null = null;
  private motion: MotionWatcher | null = null;
  private orientation: OrientationWatcher | null = null;
  private readonly levelling = new Levelling();
  private stopFrames: (() => void) | null = null;
  private stopResize: (() => void) | null = null;
  private stopWatching: (() => void) | null = null;
  private stopSizing: (() => void) | null = null;
  /** The stage as the scene was last fitted to it. */
  private stageSize = { width: 0, height: 0 };
  /** The stage may have another size since: looked at before the next frame is drawn. */
  private stageChanged = false;
  /** Frames drawn since the camera last gave one. */
  private drawnSinceCamera = 0;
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
  /** The tracker has put its world in metres. */
  private metric = false;
  /** The world sized by how high the phone was held, until it is in metres (`phoneHeight`). */
  private readonly sizing: HeightSizing;
  /** How many times larger the tracker's world is to be made before its next frame (by the height); 0 for no change. */
  private toResize = 0;
  /** How many times larger it was made before the frame being tracked, to be told with that frame; 0 for none. */
  private resized = 0;
  /** The world has been sized by the height: in the frame in which it was made larger or smaller, or found as large as the height says. */
  private sizedByHeight = false;
  private readonly meter = new Meter();
  /**
   * The frames the tracker has kept up with lately, each counted at its
   * own time (as the tracker was given it): how far the phone may turn
   * between two of them before it turns too fast (`trackingRate`).
   */
  private readonly tracked = new FrameRate();

  constructor(private readonly options: ARSessionOptions, private readonly host: BackendHost) {
    this.sizing = new HeightSizing(options.phoneHeight);
    this.can = {
      surfaces: true,
      anchors: true,
      light: false,
      cameraPicture: Boolean(options.cameraPicture),
      overlay: true,
      worldSpace: false,
      photo: true,
      video: canRecord(),
      meshes: false,
      roomSetup: false,
      keep: false,
    };
  }

  /** 'metres' once the tracker has measured distances with the accelerometer. */
  get units(): 'metres' | 'assumed' {
    return this.metric ? 'metres' : 'assumed';
  }

  /** Metres once measured; before that the floor and the height the page gave, once they have sized the world; else the engine's own units. */
  get scaleFrom(): ARScaleFrom {
    if (this.metric) return 'metres';
    return this.sizedByHeight ? 'height' : 'scene';
  }

  /**
   * A new height. Where the world has been sized by the height before, it is
   * sized again with the next frame in which a floor is found (by the change,
   * where it is the same floor).
   */
  setPhoneHeight(metres: number | null): void {
    this.sizing.height = metres;
  }

  get levelled(): boolean {
    if (this.tracker) return this.tracker.up_source() !== 'assumed';
    return Boolean(this.made && this.remote && this.remote.upSource !== 'assumed');
  }

  get ready(): boolean {
    return this.made;
  }

  /** Whether the tracker is to run in a worker (see `engineThread`). */
  private wantsWorker(): boolean {
    const thread = this.options.engineThread ?? 'auto';
    if (thread === 'page' || !this.options.engineWorker || typeof Worker === 'undefined') return false;
    return thread === 'worker' || chromium();
  }

  async start(): Promise<void> {
    // The sensors first, while the tap that started this still counts:
    // iOS grants them only from inside one.
    // (Both at once: they ask for one permission between them.)
    [this.motion, this.orientation] = await Promise.all([watchMotion(), watchOrientation()]);
    const { video, stream } = this.wantsWorker() ? await this.startWithWorker() : await this.startOnPage();
    this.video = video;
    this.stream = stream;
    this.options.stage.prepend(video);
    // The picture drawn by the page, in step with the scene (see
    // backdrop.ts), just above the video, which shows wherever it cannot be.
    if ((this.options.backdrop ?? 'frame') === 'frame') {
      const backdrop = new CameraBackdrop();
      if (backdrop.works) {
        video.after(backdrop.canvas);
        this.backdrop = backdrop;
      } else {
        backdrop.dispose();
      }
    }
    this.makeTracker();
    this.stopResize = onVideoResize(video, () => {
      if (this.reshaped() === 'other') {
        this.makeTracker();
        this.host.reset();
      }
    });
    this.stopWatching = watchCamera(video, stream, (err) => this.host.error(err));
    window.addEventListener('resize', this.fitToStage);
    this.stopSizing = watchStage(this.options.stage, () => {
      this.stageChanged = true;
    });
    this.frameCameAt = performance.now();
    this.stopFrames = onVideoFrame(
      video,
      (at, metadata) => this.track(at, metadata),
      (err) => this.host.error(err)
    );
  }

  /** The engine on the page, then the camera. */
  private async startOnPage(): Promise<{ video: HTMLVideoElement; stream: MediaStream }> {
    this.engine = await loadEngine(this.options.engine);
    return startCamera(this.cameraAsked());
  }

  /** The picture asked of the camera: `cameraSize` along the longer side, at 16:9, where the page gives one. */
  private cameraAsked(): { width?: number; height?: number } {
    const size = this.options.cameraSize;
    if (typeof size !== 'number' || !Number.isFinite(size) || size <= 0) return {};
    return { width: Math.round(size), height: Math.round((size * 9) / 16) };
  }

  /**
   * The worker, which loads its own engine while the camera starts. If the
   * worker cannot run the tracker, the page does.
   */
  private async startWithWorker(): Promise<{ video: HTMLVideoElement; stream: MediaStream }> {
    const script = this.options.engineWorker as string | URL | (() => Worker);
    const starting = TrackerWorker.start(script).catch((err: unknown) => {
      console.warn('[QUAR] The tracker could not run in a worker; it runs on the page.', err);
      return null;
    });
    let camera: { video: HTMLVideoElement; stream: MediaStream };
    try {
      camera = await startCamera(this.cameraAsked());
    } catch (err) {
      void starting.then((remote) => remote?.terminate());
      throw err;
    }
    const remote = await starting;
    if (remote) {
      remote.onError = (err) => this.host.error(err);
      remote.onUnread = (unread) => this.unread(unread);
      this.remote = remote;
      this.frameSource = typeof VideoFrame === 'function' ? 'camera' : 'pixels';
      return camera;
    }
    try {
      this.engine = await loadEngine(this.options.engine);
    } catch (err) {
      stopCamera(camera.stream);
      throw err;
    }
    return camera;
  }

  async end(): Promise<void> {
    this.stopFrames?.();
    this.stopFrames = null;
    this.stopResize?.();
    this.stopResize = null;
    this.stopWatching?.();
    this.stopWatching = null;
    window.removeEventListener('resize', this.fitToStage);
    this.stopSizing?.();
    this.stopSizing = null;
    stopCamera(this.stream);
    this.stream = null;
    this.backdrop?.dispose();
    this.backdrop = null;
    this.video?.remove();
    this.video = null;
    this.dropTracker();
    if (this.remote) {
      this.motion?.unfeed(this.remote);
      this.orientation?.unfeed(this.remote);
      this.remote.terminate();
      this.remote = null;
    }
    this.grabber?.free();
    this.grabber = null;
    this.pictureGrabber?.free();
    this.pictureGrabber = null;
    this.thumbnails = null;
    this.turns.reset();
    this.tracking = 'starting';
  }

  update(): boolean {
    const { backdrop, video } = this;
    if (this.stageChanged) {
      // Before the frame is drawn, not after: a canvas given a size is blank.
      this.stageChanged = false;
      const { width, height } = this.options.stage.getBoundingClientRect();
      if (width !== this.stageSize.width || height !== this.stageSize.height) this.fit();
    }
    this.drawnSinceCamera += 1;
    if (this.posed && this.drawnSinceCamera > SILENT_DRAWS && performance.now() - this.frameCameAt > SILENT_MS) this.tracking = 'lost';
    if (backdrop && video) {
      // A tracker that has not answered for a while (a worker held up)
      // leaves the newest camera frame shown as it is, rather than a picture
      // that stands still.
      const waited = performance.now() - backdrop.shownAt;
      if (waited > BACKDROP_PATIENCE_MS && waited < Infinity && this.frameCameAt > backdrop.shownAt) backdrop.showNow(video);
      // The frame whose pose the scene is about to be drawn from.
      backdrop.draw();
    }
    const fresh = this.fresh;
    this.fresh = false;
    this.pictureNow = this.picture;
    this.picture = null;
    this.videoNow = this.videoAt;
    this.videoAt = null;
    return fresh;
  }

  afterFrame(): void {
    this.pictureNow = null;
    this.videoNow = null;
  }

  /**
   * The video as it is now, seen through the lens the tracker assumes, from
   * where the camera is drawn from: what is found in it and put in the world
   * from there lines up with the picture. On the page that is the frame just
   * tracked, drawn behind the scene; with the tracker in a worker the
   * picture drawn may be a frame or two older.
   */
  cameraFrame(): ARCameraFrame | null {
    const { video, videoNow } = this;
    if (videoNow === null || !video || !this.made) return null;
    const width = video.videoWidth;
    const height = video.videoHeight;
    if (!width || !height) return null;
    const camera = this.options.poseTarget ?? this.options.camera;
    const focal = engineFocal(width, height, this.fieldOfView);
    return {
      image: video,
      width,
      height,
      fx: focal,
      fy: focal,
      cx: width / 2,
      cy: height / 2,
      position: [camera.position.x, camera.position.y, camera.position.z],
      rotation: [camera.quaternion.x, camera.quaternion.y, camera.quaternion.z, camera.quaternion.w],
      time: videoNow,
    };
  }

  cameraPicture(): ARCameraPicture | null {
    this.pictureAsked = performance.now();
    return this.pictureNow;
  }

  /** A new tracker for frames of the video's present size: a new world. */
  private makeTracker(): void {
    const { video, engine, remote } = this;
    if (!video || (!engine && !remote)) return;
    this.dropTracker();
    const grabber = this.makeGrabbers(video);
    // Told the lens by the page or for this device, the engine keeps to it.
    const lensWithin = this.options.fieldOfView === undefined ? lensMayBeOff() : 0;
    if (remote) {
      this.fieldOfView = this.options.fieldOfView ?? cameraFieldOfView();
      remote.begin(grabber.width, grabber.height, this.fieldOfView, lensWithin, rememberedGyroReading());
      this.makeThumbnails(video);
      // The sensors' readings go to the worker as they come (fed once: the
      // same worker serves every tracker).
      this.motion?.feed(remote);
      this.orientation?.feed(remote);
      this.anchors.use(remote);
    } else if (engine) {
      this.tracker = newTracker(engine, grabber.width, grabber.height, this.options.fieldOfView, lensWithin);
      this.fieldOfView = this.tracker.get_field_of_view();
      this.anchors.use(this.tracker);
    }
    this.made = true;
    this.levelling.reset();
    const camera = this.options.poseTarget ?? this.options.camera;
    camera.position.set(0, 0, 0);
    camera.quaternion.identity();
    this.fit();
  }

  /** What reads the video's pictures, for its present shape. */
  private makeGrabbers(video: HTMLVideoElement): FrameGrabber {
    this.grabber?.free();
    const grabber = new FrameGrabber(video, this.options.processingSize ?? 640);
    this.grabber = grabber;
    this.pictureGrabber?.free();
    this.pictureGrabber = this.options.cameraPicture ? new FrameGrabber(video, this.options.pictureSize ?? PICTURE_SIZE) : null;
    this.shape = [video.videoWidth, video.videoHeight];
    return grabber;
  }

  /** Which way up the camera's own frames come is told afresh for frames of a new shape. */
  private makeThumbnails(video: HTMLVideoElement): void {
    this.thumbnails = null;
    this.thumbnailAt = -Infinity;
    this.thumbnailsTaken = 0;
    if (this.frameSource !== 'camera') return;
    try {
      this.thumbnails = new Thumbnails(video);
    } catch (err) {
      this.readOnPage('The page cannot draw the video small.', err);
    }
  }

  /**
   * Whether the video's pictures have another shape than those read so far.
   * Turned by a quarter (the phone was turned on its side, or upright again)
   * they are read so from here on, and the tracker and its world stay: the
   * engine knows them for what they are. For any other shape, or an engine
   * that does not, there has to be a new tracker, and a new world.
   */
  private reshaped(): 'no' | 'turned' | 'other' {
    const { video, grabber, engine, remote } = this;
    if (!video || !video.videoWidth || !video.videoHeight) return 'no';
    if (video.videoWidth === this.shape[0] && video.videoHeight === this.shape[1]) return 'no';
    const { width, height } = processingSize(video.videoWidth, video.videoHeight, this.options.processingSize ?? 640);
    const turned = this.made && grabber && width === grabber.height && height === grabber.width;
    if (!turned || !(remote ? remote.keepsItsWorld : engine && keepsItsWorld(engine))) return 'other';
    this.makeGrabbers(video);
    if (remote) {
      remote.turned();
      this.makeThumbnails(video);
    }
    // (The camera of the scene turns with the pictures, and not the phone.)
    this.turns.reset();
    this.fit();
    return 'turned';
  }

  private dropTracker(): void {
    this.made = false;
    this.anchors.use(null);
    this.surfacesCache = [];
    this.surfacesAt = -1;
    this.frames = 0;
    this.posed = false;
    this.fresh = false;
    this.picture = null;
    this.pictureNow = null;
    this.points = 0;
    this.metric = false;
    this.sizing.reset();
    this.toResize = 0;
    this.resized = 0;
    this.sizedByHeight = false;
    this.turns.reset();
    this.tracked.reset();
    this.tracking = 'starting';
    if (this.tracker) {
      unfeedTracker(this.tracker);
      this.tracker.free?.();
      this.tracker = null;
    }
  }

  /** Make the camera see what the stage shows of the picture. */
  private fit(): void {
    const { grabber } = this;
    if (!grabber || !this.made) return;
    const { renderer, camera, stage } = this.options;
    const { width, height } = stage.getBoundingClientRect();
    if (width <= 0 || height <= 0) return;
    this.stageSize = { width, height };
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    this.lookThrough();
  }

  /** The camera sees through the lens the frames are tracked with. */
  private lookThrough(): void {
    const { grabber, stageSize } = this;
    const { camera } = this.options;
    if (!grabber || !(stageSize.width > 0) || !(stageSize.height > 0)) return;
    camera.fov = coverFieldOfViewY(grabber.width, grabber.height, stageSize.width, stageSize.height, this.fieldOfView);
    camera.updateProjectionMatrix();
  }

  compose(canvas: HTMLCanvasElement, longest: number): boolean {
    const { video, backdrop } = this;
    const drawn = this.options.renderer.domElement;
    if (!video || !video.videoWidth || !video.videoHeight || !drawn.width || !drawn.height) return false;
    const size = pictureSizeFor(drawn.width, drawn.height, longest);
    if (canvas.width !== size.width || canvas.height !== size.height) {
      canvas.width = size.width;
      canvas.height = size.height;
    }
    const context = canvas.getContext('2d');
    if (!context) return false;
    // The camera's picture covers the view, centred, as the stage shows it
    // (the frame drawn behind the scene, where the page draws it); the
    // scene, just drawn, goes over it.
    const frame = backdrop && backdrop.drawn ? backdrop.canvas : null;
    const width = frame ? frame.width : video.videoWidth;
    const height = frame ? frame.height : video.videoHeight;
    const rect = coverRect(width, height, size.width, size.height);
    context.drawImage(frame ?? video, rect.x, rect.y, rect.w, rect.h);
    context.drawImage(drawn, 0, 0, size.width, size.height);
    return true;
  }

  /**
   * The camera's picture of the frame in hand, at its own size, where the
   * page reads pictures, and only while it asks for them: a page that wants
   * them only from the browser's AR (the hands module, which on the engine
   * looks at the video itself) costs nothing here. On a Galaxy A51 a read
   * took about 41 ms.
   */
  private readPicture(): ReadPicture | null {
    const pictures = this.pictureGrabber;
    if (!pictures || performance.now() - this.pictureAsked > PICTURE_INTEREST_MS) return null;
    const reading = performance.now();
    const image = pictures.grab();
    return { image, readMs: performance.now() - reading };
  }

  /** One camera frame: to the tracker, and the pose and what is held into the world. */
  private track(at: number, metadata: VideoFrameInfo | null): void {
    // (The video may show a turned picture before it says so.)
    this.reshaped();
    const { grabber, tracker, remote } = this;
    this.frameCameAt = performance.now();
    this.drawnSinceCamera = 0;
    if (!grabber || !this.made) return;
    // Every camera frame, tracked or not, for modules that look at the video.
    this.videoAt = Math.max(frameTime(at, metadata), this.lastVideoAt + 1);
    this.lastVideoAt = this.videoAt;
    if (remote) {
      // One frame at a time: one that comes while the worker is busy is let
      // go, as one that comes while the page is busy is.
      if (remote.busy) return;
      if (this.frameSource === 'camera' && this.handOver(remote, at, metadata)) return;
      const grabStart = performance.now();
      const taken = this.keepFrame();
      const frame = grabber.grab();
      const grabMs = performance.now() - grabStart;
      // The picture of the same camera frame, read now and given the frame's
      // pose when that comes back (where the last frame had one: without a
      // pose a picture is no use).
      const picture = this.posed ? this.readPicture() : null;
      this.resize();
      const time = frameTime(at, metadata);
      remote.track(frame, time, (result) => {
        this.meter.tick(result.engineMs, grabMs, metadata);
        this.tracked.add(time);
        noteGyroReading(remote.gyro);
        noteLens(remote.gyro);
        this.apply(remoteOutcome(result), () => picture);
        this.backdrop?.show(taken);
      });
      return;
    }
    if (!tracker) return;
    const grabStart = performance.now();
    // The picture drawn behind the scene is this same frame (see backdrop.ts).
    const taken = this.keepFrame();
    const frame = grabber.grab();
    const began = performance.now();
    this.resize();
    const pose = trackFrame(tracker, frame, at, metadata);
    this.meter.tick(performance.now() - began, began - grabStart, metadata);
    this.tracked.add(frameTime(at, metadata));
    const up = tracker.up_source() !== 'assumed' ? tracker.get_up() : null;
    const outcome: Outcome = {
      pose: pose ?? null,
      up,
      points: tracker.tracked_points(),
      units: tracker.units(),
      rescaled: tracker.frame_report().metres_applied,
      fieldOfView: tracker.get_field_of_view(),
    };
    // The picture is read only once there is a pose to give it.
    this.apply(outcome, () => this.readPicture());
    this.backdrop?.show(taken);
  }

  /**
   * Make the tracker's world as large as the phone's height says, just
   * before the frame about to be tracked (decided after the frame before:
   * see `sizeByHeight`), so that everything the page sees changes with
   * that frame, which says so (`resized`). In the worker the message goes
   * ahead of the frame, and is done before it.
   */
  private resize(): void {
    const factor = this.toResize;
    if (!(factor > 0)) return;
    this.toResize = 0;
    if (this.tracker) this.tracker.set_scale(this.tracker.get_scale() * factor);
    else if (this.remote) this.remote.rescale(factor);
    else return;
    this.resized = this.resized > 0 ? this.resized * factor : factor;
  }

  /**
   * After a frame: whether the floor found, and the height the page gave,
   * want the world larger or smaller (see `HeightSizing`). Not once the
   * world is in metres, nor before the world is levelled (the engine tells a
   * floor from a wall by up), nor while a change waits for its frame.
   */
  private sizeByHeight(): void {
    if (this.metric || this.toResize > 0 || this.sizing.height === null || !this.levelled) return;
    const factor = this.sizing.update(floorSeen(this.surfaces(), this.up()));
    if (factor > 0) this.toResize = factor;
    else if (this.sizing.sized) this.sizedByHeight = true;
  }

  /** Keep the video's present frame for drawing behind the scene; its number for \`show\`, or 0. */
  private keepFrame(): number {
    const { backdrop, video } = this;
    return backdrop && video ? backdrop.take(video) : 0;
  }

  /**
   * Hand the camera's own frame to the worker, unread. False where the page
   * has to read this frame itself after all.
   */
  private handOver(remote: TrackerWorker, at: number, metadata: VideoFrameInfo | null): boolean {
    const { video, grabber } = this;
    if (!video || !grabber) return false;
    const began = performance.now();
    let thumbnail: Grey | null = null;
    if (!remote.turnKnown) {
      // Which way up the frames come is told by a small picture of the same
      // frame as the page shows it; until it is told, the tracker waits.
      if (began - this.thumbnailAt < THUMBNAIL_EVERY_MS) {
        // Not for the tracker: nothing waits for a pose, so it is shown as it comes.
        this.backdrop?.showNow(video);
        return true;
      }
      if (!this.thumbnails || this.thumbnailsTaken >= MOST_THUMBNAILS) {
        return this.readOnPage(`Which way up the camera's frames come could not be told (${this.lastUnread || 'no answer'}).`);
      }
      thumbnail = this.thumbnails.take();
      this.thumbnailAt = began;
      this.thumbnailsTaken += 1;
    }
    let frame: VideoFrame;
    const taken = this.keepFrame();
    try {
      frame = new VideoFrame(video);
    } catch (err) {
      return this.readOnPage('The video\'s frame could not be taken.', err);
    }
    const handMs = performance.now() - began;
    // The picture of the same camera frame, read now and given the frame's
    // pose when that comes back (where the last frame had one).
    const picture = this.posed ? this.readPicture() : null;
    try {
      this.resize();
      const time = frameTime(at, metadata);
      remote.trackVideoFrame(frame, grabber.width, grabber.height, time, thumbnail, (result) => {
        this.meter.tick(result.engineMs, handMs + result.readMs, metadata);
        this.tracked.add(time);
        noteGyroReading(remote.gyro);
        noteLens(remote.gyro);
        this.apply(remoteOutcome(result), () => picture);
        this.backdrop?.show(taken);
      });
    } catch (err) {
      return this.readOnPage('The camera\'s frame could not be handed to the worker.', err);
    }
    return true;
  }

  /** The worker could not give a camera frame to the tracker. */
  private unread(unread: FrameUnread): void {
    this.lastUnread = unread.message;
    if (unread.reason === 'format') this.readOnPage(unread.message);
  }

  /** From now on the page reads the camera's frames for the worker. */
  private readOnPage(why: string, err?: unknown): false {
    console.warn(`[QUAR] ${why} The page reads the camera's frames for the tracker from now on.`, err ?? '');
    this.frameSource = 'pixels';
    this.thumbnails = null;
    return false;
  }

  /** What the tracker said after a frame, into the world. */
  private apply(outcome: Outcome, picture: () => ReadPicture | null): void {
    this.frames += 1;

    // Level the world by the engine's latest idea of up, once it has one
    // from the orientation sensor (or was told).
    if (outcome.up) this.levelling.levelBy(flipYZ(outcome.up));

    // The engine has found the lens to be another than it was told.
    if (outcome.fieldOfView > 0 && outcome.fieldOfView !== this.fieldOfView) {
      this.fieldOfView = outcome.fieldOfView;
      this.lookThrough();
    }

    const pose = outcome.pose;
    if (pose) {
      // In the engine's own world, which levelling does not turn.
      this.turns.addOrientation(performance.now(), pose.rotation);
      const camera = this.options.poseTarget ?? this.options.camera;
      const p = this.levelling.fromEngine(pose.translation);
      const q = this.levelling.fromEngineQuat(pose.rotation);
      camera.position.set(p[0], p[1], p[2]);
      camera.quaternion.set(q[0], q[1], q[2], q[3]);
      this.posed = true;
      // The picture of the same camera frame, with the pose just found.
      const read = picture();
      if (read) {
        const { image } = read;
        const focal = engineFocal(image.width, image.height, this.fieldOfView);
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
          readMs: read.readMs,
        };
      }
    }
    this.fresh = true;
    this.anchors.update();
    this.metric = outcome.units === 'metres';
    // The world was made larger or smaller with this frame: sized by the
    // phone's height just before it, put in metres, or (the part of the map
    // the camera stands on) measured again. What is held on it has been
    // carried along; the page hears of it to carry anything else it keeps
    // in the world's units.
    const resized = this.resized;
    this.resized = 0;
    if (resized > 0) this.sizedByHeight = true;
    const factor = resized > 0 && outcome.rescaled > 0 ? resized * outcome.rescaled : resized > 0 ? resized : outcome.rescaled;
    if (factor > 0) this.host.rescaled(factor);
    // Whether the next frame is to make it larger or smaller, by the height.
    this.sizeByHeight();

    this.points = outcome.points;
    if (!this.posed) this.tracking = 'starting';
    else if (this.points >= SURE_POINTS) this.tracking = 'tracking';
    else if (this.points >= SOME_POINTS) this.tracking = 'limited';
    else this.tracking = 'lost';
  }

  /**
   * By the gyroscope where its readings come; otherwise by the turn
   * between poses, which stop changing once the picture is lost, so a
   * swing is seen only while the tracker still follows it.
   */
  turnRate(now: number): number | null {
    return this.motion?.turning(now) ?? this.turns.held(now);
  }

  /** The frames tracked a second lately, on the page or in the worker. */
  trackingRate(): number | null {
    return this.tracked.perSecond();
  }

  /** On a phone the person aims with the middle of the screen. */
  aim(): ARHit | null {
    return this.hitTest(0.5, 0.5);
  }

  pointer(): null {
    return null;
  }

  pointers(): ARPointer[] {
    return [];
  }

  hitTest(x: number, y: number): ARHit | null {
    const { grabber, tracker, remote } = this;
    if (!grabber || !this.made || !this.posed) return null;
    // From a point of the stage to a pixel of the frames the tracker is
    // given: the picture covers the stage, centred.
    const { width, height } = this.stageSize;
    if (width <= 0 || height <= 0) return null;
    const rect = coverRect(grabber.width, grabber.height, width, height);
    const px = (x * width - rect.x) / rect.scale;
    const py = (y * height - rect.y) / rect.scale;
    const landing = tracker ? tracker.hit_test(px, py) : remote ? remote.landing(px, py) : null;
    return landing ? landingInWorld(landing, this.levelling) : null;
  }

  surfaces(): ARSurface[] {
    const { tracker, remote } = this;
    if (!this.made) return [];
    // The engine looks for surfaces a few times a second; once per tracked
    // frame is as often as they can change.
    if (this.surfacesAt !== this.frames) {
      const found = tracker ? tracker.surfaces() : remote ? remote.surfaces : [];
      this.surfacesCache = surfacesInWorld(found, this.levelling);
      this.surfacesAt = this.frames;
    }
    return this.surfacesCache;
  }

  up(): Vec3 {
    if (this.tracker) return this.levelling.fromEngine(this.tracker.get_up());
    if (this.remote && this.made) return this.levelling.fromEngine(this.remote.up);
    return [0, 1, 0];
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

  heldObjects(): Object3D[] {
    return this.anchors.objects();
  }

  located(object: Object3D): boolean {
    return this.anchors.located(object);
  }

  light(): ARLight | null {
    return null;
  }

  details(): EngineDetails | null {
    const { tracker, remote } = this;
    if (!this.made || (!tracker && !remote)) return null;
    return {
      points: this.points,
      engineMs: this.meter.ms,
      grabMs: this.meter.grab,
      frameWay: remote && this.frameSource === 'camera' ? 'worker' : this.grabber ? this.grabber.way : 'canvas',
      fps: this.meter.fps,
      cameraFps: this.meter.camera,
      gyro: this.motion ? this.motion.label(tracker ?? remote?.gyro) : 'None',
      sensorRate: this.motion ? this.motion.rate() : null,
      up: tracker ? tracker.up_source() : remote ? remote.upSource : 'assumed',
      mapPoints: tracker ? tracker.map_point_count() : remote ? remote.mapPoints : 0,
      scale: tracker ? tracker.get_scale() : remote ? remote.scale : 1.5,
      units: this.units,
      metresWaitingFor: tracker ? tracker.metres_waiting_for() : remote ? remote.metres.waiting : '',
      metresProgress: tracker ? tracker.metres_progress() : remote ? remote.metres.progress : 0,
      metresMeasuredAgain: tracker ? tracker.metres_measured_again() : remote ? remote.metres.again : 0,
      metresPerUnit: finiteOrNull(tracker ? tracker.metres_per_unit() : remote ? remote.metres.perUnit : NaN),
      thread: remote ? 'worker' : 'page',
      frameSize: this.grabber ? { width: this.grabber.width, height: this.grabber.height } : null,
      videoSize: this.video && this.video.videoWidth ? { width: this.video.videoWidth, height: this.video.videoHeight } : null,
      backdrop: this.backdrop && this.backdrop.works ? 'frame' : 'video',
      tracker,
    };
  }
}
