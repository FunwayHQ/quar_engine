/**
 * Quickgleam, drawn: liquid metal floating over a dark dish, worked out for
 * each pixel, reflecting what the camera has seen of the room; its sounds,
 * and the music (or the microphone) it dances to. The rules are in
 * quar-quickgleam-metal.js. The page hands over Three.js.
 */
import { HOME, BALL, DISH, ROOM, MOST_PIECES, MOST_RIPPLES, SHAPES, METALS, RoomMap, radiusOf } from './quar-quickgleam-metal.js?v=bb8a58af4c';

export * from './quar-quickgleam-metal.js?v=bb8a58af4c';

export const VIEW_DISTANCE = 1.0;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const linear = (c) => c.map((v) => v ** 2.2);
/** The pieces, and the bead being drawn out. */
const MOST = MOST_PIECES + 1;
const f = (v) => v.toFixed(4);

// The eye comes from Three.js's own cameraPosition, so that a headset's two eyes each see it from their own place.
const METAL_VERTEX = /* glsl */ `
  varying vec3 vAt; varying vec3 vEye;
  void main() {
    vAt = position;
    vEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const METAL_FRAGMENT = /* glsl */ `
  precision highp float;
  varying vec3 vAt; varying vec3 vEye;
  uniform mat4 modelMatrix; uniform mat4 modelViewMatrix; uniform mat4 projectionMatrix;
  uniform vec4 uCore; uniform vec2 uTurn; uniform int uShape; uniform int uWas; uniform float uMorph;
  uniform vec4 uPieces[${MOST}]; uniform float uStretch[${MOST}]; uniform int uCount;
  uniform vec4 uFrom; uniform vec4 uTo; uniform vec4 uRipples[${MOST_RIPPLES}]; uniform float uHard[${MOST_RIPPLES}];
  uniform vec4 uMagnet; uniform vec3 uSound; uniform float uTime; uniform vec3 uTint; uniform float uFilm; uniform sampler2D uRoom; uniform float uPixel; uniform float uSteps;
  const vec3 LEAST = vec3(${f(-ROOM.half)}, 0.0, ${f(-ROOM.half)}); const vec3 MOST = vec3(${f(ROOM.half)}, ${f(ROOM.top)}, ${f(ROOM.half)});
  float join(float a, float b, float k) { float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
  float arm(vec3 q) { float t = clamp(abs(q.x) / 0.115, 0.0, 1.0); return length(vec3(q.x - sign(q.x) * t * 0.115, q.yz)) - (0.043 * (1.0 - t) + 0.006); }
  float shape(int id, vec3 q) {
    if (id == 1) return length(vec2(length(q.xy) - 0.074, q.z)) - 0.034;
    if (id == 2) { vec3 a = abs(q) - 0.047; return length(max(a, 0.0)) + min(max(a.x, max(a.y, a.z)), 0.0) - 0.016; }
    if (id == 3) return join(join(arm(q), arm(q.yzx), 0.02), join(arm(q.zxy), length(q) - 0.05, 0.02), 0.02) - 0.004;
    if (id == 4) {
      float a = atan(q.y, q.x) * 1.5; vec2 c = vec2(length(q.xy) - 0.072, q.z);
      vec2 t = vec2(c.x * cos(a) + c.y * sin(a), -c.x * sin(a) + c.y * cos(a));
      return (length(vec2(abs(t.x) - 0.029, t.y)) - 0.0195) * 0.8;
    }
    return length(q) - ${f(BALL)};
  }
  /** The surface's own life: a slow swell, rings from a touch, spikes towards a finger, and the music. */
  float swell(vec3 p) {
    vec3 q = p - uCore.xyz;
    float s = 0.0016 * sin(q.x * 38.0 + uTime * 0.9) * sin(q.y * 34.0 - uTime * 0.7) + 0.0012 * sin(q.z * 46.0 + uTime * 1.1);
    for (int i = 0; i < ${MOST_RIPPLES}; i++) {
      if (uHard[i] <= 0.0) continue;
      float d = length(q - uRipples[i].xyz), age = uRipples[i].w, front = (d - 0.20 * age) / 0.045;
      s += uHard[i] * 0.0052 * cos(d * 165.0 - age * 36.0) * exp(-front * front - age * 1.7);
    }
    vec3 n = normalize(q + 1e-5);
    s += uSound.x * 0.009 * sin(n.y * 5.0 + uTime * 2.1) * cos(n.x * 4.0 - uTime * 1.7);
    float bumps = sin(n.x * 15.0 + uTime) * sin(n.y * 15.0 - uTime * 0.8) * sin(n.z * 15.0 + 1.0);
    s += uSound.y * 0.006 * bumps + uSound.z * 0.017 * bumps * bumps;
    if (uMagnet.w > 0.0) {
      vec3 m = uMagnet.xyz, side = normalize(cross(abs(m.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), m)), up = cross(m, side);
      float near = smoothstep(0.25, 0.98, dot(n, m));
      vec2 c = vec2(dot(n, side), dot(n, up)) * 23.0;
      float hex = (cos(c.x) + cos(c.x * 0.5 + c.y * 0.866) + cos(c.x * 0.5 - c.y * 0.866)) / 3.0;
      float tip = clamp((hex + 0.5) / 1.5, 0.0, 1.0);
      s += uMagnet.w * near * (0.034 * tip * tip * tip - 0.004);
    }
    return s;
  }
  float smoothMetal(vec3 p) {
    vec3 q = (p - uCore.xyz) / uCore.w;
    q = vec3(q.x * uTurn.x - q.z * uTurn.y, q.y, q.x * uTurn.y + q.z * uTurn.x);
    float d = shape(uShape, q);
    if (uMorph < 1.0) d = mix(shape(uWas, q), d, uMorph);
    d *= uCore.w;
    if (uTo.w > 0.0) {
      // The strand: thick at both ends, thinnest between.
      vec3 a = p - uFrom.xyz, b = uTo.xyz - uFrom.xyz;
      float h = clamp(dot(a, b) / max(dot(b, b), 1e-6), 0.0, 1.0);
      d = join(d, length(a - b * h) - mix(uFrom.w, uTo.w, smoothstep(0.0, 1.0, abs(h - 0.5) * 2.0)), 0.034);
    }
    for (int i = 0; i < ${MOST}; i++) {
      if (i >= uCount) break;
      vec3 c = p - uPieces[i].xyz; float s = uStretch[i];
      c.y /= s; c.xz *= sqrt(s);
      d = join(d, (length(c) - uPieces[i].w) * 0.82, min(0.03, uPieces[i].w));
    }
    return d;
  }
  float metal(vec3 p) { float d = smoothMetal(p); return d > 0.05 ? d - 0.036 : d - swell(p); }
  vec3 room(vec3 r) {
    vec3 w = normalize(mat3(modelMatrix) * r);
    vec2 at = vec2(atan(w.x, -w.z) / 6.2831853 + 0.5, 0.5 - asin(clamp(w.y, -1.0, 1.0)) / 3.14159265);
    return pow(texture2D(uRoom, at).rgb, vec3(2.2));
  }
  void main() {
    vec3 way = normalize(vAt - vEye);
    vec3 a = (LEAST - vEye) / way, b = (MOST - vEye) / way;
    vec3 lo = min(a, b), hi = max(a, b);
    float t = max(max(lo.x, max(lo.y, lo.z)), 0.0), end = min(hi.x, min(hi.y, hi.z));
    float closest = 1.0, at = t; bool met = false;
    for (int i = 0; i < 72; i++) {
      if (float(i) >= uSteps) break;
      vec3 p = vEye + way * t;
      float d = metal(p);
      float edge = d / t;
      if (edge < closest) { closest = edge; at = t; }
      if (d < 0.00035) { met = true; break; }
      t += d < 0.014 ? max(d * 0.55, uSteps < 60.0 ? 0.0006 : 0.0003) : d * 0.75;
      if (t > end) break;
    }
    // A pixel the edge runs through is partly metal.
    float cover = met ? 1.0 : 1.0 - smoothstep(0.0, uPixel * 1.3, closest);
    if (cover <= 0.01) discard;
    if (!met) t = at;
    vec3 p = vEye + way * t;
    vec2 h = vec2(0.0009, -0.0009);
    vec3 n = normalize(h.xyy * metal(p + h.xyy) + h.yyx * metal(p + h.yyx) + h.yxy * metal(p + h.yxy) + h.xxx * metal(p + h.xxx));
    float facing = clamp(-dot(n, way), 0.0, 1.0);
    vec3 r = reflect(way, n);
    vec3 seen = room(r);
    // The dish below it, dark, with its lit ring.
    if (r.y < -0.02) {
      vec3 g = p - r * ((p.y - ${f(DISH.top)}) / r.y);
      float out1 = length(g.xz);
      vec3 dish = vec3(0.012, 0.011, 0.02) + vec3(0.42, 0.30, 1.0) * 0.9 * exp(-pow((out1 - ${f(DISH.inside)}) / 0.0035, 2.0));
      seen = mix(seen, dish, smoothstep(${f(DISH.radius + 0.004)}, ${f(DISH.radius - 0.004)}, out1));
    }
    // What of the room its own bulges hide.
    float open = clamp(smoothMetal(p + r * 0.045) / 0.032, 0.0, 1.0) * clamp(smoothMetal(p + n * 0.02) / 0.018, 0.0, 1.0);
    vec3 tint = uTint;
    if (uFilm > 0.0) {
      float thick = 2.1 + 1.5 * sin(p.y * 21.0 + 3.0 * sin(p.x * 17.0 + uTime * 0.25)) + 1.2 * sin(p.z * 19.0 - uTime * 0.2);
      vec3 film = 0.5 + 0.5 * cos(6.2831853 * (thick * (0.35 + 0.65 * facing) * vec3(0.52, 0.64, 0.80)) + vec3(0.0, 0.6, 1.4));
      tint = mix(tint, film * 1.15, 0.72);
    }
    vec3 shine = mix(tint, vec3(1.0), pow(1.0 - facing, 5.0));
    vec3 colour = seen * shine * mix(0.30, 1.35, open);
    vec3 lamp = normalize(vec3(-0.45, 0.8, 0.55));
    colour += shine * (1.5 * pow(max(dot(r, lamp), 0.0), 260.0) + 0.10 * pow(max(dot(r, lamp), 0.0), 14.0));
    gl_FragColor = vec4(colour, 1.0);
    #include <colorspace_fragment>
    gl_FragColor = vec4(min(gl_FragColor.rgb, vec3(1.0)) * cover, cover);
    vec4 clip = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    gl_FragDepth = clamp(clip.z / clip.w * 0.5 + 0.5, 0.0, 1.0);
  }`;

const PLAIN = /* glsl */ `varying vec3 vLocal; void main() { vLocal = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const SHADE = /* glsl */ `precision highp float; varying vec3 vLocal; uniform float uWide; uniform float uDark;
  void main() { float d = length(vLocal.xz); gl_FragColor = vec4(0.0, 0.0, 0.0, uDark * smoothstep(uWide, uWide * 0.45, d)); }`;

/** Where the dish will stand. */
export function dishMark(THREE, { dashed = false } = {}) {
  const group = new THREE.Group();
  const material = new THREE.MeshBasicMaterial({ color: 0xb8a4ff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });
  const parts = dashed ? 12 : 1;
  for (let i = 0; i < parts; i += 1) {
    const a = (i / parts) * Math.PI * 2;
    group.add(new THREE.Mesh(new THREE.RingGeometry(DISH.radius, DISH.radius + 0.006, dashed ? 6 : 72, 1, a, (Math.PI * 2 * (dashed ? 0.6 : 1)) / parts).rotateX(-Math.PI / 2), material));
  }
  return group;
}

export class MetalDrawing {
  constructor(THREE, { colour = METALS[0].id, map = new RoomMap() } = {}) {
    this.THREE = THREE;
    this.root = new THREE.Group();
    this.root.visible = false;
    this.time = 0;
    this.map = map;
    this.makeDish();
    this.makeMetal();
    this.setMetal(colour, true);
  }

  makeDish() {
    const { THREE } = this;
    const dark = new THREE.MeshPhysicalMaterial({ color: 0x15121d, metalness: 0.75, roughness: 0.32, clearcoat: 0.8, clearcoatRoughness: 0.18, side: THREE.DoubleSide });
    const R = DISH.radius, I = DISH.inside, T = DISH.top;
    const turned = [[0, 0.0045], [I * 0.6, 0.005], [I * 0.86, 0.0075], [I * 0.97, 0.0125], [I, T - 0.0015], [I + 0.002, T], [R - 0.002, T], [R, T - 0.002], [R - 0.004, 0.010], [R * 0.80, 0.003], [R * 0.72, 0.0]];
    const dish = new THREE.Mesh(new THREE.LatheGeometry(turned.map(([r, y]) => new THREE.Vector2(r, y)), 96), dark);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(I + 0.0002, 0.0011, 8, 96).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xa48bff }));
    ring.position.y = T - 0.0022;
    const disc = (r, y, dark1) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ vertexShader: PLAIN, fragmentShader: SHADE, uniforms: { uWide: { value: r }, uDark: { value: dark1 } }, transparent: true, depthWrite: false }));
      mesh.position.y = y;
      return mesh;
    };
    const under = disc(0.17, 0.0007, 0.42);
    under.renderOrder = 0;
    this.shade = disc(0.075, 0.0082, 0.55);
    this.shade.renderOrder = 3;
    dish.renderOrder = 1;
    ring.renderOrder = 2;
    this.sun = new THREE.DirectionalLight(0xfff6ea, 1.6);
    this.sun.position.set(-0.45, 0.9, 0.6);
    this.root.add(under, dish, ring, this.shade, this.sun, this.sun.target);
  }

  makeMetal() {
    const { THREE, map } = this;
    this.room = new THREE.DataTexture(map.data, map.width, map.height, THREE.RGBAFormat);
    this.room.magFilter = THREE.LinearFilter;
    this.room.minFilter = THREE.LinearFilter;
    this.room.wrapS = THREE.RepeatWrapping;
    this.room.needsUpdate = true;
    this.shownMap = map.changed;
    const vectors = (n) => Array.from({ length: n }, () => new THREE.Vector4());
    this.uniforms = {
      uCore: { value: new THREE.Vector4(...HOME, 1) }, uTurn: { value: new THREE.Vector2(1, 0) }, uShape: { value: 0 }, uWas: { value: 0 }, uMorph: { value: 1 },
      uPieces: { value: vectors(MOST) }, uStretch: { value: new Array(MOST).fill(1) }, uCount: { value: 0 },
      uFrom: { value: new THREE.Vector4() }, uTo: { value: new THREE.Vector4() }, uRipples: { value: vectors(MOST_RIPPLES) }, uHard: { value: new Array(MOST_RIPPLES).fill(0) },
      uMagnet: { value: new THREE.Vector4(0, 0, 1, 0) }, uSound: { value: new THREE.Vector3() }, uTime: { value: 0 }, uSteps: { value: 72 }, uTint: { value: new THREE.Vector3() }, uFilm: { value: 0 },
      uRoom: { value: this.room }, uPixel: { value: 0.002 },
    };
    const size = [ROOM.half * 2, ROOM.top, ROOM.half * 2];
    this.mesh = new THREE.Mesh(new THREE.BoxGeometry(...size).translate(0, ROOM.top / 2, 0), new THREE.ShaderMaterial({
      vertexShader: METAL_VERTEX, fragmentShader: METAL_FRAGMENT, uniforms: this.uniforms, side: THREE.BackSide, transparent: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    }));
    this.mesh.name = 'metal';
    this.mesh.renderOrder = 4;
    this.root.add(this.mesh);
  }

  /** Lighter: fewer, longer steps to the metal for each pixel (no more programs). */
  setDetail(detail) {
    this.uniforms.uSteps.value = detail === 'lite' ? 44 : 72;
  }

  setMetal(id, atOnce = false) {
    this.metal = METALS.find((one) => one.id === id) || METALS[0];
    this.wanted = { tint: linear(this.metal.tint), film: this.metal.film };
    if (atOnce) {
      this.uniforms.uTint.value.set(...this.wanted.tint);
      this.uniforms.uFilm.value = this.wanted.film;
    }
  }

  toWorld(local) { return this.root.localToWorld(new this.THREE.Vector3(...local)); }

  /** A line of sight (arrays, in the world) in the dish's axes: `{ origin, direction }`. */
  local({ origin, direction }) {
    const { THREE } = this;
    this.root.updateMatrixWorld(true);
    const back = this.root.matrixWorld.clone().invert();
    return { origin: new THREE.Vector3(...origin).applyMatrix4(back).toArray(), direction: new THREE.Vector3(...direction).transformDirection(back).toArray() };
  }

  update(dt, { metal, camera, height = 800 }) {
    const { uniforms: u } = this;
    this.time += dt;
    u.uTime.value = this.time;
    u.uCore.value.set(...metal.core.at, metal.size);
    u.uTurn.value.set(Math.cos(metal.turn), Math.sin(metal.turn));
    const number = (id) => SHAPES.findIndex((one) => one.id === id);
    u.uShape.value = number(metal.shape);
    u.uWas.value = number(metal.was);
    u.uMorph.value = metal.morph * metal.morph * (3 - 2 * metal.morph);
    let n = 0;
    const put = (at, r, stretch) => {
      u.uPieces.value[n].set(...at, r);
      u.uStretch.value[n] = stretch;
      n += 1;
    };
    for (const piece of metal.pieces.slice(0, MOST_PIECES)) put(piece.at, radiusOf(piece.share), piece.stretch);
    const { held } = metal;
    if (held && held.share > 0) {
      const r = radiusOf(held.share);
      put(held.at, r, 1);
      const long = Math.max(0, metal.coreDistance(held.at));
      u.uFrom.value.set(...held.from, Math.max(0.0022, r * 0.75 - long * 0.36));
      u.uTo.value.set(...held.at, r * 0.95);
    } else u.uTo.value.w = 0;
    u.uCount.value = n;
    for (let i = 0; i < MOST_RIPPLES; i += 1) {
      const ripple = metal.ripples[i];
      u.uHard.value[i] = ripple ? ripple.hard : 0;
      if (ripple) u.uRipples.value[i].set(...ripple.at, ripple.age);
    }
    u.uMagnet.value.set(...metal.magnetAt, metal.pull);
    u.uSound.value.set(...metal.sound);
    const ease = 1 - Math.exp(-dt / 0.4);
    const tint = u.uTint.value;
    tint.set(...['x', 'y', 'z'].map((k, i) => tint[k] + (this.wanted.tint[i] - tint[k]) * ease));
    u.uFilm.value += (this.wanted.film - u.uFilm.value) * ease;
    if (u.uFilm.value < 0.004) u.uFilm.value = 0;
    // How wide a pixel is, a unit away.
    u.uPixel.value = 2 / (camera.projectionMatrix.elements[5] * Math.max(1, height));
    this.shade.position.set(metal.core.at[0] * 0.6, 0.0082, metal.core.at[2] * 0.6);
    if (this.shownMap !== this.map.changed) {
      this.shownMap = this.map.changed;
      this.room.needsUpdate = true;
    }
  }

  /** Every part made, compiled and drawn once ahead of the camera. */
  warmUp(renderer, scene, camera, metal) {
    const { root } = this;
    const kept = { visible: root.visible, position: root.position.clone(), rotation: root.quaternion.clone(), scale: root.scale.clone() };
    try {
      camera.updateMatrixWorld();
      root.position.set(0, -0.2, -1).applyMatrix4(camera.matrixWorld);
      root.quaternion.identity();
      root.scale.setScalar(1);
      root.visible = true;
      this.update(0, { camera, metal });
      renderer.compile(scene, camera);
      renderer.render(scene, camera);
      renderer.clear();
    } finally {
      root.visible = kept.visible;
      root.position.copy(kept.position);
      root.quaternion.copy(kept.rotation);
      root.scale.copy(kept.scale);
    }
  }

  state() {
    return { shown: this.root.visible, metal: this.metal.id, pieces: this.uniforms.uCount.value, strand: this.uniforms.uTo.value.w > 0, seen: this.map.share, pictures: this.map.pictures };
  }
}

