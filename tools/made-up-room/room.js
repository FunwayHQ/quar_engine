/**
 * The furnished room of the site's demos as it was designed, for a launch
 * film: a flat in late afternoon. Same bones as the SDK's painted room
 * (`sdk/src/session/preview/room.ts`), so that every demo lands where it
 * always does: the floor at -1.5, a room 6 by 6 by 2.6 m, the table's top 1.2
 * by 0.8 m at -0.75. Only what is seen is different.
 *
 * Runs in a page (serve.mjs). Its light is worked out once (bake.mjs,
 * bake-worker.js) and kept in work/bake; here it is only read. Textures and
 * models are Poly Haven's (CC0), fetched by fetch.mjs; the picture on the
 * wall is painted here. The demos do not load this, but the one file that
 * pack.mjs and thin.mjs make of it.
 */
import * as THREE from '/__room/three.js';
import { GLTFLoader } from '/__room/GLTFLoader.js';

export const F = -1.5;
export const C = 1.1;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** The window in the left wall: from the floor nearly to the ceiling. */
export const WINDOW = { z0: -3.7, z1: -0.5, y0: F + 0.02, y1: 0.95 };
/** Towards the sun, low and behind the phone's left: its light falls on the wall ahead, clear of where the demos stand. */
export const SUN = V(-0.55, 0.52, 0.62).normalize();
export const SUN_COLOUR = [30, 22.5, 14.5];
export const SKY = { horizon: [13, 13.4, 14.2], zenith: [6.5, 8.6, 12.5], ground: [3.2, 3.4, 2.6] };
/** Emitters sampled directly by the bake: the strip hidden above the wall ahead, and the lamp's globe. */
export const COVE = { x0: -3, x1: 3, z0: -4.48, z1: -4.36, y: 1.235, colour: [46, 34, 21.5] };
/** A broad soft light behind the phone, as a photographer would bounce one: what faces the camera is not left dark. */
export const FILL = { x0: -0.7, x1: 2.6, y0: -1.0, y1: 0.95, z: 1.48, colour: [1.7, 1.6, 1.48] };
export const LAMP = { at: [2.2, 0.27, -3.55], r: 0.1, colour: [60, 44, 27] };
/** A small globe on the shelves behind the phone. */
export const GLOBE = { at: [-0.8, F + 1.655, 1.3], r: 0.09, colour: [30, 21, 12.5] };

const loadTexture = (url, { srgb = false, repeat = [1, 1], turn = 0, filter = null } = {}) => new Promise((resolve, reject) => {
  new THREE.TextureLoader().load(url, (t) => {
    if (filter) {
      const c = document.createElement('canvas');
      c.width = t.image.width; c.height = t.image.height;
      const g = c.getContext('2d');
      g.filter = filter; g.drawImage(t.image, 0, 0);
      t.image = c;
    }
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(...repeat);
    t.rotation = turn;
    t.anisotropy = 16;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    resolve(t);
  }, undefined, reject);
});

async function surface(id, { repeat, turn = 0, colour = 0xffffff, roughness = 1, normal = 1, filter = null }) {
  const at = (kind) => `/__room/assets/tex/${id}_${kind}.jpg`;
  const [map, normalMap, roughnessMap] = await Promise.all([
    loadTexture(at('diff'), { srgb: true, repeat, turn, filter }), loadTexture(at('nor'), { repeat, turn }), loadTexture(at('rough'), { repeat, turn }),
  ]);
  return new THREE.MeshStandardMaterial({ map, normalMap, roughnessMap, color: colour, roughness, normalScale: new THREE.Vector2(normal, normal) });
}

/** A box with its edges rounded by `r`, cut finely enough to carry its light in its corners. */
function softBox(w, h, d, r, cut = 10, puff = 0) {
  const g = new THREE.BoxGeometry(w, h, d, cut, cut, cut);
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const half = [w / 2 - r, h / 2 - r, d / 2 - r];
  const v = V();
  const q = V();
  for (let i = 0; i < p.count; i += 1) {
    v.fromBufferAttribute(p, i);
    // The cuts drawn towards the edges, where the rounding is.
    for (const [k, axis] of ['x', 'y', 'z'].entries()) {
      const full = [w, h, d][k] / 2;
      const s = v[axis] / full;
      v[axis] = Math.sign(s) * Math.min(1, Math.abs(s) ** 0.75) * full;
    }
    q.set(THREE.MathUtils.clamp(v.x, -half[0], half[0]), THREE.MathUtils.clamp(v.y, -half[1], half[1]), THREE.MathUtils.clamp(v.z, -half[2], half[2]));
    const out = v.clone().sub(q);
    if (out.lengthSq() > 1e-12) out.normalize(); else out.fromBufferAttribute(n, i);
    v.copy(q).addScaledVector(out, r);
    if (puff) {
      // A cushion: fuller in its middle.
      const a = 1 - Math.min(1, (2 * v.x / w) ** 2);
      const b = 1 - Math.min(1, (2 * v.z / d) ** 2);
      const c = 1 - Math.min(1, (2 * v.y / h) ** 2);
      if (Math.abs(out.y) > 0.5) v.y += Math.sign(out.y) * puff * a * b;
      if (Math.abs(out.z) > 0.5) v.z += Math.sign(out.z) * puff * a * c;
    }
    p.setXYZ(i, v.x, v.y, v.z);
    n.setXYZ(i, out.x, out.y, out.z);
  }
  if (puff) g.computeVertexNormals();
  return g;
}

