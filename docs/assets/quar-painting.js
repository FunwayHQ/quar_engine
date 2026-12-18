/**
 * A picture that comes alive: a harbour at dusk, painted here.
 *
 * The painting is this very scene, drawn from where a viewer would stand
 * (`PICTURE.eye` widths in front of its middle) with the picture as a window
 * onto it: `paintingPixels` draws it, and
 * `tests/site/painting/make-painting.mjs` writes it as
 * `docs/assets/harbour-painting.jpg`. Found in the camera's picture, the
 * harbour drawn over it is first the painting itself; then it is let out to
 * its true depth and comes alive.
 *
 * Units are the picture's width. The picture lies on z = 0, its middle at
 * the origin, its top +Y, and +Z out of it towards whoever looks at it; the
 * page places and scales `root` so that this is the picture in the room.
 *
 * What is drawn, in order:
 * - the gilt frame round the picture, as anything else;
 * - the opening: the picture's rectangle, writing 1 into the stencil buffer
 *   and nothing else (`OPENING`);
 * - the harbour, only where the opening was drawn (`EqualStencilFunc`): all
 *   of it lies behind the picture's plane;
 * - what comes out: gulls in front of the picture's plane, and the
 *   lighthouse's beam where it has passed through the opening (cut off by
 *   the four planes from its lamp through the opening's edges), drawn as
 *   anything else. A gull half way through is drawn in two halves, each cut
 *   off at the picture's plane.
 *
 * Coming alive: everything of the harbour is drawn at first on the line of
 * sight from the eye through where the painting shows it, a hair behind the
 * picture (`uDepth` 0), so that it is the flat painting from wherever it is
 * looked at; it is then let out along those lines to its true place
 * (`uDepth` 1). From the eye nothing changes; from anywhere else the picture
 * deepens into a window. Only then does anything move.
 *
 * Nothing is downloaded: the harbour is made here from simple shapes, its
 * noise drawn when the page opens, every random choice seeded, so that it is
 * the same harbour as the painting on every device.
 */

/** The picture: its height over its width, and how far in front of its middle it was painted from, in widths. */
export const PICTURE = Object.freeze({ aspect: 0.75, eye: 1.2 });

const A = PICTURE.aspect;
const EYE = PICTURE.eye;
/** The sea's level. Below the window's bottom edge, so that the water nearest the eye is behind the picture. */
const SEA = -0.42;
/** What the opening writes into the stencil buffer, and what the harbour is drawn where it finds. */
const OPENING = 1;
/** How far round the gulls fly, and how far out at most: metres, turned into the picture's widths by its size. */
const ROUND_THE_PERSON_M = 0.45;
const FARTHEST_OUT_M = 1.6;
/** How fast a gull flies out in the room, metres a second. */
const GULL_SPEED_M = 0.5;
/** A gull out in the room is drawn this many times larger than in the harbour. */
const GULL_OUT_SIZE = 1.7;
/** How long the harbour takes to deepen, and to begin moving, seconds. */
const DEEPEN_S = 2.4;
const STIR_S = 3.2;
/** How long it stays a flat painting once shown, before it deepens by itself. */
const STILL_S = 0.8;
/** How many lights the water reflects and the air glows round. */
const LIGHTS = 16;
/** The lighthouse's beams turn once in this many seconds; two beams, opposite. */
const BEAM_TURN_S = 11;
const BEAM_LENGTH = 7;

// ------------------------------------------------------------------ small helpers

/** A small seeded generator (mulberry32): the same harbour every time. */
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smooth = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};
const mix = (a, b, t) => a + (b - a) * t;
const ease = (t) => {
  const c = Math.min(Math.max(t, 0), 1);
  return c * c * (3 - 2 * c);
};

/** A colour given as the screen shows it (sRGB, 0 to 255), in linear light. */
function linear(r, g, b) {
  const one = (c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return [one(r), one(g), one(b)];
}

/** Smooth random numbers, four kinds in the four channels, repeating both ways. */
function noiseTexture(THREE, size = 128) {
  const random = seeded(11);
  const data = new Uint8Array(size * size * 4);
  const field = new Float32Array(size * size);
  const blurred = new Float32Array(size * size);
  for (let channel = 0; channel < 4; channel += 1) {
    for (let i = 0; i < field.length; i += 1) field[i] = random();
    for (let pass = 0; pass < 2; pass += 1) {
      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          let sum = 0;
          for (let k = -2; k <= 2; k += 1) sum += field[y * size + ((x + k + size) % size)];
          blurred[y * size + x] = sum / 5;
        }
      }
      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          let sum = 0;
          for (let k = -2; k <= 2; k += 1) sum += blurred[((y + k + size) % size) * size + x];
          field[y * size + x] = sum / 5;
        }
      }
    }
    let low = Infinity;
    let high = -Infinity;
    for (const value of field) {
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
    for (let i = 0; i < field.length; i += 1) data[i * 4 + channel] = Math.round(((field[i] - low) / (high - low)) * 255);
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Geometry gathered into one: places, normals, a colour each (linear), and
 * how much each glows (a lit window) with a phase of its own to flicker by.
 */
class Parts {
  constructor(THREE) {
    this.THREE = THREE;
    this.position = [];
    this.normal = [];
    this.colour = [];
    this.glow = [];
    this.index = [];
    this.count = 0;
  }

  /**
   * Add `geometry` (let go afterwards), moved by `matrix`. `colour` is
   * [r, g, b] (linear) or a function of the vertex's place and normal (both
   * moved) giving one.
   */
  add(geometry, colour, matrix = null, glow = 0, phase = 0) {
    const { THREE } = this;
    const m = matrix || new THREE.Matrix4();
    const turn = new THREE.Matrix3().getNormalMatrix(m);
    if (!geometry.attributes.normal) geometry.computeVertexNormals();
    const p = geometry.attributes.position;
    const n = geometry.attributes.normal;
    const v = new THREE.Vector3();
    const w = new THREE.Vector3();
    const base = this.count;
    for (let i = 0; i < p.count; i += 1) {
      v.fromBufferAttribute(p, i).applyMatrix4(m);
      w.fromBufferAttribute(n, i).applyMatrix3(turn).normalize();
      this.position.push(v.x, v.y, v.z);
      this.normal.push(w.x, w.y, w.z);
      const c = typeof colour === 'function' ? colour(v, w) : colour;
      this.colour.push(c[0], c[1], c[2]);
      this.glow.push(glow, phase);
    }
    const first = this.index.length;
    if (geometry.index) for (let i = 0; i < geometry.index.count; i += 1) this.index.push(base + geometry.index.getX(i));
    else for (let i = 0; i < p.count; i += 1) this.index.push(base + i);
    if (m.determinant() < 0) {
      for (let i = first; i < this.index.length; i += 3) {
        const keep = this.index[i + 1];
        this.index[i + 1] = this.index[i + 2];
        this.index[i + 2] = keep;
      }
    }
    this.count += p.count;
    geometry.dispose();
    return this;
  }

  /**
   * In pieces of at most `most` vertices each, a vertex shared by two pieces
   * in both: a mesh with large buffers draws wrongly on some graphics chips
   * (the heart demo's AMD Radeon through Metal), and none here goes past
   * 16,384 vertices.
   */
  geometries(most = 16384) {
    const { THREE } = this;
    const pieces = [];
    let map = new Map();
    let index = [];
    const flush = () => {
      if (!index.length) return;
      const n = map.size;
      const attributes = { position: [3, this.position], normal: [3, this.normal], aColour: [3, this.colour], aGlow: [2, this.glow] };
      const g = new THREE.BufferGeometry();
      for (const [name, [size, source]] of Object.entries(attributes)) {
        const data = new Float32Array(n * size);
        for (const [from, to] of map) for (let k = 0; k < size; k += 1) data[to * size + k] = source[from * size + k];
        g.setAttribute(name, new THREE.BufferAttribute(data, size));
      }
      g.setIndex(new THREE.Uint16BufferAttribute(index, 1));
      pieces.push(g);
      map = new Map();
      index = [];
    };
    for (let i = 0; i < this.index.length; i += 3) {
      const tri = [this.index[i], this.index[i + 1], this.index[i + 2]];
      const fresh = tri.filter((v) => !map.has(v)).length;
      if (map.size + fresh > most) flush();
      for (const v of tri) {
        if (!map.has(v)) map.set(v, map.size);
        index.push(map.get(v));
      }
    }
    flush();
    return pieces;
  }

  geometry() {
    const { THREE } = this;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('aColour', new THREE.Float32BufferAttribute(this.colour, 3));
    g.setAttribute('aGlow', new THREE.Float32BufferAttribute(this.glow, 2));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.index, 1) : new THREE.Uint16BufferAttribute(this.index, 1));
    return g;
  }
}

/** A box whose base sits on y = 0, its middle at x, z. */
function box(THREE, w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(0, h / 2, 0);
  return g;
}

/** A pitched roof (a prism) over a box w by d: the ridge along x, `rise` above the eaves. */
function roof(THREE, w, d, rise, overhang = 0.008) {
  const hw = w / 2 + overhang;
  const hd = d / 2 + overhang;
  const shape = new THREE.Shape();
  shape.moveTo(-hd, 0);
  shape.lineTo(hd, 0);
  shape.lineTo(0, rise);
  shape.lineTo(-hd, 0);
  const g = new THREE.ExtrudeGeometry(shape, { depth: 2 * hw, bevelEnabled: false });
  // Extruded along z: turned so that the ridge runs along x.
  g.translate(0, 0, -hw);
  g.rotateY(Math.PI / 2);
  return g;
}

// ------------------------------------------------------------------ the land

/** Where the town's land ends towards the open water (x), as the shore runs back. */
function townShore(z) {
  return -0.36 - 0.7 * smooth(-2.6, -11, z) - 0.9 * smooth(-10, -18, z);
}

/** Where the headland's land begins (x), as its shore runs back. */
function headlandShore(z) {
  return 0.5 + 0.05 * Math.sin(z * 3.1) + 0.55 * smooth(-4.6, -12, z) + 1.4 * smooth(-11, -20, z);
}

/** The town's ground: a quay along the water, then the hill behind, then far hills. */
function townGround(x, z) {
  const front = -1.99 - z; // behind the quay's edge
  const inland = (townShore(z) - x) * 0.8;
  // How far in from the water: the quay, then the hill rising behind it.
  const edge = Math.min(front, inland);
  const hill = 0.52 * smooth(-2.55, -6.6, z)
    + 0.16 * smooth(-7, -12, z) * (1 + 0.45 * Math.sin(x * 0.8 + 0.7))
    + 0.04 * Math.sin(x * 2.7 + z * 1.3) * smooth(-2.7, -4.5, z);
  const top = 0.075 + hill * smooth(0.04, 0.75, edge);
  return SEA - 0.14 + (top + 0.14) * smooth(-0.004, 0.02, edge);
}

/** The headland the lighthouse stands on. */
function headlandGround(x, z) {
  const inland = x - headlandShore(z);
  const crest = 0.34 + 0.66 * Math.exp(-(((z + 3.85) / 1.5) ** 2));
  const tip = smooth(-2.0, -2.65, z);
  const rock = 0.025 * Math.sin(x * 9.0 + z * 4.0) + 0.018 * Math.sin(x * 17.0 - z * 11.0);
  const height = (0.57 * crest + rock) * smooth(0, 0.24, inland) * tip;
  return SEA - 0.14 + (height + 0.14) * smooth(-0.01, 0.03, inland * tip);
}

/** Grid lines closer together where it matters: `[from, to, step]` runs, from near to far. */
function samples(runs) {
  const out = [];
  for (const [from, to, step] of runs) {
    const n = Math.max(1, Math.round(Math.abs(to - from) / step));
    for (let i = out.length ? 1 : 0; i <= n; i += 1) out.push(mix(from, to, i / n));
  }
  return out;
}

