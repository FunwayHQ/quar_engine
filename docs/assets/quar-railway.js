/**
 * The toy railway of the railway demo (railway-demo.html): a wooden set for
 * a play table or the floor, drawn with Three.js, which the page hands in
 * (nothing here imports three).
 *
 * Two loops of beech track that never meet, each with a train of its own.
 * On the outer loop an engine with its tender and two carriages, which
 * stops at the station on every round; on the inner one a small tank engine
 * with two wagons, round the water tower. A tunnel through a hill, a level
 * crossing whose barriers come down as the outer train comes, a signal at
 * the end of the platform, a few houses and trees. An original design:
 * lacquered wood in a palette of its own, with brass, and oiled beech.
 *
 * Built in metres, at the size of a set for a play table; the root's origin
 * is the middle of the set on the surface it stands on, +y up and +z its
 * front. Static parts are merged by material, and the wheels, the rods and
 * the steam are drawn instanced, so that the whole set is a few dozen draw
 * calls.
 */

import { pictureTexture } from './quar-shared.js?v=bdd4c19e25';

// ------------------------------------------------------------------ sizes and colours

/** The track: 40 mm wide and 12 mm high, its two grooves 6 mm wide, 3 mm deep and 25 mm apart. */
export const TRACK = { width: 0.04, height: 0.012, gauge: 0.025, groove: 0.006, depth: 0.003 };

/**
 * On the engine, before it has measured distances: how far away the set is
 * taken to be when it is placed, in metres. It is then drawn as large as a
 * set of its real size would look from there.
 */
export const VIEW_DISTANCE = 1.6;

/** The palette (sRGB). */
const COLOUR = {
  beech: 0xe2c39a,
  bark: 0x86593a,
  navy: 0x1e2b4a,
  vermilion: 0xc2412e,
  cream: 0xf0e6cf,
  graphite: 0x2a2d33,
  slate: 0x56606c,
  roof: 0x5d636c,
  sage: 0x93a98a,
  moss: 0x6f8c69,
  pine: 0x355e4c,
  hillLow: 0x6a8a66,
  hillTop: 0xb7c9a3,
  tunnel: 0x34402f,
  mustard: 0xd8a23c,
  terracotta: 0xbf6a4a,
  teal: 0x2f7d84,
  stone: 0xd9d1c0,
  road: 0x7a7672,
  brass: 0xd8b15c,
  steel: 0xc4c8cf,
  window: 0xffc66e,
  lamp: 0xffe4ad,
  red: 0xff3a24,
  redDark: 0x5a1610,
};

/**
 * The outer loop: two straights 36 cm long and two half circles 19 cm in
 * radius, run anticlockwise as seen from above with the front below: along
 * the front to the right, round the right end, back along the station, and
 * round the left end through the tunnel.
 */
const OUTER = { start: [-0.18, 0.19], heading: 0, moves: [['line', 0.36], ['arc', 0.19, Math.PI, 1], ['line', 0.36], ['arc', 0.19, Math.PI, 1]] };
/** The inner loop: a circle 9 cm in radius round the water tower, run the other way. */
const INNER = { start: [0.17, 0.105], heading: Math.PI, moves: [['arc', 0.09, 2 * Math.PI, -1]] };
/** Where the outer train's engine stops at the station, its front this far along the outer loop (the end of the back straight). */
const STATION_STOP = 0.36 + 0.19 * Math.PI + 0.35;
/** Where the road crosses the outer loop: this far along it (on the front straight). */
const CROSSING_AT = 0.09;
/** The stretch of the outer loop that runs through the tunnel. */
const TUNNEL = [0.36 * 2 + 0.19 * Math.PI + 0.19 * ((40 * Math.PI) / 180), 0.36 * 2 + 0.19 * Math.PI + 0.19 * ((140 * Math.PI) / 180)];
/** How many layers the hill is stacked from. */
const HILL_LAYERS = 6;
/** The space between two cars of a train. */
const COUPLING = 0.006;
/** The station's platform, along the back straight between the two loops. */
const PLATFORM = { from: -0.03, to: 0.17, z: -0.146, depth: 0.038, height: 0.022 };

// ------------------------------------------------------------------ the loops

/**
 * A closed loop of track in the set's floor plan: straights and arcs, one
 * after the other, measured along its middle. A heading is an angle in the
 * plan from +x towards +z; the left of the way along is (sin, -cos).
 */
class Loop {
  constructor({ start, heading, moves }) {
    this.segments = [];
    let [x, z] = start;
    let theta = heading;
    let s = 0;
    for (const move of moves) {
      if (move[0] === 'line') {
        const length = move[1];
        this.segments.push({ kind: 'line', s, length, x, z, theta });
        x += Math.cos(theta) * length;
        z += Math.sin(theta) * length;
        s += length;
      } else {
        // `turn` 1 to the left, -1 to the right; the heading falls as the
        // loop turns left.
        const [, radius, sweep, turn] = move;
        const cx = x + turn * radius * Math.sin(theta);
        const cz = z - turn * radius * Math.cos(theta);
        const length = radius * sweep;
        this.segments.push({ kind: 'arc', s, length, cx, cz, radius, theta, turn, sweep });
        theta -= turn * sweep;
        x = cx - turn * radius * Math.sin(theta);
        z = cz + turn * radius * Math.cos(theta);
        s += length;
      }
    }
    this.length = s;
  }

