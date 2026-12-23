/**
 * A kite in the real sky: the kites drawn, their line and tails, and the
 * sounds. Handed the page's Three.js; the rules are in
 * `quar-kite-flight.js`.
 *
 * Three kites of the demo's own design: a diamond with a ribbon tail and
 * bows, a delta with two streamers, and a box kite of two cells. Each is
 * drawn at its own size where the flight puts it, as far off as the line is
 * long, and no smaller than `LEAST_DEGREES` across as seen, so that it can
 * be followed at 70 m. Where the sky module knows the sky along it, it is
 * drawn through the sky's mask (`SkyMask.apply`), so that it goes behind
 * real roofs and trees; elsewhere (the made-up room, a sky not yet looked
 * at) it is drawn as it is. The line is a ribbon a couple of pixels wide
 * from the hand to the kite, sagging as it slackens, masked by the sky only
 * beyond the first few metres, which are always in front.
 */

import { KITES, vectors } from './quar-kite-flight.js?v=c16f27a109';

const { add, sub, scale, cross, unit, length } = vectors;

/** The least size a kite is drawn at, as seen, in degrees. */
export const LEAST_DEGREES = 2.6;

/** Where the line leaves the phone, in the camera's own axes. */
export const HAND = [0, -0.16, -0.32];

/** The line's width on the screen, in CSS pixels. */
const LINE_PIXELS = 2;

const COLOURS = {
  violet: 0x8a44d0,
  lilac: 0xcdb2f5,
  amber: 0xffb84d,
  coral: 0xff6f6a,
  teal: 0x2bb3a6,
  cream: 0xf6efe0,
  ink: 0x241838,
  spar: 0x3a2a1c,
};

// ------------------------------------------------------------------ pictures

