/**
 * The sky handed to Three.js: a mask any material can be drawn through, and
 * a layer that draws a new sky where the real one is. Made with the page's
 * own copy of Three.js; the module imports none.
 *
 * The mask is two textures and a few uniforms (`SkyMask`): the last look,
 * steadied, with how it was taken (so that a direction in the world is
 * looked up where that look saw it, exactly where the camera's picture shows
 * it), and the map of where the sky has been seen all round, for directions
 * outside that look (and where it was not seen lately, what was seen beside
 * it at the same height says: `SkyMap.pack`). `SKY_GLSL` holds the
 * functions that read them: `quarSkyAt(direction)` is how much a direction
 * in the world is sky, 0 to 1.
 *
 * `SkyLayer` is drawn before anything else, all over the view: where the sky
 * is, the page's new sky; elsewhere, what the page lays over the rest of the
 * picture (a dark blue for night, say), or nothing. Things far off are given
 * the mask (`SkyMask.apply`) so that they show only where the sky is, behind
 * roofs and trees.
 */

import type * as ThreeModule from 'three';
import type { DataTexture, Material, Matrix3, Mesh, ShaderMaterial, Vector2, Vector4 } from 'three';
import { ARSessionError } from '../../session/errors';
import { MAP_HEIGHT, MAP_WIDTH } from './map';
import { MODEL_LONG } from './picture';
import type { Sky } from './Sky';

type Three = typeof ThreeModule;

/** The view's texture: room for the model's picture either way round. */
const VIEW_SIZE = MODEL_LONG;

/**
 * GLSL for reading the sky (the uniforms of `SkyMask.uniforms`):
 * `quarSkyMasks(direction)` gives, for a direction in the world (any
 * length), how much it is sky (x) and ground (y), each 0 to 1, and how much
 * of it the last look saw (z); `quarSkyAt(direction)` the first alone.
 */
export const SKY_GLSL = /* glsl */ `
uniform sampler2D quarSkyView;
uniform sampler2D quarSkyMap;
uniform mat3 quarSkyCamera;
uniform vec4 quarSkyLens;
uniform mat3 quarSkyToView;
uniform vec2 quarSkyViewSize;
uniform float quarSkyFresh;
uniform vec2 quarSkyEdges;

vec3 quarSkyMasks(vec3 direction) {
  vec3 seen = vec3(0.0);
  // Where the last look saw this direction: in the camera's axes, then its
  // frame's pixels, then the model's.
  vec3 c = quarSkyCamera * direction;
  if (quarSkyFresh > 0.5 && c.z < -1e-5) {
    vec2 frame = vec2(quarSkyLens.z + quarSkyLens.x * c.x / -c.z, quarSkyLens.w - quarSkyLens.y * c.y / -c.z);
    vec2 px = (quarSkyToView * vec3(frame, 1.0)).xy;
    vec2 inside = min(px, quarSkyViewSize - px);
    float within = clamp(min(inside.x, inside.y) / 3.0, 0.0, 1.0);
    if (within > 0.0) seen = vec3(texture2D(quarSkyView, px / ${VIEW_SIZE.toFixed(1)}).rg, within);
  }
  // Elsewhere, the map: where the sky was seen lately, or is guessed from
  // what was seen beside it (its second byte says how far it is trusted).
  float lon = atan(direction.x, -direction.z);
  float lat = asin(clamp(direction.y / max(length(direction), 1e-6), -1.0, 1.0));
  vec2 kept = texture2D(quarSkyMap, vec2(lon / 6.2831853 + 0.5, 0.5 - lat / 3.1415927)).rg;
  float remembered = kept.r * smoothstep(0.15, 0.45, kept.g);
  float sky = mix(remembered, seen.x, seen.z);
  float ground = seen.y * seen.z;
  return vec3(smoothstep(quarSkyEdges.x, quarSkyEdges.y, sky), smoothstep(quarSkyEdges.x, quarSkyEdges.y, ground), seen.z);
}

float quarSkyAt(vec3 direction) {
  return quarSkyMasks(direction).x;
}
`;

/** Where a mesh's point is in the world, for the mask (after Three.js's `project_vertex`). */
const WORLD_VERTEX = /* glsl */ `
  vec4 quarSkyPoint = vec4(transformed, 1.0);
  #ifdef USE_BATCHING
    quarSkyPoint = batchingMatrix * quarSkyPoint;
  #endif
  #ifdef USE_INSTANCING
    quarSkyPoint = instanceMatrix * quarSkyPoint;
  #endif
  vQuarSkyWorld = (modelMatrix * quarSkyPoint).xyz;
`;

/** The uniforms `SKY_GLSL` reads. */
export interface SkyUniforms {
  quarSkyView: { value: DataTexture };
  quarSkyMap: { value: DataTexture };
  quarSkyCamera: { value: Matrix3 };
  quarSkyLens: { value: Vector4 };
  quarSkyToView: { value: Matrix3 };
  quarSkyViewSize: { value: Vector2 };
  quarSkyFresh: { value: number };
  quarSkyEdges: { value: Vector2 };
  [name: string]: { value: unknown };
}

