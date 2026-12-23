/**
 * The solar system on your street, drawn: the Sun on its pedestal, each
 * planet at its true size on a post with a ring round it to find it by and
 * its moons going round it at their true distances, a close-up beside the
 * post once it is reached, a beacon over the next one, the light that left
 * the Sun travelling down the line, and the sounds. Everything is made here
 * from simple shapes and pictures painted on this device: nothing is
 * downloaded.
 *
 * The page decides where the line runs (`layOut`); this module draws it.
 * The walk itself, its figures and its rules, are in quar-solar-walk.js.
 */

import { BODIES, WalkScale, MOONS_FASTER, lengthWords } from './quar-solar-walk.js?v=deecd66c01';

const FONT = '"Atkinson Hyperlegible Next", system-ui, -apple-system, "Segoe UI", sans-serif';

/** How high each planet stands on its post, metres above the ground: about eye level for a child, chest high for most. */
export const POST = 1.1;
/** A close-up planet's width, metres. */
export const CLOSE_UP = 0.16;
/** Where the close-up stands, beside the post: to the right of someone walking out from the Sun. */
const CLOSE_UP_AT = [0.5, POST + 0.18, 0];
/** Further off than this (metres), a planet's post is not drawn: too small to see. */
const DRAWN_WITHIN = 160;
/** The beacon over the next planet and the travelling light are drawn no further off than this, along their line of sight. */
export const BEACON_MOST = 120;
/** Nearer than this (metres), the next planet has no beacon: its post and label are plain to see. */
const BEACON_FROM = 6;
/** Where the line is by the tracking alone, near the Sun, and where by the map, further off (metres from the Sun). */
export const MAP_FROM = 12;
export const MAP_FULL = 60;

/** Added light, leaving the canvas's alpha as it is: the camera's picture under it is lit, never darkened. */
function asLight(THREE) {
  return {
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  };
}

/** A picture painted on a canvas, painted again whenever the graphics context comes back. */
function texture(THREE, width, height, paint, { colour = true } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const map = new THREE.CanvasTexture(canvas);
  if (colour) map.colorSpace = THREE.SRGBColorSpace;
  const redraw = () => {
    paint(canvas.getContext('2d'), width, height, canvas);
    map.needsUpdate = true;
  };
  redraw();
  map.userData.repaint = redraw;
  return map;
}

function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// --------------------------------------------------------------- the planets' surfaces

/** A hash of three whole numbers and a seed, 0 to 1. */
function hash3(x, y, z, seed) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth noise in space, 0 to 1. */
function noise3(x, y, z, seed) {
  const xi = Math.floor(x); const yi = Math.floor(y); const zi = Math.floor(z);
  const xf = x - xi; const yf = y - yi; const zf = z - zi;
  const u = xf * xf * (3 - 2 * xf); const v = yf * yf * (3 - 2 * yf); const w = zf * zf * (3 - 2 * zf);
  const a = hash3(xi, yi, zi, seed); const b = hash3(xi + 1, yi, zi, seed);
  const c = hash3(xi, yi + 1, zi, seed); const d = hash3(xi + 1, yi + 1, zi, seed);
  const e = hash3(xi, yi, zi + 1, seed); const f = hash3(xi + 1, yi, zi + 1, seed);
  const g = hash3(xi, yi + 1, zi + 1, seed); const h = hash3(xi + 1, yi + 1, zi + 1, seed);
  const x1 = a + (b - a) * u; const x2 = c + (d - c) * u; const x3 = e + (f - e) * u; const x4 = g + (h - g) * u;
  const y1 = x1 + (x2 - x1) * v; const y2 = x3 + (x4 - x3) * v;
  return y1 + (y2 - y1) * w;
}