/** Triangles with no side longer than `most`: a door drawn as two of them has its corners in the dark of its frame. */
function finer(geometry, most) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const names = Object.keys(g.attributes), sizes = names.map((n) => g.attributes[n].itemSize), stride = sizes.reduce((a, b) => a + b, 0);
  const where = sizes.map((_, i) => sizes.slice(0, i).reduce((a, b) => a + b, 0)), P = where[names.indexOf('position')];
  let tris = [];
  for (let i = 0; i < g.attributes.position.count; i += 3) {
    tris.push([0, 1, 2].map((k) => { const v = new Float32Array(stride); names.forEach((n, a) => { for (let c = 0; c < sizes[a]; c += 1) v[where[a] + c] = g.attributes[n].getComponent(i + k, c); }); return v; }));
  }
  const long = (a, b) => Math.hypot(a[P] - b[P], a[P + 1] - b[P + 1], a[P + 2] - b[P + 2]) > most;
  const middle = (a, b) => a.map((v, i) => (v + b[i]) / 2);
  const done = [];
  while (tris.length) {
    const next = [];
    for (const [a, b, c] of tris) {
      // By each side's own length: the two triangles at a side split it alike.
      const [ab, bc, ca] = [long(a, b), long(b, c), long(c, a)];
      const n = ab + bc + ca;
      if (n === 0) { done.push([a, b, c]); continue; }
      if (n === 3) { const [p, q, r] = [middle(a, b), middle(b, c), middle(c, a)]; next.push([a, p, r], [p, b, q], [r, q, c], [p, q, r]); continue; }
      const [x, y, z, xy, yz] = ab ? [a, b, c, true, bc] : bc ? [b, c, a, true, ca] : [c, a, b, true, ab];
      if (n === 1) { const p = middle(x, y); next.push([x, p, z], [p, y, z]); continue; }
      if (yz) { const p = middle(x, y), q = middle(y, z); next.push([p, y, q], [x, p, q], [x, q, z]); } else { const p = middle(x, y), r = middle(z, x); next.push([x, p, r], [p, y, z], [p, z, r]); }
      void xy;
    }
    tris = next;
  }
  const out = new THREE.BufferGeometry();
  names.forEach((n, a) => {
    const list = new Float32Array(done.length * 3 * sizes[a]);
    done.forEach((t, i) => t.forEach((v, k) => { for (let c = 0; c < sizes[a]; c += 1) list[(i * 3 + k) * sizes[a] + c] = v[where[a] + c]; }));
    out.setAttribute(n, new THREE.BufferAttribute(list, sizes[a]));
  });
  // Corners that are one and the same put together again.
  const key = new Map(), index = [], keep = [];
  for (let i = 0; i < done.length * 3; i += 1) {
    const k = done[(i / 3) | 0][i % 3].join();
    if (!key.has(k)) { key.set(k, keep.length); keep.push(i); }
    index.push(key.get(k));
  }
  const small = new THREE.BufferGeometry();
  names.forEach((n, a) => {
    const from = out.attributes[n].array, list = new Float32Array(keep.length * sizes[a]);
    keep.forEach((i, to) => { for (let c = 0; c < sizes[a]; c += 1) list[to * sizes[a] + c] = from[i * sizes[a] + c]; });
    small.setAttribute(n, new THREE.BufferAttribute(list, sizes[a]));
  });
  small.setIndex(index);
  return small;
}

/** A geometry in pieces of at most 16,000 vertices: an AMD chip draws larger buffers torn. */
function inPieces(geometry, most = 16000) {
  if (geometry.attributes.position.count <= most) return [geometry];
  const { index, attributes } = geometry;
  const pieces = [];
  let map = new Map(), list = [], from = [];
  const close = () => {
    const g = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(attributes)) {
      const out = new Float32Array(from.length * a.itemSize);
      from.forEach((i, to) => { for (let c = 0; c < a.itemSize; c += 1) out[to * a.itemSize + c] = a.getComponent(i, c); });
      g.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
    }
    g.setIndex(list);
    pieces.push(g); map = new Map(); list = []; from = [];
  };
  for (let i = 0; i < index.count; i += 3) {
    if (from.length > most - 3) close();
    for (let k = 0; k < 3; k += 1) { const v = index.getX(i + k); if (!map.has(v)) { map.set(v, from.length); from.push(v); } list.push(map.get(v)); }
  }
  if (list.length) close();
  return pieces;
}

/** Texture places in metres over whatever way a face looks, for cloth on boxes. */
function clothUv(g, size) {
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const uv = g.attributes.uv;
  for (let i = 0; i < p.count; i += 1) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const [a, b, c] = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))];
    if (b >= a && b >= c) uv.setXY(i, x / size, z / size);
    else if (a >= c) uv.setXY(i, z / size, y / size);
    else uv.setXY(i, x / size, y / size);
  }
  return g;
}

/** The picture over the sideboard: arcs of night violet, clay and ochre on raw linen. Painted here, and so is its smaller sister, a sun over two hills. */
function picture(hills = false) {
  const c = document.createElement('canvas');
  c.width = 1536; c.height = 1024;
  const g = c.getContext('2d');
  let s = 11;
  const random = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  g.fillStyle = '#d8cdb9'; g.fillRect(0, 0, 1536, 1024);
  const arc = (x, y, r, from, to, colour) => { g.fillStyle = colour; g.beginPath(); g.moveTo(x, y); g.arc(x, y, r, from, to); g.closePath(); g.fill(); };
  const P = Math.PI;
  if (hills) {
    arc(860, 420, 190, 0, 2 * P, '#c9603c');
    arc(420, 1240, 700, P, 2 * P, '#2a1b47');
    arc(1240, 1330, 700, P, 2 * P, '#7d56b3');
    g.fillStyle = '#d8cdb9'; g.fillRect(0, 950, 1536, 74);
  } else {
  arc(560, 1024, 700, P, 1.5 * P, '#2a1b47');
  arc(560, 1024, 505, P, 1.5 * P, '#6b3fa6');
  arc(560, 1024, 305, P, 1.5 * P, '#cdb5e6');
  g.fillStyle = '#b4583a'; g.fillRect(560, 324, 410, 700);
  arc(970, 1024, 410, 1.5 * P, 2 * P, '#1d1730');
  arc(970, 614, 290, 1.5 * P, 2 * P, '#d59b3a');
  arc(1215, 270, 118, 0, 2 * P, '#efe6d6');
  }
  // Paint laid on by hand: strokes a little lighter and darker.
  for (let i = 0; i < 5200; i += 1) {
    const x = random() * 1536, y = random() * 1024, l = 30 + random() * 120;
    g.strokeStyle = random() > 0.5 ? `rgba(255,248,235,${0.012 + random() * 0.03})` : `rgba(20,10,20,${0.012 + random() * 0.035})`;
    g.lineWidth = 1 + random() * 5;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (random() - 0.5) * 14, y + l); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16;
  return t;
}

