/**
 * Skidway, drawn: a toy race track laid on the floor, closed toy karts with
 * dark glass and no one to be seen inside, the boost pads, the gems that
 * give pick-ups, oil, sparks, the start lights; and its sounds. The race
 * itself is `quar-kart-race.js`. Everything is made here from simple
 * shapes and pictures drawn on canvases: nothing is downloaded.
 *
 * `KartSet.root` is what the page holds in the room; inside it, metres at
 * the set's real size, the middle of the set at the origin, its front
 * (where the start line is) towards +z.
 */

import { Circuit, Race, KART, HALF_WIDTH, WALL, headingOf } from './quar-kart-race.js?v=75ee0973ab';
import { pictureTexture } from './quar-shared.js?v=bdd4c19e25';

export { Circuit, Race };
export { ITEMS, DRIVERS, LAPS, KART, TRACKS, Ghost } from './quar-kart-race.js?v=75ee0973ab';

/** Its drawing tools, which Gyrolane builds with too. */
export { Parts, place, roundedBox, Sparks, asLight };

/** Placed before the engine knows sizes: as large as the set would look from this far. */
export const VIEW_DISTANCE = 2.2;

const COLOUR = {
  asphalt: 0x3c3f48,
  runoff: 0x9cc0a2,
  line: 0xf4f2ee,
  kerbRed: 0xe04a3c,
  kerbWhite: 0xf4f2ee,
  check: 0x1d1e24,
  barrierA: 0xf3f1f6,
  barrierB: 0x6c4fe0,
  paddock: 0x5a5d66,
  post: 0xdcdde3,
  beam: 0x261f3d,
  trunk: 0x8b6a4d,
  leaves: [0x5f9e63, 0x7fb56f, 0x4f8a5c],
  tyre: 0x1a1b1f,
  tyreBand: 0xe04a3c,
  stand: 0xe9e5f1,
  roof: 0x6c4fe0,
  seats: [0xff6b57, 0xffb21e, 0x1fc8b4, 0x8d5cf6, 0xf3f1f6],
  trim: 0x16171c,
  bank: 0xd6cdc0,
  underside: 0xa89f96,
  fascia: 0x261f3d,
};

/**
 * What stands about each track, where nothing drives: trees `[x, z, size]`,
 * tyre stacks (outside the sharpest corners, or at these shares of the way
 * round) and the stand `[x, z]`, its front edge, facing the front.
 */
const SCENERY = {
  circuit: {
    trees: [[0.28, 0.14, 1], [0.44, 0.12, 0.85], [0.12, 0.16, 0.7], [-0.56, -0.1, 1.1], [-0.5, -0.22, 0.8], [0.56, -0.1, 1.05], [0.5, -0.22, 0.85]],
    tyres: null,
    stand: [0, -0.5],
  },
  eight: {
    trees: [[0.352, 0, 1.15], [-0.352, 0, 1.1], [0.7, 0.4, 0.9], [-0.7, 0.4, 0.85], [0.7, -0.4, 0.8], [-0.7, -0.4, 0.95]],
    tyres: [0.072, 0.449, 0.573, 0.95],
    stand: [0, -0.44],
  },
};

// ------------------------------------------------------------------ geometry

/** Geometry gathered into one draw call, a colour written into each vertex. */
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

  add(geometry, colour, matrix = null) {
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
      this.uv.push(t ? t.getX(i) : 0, t ? t.getY(i) : 0);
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

  vertex(x, y, z, nx, ny, nz, colour, u = 0, w = 0) {
    this.position.push(x, y, z);
    this.normal.push(nx, ny, nz);
    this.colour.push(colour.r, colour.g, colour.b);
    this.uv.push(u, w);
    this.count += 1;
    return this.count - 1;
  }

  quad(a, b, c, d) {
    this.index.push(a, b, c, a, c, d);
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

  mesh(material, name, { cast = true, receive = true } = {}) {
    if (!this.count) return null;
    const mesh = new this.THREE.Mesh(this.geometry(), material);
    mesh.name = name;
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    return mesh;
  }
}

function place(THREE, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz),
  );
}

/** A box with its edges and corners rounded to `r`. */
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

/** A place on the track as a matrix: along it +x, up +y, its right +z (its left is -z). */
function onTrack(THREE, circuit, s, across = 0, up = 0) {
  const p = circuit.at(s);
  return new THREE.Matrix4().compose(
    new THREE.Vector3(p.x + p.lx * across, up, p.z + p.lz * across),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), headingOf(p.tx, p.tz)),
    new THREE.Vector3(1, 1, 1),
  );
}

/**
 * A band along the track between `d0` and `d1` across (left positive), its
 * top at `y`, from sample `from` for `steps` samples; `colourAt(i)` the
 * colour at each. A band round the whole track closes on itself.
 */
function band(THREE, parts, circuit, { d0, d1, y: base, from = 0, steps = circuit.count, colourAt, uvScale = 0.1, edge = 0 }) {
  const c = new THREE.Color();
  let previous = null;
  for (let m = 0; m <= steps; m += 1) {
    const i = (from + m) % circuit.count;
    const x = circuit.x[i];
    const z = circuit.z[i];
    // As high as the road is there: up on a bridge.
    const y = base + circuit.y[i];
    const lx = circuit.tz[i];
    const lz = -circuit.tx[i];
    c.set(colourAt(i));
    const s = m * circuit.step;
    const a = parts.vertex(x + lx * d0, y, z + lz * d0, 0, 1, 0, c, d0 / uvScale, s / uvScale);
    const b = parts.vertex(x + lx * d1, y, z + lz * d1, 0, 1, 0, c, d1 / uvScale, s / uvScale);
    let sideA = null;
    let sideB = null;
    if (edge > 0) {
      // A short face down from each edge, for something raised.
      sideA = [parts.vertex(x + lx * d0, y, z + lz * d0, -lx * Math.sign(d1 - d0), 0, -lz * Math.sign(d1 - d0), c), parts.vertex(x + lx * d0, y - edge, z + lz * d0, -lx * Math.sign(d1 - d0), 0, -lz * Math.sign(d1 - d0), c)];
      sideB = [parts.vertex(x + lx * d1, y, z + lz * d1, lx * Math.sign(d1 - d0), 0, lz * Math.sign(d1 - d0), c), parts.vertex(x + lx * d1, y - edge, z + lz * d1, lx * Math.sign(d1 - d0), 0, lz * Math.sign(d1 - d0), c)];
    }
    if (previous) {
      // Faces up whichever way d0 and d1 lie.
      if (d1 > d0) parts.quad(previous.a, a, b, previous.b);
      else parts.quad(previous.a, previous.b, b, a);
      if (sideA) {
        if (d1 > d0) {
          parts.quad(previous.sideA[0], previous.sideA[1], sideA[1], sideA[0]);
          parts.quad(previous.sideB[1], previous.sideB[0], sideB[0], sideB[1]);
        } else {
          parts.quad(previous.sideA[1], previous.sideA[0], sideA[0], sideA[1]);
          parts.quad(previous.sideB[0], previous.sideB[1], sideB[1], sideB[0]);
        }
      }
    }
    previous = { a, b, sideA, sideB };
  }
}

/**
 * A flat face with four corners in order round it, facing `normal`: wound
 * so that its front is on that side.
 */
function facing(parts, corners, normal, colour) {
  const [a, b, c] = corners;
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const order = n[0] * normal[0] + n[1] * normal[1] + n[2] * normal[2] >= 0 ? corners : [...corners].reverse();
  const ids = order.map((p) => parts.vertex(p[0], p[1], p[2], normal[0], normal[1], normal[2], colour));
  parts.quad(ids[0], ids[1], ids[2], ids[3]);
}

/** Paint on the flat: a rectangle `along` by `across` at a place on the track, as a matrix gives it. */
function flatRect(THREE, parts, matrix, along, across, y, colour) {
  const c = new THREE.Color(colour);
  const corners = [[-along / 2, -across / 2], [along / 2, -across / 2], [along / 2, across / 2], [-along / 2, across / 2]];
  const v = new THREE.Vector3();
  const ids = corners.map(([a, b]) => {
    v.set(a, y, b).applyMatrix4(matrix);
    return parts.vertex(v.x, v.y, v.z, 0, 1, 0, c);
  });
  parts.quad(ids[3], ids[2], ids[1], ids[0]);
}

// ------------------------------------------------------------------ pictures