function canvasOf(width, height = width) {
  if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;

/** The diamond's sail: four panels, a white ring at the middle. */
function paintDiamond(g, size) {
  const m = size / 2;
  const top = [m, 0];
  const right = [size, size * 0.45];
  const bottom = [m, size];
  const left = [0, size * 0.45];
  const mid = [m, size * 0.45];
  const panels = [
    [top, right, mid, COLOURS.violet],
    [right, bottom, mid, COLOURS.amber],
    [bottom, left, mid, COLOURS.coral],
    [left, top, mid, COLOURS.lilac],
  ];
  g.fillStyle = hex(COLOURS.cream);
  g.fillRect(0, 0, size, size);
  for (const [a, b, c, colour] of panels) {
    g.fillStyle = hex(colour);
    g.beginPath();
    g.moveTo(...a);
    g.lineTo(...b);
    g.lineTo(...c);
    g.closePath();
    g.fill();
  }
  g.strokeStyle = hex(COLOURS.cream);
  g.lineWidth = size * 0.035;
  g.beginPath();
  g.arc(m, size * 0.45, size * 0.13, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = hex(COLOURS.ink);
  g.beginPath();
  g.arc(m, size * 0.45, size * 0.05, 0, Math.PI * 2);
  g.fill();
  // A hem round the edge.
  g.strokeStyle = 'rgba(36, 24, 56, 0.55)';
  g.lineWidth = size * 0.02;
  g.beginPath();
  g.moveTo(...top);
  g.lineTo(...right);
  g.lineTo(...bottom);
  g.lineTo(...left);
  g.closePath();
  g.stroke();
}

/** The delta's sail: bands across it from the nose. */
function paintDelta(g, size) {
  const bands = [COLOURS.teal, COLOURS.cream, COLOURS.violet, COLOURS.cream, COLOURS.amber];
  for (let i = 0; i < bands.length; i += 1) {
    g.fillStyle = hex(bands[i]);
    g.fillRect(0, (i * size) / bands.length, size, size / bands.length + 1);
  }
  // Chevrons along the middle.
  g.fillStyle = hex(COLOURS.ink);
  for (let i = 0; i < 3; i += 1) {
    const y = size * (0.3 + i * 0.16);
    g.beginPath();
    g.moveTo(size / 2, y);
    g.lineTo(size / 2 + size * 0.09, y + size * 0.08);
    g.lineTo(size / 2 + size * 0.05, y + size * 0.08);
    g.lineTo(size / 2, y + size * 0.04);
    g.lineTo(size / 2 - size * 0.05, y + size * 0.08);
    g.lineTo(size / 2 - size * 0.09, y + size * 0.08);
    g.closePath();
    g.fill();
  }
}

/** A box kite's cell: coral with a band. */
function paintCell(g, size) {
  g.fillStyle = hex(COLOURS.coral);
  g.fillRect(0, 0, size, size);
  g.fillStyle = hex(COLOURS.cream);
  g.fillRect(0, size * 0.42, size, size * 0.16);
  g.fillStyle = hex(COLOURS.violet);
  g.fillRect(0, size * 0.46, size, size * 0.08);
}

/** A texture painted again whenever the graphics context comes back. */
function picture(THREE, paint, size = 256) {
  const canvas = canvasOf(size);
  const g = canvas.getContext('2d');
  paint(g, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.repaint = () => {
    paint(g, size);
    texture.needsUpdate = true;
  };
  return texture;
}

/** A kite drawn on a canvas, for the choice and the records: `kind` as in `KITES`. */
export function drawKite(canvas, kind) {
  const g = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  g.clearRect(0, 0, w, h);
  g.save();
  g.translate(w / 2, h * 0.46);
  const s = Math.min(w, h) / 2.4;
  g.lineJoin = 'round';
  if (kind === 'diamond') {
    const pts = [[0, -1], [0.72, -0.12], [0, 0.82], [-0.72, -0.12]];
    const mid = [0, -0.12];
    const colours = [COLOURS.violet, COLOURS.amber, COLOURS.coral, COLOURS.lilac];
    for (let i = 0; i < 4; i += 1) {
      const a = pts[i];
      const b = pts[(i + 1) % 4];
      g.fillStyle = hex(colours[i]);
      g.beginPath();
      g.moveTo(a[0] * s, a[1] * s);
      g.lineTo(b[0] * s, b[1] * s);
      g.lineTo(mid[0] * s, mid[1] * s);
      g.closePath();
      g.fill();
    }
    g.strokeStyle = hex(COLOURS.cream);
    g.lineWidth = s * 0.06;
    g.beginPath();
    g.arc(0, -0.12 * s, 0.2 * s, 0, Math.PI * 2);
    g.stroke();
    // The tail with its bows.
    g.strokeStyle = hex(COLOURS.cream);
    g.lineWidth = Math.max(1.5, s * 0.03);
    g.beginPath();
    g.moveTo(0, 0.82 * s);
    g.bezierCurveTo(0.3 * s, 1.05 * s, -0.2 * s, 1.15 * s, 0.1 * s, 1.3 * s);
    g.stroke();
    g.fillStyle = hex(COLOURS.violet);
    for (const [x, y] of [[0.12, 0.98], [0.02, 1.15]]) {
      g.beginPath();
      g.moveTo(x * s, y * s);
      g.lineTo((x - 0.09) * s, (y - 0.05) * s);
      g.lineTo((x - 0.09) * s, (y + 0.05) * s);
      g.closePath();
      g.moveTo(x * s, y * s);
      g.lineTo((x + 0.09) * s, (y - 0.05) * s);
      g.lineTo((x + 0.09) * s, (y + 0.05) * s);
      g.closePath();
      g.fill();
    }
  } else if (kind === 'delta') {
    const nose = [0, -0.8];
    const left = [-1.05, 0.42];
    const right = [1.05, 0.42];
    const tail = [0, 0.32];
    const bands = [COLOURS.teal, COLOURS.cream, COLOURS.violet, COLOURS.cream, COLOURS.amber];
    g.save();
    g.beginPath();
    g.moveTo(nose[0] * s, nose[1] * s);
    g.lineTo(right[0] * s, right[1] * s);
    g.lineTo(tail[0] * s, tail[1] * s);
    g.lineTo(left[0] * s, left[1] * s);
    g.closePath();
    g.clip();
    for (let i = 0; i < bands.length; i += 1) {
      g.fillStyle = hex(bands[i]);
      g.fillRect(-1.1 * s, (-0.8 + (i * 1.22) / bands.length) * s, 2.2 * s, (1.22 / bands.length) * s + 1);
    }
    g.restore();
    g.strokeStyle = hex(COLOURS.spar);
    g.lineWidth = Math.max(1.5, s * 0.035);
    g.beginPath();
    g.moveTo(nose[0] * s, nose[1] * s);
    g.lineTo(tail[0] * s, tail[1] * s);
    g.stroke();
    g.strokeStyle = hex(COLOURS.teal);
    g.lineWidth = Math.max(1.5, s * 0.03);
    for (const side of [-1, 1]) {
      g.beginPath();
      g.moveTo(side * 1.0 * s, 0.42 * s);
      g.bezierCurveTo(side * 1.05 * s, 0.75 * s, side * 0.85 * s, 0.9 * s, side * 0.95 * s, 1.15 * s);
      g.stroke();
    }
  } else {
    // The box kite, seen a little from the side: two cells on four longerons.
    const cell = (y) => {
      g.fillStyle = hex(COLOURS.coral);
      g.fillRect(-0.42 * s, y * s, 0.62 * s, 0.5 * s);
      g.fillStyle = '#c4504c';
      g.beginPath();
      g.moveTo(0.2 * s, y * s);
      g.lineTo(0.5 * s, (y - 0.08) * s);
      g.lineTo(0.5 * s, (y + 0.42) * s);
      g.lineTo(0.2 * s, (y + 0.5) * s);
      g.closePath();
      g.fill();
      g.fillStyle = hex(COLOURS.cream);
      g.fillRect(-0.42 * s, (y + 0.21) * s, 0.62 * s, 0.08 * s);
    };
    cell(-1.02);
    cell(0.32);
    g.strokeStyle = hex(COLOURS.spar);
    g.lineWidth = Math.max(1.5, s * 0.04);
    for (const x of [-0.42, 0.2]) {
      g.beginPath();
      g.moveTo(x * s, -1.02 * s);
      g.lineTo(x * s, 0.82 * s);
      g.stroke();
    }
    g.beginPath();
    g.moveTo(0.5 * s, -1.1 * s);
    g.lineTo(0.5 * s, 0.74 * s);
    g.stroke();
  }
  g.restore();
}

// ------------------------------------------------------------------ the kites

/** A flat sail from triangles in the kite's axes (x right, y to the nose, z towards the person), with UVs from x and y. */
function sail(THREE, points, triangles, { u = [-0.5, 0.5], v = [-0.5, 0.5] } = {}) {
  const position = [];
  const uv = [];
  for (const [x, y, z] of points) {
    position.push(x, y, z);
    uv.push((x - u[0]) / (u[1] - u[0]), (y - v[0]) / (v[1] - v[0]));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(triangles.flat());
  geometry.computeVertexNormals();
  return geometry;
}

/** A spar: a thin rod from a to b. */
function spar(THREE, material, a, b, radius = 0.006) {
  const from = new THREE.Vector3(...a);
  const to = new THREE.Vector3(...b);
  const along = to.clone().sub(from);
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, along.length(), 6, 1), material);
  rod.position.copy(from).addScaledVector(along, 0.5);
  rod.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.normalize());
  return rod;
}

/** A kite of each kind: its group, its sails and rods, where its line is tied, and where its tails hang from. */
function buildKites(THREE) {
  const sparMaterial = new THREE.MeshStandardMaterial({ color: COLOURS.spar, roughness: 0.55 });
  const kites = {};

  // The diamond: four panels bowed back along the cross spar.
  {
    const texture = picture(THREE, paintDiamond);
    const material = new THREE.MeshStandardMaterial({ map: texture, side: THREE.DoubleSide, roughness: 0.62 });
    const h = KITES.diamond.height;
    const w = KITES.diamond.width;
    const top = h * 0.58;
    const bottom = -h * 0.42;
    const cross = h * 0.14;
    const points = [
      [0, top, 0], [w / 2, cross, -0.08], [0, bottom, 0], [-w / 2, cross, -0.08], [0, cross, 0.03],
      [w / 4, (top + cross) / 2, -0.03], [w / 4, (cross + bottom) / 2, -0.03], [-w / 4, (cross + bottom) / 2, -0.03], [-w / 4, (top + cross) / 2, -0.03],
    ];
    const triangles = [[0, 8, 4], [0, 4, 5], [5, 4, 1], [1, 4, 6], [6, 4, 2], [2, 4, 7], [7, 4, 3], [3, 4, 8]];
    const group = new THREE.Group();
    group.add(new THREE.Mesh(sail(THREE, points, triangles, { u: [-w / 2, w / 2], v: [bottom, top] }), material));
    group.add(spar(THREE, sparMaterial, [0, top, 0.01], [0, bottom, 0.01]));
    group.add(spar(THREE, sparMaterial, [-w / 2, cross, -0.07], [0, cross, 0.04]));
    group.add(spar(THREE, sparMaterial, [0, cross, 0.04], [w / 2, cross, -0.07]));
    kites.diamond = { group, textures: [texture], tie: [0, h * 0.22, 0.32], tails: [{ from: [0, bottom, 0], points: 18, step: 0.12, width: 0.035, bows: true }] };
  }

  // The delta: a wide triangle with a keel below its spine and a spreader.
  {
    const texture = picture(THREE, paintDelta);
    const material = new THREE.MeshStandardMaterial({ map: texture, side: THREE.DoubleSide, roughness: 0.5 });
    const w = KITES.delta.width;
    const nose = 0.45;
    const tip = -0.32;
    const trail = -0.26;
    const points = [[0, nose, 0], [-w / 2, tip, -0.08], [0, trail, 0], [w / 2, tip, -0.08], [0, 0.05, 0.02]];
    const triangles = [[0, 1, 4], [4, 1, 2], [0, 4, 3], [4, 2, 3]];
    const group = new THREE.Group();
    group.add(new THREE.Mesh(sail(THREE, points, triangles, { u: [-w / 2, w / 2], v: [trail - 0.1, nose] }), material));
    const keelMaterial = new THREE.MeshStandardMaterial({ color: COLOURS.violet, side: THREE.DoubleSide, roughness: 0.5 });
    group.add(new THREE.Mesh(sail(THREE, [[0, 0.22, 0.01], [0, -0.16, 0.01], [0, 0.0, 0.24]], [[0, 1, 2]]), keelMaterial));
    group.add(spar(THREE, sparMaterial, [0, nose, 0.01], [0, trail, 0.01]));
    group.add(spar(THREE, sparMaterial, [0, nose, 0.005], [-w / 2, tip, -0.075], 0.005));
    group.add(spar(THREE, sparMaterial, [0, nose, 0.005], [w / 2, tip, -0.075], 0.005));
    group.add(spar(THREE, sparMaterial, [-w * 0.27, -0.03, -0.045], [w * 0.27, -0.03, -0.045], 0.004));
    kites.delta = {
      group,
      textures: [texture],
      tie: [0, 0.0, 0.24],
      tails: [
        { from: [-w / 2, tip, -0.08], points: 10, step: 0.11, width: 0.03, colour: COLOURS.teal },
        { from: [w / 2, tip, -0.08], points: 10, step: 0.11, width: 0.03, colour: COLOURS.teal },
      ],
    };
  }

  // The box kite: two cells on four longerons, a face to the wind.
  {
    const texture = picture(THREE, paintCell, 128);
    const material = new THREE.MeshStandardMaterial({ map: texture, side: THREE.DoubleSide, roughness: 0.6 });
    const half = KITES.box.width / 2;
    const h = KITES.box.height;
    const group = new THREE.Group();
    const corners = [[-half, half], [half, half], [half, -half], [-half, -half]];
    for (const [y0, y1] of [[h * 0.2, h * 0.5], [-h * 0.5, -h * 0.2]]) {
      const points = [];
      const triangles = [];
      for (let i = 0; i < 4; i += 1) {
        const [ax, az] = corners[i];
        const [bx, bz] = corners[(i + 1) % 4];
        const base = points.length;
        points.push([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az]);
        triangles.push([base, base + 1, base + 2], [base, base + 2, base + 3]);
      }
      const geometry = sail(THREE, points, triangles, { u: [-half, half], v: [y0, y1] });
      // Each face its own picture across: u along its width.
      const uv = geometry.getAttribute('uv');
      for (let i = 0; i < 4; i += 1) {
        uv.setXY(i * 4, 0, 0);
        uv.setXY(i * 4 + 1, 1, 0);
        uv.setXY(i * 4 + 2, 1, 1);
        uv.setXY(i * 4 + 3, 0, 1);
      }
      group.add(new THREE.Mesh(geometry, material));
    }
    for (const [x, z] of corners) group.add(spar(THREE, sparMaterial, [x, -h * 0.5, z], [x, h * 0.5, z], 0.006));
    group.add(spar(THREE, sparMaterial, [-half, h * 0.35, half], [half, h * 0.35, -half], 0.004));
    group.add(spar(THREE, sparMaterial, [-half, -h * 0.35, half], [half, -h * 0.35, -half], 0.004));
    kites.box = { group, textures: [texture], tie: [0, h * 0.28, half + 0.18], tails: [] };
  }

  return { kites, sparMaterial };
}

// ------------------------------------------------------------------ ribbons

/**
 * A ribbon a few pixels wide that faces the camera: the line, a tail. Its
 * points are laid each frame (`lay`); beyond `near` metres from the camera
 * it is drawn through the sky's mask where `masked` is on.
 */
class Ribbon {
  constructor(THREE, mask, { points, colour = COLOURS.cream, near = 6, opacity = 0.95, colours = null }) {
    this.THREE = THREE;
    this.count = points;
    const geometry = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(points * 2 * 3), 3);
    this.position.setUsage(THREE.DynamicDrawUsage);
    const side = new Float32Array(points * 2);
    const tint = new Float32Array(points * 2 * 3);
    const base = new THREE.Color(colour);
    for (let i = 0; i < points; i += 1) {
      side[i * 2] = -1;
      side[i * 2 + 1] = 1;
      const c = colours ? new THREE.Color(colours[i % colours.length]) : base;
      for (let k = 0; k < 2; k += 1) tint.set([c.r, c.g, c.b], (i * 2 + k) * 3);
    }
    geometry.setAttribute('position', this.position);
    geometry.setAttribute('side', new THREE.BufferAttribute(side, 1));
    geometry.setAttribute('tint', new THREE.BufferAttribute(tint, 3));
    const index = [];
    for (let i = 0; i < points - 1; i += 1) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geometry.setIndex(index);
    this.uniforms = {
      ...(mask ? mask.uniforms : {}),
      uMasked: { value: 0 },
      uNear: { value: near },
      uOpacity: { value: opacity },
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute float side;
        attribute vec3 tint;
        varying vec3 vWorld;
        varying vec3 vTint;
        varying float vSide;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vWorld = world.xyz;
          vTint = tint;
          vSide = side;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: /* glsl */ `
        ${mask ? mask.glsl : 'float quarSkyAt(vec3 d) { return 1.0; }'}
        uniform float uMasked;
        uniform float uNear;
        uniform float uOpacity;
        varying vec3 vWorld;
        varying vec3 vTint;
        varying float vSide;
        void main() {
          vec3 towards = vWorld - cameraPosition;
          float far = smoothstep(uNear, uNear * 1.8, length(towards));
          float sky = uMasked > 0.5 ? mix(1.0, quarSkyAt(towards), far) : 1.0;
          float edge = 1.0 - smoothstep(0.55, 1.0, abs(vSide));
          gl_FragColor = vec4(vTint * uOpacity * sky * edge, uOpacity * sky * edge);
        }
      `,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  /** Lays the ribbon along `points` (world positions), `pixels` wide as seen from `eye`. */
  lay(points, eye, pixelSize, pixels, widths = null) {
    const array = this.position.array;
    const n = Math.min(points.length, this.count);
    for (let i = 0; i < this.count; i += 1) {
      const p = points[Math.min(i, n - 1)];
      const prev = points[Math.max(0, Math.min(i, n - 1) - 1)];
      const next = points[Math.min(n - 1, Math.min(i, n - 1) + 1)];
      const tangent = unit(sub(next, prev), [0, 1, 0]);
      const towards = sub(p, eye);
      const distance = length(towards);
      const across = unit(cross(tangent, towards), [1, 0, 0]);
      const half = Math.max(pixelSize * distance * pixels * 0.5, widths ? widths[Math.min(i, n - 1)] * 0.5 : 0);
      array.set(add(p, scale(across, -half)), i * 6);
      array.set(add(p, scale(across, half)), i * 6 + 3);
    }
    this.position.needsUpdate = true;
  }
}

// ------------------------------------------------------------------ tails

/** A tail streaming from the kite in the air: a chain of points kept apart, blown back by the air going past. */
class Tail {
  constructor(count, step) {
    this.count = count;
    this.step = step;
    this.points = null;
    this.before = null;
  }

  reset(from, down) {
    this.points = Array.from({ length: this.count }, (_, i) => add(from, scale(down, i * this.step)));
    this.before = this.points.map((p) => [...p]);
  }

  /** Follows `from` (where it hangs from), with the air going past at `air` (metres a second, in the world). */
  update(dt, from, air, down) {
    if (!this.points) this.reset(from, down);
    const steps = Math.min(4, Math.max(1, Math.ceil(dt / (1 / 60))));
    const h = Math.min(dt, 0.25) / steps;
    for (let s = 0; s < steps; s += 1) {
      for (let i = 1; i < this.count; i += 1) {
        const p = this.points[i];
        const q = this.before[i];
        const velocity = scale(sub(p, q), 1 / Math.max(h, 1e-4));
        // The air drags each piece towards its own speed; a little gravity.
        const drag = scale(sub(air, velocity), 3.2);
        const accel = add(drag, [0, -2.2, 0]);
        const next = add(add(p, scale(sub(p, q), 0.92)), scale(accel, h * h));
        this.before[i] = p;
        this.points[i] = next;
      }
      this.points[0] = [...from];
      this.before[0] = [...from];
      for (let k = 0; k < 3; k += 1) {
        for (let i = 1; i < this.count; i += 1) {
          const a = this.points[i - 1];
          const b = this.points[i];
          const gap = sub(b, a);
          const l = length(gap) || 1e-6;
          this.points[i] = add(a, scale(gap, this.step / l));
        }
      }
    }
  }
}

// ------------------------------------------------------------------ the scene

/**
 * The kite in the scene: `root` holds the kite, its line and tails, in the
 * world (add it to the scene). `update(dt, ...)` each frame drawn.
 */
export class KiteView {
  constructor(THREE, { mask = null } = {}) {
    this.THREE = THREE;
    this.mask = mask;
    this.root = new THREE.Group();
    this.root.name = 'kite';
    const { kites, sparMaterial } = buildKites(THREE);
    this.kites = kites;
    this.sparMaterial = sparMaterial;
    this.kind = 'diamond';
    this.holder = new THREE.Group();
    this.root.add(this.holder);
    for (const [kind, kite] of Object.entries(kites)) {
      kite.group.visible = kind === this.kind;
      this.holder.add(kite.group);
      // Each material, and a copy of it drawn through the sky's mask.
      kite.meshes = [];
      kite.group.traverse((o) => {
        if (!o.isMesh) return;
        const plain = o.material;
        let masked = plain;
        if (mask) {
          masked = plain.clone();
          mask.apply(masked);
        }
        kite.meshes.push({ mesh: o, plain, masked });
      });
    }
    this.line = new Ribbon(THREE, mask, { points: 48, colour: COLOURS.cream, near: 5, opacity: 0.9 });
    this.root.add(this.line.mesh);
    // Tails: a ribbon each, and bows on the diamond's.
    this.tails = {};
    for (const [kind, kite] of Object.entries(kites)) {
      this.tails[kind] = kite.tails.map((t) => {
        const colours = t.bows ? [COLOURS.cream, COLOURS.cream, COLOURS.violet] : [t.colour ?? COLOURS.cream];
        const ribbon = new Ribbon(THREE, mask, { points: t.points, colours, near: 0, opacity: 0.95 });
        ribbon.mesh.visible = false;
        this.root.add(ribbon.mesh);
        return { ...t, chain: new Tail(t.points, t.step), ribbon };
      });
    }
    this.bows = this.makeBows();
    this.root.add(this.bows);
    this.lineWidth = LINE_PIXELS;
    this.drawnAt = null;
    this.drawnSize = 1;
    this.wasAt = null;
    this.masked = false;
    this.flutter = 0;
    this.time = 0;
    this.root.visible = false;
  }

  /** The diamond's bows: small double triangles on every third piece of its tail. */
  makeBows() {
    const THREE = this.THREE;
    const shape = new THREE.BufferGeometry();
    const b = 0.07;
    shape.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, -b, b * 0.6, 0, -b, -b * 0.6, 0, 0, 0, 0, b, -b * 0.6, 0, b, b * 0.6, 0], 3));
    shape.computeVertexNormals();
    const plain = new THREE.MeshStandardMaterial({ color: COLOURS.violet, side: THREE.DoubleSide, roughness: 0.55 });
    let masked = plain;
    if (this.mask) {
      masked = plain.clone();
      this.mask.apply(masked);
    }
    const bows = new THREE.InstancedMesh(shape, plain, 6);
    bows.userData.materials = { plain, masked };
    bows.frustumCulled = false;
    bows.count = 0;
    return bows;
  }

  setKind(kind) {
    if (!this.kites[kind]) return;
    this.kind = kind;
    for (const [id, kite] of Object.entries(this.kites)) kite.group.visible = id === kind;
    for (const [id, tails] of Object.entries(this.tails)) for (const t of tails) {
      t.ribbon.mesh.visible = false;
      if (id === kind) t.chain.points = null;
    }
  }

  /** Every texture painted again after a lost graphics context. */
  repaint() {
    for (const kite of Object.values(this.kites)) for (const t of kite.textures) t.repaint();
  }

  /** Drawn through the sky's mask, or as they are. */
  setMasked(on) {
    if (on === this.masked && this.maskSet) return;
    this.maskSet = true;
    this.masked = on;
    for (const kite of Object.values(this.kites)) for (const m of kite.meshes) m.mesh.material = on ? m.masked : m.plain;
    this.bows.material = on ? this.bows.userData.materials.masked : this.bows.userData.materials.plain;
    this.line.uniforms.uMasked.value = on ? 1 : 0;
    for (const tails of Object.values(this.tails)) for (const t of tails) t.ribbon.uniforms.uMasked.value = on ? 1 : 0;
  }

  /** Where the line leaves the phone, in the world. */
  hand(camera) {
    const THREE = this.THREE;
    return new THREE.Vector3(...HAND).applyMatrix4(camera.matrixWorld).toArray();
  }

  /**
   * The kite drawn for this frame: `flight` (its state), `anchor` where the
   * hand is (the world), `camera`, `pixelSize` (the world's size of a pixel
   * at one unit off, for the line's width), `masked` whether to draw through
   * the sky's mask, and `shown` whether to draw at all.
   */
  update(dt, { flight, anchor, camera, pixelSize, masked = false, shown = true }) {
    this.time += dt;
    const THREE = this.THREE;
    this.root.visible = shown && flight.phase !== 'ready' && flight.phase !== 'over';
    if (!this.root.visible) {
      this.wasAt = null;
      return;
    }
    this.setMasked(masked);
    const kite = this.kites[this.kind];
    const d = flight.direction;
    const at = add(anchor, scale(d, flight.line));
    const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld).toArray();
    const seenFrom = length(sub(at, eye));
    // No smaller than LEAST_DEGREES across, as seen.
    const height = KITES[this.kind].height;
    const least = (Math.tan((LEAST_DEGREES * Math.PI) / 180) * seenFrom) / height;
    const size = Math.max(1, least);
    this.drawnSize = size;

    // The kite's axes: its nose, and its face towards the hand; tipped back
    // as it flies, and fluttering where it is caught.
    let nose = flight.nose;
    let face = scale(d, -1);
    const caught = flight.phase === 'snagged';
    const fallen = flight.phase === 'down' || flight.phase === 'landed';
    if (fallen && flight.height < 0.4) {
      // Lying on the ground, face up, its nose away.
      face = [0, 1, 0];
      nose = unit([d[0], 0, d[2]], [0, 0, -1]);
    }
    const right = unit(cross(nose, face), [1, 0, 0]);
    const basis = new THREE.Matrix4().makeBasis(new THREE.Vector3(...right), new THREE.Vector3(...nose), new THREE.Vector3(...unit(cross(right, nose))));
    const turn = new THREE.Quaternion().setFromRotationMatrix(basis);
    const tilt = fallen && flight.height < 0.4 ? 0 : -0.26 + (caught ? 0.5 * Math.sin(this.time * 9) * 0.3 : 0);
    turn.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), tilt));
    if (caught) turn.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.35 + 0.12 * Math.sin(this.time * 13)));
    // The phases of the sail's flutter: a kite without lift trembles.
    const shake = (1 - flight.lift) * 0.05 * Math.sin(this.time * 31) + (caught ? 0.06 * Math.sin(this.time * 23) : 0);
    turn.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), shake));
    this.holder.position.set(...at);
    this.holder.quaternion.copy(turn);
    this.holder.scale.setScalar(size);
    this.holder.updateMatrixWorld(true);
    this.drawnAt = at;

    // The line: from the hand to where it is tied, sagging as it slackens.
    const tie = new THREE.Vector3(...kite.tie).applyMatrix4(this.holder.matrixWorld).toArray();
    const span = sub(tie, anchor);
    const slack = caught || fallen ? 0.14 : Math.max(0.012, 0.09 - 0.018 * Math.min(4, flight.tension));
    const sag = length(span) * slack;
    const points = [];
    for (let i = 0; i < this.line.count; i += 1) {
      const s = i / (this.line.count - 1);
      const p = add(anchor, scale(span, s));
      p[1] -= sag * 4 * s * (1 - s);
      points.push(p);
    }
    this.line.lay(points, eye, pixelSize, this.lineWidth);

    // The air going past the kite: the wind, less the kite's own motion.
    const velocity = this.wasAt && dt > 0 ? scale(sub(at, this.wasAt), 1 / dt) : [0, 0, 0];
    this.wasAt = at;
    const wind = flight.wind;
    const air = sub(scale(wind.way, wind.speed), velocity);
    const down = unit(sub(scale(nose, -1), [0, 0, 0]), [0, -1, 0]);
    let bow = 0;
    const matrix = new THREE.Matrix4();
    for (const t of this.tails[this.kind]) {
      const from = new THREE.Vector3(...t.from).applyMatrix4(this.holder.matrixWorld).toArray();
      t.chain.step = t.step * size;
      t.chain.update(dt, from, caught || fallen ? [0, -1, 0] : air, down);
      t.ribbon.mesh.visible = true;
      const widths = t.chain.points.map(() => t.width * size);
      t.ribbon.lay(t.chain.points, eye, pixelSize, 1.4, widths);
      if (t.bows) {
        for (let i = 3; i < t.chain.points.length && bow < this.bows.instanceMatrix.count; i += 3) {
          const p = t.chain.points[i];
          const along = unit(sub(t.chain.points[i - 1], p));
          const towards = unit(sub(eye, p));
          const x = unit(cross(along, towards), [1, 0, 0]);
          const y = unit(cross(towards, x));
          matrix.makeBasis(new THREE.Vector3(...x), new THREE.Vector3(...y), new THREE.Vector3(...towards));
          matrix.scale(new THREE.Vector3(size, size, size));
          matrix.setPosition(...p);
          this.bows.setMatrixAt(bow, matrix);
          bow += 1;
        }
      }
    }
    this.bows.count = bow;
    this.bows.instanceMatrix.needsUpdate = true;
  }

  /** Every material made ready (both ways, through the mask and not) behind the start screen. */
  warmUp(renderer, scene, camera) {
    const was = this.root.visible;
    const wasKind = this.kind;
    const ahead = new this.THREE.Vector3(0, 0, -4).applyMatrix4(camera.matrixWorld);
    this.root.visible = true;
    this.holder.position.copy(ahead);
    for (const kite of Object.values(this.kites)) kite.group.visible = true;
    for (const tails of Object.values(this.tails)) for (const t of tails) t.ribbon.mesh.visible = true;
    this.bows.count = 1;
    for (const on of [true, false]) {
      this.maskSet = false;
      this.setMasked(on);
      renderer.compile(scene, camera);
    }
    renderer.render(scene, camera);
    this.root.visible = was;
    this.setKind(wasKind);
    this.bows.count = 0;
  }

  state() {
    return {
      shown: this.root.visible,
      kind: this.kind,
      at: this.drawnAt ? [...this.drawnAt] : null,
      size: this.drawnSize,
      masked: this.masked,
    };
  }
}

