/**
 * The hands demo's looks, drawn on the hands the hands module
 * (quar-hands.js) finds: a little flame over an open palm, sparks from the
 * fingertips, and the points the model finds with the hand as it is placed
 * from them. Each is made once; `show(name)` switches between them, and
 * `update(hands, ms)` lays them on the hands in every frame.
 *
 * Sizes are those of a hand of usual size, in metres, as the hands module
 * places a hand. A hand's own axes: y along the hand towards the middle
 * finger, z out of the palm, x across (towards the thumb on a right hand,
 * the little finger on a left one). The world's y is up: along gravity on
 * the back camera, the picture's up on the front one.
 */

import { FINGERTIPS, HandOccluder } from './quar-hands.js?v=99b92122ab';
import { LoadingDots } from './quar-demo.js?v=9b90ab55a3';
import { pictureTexture, asLight } from './quar-shared.js?v=66e4bd7ac0';

/** The looks, in the order the page offers them. */
export const LOOKS = ['flame', 'sparks', 'points'];

/** The site's colours, as the sparks have them: amber, coral, lilac, violet. */
const SPARK_COLOURS = [0xffb84d, 0xff7a7a, 0xcdb2f5, 0x9a4fd8];

const clamp = (v, low, high) => Math.min(high, Math.max(low, v));
const smoothstep = (low, high, v) => {
  const t = clamp((v - low) / (high - low), 0, 1);
  return t * t * (3 - 2 * t);
};

// ------------------------------------------------------------------ textures

/** A texture from a canvas `width` by `height` drawn by `paint(context, width, height)`. */
function canvasTexture(THREE, width, height, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext('2d'), width, height);
  const texture = pictureTexture(THREE, canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** A soft round glow, white in the middle, for additive drawing. */
function glowTexture(THREE) {
  return canvasTexture(THREE, 128, 128, (g, size) => {
    const glow = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    glow.addColorStop(0, 'rgba(255, 255, 255, 1)');
    glow.addColorStop(0.25, 'rgba(255, 255, 255, 0.55)');
    glow.addColorStop(0.6, 'rgba(255, 255, 255, 0.12)');
    glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, size, size);
  });
}

// ------------------------------------------------------------------ the flame

const FLAME_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const FLAME_FRAGMENT = `
  varying vec2 vUv;
  uniform float uTime;
  uniform float uStrength;
  uniform float uSeed;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p *= 2.03;
      a *= 0.5;
    }
    return v;
  }
  void main() {
    float y = vUv.y;
    float x = vUv.x - 0.5;
    float h = clamp((y - 0.06) / 0.94, 0.0, 1.0);
    // Turbulence rising through it, stronger towards the tip, and a sway.
    float n = fbm(vec2(x * 3.2 + uSeed, y * 2.6 - uTime * 2.4));
    x += (n - 0.5) * 0.3 * h;
    x += sin(uTime * 3.1 + y * 4.0 + uSeed) * 0.035 * h;
    // Round at its foot, drawn to a point at its tip.
    float width = 0.42 * pow(h, 0.38) * pow(1.0 - h, 0.9);
    float d = abs(x) / max(width, 0.001);
    float body = smoothstep(1.0, 0.5, d) * step(0.002, width);
    body *= smoothstep(1.0, 0.72, h + (n - 0.5) * 0.35);
    float core = smoothstep(0.8, 0.0, d) * smoothstep(0.9, 0.12, h);
    vec3 colour = mix(vec3(1.0, 0.32, 0.07), vec3(1.0, 0.74, 0.3), core);
    colour = mix(colour, vec3(1.0, 0.97, 0.86), core * core * 0.85);
    float blue = smoothstep(0.22, 0.0, h) * smoothstep(1.0, 0.25, d) * (1.0 - core);
    colour = mix(colour, vec3(0.38, 0.5, 1.0), blue * 0.75);
    float alpha = body * uStrength;
    gl_FragColor = vec4(colour * alpha, alpha);
  }`;

/**
 * A little flame, drawn on an upright card that keeps facing the camera,
 * with a glow about it and a warm light on the palm under it.
 */

