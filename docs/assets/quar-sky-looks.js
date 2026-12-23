/**
 * The sky demo's looks, drawn where the sky module (quar-sky.js) finds the
 * sky in the camera's picture, in three groups:
 *
 * - Night: a clear night sky with the Milky Way, and the Moon, northern
 *   lights, shooting stars and a ringed planet as the page switches them
 *   on. The rest of the picture is darkened and turned a little blue, as a
 *   film darkens a day for night.
 * - Weather, one at a time: snow from a grey winter sky, settling on the
 *   ground the model finds; a storm, with rain, splashes and lightning that
 *   lights up the street; the clouds clearing to a rainbow.
 * - Flying: hot-air balloons, paper lanterns rising at dusk, an airship.
 *
 * The new skies are one shader (`SKY_LOOKS_GLSL`, drawn by the module's
 * `SkyLayer`), each look weighed by a uniform so that one passes into the
 * next without the real sky showing between them. What flies is drawn
 * through the mask (`SkyMask.apply`): it shows only where the sky is,
 * behind roofs and trees. Rain and snow fall in front of everything.
 *
 * The camera's picture is not in the page's drawing: the engine shows it as
 * a video behind the page's transparent canvas, and the browser's AR draws
 * it itself. So the rest of the picture can only be darkened evenly and
 * have colour added: what the canvas holds (premultiplied) is laid over it.
 *
 * Everything in the sky is far off: it is kept round the camera wherever it
 * goes (`far`), so that it stands in the same directions as the phone
 * moves, and whatever the world's units are. New things appear where the
 * phone points when they are switched on, or when the page asks
 * (`bringHere`).
 */

import { LoadingDots } from './quar-demo.js?v=932b90d81a';
import { pictureTexture } from './quar-shared.js?v=bdd4c19e25';

/** The groups and their parts, in the order the page offers them. */
export const SKY_GROUPS = {
  night: {
    words: 'Night',
    legend: 'In the night sky',
    parts: { moon: 'Moon', aurora: 'Northern lights', meteors: 'Shooting stars', planet: 'Planet' },
    first: ['moon', 'meteors'],
    oneAtATime: false,
  },
  weather: {
    words: 'Weather',
    legend: 'The weather',
    parts: { snow: 'Snow', storm: 'Storm', rainbow: 'Rainbow' },
    first: ['snow'],
    oneAtATime: true,
  },
  flying: {
    words: 'Flying',
    legend: 'In the air',
    parts: { balloons: 'Balloons', lanterns: 'Lanterns', airship: 'Airship' },
    first: ['balloons'],
    oneAtATime: false,
  },
};

const DEG = Math.PI / 180;
/** The Moon's angular radius: about eleven times the real one, as a long lens shows it. */
const MOON_RADIUS = 2.8 * DEG;
/** The planet's angular radius, its rings reaching 2.3 times as far. */
const PLANET_RADIUS = 11 * DEG;
/** How long one look takes to pass into another, in seconds. */
const FADE_S = 1.4;
/** How far off things in the sky are drawn, in the world's units: within the camera's far plane. */
const LIGHTNING_AT = 1500;
/** How far the Milky Way's picture reaches from the galaxy's plane: the sine of its latitude. */
const MILKY_WAY_REACH = 0.45;

const clamp = (v, low, high) => Math.min(high, Math.max(low, v));
const smoothstep = (low, high, v) => {
  const t = clamp((v - low) / (high - low), 0, 1);
  return t * t * (3 - 2 * t);
};