/**
 * The room's things. Each mesh says how it is lit: `userData.plane` (a flat
 * with a light map of its own, in `planes`) or its corners (`userData.corners`).
 */
export async function furnish() {
  const root = new THREE.Group();
  const planes = {};
  const add = (geometry, material, at = [0, 0, 0], turn = [0, 0, 0], more = {}) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...at); mesh.rotation.set(...turn);
    Object.assign(mesh.userData, { corners: true, ...more });
    root.add(mesh);
    return mesh;
  };
  /** A flat from pieces: `o` its corner, `u` and `v` along it, w by h metres; `texels` its light map, `sun` its finer one. */
  const flat = (name, o, u, v, w, h, material, { texels, sun = null, pieces = [[0, 0, w, h]], tile = 1 }) => {
    const normal = u.clone().cross(v);
    planes[name] = { o: o.toArray(), u: u.toArray(), v: v.toArray(), n: normal.toArray(), w, h, texels, sun: sun ?? texels };
    const position = [], normals = [], uv = [], uv1 = [], index = [], tangents = [];
    for (const [a0, b0, a1, b1] of pieces) {
      const k = position.length / 3;
      for (const [a, b] of [[a0, b0], [a1, b0], [a1, b1], [a0, b1]]) {
        const p = o.clone().addScaledVector(u, a).addScaledVector(v, b);
        position.push(...p.toArray()); normals.push(...normal.toArray()); uv.push(a / tile, b / tile); uv1.push(a / w, b / h);
      }
      index.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('uv1', new THREE.Float32BufferAttribute(uv1, 2));
    g.setIndex(index);
    const mesh = new THREE.Mesh(g, material);
    mesh.userData.plane = name;
    mesh.userData.wall = /ahead|behind|right|left/.test(name);
    root.add(mesh);
    return mesh;
  };
  const X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1);
  const neg = (a) => a.clone().negate();

  const [oak, plaster, ceilingPaint, rugCloth, walnut, slatOak, boucle, linen, violetCloth, ochreCloth] = await Promise.all([
    surface('herringbone_parquet', { repeat: [1, 1], colour: 0xffffff, roughness: 0.78, normal: 0.7, filter: 'saturate(0.62)' }),
    surface('plastered_wall_04', { repeat: [1, 1], colour: 0xf3e7d8, roughness: 1, normal: 0.9 }),
    surface('plastered_wall_04', { repeat: [1, 1], colour: 0xffffff, roughness: 1, normal: 0.25, filter: 'saturate(0.8) brightness(1.1) contrast(0.9)' }),
    surface('curly_teddy_natural', { repeat: [1, 1], colour: 0xe9e0d4, roughness: 1, normal: 1.1 }),
    surface('natural_walnut_veneer', { repeat: [1, 1], colour: 0xd9a27a, roughness: 0.62, normal: 0.5 }),
    surface('oak_veneer_01', { repeat: [1, 1], colour: 0xe2c8ac, roughness: 0.9, normal: 0.5, filter: 'saturate(0.72)' }),
    surface('curly_teddy_natural', { repeat: [1, 1], colour: 0xffffff, roughness: 1, normal: 1.2 }),
    surface('rough_linen', { repeat: [1, 1], colour: 0xffffff, roughness: 1, normal: 0.6 }),
    surface('curly_teddy_natural', { repeat: [1, 1], colour: 0x6a3fb0, roughness: 1, normal: 0.8 }),
    surface('curly_teddy_natural', { repeat: [1, 1], colour: 0xc98a35, roughness: 1, normal: 0.8 }),
  ]);
  // Linen as it comes is blue: only its weave is wanted.
  linen.map = null; linen.color.set(0xe9e2d6); linen.side = THREE.DoubleSide;
  const paint = (colour, roughness = 0.8, metalness = 0) => new THREE.MeshStandardMaterial({ color: colour, roughness, metalness });
  const steel = paint(0x17161a, 0.45, 0.6);
  const dark = paint(0x0d0c0e, 0.95);
  const brass = paint(0xb98d4b, 0.32, 1);
  const stone = paint(0xcfc6b8, 0.75);

  // The shell. The ceiling stops short of the wall ahead: a strip of light is hidden above it.
  flat('floor', V(-3, F, 1.5), X, neg(Z), 6, 6, oak, { texels: [240, 240], sun: [720, 720], tile: 1.9 }).userData.mirror = true;
  const gap = -4.3;
  flat('ceiling', V(-3, C, gap), X, Z, 6, 1.5 - gap, ceilingPaint, { texels: [200, 193], tile: 2 });
  flat('ahead', V(-3, F, -4.5), X, Y, 6, 2.75, plaster, { texels: [300, 138], sun: [720, 330], tile: 2.2 });
  flat('behind', V(3, F, 1.5), neg(X), Y, 6, 2.6, plaster, { texels: [240, 104], tile: 2.2 });
  flat('right', V(3, F, -4.5), Z, Y, 6, 2.75, dark, { texels: [60, 28] });
  const W = WINDOW;
  // Along -Z as `u`, so that it faces into the room.
  flat('left', V(-3, F, 1.5), neg(Z), Y, 6, 2.75, plaster, {
    texels: [240, 110], sun: [480, 220], tile: 2.2,
    pieces: [[0, 0, 1.5 - W.z1, 2.75], [1.5 - W.z0, 0, 6, 2.75], [1.5 - W.z1, W.y1 - F, 1.5 - W.z0, 2.75], [1.5 - W.z1, 0, 1.5 - W.z0, W.y0 - F]],
  });
  // The recess: its closed top gives the light, its lip stands on the ceiling's edge.
  const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(...COVE.colour.map((v) => v * 0.22)) });
  add(new THREE.PlaneGeometry(6, 0.2), glow, [0, 1.25, -4.4], [Math.PI / 2, 0, 0], { corners: false, emits: true });
  add(new THREE.BoxGeometry(6, 0.15, 0.02, 40, 1, 1), ceilingPaint, [0, C + 0.075, gap + 0.01]);
  add(new THREE.BoxGeometry(6, 0.02, 0.012), dark, [0, F + 0.01, -4.494]);

  // The window: a deep reveal, a slim steel frame, a terrace in the sun, the mountains.
  const wide = W.z1 - W.z0, tall = W.y1 - W.y0, mid = (W.z0 + W.z1) / 2, half = (W.y0 + W.y1) / 2;
  add(new THREE.BoxGeometry(0.22, 0.02, wide, 2, 1, 30), plaster, [-3.11, W.y1 + 0.01, mid]);
  add(new THREE.BoxGeometry(0.22, 0.02, wide, 2, 1, 30), stone, [-3.11, W.y0 - 0.01, mid]);
  add(new THREE.BoxGeometry(0.22, tall, 0.02, 2, 24, 1), plaster, [-3.11, half, W.z0 - 0.01]);
  add(new THREE.BoxGeometry(0.22, tall, 0.02, 2, 24, 1), plaster, [-3.11, half, W.z1 + 0.01]);
  const bar = 0.035;
  for (let i = 0; i <= 3; i += 1) add(new THREE.BoxGeometry(0.05, tall, bar, 1, 20, 1), steel, [-3.15, half, W.z0 + bar / 2 + ((wide - bar) * i) / 3]);
  for (const y of [W.y0 + bar / 2, W.y0 + 1.9, W.y1 - bar / 2]) add(new THREE.BoxGeometry(0.05, bar, wide, 1, 1, 30), steel, [-3.15, y, mid]);
  const slabs = document.createElement('canvas');
  slabs.width = slabs.height = 512;
  {
    const g = slabs.getContext('2d');
    g.fillStyle = '#57504a'; g.fillRect(0, 0, 512, 512);
    let s = 5; const random = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let i = 0; i < 9000; i += 1) { g.fillStyle = random() > 0.5 ? 'rgba(255,250,240,0.10)' : 'rgba(70,60,50,0.09)'; g.fillRect(random() * 512, random() * 512, 1 + random() * 3, 1 + random() * 3); }
    g.strokeStyle = '#2f2a26'; g.lineWidth = 5; g.strokeRect(0, 0, 512, 512);
  }
  const slabPicture = new THREE.CanvasTexture(slabs);
  slabPicture.colorSpace = THREE.SRGBColorSpace; slabPicture.wrapS = slabPicture.wrapT = THREE.RepeatWrapping; slabPicture.repeat.set(4, 11); slabPicture.anisotropy = 16;
  const deck = paint(0xffffff, 0.9); deck.map = slabPicture;
  add(new THREE.PlaneGeometry(3.4, 9.35, 20, 40), deck, [-4.95, F - 0.03, mid], [-Math.PI / 2, 0, 0]);
  add(new THREE.BoxGeometry(0.4, 0.42, 9.35, 2, 3, 60), paint(0x5d564f, 0.95), [-6.45, F + 0.18, mid]);
  // A touch softer than the room, as the distance is.
  const view = await loadTexture('/__room/assets/view.jpg', { srgb: true, filter: 'blur(1.6px)' });
  const outside = add(new THREE.SphereGeometry(60, 64, 32), new THREE.MeshBasicMaterial({ map: view, side: THREE.BackSide, color: new THREE.Color(1.95, 1.9, 1.82) }), [0, 0, 0], [0, -3.2, 0], { corners: false, outside: true });
  outside.frustumCulled = false;

  // A linen curtain drawn to the near side of the window.
  const curtain = (z0, z1, folds) => {
    const across = folds * 14, up = 24;
    const g = new THREE.PlaneGeometry(z1 - z0, C - F - 0.02, across, up);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i += 1) {
      const s = p.getX(i) / (z1 - z0) + 0.5;
      const hang = 0.5 - p.getY(i) / (C - F);
      p.setZ(i, Math.sin(s * folds * 2 * Math.PI + Math.sin(s * 9) * 0.6) * (0.03 + 0.012 * hang) + Math.sin(s * 31) * 0.006);
    }
    g.computeVertexNormals();
    clothUv(g, 0.6);
    return add(g, linen, [-2.9, (C + F) / 2, (z0 + z1) / 2], [0, Math.PI / 2, 0], { through: true });
  };
  curtain(-0.62, 0.35, 9);

  // The right wall: oak slats on black felt.
  const step = 0.054;
  const slats = Math.floor(5.98 / step);
  const slat = new THREE.BoxGeometry(0.028, 2.6, 0.034, 1, 16, 1);
  {
    const uv = slat.attributes.uv;
    for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * 0.034, uv.getY(i) * 1.6);
  }
  for (let i = 0; i < slats; i += 1) {
    const g = slat.clone();
    const uv = g.attributes.uv;
    for (let k = 0; k < uv.count; k += 1) uv.setXY(k, uv.getX(k) + ((i * 0.377) % 1), uv.getY(k) + ((i * 0.613) % 1));
    add(g, slatOak, [2.986, (C + F) / 2, -4.47 + i * step + 0.017], [0, 0, 0], { wall: true });
  }

  // The rug, and the table on it: its top where the preview has it.
  const rug = { x0: -1.65, x1: 1.65, z0: -2.95, z1: -0.6 };
  flat('rug', V(rug.x0, F + 0.016, rug.z1), X, neg(Z), rug.x1 - rug.x0, rug.z1 - rug.z0, rugCloth, { texels: [200, 142], sun: [400, 284], tile: 0.55 });
  add(new THREE.BoxGeometry(rug.x1 - rug.x0, 0.015, rug.z1 - rug.z0, 40, 1, 30), rugCloth, [0, F + 0.0077, (rug.z0 + rug.z1) / 2]);
  flat('table', V(-0.6, F + 0.75, -1.2), X, neg(Z), 1.2, 0.8, walnut, { texels: [120, 80], sun: [240, 160], tile: 1.3 });
  {
    // Under the top: an edge that slopes in, so that it looks thin.
    const g = new THREE.BoxGeometry(1.2, 0.032, 0.8, 24, 1, 16);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i += 1) if (p.getY(i) < 0) { p.setX(i, p.getX(i) * 0.955); p.setZ(i, p.getZ(i) * 0.93); }
    g.computeVertexNormals();
    add(g, walnut, [0, F + 0.7335, -1.6]);
    for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const foot = V(x * 0.52, F, -1.6 + z * 0.33), top = V(x * 0.44, F + 0.72, -1.6 + z * 0.26);
      const leg = (a, b, ra, rb, material, cuts) => {
        const mesh = add(new THREE.CylinderGeometry(rb, ra, a.distanceTo(b), 20, cuts), material, a.clone().add(b).multiplyScalar(0.5).toArray());
        mesh.quaternion.setFromUnitVectors(Y, b.clone().sub(a).normalize());
      };
      const tip = foot.clone().lerp(top, 0.07);
      leg(foot, tip, 0.0125, 0.014, brass, 2);
      leg(tip, top, 0.014, 0.024, walnut, 14);
    }
  }

  // The sofa along the slats: low, in bouclé, a violet cushion and an ochre one.
  const sofa = new THREE.Group();
  const cloth = (g, material, at, turn = [0, 0, 0]) => {
    const mesh = new THREE.Mesh(clothUv(g, 0.42), material);
    mesh.position.set(...at); mesh.rotation.set(...turn); mesh.userData.corners = true;
    sofa.add(mesh);
  };
  cloth(softBox(2.2, 0.2, 0.92, 0.07, 14), boucle, [0, 0.2, 0]);
  for (const x of [-0.5, 0.5]) {
    cloth(softBox(0.985, 0.17, 0.74, 0.07, 14, 0.018), boucle, [x, 0.38, 0.08]);
    cloth(softBox(0.96, 0.42, 0.2, 0.085, 14, 0.03), boucle, [x, 0.62, -0.31], [-0.16, 0, 0]);
  }
  for (const x of [-1.03, 1.03]) cloth(softBox(0.2, 0.36, 0.92, 0.085, 14), boucle, [x, 0.4, 0]);
  cloth(softBox(0.44, 0.44, 0.13, 0.06, 14, 0.045), violetCloth, [-0.68, 0.66, -0.1], [-0.3, 0.22, 0.12]);
  cloth(softBox(0.38, 0.38, 0.12, 0.055, 14, 0.04), ochreCloth, [-0.36, 0.62, -0.03], [-0.36, -0.12, -0.1]);
  for (const x of [-0.95, 0.95]) for (const z of [-0.33, 0.33]) {
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.012, 0.1, 14, 1), steel);
    foot.position.set(x, 0.05, z); foot.userData.corners = true; sofa.add(foot);
  }
  sofa.position.set(2.45, F, -1.62); sofa.rotation.y = -Math.PI / 2;
  root.add(sofa);

  // Poly Haven's pieces.
  const loader = new GLTFLoader();
  const model = async (url, at, turn = 0, size = 1, only = null) => {
    const { scene } = await loader.loadAsync(url);
    scene.position.set(...at); scene.rotation.y = turn; scene.scale.setScalar(size);
    const gone = [], large = [];
    scene.traverse((o) => {
      if (!o.isMesh) return;
      if (only && !only.test(o.name) && !only.test(o.parent?.name ?? '')) { gone.push(o); return; }
      o.userData.corners = true;
      if (!/leaves|plant/.test(o.name)) o.geometry = finer(o.geometry, 0.07);
      if (o.geometry.attributes.position.count > 16000) large.push(o);
      for (const m of [o.material].flat()) { if (m.map) m.map.anisotropy = 8; m.aoMap = null; m.aoMapIntensity = 0; }
    });
    for (const o of gone) o.removeFromParent();
    for (const o of large) {
      const [first, ...rest] = inPieces(o.geometry);
      o.geometry = first;
      for (const g of rest) { const more = new THREE.Mesh(g, o.material); more.name = o.name; more.userData = { ...o.userData }; o.add(more); }
    }
    return scene;
  };
  const site = (id) => `/assets/models/${id}-1k-1.glb`;
  const mine = (id) => `/__room/assets/mod/${id}/${id}.gltf`;
  const board = F + 0.68;
  const pieces = await Promise.all([
    model(site('modern_wooden_cabinet'), [-1.0, F, -4.2]),
    model(site('mid_century_lounge_chair'), [2.28, F, -3.62], -0.72),
    model(mine('ceramic_vase_01'), [-1.93, board, -4.2], 0.4, 1.0),
    model(mine('ceramic_vase_04'), [-1.64, board, -4.27], 2.4, 0.72),
    model(mine('potted_plant_04'), [0.0, board, -4.2], 0.6, 1.15),
    model(mine('ceramic_vase_02'), [2.72, F + 0.44, -2.86], 0, 0.8),
    model(mine('pachira_aquatica_01'), [0, 0, 0], 0, 1, /_d$/),
    model(mine('modern_ceiling_lamp_01'), [LAMP.at[0], C - 1.17, LAMP.at[2]]),
    // Behind the phone, for the shots that turn round.
    model(site('wooden_display_shelves_01'), [-1.15, F, 1.3], Math.PI / 2),
    model(site('potted_plant_02'), [-2.45, F, 0.98], 0.9, 1.35),
    model(mine('ceramic_vase_02'), [-1.45, F + 1.56, 1.3], 1.1, 0.8),
    model(mine('ceramic_vase_01'), [-0.85, F + 0.79, 1.3], 2.0, 0.7),
    model(mine('ceramic_vase_04'), [-1.42, F + 0.41, 1.3], 0.3, 0.85),
  ]);
  // In this order, whichever came first: the bake knows the corners by their order.
  root.add(...pieces);
  const [plant, lamp] = pieces.slice(6);
  // The big plant's pieces stand 4 m along their file.
  plant.position.set(-2.52, F + 0.33, -4.0); plant.rotation.y = 0; plant.scale.setScalar(0.98);
  plant.traverse((o) => { if (/_d$/.test(o.name)) o.position.set(0, 0, 0); if (o.isMesh) { o.material.side = THREE.DoubleSide; if (/leaves/.test(o.name)) o.userData.through = true; } });
  lamp.traverse((o) => {
    if (!o.isMesh) return;
    if (/globe/.test(o.material.name)) { o.material = new THREE.MeshBasicMaterial({ color: new THREE.Color(4.2, 3.2, 2.1) }); o.userData.corners = false; o.userData.emits = true; }
    if (/glass/.test(o.material.name)) { o.material = new THREE.MeshStandardMaterial({ color: 0xfff6ea, roughness: 0.35, emissive: new THREE.Color(1.25, 0.9, 0.56), emissiveIntensity: 1 }); o.userData.clear = true; }
  });
  const lathe = (points, material, at) => add(new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), 48), material, at);
  lathe([[0, 0], [0.15, 0], [0.165, 0.02], [0.2, 0.34], [0.205, 0.36], [0.19, 0.365], [0.182, 0.33], [0, 0.33]], paint(0xd9d2c7, 0.85), [-2.52, F, -4.0]);
  add(new THREE.CircleGeometry(0.183, 32), paint(0x2b211a, 1), [-2.52, F + 0.335, -4.0], [-Math.PI / 2, 0, 0]);
  // A drum of stone beside the chair, and two books on the sideboard.
  lathe([[0, 0], [0.185, 0], [0.19, 0.006], [0.19, 0.2], [0.19, 0.432], [0.184, 0.44], [0.1, 0.44], [0, 0.44]], paint(0xbfb09c, 0.55), [2.72, F, -2.86]);
  add(new THREE.BoxGeometry(0.31, 0.032, 0.23, 6, 1, 5), paint(0x35234f, 0.7), [-0.5, board + 0.016, -4.18], [0, 0.12, 0]);
  add(new THREE.BoxGeometry(0.26, 0.026, 0.2, 6, 1, 5), paint(0xd7cfc2, 0.75), [-0.49, board + 0.045, -4.18], [0, -0.1, 0]);
  add(new THREE.SphereGeometry(0.045, 32, 20), brass, [-0.47, board + 0.103, -4.17]);

  add(new THREE.SphereGeometry(GLOBE.r, 40, 28), new THREE.MeshStandardMaterial({ color: 0xfff6ea, roughness: 0.4, emissive: new THREE.Color(1.5, 1.05, 0.64) }), GLOBE.at, [0, 0, 0], { clear: true });
  add(new THREE.CylinderGeometry(0.045, 0.05, 0.012, 32), brass, [GLOBE.at[0], F + 1.564, GLOBE.at[2]]);
  // Books on the shelves behind, standing and lying, their spines plain cloth.
  const cloths = [0x35234f, 0xd7cfc2, 0xb4583a, 0x7d56b3, 0xc98a35, 0x2b2a30, 0xa9987f, 0xe8e2d6].map((c) => paint(c, 0.8));
  const books = (x, y, n, seed) => {
    let at = x, k = seed;
    for (let i = 0; i < n; i += 1) {
      k = (k * 16807) % 2147483647;
      const thick = 0.018 + (k % 100) / 5000, high = 0.19 + (k % 37) / 480, deep = 0.13 + (k % 23) / 700;
      add(new THREE.BoxGeometry(thick, high, deep, 1, 5, 4), cloths[k % cloths.length], [at + thick / 2, y + high / 2, 1.34 - (0.16 - deep) / 2], [0, 0, 0]);
      at += thick + 0.0015;
    }
    return at;
  };
  books(-1.62, F + 1.172, 11, 41);
  books(-0.98, F + 1.172, 6, 977);
  books(-1.6, F + 0.792, 8, 313);
  books(-1.1, F + 0.412, 9, 71);

  // The pictures, in thin oak frames that stand off the walls.
  const art = [-1.0, 0.27], size = [1.5, 1.0];
  const painted = picture();
  painted.repeat.set(1 / size[0], 1 / size[1]);
  flat('picture', V(art[0] - size[0] / 2, art[1] - size[1] / 2, -4.462), X, Y, size[0], size[1], new THREE.MeshStandardMaterial({ map: painted, roughness: 0.95 }), { texels: [90, 60], sun: [180, 120] });
  const edge = 0.014;
  for (const s of [-1, 1]) {
    add(new THREE.BoxGeometry(edge, size[1] + 0.05, 0.045, 1, 20, 1), slatOak, [art[0] + s * (size[0] / 2 + 0.018), art[1], -4.477]);
    add(new THREE.BoxGeometry(size[0] + 0.05, edge, 0.045, 30, 1, 1), slatOak, [art[0], art[1] + s * (size[1] / 2 + 0.018), -4.477]);
  }
  const other = [-1.15, 0.62], otherSize = [0.99, 0.66];
  const second = picture(true);
  second.repeat.set(1 / otherSize[0], 1 / otherSize[1]);
  flat('hills', V(other[0] + otherSize[0] / 2, other[1] - otherSize[1] / 2, 1.462), neg(X), Y, otherSize[0], otherSize[1], new THREE.MeshStandardMaterial({ map: second, roughness: 0.95 }), { texels: [66, 44], sun: [132, 88] });
  for (const s of [-1, 1]) {
    add(new THREE.BoxGeometry(edge, otherSize[1] + 0.05, 0.045, 1, 20, 1), slatOak, [other[0] + s * (otherSize[0] / 2 + 0.018), other[1], 1.477]);
    add(new THREE.BoxGeometry(otherSize[0] + 0.05, edge, 0.045, 30, 1, 1), slatOak, [other[0], other[1] + s * (otherSize[1] / 2 + 0.018), 1.477]);
  }
  root.updateMatrixWorld(true);
  return { root, planes };
}

