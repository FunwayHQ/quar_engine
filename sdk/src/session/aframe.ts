/**
 * The AR session in an A-Frame scene (tried with A-Frame 1.8).
 *
 * A-Frame draws with Three.js and runs the frame loop itself, so the session
 * is made with `loop: 'page'` and driven from A-Frame's tick (before the
 * scene is drawn) and tock (after). Five components:
 *
 * - `quar-ar`, on `<a-scene>`: makes the session from the scene's renderer,
 *   scene and camera, and drives it. The camera stands at the origin,
 *   without look-controls or wasd-controls: the session moves it.
 * - `quar-hold`, on an entity that is a child of the scene: keeps it where
 *   it is in the world while the session runs (`session.hold`).
 * - `quar-reticle`: puts its entity where the person aims (`session.hitTest`:
 *   the middle of the view on a phone, a controller's or hand's ray on a
 *   headset), lying on the surface, and hides it where nothing is hit.
 * - `quar-surfaces`: draws the floors, table tops and walls found.
 * - `quar-pointer`, on the scene: draws the ray of the controller or hand
 *   the person aims with, on a headset (`session.pointer`); nothing on a
 *   phone.
 *
 * Register them once, before A-Frame starts the scene: from a module script,
 * before anything is awaited (A-Frame starts its scenes once the document
 * has loaded). Then wait for the session (`aframeSession`), and start it
 * from a tap.
 *
 * @example
 * ```html
 * <a-scene embedded quar-ar xr-mode-ui="enabled: false" device-orientation-permission-ui="enabled: false">
 *   <a-entity camera></a-entity>
 *   <a-entity quar-reticle><a-ring radius-inner="0.08" radius-outer="0.1" rotation="-90 0 0"></a-ring></a-entity>
 * </a-scene>
 * <script type="module">
 *   registerAFrame(AFRAME, { engine: loadEngine });
 *   const session = await aframeSession(document.querySelector('a-scene'));
 *   button.onclick = () => session.start(); // from a tap
 * </script>
 * ```
 */

