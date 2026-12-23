/** What the shoes are made of: knit, leather, canvas, foam, rubber, laces. Every pattern is worked out here, in metres, and wraps round. */

import { pictureTexture } from './quar-shared.js?v=66e4bd7ac0';

const SIZE = 256;

/** Noise that wraps round at 1, of `cells` cells. */
function noise(seed, cells) {
  let a = seed >>> 0;
  const rand = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const v = Float32Array.from({ length: cells * cells }, rand);
  return (x, y) => {
    const [fx, fy] = [(((x % 1) + 1) % 1) * cells, (((y % 1) + 1) % 1) * cells];
    const [i, j] = [Math.floor(fx), Math.floor(fy)];
    const [u, w] = [fx - i, fy - j].map((t) => t * t * (3 - 2 * t));
    const at = (p, q) => v[(q % cells) * cells + (p % cells)];
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - w) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * w;
  };
}

/** Cells like leather's, wrapping round: how far a place is from the nearest edge between two of them. */
function cells(seed, count) {
  const r = noise(seed, count);
  const q = noise(seed + 9, count);
  const centre = (i, j) => { const [a, b] = [((i % count) + count) % count, ((j % count) + count) % count]; return [i + 0.15 + 0.7 * r(a / count, b / count), j + 0.15 + 0.7 * q(a / count, b / count)]; };
  return (x, y) => {
    const [fx, fy] = [x * count, y * count];
    let [first, second] = [9, 9];
    for (let j = -1; j <= 1; j += 1) for (let i = -1; i <= 1; i += 1) {
      const [cx, cy] = centre(Math.floor(fx) + i, Math.floor(fy) + j);
      const d = Math.hypot(cx - fx, cy - fy);
      if (d < first) { second = first; first = d; } else if (d < second) second = d;
    }
    return Math.min(1, (second - first) * 1.8);
  };
}

const HEIGHTS = {
  // Rows of stitches, each a V, as a machine knits them.
  knit: () => {
    const fuzz = noise(3, 128);
    return (x, y) => {
      const [i, j] = [x * 14, y * 18];
      const u = (i % 1) - 0.5;
      const v = ((j + Math.abs(u) * 1.3) % 1) - 0.5;
      const leg = Math.max(0, 1 - ((Math.abs(Math.abs(u) - 0.24) / 0.24) ** 2)) * Math.max(0, 1 - (v / 0.56) ** 2);
      return Math.sqrt(leg) * 0.95 + fuzz(x, y) * 0.12;
    };
  },
  leather: () => {
    const [big, small, fine] = [cells(5, 22), cells(11, 47), noise(7, 128)];
    return (x, y) => 0.62 * Math.sqrt(big(x, y)) + 0.28 * Math.sqrt(small(x, y)) + 0.08 * fine(x, y);
  },
  canvas: () => {
    const fuzz = noise(13, 128);
    return (x, y) => {
      const [i, j] = [x * 24, y * 24];
      const over = (Math.floor(i) + Math.floor(j)) % 2 === 0;
      const [u, v] = [(i % 1) - 0.5, (j % 1) - 0.5];
      const thread = over ? (1 - (2 * u) ** 2) * (1 - 0.5 * (2 * v) ** 2) : (1 - (2 * v) ** 2) * (1 - 0.5 * (2 * u) ** 2);
      return Math.sqrt(Math.max(0, thread)) * 0.9 + fuzz(x, y) * 0.16;
    };
  },
  // Cords side by side, as stretch is woven.
  elastic: () => { const fuzz = noise(41, 128); return (x, y) => { const u = ((x * 10) % 1) - 0.5; const v = ((y * 40) % 1) - 0.5; return Math.sqrt(1 - (2 * u) ** 2) * (0.75 + 0.2 * (1 - (2 * v) ** 2)) + 0.08 * fuzz(x, y); }; },
  foam: () => { const [a, b] = [cells(21, 40), noise(23, 128)]; return (x, y) => 0.25 * a(x, y) + 0.1 * b(x, y); },
  rubber: () => { const [a, b] = [noise(31, 64), noise(33, 128)]; return (x, y) => 0.16 * a(x, y) + 0.14 * b(x, y); },
  // A flat plait, as laces are.
  lace: () => (x, y) => {
    const [i, j] = [x * 6, y * 6];
    const way = Math.floor(i) % 2 === 0 ? 1 : -1;
    const v = (((j + way * (i % 1) * 0.9) % 1) + 1) % 1;
    return Math.sqrt(Math.max(0, (1 - (2 * ((i % 1) - 0.5)) ** 2) * (1 - (2 * (v - 0.5)) ** 2)));
  },
};

/** How large a pattern's tile is, in metres, and how deep it is cut. */
const TILE = { knit: [0.032, 5], leather: [0.036, 2.4], canvas: [0.02, 3.4], foam: [0.03, 1.6], rubber: [0.03, 1.2], lace: [0.012, 3], elastic: [0.02, 4] };

const made = new Map();

/** A stuff's bumps as a normal map, and its hollows as shade, both made once. */
export function stuff(THREE, name) {
  if (made.has(name)) return made.get(name);
  const height = HEIGHTS[name]();
  const [tile, depth] = TILE[name];
  const h = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) h[y * SIZE + x] = height(x / SIZE, y / SIZE);
  const paint = (put) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    const ctx = canvas.getContext('2d');
    const image = ctx.createImageData(SIZE, SIZE);
    for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) { const k = y * SIZE + x; image.data.set(put(x, y, k), k * 4); }
    ctx.putImageData(image, 0, 0);
    const texture = pictureTexture(THREE, canvas);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(1 / tile, 1 / tile);
    texture.anisotropy = 8;
    return texture;
  };
  const at = (x, y) => h[((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE)];
  const normalMap = paint((x, y) => {
    const [dx, dy] = [(at(x + 1, y) - at(x - 1, y)) * depth, (at(x, y + 1) - at(x, y - 1)) * depth];
    const l = Math.hypot(dx, dy, 1);
    // (A canvas has its first row at the top, a texture at the bottom.)
    return [(-dx / l) * 127.5 + 127.5, (dy / l) * 127.5 + 127.5, (1 / l) * 127.5 + 127.5, 255];
  });
  normalMap.colorSpace = THREE.NoColorSpace;
  const map = paint((x, y, k) => { const v = 255 * (0.62 + 0.38 * Math.min(1, h[k])); return [v, v, v, 255]; });
  const one = { normalMap, map };
  made.set(name, one);
  return one;
}

let badgeMade = null;

/** QUAR's badge, as its icon has it: the white mark on violet. */
export function badge(THREE) {
  if (badgeMade) return badgeMade;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const k = 256 / 204;
  const violet = ctx.createLinearGradient(256, 0, 0, 256);
  violet.addColorStop(0, '#7b3fe4');
  violet.addColorStop(1, '#a855e0');
  ctx.fillStyle = violet;
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = '#ffffff';
  for (const [wide, high, x, y] of [[32, 150, -36, 0], [32, 150, 36, 0], [104, 32, 0, -59]]) ctx.fillRect((102 + x - wide / 2) * k, (102 - y - high / 2) * k, wide * k, high * k);
  badgeMade = pictureTexture(THREE, canvas);
  badgeMade.anisotropy = 8;
  badgeMade.colorSpace = THREE.SRGBColorSpace;
  return badgeMade;
}
