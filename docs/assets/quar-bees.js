/**
 * The wild bees drawn and heard: a hole opened in a real wall, the cavity
 * behind it with three wild combs and what is in their cells, the queen,
 * the workers and the drones, foragers flying out into the room and home
 * again, a large close-up of a bee chosen, and the colony's hum. The rules
 * are in `quar-bees-life.js`, which this module passes on.
 *
 * Made with the page's own Three.js, from simple shapes and pictures
 * worked out here: nothing is downloaded. The hive's axes and lengths are
 * the rules': metres, the origin at the middle of the hole on the wall's
 * face, +x across, +y up, +z out of the wall.
 *
 * The cavity is drawn only where the hole is. The hole's own shape, flat
 * on the wall's face, marks the stencil, and everything behind the wall is
 * drawn only where it is marked: whatever lies behind a flat wall is seen
 * exactly through the shape of its opening, from any side. A forager
 * flying out is drawn twice, cut at the wall's face: behind it through the
 * hole, in front of it in the room.
 */
import {
  BAY, CASTES, CELL_DEPTH, COMB_THICK, HOLE, POLLEN, SKIN, TEX,
  combOutline, holeOutline, insideHole, seeded,
} from './quar-bees-life.js?v=f4123774ae';

export * from './quar-bees-life.js?v=f4123774ae';

/** The stencil's mark for the hole. */
const HOLE_MARK = 1;

/** The order things are drawn in (opaque first, then see-through, each by this). */
const ORDER = { mask: 1, cavity: 2, combs: 3, bees: 4, roomBees: 5, closeUp: 6, rim: 1, wings: 2, marks: 3, roomWings: 4, closeWings: 5, leader: 6 };

/** The parts of a bee, as its shaders tell them apart. */
const PART = { head: 0, thorax: 1, abdomen: 2, leg: 3, antenna: 4, eye: 5, pollen: 6 };

/** The cavity's surfaces, as its shader tells them apart. */
const SURFACE = { back: 0, stud: 1, plate: 2, plaster: 3, lath: 4 };

/** How large the close-up is drawn: this share of its distance from the eye, and at most this long. */
const CLOSE_UP_SHARE = 0.22;
const CLOSE_UP_LONGEST = 0.095;
/** How far from the eye the close-up stands, at most, in metres. */
const CLOSE_UP_FROM_EYE = 0.3;
/** Where the close-up is seen: on the view's middle line, this far up (the view's half height is 1), above a card at the foot. */
const CLOSE_UP_SEEN_UP = 0.32;
/** How fast it turns, radians a second. */
const CLOSE_UP_TURN = 0.45;

/** How often each comb's picture of its cells may be sent again, and its shade of bees, in seconds. */
const CELLS_EVERY_S = 0.2;
const SHADE_EVERY_S = 0.1;
/** The shade of bees on a comb: its size in texels, and the part of the comb it covers. */
const SHADE = { width: 64, height: 128, halfWidth: 0.26, length: 0.74 };

// ------------------------------------------------------------ pictures and shapes

/** Smooth noise in four channels, tiling, made here: the grain of wood, plaster, wax and fuzz. */
function noiseTexture(THREE, size = 128) {
  const random = seeded(29);
  const data = new Uint8Array(size * size * 4);
  for (let channel = 0; channel < 4; channel += 1) {
    const field = new Float32Array(size * size);
    for (const [cells, weight] of [[4, 0.42], [8, 0.26], [16, 0.16], [32, 0.1], [64, 0.06]]) {
      const grid = Array.from({ length: cells * cells }, () => random());
      const at = (x, y) => grid[((y % cells) + cells) % cells * cells + (((x % cells) + cells) % cells)];
      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          const fx = (x / size) * cells;
          const fy = (y / size) * cells;
          const ix = Math.floor(fx);
          const iy = Math.floor(fy);
          const u = (fx - ix) * (fx - ix) * (3 - 2 * (fx - ix));
          const v = (fy - iy) * (fy - iy) * (3 - 2 * (fy - iy));
          const top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * u;
          const bottom = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * u;
          field[y * size + x] += weight * (top + (bottom - top) * v);
        }
      }
    }
    let lo = Infinity;
    let hi = -Infinity;
    for (const value of field) {
      lo = Math.min(lo, value);
      hi = Math.max(hi, value);
    }
    for (let i = 0; i < field.length; i += 1) data[i * 4 + channel] = Math.round(((field[i] - lo) / (hi - lo)) * 255);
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

/** Points, normals and named attributes gathered into one geometry. */
class Builder {
  constructor(sizes) {
    this.sizes = sizes;
    this.position = [];
    this.normal = [];
    this.extra = Object.fromEntries(Object.keys(sizes).map((name) => [name, []]));
    this.index = [];
  }

  vertex(p, n, attrs) {
    const i = this.position.length / 3;
    this.position.push(p[0], p[1], p[2]);
    this.normal.push(n[0], n[1], n[2]);
    for (const name of Object.keys(this.sizes)) {
      const value = attrs[name];
      if (Array.isArray(value)) this.extra[name].push(...value);
      else this.extra[name].push(value);
    }
    return i;
  }

  tri(a, b, c) {
    this.index.push(a, b, c);
  }

  /** A four-sided piece, two triangles, one normal. */
  quad(a, b, c, d, n, attrs) {
    const i = [a, b, c, d].map((p) => this.vertex(p, n, attrs));
    this.tri(i[0], i[1], i[2]);
    this.tri(i[0], i[2], i[3]);
  }

  /**
   * An ellipsoid round `c` with radii `r`, its poles along z; `taper(z)`
   * narrows it along its length (z from -1 at its back to 1 at its front).
   */
  ellipsoid(c, r, attrs, rings, around, taper = null) {
    const grid = [];
    for (let iy = 0; iy <= rings; iy += 1) {
      const theta = (iy / rings) * Math.PI;
      const row = [];
      for (let ix = 0; ix <= around; ix += 1) {
        const phi = (ix / around) * Math.PI * 2;
        const d = [-Math.cos(phi) * Math.sin(theta), Math.sin(phi) * Math.sin(theta), Math.cos(theta)];
        const f = taper ? taper(d[2]) : 1;
        const p = [c[0] + d[0] * r[0] * f, c[1] + d[1] * r[1] * f, c[2] + d[2] * r[2]];
        const n = normalised([d[0] / (r[0] * f), d[1] / (r[1] * f), d[2] / r[2]]);
        row.push(this.vertex(p, n, attrs));
      }
      grid.push(row);
    }
    for (let iy = 0; iy < rings; iy += 1) {
      for (let ix = 0; ix < around; ix += 1) {
        const a = grid[iy][ix + 1];
        const b = grid[iy][ix];
        const cc = grid[iy + 1][ix];
        const d = grid[iy + 1][ix + 1];
        if (iy !== 0) this.tri(a, b, d);
        if (iy !== rings - 1) this.tri(b, cc, d);
      }
    }
  }

  /** A thin tube through points, `sides` round; `attrs(i, along)` gives each ring's attributes. */
  tube(points, radius, sides, attrs) {
    const total = points.slice(1).reduce((sum, p, i) => sum + distance(p, points[i]), 0);
    let along = 0;
    const rings = [];
    for (let i = 0; i < points.length; i += 1) {
      if (i > 0) along += distance(points[i], points[i - 1]);
      const forward = normalised(sub(points[Math.min(points.length - 1, i + 1)], points[Math.max(0, i - 1)]));
      const helper = Math.abs(forward[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const a = normalised(cross(forward, helper));
      const b = cross(forward, a);
      const r = radius * (1 - 0.35 * (along / total));
      const ring = [];
      for (let k = 0; k < sides; k += 1) {
        const angle = (k / sides) * Math.PI * 2;
        const n = add(scale(a, Math.cos(angle)), scale(b, Math.sin(angle)));
        ring.push(this.vertex(add(points[i], scale(n, r)), n, attrs(i, along / total)));
      }
      rings.push(ring);
    }
    for (let i = 0; i < rings.length - 1; i += 1) {
      for (let k = 0; k < sides; k += 1) {
        const k2 = (k + 1) % sides;
        this.tri(rings[i][k], rings[i + 1][k], rings[i + 1][k2]);
        this.tri(rings[i][k], rings[i + 1][k2], rings[i][k2]);
      }
    }
  }

  build(THREE) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    for (const [name, size] of Object.entries(this.sizes)) geometry.setAttribute(name, new THREE.Float32BufferAttribute(this.extra[name], size));
    geometry.setIndex(this.index);
    geometry.computeBoundingSphere();
    return geometry;
  }
}

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
function normalised(a) {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 1];
}

/**
 * Each kind of bee's shape, in metres: head towards +z, back towards +y.
 * Its middle stands 2.4 mm above the comb (as the rules put her), so its
 * feet reach down 2.4 mm, scaled with the bee.
 */
const SHAPES = {
  worker: {
    head: { c: [0, 0.0001, 0.0049], r: [0.0017, 0.00155, 0.0011] },
    eye: { c: [0.0012, 0.0003, 0.0048], r: [0.00052, 0.001, 0.00068] },
    thorax: { c: [0, 0.0002, 0.0017], r: [0.00185, 0.00175, 0.0021] },
    abdomen: { c: [0, -0.0001, -0.0036], r: [0.0021, 0.0018, 0.0043], point: 0.55 },
    legs: 1,
    wing: [0.0093, 0.0064],
    pollen: true,
  },
  queen: {
    head: { c: [0, 0.0001, 0.0071], r: [0.0018, 0.0016, 0.0012] },
    eye: { c: [0.00128, 0.0003, 0.007], r: [0.0005, 0.00095, 0.00066] },
    thorax: { c: [0, 0.0002, 0.0037], r: [0.0021, 0.002, 0.0024] },
    abdomen: { c: [0, -0.0001, -0.0045], r: [0.0022, 0.0019, 0.0067], point: 0.7 },
    legs: 1.12,
    wing: [0.0096, 0.0066],
    pollen: false,
  },
  drone: {
    head: { c: [0, 0.0002, 0.0059], r: [0.0021, 0.0019, 0.00135] },
    eye: { c: [0.001, 0.00075, 0.0058], r: [0.00125, 0.00145, 0.001] },
    thorax: { c: [0, 0.0002, 0.0023], r: [0.0025, 0.0024, 0.0026] },
    abdomen: { c: [0, -0.0001, -0.0038], r: [0.0027, 0.0024, 0.0048], point: 0.22 },
    legs: 1.18,
    wing: [0.0118, 0.0078],
    pollen: false,
  },
};

/** The three pairs of legs, from where each joins the thorax to its foot, for a worker (the others scaled). */
const LEGS = [
  [[0.0009, -0.001, 0.001], [0.0026, -0.0006, 0.0022], [0.0034, -0.0021, 0.0034], [0.0036, -0.0025, 0.0042]],
  [[0.0011, -0.0011, 0], [0.0033, -0.0005, 0.0001], [0.0042, -0.0021, -0.0004], [0.0046, -0.0025, -0.0008]],
  [[0.001, -0.0011, -0.0011], [0.0032, -0.0006, -0.0026], [0.0038, -0.0021, -0.0052], [0.004, -0.0025, -0.0068]],
];

/** Where along her body the abdomen begins and ends, for the stripes. */
function abdomenSpan(caste) {
  const a = SHAPES[caste].abdomen;
  return [a.c[2] + a.r[2], a.c[2] - a.r[2]];
}