// ------------------------------------------------------------------ sounds

/**
 * The kite's sounds, made as they play (Web Audio): the wind, louder in
 * gusts; the sail fluttering when it loses its lift; the line humming as it
 * pulls; the reel's ratchet; a launch, a snag in the branches, a fall, a
 * record. Begun from the first tap.
 */
export class KiteSounds {
  constructor() {
    this.context = null;
    this.on = true;
    this.lastTick = 0;
  }

  wake() {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    if (!this.context) {
      this.context = new Context();
      this.out = this.context.createDynamicsCompressor();
      this.out.connect(this.context.destination);
      this.makeBeds();
    }
    if (this.context.state === 'suspended') this.context.resume();
  }

  get running() {
    return this.on && this.context && this.context.state === 'running';
  }

  noiseBuffer(seconds = 2) {
    const c = this.context;
    const buffer = c.createBuffer(1, Math.ceil(seconds * c.sampleRate), c.sampleRate);
    const data = buffer.getChannelData(0);
    let brown = 0;
    for (let i = 0; i < data.length; i += 1) {
      const white = Math.random() * 2 - 1;
      brown = (brown + 0.02 * white) / 1.02;
      data[i] = white * 0.5 + brown * 3;
    }
    return buffer;
  }

  /** The beds that play all the while, silent until asked: wind, flutter, hum. */
  makeBeds() {
    const c = this.context;
    const loop = (buffer) => {
      const source = c.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.start();
      return source;
    };
    const noise = this.noiseBuffer(3);
    // The wind: low noise, its brightness and loudness by its speed.
    this.windFilter = c.createBiquadFilter();
    this.windFilter.type = 'lowpass';
    this.windFilter.frequency.value = 500;
    this.windGain = c.createGain();
    this.windGain.gain.value = 0;
    loop(noise).connect(this.windFilter).connect(this.windGain).connect(this.out);
    // The sail fluttering: noise through a band, beaten by a fast wobble.
    this.flutterFilter = c.createBiquadFilter();
    this.flutterFilter.type = 'bandpass';
    this.flutterFilter.frequency.value = 900;
    this.flutterFilter.Q.value = 0.9;
    this.flutterGain = c.createGain();
    this.flutterGain.gain.value = 0;
    const beat = c.createGain();
    beat.gain.value = 0.5;
    const wobble = c.createOscillator();
    wobble.frequency.value = 17;
    const depth = c.createGain();
    depth.gain.value = 0.5;
    wobble.connect(depth).connect(beat.gain);
    wobble.start();
    loop(noise).connect(this.flutterFilter).connect(beat).connect(this.flutterGain).connect(this.out);
    // The line humming: a thin tone through a narrow band, its pitch by the pull.
    this.hum = c.createOscillator();
    this.hum.type = 'sawtooth';
    this.hum.frequency.value = 220;
    this.humFilter = c.createBiquadFilter();
    this.humFilter.type = 'bandpass';
    this.humFilter.Q.value = 12;
    this.humFilter.frequency.value = 660;
    this.humGain = c.createGain();
    this.humGain.gain.value = 0;
    this.hum.connect(this.humFilter).connect(this.humGain).connect(this.out);
    this.hum.start();
  }