function fbm(x, y, z, seed, octaves = 4) {
  let sum = 0; let amp = 0.5; let f = 1; let norm = 0;
  for (let i = 0; i < octaves; i += 1) {
    sum += amp * noise3(x * f, y * f, z * f, seed + i * 17);
    norm += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return sum / norm;
}

function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** The colour of each body's surface at a point of the unit sphere (x, y, z, y towards its north pole), as RGB 0 to 255. */
const SURFACES = {
  mercury(x, y, z) {
    const n = fbm(x * 3, y * 3, z * 3, 11);
    const craters = Math.max(0, fbm(x * 9, y * 9, z * 9, 12) - 0.6) * 3;
    return mix([92, 86, 80], [190, 182, 170], n * 0.9 + 0.05 - craters * 0.35);
  },
  venus(x, y, z) {
    const swirl = fbm(x * 1.5 + y * 2.5, y * 7, z * 1.5 - y * 2.5, 21, 4);
    const n = fbm(x * 2 + swirl, y * 2, z * 2 + swirl, 22);
    return mix([196, 160, 92], [246, 226, 170], n);
  },
  earth(x, y, z) {
    const land = fbm(x * 1.8, y * 1.8, z * 1.8, 31) + (fbm(x * 6, y * 6, z * 6, 32) - 0.5) * 0.25;
    const lat = Math.abs(y);
    let colour;
    if (land > 0.53) {
      const dry = fbm(x * 4, y * 4, z * 4, 33);
      const green = lat < 0.35 ? (dry > 0.55 ? [196, 168, 112] : [70, 120, 60]) : [92, 120, 70];
      colour = mix(green, [140, 128, 96], Math.min(1, (land - 0.53) * 4));
    } else {
      colour = mix([14, 44, 110], [34, 92, 170], Math.min(1, Math.max(0, (land - 0.3) * 4)));
    }
    if (lat > 0.88 + (fbm(x * 5, y * 5, z * 5, 34) - 0.5) * 0.12) colour = [236, 242, 248];
    const cloud = fbm(x * 3 + 7, y * 5, z * 3, 35);
    return mix(colour, [250, 250, 252], smoothstep(0.55, 0.72, cloud) * 0.85);
  },
  mars(x, y, z) {
    const n = fbm(x * 2.2, y * 2.2, z * 2.2, 41);
    const dark = smoothstep(0.55, 0.65, fbm(x * 1.5, y * 3, z * 1.5, 42));
    let colour = mix([166, 82, 46], [214, 132, 82], n);
    colour = mix(colour, [96, 52, 38], dark * 0.6);
    if (y > 0.9 + (n - 0.5) * 0.1) colour = [240, 236, 232];
    return colour;
  },
  jupiter(x, y, z) {
    const lat = Math.asin(Math.max(-1, Math.min(1, y)));
    const turb = (fbm(x * 4, y * 9, z * 4, 51, 4) - 0.5) * 0.22;
    const band = Math.sin((lat + turb) * 15);
    let colour = band > 0 ? mix([236, 220, 196], [246, 236, 214], band) : mix([186, 130, 88], [150, 96, 64], -band);
    // The Great Red Spot, 22 degrees south.
    const lon = Math.atan2(z, x);
    const dx = (lon - 0.6) / 0.32; const dy = (lat + 0.385) / 0.11;
    const spot = dx * dx + dy * dy;
    if (spot < 1) colour = mix([198, 96, 64], colour, smoothstep(0.4, 1, spot));
    return colour;
  },
  saturn(x, y, z) {
    const lat = Math.asin(Math.max(-1, Math.min(1, y)));
    const turb = (fbm(x * 3, y * 8, z * 3, 61, 3) - 0.5) * 0.1;
    const band = Math.sin((lat + turb) * 11);
    return mix([212, 184, 128], [240, 222, 172], band * 0.5 + 0.5);
  },
  uranus(x, y, z) {
    const lat = Math.asin(Math.max(-1, Math.min(1, y)));
    return mix([140, 210, 220], [186, 232, 236], 0.5 + 0.25 * Math.sin(lat * 6) + (fbm(x * 3, y * 3, z * 3, 71, 3) - 0.5) * 0.2);
  },
  neptune(x, y, z) {
    const lat = Math.asin(Math.max(-1, Math.min(1, y)));
    const turb = (fbm(x * 4, y * 8, z * 4, 81, 4) - 0.5) * 0.2;
    let colour = mix([40, 70, 200], [76, 120, 236], 0.5 + 0.5 * Math.sin((lat + turb) * 9));
    const lon = Math.atan2(z, x);
    const dx = (lon + 1.2) / 0.28; const dy = (lat + 0.35) / 0.12;
    if (dx * dx + dy * dy < 1) colour = mix([20, 30, 110], colour, dx * dx + dy * dy);
    const streak = fbm(x * 6, y * 20, z * 6, 82, 3);
    return mix(colour, [230, 240, 255], smoothstep(0.68, 0.8, streak) * 0.8);
  },
  moon(x, y, z) {
    const n = fbm(x * 4, y * 4, z * 4, 91);
    const maria = smoothstep(0.5, 0.6, fbm(x * 1.6, y * 1.6, z * 1.6, 92));
    return mix(mix([110, 110, 112], [206, 204, 200], n), [70, 70, 74], maria * 0.55);
  },
};

/** The colour that tints the grey moon picture, for each moon. */
const MOON_TINT = {
  moon: '#ffffff', phobos: '#b09a88', deimos: '#c2ad98',
  io: '#ffd65a', europa: '#f2e2c8', ganymede: '#c4b49c', callisto: '#8c8078',
  tethys: '#f0eeea', dione: '#e6e4e0', rhea: '#d8d4cc', titan: '#e8a040',
  miranda: '#cfcac4', ariel: '#d8d4cc', umbriel: '#8e8a86', titania: '#cbbfb2', oberon: '#b8aa9c',
  triton: '#e6c8c0',
};

/** A body's surface painted as an equirectangular picture (its north at the top), from `SURFACES`. */
export function paintSurface(context, width, height, id) {
  const surface = SURFACES[id] || SURFACES.moon;
  const picture = context.createImageData(width, height);
  const data = picture.data;
  for (let j = 0; j < height; j += 1) {
    const lat = Math.PI * (0.5 - (j + 0.5) / height);
    const y = Math.sin(lat);
    const r = Math.cos(lat);
    for (let i = 0; i < width; i += 1) {
      const lon = 2 * Math.PI * ((i + 0.5) / width) - Math.PI;
      const [cr, cg, cb] = surface(r * Math.cos(lon), y, r * Math.sin(lon));
      const k = (j * width + i) * 4;
      data[k] = cr;
      data[k + 1] = cg;
      data[k + 2] = cb;
      data[k + 3] = 255;
    }
  }
  context.putImageData(picture, 0, 0);
}

/** Saturn's rings across their width as a strip of colour and see-through: inner edge on the left. */
function paintRings(context, width, height, body) {
  const { inner, outer, bands } = body.rings;
  const picture = context.createImageData(width, height);
  for (let i = 0; i < width; i += 1) {
    const r = inner + ((i + 0.5) / width) * (outer - inner);
    const band = bands.find(([from, to]) => r >= from && r < to) || bands[bands.length - 1];
    const ringlets = 0.75 + 0.25 * noise3(r / 900, 0.5, 0.5, 7) + 0.1 * (noise3(r / 160, 0.5, 0.5, 8) - 0.5);
    const alpha = Math.min(1, band[2] * ringlets);
    const shade = 0.85 + 0.15 * noise3(r / 2000, 1.5, 0.5, 9);
    for (let j = 0; j < height; j += 1) {
      const k = (j * width + i) * 4;
      picture.data[k] = 226 * shade;
      picture.data[k + 1] = 206 * shade;
      picture.data[k + 2] = 168 * shade;
      picture.data[k + 3] = alpha * 255;
    }
  }
  context.putImageData(picture, 0, 0);
}

/** A ring whose picture runs across it, inner edge to outer, laid in its own x-z plane. */
function ringGeometry(THREE, inner, outer, segments = 128) {
  const geometry = new THREE.RingGeometry(inner, outer, segments, 1);
  const position = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  for (let i = 0; i < position.count; i += 1) {
    const r = Math.hypot(position.getX(i), position.getY(i));
    uv.setXY(i, (r - inner) / (outer - inner), 0.5);
  }
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}

// --------------------------------------------------------------- the Sun

const SUN_VERTEX = /* glsl */`
  varying vec3 vNormal;
  varying vec3 vView;
  varying vec3 vSpot;
  void main() {
    vSpot = normal;
    vec4 seen = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vView = -seen.xyz;
    gl_Position = projectionMatrix * seen;
  }
`;

const SUN_FRAGMENT = /* glsl */`
  uniform float uTime;
  varying vec3 vNormal;
  varying vec3 vView;
  varying vec3 vSpot;
  float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noise(vec3 x) {
    vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  void main() {
    vec3 p = normalize(vSpot);
    float cells = noise(p * 26.0 + vec3(0.0, uTime * 0.18, 0.0)) * 0.6 + noise(p * 61.0 - vec3(uTime * 0.11)) * 0.4;
    float spots = smoothstep(0.78, 0.84, noise(p * 4.0 + vec3(3.1, 0.0, uTime * 0.01)));
    float mu = clamp(dot(normalize(vNormal), normalize(vView)), 0.0, 1.0);
    float limb = 0.35 + 0.65 * pow(mu, 0.45);
    vec3 hot = vec3(1.0, 0.95, 0.78);
    vec3 warm = vec3(1.0, 0.62, 0.16);
    vec3 colour = mix(warm, hot, smoothstep(0.25, 0.85, cells) * 0.85 + 0.15 * mu);
    colour *= limb * (1.0 - 0.45 * spots);
    gl_FragColor = vec4(colour * 1.15, 1.0);
  }
`;

/** A soft glow, painted as a disc fading out, for the Sun and the light. */
function paintGlow(context, width, height, stops) {
  const g = context.createRadialGradient(width / 2, height / 2, 0, width / 2, height / 2, width / 2);
  for (const [at, colour] of stops) g.addColorStop(at, colour);
  context.clearRect(0, 0, width, height);
  context.fillStyle = g;
  context.fillRect(0, 0, width, height);
}

// --------------------------------------------------------------- labels

/** A label on a card: its name large, two lines beneath. */
function paintLabel(context, width, height, { name, lines, colour }) {
  context.clearRect(0, 0, width, height);
  context.fillStyle = 'rgba(19, 12, 34, 0.82)';
  context.beginPath();
  context.roundRect(6, 6, width - 12, height - 12, 28);
  context.fill();
  context.fillStyle = colour;
  context.fillRect(28, 30, 10, height - 60);
  context.fillStyle = '#ffffff';
  context.textBaseline = 'alphabetic';
  context.font = `800 64px ${FONT}`;
  context.fillText(name, 60, 88);
  context.fillStyle = '#d9d3e8';
  context.font = `500 38px ${FONT}`;
  lines.forEach((line, i) => context.fillText(line, 60, 144 + i * 48));
}

/** The ring that marks where a planet too small to see is: drawn on a picture. */
function paintHalo(context, width, height, colour) {
  context.clearRect(0, 0, width, height);
  const c = width / 2;
  context.strokeStyle = colour;
  context.lineWidth = width * 0.035;
  context.globalAlpha = 0.95;
  context.beginPath();
  context.arc(c, c, width * 0.4, 0, Math.PI * 2);
  context.stroke();
  context.lineWidth = width * 0.02;
  context.globalAlpha = 0.5;
  for (let i = 0; i < 4; i += 1) {
    const a = (i * Math.PI) / 2;
    context.beginPath();
    context.moveTo(c + Math.cos(a) * width * 0.43, c + Math.sin(a) * width * 0.43);
    context.lineTo(c + Math.cos(a) * width * 0.49, c + Math.sin(a) * width * 0.49);
    context.stroke();
  }
  context.globalAlpha = 1;
}

// --------------------------------------------------------------- the line

/**
 * The walk drawn. `sun` is what the session holds: its origin on the ground
 * under the Sun, -Z along the line. `world` is everything else, in the
 * scene's own axes: each planet's post (`planets[i].holder`, placed by
 * `layOut`), the beacon over the next, and the light on its way.
 */
export class SolarLine {
  constructor(THREE, { walk = 'km' } = {}) {
    this.THREE = THREE;
    this.sun = new THREE.Group();
    this.sun.name = 'quar-sun';
    this.world = new THREE.Group();
    this.world.name = 'quar-solar-line';
    this.time = 0;
    this.textures = new Map();
    this.materials = {
      post: new THREE.MeshLambertMaterial({ color: 0x6f6a7c }),
      plate: new THREE.MeshLambertMaterial({ color: 0x2a2236 }),
      brass: new THREE.MeshLambertMaterial({ color: 0xc8a25a }),
    };
    this.sunlight = new THREE.DirectionalLight(0xfff4e0, 2.4);
    this.world.add(this.sunlight, this.sunlight.target);
    this.makeSun();
    this.makeBeacon();
    this.makeSpark();
    this.planets = [];
    this.setWalk(walk);
  }

  /** The walk changed: every size and distance made again at the new scale. */
  setWalk(walk) {
    this.scale = new WalkScale(walk);
    this.sizeSun();
    for (const planet of this.planets) {
      this.world.remove(planet.holder);
      planet.holder.traverse((part) => {
        if (part.geometry) part.geometry.dispose();
      });
      // Its label and halo are pictures of its own; the rest it shares.
      planet.label.material.map.dispose();
      planet.halo.material.map.dispose();
    }
    this.planets = BODIES.slice(1).map((body, i) => this.makePlanet(body, i + 1));
  }

  // ------------------------------------------------------------- making

  makeSun() {
    const THREE = this.THREE;
    this.sunUniforms = { uTime: { value: 0 } };
    this.sunBall = new THREE.Mesh(
      new THREE.SphereGeometry(1, 64, 32),
      new THREE.ShaderMaterial({ uniforms: this.sunUniforms, vertexShader: SUN_VERTEX, fragmentShader: SUN_FRAGMENT }),
    );
    this.sunBall.name = 'the-sun';
    this.sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: texture(THREE, 256, 256, (c, w, h) => paintGlow(c, w, h, [
        [0, 'rgba(255, 210, 120, 0.9)'], [0.25, 'rgba(255, 170, 60, 0.45)'], [0.5, 'rgba(255, 130, 40, 0.12)'], [1, 'rgba(255, 110, 30, 0)'],
      ])),
      ...asLight(THREE),
    }));
    this.sunGlow.renderOrder = 5;
    this.pedestal = new THREE.Group();
    const column = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 24), this.materials.post);
    column.name = 'column';
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.03, 40), this.materials.plate);
    foot.position.y = 0.015;
    const cradle = new THREE.Mesh(new THREE.TorusGeometry(1, 0.06, 10, 48), this.materials.brass);
    cradle.rotation.x = Math.PI / 2;
    cradle.name = 'cradle';
    this.pedestal.add(column, foot, cradle);
    // The way the planets go: a brass arrow at the foot of the pedestal.
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.22);
    shape.lineTo(-0.06, 0.12);
    shape.lineTo(-0.02, 0.12);
    shape.lineTo(-0.02, 0);
    shape.lineTo(0.02, 0);
    shape.lineTo(0.02, 0.12);
    shape.lineTo(0.06, 0.12);
    shape.closePath();
    // Laid flat facing up, its tip along -Z.
    const arrow = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), this.materials.brass);
    arrow.position.set(0, 0.032, -0.2);
    this.pedestal.add(arrow);
    this.sunLabel = this.makeLabel(BODIES[0]);
    this.sun.add(this.pedestal, this.sunBall, this.sunGlow, this.sunLabel);
  }

  sizeSun() {
    const r = this.scale.size(BODIES[0]) / 2;
    this.sunRadius = r;
    this.sunCentre = Math.max(POST, r + 0.3);
    this.sunBall.scale.setScalar(r);
    this.sunBall.position.y = this.sunCentre;
    this.sunGlow.scale.setScalar(r * 5.5);
    this.sunGlow.position.y = this.sunCentre;
    const column = this.pedestal.getObjectByName('column');
    const top = this.sunCentre - r * 0.82;
    column.scale.set(0.035, top, 0.035);
    column.position.y = top / 2;
    const cradle = this.pedestal.getObjectByName('cradle');
    cradle.scale.setScalar(r * 0.58);
    cradle.position.y = top;
    this.paintLabelOf(this.sunLabel, BODIES[0]);
    this.sunLabel.position.y = this.sunCentre + r * 1.4 + 0.06;
  }

  makeLabel(body) {
    const THREE = this.THREE;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, toneMapped: false }));
    sprite.renderOrder = 8;
    sprite.scale.set(0.36, 0.135, 1);
    // Grows upwards from where it stands.
    sprite.center.set(0.5, 0);
    sprite.name = `label-${body.id}`;
    return sprite;
  }

  paintLabelOf(sprite, body) {
    const lines = [`${lengthWords(this.scale.size(body))} across`];
    if (body.au > 0) lines.push(`${lengthWords(this.scale.distance(body))} from the Sun`);
    else lines.push(`The walk to Neptune: ${this.scale.walk.words}`);
    if (sprite.material.map) sprite.material.map.dispose();
    sprite.material.map = texture(this.THREE, 640, 240, (c, w, h) => paintLabel(c, w, h, { name: body.name, lines, colour: body.colour }));
    sprite.material.needsUpdate = true;
  }

  makePlanet(body, index) {
    const THREE = this.THREE;
    const holder = new THREE.Group();
    holder.name = `planet-${body.id}`;
    holder.visible = false;
    const size = this.scale.size(body);
    const r = size / 2;
    const top = POST;
    // The post: a slim column on a round foot, a small cup at its top.
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.014, top, 12), this.materials.post);
    post.position.y = top / 2;
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.11, 0.02, 32), this.materials.plate);
    foot.position.y = 0.01;
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.018, 0.015, 24), this.materials.brass);
    cup.position.y = top + 0.0075;
    holder.add(post, foot, cup);
    // A ring on the ground in its colour.
    const ground = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.6, 64).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: body.colour, transparent: true, opacity: 0.7, depthWrite: false, toneMapped: false }),
    );
    ground.position.y = 0.004;
    holder.add(ground);
    // The planet itself, its true size, just above the cup, tilted on its axis.
    const centre = new THREE.Group();
    centre.position.y = top + 0.035 + r;
    const axis = new THREE.Group();
    axis.rotation.z = THREE.MathUtils.degToRad(body.tilt);
    centre.add(axis);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 16), new THREE.MeshLambertMaterial({ color: body.colour }));
    ball.name = 'true-size';
    axis.add(ball);
    if (body.rings) axis.add(this.ringsOf(body, this.scale.metresPerKm));
    // Its moons at their true sizes and distances, with their orbits drawn faintly.
    const moons = this.moonsOf(body, this.scale.metresPerKm, (moon) => moon.orbitKm * this.scale.metresPerKm);
    for (const moon of moons) (moon.level ? centre : axis).add(moon.orbit);
    // The ring to find it by, the same size on the post whatever the planet.
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: texture(THREE, 128, 128, (c, w, h) => paintHalo(c, w, h, body.colour)),
      transparent: true, depthWrite: false, toneMapped: false,
    }));
    halo.scale.setScalar(Math.max(0.09, size * 2.2));
    halo.renderOrder = 6;
    centre.add(halo);
    holder.add(centre);
    const label = this.makeLabel(body);
    this.paintLabelOf(label, body);
    label.position.y = centre.position.y + Math.max(0.09, size * 2.2) / 2 + 0.03;
    holder.add(label);
    this.world.add(holder);
    return { body, index, holder, centre, axis, ball, halo, label, moons, closeUp: null, shown: false, at: new THREE.Vector3(), seen: 0 };
  }

  /** Saturn's rings, at `perKm` metres a kilometre, in the planet's own axes. */
  ringsOf(body, perKm) {
    const THREE = this.THREE;
    const { inner, outer } = body.rings;
    const map = this.ringPicture || (this.ringPicture = texture(THREE, 512, 4, (c, w, h) => paintRings(c, w, h, body)));
    const rings = new THREE.Mesh(ringGeometry(THREE, inner * perKm, outer * perKm), new THREE.MeshLambertMaterial({
      map, transparent: true, side: THREE.DoubleSide, depthWrite: false,
    }));
    rings.name = 'rings';
    rings.renderOrder = 2;
    return rings;
  }

  /**
   * A planet's moons: each a ball `diameterKm * perKm` across on an arm
   * `orbitOf(moon)` long, in a group (`orbit`) that turns it round, with
   * its path drawn faintly. The Moon goes round level (`level`); Triton
   * the other way, tipped.
   */
  moonsOf(body, perKm, orbitOf, { paths = true, pathOpacity = 0.32 } = {}) {
    const THREE = this.THREE;
    const grey = this.moonPicture();
    return body.moons.map((moon, k) => {
      const orbit = new THREE.Group();
      orbit.name = `orbit-${moon.id}`;
      if (moon.tipped) orbit.rotation.x = THREE.MathUtils.degToRad(moon.tipped);
      const spin = new THREE.Group();
      spin.rotation.y = (k * 2.399963) % (Math.PI * 2);
      orbit.add(spin);
      const radius = orbitOf(moon, k);
      const ball = new THREE.Mesh(
        new THREE.SphereGeometry(Math.max(1e-5, (moon.diameterKm * perKm) / 2), 20, 10),
        new THREE.MeshLambertMaterial({ color: MOON_TINT[moon.id] || '#cccccc', map: grey }),
      );
      ball.name = `moon-${moon.id}`;
      ball.position.x = radius;
      spin.add(ball);
      if (paths) {
        const points = [];
        for (let i = 0; i < 96; i += 1) {
          const a = (i / 96) * Math.PI * 2;
          points.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
        }
        const path = new THREE.LineLoop(
          new THREE.BufferGeometry().setFromPoints(points),
          new THREE.LineBasicMaterial({ color: body.colour, transparent: true, opacity: pathOpacity, depthWrite: false, toneMapped: false }),
        );
        orbit.add(path);
      }
      // Radians a second, at an hour a second.
      const speed = ((Math.PI * 2) / (moon.days * 86400)) * MOONS_FASTER * (moon.backwards ? -1 : 1);
      return { moon, orbit, spin, ball, radius, speed, level: Boolean(moon.level) };
    });
  }

  /** The grey picture every moon is tinted from. */
  moonPicture() {
    if (!this.greyMoon) this.greyMoon = texture(this.THREE, 128, 64, (c, w, h) => paintSurface(c, w, h, 'moon'));
    return this.greyMoon;
  }

  /** A body's surface as a picture, painted the first time it is wanted. */
  surfaceOf(id) {
    if (!this.textures.has(id)) this.textures.set(id, texture(this.THREE, 256, 128, (c, w, h) => paintSurface(c, w, h, id)));
    return this.textures.get(id);
  }

  /** A planet's surface painted ahead of time (the next one, while it is still far off). */
  prepare(index) {
    const planet = this.planets[index - 1];
    if (!planet || planet.painted) return;
    planet.painted = true;
    planet.ball.material.map = this.surfaceOf(planet.body.id);
    planet.ball.material.color.set('#ffffff');
    planet.ball.material.needsUpdate = true;
  }

  /**
   * The close-up beside a planet's post: the planet magnified to `CLOSE_UP`
   * across, its rings at the same magnification, its moons the same but
   * drawn nearer than they go round.
   */
  closeUpOf(planet) {
    if (planet.closeUp) return planet.closeUp;
    const THREE = this.THREE;
    const body = planet.body;
    const perKm = CLOSE_UP / body.diameterKm;
    const R = CLOSE_UP / 2;
    const group = new THREE.Group();
    group.name = `close-up-${body.id}`;
    group.position.fromArray(CLOSE_UP_AT);
    const axis = new THREE.Group();
    axis.rotation.z = THREE.MathUtils.degToRad(body.tilt);
    group.add(axis);
    this.prepare(planet.index);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(R, 64, 32), new THREE.MeshLambertMaterial({ map: this.surfaceOf(body.id) }));
    ball.name = 'close-up';
    axis.add(ball);
    let outside = R * 1.7;
    if (body.rings) {
      axis.add(this.ringsOf(body, perKm));
      outside = body.rings.outer * perKm * 1.12;
    }
    const moons = this.moonsOf(body, perKm, (moon, k) => outside + k * R * 0.9, { pathOpacity: 0.22 });
    for (const moon of moons) (moon.level ? group : axis).add(moon.orbit);
    // How many times larger, under it.
    const times = CLOSE_UP / this.scale.size(body);
    const note = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, toneMapped: false }));
    note.material.map = texture(THREE, 640, 128, (c, w, h) => {
      c.clearRect(0, 0, w, h);
      c.fillStyle = 'rgba(19, 12, 34, 0.78)';
      c.beginPath();
      c.roundRect(4, 4, w - 8, h - 8, 24);
      c.fill();
      c.fillStyle = '#ffffff';
      c.font = `700 40px ${FONT}`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(`${Math.round(times).toLocaleString('en-GB')} times larger`, w / 2, body.moons.length ? 44 : h / 2);
      if (body.moons.length) {
        c.fillStyle = '#d9d3e8';
        c.font = `500 30px ${FONT}`;
        c.fillText(`${body.moons.length === 1 ? 'Its moon' : 'Its moons'} drawn nearer than ${body.moons.length === 1 ? 'it goes' : 'they go'} round`, w / 2, 90);
      }
    });
    note.scale.set(0.3, 0.06, 1);
    note.position.y = -Math.max(outside, R) - 0.06;
    note.renderOrder = 8;
    group.add(note);
    group.visible = false;
    planet.holder.add(group);
    planet.closeUp = { group, axis, ball, moons, times };
    return planet.closeUp;
  }

  makeBeacon() {
    const THREE = this.THREE;
    this.beacon = new THREE.Group();
    this.beacon.name = 'beacon';
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 1, 16, 1, true).translate(0, 0.5, 0),
      new THREE.ShaderMaterial({
        uniforms: { uColour: { value: new THREE.Color('#ffffff') } },
        vertexShader: 'varying float vUp; void main() { vUp = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'uniform vec3 uColour; varying float vUp; void main() { float a = (1.0 - vUp) * (1.0 - vUp) * 0.85; gl_FragColor = vec4(uColour * a, 1.0); }',
        side: THREE.DoubleSide,
        ...asLight(THREE),
      }),
    );
    beam.name = 'beam';
    beam.renderOrder = 4;
    this.beam = beam;
    // A glow where the planet is, at its post's height: the beam says where, the glow what.
    this.beaconGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: texture(THREE, 128, 128, (c, w, h) => paintGlow(c, w, h, [
        [0, 'rgba(255, 255, 255, 1)'], [0.18, 'rgba(255, 255, 255, 0.75)'], [0.45, 'rgba(255, 255, 255, 0.18)'], [1, 'rgba(255, 255, 255, 0)'],
      ])),
      ...asLight(THREE),
      depthTest: false,
    }));
    this.beaconGlow.renderOrder = 10;
    this.beacon.add(beam, this.beaconGlow);
    this.beacon.visible = false;
    this.world.add(this.beacon);
  }

  makeSpark() {
    const THREE = this.THREE;
    this.spark = new THREE.Group();
    this.spark.name = 'light';
    const glow = texture(THREE, 128, 128, (c, w, h) => paintGlow(c, w, h, [
      [0, 'rgba(255, 255, 255, 1)'], [0.12, 'rgba(255, 246, 210, 0.9)'], [0.35, 'rgba(255, 220, 140, 0.3)'], [1, 'rgba(255, 200, 100, 0)'],
    ]));
    this.sparkParts = [];
    for (let i = 0; i < 6; i += 1) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, ...asLight(THREE), depthTest: false }));
      sprite.material.opacity = 1 - i / 6;
      sprite.renderOrder = 11;
      this.sparkParts.push(sprite);
      this.spark.add(sprite);
    }
    this.spark.visible = false;
    this.world.add(this.spark);
  }

  // ------------------------------------------------------------- each frame

  /**
   * Where everything goes this frame. `line`: `sunAt` (the ground under the
   * Sun, a Vector3), `way` (a level unit Vector3 along the line), `ground`
   * (the ground's height near the camera), `mapAt(metres)` (the point that
   * far along the line by the map, [x, y, z], or null). `eye` is the
   * camera's place. Returns each planet's distance from the eye along the
   * ground, in metres.
   */
  layOut(line, eye) {
    const THREE = this.THREE;
    this.line = line;
    const far = [0];
    const sunCentre = new THREE.Vector3().copy(line.sunAt);
    sunCentre.y += this.sunCentre;
    this.sunlight.position.copy(sunCentre);
    this.sunlight.target.position.copy(sunCentre).add(line.way);
    far[0] = Math.hypot(eye.x - line.sunAt.x, eye.z - line.sunAt.z);
    for (const planet of this.planets) {
      this.pointAlong(this.scale.distance(planet.body), planet.at);
      planet.holder.position.copy(planet.at);
      planet.holder.rotation.set(0, Math.atan2(-line.way.x, -line.way.z), 0);
      const distance = Math.hypot(eye.x - planet.at.x, eye.z - planet.at.z);
      planet.distance = distance;
      planet.holder.visible = distance < DRAWN_WITHIN;
      far.push(distance);
    }
    return far;
  }

  /** The point `metres` along the line on the ground: by the tracking near the Sun, by the map further off, and between, both. */
  pointAlong(metres, out = new this.THREE.Vector3()) {
    const line = this.line;
    out.copy(line.sunAt).addScaledVector(line.way, metres);
    const onTheMap = line.mapAt ? line.mapAt(metres) : null;
    const share = onTheMap ? smoothstep(MAP_FROM, MAP_FULL, metres) : 0;
    if (share > 0) {
      out.x += (onTheMap[0] - out.x) * share;
      out.z += (onTheMap[2] - out.z) * share;
    }
    out.y = line.sunAt.y + (line.ground - line.sunAt.y) * smoothstep(MAP_FROM, MAP_FULL, metres);
    return out;
  }

  /**
   * The frame's motion: the Sun's surface, the moons going round, the
   * close-ups of the planets `near` (indices), the beacon over `next`, and
   * the light `lightOut` metres down the line (null: none).
   */
  update(dt, { camera, eye, near = [], next = null, lightOut = null }) {
    this.time += dt;
    this.sunUniforms.uTime.value = this.time;
    for (const planet of this.planets) {
      const spinning = planet.holder.visible;
      if (!spinning) continue;
      for (const moon of planet.moons) moon.spin.rotation.y += moon.speed * dt;
      const shown = near.includes(planet.index);
      if (shown) this.closeUpOf(planet);
      if (planet.closeUp) {
        planet.closeUp.group.visible = shown;
        if (shown) {
          // Its own turn at an hour a second: the Earth once in 24 s, Jupiter in 10.
          const hours = DAY_HOURS[planet.body.id];
          planet.closeUp.ball.rotation.y += ((Math.PI * 2) / (hours * 3600)) * MOONS_FASTER * dt;
          for (const moon of planet.closeUp.moons) moon.spin.rotation.y += moon.speed * dt;
        }
      }
      // A label that can be read from where it is seen: as large on the screen
      // from 2.2 m on, out to 30 m. Further off, the next planet has its beacon.
      const seen = Math.max(0.6, planet.distance ?? 1);
      const grown = Math.min(8, Math.max(0.45, seen / 2.2));
      planet.label.scale.set(0.36 * grown, 0.135 * grown, 1);
      planet.label.visible = seen < 30;
    }
    const sunSeen = this.line ? Math.hypot(eye.x - this.line.sunAt.x, eye.z - this.line.sunAt.z) : 1;
    const k = Math.min(3, Math.max(1, sunSeen / 2.2));
    this.sunLabel.scale.set(0.36 * k, 0.135 * k, 1);
    this.showBeacon(camera, eye, next);
    this.showLight(eye, lightOut);
  }

  showBeacon(camera, eye, next) {
    const planet = next ? this.planets[next - 1] : null;
    if (!planet || !this.line) {
      this.beacon.visible = false;
      return;
    }
    const at = planet.at;
    const away = new this.THREE.Vector3(at.x - eye.x, 0, at.z - eye.z);
    const distance = away.length();
    // Nearer than this, the post and its label are plain to see.
    if (distance < BEACON_FROM) {
      this.beacon.visible = false;
      return;
    }
    const k = Math.min(1, BEACON_MOST / distance);
    this.beacon.visible = true;
    this.beacon.position.set(eye.x + (at.x - eye.x) * k, eye.y + (at.y - eye.y) * k, eye.z + (at.z - eye.z) * k);
    this.beacon.scale.setScalar(k);
    // About two thirds of a degree wide, and tall enough to stand out over a street.
    const width = Math.max(0.06, distance * 0.012);
    this.beam.scale.set(width, Math.max(6, distance * 0.12), width);
    this.beam.material.uniforms.uColour.value.set(planet.body.colour).lerp(WHITE, 0.35);
    this.beaconGlow.material.color.set(planet.body.colour).lerp(WHITE, 0.3);
    this.beaconGlow.position.y = POST;
    this.beaconGlow.scale.setScalar(distance * 0.025);
    // Within 25 m its post and label are there to see.
    this.beaconGlow.visible = distance > 25;
  }

  showLight(eye, lightOut) {
    if (lightOut === null || !this.line || lightOut > this.scale.walk.metres * 1.05) {
      this.spark.visible = false;
      return;
    }
    const THREE = this.THREE;
    const at = this.pointAlong(lightOut, new THREE.Vector3());
    const distance = Math.hypot(at.x - eye.x, at.y + POST - eye.y, at.z - eye.z);
    if (distance > BEACON_MOST || lightOut < this.sunRadius) {
      this.spark.visible = false;
      return;
    }
    this.spark.visible = true;
    // As large on the screen as a fingertip at arm's length, or a hand's width near by.
    const size = Math.max(0.07, distance * 0.025);
    const height = at.y + POST + 0.04;
    this.sparkParts.forEach((sprite, i) => {
      const back = i * size * 0.45;
      sprite.position.set(at.x - this.line.way.x * back, height, at.z - this.line.way.z * back);
      sprite.scale.setScalar(size * (1 - i * 0.12));
    });
    this.lightAt = at;
  }

  /** Everything this draws made ready behind the start screen: every shader compiled and drawn once. */
  warmUp(renderer, scene, camera) {
    const THREE = this.THREE;
    const was = { sun: this.sun.visible, world: this.world.visible, position: this.sun.position.clone() };
    camera.updateMatrixWorld();
    const ahead = new THREE.Vector3(0, -1.2, -3).applyMatrix4(camera.matrixWorld);
    this.sun.position.copy(ahead);
    this.sun.visible = true;
    this.world.visible = true;
    const shown = this.planets.map((planet) => planet.holder.visible);
    for (const planet of this.planets) {
      planet.holder.visible = true;
      planet.holder.position.copy(ahead);
    }
    this.beacon.visible = true;
    this.beacon.position.copy(ahead);
    this.spark.visible = true;
    this.spark.position.set(0, 0, 0);
    for (const planet of this.planets) this.prepare(planet.index);
    const close = this.closeUpOf(this.planets[2]);
    close.group.visible = true;
    renderer.compile(scene, camera);
    renderer.render(scene, camera);
    close.group.visible = false;
    this.planets.forEach((planet, i) => {
      planet.holder.visible = shown[i];
    });
    this.beacon.visible = false;
    this.spark.visible = false;
    this.sun.position.copy(was.position);
    this.sun.visible = was.sun;
    this.world.visible = was.world;
    renderer.clear();
  }

  /** The pictures painted again (after the graphics context was lost and came back). */
  repaint() {
    const again = (part) => {
      const map = part.material && part.material.map;
      if (map && map.userData.repaint) map.userData.repaint();
    };
    this.sun.traverse(again);
    this.world.traverse(again);
  }

  state() {
    return {
      walk: this.scale.walk.id,
      sunSize: this.scale.size(BODIES[0]),
      sunCentre: this.sunCentre,
      planets: this.planets.map((planet) => ({
        id: planet.body.id,
        at: planet.at.toArray(),
        shown: planet.holder.visible,
        size: planet.ball.geometry.parameters.radius * 2,
        closeUp: Boolean(planet.closeUp && planet.closeUp.group.visible),
        painted: Boolean(planet.painted),
      })),
      beacon: this.beacon.visible,
      light: this.spark.visible ? this.lightAt.toArray() : null,
    };
  }
}