/** A bee's body as one geometry: every part named, each joint where it turns. */
function beeGeometry(THREE, caste, fine) {
  const shape = SHAPES[caste];
  const b = new Builder({ aPart: 1, aPivot: 3, aCentre: 3, aMove: 2 });
  const [rings, around] = fine ? [18, 28] : [5, 8];
  const plain = (part) => ({ aPart: part, aPivot: [0, 0, 0], aCentre: [0, 0, 0], aMove: [0, 0] });
  b.ellipsoid(shape.head.c, shape.head.r, plain(PART.head), rings, around);
  for (const side of [-1, 1]) {
    const e = shape.eye;
    b.ellipsoid([e.c[0] * side, e.c[1], e.c[2]], e.r, plain(PART.eye), Math.max(4, rings - 6), Math.max(6, around - 8));
  }
  b.ellipsoid(shape.thorax.c, shape.thorax.r, plain(PART.thorax), rings, around);
  const ab = shape.abdomen;
  const joint = [0, 0, ab.c[2] + ab.r[2] * 0.92];
  b.ellipsoid(ab.c, ab.r, { ...plain(PART.abdomen), aPivot: joint }, rings + 1, around + 2, (z) => {
    const back = Math.max(0, -z);
    const front = Math.max(0, z);
    return (1 - ab.point * back ** 2.2) * (1 - 0.3 * front ** 4);
  });
  // The legs, tripod by tripod: the front and hind legs of one side step with the middle leg of the other.
  const k = shape.legs;
  const tz = shape.thorax.c[2];
  const legSides = fine ? 6 : 3;
  LEGS.forEach((leg, pair) => {
    for (const side of [-1, 1]) {
      const points = leg.map(([x, y, z], i) => [x * side * (i ? k : 1), y * k, tz + z * k]);
      const step = (pair + (side > 0 ? 1 : 0)) % 2 ? Math.PI : 0;
      b.tube(points, 0.00024 * k, legSides, (_, along) => ({ aPart: PART.leg, aPivot: points[0], aCentre: [0, 0, 0], aMove: [step, along] }));
      if (pair === 2 && shape.pollen) {
        const knee = points[1];
        const ankle = points[2];
        const centre = add(scale(add(knee, ankle), 0.5), [0.0004 * side, 0.0002, 0]);
        b.ellipsoid(centre, [0.0009, 0.0008, 0.0012], { aPart: PART.pollen, aPivot: points[0], aCentre: centre, aMove: [step, 0.55] }, fine ? 10 : 4, fine ? 14 : 6);
      }
    }
  });
  // The antennae: elbowed, from the face.
  const hz = shape.head.c[2];
  for (const side of [-1, 1]) {
    const points = [[0.0004 * side, 0.0006, hz + 0.001], [0.0008 * side, 0.0019, hz + 0.0015], [0.0014 * side, 0.0024, hz + 0.0028], [0.0021 * side, 0.0026, hz + 0.0041]];
    b.tube(points, 0.00016, fine ? 5 : 3, () => ({ aPart: PART.antenna, aPivot: points[0], aCentre: [0, 0, 0], aMove: [side, 0] }));
  }
  return b.build(THREE);
}

/** Two pairs of wings, lying back over the abdomen at rest. */
function wingGeometry(THREE, caste, fine) {
  const shape = SHAPES[caste];
  const b = new Builder({ aWing: 2, aPivot: 3, uv: 2 });
  const tz = shape.thorax.c[2];
  const top = shape.thorax.c[1] + shape.thorax.r[1] * 0.92;
  const steps = fine ? 16 : 6;
  shape.wing.forEach((length, hind) => {
    for (const side of [-1, 1]) {
      const hinge = [0.0008 * side, top - hind * 0.00012, tz + 0.0004 - hind * 0.0008];
      const widest = hind ? 0.0013 : 0.0019;
      const ring = [];
      for (let i = 0; i <= steps; i += 1) {
        const t = i / steps;
        const width = widest * Math.sin(Math.PI * Math.min(1, t * 1.08 + 0.04)) ** 0.75;
        const out = 0.0002 + 0.0007 * t;
        const y = hinge[1] - 0.0003 * t;
        const z = hinge[2] - length * t;
        const lead = [side * (out + width), y, z];
        const trail = [side * out, y + 0.00005, z];
        ring.push([
          b.vertex(lead, [0, 1, 0], { aWing: [side, hind], aPivot: hinge, uv: [t, 0] }),
          b.vertex(trail, [0, 1, 0], { aWing: [side, hind], aPivot: hinge, uv: [t, 1] }),
        ]);
      }
      for (let i = 0; i < steps; i += 1) {
        b.tri(ring[i][0], ring[i][1], ring[i + 1][0]);
        b.tri(ring[i][1], ring[i + 1][1], ring[i + 1][0]);
      }
    }
  });
  return b.build(THREE);
}

/** The cavity: the back boards, the studs either side, the plates above and below, and the hole's broken edge. */
function cavityGeometry(THREE) {
  const b = new Builder({ aKind: 1 });
  const { left, right, top, bottom, back } = BAY;
  const front = -SKIN.depth;
  const as = (kind) => ({ aKind: kind });
  b.quad([left, bottom, back], [right, bottom, back], [right, top, back], [left, top, back], [0, 0, 1], as(SURFACE.back));
  b.quad([left, bottom, front], [left, bottom, back], [left, top, back], [left, top, front], [1, 0, 0], as(SURFACE.stud));
  b.quad([right, bottom, back], [right, bottom, front], [right, top, front], [right, top, back], [-1, 0, 0], as(SURFACE.stud));
  b.quad([left, top, back], [right, top, back], [right, top, front], [left, top, front], [0, -1, 0], as(SURFACE.plate));
  b.quad([left, bottom, front], [right, bottom, front], [right, bottom, back], [left, bottom, back], [0, 1, 0], as(SURFACE.plate));
  // The inside of the front wall, behind the plaster and laths: never seen
  // through the hole from in front, but it closes the box.
  const n = 160;
  const edge = holeOutline(n);
  const random = seeded(41);
  const ledge = edge.map(([x, y]) => {
    // A lath runs across every 4.3 cm, 3.5 cm of wood, with gaps of plaster keys between.
    const lath = ((((y + 0.6) % 0.043) + 0.043) % 0.043) < 0.035;
    const reach = lath ? 0.955 - 0.03 * random() : 1;
    return [x * reach, y * reach];
  });
  const plasterBack = -SKIN.plaster;
  const inward = (i) => {
    const [x0, y0] = edge[(i + n - 1) % n];
    const [x1, y1] = edge[(i + 1) % n];
    return normalised([-(y1 - y0), x1 - x0, 0]);
  };
  for (let i = 0; i < n; i += 1) {
    const j = (i + 1) % n;
    const ni = inward(i);
    const nj = inward(j);
    // The plaster's broken face, from the wall's face back to the laths.
    const a = b.vertex([edge[i][0], edge[i][1], 0], ni, as(SURFACE.plaster));
    const c = b.vertex([edge[j][0], edge[j][1], 0], nj, as(SURFACE.plaster));
    const d = b.vertex([edge[j][0], edge[j][1], plasterBack], nj, as(SURFACE.plaster));
    const e = b.vertex([edge[i][0], edge[i][1], plasterBack], ni, as(SURFACE.plaster));
    b.tri(a, c, d);
    b.tri(a, d, e);
    // The laths' fronts, where they reach into the hole, and their broken ends.
    b.quad([edge[i][0], edge[i][1], plasterBack], [edge[j][0], edge[j][1], plasterBack], [ledge[j][0], ledge[j][1], plasterBack], [ledge[i][0], ledge[i][1], plasterBack], [0, 0, 1], as(SURFACE.lath));
    b.quad([ledge[i][0], ledge[i][1], plasterBack], [ledge[j][0], ledge[j][1], plasterBack], [ledge[j][0], ledge[j][1], front], [ledge[i][0], ledge[i][1], front], ni, as(SURFACE.lath));
  }
  return b.build(THREE);
}

/** The broken plaster round the hole on the wall's face: a ring from the hole's edge out, fading into the real wall. */
function rimGeometry(THREE) {
  const b = new Builder({ aRing: 2 });
  const n = 160;
  const steps = [1, 1.04, 1.1, 1.2, 1.34, 1.55];
  const grid = steps.map((s) => holeOutline(n, s).map(([x, y], i) => b.vertex([x, y, 0.0004], [0, 0, 1], { aRing: [s, (i / n) * Math.PI * 2] })));
  for (let r = 0; r < steps.length - 1; r += 1) {
    for (let i = 0; i < n; i += 1) {
      const j = (i + 1) % n;
      b.tri(grid[r][i], grid[r][j], grid[r + 1][j]);
      b.tri(grid[r][i], grid[r + 1][j], grid[r + 1][i]);
    }
  }
  return b.build(THREE);
}

/** A comb: its face towards the room, and its edge all round. */
function combGeometry(THREE, comb) {
  const outline = combOutline(comb, 48);
  const b = new Builder({ aEdge: 1 });
  const middle = [comb.cx + comb.lean * 0.4, comb.top - comb.length * 0.42];
  const centre = b.vertex([middle[0], middle[1], comb.face], [0, 0, 1], { aEdge: 0 });
  const face = outline.map(([x, y]) => b.vertex([x, y, comb.face], [0, 0, 1], { aEdge: 0 }));
  for (let i = 0; i < face.length; i += 1) b.tri(centre, face[i], face[(i + 1) % face.length]);
  // The edge: the comb's thickness, facing out.
  const back = comb.face - COMB_THICK;
  for (let i = 0; i < outline.length; i += 1) {
    const j = (i + 1) % outline.length;
    const [x0, y0] = outline[i];
    const [x1, y1] = outline[j];
    // The outline runs clockwise as seen from in front: out is to the left of the way it runs.
    const n = normalised([-(y1 - y0), x1 - x0, 0]);
    b.quad([x0, y0, comb.face], [x1, y1, comb.face], [x1, y1, back], [x0, y0, back], n, { aEdge: 1 });
  }
  return b.build(THREE);
}

// ------------------------------------------------------------ shaders

/** What every shader of the hive shares: the eye, the time, the hole, and the light that comes in through it. */
const HIVE_GLSL = /* glsl */ `
  uniform vec3 uEye;
  uniform float uTime;
  uniform sampler2D uNoise;
  uniform vec2 uHole;
  uniform vec3 uJag[6];
  // The room's light, from ahead of the hole and above it.
  const vec3 LIGHT_FROM = vec3(0.05, 0.18, 0.6);

  // Less than 1 inside the hole, at a point of the wall's face.
  float holeEdge(vec2 q) {
    vec2 u = q / uHole;
    float a = atan(u.y, u.x);
    float s = 1.0;
    for (int i = 0; i < 6; i++) s += uJag[i].y * cos(uJag[i].x * a + uJag[i].z);
    return length(u) / s;
  }

  // How much of the room's light reaches a point behind the wall, through the hole.
  float holeLit(vec3 p) {
    if (p.z >= 0.0) return 1.0;
    float t = -p.z / (LIGHT_FROM.z - p.z);
    vec2 q = p.xy + (LIGHT_FROM.xy - p.xy) * t;
    float through = 1.0 - smoothstep(0.72, 1.3, holeEdge(q));
    return through * (0.5 + 0.5 * smoothstep(-0.18, -0.02, p.z));
  }

  vec3 hiveLit(vec3 albedo, vec3 n, vec3 p, float gloss) {
    vec3 l = normalize(LIGHT_FROM - p);
    float lit = holeLit(p);
    float diffuse = max(dot(n, l), 0.0) * 0.8 + 0.2;
    vec3 warm = vec3(1.0, 0.9, 0.76);
    vec3 c = albedo * (vec3(0.05, 0.038, 0.026) + warm * diffuse * lit * 1.3);
    vec3 v = normalize(uEye - p);
    vec3 h = normalize(l + v);
    c += warm * pow(max(dot(n, h), 0.0), 60.0) * gloss * lit;
    return c;
  }

  vec3 roomLit(vec3 albedo, vec3 n, vec3 p, float gloss) {
    vec3 l = normalize(vec3(0.3, 0.85, 0.45));
    float sky = 0.5 + 0.5 * n.y;
    vec3 c = albedo * (vec3(0.34, 0.33, 0.32) * (0.55 + 0.45 * sky) + vec3(1.0, 0.96, 0.9) * max(dot(n, l), 0.0) * 0.9);
    vec3 v = normalize(uEye - p);
    vec3 h = normalize(l + v);
    c += vec3(1.0, 0.97, 0.92) * pow(max(dot(n, h), 0.0), 50.0) * gloss * 0.8;
    return c;
  }
`;