import type * as ThreeModule from 'three';
import type { Object3D, PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import { ARSession } from './ARSession';
import { ARSessionError } from './errors';
import { PointerRay } from './PointerRay';
import { SurfaceOutlines } from './SurfaceOutlines';
import type { ARHit, ARPreference, ARSessionOptions } from './types';

/** What this needs of A-Frame (the `AFRAME` the page has). */
export interface AFrameLike {
  registerComponent(name: string, definition: object): unknown;
  /** The components registered so far, by name. */
  components: Record<string, unknown>;
  /** The copy of Three.js A-Frame draws with. */
  THREE: typeof ThreeModule;
}

/** An A-Frame entity, as far as the components here use it. */
export interface AFrameEntity extends HTMLElement {
  object3D: Object3D;
  sceneEl: AFrameScene;
  hasLoaded: boolean;
  setObject3D(type: string, object: Object3D): void;
  removeObject3D(type: string): void;
  emit(name: string, detail?: unknown, bubbles?: boolean): void;
}

/** `<a-scene>`, as far as the components here use it. */
export interface AFrameScene extends AFrameEntity {
  renderer: WebGLRenderer;
  object3D: Scene;
  /** The camera drawn from; A-Frame puts its entity on it as `el`. */
  camera: (PerspectiveCamera & { el?: AFrameEntity }) | null;
  /** The browser's frame, while its AR draws (A-Frame keeps it here). */
  frame?: XRFrame | null;
}

/**
 * The session's options, for every scene with `quar-ar`. The renderer, the
 * scene and the camera are the scene's own; the stage is the scene's parent
 * element unless given (the element the AR view fills: on the engine the
 * camera's picture is put in it, behind the scene; on WebXR it is shown
 * over the browser's AR view, so it should hold the page's buttons).
 */
export type AFrameSessionOptions = Partial<Omit<ARSessionOptions, 'renderer' | 'scene' | 'camera' | 'loop'>>;

/** The components' names. */
export const AFRAME_COMPONENTS = ['quar-ar', 'quar-hold', 'quar-reticle', 'quar-surfaces', 'quar-pointer'] as const;

interface Waiting {
  promise: Promise<ARSession>;
  resolve(session: ARSession): void;
  reject(err: unknown): void;
}

/** The session of each scene, once made. */
const made = new WeakMap<Element, ARSession>();
const waiting = new WeakMap<Element, Waiting>();

function waitingFor(scene: Element): Waiting {
  let entry = waiting.get(scene);
  if (!entry) {
    let resolve: (session: ARSession) => void = () => undefined;
    let reject: (err: unknown) => void = () => undefined;
    const promise = new Promise<ARSession>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    // Nobody need be waiting when it fails: `quar-error` says so too.
    promise.catch(() => undefined);
    entry = { promise, resolve, reject };
    waiting.set(scene, entry);
  }
  return entry;
}

/**
 * The session of a scene with `quar-ar`, once it is made (A-Frame has
 * started the scene, and the session has found which back end runs). Wait
 * for it before the tap, so that the tap can start it at once.
 */
export function aframeSession(scene: Element): Promise<ARSession> {
  const session = made.get(scene);
  return session ? Promise.resolve(session) : waitingFor(scene).promise;
}

/** The session of the scene an entity is in, if made. */
function sessionOf(el: AFrameEntity): ARSession | null {
  const scene = el.sceneEl;
  return scene ? made.get(scene) ?? null : null;
}

/** A component's definition: A-Frame calls its methods with the component as `this`. */
type Definition<C> = {
  schema?: Record<string, unknown>;
  sceneOnly?: boolean;
  after?: string[];
  init?(): void;
  update?(): void;
  tick?(time: number, delta: number): void;
  tock?(time: number, delta: number): void;
  remove?(): void;
} & ThisType<C>;

interface QuarAR {
  el: AFrameScene;
  data: { prefer: string; capture: boolean; cameraPicture: string; stage: HTMLElement | null };
  session: ARSession | null;
  /** The time handed to the session in this frame's tick, for its tock. */
  time: number;
}

interface QuarHold {
  el: AFrameEntity;
  /**
   * Whether the session knows where it is against what the camera sees now
   * (`session.located`), as of this frame.
   */
  located: boolean;
}

interface QuarReticle {
  el: AFrameEntity;
  data: { x: number; y: number; on: string };
  /** What the line of sight landed on in this frame, or null. */
  hit: ARHit | null;
}

interface QuarPointer {
  el: AFrameEntity;
  data: { colour: string; opacity: number };
  ray: PointerRay | null;
}

interface QuarSurfaces {
  el: AFrameEntity;
  data: { level: string; floor: string; upright: string; fill: number };
  outlines: SurfaceOutlines | null;
  frames: number;
}

/** What `quar-reticle` may land on (its `on`). */
const RETICLE_LANDS_ON = ['any', 'level', 'upright'];

/** How often `quar-surfaces` draws the surfaces again, in frames. */
const SURFACES_EVERY = 6;

/** The scene's camera, standing at the origin unturned, with nothing but the session to move it. */
function freeCamera(scene: AFrameScene): void {
  const entity = scene.camera?.el;
  if (!entity) return;
  // A-Frame's default camera looks round with the mouse, the keys and the
  // phone's own turning, and stands 1.6 m up; here the session moves the
  // camera's entity, from where the phone is, as A-Frame's own WebXR does
  // (its Three.js puts the browser's AR pose on the entity, not on the camera
  // in it). The camera stands at the entity's origin.
  for (const controls of ['look-controls', 'wasd-controls']) {
    if (entity.hasAttribute(controls)) entity.removeAttribute(controls);
  }
  entity.setAttribute('position', '0 0 0');
  entity.setAttribute('rotation', '0 0 0');
  entity.object3D.position.set(0, 0, 0);
  entity.object3D.quaternion.set(0, 0, 0, 1);
  scene.camera?.position.set(0, 0, 0);
  scene.camera?.quaternion.set(0, 0, 0, 1);
}

/**
 * Keep A-Frame from asking for what the session asks for itself, from a tap:
 * its buttons to enter AR or VR, and its dialog asking for the motion
 * sensors (on an iPhone). Put `xr-mode-ui="enabled: false"` and
 * `device-orientation-permission-ui="enabled: false"` on the scene too:
 * A-Frame may have shown them before this runs.
 */
function quietAFrame(scene: AFrameScene): void {
  scene.setAttribute('xr-mode-ui', 'enabled: false');
  if (scene.hasAttribute('device-orientation-permission-ui')) scene.removeAttribute('device-orientation-permission-ui');
}

/** Once the scene has loaded and has a camera. */
function sceneReady(scene: AFrameScene): Promise<void> {
  return new Promise((resolve) => {
    const withCamera = () => {
      if (scene.camera) resolve();
      else scene.addEventListener('cameraready', () => resolve(), { once: true });
    };
    if (scene.hasLoaded) withCamera();
    else scene.addEventListener('loaded', withCamera, { once: true });
  });
}

const PREFERENCES: readonly string[] = ['auto', 'engine', 'webxr', 'preview'];

/**
 * Register the components with A-Frame (`AFRAME`), with the session's
 * options for every scene that has `quar-ar` (its own attributes `prefer`,
 * `capture`, `cameraPicture` and `stage` come first). Call it once, before
 * A-Frame starts the scene; a second call changes nothing.
 */
export function registerAFrame(aframe: AFrameLike, options: AFrameSessionOptions = {}): void {
  if (aframe.components['quar-ar']) return;

  const ar: Definition<QuarAR> = {
    schema: {
      prefer: { type: 'string', default: '' },
      capture: { type: 'boolean', default: false },
      cameraPicture: { type: 'string', default: '' },
      stage: { type: 'selector', default: null },
    },
    sceneOnly: true,
    init() {
      this.session = null;
      this.time = 0;
      const scene = this.el;
      const entry = waitingFor(scene);
      quietAFrame(scene);
      const make = async (): Promise<ARSession> => {
        await sceneReady(scene);
        const camera = scene.camera;
        if (!camera) throw new ARSessionError('The A-Frame scene has no camera.');
        freeCamera(scene);
        const { prefer, capture, cameraPicture, stage } = this.data;
        const where = stage ?? options.stage ?? scene.parentElement;
        if (!where) throw new ARSessionError('The A-Frame scene is not in the page, so there is no stage for the AR view.');
        if (prefer && !PREFERENCES.includes(prefer)) throw new ARSessionError(`quar-ar: prefer is 'auto', 'engine', 'webxr' or 'preview', not '${prefer}'.`);
        if (cameraPicture && cameraPicture !== 'wanted' && cameraPicture !== 'needed') {
          throw new ARSessionError(`quar-ar: cameraPicture is 'wanted' or 'needed', not '${cameraPicture}'.`);
        }
        return ARSession.create({
          ...options,
          renderer: scene.renderer,
          scene: scene.object3D,
          camera,
          ...(camera.el ? { poseTarget: camera.el.object3D } : {}),
          stage: where,
          loop: 'page',
          ...(prefer ? { prefer: prefer as ARPreference } : {}),
          ...(capture ? { capture: true } : {}),
          ...(cameraPicture ? { cameraPicture: cameraPicture as 'wanted' | 'needed' } : {}),
        });
      };
      make().then(
        (session) => {
          this.session = session;
          made.set(scene, session);
          entry.resolve(session);
          scene.emit('quar-ready', { session }, false);
        },
        (err) => {
          entry.reject(err);
          scene.emit('quar-error', { error: err }, false);
          console.error(err);
        }
      );
    },
    tick() {
      if (!this.session) return;
      this.time = performance.now();
      this.session.beforeDraw(this.time, this.el.frame ?? null);
    },
    tock() {
      this.session?.afterDraw(this.time);
    },
    remove() {
      const session = this.session;
      this.session = null;
      made.delete(this.el);
      waiting.delete(this.el);
      if (session) session.end().catch(() => undefined);
    },
  };

  const hold: Definition<QuarHold> = {
    after: ['quar-ar'],
    init() {
      this.located = false;
    },
    tick() {
      const session = sessionOf(this.el);
      if (!session || !session.running) {
        this.located = false;
        return;
      }
      // Held from the first frame the session runs, and again after the
      // world starts afresh (which lets go of everything held).
      if (!session.holds(this.el.object3D)) session.hold(this.el.object3D);
      this.located = session.located(this.el.object3D);
    },
    remove() {
      sessionOf(this.el)?.release(this.el.object3D);
    },
  };

  const reticle: Definition<QuarReticle> = {
    schema: {
      // Where on the view the line of sight goes through, 0 to 1 across and
      // down. Unless given, where the person aims: the middle of the view on
      // a phone, the ray of a controller or hand on a headset.
      x: { type: 'number', default: NaN },
      y: { type: 'number', default: NaN },
      // What it may land on: any surface, level ones only, or upright ones only.
      on: { type: 'string', default: 'any' },
    },
    after: ['quar-ar'],
    init() {
      this.hit = null;
      this.el.object3D.visible = false;
    },
    update() {
      if (!RETICLE_LANDS_ON.includes(this.data.on)) {
        console.warn(`quar-reticle: on is 'any', 'level' or 'upright', not '${this.data.on}'; it lands on any surface.`);
      }
    },
    tick() {
      const session = sessionOf(this.el);
      const { x, y } = this.data;
      const given = Number.isFinite(x) || Number.isFinite(y);
      const found = session && session.running
        ? given ? session.hitTest(Number.isFinite(x) ? x : 0.5, Number.isFinite(y) ? y : 0.5) : session.hitTest()
        : null;
      const on = this.data.on;
      const hit = found && (on === 'level' ? !found.upright : on === 'upright' ? found.upright : true) ? found : null;
      this.hit = hit;
      const object = this.el.object3D;
      object.visible = Boolean(hit);
      if (!hit) return;
      object.position.set(hit.position[0], hit.position[1], hit.position[2]);
      // Its up along the surface's normal: the turn from +Y to the normal.
      const [nx, ny, nz] = hit.normal;
      if (ny < -0.999999) object.quaternion.set(1, 0, 0, 0);
      else object.quaternion.set(nz, 0, -nx, 1 + ny).normalize();
    },
  };

  const surfaces: Definition<QuarSurfaces> = {
    schema: {
      level: { type: 'color', default: '#7ee0a8' },
      floor: { type: 'color', default: '#4dd68c' },
      upright: { type: 'color', default: '#ffb84d' },
      fill: { type: 'number', default: 0.14 },
    },
    after: ['quar-ar'],
    init() {
      const { THREE } = aframe;
      const colour = (css: string) => new THREE.Color(css).getHex();
      this.outlines = new SurfaceOutlines(THREE, {
        level: colour(this.data.level),
        floor: colour(this.data.floor),
        upright: colour(this.data.upright),
        fill: this.data.fill,
      });
      this.frames = 0;
      this.el.setObject3D('quar-surfaces', this.outlines.group);
    },
    tick() {
      const outlines = this.outlines;
      if (!outlines) return;
      const session = sessionOf(this.el);
      if (!session || !session.running) {
        if (outlines.shapes.size) outlines.clear();
        return;
      }
      this.frames += 1;
      if (this.frames % SURFACES_EVERY === 1) outlines.update(session.surfaces);
    },
    remove() {
      this.outlines?.clear();
      this.el.removeObject3D('quar-surfaces');
      this.outlines = null;
    },
  };

  const pointer: Definition<QuarPointer> = {
    schema: {
      colour: { type: 'color', default: '#ffffff' },
      opacity: { type: 'number', default: 0.65 },
    },
    after: ['quar-ar'],
    init() {
      const { THREE } = aframe;
      this.ray = new PointerRay(THREE, { colour: new THREE.Color(this.data.colour).getHex(), opacity: this.data.opacity });
      this.el.setObject3D('quar-pointer', this.ray.object);
    },
    tick() {
      const ray = this.ray;
      if (!ray) return;
      const session = sessionOf(this.el);
      if (session && session.running) ray.update(session);
      else ray.object.visible = false;
    },
    remove() {
      this.el.removeObject3D('quar-pointer');
      this.ray?.dispose();
      this.ray = null;
    },
  };

  aframe.registerComponent('quar-ar', ar);
  aframe.registerComponent('quar-hold', hold);
  aframe.registerComponent('quar-reticle', reticle);
  aframe.registerComponent('quar-surfaces', surfaces);
  aframe.registerComponent('quar-pointer', pointer);
}