/** A material's average colour, in linear light: its picture's, times its own. */
const averages = new Map();
function average(material) {
  const c = [material.color?.r ?? 1, material.color?.g ?? 1, material.color?.b ?? 1];
  const image = material.map?.image;
  if (!image) return c;
  if (!averages.has(image)) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 32;
    const g = canvas.getContext('2d');
    g.drawImage(image, 0, 0, 32, 32);
    const d = g.getImageData(0, 0, 32, 32).data;
    const linear = (v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
    const sum = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k += 1) sum[k] += linear(d[i + k]);
    averages.set(image, sum.map((v) => v / 1024));
  }
  return c.map((v, k) => v * averages.get(image)[k]);
}

/** What the bake needs: every triangle that stops light, its colour, and the corners to light. */
export function forTheBake({ root, planes }) {
  const position = [], colour = [], corners = [];
  const p = V(), n = V();
  const turn = new THREE.Matrix3();
  root.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const g = mesh.geometry;
    const { outside, emits, clear, through, plane } = mesh.userData;
    const at = g.attributes.position;
    if (!outside && !emits && !clear) {
      const c = average(mesh.material).map((v) => Math.min(0.88, v * (mesh.material.metalness > 0.8 ? 0.6 : 1)));
      const count = g.index ? g.index.count : at.count;
      for (let i = 0; i < count; i += 1) {
        p.fromBufferAttribute(at, g.index ? g.index.getX(i) : i).applyMatrix4(mesh.matrixWorld);
        position.push(p.x, p.y, p.z);
        if (i % 3 === 0) colour.push(...c);
      }
    }
    if (!plane && !outside && !emits && mesh.userData.corners) {
      turn.getNormalMatrix(mesh.matrixWorld);
      const list = new Float32Array(at.count * 6);
      for (let i = 0; i < at.count; i += 1) {
        p.fromBufferAttribute(at, i).applyMatrix4(mesh.matrixWorld);
        n.fromBufferAttribute(g.attributes.normal, i).applyMatrix3(turn).normalize();
        list.set([p.x, p.y, p.z, n.x, n.y, n.z], i * 6);
      }
      corners.push({ through: Boolean(through), list, index: g.index ? Uint32Array.from(g.index.array) : Uint32Array.from({ length: at.count }, (_, i) => i) });
    }
  });
  return { position: new Float32Array(position), colour: new Float32Array(colour), corners, planes };
}

