/**
 * Slowpour, drawn: glasses, bottles, what stands in them and runs between
 * them, puddles on the table, ice and foam; and its sounds, made as they
 * play. The rules are in quar-slowpour-lab.js. The page hands over Three.js.
 */
import {
  LIQUIDS, GLASS, BOTTLE, GLASS_HOLDS, PARCEL, ICE_SIDE, SPREAD, MOST_DROPS, radiusAt, seeded,
} from './quar-slowpour-lab.js?v=34cb26f575';

export * from './quar-slowpour-lab.js?v=34cb26f575';

/** Guessed sizes: as large as it would look from here. */
export const VIEW_DISTANCE = 0.9;
const KINDS = LIQUIDS.length;
const ROWS = 128;
const RINGS = 120;
const SIDES = 10;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const css = ([r, g, b], a = 1) => `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${a})`;

/** A mixture's colour, and how much is seen through it: strong colours tell sooner than pale ones. */
export function colourOf(mix, at, out) {
  let r = 0, g = 0, b = 0, clear = 0, sum = 0;
  for (let k = 0; k < KINDS; k += 1) {
    const { colour, clear: c } = LIQUIDS[k];
    const w = mix[at + k] * (1.25 - c);
    r += colour[0] * w;
    g += colour[1] * w;
    b += colour[2] * w;
    clear += c * mix[at + k];
    sum += w;
  }
  const n = sum || 1;
  out[0] = r / n;
  out[1] = g / n;
  out[2] = b / n;
  out[3] = clear;
  return out;
}

