/**
 * Quaylight, drawn: the city's houses, quays and bridges, its boats, people
 * and lamps, the light of the hour, and the water of its canals with the
 * houses mirrored in it. What happens in it is quar-quaylight-life.js; where
 * things stand, quar-quaylight-plan.js; the shapes, quar-quaylight-build.js
 * and quar-quaylight-boats.js.
 *
 * Everything is in the plan's axes and metres, under `root`, which the page
 * puts down, turns and sizes. `world` holds the dusk that falls over the view.
 */
import { BRIDGES, CITY, SQUARES, groundAt, seeded } from './quar-quaylight-plan.js?v=72950b3129';
import { Soup, buildArches, buildGround, buildHouses, buildLandmarks, buildLeaf, buildPiers, buildQuays, buildSmall, light, LEAF_TURN } from './quar-quaylight-build.js?v=1787b65722';
import { compiled } from './quar-compile.js?v=4f7750d627';
import { SHAPES, loadShape, pigeon, walker } from './quar-quaylight-boats.js?v=16d41ea3df';
import { DAY, darkAt } from './quar-quaylight-life.js?v=fdce12c36a';

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix3 = (a, b, t) => a.map((v, k) => lerp(v, b[k], t));

/** As far away as the city is looked at from where its real size is not known. */
export const VIEW_DISTANCE = 1.15;

/** What stands in the mirror of the water is on this layer as well. */
const MIRRORED = 1;
/** How often the shadows are drawn again, in seconds. */
const SHADOWS_EVERY_S = 1 / 12;
/** The shadows' box, from the sun: from and to, for a city a metre wide. */
const SHADOWS_FROM = 0.2;
const SHADOWS_TO = 2.4;
/**
 * A sail or a flag asks for its shade this far (metres of the city) off its
 * cloth, on the side the sun is, and a little towards the sun: it flutters and
 * its shadow does not, so that it lay in its own shadow by turns, and
 * flickered. The next sail is 40 mm off, a house further: those shade it as
 * before. (And the ship goes 2 mm on between two drawings of the shadows: see
 * `uThen`.)
 */
const CLOTH_CLEAR = { off: 0.0055, sunward: 0.003 };

// --------------------------------------------------------------------- the light

/** The sun or the moon, and the sky, at an hour from 6 to 30. */
export function lightAt(hour) {
  const h = hour >= 30 ? hour - 24 : hour;
  const dark = darkAt(h);
  const share = (h - DAY.rise) / (DAY.set - DAY.rise);
  const up = share > 0 && share < 1 ? Math.sin(Math.PI * share) : 0;
  const day = smoothstep(0, 0.2, up);
  const around = lerp(1.15, -1.15, clamp(share));   // from the right, round behind the person, to the left
  const high = lerp(0.13, 1.02, up ** 0.8);
  const sun = [Math.sin(around) * Math.cos(high), Math.sin(high), Math.cos(around) * Math.cos(high) * 0.62 + 0.16];
  const moon = [-0.42, 0.72, 0.52];
  const isSun = day > 0.001;
  const way = isSun ? sun : moon;
  const long = Math.hypot(...way);
  const low = 1 - smoothstep(0.12, 0.62, up);
  const gold = isSun ? low * (1 - dark) : 0;
  return {
    dark,
    way: way.map((v) => v / long),
    colour: isSun ? mix3([1, 0.94, 0.84], [1, 0.52, 0.24], low * 0.86) : [0.52, 0.66, 1],
    power: isSun ? 2.95 * day : 0.95 * smoothstep(0.55, 1, dark),
    skyUp: mix3(mix3([0.2, 0.42, 0.78], [0.28, 0.32, 0.6], gold), [0.012, 0.022, 0.07], dark),
    skyLow: mix3(mix3([0.66, 0.8, 0.92], [1.0, 0.56, 0.32], gold), [0.05, 0.07, 0.16], dark),
    above: mix3(mix3([0.72, 0.82, 1], [0.9, 0.68, 0.66], gold), [0.17, 0.23, 0.46], dark),
    below: mix3([0.52, 0.45, 0.36], [0.05, 0.055, 0.1], dark),
    round: lerp(lerp(1.2, 1.0, gold), 2.1, dark),
  };
}

// ---------------------------------------------------------------------- shaders

const f = (v) => { const s = String(v); return /[.e]/.test(s) ? s : `${s}.0`; };

const CITY_GLSL = /* glsl */ `
  uniform float uTime;
  uniform float uDark;
  uniform float uLit;
  uniform float uWaterY;
  uniform float uMirroring;
  uniform vec3 uEye;
  uniform vec3 uWarm;
  uniform vec4 uSeek;
  uniform sampler2D uShore;
  uniform vec4 uShoreBox;
  uniform sampler2D uMap;
  uniform sampler2D uNoise;

  float hash1(vec2 p) {
    p = fract(p * vec2(0.1031, 0.1137) + 0.317);
    p += dot(p, p.yx + 33.33);
    return fract((p.x + p.y) * p.x);
  }
  // Smooth noise, 0 to 1: "size" metres across.
  float soft(vec2 p, float size) { return texture2D(uNoise, p / (size * 16.0)).r; }
  float shoreAt(vec2 p) { return texture2D(uShore, (p - uShoreBox.xy) * uShoreBox.zw).r; }
  // The lamps' light on the ground, how open it lies to the sky, and how high it is.
  vec4 mapAt(vec2 p) { return texture2D(uMap, vec2(p.x / ${f(2 * CITY.x)} + 0.5, p.y / ${f(2 * CITY.z)} + 0.5)); }
  // What stands between the eye and the boat being steered opens, like glass: how much of it is left there.
  float inTheWay(vec3 p) {
    if (uSeek.w < 0.01 || uMirroring > 0.5) return 1.0;
    vec3 to = uSeek.xyz - uEye;
    float t = dot(p - uEye, to) / dot(to, to);
    if (t < 0.0 || t > 0.93 || p.y < uWaterY + 0.0085) return 1.0;
    float off = distance(p, uEye + to * t);
    return smoothstep(0.036, 0.05, off / max(0.35, t) + (1.0 - uSeek.w) * 0.05);
  }
  float lampsAt(vec3 p) {
    float up = max(0.0, p.y - ${f(CITY.quay)});
    return mapAt(p.xz).r * exp(-up * up / 0.00042);
  }
`;

const VERTEX_HEAD = /* glsl */ `
  uniform mat4 uToCity;
  varying vec3 vCity;
  varying vec3 vFace;
  attribute vec4 extra;
  varying vec4 vExtra;
  varying vec2 vMetres;
`;

/** What opens before the boat being steered. */
const OPENS = new Set(['walls', 'roofs', 'stone', 'chimney', 'green', 'cloth', 'gold']);

