/**
 * The sky in an A-Frame scene (tried with A-Frame 1.8), on the scene's AR
 * session (`quar-ar`, the back camera). Three components:
 *
 * - `quar-sky`, on `<a-scene>` beside `quar-ar`: looks for the sky in the
 *   session's camera.
 * - `quar-sky-layer`: draws a new sky where the real one is, from a picture
 *   (`src`, an equirectangular panorama, as `a-sky` takes) or from two
 *   colours (`top` and `horizon`), and darkens the rest of the picture by
 *   `dim` (0 to 1, in `dimColour`). Put it on an entity of its own.
 * - `quar-sky-mask`: draws its entity's meshes (and its children's) only
 *   where the sky is, so that what is far off shows behind roofs and trees.
 *
 * Register them once, before A-Frame starts the scene (from a module script,
 * before anything is awaited), after or before the session's own.
 *
 * @example
 * ```html
 * <a-scene embedded quar-ar quar-sky xr-mode-ui="enabled: false" device-orientation-permission-ui="enabled: false">
 *   <a-entity camera="far: 3000"></a-entity>
 *   <a-entity quar-sky-layer="top: #0b1030; horizon: #3b3f7a; dim: 0.4"></a-entity>
 *   <a-sphere quar-sky-mask position="0 300 -800" radius="60" color="#f4ecd8"></a-sphere>
 * </a-scene>
 * <script type="module">
 *   registerAFrame(AFRAME, { engine: loadEngine });
 *   registerSkyAFrame(AFRAME, { mediapipe, model });
 * </script>
 * ```
 */

import type { Material, Mesh, Object3D, Texture } from 'three';
import { sceneSessionOf, type AFrameEntity, type AFrameLike, type AFrameScene, type Definition } from '../../session/aframeScene';
import { ARSessionError } from '../../session/errors';
import { SkyLayer, SkyMask } from './shader';
import { Sky } from './Sky';
import type { SkyCamera, SkyOptions } from './types';

/** The sky's options, for every scene with `quar-sky`: where MediaPipe and the model are hosted, at least. */
export type AFrameSkyOptions = Omit<SkyOptions, 'session'>;

/** The components' names. */
export const SKY_AFRAME_COMPONENTS = ['quar-sky', 'quar-sky-layer', 'quar-sky-mask'] as const;

interface Made {
  sky: Sky;
  mask: SkyMask;
}

interface Waiting {
  promise: Promise<Sky>;
  resolve(sky: Sky): void;
  reject(err: unknown): void;
}

const made = new WeakMap<Element, Made>();
const waiting = new WeakMap<Element, Waiting>();

function waitingFor(scene: Element): Waiting {
  let entry = waiting.get(scene);
  if (!entry) {
    let resolve: (sky: Sky) => void = () => undefined;
    let reject: (err: unknown) => void = () => undefined;
    const promise = new Promise<Sky>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    promise.catch(() => undefined);
    entry = { promise, resolve, reject };
    waiting.set(scene, entry);
  }
  return entry;
}

/** The sky of a scene with `quar-sky`, once its session is made. */
export function aframeSky(scene: Element): Promise<Sky> {
  const found = made.get(scene);
  return found ? Promise.resolve(found.sky) : waitingFor(scene).promise;
}

/** The mask of a scene's sky, for materials of the page's own (`SkyMask.apply`, or its uniforms and GLSL). */
export function aframeSkyMask(scene: Element): Promise<SkyMask> {
  const found = made.get(scene);
  if (found) return Promise.resolve(found.mask);
  return waitingFor(scene).promise.then(() => {
    const now = made.get(scene);
    if (!now) throw new ARSessionError('The scene\'s sky was let go before its mask was asked for.');
    return now.mask;
  });
}

function madeFor(el: AFrameEntity): Made | null {
  const scene = el.sceneEl;
  return scene ? made.get(scene) ?? null : null;
}

interface QuarSky {
  el: AFrameScene;
  data: { delegate: string; smoothing: number };
  made: Made | null;
  stopWaiting: (() => void) | null;
}

interface QuarSkyLayer {
  el: AFrameEntity;
  data: { src: unknown; top: string; horizon: string; turn: number; opacity: number; dim: number; dimColour: string };
  layer: SkyLayer | null;
  on: SkyMask | null;
  texture: Texture | null;
}