  /** Each frame: the beds from how the flight stands. */
  update(state) {
    if (!this.context || !this.windGain) return;
    const t = this.context.currentTime;
    const flying = this.on && state && state.phase === 'flying';
    const shown = this.on && state && state.phase !== 'ready' && state.phase !== 'over';
    const wind = state?.wind?.speed ?? 0;
    this.windGain.gain.setTargetAtTime(shown ? Math.min(0.32, 0.03 + wind * 0.035) : 0, t, 0.4);
    this.windFilter.frequency.setTargetAtTime(250 + wind * 110, t, 0.4);
    const luff = flying ? (1 - state.lift) * 0.5 : this.on && state?.phase === 'snagged' ? 0.35 : 0;
    this.flutterGain.gain.setTargetAtTime(luff, t, 0.15);
    const pull = flying ? Math.min(1, state.tension / 2.5) : 0;
    this.humGain.gain.setTargetAtTime(pull * 0.05, t, 0.25);
    this.hum.frequency.setTargetAtTime(150 + 90 * Math.sqrt(Math.max(0, state?.tension ?? 0)), t, 0.25);
    this.humFilter.frequency.setTargetAtTime(this.hum.frequency.value * 3, t, 0.25);
  }

  tone(frequency, start, length, { type = 'sine', volume = 0.2, bend = 0, attack = 0.005 } = {}) {
    const c = this.context;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, start);
    if (bend) osc.frequency.exponentialRampToValueAtTime(frequency * bend, start + length);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(volume, start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    osc.connect(gain).connect(this.out);
    osc.start(start);
    osc.stop(start + length + 0.05);
  }