/** Kinds of paint: GLSL that works on `diffuseColor.rgb`, `glow` and `open` (how much of the sky's light gets there). */
const PAINT = {
  /** The walls: plaster over brick, windows with their frames and shutters, lit one by one as it gets dark. */
  walls: /* glsl */ `
    vec2 uv = vMetres * 1000.0;
    float wide = vExtra.x * 1000.0;
    float tall = vExtra.y * 1000.0;
    float seed = vExtra.z;
    float code = mod(vExtra.w + 0.5, 8.0);
    float wet = step(7.5, vExtra.w);
    float aa = max(0.02, max(fwidth(vMetres.x), fwidth(vMetres.y)) * 1000.0);
    vec3 plaster = diffuseColor.rgb;
    float patchy = soft(vMetres + seed * 0.0173, 0.0032);
    float fine = soft(vMetres * 1.7 + seed * 0.031, 0.0009);
    plaster *= 0.8 + 0.28 * patchy + 0.16 * (fine - 0.5);
    // Where the plaster has come away: brick.
    float row = floor(uv.y / 0.62);
    vec2 course = vec2(uv.x / 1.55 + mod(row, 2.0) * 0.5, uv.y / 0.62);
    vec2 inBrick = fract(course);
    float joint = smoothstep(0.0, 0.14, inBrick.x) * smoothstep(0.0, 0.24, inBrick.y);
    float crisp = clamp(1.5 - aa * 3.2, 0.0, 1.0);
    vec3 bricks = mix(vec3(0.33, 0.155, 0.1), mix(vec3(0.44, 0.38, 0.31), vec3(0.34, 0.13, 0.075) * (0.7 + 0.65 * hash1(floor(course) + seed)), joint), crisp);
    float bare = smoothstep(0.86, 0.89, patchy + 0.24 * (1.0 - smoothstep(0.0, 10.0, uv.y)) + 0.09 * (fine - 0.5) + 0.1 * (hash1(vec2(seed, 31.0)) - 0.5));
    if (code > 4.5) bare = max(bare, 1.0);
    vec3 wall = mix(plaster, bricks, bare * step(code, 3.5) + step(4.5, code));
    if (code > 4.5) {
      // The tower: long shallow ribs of brick between white edges.
      float rib = abs(fract(uv.x / wide * 4.0) - 0.5);
      wall *= mix(1.0, 0.72, (1.0 - smoothstep(0.32, 0.4, rib)) * step(4.0, uv.y));
      float slit = max(abs(uv.x - wide * 0.5) - 0.42, abs(mod(uv.y, 15.0) - 7.5) - 1.3);
      wall = mix(vec3(0.02), wall, clamp(slit / aa + 0.5, 0.0, 1.0));
    }
    float rows = 1.0;
    if (code < 2.6) {
      bool palace = code > 0.6 && code < 1.6;
      bool side = code > 1.6;
      float floors = max(2.0, floor((tall - 2.4) / (palace ? 13.8 : 10.3) + 0.42));
      float high = (tall - 1.6) / floors;
      float level = clamp(floor(uv.y / high), 0.0, floors - 1.0);
      float y = uv.y - (level + 0.5) * high;
      float pitch = palace ? 4.8 : 5.4 + 1.5 * hash1(vec2(seed, 3.0));
      float columns = max(1.0, floor((wide - 2.4) / pitch));
      float cell = (wide - 2.4) / columns;
      float column = clamp(floor((uv.x - 1.2) / cell), 0.0, columns - 1.0);
      float x = uv.x - 1.2 - (column + 0.5) * cell;
      float inside = step(1.2, uv.x) * step(uv.x, wide - 1.2) * step(0.0, uv.y) * step(uv.y, tall - 1.3);
      float middle = palace ? step(abs(column + 0.5 - columns * 0.5), max(1.0, columns * 0.23)) : 0.0;
      float one = hash1(vec2(column * 7.0 + level * 31.0, seed + (side ? 5.0 : 0.0)));
      if (side && one < 0.46) inside = 0.0;
      float halfWide = palace ? (middle > 0.5 ? cell * 0.41 : 1.18) : 0.95 + 0.22 * hash1(vec2(seed, 8.0));
      float halfHigh = high * (palace ? (level > 0.5 && level < 1.5 ? 0.345 : 0.29) : 0.24);
      float shape = palace ? 2.0 : floor(hash1(vec2(seed, 1.0)) * 2.4);
      float ground = 1.0 - step(0.5, level);
      float door = 0.0;
      if (ground > 0.5 && !side) {
        float at = floor(hash1(vec2(seed, 12.0)) * columns);
        if (abs(column - at) < 0.5 || (palace && abs(column + 0.5 - columns * 0.5) < 0.6)) { door = 1.0; halfWide = palace ? 2.1 : 1.45; halfHigh = high * 0.4; y += high * 0.1; shape = palace ? 1.0 : shape; }
        else { halfHigh *= 0.72; }
      }
      // The opening: straight, round or pointed at its top.
      vec2 q = vec2(abs(x), y);
      float spring = halfHigh - halfWide * (shape < 0.5 ? 0.0 : shape < 1.5 ? 1.0 : 1.25);
      float sd = max(q.x - halfWide, -y - halfHigh);
      if (shape < 0.5) sd = max(sd, y - halfHigh);
      else if (y > spring) sd = shape < 1.5 ? length(q - vec2(0.0, spring)) - halfWide : length(q - vec2(-halfWide * 0.62, spring)) - halfWide * 1.62;
      float frame = clamp(0.5 - (sd - (palace ? 0.62 : 0.42)) / aa, 0.0, 1.0) * inside;
      float hole = clamp(0.5 - sd / aa, 0.0, 1.0) * inside;
      // A shadow under its lintel and beside it, as deep as the wall is thick.
      float deep = clamp(0.5 - (sd + 0.42) / aa, 0.0, 1.0);
      float sill = clamp(0.5 - max(q.x - halfWide - 0.55, abs(y + halfHigh + 0.32) - 0.24) / aa, 0.0, 1.0) * inside * (1.0 - door);
      float drip = (1.0 - smoothstep(0.0, 3.4, -y - halfHigh)) * step(y, -halfHigh) * smoothstep(halfWide + 0.8, halfWide * 0.4, q.x) * inside;
      wall *= 1.0 - 0.2 * drip * fine * 1.6;
      // Shutters, folded back.
      float shuts = step(0.38, hash1(vec2(seed, 21.0))) * step(shape, 0.5) * step(0.5, level) * (palace ? 0.0 : 1.0) * inside;
      float leaf = max(abs(q.x - halfWide * 1.62) - halfWide * 0.52, abs(y) - halfHigh);
      vec3 paint = mix(vec3(0.035, 0.12, 0.075), mix(vec3(0.05, 0.12, 0.17), vec3(0.17, 0.09, 0.045), step(0.62, hash1(vec2(seed, 5.0)))), step(0.45, hash1(vec2(seed, 9.0))));
      float slats = mix(0.86, 0.68 + 0.4 * abs(fract(uv.y / 0.34) - 0.5) * 2.0, clamp(1.6 - aa * 7.0, 0.0, 1.0));
      wall = mix(wall, paint * slats * 1.25, clamp(0.5 - leaf / aa, 0.0, 1.0) * shuts);
      vec3 stone = vec3(0.74, 0.69, 0.6) * (0.85 + 0.2 * fine);
      wall = mix(wall, stone, max(frame, sill));
      // Glass: the sky's light on it by day, a lamp behind it by night, bars across.
      float bars = min(abs(q.x), abs(abs(y - halfHigh * 0.25) - halfHigh * 0.36));
      float bar = clamp(0.5 - (bars - 0.12) / aa, 0.0, 1.0) * (1.0 - door) * (palace ? 0.6 : 1.0);
      vec3 glass = mix(vec3(0.03, 0.04, 0.05), vec3(0.1, 0.14, 0.18), smoothstep(-halfHigh, halfHigh, y)) * (1.0 - uDark * 0.7);
      vec3 wood = vec3(0.09, 0.05, 0.028) * (0.7 + 0.5 * abs(fract(uv.x / 0.7) - 0.5));
      vec3 behind = mix(glass, wood, door);
      behind = mix(behind, stone * 0.55, bar * 0.8);
      wall = mix(wall, behind * mix(1.0, 0.55, 1.0 - deep), hole);
      float lamp = step(hash1(vec2(one * 91.0, seed * 1.7)), uLit * (palace ? 1.35 : 1.0) * (door > 0.5 ? 0.35 : 1.0));
      vec3 tone = mix(vec3(1.0, 0.44, 0.11), vec3(1.0, 0.66, 0.3), hash1(vec2(one, 4.0)));
      float drawn = 0.45 + 0.55 * smoothstep(-0.9, 0.5, y / halfHigh + 0.7 * sin(one * 40.0));
      glow += tone * lamp * hole * (1.0 - bar * 0.75) * drawn * (0.62 + 0.5 * hash1(vec2(one, 6.0)));
      // Lines of white stone between the floors of a palace, and at its corners.
      if (palace) {
        float line = abs(mod(uv.y + 0.2, high) - 0.2) - 0.3;
        wall = mix(wall, stone, clamp(0.5 - line / aa, 0.0, 1.0) * step(high * 0.5, uv.y) * step(uv.y, tall - 2.0) * (1.0 - hole));
        float quoin = min(uv.x, wide - uv.x) - (0.7 + 0.45 * step(0.5, fract(uv.y / 3.2)));
        wall = mix(wall, stone, clamp(0.5 - quoin / aa, 0.0, 1.0) * (1.0 - hole));
      }
      rows = 1.0 - 0.32 * (1.0 - smoothstep(0.0, 1.6, tall - uv.y));
    } else if (code > 3.5 && code < 4.5) {
      // The church's marble: panels and thin dark lines.
      float panel = min(abs(fract(uv.x / 4.6) - 0.5) * 4.6, abs(fract(uv.y / 5.6) - 0.5) * 5.6);
      wall = mix(wall * 0.72, wall, smoothstep(0.1, 0.1 + aa, panel));
      float light1 = max(abs(mod(uv.x, 6.2) - 3.1) - 0.8, abs(uv.y - tall * 0.52) - tall * 0.16);
      float pane = clamp(0.5 - light1 / aa, 0.0, 1.0) * step(3.0, uv.y);
      wall = mix(wall, vec3(0.05, 0.06, 0.08), pane);
      glow += vec3(1.0, 0.66, 0.3) * pane * uDark * 1.1;
    }
    // Damp from below, green by the water.
    float over = vCity.y - uWaterY;
    float damp = 1.0 - smoothstep(0.0, 0.0085, over + 0.004 * (patchy - 0.5));
    wall *= mix(1.0, 0.62, damp * 0.8);
    wall = mix(wall, vec3(0.035, 0.06, 0.028) * (0.6 + fine), wet * (1.0 - smoothstep(0.0008, 0.0034, over + 0.0016 * (fine - 0.5))));
    diffuseColor.rgb = wall;
    vec3 before = vCity + vFace * 0.0055;
    open = mix(0.3 + 0.7 * mapAt(before.xz).g, 1.0, smoothstep(0.0, 0.055, vCity.y - ${f(CITY.quay)})) * rows;
    lamps = lampsAt(before);
  `,

  /** Tiles: rows of half-round ones, each a little different; lead and copper where extra.w is 2. */
  roofs: /* glsl */ `
    float aa = max(0.02, max(fwidth(vMetres.x), fwidth(vMetres.y)) * 1000.0);
    vec2 uv = vMetres * 1000.0;
    float moss = soft(vCity.xz + 0.31, 0.006);
    if (vExtra.w < 0.5) {
      float crisp = clamp(1.7 - aa * 1.7, 0.0, 1.0);
      vec2 tile = vec2(uv.x / 1.12, uv.y / 2.1);
      float odd = hash1(floor(tile) + floor(vExtra.z));
      float round1 = 0.5 + 0.5 * cos((fract(tile.x) - 0.5) * 6.2832);
      float lip = smoothstep(0.0, 0.2, fract(tile.y));
      float shape = mix(0.8, (0.42 + 0.62 * round1) * (0.72 + 0.28 * lip), crisp);
      diffuseColor.rgb *= shape * mix(1.0, 0.74 + 0.52 * odd, crisp) * (0.86 + 0.3 * moss);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13, 0.14, 0.07), smoothstep(0.62, 0.8, moss) * 0.42);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.3, 0.2), smoothstep(0.35, 0.12, moss) * 0.3);
    } else if (vExtra.w < 1.5) {
      float slab = min(abs(fract(uv.x / 3.1) - 0.5), abs(fract(uv.y / 3.1) - 0.5));
      diffuseColor.rgb *= (0.84 + 0.26 * moss) * mix(0.8, 1.0, smoothstep(0.02, 0.02 + aa * 0.4, 0.5 - slab));
    } else {
      diffuseColor.rgb *= 0.84 + 0.34 * moss;
    }
    lamps = 0.0;
  `,

  /** White stone, wood and iron: the colour of each corner, a little weathered. */
  stone: /* glsl */ `
    float worn = soft(vCity.xz * 1.3 + vCity.y * 0.7, 0.0026);
    diffuseColor.rgb *= 0.84 + 0.3 * worn;
    float over = vCity.y - uWaterY;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.075, 0.035), (1.0 - smoothstep(0.0006, 0.0026, over + 0.001 * worn)) * 0.8 * step(0.0, ${f(CITY.quay)} + 0.001 - vCity.y));
    open = mix(0.45 + 0.55 * mapAt(vCity.xz).g, 1.0, smoothstep(0.0, 0.03, vCity.y - ${f(CITY.quay)}));
    lamps = lampsAt(vCity);
  `,

  /** The quays' walls: stone courses down into the water; at the block's cut sides the ground under a city on piles. */
  quay: /* glsl */ `
    float aa = max(0.02, max(fwidth(vMetres.x), fwidth(vMetres.y)) * 1000.0);
    vec2 uv = vec2(vMetres.x, vCity.y) * 1000.0;
    float n = soft(vec2(vMetres.x, vCity.y), 0.0024);
    if (vExtra.x < 0.5) {
      float row = floor(uv.y / 1.5);
      vec2 block = vec2(uv.x / 3.3 + 0.5 * mod(row, 2.0), uv.y / 1.5);
      vec2 g = fract(block);
      float joint = smoothstep(0.0, 0.07 + aa * 0.2, g.x) * smoothstep(0.0, 0.15 + aa * 0.4, g.y);
      vec3 wall = vec3(0.47, 0.41, 0.33) * (0.72 + 0.5 * hash1(floor(block))) * mix(0.62, 1.0, joint);
      float over = vCity.y - uWaterY;
      wall = mix(wall, vec3(0.055, 0.085, 0.03) * (0.6 + 0.9 * n), 1.0 - smoothstep(0.0016, 0.0042, over + 0.002 * (n - 0.5)));
      wall *= mix(0.45, 1.0, smoothstep(0.0, 0.0011, over));
      diffuseColor.rgb = wall;
      lamps = lampsAt(vec3(vCity.x + vFace.x * 0.003, vCity.y, vCity.z + vFace.z * 0.003)) * 0.8;
      open = 0.75;
    } else {
      float down = ${f(CITY.quay)} + 0.004 - vCity.y;
      vec3 brick1 = vec3(0.3, 0.14, 0.09) * (0.7 + 0.5 * hash1(floor(vec2(uv.x / 2.2 + 0.5 * mod(floor(uv.y / 0.9), 2.0), uv.y / 0.9))));
      vec3 clay = vec3(0.16, 0.125, 0.095) * (0.75 + 0.6 * n);
      float pile = abs(fract(uv.x / 3.4) - 0.5) * 3.4;
      vec3 timber = vec3(0.23, 0.145, 0.08) * (0.65 + 0.6 * hash1(vec2(floor(uv.x / 3.4), 2.0))) * (0.55 + 0.45 * sqrt(max(0.0, 1.0 - pile * pile / 1.3)));
      vec3 under = mix(clay, timber, clamp(0.5 - (pile - 1.12) / aa, 0.0, 1.0));
      diffuseColor.rgb = mix(brick1, under, smoothstep(0.0118, 0.0122, down));
      open = 0.95;
    }
  `,

  /** The ground: slabs along the streets, the great square's pattern of white stone, wet where the water has been. */
  ground: /* glsl */ `
    float d = shoreAt(vCity.xz);
    if (d < -0.0004) discard;
    float aa = max(0.02, length(fwidth(vCity.xz)) * 700.0);
    vec2 p = vCity.xz * 1000.0;
    float n = soft(vCity.xz, 0.005);
    float crisp = clamp(1.5 - aa * 1.1, 0.0, 1.0);
    vec2 slab = vec2(p.x / 2.9 + 0.5 * mod(floor(p.y / 1.55), 2.0), p.y / 1.55);
    vec2 g = fract(slab);
    float joint = smoothstep(0.0, 0.05, g.x) * smoothstep(0.0, 0.09, g.y);
    vec3 paving = vec3(0.4, 0.365, 0.315) * mix(0.92, (0.8 + 0.38 * hash1(floor(slab))) * mix(0.66, 1.0, joint), crisp);
    // The great square: grey stone laid in squares, white bands between them.
    vec2 c = (vCity.xz - vec2(${f(SQUARES[0].at[0])}, ${f(SQUARES[0].at[1])})) * 1000.0;
    float turn = 0.18;
    vec2 t = vec2(c.x * cos(turn) - c.y * sin(turn), c.x * sin(turn) + c.y * cos(turn));
    vec2 k = abs(fract(t / 13.0) - 0.5) * 13.0;
    float band = min(abs(k.x - 5.6), abs(k.y - 5.6));
    float bands = clamp(0.5 - (band - 0.42) / aa, 0.0, 1.0);
    float ring = abs(max(k.x, k.y) - 2.7);
    bands = max(bands, clamp(0.5 - (ring - 0.26) / aa, 0.0, 1.0));
    vec3 grand = mix(vec3(0.3, 0.285, 0.265) * mix(1.0, 0.86 + 0.28 * hash1(floor(slab * 1.0)), crisp), vec3(0.72, 0.69, 0.62), bands);
    float inSquare = 1.0 - smoothstep(${f(SQUARES[0].r * 0.93)}, ${f(SQUARES[0].r * 0.97)}, length(vCity.xz - vec2(${f(SQUARES[0].at[0])}, ${f(SQUARES[0].at[1])})));
    paving = mix(paving, grand, inSquare);
    paving *= 0.84 + 0.3 * n;
    vec4 here = mapAt(vCity.xz);
    // Damp by the water's edge and where the flood has been.
    float over = vCity.y - uWaterY;
    paving *= mix(1.0, 0.56, 1.0 - smoothstep(0.0, 0.0022, over + 0.0016 * (n - 0.5)));
    diffuseColor.rgb = paving;
    open = 0.32 + 0.68 * here.g;
    lamps = here.r;
  `,

  /** A bridge's deck (1), an arch from below (2), a leaf's roadway (3) and its underside (4). */
  deck: /* glsl */ `
    float aa = max(0.02, fwidth(vMetres.x) * 1000.0);
    vec2 p = vMetres * 1000.0;
    float n = soft(vMetres + 0.3, 0.003);
    vec3 c = vec3(0.45, 0.41, 0.35);
    if (vExtra.x < 1.5) {
      float edge = abs(fract(p.x / 1.7) - 0.5) * 1.7;
      c = mix(c, vec3(0.78, 0.74, 0.66), clamp(0.5 - (edge - 0.2) / aa, 0.0, 1.0) * 0.8);
    } else if (vExtra.x < 2.5) { c = vec3(0.3, 0.15, 0.1) * 0.8; open = 0.5; }
    else if (vExtra.x < 3.5) {
      float walk = step(8.6, abs(p.y));
      float board = hash1(vec2(floor(p.x / 0.9), 1.0));
      c = mix(vec3(0.17, 0.165, 0.17) * (0.9 + 0.2 * board), vec3(0.5, 0.47, 0.42), walk);
      c = mix(c, vec3(0.8, 0.77, 0.7), clamp(0.5 - (abs(p.y) - 0.18) / aa, 0.0, 1.0) * step(0.45, fract(p.x / 5.0)));
    } else { c = vec3(0.1, 0.2, 0.19); glow += vec3(0.75, 0.45, 1.0) * uDark * 0.16 * (0.5 + 0.5 * n); }
    diffuseColor.rgb = c * (0.85 + 0.28 * n);
    lamps = lampsAt(vCity) + (vExtra.x > 2.5 ? 0.22 : 0.0);
  `,

  /** Gold leaf. */
  gold: /* glsl */ `
    vec3 to = normalize(uEye - vCity);
    float shine = pow(max(0.0, dot(normalize(vFace), normalize(to + vec3(0.2, 0.8, 0.3)))), 14.0);
    diffuseColor.rgb *= 0.95;
    glow += vec3(1.0, 0.72, 0.28) * (shine * mix(0.8, 0.3, uDark) + 0.05);
    lamps = lampsAt(vCity);
  `,

  /** Awnings, umbrellas and washing. */
  cloth: /* glsl */ `
    diffuseColor.rgb *= 0.9;
    glow += diffuseColor.rgb * 0.07 * (1.0 - uDark);
    lamps = lampsAt(vCity) * 0.8;
  `,

  green: /* glsl */ `
    float leaf = soft(vCity.xz * 2.1 + vCity.y * 1.7, 0.0007) * 0.6 + soft(vCity.zy * 1.7 + vCity.x, 0.0016) * 0.4;
    diffuseColor.rgb *= 0.18 + 1.5 * leaf * leaf;
    open = 0.7 + 0.3 * smoothstep(-0.2, 0.7, vFace.y);
    lamps = lampsAt(vCity) * 0.7;
  `,

  /** The plate of dark wood it all stands on. */
  plate: /* glsl */ `
    vec2 p = vMetres;
    float grain = soft(vec2(p.x * 0.07, p.y * 1.4 + 0.02 * soft(p, 0.03)), 0.0011);
    diffuseColor.rgb = mix(vec3(0.085, 0.042, 0.026), vec3(0.2, 0.105, 0.06), grain);
    float shine = pow(max(0.0, dot(reflect(normalize(vCity - uEye), normalize(vFace)), normalize(vec3(-0.3, 0.8, 0.45)))), 22.0);
    glow += vec3(1.0, 0.93, 0.85) * shine * 0.12 * (1.0 - 0.8 * uDark);
  `,

  /** Boats and who is in them: windows lit at night (1), cloth (2), varnish (3). */
  boat: /* glsl */ `
    if (abs(vCity.x) > ${f(CITY.x)} || abs(vCity.z) > ${f(CITY.z)}) discard;
    float kind = vExtra.x;
    vec3 to = normalize(uEye - vCity);
    float edge = pow(1.0 - max(0.0, dot(normalize(vFace), to)), 4.0);
    if (kind > 0.5 && kind < 1.5) { diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.45, 0.55, 0.62), 0.15 + 0.5 * edge); glow += vec3(1.0, 0.72, 0.36) * uDark * 1.35; }
    else if (kind > 1.5 && kind < 2.5) { glow += diffuseColor.rgb * mix(0.14, 0.035, uDark); }
    else {
      float shine = pow(max(0.0, dot(reflect(-to, normalize(vFace)), normalize(vec3(0.25, 0.85, 0.35)))), 30.0);
      glow += mix(vec3(0.62, 0.75, 0.9), vec3(0.06, 0.08, 0.16), uDark) * (edge * 0.2 + shine * (kind > 2.5 ? 0.5 : 0.22));
      if (kind > 2.5) diffuseColor.rgb *= 0.78 + 0.5 * soft(vec2(vCity.x + vCity.z, vCity.y * 3.0), 0.0016);
    }
    diffuseColor.rgb *= mix(0.55, 1.0, smoothstep(0.0, 0.0012, vCity.y - uWaterY));
    lamps = lampsAt(vCity) * 0.8 + 0.06;
  `,

  /** The people in the streets, and the pigeons. */
  walker: /* glsl */ `
    lamps = lampsAt(vCity) * 0.9 + 0.05;
    open = 0.85;
  `,

  /** Lamp posts: iron, and glass that is lit when it gets dark. */
  lamp: /* glsl */ `
    if (vExtra.x > 0.5) { diffuseColor.rgb = vec3(0.75, 0.72, 0.64); glow += uWarm * uDark * 2.6; }
  `,

  chimney: /* glsl */ `
    diffuseColor.rgb *= 0.8 + 0.35 * soft(vCity.xz * 1.9 + vCity.y, 0.0018);
  `,
};