  /** The segment `s` along the loop lies in, and how far into it. */
  segmentAt(s) {
    const wrapped = ((s % this.length) + this.length) % this.length;
    let lo = 0;
    let hi = this.segments.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.segments[mid].s <= wrapped) lo = mid;
      else hi = mid - 1;
    }
    const segment = this.segments[lo];
    return { segment, into: wrapped - segment.s };
  }

  /** Where the loop is `s` along it: `{ x, z, theta }`, into `out` if given. */
  at(s, out = {}) {
    const { segment, into } = this.segmentAt(s);
    if (segment.kind === 'line') {
      out.x = segment.x + Math.cos(segment.theta) * into;
      out.z = segment.z + Math.sin(segment.theta) * into;
      out.theta = segment.theta;
    } else {
      const theta = segment.theta - (segment.turn * into) / segment.radius;
      out.x = segment.cx - segment.turn * segment.radius * Math.sin(theta);
      out.z = segment.cz + segment.turn * segment.radius * Math.cos(theta);
      out.theta = theta;
    }
    return out;
  }

  /** How far the point (x, z) of the plan is from the middle of the track. */
  distanceFrom(x, z) {
    let best = Infinity;
    for (const segment of this.segments) {
      if (segment.kind === 'line') {
        const tx = Math.cos(segment.theta);
        const tz = Math.sin(segment.theta);
        const along = Math.min(segment.length, Math.max(0, (x - segment.x) * tx + (z - segment.z) * tz));
        best = Math.min(best, Math.hypot(x - segment.x - tx * along, z - segment.z - tz * along));
      } else {
        const dx = x - segment.cx;
        const dz = z - segment.cz;
        const theta = Math.atan2(-segment.turn * dx, segment.turn * dz);
        let turned = segment.turn * (segment.theta - theta);
        turned = ((turned % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        if (turned <= segment.sweep + 1e-9) best = Math.min(best, Math.abs(Math.hypot(dx, dz) - segment.radius));
        else {
          const first = this.at(segment.s);
          const last = this.at(segment.s + segment.length - 1e-9);
          best = Math.min(best, Math.hypot(x - first.x, z - first.z), Math.hypot(x - last.x, z - last.z));
        }
      }
    }
    return best;
  }

  /**
   * Places along the stretch from `from` to `to` (which must lie in one
   * segment) close enough together that the track turns by no more than
   * `turn` radians between two of them, with `ends` (metres) set in from
   * each end as well.
   */
  stations(from, to, turn = 0.055, ends = 0) {
    const { segment } = this.segmentAt((from + to) / 2);
    const step = segment.kind === 'arc' ? turn * segment.radius : Infinity;
    const count = Math.max(1, Math.ceil((to - from - 2 * ends) / step));
    const places = [from];
    if (ends > 0) places.push(from + ends);
    for (let i = 1; i < count; i += 1) places.push(from + ends + ((to - from - 2 * ends) * i) / count);
    if (ends > 0) places.push(to - ends);
    places.push(to);
    return places;
  }

  /** Where the pieces of track join: every 12 cm along a straight, every eighth of a circle round a curve. */
  joints() {
    const joints = [];
    for (const segment of this.segments) {
      const piece = segment.kind === 'line' ? 0.12 : (Math.PI / 4) * segment.radius;
      const count = Math.max(1, Math.round(segment.length / piece));
      for (let i = 0; i < count; i += 1) joints.push(segment.s + (segment.length * i) / count);
    }
    return joints;
  }
}

// ------------------------------------------------------------------ building

/**
 * Geometry gathered for one draw call: shapes added with a colour each
 * (written into the vertices) and a place, or built vertex by vertex.
 */
class Parts {
  constructor(THREE) {
    this.THREE = THREE;
    this.position = [];
    this.normal = [];
    this.colour = [];
    this.uv = [];
    this.index = [];
    this.count = 0;
  }

  /**
   * Add `geometry` (which is let go afterwards), every vertex of it
   * `colour`, moved by `matrix`; `uvScale` stretches its texture coordinates.
   */
  add(geometry, colour, matrix = null, uvScale = null) {
    const { THREE } = this;
    const m = matrix || new THREE.Matrix4();
    const turn = new THREE.Matrix3().getNormalMatrix(m);
    const c = new THREE.Color(colour);
    const p = geometry.attributes.position;
    const n = geometry.attributes.normal;
    const t = geometry.attributes.uv;
    const v = new THREE.Vector3();
    const base = this.count;
    for (let i = 0; i < p.count; i += 1) {
      v.fromBufferAttribute(p, i).applyMatrix4(m);
      this.position.push(v.x, v.y, v.z);
      v.fromBufferAttribute(n, i).applyMatrix3(turn).normalize();
      this.normal.push(v.x, v.y, v.z);
      this.colour.push(c.r, c.g, c.b);
      const u = t ? t.getX(i) : 0;
      const w = t ? t.getY(i) : 0;
      this.uv.push(uvScale ? u * uvScale[0] : u, uvScale ? w * uvScale[1] : w);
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
  vertex(x, y, z, nx, ny, nz, c, u = 0, w = 0) {
    this.position.push(x, y, z);
    this.normal.push(nx, ny, nz);
    this.colour.push(c.r, c.g, c.b);
    this.uv.push(u, w);
    this.count += 1;
    return this.count - 1;
  }

  triangle(a, b, c) {
    this.index.push(a, b, c);
  }

  geometry() {
    const { THREE } = this;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colour, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geometry.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.index, 1) : new THREE.Uint16BufferAttribute(this.index, 1));
    geometry.computeBoundingSphere();
    return geometry;
  }

  /** A mesh of it, throwing and taking shadows; null if nothing was added. */
  mesh(material, name) {
    if (!this.count) return null;
    const mesh = new this.THREE.Mesh(this.geometry(), material);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }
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

/** A cylinder along x, `length` long. */
function rodX(THREE, radius, length, segments = 20, radiusEnd = radius) {
  return new THREE.CylinderGeometry(radiusEnd, radius, length, segments, 1).rotateZ(-Math.PI / 2);
}

/** A flat rounded rectangle `w` by `h`, facing +z. */
function plate(THREE, w, h, r) {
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
  return new THREE.ShapeGeometry(shape, 3);
}

/**
 * A profile swept along a loop: `section(s)` gives the cross-section at
 * `s`, as points [u, v] (u to the left of the way along, v up from the
 * surface); `colourOf(k, s)` the colour of its strip from point k to k + 1.
 * Each strip's normal is its own (a sharp edge), or with `smooth` shared
 * with its neighbours' (a rounded surface). The texture runs along the way
 * (one repeat in `along` metres) and across it (one in `across`), shifted
 * by `shift`.
 */
function sweep(THREE, parts, loop, stations, section, colourOf, { smooth = false, along = 0.25, across = 0.0625, shift = [0, 0] } = {}) {
  let previous = null;
  const where = {};
  for (const s of stations) {
    loop.at(s, where);
    const lx = Math.sin(where.theta);
    const lz = -Math.cos(where.theta);
    const points = section(s);
    const strips = points.length - 1;
    const normals = [];
    const lengths = [0];
    for (let k = 0; k < strips; k += 1) {
      const du = points[k + 1][0] - points[k][0];
      const dv = points[k + 1][1] - points[k][1];
      const length = Math.hypot(du, dv) || 1;
      normals.push([-dv / length, du / length]);
      lengths.push(lengths[k] + length);
    }
    const ring = [];
    for (let k = 0; k < strips; k += 1) {
      const colour = colourOf(k, s);
      const ends = [k, k + 1].map((j) => {
        let [nu, nv] = normals[k];
        if (smooth) {
          const other = j === k ? k - 1 : k + 1;
          if (other >= 0 && other < strips) {
            nu += normals[other][0];
            nv += normals[other][1];
            const length = Math.hypot(nu, nv) || 1;
            nu /= length;
            nv /= length;
          }
        }
        const [u, v] = points[j];
        return parts.vertex(where.x + u * lx, v, where.z + u * lz, nu * lx, nv, nu * lz, colour, s / along + shift[0], lengths[j] / across + shift[1]);
      });
      ring.push(ends);
    }
    if (previous) {
      for (let k = 0; k < strips; k += 1) {
        const [a0, b0] = previous[k];
        const [a1, b1] = ring[k];
        parts.triangle(a0, a1, b1);
        parts.triangle(a0, b1, b0);
      }
    }
    previous = ring;
  }
}

/** The cross-section as a flat face at `s` of the loop, facing along it (`facing` 1) or back (-1). */
function cap(THREE, parts, loop, s, points, colour, facing, across = 0.0625) {
  const where = loop.at(s);
  const lx = Math.sin(where.theta);
  const lz = -Math.cos(where.theta);
  const nx = Math.cos(where.theta) * facing;
  const nz = Math.sin(where.theta) * facing;
  const c = new THREE.Color(colour);
  const shape = points.map(([u, v]) => new THREE.Vector2(u, v));
  const triangles = THREE.ShapeUtils.triangulateShape(shape, []);
  const first = parts.count;
  for (const [u, v] of points) parts.vertex(where.x + u * lx, v, where.z + u * lz, nx, 0, nz, c, u / across, v / across);
  const p = parts.position;
  for (const [a, b, d] of triangles) {
    // The way round that faces the way asked for.
    const [ia, ib, id] = [first + a, first + b, first + d];
    const e1 = [p[ib * 3] - p[ia * 3], p[ib * 3 + 1] - p[ia * 3 + 1], p[ib * 3 + 2] - p[ia * 3 + 2]];
    const e2 = [p[id * 3] - p[ia * 3], p[id * 3 + 1] - p[ia * 3 + 1], p[id * 3 + 2] - p[ia * 3 + 2]];
    const cx = e1[1] * e2[2] - e1[2] * e2[1];
    const cz = e1[0] * e2[1] - e1[1] * e2[0];
    if (cx * nx + cz * nz >= 0) parts.triangle(ia, ib, id);
    else parts.triangle(ia, id, ib);
  }
}

/** The grain of oiled beech, drawn once: fine lines along the wood, a few flecks. */
function grainTexture(THREE) {
  if (typeof document === 'undefined') return null;
  const [width, height] = [512, 128];
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, width, height);
  let seed = 11;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  // Broad bands of lighter and darker wood.
  for (let i = 0; i < 9; i += 1) {
    const y = random() * height;
    const band = 6 + random() * 18;
    g.fillStyle = `rgba(150, 96, 44, ${0.03 + random() * 0.05})`;
    for (const shift of [-height, 0, height]) g.fillRect(0, y + shift - band / 2, width, band);
  }
  // The grain: fine lines, wavy, repeating across the canvas both ways.
  for (let i = 0; i < 90; i += 1) {
    const y0 = random() * height;
    const alpha = 0.05 + random() * 0.13;
    const lineWidth = 0.5 + random() * 1.4;
    const wave = 0.6 + random() * 2.6;
    const cycles = 1 + Math.floor(random() * 3);
    const phase = random() * Math.PI * 2;
    g.strokeStyle = `rgba(118, 70, 28, ${alpha})`;
    g.lineWidth = lineWidth;
    for (const shift of [-height, 0, height]) {
      g.beginPath();
      for (let x = 0; x <= width; x += 8) {
        const y = y0 + shift + wave * Math.sin(phase + (2 * Math.PI * cycles * x) / width);
        if (x === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
    }
  }
  // Flecks: beech's short rays.
  for (let i = 0; i < 260; i += 1) {
    g.fillStyle = `rgba(110, 62, 24, ${0.08 + random() * 0.14})`;
    g.fillRect(random() * width, random() * height, 2 + random() * 5, 0.8 + random() * 0.8);
  }
  const texture = pictureTexture(THREE, canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** The materials the set is drawn with: few, so that it is few draw calls. */
function makeMaterials(THREE) {
  const grain = grainTexture(THREE);
  return {
    // Lacquered wood, glossy: the trains.
    gloss: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.1 }),
    // Lacquered wood, satin: the buildings, the hill, the trees.
    satin: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.62, clearcoat: 0.4, clearcoatRoughness: 0.35 }),
    // Oiled beech, with its grain.
    wood: new THREE.MeshStandardMaterial({ vertexColors: true, map: grain, roughness: 0.6 }),
    // Polished brass, and the other metal fittings.
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 1, roughness: 0.3 }),
    // Lit windows and lamps: their own light, whatever lights the rest.
    glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
    // The coupling rods.
    steel: new THREE.MeshStandardMaterial({ color: COLOUR.steel, metalness: 1, roughness: 0.26 }),
  };
}

// ------------------------------------------------------------------ the track and the ground

/** The track's cross-section, and which of its strips are the grooves. */
function trackSection() {
  const w = TRACK.width / 2;
  const h = TRACK.height;
  const g = TRACK.gauge / 2;
  const half = TRACK.groove / 2;
  const d = TRACK.depth;
  const b = 0.0018; // the top edges, rounded
  const k = b * (1 - Math.SQRT1_2);
  const points = [
    [-w, 0], [-w, h - b], [-w + k, h - k], [-w + b, h],
    [-g - half, h], [-g - half, h - d], [-g + half, h - d], [-g + half, h],
    [g - half, h], [g - half, h - d], [g + half, h - d], [g + half, h],
    [w - b, h], [w - k, h - k], [w, h - b], [w, 0],
  ];
  const groove = (strip) => (strip >= 4 && strip <= 6) || (strip >= 8 && strip <= 10);
  return { points, groove };
}

/** Every piece of a loop's track: beech, routed, a fine line where two pieces meet. */
function layTrack(THREE, parts, loop, seed) {
  const { points, groove } = trackSection();
  const beech = new THREE.Color(COLOUR.beech);
  const routed = new THREE.Color(COLOUR.beech).multiplyScalar(0.8);
  const joints = loop.joints();
  const seam = 0.0007;
  for (let i = 0; i < joints.length; i += 1) {
    const from = joints[i];
    const to = i + 1 < joints.length ? joints[i + 1] : loop.length;
    const stations = loop.stations(from, to, 0.055, seam);
    const edge = (s) => (s - from < seam / 2 || to - s < seam / 2 ? 0.55 : 1);
    // Each piece cut from another part of the plank.
    const shift = [((i * 0.61 + seed) % 1) * 3, ((i * 0.37 + seed * 0.5) % 1) * 2];
    const tone = 0.95 + 0.07 * ((i * 0.754877 + seed * 1.3) % 1);
    sweep(THREE, parts, loop, stations, () => points, (strip, s) => (groove(strip) ? routed : beech).clone().multiplyScalar(edge(s) * tone), { shift });
  }
}

/** The hill the outer loop runs through, from `from` to `to` along it: its sides and, at each end, the face round the tunnel's mouth. */
function buildHill(THREE, satin, wood, loop, from, to) {
  // The tunnel: walls 5.5 cm high and a round top, 6 cm across.
  const arch = 0.03;
  const walls = 0.055;
  const archPoints = [[arch, 0], [arch, walls]];
  for (let i = 1; i < 12; i += 1) {
    const a = (Math.PI * i) / 12;
    archPoints.push([arch * Math.cos(a), walls + arch * Math.sin(a)]);
  }
  archPoints.push([-arch, walls], [-arch, 0]);
  // The hill: layers of wood stacked like the lines of a map, each a
  // little narrower than the one under it and a lighter green; higher and
  // wider in the middle than at the mouths. Every section has the same
  // points, so that the layers run on from one to the next.
  const layers = HILL_LAYERS;
  const bevel = 0.0022;
  const round = bevel * (1 - Math.SQRT1_2);
  const mound = (s) => {
    const f = Math.sin((Math.PI * (s - from)) / (to - from));
    const top = 0.12 + 0.03 * Math.pow(f, 0.8);
    const foot = 0.082 + 0.012 * f;
    const rise = top / layers;
    const half = (k) => foot * Math.pow(1 - (k + 0.5) / layers, 0.62);
    const right = [[-foot, 0]];
    for (let k = 0; k < layers; k += 1) {
      const w = k ? half(k) : foot;
      const y = rise * (k + 1);
      if (k) right.push([-w, rise * k]);
      right.push([-w, y - bevel], [-w + round, y - round], [-w + bevel, y]);
    }
    return right.concat(right.slice().reverse().map(([u, v]) => [-u, v]));
  };
  // Which layer each strip of a section up the near side belongs to: the
  // step on top of the layer below, then its own side and rounded edge.
  const layerOf = [0, 0, 0];
  for (let k = 1; k < layers; k += 1) layerOf.push(k - 1, k, k, k);
  const shades = Array.from({ length: layers }, (_, k) => new THREE.Color(COLOUR.hillLow).lerp(new THREE.Color(COLOUR.hillTop), k / (layers - 1)));
  const strips = layerOf.length;
  const stations = loop.stations(from, to, 0.04);
  sweep(THREE, satin, loop, stations, mound, (k) => {
    // The top step is the top layer's; down the far side the layers again.
    const layer = k < strips ? layerOf[k] : k === strips ? layers - 1 : layerOf[2 * strips - k];
    return shades[layer];
  });
  // Inside the tunnel, dark.
  const inside = new THREE.Color(COLOUR.tunnel);
  sweep(THREE, satin, loop, stations, () => archPoints, () => inside, { smooth: true });
  // The faces at the mouths: beech, cut round the arch.
  for (const [s, facing] of [[from, -1], [to, 1]]) {
    const outline = mound(s).concat(archPoints);
    cap(THREE, wood, loop, s, outline, COLOUR.beech, facing);
  }
  return { arch, walls, mound };
}

