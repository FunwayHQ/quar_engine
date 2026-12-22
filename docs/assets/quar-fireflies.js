/**
 * Duskjar drawn and heard: a glass jar stood on a table or the floor, dusk
 * falling over the camera's picture round it, fireflies that glow, wink and
 * leave faint trails, the jar lighting up as it fills, the light it throws
 * on the floor, the log's pictures, a jar filling on the start screen while
 * the hand model comes, and the sounds of the dusk. The rules are in
 * `quar-fireflies-game.js`, which this module passes on.
 *
 * Made with the page's own Three.js, from simple shapes and pictures drawn
 * here: nothing is downloaded. Lengths are metres.
 */
import { JAR, KINDS, KIND_BY_ID } from './quar-fireflies-game.js?v=039989872e';

export * from './quar-fireflies-game.js?v=039989872e';

/** At most this many fireflies are drawn at once, each with this many points of its trail. */
export const MOST_DRAWN = 48;
export const TRAIL = 7;
/** A trail's points, this far apart in time (seconds). */
const TRAIL_EVERY_S = 0.035;
/** Lights the dusk is lifted round, at most. */
const VEIL_LIGHTS = 20;

/** Added light, leaving the canvas's alpha as it is: the camera's picture under it is lit, never darkened. */
function asLight(THREE) {
  return {
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  };
}

/** A picture drawn on a canvas, painted again whenever the graphics context comes back. */
function texture(THREE, width, height, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const redraw = () => {
    paint(canvas.getContext('2d'), width, height);
    map.needsUpdate = true;
  };
  redraw();
  map.userData.repaint = redraw;
  return map;
}

/** A seeded random number from 0 to 1, for pictures that come out the same each time. */
function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------- the jar

/** The jar's outline, from the middle of its base up to its lip, as (radius, height) pairs. */
function jarProfile(THREE) {
  const { height: h, radius: r, mouth: m } = JAR;
  const points = [
    [0, 0.0035], [r * 0.7, 0.0028], [r * 0.93, 0.0012], [r * 0.99, 0.004], [r, 0.012],
    [r, h * 0.7], [r * 0.985, h * 0.76], [r * 0.93, h * 0.81], [m * 1.08, h * 0.86], [m, h * 0.885],
    [m, h * 0.9], [m * 1.07, h * 0.915], [m * 1.07, h * 0.935], [m, h * 0.95], [m, h * 0.97], [m * 1.06, h * 0.982],
    [m * 1.06, h * 0.996], [m * 0.99, h],
  ];
  return points.map(([x, y]) => new THREE.Vector2(x, y));
}

const GLASS_VERTEX = /* glsl */ `
varying vec3 vNormal;
varying vec3 vView;
varying float vHeight;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vNormal = normalize(normalMatrix * normal);
  vView = -mv.xyz;
  vHeight = position.y;
  gl_Position = projectionMatrix * mv;
}
`;

const GLASS_FRAGMENT = /* glsl */ `
uniform vec3 uGlow;
uniform float uFill;
uniform float uDusk;
uniform float uHeight;
varying vec3 vNormal;
varying vec3 vView;
varying float vHeight;
void main() {
  vec3 n = normalize(vNormal);
  if (!gl_FrontFacing) n = -n;
  vec3 v = normalize(vView);
  float facing = abs(dot(n, v));
  float edge = pow(1.0 - facing, 2.6);
  // A window's light running down one side, as glass catches it.
  float stripe = smoothstep(0.42, 0.5, n.x) * (1.0 - smoothstep(0.6, 0.7, n.x)) * smoothstep(0.1, 0.3, n.z + 0.5);
  float lip = smoothstep(0.86, 0.9, vHeight / uHeight);
  vec3 sky = mix(vec3(0.92, 0.95, 1.0), vec3(0.5, 0.6, 0.92), uDusk);
  // Lit from within: the fireflies' light on the glass, strongest low and at the edges.
  float within = uFill * (0.18 + 0.7 * edge) * (1.0 - 0.45 * vHeight / uHeight);
  float a = clamp(0.035 + edge * 0.42 + stripe * 0.3 + lip * 0.1, 0.0, 0.8);
  vec3 colour = sky * (edge * 0.55 + stripe * 0.5 + lip * 0.12) * (1.0 - 0.55 * uDusk);
  gl_FragColor = vec4(colour * a + uGlow * within, a);
}
`;