/** The end of a fragment shader for what is drawn solid: tone mapped and in the screen's colours, as Three.js's own. */
const SOLID_END = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;

const CAVITY_VERTEX = /* glsl */ `
  attribute float aKind;
  varying vec3 vLocal;
  varying vec3 vNormal;
  varying float vKind;
  void main() {
    vLocal = position;
    vNormal = normal;
    vKind = aKind;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CAVITY_FRAGMENT = /* glsl */ `
  ${HIVE_GLSL}
  varying vec3 vLocal;
  varying vec3 vNormal;
  varying float vKind;

  // Old pine: x along the grain, y across it.
  vec3 wood(vec2 g, float tone) {
    float streak = texture2D(uNoise, vec2(g.x * 0.5, g.y * 8.0)).r;
    float fine = texture2D(uNoise, vec2(g.x * 2.0, g.y * 36.0)).g;
    float rings = 0.5 + 0.5 * sin(g.y * 240.0 + streak * 10.0);
    vec3 light = vec3(0.62, 0.47, 0.3) * tone;
    vec3 dark = vec3(0.34, 0.23, 0.13) * tone;
    return mix(dark, light, clamp(0.3 + 0.35 * rings * fine + 0.3 * streak, 0.0, 1.0));
  }

  void main() {
    vec3 p = vLocal;
    vec3 n = normalize(vNormal);
    int kind = int(vKind + 0.5);
    vec3 albedo;
    float gloss = 0.04;
    float resin = 0.0;
    if (kind == 0) {
      // The back: boards across, a seam every 14 cm.
      float f = fract((p.y + 0.6) / 0.14);
      albedo = wood(vec2(p.x, p.y + floor((p.y + 0.6) / 0.14) * 0.37), 0.9);
      albedo *= 0.35 + 0.65 * smoothstep(0.0, 0.03, f) * smoothstep(1.0, 0.985, f);
      resin = smoothstep(0.55, 0.85, texture2D(uNoise, p.xy * 1.7).b) * 0.8;
    } else if (kind == 1) {
      albedo = wood(vec2(p.y, p.z * 3.0 + sign(p.x) * 0.3), 1.0);
      resin = smoothstep(0.5, 0.8, texture2D(uNoise, p.yz * 2.2).a) * 0.7;
    } else if (kind == 2) {
      albedo = wood(vec2(p.x, p.z * 3.0), 0.95);
      // The combs are fixed to the top with wax and propolis.
      resin = p.y > 0.0 ? 0.85 : 0.35 * smoothstep(0.5, 0.8, texture2D(uNoise, p.xz * 2.0).b);
    } else if (kind == 3) {
      float grit = texture2D(uNoise, vec2(atan(p.y, p.x) * 3.0, p.z * 60.0)).r;
      albedo = vec3(0.86, 0.84, 0.8) * (0.72 + 0.3 * grit);
      n = normalize(n + vec3(grit - 0.5, texture2D(uNoise, p.xy * 40.0).g - 0.5, 0.0) * 0.9);
    } else {
      float key = step(0.035, mod(p.y + 0.6, 0.043));
      albedo = mix(wood(vec2(p.x * 2.0, p.y * 3.0), 0.82), vec3(0.6, 0.58, 0.54), key);
    }
    // Propolis: a glaze of brown resin that the bees spread over the wood.
    albedo = mix(albedo, vec3(0.32, 0.17, 0.05), resin);
    gloss += resin * 0.5;
    gl_FragColor = vec4(hiveLit(albedo, n, p, gloss), 1.0);
    ${SOLID_END}
  }
