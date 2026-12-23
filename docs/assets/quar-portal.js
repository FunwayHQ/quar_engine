/**
 * The portal demo: a door standing in the room that opens on the sea.
 *
 * The door (its frame, its leaf and the stone step it stands on) belongs to
 * both worlds and is drawn as anything else is. The sea is drawn only where
 * the doorway has been drawn first, into the stencil buffer:
 *
 * - From in front of the door, the doorway writes 1 where it is seen and the
 *   sea is drawn only there (`EqualStencilFunc`), cut off at the door's plane
 *   (a clipping plane) so that nothing of it comes out into the room.
 * - From behind the door there is no doorway and no sea: it is a door frame.
 * - Once the phone has passed through the opening, the sea is drawn
 *   everywhere but the doorway (`NotEqualStencilFunc`), which then shows the
 *   room; walking back through it turns that round again.
 *
 * The doorway is not a flat rectangle but a shallow box, open on the side
 * the phone is on and hidden in the frame's depth: a flat one comes nearer
 * than the camera's near plane as the phone passes through it, is cut away
 * for that moment, and the sea would blink out.
 *
 * Nothing is downloaded: the door and the sea are made here from simple
 * shapes, their textures drawn when the page opens. Sizes are metres at the
 * door's real size; the page scales the root where the world is not in
 * metres. The door's front faces +Z; its plane (z = 0, the middle of the
 * frame's depth) is the portal, and the sea lies beyond it, at -Z.
 */

import { pictureTexture } from './quar-shared.js?v=bdd4c19e25';

/** The doorway, in metres: the clear opening and the step it stands on. */
export const DOOR = Object.freeze({ width: 0.9, height: 2.05, step: 0.025 });

/** How far off a door of its real size is typically placed: sizes it by distance where nothing else can. */
export const VIEW_DISTANCE = 2.6;

const W = DOOR.width;
const H = DOOR.height;
const STEP = DOOR.step;
/** The frame: its jambs' width, its depth (half each side of the door's plane), the head above the opening. */
const JAMB = 0.1;
const DEPTH = 0.16;
const HEAD = 0.22;
/** The frame's front face. */
const FACE = DEPTH / 2;
/** The stop the leaf shuts against: how far it stands into the opening, and where it lies in depth. */
const STOP = { into: 0.012, from: 0.02, to: 0.035 };
/** The leaf: its thickness, the gaps round it, its size. */
const LEAF = { thickness: 0.045, gap: 0.003, under: 0.007 };
const LW = W - 2 * LEAF.gap;
const LH = H - LEAF.under - LEAF.gap;
/** The porthole in the leaf: its middle and radius, in the leaf's own measure. */
const PORTHOLE = { x: LW / 2, y: 1.5, r: 0.15 };
/** How far the leaf opens, and how far it must be open before the phone can step through. */
const OPEN_ANGLE = (100 * Math.PI) / 180;
const ENTER_ANGLE = (45 * Math.PI) / 180;
/** The doorway's mask: how deep its box is (less than half the frame's depth) and how far it reaches into the frame round the opening. */
const MASK_DEPTH = 0.07;
const MASK_REACH = 0.01;
/** Where the phone counts as passing through the opening: inside the stops. */
const OPENING = { left: -W / 2 + STOP.into, right: W / 2 - STOP.into, bottom: STEP, top: STEP + H - STOP.into };
/** What the doorway writes into the stencil buffer, and what the sea is tested against. */
const DOORWAY = 1;

const COLOUR = {
  frame: 0xebe4d4,
  leaf: 0x0f3b4a,
  brass: 0xc9a059,
  keyhole: 0x0c0a08,
};

// ------------------------------------------------------------------ small helpers

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** A repeatable stream of numbers from 0 to 1. */
function seeded(seed) {
  let s = Math.max(1, Math.floor(seed * 2654435761) % 2147483647);
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

/** A number from 0 to 1 that belongs to a point of a grid. */
function hash3(x, y, z) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1440670441)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth noise in three dimensions, from 0 to 1. */
function noise3(x, y, z) {
  const [xi, yi, zi] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const [xf, yf, zf] = [x - xi, y - yi, z - zi];
  const [u, v, w] = [xf * xf * (3 - 2 * xf), yf * yf * (3 - 2 * yf), zf * zf * (3 - 2 * zf)];
  const at = (a, b, c) => hash3(xi + a, yi + b, zi + c);
  const lerp = (a, b, t) => a + (b - a) * t;
  return lerp(
    lerp(lerp(at(0, 0, 0), at(1, 0, 0), u), lerp(at(0, 1, 0), at(1, 1, 0), u), v),
    lerp(lerp(at(0, 0, 1), at(1, 0, 1), u), lerp(at(0, 1, 1), at(1, 1, 1), u), v),
    w,
  );
}

/** Noise at three scales, from about 0 to 1. */
function fbm3(x, y, z) {
  return (noise3(x, y, z) * 0.57 + noise3(x * 2.03, y * 2.03, z * 2.03) * 0.29 + noise3(x * 4.1, y * 4.1, z * 4.1) * 0.14);
}

/** A place, turn and size, as a matrix. */
function place(THREE, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz),
  );
}

/** A box `w` by `h` by `d` with its edges and corners rounded to `r`. */
function roundedBox(THREE, w, h, d, r, segments = 2) {
  const n = segments * 2 + 1;
  const geometry = new THREE.BoxGeometry(1, 1, 1, n, n, n);
  const radius = Math.min(r, w / 2, h / 2, d / 2);
  const half = 0.5 / n;
  const inner = [w / 2 - radius, h / 2 - radius, d / 2 - radius];
  const p = geometry.attributes.position;
  const normal = geometry.attributes.normal;
  const v = new THREE.Vector3();
  const out = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 1) {
    v.fromBufferAttribute(p, i);
    const sign = [Math.sign(v.x), Math.sign(v.y), Math.sign(v.z)];
    out.set(v.x - sign[0] * half, v.y - sign[1] * half, v.z - sign[2] * half).normalize();
    p.setXYZ(i, inner[0] * sign[0] + out.x * radius, inner[1] * sign[1] + out.y * radius, inner[2] * sign[2] + out.z * radius);
    normal.setXYZ(i, out.x, out.y, out.z);
  }
  return geometry;
}

/** A box between two corners, its edges rounded to `r`. */
function boxBetween(THREE, [x0, y0, z0], [x1, y1, z1], r = 0.002) {
  return roundedBox(THREE, x1 - x0, y1 - y0, z1 - z0, r).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
}

/** A rounded rectangle `w` by `h` about the origin, as a shape. */
function roundedRect(THREE, w, h, r) {
  const shape = new THREE.Shape();
  const [x, y] = [-w / 2, -h / 2];
  shape.moveTo(x + r, y);
  shape.lineTo(x + w - r, y);
  shape.quadraticCurveTo(x + w, y, x + w, y + r);
  shape.lineTo(x + w, y + h - r);
  shape.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  shape.lineTo(x + r, y + h);
  shape.quadraticCurveTo(x, y + h, x, y + h - r);
  shape.lineTo(x, y + r);
  shape.quadraticCurveTo(x, y, x + r, y);
  return shape;
}

/** A profile turned about the z axis, standing out along +z: `points` are [radius, height]. */
function turned(THREE, points, segments = 40) {
  return new THREE.LatheGeometry(points.map(([r, h]) => new THREE.Vector2(r, h)), segments).rotateX(Math.PI / 2);
}

/**
 * The same corners made one vertex (a geometry Three.js makes with its
 * faces apart, such as an icosahedron, then shades smoothly).
 */
function joinCorners(THREE, geometry) {
  const source = geometry.index ? geometry.toNonIndexed() : geometry;
  const p = source.attributes.position;
  const seen = new Map();
  const position = [];
  const index = [];
  for (let i = 0; i < p.count; i += 1) {
    const key = `${Math.round(p.getX(i) * 1e5)},${Math.round(p.getY(i) * 1e5)},${Math.round(p.getZ(i) * 1e5)}`;
    let k = seen.get(key);
    if (k === undefined) {
      k = position.length / 3;
      seen.set(key, k);
      position.push(p.getX(i), p.getY(i), p.getZ(i));
    }
    index.push(k);
  }
  const joined = new THREE.BufferGeometry();
  joined.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  joined.setIndex(index);
  return joined;
}

// ------------------------------------------------------------------ geometry gathered for one draw call

/**
 * Shapes gathered for one draw call: each added with a colour (or a colour
 * for each vertex), how freely it sways (0 for rock, 1 for the tip of a
 * frond: for the sea's own shader), and a place.
 */
class Parts {
  constructor(THREE) {
    this.THREE = THREE;
    this.position = [];
    this.normal = [];
    this.colour = [];
    this.uv = [];
    this.flex = [];
    this.index = [];
    this.count = 0;
  }

