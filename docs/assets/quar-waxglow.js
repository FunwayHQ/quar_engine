/**
 * Waxglow, drawn: a glass column with a dome on a turned brass foot, the wax
 * glowing in it, its light on the table, the dusk round it; and its music,
 * made as it plays. The rules are in quar-waxglow-wax.js. The page hands
 * over Three.js.
 */
import { LAMP, MOST_BLOBS, COLOURS, insideAt } from './quar-waxglow-wax.js?v=4985d6b158';

export * from './quar-waxglow-wax.js?v=4985d6b158';

export const VIEW_DISTANCE = 1.0;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const linear = (c) => c.map((v) => v ** 2.2);

// The eye comes from Three.js's own cameraPosition, so that a headset's two eyes each see it from their own place.
const PLAIN = /* glsl */ `varying vec3 vLocal; varying vec3 vN; varying vec3 vV; varying vec3 vEye;
  void main() { vLocal = position; vEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz; vec4 at = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-at.xyz); gl_Position = projectionMatrix * at; }`;

/**
 * The liquid and the wax in it, worked out for each pixel of the glass: the
 * line of sight bends as it enters, then steps through the lamp until it
 * meets wax: balls and a pool melted together where they come close.
 */
const WAX_FRAGMENT = /* glsl */ `
  precision highp float;
  varying vec3 vLocal; varying vec3 vN; varying vec3 vEye;
  uniform vec4 uBlobs[${MOST_BLOBS}]; uniform vec2 uMore[${MOST_BLOBS}]; uniform int uCount;
  uniform float uPool; uniform float uCoil; uniform float uTime; uniform vec3 uWax; uniform vec3 uLiquid; uniform vec4 uTouch; uniform mat3 uTurn; uniform float uSteps;
  const float R = ${LAMP.radius.toFixed(4)}; const float FLOOR = ${LAMP.floor.toFixed(4)}; const float DOME = ${LAMP.dome.toFixed(4)}; const float TOP = ${LAMP.top.toFixed(4)};
  float join(float a, float b, float k) { float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
  float wax(vec3 p) {
    float d = p.y - uPool - 0.0012 * sin(p.x * 70.0 + uTime * 0.7) * cos(p.z * 64.0 - uTime * 0.5) * uCoil;
    for (int i = 0; i < ${MOST_BLOBS}; i++) {
      if (i >= uCount) break;
      vec4 b = uBlobs[i];
      vec3 q = p - b.xyz; q.y /= uMore[i].x; q.xz *= sqrt(uMore[i].x);
      float wave = 0.05 * b.w * sin(q.y * 95.0 + uTime * 0.8 + float(i)) ;
      d = join(d, (length(q) - b.w - wave) * 0.82, 0.021);
    }
    return d;
  }
  bool inside(vec3 p) {
    if (p.y < FLOOR) return false;
    float r2 = dot(p.xz, p.xz);
    return p.y < DOME ? r2 < R * R : r2 + (p.y - DOME) * (p.y - DOME) < R * R;
  }
  /** How far a line runs inside the glass before it leaves it: worked out, not stepped, which left rings in the liquid. */
  float through(vec3 o, vec3 w) {
    float a = max(dot(w.xz, w.xz), 1e-6);
    float b = dot(o.xz, w.xz);
    float t = (-b + sqrt(max(b * b - a * (dot(o.xz, o.xz) - R * R), 0.0))) / a;
    if (o.y + w.y * t > DOME) {
      vec3 c = o - vec3(0.0, DOME, 0.0);
      float h = dot(c, w);
      t = -h + sqrt(max(h * h - dot(c, c) + R * R, 0.0));
    }
    if (w.y < 0.0) t = min(t, (FLOOR - o.y) / w.y);
    return max(t, 0.0);
  }
  void main() {
    vec3 n = normalize(vLocal.y > DOME ? vLocal - vec3(0.0, DOME, 0.0) : vec3(vLocal.x, 0.0, vLocal.z));
    vec3 e = normalize(vLocal - vEye);
    float facing = clamp(-dot(n, e), 0.0, 1.0);
    // A little less than the liquid really bends it, so that the wax is not all swept to the edges.
    vec3 way = refract(e, n, 0.80);
    vec3 p = vLocal + way * 0.0006;
    float gone = 0.0; bool met = false; float d = 0.0;
    float near = 1.0;
    for (int i = 0; i < 44; i++) {
      if (float(i) >= uSteps) break;
      d = wax(p);
      if (d < 0.0005) { met = true; break; }
      near = min(near, d);
      float s = clamp(d, uSteps < 40.0 ? 0.0024 : 0.0012, 0.016);
      p += way * s; gone += s;
      if (!inside(p)) break;
    }
    if (!met) gone = through(vLocal, way);
    float glow = gone * exp(-(vLocal.y + way.y * gone * 0.5 - FLOOR) * 7.0);
    float warm = 0.25 + 0.75 * uCoil;
    // The liquid: lit by the bulb in the foot, brightest at the bottom, a halo near the wax.
    vec3 colour = uLiquid * (0.16 + 11.0 * glow * uCoil) + uWax * 0.24 * uCoil * exp(-near * 170.0);
    float alpha = clamp(0.40 + gone * 5.0, 0.0, 0.9);
    if (met) {
      vec2 h = vec2(0.0011, -0.0011);
      vec3 m = normalize(h.xyy * wax(p + h.xyy) + h.yyx * wax(p + h.yyx) + h.yxy * wax(p + h.yxy) + h.xxx * wax(p + h.xxx));
      float up = clamp((p.y - FLOOR) / (TOP - FLOOR), 0.0, 1.0);
      float under = 0.5 - 0.5 * m.y;
      float rim = pow(1.0 - clamp(-dot(m, way), 0.0, 1.0), 2.0);
      float light = mix(1.25, 0.42, sqrt(up)) * (0.50 + 0.62 * under) + 0.34 * rim;
      vec3 seen = uWax * (0.13 + light * uCoil * 1.05);
      // Where it glows hardest it goes towards white, as anything bright does.
      seen += vec3(1.0, 0.86, 0.66) * 0.34 * uCoil * pow(clamp(under * (1.0 - up * 0.9), 0.0, 1.0), 2.5);
      if (uTouch.w > 0.0) seen += uWax * 0.7 * uTouch.w * exp(-dot(p - uTouch.xyz, p - uTouch.xyz) / 0.0016);
      vec3 r = reflect(way, m);
      seen += 0.10 * pow(max(dot(r, normalize(vec3(-0.4, 0.8, 0.5))), 0.0), 18.0);
      float haze = exp(-gone * 7.0);
      colour = mix(colour + uLiquid * 0.2 * warm, seen, 0.35 + 0.65 * haze);
      alpha = 1.0;
    }
    if (uTouch.w > 0.0) { float f = exp(-dot(vLocal - uTouch.xyz, vLocal - uTouch.xyz) / 0.0005); colour += uWax * 0.35 * f * uTouch.w; }
    // The glass: bright at its edges, two long windows in it.
    float edge = pow(1.0 - facing, 3.0);
    vec3 v = uTurn * n;
    float window = smoothstep(0.978, 0.997, dot(normalize(vec3(v.x, 0.0, v.z)), normalize(vec3(-0.62, 0.0, 0.78)))) * smoothstep(FLOOR, FLOOR + 0.03, vLocal.y) * smoothstep(TOP - 0.012, DOME - 0.01, vLocal.y);
    colour += vec3(0.85, 0.9, 1.0) * (edge * 0.22 + window * 0.09);
    alpha = clamp(alpha + edge * 0.3 + window * 0.05, 0.0, 1.0);
    gl_FragColor = vec4(colour, alpha);
    #include <colorspace_fragment>
    gl_FragColor.rgb = min(gl_FragColor.rgb, vec3(1.0)) * alpha;
  }`;