const SHADER_LIGHT = /* glsl */`
#if defined( RE_IndirectDiffuse )
  vec3 baked = vec3(0.0);
  #ifdef BAKED_PLANE
    baked = texture2D(bakedMap, vBakedUv).rgb;
  #endif
  #ifdef BAKED_CORNERS
    baked = vBaked;
  #endif
  #if defined( USE_ENVMAP ) && defined( USE_NORMALMAP_TANGENTSPACE )
    // The weave and the trowel's marks: lighter where they lean to the light.
    float toLight = dot(getIBLIrradiance(normal), vec3(0.333)) / max(1e-3, dot(getIBLIrradiance(nonPerturbedNormal), vec3(0.333)));
    baked *= clamp(toLight, 0.45, 1.7);
  #endif
  irradiance += baked;
#endif
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
  #ifdef MIRROR_FLOOR
    vec2 mirrorAt = gl_FragCoord.xy / mirrorSize + (normal - nonPerturbedNormal).xy * 0.05;
    radiance += 0.5 * textureLod(mirror, mirrorAt, 1.2 + 3.2 * material.roughness).rgb + 0.5 * textureLod(mirror, mirrorAt, 2.6 + 3.0 * material.roughness).rgb;
  #else
    float seen = clamp(dot(baked, vec3(0.333)) / 3.0, 0.08, 1.0);
    radiance += getIBLRadiance(geometryViewDir, geometryNormal, material.roughness) * seen;
  #endif
#endif
`;

