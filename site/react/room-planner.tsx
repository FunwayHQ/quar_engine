/**
 * A room planner, written with React and React Three Fiber on QUAR's React
 * layer (`quar-engine/react`). Furniture from Poly Haven (CC0), and a lamp
 * and a rug drawn here, at its real size, put down on the floor where the
 * outline lands, facing the phone; lit by a soft room and casting its shadow
 * on the real floor; moved with a finger, turned with two or with buttons; a
 * plan from above, drawn by React in SVG, with where the phone is and how far
 * apart the pieces stand.
 *
 * The page (site/demos/room-planner.html) wires the site's own chrome (the
 * start screen, the readout, the hint, photos) to the session this makes.
 */

import { StrictMode, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { Canvas, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ARSessionError, Gestures, isTap, isThePages, type ARHit, type ARSession } from 'quar-engine';
import { AR, Held, Panel as HeadsetPanel, Pointer, Reticle, RoomOccluder, Surfaces, createAR, useAR, useARFrame, useARStore, type AROptions, type ARStore } from 'quar-engine/react';

/** On a headset, these of the page's elements are drawn on a panel in the view (`<Panel>`). */
const PANEL_FROM = '.hint, .readout-values, .actions, [data-xr-panel]';

// ------------------------------------------------------------ the pieces

/** A piece of furniture: its size in metres (width across its front, depth, height), its colour on the plan, and the model it is drawn from. */
export interface Kind {
  name: string;
  /** "the sofa": how it is named in a sentence. */
  the: string;
  width: number;
  depth: number;
  height: number;
  colour: string;
  /** Things stand on it rather than beside it (a rug): left out of what overlaps. */
  underfoot?: boolean;
  /**
   * Poly Haven's model it is drawn from (CC0; sdk/vendor-furniture.mjs packs
   * it as `<id>-1k-1.glb`), its size in bytes, and the turn about up that
   * puts its front towards +Z. Without one, it is drawn here.
   */
  model?: { id: string; bytes: number; turn?: number };
}

const KIND_LIST = {
  sofa: { name: 'Sofa', the: 'the sofa', width: 1.807, depth: 0.818, height: 0.709, colour: '#4a4543', model: { id: 'sofa_02', bytes: 425_612 } },
  armchair: { name: 'Armchair', the: 'the armchair', width: 0.82, depth: 0.987, height: 1.023, colour: '#c49a64', model: { id: 'modern_arm_chair_01', bytes: 2_696_268 } },
  lounge: { name: 'Lounge chair', the: 'the lounge chair', width: 1.009, depth: 1.19, height: 1.169, colour: '#8a5a3c', model: { id: 'mid_century_lounge_chair', bytes: 2_086_008 } },
  coffee: { name: 'Coffee table', the: 'the coffee table', width: 1.202, depth: 0.6, height: 0.39, colour: '#9a958c', model: { id: 'modern_coffee_table_01', bytes: 1_330_284, turn: Math.PI / 2 } },
  side: { name: 'Side table', the: 'the side table', width: 0.55, depth: 0.45, height: 0.553, colour: '#d0a06a', model: { id: 'side_table_01', bytes: 504_328 } },
  sideboard: { name: 'Sideboard', the: 'the sideboard', width: 2.44, depth: 0.52, height: 0.68, colour: '#6a4632', model: { id: 'modern_wooden_cabinet', bytes: 2_850_880 } },
  shelves: { name: 'Shelves', the: 'the shelves', width: 1.078, depth: 0.372, height: 1.556, colour: '#d6a46a', model: { id: 'wooden_display_shelves_01', bytes: 468_460, turn: -Math.PI / 2 } },
  lamp: { name: 'Floor lamp', the: 'the lamp', width: 0.43, depth: 0.43, height: 1.565, colour: '#e8dcc4' },
  plant: { name: 'Plant', the: 'the plant', width: 0.701, depth: 0.657, height: 0.841, colour: '#5f8f58', model: { id: 'potted_plant_02', bytes: 2_632_208 } },
  rug: { name: 'Rug', the: 'the rug', width: 2.0, depth: 1.4, height: 0.012, colour: '#d8c8b0', underfoot: true },
} satisfies Record<string, Kind>;

export type KindName = keyof typeof KIND_LIST;
export const KINDS: Record<KindName, Kind> = KIND_LIST;
export const KIND_NAMES = Object.keys(KINDS) as KindName[];

/** A run of numbers from a seed: what is drawn here comes out the same each time. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** What is painted on a canvas: it outlives the graphics, which a browser may take away and give back with every canvas blank. */
const pixelsOf = (canvas: HTMLCanvasElement): ImageData => (canvas.getContext('2d') as CanvasRenderingContext2D).getImageData(0, 0, canvas.width, canvas.height);

/** A picture drawn on a canvas, as a texture that repeats. */
function picture(width: number, height: number, draw: (pen: CanvasRenderingContext2D) => void, colour = true): THREE.CanvasTexture<ImageData> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d') as CanvasRenderingContext2D);
  const texture = new THREE.CanvasTexture(pixelsOf(canvas));
  if (colour) texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

/** Linen: a pale weave, thread by thread. */
function linen(): THREE.CanvasTexture<ImageData> {
  const next = seeded(5);
  return picture(256, 256, (pen) => {
    pen.fillStyle = '#efe6d6';
    pen.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 256; i += 2) {
      pen.fillStyle = `rgba(120, 100, 70, ${0.04 + 0.08 * next()})`;
      pen.fillRect(0, i, 256, 1);
      pen.fillStyle = `rgba(255, 250, 240, ${0.05 + 0.1 * next()})`;
      pen.fillRect(i, 0, 1, 256);
    }
    for (let i = 0; i < 40; i++) {
      // Slubs: a thread thicker for a short way, as linen has.
      pen.fillStyle = `rgba(140, 118, 84, ${0.08 + 0.1 * next()})`;
      pen.fillRect(next() * 256, Math.floor(next() * 128) * 2, 6 + 18 * next(), 1.5);
    }
  });
}

/** White marble with grey veins, for the lamp's foot. */
function marble(): THREE.CanvasTexture<ImageData> {
  const next = seeded(23);
  return picture(512, 512, (pen) => {
    pen.fillStyle = '#ece9e4';
    pen.fillRect(0, 0, 512, 512);
    for (let vein = 0; vein < 14; vein++) {
      let x = next() * 512;
      let y = next() * 512;
      let heading = next() * Math.PI * 2;
      pen.strokeStyle = `rgba(110, 108, 112, ${0.12 + 0.3 * next()})`;
      pen.lineWidth = 0.6 + 2.2 * next();
      pen.filter = `blur(${(next() * 1.2).toFixed(2)}px)`;
      pen.beginPath();
      pen.moveTo(x, y);
      for (let step = 0; step < 60; step++) {
        heading += (next() - 0.5) * 0.7;
        x += Math.cos(heading) * 9;
        y += Math.sin(heading) * 9;
        pen.lineTo(x, y);
      }
      pen.stroke();
    }
    pen.filter = 'none';
  });
}

