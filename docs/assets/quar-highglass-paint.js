/**
 * How Highglass is painted: the pieces of shader that Three.js's own Lambert
 * material is given for each kind of thing in the city (quar-highglass.js).
 * Everything is in the city's axes and metres; `vMetres` is each part's own
 * uv, `vExtra` its four numbers (quar-highglass-build.js says what they are).
 *
 * A paint sets `diffuseColor` (what the light falls on), `glow` (what shines
 * by itself or is mirrored) and `open` (how much of the sky reaches it).
 */
import { CITY, FLOOR } from './quar-highglass-plan.js?v=f011672b9c';

const f = (v) => { const s = String(v); return /[.e]/.test(s) ? s : `${s}.0`; };

export const CITY_GLSL = /* glsl */ `
  uniform float uTime;
  uniform float uDark;
  uniform float uRain;
  uniform float uWet;
  uniform float uFog;
  uniform float uMirroring;
  uniform float uDetail;
  uniform vec3 uEye;
  uniform vec4 uSeek;
  uniform vec4 uOpened;
  uniform vec4 uShow;
  uniform float uShowTop;
  uniform vec3 uSunWay;
  uniform vec3 uSunLight;
  uniform vec3 uSkyUp;
  uniform vec3 uSkyLow;
  uniform vec3 uFogColour;
  uniform mat3 uToRoom;
  uniform float uRoomShare;
  uniform float uLit[8];
  uniform sampler2D uRoom;
  uniform sampler2D uNoise;
  uniform sampler2D uSigns;

  float hash1(vec2 p) { p = fract(p * vec2(0.1031, 0.1137) + 0.317); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
  vec2 hash2(vec2 p) { return vec2(hash1(p), hash1(p + 71.7)); }
  float soft(vec2 p, float size) { return texture2D(uNoise, p / (size * 16.0)).r; }

  // The room you are in, as the camera has seen it: what a direction in the city's axes mirrors.
  vec3 roomAt(vec3 way) {
    vec3 w = normalize(uToRoom * way);
    vec3 c = texture2D(uRoom, vec2(atan(w.x, -w.z) * 0.15915494 + 0.5, 0.5 - asin(clamp(w.y, -1.0, 1.0)) * 0.31830989)).rgb;
    return c * c * (c * 0.35 + 0.65) * 1.7;
  }
  // The sky of its own hour, over a dark street.
  vec3 skyAt(vec3 way) { return mix(uSkyLow * 0.22, mix(uSkyLow, uSkyUp, smoothstep(0.0, 0.65, way.y)), smoothstep(-0.16, 0.05, way.y)); }
  vec3 around(vec3 way) {
    vec3 room = roomAt(way) * (1.0 - 0.82 * uDark);
    vec3 c = mix(skyAt(way), room, uRoomShare);
    // At night the other towers and their neon, as a glow low down that changes as you go round.
    if (uDark > 0.01) {
      float n = texture2D(uNoise, vec2(atan(way.x, way.z) * 0.15915494 * 0.5, way.y * 0.12 + 0.3)).r;
      vec3 neon = mix(vec3(0.95, 0.12, 0.5), mix(vec3(0.1, 0.45, 1.0), vec3(0.45, 0.2, 1.0), smoothstep(0.45, 0.8, n)), smoothstep(0.25, 0.5, n));
      c += neon * uDark * exp(-abs(way.y - 0.05) * 3.4) * (0.22 + 0.5 * n);
    }
    float sun = max(0.0, dot(way, uSunWay));
    return c + uSunLight * (pow(sun, 700.0) * 5.0 + pow(sun, 40.0) * 0.09) * (1.0 - 0.8 * uFog);
  }

  // What stands between the eye and the car you fly opens, like a grille: how much of it is left there.
  float inTheWay(vec3 p) {
    if (uSeek.w < 0.01 || uMirroring > 0.5) return 1.0;
    vec3 to = uSeek.xyz - uEye;
    float t = dot(p - uEye, to) / dot(to, to);
    if (t < 0.0 || t > 0.975 || p.y < ${f(CITY.ground + 0.004)}) return 1.0;
    float off = distance(p, uEye + to * t);
    return smoothstep(0.03, 0.05, off / max(0.35, t) + (1.0 - uSeek.w) * 0.05);
  }

  // The same before a tower that is opened: "p" lies in front of it, on another tower.
  float beforeShown(vec3 p) {
    if (uShow.w < 0.01 || uMirroring > 0.5) return 1.0;
    vec3 way = p - uEye;
    float flat1 = max(1e-5, dot(way.xz, way.xz));
    float t = dot(uShow.xy - uEye.xz, way.xz) / flat1;
    if (t < 1.0) return 1.0;
    vec3 near = uEye + way * t;
    float side = distance(near.xz, uShow.xy) - uShow.z;
    float over = max(side, near.y - uShowTop);
    return 1.0 - uShow.w * smoothstep(0.012, 0.0, over) * 0.93;
  }

  // Cloud between the towers: thickest low down, its top in slow waves.
  float cloudAt(vec3 p) {
    float n = texture2D(uNoise, p.xz * 0.62 + vec2(uTime * 0.0021, uTime * 0.0009)).r * 0.65 + texture2D(uNoise, p.xz * 1.9 + vec2(-uTime * 0.0035, p.y * 0.5)).g * 0.35;
    float top = 0.1 + 0.19 * n;
    float edge = smoothstep(0.55, 0.4, abs(p.x)) * smoothstep(0.475, 0.33, abs(p.z));
    return edge * smoothstep(top, top - 0.1, p.y) * (0.35 + 0.9 * n);
  }
  // How much of it lies between the eye and a place: 0 none, 1 nothing shows.
  float fogTo(vec3 p) {
    if (uFog < 0.004) return 0.0;
    vec3 way = p - uEye;
    float far = length(way);
    way /= far;
    vec3 inv = 1.0 / (abs(way) + 1e-5) * sign(way + 1e-6);
    vec3 a = (vec3(-0.56, 0.0, -0.48) - uEye) * inv;
    vec3 b = (vec3(0.56, 0.3, 0.48) - uEye) * inv;
    vec3 lo = min(a, b);
    vec3 hi = max(a, b);
    float from = max(max(lo.x, lo.y), max(lo.z, 0.0));
    float to = min(min(hi.x, hi.y), min(hi.z, far));
    if (to <= from) return 0.0;
    float n = uDetail > 0.5 ? 9.0 : 5.0;
    float pace = (to - from) / n;
    float at = from + pace * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float sum = 0.0;
    for (int k = 0; k < 9; k += 1) { if (float(k) >= n) break; sum += cloudAt(uEye + way * at); at += pace; }
    return 1.0 - exp(-sum * pace * 11.0 * uFog);
  }

  // A line where x is whole: its coverage, "half" as wide as half the line, for any distance.
  float lineAt(float x, float half1, float wide) {
    float d = min(fract(x), 1.0 - fract(x));
    float near = 1.0 - smoothstep(half1 - wide * 0.6, half1 + wide * 0.6, d);
    return mix(near, half1 * 2.0, smoothstep(0.35, 0.9, wide));
  }
`;