function makeFlame(THREE, glow) {
  const object = new THREE.Group();
  object.name = 'flame';
  const uniforms = { uTime: { value: 0 }, uStrength: { value: 0 }, uSeed: { value: Math.random() * 10 } };
  const card = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.ShaderMaterial({
      uniforms, vertexShader: FLAME_VERTEX, fragmentShader: FLAME_FRAGMENT, side: THREE.DoubleSide, ...asLight(THREE),
    })
  );
  card.frustumCulled = false;
  object.add(card);
  const halo = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    // A glow, not a thing: never cut by the hand's hider, which bulges in front of it.
    new THREE.MeshBasicMaterial({ map: glow, color: 0xff9a40, opacity: 0, premultipliedAlpha: true, depthTest: false, ...asLight(THREE) })
  );
  halo.frustumCulled = false;
  object.add(halo);
  // The light it throws on the palm, kept on the palm.
  const palmLight = new THREE.Mesh(
    new THREE.CircleGeometry(0.05, 48),
    new THREE.MeshBasicMaterial({ map: glow, color: 0xff8a3a, opacity: 0, premultipliedAlpha: true, depthTest: false, ...asLight(THREE) })
  );
  palmLight.position.z = 0.0145;
  const onPalm = new THREE.Group();
  onPalm.name = 'flame-light';
  onPalm.add(palmLight);
  return { object, card, halo, uniforms, onPalm, palmLight };
}

// ------------------------------------------------------------------ sparks

const SPARK_VERTEX = `
  attribute vec3 tint;
  attribute vec4 life;
  uniform float uTime;
  uniform float uHalfHeight;
  varying vec3 vTint;
  varying float vAlpha;
  varying float vGlow;
  void main() {
    // life: when it was made, how long it lasts, its size, how it fades (1 shines, 0 smoke).
    float age = (uTime - life.x) / life.y;
    vec4 seen = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * seen;
    float alive = step(0.0, age) * step(age, 1.0);
    float fade = pow(max(1.0 - age, 0.0), 1.5);
    vAlpha = alive * mix(0.45 * (1.0 - age) * smoothstep(0.0, 0.15, age), fade, life.w);
    vGlow = life.w;
    vTint = tint;
    float grows = mix(1.0 + 2.5 * age, 0.55 + 0.45 * fade, life.w);
    gl_PointSize = alive * life.z * grows * projectionMatrix[1][1] * uHalfHeight / max(-seen.z, 0.01);
  }`;

const SPARK_FRAGMENT = `
  varying vec3 vTint;
  varying float vAlpha;
  varying float vGlow;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    float soft = smoothstep(1.0, 0.0, r);
    float alpha = soft * soft * vAlpha;
    // A spark: a white-hot core in a glow of its colour. Smoke: its colour, see-through.
    float core = smoothstep(0.3, 0.0, r) * vGlow * vAlpha;
    gl_FragColor = vec4(vTint * alpha * (1.0 + vGlow) + core, alpha);
  }`;

/**
 * Specks that fly, fall and fade, made one at a time (`emit`) and moved in
 * every frame (`update`): sparks and embers that shine (drawn added to the
 * picture), or smoke. At most `most` at once; the oldest make way.
 */