/** A stone arch round each mouth of the tunnel, standing proud of its face. */
function archFrames(THREE, satin, loop, from, to, arch, walls) {
  const band = 0.0065;
  const shape = new THREE.Shape();
  shape.moveTo(arch + band, 0);
  shape.lineTo(arch + band, walls);
  shape.absarc(0, walls, arch + band, 0, Math.PI, false);
  shape.lineTo(-arch - band, 0);
  shape.lineTo(-arch, 0);
  shape.lineTo(-arch, walls);
  shape.absarc(0, walls, arch, Math.PI, 0, true);
  shape.lineTo(arch, 0);
  shape.lineTo(arch + band, 0);
  for (const [s, facing] of [[from, -1], [to, 1]]) {
    const where = loop.at(s);
    const lx = Math.sin(where.theta);
    const lz = -Math.cos(where.theta);
    const tx = Math.cos(where.theta) * facing;
    const tz = Math.sin(where.theta) * facing;
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.003, bevelEnabled: true, bevelThickness: 0.0008, bevelSize: 0.0007, bevelSegments: 2, curveSegments: 18 });
    // Shape x along the left, y up, its depth out of the face.
    const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(lx, 0, lz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(tx, 0, tz));
    m.setPosition(where.x - tx * 0.001, 0, where.z - tz * 0.001);
    satin.add(geometry, COLOUR.stone, m);
  }
}

/** A fir: three tiers, turned. `at` [x, y, z]. */
function fir(THREE, satin, wood, at, size = 1, colour = COLOUR.pine) {
  const [x, y, z] = at;
  wood.add(new THREE.CylinderGeometry(0.0032 * size, 0.0036 * size, 0.014 * size, 10), COLOUR.beech, place(THREE, x, y + 0.007 * size, z), [0.2, 0.2]);
  const profile = [];
  const tiers = [[0.019, 0.010, 0.0], [0.0145, 0.026, 0.0075], [0.010, 0.040, 0.0052]];
  profile.push(new THREE.Vector2(0.0001, 0.010 * size));
  for (const [radius, base, inner] of tiers) {
    if (inner) profile.push(new THREE.Vector2(inner * size, base * size));
    profile.push(new THREE.Vector2(radius * size, base * size));
    profile.push(new THREE.Vector2(radius * size * 0.93, (base + 0.002) * size));
  }
  profile.push(new THREE.Vector2(0.0001, 0.064 * size));
  satin.add(new THREE.LatheGeometry(profile, 18), colour, place(THREE, x, y, z));
}

/** A round tree on a stem. */
function roundTree(THREE, satin, wood, at, size = 1, colour = COLOUR.sage) {
  const [x, y, z] = at;
  wood.add(new THREE.CylinderGeometry(0.0028 * size, 0.0033 * size, 0.024 * size, 10), COLOUR.beech, place(THREE, x, y + 0.012 * size, z), [0.25, 0.25]);
  satin.add(new THREE.SphereGeometry(0.019 * size, 20, 14), colour, place(THREE, x, y + 0.038 * size, z, 0, 0, 0, 1, 1.18, 1));
}

/** A house: walls, a pitched roof, a door, lit windows and a chimney. */
function house(THREE, parts, at, turn, { w, d, h, walls, roof }) {
  const [x, z] = at;
  const { satin, glow } = parts;
  const base = new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn), new THREE.Vector3(1, 1, 1));
  const local = (m) => base.clone().multiply(m);
  satin.add(roundedBox(THREE, w, h, d, 0.0018), walls, local(place(THREE, 0, h / 2, 0)));
  // The roof: a prism along the house's depth, overhanging.
  const rise = w * 0.42;
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2 - 0.004, 0);
  shape.lineTo(0, rise);
  shape.lineTo(w / 2 + 0.004, 0);
  shape.lineTo(-w / 2 - 0.004, 0);
  const prism = new THREE.ExtrudeGeometry(shape, { depth: d + 0.008, bevelEnabled: true, bevelThickness: 0.001, bevelSize: 0.001, bevelSegments: 1 });
  satin.add(prism, roof, local(place(THREE, 0, h - 0.0005, -(d + 0.008) / 2)));
  satin.add(roundedBox(THREE, 0.007, 0.016, 0.007, 0.001), roof, local(place(THREE, w * 0.22, h + rise * 0.55, -d * 0.18)));
  // Its front faces +z: a door and two windows; a window on each side.
  satin.add(plate(THREE, 0.008, 0.013, 0.0015), COLOUR.navy, local(place(THREE, 0, 0.0065, d / 2 + 0.0004)));
  for (const side of [-1, 1]) {
    glow.add(plate(THREE, 0.008, 0.0085, 0.0012), COLOUR.window, local(place(THREE, side * w * 0.3, h * 0.62, d / 2 + 0.0004)));
    glow.add(plate(THREE, 0.0085, 0.0085, 0.0012), COLOUR.window, local(place(THREE, side * (w / 2 + 0.0004), h * 0.6, 0, 0, side * Math.PI / 2, 0)));
  }
}

// ------------------------------------------------------------------ the trains

/**
 * A car: its own meshes in a group the train moves, how long it is, and its
 * axles (`x` along it, `r` the wheels' radius, `driving` coupled by rods),
 * the two outermost of which keep it on the track.
 */
class Car {
  constructor(THREE, materials, parts, { length, axles, chimney = null, name }) {
    this.group = new THREE.Group();
    this.group.name = name;
    this.group.matrixAutoUpdate = false;
    for (const [key, material] of [['gloss', materials.gloss], ['metal', materials.metal], ['glow', materials.glow], ['wood', materials.wood]]) {
      const mesh = parts[key] && parts[key].mesh(material, `${name} ${key}`);
      if (mesh) {
        if (key === 'glow') mesh.castShadow = false;
        this.group.add(mesh);
      }
    }
    this.length = length;
    this.axles = axles;
    this.chimney = chimney;
    this.reach = Math.max(...axles.map((axle) => Math.abs(axle.x)));
  }
}

/** The parts a car is made of, by material. */
function carParts(THREE) {
  return { gloss: new Parts(THREE), metal: new Parts(THREE), glow: new Parts(THREE), wood: new Parts(THREE) };
}

/** Buffers at the car's ends (`ends`: +1 the front, -1 the back), at `x` from the middle. */
function buffers(THREE, metal, x, ends, height = 0.0135) {
  for (const end of ends) {
    for (const side of [-1, 1]) {
      metal.add(rodX(THREE, 0.0021, 0.006, 12), COLOUR.brass, place(THREE, end * (x + 0.003), height, side * 0.012));
      metal.add(rodX(THREE, 0.0036, 0.0012, 16), COLOUR.brass, place(THREE, end * (x + 0.0064), height, side * 0.012));
    }
  }
}

/** A chimney turned from wood, lacquered, with a brass rim: `height` tall from its foot at (x, y). */
function chimney(THREE, p, x, y, height, radius) {
  const profile = [
    [radius * 1.5, 0], [radius * 1.25, height * 0.12], [radius, height * 0.25], [radius, height * 0.8],
    [radius * 1.28, height * 0.95], [radius * 1.28, height], [radius * 0.85, height], [radius * 0.85, height * 0.75],
  ].map(([r, h]) => new THREE.Vector2(r, h));
  p.gloss.add(new THREE.LatheGeometry(profile, 22), COLOUR.graphite, place(THREE, x, y, 0));
  p.metal.add(new THREE.TorusGeometry(radius * 1.28, 0.0007, 8, 24).rotateX(Math.PI / 2), COLOUR.brass, place(THREE, x, y + height, 0));
}

/** A brass dome on a boiler. */
function dome(THREE, metal, x, y, radius, height) {
  const profile = [];
  for (let i = 0; i <= 10; i += 1) {
    const a = (Math.PI / 2) * (i / 10);
    profile.push(new THREE.Vector2(radius * Math.cos(a) + (i === 0 ? radius * 0.25 : 0), height * Math.sin(a)));
  }
  metal.add(new THREE.LatheGeometry(profile, 22), COLOUR.brass, place(THREE, x, y, 0));
}

/** Lit windows on both sides of a car, at `xs` along it. */
function sideWindows(THREE, glow, xs, y, halfWidth, w, h, colour = COLOUR.window) {
  for (const x of xs) {
    for (const side of [-1, 1]) {
      glow.add(plate(THREE, w, h, Math.min(w, h) * 0.22), colour, place(THREE, x, y, side * (halfWidth + 0.0003), 0, side > 0 ? 0 : Math.PI, 0));
    }
  }
}

/** The outer train's engine: navy, its frames vermilion, three coupled wheels a side. */
function expressEngine(THREE, materials) {
  const p = carParts(THREE);
  const { gloss, metal, glow } = p;
  gloss.add(roundedBox(THREE, 0.092, 0.005, 0.038, 0.0015), COLOUR.vermilion, place(THREE, 0, 0.015, 0));
  gloss.add(roundedBox(THREE, 0.084, 0.007, 0.016, 0.001), COLOUR.graphite, place(THREE, 0, 0.0095, 0));
  // The boiler, its smokebox and its brass bands.
  gloss.add(rodX(THREE, 0.0135, 0.046, 30), COLOUR.navy, place(THREE, 0.015, 0.031, 0));
  gloss.add(rodX(THREE, 0.0142, 0.012, 30), COLOUR.graphite, place(THREE, 0.036, 0.031, 0));
  for (const x of [0.002, 0.0175]) metal.add(new THREE.TorusGeometry(0.0137, 0.0007, 8, 32).rotateY(Math.PI / 2), COLOUR.brass, place(THREE, x, 0.031, 0));
  metal.add(new THREE.TorusGeometry(0.0134, 0.0009, 8, 32).rotateY(Math.PI / 2), COLOUR.brass, place(THREE, 0.0422, 0.031, 0));
  metal.add(new THREE.SphereGeometry(0.0013, 10, 8), COLOUR.brass, place(THREE, 0.0428, 0.031, 0));
  chimney(THREE, p, 0.0345, 0.0425, 0.0205, 0.0046);
  dome(THREE, metal, 0.012, 0.043, 0.0066, 0.0088);
  metal.add(new THREE.CylinderGeometry(0.0018, 0.0022, 0.007, 12), COLOUR.brass, place(THREE, -0.003, 0.0465, 0));
  // Handrails along the boiler.
  for (const side of [-1, 1]) metal.add(rodX(THREE, 0.00055, 0.038, 6), COLOUR.brass, place(THREE, 0.015, 0.036, side * 0.0146));
  // The cab, its roof, its windows (the fire lights it from inside).
  gloss.add(roundedBox(THREE, 0.034, 0.035, 0.038, 0.0018), COLOUR.navy, place(THREE, -0.029, 0.035, 0));
  gloss.add(roundedBox(THREE, 0.041, 0.0038, 0.044, 0.0015), COLOUR.graphite, place(THREE, -0.0295, 0.0538, 0));
  sideWindows(THREE, glow, [-0.027], 0.042, 0.019, 0.0125, 0.0105);
  for (const side of [-1, 1]) {
    glow.add(new THREE.CircleGeometry(0.0034, 18), COLOUR.window, place(THREE, -0.0118, 0.0455, side * 0.0115, 0, Math.PI / 2, 0));
    metal.add(new THREE.TorusGeometry(0.0036, 0.0006, 6, 20), COLOUR.brass, place(THREE, -0.0117, 0.0455, side * 0.0115, 0, Math.PI / 2, 0));
  }
  // A cream line round the cab.
  gloss.add(roundedBox(THREE, 0.0345, 0.0014, 0.0384, 0.0006), COLOUR.cream, place(THREE, -0.029, 0.0335, 0));
  // The headlamp.
  metal.add(rodX(THREE, 0.0031, 0.0045, 16), COLOUR.brass, place(THREE, 0.0425, 0.0478, 0));
  glow.add(new THREE.CircleGeometry(0.0024, 16), COLOUR.lamp, place(THREE, 0.0449, 0.0478, 0, 0, Math.PI / 2, 0));
  buffers(THREE, metal, 0.046, [1]);
  return new Car(THREE, materials, p, {
    name: 'engine',
    length: 0.1,
    axles: [-0.026, 0, 0.026].map((x) => ({ x, r: 0.0095, driving: true })),
    chimney: [0.0345, 0.0425 + 0.0205],
  });
}