/** The metal over its dish, for the start screen. */
export function drawMetal(canvas) {
  const g = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  g.clearRect(0, 0, w, h);
  const s = h / 0.42;
  const x = w / 2, y = (v) => h * 0.94 - v * s;
  const oval = (cx, cy, a, b, fill) => {
    g.fillStyle = fill;
    g.beginPath();
    g.ellipse(cx, cy, a, b, 0, 0, Math.PI * 2);
    g.fill();
  };
  oval(x, y(0.004), 0.1 * s, 0.026 * s, '#0c0a13');
  oval(x, y(0.016), 0.095 * s, 0.023 * s, '#2a2438');
  oval(x, y(0.016), 0.083 * s, 0.0195 * s, '#a48bff');
  oval(x, y(0.0155), 0.080 * s, 0.0182 * s, '#100d18');
  const blob = (cx, cy, r) => {
    const px = x + cx * s, py = y(cy), R = r * s;
    g.save();
    g.beginPath();
    g.arc(px, py, R, 0, Math.PI * 2);
    g.clip();
    const tone = g.createLinearGradient(0, py - R, 0, py + R);
    for (const [at, c] of [[0, '#ffffff'], [0.22, '#d5d9e6'], [0.45, '#8d8fa6'], [0.54, '#2a2836'], [0.62, '#5b5770'], [0.82, '#a79fc4'], [1, '#3b3452']]) tone.addColorStop(at, c);
    g.fillStyle = tone;
    g.fillRect(px - R, py - R, R * 2, R * 2);
    g.globalAlpha = 0.85;
    oval(px - R * 0.36, py - R * 0.44, R * 0.26, R * 0.15, '#ffffff');
    g.globalAlpha = 1;
    g.restore();
  };
  blob(0, 0.225, 0.083);
  blob(0.118, 0.30, 0.022);
  blob(-0.105, 0.135, 0.014);
}