/** What lies behind a window: a room worked out from the line of sight through the glass. */
const ROOMS = /* glsl */ `
  vec3 lampOf(float use, float chance) {
    if (use < 0.5) return mix(vec3(0.86, 0.93, 1.0), vec3(1.0, 0.88, 0.7), step(0.62, chance));
    if (use < 2.5) return mix(vec3(1.0, 0.68, 0.36), mix(vec3(1.0, 0.82, 0.6), vec3(0.62, 0.72, 1.0), step(0.93, chance)), step(0.55, chance));
    if (use < 3.5) return vec3(1.0, 0.42, 0.92);
    if (use < 4.5) return vec3(0.25, 0.72, 1.0);
    if (use < 5.5) return vec3(1.0, 0.72, 0.38);
    if (use < 6.5) return vec3(1.0, 0.78, 0.5);
    return vec3(1.0, 0.64, 0.32);
  }
  // "at" in bays and storeys, "go" the line of sight per metre in the same, z into the building.
  vec3 roomBehind(vec2 at, vec3 go, float use, float seed, out float lit) {
    float wide = use < 0.5 ? 3.0 : use > 2.5 ? 4.0 : 2.0;
    vec2 cell = vec2(floor(at.x / wide), floor(at.y));
    vec2 chance = hash2(cell + seed * 1.37);
    float share = uLit[int(use + 0.5)];
    lit = smoothstep(chance.x - 0.02, chance.x + 0.02, share) * (0.42 + 0.58 * hash1(cell * 1.7 + seed));
    vec3 lamp = lampOf(use, chance.y);
    vec3 o = vec3(fract(at.x / wide), fract(at.y), 0.0);
    vec3 d = vec3(go.x / wide, go.y, max(go.z, 1e-4));
    vec3 t3 = (step(0.0, d) - o) / (abs(d) + 1e-6) * sign(d + 1e-7);
    float t = min(min(t3.x, t3.y), t3.z);
    vec3 h = o + d * t;
    vec3 wall = mix(vec3(0.72, 0.68, 0.62), 0.45 + 0.4 * vec3(hash1(cell + 3.1), hash1(cell + 5.7), hash1(cell + 9.2)), 0.45);
    vec3 c;
    if (t == t3.y) {
      if (d.y > 0.0) { vec2 g = abs(fract(vec2(h.x * wide, h.z * 2.0)) - 0.5); c = mix(vec3(0.62), vec3(3.4), step(max(g.x * 0.55, g.y), 0.17)) ; }
      else c = mix(vec3(0.3, 0.26, 0.24), vec3(0.4, 0.33, 0.25), chance.y) * (0.75 + 0.5 * h.z);
    } else if (t == t3.z) {
      c = wall * (0.75 + 0.35 * h.y);
      vec2 g = vec2(fract(h.x * wide), h.y);
      if (use > 4.5 && use < 5.5) c = 0.25 + 0.75 * vec3(hash1(vec2(floor(h.x * wide * 9.0), floor(h.y * 4.0)) + cell), hash1(vec2(floor(h.x * wide * 9.0) + 7.0, floor(h.y * 4.0)) + cell), 0.3) * step(0.12, fract(h.y * 4.0));
      else if (use < 2.5) { float frame = step(abs(g.x - 0.5), 0.26) * step(abs(g.y - 0.56), 0.18); c = mix(c, vec3(hash1(cell + floor(h.x * wide)), 0.42, hash1(cell - floor(h.x * wide)) * 0.8) * 0.9, frame * step(0.4, chance.x)); }
    } else c = wall * (0.62 + 0.3 * h.y);
    // One thing standing in the room, half way in.
    float half1 = 0.46 / d.z;
    if (half1 < t) {
      vec3 p = o + d * half1;
      float x = p.x * wide;
      if (use < 0.5) { float desk = step(p.y, 0.3) * step(abs(fract(x) - 0.5), 0.36); float head = step(length(vec2((fract(x + 0.13) - 0.5) * 1.15, p.y - 0.5)), 0.1) + step(abs(fract(x + 0.13) - 0.5), 0.14) * step(p.y, 0.44); c = mix(c, vec3(0.2, 0.18, 0.2), clamp(desk + head * step(0.45, hash1(cell + floor(x))), 0.0, 1.0)); }
      else if (use < 2.5) { float sofa = step(p.y, 0.3) * step(abs(p.x - 0.4), 0.27); float body = step(length(vec2((x - 1.35) * 0.95, p.y - 0.58)), 0.1) + step(abs(x - 1.35), 0.13) * step(p.y, 0.52); c = mix(c, vec3(0.34, 0.2, 0.22), clamp(sofa + body * step(0.6, chance.x + chance.y * 0.5), 0.0, 1.0)); }
      else if (use < 3.5) { float leaf = 0.34 + 0.2 * soft(vec2(x, cell.y) , 0.06); c = mix(c, vec3(0.12, 0.52, 0.12), step(fract(p.y * 1.0), leaf)); }
      else if (use > 5.5 && use < 6.5) { vec2 g = vec2(fract(x * 0.7) - 0.5, p.y - 0.24); float car = step(abs(g.x), 0.36) * step(abs(g.y), 0.13) + step(abs(g.x + 0.03), 0.2) * step(abs(g.y - 0.17), 0.1); c = mix(c, 0.15 + 0.7 * vec3(hash1(cell + floor(x * 0.7)), hash1(cell + 4.0 + floor(x * 0.7)), 0.5), clamp(car, 0.0, 1.0)); }
      else if (use > 6.5) c *= 1.35;
    }
    if (use > 3.5 && use < 4.5) {
      // Water from wall to wall, with light through it and fish.
      vec3 q = vec3(at.x * 0.31, at.y * 0.28, 0.0);
      float ray = soft(vec2(q.x + q.y * 0.3 + uTime * 0.006, uTime * 0.004), 0.05);
      c = mix(vec3(0.02, 0.2, 0.42), vec3(0.16, 0.8, 1.0), ray * ray) * 1.3;
      for (int k = 0; k < 3; k += 1) {
        float n = float(k);
        vec2 school = vec2(at.x * (0.5 + 0.16 * n) + go.x * 0.004 * (1.0 + n) - uTime * (0.3 + 0.13 * n) * (n == 1.0 ? -1.0 : 1.0), at.y * 0.62 + n * 0.37);
        vec2 id = floor(school);
        vec2 g = fract(school) - 0.5 - vec2(0.0, 0.2 * sin(uTime * 0.7 + id.x * 3.0));
        g.x *= n == 1.0 ? -1.0 : 1.0;
        float fish1 = step(length(g * vec2(3.6, 9.0)), 1.0) + step(abs(g.y) * 2.2, -g.x - 0.24) * step(-g.x, 0.42);
        c = mix(c, mix(vec3(1.0, 0.55, 0.2), vec3(1.0, 0.95, 0.75), hash1(id)) * 1.1, clamp(fish1, 0.0, 1.0) * step(0.45, hash1(id + n)));
      }
      lit = 1.0;
    }
    float light1 = mix(0.09 * (1.0 - uDark) + 0.006, mix(0.62, 1.0, uDark), lit);
    c *= lamp * light1 * (1.12 - 0.5 * h.z);
    // Blinds and curtains, bay by bay.
    if (use < 2.5) {
      float bay = floor(at.x);
      float pull = hash1(vec2(bay, cell.y) + seed);
      float cover = use < 0.5 ? step(1.0 - fract(at.y), max(0.0, pull * 1.5 - 1.0)) : step(abs(fract(at.x) - 0.5), 0.5) * step(0.78, pull) + step(0.32, abs(fract(at.x) - 0.5)) * step(0.35, pull) * 0.9;
      c = mix(c, vec3(0.8, 0.74, 0.66) * lamp * mix(0.05 + 0.1 * (1.0 - uDark), 0.52, lit), clamp(cover, 0.0, 1.0) * 0.92);
    }
    return c;
  }
`;