/** The room, lit by what was baked, drawn as a camera sees it. */
export class HighRoom {
  static async open(canvas, { exposure = 0.8 } = {}) {
    const room = new HighRoom();
    room.canvas = canvas;
    room.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    room.renderer.setPixelRatio(1);
    room.renderer.toneMapping = THREE.AgXToneMapping;
    room.renderer.toneMappingExposure = exposure;
    const things = await furnish();
    room.root = things.root;
    room.scene = new THREE.Scene();
    room.scene.add(things.root);
    room.camera = new THREE.PerspectiveCamera();
    room.camera.matrixAutoUpdate = false;
    room.camera.matrixWorldAutoUpdate = false;
    await room.light(things);
    return room;
  }

  async light({ root, planes }) {
    const index = await (await fetch('/__room/bake/index.json')).json();
    const data = new Float32Array(await (await fetch('/__room/bake/light.bin')).arrayBuffer());
    this.uniforms = { mirror: { value: null }, mirrorSize: { value: new THREE.Vector2(1, 1) } };
    const maps = {};
    for (const [name, { at, w, h }] of Object.entries(index.planes)) {
      const half = new Uint16Array(w * h * 4);
      for (let i = 0; i < w * h; i += 1) {
        for (let k = 0; k < 3; k += 1) half[4 * i + k] = THREE.DataUtils.toHalfFloat(Math.min(60000, data[at + 3 * i + k]));
        half[4 * i + 3] = THREE.DataUtils.toHalfFloat(1);
      }
      const t = new THREE.DataTexture(half, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
      t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
      maps[name] = t;
    }
    let next = 0;
    const patched = new Map();
    root.traverse((mesh) => {
      if (!mesh.isMesh) return;
      const { plane, corners, outside, emits, mirror } = mesh.userData;
      if (!plane && !outside && !emits && corners) {
        const { at, count } = index.corners[next]; next += 1;
        if (count !== mesh.geometry.attributes.position.count) throw new Error('the bake is of another room: bake it again');
        mesh.geometry = mesh.geometry.clone();
        mesh.geometry.setAttribute('baked', new THREE.BufferAttribute(data.slice(at, at + 3 * count), 3));
      }
      if (outside || emits) return;
      const key = `${mesh.material.uuid}|${plane ?? 'corners'}`;
      if (!patched.has(key)) patched.set(key, this.patch(mesh.material.clone(), plane ? maps[plane] : null, Boolean(mirror)));
      mesh.material = patched.get(key);
      if (mirror) this.floor = mesh;
    });
    // What the room looks like from its middle, for what shines in it.
    const cube = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const eye = new THREE.CubeCamera(0.05, 100, cube);
    eye.position.set(0.3, -0.35, -1.9);
    this.scene.add(eye);
    const tone = this.renderer.toneMapping;
    this.renderer.toneMapping = THREE.NoToneMapping;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new THREE.Scene()).texture;
    this.uniforms.mirror.value = new THREE.DataTexture(new Uint8Array([90, 80, 70, 255]), 1, 1);
    this.uniforms.mirror.value.needsUpdate = true;
    for (let i = 0; i < 2; i += 1) {
      eye.update(this.renderer, this.scene);
      this.scene.environment = pmrem.fromCubemap(cube.texture).texture;
    }
    this.renderer.toneMapping = tone;
    this.scene.remove(eye);
  }