/** Movement in the shapes themselves, before they are placed. */
const MOTION = {
  cloth: /* glsl */ `
    float swing = sin(uTime * 1.9 + extra.y) * 0.5 + sin(uTime * 3.7 + extra.y * 2.3 + position.x * 300.0) * 0.28;
    transformed += vec3(extra.z, 0.0, extra.w) * swing * extra.x;
  `,
  boat: /* glsl */ `
    if (extra.x > 1.5 && extra.x < 2.5) {
      float loose = clamp(-position.z * 0.0 + uv.x, 0.0, 1.0);
      transformed += normal * sin(uTime * 5.0 - uv.x * 7.0 + uv.y * 2.0) * uFlutter * loose;
    }
  `,
  green: /* glsl */ `
    transformed.xz += sin(uTime * 1.3 + extra.x + position.y * 60.0) * 0.00022;
  `,
  walker: /* glsl */ `
    float limb = extra.x;
    float beat = sin(aStep.x) * aStep.y;
    if (limb > 0.5 && limb < 2.5) transformed.z += (0.0039 - transformed.y) * beat * 0.62 * (limb < 1.5 ? 1.0 : -1.0);
    else if (limb > 2.5 && limb < 4.5) transformed.z += (0.0064 - transformed.y) * beat * 0.5 * (limb < 3.5 ? 1.0 : -1.0);
    else if (limb > 4.5) {
      float up = sin(uTime * 26.0 + aStep.x);
      float out1 = abs(position.x);
      transformed.x *= mix(0.2, 0.9, aStep.y);
      transformed.y += aStep.y * out1 * up * 0.75;
    }
    if (limb < 0.5) transformed.y += abs(beat) * 0.00012;
  `,
};

const WATER_GLSL = /* glsl */ `
  uniform sampler2D uWaves;
  uniform sampler2D uMirror;
  uniform vec3 uSunWay;
  uniform vec3 uSunLight;
  uniform vec3 uSkyUp;
  uniform vec3 uSkyLow;
  uniform vec3 uAbove;
  varying vec4 vMirror;

  // The waves boats make, read smoothly between the grid's points: slopes along x and z, foam, height.
  vec4 wavesAt(vec2 p) {
    vec2 size = vec2(${f(Math.round((2 * CITY.x) / 0.004))}, ${f(Math.round((2 * CITY.z) / 0.004))});
    vec2 at = vec2(p.x / ${f(2 * CITY.x)} + 0.5, p.y / ${f(2 * CITY.z)} + 0.5) * size - 0.5;
    vec2 i = floor(at);
    vec2 t = at - i;
    t = t * t * (3.0 - 2.0 * t);
    vec4 w = texture2D(uWaves, (i + t + 0.5) / size) * 255.0;
    return vec4((w.xy - 128.0) / 420.0, w.z / 255.0, (w.w - 128.0) / 40000.0);
  }
`;

/** The canals: what the water hides and shows, what it mirrors, foam, and the thin sheet of a flood over the paving. */
const WATER_PAINT = /* glsl */ `
  vec2 here = vCity.xz;
  float d = shoreAt(here);
  vec3 toward = normalize(vCity - uEye);
  float away = distance(vCity, uEye);
  vec4 wave = wavesAt(here);
  float broad = smoothstep(0.004, 0.05, -d);
  vec2 breeze = vec2(0.0);
  float fineness = clamp(1.4 - length(fwidth(here)) * 420.0, 0.0, 1.0);
  {
    vec2 a = texture2D(uNoise, here * 5.2 + vec2(0.021, 0.013) * uTime).gb - 0.5;
    vec2 b = texture2D(uNoise, mat2(0.8, -0.6, 0.6, 0.8) * here * 9.7 - vec2(0.017, -0.026) * uTime).gb - 0.5;
    vec2 e = texture2D(uNoise, here * 23.0 + vec2(-0.05, 0.043) * uTime).gb - 0.5;
    breeze = (a * 0.085 + b * 0.075) * (0.45 + 0.55 * broad) + e * 0.075 * fineness * (0.35 + 0.65 * broad);
  }
  vec2 slope = wave.xy * 1.15 + breeze;
  vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
  float facing = clamp(dot(-toward, n), 0.0, 1.0);
  float mirror = clamp(0.19 + 0.86 * pow(1.0 - facing, 3.1), 0.0, 1.0);

  // What stands on the shore, seen in the water: shifted by its slopes, drawn out up and down.
  vec2 seen = vMirror.xy / vMirror.w;
  vec2 bend = vec2(slope.x * 0.6, slope.y) * 0.075 / max(0.3, away);
  vec3 mirrored = vec3(0.0);
  float share = 0.0;
  for (int k = 0; k < 4; k += 1) {
    float t = (float(k) - 1.5) / 1.5;
    vec4 c = texture2D(uMirror, clamp(seen + bend * (1.0 + 0.55 * t) + vec2(0.0, 0.0035 * t), 0.002, 0.998));
    mirrored += c.rgb;
    share += c.a;
  }
  mirrored *= 0.25;
  share *= 0.25;
  vec3 up = reflect(toward, n);
  vec3 sky = mix(uSkyLow, uSkyUp, smoothstep(0.02, 0.85, up.y)) * 0.9;
  vec3 back = sky * (1.0 - share) + mirrored;

  // Down through it: the canal's wall or its bed, found by going along the bent line of sight.
  float lit = clamp(quarSun, 0.0, 1.0);
  vec3 day = (uSunLight * lit * max(0.0, uSunWay.y) * 0.3 + uAbove * 0.3) * mix(1.0, 0.3, uDark);
  vec3 r = refract(toward, n, 0.752);
  vec2 run = r.xz / max(0.18, -r.y);
  float deep = uWaterY - ${f(CITY.bed)};
  float t = 0.0;
  float steep = max(length(run), 0.001);
  float hit = 0.0;
  for (int k = 0; k < 7; k += 1) {
    float far = -shoreAt(here + run * t);
    if (far < 0.0004) { hit = 1.0; break; }
    t += max(far, 0.0009) / steep;
    if (t > deep) { t = deep; break; }
  }
  vec2 at = here + run * min(t, deep);
  float long1 = min(t, deep) * sqrt(1.0 + steep * steep);
  float weed = soft(vec2(at.x + at.y, t) + 0.1, 0.0026);
  vec3 bed = mix(vec3(0.21, 0.19, 0.11), vec3(0.1, 0.13, 0.06), soft(at, 0.012)) * (0.7 + 0.6 * soft(at, 0.0022));
  vec3 wall = mix(vec3(0.27, 0.25, 0.17), vec3(0.06, 0.11, 0.035), smoothstep(0.25, 0.7, weed + t * 20.0));
  float net = min(texture2D(uNoise, at * 6.0 + uTime * vec2(0.012, 0.009)).a, texture2D(uNoise, at * 7.7 - uTime * vec2(0.01, 0.013)).a);
  vec3 ground = mix(bed, wall, hit) * (0.8 + 0.95 * net * lit);
  vec3 keep = exp(-vec3(58.0, 27.0, 34.0) * long1);
  vec3 murk = vec3(0.022, 0.098, 0.08);
  vec3 body = (ground * keep + murk * (1.0 - keep)) * day * 2.1;
  // Lamps on the quay light the water beside them.
  float lampHere = mapAt(here).r * uDark;
  body += uWarm * lampHere * vec3(0.05, 0.075, 0.05);
  // Darker along the walls, and a thread of light where the water laps at them.
  body *= mix(0.62, 1.0, smoothstep(0.0, 0.007, -d));

  vec3 colour = mix(body, back, mirror);
  // The sun and the moon on it.
  float glint = pow(max(0.0, dot(up, uSunWay)), mix(420.0, 160.0, uDark)) * lit;
  float spark = pow(max(0.0, dot(up, uSunWay)), 46.0) * lit;
  colour += uSunLight * (glint * 2.4 + spark * 0.05);
  // Foam, broken up.
  float froth = wave.z * (0.35 + 1.3 * texture2D(uNoise, here * 13.0 + slope * 0.06).r);
  froth = smoothstep(0.2, 0.95, froth) * 0.62;
  colour = mix(colour, vec3(0.86, 0.93, 0.93) * (day * 1.5 + uWarm * lampHere * 0.3), froth);
  float lap = smoothstep(0.0011, 0.0002, abs(d + 0.0008 + 0.0004 * sin(uTime * 1.4 + here.x * 90.0 + here.y * 70.0)));
  colour += (day * 0.35 + uWarm * lampHere * 0.12) * lap * 0.5;
  float alpha = 1.0;
  if (d > 0.0) {
    // Over the paving in a high water: a clear sheet, a hand deep.
    float over = uWaterY - (0.045 + mapAt(here).b * 0.02);
    float sheet = smoothstep(0.0, 0.0009, over);
    alpha = sheet * clamp(mirror + 0.3 + 90.0 * max(0.0, over), 0.0, 0.94);
    colour = mix(murk * day * 1.7, back, clamp(mirror * 1.3, 0.0, 1.0));
    alpha = mix(1.0, alpha, smoothstep(0.0, 0.0006, d));
  }
`;