/** The engine's tender, with its coal. */
function tender(THREE, materials) {
  const p = carParts(THREE);
  const { gloss, metal } = p;
  gloss.add(roundedBox(THREE, 0.05, 0.005, 0.038, 0.0015), COLOUR.vermilion, place(THREE, 0, 0.015, 0));
  gloss.add(roundedBox(THREE, 0.042, 0.007, 0.016, 0.001), COLOUR.graphite, place(THREE, 0, 0.0095, 0));
  gloss.add(roundedBox(THREE, 0.047, 0.022, 0.036, 0.002), COLOUR.navy, place(THREE, 0, 0.0285, 0));
  gloss.add(roundedBox(THREE, 0.0475, 0.0014, 0.0364, 0.0006), COLOUR.cream, place(THREE, 0, 0.0295, 0));
  metal.add(roundedBox(THREE, 0.048, 0.0014, 0.037, 0.0006), COLOUR.brass, place(THREE, 0, 0.0395, 0));
  gloss.add(new THREE.SphereGeometry(1, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), COLOUR.graphite, place(THREE, 0.002, 0.039, 0, 0, 0, 0, 0.019, 0.0075, 0.015));
  buffers(THREE, metal, 0.025, [-1]);
  return new Car(THREE, materials, p, { name: 'tender', length: 0.05, axles: [-0.015, 0.015].map((x) => ({ x, r: 0.0078 })) });
}

/** A carriage: navy below and cream above, lined in brass, its windows lit. `last` has a red lamp at its back. */
function carriage(THREE, materials, last = false) {
  const p = carParts(THREE);
  const { gloss, metal, glow } = p;
  gloss.add(roundedBox(THREE, 0.084, 0.004, 0.026, 0.001), COLOUR.graphite, place(THREE, 0, 0.0125, 0));
  gloss.add(roundedBox(THREE, 0.088, 0.0195, 0.036, 0.0022), COLOUR.navy, place(THREE, 0, 0.0242, 0));
  gloss.add(roundedBox(THREE, 0.088, 0.0185, 0.036, 0.0022), COLOUR.cream, place(THREE, 0, 0.0422, 0));
  metal.add(roundedBox(THREE, 0.0884, 0.0012, 0.0366, 0.0005), COLOUR.brass, place(THREE, 0, 0.0337, 0));
  sideWindows(THREE, glow, [-0.0285, -0.0095, 0.0095, 0.0285], 0.0428, 0.018, 0.0122, 0.0102);
  // The roof: a curved slab, overhanging the sides and ends.
  const shape = new THREE.Shape();
  const half = 0.0205;
  const rise = 0.0052;
  shape.moveTo(-half, 0);
  for (let i = 0; i <= 12; i += 1) {
    const u = -half + (2 * half * i) / 12;
    shape.lineTo(u, 0.0018 + rise * (1 - (u / half) ** 2));
  }
  shape.lineTo(half, 0);
  shape.lineTo(-half, 0);
  const roof = new THREE.ExtrudeGeometry(shape, { depth: 0.091, bevelEnabled: true, bevelThickness: 0.0008, bevelSize: 0.0006, bevelSegments: 2 });
  gloss.add(roof, COLOUR.roof, place(THREE, -0.0455, 0.0512, 0, 0, Math.PI / 2, 0));
  for (const x of [-0.022, 0, 0.022]) gloss.add(new THREE.CylinderGeometry(0.0022, 0.0024, 0.003, 12), COLOUR.graphite, place(THREE, x, 0.0585, 0));
  buffers(THREE, metal, 0.044, [1, -1]);
  if (last) {
    metal.add(rodX(THREE, 0.0026, 0.003, 14), COLOUR.brass, place(THREE, -0.0455, 0.022, 0.009));
    glow.add(new THREE.CircleGeometry(0.0019, 14), COLOUR.red, place(THREE, -0.0471, 0.022, 0.009, 0, -Math.PI / 2, 0));
  }
  return new Car(THREE, materials, p, { name: last ? 'last carriage' : 'carriage', length: 0.094, axles: [-0.031, 0.031].map((x) => ({ x, r: 0.0078 })) });
}

/** The inner train's engine: a small tank engine, vermilion, two coupled wheels a side. */
function tankEngine(THREE, materials) {
  const p = carParts(THREE);
  const { gloss, metal, glow } = p;
  gloss.add(roundedBox(THREE, 0.068, 0.0045, 0.034, 0.0014), COLOUR.graphite, place(THREE, 0, 0.0128, 0));
  gloss.add(roundedBox(THREE, 0.004, 0.0065, 0.034, 0.001), COLOUR.vermilion, place(THREE, 0.0355, 0.0125, 0));
  gloss.add(roundedBox(THREE, 0.004, 0.0065, 0.034, 0.001), COLOUR.vermilion, place(THREE, -0.0355, 0.0125, 0));
  // The boiler and the tanks either side of it.
  gloss.add(rodX(THREE, 0.0105, 0.038, 28), COLOUR.vermilion, place(THREE, 0.011, 0.032, 0));
  gloss.add(rodX(THREE, 0.011, 0.009, 28), COLOUR.graphite, place(THREE, 0.0295, 0.032, 0));
  metal.add(new THREE.TorusGeometry(0.0107, 0.0006, 8, 28).rotateY(Math.PI / 2), COLOUR.brass, place(THREE, 0.034, 0.032, 0));
  gloss.add(roundedBox(THREE, 0.032, 0.0175, 0.034, 0.0028), COLOUR.vermilion, place(THREE, 0.008, 0.0235, 0));
  gloss.add(roundedBox(THREE, 0.0322, 0.0013, 0.0342, 0.0005), COLOUR.cream, place(THREE, 0.008, 0.0275, 0));
  chimney(THREE, p, 0.029, 0.041, 0.019, 0.0038);
  dome(THREE, metal, 0.011, 0.0415, 0.0055, 0.0075);
  // The cab.
  gloss.add(roundedBox(THREE, 0.026, 0.031, 0.034, 0.0018), COLOUR.vermilion, place(THREE, -0.021, 0.0305, 0));
  gloss.add(roundedBox(THREE, 0.031, 0.0035, 0.039, 0.0014), COLOUR.graphite, place(THREE, -0.0215, 0.0475, 0));
  gloss.add(roundedBox(THREE, 0.0262, 0.0013, 0.0342, 0.0005), COLOUR.cream, place(THREE, -0.021, 0.0275, 0));
  sideWindows(THREE, glow, [-0.0205], 0.0375, 0.017, 0.0095, 0.008);
  for (const side of [-1, 1]) glow.add(new THREE.CircleGeometry(0.0028, 16), COLOUR.window, place(THREE, -0.0079, 0.04, side * 0.0095, 0, Math.PI / 2, 0));
  metal.add(rodX(THREE, 0.0027, 0.004, 14), COLOUR.brass, place(THREE, 0.0355, 0.0405, 0));
  glow.add(new THREE.CircleGeometry(0.002, 14), COLOUR.lamp, place(THREE, 0.0376, 0.0405, 0, 0, Math.PI / 2, 0));
  buffers(THREE, metal, 0.0375, [1, -1]);
  return new Car(THREE, materials, p, {
    name: 'tank engine',
    length: 0.081,
    axles: [-0.017, 0.017].map((x) => ({ x, r: 0.0088, driving: true })),
    chimney: [0.029, 0.041 + 0.019],
  });
}

/** A flat wagon with three logs, held by vermilion stakes. */
function logWagon(THREE, materials) {
  const p = carParts(THREE);
  const { gloss, metal, wood } = p;
  gloss.add(roundedBox(THREE, 0.052, 0.004, 0.024, 0.001), COLOUR.graphite, place(THREE, 0, 0.0122, 0));
  wood.add(roundedBox(THREE, 0.056, 0.0045, 0.034, 0.0012), COLOUR.beech, place(THREE, 0, 0.0164, 0), [0.25, 0.1]);
  for (const x of [-0.021, 0.021]) for (const side of [-1, 1]) gloss.add(roundedBox(THREE, 0.0025, 0.016, 0.0025, 0.0008), COLOUR.vermilion, place(THREE, x, 0.026, side * 0.0155));
  for (const [z, y] of [[-0.0062, 0.0242], [0.0062, 0.0242], [0, 0.0346]]) {
    wood.add(rodX(THREE, 0.0058, 0.05, 16), COLOUR.bark, place(THREE, 0, y, z), [0.3, 0.2]);
    // The sawn ends, pale, standing a little proud of the bark.
    for (const end of [-1, 1]) wood.add(rodX(THREE, 0.0051, 0.0008, 16), COLOUR.beech, place(THREE, end * 0.0253, y, z), [0.05, 0.05]);
  }
  buffers(THREE, metal, 0.028, [1, -1]);
  return new Car(THREE, materials, p, { name: 'log wagon', length: 0.064, axles: [-0.018, 0.018].map((x) => ({ x, r: 0.0075 })) });
}

/** An open wagon in mustard, carrying three blocks. */
function blockWagon(THREE, materials) {
  const p = carParts(THREE);
  const { gloss, metal } = p;
  gloss.add(roundedBox(THREE, 0.052, 0.004, 0.024, 0.001), COLOUR.graphite, place(THREE, 0, 0.0122, 0));
  gloss.add(roundedBox(THREE, 0.056, 0.004, 0.034, 0.0012), COLOUR.mustard, place(THREE, 0, 0.0162, 0));
  for (const side of [-1, 1]) gloss.add(roundedBox(THREE, 0.056, 0.014, 0.003, 0.001), COLOUR.mustard, place(THREE, 0, 0.0245, side * 0.0155));
  for (const end of [-1, 1]) gloss.add(roundedBox(THREE, 0.003, 0.014, 0.031, 0.001), COLOUR.mustard, place(THREE, end * 0.0265, 0.0245, 0));
  for (const side of [-1, 1]) metal.add(roundedBox(THREE, 0.0562, 0.0011, 0.0034, 0.0004), COLOUR.brass, place(THREE, 0, 0.0312, side * 0.0155));
  gloss.add(roundedBox(THREE, 0.016, 0.016, 0.016, 0.0015), COLOUR.teal, place(THREE, -0.012, 0.0262, 0.002, 0, 0.3, 0));
  gloss.add(roundedBox(THREE, 0.012, 0.012, 0.012, 0.0012), COLOUR.cream, place(THREE, 0.008, 0.0242, -0.004, 0, -0.2, 0));
  gloss.add(new THREE.CylinderGeometry(0.0055, 0.0055, 0.014, 18), COLOUR.navy, place(THREE, 0.009, 0.0238, 0.005, Math.PI / 2, 0, 0.15));
  buffers(THREE, metal, 0.028, [1, -1]);
  return new Car(THREE, materials, p, { name: 'block wagon', length: 0.064, axles: [-0.018, 0.018].map((x) => ({ x, r: 0.0075 })) });
}