/** A floor lamp: a foot of marble, a stem of brass, a drum of linen lit from within. Its origin at the middle of its foot. */
export function makeLamp(): THREE.Group {
  const lamp = new THREE.Group();
  lamp.name = 'floor-lamp';
  const brass = new THREE.MeshStandardMaterial({ color: '#c9a35b', metalness: 1, roughness: 0.3 });
  const stone = new THREE.MeshPhysicalMaterial({ map: marble(), roughness: 0.22, clearcoat: 0.6, clearcoatRoughness: 0.15 });
  const weave = linen();
  weave.repeat.set(5, 2);
  const shade = new THREE.MeshStandardMaterial({ map: weave, roughness: 0.92, emissive: '#ffcf94', emissiveMap: weave, emissiveIntensity: 0.42 });
  const inside = new THREE.MeshStandardMaterial({ map: weave, roughness: 0.9, side: THREE.BackSide, emissive: '#ffc675', emissiveIntensity: 1.1 });
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, y = 0) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.y = y;
    lamp.add(mesh);
    return mesh;
  };
  // The foot: a low round slab, its edge rounded.
  const edge = [[0, 0], [0.152, 0], [0.16, 0.004], [0.165, 0.014], [0.163, 0.024], [0.156, 0.03], [0.03, 0.032], [0, 0.032]];
  add(new THREE.LatheGeometry(edge.map(([x, y]) => new THREE.Vector2(x, y)), 72), stone);
  // The stem, with a collar at its foot and a joint half way up.
  add(new THREE.CylinderGeometry(0.022, 0.026, 0.024, 40), brass, 0.044);
  add(new THREE.CylinderGeometry(0.0105, 0.0105, 1.33, 24), brass, 0.056 + 0.665);
  add(new THREE.CylinderGeometry(0.015, 0.015, 0.034, 32), brass, 0.74);
  // The socket and the bulb, inside the drum.
  add(new THREE.CylinderGeometry(0.019, 0.017, 0.058, 32), brass, 1.41);
  add(new THREE.SphereGeometry(0.031, 24, 16), new THREE.MeshBasicMaterial({ color: '#fff6e4', toneMapped: false }), 1.465);
  // The drum, outside and in, a ring of brass round its top and its foot.
  const drum = new THREE.CylinderGeometry(0.19, 0.212, 0.3, 72, 1, true);
  add(drum, shade, 1.41);
  add(drum, inside, 1.41);
  const top = add(new THREE.TorusGeometry(0.19, 0.0035, 8, 72), brass, 1.56);
  top.rotation.x = Math.PI / 2;
  const foot = add(new THREE.TorusGeometry(0.212, 0.0035, 8, 72), brass, 1.26);
  foot.rotation.x = Math.PI / 2;
  // Three spokes from the socket to the top ring, which carry the drum.
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const from = new THREE.Vector3(0, 1.44, 0);
    const to = new THREE.Vector3(0.19 * Math.cos(a), 1.56, 0.19 * Math.sin(a));
    const spoke = add(new THREE.CylinderGeometry(0.0022, 0.0022, from.distanceTo(to), 8), brass);
    spoke.position.copy(from).add(to).multiplyScalar(0.5);
    spoke.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
  }
  return lamp;
}

/** The rug's face: a flat-woven wool rug, a cream field under a lattice of diamonds, a border of saw teeth. */
function rugFace(): THREE.CanvasTexture<ImageData> {
  const next = seeded(41);
  const W = 1024;
  const H = 716;
  return picture(W, H, (pen) => {
    const cream = '#e7dcc8';
    const charcoal = '#3b3835';
    const rust = '#b0603f';
    const ochre = '#c99a48';
    const sage = '#7f9677';
    pen.fillStyle = cream;
    pen.fillRect(0, 0, W, H);
    // Wool: short strokes a shade lighter and darker, row on row.
    for (let i = 0; i < 26000; i++) {
      const light = next() < 0.5;
      pen.fillStyle = light ? `rgba(255, 252, 244, ${0.08 + 0.12 * next()})` : `rgba(120, 98, 70, ${0.05 + 0.08 * next()})`;
      pen.fillRect(next() * W, Math.floor(next() * H), 2 + 3 * next(), 1);
    }
    const band = (inset: number, width: number, colour: string) => {
      pen.strokeStyle = colour;
      pen.lineWidth = width;
      pen.strokeRect(inset + width / 2, inset + width / 2, W - 2 * inset - width, H - 2 * inset - width);
    };
    band(10, 26, charcoal);
    band(46, 30, rust);
    // Saw teeth along the rust band, in cream.
    pen.fillStyle = cream;
    const teeth = (x0: number, y0: number, x1: number, y1: number, n: number, nx: number, ny: number) => {
      for (let i = 0; i < n; i++) {
        const t0 = i / n;
        const t1 = (i + 0.5) / n;
        const t2 = (i + 1) / n;
        pen.beginPath();
        pen.moveTo(x0 + (x1 - x0) * t0, y0 + (y1 - y0) * t0);
        pen.lineTo(x0 + (x1 - x0) * t1 + nx * 13, y0 + (y1 - y0) * t1 + ny * 13);
        pen.lineTo(x0 + (x1 - x0) * t2, y0 + (y1 - y0) * t2);
        pen.fill();
      }
    };
    teeth(46, 76, W - 46, 76, 40, 0, -1);
    teeth(46, H - 76, W - 46, H - 76, 40, 0, 1);
    teeth(76, 46, 76, H - 46, 28, -1, 0);
    teeth(W - 76, 46, W - 76, H - 46, 28, 1, 0);
    band(86, 5, charcoal);
    // The field: a lattice of diamonds in charcoal, small diamonds where its lines cross.
    pen.save();
    pen.beginPath();
    pen.rect(104, 104, W - 208, H - 208);
    pen.clip();
    const step = 102;
    pen.strokeStyle = charcoal;
    pen.lineWidth = 3.2;
    for (let k = -H; k < W + H; k += step) {
      pen.beginPath();
      pen.moveTo(k, 0);
      pen.lineTo(k + H, H);
      pen.moveTo(k + H, 0);
      pen.lineTo(k, H);
      pen.stroke();
    }
    const fills = [rust, ochre, sage, charcoal];
    let n = 0;
    for (let y = H / 2 - 4 * (step / 2); y <= H; y += step / 2) {
      const odd = Math.round((y - H / 2) / (step / 2)) % 2 !== 0;
      for (let x = W / 2 + (odd ? step / 2 : 0) - 6 * step; x <= W; x += step) {
        pen.fillStyle = fills[n++ % fills.length];
        const r = 11;
        pen.beginPath();
        pen.moveTo(x, y - r);
        pen.lineTo(x + r, y);
        pen.lineTo(x, y + r);
        pen.lineTo(x - r, y);
        pen.fill();
      }
    }
    pen.restore();
    // Wear and the pile's lie: the light falls unevenly across a rug.
    const lie = pen.createLinearGradient(0, 0, W, H);
    lie.addColorStop(0, 'rgba(255, 255, 255, 0.05)');
    lie.addColorStop(1, 'rgba(60, 40, 20, 0.06)');
    pen.fillStyle = lie;
    pen.fillRect(0, 0, W, H);
  });
}