const WHITE = { r: 1, g: 1, b: 1 };

/**
 * Hours in each planet's own turn (sidereal), for the close-up's spin at an
 * hour a second. Venus and Uranus turn backwards by their tilt, over 90
 * degrees, not by their hours.
 */
const DAY_HOURS = {
  mercury: 1407.6, venus: 5832.5, earth: 23.93, mars: 24.62, jupiter: 9.93, saturn: 10.56, uranus: 17.24, neptune: 16.11,
};

// --------------------------------------------------------------- what is placed with

/** The ring to place the Sun with: as wide as the Sun's foot, an arrow the way the planets will go. */
export function sunMark(THREE) {
  const group = new THREE.Group();
  group.name = 'sun-mark';
  const material = new THREE.MeshBasicMaterial({ color: 0xffd27a, side: THREE.DoubleSide, transparent: true, opacity: 0.9, toneMapped: false });
  group.add(new THREE.Mesh(new THREE.RingGeometry(0.2, 0.235, 56).rotateX(-Math.PI / 2), material));
  group.add(new THREE.Mesh(new THREE.CircleGeometry(0.035, 24).rotateX(-Math.PI / 2), material));
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.5);
  shape.lineTo(-0.07, -0.38);
  shape.lineTo(-0.025, -0.38);
  shape.lineTo(-0.025, -0.27);
  shape.lineTo(0.025, -0.27);
  shape.lineTo(0.025, -0.38);
  shape.lineTo(0.07, -0.38);
  shape.closePath();
  const arrow = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(Math.PI / 2), material);
  arrow.name = 'way';
  group.add(arrow);
  return group;
}