/** A wheel one unit in radius and one thick, along z: graphite, a brass hub on each face, and a crank's boss on a driving wheel. */
function wheelGeometry(THREE, driving) {
  const p = new Parts(THREE);
  p.add(new THREE.CylinderGeometry(1, 1, 1, 26, 1).rotateX(Math.PI / 2), COLOUR.graphite);
  p.add(new THREE.CylinderGeometry(0.93, 0.93, 1.06, 26, 1).rotateX(Math.PI / 2), 0x3a3e46);
  p.add(new THREE.CylinderGeometry(0.3, 0.3, 1.2, 14, 1).rotateX(Math.PI / 2), COLOUR.brass);
  if (driving) p.add(new THREE.CylinderGeometry(0.15, 0.15, 1.38, 10, 1).rotateX(Math.PI / 2), COLOUR.brass, place(THREE, CRANK, 0, 0));
  return p.geometry();
}
/** How far from a driving wheel's middle its rod is pinned, in wheel radii. */
const CRANK = 0.55;
/** How thick a wheel is. */
const WHEEL_WIDTH = 0.005;

/**
 * A train on its loop: its cars, coupled in a line behind `head` (where
 * the front of the first is along the loop), and how it runs: up to
 * `cruise` metres a second, stopping at `stop` (along the loop) on every
 * round if given.
 */
class Train {
  constructor(loop, cars, { cruise, stop = null, wait = 3.2 }) {
    this.loop = loop;
    this.cars = cars;
    this.cruise = cruise;
    this.stop = stop;
    this.dwell = wait;
    this.head = 0;
    this.speed = 0;
    this.travelled = 0;
    this.waiting = 0;
    this.departing = false;
    this.length = cars.reduce((sum, car) => sum + car.length, 0) + COUPLING * (cars.length - 1);
    // Where each car's middle is behind the head.
    let behind = 0;
    this.offsets = cars.map((car) => {
      const middle = behind + car.length / 2;
      behind += car.length + COUPLING;
      return middle;
    });
  }

  /** Back to its start: standing at its stop (or at `head`), about to set off. */
  reset(head = this.stop ?? 0, wait = 1.6) {
    this.head = head;
    this.speed = 0;
    this.travelled = 0;
    this.waiting = this.stop !== null ? wait : 0;
    this.departing = false;
  }

  /** How far ahead along the loop its stop is, or Infinity. */
  toStop() {
    if (this.stop === null) return Infinity;
    return (((this.stop - this.head) % this.loop.length) + this.loop.length) % this.loop.length;
  }

  /** On by `dt` seconds: speed up, run, brake for the station or for `running` off. */
  update(dt, running) {
    const ACCELERATION = 0.06;
    const BRAKING = 0.07;
    if (!running) {
      this.speed = Math.max(0, this.speed - BRAKING * dt);
    } else if (this.waiting > 0) {
      this.speed = 0;
      this.waiting -= dt;
      if (this.waiting <= 0) {
        this.waiting = 0;
        this.departing = true;
        // Just past the stop, so that it is a whole round ahead.
        this.head += 1e-5;
      }
    } else {
      let speed = Math.min(this.cruise, this.speed + ACCELERATION * dt);
      const ahead = this.toStop();
      if (ahead < Infinity) {
        // As fast as it can go and still stop there.
        speed = Math.min(speed, Math.sqrt(2 * BRAKING * ahead));
        if (ahead < 0.0004 || speed * dt >= ahead) {
          this.head += ahead;
          this.travelled += ahead;
          this.speed = 0;
          this.waiting = this.dwell;
          this.departing = false;
          return;
        }
      }
      this.speed = speed;
    }
    const step = this.speed * dt;
    this.head += step;
    this.travelled += step;
    if (this.departing && (((this.head - this.stop) % this.loop.length) + this.loop.length) % this.loop.length > this.length + 0.05) this.departing = false;
  }

  /** Where each car is, into its group's matrix: on the track between its outermost axles. */
  place() {
    const front = {};
    const back = {};
    for (let i = 0; i < this.cars.length; i += 1) {
      const car = this.cars[i];
      const middle = this.head - this.offsets[i];
      this.loop.at(middle + car.reach, front);
      this.loop.at(middle - car.reach, back);
      let dx = front.x - back.x;
      let dz = front.z - back.z;
      const length = Math.hypot(dx, dz) || 1;
      dx /= length;
      dz /= length;
      car.group.matrix.set(
        dx, 0, -dz, (front.x + back.x) / 2,
        0, 1, 0, TRACK.height,
        dz, 0, dx, (front.z + back.z) / 2,
        0, 0, 0, 1,
      );
      car.group.matrixWorldNeedsUpdate = true;
    }
  }

  /** How far the farthest of its cars' outer axles is from the middle of the track, in metres. */
  offTrack(THREE) {
    let worst = 0;
    const v = new THREE.Vector3();
    for (const car of this.cars) {
      for (const x of [-car.reach, car.reach]) {
        v.set(x, 0, 0).applyMatrix4(car.group.matrix);
        worst = Math.max(worst, this.loop.distanceFrom(v.x, v.z));
      }
    }
    return worst;
  }
}

// ------------------------------------------------------------------ steam

/**
 * Puffs of steam: one draw call for all of them, each growing as it rises
 * and fading away.
 */
