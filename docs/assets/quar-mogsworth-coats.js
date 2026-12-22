/* Mogsworth's coats: what colour his hair is at each place of him at rest. No Three.js here. */
import { HEAD_AT, HEAD_SIZE as HS, EYE as EYE_, buildBody } from './quar-mogsworth-body.js?v=6c9c57fbd1';
import { CALLS, makeCall, makeHiss, makePurr } from './quar-mogsworth-voice.js?v=6c9c57fbd1';

/** The head's measures as they are written here, before it was made larger. */
const EYE = { at: EYE_.at.map((v) => v / HS), r: EYE_.r / HS };

const hash = (x, y, z) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
export function noise(x, y, z) {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const f = (t) => t * t * (3 - 2 * t);
  const [u, v, w] = [f(x - i), f(y - j), f(z - k)];
  const m = (a, b, t) => a + (b - a) * t;
  const row = (dj, dk) => m(hash(i, j + dj, k + dk), hash(i + 1, j + dj, k + dk), u);
  return m(m(row(0, 0), row(1, 0), v), m(row(0, 1), row(1, 1), v), w) * 2 - 1;
}
const step = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const hex = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255].map((v) => (v / 255) ** 2.2);

/** How dark a mackerel tabby's marking is at a place (0 to 1). */
export function stripes(x, y, z) {
  const ax = Math.abs(x);
  const side = x < 0 ? 7.3 : 0;
  const h = [ax / HS, (y - HEAD_AT[1]) / HS, (z - HEAD_AT[2]) / HS];
  const wob = noise(x * 28 + 3, y * 28, z * 28) * 0.012 + noise(x * 70 + side, y * 70, z * 70) * 0.0045;
  let d = 0;
  if (z > 0.152 && y > 0.226) {
    // The head: the M on the brow, lines back over the crown, the two from the eye across the cheek.
    const [hx, hy, hz] = h;
    const crown = step(0.012, 0.024, hy);
    for (const [at, wide] of [[0, 0.0022], [0.0072, 0.0021], [0.0145, 0.0022]]) {
      const bend = at + Math.max(0, 0.022 - hz) * (at * 9) * 0.35;
      d = Math.max(d, crown * (1 - step(wide * 0.6, wide * 1.7, Math.abs(hx - bend - wob * 0.12))) * (at ? 1 : 0.75 * step(0.018, 0.028, hy)));
    }
    // The M's middle: down to the bridge.
    d = Math.max(d, 0.75 * (1 - step(0.0012, 0.004, Math.abs(hy - 0.0165 - Math.abs(hx - 0.007) * 0.55 - wob * 0.12))) * (1 - step(0.013, 0.019, hx)) * step(0.02, 0.028, hz));
    const back = EYE.at[2] + 0.001 - hz;
    const from = [0.004, -0.0125];
    from.forEach((down, i) => {
      const line = down - back * (i ? 0.36 : 0.1) + Math.sin(back * 90) * 0.001;
      d = Math.max(d, (1 - step(0.0011, 0.0034, Math.abs(hy - line - wob * 0.12))) * step(0.004, 0.01, back) * step(0.02, 0.028, hx) * (1 - step(0.046, 0.06, back)));
    });
    return d * 0.95;
  }
  // The line along the back, and the bars down his sides from it.
  const top = step(0.228, 0.246, y + wob * 0.3);
  if (z < 0.17 && z > -0.15) d = Math.max(d, top * (1 - step(0.004, 0.011, ax + wob * 0.2)));
  const lean = z + (0.24 - y) * 0.22 + wob;
  const bars = Math.cos((lean / 0.0275) * Math.PI * 2 + noise(x * 9 + side, y * 14, z * 9) * 2.2);
  const wide = 0.42 + 0.42 * noise(x * 20 + side, y * 17, z * 20);
  const flank = step(0.145, 0.175, y) * (1 - step(0.13, 0.152, z)) * (1 - step(0.095, 0.115, z) * (1 - step(0.195, 0.215, y)));
  d = Math.max(d, flank * step(wide, wide + 0.4, bars) * (0.72 + 0.28 * noise(x * 40, y * 25 + side, z * 40)));
  // Rings round the legs, and the tail.
  if (y < 0.165) {
    const ring = Math.cos(((y + wob * 0.9 + (z > 0 ? 0 : -0.02 + z * 0.35)) / 0.0235) * Math.PI * 2);
    d = Math.max(d, 0.85 * step(0.4, 0.85, ring) * (1 - step(0.14, 0.165, y)) * step(0.03, 0.05, y) * (0.55 + 0.45 * step(0.02, 0.036, ax)));
  }
  if (z < -0.15) {
    const ring = Math.cos(((z + wob * 0.6) / 0.034) * Math.PI * 2);
    d = Math.max(d * step(-0.2, -0.16, z), step(-0.05, 0.4, ring), step(-0.395, -0.41, z));
  }
  return d;
}