  patch(material, map, mirror) {
    material.defines = { ...(material.defines ?? {}), ...(material.emissive && material.emissive.r > 0 ? { GLOWS: '' } : {}), ...(map ? { BAKED_PLANE: '' } : { BAKED_CORNERS: '' }), ...(mirror ? { MIRROR_FLOOR: '' } : {}) };
    material.onBeforeCompile = (shader) => {
      shader.uniforms.bakedMap = { value: map };
      shader.uniforms.mirror = this.uniforms.mirror;
      shader.uniforms.mirrorSize = this.uniforms.mirrorSize;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          #ifdef BAKED_PLANE
          attribute vec2 uv1; varying vec2 vBakedUv;
          #else
          attribute vec3 baked; varying vec3 vBaked;
          #endif`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          #ifdef BAKED_PLANE
          vBakedUv = uv1;
          #else
          vBaked = baked;
          #endif`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform sampler2D bakedMap; uniform sampler2D mirror; uniform vec2 mirrorSize;
          #ifdef BAKED_PLANE
          varying vec2 vBakedUv;
          #else
          varying vec3 vBaked;
          #endif`)
        // A lit globe: brightest where the bulb is behind it, darker to its rim and its top.
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          #ifdef GLOWS
          totalEmissiveRadiance *= mix(0.42, 1.0, pow(saturate(dot(normal, normalize(vViewPosition))), 1.4));
          #endif`)
        .replace('#include <lights_fragment_maps>', SHADER_LIGHT);
    };
    material.customProgramCacheKey = () => `high-room|${map ? 'plane' : 'corners'}|${mirror}|${'GLOWS' in material.defines}`;
    return material;
  }

