/**
 * The face session in an A-Frame scene (tried with A-Frame 1.8). Four
 * components:
 *
 * - `quar-face`, on `<a-scene>`: makes the face session from the scene's
 *   renderer, scene and camera, and drives it from A-Frame's tick (before the
 *   scene is drawn) and tock (after). The camera stands at the origin, where
 *   the camera that took the picture is, without look-controls or
 *   wasd-controls. A scene has either `quar-face` or the AR session's
 *   `quar-ar`, never both.
 * - `quar-face-anchor`: keeps its entity on a face, or on a point of it,
 *   turned as the face is, and shows it only while that face is found. Its
 *   children are in the face's own axes, in metres (x towards the face's
 *   left, y up, z out of the face).
 * - `quar-face-paint`: the face's own surface, painted with a picture laid
 *   out as MediaPipe's mean face's texture (make-up, a mask).
 * - `quar-face-occluder`: hides what is behind the head (the arms of a pair
 *   of glasses), drawing nothing itself.
 *
 * Every one of them goes on an entity that is a child of the scene itself;
 * `quar-face-paint` and `quar-face-occluder` on one left at the origin,
 * unturned (their surfaces are laid in the world).
 *
 * Register them once, before A-Frame starts the scene: from a module script,
 * before anything is awaited. Then wait for the session
 * (`aframeFaceSession`), and start it from a tap.
 *
 * @example
 * ```html
 * <a-scene embedded quar-face xr-mode-ui="enabled: false" device-orientation-permission-ui="enabled: false">
 *   <a-entity camera></a-entity>
 *   <a-entity quar-face-anchor="point: 4"><a-sphere radius="0.012" color="red"></a-sphere></a-entity>
 * </a-scene>
 * <script type="module">
 *   registerFaceAFrame(AFRAME, { mediapipe, model });
 *   const session = await aframeFaceSession(document.querySelector('a-scene'));
 *   button.onclick = () => session.start(); // from a tap
 * </script>
 * ```
 */

import type { Material, Texture } from 'three';
import { freeCamera, keepSceneSession, quietAFrame, sceneReady, type AFrameEntity, type AFrameLike, type AFrameScene, type Definition } from '../../session/aframeScene';
import { ARSessionError } from '../../session/errors';
import { FaceSession } from './FaceSession';
import { FaceMesh, FaceOccluder } from './paint';
import type { FaceSessionOptions } from './types';

/**
 * The face session's options, for every scene with `quar-face`: where
 * MediaPipe and the model are hosted, at least. The renderer, the scene and
 * the camera are the scene's own; the stage is the scene's parent element
 * unless given.
 */
export type AFrameFaceOptions = Omit<FaceSessionOptions, 'THREE' | 'renderer' | 'scene' | 'camera' | 'loop'>;

/** The components' names. */
export const FACE_AFRAME_COMPONENTS = ['quar-face', 'quar-face-anchor', 'quar-face-paint', 'quar-face-occluder'] as const;

interface Waiting {
  promise: Promise<FaceSession>;
  resolve(session: FaceSession): void;
  reject(err: unknown): void;
}

const made = new WeakMap<Element, FaceSession>();
const waiting = new WeakMap<Element, Waiting>();

