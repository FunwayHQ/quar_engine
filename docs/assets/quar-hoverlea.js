/**
 * Hoverlea, drawn and heard: the four aircraft with their blades, the mat
 * they fly from, the rings of the lessons, what breaks off, and the motors
 * and rotors as they sound. Everything is made here from simple shapes; the
 * flying is in quar-hoverlea-flight.js. The page hands over its Three.js.
 */
import { CRAFT, CRAFT_ORDER, standsAt } from './quar-hoverlea-flight.js?v=039989872e';

export * from './quar-hoverlea-flight.js?v=039989872e';

const DEG = Math.PI / 180;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export const COLOURS = {
  violet: 0x7a3fd0, lilac: 0xb99cff, cream: 0xf3efe4, coral: 0xff6f59, amber: 0xffb547, mint: 0x5dffa0,
  carbon: 0x24212b, dark: 0x15121c, metal: 0xb9bccb, steel: 0x8d90a3, red: 0xd9402f, tyre: 0x1c1922,
};

// ---------------------------------------------------------------- shapes

/** Shapes put together into one mesh for each material, coloured by their points. */
class Build {
  constructor(THREE) {
    this.THREE = THREE;
    this.groups = new Map();
  }

  add(kind, geometry, colour, { at = [0, 0, 0], turn = [0, 0, 0], size = [1, 1, 1] } = {}) {
    const { THREE } = this;
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), new THREE.Vector3(...size),
    );
    const made = geometry.clone().applyMatrix4(matrix);
    if (!made.index) made.setIndex([...Array(made.attributes.position.count).keys()]);
    if (matrix.determinant() < 0) {
      const index = made.index.array;
      for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1], index[i]];
    }
    if (!this.groups.has(kind)) this.groups.set(kind, []);
    this.groups.get(kind).push({ made, colour: new THREE.Color(colour) });
    return this;
  }

  box(kind, w, h, d, colour, where) {
    return this.add(kind, new this.THREE.BoxGeometry(w, h, d), colour, where);
  }

  rod(kind, from, to, radius, colour, sides = 10, end = radius) {
    const { THREE } = this;
    const a = new THREE.Vector3(...from);
    const b = new THREE.Vector3(...to);
    const long = a.distanceTo(b);
    const made = new THREE.CylinderGeometry(end, radius, long, sides);
    made.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
    return this.add(kind, made, colour, { at: a.add(b).multiplyScalar(0.5).toArray() });
  }

  into(parent, materials) {
    const { THREE } = this;
    for (const [kind, parts] of this.groups) {
      const count = parts.reduce((sum, { made }) => sum + made.attributes.position.count, 0);
      const position = new Float32Array(count * 3);
      const normal = new Float32Array(count * 3);
      const colour = new Float32Array(count * 3);
      const index = [];
      let from = 0;
      for (const { made, colour: c } of parts) {
        position.set(made.attributes.position.array, from * 3);
        normal.set(made.attributes.normal.array, from * 3);
        for (let i = 0; i < made.attributes.position.count; i += 1) colour.set([c.r, c.g, c.b], (from + i) * 3);
        for (const i of made.index.array) index.push(i + from);
        from += made.attributes.position.count;
        made.dispose();
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
      geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(colour, 3));
      geometry.setIndex(index);
      const mesh = new THREE.Mesh(geometry, materials[kind]);
      mesh.castShadow = kind !== 'glow';
      mesh.receiveShadow = kind !== 'glow';
      mesh.name = kind;
      parent.add(mesh);
    }
  }
}

/**
 * A smooth body through rounded sections: each `[z, half width, top, bottom,
 * squareness]`, from nose to tail. `from` and `to` are angles, so that a
 * window can be cut from the same body.
 */