  /**
   * Add `geometry` (let go afterwards), moved by `matrix`. `colour` is a
   * colour, or a function of the vertex's place (moved) giving one; `flex`
   * a number, or a function of its place before it was moved.
   */
  add(geometry, colour, matrix = null, flex = 0) {
    const { THREE } = this;
    const m = matrix || new THREE.Matrix4();
    const turn = new THREE.Matrix3().getNormalMatrix(m);
    const fixed = typeof colour === 'function' ? null : new THREE.Color(colour);
    if (!geometry.attributes.normal) geometry.computeVertexNormals();
    const p = geometry.attributes.position;
    const n = geometry.attributes.normal;
    const t = geometry.attributes.uv;
    const v = new THREE.Vector3();
    const before = new THREE.Vector3();
    const base = this.count;
    for (let i = 0; i < p.count; i += 1) {
      before.fromBufferAttribute(p, i);
      v.copy(before).applyMatrix4(m);
      this.position.push(v.x, v.y, v.z);
      const c = fixed || colour(v, before);
      this.colour.push(c.r, c.g, c.b);
      this.flex.push(typeof flex === 'function' ? flex(before) : flex);
      v.fromBufferAttribute(n, i).applyMatrix3(turn).normalize();
      this.normal.push(v.x, v.y, v.z);
      this.uv.push(t ? t.getX(i) : 0, t ? t.getY(i) : 0);
    }
    const first = this.index.length;
    if (geometry.index) for (let i = 0; i < geometry.index.count; i += 1) this.index.push(base + geometry.index.getX(i));
    else for (let i = 0; i < p.count; i += 1) this.index.push(base + i);
    // A matrix that mirrors turns the triangles inside out: turn them back.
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

  /** One vertex; its number. */
  vertex(x, y, z, nx, ny, nz, c, u = 0, w = 0, flex = 0) {
    this.position.push(x, y, z);
    this.normal.push(nx, ny, nz);
    this.colour.push(c.r, c.g, c.b);
    this.uv.push(u, w);
    this.flex.push(flex);
    this.count += 1;
    return this.count - 1;
  }

  /** A triangle, turned so that it faces the way `facing` points. */
  triangle(a, b, c, facing = null) {
    if (facing) {
      const p = this.position;
      const e1 = [p[b * 3] - p[a * 3], p[b * 3 + 1] - p[a * 3 + 1], p[b * 3 + 2] - p[a * 3 + 2]];
      const e2 = [p[c * 3] - p[a * 3], p[c * 3 + 1] - p[a * 3 + 1], p[c * 3 + 2] - p[a * 3 + 2]];
      const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      if (n[0] * facing[0] + n[1] * facing[1] + n[2] * facing[2] < 0) {
        this.index.push(a, c, b);
        return;
      }
    }
    this.index.push(a, b, c);
  }

  /** As a geometry: with `colourName` for its colours ('color' for Three.js's own materials). */
  geometry(colourName = 'color') {
    const { THREE } = this;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute(colourName, new THREE.Float32BufferAttribute(this.colour, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (colourName !== 'color') geometry.setAttribute('aFlex', new THREE.Float32BufferAttribute(this.flex, 1));
    geometry.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.index, 1) : new THREE.Uint16BufferAttribute(this.index, 1));
    geometry.computeBoundingSphere();
    return geometry;
  }

  /** A mesh of it; null if nothing was added. */
  mesh(material, name, colourName = 'color') {
    if (!this.count) return null;
    const mesh = new this.THREE.Mesh(this.geometry(colourName), material);
    mesh.name = name;
    return mesh;
  }
}

/**
 * A profile swept along a straight run, its ends cut at a slant: `profile`
 * is [d, h] points (d outward from the run's edge, h out of the face), and
 * `at(d, h, end)` gives the place of a profile point at the run's start (0)
 * or end (1); `facing(nd, nh)` turns a profile normal into a normal in
 * space. Neighbouring strips that meet at under 50 degrees share their
 * normals, so a round bead looks round.
 */
function sweepProfile(parts, profile, at, facing, colour) {
  const strips = profile.length - 1;
  const normals = [];
  for (let k = 0; k < strips; k += 1) {
    const dd = profile[k + 1][0] - profile[k][0];
    const dh = profile[k + 1][1] - profile[k][1];
    const length = Math.hypot(dd, dh) || 1;
    normals.push([-dh / length, dd / length]);
  }
  const smooth = (k, j) => {
    let [nd, nh] = normals[k];
    const other = j === k ? k - 1 : k + 1;
    if (other >= 0 && other < strips) {
      const [od, oh] = normals[other];
      if (nd * od + nh * oh > Math.cos((50 * Math.PI) / 180)) {
        nd += od;
        nh += oh;
        const length = Math.hypot(nd, nh) || 1;
        nd /= length;
        nh /= length;
      }
    }
    return [nd, nh];
  };
  for (let k = 0; k < strips; k += 1) {
    const corners = [];
    for (const j of [k, k + 1]) {
      const n = facing(...smooth(k, j));
      for (const end of [0, 1]) {
        const p = at(profile[j][0], profile[j][1], end);
        corners.push(parts.vertex(p[0], p[1], p[2], n[0], n[1], n[2], colour));
      }
    }
    // corners: [k start, k end, k+1 start, k+1 end]
    const face = facing(...normals[k]);
    parts.triangle(corners[0], corners[1], corners[3], face);
    parts.triangle(corners[0], corners[3], corners[2], face);
  }
}

// ------------------------------------------------------------------ textures, drawn when the page opens

/** Smooth random numbers, four kinds in the four channels, repeating both ways. */
function noiseTexture(THREE, size = 128) {
  const random = seeded(7);
  const data = new Uint8Array(size * size * 4);
  const field = new Float32Array(size * size);
  const blurred = new Float32Array(size * size);
  for (let channel = 0; channel < 4; channel += 1) {
    for (let i = 0; i < field.length; i += 1) field[i] = random();
    // Blurred twice each way, wrapping round: smooth, and repeating.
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
 * Light as the rippling surface throws it on the sea floor: a net of bright
 * lines where cells meet (the distance to the nearest point of a scattered
 * set against the distance to the next), repeating both ways.
 */
function causticsTexture(THREE, size = 256, cells = 7) {
  const random = seeded(3);
  const points = [];
  for (let j = 0; j < cells; j += 1) for (let i = 0; i < cells; i += 1) points.push([(i + 0.15 + 0.7 * random()) / cells, (j + 0.15 + 0.7 * random()) / cells]);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      const ci = Math.floor(u * cells);
      const cj = Math.floor(v * cells);
      let f1 = Infinity;
      let f2 = Infinity;
      for (let dj = -1; dj <= 1; dj += 1) {
        for (let di = -1; di <= 1; di += 1) {
          const i = (ci + di + cells) % cells;
          const j = (cj + dj + cells) % cells;
          const [px, py] = points[j * cells + i];
          // The point's copy in the neighbouring cell, across the edge if it wraps.
          const ox = px + Math.floor((ci + di) / cells) / 1;
          const oy = py + Math.floor((cj + dj) / cells) / 1;
          const d = Math.hypot(u - ox, v - oy) * cells;
          if (d < f1) {
            f2 = f1;
            f1 = d;
          } else if (d < f2) {
            f2 = d;
          }
        }
      }
      const edge = f2 - f1;
      const light = Math.exp(-edge * 9) * 0.85 + Math.exp(-edge * 30) * 0.4;
      const k = (y * size + x) * 4;
      const value = Math.round(clamp(light, 0, 1) * 255);
      data[k] = value;
      data[k + 1] = value;
      data[k + 2] = value;
      data[k + 3] = 255;
    }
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

/** Pale stone with a soft mottle and a few darker pores, for the step. */
function stoneTexture(THREE) {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d');
  g.fillStyle = '#dcd3c3';
  g.fillRect(0, 0, size, size);
  const random = seeded(5);
  for (let i = 0; i < 160; i += 1) {
    const [x, y, r] = [random() * size, random() * size, 6 + random() * 26];
    const shade = random() < 0.5 ? 'rgba(170, 156, 134, 0.10)' : 'rgba(250, 246, 236, 0.12)';
    g.fillStyle = shade;
    for (const [dx, dy] of [[0, 0], [size, 0], [-size, 0], [0, size], [0, -size]]) {
      g.beginPath();
      g.ellipse(x + dx, y + dy, r * 1.8, r * 0.7, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  for (let i = 0; i < 220; i += 1) {
    g.fillStyle = `rgba(120, 104, 84, ${0.12 + random() * 0.2})`;
    g.fillRect(random() * size, random() * size, 1 + random() * 2.5, 1 + random() * 1.2);
  }
  const texture = pictureTexture(THREE, canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** A sea fan's lace: branching veins on nothing, white, for its shape and its light. */
function fanTexture(THREE) {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, size, size);
  g.lineCap = 'round';
  const random = seeded(9);
  const branch = (x, y, angle, length, width, depth) => {
    const x1 = x + Math.cos(angle) * length;
    const y1 = y - Math.sin(angle) * length;
    // Kept within the fan's rounded outline.
    const inside = Math.hypot((x1 - size / 2) / (size * 0.48), (y1 - size * 0.98) / (size * 0.95)) < 1;
    if (!inside) return;
    g.strokeStyle = `rgba(255, 255, 255, ${0.9 - depth * 0.05})`;
    g.lineWidth = width;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x1, y1);
    g.stroke();
    if (depth > 9) return;
    const spread = 0.28 + random() * 0.25;
    branch(x1, y1, angle - spread, length * (0.82 + random() * 0.1), Math.max(1.1, width * 0.78), depth + 1);
    branch(x1, y1, angle + spread, length * (0.82 + random() * 0.1), Math.max(1.1, width * 0.78), depth + 1);
  };
  branch(size / 2, size, Math.PI / 2, 34, 7, 0);
  // Cross-links between the branches: the lace.
  g.strokeStyle = 'rgba(255, 255, 255, 0.75)';
  for (let i = 0; i < 900; i += 1) {
    const a = Math.PI * (0.05 + 0.9 * random());
    const r = size * (0.1 + 0.82 * Math.sqrt(random()));
    const x = size / 2 + Math.cos(a) * r * 0.98;
    const y = size - Math.sin(a) * r * 0.95;
    g.lineWidth = 0.9;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (random() - 0.5) * 7, y + (random() - 0.5) * 7);
    g.stroke();
  }
  const texture = pictureTexture(THREE, canvas);
  texture.colorSpace = THREE.NoColorSpace;
  return texture;
}

// ------------------------------------------------------------------ the door

/** The casing round the opening, from its edge outward: [out from the edge, out of the face], metres. */
const CASING = [
  [0, 0], [0, 0.01], [0.003, 0.0155], [0.008, 0.018], [0.013, 0.0165], [0.016, 0.012],
  [0.019, 0.011], [0.055, 0.017], [0.062, 0.021], [0.07, 0.0235], [0.078, 0.022], [0.083, 0.016], [0.085, 0.008], [0.085, 0],
];
const CASING_WIDTH = 0.085;
/** The casing stands back this far from the opening's edge. */
const CASING_SET = 0.005;
/** The blocks at the foot of the casing. */
const PLINTH = { height: 0.2, width: 0.097, thick: 0.03 };

/** The materials the door is drawn with: few, so that it is few draw calls. */
function doorMaterials(THREE) {
  return {
    // Painted wood, satin: the frame.
    paint: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.35 }),
    // Lacquer, deep and glossy: the leaf.
    lacquer: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.36, clearcoat: 1, clearcoatRoughness: 0.06 }),
    // Polished brass, with a black keyhole: the frame's, and the leaf's own
    // (the leaf is drawn by the stencil while the phone is in the sea, and
    // the frame is not).
    brass: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 1, roughness: 0.26 }),
    leafBrass: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 1, roughness: 0.26 }),
    // Brushed brass, for the kick plate.
    brushed: new THREE.MeshStandardMaterial({ color: 0xe2bd72, metalness: 0.85, roughness: 0.55 }),
    // The stone step.
    stone: new THREE.MeshStandardMaterial({ map: stoneTexture(THREE), roughness: 0.72 }),
    // The porthole's glass: a faint sheen, and the sea through it.
    glass: new THREE.MeshPhysicalMaterial({ color: 0xd9f2f7, roughness: 0.04, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide }),
  };
}

/** The frame, the step and the hinges' knuckles: what stays still. */
function buildFrame(THREE, materials) {
  const paint = new Parts(THREE);
  const brass = new Parts(THREE);
  const frame = new THREE.Color(COLOUR.frame);
  const half = W / 2;
  // The jambs, the head, and the stops the leaf shuts against.
  paint.add(boxBetween(THREE, [half, STEP, -FACE], [half + JAMB, STEP + H + HEAD, FACE]), frame);
  paint.add(boxBetween(THREE, [-half - JAMB, STEP, -FACE], [-half, STEP + H + HEAD, FACE]), frame);
  paint.add(boxBetween(THREE, [-half - JAMB + 0.001, STEP + H, -FACE], [half + JAMB - 0.001, STEP + H + HEAD, FACE]), frame);
  paint.add(boxBetween(THREE, [half - STOP.into, STEP, STOP.from], [half + 0.001, STEP + H, STOP.to], 0.0015), frame);
  paint.add(boxBetween(THREE, [-half - 0.001, STEP, STOP.from], [-half + STOP.into, STEP + H, STOP.to], 0.0015), frame);
  paint.add(boxBetween(THREE, [-half, STEP + H - STOP.into, STOP.from], [half, STEP + H + 0.001, STOP.to], 0.0015), frame);

  // The casing round the opening, on the front, with its corners mitred,
  // standing on plinth blocks; a frieze and a cornice over it. The back is
  // the same, turned round: the door stands free.
  const front = new Parts(THREE);
  const xl = -half - CASING_SET;
  const xr = half + CASING_SET;
  const yb = STEP + PLINTH.height;
  const yt = STEP + H + CASING_SET;
  sweepProfile(front, CASING, (d, h, end) => [xl - d, end ? yt + d : yb, FACE + h], (nd, nh) => [-nd, 0, nh], frame);
  sweepProfile(front, CASING, (d, h, end) => [end ? xr + d : xl - d, yt + d, FACE + h], (nd, nh) => [0, nd, nh], frame);
  sweepProfile(front, CASING, (d, h, end) => [xr + d, end ? yb : yt + d, FACE + h], (nd, nh) => [nd, 0, nh], frame);
  const plinthX = half + CASING_SET + CASING_WIDTH / 2;
  for (const side of [-1, 1]) {
    front.add(roundedBox(THREE, PLINTH.width, PLINTH.height, PLINTH.thick, 0.004), frame, place(THREE, side * plinthX, STEP + PLINTH.height / 2, FACE + PLINTH.thick / 2));
  }
  const top = yt + CASING_WIDTH;
  front.add(boxBetween(THREE, [-half - 0.097, top, FACE], [half + 0.097, top + 0.075, FACE + 0.018], 0.002), frame);
  front.add(roundedBox(THREE, W + 0.215, 0.018, 0.034, 0.004), frame, place(THREE, 0, top + 0.084, FACE + 0.017));
  front.add(roundedBox(THREE, W + 0.27, 0.034, 0.062, 0.007), frame, place(THREE, 0, top + 0.109, FACE + 0.031));
  const casing = front.geometry();
  paint.add(casing.clone(), frame);
  paint.add(casing, frame, new THREE.Matrix4().makeScale(1, 1, -1));

  // The hinges' knuckles and their ball tips, on the hinge axis.
  const hinge = { x: -half + LEAF.gap, z: FACE };
  for (const y of [0.22, 1.02, 1.82]) {
    brass.add(new THREE.CylinderGeometry(0.0085, 0.0085, 0.1, 18), COLOUR.brass, place(THREE, hinge.x - 0.002, STEP + LEAF.under + y, hinge.z + 0.004));
    for (const end of [-1, 1]) brass.add(new THREE.SphereGeometry(0.0095, 16, 10), COLOUR.brass, place(THREE, hinge.x - 0.002, STEP + LEAF.under + y + end * 0.054, hinge.z + 0.004));
  }

  const group = new THREE.Group();
  group.name = 'frame';
  const paintMesh = paint.mesh(materials.paint, 'frame paint');
  const brassMesh = brass.mesh(materials.brass, 'frame brass');
  const step = new THREE.Mesh(roundedBox(THREE, W + 2 * JAMB + 0.14, STEP, 0.36, 0.007).translate(0, STEP / 2, 0.02), materials.stone);
  step.name = 'step';
  for (const mesh of [paintMesh, brassMesh, step]) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

/** The leaf, built about its hinge: x along it from the hinge, y up from its foot, its front face at z = 0. */
function buildLeaf(THREE, materials) {
  const lacquer = new Parts(THREE);
  const brass = new Parts(THREE);
  const brushed = new Parts(THREE);
  const leaf = new THREE.Color(COLOUR.leaf);
  const T = LEAF.thickness;
  // The slab, with the porthole's round hole through it.
  const slab = new THREE.Shape();
  slab.moveTo(0, 0);
  slab.lineTo(LW, 0);
  slab.lineTo(LW, LH);
  slab.lineTo(0, LH);
  slab.closePath();
  const hole = new THREE.Path();
  hole.absarc(PORTHOLE.x, PORTHOLE.y, PORTHOLE.r, 0, Math.PI * 2, true);
  slab.holes.push(hole);
  lacquer.add(new THREE.ExtrudeGeometry(slab, { depth: T - 0.002, bevelEnabled: true, bevelThickness: 0.001, bevelSize: 0.0012, bevelSegments: 2, curveSegments: 48 }).translate(0, 0, -T + 0.001), leaf);

  // Raised and fielded panels, front and back: two below the lock rail,
  // one above with the porthole in it.
  const mirror = new THREE.Matrix4().makeTranslation(0, 0, -T).multiply(new THREE.Matrix4().makeScale(1, 1, -1));
  const stile = 0.115;
  const panel = (x0, y0, x1, y1, withHole) => {
    const inset = 0.022;
    const shape = roundedRect(THREE, x1 - x0 - 2 * inset, y1 - y0 - 2 * inset, 0.01);
    if (withHole) {
      const round = new THREE.Path();
      round.absarc(PORTHOLE.x - (x0 + x1) / 2, PORTHOLE.y - (y0 + y1) / 2, PORTHOLE.r + 0.03, 0, Math.PI * 2, true);
      shape.holes.push(round);
    }
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.002, bevelEnabled: true, bevelThickness: 0.006, bevelSize: inset, bevelSegments: 3, curveSegments: 40 });
    geometry.translate((x0 + x1) / 2, (y0 + y1) / 2, -0.004);
    lacquer.add(geometry.clone(), leaf);
    lacquer.add(geometry, leaf, mirror);
  };
  const lockRail = [0.92, 1.08];
  const bottomRail = 0.22;
  const muntin = 0.1;
  const lowerWidth = (LW - 2 * stile - muntin) / 2;
  panel(stile, bottomRail, stile + lowerWidth, lockRail[0], false);
  panel(LW - stile - lowerWidth, bottomRail, LW - stile, lockRail[0], false);
  panel(stile, lockRail[1], LW - stile, LH - stile, true);

  // The porthole: a brass bezel with bolts on the front, a plain ring on the
  // back, and the glass between.
  const bezel = [[PORTHOLE.r, 0], [PORTHOLE.r, 0.008], [PORTHOLE.r + 0.005, 0.014], [PORTHOLE.r + 0.015, 0.017], [PORTHOLE.r + 0.035, 0.016], [PORTHOLE.r + 0.046, 0.011], [PORTHOLE.r + 0.05, 0.004], [PORTHOLE.r + 0.05, 0]];
  brass.add(turned(THREE, bezel, 64), COLOUR.brass, place(THREE, PORTHOLE.x, PORTHOLE.y, 0));
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    brass.add(new THREE.SphereGeometry(0.0055, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), COLOUR.brass,
      place(THREE, PORTHOLE.x + Math.cos(a) * (PORTHOLE.r + 0.027), PORTHOLE.y + Math.sin(a) * (PORTHOLE.r + 0.027), 0.0158));
  }
  const ring = [[PORTHOLE.r, 0], [PORTHOLE.r, 0.004], [PORTHOLE.r + 0.007, 0.008], [PORTHOLE.r + 0.026, 0.008], [PORTHOLE.r + 0.032, 0.003], [PORTHOLE.r + 0.032, 0]];
  brass.add(turned(THREE, ring, 64), COLOUR.brass, new THREE.Matrix4().makeTranslation(PORTHOLE.x, PORTHOLE.y, 0).premultiply(mirror));

  // The knob, a keyhole below it, front and back.
  const rose = [[0, 0], [0.028, 0], [0.03, 0.002], [0.029, 0.006], [0.022, 0.009], [0.008, 0.01], [0, 0.01]];
  const knob = [[0, 0.009], [0.008, 0.009], [0.0072, 0.03], [0.018, 0.045], [0.027, 0.058], [0.0292, 0.066], [0.025, 0.074], [0.012, 0.0792], [0, 0.08]];
  const plate = [[0, 0], [0.014, 0], [0.0152, 0.002], [0.012, 0.004], [0, 0.0045]];
  const keyhole = new THREE.Shape();
  keyhole.absarc(0, 0.003, 0.0038, 0, Math.PI * 2, false);
  const slot = new THREE.Shape();
  slot.moveTo(-0.0018, 0.002);
  slot.lineTo(0.0018, 0.002);
  slot.lineTo(0.003, -0.008);
  slot.lineTo(-0.003, -0.008);
  slot.closePath();
  const black = new THREE.Color(COLOUR.keyhole);
  for (const side of [new THREE.Matrix4(), mirror]) {
    const at = (x, y) => new THREE.Matrix4().makeTranslation(x, y, 0).premultiply(side);
    brass.add(turned(THREE, rose, 40), COLOUR.brass, at(LW - 0.065, 1.0));
    brass.add(turned(THREE, knob, 40), COLOUR.brass, at(LW - 0.065, 1.0));
    brass.add(turned(THREE, plate, 32), COLOUR.brass, at(LW - 0.065, 0.905));
    brass.add(new THREE.ShapeGeometry(keyhole, 16).translate(0, 0, 0.0047), black, at(LW - 0.065, 0.905));
    brass.add(new THREE.ShapeGeometry(slot).translate(0, 0, 0.0047), black, at(LW - 0.065, 0.905));
  }
  // A kick plate along the foot of the front, and the hinges' leaves.
  brushed.add(new THREE.ShapeGeometry(roundedRect(THREE, LW - 0.07, 0.15, 0.004), 4).translate(LW / 2, 0.1, 0.0009), 0xffffff);
  for (const y of [0.22, 1.02, 1.82]) {
    brushed.add(new THREE.ShapeGeometry(roundedRect(THREE, 0.026, 0.092, 0.003), 3).translate(0.019, y, 0.0009), 0xffffff);
  }

  const pivot = new THREE.Group();
  pivot.name = 'leaf';
  // Where the hinge is: the leaf's front edge on the hinge side.
  pivot.position.set(-W / 2 + LEAF.gap, STEP + LEAF.under, FACE);
  const glass = new THREE.Mesh(new THREE.CircleGeometry(PORTHOLE.r + 0.001, 64).translate(PORTHOLE.x, PORTHOLE.y, -T / 2), materials.glass);
  glass.name = 'porthole glass';
  glass.renderOrder = 3;
  for (const mesh of [lacquer.mesh(materials.lacquer, 'leaf lacquer'), brass.mesh(materials.leafBrass, 'leaf brass'), brushed.mesh(materials.brushed, 'kick plate')]) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    pivot.add(mesh);
  }
  pivot.add(glass);
  return pivot;
}