class Specks {
  constructor(THREE, most, { shine = true } = {}) {
    this.most = most;
    this.next = 0;
    this.time = 0;
    this.position = new Float32Array(most * 3);
    this.velocity = new Float32Array(most * 3);
    this.tint = new Float32Array(most * 3);
    this.life = new Float32Array(most * 4);
    // How each is pulled (m/s² along the world's y) and slowed (a share a second).
    this.pull = new Float32Array(most);
    this.drag = new Float32Array(most);
    for (let i = 0; i < most; i += 1) this.life[i * 4] = -1e9;
    const geometry = new THREE.BufferGeometry();
    this.positions = new THREE.BufferAttribute(this.position, 3).setUsage(THREE.DynamicDrawUsage);
    this.tints = new THREE.BufferAttribute(this.tint, 3).setUsage(THREE.DynamicDrawUsage);
    this.lives = new THREE.BufferAttribute(this.life, 4).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', this.positions);
    geometry.setAttribute('tint', this.tints);
    geometry.setAttribute('life', this.lives);
    this.uniforms = { uTime: { value: 0 }, uHalfHeight: { value: 400 } };
    this.object = new THREE.Points(
      geometry,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms, vertexShader: SPARK_VERTEX, fragmentShader: SPARK_FRAGMENT,
        // Smoke over the picture as any see-through thing is, its colour already multiplied by its alpha.
        ...(shine ? asLight(THREE) : { transparent: true, depthWrite: false, blending: THREE.NormalBlending, premultipliedAlpha: true }),
      })
    );
    this.object.frustumCulled = false;
    this.colour = new THREE.Color();
    // The shader writes its colours to the picture as they are, so they are kept as given, not turned to linear light.
    this.asGiven = THREE.LinearSRGBColorSpace;
  }

  /** A speck at `at` going at `velocity` (m/s), of `colour`, `size` across (m), lasting `seconds`. */
  emit(at, velocity, colour, size, seconds, { pull = -0.9, drag = 1.4, shine = 1 } = {}) {
    const i = this.next;
    this.next = (this.next + 1) % this.most;
    this.position.set(at, i * 3);
    this.velocity.set(velocity, i * 3);
    this.colour.setHex(colour, this.asGiven);
    this.tint.set([this.colour.r, this.colour.g, this.colour.b], i * 3);
    this.life.set([this.time, seconds, size, shine], i * 4);
    this.pull[i] = pull;
    this.drag[i] = drag;
    this.changedTints = true;
  }

  /** Move them on by `dt` seconds; `halfHeight`: half the drawing's height in pixels. */
  update(dt, halfHeight) {
    this.time += dt;
    const { position, velocity, life, pull, drag } = this;
    for (let i = 0; i < this.most; i += 1) {
      const age = this.time - life[i * 4];
      if (age > life[i * 4 + 1]) continue;
      const slow = Math.max(0, 1 - drag[i] * dt);
      const k = i * 3;
      velocity[k] *= slow;
      velocity[k + 1] = velocity[k + 1] * slow + pull[i] * dt;
      velocity[k + 2] *= slow;
      position[k] += velocity[k] * dt;
      position[k + 1] += velocity[k + 1] * dt;
      position[k + 2] += velocity[k + 2] * dt;
    }
    this.positions.needsUpdate = true;
    if (this.changedTints) {
      this.tints.needsUpdate = true;
      this.lives.needsUpdate = true;
      this.changedTints = false;
    }
    this.uniforms.uTime.value = this.time;
    this.uniforms.uHalfHeight.value = halfHeight;
  }

  /** How many are alive. */
  get alive() {
    let count = 0;
    for (let i = 0; i < this.most; i += 1) if (this.time - this.life[i * 4] <= this.life[i * 4 + 1]) count += 1;
    return count;
  }
}

/** A random direction, evenly over the sphere. */
function anyWay() {
  const z = Math.random() * 2 - 1;
  const a = Math.random() * Math.PI * 2;
  const r = Math.sqrt(1 - z * z);
  return [r * Math.cos(a), r * Math.sin(a), z];
}

// ------------------------------------------------------------------ what the model finds

/**
 * The lines between the 21 points, as MediaPipe draws a hand, each with
 * its part: 0 the palm, 1 the thumb, 2 to 5 the fingers from the index.
 */
const SKELETON = [
  [0, 1, 1], [1, 2, 1], [2, 3, 1], [3, 4, 1],
  [0, 5, 0], [5, 6, 2], [6, 7, 2], [7, 8, 2],
  [5, 9, 0], [9, 10, 3], [10, 11, 3], [11, 12, 3],
  [9, 13, 0], [13, 14, 4], [14, 15, 4], [15, 16, 4],
  [13, 17, 0], [0, 17, 0], [17, 18, 5], [18, 19, 5], [19, 20, 5],
];