// --------------------------------------------------------------- pictures for the page

/** A body drawn as a lit disc on a canvas, for its card: its own surface, the light from the left, Saturn with its rings. */
export function drawBody(canvas, body) {
  const c = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  c.clearRect(0, 0, w, h);
  const r = Math.min(w, h) * (body.rings ? 0.26 : 0.42);
  const cx = w / 2;
  const cy = h / 2;
  const ringBack = () => {
    if (!body.rings) return;
    c.save();
    c.translate(cx, cy);
    c.rotate(-0.35);
    c.scale(1, 0.32);
    for (const [from, to, alpha] of body.rings.bands) {
      c.strokeStyle = `rgba(226, 206, 168, ${alpha})`;
      c.lineWidth = ((to - from) / (body.diameterKm / 2)) * r;
      c.beginPath();
      c.arc(0, 0, (((from + to) / 2) / (body.diameterKm / 2)) * r, Math.PI, Math.PI * 2);
      c.stroke();
    }
    c.restore();
  };
  ringBack();
  if (body.id === 'sun') {
    const glow = c.createRadialGradient(cx, cy, r * 0.6, cx, cy, r * 1.25);
    glow.addColorStop(0, 'rgba(255, 180, 60, 0.8)');
    glow.addColorStop(1, 'rgba(255, 140, 40, 0)');
    c.fillStyle = glow;
    c.fillRect(0, 0, w, h);
    const face = c.createRadialGradient(cx, cy, 0, cx, cy, r);
    face.addColorStop(0, '#fff4c8');
    face.addColorStop(0.7, '#ffc24a');
    face.addColorStop(1, '#f08a20');
    c.fillStyle = face;
    c.beginPath();
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.fill();
    return;
  }
  // The surface, seen from the side: each pixel of the disc from the sphere's point there.
  const surface = SURFACES[body.id] || SURFACES.moon;
  const size = Math.ceil(r * 2);
  const picture = c.createImageData(size, size);
  const tilt = (body.tilt * Math.PI) / 180;
  const ct = Math.cos(tilt);
  const st = Math.sin(tilt);
  for (let j = 0; j < size; j += 1) {
    for (let i = 0; i < size; i += 1) {
      const x = (i + 0.5 - r) / r;
      const y = (r - j - 0.5) / r;
      const rr = x * x + y * y;
      if (rr > 1) continue;
      const z = Math.sqrt(1 - rr);
      // Turned by the axis's tilt about the line of sight, and a little round.
      const px = x * ct + y * st;
      const py = -x * st + y * ct;
      const [cr, cg, cb] = surface(px * 0.8 + z * 0.6, py, z * 0.8 - px * 0.6);
      const lit = Math.max(0.12, (-x * 0.75 + z * 0.66));
      const edge = Math.min(1, (1 - Math.sqrt(rr)) * r);
      const k = (j * size + i) * 4;
      picture.data[k] = cr * lit;
      picture.data[k + 1] = cg * lit;
      picture.data[k + 2] = cb * lit;
      picture.data[k + 3] = 255 * edge;
    }
  }
  const spare = document.createElement('canvas');
  spare.width = size;
  spare.height = size;
  spare.getContext('2d').putImageData(picture, 0, 0);
  c.drawImage(spare, cx - r, cy - r);
  if (body.rings) {
    c.save();
    c.translate(cx, cy);
    c.rotate(-0.35);
    c.scale(1, 0.32);
    for (const [from, to, alpha] of body.rings.bands) {
      c.strokeStyle = `rgba(226, 206, 168, ${alpha})`;
      c.lineWidth = ((to - from) / (body.diameterKm / 2)) * r;
      c.beginPath();
      c.arc(0, 0, (((from + to) / 2) / (body.diameterKm / 2)) * r, 0, Math.PI);
      c.stroke();
    }
    c.restore();
  }
}

