/**
 * The ground of Bangerdome's four arenas: scrap and rust, a car park's
 * concrete over its street, a town's cobbles, an island of sand and black
 * rock; and the lava that rises round it. Painted on the graphics chip by
 * TestoRace's `Earth`, tyres' marks and lamps' spots and all. A page hands
 * its Three.js in; places are the dome's own metres.
 */
import { pictureTexture } from './quar-shared.js?v=66e4bd7ac0';
import { Earth, FONT } from './quar-testorace-arena.js?v=a1a6c7a5b3';
import { CELL, RING, outside } from './quar-bangerdome-arenas.js?v=5a186b8e65';

/** The arenas' order in the shader, and what the vehicles see below them. */
const SKIN = { heap: 0, deck: 1, town: 2, volcano: 3 };
const SEEN = { heap: [0.4, 0.27, 0.19], deck: [0.45, 0.46, 0.5], town: [0.55, 0.47, 0.4], volcano: [0.5, 0.34, 0.22] };

const PAINT = /* glsl */ `
  uniform sampler2D grid;      // how high (in tenths of a metre), how loose, how steep
  uniform sampler2D decals;    // what is painted on it
  uniform vec2 many;
  uniform vec4 field;
  uniform vec3 walls;
  uniform float skin;
  varying vec2 at;
  float speck(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  // Rolling hills with no grid to be seen in them: slopes at each corner, each finer layer turned against the last.
  vec2 leans(vec2 p) { float a = speck(p) * 6.2832; return vec2(cos(a), sin(a)); }
  float rolling(vec2 p) {
    vec2 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    return 1.6 * mix(mix(dot(leans(i), f), dot(leans(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0)), u.x), mix(dot(leans(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0)), dot(leans(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0)), u.x), u.y);
  }
  float heaped(vec2 p) {
    const mat2 turn = mat2(0.8, 0.6, -0.6, 0.8);
    float sum = 0.62 * rolling(p);
    p = turn * p * 2.03 + 7.1; sum += 0.34 * rolling(p);
    p = turn * p * 2.01 + 3.7; sum += 0.2 * rolling(p);
    p = turn * p * 2.02 + 1.3; return sum + 0.12 * rolling(p);
  }
  // Stones laid in rows, each second row moved by half: how far from a stone's edge, and which stone.
  vec3 laid(vec2 p, vec2 size) {
    p /= size;
    float row = floor(p.y);
    p.x += 0.5 * mod(row, 2.0);
    vec2 f = fract(p) - 0.5;
    vec2 edge = (0.5 - abs(f)) * size;
    return vec3(min(edge.x, edge.y), floor(p.x), row);
  }
  void main() {
    vec2 p = field.xy + at * field.zw;
    vec4 here = texture2D(grid, (at * (many - 1.0) + 0.5) / many);
    float high = here.r * 0.1, loose = here.g, steep = here.b;
    vec2 q = p + 20.0;
    float big = heaped(q * 14.0), fine = heaped(q * 105.0), grit = rolling(q * 420.0);
    vec3 c;
    float special = 0.0;
    float wear = 0.5;
    if (skin < 0.5) {
      // Scrap: trodden grey earth, rust where it is loose, oil, chips of old paint.
      c = mix(vec3(0.45, 0.375, 0.33), vec3(0.62, 0.36, 0.2), clamp(loose * (0.75 + 0.5 * big) + 0.15 * big, 0.0, 1.0));
      c = mix(c, vec3(0.2, 0.14, 0.13), 0.42 * smoothstep(0.0, 0.7, fine) + 0.25 * smoothstep(0.1, 0.8, big));
      c = mix(c, vec3(0.8, 0.6, 0.42), 0.3 * smoothstep(0.1, 0.8, -fine));
      for (int k = 0; k < 2; k += 1) {
        vec2 s = q * (k == 0 ? 210.0 : 120.0), cell = floor(s), f = fract(s) - 0.5;
        float r = speck(cell + float(k) * 7.0), a = r * 40.0;
        f = mat2(cos(a), sin(a), -sin(a), cos(a)) * f;
        float chip = step(k == 0 ? 0.86 : 0.93, speck(cell + 5.5)) * (1.0 - smoothstep(0.24, 0.3, max(abs(f.x) * 1.5, abs(f.y) * (1.6 + 2.0 * r))));
        vec3 bright = r < 0.4 ? vec3(0.68, 0.7, 0.74) : r < 0.55 ? vec3(0.85, 0.3, 0.2) : r < 0.68 ? vec3(0.25, 0.5, 0.72) : r < 0.8 ? vec3(0.9, 0.7, 0.25) : vec3(0.3, 0.25, 0.24);
        c = mix(c, bright * (0.8 + 0.4 * f.x), chip * 0.85);
      }
      special = smoothstep(0.42, 0.6, heaped(q * 9.0 + 5.0) + 0.12 * fine) * (1.0 - smoothstep(0.1, 0.25, steep));
      c = mix(c, vec3(0.05, 0.042, 0.055), 0.85 * special);
      wear = 0.75;
    } else if (skin < 1.5) {
      if (high < 0.004) {
        // The street.
        c = vec3(0.2, 0.205, 0.23) * (1.0 + 0.16 * fine + 0.1 * grit) + 0.02 * big;
        wear = 0.3;
      } else {
        c = vec3(0.6, 0.6, 0.615) * (1.0 + 0.07 * big + 0.06 * fine + 0.03 * grit);
        // Slabs, stains where cars stand, cracks.
        vec2 slab = abs(fract(p / 0.0655 + 0.5) - 0.5) * 0.0655;
        c *= 1.0 - 0.28 * (1.0 - smoothstep(0.0003, 0.0009, min(slab.x, slab.y)));
        c *= 1.0 - 0.3 * smoothstep(0.3, 0.75, heaped(q * 23.0 + 2.0));
        float crack = abs(heaped(q * 11.0 + 9.0));
        c *= 1.0 - 0.35 * (1.0 - smoothstep(0.002, 0.009, crack)) * smoothstep(0.1, 0.4, big);
        special = 0.55 * smoothstep(0.5, 0.62, heaped(q * 16.0 + 31.0)) * (1.0 - smoothstep(0.02, 0.1, steep));
        c = mix(c, vec3(0.16, 0.16, 0.19), 0.7 * special);
        wear = 0.45;
      }
    } else if (skin < 2.5) {
      vec2 w0 = abs(p) - walls.xy + walls.z;
      float out0 = length(max(w0, 0.0)) + min(max(w0.x, w0.y), 0.0) - walls.z;
      float far = length(p);
      vec3 stone;
      vec3 tint;
      if (out0 > -0.049) { stone = laid(p, vec2(0.021, 0.0165)); tint = vec3(0.74, 0.7, 0.64); }
      else if (far < 0.118) {
        // In rings about the fountain.
        float ring = floor(far / 0.0084), many1 = floor(6.2832 * (ring + 0.5) * 0.0084 / 0.0092);
        float turn = (atan(p.y, p.x) / 6.2832 + 0.5) * many1 + 0.5 * mod(ring, 2.0);
        vec2 f = vec2(fract(turn) - 0.5, fract(far / 0.0084) - 0.5);
        stone = vec3(min((0.5 - abs(f.x)) * 0.0092, (0.5 - abs(f.y)) * 0.0084), floor(turn), ring + 60.0);
        tint = mod(ring, 5.0) < 1.0 ? vec3(0.42, 0.4, 0.45) : vec3(0.66, 0.52, 0.45);
      } else { stone = laid(p + 0.0006 * vec2(rolling(q * 60.0), rolling(q * 60.0 + 9.0)), vec2(0.0098, 0.0078)); tint = vec3(0.59, 0.53, 0.5); }
      float own = speck(stone.yz + 3.7);
      c = tint * (0.83 + 0.3 * own) * (1.0 + 0.06 * fine + 0.05 * grit);
      c = mix(c, tint * vec3(1.12, 0.98, 0.86), step(0.86, own) * 0.7);
      // Rounded stones: light from one side, dark in the joints.
      float joint = 1.0 - smoothstep(0.0001, 0.0011, stone.x + 0.0002 * fine);
      c = mix(c, vec3(0.2, 0.175, 0.17), 0.72 * joint);
      c *= 1.0 - 0.14 * smoothstep(0.1, 0.8, big);
      if (out0 > -0.052 && out0 < -0.047) c = vec3(0.8, 0.78, 0.74) * (1.0 + 0.1 * fine);
      wear = 0.35;
    } else {
      // The island: wet sand, sand, grass, then rock the darker the higher, with fire in its cracks.
      vec3 sand = mix(vec3(0.93, 0.79, 0.53), vec3(0.85, 0.68, 0.42), 0.5 + 0.5 * fine);
      sand *= 1.0 + 0.08 * grit;
      vec3 grass = mix(vec3(0.33, 0.47, 0.2), vec3(0.5, 0.6, 0.26), 0.5 + 0.5 * heaped(q * 160.0)) * (0.9 + 0.2 * rolling(q * 300.0));
      vec3 rock = mix(vec3(0.32, 0.26, 0.26), vec3(0.17, 0.135, 0.15), smoothstep(-0.4, 0.5, heaped(q * 38.0)));
      rock *= 1.0 + 0.22 * fine;
      float r = length(vec2(p.x, p.y * 1.12));
      float up = high + 0.0035 * big + 0.0016 * fine;
      c = mix(sand, grass, smoothstep(0.0125, 0.0165, up));
      c = mix(c, mix(vec3(0.5, 0.38, 0.27), rock, 0.35), smoothstep(0.0295, 0.0335, up));
      c = mix(c, rock, clamp(smoothstep(0.036, 0.046, up) + 0.8 * smoothstep(0.35, 0.9, steep) + smoothstep(0.135, 0.105, r + 0.012 * big), 0.0, 1.0));
      c = mix(c, vec3(0.075, 0.06, 0.07), smoothstep(0.07, 0.04, r + 0.006 * fine));
      c = mix(c * vec3(0.6, 0.52, 0.48), c, smoothstep(0.0, 0.006, high));
      float seam = min(abs(heaped(q * 13.0 + 4.0)), abs(heaped(q * 21.0 + 17.0)) * 1.3);
      float hot = smoothstep(0.17, 0.05, r + 0.03 * big);
      special = hot * (1.0 - smoothstep(0.004, 0.03, seam));
      c = mix(c, vec3(0.05, 0.03, 0.03), hot * 0.7 * (1.0 - smoothstep(0.03, 0.09, seam)));
      wear = 0.8;
    }
    // What is painted on it, worn.
    vec4 drawn = texture2D(decals, at);
    c = mix(c, drawn.rgb / max(drawn.a, 0.001), drawn.a * (1.0 - wear * smoothstep(-0.1, 0.65, fine + 0.35 * grit)));
    // Darker at the foot of the wall.
    vec2 w = abs(p) - walls.xy + walls.z;
    float wall = length(max(w, 0.0)) + min(max(w.x, w.y), 0.0) - walls.z;
    c *= mix(1.0, 0.45, smoothstep(-0.024, 0.002, wall));
    gl_FragColor = vec4(c * (1.0 + 0.04 * grit), special);
  }
`;

