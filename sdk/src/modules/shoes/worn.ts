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
import type { BufferAttribute, DataTexture, Group, Material, Mesh, Quaternion, Vector3 } from 'three';
import type { Shoes } from './Shoes';
import type { Shoe, ShoeLeg, ShoeSide } from './types';

type Three = typeof ThreeModule;

/**
 * How the leg goes with the shoe: 'over' it, as trousers fall and as any leg
 * hides a low shoe, or 'inside', down into a boot's shaft, which then hides
 * the leg.
 */
export type LegWay = 'over' | 'inside';

export interface WornShoeOptions {
  /** The model's own width, height and length, in its units. It stands on its sole at the origin, its middle over it, its toe along +Z. */
  size: readonly [number, number, number];
  /** How much larger than the shoe underneath it is drawn, so as to cover it (1.08 unless given). What it is longer lies mostly ahead of the toe, where the shoe underneath shows first. */
  cover?: number;
  /** The leg: 'over' the shoe unless given, or null for none. */
  leg?: LegWay | null;
}

/** An average ankle in a shaft: its radius above and below, how high and how far back it begins, and how it leans, in lengths of the shoe. */
const ANKLE = { top: 0.155, foot: 0.097, high: 0.205, back: 0.285, lean: 0.12, long: 1.15 };
/** How much of what a model is longer than the shoe underneath lies at the toe: trousers mostly hide the heel. */
const AHEAD = 0.85;
/** A model is stretched in width by no more than this against its length. */
const WIDEST = 1.24;
/** The mask goes on this much past its edges, as a share of its size, as it is there: the phone turns a little between looks. */
const BEYOND = 0.25;
/** The mask's texture, in pixels: larger than any part of a picture in which a leg is looked for. */
const TEXTURE = 128;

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
    const take = new THREE.ShaderMaterial({
      uniforms: { mask: { value: texture }, part },
      vertexShader: `uniform vec2 part; varying vec2 at; void main() { at = (uv * ${(1 + 2 * BEYOND).toFixed(2)} - ${BEYOND.toFixed(2)}) * part; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform sampler2D mask; uniform vec2 part; varying vec2 at;
float legAt(vec2 p) { return texture2D(mask, clamp(p, vec2(0.5 / ${TEXTURE.toFixed(1)}), part - 0.5 / ${TEXTURE.toFixed(1)})).r; }
void main() {
  float leg = legAt(at);
  // A little shade where the cloth lies on the shoe.
  float near = 0.0;
  for (int i = 0; i < 8; i++) {
    float turn = float(i) * 0.7854;
    near += legAt(at + vec2(cos(turn), sin(turn)) * 0.03);
  }
  float left = 1.0 - smoothstep(0.3, 0.7, leg);
  gl_FragColor = vec4(vec3(left * (1.0 - 0.4 * smoothstep(0.0, 1.0, near / 8.0))), left);
}`,
      blending: THREE.CustomBlending,
      blendSrc: THREE.ZeroFactor,
      blendDst: THREE.SrcColorFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.SrcAlphaFactor,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.over = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), take);
    this.over.name = 'quar-leg-over';
    this.over.renderOrder = 900;
    this.over.frustumCulled = false;
    this.over.visible = false;

    // Drawn into the depth only, before anything else: the far side of the shaft is hidden by the ankle in it.
    const long = this.size[2];
    this.inside = new THREE.Mesh(
      new THREE.CylinderGeometry(ANKLE.top * long, ANKLE.foot * long, ANKLE.long * long, 24, 1, true).translate(0, (ANKLE.long * long) / 2, 0),
      new THREE.MeshBasicMaterial({ colorWrite: false })
    );
    this.inside.name = 'quar-leg-inside';
    this.inside.position.set(0, ANKLE.high * long, -ANKLE.back * long);
    this.inside.rotation.x = ANKLE.lean;
    this.inside.scale.z = 1.25;
    this.inside.renderOrder = -5;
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
    this.inside.visible = way === 'inside';
    this.over.visible = way === 'over' && this.leg !== null;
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
    this.over.visible = this.way === 'over' && leg !== null;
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