/** A passport's stamp for a planet: round, in its colour, with its name and the day; a dashed ring where it is still to visit. */
export function drawStamp(canvas, body, day) {
  const c = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  c.clearRect(0, 0, w, h);
  const cx = w / 2;
  const cy = h / 2;
  const r = Math.min(w, h) * 0.44;
  if (!day) {
    c.strokeStyle = 'rgba(238, 240, 255, 0.35)';
    c.setLineDash([6, 6]);
    c.lineWidth = 3;
    c.beginPath();
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.stroke();
    c.setLineDash([]);
    return;
  }
  c.save();
  c.translate(cx, cy);
  c.rotate(((body.name.length * 37) % 25 - 12) * (Math.PI / 180));
  c.strokeStyle = body.colour;
  c.fillStyle = body.colour;
  c.lineWidth = 5;
  c.beginPath();
  c.arc(0, 0, r, 0, Math.PI * 2);
  c.stroke();
  c.lineWidth = 2;
  c.beginPath();
  c.arc(0, 0, r * 0.8, 0, Math.PI * 2);
  c.stroke();
  c.beginPath();
  c.arc(0, -r * 0.18, r * 0.24, 0, Math.PI * 2);
  c.fill();
  if (body.rings) {
    c.lineWidth = 3;
    c.beginPath();
    c.ellipse(0, -r * 0.18, r * 0.42, r * 0.11, -0.3, 0, Math.PI * 2);
    c.stroke();
  }
  c.font = `800 ${Math.round(r * 0.26)}px ${FONT}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(body.name.toUpperCase(), 0, r * 0.3);
  c.font = `600 ${Math.round(r * 0.15)}px ${FONT}`;
  c.fillText(day, 0, r * 0.56);
  c.restore();
}

// --------------------------------------------------------------- sounds

/** The walk's sounds, made by the browser as they play (Web Audio), once woken by a tap. */
export class SolarSounds {
  constructor() {
    this.context = null;
    this.on = true;
  }

  wake() {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    if (!this.context) {
      this.context = new Context();
      this.out = this.context.createDynamicsCompressor();
      this.out.connect(this.context.destination);
    }
    if (this.context.state === 'suspended') this.context.resume();
  }

  get running() {
    return this.on && this.context && this.context.state === 'running';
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

  noise(start, length, { volume = 0.2, from = 800, to = 800, q = 4 } = {}) {
    const c = this.context;
    const samples = Math.ceil(length * c.sampleRate);
    const buffer = c.createBuffer(1, samples, c.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < samples; i += 1) data[i] = Math.random() * 2 - 1;
    const source = c.createBufferSource();
    source.buffer = buffer;
    const filter = c.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = q;
    filter.frequency.setValueAtTime(from, start);
    filter.frequency.exponentialRampToValueAtTime(to, start + length);
    const gain = c.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(volume, start + Math.min(0.2, length / 3));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    source.connect(filter).connect(gain).connect(this.out);
    source.start(start);
  }

  /** The Sun put down: a low chord swelling. */
  place() {
    if (!this.running) return;
    const t = this.context.currentTime + 0.01;
    [65.4, 98, 130.8, 196, 261.6].forEach((f, i) => this.tone(f, t + i * 0.06, 2.6, { type: i < 2 ? 'triangle' : 'sine', volume: 0.09, attack: 0.5 }));
    this.noise(t, 2.2, { volume: 0.06, from: 300, to: 1400, q: 1.5 });
  }

  /** A planet reached: a bell, lower the further out. */
  reach(index) {
    if (!this.running) return;
    const t = this.context.currentTime + 0.01;
    const base = 1568 / 2 ** (index / 4);
    [1, 2.76, 5.4].forEach((m, i) => this.tone(base * m, t, 2.2 / (i + 1), { volume: 0.16 / (i + 1.4) }));
    this.tone(base * 1.5, t + 0.16, 1.4, { volume: 0.08 });
  }

  /** A stamp in the passport: a soft thud. */
  stamp() {
    if (!this.running) return;
    const t = this.context.currentTime + 0.45;
    this.tone(150, t, 0.18, { type: 'triangle', volume: 0.3, bend: 0.5 });
    this.noise(t, 0.08, { volume: 0.18, from: 1800, to: 500, q: 1.5 });
  }

  /** Light sent, or arriving: a shimmer rising. */
  shimmer() {
    if (!this.running) return;
    const t = this.context.currentTime + 0.01;
    for (let i = 0; i < 6; i += 1) this.tone(1760 * 1.122 ** i, t + i * 0.05, 0.6, { volume: 0.05 });
    this.noise(t, 0.6, { volume: 0.04, from: 4000, to: 9000, q: 3 });
  }

  /** Beaten the light there: a bright rising triad. */
  beat() {
    if (!this.running) return;
    const t = this.context.currentTime + 0.5;
    [784, 988, 1175, 1568].forEach((f, i) => this.tone(f, t + i * 0.09, 0.7, { type: 'triangle', volume: 0.1 }));
  }

  /** Neptune reached: the walk done. */
  done() {
    if (!this.running) return;
    const t = this.context.currentTime + 0.8;
    [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => this.tone(f, t + i * 0.14, 0.9, { type: 'triangle', volume: 0.1 }));
  }
}