/** Each point's part, as for the lines. */
const POINT_PART = [0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5];

/** The parts in the site's colours: the palm grey, the thumb amber, then coral, lilac, violet and white. */
const PART_COLOURS = [0xa99fbe, 0xffb84d, 0xff7a7a, 0xcdb2f5, 0x9a4fd8, 0xeef0ff];

/**
 * A hand as the hands module finds and places it: the model's 21 points
 * and the lines between them, and the way it takes the palm to face (an
 * arrow out of the palm). All of it is drawn over everything, at a size
 * that stays the same on the screen whatever the distance.
 */
class HandPoints {
  constructor(THREE) {
    this.THREE = THREE;
    this.object = new THREE.Group();
    this.object.name = 'hand-points';
    this.object.visible = false;
    // Drawn among the see-through things, in this order, so that each lies over the last.
    const flat = (colour, order) => {
      const material = new THREE.MeshBasicMaterial({ color: colour, transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
      return { material, order };
    };
    const add = (mesh, order) => {
      mesh.renderOrder = order;
      mesh.frustumCulled = false;
      this.object.add(mesh);
      return mesh;
    };
    const line = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true);
    const ball = new THREE.SphereGeometry(1, 16, 10);
    const dark = 0x130c22;
    let { material, order } = flat(dark, 10);
    this.lineRims = add(new THREE.InstancedMesh(line, material, SKELETON.length), order);
    ({ material, order } = flat(0xffffff, 11));
    this.lines = add(new THREE.InstancedMesh(line, material, SKELETON.length), order);
    ({ material, order } = flat(dark, 13));
    this.dotRims = add(new THREE.InstancedMesh(ball, material, POINT_PART.length), order);
    ({ material, order } = flat(0xffffff, 14));
    this.dots = add(new THREE.InstancedMesh(ball, material, POINT_PART.length), order);
    const colour = new THREE.Color();
    SKELETON.forEach(([, , part], i) => this.lines.setColorAt(i, colour.setHex(PART_COLOURS[part])));
    POINT_PART.forEach((part, i) => this.dots.setColorAt(i, colour.setHex(PART_COLOURS[part])));

    // Which way the palm faces: an arrow out of its middle.
    this.arrow = new THREE.Group();
    const shaft = new THREE.CylinderGeometry(1, 1, 1, 10);
    shaft.translate(0, 0.5, 0);
    const head = new THREE.ConeGeometry(1, 1, 14);
    head.translate(0, 0.5, 0);
    ({ material } = flat(0xffb84d, 12));
    this.shaft = new THREE.Mesh(shaft, material);
    this.head = new THREE.Mesh(head, material);
    for (const part of [this.shaft, this.head]) {
      part.renderOrder = 12;
      this.arrow.add(part);
    }
    add(this.arrow, 12);
    // The arrow is made along +y; the palm faces along the hand's +z.
    this.yToZ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);

    this.matrix = new THREE.Matrix4();
    this.turn = new THREE.Quaternion();
    this.at = new THREE.Vector3();
    this.from = new THREE.Vector3();
    this.along = new THREE.Vector3();
    this.size = new THREE.Vector3();
    this.up = new THREE.Vector3(0, 1, 0);
  }