const NOTES = [0, 3, 5, 7, 10, 12, 15, 17, 19, 22];
const note = (n, base = 110) => base * 2 ** (n / 12);
const BEAT_S = 60 / 96;

/**
 * What is heard: the metal's own sounds, music made as it plays (Web Audio),
 * and what the metal dances to, the music or the microphone, as three
 * levels. The microphone is only measured here: never played, kept or sent.
 */
export class MetalSounds {
  constructor() {
    this.on = true;
    this.context = null;
    this.playing = false;
    this.mic = null;
    this.levels = [0, 0, 0];
    this.most = [0.25, 0.2, 0.12];
    this.nextStep = 0;
    this.stepNumber = 0;
  }

  wake() {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    if (!this.context) {
      const ctx = new Context();
      this.context = ctx;
      const squeeze = ctx.createDynamicsCompressor();
      squeeze.threshold.value = -16;
      squeeze.connect(ctx.destination);
      this.effects = ctx.createGain();
      this.effects.gain.value = 0.8;
      this.effects.connect(squeeze);
      this.music = ctx.createGain();
      this.music.gain.value = 0;
      this.music.connect(squeeze);
      this.ears = ctx.createAnalyser();
      this.ears.fftSize = 1024;
      this.ears.smoothingTimeConstant = 0.55;
      this.bins = new Uint8Array(this.ears.frequencyBinCount);
      this.music.connect(this.ears);
      const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
      this.noise = noise;
    }
    if (this.context.state === 'suspended') this.context.resume();
  }