class Steam {
  constructor(THREE, count = 72) {
    this.THREE = THREE;
    const geometry = new THREE.IcosahedronGeometry(1, 2);
    this.fade = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
    this.fade.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('fade', this.fade);
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x8a8782, roughness: 1, transparent: true, opacity: 0.85, depthWrite: false });
    // Each puff as clear as its own `fade` says, and soft at its edges (as
    // clear as the surface is turned from the eye), so that it is a puff and
    // not a ball.
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float fade;\nvarying float vFade;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFade = fade;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vFade;')
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\ndiffuseColor.a *= vFade * smoothstep(0.0, 0.85, abs(dot(normal, normalize(vViewPosition))));');
    };
    material.customProgramCacheKey = () => 'quar-railway-steam';
    this.mesh = new THREE.InstancedMesh(geometry, material, count);
    this.mesh.name = 'steam';
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    this.puffs = Array.from({ length: count }, () => ({ age: 1, life: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, from: 0, to: 0 }));
    this.next = 0;
    this.matrix = new THREE.Matrix4();
    this.update(0);
  }

  /** A new puff at (x, y, z), rising `vy` a second, from `from` to `to` in radius over `life` seconds. */
  puff(x, y, z, { vx = 0, vy = 0.04, vz = 0, from = 0.003, to = 0.011, life = 1.4 } = {}) {
    const puff = this.puffs[this.next];
    this.next = (this.next + 1) % this.puffs.length;
    Object.assign(puff, { age: 0, life, x, y, z, vx, vy, vz, from, to });
  }

  update(dt) {
    let alive = 0;
    for (let i = 0; i < this.puffs.length; i += 1) {
      const puff = this.puffs[i];
      puff.age += dt;
      const share = puff.age / puff.life;
      if (share >= 1) {
        this.matrix.makeScale(0, 0, 0);
        this.fade.array[i] = 0;
      } else {
        alive += 1;
        puff.x += puff.vx * dt;
        puff.y += puff.vy * dt;
        puff.z += puff.vz * dt;
        // Slower as it spreads.
        puff.vy *= Math.exp(-0.9 * dt);
        const radius = puff.from + (puff.to - puff.from) * (1 - (1 - share) ** 2);
        this.matrix.makeScale(radius, radius, radius).setPosition(puff.x, puff.y, puff.z);
        this.fade.array[i] = Math.min(1, share * 10) * (1 - share) ** 1.6;
      }
      this.mesh.setMatrixAt(i, this.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.fade.needsUpdate = true;
    this.alive = alive;
  }

  clear() {
    for (const puff of this.puffs) puff.age = puff.life;
    this.update(0);
  }
}

// ------------------------------------------------------------------ the set

/** How far `value` moves towards `target` at `rate` a second. */
function towards(value, target, rate, dt) {
  const step = rate * dt;
  return Math.abs(target - value) <= step ? target : value + Math.sign(target - value) * step;
}

/** Ease in and out, 0 to 1. */
function ease(t) {
  return t * t * (3 - 2 * t);
}

/**
 * The whole set. `root` is what the page places and holds; `update(dt)`
 * runs it on; `running` says whether the trains go.
 */
export class Railway {
  constructor(THREE) {
    this.THREE = THREE;
    this.root = new THREE.Group();
    this.root.name = 'railway';
    // Everything but the light and the shadow, moved so that the middle of
    // the set is the root's origin.
    this.content = new THREE.Group();
    this.root.add(this.content);
    const materials = makeMaterials(THREE);
    this.materials = materials;
    this.outer = new Loop(OUTER);
    this.inner = new Loop(INNER);
    this.running = true;

    // The hill is a draw call of its own: no mesh too large (a large
    // buffer has been seen drawn wrongly on one graphics chip; see the
    // heart demo).
    const scenery = { gloss: new Parts(THREE), satin: new Parts(THREE), hill: new Parts(THREE), wood: new Parts(THREE), metal: new Parts(THREE), glow: new Parts(THREE) };
    layTrack(THREE, scenery.wood, this.outer, 0.13);
    layTrack(THREE, scenery.wood, this.inner, 0.71);
    const hill = buildHill(THREE, scenery.hill, scenery.wood, this.outer, TUNNEL[0], TUNNEL[1]);
    archFrames(THREE, scenery.satin, this.outer, TUNNEL[0], TUNNEL[1], hill.arch, hill.walls);
    this.buildStation(scenery);
    this.buildCrossing(scenery);
    this.buildSignal(scenery);
    this.buildTown(scenery);
    this.buildWaterTower(scenery);
    this.buildTrees(scenery, hill);
    for (const [key, material] of [['wood', materials.wood], ['satin', materials.satin], ['hill', materials.satin], ['gloss', materials.gloss], ['metal', materials.metal], ['glow', materials.glow]]) {
      const mesh = scenery[key].mesh(material, `scenery ${key}`);
      if (!mesh) continue;
      if (key === 'glow') mesh.castShadow = false;
      this.content.add(mesh);
    }

    // The trains.
    const express = [expressEngine(THREE, materials), tender(THREE, materials), carriage(THREE, materials), carriage(THREE, materials, true)];
    const local = [tankEngine(THREE, materials), logWagon(THREE, materials), blockWagon(THREE, materials)];
    this.express = new Train(this.outer, express, { cruise: 0.11, stop: STATION_STOP });
    this.local = new Train(this.inner, local, { cruise: 0.072 });
    this.trains = [this.express, this.local];
    for (const train of this.trains) for (const car of train.cars) this.content.add(car.group);

    // Their wheels and the rods between them, drawn all at once.
    const wheels = { driving: [], plain: [] };
    for (const train of this.trains) {
      for (const car of train.cars) {
        for (const axle of car.axles) {
          for (const side of [-1, 1]) (axle.driving ? wheels.driving : wheels.plain).push({ train, car, axle, side });
        }
      }
    }
    this.wheels = [];
    for (const [kind, list] of Object.entries(wheels)) {
      const mesh = new THREE.InstancedMesh(wheelGeometry(THREE, kind === 'driving'), materials.gloss, list.length);
      mesh.name = `${kind} wheels`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.content.add(mesh);
      this.wheels.push({ mesh, list });
    }
    this.rods = [];
    for (const train of this.trains) {
      const car = train.cars[0];
      const driving = car.axles.filter((axle) => axle.driving);
      const from = Math.min(...driving.map((axle) => axle.x));
      const to = Math.max(...driving.map((axle) => axle.x));
      for (const side of [-1, 1]) this.rods.push({ train, car, side, middle: (from + to) / 2, length: to - from + 0.005, r: driving[0].r });
    }
    this.rodMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), materials.steel, this.rods.length);
    this.rodMesh.name = 'rods';
    this.rodMesh.castShadow = true;
    this.rodMesh.frustumCulled = false;
    this.rodMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.content.add(this.rodMesh);

    this.steam = new Steam(THREE);
    this.content.add(this.steam.mesh);
    this.chuffs = this.trains.map(() => 0);
    this.whistles = 0;
    this.idle = this.trains.map(() => 0);

    // The middle of the set is the root's origin: the middle of what stands
    // still (the trains keep to the track, inside it).
    const box = new THREE.Box3();
    for (const part of this.content.children) if (part.name.startsWith('scenery')) box.expandByObject(part);
    this.footprint = { width: box.max.x - box.min.x, depth: box.max.z - box.min.z, height: box.max.y };
    this.content.position.set(-(box.min.x + box.max.x) / 2, 0, -(box.min.z + box.max.z) / 2);

    // Its own light: a warm key light from above and in front, which throws
    // the shadows; a cooler one from behind for the outlines; light from all
    // round.
    this.root.add(new THREE.HemisphereLight(0xfff7ec, 0x8c7660, 0.6));
    this.light = new THREE.DirectionalLight(0xffefd8, 2.2);
    this.light.position.set(0.32, 0.95, 0.55);
    this.light.castShadow = true;
    this.light.shadow.mapSize.set(1024, 1024);
    this.rim = new THREE.DirectionalLight(0xdfe7ff, 0.85);
    this.rim.position.set(-0.6, 0.5, -0.7);
    this.root.add(this.light, this.light.target, this.rim, this.rim.target);
    // The shadow it throws on the floor or the table.
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.3, 0.95).rotateX(-Math.PI / 2),
      new THREE.ShadowMaterial({ color: 0x140c08, opacity: 0.36 }),
    );
    this.shadow.name = 'shadow';
    this.shadow.position.y = 0.0004;
    this.shadow.receiveShadow = true;
    this.shadow.material.depthWrite = false;
    this.shadow.renderOrder = -1;
    this.root.add(this.shadow);
    this.shadowScale = 0;

    this.reset();
  }

  /** The station: a platform between the loops, a canopy on brass columns, lamps, a clock and a bench. */
  buildStation({ satin, metal, glow, wood, gloss }) {
    const { THREE } = this;
    const { from, to, z, depth, height } = PLATFORM;
    const length = to - from;
    const middle = (from + to) / 2;
    satin.add(roundedBox(THREE, length, height, depth, 0.0025), COLOUR.stone, place(THREE, middle, height / 2, z));
    satin.add(roundedBox(THREE, length - 0.004, 0.0006, 0.0024, 0.0002), COLOUR.mustard, place(THREE, middle, height + 0.0002, z - depth / 2 + 0.004));
    // Steps down at the open end.
    satin.add(roundedBox(THREE, 0.012, height * 0.5, depth * 0.7, 0.0015), COLOUR.stone, place(THREE, from - 0.006, height * 0.25, z));
    // The canopy.
    const canopyFrom = 0.0;
    const canopyTo = 0.14;
    const top = 0.093;
    for (const x of [0.012, 0.07, 0.128]) {
      metal.add(new THREE.CylinderGeometry(0.0016, 0.0019, top - height, 12), COLOUR.brass, place(THREE, x, height + (top - height) / 2, z + 0.002));
      metal.add(new THREE.CylinderGeometry(0.003, 0.0034, 0.002, 14), COLOUR.brass, place(THREE, x, height + 0.001, z + 0.002));
    }
    gloss.add(roundedBox(THREE, canopyTo - canopyFrom + 0.012, 0.0045, 0.07, 0.002), COLOUR.navy, place(THREE, (canopyFrom + canopyTo) / 2, top + 0.0022, z + 0.002));
    gloss.add(roundedBox(THREE, canopyTo - canopyFrom + 0.004, 0.0035, 0.064, 0.0016), COLOUR.cream, place(THREE, (canopyFrom + canopyTo) / 2, top - 0.0012, z + 0.002));
    // A beam under the canopy, along the columns.
    gloss.add(roundedBox(THREE, canopyTo - canopyFrom, 0.004, 0.004, 0.0012), COLOUR.navy, place(THREE, (canopyFrom + canopyTo) / 2, top - 0.004, z + 0.002));
    // Lamps under the canopy's edge.
    for (const x of [0.03, 0.11]) {
      metal.add(new THREE.CylinderGeometry(0.0004, 0.0004, 0.01, 6), COLOUR.brass, place(THREE, x, top - 0.008, z + 0.024));
      metal.add(new THREE.ConeGeometry(0.0042, 0.003, 16, 1, true), COLOUR.brass, place(THREE, x, top - 0.0135, z + 0.024));
      glow.add(new THREE.SphereGeometry(0.0028, 14, 10), COLOUR.lamp, place(THREE, x, top - 0.016, z + 0.024));
    }
    // A clock hanging from the beam, a face each way.
    metal.add(new THREE.CylinderGeometry(0.0004, 0.0004, 0.006, 6), COLOUR.brass, place(THREE, 0.07, top - 0.009, z + 0.002));
    metal.add(new THREE.CylinderGeometry(0.0062, 0.0062, 0.0032, 24).rotateX(Math.PI / 2), COLOUR.brass, place(THREE, 0.07, top - 0.018, z + 0.002));
    for (const side of [-1, 1]) {
      satin.add(new THREE.CircleGeometry(0.0052, 24), COLOUR.cream, place(THREE, 0.07, top - 0.018, z + 0.002 + side * 0.0017, 0, side > 0 ? 0 : Math.PI, 0));
      gloss.add(roundedBox(THREE, 0.0006, 0.0038, 0.0003, 0.0001), COLOUR.graphite, place(THREE, 0.07, top - 0.0165, z + 0.002 + side * 0.0019));
      gloss.add(roundedBox(THREE, 0.003, 0.0006, 0.0003, 0.0001), COLOUR.graphite, place(THREE, 0.0712, top - 0.018, z + 0.002 + side * 0.0019, 0, 0, 0.5));
    }
    // A bench.
    wood.add(roundedBox(THREE, 0.024, 0.0025, 0.007, 0.0008), COLOUR.beech, place(THREE, 0.1, height + 0.006, z + 0.011), [0.1, 0.05]);
    wood.add(roundedBox(THREE, 0.024, 0.006, 0.0018, 0.0008), COLOUR.beech, place(THREE, 0.1, height + 0.0105, z + 0.0145, -0.2, 0, 0), [0.1, 0.05]);
    for (const x of [0.09, 0.11]) gloss.add(roundedBox(THREE, 0.0018, 0.0065, 0.0065, 0.0005), COLOUR.navy, place(THREE, x, height + 0.0032, z + 0.011));
    // Lamp posts at each end of the platform.
    for (const x of [from + 0.008, to - 0.008]) {
      gloss.add(new THREE.CylinderGeometry(0.0011, 0.0016, 0.05, 10), COLOUR.navy, place(THREE, x, height + 0.025, z + 0.012));
      metal.add(new THREE.CylinderGeometry(0.0034, 0.0012, 0.003, 14), COLOUR.brass, place(THREE, x, height + 0.0565, z + 0.012));
      glow.add(new THREE.SphereGeometry(0.0033, 14, 10), COLOUR.lamp, place(THREE, x, height + 0.053, z + 0.012));
    }
    // Parcels by the platform's open end, where the engine stands.
    satin.add(roundedBox(THREE, 0.014, 0.014, 0.014, 0.0014), COLOUR.mustard, place(THREE, -0.105, 0.007, -0.141, 0, 0.2, 0));
    satin.add(roundedBox(THREE, 0.011, 0.011, 0.011, 0.0012), COLOUR.teal, place(THREE, -0.089, 0.0055, -0.137, 0, -0.3, 0));
    satin.add(roundedBox(THREE, 0.009, 0.009, 0.009, 0.001), COLOUR.cream, place(THREE, -0.104, 0.0185, -0.142, 0, 0.6, 0));
  }

  /** The road over the outer loop's front straight, its crossing and its two barriers. */
  buildCrossing({ satin, gloss, metal }) {
    const { THREE } = this;
    const x = this.outer.at(CROSSING_AT).x;
    const track = 0.19;
    const half = TRACK.width / 2;
    const width = 0.036;
    const thick = 0.004;
    const slope = 0.022;
    // The road: a board from the front of the set to the town, ramps up
    // and down at the track, and panels on the track between the grooves.
    const front = 0.29;
    const end = 0.07;
    const nearFoot = track + half + slope;
    const farFoot = track - half - slope;
    satin.add(roundedBox(THREE, width, thick, front - nearFoot, 0.0012), COLOUR.road, place(THREE, x, thick / 2, (front + nearFoot) / 2));
    satin.add(roundedBox(THREE, width, thick, farFoot - end, 0.0012), COLOUR.road, place(THREE, x, thick / 2, (farFoot + end) / 2));
    const rise = TRACK.height + 0.0008 - thick;
    const run = Math.hypot(slope, rise);
    const tilt = Math.atan2(rise, slope);
    satin.add(roundedBox(THREE, width, 0.003, run + 0.002, 0.001), COLOUR.road, place(THREE, x, thick + rise / 2 - 0.0012, track + half + slope / 2, tilt, 0, 0));
    satin.add(roundedBox(THREE, width, 0.003, run + 0.002, 0.001), COLOUR.road, place(THREE, x, thick + rise / 2 - 0.0012, track - half - slope / 2, -tilt, 0, 0));
    const g = TRACK.gauge / 2;
    const groove = TRACK.groove / 2;
    for (const [a, b] of [[g + groove, half + 0.001], [-(g - groove), g - groove], [-(half + 0.001), -(g + groove)]]) {
      satin.add(roundedBox(THREE, width, 0.0012, b - a, 0.0004), COLOUR.road, place(THREE, x, TRACK.height + 0.0006, track - (a + b) / 2));
    }
    // A dashed line down the middle of the road.
    for (let z = front - 0.012; z > nearFoot + 0.004; z -= 0.016) satin.add(roundedBox(THREE, 0.0022, 0.0004, 0.008, 0.0001), COLOUR.cream, place(THREE, x, thick + 0.0002, z));
    for (let z = farFoot - 0.008; z > end + 0.006; z -= 0.016) satin.add(roundedBox(THREE, 0.0022, 0.0004, 0.008, 0.0001), COLOUR.cream, place(THREE, x, thick + 0.0002, z));

    // The barriers: a post either side, the front one's arm across the
    // right of the road coming in, the back one's across the left.
    this.barriers = [];
    const posts = [[x + width / 2 + 0.008, track + half + 0.018, 0], [x - width / 2 - 0.008, track - half - 0.018, Math.PI]];
    for (const [px, pz, turn] of posts) {
      gloss.add(new THREE.CylinderGeometry(0.0021, 0.0025, 0.028, 12), COLOUR.cream, place(THREE, px, 0.014, pz));
      gloss.add(roundedBox(THREE, 0.007, 0.004, 0.007, 0.001), COLOUR.graphite, place(THREE, px, 0.002, pz));
      metal.add(new THREE.SphereGeometry(0.0018, 10, 8), COLOUR.brass, place(THREE, px, 0.0285, pz));
      const pivot = new THREE.Group();
      pivot.position.set(px, 0.022, pz);
      pivot.rotation.y = turn;
      // The arm: stripes of vermilion and cream, from the pivot out along -x.
      const arm = new Parts(THREE);
      const stripes = 6;
      const reach = 0.042;
      for (let i = 0; i < stripes; i += 1) {
        const piece = reach / stripes;
        arm.add(roundedBox(THREE, piece + 0.0002, 0.0032, 0.0018, 0.0005), i % 2 ? COLOUR.cream : COLOUR.vermilion, place(THREE, -piece * (i + 0.5), 0, 0.0034));
      }
      arm.add(roundedBox(THREE, 0.008, 0.005, 0.003, 0.001), COLOUR.graphite, place(THREE, 0.004, 0, 0.0034));
      const swing = new THREE.Group();
      const mesh = arm.mesh(this.materials.gloss, 'barrier arm');
      swing.add(mesh);
      pivot.add(swing);
      // Its lamp, red and dark by turns while the barrier is down.
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.0022, 12, 8), new THREE.MeshBasicMaterial({ color: COLOUR.redDark }));
      lamp.name = 'barrier lamp';
      lamp.position.set(px, 0.0255, pz + (turn ? -1 : 1) * 0.0026);
      this.content.add(pivot, lamp);
      this.barriers.push({ swing, lamp, lift: 1 });
    }
    this.lowered = 0;
  }

  /** A signal at the end of the platform: its arm level to stop the train, raised to let it go. */
  buildSignal({ gloss, metal }) {
    const { THREE } = this;
    const x = -0.196;
    const z = -0.236;
    gloss.add(roundedBox(THREE, 0.009, 0.006, 0.009, 0.0012), COLOUR.graphite, place(THREE, x, 0.003, z));
    gloss.add(new THREE.CylinderGeometry(0.0015, 0.0019, 0.1, 10), COLOUR.cream, place(THREE, x, 0.05, z));
    metal.add(new THREE.ConeGeometry(0.0022, 0.005, 10), COLOUR.brass, place(THREE, x, 0.1025, z));
    // The arm reaches out towards the track, its face to the train that
    // comes along the back straight, and turns about an axle along it.
    const pivot = new THREE.Group();
    pivot.position.set(x + 0.0026, 0.09, z + 0.0012);
    const arm = new Parts(THREE);
    arm.add(roundedBox(THREE, 0.0012, 0.0046, 0.026, 0.0005), COLOUR.vermilion, place(THREE, 0, 0, 0.014));
    arm.add(roundedBox(THREE, 0.00125, 0.0047, 0.0028, 0.0003), COLOUR.cream, place(THREE, 0, 0, 0.021));
    arm.add(new THREE.CylinderGeometry(0.0022, 0.0022, 0.0016, 14).rotateZ(Math.PI / 2), COLOUR.graphite, place(THREE, 0, 0, 0));
    const swing = new THREE.Group();
    swing.add(arm.mesh(this.materials.gloss, 'signal arm'));
    pivot.add(swing);
    this.content.add(pivot);
    this.signal = { swing, clear: 0 };
  }

  /** Houses round the end of the road. */
  buildTown(parts) {
    const { THREE } = this;
    house(THREE, parts, [-0.166, 0.045], 0.45, { w: 0.042, d: 0.036, h: 0.04, walls: COLOUR.cream, roof: COLOUR.terracotta });
    house(THREE, parts, [-0.1, -0.05], 0, { w: 0.046, d: 0.034, h: 0.052, walls: COLOUR.sage, roof: COLOUR.slate });
    house(THREE, parts, [-0.02, 0.04], -0.4, { w: 0.036, d: 0.032, h: 0.034, walls: COLOUR.mustard, roof: COLOUR.slate });
  }

  /** A water tower in the middle of the inner loop. */
  buildWaterTower({ gloss, metal }) {
    const { THREE } = this;
    const [x, z] = [0.17, 0.015];
    for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      gloss.add(roundedBox(THREE, 0.004, 0.072, 0.004, 0.001), COLOUR.navy, place(THREE, x + dx * 0.012, 0.036, z + dz * 0.012));
    }
    gloss.add(roundedBox(THREE, 0.03, 0.003, 0.03, 0.001), COLOUR.navy, place(THREE, x, 0.04, z));
    gloss.add(new THREE.CylinderGeometry(0.021, 0.021, 0.03, 32), COLOUR.cream, place(THREE, x, 0.087, z));
    for (const y of [0.076, 0.098]) metal.add(new THREE.TorusGeometry(0.0212, 0.0008, 8, 40).rotateX(Math.PI / 2), COLOUR.brass, place(THREE, x, y, z));
    gloss.add(new THREE.ConeGeometry(0.024, 0.016, 32), COLOUR.navy, place(THREE, x, 0.110, z));
    metal.add(new THREE.SphereGeometry(0.0022, 10, 8), COLOUR.brass, place(THREE, x, 0.119, z));
    // Its spout, swung out over the track.
    metal.add(rodX(THREE, 0.0016, 0.05, 10), COLOUR.brass, place(THREE, x - 0.04, 0.077, z, 0, 0, -0.35));
  }

  /** Trees round the set and on the hill. */
  buildTrees({ satin, wood }, hill) {
    const { THREE } = this;
    fir(THREE, satin, wood, [0.36, 0, 0.225], 1.05);
    roundTree(THREE, satin, wood, [0.415, 0, 0.15], 0.95, COLOUR.moss);
    fir(THREE, satin, wood, [0.39, 0, -0.205], 1.15);
    roundTree(THREE, satin, wood, [0.31, 0, -0.255], 0.9);
    fir(THREE, satin, wood, [0.12, 0, -0.255], 0.95, COLOUR.moss);
    roundTree(THREE, satin, wood, [0.04, 0, -0.26], 1.05, COLOUR.sage);
    roundTree(THREE, satin, wood, [0.11, 0, 0.245], 0.9, COLOUR.sage);
    fir(THREE, satin, wood, [-0.232, 0, -0.045], 0.85, COLOUR.moss);
    roundTree(THREE, satin, wood, [-0.03, 0, -0.035], 0.7, COLOUR.moss);
    // On the hill, along its ridge.
    const where = {};
    for (const [share, size, kind] of [[0.3, 0.8, fir], [0.5, 1, fir], [0.7, 0.75, roundTree]]) {
      const s = TUNNEL[0] + (TUNNEL[1] - TUNNEL[0]) * share;
      this.outer.at(s, where);
      const top = Math.max(...hill.mound(s).map(([, v]) => v));
      const out = share === 0.5 ? 0.01 : -0.012;
      kind(THREE, satin, wood, [where.x + out * Math.sin(where.theta), top - 0.006, where.z - out * Math.cos(where.theta)], size);
    }
  }

  /** The trains back where they start: the outer one at the station, about to leave. */
  reset() {
    this.express.reset();
    this.local.reset(0.2);
    this.lowered = 0;
    for (const barrier of this.barriers) barrier.lift = 1;
    this.signal.clear = 0;
    this.blink = 0;
    this.steam.clear();
    this.update(0);
  }

  /** The trains go (true), or brake to a stop (false). */
  setRunning(on) {
    this.running = on;
  }

  /** What the trains are doing, in a word. */
  get doing() {
    const moving = this.trains.some((train) => train.speed > 0);
    if (!this.running) return moving ? 'Stopping' : 'Stopped';
    if (this.express.waiting > 0) return 'At the station';
    return 'Running';
  }

  /** A whistle from the outer train's engine: a jet of steam from the cab's roof. */
  whistle() {
    this.whistles += 1;
    const engine = this.express.cars[0];
    const v = new this.THREE.Vector3();
    for (let i = 0; i < 7; i += 1) {
      v.set(-0.014, 0.058, 0).applyMatrix4(engine.group.matrix);
      this.steam.puff(v.x, v.y + i * 0.004, v.z, { vy: 0.09, from: 0.002, to: 0.008 + i * 0.0008, life: 0.7 + i * 0.08 });
    }
  }

  /**
   * On by `dt` seconds, in steps of at most a twentieth of a second, so
   * that it keeps real time where frames come seldom (a slow phone); a
   * pause of more than half a second (the page hidden) counts as half a
   * second.
   */
  update(dt) {
    let left = Math.min(Math.max(dt, 0), 0.5);
    do {
      const step = Math.min(left, 0.05);
      left -= step;
      for (const train of this.trains) {
        train.update(step, this.running);
        train.place();
      }
      this.makeSteam(step);
      this.steam.update(step);
      this.moveBarriers(step);
      this.moveSignal(step);
    } while (left > 1e-9);
    this.moveWheels();
    this.fitShadow();
  }

  moveWheels() {
    const { THREE } = this;
    const m = this.m || (this.m = new THREE.Matrix4());
    const turn = this.turn || (this.turn = new THREE.Matrix4());
    const size = this.size || (this.size = new THREE.Vector3());
    for (const { mesh, list } of this.wheels) {
      list.forEach(({ train, car, axle, side }, i) => {
        // Rolling forwards turns a wheel clockwise as seen from its right;
        // the left wheels are a quarter turn on from the right ones.
        const angle = -train.travelled / axle.r + (side < 0 ? Math.PI / 2 : 0);
        turn.makeRotationZ(angle).scale(size.set(axle.r, axle.r, WHEEL_WIDTH));
        turn.setPosition(axle.x, axle.r - TRACK.depth, side * TRACK.gauge / 2);
        m.multiplyMatrices(car.group.matrix, turn);
        mesh.setMatrixAt(i, m);
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.rods.forEach(({ train, car, side, middle, length, r }, i) => {
      const angle = -train.travelled / r + (side < 0 ? Math.PI / 2 : 0);
      const crank = CRANK * r;
      turn.makeScale(length, 0.0022, 0.0011);
      turn.setPosition(middle + crank * Math.cos(angle), r - TRACK.depth + crank * Math.sin(angle), side * (TRACK.gauge / 2 + WHEEL_WIDTH * 0.69 + 0.0006));
      m.multiplyMatrices(car.group.matrix, turn);
      this.rodMesh.setMatrixAt(i, m);
    });
    this.rodMesh.instanceMatrix.needsUpdate = true;
  }

  /** Steam from the chimneys: a puff for every few centimetres run, and now and then while standing. */
  makeSteam(dt) {
    const v = this.v || (this.v = new this.THREE.Vector3());
    this.trains.forEach((train, i) => {
      const engine = train.cars[0];
      const beat = engine.axles[0].r * Math.PI * 0.5;
      const run = train.speed * dt;
      this.chuffs[i] += run;
      this.idle[i] += dt;
      const standing = train.speed < 0.005;
      let puffs = 0;
      while (this.chuffs[i] >= beat) {
        this.chuffs[i] -= beat;
        puffs += 1;
      }
      if (standing && this.idle[i] > 0.9) puffs = 1;
      if (puffs) this.idle[i] = 0;
      for (let k = 0; k < Math.min(puffs, 3); k += 1) {
        v.set(engine.chimney[0], engine.chimney[1] + 0.002, 0).applyMatrix4(engine.group.matrix);
        const drift = (Math.random() - 0.5) * 0.008;
        this.steam.puff(v.x + drift * 0.3, v.y, v.z + drift * 0.3, {
          vx: drift, vy: standing ? 0.022 : 0.045, vz: drift * 0.5,
          from: standing ? 0.0022 : 0.0032,
          to: (standing ? 0.0065 : 0.0105) * (train === this.local ? 0.85 : 1),
          life: standing ? 1.1 : 1.5,
        });
      }
    });
  }

  /** The barriers come down while the outer train is near the crossing, and its lamps flash. */
  moveBarriers(dt) {
    const train = this.express;
    const length = this.outer.length;
    const toCrossing = (((CROSSING_AT - train.head) % length) + length) % length;
    const past = (((train.head - CROSSING_AT) % length) + length) % length;
    const near = (toCrossing < 0.22 && (train.speed > 0 || toCrossing < 0.08)) || past < train.length + 0.03;
    this.lowered = towards(this.lowered, near ? 1 : 0, 0.85, dt);
    this.blink = (this.blink + dt) % 1;
    const flashing = this.lowered > 0;
    this.barriers.forEach((barrier, i) => {
      // Raised nearly upright, lowered level.
      barrier.swing.rotation.z = -1.4 * (1 - ease(this.lowered));
      const on = flashing && (this.blink < 0.5) === (i === 0);
      barrier.lamp.material.color.setHex(on ? COLOUR.red : COLOUR.redDark);
    });
  }

  /** The signal clears just before the outer train leaves the station, and goes back once it has passed. */
  moveSignal(dt) {
    const train = this.express;
    const clear = this.running && ((train.waiting > 0 && train.waiting < 1.3) || train.departing);
    this.signal.clear = towards(this.signal.clear, clear ? 1 : 0, 1.4, dt);
    this.signal.swing.rotation.x = -0.75 * ease(this.signal.clear);
  }

  /** The shadow's reach follows the size the set is drawn at. */
  fitShadow() {
    const scale = this.root.getWorldScale(this.scaleNow || (this.scaleNow = new this.THREE.Vector3())).x;
    if (Math.abs(scale - this.shadowScale) < 1e-6) return;
    this.shadowScale = scale;
    const camera = this.light.shadow.camera;
    const reach = 0.56 * scale;
    Object.assign(camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.1 * scale, far: 3 * scale });
    camera.updateProjectionMatrix();
    this.light.shadow.bias = -0.0004;
    this.light.shadow.normalBias = 0.0012 * scale;
  }

  /** For the tests: where things stand. */
  state() {
    return {
      running: this.running,
      doing: this.doing,
      lowered: this.lowered,
      signal: this.signal.clear,
      puffs: this.steam.alive,
      whistles: this.whistles,
      trains: this.trains.map((train) => ({
        head: train.head,
        travelled: train.travelled,
        speed: train.speed,
        waiting: train.waiting,
        offTrack: train.offTrack(this.THREE),
        loop: train.loop.length,
      })),
    };
  }
}

// ------------------------------------------------------------------ aiming

/**
 * The outline to aim with: a band round the set's footprint (`width` along
 * x, `depth` along z, as `Railway.footprint` gives them), lying flat about
 * the origin, with a dot at its middle and a mark at its front; dashed where
 * the floor under it is only assumed, with a faint fill where it is found.
 */
export function footprintOutline(THREE, { width, depth }, { dashed = false, colour = 0xeef0ff } = {}) {
  const group = new THREE.Group();
  group.name = dashed ? 'outline, dashed' : 'outline';
  const material = new THREE.MeshBasicMaterial({ color: colour, side: THREE.DoubleSide, transparent: true, opacity: 0.85, depthWrite: false });
  const hw = width / 2;
  const hd = depth / 2;
  const r = Math.min(0.06, hw, hd);
  const band = 0.011;
  // Round the footprint: four sides and four quarter circles, each part as
  // (length, where at a share of it: [x, z, nx, nz]).
  const parts = [
    [2 * (hw - r), (f) => [-(hw - r) + 2 * (hw - r) * f, hd, 0, 1]],
    [(Math.PI / 2) * r, (f) => { const a = (f * Math.PI) / 2; return [hw - r + r * Math.sin(a), hd - r + r * Math.cos(a), Math.sin(a), Math.cos(a)]; }],
    [2 * (hd - r), (f) => [hw, hd - r - 2 * (hd - r) * f, 1, 0]],
    [(Math.PI / 2) * r, (f) => { const a = (f * Math.PI) / 2; return [hw - r + r * Math.cos(a), -(hd - r) - r * Math.sin(a), Math.cos(a), -Math.sin(a)]; }],
    [2 * (hw - r), (f) => [hw - r - 2 * (hw - r) * f, -hd, 0, -1]],
    [(Math.PI / 2) * r, (f) => { const a = (f * Math.PI) / 2; return [-(hw - r) - r * Math.sin(a), -(hd - r) - r * Math.cos(a), -Math.sin(a), -Math.cos(a)]; }],
    [2 * (hd - r), (f) => [-hw, -(hd - r) + 2 * (hd - r) * f, -1, 0]],
    [(Math.PI / 2) * r, (f) => { const a = (f * Math.PI) / 2; return [-(hw - r) - r * Math.cos(a), hd - r + r * Math.sin(a), -Math.cos(a), Math.sin(a)]; }],
  ];
  const perimeter = parts.reduce((sum, [length]) => sum + length, 0);
  const at = (s) => {
    let left = ((s % perimeter) + perimeter) % perimeter;
    for (const [length, where] of parts) {
      if (left <= length) return where(length ? left / length : 0);
      left -= length;
    }
    return parts[parts.length - 1][1](1);
  };
  // A strip of the band from `from` to `to` along the way round.
  const position = [];
  const index = [];
  const strip = (from, to) => {
    const steps = Math.max(1, Math.ceil((to - from) / 0.006));
    const first = position.length / 3;
    for (let i = 0; i <= steps; i += 1) {
      const [x, z, nx, nz] = at(from + ((to - from) * i) / steps);
      position.push(x - (nx * band) / 2, 0, z - (nz * band) / 2, x + (nx * band) / 2, 0, z + (nz * band) / 2);
      if (i) {
        const a = first + 2 * (i - 1);
        index.push(a, a + 1, a + 3, a, a + 3, a + 2);
      }
    }
  };
  if (dashed) {
    const count = Math.round(perimeter / 0.07);
    const step = perimeter / count;
    for (let i = 0; i < count; i += 1) strip(i * step, i * step + step * 0.55);
  } else {
    strip(0, perimeter);
  }
  const outline = new THREE.BufferGeometry();
  outline.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  outline.setIndex(index);
  group.add(new THREE.Mesh(outline, material));
  // The middle, and a chevron at the front, which faces the phone.
  group.add(new THREE.Mesh(new THREE.CircleGeometry(0.011, 24).rotateX(-Math.PI / 2), material));
  const chevron = new THREE.Shape();
  chevron.moveTo(-0.028, 0);
  chevron.lineTo(0, 0.018);
  chevron.lineTo(0.028, 0);
  chevron.lineTo(0.028, -0.009);
  chevron.lineTo(0, 0.009);
  chevron.lineTo(-0.028, -0.009);
  chevron.lineTo(-0.028, 0);
  group.add(new THREE.Mesh(new THREE.ShapeGeometry(chevron).rotateX(Math.PI / 2).translate(0, 0, hd - 0.045), material));
  if (!dashed) {
    const fill = new THREE.Mesh(
      plate(THREE, width - band, depth - band, Math.max(0, r - band / 2)).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: colour, side: THREE.DoubleSide, transparent: true, opacity: 0.12, depthWrite: false }),
    );
    group.add(fill);
  }
  for (const part of group.children) part.renderOrder = 5;
  return group;
}