  /** Lay it on `hand` (hidden if it is null). */
  update(hand) {
    this.object.visible = Boolean(hand);
    if (!hand) return;
    const { joints } = hand;
    const { matrix, turn, at, from, along, size, up } = this;
    // Sizes in shares of the hand's distance, so the same on the screen near or far.
    const reach = Math.max(0.05, hand.distance);
    const line = 0.0034 * reach;
    const dot = 0.0085 * reach;
    const rim = 1.5;
    SKELETON.forEach(([a, b], i) => {
      from.fromArray(joints, a * 3);
      along.fromArray(joints, b * 3).sub(from);
      const length = along.length();
      at.copy(from).addScaledVector(along, 0.5);
      if (length > 1e-6) turn.setFromUnitVectors(up, along.multiplyScalar(1 / length));
      else turn.identity();
      this.lines.setMatrixAt(i, matrix.compose(at, turn, size.set(line, Math.max(length, 1e-6), line)));
      this.lineRims.setMatrixAt(i, matrix.compose(at, turn, size.set(line * rim, Math.max(length, 1e-6), line * rim)));
    });
    turn.identity();
    POINT_PART.forEach((part, i) => {
      at.fromArray(joints, i * 3);
      // The wrist larger.
      const r = i === 0 ? dot * 1.4 : dot;
      this.dots.setMatrixAt(i, matrix.compose(at, turn, size.setScalar(r)));
      this.dotRims.setMatrixAt(i, matrix.compose(at, turn, size.setScalar(r * 1.3)));
    });
    for (const mesh of [this.lines, this.lineRims, this.dots, this.dotRims]) mesh.instanceMatrix.needsUpdate = true;

    turn.fromArray(hand.palm.rotation);
    // 4.5 cm out of the middle of the palm.
    this.arrow.position.fromArray(hand.palm.position);
    this.arrow.quaternion.copy(turn).multiply(this.yToZ);
    const shaft = 0.0028 * reach;
    this.shaft.scale.set(shaft, 0.034, shaft);
    this.head.scale.set(shaft * 2.8, 0.011, shaft * 2.8);
    this.head.position.y = 0.034;
  }
}

// ------------------------------------------------------------------ the looks together

export class HandLooks {
  /**
   * The looks for the hands of `hands` (the hands module's `Hands`), in
   * `scene`, seen by `camera` and drawn by `renderer`.
   */
  constructor(THREE, renderer, scene, camera, hands) {
    this.THREE = THREE;
    this.renderer = renderer;
    this.camera = camera;
    this.hands = hands;
    this.look = null;
    this.size = new THREE.Vector2();

    // The flame's yellow rolls off as a photograph's does, rather than clip to white.
    renderer.toneMapping = THREE.NeutralToneMapping;

    // What hides what is behind each hand, a hair larger than an average hand.
    this.occluders = { left: new HandOccluder(THREE, { grow: 0.001 }), right: new HandOccluder(THREE, { grow: 0.001 }) };
    for (const occluder of Object.values(this.occluders)) scene.add(occluder.object);

    // A flame over each hand's palm, and its light on the palm.
    const glow = glowTexture(THREE);
    this.flames = {};
    for (const side of ['left', 'right']) {
      const flame = makeFlame(THREE, glow);
      flame.strength = 0;
      // Whether it has burnt well since it was last put out.
      flame.lit = false;
      scene.add(flame.object, flame.onPalm);
      hands.attach(flame.onPalm, { hand: side, at: 'palm' });
      this.flames[side] = flame;
    }

    this.sparks = new Specks(THREE, 1800);
    this.smoke = new Specks(THREE, 160, { shine: false });
    scene.add(this.sparks.object, this.smoke.object);

    // What the model finds, on each hand.
    this.points = { left: new HandPoints(THREE), right: new HandPoints(THREE) };
    for (const points of Object.values(this.points)) scene.add(points.object);
    // Where each fingertip was a frame ago, by hand: for how fast it moves.
    this.tips = new Map();
    this.carry = new Map();
    this.pinched = new Map();
    this.time = 0;
    // How many flames went out in smoke, and how many bursts of sparks were thrown (for the tests).
    this.puffs = 0;
    this.bursts = 0;
    this.show('flame');
  }

  /** Switch to a look: 'flame', 'sparks' or 'points'. */
  show(look) {
    this.look = look;
    for (const flame of Object.values(this.flames)) {
      flame.object.visible = look === 'flame';
      flame.palmLight.visible = look === 'flame';
      if (look !== 'flame') flame.strength = 0;
    }
    if (look !== 'points') for (const points of Object.values(this.points)) points.object.visible = false;
  }

  /** How strong each hand's flame is, 0 to 1 (for the tests and the hint). */
  flameStrength(side) {
    return this.flames[side].strength;
  }