/** The twine wound round the neck, its tag and a cork laid beside the jar. */
function jarDressing(THREE) {
  const group = new THREE.Group();
  const twine = new THREE.MeshStandardMaterial({
    map: texture(THREE, 64, 16, (g, w, h) => {
      g.fillStyle = '#9c7a4f';
      g.fillRect(0, 0, w, h);
      for (let i = -h; i < w; i += 5) {
        g.strokeStyle = 'rgba(60, 40, 22, 0.55)';
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(i, h);
        g.lineTo(i + h, 0);
        g.stroke();
      }
    }),
    roughness: 0.95,
  });
  const y0 = JAR.height * 0.9;
  for (let i = 0; i < 4; i += 1) {
    const coil = new THREE.Mesh(new THREE.TorusGeometry(JAR.mouth + 0.0016, 0.0013, 6, 48), twine);
    coil.rotation.x = Math.PI / 2;
    coil.position.y = y0 + i * 0.0026 + (i % 2) * 0.0003;
    group.add(coil);
  }
  // The knot, and the two ends hanging from it with the tag.
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.0028, 10, 8), twine);
  knot.position.set(JAR.mouth + 0.002, y0 + 0.004, 0.006);
  group.add(knot);
  const hang = new THREE.CatmullRomCurve3([
    new THREE.Vector3(JAR.mouth + 0.003, y0 + 0.003, 0.007),
    new THREE.Vector3(JAR.radius + 0.006, y0 - 0.012, 0.012),
    new THREE.Vector3(JAR.radius + 0.009, y0 - 0.026, 0.016),
  ]);
  group.add(new THREE.Mesh(new THREE.TubeGeometry(hang, 12, 0.0009, 5), twine));
  const tag = new THREE.Mesh(
    new THREE.PlaneGeometry(0.03, 0.019),
    new THREE.MeshStandardMaterial({
      map: texture(THREE, 192, 120, (g, w, h) => {
        g.fillStyle = '#efe2c4';
        g.fillRect(0, 0, w, h);
        g.fillStyle = 'rgba(120, 90, 50, 0.25)';
        const random = seededRandom(5);
        for (let i = 0; i < 300; i += 1) g.fillRect(random() * w, random() * h, 1, 1);
        // A hole for the twine, and a firefly drawn in ink with its light in a loop.
        g.fillStyle = '#5a4630';
        g.beginPath();
        g.arc(20, h / 2, 6, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = '#3c2c1c';
        g.lineWidth = 4;
        g.lineCap = 'round';
        g.beginPath();
        g.ellipse(112, 62, 30, 13, -0.35, 0, Math.PI * 2);
        g.stroke();
        g.beginPath();
        g.moveTo(140, 50);
        g.lineTo(158, 40);
        g.moveTo(141, 55);
        g.lineTo(160, 52);
        g.stroke();
        g.fillStyle = '#e0a12e';
        g.beginPath();
        g.arc(86, 72, 13, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = 'rgba(224, 161, 46, 0.6)';
        g.lineWidth = 3;
        for (const radius of [22, 30]) {
          g.beginPath();
          g.arc(86, 72, radius, 2.2, 4.4);
          g.stroke();
        }
      }),
      roughness: 0.9,
      side: THREE.DoubleSide,
    })
  );
  tag.position.set(JAR.radius + 0.011, y0 - 0.036, 0.019);
  tag.rotation.set(0.05, 0.75, -0.08);
  group.add(tag);
  // A cork laid on its side beside the jar, as if just taken out.
  const cork = new THREE.Mesh(
    new THREE.CylinderGeometry(JAR.mouth * 1.04, JAR.mouth * 0.9, 0.028, 28),
    new THREE.MeshStandardMaterial({
      map: texture(THREE, 128, 64, (g, w, h) => {
        g.fillStyle = '#b98c58';
        g.fillRect(0, 0, w, h);
        const random = seededRandom(11);
        for (let i = 0; i < 520; i += 1) {
          g.fillStyle = random() < 0.5 ? 'rgba(90, 58, 28, 0.55)' : 'rgba(232, 196, 140, 0.45)';
          g.fillRect(random() * w, random() * h, 1 + random() * 2.5, 1 + random() * 2);
        }
      }),
      roughness: 0.92,
    })
  );
  cork.rotation.set(0, 0.6, Math.PI / 2);
  cork.position.set(-JAR.radius - 0.045, JAR.mouth * 0.95, 0.035);
  group.add(cork);
  return group;
}

// ------------------------------------------------------------- the lights

const GLOW_VERTEX = /* glsl */ `
attribute vec3 iPos;
attribute vec3 iColour;
attribute float iGlow;
attribute float iSize;
attribute float iLift;
varying vec2 vCorner;
varying vec3 vColour;
varying float vGlow;
void main() {
  vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
  float d = length(mv.xyz);
  // Brought a little towards the eye: the light is drawn over its own body, and a hand's guessed depth does not cut what it holds.
  mv.xyz *= max(0.0, 1.0 - iLift / max(d, 1e-4));
  mv.xy += position.xy * iSize;
  gl_Position = projectionMatrix * mv;
  vCorner = position.xy;
  vColour = iColour;
  vGlow = iGlow;
}
`;

const GLOW_FRAGMENT = /* glsl */ `
varying vec2 vCorner;
varying vec3 vColour;
varying float vGlow;
void main() {
  float r2 = dot(vCorner, vCorner);
  if (r2 > 1.0 || vGlow <= 0.0) discard;
  float core = exp(-r2 * 170.0);
  float inner = exp(-r2 * 26.0);
  float halo = exp(-r2 * 5.0) * (1.0 - r2);
  float far = max(0.0, 1.0 / (1.0 + r2 * 60.0) - 1.0 / 61.0);
  vec3 c = vColour * (inner * 1.1 + halo * 0.5 + far * 0.6) + mix(vColour, vec3(1.0), 0.75) * core * 1.8;
  gl_FragColor = vec4(c * vGlow, 0.0);
}
`;

const VEIL_VERTEX = /* glsl */ `
varying vec2 vNdc;
void main() {
  vNdc = position.xy;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const VEIL_FRAGMENT = /* glsl */ `
#define LIGHTS ${VEIL_LIGHTS}
uniform float uDusk;
uniform vec2 uShape;
uniform int uCount;
uniform vec4 uLights[LIGHTS];
uniform vec3 uTints[LIGHTS];
varying vec2 vNdc;
void main() {
  vec2 p = vNdc * uShape;
  float lift = 0.0;
  vec3 tint = vec3(0.0);
  for (int i = 0; i < LIGHTS; i++) {
    if (i >= uCount) break;
    vec4 light = uLights[i];
    vec2 d = p - light.xy;
    float f = light.w * exp(-dot(d, d) / max(light.z * light.z, 1e-6));
    lift += f;
    tint += uTints[i] * f;
  }
  lift = clamp(lift, 0.0, 0.78);
  float vignette = mix(1.0, 1.22, smoothstep(0.55, 1.45, length(vNdc)));
  float a = clamp(uDusk * 0.76 * vignette * (1.0 - lift), 0.0, 0.94);
  vec3 night = vec3(0.012, 0.02, 0.064);
  gl_FragColor = vec4(night * a + tint * 0.07 * uDusk, a);
}
`;

const POOL_VERTEX = /* glsl */ `
varying vec2 vAt;
void main() {
  vAt = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const POOL_FRAGMENT = /* glsl */ `
uniform vec3 uColour;
uniform float uStrength;
varying vec2 vAt;
void main() {
  float r2 = dot(vAt, vAt);
  if (r2 > 1.0) discard;
  float f = exp(-r2 * 5.0) * (1.0 - r2) + exp(-r2 * 40.0) * 0.6;
  gl_FragColor = vec4(uColour * f * uStrength, 0.0);
}
`;

const SHADE_FRAGMENT = /* glsl */ `
uniform float uStrength;
varying vec2 vAt;
void main() {
  float r2 = dot(vAt, vAt);
  if (r2 > 1.0) discard;
  float a = exp(-r2 * 4.0) * (1.0 - r2) * uStrength;
  gl_FragColor = vec4(0.0, 0.0, 0.0, a);
}
`;

/** A firefly's body, from the light at its tail to its head, along +z. */
function bodyGeometry(THREE) {
  const profile = [
    [0, 0], [0.0019, 0.0007], [0.0026, 0.003], [0.0025, 0.0055], [0.002, 0.0075],
    [0.0021, 0.0088], [0.0017, 0.0102], [0.0012, 0.0114], [0.0006, 0.0122], [0, 0.0125],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const geometry = new THREE.LatheGeometry(profile, 10);
  geometry.rotateX(Math.PI / 2);
  return geometry;
}

/** A wing, hinged at its root, lying back along -z. */
function wingGeometry(THREE) {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.bezierCurveTo(0.002, -0.002, 0.0034, -0.0062, 0.0018, -0.0095);
  shape.bezierCurveTo(0.0006, -0.0104, -0.0006, -0.0062, 0, 0);
  const geometry = new THREE.ShapeGeometry(shape, 6);
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}

/** The jar and what goes with it, the fireflies and the dusk, for the page to draw. */
export class Duskjar {
  constructor(THREE) {
    this.THREE = THREE;
    /** The jar's group, its origin on the surface at the middle of its base, y up: what the session holds. */
    this.root = new THREE.Group();
    this.root.name = 'duskjar';
    this.root.visible = false;
    /** Everything drawn in the world itself (fireflies, the dusk): add it to the scene beside `root`. */
    this.world = new THREE.Group();
    this.world.name = 'dusk';
    this.trails = new Map();
    this.wings = 0;
    this.fill = 0;
    this.glowColour = new THREE.Color(1, 0.7, 0.3);

    // The jar: its glass drawn from inside, then from outside, lit from within.
    const glassUniforms = {
      uGlow: { value: new THREE.Color(1, 0.7, 0.3) },
      uFill: { value: 0 },
      uDusk: { value: 0 },
      uHeight: { value: JAR.height },
    };
    this.glassUniforms = glassUniforms;
    const lathe = new THREE.LatheGeometry(jarProfile(THREE), 56);
    const glass = (side, order) => {
      const mesh = new THREE.Mesh(lathe, new THREE.ShaderMaterial({
        uniforms: glassUniforms,
        vertexShader: GLASS_VERTEX,
        fragmentShader: GLASS_FRAGMENT,
        transparent: true,
        depthWrite: false,
        premultipliedAlpha: true,
        side,
      }));
      mesh.renderOrder = order;
      return mesh;
    };
    this.glass = [glass(THREE.BackSide, 1), glass(THREE.FrontSide, 2)];
    for (const mesh of this.glass) this.root.add(mesh);
    this.dressing = jarDressing(THREE);
    this.root.add(this.dressing);
    // Its own light: a dim dusk from all round, and the fireflies' within it.
    this.sky = new THREE.HemisphereLight(0xaab6e0, 0x2a2230, 1.6);
    this.root.add(this.sky);
    this.inner = new THREE.PointLight(0xffb050, 0, 0.6, 2);
    this.inner.position.set(0, JAR.height * 0.45, 0);
    this.root.add(this.inner);

    // A soft shade under it, and the pool of light it throws on the surface.
    const disc = (radius, fragmentShader, uniforms, blend, order) => {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2).scale(radius, 1, radius),
        new THREE.ShaderMaterial({
          uniforms,
          vertexShader: POOL_VERTEX.replace('vAt = position.xy;', `vAt = position.xz / ${radius.toFixed(4)};`),
          fragmentShader,
          ...blend,
        })
      );
      mesh.position.y = 0.0008;
      mesh.renderOrder = order;
      return mesh;
    };
    this.shadeUniforms = { uStrength: { value: 0.5 } };
    this.shade = disc(JAR.radius * 1.9, SHADE_FRAGMENT, this.shadeUniforms, { transparent: true, depthWrite: false }, -20);
    this.root.add(this.shade);
    this.poolUniforms = { uColour: { value: new THREE.Color(1, 0.7, 0.3) }, uStrength: { value: 0 } };
    this.pool = disc(0.42, POOL_FRAGMENT, this.poolUniforms, asLight(THREE), -10);
    this.root.add(this.pool);

    // The fireflies' light, each with the faint trail it leaves, and the jar's glow: quads facing the eye.
    const count = MOST_DRAWN * (1 + TRAIL) + 1;
    const quad = new THREE.InstancedBufferGeometry();
    quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    quad.setIndex([0, 1, 2, 0, 2, 3]);
    const instanced = (size, name) => {
      const attribute = new THREE.InstancedBufferAttribute(new Float32Array(count * size), size);
      attribute.setUsage(THREE.DynamicDrawUsage);
      quad.setAttribute(name, attribute);
      return attribute;
    };
    this.glows = {
      pos: instanced(3, 'iPos'), colour: instanced(3, 'iColour'), glow: instanced(1, 'iGlow'),
      size: instanced(1, 'iSize'), lift: instanced(1, 'iLift'),
    };
    quad.instanceCount = 0;
    this.lights = new THREE.Mesh(quad, new THREE.ShaderMaterial({
      vertexShader: GLOW_VERTEX, fragmentShader: GLOW_FRAGMENT, ...asLight(THREE),
    }));
    this.lights.frustumCulled = false;
    this.lights.renderOrder = 5;
    this.world.add(this.lights);

    // Their bodies, dark against their light, and their wings beating.
    this.bodies = new THREE.InstancedMesh(bodyGeometry(THREE), new THREE.MeshBasicMaterial({ color: 0x17110c }), MOST_DRAWN);
    this.bodies.count = 0;
    this.bodies.frustumCulled = false;
    const wing = new THREE.MeshBasicMaterial({ color: 0xc8d0e8, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide });
    this.wingsLeft = new THREE.InstancedMesh(wingGeometry(THREE), wing, MOST_DRAWN);
    this.wingsRight = new THREE.InstancedMesh(wingGeometry(THREE), wing, MOST_DRAWN);
    for (const mesh of [this.wingsLeft, this.wingsRight]) {
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.renderOrder = 3;
    }
    this.world.add(this.bodies, this.wingsLeft, this.wingsRight);

    // Dusk: the camera's picture darkened, lifted round each light.
    this.veilUniforms = {
      uDusk: { value: 0 },
      uShape: { value: new THREE.Vector2(1, 1) },
      uCount: { value: 0 },
      uLights: { value: Array.from({ length: VEIL_LIGHTS }, () => new THREE.Vector4()) },
      uTints: { value: Array.from({ length: VEIL_LIGHTS }, () => new THREE.Vector3()) },
    };
    const triangle = new THREE.BufferGeometry();
    triangle.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.veil = new THREE.Mesh(triangle, new THREE.ShaderMaterial({
      uniforms: this.veilUniforms,
      vertexShader: VEIL_VERTEX,
      fragmentShader: VEIL_FRAGMENT,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      premultipliedAlpha: true,
    }));
    this.veil.frustumCulled = false;
    this.veil.renderOrder = -1000;
    this.world.add(this.veil);

    this.scratch = {
      matrix: new THREE.Matrix4(), wing: new THREE.Matrix4(), q: new THREE.Quaternion(), turn: new THREE.Quaternion(),
      v: new THREE.Vector3(), w: new THREE.Vector3(), forward: new THREE.Vector3(), one: new THREE.Vector3(1, 1, 1),
      zAxis: new THREE.Vector3(0, 0, 1), xAxis: new THREE.Vector3(1, 0, 0), colour: new THREE.Color(),
      tilt: new THREE.Quaternion(), root: new THREE.Vector3(), mirror: new THREE.Vector3(), placed: new THREE.Matrix4(),
    };
    this.headings = new Map();
  }

  /** How full the jar looks, 0 to 1, and in what colour (eased by `update`). */
  get glow() {
    return this.fill;
  }

  /**
   * Everything put where the rules have it: `meadow` the rules, `camera`
   * the page's, `stage` the view's size in pixels (`{ width, height }`),
   * `dt` seconds since the last frame (0 while the game waits).
   */
  update(dt, meadow, camera, stage) {
    const { THREE } = this;
    const time = meadow.time;
    const state = meadow.fireflies;

    // The jar's light: brighter as it fills, in the colours of what is in it.
    const within = state.filter((f) => f.state === 'inJar');
    const colour = this.scratch.colour.setRGB(0, 0, 0);
    let weight = 0;
    for (const firefly of within) {
      const kind = KIND_BY_ID[firefly.kind];
      const w = 0.4 + meadow.glowOf(firefly);
      colour.r += kind.colour[0] * w;
      colour.g += kind.colour[1] * w;
      colour.b += kind.colour[2] * w;
      weight += w;
    }
    if (weight > 0) colour.multiplyScalar(1 / weight);
    else colour.setRGB(1, 0.7, 0.3);
    const wanted = Math.min(1, within.length / 14) ** 0.7;
    const ease = 1 - Math.exp(-Math.max(dt, 0.016) / 0.35);
    this.fill += (wanted - this.fill) * ease;
    this.glowColour.lerp(colour, ease);
    const flicker = 0.92 + 0.08 * Math.sin(time * 5.3) * Math.sin(time * 3.1 + 1);
    this.glassUniforms.uGlow.value.copy(this.glowColour);
    this.glassUniforms.uFill.value = this.fill * flicker;
    this.glassUniforms.uDusk.value = meadow.dusk;
    this.inner.color.copy(this.glowColour);
    this.inner.intensity = 0.25 * this.fill * flicker;
    this.sky.intensity = 1.6 - 1.2 * meadow.dusk;
    this.poolUniforms.uColour.value.copy(this.glowColour);
    this.poolUniforms.uStrength.value = (0.06 + 0.42 * this.fill) * meadow.dusk * flicker * (within.length ? 1 : 0);
    this.shadeUniforms.uStrength.value = 0.45 * (1 - 0.6 * meadow.dusk);

    // Each firefly's light, its trail and its body.
    const g = this.glows;
    let n = 0;
    const put = (at, rgb, glow, size, lift) => {
      g.pos.setXYZ(n, at[0], at[1], at[2]);
      g.colour.setXYZ(n, rgb[0], rgb[1], rgb[2]);
      g.glow.setX(n, glow);
      g.size.setX(n, size);
      g.lift.setX(n, lift);
      n += 1;
    };
    const scale = meadow.jar ? meadow.jar.scale : 1;
    if (meadow.jar && this.fill > 0.01) {
      const middle = meadow.jarToWorld([0, JAR.height * 0.42, 0]);
      put(middle, this.glowColour.toArray(), 0.55 * this.fill * flicker, JAR.height * 1.35 * scale, 0);
    }
    const shown = state.filter((f) => f.state !== 'gone').slice(0, MOST_DRAWN);
    const seen = new Set();
    let bodies = 0;
    const { matrix, wing, q, turn, v, forward, one, zAxis, xAxis } = this.scratch;
    for (const firefly of shown) {
      seen.add(firefly.id);
      const kind = KIND_BY_ID[firefly.kind];
      const glow = meadow.glowOf(firefly);
      const held = firefly.state === 'held' || firefly.state === 'toJar';
      const inJar = firefly.state === 'inJar';
      const size = kind.size * (inJar ? 0.8 * scale : 1) * 2.4;
      put(firefly.at, kind.colour, glow, size, held ? 0.04 : 0.004);
      // The trail: where it was lately, fading.
      let trail = this.trails.get(firefly.id);
      if (!trail) {
        trail = { points: [], since: 0 };
        this.trails.set(firefly.id, trail);
      }
      trail.since += dt;
      if (trail.since >= TRAIL_EVERY_S || !trail.points.length) {
        trail.since = 0;
        trail.points.unshift([...firefly.at]);
        if (trail.points.length > TRAIL) trail.points.length = TRAIL;
      }
      if (!inJar) {
        for (let i = 1; i < trail.points.length; i += 1) {
          const fade = (1 - i / TRAIL) * 0.3 * glow;
          put(trail.points[i], kind.colour, fade, kind.size * 0.8, 0.003);
        }
      }
      // The body, heading the way it flies (or as it last flew), its tail at the light.
      if (bodies < MOST_DRAWN) {
        const last = trail.points[Math.min(3, trail.points.length - 1)];
        forward.set(firefly.at[0] - last[0], firefly.at[1] - last[1], firefly.at[2] - last[2]);
        forward.y *= 0.4;
        let heading = this.headings.get(firefly.id);
        if (!heading) {
          heading = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), firefly.phase * 2);
          this.headings.set(firefly.id, heading);
        }
        if (forward.lengthSq() > 1e-8) {
          turn.setFromUnitVectors(zAxis, forward.normalize());
          heading.slerp(turn, Math.min(1, dt * 6));
        }
        const s = (inJar ? scale : 1) * 0.75;
        v.set(firefly.at[0], firefly.at[1], firefly.at[2]);
        matrix.compose(v, heading, one.set(s, s, s));
        this.bodies.setMatrixAt(bodies, matrix);
        // Wings beating fast while it flies, folded while it is held or rests.
        const beat = held || inJar ? 0.15 : 0.55 + 0.45 * Math.sin(time * 70 + firefly.phase * 9);
        const { tilt, root, mirror, placed } = this.scratch;
        tilt.setFromAxisAngle(xAxis, 0.25);
        for (const [mesh, side] of [[this.wingsLeft, 1], [this.wingsRight, -1]]) {
          // Raised about the body's own axis, the right wing the left one mirrored.
          q.setFromAxisAngle(zAxis, side * (0.35 + beat * 0.9)).premultiply(tilt);
          wing.compose(root.set(side * 0.0012, 0.0016, 0.0092), q, mirror.set(side, 1, 1));
          mesh.setMatrixAt(bodies, placed.multiplyMatrices(matrix, wing));
        }
        bodies += 1;
      }
    }
    for (const id of [...this.trails.keys()]) {
      if (!seen.has(id)) {
        this.trails.delete(id);
        this.headings.delete(id);
      }
    }
    for (const attribute of Object.values(g)) attribute.needsUpdate = true;
    this.lights.geometry.instanceCount = n;
    this.bodies.count = bodies;
    this.wingsLeft.count = bodies;
    this.wingsRight.count = bodies;
    this.bodies.instanceMatrix.needsUpdate = true;
    this.wingsLeft.instanceMatrix.needsUpdate = true;
    this.wingsRight.instanceMatrix.needsUpdate = true;

    this.updateVeil(meadow, camera, stage, shown, flicker);
  }

  /** The dusk over the camera's picture, lifted round the fireflies and the jar as the camera sees them. */
  updateVeil(meadow, camera, stage, shown, flicker) {
    const u = this.veilUniforms;
    u.uDusk.value = meadow.dusk;
    const w = Math.max(1, stage.width);
    const h = Math.max(1, stage.height);
    const short = Math.min(w, h);
    u.uShape.value.set(w / short, h / short);
    camera.updateMatrixWorld();
    const p = camera.projectionMatrix.elements;
    const { v } = this.scratch;
    const lights = [];
    const add = (at, radius, strength, rgb) => {
      v.set(at[0], at[1], at[2]).applyMatrix4(camera.matrixWorldInverse);
      const depth = -v.z;
      if (depth < 0.02) return;
      v.applyMatrix4(camera.projectionMatrix);
      if (Math.abs(v.x) > 1.6 || Math.abs(v.y) > 1.6) return;
      lights.push({
        x: (v.x * w) / short, y: (v.y * h) / short,
        r: ((radius * p[5]) / depth) * (h / short),
        s: strength, rgb,
      });
    };
    if (meadow.jar) {
      add(meadow.jarToWorld([0, JAR.height * 0.4, 0]), 0.3 * meadow.jar.scale, 0.55 * this.fill * flicker, this.glowColour.toArray());
    }
    for (const firefly of shown) {
      if (firefly.state === 'inJar') continue;
      const kind = KIND_BY_ID[firefly.kind];
      add(firefly.at, 0.12, 0.5 * meadow.glowOf(firefly), kind.colour);
    }
    lights.sort((a, b) => b.s - a.s);
    const count = Math.min(VEIL_LIGHTS, lights.length);
    for (let i = 0; i < count; i += 1) {
      const light = lights[i];
      u.uLights.value[i].set(light.x, light.y, light.r, light.s);
      u.uTints.value[i].set(light.rgb[0], light.rgb[1], light.rgb[2]);
    }
    u.uCount.value = count;
  }

  /**
   * Every program the jar, the fireflies and the dusk draw with made ready
   * behind the start screen, so that putting the jar down does not stand
   * the page still: shown a step ahead of the camera, compiled, drawn once
   * and hidden again.
   */
  warmUp(renderer, scene, camera) {
    const { THREE } = this;
    const was = { root: this.root.visible, world: this.world.visible, position: this.root.position.clone() };
    camera.updateMatrixWorld();
    const ahead = new THREE.Vector3(0, -0.1, -0.5).applyMatrix4(camera.matrixWorld);
    this.root.position.copy(ahead);
    this.root.visible = true;
    this.world.visible = true;
    const g = this.glows;
    g.pos.setXYZ(0, ahead.x, ahead.y + 0.1, ahead.z);
    g.colour.setXYZ(0, 1, 0.7, 0.3);
    g.glow.setX(0, 0);
    g.size.setX(0, 0.02);
    g.lift.setX(0, 0);
    for (const attribute of Object.values(g)) attribute.needsUpdate = true;
    this.lights.geometry.instanceCount = 1;
    this.bodies.count = 1;
    this.wingsLeft.count = 1;
    this.wingsRight.count = 1;
    const m = new THREE.Matrix4().makeTranslation(ahead.x, ahead.y + 0.1, ahead.z);
    for (const mesh of [this.bodies, this.wingsLeft, this.wingsRight]) {
      mesh.setMatrixAt(0, m);
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.veilUniforms.uDusk.value = 0;
    renderer.compile(scene, camera);
    renderer.render(scene, camera);
    this.lights.geometry.instanceCount = 0;
    this.bodies.count = 0;
    this.wingsLeft.count = 0;
    this.wingsRight.count = 0;
    this.root.position.copy(was.position);
    this.root.visible = was.root;
    this.world.visible = was.world;
    renderer.clear();
  }

  /** The pictures painted again (after the graphics context was lost and came back). */
  repaint() {
    this.dressing.traverse((part) => {
      if (part.material && part.material.map && part.material.map.userData.repaint) part.material.map.userData.repaint();
    });
  }

  /** What is drawn, for the tests. */
  state() {
    return {
      fill: this.fill,
      lights: this.lights.geometry.instanceCount,
      bodies: this.bodies.count,
      veil: { dusk: this.veilUniforms.uDusk.value, lights: this.veilUniforms.uCount.value },
      pool: this.poolUniforms.uStrength.value,
    };
  }
}