// ------------------------------------------------------------------ the whistle

/**
 * A steam whistle, made by the browser's Web Audio: three pipes a little
 * apart in pitch, each rising into its note, with the breath of the steam
 * through them. Begun only from a tap, which a browser needs before it
 * plays a sound; nothing is fetched.
 */
export class Whistle {
  constructor() {
    this.context = null;
  }

  /** Blow it; false where the browser has no Web Audio. */
  blow() {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return false;
    if (!this.context) this.context = new Context();
    const audio = this.context;
    if (audio.state === 'suspended') audio.resume();
    const now = audio.currentTime + 0.03;
    const length = 0.85;
    const out = audio.createGain();
    out.gain.setValueAtTime(0.0001, now);
    out.gain.exponentialRampToValueAtTime(0.28, now + 0.07);
    out.gain.setValueAtTime(0.28, now + length - 0.25);
    out.gain.exponentialRampToValueAtTime(0.0001, now + length);
    const soften = audio.createBiquadFilter();
    soften.type = 'lowpass';
    soften.frequency.value = 3600;
    out.connect(soften).connect(audio.destination);
    // A slight waver, as steam gives.
    const waver = audio.createOscillator();
    waver.frequency.value = 5.5;
    const depth = audio.createGain();
    depth.gain.value = 3;
    waver.connect(depth);
    for (const [note, level] of [[554, 0.42], [698, 0.34], [831, 0.28]]) {
      const pipe = audio.createOscillator();
      pipe.type = 'triangle';
      pipe.frequency.setValueAtTime(note * 0.93, now);
      pipe.frequency.exponentialRampToValueAtTime(note, now + 0.12);
      depth.connect(pipe.frequency);
      const gain = audio.createGain();
      gain.gain.value = level;
      pipe.connect(gain).connect(out);
      pipe.start(now);
      pipe.stop(now + length + 0.05);
    }
    // The breath: noise through a band round 2 kHz.
    const samples = Math.ceil(audio.sampleRate * (length + 0.05));
    const noise = audio.createBuffer(1, samples, audio.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < samples; i += 1) data[i] = Math.random() * 2 - 1;
    const breath = audio.createBufferSource();
    breath.buffer = noise;
    const band = audio.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 2100;
    band.Q.value = 1.2;
    const air = audio.createGain();
    air.gain.value = 0.09;
    breath.connect(band).connect(air).connect(out);
    breath.start(now);
    waver.start(now);
    waver.stop(now + length + 0.05);
    return true;
  }
}