// ------------------------------------------------------------------ what is painted on the ground

/** How fine the paint on it is drawn, along its longer side. */
const DRAWN = 1600;

/** `place(x, z)` in the picture's points, `k` points to a metre. */
const PAINTED = {
  heap(g, k, ground) {
    // Plates of steel on the ramps, and where the crane sets down.
    for (const s of [-1, 1]) {
      const [x, z, w, h] = [s > 0 ? 0.05 : -0.146, -0.003, 0.096, 0.066];
      g.fillStyle = '#767c86';
      g.fillRect(x, z, w, h);
      g.strokeStyle = '#4c515b';
      g.lineWidth = 0.0009;
      for (let i = 0; i <= 3; i += 1) { g.beginPath(); g.moveTo(x + (i * w) / 3, z); g.lineTo(x + (i * w) / 3, z + h); g.stroke(); }
      g.fillStyle = '#979eab';
      for (let i = 0; i < 24; i += 1) for (let j = 0; j < 16; j += 1) { g.save(); g.translate(x + 0.002 + i * 0.00403, z + 0.0022 + j * 0.0041); g.rotate((i + j) % 2 ? 0.785 : -0.785); g.fillRect(-0.0013, -0.0003, 0.0026, 0.0006); g.restore(); }
      hazard(g, s > 0 ? x : x + w - 0.0075, z, 0.0075, h);
    }
    for (const [x, z] of ground.arena.crane.reach) {
      g.strokeStyle = '#ffc32b';
      g.lineWidth = 0.0032;
      g.beginPath(); g.arc(x, z, 0.03, 0, 7); g.stroke();
      g.lineWidth = 0.0024;
      g.beginPath(); g.moveTo(x - 0.012, z - 0.012); g.lineTo(x + 0.012, z + 0.012); g.moveTo(x + 0.012, z - 0.012); g.lineTo(x - 0.012, z + 0.012); g.stroke();
    }
    void k;
  },
  deck(g) {
    const line = (x1, z1, x2, z2, w = 0.0016) => { g.lineWidth = w; g.beginPath(); g.moveTo(x1, z1); g.lineTo(x2, z2); g.stroke(); };
    // The street round it: a line down its middle, crossings.
    g.setLineDash([0.018, 0.012]);
    g.strokeStyle = '#f4d35a';
    g.lineWidth = 0.0018;
    g.beginPath(); g.roundRect(-0.435, -0.335, 0.87, 0.67, 0.215); g.stroke();
    g.setLineDash([]);
    g.fillStyle = '#eceef2';
    for (const x of [-0.06, 0.2]) for (let i = 0; i < 6; i += 1) g.fillRect(x + i * 0.007, 0.306, 0.004, 0.058);
    // Bays along the edges, a wheel's path between.
    g.strokeStyle = '#f2f4f8';
    for (let i = 0; i <= 7; i += 1) line(0.0 + i * 0.05, -0.298, 0.0 + i * 0.05, -0.226);
    for (let i = 0; i <= 2; i += 1) line(-0.396, -0.09 + i * 0.05, -0.325, -0.09 + i * 0.05);
    for (let i = 0; i <= 9; i += 1) line(-0.25 + i * 0.055, 0.298, -0.25 + i * 0.055, 0.236);
    // Which way to go: arrows on the ramps, and before them.
    const arrow = (x, z, turn, size, colour = '#f2f4f8') => {
      g.save(); g.translate(x, z); g.rotate(turn); g.scale(size, size); g.fillStyle = colour;
      g.beginPath(); g.moveTo(1, 0); g.lineTo(0.2, 0.62); g.lineTo(0.2, 0.22); g.lineTo(-1, 0.22); g.lineTo(-1, -0.22); g.lineTo(0.2, -0.22); g.lineTo(0.2, -0.62); g.closePath(); g.fill(); g.restore();
    };
    arrow(-0.34, 0.165, -Math.PI / 2, 0.019, '#ffd24a'); arrow(-0.34, 0.12, -Math.PI / 2, 0.019, '#ffd24a');
    arrow(-0.135, -0.24, 0, 0.019, '#ffd24a');
    arrow(0.3375, 0.1, Math.PI / 2, 0.019, '#ffd24a'); arrow(0.3375, 0.17, Math.PI / 2, 0.019, '#ffd24a');
    arrow(0.09, 0.2, Math.PI, 0.016); arrow(-0.13, 0.2, Math.PI, 0.016); arrow(0.12, -0.12, 0, 0.016); arrow(-0.27, -0.12, -Math.PI / 2, 0.016);
    // The levels' numbers.
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const [n, x, z, colour] of [['1', -0.02, 0.17, '#35b8e8'], ['2', -0.21, 0.02, '#46b85a'], ['3', 0.24, -0.1, '#f0632c']]) {
      g.fillStyle = colour; g.beginPath(); g.roundRect(x - 0.032, z - 0.026, 0.064, 0.052, 0.008); g.fill();
      words(g, n, x, z + 0.002, 0.046, '#ffffff');
    }
    hazard(g, -0.07, 0.085, 0.36, 0.005);
    hazard(g, -0.295, 0.0855, 0.16, 0.0045);
    for (const [x, z, w, h] of [[-0.395, -0.2985, 0.79, 0.0035], [-0.395, 0.295, 0.79, 0.0035], [-0.3985, -0.295, 0.0035, 0.59], [0.395, -0.295, 0.0035, 0.59]]) { g.fillStyle = '#ffc32b'; g.fillRect(x, z, w, h); }
  },
  town(g) {
    // Crossings from the pavement to the middle, and a drain or two.
    g.fillStyle = '#f3ede0';
    for (let i = 0; i < 7; i += 1) for (const s of [-1, 1]) g.fillRect(s * 0.16 - 0.03, -0.026 + i * 0.0078, 0.06, 0.0044);
    g.strokeStyle = '#efe6d4';
    g.lineWidth = 0.002;
    g.beginPath(); g.arc(0, 0, 0.12, 0, 7); g.stroke();
    for (const [x, z] of [[0.1, 0.24], [-0.05, -0.2], [0.29, 0.02]]) { g.fillStyle = '#3a3634'; g.beginPath(); g.arc(x, z, 0.0075, 0, 7); g.fill(); g.strokeStyle = '#8b837b'; g.lineWidth = 0.0009; for (let i = -2; i <= 2; i += 1) { g.beginPath(); g.moveTo(x - 0.005, z + i * 0.0022); g.lineTo(x + 0.005, z + i * 0.0022); g.stroke(); } }
  },
  volcano(g) {
    // Someone has driven here before: a track of planks, and a mark for the treasure.
    g.strokeStyle = '#c23a2a';
    g.lineWidth = 0.0035;
    g.beginPath(); g.moveTo(0.225, 0.155); g.lineTo(0.245, 0.175); g.moveTo(0.245, 0.155); g.lineTo(0.225, 0.175); g.stroke();
    g.setLineDash([0.006, 0.005]);
    g.lineWidth = 0.0018;
    g.beginPath(); g.moveTo(0.06, 0.215); g.bezierCurveTo(0.12, 0.24, 0.16, 0.18, 0.222, 0.166); g.stroke();
    g.setLineDash([]);
  },
};