/** The bulb's light on the table, added to the camera's picture. */
const POOL_FRAGMENT = /* glsl */ `
  precision highp float; varying vec3 vLocal; uniform vec3 uTint; uniform float uLevel;
  void main() {
    float d = length(vLocal.xz);
    float f = exp(-pow(max(d - 0.05, 0.0) / 0.15, 1.15)) * smoothstep(0.62, 0.3, d);
    gl_FragColor = vec4(uTint * f * uLevel, 0.0);
  }`;
const SHADE_FRAGMENT = /* glsl */ `
  precision highp float; varying vec3 vLocal;
  void main() { float d = length(vLocal.xz); gl_FragColor = vec4(0.0, 0.0, 0.0, 0.5 * smoothstep(0.115, 0.055, d)); }`;
const VEIL_VERTEX = /* glsl */ `varying vec2 vAt; void main() { vAt = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
/** Dusk: the camera's picture darkened, less round the lamp. */
const VEIL_FRAGMENT = /* glsl */ `
  precision highp float; varying vec2 vAt; uniform float uDusk; uniform vec2 uShape; uniform vec4 uLamp; uniform vec3 uTint;
  void main() {
    vec2 d = (vAt * uShape - uLamp.xy) * vec2(1.0, 0.8);
    float lift = uLamp.w * exp(-dot(d, d) / max(uLamp.z * uLamp.z, 1e-6));
    float a = clamp(uDusk * 0.80 * mix(1.0, 1.18, smoothstep(0.5, 1.4, length(vAt))) * (1.0 - 0.62 * lift), 0.0, 0.94);
    gl_FragColor = vec4(vec3(0.014, 0.012, 0.045) * a + uTint * 0.085 * lift * uDusk, a);
  }`;

function overPicture(THREE, extra) {
  return { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor, ...extra };
}

/** Where it will stand. */
export function lampMark(THREE, { dashed = false } = {}) {
  const group = new THREE.Group();
  const material = new THREE.MeshBasicMaterial({ color: 0xb8a4ff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });
  const parts = dashed ? 12 : 1;
  for (let i = 0; i < parts; i += 1) {
    const a = (i / parts) * Math.PI * 2;
    group.add(new THREE.Mesh(new THREE.RingGeometry(LAMP.foot, LAMP.foot + 0.005, dashed ? 6 : 72, 1, a, (Math.PI * 2 * (dashed ? 0.6 : 1)) / parts).rotateX(-Math.PI / 2), material));
  }
  return group;
}

export class WaxLamp {
  constructor(THREE, { detail = 'full', colour = COLOURS[0].id } = {}) {
    this.THREE = THREE;
    this.root = new THREE.Group();
    this.root.visible = false;
    /** The dusk, which goes with the view and not with the lamp. */
    this.world = new THREE.Group();
    this.time = 0;
    this.dusk = 0;
    this.eye = new THREE.Vector3();
    this.flat = new THREE.Vector3();
    this.makeFoot();
    this.makeGlass();
    this.makeLight();
    this.setColour(colour, true);
    this.setDetail(detail);
  }

  makeFoot() {
    const { THREE } = this;
    const brass = new THREE.MeshPhysicalMaterial({ color: 0xc9973f, metalness: 1, roughness: 0.27, clearcoat: 0.4, clearcoatRoughness: 0.2 });
    const turned = [[0, 0], [0.064, 0], [0.066, 0.002], [0.066, 0.007], [0.0635, 0.0095], [0.0605, 0.011], [0.0585, 0.016], [0.0565, 0.026], [0.0535, 0.036], [0.0485, 0.046], [0.0455, 0.054], [0.0445, 0.060], [0.0465, 0.064], [0.0485, 0.066], [0.0485, 0.069], [0.0465, 0.071], [0.0475, 0.076], [0.0525, 0.082], [0.0562, 0.086], [0.0567, 0.090], [0.0567, 0.099], [0.0555, 0.1008], [0.0533, 0.1008], [0.0533, 0.094], [0, 0.094]];
    const foot = new THREE.Mesh(new THREE.LatheGeometry(turned.map(([r, y]) => new THREE.Vector2(r, y)), 96), brass);
    const knob = new THREE.Mesh(new THREE.LatheGeometry([[0.0165, 0.3632], [0.0172, 0.3665], [0.0145, 0.3695], [0.008, 0.3715], [0.0052, 0.3745], [0.0048, 0.378], [0.0075, 0.3815], [0.0098, 0.387], [0.0085, 0.393], [0.0045, 0.397], [0, 0.398]].map(([r, y]) => new THREE.Vector2(r, y)), 48), brass);
    for (const mesh of [foot, knob]) {
      mesh.renderOrder = 2;
      this.root.add(mesh);
    }
    this.brass = brass;
  }

  makeGlass() {
    const { THREE } = this;
    const points = [];
    const from = LAMP.floor + 0.0005;
    for (let i = 0; i <= 8; i += 1) points.push(new THREE.Vector2(LAMP.radius, from + ((LAMP.dome - from) * i) / 8));
    for (let i = 1; i <= 24; i += 1) {
      const a = (i / 24) * (Math.PI / 2);
      points.push(new THREE.Vector2(Math.max(0, Math.cos(a) * LAMP.radius), LAMP.dome + Math.sin(a) * LAMP.radius));
    }
    this.uniforms = {
      uBlobs: { value: Array.from({ length: MOST_BLOBS }, () => new THREE.Vector4()) }, uMore: { value: Array.from({ length: MOST_BLOBS }, () => new THREE.Vector2(1, 0)) },
      uCount: { value: 0 }, uPool: { value: LAMP.floor }, uCoil: { value: 0 }, uTime: { value: 0 }, uSteps: { value: 44 }, uWax: { value: new THREE.Vector3() }, uLiquid: { value: new THREE.Vector3() },
      uTouch: { value: new THREE.Vector4() }, uTurn: { value: new THREE.Matrix3() },
    };
    this.glass = new THREE.Mesh(new THREE.LatheGeometry(points, 72), new THREE.ShaderMaterial(overPicture(THREE, { vertexShader: PLAIN, fragmentShader: WAX_FRAGMENT, uniforms: this.uniforms })));
    this.glass.renderOrder = 3;
    this.glass.name = 'wax';
    this.root.add(this.glass);
  }

  makeLight() {
    const { THREE } = this;
    this.sun = new THREE.DirectionalLight(0xfff2e0, 1.5);
    this.sun.position.set(0.5, 1, 0.7);
    this.bulb = new THREE.PointLight(0xffffff, 0, 0.5, 2);
    this.bulb.position.set(0, 0.2, 0.13);
    const disc = (r) => new THREE.PlaneGeometry(r * 2, r * 2).rotateX(-Math.PI / 2);
    const shade = new THREE.Mesh(disc(0.12), new THREE.ShaderMaterial({ vertexShader: PLAIN, fragmentShader: SHADE_FRAGMENT, transparent: true, depthWrite: false }));
    shade.position.y = 0.0006;
    shade.renderOrder = 0;
    this.lit = { uTint: { value: new THREE.Vector3() }, uLevel: { value: 0 } };
    const light = new THREE.Mesh(disc(0.62), new THREE.ShaderMaterial({
      vertexShader: PLAIN, fragmentShader: POOL_FRAGMENT, uniforms: this.lit, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    }));
    light.position.y = 0.001;
    light.renderOrder = 1;
    this.root.add(this.sun, this.sun.target, this.bulb, shade, light);
    this.veiled = { uDusk: { value: 0 }, uShape: { value: new THREE.Vector2(1, 1) }, uLamp: { value: new THREE.Vector4(0, 0, 0.5, 0) }, uTint: { value: new THREE.Vector3() } };
    const triangle = new THREE.BufferGeometry();
    triangle.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.veil = new THREE.Mesh(triangle, new THREE.ShaderMaterial(overPicture(THREE, { vertexShader: VEIL_VERTEX, fragmentShader: VEIL_FRAGMENT, uniforms: this.veiled, depthTest: false })));
    this.veil.frustumCulled = false;
    this.veil.renderOrder = -1000;
    this.veil.visible = false;
    this.world.add(this.veil);
  }

  setColour(id, atOnce = false) {
    this.colour = COLOURS.find((one) => one.id === id) || COLOURS[0];
    this.wanted = { wax: linear(this.colour.wax), liquid: linear(this.colour.liquid) };
    if (atOnce) {
      this.uniforms.uWax.value.set(...this.wanted.wax);
      this.uniforms.uLiquid.value.set(...this.wanted.liquid);
    }
  }

  /** Lighter: fewer, longer steps through the wax for each pixel (no more programs). */
  setDetail(detail) {
    this.detail = detail;
    this.uniforms.uSteps.value = detail === 'lite' ? 26 : 44;
  }

  toWorld(local) { return this.root.localToWorld(new this.THREE.Vector3(...local)); }

  /** Where a line of sight (arrays, in the world) meets the glass, in the lamp's axes, or null. */
  glassAlong(origin, direction, margin = 0.012) {
    const { THREE } = this;
    this.root.updateMatrixWorld(true);
    const back = this.root.matrixWorld.clone().invert();
    const o = new THREE.Vector3(...origin).applyMatrix4(back);
    const d = new THREE.Vector3(...direction).transformDirection(back);
    const r = LAMP.radius + margin;
    const a = d.x * d.x + d.z * d.z;
    const b = o.x * d.x + o.z * d.z;
    const under = b * b - a * (o.x * o.x + o.z * o.z - r * r);
    if (a > 1e-7 && under >= 0) {
      const t = (-b - Math.sqrt(under)) / a;
      const y = o.y + d.y * t;
      if (t > 0 && y > LAMP.floor - margin && y < LAMP.top + margin) return this.onGlass(o.x + d.x * t, y, o.z + d.z * t);
    }
    // Down through the dome.
    if (d.y < 0 && o.y > LAMP.top) {
      const t = (LAMP.top - 0.01 - o.y) / d.y;
      const x = o.x + d.x * t, z = o.z + d.z * t;
      if (Math.hypot(x, z) < r) return this.onGlass(x, LAMP.top - 0.01, z);
    }
    return null;
  }

  onGlass(x, y, z) {
    const h = clamp(y, LAMP.floor, LAMP.top);
    const out = Math.hypot(x, z) || 1;
    const k = Math.min(1, insideAt(h) / out);
    return [x * k, h, z * k];
  }

  update(dt, { camera, wax, stage, dusk = false }) {
    const { THREE, uniforms: u } = this;
    this.time += dt;
    this.root.updateMatrixWorld(true);
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    this.root.worldToLocal(this.eye);
    const flat = this.flat.set(this.eye.x, 0, this.eye.z);
    if (flat.lengthSq() < 1e-8) flat.set(0, 0, 1);
    flat.normalize();
    // The windows in the glass stay where they are seen as the person walks round.
    u.uTurn.value.set(flat.z, 0, -flat.x, 0, 1, 0, flat.x, 0, flat.z);
    const ease = 1 - Math.exp(-dt / 0.5);
    for (const [name, to] of [['uWax', this.wanted.wax], ['uLiquid', this.wanted.liquid]]) {
      const v = u[name].value;
      v.set(v.x + (to[0] - v.x) * ease, v.y + (to[1] - v.y) * ease, v.z + (to[2] - v.z) * ease);
    }
    const blobs = wax.blobs.slice(0, MOST_BLOBS);
    blobs.forEach((blob, i) => {
      u.uBlobs.value[i].set(blob.x, blob.y, blob.z, blob.r);
      u.uMore.value[i].set(blob.stretch, blob.warmth);
    });
    u.uCount.value = blobs.length;
    u.uPool.value = LAMP.floor + wax.poolHeight;
    const lit = clamp(wax.coil * 1.35, 0, 1);
    u.uCoil.value = lit;
    u.uTime.value = this.time;
    const hold = u.uTouch.value.w + ((wax.touch ? 1 : 0) - u.uTouch.value.w) * (1 - Math.exp(-dt / 0.25));
    if (wax.touch) u.uTouch.value.set(...wax.touch, hold);
    else u.uTouch.value.w = hold < 0.01 ? 0 : hold;

    this.dusk += ((dusk ? 1 : 0) - this.dusk) * (1 - Math.exp(-dt / 0.8));
    if (Math.abs(this.dusk - (dusk ? 1 : 0)) < 0.002) this.dusk = dusk ? 1 : 0;
    const tint = u.uWax.value;
    this.lit.uTint.value.set(tint.x * 0.8 + u.uLiquid.value.x * 0.5, tint.y * 0.8 + u.uLiquid.value.y * 0.5, tint.z * 0.8 + u.uLiquid.value.z * 0.5);
    this.lit.uLevel.value = lit * (0.20 + 0.42 * this.dusk);
    this.bulb.color.setRGB(tint.x, tint.y, tint.z);
    this.bulb.intensity = lit * 0.05 * (0.6 + this.dusk) * this.root.scale.x ** 2;
    this.sun.intensity = 1.5 * (1 - 0.82 * this.dusk);
    this.brass.envMapIntensity = 1;
    this.veil.visible = this.dusk > 0;
    if (this.veil.visible) {
      const w = Math.max(1, stage?.clientWidth || 1), h = Math.max(1, stage?.clientHeight || 1), short = Math.min(w, h);
      this.veiled.uDusk.value = this.dusk;
      this.veiled.uShape.value.set(w / short, h / short);
      this.veiled.uTint.value.copy(tint);
      const at = new THREE.Vector3(0, 0.2, 0).applyMatrix4(this.root.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      const depth = -at.z;
      at.applyMatrix4(camera.projectionMatrix);
      const size = depth > 0.05 ? ((0.34 * this.root.scale.x * camera.projectionMatrix.elements[5]) / depth) * (h / short) : 0;
      this.veiled.uLamp.value.set((at.x * w) / short, (at.y * h) / short, Math.max(0.001, size), depth > 0.05 ? lit : 0);
    }
  }

  /** Every part made, compiled and drawn once ahead of the camera. */
  warmUp(renderer, scene, camera, wax) {
    const { root } = this;
    const kept = { visible: root.visible, position: root.position.clone(), rotation: root.quaternion.clone(), scale: root.scale.clone(), dusk: this.dusk };
    try {
      camera.updateMatrixWorld();
      root.position.set(0, -0.2, -1).applyMatrix4(camera.matrixWorld);
      root.quaternion.identity();
      root.scale.setScalar(1);
      root.visible = true;
      this.dusk = 1;
      this.update(0, { camera, wax, stage: renderer.domElement, dusk: true });
      renderer.compile(scene, camera);
      renderer.render(scene, camera);
      renderer.clear();
    } finally {
      this.dusk = kept.dusk;
      this.veil.visible = false;
      root.visible = kept.visible;
      root.position.copy(kept.position);
      root.quaternion.copy(kept.rotation);
      root.scale.copy(kept.scale);
    }
  }

  state() {
    return { shown: this.root.visible, detail: this.detail, colour: this.colour.id, dusk: this.dusk, blobs: this.uniforms.uCount.value, lit: this.uniforms.uCoil.value, pool: this.uniforms.uPool.value };
  }
}

/** The lamp, for the start screen. */
export function drawLamp(canvas, id = COLOURS[0].id) {
  const g = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  const { wax, liquid } = COLOURS.find((one) => one.id === id);
  const css = (c, k = 1, a = 1) => `rgba(${c.map((v) => Math.round(clamp(v * k, 0, 1) * 255)).join(', ')}, ${a})`;
  const s = (h * 0.92) / LAMP.height, x = w / 2, y = (v) => h * 0.97 - v * s;
  g.clearRect(0, 0, w, h);
  const halo = g.createRadialGradient(x, y(0.2), 0, x, y(0.2), Math.min(w, h) * 0.5);
  halo.addColorStop(0, css(wax, 1, 0.42));
  halo.addColorStop(1, css(wax, 1, 0));
  g.fillStyle = halo;
  g.fillRect(0, 0, w, h);
  g.save();
  g.beginPath();
  g.moveTo(x - LAMP.radius * s, y(0.09));
  g.lineTo(x - LAMP.radius * s, y(LAMP.dome));
  g.arc(x, y(LAMP.dome), LAMP.radius * s, Math.PI, 0);
  g.lineTo(x + LAMP.radius * s, y(0.09));
  g.closePath();
  const tone = g.createLinearGradient(0, y(LAMP.floor), 0, y(LAMP.top));
  tone.addColorStop(0, css(liquid, 1.9));
  tone.addColorStop(1, css(liquid, 0.8));
  g.fillStyle = tone;
  g.fill();
  g.clip();
  const ball = (bx, by, r, tall = 1.15) => {
    const shade = g.createRadialGradient(x + bx * s, y(by - r * 0.5), 0, x + bx * s, y(by), r * s * 1.4);
    shade.addColorStop(0, css(wax.map((v) => v * 0.75 + 0.3)));
    shade.addColorStop(1, css(wax, 0.72));
    g.fillStyle = shade;
    g.beginPath();
    g.ellipse(x + bx * s, y(by), r * s, r * s * tall, 0, 0, Math.PI * 2);
    g.fill();
  };
  ball(0, 0.095, 0.054, 0.6);
  ball(0.004, 0.137, 0.017, 1.5);
  ball(-0.014, 0.196, 0.022);
  ball(0.02, 0.236, 0.013);
  ball(0.006, 0.303, 0.026, 0.95);
  g.restore();
  g.fillStyle = 'rgba(255, 255, 255, 0.22)';
  g.fillRect(x - LAMP.radius * s * 0.72, y(0.31), LAMP.radius * s * 0.14, 0.2 * s);
  const brass = g.createLinearGradient(x - 0.066 * s, 0, x + 0.066 * s, 0);
  for (const [at, c] of [[0, '#6b4716'], [0.25, '#f3cf7f'], [0.5, '#b98232'], [0.78, '#e6b962'], [1, '#5d3c10']]) brass.addColorStop(at, c);
  g.fillStyle = brass;
  g.beginPath();
  const side = [[0.066, 0], [0.066, 0.008], [0.058, 0.016], [0.053, 0.036], [0.0445, 0.06], [0.0485, 0.067], [0.047, 0.076], [0.0567, 0.088], [0.0567, 0.1]];
  g.moveTo(x, y(0));
  for (const [r, v] of side) g.lineTo(x + r * s, y(v));
  for (const [r, v] of [...side].reverse()) g.lineTo(x - r * s, y(v));
  g.closePath();
  g.fill();
  g.beginPath();
  g.ellipse(x, y(0.369), 0.016 * s, 0.005 * s, 0, 0, Math.PI * 2);
  g.ellipse(x, y(0.387), 0.0095 * s, 0.0105 * s, 0, 0, Math.PI * 2);
  g.fill();
}

/** Two octaves and a half of a scale with no wrong notes in it, low to high. */
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28].map((n) => 196 * 2 ** (n / 12));
const CHORDS = [[98, 146.83, 246.94], [82.41, 123.47, 196], [65.41, 130.81, 196], [73.42, 146.83, 220]];

/**
 * Slow music that follows the wax, made as it plays (Web Audio): a soft
 * chord that changes now and then, a voice for each of the highest blobs,
 * its note by how high it is, and a bell as one rises, melts into another
 * or reaches the top. Begun from a tap (`wake`).
 */
export class WaxMusic {
  constructor() {
    this.on = true;
    this.context = null;
    this.voices = [];
    this.pad = null;
    this.chord = 0;
    this.nextChord = 0;
  }

  wake() {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    if (!this.context) {
      const ctx = new Context();
      this.context = ctx;
      this.out = ctx.createGain();
      this.out.gain.value = 0;
      const soft = ctx.createBiquadFilter();
      soft.type = 'lowpass';
      soft.frequency.value = 2600;
      // An echo, for room.
      const echo = ctx.createDelay(1);
      echo.delayTime.value = 0.43;
      const back = ctx.createGain();
      back.gain.value = 0.42;
      const squeeze = ctx.createDynamicsCompressor();
      squeeze.threshold.value = -18;
      this.out.connect(soft);
      soft.connect(squeeze);
      soft.connect(echo);
      echo.connect(back).connect(echo);
      back.connect(squeeze);
      squeeze.connect(ctx.destination);
      const voice = (type) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        gain.gain.value = 0;
        osc.connect(gain).connect(this.out);
        osc.start();
        return { osc, gain };
      };
      this.pad = CHORDS[0].map(() => voice('triangle'));
      this.voices = Array.from({ length: 4 }, () => voice('sine'));
    }
    if (this.context.state === 'suspended') this.context.resume();
  }

  get ready() { return Boolean(this.on && this.context && this.context.state === 'running'); }
  setOn(on) { this.on = Boolean(on); }

  bell(frequency, level) {
    if (!this.ready) return;
    const ctx = this.context;
    const now = ctx.currentTime;
    for (const [times, share, length] of [[1, 1, 2.6], [2.01, 0.3, 1.4], [3.9, 0.1, 0.6]]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = frequency * times;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(level * share, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + length);
      osc.connect(gain).connect(this.out);
      osc.start(now);
      osc.stop(now + length + 0.05);
    }
  }

  noteAt(y) { return SCALE[clamp(Math.round(((y - LAMP.floor) / (LAMP.top - LAMP.floor)) * (SCALE.length - 1)), 0, SCALE.length - 1)]; }

  hear(events, wax) {
    for (const event of events) {
      const blob = wax.blobs.find((one) => one.id === event.id);
      if (event.type === 'home') this.bell(98, 0.10);
      else if (blob) this.bell(this.noteAt(blob.y) * (event.type === 'top' ? 2 : 1), event.type === 'rise' ? 0.10 : 0.07);
    }
  }

  update(dt, { wax = null, playing = false }) {
    if (!this.context) return;
    const now = this.context.currentTime;
    const lit = playing && this.on && wax ? clamp(wax.coil * 1.6, 0, 1) : 0;
    this.out.gain.setTargetAtTime(lit * 0.75, now, lit ? 1.2 : 0.35);
    if (!wax || !lit) return;
    this.nextChord -= dt;
    if (this.nextChord <= 0) {
      this.nextChord = 13;
      CHORDS[this.chord % CHORDS.length].forEach((f, i) => {
        this.pad[i].osc.frequency.setTargetAtTime(f, now, 0.9);
        this.pad[i].gain.gain.setTargetAtTime(0.055, now, 2);
      });
      this.chord += 1;
    }
    const high = wax.blobs.filter((blob) => !blob.growing).sort((a, b) => b.y - a.y);
    this.voices.forEach((voice, i) => {
      const blob = high[i];
      voice.gain.gain.setTargetAtTime(blob ? clamp(Math.abs(blob.vy) * 1.5, 0.008, 0.04) : 0, now, 0.8);
      if (blob) voice.osc.frequency.setTargetAtTime(this.noteAt(blob.y), now, 0.35);
    });
  }
}