/**
 * The doorway's mask: a box round the opening, open towards the door's
 * plane and reaching `MASK_DEPTH` from it, its walls hidden in the frame.
 * Seen from inside (its back faces), it writes 1 into the stencil buffer
 * and nothing else. Made for the side away from the phone: behind the
 * plane while the phone is in front of it, in front once it is through.
 */
function doorwayMask(THREE) {
  const width = W + 2 * MASK_REACH;
  const height = H + 2 * MASK_REACH;
  const geometry = new THREE.BoxGeometry(width, height, MASK_DEPTH);
  geometry.translate(0, STEP + H / 2, -MASK_DEPTH / 2);
  // Without its face on the door's plane (Three.js's fifth face, +z).
  const index = Array.from(geometry.index.array);
  index.splice(24, 6);
  geometry.setIndex(index);
  geometry.clearGroups();
  const material = new THREE.MeshBasicMaterial({
    side: THREE.BackSide,
    colorWrite: false,
    depthWrite: false,
    stencilWrite: true,
    stencilRef: DOORWAY,
    stencilFunc: THREE.AlwaysStencilFunc,
    stencilZPass: THREE.ReplaceStencilOp,
  });
  const behind = new THREE.Mesh(geometry, material);
  behind.name = 'doorway, behind the door';
  // Mirrored, it reaches into the room: what the phone sees the room through from the sea.
  const before = new THREE.Mesh(geometry, material);
  before.name = 'doorway, in front of the door';
  before.scale.z = -1;
  for (const mesh of [behind, before]) mesh.renderOrder = 1;
  return { behind, before, material };
}

// ------------------------------------------------------------------ the sea's shaders

/**
 * What every part of the sea shares: the time, where the door is (the sea
 * is worked out in the door's own metres, its up the door's up), where the
 * phone is in those metres, and two textures.
 */
const SEA = /* glsl */ `
  uniform float uTime;
  uniform mat4 uWorldToDoor;
  uniform vec3 uCamLocal;
  uniform sampler2D uNoise;
  uniform sampler2D uCaustics;

  // The water's own colour looking along d: dark below, blue-green at the
  // horizon, light towards the surface.
  vec3 waterColour(vec3 d) {
    vec3 c = mix(vec3(0.004, 0.028, 0.052), vec3(0.013, 0.118, 0.172), smoothstep(-0.75, 0.05, d.y));
    return mix(c, vec3(0.075, 0.355, 0.43), smoothstep(0.0, 0.95, d.y));
  }

  // How much of something so far off the water hides.
  float waterHides(float dist) {
    float k = dist * 0.088;
    return 1.0 - exp(-k * k);
  }

  vec3 throughWater(vec3 colour, vec3 local) {
    vec3 ray = local - uCamLocal;
    float dist = max(length(ray), 1e-4);
    return mix(colour, waterColour(ray / dist), waterHides(dist));
  }

  // The light the rippling surface throws down: a net of bright lines.
  float caustics(vec2 p) {
    vec2 a = p * 0.4 + vec2(0.031, 0.017) * uTime;
    vec2 b = vec2(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y) * 0.51 - vec2(0.023, -0.029) * uTime;
    return min(texture2D(uCaustics, a).r, texture2D(uCaustics, b).r);
  }

  // Lit as under the sea: from all round, as the water is coloured that
  // way, and from above by the surface's caustics.
  vec3 seaLit(vec3 albedo, vec3 n, vec3 local) {
    vec3 around = mix(vec3(0.17, 0.27, 0.3), waterColour(n) * 2.3, 0.6);
    float above = clamp(n.y, 0.0, 1.0);
    float c = caustics(local.xz + local.y * 0.17);
    vec3 sun = vec3(0.52, 0.8, 0.84) * above * (0.2 + 2.2 * c);
    return albedo * (around + sun);
  }
`;

const VERTEX_HEAD = /* glsl */ `
  #include <clipping_planes_pars_vertex>
  ${SEA}
`;

const FRAGMENT_HEAD = /* glsl */ `
  #include <clipping_planes_pars_fragment>
  ${SEA}
`;

/** The end of a fragment shader for what is drawn solid: tone mapped and in the screen's colours, as Three.js's own. */
const SOLID_END = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;

/**
 * Additive light, over the camera's picture as well: it adds its colour,
 * already multiplied by its strength, and leaves the canvas's alpha alone
 * (adding to the alpha would darken the camera's picture under it).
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

/** The deep water all round, and the bright window of the surface overhead. */
const BACKDROP_VERTEX = /* glsl */ `
  ${VERTEX_HEAD}
  varying vec3 vLocal;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vLocal = (uWorldToDoor * world).xyz;
    vec4 mvPosition = viewMatrix * world;
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }
`;

const BACKDROP_FRAGMENT = /* glsl */ `
  ${FRAGMENT_HEAD}
  varying vec3 vLocal;
  void main() {
    #include <clipping_planes_fragment>
    vec3 d = normalize(vLocal - uCamLocal);
    vec3 c = waterColour(d);
    // The surface seen from below: a bright, rippling window straight up,
    // its edge wavering.
    if (d.y > 0.35) {
      vec2 at = d.xz / d.y * 6.0;
      float ripple = texture2D(uNoise, at * 0.045 + vec2(0.011, 0.007) * uTime).r * 0.6
        + texture2D(uNoise, at * 0.11 - vec2(0.009, 0.013) * uTime).g * 0.4;
      float window = smoothstep(0.6, 0.7, d.y + (ripple - 0.5) * 0.07);
      vec3 sky = vec3(0.36, 0.72, 0.78) * (0.72 + 0.6 * ripple);
      c = mix(c, sky, window);
      c += vec3(0.2, 0.36, 0.36) * caustics(at * 0.6) * window;
    }
    gl_FragColor = vec4(c, 1.0);
    ${SOLID_END}
  }
`;

/** The sea floor: rippled sand, the caustics on it, darker under the door. */
const SAND_VERTEX = /* glsl */ `
  ${VERTEX_HEAD}
  varying vec3 vLocal;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vLocal = (uWorldToDoor * world).xyz;
    vec4 mvPosition = viewMatrix * world;
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }
`;

const SAND_FRAGMENT = /* glsl */ `
  ${FRAGMENT_HEAD}
  varying vec3 vLocal;
  void main() {
    #include <clipping_planes_fragment>
    vec2 p = vLocal.xz;
    float far = length(vLocal - uCamLocal);
    float bend = texture2D(uNoise, p * 0.09).r;
    float fine = texture2D(uNoise, p * 0.43).g;
    float phase = dot(p, vec2(0.8, 0.6)) * 15.0 + bend * 10.0;
    // The ripples' slopes, fading out far off where they would shimmer.
    float slope = cos(phase) * 0.24 * (1.0 - smoothstep(3.0, 9.0, far));
    vec3 n = normalize(vec3(slope * 0.8, 1.0, slope * 0.6) + vec3(fine - 0.5, 0.0, bend - 0.5) * 0.1);
    vec3 albedo = vec3(0.6, 0.52, 0.39) * (0.84 + 0.24 * fine) * (0.96 + 0.06 * sin(phase));
    vec3 c = seaLit(albedo, n, vLocal);
    // Shaded under the door and its step.
    float under = length(max(abs(p - vec2(0.0, 0.02)) - vec2(0.62, 0.16), 0.0));
    c *= mix(0.5, 1.0, smoothstep(0.0, 0.4, under));
    gl_FragColor = vec4(throughWater(c, vLocal), 1.0);
    ${SOLID_END}
  }
`;

/** Rock and coral: their own colours, lit by the water, swaying where they may. */
const SOLID_VERTEX = /* glsl */ `
  ${VERTEX_HEAD}
  attribute vec3 aColour;
  attribute float aFlex;
  varying vec3 vLocal;
  varying vec3 vNormalLocal;
  varying vec3 vColour;
  void main() {
    vec3 p = position;
    float sway = aFlex * aFlex;
    p.x += sin(uTime * 0.8 + position.x * 0.9 + position.z * 0.6) * 0.035 * sway;
    p.z += cos(uTime * 0.67 + position.x * 0.5 - position.z * 0.8) * 0.03 * sway;
    vec4 world = modelMatrix * vec4(p, 1.0);
    vLocal = (uWorldToDoor * world).xyz;
    vNormalLocal = normalize(mat3(uWorldToDoor) * (mat3(modelMatrix) * normal));
    vColour = aColour;
    vec4 mvPosition = viewMatrix * world;
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }
`;

const SOLID_FRAGMENT = /* glsl */ `
  ${FRAGMENT_HEAD}
  varying vec3 vLocal;
  varying vec3 vNormalLocal;
  varying vec3 vColour;
  void main() {
    #include <clipping_planes_fragment>
    vec3 n = normalize(vNormalLocal) * (gl_FrontFacing ? 1.0 : -1.0);
    float grain = texture2D(uNoise, vLocal.xz * 1.9 + vLocal.y * 0.7).b;
    vec3 albedo = vColour * (0.8 + 0.4 * grain);
    gl_FragColor = vec4(throughWater(seaLit(albedo, n, vLocal), vLocal), 1.0);
    ${SOLID_END}
  }
`;

/** Sea fans: lace cut from a picture, the light coming through it. */
const FAN_VERTEX = SOLID_VERTEX.replace('varying vec3 vColour;', 'varying vec3 vColour;\n  varying vec2 vUv;').replace('vColour = aColour;', 'vColour = aColour;\n    vUv = uv;');