/** Glass and what it holds or mirrors: shared by the towers' own glass and what is left of it once a tower is opened. */
const GLASS = /* glsl */ `
  float use = floor(vExtra.y + 0.5);
  vec3 face = normalize(vFace);
  vec3 look = normalize(vCity - uEye);
  vec2 wide = fwidth(vMetres);
  float fine = 1.0 - smoothstep(0.3, 0.85, max(wide.x, wide.y));
  vec2 pane = floor(vMetres);
  // Thin frames, a storey's edge, and every so often a storey of louvres for the machines.
  float belt = use < 2.5 ? step(mod(pane.y + floor(vExtra.z), 15.0), 0.5) * step(1.0, pane.y) : 0.0;
  float frames = max(lineAt(vMetres.x, use > 2.5 && use < 4.5 ? 0.014 : 0.024, wide.x), lineAt(vMetres.y, 0.045, wide.y));
  frames = max(frames, belt * mix(0.7, 0.55 + 0.45 * step(0.5, fract(vMetres.y * 5.0)), fine));
  // Each pane hangs a hair off true, so that what it mirrors breaks from one to the next.
  vec2 off = (hash2(pane + vExtra.z) - 0.5) * 0.05 * fine;
  vec3 lean = normalize(face + vec3(off.x * face.z, off.y, -off.x * face.x));
  if (uRain > 0.01) { float run = soft(vec2(vMetres.x * 0.02 + vExtra.z, vMetres.y * 0.004 + uTime * 0.012), 0.004); lean = normalize(lean + (run - 0.5) * 0.09 * uRain * vec3(face.z, 0.0, -face.x)); }
  float facing = clamp(-dot(lean, look), 0.0, 1.0);
  float mirror = mix(mix(0.46, 0.2, uDark), 1.0, pow(1.0 - facing, 4.0));
`;