/** Where a cat is pale: chin, muzzle, round the eyes, throat, belly, inside the legs. */
function pale(x, y, z) {
  const ax = Math.abs(x);
  const h = [ax / HS, (y - HEAD_AT[1]) / HS, (z - HEAD_AT[2]) / HS];
  const wob = noise(x * 40, y * 40, z * 40) * 0.006;
  let head = 0;
  if (z > 0.15 && y > 0.22) {
    head = step(-0.0105, -0.0175, h[1] + wob * 0.4) * step(0.012, 0.028, h[2]);
    head = Math.max(head, step(-0.012, -0.026, h[1] + wob * 0.5) * step(-0.03, -0.005, h[2]) * (1 - step(0.018, 0.03, h[0])));
    const eye = Math.hypot(h[0] - EYE.at[0], h[1] - EYE.at[1], h[2] - EYE.at[2]);
    head = Math.max(head, 0.75 * (1 - step(EYE.r * 1.12, EYE.r * 1.5, eye + wob * 0.3)));
  }
  let p = z > -0.13 ? step(0.165, 0.148, y + wob) * (1 - step(0.02, 0.034, ax)) * step(0.1, 0.13, y) * 0.8 : 0;
  p = Math.max(p, z > 0.09 ? 0.6 * step(0.235, 0.19, y - (z - 0.13) * 0.5 + wob) * (1 - step(0.012, 0.032, ax + wob)) * step(0.13, 0.15, y) : 0);
  return Math.max(p, head);
}

const TABBY = (base, dark, light) => (x, y, z) => {
  const s = stripes(x, y, z);
  const p = pale(x, y, z);
  const warm = 0.5 + 0.5 * noise(x * 16, y * 16, z * 16);
  let c = mix(base[0], base[1], warm * 0.7 + 0.3 * step(0.2, 0.245, y));
  c = mix(c, light, p);
  return mix(c, dark, s * (1 - 0.75 * p) * 0.84);
};
export const COATS = {
  tabby: {
    name: 'Grey tabby', eyes: [0x98a052, 0x5f7038, 0xc9a94e], leather: 0xb5776c, rim: 0x2a1f1d, pads: 0x4a3a38, ear: 0xe8c0b4, whiskers: 0xffffff,
    at: TABBY([hex(0xb4aba0), hex(0x9a9187)], hex(0x2b2624), hex(0xefe7da)),
  },
  ginger: {
    name: 'Ginger', tuft: 0xf6e6cf, eyes: [0xd59a2c, 0x9a5c17, 0xf0cf66], leather: 0xd98d80, rim: 0x8a5146, pads: 0xd9948a, ear: 0xefc2b4, whiskers: 0xffffff,
    at: TABBY([hex(0xe0ad78), hex(0xd1955f)], hex(0xa65a26), hex(0xf5e6cf)),
  },
  black: {
    name: 'Black', tuft: 0x8a817c, eyes: [0xd9b13a, 0x9d7a1c, 0xf3e08a], leather: 0x241f20, rim: 0x141112, pads: 0x2a2425, ear: 0x6f5a58, whiskers: 0xd8d4d2,
    at: (x, y, z) => mix(hex(0x363033), hex(0x4a3f3c), 0.5 + 0.5 * noise(x * 14, y * 14, z * 14)),
  },
  tuxedo: {
    name: 'Black and white', eyes: [0x9dbb58, 0x5a8034, 0xd6dc7a], leather: 0xd48a80, rim: 0x1d1718, pads: 0xc98f88, ear: 0xe2b4aa, whiskers: 0xffffff,
    at: (x, y, z) => {
      const ax = Math.abs(x);
      const wob = noise(x * 34 + 5, y * 34, z * 34) * 0.008 + noise(x * 90, y * 90, z * 90) * 0.0025;
      const h = [ax / HS, (y - HEAD_AT[1]) / HS, (z - HEAD_AT[2]) / HS];
      let w = 0;
      // Socks, longer behind; the bib; a blaze that widens over the muzzle; the belly.
      w = Math.max(w, step(z > 0 ? 0.05 : 0.1, z > 0 ? 0.044 : 0.093, y + wob * (z > 0 ? 1 : 1.5)));
      if (z > 0.055 && y < 0.252) w = Math.max(w, step(0.031, 0.025, ax + wob + Math.max(0, y - 0.215) * 0.35) * step(0.05, 0.075, z) * step(0.245, 0.232, y - (z - 0.14) * 0.3));
      if (z > 0.16 && y > 0.23) {
        w = Math.max(w, step(0.0014, 0, h[0] + wob * 0.5 - (0.0035 + 0.018 * step(0.004, -0.018, h[1]))) * step(0.0, 0.016, h[2]) * step(0.026, 0.018, h[1]));
        w = Math.max(w, step(-0.0185, -0.0215, h[1] + wob * 0.4));
      }
      w = Math.max(w, step(0.17, 0.16, y + wob) * step(0.026, 0.02, ax) * step(0.115, 0.125, y));
      return mix(mix(hex(0x343033), hex(0x453d3e), 0.5 + 0.5 * noise(x * 14, y * 14, z * 14)), hex(0xf3efe8), w);
    },
  },
  siamese: {
    name: 'Siamese', tuft: 0xa08d7c, eyes: [0x5b97d6, 0x2f62a8, 0xa9d3f5], leather: 0x3a2826, rim: 0x2a1c1b, pads: 0x4a3533, ear: 0x8a6a62, whiskers: 0xf2ece6,
    at: (x, y, z) => {
      const wob = noise(x * 20, y * 20, z * 20) * 0.012;
      const h = [Math.abs(x) / HS, (y - HEAD_AT[1]) / HS, (z - HEAD_AT[2]) / HS];
      // Dark where he is cool: the mask, the ears, the feet, the tail.
      let d = step(0.105, 0.035, y + wob - (z < 0 ? 0.02 : 0));
      d = Math.max(d, step(-0.15, -0.21, z + wob));
      if (z > 0.16 && y > 0.23) {
        d = Math.max(d, step(0.034, 0.017, Math.hypot(h[0] * 0.95, h[1] + 0.004, (h[2] - 0.034) * 0.75) + wob * 0.3));
        d = Math.max(d, step(0.032, 0.045, h[1]));
      }
      const body = mix(hex(0xeadcc6), hex(0xc9b092), step(0.2, 0.25, y + wob) * 0.8);
      return mix(body, hex(0x3a2822), d * 0.96);
    },
  },
};