  get ready() { return Boolean(this.context && this.context.state === 'running'); }
  setOn(on) { this.on = Boolean(on); }
  /** What it dances to: 'music', 'microphone' or null. */
  get source() { return this.mic ? 'microphone' : this.playing ? 'music' : null; }

  setMusic(on) {
    this.playing = Boolean(on);
    if (on) {
      this.stopMicrophone();
      this.wake();
      if (this.context) this.nextStep = this.context.currentTime + 0.08;
      this.stepNumber = 0;
    }
    if (this.context) this.music.gain.setTargetAtTime(on ? 0.7 : 0, this.context.currentTime, on ? 0.1 : 0.12);
  }

  /** Asks for the microphone; it rejects where that is refused. */
  async startMicrophone() {
    this.wake();
    if (!this.context || !navigator.mediaDevices?.getUserMedia) throw new Error('No microphone here');
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    this.setMusic(false);
    this.stopMicrophone();
    const from = this.context.createMediaStreamSource(stream);
    from.connect(this.ears);
    this.mic = { stream, from };
    this.context.resume?.();
  }

  stopMicrophone() {
    if (!this.mic) return;
    this.mic.from.disconnect();
    for (const track of this.mic.stream.getTracks()) track.stop();
    this.mic = null;
  }

  tone(type, from, to, at, length, level, out = this.effects) {
    const ctx = this.context;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + length * 0.8);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(level, at + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(gain).connect(out);
    osc.start(at);
    osc.stop(at + length + 0.02);
  }