function hazard(g, x, z, w, h) {
  g.save();
  g.beginPath(); g.rect(x, z, w, h); g.clip();
  g.fillStyle = '#ffc32b';
  g.fillRect(x, z, w, h);
  g.fillStyle = '#1a1820';
  const step = 0.0105;
  for (let i = -Math.ceil(h / step) - 1; i < (w + h) / step + 1; i += 1) { const a = x + i * step; g.beginPath(); g.moveTo(a, z + h); g.lineTo(a + step / 2, z + h); g.lineTo(a + step / 2 + h, z); g.lineTo(a + h, z); g.closePath(); g.fill(); }
  g.restore();
}
/** Words in metres (a canvas does not set type that small by itself). */
function words(g, text, x, z, size, colour) {
  g.save();
  g.translate(x, z);
  g.scale(size / 100, size / 100);
  g.font = `800 100px ${FONT}`;
  g.fillStyle = colour;
  g.fillText(text, 0, 0);
  g.restore();
}

// ------------------------------------------------------------------ the car park's levels

/**
 * The car park as faces: its decks and ramps from above, and every upright
 * side between two of them or down to the street. `{ tops: [{ corners,
 * normal }], sides: [{ a, b, low, high, street }] }`, `a` and `b` `[x, z]`,
 * `low` and `high` heights at each, seen from their lower side with `a` on
 * the left.
 */