/** A height field over the grid `xs` by `zs`. */
function heightField(THREE, ground, xs, zs) {
  const position = [];
  for (const z of zs) for (const x of xs) position.push(x, ground(x, z), z);
  const index = [];
  const nx = xs.length;
  for (let j = 0; j + 1 < zs.length; j += 1) {
    for (let i = 0; i + 1 < nx; i += 1) {
      const a = j * nx + i;
      const b = a + 1;
      const c = a + nx;
      const d = c + 1;
      index.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

const STONE = linear(96, 80, 70);
const PAVING = linear(150, 136, 120);
const GRASS = linear(58, 74, 52);
const EARTH = linear(104, 86, 66);
const ROCK = linear(84, 70, 66);

/** How the land is coloured: stone where it is steep, grass on the hill, paving on the quay. */
function landColour(noise, { quay = false } = {}) {
  const DARK_GRASS = linear(40, 56, 40);
  return (p, n) => {
    const steep = 1 - smooth(0.55, 0.8, n.y);
    const paving = quay && p.z > -2.45 && p.y < SEA + 0.12;
    const patch = noise(p.x * 3.1, p.z * 3.1);
    const lush = noise(p.x * 7.3 + 4, p.z * 7.3);
    const grass = [mix(GRASS[0], DARK_GRASS[0], lush), mix(GRASS[1], DARK_GRASS[1], lush), mix(GRASS[2], DARK_GRASS[2], lush)];
    const top = paving ? PAVING : [mix(grass[0], EARTH[0], patch * 0.7), mix(grass[1], EARTH[1], patch * 0.7), mix(grass[2], EARTH[2], patch * 0.7)];
    // The rock in layers: lighter and darker bands with height.
    const band = 0.72 + 0.5 * (0.5 + 0.5 * Math.sin(p.y * 48 + Math.sin(p.x * 9 + p.z * 5) * 1.6)) * (0.6 + 0.4 * patch);
    const rock = p.y < SEA + 0.1 && quay ? STONE : ROCK;
    const wall = [rock[0] * band, rock[1] * band, rock[2] * band];
    return [mix(top[0], wall[0], steep), mix(top[1], wall[1], steep), mix(top[2], wall[2], steep)];
  };
}

/** A smooth random number in [0, 1] for any place, from two sine sums (no texture: used on the processor). */
function lumpy(x, z) {
  return 0.5 + 0.25 * Math.sin(x * 1.7 + Math.sin(z * 1.3) * 2.0) + 0.25 * Math.sin(z * 2.3 - x * 0.9 + 1.1);
}

// ------------------------------------------------------------------ the town

const WALLS = [
  linear(206, 160, 92), // ochre
  linear(184, 98, 70), // terracotta
  linear(228, 214, 186), // cream
  linear(122, 168, 148), // sea green
  linear(128, 148, 176), // blue grey
  linear(214, 150, 146), // rose
  linear(236, 232, 222), // white
];
const ROOFS = [linear(52, 50, 60), linear(120, 58, 44), linear(96, 64, 54)];
const LIT = linear(255, 196, 120);
const DARK_GLASS = linear(22, 26, 36);
const DOOR = linear(46, 52, 62);

/**
 * The houses: rows along the quay and up the hill, facing the water (+Z).
 * Returns them as boxes too (`blocks`), for the reflections' outline of the land.
 */
function buildTown(THREE, parts, random, lights) {
  const blocks = [];
  const rows = [
    { z: -2.09, from: -3.4, to: -0.46, lit: 0.55, door: true },
    { z: -2.62, from: -3.6, to: -0.5, lit: 0.45, door: false },
    { z: -3.2, from: -3.9, to: -0.6, lit: 0.4, door: false },
    { z: -3.85, from: -4.2, to: -0.75, lit: 0.35, door: false },
    { z: -4.55, from: -4.6, to: -0.85, lit: 0.3, door: false },
  ];
  const m = new THREE.Matrix4();
  let litFront = [];
  for (const [r, row] of rows.entries()) {
    let x = row.to - 0.01;
    const shore = townShore(row.z);
    x = Math.min(x, shore - 0.09);
    while (x > row.from) {
      const w = 0.085 + 0.07 * random();
      const d = 0.11 + 0.06 * random();
      const h = (r === 0 ? 0.15 : 0.12) + 0.1 * random();
      const cx = x - w / 2;
      const cz = row.z - d / 2;
      // Stands where its front meets the ground; its foot goes into the slope.
      const ground = Math.min(townGround(cx - w / 2, row.z), townGround(cx + w / 2, row.z));
      const foot = 0.12;
      const wall = WALLS[Math.floor(random() * WALLS.length)];
      const roofColour = ROOFS[Math.floor(random() * ROOFS.length)];
      m.makeTranslation(cx, ground - foot, cz);
      parts.add(box(THREE, w, h + foot, d), wall, m);
      const rise = 0.035 + 0.035 * random();
      const gableFront = random() < 0.45;
      m.makeTranslation(cx, ground + h, cz);
      if (gableFront) {
        const r2 = roof(THREE, d, w, rise);
        r2.rotateY(Math.PI / 2);
        parts.add(r2, roofColour, m);
        // The gable's triangle in the wall's colour, under the roof.
        const shape = new THREE.Shape();
        shape.moveTo(-w / 2, 0);
        shape.lineTo(w / 2, 0);
        shape.lineTo(0, rise);
        shape.lineTo(-w / 2, 0);
        const gable = new THREE.ShapeGeometry(shape);
        m.makeTranslation(cx, ground + h, row.z + 0.0005);
        parts.add(gable, wall, m);
      } else {
        parts.add(roof(THREE, w, d, rise), roofColour, m);
      }
      blocks.push({ x0: cx - w / 2, x1: cx + w / 2, z0: cz - d / 2, z1: cz + d / 2, top: ground + h + rise * 0.6 });
      // A chimney on most.
      if (random() < 0.7) {
        const side = (random() - 0.5) * w * 0.6;
        m.makeTranslation(cx + side, ground + h, cz + (random() - 0.5) * d * 0.4);
        parts.add(box(THREE, 0.012, rise + 0.02, 0.012), linear(90, 70, 62), m);
      }
      // Windows on the front: floors up the wall, columns across it.
      const floors = Math.max(1, Math.floor((h - 0.02) / 0.062));
      const columns = Math.max(1, Math.floor(w / 0.04));
      for (let f = 0; f < floors; f += 1) {
        for (let c = 0; c < columns; c += 1) {
          const wx = cx - w / 2 + (w * (c + 0.5)) / columns;
          const wy = ground + 0.03 + f * 0.062 + (row.door && f === 0 ? 0.004 : 0);
          if (row.door && f === 0 && c === Math.floor(columns / 2)) {
            m.makeTranslation(wx, ground, row.z + 0.0015);
            parts.add(new THREE.PlaneGeometry(0.018, 0.038).translate(0, 0.019, 0), DOOR, m);
            continue;
          }
          const lit = random() < row.lit;
          const phase = random();
          m.makeTranslation(wx, wy, row.z + 0.0015);
          parts.add(new THREE.PlaneGeometry(0.016, 0.026).translate(0, 0.013, 0), lit ? LIT : DARK_GLASS, m, lit ? 0.75 + 0.25 * random() : 0, phase);
          if (lit && r === 0) litFront.push([wx, wy + 0.013, row.z + 0.004]);
        }
      }
      x -= w + 0.004 + (r === 0 ? 0 : 0.02 * random());
    }
  }
  // The quay's lit windows nearest the open water shine on it.
  litFront = litFront.filter(([wx]) => wx > -1.6).sort((p, q) => q[0] - p[0]);
  for (const at of litFront.slice(0, 6)) lights.push({ at, size: 0.012, colour: LIT, strength: 0.45, streak: 0.006 });
  return blocks;
}

/** The church on the hill: its nave, its tower and spire, a lit window. */
function buildChurch(THREE, parts, blocks) {
  const m = new THREE.Matrix4();
  const x = -1.55;
  const z = -5.25;
  const ground = townGround(x, z) - 0.06;
  const stone = linear(214, 200, 176);
  const slate = linear(60, 60, 72);
  m.makeTranslation(x, ground, z);
  parts.add(box(THREE, 0.24, 0.16, 0.11), stone, m);
  m.makeTranslation(x, ground + 0.16, z);
  parts.add(roof(THREE, 0.24, 0.11, 0.06), slate, m);
  m.makeTranslation(x + 0.15, ground, z + 0.005);
  parts.add(box(THREE, 0.065, 0.3, 0.065), stone, m);
  const spire = new THREE.ConeGeometry(0.048, 0.15, 4, 1);
  spire.rotateY(Math.PI / 4);
  spire.translate(0, 0.075, 0);
  m.makeTranslation(x + 0.15, ground + 0.3, z + 0.005);
  parts.add(spire, slate, m);
  m.makeTranslation(x + 0.15, ground + 0.23, z + 0.0385);
  parts.add(new THREE.PlaneGeometry(0.016, 0.03), DARK_GLASS, m);
  m.makeTranslation(x - 0.04, ground + 0.06, z + 0.0565);
  parts.add(new THREE.PlaneGeometry(0.026, 0.05), LIT, m, 0.7, 0.3);
  blocks.push({ x0: x - 0.12, x1: x + 0.19, z0: z - 0.055, z1: z + 0.055, top: ground + 0.2 });
}

/** Distant lights dotted over the far hills. */
function buildFarLights(THREE, parts, random) {
  const m = new THREE.Matrix4();
  for (let i = 0; i < 34; i += 1) {
    const z = -6.5 - 8 * random();
    const shore = townShore(z);
    const x = shore - 0.3 - (3.5 + 3 * random()) * random();
    const y = townGround(x, z) + 0.01;
    m.makeTranslation(x, y, z);
    const size = 0.012 + 0.01 * random();
    parts.add(new THREE.PlaneGeometry(size, size * 0.8), LIT, m, 0.55 + 0.4 * random(), random());
  }
}

/** Bushes on the headland and the hill, and a few cypresses among the houses. */
function buildGreenery(THREE, parts, random, blocks) {
  const m = new THREE.Matrix4();
  const leaves = [linear(34, 52, 36), linear(46, 64, 40), linear(30, 44, 38)];
  const inHouse = (x, z) => blocks.some((b) => x > b.x0 - 0.02 && x < b.x1 + 0.02 && z > b.z0 - 0.02 && z < b.z1 + 0.02);
  const bush = (x, y, z, r) => {
    const g = new THREE.IcosahedronGeometry(r, 0);
    g.scale(1.3, 0.8, 1.1);
    m.makeTranslation(x, y + r * 0.45, z);
    parts.add(g, leaves[Math.floor(random() * leaves.length)], m);
  };
  for (let i = 0; i < 70; i += 1) {
    const z = -2.7 - 3.2 * random();
    const x = headlandShore(z) + 0.12 + 1.6 * random();
    if (Math.hypot(x - LIGHTHOUSE.x, z - LIGHTHOUSE.z) < 0.22) continue;
    bush(x, headlandGround(x, z), z, 0.018 + 0.02 * random());
  }
  for (let i = 0; i < 90; i += 1) {
    const z = -2.7 - 3.6 * random();
    const x = townShore(z) - 0.12 - 3.2 * random();
    if (inHouse(x, z)) continue;
    bush(x, townGround(x, z), z, 0.016 + 0.018 * random());
  }
  for (let i = 0; i < 16; i += 1) {
    const z = -2.75 - 2.6 * random();
    const x = townShore(z) - 0.15 - 2.2 * random();
    if (inHouse(x, z)) continue;
    const h = 0.09 + 0.06 * random();
    const g = new THREE.ConeGeometry(0.016, h, 7, 1);
    g.translate(0, h / 2, 0);
    m.makeTranslation(x, townGround(x, z) - 0.005, z);
    parts.add(g, leaves[2], m);
  }
}

// ------------------------------------------------------------------ the lighthouse, the breakwater

const LIGHTHOUSE = { x: 1.05, z: -3.7 };

/** The lighthouse in red and white bands, its gallery, its lantern; the keeper's cottage. Returns its lamp. */
function buildLighthouse(THREE, parts, lit) {
  const m = new THREE.Matrix4();
  const { x, z } = LIGHTHOUSE;
  const base = headlandGround(x, z) - 0.02;
  const white = linear(236, 232, 224);
  const red = linear(170, 40, 34);
  const dark = linear(40, 38, 44);
  const bands = 6;
  const tall = 0.3;
  for (let b = 0; b < bands; b += 1) {
    const r0 = mix(0.043, 0.03, b / bands);
    const r1 = mix(0.043, 0.03, (b + 1) / bands);
    const g = new THREE.CylinderGeometry(r1, r0, tall / bands, 24, 1, true);
    g.translate(0, tall / bands / 2, 0);
    m.makeTranslation(x, base + (b * tall) / bands, z);
    parts.add(g, b % 2 ? red : white, m);
  }
  // A door and two small windows up the tower.
  m.makeTranslation(x, base + 0.02, z + 0.0428);
  parts.add(new THREE.PlaneGeometry(0.014, 0.03).translate(0, 0.015, 0), DOOR, m);
  m.makeTranslation(x, base + 0.16, z + 0.037);
  parts.add(new THREE.PlaneGeometry(0.008, 0.014), LIT, m, 0.6, 0.8);
  const top = base + tall;
  m.makeTranslation(x, top, z);
  parts.add(new THREE.CylinderGeometry(0.05, 0.046, 0.008, 28).translate(0, 0.004, 0), dark, m);
  m.makeTranslation(x, top + 0.02, z);
  parts.add(new THREE.TorusGeometry(0.048, 0.0016, 4, 32).rotateX(Math.PI / 2), dark, m);
  m.makeTranslation(x, top + 0.008, z);
  parts.add(new THREE.CylinderGeometry(0.027, 0.027, 0.04, 20, 1, true).translate(0, 0.02, 0), lit, m, 1, 0);
  for (let k = 0; k < 6; k += 1) {
    const a = (k / 6) * Math.PI * 2;
    m.makeTranslation(x + 0.0275 * Math.sin(a), top + 0.008, z + 0.0275 * Math.cos(a));
    parts.add(box(THREE, 0.003, 0.04, 0.003), dark, m);
  }
  m.makeTranslation(x, top + 0.048, z);
  parts.add(new THREE.ConeGeometry(0.034, 0.03, 20).translate(0, 0.015, 0), red, m);
  m.makeTranslation(x, top + 0.081, z);
  parts.add(new THREE.SphereGeometry(0.005, 8, 6), dark, m);
  // The keeper's cottage beside it.
  const cx = x + 0.11;
  const cz = z + 0.07;
  const ground = headlandGround(cx, cz) - 0.03;
  m.makeTranslation(cx, ground, cz);
  parts.add(box(THREE, 0.1, 0.085, 0.07), white, m);
  m.makeTranslation(cx, ground + 0.085, cz);
  parts.add(roof(THREE, 0.1, 0.07, 0.035), red, m);
  m.makeTranslation(cx - 0.02, ground + 0.045, cz + 0.0355);
  parts.add(new THREE.PlaneGeometry(0.016, 0.022), LIT, m, 0.8, 0.5);
  return { lamp: [x, top + 0.028, z], cottage: [cx - 0.02, ground + 0.045, cz + 0.04] };
}

/** The breakwater from the headland across the harbour's mouth, and the light at its end. Returns that light. */
function buildBreakwater(THREE, parts, random) {
  const m = new THREE.Matrix4();
  const stone = linear(110, 104, 100);
  const z = -2.46;
  let x = 0.62;
  while (x > 0.1) {
    const w = 0.035 + 0.015 * random();
    m.makeTranslation(x - w / 2, SEA - 0.05, z + (random() - 0.5) * 0.004);
    parts.add(box(THREE, w - 0.002, 0.085 + 0.006 * random(), 0.052), stone, m);
    x -= w;
  }
  // Rubble on its seaward side.
  for (let i = 0; i < 26; i += 1) {
    const g = new THREE.IcosahedronGeometry(0.012 + 0.012 * random(), 0);
    m.makeTranslation(0.1 + 0.52 * random(), SEA + 0.004, z - 0.03 - 0.03 * random());
    parts.add(g, ROCK, m);
  }
  // The light at its end: a small white tower with a green band.
  const white = linear(230, 228, 220);
  const green = linear(40, 120, 80);
  const tx = 0.1;
  m.makeTranslation(tx, SEA + 0.035, z);
  parts.add(new THREE.CylinderGeometry(0.011, 0.014, 0.05, 16).translate(0, 0.025, 0), white, m);
  m.makeTranslation(tx, SEA + 0.06, z);
  parts.add(new THREE.CylinderGeometry(0.0115, 0.0125, 0.012, 16).translate(0, 0.006, 0), green, m);
  m.makeTranslation(tx, SEA + 0.085, z);
  parts.add(new THREE.ConeGeometry(0.014, 0.012, 16).translate(0, 0.006, 0), linear(50, 50, 56), m);
  return [tx, SEA + 0.08, z];
}

/** Two mooring posts in the water near the eye, and the quay's lamp posts. Returns the lamps. */
function buildPosts(THREE, parts) {
  const m = new THREE.Matrix4();
  const wood = linear(92, 66, 46);
  const tar = linear(30, 26, 24);
  for (const [x, z, h] of [[-0.43, -0.74, 0.17], [-0.29, -0.86, 0.14]]) {
    m.makeTranslation(x, SEA - 0.05, z);
    parts.add(new THREE.CylinderGeometry(0.014, 0.016, 0.05, 12).translate(0, 0.025, 0), tar, m);
    m.makeTranslation(x, SEA, z);
    parts.add(new THREE.CylinderGeometry(0.013, 0.014, h, 12).translate(0, h / 2, 0), wood, m);
    m.makeTranslation(x, SEA + h, z);
    parts.add(new THREE.SphereGeometry(0.013, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), wood, m);
  }
  // The rope between them, sagging.
  const from = new THREE.Vector3(-0.43, SEA + 0.13, -0.74);
  const to = new THREE.Vector3(-0.29, SEA + 0.11, -0.86);
  const mid = from.clone().lerp(to, 0.5);
  mid.y -= 0.035;
  const rope = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(from, mid, to), 16, 0.0025, 5, false);
  parts.add(rope, linear(180, 160, 120));
  // Lamp posts along the quay.
  const lamps = [];
  const iron = linear(36, 36, 42);
  for (const x of [-2.4, -1.72, -1.05, -0.55]) {
    const z = -2.02;
    const ground = townGround(x, z - 0.02);
    m.makeTranslation(x, ground, z);
    parts.add(new THREE.CylinderGeometry(0.0022, 0.003, 0.075, 6).translate(0, 0.0375, 0), iron, m);
    m.makeTranslation(x, ground + 0.075, z);
    parts.add(new THREE.SphereGeometry(0.006, 8, 6), LIT, m, 1, 0.2);
    lamps.push([x, ground + 0.075, z]);
  }
  return lamps;
}

// ------------------------------------------------------------------ boats

/**
 * A hull `length` long and `beam` wide, its bow at +x, its waterline at y = 0:
 * sections along it, each round from the deck's edge to the keel. Colours:
 * the topsides, a band at the waterline, the bottom.
 */
function hull(THREE, length, beam, freeboard, colours, { open = false } = {}) {
  const stations = 18;
  const round = 7;
  const position = [];
  const colour = [];
  const index = [];
  for (let s = 0; s <= stations; s += 1) {
    const t = s / stations;
    const x = (t - 0.5) * length;
    // Wide aft, drawn to a point at the bow.
    const half = (beam / 2) * Math.min(1, 1.25 * Math.sin(Math.PI * mix(0.18, 1, t)) ** 0.7) * (t > 0.92 ? (1 - t) / 0.08 : 1) + 0.0005;
    const sheer = freeboard * (1 + 0.6 * t * t);
    const depth = 0.03 * (1 - 0.5 * t);
    for (let k = 0; k <= round; k += 1) {
      // Round from the deck's edge on one side, under the keel, to the other:
      // nearly wall-sided, then turning in under the bilge.
      const a = (k / round) * Math.PI;
      const y = sheer - (sheer + depth) * Math.sin(a) ** 0.6;
      const zz = half * Math.cos(a);
      position.push(x, y, zz);
      colour.push(...(y > 0.006 ? colours.top : y > -0.003 ? colours.band : colours.bottom));
    }
  }
  for (let s = 0; s < stations; s += 1) {
    for (let k = 0; k < round; k += 1) {
      const a = s * (round + 1) + k;
      const b = a + 1;
      const c = a + round + 1;
      const d = c + 1;
      index.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const deck = new THREE.BufferGeometry();
  const dp = [];
  const di = [];
  for (let s = 0; s <= stations; s += 1) {
    const i0 = s * (round + 1);
    const i1 = i0 + round;
    const lower = open ? 0.6 : 0;
    dp.push(position[i0 * 3], position[i0 * 3 + 1] - lower * freeboard, position[i0 * 3 + 2]);
    dp.push(position[i1 * 3], position[i1 * 3 + 1] - lower * freeboard, position[i1 * 3 + 2]);
    if (s < stations) di.push(2 * s, 2 * s + 1, 2 * s + 2, 2 * s + 1, 2 * s + 3, 2 * s + 2);
  }
  deck.setAttribute('position', new THREE.Float32BufferAttribute(dp, 3));
  deck.setIndex(di);
  deck.computeVertexNormals();
  // The transom across the stern.
  const transom = new THREE.BufferGeometry();
  const tp = [];
  for (let k = 0; k <= round; k += 1) tp.push(position[k * 3], position[k * 3 + 1], position[k * 3 + 2]);
  const ti = [];
  for (let k = 1; k < round; k += 1) ti.push(0, k + 1, k);
  transom.setAttribute('position', new THREE.Float32BufferAttribute(tp, 3));
  transom.setIndex(ti);
  transom.computeVertexNormals();
  return { hull: g, colour, deck, transom };
}

function addHull(THREE, parts, made, deckColour, transomColour) {
  const { hull: g, colour } = made;
  let i = 0;
  parts.add(g, () => {
    const c = [colour[i * 3], colour[i * 3 + 1], colour[i * 3 + 2]];
    i += 1;
    return c;
  });
  parts.add(made.deck, deckColour);
  parts.add(made.transom, transomColour);
}

const HULLS = {
  red: { top: linear(176, 44, 38), band: linear(236, 232, 222), bottom: linear(40, 34, 36) },
  blue: { top: linear(44, 82, 140), band: linear(236, 232, 222), bottom: linear(120, 40, 34) },
  green: { top: linear(46, 110, 84), band: linear(220, 196, 92), bottom: linear(40, 34, 36) },
  white: { top: linear(236, 234, 228), band: linear(36, 70, 130), bottom: linear(40, 34, 36) },
  wood: { top: linear(150, 104, 64), band: linear(120, 80, 50), bottom: linear(70, 50, 36) },
};

/** A fishing boat: hull, wheelhouse, mast with a lantern. Returns its geometry and the lantern's place in it. */
function fishingBoat(THREE, length, colours, random) {
  const parts = new Parts(THREE);
  const m = new THREE.Matrix4();
  const made = hull(THREE, length, length * 0.34, 0.03, colours);
  addHull(THREE, parts, made, linear(120, 100, 80), colours.top);
  const white = linear(232, 228, 218);
  m.makeTranslation(-length * 0.12, 0.03, 0);
  parts.add(box(THREE, length * 0.22, 0.045, length * 0.2), white, m);
  m.makeTranslation(-length * 0.12, 0.075, 0);
  parts.add(box(THREE, length * 0.25, 0.005, length * 0.23), linear(60, 60, 66), m);
  // Its windows: one lit.
  m.makeTranslation(-length * 0.12, 0.058, length * 0.1 + 0.0006);
  parts.add(new THREE.PlaneGeometry(length * 0.14, 0.014), LIT, m, 0.7, random());
  m.makeTranslation(-length * 0.12, 0.058, -length * 0.1 - 0.0006);
  m.multiply(new THREE.Matrix4().makeRotationY(Math.PI));
  parts.add(new THREE.PlaneGeometry(length * 0.14, 0.014), DARK_GLASS, m);
  m.makeTranslation(length * 0.1, 0.03, 0);
  const mast = 0.17;
  parts.add(new THREE.CylinderGeometry(0.0022, 0.003, mast, 6).translate(0, mast / 2, 0), linear(200, 190, 170), m);
  // Stays from the masthead to the bow and the stern.
  for (const [ex, ey] of [[length * 0.48, 0.05], [-length * 0.48, 0.035]]) {
    const a = new THREE.Vector3(length * 0.1, 0.03 + mast, 0);
    const b = new THREE.Vector3(ex, ey, 0);
    parts.add(new THREE.TubeGeometry(new THREE.LineCurve3(a, b), 1, 0.0008, 3, false), linear(40, 40, 44));
  }
  return { geometry: parts.geometry(), lantern: [length * 0.1, 0.03 + mast + 0.004, 0] };
}

/** A sailing boat, its sail furled on the boom. */
function sailingBoat(THREE, length, colours) {
  const parts = new Parts(THREE);
  const m = new THREE.Matrix4();
  const made = hull(THREE, length, length * 0.3, 0.025, colours);
  addHull(THREE, parts, made, linear(170, 140, 100), colours.top);
  m.makeTranslation(-length * 0.08, 0.025, 0);
  parts.add(box(THREE, length * 0.26, 0.022, length * 0.16), linear(230, 228, 220), m);
  const mast = 0.4;
  m.makeTranslation(length * 0.08, 0.025, 0);
  parts.add(new THREE.CylinderGeometry(0.0022, 0.0032, mast, 6).translate(0, mast / 2, 0), linear(214, 208, 196), m);
  // The boom with its sail furled on it.
  const boom = new THREE.CylinderGeometry(0.005, 0.004, length * 0.5, 8);
  boom.rotateZ(Math.PI / 2);
  boom.translate(-length * 0.17, 0.075, 0);
  parts.add(boom, linear(240, 236, 226));
  for (const [ex, ey] of [[length * 0.5, 0.045], [-length * 0.5, 0.03]]) {
    const a = new THREE.Vector3(length * 0.08, 0.025 + mast, 0);
    const b = new THREE.Vector3(ex, ey, 0);
    parts.add(new THREE.TubeGeometry(new THREE.LineCurve3(a, b), 1, 0.0007, 3, false), linear(40, 40, 44));
  }
  return { geometry: parts.geometry(), lantern: [length * 0.08, 0.025 + mast + 0.004, 0] };
}

/** A rowing boat, open, with its oars shipped. */
function rowingBoat(THREE, length) {
  const parts = new Parts(THREE);
  const made = hull(THREE, length, length * 0.38, 0.022, HULLS.wood, { open: true });
  addHull(THREE, parts, made, linear(70, 48, 32), HULLS.wood.top);
  const m = new THREE.Matrix4();
  for (const side of [-1, 1]) {
    const oar = new THREE.CylinderGeometry(0.0018, 0.0018, length * 0.9, 5);
    oar.rotateZ(Math.PI / 2);
    m.makeTranslation(0, 0.02, side * length * 0.1);
    m.multiply(new THREE.Matrix4().makeRotationY(side * 0.12));
    parts.add(oar, linear(200, 170, 120), m);
  }
  m.makeTranslation(0, 0.004, 0);
  parts.add(box(THREE, length * 0.08, 0.006, length * 0.34), linear(130, 92, 58), m);
  return { geometry: parts.geometry(), lantern: null };
}

/** The boats: where each lies, its heading (radians about +Y, 0 bow to +x) and how it rocks. */
const BOATS = [
  { kind: 'fishing', length: 0.24, colours: 'red', at: [-0.98, -1.86], heading: 0.12, phase: 0.0 },
  { kind: 'sailing', length: 0.27, colours: 'white', at: [0.2, -1.58], heading: 2.1, phase: 1.7 },
  { kind: 'fishing', length: 0.2, colours: 'blue', at: [-0.14, -2.18], heading: -0.55, phase: 3.1 },
  { kind: 'fishing', length: 0.17, colours: 'green', at: [0.4, -2.05], heading: 2.75, phase: 4.4 },
  { kind: 'rowing', length: 0.14, colours: 'wood', at: [-0.17, -0.98], heading: 0.95, phase: 2.3 },
];

// ------------------------------------------------------------------ gulls

/** Gulls circling over the harbour: the middle of each circle, its radius, how fast (radians a second, the sign its way round) and where it is at first. */
const GULLS = [
  { centre: [-0.3, 0.1, -2.0], radius: 0.3, rate: 0.5, start: 0.4 },
  { centre: [0.36, 0.2, -2.6], radius: 0.4, rate: -0.42, start: 2.1 },
  { centre: [-0.62, 0.17, -2.8], radius: 0.34, rate: 0.38, start: 3.6 },
  { centre: [0.05, 0.27, -3.2], radius: 0.5, rate: -0.33, start: 1.0 },
  { centre: [0.55, 0.05, -1.9], radius: 0.24, rate: 0.55, start: 5.3 },
  { centre: [-0.1, -0.02, -1.55], radius: 0.22, rate: -0.6, start: 4.9 },
];
const GULL_SPAN = 0.1;

/**
 * A gull, facing +Z, its wings out along x: a body, and each wing in two
 * parts. `aWing` says how far out along the wing a vertex is (signed by its
 * side), for the shader to beat the wings.
 */
function gullGeometry(THREE) {
  const s = GULL_SPAN / 2;
  const white = linear(240, 240, 236);
  const grey = linear(170, 176, 188);
  const black = linear(30, 30, 34);
  const position = [];
  const colour = [];
  const wing = [];
  const tri = (a, b, c, col, w) => {
    for (const [p, ww] of [[a, w[0]], [b, w[1]], [c, w[2]]]) {
      position.push(...p);
      colour.push(...col);
      wing.push(ww);
    }
  };
  const L = s * 0.9;
  // The body, a slim wedge, two sides and a belly.
  const nose = [0, 0, L * 0.55];
  const tail = [0, 0.002, -L * 0.6];
  const back = [0, s * 0.09, L * 0.05];
  const belly = [0, -s * 0.09, L * 0.05];
  const left = [-s * 0.08, 0, L * 0.05];
  const right = [s * 0.08, 0, L * 0.05];
  for (const [a, b] of [[back, left], [right, back], [left, belly], [belly, right]]) {
    tri(nose, a, b, white, [0, 0, 0]);
    tri(tail, b, a, white, [0, 0, 0]);
  }
  for (const side of [-1, 1]) {
    const root0 = [side * s * 0.06, 0, L * 0.2];
    const root1 = [side * s * 0.06, 0, -L * 0.18];
    const elbow0 = [side * s * 0.5, 0, L * 0.24];
    const elbow1 = [side * s * 0.5, 0, -L * 0.14];
    const tip = [side * s, 0, -L * 0.22];
    const tip0 = [side * s * 0.82, 0, L * 0.06];
    const w = (x) => (x[0] / s);
    const order = side > 0 ? (a, b, c) => [a, b, c] : (a, b, c) => [a, c, b];
    let [a, b, c] = order(root0, elbow0, root1);
    tri(a, b, c, grey, [w(a), w(b), w(c)]);
    [a, b, c] = order(elbow0, elbow1, root1);
    tri(a, b, c, grey, [w(a), w(b), w(c)]);
    [a, b, c] = order(elbow0, tip0, elbow1);
    tri(a, b, c, grey, [w(a), w(b), w(c)]);
    [a, b, c] = order(tip0, tip, elbow1);
    tri(a, b, c, black, [w(a), w(b), w(c)]);
  }
  // Each triangle seen from both sides: the underside paler.
  const n = position.length / 3;
  for (let i = 0; i < n; i += 3) {
    for (const k of [0, 2, 1]) {
      const j = i + k;
      position.push(position[j * 3], position[j * 3 + 1] - 0.0004, position[j * 3 + 2]);
      const pale = colour[j * 3] < 0.1 ? black : white;
      colour.push(...pale);
      wing.push(wing[j]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('aColour', new THREE.Float32BufferAttribute(colour, 3));
  g.setAttribute('aWing', new THREE.Float32BufferAttribute(wing, 1));
  g.setAttribute('aGlow', new THREE.Float32BufferAttribute(new Array(position.length / 3 * 2).fill(0), 2));
  g.computeVertexNormals();
  return g;
}

// ------------------------------------------------------------------ the frame

/**
 * The gilt frame's moulding, from its inner lip (over the picture's edge)
 * out: across (from the picture's edge) and up (from the wall), and how
 * bright the gilding is there (darker in the hollows).
 */
const MOULDING = [
  [-0.012, 0.0, 0.7], [-0.012, 0.01, 0.85], [-0.006, 0.016, 1.0], [0.0, 0.018, 0.9],
  [0.005, 0.023, 1.0], [0.01, 0.028, 1.0], [0.016, 0.03, 0.9], [0.023, 0.026, 0.55],
  [0.033, 0.025, 0.5], [0.045, 0.031, 0.6], [0.056, 0.04, 0.85], [0.064, 0.045, 1.0],
  [0.073, 0.044, 1.0], [0.08, 0.04, 0.9], [0.085, 0.034, 0.6], [0.088, 0.036, 0.9],
  [0.092, 0.033, 1.0], [0.095, 0.024, 0.8], [0.096, 0.0, 0.6],
];

/** The frame round a picture 1 wide and `A` high: the moulding swept round, mitred at the corners. */
function frameGeometry(THREE) {
  const sides = [];
  const corner = (u, sx, sy) => [sx * (0.5 + u), sy * (A / 2 + u)];
  // Each side from one corner to the next, anticlockwise as seen from the front.
  const runs = [[[-1, -1], [1, -1]], [[1, -1], [1, 1]], [[1, 1], [-1, 1]], [[-1, 1], [-1, -1]]];
  for (const [[ax, ay], [bx, by]] of runs) {
    const position = [];
    const colour = [];
    const index = [];
    for (const [k, [u, v, bright]] of MOULDING.entries()) {
      const a = corner(u, ax, ay);
      const b = corner(u, bx, by);
      position.push(a[0], a[1], v, b[0], b[1], v);
      colour.push(bright, bright, bright, bright, bright, bright);
      if (k > 0) {
        const i = 2 * k;
        index.push(i - 2, i - 1, i, i - 1, i + 1, i);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    sides.push(g);
  }
  // Put together, each side's normals its own: sharp at the mitres.
  const out = new THREE.BufferGeometry();
  const names = ['position', 'normal', 'color'];
  const data = Object.fromEntries(names.map((n) => [n, []]));
  const index = [];
  let base = 0;
  for (const g of sides) {
    for (const n of names) data[n].push(...g.attributes[n].array);
    for (const i of g.index.array) index.push(base + i);
    base += g.attributes.position.count;
    g.dispose();
  }
  for (const n of names) out.setAttribute(n, new THREE.Float32BufferAttribute(data[n], 3));
  out.setIndex(index);
  return out;
}

// ------------------------------------------------------------------ shaders

/** What every part of the harbour shares: the sky's colours, the light, how a point is laid flat on the picture. */
const COMMON = /* glsl */ `
  uniform float uTime;
  uniform float uDepth;
  uniform float uAlive;
  uniform mat4 uRoot;
  uniform mat4 uRootInverse;
  uniform vec3 uEye;
  // Where the harbour is seen from, in the picture's units: the eye while it
  // is the flat painting (uDepth 0), so that it looks painted from any side;
  // the camera once it is deep.
  uniform vec3 uCamLocal;
  uniform sampler2D uNoise;
  const float SEA_Y = ${SEA.toFixed(3)};
  const vec3 WEST = vec3(-0.848, 0.0, -0.53);

  // A point of the harbour on its line of sight from the eye: at uDepth 0 a
  // hair behind the picture, where the painting shows it; at 1 where it is.
  // How much nearer the eye laidFlat brings a point: what is drawn at it
  // with a size of its own (a light's glow) is made as much smaller.
  // Nothing in front of the picture is moved: at the picture's plane the
  // scale is 1 already (to a five-hundredth), and a point between the
  // picture and the eye, or past the eye, has no line of sight through it.
  float flatScale(vec3 local) {
    if (uDepth >= 1.0 || local.z >= 0.0) return 1.0;
    float flatZ = -0.002 - 0.06 * (1.0 - 1.0 / (1.0 - local.z / 2.0));
    float z = mix(flatZ, local.z, uDepth);
    return (uEye.z - z) / (uEye.z - local.z);
  }
  vec3 laidFlat(vec3 local) {
    return uEye + (local - uEye) * flatScale(local);
  }

  // The sky in a direction: the afterglow low in the west, violet higher up,
  // night overhead.
  vec3 skyColour(vec3 d) {
    float e = d.y;
    vec3 flat_ = normalize(vec3(d.x, 0.0, d.z) + vec3(0.0, 0.0, -1e-4));
    float west = max(dot(flat_, WEST), 0.0);
    vec3 horizon = vec3(0.86, 0.36, 0.2);
    vec3 low = vec3(0.42, 0.16, 0.24);
    vec3 high = vec3(0.075, 0.05, 0.17);
    vec3 zenith = vec3(0.012, 0.013, 0.05);
    vec3 c = mix(horizon, low, smoothstep(-0.01, 0.09, e));
    c = mix(c, high, smoothstep(0.06, 0.3, e));
    c = mix(c, zenith, smoothstep(0.28, 0.85, e));
    float glow = pow(west, 3.0) * exp(-max(e, 0.0) * 8.0);
    c += vec3(1.0, 0.42, 0.1) * glow * 0.9;
    c += vec3(0.5, 0.16, 0.2) * pow(west, 1.4) * exp(-max(e, 0.0) * 3.5) * 0.3;
    // Away from the west the low sky goes violet.
    c = mix(c, c * vec3(0.62, 0.62, 1.0), (1.0 - west) * smoothstep(0.02, 0.2, e) * 0.5);
    return c;
  }

  // Haze between the eye and a point far off: the sky's colour low down.
  vec3 hazed(vec3 c, vec3 local) {
    vec3 toward = local - uCamLocal;
    float far = length(toward);
    vec3 d = toward / far;
    float haze = 1.0 - exp(-max(far - 2.6, 0.0) * 0.05);
    vec3 air = skyColour(normalize(vec3(d.x, 0.04, d.z)));
    return mix(c, air * 0.85, haze);
  }
`;

/** The solid parts: houses, land, boats, the lighthouse; and gulls. */
const SOLID_VERTEX = /* glsl */ `
  #include <clipping_planes_pars_vertex>
  ${COMMON}
  attribute vec3 aColour;
  attribute vec2 aGlow;
  #ifdef GULL
    attribute float aWing;
    attribute vec2 aBeat;
  #endif
  varying vec3 vColour;
  varying vec2 vGlow;
  varying vec3 vLocal;
  varying vec3 vNormal;
  void main() {
    vec3 p = position;
    vec3 n = normal;
    #ifdef GULL
      // The wings beat: each part turned up about where it joins, the outer
      // part a little after the inner.
      float beat = aBeat.y * sin(uTime * 9.0 + aBeat.x) + 0.18;
      float a = abs(aWing);
      float inner = min(a, 0.5);
      float outer = max(a - 0.5, 0.0);
      float lift = inner * beat + outer * (beat + 0.45 * aBeat.y * sin(uTime * 9.0 + aBeat.x - 0.9));
      p.y += lift * ${(GULL_SPAN / 2).toFixed(4)};
      p.x *= 1.0 - 0.25 * abs(beat) * a;
    #endif
    vec4 world = modelMatrix * vec4(p, 1.0);
    mat3 turn = mat3(modelMatrix);
    #ifdef USE_INSTANCING
      world = modelMatrix * instanceMatrix * vec4(p, 1.0);
      turn = mat3(modelMatrix) * mat3(instanceMatrix);
    #endif
    vec3 local = (uRootInverse * world).xyz;
    vLocal = local;
    vNormal = normalize(mat3(uRootInverse) * turn * n);
    vColour = aColour;
    vGlow = aGlow;
    #ifdef OUTSIDE
      vec4 placed = world;
    #else
      vec4 placed = uRoot * vec4(laidFlat(local), 1.0);
    #endif
    vec4 mvPosition = viewMatrix * placed;
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }
`;

const SOLID_FRAGMENT = /* glsl */ `
  #include <clipping_planes_pars_fragment>
  ${COMMON}
  varying vec3 vColour;
  varying vec2 vGlow;
  varying vec3 vLocal;
  varying vec3 vNormal;
  void main() {
    #include <clipping_planes_fragment>
    vec3 n = normalize(vNormal);
    if (!gl_FrontFacing) n = -n;
    #ifdef OUTSIDE
      // In the room: lit as the room is, from above.
      vec3 c = vColour * (0.62 + 0.38 * max(n.y, 0.0) + 0.12 * max(n.z, 0.0));
    #else
      // Dusk: the sky's light from above, the afterglow from the west, a
      // little light thrown back from the water.
      vec3 sky = mix(vec3(0.05, 0.04, 0.09), vec3(0.2, 0.16, 0.34), n.y * 0.5 + 0.5);
      float g = max(dot(n, normalize(WEST + vec3(0.0, 0.32, 0.0))) * 0.85 + 0.15, 0.0);
      vec3 c = vColour * (sky + vec3(0.95, 0.42, 0.2) * g * g * 0.95 + vec3(0.04, 0.05, 0.08) * max(-n.y, 0.0));
      // The painter's brush: strokes across the face, along its slope.
      vec3 an = abs(n);
      vec2 uv = an.y > max(an.x, an.z) ? vLocal.xz * vec2(7.0, 2.2) : an.z > an.x ? vLocal.xy * vec2(2.4, 9.0) : vLocal.zy * vec2(2.4, 9.0);
      vec4 brush = texture2D(uNoise, uv);
      c *= 0.84 + 0.32 * brush.r;
      c *= mix(vec3(1.0), vec3(1.06, 0.97, 0.92), brush.g - 0.3);
      // Lit windows and lamps: their own light, flickering a little once alive.
      float flicker = 1.0 + uAlive * 0.14 * sin(uTime * (1.3 + 2.0 * vGlow.y) + vGlow.y * 40.0) * sin(uTime * 0.7 + vGlow.y * 17.0);
      c = mix(c, vColour * 1.05 * flicker, clamp(vGlow.x, 0.0, 1.0));
      c = hazed(c, vLocal);
    #endif
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** The sky, all round and far off: its colours, clouds, the first stars, a new moon. */
const SKY_VERTEX = /* glsl */ `
  ${COMMON}
  varying vec3 vLocal;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vec3 local = (uRootInverse * world).xyz;
    vLocal = local;
    gl_Position = projectionMatrix * viewMatrix * uRoot * vec4(laidFlat(local), 1.0);
  }
`;

const SKY_FRAGMENT = /* glsl */ `
  ${COMMON}
  varying vec3 vLocal;
  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  void main() {
    vec3 d = normalize(vLocal - uCamLocal);
    vec3 c = skyColour(d);
    vec3 flat_ = normalize(vec3(d.x, 0.0, d.z) + vec3(0.0, 0.0, -1e-4));
    float west = max(dot(flat_, WEST), 0.0);
    // Clouds, a layer overhead seen from below, in long streaks, lit from
    // underneath by the afterglow.
    if (d.y > 0.0) {
      vec2 uv = d.xz / (d.y + 0.06) * 0.42;
      uv.x += uTime * 0.006;
      float n = texture2D(uNoise, uv * vec2(0.22, 1.1)).r * 0.62 + texture2D(uNoise, uv * vec2(0.7, 3.1) + 0.3).g * 0.38;
      float cloud = smoothstep(0.5, 0.74, n) * smoothstep(0.015, 0.1, d.y) * (1.0 - smoothstep(0.3, 0.62, d.y));
      vec3 lit = mix(vec3(0.16, 0.08, 0.17), vec3(1.0, 0.46, 0.3), pow(west, 1.8) * (1.0 - smoothstep(0.05, 0.35, d.y)));
      lit = mix(lit, lit * vec3(1.15, 0.85, 0.8), texture2D(uNoise, uv * 2.0).b - 0.5);
      c = mix(c, lit, cloud * 0.9);
      // The first stars, where the sky is darkest.
      float e = asin(clamp(d.y, -1.0, 1.0));
      float az = atan(d.x, -d.z);
      vec2 cell = vec2(az, e) * 140.0;
      vec2 id = floor(cell);
      float r = hash(id);
      if (r > 0.95) {
        vec2 at = id + vec2(hash(id + 3.1), hash(id + 7.7)) * 0.7 + 0.15;
        float k = length((cell - at) * vec2(cos(e), 1.0));
        float twinkle = 1.0 + uAlive * 0.35 * sin(uTime * (2.0 + 3.0 * r) + r * 60.0);
        float star = smoothstep(0.16, 0.0, k) * (0.35 + (r - 0.95) * 30.0) * twinkle;
        star *= smoothstep(0.14, 0.4, d.y) * (1.0 - cloud) * (1.0 - west * 0.85);
        c += vec3(0.9, 0.92, 1.0) * star;
      }
    }
    // A new moon in the south east, its lit side towards the set sun.
    vec3 moon = normalize(vec3(0.3, 0.255, -1.0));
    float m = acos(clamp(dot(d, moon), -1.0, 1.0));
    float disc = smoothstep(0.0125, 0.011, m);
    vec3 shadowAt = normalize(moon + vec3(0.0065, 0.0032, 0.0));
    float hidden = smoothstep(0.0112, 0.0096, acos(clamp(dot(d, shadowAt), -1.0, 1.0)));
    c = mix(c, vec3(0.95, 0.78, 0.55), disc * (1.0 - hidden) * 0.9);
    c += vec3(0.3, 0.24, 0.3) * exp(-m * 40.0) * 0.35;
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** The water: the sky and the land reflected on its ripples, and every light as a broken path towards the eye. */
const SEA_VERTEX = SKY_VERTEX;

const SEA_FRAGMENT = /* glsl */ `
  ${COMMON}
  uniform vec4 uLights[${LIGHTS}];
  uniform vec4 uLightColours[${LIGHTS}];
  uniform sampler2D uLand;
  varying vec3 vLocal;
  void main() {
    vec3 p = vLocal;
    vec3 toward = p - uCamLocal;
    float far = length(toward);
    vec3 v = toward / far;
    vec2 q = p.xz;
    float t = uTime;
    vec2 s1 = texture2D(uNoise, q * vec2(0.8, 2.4) + vec2(t * 0.011, t * 0.03)).ba - 0.5;
    vec2 s2 = texture2D(uNoise, q * vec2(2.1, 5.8) - vec2(t * 0.02, t * 0.05)).ba - 0.5;
    vec2 slope = (s1 * 0.55 + s2 * 0.4) * 0.55 / (1.0 + far * 0.25);
    vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
    vec3 r = reflect(v, n);
    r.y = abs(r.y) + 0.002;
    float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(-v, n), 0.0), 5.0);
    fresnel = mix(0.42, 1.0, fresnel);
    vec3 c = vec3(0.004, 0.012, 0.022) + skyColour(r) * fresnel * 0.85;
    // The land seen in the water: where the reflected line meets it, by the
    // outline of the land as the camera's mirror image sees it.
    float az = atan(r.x, -r.z);
    float u = clamp(az / 3.14159265 + 0.5, 0.0, 1.0);
    float landUp = texture2D(uLand, vec2(u, 0.5)).r * 0.5 - 0.05;
    float up = asin(clamp(r.y, 0.0, 1.0));
    float land = smoothstep(landUp + 0.004, landUp - 0.004, up);
    vec3 shore = vec3(0.022, 0.02, 0.034) + vec3(0.1, 0.04, 0.02) * pow(max(dot(normalize(vec3(r.x, 0.0, r.z)), WEST), 0.0), 2.0);
    c = mix(c, shore, land);
    // The painter's strokes, long and level.
    float stroke = texture2D(uNoise, q * vec2(1.1, 8.0) + vec2(0.0, t * 0.006)).r;
    c *= 0.82 + 0.36 * stroke;
    // The lights, each a broken path on the water towards the eye.
    for (int i = 0; i < ${LIGHTS}; i++) {
      vec4 light = uLights[i];
      vec4 lc = uLightColours[i];
      if (lc.a <= 0.0) continue;
      vec3 image = vec3(light.x, 2.0 * SEA_Y - light.y, light.z);
      vec3 toImage = image - uCamLocal;
      float k = (SEA_Y - uCamLocal.y) / toImage.y;
      vec2 hit = uCamLocal.xz + toImage.xz * k;
      vec2 a = hit - uCamLocal.xz;
      float there = length(a);
      a /= there;
      vec2 b = q - uCamLocal.xz;
      float along = dot(b, a);
      float across = abs(b.x * a.y - b.y * a.x) / max(along, 1e-3);
      float path = exp(-pow(across / lc.a, 2.0)) * smoothstep(there * 0.62, there * 0.86, along) * (1.0 - smoothstep(there * 1.0, there * 1.07, along));
      float broken = smoothstep(0.42, 0.68, texture2D(uNoise, q * vec2(3.0, 26.0) + vec2(float(i) * 0.37, t * 0.05)).r);
      c += lc.rgb * path * (0.25 + 0.75 * broken);
    }
    c = hazed(c, p);
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** Glows round the lights: a soft disc facing the eye. */
const GLOW_VERTEX = /* glsl */ `
  ${COMMON}
  uniform vec4 uLights[${LIGHTS}];
  uniform vec4 uLightColours[${LIGHTS}];
  attribute float aLight;
  attribute vec2 aCorner;
  varying vec2 vCorner;
  varying vec3 vColour;
  void main() {
    vec4 light = uLights[int(aLight)];
    vec4 lc = uLightColours[int(aLight)];
    vec3 local = light.xyz;
    vec4 placed = uRoot * vec4(laidFlat(local), 1.0);
    vec4 mv = viewMatrix * placed;
    float scale = length(uRoot[0].xyz);
    mv.xy += aCorner * light.w * scale * flatScale(local);
    vCorner = aCorner;
    vColour = lc.rgb;
    gl_Position = projectionMatrix * mv;
  }
`;

const GLOW_FRAGMENT = /* glsl */ `
  varying vec2 vCorner;
  varying vec3 vColour;
  void main() {
    float d = length(vCorner);
    float a = exp(-d * d * 5.0) * 0.85 + exp(-d * d * 40.0) * 0.6;
    gl_FragColor = vec4(vColour * a, 0.0);
    #include <colorspace_fragment>
  }
`;

/** The lighthouse's beams: a cone of light fading along its length and soft at its edges. */
const BEAM_VERTEX = /* glsl */ `
  #include <clipping_planes_pars_vertex>
  ${COMMON}
  varying float vAlong;
  varying vec3 vNormalView;
  varying vec3 vView;
  void main() {
    vAlong = position.x / ${BEAM_LENGTH.toFixed(1)};
    vec4 world = modelMatrix * vec4(position, 1.0);
    #ifdef OUTSIDE
      vec4 placed = world;
    #else
      vec3 local = (uRootInverse * world).xyz;
      vec4 placed = uRoot * vec4(laidFlat(local), 1.0);
    #endif
    vec4 mvPosition = viewMatrix * placed;
    vNormalView = normalize(mat3(viewMatrix) * mat3(modelMatrix) * normal);
    vView = mvPosition.xyz;
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }
`;

const BEAM_FRAGMENT = /* glsl */ `
  #include <clipping_planes_pars_fragment>
  uniform float uStrength;
  varying float vAlong;
  varying vec3 vNormalView;
  varying vec3 vView;
  void main() {
    #include <clipping_planes_fragment>
    float facing = abs(dot(normalize(vNormalView), normalize(-vView)));
    float k = pow(1.0 - clamp(vAlong, 0.0, 1.0), 1.7) * smoothstep(0.0, 0.025, vAlong) * pow(facing, 1.3) * uStrength;
    gl_FragColor = vec4(vec3(1.0, 0.86, 0.6) * k, 0.0);
    #include <colorspace_fragment>
  }
`;

/**
 * Additive light, over the camera's picture as well: it adds its colour,
 * already multiplied by its strength, and leaves the canvas's alpha alone.
 */
function asLight(THREE, material) {
  Object.assign(material, {
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  });
  return material;
}

/** Drawn only where the opening was drawn first. */
const THROUGH_THE_OPENING = (THREE) => ({
  stencilWrite: true,
  stencilRef: OPENING,
  stencilFunc: THREE.EqualStencilFunc,
  stencilFail: THREE.KeepStencilOp,
  stencilZFail: THREE.KeepStencilOp,
  stencilZPass: THREE.KeepStencilOp,
});

// ------------------------------------------------------------------ the land's outline, for its reflection

/** The heights of the land on a grid, for the outline the water reflects. */
class LandHeights {
  constructor(blocks) {
    this.x0 = -12;
    this.x1 = 12;
    this.z0 = -26;
    this.z1 = -0.4;
    this.step = 0.06;
    this.nx = Math.round((this.x1 - this.x0) / this.step) + 1;
    this.nz = Math.round((this.z1 - this.z0) / this.step) + 1;
    this.h = new Float32Array(this.nx * this.nz);
    for (let j = 0; j < this.nz; j += 1) {
      const z = this.z0 + j * this.step;
      for (let i = 0; i < this.nx; i += 1) {
        const x = this.x0 + i * this.step;
        this.h[j * this.nx + i] = Math.max(townGround(x, z), headlandGround(x, z), SEA);
      }
    }
    for (const b of blocks) {
      for (let j = Math.floor((b.z0 - this.z0) / this.step); j <= Math.ceil((b.z1 - this.z0) / this.step); j += 1) {
        for (let i = Math.floor((b.x0 - this.x0) / this.step); i <= Math.ceil((b.x1 - this.x0) / this.step); i += 1) {
          if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) continue;
          const k = j * this.nx + i;
          this.h[k] = Math.max(this.h[k], b.top);
        }
      }
    }
  }

  at(x, z) {
    const fi = (x - this.x0) / this.step;
    const fj = (z - this.z0) / this.step;
    if (fi < 0 || fj < 0 || fi >= this.nx - 1 || fj >= this.nz - 1) return SEA;
    const i = Math.floor(fi);
    const j = Math.floor(fj);
    const u = fi - i;
    const w = fj - j;
    const k = j * this.nx + i;
    const h = this.h;
    return mix(mix(h[k], h[k + 1], u), mix(h[k + this.nx], h[k + this.nx + 1], u), w);
  }

  /**
   * How high the land stands, as an angle, in each direction from `from`
   * (the camera's mirror image under the water), for directions from 90
   * degrees left to 90 right of straight into the picture, into `out`
   * (0 to 255 for -0.05 to 0.45 radians).
   */
  outline(from, out) {
    const n = out.length;
    for (let k = 0; k < n; k += 1) {
      const az = ((k + 0.5) / n - 0.5) * Math.PI;
      const dx = Math.sin(az);
      const dz = -Math.cos(az);
      let most = -0.05;
      let d = 0.25;
      for (let s = 0; s < 72; s += 1) {
        const x = from.x + dx * d;
        const z = from.z + dz * d;
        if (z < this.z0) break;
        const rise = this.at(x, z) - from.y;
        if (this.at(x, z) > SEA + 0.001) most = Math.max(most, Math.atan(rise / d));
        d *= 1.065;
      }
      out[k] = Math.round(Math.min(Math.max((most + 0.05) / 0.5, 0), 1) * 255);
    }
  }
}

// ------------------------------------------------------------------ the picture

/**
 * The harbour, its frame and what comes out of it. The page holds and places
 * `root` (on the picture, scaled by its width), calls `show()` when the
 * picture is first found, and `update(delta, camera)` every frame.
 */
export class LivingPicture {
  /** `metresPerWidth`: how wide the picture is in metres, for how far the gulls fly out. */
  constructor(THREE, { metresPerWidth = 0.25 } = {}) {
    this.THREE = THREE;
    this.metresPerWidth = metresPerWidth;
    this.random = seeded(29);
    this.root = new THREE.Group();
    this.root.name = 'a picture that comes alive';
    this.phase = 'hidden';
    this.wake = false;
    this.since = 0;
    this.time = 0;
    this.gullsLaunched = 0;
    this.nextGullAt = 0;
    this.camLocal = new THREE.Vector3(0, 0, EYE);
    // Where the harbour is seen from: the eye while it is the painting, the camera once deep.
    this.viewpoint = new THREE.Vector3(0, 0, EYE);

    const noise = noiseTexture(THREE);
    this.landPicture = new THREE.DataTexture(new Uint8Array(256 * 4), 256, 1, THREE.RGBAFormat);
    this.landPicture.magFilter = THREE.LinearFilter;
    this.landPicture.minFilter = THREE.LinearFilter;
    this.landOutline = new Uint8Array(256);
    this.lastOutlineFrom = new THREE.Vector3(Infinity, 0, 0);
    this.uniforms = {
      uTime: { value: 0 },
      uDepth: { value: 0 },
      uAlive: { value: 0 },
      uRoot: { value: new THREE.Matrix4() },
      uRootInverse: { value: new THREE.Matrix4() },
      uEye: { value: new THREE.Vector3(0, 0, EYE) },
      uCamLocal: { value: this.viewpoint },
      uNoise: { value: noise },
      uLand: { value: this.landPicture },
      uLights: { value: Array.from({ length: LIGHTS }, () => new THREE.Vector4()) },
      uLightColours: { value: Array.from({ length: LIGHTS }, () => new THREE.Vector4()) },
    };
    this.disposables = [noise, this.landPicture];

    this.build();
  }

  build() {
    const { THREE, uniforms, random } = this;
    const root = this.root;
    const material = (vertexShader, fragmentShader, extra = {}, own = {}) => {
      // Not tone mapped: the harbour is drawn in the painting's own colours,
      // whatever the page does with the rest of its scene.
      const made = new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: { ...uniforms, ...own }, toneMapped: false, ...extra });
      this.disposables.push(made);
      return made;
    };
    const keep = (mesh, name, order) => {
      mesh.name = name;
      mesh.renderOrder = order;
      mesh.frustumCulled = false;
      this.disposables.push(mesh.geometry);
      return mesh;
    };

    // The frame, gilt.
    this.frameMaterial = new THREE.MeshStandardMaterial({ color: 0xd2a04a, metalness: 1, roughness: 0.36, vertexColors: true, side: THREE.DoubleSide });
    this.disposables.push(this.frameMaterial);
    this.frame = keep(new THREE.Mesh(frameGeometry(THREE), this.frameMaterial), 'frame', 0);
    root.add(this.frame);

    // The opening: the picture's rectangle, into the stencil buffer only.
    this.opening = keep(new THREE.Mesh(new THREE.PlaneGeometry(1, A), new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: false,
      stencilWrite: true,
      stencilRef: OPENING,
      stencilFunc: THREE.AlwaysStencilFunc,
      stencilZPass: THREE.ReplaceStencilOp,
    })), 'the opening', 1);
    this.disposables.push(this.opening.material);
    root.add(this.opening);

    // The harbour.
    const harbour = new THREE.Group();
    harbour.name = 'the harbour';
    this.harbour = harbour;
    root.add(harbour);
    const through = THROUGH_THE_OPENING(THREE);

    const sky = new THREE.SphereGeometry(150, 48, 24);
    harbour.add(keep(new THREE.Mesh(sky, material(SKY_VERTEX, SKY_FRAGMENT, { side: THREE.BackSide, depthWrite: false, ...through })), 'sky', 2));

    // The water: a grid, closer together near the eye, so that it lies
    // flat on the picture as it should while the harbour deepens.
    const zs = samples([[-0.01, -3, 0.1], [-3, -20, 0.6], [-20, -150, 10]]);
    const xs = samples([[-150, -20, 10], [-20, -3, 1], [-3, 3, 0.1], [3, 20, 1], [20, 150, 10]]);
    const water = heightField(THREE, () => SEA, xs, zs);
    harbour.add(keep(new THREE.Mesh(water, material(SEA_VERTEX, SEA_FRAGMENT, through)), 'sea', 3));

    // The land, the town and everything standing still, in one.
    const parts = new Parts(THREE);
    const lumps = (x, z) => lumpy(x, z);
    const town = heightField(THREE, townGround,
      samples([[-16, -7, 0.5], [-7, -3, 0.1], [-3, -1.4, 0.05], [-1.4, 0.05, 0.03]]),
      samples([[-1.9, -2.12, 0.01], [-2.12, -4, 0.05], [-4, -9, 0.12], [-9, -26, 0.5]]));
    parts.add(town, landColour(lumps, { quay: true }));
    const headland = heightField(THREE, headlandGround,
      samples([[0.3, 2.5, 0.035], [2.5, 6, 0.1], [6, 18, 0.5]]),
      samples([[-1.9, -5.5, 0.04], [-5.5, -10, 0.12], [-10, -26, 0.5]]));
    parts.add(headland, landColour(lumps));
    const lights = [];
    const blocks = buildTown(THREE, parts, random, lights);
    buildChurch(THREE, parts, blocks);
    buildGreenery(THREE, parts, random, blocks);
    buildFarLights(THREE, parts, random);
    const lit = LIT;
    const { lamp, cottage } = buildLighthouse(THREE, parts, lit);
    const harbourLight = buildBreakwater(THREE, parts, random);
    const quayLamps = buildPosts(THREE, parts);
    // Seen from both sides: the shapes are not all wound one way.
    const solidMaterial = material(SOLID_VERTEX, SOLID_FRAGMENT, { side: THREE.DoubleSide, ...through });
    this.stillMaterial = solidMaterial;
    this.still = parts.geometries().map((g, i) => {
      const mesh = keep(new THREE.Mesh(g, solidMaterial), `land and town ${i + 1}`, 3);
      harbour.add(mesh);
      return mesh;
    });
    this.heights = new LandHeights(blocks);

    // The boats, each its own, to rock on the water.
    this.boats = BOATS.map((b) => {
      const made = b.kind === 'sailing' ? sailingBoat(THREE, b.length, HULLS[b.colours])
        : b.kind === 'rowing' ? rowingBoat(THREE, b.length) : fishingBoat(THREE, b.length, HULLS[b.colours], random);
      const mesh = keep(new THREE.Mesh(made.geometry, solidMaterial), `boat ${b.colours}`, 3);
      mesh.position.set(b.at[0], SEA, b.at[1]);
      mesh.rotation.y = b.heading;
      harbour.add(mesh);
      return { ...b, mesh, lantern: made.lantern ? new THREE.Vector3(...made.lantern) : null };
    });

    // The lights: the lighthouse's lamp, the harbour's two, the quay's lamps,
    // the boats' lanterns, the windows nearest the water.
    this.lights = [
      { at: lamp, size: 0.05, colour: linear(255, 226, 170), strength: 1.0, streak: 0.012, name: 'lamp' },
      { at: harbourLight, size: 0.03, colour: linear(90, 255, 150), strength: 0.9, streak: 0.008 },
      { at: [-0.42, SEA + 0.08, -2.03], size: 0.028, colour: linear(255, 80, 60), strength: 0.8, streak: 0.008 },
      ...quayLamps.map((at) => ({ at, size: 0.026, colour: LIT, strength: 0.75, streak: 0.007 })),
      { at: cottage, size: 0.014, colour: LIT, strength: 0.4, streak: 0.006 },
      ...this.boats.filter((b) => b.lantern).map((b) => ({ at: [0, 0, 0], boat: b, size: 0.02, colour: LIT, strength: 0.7, streak: 0.005 })),
      ...lights,
    ].slice(0, LIGHTS);
    this.placeLights();
    // Their glows, one quad each.
    const glow = new THREE.BufferGeometry();
    const corners = [];
    const which = [];
    const index = [];
    for (let i = 0; i < this.lights.length; i += 1) {
      corners.push(-1, -1, 1, -1, 1, 1, -1, 1);
      which.push(i, i, i, i);
      index.push(4 * i, 4 * i + 1, 4 * i + 2, 4 * i, 4 * i + 2, 4 * i + 3);
    }
    glow.setAttribute('position', new THREE.Float32BufferAttribute(new Array(this.lights.length * 12).fill(0), 3));
    glow.setAttribute('aCorner', new THREE.Float32BufferAttribute(corners, 2));
    glow.setAttribute('aLight', new THREE.Float32BufferAttribute(which, 1));
    glow.setIndex(index);
    harbour.add(keep(new THREE.Mesh(glow, asLight(THREE, material(GLOW_VERTEX, GLOW_FRAGMENT, through))), 'glows', 4));

    // The beams, twice: in the harbour, and where they have come out
    // through the opening into the room.
    const cone = new THREE.ConeGeometry(0.42, BEAM_LENGTH, 40, 1, true);
    cone.translate(0, -BEAM_LENGTH / 2, 0);
    cone.rotateZ(Math.PI / 2);
    const twin = cone.clone().rotateY(Math.PI);
    const beams = new THREE.BufferGeometry();
    const pos = [...cone.attributes.position.array, ...twin.attributes.position.array];
    const nor = [...cone.attributes.normal.array, ...twin.attributes.normal.array];
    const ind = [...cone.index.array, ...Array.from(twin.index.array, (i) => i + cone.attributes.position.count)];
    beams.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    beams.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    beams.setIndex(ind);
    cone.dispose();
    twin.dispose();
    this.lamp = new THREE.Vector3(...lamp);
    this.beamInside = keep(new THREE.Mesh(beams, asLight(THREE, material(BEAM_VERTEX, BEAM_FRAGMENT, { side: THREE.DoubleSide, clipping: true, ...through }, { uStrength: { value: 0.42 } }))), 'beam', 4);
    this.beamInside.position.copy(this.lamp);
    harbour.add(this.beamInside);
    const outsideBeam = asLight(THREE, material(BEAM_VERTEX, BEAM_FRAGMENT, { side: THREE.DoubleSide, clipping: true, defines: { OUTSIDE: '' } }, { uStrength: { value: 0.3 } }));
    this.beamOutside = keep(new THREE.Mesh(beams, outsideBeam), 'beam, in the room', 6);
    this.beamOutside.position.copy(this.lamp);
    root.add(this.beamOutside);

    // The gulls: in the harbour, and the same gulls where they are in the room.
    const gull = gullGeometry(THREE);
    this.gullInside = new THREE.InstancedMesh(gull, material(SOLID_VERTEX, SOLID_FRAGMENT, { clipping: true, side: THREE.DoubleSide, defines: { GULL: '' }, ...through }), GULLS.length);
    keep(this.gullInside, 'gulls', 3);
    this.gullOutside = new THREE.InstancedMesh(gull, material(SOLID_VERTEX, SOLID_FRAGMENT, { clipping: true, side: THREE.DoubleSide, defines: { GULL: '', OUTSIDE: '' } }), GULLS.length);
    keep(this.gullOutside, 'gulls, in the room', 5);
    this.gullOutside.instanceMatrix = this.gullInside.instanceMatrix;
    this.beat = new THREE.InstancedBufferAttribute(new Float32Array(GULLS.length * 2), 2);
    this.beat.setUsage(THREE.DynamicDrawUsage);
    gull.setAttribute('aBeat', this.beat);
    this.gullInside.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    harbour.add(this.gullInside);
    root.add(this.gullOutside);
    this.gulls = GULLS.map((g, i) => ({
      ...g,
      index: i,
      angle: g.start,
      phase: 1.3 * i,
      mode: 'circling',
      path: null,
      along: 0,
      length: 0,
      place: new THREE.Vector3(),
      heading: new THREE.Vector3(),
      bank: 0,
    }));

    // The planes that cut what is drawn: the picture's, each way, and the
    // four from the lamp through the opening's edges.
    const plane = (nx, ny, nz, c = 0) => new THREE.Plane(new THREE.Vector3(nx, ny, nz), c);
    this.localPlanes = { behind: plane(0, 0, -1), before: plane(0, 0, 1), sides: [] };
    const corners4 = [[-0.5, -A / 2], [0.5, -A / 2], [0.5, A / 2], [-0.5, A / 2]].map(([x, y]) => new THREE.Vector3(x, y, 0));
    for (let k = 0; k < 4; k += 1) {
      const p = corners4[k];
      const q = corners4[(k + 1) % 4];
      const s = new THREE.Plane().setFromCoplanarPoints(this.lamp, p, q);
      if (s.distanceToPoint(new THREE.Vector3(0, 0, 1)) < 0) s.negate();
      this.localPlanes.sides.push(s);
    }
    this.planes = {
      behind: this.localPlanes.behind.clone(),
      before: this.localPlanes.before.clone(),
      sides: this.localPlanes.sides.map((p) => p.clone()),
    };
    this.gullInside.material.clippingPlanes = [this.planes.behind];
    this.beamInside.material.clippingPlanes = [this.planes.behind];
    this.gullOutside.material.clippingPlanes = [this.planes.before];
    this.beamOutside.material.clippingPlanes = [this.planes.before, ...this.planes.sides];

    this.root.visible = false;
    this.placeGulls(0);
    this.setBeam(0);
  }

  /** The lights' places and colours into the shaders' uniforms (the boats' lanterns move). */
  placeLights(beamFacing = 0) {
    const v = new this.THREE.Vector3();
    for (let i = 0; i < LIGHTS; i += 1) {
      const light = this.lights[i];
      const at = this.uniforms.uLights.value[i];
      const colour = this.uniforms.uLightColours.value[i];
      if (!light) {
        colour.set(0, 0, 0, 0);
        continue;
      }
      if (light.boat) {
        v.copy(light.boat.lantern);
        light.boat.mesh.updateMatrix();
        v.applyMatrix4(light.boat.mesh.matrix);
        at.set(v.x, v.y, v.z, light.size);
      } else {
        at.set(light.at[0], light.at[1], light.at[2], light.size);
      }
      let strength = light.strength;
      if (light.name === 'lamp') {
        strength *= 1 + 5 * beamFacing;
        at.w = light.size * (1 + 2.5 * beamFacing);
      }
      colour.set(light.colour[0] * strength, light.colour[1] * strength, light.colour[2] * strength, light.streak * (light.name === 'lamp' ? 1 + 2 * beamFacing : 1));
    }
  }

  /** The beams' turn at a time. */
  setBeam(time) {
    this.beamAngle = 2.55 + (time * Math.PI * 2) / BEAM_TURN_S;
    this.beamInside.rotation.y = this.beamAngle;
    this.beamOutside.rotation.y = this.beamAngle;
  }

  /** How squarely a beam faces the camera: 1 straight at it. */
  beamFacing() {
    const toCamera = this.viewpoint.clone().sub(this.lamp);
    toCamera.y = 0;
    toCamera.normalize();
    // A beam along +x of its holder, turned by beamAngle about +y; and its twin opposite.
    const dir = new this.THREE.Vector3(Math.cos(this.beamAngle), 0, -Math.sin(this.beamAngle));
    const facing = Math.abs(dir.dot(toCamera));
    return facing ** 60;
  }

  /** Each gull where it is at `time` on its circle, or along its way out and back. */
  placeGulls(dt) {
    const { THREE } = this;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const roll = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const zero = new THREE.Vector3();
    const s = new THREE.Vector3();
    for (const g of this.gulls) {
      let size = 1;
      if (g.mode === 'circling') {
        g.angle += g.rate * dt;
        const [cx, cy, cz] = g.centre;
        g.place.set(cx + g.radius * Math.cos(g.angle), cy + 0.03 * Math.sin(2 * g.angle + g.phase), cz + g.radius * Math.sin(g.angle));
        g.heading.set(-Math.sin(g.angle) * Math.sign(g.rate), 0.06 * Math.cos(2 * g.angle + g.phase), Math.cos(g.angle) * Math.sign(g.rate)).normalize();
        g.bank = -0.45 * Math.sign(g.rate);
      } else {
        g.along = Math.min(g.along + dt * this.gullSpeed(), g.length);
        const u = g.along / g.length;
        g.path.getPointAt(u, g.place);
        g.path.getTangentAt(u, g.heading);
        const ahead = g.path.getTangentAt(Math.min(u + 0.02, 1));
        const turn = g.heading.clone().cross(ahead).y;
        g.bank = Math.max(-0.8, Math.min(0.8, g.bank * 0.9 + 0.1 * -turn * 40));
        size = 1 + (GULL_OUT_SIZE - 1) * smooth(-0.05, 0.6, g.place.z);
        if (u >= 1) this.homeAgain(g);
      }
      m.lookAt(g.heading, zero, up);
      q.setFromRotationMatrix(m);
      roll.setFromAxisAngle(new THREE.Vector3(0, 0, 1), g.bank);
      q.multiply(roll);
      s.setScalar(size);
      m.compose(g.place, q, s);
      this.gullInside.setMatrixAt(g.index, m);
      // Beating, except now and then while it glides.
      const gliding = Math.sin(this.time * 0.37 + g.phase * 2.1) > 0.35 ? 0.25 : 1;
      this.beat.setXY(g.index, g.phase, 0.55 * gliding);
    }
    this.gullInside.instanceMatrix.needsUpdate = true;
    this.beat.needsUpdate = true;
  }

  /** How fast a gull flies out in the room, in widths a second. */
  gullSpeed() {
    return GULL_SPEED_M / this.metresPerWidth;
  }

  /** Back on its circle, where its way back brought it. */
  homeAgain(g) {
    g.mode = 'circling';
    g.path = null;
    const [cx, , cz] = g.centre;
    g.angle = Math.atan2(g.place.z - cz, g.place.x - cx);
  }

  /**
   * Send a gull out: through the opening into the room, round the person
   * holding the phone, and back in. Its way is laid when it sets off, by
   * where the camera is then.
   */
  sendOut(g) {
    const { THREE, random } = this;
    const V = THREE.Vector3;
    const round = ROUND_THE_PERSON_M / this.metresPerWidth;
    const farthest = FARTHEST_OUT_M / this.metresPerWidth;
    const person = this.camLocal.clone();
    if (person.z < 0.5) person.z = 0.5;
    if (person.length() > farthest) person.setLength(farthest);
    const toward = person.clone().normalize();
    const side = new V(0, 1, 0).cross(toward).normalize();
    if (side.lengthSq() < 0.5) side.set(1, 0, 0);
    const up = toward.clone().cross(side).normalize();
    const way = random() < 0.5 ? 1 : -1;
    const out = new V(-0.28 + 0.56 * random(), -0.08 + 0.26 * random(), 0);
    const back = new V(-0.28 + 0.56 * random(), -0.08 + 0.26 * random(), 0);
    const r = Math.max(round, 0.32 * person.length());
    const around = (along, across, high) => person.clone()
      .addScaledVector(toward, along)
      .addScaledVector(side, across * way)
      .addScaledVector(up, high);
    const [cx, cy, cz] = g.centre;
    const landing = new V(cx + g.radius * Math.cos(g.angle + 2.4), cy, cz + g.radius * Math.sin(g.angle + 2.4));
    const points = [
      g.place.clone(),
      out.clone().add(new V(0, -0.02, -0.4)),
      out.clone().add(new V(0, 0.02, 0.35)),
      around(-0.45 * person.length(), 0.75 * r, 0.12 * r),
      around(-0.05 * r, r, 0.3 * r),
      around(0.75 * r, 0.1 * r, 0.45 * r),
      around(0.05 * r, -r, 0.3 * r),
      around(-0.5 * person.length(), -0.6 * r, 0.12 * r),
      back.clone().add(new V(0, 0.02, 0.35)),
      back.clone().add(new V(0, -0.02, -0.4)),
      landing,
    ];
    g.path = new THREE.CatmullRomCurve3(points, false, 'centripetal');
    g.length = g.path.getLength();
    g.along = 0;
    g.mode = 'out';
    this.gullsLaunched += 1;
  }

  /**
   * The picture is found: shown as the painting, still and flat. It comes
   * alive once `awaken()` has been called and it has been shown a moment.
   */
  show() {
    if (this.phase !== 'hidden') return;
    this.root.visible = true;
    this.phase = 'painting';
    this.since = 0;
  }

  /** Let it come alive: at once if it has been shown a moment, else as soon as it has. */
  awaken() {
    this.wake = true;
  }

  /** Hidden, and back to the painting, to be shown again. */
  hide() {
    this.again();
    this.wake = false;
    this.phase = 'hidden';
    this.root.visible = false;
  }

  /** From the painting again: flat and still, the gulls home, then it comes alive once more. */
  again() {
    this.time = 0;
    if (this.phase !== 'hidden') this.phase = 'painting';
    this.since = 0;
    this.uniforms.uDepth.value = 0;
    this.uniforms.uAlive.value = 0;
    this.uniforms.uTime.value = 0;
    for (const g of this.gulls) {
      g.mode = 'circling';
      g.path = null;
      g.angle = g.start;
    }
    this.gullsLaunched = 0;
    this.placeGulls(0);
    this.setBeam(0);
    for (const b of this.boats) {
      b.mesh.position.y = SEA;
      b.mesh.rotation.set(0, b.heading, 0);
    }
  }

  /** Every frame: time, the harbour's depth, what moves, and where the camera is. */
  update(delta, camera) {
    const { THREE, uniforms } = this;
    const dt = Math.min(Math.max(delta, 0), 0.1);
    this.root.updateWorldMatrix(true, false);
    uniforms.uRoot.value.copy(this.root.matrixWorld);
    uniforms.uRootInverse.value.copy(this.root.matrixWorld).invert();
    if (camera) {
      camera.updateMatrixWorld();
      this.camLocal.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(uniforms.uRootInverse.value);
    }
    // The planes that cut, in the world.
    const m = this.root.matrixWorld;
    this.planes.behind.copy(this.localPlanes.behind).applyMatrix4(m);
    this.planes.before.copy(this.localPlanes.before).applyMatrix4(m);
    this.localPlanes.sides.forEach((p, i) => this.planes.sides[i].copy(p).applyMatrix4(m));

    if (this.phase === 'hidden') return;
    this.since += dt;
    if (this.phase === 'painting') {
      if (this.wake && this.since >= STILL_S) {
        this.phase = 'waking';
        this.since = 0;
      }
    } else {
      this.time += dt;
      const waking = this.phase === 'waking';
      uniforms.uDepth.value = waking ? ease(this.since / DEEPEN_S) : 1;
      uniforms.uAlive.value = waking ? ease(this.since / STIR_S) : 1;
      if (waking && this.since >= STIR_S) {
        this.phase = 'alive';
        this.since = 0;
        this.nextGullAt = 0.8;
      }
    }
    uniforms.uTime.value = this.time;
    this.viewpoint.lerpVectors(uniforms.uEye.value, this.camLocal, uniforms.uDepth.value);
    const alive = uniforms.uAlive.value;

    // The boats rock as the water moves.
    for (const b of this.boats) {
      const t = this.time;
      b.mesh.position.y = SEA + alive * 0.006 * Math.sin(t * 1.1 + b.phase);
      b.mesh.rotation.set(alive * 0.06 * Math.sin(t * 0.9 + b.phase * 1.7), b.heading, alive * 0.03 * Math.sin(t * 1.3 + b.phase));
      b.mesh.rotation.order = 'YXZ';
    }
    this.setBeam(this.time);
    this.placeLights(this.beamFacing());
    // Gulls go out once it is alive: three in turn, then one now and then.
    if (this.phase === 'alive') {
      this.nextGullAt -= dt;
      if (this.nextGullAt <= 0) {
        const home = this.gulls.filter((g) => g.mode === 'circling');
        if (home.length) {
          const order = [0, 4, 1, 5, 3, 2];
          const g = order.map((i) => this.gulls[i]).find((gg) => gg.mode === 'circling') || home[0];
          this.sendOut(g);
        }
        this.nextGullAt = this.gullsLaunched < 3 ? 1.6 : 8 + 4 * this.random();
      }
    }
    this.placeGulls(this.phase === 'painting' ? 0 : dt);
    // The land's outline, for its reflection, as the camera's mirror image sees it.
    const from = new THREE.Vector3(this.viewpoint.x, 2 * SEA - this.viewpoint.y, Math.max(this.viewpoint.z, 0.2));
    if (from.distanceTo(this.lastOutlineFrom) > 0.03) {
      this.lastOutlineFrom.copy(from);
      this.heights.outline(from, this.landOutline);
      const data = this.landPicture.image.data;
      for (let i = 0; i < 256; i += 1) data[i * 4] = this.landOutline[i];
      this.landPicture.needsUpdate = true;
    }
  }

  /** What the tests read: the phase, the depth, and where each gull is, in the picture's units and in the world. */
  state() {
    const { THREE } = this;
    return {
      phase: this.phase,
      depth: this.uniforms.uDepth.value,
      alive: this.uniforms.uAlive.value,
      time: this.time,
      launched: this.gullsLaunched,
      beam: this.beamAngle,
      gulls: this.gulls.map((g) => ({
        mode: g.mode,
        local: g.place.toArray(),
        world: g.place.clone().applyMatrix4(this.root.matrixWorld).toArray(),
        out: g.place.z > 0,
      })),
      camera: this.camLocal.toArray(),
      outsideClip: this.beamOutside.material.clippingPlanes.length,
      opening: this.opening.material.stencilRef,
      pieces: this.still.map((m) => m.geometry.attributes.position.count),
      harbourStencil: this.stillMaterial.stencilFunc === THREE.EqualStencilFunc ? 'equal' : 'other',
    };
  }

  /** Let go of everything made. */
  dispose() {
    this.root.removeFromParent();
    for (const d of this.disposables) d.dispose?.();
  }
}

/**
 * The painting: the harbour drawn from the eye through the picture, still,
 * `width` by `height` pixels (the picture's own shape), each pixel the mean
 * of `supersample` squared. RGBA rows from the top, in the screen's colours.
 * Drawn with the page's renderer, in a picture of its own: nothing of the
 * page's is touched.
 */
export function paintingPixels(THREE, renderer, width, height, { supersample = 2 } = {}) {
  const picture = new LivingPicture(THREE);
  const scene = new THREE.Scene();
  scene.add(picture.root);
  picture.root.visible = true;
  picture.frame.visible = false;
  picture.beamOutside.visible = false;
  picture.gullOutside.visible = false;
  // The opening drawn a little larger than the view, so that every pixel at
  // the edge is in it.
  picture.opening.scale.setScalar(1.05);
  picture.uniforms.uDepth.value = 1;
  const camera = new THREE.PerspectiveCamera((2 * Math.atan(A / 2 / EYE) * 180) / Math.PI, 1 / A, 0.05, 400);
  camera.position.set(0, 0, EYE);
  camera.updateMatrixWorld();
  picture.phase = 'painting';
  picture.update(0, camera);
  const W = width * supersample;
  const H = height * supersample;
  const tile = 1024;
  const target = new THREE.WebGLRenderTarget(Math.min(tile, W), Math.min(tile, H), { type: THREE.FloatType, depthBuffer: true, stencilBuffer: true });
  const sum = new Float32Array(width * height * 3);
  const kept = { target: renderer.getRenderTarget(), clipping: renderer.localClippingEnabled, autoClear: renderer.autoClear };
  const clear = renderer.getClearColor(new THREE.Color());
  const clearAlpha = renderer.getClearAlpha();
  renderer.localClippingEnabled = true;
  renderer.autoClear = true;
  renderer.setClearColor(0x000000, 1);
  const read = new Float32Array(Math.min(tile, W) * Math.min(tile, H) * 4);
  for (let ty = 0; ty < H; ty += tile) {
    for (let tx = 0; tx < W; tx += tile) {
      const tw = Math.min(tile, W - tx);
      const th = Math.min(tile, H - ty);
      target.setSize(tw, th);
      camera.setViewOffset(W, H, tx, ty, tw, th);
      camera.updateProjectionMatrix();
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.readRenderTargetPixels(target, 0, 0, tw, th, read);
      for (let y = 0; y < th; y += 1) {
        // Rows come from the bottom.
        const py = Math.floor((ty + th - 1 - y) / supersample);
        for (let x = 0; x < tw; x += 1) {
          const px = Math.floor((tx + x) / supersample);
          const i = (y * tw + x) * 4;
          const o = (py * width + px) * 3;
          sum[o] += read[i];
          sum[o + 1] += read[i + 1];
          sum[o + 2] += read[i + 2];
        }
      }
    }
  }
  renderer.setRenderTarget(kept.target);
  renderer.localClippingEnabled = kept.clipping;
  renderer.autoClear = kept.autoClear;
  renderer.setClearColor(clear, clearAlpha);
  target.dispose();
  picture.dispose();
  const out = new Uint8ClampedArray(width * height * 4);
  const n = supersample * supersample;
  const encode = (v) => {
    const c = Math.min(Math.max(v / n, 0), 1);
    return 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
  };
  for (let i = 0; i < width * height; i += 1) {
    out[i * 4] = encode(sum[i * 3]);
    out[i * 4 + 1] = encode(sum[i * 3 + 1]);
    out[i * 4 + 2] = encode(sum[i * 3 + 2]);
    out[i * 4 + 3] = 255;
  }
  return out;
}