/** Where the jar will stand: a ring on the surface the size of its foot, and a soft light at its middle. */
export function jarMark(THREE) {
  const group = new THREE.Group();
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.075, 0.088, 64).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xf7c46a, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide })
  );
  const foot = new THREE.Mesh(
    new THREE.RingGeometry(JAR.radius - 0.002, JAR.radius + 0.002, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide })
  );
  group.add(ring, foot);
  group.renderOrder = 10;
  return group;
}

// ------------------------------------------------------------- pictures

/** A firefly drawn from above on a dusk ground, for the log; a dark shape until one has been caught. */
export function drawFirefly(canvas, kind, known = true) {
  const g = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  g.clearRect(0, 0, w, h);
  const ground = g.createLinearGradient(0, 0, 0, h);
  ground.addColorStop(0, '#16123a');
  ground.addColorStop(1, '#0a0b1e');
  g.fillStyle = ground;
  g.beginPath();
  g.roundRect(0, 0, w, h, h * 0.18);
  g.fill();
  const [r, gr, b] = kind.colour.map((c) => Math.round(c * 255));
  const cx = w * 0.42;
  const cy = h * 0.55;
  const s = h / 56;
  if (known) {
    const halo = g.createRadialGradient(cx - 14 * s, cy, 0, cx - 14 * s, cy, 34 * s);
    halo.addColorStop(0, `rgba(${r}, ${gr}, ${b}, 0.85)`);
    halo.addColorStop(0.3, `rgba(${r}, ${gr}, ${b}, 0.3)`);
    halo.addColorStop(1, `rgba(${r}, ${gr}, ${b}, 0)`);
    g.fillStyle = halo;
    g.fillRect(0, 0, w, h);
  }
  // Wings, body and head, then the lit tail.
  g.save();
  g.translate(cx, cy);
  g.fillStyle = known ? 'rgba(200, 210, 240, 0.35)' : 'rgba(120, 120, 160, 0.25)';
  for (const side of [-1, 1]) {
    g.beginPath();
    g.ellipse(4 * s, side * 6 * s, 15 * s, 5 * s, side * 0.35, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = known ? '#2a1e14' : '#2b2840';
  g.beginPath();
  g.ellipse(0, 0, 16 * s, 6 * s, 0, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.arc(17 * s, 0, 4 * s, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = g.fillStyle;
  g.lineWidth = 1.2 * s;
  for (const side of [-1, 1]) {
    g.beginPath();
    g.moveTo(19 * s, side * 2 * s);
    g.quadraticCurveTo(26 * s, side * 6 * s, 30 * s, side * 10 * s);
    g.stroke();
  }
  g.fillStyle = known ? `rgb(${Math.min(255, r + 40)}, ${Math.min(255, gr + 40)}, ${Math.min(255, b + 40)})` : '#3a3656';
  g.beginPath();
  g.ellipse(-12 * s, 0, 6 * s, 5 * s, 0, 0, Math.PI * 2);
  g.fill();
  g.restore();
  if (!known) {
    g.fillStyle = 'rgba(238, 240, 255, 0.55)';
    g.font = `800 ${Math.round(h * 0.38)}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('?', w * 0.82, h * 0.52);
  }
}

/**
 * A jar on the start screen that fills with lights as the hand model comes:
 * `show(loading)` with the module's `{ stage, share }`; where how far it has
 * come is not known, its lights wink in turn. Still where less motion is asked for.
 */
export class LoadingJar {
  constructor(canvas) {
    this.canvas = canvas;
    this.share = 0;
    this.known = false;
    this.ready = false;
    this.started = performance.now();
    this.still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const random = seededRandom(7);
    this.lights = Array.from({ length: 22 }, (_, i) => ({
      x: (random() - 0.5) * 0.62, y: 0.08 + (i / 22) * 0.66 + (random() - 0.5) * 0.04,
      colour: KINDS[Math.floor(random() * 4)].colour, phase: random() * 6.3,
    }));
    this.lights.sort((a, b) => a.y - b.y);
    this.frame = null;
    this.draw = this.draw.bind(this);
    this.draw();
  }

  show({ stage, share }) {
    this.known = share !== null && share !== undefined;
    this.share = this.known ? share : 0;
    this.ready = stage === 'ready';
    if (!this.frame && !this.still) this.frame = requestAnimationFrame(this.draw);
    if (this.still) this.draw();
  }

  draw() {
    this.frame = null;
    const { canvas } = this;
    const g = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const t = (performance.now() - this.started) / 1000;
    g.clearRect(0, 0, w, h);
    const s = Math.min(w, h * 0.72);
    const cx = w / 2;
    const base = h * 0.9;
    const top = base - s * 1.1;
    const half = s * 0.4;
    // The lights inside: as many lit as the share says, or each winking in turn.
    const lit = this.ready ? this.lights.length : Math.round(this.share * this.lights.length);
    this.lights.forEach((light, i) => {
      const on = this.known || this.ready ? i < lit : (Math.sin(t * 2.2 + light.phase) + 1) / 2 > 0.75;
      const x = cx + light.x * half * 1.6;
      const y = base - light.y * s;
      const [r, gr, b] = light.colour.map((c) => Math.round(c * 255));
      const pulse = this.still ? 1 : 0.75 + 0.25 * Math.sin(t * 3 + light.phase);
      const glow = g.createRadialGradient(x, y, 0, x, y, s * 0.07);
      const alpha = on ? 0.95 * pulse : 0.12;
      glow.addColorStop(0, `rgba(${r}, ${gr}, ${b}, ${alpha})`);
      glow.addColorStop(1, `rgba(${r}, ${gr}, ${b}, 0)`);
      g.fillStyle = glow;
      g.fillRect(x - s * 0.08, y - s * 0.08, s * 0.16, s * 0.16);
    });
    // The jar drawn as a line round them.
    g.strokeStyle = 'rgba(238, 240, 255, 0.75)';
    g.lineWidth = Math.max(1.5, s * 0.022);
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(cx - half * 0.78, top);
    g.lineTo(cx - half * 0.78, top + s * 0.1);
    g.quadraticCurveTo(cx - half, top + s * 0.16, cx - half, top + s * 0.28);
    g.lineTo(cx - half, base - s * 0.04);
    g.quadraticCurveTo(cx - half, base, cx - half + s * 0.05, base);
    g.lineTo(cx + half - s * 0.05, base);
    g.quadraticCurveTo(cx + half, base, cx + half, base - s * 0.04);
    g.lineTo(cx + half, top + s * 0.28);
    g.quadraticCurveTo(cx + half, top + s * 0.16, cx + half * 0.78, top + s * 0.1);
    g.lineTo(cx + half * 0.78, top);
    g.stroke();
    if (!this.still && !this.ready && canvas.isConnected) this.frame = requestAnimationFrame(this.draw);
  }

  stop() {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = null;
  }
}

// ------------------------------------------------------------- sounds

/** A note of the pentatonic scale, `step` steps above A3. */
function pentatonic(step) {
  const steps = [0, 2, 4, 7, 9];
  const octave = Math.floor(step / 5);
  return 220 * 2 ** ((steps[((step % 5) + 5) % 5] + 12 * octave) / 12);
}

/**
 * The dusk heard: crickets in the dark, a soft chime as each firefly goes
 * into the jar (higher as it fills), a pip at each catch, a flutter when one
 * gets away, the jar's hum as it fills, and the round's bells. Made as they
 * play, through one compressor, from the first tap.
 */
export class DuskSounds {
  constructor() {
    this.on = true;
    this.context = null;
    this.crickets = [];
    this.dusk = 0;
    this.timer = null;
  }

  wake() {
    if (!this.on) return;
    if (!this.context) {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) return;
      try {
        this.context = new Context();
      } catch {
        return;
      }
      const c = this.context;
      this.out = c.createDynamicsCompressor();
      this.out.threshold.value = -16;
      this.out.ratio.value = 4;
      this.master = c.createGain();
      this.master.gain.value = 0.9;
      this.out.connect(this.master).connect(c.destination);
      this.cricketBus = c.createGain();
      this.cricketBus.gain.value = 0;
      this.cricketBus.connect(this.out);
      // The jar's hum: two soft tones a fifth apart, beating slowly.
      this.hum = c.createGain();
      this.hum.gain.value = 0;
      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 700;
      this.hum.connect(filter).connect(this.out);
      for (const [frequency, detune] of [[146.83, -4], [220, 3], [293.66, 6]]) {
        const tone = c.createOscillator();
        tone.type = 'sine';
        tone.frequency.value = frequency;
        tone.detune.value = detune;
        tone.connect(this.hum);
        tone.start();
      }
      this.crickets = [0, 1, 2].map((i) => ({
        pan: [-0.7, 0.15, 0.75][i], pitch: [4300, 4650, 4050][i], next: c.currentTime + 0.3 + i * 0.37,
        every: [0.74, 0.92, 1.1][i],
      }));
      this.timer = setInterval(() => this.chirpAhead(), 100);
    }
    if (this.context.state === 'suspended') this.context.resume().catch(() => {});
  }

  set enabled(on) {
    this.on = on;
    if (this.master) this.master.gain.value = on ? 0.9 : 0;
    if (on) this.wake();
  }

  /** How dark it is (the crickets come out with it) and how full the jar is (its hum). */
  update(dusk, fill) {
    if (!this.context || !this.on) return;
    this.dusk = dusk;
    const now = this.context.currentTime;
    this.cricketBus.gain.setTargetAtTime(0.05 * dusk, now, 0.4);
    this.hum.gain.setTargetAtTime(Math.min(0.035, 0.035 * fill), now, 0.3);
  }

  chirpAhead() {
    const c = this.context;
    if (!c || c.state !== 'running' || this.dusk < 0.05) return;
    const until = c.currentTime + 0.35;
    for (const cricket of this.crickets) {
      while (cricket.next < until) {
        this.chirp(cricket, Math.max(cricket.next, c.currentTime + 0.01));
        cricket.next += cricket.every * (0.85 + Math.random() * 0.3) + (Math.random() < 0.15 ? 1.4 : 0);
      }
    }
  }

  chirp(cricket, at) {
    const c = this.context;
    const tone = c.createOscillator();
    tone.frequency.value = cricket.pitch * (0.99 + Math.random() * 0.02);
    const gain = c.createGain();
    gain.gain.value = 0;
    const pan = c.createStereoPanner();
    pan.pan.value = cricket.pan;
    tone.connect(gain).connect(pan).connect(this.cricketBus);
    const pulses = 3 + Math.floor(Math.random() * 2);
    for (let i = 0; i < pulses; i += 1) {
      const t = at + i * 0.034;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.5, t + 0.006);
      gain.gain.linearRampToValueAtTime(0, t + 0.02);
    }
    tone.start(at);
    tone.stop(at + pulses * 0.034 + 0.05);
  }

  /** A bell-like tone: `frequency`, `gain`, `length` seconds, from `at`. */
  bell(frequency, gain, length, at = null) {
    const c = this.context;
    const when = at ?? c.currentTime + 0.01;
    for (const [ratio, share, decay] of [[1, 1, 1], [2.76, 0.32, 0.5], [5.4, 0.12, 0.25]]) {
      const tone = c.createOscillator();
      tone.type = 'sine';
      tone.frequency.value = frequency * ratio;
      const g = c.createGain();
      g.gain.setValueAtTime(0, when);
      g.gain.linearRampToValueAtTime(gain * share, when + 0.008);
      g.gain.exponentialRampToValueAtTime(1e-4, when + length * decay);
      tone.connect(g).connect(this.out);
      tone.start(when);
      tone.stop(when + length * decay + 0.05);
    }
  }

  /** What the rules said happened. */
  hear(events) {
    if (!this.context || !this.on || this.context.state !== 'running') return;
    const c = this.context;
    for (const event of events) {
      switch (event.type) {
        case 'caught':
          this.bell(1760, 0.05, 0.25);
          break;
        case 'jarred':
          this.bell(pentatonic(5 + Math.min(14, event.count)), 0.09, 1.8);
          break;
        case 'escaped':
          this.flutter();
          break;
        case 'roundStart':
          [0, 2, 4].forEach((step, i) => this.bell(pentatonic(10 + step), 0.08, 1.2, c.currentTime + 0.02 + i * 0.16));
          break;
        case 'roundEnd':
          [0, 2, 4, 7].forEach((step, i) => this.bell(pentatonic(8 + step), 0.08, 2.2, c.currentTime + 0.02 + i * 0.12));
          break;
        case 'letGo':
          for (let i = 0; i < Math.min(8, event.count); i += 1) this.bell(pentatonic(18 - i), 0.04, 1, c.currentTime + 0.02 + i * 0.07);
          break;
        default:
          break;
      }
    }
  }

  /** A new kind in the log: a quick sparkle. */
  sparkle() {
    if (!this.context || !this.on || this.context.state !== 'running') return;
    const c = this.context;
    [0, 2, 4, 5].forEach((step, i) => this.bell(pentatonic(15 + step), 0.05, 0.9, c.currentTime + 0.25 + i * 0.06));
  }

  /** A tick in a round's last seconds. */
  tick() {
    if (!this.context || !this.on || this.context.state !== 'running') return;
    this.bell(1318.5, 0.035, 0.18);
  }

  /** Wings beating away. */
  flutter() {
    const c = this.context;
    const length = 0.35;
    const buffer = c.createBuffer(1, Math.round(c.sampleRate * length), c.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) {
      const t = i / c.sampleRate;
      data[i] = (Math.random() * 2 - 1) * (0.5 + 0.5 * Math.sin(t * 2 * Math.PI * 28)) * (1 - t / length);
    }
    const source = c.createBufferSource();
    source.buffer = buffer;
    const band = c.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 2400;
    band.Q.value = 1.2;
    const g = c.createGain();
    g.gain.value = 0.12;
    source.connect(band).connect(g).connect(this.out);
    source.start();
  }
}