export function levels({ decks, ramps }) {
  const list = (axis) => [...new Set([-1, 1, ...decks.flatMap(({ at, half }) => [at[axis] - half[axis], at[axis] + half[axis]]), ...ramps.flatMap(([a, from, to, p, q]) => ((a === 'x') === (axis === 0) ? [from, to] : [p, q]))].map((v) => Math.round(v * 1e5) / 1e5))].sort((a, b) => a - b);
  const [xs, zs] = [list(0), list(1)];
  const over = (x, z) => {
    for (const [axis, from, to, a, b, ya, yb] of ramps) {
      const [along, across] = axis === 'x' ? [x, z] : [z, x];
      if (across > a && across < b && (along - from) * (along - to) < 0) return { at: (u, v) => ya + ((yb - ya) * ((axis === 'x' ? u : v) - from)) / (to - from), slope: axis === 'x' ? [(yb - ya) / (to - from), 0] : [0, (yb - ya) / (to - from)] };
    }
    const high = decks.reduce((y, { at, half, high: h }) => (Math.abs(x - at[0]) < half[0] && Math.abs(z - at[1]) < half[1] ? Math.max(y, h) : y), 0);
    return { at: () => high, slope: [0, 0], street: high === 0 };
  };
  const cell = xs.slice(1).map((x, i) => zs.slice(1).map((z, j) => over((x + xs[i]) / 2, (z + zs[j]) / 2)));
  const tops = [], sides = [];
  for (let i = 0; i < xs.length - 1; i += 1) for (let j = 0; j < zs.length - 1; j += 1) {
    const one = cell[i][j], [x0, x1, z0, z1] = [xs[i], xs[i + 1], zs[j], zs[j + 1]];
    if (!one.street) {
      const l = Math.hypot(one.slope[0], 1, one.slope[1]);
      tops.push({ corners: [[x0, z0], [x0, z1], [x1, z1], [x1, z0]].map(([x, z]) => [x, one.at(x, z), z]), normal: [-one.slope[0] / l, 1 / l, -one.slope[1] / l] });
    }
    for (const [other, p, q] of [[cell[i + 1]?.[j], [x1, z0], [x1, z1]], [cell[i]?.[j + 1], [x1, z1], [x0, z1]]]) {
      if (!other) continue;
      const [ha, hb] = [[one.at(...p), one.at(...q)], [other.at(...p), other.at(...q)]];
      const by = ha[0] + ha[1] - hb[0] - hb[1];
      if (Math.abs(by) < 2e-4) continue;
      // Seen from the lower side: for `one` higher, from `other`.
      sides.push(by > 0 ? { a: q, b: p, low: [hb[1], hb[0]], high: [ha[1], ha[0]], street: Boolean(other.street) } : { a: p, b: q, low: ha, high: hb, street: Boolean(one.street) });
    }
  }
  return { tops, sides };
}