  hiss(frequency, q, at, length, level, out = this.effects) {
    const ctx = this.context;
    const source = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    source.buffer = this.noise;
    filter.type = 'bandpass';
    filter.frequency.value = frequency;
    filter.Q.value = q;
    gain.gain.setValueAtTime(level, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    source.connect(filter).connect(gain).connect(out);
    source.start(at, Math.random() * 0.5);
    source.stop(at + length + 0.02);
  }

  /** A bowl struck: partials of a struck metal, not whole multiples. */
  ring(frequency, level, length = 1.6) {
    const now = this.context.currentTime;
    for (const [times, share, long] of [[1, 1, 1], [2.76, 0.4, 0.6], [5.4, 0.16, 0.35]]) this.tone('sine', frequency * times, frequency * times * 0.997, now, length * long, level * share);
  }

  hear(events) {
    if (!this.ready || !this.on) return;
    const now = this.context.currentTime;
    for (const event of events) {
      if (event.type === 'poke') { this.tone('sine', 190, 420, now, 0.16, 0.22); this.ring(660, 0.045); }
      if (event.type === 'magnet') this.tone('triangle', 90, 260, now, 0.7, 0.07);
      if (event.type === 'snap') { this.tone('sine', 900, 240, now, 0.12, 0.2); this.ring(990, 0.05, 0.9); }
      if (event.type === 'slice') { this.hiss(5200, 2.5, now, 0.2, 0.22); this.ring(1320, 0.05, 1.3); }
      if (event.type === 'land') { this.tone('sine', 260, 120, now, 0.2, 0.16 + 0.12 * event.hard); this.ring(440, 0.05); }
      if (event.type === 'join') { this.tone('sine', 240, 560, now, 0.2, 0.16); }
      if (event.type === 'shape') { this.tone('sine', 220, 440, now, 0.9, 0.06); this.tone('sine', 330, 660, now + 0.08, 0.9, 0.04); }
    }
  }

  /** The music, a sixteenth at a time, set down a little ahead. */
  schedule() {
    const ctx = this.context;
    const out = this.music;
    // A page that was away takes the beat up again rather than catching up.
    if (this.nextStep < ctx.currentTime - 0.3) this.nextStep = ctx.currentTime + 0.05;
    while (this.nextStep < ctx.currentTime + 0.22) {
      const at = Math.max(ctx.currentTime, this.nextStep);
      const step = this.stepNumber % 16;
      const bar = Math.floor(this.stepNumber / 16) % 4;
      const root = [0, 0, -4, -2][bar];
      if (step % 4 === 0) this.tone('sine', 150, 44, at, 0.26, 0.55, out);
      if (step === 4 || step === 12) this.hiss(1900, 0.8, at, 0.16, 0.22, out);
      if (step % 2 === 1 || step % 4 === 2) this.hiss(8800, 1.5, at, step % 4 === 2 ? 0.09 : 0.035, 0.13, out);
      if ([0, 3, 6, 10, 11].includes(step)) this.tone('triangle', note(root, 55), note(root, 55), at, 0.24, 0.3, out);
      const tune = [0, null, 4, null, null, 6, null, 7, null, 5, null, 4, 2, null, 3, null][step];
      if (tune !== null && bar !== 1) this.tone('square', note(NOTES[(tune + bar) % NOTES.length], 220), note(NOTES[(tune + bar) % NOTES.length], 220), at, 0.3, 0.045, out);
      if (step === 0) for (const n of [0, 7, 12, 15]) this.tone('sawtooth', note(root + n, 110), note(root + n, 110), at, BEAT_S * 3.8, 0.016, out);
      this.nextStep += BEAT_S / 4;
      this.stepNumber += 1;
    }
  }

  /** Once a frame: the levels it dances to, low, middle and high, 0 to 1. */
  update(dt) {
    let heard = [0, 0, 0];
    if (this.ready && this.playing && !document.hidden) this.schedule();
    if (this.ready && this.source) {
      this.ears.getByteFrequencyData(this.bins);
      const perBin = this.context.sampleRate / this.ears.fftSize;
      heard = [[30, 160], [250, 2000], [4000, 11000]].map(([from, to]) => {
        const a = Math.max(1, Math.round(from / perBin)), b = Math.min(this.bins.length - 1, Math.round(to / perBin));
        let sum = 0;
        for (let i = a; i <= b; i += 1) sum += this.bins[i];
        return sum / ((b - a + 1) * 255);
      });
    }
    // Against the loudest lately, so that a quiet room and a loud one both move it.
    this.levels = this.levels.map((level, i) => {
      this.most[i] = Math.max(0.12, heard[i], this.most[i] * Math.exp(-dt / 6));
      const to = clamp((heard[i] / this.most[i] - 0.35) / 0.65, 0, 1) * (heard[i] > 0.05 ? 1 : 0);
      return level + (to - level) * (1 - Math.exp(-dt / (to > level ? 0.03 : 0.16)));
    });
    return this.levels;
  }

  /** Quiet, as the session ends. */
  stop() {
    this.setMusic(false);
    this.stopMicrophone();
    this.levels = [0, 0, 0];
  }
}