  /** Lay the looks on the hands found, `ms` after the frame before. */
  update(found, ms) {
    const THREE = this.THREE;
    const dt = clamp(ms / 1000, 0, 0.1);
    this.time += dt;
    this.lastDt = dt;
    for (const side of ['left', 'right']) {
      const hand = this.hands.hand(side);
      this.occluders[side].update(hand);
      if (this.look === 'points') this.points[side].update(hand);
    }

    // The flames: lit by an open hand, its palm not turned down.
    const up = new THREE.Vector3(0, 1, 0);
    const out = new THREE.Vector3();
    const turn = new THREE.Quaternion();
    for (const side of ['left', 'right']) {
      const flame = this.flames[side];
      const hand = this.hands.hand(side);
      let wanted = 0;
      if (hand && this.look === 'flame') {
        out.set(0, 0, 1).applyQuaternion(turn.fromArray(hand.palm.rotation));
        wanted = smoothstep(0.55, 0.85, hand.openness) * smoothstep(-0.45, 0, out.dot(up));
      }
      // Quick to catch, quicker to go out.
      const rate = wanted > flame.strength ? 3 : 5;
      flame.strength += (wanted - flame.strength) * (1 - Math.exp(-rate * dt));
      if (flame.strength < 0.002) flame.strength = 0;
      // Put out by a closing hand, or a palm turned down: a puff of smoke.
      if (!hand) flame.lit = false;
      else if (flame.strength > 0.45) flame.lit = true;
      else if (flame.lit && flame.strength < 0.3 && wanted < 0.1) {
        flame.lit = false;
        this.puff(flame.object.position);
      }
      this.placeFlame(flame, hand, out, up);
    }

    if (this.look === 'sparks') this.throwSparks(found, dt);
    else this.tips.clear();
    const half = this.renderer.getDrawingBufferSize(this.size).y / 2;
    this.sparks.update(dt, half);
    this.smoke.update(dt, half);
  }