// ------------------------------------------------------------------- the drawing

export class QuayCity {
  /**
   * `plan` from makePlan(), `city` the life in it. `detail` 'full' or 'lite'.
   */
  constructor(THREE, { plan, city, detail = 'full' }) {
    this.THREE = THREE;
    this.plan = plan;
    this.city = city;
    this.detail = detail;
    this.root = new THREE.Group();
    this.root.name = 'quaylight';
    this.world = new THREE.Group();
    this.world.name = 'quaylight-dusk';
    this.time = 0;
    this.shaken = 0;
    this.materials = {};
    this.uniforms = this.makeUniforms();
    this.paintMap();
    this.build();
    this.makeWater();
    this.makeBoats();
    this.makeCrowd();
    this.makeGlows();
    this.makeSigns();
    this.makeLights();
    this.makeDusk();
    this.makeShade();
    this.setDetail(detail);
    this.update(0, {});
  }

  // --------------------------------------------------------------- its numbers

  makeUniforms() {
    const { THREE, plan } = this;
    const { shore } = plan;
    const half = new Uint16Array(shore.d.length);
    for (let k = 0; k < half.length; k += 1) half[k] = THREE.DataUtils.toHalfFloat(shore.d[k]);
    const shoreMap = new THREE.DataTexture(half, shore.nx, shore.nz, THREE.RedFormat, THREE.HalfFloatType);
    shoreMap.minFilter = THREE.LinearFilter;
    shoreMap.magFilter = THREE.LinearFilter;
    shoreMap.needsUpdate = true;
    const { cell, x0, z0, nx, nz } = shore;
    return {
      uTime: { value: 0 }, uDark: { value: 0 }, uLit: { value: 0 }, uWaterY: { value: CITY.water }, uMirroring: { value: 0 },
      uEye: { value: new THREE.Vector3(0, 1, 1) }, uWarm: { value: new THREE.Vector3(1, 0.62, 0.27) },
      uShore: { value: shoreMap }, uShoreBox: { value: new THREE.Vector4(x0 - cell / 2, z0 - cell / 2, 1 / (nx * cell), 1 / (nz * cell)) },
      uMap: { value: null }, uNoise: { value: noiseMap(THREE) }, uToCity: { value: new THREE.Matrix4() }, uFlutter: { value: 0.00055 }, uThen: { value: new THREE.Matrix4() },
      uHour: { value: 12 }, uSeek: { value: new THREE.Vector4(0, 0, 0, 0) },
    };
  }

  /** Seen from above: the lamps' light, how open to the sky the ground lies between the houses, and its height. */
  paintMap() {
    const { plan } = this;
    const [nx, nz] = [500, 400];
    const shade = new Float32Array(nx * nz);
    const at = (i, j) => [((i + 0.5) / nx - 0.5) * 2 * CITY.x, ((j + 0.5) / nz - 0.5) * 2 * CITY.z];
    for (const house of plan.houses) {
      const c = Math.cos(house.turn);
      const s = Math.sin(house.turn);
      const far = Math.hypot(house.w, house.d) / 2;
      const [i0, i1] = [house.x - far, house.x + far].map((v) => clamp(Math.floor((v / (2 * CITY.x) + 0.5) * nx), 0, nx - 1));
      const [j0, j1] = [house.z - far, house.z + far].map((v) => clamp(Math.floor((v / (2 * CITY.z) + 0.5) * nz), 0, nz - 1));
      for (let j = j0; j <= j1; j += 1) for (let i = i0; i <= i1; i += 1) { const [x, z] = at(i, j); const dx = x - house.x; const dz = z - house.z; if (Math.abs(dx * c - dz * s) < house.w / 2 && Math.abs(dx * s + dz * c) < house.d / 2) shade[j * nx + i] = clamp(house.h / 0.045, 0.5, 1.3); }
    }
    const blurred = blur(blur(shade, nx, nz, 5), nx, nz, 4);
    this.shade = { blurred, nx, nz, at };
  }

  /** The map itself, once the lamps are known. */
  finishMap(lamps) {
    const { THREE, plan } = this;
    const { blurred, nx, nz, at } = this.shade;
    const glow = new Float32Array(nx * nz);
    const r = 0.026;
    for (const { at: [x, , z] } of lamps) {
      const ci = (x / (2 * CITY.x) + 0.5) * nx;
      const cj = (z / (2 * CITY.z) + 0.5) * nz;
      const reach = Math.ceil((r * 1.9) / (2 * CITY.x) * nx);
      for (let j = Math.max(0, Math.floor(cj) - reach); j <= Math.min(nz - 1, cj + reach); j += 1) for (let i = Math.max(0, Math.floor(ci) - reach); i <= Math.min(nx - 1, ci + reach); i += 1) { const [px, pz] = at(i, j); const q = ((px - x) ** 2 + (pz - z) ** 2) / (r * r); glow[j * nx + i] += 0.62 / (1 + q * 9) * smoothstep(3.4, 0.6, q); }
    }
    const bytes = new Uint8Array(nx * nz * 4);
    for (let j = 0; j < nz; j += 1) for (let i = 0; i < nx; i += 1) { const o = j * nx + i; const [x, z] = at(i, j); bytes[o * 4] = clamp(glow[o]) * 255; bytes[o * 4 + 1] = clamp(1 - blurred[o] * 0.92) * 255; bytes[o * 4 + 2] = clamp((groundAt(plan.shore, x, z) - 0.045) / 0.02) * 255; bytes[o * 4 + 3] = 255; }
    const map = new THREE.DataTexture(bytes, nx, nz, THREE.RGBAFormat, THREE.UnsignedByteType);
    map.minFilter = THREE.LinearFilter;
    map.magFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    this.uniforms.uMap.value = map;
    this.shade = null;
  }