`;

const RIM_VERTEX = /* glsl */ `
  attribute vec2 aRing;
  varying vec2 vRing;
  varying vec3 vLocal;
  void main() {
    vRing = aRing;
    vLocal = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RIM_FRAGMENT = /* glsl */ `
  ${HIVE_GLSL}
  varying vec2 vRing;
  varying vec3 vLocal;
  void main() {
    vec2 p = vLocal.xy;
    float away = (vRing.x - 1.0) * length(uHole) * 0.7;   // about how far from the hole's edge, in metres
    float broad = texture2D(uNoise, p * 2.6).r;
    float fine = texture2D(uNoise, p * 13.0).g;
    float grit = texture2D(uNoise, p * 47.0).b;
    // Plaster broken back from the edge, further in some places than others.
    float reach = 0.006 + 0.026 * broad;
    float broken = 1.0 - smoothstep(reach * 0.75, reach, away);
    // Cracks running away from the edge.
    float crack = smoothstep(0.035, 0.0, abs(fine - 0.5)) * (1.0 - smoothstep(0.0, 0.03 + 0.08 * broad, away)) * 0.8;
    // Where the bees come and go, the edge is stained with propolis and grime, more below.
    float worn = (1.0 - smoothstep(0.0, 0.035, away)) * (0.35 + 0.65 * smoothstep(0.1, -0.2, p.y)) * smoothstep(0.35, 0.7, broad + 0.25 * grit);
    vec3 plaster = vec3(0.9, 0.88, 0.84) * (0.8 + 0.22 * grit);
    plaster *= 0.82 + 0.18 * smoothstep(0.0, 0.006, away);        // the lip in shadow
    vec3 colour = mix(plaster, vec3(0.3, 0.18, 0.08), worn * 0.8);
    colour = mix(colour, vec3(0.12, 0.1, 0.08), crack * broken);
    float alpha = max(broken * (0.88 + 0.12 * grit), crack * 0.6 + worn * 0.55);
    alpha *= 1.0 - smoothstep(0.03, 0.05, away);
    // Dust that fell on the wall below as the hole was opened.
    float dust = smoothstep(0.0, -0.08, p.y) * (1.0 - smoothstep(0.0, 0.07, away)) * smoothstep(0.55, 0.75, grit) * 0.5;
    colour = mix(colour, vec3(0.88, 0.86, 0.82), dust * (1.0 - alpha));
    alpha = max(alpha, dust);
    gl_FragColor = vec4(roomLit(colour, vec3(0.0, 0.0, 1.0), vLocal, 0.02), alpha);
    ${SOLID_END}
  }
`;

const COMB_VERTEX = /* glsl */ `
  attribute float aEdge;
  varying vec3 vLocal;
  varying vec3 vNormal;
  varying float vEdge;
  void main() {
    vLocal = position;
    vNormal = normal;
    vEdge = aEdge;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const COMB_FRAGMENT = /* glsl */ `
  ${HIVE_GLSL}
  uniform sampler2D uCells;
  uniform sampler2D uShade;
  uniform vec4 uShadeBox;
  uniform vec4 uWorker;
  uniform vec4 uDrone;
  uniform vec4 uDrones;
  uniform vec4 uBrood;
  uniform vec2 uSpan;
  uniform vec2 uDepth;
  uniform vec3 uPollen[7];
  uniform float uDetail;
  varying vec3 vLocal;
  varying vec3 vNormal;
  varying float vEdge;

  bool droneArea(vec2 p) {
    return (p.x - uDrones.y) * uDrones.x + 0.006 * sin(p.y * 160.0 + uDrones.w * 50.0) > 0.0 && p.y < uDrones.z + 0.006 * sin(p.x * 140.0);
  }

  // The cell of a grid a point lies in, as the rules find it: its numbers, and its middle.
  void hexCell(vec4 g, vec2 p, out vec2 qr, out vec2 centre) {
    float lx = p.x - g.y;
    float ly = g.z - p.y;
    float s = g.x / 1.7320508;
    float q = (0.5773503 * lx - ly / 3.0) / s;
    float r = (0.6666667 * ly) / s;
    vec3 c = vec3(q, -q - r, r);
    vec3 rc = floor(c + 0.5);
    vec3 d = abs(rc - c);
    if (d.x > d.y && d.x > d.z) rc.x = -rc.y - rc.z;
    else if (d.y > d.z) rc.y = -rc.x - rc.z;
    else rc.z = -rc.x - rc.y;
    qr = vec2(rc.x, rc.z);
    centre = vec2(g.y + g.x * (rc.x + rc.z * 0.5), g.z - 0.8660254 * g.x * rc.z);
  }

  // How far from a cell's middle, as a hexagon measures it (its walls at half its width).
  float hexd(vec2 d) {
    d = abs(d);
    return max(d.x, d.x * 0.5 + d.y * 0.8660254);
  }

  // How deep a line of sight goes into a cell before it meets a wall.
  float toWall(vec2 d0, vec2 dir, float inner) {
    float best = 1e3;
    vec2 n0 = vec2(1.0, 0.0);
    vec2 n1 = vec2(0.5, 0.8660254);
    vec2 n2 = vec2(-0.5, 0.8660254);
    for (int i = 0; i < 3; i++) {
      vec2 n = i == 0 ? n0 : (i == 1 ? n1 : n2);
      float a = dot(d0, n);
      float b = dot(dir, n);
      if (abs(b) > 1e-5) best = min(best, max(0.0, (sign(b) * inner - a) / b));
    }
    return best;
  }

  vec3 waxColour(vec2 p) {
    float brood = smoothstep(1.7, 0.75, length((p - uBrood.xy) / uBrood.zw));
    float t = (uSpan.x - p.y) / uSpan.y;
    float n = texture2D(uNoise, p * 6.0).r;
    vec3 c = mix(vec3(0.9, 0.76, 0.46), vec3(0.34, 0.2, 0.09), brood * (0.75 + 0.25 * n));
    c = mix(c, vec3(0.97, 0.93, 0.8), smoothstep(0.84, 0.95, t));
    return c * (0.9 + 0.2 * n);
  }

  void main() {
    vec3 p = vLocal;
    vec3 face = vec3(0.0, 0.0, 1.0);
    vec3 wax = waxColour(p.xy);
    float shade = 1.0 - 0.6 * texture2D(uShade, (p.xy - uShadeBox.xy) / uShadeBox.zw).r;
    if (vEdge > 0.5) {
      float rows = 0.5 + 0.5 * sin(p.z * 2400.0);
      gl_FragColor = vec4(hiveLit(wax * (0.7 + 0.2 * rows), normalize(vNormal), p, 0.25) * shade, 1.0);
      ${SOLID_END}
      return;
    }
    bool drone = droneArea(p.xy);
    vec4 g = drone ? uDrone : uWorker;
    float cols = drone ? 64.0 : 128.0;
    float rowsOf = drone ? 64.0 : 192.0;
    vec2 qr;
    vec2 centre;
    hexCell(g, p.xy, qr, centre);
    float col = qr.x + floor(qr.y * 0.5);
    vec4 cell = vec4(0.0);
    if (col >= 0.0 && col < cols && qr.y >= 0.0 && qr.y < rowsOf) cell = texture2D(uCells, vec2((col + 0.5) / 128.0, (g.w + qr.y + 0.5) / 256.0));
    int content = int(cell.r * 255.0 + 0.5);
    float level = cell.g;
    vec3 pollen = uPollen[int(mod(cell.b * 255.0 + 0.5, 7.0))];
    float depth = cell.a * (drone ? uDepth.y : uDepth.x);
    float w = g.x;
    float inner = 0.5 * w - 0.00028;
    vec2 d0 = p.xy - centre;
    float px = length(fwidth(p.xy));
    float fine = (1.0 - smoothstep(0.1, 0.32, px / w)) * uDetail;
    float grain = texture2D(uNoise, p.xy * 90.0).r;

    vec3 flatColour;
    vec3 fineColour;
    if (depth <= 0.0) {
      flatColour = hiveLit(wax, face, p, 0.2);
      fineColour = flatColour;
    } else {
      vec3 inside = wax * 0.55;
      vec3 V = normalize(p - uEye);
      vec2 dir = V.xy / max(-V.z, 0.12);
      float wall = toWall(d0, dir, inner);
      float bottom = depth;
      float rise = 0.0;
      if (content == 4) bottom = depth * (1.0 - 0.85 * level);
      else if (content == 6) bottom = depth * (1.0 - 0.88 * level);
      else if (content == 2) bottom = depth * (1.0 - 0.35 * level);
      bool capped = content == 3 || content == 5 || content == 7;
      vec3 look;
      vec3 average;
      if (capped) {
        float rr = clamp(hexd(d0) / inner, 0.0, 1.0);
        float dome = content == 3 ? (drone ? 0.9 : 0.45) : 0.12;
        vec3 n = normalize(vec3(d0 / inner * dome * rr, 1.0));
        vec3 cap = content == 5 ? vec3(0.94, 0.87, 0.64) : (drone ? vec3(0.6, 0.41, 0.21) : vec3(0.72, 0.51, 0.27));
        cap *= 0.85 + 0.25 * grain;
        average = hiveLit(cap * 0.92, face, p, 0.1);
        look = fine > 0.0 ? hiveLit(cap, n, p, content == 5 ? 0.35 : 0.08) : average;
        if (content == 7) {
          // A cell opening: the cap chewed away from the middle, a bee's head beneath.
          float hole = level * inner * 1.1 * (0.85 + 0.3 * texture2D(uNoise, d0 * 900.0 + centre * 37.0).r);
          float open = 1.0 - smoothstep(hole - px, hole + px, length(d0));
          float fuzz = texture2D(uNoise, d0 * 1600.0).g;
          vec3 head = mix(vec3(0.07, 0.05, 0.035), vec3(0.62, 0.46, 0.25), smoothstep(0.55, 0.85, fuzz) * 0.6);
          look = mix(look, hiveLit(head, normalize(vec3(d0 / inner, 1.0)), p, 0.6) * 0.8, open);
          average = mix(average, hiveLit(vec3(0.1, 0.07, 0.05), face, p, 0.2), level);
        }
      } else {
        average = content == 4 ? hiveLit(mix(inside, vec3(0.8, 0.52, 0.12), 0.6), face, p, 1.2)
          : content == 6 ? hiveLit(pollen * 0.8, face, p, 0.05)
          : content == 2 ? hiveLit(mix(inside, vec3(0.95, 0.92, 0.82), 0.25 + 0.4 * level), face, p, 0.2)
          : hiveLit(inside * 1.05, face, p, 0.1);
        float lit = 0.3 + 0.7 * exp(-min(wall, bottom) / 0.006);
        if (fine <= 0.0) {
          // Too far off to see into, or drawn lighter: flat, and no more worked out.
          look = average;
        } else if (wall < bottom) {
          look = hiveLit(inside, face, p, 0.05) * (0.25 + 0.75 * exp(-wall / 0.004));
        } else {
          vec2 dB = d0 + dir * bottom;
          vec3 b = inside * 0.85;
          float gloss = 0.1;
          if (content == 1) {
            // An egg: a tiny white grain standing on end at the bottom.
            float egg = 1.0 - smoothstep(0.00028, 0.00042, length(dB - vec2(0.0, 0.00008)));
            b = mix(b, vec3(0.97, 0.96, 0.9) * 1.4, egg);
          } else if (content == 2) {
            // A larva curled in a C in its milky food.
            float r = mix(0.0008, 0.0021, level);
            float ring = 1.0 - smoothstep(r * 0.32, r * 0.42, abs(length(dB) - r * 0.6));
            float gap = smoothstep(0.2, 0.6, abs(atan(dB.y, dB.x) - 1.2 - level * 2.0));
            b = mix(mix(b, vec3(0.93, 0.9, 0.78), 0.55), vec3(0.98, 0.96, 0.88) * 1.25, ring * gap);
            gloss = 0.9;
          } else if (content == 4) {
            // Nectar: a clear amber pool, the cell seen through it.
            b = mix(inside, vec3(0.82, 0.55, 0.14), 0.65) * 0.9;
            gloss = 2.4;
          } else if (content == 6) {
            b = pollen * (0.72 + 0.4 * texture2D(uNoise, dB * 2400.0 + centre * 19.0).r);
            gloss = 0.05;
          }
          look = hiveLit(b, face, p, gloss) * lit;
        }
      }
      float wallTop = smoothstep(inner - px * 0.7, inner + px * 0.7, hexd(d0));
      vec3 rim = hiveLit(wax * 1.06, face, p, 0.35);
      fineColour = mix(look, rim, wallTop);
      flatColour = mix(average, rim, 0.25);
    }
    gl_FragColor = vec4(mix(flatColour, fineColour, fine) * shade, 1.0);
    ${SOLID_END}
  }
`;

const BEE_VERTEX = /* glsl */ `
  #include <clipping_planes_pars_vertex>
  uniform float uTime;
  attribute float aPart;
  attribute vec3 aPivot;
  attribute vec3 aCentre;
  attribute vec2 aMove;
  attribute vec4 aState;
  attribute vec4 aLoad;
  varying vec3 vLocal;
  varying vec3 vNormal;
  varying vec3 vBody;
  varying float vPart;
  varying vec4 vLoad;

  mat3 rotX(float a) { float c = cos(a); float s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
  mat3 rotY(float a) { float c = cos(a); float s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }

  void main() {
    vec3 p = position;
    vec3 n = normal;
    float t = uTime + aState.w;
    int part = int(aPart + 0.5);
    if (part == 2) {
      // The abdomen: raised to fan, pumping as she breathes, wagged in the dance.
      mat3 r = rotX(-aLoad.z * 0.45 + 0.035 * sin(t * 2.6)) * rotY(aState.y * 0.32 * sin(uTime * 81.7 + aState.w));
      p = aPivot + r * (p - aPivot);
      n = r * n;
    } else if (part == 3 || part == 6) {
      // The legs, stepping tripod by tripod, a basket of pollen on each hind leg.
      float k = t * 11.0 + aMove.x;
      mat3 r = rotY(aState.z * 0.35 * sin(k) * aMove.y);
      if (part == 6) p = aCentre + (p - aCentre) * aLoad.x;
      p = aPivot + r * (p - aPivot);
      n = r * n;
      p.y += aState.z * 0.00035 * max(0.0, cos(k)) * aMove.y;
    } else if (part == 4) {
      mat3 r = rotX(0.18 * sin(t * 5.3 + aMove.x)) * rotY(0.12 * sin(t * 3.7 + aMove.x * 2.0));
      p = aPivot + r * (p - aPivot);
      n = r * n;
    }
    mat3 wag = rotY(aState.y * 0.1 * sin(uTime * 81.7 + aState.w));
    p = wag * p;
    n = wag * n;
    vBody = position;
    vec4 local = instanceMatrix * vec4(p, 1.0);
    vLocal = local.xyz;
    vNormal = normalize(mat3(instanceMatrix) * n);
    vPart = aPart;
    vLoad = aLoad;
    vec4 mvPosition = modelViewMatrix * local;
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }
`;

const BEE_FRAGMENT = /* glsl */ `
  #include <clipping_planes_pars_fragment>
  ${HIVE_GLSL}
  uniform float uCaste;
  uniform vec2 uAbdomen;
  uniform float uRoom;
  uniform vec3 uPollen[7];
  varying vec3 vLocal;
  varying vec3 vNormal;
  varying vec3 vBody;
  varying float vPart;
  varying vec4 vLoad;

  void main() {
    #include <clipping_planes_fragment>
    vec3 n = normalize(vNormal);
    vec3 p = vLocal;
    vec3 v = normalize(uEye - p);
    int part = int(vPart + 0.5);
    vec3 albedo = vec3(0.1, 0.07, 0.05);
    float gloss = 0.15;
    float hair = 0.0;
    vec3 hairColour = vec3(0.84, 0.66, 0.38);
    float grain = texture2D(uNoise, vBody.xy * 700.0 + vBody.z * 430.0).r;
    if (part == 2) {
      float s = clamp((uAbdomen.x - vBody.z) / (uAbdomen.x - uAbdomen.y), 0.0, 1.0);
      float band = smoothstep(0.55, 0.78, fract(s * 6.0));
      if (uCaste < 0.5) {
        vec3 amber = vec3(0.72, 0.46, 0.14);
        vec3 brown = vec3(0.13, 0.08, 0.04);
        albedo = mix(mix(brown, amber, 1.0 - smoothstep(0.4, 0.72, s)), brown, band);
        hair = 0.4 * (1.0 - band);
        hairColour = vec3(0.84, 0.64, 0.34);
        gloss = 0.35;
      } else if (uCaste < 1.5) {
        albedo = mix(vec3(0.64, 0.34, 0.1), vec3(0.2, 0.1, 0.04), band * 0.6 + smoothstep(0.7, 1.0, s) * 0.5);
        gloss = 0.9;
        hair = 0.06;
      } else {
        albedo = mix(vec3(0.16, 0.1, 0.05), vec3(0.08, 0.05, 0.03), band);
        hair = 0.55 * (1.0 - band) * (1.0 - smoothstep(0.78, 1.0, s));
        hairColour = vec3(0.72, 0.54, 0.3);
        gloss = 0.3;
      }
    } else if (part == 1) {
      albedo = vec3(0.11, 0.075, 0.045);
      hair = uCaste > 1.5 ? 0.8 : (uCaste > 0.5 ? 0.35 : 0.72);
      hairColour = vec3(0.8, 0.62, 0.36);
    } else if (part == 0) {
      albedo = vec3(0.09, 0.065, 0.045);
      hair = 0.3;
    } else if (part == 5) {
      albedo = vec3(0.05, 0.045, 0.04) * (0.8 + 0.4 * grain);
      gloss = 1.6;
    } else if (part == 3) {
      albedo = vec3(0.1, 0.07, 0.04);
      hair = 0.15;
    } else if (part == 4) {
      albedo = vec3(0.07, 0.05, 0.03);
    } else {
      albedo = uPollen[int(vLoad.y + 0.5)] * (0.75 + 0.4 * grain);
      gloss = 0.08;
    }
    float rim = pow(1.0 - abs(dot(n, v)), 1.8);
    albedo = mix(albedo, hairColour, clamp(hair * (0.3 + 0.7 * rim) * (0.6 + 0.7 * grain), 0.0, 1.0));
    float room = max(uRoom, smoothstep(-0.02, 0.12, p.z));
    vec3 c = mix(hiveLit(albedo, n, p, gloss), roomLit(albedo, n, p, gloss), room);
    gl_FragColor = vec4(c, 1.0);
    ${SOLID_END}
  }
`;

const WING_VERTEX = /* glsl */ `
  #include <clipping_planes_pars_vertex>
  uniform float uTime;
  attribute vec2 aWing;
  attribute vec3 aPivot;
  attribute vec4 aState;
  attribute vec4 aLoad;
  varying vec2 vUv;
  varying vec3 vLocal;
  varying float vBlur;

  mat3 rotY(float a) { float c = cos(a); float s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
  mat3 rotZ(float a) { float c = cos(a); float s = sin(a); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }

  void main() {
    float side = aWing.x;
    float wing = aState.x;
    float spread = wing * mix(0.55, 1.35, aLoad.w) + aState.y * 0.12;
    // Some 230 beats a second: drawn at whatever point of the beat each frame falls on, a blur.
    float flap = wing * 0.9 * sin(uTime * 1445.0 + aState.w * 7.0 + aWing.y * 0.6) + aState.y * 0.25 * sin(uTime * 400.0 + aState.w);
    vec3 q = rotZ(side * flap) * (rotY(-side * spread) * (position - aPivot));
    vec4 local = instanceMatrix * vec4(aPivot + q, 1.0);
    vLocal = local.xyz;
    vUv = uv;
    vBlur = max(wing, aState.y);
    vec4 mvPosition = modelViewMatrix * local;
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }
`;

const WING_FRAGMENT = /* glsl */ `
  #include <clipping_planes_pars_fragment>
  ${HIVE_GLSL}
  uniform float uRoom;
  varying vec2 vUv;
  varying vec3 vLocal;
  varying float vBlur;

  float vein(vec2 uv) {
    float v = 1.0 - smoothstep(0.0, 0.05, uv.y);
    v = max(v, (1.0 - smoothstep(0.0, 0.03, abs(uv.y - 0.3 - 0.1 * uv.x))) * step(uv.x, 0.78));
    v = max(v, (1.0 - smoothstep(0.0, 0.025, abs(uv.y - 0.56 + 0.16 * uv.x))) * step(uv.x, 0.62));
    v = max(v, (1.0 - smoothstep(0.0, 0.025, abs(uv.x - 0.45 - 0.2 * uv.y))) * step(uv.y, 0.62));
    v = max(v, (1.0 - smoothstep(0.0, 0.025, abs(uv.x - 0.63 + 0.12 * uv.y))) * step(uv.y, 0.5));
    v = max(v, (1.0 - smoothstep(0.0, 0.03, uv.x)));
    return v;
  }

  void main() {
    #include <clipping_planes_fragment>
    float v = vein(vUv);
    float alpha = mix(0.17, 0.72, v);
    vec3 c = mix(vec3(0.82, 0.8, 0.76), vec3(0.22, 0.15, 0.08), v);
    vec3 toEye = normalize(uEye - vLocal);
    c += (0.5 + 0.5 * cos(6.2832 * (vec3(0.0, 0.33, 0.67) + vUv.x * 0.8 + toEye.y * 1.5))) * 0.12 * (1.0 - v);
    float lit = mix(holeLit(vLocal), 1.0, max(uRoom, smoothstep(-0.02, 0.12, vLocal.z)));
    c *= 0.2 + 0.95 * lit;
    alpha *= mix(1.0, 0.4, vBlur);
    gl_FragColor = vec4(c, alpha);
    ${SOLID_END}
  }
`;

/** A ring of light on a comb, round a bee: the chosen one, or the queen in a hint. */
const RING_VERTEX = /* glsl */ `
  varying vec2 vXY;
  void main() {
    vXY = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RING_FRAGMENT = /* glsl */ `
  uniform vec3 uColour;
  uniform float uStrength;
  uniform float uTime;
  varying vec2 vXY;
  void main() {
    float r = length(vXY);
    float ring = smoothstep(0.62, 0.8, r) * (1.0 - smoothstep(0.86, 1.0, r));
    float glow = (1.0 - smoothstep(0.0, 1.0, r)) * 0.18;
    float pulse = 0.75 + 0.25 * sin(uTime * 5.0);
    gl_FragColor = vec4(uColour * (ring + glow) * uStrength * pulse, 1.0);
  }
`;

// ------------------------------------------------------------ the hive drawn

/** Added light: over the camera's picture as well, it adds its colour and leaves the canvas's alpha alone. */
function asLight(THREE) {
  return {
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  };
}

/** Drawn only where the hole has marked the stencil. */
function throughTheHole(THREE) {
  return {
    stencilWrite: true, stencilRef: HOLE_MARK, stencilFunc: THREE.EqualStencilFunc,
    stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.KeepStencilOp,
  };
}

const CASTE_NUMBER = { worker: 0, queen: 1, drone: 2 };
const CASTE_ORDER = ['worker', 'drone', 'queen'];

/**
 * The hive drawn: `root` is what the page holds (the hive's own axes, its
 * origin at the middle of the hole on the wall's face); everything is in it.
 */
export class BeeHive {
  constructor(THREE, { detail = 'full', most = 520 } = {}) {
    this.THREE = THREE;
    this.detail = detail;
    this.time = 0;
    this.chosen = null;
    this.cell = null;
    this.hint = null;
    this.inside = false;
    this.root = new THREE.Group();
    this.root.name = 'quar-bees';
    this.root.visible = false;
    this.noise = noiseTexture(THREE);
    this.uniforms = {
      uEye: { value: new THREE.Vector3(0, 0, 1) },
      uTime: { value: 0 },
      uNoise: { value: this.noise },
      uHole: { value: new THREE.Vector2(HOLE.rx, HOLE.ry) },
      uJag: { value: Array.from({ length: 6 }, (_, i) => new THREE.Vector3(...(HOLE.jag[i] || [0, 0, 0]))) },
    };
    this.pollen = POLLEN.map((c) => new THREE.Color(c[0], c[1], c[2]));
    this.throughMaterials = [];
    this.clipInside = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0);
    this.clipOutside = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);

    // The hole on the wall's face: it marks the stencil, nothing else.
    const shape = new THREE.Shape(holeOutline(128).map(([x, y]) => new THREE.Vector2(x, y)));
    this.mask = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({
      colorWrite: false, depthWrite: false, side: THREE.DoubleSide,
      stencilWrite: true, stencilRef: HOLE_MARK, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp,
    }));
    this.mask.renderOrder = ORDER.mask;
    this.mask.name = 'quar-bees-hole';
    this.root.add(this.mask);

    this.cavity = new THREE.Mesh(cavityGeometry(THREE), this.through(new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: CAVITY_VERTEX, fragmentShader: CAVITY_FRAGMENT, side: THREE.DoubleSide,
    })));
    this.cavity.renderOrder = ORDER.cavity;
    this.root.add(this.cavity);

    this.rim = new THREE.Mesh(rimGeometry(THREE), new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: RIM_VERTEX, fragmentShader: RIM_FRAGMENT, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    this.rim.renderOrder = ORDER.rim;
    this.root.add(this.rim);

    this.combs = [];
    this.bees = {};
    this.wings = {};
    this.roomBees = {};
    this.roomWings = {};
    this.most = most;
    for (const caste of CASTE_ORDER) {
      const count = caste === 'queen' ? 1 : caste === 'drone' ? 48 : most;
      this.bees[caste] = this.beeMesh(caste, count, false, false);
      this.wings[caste] = this.wingMesh(caste, count, false, false);
      if (caste !== 'queen') {
        this.roomBees[caste] = this.beeMesh(caste, 32, true, false);
        this.roomWings[caste] = this.wingMesh(caste, 32, true, false);
      }
    }

    // The close-up: each kind finely made, one of them shown.
    this.closeUp = new THREE.Group();
    this.closeUp.visible = false;
    this.closeBees = {};
    this.closeWings = {};
    for (const caste of CASTE_ORDER) {
      this.closeBees[caste] = this.beeMesh(caste, 1, false, true);
      this.closeWings[caste] = this.wingMesh(caste, 1, false, true);
      this.closeUp.add(this.closeBees[caste], this.closeWings[caste]);
    }
    this.root.add(this.closeUp);
    this.closeTurn = 0;
    const leaderGeometry = new THREE.BufferGeometry();
    leaderGeometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0], 3));
    this.leader = new THREE.Line(leaderGeometry, new THREE.LineBasicMaterial({ color: 0xc9b6ff, transparent: true, opacity: 0.7, depthTest: false, depthWrite: false }));
    this.leader.renderOrder = ORDER.leader;
    this.leader.frustumCulled = false;
    this.leader.visible = false;
    this.root.add(this.leader);

    // Rings on the comb: round the bee chosen, and round the queen when a hint shows her.
    this.chosenRing = this.ring(0xc9b6ff, 1.2);
    this.hintRing = this.ring(0xffb547, 1.4);
    // The cell chosen, outlined.
    const corners = [];
    for (let i = 0; i < 6; i += 1) {
      const a = Math.PI / 2 + (i * Math.PI) / 3;
      corners.push(Math.cos(a) / Math.sqrt(3), Math.sin(a) / Math.sqrt(3), 0);
    }
    const hexGeometry = new THREE.BufferGeometry();
    hexGeometry.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
    this.cellMark = new THREE.LineLoop(hexGeometry, this.through(new THREE.LineBasicMaterial({ color: 0xd8c8ff, transparent: true, depthWrite: false })));
    this.cellMark.renderOrder = ORDER.marks;
    this.cellMark.visible = false;
    this.root.add(this.cellMark);

    this.instanceMatrix = new THREE.Matrix4();
    this.inverse = new THREE.Matrix4();
    this.eyeWorld = new THREE.Vector3();
    this.eye = [0, 0, 1];
    this.cellsSent = [];
    this.shadeSent = 0;
    this.drawn = { inside: 0, room: 0 };
  }

  /** A material drawn through the hole only (and switched off while the eye is in the hole itself). */
  through(material) {
    Object.assign(material, throughTheHole(this.THREE));
    this.throughMaterials.push(material);
    return material;
  }

  beeMesh(caste, count, room, fine) {
    const { THREE } = this;
    const geometry = beeGeometry(THREE, caste, fine);
    geometry.setAttribute('aState', new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aLoad', new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage));
    const material = new THREE.ShaderMaterial({
      uniforms: {
        ...this.uniforms,
        uCaste: { value: CASTE_NUMBER[caste] },
        uAbdomen: { value: new THREE.Vector2(...abdomenSpan(caste)) },
        uRoom: { value: fine ? 1 : 0 },
        uPollen: { value: this.pollen },
      },
      vertexShader: BEE_VERTEX,
      fragmentShader: BEE_FRAGMENT,
      side: THREE.DoubleSide,
      clipping: !fine,
      clippingPlanes: fine ? null : [room ? this.clipOutside : this.clipInside],
    });
    if (!room && !fine) this.through(material);
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.renderOrder = fine ? ORDER.closeUp : room ? ORDER.roomBees : ORDER.bees;
    mesh.name = `quar-bees-${caste}${fine ? '-close' : room ? '-room' : ''}`;
    if (!fine) this.root.add(mesh);
    return mesh;
  }

  wingMesh(caste, count, room, fine) {
    const { THREE } = this;
    const geometry = wingGeometry(THREE, caste, fine);
    const bodies = (fine ? this.closeBees : room ? this.roomBees : this.bees)[caste];
    // The wings move with the body: they share its state.
    geometry.setAttribute('aState', bodies.geometry.getAttribute('aState'));
    geometry.setAttribute('aLoad', bodies.geometry.getAttribute('aLoad'));
    const material = new THREE.ShaderMaterial({
      uniforms: { ...this.uniforms, uRoom: { value: fine ? 1 : 0 } },
      vertexShader: WING_VERTEX,
      fragmentShader: WING_FRAGMENT,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      clipping: !fine,
      clippingPlanes: fine ? null : [room ? this.clipOutside : this.clipInside],
    });
    if (!room && !fine) this.through(material);
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.instanceMatrix = bodies.instanceMatrix;
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.renderOrder = fine ? ORDER.closeWings : room ? ORDER.roomWings : ORDER.wings;
    mesh.name = `quar-bees-${caste}-wings${fine ? '-close' : room ? '-room' : ''}`;
    if (!fine) this.root.add(mesh);
    return mesh;
  }

  ring(colour, strength) {
    const { THREE } = this;
    const mesh = new THREE.Mesh(new THREE.CircleGeometry(1, 40), this.through(new THREE.ShaderMaterial({
      uniforms: { uColour: { value: new THREE.Color(colour) }, uStrength: { value: strength }, uTime: this.uniforms.uTime },
      vertexShader: RING_VERTEX,
      fragmentShader: RING_FRAGMENT,
      ...asLight(THREE),
    })));
    mesh.renderOrder = ORDER.marks;
    mesh.visible = false;
    this.root.add(mesh);
    return mesh;
  }

  /** The combs, from the colony's: their faces and edges, and the pictures of their cells and of the bees' shade on them. */
  makeCombs(colony) {
    const { THREE } = this;
    const before = this.combs;
    for (const old of before) this.root.remove(old.mesh);
    this.throughMaterials = this.throughMaterials.filter((one) => !before.some((old) => old.mesh.material === one));
    this.combs = colony.combs.map((comb) => {
      const cells = new THREE.DataTexture(comb.cells, TEX.width, TEX.height, THREE.RGBAFormat);
      cells.magFilter = THREE.NearestFilter;
      cells.minFilter = THREE.NearestFilter;
      cells.generateMipmaps = false;
      cells.needsUpdate = true;
      const shadeData = new Uint8Array(SHADE.width * SHADE.height);
      const shade = new THREE.DataTexture(shadeData, SHADE.width, SHADE.height, THREE.RedFormat);
      shade.magFilter = THREE.LinearFilter;
      shade.minFilter = THREE.LinearFilter;
      shade.needsUpdate = true;
      const box = [comb.cx - SHADE.halfWidth, comb.top - SHADE.length, SHADE.halfWidth * 2, SHADE.length];
      const material = this.through(new THREE.ShaderMaterial({
        uniforms: {
          ...this.uniforms,
          uCells: { value: cells },
          uShade: { value: shade },
          uShadeBox: { value: new THREE.Vector4(...box) },
          uWorker: { value: new THREE.Vector4(comb.worker.w, comb.worker.x0, comb.worker.y0, comb.worker.row0) },
          uDrone: { value: new THREE.Vector4(comb.drone.w, comb.drone.x0, comb.drone.y0, comb.drone.row0) },
          uDrones: { value: new THREE.Vector4(comb.drones.side, comb.drones.x, comb.drones.top, comb.z) },
          uBrood: { value: new THREE.Vector4(comb.brood.x, comb.brood.y, comb.brood.rx, comb.brood.ry) },
          uSpan: { value: new THREE.Vector2(comb.top, comb.length) },
          uDepth: { value: new THREE.Vector2(CELL_DEPTH.worker, CELL_DEPTH.drone) },
          uPollen: { value: this.pollen },
          uDetail: { value: this.detail === 'lite' ? 0 : 1 },
        },
        vertexShader: COMB_VERTEX,
        fragmentShader: COMB_FRAGMENT,
        side: THREE.DoubleSide,
      }));
      const mesh = new THREE.Mesh(combGeometry(THREE, comb), material);
      mesh.renderOrder = ORDER.combs;
      mesh.name = `quar-bees-comb-${comb.index}`;
      this.root.add(mesh);
      return { comb, mesh, cells, shade, shadeData, box, accumulate: new Float32Array(SHADE.width * SHADE.height), version: comb.version, sentAt: -1 };
    });
    // The old ones let go only once the new have been drawn: a program that no
    // material uses is thrown away, and would be compiled again.
    const [first] = this.combs;
    if (!before.length || !first) return;
    first.mesh.onAfterRender = () => {
      first.mesh.onAfterRender = () => {};
      for (const old of before) {
        old.mesh.geometry.dispose();
        old.mesh.material.dispose();
        old.cells.dispose();
        old.shade.dispose();
      }
    };
  }

  /** Lighter drawing for a slow phone: cells drawn flat, without looking into them (a uniform: nothing to compile). */
  setDetail(detail) {
    this.detail = detail;
    for (const { mesh } of this.combs) mesh.material.uniforms.uDetail.value = detail === 'lite' ? 0 : 1;
  }

  /** Where the eye is in the hive's axes, from a camera. */
  eyeIn(camera) {
    this.root.updateMatrixWorld(true);
    camera.getWorldPosition(this.eyeWorld);
    this.inverse.copy(this.root.matrixWorld).invert();
    this.eyeWorld.applyMatrix4(this.inverse);
    this.eye = [this.eyeWorld.x, this.eyeWorld.y, this.eyeWorld.z];
    // The way from the eye to where the close-up is to be seen, in the hive's axes.
    camera.updateMatrixWorld();
    const seen = new this.THREE.Vector3(0, CLOSE_UP_SEEN_UP, 0.5).unproject(camera).applyMatrix4(this.inverse);
    this.closeWay = normalised([seen.x - this.eye[0], seen.y - this.eye[1], seen.z - this.eye[2]]);
    return this.eye;
  }

  /** A line of sight in the world (origin and direction, Vector3s) in the hive's axes, as arrays. */
  lineInHive(origin, direction) {
    this.root.updateMatrixWorld(true);
    this.inverse.copy(this.root.matrixWorld).invert();
    const o = origin.clone().applyMatrix4(this.inverse);
    const d = direction.clone().transformDirection(this.inverse);
    return { origin: [o.x, o.y, o.z], direction: [d.x, d.y, d.z] };
  }

  /** A point of the hive in the world. */
  toWorld(point) {
    return new this.THREE.Vector3(...point).applyMatrix4(this.root.matrixWorld);
  }

  /** The bee shown close up (an id), or none. */
  choose(id) {
    this.chosen = id ?? null;
    this.closeTurn = 0;
  }

  /** The cell outlined (as `Colony.cellAlong` gives it), or none. */
  markCell(found) {
    this.cell = found ?? null;
  }

  /** The queen shown by a ring (after the second hint), or not. */
  showQueen(on) {
    this.hint = on ? 'queen' : null;
  }

  /** Every frame: the colony as it stands, drawn where the camera sees it. */
  update(dt, colony, camera) {
    if (!this.combs.length) this.makeCombs(colony);
    this.time += dt;
    this.uniforms.uTime.value = this.time;
    const eye = this.eyeIn(camera);
    this.uniforms.uEye.value.set(eye[0], eye[1], eye[2]);
    this.setInside(eye[2] < 0.02 && insideHole(eye[0], eye[1], 0.1));
    // The wall's face, in the world: behind it the cavity, in front of it the room.
    const m = this.root.matrixWorld.elements;
    const out = new this.THREE.Vector3(m[8], m[9], m[10]).normalize();
    const at = new this.THREE.Vector3(m[12], m[13], m[14]);
    this.clipInside.normal.copy(out).negate();
    this.clipInside.constant = out.dot(at);
    this.clipOutside.normal.copy(out);
    this.clipOutside.constant = -out.dot(at);
    this.sendCells();
    this.drawBees(colony);
    this.drawCloseUp(colony, dt);
    this.drawMarks(colony);
  }

  /** With the eye in the hole itself, the stencil would hide what is all round it. */
  setInside(inside) {
    if (inside === this.inside) return;
    this.inside = inside;
    for (const material of this.throughMaterials) material.stencilFunc = inside ? this.THREE.AlwaysStencilFunc : this.THREE.EqualStencilFunc;
  }

  sendCells() {
    for (const entry of this.combs) {
      if (entry.version !== entry.comb.version && this.time - entry.sentAt >= CELLS_EVERY_S) {
        entry.version = entry.comb.version;
        entry.sentAt = this.time;
        entry.cells.needsUpdate = true;
      }
    }
  }

  /** The bees' shade on each comb: a soft dark under each one standing on it. */
  shadeCombs(colony) {
    if (this.time - this.shadeSent < SHADE_EVERY_S) return;
    this.shadeSent = this.time;
    for (const entry of this.combs) entry.accumulate.fill(0);
    for (const bee of colony.bees) {
      if (bee.flight || bee.away || bee.festoon) continue;
      const entry = this.combs[bee.comb];
      if (!entry) continue;
      const [x0, y0, w, h] = entry.box;
      const fx = ((bee.x - x0) / w) * SHADE.width;
      const fy = ((bee.y - y0) / h) * SHADE.height;
      const reach = CASTES[bee.caste].length / 0.013;
      const sx = (0.0042 * reach * SHADE.width) / w;
      const sy = (0.0042 * reach * SHADE.height) / h;
      for (let ty = Math.floor(fy - 2 * sy); ty <= Math.ceil(fy + 2 * sy); ty += 1) {
        if (ty < 0 || ty >= SHADE.height) continue;
        for (let tx = Math.floor(fx - 2 * sx); tx <= Math.ceil(fx + 2 * sx); tx += 1) {
          if (tx < 0 || tx >= SHADE.width) continue;
          const u = (tx + 0.5 - fx) / sx;
          const v = (ty + 0.5 - fy) / sy;
          entry.accumulate[ty * SHADE.width + tx] += Math.exp(-0.5 * (u * u + v * v)) * 0.8;
        }
      }
    }
    for (const entry of this.combs) {
      for (let i = 0; i < entry.accumulate.length; i += 1) entry.shadeData[i] = Math.min(255, Math.round(entry.accumulate[i] * 255));
      entry.shade.needsUpdate = true;
    }
  }

  /** Each bee's place, turn, size and state, into the meshes of her kind. */
  drawBees(colony) {
    this.shadeCombs(colony);
    const counts = { worker: 0, drone: 0, queen: 0 };
    const roomCounts = { worker: 0, drone: 0 };
    for (const bee of colony.bees) {
      if (bee.away) continue;
      const pose = colony.pose(bee);
      if (!pose || pose.size <= 0.01) continue;
      const flying = Boolean(bee.flight);
      const mesh = this.bees[bee.caste];
      if (counts[bee.caste] < mesh.instanceMatrix.count) {
        this.writeBee(mesh, counts[bee.caste], pose, bee, flying);
        counts[bee.caste] += 1;
      }
      // A flying bee in front of the wall, or about to be, is drawn in the room as well.
      if (flying && pose.position[2] > -0.02 && this.roomBees[bee.caste]) {
        const room = this.roomBees[bee.caste];
        if (roomCounts[bee.caste] < room.instanceMatrix.count) {
          this.writeBee(room, roomCounts[bee.caste], pose, bee, true);
          roomCounts[bee.caste] += 1;
        }
      }
    }
    for (const caste of CASTE_ORDER) {
      this.finish(this.bees[caste], this.wings[caste], counts[caste]);
      if (this.roomBees[caste]) this.finish(this.roomBees[caste], this.roomWings[caste], roomCounts[caste]);
    }
    this.drawn = {
      inside: counts.worker + counts.drone + counts.queen,
      room: roomCounts.worker + roomCounts.drone,
      workers: counts.worker,
      drones: counts.drone,
      queens: counts.queen,
    };
  }

  finish(bodies, wings, count) {
    bodies.count = count;
    wings.count = count;
    bodies.instanceMatrix.needsUpdate = true;
    bodies.geometry.getAttribute('aState').needsUpdate = true;
    bodies.geometry.getAttribute('aLoad').needsUpdate = true;
  }

  /** One bee into a mesh: her axes (x across, y up out of her back, z ahead), and her state. */
  writeBee(mesh, i, pose, bee, flying, size = pose.size) {
    const f = pose.forward;
    const u = pose.up;
    let x = cross(u, f);
    x = normalised(x);
    const y = cross(f, x);
    const e = mesh.instanceMatrix.array;
    const o = i * 16;
    const p = pose.position;
    e[o] = x[0] * size; e[o + 1] = x[1] * size; e[o + 2] = x[2] * size; e[o + 3] = 0;
    e[o + 4] = y[0] * size; e[o + 5] = y[1] * size; e[o + 6] = y[2] * size; e[o + 7] = 0;
    e[o + 8] = f[0] * size; e[o + 9] = f[1] * size; e[o + 10] = f[2] * size; e[o + 11] = 0;
    e[o + 12] = p[0]; e[o + 13] = p[1]; e[o + 14] = p[2]; e[o + 15] = 1;
    const state = mesh.geometry.getAttribute('aState').array;
    const load = mesh.geometry.getAttribute('aLoad').array;
    state[i * 4] = bee.wing;
    state[i * 4 + 1] = bee.waggle;
    state[i * 4 + 2] = flying ? 0 : bee.walking;
    state[i * 4 + 3] = bee.phase;
    load[i * 4] = bee.pollen;
    load[i * 4 + 1] = bee.pollenHue;
    load[i * 4 + 2] = bee.raise;
    load[i * 4 + 3] = flying ? 1 : 0;
  }

  /** The chosen bee, large, turning slowly in the room between her and the eye. */
  drawCloseUp(colony, dt) {
    const bee = this.chosen !== null ? colony.byId(this.chosen) : null;
    for (const caste of CASTE_ORDER) {
      this.closeBees[caste].count = 0;
      this.closeWings[caste].count = 0;
    }
    if (!bee || bee.away) {
      this.closeUp.visible = false;
      this.leader.visible = false;
      return;
    }
    const pose = colony.pose(bee);
    const eye = this.eye;
    const to = sub(pose.position, eye);
    // Seen in the upper middle of the view, between the eye and the wall, and never behind the wall's face.
    const dir = this.closeWay || normalised(to);
    let reach = Math.min(CLOSE_UP_FROM_EYE, Math.hypot(...to) * 0.6);
    if (dir[2] < -1e-3) reach = Math.min(reach, Math.max(0.08, (eye[2] - 0.07) / -dir[2]));
    const at = add(eye, scale(dir, reach));
    const longest = Math.min(CLOSE_UP_LONGEST, Math.max(0.02, CLOSE_UP_SHARE * reach));
    const size = longest / (CASTES[bee.caste].length * 1.05);
    this.closeTurn += dt * CLOSE_UP_TURN;
    const toEye = normalised(sub(eye, at));
    const up = normalised(add([0, 1, 0], scale([toEye[0], 0, toEye[2]], 0.5)));
    let forward = [Math.sin(this.closeTurn), 0, Math.cos(this.closeTurn)];
    forward = normalised(sub(forward, scale(up, forward[0] * up[0] + forward[1] * up[1] + forward[2] * up[2])));
    const mesh = this.closeBees[bee.caste];
    this.writeBee(mesh, 0, { position: at, forward, up }, { ...bee, wing: 0, waggle: 0, walking: 0.35, raise: 0 }, false, size);
    mesh.count = 1;
    this.closeWings[bee.caste].count = 1;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.geometry.getAttribute('aState').needsUpdate = true;
    mesh.geometry.getAttribute('aLoad').needsUpdate = true;
    this.closeUp.visible = true;
    // A fine line from the close-up down to the bee herself.
    const line = this.leader.geometry.getAttribute('position');
    const below = add(at, [0, -longest * 0.45, 0]);
    line.setXYZ(0, below[0], below[1], below[2]);
    line.setXYZ(1, pose.position[0], pose.position[1], pose.position[2]);
    line.needsUpdate = true;
    this.leader.visible = true;
    this.closeAt = { position: at, size, longest, caste: bee.caste, id: bee.id };
  }

  drawMarks(colony) {
    const bee = this.chosen !== null ? colony.byId(this.chosen) : null;
    this.place(this.chosenRing, bee, colony, 0.75);
    this.place(this.hintRing, this.hint === 'queen' ? colony.queen : null, colony, 1.05);
    if (this.cell) {
      const comb = colony.combs[this.cell.comb];
      const { cell } = this.cell;
      this.cellMark.position.set(cell.x, cell.y, comb.face + 0.0006);
      this.cellMark.scale.setScalar(cell.grid.w);
      this.cellMark.visible = true;
    } else {
      this.cellMark.visible = false;
    }
  }

  place(ring, bee, colony, share) {
    if (!bee || bee.flight || bee.away || bee.festoon) {
      ring.visible = false;
      return;
    }
    const comb = colony.combs[bee.comb];
    ring.position.set(bee.x, bee.y, comb.face + 0.0005);
    ring.scale.setScalar(CASTES[bee.caste].length * share);
    ring.visible = true;
  }

  /**
   * Everything compiled and drawn once, here and now: on the start screen,
   * so that opening the wall later costs nothing. Every part is shown a
   * step ahead of the camera, close-ups and marks included.
   */
  warmUp(renderer, scene, camera, colony) {
    if (!this.combs.length) this.makeCombs(colony);
    const { THREE } = this;
    const place = [this.root.position.clone(), this.root.quaternion.clone(), this.root.scale.clone(), this.root.visible];
    camera.updateMatrixWorld();
    this.root.position.copy(new THREE.Vector3(0, 0, -1.2).applyMatrix4(camera.matrixWorld));
    this.root.quaternion.copy(camera.getWorldQuaternion(new THREE.Quaternion()));
    this.root.scale.setScalar(1);
    this.root.visible = true;
    this.root.updateMatrixWorld(true);
    const chosen = this.chosen;
    const hint = this.hint;
    const cell = this.cell;
    try {
      const worker = colony.bees.find((bee) => bee.caste === 'worker' && !bee.flight);
      this.chosen = worker ? worker.id : null;
      this.hint = 'queen';
      const found = colony.cellAlong([0, 0, 1], [0.01, -0.05, -1]);
      this.cell = found;
      // A forager in the room for a moment, so that the room's copies are drawn too.
      const flyer = colony.bees.find((bee) => bee.forager);
      const keep = flyer && { flight: flyer.flight };
      if (flyer) flyer.flight = { pose: { position: [0, 0, 0.2], forward: [0, 0, 1], up: [0, 1, 0], size: 1 } };
      this.update(0.016, colony, camera);
      for (const caste of CASTE_ORDER) {
        // Every close-up kind, not only the chosen one's.
        this.closeBees[caste].count = 1;
        this.closeWings[caste].count = 1;
      }
      renderer.compile(scene, camera);
      renderer.render(scene, camera);
      if (flyer) flyer.flight = keep.flight;
    } finally {
      this.chosen = chosen;
      this.hint = hint;
      this.cell = cell;
      this.root.position.copy(place[0]);
      this.root.quaternion.copy(place[1]);
      this.root.scale.copy(place[2]);
      this.root.visible = place[3];
      this.root.updateMatrixWorld(true);
      renderer.clear();
    }
  }

  /** After the graphics context comes back: every picture sent again. */
  repaint() {
    this.noise.needsUpdate = true;
    for (const entry of this.combs) {
      entry.cells.needsUpdate = true;
      entry.shade.needsUpdate = true;
    }
  }

  state() {
    return {
      shown: this.root.visible,
      inside: this.inside,
      detail: this.detail,
      drawn: { ...this.drawn },
      chosen: this.chosen,
      closeUp: this.closeUp.visible ? { ...this.closeAt } : null,
      cell: this.cell ? { comb: this.cell.comb, x: this.cell.cell.x, y: this.cell.cell.y, content: this.cell.cell.content } : null,
      hint: this.hint,
      eye: [...this.eye],
    };
  }
}