  burst(start, length, { volume = 0.2, from = 800, to = 800, q = 4, type = 'bandpass' } = {}) {
    const c = this.context;
    const source = c.createBufferSource();
    source.buffer = this.noiseBuffer(Math.max(0.05, length));
    const filter = c.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(from, start);
    filter.frequency.exponentialRampToValueAtTime(to, start + length);
    const gain = c.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(volume, start + Math.min(0.03, length / 4));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    source.connect(filter).connect(gain).connect(this.out);
    source.start(start);
  }

  /** The kite let go into the wind: a rising whoosh and the sail filling. */
  launch() {
    if (!this.running) return;
    const t = this.context.currentTime + 0.01;
    this.burst(t, 1.1, { volume: 0.22, from: 300, to: 2400, q: 1.2 });
    this.burst(t + 0.35, 0.12, { volume: 0.25, from: 1400, to: 600, q: 2 });
  }

  /** The reel's ratchet: a click, no more often than every 70 ms. */
  tick(reelingIn) {
    if (!this.running) return;
    const now = this.context.currentTime;
    if (now - this.lastTick < 0.07) return;
    this.lastTick = now;
    this.burst(now, 0.025, { volume: 0.12, from: reelingIn ? 3800 : 2600, to: reelingIn ? 3000 : 2000, q: 6 });
  }