// ------------------------------------------------------------------ the floor

export class Floor extends Earth {
  constructor(THREE, { lite = false } = {}) {
    super(THREE, { lite, field: RING, glsl: PAINT, more: { decals: { value: null }, skin: { value: 0 } } });
    Object.assign(this.uniforms, { glows: { value: 0 }, lavaAt: { value: 0 }, beat: { value: 0 } });
    // Its last number says how wet it is, or on the island how hot.
    const before = this.material.onBeforeCompile;
    this.material.onBeforeCompile = (shader, renderer) => {
      before(shader, renderer);
      shader.fragmentShader = shader.fragmentShader
        .replace('uniform float snowy;', 'uniform float snowy;\nuniform float glows;\nuniform float lavaAt;\nuniform float beat;')
        .replace('float wet = earth.a;', 'float wet = earth.a * (1.0 - glows);')
        .replace('#include <opaque_fragment>', /* glsl */ `
          if (glows > 0.0) {
            float shore = exp(-max(0.0, vEarth.y - lavaAt) / 0.0055);
            outgoingLight += glows * (diffuseColor.rgb * vec3(2.6, 0.62, 0.1) * shore * (0.85 + 0.15 * beat) + earth.a * vec3(2.4, 0.42, 0.035) * (0.65 + 0.35 * sin(beat * 2.0 + vEarth.x * 40.0 + vEarth.z * 31.0)));
          }
          #include <opaque_fragment>`);
    };
    this.material.customProgramCacheKey = () => "Bangerdome's floor";
    this.sheets = {};
  }