function loft(THREE, sections, { around = 28, from = 0, to = Math.PI * 2, grow = 0, eased = true } = {}) {
  const position = [];
  const index = [];
  const rows = [];
  // More rows than sections, eased between them.
  for (let i = 0; i < sections.length - 1; i += 1) {
    const steps = eased ? 5 : 1;
    for (let k = 0; k < steps; k += 1) {
      const t = k / steps;
      const e = eased ? t * t * (3 - 2 * t) * 0.45 + t * 0.55 : t;
      rows.push(sections[i].map((v, j) => v + (sections[i + 1][j] - v) * (j === 0 ? t : e)));
    }
  }
  rows.push(sections.at(-1));
  for (const [z, half, top, bottom, square = 2.3] of rows) {
    const middle = (top + bottom) / 2;
    const tall = (top - bottom) / 2;
    for (let a = 0; a <= around; a += 1) {
      const angle = from + ((to - from) * a) / around;
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      position.push(
        Math.sign(c) * Math.abs(c) ** (2 / square) * (half + grow),
        middle + Math.sign(s) * Math.abs(s) ** (2 / square) * (tall + grow), z,
      );
    }
  }
  const wide = around + 1;
  for (let r = 0; r < rows.length - 1; r += 1) {
    for (let a = 0; a < around; a += 1) {
      const i = r * wide + a;
      index.push(i, i + wide, i + 1, i + 1, i + wide, i + wide + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  // The seam's two edges share their normals.
  if (Math.abs(to - from - Math.PI * 2) < 1e-6) {
    const n = geometry.attributes.normal;
    for (let r = 0; r < rows.length; r += 1) {
      const a = r * wide;
      const b = a + around;
      const v = new THREE.Vector3(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize();
      n.setXYZ(a, v.x, v.y, v.z);
      n.setXYZ(b, v.x, v.y, v.z);
    }
  }
  // Facing outwards.
  const p = geometry.attributes.position;
  const n = geometry.attributes.normal;
  let out = 0;
  for (let i = 0; i < p.count; i += 1) out += p.getX(i) * n.getX(i);
  if (out < 0) {
    const list = geometry.index.array;
    for (let i = 0; i < list.length; i += 3) [list[i], list[i + 1]] = [list[i + 1], list[i]];
    for (let i = 0; i < n.count; i += 1) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  }
  return geometry;
}

/** A flat plate cut to an outline of `[z, y]`, `thick` across x. */
function plate(THREE, outline, thick) {
  const shape = new THREE.Shape(outline.map(([z, y]) => new THREE.Vector2(z, y)));
  const made = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: true, bevelThickness: thick * 0.25, bevelSize: thick * 0.25, bevelSegments: 1, curveSegments: 8 });
  made.translate(0, 0, -thick / 2);
  // Its outline's first way runs along z.
  made.applyMatrix4(new THREE.Matrix4().makeRotationY(-Math.PI / 2));
  return made;
}

/** One blade along +x from `root` to `tip`, turned to its pitch, twisted and rounded at its end. */
function blade(THREE, { root, tip, chord, twist = 0, thick = 0.09, sweep = 0.3, end = 0.7 }) {
  const position = [];
  const index = [];
  const steps = 12;
  const ring = [[-0.32, 0.1], [0.1, 1], [0.68, 0.25], [0.68, -0.05], [0.1, -0.55], [-0.32, -0.1]];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const x = root + (tip - root) * t;
    const c = chord * (t > 0.9 ? end + (1 - end) * Math.sqrt(Math.max(0, 1 - ((t - 0.9) / 0.1) ** 2)) : t < 0.12 ? 0.55 + t * 3.75 : 1);
    const a = twist * (1 - t);
    for (const [u, v] of ring) {
      const z = (u + 0.5 * sweep * 0.2) * c;
      const y = v * c * thick;
      position.push(x, y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a));
    }
  }
  const n = ring.length;
  for (let i = 0; i < steps; i += 1) {
    for (let k = 0; k < n; k += 1) {
      const a = i * n + k;
      const b = i * n + ((k + 1) % n);
      index.push(a, b, a + n, b, b + n, a + n);
    }
  }
  const last = steps * n;
  for (let k = 1; k < n - 1; k += 1) index.push(last, last + k, last + k + 1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

// ---------------------------------------------------------------- what turns

/** Blades that can be seen while they turn slowly, and their blur once they turn fast. */
class Rotor {
  constructor(THREE, materials, { radius, root, chord, blades, colour, tip, twist = 0.3, way = 1, stripes = true, hub = null }) {
    this.group = new THREE.Group();
    this.spin = new THREE.Group();
    this.group.add(this.spin);
    this.way = way;
    const made = blade(THREE, { root, tip: radius, chord, twist });
    if (way < 0) made.scale(1, 1, 1);
    const paint = (geometry, from) => {
      const p = geometry.attributes.position;
      const c = new THREE.Color(colour);
      const end = new THREE.Color(tip);
      const colours = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i += 1) (stripes && p.getX(i) > from ? end : c).toArray(colours, i * 3);
      geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
      return geometry;
    };
    paint(made, radius * 0.86);
    const stub = paint(blade(THREE, { root, tip: root + (radius - root) * 0.38, chord, twist, end: 0.3 }), radius * 2);
    this.full = [];
    this.stubs = [];
    for (let i = 0; i < blades; i += 1) {
      const turn = (i * Math.PI * 2) / blades;
      const one = new THREE.Mesh(made, materials.blade);
      one.rotation.y = turn;
      one.castShadow = true;
      const broken = new THREE.Mesh(stub, materials.blade);
      broken.rotation.y = turn;
      broken.castShadow = true;
      broken.visible = false;
      this.full.push(one);
      this.stubs.push(broken);
      this.spin.add(one, broken);
    }
    if (hub) this.spin.add(hub);
    this.uniforms = {
      uShow: { value: 0 }, uTurn: { value: 0 }, uBlades: { value: blades }, uRoot: { value: root / radius },
      uColour: { value: new THREE.Color(colour) }, uTip: { value: new THREE.Color(stripes ? tip : colour) }, uLight: { value: 1 },
    };
    this.disc = new THREE.Mesh(new THREE.CircleGeometry(radius, 48).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: 'varying vec2 vAt; void main() { vAt = position.xz / ' + radius.toFixed(5) + '; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec2 vAt;
        uniform float uShow, uTurn, uBlades, uRoot;
        uniform vec3 uColour, uTip;
        void main() {
          float r = length(vAt);
          if (r > 1.0) discard;
          float a = atan(vAt.y, vAt.x) + uTurn;
          // The blur of the blades, thicker near the middle where they pass slowly, and a slow shimmer round it.
          float beat = pow(0.5 + 0.5 * cos(a * uBlades), 6.0);
          float body = smoothstep(uRoot * 0.6, uRoot * 1.4, r) * mix(0.34, 0.15, r) + beat * 0.12 * smoothstep(0.1, 0.4, r);
          float edge = smoothstep(0.84, 0.88, r) * smoothstep(1.0, 0.975, r);
          vec3 colour = mix(uColour, uTip, edge);
          float alpha = (body + edge * 0.3) * uShow * smoothstep(1.0, 0.985, r);
          gl_FragColor = vec4(colour, alpha);
          #include <colorspace_fragment>
        }`,
    }));
    this.disc.renderOrder = 6;
    this.group.add(this.disc);
    this.angle = Math.random() * 6;
  }

  /** `share` of its top speed, `rate` radians a second; `whole` whether its blades are. */
  update(dt, share, rate, whole = true) {
    // Drawn no faster than the eye can take: beyond that it is a blur.
    const shown = Math.min(rate, 26 + Math.sqrt(Math.max(0, rate - 26)) * 0.6);
    this.angle = (this.angle + this.way * shown * dt) % (Math.PI * 2);
    this.spin.rotation.y = -this.angle;
    const blur = clamp((rate - 28) / 60, 0, 1);
    this.uniforms.uShow.value = whole ? blur : blur * 0.35;
    this.uniforms.uTurn.value = this.angle * 0.35;
    this.disc.visible = blur > 0.01;
    const seen = blur < 0.85;
    for (const one of this.full) one.visible = whole && seen;
    for (const one of this.stubs) one.visible = !whole;
  }
}

// ---------------------------------------------------------------- the aircraft

function makeMaterials(THREE) {
  const painted = (more) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0, ...more });
  return {
    gloss: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.12 }),
    satin: painted({ roughness: 0.62 }),
    carbon: painted({ roughness: 0.42, metalness: 0.35 }),
    metal: painted({ roughness: 0.28, metalness: 0.95 }),
    glass: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.08, metalness: 0.1, clearcoat: 1 }),
    blade: painted({ roughness: 0.4, metalness: 0.1, side: THREE.DoubleSide }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
  };
}

function motor(build, THREE, at, radius, tall, colour) {
  const [x, y, z] = at;
  build.add('metal', new THREE.CylinderGeometry(radius * 0.96, radius, tall * 0.62, 20), colour, { at: [x, y + tall * 0.6, z] });
  build.add('carbon', new THREE.CylinderGeometry(radius * 0.8, radius * 0.9, tall * 0.3, 16), COLOURS.dark, { at: [x, y + tall * 0.15, z] });
  build.add('metal', new THREE.CylinderGeometry(radius * 0.22, radius * 0.22, tall * 0.4, 8), COLOURS.metal, { at: [x, y + tall * 1.02, z] });
}

function makeWhoop(THREE, materials) {
  const spec = CRAFT.whoop;
  const body = new THREE.Group();
  const build = new Build(THREE);
  const ring = spec.prop * 1.1;
  const wall = new THREE.LatheGeometry([[ring, -0.0045], [ring + 0.0012, -0.004], [ring + 0.0012, 0.0072], [ring + 0.0022, 0.0086], [ring + 0.0004, 0.0092], [ring, 0.0076], [ring, -0.0045]].map(([r, y]) => new THREE.Vector2(r, y)), 40);
  for (let i = 0; i < 4; i += 1) {
    const x = (i % 2 ? 1 : -1) * spec.arm;
    const z = (i < 2 ? -1 : 1) * spec.arm;
    // Light rings in front, coral behind: which way it faces can be told from across a room.
    const colour = i < 2 ? COLOURS.cream : COLOURS.coral;
    build.add('satin', wall, colour, { at: [x, 0, z] });
    for (let k = 0; k < 3; k += 1) {
      const a = (k * Math.PI * 2) / 3 + (i * Math.PI) / 2 + 0.3;
      build.rod('satin', [x, -0.0035, z], [x + Math.cos(a) * ring, -0.0035, z + Math.sin(a) * ring], 0.0009, colour, 6);
    }
    motor(build, THREE, [x, -0.004, z], 0.0042, 0.008, COLOURS.steel);
    build.rod('satin', [x * 1.28, -0.004, z * 1.28], [x * 1.3, -0.012, z * 1.3], 0.0016, colour, 8);
  }
  build.box('carbon', 0.027, 0.0016, 0.027, COLOURS.carbon, { at: [0, -0.002, 0], turn: [0, Math.PI / 4, 0] });
  // Its battery slung under it, and a dome with the camera's eye looking out of the front.
  build.box('satin', 0.012, 0.008, 0.042, COLOURS.violet, { at: [0, -0.0072, 0.002] });
  build.box('satin', 0.0124, 0.0084, 0.006, COLOURS.amber, { at: [0, -0.0072, 0.006] });
  build.add('gloss', loft(THREE, [[-0.017, 0.0045, 0.012, 0.004], [-0.0135, 0.0085, 0.0185, 0], [-0.004, 0.0115, 0.0235, -0.001], [0.006, 0.0105, 0.0195, -0.001], [0.0165, 0.004, 0.0065, 0]]), COLOURS.violet);
  build.add('glass', new THREE.SphereGeometry(0.0046, 18, 12), COLOURS.dark, { at: [0, 0.0095, -0.0165] });
  build.add('metal', new THREE.TorusGeometry(0.0046, 0.0009, 8, 20), COLOURS.metal, { at: [0, 0.0095, -0.0172] });
  build.box('glow', 0.003, 0.002, 0.001, COLOURS.red, { at: [0, 0.006, 0.0172] });
  build.into(body, materials);
  return { body, rotors: quadRotors(THREE, materials, spec, body, { colour: 0xd8d2ea, tip: COLOURS.lilac, chord: 0.0052 }) };
}

function quadRotors(THREE, materials, spec, body, { colour, tip, chord }) {
  return [0, 1, 2, 3].map((i) => {
    const rotor = new Rotor(THREE, materials, { radius: spec.prop, root: spec.prop * 0.1, chord, blades: spec.blades, colour, tip, twist: 0.55, way: i === 0 || i === 3 ? 1 : -1 });
    rotor.group.position.set((i % 2 ? 1 : -1) * spec.arm, spec.propY, (i < 2 ? -1 : 1) * spec.arm);
    body.add(rotor.group);
    return rotor;
  });
}

function makeQuad(THREE, materials) {
  const spec = CRAFT.quad;
  const body = new THREE.Group();
  const build = new Build(THREE);
  const far = spec.arm;
  // Four carbon arms, light at the front and coral at the back.
  for (let i = 0; i < 4; i += 1) {
    const x = (i % 2 ? 1 : -1) * far;
    const z = (i < 2 ? -1 : 1) * far;
    const turn = Math.atan2(x, z);
    const long = Math.hypot(x, z);
    build.box('carbon', 0.016, 0.005, long, COLOURS.carbon, { at: [x / 2, 0, z / 2], turn: [0, turn, 0] });
    build.box('satin', 0.0164, 0.0056, long * 0.3, i < 2 ? COLOURS.cream : COLOURS.coral, { at: [x * 0.68, 0, z * 0.68], turn: [0, turn, 0] });
    build.box('glow', 0.009, 0.0012, 0.024, i < 2 ? 0xffffff : COLOURS.red, { at: [x * 0.68, -0.0032, z * 0.68], turn: [0, turn, 0] });
    motor(build, THREE, [x, 0.0025, z], 0.0135, 0.0225, i % 3 ? COLOURS.violet : COLOURS.lilac);
    build.add('satin', new THREE.SphereGeometry(0.006, 12, 8), COLOURS.tyre, { at: [x, -0.018, z] });
    build.rod('satin', [x, 0, z], [x, -0.018, z], 0.0035, COLOURS.tyre, 8);
  }
  // Two plates on posts, the electronics between them.
  const deck = (y, w, d) => {
    build.box('carbon', w, 0.0026, d, COLOURS.carbon, { at: [0, y, 0] });
    build.add('carbon', new THREE.CylinderGeometry(w / 2, w / 2, 0.0026, 20), COLOURS.carbon, { at: [0, y, -d / 2] });
    build.add('carbon', new THREE.CylinderGeometry(w / 2, w / 2, 0.0026, 20), COLOURS.carbon, { at: [0, y, d / 2] });
  };
  deck(0.004, 0.046, 0.075);
  deck(0.0265, 0.036, 0.1);
  for (const [x, z] of [[-0.014, -0.05], [0.014, -0.05], [-0.014, 0.05], [0.014, 0.05], [-0.0145, 0], [0.0145, 0]]) build.rod('metal', [x, 0.004, z], [x, 0.0265, z], 0.0024, COLOURS.violet, 8);
  build.box('satin', 0.03, 0.002, 0.03, 0x2f6b54, { at: [0, 0.011, 0] });
  build.box('satin', 0.026, 0.002, 0.026, 0x263a77, { at: [0, 0.017, 0] });
  for (const z of [-0.008, 0.004]) build.box('satin', 0.008, 0.002, 0.008, COLOURS.dark, { at: [0.002, 0.0188, z] });
  // The battery strapped on top.
  build.box('gloss', 0.034, 0.026, 0.078, COLOURS.violet, { at: [0, 0.0415, 0.004] });
  build.box('satin', 0.0345, 0.0265, 0.024, COLOURS.cream, { at: [0, 0.0415, -0.018] });
  build.box('satin', 0.0356, 0.0276, 0.013, COLOURS.dark, { at: [0, 0.0415, 0.02] });
  build.rod('satin', [0.006, 0.042, 0.043], [0.012, 0.03, 0.062], 0.0024, COLOURS.red, 8);
  build.rod('satin', [-0.004, 0.042, 0.043], [0.004, 0.03, 0.062], 0.0024, COLOURS.dark, 8);
  // The camera, tipped back to look ahead when it leans into its flight.
  const eye = { turn: [0.45, 0, 0] };
  build.box('satin', 0.019, 0.019, 0.017, COLOURS.dark, { at: [0, 0.016, -0.053], ...eye });
  build.add('metal', new THREE.CylinderGeometry(0.0066, 0.0075, 0.01, 18), COLOURS.steel, { at: [0, 0.0205, -0.0655], turn: [0.45 - Math.PI / 2, 0, 0] });
  build.add('glass', new THREE.SphereGeometry(0.006, 16, 10), 0x1b1440, { at: [0, 0.0222, -0.0696] });
  for (const x of [-0.0125, 0.0125]) build.box('carbon', 0.0025, 0.024, 0.02, COLOURS.carbon, { at: [x, 0.0155, -0.054] });
  // Its aerials out of the back.
  for (const x of [-1, 1]) build.rod('satin', [x * 0.006, 0.026, 0.058], [x * 0.028, 0.062, 0.088], 0.0013, COLOURS.dark, 6);
  build.rod('satin', [0, 0.024, 0.056], [0, 0.05, 0.082], 0.0022, COLOURS.dark, 8);
  build.add('gloss', new THREE.SphereGeometry(0.0085, 16, 12), COLOURS.coral, { at: [0, 0.055, 0.0865], size: [1, 0.75, 1] });
  build.into(body, materials);
  return { body, rotors: quadRotors(THREE, materials, spec, body, { colour: 0x8f6ae0, tip: COLOURS.amber, chord: 0.0165 }) };
}

/** The fuselage, boom, fins and skids of either helicopter, `k` times the larger one's size. */
function makeHeli(THREE, materials, id) {
  const spec = CRAFT[id];
  const big = id === 'heli';
  const body = new THREE.Group();
  const build = new Build(THREE);
  const k = big ? 1 : 0.34;
  const at = (x, y, z) => [x * k, y * k, z * k];
  const scaled = (geometry) => geometry.scale(k, k, k);
  const main = big ? COLOURS.violet : COLOURS.amber;
  const second = COLOURS.cream;
  // The canopy, light at its nose, and a dark window let into it.
  const cap = Array.from({ length: 17 }, (_, i) => {
    // A rounded end to the first section: down to nothing, a little below its middle.
    const a = (Math.PI / 2) * (1 - i / 16);
    const c = Math.max(0.02, Math.cos(a));
    const middle = -0.006 * Math.sin(a);
    return [-0.18 - 0.044 * Math.sin(a), 0.037 * c, middle + 0.041 * c, middle - 0.041 * c, 2.4 - 0.35 * Math.sin(a)];
  });
  const shell = [[-0.18, 0.037, 0.041, -0.041, 2.4], [-0.125, 0.0445, 0.067, -0.05, 2.5], [-0.065, 0.045, 0.078, -0.052, 2.5], [-0.005, 0.038, 0.068, -0.045, 2.5], [0.05, 0.026, 0.045, -0.025, 2.4], [0.085, 0.013, 0.024, 0.0, 2.2]];
  build.add('gloss', scaled(loft(THREE, shell)), main);
  build.add('gloss', scaled(loft(THREE, cap, { eased: false })), second);
  build.add('glass', scaled(loft(THREE, shell.slice(0, 3), { from: Math.PI * 0.06, to: Math.PI * 0.94, grow: 0.0011 })), 0x1a1530);
  // A coral stripe low along its sides.
  for (const [from, to] of [[-0.16, 0.12], [Math.PI - 0.12, Math.PI + 0.16]]) build.add('gloss', scaled(loft(THREE, shell.slice(0, 5), { from: from - 0.42 * (from < 0 ? 1 : -1), to: to - 0.42 * (from < 0 ? 1 : -1), around: 6, grow: 0.0009 })), COLOURS.coral);
  // The boom, its brace, the fins.
  const end = spec.tailArm / k;
  build.rod('carbon', at(0, 0.012, 0.03), at(0, 0.012, end + 0.012), 0.0095 * k, big ? COLOURS.carbon : COLOURS.dark, 14, 0.0082 * k);
  for (const x of [-1, 1]) build.rod('metal', at(x * 0.018, -0.03, 0.06), at(x * 0.004, 0.008, end * 0.62), 0.0023 * k, COLOURS.metal, 6);
  build.add('gloss', plate(THREE, [[end - 0.022, 0.018], [end + 0.004, 0.105], [end + 0.034, 0.112], [end + 0.03, 0.02], [end + 0.026, -0.052], [end + 0.012, -0.058], [end - 0.012, 0.0]].map(([z, y]) => [z * k, y * k]), 0.0022 * k), COLOURS.coral);
  build.add('gloss', new THREE.BoxGeometry(0.13 * k, 0.0022 * k, 0.026 * k), second, { at: at(0, 0.014, end * 0.66) });
  // The tail's own gearbox.
  build.add('metal', new THREE.SphereGeometry(0.0125 * k, 14, 10), COLOURS.steel, { at: at(0, 0.012, end) });
  // The mast and the head.
  const hub = spec.hub / k;
  build.box('carbon', 0.034 * k, 0.06 * k, 0.05 * k, COLOURS.dark, { at: at(0, 0.05, -0.002) });
  build.rod('metal', at(0, 0.05, 0), at(0, hub, 0), 0.0042 * k, COLOURS.metal, 12);
  build.add('metal', new THREE.CylinderGeometry(0.019 * k, 0.019 * k, 0.005 * k, 22), COLOURS.violet, { at: at(0, hub - 0.033, 0) });
  build.add('metal', new THREE.CylinderGeometry(0.014 * k, 0.017 * k, 0.005 * k, 22), COLOURS.metal, { at: at(0, hub - 0.027, 0) });
  // Skids: two runners turned up at the front, and two bows.
  const [fx, fy, fz] = spec.feet[3];
  const wide = fx / k;
  const low = fy / k + 0.0042;
  const run = fz / k;
  const runner = new THREE.CatmullRomCurve3([[wide, low + 0.02, -run - 0.045], [wide, low + 0.004, -run - 0.022], [wide, low, -run], [wide, low, 0], [wide, low, run + 0.02]].map(([x, y, z]) => new THREE.Vector3(...at(x, y, z))));
  for (const x of [1, -1]) build.add('satin', new THREE.TubeGeometry(runner, 24, 0.0042 * k, 8), COLOURS.lilac, { size: [x, 1, 1] });
  for (const x of [wide, -wide]) for (const [y, z] of [[low + 0.02, -run - 0.045], [low, run + 0.02]]) build.add('satin', new THREE.SphereGeometry(0.0042 * k, 10, 8), COLOURS.lilac, { at: at(x, y, z) });
  for (const z of [-0.055, 0.055]) {
    const bow = new THREE.CatmullRomCurve3([[wide, low, z], [wide * 0.86, low + 0.035, z], [wide * 0.42, -0.046, z], [0, -0.042, z], [-wide * 0.42, -0.046, z], [-wide * 0.86, low + 0.035, z], [-wide, low, z]].map(([x, y, zz]) => new THREE.Vector3(...at(x, y, zz))));
    build.add('satin', new THREE.TubeGeometry(bow, 28, 0.0036 * k, 8), second);
  }
  // Lights: green on its right, red on its left, white behind.
  build.box('glow', 0.003 * k, 0.006 * k, 0.009 * k, 0x45ff8a, { at: at(0.0455, 0.004, -0.09) });
  build.box('glow', 0.003 * k, 0.006 * k, 0.009 * k, COLOURS.red, { at: at(-0.0455, 0.004, -0.09) });
  build.box('glow', 0.004 * k, 0.005 * k, 0.003 * k, 0xffffff, { at: at(0, 0.112, end + 0.032) });
  build.into(body, materials);

  // The head that turns with the blades: grips, a bar across, and links.
  const head = new THREE.Group();
  const made = new Build(THREE);
  made.box('metal', 0.03 * k, 0.012 * k, 0.016 * k, COLOURS.metal);
  for (const x of [-1, 1]) {
    made.rod('metal', at(x * 0.012, 0, 0), at(x * 0.05, 0, 0), 0.0056 * k, COLOURS.violet, 12);
    made.rod('metal', at(x * 0.017, -0.026, x * 0.012), at(x * 0.024, 0, x * 0.012), 0.0013 * k, COLOURS.metal, 6);
  }
  made.add('metal', new THREE.SphereGeometry(0.0075 * k, 14, 10), COLOURS.coral, { at: at(0, 0.009, 0), size: [1, 0.6, 1] });
  made.into(head, materials);
  const rotor = new Rotor(THREE, materials, { radius: spec.radius, root: 0.045 * k, chord: spec.chord, blades: 2, colour: 0xe9e4f5, tip: COLOURS.coral, twist: 0.06, way: 1, hub: head });
  rotor.group.position.set(0, spec.hub, 0);
  body.add(rotor.group);
  const tail = new Rotor(THREE, materials, { radius: spec.tailRadius, root: 0.01 * k, chord: 0.017 * k, blades: 2, colour: 0xe9e4f5, tip: COLOURS.coral, twist: 0.1, way: 1 });
  tail.group.rotation.z = Math.PI / 2;
  tail.group.position.set(...at(-0.0165, 0.012, end));
  body.add(tail.group);
  return { body, rotors: [rotor, tail] };
}

const MAKERS = { whoop: makeWhoop, quad: makeQuad, micro: (T, m) => makeHeli(T, m, 'micro'), heli: (T, m) => makeHeli(T, m, 'heli') };

// ---------------------------------------------------------------- pictures

/** A canvas picture that is painted again whenever the browser loses it. */
function picture(THREE, width, height, paint) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const draw = () => {
    const g = canvas.getContext('2d');
    g.clearRect(0, 0, width, height);
    paint(g, width, height);
    texture.needsUpdate = true;
  };
  canvas.addEventListener('contextrestored', draw);
  draw();
  return { texture, draw };
}

function paintMat(g, w) {
  const c = w / 2;
  g.save();
  g.translate(c, c);
  g.fillStyle = '#221a38';
  g.beginPath();
  g.arc(0, 0, c - 2, 0, 7);
  g.fill();
  g.lineWidth = w * 0.035;
  g.strokeStyle = '#f3efe4';
  g.beginPath();
  g.arc(0, 0, c * 0.9, 0, 7);
  g.stroke();
  g.lineWidth = w * 0.012;
  g.strokeStyle = '#b99cff';
  g.beginPath();
  g.arc(0, 0, c * 0.55, 0, 7);
  g.stroke();
  // Which way is away from the pilot: an arrow up the mat.
  g.fillStyle = '#ff6f59';
  g.beginPath();
  g.moveTo(0, -c * 0.82);
  g.lineTo(c * 0.13, -c * 0.62);
  g.lineTo(-c * 0.13, -c * 0.62);
  g.fill();
  g.strokeStyle = '#f3efe4';
  g.lineWidth = w * 0.018;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(-c * 0.14, 0);
  g.lineTo(c * 0.14, 0);
  g.moveTo(0, -c * 0.14);
  g.lineTo(0, c * 0.14);
  g.stroke();
  g.restore();
}

/** Two shoes, toes away. */
function paintFeet(g, w, h) {
  g.fillStyle = 'rgba(243, 239, 228, 0.92)';
  for (const side of [-1, 1]) {
    g.save();
    g.translate(w / 2 + side * w * 0.17, h * 0.42);
    g.rotate(side * 0.12);
    g.beginPath();
    g.ellipse(0, -h * 0.1, w * 0.105, h * 0.17, 0, 0, 7);
    g.fill();
    g.beginPath();
    g.ellipse(0, h * 0.17, w * 0.075, h * 0.085, 0, 0, 7);
    g.fill();
    g.restore();
  }
  g.font = `700 ${Math.round(h * 0.15)}px "Atkinson Hyperlegible Next", sans-serif`;
  g.textAlign = 'center';
  g.fillText('Stand here', w / 2, h * 0.94);
}

/** An aircraft from above, for its button. */
export function drawCraft(canvas, id) {
  const g = canvas.getContext('2d');
  const s = canvas.width;
  g.clearRect(0, 0, s, s);
  g.save();
  g.translate(s / 2, s / 2);
  g.lineCap = 'round';
  const disc = (x, y, r, colour) => {
    g.fillStyle = colour;
    g.globalAlpha = 0.28;
    g.beginPath();
    g.arc(x, y, r, 0, 7);
    g.fill();
    g.globalAlpha = 1;
    g.strokeStyle = colour;
    g.lineWidth = s * 0.028;
    g.stroke();
  };
  if (CRAFT[id].kind === 'quad') {
    const far = s * 0.235;
    const r = id === 'whoop' ? s * 0.19 : s * 0.17;
    g.strokeStyle = '#d9d3e8';
    g.lineWidth = id === 'whoop' ? s * 0.03 : s * 0.055;
    g.beginPath();
    g.moveTo(-far, -far);
    g.lineTo(far, far);
    g.moveTo(far, -far);
    g.lineTo(-far, far);
    g.stroke();
    for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) disc(x * far, y * far, r, y < 0 ? '#f3efe4' : '#ff8a77');
    g.fillStyle = '#9a6bea';
    g.beginPath();
    g.ellipse(0, 0, s * (id === 'whoop' ? 0.1 : 0.08), s * 0.15, 0, 0, 7);
    g.fill();
  } else {
    const k = id === 'micro' ? 0.82 : 1;
    g.scale(k, k);
    g.translate(0, -s * 0.09);
    g.strokeStyle = '#d9d3e8';
    g.lineWidth = s * 0.035;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, s * 0.5);
    g.stroke();
    g.strokeStyle = '#ff8a77';
    g.beginPath();
    g.moveTo(-s * 0.09, s * 0.5);
    g.lineTo(s * 0.03, s * 0.5);
    g.stroke();
    g.fillStyle = id === 'micro' ? '#ffb547' : '#9a6bea';
    g.beginPath();
    g.ellipse(0, -s * 0.03, s * 0.09, s * 0.19, 0, 0, 7);
    g.fill();
    disc(0, 0, s * 0.36, '#f3efe4');
    g.strokeStyle = '#f3efe4';
    g.lineWidth = s * 0.035;
    g.beginPath();
    g.moveTo(-s * 0.32, -s * 0.13);
    g.lineTo(s * 0.32, s * 0.13);
    g.stroke();
  }
  g.restore();
}

// ---------------------------------------------------------------- the rings

/** A see-through ball to hover in, filling as it is held; an arrow says which way to point. */
function holdMark(THREE) {
  const group = new THREE.Group();
  const uniforms = { uColour: { value: new THREE.Color(COLOURS.lilac) }, uFill: { value: 0 }, uShow: { value: 1 }, uFull: { value: new THREE.Color(COLOURS.mint) } };
  const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: 'varying vec3 vN; varying vec3 vV; varying float vY; void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-p.xyz); vY = position.y; gl_Position = projectionMatrix * p; }',
    fragmentShader: /* glsl */ `
      varying vec3 vN; varying vec3 vV; varying float vY;
      uniform vec3 uColour, uFull; uniform float uFill, uShow;
      void main() {
        float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.6);
        float filled = 1.0 - smoothstep(uFill * 2.06 - 1.03, uFill * 2.06 - 0.99, vY);
        float line = 1.0 - smoothstep(0.0, 0.03, abs(vY));
        vec3 colour = mix(uColour, uFull, filled);
        gl_FragColor = vec4(colour, (rim * 0.75 + 0.035 + filled * 0.10 + line * 0.25) * uShow);
        #include <colorspace_fragment>
      }`,
  }));
  ball.renderOrder = 8;
  const plain = new THREE.MeshBasicMaterial({ color: COLOURS.amber, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false });
  const shape = new THREE.Shape([[0, 1.62], [0.3, 1.2], [0.12, 1.2], [0.12, 0.98], [-0.12, 0.98], [-0.12, 1.2], [-0.3, 1.2]].map(([x, y]) => new THREE.Vector2(x, y)));
  const arrow = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), plain);
  arrow.renderOrder = 9;
  group.add(ball, arrow);
  return { group, ball, arrow, uniforms };
}

function passMark(THREE, colour, opacity) {
  const group = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.045, 12, 56), new THREE.MeshStandardMaterial({ color: colour, emissive: colour, emissiveIntensity: 0.45, roughness: 0.4, transparent: opacity < 1, opacity }));
  ring.castShadow = opacity >= 1;
  group.add(ring);
  const shape = new THREE.Shape([[0, 0.34], [0.22, -0.06], [0.08, -0.06], [0.08, -0.34], [-0.08, -0.34], [-0.08, -0.06], [-0.22, -0.06]].map(([x, y]) => new THREE.Vector2(x, y)));
  const arrow = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.55 * opacity, side: THREE.DoubleSide, depthWrite: false }));
  group.add(arrow);
  return group;
}

/** Where the mat will go: a ring with an arrow away from the pilot, a metre in radius (scaled by the page). */
export function padMark(THREE, { dashed = false } = {}) {
  const group = new THREE.Group();
  const material = new THREE.MeshBasicMaterial({ color: 0xeef0ff, transparent: true, opacity: 0.92, side: THREE.DoubleSide, depthWrite: false });
  const parts = dashed ? 20 : 1;
  for (let i = 0; i < parts; i += 1) {
    const long = (Math.PI * 2) / parts;
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, Math.ceil(72 / parts), 1, i * long, long * (dashed ? 0.55 : 1)).rotateX(-Math.PI / 2), material);
    group.add(ring);
  }
  const shape = new THREE.Shape([[0, 0.7], [0.2, 0.36], [-0.2, 0.36]].map(([x, y]) => new THREE.Vector2(x, y)));
  group.add(new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), material));
  return group;
}

// ---------------------------------------------------------------- the field, drawn

/** The field as it is seen: `root` is held by the session, its axes and metres those of the flying. */
export class HoverleaView {
  constructor(THREE, { detail = 'full' } = {}) {
    this.THREE = THREE;
    this.root = new THREE.Group();
    this.root.visible = false;
    this.root.name = 'hoverlea';
    this.materials = makeMaterials(THREE);
    this.models = {};
    for (const id of CRAFT_ORDER) {
      const holder = new THREE.Group();
      const made = MAKERS[id](THREE, this.materials);
      holder.add(made.body);
      holder.visible = false;
      this.models[id] = { holder, ...made };
      this.root.add(holder);
    }
    // The mat, and where to stand.
    this.mat = picture(THREE, 512, 512, paintMat);
    this.pad = new THREE.Mesh(new THREE.CircleGeometry(1, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: this.mat.texture, roughness: 0.85, transparent: true }));
    this.pad.receiveShadow = true;
    this.pad.position.y = 0.0015;
    this.pad.renderOrder = 1;
    this.feet = picture(THREE, 256, 256, paintFeet);
    this.stand = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.42).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: this.feet.texture, transparent: true, depthWrite: false }));
    this.stand.position.y = 0.002;
    this.stand.renderOrder = 1;
    // The spot of the last landing.
    this.spot = new THREE.Group();
    const flat = (r0, r1, colour) => new THREE.Mesh(new THREE.RingGeometry(r0, r1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false }));
    this.spot.add(flat(0.86, 1, COLOURS.amber), flat(0.4, 0.5, COLOURS.cream), flat(0, 0.14, COLOURS.coral));
    this.spot.position.y = 0.003;
    // Its light and its shadows on the real ground.
    this.sun = new THREE.DirectionalLight(0xfff4e2, 2.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.radius = 4;
    this.sky = new THREE.HemisphereLight(0xe8ecff, 0x6b6178, 0.9);
    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.42 }));
    this.floor.receiveShadow = true;
    this.floor.renderOrder = 2;
    // Right under the aircraft: a soft shade, and with the most help an arrow the way its nose points.
    this.shadeUniforms = { uDark: { value: 0.4 } };
    this.shade = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      uniforms: this.shadeUniforms, transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 vAt; void main() { vAt = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec2 vAt; uniform float uDark; void main() { float r = length(vAt); gl_FragColor = vec4(0.02, 0.01, 0.05, uDark * pow(max(0.0, 1.0 - r), 1.6)); }',
    }));
    this.shade.renderOrder = 3;
    const chevron = new THREE.Shape([[0, 1.3], [0.34, 0.86], [0, 1.0], [-0.34, 0.86]].map(([x, y]) => new THREE.Vector2(x, y)));
    this.nose = new THREE.Mesh(new THREE.ShapeGeometry(chevron).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: COLOURS.cream, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }));
    this.nose.renderOrder = 4;
    this.under = new THREE.Group();
    this.under.add(this.shade, this.nose);
    // The rings, and a line down to the ground from the one to fly to.
    this.hold = holdMark(THREE);
    this.pass = passMark(THREE, COLOURS.amber, 1);
    this.after = passMark(THREE, COLOURS.lilac, 0.3);
    this.down = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 8).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: COLOURS.lilac, transparent: true, opacity: 0.4, depthWrite: false }));
    this.foot = flat(0.82, 1, COLOURS.lilac);
    this.foot.position.y = 0.003;
    // What breaks off.
    this.bits = [];
    const piece = blade(THREE, { root: 0, tip: 1, chord: 0.22, twist: 0.2 });
    const colours = new Float32Array(piece.attributes.position.count * 3).fill(0.85);
    piece.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    for (let i = 0; i < 8; i += 1) {
      const mesh = new THREE.Mesh(piece, this.materials.blade);
      mesh.visible = false;
      mesh.castShadow = true;
      this.bits.push({ mesh, v: new THREE.Vector3(), w: new THREE.Vector3(), rests: true });
    }
    this.root.add(this.pad, this.stand, this.spot, this.sun, this.sun.target, this.sky, this.floor, this.under, this.hold.group, this.pass, this.after, this.down, this.foot, ...this.bits.map((one) => one.mesh));
    this.id = 'whoop';
    this.shadowAt = null;
    this.setDetail(detail);
    this.choose('whoop');
    this.mark(null);
  }

  setDetail(detail) {
    this.detail = detail;
  }

  choose(id) {
    this.id = id;
    for (const [one, { holder }] of Object.entries(this.models)) holder.visible = one === id;
    const { field } = CRAFT[id];
    this.pad.scale.setScalar(field.pad);
    this.stand.position.z = field.stand;
    this.stand.scale.setScalar(field.stand > 3 ? 1.6 : 1);
    this.floor.scale.setScalar(field.side * 12 + 2);
    this.tidy();
    this.shadowAt = null;
  }

  tidy() {
    for (const bit of this.bits) {
      bit.mesh.visible = false;
      bit.rests = true;
    }
  }

  toWorld(point) {
    this.root.updateMatrixWorld();
    return new this.THREE.Vector3(...point).applyMatrix4(this.root.matrixWorld);
  }

  toField(point) {
    this.root.updateMatrixWorld();
    return new this.THREE.Vector3(...point).applyMatrix4(this.root.matrixWorld.clone().invert()).toArray();
  }

  hear(events, craft) {
    for (const event of events) if (event.type === 'crash' && event.broken) this.shed(craft, event);
  }

  shed(craft, event) {
    const { spec } = craft;
    const long = spec.kind === 'heli' ? spec.radius * 0.6 : spec.prop * 0.6;
    const count = Math.min(this.bits.length, spec.kind === 'heli' ? 4 : event.broken * 2);
    for (let i = 0; i < count; i += 1) {
      const bit = this.bits[i];
      bit.mesh.visible = true;
      bit.rests = false;
      bit.mesh.scale.set(long * (0.6 + Math.random() * 0.5), long * 0.6, long * 0.6);
      bit.mesh.position.set(...craft.position).add(new this.THREE.Vector3((Math.random() - 0.5) * long, long * 0.2, (Math.random() - 0.5) * long));
      const throwAt = 1.4 + Math.random() * (spec.kind === 'heli' ? 2.6 : 1.6);
      const way = Math.random() * 7;
      bit.v.set(Math.cos(way) * throwAt + craft.velocity[0] * 0.4, 0.8 + Math.random() * 1.6, Math.sin(way) * throwAt + craft.velocity[2] * 0.4);
      bit.w.set(Math.random() * 20 - 10, Math.random() * 30 - 15, Math.random() * 20 - 10);
    }
  }

  /** The lesson's step to show, and the one after it. */
  mark(lesson, time = 0) {
    const step = lesson && !lesson.done ? lesson.now : null;
    const { hold, pass, after, spot, down, foot } = this;
    hold.group.visible = step?.do === 'hold';
    pass.visible = step?.do === 'pass';
    const next = step ? lesson.steps[lesson.index + 1] : null;
    after.visible = step?.do === 'pass' && next?.do === 'pass';
    spot.visible = step?.do === 'land' && Boolean(step.at[0] || step.at[1]);
    down.visible = Boolean(step) && step.do !== 'land';
    foot.visible = down.visible;
    if (!step) return;
    if (step.do === 'land') {
      spot.position.set(step.at[0], 0.003, step.at[1]);
      spot.scale.setScalar(step.near);
      return;
    }
    const thin = Math.min(0.006, step.near * 0.012);
    down.position.set(step.at[0], 0, step.at[2]);
    down.scale.set(thin, Math.max(0.01, step.at[1] - step.near), thin);
    foot.position.set(step.at[0], 0.003, step.at[2]);
    foot.scale.setScalar(step.near * 0.4);
    if (step.do === 'hold') {
      hold.group.position.set(...step.at);
      hold.group.scale.setScalar(step.near);
      hold.uniforms.uFill.value = clamp(lesson.held / step.seconds, 0, 1);
      hold.uniforms.uColour.value.set(lesson.inside && lesson.facing !== false ? COLOURS.mint : lesson.inside ? COLOURS.amber : COLOURS.lilac);
      hold.uniforms.uShow.value = 0.9 + 0.1 * Math.sin(time * 3);
      hold.arrow.visible = Boolean(step.facing) || step.along !== undefined;
      if (hold.arrow.visible) hold.arrow.rotation.y = step.along ?? this.facingFor(step);
    } else {
      pass.position.set(...step.at);
      pass.scale.setScalar(step.near);
      pass.rotation.y = step.along;
      if (after.visible) {
        after.position.set(...next.at);
        after.scale.setScalar(next.near);
        after.rotation.y = next.along;
      }
    }
  }

  facingFor(step) {
    const eye = this.eye || [0, 1.5, 3];
    const away = Math.atan2(-(step.at[0] - eye[0]), -(step.at[2] - eye[2]));
    return away + { away: 0, left: Math.PI / 2, right: -Math.PI / 2, towards: Math.PI }[step.facing];
  }

  update(dt, { craft, lesson = null, eye = null, help = 'full', time = 0 }) {
    const { THREE } = this;
    if (eye) this.eye = eye;
    const model = this.models[this.id];
    const state = craft.state();
    model.holder.position.set(...state.position);
    model.holder.quaternion.set(...state.rotation);
    if (craft.spec.kind === 'quad') {
      model.rotors.forEach((rotor, i) => {
        const n = state.motors[i];
        rotor.update(dt, n, (n * craft.spec.topRpm * Math.PI) / 30, state.whole[i] > 0.5);
      });
    } else {
      const [rotor, tail] = model.rotors;
      const rate = craft.omega;
      rotor.update(dt, state.rotor, rate, state.whole[0] > 0.5);
      tail.update(dt, state.rotor, rate * 4.4, state.whole[1] > 0.5);
      rotor.group.rotation.set(state.tilt[0] * 0.8, 0, state.tilt[1] * 0.8);
    }
    // Under it, on whatever it would come down on.
    const [x, y, z] = state.position;
    const ground = craft.field.groundAt(x, y, z);
    const over = Math.max(0, y - ground - standsAt(this.id));
    const across = craft.spec.kind === 'heli' ? craft.spec.radius * 0.5 : craft.spec.reach;
    this.under.position.set(x, ground + 0.004, z);
    this.shade.scale.setScalar(across * (1.3 + over * 0.5));
    this.shadeUniforms.uDark.value = 0.5 / (1 + over * 1.3);
    this.nose.visible = help === 'full' && craft.phase !== 'crashed';
    this.nose.scale.setScalar(across * 1.25);
    this.nose.rotation.y = state.heading;
    this.mark(lesson, time);
    this.stand.visible = !lesson || craft.grounded;
    for (const bit of this.bits) {
      if (bit.rests) continue;
      bit.v.y -= 9.8 * dt;
      bit.mesh.position.addScaledVector(bit.v, dt);
      bit.mesh.rotateX(bit.w.x * dt);
      bit.mesh.rotateY(bit.w.y * dt);
      bit.mesh.rotateZ(bit.w.z * dt);
      if (bit.mesh.position.y < 0.006) {
        bit.mesh.position.y = 0.006;
        bit.v.y *= -0.35;
        bit.v.x *= 0.6;
        bit.v.z *= 0.6;
        bit.w.multiplyScalar(0.5);
        if (bit.v.length() < 0.25) {
          bit.rests = true;
          bit.mesh.rotation.set(0, bit.mesh.rotation.y, 0);
        }
      }
    }
    this.light(state.position);
    void THREE;
  }

  /** The sun follows the aircraft, so that its shadow is drawn finely wherever it flies. */
  light([x, y, z]) {
    const scale = this.root.scale.x;
    const { spec } = { spec: CRAFT[this.id] };
    const wide = (spec.reach * 2.4 + Math.min(y, 6) * 0.35 + spec.field.near) * 1.1;
    const far = 6 + y;
    this.sun.position.set(x + 0.28 * far, y + far, z + 0.34 * far);
    this.sun.target.position.set(x, 0, z);
    const camera = this.sun.shadow.camera;
    const size = wide * scale;
    if (!this.shadowAt || Math.abs(this.shadowAt - size) > size * 0.08) {
      this.shadowAt = size;
      camera.left = -size;
      camera.right = size;
      camera.top = size;
      camera.bottom = -size;
      camera.near = 0.1;
      camera.far = 40 * Math.max(1, scale);
      this.sun.shadow.normalBias = 0.002 * size;
      camera.updateProjectionMatrix();
    }
    this.floor.position.set(x, 0.001, z);
  }

  repaint() {
    this.mat.draw();
    this.feet.draw();
  }

  /** Everything drawn once ahead of the start, so that nothing is made ready while it flies. */
  warmUp(renderer, scene, camera) {
    const { root } = this;
    const kept = { visible: root.visible, position: root.position.clone(), rotation: root.quaternion.clone(), scale: root.scale.clone() };
    const shown = [];
    root.traverse((one) => shown.push([one, one.visible]));
    try {
      camera.updateMatrixWorld();
      root.position.set(0, -0.4, -1.6).applyMatrix4(camera.matrixWorld);
      root.quaternion.identity();
      root.scale.setScalar(1);
      root.traverse((one) => { one.visible = true; });
      renderer.compile(scene, camera);
      renderer.render(scene, camera);
      renderer.clear();
    } finally {
      for (const [one, visible] of shown) one.visible = visible;
      root.visible = kept.visible;
      root.position.copy(kept.position);
      root.quaternion.copy(kept.rotation);
      root.scale.copy(kept.scale);
    }
  }

  state() {
    return {
      shown: this.root.visible, id: this.id, detail: this.detail,
      at: this.models[this.id].holder.position.toArray(),
      hold: this.hold.group.visible, pass: this.pass.visible, spot: this.spot.visible, nose: this.nose.visible,
      bits: this.bits.filter((one) => one.mesh.visible).length,
      blur: this.models[this.id].rotors.map((one) => one.uniforms.uShow.value),
    };
  }
}

// ---------------------------------------------------------------- the sounds

/**
 * The aircraft as they sound, made by the browser as they fly: each motor's
 * blades passing, a helicopter's slower beat with its tail singing over it,
 * louder under load and nearer, to the side it is on, and a little higher
 * coming than going. Begun from a tap.
 */
export class HoverleaSounds {
  constructor() {
    this.context = null;
    this.on = true;
    this.beepAt = 0;
  }

  get ready() {
    return this.context?.state === 'running';
  }

  wake() {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    if (!this.context) {
      this.context = new Context();
      this.build(this.context, this.context.destination);
    }
    if (this.context.state === 'suspended') this.context.resume();
  }

  build(audio, out) {
    this.context = audio;
    this.master = audio.createGain();
    this.master.gain.value = this.on ? 0.85 : 0;
    const squeeze = audio.createDynamicsCompressor();
    squeeze.threshold.value = -16;
    squeeze.ratio.value = 5;
    this.master.connect(squeeze).connect(out);
    this.noise = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;

    // Everything on the aircraft goes through its distance and its side.
    this.far = audio.createGain();
    this.far.gain.value = 0;
    this.dull = audio.createBiquadFilter();
    this.dull.type = 'lowpass';
    this.dull.frequency.value = 9000;
    this.side = audio.createStereoPanner ? audio.createStereoPanner() : null;
    this.far.connect(this.dull);
    if (this.side) this.dull.connect(this.side).connect(this.master);
    else this.dull.connect(this.master);

    const voice = (type, level) => {
      const osc = audio.createOscillator();
      osc.type = type;
      osc.frequency.value = 80;
      const gain = audio.createGain();
      gain.gain.value = 0;
      osc.connect(gain);
      osc.start();
      return { osc, gain, level };
    };
    this.quad = [0, 1, 2, 3].map(() => {
      const high = voice('sawtooth', 0.075);
      const low = voice('triangle', 0.09);
      const soft = audio.createBiquadFilter();
      soft.type = 'lowpass';
      soft.Q.value = 0.8;
      high.gain.connect(soft);
      low.gain.connect(soft);
      soft.connect(this.far);
      return { high, low, soft };
    });
    // A rotor's beat: a low thud and air let through once for each blade.
    const beat = voice('sine', 0.5);
    const buzz = voice('sawtooth', 0.07);
    const tail = voice('sawtooth', 0.035);
    const gear = voice('triangle', 0.02);
    const soft = audio.createBiquadFilter();
    soft.type = 'lowpass';
    soft.frequency.value = 900;
    beat.gain.connect(this.far);
    buzz.gain.connect(soft).connect(this.far);
    tail.gain.connect(this.far);
    gear.gain.connect(this.far);
    const chop = audio.createGain();
    chop.gain.value = 0;
    const chopper = voice('sine', 1);
    chopper.gain.connect(chop.gain);
    this.heli = { beat, buzz, tail, gear, chop, chopper, soft };

    const air = audio.createBufferSource();
    air.buffer = this.noise;
    air.loop = true;
    this.air = { band: audio.createBiquadFilter(), gain: audio.createGain(), slap: audio.createBiquadFilter(), slapGain: audio.createGain() };
    this.air.band.type = 'bandpass';
    this.air.band.Q.value = 0.7;
    this.air.gain.gain.value = 0;
    this.air.slap.type = 'bandpass';
    this.air.slap.frequency.value = 420;
    this.air.slap.Q.value = 0.8;
    this.air.slapGain.gain.value = 0;
    air.connect(this.air.band).connect(this.air.gain).connect(this.far);
    air.connect(this.air.slap).connect(chop).connect(this.air.slapGain).connect(this.far);
    air.start();
  }

  setOn(on) {
    this.on = on;
    if (this.master) this.master.gain.setTargetAtTime(on ? 0.85 : 0, this.context.currentTime, 0.04);
  }

  rest(resting) {
    if (!this.context) return;
    if (resting && this.context.state === 'running') this.context.suspend();
    if (!resting && this.context.state === 'suspended') this.context.resume();
  }

  /** Every frame: `away` the way from the ears to it (metres), `right` which way is right. */
  update(craft, { away = [0, 0, -2], right = [1, 0, 0], running = true, at = null } = {}) {
    if (!this.context || !this.far) return;
    const now = at ?? this.context.currentTime;
    const set = (param, value, over = 0.03) => param.setTargetAtTime(value, now, over);
    const far = Math.max(0.35, Math.hypot(...away));
    const big = craft.spec.mass > 0.3;
    // A little coming, a little going.
    const closing = -(craft.velocity[0] * away[0] + craft.velocity[1] * away[1] + craft.velocity[2] * away[2]) / far;
    const shift = 1 + clamp(closing / 343, -0.1, 0.1);
    set(this.far.gain, running ? Math.min(1, (big ? 3.2 : 1.1) / far ** 1.1) : 0, 0.06);
    set(this.dull.frequency, clamp(15000 / (1 + far * 0.12), 1500, 14000), 0.1);
    if (this.side) set(this.side.pan, clamp(((away[0] * right[0] + away[1] * right[1] + away[2] * right[2]) / far) * 0.85, -1, 1), 0.05);
    const load = clamp(craft.drawn, 0, 4);
    const isQuad = craft.spec.kind === 'quad';
    this.quad.forEach(({ high, low, soft }, i) => {
      const n = isQuad ? craft.motors[i] : 0;
      const turns = (n * (craft.spec.topRpm || 1) * shift) / 60;
      const pass = Math.max(20, turns * (craft.spec.blades || 2));
      set(high.osc.frequency, pass, 0.012);
      set(low.osc.frequency, Math.max(20, turns), 0.012);
      const loud = clamp(n * 1.7, 0, 1.5) ** 2;
      set(high.gain.gain, high.level * loud * (0.7 + load * 0.25) * (craft.whole[i] > 0.5 ? 1 : 0.4));
      set(low.gain.gain, low.level * loud * (craft.whole[i] > 0.5 ? 0.6 : 2));
      set(soft.frequency, pass * (1.7 + load * 0.7));
    });
    const s = isQuad ? 0 : craft.rotorShare;
    const turns = isQuad ? 0 : (craft.omega / (2 * Math.PI)) * shift;
    const pass = Math.max(4, turns * 2);
    const lift = isQuad ? 0 : clamp(Math.abs(craft.lift) / (craft.spec.mass * 9.81), 0, 2.5);
    const { beat, buzz, tail, gear, chopper, soft } = this.heli;
    for (const [one, f] of [[beat, pass], [buzz, pass], [chopper, pass], [tail, Math.max(4, turns * 4.4 * 2)], [gear, Math.max(4, turns * 11)]]) set(one.osc.frequency, f, 0.02);
    set(beat.gain.gain, beat.level * s * s * (0.25 + lift * 0.4) * (big ? 1 : 0.45));
    set(buzz.gain.gain, buzz.level * s * s * (0.5 + lift * 0.6));
    set(tail.gain.gain, tail.level * s * s * (0.6 + Math.min(1.5, Math.abs(craft.tail) / (craft.spec.tailMost || 1)) * 1.4));
    set(gear.gain.gain, gear.level * s * (0.4 + load * 0.6));
    set(chopper.gain.gain, 1);
    set(soft.frequency, 500 + pass * 6);
    set(this.air.slapGain.gain, s * s * (0.12 + lift * 0.3));
    set(this.air.band.frequency, isQuad ? clamp(craft.rotorShare * (big ? 3800 : 7000), 300, 9000) : 1500 + s * 1200);
    set(this.air.gain.gain, isQuad ? clamp(craft.rotorShare, 0, 1) ** 2 * (0.05 + load * 0.06) : s * s * (0.035 + lift * 0.035));
    if (running && craft.batteryOn && craft.charge < 0.2 && craft.phase === 'on' && now > this.beepAt) {
      this.beepAt = now + (craft.charge < 0.08 ? 0.7 : 1.8);
      this.tone(2350, 0.09, 0.07, { type: 'square', to: this.far, at: now });
    }
  }

  tone(f, length, level, { type = 'sine', end = f, delay = 0, to = this.master, at = null } = {}) {
    const audio = this.context;
    if (!audio) return;
    const from = (at ?? audio.currentTime) + delay + 0.005;
    const osc = audio.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f, from);
    if (end !== f) osc.frequency.exponentialRampToValueAtTime(end, from + length);
    const gain = audio.createGain();
    gain.gain.setValueAtTime(0.0001, from);
    gain.gain.exponentialRampToValueAtTime(level, from + Math.min(0.015, length / 4));
    gain.gain.exponentialRampToValueAtTime(0.0001, from + length);
    osc.connect(gain).connect(to);
    osc.start(from);
    osc.stop(from + length + 0.02);
  }

  burst(from, to, length, level, { q = 1, delay = 0, at = null } = {}) {
    const audio = this.context;
    if (!audio) return;
    const start = (at ?? audio.currentTime) + delay + 0.005;
    const source = audio.createBufferSource();
    source.buffer = this.noise;
    const band = audio.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = q;
    band.frequency.setValueAtTime(from, start);
    band.frequency.exponentialRampToValueAtTime(to, start + length);
    const gain = audio.createGain();
    gain.gain.setValueAtTime(level, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    source.connect(band).connect(gain).connect(this.master);
    source.start(start, Math.random());
    source.stop(start + length + 0.02);
  }

  hear(events, craft, at = null) {
    if (!this.context) return;
    const big = craft.spec.mass > 0.3;
    for (const event of events) {
      switch (event.type) {
        case 'on':
          if (craft.spec.kind === 'quad') [1568, 2093, 2637].forEach((f, i) => this.tone(f, 0.08, 0.05, { type: 'square', delay: i * 0.09, at }));
          break;
        case 'down': this.burst(big ? 220 : 700, big ? 110 : 350, 0.1, Math.min(0.5, 0.1 + event.speed * 0.25), { at }); break;
        case 'bump': this.burst(1500, 700, 0.05, Math.min(0.35, 0.1 + event.speed * 0.2), { at }); break;
        case 'crash': {
          const loud = big ? 0.9 : 0.5;
          this.burst(big ? 900 : 2600, big ? 200 : 700, 0.32, loud, { q: 0.6, at });
          for (let i = 0; i < 5; i += 1) this.burst(1400 + Math.random() * 3200, 900, 0.05, loud * 0.5, { q: 4, delay: 0.05 + i * 0.06 + Math.random() * 0.05, at });
          if (big) this.tone(95, 0.3, 0.4, { end: 42, at });
          break;
        }
        case 'cut': this.tone(660, 0.16, 0.09, { type: 'square', end: 330, at }); break;
        case 'low': [2350, 2350, 2350].forEach((f, i) => this.tone(f, 0.08, 0.06, { type: 'square', delay: i * 0.14, at })); break;
        case 'next': [1046, 1568].forEach((f, i) => this.tone(f, 0.2, 0.12, { type: 'triangle', delay: i * 0.08, at })); break;
        case 'passed': [784, 988, 1175, 1568].forEach((f, i) => this.tone(f, 0.42, 0.15, { type: 'triangle', delay: i * 0.11, at })); break;
        case 'failed': [392, 311].forEach((f, i) => this.tone(f, 0.3, 0.12, { type: 'triangle', delay: i * 0.16, at })); break;
        case 'tick': this.tone(event.f || 1318, 0.05, 0.05, { at }); break;
        default: break;
      }
    }
  }
}

export { DEG };
