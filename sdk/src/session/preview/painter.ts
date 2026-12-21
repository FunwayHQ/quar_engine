/**
 * Draws the desktop preview's made-up room with WebGL, on a canvas of its
 * own that stands behind the page's canvas as the camera's picture does on
 * a phone; or, in a headset's VR view, on the renderer's own context, into
 * each eye's view before Three.js draws the scene (`drawView`).
 * Everything in it is painted here: no picture is downloaded, and no copy
 * of Three.js is needed.
 */

import { ARSessionError } from '../errors';
import type { Quat, Vec3 } from '../world';
import { BLOCKS, CEILING_Y, FLOOR_Y, ROOM, TABLE } from './room';

const VERTEX = `
attribute vec3 position;
attribute vec3 normal;
attribute vec2 uv;
uniform mat4 projection;
uniform mat4 view;
varying vec3 vNormal;
varying vec2 vUv;
void main() {
  vNormal = normal;
  vUv = uv;
  gl_Position = projection * view * vec4(position, 1.0);
}
`;

const FRAGMENT = `
precision mediump float;
uniform sampler2D map;
uniform float lit;
uniform vec3 sun;
varying vec3 vNormal;
varying vec2 vUv;
void main() {
  vec4 colour = texture2D(map, vUv);
  vec3 n = normalize(vNormal);
  // Light from the window on the left, from the room about, and thrown
  // back up from the floor onto the ceiling.
  float light = 0.62 + 0.18 * (0.5 + 0.5 * n.y) + 0.3 * max(dot(n, sun), 0.0) + 0.2 * max(-n.y, 0.0);
  gl_FragColor = vec4(colour.rgb * mix(1.0, light, lit), colour.a);
}
`;

/** Towards the window's light. */
const SUN: Vec3 = (() => {
  const v: Vec3 = [-0.55, 0.65, 0.15];
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
})();

/** The depth the room is drawn with, whatever the page's camera has: the room is 6 m across. */
const NEAR = 0.05;
const FAR = 30;

type Paint = (c: CanvasRenderingContext2D, size: number, random: () => number) => void;

/** How a part of the room is drawn. */
interface Look {
  /** Its texture's side in pixels (a power of two, so that it can repeat) and how it is painted. */
  size: number;
  paint: Paint;
  /** Shaded by the light (false: as bright as painted, for what is lit from behind). */
  lit: boolean;
  /** Laid over another surface (a rug on the floor): drawn after it, drawn forward. */
  over: boolean;
  /** See-through where its texture is (a shadow). */
  blend: boolean;
  repeat: boolean;
}

/** One draw: every face of the room with one look. */
interface Batch {
  look: Look;
  vertices: Float32Array;
  canvas: HTMLCanvasElement | null;
  texture: WebGLTexture | null;
  buffer: WebGLBuffer | null;
}