function waitingFor(scene: Element): Waiting {
  let entry = waiting.get(scene);
  if (!entry) {
    let resolve: (session: FaceSession) => void = () => undefined;
    let reject: (err: unknown) => void = () => undefined;
    const promise = new Promise<FaceSession>((yes, no) => {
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
 * The face session of a scene with `quar-face`, once it is made (A-Frame has
 * started the scene). Wait for it before the tap, so that the tap can start
 * it at once.
 */
export function aframeFaceSession(scene: Element): Promise<FaceSession> {
  const session = made.get(scene);
  return session ? Promise.resolve(session) : waitingFor(scene).promise;
}

function sessionOf(el: AFrameEntity): FaceSession | null {
  const scene = el.sceneEl;
  return scene ? made.get(scene) ?? null : null;
}

interface QuarFace {
  el: AFrameScene;
  data: { faces: number; delegate: string; capture: boolean; facing: string; stage: HTMLElement | null };
  session: FaceSession | null;
  time: number;
  /** Taken off the scene. */
  gone: boolean;
}

interface QuarFaceAnchor {
  el: AFrameEntity;
  data: { face: number; point: number };
  /** The session it is attached through, and with what. */
  on: FaceSession | null;
  as: string;
}

interface QuarFacePaint {
  el: AFrameEntity;
  data: {
    src: string | HTMLImageElement | HTMLCanvasElement | HTMLVideoElement | null;
    colour: string;
    opacity: number;
    lit: boolean;
    blend: string;
    closeEyes: boolean;
    closeMouth: boolean;
    lift: number;
    face: number;
  };
  mesh: FaceMesh | null;
  texture: Texture | null;
}

interface QuarFaceOccluder {
  el: AFrameEntity;
  data: { face: number; head: boolean };
  occluder: FaceOccluder | null;
}

const DELEGATES: readonly string[] = ['auto', 'gpu', 'cpu'];
const BLENDS: readonly string[] = ['normal', 'multiply'];

/**
 * Register the components with A-Frame (`AFRAME`), with the face session's
 * options for every scene that has `quar-face` (its own attributes `faces`,
 * `delegate`, `capture`, `facing` and `stage` come first). Call it once,
 * before A-Frame starts the scene; a second call changes nothing.
 */
export function registerFaceAFrame(aframe: AFrameLike, options: AFrameFaceOptions): void {
  if (aframe.components['quar-face']) return;
  const { THREE } = aframe;

  const face: Definition<QuarFace> = {
    schema: {
      faces: { type: 'int', default: 0 },
      delegate: { type: 'string', default: '' },
      capture: { type: 'boolean', default: false },
      facing: { type: 'string', default: '' },
      stage: { type: 'selector', default: null },
    },
    sceneOnly: true,
    init() {
      this.session = null;
      this.gone = false;
      this.time = 0;
      const scene = this.el;
      const entry = waitingFor(scene);
      quietAFrame(scene);
      const make = async (): Promise<FaceSession> => {
        if (scene.hasAttribute('quar-ar')) throw new ARSessionError('A scene has quar-face or quar-ar, not both: each draws the camera\'s picture and moves the camera.');
        await sceneReady(scene);
        const camera = scene.camera;
        if (!camera) throw new ARSessionError('The A-Frame scene has no camera.');
        freeCamera(scene);
        const { faces, delegate, capture, facing, stage } = this.data;
        const where = stage ?? options.stage ?? scene.parentElement;
        if (!where) throw new ARSessionError('The A-Frame scene is not in the page, so there is no stage for the camera\'s picture.');
        if (delegate && !DELEGATES.includes(delegate)) throw new ARSessionError(`quar-face: delegate is 'auto', 'gpu' or 'cpu', not '${delegate}'.`);
        if (facing && facing !== 'user' && facing !== 'environment') throw new ARSessionError(`quar-face: facing is 'user' or 'environment', not '${facing}'.`);
        return FaceSession.create({
          ...options,
          THREE,
          renderer: scene.renderer,
          scene: scene.object3D,
          camera,
          stage: where,
          loop: 'page',
          ...(faces > 0 ? { faces } : {}),
          ...(delegate ? { delegate: delegate as 'auto' | 'gpu' | 'cpu' } : {}),
          ...(capture ? { capture: true } : {}),
          ...(facing ? { facing: facing as 'user' | 'environment' } : {}),
        });
      };
      make().then(
        (session) => {
          if (this.gone) {
            // Removed from the scene while it was being made.
            session.close().catch(() => undefined);
            return;
          }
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
      this.session.beforeDraw(this.time);
    },
    tock() {
      this.session?.afterDraw(this.time);
    },
    remove() {
      const session = this.session;
      this.gone = true;
      this.session = null;
      made.delete(this.el);
      waiting.delete(this.el);
      keepSceneSession(this.el, null);
      if (session) session.close().catch(() => undefined);
    },
  };

  const anchor: Definition<QuarFaceAnchor> = {
    schema: {
      // Which face: 0 the first.
      face: { type: 'int', default: 0 },
      // A point of the face (0 to 477), or -1 for the face's own origin.
      point: { type: 'int', default: -1 },
    },
    after: ['quar-face'],
    init() {
      this.on = null;
      this.as = '';
      this.el.object3D.visible = false;
    },
    tick() {
      const session = sessionOf(this.el);
      if (!session) return;
      const { face, point } = this.data;
      const as = `${face}:${point}`;
      if (this.on === session && this.as === as && session.attaches(this.el.object3D)) return;
      this.on?.detach(this.el.object3D);
      session.attach(this.el.object3D, { face, point: point >= 0 ? point : null });
      this.on = session;
      this.as = as;
    },
    remove() {
      this.on?.detach(this.el.object3D);
      this.on = null;
    },
  };

  const paint: Definition<QuarFacePaint> = {
    schema: {
      // The picture, laid out as MediaPipe's mean face's texture: a URL or a selector to an <img>, <canvas> or <video>.
      src: { type: 'map', default: '' },
      colour: { type: 'color', default: '#ffffff' },
      opacity: { type: 'number', default: 1 },
      // Lit by the scene's lights, or drawn as it is.
      lit: { type: 'boolean', default: false },
      // 'normal', or 'multiply' (the camera's picture of the face multiplied by the paint, as make-up darkens skin).
      blend: { type: 'string', default: 'normal' },
      closeEyes: { type: 'boolean', default: false },
      closeMouth: { type: 'boolean', default: false },
      // How far it stands out from the face, in metres.
      lift: { type: 'number', default: 0 },
      face: { type: 'int', default: 0 },
    },
    after: ['quar-face'],
    init() {
      this.mesh = null;
      this.texture = null;
    },
    update() {
      const { src, colour, opacity, lit, blend, closeEyes, closeMouth, lift } = this.data;
      if (!BLENDS.includes(blend)) console.warn(`quar-face-paint: blend is 'normal' or 'multiply', not '${blend}'; it is drawn as 'normal'.`);
      this.texture?.dispose();
      this.texture = null;
      if (src instanceof HTMLCanvasElement) this.texture = new THREE.CanvasTexture(src);
      else if (src instanceof HTMLVideoElement) this.texture = new THREE.VideoTexture(src);
      else if (src instanceof HTMLImageElement) {
        const texture = new THREE.Texture(src);
        if (src.complete) texture.needsUpdate = true;
        else src.addEventListener('load', () => (texture.needsUpdate = true), { once: true });
        this.texture = texture;
      } else if (typeof src === 'string' && src) this.texture = new THREE.TextureLoader().load(src);
      if (this.texture) this.texture.colorSpace = THREE.SRGBColorSpace;
      const multiply = blend === 'multiply';
      const settings = {
        color: new THREE.Color(colour),
        map: this.texture,
        transparent: multiply || opacity < 1 || Boolean(this.texture),
        opacity,
        depthWrite: !multiply,
        ...(multiply ? { blending: THREE.MultiplyBlending, premultipliedAlpha: true } : {}),
      };
      const material: Material = lit ? new THREE.MeshStandardMaterial({ ...settings, roughness: 0.6 }) : new THREE.MeshBasicMaterial(settings);
      if (this.mesh) {
        this.el.removeObject3D('quar-face-paint');
        (this.mesh.object.material as Material).dispose();
        this.mesh.dispose();
      }
      this.mesh = new FaceMesh(THREE, { material, closeEyes, closeMouth, lift });
      this.el.setObject3D('quar-face-paint', this.mesh.object);
    },
    tick() {
      const session = sessionOf(this.el);
      this.mesh?.update(session && session.running ? session.face(this.data.face) : null);
    },
    remove() {
      this.el.removeObject3D('quar-face-paint');
      if (this.mesh) {
        (this.mesh.object.material as Material).dispose();
        this.mesh.dispose();
      }
      this.texture?.dispose();
      this.mesh = null;
      this.texture = null;
    },
  };

  const occluder: Definition<QuarFaceOccluder> = {
    schema: {
      face: { type: 'int', default: 0 },
      // The rest of the head as well as the face: an ellipsoid the size of an average head.
      head: { type: 'boolean', default: true },
    },
    after: ['quar-face'],
    update() {
      if (this.occluder) {
        this.el.removeObject3D('quar-face-occluder');
        this.occluder.dispose();
      }
      this.occluder = new FaceOccluder(THREE, { head: this.data.head });
      this.el.setObject3D('quar-face-occluder', this.occluder.object);
    },
    tick() {
      const session = sessionOf(this.el);
      this.occluder?.update(session && session.running ? session.face(this.data.face) : null);
    },
    remove() {
      this.el.removeObject3D('quar-face-occluder');
      this.occluder?.dispose();
      this.occluder = null;
    },
  };

  aframe.registerComponent('quar-face', face);
  aframe.registerComponent('quar-face-anchor', anchor);
  aframe.registerComponent('quar-face-paint', paint);
  aframe.registerComponent('quar-face-occluder', occluder);
}
