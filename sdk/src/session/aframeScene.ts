/**
 * What the A-Frame components of the AR session and of the optional modules
 * (faces) share: what they need of A-Frame, and how a scene is readied for a
 * session that moves its camera and draws in its frame loop.
 */

import type * as ThreeModule from 'three';
import type { Object3D, PerspectiveCamera, Scene, WebGLRenderer } from 'three';

/** What the components need of A-Frame (the `AFRAME` the page has). */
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

/** A component's definition: A-Frame calls its methods with the component as `this`. */
export type Definition<C> = {
  schema?: Record<string, unknown>;
  sceneOnly?: boolean;
  after?: string[];
  init?(): void;
  update?(): void;
  tick?(time: number, delta: number): void;
  tock?(time: number, delta: number): void;
  remove?(): void;
} & ThisType<C>;

/**
 * Where a scene keeps its session (`quar-ar`'s or `quar-face`'s), for the
 * components of a module built into a file of its own (the hands), which
 * cannot reach the WeakMap of another file: a symbol from the browser's
 * registry is one and the same in every file.
 */
const SCENE_SESSION = Symbol.for('quar.session');

/** Note the scene's session (null when it is gone), before `quar-ready` is emitted. */
export function keepSceneSession(scene: Element, session: object | null): void {
  const holder = scene as unknown as Record<symbol, object | undefined>;
  if (session) holder[SCENE_SESSION] = session;
  else delete holder[SCENE_SESSION];
}

/** The scene's session, made by `quar-ar` or `quar-face`, once it is made; otherwise null (wait for `quar-ready`). */
export function sceneSessionOf(scene: Element): object | null {
  return (scene as unknown as Record<symbol, object | undefined>)[SCENE_SESSION] ?? null;
}

/** The scene's camera, standing at the origin unturned, with nothing but the session to move it. */
export function freeCamera(scene: AFrameScene): void {
  const entity = scene.camera?.el;
  if (!entity) return;
  // A-Frame's default camera looks round with the mouse, the keys and the
  // phone's own turning, and stands 1.6 m up; here the AR session moves the
  // camera's entity, from where the phone is, as A-Frame's own WebXR does
  // (its Three.js puts the browser's AR pose on the entity, not on the camera
  // in it), and the face session keeps it at the origin, where the camera
  // that took the picture is. The camera stands at the entity's origin.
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
export function quietAFrame(scene: AFrameScene): void {
  scene.setAttribute('xr-mode-ui', 'enabled: false');
  if (scene.hasAttribute('device-orientation-permission-ui')) scene.removeAttribute('device-orientation-permission-ui');
}

/** Once the scene has loaded and has a camera. */
export function sceneReady(scene: AFrameScene): Promise<void> {
  return new Promise((resolve) => {
    const withCamera = () => {
      if (scene.camera) resolve();
      else scene.addEventListener('cameraready', () => resolve(), { once: true });
    };
    if (scene.hasLoaded) withCamera();
    else scene.addEventListener('loaded', withCamera, { once: true });
  });
}
