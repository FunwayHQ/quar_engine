/**
 * A face session: the front camera's picture, mirrored, with the faces in it
 * found by Google's MediaPipe, and a Three.js scene drawn over them.
 *
 * Shaped like the AR session (`ARSession`): made before the tap, started
 * from it, `onFrame` with every frame drawn, `end()`, photos and videos. It
 * runs the same on every browser: MediaPipe's model runs in the page, on the
 * graphics chip where it can, else on the processor. The camera's picture is
 * looked at in the page and goes nowhere.
 *
 * Its world is the camera's space, in metres (see `geometry.ts`): the camera
 * at the origin looking down -Z, Y up. The view is shown mirrored, as a
 * mirror would show it, by turning the drawing over on the screen; the world
 * and everything in it stay as the camera sees, so a thing put on the left
 * eye is on the left eye.
 *
 * The camera's picture is drawn by the renderer, as the scene's background,
 * in the same frame as the faces that were found in it: what is drawn on a
 * face stays on it however the face moves, a frame later than the camera
 * if the model is slow, never beside it.
 */

import type * as ThreeModule from 'three';
import type { Object3D, PerspectiveCamera, Scene, Texture, WebGLRenderer } from 'three';
import { SessionCapture, canRecord, type Composer } from '../../session/capture';
import { frameTime, onVideoFrame, onVideoResize, startCamera, stopCamera } from '../../session/engine/camera';
import { ARSessionError } from '../../session/errors';
import type { ARPhotoOptions, ARRecording, ARRecordingOptions } from '../../session/types';
import { FACE_POINTS } from './canonical';
import { coverCrop, facePoints, poseFromMatrix, stageFieldOfView } from './geometry';
import {
  fetchBytes,
  hasWasmSimd,
  hasWebGL2,
  loadMediaPipe,
  type FaceDelegate,
  type Landmarker,
  type LandmarkerFactory,
  type ModelResult,
} from './landmarker';
import type { Face, FaceCapabilities, FaceDetails, FaceFrame, FaceLoading, FaceSessionOptions, FaceState } from './types';

type Listener<T extends unknown[]> = (...args: T) => void;

class Callbacks<T extends unknown[]> {
  private readonly list = new Set<Listener<T>>();

  add(callback: Listener<T>): () => void {
    this.list.add(callback);
    return () => {
      this.list.delete(callback);
    };
  }

  call(...args: T): void {
    for (const callback of [...this.list]) callback(...args);
  }

  /** As `call`, but a callback that throws keeps neither the others nor the caller from going on. */
  callSafely(...args: T): void {
    for (const callback of [...this.list]) {
      try {
        callback(...args);
      } catch (err) {
        console.error(err);
      }
    }
  }

  get size(): number {
    return this.list.size;
  }
}

/** Where a thing attached to a face goes (`attach`). */
export interface FaceAttachment {
  /** Which face (0 unless given). */
  face?: number;
  /** A point of the face to stand at (0 to 477), instead of the face's own origin. */
  point?: number | null;
}

/** The most faces the session follows. */
export const MOST_FACES = 4;

/** Times over the last second, for the readout. */
class LastSecond {
  private readonly times: number[] = [];
  private readonly values: number[] = [];

  note(time: number, value = 0): void {
    this.times.push(time);
    this.values.push(value);
    while (this.times.length && this.times[0] < time - 1000) {
      this.times.shift();
      this.values.shift();
    }
  }

  /** How many a second, as of `now`. */
  rate(now: number): number {
    const recent = this.times.filter((t) => t >= now - 1000);
    return recent.length;
  }

  /** The average value. */
  average(): number {
    return this.values.length ? this.values.reduce((sum, v) => sum + v, 0) / this.values.length : 0;
  }

  clear(): void {
    this.times.length = 0;
    this.values.length = 0;
  }
}

export class FaceSession {
  /**
   * Make a session before the tap that starts it. MediaPipe's runtime and
   * its model begin to load at once (15 MB the first time, about 7 MB over
   * the wire where the server compresses the WebAssembly), so that they are
   * likely there by the time the camera has been allowed.
   */
  static async create(options: FaceSessionOptions): Promise<FaceSession> {
    const session = new FaceSession(options);
    // A failure is told at start(), or through onError once started.
    session.prepare().catch(() => undefined);
    return session;
  }