export const PAINT = {
  glass: /* glsl */ `
    ${GLASS}
    bool mine = abs(vExtra.x - uOpened.x) < 0.5;
    if (mine && vCity.y < uOpened.y && uMirroring < 0.5) discard;
    vec3 inside;
    float lit = 0.0;
    if (uMirroring > 0.5 || uDetail < 0.5) {
      vec2 chance = hash2(vec2(floor(vMetres.x / 2.0), pane.y) + vExtra.z * 1.37);
      lit = step(chance.x, uLit[int(use + 0.5)]);
      inside = lampOf(use, chance.y) * mix(0.02, mix(0.3, 0.75, uDark), lit);
    } else {
      // How bays and storeys go by along the line of sight, from how they lie on the glass.
      vec3 px = dFdx(vCity);
      vec3 py = dFdy(vCity);
      vec3 flat1 = normalize(cross(px, py));
      if (dot(flat1, face) < 0.0) flat1 = -flat1;
      vec3 r1 = cross(py, flat1);
      vec3 r2 = cross(flat1, px);
      float det = dot(px, r1);
      vec2 ux = dFdx(vMetres);
      vec2 uy = dFdy(vMetres);
      vec3 alongX = (r1 * ux.x + r2 * uy.x) / det;
      vec3 alongY = (r1 * ux.y + r2 * uy.y) / det;
      vec3 go = vec3(dot(alongX, look), dot(alongY, look), -dot(flat1, look) / 0.0125);
      vec3 seen = roomBehind(vMetres, go, use, vExtra.z, lit);
      // Far off, a room is one colour.
      float share = uLit[int(use + 0.5)];
      vec3 far1 = lampOf(use, hash1(floor(vMetres / vec2(4.0, 2.0)) + vExtra.z)) * mix(0.03 + 0.05 * (1.0 - uDark), mix(0.3, 0.5, uDark), clamp(share * 0.85 + (hash1(floor(vMetres / vec2(4.0, 2.0)) + 2.0) - 0.5) * 0.5, 0.0, 1.0));
      if (use > 3.5 && use < 4.5) far1 = seen;
      inside = mix(far1, seen, fine);
    }
    vec3 tint = diffuseColor.rgb;
    vec3 glassy = inside * mix(vec3(0.62), 0.35 + 1.3 * tint, 0.45) * mix(1.0, 1.75, uDark) * (1.0 - mirror);
    glassy += around(reflect(look, lean)) * mirror * mix(vec3(1.0), 0.5 + 1.6 * tint, 0.4);
    // The body of the glass itself, by day.
    glassy += tint * uSkyLow * 0.1 * (1.0 - uDark);
    diffuseColor.rgb = vFrame * frames * mix(0.62, 0.4, uDark) * (1.0 - 0.6 * belt);
    glow = glassy * (1.0 - frames);
    if (mine) { float edge = smoothstep(0.011, 0.0, vCity.y - uOpened.y) * step(0.001, uOpened.z) * (1.0 - step(0.999, uOpened.z)); glow += vec3(0.62, 0.4, 1.0) * edge * 2.4; }
  `,

  stone: /* glsl */ `
    if (vExtra.x > -0.5 && abs(vExtra.x - uOpened.x) < 0.5 && vCity.y < uOpened.y && uMirroring < 0.5) discard;
    float what = floor(vExtra.y + 0.5);
    if (what == 1.0) diffuseColor.rgb *= 0.78 + 0.34 * soft(vCity.xz, 0.0016);
    if (what == 2.0) diffuseColor.rgb *= 0.55 + 0.85 * soft(vCity.xz, 0.0011);
    if (what == 4.0) glow = vec3(1.0, 0.84, 0.5) * (0.35 + 2.2 * uDark);
    diffuseColor.rgb *= 1.0 - 0.35 * uWet * step(0.5, vFace.y);
    open = 0.55 + 0.45 * smoothstep(${f(CITY.ground)}, ${f(CITY.ground + 0.12)}, vCity.y);
  `,

  pads: /* glsl */ `
    float what = floor(vExtra.y + 0.5);
    if (what == 1.0) {
      float r = length(vMetres);
      float w = fwidth(r) + 1e-4;
      #define RING(at, half1) (1.0 - smoothstep(half1 - w, half1 + w, abs(r - at)))
      float paint1 = RING(0.86, 0.045);
      vec2 p = abs(vMetres);
      // Four corners round the middle, as the viewfinder has them.
      float corner1 = step(max(p.x, p.y), 0.4) * step(0.3, max(p.x, p.y)) * step(0.17, min(p.x, p.y));
      diffuseColor.rgb = mix(diffuseColor.rgb * (0.8 + 0.4 * soft(vCity.xz, 0.0012)), vec3(0.86, 0.84, 0.95), clamp(paint1 + corner1, 0.0, 1.0));
      glow = vec3(0.5, 0.3, 1.0) * paint1 * (0.05 + 1.1 * uDark) + vec3(0.8, 0.7, 1.0) * corner1 * 0.5 * uDark;
    } else if (what == 2.0) glow = vec3(0.62, 0.42, 1.0) * (0.04 + 1.4 * uDark) * step(0.0, vFace.y + 0.4);
  `,

  ground: /* glsl */ `
    vec2 g = vMetres;
    float a = abs(fract(g.x + 0.5) - 0.5);
    float b = abs(fract(g.y) - 0.5);
    // The way along each road, and which of the two runs here.
    bool out1 = abs(g.x) > 3.3 || abs(g.y) > 2.8;
    float ra = abs(g.x) < 3.4 ? a : 1.0;
    float rb = abs(g.y) < 2.9 ? b : 1.0;
    float road = min(ra, rb);
    float w = fwidth(g.x) + fwidth(g.y);
    float tar = 1.0 - smoothstep(0.128 - w, 0.128 + w, road);
    float kerb = (1.0 - smoothstep(0.012, 0.012 + w, abs(road - 0.136))) * (1.0 - tar * 0.6);
    float grain = soft(vCity.xz, 0.0009);
    vec3 paving = vec3(0.24, 0.25, 0.285) * (0.82 + 0.3 * grain);
    vec2 slab = abs(fract(vCity.xz / 0.0062) - 0.5);
    paving *= 1.0 - 0.18 * smoothstep(0.44, 0.49, max(slab.x, slab.y)) * (1.0 - smoothstep(0.0009, 0.003, fwidth(vCity.x) + fwidth(vCity.z)));
    vec3 asphalt = vec3(0.045, 0.047, 0.058) * (0.8 + 0.5 * grain);
    vec2 cell = vec2(floor(g.x), floor(g.y + 0.5));
    vec3 c = paving;
    float pool = 0.0;
    if (cell.x == 0.0 && cell.y == 1.0 && road > 0.2) {
      // The park and its pond.
      vec2 p = (g - vec2(0.52, 1.04)) / vec2(0.2, 0.13);
      float shore = length(p) + 0.12 * sin(atan(p.y, p.x) * 3.0);
      float path = 1.0 - smoothstep(0.028, 0.036, abs(abs(g.x - 0.5) - 0.26 + 0.03 * sin(g.y * 9.0)));
      c = mix(vec3(0.1, 0.22, 0.07) * (0.6 + 0.9 * grain), vec3(0.5, 0.44, 0.34), path);
      pool = 1.0 - smoothstep(0.96, 1.0, shore);
      c = mix(c, vec3(0.55, 0.52, 0.46), smoothstep(1.12, 1.06, shore));
    } else if (cell.x == -1.0 && cell.y == 0.0) {
      // Founders' Plaza: rings round the pad.
      float r = length(g - vec2(-0.5, 0.0));
      c = mix(paving, vec3(0.62, 0.55, 0.72), step(0.5, fract(r * 11.0)) * step(r, 0.33) * 0.55);
    }
    c = mix(c, asphalt, tar);
    c = mix(c, vec3(0.6), kerb * (1.0 - tar) * 0.7);
    bool alongZ = ra < rb;
    float run = alongZ ? g.y : g.x;
    float side = alongZ ? fract(g.x + 0.5) - 0.5 : fract(g.y) - 0.5;
    float cross1 = alongZ ? rb : ra;
    float mid = step(0.2, cross1);
    float dash = (1.0 - smoothstep(0.004, 0.004 + w * 0.7, abs(side))) * step(0.45, fract(run * 13.0)) * mid;
    float zebra = step(abs(cross1 - 0.17), 0.021) * step(0.5, fract(side * 34.0)) * step(abs(side), 0.12);
    c = mix(c, vec3(0.62, 0.6, 0.55), (dash + zebra) * tar * 0.75);
    diffuseColor.rgb = c * (1.0 - 0.5 * uWet * (1.0 - pool));
    // Cars down in the streets, as lights that go by: white towards you, red away.
    float lane = side > 0.0 ? 1.0 : -1.0;
    float s1 = run * 7.0 - lane * uTime * 0.42;
    float id = floor(s1);
    float there = step(hash1(vec2(id, floor(alongZ ? g.x + 0.5 : g.y + 9.0) * 7.0 + lane)), 0.42);
    vec2 d1 = vec2((fract(s1) - 0.5) / 7.0, abs(abs(side) - 0.06) - 0.013) * 0.155;
    float dot1 = exp(-dot(d1, d1) / 0.0000016) * there * tar;
    float body = step(abs(d1.x + 0.0022), 0.0034) * step(abs(abs(side) - 0.06), 0.022) * there * tar;
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.5), vec3(hash1(vec2(id, 3.0)), 0.2, hash1(vec2(id, 8.0))), 0.6) * 0.5, body * 0.9);
    glow += mix(vec3(1.0, 0.1, 0.06), vec3(1.0, 0.92, 0.75), step(0.0, lane)) * dot1 * (0.05 + 2.2 * uDark);
    // Lamps along the pavements.
    vec2 post = vec2(abs(fract(run * 2.5) - 0.5) / 2.5, abs(abs(side) - 0.19)) * 0.155;
    float lamp = exp(-dot(post, post) / 0.00006) * mid;
    glow += diffuseColor.rgb * vec3(1.0, 0.74, 0.42) * lamp * uDark * 1.5;
    glow += diffuseColor.rgb * vec3(0.5, 0.34, 0.9) * 0.5 * uDark;
    // How near a tower's foot: a little darker.
    open = 0.6 + 0.4 * smoothstep(0.46, 0.2, max(abs(fract(g.x) - 0.5), abs(fract(g.y + 0.5) - 0.5))) * 0.3 + 0.12 * tar;
    // Wet, it mirrors the city; the pond always does.
    float damp = uWet * (0.35 + 0.65 * smoothstep(0.35, 0.75, soft(vCity.xz, 0.021) + 0.2 * tar));
    float shine = max(damp, pool);
    if (shine > 0.01) {
      vec3 look = normalize(vCity - uEye);
      vec2 rings = vec2(0.0);
      if (uRain > 0.01) for (int k = 0; k < 2; k += 1) {
        vec2 q = vCity.xz / (0.011 + 0.006 * float(k)) + float(k) * 3.7;
        vec2 id2 = floor(q);
        float beat = uTime * (1.3 + 0.4 * hash1(id2)) + hash1(id2 + 5.0) * 9.0;
        vec2 to = fract(q) - 0.25 - 0.5 * hash2(id2 + floor(beat));
        float r = length(to);
        float t = fract(beat);
        rings += to / max(r, 0.02) * sin((r - t * 0.42) * 46.0) * exp(-abs(r - t * 0.42) * 16.0) * (1.0 - t);
      }
      vec2 at = vMirror.xy / vMirror.w;
      vec2 rough = (vec2(soft(vCity.xz + 0.31, 0.0014), soft(vCity.zx, 0.0014)) - 0.5) * mix(0.014, 0.004, pool) + rings * 0.007 * uRain;
      vec3 sum = vec3(0.0);
      float share = 0.0;
      for (int k = 0; k < 4; k += 1) { vec2 spread = vec2(float(k) - 1.5, (float(k) - 1.5) * 3.2) * 0.0022 * (1.0 - pool); vec4 m = texture2D(uMirror, at + rough + spread) * uMirrored; sum += m.rgb; share += m.a; }
      vec3 up = reflect(look, normalize(vec3(rings.x * 0.1, 1.0, rings.y * 0.1)));
      vec3 mirrored = sum * 0.25 + around(up) * (1.0 - share * 0.25);
      float k1 = mix(0.13, 1.0, pow(1.0 - clamp(-look.y, 0.0, 1.0), 3.0));
      glow += mirrored * k1 * shine * 0.95;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.03, 0.035), pool * 0.9);
      if (pool > 0.01) glow += vec3(0.1, 0.5, 0.6) * uDark * 0.1 * pool;
    }
  `,

  plate: /* glsl */ `
    float what = floor(vExtra.y + 0.5);
    float line1 = smoothstep(0.0011, 0.0004, abs(vMetres.y - 0.0125)) * (what == 1.0 ? step(0.036, abs(vMetres.x - ${f(CITY.x)})) : 1.0);
    if (what < 1.5) glow = vec3(0.55, 0.36, 1.0) * line1 * (0.35 + 1.6 * uDark);
    if (what == 1.0) {
      // Its name on the front edge.
      vec2 p = vec2((vMetres.x - ${f(CITY.x)}) / 0.066 + 0.5, (vMetres.y - 0.0012) / 0.0165);
      if (p.x > 0.0 && p.x < 1.0 && p.y > 0.0 && p.y < 1.0) { float word = texture2D(uSigns, vec2(0.5 + p.x * 0.5, 0.875 + p.y * 0.125)).r; glow = mix(glow, vec3(0.92, 0.88, 1.0) * (0.5 + 0.9 * uDark), word); }
    }
  `,

  car: /* glsl */ `
    float what = floor(vExtra.y + 0.5);
    vec3 face = normalize(vFace);
    vec3 look = normalize(vCity - uEye);
    float facing = clamp(-dot(face, look), 0.0, 1.0);
    if (what < 2.5 || what > 8.5) {
      float mirror = what == 2.0 ? mix(0.3, 1.0, pow(1.0 - facing, 3.0)) : mix(0.06, 0.8, pow(1.0 - facing, 4.0));
      glow = around(reflect(look, face)) * mirror * mix(vec3(1.0), diffuseColor.rgb * 1.4 + 0.2, what == 2.0 ? 0.0 : 0.3);
      glow += diffuseColor.rgb * vec3(0.55, 0.45, 0.9) * 0.3 * uDark;
    }
    if (what == 3.0) glow = vec3(1.0, 0.95, 0.84) * mix(1.1, 6.0, uDark);
    if (what == 4.0) glow = vec3(1.0, 0.06, 0.04) * (0.35 + 1.8 * uDark + 3.0 * vState.x);
    if (what == 5.0) glow = mix(vec3(0.35, 0.72, 1.0), vec3(0.72, 0.42, 1.0), vState.y) * (0.9 + 3.2 * uDark);
    if (what == 6.0) glow = mix(vec3(0.25, 0.16, 0.5) * (0.4 + 1.4 * uDark), vec3(1.0, 0.7, 0.16) * (1.3 + 2.4 * uDark), vState.y);
    if (what == 8.0) glow = vec3(1.0, 0.8, 0.52) * (0.12 + 1.3 * uDark);
    if (what == 9.0) {
      vec2 p = vec2((vMetres.y - 0.27) / 0.5, (abs(vMetres.x - 0.5) - 0.17) / 0.16);
      if (vMetres.x < 0.5) p.x = 1.0 - p.x;
      if (p.x > 0.0 && p.x < 1.0 && p.y > 0.0 && p.y < 1.0) { vec4 mark = texture2D(uSigns, vec2(p.x * 0.5, 0.875 + p.y * 0.125)); float word = mark.r * (1.0 - smoothstep(0.7, 0.95, mark.g)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.08, 0.6), word); glow = mix(glow, vec3(0.5, 0.3, 1.0) * (0.15 + 1.8 * uDark), word); }
      glow += diffuseColor.rgb * vec3(0.4, 0.35, 0.7) * 0.22 * uDark;
    }
  `,

  person: /* glsl */ `
    glow = diffuseColor.rgb * (vec3(0.75, 0.6, 0.62) * 0.4 * uDark + vState.y * vec3(1.0, 0.86, 0.66) * 0.55);
  `,

  tree: /* glsl */ `
    if (vExtra.y > 0.5) { diffuseColor.rgb *= 0.62 + 0.7 * soft(vCity.xz + vCity.y, 0.0012); open = 0.5 + 0.5 * clamp(vFace.y * 0.5 + 0.7, 0.0, 1.0); }
    glow = diffuseColor.rgb * vec3(0.7, 0.55, 0.6) * 0.5 * uDark;
  `,

  signs: /* glsl */ `
    float what = floor(vExtra.y + 0.5);
    float n = vExtra.z;
    vec3 tone = diffuseColor.rgb;
    diffuseColor.rgb = vec3(0.012);
    float power = mix(0.75, 3.4, uDark);
    if (what < 0.5) {
      vec4 m = texture2D(uSigns, vMetres);
      // A tube now and then that has trouble starting.
      float flick = step(0.985, hash1(vec2(n, floor(uTime * 11.0)))) * step(0.72, hash1(vec2(n, 4.0)));
      glow = (tone * m.r + vec3(0.9) * m.g + tone * m.b * 0.35) * power * (1.0 - 0.75 * flick);
    } else {
      vec2 p = vMetres;
      vec3 c;
      if (what < 1.5) { float wave = sin(p.x * 6.0 + uTime * 0.6 + 2.0 * sin(p.y * 4.0 - uTime * 0.4)); c = mix(vec3(0.1, 0.16, 0.7), vec3(0.95, 0.3, 0.75), smoothstep(-0.7, 0.9, wave + p.y * 0.8 - 0.4)); vec2 s1 = p - vec2(0.5 + 0.12 * sin(uTime * 0.3), 0.62); c = mix(c, vec3(1.0, 0.85, 0.5), smoothstep(0.17, 0.155, length(s1 * vec2(1.0, 1.4)))); }
      else if (what < 2.5) { float k = floor(p.y * 7.0 + uTime * 0.5); float x = fract(p.x * 1.0 + hash1(vec2(k, 2.0)) + uTime * (0.05 + 0.1 * hash1(vec2(k, 5.0)))); c = 0.5 + 0.5 * cos(6.28318 * (vec3(0.0, 0.33, 0.6) + hash1(vec2(k, 1.0)) + 0.12)); c *= step(x, 0.3 + 0.6 * hash1(vec2(k, 9.0))) * (0.55 + 0.45 * step(0.1, fract(p.y * 7.0 + uTime * 0.5))); }
      else { vec2 q = p - 0.5; float r = length(q); float s2 = sin(atan(q.y, q.x) * 6.0 + uTime * 0.7 - r * 14.0); c = mix(vec3(0.04, 0.3, 0.28), vec3(0.5, 1.0, 0.62), smoothstep(0.0, 0.25, s2) * smoothstep(0.5, 0.1, r)); c = mix(c, vec3(1.0), smoothstep(0.09, 0.07, r)); }
      vec2 led = abs(fract(p * vec2(90.0, 120.0)) - 0.5);
      float fine = 1.0 - smoothstep(0.3, 0.8, max(fwidth(p.x) * 90.0, fwidth(p.y) * 120.0));
      glow = c * power * 0.75 * mix(1.0, 1.35 * smoothstep(0.5, 0.3, max(led.x, led.y)), fine);
    }
  `,

  inside: /* glsl */ `
    if (abs(vExtra.x - uOpened.x) < 0.5 && vCity.y > uOpened.y) discard;
    // It is lit by its own lamps, whatever falls on the tower.
    vec3 lamps = mix(vec3(0.62, 0.6, 0.62), vec3(0.95, 0.8, 0.64), uDark);
    float level = fract((vCity.y - ${f(CITY.ground)}) / ${f(FLOOR)});
    glow = diffuseColor.rgb * (lamps * mix(1.0, 1.6, uDark) * (0.2 + 0.2 * smoothstep(0.0, 0.9, level)) * (0.75 + 0.35 * abs(vFace.z) + 0.25 * vFace.y) + vExtra.y * mix(1.1, 2.0, uDark));
    diffuseColor.rgb *= 0.45;
  `,
};