interface QuarSkyMask {
  el: AFrameEntity;
  on: SkyMask | null;
  masked: WeakSet<Material>;
  seen: number;
}

const DELEGATES: readonly string[] = ['auto', 'gpu', 'cpu'];

/** A colour as GLSL, from what an attribute gives (#rgb, #rrggbb or a name Three.js knows). */
function colourGlsl(THREE: AFrameLike['THREE'], value: string): string {
  const colour = new THREE.Color();
  try {
    colour.setStyle(value, THREE.NoColorSpace);
  } catch {
    colour.set(0, 0, 0);
  }
  return `vec3(${colour.r.toFixed(4)}, ${colour.g.toFixed(4)}, ${colour.b.toFixed(4)})`;
}

/** An image an attribute names: an element, or a selector of one. */
function imageOf(value: unknown): HTMLImageElement | HTMLCanvasElement | HTMLVideoElement | null {
  let found: unknown = value;
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return null;
    found = text.startsWith('#') ? document.querySelector(text) : null;
    if (!found) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = text;
      found = img;
    }
  }
  if (found instanceof HTMLImageElement || found instanceof HTMLCanvasElement || found instanceof HTMLVideoElement) return found;
  return null;
}

/**
 * Register the components with A-Frame (`AFRAME`), with the sky's options for
 * every scene that has `quar-sky` (its own attributes `delegate` and
 * `smoothing` come first). Call it once, before A-Frame starts the scene; a
 * second call changes nothing.
 */