  /** Whether the view is shown mirrored. */
  readonly mirrored: boolean;
  /** What can be taken here. */
  readonly can: FaceCapabilities;

  private readonly THREE: typeof ThreeModule;
  private readonly renderer: WebGLRenderer;
  private readonly scene: Scene;
  private readonly camera: PerspectiveCamera;
  private readonly stage: HTMLElement;
  private readonly options: FaceSessionOptions;
  private readonly facing: 'user' | 'environment';
  private readonly pageLoop: boolean;
  private readonly most: number;
  private readonly factory: LandmarkerFactory;

  private current: FaceState = 'idle';
  private isRunning = false;
  private starting = false;
  private found: Face[] = [];
  private landmarker: Landmarker | null = null;
  /** The landmarker on its way, from when `prepare` began it. */
  private coming: Promise<Landmarker> | null = null;
  private loadError: unknown = null;
  private model: Uint8Array | null = null;
  /** The WebAssembly's bytes, from when they have come until the model has started. */
  private wasm: Uint8Array | null = null;
  private loadStage: FaceLoading['stage'] = 'fetching';
  /** Bytes of each file so far, and of how many where known. */
  private readonly bytes = {
    wasm: { received: 0, total: null as number | null },
    model: { received: 0, total: null as number | null },
  };
  /** While the processor is being tried after the graphics chip failed. */
  private switching = false;

  private video: HTMLVideoElement | null = null;
  private stream: MediaStream | null = null;
  private picture: Texture | null = null;
  private frameAspect = 4 / 3;
  private stops: Array<() => void> = [];
  private restore: { background: Scene['background']; transform: string } | null = null;

  /** A camera frame came that has not been looked at, and when it was captured. */
  private fresh = false;
  private freshAt = 0;
  private lastLook = -Infinity;
  private lastFrame = 0;
  private readonly looks = new LastSecond();
  private readonly cameraFrames = new LastSecond();

  private readonly capture = new SessionCapture();
  private readonly attached = new Map<Object3D, { face: number; point: number | null }>();
  private readonly frames = new Callbacks<[FaceFrame]>();
  private readonly ends = new Callbacks<[]>();
  private readonly errors = new Callbacks<[unknown]>();
  private readonly loadings = new Callbacks<[FaceLoading]>();

  private constructor(options: FaceSessionOptions) {
    const { THREE, renderer, scene, camera } = options;
    if (!THREE || !renderer || !scene || !camera) throw new ARSessionError('A face session needs THREE, a renderer, a scene and a camera.');
    if (!options.mediapipe || !options.model) throw new ARSessionError('A face session needs where MediaPipe (mediapipe) and the face model (model) are hosted.');
    const stage = options.stage ?? renderer.domElement.parentElement;
    if (!stage) throw new ARSessionError('The renderer\'s canvas is not in the page, so there is no stage for the camera\'s picture.');
    this.options = options;
    this.THREE = THREE;
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.stage = stage;
    this.facing = options.facing ?? 'user';
    this.mirrored = options.mirror ?? this.facing === 'user';
    this.pageLoop = options.loop === 'page';
    this.most = Math.max(1, Math.min(MOST_FACES, Math.round(options.faces ?? 1)));
    this.factory = options.landmarker ?? loadMediaPipe;
    this.can = { photo: Boolean(options.capture), video: Boolean(options.capture) && canRecord() };
  }

  // ------------------------------------------------------------ the model

  /**
   * Load MediaPipe and the model, if that has not begun yet (`create`
   * begins it). Resolves once the model is ready to look at faces.
   */
  prepare(): Promise<void> {
    if (!this.coming) {
      this.coming = this.load();
      this.coming.then(
        (landmarker) => {
          this.landmarker = landmarker;
          if (this.isRunning && this.current === 'loading') this.current = 'searching';
          this.loadingIs('ready');
        },
        (err) => {
          this.loadError = err;
          this.loadingIs('failed');
          if (this.isRunning) this.fail(err);
        }
      );
    }
    return this.coming.then(() => undefined);
  }

  /** Whether the model is ready. */
  get loaded(): boolean {
    return this.landmarker !== null;
  }