const FAN_FRAGMENT = /* glsl */ `
  ${FRAGMENT_HEAD}
  uniform sampler2D uLace;
  varying vec3 vLocal;
  varying vec3 vNormalLocal;
  varying vec3 vColour;
  varying vec2 vUv;
  void main() {
    #include <clipping_planes_fragment>
    vec4 lace = texture2D(uLace, vUv);
    if (lace.a < 0.42) discard;
    vec3 n = normalize(vNormalLocal) * (gl_FrontFacing ? 1.0 : -1.0);
    vec3 c = seaLit(vColour, n, vLocal) + vColour * vec3(0.16, 0.2, 0.2);
    gl_FragColor = vec4(throughWater(c, vLocal), 1.0);
    ${SOLID_END}
  }
`;

/** Kelp: crossed ribbons, rising, swaying in the swell and turning as they rise. */
const KELP_VERTEX = /* glsl */ `
  ${VERTEX_HEAD}
  attribute vec4 aKelp;  // where it grows (x, z), how tall, its phase
  attribute vec2 aKelpLook;  // how wide, its shade
  varying vec3 vLocal;
  varying vec3 vNormalLocal;
  varying float vAlong;
  varying float vShade;
  void main() {
    float t = position.y;
    float h = aKelp.z;
    float width = aKelpLook.x * (0.3 + 0.7 * sin(3.14159 * min(t * 1.12, 1.0))) * (0.82 + 0.18 * sin(t * 38.0 + aKelp.w * 3.0));
    float twist = aKelp.w + t * 2.4;
    vec2 across = vec2(cos(twist), sin(twist));
    vec3 offset = position.x * width * vec3(across.x, 0.0, across.y) + position.z * width * vec3(-across.y, 0.0, across.x);
    vec3 normal3 = position.z == 0.0 ? vec3(-across.y, 0.0, across.x) : vec3(across.x, 0.0, across.y);
    float bend = pow(t, 1.5) * h * 0.24;
    vec3 sway = vec3(
      sin(uTime * 0.52 + aKelp.w + t * 1.8) * 0.36 + 0.2,
      0.0,
      cos(uTime * 0.37 + aKelp.w * 1.7 + t * 1.3) * 0.26
    ) * bend;
    vec3 local = vec3(aKelp.x, t * h, aKelp.y) + offset + sway;
    vec4 world = modelMatrix * vec4(local, 1.0);
    vLocal = local;
    vNormalLocal = normal3;
    vAlong = t;
    vShade = aKelpLook.y;
    vec4 mvPosition = viewMatrix * world;
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }
`;

const KELP_FRAGMENT = /* glsl */ `
  ${FRAGMENT_HEAD}
  varying vec3 vLocal;
  varying vec3 vNormalLocal;
  varying float vAlong;
  varying float vShade;
  void main() {
    #include <clipping_planes_fragment>
    vec3 n = normalize(vNormalLocal + vec3(0.0, 0.35, 0.0));
    vec3 albedo = mix(vec3(0.07, 0.07, 0.015), vec3(0.36, 0.31, 0.06), smoothstep(0.0, 0.9, vAlong)) * (0.75 + 0.5 * vShade);
    // Light coming through the fronds from above.
    vec3 c = seaLit(albedo, n, vLocal) + albedo * vec3(0.5, 0.55, 0.3) * smoothstep(0.3, 1.0, vAlong);
    gl_FragColor = vec4(throughWater(c, vLocal), 1.0);
    ${SOLID_END}
  }
`;

/** Fish, each its own instance: its tail beating, silver on the flanks. */
const FISH_VERTEX = /* glsl */ `
  ${VERTEX_HEAD}
  attribute vec2 aFish;  // its phase, how fast its tail beats
  varying vec3 vLocal;
  varying vec3 vNormalLocal;
  varying vec3 vBody;
  void main() {
    float behind = clamp(0.25 - position.z, 0.0, 1.0);
    float beat = sin(uTime * aFish.y + aFish.x - position.z * 7.0);
    vec3 p = position + vec3(beat * 0.11 * behind * behind, 0.0, 0.0);
    vec4 world = modelMatrix * instanceMatrix * vec4(p, 1.0);
    vLocal = (uWorldToDoor * world).xyz;
    vNormalLocal = normalize(mat3(uWorldToDoor) * (mat3(modelMatrix) * (mat3(instanceMatrix) * normal)));
    vBody = position;
    vec4 mvPosition = viewMatrix * world;
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }
`;

const FISH_FRAGMENT = /* glsl */ `
  ${FRAGMENT_HEAD}
  uniform vec3 uBack;
  uniform vec3 uFlank;
  uniform vec3 uBelly;
  uniform float uStripes;
  varying vec3 vLocal;
  varying vec3 vNormalLocal;
  varying vec3 vBody;
  void main() {
    #include <clipping_planes_fragment>
    vec3 n = normalize(vNormalLocal) * (gl_FrontFacing ? 1.0 : -1.0);
    float up = vBody.y / 0.18;
    vec3 albedo = mix(uBelly, uFlank, smoothstep(-0.7, 0.0, up));
    albedo = mix(albedo, uBack, smoothstep(0.15, 0.7, up));
    // Bands across the body, where the kind has them.
    float band = smoothstep(0.42, 0.5, abs(fract(vBody.z * 5.5) - 0.5) * 2.0);
    albedo = mix(albedo, uBack * 0.35, band * uStripes * step(-0.42, vBody.z));
    // An eye on each side: a dark pupil in a pale ring.
    float eye = length(vec2(vBody.y - 0.035, vBody.z - 0.36));
    float side = step(0.02, abs(vBody.x));
    albedo = mix(albedo, vec3(0.8, 0.76, 0.62), (1.0 - smoothstep(0.022, 0.026, eye)) * side);
    albedo = mix(albedo, vec3(0.015), (1.0 - smoothstep(0.012, 0.015, eye)) * side);
    vec3 view = normalize(uCamLocal - vLocal);
    float sheen = pow(1.0 - abs(dot(view, n)), 2.0);
    vec3 c = seaLit(albedo, n, vLocal) + waterColour(reflect(-view, n)) * (0.4 + 1.4 * sheen) * (1.0 - uStripes * 0.7);
    gl_FragColor = vec4(throughWater(c, vLocal), 1.0);
    ${SOLID_END}
  }
`;

/** The manta: its wings beating slowly, outward from the body; dark above, pale below. */
const MANTA_VERTEX = /* glsl */ `
  ${VERTEX_HEAD}
  attribute float aTop;
  varying vec3 vLocal;
  varying vec3 vNormalLocal;
  varying vec3 vBody;
  varying float vTop;
  void main() {
    float span = abs(position.x);
    float wave = sin(uTime * 1.6 - span * 1.4 + position.z * 1.1);
    vec3 p = position;
    p.y += 0.3 * pow(span, 1.6) * wave;
    // The tail trails, swinging a little.
    if (position.z < -0.42) p.x += sin(uTime * 1.6 + position.z * 2.0) * 0.06 * (-0.42 - position.z);
    // The wing's slope as it beats, for its light.
    float slope = 0.3 * 1.6 * pow(max(span, 1e-3), 0.6) * wave * sign(position.x);
    vec3 nrm = normalize(normal + vec3(-slope * aTop, 0.0, 0.0));
    vec4 world = modelMatrix * vec4(p, 1.0);
    vLocal = (uWorldToDoor * world).xyz;
    vNormalLocal = normalize(mat3(uWorldToDoor) * (mat3(modelMatrix) * nrm));
    vBody = position;
    vTop = aTop;
    vec4 mvPosition = viewMatrix * world;
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }
`;

const MANTA_FRAGMENT = /* glsl */ `
  ${FRAGMENT_HEAD}
  varying vec3 vLocal;
  varying vec3 vNormalLocal;
  varying vec3 vBody;
  varying float vTop;
  void main() {
    #include <clipping_planes_fragment>
    vec3 n = normalize(vNormalLocal) * (gl_FrontFacing ? 1.0 : -1.0);
    vec3 albedo;
    if (vTop > 0.0) {
      albedo = vec3(0.02, 0.026, 0.036);
      // Pale shoulders.
      float shoulder = smoothstep(0.22, 0.06, length(vec2(abs(vBody.x) - 0.36, (vBody.z - 0.02) * 1.7)));
      albedo = mix(albedo, vec3(0.22, 0.25, 0.27), shoulder * 0.8);
    } else {
      albedo = mix(vec3(0.62, 0.66, 0.68), vec3(0.08, 0.09, 0.1), smoothstep(0.6, 0.98, abs(vBody.x)));
    }
    gl_FragColor = vec4(throughWater(seaLit(albedo, n, vLocal), vLocal), 1.0);
    ${SOLID_END}
  }
`;

/** Light from the surface in long shafts, each a strip turned to face the phone. */
const SHAFT_VERTEX = /* glsl */ `
  ${VERTEX_HEAD}
  attribute vec4 aShaft;  // where it falls from (x, z) and where to (x, z)
  attribute vec3 aShaftLook;  // how wide, its phase, how bright
  varying vec3 vLocal;
  varying vec2 vAt;
  varying vec3 vLook;
  void main() {
    float v = position.y;
    vec3 top = vec3(aShaft.x, 6.5, aShaft.y);
    vec3 bottom = vec3(aShaft.z, 0.0, aShaft.w);
    vec3 centre = mix(bottom, top, v);
    vec3 axis = normalize(top - bottom);
    vec3 side = normalize(cross(axis, normalize(uCamLocal - centre)));
    vec3 local = centre + side * position.x * aShaftLook.x * mix(1.0, 1.7, v);
    vLocal = local;
    vAt = vec2(position.x, v);
    vLook = aShaftLook;
    vec4 mvPosition = viewMatrix * modelMatrix * vec4(local, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }
`;

const SHAFT_FRAGMENT = /* glsl */ `
  ${FRAGMENT_HEAD}
  varying vec3 vLocal;
  varying vec2 vAt;
  varying vec3 vLook;
  void main() {
    #include <clipping_planes_fragment>
    float across = exp(-pow(vAt.x * 2.7, 2.0));
    float along = smoothstep(0.0, 0.5, vAt.y) * smoothstep(1.0, 0.72, vAt.y);
    float flicker = 0.5 + 0.5 * texture2D(uNoise, vec2(vLook.y + uTime * 0.021, vAt.y * 0.25 + uTime * 0.008)).r;
    float dist = length(vLocal - uCamLocal);
    float near = smoothstep(0.5, 2.4, dist);
    float a = across * along * flicker * near * (1.0 - 0.8 * waterHides(dist)) * vLook.z;
    gl_FragColor = vec4(vec3(0.16, 0.34, 0.36) * a, 0.0);
  }
`;

/** Snow of the sea: specks drifting down, kept round the phone wherever it goes. */
const SNOW_VERTEX = /* glsl */ `
  ${VERTEX_HEAD}
  uniform float uPixels;
  attribute vec4 aSeed;
  varying float vFade;
  void main() {
    vec3 box = vec3(12.0, 7.0, 12.0);
    vec3 p = aSeed.xyz * box + vec3(0.05, -0.035, 0.03) * uTime * (0.5 + aSeed.w);
    p.x += sin(uTime * 0.3 + aSeed.w * 6.28) * 0.15;
    vec3 rel = mod(p - uCamLocal + box * 0.5, box) - box * 0.5;
    vec3 local = uCamLocal + rel;
    local.y = mod(p.y, 7.0);
    rel = local - uCamLocal;
    vec4 mvPosition = viewMatrix * modelMatrix * vec4(local, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    float dist = length(rel);
    vFade = (1.0 - waterHides(dist)) * smoothstep(0.15, 0.6, dist) * (1.0 - smoothstep(4.5, 6.0, max(abs(rel.x), abs(rel.z))));
    gl_PointSize = clamp((0.006 + 0.008 * aSeed.w) * uPixels / max(-mvPosition.z, 0.05), 1.0, 12.0);
    #include <clipping_planes_vertex>
  }
`;

const SNOW_FRAGMENT = /* glsl */ `
  ${FRAGMENT_HEAD}
  varying float vFade;
  void main() {
    #include <clipping_planes_fragment>
    float r = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.1, r) * vFade * 0.55;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vec3(0.72, 0.86, 0.86), a);
    ${SOLID_END}
  }
`;

/** Bubbles rising from the reef, wobbling, each a ring with a glint. */
const BUBBLE_VERTEX = /* glsl */ `
  ${VERTEX_HEAD}
  uniform float uPixels;
  attribute vec3 aFrom;
  attribute vec4 aBubble;  // its start in its life, how fast it rises, its wobble, its size
  varying float vFade;
  void main() {
    float life = 7.0;
    float age = mod(uTime + aBubble.x * life, life);
    float rise = age * aBubble.y;
    vec3 local = aFrom + vec3(
      sin(age * 3.1 + aBubble.z * 6.28) * 0.03 * (0.3 + age * 0.25),
      rise,
      cos(age * 2.6 + aBubble.z * 9.1) * 0.03 * (0.3 + age * 0.25)
    );
    vec4 mvPosition = viewMatrix * modelMatrix * vec4(local, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    float dist = length(local - uCamLocal);
    vFade = smoothstep(0.0, 0.4, age) * (1.0 - smoothstep(life * 0.7, life, age)) * (1.0 - waterHides(dist));
    gl_PointSize = clamp(aBubble.w * uPixels / max(-mvPosition.z, 0.05), 1.0, 28.0);
    #include <clipping_planes_vertex>
  }
`;

const BUBBLE_FRAGMENT = /* glsl */ `
  ${FRAGMENT_HEAD}
  varying float vFade;
  void main() {
    #include <clipping_planes_fragment>
    vec2 q = gl_PointCoord - 0.5;
    float r = length(q);
    float ring = smoothstep(0.3, 0.42, r) * smoothstep(0.5, 0.44, r);
    float glint = smoothstep(0.13, 0.0, length(q - vec2(-0.14, -0.14)));
    float a = (ring * 0.75 + glint + 0.08 * step(r, 0.45)) * vFade;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vec3(0.78, 0.94, 0.96), a);
    ${SOLID_END}
  }
`;

// ------------------------------------------------------------------ the room's side