const VERTEX = /* glsl */ `
  varying vec3 vLocal; varying vec3 vNormalL; varying vec3 vEyeL;
  uniform vec3 uEye;
  void main() {
    vLocal = position; vNormalL = normal; vEyeL = uEye - position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

/** What stands in a vessel: cut off at its level, coloured by height, its top seen through the cut. */
const LIQUID = /* glsl */ `
  precision highp float;
  varying vec3 vLocal; varying vec3 vNormalL; varying vec3 vEyeL;
  uniform sampler2D uRows; uniform vec3 uUp; uniform float uLow; uniform float uLevel; uniform float uFoam;
  uniform float uFizz; uniform float uTime; uniform float uRadius; uniform float uTall; uniform vec3 uSun;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  vec4 rowAt(float d) { return texture2D(uRows, vec2(0.5, clamp((d - uLow) / max(uLevel - uLow, 1e-5), 0.004, 0.996))); }
  void main() {
    float d = dot(vLocal, uUp);
    float top = uLevel + uFoam;
    if (d > top) discard;
    vec3 e = normalize(vEyeL);
    vec3 n = normalize(vNormalL);
    vec3 colour; float alpha;
    bool foam = uFoam > 0.0002;
    #ifdef SURFACE
      // Looking in over the level: the surface itself, where the line of sight crosses it.
      float across = dot(e, uUp);
      if (across <= 0.0) discard;
      vec3 at = vLocal + e * ((top - d) / across);
      // Only where that is inside the vessel: elsewhere it is seen through the side.
      if (length(at.xz) > uRadius || at.y < 0.0 || at.y > uTall) discard;
      vec4 row = rowAt(uLevel - 0.0005);
      float rim = smoothstep(0.80, 1.0, length(at.xz) / uRadius);
      vec3 h = normalize(uSun + e);
      float glint = pow(max(dot(uUp, h), 0.0), 180.0);
      float fres = 0.03 + 0.97 * pow(1.0 - clamp(across, 0.0, 1.0), 5.0);
      colour = row.rgb * (0.86 - 0.22 * rim) + vec3(0.8, 0.84, 0.9) * fres * 0.6 + glint * 0.8;
      alpha = mix(0.95, 0.5, row.a) + fres * 0.4;
      if (foam) {
        vec2 c = at.xz * 420.0;
        float b = hash(floor(c)) * 0.16 + 0.10 * smoothstep(0.25, 0.5, length(fract(c) - 0.5));
        colour = mix(vec3(0.97), row.rgb, 0.12) - b; alpha = 0.95;
      }
    #else
      // Through the side: the liquid is a lens, darker towards its outline and lit from behind.
      float facing = clamp(dot(n, e), 0.0, 1.0);
      vec4 row = rowAt(d);
      float deep = 0.35 + 0.65 * facing;
      // The light comes in on one side and is gathered on the other.
      float back = smoothstep(-0.2, 0.9, -dot(n, uSun)) + 0.35 * smoothstep(0.1, 1.0, dot(n, uSun));
      colour = row.rgb * (0.50 + 0.52 * facing) + row.rgb * back * 0.6;
      alpha = 1.0 - pow(clamp(row.a, 0.02, 0.98), 0.35 + 1.5 * deep);
      alpha = max(alpha, 0.78 * (1.0 - facing));
      // A bright line where the surface meets the glass.
      colour += vec3(0.55) * smoothstep(0.0011, 0.0, abs(d - uLevel)) * (foam ? 0.0 : 1.0);
      if (uFizz > 0.01) {
        // Bubbles in threads up the glass, larger as they rise.
        float a = atan(vLocal.z, vLocal.x);
        vec2 q = vec2(a * 6.0, (vLocal.y - uTime * 0.055) * 150.0);
        q.y += hash(vec2(floor(q.x), 3.0)) * 40.0;
        vec2 cell = floor(q); vec2 f = fract(q) - 0.5;
        float on = step(1.0 - 0.34 * uFizz, hash(cell));
        f += (vec2(hash(cell + 7.0), hash(cell + 13.0)) - 0.5) * 0.5;
        float size = 0.07 + 0.12 * clamp((d - uLow) / max(uLevel - uLow, 0.01), 0.0, 1.0);
        float bubble = on * smoothstep(size, size * 0.55, length(f)) * facing;
        colour = mix(colour, vec3(1.0), bubble * 0.75); alpha = mix(alpha, 0.9, bubble * 0.7);
      }
      if (d > uLevel) {
        vec2 c = vec2(atan(vLocal.z, vLocal.x) * 11.0, vLocal.y * 420.0);
        colour = mix(vec3(0.97), row.rgb, 0.10) * (0.72 + 0.3 * facing) - 0.10 * hash(floor(c)); alpha = 0.95;
      }
      vec3 h = normalize(uSun + e);
      colour += pow(max(dot(n, h), 0.0), 60.0) * 0.35;
    #endif
    alpha = clamp(alpha, 0.0, 1.0);
    gl_FragColor = vec4(colour, alpha);
    #include <colorspace_fragment>
    // For the screen first, then by its alpha: the other way round washes the colours out.
    gl_FragColor.rgb = min(gl_FragColor.rgb, vec3(1.0)) * alpha;
  }`;

const STREAM_VERTEX = /* glsl */ `
  attribute vec4 tint; varying vec4 vTint; varying vec3 vN; varying vec3 vV;
  void main() {
    vTint = tint;
    #ifdef USE_INSTANCING
      vec4 at = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      vN = normalize(normalMatrix * mat3(instanceMatrix) * normal);
    #else
      vec4 at = modelViewMatrix * vec4(position, 1.0);
      vN = normalize(normalMatrix * normal);
    #endif
    vV = normalize(-at.xyz);
    gl_Position = projectionMatrix * at;
  }`;
const STREAM_FRAGMENT = /* glsl */ `
  precision highp float;
  varying vec4 vTint; varying vec3 vN; varying vec3 vV;
  void main() {
    vec3 n = normalize(vN); float f = clamp(dot(n, vV), 0.0, 1.0);
    float glint = pow(max(dot(n, normalize(vec3(0.35, 0.8, 0.5) + vV)), 0.0), 50.0);
    vec3 colour = vTint.rgb * (0.62 + 0.45 * f) + 0.7 * glint + 0.16 * pow(1.0 - f, 3.0);
    float alpha = clamp(mix(0.96, 0.5, vTint.a) + 0.4 * (1.0 - f) + glint, 0.0, 1.0);
    gl_FragColor = vec4(colour, alpha);
    #include <colorspace_fragment>
    // For the screen first, then by its alpha: the other way round washes the colours out.
    gl_FragColor.rgb = min(gl_FragColor.rgb, vec3(1.0)) * alpha;
  }`;

const SPILL_VERTEX = /* glsl */ `
  varying vec2 vUv; varying vec3 vView;
  uniform vec3 uEye;
  void main() { vUv = uv; vView = uEye - position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
/** The film on the table: its cells smoothed into one edge, domed there as a puddle's is. */
const SPILL_FRAGMENT = /* glsl */ `
  precision highp float;
  varying vec2 vUv; varying vec3 vView;
  uniform sampler2D uFilm; uniform sampler2D uTint; uniform vec2 uCells; uniform vec3 uSun;
  float film(vec2 uv) {
    // A cubic B-spline from four reads.
    vec2 p = uv * uCells - 0.5; vec2 i = floor(p); vec2 f = p - i;
    vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0; vec2 w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0;
    vec2 w3 = f * f * f / 6.0; vec2 w2 = 1.0 - w0 - w1 - w3;
    vec2 g0 = w0 + w1; vec2 g1 = w2 + w3;
    vec2 a = (i - 0.5 + w1 / g0) / uCells; vec2 b = (i + 1.5 + w3 / g1) / uCells;
    return g0.y * (g0.x * texture2D(uFilm, a).r + g1.x * texture2D(uFilm, vec2(b.x, a.y)).r)
         + g1.y * (g0.x * texture2D(uFilm, vec2(a.x, b.y)).r + g1.x * texture2D(uFilm, b).r);
  }
  void main() {
    float t = film(vUv);
    float edge = smoothstep(0.16, 0.24, t);
    if (edge < 0.01) discard;
    vec2 s = 0.45 / uCells;
    float dx = film(vUv + vec2(s.x, 0.0)) - film(vUv - vec2(s.x, 0.0));
    float dz = film(vUv + vec2(0.0, s.y)) - film(vUv - vec2(0.0, s.y));
    float bend = 1.6 * (1.0 - smoothstep(0.25, 0.75, t));
    vec3 n = normalize(vec3(-dx * bend, 1.0, -dz * bend));
    vec3 e = normalize(vView); vec4 tint = texture2D(uTint, vUv);
    float fres = 0.03 + 0.97 * pow(1.0 - clamp(dot(n, e), 0.0, 1.0), 5.0);
    float glint = pow(max(dot(n, normalize(uSun + e)), 0.0), 90.0);
    float rim = 1.0 - smoothstep(0.2, 0.5, t);
    vec3 colour = tint.rgb * (0.88 - 0.35 * rim) + vec3(0.8, 0.84, 0.9) * fres * 0.5 + glint;
    float alpha = edge * clamp(mix(0.88, 0.34, tint.a) + 0.12 * rim + fres * 0.4 + glint, 0.0, 1.0);
    gl_FragColor = vec4(colour, alpha);
    #include <colorspace_fragment>
    // For the screen first, then by its alpha: the other way round washes the colours out.
    gl_FragColor.rgb = min(gl_FragColor.rgb, vec3(1.0)) * alpha;
  }`;

/** The outline of a vessel's inside (or its outside) as a lathe's points. */
function profile(THREE, shape, out, from, to) {
  const points = [new THREE.Vector2(0, from), new THREE.Vector2(Math.max(0.001, radiusAt(shape, 0) + out - 0.003), from), new THREE.Vector2(radiusAt(shape, 0) + out, from + 0.003)];
  const steps = shape.neck === shape.radius ? 2 : 26;
  for (let i = 1; i <= steps; i += 1) {
    const y = 0.004 + ((to - 0.004) * i) / steps;
    points.push(new THREE.Vector2(radiusAt(shape, y) + out, y));
  }
  return points;
}

function labelPicture(THREE, liquid) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 384;
  const paint = () => {
    const g = canvas.getContext('2d');
    g.fillStyle = '#f7f3e8';
    g.fillRect(0, 0, 512, 384);
    g.fillStyle = css(liquid.colour);
    g.fillRect(0, 0, 512, 46);
    g.fillRect(0, 362, 512, 22);
    g.fillStyle = '#221a33';
    g.textAlign = 'center';
    const words = liquid.name.split(' ');
    g.font = '700 74px "Atkinson Hyperlegible Next", system-ui, sans-serif';
    words.forEach((word, i) => g.fillText(word, 256, (words.length > 1 ? 128 : 166) + i * 74));
    g.font = '600 62px "Atkinson Hyperlegible Next", system-ui, sans-serif';
    g.fillText(liquid.density.toFixed(2), 256, 292);
    g.font = '500 34px "Atkinson Hyperlegible Next", system-ui, sans-serif';
    g.fillText('grams a millilitre', 256, 336);
  };
  paint();
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return { map, paint };
}

