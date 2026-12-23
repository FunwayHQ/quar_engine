/**
 * A model of a shoe put on over the shoe on a foot, and the leg that hides
 * part of it. Made with the page's own copy of Three.js; the module imports
 * none.
 *
 * Where the trousers or the leg lie over the shoe in the camera's picture,
 * the model is taken out of the page's canvas again, softly along the edge,
 * so that the picture under the canvas shows there: the real leg, to the
 * fold. That asks for a canvas that is transparent over the camera's picture,
 * as the session makes it.
 */

import type * as ThreeModule from 'three';
import type { BufferAttribute, BufferGeometry, DataTexture, Group, Material, Mesh, Quaternion, Side, Vector3, Vector4 } from 'three';
import type { Shoes } from './Shoes';
import type { Shoe, ShoeLeg, ShoeSide } from './types';

type Three = typeof ThreeModule;

/**
 * How the leg goes with the shoe: 'over' it, as trousers fall and as any leg
 * hides a low shoe, or 'inside', down into its opening: the shaft of a boot
 * then goes round the trousers, and the leg hides only what lies behind it
 * where it comes out.
 */
export type LegWay = 'over' | 'inside';

/** Where the leg comes out of a model, in its units. */
export interface ShoeOpening {
  /** How high its rim is above the ground. */
  high: number;
  /** How wide it is across. */
  wide: number;
  /** Its back and its front along the model. */
  back: number;
  front: number;
}

export interface WornShoeOptions {
  /** The model's own width, height and length, in its units. It stands on its sole at the origin, its middle over it, its toe along +Z. */
  size: readonly [number, number, number];
  /** How much larger than the shoe underneath it is drawn, so as to cover it (1.08 unless given). What it is longer lies mostly ahead of the toe, where the shoe underneath shows first. */
  cover?: number;
  /** The leg: 'over' the shoe unless given, or null for none. */
  leg?: LegWay | null;
  /** Where the leg comes out of the model, for a leg 'inside' (an ankle boot's opening unless given). */
  opening?: ShoeOpening;
}

/** An ankle boot's opening, in lengths of the shoe. */
const BOOT: ShoeOpening = { high: 0.54, wide: 0.235, back: -0.485, front: -0.11 };
/** The leg in it fills so much of the opening, and is so much wider further up, to each side and along the shoe, at a shoe's length above it (in lengths of the shoe). */
const FILLS = 0.95;
const WIDER = [0.09, 0.06] as const;
/** The leg is taken to go up so much of the way to the camera's height at the most, so that the camera is never in it, and so far, in lengths of the shoe. */
const TO_EYE = 0.6;
const LONG = 1.4;
/** The rings the leg is made of, as shares of its height above the opening (the first lies down in the shoe, narrow enough for any ankle), and the points round each. */
const RINGS = [-1, 0, 0.06, 0.14, 0.25, 0.4, 0.6, 0.8, 1] as const;
const ROUND = 28;
/** How much of what a model is longer than the shoe underneath lies at the toe: trousers mostly hide the heel. */
const AHEAD = 0.85;
/** A model is stretched in width by no more than this against its length. */
const WIDEST = 1.24;
/** The mask goes on this much past its edges, as a share of its size, as it is there: the phone turns a little between looks. */
const BEYOND = 0.25;
/** The mask's texture, in pixels: larger than any part of a picture in which a leg is looked for. */
const TEXTURE = 128;