/** How the mask passes from what is not sky to what is. */
export interface SkyMaskOptions {
  /**
   * The model's likelihood of sky below which nothing of the new sky shows,
   * and above which all of it does ([0.35, 0.65] unless given): closer
   * together, harder edges; further apart, softer ones.
   */
  edges?: readonly [number, number];
}

/**
 * The sky as textures and uniforms for Three.js, kept up to date with every
 * look. One mask serves every material drawn through it.
 */
export class SkyMask {
  /** The uniforms `SKY_GLSL` reads: add them to a `ShaderMaterial`'s own. */
  readonly uniforms: SkyUniforms;
  /** The GLSL that reads them (`SKY_GLSL`). */
  readonly glsl = SKY_GLSL;

  private readonly viewData = new Uint8Array(VIEW_SIZE * VIEW_SIZE * 2);
  private readonly mapData = new Uint8Array(MAP_WIDTH * MAP_HEIGHT * 2);
  private viewVersion = -1;
  /** The materials drawn through it already. */
  private readonly masked = new WeakSet<Material>();
  private mapVersion = -1;
  private shape = '';
  private readonly stop: () => void;

  constructor(
    private readonly THREE: Three,
    private readonly sky: Sky,
    options: SkyMaskOptions = {}
  ) {
    const view = new THREE.DataTexture(this.viewData, VIEW_SIZE, VIEW_SIZE, THREE.RGFormat, THREE.UnsignedByteType);
    const map = new THREE.DataTexture(this.mapData, MAP_WIDTH, MAP_HEIGHT, THREE.RGFormat, THREE.UnsignedByteType);
    for (const texture of [view, map]) {
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.generateMipmaps = false;
      texture.needsUpdate = true;
    }
    // Round the world, and round again.
    map.wrapS = THREE.RepeatWrapping;
    const [low, high] = options.edges ?? [0.35, 0.65];
    this.uniforms = {
      quarSkyView: { value: view },
      quarSkyMap: { value: map },
      quarSkyCamera: { value: new THREE.Matrix3() },
      quarSkyLens: { value: new THREE.Vector4(1, 1, 0, 0) },
      quarSkyToView: { value: new THREE.Matrix3() },
      quarSkyViewSize: { value: new THREE.Vector2(1, 1) },
      quarSkyFresh: { value: 0 },
      quarSkyEdges: { value: new THREE.Vector2(low, Math.max(high, low + 1e-3)) },
    };
    this.stop = sky.onFrame(() => this.update());
    this.update();
  }

  /** Bring the textures and uniforms up to date with the sky's last look (done with every frame the sky is told of). */
  update(): void {
    const { view, map } = this.sky;
    const u = this.uniforms;
    if (view.version !== this.viewVersion) {
      this.viewVersion = view.version;
      const framing = view.framing;
      u.quarSkyFresh.value = framing ? 1 : 0;
      if (framing) {
        const { modelWidth: w, modelHeight: h } = framing;
        const shape = `${w}x${h}`;
        if (shape !== this.shape) {
          this.viewData.fill(0);
          this.shape = shape;
        }
        const data = this.viewData;
        for (let j = 0; j < h; j += 1) {
          for (let i = 0; i < w; i += 1) {
            const k = j * w + i;
            const b = (j * VIEW_SIZE + i) * 2;
            data[b] = Math.round(Math.max(0, Math.min(1, view.sky[k])) * 255);
            data[b + 1] = Math.round(Math.max(0, Math.min(1, view.ground[k])) * 255);
          }
        }
        u.quarSkyView.value.needsUpdate = true;
        const r = framing.rotation;
        // From the world to the camera's axes: the rotation transposed.
        u.quarSkyCamera.value.set(r[0], r[3], r[6], r[1], r[4], r[7], r[2], r[5], r[8]);
        u.quarSkyLens.value.set(framing.fx, framing.fy, framing.cx, framing.cy);
        const [a, b, c, d, e, f] = framing.toModel;
        u.quarSkyToView.value.set(a, c, e, b, d, f, 0, 0, 1);
        u.quarSkyViewSize.value.set(w, h);
      }
    }
    if (map.version !== this.mapVersion) {
      this.mapVersion = map.version;
      map.pack(this.mapData);
      u.quarSkyMap.value.needsUpdate = true;
    }
  }