/** The two boxes of him his coat is baked into: all of him, and his head finer. */
export const BOXES = {
  body: { from: [-0.072, -0.004, -0.452], size: [0.144, 0.376, 0.752], n: [40, 104, 208] },
  head: { from: [-0.066, 0.232, 0.147], size: [0.132, 0.136, 0.13], n: [88, 90, 88] },
};
export function bake(coat, box) {
  const [nx, ny, nz] = box.n;
  const out = new Uint8Array(nx * ny * nz * 4);
  let o = 0;
  for (let k = 0; k < nz; k += 1) for (let j = 0; j < ny; j += 1) for (let i = 0; i < nx; i += 1) {
    const c = COATS[coat].at(box.from[0] + ((i + 0.5) / nx) * box.size[0], box.from[1] + ((j + 0.5) / ny) * box.size[1], box.from[2] + ((k + 0.5) / nz) * box.size[2]);
    for (let n = 0; n < 3; n += 1) out[o + n] = Math.round(255 * Math.max(0, Math.min(1, c[n])) ** (1 / 2.2));
    out[o + 3] = 255;
    o += 4;
  }
  return out;
}

/** A block of hair ends: how far each place is from the nearest hair, which hair, and how long it is. It tiles. */
export function hairs(n = 64, cells = 16) {
  const out = new Uint8Array(n * n * n * 4);
  const at = (i, j, k) => {
    const w = (v) => ((v % cells) + cells) % cells;
    return [hash(w(i) + 11, w(j) + 5, w(k)), hash(w(i), w(j) + 23, w(k) + 7), hash(w(i) + 3, w(j), w(k) + 31), hash(w(i) + 41, w(j) + 1, w(k) + 2)];
  };
  const seeds = [];
  for (let k = 0; k < cells; k += 1) for (let j = 0; j < cells; j += 1) for (let i = 0; i < cells; i += 1) seeds.push(at(i, j, k));
  const w = (v) => (v + cells) % cells;
  let o = 0;
  const s = cells / n;
  for (let k = 0; k < n; k += 1) for (let j = 0; j < n; j += 1) for (let i = 0; i < n; i += 1) {
    const [x, y, z] = [(i + 0.5) * s, (j + 0.5) * s, (k + 0.5) * s];
    const [a, b, c] = [Math.floor(x), Math.floor(y), Math.floor(z)];
    let best = 9; let who = null;
    for (let dk = -1; dk < 2; dk += 1) for (let dj = -1; dj < 2; dj += 1) for (let di = -1; di < 2; di += 1) {
      const one = seeds[w(a + di) + cells * (w(b + dj) + cells * w(c + dk))];
      const d = (a + di + one[0] - x) ** 2 + (b + dj + one[1] - y) ** 2 + (c + dk + one[2] - z) ** 2;
      if (d < best) { best = d; who = one; }
    }
    out[o] = Math.min(255, Math.sqrt(best) * 255);
    out[o + 1] = who[3] * 255;
    out[o + 2] = who[0] * 255;
    out[o + 3] = 255;
    o += 4;
  }
  return out;
}