  /** The flame over the palm, standing up and facing the camera. */
  placeFlame(flame, hand, out, up) {
    const THREE = this.THREE;
    const strength = flame.strength;
    flame.object.visible = this.look === 'flame' && Boolean(hand) && strength > 0;
    flame.palmLight.material.opacity = 0;
    if (!hand || strength <= 0) return;
    const t = this.time;
    const flicker = 0.86 + 0.08 * Math.sin(t * 17.3 + flame.uniforms.uSeed.value) + 0.06 * Math.sin(t * 29.1);
    // Its foot 2.5 cm out from the middle of the palm.
    const foot = new THREE.Vector3().fromArray(hand.palm.position).addScaledVector(out, 0.025);
    const height = 0.085 * (0.35 + 0.65 * strength) * flicker;
    const width = 0.05 * (0.5 + 0.5 * strength);
    flame.object.position.copy(foot);
    // Facing the camera about the upright.
    const toCamera = new THREE.Vector3().subVectors(this.camera.position, foot);
    toCamera.addScaledVector(up, -toCamera.dot(up));
    if (toCamera.lengthSq() < 1e-8) toCamera.set(0, 0, 1);
    toCamera.normalize();
    const across = new THREE.Vector3().crossVectors(up, toCamera);
    flame.object.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(across, up, toCamera));
    flame.card.scale.set(width, height, 1);
    flame.card.position.set(0, height * 0.44, 0);
    flame.uniforms.uTime.value = t;
    flame.uniforms.uStrength.value = clamp(strength * 1.1, 0, 1);
    const glow = 0.11 * (0.6 + 0.4 * strength);
    flame.halo.scale.set(glow, glow, 1);
    flame.halo.position.set(0, height * 0.3, -0.001);
    flame.halo.material.opacity = 0.32 * strength * flicker;
    // The light on the palm, where the camera sees the palm (it is drawn through whatever is in front).
    const palmTowards = toCamera.copy(this.camera.position).sub(new THREE.Vector3().fromArray(hand.palm.position)).normalize().dot(out);
    flame.palmLight.material.opacity = 0.42 * strength * flicker * smoothstep(0.15, 0.5, palmTowards);
    // Embers from its tip, now and then.
    if (Math.random() < this.lastDt * 9 * strength) {
      const tip = foot.clone().addScaledVector(up, height * 0.85);
      const drift = anyWay();
      this.sparks.emit(
        [tip.x + drift[0] * 0.004, tip.y, tip.z + drift[2] * 0.004],
        [drift[0] * 0.03, 0.12 + Math.random() * 0.1, drift[2] * 0.03],
        Math.random() < 0.6 ? 0xffb84d : 0xff7a7a,
        0.0022 + Math.random() * 0.0018,
        0.6 + Math.random() * 0.7,
        { pull: 0.05, drag: 0.6 }
      );
    }
  }

  /** A puff of smoke where a flame went out. */
  puff(at) {
    this.puffs += 1;
    for (let i = 0; i < 14; i += 1) {
      const drift = anyWay();
      this.smoke.emit(
        [at.x + drift[0] * 0.008, at.y + 0.01 + Math.random() * 0.02, at.z + drift[2] * 0.008],
        [drift[0] * 0.025, 0.06 + Math.random() * 0.06, drift[2] * 0.025],
        0x8a8496,
        0.018 + Math.random() * 0.014,
        0.9 + Math.random() * 0.8,
        { pull: 0.02, drag: 0.8, shine: 0 }
      );
    }
  }

  /** Sparks from every fingertip, more the faster it moves; a burst where thumb and index finger meet. */
  throwSparks(found, dt) {
    if (dt <= 0) return;
    const seen = new Set();
    for (const hand of found) {
      seen.add(hand.id);
      const joints = hand.joints;
      const before = this.tips.get(hand.id);
      const carry = this.carry.get(hand.id) ?? new Float32Array(FINGERTIPS.length);
      FINGERTIPS.forEach((tip, k) => {
        const at = [joints[tip * 3], joints[tip * 3 + 1], joints[tip * 3 + 2]];
        let moving = [0, 0, 0];
        if (before) moving = [0, 1, 2].map((axis) => (at[axis] - before[k * 3 + axis]) / dt);
        const speed = Math.hypot(...moving);
        // A sudden jump is a hand found again, not a flick.
        if (speed > 4) moving = [0, 0, 0];
        const rate = 14 + 240 * Math.min(speed, 2);
        carry[k] += rate * dt;
        // Along the finger, from its last joint to its tip.
        const joint = tip - 1;
        const along = [0, 1, 2].map((axis) => at[axis] - joints[joint * 3 + axis]);
        const length = Math.hypot(...along) || 1;
        while (carry[k] >= 1) {
          carry[k] -= 1;
          const spread = anyWay();
          const kick = 0.06 + Math.random() * 0.2;
          this.sparks.emit(
            [at[0] + spread[0] * 0.002, at[1] + spread[1] * 0.002, at[2] + spread[2] * 0.002],
            [0, 1, 2].map((axis) => moving[axis] * 0.55 + spread[axis] * kick + (along[axis] / length) * 0.08),
            SPARK_COLOURS[Math.floor(Math.random() * SPARK_COLOURS.length)],
            0.004 + Math.random() * 0.004,
            0.45 + Math.random() * 0.65
          );
        }
      });
      this.tips.set(hand.id, FINGERTIPS.flatMap((tip) => [joints[tip * 3], joints[tip * 3 + 1], joints[tip * 3 + 2]]));
      this.carry.set(hand.id, carry);

      // Thumb and index finger together: a burst.
      const wasPinched = this.pinched.get(hand.id) ?? false;
      const pinched = wasPinched ? hand.pinch < 0.035 : hand.pinch < 0.022;
      if (pinched && !wasPinched) {
        const middle = [0, 1, 2].map((axis) => (joints[4 * 3 + axis] + joints[8 * 3 + axis]) / 2);
        for (let i = 0; i < 90; i += 1) {
          const way = anyWay();
          const speed = 0.25 + Math.random() * 0.5;
          this.sparks.emit(middle, way.map((v) => v * speed), SPARK_COLOURS[i % SPARK_COLOURS.length], 0.005 + Math.random() * 0.004, 0.6 + Math.random() * 0.8, { pull: -0.5, drag: 1.8 });
        }
        this.bursts += 1;
      }
      this.pinched.set(hand.id, pinched);
    }
    for (const id of [...this.tips.keys()]) {
      if (!seen.has(id)) {
        this.tips.delete(id);
        this.carry.delete(id);
        this.pinched.delete(id);
      }
    }
  }
}