/** A direction from an azimuth (from -Z towards +X) and an elevation, in radians. */
function along(az, el) {
  return [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const scaled = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const plus = (...vs) => vs.reduce((s, v) => [s[0] + v[0], s[1] + v[1], s[2] + v[2]], [0, 0, 0]);
function unit(a) {
  const n = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
}

/** A random number generator that gives the same numbers every time. */
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Where the phone points: the azimuth and elevation of the camera's view.
 * Pointed straight up, the azimuth is where the top of the phone points.
 */
function headingOf(camera) {
  camera.updateMatrixWorld();
  const e = camera.matrixWorld.elements;
  const forward = [-e[8], -e[9], -e[10]];
  let flat = [forward[0], forward[2]];
  if (Math.hypot(flat[0], flat[1]) < 0.25) flat = [e[4], e[6]];
  return { az: Math.atan2(flat[0], -flat[1]), el: Math.asin(clamp(forward[1], -1, 1)) };
}

/** A texture from a canvas `width` by `height` drawn by `paint(context, width, height)`, in sRGB. */
/** How far apart the Moon and the planet are kept: the planet's disc, the Moon's, and a little sky between. */
const MOON_FROM_PLANET = 24 * DEG;

/**
 * Where to put something that should not stand on `other`: `wanted` (a
 * direction), or, if that is too near it, as far away as `MOON_FROM_PLANET`
 * straight away from it (`up` 1 or -1: above or below it where the two are
 * one), its height kept within `heights`; failing that, beside it, on the
 * side of `towards` (an azimuth). [azimuth, elevation].
 */
function besideIt(other, wanted, heights, up, towards) {
  const least = MOON_FROM_PLANET;
  const angles = (v) => [Math.atan2(v[0], -v[2]), Math.asin(clamp(v[1], -1, 1))];
  const c = dot(other, wanted);
  if (c < Math.cos(least)) return angles(wanted);
  let away = plus(wanted, scaled(other, -c));
  if (Math.hypot(away[0], away[1], away[2]) < 1e-4) away = plus([0, up, 0], scaled(other, -other[1] * up));
  away = unit(away);
  const moved = unit(plus(scaled(other, Math.cos(least)), scaled(away, Math.sin(least))));
  const [az, el] = angles(moved);
  const kept = clamp(el, heights[0], heights[1]);
  if (dot(other, along(az, kept)) < Math.cos(least) * 1.001) return [az, kept];
  const [otherAz, otherEl] = angles(other);
  const side = Math.sin(towards - otherAz) >= 0 ? 1 : -1;
  return [otherAz + (side * (least + 2 * DEG)) / Math.max(0.35, Math.cos(otherEl)), clamp(otherEl, heights[0], heights[1])];
}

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

/**
 * Light added to the picture: its colour, already multiplied by its alpha,
 * is added, and the canvas's alpha is left as it is (an additive blend that
 * added to the alpha too would darken the camera's picture under it).
 */
function asLight(THREE) {
  return {
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  };
}

// ------------------------------------------------------------------ the skies

/** Noise worked out from whole numbers, for drawing the Milky Way once: a hash, value noise in two and three dimensions, and their sums (fbm). */
const BAKED_NOISE_GLSL = /* glsl */ `
uint skyMix(uint x) {
  x ^= x >> 16u;
  x *= 0x7feb352du;
  x ^= x >> 15u;
  x *= 0x846ca68bu;
  x ^= x >> 16u;
  return x;
}

// A number from 0 to 1 for a cell (p whole numbers), the same every time.
float cellHash(vec3 p) {
  uvec3 c = uvec3(mod(p, 65536.0));
  return float(skyMix(c.x ^ skyMix(c.y ^ skyMix(c.z + 0x9e3779b9u)))) / 4294967295.0;
}

float skyNoise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = cellHash(vec3(i, 0.0));
  float b = cellHash(vec3(i + vec2(1.0, 0.0), 0.0));
  float c = cellHash(vec3(i + vec2(0.0, 1.0), 0.0));
  float d = cellHash(vec3(i + vec2(1.0, 1.0), 0.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float skyNoise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = p - i;
  vec3 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(cellHash(i), cellHash(i + vec3(1.0, 0.0, 0.0)), u.x),
        mix(cellHash(i + vec3(0.0, 1.0, 0.0)), cellHash(i + vec3(1.0, 1.0, 0.0)), u.x), u.y),
    mix(mix(cellHash(i + vec3(0.0, 0.0, 1.0)), cellHash(i + vec3(1.0, 0.0, 1.0)), u.x),
        mix(cellHash(i + vec3(0.0, 1.0, 1.0)), cellHash(i + vec3(1.0, 1.0, 1.0)), u.x), u.y),
    u.z);
}

float fbm2(vec2 p) {
  float sum = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 5; i++) {
    sum += amp * skyNoise2(p);
    p = mat2(1.62, 1.18, -1.18, 1.62) * p + 7.3;
    amp *= 0.5;
  }
  return sum / 0.96875;
}

float fbm3(vec3 p) {
  float sum = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    sum += amp * skyNoise3(p);
    p = p * 2.03 + vec3(5.1, 1.7, 9.2);
    amp *= 0.5;
  }
  return sum / 0.9375;
}
`;

/**
 * The new skies, and what is laid over the rest of the picture, for the
 * module's `SkyLayer`: `skyColour(direction)` and
 * `groundColour(direction, ground)`. Colours are as shown, premultiplied.
 */
export const SKY_LOOKS_GLSL = /* glsl */ `
uniform float uTime;
uniform float uPixel;
uniform vec4 uLooks;
uniform float uRainbow;
uniform vec4 uNight;
uniform vec3 uMoonDir;
uniform vec3 uMoonRight;
uniform vec3 uMoonUp;
uniform float uMoonSize;
uniform vec3 uMoonSun;
uniform sampler2D uMoonMap;
uniform sampler2D uMilkyWay;
uniform sampler2D uNoise;
uniform vec3 uGalPole;
uniform vec3 uGalCentre;
uniform vec3 uGalSide;
uniform vec3 uPlanetDir;
uniform vec3 uPlanetAxis;
uniform vec3 uPlanetEast;
uniform vec3 uPlanetSun;
uniform float uPlanetSize;
uniform vec4 uMoonlets[3];
uniform vec3 uAuroraRight;
uniform vec3 uAuroraAhead;
uniform vec3 uMeteorFrom[3];
uniform vec3 uMeteorAlong[3];
uniform vec4 uMeteor[3];
uniform vec3 uDuskGlow;
uniform vec2 uWind;
uniform vec3 uFlashDir;
uniform float uFlash;
uniform vec3 uBowCentre;
uniform float uClearing;
uniform float uSnowCover;
uniform float uEyeHeight;

// ---------------------------------------------------------------- noise

// Noise read from a picture of random numbers (uNoise, 256 by 256, four to
// a pixel): a fetch is far cheaper on a phone than hashing whole numbers.

// Four numbers from 0 to 1 for a cell (p whole numbers), the same every time.
vec4 cellHash4(vec3 p) {
  vec2 q = p.xy + p.z * vec2(37.0, 17.0);
  return texelFetch(uNoise, ivec2(mod(q, 256.0)), 0);
}

float cellHash(vec3 p) {
  return cellHash4(p).x;
}

// Value noise, smoothly between whole numbers: one fetch, the picture's own
// interpolation doing the work at a smoothed position.
float skyNoise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  vec2 u = f * f * (3.0 - 2.0 * f);
  return textureLod(uNoise, (i + 0.5 + u) / 256.0, 0.0).y;
}

float fbm2(vec2 p) {
  float sum = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 5; i++) {
    sum += amp * skyNoise2(p);
    p = mat2(1.62, 1.18, -1.18, 1.62) * p + 7.3;
    amp *= 0.5;
  }
  return sum / 0.96875;
}
// Where a direction meets a layer of cloud overhead, kept finite at the horizon.
vec2 cloudPlane(vec3 d, float lift) {
  return d.xz / (max(d.y, 0.0) + lift);
}

// ---------------------------------------------------------------- night

// Each layer of stars is laid its own way round the sky, so that no two line up.
const mat3 STARS_A = mat3(0.643164, 0.508073, -0.572889, -0.364381, 0.861097, 0.354596, 0.673474, -0.019313, 0.738959);
const mat3 STARS_B = mat3(0.999829, 0.013332, -0.012797, 0.018233, -0.598806, 0.800687, 0.003012, -0.800783, -0.598947);
const mat3 STARS_C = mat3(0.999874, 0.012089, -0.010249, 0.005675, -0.876865, -0.480703, -0.014798, 0.480585, -0.876823);

// One layer of stars: at most one in each cell of a grid round the sky. The
// grid is turned its own way for each layer, so that no two line up.
vec3 starLayer(vec3 sight, mat3 turn, float scale, float chance, float bright, float seed) {
  vec3 d = turn * sight;
  vec3 cell = floor(d * scale);
  vec4 r = cellHash4(cell + seed);
  float h = r.x;
  if (h >= chance) return vec3(0.0);
  vec3 off = r.yzw;
  vec3 star = normalize(cell + 0.08 + 0.84 * off);
  float px = length(d - star) / uPixel;
  float m = 1.0 - h / chance;
  float b = bright * (0.05 + 0.95 * m * m * m * m);
  // Low down, through more air, stars twinkle more.
  float shimmer = 0.12 + 0.4 * (1.0 - clamp(d.y * 3.0, 0.0, 1.0));
  float twinkle = 1.0 - shimmer * (0.5 + 0.5 * sin(uTime * (2.1 + 5.3 * off.x) + 37.0 * off.y));
  float size = 0.6 + 0.9 * sqrt(b);
  vec3 tint = mix(vec3(0.70, 0.80, 1.0), vec3(1.0, 0.80, 0.58), off.z * off.z);
  return tint * b * twinkle * exp(-px * px / (size * size));
}

// The Milky Way, from its picture (baked once by milkyWayPicture): its light, and in
// band how much a direction lies in it.
vec3 milkyWay(vec3 d, out float band) {
  band = 0.0;
  float s = dot(d, uGalPole);
  if (abs(s) > ${MILKY_WAY_REACH.toFixed(3)}) return vec3(0.0);
  float l = atan(dot(d, uGalSide), dot(d, uGalCentre));
  float core = exp(-l * l * 2.2);
  float width = 0.10 + 0.09 * core;
  band = exp(-s * s / (width * width));
  return texture2D(uMilkyWay, vec2(l / 6.2831853 + 0.5, s / ${(2 * MILKY_WAY_REACH).toFixed(3)} + 0.5)).rgb * 0.25;
}

// The Moon, gibbous, with its near side as seen from the Earth.
vec3 moonOver(vec3 d, vec3 col, float level) {
  float c = dot(d, uMoonDir);
  if (c <= 0.0 || level <= 0.0) return col;
  float x = dot(d, uMoonRight) / uMoonSize;
  float y = dot(d, uMoonUp) / uMoonSize;
  float r = sqrt(x * x + y * y);
  // Its light in the air round it.
  float out1 = max(r - 1.0, 0.0);
  col += level * vec3(0.38, 0.44, 0.58) * (0.20 * exp(-out1 * 1.5) + 0.06 * exp(-out1 * 0.16));
  if (r > 1.03) return col;
  vec2 uv = vec2(x, y) * 0.5 + 0.5;
  vec4 m = texture2D(uMoonMap, uv);
  float e = 1.5 / 512.0;
  float hx = texture2D(uMoonMap, uv + vec2(e, 0.0)).a - texture2D(uMoonMap, uv - vec2(e, 0.0)).a;
  float hy = texture2D(uMoonMap, uv + vec2(0.0, e)).a - texture2D(uMoonMap, uv - vec2(0.0, e)).a;
  float z = sqrt(max(1.0 - r * r, 0.0));
  vec3 n = normalize(vec3(x, y, z) - vec3(hx, hy, 0.0) * 4.0);
  float mu0 = max(dot(n, uMoonSun), 0.0);
  float mu = max(z, 0.06);
  // The Moon's dust scatters light back: its disc looks flat, its terminator rough.
  float scatter = 2.0 * mu0 / (mu0 + mu);
  float lit = mix(scatter, mu0, 0.3);
  vec3 moon = m.rgb * (lit * 1.12 + 0.025);
  float edge = clamp((1.0 - r) * uMoonSize / uPixel + 0.5, 0.0, 1.0);
  return mix(col, moon, edge * level);
}

float ringDensity(float x) {
  float c = smoothstep(1.24, 1.27, x) * (1.0 - smoothstep(1.51, 1.53, x)) * (0.22 + 0.06 * sin(x * 120.0));
  float b = smoothstep(1.52, 1.55, x) * (1.0 - smoothstep(1.93, 1.95, x)) * (0.72 + 0.16 * sin(x * 90.0) + 0.07 * sin(x * 260.0));
  float a = smoothstep(2.02, 2.04, x) * (1.0 - smoothstep(2.25, 2.27, x)) * (0.55 + 0.1 * sin(x * 150.0));
  a *= 1.0 - 0.9 * exp(-pow((x - 2.2) / 0.005, 2.0));
  return c + b + a;
}

vec3 ringTint(float x) {
  return mix(vec3(0.70, 0.62, 0.50), vec3(0.93, 0.87, 0.75), smoothstep(1.45, 2.05, x)) * (0.92 + 0.08 * sin(x * 47.0));
}

vec3 planetBands(vec3 n) {
  float lat = dot(n, uPlanetAxis);
  float lon = atan(dot(n, cross(uPlanetAxis, uPlanetEast)), dot(n, uPlanetEast)) + uTime * 0.004;
  float t = lat + 0.02 * (fbm2(vec2(lon * 3.0, lat * 20.0)) - 0.5) + 0.006 * sin(lon * 5.0 + lat * 60.0);
  float b1 = 0.5 + 0.5 * sin(t * 24.0);
  float b2 = 0.5 + 0.5 * sin(t * 57.0 + 1.3);
  vec3 col = mix(vec3(0.94, 0.85, 0.66), vec3(0.80, 0.64, 0.43), smoothstep(0.3, 0.85, b1));
  col = mix(col, vec3(0.63, 0.41, 0.27), smoothstep(0.78, 0.97, b2) * (1.0 - smoothstep(0.1, 0.55, abs(t))) * 0.6);
  col = mix(col, vec3(0.56, 0.62, 0.68), smoothstep(0.6, 0.9, abs(t)));
  // A storm, an oval in the southern belts.
  vec2 spot = vec2((mod(lon - 0.8, 6.2831853) - 3.1415927) * 0.5, (lat + 0.33) * 3.0);
  col = mix(col, vec3(0.86, 0.55, 0.40), 0.7 * exp(-dot(spot, spot) * 30.0));
  return col;
}

// A ringed planet, its rings and its planet's shadows on each other, and three of its moons.
vec3 planetOver(vec3 d, vec3 col, float level) {
  if (level <= 0.0) return col;
  float r = uPlanetSize;
  float b = dot(d, uPlanetDir);
  if (b < 0.3) return col;
  float disc = b * b - 1.0 + r * r;
  float rho = asin(r);
  float theta = acos(clamp(b, -1.0, 1.0));
  float cover = clamp((rho - theta) / uPixel + 0.5, 0.0, 1.0);
  float tp = disc > -1e-6 ? b - sqrt(max(disc, 0.0)) : 1e9;

  float dn = dot(d, uPlanetAxis);
  float tr = abs(dn) > 1e-5 ? dot(uPlanetDir, uPlanetAxis) / dn : -1.0;
  vec3 g = d * tr - uPlanetDir;
  float x = length(g) / r;
  float ring = tr > 0.0 ? ringDensity(x) : 0.0;

  vec3 planet = vec3(0.0);
  if (cover > 0.0) {
    vec3 h = d * tp;
    vec3 n = normalize(h - uPlanetDir);
    float ndl = dot(n, uPlanetSun);
    float shade = 1.0;
    float s = dot(uPlanetDir - h, uPlanetAxis) / dot(uPlanetSun, uPlanetAxis);
    if (s > 0.0) shade = 1.0 - 0.85 * clamp(ringDensity(length(h + uPlanetSun * s - uPlanetDir) / r), 0.0, 1.0);
    float lit = pow(max(ndl, 0.0), 0.85) * (0.8 + 0.2 * max(dot(n, -d), 0.0));
    vec3 bands = planetBands(n);
    planet = bands * (lit * shade * 1.05 + 0.012);
    // A thin haze on the lit limb.
    planet += vec3(0.55, 0.62, 0.78) * 0.25 * pow(1.0 - max(dot(n, -d), 0.0), 4.0) * max(ndl, 0.0);
  }
  vec3 ringCol = vec3(0.0);
  float ringCover = 0.0;
  if (ring > 0.0) {
    vec3 q = d * tr;
    vec3 toCentre = uPlanetDir - q;
    float alongSun = dot(toCentre, uPlanetSun);
    float miss = length(toCentre - uPlanetSun * alongSun);
    float inShadow = alongSun > 0.0 ? 1.0 - smoothstep(r * 0.98, r * 1.02, miss) : 0.0;
    float sameSide = step(0.0, dot(uPlanetSun, uPlanetAxis) * dot(-d, uPlanetAxis));
    ringCol = ringTint(x) * (0.55 + 0.5 * sameSide) * (1.0 - 0.92 * inShadow);
    ringCover = clamp(ring, 0.0, 1.0) * 0.9;
  }
  if (tr > 0.0 && tr < tp) {
    col = mix(col, planet, cover * level);
    col = mix(col, ringCol, ringCover * level);
  } else {
    col = mix(col, ringCol, ringCover * level);
    col = mix(col, planet, cover * level);
  }
  for (int i = 0; i < 3; i++) {
    vec4 m = uMoonlets[i];
    float mc = dot(d, m.xyz);
    float ma = acos(clamp(mc, -1.0, 1.0));
    float mr = asin(m.w);
    float moonCover = clamp((mr - ma) / uPixel + 0.5, 0.0, 1.0);
    if (moonCover > 0.0) {
      vec3 local = (d - m.xyz * mc) / m.w;
      vec3 mn = normalize(local + m.xyz * -sqrt(max(1.0 - dot(local, local), 0.0)));
      float l = max(dot(mn, uPlanetSun), 0.0);
      vec3 tone = i == 0 ? vec3(0.82, 0.80, 0.76) : i == 1 ? vec3(0.90, 0.80, 0.62) : vec3(0.92, 0.94, 0.98);
      col = mix(col, tone * (l + 0.02), moonCover * level);
    }
  }
  return col;
}

// Curtains of light standing over the horizon ahead, green low and violet high.
// Where the foot of each curtain of the northern lights runs over the
// ground ahead, at x along it (the plane at a height of 1, a third as wide).
float auroraFoot(float x, float k) {
  float t = uTime;
  if (k < 0.5) return 1.25 + 0.38 * sin(x * 1.1 + t * 0.06) + 0.18 * sin(x * 2.9 - t * 0.11) + 0.1 * sin(x * 6.3 + t * 0.17);
  if (k < 1.5) return 2.3 + 0.45 * sin(x * 0.8 - t * 0.045 + 2.0) + 0.16 * sin(x * 2.3 + t * 0.09);
  return 0.75 + 0.3 * sin(x * 1.5 + t * 0.05 + 4.0) + 0.12 * sin(x * 3.7 - t * 0.12);
}

// The northern lights: three curtains of light, each hanging from a height
// of 1 to about 2.4 along a wavy line over the ground ahead. Each line of
// sight is followed to where it passes through each curtain: there the
// curtain's light is seen, brightest at its sharp foot, green low and
// violet high, in fine rays along it, and brighter where the curtain is
// seen edge on, where it folds.
vec3 aurora(vec3 d) {
  if (d.y < 0.015) return vec3(0.0);
  // Where the line of sight is over the ground, for each unit of height.
  vec2 h = vec2(dot(d, uAuroraRight), dot(d, uAuroraAhead)) / d.y * 0.3;
  if (h.y < 0.05) return vec3(0.0);
  float t = uTime;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    float k = float(i);
    float alt = auroraFoot(h.x * 1.5, k) / h.y;
    alt = auroraFoot(h.x * alt, k) / h.y;
    alt = auroraFoot(h.x * alt, k) / h.y;
    if (alt < 0.96 || alt > 2.6) continue;
    float x = h.x * alt;
    float slope = (auroraFoot(x + 0.02, k) - auroraFoot(x - 0.02, k)) * 25.0;
    float across = abs(h.y - slope * h.x) / (length(h) * sqrt(1.0 + slope * slope));
    float fold = 1.0 / max(across, 0.25);
    float foot = smoothstep(0.96, 1.03, alt);
    float rise = exp(-(alt - 1.0) * 1.7) * (1.0 - smoothstep(1.9, 2.6, alt));
    float rays = 0.3 + 0.7 * skyNoise2(vec2(x * 26.0 + t * 0.25, k * 7.0)) * (0.55 + 0.45 * sin(x * 3.0 - t * 0.5 + k * 2.0));
    vec3 tint = mix(vec3(0.12, 1.0, 0.5), vec3(0.6, 0.24, 0.9), smoothstep(1.25, 2.1, alt));
    // A rim of pink at the foot of the brightest.
    tint += vec3(0.8, 0.15, 0.45) * exp(-pow((alt - 0.985) / 0.035, 2.0)) * (k < 0.5 ? 0.7 : 0.25);
    sum += tint * foot * rise * rays * fold * (k < 0.5 ? 1.0 : (k < 1.5 ? 0.7 : 0.55));
  }
  // A faint green glow low over the horizon ahead.
  sum += vec3(0.02, 0.09, 0.05) * exp(-d.y * 7.0) * smoothstep(0.0, 0.6, dot(normalize(d.xz + 1e-5), uAuroraAhead.xz));
  return sum * 0.55 * smoothstep(0.015, 0.12, d.y);
}

vec3 meteors(vec3 d) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    vec4 m = uMeteor[i];
    if (m.z <= 0.0) continue;
    vec3 a = uMeteorFrom[i];
    vec3 t = uMeteorAlong[i];
    vec3 n = cross(a, t);
    float off = dot(d, n);
    float phi = atan(dot(d, t), dot(d, a));
    float behind = m.x - phi;
    if (behind < -0.02 || behind > m.y) continue;
    float along = clamp(behind / max(m.y, 1e-4), 0.0, 1.0);
    float width = uPixel * (0.9 + 1.6 * (1.0 - along));
    float core = exp(-off * off / (width * width)) * pow(1.0 - along, 1.6) * step(0.0, behind);
    float head = exp(-(behind * behind + off * off) / (uPixel * uPixel * 6.0));
    sum += (vec3(0.80, 0.90, 1.0) * core + vec3(1.0, 0.96, 0.86) * head * 1.6) * m.z;
  }
  return sum;
}

vec3 nightSky(vec3 d) {
  float e = d.y;
  vec3 col = mix(vec3(0.050, 0.064, 0.112), vec3(0.008, 0.013, 0.036), pow(clamp(e, 0.0, 1.0), 0.6));
  // The town's glow, low down.
  col += vec3(0.11, 0.07, 0.04) * exp(-max(e + 0.03, 0.0) * 16.0);
  float clear = smoothstep(-0.03, 0.2, e);
  float band = 0.0;
  col += milkyWay(d, band) * clear * (1.0 - 0.5 * uNight.x);
  float moonNear = uNight.x * smoothstep(0.85, 0.995, dot(d, uMoonDir));
  vec3 stars = starLayer(d, STARS_A, 13.0, 0.22, 1.6, 0.0) + starLayer(d, STARS_B, 29.0, 0.42, 0.75, 101.0) * (1.0 - 0.6 * moonNear);
  stars += starLayer(d, STARS_C, 61.0, 0.42 + 0.45 * band, 0.32, 211.0) * (1.0 - 0.9 * moonNear) * (1.0 - 0.4 * uNight.x);
  col += stars * clear;
  if (uNight.y > 0.0) col += aurora(d) * uNight.y;
  col += meteors(d) * uNight.w;
  col = planetOver(d, col, uNight.z);
  col = moonOver(d, col, uNight.x);
  return col;
}

// ---------------------------------------------------------------- dusk

vec3 duskSky(vec3 d) {
  float e = d.y;
  vec2 level = normalize(d.xz + vec2(1e-5));
  float toward = 0.5 + 0.5 * dot(level, uDuskGlow.xz);
  float u = clamp(e, 0.0, 1.0);
  vec3 low = mix(vec3(0.58, 0.32, 0.40), vec3(1.0, 0.52, 0.26), toward * toward);
  vec3 col = mix(low, vec3(0.30, 0.21, 0.44), smoothstep(0.0, 0.25, u));
  col = mix(col, vec3(0.06, 0.06, 0.18), smoothstep(0.2, 0.8, u));
  col += vec3(1.0, 0.58, 0.3) * 0.3 * pow(toward, 6.0) * exp(-max(e, 0.0) * 9.0);
  // Thin clouds, lit from below on the side of the glow.
  float cl = fbm2(cloudPlane(d, 0.12) * 0.7 + uWind * 0.02);
  float cloud = smoothstep(0.55, 0.8, cl) * smoothstep(0.02, 0.25, e) * 0.65;
  col = mix(col, col * 0.55 + vec3(0.95, 0.45, 0.38) * 0.4 * toward, cloud);
  col += starLayer(d, STARS_A, 13.0, 0.22, 1.2, 0.0) * smoothstep(0.3, 0.75, e) * (1.0 - cloud);
  return col;
}

// ---------------------------------------------------------------- weather

// Flakes too far off to be drawn one by one, drifting down and swaying:
// cells across a radian, falling speed cells a second.
float farSnow(vec3 d, float cells, float speed, float size, float seed) {
  float az = atan(d.x, -d.z);
  float el = asin(clamp(d.y, -1.0, 1.0));
  vec2 p = vec2(az * cells, el * cells + uTime * speed);
  vec2 cell = floor(p);
  vec4 r = cellHash4(vec3(cell, seed));
  float h = r.x;
  if (h < 0.55) return 0.0;
  vec2 at = 0.25 + 0.5 * r.yz;
  at.x += 0.18 * sin(uTime * (0.6 + h) + h * 40.0);
  vec2 f = (p - cell - at) / cells * vec2(cos(el), 1.0);
  float px = length(f) / uPixel;
  return exp(-px * px / (size * size)) * (h - 0.55) * 2.2;
}

vec3 snowSky(vec3 d) {
  float e = max(d.y, 0.0);
  // A heavy winter sky: pale grey low, darker and bluer overhead, in soft heaps.
  vec3 col = mix(vec3(0.78, 0.80, 0.84), vec3(0.50, 0.54, 0.62), smoothstep(0.0, 0.75, e));
  vec2 p = cloudPlane(d, 0.12) * 0.5 + uWind * 0.012;
  float c = fbm2(p);
  float under = fbm2(p * 2.3 + 4.1);
  col *= 0.86 + 0.2 * c - 0.06 * under;
  float flakes = farSnow(d, 90.0, 1.6, 0.9, 41.0) + 0.8 * farSnow(d, 48.0, 1.1, 1.5, 53.0);
  col = mix(col, vec3(0.97, 0.98, 1.0), clamp(flakes, 0.0, 1.0) * 0.8);
  return col;
}

vec3 stormSky(vec3 d) {
  float e = max(d.y, 0.0);
  vec2 p = cloudPlane(d, 0.08) * 0.45 + uWind * 0.03;
  vec2 w = vec2(fbm2(p + vec2(1.7, 9.2) + uTime * 0.02), fbm2(p + vec2(8.3, 2.8) - uTime * 0.015));
  float c = fbm2(p + 1.6 * w);
  vec3 base = mix(vec3(0.21, 0.22, 0.25), vec3(0.085, 0.09, 0.11), smoothstep(0.0, 0.5, e));
  vec3 col = mix(base * 1.3, base * 0.55, smoothstep(0.35, 0.75, c));
  // Lightning lights the cloud, most where it is thin and near the flash.
  float near = pow(max(dot(d, uFlashDir), 0.0), 6.0);
  col += vec3(0.55, 0.6, 0.78) * uFlash * (0.25 + 0.75 * near) * (1.25 - c);
  return col;
}

// One layer of falling rain, as thin streaks slanting with the wind: cols
// cells across a radian and rows up one, falling speed rows a second,
// a streak in chance of them, width pixels wide.
float rainLayer(vec3 d, float cols, float rows, float speed, float chance, float width, float seed) {
  float el = asin(clamp(d.y, -1.0, 1.0));
  float az = atan(d.x, -d.z) + el * 0.16;
  vec2 p = vec2(az * cols, el * rows + uTime * speed);
  vec2 cell = floor(p);
  vec4 r = cellHash4(vec3(cell, seed));
  float h = r.x;
  if (h > chance) return 0.0;
  vec2 f = p - cell;
  float x = 0.1 + 0.8 * r.y;
  float len = 0.3 + 0.45 * r.z;
  float y = r.w * (1.0 - len);
  float px = abs(f.x - x) / cols * cos(el) / uPixel;
  float across = clamp(1.0 - px / width, 0.0, 1.0);
  // Brightest at its foot, fading up its length.
  float along = smoothstep(y, y + 0.08 * len, f.y) * (1.0 - smoothstep(y + 0.2 * len, y + len, f.y));
  return across * across * along * (0.5 + h / chance);
}

// Rain all over the view, nearer streaks longer, faster and wider; brighter when lightning flashes.
vec3 rainOver(vec3 d) {
  if (abs(d.y) > 0.85) return vec3(0.0);
  float r = rainLayer(d, 300.0, 7.0, 8.5, 0.22, 0.9, 61.0)
    + 1.3 * rainLayer(d, 150.0, 3.2, 5.5, 0.16, 1.2, 71.0)
    + 1.6 * rainLayer(d, 70.0, 1.4, 3.6, 0.1, 1.8, 83.0);
  return vec3(0.62, 0.68, 0.78) * r * 0.09 * (1.0 + 3.0 * uFlash) * (1.0 - smoothstep(0.6, 0.85, abs(d.y)));
}

vec3 spectrum(float t) {
  t = clamp(t, 0.0, 1.0);
  vec3 c = vec3(
    smoothstep(0.45, 0.78, t) + 0.3 * (1.0 - smoothstep(0.0, 0.16, t)),
    smoothstep(0.15, 0.42, t) * (1.0 - smoothstep(0.62, 0.86, t)),
    1.0 - smoothstep(0.22, 0.5, t));
  return clamp(c, 0.0, 1.0);
}

vec3 rainbowSky(vec3 d) {
  float e = max(d.y, 0.0);
  vec3 col = mix(vec3(0.72, 0.81, 0.92), vec3(0.27, 0.47, 0.84), pow(smoothstep(0.0, 0.9, e), 0.7));
  // The sun, behind the viewer when facing the bow.
  vec3 sun = -uBowCentre;
  float sa = acos(clamp(dot(d, sun), -1.0, 1.0));
  col += vec3(1.0, 0.93, 0.78) * (4.0 * exp(-sa * sa / 0.0004) + 0.35 * exp(-sa * 4.0));
  // Around the bow's centre (the point opposite the sun), and the angle from it.
  float th = degrees(acos(clamp(dot(d, uBowCentre), -1.0, 1.0)));
  vec3 a1 = normalize(cross(uBowCentre, vec3(0.0, 1.0, 0.0)));
  vec3 a2 = cross(a1, uBowCentre);
  float around = atan(dot(d, a2), dot(d, a1));
  // Where the rain still falls: the bow strongest on one side.
  float rain = (0.55 + 0.45 * skyNoise2(vec2(around * 2.0, 3.0))) * smoothstep(0.0, 0.06, e);
  // The veil of rain the bow stands in: darker and greyer towards the bow, less so as it clears.
  float veil = (1.0 - smoothstep(30.0, 62.0, th)) * (1.0 - 0.45 * uClearing);
  col = mix(col, vec3(0.36, 0.40, 0.50), 0.62 * veil);
  float t1 = (th - 40.5) / 1.8;
  float t2 = 1.0 - (th - 50.4) / 3.2;
  vec3 bows = mix(vec3(0.75), spectrum(t1), 0.88) * smoothstep(-0.12, 0.1, t1) * (1.0 - smoothstep(0.88, 1.1, t1)) * 0.46;
  bows += mix(vec3(0.75), spectrum(t2), 0.78) * smoothstep(-0.1, 0.12, t2) * (1.0 - smoothstep(0.86, 1.08, t2)) * 0.15;
  // A faint pastel bow just inside the first.
  bows += vec3(0.42, 0.32, 0.5) * 0.04 * smoothstep(38.2, 39.0, th) * (1.0 - smoothstep(39.4, 40.2, th));
  float inside = 1.0 - smoothstep(39.0, 41.0, th);
  float between = smoothstep(42.2, 43.2, th) * (1.0 - smoothstep(49.6, 50.6, th));
  col *= 1.0 + (0.16 * inside - 0.12 * between) * rain;
  // Beams of light and shade, meeting at the bow's centre.
  float beams = skyNoise2(vec2(around * 9.0, 1.0)) - 0.5;
  col *= 1.0 + 0.07 * beams * (1.0 - smoothstep(25.0, 80.0, th)) * smoothstep(0.0, 0.1, e);
  // Clouds clearing: a dark bank where the rain falls, white heaps elsewhere, thinning.
  vec2 p = cloudPlane(d, 0.12) * 0.5 + uWind * 0.02;
  float c = fbm2(p);
  float cover = mix(0.38, 0.68, uClearing);
  float cloud = smoothstep(cover, cover + 0.2, c) * smoothstep(0.0, 0.05, e);
  float lit = clamp(0.5 + 1.8 * (fbm2(p + vec2(0.05, 0.05)) - c), 0.0, 1.0);
  vec3 cloudCol = mix(vec3(0.46, 0.48, 0.55), vec3(1.0, 0.98, 0.95), lit);
  cloudCol = mix(cloudCol, vec3(0.32, 0.34, 0.40), (1.0 - smoothstep(20.0, 60.0, th)) * (1.0 - uClearing * 0.6));
  col = mix(col, cloudCol, cloud);
  col += bows * rain * (0.55 + 0.45 * veil) * (1.0 - 0.75 * cloud);
  return col;
}

// ---------------------------------------------------------------- together

vec4 skyColour(vec3 d) {
  vec3 col = vec3(0.0);
  float a = 0.0;
  if (uLooks.x > 0.0) { col += uLooks.x * nightSky(d); a += uLooks.x; }
  if (uLooks.y > 0.0) { col += uLooks.y * duskSky(d); a += uLooks.y; }
  if (uLooks.z > 0.0) { col += uLooks.z * snowSky(d); a += uLooks.z; }
  if (uLooks.w > 0.0) { col += uLooks.w * (stormSky(d) + rainOver(d)); a += uLooks.w; }
  if (uRainbow > 0.0) { col += uRainbow * rainbowSky(d); a += uRainbow; }
  return vec4(col, min(a, 1.0));
}

vec4 groundColour(vec3 d, float ground) {
  vec3 add = vec3(0.0);
  float dark = 0.0;
  // Night: darker and bluer, a little less so by moonlight; the northern lights tinge it green.
  add += uLooks.x * (vec3(0.006, 0.010, 0.028) + vec3(0.0, 0.03, 0.015) * uNight.y);
  dark += uLooks.x * (0.74 - 0.06 * uNight.x);
  add += uLooks.y * vec3(0.05, 0.025, 0.055);
  dark += uLooks.y * 0.5;
  add += uLooks.z * vec3(0.06, 0.068, 0.085);
  dark += uLooks.z * 0.14;
  // A storm: dark, wet ground darker still; lightning lights it all, the wet ground most.
  if (uLooks.w > 0.0) add += uLooks.w * (vec3(0.010, 0.013, 0.018) + vec3(0.32, 0.35, 0.42) * uFlash * 0.55 * (1.0 + ground) + rainOver(d));
  dark += uLooks.w * clamp(0.5 + 0.12 * ground - 0.45 * uFlash, 0.0, 1.0);
  add += uRainbow * vec3(0.045, 0.038, 0.022) * uClearing;
  dark += uRainbow * 0.03;
  vec4 colour = vec4(add, clamp(dark, 0.0, 1.0));
  // Snow settling on the ground: in patches at first nearby, evenly white
  // further off, in soft drifts; a little of the ground's own shading
  // left to show through.
  if (uLooks.z > 0.0 && ground > 0.01 && d.y < -0.002) {
    float below = -d.y;
    vec2 g = (cameraPosition + d * (uEyeHeight / max(below, 0.004))).xz;
    float detail = smoothstep(0.015, 0.1, below);
    float n = fbm2(g * 0.9) * 0.7 + fbm2(g * 3.1 + 17.0) * 0.3;
    float patchy = smoothstep(1.0 - uSnowCover - 0.1, 1.0 - uSnowCover + 0.1, n);
    float cover = mix(smoothstep(0.3, 0.8, uSnowCover), patchy, detail);
    float drift = mix(0.5, fbm2(g * 0.45 + 5.0), detail);
    vec3 snow = mix(vec3(0.76, 0.80, 0.89), vec3(0.95, 0.96, 0.98), smoothstep(0.25, 0.75, drift));
    float a = 0.9 * cover * ground * uLooks.z * smoothstep(0.002, 0.012, below);
    colour = vec4(snow * a + colour.rgb * (1.0 - a), a + colour.a * (1.0 - a));
  }
  return colour;
}
`;

/** 256 by 256 random numbers, four to a pixel, for the skies' noise (`cellHash4`, `skyNoise2`). */
function noisePicture(THREE) {
  const random = seeded(20261216);
  const data = new Uint8Array(256 * 256 * 4);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.floor(random() * 256);
  const texture = new THREE.DataTexture(data, 256, 256, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

// ------------------------------------------------------------------ the Milky Way

/**
 * The Milky Way drawn once, on the graphics chip, into a picture of the
 * galaxy's own longitude (across) and the sine of its latitude (up, to
 * MILKY_WAY_REACH either way), four times as bright as it is shown: its
 * clouds and dark lanes are noise in three dimensions, too costly to work
 * out for every pixel of every frame. Drawn again after a lost context.
 */
function milkyWayPicture(THREE, renderer) {
  const target = new THREE.WebGLRenderTarget(2048, 256, { depthBuffer: false, stencilBuffer: false, generateMipmaps: false });
  target.texture.wrapS = THREE.RepeatWrapping;
  target.texture.minFilter = THREE.LinearFilter;
  target.texture.magFilter = THREE.LinearFilter;
  const material = new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      ${BAKED_NOISE_GLSL}
      varying vec2 vUv;
      void main() {
        float l = (vUv.x - 0.5) * 6.2831853;
        float s = (vUv.y - 0.5) * ${(2 * MILKY_WAY_REACH).toFixed(3)};
        float c = sqrt(1.0 - s * s);
        vec3 g = vec3(c * cos(l), c * sin(l), s);
        float core = exp(-l * l * 2.2);
        float width = 0.10 + 0.09 * core;
        float band = exp(-s * s / (width * width));
        vec3 q = g * 4.0;
        float clouds = fbm3(q * 1.7 + 11.0);
        float lanes = fbm3(q * 3.1 + 23.0);
        float rift = smoothstep(0.42, 0.68, lanes) * exp(-pow((s + 0.02 * sin(l * 2.3)) / (0.035 + 0.035 * core), 2.0));
        float glow = band * (0.35 + 0.9 * clouds * clouds) * (1.0 - 0.8 * rift);
        vec3 tint = mix(vec3(0.62, 0.68, 0.92), vec3(1.0, 0.86, 0.64), core);
        gl_FragColor = vec4(tint * glow * (0.05 + 0.13 * core) * 4.0, 1.0);
      }
    `,
    depthTest: false,
    depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(quad);
  const camera = new THREE.Camera();
  const draw = () => {
    const before = renderer.getRenderTarget();
    const xr = renderer.xr.enabled;
    renderer.xr.enabled = false;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(before);
    renderer.xr.enabled = xr;
  };
  draw();
  // A context lost and given back has lost what was drawn in it.
  renderer.domElement.addEventListener('webglcontextrestored', () => setTimeout(draw, 0));
  return target.texture;
}

// ------------------------------------------------------------------ the Moon

/*
 * The Moon's near side as seen from the Earth, drawn once: the colour of
 * each place, and in alpha its height for the light to show its relief.
 * The picture is the disc itself (x to the right, y up), 512 pixels across.
 * The seas are where they are on the real Moon (longitude east to the
 * right, as seen), the rayed craters too; the rest of the craters are
 * scattered at random, fewer on the seas, as they are.
 */

const MOON_KM = 1737;

/** The seas: longitude, latitude, radius in km, how dark, and their tint (blue above 0, brown below). */
const MARIA = [
  [-57, 30, 520, 0.42, 0.1], [-60, 10, 520, 0.44, 0.15], [-47, -2, 420, 0.4, 0.2], [-40, 20, 380, 0.4, 0.1], [-66, 22, 300, 0.42, 0.15],
  [-16, 33, 560, 0.42, -0.3],
  [17, 28, 330, 0.36, -0.4],
  [31, 8.5, 430, 0.46, 0.6], [22, 3, 230, 0.44, 0.5],
  [59, 17, 280, 0.45, 0.2],
  [50, -6, 320, 0.38, 0.1], [54, -16, 230, 0.36, 0.1],
  [35, -15, 170, 0.36, 0],
  [-17, -21, 360, 0.36, 0],
  [-39, -24, 195, 0.4, 0.1],
  [-30, 57, 210, 0.3, -0.1], [-5, 56, 230, 0.3, -0.1], [18, 58, 190, 0.28, -0.1], [38, 57, 150, 0.25, -0.1],
  [4, 13, 120, 0.34, -0.2],
  [-23, -10, 180, 0.34, 0],
  [-31, 7, 240, 0.34, 0],
  [1, 2, 140, 0.3, 0],
  [-32, 45, 125, 0.32, 0],
  [87, 2, 190, 0.34, 0.1], [85, 14, 160, 0.32, 0.1],
  [86, -40, 260, 0.25, 0],
  [-68, -5, 90, 0.48, 0],
  [-9, 51.6, 50, 0.45, 0],
];

/** Craters with rays: longitude, latitude, radius in km, how many rays, how long the longest (km). */
const RAYED = [
  [-11.4, -43.3, 43, 38, 1500],
  [-20.1, 9.6, 47, 30, 750],
  [-38, 8.1, 16, 22, 450],
  [-47.4, 23.7, 20, 16, 300],
  [46.8, 16.1, 14, 14, 350],
  [-50.8, 1.7, 15, 12, 250],
];

/** Large named craters: longitude, latitude, radius in km. */
const CRATERS = [
  [-1.9, -9.3, 77], [-2.8, -13.4, 54], [-1.9, -18.2, 48], [-14.1, -58.4, 112], [-4, 29.7, 41], [-11.3, 14.5, 29],
  [29.9, 31.8, 48], [60.4, -25.3, 88], [61, -8.9, 66], [26.4, -11.4, 50], [24, -13.2, 49], [23.4, -18.9, 50],
  [-6.2, -50.4, 81], [-21.7, -49.6, 73], [9.3, -42.9, 53], [14.6, -33.3, 50], [-27.7, -18.7, 47], [-3.2, 40.9, 41],
  [-27.9, -13.5, 47], [-44.6, -17.8, 54], [43.3, -2.9, 40], [-7.2, 18.3, 42], [39.4, 47.6, 63], [54.2, 41.1, 33],
];

/** A smooth noise for the highlands' mottling, in JavaScript. */
function valueNoise(random) {
  const size = 64;
  const grid = new Float32Array(size * size);
  for (let i = 0; i < grid.length; i += 1) grid[i] = random();
  const at = (i, j) => grid[(((j % size) + size) % size) * size + (((i % size) + size) % size)];
  return (x, y) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const fx = x - i;
    const fy = y - j;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const a = at(i, j) + (at(i + 1, j) - at(i, j)) * u;
    const b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * u;
    return a + (b - a) * v;
  };
}

/** Where a place on the Moon is seen on its disc, and how far it faces the viewer. */
function onTheDisc(lon, lat) {
  const [lo, la] = [lon * DEG, lat * DEG];
  return [Math.cos(la) * Math.sin(lo), Math.sin(la), Math.cos(la) * Math.cos(lo)];
}

function moonMap(THREE) {
  const N = 512;
  const albedo = new Float32Array(N * N);
  const tint = new Float32Array(N * N);
  const height = new Float32Array(N * N).fill(0.5);
  const random = seeded(1969);
  const noise = valueNoise(random);
  const px = (v) => ((v + 1) / 2) * N;
  for (let j = 0; j < N; j += 1) {
    for (let i = 0; i < N; i += 1) {
      const x = ((i + 0.5) / N) * 2 - 1;
      const y = ((j + 0.5) / N) * 2 - 1;
      const k = j * N + i;
      albedo[k] = 0.93 + 0.07 * (noise(x * 9, y * 9) - 0.5) + 0.05 * (noise(x * 31 + 7, y * 31) - 0.5);
      height[k] = 0.5 + 0.05 * (noise(x * 17 + 3, y * 17 + 5) - 0.5);
    }
  }
  // Each place an ellipse on the disc: as wide as it is across, foreshortened towards the edge.
  const stamp = (lon, lat, radiusKm, reach, paint) => {
    const [cx, cy, cz] = onTheDisc(lon, lat);
    if (cz < -0.05) return;
    const rho = radiusKm / MOON_KM;
    const len = Math.hypot(cx, cy);
    const [ux, uy] = len > 1e-6 ? [cx / len, cy / len] : [1, 0];
    const squash = Math.max(cz, 0.1);
    const box = rho * reach;
    const [i0, i1] = [Math.max(0, Math.floor(px(cx - box))), Math.min(N - 1, Math.ceil(px(cx + box)))];
    const [j0, j1] = [Math.max(0, Math.floor(px(cy - box))), Math.min(N - 1, Math.ceil(px(cy + box)))];
    for (let j = j0; j <= j1; j += 1) {
      for (let i = i0; i <= i1; i += 1) {
        const x = ((i + 0.5) / N) * 2 - 1 - cx;
        const y = ((j + 0.5) / N) * 2 - 1 - cy;
        const a = (x * ux + y * uy) / (rho * squash);
        const b = (-x * uy + y * ux) / rho;
        paint(j * N + i, Math.hypot(a, b), x, y);
      }
    }
  };
  for (const [lon, lat, km, dark, blue] of MARIA) {
    stamp(lon, lat, km, 1.3, (k, t, x, y) => {
      const edge = t * (1 + 0.22 * (noise(x * 40 + lon, y * 40 + lat) - 0.5));
      const cover = smoothstep(1.08, 0.72, edge);
      if (cover <= 0) return;
      albedo[k] *= 1 - dark * cover;
      tint[k] += blue * cover;
    });
  }
  const sea = (lon, lat) => {
    const [x, y] = onTheDisc(lon, lat);
    const k = Math.min(N - 1, Math.floor(px(y))) * N + Math.min(N - 1, Math.floor(px(x)));
    return albedo[k] < 0.75;
  };
  const crater = (lon, lat, km, fresh) => {
    const depth = 0.16 * Math.min(1.6, Math.sqrt(km / 20));
    stamp(lon, lat, km, fresh ? 2.6 : 1.5, (k, t) => {
      let h = 0;
      if (t < 1) h -= depth * (1 - t * t);
      h += depth * 0.55 * Math.exp(-(((t - 1) / 0.16) ** 2));
      if (km > 25) h += depth * 0.45 * Math.exp(-((t / 0.14) ** 2));
      height[k] += h;
      if (fresh) albedo[k] *= 1 + 0.35 * Math.exp(-(((t - 1) / 0.6) ** 2)) + (t < 1 ? 0.2 : 0);
    });
  };
  for (let n = 0; n < 900; n += 1) {
    const lon = (random() * 2 - 1) * 90;
    const lat = (Math.asin(random() * 2 - 1) * 180) / Math.PI;
    const km = Math.min(70, 3 * (1 - random()) ** -0.7);
    if (sea(lon, lat) && random() < 0.75) continue;
    crater(lon, lat, km, random() < 0.1);
  }
  for (const [lon, lat, km] of CRATERS) crater(lon, lat, km, false);
  // The rays: streaks along great circles from each rayed crater.
  for (const [lon, lat, km, count, longest] of RAYED) {
    crater(lon, lat, km, true);
    const start = onTheDisc(lon, lat);
    const [lo, la] = [lon * DEG, lat * DEG];
    const east = [Math.cos(lo), 0, -Math.sin(lo)];
    const north = [-Math.sin(la) * Math.sin(lo), Math.cos(la), -Math.sin(la) * Math.cos(lo)];
    for (let r = 0; r < count; r += 1) {
      const bearing = random() * Math.PI * 2;
      const way = plus(scaled(east, Math.cos(bearing)), scaled(north, Math.sin(bearing)));
      const length = (0.3 + 0.7 * random()) * longest;
      const width = (km * (0.25 + 0.35 * random())) / MOON_KM;
      for (let s = km * 1.2; s < length; s += 6) {
        const angle = s / MOON_KM;
        const p = plus(scaled(start, Math.cos(angle)), scaled(way, Math.sin(angle)));
        if (p[2] < 0.05) break;
        const fade = (1 - s / length) * 0.12;
        const reach = width * 2;
        const [i0, i1] = [Math.max(0, Math.floor(px(p[0] - reach))), Math.min(N - 1, Math.ceil(px(p[0] + reach)))];
        const [j0, j1] = [Math.max(0, Math.floor(px(p[1] - reach))), Math.min(N - 1, Math.ceil(px(p[1] + reach)))];
        for (let j = j0; j <= j1; j += 1) {
          for (let i = i0; i <= i1; i += 1) {
            const dx = ((i + 0.5) / N) * 2 - 1 - p[0];
            const dy = ((j + 0.5) / N) * 2 - 1 - p[1];
            albedo[j * N + i] += fade * Math.exp(-(dx * dx + dy * dy) / (width * width)) * 0.25;
          }
        }
      }
    }
  }
  const data = new Uint8Array(N * N * 4);
  for (let j = 0; j < N; j += 1) {
    for (let i = 0; i < N; i += 1) {
      // Beyond the edge, the edge again, so that a blurred look at it has no dark rim.
      let x = ((i + 0.5) / N) * 2 - 1;
      let y = ((j + 0.5) / N) * 2 - 1;
      const r = Math.hypot(x, y);
      if (r > 0.995) {
        x *= 0.995 / r;
        y *= 0.995 / r;
      }
      const k = Math.min(N - 1, Math.floor(px(y))) * N + Math.min(N - 1, Math.floor(px(x)));
      const a = clamp(albedo[k], 0, 1.25) * 0.82;
      const b = clamp(tint[k], -1, 1);
      const o = (j * N + i) * 4;
      data[o] = clamp(Math.round(a * (b > 0 ? 1 - 0.07 * b : 1) * 255), 0, 255);
      data[o + 1] = clamp(Math.round(a * (b > 0 ? 1 - 0.02 * b : 1 + 0.03 * b) * 0.975 * 255), 0, 255);
      data[o + 2] = clamp(Math.round(a * (b > 0 ? 1 + 0.03 * b : 1 + 0.12 * b) * 0.93 * 255), 0, 255);
      data[o + 3] = clamp(Math.round(height[k] * 255), 0, 255);
    }
  }
  const texture = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// ------------------------------------------------------------------ glows

/**
 * A soft light drawn through the sky (a burner's flame, say): a square
 * turned to face the camera, its colour added where the sky is.
 */
function glowMaterial(THREE, mask, colour, { shape = 'round' } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { ...mask.uniforms, uColour: { value: new THREE.Color(colour) }, uStrength: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorld;
      void main() {
        vUv = position.xy * 2.0;
        vec3 centre = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float size = length(modelMatrix[0].xyz);
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vWorld = centre + (right * position.x + up * position.y) * size;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorld;
      uniform vec3 uColour;
      uniform float uStrength;
      ${mask.glsl}
      void main() {
        ${shape === 'flame'
          ? 'vec2 p = vec2(vUv.x * 1.8, vUv.y + 0.35); float r = length(vec2(p.x * (1.0 + max(p.y, 0.0) * 1.4), p.y * 0.62));'
          : 'float r = length(vUv);'}
        float edge = 1.0 - smoothstep(0.55, 1.0, max(abs(vUv.x), abs(vUv.y)));
        float glow = (exp(-r * r * 6.0) + 0.3 * exp(-r * r * 2.2)) * edge;
        float sky = quarSkyAt(normalize(vWorld - cameraPosition));
        gl_FragColor = vec4(uColour * glow * uStrength * sky, 0.0);
      }
    `,
    ...asLight(THREE),
  });
}

// ------------------------------------------------------------------ balloons

/** The envelope's outline, from the mouth (y 0) to the crown (y 1), its widest 0.5 across. */
const ENVELOPE = [
  [0.16, 0], [0.2, 0.05], [0.29, 0.15], [0.39, 0.27], [0.46, 0.4], [0.5, 0.54], [0.495, 0.64],
  [0.455, 0.75], [0.375, 0.855], [0.255, 0.935], [0.12, 0.982], [0, 1],
];

/** Each balloon's colours: two for its gores, one for its band, and how the band is drawn. */
const BALLOON_LOOKS = [
  { gores: ['#f3eadb', '#1e5c60'], band: '#c99a3f', pattern: 'stripes' },
  { gores: ['#9c2a35', '#f1e4cf'], band: '#1c2340', pattern: 'chevrons' },
  { gores: ['#22386a', '#e7ae48'], band: '#f3eadb', pattern: 'halves' },
  { gores: ['#2e6a4e', '#eee3cc'], band: '#b4542e', pattern: 'stripes' },
  { gores: ['#5a2a86', '#f3eee4'], band: '#ffb84d', pattern: 'diamonds' },
];

function envelopeGeometry(THREE) {
  const curve = new THREE.SplineCurve(ENVELOPE.map(([r, y]) => new THREE.Vector2(r, y)));
  const points = curve.getPoints(56);
  points[0].x = ENVELOPE[0][0];
  points[points.length - 1].x = 0;
  const geometry = new THREE.LatheGeometry(points, 64);
  // The fabric bulges between its load tapes: 16 gores.
  const position = geometry.getAttribute('position');
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const z = position.getZ(i);
    const angle = Math.atan2(x, z);
    const bulge = 1 + 0.018 * Math.abs(Math.sin(angle * 8));
    position.setX(i, x * bulge);
    position.setZ(i, z * bulge);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** The envelope's fabric (sRGB), and the light of the burner showing through it (from the mouth up). */
function envelopeTextures(THREE, look) {
  const W = 512;
  const H = 512;
  const goreCount = 16;
  const map = canvasTexture(THREE, W, H, (g) => {
    for (let n = 0; n < goreCount; n += 1) {
      g.fillStyle = look.gores[n % 2];
      g.fillRect((n * W) / goreCount, 0, W / goreCount + 1, H);
    }
    const bandTop = H * 0.4;
    const bandHeight = H * 0.09;
    if (look.pattern === 'halves') {
      g.fillStyle = look.gores[1];
      g.fillRect(0, H * 0.5, W, H * 0.5);
      g.fillStyle = look.gores[0];
      for (let n = 0; n < goreCount; n += 1) {
        g.beginPath();
        const x = (n * W) / goreCount;
        g.moveTo(x, H * 0.5);
        g.quadraticCurveTo(x + W / goreCount / 2, H * 0.62, x + W / goreCount, H * 0.5);
        g.fill();
      }
    }
    g.fillStyle = look.band;
    g.fillRect(0, bandTop, W, bandHeight);
    if (look.pattern === 'chevrons' || look.pattern === 'diamonds') {
      g.fillStyle = look.pattern === 'chevrons' ? look.gores[1] : look.gores[0];
      for (let n = 0; n < goreCount; n += 1) {
        const x = (n * W) / goreCount;
        const w = W / goreCount;
        g.beginPath();
        if (look.pattern === 'chevrons') {
          g.moveTo(x, bandTop + bandHeight * 0.2);
          g.lineTo(x + w / 2, bandTop + bandHeight * 0.8);
          g.lineTo(x + w, bandTop + bandHeight * 0.2);
          g.lineTo(x + w, bandTop + bandHeight * 0.45);
          g.lineTo(x + w / 2, bandTop + bandHeight * 1.05);
          g.lineTo(x, bandTop + bandHeight * 0.45);
        } else {
          g.moveTo(x + w / 2, bandTop + bandHeight * 0.12);
          g.lineTo(x + w * 0.85, bandTop + bandHeight / 2);
          g.lineTo(x + w / 2, bandTop + bandHeight * 0.88);
          g.lineTo(x + w * 0.15, bandTop + bandHeight / 2);
        }
        g.closePath();
        g.fill();
      }
    }
    // Pinstripes either side of the band.
    g.fillStyle = 'rgba(255, 246, 225, 0.85)';
    g.fillRect(0, bandTop - 4, W, 2);
    g.fillRect(0, bandTop + bandHeight + 2, W, 2);
    // The crown's ring and the mouth's skirt.
    g.fillStyle = look.gores[1];
    g.fillRect(0, 0, W, H * 0.03);
    g.fillStyle = '#2b2622';
    g.fillRect(0, H * 0.965, W, H * 0.035);
    // Seams across, and the load tapes down between the gores.
    g.fillStyle = 'rgba(0, 0, 0, 0.08)';
    for (let y = H * 0.04; y < H; y += H / 18) g.fillRect(0, y, W, 1.5);
    g.fillStyle = 'rgba(40, 30, 20, 0.28)';
    for (let n = 0; n < goreCount; n += 1) g.fillRect((n * W) / goreCount - 1, 0, 2.5, H);
  });
  const glow = canvasTexture(THREE, 64, 256, (g, w, h) => {
    const fade = g.createLinearGradient(0, h, 0, 0);
    fade.addColorStop(0, 'rgb(255, 255, 255)');
    fade.addColorStop(0.35, 'rgb(150, 150, 150)');
    fade.addColorStop(1, 'rgb(25, 25, 25)');
    g.fillStyle = fade;
    g.fillRect(0, 0, w, h);
  });
  return { map, glow };
}

function wickerTexture(THREE) {
  return canvasTexture(THREE, 128, 128, (g, w, h) => {
    g.fillStyle = '#7a5532';
    g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 8) {
      for (let x = 0; x < w; x += 8) {
        g.fillStyle = (x / 8 + y / 8) % 2 ? '#a07445' : '#8a6038';
        g.fillRect(x + 1, y + 1, 6, 6);
      }
    }
    g.fillStyle = '#3a2614';
    g.fillRect(0, 0, w, 10);
  });
}

class Balloon {
  constructor(THREE, mask, look, kit) {
    this.group = new THREE.Group();
    const { map, glow } = envelopeTextures(THREE, look);
    this.fabric = new THREE.MeshStandardMaterial({
      map, roughness: 0.78, metalness: 0, emissive: new THREE.Color(1.0, 0.5, 0.16), emissiveMap: glow, emissiveIntensity: 0,
    });
    mask.apply(this.fabric);
    const envelope = new THREE.Mesh(kit.envelope, this.fabric);
    this.group.add(envelope);
    this.basketMaterial = new THREE.MeshStandardMaterial({ map: kit.wicker, roughness: 0.9 });
    mask.apply(this.basketMaterial);
    const basket = new THREE.Mesh(kit.basket, this.basketMaterial);
    basket.position.y = -0.135;
    this.group.add(basket);
    this.cableMaterial = new THREE.LineBasicMaterial({ color: 0x3b3128 });
    mask.apply(this.cableMaterial);
    this.group.add(new THREE.LineSegments(kit.cables, this.cableMaterial));
    this.flame = new THREE.Mesh(kit.square, glowMaterial(THREE, mask, 0xffa04a, { shape: 'flame' }));
    this.flame.position.y = -0.02;
    this.flame.scale.setScalar(0.07);
    this.group.add(this.flame);
    this.materials = [this.fabric, this.basketMaterial, this.cableMaterial];
    this.nextFlare = 0;
    this.flareFrom = 0;
    this.flareUntil = 0;
  }

  /** Show it as much as `opacity`, its burner flaring now and then. */
  update(t, opacity, dusk, random) {
    for (const material of this.materials) material.opacity = opacity;
    this.group.visible = opacity > 0.002;
    if (t >= this.nextFlare) {
      this.flareFrom = t;
      this.flareUntil = t + 1.2 + random() * 1.8;
      this.nextFlare = this.flareUntil + 4 + random() * 9;
    }
    const flaring = t < this.flareUntil ? clamp(Math.min((t - this.flareFrom) * 6, (this.flareUntil - t) * 4), 0, 1) : 0;
    const flicker = 0.8 + 0.2 * Math.sin(t * 31) * Math.sin(t * 17);
    this.fabric.emissiveIntensity = flaring * flicker * (0.35 + 1.4 * dusk);
    this.flame.material.uniforms.uStrength.value = flaring * flicker * opacity * (0.9 + 1.6 * dusk);
  }
}

/**
 * A few balloons drifting with the wind across where they were placed, at
 * different heights and distances, each turning slowly. One that drifts
 * too far to the side fades, and comes in again from the other.
 */
class Balloons {
  constructor(THREE, mask, parent) {
    this.THREE = THREE;
    const square = new THREE.PlaneGeometry(1, 1);
    const kit = {
      envelope: envelopeGeometry(THREE),
      basket: new THREE.CylinderGeometry(0.055, 0.045, 0.06, 4, 1).rotateY(Math.PI / 4),
      wicker: wickerTexture(THREE),
      square,
    };
    const cables = [];
    for (let n = 0; n < 8; n += 1) {
      const a = (n / 8) * Math.PI * 2;
      const corner = n % 2 === 0 ? (Math.floor(n / 2) / 4) * Math.PI * 2 + Math.PI / 4 : a;
      cables.push(Math.sin(a) * 0.155, 0.005, Math.cos(a) * 0.155, Math.sin(corner) * 0.045, -0.105, Math.cos(corner) * 0.045);
    }
    kit.cables = new THREE.BufferGeometry();
    kit.cables.setAttribute('position', new THREE.Float32BufferAttribute(cables, 3));
    this.random = seeded(4242);
    this.balloons = BALLOON_LOOKS.map((look) => {
      const balloon = new Balloon(THREE, mask, look, kit);
      parent.add(balloon.group);
      return balloon;
    });
    // Where each is, relative to where they were placed: how far to the side
    // (the tangent of the angle), how far off, how high (degrees above
    // the horizon, before the lift), and how large. Most are within a
    // phone's view held upright; the wind brings the others in.
    this.layout = [
      { across: 0.16, distance: 125, el: 9, size: 19, speed: 0.8 },
      { across: -0.3, distance: 200, el: 17, size: 20, speed: 1.0 },
      { across: 0.42, distance: 270, el: 24, size: 22, speed: 0.9 },
      { across: -0.66, distance: 340, el: 11, size: 21, speed: 1.15 },
      { across: -0.02, distance: 470, el: 30, size: 21, speed: 1.05 },
    ];
    this.place({ az: 0, el: 15 * DEG }, 0);
  }

  place(heading, t) {
    this.heading = heading.az;
    // Higher where the phone looks higher.
    this.lift = clamp(heading.el, 4 * DEG, 45 * DEG) - 15 * DEG;
    this.placedAt = t;
    this.balloons.forEach((b, i) => {
      b.spin = this.random() * Math.PI * 2;
      b.nextFlare = t + 1 + this.random() * 6 + i;
    });
  }

  update(t, level, dusk) {
    const forward = along(this.heading, 0);
    const right = [Math.cos(this.heading), 0, Math.sin(this.heading)];
    const since = t - this.placedAt;
    this.balloons.forEach((balloon, i) => {
      const spot = this.layout[i];
      // The wind carries them to the right, about 2.4 units a second at 300.
      const wide = Math.tan(62 * DEG);
      let across = spot.across + (since * 0.008 * spot.speed * 300) / spot.distance;
      across = ((((across + wide) % (2 * wide)) + 2 * wide) % (2 * wide)) - wide;
      const edge = smoothstep(wide, wide * 0.8, Math.abs(across));
      const el = Math.max(4 * DEG, spot.el * DEG + this.lift * (0.6 + 0.1 * i));
      const height = spot.distance * Math.tan(el) + Math.sin(t * 0.05 + i * 1.7) * 3;
      const at = plus(scaled(forward, spot.distance), scaled(right, across * spot.distance), [0, height, 0]);
      balloon.group.position.set(at[0], at[1], at[2]);
      balloon.group.scale.setScalar(spot.size);
      balloon.group.rotation.y = balloon.spin + t * 0.03 * (i % 2 ? 1 : -1);
      balloon.update(t, level * edge, dusk, this.random);
    });
  }
}

// ------------------------------------------------------------------ the airship

/** The hull's outline, from the tail (0) to the nose (1). */
const HULL = [
  [0, 0], [0.026, 0.02], [0.06, 0.08], [0.1, 0.2], [0.118, 0.35], [0.122, 0.5], [0.12, 0.65],
  [0.105, 0.8], [0.08, 0.9], [0.05, 0.96], [0.022, 0.99], [0, 1],
];

function hullRadius(x) {
  for (let i = 1; i < HULL.length; i += 1) {
    if (x <= HULL[i][1]) {
      const [r0, x0] = HULL[i - 1];
      const [r1, x1] = HULL[i];
      return r0 + ((r1 - r0) * (x - x0)) / (x1 - x0);
    }
  }
  return 0;
}

/** A lathe along the x axis, from `outline` ([radius, x] pairs), its middle at x 0. */
function latheAlongX(THREE, outline, segments = 64, points = 80) {
  const curve = new THREE.SplineCurve(outline.map(([r, x]) => new THREE.Vector2(r, x)));
  const shape = curve.getPoints(points).map((p) => new THREE.Vector2(Math.max(0, p.x), p.y));
  shape[0].x = 0;
  shape[shape.length - 1].x = 0;
  const geometry = new THREE.LatheGeometry(shape, segments);
  geometry.translate(0, -0.5, 0);
  geometry.rotateZ(-Math.PI / 2);
  return geometry;
}

function mergeGeometries(THREE, geometries) {
  const positions = [];
  const normals = [];
  const uvs = [];
  for (const source of geometries) {
    const geometry = source.index ? source.toNonIndexed() : source;
    positions.push(...geometry.getAttribute('position').array);
    normals.push(...geometry.getAttribute('normal').array);
    const uv = geometry.getAttribute('uv');
    if (uv) uvs.push(...uv.array);
    else uvs.push(...new Array((geometry.getAttribute('position').count) * 2).fill(0));
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return merged;
}

function hullTexture(THREE) {
  return canvasTexture(THREE, 1024, 512, (g, w, h) => {
    const base = g.createLinearGradient(0, 0, w, 0);
    // Round the hull: lighter on top (u 0.75), a little darker underneath (u 0.25).
    base.addColorStop(0, '#e6ddc9');
    base.addColorStop(0.25, '#d7ccb5');
    base.addColorStop(0.5, '#e6ddc9');
    base.addColorStop(0.75, '#efe8d8');
    base.addColorStop(1, '#e6ddc9');
    g.fillStyle = base;
    g.fillRect(0, 0, w, h);
    // Panels along it, girder rings round it.
    g.fillStyle = 'rgba(70, 55, 40, 0.16)';
    for (let n = 0; n < 32; n += 1) g.fillRect((n * w) / 32, 0, 1.5, h);
    g.fillStyle = 'rgba(70, 55, 40, 0.22)';
    for (let n = 1; n < 14; n += 1) g.fillRect(0, (n * h) / 14, w, 2);
    // A burgundy band down each side, between gold pinstripes.
    for (const middle of [0, 0.5, 1]) {
      const x = middle * w;
      const band = w * 0.035;
      g.fillStyle = '#6a1d2b';
      g.fillRect(x - band, h * 0.12, band * 2, h * 0.76);
      g.fillStyle = '#d8b46a';
      g.fillRect(x - band - 5, h * 0.12, 2.5, h * 0.76);
      g.fillRect(x + band + 2.5, h * 0.12, 2.5, h * 0.76);
    }
    // Nose and tail caps.
    g.fillStyle = '#8a6a3c';
    g.fillRect(0, 0, w, h * 0.035);
    g.fillRect(0, h * 0.975, w, h * 0.025);
  });
}

function gondolaTextures(THREE) {
  const paint = (lit) => (g, w, h) => {
    g.fillStyle = lit ? '#000' : '#4a1822';
    g.fillRect(0, 0, w, h);
    for (const middle of [0, 0.5, 1]) {
      for (let n = 0; n < 9; n += 1) {
        const y = h * (0.12 + n * 0.085);
        const x = middle * w;
        if (!lit) {
          g.fillStyle = '#c9a25a';
          g.fillRect(x - 16, y - 2, 32, h * 0.065 + 4);
        }
        g.fillStyle = lit ? '#ffcf8a' : '#2a1c14';
        g.fillRect(x - 13, y, 26, h * 0.065);
      }
    }
  };
  return { map: canvasTexture(THREE, 256, 512, paint(false)), lit: canvasTexture(THREE, 256, 512, paint(true)) };
}

/**
 * An airship in brass and canvas: a hull with girder rings, a burgundy band
 * between gold pinstripes and burgundy fins, a gondola with lit windows,
 * and two engines whose brass propellers turn. It cruises across where it
 * was placed, and comes round again.
 */
class Airship {
  constructor(THREE, mask, parent) {
    this.group = new THREE.Group();
    parent.add(this.group);
    const materials = [];
    const masked = (material) => {
      mask.apply(material);
      materials.push(material);
      return material;
    };
    const hull = latheAlongX(THREE, HULL);
    const canvas = masked(new THREE.MeshStandardMaterial({ map: hullTexture(THREE), roughness: 0.72, metalness: 0 }));
    this.group.add(new THREE.Mesh(hull, canvas));
    const brass = masked(new THREE.MeshStandardMaterial({ color: 0xc8a05a, metalness: 1, roughness: 0.3 }));
    const rings = [];
    for (const x of [0.16, 0.3, 0.44, 0.58, 0.72, 0.84]) {
      const ring = new THREE.TorusGeometry(hullRadius(x) * 1.004, 0.0035, 6, 64).rotateY(Math.PI / 2);
      ring.translate(x - 0.5, 0, 0);
      rings.push(ring);
    }
    this.group.add(new THREE.Mesh(mergeGeometries(THREE, rings), brass));
    const lacquer = masked(new THREE.MeshPhysicalMaterial({ color: 0x6a1d2b, roughness: 0.38, clearcoat: 0.7, clearcoatRoughness: 0.25 }));
    const fin = new THREE.Shape();
    fin.moveTo(-0.005, 0);
    fin.lineTo(0.19, 0);
    fin.lineTo(0.07, 0.165);
    fin.lineTo(-0.005, 0.165);
    fin.closePath();
    const fins = [];
    for (let n = 0; n < 4; n += 1) {
      const one = new THREE.ExtrudeGeometry(fin, { depth: 0.004, bevelEnabled: false });
      one.translate(-0.5, 0, -0.002);
      one.rotateX((n * Math.PI) / 2);
      fins.push(one);
    }
    this.group.add(new THREE.Mesh(mergeGeometries(THREE, fins), lacquer));
    const { map, lit } = gondolaTextures(THREE);
    const cabin = masked(new THREE.MeshStandardMaterial({ map, emissive: 0xffc070, emissiveMap: lit, emissiveIntensity: 1.1, roughness: 0.5, metalness: 0.2 }));
    const gondola = latheAlongX(THREE, [[0, 0], [0.012, 0.06], [0.019, 0.25], [0.02, 0.6], [0.016, 0.88], [0, 1]], 32, 40);
    gondola.scale(0.17, 1, 0.82);
    gondola.translate(0.02, -0.142, 0);
    this.group.add(new THREE.Mesh(gondola, cabin));
    const struts = [];
    for (const [x, z] of [[-0.03, 0.012], [-0.03, -0.012], [0.07, 0.012], [0.07, -0.012]]) {
      const strut = new THREE.CylinderGeometry(0.0018, 0.0018, 0.03, 6);
      strut.translate(x, -0.118, z);
      struts.push(strut);
    }
    const pods = [];
    this.propellers = [];
    for (const side of [1, -1]) {
      const pod = latheAlongX(THREE, [[0, 0], [0.007, 0.15], [0.009, 0.5], [0.006, 0.9], [0, 1]], 20, 24);
      pod.scale(0.06, 1, 1);
      pod.translate(-0.13, -0.105, side * 0.085);
      pods.push(pod);
      const strut = new THREE.CylinderGeometry(0.0015, 0.0015, 0.05, 6).rotateX(Math.PI / 2);
      strut.translate(-0.13, -0.105, side * 0.06);
      struts.push(strut);
      const propeller = new THREE.Group();
      const blade = new THREE.BoxGeometry(0.0015, 0.034, 0.005);
      blade.translate(0, 0.017, 0);
      const blades = [];
      for (let n = 0; n < 4; n += 1) blades.push(blade.clone().rotateX((n * Math.PI) / 2));
      propeller.add(new THREE.Mesh(mergeGeometries(THREE, blades), brass));
      propeller.position.set(-0.163, -0.105, side * 0.085);
      this.group.add(propeller);
      this.propellers.push(propeller);
    }
    this.group.add(new THREE.Mesh(mergeGeometries(THREE, struts), brass));
    const podMaterial = masked(new THREE.MeshStandardMaterial({ color: 0x3a2a22, metalness: 0.4, roughness: 0.45 }));
    this.group.add(new THREE.Mesh(mergeGeometries(THREE, pods), podMaterial));
    this.materials = materials;
    this.place({ az: 0, el: 0 }, 0);
  }

  place(heading, t) {
    this.heading = heading.az;
    this.placedAt = t;
  }

  update(t, level) {
    const distance = 330;
    const length = 115;
    const forward = along(this.heading, 0);
    const right = [Math.cos(this.heading), 0, Math.sin(this.heading)];
    const wide = distance * Math.tan(60 * DEG);
    // In from the left, 7 units a second; round again once past the right.
    let across = -distance * Math.tan(28 * DEG) + (t - this.placedAt) * 7;
    across = ((((across + wide) % (2 * wide)) + 2 * wide) % (2 * wide)) - wide;
    const edge = smoothstep(wide, wide * 0.82, Math.abs(across));
    const at = plus(scaled(forward, distance), scaled(right, across), [0, distance * Math.tan(13 * DEG) + Math.sin(t * 0.07) * 2, 0]);
    this.group.position.set(at[0], at[1], at[2]);
    this.group.scale.setScalar(length);
    // The nose to the right, as it goes; a gentle pitch.
    this.group.rotation.set(0, -this.heading, Math.sin(t * 0.11) * 0.012);
    for (const propeller of this.propellers) propeller.rotation.x = t * 14;
    const opacity = level * edge;
    for (const material of this.materials) material.opacity = opacity;
    this.group.visible = opacity > 0.002;
  }
}

// ------------------------------------------------------------------ lanterns

const LANTERN_COUNT = 72;

/**
 * Paper lanterns rising from behind the roofs, drifting with the wind and
 * away: each a square turned to the camera, drawn as a glowing paper shade
 * with its flame and a halo, through the sky.
 */
class Lanterns {
  constructor(THREE, mask, parent) {
    this.THREE = THREE;
    const geometry = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1));
    this.fade = new THREE.InstancedBufferAttribute(new Float32Array(LANTERN_COUNT), 1);
    this.fade.setUsage(THREE.DynamicDrawUsage);
    this.offset = new THREE.InstancedBufferAttribute(new Float32Array(LANTERN_COUNT * 3), 3);
    this.offset.setUsage(THREE.DynamicDrawUsage);
    const phase = new Float32Array(LANTERN_COUNT);
    const random = seeded(808);
    for (let i = 0; i < LANTERN_COUNT; i += 1) phase[i] = random() * 100;
    geometry.setAttribute('aFade', this.fade);
    geometry.setAttribute('aAt', this.offset);
    geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 1));
    geometry.instanceCount = LANTERN_COUNT;
    this.material = new THREE.ShaderMaterial({
      uniforms: { ...mask.uniforms, uTime: { value: 0 }, uSize: { value: 3.2 } },
      vertexShader: /* glsl */ `
        attribute float aFade;
        attribute vec3 aAt;
        attribute float aPhase;
        uniform float uSize;
        varying vec2 vUv;
        varying vec3 vWorld;
        varying float vFade;
        varying float vPhase;
        void main() {
          vUv = position.xy * 2.0;
          vec3 centre = (modelMatrix * vec4(aAt, 1.0)).xyz;
          vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vWorld = centre + (right * position.x + vec3(0.0, 1.0, 0.0) * position.y) * uSize;
          vFade = aFade;
          vPhase = aPhase;
          gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vWorld;
        varying float vFade;
        varying float vPhase;
        ${mask.glsl}
        void main() {
          if (vFade <= 0.0) discard;
          vec2 p = vUv * 1.6;
          float y01 = clamp((p.y + 0.55) / 1.15, 0.0, 1.0);
          float halfWidth = mix(0.34, 0.46, y01);
          float inside = (1.0 - smoothstep(halfWidth - 0.04, halfWidth, abs(p.x))) * step(-0.55, p.y) * (1.0 - smoothstep(0.56, 0.6, p.y));
          float flicker = 0.85 + 0.15 * sin(uTime * 9.0 + vPhase) * sin(uTime * 13.0 + vPhase * 2.0);
          float ribs = 0.85 + 0.15 * cos(p.x * 22.0);
          vec3 paper = mix(vec3(1.0, 0.42, 0.12), vec3(1.0, 0.78, 0.42), 1.0 - y01) * ribs * (0.55 + 0.6 * (1.0 - y01));
          float flame = exp(-(p.x * p.x * 40.0 + pow(p.y + 0.5, 2.0) * 60.0));
          float r = length(vUv);
          float edge = 1.0 - smoothstep(0.6, 1.0, max(abs(vUv.x), abs(vUv.y)));
          vec3 halo = vec3(1.0, 0.55, 0.2) * (0.22 * exp(-r * r * 3.0) + 0.06 * exp(-r * r * 1.6)) * edge;
          vec3 colour = (paper * inside + vec3(1.0, 0.9, 0.6) * flame * 1.5) * flicker + halo * flicker;
          float sky = quarSkyAt(normalize(vWorld - cameraPosition));
          gl_FragColor = vec4(colour * sky * vFade, 0.0);
        }
      `,
      ...asLight(THREE),
    });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    parent.add(this.mesh);
    this.random = seeded(1999);
    this.lanterns = Array.from({ length: LANTERN_COUNT }, () => ({}));
    this.place({ az: 0, el: 0 }, 0);
  }

  release(lantern, t, age) {
    const r = this.random;
    lantern.az = this.heading + (r() * 2 - 1) * 55 * DEG;
    lantern.distance = 30 + r() ** 1.6 * 230;
    lantern.y = -9 + r() * 6;
    lantern.rise = 0.7 + r() * 0.9;
    lantern.drift = 0.4 + r() * 0.7;
    lantern.born = t - age;
    lantern.life = 70 + r() * 40;
  }

  place(heading, t) {
    this.heading = heading.az;
    // Some already up, some just rising.
    for (const lantern of this.lanterns) this.release(lantern, t, this.random() * 60);
  }

  update(t, level) {
    this.material.uniforms.uTime.value = t;
    this.mesh.visible = level > 0.002;
    const right = [Math.cos(this.heading), 0, Math.sin(this.heading)];
    this.lanterns.forEach((lantern, i) => {
      let age = t - lantern.born;
      if (age > lantern.life) {
        this.release(lantern, t, 0);
        age = 0;
      }
      const base = scaled(along(lantern.az, 0), lantern.distance);
      const y = lantern.y + age * lantern.rise;
      const at = plus(base, scaled(right, age * lantern.drift + Math.sin(age * 0.3 + i) * 1.5), [0, y, 0]);
      const away = Math.atan2(y, Math.hypot(at[0], at[2]));
      const fade = smoothstep(0, 4, age) * smoothstep(lantern.life, lantern.life - 12, age) * smoothstep(60 * DEG, 40 * DEG, away);
      this.offset.setXYZ(i, at[0], at[1], at[2]);
      this.fade.setX(i, fade * level);
    });
    this.offset.needsUpdate = true;
    this.fade.needsUpdate = true;
  }
}

