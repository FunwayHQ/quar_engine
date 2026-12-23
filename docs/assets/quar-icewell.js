/**
 * Icewell, drawn: a hole cut through a sheet of ice on the floor, and the
 * lake under it. The rules (the fish, the bites, the fight and the catch
 * log) are in `quar-icewell-game.js`; this draws what they work out, and
 * makes the sounds.
 *
 * The ice and what lies on it are in the room, drawn as anything else is.
 * The lake is drawn only where the hole's mouth has been drawn first, into
 * the stencil buffer (as the door to the sea draws its sea), and cut off at
 * the plane of that mouth (a clipping plane), so that nothing of it comes up
 * into the room. What passes through the mouth, the line and a fish lifted
 * out, is drawn twice: in the room above the plane, in the lake below it.
 *
 * The rod is held where the phone is: it stands at the bottom of the view,
 * and its line runs down into the hole wherever that is.
 *
 * Nothing is downloaded: the ice, the lake and its twelve kinds of fish are
 * made here from simple shapes, their textures drawn when the page opens.
 * Sizes are metres at the hole's real size; the page scales the root where
 * the world is not in metres. The root's origin is on the floor at the
 * hole's middle, y up; its front, +z, faces the person fishing.
 */

import {
  SPECIES, SPECIES_BY_ID, ICE_TOP, ICE_BOTTOM, WATER_Y, HOLE, bedAt, LIFT_S, LINE_PER_TURN, seeded,
} from './quar-icewell-game.js?v=6d1ed7b0db';
import { pictureTexture } from './quar-shared.js?v=bdd4c19e25';

export {
  SPECIES, SPECIES_BY_ID, DEPTHS, Fishing, CatchLog, LOG_KEY, REEL_TOP, REEL_HELD, LINE_PER_TURN, RED, SLACK,
  weightWords, lengthWords, weightOf, LIFT_S, HOLE,
} from './quar-icewell-game.js?v=6d1ed7b0db';

/** How far the sheet of ice reaches from the hole's middle, typically: about 1.1 m across. */
export const PATCH = 0.55;
/** How far off a hole of its real size is typically seen when it is placed: sizes it by distance where nothing else can. */
export const VIEW_DISTANCE = 1.6;
/** The hole's mouth, where the lake begins: the bottom of the rim's bevel. */
export const MOUTH_Y = ICE_TOP - 0.004;
/** The rod's length, in metres. */
export const ROD_LENGTH = 0.78;
/** What the mouth writes into the stencil buffer, and what the lake is tested against. */
const MOUTH = 1;

const COUNTS = {
  full: { chips: 150, weeds: 30, motes: 420, samples: 6, canvas: 1024, atlas: 1024 },
  lite: { chips: 70, weeds: 12, motes: 160, samples: 3, canvas: 512, atlas: 512 },
};

// ------------------------------------------------------------------ small helpers

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const mix = (a, b, t) => a + (b - a) * t;

/** A number from 0 to 1 that belongs to a point of a grid. */
function hash3(x, y, z) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1440670441)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth noise in three dimensions, from 0 to 1. */
function noise3(x, y, z) {
  const [xi, yi, zi] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const [xf, yf, zf] = [x - xi, y - yi, z - zi];
  const [u, v, w] = [xf * xf * (3 - 2 * xf), yf * yf * (3 - 2 * yf), zf * zf * (3 - 2 * zf)];
  const at = (a, b, c) => hash3(xi + a, yi + b, zi + c);
  return mix(
    mix(mix(at(0, 0, 0), at(1, 0, 0), u), mix(at(0, 1, 0), at(1, 1, 0), u), v),
    mix(mix(at(0, 0, 1), at(1, 0, 1), u), mix(at(0, 1, 1), at(1, 1, 1), u), v),
    w,
  );
}

/** Noise at three scales, from about 0 to 1. */
function fbm3(x, y, z) {
  return noise3(x, y, z) * 0.57 + noise3(x * 2.03, y * 2.03, z * 2.03) * 0.29 + noise3(x * 4.1, y * 4.1, z * 4.1) * 0.14;
}

/** How far the ice reaches from the hole's middle, the way of `angle` (radians, from +x towards -z). */
export function edgeRadius(angle) {
  return PATCH * (1 + 0.06 * Math.sin(3 * angle + 1) + 0.04 * Math.sin(5 * angle + 2.3) + 0.022 * Math.sin(9 * angle + 0.4));
}

/** Snow drifted against the ice's edge, and a few patches on it: 0 bare, 1 deep. */
function snowAt(x, z) {
  const r = Math.hypot(x, z);
  const angle = Math.atan2(-z, x);
  const edge = edgeRadius(angle);
  const drift = smoothstep(0.17, 0.0, edge - r) * (0.45 + 0.75 * fbm3(Math.cos(angle) * 2.2 + 4, Math.sin(angle) * 2.2, 1.7));
  const patches = smoothstep(0.63, 0.8, fbm3(x * 5 + 11, z * 5 - 3, 2.9)) * smoothstep(HOLE + 0.1, HOLE + 0.2, r);
  return clamp(Math.max(drift, patches), 0, 1);
}

/**
 * Smooth noise as a picture: four channels, each blurred twice each way
 * and wrapping round, so that it repeats without a seam.
 */
function noiseTexture(THREE, size = 128) {
  const random = seeded(7);
  const data = new Uint8Array(size * size * 4);
  const field = new Float32Array(size * size);
  const blurred = new Float32Array(size * size);
  for (let channel = 0; channel < 4; channel += 1) {
    for (let i = 0; i < field.length; i += 1) field[i] = random();
    for (let pass = 0; pass < 2; pass += 1) {
      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          let sum = 0;
          for (let k = -2; k <= 2; k += 1) sum += field[y * size + ((x + k + size) % size)];
          blurred[y * size + x] = sum / 5;
        }
      }
      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          let sum = 0;
          for (let k = -2; k <= 2; k += 1) sum += blurred[((y + k + size) % size) * size + x];
          field[y * size + x] = sum / 5;
        }
      }
    }
    let low = Infinity;
    let high = -Infinity;
    for (const value of field) {
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
    for (let i = 0; i < field.length; i += 1) data[i * 4 + channel] = Math.round(((field[i] - low) / (high - low)) * 255);
  }
  return repeating(THREE, new THREE.DataTexture(data, size, size, THREE.RGBAFormat));
}

/**
 * Light as a rippling surface throws it: a net of bright lines where cells
 * meet (the distance to the nearest point of a scattered set against the
 * distance to the next), repeating both ways.
 */
function causticsTexture(THREE, size = 256, cells = 7) {
  const random = seeded(3);
  const points = [];
  for (let j = 0; j < cells; j += 1) for (let i = 0; i < cells; i += 1) points.push([(i + 0.15 + 0.7 * random()) / cells, (j + 0.15 + 0.7 * random()) / cells]);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      const ci = Math.floor(u * cells);
      const cj = Math.floor(v * cells);
      let f1 = Infinity;
      let f2 = Infinity;
      for (let dj = -1; dj <= 1; dj += 1) {
        for (let di = -1; di <= 1; di += 1) {
          const [px, py] = points[((cj + dj + cells) % cells) * cells + ((ci + di + cells) % cells)];
          const d = Math.hypot(u - (px + Math.floor((ci + di) / cells)), v - (py + Math.floor((cj + dj) / cells))) * cells;
          if (d < f1) {
            f2 = f1;
            f1 = d;
          } else if (d < f2) {
            f2 = d;
          }
        }
      }
      const edge = f2 - f1;
      const value = Math.round(clamp(Math.exp(-edge * 9) * 0.85 + Math.exp(-edge * 30) * 0.4, 0, 1) * 255);
      const k = (y * size + x) * 4;
      data[k] = value;
      data[k + 1] = value;
      data[k + 2] = value;
      data[k + 3] = 255;
    }
  }
  return repeating(THREE, new THREE.DataTexture(data, size, size, THREE.RGBAFormat));
}

function repeating(THREE, texture) {
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

function canvasOf(width, height = width) {
  if (typeof OffscreenCanvas !== 'undefined' && typeof document === 'undefined') return new OffscreenCanvas(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

// ------------------------------------------------------------------ the ice's surface

/** Where a point of the ice lies on its pictures: they cover 1.3 m square about the hole. */
const ICE_SPAN = 1.3;

/**
 * The sheet of ice as three pictures: its colours (dark clear ice, frozen
 * bubbles and cracks in it, snow drifted at its edge, slush round the hole),
 * its finish (red: how glazed, green: how rough) and its bumps.
 */
function icePictures(THREE, size) {
  const colour = canvasOf(size);
  const finish = canvasOf(size);
  const bumps = canvasOf(size);
  const c = colour.getContext('2d');
  const f = finish.getContext('2d');
  const b = bumps.getContext('2d');
  const px = size / ICE_SPAN;
  const at = (x, z) => [(x / ICE_SPAN + 0.5) * size, (z / ICE_SPAN + 0.5) * size];
  const random = seeded(19);

  // Clear dark ice, deeper in places.
  c.fillStyle = '#102028';
  c.fillRect(0, 0, size, size);
  f.fillStyle = 'rgb(255, 34, 0)';
  f.fillRect(0, 0, size, size);
  b.fillStyle = '#808080';
  b.fillRect(0, 0, size, size);
  for (let i = 0; i < 46; i += 1) {
    const [x, y] = [random() * size, random() * size];
    const r = (0.06 + random() * 0.22) * px;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    const tone = random() < 0.5 ? '23, 52, 64' : '6, 14, 20';
    g.addColorStop(0, `rgba(${tone}, ${0.35 + random() * 0.3})`);
    g.addColorStop(1, `rgba(${tone}, 0)`);
    c.fillStyle = g;
    c.fillRect(x - r, y - r, 2 * r, 2 * r);
  }

  // Bubbles frozen in it, in strings and clusters.
  for (let k = 0; k < 70; k += 1) {
    let [x, y] = [random() * size, random() * size];
    const along = random() * Math.PI * 2;
    const count = 4 + Math.floor(random() * 14);
    for (let i = 0; i < count; i += 1) {
      x += Math.cos(along) * (0.004 + random() * 0.01) * px;
      y += Math.sin(along) * (0.004 + random() * 0.01) * px;
      const r = (0.0007 + random() * 0.0028) * px;
      c.fillStyle = `rgba(226, 242, 248, ${0.18 + random() * 0.45})`;
      c.beginPath();
      c.ellipse(x, y, r, r * (0.6 + random() * 0.5), along, 0, Math.PI * 2);
      c.fill();
    }
  }

  // Cracks: long, branching, white where they break the light, with a
  // pale halo where the ice about them has crazed.
  const crack = (x, y, heading, length, width, depth) => {
    const points = [[x, y]];
    let left = length;
    while (left > 0) {
      heading += (random() - 0.5) * 0.7;
      const step = (0.008 + random() * 0.018) * px;
      x += Math.cos(heading) * step;
      y += Math.sin(heading) * step;
      points.push([x, y]);
      left -= step;
      if (depth < 2 && random() < 0.07) crack(x, y, heading + (random() < 0.5 ? -1 : 1) * (0.5 + random() * 0.8), length * 0.4, width * 0.6, depth + 1);
    }
    const line = (ctx, style, w) => {
      ctx.strokeStyle = style;
      ctx.lineWidth = w;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(points[0][0], points[0][1]);
      for (const [px2, py2] of points.slice(1)) ctx.lineTo(px2, py2);
      ctx.stroke();
    };
    line(c, 'rgba(150, 205, 222, 0.1)', width * 6);
    line(c, 'rgba(238, 248, 252, 0.62)', width);
    line(b, 'rgba(70, 70, 70, 0.7)', width * 1.2);
  };
  for (let k = 0; k < 13; k += 1) {
    const angle = random() * Math.PI * 2;
    const r = HOLE + 0.03 + random() * 0.3;
    const [x, y] = at(Math.cos(angle) * r, -Math.sin(angle) * r);
    crack(x, y, random() * Math.PI * 2, (0.12 + random() * 0.35) * px, (0.0012 + random() * 0.0016) * px, 0);
  }

  // Frost: fine scratches.
  for (let i = 0; i < 420; i += 1) {
    const [x, y] = [random() * size, random() * size];
    const angle = random() * Math.PI;
    const l = (0.005 + random() * 0.03) * px;
    c.strokeStyle = `rgba(210, 232, 240, ${0.05 + random() * 0.09})`;
    c.lineWidth = Math.max(1, 0.0008 * px);
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + Math.cos(angle) * l, y + Math.sin(angle) * l);
    c.stroke();
  }

  // Slush round the hole, grey and wet, flung further one way.
  for (let i = 0; i < 260; i += 1) {
    const angle = random() * Math.PI * 2;
    const reach = 0.012 + random() ** 1.8 * (0.06 + 0.07 * Math.max(0, Math.sin(angle + 0.9)));
    const r = HOLE + reach;
    const [x, y] = at(Math.cos(angle) * r, -Math.sin(angle) * r);
    const s = (0.006 + random() * 0.016) * px;
    const g = c.createRadialGradient(x, y, 0, x, y, s);
    g.addColorStop(0, `rgba(176, 196, 204, ${0.3 + random() * 0.3})`);
    g.addColorStop(1, 'rgba(176, 196, 204, 0)');
    c.fillStyle = g;
    c.fillRect(x - s, y - s, 2 * s, 2 * s);
    f.fillStyle = 'rgba(120, 130, 0, 0.35)';
    f.beginPath();
    f.arc(x, y, s * 0.7, 0, Math.PI * 2);
    f.fill();
  }

  // Snow, drifted against the edge and lying in a few patches: painted
  // cell by cell from the same field the surface's height is.
  const step = Math.max(2, Math.round(size / 256));
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      const lx = ((x + step / 2) / size - 0.5) * ICE_SPAN;
      const lz = ((y + step / 2) / size - 0.5) * ICE_SPAN;
      const snow = snowAt(lx, lz);
      if (snow < 0.02) continue;
      const grain = 0.9 + 0.1 * hash3(x, y, 5);
      c.fillStyle = `rgba(${Math.round(236 * grain)}, ${Math.round(242 * grain)}, ${Math.round(247 * grain)}, ${smoothstep(0.02, 0.6, snow)})`;
      c.fillRect(x, y, step, step);
      f.fillStyle = `rgba(0, 235, 0, ${smoothstep(0.05, 0.5, snow)})`;
      f.fillRect(x, y, step, step);
      b.fillStyle = `rgba(255, 255, 255, ${snow * 0.8})`;
      b.fillRect(x, y, step, step);
    }
  }

  // The bevel round the hole, chipped white by the auger.
  for (const ctx of [c, f]) {
    const [x, y] = at(0, 0);
    ctx.strokeStyle = ctx === c ? 'rgba(232, 242, 246, 0.85)' : 'rgb(40, 200, 0)';
    ctx.lineWidth = 0.014 * px;
    ctx.beginPath();
    ctx.arc(x, y, (HOLE + 0.006) * px, 0, Math.PI * 2);
    ctx.stroke();
  }

  const texture = (canvas, srgb) => {
    const made = pictureTexture(THREE, canvas);
    if (srgb) made.colorSpace = THREE.SRGBColorSpace;
    made.anisotropy = 4;
    return made;
  };
  return { map: texture(colour, true), finish: texture(finish, false), bumps: texture(bumps, false) };
}

/**
 * The sheet of ice: its top at `ICE_TOP`, bevelled down to the floor at its
 * edge and down to the hole's mouth round the hole, drawn ring by ring
 * round the hole. Its pictures lie on it from above.
 */