/**
 * The sea's light on the room's floor in front of the door: the doorway's
 * shape thrown forward from above and behind, softening as it goes, with
 * the leaf's shadow cut out of it and the caustics moving in it; a thin
 * line of it under the shut door.
 */
const POOL_VERTEX = /* glsl */ `
  varying vec3 vLocal;
  void main() {
    vLocal = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const POOL_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform sampler2D uCaustics;
  uniform float uAngle;
  uniform float uOpen;
  varying vec3 vLocal;
  const float W = ${W.toFixed(4)};
  const float H = ${H.toFixed(4)};
  const float STEP = ${STEP.toFixed(4)};
  const float HINGE_X = ${(-W / 2 + LEAF.gap).toFixed(4)};
  const float HINGE_Z = ${FACE.toFixed(4)};
  const float LEAF_W = ${LW.toFixed(4)};
  const float SLOPE = 0.85;
  float caustics(vec2 p) {
    vec2 a = p * 0.4 + vec2(0.031, 0.017) * uTime;
    vec2 b = vec2(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y) * 0.51 - vec2(0.023, -0.029) * uTime;
    return min(texture2D(uCaustics, a).r, texture2D(uCaustics, b).r);
  }
  void main() {
    vec2 p = vLocal.xz;
    float z = max(p.y, 0.0);
    float soft = 0.025 + z * 0.22;
    float across = smoothstep(-W * 0.5 - soft, -W * 0.5 + soft, p.x) * (1.0 - smoothstep(W * 0.5 - soft, W * 0.5 + soft, p.x));
    // Back towards the light, the line from here passes the door's plane this high.
    float high = z * SLOPE;
    float through = smoothstep(STEP - soft, STEP + soft, high) * (1.0 - smoothstep(STEP + H - soft * 2.0, STEP + H + soft * 2.0, high));
    // The leaf's shadow: where that line meets the leaf, open by uAngle.
    vec2 dir = vec2(cos(uAngle), sin(uAngle));
    float shade = 0.0;
    if (abs(dir.x) > 1e-3) {
      float s = (p.x - HINGE_X) / dir.x;
      float zl = HINGE_Z + s * dir.y;
      float onLeaf = smoothstep(-0.02, 0.02, s) * (1.0 - smoothstep(LEAF_W - 0.02 - soft * 0.3, LEAF_W + 0.02 + soft * 0.3, s));
      shade = onLeaf * smoothstep(zl - 0.05, zl + 0.05, z);
    } else if (abs(p.x - HINGE_X) < 0.02) {
      shade = 1.0;
    }
    float pool = across * through * (1.0 - shade) * exp(-z * 0.85) * uOpen;
    // Under the door, a thin line of light whatever the leaf does.
    float under = across * exp(-max(z - HINGE_Z, 0.0) * 14.0) * smoothstep(-0.02, 0.06, z) * 0.32;
    float light = (pool + under) * (0.5 + 1.1 * caustics(p * 1.3));
    // Fading out towards the patch's edges.
    light *= 1.0 - smoothstep(1.2, 1.55, abs(p.x));
    light *= 1.0 - smoothstep(2.3, 2.75, z);
    gl_FragColor = vec4(vec3(0.07, 0.24, 0.29) * light, 0.0);
  }
`;

/** Specks of the sea's light drifting out of the open doorway into the room, rising, fading. */
const MOTE_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uOpen;
  uniform float uPixels;
  attribute vec4 aMote;
  varying float vFade;
  const float W = ${W.toFixed(4)};
  const float H = ${H.toFixed(4)};
  const float STEP = ${STEP.toFixed(4)};
  void main() {
    float life = 6.5;
    float age = mod(uTime + aMote.x * life, life);
    vec3 from = vec3((aMote.y - 0.5) * W * 0.9, STEP + 0.15 + aMote.z * H * 0.8, -0.02);
    vec3 p = from + vec3((aMote.w - 0.5) * 0.12 * age, 0.035 * age + sin(age * 1.7 + aMote.x * 9.0) * 0.03, (0.1 + 0.07 * aMote.w) * age);
    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    vFade = smoothstep(0.0, 0.8, age) * (1.0 - smoothstep(life * 0.55, life, age)) * uOpen;
    gl_PointSize = clamp((0.008 + 0.01 * aMote.w) * uPixels / max(-mvPosition.z, 0.05), 1.0, 16.0);
  }
`;

const MOTE_FRAGMENT = /* glsl */ `
  varying float vFade;
  void main() {
    float r = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.0, r);
    a = a * a * vFade;
    if (a < 0.004) discard;
    gl_FragColor = vec4(vec3(0.42, 0.85, 0.92) * a, 0.0);
  }