  resize(width, height) {
    const now = this.renderer.getSize(new THREE.Vector2());
    if (now.x === width && now.y === height && this.target) return;
    this.renderer.setSize(width, height, false);
    this.target?.dispose();
    this.target = new THREE.WebGLRenderTarget(Math.ceil(width / 2), Math.ceil(height / 2), { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, samples: 2 });
    this.uniforms.mirrorSize.value.set(width, height);
  }

  /** `projection` and `view` column by column, as the preview's painter is handed them. */
  render(projection, view) {
    const { camera, renderer, root, scene } = this;
    camera.projectionMatrix.fromArray(projection);
    const near = 0.05, far = 90;
    camera.projectionMatrix.elements[10] = -(far + near) / (far - near);
    camera.projectionMatrix.elements[14] = (-2 * far * near) / (far - near);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    this.view = Float32Array.from(view);
    camera.matrixWorldInverse.fromArray(view);
    camera.matrixWorld.copy(camera.matrixWorldInverse).invert();
    // The room upside down under the floor, for the floor to show.
    root.scale.y = -1; root.position.y = 2 * F;
    this.floor.visible = false;
    const last = this.uniforms.mirror.value;
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, camera);
    // And the walls as they stand, above it: the blur at the floor's edge would find the sky there.
    root.scale.y = 1; root.position.y = 0;
    const shown = root.children.map((one) => one.visible);
    for (const one of root.children) one.visible = Boolean(one.userData.wall);
    renderer.autoClear = false;
    renderer.render(scene, camera);
    renderer.autoClear = true;
    root.children.forEach((one, i) => { one.visible = shown[i]; });
    renderer.setRenderTarget(null);
    this.floor.visible = true;
    this.uniforms.mirror.value = this.target.texture;
    renderer.render(scene, camera);
    void last;
  }
}