  /** A paint: one of Three.js's own materials, lit and shadowed as it does, with the city's colours worked out in it. */
  paint(name, { motion = null, side = null, instanced = false, steps = false, own = null } = {}) {
    const key = `${name}${motion ?? ''}${instanced ? 'i' : ''}${side ?? ''}${steps ? 's' : ''}`;
    // (`own`: the same program for one thing alone, with numbers of its own.)
    const kept = own ? `${key}-${own.name}` : key;
    if (this.materials[kept]) return this.materials[kept];
    const { THREE, uniforms } = this;
    const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: side ?? THREE.FrontSide });
    material.name = `quaylight-${key}`;
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms, own?.uniforms);
      if (OPENS.has(name)) shader.fragmentShader = `#define QUAR_OPENS\n${shader.fragmentShader}`;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n uniform float uTime; uniform float uFlutter;\n${VERTEX_HEAD}${steps ? 'attribute vec2 aStep; attribute vec3 aCoat;' : ''}`)
        .replace('#include <begin_vertex>', `vec3 transformed = vec3(position);\n${motion ? MOTION[motion] : ''}`)
        .replace('#include <color_vertex>', `#include <color_vertex>\n${steps ? 'if (extra.y > 0.5) vColor.rgb *= aCoat;' : ''}`)
        .replace('#include <project_vertex>', `#include <project_vertex>
          vec4 quarAt = vec4(transformed, 1.0);
          vec3 quarFace = objectNormal;
          #ifdef USE_INSTANCING
            quarAt = instanceMatrix * quarAt;
            quarFace = mat3(instanceMatrix) * quarFace;
          #endif
          mat4 quarTo = uToCity * modelMatrix;
          vCity = (quarTo * quarAt).xyz;
          vFace = normalize(mat3(quarTo) * quarFace);
          vExtra = extra;
          vMetres = uv;`);
      if (name === 'boat') {
        shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 uThen;').replace('#include <shadowmap_vertex>', `#include <shadowmap_vertex>
          #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
            vec3 shadeOff = shadowWorldNormal * directionalLightShadows[0].shadowNormalBias;
            if (extra.x > 1.5 && extra.x < 2.5) {
              // Along the light, a depth of 1 for the whole length of the shadows' box.
              vec3 beam = vec3(directionalShadowMatrix[0][0].z, directionalShadowMatrix[0][1].z, directionalShadowMatrix[0][2].z);
              float cityWide = 1.0 / (length(beam) * ${f(SHADOWS_TO - SHADOWS_FROM)});
              shadeOff = cityWide * (shadowWorldNormal * (dot(shadowWorldNormal, beam) > 0.0 ? -${f(CLOTH_CLEAR.off)} : ${f(CLOTH_CLEAR.off)}) - normalize(beam) * ${f(CLOTH_CLEAR.sunward)});
            }
            vDirectionalShadowCoord[0] = directionalShadowMatrix[0] * (uThen * (worldPosition + vec4(shadeOff, 0.0)));
          #endif`);
      }
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${CITY_GLSL}\nvarying vec3 vCity;\nvarying vec3 vFace;\nvarying vec4 vExtra;\nvarying vec2 vMetres;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          if (uMirroring > 0.5 && vCity.y < uWaterY - 0.0003) discard;
          #ifdef QUAR_OPENS
          {
            float left1 = inTheWay(vCity);
            vec2 dots = mod(floor(gl_FragCoord.xy), 4.0);
            float grain = fract((dots.x * 5.0 + dots.y * 7.0 + 0.5) / 16.0);
            if (left1 < 0.999 && grain > left1 * left1) discard;
          }
          #endif
          vec3 glow = vec3(0.0);
          float open = 1.0;
          float lamps = 0.0;
          { ${PAINT[name]} }`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          totalEmissiveRadiance += glow + diffuseColor.rgb * uWarm * lamps * uDark * 1.5;`)
        .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= open;');
    };
    material.customProgramCacheKey = () => key;
    this.materials[kept] = material;
    return material;
  }

  geometry(piece) {
    const { THREE } = this;
    const g = new THREE.BufferGeometry();
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['color', 3], ['extra', 4]]) g.setAttribute(name, new THREE.Float32BufferAttribute(piece[name], size));
    g.setIndex(piece.index);
    return g;
  }

  /** A soup's meshes under a parent. */
  meshes(soup, material, parent, { cast = true, receive = true, mirrored = true, name = '' } = {}) {
    const { THREE } = this;
    return soup.done().map((piece) => {
      const mesh = new THREE.Mesh(this.geometry(piece), material);
      mesh.name = name;
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
      if (mirrored) mesh.layers.enable(MIRRORED);
      parent.add(mesh);
      return mesh;
    });
  }

  // -------------------------------------------------------------- what stands

  build() {
    const { THREE, plan, root } = this;
    const S = Object.fromEntries(['walls', 'roofs', 'stone', 'quay', 'plate', 'ground', 'deck', 'gold', 'cloth', 'green'].map((name) => [name, new Soup()]));
    const { chimneys, lines } = buildHouses(plan, S);
    buildQuays(plan, S);
    buildGround(plan, S.ground);
    buildArches(plan, S);
    const landmarks = buildLandmarks(plan, S);
    const { lamps, washing } = buildSmall(plan, S);
    const piers = BRIDGES.filter((bridge) => bridge.rises).map((bridge) => ({ bridge, ...buildPiers(bridge, S) }));
    for (const pier of piers) lamps.push(...pier.lamps);
    hang(S, [...washing, ...lines.map(({ a, b, seed }) => ({ a, b, seed, small: true }))]);
    this.finishMap(lamps);
    this.lamps = lamps;
    this.landmarks = landmarks;

    this.meshes(S.walls, this.paint('walls'), root, { name: 'walls' });
    this.meshes(S.roofs, this.paint('roofs'), root, { name: 'roofs' });
    this.meshes(S.stone, this.paint('stone'), root, { name: 'stone' });
    this.meshes(S.quay, this.paint('quay'), root, { name: 'quays', cast: false });
    this.meshes(S.ground, this.paint('ground'), root, { name: 'ground', cast: false, mirrored: false });
    this.meshes(S.deck, this.paint('deck', { side: THREE.DoubleSide }), root, { name: 'decks' });
    this.meshes(S.gold, this.paint('gold'), root, { name: 'gold' });
    this.meshes(S.cloth, this.paint('cloth', { motion: 'cloth', side: THREE.DoubleSide }), root, { name: 'cloth' });
    this.meshes(S.green, this.paint('green', { motion: 'green' }), root, { name: 'trees' });
    this.meshes(S.plate, this.paint('plate'), root, { name: 'plate', mirrored: false });

    // Chimneys as this city has them: a stalk and a wide cup.
    const stalk = new Soup();
    stalk.lathe([0, 0, 0], [[1, 0], [1, 0.52], [1.18, 0.55], [1.9, 0.82], [2.05, 0.84], [2.05, 0.92], [1.35, 0.94], [1.2, 1], [0, 1]], 7, {});
    this.chimneys = this.instances(stalk, this.paint('chimney', { instanced: true }), chimneys.length, 'chimneys');
    const m = new THREE.Matrix4();
    const colour = new THREE.Color();
    chimneys.forEach(({ at, tall, wide, colour: c }, k) => { m.makeScale(wide, tall, wide).setPosition(...at); this.chimneys.setMatrixAt(k, m); this.chimneys.setColorAt(k, colour.setRGB(...c)); });
    const post = new Soup();
    const iron = light(0x24302e);
    post.lathe([0, 0, 0], [[0.00075, 0], [0.0007, 0.0005], [0.0003, 0.0009], [0.00022, 0.0072], [0.0004, 0.0076], [0.0002, 0.0079]], 6, { colour: iron });
    post.lathe([0, 0.0079, 0], [[0.0004, 0], [0.00085, 0.0016]], 6, { colour: [1, 0.9, 0.7], extra: [1, 0, 0, 0] });
    post.lathe([0, 0.0095, 0], [[0.001, 0], [0.00065, 0.0006], [0.0002, 0.0009], [0, 0.0013]], 6, { colour: iron });
    this.posts = this.instances(post, this.paint('lamp', { instanced: true }), lamps.length, 'lamps');
    lamps.forEach(({ at, tall }, k) => { const s = tall / 0.0108; m.makeScale(s, s, s).setPosition(...at); this.posts.setMatrixAt(k, m); });

    // The leaves that rise, their lamps, and the barriers before them.
    this.leaves = [];
    this.barriers = [];
    const bar = new Soup();
    for (let k = 0; k < 6; k += 1) bar.bar([k * 0.0021, 0, 0], [(k + 1) * 0.0021, 0, 0], 0.00034, { colour: k % 2 ? light(0xf4efe4) : light(0xc22a2a), sides: 5 });
    const pole = bar.done()[0];
    for (const { bridge, barriers } of piers) {
      for (const end of [1, -1]) {
        const soup = { deck: new Soup(), stone: new Soup() };
        const { y0, hinge, lamps: heads } = buildLeaf(bridge, soup);
        const leaf = new THREE.Group();
        leaf.name = `leaf-${bridge.id}`;
        leaf.position.set(bridge.x + end * hinge * Math.cos(bridge.way), CITY.water + y0, bridge.z - end * hinge * Math.sin(bridge.way));
        leaf.rotation.order = 'YXZ';
        leaf.rotation.y = bridge.way + (end > 0 ? Math.PI : 0);
        this.meshes(soup.deck, this.paint('deck', { side: THREE.DoubleSide }), leaf);
        this.meshes(soup.stone, this.paint('stone'), leaf);
        const small = new Soup();
        for (const at of heads) small.lathe(at, [[0.0004, 0], [0.0002, 0.0004], [0.00016, 0.0046], [0.0004, 0.0049]], 5, { colour: iron });
        for (const at of heads) small.lathe([at[0], at[1] + 0.0049, at[2]], [[0.0003, 0], [0.0007, 0.0006], [0.0005, 0.0014], [0, 0.0016]], 6, { colour: [1, 0.9, 0.7], extra: [1, 0, 0, 0] });
        this.meshes(small, this.paint('lamp'), leaf);
        root.add(leaf);
        this.leaves.push({ id: bridge.id, leaf, heads });
      }
      for (const { at, way } of barriers) {
        const mesh = new THREE.Mesh(this.geometry(pole), this.paint('chimney'));
        mesh.position.set(at[0], at[1] + 0.0024, at[2]);
        mesh.rotation.order = 'YXZ';
        mesh.rotation.y = way + Math.PI / 2;
        mesh.layers.enable(MIRRORED);
        root.add(mesh);
        this.barriers.push({ id: bridge.id, mesh, down: 0 });
      }
    }
    // The bell, and the clock's four faces.
    const bell = new Soup();
    const r = landmarks.bell.r;
    bell.lathe([0, -r * 2.1, 0], [[r, 0], [r * 0.94, r * 0.16], [r * 0.66, r * 0.7], [r * 0.56, r * 1.5], [r * 0.3, r * 1.95], [0, r * 2.05]], 12, { colour: light(0xb8893a) });
    this.bell = new THREE.Group();
    this.bell.position.set(...landmarks.bell.at);
    this.meshes(bell, this.paint('gold'), this.bell);
    root.add(this.bell);
    this.makeClock(landmarks.clock);
    // The gold cat on its column, looking down the Grand Canal.
    const cat = new Soup();
    const [px, pz] = [SQUARES[0].at[0] + 0.012, SQUARES[0].at[1] - 0.098];
    if (plan.shore.at(px, pz) > 0.004) {
      const y = groundAt(plan.shore, px, pz) + 0.0254;
      const gold = { colour: light(0xf0c050) };
      cat.lathe([px, y, pz + 0.0004], [[0.0013, 0], [0.0014, 0.0008], [0.001, 0.0022], [0.0006, 0.003], [0, 0.0032]], 8, gold);
      cat.lathe([px, y + 0.0028, pz - 0.0005], [[0.0003, 0], [0.0009, 0.0005], [0.0008, 0.0012], [0, 0.0016]], 8, gold);
      for (const k of [-1, 1]) cat.lathe([px + k * 0.0005, y + 0.0041, pz - 0.0005], [[0.0003, 0], [0, 0.0008]], 4, gold);
      cat.bar([px + 0.001, y + 0.0002, pz + 0.001], [px + 0.0016, y + 0.0004, pz - 0.0006], 0.0003, gold);
      this.meshes(cat, this.paint('gold'), root, { name: 'cat' });
    }
    // The walkways of a high water.
    const planks = new Soup();
    const wood = light(0xa98457);
    for (const line of this.city.planks) {
      line.forEach(([x, z], k) => {
        const [a, b] = [line[Math.max(0, k - 1)], line[Math.min(line.length - 1, k + 1)]];
        const turn = Math.atan2(b[0] - a[0], b[1] - a[1]);
        const y = CITY.water + CITY.tide + 0.0014 + (this.city.planks.indexOf(line) % 4) * 0.00012;
        planks.box([x, y, z], [0.0058, 0.0004, 0.0034], turn, { colour: wood.map((v) => v * (0.85 + 0.3 * ((k * 7) % 5) / 5)) });
        if (k % 2 === 0) for (const side of [-1, 1]) planks.bar([x + Math.cos(turn) * side * 0.0022, y - 0.0052, z - Math.sin(turn) * side * 0.0022], [x + Math.cos(turn) * side * 0.0022, y, z - Math.sin(turn) * side * 0.0022], 0.0003, { colour: light(0x7a5636), sides: 4 });
      });
    }
    this.planks = new THREE.Group();
    this.meshes(planks, this.paint('stone'), this.planks, { name: 'walkways' });
    root.add(this.planks);
  }

  instances(soup, material, count, name) {
    const { THREE } = this;
    const mesh = new THREE.InstancedMesh(this.geometry(soup.done()[0]), material, count);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.layers.enable(MIRRORED);
    this.root.add(mesh);
    return mesh;
  }

  makeClock({ x, y, z, r, out }) {
    const { THREE, uniforms } = this;
    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: 'varying vec2 vAt; void main() { vAt = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform float uHour; uniform float uDark; uniform float uWaterY; varying vec2 vAt;
        float hand(vec2 p, float turn, float long1, float thin) { vec2 w = vec2(sin(turn), cos(turn)); float t = clamp(dot(p, w), -0.12, long1); return length(p - w * t) - thin; }
        void main() {
          float aa = fwidth(vAt.x) * 1.2;
          float d = length(vAt);
          if (d > 1.0) discard;
          vec3 c = mix(vec3(0.86, 0.82, 0.72), vec3(1.0, 0.78, 0.45) * 1.25, uDark);
          c = mix(vec3(0.75, 0.5, 0.14), c, clamp((0.88 - d) / aa + 0.5, 0.0, 1.0));
          float a = atan(vAt.x, vAt.y) / 6.2832 * 12.0;
          float tick = max(abs(fract(a + 0.5) - 0.5) * 0.52 * d - 0.035, abs(d - 0.74) - 0.09);
          c = mix(vec3(0.04, 0.05, 0.09), c, clamp(tick / aa + 0.5, 0.0, 1.0));
          float h = min(hand(vAt, uHour / 12.0 * 6.2832, 0.46, 0.06), hand(vAt, fract(uHour) * 6.2832, 0.7, 0.04));
          c = mix(vec3(0.04, 0.05, 0.09), c, clamp(h / aa + 0.5, 0.0, 1.0));
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.clock = new THREE.Group();
    const face = new THREE.PlaneGeometry(2, 2);
    for (let k = 0; k < 4; k += 1) { const mesh = new THREE.Mesh(face, material); const a = (k * Math.PI) / 2; mesh.position.set(x + Math.sin(a) * out, y, z + Math.cos(a) * out); mesh.rotation.y = a; mesh.scale.setScalar(r); mesh.layers.enable(MIRRORED); this.clock.add(mesh); }
    this.root.add(this.clock);
  }

  // ------------------------------------------------------------------ the water

  makeWater() {
    const { THREE, root, city, uniforms } = this;
    const { nx, nz } = city.canals;
    this.waves = new Uint8Array(nx * nz * 4);
    for (let k = 0; k < nx * nz; k += 1) { this.waves[k * 4] = 128; this.waves[k * 4 + 1] = 128; this.waves[k * 4 + 3] = 128; }
    const map = new THREE.DataTexture(this.waves, nx, nz, THREE.RGBAFormat, THREE.UnsignedByteType);
    map.minFilter = THREE.LinearFilter;
    map.magFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    this.waveMap = map;
    this.mirrors = [0, 1].map(() => {
      const target = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, samples: 0 });
      target.texture.generateMipmaps = false;
      return { target, matrix: new THREE.Matrix4(), camera: new THREE.PerspectiveCamera() };
    });
    this.waterUniforms = {
      uWaves: { value: map }, uMirror: { value: this.mirrors[0].target.texture }, uMirrorMatrix: { value: this.mirrors[0].matrix },
      uSunWay: { value: new THREE.Vector3(0, 1, 0) }, uSunLight: { value: new THREE.Vector3(1, 1, 1) }, uSkyUp: { value: new THREE.Vector3() }, uSkyLow: { value: new THREE.Vector3() }, uAbove: { value: new THREE.Vector3() },
    };
    const material = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true });
    material.name = 'quaylight-water';
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms, this.waterUniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\n uniform mat4 uToCity; uniform mat4 uMirrorMatrix; varying vec3 vCity; varying vec4 vMirror;')
        .replace('#include <project_vertex>', '#include <project_vertex>\n vec4 quarWorld = modelMatrix * vec4(transformed, 1.0); vCity = (uToCity * quarWorld).xyz; vMirror = uMirrorMatrix * quarWorld;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${CITY_GLSL}\nvarying vec3 vCity;\n${WATER_GLSL}`)
        .replace('#include <opaque_fragment>', `
          float quarSun = reflectedLight.directDiffuse.g / max(1e-4, uSunLight.g * RECIPROCAL_PI * max(0.05, uSunWay.y));
          ${WATER_PAINT}
          gl_FragColor = vec4(colour, alpha);`)
        .replace('#include <premultiplied_alpha_fragment>', '');
    };
    const plane = new THREE.PlaneGeometry(2 * CITY.x, 2 * CITY.z);
    plane.rotateX(-Math.PI / 2);
    this.water = new THREE.Mesh(plane, material);
    this.water.name = 'water';
    this.water.receiveShadow = true;
    this.water.renderOrder = 1;
    // Each eye of a headset has a mirror of its own.
    this.water.onBeforeRender = (renderer, scene, camera) => {
      const eyes = renderer.xr.isPresenting ? renderer.xr.getCamera().cameras : [];
      const k = Math.max(0, eyes.indexOf(camera));
      const { target, matrix } = this.mirrors[k] ?? this.mirrors[0];
      this.waterUniforms.uMirror.value = target.texture;
      this.waterUniforms.uMirrorMatrix.value = matrix;
      material.uniformsNeedUpdate = true;
    };
    root.add(this.water);

    // Where a canal runs out at the block's edge: its water cut through, as clear as glass.
    const side = new Soup();
    const n = 90;
    for (const [ax, az, bx, bz] of [[-CITY.x, CITY.z, CITY.x, CITY.z], [CITY.x, CITY.z, CITY.x, -CITY.z], [CITY.x, -CITY.z, -CITY.x, -CITY.z], [-CITY.x, -CITY.z, -CITY.x, CITY.z]]) {
      for (let k = 0; k < n; k += 1) { const [x0, z0, x1, z1] = [lerp(ax, bx, k / n), lerp(az, bz, k / n), lerp(ax, bx, (k + 1) / n), lerp(az, bz, (k + 1) / n)]; side.quad([x0, 0, z0], [x1, 0, z1], [x1, 1, z1], [x0, 1, z0], {}); }
    }
    const cut = new THREE.ShaderMaterial({
      uniforms: { ...uniforms, ...this.waterUniforms },
      vertexShader: `uniform float uWaterY; varying vec3 vCity; void main() { vCity = vec3(position.x, mix(${f(CITY.bed)}, uWaterY, position.y), position.z); gl_Position = projectionMatrix * modelViewMatrix * vec4(vCity, 1.0); }`,
      fragmentShader: /* glsl */ `
        ${CITY_GLSL}
        uniform vec3 uAbove; uniform vec3 uSunLight;
        varying vec3 vCity;
        void main() {
          if (shoreAt(vCity.xz) > 0.0) discard;
          float down = (uWaterY - vCity.y) / (uWaterY - ${f(CITY.bed)});
          vec3 day = uAbove * 0.32 + uSunLight * 0.075;
          float ray = soft(vec2(vCity.x + vCity.z + vCity.y * 0.35 + uTime * 0.0011, 0.13), 0.004);
          vec3 c = mix(vec3(0.16, 0.42, 0.38), vec3(0.018, 0.1, 0.095), smoothstep(0.0, 0.9, down)) * (0.7 + 0.7 * ray * (1.0 - down));
          c = mix(c, vec3(0.13, 0.115, 0.07), smoothstep(0.9, 0.97, down + 0.05 * soft(vCity.xz, 0.006)));
          c *= day * 1.9;
          c += vec3(0.5, 0.75, 0.72) * day * smoothstep(0.035, 0.0, down) * 0.8;
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.cuts = side.done().map((piece) => { const mesh = new THREE.Mesh(this.geometry(piece), cut); mesh.frustumCulled = false; root.add(mesh); return mesh; });
  }

  /** The houses, boats and lamps as the water sees them, drawn for each eye before the view itself. */
  drawMirror(renderer, scene, camera) {
    const { THREE, root } = this;
    const eyes = renderer.xr.isPresenting ? renderer.xr.getCamera().cameras : [camera];
    root.updateWorldMatrix(true, false);
    if (!root.visible || !this.inView(eyes)) return;
    const plane = this.plane ??= { point: new THREE.Vector3(), normal: new THREE.Vector3(), at: new THREE.Vector3(), look: new THREE.Vector3(), up: new THREE.Vector3(), turn: new THREE.Matrix4(), size: new THREE.Vector2() };
    plane.point.set(0, this.city.waterY, 0).applyMatrix4(root.matrixWorld);
    plane.normal.set(0, 1, 0).transformDirection(root.matrixWorld);
    renderer.getDrawingBufferSize(plane.size);
    const share = this.detail === 'full' ? 0.5 : 0.3;
    const kept = { target: renderer.getRenderTarget(), xr: renderer.xr.enabled, shadows: [renderer.shadowMap.autoUpdate, renderer.shadowMap.needsUpdate], alpha: renderer.getClearAlpha(), clear: renderer.autoClear };
    this.uniforms.uMirroring.value = 1;
    renderer.xr.enabled = false;
    // (Its camera sees only what is mirrored: shadows drawn for it would be of that alone.)
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = false;
    renderer.setClearAlpha(0);
    renderer.autoClear = true;
    eyes.slice(0, 2).forEach((eye, k) => {
      const { target, matrix, camera: seen } = this.mirrors[k];
      const wide = Math.max(64, Math.round((plane.size.x / eyes.length) * share));
      const high = Math.max(64, Math.round(plane.size.y * share));
      if (target.width !== wide || target.height !== high) target.setSize(wide, high);
      eye.updateWorldMatrix?.(true, false);
      const over = (v, isPoint) => { if (isPoint) v.sub(plane.point); v.addScaledVector(plane.normal, -2 * v.dot(plane.normal)); if (isPoint) v.add(plane.point); return v; };
      plane.at.setFromMatrixPosition(eye.matrixWorld);
      over(plane.at, true);
      plane.look.set(0, 0, -1).transformDirection(eye.matrixWorld);
      over(plane.look, false);
      plane.up.set(0, 1, 0).transformDirection(eye.matrixWorld);
      over(plane.up, false);
      seen.position.copy(plane.at);
      seen.up.copy(plane.up);
      seen.lookAt(plane.at.clone().add(plane.look));
      seen.updateMatrixWorld(true);
      // Upside down and seen from under the water, right and left stand as they do above it.
      seen.projectionMatrix.copy(eye.projectionMatrix);
      seen.projectionMatrixInverse.copy(eye.projectionMatrixInverse);
      seen.layers.set(MIRRORED);
      matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(seen.projectionMatrix).multiply(seen.matrixWorldInverse);
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene, seen);
    });
    this.uniforms.uMirroring.value = 0;
    renderer.setRenderTarget(kept.target);
    renderer.xr.enabled = kept.xr;
    [renderer.shadowMap.autoUpdate, renderer.shadowMap.needsUpdate] = kept.shadows;
    renderer.setClearAlpha(kept.alpha);
    renderer.autoClear = kept.clear;
  }

  /** Whether any of the eyes sees the city at all. */
  inView(eyes) {
    const { THREE, root } = this;
    const t = this.seeing ??= { ball: new THREE.Sphere(), frustum: new THREE.Frustum(), both: new THREE.Matrix4() };
    t.ball.center.set(0, 0.12, 0).applyMatrix4(root.matrixWorld);
    t.ball.radius = Math.hypot(CITY.x, CITY.z, 0.2) * root.matrixWorld.getMaxScaleOnAxis();
    return eyes.some((eye) => {
      eye.updateWorldMatrix?.(true, false);
      t.both.copy(eye.matrixWorld).invert().premultiply(eye.projectionMatrix);
      return t.frustum.setFromProjectionMatrix(t.both).intersectsSphere(t.ball);
    });
  }

  /**
   * The shadows, drawn again a dozen times a second: all that moves is a boat
   * or a person a few millimetres long, and every house would be drawn into
   * them again.
   */
  drawShadows(renderer) {
    renderer.shadowMap.autoUpdate = false;
    if (this.time - (this.shaded ?? -1) < SHADOWS_EVERY_S && this.time >= this.shaded) return;
    this.shaded = this.time;
    renderer.shadowMap.needsUpdate = true;
  }

  // ------------------------------------------------------------------ the boats

  makeBoats() {
    const { THREE, root, city } = this;
    const paint = { motion: 'boat', side: THREE.DoubleSide };
    // The ship looks for its shade where it was when the shadows were drawn: its tall sails show every step of them.
    this.shipThen = { value: new THREE.Matrix4() };
    const shapes = {};
    const geometries = (soup) => soup.done().map((piece) => this.geometry(piece));
    for (const [kind, make] of Object.entries(SHAPES)) { const { body, parts, lamps, load } = make(); shapes[kind] = { body: geometries(body), parts: parts.map(({ name, soup, at }) => ({ name, at, geometries: geometries(soup) })), lamps, load }; }
    const loads = {};
    for (const [kind, names] of [['people', ['people']], ['goods', ['lemons', 'oranges', 'flowers', 'fresh bread', 'goods']]]) for (const name of names) loads[name] = geometries(loadShape(kind, name))[0];
    this.loads = loads;
    this.boats = city.boats.map((boat) => {
      const shape = shapes[boat.kind];
      const group = new THREE.Group();
      const material = this.paint('boat', boat.kind === 'ship' ? { ...paint, own: { name: 'ship', uniforms: { uThen: this.shipThen } } } : paint);
      group.name = `boat-${boat.id}`;
      group.rotation.order = 'YXZ';
      const add = (geometry, parent) => { const mesh = new THREE.Mesh(geometry, material); mesh.castShadow = true; mesh.receiveShadow = true; mesh.layers.enable(MIRRORED); parent.add(mesh); return mesh; };
      for (const geometry of shape.body) add(geometry, group);
      const parts = {};
      for (const { name, at, geometries: list } of shape.parts) { const part = new THREE.Group(); part.position.set(...at); part.userData.at = at; for (const geometry of list) add(geometry, part); group.add(part); parts[name] = part; }
      let load = null;
      if (shape.load) { load = add(loads[boat.carries === 'people' ? 'people' : 'goods'], group); load.position.set(...shape.load.at); load.visible = false; }
      root.add(group);
      return { boat, group, parts, load, lamps: shape.lamps };
    });
  }

  // --------------------------------------------------- people, pigeons and gulls

  makeCrowd() {
    const { THREE, city } = this;
    const material = this.paint('walker', { motion: 'walker', instanced: true, steps: true, side: THREE.DoubleSide });
    const rand = seeded(23);
    const coats = [0x35507a, 0x7a2f36, 0xc9a24a, 0x2f5f4c, 0x4a3f6b, 0xb8b2a4, 0x8a5a34, 0x23262f, 0xa8475a, 0x5f86a8, 0xe0d8c6].map(light);
    const crowd = (soup, count, name, colours) => {
      const mesh = this.instances(soup, material, count, name);
      const step = new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2);
      const coat = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
      for (let k = 0; k < count; k += 1) coat.setXYZ(k, ...colours[Math.floor(rand() * colours.length)]);
      step.setUsage(THREE.DynamicDrawUsage);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.geometry.setAttribute('aStep', step);
      mesh.geometry.setAttribute('aCoat', coat);
      return { mesh, step };
    };
    this.crowd = crowd(walker(), city.people.length, 'people', coats);
    this.flock = crowd(pigeon(), city.birds.length, 'pigeons', [[1, 1, 1]]);
    this.gulls = crowd(pigeon(), 4, 'gulls', [[1, 1, 1]]);
    const white = this.gulls.mesh.geometry.attributes.color;
    for (let k = 0; k < white.count; k += 1) white.setXYZ(k, 0.8, 0.82, 0.84);
  }

  // ------------------------------------------------------------ lamps at night

  makeGlows() {
    const { THREE, root, lamps, uniforms } = this;
    const spots = lamps.map(({ at, tall }) => ({ at: [at[0], at[1] + tall * 0.8, at[2]], size: 0.0165 }));
    const more = this.leaves.reduce((n, { heads }) => n + heads.length, 0) + this.boats.reduce((n, { lamps: list }) => n + list.length, 0);
    const count = spots.length + more;
    const quad = new THREE.InstancedBufferGeometry();
    quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    quad.setIndex([0, 1, 2, 0, 2, 3]);
    this.glowAt = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
    this.glowAt.setUsage(THREE.DynamicDrawUsage);
    spots.forEach(({ at, size }, k) => this.glowAt.setXYZW(k, ...at, size));
    quad.setAttribute('aAt', this.glowAt);
    quad.instanceCount = count;
    this.glowFrom = spots.length;
    const material = new THREE.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false,
      // Light is added to what is behind it: over the camera's picture it never darkens.
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: /* glsl */ `
        attribute vec4 aAt; uniform float uDark; uniform float uTime; varying vec2 vAt; varying float vPower;
        void main() {
          vAt = position.xy;
          vPower = uDark * (0.94 + 0.06 * sin(uTime * 7.0 + aAt.x * 900.0));
          vec4 eye = modelViewMatrix * vec4(aAt.xyz, 1.0);
          float big = length(modelViewMatrix[0].xyz);
          eye.xy += position.xy * aAt.w * big * step(0.004, uDark);
          eye.z += 0.0016 * big;
          gl_Position = projectionMatrix * eye;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uWarm; varying vec2 vAt; varying float vPower;
        void main() {
          float d = dot(vAt, vAt);
          if (d > 1.0) discard;
          float soft1 = (1.0 - d) * (1.0 - d);
          vec3 c = uWarm * (soft1 * 0.2 + exp(-d * 34.0) * 0.8) + vec3(1.0, 0.9, 0.7) * exp(-d * 150.0) * 0.7;
          gl_FragColor = vec4(c * vPower, 0.0);
        }`,
    });
    this.glows = new THREE.Mesh(quad, material);
    this.glows.name = 'glows';
    this.glows.frustumCulled = false;
    this.glows.renderOrder = 6;
    this.glows.layers.enable(MIRRORED);
    root.add(this.glows);
  }

  // ------------------------------------------------- signs for whoever steers

  makeSigns() {
    const { THREE, root } = this;
    const violet = new THREE.Color(0xcdb2f5);
    const make = (geometry, name, opacity = 0.95) => { const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: violet, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide })); mesh.name = name; mesh.renderOrder = 4; mesh.visible = false; root.add(mesh); return mesh; };
    const ring = new THREE.RingGeometry(0.93, 1, 48);
    ring.rotateX(-Math.PI / 2);
    this.helmRing = make(ring, 'helm-ring', 0.75);
    // The way to go: small arrows on the water.
    const arrow = new THREE.Shape();
    arrow.moveTo(0, 1); arrow.lineTo(0.85, -0.55); arrow.lineTo(0, -0.12); arrow.lineTo(-0.85, -0.55); arrow.closePath();
    const flat = new THREE.ShapeGeometry(arrow);
    flat.rotateX(Math.PI / 2);
    this.arrows = new THREE.InstancedMesh(flat, new THREE.MeshBasicMaterial({ color: violet, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }), 26);
    this.arrows.name = 'way';
    this.arrows.frustumCulled = false;
    this.arrows.renderOrder = 4;
    this.arrows.visible = false;
    root.add(this.arrows);
    // Where the errand wants you: a pin that hangs over the landing stage.
    const pin = new THREE.LatheGeometry([[0, 0], [0.18, 0.42], [0.46, 0.86], [0.5, 1.12], [0.36, 1.42], [0, 1.52]].map(([x, y]) => new THREE.Vector2(x, y)), 18);
    this.pin = make(pin, 'pin', 0.96);
    this.pinRing = make(ring.clone(), 'pin-ring', 0.9);
  }

  // -------------------------------------------------------------- sun and dusk

  makeLights() {
    const { THREE, root } = this;
    this.sky = new THREE.HemisphereLight(0xffffff, 0x888888, 1);
    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.radius = 1.6;
    this.sky.layers.enable(MIRRORED);
    this.sun.layers.enable(MIRRORED);
    this.sun.target.position.set(0, CITY.quay, 0);
    root.add(this.sky, this.sun, this.sun.target);
  }

  /** The shadows' box, as large as the city now is. */
  fitShadow() {
    const { sun, root } = this;
    const s = root.getWorldScale(this.scaleNow ??= new this.THREE.Vector3()).x;
    if (this.shadowFor === s) return;
    this.shadowFor = s;
    const c = sun.shadow.camera;
    const r = 0.66 * s;
    Object.assign(c, { left: -r, right: r, top: r, bottom: -r, near: SHADOWS_FROM * s, far: SHADOWS_TO * s });
    c.updateProjectionMatrix();
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = 0.0019 * s;
  }

  /**
   * Night over the camera's picture. Drawn among the solid things and first,
   * so that the city is drawn over it: a transparent veil comes after them,
   * and took half the light out of its own lit windows and lamps.
   */
  makeDusk() {
    const { THREE, uniforms } = this;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.dusk = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms, transparent: false, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: 'varying vec2 vAt; void main() { vAt = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform float uDark; varying vec2 vAt; void main() { float edge = smoothstep(0.35, 1.5, length(vAt)); float a = uDark * (0.52 + 0.24 * edge); gl_FragColor = vec4(vec3(0.004, 0.006, 0.02) * a, a); }',
    }));
    this.dusk.frustumCulled = false;
    this.dusk.renderOrder = -1000;
    this.world.add(this.dusk);
  }

  /** The soft shade the whole block leaves on what it stands on. */
  makeShade() {
    const { THREE, root, uniforms } = this;
    const more = 0.13;
    const plane = new THREE.PlaneGeometry(2 * (CITY.x + more), 2 * (CITY.z + more));
    plane.rotateX(-Math.PI / 2);
    this.under = new THREE.Mesh(plane, new THREE.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 vAt; void main() { vAt = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uDark; varying vec2 vAt; void main() { vec2 d = abs(vAt) - vec2(${f(CITY.x - 0.01)}, ${f(CITY.z - 0.01)}); float off = length(max(d, 0.0)); float a = exp(-off * 34.0) * 0.52 + exp(-off * 95.0) * 0.3; a *= smoothstep(${f(more)}, ${f(more * 0.6)}, off); gl_FragColor = vec4(0.0, 0.0, 0.0, a * mix(1.0, 0.7, uDark)); }`,
    }));
    this.under.name = 'shade';
    this.under.position.y = 0.0006;
    this.under.renderOrder = -2;
    root.add(this.under);
  }

  // -------------------------------------------------------------------- a frame

  setDetail(detail) {
    this.detail = detail;
    const size = detail === 'full' ? 2048 : 1024;
    if (this.sun && this.sun.shadow.mapSize.x !== size) { this.sun.shadow.mapSize.set(size, size); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; this.shaded = null; }
  }

  toWorld(at) { this.root.updateWorldMatrix(true, false); return new this.THREE.Vector3(...at).applyMatrix4(this.root.matrixWorld); }

  /** A line of sight in the city's axes: `[origin, direction]`. */
  lineInCity(origin, direction) {
    const { THREE, root } = this;
    root.updateWorldMatrix(true, false);
    const inverse = new THREE.Matrix4().copy(root.matrixWorld).invert();
    return [new THREE.Vector3(...origin).applyMatrix4(inverse).toArray(), new THREE.Vector3(...direction).transformDirection(inverse).toArray()];
  }

  /** What happened that shows: the bell. */
  hear(events) { for (const { kind } of events) if (kind === 'bell') this.shaken = 1; }

  /** Everything as it is now. With a `renderer`, `scene` and `camera`, the water's mirror is drawn as well. */
  update(dt, { camera = null, renderer = null, scene = null, still = false } = {}) {
    const { THREE, city, root, uniforms, waterUniforms } = this;
    this.time += dt;
    const m = this.m ??= { a: new THREE.Matrix4(), q: new THREE.Quaternion(), e: new THREE.Euler(0, 0, 0, 'YXZ'), p: new THREE.Vector3(), s: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0) };
    root.updateWorldMatrix(true, false);
    uniforms.uToCity.value.copy(root.matrixWorld).invert();
    uniforms.uTime.value = this.time;
    uniforms.uHour.value = city.hour % 12;
    const now = lightAt(city.hour);
    uniforms.uDark.value = now.dark;
    const h = city.hour;
    uniforms.uLit.value = 0.62 * smoothstep(17.6, 20.2, h) * lerp(1, 0.2, smoothstep(22.2, 26, h)) + 0.18 * smoothstep(28.4, 29.4, h) + (h < 7.4 ? 0.3 * (1 - smoothstep(6.4, 7.4, h)) : 0);
    uniforms.uWaterY.value = city.waterY;
    if (camera) { uniforms.uEye.value.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(uniforms.uToCity.value); }
    this.sun.position.set(now.way[0] * 1.2, CITY.quay + now.way[1] * 1.2, now.way[2] * 1.2);
    this.sun.color.setRGB(...now.colour);
    this.sun.intensity = now.power;
    this.sky.color.setRGB(...now.above);
    this.sky.groundColor.setRGB(...now.below);
    this.sky.intensity = now.round;
    this.fitShadow();
    waterUniforms.uSunWay.value.set(...now.way);
    waterUniforms.uSunLight.value.set(...now.colour).multiplyScalar(now.power);
    waterUniforms.uSkyUp.value.set(...now.skyUp);
    waterUniforms.uSkyLow.value.set(...now.skyLow);
    waterUniforms.uAbove.value.set(...now.above).multiplyScalar(now.round);
    this.dusk.visible = root.visible && now.dark > 0.004;
    this.water.position.y = city.waterY;
    city.canals.pack(this.waves);
    this.waveMap.needsUpdate = true;

    // Bridges, barriers, the bell, the walkways.
    for (const { id, leaf } of this.leaves) { const { lift } = city.bridge(id); const t = lift * lift * (3 - 2 * lift); leaf.rotation.z = t * LEAF_TURN; }
    for (const one of this.barriers) { const { state } = city.bridge(one.id); one.down += clamp((state === 'down' ? 0 : 1) - one.down, -dt / 1.1, dt / 1.1); one.mesh.rotation.z = lerp(1.45, 0.02, smoothstep(0, 1, one.down)); }
    this.shaken *= Math.exp(-dt * 0.9);
    this.bell.rotation.z = Math.sin(this.time * 7.2) * 0.55 * this.shaken;
    const out = smoothstep(0, 1, city.walkways);
    this.planks.visible = out > 0.002;
    this.planks.position.y = (out - 1) * 0.006;

    this.placeBoats(m);
    this.placeCrowd(m, still ? 0 : dt);
    this.placeSigns(m);
    if (renderer && scene && camera && root.visible) {
      this.drawMirror(renderer, scene, camera);
      this.drawShadows(renderer);
    }
    const ship = this.ship ??= this.boats.find(({ boat }) => boat.kind === 'ship').group;
    ship.updateMatrixWorld();
    if (!renderer || renderer.shadowMap.needsUpdate) this.shipShaded = ship.matrixWorld.clone();
    this.shipThen.value.copy(ship.matrixWorld).invert().premultiply(this.shipShaded ?? ship.matrixWorld);
  }

  placeBoats(m) {
    const { city, glowAt } = this;
    let glow = this.glowFrom;
    for (const { leaf, heads } of this.leaves) { leaf.updateMatrix(); for (const at of heads) { m.p.set(at[0], at[1] + 0.0055, at[2]).applyMatrix4(leaf.matrix); glowAt.setXYZW(glow, m.p.x, m.p.y, m.p.z, 0.0135); glow += 1; } }
    for (const { boat, group, parts, load, lamps } of this.boats) {
      const here = boat.state !== 'gone' && Math.abs(boat.x) < CITY.x + boat.long * 0.6 && Math.abs(boat.z) < CITY.z + boat.long * 0.6;
      group.visible = here;
      group.position.set(boat.x, city.waterY + boat.y, boat.z);
      group.rotation.set(-boat.pitch, boat.way, boat.roll);
      if (load) { load.visible = Boolean(boat.load); if (boat.load) { const shape = this.loads[boat.load] ?? this.loads[boat.carries === 'people' ? 'people' : 'goods']; if (load.geometry !== shape) load.geometry = shape; } }
      if (parts.man) {
        const beat = boat.row * Math.PI * 2;
        const pull = Math.sin(beat);
        parts.man.position.y = parts.man.userData.at[1] - boat.duck * 0.0034;
        parts.man.rotation.set(0.1 + 0.13 * pull + boat.duck * 0.75, 0, 0);
        parts.man.scale.y = 1 - boat.duck * 0.3;
        parts.oar.rotation.set(-0.46 + 0.1 * Math.cos(beat) + boat.duck * 0.2, -0.32 + 0.24 * pull, 0);
      }
      for (const at of lamps) { m.p.set(...at); group.updateMatrix(); m.p.applyMatrix4(group.matrix); const inside = here && Math.abs(m.p.x) < CITY.x && Math.abs(m.p.z) < CITY.z; glowAt.setXYZW(glow, m.p.x, m.p.y, m.p.z, inside ? 0.0115 : 0); glow += 1; }
    }
    glowAt.needsUpdate = true;
  }

  placeCrowd(m, dt) {
    const { city, crowd, flock, gulls } = this;
    city.people.forEach((one, k) => {
      const s = smoothstep(0, 1, one.out);
      m.a.compose(m.p.set(one.x, one.y, one.z), m.q.setFromAxisAngle(m.up, one.way), m.s.set(s, s, s));
      crowd.mesh.setMatrixAt(k, m.a);
      crowd.step.setXY(k, one.stride, one.walking);
    });
    city.birds.forEach((bird, k) => {
      const up = bird.air > 0 && bird.next <= 0 ? 1 : 0;
      bird.spread = (bird.spread ?? 0) + (up - (bird.spread ?? 0)) * (1 - Math.exp(-dt * 8));
      m.e.set(up ? -0.1 : bird.peck > 0 ? 0.75 : 0, bird.way, 0);
      m.a.compose(m.p.set(bird.x, bird.y, bird.z), m.q.setFromEuler(m.e), m.s.setScalar(1.25));
      flock.mesh.setMatrixAt(k, m.a);
      flock.step.setXY(k, k * 1.7, bird.spread);
    });
    for (let k = 0; k < 4; k += 1) {
      const a = this.time * (0.26 + 0.03 * k) + k * 1.9;
      const r = 0.17 + 0.05 * k;
      const night = 1 - smoothstep(0.4, 0.8, this.uniforms.uDark.value);
      m.e.set(0, Math.atan2(Math.cos(a) * 1.35, -Math.sin(a)), 0.32);
      m.a.compose(m.p.set(0.05 + Math.sin(a) * r * 1.35, 0.205 + 0.018 * Math.sin(a * 2 + k), 0.03 + Math.cos(a) * r), m.q.setFromEuler(m.e), m.s.setScalar(2.3 * Math.max(0.001, night)));
      gulls.mesh.setMatrixAt(k, m.a);
      // Gulls beat their wings now and then, and glide.
      gulls.step.setXY(k, k * 2.1 + this.time * 0 - this.time * 19, 0.5 + 0.5 * Math.max(0, Math.sin(this.time * 0.6 + k * 1.3)));
    }
    for (const { mesh, step } of [crowd, flock, gulls]) { mesh.instanceMatrix.needsUpdate = true; step.needsUpdate = true; }
  }

  placeSigns(m) {
    const { city, helmRing, arrows, pin, pinRing } = this;
    const { helm, job } = city;
    const seek = this.uniforms.uSeek.value;
    if (helm) seek.set(helm.x, city.waterY + 0.003, helm.z, Math.min(1, seek.w + 0.06));
    else seek.w = Math.max(0, seek.w - 0.06);
    helmRing.visible = Boolean(helm);
    if (helm) {
      const r = helm.long * 0.62;
      helmRing.position.set(helm.x, city.waterY + 0.0009, helm.z);
      helmRing.scale.set(r, 1, r);
      helmRing.material.opacity = 0.5 + 0.2 * Math.sin(this.time * 3);
    }
    const going = helm && job && job.state !== 'done';
    arrows.visible = Boolean(going);
    pin.visible = Boolean(going);
    pinRing.visible = Boolean(going);
    if (!going) return;
    const way = city.guide();
    arrows.count = way.length;
    way.forEach((at, k) => {
      const run = (this.time * 1.6 - k * 0.16) % 1;
      const s = 0.0032 * (0.78 + 0.35 * Math.max(0, Math.sin(run * Math.PI * 2)));
      m.a.compose(m.p.set(at.x, city.waterY + 0.0011, at.z), m.q.setFromAxisAngle(m.up, at.way), m.s.set(s, 1, s));
      arrows.setMatrixAt(k, m.a);
    });
    arrows.instanceMatrix.needsUpdate = true;
    const stage = job.state === 'fetch' ? job.from : job.to;
    const [x, z] = stage.berth(helm.beam, helm.long);
    pin.position.set(stage.x, city.waterY + 0.034 + 0.003 * Math.sin(this.time * 2.4), stage.z);
    pin.rotation.y = this.time * 0.9;
    pin.scale.setScalar(0.0115);
    pinRing.position.set(x, city.waterY + 0.001, z);
    const r = 0.02 + helm.long * 0.2;
    const full = clamp(job.hold / 1.3);
    pinRing.scale.set(r * (1 - 0.45 * full), 1, r * (1 - 0.45 * full));
  }

  /** `run` with the city a metre ahead of the camera and all of it shown; everything as it was afterwards. */
  ahead(scene, camera, run) {
    const { root, world } = this;
    const kept = { parent: root.parent, visible: root.visible, position: root.position.clone(), turn: root.quaternion.clone(), scale: root.scale.clone(), dusk: world.parent };
    const hidden = [];
    try {
      if (!root.parent) scene.add(root);
      if (!world.parent) scene.add(world);
      camera.updateMatrixWorld();
      root.position.set(0, -0.5, -1).applyMatrix4(camera.matrixWorld);
      root.quaternion.identity();
      root.scale.setScalar(1);
      root.visible = true;
      this.update(0, { camera });
      root.traverse((object) => { if (!object.visible) { hidden.push(object); object.visible = true; } });
      this.dusk.visible = true;
      run();
    } finally {
      for (const object of hidden) object.visible = false;
      root.position.copy(kept.position);
      root.quaternion.copy(kept.turn);
      root.scale.copy(kept.scale);
      root.visible = kept.visible;
      if (!kept.parent) root.removeFromParent();
      if (!kept.dusk) world.removeFromParent();
      this.dusk.visible = false;
      this.shaded = null;
    }
  }

  /** Every program compiled with the page alive, then everything drawn once, before anyone waits for it. `told(done, all)` as they come. */
  async warmUp(renderer, scene, camera, told) {
    await compiled(renderer, () => this.ahead(scene, camera, () => {
      renderer.compile(scene, camera);
      // What the water mirrors is drawn into a picture of its own, with programs of its own.
      const seen = new Set();
      const kept = renderer.getRenderTarget();
      const { target, camera: mirror } = this.mirrors[0];
      renderer.setRenderTarget(target);
      this.root.traverse((object) => {
        if (!object.material || !object.layers.isEnabled(MIRRORED)) return;
        const key = `${object.material.uuid}${object.isInstancedMesh ? 'i' : ''}`;
        if (seen.has(key)) return;
        seen.add(key);
        renderer.compile(object, mirror, scene);
      });
      renderer.setRenderTarget(kept);
    }), told);
    this.ahead(scene, camera, () => {
      for (let k = 0; k < 2; k += 1) {
        renderer.shadowMap.needsUpdate = true;
        renderer.render(scene, camera);
      }
      this.drawMirror(renderer, scene, camera);
    });
    renderer.clear();
  }

  /** The city drawn into a 2D canvas as it looks at `hour`, for the start screen. */
  portrait(canvas, renderer, scene, hour = 19.3) {
    const { THREE, root, city } = this;
    const kept = { parent: root.parent, visible: root.visible, position: root.position.clone(), turn: root.quaternion.clone(), scale: root.scale.clone(), hour: city.hour };
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const wide = Math.min(size.x, (size.y * canvas.width) / canvas.height);
    const high = (wide * canvas.height) / canvas.width;
    // The view is as wide as the picture wants, whatever the shape of the screen.
    const across = 2 * Math.atan(Math.tan((29 * Math.PI) / 360) * (canvas.width / canvas.height));
    const camera = new THREE.PerspectiveCamera((2 * Math.atan((Math.tan(across / 2) * size.y) / wide) * 180) / Math.PI, size.x / size.y, 0.05, 10);
    camera.position.set(-0.42, 1.12, 1.62);
    camera.lookAt(0.03, 0, 0.05);
    camera.updateMatrixWorld();
    const exposure = renderer.toneMappingExposure;
    try {
      if (!root.parent) scene.add(root);
      root.position.set(0, 0, 0);
      root.quaternion.identity();
      root.scale.setScalar(1);
      root.visible = true;
      city.hour = hour;
      this.shaded = null;
      this.update(0, { camera, renderer, scene });
      this.dusk.visible = false;
      this.under.visible = false;
      renderer.toneMappingExposure = 1.9;
      renderer.shadowMap.needsUpdate = true;
      renderer.render(scene, camera);
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(renderer.domElement, (size.x - wide) / 2, (size.y - high) / 2, wide, high, 0, 0, canvas.width, canvas.height);
    } finally {
      renderer.toneMappingExposure = exposure;
      this.under.visible = true;
      city.hour = kept.hour;
      root.position.copy(kept.position);
      root.quaternion.copy(kept.turn);
      root.scale.copy(kept.scale);
      root.visible = kept.visible;
      if (!kept.parent) root.removeFromParent();
      renderer.clear();
    }
  }

  /** After a lost graphics context has come back: the pictures come back by themselves, the shadows are drawn again. */
  repaint() { this.shaded = null; }

  state() {
    return {
      detail: this.detail, dark: this.uniforms.uDark.value, lit: this.uniforms.uLit.value, waterY: this.water.position.y,
      leaves: this.leaves.map(({ id, leaf }) => ({ id, turn: leaf.rotation.z })),
      boats: this.boats.filter(({ group }) => group.visible).map(({ boat }) => boat.id),
      walkways: this.planks.visible, signs: { ring: this.helmRing.visible, way: this.arrows.visible ? this.arrows.count : 0, pin: this.pin.visible },
      mirror: this.mirrors[0].target.width,
    };
  }
}