  /** The paint on an arena's ground, drawn once. */
  drawn(ground) {
    const { THREE } = this;
    if (this.sheets[ground.id]) return this.sheets[ground.id];
    const [wide, deep] = [(ground.wide - 1) * CELL, (ground.deep - 1) * CELL];
    const canvas = document.createElement('canvas');
    const k = (this.lite ? DRAWN / 2 : DRAWN) / wide;
    canvas.width = Math.round(wide * k);
    canvas.height = Math.round(deep * k);
    const g = canvas.getContext('2d');
    g.setTransform(k, 0, 0, k, -ground.x0 * k, -ground.z0 * k);
    PAINTED[ground.id](g, k, ground);
    const picture = pictureTexture(THREE, canvas);
    // Its top is the back of the arena. Colours as the eye sees them, as the shader has them.
    picture.flipY = false;
    picture.premultiplyAlpha = true;
    return (this.sheets[ground.id] = picture);
  }

  lay(ground, every = 1) {
    const { THREE } = this;
    const { wide, deep } = ground;
    const u = this.brush.uniforms, half = THREE.DataUtils.toHalfFloat;
    const cells = new Uint16Array(wide * deep * 4);
    const height = (i, j) => ground.height[Math.min(deep - 1, Math.max(0, j)) * wide + Math.min(wide - 1, Math.max(0, i))];
    for (let j = 0; j < deep; j += 1) for (let i = 0; i < wide; i += 1) {
      const k = (j * wide + i) * 4;
      cells[k] = half(height(i, j) * 10);
      cells[k + 1] = ground.kind[j * wide + i] === 1 ? 15360 : 0;
      cells[k + 2] = half(Math.min(2, Math.hypot(height(i + 1, j) - height(i - 1, j), height(i, j + 1) - height(i, j - 1)) / (2 * CELL)));
    }
    u.grid.value?.dispose();
    u.grid.value = Object.assign(new THREE.DataTexture(cells, wide, deep, THREE.RGBAFormat, THREE.HalfFloatType), { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, needsUpdate: true });
    u.many.value.set(wide, deep);
    u.field.value.set(ground.x0, ground.z0, (wide - 1) * CELL, (deep - 1) * CELL);
    u.skin.value = SKIN[ground.id];
    u.decals.value = this.drawn(ground);
    this.uniforms.glows.value = ground.id === 'volcano' ? 1 : 0;
    this.seen = SEEN[ground.id];
    this.stale = true;
    if (ground.arena.decks) this.storeys(ground);
    else this.raise(ground, every, (x, z) => outside(x, z).by < 0.006);
  }