/** What is left of a tower's glass once it is opened: a sheen, and its frames as thin lines. */
export const SHEEN = {
  vertex: /* glsl */ `
    uniform mat4 uToCity; attribute vec4 extra; varying vec3 vCity; varying vec3 vFace; varying vec4 vExtra; varying vec2 vMetres;
    void main() {
      mat4 to = uToCity * modelMatrix;
      vCity = (to * vec4(position, 1.0)).xyz;
      vFace = normalize(mat3(to) * normal);
      vExtra = extra;
      vMetres = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragment: /* glsl */ `
    ${CITY_GLSL}
    varying vec3 vCity; varying vec3 vFace; varying vec4 vExtra; varying vec2 vMetres;
    void main() {
      if (vCity.y > uOpened.y) discard;
      ${GLASS}
      float m = pow(1.0 - facing, 3.0) * 0.8 + 0.07;
      float thin = frames * 0.3;
      vec3 c = mix(around(reflect(look, lean)), vec3(0.8, 0.82, 0.9) * (0.35 + 0.45 * (1.0 - uDark)), thin / (thin + m));
      gl_FragColor = vec4(c, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      float cover = clamp(m + thin, 0.0, 1.0) * (1.0 - fogTo(vCity));
      gl_FragColor = vec4(gl_FragColor.rgb * cover, cover);
    }`,
};

export { ROOMS, f };