/** The outline the ring shows before the wall is opened: the hole's own shape, on the wall's face. */
export function holeMark(THREE, { dashed = false } = {}) {
  const points = holeOutline(96).map(([x, y]) => new THREE.Vector3(x, y, 0.001));
  points.push(points[0].clone());
  const geometry = new THREE.BufferGeometry().setFromPoints(points);
  const material = dashed
    ? new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 0.025, gapSize: 0.018, transparent: true, opacity: 0.9, depthTest: false })
    : new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthTest: false });
  const line = new THREE.Line(geometry, material);
  if (dashed) line.computeLineDistances();
  line.renderOrder = 20;
  const group = new THREE.Group();
  group.add(line);
  // A small bee in the middle, to say what this is for.
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.012, 20), new THREE.MeshBasicMaterial({ color: 0xffb547, transparent: true, opacity: 0.9, depthTest: false }));
  dot.renderOrder = 20;
  group.add(dot);
  group.userData.line = line;
  return group;
}

// ------------------------------------------------------------ a picture of the three

/** The queen, a worker and a drone side by side at their true sizes, drawn from above for the start screen. */
export function drawThree(canvas) {
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);
  // A patch of comb behind them.
  const cell = height / 9;
  ctx.lineWidth = Math.max(1, cell * 0.08);
  for (let row = -1; row < 12; row += 1) {
    for (let col = -1; col < width / cell + 1; col += 1) {
      const x = col * cell + (row % 2 ? cell / 2 : 0);
      const y = row * cell * 0.866;
      ctx.beginPath();
      for (let k = 0; k < 6; k += 1) {
        const a = Math.PI / 2 + (k * Math.PI) / 3;
        ctx.lineTo(x + Math.cos(a) * cell * 0.56, y + Math.sin(a) * cell * 0.56);
      }
      ctx.closePath();
      ctx.fillStyle = `rgba(214, 160, 70, ${0.18 + 0.12 * ((row * 7 + col * 3) % 3)})`;
      ctx.fill();
      ctx.strokeStyle = 'rgba(250, 214, 140, 0.32)';
      ctx.stroke();
    }
  }
  const mm = height / 30;
  const bees = [['queen', 0.22], ['worker', 0.52], ['drone', 0.8]];
  for (const [caste, share] of bees) drawBee(ctx, width * share, height * 0.52, caste, mm);
}

