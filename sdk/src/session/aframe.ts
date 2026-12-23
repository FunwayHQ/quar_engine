/**
 * The AR session in an A-Frame scene (tried with A-Frame 1.8).
 *
 * A-Frame draws with Three.js and runs the frame loop itself, so the session
 * is made with `loop: 'page'` and driven from A-Frame's tick (before the
 * scene is drawn) and tock (after). Seven components:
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
 * - `quar-room-occluder`, on the scene: on a headset whose browser reports
 *   the room's meshes (a Meta Quest with its room set up), the room's real
 *   things drawn into the depth alone, so that a real wall or couch hides
 *   what is behind it (`RoomOccluder`; `push`, in metres, 0.04 unless
 *   given). Nothing on a phone.
 * - `quar-panel`, on the scene: on a headset, the page's own controls on a
 *   panel in the view (`XRPanel`): `from`, a selector of the page's
 *   elements it is made from (`[data-xr-panel]` unless given), and `title`.
 *   Nothing on a phone, where the page is over the view.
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

import { freeCamera, keepSceneSession, quietAFrame, sceneReady, type AFrameEntity, type AFrameLike, type AFrameScene, type Definition } from './aframeScene';
import { ARSession } from './ARSession';
import { ARSessionError } from './errors';
import { PointerRay } from './PointerRay';
import { RoomOccluder } from './RoomOccluder';
import { XRPanel } from './panel/XRPanel';
import { SurfaceOutlines } from './SurfaceOutlines';
import type { ARHit, ARPreference, ARSessionOptions } from './types';

export type { AFrameEntity, AFrameLike, AFrameScene } from './aframeScene';

/**
 * The session's options, for every scene with `quar-ar`. The renderer, the
 * scene and the camera are the scene's own; the stage is the scene's parent
 * element unless given (the element the AR view fills: on the engine the
 * camera's picture is put in it, behind the scene; on WebXR it is shown
 * over the browser's AR view, so it should hold the page's buttons).
 */
export type AFrameSessionOptions = Partial<Omit<ARSessionOptions, 'renderer' | 'scene' | 'camera' | 'loop'>>;

/** The components' names. */
export const AFRAME_COMPONENTS = ['quar-ar', 'quar-hold', 'quar-reticle', 'quar-surfaces', 'quar-pointer', 'quar-panel', 'quar-room-occluder'] as const;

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

interface QuarRoomOccluder {
  el: AFrameEntity;
  data: { push: number };
  occluder: RoomOccluder | null;
}

interface QuarPanel {
  el: AFrameEntity;
  data: { from: string; title: string };
  panel: XRPanel | null;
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

const PREFERENCES: readonly string[] = ['auto', 'engine', 'webxr', 'preview', 'vr'];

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
        if (prefer && !PREFERENCES.includes(prefer)) throw new ARSessionError(`quar-ar: prefer is 'auto', 'engine', 'webxr', 'preview' or 'vr', not '${prefer}'.`);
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
          keepSceneSession(scene, session);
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
      keepSceneSession(this.el, null);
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
  const panel: Definition<QuarPanel> = {
    schema: {
      from: { type: 'string', default: '[data-xr-panel]' },
      title: { type: 'string', default: '' },
    },
    after: ['quar-ar'],
    init() {
      this.panel = null;
    },
    // Made once the scene's session is: it follows the session's frames itself.
    tick() {
      if (this.panel) return;
      const session = sessionOf(this.el);
      if (!session) return;
      this.panel = new XRPanel(aframe.THREE, session, { from: this.data.from, title: this.data.title || undefined });
      this.el.setObject3D('quar-panel', this.panel.object);
    },
    remove() {
      this.el.removeObject3D('quar-panel');
      this.panel?.dispose();
      this.panel = null;
    },
  };

  const roomOccluder: Definition<QuarRoomOccluder> = {
    schema: {
      push: { type: 'number', default: 0.04 },
    },
    after: ['quar-ar'],
    init() {
      this.occluder = new RoomOccluder(aframe.THREE, { push: this.data.push });
      this.el.setObject3D('quar-room-occluder', this.occluder.object);
    },
    update() {
      if (this.occluder) this.occluder.push = this.data.push;
    },
    tick() {
      const occluder = this.occluder;
      const session = sessionOf(this.el);
      if (!occluder) return;
      if (session) occluder.update(session);
      else occluder.object.visible = false;
    },
    remove() {
      this.el.removeObject3D('quar-room-occluder');
      this.occluder?.dispose();
      this.occluder = null;
    },
  };

  aframe.registerComponent('quar-pointer', pointer);
  aframe.registerComponent('quar-panel', panel);
  aframe.registerComponent('quar-room-occluder', roomOccluder);
}