// ------------------------------------------------------------------ while the model comes

/**
 * An open hand, palm on and fingers spread, as dots: [x, y, z] in
 * centimetres, x across (the thumb to the left), y up from the wrist, z
 * towards the viewer, about as a hand of usual size is.
 */
export function handDots(spacing = 0.55) {
  // The hand's points, as MediaPipe numbers them.
  const J = [
    [0, 0], [-2.3, 1.5], [-4.1, 3.4], [-5.3, 5.1], [-6.2, 6.6],
    [-2.4, 8.2], [-3.0, 11.7], [-3.35, 13.9], [-3.6, 15.8],
    [-0.35, 8.6], [-0.45, 12.5], [-0.5, 15.0], [-0.55, 17.0],
    [1.6, 8.2], [2.05, 11.9], [2.35, 14.2], [2.6, 16.0],
    [3.4, 7.3], [4.25, 10.0], [4.75, 11.8], [5.15, 13.4],
  ];
  // Rounded bones: two points and the radius at each.
  const bones = [
    [[-1.0, 0.7], [-3.4, 3.3], 1.35, 1.0],
    [J[2], J[3], 1.05, 0.95], [J[3], J[4], 0.95, 0.85],
    [J[5], J[6], 0.92, 0.84], [J[6], J[7], 0.84, 0.78], [J[7], J[8], 0.78, 0.72],
    [J[9], J[10], 0.95, 0.86], [J[10], J[11], 0.86, 0.8], [J[11], J[12], 0.8, 0.74],
    [J[13], J[14], 0.9, 0.82], [J[14], J[15], 0.82, 0.76], [J[15], J[16], 0.76, 0.7],
    [J[17], J[18], 0.78, 0.7], [J[18], J[19], 0.7, 0.65], [J[19], J[20], 0.65, 0.6],
  ];
  const palm = [[-2.7, -0.2], [-3.3, 3.4], [-3.3, 7.9], [-2.4, 9.0], [-0.35, 9.4], [1.6, 9.0], [3.45, 8.1], [4.15, 7.0], [3.7, 2.6], [2.95, -0.2]];
  const inside = (x, y) => {
    let hit = false;
    for (let i = 0, j = palm.length - 1; i < palm.length; j = i, i += 1) {
      const [xi, yi] = palm[i];
      const [xj, yj] = palm[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  };
  const points = [];
  const row = spacing * Math.sqrt(3) / 2;
  for (let r = 0, y = -2.6; y < 18; r += 1, y += row) {
    for (let x = -7.5 + (r % 2) * (spacing / 2); x < 6.5; x += spacing) {
      let z = null;
      for (const [a, b, ra, rb] of bones) {
        const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
        const t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy), 0, 1);
        const d = Math.hypot(x - (a[0] + t * dx), y - (a[1] + t * dy));
        const radius = ra + t * (rb - ra);
        if (d < radius) z = Math.max(z ?? -1, Math.sqrt(radius * radius - d * d) * 0.8);
      }
      if (inside(x, y)) z = Math.max(z ?? -1, 0.9 * (1 - ((x - 0.3) / 4.2) ** 2) + 0.2);
      if (y < 0.2 && y > -2.6 && x > -2.65 && x < 2.9) z = Math.max(z ?? -1, 0.8 * (1 - (x / 3) ** 2));
      if (z !== null) points.push([x, y, z]);
    }
  }
  return points;
}

/** An open hand in dots (`LoadingDots`), drawn while the hand model loads: lit from the wrist up as the files come. */
export class LoadingHand extends LoadingDots {
  constructor(canvas, options = {}) {
    super(canvas, handDots(), { from: 'bottom', ...options });
  }
}