/** Washing on its lines: shirts, sheets and trousers, each hanging and moving by itself. */
function hang(S, lines) {
  const colours = [0xf4f1e8, 0xf4f1e8, 0xd9e4ea, 0xe8c9c0, 0x5f86a8, 0xc7604a, 0xe6c257, 0x7a9a6a].map(light);
  for (const { a, b, seed, small } of lines) {
    const rand = seeded(seed + 5);
    const long = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const way = [(b[0] - a[0]) / long, (b[2] - a[2]) / long];
    const sag = small ? 0.0003 : 0.0014;
    const on = (t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t) - sag * 4 * t * (1 - t), lerp(a[2], b[2], t)];
    for (let k = 0; k < 6; k += 1) S.stone.bar(on(k / 6), on((k + 1) / 6), 0.0001, { colour: light(0x6a6258), sides: 3 });
    for (let s = small ? 0.0008 : 0.005; s < long - (small ? 0.0012 : 0.006);) {
      const wide = (small ? 0.0011 : 0.0019) + 0.0021 * rand();
      const tall = (small ? 0.0016 : 0.0026) + 0.0024 * rand();
      const colour = colours[Math.floor(rand() * colours.length)];
      const phase = rand() * 6.28;
      const rows = [0, 0.5, 1].map((v) => [0, 0.5, 1].map((u) => { const p = on((s + wide * u) / long); return [p[0], p[1] - tall * v, p[2]]; }));
      const at = S.cloth.room(9);
      rows.forEach((row, j) => row.forEach((p, i) => S.cloth.corner(p, [-way[1], 0, way[0]], [i / 2, j / 2], colour, [j * 0.00055, phase, -way[1], way[0]])));
      for (let j = 0; j < 2; j += 1) for (let i = 0; i < 2; i += 1) { const o = at + j * 3 + i; S.cloth.now.index.push(o, o + 3, o + 4, o, o + 4, o + 1); }
      s += wide + 0.0006 + 0.0014 * rand();
    }
  }
}