// ------------------------------------------------------------------ lightning

/** A jagged path from `a` to `b`, by putting each middle aside at random. */
function jagged(a, b, depth, roughness, random, side) {
  if (depth === 0) return [a, b];
  const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const middle = plus(scaled(plus(a, b), 0.5), scaled(side, (random() - 0.5) * length * roughness), [0, (random() - 0.5) * length * roughness * 0.3, 0]);
  const first = jagged(a, middle, depth - 1, roughness, random, side);
  const second = jagged(middle, b, depth - 1, roughness, random, side);
  return [...first, ...second.slice(1)];
}

/**
 * Lightning: now and then a bolt from the clouds behind the roofs, or a
 * flash within the clouds, in one stroke or two. Its light is told to the
 * sky (`flash`), which lights the clouds and the street.
 *
 * Light that flashes more than three times in a second can bring on a fit in
 * someone with photosensitive epilepsy (WCAG 2.3.1). Real lightning often
 * does; this never flashes more than twice in a second, the second time
 * weaker, and where less motion is asked for (`calm`) it does not flash at
 * all: the clouds light up slowly, faintly, and go dark again.
 */
class Lightning {
  constructor(THREE, mask, parent, { calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false } = {}) {
    this.THREE = THREE;
    this.parent = parent;
    this.calm = calm;
    this.material = new THREE.ShaderMaterial({
      uniforms: { ...mask.uniforms, uFlicker: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute float aSide;
        attribute float aBright;
        varying float vSide;
        varying float vBright;
        varying vec3 vWorld;
        void main() {
          vSide = aSide;
          vBright = aBright;
          vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
          gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uFlicker;
        varying float vSide;
        varying float vBright;
        varying vec3 vWorld;
        ${mask.glsl}
        void main() {
          float across = 1.0 - vSide * vSide;
          vec3 colour = vec3(0.86, 0.9, 1.0) * pow(across, 3.0) * 1.6 + vec3(0.5, 0.58, 1.0) * across * 0.25;
          float sky = quarSkyAt(normalize(vWorld - cameraPosition));
          gl_FragColor = vec4(colour * vBright * uFlicker * sky, 0.0);
        }
      `,
      ...asLight(THREE),
      side: THREE.DoubleSide,
    });
    this.mesh = null;
    this.random = seeded(73);
    this.next = 2;
    this.strokes = [];
    this.direction = along(0, 0.5);
  }

  bolt(heading) {
    const r = this.random;
    const az = heading.az + (r() * 2 - 1) * 45 * DEG;
    const top = scaled(along(az, (20 + r() * 8) * DEG), LIGHTNING_AT);
    const bottom = scaled(along(az + (r() - 0.5) * 6 * DEG, -4 * DEG), LIGHTNING_AT);
    const side = [Math.cos(az), 0, Math.sin(az)];
    const channels = [{ path: jagged(top, bottom, 7, 0.32, r, side), bright: 1, width: 3.2 }];
    for (let n = 0; n < 3; n += 1) {
      const from = channels[0].path[Math.floor((0.15 + r() * 0.45) * channels[0].path.length)];
      const reach = (0.2 + r() * 0.25) * Math.hypot(top[0] - bottom[0], top[1] - bottom[1], top[2] - bottom[2]);
      const to = plus(from, scaled(side, (r() - 0.5) * reach * 1.4), [0, -reach, 0]);
      channels.push({ path: jagged(from, to, 5, 0.38, r, side), bright: 0.45, width: 2 });
    }
    const positions = [];
    const sides = [];
    const brights = [];
    for (const { path, bright, width } of channels) {
      for (const [w, b] of [[width, bright], [width * 9, bright * 0.18]]) {
        for (let i = 0; i + 1 < path.length; i += 1) {
          const a = path[i];
          const c = path[i + 1];
          const seg = unit([c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
          const across = scaled(unit(cross(seg, unit(a))), w);
          const quad = [plus(a, scaled(across, -1)), plus(a, across), plus(c, across), plus(c, scaled(across, -1))];
          for (const k of [0, 1, 2, 0, 2, 3]) {
            positions.push(...quad[k]);
            sides.push(k === 0 || k === 3 ? -1 : 1);
            brights.push(b);
          }
        }
      }
    }
    const geometry = new this.THREE.BufferGeometry();
    geometry.setAttribute('position', new this.THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('aSide', new this.THREE.Float32BufferAttribute(sides, 1));
    geometry.setAttribute('aBright', new this.THREE.Float32BufferAttribute(brights, 1));
    if (this.mesh) {
      this.mesh.geometry.dispose();
      this.mesh.geometry = geometry;
    } else {
      this.mesh = new this.THREE.Mesh(geometry, this.material);
      this.mesh.frustumCulled = false;
      this.mesh.renderOrder = 4;
      this.parent.add(this.mesh);
    }
    this.direction = unit(plus(top, bottom));
  }

  /** The light of the strokes at `t`, 0 to about 1. */
  flash(t) {
    let sum = 0;
    for (const [at, strength] of this.strokes) {
      if (t < at) continue;
      // Struck and dying away; or, calm, coming up over a second and going over two.
      if (this.calm) sum += 0.3 * strength * smoothstep(0, 1, t - at) * (1 - smoothstep(1.2, 3.2, t - at));
      else sum += strength * Math.exp(-(t - at) / 0.07);
    }
    return sum;
  }

  update(t, level, heading) {
    if (level > 0.5 && t >= this.next) {
      const r = this.random;
      const withBolt = r() < 0.7;
      if (withBolt) this.bolt(heading);
      else this.direction = along(heading.az + (r() * 2 - 1) * 60 * DEG, (15 + r() * 25) * DEG);
      this.strokes = [[t, 1]];
      // Now and then a second stroke, once the first has gone dark: weaker,
      // and never a third.
      if (!this.calm && r() < 0.6) this.strokes.push([t + 0.22 + r() * 0.16, 0.35 + r() * 0.25]);
      this.boltShown = withBolt;
      this.next = t + 3.5 + r() * 8;
    }
    const flash = this.flash(t) * level;
    if (this.mesh) {
      this.mesh.visible = this.boltShown && flash > 0.02;
      this.material.uniforms.uFlicker.value = Math.min(1.6, flash);
    }
    return flash;
  }
}

// ------------------------------------------------------------------ shooting stars

/** Shooting stars: up to three at a time, from a radiant above and beside where the phone points. */
class Meteors {
  constructor() {
    this.random = seeded(1833);
    this.slots = [null, null, null];
    this.next = 1;
  }

  update(t, level, heading, uniforms) {
    const r = this.random;
    if (level > 0.3 && t >= this.next) {
      const free = this.slots.findIndex((m) => !m);
      if (free >= 0) {
        const from = along(heading.az + (r() * 2 - 1) * 46 * DEG, (25 + r() * 40) * DEG);
        const radiant = along(heading.az + 100 * DEG, 50 * DEG);
        const way = unit(plus(scaled(from, dot(from, radiant)), scaled(radiant, -1)));
        const bright = r() < 0.12 ? 2.6 : 0.6 + r() * 1.3;
        this.slots[free] = { from, way, start: t, life: 0.45 + r() * 0.9, speed: 0.32 + r() * 0.4, tail: 0.07 + r() * 0.14, bright };
      }
      this.next = t + 1 + r() * 4.5;
    }
    this.slots.forEach((m, i) => {
      const values = uniforms.uMeteor.value[i];
      if (!m) {
        values.set(0, 0, 0, 0);
        return;
      }
      const age = t - m.start;
      if (age > m.life) {
        this.slots[i] = null;
        values.set(0, 0, 0, 0);
        return;
      }
      const head = age * m.speed;
      const shape = Math.sin((Math.PI * age) / m.life) ** 0.6;
      uniforms.uMeteorFrom.value[i].set(...m.from);
      uniforms.uMeteorAlong.value[i].set(...m.way);
      values.set(head, Math.min(m.tail, head), m.bright * shape * level, 0);
    });
  }
}

// ------------------------------------------------------------------ rain and snow

/**
 * Rain round the camera: streaks falling past it, wrapped round a box that
 * goes with it, as light: they catch the light of the sky, more of it when
 * lightning flashes.
 */
class Rain {
  constructor(THREE, parent) {
    const count = 2600;
    const random = seeded(99);
    const base = [];
    const corner = [];
    for (let i = 0; i < count; i += 1) {
      const p = [random(), random(), random()];
      for (const [x, y] of [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]]) {
        base.push(...p);
        corner.push(x, y);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(count * 18), 3));
    geometry.setAttribute('aBase', new THREE.Float32BufferAttribute(base, 3));
    geometry.setAttribute('aCorner', new THREE.Float32BufferAttribute(corner, 2));
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 }, uBox: { value: new THREE.Vector3(14, 10, 14) }, uFall: { value: new THREE.Vector3(1.2, -9, 0.4) },
        uStrength: { value: 0 }, uPixel: { value: 0.001 },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aBase;
        attribute vec2 aCorner;
        uniform float uTime;
        uniform vec3 uBox;
        uniform vec3 uFall;
        uniform float uPixel;
        varying float vAlpha;
        varying float vAcross;
        void main() {
          vec3 rel = mod(aBase * uBox + uFall * uTime - cameraPosition + uBox * 0.5, uBox) - uBox * 0.5;
          vec3 head = cameraPosition + rel;
          vec3 p = head - uFall * 0.035 * aCorner.y;
          vec3 toCamera = cameraPosition - p;
          float away = length(toCamera);
          vec3 side = normalize(cross(uFall, toCamera));
          float width = max(0.0025, away * uPixel * 1.3);
          p += side * aCorner.x * width;
          vAlpha = (0.0025 / width) * smoothstep(0.25, 1.0, away) * (1.0 - smoothstep(uBox.x * 0.32, uBox.x * 0.5, length(rel.xz)));
          vAcross = aCorner.x;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uStrength;
        varying float vAlpha;
        varying float vAcross;
        void main() {
          gl_FragColor = vec4(vec3(0.72, 0.78, 0.88) * vAlpha * (1.0 - vAcross * vAcross) * uStrength, 0.0);
        }
      `,
      ...asLight(THREE),
    });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    parent.add(this.mesh);
  }

  update(t, level, flash, pixel) {
    const u = this.material.uniforms;
    u.uTime.value = t;
    u.uPixel.value = pixel;
    u.uStrength.value = level * (0.55 + 1.6 * flash);
    this.mesh.visible = level > 0.002;
  }
}

/** Rings where drops land, on the ground the model finds. */
class Splashes {
  constructor(THREE, mask, parent) {
    const count = 140;
    const geometry = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1));
    const seed = new Float32Array(count);
    for (let i = 0; i < count; i += 1) seed[i] = i * 7.13 + 0.37;
    geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 1));
    geometry.instanceCount = count;
    this.material = new THREE.ShaderMaterial({
      uniforms: { ...mask.uniforms, uTime: { value: 0 }, uEye: { value: 1.5 }, uStrength: { value: 0 }, uFlash: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute float aSeed;
        uniform float uTime;
        uniform float uEye;
        varying vec2 vUv;
        varying float vAge;
        varying vec3 vWorld;
        float rand(float n) { return fract(sin(n) * 43758.5453); }
        void main() {
          float life = 0.45;
          float cycle = mod(floor((uTime + rand(aSeed) * life) / life), 997.0);
          vAge = fract((uTime + rand(aSeed) * life) / life);
          float k = aSeed + cycle * 13.7;
          float r = mix(1.2, 9.0, sqrt(rand(k)));
          float a = rand(k + 1.3) * 6.2831853;
          vec3 centre = vec3(cameraPosition.x + r * cos(a), cameraPosition.y - uEye, cameraPosition.z + r * sin(a));
          float size = mix(0.02, 0.16, vAge);
          vUv = position.xy * 2.0;
          vWorld = centre + vec3(position.x, 0.0, -position.y) * size * 2.0;
          gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uStrength;
        uniform float uFlash;
        varying vec2 vUv;
        varying float vAge;
        varying vec3 vWorld;
        ${mask.glsl}
        void main() {
          float r = length(vUv);
          float ring = exp(-pow((r - 0.8) / 0.12, 2.0)) * (1.0 - vAge);
          float ground = quarSkyMasks(normalize(vWorld - cameraPosition)).y;
          gl_FragColor = vec4(vec3(0.75, 0.8, 0.9) * ring * ground * uStrength * (0.5 + 1.5 * uFlash), 0.0);
        }
      `,
      ...asLight(THREE),
    });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 9;
    parent.add(this.mesh);
  }

  update(t, level, flash, eye) {
    const u = this.material.uniforms;
    u.uTime.value = t;
    u.uEye.value = eye;
    u.uStrength.value = level;
    u.uFlash.value = flash;
    this.mesh.visible = level > 0.002;
  }
}

/** Snowflakes round the camera, swaying as they fall; the nearest out of focus. */
class Snow {
  constructor(THREE, parent) {
    const count = 2600;
    const random = seeded(31);
    const base = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const phase = new Float32Array(count);
    for (let i = 0; i < count; i += 1) {
      base.set([random(), random(), random()], i * 3);
      size[i] = 0.012 + random() ** 2 * 0.03;
      phase[i] = random();
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(base, 3));
    geometry.setAttribute('aSize', new THREE.Float32BufferAttribute(size, 1));
    geometry.setAttribute('aPhase', new THREE.Float32BufferAttribute(phase, 1));
    this.material = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uBox: { value: new THREE.Vector3(12, 9, 12) }, uFocal: { value: 800 }, uStrength: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aPhase;
        uniform float uTime;
        uniform vec3 uBox;
        uniform float uFocal;
        varying float vAlpha;
        varying float vBlur;
        void main() {
          vec3 fall = vec3(0.25, -1.0, 0.1) * (0.8 + 0.5 * aPhase);
          vec3 rel = mod(position * uBox + fall * uTime - cameraPosition + uBox * 0.5, uBox) - uBox * 0.5;
          rel.x += sin(uTime * 0.7 + aPhase * 6.28) * 0.22;
          rel.z += cos(uTime * 0.53 + aPhase * 4.0) * 0.22;
          vec4 view = viewMatrix * vec4(cameraPosition + rel, 1.0);
          float away = max(-view.z, 0.05);
          vBlur = 1.0 - smoothstep(0.5, 1.8, away);
          float px = aSize * uFocal / away * (1.0 + 1.6 * vBlur);
          gl_PointSize = clamp(px, 1.5, 22.0);
          vAlpha = smoothstep(0.45, 0.9, away) * (1.0 - smoothstep(uBox.x * 0.3, uBox.x * 0.5, length(rel.xz))) * (1.0 - 0.8 * vBlur) * min(1.0, px / 1.5);
          gl_Position = projectionMatrix * view;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uStrength;
        varying float vAlpha;
        varying float vBlur;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          float disc = 1.0 - smoothstep(mix(0.35, 0.9, vBlur), 1.0, r);
          float a = disc * vAlpha * uStrength * 0.9;
          gl_FragColor = vec4(vec3(0.96, 0.97, 1.0) * a, a);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    this.points = new THREE.Points(geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 11;
    parent.add(this.points);
  }

  update(t, level, focal) {
    const u = this.material.uniforms;
    u.uTime.value = t;
    u.uFocal.value = focal;
    u.uStrength.value = level;
    this.points.visible = level > 0.002;
  }
}

// ------------------------------------------------------------------ light

/** A soft sky for the brass and the lacquer to reflect: blue above, the street's dull colours below. */
function skyEnvironment(THREE, renderer) {
  const room = new THREE.Scene();
  const sphere = new THREE.SphereGeometry(10, 48, 24);
  const position = sphere.getAttribute('position');
  const colours = [];
  const [top, horizon, bottom] = [new THREE.Color(0x6d8fc4), new THREE.Color(0xdcd8cf), new THREE.Color(0x4a4238)];
  const c = new THREE.Color();
  for (let i = 0; i < position.count; i += 1) {
    const up = position.getY(i) / 10;
    if (up > 0) c.lerpColors(horizon, top, Math.min(1, up * 1.4));
    else c.lerpColors(horizon, bottom, Math.min(1, -up * 3));
    colours.push(c.r, c.g, c.b);
  }
  sphere.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  room.add(new THREE.Mesh(sphere, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const sun = new THREE.Mesh(new THREE.SphereGeometry(0.8, 16, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 5.6, 5) }));
  sun.position.set(-5, 6, 4);
  room.add(sun);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(room, 0.02);
  pmrem.dispose();
  return target.texture;
}

// ------------------------------------------------------------------ all of it

/**
 * The looks, together: one group shown at a time (`show`), its parts
 * switched on and off (`set`), and everything brought up to date with each
 * frame (`update`, from the session's `onFrame`).
 */
export class SkyLooks {
  constructor(THREE, { renderer, scene, camera, session, sky, mask, module }) {
    this.THREE = THREE;
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.session = session;
    this.sky = sky;
    const v3 = () => new THREE.Vector3();
    this.uniforms = {
      uTime: { value: 0 }, uPixel: { value: 0.001 }, uLooks: { value: new THREE.Vector4() }, uRainbow: { value: 0 },
      uNight: { value: new THREE.Vector4() },
      uMoonDir: { value: v3() }, uMoonRight: { value: v3() }, uMoonUp: { value: v3() }, uMoonSize: { value: Math.sin(MOON_RADIUS) },
      uMoonSun: { value: new THREE.Vector3(0.78, 0.1, 0.62).normalize() }, uMoonMap: { value: moonMap(THREE) }, uMilkyWay: { value: milkyWayPicture(THREE, renderer) }, uNoise: { value: noisePicture(THREE) },
      uGalPole: { value: v3() }, uGalCentre: { value: v3() }, uGalSide: { value: v3() },
      uPlanetDir: { value: v3() }, uPlanetAxis: { value: v3() }, uPlanetEast: { value: v3() }, uPlanetSun: { value: v3() },
      uPlanetSize: { value: Math.sin(PLANET_RADIUS) },
      uMoonlets: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] },
      uAuroraRight: { value: v3() }, uAuroraAhead: { value: v3() },
      uMeteorFrom: { value: [v3(), v3(), v3()] }, uMeteorAlong: { value: [v3(), v3(), v3()] },
      uMeteor: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] },
      uDuskGlow: { value: v3() }, uWind: { value: new THREE.Vector2() },
      uFlashDir: { value: new THREE.Vector3(0, 0.5, -1).normalize() }, uFlash: { value: 0 },
      uBowCentre: { value: v3() }, uClearing: { value: 0 }, uSnowCover: { value: 0 }, uEyeHeight: { value: 1.5 },
    };
    this.layer = new module.SkyLayer(THREE, mask, { fragment: SKY_LOOKS_GLSL, uniforms: this.uniforms });
    scene.add(this.layer.object);

    // Far things, kept round the camera.
    this.far = new THREE.Group();
    this.far.name = 'quar-sky-far';
    scene.add(this.far);
    this.balloons = new Balloons(THREE, mask, this.far);
    this.airship = new Airship(THREE, mask, this.far);
    this.lanterns = new Lanterns(THREE, mask, this.far);
    this.lightning = new Lightning(THREE, mask, this.far);
    this.meteors = new Meteors();
    // Near things, in the world round the camera.
    this.rain = new Rain(THREE, scene);
    this.splashes = new Splashes(THREE, mask, scene);
    this.snow = new Snow(THREE, scene);

    this.hemisphere = new THREE.HemisphereLight(0xb9cff2, 0x5d5244, 1.2);
    this.sunlight = new THREE.DirectionalLight(0xfff2dc, 2.2);
    scene.add(this.hemisphere, this.sunlight, this.sunlight.target);
    renderer.toneMapping = THREE.NeutralToneMapping;
    try {
      scene.environment = skyEnvironment(THREE, renderer);
    } catch (err) {
      console.warn('No reflections for the sky\'s metal:', err);
    }

    this.group = 'night';
    this.chosen = {};
    for (const [name, group] of Object.entries(SKY_GROUPS)) this.chosen[name] = new Set(group.first);
    // How far each look and part is shown (0 to 1), moving towards whether it should be.
    this.levels = {};
    for (const name of ['night', 'dusk', 'snow', 'storm', 'rainbow', ...Object.keys(SKY_GROUPS.night.parts), ...Object.keys(SKY_GROUPS.flying.parts)]) this.levels[name] = 0;
    this.placed = false;
    this.began = null;
    this.t = 0;
    this.snowCover = 0;
    this.clearing = 0;
    this.flash = 0;
    this.eye = 1.5;
    this.lastEye = -Infinity;
    this.heading = { az: 0, el: 0 };
    this.duskAz = 0;
    this.bufferSize = new THREE.Vector2();
    this.onChange = () => {};
    // Placed again where the phone points when the world starts afresh, or the session again.
    session.onReset?.(() => {
      this.placed = false;
    });
    session.onEnd?.(() => {
      this.placed = false;
    });
    // Everything somewhere from the start; placed again where the phone points once it is tracked.
    this.placeGalaxy(0);
    for (const group of Object.values(SKY_GROUPS)) for (const part of Object.keys(group.parts)) this.placePart(part);
  }

  /** The parts of a group, with whether each is on. */
  parts(group = this.group) {
    return Object.entries(SKY_GROUPS[group].parts).map(([name, words]) => ({ name, words, on: this.chosen[group].has(name) }));
  }

  /** Show a group, its parts as they were last chosen, placed where the phone points. */
  show(group) {
    if (!SKY_GROUPS[group]) return;
    this.group = group;
    this.bringHere();
    this.onChange();
  }

  /** Switch a part of the shown group on or off (a weather replaces the one before). */
  set(part, on) {
    const group = this.group;
    const parts = SKY_GROUPS[group];
    if (!parts.parts[part]) return;
    const chosen = this.chosen[group];
    if (on) {
      if (parts.oneAtATime) chosen.clear();
      chosen.add(part);
      this.placePart(part);
    } else if (!parts.oneAtATime) {
      chosen.delete(part);
    }
    this.onChange();
  }

  /** Bring everything of the shown group to where the phone points. */
  bringHere() {
    if (this.group === 'night') this.placeGalaxy(headingOf(this.camera).az);
    for (const part of this.chosen[this.group]) this.placePart(part);
  }

  /** Whether a part is on (of the group shown). */
  isOn(part) {
    return this.chosen[this.group].has(part);
  }

  placePart(part) {
    const heading = headingOf(this.camera);
    this.heading = heading;
    const u = this.uniforms;
    const { az } = heading;
    const el = clamp(heading.el, 12 * DEG, 55 * DEG);
    const set = (uniform, v) => uniform.value.set(v[0], v[1], v[2]);
    switch (part) {
      case 'moon': {
        // Where the phone points, or beside the planet where that is up there.
        let [moonAz, moonEl] = [az, el];
        if (this.chosen.night.has('planet')) {
          const planet = u.uPlanetDir.value;
          [moonAz, moonEl] = besideIt([planet.x, planet.y, planet.z], along(az, el), [12 * DEG, 60 * DEG], 1, az);
        }
        const d = along(moonAz, moonEl);
        let right = unit(cross(d, [0, 1, 0]));
        let up = cross(right, d);
        const tilt = 22 * DEG;
        [right, up] = [plus(scaled(right, Math.cos(tilt)), scaled(up, Math.sin(tilt))), plus(scaled(up, Math.cos(tilt)), scaled(right, -Math.sin(tilt)))];
        set(u.uMoonDir, d);
        set(u.uMoonRight, right);
        set(u.uMoonUp, up);
        break;
      }
      case 'planet': {
        let [planetAz, planetEl] = [az, clamp(heading.el, 16 * DEG, 36 * DEG)];
        // Where the phone points, or beside the Moon where that is up there.
        if (this.chosen.night.has('moon')) {
          const moon = u.uMoonDir.value;
          [planetAz, planetEl] = besideIt([moon.x, moon.y, moon.z], along(planetAz, planetEl), [16 * DEG, 36 * DEG], -1, az);
        }
        const p = along(planetAz, planetEl);
        const right = unit(cross(p, [0, 1, 0]));
        const up = cross(right, p);
        const toward = scaled(p, -1);
        const open = 24 * DEG;
        const lean = -16 * DEG;
        let axis = plus(scaled(up, Math.cos(open)), scaled(toward, Math.sin(open)));
        axis = unit(plus(scaled(axis, Math.cos(lean)), scaled(cross(p, axis), Math.sin(lean))));
        const east = unit(cross(axis, toward));
        const sun = unit(plus(scaled(right, -0.55), scaled(up, 0.3), scaled(toward, 0.78)));
        set(u.uPlanetDir, p);
        set(u.uPlanetAxis, axis);
        set(u.uPlanetEast, east);
        set(u.uPlanetSun, sun);
        const r = Math.sin(PLANET_RADIUS);
        const across = unit(cross(axis, p));
        [[3.1, 0.25, 0.045], [-4.3, -0.4, 0.06], [5.6, 0.9, 0.035]].forEach(([k, lift, size], i) => {
          const m = unit(plus(p, scaled(across, k * r), scaled(axis, lift * r)));
          u.uMoonlets.value[i].set(m[0], m[1], m[2], size * r);
        });
        break;
      }
      case 'aurora':
        set(u.uAuroraRight, [Math.cos(az), 0, Math.sin(az)]);
        set(u.uAuroraAhead, along(az, 0));
        break;
      case 'snow':
        this.snowCover = Math.min(this.snowCover, 0.05);
        break;
      case 'rainbow':
        set(u.uBowCentre, along(az, -12 * DEG));
        this.clearing = 0;
        break;
      case 'balloons':
        this.balloons.place(heading, this.t);
        break;
      case 'airship':
        this.airship.place(heading, this.t);
        break;
      case 'lanterns':
        this.lanterns.place(heading, this.t);
        this.duskAz = az + 35 * DEG;
        set(u.uDuskGlow, along(this.duskAz, 0));
        break;
      default:
        break;
    }
  }

  /** The Milky Way arching over where the phone points, its bright core low to the left. */
  placeGalaxy(az) {
    const centre = along(az - 25 * DEG, 10 * DEG);
    const other = along(az + 70 * DEG, 62 * DEG);
    const pole = unit(cross(centre, other));
    const u = this.uniforms;
    u.uGalPole.value.set(...pole);
    u.uGalCentre.value.set(...centre);
    u.uGalSide.value.set(...cross(pole, centre));
  }

  /** What each look and part is meant to be now. */
  targets() {
    const group = this.group;
    const chosen = this.chosen[group];
    const night = group === 'night';
    const weather = group === 'weather';
    const flying = group === 'flying';
    return {
      night: night ? 1 : 0,
      dusk: flying && chosen.has('lanterns') ? 1 : 0,
      snow: weather && chosen.has('snow') ? 1 : 0,
      storm: weather && chosen.has('storm') ? 1 : 0,
      rainbow: weather && chosen.has('rainbow') ? 1 : 0,
      moon: night && chosen.has('moon') ? 1 : 0,
      aurora: night && chosen.has('aurora') ? 1 : 0,
      meteors: night && chosen.has('meteors') ? 1 : 0,
      planet: night && chosen.has('planet') ? 1 : 0,
      balloons: flying && chosen.has('balloons') ? 1 : 0,
      lanterns: flying && chosen.has('lanterns') ? 1 : 0,
      airship: flying && chosen.has('airship') ? 1 : 0,
    };
  }

  /** How far a look or part is shown, eased (looks passing into each other add up to 1 throughout). */
  shown(name) {
    return smoothstep(0, 1, this.levels[name]);
  }

  /** With each frame drawn, before the scene is drawn: `frame` is the session's. */
  update(frame) {
    if (this.began === null) this.began = frame.time;
    const t = (frame.time - this.began) / 1000;
    const dt = clamp(frame.delta || 0, 0, 0.1);
    this.t = t;
    // Where the phone points, once the world is levelled: until then which way is up is a guess.
    if (!this.placed && frame.tracked && (this.session.levelled ?? true)) {
      this.placed = true;
      this.bringHere();
    }
    for (const [name, target] of Object.entries(this.targets())) {
      const level = this.levels[name];
      const step = dt / FADE_S;
      this.levels[name] = target > level ? Math.min(target, level + step) : Math.max(target, level - step);
    }
    const shown = (name) => this.shown(name);
    const u = this.uniforms;
    u.uTime.value = t;
    u.uLooks.value.set(shown('night'), shown('dusk'), shown('snow'), shown('storm'));
    u.uRainbow.value = shown('rainbow');
    u.uNight.value.set(shown('moon'), shown('aurora'), shown('planet'), shown('meteors'));
    u.uWind.value.set(t * 0.9, t * 0.35);

    // The view's size of a pixel, for stars and thin streaks.
    const projection = this.camera.projectionMatrix.elements;
    const fovY = 2 * Math.atan(1 / Math.max(projection[5], 1e-3));
    const size = this.renderer.getDrawingBufferSize(this.bufferSize);
    const pixel = fovY / Math.max(size.y, 1);
    u.uPixel.value = pixel;

    // How high the eye is above the ground, in the world's units, a few times a second.
    if (t - this.lastEye > 0.5) {
      this.lastEye = t;
      const above = this.session.aboveFloor?.(this.camera.position.toArray());
      this.eye = above && above > 0.3 ? above : this.session.units === 'metres' ? 1.4 : 1.5;
    }
    u.uEyeHeight.value = this.eye;

    const heading = headingOf(this.camera);
    this.heading = heading;
    this.far.position.copy(this.camera.position);

    // Snow settles over a minute, and goes quicker than it came.
    const snowing = shown('snow');
    this.snowCover = snowing > 0.5 ? Math.min(0.92, this.snowCover + dt / 55) : Math.max(0, this.snowCover - dt / 4);
    u.uSnowCover.value = this.snowCover * (0.15 + 0.85 * snowing);
    this.clearing = Math.min(1, this.clearing + dt / 9);
    u.uClearing.value = smoothstep(0, 1, this.clearing);

    const storm = shown('storm');
    this.flash = this.lightning.update(t, storm, heading);
    u.uFlash.value = this.flash;
    u.uFlashDir.value.set(...this.lightning.direction);
    this.meteors.update(t, shown('meteors'), heading, u);

    const dusk = shown('dusk');
    this.balloons.update(t, shown('balloons'), dusk);
    this.airship.update(t, shown('airship'));
    this.lanterns.update(t, shown('lanterns'));
    this.rain.update(t, storm, this.flash, pixel);
    this.splashes.update(t, storm, this.flash, this.eye);
    const focal = size.y / 2 / Math.tan(fovY / 2);
    this.snow.update(t, snowing, focal);

    // Light for what flies: the day's, or the last of the sunset's.
    const sunDir = dusk > 0.5 ? along(this.duskAz, 5 * DEG) : along(this.balloons.heading - 50 * DEG, 40 * DEG);
    this.sunlight.position.set(...sunDir).multiplyScalar(100).add(this.camera.position);
    this.sunlight.target.position.copy(this.camera.position);
    this.sunlight.color.setRGB(1, 0.95 - 0.3 * dusk, 0.86 - 0.5 * dusk);
    this.sunlight.intensity = 2.2 - 1.4 * dusk;
    this.hemisphere.color.setRGB(0.73 - 0.35 * dusk, 0.81 - 0.5 * dusk, 0.95 - 0.4 * dusk);
    this.hemisphere.intensity = 1.2 - 0.7 * dusk;
    this.scene.environmentIntensity = 1 - 0.7 * dusk;
  }

  /** For the tests and the console: what is shown, and how far. */
  state() {
    return {
      group: this.group,
      parts: [...this.chosen[this.group]],
      levels: { ...this.levels },
      flash: this.flash,
      snowCover: this.snowCover,
      heading: this.heading,
    };
  }
}

// ------------------------------------------------------------------ loading

/** A skyline under a crescent Moon and stars, in dots, in centimetres. */
function skyDots() {
  const points = [];
  const random = seeded(12);
  const buildings = [[-12, -8.6, 5], [-8.6, -5.4, 8], [-5.4, -1.6, 4.4], [-1.6, 1.8, 9.4], [1.8, 5.6, 6], [5.6, 8.8, 10.2], [8.8, 12, 4.2]];
  let lastTop = 0;
  // The skyline nearest (z 0), the Moon behind it, the stars furthest: the nearer, the brighter.
  for (const [x0, x1, top] of buildings) {
    for (let y = Math.min(lastTop, top); y <= Math.max(lastTop, top); y += 0.55) points.push([x0, y, 0]);
    for (let x = x0; x <= x1; x += 0.55) points.push([x, top, 0]);
    lastTop = top;
    // A few lit windows.
    for (let y = 1.2; y < top - 0.8; y += 1.6) {
      for (let x = x0 + 0.8; x < x1 - 0.5; x += 1.1) if (random() < 0.35) points.push([x, y, 0]);
    }
  }
  for (let y = lastTop; y >= 0; y -= 0.55) points.push([12, y, 0]);
  // A spire on the tallest.
  for (let y = 9.4; y <= 11.8; y += 0.5) points.push([0.1, y, 0]);
  // The crescent.
  for (let a = -2.2; a <= 2.2; a += 0.16) {
    for (const r of [2.0, 1.55]) {
      const [x, y] = [-6.5 + r * Math.cos(a + Math.PI / 2 + 0.5), 15 + r * Math.sin(a + Math.PI / 2 + 0.5)];
      const inner = Math.hypot(x - (-6.5 + 0.9), y - (15 + 0.5));
      if (inner > 1.75) points.push([x, y, -2]);
    }
  }
  for (let n = 0; n < 34; n += 1) points.push([-12 + random() * 24, 11.5 + random() * 7, -6 + random() * 3]);
  return points;
}

/** The sky model loading: a skyline and its sky, lit from the top down as the files come. */
export class LoadingSky extends LoadingDots {
  constructor(canvas, options = {}) {
    super(canvas, skyDots(), { from: 'top', turn: false, ...options });
  }
}