/** A rug of flat-woven wool, two metres by one point four, with a fringe at each end. Its origin at its middle, on the floor. */
export function makeRug(): THREE.Group {
  const rug = new THREE.Group();
  rug.name = 'rug';
  const { width: w, depth: d, height: h } = KINDS.rug;
  const face = rugFace();
  const ribs = picture(64, 64, (pen) => {
    // The weave's ribs, as a bump map: rows across the rug.
    for (let y = 0; y < 64; y++) {
      const v = 128 + 80 * Math.sin((y / 64) * Math.PI * 16);
      pen.fillStyle = `rgb(${v}, ${v}, ${v})`;
      pen.fillRect(0, y, 64, 1);
    }
  }, false);
  ribs.repeat.set(30, 1);
  const top = new THREE.MeshStandardMaterial({ map: face, bumpMap: ribs, bumpScale: 0.6, roughness: 1 });
  const side = new THREE.MeshStandardMaterial({ color: '#4a4440', roughness: 1 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [side, side, top, side, side, side]);
  body.position.y = h / 2;
  rug.add(body);
  // The fringe: the warp's ends, knotted off, lying on the floor.
  const strands = picture(64, 512, (pen) => {
    const next = seeded(7);
    pen.clearRect(0, 0, 64, 512);
    for (let y = 2; y < 512; y += 4 + next() * 2) {
      pen.strokeStyle = `rgba(239, 228, 205, ${0.85 + 0.15 * next()})`;
      pen.lineWidth = 1.6;
      pen.beginPath();
      pen.moveTo(0, y);
      pen.quadraticCurveTo(32, y + (next() - 0.5) * 6, 50 + 14 * next(), y + (next() - 0.5) * 8);
      pen.stroke();
    }
  });
  const fringe = new THREE.MeshStandardMaterial({ map: strands, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 1 });
  for (const end of [-1, 1]) {
    const tuft = new THREE.Mesh(new THREE.PlaneGeometry(0.07, d * 0.94).rotateX(-Math.PI / 2), fringe);
    tuft.position.set(end * (w / 2 + 0.035), 0.003, 0);
    if (end < 0) tuft.rotation.y = Math.PI;
    tuft.name = 'fringe';
    rug.add(tuft);
  }
  return rug;
}

/**
 * The furniture's models, fetched once, while the start screen shows, and
 * counted as they come: the page waits for all of them before it starts, so
 * nothing is waited for with the camera on. Each is stood up once (turned to
 * face +Z, its foot's middle at its origin), and each piece put down is a
 * copy that shares its meshes and pictures.
 */
export class Furniture {
  /** Bytes come so far, of `total`. */
  received = 0;
  readonly total: number;
  /** Every model is in. */
  ready = false;
  readonly loaded: Promise<void>;
  private readonly stood = new Map<KindName, THREE.Object3D>();
  private readonly listeners = new Set<() => void>();

  constructor(base: string) {
    this.total = KIND_NAMES.reduce((sum, name) => sum + (KINDS[name].model?.bytes ?? 0), 0);
    this.loaded = this.load(base);
  }

  /** Told as bytes come, and once all are in. */
  onLoading(listener: () => void): () => void {
    this.listeners.add(listener);
    listener();
    return () => this.listeners.delete(listener);
  }

  /** A piece of `kind` to put in the scene: its origin at the middle of its foot, its front towards +Z. */
  make(kind: KindName): THREE.Object3D {
    // The lamp and the rug are drawn here, once: every one put down shares
    // its shapes and pictures with the first, as the models' copies do.
    if (kind === 'lamp' && !this.stood.has(kind)) this.stood.set(kind, shadows(makeLamp()));
    if (kind === 'rug' && !this.stood.has(kind)) this.stood.set(kind, shadows(makeRug(), false));
    const model = this.stood.get(kind);
    if (!model) throw new Error(`The ${KINDS[kind].name.toLowerCase()} has not been loaded.`);
    return model.clone(true);
  }

  private tell(): void {
    for (const listener of this.listeners) listener();
  }

  private async load(base: string): Promise<void> {
    const loader = new GLTFLoader();
    await Promise.all(
      KIND_NAMES.map(async (name) => {
        const kind = KINDS[name];
        if (!kind.model) return;
        const file = `${kind.model.id.toLowerCase()}-1k-1.glb`;
        const bytes = await fetchCounted(new URL(file, base).href, (n) => {
          this.received += n;
          this.tell();
        }).catch((error: unknown) => {
          throw new ARSessionError(`The furniture could not be loaded (${file}: ${error instanceof Error ? error.message : String(error)}). Check the connection and load the page again.`, error);
        });
        const gltf = await loader.parseAsync(bytes, base);
        this.stood.set(name, standUp(gltf.scene, kind.model.turn ?? 0));
      }),
    );
    this.ready = true;
    this.tell();
  }
}

/** A file's bytes, telling `progress` of each piece as it comes. */
async function fetchCounted(url: string, progress: (bytes: number) => void): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status}`);
  if (!response.body) {
    const whole = await response.arrayBuffer();
    progress(whole.byteLength);
    return whole;
  }
  const pieces: Uint8Array[] = [];
  let length = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    pieces.push(value);
    length += value.length;
    progress(value.length);
  }
  const whole = new Uint8Array(length);
  let at = 0;
  for (const piece of pieces) {
    whole.set(piece, at);
    at += piece.length;
  }
  return whole.buffer;
}

/** A model turned to face +Z and moved so that the middle of its foot is at its origin; every mesh casting a shadow and taking one. */
function standUp(model: THREE.Object3D, turn: number): THREE.Object3D {
  const holder = new THREE.Group();
  model.rotation.y = turn;
  holder.add(model);
  holder.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(holder);
  model.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
  return shadows(holder);
}

function shadows<T extends THREE.Object3D>(object: T, casts = true): T {
  object.traverse((part) => {
    if (!(part as THREE.Mesh).isMesh) return;
    part.castShadow = casts;
    part.receiveShadow = true;
  });
  return object;
}

/** The piece drawn, its origin at the middle of its foot, its front towards +Z. */
function PieceModel({ kind, furniture }: { kind: KindName; furniture: Furniture }) {
  const object = useMemo(() => furniture.make(kind), [furniture, kind]);
  return <primitive object={object} name="model" />;
}

// ------------------------------------------------------------ the room

export interface Piece {
  id: number;
  kind: KindName;
  /** Where it was put down: its foot's middle, and its turn about up (radians, its front towards the phone). */
  position: [number, number, number];
  yaw: number;
}

/** The pieces in the room, for React (`useSyncExternalStore`) and for the page; their groups, where they stand now. */
export class Room {
  private pieces: Piece[] = [];
  private next = 1;
  private readonly listeners = new Set<() => void>();
  /** Each piece's group in the scene, by its number: where it is now, as the session holds it. */
  readonly groups = new Map<number, THREE.Group>();

  getState = (): Piece[] => this.pieces;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  add(kind: KindName, position: [number, number, number], yaw: number): number {
    const id = this.next++;
    this.set([...this.pieces, { id, kind, position, yaw }]);
    return id;
  }

  remove(id: number): void {
    this.set(this.pieces.filter((piece) => piece.id !== id));
  }

  clear(): void {
    if (this.pieces.length) this.set([]);
  }

  /** The piece a line meets first (`origin`, `direction`, in the world), its outline on the floor aside; null where it meets none. */
  pieceAlong(origin: ArrayLike<number>, direction: ArrayLike<number>): number | null {
    const caster = new THREE.Raycaster(new THREE.Vector3(origin[0], origin[1], origin[2]), new THREE.Vector3(direction[0], direction[1], direction[2]).normalize());
    let best: { id: number; distance: number } | null = null;
    for (const [id, group] of this.groups) {
      const hit = caster.intersectObject(group, true).find((h) => (h.object as THREE.Mesh).isMesh && (h.object as THREE.Mesh).geometry !== SQUARE);
      if (hit && (!best || hit.distance < best.distance)) best = { id, distance: hit.distance };
    }
    return best ? best.id : null;
  }

  /** Each piece's footprint on the floor as it stands now: four corners (x, z), from its front left round. */
  footprints(): Map<number, Array<[number, number]>> {
    const out = new Map<number, Array<[number, number]>>();
    for (const piece of this.pieces) {
      const group = this.groups.get(piece.id);
      if (!group) continue;
      group.updateMatrixWorld();
      const { width: w, depth: d } = KINDS[piece.kind];
      out.set(piece.id, [[-w / 2, d / 2], [w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2]].map(([x, z]) => {
        const p = new THREE.Vector3(x, 0, z).applyMatrix4(group.matrixWorld);
        return [p.x, p.z] as [number, number];
      }));
    }
    return out;
  }

  private set(pieces: Piece[]): void {
    this.pieces = pieces;
    for (const listener of this.listeners) listener();
  }
}

/** How far apart two footprints lie on the floor (0 where they overlap). */
export function apart(a: Array<[number, number]>, b: Array<[number, number]>): number {
  if (overlap(a, b)) return 0;
  let least = Infinity;
  for (const [p, q] of [[a, b], [b, a]]) {
    for (const point of p) {
      for (let i = 0; i < q.length; i++) least = Math.min(least, toSegment(point, q[i], q[(i + 1) % q.length]));
    }
  }
  return least;
}

/** Whether two convex outlines overlap: no line along an edge of either keeps them apart. */
function overlap(a: Array<[number, number]>, b: Array<[number, number]>): boolean {
  for (const shape of [a, b]) {
    for (let i = 0; i < shape.length; i++) {
      const [x0, z0] = shape[i];
      const [x1, z1] = shape[(i + 1) % shape.length];
      const nx = z1 - z0;
      const nz = x0 - x1;
      const along = (p: [number, number]) => p[0] * nx + p[1] * nz;
      const [aMin, aMax] = spread(a.map(along));
      const [bMin, bMax] = spread(b.map(along));
      if (aMax < bMin || bMax < aMin) return false;
    }
  }
  return true;
}

function spread(values: number[]): [number, number] {
  return [Math.min(...values), Math.max(...values)];
}

function toSegment(p: [number, number], a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz);
}

/** The nearest other piece that is not underfoot, and how far off it is; null where there is none. */
export function nearest(room: Room, id: number, prints = room.footprints()): { piece: Piece; distance: number } | null {
  const mine = prints.get(id);
  const self = room.getState().find((piece) => piece.id === id);
  if (!mine || !self || KINDS[self.kind].underfoot) return null;
  let best: { piece: Piece; distance: number } | null = null;
  for (const piece of room.getState()) {
    const print = prints.get(piece.id);
    if (piece.id === id || !print || KINDS[piece.kind].underfoot) continue;
    const distance = apart(mine, print);
    if (!best || distance < best.distance) best = { piece, distance };
  }
  return best;
}

/** A length in words: "45 cm", "1.2 m". */
export function lengthWords(metres: number): string {
  if (metres < 0.995) return `${Math.max(1, Math.round(metres * 100))} cm`;
  return `${(Math.round(metres * 10) / 10).toFixed(1)} m`;
}

/** How a piece faces the phone where it is put down: its front (+Z) towards the camera, seen from above; the bottom of the screen where the camera looks straight down. */
export function facingThePhone(at: ArrayLike<number>, camera: THREE.Camera): number {
  camera.updateMatrixWorld();
  const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
  let dx = eye.x - at[0];
  let dz = eye.z - at[2];
  if (Math.hypot(dx, dz) < 0.05) {
    const down = new THREE.Vector3(0, -1, 0).transformDirection(camera.matrixWorld);
    dx = down.x;
    dz = down.z;
  }
  return Math.atan2(dx, dz);
}

/**
 * Whether furniture may stand where `hit` lands: on the floor (the surface
 * marked as the floor, or within 8 cm of its height), not a table top.
 * Where no floor is known yet (the browser's AR without planes), anything
 * level.
 */
export function onTheFloor(hit: ARHit, session: ARSession): boolean {
  const floor = session.floor;
  if (!floor) return true;
  if (hit.surface === floor.id) return true;
  const above = session.aboveFloor(hit.position);
  return above !== null && Math.abs(above) < 0.08 * (session.scaleFrom === 'scene' ? hit.distance / 1.5 : 1);
}

/** Whether the person has asked for less motion. */
function lessMotion(): boolean {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// ------------------------------------------------------------ in the scene

/**
 * Where a piece touches the floor, the room's light from all round is
 * blocked too: a soft shade under its footprint, whichever way the light
 * comes from, beside the shadow its light casts.
 */
const SHADE_TEXTURE = (() => {
  let made: THREE.Texture | null = null;
  return () => {
    if (made) return made;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const pen = canvas.getContext('2d') as CanvasRenderingContext2D;
    const shade = pen.createRadialGradient(64, 64, 0, 64, 64, 64);
    shade.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
    shade.addColorStop(0.55, 'rgba(0, 0, 0, 0.3)');
    shade.addColorStop(1, 'rgba(0, 0, 0, 0)');
    pen.fillStyle = shade;
    pen.fillRect(0, 0, 128, 128);
    made = new THREE.CanvasTexture(pixelsOf(canvas));
    made.colorSpace = THREE.SRGBColorSpace;
    return made;
  };
})();

const SQUARE = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const FOOTPRINT = new THREE.BufferGeometry().setFromPoints(
  [[-0.5, 0.5], [0.5, 0.5], [0.5, -0.5], [-0.5, -0.5]].map(([x, z]) => new THREE.Vector3(x, 0, z)),
);
/** A small arrow at the front edge: which way the piece faces (two strokes). */
const FRONT = new THREE.BufferGeometry().setFromPoints(
  [[-0.08, 0.42], [0, 0.5], [0, 0.5], [0.08, 0.42]].map(([x, z]) => new THREE.Vector3(x, 0, z)),
);

/** A piece in the room: held where it was put down, moved by the fingers while they have it, grown into its real size when the world's units change. */
function PlacedPiece({ piece, room, furniture, gestures, chosen, overlapping }: {
  piece: Piece; room: Room; furniture: Furniture; gestures: Gestures | null; chosen: boolean; overlapping: boolean;
}) {
  const store = useARStore();
  const group = useRef<THREE.Group>(null);
  const kind = KINDS[piece.kind];
  const growing = useRef<{ from: number; to: number; start: number; last: number } | null>(null);

  useEffect(() => {
    const g = group.current;
    if (!g) return;
    room.groups.set(piece.id, g);
    return () => {
      room.groups.delete(piece.id);
      if (gestures?.object === g) gestures.drop();
    };
  }, [room, piece.id, gestures]);

  // Chosen as it is put down: the canvas is a React root of its own, whose
  // effects come after the panel's, so the panel found no group to hand
  // the fingers. It hands itself over once it is there.
  useEffect(() => {
    const g = group.current;
    if (chosen && gestures && g && gestures.object !== g) gestures.take(g);
  }, [chosen, gestures]);

  // The world's units changed under it (put in metres, or measured again):
  // the session made it as many times larger with the world, and it grows
  // or shrinks into its real size in the new units. Fingers' own thing is
  // grown by `Gestures`.
  useEffect(() => {
    const session = store.session;
    if (!session) return;
    return session.onRescale(() => {
      const g = group.current;
      if (!g || gestures?.object === g) return;
      const carried = g.scale.x;
      if (!(carried > 0) || lessMotion() || Math.abs(Math.log(carried)) < 0.01) {
        g.scale.setScalar(1);
        growing.current = null;
        return;
      }
      growing.current = { from: carried, to: 1, start: performance.now(), last: carried };
    });
  }, [store, gestures]);

  useARFrame(() => {
    const g = group.current;
    const grow = growing.current;
    if (!g || !grow) return;
    if (gestures?.object === g) {
      growing.current = null;
      return;
    }
    // A change of its anchor's own scale meanwhile is carried along.
    const drift = g.scale.x / grow.last;
    grow.from *= drift;
    grow.to *= drift;
    const t = Math.min(1, (performance.now() - grow.start) / 800);
    const eased = t * t * (3 - 2 * t);
    const scale = grow.from * (grow.to / grow.from) ** eased;
    g.scale.setScalar(scale);
    grow.last = scale;
    if (t >= 1) growing.current = null;
  });

  const shade = SHADE_TEXTURE();
  const ring = overlapping ? '#ff7a7a' : '#cdb2f5';
  return (
    <Held
      ref={group}
      name={`piece-${piece.id}`}
      position={piece.position}
      rotation={[0, piece.yaw, 0]}
      paused={() => gestures !== null && gestures.object === group.current && gestures.active !== null}
    >
      {!kind.underfoot && (
        <mesh geometry={SQUARE} scale={[kind.width * 1.2, 1, kind.depth * 1.2]} position={[0, 0.002, 0]} renderOrder={-1}>
          <meshBasicMaterial map={shade} transparent opacity={0.75} depthWrite={false} toneMapped={false} />
        </mesh>
      )}
      <PieceModel kind={piece.kind} furniture={furniture} />
      {(chosen || overlapping) && (
        <group scale={[kind.width + 0.04, 1, kind.depth + 0.04]} position={[0, 0.02, 0]}>
          <lineLoop geometry={FOOTPRINT} renderOrder={3}>
            <lineBasicMaterial color={ring} toneMapped={false} depthTest={false} transparent />
          </lineLoop>
          {chosen && (
            <lineSegments geometry={FRONT} renderOrder={3}>
              <lineBasicMaterial color={ring} toneMapped={false} depthTest={false} transparent />
            </lineSegments>
          )}
        </group>
      )}
    </Held>
  );
}

/** Where the next piece would go: its footprint on the floor, facing the phone. */
function Outline({ kind, store, onYaw }: { kind: KindName; store: ARStore; onYaw: (yaw: number) => void }) {
  const turn = useRef<THREE.Group>(null);
  const camera = useThree((state) => state.camera);
  const { width, depth } = KINDS[kind];
  const tell = (hit: ARHit | null) => {
    if (!hit || !turn.current || !store.session) return;
    const yaw = facingThePhone(hit.position, camera);
    turn.current.rotation.y = yaw;
    onYaw(yaw);
  };
  return (
    <Reticle on="level" accept={onTheFloor} onHit={tell}>
      <group ref={turn}>
        <group scale={[width, 1, depth]} position={[0, 0.006, 0]}>
          <lineLoop geometry={FOOTPRINT}>
            <lineBasicMaterial color="#eef0ff" toneMapped={false} />
          </lineLoop>
          <lineSegments geometry={FRONT}>
            <lineBasicMaterial color="#eef0ff" toneMapped={false} />
          </lineSegments>
          <mesh geometry={SQUARE}>
            <meshBasicMaterial color="#cdb2f5" transparent opacity={0.22} depthWrite={false} toneMapped={false} />
          </mesh>
        </group>
      </group>
    </Reticle>
  );
}

// ------------------------------------------------------------ the plan

interface PlanState {
  prints: Array<{ id: number; kind: KindName; corners: Array<[number, number]> }>;
  eye: [number, number] | null;
  looking: [number, number] | null;
}

/** The room from above, as an SVG plan: each piece's footprint, the phone and which way it looks, a metre's bar. */
function Plan({ plan, chosen, choose, overlapping, sized }: {
  plan: PlanState; chosen: number | null; choose: (id: number) => void; overlapping: Set<number>; sized: boolean;
}) {
  const points = plan.prints.flatMap((p) => p.corners);
  if (plan.eye) points.push(plan.eye);
  let [minX, maxX] = points.length ? spread(points.map((p) => p[0])) : [-1, 1];
  let [minZ, maxZ] = points.length ? spread(points.map((p) => p[1])) : [-1, 1];
  const margin = 0.5;
  const span = Math.max(3, maxX - minX + 2 * margin, maxZ - minZ + 2 * margin);
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  minX = cx - span / 2;
  maxX = cx + span / 2;
  minZ = cz - span / 2;
  maxZ = cz + span / 2;
  const S = 200;
  const toSvg = ([x, z]: [number, number]): [number, number] => [((x - minX) / span) * S, ((z - minZ) / span) * S];
  const bar = (1 / span) * S;
  const lines: number[] = [];
  if (sized) for (let x = Math.ceil(minX); x <= maxX; x++) lines.push(x);
  return (
    <svg className="plan-svg" viewBox={`0 0 ${S} ${S}`} role="img" aria-label="The room from above">
      {sized && lines.map((x) => <line key={`x${x}`} x1={toSvg([x, 0])[0]} x2={toSvg([x, 0])[0]} y1={0} y2={S} className="plan-grid" />)}
      {sized && Array.from({ length: Math.floor(maxZ) - Math.ceil(minZ) + 1 }, (_, i) => Math.ceil(minZ) + i).map((z) => (
        <line key={`z${z}`} y1={toSvg([0, z])[1]} y2={toSvg([0, z])[1]} x1={0} x2={S} className="plan-grid" />
      ))}
      {plan.prints.map((p) => (
        <polygon
          key={p.id}
          points={p.corners.map((c) => toSvg(c).join(',')).join(' ')}
          className={`plan-piece${chosen === p.id ? ' chosen' : ''}${overlapping.has(p.id) ? ' overlapping' : ''}`}
          style={{ '--piece': KINDS[p.kind].colour } as CSSProperties}
          onClick={() => choose(p.id)}
        >
          <title>{KINDS[p.kind].name}</title>
        </polygon>
      ))}
      {plan.eye && plan.looking && (() => {
        const [ex, ey] = toSvg(plan.eye);
        const angle = Math.atan2(plan.looking[1], plan.looking[0]);
        const wedge = (a: number) => [ex + 26 * Math.cos(a), ey + 26 * Math.sin(a)].join(',');
        return (
          <g className="plan-eye">
            <polygon points={`${ex},${ey} ${wedge(angle - 0.55)} ${wedge(angle + 0.55)}`} />
            <circle cx={ex} cy={ey} r={4.5} />
          </g>
        );
      })()}
      {sized && (
        <g className="plan-bar">
          <line x1={8} x2={8 + bar} y1={S - 10} y2={S - 10} />
          <text x={8} y={S - 15}>1 m</text>
        </g>
      )}
    </svg>
  );
}

// ------------------------------------------------------------ the page's panel

/** The plan while it is open: where every piece stands now, and the phone, four times a second. */
function LivePlan({ store, room, ...rest }: { store: ARStore; room: Room; chosen: number | null; choose: (id: number) => void; overlapping: Set<number>; sized: boolean }) {
  const [plan, setPlan] = useState<PlanState>(() => planOf(store, room));
  const last = useRef(0);
  useARFrame(() => {
    const now = performance.now();
    if (now - last.current < 250) return;
    last.current = now;
    setPlan(planOf(store, room));
  }, store);
  return <Plan plan={plan} {...rest} />;
}

function planOf(store: ARStore, room: Room): PlanState {
  const prints = room.footprints();
  const parts = store.parts;
  let eye: [number, number] | null = null;
  let looking: [number, number] | null = null;
  if (parts) {
    parts.camera.updateMatrixWorld();
    const p = new THREE.Vector3().setFromMatrixPosition(parts.camera.matrixWorld);
    const f = new THREE.Vector3(0, 0, -1).transformDirection(parts.camera.matrixWorld);
    eye = [p.x, p.z];
    looking = Math.hypot(f.x, f.z) > 1e-3 ? [f.x, f.z] : null;
  }
  return {
    prints: room.getState().filter((p) => prints.has(p.id)).map((p) => ({ id: p.id, kind: p.kind, corners: prints.get(p.id)! })),
    eye,
    looking,
  };
}

/** How the piece chosen stands against its nearest, a few times a second. */
function Clearance({ room, piece }: { room: Room; piece: Piece }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 300);
    return () => clearInterval(timer);
  }, []);
  const near = nearest(room, piece.id);
  if (!near) return null;
  return (
    <span className={`clear${near.distance === 0 ? ' overlapping' : ''}`} id="clearance">
      {near.distance === 0 ? `Overlaps ${near.piece.kind === piece.kind ? 'another' : KINDS[near.piece.kind].the}` : `${lengthWords(near.distance)} from ${KINDS[near.piece.kind].the}`}
    </span>
  );
}

interface PanelProps {
  store: ARStore;
  room: Room;
  pieces: Piece[];
  kind: KindName;
  setKind: (kind: KindName) => void;
  chosen: number | null;
  choose: (id: number | null) => void;
  gestures: Gestures | null;
  yaw: RefObject<number>;
  overlapping: Set<number>;
}

function Panel({ store, room, pieces, kind, setKind, chosen, choose, gestures, yaw, overlapping }: PanelProps) {
  const { running, aiming, session } = useAR(store);
  const [planOpen, setPlanOpen] = useState(false);
  const [said, setSaid] = useState('');
  // Whether the world's size is known: it comes to be while the session runs,
  // which the store does not say, so it is looked at in every frame (the
  // panel is drawn again only when it changes).
  const [known, setKnown] = useState(false);
  useARFrame((_, now) => setKnown(now.scaleFrom !== 'scene'), store);
  const sized = running && known;
  const chosenPiece = pieces.find((piece) => piece.id === chosen) ?? null;

  const place = () => {
    const hit = store.aim;
    if (!hit || !sized) return;
    const at: [number, number, number] = [hit.position[0], hit.position[1], hit.position[2]];
    const id = room.add(kind, at, yaw.current);
    choose(id);
    setSaid(`${KINDS[kind].name} put down`);
  };

  const moveHere = () => {
    const hit = store.aim;
    const g = chosenPiece ? room.groups.get(chosenPiece.id) : null;
    if (!hit || !g || !session) return;
    // Let go, put where the outline is, facing as before, and held again there.
    session.release(g);
    g.position.fromArray(hit.position);
    session.hold(g);
    setSaid(`${KINDS[chosenPiece!.kind].name} moved`);
  };

  const tool = (id: string, label: string, onClick: () => void, path: string, disabled = false) => (
    <button type="button" className="tool-btn" id={id} aria-label={label} title={label} disabled={disabled} onClick={onClick}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d={path} /></svg>
    </button>
  );

  return (
    <>
      {chosenPiece && (
        <section className="chosen-bar" aria-label={`The ${KINDS[chosenPiece.kind].name.toLowerCase()}`} data-xr-ui>
          <p className="chosen-words">
            <b>{KINDS[chosenPiece.kind].name}</b>{' '}
            <span className="dims">{lengthWords(KINDS[chosenPiece.kind].width)} by {lengthWords(KINDS[chosenPiece.kind].depth)}</span>
            <Clearance room={room} piece={chosenPiece} />
          </p>
          <div className="chosen-buttons" role="group" aria-label="Move and turn it">
            {tool('turn-left', 'Turn left', () => gestures?.turnBy(15), 'M7.05 8.05A7 7 0 1 0 12 6M15 3l-3 3 3 3')}
            {tool('turn-right', 'Turn right', () => gestures?.turnBy(-15), 'M16.95 8.05A7 7 0 1 1 12 6M9 3l3 3-3 3')}
            {tool('move-here', 'Move to the outline', moveHere, 'M12 3v4M12 17v4M3 12h4M17 12h4M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6', !aiming)}
            {tool('remove', 'Take away', () => {
              room.remove(chosenPiece.id);
              choose(null);
              setSaid(`${KINDS[chosenPiece.kind].name} taken away`);
            }, 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13')}
            {tool('done', 'Done', () => choose(null), 'M5 12.5l4.5 4.5L19 7.5')}
          </div>
        </section>
      )}
      {planOpen ? (
        <section className="plan" id="plan" aria-label="Plan from above" data-xr-ui>
          <LivePlan store={store} room={room} chosen={chosen} choose={(id) => choose(id)} overlapping={overlapping} sized={sized} />
          <p className="plan-key">{pieces.length === 0 ? 'Nothing put down yet.' : sized ? 'From above. The dot is the phone; a square is a metre.' : 'From above, sizes not yet known.'}</p>
        </section>
      ) : (
        <div className="catalogue" role="radiogroup" aria-label="Furniture" data-xr-ui>
          {KIND_NAMES.map((name) => (
            <label key={name} className="piece-choice">
              <input type="radio" name="piece" value={name} checked={kind === name} onChange={() => setKind(name)} />
              <span className="piece-icon" aria-hidden="true">
                <PieceIcon kind={name} />
              </span>
              <span className="piece-name">{KINDS[name].name}</span>
            </label>
          ))}
        </div>
      )}
      <div className="buttons">
        <button className="btn btn-primary" type="button" id="place-btn" disabled={!running || !aiming || !sized} onClick={place}>
          Put down the {KINDS[kind].name.toLowerCase()}
        </button>
        <button className="btn" type="button" id="plan-btn" aria-pressed={planOpen} onClick={() => setPlanOpen((open) => !open)}>
          Plan
        </button>
      </div>
      <p className="said" role="status" id="room-said">{said}</p>
    </>
  );
}

/**
 * A piece's icon: its picture in a strip of them all, in the catalogue's
 * order, drawn from these very models (tests/site/furniture/make-icons.mjs
 * writes docs/assets/room-planner-pieces.png).
 */
function PieceIcon({ kind }: { kind: KindName }) {
  return <span className="piece-picture" style={{ '--i': KIND_NAMES.indexOf(kind), '--n': KIND_NAMES.length } as CSSProperties} />;
}

// ------------------------------------------------------------ the app

/**
 * The room the furniture reflects: Three.js's soft room of bright panels,
 * made into an environment once (and again after the graphics context was
 * lost, which takes it), a little dimmer than as made.
 */
function SoftRoom() {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  useEffect(() => {
    let made: THREE.Texture | null = null;
    const make = () => {
      const pmrem = new THREE.PMREMGenerator(gl);
      made?.dispose();
      made = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();
      scene.environment = made;
      scene.environmentIntensity = 0.85;
    };
    make();
    gl.domElement.addEventListener('webglcontextrestored', make);
    return () => {
      gl.domElement.removeEventListener('webglcontextrestored', make);
      if (scene.environment === made) scene.environment = null;
      made?.dispose();
    };
  }, [gl, scene]);
  return null;
}

/** How dark the shadows on the real floor are, 0 to 1. */
const SHADOW_DARKNESS = 0.38;
/** Where the light comes from: high, to the right and a little in front of the furniture as first seen. */
const SUN = new THREE.Vector3(0.5, 1, 0.35).normalize();

/**
 * The light the furniture casts its shadows by, and the floor they fall on:
 * a plane that shows nothing but shadow, at the floor under the pieces. Both
 * are moved, four times a second, to wherever the pieces stand, and the box
 * the shadow is worked out in kept round them and their shadows, so that the
 * shadow's pixels are spent where it falls.
 */
function Sun({ room }: { room: Room }) {
  const store = useARStore();
  const scene = useThree((state) => state.scene);
  const light = useMemo(() => {
    const sun = new THREE.DirectionalLight('#fff5e8', 1.7);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.radius = 3;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.015;
    return sun;
  }, []);
  const floor = useMemo(() => {
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.ShadowMaterial({ opacity: SHADOW_DARKNESS, depthWrite: false }),
    );
    plane.name = 'shadow-floor';
    plane.receiveShadow = true;
    plane.renderOrder = -2;
    plane.visible = false;
    return plane;
  }, []);
  useEffect(() => {
    scene.add(light, light.target, floor);
    return () => {
      scene.remove(light, light.target, floor);
    };
  }, [scene, light, floor]);
  const last = useRef(0);
  useARFrame(() => {
    const now = performance.now();
    if (now - last.current < 250) return;
    last.current = now;
    const prints = room.footprints();
    const corners = [...prints.values()].flat();
    if (!corners.length) {
      floor.visible = false;
      return;
    }
    const [minX, maxX] = spread(corners.map((c) => c[0]));
    const [minZ, maxZ] = spread(corners.map((c) => c[1]));
    const heights = [...room.groups.values()].map((group) => group.getWorldPosition(new THREE.Vector3()).y).sort((a, b) => a - b);
    const y = heights[Math.floor(heights.length / 2)];
    const middle = new THREE.Vector3((minX + maxX) / 2, y, (minZ + maxZ) / 2);
    const reach = Math.hypot(maxX - minX, maxZ - minZ) / 2 + 1.2;
    light.target.position.copy(middle);
    light.position.copy(middle).addScaledVector(SUN, reach + 3);
    const box = light.shadow.camera;
    box.left = box.bottom = -reach;
    box.right = box.top = reach;
    box.near = 0.5;
    box.far = 2 * reach + 6;
    box.updateProjectionMatrix();
    floor.position.copy(middle);
    floor.position.y -= 0.002;
    floor.scale.set(2 * reach + 1, 1, 2 * reach + 1);
    floor.visible = true;
  }, store);
  return null;
}

function Scene({ room, furniture, pieces, kind, chosen, gestures, overlapping, yaw }: {
  room: Room; furniture: Furniture; pieces: Piece[]; kind: KindName; chosen: number | null; gestures: Gestures | null; overlapping: Set<number>;
  yaw: RefObject<number>;
}) {
  const store = useARStore();
  return (
    <>
      <SoftRoom />
      <hemisphereLight args={['#fffaf0', '#6f6256', 0.35]} />
      <Sun room={room} />
      <Surfaces />
      <Pointer />
      <RoomOccluder />
      <HeadsetPanel from={PANEL_FROM} />
      <Outline kind={kind} store={store} onYaw={(y) => (yaw.current = y)} />
      {pieces.map((piece) => (
        <PlacedPiece key={piece.id} piece={piece} room={room} furniture={furniture} gestures={gestures} chosen={chosen === piece.id} overlapping={overlapping.has(piece.id)} />
      ))}
    </>
  );
}

/** What the page shares with the app: the piece chosen in the catalogue, and how the outline faces. */
interface Shared {
  kind: KindName;
  yaw: number;
  gestures: Gestures | null;
  /** Choose a piece placed (null for none), as a tap on it does. */
  choose: ((id: number | null) => void) | null;
}

function App({ store, room, furniture, panel, shared }: { store: ARStore; room: Room; furniture: Furniture; panel: HTMLElement; shared: Shared }) {
  const pieces = useSyncExternalStore(room.subscribe, room.getState);
  const { session } = useAR(store);
  const [kind, setKindNow] = useState<KindName>(shared.kind);
  const setKind = (name: KindName) => {
    shared.kind = name;
    setKindNow(name);
  };
  const [chosen, setChosen] = useState<number | null>(null);
  useEffect(() => {
    shared.choose = setChosen;
    return () => {
      shared.choose = null;
    };
  }, [shared]);
  const [gestures, setGestures] = useState<Gestures | null>(null);
  const [overlapping, setOverlapping] = useState<Set<number>>(() => new Set());
  const yaw = useRef(shared.yaw);
  useARFrame(() => {
    shared.yaw = yaw.current;
  }, store);

  // The fingers move and turn the chosen piece (never size it: furniture is its own size).
  useEffect(() => {
    if (!session) return;
    const made = new Gestures(session, { on: 'level', least: 1, most: 1 });
    setGestures(made);
    shared.gestures = made;
    return () => {
      made.detach();
      setGestures(null);
      shared.gestures = null;
    };
  }, [session, shared]);

  // Chosen: the fingers' to move.
  useEffect(() => {
    if (!gestures) return;
    const g = chosen !== null ? room.groups.get(chosen) : null;
    if (g) gestures.take(g);
    else gestures.drop();
  }, [gestures, chosen, room, pieces]);

  // A tap on a piece in the view chooses it; a tap elsewhere leaves the choice.
  useEffect(() => {
    if (!session) return;
    const stage = session.stage;
    let press: { x: number; y: number; at: number; id: number } | null = null;
    const down = (event: PointerEvent) => {
      press = isThePages(event.target) ? null : { x: event.clientX, y: event.clientY, at: performance.now(), id: event.pointerId };
    };
    const up = (event: PointerEvent) => {
      const was = press;
      press = null;
      // A tap chooses the piece it lands on, even where the fingers' helper
      // took the press as the start of a drag of the piece chosen (a press
      // anywhere on that piece's box as seen, which can cover the piece in
      // front of it): a press that never moved has moved nothing.
      if (!was || was.id !== event.pointerId || !session.running) return;
      if (!isTap(Math.hypot(event.clientX - was.x, event.clientY - was.y), performance.now() - was.at)) return;
      const rect = stage.getBoundingClientRect();
      const sight = session.lineOfSight((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);
      if (!sight) return;
      const met = room.pieceAlong(sight.origin, sight.direction);
      if (met !== null) setChosen(met);
    };
    stage.addEventListener('pointerdown', down);
    stage.addEventListener('pointerup', up);
    return () => {
      stage.removeEventListener('pointerdown', down);
      stage.removeEventListener('pointerup', up);
    };
  }, [session, room]);

  // A new world: the pieces belonged to the one before.
  useEffect(() => {
    if (!session) return;
    const clear = () => {
      room.clear();
      setChosen(null);
    };
    const offs = [session.onReset(clear), session.onEnd(clear)];
    return () => offs.forEach((off) => off());
  }, [session, room]);

  // Which pieces overlap, four times a second. (The app is drawn again only
  // when that changes; the plan keeps its own time, while it is open.)
  const lastLook = useRef(0);
  useARFrame(() => {
    const now = performance.now();
    if (now - lastLook.current < 250) return;
    lastLook.current = now;
    const over = new Set<number>();
    const all = room.getState().filter((p) => !KINDS[p.kind].underfoot);
    const prints = all.length > 1 ? room.footprints() : new Map<number, Array<[number, number]>>();
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const a = prints.get(all[i].id);
        const b = prints.get(all[j].id);
        if (a && b && apart(a, b) === 0) over.add(all[i].id).add(all[j].id);
      }
    }
    setOverlapping((before) => (sameSet(before, over) ? before : over));
  }, store);

  return (
    <>
      <Canvas
        dpr={[1, 2]}
        camera={{ near: 0.02, far: 60 }}
        shadows="percentage"
        gl={{ toneMapping: THREE.NeutralToneMapping }}
        onCreated={({ gl }) => {
          gl.toneMapping = THREE.NeutralToneMapping;
        }}
        style={{ pointerEvents: 'none' }}
      >
        <AR store={store}>
          <Scene room={room} furniture={furniture} pieces={pieces} kind={kind} chosen={chosen} gestures={gestures} overlapping={overlapping} yaw={yaw} />
        </AR>
      </Canvas>
      {createPortal(
        <Panel
          store={store}
          room={room}
          pieces={pieces}
          kind={kind}
          setKind={setKind}
          chosen={chosen}
          choose={setChosen}
          gestures={gestures}
          yaw={yaw}
          overlapping={overlapping}
        />,
        panel,
      )}
    </>
  );
}

function sameSet(a: Set<number>, b: Set<number>): boolean {
  if (a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}

export interface RoomPlanner {
  store: ARStore;
  room: Room;
  /** The furniture's models, loading from the moment the planner starts. */
  furniture: Furniture;
  /** The fingers' helper, once the session is made. */
  gestures(): Gestures | null;
  /** Put the piece chosen in the catalogue down where the outline is (a headset's trigger); its number, or null. */
  putDown(): number | null;
  /** Choose the piece placed that a line meets first (a headset controller's ray, `session.pointer()`); its number, or null where it meets none. */
  chooseAlong(ray: { origin: ArrayLike<number>; direction: ArrayLike<number> } | null): number | null;
  ready: Promise<{ session: ARSession; renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.Camera }>;
}

/**
 * The app: the canvas in `scene` (an element that fills the stage), the
 * panel in `panel`, the session made with `options`, the models fetched from
 * `models` (a folder's address). `ready` waits for the session and for
 * every model.
 */
export function startRoomPlanner({ scene, panel, options, models }: { scene: HTMLElement; panel: HTMLElement; options: AROptions; models: string }): RoomPlanner {
  const store = createAR(options);
  const room = new Room();
  const furniture = new Furniture(new URL(models, document.baseURI).href);
  const shared: Shared = { kind: 'sofa', yaw: 0, gestures: null, choose: null };
  createRoot(scene).render(
    <StrictMode>
      <App store={store} room={room} furniture={furniture} panel={panel} shared={shared} />
    </StrictMode>,
  );
  const putDown = (): number | null => {
    const hit = store.aim;
    const session = store.session;
    if (!hit || !session?.running || session.scaleFrom === 'scene') return null;
    const id = room.add(shared.kind, [hit.position[0], hit.position[1], hit.position[2]], shared.yaw);
    // Chosen, as Place chooses it: the controller can move it at once.
    shared.choose?.(id);
    return id;
  };
  const chooseAlong = (ray: { origin: ArrayLike<number>; direction: ArrayLike<number> } | null): number | null => {
    if (!ray) return null;
    const met = room.pieceAlong(ray.origin, ray.direction);
    if (met !== null) shared.choose?.(met);
    return met;
  };
  const ready = Promise.all([store.ready(), furniture.loaded]).then(([session]) => {
    const parts = store.parts;
    if (!parts) throw new Error('The canvas went before the session was made.');
    return { session, renderer: parts.renderer, scene: parts.scene, camera: parts.camera };
  });
  return { store, room, furniture, gestures: () => shared.gestures, putDown, chooseAlong, ready };
}