  /** A gust coming: the wind swells (the bed follows), with a rush on top. */
  gust() {
    if (!this.running) return;
    const t = this.context.currentTime + 0.01;
    this.burst(t, 1.6, { volume: 0.12, from: 500, to: 1600, q: 0.8 });
  }

  /** Caught in the branches: twigs cracking and leaves rattling, the sail thrashing. */
  snag() {
    if (!this.running) return;
    const t = this.context.currentTime + 0.01;
    for (let i = 0; i < 6; i += 1) this.burst(t + i * 0.06 + Math.random() * 0.03, 0.05, { volume: 0.22, from: 2600, to: 1200, q: 3 });
    this.burst(t, 1.2, { volume: 0.16, from: 3000, to: 5000, q: 0.7 });
    this.tone(110, t, 0.3, { type: 'triangle', volume: 0.18, bend: 0.6 });
  }

  /** On the ground: a soft thud and a rustle. */
  down() {
    if (!this.running) return;
    const t = this.context.currentTime + 0.01;
    this.tone(90, t, 0.35, { type: 'triangle', volume: 0.3, bend: 0.5 });
    this.burst(t, 0.4, { volume: 0.15, from: 1500, to: 400, q: 1 });
  }

  /** Brought in, or a record: notes rising. */
  chime(record = false) {
    if (!this.running) return;
    const t = this.context.currentTime + 0.05;
    const notes = record ? [523, 659, 784, 1047, 1319] : [659, 784, 988];
    notes.forEach((f, i) => this.tone(f, t + i * 0.1, 0.8, { type: 'triangle', volume: 0.1 }));
  }
}