  private async load(): Promise<Landmarker> {
    if (!(await hasWasmSimd())) {
      throw new ARSessionError('This browser cannot run the face model: it needs WebAssembly with SIMD (Safari 16.4 or later, Chrome 91 or later).');
    }
    // Both at once, counted as they come. The WebAssembly is fetched here,
    // rather than by MediaPipe, so that it can be counted; MediaPipe is then
    // handed these bytes.
    const files = this.options.mediapipe;
    const [model, wasm] = await Promise.all([
      fetchBytes(this.options.model, 'The face model', { size: this.options.modelSize, progress: (received, total) => this.came('model', received, total) }),
      fetchBytes(files.wasm, 'What runs the face model', { size: files.wasmSize, progress: (received, total) => this.came('wasm', received, total) }),
    ]);
    this.model = model;
    this.wasm = wasm;
    this.loadingIs('starting');
    try {
      const asked = this.options.delegate ?? 'auto';
      if (asked !== 'auto') return await this.make(asked);
      if (hasWebGL2()) {
        try {
          return await this.make('gpu');
        } catch (err) {
          console.warn('The face model did not start on the graphics chip, so it runs on the processor.', err);
        }
      }
      return await this.make('cpu');
    } finally {
      // Not kept: if the graphics chip fails later on, MediaPipe fetches the
      // WebAssembly for the processor itself (the browser has it by then).
      this.wasm = null;
    }
  }

  private came(file: 'wasm' | 'model', received: number, total: number | null): void {
    this.bytes[file] = { received, total };
    if (this.loadings.size) this.loadings.callSafely(this.loading);
  }

  private loadingIs(stage: FaceLoading['stage']): void {
    this.loadStage = stage;
    if (this.loadings.size) this.loadings.callSafely(this.loading);
  }

  /**
   * How far MediaPipe's runtime and the model have come: they begin to load
   * when the session is made, and the camera can be started before they are
   * here (the state is then 'loading').
   */
  get loading(): FaceLoading {
    const { wasm, model } = this.bytes;
    const received = wasm.received + model.received;
    const stage = this.loadStage;
    if (stage === 'starting' || stage === 'ready') return { stage, received, total: received, share: 1 };
    const total = wasm.total !== null && model.total !== null ? wasm.total + model.total : null;
    return { stage, received, total, share: total ? Math.min(1, received / total) : null };
  }

  /**
   * Called at once with how loading stands (`loading`), then whenever that
   * changes, until it is 'ready' or 'failed': for a page that shows how far
   * it has come. Returns a function that stops it.
   */
  onLoading(callback: (loading: FaceLoading) => void): () => void {
    const stop = this.loadings.add(callback);
    try {
      callback(this.loading);
    } catch (err) {
      console.error(err);
    }
    return stop;
  }

  private async make(delegate: FaceDelegate): Promise<Landmarker> {
    if (!this.model) throw new ARSessionError('The face model has not been fetched.');
    try {
      return await this.factory({
        files: this.options.mediapipe,
        model: this.model,
        wasm: this.wasm ?? undefined,
        delegate,
        faces: this.most,
        expressions: this.options.expressions ?? true,
      });
    } catch (err) {
      if (err instanceof ARSessionError) throw err;
      const message = err && typeof err === 'object' && 'message' in err ? String((err as { message: unknown }).message) : String(err);
      throw new ARSessionError(`The face model did not start (${message}).`, err);
    }
  }

  /** The model failed on a frame: on the graphics chip, chosen by the session, the processor is tried; otherwise the session stops. */
  private modelFailed(landmarker: Landmarker, err: unknown): void {
    const chosen = (this.options.delegate ?? 'auto') === 'auto';
    if (landmarker.delegate === 'gpu' && chosen && !this.switching) {
      console.warn('The face model failed on the graphics chip, so it runs on the processor from now on.', err);
      this.switching = true;
      this.landmarker = null;
      try {
        landmarker.close();
      } catch {
        // It failed already.
      }
      this.make('cpu').then(
        (cpu) => {
          this.switching = false;
          this.landmarker = cpu;
        },
        (failed) => this.fail(failed)
      );
      return;
    }
    this.fail(err);
  }

