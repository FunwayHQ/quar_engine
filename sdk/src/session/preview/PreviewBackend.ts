/**
 * The desktop preview: a made-up room instead of a camera, for working on a
 * page's scene at a desk. The room is drawn behind the page's canvas as the
 * camera's picture is on a phone; the person looks round by dragging and
 * walks with the keys (`PreviewControls`). Everything comes out in the
 * session's world as on the browser's AR: metres, levelled, the floor 1.5 m
 * below where the view began. The floor, the walls and the table top are
 * found as they come into view, and hit tests land on them; what is held
 * stays put, since nothing here ever puts its world right.
 *
 * It runs only where a page asks for it (`prefer: 'preview'`, or
 * `?tracking=preview` through `preferenceFromAddress`): 'auto' never picks
 * it. There is no camera picture here, no light estimate and no engine.
 */

import type { Object3D } from 'three';
import type { Backend, BackendHost } from '../backend';
import type { ARCameraFrame, ARCameraPicture, ARCapabilities, ARHit, ARLight, ARPointer, ARSessionOptions, ARSurface, ARTrackingState, EngineDetails } from '../types';
import { ARSessionError } from '../errors';
import { canRecord } from '../capture';
import { pictureSizeFor } from '../picture';
import { watchStage } from '../stage';
import { rotate, type Vec3 } from '../world';
import { PreviewControls } from './controls';
import { roomPainter, type MadeUpRoomPainter } from './furnished';
import { multiply4, roomProjection, viewMatrix } from './painter';
import { Finding, landing } from './room';

/** The camera's field of view along the longer side of the view, in degrees: a phone's camera's. */
const FIELD_OF_VIEW = 70;
/** The drawing buffer's pixels for a pixel of the page, at most. */
const MOST_PIXEL_RATIO = 2;

export class PreviewBackend implements Backend {
  readonly name = 'preview' as const;
  readonly units = 'metres' as const;
  readonly scaleFrom = 'metres' as const;
  readonly levelled = true;
  readonly can: ARCapabilities;
  tracking: ARTrackingState = 'starting';

  private painter: MadeUpRoomPainter | null = null;
  private controls: PreviewControls | null = null;
  private readonly finding = new Finding();
  private readonly held = new Set<Object3D>();
  private started = false;
  private lastTime: number | null = null;
  private frames = 0;
  private readonly view = new Float32Array(16);
  private readonly projection = new Float32Array(16);
  private readonly viewProjection = new Float32Array(16);
  private readonly fitToStage = () => this.fit();
  private stopSizing: (() => void) | null = null;
  /** The stage as the drawing was last fitted to it, and whether it may have another size since. */
  private stageSize = { width: 0, height: 0 };
  private stageChanged = false;

  constructor(private readonly options: ARSessionOptions, private readonly host: BackendHost) {
    this.can = {
      surfaces: true,
      anchors: true,
      light: false,
      cameraPicture: false,
      overlay: true,
      worldSpace: false,
      photo: true,
      video: canRecord(),
      meshes: false,
      roomSetup: false,
      keep: false,
    };
  }

  get ready(): boolean {
    return this.started;
  }

  async start(): Promise<void> {
    if (this.options.cameraPicture === 'needed') {
      throw new ARSessionError('The made-up room has no camera picture to hand over, and this page needs one. Try it on a phone.');
    }
    const painter = roomPainter();
    const { canvas } = painter;
    canvas.className = 'stage-layer backdrop';
    Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block', pointerEvents: 'none' });
    this.options.stage.prepend(canvas);
    this.painter = painter;
    const controls = new PreviewControls(this.options.stage, () => this.host.select());
    controls.attach();
    this.controls = controls;
    this.finding.reset();
    this.frames = 0;
    this.lastTime = null;
    window.addEventListener('resize', this.fitToStage);
    this.stopSizing = watchStage(this.options.stage, () => {
      this.stageChanged = true;
    });
    this.fit();
    this.place(controls);
    this.started = true;
    this.tracking = 'tracking';
  }

  async end(): Promise<void> {
    window.removeEventListener('resize', this.fitToStage);
    this.stopSizing?.();
    this.stopSizing = null;
    this.controls?.detach();
    this.controls = null;
    this.painter?.dispose();
    this.painter = null;
    this.held.clear();
    this.finding.reset();
    this.started = false;
    this.tracking = 'starting';
  }