`;

// ------------------------------------------------------------------ the sea

/** What lies where, in the door's metres: the sea beyond the door is -z. */
const ROCKS = [
  // The coral head straight beyond the door, a little to the left, and its smaller stones.
  { at: [-0.7, -3.1], size: [0.95, 0.72, 0.8], seed: 1 },
  { at: [-1.48, -2.82], size: [0.45, 0.34, 0.4], seed: 2 },
  { at: [-0.08, -3.55], size: [0.5, 0.4, 0.45], seed: 3 },
  { at: [-1.15, -3.85], size: [0.62, 0.5, 0.5], seed: 4 },
  // To the right: a low rock, and a tall one with a fan behind it.
  { at: [1.8, -2.6], size: [0.6, 0.48, 0.55], seed: 5 },
  { at: [2.3, -3.35], size: [0.5, 0.78, 0.5], seed: 6 },
  { at: [-2.2, -1.6], size: [0.42, 0.3, 0.36], seed: 7 },
  // Behind the door, for when the phone is in the sea.
  { at: [-1.7, 2.2], size: [0.72, 0.55, 0.6], seed: 8 },
  { at: [1.9, 1.6], size: [0.46, 0.35, 0.44], seed: 9 },
  { at: [0.4, 3.4], size: [0.9, 0.6, 0.72], seed: 10 },
];

const KELP_CLUMPS = [
  { at: [1.7, -5.0], count: 6 }, { at: [-2.4, -5.4], count: 6 }, { at: [2.9, -1.8], count: 4 }, { at: [-3.0, -2.3], count: 4 },
  { at: [3.2, 2.4], count: 5 }, { at: [-3.1, 2.9], count: 5 }, { at: [0.3, -7.6], count: 6 },
];

const SHAFTS = [
  [-0.5, -4.0, 1.2, 0.9], [0.8, -6.2, 1.4, 1.0], [-1.9, -7.0, 1.0, 0.8], [2.6, -4.5, 0.9, 0.7], [-3.0, -3.1, 1.1, 0.7],
  [1.5, 3.0, 1.0, 0.8], [-2.1, 4.0, 1.2, 0.8], [0.3, -9.6, 1.6, 1.0], [3.8, 0.5, 1.1, 0.7],
];

/** How much of the sea is drawn, by detail. */
const COUNTS = {
  full: { sardines: 150, reefFish: 36, kelp: 36, snow: 1400, bubbles: 160, shafts: SHAFTS.length },
  lite: { sardines: 70, reefFish: 18, kelp: 18, snow: 500, bubbles: 60, shafts: 4 },
};

/** A fish of unit length, its head at +z: a body of rings, a forked tail and a fin on its back. */
function fishGeometry(THREE) {
  // The body's height and width from its nose (t = 0) to where the tail
  // joins it (t = 1): round at the nose, deepest a third of the way along,
  // narrowing to the tail. Rings closer together towards the nose.
  const [nose, root, deepest] = [0.5, -0.42, 0.36];
  const shape = (t, most, least) => (t < deepest
    ? most * Math.sqrt(Math.max(0, 1 - ((deepest - t) / deepest) ** 2))
    : least + (most - least) * 0.5 * (1 + Math.cos((Math.PI * (t - deepest)) / (1 - deepest))));
  const rings = 16;
  const around = 14;
  const position = [0, 0, nose];
  const index = [];
  const ring = [[0]];
  for (let k = 1; k <= rings; k += 1) {
    const t = (k / rings) ** 1.35;
    const [z, h, w] = [nose + (root - nose) * t, shape(t, 0.18, 0.04), shape(t, 0.08, 0.016)];
    const first = position.length / 3;
    const indices = [];
    for (let i = 0; i < around; i += 1) {
      const a = (i / around) * Math.PI * 2;
      position.push(Math.sin(a) * w, Math.cos(a) * h, z);
      indices.push(first + i);
    }
    ring.push(indices);
  }
  for (let s = 0; s + 1 < ring.length; s += 1) {
    const [a, b] = [ring[s], ring[s + 1]];
    for (let i = 0; i < around; i += 1) {
      const j = (i + 1) % around;
      if (a.length === 1) {
        index.push(a[0], b[j], b[i]);
      } else {
        index.push(a[i], a[j], b[j], a[i], b[j], b[i]);
      }
    }
  }
  // The tail's end closed, then the tail fin and the fin on the back, thin plates.
  const tail = ring[ring.length - 1];
  const tip = position.length / 3;
  position.push(0, 0, -0.45);
  for (let i = 0; i < around; i += 1) index.push(tail[i], tail[(i + 1) % around], tip);
  const fin = (points) => {
    const first = position.length / 3;
    for (const p of points) position.push(...p);
    for (let i = 1; i + 1 < points.length; i += 1) index.push(first, first + i, first + i + 1);
  };
  fin([[0, 0, -0.4], [0, 0.17, -0.63], [0, 0.05, -0.55], [0, 0, -0.52], [0, -0.05, -0.55], [0, -0.17, -0.63]]);
  fin([[0, 0.16, 0.16], [0, 0.27, -0.02], [0, 0.13, -0.16]]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * A manta's body and wings, two metres or so across at its real size: a
 * swept outline, thicker in the middle, its top and its belly as two
 * surfaces; the flaps before its mouth, and its tail.
 */
function mantaGeometry(THREE) {
  const columns = 26;
  const rows = 9;
  const lead = (x) => 0.38 - 0.58 * Math.abs(x) ** 1.6;
  const trail = (x) => -0.42 + 0.22 * Math.abs(x) ** 0.9;
  const position = [];
  const top = [];
  const index = [];
  for (const side of [1, -1]) {
    const first = position.length / 3;
    for (let j = 0; j <= rows; j += 1) {
      for (let i = 0; i <= columns; i += 1) {
        const x = -1 + (2 * i) / columns;
        const f = j / rows;
        const z = trail(x) + (lead(x) - trail(x)) * f;
        const body = Math.max(0, 1 - (x / 0.36) ** 2);
        const thick = (0.012 + 0.085 * body) * Math.sin(Math.PI * f) * (1 - Math.abs(x) ** 3);
        position.push(x, side * thick * 0.5 - 0.02 * Math.abs(x), z);
        top.push(side);
      }
    }
    for (let j = 0; j < rows; j += 1) {
      for (let i = 0; i < columns; i += 1) {
        const a = first + j * (columns + 1) + i;
        const b = a + 1;
        const c = a + columns + 1;
        const d = c + 1;
        if (side > 0) index.push(a, c, b, b, c, d);
        else index.push(a, b, c, b, d, c);
      }
    }
  }
  const plate = (points, side) => {
    const first = position.length / 3;
    for (const p of points) {
      position.push(...p);
      top.push(side);
    }
    if (side > 0) index.push(first, first + 1, first + 2, first, first + 2, first + 3);
    else index.push(first, first + 2, first + 1, first, first + 3, first + 2);
  };
  for (const x of [-1, 1]) {
    for (const side of [1, -1]) plate([[x * 0.1, 0.005, 0.36], [x * 0.17, 0.005, 0.36], [x * 0.16, -0.03, 0.55], [x * 0.12, -0.025, 0.55]], side * x);
  }
  for (const side of [1, -1]) plate([[-0.014, 0, -0.4], [0.014, 0, -0.4], [0.002, 0, -1.25], [-0.002, 0, -1.25]], side);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('aTop', new THREE.Float32BufferAttribute(top, 1));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** The sea floor: a disc 24 m across, flat near the door, in low dunes further off. */
function sandGeometry(THREE) {
  const rings = 40;
  const segments = 72;
  const radius = 24;
  const position = [0, 0, 0];
  const index = [];
  for (let r = 1; r <= rings; r += 1) {
    const distance = radius * (r / rings) ** 1.7;
    for (let s = 0; s < segments; s += 1) {
      const a = (s / segments) * Math.PI * 2;
      const x = Math.cos(a) * distance;
      const z = Math.sin(a) * distance;
      const dune = (fbm3(x * 0.22, 0.5, z * 0.22) - 0.45) * 0.7 * smoothstep(1.6, 5, distance);
      position.push(x, dune, z);
    }
  }
  for (let s = 0; s < segments; s += 1) index.push(0, 1 + ((s + 1) % segments), 1 + s);
  for (let r = 1; r < rings; r += 1) {
    const inner = 1 + (r - 1) * segments;
    const outer = 1 + r * segments;
    for (let s = 0; s < segments; s += 1) {
      const t = (s + 1) % segments;
      index.push(inner + s, inner + t, outer + t, inner + s, outer + t, outer + s);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  return geometry;
}

/** A rock, lumpy, flatter at its foot, sunk a little into the sand; crusted with colour where it faces up. */
function addRock(THREE, parts, { at, size, seed }, detail = 3, tint = 1) {
  const geometry = joinCorners(THREE, new THREE.IcosahedronGeometry(1, detail));
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i += 1) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const r = 0.72 + 0.52 * fbm3(x * 1.4 + seed * 7.1, y * 1.4 + seed * 1.3, z * 1.4 + seed * 3.3);
    const flat = y < 0 ? 0.3 : 1;
    p.setXYZ(i, x * r * size[0], (y * flat * r - 0.18) * size[1], z * r * size[2]);
  }
  geometry.computeVertexNormals();
  const base = new THREE.Color(0.3 * tint, 0.27 * tint, 0.23 * tint);
  const crust = [new THREE.Color(0.62, 0.3, 0.38), new THREE.Color(0.34, 0.42, 0.22), new THREE.Color(0.5, 0.46, 0.3)];
  const normal = geometry.attributes.normal;
  let i = 0;
  const colourOf = (v, before) => {
    const up = normal.getY(i);
    i += 1;
    const n = fbm3(before.x * 2.6 + seed, before.y * 2.6, before.z * 2.6 - seed);
    const c = base.clone().multiplyScalar(0.75 + 0.5 * n);
    const which = crust[Math.floor(noise3(before.x * 1.3 + seed * 5, before.y, before.z * 1.3) * 3) % 3];
    return c.lerp(which, smoothstep(0.2, 0.8, up) * smoothstep(0.45, 0.65, n) * 0.85);
  };
  parts.add(geometry, colourOf, place(THREE, at[0], 0, at[1], 0, seed * 1.7, 0));
}

/** Coral that branches: tapering arms, each tip lighter, its tips free to sway. */
function addBranching(THREE, parts, at, { size, colour, tip, seed, depth = 4 }) {
  const random = seeded(seed + 11);
  const base = new THREE.Color(colour);
  const light = new THREE.Color(tip);
  const up = new THREE.Vector3(0, 1, 0);
  const arm = (from, direction, length, radius, level) => {
    const to = from.clone().addScaledVector(direction, length);
    const shade = base.clone().lerp(light, level / depth);
    const geometry = new THREE.CylinderGeometry(radius * 0.72, radius, length, 7, 1, true).translate(0, length / 2, 0);
    const matrix = new THREE.Matrix4().compose(from, new THREE.Quaternion().setFromUnitVectors(up, direction), new THREE.Vector3(1, 1, 1));
    parts.add(geometry, shade, matrix, (b) => clamp((level + b.y / length) / depth, 0, 1));
    if (level + 1 >= depth) {
      parts.add(new THREE.SphereGeometry(radius * 0.8, 7, 5), light, new THREE.Matrix4().makeTranslation(to.x, to.y, to.z), 1);
      return;
    }
    const arms = 2 + (random() < 0.45 ? 1 : 0);
    for (let k = 0; k < arms; k += 1) {
      const turn = new THREE.Vector3(random() - 0.5, 0.15 + random() * 0.6, random() - 0.5).normalize();
      const next = direction.clone().lerp(turn, 0.55).add(new THREE.Vector3(0, 0.25, 0)).normalize();
      arm(to, next, length * (0.68 + random() * 0.18), radius * 0.72, level + 1);
    }
  };
  const root = new THREE.Vector3(at[0], at[1], at[2]);
  for (let k = 0; k < 5; k += 1) {
    const a = (k / 5) * Math.PI * 2 + random();
    arm(root, new THREE.Vector3(Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5).normalize(), size * 0.36, size * 0.055, 0);
  }
}

/** A brain coral: a dome, its surface wound into ridges. */
function addDome(THREE, parts, at, radius, colour, seed) {
  const geometry = new THREE.SphereGeometry(1, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2);
  const p = geometry.attributes.position;
  const ridges = [];
  for (let i = 0; i < p.count; i += 1) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const warp = fbm3(x * 2 + seed, y * 2, z * 2) * 6;
    const ridge = 0.5 + 0.5 * Math.sin((x * 9 + z * 7) + warp * 2.2);
    ridges.push(ridge);
    const r = 1 + 0.045 * ridge;
    p.setXYZ(i, x * r * radius, y * r * radius * 0.8, z * r * radius);
  }
  geometry.computeVertexNormals();
  const c = new THREE.Color(colour);
  let i = 0;
  parts.add(geometry, () => c.clone().multiplyScalar(0.6 + 0.5 * ridges[i++]), new THREE.Matrix4().makeTranslation(at[0], at[1], at[2]));
}

/** Tube sponges: a few open tubes in a cluster, darker inside. */
function addTubes(THREE, parts, at, colour, seed, count = 4) {
  const random = seeded(seed + 5);
  const c = new THREE.Color(colour);
  for (let k = 0; k < count; k += 1) {
    const height = 0.22 + random() * 0.3;
    const radius = 0.035 + random() * 0.025;
    const a = random() * Math.PI * 2;
    const d = 0.05 + random() * 0.08;
    const geometry = new THREE.CylinderGeometry(radius, radius * 0.75, height, 14, 3, true).translate(0, height / 2, 0);
    parts.add(geometry, (v, before) => c.clone().multiplyScalar(0.7 + 0.5 * (before.y / height)), place(THREE, at[0] + Math.cos(a) * d, at[1], at[2] + Math.sin(a) * d, (random() - 0.5) * 0.3, 0, (random() - 0.5) * 0.3), (b) => (b.y / height) * 0.6);
  }
}

/** A starfish lying on the sand. */
function addStar(THREE, parts, at, colour, turn) {
  const star = new THREE.Shape();
  for (let i = 0; i <= 10; i += 1) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 ? 0.028 : 0.085;
    if (i === 0) star.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else star.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const geometry = new THREE.ExtrudeGeometry(star, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2 });
  geometry.rotateX(-Math.PI / 2);
  parts.add(geometry, colour, place(THREE, at[0], 0.008, at[1], 0, turn, 0));
}

/** A sea fan: a plate of lace, rooted in the sand or a rock, swaying from its foot. */
function addFan(THREE, parts, at, width, height, colour, turn) {
  const geometry = new THREE.PlaneGeometry(width, height, 4, 6).translate(0, height / 2, 0);
  parts.add(geometry, colour, place(THREE, at[0], at[1], at[2], 0, turn, 0), (b) => b.y / height);
}

/**
 * A school's way through the water: a loop round the sea beyond the door,
 * passing behind the opening, `period` seconds round.
 */
function schoolPath(t, out) {
  const w = (Math.PI * 2) / 30;
  out.set(3.1 * Math.sin(w * t), 1.3 + 0.35 * Math.sin(1.3 * w * t + 0.4), -4.4 + 1.5 * Math.cos(w * t) + 0.4 * Math.sin(2 * w * t));
  return out;
}

class Sea {
  constructor(THREE, shared, plane, detail) {
    this.THREE = THREE;
    this.shared = shared;
    this.counts = COUNTS[detail] || COUNTS.full;
    this.group = new THREE.Group();
    this.group.name = 'the sea';
    // Drawn after the door and the doorway.
    this.group.renderOrder = 2;
    this.materials = [];
    const material = (vertexShader, fragmentShader, extra = {}, uniforms = {}) => {
      const made = new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms: {
          uTime: shared.uTime,
          uWorldToDoor: shared.uWorldToDoor,
          uCamLocal: shared.uCamLocal,
          uNoise: shared.uNoise,
          uCaustics: shared.uCaustics,
          ...uniforms,
        },
        clipping: true,
        clippingPlanes: [plane],
        stencilWrite: true,
        stencilRef: DOORWAY,
        stencilFunc: THREE.EqualStencilFunc,
        ...extra,
      });
      this.materials.push(made);
      return made;
    };
    const add = (mesh, name, renderOrder = 0) => {
      mesh.name = name;
      mesh.renderOrder = renderOrder;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return mesh;
    };

    // The water all round, drawn first and behind everything.
    add(new THREE.Mesh(new THREE.SphereGeometry(26, 40, 20), material(BACKDROP_VERTEX, BACKDROP_FRAGMENT, { side: THREE.BackSide, depthWrite: false })), 'water', -10);
    add(new THREE.Mesh(sandGeometry(THREE), material(SAND_VERTEX, SAND_FRAGMENT)), 'sand');

    // Rock and coral, one draw call; the fans another.
    const solid = new Parts(THREE);
    const detailLevel = detail === 'lite' ? 3 : 5;
    for (const rock of ROCKS) addRock(THREE, solid, rock, detailLevel);
    // The reef far off, dark in the haze.
    const ring = seeded(21);
    for (let k = 0; k < 11; k += 1) {
      const a = -Math.PI * 0.95 + (k / 10) * Math.PI * 1.9 + (ring() - 0.5) * 0.2;
      const d = 9 + ring() * 3;
      addRock(THREE, solid, { at: [Math.sin(a) * d, -Math.cos(a) * d], size: [1.6 + ring() * 1.6, 1.4 + ring() * 2.6, 1.4 + ring() * 1.2], seed: 30 + k }, 2, 0.8);
    }
    const pebbles = seeded(41);
    for (let k = 0; k < (detail === 'lite' ? 14 : 34); k += 1) {
      const a = pebbles() * Math.PI * 2;
      const d = 0.9 + pebbles() * 5;
      const s = 0.025 + pebbles() * 0.06;
      addRock(THREE, solid, { at: [Math.cos(a) * d, Math.sin(a) * d], size: [s, s * 0.7, s], seed: 60 + k }, 1, 1.25);
    }
    addBranching(THREE, solid, [-0.75, 0.58, -3.05], { size: 0.6, colour: 0xd9551e, tip: 0xffb27a, seed: 1 });
    addBranching(THREE, solid, [1.78, 0.36, -2.6], { size: 0.45, colour: 0x7a5cc9, tip: 0xd7ccff, seed: 2 });
    addBranching(THREE, solid, [-1.48, 0.24, -2.82], { size: 0.32, colour: 0xd4426f, tip: 0xffa6c0, seed: 3, depth: 3 });
    addBranching(THREE, solid, [-1.7, 0.42, 2.15], { size: 0.45, colour: 0xe0782a, tip: 0xffd39a, seed: 4 });
    addDome(THREE, solid, [-0.12, 0.3, -3.5], 0.27, 0x9c9a3c, 1);
    addDome(THREE, solid, [-1.12, 0.38, -3.82], 0.22, 0x6f9a52, 2);
    addDome(THREE, solid, [0.55, 0, -2.35], 0.24, 0xb08f3a, 3);
    addDome(THREE, solid, [1.9, 0.27, 1.6], 0.2, 0x8a7d4a, 4);
    addTubes(THREE, solid, [-0.32, 0, -2.72], 0x6a2a86, 1, 5);
    addTubes(THREE, solid, [2.28, 0.58, -3.3], 0xe0751c, 2, 3);
    addTubes(THREE, solid, [0.6, 0.38, 3.3], 0xd9c12a, 3, 4);
    addStar(THREE, solid, [0.36, -0.9], 0xd2462a, 0.3);
    addStar(THREE, solid, [-0.48, -1.65], 0x2e5fc9, 1.4);
    addStar(THREE, solid, [1.25, -1.5], 0xe07a26, 2.2);
    addStar(THREE, solid, [-0.9, 1.2], 0xd2462a, 0.9);
    this.solid = add(solid.mesh(material(SOLID_VERTEX, SOLID_FRAGMENT, { side: THREE.DoubleSide }), 'reef', 'aColour'), 'reef');
    const fans = new Parts(THREE);
    addFan(THREE, fans, [0.68, 0, -4.35], 1.15, 1.05, 0xb43a86, 0.15);
    addFan(THREE, fans, [2.4, 0.6, -3.55], 0.8, 0.72, 0xc0302e, -0.25);
    addFan(THREE, fans, [-1.85, 0, -4.7], 1.0, 0.92, 0x8a3ab4, 0.35);
    addFan(THREE, fans, [1.25, 0, 2.85], 0.9, 0.85, 0xb43a86, 2.9);
    this.fans = add(fans.mesh(material(FAN_VERTEX, FAN_FRAGMENT, { side: THREE.DoubleSide }, { uLace: { value: fanTexture(THREE) } }), 'fans', 'aColour'), 'fans');

    // Kelp: instances of two crossed ribbons, each grown in a clump.
    this.kelp = this.buildKelp(material);
    add(this.kelp, 'kelp');

    // Two kinds of fish: a school of sardines that turns together, and reef
    // fish that keep to the coral.
    const body = fishGeometry(THREE);
    this.sardines = this.buildSchool(material, body, COUNTS.full.sardines, { back: [0.02, 0.07, 0.11], flank: [0.5, 0.58, 0.62], belly: [0.78, 0.8, 0.82], stripes: 0 }, 0.13, 0.17);
    this.reefFish = this.buildSchool(material, body, COUNTS.full.reefFish, { back: [0.16, 0.1, 0.02], flank: [0.78, 0.56, 0.04], belly: [0.85, 0.75, 0.3], stripes: 1 }, 0.17, 0.22);
    add(this.sardines.mesh, 'sardines');
    add(this.reefFish.mesh, 'reef fish');
    this.sardineSchool = Array.from({ length: COUNTS.full.sardines }, (_, i) => {
      const random = seeded(100 + i);
      return {
        along: (random() - 0.5) * 2.2,
        right: (random() - 0.5) * 0.8,
        up: (random() - 0.5) * 0.55,
        phase: random() * Math.PI * 2,
        wobble: [random() * 6.28, random() * 6.28, random() * 6.28],
      };
    });
    this.reefSchool = Array.from({ length: COUNTS.full.reefFish }, (_, i) => {
      const random = seeded(300 + i);
      return {
        radius: 0.55 + random() * 0.9,
        height: 0.35 + random() * 1.05,
        angle: random() * Math.PI * 2,
        speed: 0.18 + random() * 0.14,
        phase: random() * Math.PI * 2,
      };
    });

    // The manta, gliding round.
    this.manta = add(new THREE.Mesh(mantaGeometry(THREE), material(MANTA_VERTEX, MANTA_FRAGMENT, { side: THREE.DoubleSide })), 'manta');
    this.manta.scale.setScalar(1.2);

    // Light coming down, snow drifting, bubbles rising.
    this.shafts = add(this.buildShafts(material), 'light shafts', 5);
    this.snow = add(this.buildSnow(material), 'snow', 6);
    this.bubbles = add(this.buildBubbles(material), 'bubbles', 7);

    this.setDetail(detail);
    this.v = { at: new THREE.Vector3(), ahead: new THREE.Vector3(), forward: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), lift: new THREE.Vector3(), m: new THREE.Matrix4(), q: new THREE.Quaternion(), s: new THREE.Vector3() };
  }

  buildKelp(material) {
    const { THREE } = this;
    const position = [];
    const index = [];
    const segments = 22;
    // Two ribbons, one across x, one across z.
    for (const across of [[1, 0], [0, 1]]) {
      const first = position.length / 3;
      for (let s = 0; s <= segments; s += 1) {
        const t = s / segments;
        position.push(-0.5 * across[0], t, -0.5 * across[1], 0.5 * across[0], t, 0.5 * across[1]);
      }
      for (let s = 0; s < segments; s += 1) {
        const a = first + s * 2;
        index.push(a, a + 1, a + 3, a, a + 3, a + 2);
      }
    }
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setIndex(index);
    const kelp = [];
    const look = [];
    const random = seeded(17);
    for (const clump of KELP_CLUMPS) {
      for (let k = 0; k < clump.count; k += 1) {
        const a = random() * Math.PI * 2;
        const d = random() * 0.7;
        kelp.push(clump.at[0] + Math.cos(a) * d, clump.at[1] + Math.sin(a) * d, 2.6 + random() * 3.0, random() * 6.28);
        look.push(0.1 + random() * 0.08, random());
      }
    }
    // The lighter drawing takes every other stalk.
    const order = [];
    for (let i = 0; i < kelp.length / 4; i += 2) order.push(i);
    for (let i = 1; i < kelp.length / 4; i += 2) order.push(i);
    geometry.setAttribute('aKelp', new THREE.InstancedBufferAttribute(new Float32Array(order.flatMap((i) => kelp.slice(i * 4, i * 4 + 4))), 4));
    geometry.setAttribute('aKelpLook', new THREE.InstancedBufferAttribute(new Float32Array(order.flatMap((i) => look.slice(i * 2, i * 2 + 2))), 2));
    geometry.instanceCount = order.length;
    return new THREE.Mesh(geometry, material(KELP_VERTEX, KELP_FRAGMENT, { side: THREE.DoubleSide }));
  }

  buildSchool(material, body, count, colours, from, to) {
    const { THREE } = this;
    const geometry = body.clone();
    const random = seeded(count + 7);
    const fish = new Float32Array(count * 2);
    const sizes = [];
    for (let i = 0; i < count; i += 1) {
      fish[i * 2] = random() * 6.28;
      fish[i * 2 + 1] = 9 + random() * 5;
      sizes.push(from + (to - from) * random());
    }
    geometry.setAttribute('aFish', new THREE.InstancedBufferAttribute(fish, 2));
    const mesh = new THREE.InstancedMesh(geometry, material(FISH_VERTEX, FISH_FRAGMENT, { side: THREE.DoubleSide }, {
      uBack: { value: new THREE.Color(...colours.back) },
      uFlank: { value: new THREE.Color(...colours.flank) },
      uBelly: { value: new THREE.Color(...colours.belly) },
      uStripes: { value: colours.stripes },
    }), count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    return { mesh, sizes };
  }

  buildShafts(material) {
    const { THREE } = this;
    const position = [];
    const shaft = [];
    const look = [];
    const index = [];
    SHAFTS.forEach(([x, z, width, bright], k) => {
      const first = position.length / 3;
      for (const [u, v] of [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]]) {
        position.push(u, v, 0);
        shaft.push(x + 1.3, z + 0.9, x, z);
        look.push(width, k * 0.37, bright);
      }
      index.push(first, first + 1, first + 2, first, first + 2, first + 3);
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('aShaft', new THREE.Float32BufferAttribute(shaft, 4));
    geometry.setAttribute('aShaftLook', new THREE.Float32BufferAttribute(look, 3));
    geometry.setIndex(index);
    return new THREE.Mesh(geometry, asLight(THREE, material(SHAFT_VERTEX, SHAFT_FRAGMENT, { side: THREE.DoubleSide })));
  }

  buildSnow(material) {
    const { THREE } = this;
    const count = COUNTS.full.snow;
    const random = seeded(23);
    const seed = new Float32Array(count * 4);
    for (let i = 0; i < seed.length; i += 1) seed[i] = random();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3));
    geometry.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 4));
    return new THREE.Points(geometry, material(SNOW_VERTEX, SNOW_FRAGMENT, { transparent: true, depthWrite: false }, { uPixels: this.shared.uPixels }));
  }

  buildBubbles(material) {
    const { THREE } = this;
    const count = COUNTS.full.bubbles;
    const random = seeded(29);
    const vents = [[-0.58, 0.72, -3.0], [2.25, 0.82, -3.3], [0.9, 0.0, -1.7], [-1.75, 0.5, 2.1]];
    const from = [];
    const bubble = [];
    for (let i = 0; i < count; i += 1) {
      const vent = vents[i % vents.length];
      from.push(vent[0] + (random() - 0.5) * 0.12, vent[1], vent[2] + (random() - 0.5) * 0.12);
      bubble.push(random(), 0.32 + random() * 0.3, random(), 0.006 + random() * 0.012);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3));
    geometry.setAttribute('aFrom', new THREE.Float32BufferAttribute(from, 3));
    geometry.setAttribute('aBubble', new THREE.Float32BufferAttribute(bubble, 4));
    return new THREE.Points(geometry, material(BUBBLE_VERTEX, BUBBLE_FRAGMENT, { transparent: true, depthWrite: false }, { uPixels: this.shared.uPixels }));
  }

  setDetail(detail) {
    this.counts = COUNTS[detail] || COUNTS.full;
    this.sardines.mesh.count = this.counts.sardines;
    this.reefFish.mesh.count = this.counts.reefFish;
    this.kelp.geometry.instanceCount = this.counts.kelp;
    this.snow.geometry.setDrawRange(0, this.counts.snow);
    this.bubbles.geometry.setDrawRange(0, this.counts.bubbles);
    this.shafts.geometry.setDrawRange(0, this.counts.shafts * 6);
  }

  /** The fish and the manta, where they are at `time` seconds. */
  update(time) {
    const { at, ahead, forward, right, up, lift, m, q, s } = this.v;
    // The sardines follow one way round, those at the back a little later,
    // so that the school bends through its turns as one.
    const speed = 0.55;
    this.sardineSchool.slice(0, this.counts.sardines).forEach((fish, i) => {
      const t = time - fish.along / speed;
      schoolPath(t, at);
      schoolPath(t + 0.05, ahead);
      forward.subVectors(ahead, at).normalize();
      right.crossVectors(forward, up).normalize();
      lift.crossVectors(right, forward);
      at.addScaledVector(right, fish.right).addScaledVector(lift, fish.up);
      at.x += Math.sin(time * 0.7 + fish.wobble[0]) * 0.04;
      at.y += Math.sin(time * 0.9 + fish.wobble[1]) * 0.03;
      at.z += Math.sin(time * 0.8 + fish.wobble[2]) * 0.04;
      forward.applyAxisAngle(up, Math.sin(time * 2.1 + fish.phase) * 0.08);
      right.crossVectors(forward, up).normalize();
      lift.crossVectors(right, forward);
      m.makeBasis(right.negate(), lift, forward);
      q.setFromRotationMatrix(m);
      s.setScalar(this.sardines.sizes[i]);
      m.compose(at, q, s);
      this.sardines.mesh.setMatrixAt(i, m);
    });
    this.sardines.mesh.instanceMatrix.needsUpdate = true;
    // The reef fish round the coral head, all the same way round.
    const centre = [-0.7, -3.1];
    this.reefSchool.slice(0, this.counts.reefFish).forEach((fish, i) => {
      const a = fish.angle + time * fish.speed;
      const r = fish.radius + Math.sin(time * 0.4 + fish.phase) * 0.12;
      at.set(centre[0] + Math.cos(a) * r, fish.height + Math.sin(time * 0.5 + fish.phase) * 0.08, centre[1] + Math.sin(a) * r);
      forward.set(-Math.sin(a), 0, Math.cos(a));
      right.crossVectors(forward, up).normalize();
      m.makeBasis(right.negate(), up, forward);
      q.setFromRotationMatrix(m);
      s.setScalar(this.reefFish.sizes[i]);
      m.compose(at, q, s);
      this.reefFish.mesh.setMatrixAt(i, m);
    });
    this.reefFish.mesh.instanceMatrix.needsUpdate = true;
    // The manta round the sea beyond the door, banking into its turn.
    const w = (Math.PI * 2) / 42;
    const a = time * w + 1.2;
    this.manta.position.set(0.6 + Math.cos(a) * 5.2, 2.0 + Math.sin(a * 2) * 0.3, -5.2 + Math.sin(a) * 3.4);
    forward.set(-Math.sin(a) * 5.2, Math.cos(a * 2) * 2 * 0.3, Math.cos(a) * 3.4).normalize();
    right.crossVectors(forward, up).normalize();
    lift.crossVectors(right, forward);
    m.makeBasis(right.negate(), lift, forward);
    this.manta.quaternion.setFromRotationMatrix(m);
    this.manta.rotateZ(-0.22);
  }
}

// ------------------------------------------------------------------ the portal

/**
 * The door and its sea, to be held where it was placed (`root`). Call
 * `update(seconds, camera, renderer)` once a frame drawn, before the scene is
 * drawn: it swings the leaf, works out which side of the door the phone is
 * on, and sets the doorway and the sea for it.
 */
export class Portal {
  constructor(THREE, { detail = 'full' } = {}) {
    this.THREE = THREE;
    this.detail = detail === 'lite' ? 'lite' : 'full';
    this.root = new THREE.Group();
    this.root.name = 'portal';
    this.time = 0;

    const materials = doorMaterials(THREE);
    this.doorMaterials = materials;
    this.frame = buildFrame(THREE, materials);
    this.leaf = buildLeaf(THREE, materials);
    // The leaf is drawn after the doorway's mask, and before the sea: from
    // the sea's side it is in the room, and is drawn only where the doorway
    // is seen.
    this.leaf.renderOrder = 1.5;
    this.leafMaterials = [materials.lacquer, materials.leafBrass, materials.brushed, materials.glass];
    this.root.add(this.frame, this.leaf);

    // The doorway, drawn after the frame (which hides the mask's walls).
    this.mask = doorwayMask(THREE);
    this.root.add(this.mask.behind, this.mask.before);

    // The plane the sea is cut off at while the phone is in front of the door.
    this.plane = new THREE.Plane();
    this.shared = {
      uTime: { value: 0 },
      uWorldToDoor: { value: new THREE.Matrix4() },
      uCamLocal: { value: new THREE.Vector3(0, 1.4, 2.5) },
      uNoise: { value: noiseTexture(THREE) },
      uCaustics: { value: causticsTexture(THREE) },
      uPixels: { value: 900 },
    };
    this.sea = new Sea(THREE, this.shared, this.plane, this.detail);
    this.root.add(this.sea.group);

    // The room's side: the sea's light on the floor, specks drifting out, the door's shadow.
    this.pool = new THREE.Mesh(
      new THREE.PlaneGeometry(3.2, 2.8, 1, 1).rotateX(-Math.PI / 2).translate(0, 0.0015, 1.4),
      asLight(THREE, new THREE.ShaderMaterial({
        vertexShader: POOL_VERTEX,
        fragmentShader: POOL_FRAGMENT,
        uniforms: { uTime: this.shared.uTime, uCaustics: this.shared.uCaustics, uAngle: { value: 0 }, uOpen: { value: 0 } },
        stencilWrite: true,
        stencilRef: DOORWAY,
        stencilFunc: THREE.AlwaysStencilFunc,
      })),
    );
    this.pool.name = 'the sea\'s light on the floor';
    this.pool.renderOrder = 4;
    const motes = 90;
    const random = seeded(31);
    const seeds = new Float32Array(motes * 4);
    for (let i = 0; i < seeds.length; i += 1) seeds[i] = random();
    const moteGeometry = new THREE.BufferGeometry();
    moteGeometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(motes * 3), 3));
    moteGeometry.setAttribute('aMote', new THREE.Float32BufferAttribute(seeds, 4));
    this.motes = new THREE.Points(moteGeometry, asLight(THREE, new THREE.ShaderMaterial({
      vertexShader: MOTE_VERTEX,
      fragmentShader: MOTE_FRAGMENT,
      uniforms: { uTime: this.shared.uTime, uOpen: this.pool.material.uniforms.uOpen, uPixels: this.shared.uPixels },
      stencilWrite: true,
      stencilRef: DOORWAY,
      stencilFunc: THREE.AlwaysStencilFunc,
    })));
    this.motes.name = 'specks of the sea\'s light';
    this.motes.frustumCulled = false;
    this.motes.renderOrder = 4;
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(3.4, 3.4).rotateX(-Math.PI / 2).translate(0, 0.0005, 0.3),
      new THREE.ShadowMaterial({ color: 0x120c08, opacity: 0.34, depthWrite: false, stencilWrite: true, stencilRef: DOORWAY, stencilFunc: THREE.NotEqualStencilFunc }),
    );
    this.shadow.name = 'shadow';
    this.shadow.receiveShadow = true;
    this.shadow.renderOrder = -1;
    this.root.add(this.pool, this.motes, this.shadow);

    // Its own light: a warm key light from above and in front, which throws
    // the shadows; light from all round; the sea's cold light from behind,
    // as strong as the door is open.
    this.root.add(new THREE.HemisphereLight(0xfff6ea, 0x6a5e54, 0.55));
    this.light = new THREE.DirectionalLight(0xfff0dc, 2.1);
    this.light.position.set(0.9, 2.7, 1.7);
    this.light.target.position.set(0, 0.9, 0);
    this.light.castShadow = true;
    this.light.shadow.mapSize.set(1024, 1024);
    this.seaLight = new THREE.DirectionalLight(0x74d8ea, 0);
    this.seaLight.position.set(0.3, 1.6, -2.2);
    this.seaLight.target.position.set(0, 0.9, 0.6);
    this.root.add(this.light, this.light.target, this.seaLight, this.seaLight.target);
    this.shadowScale = 0;

    this.v = { eye: new THREE.Vector3(), last: new THREE.Vector3(), toDoor: new THREE.Matrix4(), normal: new THREE.Vector3(), point: new THREE.Vector3(), q: new THREE.Quaternion(), size: new THREE.Vector2() };
    this.reset();
  }

  /** Shut, the phone outside, nothing of a crossing remembered. */
  reset() {
    this.angle = 0;
    this.speed = 0;
    this.wantOpen = false;
    this.inside = false;
    this.behind = false;
    this.seen = false;
    this.crossings = { in: 0, out: 0 };
    this.leaf.rotation.y = 0;
    this.apply();
  }

  /** Whether the door is on its way open, or open. */
  get isOpen() {
    return this.wantOpen;
  }

  /** How far open the leaf is, from 0 (shut) to 1. */
  get opened() {
    return this.angle / OPEN_ANGLE;
  }

  /** What the door is doing, in words. */
  get doing() {
    if (this.wantOpen) return this.opened > 0.98 ? 'Open' : 'Opening';
    return this.angle < 1e-3 ? 'Shut' : 'Closing';
  }

  open() {
    this.wantOpen = true;
  }

  close() {
    this.wantOpen = false;
  }

  toggle() {
    this.wantOpen = !this.wantOpen;
  }

  setDetail(detail) {
    this.detail = detail === 'lite' ? 'lite' : 'full';
    this.sea.setDetail(this.detail);
    const size = this.detail === 'lite' ? 512 : 1024;
    if (this.light.shadow.mapSize.x !== size) {
      this.light.shadow.mapSize.set(size, size);
      if (this.light.shadow.map) {
        this.light.shadow.map.dispose();
        this.light.shadow.map = null;
      }
    }
  }

  /** The leaf swings as a heavy door does: a spring, a little under its damping, so that it settles. */
  swing(dt) {
    const target = this.wantOpen ? OPEN_ANGLE : 0;
    const stiffness = 10;
    const damping = 2 * Math.sqrt(stiffness) * 0.9;
    for (let left = dt; left > 1e-6; left -= 1 / 120) {
      const step = Math.min(left, 1 / 120);
      this.speed += (stiffness * (target - this.angle) - damping * this.speed) * step;
      this.angle += this.speed * step;
    }
    if (!this.wantOpen && this.angle <= 0) {
      // Shut against the stop, the latch caught.
      this.angle = 0;
      this.speed = 0;
    }
    this.angle = clamp(this.angle, 0, OPEN_ANGLE * 1.03);
    this.leaf.rotation.y = -this.angle;
  }

  /**
   * Which side of the door the phone is on, from where it was a frame ago
   * and where it is now, both in the door's own metres. Passing through the
   * opening from the front, with the door open, steps into the sea; passing
   * back through it from the sea's side steps out. Anywhere else the door's
   * plane may be crossed freely: round the frame, the phone stays where it
   * was.
   */
  cross(eye) {
    const last = this.v.last;
    if (this.seen) {
      const step = last.distanceTo(eye);
      const sides = [last.z > 0, eye.z > 0];
      if (sides[0] !== sides[1] && step < 1.5) {
        const f = last.z / (last.z - eye.z);
        const x = last.x + (eye.x - last.x) * f;
        const y = last.y + (eye.y - last.y) * f;
        const through = x > OPENING.left && x < OPENING.right && y > OPENING.bottom && y < OPENING.top;
        if (through && sides[0] && !this.inside && this.angle > ENTER_ANGLE) {
          this.inside = true;
          this.crossings.in += 1;
        } else if (through && !sides[0] && this.inside) {
          this.inside = false;
          this.crossings.out += 1;
        }
      }
    }
    last.copy(eye);
    this.seen = true;
    this.behind = !this.inside && eye.z < 0;
  }

  /**
   * The doorway, the sea and the room's side set for where the phone is:
   *
   * - in front: the doorway behind the door's plane, the sea only where it
   *   is seen and only beyond the plane, the room's floor not drawn there;
   * - behind: no doorway, no sea;
   * - in the sea: the doorway in front of the plane, the sea everywhere but
   *   there, and what is on the room's side only through it.
   */
  apply() {
    const { THREE } = this;
    const inside = this.inside;
    this.mask.behind.visible = !inside && !this.behind;
    this.mask.before.visible = inside;
    this.sea.group.visible = !this.behind;
    const sea = inside ? THREE.NotEqualStencilFunc : THREE.EqualStencilFunc;
    for (const material of this.sea.materials) material.stencilFunc = sea;
    this.pool.material.stencilFunc = inside ? THREE.EqualStencilFunc : THREE.AlwaysStencilFunc;
    this.motes.material.stencilFunc = this.pool.material.stencilFunc;
    this.shadow.material.stencilFunc = inside ? THREE.EqualStencilFunc : THREE.NotEqualStencilFunc;
    for (const material of this.leafMaterials) {
      material.stencilWrite = inside;
      material.stencilRef = DOORWAY;
      material.stencilFunc = THREE.EqualStencilFunc;
    }
    if (inside) {
      // Nothing cut off: the plane moved far out of the way (a plane taken
      // away would make Three.js build the sea's shaders again).
      this.plane.normal.set(0, 1, 0);
      this.plane.constant = 1e9;
    } else {
      this.root.getWorldQuaternion(this.v.q);
      this.v.normal.set(0, 0, -1).applyQuaternion(this.v.q);
      this.root.getWorldPosition(this.v.point);
      this.plane.setFromNormalAndCoplanarPoint(this.v.normal, this.v.point);
    }
  }

  /** Once a frame drawn: `seconds` since the last, the camera the scene is drawn from, and the renderer. */
  update(seconds, camera, renderer = null) {
    const dt = clamp(seconds || 0, 0, 0.1);
    this.time += dt;
    this.swing(dt);
    this.root.updateMatrixWorld(true);
    this.v.toDoor.copy(this.root.matrixWorld).invert();
    camera.updateMatrixWorld();
    const eye = this.v.eye.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(this.v.toDoor);
    this.cross(eye);
    this.apply();
    this.shared.uTime.value = this.time;
    this.shared.uWorldToDoor.value.copy(this.v.toDoor);
    this.shared.uCamLocal.value.copy(eye);
    if (renderer) {
      // Pixels for a metre seen a metre off, for the specks' sizes.
      renderer.getDrawingBufferSize(this.v.size);
      this.shared.uPixels.value = (this.v.size.y / 2) * camera.projectionMatrix.elements[5] * this.root.getWorldScale(this.v.point).x;
    }
    if (this.sea.group.visible) this.sea.update(this.time);
    const open = this.opened;
    this.pool.material.uniforms.uAngle.value = this.angle;
    this.pool.material.uniforms.uOpen.value = smoothstep(0.02, 0.5, open);
    this.seaLight.intensity = 1.1 * smoothstep(0, 0.6, open);
    this.fitShadow();
  }

  /** The shadow's reach follows the size the door is drawn at. */
  fitShadow() {
    const scale = this.root.getWorldScale(this.v.point).x;
    if (Math.abs(scale - this.shadowScale) < 1e-6) return;
    this.shadowScale = scale;
    const camera = this.light.shadow.camera;
    const reach = 1.7 * scale;
    Object.assign(camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.2 * scale, far: 7 * scale });
    camera.updateProjectionMatrix();
    this.light.shadow.bias = -0.0006;
    this.light.shadow.normalBias = 0.015 * scale;
  }

  /**
   * Where the opening is seen on the screen, in CSS pixels of an element
   * `width` by `height` drawn from `camera`: its corners' bounds, and the
   * frame's outer edges (`frameLeft`, `frameRight`, and `frameTop`, the top
   * of its cornice); null where the opening is behind the camera. For the
   * tests.
   */
  openingOnScreen(camera, width, height) {
    const { THREE } = this;
    const corners = [[OPENING.left, OPENING.bottom], [OPENING.right, OPENING.bottom], [OPENING.right, OPENING.top], [OPENING.left, OPENING.top]];
    const out = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity, frameLeft: Infinity, frameRight: -Infinity, frameTop: Infinity };
    const v = new THREE.Vector3();
    camera.updateMatrixWorld();
    for (const [x, y] of corners) {
      v.set(x, y, 0).applyMatrix4(this.root.matrixWorld).project(camera);
      if (v.z > 1 || v.z < -1) return null;
      const sx = ((v.x + 1) / 2) * width;
      const sy = ((1 - v.y) / 2) * height;
      out.left = Math.min(out.left, sx);
      out.right = Math.max(out.right, sx);
      out.top = Math.min(out.top, sy);
      out.bottom = Math.max(out.bottom, sy);
    }
    // The frame's outer edges, cornice and all, at its foot and its top.
    for (const x of [-(W / 2 + JAMB + 0.15), W / 2 + JAMB + 0.15]) {
      for (const y of [STEP, STEP + H + HEAD + 0.03]) {
        v.set(x, y, FACE + 0.07).applyMatrix4(this.root.matrixWorld).project(camera);
        const sx = ((v.x + 1) / 2) * width;
        out.frameLeft = Math.min(out.frameLeft, sx);
        out.frameRight = Math.max(out.frameRight, sx);
        if (y > STEP && v.z <= 1 && v.z >= -1) out.frameTop = Math.min(out.frameTop, ((1 - v.y) / 2) * height);
      }
    }
    return out;
  }

  /** For the tests: where things stand. */
  state() {
    return {
      doing: this.doing,
      angle: this.angle,
      opened: this.opened,
      inside: this.inside,
      behind: this.behind,
      crossings: { ...this.crossings },
      eye: this.v.eye.toArray(),
      detail: this.detail,
      seaDrawn: this.sea.group.visible,
      seaStencil: this.sea.materials[0].stencilFunc === this.THREE.EqualStencilFunc ? 'equal' : 'not equal',
      leafStencil: this.leafMaterials[0].stencilWrite ? 'equal' : 'none',
      mask: this.mask.behind.visible ? 'behind' : this.mask.before.visible ? 'in front' : 'none',
      fish: this.sea.sardines.mesh.count + this.sea.reefFish.mesh.count,
    };
  }
}

// ------------------------------------------------------------------ aiming

/**
 * The outline to aim with, lying flat about the origin: round the door's
 * step, with the way its leaf swings drawn as a plan would draw it (an arc
 * from the shut leaf to the open one, and the open leaf), towards the
 * front, which faces the phone. Dashed where the floor under it is only
 * assumed, with a faint fill where it is found.
 */
export function doorOutline(THREE, { dashed = false, colour = 0xeef0ff } = {}) {
  const group = new THREE.Group();
  group.name = dashed ? 'outline, dashed' : 'outline';
  const material = new THREE.MeshBasicMaterial({ color: colour, side: THREE.DoubleSide, transparent: true, opacity: 0.85, depthWrite: false });
  const position = [];
  const index = [];
  // A band `width` wide along a line of points, in pieces `dash` long with gaps between where dashed.
  const band = (points, width, closed = false) => {
    const all = closed ? [...points, points[0]] : points;
    const lengths = [0];
    for (let i = 1; i < all.length; i += 1) lengths.push(lengths[i - 1] + Math.hypot(all[i][0] - all[i - 1][0], all[i][1] - all[i - 1][1]));
    const total = lengths[lengths.length - 1];
    const at = (s) => {
      let i = 1;
      while (i < lengths.length - 1 && lengths[i] < s) i += 1;
      const f = (s - lengths[i - 1]) / Math.max(1e-9, lengths[i] - lengths[i - 1]);
      const [a, b] = [all[i - 1], all[i]];
      const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
      const length = Math.hypot(dx, dz) || 1;
      return [a[0] + dx * f, a[1] + dz * f, -dz / length, dx / length];
    };
    const strip = (from, to) => {
      const steps = Math.max(1, Math.ceil((to - from) / 0.01));
      const first = position.length / 3;
      for (let i = 0; i <= steps; i += 1) {
        const [x, z, nx, nz] = at(from + ((to - from) * i) / steps);
        position.push(x - (nx * width) / 2, 0, z - (nz * width) / 2, x + (nx * width) / 2, 0, z + (nz * width) / 2);
        if (i) {
          const a = first + 2 * (i - 1);
          index.push(a, a + 1, a + 3, a, a + 3, a + 2);
        }
      }
    };
    if (dashed) {
      const count = Math.max(1, Math.round(total / 0.07));
      const step = total / count;
      for (let i = 0; i < count; i += 1) strip(i * step, i * step + step * 0.55);
    } else {
      strip(0, total);
    }
  };
  // Round the step, its corners rounded.
  const [hw, z0, z1, r] = [W / 2 + JAMB + 0.07, -0.16, 0.2, 0.04];
  const round = [];
  const corner = (cx, cz, from) => {
    for (let k = 0; k <= 6; k += 1) {
      const a = from + (k / 6) * (Math.PI / 2);
      round.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
    }
  };
  corner(hw - r, z1 - r, 0);
  corner(-hw + r, z1 - r, Math.PI / 2);
  corner(-hw + r, z0 + r, Math.PI);
  corner(hw - r, z0 + r, (3 * Math.PI) / 2);
  band(round, 0.012, true);
  // The leaf's swing, from shut to open, and the open leaf.
  const hinge = [-W / 2 + LEAF.gap, FACE];
  const arc = [];
  for (let k = 0; k <= 32; k += 1) {
    const a = (k / 32) * (Math.PI / 2);
    arc.push([hinge[0] + Math.cos(a) * LW, hinge[1] + Math.sin(a) * LW]);
  }
  band(arc, 0.007);
  band([hinge, [hinge[0], hinge[1] + LW]], 0.009);
  const outline = new THREE.BufferGeometry();
  outline.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  outline.setIndex(index);
  group.add(new THREE.Mesh(outline, material));
  // A dot where the door's middle will stand.
  group.add(new THREE.Mesh(new THREE.CircleGeometry(0.013, 24).rotateX(-Math.PI / 2), material));
  if (!dashed) {
    const fill = new THREE.Mesh(
      new THREE.PlaneGeometry(2 * hw, z1 - z0).rotateX(-Math.PI / 2).translate(0, 0, (z0 + z1) / 2),
      new THREE.MeshBasicMaterial({ color: colour, side: THREE.DoubleSide, transparent: true, opacity: 0.12, depthWrite: false }),
    );
    group.add(fill);
  }
  for (const part of group.children) part.renderOrder = 5;
  return group;
}