/** At most this many points to a buffer: some graphics chips draw larger ones wrongly. */
export const PIECE_MOST = 16384;
/** A skin cut into pieces, each with buffers of its own. */
export function inPieces(skin) {
  const pieces = [];
  let to = new Map(); let from = []; let index = [];
  const done = () => {
    if (!index.length) return;
    const pick = (list, n, Kind) => { const out = new Kind(from.length * n); from.forEach((v, i) => { for (let k = 0; k < n; k += 1) out[i * n + k] = list[v * n + k]; }); return out; };
    pieces.push({ position: pick(skin.position, 3, Float32Array), normal: pick(skin.normal, 3, Float32Array), comb: pick(skin.comb, 3, Float32Array), about: pick(skin.about, 4, Float32Array), bones: pick(skin.bones, 4, Uint8Array), weights: pick(skin.weights, 4, Float32Array), index: new Uint16Array(index) });
    to = new Map(); from = []; index = [];
  };
  for (let t = 0; t < skin.index.length; t += 3) {
    if (from.length > PIECE_MOST - 3) done();
    for (let k = 0; k < 3; k += 1) { const v = skin.index[t + k]; let at = to.get(v); if (at === undefined) { at = from.length; to.set(v, at); from.push(v); } index.push(at); }
  }
  done();
  return pieces;
}
/** All that takes time to make: his skin (and a coarser one, for his shadow and for further off), his coat, his hair and his voice. */
export function makeAll({ coat = 'tabby', rate = 44100, fine = 1.15 } = {}) {
  const calls = {};
  for (const kind of Object.keys(CALLS)) calls[kind] = [1, 2, 3].map((seed) => makeCall(kind, rate, seed));
  return { skin: inPieces(buildBody({ fine })), plain: inPieces(buildBody({ fine: 2.1 })), hair: hairs(), coat: bakeBoth(coat), sounds: { rate, calls, hiss: makeHiss(rate), purr: makePurr(rate) } };
}
export const bakeBoth = (id) => ({ id, body: bake(id, BOXES.body), head: bake(id, BOXES.head) });
const buffersOf = (o, out = new Set()) => { if (ArrayBuffer.isView(o)) out.add(o.buffer); else if (o && typeof o === 'object') for (const v of Object.values(o)) buffersOf(v, out); return out; };
/** The same in a worker, this very file; on the page where that fails. `ask` makes another coat later. */
export function maker() {
  let worker = null; let next = 0; const waiting = new Map();
  try {
    worker = new Worker(import.meta.url, { type: 'module', name: 'quar-mogsworth' });
    worker.onmessage = ({ data }) => { waiting.get(data.id)?.[0](data.made); waiting.delete(data.id); };
    worker.onerror = () => { worker = null; for (const [, [, fail]] of waiting) fail(); waiting.clear(); };
  } catch { worker = null; }
  const ask = (what, options, here) => (worker ? new Promise((done, fail) => { next += 1; waiting.set(next, [done, fail]); worker.postMessage({ id: next, what, options }); }).catch(() => here()) : Promise.resolve().then(here));
  return { all: (options) => ask('all', options, () => makeAll(options)), coat: (id) => ask('coat', id, () => bakeBoth(id)) };
}
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope && self.name === 'quar-mogsworth') {
  self.onmessage = ({ data: { id, what, options } }) => { const made = what === 'all' ? makeAll(options) : bakeBoth(options); self.postMessage({ id, made }, [...buffersOf(made)]); };
}