/** A square of soft noise that repeats: red a broad cloud of it, green and blue two more, alpha the net of light under water. */
function noiseMap(THREE, size = 256) {
  const layer = (seed, cells) => {
    const rand = seeded(seed);
    const grid = Float32Array.from({ length: cells * cells }, () => rand());
    return (u, v) => {
      const x = u * cells; const y = v * cells;
      const i = Math.floor(x); const j = Math.floor(y);
      const s = (t) => t * t * (3 - 2 * t);
      const g = (a, b) => grid[(((b % cells) + cells) % cells) * cells + (((a % cells) + cells) % cells)];
      const [a, b] = [s(x - i), s(y - j)];
      return lerp(lerp(g(i, j), g(i + 1, j), a), lerp(g(i, j + 1), g(i + 1, j + 1), a), b);
    };
  };
  const rough = (seed) => { const octaves = [[16, 0.5], [32, 0.28], [64, 0.22]].map(([cells, share], k) => [layer(seed + k * 7, cells), share]); return (u, v) => octaves.reduce((sum, [one, share]) => sum + one(u, v) * share, 0); };
  const [r, g, b] = [rough(3), rough(51), rough(97)];
  // The net: where a warped grid of cells is furthest from every middle.
  const rand = seeded(11);
  const cells = 9;
  const mids = Array.from({ length: cells * cells }, () => [rand(), rand()]);
  const net = (u, v) => {
    const x = u * cells; const y = v * cells; let near = 9; let next = 9;
    for (let j = -1; j <= 1; j += 1) for (let i = -1; i <= 1; i += 1) { const a = Math.floor(x) + i; const c = Math.floor(y) + j; const [mx, my] = mids[(((c % cells) + cells) % cells) * cells + (((a % cells) + cells) % cells)]; const d = Math.hypot(a + mx - x, c + my - y); if (d < near) { next = near; near = d; } else if (d < next) next = d; }
    return clamp(1 - (next - near) * 3.2) ** 2;
  };
  const bytes = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j += 1) for (let i = 0; i < size; i += 1) { const [u, v] = [i / size, j / size]; const o = (j * size + i) * 4; const spread = (n) => clamp((n - 0.5) * 1.7 + 0.5) * 255; bytes[o] = spread(r(u, v)); bytes[o + 1] = spread(g(u, v)); bytes[o + 2] = spread(b(u, v)); bytes[o + 3] = net(u, v) * 255; }
  const map = new THREE.DataTexture(bytes, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

function blur(from, nx, nz, r) {
  const one = new Float32Array(from.length);
  const two = new Float32Array(from.length);
  const pass = (a, b, stepA, stepB, countA, countB) => {
    for (let q = 0; q < countB; q += 1) {
      let sum = 0;
      for (let k = -r; k <= r; k += 1) sum += a[q * stepB + clamp(k, 0, countA - 1) * stepA];
      for (let k = 0; k < countA; k += 1) { b[q * stepB + k * stepA] = sum / (2 * r + 1); sum += a[q * stepB + Math.min(countA - 1, k + r + 1) * stepA] - a[q * stepB + Math.max(0, k - r) * stepA]; }
    }
  };
  pass(from, one, 1, nx, nx, nz);
  pass(one, two, nx, 1, nz, nx);
  return two;
}

/** A chart of the city drawn into a 2D canvas: its islands, bridges and landing stages. */
export function drawChart(canvas, plan) {
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas;
  const scale = Math.min((width - 24) / (2 * CITY.x), (height - 24) / (2 * CITY.z));
  const at = (x, z) => [width / 2 + x * scale, height / 2 + z * scale];
  ctx.clearRect(0, 0, width, height);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect?.(width / 2 - CITY.x * scale, height / 2 - CITY.z * scale, 2 * CITY.x * scale, 2 * CITY.z * scale, 10);
  ctx.clip();
  ctx.fillStyle = 'rgba(205, 178, 245, 0.16)';
  ctx.fillRect(0, 0, width, height);
  ctx.lineJoin = 'round';
  for (const line of plan.lines) {
    ctx.beginPath();
    line.forEach(([x, z], k) => { const [a, b] = at(x, z); if (k) ctx.lineTo(a, b); else ctx.moveTo(a, b); });
    ctx.closePath();
    ctx.fillStyle = 'rgba(19, 12, 34, 0.82)';
    ctx.fill();
    ctx.strokeStyle = '#cdb2f5';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
  ctx.strokeStyle = '#ffb454';
  ctx.lineCap = 'round';
  for (const bridge of plan.bridges) {
    const [c, s] = [Math.cos(bridge.way), Math.sin(bridge.way)];
    const r = bridge.half + 0.006;
    ctx.lineWidth = bridge.rises ? 7 : 3;
    ctx.beginPath();
    ctx.moveTo(...at(bridge.x + c * r, bridge.z - s * r));
    ctx.lineTo(...at(bridge.x - c * r, bridge.z + s * r));
    ctx.stroke();
  }
  ctx.restore();
}

/** Where the city will stand: its block's edge and the lines of its canals, dashed where the ground is only taken to be there. */
export function cityMark(THREE, plan, { dashed = false, colour = 0xeef0ff } = {}) {
  const position = [];
  const index = [];
  const ribbon = (line, wide, gaps) => {
    let far = 0;
    for (let i = 0; i < line.length - 1; i += 1) {
      const [a, b] = [line[i], line[i + 1]];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      far += l;
      if (gaps && far % 0.05 > 0.03) continue;
      const n = [(-(b[1] - a[1]) / l) * wide, ((b[0] - a[0]) / l) * wide];
      const at = position.length / 3;
      position.push(a[0] - n[0], 0, a[1] - n[1], b[0] - n[0], 0, b[1] - n[1], b[0] + n[0], 0, b[1] + n[1], a[0] + n[0], 0, a[1] + n[1]);
      index.push(at, at + 2, at + 1, at, at + 3, at + 2);
    }
  };
  const { x, z } = CITY;
  const edge = [];
  const push = (a, b) => { for (let k = 0; k < 40; k += 1) edge.push([lerp(a[0], b[0], k / 40), lerp(a[1], b[1], k / 40)]); };
  push([-x, z], [x, z]); push([x, z], [x, -z]); push([x, -z], [-x, -z]); push([-x, -z], [-x, z]);
  edge.push([-x, z]);
  ribbon(edge, 0.0036, dashed);
  for (const line of plan.lines) ribbon([...line, line[0]], 0.0016, dashed);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }));
  mesh.renderOrder = 3;
  return mesh;
}