/** One bee from above, `mm` pixels a millimetre, her head up the picture. */
function drawBee(ctx, x, y, caste, mm) {
  const s = SHAPES[caste];
  const at = (z) => y - z * 1000 * mm;
  ctx.save();
  // Wings.
  ctx.fillStyle = 'rgba(235, 238, 245, 0.45)';
  ctx.strokeStyle = 'rgba(60, 40, 20, 0.5)';
  ctx.lineWidth = Math.max(1, mm * 0.15);
  const wing = s.wing[0] * 1000 * mm;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(x + side * mm * 1.6, at(s.thorax.c[2]) + wing * 0.5, mm * 1.5, wing * 0.5, side * 0.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  // Abdomen, with its stripes.
  const ab = s.abdomen;
  const top = at(ab.c[2] + ab.r[2]);
  const bottom = at(ab.c[2] - ab.r[2]);
  const gradient = ctx.createLinearGradient(0, top, 0, bottom);
  const stripes = 6;
  for (let i = 0; i < stripes; i += 1) {
    const light = caste === 'queen' ? '#a35a1c' : caste === 'drone' ? '#5a3c1e' : '#c07a26';
    const dark = caste === 'queen' ? '#4a2610' : '#2a170a';
    gradient.addColorStop(i / stripes, i > 3 && caste === 'worker' ? dark : light);
    gradient.addColorStop((i + 0.62) / stripes, dark);
  }
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.ellipse(x, (top + bottom) / 2, ab.r[0] * 1000 * mm, (bottom - top) / 2, 0, 0, Math.PI * 2);
  ctx.fill();
  // Thorax and head.
  ctx.fillStyle = caste === 'drone' ? '#6b4a26' : '#7a5730';
  ctx.beginPath();
  ctx.ellipse(x, at(s.thorax.c[2]), s.thorax.r[0] * 1000 * mm, s.thorax.r[2] * 1000 * mm, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#21160d';
  ctx.beginPath();
  ctx.ellipse(x, at(s.head.c[2]), s.head.r[0] * 1000 * mm, s.head.r[2] * 1000 * mm, 0, 0, Math.PI * 2);
  ctx.fill();
  // Eyes.
  ctx.fillStyle = '#0d0907';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(x + side * s.eye.c[0] * 1000 * mm, at(s.eye.c[2]), s.eye.r[0] * 1000 * mm, s.eye.r[2] * 1000 * mm * 1.2, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// ------------------------------------------------------------ sounds

/** The colony's hum, the foragers' buzz as they pass, the queen's piping and a few chimes, all made as they play. */
export class BeeSounds {
  constructor(context = null) {
    this.on = true;
    this.context = null;
    this.live = !context;
    this.hum = null;
    this.voices = [];
    if (context) this.attach(context);
  }

  attach(context) {
    this.context = context;
    const length = context.sampleRate * 2;
    this.noise = context.createBuffer(1, length, context.sampleRate);
    const data = this.noise.getChannelData(0);
    const random = seeded(17);
    for (let i = 0; i < length; i += 1) data[i] = random() * 2 - 1;
    this.out = context.createGain();
    this.out.gain.value = 0.9;
    const squeeze = context.createDynamicsCompressor();
    squeeze.threshold.value = -16;
    squeeze.ratio.value = 4;
    squeeze.attack.value = 0.005;
    squeeze.release.value = 0.25;
    this.out.connect(squeeze).connect(context.destination);
  }

  /** From a tap: browsers let sound begin only then. */
  wake() {
    if (!this.live) return;
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    if (!this.context) this.attach(new Context());
    if (this.context.state === 'suspended') this.context.resume();
  }

  get ready() {
    return Boolean(this.on && this.context && (!this.live || this.context.state === 'running'));
  }

  setOn(on) {
    this.on = on;
    if (!on) {
      this.stopHum();
      for (const voice of this.voices) this.release(voice);
      this.voices = [];
    }
  }

  /** A sound placed in the hive's axes, heard from where the eye is. */
  panner(at, { near = 0.25, rolloff = 1.2 } = {}) {
    const ctx = this.context;
    const panner = ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = near;
    panner.rolloffFactor = rolloff;
    panner.maxDistance = 30;
    setPosition(panner, at);
    return panner;
  }

  /** The hum of the colony from the hole, while the wall is open. */
  startHum() {
    if (this.hum || !this.ready) return;
    const ctx = this.context;
    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(1, now + 1.6);
    const panner = this.panner([0, -0.02, -0.06], { near: 0.3, rolloff: 1.1 });
    gain.connect(panner).connect(this.out);
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 950;
    tone.Q.value = 0.6;
    tone.connect(gain);
    const sources = [];
    // Hundreds of wings at about 230 beats a second: a few voices that drift against each other.
    for (const [frequency, level] of [[214, 0.05], [226, 0.06], [237, 0.065], [249, 0.055], [261, 0.045], [472, 0.018]]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = frequency;
      const drift = ctx.createOscillator();
      drift.frequency.value = 0.07 + Math.random() * 0.25;
      const depth = ctx.createGain();
      depth.gain.value = 3 + Math.random() * 3;
      drift.connect(depth).connect(osc.frequency);
      const level_ = ctx.createGain();
      level_.gain.value = level;
      osc.connect(level_).connect(tone);
      osc.start(now);
      drift.start(now);
      sources.push(osc, drift);
    }
    // A breath of noise at the wings' pitch and its octave.
    for (const [frequency, q, level] of [[240, 1.6, 0.5], [490, 2.2, 0.16]]) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noise;
      noise.loop = true;
      noise.playbackRate.value = 0.7 + Math.random() * 0.6;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = frequency;
      band.Q.value = q;
      const level_ = ctx.createGain();
      level_.gain.value = level;
      noise.connect(band).connect(level_).connect(gain);
      noise.start(now);
      sources.push(noise);
    }
    // The colony swells and settles, slowly.
    const swell = ctx.createOscillator();
    swell.frequency.value = 0.21;
    const swellDepth = ctx.createGain();
    swellDepth.gain.value = 0.16;
    swell.connect(swellDepth).connect(gain.gain);
    swell.start(now);
    sources.push(swell);
    this.hum = { gain, panner, sources };
  }

  stopHum() {
    if (!this.hum) return;
    const ctx = this.context;
    const { gain, sources } = this.hum;
    gain.gain.cancelScheduledValues(ctx.currentTime);
    gain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.25);
    for (const source of sources) source.stop(ctx.currentTime + 1.5);
    this.hum = null;
  }

  /**
   * Every frame: where the eye is and which way it looks (the hive's axes),
   * whether the wall is open, and the bees flying near, each buzzing as she
   * passes, her pitch bent by how fast she comes or goes (far more than the
   * air would bend it, so that it is heard).
   */
  update(dt, { eye, forward, up, open, flyers = [] }) {
    if (!this.ready) return;
    const ctx = this.context;
    setListener(ctx.listener, eye, forward, up);
    if (open) this.startHum();
    else this.stopHum();
    const wanted = open ? flyers
      .filter((bee) => bee.position[2] > -0.06)
      .map((bee) => ({ ...bee, distance: distance(bee.position, eye) }))
      .filter((bee) => bee.distance < 2.2)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 4) : [];
    for (const voice of this.voices) voice.keep = false;
    for (const bee of wanted) {
      let voice = this.voices.find((v) => v.id === bee.id);
      if (!voice) {
        voice = this.voice(bee);
        this.voices.push(voice);
      }
      voice.keep = true;
      const speed = dt > 0 && voice.last !== null ? (bee.distance - voice.last) / dt : 0;
      voice.last = bee.distance;
      const bend = Math.max(0.82, Math.min(1.22, 1 - speed * 0.14));
      voice.osc.frequency.setTargetAtTime(voice.pitch * bend, ctx.currentTime, 0.04);
      voice.over.frequency.setTargetAtTime(voice.pitch * 2.01 * bend, ctx.currentTime, 0.04);
      setPosition(voice.panner, bee.position);
    }
    for (const voice of this.voices) if (!voice.keep) this.release(voice);
    this.voices = this.voices.filter((voice) => voice.keep);
  }

  voice(bee) {
    const ctx = this.context;
    const now = ctx.currentTime;
    const drone = bee.caste === 'drone';
    const pitch = (drone ? 168 : 232) * (0.96 + Math.random() * 0.08);
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = pitch;
    const over = ctx.createOscillator();
    over.type = 'triangle';
    over.frequency.value = pitch * 2.01;
    const overLevel = ctx.createGain();
    overLevel.gain.value = 0.3;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = drone ? 1500 : 2300;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(drone ? 0.32 : 0.22, now + 0.12);
    const flutter = ctx.createOscillator();
    flutter.frequency.value = 7 + Math.random() * 5;
    const flutterDepth = ctx.createGain();
    flutterDepth.gain.value = drone ? 0.08 : 0.06;
    flutter.connect(flutterDepth).connect(gain.gain);
    const panner = this.panner(bee.position, { near: 0.1, rolloff: 1.5 });
    osc.connect(tone);
    over.connect(overLevel).connect(tone);
    tone.connect(gain).connect(panner).connect(this.out);
    osc.start(now);
    over.start(now);
    flutter.start(now);
    return { id: bee.id, osc, over, flutter, gain, panner, pitch, last: null, keep: true };
  }

  release(voice) {
    const ctx = this.context;
    voice.gain.gain.cancelScheduledValues(ctx.currentTime);
    voice.gain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.06);
    for (const node of [voice.osc, voice.over, voice.flutter]) node.stop(ctx.currentTime + 0.5);
  }

  /** The queen's piping from where she is: a long toot, then short ones. */
  piping(at, toots = 4) {
    if (!this.ready) return;
    const ctx = this.context;
    const now = ctx.currentTime;
    const panner = this.panner(at, { near: 0.35, rolloff: 1 });
    const muffle = ctx.createBiquadFilter();
    muffle.type = 'lowpass';
    muffle.frequency.value = 1800;
    muffle.connect(panner).connect(this.out);
    const toot = (start, length, from, to) => {
      for (const [ratio, type, level] of [[1, 'triangle', 0.3], [2, 'sine', 0.09], [3, 'sine', 0.04]]) {
        const osc = ctx.createOscillator();
        osc.type = type;
        osc.frequency.setValueAtTime(from * ratio, start);
        osc.frequency.linearRampToValueAtTime(to * ratio, start + length);
        const vibrato = ctx.createOscillator();
        vibrato.frequency.value = 9;
        const depth = ctx.createGain();
        depth.gain.value = 6 * ratio;
        vibrato.connect(depth).connect(osc.frequency);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(level, start + 0.04);
        gain.gain.setValueAtTime(level, start + length - 0.06);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
        osc.connect(gain).connect(muffle);
        osc.start(start);
        vibrato.start(start);
        osc.stop(start + length + 0.05);
        vibrato.stop(start + length + 0.05);
      }
    };
    toot(now, 1.0, 410, 470);
    for (let i = 0; i < toots; i += 1) toot(now + 1.12 + i * 0.34, 0.22, 468, 476);
  }

  /** A short sound that is not placed: 'found' (the queen, a chime), 'notQueen' (a soft buzz), 'chosen' (a tick). */
  play(kind) {
    if (!this.ready) return;
    const ctx = this.context;
    const now = ctx.currentTime;
    const out = ctx.createGain();
    out.connect(this.out);
    if (kind === 'found') {
      [1046.5, 1318.5, 1568, 2093].forEach((frequency, i) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = frequency;
        const gain = ctx.createGain();
        const start = now + i * 0.09;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.22, start + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 1.3);
        osc.connect(gain).connect(out);
        osc.start(start);
        osc.stop(start + 1.4);
      });
    } else if (kind === 'notQueen') {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(190, now);
      osc.frequency.linearRampToValueAtTime(150, now + 0.25);
      const tone = ctx.createBiquadFilter();
      tone.type = 'lowpass';
      tone.frequency.value = 700;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.16, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
      osc.connect(tone).connect(gain).connect(out);
      osc.start(now);
      osc.stop(now + 0.35);
    } else if (kind === 'chosen') {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1400, now);
      osc.frequency.exponentialRampToValueAtTime(900, now + 0.06);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.12, now + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
      osc.connect(gain).connect(out);
      osc.start(now);
      osc.stop(now + 0.15);
    }
  }
}

function setPosition(panner, [x, y, z]) {
  if (panner.positionX) {
    panner.positionX.value = x;
    panner.positionY.value = y;
    panner.positionZ.value = z;
  } else {
    panner.setPosition(x, y, z);
  }
}

function setListener(listener, eye, forward, up) {
  if (listener.positionX) {
    listener.positionX.value = eye[0];
    listener.positionY.value = eye[1];
    listener.positionZ.value = eye[2];
    listener.forwardX.value = forward[0];
    listener.forwardY.value = forward[1];
    listener.forwardZ.value = forward[2];
    listener.upX.value = up[0];
    listener.upY.value = up[1];
    listener.upZ.value = up[2];
  } else {
    listener.setPosition(eye[0], eye[1], eye[2]);
    listener.setOrientation(forward[0], forward[1], forward[2], up[0], up[1], up[2]);
  }
}