function iceGeometry(THREE, segments = 144) {
  const profile = [];
  // From the mouth out: the bevel round the hole, the top in rings (lifted
  // where snow lies), the bevel down to the floor.
  profile.push(() => [HOLE, MOUTH_Y]);
  profile.push(() => [HOLE + 0.0035, ICE_TOP - 0.0013]);
  profile.push(() => [HOLE + 0.01, ICE_TOP]);
  const rings = 9;
  for (let k = 1; k <= rings; k += 1) {
    profile.push((angle) => {
      const edge = edgeRadius(angle) - 0.014;
      const r = HOLE + 0.01 + (edge - HOLE - 0.01) * (k / rings) ** 0.85;
      return [r, null];
    });
  }
  profile.push((angle) => [edgeRadius(angle) - 0.005, -0.0025]);
  profile.push((angle) => [edgeRadius(angle) - 0.0005, ICE_TOP * 0.55]);
  profile.push((angle) => [edgeRadius(angle) + 0.002, 0.0006]);
  const position = [];
  const uv = [];
  for (const ring of profile) {
    for (let i = 0; i < segments; i += 1) {
      const angle = (i / segments) * Math.PI * 2;
      let [r, y] = ring(angle);
      const x = Math.cos(angle) * r;
      const z = -Math.sin(angle) * r;
      if (y === null) y = ICE_TOP + 0.007 * snowAt(x, z);
      else if (y < 0) y = ICE_TOP + y + 0.004 * snowAt(x, z);
      position.push(x, y, z);
      uv.push(x / ICE_SPAN + 0.5, 0.5 - z / ICE_SPAN);
    }
  }
  const index = [];
  for (let k = 0; k + 1 < profile.length; k += 1) {
    for (let i = 0; i < segments; i += 1) {
      const j = (i + 1) % segments;
      const a = k * segments + i;
      const b = k * segments + j;
      const c = (k + 1) * segments + i;
      const d = (k + 1) * segments + j;
      index.push(a, c, b, b, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

// ------------------------------------------------------------------ the fish's skins and pictures

/** How each fish's skin is laid out: its row in the skins' picture; nose to tail along u (to `BODY_U`), back to belly along v; the fins in a strip at the end. */
const BODY_U = 0.86;
const FINS_U = 0.88;
const ROW_PAD = 0.07;

function rgb(hex) {
  const value = parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function css([r, g, b], a = 1) {
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${a})`;
}

function blend(a, b, t) {
  return [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
}

/**
 * A kind's markings, painted in a box `w` by `h` at (x, y): `u` runs nose
 * to tail across it, `v` back to belly down it. The skins' picture and the
 * catch log's pictures share them.
 */
function paintMarks(ctx, kind, x, y, w, h, random) {
  const look = kind.look;
  const mark = rgb(look.markColour);
  const U = (u) => x + u * w;
  const V = (v) => y + v * h;
  switch (look.mark) {
    case 'line': {
      ctx.strokeStyle = css(mark, 0.85);
      ctx.lineWidth = h * 0.07;
      ctx.beginPath();
      ctx.moveTo(U(0.14), V(0.46));
      ctx.bezierCurveTo(U(0.4), V(0.43), U(0.7), V(0.47), U(1), V(0.48));
      ctx.stroke();
      break;
    }
    case 'scales': {
      ctx.strokeStyle = css(mark, 0.42);
      ctx.lineWidth = Math.max(1, h * 0.018);
      const s = h * 0.085;
      for (let row = 0; row * s * 0.8 < h * 0.85; row += 1) {
        for (let col = 0; col * s < w; col += 1) {
          const cx = x + w * 0.14 + col * s + (row % 2) * s * 0.5;
          const cy = y + h * 0.1 + row * s * 0.8;
          if (cx > x + w) continue;
          ctx.beginPath();
          ctx.arc(cx, cy, s * 0.55, 0.15 * Math.PI, 0.85 * Math.PI);
          ctx.stroke();
        }
      }
      break;
    }
    case 'mottle': {
      for (let i = 0; i < 70; i += 1) {
        const cx = U(0.1 + random() * 0.9);
        const cy = V(0.05 + random() * 0.6);
        ctx.fillStyle = css(mark, 0.25 + random() * 0.35);
        ctx.beginPath();
        ctx.ellipse(cx, cy, w * (0.012 + random() * 0.03), h * (0.03 + random() * 0.06), random() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'bars': {
      for (let i = 0; i < 9; i += 1) {
        const cx = U(0.2 + i * 0.075 + (random() - 0.5) * 0.015);
        ctx.fillStyle = css(mark, 0.6);
        ctx.beginPath();
        ctx.ellipse(cx, V(0.28), w * 0.018, h * 0.3, (random() - 0.5) * 0.2, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'gill': {
      const g = ctx.createRadialGradient(U(0.19), V(0.5), 0, U(0.19), V(0.5), h * 0.28);
      g.addColorStop(0, css(mark, 0.95));
      g.addColorStop(0.55, css(mark, 0.6));
      g.addColorStop(1, css(mark, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(U(0.19), V(0.5), w * 0.05, h * 0.27, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'lattice': {
      ctx.strokeStyle = css(mark, 0.62);
      ctx.lineWidth = Math.max(1, h * 0.022);
      const s = h * 0.17;
      for (let k = -8; k < w / s + 8; k += 1) {
        ctx.beginPath();
        ctx.moveTo(x + w * 0.14 + k * s, y);
        ctx.lineTo(x + w * 0.14 + k * s + h, y + h);
        ctx.moveTo(x + w * 0.14 + k * s, y);
        ctx.lineTo(x + w * 0.14 + k * s - h, y + h);
        ctx.stroke();
      }
      break;
    }
    case 'stars': {
      for (let i = 0; i < 120; i += 1) {
        const cx = U(0.08 + random() * 0.92);
        const cy = V(random() ** 1.4 * 0.68);
        const r = h * (0.008 + random() * 0.018);
        ctx.fillStyle = css(mark, 0.55 + random() * 0.45);
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'blush': {
      const g = ctx.createLinearGradient(U(0.1), 0, U(1), 0);
      g.addColorStop(0, css(mark, 0));
      g.addColorStop(0.35, css(mark, 0.5));
      g.addColorStop(0.65, css(mark, 0.1));
      g.addColorStop(1, css(mark, 0.45));
      ctx.fillStyle = g;
      ctx.fillRect(U(0.1), V(0.18), w * 0.9, h * 0.42);
      break;
    }
    case 'plates': {
      for (const row of [0.14, 0.47]) {
        for (let i = 0; i < 14; i += 1) {
          const cx = U(0.18 + i * 0.058);
          ctx.fillStyle = css(mark, 0.75);
          ctx.strokeStyle = css(blend(mark, [0, 0, 0], 0.5), 0.6);
          ctx.lineWidth = Math.max(1, h * 0.012);
          ctx.beginPath();
          ctx.moveTo(cx, V(row - 0.045));
          ctx.lineTo(cx + w * 0.022, V(row));
          ctx.lineTo(cx, V(row + 0.045));
          ctx.lineTo(cx - w * 0.022, V(row));
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
      }
      break;
    }
    default:
      break;
  }
}

/**
 * Every kind's skin in one picture, a row each: the body unrolled, back at
 * the top of its row and belly at the bottom (the same on both flanks), the
 * fins in a strip at the end of the row.
 */
function skinsPicture(THREE, width) {
  const rowHeight = Math.round(width * 0.09);
  const canvas = canvasOf(width, rowHeight * SPECIES.length);
  const ctx = canvas.getContext('2d');
  SPECIES.forEach((kind, row) => {
    const random = seeded(101 + row);
    const look = kind.look;
    const y0 = row * rowHeight;
    const pad = rowHeight * ROW_PAD;
    const h = rowHeight - 2 * pad;
    const bodyW = width * BODY_U;
    const g = ctx.createLinearGradient(0, y0 + pad, 0, y0 + pad + h);
    g.addColorStop(0, look.back);
    g.addColorStop(0.18, look.back);
    g.addColorStop(0.42, look.flank);
    g.addColorStop(0.68, look.flank);
    g.addColorStop(0.86, look.belly);
    g.addColorStop(1, look.belly);
    ctx.fillStyle = g;
    ctx.fillRect(0, y0, bodyW + 2, rowHeight);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, y0, bodyW + 2, rowHeight);
    ctx.clip();
    paintMarks(ctx, kind, 0, y0 + pad, bodyW, h, random);
    // A paler line along the side, and a faint grain.
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = Math.max(1, h * 0.02);
    ctx.beginPath();
    ctx.moveTo(bodyW * 0.16, y0 + pad + h * 0.4);
    ctx.lineTo(bodyW, y0 + pad + h * 0.46);
    ctx.stroke();
    for (let i = 0; i < 260; i += 1) {
      ctx.fillStyle = `rgba(${random() < 0.5 ? '255, 255, 255' : '0, 0, 0'}, ${0.03 + random() * 0.05})`;
      ctx.fillRect(random() * bodyW, y0 + random() * rowHeight, 2 + random() * 4, 1 + random() * 2);
    }
    // The gill's edge and the dark lips.
    ctx.strokeStyle = css(blend(rgb(look.back), [0, 0, 0], 0.4), 0.55);
    ctx.lineWidth = Math.max(1, h * 0.03);
    ctx.beginPath();
    ctx.moveTo(bodyW * 0.17, y0 + pad + h * 0.18);
    ctx.quadraticCurveTo(bodyW * 0.215, y0 + pad + h * 0.55, bodyW * 0.17, y0 + pad + h * 0.92);
    ctx.stroke();
    ctx.restore();
    // The fins: their colour, rays, and a darker edge.
    const fx = width * FINS_U;
    const fw = width - fx;
    ctx.fillStyle = look.fins;
    ctx.fillRect(fx - 2, y0, fw + 2, rowHeight);
    ctx.strokeStyle = css(blend(rgb(look.fins), [0, 0, 0], 0.45), 0.5);
    ctx.lineWidth = Math.max(1, h * 0.02);
    for (let i = 0; i < 9; i += 1) {
      ctx.beginPath();
      ctx.moveTo(fx, y0 + pad + (i / 8) * h);
      ctx.lineTo(fx + fw, y0 + pad + (i / 8) * h * 0.9 + h * 0.05);
      ctx.stroke();
    }
    const edge = ctx.createLinearGradient(fx, 0, fx + fw, 0);
    edge.addColorStop(0, 'rgba(0, 0, 0, 0)');
    edge.addColorStop(1, css(blend(rgb(look.fins), [0, 0, 0], 0.6), 0.55));
    ctx.fillStyle = edge;
    ctx.fillRect(fx, y0, fw, rowHeight);
  });
  const texture = pictureTexture(THREE, canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  return texture;
}

/**
 * A kind of fish drawn from the side, its nose to the left, in a box `w`
 * by `h` at (x, y) of a 2D canvas: for the catch log and the card that
 * shows a catch. Unless `caught`, a dark shape only.
 */
export function drawFish(ctx, kindOrId, x, y, w, h, { caught = true } = {}) {
  const kind = typeof kindOrId === 'string' ? SPECIES_BY_ID[kindOrId] : kindOrId;
  const look = kind.look;
  const random = seeded(301 + SPECIES.indexOf(SPECIES.find((k) => k.id === kind.id)));
  // Its length fills the box, or its height does for a deep fish.
  const length = Math.min(w * 0.94, (h * 0.86) / (look.height * 1.55));
  const height = length * look.height;
  const left = x + (w - length) / 2;
  const mid = y + h * 0.5;
  const at = (t) => left + t * length;
  // The body's outline: deepest a third of the way back, narrowing to the tail.
  const half = (t) => (t < 0.36 ? Math.sqrt(Math.max(0, 1 - ((0.36 - t) / 0.36) ** 2)) : 0.22 + 0.78 * 0.5 * (1 + Math.cos((Math.PI * (t - 0.36)) / 0.46)));
  const body = new Path2D();
  const steps = 40;
  body.moveTo(at(0), mid);
  for (let i = 1; i <= steps; i += 1) {
    const t = (i / steps) * 0.82;
    body.lineTo(at(t), mid - half(t / 0.82 * 0.82) * height * 0.54);
  }
  for (let i = steps; i >= 0; i -= 1) {
    const t = (i / steps) * 0.82;
    body.lineTo(at(t), mid + half(t) * height * 0.46);
  }
  body.closePath();
  const tail = new Path2D();
  tail.moveTo(at(0.8), mid - height * 0.08);
  tail.quadraticCurveTo(at(0.9), mid - height * 0.2, at(1), mid - height * 0.42);
  tail.quadraticCurveTo(at(0.95), mid, at(1), mid + height * 0.42);
  tail.quadraticCurveTo(at(0.9), mid + height * 0.2, at(0.8), mid + height * 0.08);
  tail.closePath();
  const dorsal = new Path2D();
  dorsal.moveTo(at(0.3), mid - height * 0.5);
  dorsal.quadraticCurveTo(at(0.38), mid - height * 0.78, at(0.56), mid - height * 0.62);
  dorsal.lineTo(at(0.6), mid - height * 0.38);
  dorsal.closePath();
  const lower = new Path2D();
  lower.moveTo(at(0.5), mid + height * 0.4);
  lower.quadraticCurveTo(at(0.58), mid + height * 0.62, at(0.66), mid + height * 0.32);
  lower.closePath();
  lower.moveTo(at(0.28), mid + height * 0.44);
  lower.quadraticCurveTo(at(0.33), mid + height * 0.64, at(0.38), mid + height * 0.42);
  lower.closePath();
  if (!caught) {
    ctx.fillStyle = 'rgba(30, 40, 56, 0.9)';
    for (const path of [tail, dorsal, lower, body]) ctx.fill(path);
    return;
  }
  const fins = rgb(look.fins);
  ctx.fillStyle = css(fins, 0.88);
  for (const path of [tail, dorsal, lower]) ctx.fill(path);
  ctx.strokeStyle = css(blend(fins, [0, 0, 0], 0.45), 0.5);
  ctx.lineWidth = Math.max(1, length * 0.004);
  for (let i = 0; i < 6; i += 1) {
    ctx.beginPath();
    ctx.moveTo(at(0.82), mid);
    ctx.lineTo(at(0.99), mid + (i / 5 - 0.5) * height * 0.8);
    ctx.stroke();
  }
  ctx.save();
  ctx.clip(body);
  const g = ctx.createLinearGradient(0, mid - height * 0.55, 0, mid + height * 0.47);
  g.addColorStop(0, look.back);
  g.addColorStop(0.3, look.back);
  g.addColorStop(0.55, look.flank);
  g.addColorStop(0.75, look.flank);
  g.addColorStop(1, look.belly);
  ctx.fillStyle = g;
  ctx.fillRect(left, mid - height, length, height * 2);
  paintMarks(ctx, kind, left, mid - height * 0.54, length * 0.82, height, random);
  // The sheen along its upper flank, and its gill.
  const sheen = ctx.createLinearGradient(0, mid - height * 0.4, 0, mid + height * 0.1);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0)');
  sheen.addColorStop(0.5, `rgba(255, 255, 255, ${0.08 + 0.22 * look.shine})`);
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(left, mid - height * 0.4, length, height * 0.5);
  ctx.strokeStyle = css(blend(rgb(look.back), [0, 0, 0], 0.4), 0.6);
  ctx.lineWidth = Math.max(1, length * 0.008);
  ctx.beginPath();
  ctx.moveTo(at(0.17), mid - height * 0.34);
  ctx.quadraticCurveTo(at(0.21), mid, at(0.17), mid + height * 0.36);
  ctx.stroke();
  ctx.restore();
  // The eye.
  const eye = rgb(look.eye);
  const er = Math.max(2, length * 0.032);
  ctx.fillStyle = css(blend(eye, [255, 255, 255], 0.35));
  ctx.beginPath();
  ctx.arc(at(0.08), mid - height * 0.1, er, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#08090a';
  ctx.beginPath();
  ctx.arc(at(0.08), mid - height * 0.1, er * 0.55, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.beginPath();
  ctx.arc(at(0.08) - er * 0.25, mid - height * 0.1 - er * 0.3, er * 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.lineWidth = Math.max(1, length * 0.004);
  ctx.stroke(body);
}

/**
 * A fish's shape, a metre long from its nose (+z) to the tip of its tail,
 * as tall and as wide as one (the shaders make it a kind's height and width
 * against its length): rings round the body, closer towards the nose, then
 * the tail and the fin on the back as thin plates. Its uv is its skin's.
 */
function fishGeometry(THREE) {
  const [nose, root] = [0.5, -0.31];
  const deepest = 0.36;
  const shape = (t, most, least) => (t < deepest
    ? most * Math.sqrt(Math.max(0, 1 - ((deepest - t) / deepest) ** 2))
    : least + (most - least) * 0.5 * (1 + Math.cos((Math.PI * (t - deepest)) / (1 - deepest))));
  const rings = 18;
  const around = 16;
  const position = [0, -0.02, nose];
  const uv = [0, 1 - 0.5];
  const index = [];
  const ring = [[0]];
  for (let k = 1; k <= rings; k += 1) {
    const t = (k / rings) ** 1.3;
    const z = nose + (root - nose) * t;
    const h = shape(t, 0.5, 0.1);
    const w = shape(t, 0.5, 0.09);
    const first = position.length / 3;
    const indices = [];
    for (let i = 0; i <= around; i += 1) {
      const a = (i / around) * Math.PI * 2;
      // The back a little fuller than the belly.
      const y = Math.cos(a) * h * (Math.cos(a) > 0 ? 1.06 : 0.94) - 0.02;
      position.push(Math.sin(a) * w, y, z);
      const v = a <= Math.PI ? a / Math.PI : (2 * Math.PI - a) / Math.PI;
      uv.push(((nose - z) / (nose - root)) * BODY_U * 0.98, 1 - v);
      indices.push(first + i);
    }
    ring.push(indices);
  }
  for (let s = 0; s + 1 < ring.length; s += 1) {
    const [a, b] = [ring[s], ring[s + 1]];
    for (let i = 0; i < around; i += 1) {
      if (a.length === 1) index.push(a[0], b[i + 1], b[i]);
      else index.push(a[i], a[i + 1], b[i + 1], a[i], b[i + 1], b[i]);
    }
  }
  const tail = ring[ring.length - 1];
  const tip = position.length / 3;
  position.push(0, -0.02, root - 0.02);
  uv.push(BODY_U, 0.5);
  for (let i = 0; i < around; i += 1) index.push(tail[i], tail[i + 1], tip);
  // A thin plate in the plane x = 0, its uv in the fins' strip.
  const fin = (points) => {
    const first = position.length / 3;
    const zs = points.map((p) => p[1]);
    const ys = points.map((p) => p[0]);
    const [z0, z1] = [Math.min(...zs), Math.max(...zs)];
    const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
    for (const [y, z] of points) {
      position.push(0, y, z);
      uv.push(FINS_U + 0.005 + ((z1 - z) / Math.max(1e-6, z1 - z0)) * (1 - FINS_U - 0.01), 1 - (y - y0) / Math.max(1e-6, y1 - y0));
    }
    for (let i = 1; i + 1 < points.length; i += 1) index.push(first, first + i, first + i + 1);
  };
  fin([[-0.02, -0.27], [0.5, -0.5], [0.14, -0.43], [-0.02, -0.4], [-0.18, -0.43], [-0.54, -0.5]]);
  fin([[0.44, 0.16], [0.72, 0.0], [0.45, -0.17]]);
  fin([[-0.4, -0.02], [-0.62, -0.12], [-0.38, -0.2]]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

// ------------------------------------------------------------------ the lake's shaders

/**
 * What every part of the lake shares: the time, where the hole is (the
 * lake is worked out in its metres, y up), where the eye is in those
 * metres, two textures, and how many points along a line of sight its
 * light is gathered at (`SAMPLES`).
 */
const LAKE = /* glsl */ `
  uniform float uTime;
  uniform vec3 uEye;
  uniform sampler2D uNoise;
  uniform sampler2D uCaustics;
  const float HOLE = ${HOLE.toFixed(4)};
  const float WATER_Y = ${WATER_Y.toFixed(4)};
  const float ICE_TOP = ${ICE_TOP.toFixed(4)};
  const float ICE_BOTTOM = ${ICE_BOTTOM.toFixed(4)};
  const float MOUTH_Y = ${MOUTH_Y.toFixed(4)};
  // How fast the water swallows light, per metre.
  const float MURK = 0.34;

  // The water's own colour looking along d: nearly black below, deep
  // blue-green across.
  vec3 deepWater(vec3 d) {
    return mix(vec3(0.0035, 0.016, 0.026), vec3(0.012, 0.055, 0.075), smoothstep(-0.9, 0.2, d.y));
  }

  // The light that comes down through the hole: a column widening as it
  // goes down and fading, in streaks that drift.
  float column(vec3 p) {
    float depth = max(0.0, WATER_Y - p.y);
    float w = HOLE * 0.85 + depth * 0.08;
    float spread = (HOLE * HOLE * 0.72) / (w * w);
    float r2 = dot(p.xz, p.xz) / (w * w);
    float angle = atan(p.z, p.x) * 0.477465;
    float streak = 0.62 + 0.76 * texture2D(uNoise, vec2(angle, depth * 0.06 - uTime * 0.012)).r;
    return exp(-r2) * exp(-depth * 0.25) * spread * streak;
  }

  // The light the hole's rippling water throws down: a net of bright lines.
  float caustics(vec2 p) {
    vec2 a = p * 1.6 + vec2(0.031, 0.017) * uTime;
    vec2 b = vec2(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y) * 2.1 - vec2(0.023, -0.029) * uTime;
    return min(texture2D(uCaustics, a).r, texture2D(uCaustics, b).r);
  }

  // Lit under the ice: a little light from all round, coming through the
  // ice and fading with depth, and the column from the hole.
  vec3 lakeLit(vec3 albedo, vec3 n, vec3 p) {
    float depth = max(0.0, WATER_Y - p.y);
    vec3 around = (vec3(0.1, 0.24, 0.3) * exp(-depth * 0.3) + vec3(0.014, 0.04, 0.05)) * (0.55 + 0.45 * n.y);
    float c = column(p);
    vec3 sun = vec3(0.8, 0.95, 0.97) * c * (0.2 + 0.8 * max(n.y, 0.0)) * (0.55 + 1.3 * caustics(p.xz + p.y * 0.12)) * 12.0;
    return albedo * (around + sun);
  }

  #ifndef QUAR_VERTEX
  // A number for this pixel, to spread where light is gathered.
  float dither() {
    return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  }

  // What the water does to what lies at p, seen from the eye: the part of
  // the line of sight under the surface swallows it, and the light of the
  // column it passes through is gathered on the way.
  vec3 throughWater(vec3 colour, vec3 p) {
    vec3 ray = p - uEye;
    float total = max(length(ray), 1e-4);
    vec3 dir = ray / total;
    float drop = uEye.y - p.y;
    float under = drop > 1e-4 ? clamp((WATER_Y - p.y) / drop, 0.0, 1.0) * total : 0.0;
    if (under <= 0.0) return colour;
    vec3 c = mix(colour, deepWater(dir), 1.0 - exp(-under * MURK));
    // Gathered only where the line of sight passes within reach of the
    // column (1.7 m of its middle), at points spread a little per pixel.
    vec3 entry = p - dir * under;
    vec2 o = entry.xz;
    vec2 d = dir.xz;
    float a = dot(d, d);
    float from = 0.0;
    float to = under;
    if (a > 1e-6) {
      float b = dot(o, d);
      float k = b * b - a * (dot(o, o) - 1.7 * 1.7);
      if (k <= 0.0) return c;
      float s = sqrt(k);
      from = clamp((-b - s) / a, 0.0, under);
      to = clamp((-b + s) / a, 0.0, under);
    }
    if (to <= from) return c;
    float glow = 0.0;
    float jitter = dither();
    for (int i = 0; i < SAMPLES; i++) {
      float s = from + (to - from) * (float(i) + jitter) / float(SAMPLES);
      glow += column(entry + dir * s) * exp(-s * MURK);
    }
    glow *= (to - from) / float(SAMPLES);
    return c + vec3(0.012, 0.034, 0.04) * glow;
  }
  #endif
`;

const VERTEX_HEAD = /* glsl */ `
  #define QUAR_VERTEX
  #include <clipping_planes_pars_vertex>
  ${LAKE}
`;

const FRAGMENT_HEAD = /* glsl */ `
  #include <clipping_planes_pars_fragment>
  ${LAKE}
`;

/** The end of a fragment shader for what is drawn solid: tone mapped and in the screen's colours, as Three.js's own. */
const SOLID_END = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;

/**
 * Additive light, over the camera's picture as well: it adds its colour,
 * already multiplied by its strength, and leaves the canvas's alpha alone.
 */
function asLight(THREE, material) {
  Object.assign(material, {
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  });
  return material;
}

/** Most of the lake's shapes stand in the hole's metres as made: their position is their place. */
const PLAIN_VERTEX = /* glsl */ `
  ${VERTEX_HEAD}
  varying vec3 vLocal;
  varying vec3 vNormalLocal;
  void main() {
    vLocal = position;
    vNormalLocal = normal;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }
`;

/** The deep water all round, behind everything. */
const BACKDROP_FRAGMENT = /* glsl */ `
  ${FRAGMENT_HEAD}
  varying vec3 vLocal;
  void main() {
    #include <clipping_planes_fragment>
    vec3 d = normalize(vLocal - uEye);
    gl_FragColor = vec4(throughWater(deepWater(d), vLocal), 1.0);
    ${SOLID_END}
  }
`;

/** The lake's bed: mud and gravel, the column's light on it under the hole. */
const BED_FRAGMENT = /* glsl */ `
  ${FRAGMENT_HEAD}
  varying vec3 vLocal;
  varying vec3 vNormalLocal;
  void main() {
    #include <clipping_planes_fragment>
    vec2 p = vLocal.xz;
    float broad = texture2D(uNoise, p * 0.18).r;
    float fine = texture2D(uNoise, p * 1.3).g;
    float gravel = smoothstep(0.62, 0.7, texture2D(uNoise, p * 3.1).b);
    vec3 albedo = mix(vec3(0.2, 0.19, 0.15), vec3(0.34, 0.31, 0.24), broad) * (0.8 + 0.4 * fine);
    albedo = mix(albedo, vec3(0.44, 0.42, 0.38), gravel * 0.7);
    vec3 n = normalize(vNormalLocal + vec3(fine - 0.5, 0.0, broad - 0.5) * 0.3);
    gl_FragColor = vec4(throughWater(lakeLit(albedo, n, vLocal), vLocal), 1.0);
    ${SOLID_END}
  }
`;

/** Stones on the bed, in their own colours. */
const STONE_FRAGMENT = /* glsl */ `
  ${FRAGMENT_HEAD}
  varying vec3 vLocal;
  varying vec3 vNormalLocal;
  void main() {
    #include <clipping_planes_fragment>
    vec3 n = normalize(vNormalLocal);
    float grain = texture2D(uNoise, vLocal.xz * 2.4 + vLocal.y * 1.3).b;
    vec3 albedo = mix(vec3(0.2, 0.21, 0.2), vec3(0.36, 0.34, 0.3), grain);
    albedo *= 0.75 + 0.35 * smoothstep(0.0, 0.4, n.y);
    gl_FragColor = vec4(throughWater(lakeLit(albedo, n, vLocal), vLocal), 1.0);
    ${SOLID_END}
  }
`;

/**
 * The hole's wall, seen from inside: snow ice at the top, then clear ice
 * with bubbles in it, cut in a spiral by the auger, wet and bright where the
 * light falls in, darker and bluer further down and under the water.
 */
const WALL_FRAGMENT = /* glsl */ `
  ${FRAGMENT_HEAD}
  varying vec3 vLocal;
  varying vec3 vNormalLocal;
  void main() {
    #include <clipping_planes_fragment>
    float angle = atan(vLocal.z, vLocal.x);
    float y = vLocal.y;
    float around = angle * HOLE;
    float grain = texture2D(uNoise, vec2(around * 3.0, y * 3.0)).r;
    float bubbles = smoothstep(0.7, 0.78, texture2D(uNoise, vec2(around * 9.0, y * 4.0)).g);
    float strands = smoothstep(0.55, 0.9, texture2D(uNoise, vec2(around * 14.0, y * 0.6)).b);
    // Snow ice at the top, its lower edge ragged.
    float snow = smoothstep(ICE_TOP - 0.06, ICE_TOP - 0.03, y + (grain - 0.5) * 0.02);
    // The auger's spiral: two flights, 3.5 cm a turn.
    float turn = fract(angle / 6.28318 * 2.0 + y / 0.035);
    float groove = smoothstep(0.0, 0.18, turn) * smoothstep(1.0, 0.55, turn);
    float lit = exp(-(MOUTH_Y - y) * 5.5);
    vec3 ice = mix(vec3(0.03, 0.12, 0.16), vec3(0.09, 0.27, 0.31), grain);
    ice += vec3(0.5, 0.62, 0.66) * (bubbles * 0.5 + strands * 0.16);
    vec3 c = ice * (0.25 + 1.6 * lit);
    c = mix(c, vec3(0.84, 0.9, 0.93) * (0.5 + 0.5 * lit), snow);
    c *= 0.82 + 0.32 * groove;
    // Wet and glinting above the water, a bright line where it meets it.
    float view = abs(dot(normalize(uEye - vLocal), vec3(-vLocal.x, 0.0, -vLocal.z) / HOLE));
    c += vec3(0.25, 0.32, 0.34) * pow(1.0 - view, 3.0) * step(WATER_Y, y) * (1.0 - snow);
    c += vec3(0.5, 0.62, 0.64) * exp(-abs(y - WATER_Y) * 900.0) * 0.6;
    gl_FragColor = vec4(throughWater(c, vLocal), 1.0);
    ${SOLID_END}
  }
`;

/** Weed rising from the bed, swaying, dark green and brown. */
const WEED_VERTEX = /* glsl */ `
  ${VERTEX_HEAD}
  attribute vec4 aWeed;   // its phase, its shade, how far it bends, unused
  varying vec3 vLocal;
  varying vec3 vNormalLocal;
  varying float vShade;
  varying float vUp;
  void main() {
    vec4 placed = instanceMatrix * vec4(position, 1.0);
    float up = position.y;
    float sway = up * up * aWeed.z;
    placed.x += sin(uTime * 0.55 + aWeed.x + up * 1.3) * 0.09 * sway;
    placed.z += cos(uTime * 0.43 + aWeed.x * 1.7 + up * 1.1) * 0.07 * sway;
    vLocal = placed.xyz;
    vNormalLocal = normalize(mat3(instanceMatrix) * normal);
    vShade = aWeed.y;
    vUp = up;
    vec4 mvPosition = modelViewMatrix * placed;
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }
`;

const WEED_FRAGMENT = /* glsl */ `
  ${FRAGMENT_HEAD}
  varying vec3 vLocal;
  varying vec3 vNormalLocal;
  varying float vShade;
  varying float vUp;
  void main() {
    #include <clipping_planes_fragment>
    vec3 n = normalize(vNormalLocal) * (gl_FrontFacing ? 1.0 : -1.0);
    vec3 albedo = mix(vec3(0.07, 0.15, 0.06), vec3(0.22, 0.2, 0.08), vShade) * (0.7 + 0.5 * vUp);
    vec3 c = lakeLit(albedo, normalize(n + vec3(0.0, 0.6, 0.0)), vLocal);
    gl_FragColor = vec4(throughWater(c, vLocal), 1.0);
    ${SOLID_END}
  }
`;

/**
 * The fish's skins and eyes, for both their drawings. `aShape` is a kind's
 * height and width against its length, its row in the skins' picture, and
 * how far its tail beats; `aWag` how far its tail has got. The shape is a
 * metre long, so the instance's (or the mesh's) scale is its length.
 */
const FISH_SKIN = /* glsl */ `
  uniform sampler2D uSkins;
  const float KINDS = ${SPECIES.length.toFixed(1)};
  const float ROW_PAD = ${ROW_PAD.toFixed(3)};
  vec3 fishSkin(vec2 uv, vec3 body, vec4 shape) {
    float row = shape.z;
    vec2 at = vec2(uv.x, 1.0 - (row + ROW_PAD + (1.0 - uv.y) * (1.0 - 2.0 * ROW_PAD)) / KINDS);
    vec3 skin = texture2D(uSkins, at).rgb;
    // The eye on each side: a pale ring, a dark pupil, a glint.
    float side = step(0.08, abs(body.x) / max(shape.y, 1e-3));
    vec2 e = vec2(body.z - 0.405, body.y - 0.09 * shape.x);
    float r = length(e);
    float eyeSize = 0.028;
    skin = mix(skin, vec3(0.78, 0.74, 0.6), (1.0 - smoothstep(eyeSize * 0.9, eyeSize, r)) * side);
    skin = mix(skin, vec3(0.012), (1.0 - smoothstep(eyeSize * 0.5, eyeSize * 0.6, r)) * side);
    skin = mix(skin, vec3(0.95), (1.0 - smoothstep(0.004, 0.006, length(e - vec2(0.009, 0.01)))) * side);
    return skin;
  }
`;

/** A fish's shape for one of its kind: its height and width, the tail beating. Sets `body`, `bent` and `bentNormal`. */
const FISH_BEND = /* glsl */ `
  vec3 body = position * vec3(shape.y, shape.x, 1.0);
  float behind = clamp(0.18 - position.z, 0.0, 1.0);
  float wave = sin(wag - position.z * 6.5);
  vec3 bent = body + vec3(wave * shape.w * behind * behind * 1.4, 0.0, 0.0);
  // The head swings a little against the tail.
  bent.x -= sin(wag) * shape.w * 0.06 * clamp(position.z - 0.1, 0.0, 1.0);
  vec3 bentNormal = normalize(normal / vec3(max(shape.y, 1e-3), max(shape.x, 1e-3), 1.0));
`;

const FISH_VERTEX = /* glsl */ `
  ${VERTEX_HEAD}
  attribute vec4 aShape;
  attribute float aWag;
  varying vec3 vLocal;
  varying vec3 vNormalLocal;
  varying vec3 vBody;
  varying vec2 vUv;
  varying vec4 vShape;
  void main() {
    vec4 shape = aShape;
    float wag = aWag;
    ${FISH_BEND}
    vec4 placed = instanceMatrix * vec4(bent, 1.0);
    vLocal = placed.xyz;
    vNormalLocal = normalize(mat3(instanceMatrix) * bentNormal);
    vBody = body;
    vUv = uv;
    vShape = shape;
    vec4 mvPosition = modelViewMatrix * placed;
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }
`;

const FISH_FRAGMENT = /* glsl */ `
  ${FRAGMENT_HEAD}
  ${FISH_SKIN}
  varying vec3 vLocal;
  varying vec3 vNormalLocal;
  varying vec3 vBody;
  varying vec2 vUv;
  varying vec4 vShape;
  void main() {
    #include <clipping_planes_fragment>
    vec3 n = normalize(vNormalLocal) * (gl_FrontFacing ? 1.0 : -1.0);
    vec3 albedo = fishSkin(vUv, vBody, vShape);
    vec3 view = normalize(uEye - vLocal);
    vec3 c = lakeLit(albedo, n, vLocal);
    // Scales catch the column's light from above and flash.
    float flash = pow(max(dot(reflect(-view, n), vec3(0.0, 1.0, 0.0)), 0.0), 6.0);
    c += vec3(0.7, 0.88, 0.9) * column(vLocal) * flash * 5.0;
    // Seen from above, a back catches the light from the hole: a pale sheen
    // that tells a fish from the dark water under it.
    float lit = 0.3 + column(vLocal) * 4.0;
    c += mix(vec3(0.26, 0.36, 0.36), albedo * 1.4, 0.45) * smoothstep(-0.2, 1.0, n.y) * lit;
    // And its outline a little paler, where the body turns away.
    c += vec3(0.1, 0.16, 0.17) * pow(1.0 - abs(dot(view, n)), 3.0) * lit;
    c += deepWater(reflect(-view, n)) * pow(1.0 - abs(dot(view, n)), 2.0) * 1.5;
    gl_FragColor = vec4(throughWater(c, vLocal), 1.0);
    ${SOLID_END}
  }
`;

/**
 * A fish lifted out into the room: lit as the room's things are, by the
 * ice's own light from above and the room all round, its scales shining.
 */
const ROOM_FISH_VERTEX = /* glsl */ `
  #include <clipping_planes_pars_vertex>
  uniform vec4 uShape;
  uniform float uWag;
  varying vec3 vNormalView;
  varying vec3 vViewPosition;
  varying vec3 vBody;
  varying vec2 vUv;
  void main() {
    vec4 shape = uShape;
    float wag = uWag;
    ${FISH_BEND}
    vBody = body;
    vUv = uv;
    vNormalView = normalize(normalMatrix * bentNormal);
    vec4 mvPosition = modelViewMatrix * vec4(bent, 1.0);
    vViewPosition = -mvPosition.xyz;
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }
`;

const ROOM_FISH_FRAGMENT = /* glsl */ `
  #include <clipping_planes_pars_fragment>
  ${FISH_SKIN}
  uniform vec4 uShape;
  uniform vec3 uLightView;
  uniform float uShine;
  varying vec3 vNormalView;
  varying vec3 vViewPosition;
  varying vec3 vBody;
  varying vec2 vUv;
  void main() {
    #include <clipping_planes_fragment>
    vec3 n = normalize(vNormalView) * (gl_FrontFacing ? 1.0 : -1.0);
    vec3 view = normalize(vViewPosition);
    vec3 albedo = fishSkin(vUv, vBody, uShape);
    float key = max(dot(n, uLightView), 0.0);
    vec3 c = albedo * (vec3(0.42, 0.44, 0.48) + vec3(1.15, 1.1, 1.02) * key);
    vec3 h = normalize(uLightView + view);
    c += vec3(1.0, 0.98, 0.95) * pow(max(dot(n, h), 0.0), 48.0) * (0.25 + 0.75 * uShine);
    c += vec3(0.55, 0.6, 0.66) * pow(1.0 - max(dot(view, n), 0.0), 3.0) * 0.35 * uShine;
    // Wet: a sheen that runs off it.
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * What moves in the lake by itself (the jig, the float): placed by
 * `uPlace`, its matrix in the hole's metres. `vOwn` is where a point lies on
 * the thing itself.
 */
const MOVING_VERTEX = /* glsl */ `
  ${VERTEX_HEAD}
  uniform mat4 uPlace;
  varying vec3 vLocal;
  varying vec3 vNormalLocal;
  varying vec3 vOwn;
  void main() {
    vLocal = (uPlace * vec4(position, 1.0)).xyz;
    vNormalLocal = normalize(mat3(uPlace) * normal);
    vOwn = position;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }
`;

/** The jig: a bead of lead painted to glow, its hook bright steel. */
const JIG_FRAGMENT = /* glsl */ `
  ${FRAGMENT_HEAD}
  uniform float uHop;
  varying vec3 vLocal;
  varying vec3 vNormalLocal;
  varying vec3 vOwn;
  void main() {
    #include <clipping_planes_fragment>
    vec3 n = normalize(vNormalLocal);
    vec3 view = normalize(uEye - vLocal);
    float hook = step(vOwn.y, -0.0055);
    vec3 albedo = mix(vec3(0.62, 0.92, 0.18), vec3(0.7, 0.72, 0.74), hook);
    vec3 c = lakeLit(albedo, n, vLocal) + albedo * (0.2 + 0.35 * uHop) * (1.0 - hook);
    c += vec3(1.0) * pow(max(dot(reflect(-view, n), vec3(0.0, 1.0, 0.0)), 0.0), 12.0) * (0.4 + column(vLocal) * 2.0);
    gl_FragColor = vec4(throughWater(c, vLocal), 1.0);
    ${SOLID_END}
  }
`;

/** The float: red above its middle, white below, on the water. */
const FLOAT_FRAGMENT = /* glsl */ `
  ${FRAGMENT_HEAD}
  varying vec3 vLocal;
  varying vec3 vNormalLocal;
  varying vec3 vOwn;
  void main() {
    #include <clipping_planes_fragment>
    vec3 n = normalize(vNormalLocal);
    vec3 view = normalize(uEye - vLocal);
    float top = step(0.0, vOwn.y);
    vec3 albedo = mix(vec3(0.9, 0.9, 0.86), vec3(0.86, 0.09, 0.06), top);
    vec3 c = albedo * (0.45 + 0.55 * max(n.y, 0.0)) * (vLocal.y > WATER_Y ? 1.15 : 0.45);
    c += vec3(1.0) * pow(max(dot(reflect(-view, n), normalize(vec3(0.3, 1.0, 0.4))), 0.0), 40.0) * 0.8;
    gl_FragColor = vec4(throughWater(c, vLocal), 1.0);
    ${SOLID_END}
  }
`;

/**
 * The water standing in the hole, a little under the ice's top: it
 * reflects the bright room at a slant and is clear looking down into it,
 * rippled by the float and the fish, with slush floating on it.
 */
const WATER_FRAGMENT = /* glsl */ `
  ${FRAGMENT_HEAD}
  uniform vec4 uRipples[4];
  varying vec3 vLocal;
  void main() {
    #include <clipping_planes_fragment>
    vec2 p = vLocal.xz;
    float r = length(p);
    vec2 slope = vec2(texture2D(uNoise, p * 2.6 + vec2(0.021, 0.013) * uTime).r - 0.5, texture2D(uNoise, p * 2.6 - vec2(0.017, 0.024) * uTime).g - 0.5) * 0.18;
    for (int i = 0; i < 4; i++) {
      vec4 ring = uRipples[i];
      float age = uTime - ring.z;
      if (age < 0.0 || age > 3.0 || ring.w <= 0.0) continue;
      vec2 off = p - ring.xy;
      float d = max(length(off), 1e-4);
      float front = age * 0.22;
      float wave = sin((d - front) * 160.0) * exp(-abs(d - front) * 45.0) * exp(-age * 1.4) * ring.w;
      slope += off / d * wave * 0.7;
    }
    vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
    vec3 view = normalize(uEye - vLocal);
    float facing = max(dot(view, n), 0.0);
    float fresnel = 0.02 + 0.98 * pow(1.0 - facing, 5.0);
    // What it reflects: the room's light above, the ice's white rim near the wall.
    vec3 sky = mix(vec3(0.6, 0.64, 0.68), vec3(0.9, 0.93, 0.95), clamp(reflect(-view, n).y, 0.0, 1.0));
    float rim = smoothstep(HOLE * 0.72, HOLE, r);
    vec3 reflected = mix(sky, vec3(0.92, 0.96, 0.98), rim * 0.6);
    // Slush: soft floating flecks, thicker by the wall.
    float slush = smoothstep(0.6, 0.75, texture2D(uNoise, p * 7.0 + vec2(0.004, 0.003) * uTime).b) * (0.35 + 0.65 * rim);
    float meniscus = smoothstep(HOLE - 0.006, HOLE, r);
    float alpha = clamp(fresnel * 0.95 + slush * 0.55 + meniscus * 0.5, 0.0, 1.0);
    vec3 c = mix(reflected, vec3(0.8, 0.86, 0.88), clamp(slush + meniscus, 0.0, 1.0));
    gl_FragColor = vec4(c, alpha);
    ${SOLID_END}
  }
`;

/** Specks drifting in the water, seen where the column lights them. */
const MOTE_VERTEX = /* glsl */ `
  ${VERTEX_HEAD}
  uniform float uPixels;
  attribute vec4 aSeed;
  varying float vLight;
  void main() {
    float depth = 0.3 + aSeed.y * 3.2;
    float a = aSeed.x * 6.2832 + uTime * 0.02 * (aSeed.w - 0.5);
    float rr = 1.25 * sqrt(aSeed.z);
    vec3 p = vec3(cos(a) * rr, WATER_Y - mod(depth + uTime * 0.012 * (0.4 + aSeed.w), 3.3) - 0.25, sin(a) * rr);
    p.x += sin(uTime * 0.3 + aSeed.w * 9.0) * 0.04;
    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    float under = max(0.0, WATER_Y - p.y);
    vLight = (column(p) * 1.8 + 0.03) * exp(-under * 0.35);
    gl_PointSize = clamp((0.004 + 0.005 * aSeed.w) * uPixels / max(-mvPosition.z, 0.05), 1.0, 10.0);
    #include <clipping_planes_vertex>
  }
`;

const MOTE_FRAGMENT = /* glsl */ `
  ${FRAGMENT_HEAD}
  varying float vLight;
  void main() {
    #include <clipping_planes_fragment>
    float r = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.05, r) * vLight;
    if (a < 0.003) discard;
    gl_FragColor = vec4(vec3(0.62, 0.86, 0.86) * a, 0.0);
  }
`;

/**
 * The line: a ribbon turned to face the eye, worked out each frame in the
 * hole's metres. In the lake it fades into the water's colour as anything
 * there does.
 */
const LINE_VERTEX = /* glsl */ `
  ${VERTEX_HEAD}
  attribute float aAcross;
  varying vec3 vLocal;
  varying float vAcross;
  void main() {
    vLocal = position;
    vAcross = aAcross;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }
`;

const LINE_FRAGMENT = /* glsl */ `
  ${FRAGMENT_HEAD}
  uniform vec3 uColour;
  uniform float uOpacity;
  varying vec3 vLocal;
  varying float vAcross;
  void main() {
    #include <clipping_planes_fragment>
    float edge = 1.0 - smoothstep(0.35, 1.0, abs(vAcross));
    vec3 c = throughWater(uColour * (0.5 + 1.5 * column(vLocal)), vLocal);
    float under = clamp((WATER_Y - vLocal.y) * 1.4, 0.0, 1.0);
    gl_FragColor = vec4(c, edge * uOpacity * (1.0 - 0.55 * under));
    ${SOLID_END}
  }
`;

/** Things on the lake's bed, placed in the hole's metres. */
const INSTANCED_VERTEX = /* glsl */ `
  ${VERTEX_HEAD}
  varying vec3 vLocal;
  varying vec3 vNormalLocal;
  void main() {
    vec4 placed = instanceMatrix * vec4(position, 1.0);
    vLocal = placed.xyz;
    vNormalLocal = normalize(mat3(instanceMatrix) * normal);
    vec4 mvPosition = modelViewMatrix * placed;
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }
`;

/** The line above the hole: plain, see-through at its edges. */
const ROOM_LINE_VERTEX = /* glsl */ `
  #include <clipping_planes_pars_vertex>
  attribute float aAcross;
  varying float vAcross;
  void main() {
    vAcross = aAcross;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }
`;

const ROOM_LINE_FRAGMENT = /* glsl */ `
  #include <clipping_planes_pars_fragment>
  uniform vec3 uColour;
  uniform float uOpacity;
  varying float vAcross;
  void main() {
    #include <clipping_planes_fragment>
    float edge = 1.0 - smoothstep(0.35, 1.0, abs(vAcross));
    gl_FragColor = vec4(uColour, edge * uOpacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** At most this many fish are drawn in the lake at once: the school, and one being lifted out or let go. */
const MOST_FISH = 24;
/** How far a fish's tail beats, against its length. */
const TAIL = 0.12;
/** Points along the line. */
const LINE_POINTS = 48;
/** How long a fish let go takes to slide back into the hole and go down. */
const RELEASE_S = 1.6;
/** How long a fish takes to be laid on the ice once lifted out. */
const LAY_S = 0.5;

/**
 * Where on the ice a fish lifted out is laid: on the far side of the hole
 * from the person fishing, turned this far (radians) to their right, so that
 * the page's controls at the foot of the view do not hide it.
 */
const LAID_ASIDE = -0.55;

const ROD_COLOURS = {
  cork: [0.62, 0.46, 0.3],
  seat: [0.08, 0.08, 0.09],
  blank: [0.075, 0.085, 0.11],
  tip: [0.86, 0.16, 0.1],
};

/**
 * Icewell as drawn. `root` is the ice and the lake under it, to be held in
 * the room (its origin on the floor at the hole's middle); `rod` is the rod
 * the phone holds, added to the scene by itself, since it goes with the
 * camera. `update(dt, { camera, renderer, game, pointer })` draws the game
 * as it stands; `hear(events)` what has just happened in it (the game's
 * `take()`).
 */
export class Icewell {
  constructor(THREE, { detail = 'full' } = {}) {
    this.THREE = THREE;
    this.detail = detail === 'lite' ? 'lite' : 'full';
    const made = COUNTS[this.detail];
    const most = COUNTS.full;
    this.time = 0;
    this.root = new THREE.Group();
    this.root.name = 'icewell';
    this.lake = new THREE.Group();
    this.lake.name = 'lake';
    this.root.add(this.lake);
    // The lake is kept below the hole's mouth, what is in the room above it.
    this.lakePlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
    this.roomPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.inverse = new THREE.Matrix4();
    this.noise = noiseTexture(THREE, 128);
    this.caustics = causticsTexture(THREE, 256, 7);
    this.skins = skinsPicture(THREE, made.atlas);
    this.uniforms = {
      uTime: { value: 0 },
      uEye: { value: new THREE.Vector3(0, 1.4, 1.5) },
      uNoise: { value: this.noise },
      uCaustics: { value: this.caustics },
      uPixels: { value: 800 },
      uSkins: { value: this.skins },
    };
    this.lakeMaterials = [];
    const lakeMaterial = (vertexShader, fragmentShader, extra = {}, uniforms = {}) => {
      const material = new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms: { ...this.uniforms, ...uniforms },
        defines: { SAMPLES: made.samples },
        clipping: true,
        clippingPlanes: [this.lakePlane],
        stencilWrite: true,
        stencilRef: MOUTH,
        stencilFunc: THREE.EqualStencilFunc,
        ...extra,
      });
      this.lakeMaterials.push(material);
      return material;
    };
    const inLake = (mesh, order = 3) => {
      mesh.renderOrder = order;
      mesh.frustumCulled = false;
      this.lake.add(mesh);
      return mesh;
    };

    // ---------------------------------------------------------------- the room's side

    // The sheet of ice, the hole cut through it.
    const pictures = icePictures(THREE, made.canvas);
    this.iceMaterial = new THREE.MeshStandardMaterial({
      map: pictures.map,
      roughnessMap: pictures.finish,
      bumpMap: pictures.bumps,
      bumpScale: 1.4,
      roughness: 1,
      metalness: 0,
    });
    this.ice = new THREE.Mesh(iceGeometry(THREE), this.iceMaterial);
    this.ice.name = 'ice';
    this.ice.receiveShadow = true;
    this.ice.castShadow = true;
    this.root.add(this.ice);

    // Its shadow on the real floor, and what the ice's props cast past its edge.
    this.floor = new THREE.Mesh(
      new THREE.PlaneGeometry(2.4, 2.4).rotateX(-Math.PI / 2),
      new THREE.ShadowMaterial({
        color: 0x0c1014,
        opacity: 0.32,
        depthWrite: false,
        stencilWrite: true,
        stencilRef: MOUTH,
        stencilFunc: THREE.NotEqualStencilFunc,
      }),
    );
    this.floor.receiveShadow = true;
    this.floor.renderOrder = -1;
    this.root.add(this.floor);

    // The hole's mouth, into the stencil buffer: a can below it, open to the
    // room, seen from inside. The lake is drawn only where it was.
    const can = new THREE.CylinderGeometry(HOLE * 1.003, HOLE * 1.003, 0.06, 72, 1, false).translate(0, MOUTH_Y - 0.03, 0);
    this.mouth = new THREE.Mesh(can, new THREE.MeshBasicMaterial({
      side: THREE.BackSide,
      colorWrite: false,
      depthWrite: false,
      stencilWrite: true,
      stencilRef: MOUTH,
      stencilFunc: THREE.AlwaysStencilFunc,
      stencilZPass: THREE.ReplaceStencilOp,
    }));
    this.mouth.name = 'mouth';
    this.mouth.renderOrder = 1;
    this.root.add(this.mouth);

    // Slush scooped from the hole, in a heap and scattered.
    const chunk = new THREE.IcosahedronGeometry(1, 0);
    this.chips = new THREE.InstancedMesh(chunk, new THREE.MeshStandardMaterial({ color: 0xdfeaf0, roughness: 0.32, metalness: 0, flatShading: true }), most.chips);
    this.chips.name = 'chips';
    this.chips.castShadow = true;
    this.chips.receiveShadow = true;
    {
      const random = seeded(31);
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const e = new THREE.Euler();
      for (let i = 0; i < most.chips; i += 1) {
        const heap = i < most.chips * 0.7;
        const angle = heap ? 2.35 + (random() - 0.5) * 0.9 : random() * Math.PI * 2;
        const r = heap ? HOLE + 0.06 + random() ** 0.7 * 0.16 : HOLE + 0.02 + random() * 0.22;
        const x = Math.cos(angle) * r;
        const z = -Math.sin(angle) * r;
        const size = (heap ? 0.007 : 0.004) + random() * (heap ? 0.016 : 0.008);
        const piled = heap ? Math.max(0, 0.035 - Math.abs(r - HOLE - 0.13) * 0.3) * random() : 0;
        e.set(random() * 6, random() * 6, random() * 6);
        q.setFromEuler(e);
        m.compose(new THREE.Vector3(x, ICE_TOP + 0.007 * snowAt(x, z) + piled + size * 0.35, z), q, new THREE.Vector3(size, size * (0.5 + random() * 0.4), size * (0.7 + random() * 0.6)));
        this.chips.setMatrixAt(i, m);
      }
      this.chips.count = made.chips;
    }
    this.root.add(this.chips);

    // A skimmer for the slush, lying by the hole.
    this.skimmer = skimmer(THREE);
    this.skimmer.position.set(Math.cos(-2.45) * (HOLE + 0.21), ICE_TOP + 0.009, -Math.sin(-2.45) * (HOLE + 0.21));
    this.skimmer.rotation.y = 2.2;
    this.root.add(this.skimmer);

    // Its own light: the sky's from above, the sun's at a slant, casting.
    this.sky = new THREE.HemisphereLight(0xeaf2ff, 0x4c4a48, 0.9);
    this.root.add(this.sky);
    this.sun = new THREE.DirectionalLight(0xfff4e6, 2.1);
    this.sun.position.set(0.8, 2.3, 1.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.root.add(this.sun, this.sun.target);
    this.fitShadow();

    // ---------------------------------------------------------------- the lake

    // Deep water all round.
    inLake(new THREE.Mesh(new THREE.SphereGeometry(7, 48, 24), lakeMaterial(PLAIN_VERTEX, BACKDROP_FRAGMENT, { side: THREE.BackSide, depthWrite: false })), 2);

    // The hole's wall, from the mouth down through the ice.
    const wall = new THREE.CylinderGeometry(HOLE, HOLE, MOUTH_Y - ICE_BOTTOM, 96, 1, true).translate(0, (MOUTH_Y + ICE_BOTTOM) / 2, 0);
    inLake(new THREE.Mesh(wall, lakeMaterial(PLAIN_VERTEX, WALL_FRAGMENT, { side: THREE.BackSide })));

    // The bed.
    const bed = new THREE.PlaneGeometry(13, 13, 64, 64).rotateX(-Math.PI / 2);
    const bedAt3 = bed.attributes.position;
    for (let i = 0; i < bedAt3.count; i += 1) bedAt3.setY(i, bedAt(bedAt3.getX(i), bedAt3.getZ(i)));
    bed.computeVertexNormals();
    inLake(new THREE.Mesh(bed, lakeMaterial(PLAIN_VERTEX, BED_FRAGMENT)));

    // Stones on it.
    {
      const random = seeded(43);
      const stone = new THREE.IcosahedronGeometry(1, 2);
      const p = stone.attributes.position;
      for (let i = 0; i < p.count; i += 1) {
        const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
        const k = 0.75 + 0.5 * fbm3(x * 1.3 + 3, y * 1.3, z * 1.3);
        p.setXYZ(i, x * k, y * k * 0.6, z * k);
      }
      stone.computeVertexNormals();
      const count = 46;
      const stones = new THREE.InstancedMesh(stone, lakeMaterial(INSTANCED_VERTEX, STONE_FRAGMENT), count);
      const m = new THREE.Matrix4();
      for (let i = 0; i < count; i += 1) {
        const angle = random() * Math.PI * 2;
        const r = 0.3 + random() ** 0.8 * 3.6;
        const x = Math.cos(angle) * r;
        const z = -Math.sin(angle) * r;
        const size = 0.05 + random() ** 2 * 0.3;
        m.compose(
          new THREE.Vector3(x, bedAt(x, z) + size * 0.15, z),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0, random() * 6.3, 0)),
          new THREE.Vector3(size, size * (0.6 + random() * 0.6), size * (0.7 + random() * 0.5)),
        );
        stones.setMatrixAt(i, m);
      }
      inLake(stones);
    }

    // Weed rising from the bed, swaying.
    {
      const random = seeded(47);
      const blade = new THREE.PlaneGeometry(0.035, 1, 1, 10).translate(0, 0.5, 0);
      const p = blade.attributes.position;
      for (let i = 0; i < p.count; i += 1) {
        const y = p.getY(i);
        const twist = y * 2.4;
        const x = p.getX(i) * (1 - 0.6 * y);
        p.setXYZ(i, x * Math.cos(twist), y, x * Math.sin(twist));
      }
      blade.computeVertexNormals();
      this.weeds = new THREE.InstancedMesh(blade, lakeMaterial(WEED_VERTEX, WEED_FRAGMENT, { side: THREE.DoubleSide }), most.weeds);
      const shapes = new Float32Array(most.weeds * 4);
      const m = new THREE.Matrix4();
      for (let i = 0; i < most.weeds; i += 1) {
        const clump = Math.floor(i / 5);
        const angle = clump * 1.7 + 0.4 + (random() - 0.5) * 0.2;
        const r = 0.9 + ((clump * 0.37) % 1) * 2.2 + (random() - 0.5) * 0.15;
        const x = Math.cos(angle) * r + (random() - 0.5) * 0.12;
        const z = -Math.sin(angle) * r + (random() - 0.5) * 0.12;
        const tall = 0.5 + random() * 1.2;
        m.compose(new THREE.Vector3(x, bedAt(x, z) - 0.02, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, random() * 6.3, 0)), new THREE.Vector3(1, tall, 1));
        this.weeds.setMatrixAt(i, m);
        shapes.set([random() * 6.3, random(), 0.6 + random() * 0.6, 0], i * 4);
      }
      blade.setAttribute('aWeed', new THREE.InstancedBufferAttribute(shapes, 4));
      this.weeds.count = made.weeds;
      inLake(this.weeds);
    }

    // The fish.
    {
      const geometry = fishGeometry(THREE);
      this.fishShapes = new THREE.InstancedBufferAttribute(new Float32Array(MOST_FISH * 4), 4);
      this.fishWags = new THREE.InstancedBufferAttribute(new Float32Array(MOST_FISH), 1);
      this.fishShapes.setUsage(THREE.DynamicDrawUsage);
      this.fishWags.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute('aShape', this.fishShapes);
      geometry.setAttribute('aWag', this.fishWags);
      this.fish = new THREE.InstancedMesh(geometry, lakeMaterial(FISH_VERTEX, FISH_FRAGMENT, { side: THREE.DoubleSide }), MOST_FISH);
      this.fish.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.fish.count = 0;
      this.fish.name = 'fish';
      inLake(this.fish);
      // A fish lifted out into the room.
      this.roomFishUniforms = {
        uSkins: this.uniforms.uSkins,
        uShape: { value: new THREE.Vector4(0.2, 0.1, 0, TAIL) },
        uWag: { value: 0 },
        uLightView: { value: new THREE.Vector3(0, 1, 0) },
        uShine: { value: 0.5 },
      };
      this.roomFish = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
        vertexShader: ROOM_FISH_VERTEX,
        fragmentShader: ROOM_FISH_FRAGMENT,
        uniforms: this.roomFishUniforms,
        side: THREE.DoubleSide,
        clipping: true,
        clippingPlanes: [this.roomPlane],
      }));
      this.roomFish.name = 'fish lifted out';
      this.roomFish.frustumCulled = false;
      this.roomFish.visible = false;
      this.root.add(this.roomFish);
      // Its shade on the ice.
      this.shade = new THREE.Mesh(new THREE.CircleGeometry(0.5, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
        map: shadeTexture(THREE),
        color: 0x000000,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }));
      this.shade.renderOrder = 0.5;
      this.shade.visible = false;
      this.root.add(this.shade);
    }

    // Specks in the water.
    {
      const random = seeded(53);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(most.motes * 3), 3));
      const seeds = new Float32Array(most.motes * 4);
      for (let i = 0; i < seeds.length; i += 1) seeds[i] = random();
      geometry.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 4));
      geometry.setDrawRange(0, made.motes);
      this.motes = new THREE.Points(geometry, asLight(THREE, lakeMaterial(MOTE_VERTEX, MOTE_FRAGMENT)));
      inLake(this.motes, 5);
    }

    // The water standing in the hole.
    this.ripples = Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, -100, 0));
    this.nextRipple = 0;
    const water = new THREE.CircleGeometry(HOLE * 0.999, 72).rotateX(-Math.PI / 2).translate(0, WATER_Y, 0);
    inLake(new THREE.Mesh(water, lakeMaterial(PLAIN_VERTEX, WATER_FRAGMENT, { transparent: true, depthWrite: false }, { uRipples: { value: this.ripples } })), 4);

    // The jig and the float, in the lake and (hanging above the hole) in the room.
    const jigShape = jigGeometry(THREE);
    const floatShape = floatGeometry(THREE);
    this.jigUniforms = { uPlace: { value: new THREE.Matrix4() }, uHop: { value: 0 } };
    this.floatUniforms = { uPlace: { value: new THREE.Matrix4() } };
    this.jig = inLake(new THREE.Mesh(jigShape, lakeMaterial(MOVING_VERTEX, JIG_FRAGMENT, {}, this.jigUniforms)));
    this.bob = inLake(new THREE.Mesh(floatShape, lakeMaterial(MOVING_VERTEX, FLOAT_FRAGMENT, {}, this.floatUniforms)));
    this.roomJig = new THREE.Mesh(jigShape, new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.3, metalness: 0.3, emissive: 0x0d1803, clippingPlanes: [this.roomPlane],
    }));
    this.roomBob = new THREE.Mesh(floatShape, new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.25, metalness: 0, clippingPlanes: [this.roomPlane],
    }));
    for (const thing of [this.roomJig, this.roomBob]) {
      thing.castShadow = true;
      thing.frustumCulled = false;
      this.root.add(thing);
    }

    // The line, in the lake and in the room.
    {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(LINE_POINTS * 2 * 3), 3));
      geometry.attributes.position.setUsage(THREE.DynamicDrawUsage);
      const across = new Float32Array(LINE_POINTS * 2);
      for (let i = 0; i < LINE_POINTS; i += 1) across.set([-1, 1], i * 2);
      geometry.setAttribute('aAcross', new THREE.Float32BufferAttribute(across, 1));
      const index = [];
      for (let i = 0; i + 1 < LINE_POINTS; i += 1) index.push(2 * i, 2 * i + 1, 2 * i + 3, 2 * i, 2 * i + 3, 2 * i + 2);
      geometry.setIndex(index);
      this.lineGeometry = geometry;
      this.lineUniforms = { uColour: { value: new THREE.Color(0.86, 0.9, 0.92) }, uOpacity: { value: 0.9 } };
      this.lakeLine = inLake(new THREE.Mesh(geometry, lakeMaterial(LINE_VERTEX, LINE_FRAGMENT, { transparent: true, depthWrite: false, side: THREE.DoubleSide }, this.lineUniforms)), 6);
      this.roomLine = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
        vertexShader: ROOM_LINE_VERTEX,
        fragmentShader: ROOM_LINE_FRAGMENT,
        uniforms: this.lineUniforms,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        clipping: true,
        clippingPlanes: [this.roomPlane],
      }));
      this.roomLine.frustumCulled = false;
      this.roomLine.renderOrder = 6;
      this.root.add(this.roomLine);
      this.linePath = Array.from({ length: LINE_POINTS }, () => new THREE.Vector3());
    }

    // ---------------------------------------------------------------- the rod, held by the phone

    this.rod = makeRod(THREE);
    this.rod.group.visible = false;
    this.rodTurn = 0;

    // What is shown, worked out frame by frame.
    this.jigAt = new THREE.Vector3(0, ICE_TOP + 0.1, 0);
    this.floatAt = new THREE.Vector3(0, WATER_Y, 0);
    this.tip = new THREE.Vector3();
    this.lastHooked = null;
    this.lifted = null;
    this.flop = { next: 2, at: -10 };
    /** How many times a fish on the ice has flopped: the page plays a sound for each. */
    this.flops = 0;
  }

  /** The lake drawn in full, or lighter (fewer chips, weeds and specks; light gathered at fewer points). */
  setDetail(detail) {
    const next = detail === 'lite' ? 'lite' : 'full';
    if (next === this.detail) return;
    this.detail = next;
    const counts = COUNTS[next];
    this.chips.count = counts.chips;
    this.weeds.count = counts.weeds;
    this.motes.geometry.setDrawRange(0, counts.motes);
    for (const material of this.lakeMaterials) {
      material.defines.SAMPLES = counts.samples;
      material.needsUpdate = true;
    }
  }

  /** The shadow's box, as large as the ice at the size it is drawn. */
  fitShadow() {
    const scale = this.root.getWorldScale(new this.THREE.Vector3()).x || 1;
    const shadow = this.sun.shadow;
    const camera = shadow.camera;
    const reach = 0.9 * scale;
    camera.left = -reach;
    camera.right = reach;
    camera.top = reach;
    camera.bottom = -reach;
    camera.near = 0.2 * scale;
    camera.far = 5 * scale;
    camera.updateProjectionMatrix();
    shadow.bias = -0.0006;
    shadow.normalBias = 0.012 * scale;
  }

  /**
   * Everything it draws made ready before it is first shown: every material
   * compiled with the ice's own sky and sun among the scene's lights, its
   * shapes and pictures sent to the graphics chip, and its shadow map drawn,
   * by drawing it once in front of `camera` and taking it away again. Pages
   * do this behind their start screen, after the scene's environment is
   * made, and again after a lost context is given back. Left to the cut, the first frame with the hole stood the page
   * still while about 25 programs were compiled (a quarter to half a second
   * on a laptop's graphics chip; a phone took longer).
   */
  warmUp(renderer, scene, camera) {
    const { THREE } = this;
    const parts = [this.root, this.rod.group, this.roomFish, this.shade, this.jig, this.roomJig, this.bob, this.roomBob];
    const shown = parts.map((part) => part.visible);
    const place = [this.root.position.clone(), this.root.quaternion.clone(), this.root.scale.clone()];
    const rod = [this.rod.group.position.clone(), this.rod.group.quaternion.clone()];
    for (const part of parts) part.visible = true;
    // A step ahead of the camera and below it, as the ice is seen once cut,
    // so that nothing is left out of the drawing for being out of view.
    camera.updateMatrixWorld();
    const ahead = new THREE.Vector3(0, -0.6, -1.4).applyMatrix4(camera.matrixWorld);
    this.root.position.copy(ahead);
    this.root.quaternion.identity();
    this.root.scale.setScalar(1);
    this.rod.group.position.copy(new THREE.Vector3(0.12, -0.2, -0.5).applyMatrix4(camera.matrixWorld));
    this.root.updateMatrixWorld(true);
    this.rod.group.updateMatrixWorld(true);
    this.fitShadow();
    // The other drawing's programs as well (full or lighter), compiled for
    // copies of the lake's materials that are kept, since a program lasts
    // while a material uses it: a slow phone's switch to the lighter
    // drawing, a few seconds after the cut, then compiles nothing.
    for (const copy of this.otherDrawing ?? []) copy.dispose();
    const samples = COUNTS[this.detail === 'full' ? 'lite' : 'full'].samples;
    this.otherDrawing = this.lakeMaterials.map((material) => {
      const copy = material.clone();
      copy.uniforms = material.uniforms;
      copy.defines = { ...material.defines, SAMPLES: samples };
      return copy;
    });
    const users = [];
    this.root.traverse((part) => {
      const which = this.lakeMaterials.indexOf(part.material);
      if (which >= 0) users.push([part, which]);
    });
    try {
      renderer.compile(scene, camera);
      for (const [part, which] of users) part.material = this.otherDrawing[which];
      renderer.compile(scene, camera);
      for (const [part, which] of users) part.material = this.lakeMaterials[which];
      // Drawn without it first: a shadow's programs go by the lights of the
      // frame before, which has none as the ice is cut.
      for (const part of parts) part.visible = false;
      renderer.render(scene, camera);
      for (const part of parts) part.visible = true;
      renderer.render(scene, camera);
      renderer.render(scene, camera);
    } finally {
      for (const [part, which] of users) part.material = this.lakeMaterials[which];
      parts.forEach((part, i) => { part.visible = shown[i]; });
      this.root.position.copy(place[0]);
      this.root.quaternion.copy(place[1]);
      this.root.scale.copy(place[2]);
      this.rod.group.position.copy(rod[0]);
      this.rod.group.quaternion.copy(rod[1]);
      this.root.updateMatrixWorld(true);
      this.rod.group.updateMatrixWorld(true);
      // Nothing of it left on the canvas.
      renderer.clear();
    }
  }

  /** Back to an empty hole, nothing lifted out. */
  reset() {
    this.lifted = null;
    this.lastHooked = null;
    for (const ring of this.ripples) ring.set(0, 0, -100, 0);
    this.roomFish.visible = false;
    this.shade.visible = false;
  }

  /** A ring of waves on the water in the hole. */
  ripple(x, z, strength = 1) {
    this.ripples[this.nextRipple].set(x, z, this.time, strength);
    this.nextRipple = (this.nextRipple + 1) % this.ripples.length;
  }

  /** What has just happened in the game: rings on the water, a fish lifted out or let go. */
  hear(events) {
    for (const event of events) {
      const [x, z] = [this.floatAt.x, this.floatAt.z];
      switch (event.type) {
        case 'plop': this.ripple(x, z, 1); break;
        case 'nibble': this.ripple(x, z, 0.35); break;
        case 'bite': this.ripple(x, z, 0.8); break;
        case 'hooked': this.ripple(x, z, 1); break;
        case 'unhooked': this.ripple(x, z, 0.6); break;
        case 'landed':
          if (this.lastHooked) this.lift(this.lastHooked);
          this.ripple(0, 0, 1);
          break;
        case 'released':
          if (this.lifted) {
            this.lifted.released = this.time;
            this.lifted.from = this.lifted.at.clone();
          }
          break;
        default:
          break;
      }
    }
  }

  /** A hooked fish coming up out of the hole. */
  lift(hooked) {
    const THREE = this.THREE;
    const kind = SPECIES_BY_ID[hooked.kind];
    this.lifted = {
      kind,
      index: kind.index,
      length: hooked.length,
      start: this.time,
      from: new THREE.Vector3(hooked.x, hooked.y, hooked.z),
      at: new THREE.Vector3(hooked.x, hooked.y, hooked.z),
      heading: hooked.heading ?? 0,
      startHeading: hooked.heading ?? 0,
      pitch: 0,
      roll: 0,
      wag: 0,
      lift: 0,
      released: null,
      // The way from the hole's middle it is laid, in radians from +x towards -z.
      towards: this.layingWay(),
    };
    this.flop = { next: this.time + 1.4, at: -10 };
  }

  /**
   * Where the fish lifted out is and how it lies, by the time: hanging from
   * the line as it comes up out of the hole, swung onto the ice and laid on
   * its side, flopping now and then; let go, slid back into the hole and
   * gone down.
   */
  placeLifted(phase, phaseTime) {
    const THREE = this.THREE;
    const fish = this.lifted;
    if (!fish) return;
    const { kind, length } = fish;
    const look = kind.look;
    const age = this.time - fish.start;
    const hang = new THREE.Vector3(0, ICE_TOP + 0.22 + length * 0.5, 0);
    const lying = this.layingPlace(fish);
    if (fish.released !== null) {
      const t = (this.time - fish.released) / RELEASE_S;
      if (t >= 1) {
        this.lifted = null;
        return;
      }
      // Slid to the hole's middle, then tipped nose first into it and down.
      const slide = smoothstep(0, 0.35, t);
      const sink = smoothstep(0.3, 1, t);
      fish.at.lerpVectors(fish.from, new THREE.Vector3(0, ICE_TOP + look.width * length * 0.5, 0), slide);
      fish.at.y -= sink * (0.25 + length * 1.4);
      fish.pitch = -1.2 * sink;
      fish.roll = (Math.PI / 2) * (1 - smoothstep(0.1, 0.5, t));
      fish.heading = lying.heading;
      fish.wag += 0.35;
      return;
    }
    const lifting = phase === 'landing' ? clamp(phaseTime / LIFT_S, 0, 1) : 1;
    const laying = phase === 'landed' ? clamp(phaseTime / LAY_S, 0, 1) : 0;
    // Up out of the water, slowing as it comes.
    const up = 1 - (1 - lifting) ** 2;
    const hanging = new THREE.Vector3().lerpVectors(fish.from, hang, up);
    if (laying < 1) {
      fish.at.copy(hanging).lerp(lying.at, smoothstep(0, 1, laying));
      fish.at.y += Math.sin(Math.PI * laying) * 0.08;
      fish.pitch = mix(mix(0.4, Math.PI / 2 - 0.08, smoothstep(0, 0.6, lifting)), 0, smoothstep(0, 1, laying));
      fish.roll = (Math.PI / 2) * smoothstep(0.2, 1, laying);
      const spin = fish.startHeading + age * 0.9;
      fish.heading = spin + turnBy(spin, lying.heading) * smoothstep(0, 1, laying);
      fish.wag += 0.55 + 0.25 * Math.sin(age * 9);
    } else {
      // On the ice, now and then a flop, less often as it tires.
      fish.at.copy(lying.at);
      fish.heading = lying.heading;
      fish.pitch = 0;
      fish.roll = Math.PI / 2;
      if (this.time > this.flop.next) {
        this.flop.at = this.time;
        this.flop.next = this.time + 2.2 + Math.random() * 3 + age * 0.15;
        this.flops += 1;
      }
      const f = (this.time - this.flop.at) / 0.45;
      if (f >= 0 && f < 1) {
        fish.at.y += Math.sin(Math.PI * f) * 0.035 * Math.min(1, 0.4 + length);
        fish.roll = Math.PI / 2 - Math.sin(Math.PI * f) * 0.35;
        fish.wag += 0.9;
      } else {
        fish.wag += 0.02;
      }
    }
  }

  /** The way a fish lifted out now would be laid: away from the eye, a little to its right. */
  layingWay() {
    const eye = this.uniforms.uEye.value;
    const away = Math.hypot(eye.x, eye.z) > 0.05 ? Math.atan2(eye.z, -eye.x) : Math.PI / 2;
    return away + LAID_ASIDE;
  }

  /** Where a fish lifted out lies on the ice: beside the hole, round it, its back to the hole. */
  layingPlace(fish) {
    const { kind, length, towards } = fish;
    const r = HOLE + 0.035 + kind.look.height * length * 0.55;
    const x = Math.cos(towards) * r;
    const z = -Math.sin(towards) * r;
    return {
      at: new this.THREE.Vector3(x, ICE_TOP + 0.007 * snowAt(x, z) + kind.look.width * length * 0.5 + 0.002, z),
      // Along the circle round the hole.
      heading: towards - Math.PI / 2,
    };
  }

  /** A fish's matrix in the hole's metres: its middle at `at`, turned by its heading, pitch and roll, `length` long. */
  fishMatrix(target, at, heading, pitch, roll, length) {
    const THREE = this.THREE;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-pitch, heading + Math.PI / 2, roll, 'YXZ'));
    return target.compose(at, q, new THREE.Vector3(length, length, length));
  }

  /** Where a fish's mouth is, as placed by `fishMatrix`. */
  mouthOf(matrix, kind) {
    return new this.THREE.Vector3(0, -0.02 * kind.look.height, 0.5).applyMatrix4(matrix);
  }

  /**
   * Draw the game as it stands. `camera` is the one drawn from (its world
   * matrix up to date), `game` the `Fishing`, `pointer` a headset's
   * controller ray to hold the rod by, or null on a phone.
   */
  update(dt, { camera, renderer, game, pointer = null, rodShown = true }) {
    const THREE = this.THREE;
    this.time += dt;
    this.uniforms.uTime.value = this.time;
    this.root.updateMatrixWorld(true);
    const world = this.root.matrixWorld;
    const scale = this.root.getWorldScale(new THREE.Vector3()).x || 1;
    const up = new THREE.Vector3(0, 1, 0).transformDirection(world);
    const mouth = new THREE.Vector3(0, MOUTH_Y, 0).applyMatrix4(world);
    this.roomPlane.setFromNormalAndCoplanarPoint(up, mouth);
    this.lakePlane.setFromNormalAndCoplanarPoint(up.clone().negate(), mouth);
    this.inverse.copy(world).invert();
    const eyeWorld = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
    const eye = this.uniforms.uEye.value.copy(eyeWorld).applyMatrix4(this.inverse);
    const buffer = renderer.getDrawingBufferSize(new THREE.Vector2());
    const focal = camera.projectionMatrix.elements[5] || 1.7;
    this.uniforms.uPixels.value = (buffer.y / 2) * focal * scale;
    const pixel = 2 / (focal * Math.max(1, buffer.y));

    const state = game.state();
    const { phase } = state;
    if (state.hooked) {
      const fish = game.hooked && game.hooked.fish;
      this.lastHooked = { ...state.hooked, heading: fish ? fish.heading : 0 };
    }

    // The fish in the lake.
    const m = new THREE.Matrix4();
    let n = 0;
    let hookedMatrix = null;
    for (const fish of game.swimmers) {
      if (fish.gone || n >= MOST_FISH - 1) continue;
      const kind = SPECIES[fish.kind];
      this.fishMatrix(m, new THREE.Vector3(fish.x, fish.y, fish.z), fish.heading, fish.pitch, 0, fish.length);
      this.fish.setMatrixAt(n, m);
      this.fishShapes.setXYZW(n, kind.look.height, kind.look.width, fish.kind, TAIL * (fish.state === 'hooked' ? 1.6 : 1));
      this.fishWags.setX(n, fish.wag);
      if (fish.state === 'hooked') hookedMatrix = m.clone();
      n += 1;
    }
    this.placeLifted(phase, state.phaseTime);
    let liftedMatrix = null;
    const lifted = this.lifted;
    if (lifted) {
      liftedMatrix = this.fishMatrix(new THREE.Matrix4(), lifted.at, lifted.heading, lifted.pitch, lifted.roll, lifted.length);
      this.fish.setMatrixAt(n, liftedMatrix);
      this.fishShapes.setXYZW(n, lifted.kind.look.height, lifted.kind.look.width, lifted.index, TAIL * 1.8);
      this.fishWags.setX(n, lifted.wag);
      n += 1;
      // And in the room.
      this.roomFish.visible = true;
      this.roomFish.matrixAutoUpdate = false;
      this.roomFish.matrix.copy(liftedMatrix);
      this.roomFish.matrixWorldNeedsUpdate = true;
      this.roomFishUniforms.uShape.value.set(lifted.kind.look.height, lifted.kind.look.width, lifted.index, TAIL * 1.8);
      this.roomFishUniforms.uWag.value = lifted.wag;
      this.roomFishUniforms.uShine.value = lifted.kind.look.shine ?? 0.5;
      const toSun = new THREE.Vector3().setFromMatrixPosition(this.sun.matrixWorld).sub(new THREE.Vector3().setFromMatrixPosition(this.sun.target.matrixWorld)).normalize();
      this.roomFishUniforms.uLightView.value.copy(toSun).transformDirection(camera.matrixWorldInverse);
      // Its shade, on the ice once it is off the hole.
      const off = Math.hypot(lifted.at.x, lifted.at.z) - HOLE;
      const above = lifted.at.y - ICE_TOP;
      this.shade.visible = off > 0;
      this.shade.position.set(lifted.at.x, ICE_TOP + 0.0015 + 0.007 * snowAt(lifted.at.x, lifted.at.z), lifted.at.z);
      this.shade.rotation.y = lifted.heading + Math.PI / 2;
      this.shade.scale.set(lifted.kind.look.height * lifted.length * 1.6 + 0.02, 1, lifted.length * 0.95);
      this.shade.material.opacity = 0.45 * smoothstep(0, 0.06, off) * clamp(1 - above * 4, 0, 1);
    } else {
      this.roomFish.visible = false;
      this.shade.visible = false;
    }
    this.fish.count = n;
    this.fish.instanceMatrix.needsUpdate = true;
    this.fishShapes.needsUpdate = true;
    this.fishWags.needsUpdate = true;

    // The rod, then the line from its tip.
    const tension = phase === 'fighting' ? clamp(state.tension, 0, 1.4) : 0;
    this.rod.group.visible = rodShown;
    const tipWorld = this.placeRod({ camera, pointer, scale, up, dt, state, tension });
    this.tip.copy(tipWorld).applyMatrix4(this.inverse);

    // Where the jig and the float are, and the line's way through them.
    const idle = phase === 'idle' || phase === 'snapped';
    const hanging = this.tip.clone().add(new THREE.Vector3(0, -0.2, 0));
    const t = this.time;
    let jigTarget;
    let floatOn = false;
    if (phase === 'idle') {
      jigTarget = hanging;
    } else if (phase === 'sinking' || phase === 'waiting' || phase === 'raising') {
      const hop = state.jigHop * 0.05;
      jigTarget = new THREE.Vector3(state.jigX, Math.min(state.jigY + hop, WATER_Y - 0.03), state.jigZ);
      floatOn = true;
    } else {
      jigTarget = this.jigAt.clone();
    }
    // The jig falls quickly to where it should be; once in the water it follows the game.
    const inWater = this.jigAt.y < WATER_Y;
    const follow = idle ? 10 : inWater ? 14 : 7;
    this.jigAt.lerp(jigTarget, Math.min(1, dt * follow));
    if (idle && this.jigAt.distanceTo(jigTarget) > 0.6) this.jigAt.copy(jigTarget);
    // The float rides on the water where the line goes in.
    const bob = 0.0018 * Math.sin(t * 2.1) + 0.0012 * Math.sin(t * 3.3 + 1);
    const twitch = state.twitch * 0.005 * Math.sin(t * 43);
    const pulled = phase === 'fighting' ? clamp(state.tension, 0, 1) * 0.03 : 0;
    this.floatAt.set(this.jigAt.x * 0.4, WATER_Y + bob + twitch - state.dip * 0.032 - pulled, this.jigAt.z * 0.4);
    // Going in: the float rides above the jig until it reaches the water.
    if (floatOn && this.jigAt.y > WATER_Y - 0.076) this.floatAt.set(this.jigAt.x, Math.max(this.floatAt.y, this.jigAt.y + 0.076), this.jigAt.z);

    const path = [];
    const sagged = (a, b, sag, steps) => {
      for (let i = 1; i <= steps; i += 1) {
        const f = i / steps;
        path.push(new THREE.Vector3().lerpVectors(a, b, f).add(new THREE.Vector3(0, -4 * sag * f * (1 - f), 0)));
      }
    };
    path.push(this.tip.clone());
    let showJig = true;
    let showFloat = true;
    if (phase === 'snapped') {
      // A broken end, curled, hanging from the tip.
      const end = this.tip.clone().add(new THREE.Vector3(0.03, -0.22, 0.02));
      sagged(this.tip, end, 0.03, 12);
      showJig = false;
      showFloat = false;
    } else if (phase === 'idle') {
      // Hanging from the tip: the float on it, the jig at its end.
      sagged(this.tip, this.jigAt, 0.002, 10);
      this.floatAt.copy(this.tip).lerp(this.jigAt, 0.62);
    } else if (phase === 'fighting' && hookedMatrix) {
      const kind = SPECIES_BY_ID[state.hooked.kind];
      const end = this.mouthOf(hookedMatrix, kind);
      const outward = new THREE.Vector2(end.x, end.z);
      const reach = outward.length();
      if (reach > 1e-6) outward.multiplyScalar(1 / reach);
      const w = new THREE.Vector3(outward.x * Math.min(reach, HOLE * 0.45), this.floatAt.y, outward.y * Math.min(reach, HOLE * 0.45));
      this.floatAt.copy(w);
      const below = new THREE.Vector3(outward.x * Math.min(reach, HOLE * 0.8), ICE_BOTTOM, outward.y * Math.min(reach, HOLE * 0.8));
      const slack = Math.max(0, 0.05 * (1 - clamp(state.tension, 0, 1) * 2.2));
      sagged(this.tip, w, slack, 14);
      if (end.y < ICE_BOTTOM && reach > HOLE * 0.5) {
        sagged(w, below, 0, 4);
        sagged(below, end, slack * 2, 16);
      } else {
        sagged(w, end, slack, 20);
      }
      this.jigAt.copy(end);
      showJig = false;
    } else if (lifted && (phase === 'landing' || phase === 'landed') && liftedMatrix) {
      const end = this.mouthOf(liftedMatrix, lifted.kind);
      sagged(this.tip, end, phase === 'landed' ? 0.05 : 0.0, 24);
      this.jigAt.copy(end);
      showJig = false;
      showFloat = false;
    } else if (floatOn || phase === 'fighting' || phase === 'landing') {
      const slack = phase === 'waiting' ? 0.02 : 0.01;
      sagged(this.tip, this.floatAt, slack, 16);
      sagged(this.floatAt, this.jigAt, 0, 18);
    } else {
      sagged(this.tip, this.jigAt, 0.01, 18);
    }
    this.buildLine(path, eye, pixel);

    // The jig and the float, each in the lake and in the room (clipped at the mouth either way).
    this.jig.position.copy(this.jigAt);
    this.jig.visible = showJig;
    this.roomJig.position.copy(this.jigAt);
    this.roomJig.visible = showJig;
    this.jigUniforms.uHop.value = state.jigHop;
    this.bob.position.copy(this.floatAt);
    this.bob.rotation.set(state.twitch * 0.25 * Math.sin(t * 31), 0, state.dip * 0.5);
    this.bob.visible = showFloat;
    this.roomBob.position.copy(this.floatAt);
    this.roomBob.rotation.copy(this.bob.rotation);
    this.roomBob.visible = showFloat;
    for (const thing of [this.jig, this.bob]) {
      thing.updateMatrix();
      thing.material.uniforms.uPlace.value.copy(thing.matrix);
    }
  }

  /**
   * The rod, held where the phone is: from below the bottom right of the
   * view up towards a point above the hole; on a headset in the controller,
   * along its ray. It bends with the line's tension. Gives where its tip is,
   * in the world.
   */
  placeRod({ camera, pointer, scale, up, dt, state, tension }) {
    const THREE = this.THREE;
    const rod = this.rod;
    const holeWorld = new THREE.Vector3(0, ICE_TOP, 0).applyMatrix4(this.root.matrixWorld);
    let butt;
    let along;
    let length = ROD_LENGTH * scale;
    if (pointer) {
      butt = new THREE.Vector3().fromArray(pointer.origin);
      along = new THREE.Vector3().fromArray(pointer.direction).normalize();
    } else {
      const e = camera.matrixWorld.elements;
      const right = new THREE.Vector3(e[0], e[1], e[2]).normalize();
      const upward = new THREE.Vector3(e[4], e[5], e[6]).normalize();
      const ahead = new THREE.Vector3(-e[8], -e[9], -e[10]).normalize();
      const eye = new THREE.Vector3(e[12], e[13], e[14]);
      butt = eye.clone().addScaledVector(right, 0.12 * scale).addScaledVector(upward, -0.19 * scale).addScaledVector(ahead, 0.15 * scale);
      const target = holeWorld.clone().addScaledVector(up, 0.3 * scale);
      along = target.clone().sub(butt);
      const far = along.length();
      along.normalize();
      length = clamp(far * 0.85, 0.25 * scale, ROD_LENGTH * scale);
    }
    // It bends towards where the line goes in, as far as the line pulls.
    const straightTip = butt.clone().addScaledVector(along, length);
    const towards = holeWorld.clone().sub(straightTip);
    const bendWay = towards.clone().addScaledVector(along, -towards.dot(along));
    if (bendWay.lengthSq() > 1e-10) bendWay.normalize();
    const shake = state.strain > 0 ? Math.sin(this.time * 37) * 0.012 * clamp(state.strain, 0, 1) : 0;
    const nod = state.twitch * 0.01 * Math.sin(this.time * 29) + (state.phase === 'waiting' ? state.dip * 0.02 : 0);
    const bend = length * (0.26 * Math.min(1.2, tension) + shake + nod);
    const tip = straightTip.addScaledVector(along, -0.12 * bend).addScaledVector(bendWay, bend);
    const control = butt.clone().addScaledVector(along, length * 0.6);
    // The reel turns as line comes in.
    this.rodTurn += dt * (state.reel / LINE_PER_TURN) * Math.PI * 2;
    rod.place(butt, control, tip, along, scale, this.rodTurn);
    return tip;
  }

  /** The line as a ribbon facing the eye, at least a pixel and a half wide. */
  buildLine(path, eye, pixel) {
    const THREE = this.THREE;
    // Resampled to the ribbon's points, evenly along its length.
    const lengths = [0];
    for (let i = 1; i < path.length; i += 1) lengths.push(lengths[i - 1] + path[i].distanceTo(path[i - 1]));
    const total = Math.max(1e-6, lengths[lengths.length - 1]);
    let k = 1;
    for (let i = 0; i < LINE_POINTS; i += 1) {
      const s = (i / (LINE_POINTS - 1)) * total;
      while (k < path.length - 1 && lengths[k] < s) k += 1;
      const f = (s - lengths[k - 1]) / Math.max(1e-9, lengths[k] - lengths[k - 1]);
      this.linePath[i].lerpVectors(path[k - 1], path[k], clamp(f, 0, 1));
    }
    const position = this.lineGeometry.attributes.position;
    const tangent = new THREE.Vector3();
    const side = new THREE.Vector3();
    const toEye = new THREE.Vector3();
    for (let i = 0; i < LINE_POINTS; i += 1) {
      const p = this.linePath[i];
      tangent.subVectors(this.linePath[Math.min(LINE_POINTS - 1, i + 1)], this.linePath[Math.max(0, i - 1)]);
      toEye.subVectors(eye, p);
      const distance = toEye.length();
      side.crossVectors(tangent, toEye);
      if (side.lengthSq() < 1e-14) side.set(1, 0, 0);
      side.normalize().multiplyScalar(Math.max(0.0006, distance * pixel * 0.75));
      position.setXYZ(2 * i, p.x - side.x, p.y - side.y, p.z - side.z);
      position.setXYZ(2 * i + 1, p.x + side.x, p.y + side.y, p.z + side.z);
    }
    position.needsUpdate = true;
  }

  /** Where the float is in the world: for tests and the page's words. */
  floatInWorld(target = new this.THREE.Vector3()) {
    return target.copy(this.floatAt).applyMatrix4(this.root.matrixWorld);
  }
}

// ------------------------------------------------------------------ the small things

/** The turn from one heading to another, from -π to π. */
function turnBy(from, to) {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** The jig: a bead of lead with a hook under it, its middle at the origin. Coloured by its vertices for the room's copy. */
function jigGeometry(THREE) {
  const head = new THREE.SphereGeometry(0.0062, 14, 10).scale(1, 1.15, 1);
  const hook = new THREE.TorusGeometry(0.0055, 0.0007, 5, 12, Math.PI * 1.3).rotateZ(Math.PI * 0.95).translate(0.0012, -0.0095, 0);
  const shank = new THREE.CylinderGeometry(0.0007, 0.0007, 0.008, 5).translate(0, -0.006, 0);
  const parts = [[head, [0.62, 0.92, 0.18]], [hook, [0.72, 0.74, 0.76]], [shank, [0.72, 0.74, 0.76]]];
  return merge(THREE, parts);
}

/** The float: a little spindle, red above its middle and white below, its middle at the origin. */
function floatGeometry(THREE) {
  const points = [];
  for (let i = 0; i <= 16; i += 1) {
    const t = i / 16;
    const y = -0.016 + t * 0.03;
    const r = 0.0095 * Math.sin(Math.PI * Math.min(1, t * 1.05)) ** 0.8 + 0.0006;
    points.push(new THREE.Vector2(r, y));
  }
  const body = new THREE.LatheGeometry(points, 18);
  const stem = new THREE.CylinderGeometry(0.0012, 0.0012, 0.012, 6).translate(0, 0.019, 0);
  const geometry = merge(THREE, [[body, null], [stem, [0.86, 0.09, 0.06]]]);
  const position = geometry.attributes.position;
  const colour = geometry.attributes.color;
  for (let i = 0; i < position.count; i += 1) {
    if (position.getY(i) < 0.014) colour.setXYZ(i, ...(position.getY(i) >= 0 ? [0.86, 0.09, 0.06] : [0.9, 0.9, 0.86]));
  }
  return geometry;
}

/** Geometries put into one, each coloured (where a colour is given) by its vertices. */
function merge(THREE, parts) {
  const position = [];
  const normal = [];
  const colour = [];
  const index = [];
  for (const [geometry, rgbOf] of parts) {
    const g = geometry.index ? geometry : geometry;
    const first = position.length / 3;
    const p = g.attributes.position;
    const n = g.attributes.normal;
    for (let i = 0; i < p.count; i += 1) {
      position.push(p.getX(i), p.getY(i), p.getZ(i));
      normal.push(n.getX(i), n.getY(i), n.getZ(i));
      colour.push(...(rgbOf || [1, 1, 1]));
    }
    if (g.index) for (let i = 0; i < g.index.count; i += 1) index.push(first + g.index.getX(i));
    else for (let i = 0; i < p.count; i += 1) index.push(first + i);
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  merged.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
  merged.setIndex(index);
  return merged;
}

/** A soft round shade, dark in the middle. */
function shadeTexture(THREE) {
  const canvas = canvasOf(64);
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255, 255, 255, 1)');
  g.addColorStop(0.55, 'rgba(255, 255, 255, 0.55)');
  g.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const texture = pictureTexture(THREE, canvas);
  texture.format = THREE.RGBAFormat;
  // The material is black: this picture is only how much it shades.
  return texture;
}

/** A skimmer for the slush: a steel scoop with holes in it, on a handle with a red grip, lying flat. */
function skimmer(THREE) {
  const group = new THREE.Group();
  group.name = 'skimmer';
  const steel = new THREE.MeshStandardMaterial({ color: 0x8d949a, metalness: 0.85, roughness: 0.34 });
  const holes = canvasOf(128);
  {
    const ctx = holes.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#000';
    for (let ring = 1; ring <= 4; ring += 1) {
      const count = ring * 7;
      for (let i = 0; i < count; i += 1) {
        const a = (i / count) * Math.PI * 2 + ring;
        const r = ring * 13;
        ctx.beginPath();
        ctx.arc(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, 3.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.beginPath();
    ctx.arc(64, 64, 3.6, 0, Math.PI * 2);
    ctx.fill();
  }
  const alpha = pictureTexture(THREE, holes);
  const bowlMaterial = new THREE.MeshStandardMaterial({ color: 0x9aa1a7, metalness: 0.85, roughness: 0.3, alphaMap: alpha, alphaTest: 0.5, side: THREE.DoubleSide });
  // The scoop, its uv laid on from above, so that the holes are round.
  const profile = [];
  for (let i = 0; i <= 10; i += 1) {
    const t = i / 10;
    profile.push(new THREE.Vector2(0.065 * t, 0.018 * t * t));
  }
  const bowl = new THREE.LatheGeometry(profile, 32);
  const uv = bowl.attributes.uv;
  const p = bowl.attributes.position;
  for (let i = 0; i < p.count; i += 1) uv.setXY(i, 0.5 + p.getX(i) / 0.135, 0.5 + p.getZ(i) / 0.135);
  const scoop = new THREE.Mesh(bowl, bowlMaterial);
  scoop.castShadow = true;
  scoop.receiveShadow = true;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.0025, 6, 40).rotateX(Math.PI / 2).translate(0, 0.018, 0), steel);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.3, 10).rotateZ(Math.PI / 2).translate(0.215, 0.012, 0), steel);
  const grip = new THREE.Mesh(
    new THREE.CylinderGeometry(0.011, 0.0105, 0.13, 14).rotateZ(Math.PI / 2).translate(0.42, 0.012, 0),
    new THREE.MeshStandardMaterial({ color: 0xb0261e, roughness: 0.62, metalness: 0 }),
  );
  for (const part of [rim, shaft, grip]) {
    part.castShadow = true;
    part.receiveShadow = true;
  }
  group.add(scoop, rim, shaft, grip);
  // Lying on the ice: the grip on it, the scoop's rim on it.
  group.rotation.order = 'YXZ';
  return group;
}

/**
 * The rod as one tube bent along a curve, rebuilt each frame (cork grip,
 * reel seat, the blank, a red tip), and its reel under the seat, whose
 * crank turns as line comes in.
 */
function makeRod(THREE) {
  const group = new THREE.Group();
  group.name = 'rod';
  const stations = [0, 0.015, 0.06, 0.12, 0.159, 0.161, 0.2, 0.239, 0.241, 0.3, 0.38, 0.46, 0.54, 0.62, 0.7, 0.78, 0.86, 0.93, 0.959, 0.961, 0.985, 1];
  const sides = 9;
  const radius = (t) => {
    if (t < 0.16) return 0.0105 * (t < 0.015 ? 0.8 + 13 * t : 1);
    if (t < 0.24) return 0.0072;
    return 0.0048 - (t - 0.24) * 0.0047;
  };
  const colourAt = (t) => (t < 0.16 ? ROD_COLOURS.cork : t < 0.24 ? ROD_COLOURS.seat : t > 0.96 ? ROD_COLOURS.tip : ROD_COLOURS.blank);
  const count = stations.length * (sides + 1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3));
  const colours = [];
  for (const t of stations) for (let i = 0; i <= sides; i += 1) colours.push(...colourAt(t));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  const index = [];
  for (let s = 0; s + 1 < stations.length; s += 1) {
    for (let i = 0; i < sides; i += 1) {
      const a = s * (sides + 1) + i;
      const b = a + sides + 1;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  geometry.setIndex(index);
  geometry.attributes.position.setUsage(THREE.DynamicDrawUsage);
  geometry.attributes.normal.setUsage(THREE.DynamicDrawUsage);
  const blank = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.15 }));
  blank.frustumCulled = false;
  group.add(blank);

  // The reel: a spool on its side under the seat, a crank on it.
  const reel = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x5c6470, metalness: 0.75, roughness: 0.35 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x15171b, metalness: 0.3, roughness: 0.5 });
  const spool = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.02, 24).rotateZ(Math.PI / 2), metal);
  spool.position.set(0, 0.032, 0);
  const foot = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.02, 0.03), dark);
  foot.position.set(0, 0.014, 0);
  const crank = new THREE.Group();
  crank.position.set(0.013, 0.032, 0);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.034, 0.006).translate(0, 0.012, 0), dark);
  const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.011, 12).rotateZ(Math.PI / 2).translate(0.006, 0.026, 0), dark);
  crank.add(arm, knob);
  reel.add(spool, foot, crank);
  group.add(reel);

  const points = stations.map(() => new THREE.Vector3());
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const sideA = new THREE.Vector3();
  const sideB = new THREE.Vector3();
  const bezier = (target, p0, p1, p2, t) => target.set(0, 0, 0)
    .addScaledVector(p0, (1 - t) * (1 - t)).addScaledVector(p1, 2 * t * (1 - t)).addScaledVector(p2, t * t);
  const place = (butt, control, tip, along, scale, turn) => {
    const position = geometry.attributes.position;
    const normal = geometry.attributes.normal;
    // A side that stays level: across the rod and the world's up.
    sideA.crossVectors(along, new THREE.Vector3(0, 1, 0));
    if (sideA.lengthSq() < 1e-6) sideA.set(1, 0, 0);
    sideA.normalize();
    stations.forEach((t, s) => {
      bezier(points[s], butt, control, tip, t);
      bezier(a, butt, control, tip, Math.max(0, t - 0.01));
      bezier(b, butt, control, tip, Math.min(1, t + 0.01));
      tangent.subVectors(b, a).normalize();
      const across = sideA.clone().addScaledVector(tangent, -sideA.dot(tangent)).normalize();
      sideB.crossVectors(tangent, across).normalize();
      const r = radius(t) * scale;
      for (let i = 0; i <= sides; i += 1) {
        const angle = (i / sides) * Math.PI * 2;
        const nx = across.x * Math.cos(angle) + sideB.x * Math.sin(angle);
        const ny = across.y * Math.cos(angle) + sideB.y * Math.sin(angle);
        const nz = across.z * Math.cos(angle) + sideB.z * Math.sin(angle);
        const k = s * (sides + 1) + i;
        position.setXYZ(k, points[s].x + nx * r, points[s].y + ny * r, points[s].z + nz * r);
        normal.setXYZ(k, nx, ny, nz);
      }
    });
    position.needsUpdate = true;
    normal.needsUpdate = true;
    // The reel hangs under the seat, its spool's axis across the rod.
    bezier(a, butt, control, tip, 0.2);
    bezier(b, butt, control, tip, 0.21);
    tangent.subVectors(b, a).normalize();
    const across = sideA.clone().addScaledVector(tangent, -sideA.dot(tangent)).normalize();
    // Its y is the way below the rod: x across, z along it, right-handed.
    const below = new THREE.Vector3().crossVectors(tangent, across).normalize();
    reel.position.copy(a);
    reel.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(across, below, tangent));
    reel.scale.setScalar(scale);
    crank.rotation.x = -turn;
  };
  return { group, place };
}

// ------------------------------------------------------------------ the outline to aim with

/**
 * The ice's outline and the hole's, flat on the floor, its front +z (the
 * side the rod is held from): dashed where the floor is only assumed.
 */
export function iceOutline(THREE, { dashed = false, colour = 0xeef0ff } = {}) {
  const group = new THREE.Group();
  group.name = dashed ? 'outline, dashed' : 'outline';
  const material = new THREE.MeshBasicMaterial({ color: colour, side: THREE.DoubleSide, transparent: true, opacity: 0.85, depthWrite: false });
  const position = [];
  const index = [];
  const ring = (radiusAt, width) => {
    const steps = 480;
    const points = [];
    for (let i = 0; i <= steps; i += 1) {
      const angle = (i / steps) * Math.PI * 2;
      const r = radiusAt(angle);
      points.push([Math.cos(angle) * r, -Math.sin(angle) * r]);
    }
    const lengths = [0];
    for (let i = 1; i < points.length; i += 1) lengths.push(lengths[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
    const total = lengths[lengths.length - 1];
    const strip = (from, to) => {
      const first = position.length / 3;
      let made = 0;
      for (let i = 0; i < points.length; i += 1) {
        if (lengths[i] < from - 1e-9 || lengths[i] > to + 1e-9) continue;
        const [x, z] = points[i];
        const [px, pz] = points[Math.max(0, i - 1)];
        const [qx, qz] = points[Math.min(points.length - 1, i + 1)];
        const [dx, dz] = [qx - px, qz - pz];
        const l = Math.hypot(dx, dz) || 1;
        const [nx, nz] = [-dz / l, dx / l];
        position.push(x - (nx * width) / 2, 0, z - (nz * width) / 2, x + (nx * width) / 2, 0, z + (nz * width) / 2);
        if (made) {
          const k = first + 2 * (made - 1);
          index.push(k, k + 1, k + 3, k, k + 3, k + 2);
        }
        made += 1;
      }
    };
    if (dashed) {
      const count = Math.max(1, Math.round(total / 0.07));
      const step = total / count;
      for (let i = 0; i < count; i += 1) strip(i * step, i * step + step * 0.55);
    } else {
      strip(0, total);
    }
  };
  ring(edgeRadius, 0.012);
  ring(() => HOLE, 0.009);
  const outline = new THREE.BufferGeometry();
  outline.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  outline.setIndex(index);
  group.add(new THREE.Mesh(outline, material));
  if (!dashed) {
    const fill = new THREE.Mesh(
      new THREE.RingGeometry(HOLE, PATCH, 64).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: colour, side: THREE.DoubleSide, transparent: true, opacity: 0.12, depthWrite: false }),
    );
    group.add(fill);
  }
  for (const part of group.children) part.renderOrder = 5;
  return group;
}

// ------------------------------------------------------------------ the sounds

/**
 * The lake's sounds, made as they are played (Web Audio), nothing
 * recorded: wind over the ice and now and then the ice booming far off,
 * the jig's plop, a nibble's tick, a bite's bloop, the strike, the reel's
 * clicks and the drag's buzz as a fish takes line, the line snapping, the
 * hook coming free, a fish landed with a splash and flopping on the ice, a
 * chime for a kind new to the log and a flourish for a record. The live
 * context is made and resumed from a tap (`wake`); `new IcewellSounds(context)`
 * plays into another, such as an `OfflineAudioContext`.
 */
export class IcewellSounds {
  constructor(context = null) {
    this.on = true;
    this.context = null;
    this.live = !context;
    this.reelPhase = 0;
    this.dragPhase = 0;
    this.nextBoom = 18;
    this.wind = null;
    if (context) this.attach(context);
  }

  attach(context) {
    this.context = context;
    const length = context.sampleRate * 2;
    this.noise = context.createBuffer(1, length, context.sampleRate);
    const data = this.noise.getChannelData(0);
    const random = seeded(5);
    let low = 0;
    for (let i = 0; i < length; i += 1) {
      const white = random() * 2 - 1;
      low = 0.97 * low + 0.03 * white;
      data[i] = 0.55 * white + 2.2 * low;
    }
    this.out = context.createGain();
    this.out.gain.value = 0.8;
    const squeeze = context.createDynamicsCompressor();
    squeeze.threshold.value = -14;
    squeeze.ratio.value = 4;
    squeeze.attack.value = 0.004;
    squeeze.release.value = 0.2;
    this.out.connect(squeeze).connect(context.destination);
    this.random = seeded(13);
  }

  /** From a tap: browsers let sound begin only then. */
  wake() {
    if (!this.live) return;
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    if (!this.context) this.attach(new Context());
    if (this.context.state === 'suspended') this.context.resume();
  }

  /** Whether a sound played now would be heard. */
  get ready() {
    return Boolean(this.on && this.context && (!this.live || this.context.state === 'running'));
  }

  /** A sound for `kind`, as loud as `strength` (0 to 1), at `when` on the context's clock. */
  play(kind, strength = 1, when = null) {
    if (!this.ready) return;
    const ctx = this.context;
    const now = when ?? ctx.currentTime;
    const out = ctx.createGain();
    out.gain.value = Math.min(1, Math.max(0.05, strength));
    out.connect(this.out);
    const make = SOUNDS[kind];
    if (make) make({ ctx, now, out, noise: this.noise, random: this.random });
  }

  /** The wind over the ice, while the ice is out (and the sounds are on). */
  setWind(on) {
    const want = Boolean(on && this.ready);
    if (want === Boolean(this.wind)) return;
    if (!want) {
      const { source, gain } = this.wind;
      const ctx = this.context;
      gain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.3);
      source.stop(ctx.currentTime + 1.5);
      this.wind = null;
      return;
    }
    const ctx = this.context;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 420;
    band.Q.value = 0.7;
    const sway = ctx.createOscillator();
    sway.frequency.value = 0.07;
    const swayDepth = ctx.createGain();
    swayDepth.gain.value = 180;
    sway.connect(swayDepth).connect(band.frequency);
    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    gain.gain.setTargetAtTime(0.05, ctx.currentTime, 1.2);
    const gust = ctx.createOscillator();
    gust.frequency.value = 0.045;
    const gustDepth = ctx.createGain();
    gustDepth.gain.value = 0.025;
    gust.connect(gustDepth).connect(gain.gain);
    source.connect(band).connect(gain).connect(this.out);
    source.start();
    sway.start();
    gust.start();
    source.onended = () => {
      sway.stop();
      gust.stop();
    };
    this.wind = { source, gain };
  }

  /** What has just happened in the game, heard. */
  hear(events) {
    for (const event of events) {
      switch (event.type) {
        case 'plop': this.play('plop', 0.9); break;
        case 'jig': this.play('jig', 0.6); break;
        case 'nibble': this.play('nibble', 0.7); break;
        case 'bite': this.play('bite', 1); break;
        case 'tooSoon': this.play('miss', 0.6); break;
        case 'hooked': this.play('strike', 1); break;
        case 'snapped': this.play('snap', 1); break;
        case 'unhooked': this.play('free', 0.8); break;
        case 'landed': this.play('splash', 1); break;
        case 'released': this.play('release', 0.8); break;
        default: break;
      }
    }
  }

  /** Each frame: the reel's clicks as it turns, the drag's buzz as a fish takes line, the ice booming now and then. */
  update(dt, state, { ice = true } = {}) {
    if (!this.ready) return;
    const turns = (state.reel / LINE_PER_TURN) * dt;
    this.reelPhase += turns * 8;
    let clicks = 0;
    while (this.reelPhase >= 1 && clicks < 6) {
      this.reelPhase -= 1;
      this.play('click', 0.45, this.context.currentTime + clicks * 0.008);
      clicks += 1;
    }
    if (this.reelPhase > 1) this.reelPhase = 0;
    if (state.dragging) {
      this.dragPhase += dt * 26;
      let made = 0;
      while (this.dragPhase >= 1 && made < 6) {
        this.dragPhase -= 1;
        this.play('drag', 0.55, this.context.currentTime + made * 0.01);
        made += 1;
      }
      if (this.dragPhase > 1) this.dragPhase = 0;
    }
    if (ice) {
      this.nextBoom -= dt;
      if (this.nextBoom <= 0) {
        this.play('boom', 0.5 + 0.4 * this.random());
        this.nextBoom = 25 + this.random() * 40;
      }
    }
  }
}

/** A tone from `frequency` gliding to `to` over `length` seconds, starting at `level` and dying away. */
function tone({ ctx, now, out }, frequency, to, length, level, type = 'sine', at = 0) {
  const start = now + at;
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, start);
  if (to !== frequency) osc.frequency.exponentialRampToValueAtTime(to, start + length);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(level, start + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  osc.connect(gain).connect(out);
  osc.start(start);
  osc.stop(start + length + 0.02);
}

/** Noise through a band from `low` to `high` Hz, rising in `rise` seconds and dying by `length`. */
function hiss({ ctx, now, out, noise, random }, low, high, length, level, { rise = 0.005, q = 0.8, at = 0, peak = null } = {}) {
  const start = now + at;
  const source = ctx.createBufferSource();
  source.buffer = noise;
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.setValueAtTime(low, start);
  if (peak) {
    band.frequency.exponentialRampToValueAtTime(peak, start + length * 0.45);
    band.frequency.exponentialRampToValueAtTime(high, start + length);
  } else if (high !== low) {
    band.frequency.exponentialRampToValueAtTime(high, start + length);
  }
  band.Q.value = q;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(level, start + rise);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  source.connect(band).connect(gain).connect(out);
  source.start(start, random() * 1.2);
  source.stop(start + length + 0.02);
}

/** A struck bell of glass or steel: partials at their own ratios, each dying at its own rate. */
function bell(sound, frequency, level, at = 0, length = 1.6) {
  for (const [ratio, share, die] of [[1, 1, 1], [2.76, 0.42, 0.55], [5.4, 0.2, 0.3], [8.93, 0.08, 0.18]]) {
    tone(sound, frequency * ratio, frequency * ratio, length * die, level * share, 'sine', at);
  }
}

const SOUNDS = {
  // The jig going in: a drop's bloop, a little splash.
  plop: (s) => {
    tone(s, 640, 170, 0.15, 0.5);
    hiss(s, 1400, 500, 0.22, 0.22, { q: 1.1, at: 0.008 });
    tone(s, 1500, 1000, 0.05, 0.1, 'sine', 0.06);
  },
  // The rod lifted: the line's swish.
  jig: (s) => hiss(s, 700, 2600, 0.16, 0.16, { rise: 0.04, q: 1.4 }),
  // A fish mouthing the jig: two light taps of the float.
  nibble: (s) => {
    tone(s, 1750, 1500, 0.035, 0.22);
    tone(s, 1620, 1380, 0.03, 0.15, 'sine', 0.075);
  },
  // The float pulled under.
  bite: (s) => {
    tone(s, 430, 115, 0.32, 0.6);
    hiss(s, 650, 180, 0.32, 0.22, { q: 1 });
  },
  // Lifted too soon: the fish darting off.
  miss: (s) => hiss(s, 500, 1800, 0.18, 0.2, { rise: 0.01, q: 1.2 }),
  // The strike: the rod's whoosh, the line twanging tight.
  strike: (s) => {
    hiss(s, 420, 3300, 0.24, 0.5, { rise: 0.02, q: 0.9 });
    tone(s, 196, 188, 0.5, 0.32, 'triangle', 0.06);
    tone(s, 392, 380, 0.3, 0.12, 'sine', 0.06);
  },
  // The reel: a pawl's click.
  click: (s) => {
    hiss(s, 4200, 4200, 0.014, 0.4, { rise: 0.001, q: 5 });
    tone(s, 2600, 2400, 0.01, 0.05, 'triangle');
  },
  // The drag giving line: a harder, rougher click.
  drag: (s) => {
    hiss(s, 2600, 2400, 0.018, 0.45, { rise: 0.001, q: 3 });
    tone(s, 1700, 1500, 0.014, 0.08, 'triangle');
  },
  // The line parting: a crack and a whip.
  snap: (s) => {
    hiss(s, 3200, 6000, 0.05, 0.8, { rise: 0.001, q: 0.6 });
    tone(s, 1900, 260, 0.2, 0.3, 'triangle');
    hiss(s, 1500, 400, 0.3, 0.18, { q: 0.8, at: 0.04 });
  },
  // The hook coming free: the line gone slack, a fish's swirl.
  free: (s) => {
    tone(s, 320, 90, 0.28, 0.32);
    hiss(s, 500, 140, 0.45, 0.18, { q: 0.9, at: 0.05 });
  },
  // Out of the water: the splash, then the fish on the ice.
  splash: (s) => {
    hiss(s, 400, 1500, 0.65, 0.55, { peak: 2600, rise: 0.02, q: 0.7 });
    tone(s, 170, 70, 0.25, 0.4, 'sine', 0.55);
    hiss(s, 900, 500, 0.1, 0.25, { q: 1.2, at: 0.56 });
  },
  // A fish flopping on the ice.
  flop: (s) => {
    tone(s, 150, 75, 0.09, 0.35);
    hiss(s, 1100, 500, 0.09, 0.28, { q: 1.4 });
  },
  // Let go: slid back into the water.
  release: (s) => {
    hiss(s, 300, 1000, 0.5, 0.35, { peak: 1800 });
    tone(s, 230, 90, 0.22, 0.22, 'sine', 0.2);
  },
  // A kind new to the log: glass chimes, rising.
  newKind: (s) => {
    [1046.5, 1318.5, 1568, 2093].forEach((f, i) => bell(s, f, 0.2, i * 0.11, 1.8));
  },
  // A record for its kind: a short flourish.
  record: (s) => {
    [784, 988, 1175, 1568, 1976].forEach((f, i) => bell(s, f, 0.16, i * 0.075, 1.2));
  },
  // The ice settling far off: a low boom and its singing fall.
  boom: (s) => {
    tone(s, 72, 38, 1.6, 0.4);
    tone(s, 1200, 260, 1.1, 0.05, 'sine', 0.05);
    tone(s, 2400, 520, 0.8, 0.02, 'sine', 0.08);
  },
};