const legGlsl = `uniform sampler2D mask; uniform vec2 part; varying vec3 at; varying vec2 ahead;
float legAt(vec2 p) { return texture2D(mask, clamp(p, vec2(0.5 / ${TEXTURE.toFixed(1)}), part - 0.5 / ${TEXTURE.toFixed(1)})).r; }`;
/** What is left of the canvas where the leg is. */
const TAKE = `${legGlsl}
void main() {
  vec2 p = at.xy / at.z;
  float leg = legAt(p);
  // A little shade where the cloth lies on the shoe.
  float near = 0.0;
  for (int i = 0; i < 8; i++) {
    float turn = float(i) * 0.7854;
    near += legAt(p + vec2(cos(turn), sin(turn)) * 0.03);
  }
  // Nothing of a leg inside hides what is seen ahead of the opening.
  float front = smoothstep(0.0, 1.0, ahead.x / ahead.y);
  float left = 1.0 - smoothstep(0.3, 0.7, leg) * (1.0 - front);
  gl_FragColor = vec4(vec3(left * (1.0 - 0.4 * (1.0 - front) * smoothstep(0.0, 1.0, near / 8.0))), left);
}`;
/** The mask on its own rectangle, and a little past it. */
const OVER = `uniform vec2 part; varying vec3 at; varying vec2 ahead;
void main() { ahead = vec2(-1.0, 1.0); at = vec3((uv * ${(1 + 2 * BEYOND).toFixed(2)} - ${BEYOND.toFixed(2)}) * part, 1.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
/** The leg as it comes out of the shoe: a ring's place round it (x, z) and up it (y). The mask is seen through it from the camera. */
const INSIDE = `uniform vec2 part; uniform vec4 open; uniform vec3 wider, way, corner, right, up; varying vec3 at; varying vec2 ahead;
void main() {
  // No higher than most of the way to the camera: that is never in it.
  vec3 eye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz - vec3(0.0, open.yz);
  float top = clamp(eye.y * ${TO_EYE.toFixed(2)}, 0.05 * wider.z, ${LONG.toFixed(2)} * wider.z);
  float h = position.y < 0.0 ? -0.35 * open.y : position.y * top;
  vec3 p = vec3(0.0, open.y + h, open.z) + vec3(way.x, 0.0, way.z) / way.y * max(h, 0.0);
  p.xz += position.xz * (h < 0.0 ? 0.6 * open.xw : open.xw + wider.xy * h);
  // How far ahead of the opening's front the line of sight passes, at the height of the rim: as shares of the edge's softness.
  float down = eye.y - (p.y - open.y);
  ahead = eye.y > 0.0 ? vec2((eye.z - open.w) * down + (p.z - open.z - eye.z) * eye.y, down * wider.z * 0.02) : vec2(-1.0, 1.0);
  vec4 seen = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * seen;
  vec3 c = (modelViewMatrix * vec4(corner, 1.0)).xyz;
  vec3 a = mat3(modelViewMatrix) * right;
  vec3 b = mat3(modelViewMatrix) * up;
  vec3 n = cross(a, b);
  float away = dot(seen.xyz, n);
  vec2 on = vec2(dot(c, n) * dot(seen.xyz, a) - dot(c, a) * away, dot(c, n) * dot(seen.xyz, b) - dot(c, b) * away) / vec2(dot(a, a), dot(b, b));
  at = vec3(on * part, away);
}`;

/** Rings one above another, closed at the top. */
function legRings(THREE: Three): BufferGeometry {
  const points: number[] = [];
  const index: number[] = [];
  RINGS.forEach((y, ring) => {
    for (let k = 0; k < ROUND; k += 1) {
      const a = (k / ROUND) * Math.PI * 2;
      points.push(Math.sin(a), y, Math.cos(a));
      if (!ring) continue;
      const [i, j] = [ring * ROUND + k, ring * ROUND + ((k + 1) % ROUND)];
      index.push(i - ROUND, j - ROUND, i, i, j - ROUND, j);
    }
  });
  const last = (RINGS.length - 1) * ROUND;
  points.push(0, 1, 0);
  for (let k = 0; k < ROUND; k += 1) index.push(last + k, last + ((k + 1) % ROUND), last + ROUND);
  const rings = new THREE.BufferGeometry();
  rings.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  rings.setIndex(index);
  return rings;
}

export class WornShoe {
  /** Add this to the scene (never to a group that is moved), and the model to it. */
  readonly object: Group;
  private readonly stop: () => void;
  private readonly toe: Vector3;
  private ahead = 0;
  private readonly to: { position: Vector3; rotation: Quaternion; scale: Vector3 };
  private readonly size: readonly [number, number, number];
  private readonly cover: number;
  private readonly over: Mesh;
  private readonly inside: Mesh;
  private readonly through: Record<'open' | 'wider' | 'way' | 'corner' | 'right' | 'up', { value: Vector3 | Vector4 }>;
  private readonly mask: { texture: DataTexture; data: Uint8Array; part: { value: { set(x: number, y: number): unknown } } };
  private way: LegWay | null;
  private leg: ShoeLeg | null = null;
  private last = -Infinity;

  constructor(THREE: Three, private readonly shoes: Shoes, private readonly side: ShoeSide, options: WornShoeOptions) {
    this.size = options.size;
    this.cover = options.cover ?? 1.08;
    this.way = options.leg === undefined ? 'over' : options.leg;
    this.object = new THREE.Group();
    this.object.name = `quar-shoe-${side}`;
    this.object.visible = false;
    this.to = { position: new THREE.Vector3(), rotation: new THREE.Quaternion(), scale: new THREE.Vector3(1, 1, 1) };

    this.toe = new THREE.Vector3();

    const data = new Uint8Array(TEXTURE * TEXTURE);
    const texture = new THREE.DataTexture(data, TEXTURE, TEXTURE, THREE.RedFormat, THREE.UnsignedByteType);
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    const part = { value: new THREE.Vector2(1, 1) };
    this.mask = { texture, data, part };
    // Nothing of its own is drawn: what is in the canvas already is multiplied down, its colour and its alpha.
    const take = (vertexShader: string, more: { uniforms?: Record<string, { value: unknown }>; depthTest: boolean; side: Side }) => new THREE.ShaderMaterial({
      ...more,
      uniforms: { mask: { value: texture }, part, ...more.uniforms },
      vertexShader,
      fragmentShader: TAKE,
      blending: THREE.CustomBlending,
      blendSrc: THREE.ZeroFactor,
      blendDst: THREE.SrcColorFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.SrcAlphaFactor,
      transparent: true,
      depthWrite: false,
    });
    this.over = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), take(OVER, { depthTest: false, side: THREE.DoubleSide }));
    this.over.name = 'quar-leg-over';

    // The leg as it comes out of the shoe, up the way it was seen to go. Of what lies behind it in the canvas, that
    // is taken out where the picture shows the leg; the front of the shaft lies before it, and stays.
    this.through = {
      open: { value: new THREE.Vector4() },
      wider: { value: new THREE.Vector3() },
      way: { value: new THREE.Vector3(0, 1, 0) },
      corner: { value: new THREE.Vector3() },
      right: { value: new THREE.Vector3(1, 0, 0) },
      up: { value: new THREE.Vector3(0, 1, 0) },
    };
    this.inside = new THREE.Mesh(legRings(THREE), take(INSIDE, { uniforms: { ...this.through }, depthTest: true, side: THREE.FrontSide }));
    this.inside.name = 'quar-leg-inside';
    for (const mesh of [this.over, this.inside]) {
      mesh.renderOrder = 900;
      mesh.frustumCulled = false;
      mesh.visible = false;
    }
    this.opening = options.opening ?? null;
    this.object.add(this.over, this.inside);
    this.legWay = this.way;
    this.stop = shoes.onFrame(({ time }) => this.follow(this.side === 'left' ? shoes.left : shoes.right, time));
  }

  /** How the leg goes with the shoe. */
  get legWay(): LegWay | null {
    return this.way;
  }

  set legWay(way: LegWay | null) {
    this.way = way;
    this.show();
  }

  /** Where the leg comes out of the model, in its units, for a leg 'inside'; null for an ankle boot's. */
  set opening(opening: ShoeOpening | null) {
    const long = this.size[2];
    const { high, wide, back, front } = opening ?? { high: BOOT.high * long, wide: BOOT.wide * long, back: BOOT.back * long, front: BOOT.front * long };
    (this.through.open.value as Vector4).set((wide / 2) * FILLS, high, (back + front) / 2, ((front - back) / 2) * FILLS);
    (this.through.wider.value as Vector3).set(WIDER[0], WIDER[1], long);
  }

  private show(): void {
    this.over.visible = this.way === 'over' && this.leg !== null;
    this.inside.visible = this.way === 'inside' && this.leg !== null;
  }

  /** How much the model is made larger to cover the shoe underneath: across, up and along. */
  static scaleOver(shoe: Pick<Shoe, 'width' | 'length'>, size: readonly [number, number, number], cover: number): [number, number, number] {
    const along = (shoe.length / size[2]) * cover;
    const across = Math.min(WIDEST * along, Math.max(along, (shoe.width / size[0]) * cover));
    return [across, along, along];
  }

  private follow(shoe: Shoe, time: number): void {
    const { object, to } = this;
    if (!shoe.visible) {
      object.visible = false;
      return;
    }
    to.position.set(...shoe.position);
    to.rotation.set(...shoe.rotation);
    to.scale.set(...WornShoe.scaleOver(shoe, this.size, this.cover));
    const ahead = shoe.length * (this.cover - 1) * (AHEAD - 0.5);
    to.position.addScaledVector(this.toe.set(0, 0, 1).applyQuaternion(to.rotation), ahead);
    this.ahead = ahead;
    // Looks come a few times a second: from one to the next it glides.
    // (Not where the world it stands in is suddenly known better: it looks the same from here, nearer and smaller.)
    const same = object.visible && Math.abs(Math.log(to.scale.z / object.scale.z)) < 0.25;
    const t = same ? 1 - Math.exp(-Math.min(0.1, (time - this.last) / 1000) / 0.045) : 1;
    object.position.lerp(to.position, t);
    object.quaternion.slerp(to.rotation, t);
    object.scale.lerp(to.scale, t);
    object.visible = true;
    this.last = time;
    if (shoe.leg !== this.leg) this.put(shoe.leg);
  }

  /** Take a new look at the leg to the graphics chip. */
  private put(leg: ShoeLeg | null): void {
    this.leg = leg;
    this.show();
    if (!leg) return;
    const { data, texture, part } = this.mask;
    const [w, h] = [Math.min(TEXTURE, leg.width), Math.min(TEXTURE, leg.height)];
    data.fill(0);
    // (Rows from the bottom, as the chip counts them.)
    for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) data[(h - 1 - y) * TEXTURE + x] = 255 * leg.mask[y * leg.width + x];
    part.value.set(w / TEXTURE, h / TEXTURE);
    texture.needsUpdate = true;
    // The rectangle is in the shoe's space; the group is stretched to the shoe's size.
    const { scale } = this.to;
    const corners = this.over.geometry.getAttribute('position') as BufferAttribute;
    leg.corners.forEach((c, i) => {
      // (Pushed out past the edges: along the top or bottom, and along the side.)
      const [across, down] = [leg.corners[i ^ 1], leg.corners[i ^ 2]];
      const out = (k: 0 | 1 | 2) => c[k] + (c[k] - across[k]) * BEYOND + (c[k] - down[k]) * BEYOND;
      corners.setXYZ(i, out(0) / scale.x, out(1) / scale.y, (out(2) - this.ahead) / scale.z);
    });
    corners.needsUpdate = true;
    // The same rectangle and the leg's way, in the group's own measure, for a leg inside.
    const { corner, right, up, way } = this.through as Record<string, { value: Vector3 }>;
    const at = (i: number): [number, number, number] => [leg.corners[i][0] / scale.x, leg.corners[i][1] / scale.y, (leg.corners[i][2] - this.ahead) / scale.z];
    corner.value.set(...at(2));
    right.value.set(...at(3)).sub(corner.value);
    up.value.set(...at(0)).sub(corner.value);
    way.value.set(leg.way[0] / scale.x, leg.way[1] / scale.y, leg.way[2] / scale.z);
  }

  /** Stop following the foot, and let go of what was made for the leg. */
  dispose(): void {
    this.stop();
    for (const mesh of [this.over, this.inside]) {
      mesh.geometry.dispose();
      (mesh.material as Material).dispose();
    }
    this.mask.texture.dispose();
    this.object.removeFromParent();
  }
}