export function registerSkyAFrame(aframe: AFrameLike, options: AFrameSkyOptions): void {
  if (aframe.components['quar-sky']) return;
  const { THREE } = aframe;

  const scene: Definition<QuarSky> = {
    schema: {
      delegate: { type: 'string', default: '' },
      smoothing: { type: 'number', default: -1 },
    },
    sceneOnly: true,
    init() {
      this.made = null;
      this.stopWaiting = null;
      const el = this.el;
      const entry = waitingFor(el);
      const failed = (err: unknown) => {
        entry.reject(err);
        el.emit('quar-error', { error: err }, false);
        console.error(err);
      };
      if (!el.hasAttribute('quar-ar')) {
        failed(new ARSessionError('quar-sky looks for the sky in the camera of the scene\'s AR session: give the scene quar-ar as well.'));
        return;
      }
      const { delegate, smoothing } = this.data;
      if (delegate && !DELEGATES.includes(delegate)) {
        failed(new ARSessionError(`quar-sky: delegate is 'auto', 'gpu' or 'cpu', not '${delegate}'.`));
        return;
      }
      const begin = (session: SkyCamera) => {
        Sky.create({
          ...options,
          session,
          ...(delegate ? { delegate: delegate as 'auto' | 'gpu' | 'cpu' } : {}),
          ...(smoothing >= 0 ? { smoothing } : {}),
        }).then((sky) => {
          if (waiting.get(el) !== entry) {
            // Removed while it was being made.
            sky.close();
            return;
          }
          const both = { sky, mask: new SkyMask(THREE, sky) };
          this.made = both;
          made.set(el, both);
          entry.resolve(sky);
          el.emit('quar-sky-ready', { sky, mask: both.mask }, false);
        }, failed);
      };
      const session = sceneSessionOf(el) as SkyCamera | null;
      if (session) {
        begin(session);
        return;
      }
      const ready = (event: Event) => {
        const detail = (event as CustomEvent<{ session?: SkyCamera }>).detail;
        if (!detail?.session) return;
        el.removeEventListener('quar-ready', ready);
        this.stopWaiting = null;
        begin(detail.session);
      };
      el.addEventListener('quar-ready', ready);
      this.stopWaiting = () => el.removeEventListener('quar-ready', ready);
    },
    remove() {
      this.stopWaiting?.();
      this.stopWaiting = null;
      this.made?.mask.dispose();
      this.made?.sky.close();
      this.made = null;
      made.delete(this.el);
      waiting.delete(this.el);
    },
  };

  const layer: Definition<QuarSkyLayer> = {
    schema: {
      // An equirectangular panorama: an <img> by selector, or an address.
      src: { default: '' },
      top: { type: 'string', default: '#0d1b4b' },
      horizon: { type: 'string', default: '#5a6fb0' },
      // Degrees: turns the panorama about the up axis.
      turn: { type: 'number', default: 0 },
      opacity: { type: 'number', default: 1 },
      dim: { type: 'number', default: 0 },
      dimColour: { type: 'string', default: '#000000' },
    },
    init() {
      this.layer = null;
      this.on = null;
      this.texture = null;
    },
    update() {
      // Made afresh at the next tick, as the attributes now say.
      this.on = null;
    },
    tick() {
      const found = madeFor(this.el);
      if (!found || this.on === found.mask) return;
      this.on = found.mask;
      if (this.layer) {
        this.el.removeObject3D('quar-sky-layer');
        this.layer.dispose();
        this.layer = null;
      }
      this.texture?.dispose();
      this.texture = null;
      const { src, top, horizon, turn, opacity, dim, dimColour } = this.data;
      const picture = imageOf(src);
      const uniforms: Record<string, { value: unknown }> = {};
      let sky: string;
      if (picture) {
        const texture = picture instanceof HTMLVideoElement ? new THREE.VideoTexture(picture) : new THREE.Texture(picture);
        // Read as it is shown: the layer's colours go out unconverted.
        texture.colorSpace = THREE.NoColorSpace;
        texture.wrapS = THREE.RepeatWrapping;
        texture.minFilter = THREE.LinearFilter;
        texture.generateMipmaps = false;
        const ready = () => (texture.needsUpdate = true);
        if (picture instanceof HTMLImageElement && !picture.complete) picture.addEventListener('load', ready, { once: true });
        else ready();
        this.texture = texture;
        uniforms.quarSkyPicture = { value: texture };
        sky = /* glsl */ `
          uniform sampler2D quarSkyPicture;
          vec4 skyColour(vec3 d) {
            float lon = atan(d.x, -d.z) + ${((turn * Math.PI) / 180).toFixed(5)};
            vec2 uv = vec2(lon / 6.2831853 + 0.5, 0.5 + asin(clamp(d.y, -1.0, 1.0)) / 3.1415927);
            return vec4(texture2D(quarSkyPicture, uv).rgb, 1.0) * ${Math.max(0, Math.min(1, opacity)).toFixed(4)};
          }`;
      } else {
        sky = /* glsl */ `
          vec4 skyColour(vec3 d) {
            float up = clamp(d.y, 0.0, 1.0);
            return vec4(mix(${colourGlsl(THREE, horizon)}, ${colourGlsl(THREE, top)}, sqrt(up)), 1.0) * ${Math.max(0, Math.min(1, opacity)).toFixed(4)};
          }`;
      }
      const ground =
        dim > 0
          ? /* glsl */ `
          vec4 groundColour(vec3 d, float ground) {
            return vec4(${colourGlsl(THREE, dimColour)}, 1.0) * ${Math.max(0, Math.min(1, dim)).toFixed(4)};
          }`
          : '';
      this.layer = new SkyLayer(THREE, found.mask, { fragment: sky + ground, uniforms });
      this.el.setObject3D('quar-sky-layer', this.layer.object);
    },
    remove() {
      this.el.removeObject3D('quar-sky-layer');
      this.layer?.dispose();
      this.layer = null;
      this.texture?.dispose();
      this.texture = null;
      this.on = null;
    },
  };

  const masked: Definition<QuarSkyMask> = {
    init() {
      this.on = null;
      this.masked = new WeakSet();
      this.seen = -1;
    },
    tick() {
      const found = madeFor(this.el);
      if (!found) return;
      if (this.on !== found.mask) {
        this.on = found.mask;
        this.masked = new WeakSet();
      }
      // Every mesh under the entity, models loaded later included.
      let count = 0;
      this.el.object3D.traverse((object: Object3D) => {
        const mesh = object as Mesh;
        if (!mesh.isMesh) return;
        for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          count += 1;
          if (this.masked.has(material)) continue;
          this.masked.add(material);
          try {
            found.mask.apply(material);
          } catch (err) {
            console.warn(`quar-sky-mask: ${err instanceof Error ? err.message : String(err)}`);
          }
        }
      });
      this.seen = count;
    },
  };

  aframe.registerComponent('quar-sky', scene);
  aframe.registerComponent('quar-sky-layer', layer);
  aframe.registerComponent('quar-sky-mask', masked);
}