  update(time: number): boolean {
    const { controls, painter } = this;
    if (!this.started || !controls || !painter) return false;
    const seconds = this.lastTime === null ? 0 : Math.min(0.1, Math.max(0, (time - this.lastTime) / 1000));
    this.lastTime = time;
    if (this.stageChanged) {
      // Before the frame is drawn, not after: a canvas given a size is blank.
      this.stageChanged = false;
      const { width, height } = this.options.stage.getBoundingClientRect();
      if (width !== this.stageSize.width || height !== this.stageSize.height) this.fit();
    }
    controls.step(seconds);
    this.place(controls);
    // The room as the page's camera sees it: its projection, and the pose just put on it.
    const camera = this.options.camera;
    roomProjection(camera.projectionMatrix.elements, this.projection);
    viewMatrix(controls.position, controls.quaternion(), this.view);
    multiply4(this.projection, this.view, this.viewProjection);
    this.frames += 1;
    this.finding.look(seconds, controls.position, this.viewProjection, this.frames);
    painter.draw(camera.projectionMatrix.elements, this.view);
    return true;
  }

  afterFrame(): void {
    // Nothing kept for one frame only.
  }

  /** The pose on the camera (or what holds it), from where the person stands and looks. */
  private place(controls: PreviewControls): void {
    const target = this.options.poseTarget ?? this.options.camera;
    const [x, y, z] = controls.position;
    const [qx, qy, qz, qw] = controls.quaternion();
    target.position.set(x, y, z);
    target.quaternion.set(qx, qy, qz, qw);
  }

  /** The stage's size for the drawing, and a phone camera's view of it. */
  private fit(): void {
    const { renderer, camera, stage } = this.options;
    const { width, height } = stage.getBoundingClientRect();
    if (width <= 0 || height <= 0) return;
    this.stageSize = { width, height };
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    // 70 degrees along the longer side, as a phone's camera sees.
    const half = Math.tan((FIELD_OF_VIEW * Math.PI) / 360);
    camera.fov = (360 / Math.PI) * Math.atan(height >= width ? half : (half * height) / width);
    camera.updateProjectionMatrix();
    const ratio = Math.min(MOST_PIXEL_RATIO, window.devicePixelRatio || 1);
    this.painter?.resize(Math.max(1, Math.round(width * ratio)), Math.max(1, Math.round(height * ratio)));
    // The room keeps up with the pointer: a drag across the view's height turns the view by its field of view.
    if (this.controls) this.controls.turnPerPixel = (camera.fov * Math.PI) / 180 / height;
  }

  /** Through a point of the stage: the line of sight from the camera. */
  private lineOfSight(x: number, y: number): { origin: Vec3; direction: Vec3 } | null {
    const { controls } = this;
    if (!controls) return null;
    const p = this.options.camera.projectionMatrix.elements;
    const ndcX = 2 * x - 1;
    const ndcY = 1 - 2 * y;
    const along: Vec3 = [(ndcX + p[8]) / p[0], (ndcY + p[9]) / p[5], -1];
    const length = Math.hypot(along[0], along[1], along[2]);
    const direction = rotate(controls.quaternion(), [along[0] / length, along[1] / length, along[2] / length]);
    return { origin: [...controls.position], direction };
  }

  hitTest(x: number, y: number): ARHit | null {
    if (!this.started) return null;
    const line = this.lineOfSight(x, y);
    return line ? landing(line.origin, line.direction, (id) => this.finding.has(id)) : null;
  }

  /** As on a phone, the person aims with the middle of the view. */
  aim(): ARHit | null {
    return this.hitTest(0.5, 0.5);
  }

  pointer(): null {
    return null;
  }

  pointers(): ARPointer[] {
    return [];
  }

  surfaces(): ARSurface[] {
    return this.started ? this.finding.surfaces : [];
  }

  up(): Vec3 {
    return [0, 1, 0];
  }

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

  /** A view turned by dragging is never too fast: the room is drawn, not followed. */
  turnRate(): number | null {
    return null;
  }

  /** Nothing is tracked. */
  trackingRate(): number | null {
    return null;
  }

  details(): EngineDetails | null {
    return null;
  }

  /** The made-up room is in metres: a phone's height has nothing to size. */
  setPhoneHeight(): void {}

  cameraPicture(): ARCameraPicture | null {
    return null;
  }

  /** A made-up room has no camera to look at. */
  cameraFrame(): ARCameraFrame | null {
    return null;
  }

  compose(canvas: HTMLCanvasElement, longest: number): boolean {
    const { painter } = this;
    const drawn = this.options.renderer.domElement;
    if (!painter || !drawn.width || !drawn.height) return false;
    const size = pictureSizeFor(drawn.width, drawn.height, longest);
    if (canvas.width !== size.width || canvas.height !== size.height) {
      canvas.width = size.width;
      canvas.height = size.height;
    }
    const context = canvas.getContext('2d');
    if (!context) return false;
    // The room fills the stage as the page's canvas does; the scene, just drawn, goes over it.
    context.drawImage(painter.canvas, 0, 0, size.width, size.height);
    context.drawImage(drawn, 0, 0, size.width, size.height);
    return true;
  }
}