/** A pseudo-random sequence, the same every time: the room looks the same in every photo. */
function sequence(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rgb = (r: number, g: number, b: number, a = 1) => `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${a})`;

/** A fine grain over what is painted: every pixel a little lighter or darker. */
function grain(c: CanvasRenderingContext2D, size: number, random: () => number, amount: number): void {
  const image = c.getImageData(0, 0, size, size);
  const data = image.data;
  for (let i = 0; i < data.length; i += 4) {
    const d = (random() - 0.5) * amount;
    data[i] += d;
    data[i + 1] += d;
    data[i + 2] += d;
  }
  c.putImageData(image, 0, 0);
}

function plain(r: number, g: number, b: number, amount = 0): Paint {
  return (c, size, random) => {
    c.fillStyle = rgb(r, g, b);
    c.fillRect(0, 0, size, size);
    if (amount) grain(c, size, random, amount);
  };
}

/** Oak boards 20 cm wide, the texture two metres square; the joints of each row of boards fall where they fall, and repeat. */
const paintFloor: Paint = (c, size, random) => {
  const boards = 10;
  const width = size / boards;
  for (let i = 0; i < boards; i += 1) {
    const x = i * width;
    // Where this row's joints fall, round the tile.
    const joints: number[] = [];
    let at = random() * size * 0.5;
    while (at < size) {
      joints.push(at);
      at += size * (0.35 + random() * 0.45);
    }
    if (!joints.length) joints.push(0);
    for (let j = 0; j < joints.length; j += 1) {
      const start = joints[j];
      const end = j + 1 < joints.length ? joints[j + 1] : joints[0] + size;
      const tone = 0.86 + random() * 0.24;
      const warm = random() * 10;
      for (const offset of [0, -size]) {
        const top = start + offset;
        c.fillStyle = rgb(176 * tone + warm, 128 * tone, 82 * tone - warm / 2);
        c.fillRect(x, top, width, end - start);
        // Grain along the board.
        for (let k = 0; k < 7; k += 1) {
          const gx = x + 3 + random() * (width - 6);
          c.strokeStyle = rgb(92, 58, 32, 0.1 + random() * 0.12);
          c.lineWidth = 0.6 + random() * 1.2;
          c.beginPath();
          c.moveTo(gx, top);
          const wave = (random() - 0.5) * 4;
          c.bezierCurveTo(gx + wave, top + (end - start) / 3, gx - wave, top + (2 * (end - start)) / 3, gx + wave / 2, top + end - start);
          c.stroke();
        }
        c.fillStyle = rgb(66, 42, 24, 0.55);
        c.fillRect(x, top, width, 1.6);
      }
    }
    c.fillStyle = rgb(70, 46, 28, 0.5);
    c.fillRect(x, 0, 1.4, size);
  }
};

/** A woollen rug: a madder field, a navy border with a cream line, a medallion, and small diamonds. */
const paintRug: Paint = (c, size, random) => {
  const field = rgb(122, 46, 44);
  c.fillStyle = rgb(34, 44, 70);
  c.fillRect(0, 0, size, size);
  const border = size * 0.09;
  c.fillStyle = rgb(226, 214, 186);
  c.fillRect(border - 6, border - 6, size - 2 * border + 12, size - 2 * border + 12);
  c.fillStyle = field;
  c.fillRect(border, border, size - 2 * border, size - 2 * border);
  // Small diamonds round the border.
  c.fillStyle = rgb(192, 138, 62);
  const step = size / 16;
  for (let i = 0.5; i < 16; i += 1) {
    for (const [x, y] of [[i * step, border / 2], [i * step, size - border / 2], [border / 2, i * step], [size - border / 2, i * step]]) {
      c.beginPath();
      c.moveTo(x, y - border * 0.28);
      c.lineTo(x + border * 0.2, y);
      c.lineTo(x, y + border * 0.28);
      c.lineTo(x - border * 0.2, y);
      c.closePath();
      c.fill();
    }
  }
  // The medallion: diamonds inside one another.
  const middle = size / 2;
  for (const [reach, colour] of [[0.3, rgb(34, 44, 70)], [0.24, rgb(226, 214, 186)], [0.2, rgb(192, 138, 62)], [0.12, rgb(122, 46, 44)], [0.06, rgb(34, 44, 70)]] as [number, string][]) {
    c.fillStyle = colour;
    c.beginPath();
    c.moveTo(middle, middle - size * reach);
    c.lineTo(middle + size * reach * 0.8, middle);
    c.lineTo(middle, middle + size * reach);
    c.lineTo(middle - size * reach * 0.8, middle);
    c.closePath();
    c.fill();
  }
  grain(c, size, random, 22);
};

/** Painted plaster. */
const paintWall = plain(218, 212, 200, 7);

/** Walnut, the grain along the texture's height. */
const paintWalnut: Paint = (c, size, random) => {
  c.fillStyle = rgb(98, 66, 44);
  c.fillRect(0, 0, size, size);
  for (let k = 0; k < 90; k += 1) {
    const x = random() * size;
    c.strokeStyle = random() < 0.5 ? rgb(62, 40, 26, 0.25) : rgb(140, 100, 70, 0.18);
    c.lineWidth = 0.6 + random() * 2;
    c.beginPath();
    c.moveTo(x, 0);
    const wave = (random() - 0.5) * 14;
    c.bezierCurveTo(x + wave, size / 3, x - wave, (2 * size) / 3, x, size);
    c.stroke();
  }
  grain(c, size, random, 8);
};

/** The view through the window: sky, a few clouds, hills and trees, in a white frame with a cross of glazing bars. */
const paintWindow: Paint = (c, size, random) => {
  const sky = c.createLinearGradient(0, 0, 0, size);
  sky.addColorStop(0, rgb(150, 194, 232));
  sky.addColorStop(1, rgb(220, 235, 246));
  c.fillStyle = sky;
  c.fillRect(0, 0, size, size);
  for (let k = 0; k < 5; k += 1) {
    const x = random() * size;
    const y = size * (0.1 + random() * 0.3);
    c.fillStyle = rgb(255, 255, 255, 0.55);
    for (let p = 0; p < 4; p += 1) {
      c.beginPath();
      c.ellipse(x + (p - 1.5) * size * 0.05, y + (random() - 0.5) * 8, size * 0.06, size * 0.025, 0, 0, Math.PI * 2);
      c.fill();
    }
  }
  c.fillStyle = rgb(128, 156, 146);
  c.beginPath();
  c.moveTo(0, size * 0.72);
  for (let x = 0; x <= size; x += size / 8) c.lineTo(x, size * (0.62 + random() * 0.1));
  c.lineTo(size, size);
  c.lineTo(0, size);
  c.fill();
  c.fillStyle = rgb(64, 104, 70);
  for (let k = 0; k < 26; k += 1) {
    c.beginPath();
    c.ellipse(random() * size, size * (0.8 + random() * 0.08), size * (0.04 + random() * 0.05), size * (0.07 + random() * 0.07), 0, 0, Math.PI * 2);
    c.fill();
  }
  c.fillStyle = rgb(86, 124, 80);
  c.fillRect(0, size * 0.88, size, size * 0.12);
  // The frame, and the glazing bars.
  const frame = size * 0.05;
  c.fillStyle = rgb(244, 243, 238);
  c.fillRect(0, 0, size, frame);
  c.fillRect(0, size - frame, size, frame);
  c.fillRect(0, 0, frame, size);
  c.fillRect(size - frame, 0, frame, size);
  c.fillRect(size / 2 - frame / 2, 0, frame, size);
  c.fillRect(0, size * 0.42 - frame / 3, size, (frame * 2) / 3);
};

/** A print of hills at sunset, in a white mount and a black frame. */
const paintHills: Paint = (c, size) => {
  c.fillStyle = rgb(30, 28, 26);
  c.fillRect(0, 0, size, size);
  const frame = size * 0.035;
  c.fillStyle = rgb(244, 242, 236);
  c.fillRect(frame, frame, size - 2 * frame, size - 2 * frame);
  const m = size * 0.12;
  const w = size - 2 * m;
  const sky = c.createLinearGradient(0, m, 0, size - m);
  sky.addColorStop(0, rgb(240, 200, 140));
  sky.addColorStop(1, rgb(232, 150, 106));
  c.fillStyle = sky;
  c.fillRect(m, m, w, w);
  c.fillStyle = rgb(248, 228, 176);
  c.beginPath();
  c.arc(m + w * 0.66, m + w * 0.42, w * 0.11, 0, Math.PI * 2);
  c.fill();
  for (const [height, colour, bend] of [[0.52, rgb(110, 143, 122), 0.3], [0.64, rgb(80, 111, 98), 0.55], [0.78, rgb(53, 81, 75), 0.2]] as [number, string, number][]) {
    c.fillStyle = colour;
    c.beginPath();
    c.moveTo(m, m + w * (height + 0.06));
    c.bezierCurveTo(m + w * bend, m + w * (height - 0.12), m + w * (bend + 0.3), m + w * (height + 0.1), m + w, m + w * (height - 0.02));
    c.lineTo(m + w, m + w);
    c.lineTo(m, m + w);
    c.closePath();
    c.fill();
  }
};

/** A print of a few shapes, in a thin oak frame. */
const paintShapes: Paint = (c, size) => {
  c.fillStyle = rgb(150, 110, 70);
  c.fillRect(0, 0, size, size);
  const frame = size * 0.04;
  c.fillStyle = rgb(238, 232, 220);
  c.fillRect(frame, frame, size - 2 * frame, size - 2 * frame);
  c.fillStyle = rgb(47, 75, 124);
  c.fillRect(size * 0.2, size * 0.18, size * 0.34, size * 0.5);
  c.fillStyle = rgb(217, 164, 65);
  c.beginPath();
  c.arc(size * 0.62, size * 0.36, size * 0.16, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = rgb(180, 70, 47);
  c.beginPath();
  c.moveTo(size * 0.36, size * 0.82);
  c.lineTo(size * 0.6, size * 0.5);
  c.lineTo(size * 0.82, size * 0.82);
  c.closePath();
  c.fill();
};

/** A painted door with four panels and a handle. */
const paintDoor: Paint = (c, size) => {
  c.fillStyle = rgb(205, 198, 186);
  c.fillRect(0, 0, size, size);
  c.strokeStyle = rgb(150, 142, 130, 0.8);
  c.lineWidth = size * 0.012;
  for (const [x, y, w, h] of [[0.14, 0.06, 0.32, 0.4], [0.54, 0.06, 0.32, 0.4], [0.14, 0.54, 0.32, 0.4], [0.54, 0.54, 0.32, 0.4]]) {
    c.strokeRect(size * x, size * y, size * w, size * h);
  }
  c.fillStyle = rgb(120, 120, 124);
  c.beginPath();
  c.arc(size * 0.08, size * 0.5, size * 0.025, 0, Math.PI * 2);
  c.fill();
};

/** The shadow under the table: soft, darkest in the middle. */
const paintShadow: Paint = (c, size) => {
  const shade = c.createRadialGradient(size / 2, size / 2, size * 0.05, size / 2, size / 2, size / 2);
  shade.addColorStop(0, rgb(0, 0, 0, 0.42));
  shade.addColorStop(0.6, rgb(0, 0, 0, 0.22));
  shade.addColorStop(1, rgb(0, 0, 0, 0));
  c.fillStyle = shade;
  c.fillRect(0, 0, size, size);
};

const look = (size: number, paint: Paint, more: Partial<Look> = {}): Look => ({ size, paint, lit: true, over: false, blend: false, repeat: false, ...more });

const LOOKS = {
  floor: look(512, paintFloor, { repeat: true }),
  rug: look(512, paintRug, { over: true }),
  wall: look(256, paintWall, { repeat: true }),
  ceiling: look(32, plain(236, 234, 228)),
  skirting: look(16, plain(240, 238, 232)),
  walnut: look(256, paintWalnut, { repeat: true }),
  window: look(512, paintWindow, { lit: false, over: true }),
  sill: look(16, plain(244, 243, 238)),
  hills: look(512, paintHills),
  shapes: look(256, paintShapes),
  frame: look(16, plain(36, 32, 28)),
  oak: look(16, plain(150, 110, 70)),
  door: look(256, paintDoor),
  shadow: look(128, paintShadow, { over: true, blend: true }),
};

type LookName = keyof typeof LOOKS;

/** The faces of the room, by look, as they are put together. */
class Faces {
  readonly byLook = new Map<LookName, number[]>();

  /** A rectangle from its corners in order, facing `normal`, with the texture's place at each corner. */
  quad(name: LookName, corners: Vec3[], normal: Vec3, uvs: [number, number][]): void {
    const out = this.byLook.get(name) ?? [];
    this.byLook.set(name, out);
    for (const i of [0, 1, 2, 0, 2, 3]) out.push(...corners[i], ...normal, ...uvs[i]);
  }

  /**
   * A rectangle across `axis` at `at`, facing `facing`, from `(a0, b0)` to
   * `(a1, b1)` along the other two axes; `uv` gives the texture's place at
   * a point of it.
   */
  rect(name: LookName, axis: 0 | 1 | 2, at: number, facing: 1 | -1, a0: number, a1: number, b0: number, b1: number, uv: (p: Vec3) => [number, number]): void {
    const [first, second] = axis === 0 ? [1, 2] : axis === 1 ? [0, 2] : [0, 1];
    const point = (a: number, b: number): Vec3 => {
      const p: Vec3 = [0, 0, 0];
      p[axis] = at;
      p[first] = a;
      p[second] = b;
      return p;
    };
    const corners = [point(a0, b0), point(a1, b0), point(a1, b1), point(a0, b1)];
    const normal: Vec3 = [0, 0, 0];
    normal[axis] = facing;
    this.quad(name, corners, normal, corners.map(uv));
  }

  /** A block's six faces; `front` names the look of the face that faces `frontFacing` along `frontAxis`, if any, with its own texture place. */
  block(name: LookName, min: Vec3, max: Vec3, metres = 1, front?: { name: LookName; axis: 0 | 1 | 2; facing: 1 | -1; uv: (p: Vec3) => [number, number] }): void {
    for (const axis of [0, 1, 2] as const) {
      const [first, second] = axis === 0 ? [1, 2] : axis === 1 ? [0, 2] : [0, 1];
      for (const facing of [-1, 1] as const) {
        const at = facing > 0 ? max[axis] : min[axis];
        const own = front && front.axis === axis && front.facing === facing;
        const uv = own ? front.uv : (p: Vec3): [number, number] => [p[first] / metres, p[second] / metres];
        this.rect(own ? front.name : name, axis, at, facing, min[first], max[first], min[second], max[second], uv);
      }
    }
  }
}

/** Everything the room is made of. */
function buildRoom(): Faces {
  const faces = new Faces();
  const { minX, maxX, minZ, maxZ } = ROOM;
  // The floor, its boards two metres a tile; the ceiling.
  faces.rect('floor', 1, FLOOR_Y, 1, minX, maxX, minZ, maxZ, (p) => [p[0] / 2, p[2] / 2]);
  faces.rect('ceiling', 1, CEILING_Y, -1, minX, maxX, minZ, maxZ, () => [0.5, 0.5]);
  // The walls, and a skirting board along each.
  const wallUv = (along: number) => (p: Vec3): [number, number] => [p[along] / 1.6, -p[1] / 1.6];
  faces.rect('wall', 2, minZ, 1, minX, maxX, FLOOR_Y, CEILING_Y, wallUv(0));
  faces.rect('wall', 2, maxZ, -1, minX, maxX, FLOOR_Y, CEILING_Y, wallUv(0));
  faces.rect('wall', 0, minX, 1, FLOOR_Y, CEILING_Y, minZ, maxZ, wallUv(2));
  faces.rect('wall', 0, maxX, -1, FLOOR_Y, CEILING_Y, minZ, maxZ, wallUv(2));
  const board = 0.08;
  const proud = 0.012;
  faces.block('skirting', [minX, FLOOR_Y, minZ], [maxX, FLOOR_Y + board, minZ + proud]);
  faces.block('skirting', [minX, FLOOR_Y, maxZ - proud], [maxX, FLOOR_Y + board, maxZ]);
  faces.block('skirting', [minX, FLOOR_Y, minZ], [minX + proud, FLOOR_Y + board, maxZ]);
  faces.block('skirting', [maxX - proud, FLOOR_Y, minZ], [maxX, FLOOR_Y + board, maxZ]);

  // The window on the left wall, seen from inside: its left towards +Z.
  const win = { y0: -0.55, y1: 0.75, z0: -3.3, z1: -1.5 };
  faces.rect('window', 0, minX + 0.004, 1, win.y0, win.y1, win.z0, win.z1, (p) => [(win.z1 - p[2]) / (win.z1 - win.z0), (win.y1 - p[1]) / (win.y1 - win.y0)]);
  faces.block('sill', [minX, win.y0 - 0.035, win.z0 - 0.08], [minX + 0.07, win.y0, win.z1 + 0.08]);

  // Two prints on the wall ahead, a few centimetres deep.
  const print = (name: LookName, edge: LookName, x0: number, x1: number, y0: number, y1: number) =>
    faces.block(edge, [x0, y0, minZ], [x1, y1, minZ + 0.025], 1, {
      name,
      axis: 2,
      facing: 1,
      uv: (p) => [(p[0] - x0) / (x1 - x0), (y1 - p[1]) / (y1 - y0)],
    });
  print('hills', 'frame', -1.7, -0.5, -0.25, 0.55);
  print('shapes', 'oak', 0.55, 1.15, -0.05, 0.55);

  // A door on the right wall, seen from inside: its left towards -Z.
  const door = { z0: -1.3, z1: -0.4, y1: FLOOR_Y + 2.05 };
  faces.block('wall', [maxX - 0.02, FLOOR_Y, door.z0], [maxX, door.y1, door.z1], 1.6, {
    name: 'door',
    axis: 0,
    facing: -1,
    uv: (p) => [(p[2] - door.z0) / (door.z1 - door.z0), (door.y1 - p[1]) / (door.y1 - FLOOR_Y)],
  });

  // The rug, and the table on it with its shadow.
  const rug = { x0: -1.2, x1: 1.2, z0: -2.6, z1: -0.8 };
  faces.rect('rug', 1, FLOOR_Y + 0.003, 1, rug.x0, rug.x1, rug.z0, rug.z1, (p) => [(p[0] - rug.x0) / (rug.x1 - rug.x0), (p[2] - rug.z0) / (rug.z1 - rug.z0)]);
  const shade = { x0: TABLE.minX - 0.3, x1: TABLE.maxX + 0.3, z0: TABLE.minZ - 0.3, z1: TABLE.maxZ + 0.3 };
  faces.rect('shadow', 1, FLOOR_Y + 0.006, 1, shade.x0, shade.x1, shade.z0, shade.z1, (p) => [(p[0] - shade.x0) / (shade.x1 - shade.x0), (p[2] - shade.z0) / (shade.z1 - shade.z0)]);
  for (const block of BLOCKS) faces.block('walnut', block.min, block.max, 1);
  return faces;
}

/** The view matrix (world to camera, column by column) of a camera at `p` turned by `q`. */
export function viewMatrix(p: Vec3, q: Quat, out: Float32Array = new Float32Array(16)): Float32Array {
  const [x, y, z, w] = q;
  const r00 = 1 - 2 * (y * y + z * z);
  const r01 = 2 * (x * y - z * w);
  const r02 = 2 * (x * z + y * w);
  const r10 = 2 * (x * y + z * w);
  const r11 = 1 - 2 * (x * x + z * z);
  const r12 = 2 * (y * z - x * w);
  const r20 = 2 * (x * z - y * w);
  const r21 = 2 * (y * z + x * w);
  const r22 = 1 - 2 * (x * x + y * y);
  out.set([
    r00, r01, r02, 0,
    r10, r11, r12, 0,
    r20, r21, r22, 0,
    -(r00 * p[0] + r10 * p[1] + r20 * p[2]),
    -(r01 * p[0] + r11 * p[1] + r21 * p[2]),
    -(r02 * p[0] + r12 * p[1] + r22 * p[2]),
    1,
  ]);
  return out;
}

/** `a * b`, both column by column. */
export function multiply4(a: ArrayLike<number>, b: ArrayLike<number>, out: Float32Array = new Float32Array(16)): Float32Array {
  for (let col = 0; col < 4; col += 1) {
    for (let row = 0; row < 4; row += 1) {
      let sum = 0;
      for (let k = 0; k < 4; k += 1) sum += a[k * 4 + row] * b[col * 4 + k];
      out[col * 4 + row] = sum;
    }
  }
  return out;
}

/** A camera's projection with the room's own depth range (a perspective one; anything else as it is). */
export function roomProjection(projection: ArrayLike<number>, out: Float32Array = new Float32Array(16)): Float32Array {
  for (let i = 0; i < 16; i += 1) out[i] = projection[i];
  if (out[11] === -1) {
    out[10] = -(FAR + NEAR) / (FAR - NEAR);
    out[14] = (-2 * FAR * NEAR) / (FAR - NEAR);
  }
  return out;
}

export class RoomPainter {
  /** The canvas drawn on: its own, or the context's it was given. */
  readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGLRenderingContext | WebGL2RenderingContext;
  /** Drawn on another's context (the renderer's, in a headset's VR view): its state is the owner's, and put back by the owner. */
  private readonly shared: boolean;
  private readonly batches: Batch[] = [];
  private program: WebGLProgram | null = null;
  private place: {
    position: number;
    normal: number;
    uv: number;
    projection: WebGLUniformLocation | null;
    view: WebGLUniformLocation | null;
    map: WebGLUniformLocation | null;
    lit: WebGLUniformLocation | null;
    sun: WebGLUniformLocation | null;
  } | null = null;
  private lost = false;
  private readonly projection = new Float32Array(16);

  /**
   * On a canvas of its own; or, given a context (the renderer's), on that
   * one: the room is then drawn into whatever is bound (`drawView`), and the
   * owner of the context takes stock of its state afterwards (Three.js's
   * `renderer.resetState()`).
   */
  constructor(context?: WebGLRenderingContext | WebGL2RenderingContext) {
    let gl: WebGLRenderingContext | WebGL2RenderingContext | null = context ?? null;
    let canvas: HTMLCanvasElement;
    if (gl) {
      canvas = gl.canvas as HTMLCanvasElement;
    } else {
      canvas = document.createElement('canvas');
      gl = canvas.getContext('webgl', { alpha: false, antialias: true, depth: true, premultipliedAlpha: false, preserveDrawingBuffer: false });
    }
    if (!gl) throw new ARSessionError('This browser cannot draw the made-up room: it has no WebGL.');
    this.canvas = canvas;
    this.gl = gl;
    this.shared = Boolean(context);
    const faces = buildRoom();
    // In order: what lies on other surfaces after them, what shows through last.
    const names = [...faces.byLook.keys()].sort((a, b) => Number(LOOKS[a].over) - Number(LOOKS[b].over) || Number(LOOKS[a].blend) - Number(LOOKS[b].blend));
    let seed = 7;
    for (const name of names) {
      const look = LOOKS[name];
      const painted = document.createElement('canvas');
      painted.width = look.size;
      painted.height = look.size;
      const context2d = painted.getContext('2d');
      if (context2d) look.paint(context2d, look.size, sequence((seed += 101)));
      this.batches.push({ look, vertices: new Float32Array(faces.byLook.get(name) ?? []), canvas: painted, texture: null, buffer: null });
    }
    canvas.addEventListener('webglcontextlost', this.contextLost);
    canvas.addEventListener('webglcontextrestored', this.contextRestored);
    this.build();
  }

  /** The drawing buffer's size in pixels. */
  resize(width: number, height: number): void {
    if (this.shared) return;
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
  }

  /** Draw the room as the camera with this projection (as Three.js keeps it) and view sees it. */
  draw(projection: ArrayLike<number>, view: Float32Array): void {
    const { gl } = this;
    if (this.lost || !this.place || !this.program) return;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0.86, 0.85, 0.83, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.drawRoom(projection, view);
  }

  /**
   * On a shared context: everything in the framebuffer bound cleared (its
   * colour to the room's, its depth and stencil as new), with what the
   * owner may have left set that a clear or the room's drawing heeds set
   * as the room wants it. Call once a frame, before `drawView`. Whether the
   * room can be drawn.
   */
  clearShared(): boolean {
    const { gl } = this;
    if (this.lost || !this.place || !this.program || gl.isContextLost()) return false;
    const two = isWebGL2(gl) ? gl : null;
    two?.bindVertexArray(null);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    if (two) two.disable(two.RASTERIZER_DISCARD);
    gl.colorMask(true, true, true, true);
    gl.depthMask(true);
    gl.stencilMask(0xff);
    gl.depthRange(0, 1);
    gl.blendEquation(gl.FUNC_ADD);
    gl.clearColor(0.86, 0.85, 0.83, 1);
    gl.clearDepth(1);
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    return true;
  }

  /**
   * One view of the room into the framebuffer bound, within `viewport`
   * (x, y, width, height in its pixels), without clearing: a headset's eye.
   * `projection` is the view's own (the room's depth range is put in it),
   * `view` the world to the eye.
   */
  drawView(projection: ArrayLike<number>, view: Float32Array, viewport: readonly [number, number, number, number]): void {
    if (this.lost || !this.place || !this.program) return;
    const { gl } = this;
    gl.viewport(viewport[0], viewport[1], viewport[2], viewport[3]);
    this.drawRoom(projection, view);
  }

  private drawRoom(projection: ArrayLike<number>, view: Float32Array): void {
    const { gl, place, program } = this;
    if (!place || !program) return;
    gl.useProgram(program);
    gl.uniformMatrix4fv(place.projection, false, roomProjection(projection, this.projection));
    gl.uniformMatrix4fv(place.view, false, view);
    gl.uniform3fv(place.sun, SUN);
    gl.uniform1i(place.map, 0);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);
    gl.activeTexture(gl.TEXTURE0);
    gl.enableVertexAttribArray(place.position);
    gl.enableVertexAttribArray(place.normal);
    gl.enableVertexAttribArray(place.uv);
    for (const batch of this.batches) {
      if (!batch.buffer || !batch.texture || !batch.vertices.length) continue;
      const { look } = batch;
      if (look.over) {
        // Drawn forward of the surface it lies on.
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(-1, -4);
      } else {
        gl.disable(gl.POLYGON_OFFSET_FILL);
      }
      if (look.blend) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
      } else {
        gl.disable(gl.BLEND);
        gl.depthMask(true);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, batch.buffer);
      gl.vertexAttribPointer(place.position, 3, gl.FLOAT, false, 32, 0);
      gl.vertexAttribPointer(place.normal, 3, gl.FLOAT, false, 32, 12);
      gl.vertexAttribPointer(place.uv, 2, gl.FLOAT, false, 32, 24);
      gl.bindTexture(gl.TEXTURE_2D, batch.texture);
      gl.uniform1f(place.lit, look.lit ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, batch.vertices.length / 8);
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    if (this.shared) {
      // The default vertex array as it was found.
      gl.disableVertexAttribArray(place.position);
      gl.disableVertexAttribArray(place.normal);
      gl.disableVertexAttribArray(place.uv);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
    }
  }

  dispose(): void {
    const { gl } = this;
    this.canvas.removeEventListener('webglcontextlost', this.contextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.contextRestored);
    for (const batch of this.batches) {
      if (batch.buffer) gl.deleteBuffer(batch.buffer);
      if (batch.texture) gl.deleteTexture(batch.texture);
      batch.buffer = null;
      batch.texture = null;
    }
    if (this.program) gl.deleteProgram(this.program);
    this.program = null;
    this.place = null;
    // Another's context and canvas are the owner's to keep.
    if (this.shared) return;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.canvas.remove();
  }

  /** The program, the buffers and the textures: at first, and again after the context was lost. */
  private build(): void {
    const { gl } = this;
    const shader = (type: number, source: string): WebGLShader => {
      const made = gl.createShader(type);
      if (!made) throw new ARSessionError('The made-up room could not be drawn (no shader).');
      gl.shaderSource(made, source);
      gl.compileShader(made);
      if (!gl.getShaderParameter(made, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        throw new ARSessionError(`The made-up room could not be drawn: ${gl.getShaderInfoLog(made) ?? 'its shader did not compile'}.`);
      }
      return made;
    };
    const program = gl.createProgram();
    if (!program) return;
    gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new ARSessionError(`The made-up room could not be drawn: ${gl.getProgramInfoLog(program) ?? 'its program did not link'}.`);
    }
    this.program = program;
    this.place = {
      position: gl.getAttribLocation(program, 'position'),
      normal: gl.getAttribLocation(program, 'normal'),
      uv: gl.getAttribLocation(program, 'uv'),
      projection: gl.getUniformLocation(program, 'projection'),
      view: gl.getUniformLocation(program, 'view'),
      map: gl.getUniformLocation(program, 'map'),
      lit: gl.getUniformLocation(program, 'lit'),
      sun: gl.getUniformLocation(program, 'sun'),
    };
    const anisotropy = gl.getExtension('EXT_texture_filter_anisotropic');
    if (this.shared) {
      // Pictures read as they are, whatever the owner left set for its own.
      const two = isWebGL2(gl) ? gl : null;
      if (two) {
        two.bindBuffer(two.PIXEL_UNPACK_BUFFER, null);
        two.pixelStorei(two.UNPACK_ROW_LENGTH, 0);
        two.pixelStorei(two.UNPACK_SKIP_ROWS, 0);
        two.pixelStorei(two.UNPACK_SKIP_PIXELS, 0);
        two.pixelStorei(two.UNPACK_IMAGE_HEIGHT, 0);
      }
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL);
      gl.activeTexture(gl.TEXTURE0);
    }
    for (const batch of this.batches) {
      batch.buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, batch.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, batch.vertices, gl.STATIC_DRAW);
      batch.texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, batch.texture);
      if (batch.canvas) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, batch.canvas);
      const wrap = batch.look.repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      if (anisotropy) {
        const most = gl.getParameter(anisotropy.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number;
        gl.texParameterf(gl.TEXTURE_2D, anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, most));
      }
    }
  }

  private readonly contextLost = (event: Event): void => {
    // Ask for it back (on another's canvas, its owner does); until then nothing is drawn.
    if (!this.shared) event.preventDefault();
    this.lost = true;
  };

  private readonly contextRestored = (): void => {
    this.lost = false;
    for (const batch of this.batches) {
      batch.buffer = null;
      batch.texture = null;
    }
    this.build();
  };
}

/** Whether a context is WebGL 2's (where `WebGL2RenderingContext` is known at all). */
function isWebGL2(gl: WebGLRenderingContext | WebGL2RenderingContext): gl is WebGL2RenderingContext {
  return typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
}