/** Where the bench will stand: three rings for the glasses, and the arc of bottles behind. */
export function benchOutline(THREE, { dashed = false } = {}) {
  const group = new THREE.Group();
  const material = new THREE.MeshBasicMaterial({ color: 0xb8a4ff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });
  const positions = [];
  const w = 0.3, d = 0.19, r = 0.05, band = 0.004;
  const path = [];
  for (const [cx, cz, from] of [[w - r, d - r, 0], [-w + r, d - r, 1], [-w + r, -d + r, 2], [w - r, -d + r, 3]]) {
    for (let i = 0; i <= 8; i += 1) {
      const a = ((from + i / 8) * Math.PI) / 2;
      path.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r, Math.cos(a), Math.sin(a)]);
    }
  }
  const fine = [];
  path.forEach((p, i) => {
    const q = path[(i + 1) % path.length];
    const n = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.02));
    for (let k = 0; k < n; k += 1) fine.push(p.map((v, j) => v + ((q[j] - v) * k) / n));
  });
  fine.forEach((p, i) => {
    if (dashed && i % 4 > 1) return;
    const q = fine[(i + 1) % fine.length];
    const a = [p[0], 0, p[1]], b = [q[0], 0, q[1]];
    const c = [p[0] - p[2] * band, 0, p[1] - p[3] * band], e = [q[0] - q[2] * band, 0, q[1] - q[3] * band];
    positions.push(...a, ...b, ...c, ...b, ...e, ...c);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  group.add(new THREE.Mesh(geometry, material));
  return group;
}

export class SlowpourBench {
  constructor(THREE, { detail = 'full' } = {}) {
    this.THREE = THREE;
    this.root = new THREE.Group();
    this.root.visible = false;
    this.detail = detail;
    this.time = 0;
    this.pictures = [];
    this.sunWay = new THREE.Vector3(0.45, 1, 0.55).normalize();
    this.eye = new THREE.Vector3();
    this.colour = [0, 0, 0, 0];
    this.sets = new Map();
    this.makeVessels();
    this.makeStream();
    this.makeSpill();
    this.makeIce();
    this.makeLight();
  }

  makeVessels() {
    const { THREE } = this;
    // Glass: clear where it is looked straight through, bright where it is seen edge on.
    const clear = new THREE.ShaderMaterial({
      vertexShader: `
        varying vec3 vN; varying vec3 vV;
        void main() { vec4 at = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-at.xyz); gl_Position = projectionMatrix * at; }`,
      fragmentShader: `
        precision highp float;
        varying vec3 vN; varying vec3 vV;
        void main() {
          vec3 n = normalize(vN); if (dot(n, vV) < 0.0) n = -n;
          float edge = pow(1.0 - clamp(dot(n, vV), 0.0, 1.0), 3.2);
          float window = smoothstep(0.955, 0.985, dot(reflect(-vV, n), normalize(vec3(-0.55, 0.55, 0.62))));
          float glint = pow(max(dot(n, normalize(vec3(0.4, 0.75, 0.5) + vV)), 0.0), 140.0);
          float alpha = clamp(0.025 + 0.42 * edge + 0.22 * window + 0.8 * glint, 0.0, 1.0);
          gl_FragColor = vec4(vec3(0.93, 0.97, 1.0) * alpha, alpha);
        }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    const tick = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, depthWrite: false });
    const wall = 0.0022;
    const outside = {
      glass: new THREE.LatheGeometry([...profile(THREE, GLASS, wall, -GLASS.foot, GLASS.height), new THREE.Vector2(GLASS.radius, GLASS.height), new THREE.Vector2(GLASS.radius, 0.0005), new THREE.Vector2(0, 0.0005)], 48),
      bottle: new THREE.LatheGeometry([...profile(THREE, BOTTLE, wall, -BOTTLE.foot, BOTTLE.height - 0.004), new THREE.Vector2(BOTTLE.neck + 0.0035, BOTTLE.height - 0.003), new THREE.Vector2(BOTTLE.neck + 0.0035, BOTTLE.height), new THREE.Vector2(BOTTLE.neck, BOTTLE.height)], 40),
    };
    this.inside = {
      glass: new THREE.LatheGeometry([...profile(THREE, GLASS, -0.0002, 0.0008, GLASS.height)], 48),
      bottle: new THREE.LatheGeometry([...profile(THREE, BOTTLE, -0.0002, 0.0008, BOTTLE.height)], 32),
    };
    const solid = { glass: new THREE.CylinderGeometry(GLASS.radius, GLASS.radius, 0.02, 20).translate(0, 0, 0), bottle: new THREE.CylinderGeometry(BOTTLE.radius, BOTTLE.radius, 0.115, 20).translate(0, 0.055, 0) };
    const caster = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    // Lines on a glass every 50 ml.
    const marks = [];
    for (let ml = 25; ml < GLASS_HOLDS - 15; ml += 25) {
      const long = ml % 50 === 0;
      marks.push(new THREE.CylinderGeometry(GLASS.radius + wall + 0.0002, GLASS.radius + wall + 0.0002, long ? 0.0009 : 0.0006, 10, 1, true, -(long ? 0.24 : 0.13), long ? 0.48 : 0.26).translate(0, (ml / GLASS_HOLDS) * GLASS.height, 0));
    }
    this.build = (vessel) => {
      const id = vessel.shape.id;
      const group = new THREE.Group();
      const rows = new Uint8Array(ROWS * 4);
      const map = new THREE.DataTexture(rows, 1, ROWS, THREE.RGBAFormat);
      map.minFilter = THREE.LinearFilter;
      map.magFilter = THREE.LinearFilter;
      map.needsUpdate = true;
      const look = {
        vertexShader: VERTEX, fragmentShader: LIQUID, transparent: true, depthWrite: false,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
        uniforms: {
          uRows: { value: map }, uUp: { value: new THREE.Vector3(0, 1, 0) }, uLow: { value: 0 }, uLevel: { value: 0 }, uFoam: { value: 0 }, uFizz: { value: 0 },
          uTime: { value: 0 }, uRadius: { value: vessel.shape.radius }, uTall: { value: vessel.shape.height }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uEye: { value: new THREE.Vector3() },
        },
      };
      // Its surface first, seen in over the level against the far wall, then its side, over it.
      const material = new THREE.ShaderMaterial({ ...look, side: THREE.FrontSide });
      const surface = new THREE.Mesh(this.inside[id], new THREE.ShaderMaterial({ ...look, side: THREE.BackSide, defines: { SURFACE: 1 } }));
      const side = new THREE.Mesh(this.inside[id], material);
      surface.renderOrder = 3;
      side.renderOrder = 4;
      const liquid = new THREE.Group();
      liquid.name = `${id}-liquid`;
      liquid.add(surface, side);
      const glass = new THREE.Mesh(outside[id], clear);
      glass.renderOrder = 6;
      const shadow = new THREE.Mesh(solid[id], caster);
      shadow.castShadow = true;
      shadow.visible = this.detail === 'full';
      group.add(liquid, glass, shadow);
      if (id === 'glass') {
        for (const geometry of marks) {
          const mesh = new THREE.Mesh(geometry, tick);
          mesh.renderOrder = 7;
          group.add(mesh);
        }
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.0013, 8, 48).rotateX(Math.PI / 2).translate(0, -GLASS.foot + 0.002, 0), new THREE.MeshBasicMaterial({ color: 0xb8a4ff }));
        ring.visible = false;
        ring.name = 'chosen';
        group.add(ring);
      } else {
        const picture = labelPicture(THREE, LIQUIDS[vessel.kind]);
        this.pictures.push(picture);
        const label = new THREE.Mesh(new THREE.CylinderGeometry(BOTTLE.radius + 0.0027, BOTTLE.radius + 0.0027, 0.05, 28, 1, true, -1.05, 2.1).translate(0, 0.052, 0), new THREE.MeshStandardMaterial({ map: picture.map, roughness: 0.75 }));
        label.renderOrder = 5;
        group.add(label);
      }
      this.root.add(group);
      const set = { group, liquid, shadow, material, rows, map, seen: -1, key: '', ice: 0 };
      return set;
    };
  }

  makeStream() {
    const { THREE } = this;
    const look = (extra) => new THREE.ShaderMaterial({
      vertexShader: STREAM_VERTEX, fragmentShader: STREAM_FRAGMENT, transparent: true, depthWrite: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor, ...extra,
    });
    const geometry = new THREE.BufferGeometry();
    this.tube = { position: new Float32Array(RINGS * SIDES * 3), normal: new Float32Array(RINGS * SIDES * 3), tint: new Float32Array(RINGS * SIDES * 4) };
    for (const [name, size] of [['position', 3], ['normal', 3], ['tint', 4]]) geometry.setAttribute(name, new THREE.BufferAttribute(this.tube[name], size).setUsage(THREE.DynamicDrawUsage));
    this.index = new Uint16Array(RINGS * SIDES * 6);
    geometry.setIndex(new THREE.BufferAttribute(this.index, 1).setUsage(THREE.DynamicDrawUsage));
    geometry.setDrawRange(0, 0);
    this.stream = new THREE.Mesh(geometry, look());
    this.stream.frustumCulled = false;
    this.stream.renderOrder = 5;
    const ball = new THREE.SphereGeometry(1, 10, 8);
    this.dropTint = new THREE.InstancedBufferAttribute(new Float32Array(MOST_DROPS * 4), 4).setUsage(THREE.DynamicDrawUsage);
    ball.setAttribute('tint', this.dropTint);
    this.beads = new THREE.InstancedMesh(ball, look(), MOST_DROPS);
    this.beads.frustumCulled = false;
    this.beads.count = 0;
    this.beads.renderOrder = 5;
    this.root.add(this.stream, this.beads);
    this.matrix = new THREE.Matrix4();
  }

  makeSpill() {
    const { THREE } = this;
    const nx = Math.round((2 * SPREAD.halfX) / SPREAD.cell), nz = Math.round((2 * SPREAD.halfZ) / SPREAD.cell);
    this.film = new Uint8Array(nx * nz * 4);
    this.tint = new Uint8Array(nx * nz * 4);
    const texture = (data) => {
      const map = new THREE.DataTexture(data, nx, nz, THREE.RGBAFormat);
      map.minFilter = THREE.LinearFilter;
      map.magFilter = THREE.LinearFilter;
      map.needsUpdate = true;
      return map;
    };
    this.filmMap = texture(this.film);
    this.tintMap = texture(this.tint);
    const geometry = new THREE.BufferGeometry();
    const X = SPREAD.halfX, Z = SPREAD.halfZ, y = 0.0012;
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-X, y, -Z, X, y, -Z, X, y, Z, -X, y, Z], 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    geometry.setIndex([0, 2, 1, 0, 3, 2]);
    this.puddle = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      vertexShader: SPILL_VERTEX, fragmentShader: SPILL_FRAGMENT, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uFilm: { value: this.filmMap }, uTint: { value: this.tintMap }, uCells: { value: new THREE.Vector2(nx, nz) }, uSun: { value: this.sunWay }, uEye: { value: this.eye } },
    }));
    this.puddle.renderOrder = 2;
    this.puddle.visible = false;
    this.puddle.name = 'puddle';
    this.root.add(this.puddle);
    this.spillSeen = -1;
  }

  makeIce() {
    const { THREE } = this;
    const geometry = new THREE.BoxGeometry(1, 1, 1, 4, 4, 4);
    const p = geometry.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i += 1) {
      v.fromBufferAttribute(p, i);
      const round = v.clone().normalize().multiplyScalar(0.72);
      v.lerp(round, 0.38);
      p.setXYZ(i, v.x, v.y, v.z);
    }
    geometry.computeVertexNormals();
    this.ice = new THREE.InstancedMesh(geometry, new THREE.MeshPhysicalMaterial({ color: 0xe6f4ff, roughness: 0.12, transparent: true, opacity: 0.55, clearcoat: 1, depthWrite: false }), 9);
    this.ice.frustumCulled = false;
    this.ice.count = 0;
    this.ice.renderOrder = 4.5;
    this.root.add(this.ice);
  }

  makeLight() {
    const { THREE } = this;
    this.sun = new THREE.DirectionalLight(0xfff4e4, 2.1);
    this.sun.position.copy(this.sunWay).multiplyScalar(0.9);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.radius = 5;
    this.sun.shadow.bias = -0.0006;
    this.fill = new THREE.HemisphereLight(0xf3efff, 0x6a5f58, 0.8);
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.9).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.26 }));
    this.ground.receiveShadow = true;
    this.ground.renderOrder = 1;
    this.root.add(this.sun, this.sun.target, this.fill, this.ground);
    this.fitShadow();
  }

  /** The shadow's box, as large as the bench is drawn. */
  fitShadow() {
    const s = this.root.scale.x;
    if (this.shadowFor === s) return;
    this.shadowFor = s;
    const camera = this.sun.shadow.camera;
    camera.left = -0.42 * s;
    camera.right = 0.42 * s;
    camera.top = 0.42 * s;
    camera.bottom = -0.42 * s;
    camera.near = 0.1 * s;
    camera.far = 2 * s;
    camera.updateProjectionMatrix();
  }

  setDetail(detail) {
    this.detail = detail;
    // The same programs either way: with nothing to cast or to fall on, the shadow costs next to nothing.
    this.ground.visible = detail === 'full';
    for (const { shadow } of this.sets.values()) shadow.visible = detail === 'full';
  }

  repaint() {
    for (const { map, paint } of this.pictures) {
      paint();
      map.needsUpdate = true;
    }
    for (const set of this.sets.values()) set.map.needsUpdate = true;
    this.filmMap.needsUpdate = true;
    this.tintMap.needsUpdate = true;
  }

  toWorld(local) { return this.root.localToWorld(new this.THREE.Vector3(...local)); }

  /** A line of sight (arrays, in the world) in the bench's axes. */
  lineOnBench(origin, direction) {
    const { THREE } = this;
    this.root.updateMatrixWorld(true);
    const back = this.root.matrixWorld.clone().invert();
    const o = new THREE.Vector3(...origin).applyMatrix4(back);
    const d = new THREE.Vector3(...direction).transformDirection(back);
    return { o, d };
  }

  /** The vessel a line of sight meets first, grown a little for a finger, or null. */
  vesselAlong(lab, origin, direction, margin = 0.008) {
    const { o, d } = this.lineOnBench(origin, direction);
    let best = null;
    let nearest = Infinity;
    for (const vessel of lab.vessels) {
      const r = vessel.shape.outer + margin;
      const [x, y, z] = vessel.at;
      const ox = o.x - x, oz = o.z - z;
      const a = d.x * d.x + d.z * d.z;
      const b = ox * d.x + oz * d.z;
      const under = b * b - a * (ox * ox + oz * oz - r * r);
      const top = y + vessel.shape.height + vessel.shape.foot + margin;
      let t = null;
      if (a > 1e-9 && under >= 0) {
        const near = (-b - Math.sqrt(under)) / a, far = (-b + Math.sqrt(under)) / a;
        // Where it is within the cylinder, does it pass between foot and brim?
        const h0 = o.y + d.y * Math.max(0, near), h1 = o.y + d.y * far;
        if (far > 0 && Math.min(h0, h1) <= top && Math.max(h0, h1) >= y) t = Math.max(0, near);
      }
      // Straight down into it.
      if (a <= 1e-9 && ox * ox + oz * oz <= r * r && d.y < 0 && o.y > y) t = Math.max(0, o.y - top);
      if (t !== null && t < nearest) {
        nearest = t;
        best = vessel;
      }
    }
    return best;
  }

  /** Where a line of sight meets the level a height above the table: `[x, z]`, or null. */
  levelAlong(origin, direction, height = 0) {
    const { o, d } = this.lineOnBench(origin, direction);
    if (d.y > -0.03) return null;
    const t = (height - o.y) / d.y;
    return t > 0 && t < 6 / this.root.scale.x ? [o.x + d.x * t, o.z + d.z * t] : null;
  }

  update(dt, { camera, lab, chosen = null }) {
    const { THREE } = this;
    this.time += dt;
    this.fitShadow();
    this.root.updateMatrixWorld(true);
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    this.root.worldToLocal(this.eye);
    for (const vessel of lab.vessels) {
      let set = this.sets.get(vessel);
      if (!set) {
        // A new table's vessels take over the last table's drawings.
        const old = [...this.sets].find(([was]) => !lab.vessels.includes(was) && was.shape === vessel.shape && was.kind === vessel.kind);
        set = old ? old[1] : this.build(vessel);
        if (old) this.sets.delete(old[0]);
        set.key = '';
        this.sets.set(vessel, set);
      }
      this.showVessel(vessel, set, vessel === chosen);
    }
    this.showStream(lab);
    this.showSpill(lab.spill);
    let n = 0;
    for (const glass of lab.glasses) {
      glass.ice.forEach((cube, i) => {
        const a = cube.turn + i * 2.1;
        const out = glass.ice.length > 1 ? 0.0115 : 0.002;
        const at = glass.toBench([Math.cos(a) * out, cube.y, Math.sin(a) * out]);
        this.matrix.compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.25 * Math.sin(cube.turn), cube.turn, 0.2)), new THREE.Vector3().setScalar(ICE_SIDE));
        this.ice.setMatrixAt(n++, this.matrix);
      });
    }
    this.ice.count = n;
    this.ice.instanceMatrix.needsUpdate = true;
  }

  showVessel(vessel, set, chosen) {
    const { THREE } = this;
    const { group, material } = set;
    const lean = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(Math.sin(vessel.way), 0, -Math.cos(vessel.way)), vessel.tilt);
    group.quaternion.copy(lean);
    group.position.set(...vessel.toBench([0, 0, 0]));
    const u = material.uniforms;
    const back = lean.clone().invert();
    u.uEye.value.copy(this.eye).sub(group.position).applyQuaternion(back);
    u.uSun.value.copy(this.sunWay).applyQuaternion(back);
    u.uTime.value = this.time;
    const ring = group.getObjectByName('chosen');
    if (ring) ring.visible = chosen;
    set.liquid.visible = vessel.ml > 0.3 || vessel.foam > 0.5;
    if (!set.liquid.visible) return;
    const up = vessel.up();
    const key = `${up.map((v) => v.toFixed(4))}:${vessel.stands.toFixed(2)}:${vessel.column ? vessel.column.changed : 0}`;
    if (key !== set.key) {
      set.key = key;
      const share = vessel.stands / vessel.holds;
      const [level] = vessel.levels([share], up);
      const { sorted } = vessel;
      const low = sorted[0];
      u.uUp.value.set(...up);
      u.uLow.value = low;
      u.uLevel.value = vessel.tilt < 0.01 && Math.abs(up[1]) > 0.99999 ? share * vessel.shape.height : level;
      const { column } = vessel;
      let at = 0;
      const pure = new Float32Array(KINDS);
      if (!column) pure[vessel.kind] = 1;
      for (let row = 0; row < ROWS; row += 1) {
        if (column) {
          const d = low + ((row + 0.5) / ROWS) * (level - low);
          while (at < sorted.length - 1 && sorted[at] < d) at += 1;
          const i = Math.min(column.count - 1, Math.floor((at / (share * sorted.length)) * column.count));
          if (i >= 0) colourOf(column.mix, i * KINDS, this.colour);
          else colourOf(column.partMix.map((v) => v / Math.max(PARCEL * 0.01, column.part)), 0, this.colour);
        } else colourOf(pure, 0, this.colour);
        // The shader works in linear light.
        for (let c = 0; c < 3; c += 1) set.rows[row * 4 + c] = Math.round(255 * clamp(this.colour[c], 0, 1) ** 2.2);
        set.rows[row * 4 + 3] = Math.round(255 * this.colour[3]);
      }
      set.map.needsUpdate = true;
    }
    u.uFoam.value = (vessel.foam / vessel.holds) * vessel.shape.height;
    u.uFizz.value = clamp((vessel.fizzing || 0) / 3 + (vessel.kind !== null && LIQUIDS[vessel.kind].id === 'fizz' ? 0.35 : 0), 0, 1);
  }

  /** The stream's drops joined into a tube, as thick as what runs is at the speed it falls; the rest as beads. */
  showStream(lab) {
    const { position, normal, tint } = this.tube;
    let rings = 0;
    let faces = 0;
    let beads = 0;
    const joined = lab.drops.filter((drop) => drop.stream);
    const thickness = (drop) => clamp(Math.sqrt((Math.max(0.4, drop.rate) * 1e-6) / (Math.PI * Math.max(0.12, Math.hypot(drop.vx, drop.vy, drop.vz)))), 0.0007, 0.007);
    joined.forEach((drop, n) => {
      const before = joined[n - 1];
      const after = joined[n + 1];
      const near = (other) => other && other.from === drop.from && Math.abs(other.age - drop.age) < 0.05;
      colourOf(drop.mix, 0, this.colour);
      if (rings >= RINGS || (!near(before) && !near(after))) {
        beads = this.bead(beads, drop, Math.cbrt((3 * drop.ml * 1e-6) / (4 * Math.PI)));
        return;
      }
      // The stream falls in a plane: across it, and square to where it goes.
      const v = Math.hypot(drop.vx, drop.vy, drop.vz) || 1;
      const flat = Math.hypot(drop.vx, drop.vz) || 1;
      const ax = -drop.vz / flat, az = drop.vx / flat;
      const bx = (-drop.vy * drop.vx) / flat / v, by = flat / v, bz = (-drop.vy * drop.vz) / flat / v;
      const end = !near(before) || !near(after);
      const wobble = drop.y < drop.top - 0.03 ? 1 + 0.12 * Math.sin(drop.y * 240 + this.time * 30) * Math.min(1, drop.rate / 20) : 1;
      const r = thickness(drop) * (end && drop.age > 0.03 ? 0.4 : 1) * wobble;
      for (let s = 0; s < SIDES; s += 1) {
        const a = (s / SIDES) * Math.PI * 2;
        const c = Math.cos(a), d = Math.sin(a);
        const i = rings * SIDES + s;
        const nx = ax * c + bx * d, ny = by * d, nz = az * c + bz * d;
        normal.set([nx, ny, nz], i * 3);
        position.set([drop.x + nx * r, drop.y + ny * r, drop.z + nz * r], i * 3);
        tint.set([this.colour[0] ** 2.2, this.colour[1] ** 2.2, this.colour[2] ** 2.2, this.colour[3]], i * 4);
        if (near(before) && rings > 0 && before.ring === rings - 1) {
          const j = i - SIDES, k = rings * SIDES + ((s + 1) % SIDES), l = k - SIDES;
          this.index.set([j, l, i, l, k, i], faces);
          faces += 6;
        }
      }
      drop.ring = rings;
      rings += 1;
    });
    for (const drop of lab.drops) {
      if (drop.stream) continue;
      colourOf(drop.mix, 0, this.colour);
      beads = this.bead(beads, drop, Math.cbrt((3 * drop.ml * 1e-6) / (4 * Math.PI)));
    }
    const { geometry } = this.stream;
    geometry.setDrawRange(0, faces);
    if (faces) {
      for (const name of ['position', 'normal', 'tint']) geometry.attributes[name].needsUpdate = true;
      geometry.index.needsUpdate = true;
    }
    this.beads.count = beads;
    if (beads) {
      this.beads.instanceMatrix.needsUpdate = true;
      this.dropTint.needsUpdate = true;
    }
  }

  bead(n, drop, r) {
    if (n >= MOST_DROPS) return n;
    this.matrix.makeScale(r, r, r).setPosition(drop.x, drop.y, drop.z);
    this.beads.setMatrixAt(n, this.matrix);
    this.dropTint.array.set([this.colour[0] ** 2.2, this.colour[1] ** 2.2, this.colour[2] ** 2.2, this.colour[3]], n * 4);
    return n + 1;
  }

  showSpill(spill) {
    this.puddle.visible = spill.total > 0.01;
    if (spill.changed === this.spillSeen) return;
    this.spillSeen = spill.changed;
    const { film, tint } = this;
    for (let c = 0; c < spill.ml.length; c += 1) {
      const ml = spill.ml[c];
      film[c * 4] = Math.min(255, Math.round((ml / 0.32) * 255));
      if (ml > 0) {
        colourOf(spill.mix, c * KINDS, this.colour);
        for (let k = 0; k < 3; k += 1) tint[c * 4 + k] = Math.round(255 * this.colour[k] ** 2.2);
        tint[c * 4 + 3] = Math.round(255 * this.colour[3]);
      } else if (!film[c * 4]) {
        // The colour of a wet neighbour, so that a puddle's edge is not darkened by dry cells.
        for (const n of [c - 1, c + 1, c - spill.nx, c + spill.nx]) {
          if (spill.ml[n] > 0) {
            colourOf(spill.mix, n * KINDS, this.colour);
            for (let k = 0; k < 3; k += 1) tint[c * 4 + k] = Math.round(255 * this.colour[k] ** 2.2);
            tint[c * 4 + 3] = Math.round(255 * this.colour[3]);
            break;
          }
        }
      }
    }
    this.filmMap.needsUpdate = true;
    this.tintMap.needsUpdate = true;
  }

  /** Every part made, compiled and drawn once ahead of the camera, so that putting the bench down compiles nothing. */
  warmUp(renderer, scene, camera, lab) {
    const { root } = this;
    const kept = { visible: root.visible, position: root.position.clone(), rotation: root.quaternion.clone(), scale: root.scale.clone() };
    try {
      camera.updateMatrixWorld();
      root.position.set(0, -0.1, -0.8).applyMatrix4(camera.matrixWorld);
      root.quaternion.identity();
      root.scale.setScalar(1);
      root.visible = true;
      this.update(0, { camera, lab, chosen: lab.glasses[0] });
      this.puddle.visible = true;
      this.ice.count = 1;
      this.beads.count = 1;
      this.stream.geometry.setDrawRange(0, 3);
      for (const { liquid } of this.sets.values()) liquid.visible = true;
      renderer.compile(scene, camera);
      renderer.render(scene, camera);
      renderer.clear();
    } finally {
      this.stream.geometry.setDrawRange(0, 0);
      this.beads.count = 0;
      this.ice.count = 0;
      root.visible = kept.visible;
      root.position.copy(kept.position);
      root.quaternion.copy(kept.rotation);
      root.scale.copy(kept.scale);
    }
  }

  state() {
    return {
      shown: this.root.visible,
      detail: this.detail,
      stream: this.stream.geometry.drawRange.count / (SIDES * 6),
      beads: this.beads.count,
      ice: this.ice.count,
      puddle: this.puddle.visible,
      levels: [...this.sets].filter(([v]) => v.kind === null).map(([, set]) => (set.liquid.visible ? set.material.uniforms.uLevel.value : 0)),
    };
  }
}

/** A tall glass of five layers, for the start screen, or a card's picture. */
export function drawGlass(canvas, layers, { full = 200 } = {}) {
  const g = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  g.clearRect(0, 0, w, h);
  const gw = Math.min(w * 0.8, h * 0.46), x = (w - gw) / 2, top = h * 0.05, bottom = h * 0.95;
  let y = bottom - h * 0.04;
  const room = y - top - h * 0.03;
  for (const [id, ml] of layers) {
    const liquid = LIQUIDS.find((l) => l.id === id);
    const deep = (ml / full) * room;
    const shade = g.createLinearGradient(x, 0, x + gw, 0);
    const dark = liquid.colour.map((c) => c * 0.62);
    shade.addColorStop(0, css(dark));
    shade.addColorStop(0.3, css(liquid.colour.map((c) => Math.min(1, c * 1.12 + 0.05))));
    shade.addColorStop(0.7, css(liquid.colour));
    shade.addColorStop(1, css(dark));
    g.fillStyle = shade;
    g.fillRect(x + 3, y - deep, gw - 6, deep + 0.5);
    y -= deep;
  }
  g.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  g.lineWidth = Math.max(2, w * 0.012);
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(x, top);
  g.lineTo(x, bottom);
  g.lineTo(x + gw, bottom);
  g.lineTo(x + gw, top);
  g.stroke();
  g.fillStyle = 'rgba(255, 255, 255, 0.28)';
  g.fillRect(x + gw * 0.13, top + h * 0.03, gw * 0.07, bottom - top - h * 0.1);
}

function tone(s, from, to, length, level, type = 'sine', at = 0) {
  const { ctx, out } = s;
  const t = s.now + at;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + length);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(level, t + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  osc.connect(gain).connect(out);
  osc.start(t);
  osc.stop(t + length + 0.02);
}

const SOUNDS = {
  pick: (s) => tone(s, 2300, 2200, 0.16, 0.05),
  down: (s) => { tone(s, 1500, 1380, 0.12, 0.09); tone(s, 240, 150, 0.09, 0.16); },
  clink: (s) => { for (const f of [2510, 4130, 6200]) tone(s, f * (0.97 + s.random() * 0.06), f * 0.99, 0.32, 0.05); },
  plop: (s) => { tone(s, 320, 900, 0.09, 0.22); tone(s, 700, 1300, 0.06, 0.07, 'sine', 0.06); },
  drip: (s) => { const f = 700 + s.random() * 700; tone(s, f, f * 1.8, 0.05, 0.07); },
  splat: (s) => tone(s, 300 + s.random() * 160, 110, 0.07, 0.14),
  wipe: (s) => { tone(s, 500, 1100, 0.16, 0.04, 'triangle'); tone(s, 1100, 480, 0.18, 0.04, 'triangle', 0.16); },
  bench: (s) => [523.25, 659.26, 783.99].forEach((f, i) => tone(s, f, f, 0.9, 0.06, 'sine', i * 0.09)),
  match: (s) => [523.25, 659.26, 783.99, 1046.5, 1318.5].forEach((f, i) => { tone(s, f, f, 1.1, 0.07, 'sine', i * 0.1); tone(s, f * 2.76, f * 2.76, 0.4, 0.015, 'sine', i * 0.1); }),
  close: (s) => [440, 554.37].forEach((f, i) => tone(s, f, f, 0.5, 0.06, 'sine', i * 0.12)),
};

/**
 * The sounds, made as they play (Web Audio), nothing recorded: a stream
 * whose note rises as the glass fills, a bottle's glugs, fizz, ice, drips
 * on the table. Begun from a tap (`wake`).
 */
export class PourSounds {
  constructor() {
    this.on = true;
    this.context = null;
    this.random = seeded(29);
    this.pour = null;
    this.fizz = null;
    this.nextGlug = 0;
  }

  wake() {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    if (!this.context) {
      this.context = new Context();
      const ctx = this.context;
      this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) data[i] = this.random() * 2 - 1;
      this.out = ctx.createDynamicsCompressor();
      this.out.threshold.value = -16;
      this.out.connect(ctx.destination);
    }
    if (this.context.state === 'suspended') this.context.resume();
  }

  get ready() { return Boolean(this.on && this.context && this.context.state === 'running'); }

  setOn(on) {
    this.on = Boolean(on);
    if (!this.on) this.quiet();
  }

  play(kind, strength = 1) {
    if (!this.ready) return;
    const out = this.context.createGain();
    out.gain.value = clamp(strength, 0.02, 1);
    out.connect(this.out);
    SOUNDS[kind]({ ctx: this.context, now: this.context.currentTime, out, random: this.random });
  }

  loop(type, frequency, q) {
    const ctx = this.context;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(this.out);
    source.start();
    return { source, filter, gain };
  }

  quiet() {
    for (const name of ['pour', 'fizz']) {
      if (this[name]) this[name].source.stop();
      this[name] = null;
    }
  }

  /** Each frame: how much runs, how full the glass under it is, how thick it is, and how much fizzes. */
  update(dt, { flow = 0, full = 0, thin = 1, fizz = 0, bottle = false }) {
    if (!this.ready) return;
    const now = this.context.currentTime;
    if (flow > 0 && !this.pour) this.pour = this.loop('bandpass', 700, 4);
    if (fizz > 0.02 && !this.fizz) this.fizz = this.loop('highpass', 5200, 0.5);
    if (this.pour) {
      // The air left above the liquid sounds like a pipe closed at one end: shorter as it fills.
      const pipe = 343 / (4 * (0.13 * (1 - clamp(full, 0, 0.93)) + 0.016));
      this.pour.filter.frequency.setTargetAtTime(pipe, now, 0.05);
      this.pour.gain.gain.setTargetAtTime(Math.min(0.5, flow / 60) * thin, now, 0.04);
    }
    if (this.fizz) this.fizz.gain.gain.setTargetAtTime(0.05 * clamp(fizz, 0, 1), now, 0.2);
    if (flow > 14 && bottle) {
      this.nextGlug -= dt;
      if (this.nextGlug <= 0) {
        this.nextGlug = 0.13 + this.random() * 0.08;
        const s = { ctx: this.context, now, out: this.out };
        tone(s, 190 + this.random() * 50, 330 + this.random() * 60, 0.08, 0.10 * thin);
      }
    }
  }
}