  // ------------------------------------------------------------ starting and ending

  /** Where the session stands. */
  get state(): FaceState {
    return this.current;
  }

  get running(): boolean {
    return this.isRunning;
  }

  /**
   * Start the camera and the looking for faces. Call it from a tap: the
   * camera is asked for first, before anything else is waited for. Rejects
   * with a message for the person holding the phone (`ARSessionError`) where
   * the camera is refused or the model cannot run here.
   */
  async start(): Promise<void> {
    if (this.isRunning || this.starting) return;
    this.starting = true;
    try {
      // First, while the tap still counts.
      const { video, stream } = await startCamera({ facingMode: this.facing, width: 1280, height: 720 });
      if (this.loadError) {
        stopCamera(stream);
        throw this.loadError;
      }
      this.video = video;
      this.stream = stream;
      this.begin(video);
    } finally {
      this.starting = false;
    }
  }

  private begin(video: HTMLVideoElement): void {
    const THREE = this.THREE;
    const canvas = this.renderer.domElement;
    if (this.mirrored) video.style.transform = 'scaleX(-1)';
    this.stage.prepend(video);
    this.restore = { background: this.scene.background, transform: canvas.style.transform };
    if (this.mirrored) canvas.style.transform = 'scaleX(-1)';

    // The camera's picture, uploaded when the scene is drawn, in the task
    // its faces are found in. A video texture: Three.js uploads it at the
    // video's own size, where a plain texture is given storage the size of
    // the element's width and height attributes, which a camera's video
    // does not have (nothing was uploaded, and the picture stayed black).
    const picture = new THREE.VideoTexture(video);
    picture.colorSpace = THREE.SRGBColorSpace;
    picture.minFilter = THREE.LinearFilter;
    picture.magFilter = THREE.LinearFilter;
    picture.generateMipmaps = false;
    this.picture = picture;
    this.scene.background = picture;

    // The camera stands at the origin, unturned, and sees as MediaPipe's does.
    this.camera.position.set(0, 0, 0);
    this.camera.quaternion.set(0, 0, 0, 1);
    this.camera.updateMatrixWorld();
    this.fit();

    const fit = () => this.fit();
    window.addEventListener('resize', fit);
    this.stops.push(() => window.removeEventListener('resize', fit));
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(fit);
      observer.observe(this.stage);
      this.stops.push(() => observer.disconnect());
    }
    this.stops.push(onVideoResize(video, fit));
    this.stops.push(
      onVideoFrame(
        video,
        (at, metadata) => {
          this.fresh = true;
          this.freshAt = frameTime(at, metadata);
          this.cameraFrames.note(at);
        },
        (err) => this.fail(err)
      )
    );