  /**
   * Draw a material only where the sky is: its alpha is multiplied by how
   * much the direction from the camera to each of its points is sky, so that
   * what it covers shows behind roofs and trees. For Three.js's own materials
   * (a `ShaderMaterial` includes `SKY_GLSL` and multiplies by `quarSkyAt`
   * itself). The material is made transparent.
   */
  apply(material: Material): void {
    if ((material as ShaderMaterial).isShaderMaterial) {
      throw new ARSessionError('A ShaderMaterial is drawn through the sky by including the mask\'s GLSL (SKY_GLSL) and its uniforms, and multiplying by quarSkyAt(direction).');
    }
    // Once is enough, however many meshes share it: a second time would put
    // the same GLSL in again, and it would no longer compile.
    if (this.masked.has(material)) return;
    this.masked.add(material);
    const uniforms = this.uniforms;
    const before = material.onBeforeCompile;
    const key = material.customProgramCacheKey;
    material.onBeforeCompile = function (shader, renderer) {
      before.call(this, shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('void main() {', 'varying vec3 vQuarSkyWorld;\nvoid main() {')
        .replace('#include <project_vertex>', `#include <project_vertex>\n${WORLD_VERTEX}`);
      const masked = '  gl_FragColor.a *= quarSkyAt(normalize(vQuarSkyWorld - cameraPosition));\n';
      let fragment = shader.fragmentShader.replace('void main() {', `varying vec3 vQuarSkyWorld;\n${SKY_GLSL}\nvoid main() {`);
      if (fragment.includes('#include <premultiplied_alpha_fragment>')) {
        fragment = fragment.replace('#include <premultiplied_alpha_fragment>', `${masked}#include <premultiplied_alpha_fragment>`);
      } else if (fragment.includes('#include <dithering_fragment>')) {
        fragment = fragment.replace('#include <dithering_fragment>', `${masked}#include <dithering_fragment>`);
      } else {
        fragment = fragment.replace(/\}\s*$/, `${masked}}`);
      }
      shader.fragmentShader = fragment;
    };
    material.customProgramCacheKey = function () {
      return `quar-sky:${key.call(this)}`;
    };
    material.transparent = true;
    material.needsUpdate = true;
  }

  /** Stop following the sky, and let the textures go. */
  dispose(): void {
    this.stop();
    this.uniforms.quarSkyView.value.dispose();
    this.uniforms.quarSkyMap.value.dispose();
  }
}

/** What a `SkyLayer` draws. */
export interface SkyLayerOptions {
  /**
   * GLSL defining `vec4 skyColour(vec3 direction)`: the colour of the new
   * sky in a direction of the world (of unit length), premultiplied by its
   * alpha (an alpha below 1 lets the real sky show through); and, if the
   * layer lays anything over the rest of the picture,
   * `vec4 groundColour(vec3 direction, float ground)`, premultiplied too,
   * with how much that direction is ground (0 to 1). Colours are written as
   * they are shown, without tone mapping or conversion: the camera's picture
   * under them is shown as it is. Each is worked out only where it shows:
   * `skyColour` where the mask finds some sky, `groundColour` where it
   * finds something else.
   */
  fragment: string;
  /** Uniforms the fragment reads (a time, a picture), beside the mask's. */
  uniforms?: Record<string, { value: unknown }>;
}

/**
 * A new sky, drawn all over the view before anything else: the page's sky
 * where the real sky is, and what it lays over the rest of the picture
 * elsewhere. It goes in the scene like anything else (`object`); it keeps
 * itself round the camera.
 */
export class SkyLayer {
  readonly object: Mesh;
  readonly material: ShaderMaterial;

  constructor(THREE: Three, mask: SkyMask, options: SkyLayerOptions) {
    if (!options || typeof options.fragment !== 'string' || !/\bskyColour\s*\(/.test(options.fragment)) {
      throw new ARSessionError('A sky layer needs GLSL that defines vec4 skyColour(vec3 direction).');
    }
    const ground = /\bgroundColour\s*\(/.test(options.fragment);
    this.material = new THREE.ShaderMaterial({
      uniforms: { ...mask.uniforms, ...(options.uniforms ?? {}) },
      vertexShader: /* glsl */ `
        varying vec3 vQuarSkyWorld;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vQuarSkyWorld = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vQuarSkyWorld;
        ${SKY_GLSL}
        ${options.fragment}
        ${ground ? '' : 'vec4 groundColour(vec3 direction, float ground) { return vec4(0.0); }'}
        void main() {
          vec3 direction = normalize(vQuarSkyWorld - cameraPosition);
          vec3 masks = quarSkyMasks(direction);
          // Each colour is worked out only where it shows.
          vec4 under = masks.x < 0.999 ? groundColour(direction, masks.y) : vec4(0.0);
          vec4 over = masks.x > 0.001 ? skyColour(direction) : vec4(0.0);
          gl_FragColor = mix(under, over, masks.x);
        }
      `,
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
      // Drawn first, among the opaque, with its colours premultiplied: what
      // is drawn after it lies over it.
      transparent: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      toneMapped: false,
    });
    const object = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), this.material);
    object.name = 'quar-sky-layer';
    object.frustumCulled = false;
    object.renderOrder = -1e6;
    object.onBeforeRender = (_renderer, _scene, camera) => {
      // Round the camera, between its near and far planes.
      object.position.setFromMatrixPosition(camera.matrixWorld);
      const lens = camera as { near?: number; far?: number };
      const near = typeof lens.near === 'number' ? lens.near : 0.1;
      const far = typeof lens.far === 'number' ? lens.far : 1000;
      object.scale.setScalar((near + far) / 2);
      object.updateMatrixWorld();
    };
    this.object = object;
  }

  dispose(): void {
    this.object.geometry.dispose();
    this.material.dispose();
  }
}