  /** The car park: its street, its decks and ramps, flat as they are. */
  storeys(ground) {
    const { THREE } = this;
    const position = [], normal = [], uv = [], index = [];
    const point = (x, y, z, n) => { position.push(x, y, z); normal.push(...n); uv.push((x - ground.x0) / ((ground.wide - 1) * CELL), (z - ground.z0) / ((ground.deep - 1) * CELL)); };
    // The street, as far as the wall.
    const n = 72;
    point(0, 0, 0, [0, 1, 0]);
    for (let k = 0; k <= n; k += 1) {
      const t = (k / n) * Math.PI * 2, d = [Math.cos(t), Math.sin(t)];
      let [low, high] = [0, 0.8];
      for (let i = 0; i < 18; i += 1) { const m = (low + high) / 2; if (outside(d[0] * m, d[1] * m).by < 0.004) low = m; else high = m; }
      point(d[0] * low, 0, d[1] * low, [0, 1, 0]);
      if (k) index.push(0, k + 1, k);
    }
    for (const { corners, normal: up } of levels(ground.arena).tops) {
      const first = position.length / 3;
      for (const [x, y, z] of corners) point(x, y, z, up);
      index.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
    const geometry = new THREE.BufferGeometry();
    for (const [name, list, size] of [['position', position, 3], ['normal', normal, 3], ['uv', uv, 2]]) geometry.setAttribute(name, new THREE.Float32BufferAttribute(list, size));
    geometry.setIndex(index);
    while (this.meshes.length > 1) { const mesh = this.meshes.pop(); mesh.geometry.dispose(); this.group.remove(mesh); }
    if (this.meshes[0]) { this.meshes[0].geometry.dispose(); this.meshes[0].geometry = geometry; return; }
    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.receiveShadow = true;
    this.meshes.push(mesh);
    this.group.add(mesh);
  }

  dispose() {
    super.dispose();
    for (const one of Object.values(this.sheets)) one.dispose();
  }
}

// ------------------------------------------------------------------ the lava

/** The lava round the island and in the mountain: a crust that drifts and breaks, white-hot along the shore. `floor` whose grid says where the shore is. */
export class Lava {
  constructor(THREE, floor) {
    const position = [], index = [];
    const disc = (n, at) => {
      const first = position.length / 3;
      position.push(...at(0, 0));
      for (let k = 0; k <= n; k += 1) { position.push(...at((k / n) * Math.PI * 2, 1)); if (k) index.push(first, first + k + 1, first + k); }
    };
    disc(80, (t, r) => {
      const d = [Math.cos(t), Math.sin(t)];
      let [low, high] = [0, 0.8];
      for (let i = 0; i < 18; i += 1) { const m = (low + high) / 2; if (outside(d[0] * m, d[1] * m).by < 0.003) low = m; else high = m; }
      return [d[0] * low * r, 0, d[1] * low * r];
    });
    // In the crater, as high as `CRATER` whatever the rest does.
    disc(24, (t, r) => [Math.cos(t) * 0.034 * r, 1, Math.sin(t) * 0.031 * r]);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setIndex(index);
    this.uniforms = { time: { value: 0 }, level: { value: 0 }, grid: floor.brush.uniforms.grid, field: floor.brush.uniforms.field, many: floor.brush.uniforms.many, bright: { value: 1 } };
    this.mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      uniforms: this.uniforms, toneMapped: false,
      vertexShader: /* glsl */ `
        uniform float level; varying vec3 where;
        void main() { vec3 p = position; bool inside = p.y > 0.5; p.y = inside ? ${CRATER.toFixed(4)} : level; where = vec3(p.x, inside ? 1.0 : 0.0, p.z); gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float time; uniform float level; uniform sampler2D grid; uniform vec4 field; uniform vec2 many; uniform float bright;
        varying vec3 where;
        float speck(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float rolling(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(speck(i), speck(i + vec2(1.0, 0.0)), f.x), mix(speck(i + vec2(0.0, 1.0)), speck(i + vec2(1.0, 1.0)), f.x), f.y); }
        float heaped(vec2 p) { return 0.55 * rolling(p) + 0.3 * rolling(p * 2.03 + 7.1) + 0.15 * rolling(p * 4.1 + 3.7); }
        void main() {
          vec2 p = where.xz * 16.0 + 30.0;
          float t = time * 0.11;
          vec2 bend = vec2(heaped(p * 0.7 + vec2(t, -t * 0.6)), heaped(p * 0.7 + vec2(5.2 - t * 0.7, 1.3 + t)));
          float crust = heaped(p + 2.4 * bend + vec2(t * 0.8, t * 0.3));
          // Where the crust breaks it is bright.
          float seam = abs(crust - 0.5) * 2.0;
          float small = heaped(p * 3.4 + 2.0 * bend - t);
          float hot = 1.0 - smoothstep(0.02, 0.2, seam) ;
          hot = max(hot, 0.55 * (1.0 - smoothstep(0.02, 0.1, abs(small - 0.5) * 2.0)));
          float high = texture2D(grid, ((where.xz - field.xy) / field.zw * (many - 1.0) + 0.5) / many).r * 0.1;
          float shore = where.y > 0.5 ? 0.55 : 1.0 - smoothstep(0.0, 0.0065, level - high + 0.002 * (small - 0.5));
          hot = clamp(hot + shore * (0.75 + 0.25 * sin(time * 2.3 + where.x * 30.0)) + 0.16 * bend.x, 0.0, 1.0);
          vec3 c = mix(vec3(0.13, 0.03, 0.022), vec3(0.95, 0.17, 0.015), smoothstep(0.0, 0.55, hot));
          c = mix(c, vec3(1.5, 0.72, 0.14), smoothstep(0.45, 0.85, hot));
          c = mix(c, vec3(1.7, 1.35, 0.7), smoothstep(0.86, 1.0, hot));
          c *= 0.9 + 0.25 * small;
          gl_FragColor = vec4(c * bright, 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.name = 'lava';
  }

  update(dt, level) { this.uniforms.time.value = (this.uniforms.time.value + dt) % 3600; this.uniforms.level.value = level; }
  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
/** How high the lava stands in the mountain. */
export const CRATER = 0.0885;