    this.isRunning = true;
    this.current = this.landmarker ? 'searching' : 'loading';
    this.lastFrame = 0;
    this.looks.clear();
    this.cameraFrames.clear();
    if (!this.pageLoop) this.renderer.setAnimationLoop((time: number) => this.loop(time));
  }

  /** Size the drawing to the stage, and the camera's view to the picture as shown. */
  private fit(): void {
    const video = this.video;
    if (!video || !this.picture) return;
    const width = this.stage.clientWidth || window.innerWidth;
    const height = this.stage.clientHeight || window.innerHeight;
    const frameWidth = video.videoWidth;
    const frameHeight = video.videoHeight;
    if (!width || !height || !frameWidth || !frameHeight) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.fov = stageFieldOfView(frameWidth, frameHeight, width, height);
    this.camera.updateProjectionMatrix();
    const { offset, repeat } = coverCrop(frameWidth, frameHeight, width, height);
    this.picture.offset.set(offset[0], offset[1]);
    this.picture.repeat.set(repeat[0], repeat[1]);
    this.frameAspect = frameWidth / frameHeight;
  }

  /** Stop the camera; the model stays loaded for another start. */
  async end(): Promise<void> {
    if (!this.isRunning) return;
    this.stopLoop();
    this.ends.call();
  }

  private stopLoop(): void {
    this.isRunning = false;
    this.current = 'idle';
    if (!this.pageLoop) this.renderer.setAnimationLoop(null);
    for (const stop of this.stops.splice(0)) stop();
    stopCamera(this.stream);
    this.stream = null;
    if (this.video) this.video.remove();
    this.video = null;
    if (this.restore) {
      this.scene.background = this.restore.background;
      this.renderer.domElement.style.transform = this.restore.transform;
      this.restore = null;
    }
    if (this.picture) this.picture.dispose();
    this.picture = null;
    this.found = [];
    this.fresh = false;
    for (const object of this.attached.keys()) object.visible = false;
    this.capture.ended();
  }

  private fail(err: unknown): void {
    const wasRunning = this.isRunning;
    if (wasRunning) this.stopLoop();
    if (this.errors.size) this.errors.call(err);
    else console.error(err);
    if (wasRunning) this.ends.call();
  }

  // ------------------------------------------------------------ frames

  private loop(time: number): void {
    if (!this.frameBegins(time)) return;
    this.renderer.render(this.scene, this.camera);
    this.frameEnds(time);
  }

  /**
   * For a page that runs the frame loop itself (`loop: 'page'`): call this
   * every frame before drawing the scene. The faces are looked for in the
   * camera's new frame, if one came, what is attached to them is moved, and
   * `onFrame` is called. False while the session is not running.
   */
  beforeDraw(time: number): boolean {
    this.mustRunOnPage('beforeDraw');
    return this.frameBegins(time);
  }

  /** For a page that runs the frame loop itself: call this every frame once the scene is drawn. Photos and videos are taken from it. */
  afterDraw(time: number): void {
    this.mustRunOnPage('afterDraw');
    this.frameEnds(time);
  }

  private mustRunOnPage(what: string): void {
    if (!this.pageLoop) throw new ARSessionError(`${what}() is for a page that runs the frame loop itself (loop: 'page'); this session runs its own.`);
  }

  private frameBegins(time: number): boolean {
    if (!this.isRunning) return false;
    let detected = false;
    const video = this.video;
    if (this.fresh && video && this.picture) {
      this.fresh = false;
      // Uploaded when the scene is drawn, in this same task: the frame the faces are found in.
      this.picture.needsUpdate = true;
      const landmarker = this.landmarker;
      if (landmarker && !this.switching) {
        // MediaPipe needs its times to grow from one frame to the next.
        const at = Math.max(this.freshAt, this.lastLook + 1);
        this.lastLook = at;
        const began = performance.now();
        let result: ModelResult | null = null;
        try {
          result = landmarker.detect(video, at);
        } catch (err) {
          this.modelFailed(landmarker, err);
        }
        if (!this.isRunning) return false;
        if (result) {
          this.looks.note(performance.now(), performance.now() - began);
          this.found = this.facesFrom(result);
          this.current = this.found.length ? 'found' : 'searching';
          detected = true;
        }
      }
    }
    this.follow();
    const delta = this.lastFrame ? time - this.lastFrame : 0;
    this.lastFrame = time;
    this.frames.call({ time, delta, detected, faces: this.found });
    return true;
  }

  private frameEnds(time: number): void {
    if (this.isRunning && this.capture.wanted) this.capture.drawn(this.compose, time);
  }

  /** The faces in what the model said of a frame. */
  private facesFrom(result: ModelResult): Face[] {
    const faces: Face[] = [];
    const all = result.faceLandmarks ?? [];
    for (let i = 0; i < all.length; i += 1) {
      const landmarks = all[i];
      const matrix = result.facialTransformationMatrixes?.[i]?.data;
      if (!matrix || landmarks.length < FACE_POINTS) continue;
      const pose = poseFromMatrix(matrix);
      const picture = new Float32Array(landmarks.length * 3);
      landmarks.forEach((point, k) => {
        picture[k * 3] = point.x;
        picture[k * 3 + 1] = point.y;
        picture[k * 3 + 2] = point.z;
      });
      const expressions: Record<string, number> = {};
      for (const shape of result.faceBlendshapes?.[i]?.categories ?? []) expressions[shape.categoryName] = shape.score;
      faces.push({
        index: faces.length,
        position: pose.position,
        rotation: pose.rotation,
        matrix: pose.matrix,
        points: facePoints(landmarks, matrix, this.frameAspect),
        landmarks: picture,
        expressions,
      });
    }
    return faces;
  }

  /** The faces found in the camera's latest frame looked at. */
  get faces(): readonly Face[] {
    return this.found;
  }

  /** A face found in the latest frame looked at (the first unless given), or null. */
  face(index = 0): Face | null {
    return this.found[index] ?? null;
  }

  /** How the model is doing. */
  get details(): FaceDetails {
    const now = performance.now();
    const video = this.video;
    return {
      delegate: this.landmarker ? this.landmarker.delegate : null,
      modelMs: this.looks.average(),
      fps: this.looks.rate(now),
      cameraFps: this.cameraFrames.rate(now),
      frame: video && video.videoWidth ? { width: video.videoWidth, height: video.videoHeight } : null,
    };
  }

  // ------------------------------------------------------------ things on faces

  /**
   * Keep `object` on a face (the first unless given), or on one of its
   * points, turned as the face is, in every frame. It is shown while that
   * face is found and hidden otherwise, so attach a group and show or hide
   * what is in it as the page wants. It must be a child of the scene itself
   * (its position is taken for its place in the world). Its children are in
   * the face's own axes, in metres: x towards the face's left, y up, z out of
   * the face, from the face's origin (see `Face.position`) or the point.
   */
  attach(object: Object3D, { face = 0, point = null }: FaceAttachment = {}): void {
    if (point !== null && !(point >= 0 && point < 478)) throw new ARSessionError(`A face has points 0 to 477, not ${point}.`);
    this.attached.set(object, { face, point });
    object.visible = false;
    if (this.isRunning) this.follow();
  }

  /** Stop keeping `object` on a face; it stays where it was. */
  detach(object: Object3D): void {
    this.attached.delete(object);
  }

  /** Whether `object` is kept on a face. */
  attaches(object: Object3D): boolean {
    return this.attached.has(object);
  }

  private follow(): void {
    for (const [object, at] of this.attached) {
      const face = this.found[at.face];
      object.visible = Boolean(face);
      if (!face) continue;
      if (at.point !== null) object.position.fromArray(face.points, at.point * 3);
      else object.position.fromArray(face.position);
      object.quaternion.fromArray(face.rotation);
    }
  }

  // ------------------------------------------------------------ photos and videos

  /**
   * A photo of the view as the next frame is drawn: the camera's picture and
   * the scene, as others see the face (not mirrored). Needs the session made
   * with `capture: true`.
   */
  photo(options: ARPhotoOptions = {}): Promise<Blob> {
    if (!this.isRunning) return Promise.reject(new ARSessionError('The camera has not started: there is nothing to take a photo of.'));
    if (!this.can.photo) return Promise.reject(new ARSessionError('Photos need the session made with capture: true.'));
    return this.capture.photo(options);
  }

  /** Start recording the view as a video (as `photo`, frame by frame), until `stop()` on what is returned or the end of the session. */
  record(options: ARRecordingOptions = {}): ARRecording {
    if (!this.isRunning) throw new ARSessionError('The camera has not started: there is nothing to record.');
    if (!this.can.video) throw new ARSessionError(this.can.photo ? 'This browser cannot record video.' : 'Videos need the session made with capture: true.');
    return this.capture.record(options);
  }

  /** The recording being made, or null. */
  get recording(): ARRecording | null {
    return this.capture.recording;
  }

  /** The drawing as it stands, straight after it was drawn, scaled to `longest` at most. */
  private readonly compose: Composer = (canvas, longest) => {
    const source = this.renderer.domElement;
    const { width, height } = source;
    if (!width || !height || !this.picture || this.picture.version === 0) return false;
    const scale = Math.min(1, longest / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    if (!context) return false;
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    return true;
  };

  // ------------------------------------------------------------ callbacks

  /** Called with every frame drawn, before the scene is drawn. Returns a function that stops it. */
  onFrame(callback: (frame: FaceFrame) => void): () => void {
    return this.frames.add(callback);
  }

  /** Called when the session ends, by `end()` or by an error. */
  onEnd(callback: () => void): () => void {
    return this.ends.add(callback);
  }

  /** Called when the session stops after an error (the camera lost, the model failing). */
  onError(callback: (err: unknown) => void): () => void {
    return this.errors.add(callback);
  }
}