/** The asphalt's grain, light, for the vertex colours to darken: speckles of stone and a little tar. */
function grain(THREE) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d');
  g.fillStyle = '#e8e8e8';
  g.fillRect(0, 0, size, size);
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < 5200; i += 1) {
    const x = random() * size;
    const y = random() * size;
    const r = 0.4 + random() * 1.3;
    const shade = 150 + Math.floor(random() * 120);
    g.fillStyle = `rgb(${shade},${shade},${shade})`;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    // Drawn again across each edge, so that it repeats without a seam.
    for (const [dx, dy] of [[size, 0], [-size, 0], [0, size], [0, -size]]) {
      if (x + dx > -2 && x + dx < size + 2 && y + dy > -2 && y + dy < size + 2) {
        g.beginPath();
        g.arc(x + dx, y + dy, r, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
  const texture = pictureTexture(THREE, canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** The boost pads' chevrons, in the direction the race goes (up the picture). */
function chevrons(THREE) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const g = canvas.getContext('2d');
  g.fillStyle = 'rgba(40, 18, 70, 0.92)';
  g.fillRect(0, 0, 128, 128);
  const gradient = g.createLinearGradient(0, 0, 128, 0);
  gradient.addColorStop(0, '#ffb21e');
  gradient.addColorStop(0.5, '#ffd98a');
  gradient.addColorStop(1, '#ffb21e');
  g.fillStyle = gradient;
  for (const y of [0, 64, 128]) {
    g.beginPath();
    g.moveTo(10, y + 34);
    g.lineTo(64, y - 4);
    g.lineTo(118, y + 34);
    g.lineTo(118, y + 52);
    g.lineTo(64, y + 14);
    g.lineTo(10, y + 52);
    g.closePath();
    g.fill();
  }
  const texture = pictureTexture(THREE, canvas);
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** The karts' numbers, white roundels with a dark number each, four side by side. */
function numbers(THREE, drivers) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, 512, 128);
  drivers.forEach((driver, n) => {
    const cx = n * 128 + 64;
    g.fillStyle = '#f6f4fa';
    g.beginPath();
    g.arc(cx, 64, 58, 0, Math.PI * 2);
    g.fill();
    g.lineWidth = 6;
    g.strokeStyle = `#${driver.colour.toString(16).padStart(6, '0')}`;
    g.stroke();
    g.fillStyle = '#17141f';
    g.font = '800 78px "Atkinson Hyperlegible Next", system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(driver.number), cx, 68);
  });
  const texture = pictureTexture(THREE, canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** The banner on the start gantry. */
function banner(THREE) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 64;
  const g = canvas.getContext('2d');
  g.fillStyle = '#261f3d';
  g.fillRect(0, 0, 512, 64);
  for (let i = 0; i < 16; i += 1) {
    g.fillStyle = i % 2 ? '#f3f1f6' : '#17141f';
    g.fillRect(i * 32, 0, 32, 8);
    g.fillStyle = i % 2 ? '#17141f' : '#f3f1f6';
    g.fillRect(i * 32, 56, 32, 8);
  }
  g.fillStyle = '#f3f1f6';
  g.font = '800 38px "Atkinson Hyperlegible Next", system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('SKIDWAY', 256, 34);
  const texture = pictureTexture(THREE, canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** A soft round dot, for sparks. */
function dot(THREE) {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const g = canvas.getContext('2d');
  const gradient = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.35, 'rgba(255,255,255,0.75)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gradient;
  g.fillRect(0, 0, 64, 64);
  return pictureTexture(THREE, canvas);
}

/**
 * A material that adds light over the camera's picture: its colour added,
 * the canvas's alpha left as it is. (Added to the alpha too, it would
 * darken the picture under the canvas.)
 */
function asLight(THREE, material) {
  material.transparent = true;
  material.depthWrite = false;
  material.blending = THREE.CustomBlending;
  material.blendEquation = THREE.AddEquation;
  material.blendSrc = THREE.OneFactor;
  material.blendDst = THREE.OneFactor;
  material.blendSrcAlpha = THREE.ZeroFactor;
  material.blendDstAlpha = THREE.OneFactor;
  material.toneMapped = false;
  return material;
}

// ------------------------------------------------------------------ a kart

/** Each wheel: where it is on the kart, and whether it steers. */
const WHEELS = [
  { x: KART.wheelbase / 2, z: -KART.track / 2, front: true },
  { x: KART.wheelbase / 2, z: KART.track / 2, front: true },
  { x: -KART.wheelbase / 2, z: -KART.track / 2, front: false },
  { x: -KART.wheelbase / 2, z: KART.track / 2, front: false },
];
const RIDE = KART.wheel;

/**
 * The parts of a kart that are the same for all four, made once: the
 * painted body, the black trim, the closed canopy of dark glass, and the
 * lamps. A closed toy racer: no seat, no wheel, no one inside to be seen.
 */
function kartShapes(THREE) {
  const paint = new Parts(THREE);
  const trim = new Parts(THREE);
  const glow = new Parts(THREE);
  const white = 0xffffff;
  // The tub, low between the wheels, and its nose.
  paint.add(roundedBox(THREE, 0.074, 0.016, 0.036, 0.0065, 3), white, place(THREE, -0.002, RIDE + 0.004, 0));
  const nose = new THREE.SphereGeometry(1, 28, 16);
  paint.add(nose, white, place(THREE, 0.03, RIDE + 0.002, 0, 0, 0, 0, 0.024, 0.0085, 0.017));
  // Side pods between the wheels.
  for (const side of [-1, 1]) {
    paint.add(roundedBox(THREE, 0.036, 0.012, 0.011, 0.004, 2), white, place(THREE, -0.004, RIDE, side * 0.0205));
  }
  // The engine cover behind the canopy, sloping to the tail.
  const cover = new THREE.SphereGeometry(1, 24, 14);
  paint.add(cover, white, place(THREE, -0.022, RIDE + 0.011, 0, 0, 0, 0, 0.024, 0.011, 0.014));
  // Wings: in front, low, and behind on two struts.
  trim.add(roundedBox(THREE, 0.012, 0.0028, 0.056, 0.0012), COLOUR.trim, place(THREE, 0.047, RIDE - 0.004, 0));
  for (const side of [-1, 1]) {
    trim.add(roundedBox(THREE, 0.006, 0.016, 0.0022, 0.0009), COLOUR.trim, place(THREE, -0.041, RIDE + 0.016, side * 0.012));
    paint.add(roundedBox(THREE, 0.014, 0.0022, 0.004, 0.0009), white, place(THREE, -0.044, RIDE + 0.026, side * 0.0265));
  }
  paint.add(roundedBox(THREE, 0.015, 0.0032, 0.056, 0.0014), white, place(THREE, -0.044, RIDE + 0.0245, 0, 0, 0, 0.12));
  // The floor under it, and a diffuser.
  trim.add(roundedBox(THREE, 0.07, 0.0026, 0.034, 0.0012), COLOUR.trim, place(THREE, -0.002, RIDE - 0.0052, 0));
  // Axles.
  for (const x of [KART.wheelbase / 2, -KART.wheelbase / 2]) {
    trim.add(new THREE.CylinderGeometry(0.0016, 0.0016, KART.track, 8), COLOUR.trim, place(THREE, x, RIDE, 0, Math.PI / 2, 0, 0));
  }
  // Lamps: white ahead, red behind.
  for (const side of [-1, 1]) {
    glow.add(new THREE.SphereGeometry(0.0028, 12, 8), 0xfff6e0, place(THREE, 0.043, RIDE + 0.0035, side * 0.0115, 0, 0, 0, 0.6, 1, 1));
    glow.add(roundedBox(THREE, 0.002, 0.0022, 0.008, 0.0008), 0xff3a3a, place(THREE, -0.0405, RIDE + 0.006, side * 0.011));
  }
  // The canopy: a closed bubble of dark glass, its edge sunk into the tub.
  const canopy = new THREE.SphereGeometry(1, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.55);
  canopy.applyMatrix4(place(THREE, 0.004, RIDE + 0.0095, 0, 0, 0, 0, 0.026, 0.0155, 0.0155));
  return { paint: paint.geometry(), trim: trim.geometry(), glow: glow.geometry(), canopy };
}

/** A tyre and its rim, its axle across the kart (along z). */
function wheelShapes(THREE) {
  const tyre = new THREE.CylinderGeometry(KART.wheel, KART.wheel, 0.011, 24, 1);
  tyre.rotateX(Math.PI / 2);
  const rim = new THREE.CylinderGeometry(KART.wheel * 0.62, KART.wheel * 0.62, 0.0116, 16, 1);
  rim.rotateX(Math.PI / 2);
  return { tyre, rim };
}

/** The kart's number on each side and on the nose: roundels cut from the picture of the numbers. */
function roundels(THREE, n) {
  const parts = new Parts(THREE);
  const disc = () => {
    const g = new THREE.CircleGeometry(0.0075, 24);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i += 1) uv.setX(i, (n + uv.getX(i)) / 4);
    return g;
  };
  for (const side of [-1, 1]) parts.add(disc(), 0xffffff, place(THREE, -0.004, RIDE + 0.004, side * 0.0262, 0, side > 0 ? 0 : Math.PI, 0));
  parts.add(disc(), 0xffffff, place(THREE, 0.026, RIDE + 0.0104, 0, -Math.PI / 2 + 0.2, 0, -Math.PI / 2, 0.75));
  return parts.geometry();
}

class KartModel {
  constructor(THREE, shapes, materials, driver, n) {
    this.THREE = THREE;
    this.group = new THREE.Group();
    this.group.name = `kart ${driver.name}`;
    this.body = new THREE.Group();
    this.group.add(this.body);
    this.paintMaterial = new THREE.MeshPhysicalMaterial({ color: driver.colour, roughness: 0.28, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.06 });
    const meshes = [
      new THREE.Mesh(shapes.paint, this.paintMaterial),
      new THREE.Mesh(shapes.trim, materials.trim),
      new THREE.Mesh(shapes.canopy, materials.glass),
      new THREE.Mesh(shapes.glow, materials.lamps),
      new THREE.Mesh(roundels(THREE, n), materials.numbers),
    ];
    for (const mesh of meshes) {
      mesh.castShadow = mesh.material !== materials.lamps && mesh.material !== materials.numbers;
      mesh.receiveShadow = true;
      this.body.add(mesh);
    }
    // The flame of a boost, out of the back.
    this.flame = new THREE.Mesh(materials.flameShape, materials.flame.clone());
    this.flame.position.set(-0.05, RIDE + 0.006, 0);
    this.flame.visible = false;
    this.body.add(this.flame);
    // The shield: a bubble round it.
    this.shield = new THREE.Mesh(materials.shieldShape, materials.shield);
    this.shield.position.y = RIDE + 0.008;
    this.shield.visible = false;
    this.group.add(this.shield);
    this.spin = 0;
    this.roll = 0;
    this.pitch = 0;
    this.lastForward = 0;
  }
}

// ------------------------------------------------------------------ sparks

const SPARKS = 420;

/** Sparks and puffs: points drawn as soft dots, adding light. */
class Sparks {
  constructor(THREE) {
    this.THREE = THREE;
    this.position = new Float32Array(SPARKS * 3);
    this.velocity = new Float32Array(SPARKS * 3);
    this.colour = new Float32Array(SPARKS * 3);
    this.base = new Float32Array(SPARKS * 3);
    this.size = new Float32Array(SPARKS);
    this.life = new Float32Array(SPARKS);
    this.lasts = new Float32Array(SPARKS);
    this.floor = new Float32Array(SPARKS);
    this.next = 0;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.position, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('colour', new THREE.BufferAttribute(this.colour, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.material = asLight(THREE, new THREE.ShaderMaterial({
      uniforms: { map: { value: dot(THREE) }, scale: { value: 400 } },
      vertexShader: /* glsl */ `
        attribute vec3 colour;
        attribute float size;
        uniform float scale;
        varying vec3 vColour;
        void main() {
          vColour = colour;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * scale / max(0.01, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D map;
        varying vec3 vColour;
        void main() {
          float a = texture2D(map, gl_PointCoord).a;
          gl_FragColor = vec4(vColour * a, 1.0);
        }`,
    }));
    this.points = new THREE.Points(geometry, this.material);
    this.alight = false;
    this.points.name = 'sparks';
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
  }

  /** One spark: where, which way, its colour (a THREE.Color), how large, how long it lasts, and the ground it lands on. */
  emit(x, y, z, vx, vy, vz, colour, size, lasts, floor = 0) {
    const i = this.next;
    this.next = (this.next + 1) % SPARKS;
    this.position.set([x, y, z], i * 3);
    this.velocity.set([vx, vy, vz], i * 3);
    this.base.set([colour.r, colour.g, colour.b], i * 3);
    this.size[i] = size;
    this.life[i] = lasts;
    this.lasts[i] = lasts;
    this.alight = true;
    this.floor[i] = floor;
  }

  update(dt) {
    if (!this.alight) return; // none in the air, and the last of them drawn away
    this.alight = false;
    for (let i = 0; i < SPARKS; i += 1) {
      if (this.life[i] <= 0) {
        this.size[i] = 0;
        continue;
      }
      this.alight = true;
      this.life[i] -= dt;
      const k = i * 3;
      this.velocity[k + 1] -= 0.9 * dt;
      for (let a = 0; a < 3; a += 1) this.position[k + a] += this.velocity[k + a] * dt;
      if (this.position[k + 1] < this.floor[i] + 0.003) {
        this.position[k + 1] = this.floor[i] + 0.003;
        this.velocity[k + 1] *= -0.35;
      }
      const fade = Math.max(0, this.life[i] / this.lasts[i]);
      for (let a = 0; a < 3; a += 1) this.colour[k + a] = this.base[k + a] * fade;
    }
    const attributes = this.points.geometry.attributes;
    attributes.position.needsUpdate = true;
    attributes.colour.needsUpdate = true;
    attributes.size.needsUpdate = true;
  }
}

// ------------------------------------------------------------------ the set

/**
 * The race track and everything on it, drawn from a `Race`: build once,
 * then `update(dt, camera, renderer)` every frame drawn and `react(events)`
 * with what the race says happened.
 */
export class KartSet {
  constructor(THREE, race) {
    this.THREE = THREE;
    this.race = race;
    const circuit = race.circuit;
    this.circuit = circuit;
    this.track = race.track;
    this.scenery = SCENERY[race.track.id] || SCENERY.circuit;
    this.root = new THREE.Group();
    this.root.name = 'kart set';
    this.content = new THREE.Group();
    this.root.add(this.content);
    this.time = 0;

    const asphalt = new THREE.MeshStandardMaterial({ map: grain(THREE), vertexColors: true, roughness: 0.86, metalness: 0 });
    const satin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0 });
    const glossy = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.2 });
    this.materials = {
      asphalt,
      satin,
      glossy,
      trim: new THREE.MeshStandardMaterial({ color: COLOUR.trim, roughness: 0.55 }),
      glass: new THREE.MeshPhysicalMaterial({ color: 0x0a0c16, roughness: 0.04, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.02, specularIntensity: 1 }),
      lamps: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
      numbers: new THREE.MeshStandardMaterial({ map: numbers(THREE, race.karts), transparent: true, roughness: 0.35, polygonOffset: true, polygonOffsetFactor: -2 }),
      rubber: new THREE.MeshStandardMaterial({ color: 0x17181c, roughness: 0.82 }),
      chrome: new THREE.MeshStandardMaterial({ color: 0xdfe2ea, metalness: 1, roughness: 0.22 }),
      flameShape: new THREE.ConeGeometry(0.0055, 0.034, 14, 1, true).rotateZ(Math.PI / 2).translate(-0.017, 0, 0),
      flame: asLight(THREE, new THREE.MeshBasicMaterial({ color: 0xffb21e, side: THREE.DoubleSide })),
      shieldShape: new THREE.SphereGeometry(0.06, 32, 18).scale(1.12, 0.72, 0.95),
      shield: asLight(THREE, new THREE.ShaderMaterial({
        uniforms: { time: { value: 0 }, strength: { value: 1 } },
        vertexShader: /* glsl */ `
          varying vec3 vNormal;
          varying vec3 vView;
          void main() {
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vNormal = normalize(normalMatrix * normal);
            vView = normalize(-mv.xyz);
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `
          uniform float time;
          uniform float strength;
          varying vec3 vNormal;
          varying vec3 vView;
          void main() {
            float rim = pow(1.0 - abs(dot(vNormal, vView)), 2.2);
            float ripple = 0.75 + 0.25 * sin(time * 9.0 + vNormal.y * 14.0);
            gl_FragColor = vec4(vec3(0.62, 0.48, 1.0) * (0.08 + rim * 1.3) * ripple * strength, 1.0);
          }`,
        side: THREE.DoubleSide,
      })),
    };

    const scenery = { asphalt: new Parts(THREE), satin: new Parts(THREE), glossy: new Parts(THREE) };
    this.layTrack(scenery);
    this.paint(scenery);
    this.barriers(scenery);
    this.bridge(scenery);
    this.paddock(scenery);
    this.gantry(scenery);
    this.trees(scenery);
    this.tyreStacks(scenery);
    this.grandstand(scenery);
    for (const [key, material] of Object.entries({ asphalt, satin, glossy })) {
      const mesh = scenery[key].mesh(material, `scenery ${key}`, { cast: key !== 'asphalt' });
      if (mesh) this.content.add(mesh);
    }
    this.boostPads();
    this.gems();
    this.slicks();
    this.karts();
    this.sparks = new Sparks(THREE);
    this.content.add(this.sparks.points);

    // The middle of the set is the root's origin.
    const box = new THREE.Box3();
    for (const part of this.content.children) if (part.name.startsWith('scenery')) box.expandByObject(part);
    this.footprint = { width: box.max.x - box.min.x, depth: box.max.z - box.min.z, height: box.max.y };
    this.content.position.set(-(box.min.x + box.max.x) / 2, 0, -(box.min.z + box.max.z) / 2);

    // Its own light: warm from above and in front, throwing the shadows;
    // cooler from behind; light from all round.
    this.root.add(new THREE.HemisphereLight(0xfff7ec, 0x7c7068, 0.65));
    this.light = new THREE.DirectionalLight(0xfff0dc, 2.3);
    this.light.position.set(0.5, 1.6, 0.9);
    this.light.castShadow = true;
    this.light.shadow.mapSize.set(2048, 2048);
    this.rim = new THREE.DirectionalLight(0xdfe7ff, 0.8);
    this.rim.position.set(-0.8, 0.6, -0.9);
    this.root.add(this.light, this.light.target, this.rim, this.rim.target);
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(this.footprint.width + 0.3, this.footprint.depth + 0.3).rotateX(-Math.PI / 2),
      new THREE.ShadowMaterial({ color: 0x140c08, opacity: 0.34 }),
    );
    this.shadow.name = 'shadow';
    this.shadow.position.y = 0.0004;
    this.shadow.receiveShadow = true;
    this.shadow.material.depthWrite = false;
    this.shadow.renderOrder = -1;
    this.root.add(this.shadow);
    this.shadowScale = 0;
  }

  // ---------------------------------------------------------------- the track

  layTrack({ asphalt }) {
    const { THREE, circuit } = this;
    const dark = COLOUR.asphalt;
    band(THREE, asphalt, circuit, { d0: -HALF_WIDTH, d1: HALF_WIDTH, y: 0.0025, colourAt: () => dark, edge: 0.0005 });
    // The run-off each side, out under the barrier.
    for (const side of [-1, 1]) {
      band(THREE, asphalt, circuit, { d0: side * HALF_WIDTH, d1: side * (WALL + 0.013), y: 0.0021, colourAt: () => COLOUR.runoff, uvScale: 0.14 });
    }
  }

  /** The lines, the kerbs on the corners, the start line and the grid. */
  paint({ satin }) {
    const { THREE, circuit } = this;
    for (const side of [-1, 1]) {
      band(THREE, satin, circuit, { d0: side * (HALF_WIDTH - 0.0085), d1: side * (HALF_WIDTH - 0.0045), y: 0.0028, colourAt: () => COLOUR.line });
    }
    // Kerbs where the track turns tighter than half a metre: red and white
    // in turn, on both edges, a little raised.
    const tight = (i) => Math.abs(circuit.k[i]) > 2.1;
    const stripe = Math.round(0.024 / circuit.step);
    const reach = Math.round(0.05 / circuit.step);
    const kerb = new Uint8Array(circuit.count);
    for (let i = 0; i < circuit.count; i += 1) {
      if (!tight(i)) continue;
      for (let m = -reach; m <= reach; m += 1) kerb[(i + m + circuit.count) % circuit.count] = 1;
    }
    for (let i = 0; i < circuit.count; i += 1) {
      if (!kerb[i] || kerb[(i - 1 + circuit.count) % circuit.count]) continue;
      let steps = 0;
      while (kerb[(i + steps + 1) % circuit.count] && steps < circuit.count) steps += 1;
      // Stripes of their own colour, each a band.
      for (let m = 0; m < steps; m += stripe) {
        const colour = Math.floor(m / stripe) % 2 ? COLOUR.kerbWhite : COLOUR.kerbRed;
        for (const side of [-1, 1]) {
          band(THREE, satin, circuit, { d0: side * (HALF_WIDTH - 0.002), d1: side * (HALF_WIDTH + 0.017), y: 0.0034, from: (i + m) % circuit.count, steps: Math.min(stripe, steps - m), colourAt: () => colour, edge: 0.0013 });
        }
      }
    }
    // The start and finish line: two rows of squares across.
    const across = 10;
    const cell = (2 * HALF_WIDTH) / across;
    for (let row = 0; row < 2; row += 1) {
      for (let col = 0; col < across; col += 1) {
        const colour = (row + col) % 2 ? COLOUR.check : COLOUR.line;
        const d = -HALF_WIDTH + cell * (col + 0.5);
        const s = (row - 0.5) * 0.012;
        flatRect(THREE, satin, onTrack(THREE, circuit, s, d, circuit.heightAt(s)), 0.012, cell, 0.0029, colour);
      }
    }
    // The grid: a bracket in white paint ahead of each kart's place, as
    // the corners of a viewfinder.
    for (const spot of this.track.grid) {
      const s = circuit.length - spot.back + KART.length / 2 + 0.008;
      flatRect(THREE, satin, onTrack(THREE, circuit, s, spot.lane, circuit.heightAt(s)), 0.0035, 0.06, 0.0029, COLOUR.line);
      for (const side of [-1, 1]) flatRect(THREE, satin, onTrack(THREE, circuit, s - 0.012, spot.lane + side * 0.028, circuit.heightAt(s - 0.012)), 0.024, 0.0035, 0.0029, COLOUR.line);
    }
  }

  /** A low rounded barrier along both sides, white and violet blocks in turn. */
  barriers({ glossy }) {
    const { THREE, circuit } = this;
    const profile = [];
    // Its face towards the track, a rounded top, its back.
    profile.push([0, 0.0005, -1, 0], [0, 0.009, -1, 0]);
    for (let a = 1; a <= 6; a += 1) {
      const t = Math.PI - (a / 6) * Math.PI;
      profile.push([0.006 + Math.cos(t) * 0.006, 0.009 + Math.sin(t) * 0.006, Math.cos(t), Math.sin(t)]);
    }
    profile.push([0.012, 0.0005, 1, 0]);
    const c = new THREE.Color();
    for (const side of [-1, 1]) {
      let previous = null;
      for (let m = 0; m <= circuit.count; m += 2) {
        const i = m % circuit.count;
        const lx = circuit.tz[i];
        const lz = -circuit.tx[i];
        const block = Math.floor((m * circuit.step) / 0.06);
        c.set(block % 2 ? COLOUR.barrierB : COLOUR.barrierA);
        const ring = profile.map(([out, y, nOut, nY]) => {
          const d = side * (WALL + out);
          return glossy.vertex(circuit.x[i] + lx * d, y + circuit.y[i], circuit.z[i] + lz * d, lx * side * nOut, nY, lz * side * nOut, c);
        });
        if (previous) {
          for (let k = 0; k < ring.length - 1; k += 1) {
            if (side > 0) glossy.quad(previous[k], ring[k], ring[k + 1], previous[k + 1]);
            else glossy.quad(previous[k], previous[k + 1], ring[k + 1], ring[k]);
          }
        }
        previous = ring;
      }
    }
  }

  /**
   * Where the track goes over itself: a bank under the road up to the
   * bridge and down again, its deck over the road below (dark at its edge,
   * its underside in shade) and a wall at each end of the span.
   */
  bridge({ satin }) {
    const { THREE, circuit } = this;
    if (!circuit.crossing) return;
    const n = circuit.count;
    const edge = WALL + 0.013;
    // The deck's thickness, and the top of the run-off above the road's height.
    const deck = 0.012;
    const top = 0.0021;
    const bank = new THREE.Color(COLOUR.bank);
    const fascia = new THREE.Color(COLOUR.fascia);
    const underside = new THREE.Color(COLOUR.underside);
    const point = (i, d, y) => [circuit.x[i] + circuit.tz[i] * d, y, circuit.z[i] - circuit.tx[i] * d];
    for (let m = 1; m <= n; m += 1) {
      const a = m - 1;
      const b = m % n;
      const ya = circuit.y[a];
      const yb = circuit.y[b];
      if (ya <= 0 && yb <= 0) continue;
      const over = circuit.over[a] && circuit.over[b];
      const lx = circuit.tz[a] + circuit.tz[b];
      const lz = -(circuit.tx[a] + circuit.tx[b]);
      const l = Math.hypot(lx, lz);
      for (const side of [-1, 1]) {
        const d = side * edge;
        const normal = [(side * lx) / l, 0, (side * lz) / l];
        // Down to the floor along the bank, to the deck's underside over the road.
        const low = (i, y) => (over ? y + top - deck : 0);
        facing(satin, [point(a, d, ya + top), point(b, d, yb + top), point(b, d, low(b, yb)), point(a, d, low(a, ya))], normal, over ? fascia : bank);
      }
      if (over) {
        facing(satin, [point(a, -edge, ya + top - deck), point(b, -edge, yb + top - deck), point(b, edge, yb + top - deck), point(a, edge, ya + top - deck)], [0, -1, 0], underside);
      }
      // A wall at each end of the span, facing the road below.
      if (Boolean(circuit.over[a]) !== Boolean(circuit.over[b])) {
        const i = circuit.over[b] ? a : b;
        const ahead = circuit.over[b] ? 1 : -1;
        const y = circuit.y[i] + top - deck;
        facing(satin, [point(i, -edge, 0), point(i, edge, 0), point(i, edge, y), point(i, -edge, y)], [ahead * circuit.tx[i], 0, ahead * circuit.tz[i]], bank);
      }
    }
  }

  /** Where the rivals wait: a grey apron in the infield, bays marked in white. */
  paddock({ satin }) {
    const { THREE } = this;
    const { paddock } = this.track;
    const width = paddock.to - paddock.from;
    const depth = paddock.near - paddock.far;
    satin.add(roundedBox(THREE, width, 0.0024, depth, 0.008), COLOUR.paddock, place(THREE, (paddock.from + paddock.to) / 2, 0.0012, paddock.z));
    const spots = paddock.spots;
    const apart = spots.length > 1 ? spots[1] - spots[0] : 0.13;
    for (let i = 0; i <= spots.length; i += 1) {
      const x = i === 0 ? spots[0] - apart / 2 : i === spots.length ? spots[spots.length - 1] + apart / 2 : (spots[i - 1] + spots[i]) / 2;
      satin.add(new THREE.BoxGeometry(0.003, 0.0006, depth * 0.78), COLOUR.line, place(THREE, x, 0.0027, paddock.z));
    }
  }

  /** The start gantry over the line: two posts, a beam with the name, and three lamps. */
  gantry({ satin }) {
    const { THREE, circuit } = this;
    const s = 0.03;
    const reach = WALL + 0.028;
    const height = 0.15;
    const lift = circuit.heightAt(s);
    for (const side of [-1, 1]) {
      satin.add(roundedBox(THREE, 0.011, height, 0.011, 0.003), COLOUR.post, onTrack(THREE, circuit, s, side * reach, lift + height / 2));
      satin.add(roundedBox(THREE, 0.028, 0.004, 0.028, 0.0015), COLOUR.post, onTrack(THREE, circuit, s, side * reach, lift + 0.002));
    }
    const beam = onTrack(THREE, circuit, s, 0, lift + height + 0.008);
    satin.add(roundedBox(THREE, 0.014, 0.02, 2 * reach + 0.016, 0.003), COLOUR.beam, beam);
    // The banner on both faces of the beam.
    const sign = new THREE.MeshStandardMaterial({ map: banner(THREE), roughness: 0.5 });
    for (const face of [-1, 1]) {
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(2 * reach - 0.02, 0.018), sign);
      plane.applyMatrix4(new THREE.Matrix4().multiplyMatrices(beam, place(THREE, face * 0.0072, 0, 0, 0, face > 0 ? Math.PI / 2 : -Math.PI / 2, 0)));
      plane.name = 'gantry banner';
      plane.castShadow = true;
      this.content.add(plane);
    }
    // The lamps hang under the beam, facing the karts coming to the line.
    const lamp = new THREE.SphereGeometry(0.0075, 16, 12);
    this.lamps = new THREE.InstancedMesh(lamp, new THREE.MeshBasicMaterial({ toneMapped: false }), 3);
    this.lamps.name = 'start lamps';
    const m = new THREE.Matrix4();
    for (let i = 0; i < 3; i += 1) {
      m.multiplyMatrices(beam, place(THREE, -0.004, -0.017, (i - 1) * 0.032));
      this.lamps.setMatrixAt(i, m);
      this.lamps.setColorAt(i, new THREE.Color(0x3a1010));
    }
    for (let i = 0; i < 3; i += 1) {
      satin.add(roundedBox(THREE, 0.016, 0.02, 0.018, 0.004), COLOUR.beam, new THREE.Matrix4().multiplyMatrices(beam, place(THREE, 0.002, -0.014, (i - 1) * 0.032)));
    }
    this.content.add(this.lamps);
  }

  /** Round trees in the infield, where nothing drives. */
  trees({ glossy }) {
    const { THREE } = this;
    this.scenery.trees.forEach(([x, z, size], n) => {
      glossy.add(new THREE.CylinderGeometry(0.004 * size, 0.0055 * size, 0.04 * size, 10), COLOUR.trunk, place(THREE, x, 0.02 * size, z));
      const crown = new THREE.IcosahedronGeometry(0.03 * size, 2);
      glossy.add(crown, COLOUR.leaves[n % 3], place(THREE, x, 0.052 * size, z));
      glossy.add(new THREE.IcosahedronGeometry(0.019 * size, 2), COLOUR.leaves[(n + 1) % 3], place(THREE, x + 0.012 * size, 0.074 * size, z - 0.006 * size));
    });
  }

  /** Stacks of tyres outside the sharpest corners (or where the track says), on the floor. */
  tyreStacks({ glossy }) {
    const { THREE, circuit } = this;
    let corners = [];
    if (this.scenery.tyres) {
      corners = this.scenery.tyres.map((share) => circuit.index(share * circuit.length));
    } else {
      for (let i = 0; i < circuit.count; i += 1) {
        const k = Math.abs(circuit.k[i]);
        if (k < 3) continue;
        let peak = true;
        for (let m = -30; m <= 30 && peak; m += 1) if (Math.abs(circuit.k[(i + m + circuit.count) % circuit.count]) > k) peak = false;
        if (peak) corners.push(i);
      }
    }
    for (const i of corners) {
      const outside = -Math.sign(circuit.k[i]);
      // Clear of a bank where the road is raised.
      const clear = circuit.y[i] > 0 ? 0.006 : 0;
      for (const [along, out] of [[-0.04, 0], [0, 0.002], [0.04, 0]]) {
        for (let level = 0; level < 3; level += 1) {
          const tyre = new THREE.TorusGeometry(0.011, 0.006, 6, 14).rotateX(Math.PI / 2);
          glossy.add(tyre, level === 1 ? COLOUR.tyreBand : COLOUR.tyre, onTrack(THREE, circuit, i * circuit.step + along, outside * (WALL + 0.03 + out + clear), 0.006 + level * 0.0115));
        }
      }
    }
  }

  /** A small stand behind the dip at the back, facing the front: tiers of coloured seats under a roof. */
  grandstand({ satin, glossy }) {
    const { THREE } = this;
    const [x, z] = this.scenery.stand;
    const width = 0.17;
    for (let tier = 0; tier < 4; tier += 1) {
      satin.add(roundedBox(THREE, width, 0.012 * (tier + 1), 0.016, 0.002), COLOUR.stand, place(THREE, x, 0.006 * (tier + 1), z - tier * 0.016));
      for (let seat = 0; seat < 11; seat += 1) {
        const colour = COLOUR.seats[(seat * 3 + tier) % COLOUR.seats.length];
        glossy.add(roundedBox(THREE, 0.011, 0.004, 0.008, 0.0015), colour, place(THREE, x - width / 2 + 0.012 + seat * 0.0146, 0.012 * (tier + 1) + 0.002, z - tier * 0.016 + 0.002));
      }
    }
    for (const side of [-1, 1]) satin.add(roundedBox(THREE, 0.006, 0.1, 0.006, 0.002), COLOUR.post, place(THREE, x + side * (width / 2 - 0.004), 0.05, z - 0.05));
    satin.add(roundedBox(THREE, width + 0.016, 0.005, 0.075, 0.002), COLOUR.roof, place(THREE, x, 0.1, z - 0.03, 0.12, 0, 0));
  }

  // ---------------------------------------------------------------- what moves

  boostPads() {
    const { THREE, race } = this;
    this.chevrons = chevrons(THREE);
    const material = new THREE.MeshBasicMaterial({ map: this.chevrons, transparent: true, toneMapped: false, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
    this.padMeshes = race.pads.map((pad) => {
      // The picture's up along the way the race goes.
      const geometry = new THREE.PlaneGeometry(pad.width, pad.length).rotateX(-Math.PI / 2).rotateY(-Math.PI / 2);
      const uv = geometry.attributes.uv;
      for (let i = 0; i < uv.count; i += 1) uv.setY(i, uv.getY(i) * 1.5);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = 'boost pad';
      mesh.position.set(pad.x, pad.y + 0.0031, pad.z);
      mesh.rotation.y = pad.heading;
      mesh.receiveShadow = false;
      this.content.add(mesh);
      return mesh;
    });
  }

  gems() {
    const { THREE, race } = this;
    const shape = new THREE.OctahedronGeometry(0.013, 0).scale(1, 1.45, 1);
    const material = new THREE.MeshPhysicalMaterial({ color: 0xc3afff, emissive: 0x5b2ee0, emissiveIntensity: 0.55, roughness: 0.12, metalness: 0.1, clearcoat: 1, flatShading: true });
    this.gemMesh = new THREE.InstancedMesh(shape, material, race.gems.length);
    this.gemMesh.name = 'gems';
    this.gemMesh.castShadow = true;
    this.gemMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.gemMesh.frustumCulled = false;
    this.content.add(this.gemMesh);
    const ring = new THREE.RingGeometry(0.009, 0.019, 28).rotateX(-Math.PI / 2);
    this.gemGlow = new THREE.InstancedMesh(ring, asLight(THREE, new THREE.MeshBasicMaterial({ color: 0x6a40e0 })), race.gems.length);
    this.gemGlow.name = 'gem glow';
    this.gemGlow.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.gemGlow.frustumCulled = false;
    this.content.add(this.gemGlow);
  }

  slicks() {
    const { THREE } = this;
    // A blob, not a circle.
    const shape = new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2);
    const p = shape.attributes.position;
    for (let i = 1; i < p.count; i += 1) {
      const a = Math.atan2(p.getZ(i), p.getX(i));
      const r = 1 + 0.16 * Math.sin(a * 3 + 0.4) + 0.1 * Math.sin(a * 5 + 1.3);
      p.setX(i, p.getX(i) * r);
      p.setZ(i, p.getZ(i) * r);
    }
    const material = new THREE.MeshPhysicalMaterial({ color: 0x07080c, roughness: 0.05, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03, iridescence: 0.9, iridescenceIOR: 1.6, polygonOffset: true, polygonOffsetFactor: -4 });
    this.slickMesh = new THREE.InstancedMesh(shape, material, 6);
    this.slickMesh.name = 'oil';
    this.slickMesh.receiveShadow = true;
    this.slickMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.slickMesh.frustumCulled = false;
    this.content.add(this.slickMesh);
  }

  karts() {
    const { THREE, race } = this;
    const shapes = kartShapes(THREE);
    this.shapes = shapes;
    this.models = race.karts.map((kart, n) => {
      const model = new KartModel(THREE, shapes, this.materials, kart, n);
      this.content.add(model.group);
      return model;
    });
    const wheels = wheelShapes(THREE);
    const count = race.karts.length * WHEELS.length;
    this.tyres = new THREE.InstancedMesh(wheels.tyre, this.materials.rubber, count);
    this.rims = new THREE.InstancedMesh(wheels.rim, this.materials.chrome, count);
    for (const mesh of [this.tyres, this.rims]) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.content.add(mesh);
    }
    this.turned = race.karts.map(() => 0);
    // Used over in every frame: a few hundred objects made and dropped a second make a phone stop to clear them away.
    this.spare = {
      m: new THREE.Matrix4(), wheel: new THREE.Matrix4(), turn: new THREE.Quaternion(), rolling: new THREE.Quaternion(),
      at: new THREE.Vector3(), one: new THREE.Vector3(1, 1, 1), c: new THREE.Color(),
      up: new THREE.Vector3(0, 1, 0), across: new THREE.Vector3(0, 0, 1),
    };
    // Which kart is yours: a small violet arrow over it.
    const arrow = new THREE.ConeGeometry(0.009, 0.016, 3).rotateX(Math.PI);
    this.yours = new THREE.Mesh(arrow, asLight(THREE, new THREE.MeshBasicMaterial({ color: 0x9d7bff })));
    this.yours.name = 'yours';
    this.content.add(this.yours);
    this.makeGhost();
  }

  /**
   * Your best lap as a ghost: a see-through violet kart, its wheels
   * turning, that nothing touches. Shown in a race from the start of each
   * of your laps, where you were that far into your best (`setGhost`).
   */
  makeGhost() {
    const { THREE, shapes } = this;
    const material = new THREE.MeshStandardMaterial({ color: 0xa98bff, emissive: 0x3b2296, roughness: 0.4, transparent: true, opacity: 0.4, depthWrite: false });
    const group = new THREE.Group();
    group.name = 'ghost';
    group.rotation.order = 'YXZ';
    for (const shape of [shapes.paint, shapes.trim, shapes.canopy]) {
      const mesh = new THREE.Mesh(shape, material);
      mesh.renderOrder = 6;
      group.add(mesh);
    }
    const wheels = wheelShapes(THREE);
    this.ghostWheels = WHEELS.map((spot) => {
      const mesh = new THREE.Mesh(wheels.tyre, material);
      mesh.position.set(spot.x, RIDE, spot.z);
      mesh.renderOrder = 6;
      group.add(mesh);
      return mesh;
    });
    group.visible = false;
    this.content.add(group);
    this.ghostModel = group;
    this.ghostLap = null;
    this.ghostShown = false;
    this.ghostTurned = 0;
    this.ghostHint = 0;
    this.ghostLast = null;
  }

  /** The lap to race against, a `Ghost`, or null for none. */
  setGhost(ghost) {
    this.ghostLap = ghost || null;
    if (!this.ghostLap) {
      this.ghostShown = false;
      this.ghostModel.visible = false;
      this.ghostLast = null;
    }
  }

  updateGhost() {
    const { race } = this;
    const you = race.you;
    const ghost = this.ghostLap;
    const at = ghost && race.phase === 'racing' && !you.finished && !you.parked ? ghost.at(race.clock - you.lapStart) : null;
    this.ghostShown = Boolean(at);
    this.ghostModel.visible = this.ghostShown;
    if (!at) {
      this.ghostLast = null;
      return;
    }
    const { circuit } = this;
    const where = circuit.locate(at.x, at.z, this.ghostHint);
    this.ghostHint = where.i;
    const fx = Math.cos(at.heading);
    const fz = -Math.sin(at.heading);
    const climb = Math.atan(circuit.slope[where.i] * (fx * circuit.tx[where.i] + fz * circuit.tz[where.i]));
    const g = this.ghostModel;
    g.position.set(at.x, at.y + 0.0025, at.z);
    g.rotation.set(0, at.heading, climb, 'YXZ');
    if (this.ghostLast) this.ghostTurned += Math.hypot(at.x - this.ghostLast.x, at.z - this.ghostLast.z) / KART.wheel;
    this.ghostLast = at;
    for (const wheel of this.ghostWheels) wheel.rotation.z = -this.ghostTurned;
  }

  /** The race says what happened: sparks for it. */
  react(events) {
    const { THREE, race } = this;
    const c = new THREE.Color();
    for (const event of events) {
      const y = race.karts[event.kart]?.y ?? 0;
      if (event.type === 'bump' || event.type === 'wall') {
        c.set(0xfff1c4);
        for (let i = 0; i < 10; i += 1) {
          const a = Math.random() * Math.PI * 2;
          const v = 0.15 + Math.random() * 0.25;
          this.sparks.emit(event.x, y + 0.012, event.z, Math.cos(a) * v, 0.2 + Math.random() * 0.3, Math.sin(a) * v, c, 0.0045, 0.35, y);
        }
      } else if (event.type === 'gem') {
        c.set(0xb08cff);
        for (let i = 0; i < 16; i += 1) {
          const a = (i / 16) * Math.PI * 2;
          this.sparks.emit(event.x, y + 0.03, event.z, Math.cos(a) * 0.25, 0.15, Math.sin(a) * 0.25, c, 0.006, 0.45, y);
        }
      } else if (event.type === 'spin' || event.type === 'shieldPop') {
        const kart = race.karts[event.kart];
        c.set(event.type === 'spin' ? 0x8a8f9f : 0xb08cff);
        for (let i = 0; i < 14; i += 1) {
          const a = Math.random() * Math.PI * 2;
          this.sparks.emit(kart.x, y + 0.01, kart.z, Math.cos(a) * 0.2, 0.1, Math.sin(a) * 0.2, c, 0.007, 0.5, y);
        }
      }
    }
  }

  update(dt, camera, renderer) {
    const { THREE, race } = this;
    this.time += dt;
    const time = this.time;
    this.fitShadow();
    // Sparks' sizes go by the view's height in pixels.
    const height = renderer ? renderer.getDrawingBufferSize(this.size || (this.size = new THREE.Vector2())).y : 800;
    const scale = this.root.getWorldScale(this.scaleNow || (this.scaleNow = new THREE.Vector3())).x;
    this.sparks.material.uniforms.scale.value = (height / 2) * (camera ? camera.projectionMatrix.elements[5] : 1.5) * scale;

    // The pads' chevrons run the way the race goes.
    this.chevrons.offset.y = -(time * 1.6) % 1;

    // The gems turn and bob; one taken comes back with a pop.
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const v = new THREE.Vector3();
    const one = new THREE.Vector3();
    race.gems.forEach((gem, i) => {
      const back = gem.back;
      const size = back > 0 ? (back < 0.25 ? 1 - back / 0.25 : 0) : 1;
      q.setFromAxisAngle(this.spare.up, time * 2.2 + i);
      v.set(gem.x, gem.y + 0.028 + Math.sin(time * 3 + i) * 0.004, gem.z);
      one.setScalar(Math.max(1e-4, size));
      this.gemMesh.setMatrixAt(i, m.compose(v, q, one));
      v.set(gem.x, gem.y + 0.0032, gem.z);
      one.setScalar(Math.max(1e-4, size * (1 + 0.15 * Math.sin(time * 4 + i))));
      this.gemGlow.setMatrixAt(i, m.compose(v, q.identity(), one));
    });
    this.gemMesh.instanceMatrix.needsUpdate = true;
    this.gemGlow.instanceMatrix.needsUpdate = true;

    // Oil, spreading as it is dropped.
    for (let i = 0; i < 6; i += 1) {
      const slick = race.slicks[i];
      if (!slick) {
        this.slickMesh.setMatrixAt(i, m.makeScale(1e-4, 1e-4, 1e-4));
        continue;
      }
      const spread = Math.min(1, slick.age / 0.3);
      q.setFromAxisAngle(this.spare.up, slick.seed * 6.28);
      v.set(slick.x, slick.y + 0.0031, slick.z);
      one.set(0.034 * spread, 1, 0.034 * spread);
      this.slickMesh.setMatrixAt(i, m.compose(v, q, one));
    }
    this.slickMesh.instanceMatrix.needsUpdate = true;

    // The lamps: lit one by one, then all green.
    const lamps = new THREE.Color();
    for (let i = 0; i < 3; i += 1) {
      if (race.phase === 'countdown') lamps.set(race.lights > i ? 0xffb21e : 0x3a1010);
      else if (race.phase === 'racing' && race.clock < 1.2) lamps.set(0x4dff8e);
      else lamps.set(0x3a1010);
      this.lamps.setColorAt(i, lamps);
    }
    this.lamps.instanceColor.needsUpdate = true;

    this.updateKarts(dt);
    this.sparks.update(dt);
  }

  updateKarts(dt) {
    const { race } = this;
    const { m, wheel, turn, rolling, at, one, c, up, across } = this.spare;
    race.karts.forEach((kart, n) => {
      const model = this.models[n];
      const g = model.group;
      g.position.set(kart.x, kart.y + 0.0025 + (kart.hop > 0 ? Math.sin((kart.hop / 0.12) * Math.PI) * 0.006 : 0), kart.z);
      // Nose up a ramp, down it the other way: turned about up, then pitched.
      const fx0 = Math.cos(kart.heading);
      const fz0 = -Math.sin(kart.heading);
      const climb = kart.slope ? Math.atan(kart.slope * (fx0 * this.circuit.tx[kart.i] + fz0 * this.circuit.tz[kart.i])) : 0;
      g.rotation.set(0, kart.heading, climb, 'YXZ');
      // The body leans out of a turn and back under speed, softly.
      const accel = dt > 0 ? (kart.forward - model.lastForward) / dt : 0;
      model.lastForward = kart.forward;
      const roll = Math.max(-0.14, Math.min(0.14, kart.yawRate * kart.forward * 0.16));
      const pitch = Math.max(-0.06, Math.min(0.06, accel * 0.02));
      const ease = 1 - Math.exp(-dt * 10);
      model.roll += (roll - model.roll) * ease;
      model.pitch += (pitch - model.pitch) * ease;
      model.body.rotation.set(model.roll, 0, model.pitch);
      // Wheels: rolling as it goes, the front ones turned with the steering
      // (into the slide while drifting).
      this.turned[n] += (kart.forward * dt) / KART.wheel;
      const steer = kart.drift ? -kart.drift * 0.3 : kart.steer * 0.42;
      g.updateMatrix();
      WHEELS.forEach((spot, w) => {
        turn.setFromAxisAngle(up, spot.front ? steer : 0).multiply(rolling.setFromAxisAngle(across, -this.turned[n]));
        wheel.compose(at.set(spot.x, RIDE, spot.z), turn, one);
        m.multiplyMatrices(g.matrix, wheel);
        this.tyres.setMatrixAt(n * 4 + w, m);
        this.rims.setMatrixAt(n * 4 + w, m);
      });
      // A boost's flame, its colour by what gave it.
      const boosting = kart.boost > 0;
      model.flame.visible = boosting;
      if (boosting) {
        const colour = kart.boostKind === 'violet' ? 0xa47bff : kart.boostKind === 'turbo' ? 0xff7a4a : 0xffb21e;
        model.flame.material.color.set(colour);
        const flicker = 0.75 + 0.25 * Math.sin(this.time * 60 + n) + 0.1 * Math.random();
        model.flame.scale.set(flicker * Math.min(1, kart.boost * 4), 1, 1);
      }
      // The shield, flickering as it runs out.
      model.shield.visible = kart.shield > 0 && (kart.shield > 1 || Math.floor(this.time * 12) % 2 === 0);
      // Sparks off the back wheels in a drift, their colour by its stage;
      // a trail behind a boost.
      const fx = Math.cos(kart.heading);
      const fz = -Math.sin(kart.heading);
      if (kart.drift && Math.random() < 0.85) {
        c.set(kart.stage === 2 ? 0xb07bff : kart.stage === 1 ? 0xffb21e : 0xd8d0ff);
        const sideWheel = kart.drift > 0 ? -1 : 1;
        for (const side of [-1, 1]) {
          const x = kart.x - fx * 0.035 + fz * side * 0.026;
          const z = kart.z - fz * 0.035 - fx * side * 0.026;
          if (side !== sideWheel && Math.random() < 0.5) continue;
          this.sparks.emit(x, kart.y + 0.006, z, -fx * 0.12 + (Math.random() - 0.5) * 0.15, 0.08 + Math.random() * 0.18, -fz * 0.12 + (Math.random() - 0.5) * 0.15, c, kart.stage ? 0.005 : 0.0035, 0.28, kart.y);
        }
      }
      if (boosting && Math.random() < 0.6) {
        c.set(kart.boostKind === 'violet' ? 0x8f63ff : 0xff9a3a);
        this.sparks.emit(kart.x - fx * 0.06, kart.y + 0.012, kart.z - fz * 0.06, -fx * 0.1, 0.03, -fz * 0.1, c, 0.006, 0.22, kart.y);
      }
    });
    this.tyres.instanceMatrix.needsUpdate = true;
    this.rims.instanceMatrix.needsUpdate = true;
    this.materials.shield.uniforms.time.value = this.time;
    const you = race.you;
    this.yours.visible = !you.parked;
    this.yours.position.set(you.x, you.y + 0.085 + Math.sin(this.time * 3) * 0.006, you.z);
    this.yours.rotation.y = this.time * 1.5;
    this.updateGhost();
  }

  /** The shadow's reach fitted to the set at whatever size it is drawn. */
  fitShadow() {
    const scale = this.root.getWorldScale(this.scaleNow || (this.scaleNow = new this.THREE.Vector3())).x;
    if (Math.abs(scale - this.shadowScale) < 1e-6) return;
    this.shadowScale = scale;
    const camera = this.light.shadow.camera;
    const reach = 1.25 * scale;
    Object.assign(camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.1 * scale, far: 4 * scale });
    camera.updateProjectionMatrix();
    this.light.shadow.bias = -0.0003;
    this.light.shadow.normalBias = 0.0008 * scale;
  }

  /** Where a place on the set is in the room. */
  toWorld(x, z, y = 0) {
    return this.content.localToWorld(new this.THREE.Vector3(x, y, z));
  }

  /** Where a place in the room is on the set: [x, z]. */
  toSet(point) {
    const local = this.content.worldToLocal(point.clone());
    return [local.x, local.z];
  }
}

// ------------------------------------------------------------------ outline

/**
 * The outline to aim with: the track's own shape, its middle line and both
 * barriers, laid flat; dashed where the floor under it is only assumed.
 * In the set's local units, centred as `KartSet.content` is.
 */
export function trackOutline(THREE, set, { dashed = false, colour = 0xeef0ff } = {}) {
  const { circuit } = set;
  const material = new THREE.MeshBasicMaterial({ color: colour, side: THREE.DoubleSide, transparent: true, opacity: 0.85, depthWrite: false });
  const position = [];
  const index = [];
  const line = (offset, width) => {
    const dash = Math.round(0.05 / circuit.step);
    let first = -1;
    for (let m = 0; m <= circuit.count; m += 1) {
      const i = m % circuit.count;
      const on = !dashed || Math.floor(m / dash) % 2 === 0;
      if (!on) {
        first = -1;
        continue;
      }
      const lx = circuit.tz[i];
      const lz = -circuit.tx[i];
      const base = position.length / 3;
      for (const d of [offset - width / 2, offset + width / 2]) position.push(circuit.x[i] + lx * d + set.content.position.x, 0, circuit.z[i] + lz * d + set.content.position.z);
      if (first >= 0) index.push(base - 2, base - 1, base + 1, base - 2, base + 1, base);
      first = base;
    }
  };
  line(WALL, 0.012);
  line(-WALL, 0.012);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  const group = new THREE.Group();
  group.name = dashed ? 'outline, dashed' : 'outline';
  group.add(new THREE.Mesh(geometry, material));
  if (!dashed) {
    // The asphalt, faintly.
    const fill = new THREE.BufferGeometry();
    const p = [];
    const ix = [];
    for (let m = 0; m <= circuit.count; m += 2) {
      const i = m % circuit.count;
      const lx = circuit.tz[i];
      const lz = -circuit.tx[i];
      for (const d of [-HALF_WIDTH, HALF_WIDTH]) p.push(circuit.x[i] + lx * d + set.content.position.x, 0, circuit.z[i] + lz * d + set.content.position.z);
      const b = p.length / 3;
      if (m) ix.push(b - 4, b - 3, b - 1, b - 4, b - 1, b - 2);
    }
    fill.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    fill.setIndex(ix);
    group.add(new THREE.Mesh(fill, new THREE.MeshBasicMaterial({ color: colour, side: THREE.DoubleSide, transparent: true, opacity: 0.12, depthWrite: false })));
  }
  for (const part of group.children) part.renderOrder = 5;
  return group;
}

// ------------------------------------------------------------------ sounds

/**
 * Skidway's sounds, made by the browser's Web Audio as they play: your
 * kart's engine rising with its speed, the start lights, boosts, drifts,
 * pick-ups, bumps, laps and the finish. Nothing is recorded or fetched.
 * Begun from a tap (`begin()`), which a browser needs before it plays.
 */
export class KartSounds {
  constructor() {
    this.context = null;
    this.on = true;
    this.engine = null;
  }

  /** From a tap: the browser's audio, started. False where there is none. */
  begin() {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return false;
    if (!this.context) {
      this.context = new Context();
      this.master = this.context.createGain();
      this.master.gain.value = this.on ? 0.8 : 0;
      const squeeze = this.context.createDynamicsCompressor();
      squeeze.threshold.value = -14;
      squeeze.ratio.value = 4;
      this.master.connect(squeeze).connect(this.context.destination);
      this.makeEngine();
    }
    if (this.context.state === 'suspended') this.context.resume();
    return true;
  }

  setOn(on) {
    this.on = on;
    if (this.master) this.master.gain.setTargetAtTime(on ? 0.8 : 0, this.context.currentTime, 0.05);
  }

  makeEngine() {
    const audio = this.context;
    const low = audio.createOscillator();
    low.type = 'sawtooth';
    const high = audio.createOscillator();
    high.type = 'square';
    const filter = audio.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 3;
    const level = audio.createGain();
    level.gain.value = 0;
    const highLevel = audio.createGain();
    highLevel.gain.value = 0.35;
    low.connect(filter);
    high.connect(highLevel).connect(filter);
    filter.connect(level).connect(this.master);
    low.start();
    high.start();
    // The tyres in a slide: noise through a band.
    const noise = audio.createBufferSource();
    noise.buffer = this.noise(1);
    noise.loop = true;
    const band = audio.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 2600;
    band.Q.value = 1.6;
    const slide = audio.createGain();
    slide.gain.value = 0;
    noise.connect(band).connect(slide).connect(this.master);
    noise.start();
    this.engine = { low, high, filter, level, slide };
  }

  noise(seconds) {
    const audio = this.context;
    const buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * seconds), audio.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  /** Every frame: your engine by your kart's speed and throttle. */
  drive(state, running) {
    if (!this.engine || this.context.state !== 'running') return;
    const now = this.context.currentTime;
    if (!running) {
      this.engine.level.gain.setTargetAtTime(0, now, 0.1);
      this.engine.slide.gain.setTargetAtTime(0, now, 0.05);
      return;
    }
    const speed = Math.abs(state.forward ?? state.speed ?? 0);
    const pitch = 58 + speed * 150 + (state.boost > 0 ? 40 : 0);
    this.engine.low.frequency.setTargetAtTime(pitch, now, 0.06);
    this.engine.high.frequency.setTargetAtTime(pitch * 2.01, now, 0.06);
    this.engine.filter.frequency.setTargetAtTime(380 + speed * 1500, now, 0.08);
    this.engine.level.gain.setTargetAtTime(0.05 + speed * 0.09, now, 0.1);
    this.engine.slide.gain.setTargetAtTime(state.drifting ? 0.045 : 0, now, 0.05);
  }

  /** A tone: `type`, from `f0` to `f1` Hz, `length` seconds, `level`, `delay` seconds from now. */
  tone(type, f0, f1, length, level, delay = 0) {
    const audio = this.context;
    if (!audio || audio.state !== 'running') return;
    const at = audio.currentTime + 0.01 + delay;
    const osc = audio.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, at);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(f1, at + length);
    const gain = audio.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(level, at + Math.min(0.02, length / 4));
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(gain).connect(this.master);
    osc.start(at);
    osc.stop(at + length + 0.02);
  }

  /** A rush of air: noise swept through a band from `f0` to `f1`. */
  rush(f0, f1, length, level, delay = 0) {
    const audio = this.context;
    if (!audio || audio.state !== 'running') return;
    const at = audio.currentTime + 0.01 + delay;
    const source = audio.createBufferSource();
    source.buffer = this.noise(length + 0.05);
    const band = audio.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 1.1;
    band.frequency.setValueAtTime(f0, at);
    band.frequency.exponentialRampToValueAtTime(f1, at + length);
    const gain = audio.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(level, at + length * 0.2);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    source.connect(band).connect(gain).connect(this.master);
    source.start(at);
  }

  /** What the race says happened, heard. Only yours are heard but for the lights and bumps near. */
  hear(events, you = 0) {
    for (const event of events) {
      const mine = event.kart === you;
      switch (event.type) {
        case 'light': this.tone('sine', 523, 523, 0.18, 0.22); break;
        case 'go': this.tone('sine', 1046, 1046, 0.45, 0.26); this.tone('triangle', 1568, 1568, 0.35, 0.08); break;
        case 'boost': if (mine) this.rush(500, 2800, 0.5, 0.2); break;
        case 'pad': if (mine) this.tone('triangle', 880, 1320, 0.12, 0.08); break;
        case 'driftStage': if (mine) this.tone('triangle', event.stage === 2 ? 1320 : 990, event.stage === 2 ? 1320 : 990, 0.08, 0.08); break;
        case 'gem': if (mine) { this.tone('sine', 1320, 1320, 0.09, 0.12); this.tone('sine', 1760, 1760, 0.14, 0.1, 0.07); } break;
        case 'item': if (mine) { this.tone('triangle', 784, 784, 0.1, 0.1); this.tone('triangle', 1175, 1175, 0.18, 0.1, 0.08); } break;
        case 'use':
          if (!mine) break;
          if (event.item === 'shield') { this.tone('sine', 660, 990, 0.5, 0.08); this.tone('sine', 663, 995, 0.5, 0.08); }
          if (event.item === 'oil') { this.rush(420, 160, 0.3, 0.2); this.tone('sine', 180, 70, 0.25, 0.12); }
          break;
        case 'spin': this.tone('sine', 900, 260, 0.6, mine ? 0.12 : 0.04); break;
        case 'shieldPop': this.tone('triangle', 1400, 500, 0.2, mine ? 0.1 : 0.04); break;
        case 'bump':
        case 'wall':
          if (mine || event.other === you) { this.tone('sine', 140, 60, 0.09, Math.min(0.3, 0.1 + event.strength * 0.5)); this.rush(1800, 900, 0.05, 0.06); }
          break;
        case 'lap':
          if (!mine) break;
          this.tone('triangle', 784, 784, 0.12, 0.12);
          this.tone('triangle', 1046, 1046, 0.2, 0.12, 0.1);
          if (event.last) this.tone('triangle', 1318, 1318, 0.25, 0.12, 0.22);
          break;
        case 'finish':
          if (!mine) break;
          [523, 659, 784, 1046].forEach((f, i) => this.tone('triangle', f, f, 0.22, 0.14, i * 0.11));
          if (event.place === 1) [1318, 1568, 2093].forEach((f, i) => this.tone('sine', f, f, 0.35, 0.08, 0.5 + i * 0.09));
          break;
        default: break;
      }
    }
  }
}
