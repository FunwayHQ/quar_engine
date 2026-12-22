/**
 * Stillmere, drawn: a koi pond sunk into the floor, seen through a hole
 * edged with stones, and its sounds. The rules are in `quar-koi-pond.js`.
 *
 * Everything in the pond is drawn only where its mouth (the hole's own
 * shape, flat on the floor) has marked the stencil, and cut off at the
 * floor: from anywhere in the room the pond is seen only through its
 * opening. The coping stones, the boulders, the grass round it, the iris
 * leaves above the water and the rain are drawn in the room as anything
 * else is.
 *
 * Under the water every surface is lit as the light reaches it: down
 * through the opening (the coping shades the wall and the water on the far
 * side from the light), swallowed by the water on its way down and on its
 * way up to the eye, gathered into lines where the surface ripples. What is
 * under a ripple is seen shifted, as through moving water. Nothing is
 * downloaded: the stones, the koi's skins, the pads and the leaf are
 * painted on canvases here.
 */

import {
  WATER_Y, DEEPEST, SHELF, FIELD, POND_SPAN, edgeAt, shareAcross, insidePond, depthAt, bedAt, seeded, noise2,
  Ripples, Pond, VARIETIES, VARIETY_BY_ID, KOI, PADS, FLOWERS, MOST_BUBBLES, MOST_DROPS, POLLEN, STRIDERS,
  RAIN_FROM, spanWords, koiWords,
} from './quar-koi-pond.js?v=6c9c57fbd1';

export {
  WATER_Y, DEEPEST, SHELF, FIELD, POND_SPAN, edgeAt, shareAcross, insidePond, depthAt, bedAt, Ripples, Pond,
  VARIETIES, VARIETY_BY_ID, KOI, PADS, FLOWERS, spanWords, koiWords,
};

/** The stencil's mark for the pond's mouth. */
const MOUTH = 1;
/** How far the coping stones reach over the water, and how far out over the floor. */
export const OVERHANG = 0.028;
export const COPING = 0.15;
/** How large the pond's place looks on the floor before sizes are known: as it would from this far off. */
export const VIEW_DISTANCE = 2.2;
/** Where the pond's own light comes from (towards it, in the pond's axes). */
const SUN = [0.42, 1, 0.62];

const TAU = Math.PI * 2;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const mix = (a, b, t) => a + (b - a) * t;

const COUNTS = {
  full: { pollen: POLLEN, shadowMap: 1024 },
  lite: { pollen: 30, shadowMap: 512 },
};

// ------------------------------------------------------------------ small helpers

function hash3(x, y, z) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function noise3(x, y, z) {
  const [ix, iy, iz] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const [fx, fy, fz] = [x - ix, y - iy, z - iz];
  const s = (t) => t * t * (3 - 2 * t);
  const [u, v, w] = [s(fx), s(fy), s(fz)];
  const c = (a, b, d) => hash3(ix + a, iy + b, iz + d);
  return mix(
    mix(mix(c(0, 0, 0), c(1, 0, 0), u), mix(c(0, 1, 0), c(1, 1, 0), u), v),
    mix(mix(c(0, 0, 1), c(1, 0, 1), u), mix(c(0, 1, 1), c(1, 1, 1), u), v),
    w,
  );
}

function fbm3(x, y, z) {
  return noise3(x, y, z) * 0.55 + noise3(x * 2.1, y * 2.1, z * 2.1) * 0.3 + noise3(x * 4.3, y * 4.3, z * 4.3) * 0.15;
}

function canvasOf(width, height = width) {
  if (typeof document === 'undefined' && typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function rgb(hex) {
  return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
}

function css([r, g, b], a = 1) {
  return `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${a})`;
}

function repeating(THREE, texture, mipmaps = true) {
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = mipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  texture.generateMipmaps = mipmaps;
  texture.needsUpdate = true;
  return texture;
}

/** Smooth noise as a picture, four channels, repeating without a seam. */
function noiseTexture(THREE, size = 128) {
  const random = seeded(17);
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

/** The net of light a rippling surface throws: bright where the cells of a scattered set meet. */
function causticsTexture(THREE, size = 256, cells = 6) {
  const random = seeded(29);
  const points = [];
  for (let j = 0; j < cells; j += 1) for (let i = 0; i < cells; i += 1) points.push([(i + 0.2 + 0.6 * random()) / cells, (j + 0.2 + 0.6 * random()) / cells]);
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
      const value = Math.round(clamp(Math.exp(-edge * 8) * 0.8 + Math.exp(-edge * 26) * 0.5, 0, 1) * 255);
      const k = (y * size + x) * 4;
      data[k] = value;
      data[k + 1] = value;
      data[k + 2] = value;
      data[k + 3] = 255;
    }
  }
  return repeating(THREE, new THREE.DataTexture(data, size, size, THREE.RGBAFormat));
}

/** The pond's bed: pebbles of many colours in mud, painted once, repeating every `BED_TILE` metres. */
const BED_TILE = 0.62;
function paintPebbles(canvas) {
  const size = canvas.width;
  const ctx = canvas.getContext('2d');
  const random = seeded(41);
  ctx.fillStyle = '#4f4433';
  ctx.fillRect(0, 0, size, size);
  // Silt in drifts.
  for (let i = 0; i < 90; i += 1) {
    const [x, y, r] = [random() * size, random() * size, 20 + random() * 60];
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const tone = random() < 0.5 ? '103, 88, 62' : '64, 56, 42';
    g.addColorStop(0, `rgba(${tone}, 0.35)`);
    g.addColorStop(1, `rgba(${tone}, 0)`);
    ctx.fillStyle = g;
    for (const [ox, oy] of [[0, 0], [size, 0], [-size, 0], [0, size], [0, -size]]) {
      ctx.save();
      ctx.translate(ox, oy);
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
      ctx.restore();
    }
  }
  const tones = [[0.46, 0.41, 0.34], [0.36, 0.34, 0.31], [0.52, 0.45, 0.35], [0.3, 0.28, 0.25], [0.56, 0.52, 0.46], [0.42, 0.35, 0.27], [0.25, 0.24, 0.23], [0.48, 0.38, 0.3]];
  const pebble = (x, y, rx, ry, turn, tone) => {
    for (const [ox, oy] of [[0, 0], [size, 0], [-size, 0], [0, size], [0, -size], [size, size], [-size, -size], [size, -size], [-size, size]]) {
      if (x + ox < -rx * 2 || x + ox > size + rx * 2 || y + oy < -rx * 2 || y + oy > size + rx * 2) continue;
      ctx.save();
      ctx.translate(x + ox, y + oy);
      ctx.rotate(turn);
      // Its shade on the mud, then the stone lit from above, a little shine.
      ctx.fillStyle = 'rgba(20, 16, 10, 0.45)';
      ctx.beginPath();
      ctx.ellipse(rx * 0.12, ry * 0.18, rx * 1.08, ry * 1.08, 0, 0, TAU);
      ctx.fill();
      const g = ctx.createRadialGradient(-rx * 0.3, -ry * 0.35, rx * 0.1, 0, 0, Math.max(rx, ry) * 1.05);
      g.addColorStop(0, css(tone.map((c) => Math.min(1, c * 1.1))));
      g.addColorStop(0.65, css(tone));
      g.addColorStop(1, css(tone.map((c) => c * 0.62)));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  };
  for (let i = 0; i < 520; i += 1) {
    const r = (2.5 + random() ** 2 * 11) * (size / 512);
    pebble(random() * size, random() * size, r, r * (0.6 + random() * 0.35), random() * Math.PI, tones[Math.floor(random() * tones.length)].map((c) => c * (0.85 + random() * 0.3)));
  }
}

/** A speckled stone for the coping and the boulders, multiplied by each stone's own colour. */
function paintStone(canvas) {
  const size = canvas.width;
  const ctx = canvas.getContext('2d');
  const random = seeded(53);
  ctx.fillStyle = '#cdc8bf';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 60; i += 1) {
    const [x, y, r] = [random() * size, random() * size, 10 + random() * 40];
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const light = random() < 0.5;
    g.addColorStop(0, light ? 'rgba(255, 252, 245, 0.25)' : 'rgba(120, 112, 100, 0.22)');
    g.addColorStop(1, 'rgba(128, 128, 128, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 5200; i += 1) {
    const [x, y] = [random() * size, random() * size];
    const r = 0.4 + random() * 1.4;
    const dark = random();
    ctx.fillStyle = dark < 0.55 ? `rgba(60, 56, 52, ${0.2 + random() * 0.35})` : dark < 0.8 ? `rgba(245, 242, 235, ${0.12 + random() * 0.2})` : `rgba(140, 115, 90, ${0.18 + random() * 0.25})`;
    ctx.fillRect(x, y, r, r);
  }
  // Lichen in a few places.
  for (let i = 0; i < 14; i += 1) {
    const [x, y] = [random() * size, random() * size];
    for (let k = 0; k < 30; k += 1) {
      ctx.fillStyle = `rgba(${150 + random() * 40}, ${160 + random() * 30}, ${120 + random() * 20}, 0.35)`;
      ctx.beginPath();
      ctx.arc(x + (random() - 0.5) * 26, y + (random() - 0.5) * 26, 1 + random() * 3, 0, TAU);
      ctx.fill();
    }
  }
}

// ------------------------------------------------------------------ the koi's skins

/** Their colours, as koi keepers know them. */
const COLOURS = {
  white: [0.95, 0.94, 0.9],
  red: [0.83, 0.2, 0.11],
  orange: [0.93, 0.47, 0.16],
  black: [0.06, 0.06, 0.07],
  gold: [0.93, 0.68, 0.2],
  platinum: [0.9, 0.9, 0.87],
  blue: [0.43, 0.53, 0.6],
  bronze: [0.53, 0.35, 0.19],
  pale: [0.62, 0.71, 0.76],
};

/** Each variety's fins: their colour, and how much of each is black at its base. */
const FINS = {
  kohaku: [COLOURS.white, 0],
  sanke: [COLOURS.white, 0.25],
  showa: [[0.92, 0.9, 0.86], 0.7],
  tancho: [COLOURS.white, 0],
  yamabuki: [[0.96, 0.74, 0.3], 0],
  platinum: [[0.93, 0.93, 0.9], 0],
  asagi: [[0.93, 0.52, 0.3], 0],
  chagoi: [[0.62, 0.43, 0.27], 0],
  kujaku: [[0.96, 0.86, 0.62], 0],
  shusui: [[0.93, 0.55, 0.32], 0],
};

/** The rows of the skins' picture: one to a variety. */
const SKIN_ROWS = VARIETIES.length;
const SKIN_PAD = 0.06;
/** How far along the body its picture reaches (the rest is fins). */
const BODY_END = 0.82;
/** Around the body at its widest, in body lengths, as painted. */
const AROUND = 0.66;

/**
 * Paints one variety's skin, in the body's own measures: `t` along it
 * from the nose (0) to where the tail fin begins (0.82), `a` round it with
 * 0 down the middle of the back and the sides at about ±0.17.
 */
function paintSkin(ctx, variety, x0, y0, width, height, random) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, width, height);
  ctx.clip();
  ctx.setTransform(width / BODY_END, 0, 0, height / AROUND, x0, y0 + height / 2);
  const fill = (colour) => {
    ctx.fillStyle = css(colour);
    ctx.fillRect(-0.1, -AROUND, BODY_END + 0.2, AROUND * 2);
  };
  // An organic patch: overlapping ovals, scalloped where they meet the white.
  const patch = (colour, t, a, lt, la, bits = 9) => {
    ctx.fillStyle = css(colour);
    for (let i = 0; i < bits; i += 1) {
      const u = t + (random() - 0.5) * lt * 1.1;
      const v = a + (random() - 0.5) * la * 0.9;
      ctx.beginPath();
      ctx.ellipse(u, v, lt * (0.3 + random() * 0.25), la * (0.35 + random() * 0.3), random() * Math.PI, 0, TAU);
      ctx.fill();
    }
    // The scale-edged border ("kiwa").
    for (let i = 0; i < bits * 4; i += 1) {
      const angle = random() * TAU;
      ctx.beginPath();
      ctx.arc(t + Math.cos(angle) * lt * 0.52, a + Math.sin(angle) * la * 0.55, 0.012 + random() * 0.01, 0, TAU);
      ctx.fill();
    }
  };
  const spots = (colour, count, from, to, across, size = 0.018) => {
    ctx.fillStyle = css(colour);
    for (let i = 0; i < count; i += 1) {
      const t = from + random() * (to - from);
      const a = (random() - 0.5) * across;
      ctx.beginPath();
      ctx.ellipse(t, a, size * (0.7 + random()), size * (0.6 + random() * 0.8), random() * Math.PI, 0, TAU);
      ctx.fill();
    }
  };
  const net = (colour, alpha, size = 0.034) => {
    ctx.strokeStyle = css(colour, alpha);
    ctx.lineWidth = 0.0045;
    for (let i = 0; i < Math.ceil(BODY_END / size) + 2; i += 1) {
      for (let j = -12; j <= 12; j += 1) {
        const t = 0.12 + i * size;
        const a = j * size * 0.72 + (i % 2 ? size * 0.36 : 0);
        ctx.beginPath();
        ctx.arc(t, a, size * 0.55, -Math.PI * 0.45, Math.PI * 0.45);
        ctx.stroke();
      }
    }
  };
  const belly = (colour, share) => {
    // The belly is at both ends of the picture's height.
    const g1 = ctx.createLinearGradient(0, -AROUND / 2, 0, -AROUND / 2 + share);
    g1.addColorStop(0, css(colour, 1));
    g1.addColorStop(1, css(colour, 0));
    ctx.fillStyle = g1;
    ctx.fillRect(-0.1, -AROUND, BODY_END + 0.2, AROUND / 2 + share);
    const g2 = ctx.createLinearGradient(0, AROUND / 2, 0, AROUND / 2 - share);
    g2.addColorStop(0, css(colour, 1));
    g2.addColorStop(1, css(colour, 0));
    ctx.fillStyle = g2;
    ctx.fillRect(-0.1, AROUND / 2 - share, BODY_END + 0.2, AROUND);
  };
  switch (variety) {
    case 'kohaku':
      fill(COLOURS.white);
      patch(COLOURS.red, 0.13, 0, 0.13, 0.2);
      patch(COLOURS.red, 0.38, 0.02, 0.2, 0.26, 12);
      patch(COLOURS.red, 0.64, -0.03, 0.12, 0.2);
      break;
    case 'sanke':
      fill(COLOURS.white);
      patch(COLOURS.red, 0.12, 0, 0.12, 0.18);
      patch(COLOURS.red, 0.42, -0.04, 0.18, 0.22, 11);
      spots(COLOURS.black, 7, 0.32, 0.72, 0.24, 0.02);
      break;
    case 'showa':
      fill(COLOURS.white);
      patch(COLOURS.red, 0.2, 0.02, 0.18, 0.24, 10);
      patch(COLOURS.red, 0.55, -0.03, 0.18, 0.2, 10);
      ctx.fillStyle = css(COLOURS.black);
      for (let i = 0; i < 9; i += 1) {
        // Black wraps round the body in bands, from the belly up.
        const t = 0.1 + i * 0.08 + (random() - 0.5) * 0.05;
        const a = (random() < 0.5 ? -1 : 1) * (0.05 + random() * 0.15);
        ctx.beginPath();
        ctx.ellipse(t, a, 0.035 + random() * 0.03, 0.09 + random() * 0.07, (random() - 0.5) * 0.6, 0, TAU);
        ctx.fill();
      }
      patch(COLOURS.black, 0.05, 0.0, 0.06, 0.12, 4);
      break;
    case 'tancho':
      fill(COLOURS.white);
      ctx.fillStyle = css(COLOURS.red);
      ctx.beginPath();
      ctx.ellipse(0.1, 0, 0.042, 0.075, 0, 0, TAU);
      ctx.fill();
      break;
    case 'yamabuki':
      fill(COLOURS.gold);
      belly([1, 0.84, 0.45], 0.08);
      net([1, 0.9, 0.6], 0.5);
      break;
    case 'platinum':
      fill(COLOURS.platinum);
      net([1, 1, 1], 0.55);
      break;
    case 'asagi':
      fill(COLOURS.blue);
      belly(COLOURS.red, 0.12);
      net([0.2, 0.26, 0.33], 0.85);
      ctx.fillStyle = css(COLOURS.red, 0.7);
      ctx.beginPath();
      ctx.ellipse(0.05, -0.12, 0.04, 0.05, 0, 0, TAU);
      ctx.ellipse(0.05, 0.12, 0.04, 0.05, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = css([0.82, 0.86, 0.88]);
      ctx.beginPath();
      ctx.ellipse(0.06, 0, 0.06, 0.06, 0, 0, TAU);
      ctx.fill();
      break;
    case 'chagoi':
      fill(COLOURS.bronze);
      belly([0.74, 0.56, 0.36], 0.08);
      net([0.32, 0.2, 0.1], 0.7);
      break;
    case 'kujaku':
      fill([0.95, 0.94, 0.9]);
      patch(COLOURS.orange, 0.18, 0.02, 0.14, 0.2, 8);
      patch(COLOURS.orange, 0.5, -0.02, 0.2, 0.22, 10);
      net([0.55, 0.42, 0.22], 0.75);
      break;
    case 'shusui':
      fill(COLOURS.pale);
      belly(COLOURS.orange, 0.11);
      // A row of large dark blue scales down the back.
      ctx.fillStyle = css([0.16, 0.24, 0.36]);
      for (let t = 0.2; t < 0.72; t += 0.05) {
        ctx.beginPath();
        ctx.ellipse(t, 0, 0.018, 0.022, 0, 0, TAU);
        ctx.fill();
      }
      ctx.fillStyle = css([0.8, 0.86, 0.9]);
      ctx.beginPath();
      ctx.ellipse(0.06, 0, 0.06, 0.07, 0, 0, TAU);
      ctx.fill();
      break;
    default:
      fill(COLOURS.white);
  }
  // A gentle shade under the scales, a paler lip and the eyes on each side.
  ctx.fillStyle = 'rgba(255, 248, 238, 0.55)';
  ctx.beginPath();
  ctx.ellipse(0, 0, 0.025, AROUND * 0.6, 0, 0, TAU);
  ctx.fill();
  for (const side of [-1, 1]) {
    ctx.fillStyle = 'rgba(235, 220, 170, 1)';
    ctx.beginPath();
    ctx.ellipse(0.075, side * 0.12, 0.011, 0.022, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#0d0b0a';
    ctx.beginPath();
    ctx.ellipse(0.075, side * 0.12, 0.007, 0.014, 0, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

/** All ten varieties' skins, a row each. */
function skinsTexture(THREE) {
  const canvas = canvasOf(512, 1024);
  const ctx = canvas.getContext('2d');
  const rowHeight = canvas.height / SKIN_ROWS;
  VARIETIES.forEach((variety, row) => {
    const pad = rowHeight * SKIN_PAD;
    paintSkin(ctx, variety.id, 0, row * rowHeight + pad, canvas.width, rowHeight - pad * 2, seeded(101 + row * 7));
    // The pad repeats the edge rows, so that sampling at a row's edge stays on its own skin.
    ctx.drawImage(canvas, 0, row * rowHeight + pad, canvas.width, 1, 0, row * rowHeight, canvas.width, pad);
    ctx.drawImage(canvas, 0, (row + 1) * rowHeight - pad - 1, canvas.width, 1, 0, (row + 1) * rowHeight - pad, canvas.width, pad);
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
}

/**
 * A koi seen from above, for the start screen: its body, its fins and its
 * skin, `length` pixels long with its nose towards `heading` (radians).
 */
function drawKoiFromAbove(ctx, varietyId, x, y, length, heading, bend = 0) {
  const skin = canvasOf(256, 64);
  const sctx = skin.getContext('2d');
  paintSkin(sctx, varietyId, 0, 0, 256, 64, seeded(101 + VARIETIES.findIndex((v) => v.id === varietyId) * 7));
  const [fin, dark] = FINS[varietyId] || FINS.kohaku;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(heading);
  ctx.scale(length, length);
  // Along +x from the tail (-0.5) to the nose (+0.5), bent a little.
  const spine = (t) => bend * (t - 0.35) ** 2;
  const half = (t) => (t < 0.32 ? 0.1 * Math.sqrt(Math.max(0, 1 - ((0.32 - t) / 0.32) ** 2)) : 0.022 + 0.078 * 0.5 * (1 + Math.cos((Math.PI * (t - 0.32)) / 0.5)));
  // Pectoral fins, the tail fin.
  ctx.fillStyle = css(fin, 0.7);
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(0.33, side * 0.07);
    ctx.quadraticCurveTo(0.24, side * 0.2, 0.16, side * 0.19);
    ctx.quadraticCurveTo(0.2, side * 0.1, 0.27, side * 0.06);
    ctx.fill();
    if (dark) {
      ctx.fillStyle = css(COLOURS.black, 0.8);
      ctx.beginPath();
      ctx.moveTo(0.33, side * 0.07);
      ctx.quadraticCurveTo(0.29, side * 0.13, 0.26, side * 0.12);
      ctx.lineTo(0.28, side * 0.065);
      ctx.fill();
      ctx.fillStyle = css(fin, 0.7);
    }
  }
  const tail = -0.32 + spine(0.82);
  ctx.beginPath();
  ctx.moveTo(-0.3, spine(0.8));
  ctx.quadraticCurveTo(-0.42, tail - 0.1, -0.5, tail - 0.1);
  ctx.quadraticCurveTo(-0.44, tail, -0.5, tail + 0.1);
  ctx.quadraticCurveTo(-0.42, tail + 0.1, -0.3, spine(0.8));
  ctx.fill();
  // The body, filled with its skin's back.
  ctx.beginPath();
  for (let i = 0; i <= 40; i += 1) {
    const t = (i / 40) * 0.82;
    ctx.lineTo(0.5 - t, spine(t) - half(t));
  }
  for (let i = 40; i >= 0; i -= 1) {
    const t = (i / 40) * 0.82;
    ctx.lineTo(0.5 - t, spine(t) + half(t));
  }
  ctx.closePath();
  ctx.save();
  ctx.clip();
  ctx.translate(0.5, 0);
  ctx.scale(-0.82 / 256, (0.22 * 2) / 64 * (AROUND / 0.44) * 0.5);
  ctx.drawImage(skin, 0, -32);
  ctx.restore();
  ctx.restore();
}

/**
 * The start screen's picture: the pond from above, its stones round it,
 * pads and a lily, and koi.
 */
export function drawPondPicture(canvas) {
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);
  const scale = Math.min(width / (POND_SPAN.across + COPING * 2.4), height / (POND_SPAN.deep + COPING * 2.4));
  const cx = width / 2 - ((POND_SPAN.x0 + POND_SPAN.x1) / 2) * scale;
  const cy = height / 2 - ((POND_SPAN.z0 + POND_SPAN.z1) / 2) * scale;
  const at = (x, z) => [cx + x * scale, cy + z * scale];
  const random = seeded(7);
  const ring = (grow) => {
    ctx.beginPath();
    for (let i = 0; i <= 160; i += 1) {
      const a = -Math.PI + (i / 160) * TAU;
      const r = edgeAt(a) + grow;
      const [x, y] = at(Math.cos(a) * r, Math.sin(a) * r);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    ctx.closePath();
  };
  // The coping: stones round the edge.
  const stones = 20;
  for (let i = 0; i < stones; i += 1) {
    const a0 = -Math.PI + (i / stones) * TAU + 0.012;
    const a1 = -Math.PI + ((i + 1) / stones) * TAU - 0.012;
    const out = COPING * (0.75 + random() * 0.4);
    ctx.beginPath();
    for (let k = 0; k <= 8; k += 1) {
      const a = mix(a0, a1, k / 8);
      const [x, y] = at(Math.cos(a) * (edgeAt(a) + out), Math.sin(a) * (edgeAt(a) + out));
      if (k) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    for (let k = 8; k >= 0; k -= 1) {
      const a = mix(a0, a1, k / 8);
      const [x, y] = at(Math.cos(a) * (edgeAt(a) - OVERHANG), Math.sin(a) * (edgeAt(a) - OVERHANG));
      ctx.lineTo(x, y);
    }
    ctx.closePath();
    const tone = 0.48 + random() * 0.2;
    ctx.fillStyle = css([tone, tone * 0.97, tone * 0.92]);
    ctx.fill();
  }
  // The water, deep in the middle.
  ring(-OVERHANG);
  ctx.save();
  ctx.clip();
  const g = ctx.createRadialGradient(...at(0, 0), 0, ...at(0, 0), 0.7 * scale);
  g.addColorStop(0, '#0d2a26');
  g.addColorStop(0.7, '#183b33');
  g.addColorStop(1, '#2c4a3b');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, width, height);
  const koi = [['kohaku', -0.18, 0.05, 0.31, 0.4], ['yamabuki', 0.12, -0.1, 0.27, 2.6], ['showa', 0.26, 0.14, 0.28, -2.2], ['chagoi', -0.05, -0.22, 0.33, 0.1], ['tancho', 0.02, 0.2, 0.22, 3.4], ['asagi', -0.34, -0.12, 0.25, -0.9]];
  for (const [id, x, z, length, heading] of koi) {
    const [px, py] = at(x, z);
    ctx.globalAlpha = 0.92;
    drawKoiFromAbove(ctx, id, px, py, length * scale, heading, 0.25);
  }
  ctx.globalAlpha = 1;
  // Pads and a lily.
  for (const spec of PADS) {
    const r = edgeAt(spec.a) * spec.s;
    const [px, py] = at(Math.cos(spec.a) * r, Math.sin(spec.a) * r);
    ctx.fillStyle = '#3f7a35';
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.arc(px, py, spec.r * scale, spec.notch + 0.12, spec.notch - 0.12 + TAU);
    ctx.closePath();
    ctx.fill();
  }
  const [fx, fy] = at(Math.cos(FLOWERS[0].a) * edgeAt(FLOWERS[0].a) * FLOWERS[0].s, Math.sin(FLOWERS[0].a) * edgeAt(FLOWERS[0].a) * FLOWERS[0].s);
  for (let i = 0; i < 10; i += 1) {
    const a = (i / 10) * TAU;
    ctx.fillStyle = i % 2 ? '#f3b6c8' : '#ec8fae';
    ctx.beginPath();
    ctx.ellipse(fx + Math.cos(a) * 6, fy + Math.sin(a) * 6, 7, 3, a, 0, TAU);
    ctx.fill();
  }
  ctx.fillStyle = '#f4cf4a';
  ctx.beginPath();
  ctx.arc(fx, fy, 3, 0, TAU);
  ctx.fill();
  // The light's ripples.
  ctx.strokeStyle = 'rgba(220, 240, 235, 0.22)';
  ctx.lineWidth = 1.5;
  for (const r of [0.05, 0.1, 0.16]) {
    ctx.beginPath();
    ctx.arc(...at(0.18, 0.02), r * scale, 0, TAU);
    ctx.stroke();
  }
  ctx.restore();
}

// ------------------------------------------------------------------ the shaders

/** What every part of the pond shares: the time, the eye and the light in the pond's metres, the water's surface. */
const POND_GLSL = /* glsl */ `
  uniform float uTime;
  uniform vec3 uEye;
  uniform vec3 uSun;
  uniform sampler2D uRipples;
  uniform vec4 uField;
  uniform sampler2D uCaustics;
  uniform sampler2D uNoise;
  uniform float uRain;
  uniform float uDetail;
  const float WATER_Y = ${WATER_Y.toFixed(4)};
  const vec3 ABSORB = vec3(1.15, 0.5, 0.72);
  const vec3 MURK = vec3(0.028, 0.068, 0.058);

  float turnBetween(float a, float b) {
    float d = b - a;
    return atan(sin(d), cos(d));
  }

  // How far the pond's edge is from its middle the way of angle a (as quar-koi-pond.js has it).
  float edgeAt(float a) {
    float c = cos(a);
    float s = sin(a);
    float ellipse = 1.0 / sqrt((c / 0.7) * (c / 0.7) + (s / 0.48) * (s / 0.48));
    float b = turnBetween(a, -2.05);
    float l = turnBetween(a, 0.62);
    float wobble = 0.025 * cos(3.0 * a + 1.1) + 0.018 * cos(5.0 * a - 0.4);
    return ellipse * (1.0 - 0.13 * exp(-b * b / 0.16) + 0.06 * exp(-l * l / 0.5) + wobble);
  }

  float shareAcross(vec2 p) {
    float r = length(p);
    return r < 1e-5 ? 0.0 : r / edgeAt(atan(p.y, p.x));
  }

  // The water's surface over p: its height above still water, and its slopes along x and z.
  vec3 waterAt(vec2 p) {
    vec4 t = texture2D(uRipples, (p - uField.xy) * uField.zw);
    return vec3((t.r * 255.0 - 128.0) / 25000.0, (t.g * 255.0 - 128.0) / 500.0, (t.b * 255.0 - 128.0) / 500.0);
  }

  // Where something under the water at p is seen: shifted by the slope of the surface above it.
  vec3 seenThrough(vec3 p) {
    float depth = WATER_Y - p.y;
    if (depth <= 0.0) return p;
    vec3 w = waterAt(p.xz);
    return vec3(p.x - w.y * depth * 0.75, p.y, p.z - w.z * depth * 0.75);
  }

  #ifndef QUAR_VERTEX
  // How much of the light from above reaches p: it comes in through the
  // opening, and the coping's inner edge shades what lies behind it.
  float sunReaches(vec3 p) {
    float t = (0.035 - p.y) / max(uSun.y, 0.08);
    float s = shareAcross(p.xz + uSun.xz * t);
    float soft = 0.012 + t * 0.05;
    return 1.0 - smoothstep(0.95 - soft, 0.95 + soft, s);
  }

  // The light a rippling surface gathers on what lies under it.
  float caustics(vec3 p) {
    float depth = max(0.0, WATER_Y - p.y);
    vec2 q = p.xz + uSun.xz * depth / max(uSun.y, 0.25);
    vec2 a = q * 3.1 + vec2(0.021, 0.013) * uTime;
    vec2 b = mat2(0.8, -0.6, 0.6, 0.8) * q * 4.3 - vec2(0.016, -0.019) * uTime;
    float net = min(texture2D(uCaustics, a).r, texture2D(uCaustics, b).r);
    float gather = 0.0;
    if (uDetail > 0.5) {
      float d = 0.0125;
      float focus = -((waterAt(q + vec2(d, 0.0)).y - waterAt(q - vec2(d, 0.0)).y) + (waterAt(q + vec2(0.0, d)).z - waterAt(q - vec2(0.0, d)).z)) / (2.0 * d);
      gather = clamp(focus * depth * 0.09, -0.6, 2.2);
    }
    float deep = smoothstep(0.0, 0.07, depth);
    return (0.72 + net * 1.25 * deep) * (1.0 + gather);
  }

  // Lit under the water: the room's light from all round and the light
  // from above, both swallowed by the water on their way down.
  vec3 pondLit(vec3 albedo, vec3 n, vec3 p) {
    float depth = max(0.0, WATER_Y - p.y);
    vec3 down = exp(-ABSORB * depth);
    float sun = sunReaches(p);
    float direct = max(dot(n, uSun), 0.0) * sun;
    float open = 0.62 + 0.38 * sun;
    vec3 around = vec3(0.34, 0.37, 0.36) * (0.6 + 0.4 * n.y) * open;
    vec3 c = albedo * (around + vec3(1.0, 0.96, 0.88) * direct * 1.05 * caustics(p)) * down;
    return c;
  }

  // What the water does to what lies at p, seen from the eye: the line of
  // sight under the surface swallows its light and adds the water's own.
  vec3 throughWater(vec3 colour, vec3 p) {
    vec3 ray = p - uEye;
    float total = length(ray);
    vec3 dir = ray / max(total, 1e-4);
    float under = clamp((WATER_Y - p.y) / max(-dir.y, 0.12), 0.0, total);
    vec3 keep = exp(-ABSORB * under);
    return colour * keep + MURK * (1.0 - exp(-1.6 * under)) * (0.55 + 0.45 * sunReaches(p));
  }
  #endif
`;

const VERTEX_HEAD = /* glsl */ `
  #define QUAR_VERTEX
  #include <clipping_planes_pars_vertex>
  ${POND_GLSL}
`;

const FRAGMENT_HEAD = /* glsl */ `
  #include <clipping_planes_pars_fragment>
  ${POND_GLSL}
`;

const SOLID_END = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;

/** Most of the pond's shapes stand in its metres as made: their position is their place. */
const PLAIN_VERTEX = /* glsl */ `
  ${VERTEX_HEAD}
  varying vec3 vPond;
  varying vec3 vNormalPond;
  void main() {
    vPond = position;
    vNormalPond = normal;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }
`;

/** The bed: pebbles in mud, seen through the moving water, the light's net on them. */
const BED_FRAGMENT = /* glsl */ `
  ${FRAGMENT_HEAD}
  uniform sampler2D uPebbles;
  varying vec3 vPond;
  varying vec3 vNormalPond;
  void main() {
    #include <clipping_planes_fragment>
    vec3 seen = seenThrough(vPond);
    // The pebbles laid on from above, and from the side where the bed slopes
    // steeply up to the shelf: from above alone they stretched up the slope.
    vec3 facing = pow(abs(normalize(vNormalPond)), vec3(4.0));
    facing /= facing.x + facing.y + facing.z;
    vec3 tiles = seen / ${BED_TILE.toFixed(3)};
    vec3 albedo = texture2D(uPebbles, tiles.xz).rgb * facing.y + texture2D(uPebbles, tiles.zy).rgb * facing.x + texture2D(uPebbles, tiles.xy).rgb * facing.z;
    float s = shareAcross(vPond.xz);
    float silt = texture2D(uNoise, seen.xz * 0.9).r;
    // Fine silt settles in the deep, a green film of algae over the shelf.
    albedo = mix(albedo, vec3(0.3, 0.27, 0.2), smoothstep(0.45, 0.75, silt) * 0.55 * (1.0 - smoothstep(0.5, 0.8, s)));
    albedo = mix(albedo, albedo * vec3(0.75, 0.95, 0.6), smoothstep(0.6, 0.85, s) * 0.6);
    albedo *= 0.82 + 0.3 * texture2D(uNoise, seen.xz * 3.7).g;
    // Darker in the corner where the bed meets the wall.
    albedo *= 0.55 + 0.45 * (1.0 - smoothstep(0.86, 0.99, s));
    vec3 n = normalize(vNormalPond);
    vec3 c = pondLit(albedo, n, vPond);
    gl_FragColor = vec4(throughWater(c, vPond), 1.0);
    ${SOLID_END}
  }
`;

/** The pond's wall: rows of stones from the floor down, dry above the water, green with algae below. */
const WALL_FRAGMENT = /* glsl */ `
  ${FRAGMENT_HEAD}
  varying vec3 vPond;
  varying vec3 vNormalPond;
  float hashOf(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  void main() {
    #include <clipping_planes_fragment>
    float angle = atan(vPond.z, vPond.x);
    vec2 q = vec2(angle * 0.58, -vPond.y);
    float rowH = 0.05;
    float row = floor(q.y / rowH);
    float along = q.x + hashOf(vec2(row, 3.0)) * 0.2;
    float len = 0.075 + 0.05 * hashOf(vec2(row, 7.0));
    float cell = floor(along / len);
    vec2 inStone = vec2(fract(along / len) * len, fract(q.y / rowH) * rowH);
    vec2 toEdge = min(inStone, vec2(len, rowH) - inStone);
    float edge = min(toEdge.x, toEdge.y);
    float pillow = smoothstep(0.0, 0.011, edge);
    float h = hashOf(vec2(row, cell));
    vec3 stone = mix(vec3(0.42, 0.39, 0.34), vec3(0.6, 0.56, 0.5), h) * (0.85 + 0.25 * texture2D(uNoise, q * 6.0).r);
    vec3 albedo = mix(vec3(0.12, 0.11, 0.09), stone, pillow);
    float under = WATER_Y - vPond.y;
    // Wet just above the water; under it, a coat of algae that thickens with depth.
    albedo *= mix(1.0, 0.6, smoothstep(-0.02, 0.0, under));
    albedo = mix(albedo, vec3(0.2, 0.26, 0.12) * (0.7 + 0.5 * texture2D(uNoise, q * 3.0).b), smoothstep(0.0, 0.12, under) * 0.75);
    vec3 n = normalize(vNormalPond) * (gl_FrontFacing ? 1.0 : -1.0);
    n = normalize(n + vec3(0.0, (pillow - 0.5) * 0.4, 0.0));
    vec3 c = under > 0.0 ? pondLit(albedo, n, vPond) : albedo * (vec3(0.3, 0.31, 0.3) * (0.6 + 0.4 * sunReaches(vPond)) + vec3(0.9, 0.86, 0.78) * max(dot(n, uSun), 0.0) * sunReaches(vPond));
    gl_FragColor = vec4(throughWater(c, vPond), 1.0);
    ${SOLID_END}
  }
`;

/** Things under the water with colours of their own: rocks, weeds, the iris's stems. Weeds sway. */
const THINGS_VERTEX = /* glsl */ `
  ${VERTEX_HEAD}
  attribute vec3 color;
  attribute vec3 aSway;
  varying vec3 vPond;
  varying vec3 vNormalPond;
  varying vec3 vColour;
  void main() {
    vec3 p = position;
    float lift = aSway.x * aSway.x;
    p.x += sin(uTime * 0.7 + aSway.y) * aSway.z * lift + sin(uTime * 1.9 + aSway.y * 2.3) * aSway.z * 0.25 * lift;
    p.z += cos(uTime * 0.55 + aSway.y * 1.7) * aSway.z * lift * 0.8;
    p = seenThrough(p);
    vPond = p;
    vNormalPond = normal;
    vColour = color;
    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }
`;

const THINGS_FRAGMENT = /* glsl */ `
  ${FRAGMENT_HEAD}
  varying vec3 vPond;
  varying vec3 vNormalPond;
  varying vec3 vColour;
  void main() {
    #include <clipping_planes_fragment>
    vec3 n = normalize(vNormalPond) * (gl_FrontFacing ? 1.0 : -1.0);
    vec3 c = pondLit(vColour, n, vPond);
    gl_FragColor = vec4(throughWater(c, vPond), 1.0);
    ${SOLID_END}
  }
`;

/**
 * The koi: their bodies bent by the wave that runs from the head to the
 * tail and by the turn they make, their fins moving, seen through the
 * moving water. A koi's own axes: the nose at x = +0.5, the tail's tip at
 * -0.5, y up, z to its right; one unit is its length.
 */
const KOI_BEND = /* glsl */ `
  attribute float aSkin;
  attribute vec4 aSwim;
  attribute vec4 aFinColour;
  float lateral(float t, vec4 swim) {
    float amp = 0.004 + (0.012 + 0.07 * swim.y) * smoothstep(0.18, 1.0, t);
    float wave = amp * sin(swim.x - 6.0 * t);
    float curve = clamp(swim.z * 0.075, -0.32, 0.32) * (t - 0.32) * (t - 0.32) * (t > 0.32 ? 1.0 : 0.55);
    return wave + curve;
  }
  vec3 bend(vec3 p, inout vec3 n, vec4 swim) {
    float t = clamp(0.5 - p.x, 0.0, 1.05);
    float l = lateral(t, swim);
    float slope = (lateral(t + 0.01, swim) - lateral(t - 0.01, swim)) / 0.02;
    float angle = atan(slope);
    float c = cos(angle);
    float s = sin(angle);
    // The cross-section turned to stay square to the bent spine.
    vec3 q = vec3(p.x + p.z * s, p.y, l + p.z * c);
    n = normalize(vec3(n.x * c + n.z * s, n.y, -n.x * s + n.z * c));
    return q;
  }
`;

const KOI_VERTEX = /* glsl */ `
  ${VERTEX_HEAD}
  ${KOI_BEND}
  attribute vec4 aFin;
  varying vec3 vPond;
  varying vec3 vNormalPond;
  varying vec2 vUv;
  varying float vSkin;
  varying float vShine;
  varying vec4 vFin;
  varying vec4 vFinColour;
  void main() {
    vec3 p = position;
    vec3 n = normal;
    // Fins: the pectorals and pelvics row, the tail flexes after the body.
    if (aFin.x > 2.5 && aFin.x < 4.5) {
      float beat = sin(aSwim.x * 0.5 + aFin.z * 1.3) * (0.25 + 0.7 * aSwim.y);
      p.y += aFin.y * beat * 0.03;
      p.x -= aFin.y * abs(beat) * 0.012;
    }
    if (aFin.x > 0.5 && aFin.x < 1.5) p.z += sin(aSwim.x - 7.2) * 0.02 * aFin.y * (0.3 + aSwim.y);
    vec3 bent = bend(p, n, aSwim);
    vec4 placed = instanceMatrix * vec4(bent, 1.0);
    vec3 pond = seenThrough(placed.xyz);
    vPond = pond;
    vNormalPond = normalize(mat3(instanceMatrix) * n);
    vUv = uv;
    vSkin = aSkin;
    vShine = aSwim.w;
    vFin = aFin;
    vFinColour = aFinColour;
    vec4 mvPosition = modelViewMatrix * vec4(pond, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }
`;

const KOI_FRAGMENT = /* glsl */ `
  ${FRAGMENT_HEAD}
  uniform sampler2D uSkins;
  uniform float uFins;
  varying vec3 vPond;
  varying vec3 vNormalPond;
  varying vec2 vUv;
  varying float vSkin;
  varying float vShine;
  varying vec4 vFin;
  varying vec4 vFinColour;
  const float ROWS = ${SKIN_ROWS.toFixed(1)};
  const float PAD = ${SKIN_PAD.toFixed(3)};
  void main() {
    #include <clipping_planes_fragment>
    vec3 n = normalize(vNormalPond) * (gl_FrontFacing ? 1.0 : -1.0);
    vec3 view = normalize(uEye - vPond);
    vec3 albedo;
    float alpha = 1.0;
    if (uFins > 0.5) {
      // A fin: thin and clear, its rays from the base out, darker at the base on some.
      float rays = 0.82 + 0.18 * sin(vUv.y * 70.0);
      albedo = vFinColour.rgb * rays;
      albedo = mix(albedo, vec3(0.05), vFinColour.a * (1.0 - smoothstep(0.25, 0.6, vFin.y)));
      alpha = (0.42 + 0.4 * (1.0 - vFin.y)) * (0.75 + 0.25 * rays);
    } else {
      vec2 at = vec2(vUv.x, 1.0 - (vSkin + PAD + vUv.y * (1.0 - 2.0 * PAD)) / ROWS);
      albedo = texture2D(uSkins, at).rgb;
    }
    vec3 c = pondLit(albedo, n, vPond);
    // Scales shine: a soft sheen on all, a metal's glint on the metallic ones.
    vec3 r = reflect(-view, n);
    float glint = pow(max(dot(r, uSun), 0.0), mix(12.0, 40.0, vShine)) * sunReaches(vPond);
    float depth = max(0.0, WATER_Y - vPond.y);
    c += vec3(1.0, 0.95, 0.85) * glint * mix(0.12, 0.9, vShine) * exp(-ABSORB * depth * 2.0) * (uFins > 0.5 ? 0.3 : 1.0);
    c += albedo * vShine * 0.18 * (0.5 + 0.5 * n.y) * exp(-ABSORB * depth);
    gl_FragColor = vec4(throughWater(c, vPond), alpha);
    ${SOLID_END}
  }
`;

/** Soft shades cast on the bed: the koi's, the pads', the striders' dimples. They darken what is under them. */
const SHADE_VERTEX = /* glsl */ `
  ${VERTEX_HEAD}
  attribute vec4 aShade;
  varying vec2 vUv;
  varying vec4 vShade;
  varying vec3 vPond;
  void main() {
    vUv = uv;
    vShade = aShade;
    vec4 placed = instanceMatrix * vec4(position, 1.0);
    vPond = seenThrough(placed.xyz);
    vec4 mvPosition = modelViewMatrix * vec4(vPond, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }
`;

const SHADE_FRAGMENT = /* glsl */ `
  ${FRAGMENT_HEAD}
  varying vec2 vUv;
  varying vec4 vShade;
  varying vec3 vPond;
  void main() {
    #include <clipping_planes_fragment>
    vec2 d = vUv * 2.0 - 1.0;
    float r = length(d);
    // A koi's shade narrows to its tail.
    if (vShade.z > 0.5) r = length(vec2(d.x, d.y / mix(0.45, 1.0, smoothstep(-1.0, 0.6, d.x))));
    float a = vShade.x * (1.0 - smoothstep(1.0 - vShade.y, 1.0, r)) * sunReaches(vPond);
    gl_FragColor = vec4(vec3(1.0 - a), 1.0);
  }
`;

/** The water's surface: what it reflects, the light's glint, its rings and the wind's ripples. */
const WATER_VERTEX = /* glsl */ `
  ${VERTEX_HEAD}
  varying vec3 vPond;
  void main() {
    vec3 p = position;
    p.y += waterAt(p.xz).x;
    vPond = p;
    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }
`;

const WATER_FRAGMENT = /* glsl */ `
  ${FRAGMENT_HEAD}
  varying vec3 vPond;
  void main() {
    #include <clipping_planes_fragment>
    vec3 w = waterAt(vPond.xz);
    vec2 g1 = texture2D(uNoise, vPond.xz * 4.0 + uTime * vec2(0.011, 0.006)).rg - 0.5;
    vec2 g2 = texture2D(uNoise, vPond.xz * 9.5 - uTime * vec2(0.008, -0.012)).ba - 0.5;
    vec2 slope = w.yz * 1.6 + (g1 * 0.05 + g2 * 0.03) * (1.0 + uRain * 2.5);
    vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
    vec3 view = normalize(uEye - vPond);
    float cosv = max(dot(n, view), 0.0);
    float fresnel = 0.035 + 0.965 * pow(1.0 - cosv, 5.0);
    vec3 r = reflect(-view, n);
    // What it reflects: the room's light above, brightest towards the light,
    // or the pond's own wall and coping near the edge.
    float t = (0.03 - vPond.y) / max(r.y, 0.03);
    float wall = smoothstep(0.92, 1.0, shareAcross(vPond.xz + r.xz * t));
    vec3 sun = normalize(uSun);
    float towards = max(dot(r, sun), 0.0);
    vec3 room = mix(vec3(0.24, 0.26, 0.27), vec3(0.82, 0.83, 0.82), smoothstep(0.35, 0.98, r.y)) + vec3(0.6, 0.58, 0.54) * pow(towards, 6.0);
    vec3 seen = mix(room, vec3(0.05, 0.05, 0.045), wall);
    float spec = pow(towards, 280.0) * 5.0 * (1.0 - wall);
    float sheen = pow(towards, 18.0) * 0.2 * (1.0 - wall);
    // The rings: a ripple's side that leans towards the light catches it, the
    // other side is darker. From above, where the water reflects little,
    // this is what shows a ring.
    vec2 towardsLight = normalize(sun.xz + vec2(1e-4));
    float lean = -dot(w.yz, towardsLight);
    float steep = length(w.yz);
    float ring = clamp(lean * 22.0, -1.0, 1.0) * (1.0 - wall);
    float glint = smoothstep(0.02, 0.08, steep) * pow(max(ring, 0.0), 2.0);
    vec3 colour = seen * fresnel + vec3(1.0, 0.97, 0.9) * (spec + sheen);
    colour += vec3(0.88, 0.92, 0.95) * (max(ring, 0.0) * 0.2 + glint * 0.35);
    float alpha = clamp(fresnel + spec + sheen + max(ring, 0.0) * 0.14 + glint * 0.3 + max(-ring, 0.0) * 0.24, 0.0, 1.0);
    // Converted to the screen's colours as it is, then weighed by how much
    // of it there is: weighed first, a faint reflection came out as a milky
    // veil over the whole pond.
    gl_FragColor = vec4(colour / max(alpha, 1e-3), alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    gl_FragColor.rgb *= gl_FragColor.a;
  }
`;

/** Bubbles: silver where they turn away, clear in the middle. */
const BUBBLE_FRAGMENT = /* glsl */ `
  ${FRAGMENT_HEAD}
  varying vec3 vPond;
  varying vec3 vNormalPond;
  void main() {
    #include <clipping_planes_fragment>
    vec3 n = normalize(vNormalPond);
    vec3 view = normalize(uEye - vPond);
    float rim = pow(1.0 - abs(dot(n, view)), 1.6);
    float glint = pow(max(dot(reflect(-view, n), uSun), 0.0), 40.0);
    vec3 c = vec3(0.85, 0.92, 0.92) * rim * 0.8 + vec3(1.0) * glint;
    float a = clamp(rim * 0.85 + glint, 0.0, 1.0);
    gl_FragColor = vec4(throughWater(c, vPond) * a, a);
  }
`;

const BUBBLE_VERTEX = /* glsl */ `
  ${VERTEX_HEAD}
  varying vec3 vPond;
  varying vec3 vNormalPond;
  void main() {
    vec4 placed = instanceMatrix * vec4(position, 1.0);
    vPond = seenThrough(placed.xyz);
    vNormalPond = normal;
    vec4 mvPosition = modelViewMatrix * vec4(vPond, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }
`;

/** Rain: thin streaks, facing the eye, falling; added to what is behind them as light is. */
const RAIN_VERTEX = /* glsl */ `
  ${VERTEX_HEAD}
  attribute vec4 aDrop;
  varying float vFade;
  varying float vAcross;
  void main() {
    vec3 at = aDrop.xyz;
    vec3 toEye = uEye - at;
    vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), toEye));
    float len = 0.075 * aDrop.w;
    vec3 p = at + vec3(0.0, position.y * len, 0.0) + side * position.x * 0.0011 * aDrop.w;
    vFade = (1.0 - smoothstep(${(RAIN_FROM - 0.25).toFixed(3)}, ${(RAIN_FROM + 0.2).toFixed(3)}, at.y)) * (0.4 + 0.6 * position.y);
    vAcross = position.x;
    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }
`;

const RAIN_FRAGMENT = /* glsl */ `
  #include <clipping_planes_pars_fragment>
  varying float vFade;
  varying float vAcross;
  void main() {
    #include <clipping_planes_fragment>
    float a = vFade * (1.0 - abs(vAcross) * 2.0) * 0.38;
    gl_FragColor = vec4(vec3(0.85, 0.9, 0.95) * a, 1.0);
  }
`;

/** A raindrop's splash: a little crown thrown up where it lands. */
const SPLASH_VERTEX = /* glsl */ `
  ${VERTEX_HEAD}
  attribute vec4 aSplash;
  varying vec2 vUv;
  varying float vAge;
  void main() {
    vec3 at = aSplash.xyz;
    vec3 toEye = uEye - at;
    vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), toEye));
    float size = 0.014 * (0.6 + aSplash.w);
    vec3 p = at + side * (uv.x - 0.5) * size * 1.6 + vec3(0.0, uv.y * size, 0.0);
    vUv = uv;
    vAge = fract(aSplash.w);
    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }
`;

const SPLASH_FRAGMENT = /* glsl */ `
  #include <clipping_planes_pars_fragment>
  uniform float uSplashTime;
  varying vec2 vUv;
  varying float vAge;
  void main() {
    #include <clipping_planes_fragment>
    vec2 d = vec2((vUv.x - 0.5) * 2.0, vUv.y);
    // Drops thrown out on a crown, rising and falling.
    float a = 0.0;
    for (int i = 0; i < 5; i++) {
      float k = (float(i) - 2.0) / 2.0;
      vec2 c = vec2(k * 0.62, 0.32 + 0.4 * (1.0 - k * k));
      a += 1.0 - smoothstep(0.05, 0.12, length(d - c));
    }
    a += (1.0 - smoothstep(0.1, 0.3, length(d - vec2(0.0, 0.1)))) * 0.6;
    gl_FragColor = vec4(vec3(0.75, 0.82, 0.85) * clamp(a, 0.0, 1.0) * 0.55, 1.0);
  }
`;

/** Built-in materials for the pond's floating things: drawn through the mouth only. */
function inPond(THREE, material, planes) {
  Object.assign(material, {
    clippingPlanes: planes,
    stencilWrite: true,
    stencilRef: MOUTH,
    stencilFunc: THREE.EqualStencilFunc,
  });
  return material;
}

/** Additive light, over the camera's picture as well. */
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

// ------------------------------------------------------------------ the shapes

/** The hole's own shape, flat on the floor: what marks the stencil. */
function mouthGeometry(THREE, segments = 192) {
  const position = [0, 0, 0];
  const index = [];
  for (let i = 0; i < segments; i += 1) {
    const a = -Math.PI + (i / segments) * TAU;
    const r = edgeAt(a) + 0.002;
    position.push(Math.cos(a) * r, 0, Math.sin(a) * r);
    // Facing up: the turn from x towards z, seen from above, goes clockwise.
    index.push(0, 1 + ((i + 1) % segments), 1 + i);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  return geometry;
}

/** A disc over the pond, in rings, reaching `reach` of the way to its edge, at height `y` (or the bed's). */
function pondDisc(THREE, { rings, segments, reach = 1, y = null, power = 0.85 }) {
  const position = [];
  const index = [];
  position.push(0, y ?? bedAt(0, 0), 0);
  for (let j = 1; j <= rings; j += 1) {
    const s = (j / rings) ** power * reach;
    for (let i = 0; i < segments; i += 1) {
      const a = -Math.PI + (i / segments) * TAU;
      const r = edgeAt(a) * s;
      const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
      position.push(x, y ?? bedAt(x, z), z);
    }
  }
  for (let i = 0; i < segments; i += 1) index.push(0, 1 + ((i + 1) % segments), 1 + i);
  for (let j = 1; j < rings; j += 1) {
    const a = 1 + (j - 1) * segments;
    const b = 1 + j * segments;
    for (let i = 0; i < segments; i += 1) {
      const i1 = (i + 1) % segments;
      index.push(a + i, a + i1, b + i1, a + i, b + i1, b + i);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** The wall round the pond, from the floor down past the bed, leaning in a little as it goes down. */
function wallGeometry(THREE, segments = 192, rows = 12) {
  const position = [];
  const index = [];
  const bottom = -(SHELF + 0.075 - WATER_Y) - 0.06;
  for (let j = 0; j <= rows; j += 1) {
    const y = mix(0.002, bottom, j / rows);
    const lean = 1 - 0.045 * (-y / 0.25);
    for (let i = 0; i <= segments; i += 1) {
      const a = -Math.PI + (i / segments) * TAU;
      const r = edgeAt(a) * lean;
      position.push(Math.cos(a) * r, y, Math.sin(a) * r);
    }
  }
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < segments; i += 1) {
      const a = j * (segments + 1) + i;
      const b = a + segments + 1;
      // Its inside faces the middle.
      index.push(a, a + 1, b + 1, a, b + 1, b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  // Normals inward, whichever way the winding came out.
  const n = geometry.attributes.normal;
  const p = geometry.attributes.position;
  for (let k = 0; k < n.count; k += 1) {
    if (n.getX(k) * p.getX(k) + n.getZ(k) * p.getZ(k) > 0) n.setXYZ(k, -n.getX(k), -n.getY(k), -n.getZ(k));
  }
  return geometry;
}

/** A koi's body, one unit long: rings along it, its skin's picture wrapped round with the back at the middle. */
function koiBodyGeometry(THREE) {
  const deepest = 0.33;
  const shape = (t, most, least) => (t < deepest
    ? most * Math.sqrt(Math.max(0, 1 - ((deepest - t) / deepest) ** 2)) ** 0.85
    : least + (most - least) * 0.5 * (1 + Math.cos((Math.PI * (t - deepest)) / (BODY_END - deepest))));
  const rings = 32;
  const around = 22;
  const position = [0.5, -0.008, 0];
  const uv = [0, 0.5];
  const fin = [0, 0, 0, 0];
  const index = [];
  const ring = [[0]];
  for (let k = 1; k <= rings; k += 1) {
    const t = (k / rings) ** 1.15 * BODY_END;
    const halfWidth = shape(t, 0.1, 0.02);
    const halfHeight = shape(t, 0.1, 0.034);
    const first = position.length / 3;
    const indices = [];
    for (let i = 0; i <= around; i += 1) {
      // From the belly round its right side to the back, and down its left.
      const phi = (i / around) * TAU;
      const up = -Math.cos(phi);
      const y = up * halfHeight * (up > 0 ? 1.02 : 0.86) - 0.006;
      position.push(0.5 - t, y, Math.sin(phi) * halfWidth);
      uv.push(t / BODY_END, phi / TAU);
      fin.push(0, 0, 0, t);
      indices.push(first + i);
    }
    ring.push(indices);
  }
  for (let s = 0; s + 1 < ring.length; s += 1) {
    const [a, b] = [ring[s], ring[s + 1]];
    for (let i = 0; i < around; i += 1) {
      if (a.length === 1) index.push(a[0], b[i], b[i + 1]);
      else index.push(a[i], b[i], b[i + 1], a[i], b[i + 1], a[i + 1]);
    }
  }
  const last = ring[ring.length - 1];
  const tip = position.length / 3;
  position.push(0.5 - BODY_END - 0.015, -0.006, 0);
  uv.push(1, 0.5);
  fin.push(0, 0, 0, BODY_END);
  for (let i = 0; i < around; i += 1) index.push(last[i], tip, last[i + 1]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('aFin', new THREE.Float32BufferAttribute(fin, 4));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** A koi's fins, one unit long like its body: the tail, the dorsal, the pectorals, the pelvics and the anal fin. */
function koiFinsGeometry(THREE) {
  const position = [];
  const normal = [];
  const uv = [];
  const fin = [];
  const index = [];
  // A fin as a grid: `at(s, w)` a point, s from its base (0) to its edge (1), w across it (0 to 1).
  const sheet = (part, side, rows, cols, at, facing) => {
    const first = position.length / 3;
    for (let r = 0; r <= rows; r += 1) {
      for (let c = 0; c <= cols; c += 1) {
        const [s, w] = [r / rows, c / cols];
        position.push(...at(s, w));
        normal.push(...facing);
        uv.push(s, w);
        fin.push(part, s, side, 0);
      }
    }
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const a = first + r * (cols + 1) + c;
        const b = a + cols + 1;
        index.push(a, b, b + 1, a, b + 1, a + 1);
      }
    }
  };
  // The tail: a fan from the narrow stem, forked at its middle.
  sheet(1, 0, 6, 10, (s, w) => {
    const across = w * 2 - 1;
    const tipT = 0.88 + 0.12 * Math.abs(across) ** 0.75;
    const t = mix(BODY_END - 0.03, tipT, s);
    const y = mix(across * 0.03, across * 0.135, s) - 0.006;
    return [0.5 - t, y, 0];
  }, [0, 0, 1]);
  // The dorsal fin along the back.
  sheet(2, 0, 3, 8, (s, w) => {
    const t = mix(0.34, 0.66, w) + s * 0.035;
    const base = 0.1 * (1 - 0.6 * ((t - 0.34) / 0.32) ** 1.3);
    return [0.5 - t, base + s * 0.07 * (1 - 0.55 * w) * Math.sin(Math.PI * (0.12 + 0.88 * Math.min(1, w * 1.3 + 0.05))), 0];
  }, [0, 0, 1]);
  // The pectoral fins: fans out to each side and back, tilted down.
  for (const side of [-1, 1]) {
    sheet(3, side, 4, 7, (s, w) => {
      const baseT = mix(0.16, 0.23, w);
      const out = mix(0.5, 1.15, w);
      const length = 0.14 * Math.sin(Math.PI * (0.12 + 0.8 * w)) + 0.02;
      const dx = -Math.sin(out) * 0.9;
      const dz = Math.cos(out) * side;
      return [0.5 - baseT + dx * length * s, -0.06 - s * length * 0.28, side * 0.065 + dz * length * s];
    }, [0, 1, 0]);
  }
  // The pelvic fins, smaller, under the belly.
  for (const side of [-1, 1]) {
    sheet(4, side, 3, 5, (s, w) => {
      const baseT = mix(0.44, 0.5, w);
      const length = 0.075 * Math.sin(Math.PI * (0.15 + 0.75 * w)) + 0.01;
      return [0.5 - baseT - length * s * 0.6, -0.075 - s * length * 0.45, side * (0.035 + length * s * 0.7)];
    }, [0, 1, 0]);
  }
  // The anal fin under the tail.
  sheet(5, 0, 2, 4, (s, w) => {
    const t = mix(0.62, 0.71, w) + s * 0.02;
    return [0.5 - t, -0.055 - s * 0.04 * (1 - 0.5 * w), 0];
  }, [0, 0, 1]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('aFin', new THREE.Float32BufferAttribute(fin, 4));
  geometry.setIndex(index);
  return geometry;
}

/** Merges geometries with a colour each (position, normal, colour, and an optional sway). */
function merged(THREE, parts) {
  const position = [];
  const normal = [];
  const colour = [];
  const sway = [];
  const index = [];
  for (const { geometry, colour: rgbOf, sway: swayOf } of parts) {
    const first = position.length / 3;
    const p = geometry.attributes.position;
    const n = geometry.attributes.normal;
    for (let i = 0; i < p.count; i += 1) {
      position.push(p.getX(i), p.getY(i), p.getZ(i));
      normal.push(n.getX(i), n.getY(i), n.getZ(i));
      const c = typeof rgbOf === 'function' ? rgbOf(p.getX(i), p.getY(i), p.getZ(i), i) : rgbOf;
      colour.push(...c);
      const s = typeof swayOf === 'function' ? swayOf(p.getX(i), p.getY(i), p.getZ(i), i) : swayOf || [0, 0, 0];
      sway.push(...s);
    }
    if (geometry.index) for (let i = 0; i < geometry.index.count; i += 1) index.push(first + geometry.index.getX(i));
    else for (let i = 0; i < p.count; i += 1) index.push(first + i);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
  geometry.setAttribute('aSway', new THREE.Float32BufferAttribute(sway, 3));
  geometry.setIndex(index);
  return geometry;
}

/** A rounded stone: an icosphere pushed about by noise, flattened below. */
function boulder(THREE, { sx, sy, sz, seed, flat = -0.45, detail = 4 }) {
  const geometry = new THREE.IcosahedronGeometry(1, detail);
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i += 1) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const bump = 0.82 + 0.36 * fbm3(x * 1.6 + seed, y * 1.6, z * 1.6 - seed);
    p.setXYZ(i, x * bump * sx, Math.max(flat, y * bump) * sy, z * bump * sz);
  }
  smoothNormals(geometry);
  return geometry;
}

/**
 * Normals averaged over the corners that share a place. Three's icosahedron
 * gives each face corners of its own, and its own normals lit each face flat.
 */
function smoothNormals(geometry) {
  geometry.computeVertexNormals();
  const p = geometry.attributes.position;
  const n = geometry.attributes.normal;
  const sums = new Map();
  const keyOf = (i) => `${Math.round(p.getX(i) * 1e5)},${Math.round(p.getY(i) * 1e5)},${Math.round(p.getZ(i) * 1e5)}`;
  for (let i = 0; i < p.count; i += 1) {
    const key = keyOf(i);
    const sum = sums.get(key) ?? [0, 0, 0];
    sum[0] += n.getX(i);
    sum[1] += n.getY(i);
    sum[2] += n.getZ(i);
    sums.set(key, sum);
  }
  for (let i = 0; i < p.count; i += 1) {
    const [x, y, z] = sums.get(keyOf(i));
    const length = Math.hypot(x, y, z) || 1;
    n.setXYZ(i, x / length, y / length, z / length);
  }
  n.needsUpdate = true;
}

/**
 * The coping: flagstones laid round the edge, reaching a little over the
 * water. Each is cut straight on its outer side and its ends, flat on top
 * with a hewn roughness and a slight tilt of its own, its edges eased by a
 * few millimetres; its sides are hard, down to the floor.
 */
function copingGeometry(THREE, random) {
  const stones = [];
  let a = -Math.PI;
  const tones = [[0.5, 0.48, 0.45], [0.44, 0.43, 0.41], [0.56, 0.52, 0.46], [0.4, 0.39, 0.37], [0.52, 0.49, 0.43], [0.47, 0.45, 0.4]];
  while (a < Math.PI - 0.05) {
    const r = edgeAt(a);
    const length = 0.15 + random() * 0.11;
    let a1 = Math.min(Math.PI, a + length / r);
    if (Math.PI - a1 < 0.12) a1 = Math.PI;
    const gap = 0.006 / r;
    stones.push({
      a0: a + gap,
      a1: a1 - gap,
      out0: COPING * (0.74 + random() * 0.4),
      out1: COPING * (0.74 + random() * 0.4),
      // The ends cut a little off the line to the middle.
      skew0: (random() - 0.5) * 0.25,
      skew1: (random() - 0.5) * 0.25,
      height: 0.03 + random() * 0.012,
      tilt: [(random() - 0.5) * 0.05, (random() - 0.5) * 0.05],
      tone: tones[Math.floor(random() * tones.length)].map((c) => c * (0.9 + random() * 0.16)),
      seed: random() * 100,
    });
    a = a1;
  }
  const EASE = 0.005;
  // Rows and columns crowd the edges, so that the easing is a narrow band, not a cushion.
  const steps = (span, count) => {
    const inset = Math.min(0.3, EASE / span);
    const out = [0, inset * 0.35, inset, inset * 2.2];
    for (let k = 1; k < count; k += 1) out.push(mix(inset * 2.2, 1 - inset * 2.2, k / count));
    out.push(1 - inset * 2.2, 1 - inset, 1 - inset * 0.35, 1);
    return out;
  };
  const parts = [];
  for (const stone of stones) {
    const middle = (stone.a0 + stone.a1) / 2;
    const span = (stone.a1 - stone.a0) * edgeAt(middle);
    const across = (stone.out0 + stone.out1) / 2 + OVERHANG;
    const us = steps(span, Math.max(4, Math.round(span / 0.025)));
    const ws = steps(across, 5);
    // Where the outer edge's two corners are: a straight cut between them.
    const corner = (u) => {
      const ang = mix(stone.a0, stone.a1, u) + (u < 0.5 ? stone.skew0 : stone.skew1) * 0.15;
      const out = edgeAt(ang) + (u < 0.5 ? stone.out0 : stone.out1);
      return [Math.cos(ang) * out, Math.sin(ang) * out];
    };
    const outerA = corner(0);
    const outerB = corner(1);
    const position = [];
    const index = [];
    const grid = [];
    for (let j = 0; j < ws.length; j += 1) {
      const line = [];
      const w = ws[j];
      for (let i = 0; i < us.length; i += 1) {
        const u = us[i];
        const ang = mix(stone.a0, stone.a1, u);
        const inner = edgeAt(ang) - OVERHANG + (noise2(ang * 6 + stone.seed, 1) - 0.5) * 0.008;
        const ix = Math.cos(ang) * inner;
        const iz = Math.sin(ang) * inner;
        // The ends run from the inner edge to the outer corners, skewed.
        const endShift = u < 0.5 ? stone.skew0 * (1 - u * 2) : stone.skew1 * (u * 2 - 1);
        const ox = mix(outerA[0], outerB[0], u) + Math.cos(ang + Math.PI / 2) * endShift * 0.01;
        const oz = mix(outerA[1], outerB[1], u) + Math.sin(ang + Math.PI / 2) * endShift * 0.01;
        const x = mix(ix, ox, w);
        const z = mix(iz, oz, w);
        const toEdge = Math.min(u * span, (1 - u) * span, w * across, (1 - w) * across);
        const e = Math.min(toEdge, EASE);
        const ease = EASE - Math.sqrt(Math.max(0, EASE * EASE - (EASE - e) ** 2));
        const hewn = (fbm3(x * 22, stone.seed, z * 22) - 0.5) * 0.0035 + (noise3(x * 70, stone.seed * 2, z * 70) - 0.5) * 0.0012;
        const tilt = (x - Math.cos(middle) * edgeAt(middle)) * stone.tilt[0] + (z - Math.sin(middle) * edgeAt(middle)) * stone.tilt[1];
        const y = stone.height + hewn + tilt - ease * 1.1;
        line.push(position.length / 3);
        position.push(x, y, z);
      }
      grid.push(line);
    }
    const rows = ws.length - 1;
    const cols = us.length - 1;
    for (let j = 0; j < rows; j += 1) {
      for (let i = 0; i < cols; i += 1) {
        const [p00, p10, p01, p11] = [grid[j][i], grid[j][i + 1], grid[j + 1][i], grid[j + 1][i + 1]];
        index.push(p00, p01, p11, p00, p11, p10);
      }
    }
    const topCount = position.length / 3;
    // The sides, down to the floor, with vertices of their own so that the top's edge stays sharp.
    const border = [];
    for (let i = 0; i <= cols; i += 1) border.push(grid[0][i]);
    for (let j = 1; j <= rows; j += 1) border.push(grid[j][cols]);
    for (let i = cols - 1; i >= 0; i -= 1) border.push(grid[rows][i]);
    for (let j = rows - 1; j >= 1; j -= 1) border.push(grid[j][0]);
    const sideTop = border.map((k) => {
      const at = position.length / 3;
      position.push(position[k * 3], position[k * 3 + 1], position[k * 3 + 2]);
      return at;
    });
    const sideBottom = border.map((k) => {
      const at = position.length / 3;
      position.push(position[k * 3], -0.003, position[k * 3 + 2]);
      return at;
    });
    for (let i = 0; i < border.length; i += 1) {
      const i1 = (i + 1) % border.length;
      index.push(sideTop[i], sideTop[i1], sideBottom[i1], sideTop[i], sideBottom[i1], sideBottom[i]);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    // Facing out of the stone whichever way the winding came out: up on top.
    const n = geometry.attributes.normal;
    let up = 0;
    for (let i = 0; i < topCount; i += 1) up += n.getY(i);
    if (up < 0) {
      for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
      geometry.setIndex(index);
      geometry.computeVertexNormals();
    }
    parts.push({ geometry, colour: stone.tone });
  }
  return merged(THREE, parts);
}

/** A clump of grass arching out from where it grows: blades as strips, yellow green, darker at the base. */
function grassClump(THREE, random, { blades = 60, tall = 0.26, spread = 0.07, colour = [0.62, 0.7, 0.24] }) {
  const parts = [];
  for (let b = 0; b < blades; b += 1) {
    const heading = random() * TAU;
    const length = tall * (0.55 + random() * 0.5);
    const lean = 0.5 + random() * 0.7;
    const width = 0.007 + random() * 0.004;
    const segments = 7;
    const position = [];
    const index = [];
    const root = [Math.cos(heading) * spread * random(), 0, Math.sin(heading) * spread * random()];
    for (let s = 0; s <= segments; s += 1) {
      const f = s / segments;
      const out = Math.sin(f * lean * 1.4) * length * 0.7;
      const up = Math.sin(f * Math.PI * 0.55) * length * (1 - lean * 0.35) - f * f * length * lean * 0.25;
      const half = width * (1 - f * 0.92) * 0.5;
      const [cx, cz] = [root[0] + Math.cos(heading) * out, root[2] + Math.sin(heading) * out];
      const [px, pz] = [-Math.sin(heading) * half, Math.cos(heading) * half];
      position.push(cx - px, up, cz - pz, cx + px, up, cz + pz);
      if (s) {
        const k = (s - 1) * 2;
        index.push(k, k + 1, k + 3, k, k + 3, k + 2);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    const tone = 0.85 + random() * 0.3;
    parts.push({ geometry, colour: (x, y) => [colour[0] * tone * (0.55 + 0.45 * Math.min(1, y / (tall * 0.5))), colour[1] * tone * (0.6 + 0.4 * Math.min(1, y / (tall * 0.5))), colour[2] * tone] });
  }
  return merged(THREE, parts);
}

/** Iris leaves: flat swords rising from the shelf through the water and up into the room, fanned. */
function irisGeometry(THREE, random, { blades = 13, base = [0, 0, 0], tall = 0.55 }) {
  const parts = [];
  for (let b = 0; b < blades; b += 1) {
    const fan = (b / (blades - 1) - 0.5) * 1.1 + (random() - 0.5) * 0.15;
    const facing = 0.3 + (random() - 0.5) * 0.5;
    const length = tall * (0.65 + random() * 0.4);
    const width = 0.018 + random() * 0.006;
    const segments = 10;
    const position = [];
    const index = [];
    const lean = fan * 0.45;
    for (let s = 0; s <= segments; s += 1) {
      const f = s / segments;
      const h = base[1] + f * length;
      const out = Math.sin(lean) * f * length + f * f * 0.04 * Math.sign(fan || 1);
      const half = width * 0.5 * (f < 0.85 ? 1 : (1 - f) / 0.15);
      const [cx, cz] = [base[0] + Math.cos(facing) * out, base[2] + Math.sin(facing) * out];
      const [px, pz] = [-Math.sin(facing) * half, Math.cos(facing) * half];
      position.push(cx - px, h, cz - pz, cx + px, h, cz + pz);
      if (s) {
        const k = (s - 1) * 2;
        index.push(k, k + 1, k + 3, k, k + 3, k + 2);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    const tone = 0.88 + random() * 0.24;
    parts.push({ geometry, colour: (x, y) => [0.3 * tone, (0.46 + 0.1 * Math.min(1, (y - base[1]) / tall)) * tone, 0.32 * tone], sway: (x, y) => [Math.max(0, (y - base[1]) / tall), b * 1.7, 0.012] });
  }
  return merged(THREE, parts);
}

/** Weeds on the bed: strands with a sway each, in tufts. */
function weedGeometry(THREE, random, tufts) {
  const parts = [];
  for (const [tx, tz, count, tall] of tufts) {
    for (let k = 0; k < count; k += 1) {
      const x = tx + (random() - 0.5) * 0.07;
      const z = tz + (random() - 0.5) * 0.07;
      const y0 = bedAt(x, z);
      const length = Math.min(tall * (0.5 + random() * 0.6), WATER_Y - y0 - 0.02);
      const heading = random() * TAU;
      const segments = 8;
      const position = [];
      const index = [];
      for (let s = 0; s <= segments; s += 1) {
        const f = s / segments;
        const half = 0.006 * (1 - f * 0.6) * (0.7 + 0.6 * Math.abs(Math.sin(f * 23 + k)));
        const bow = Math.sin(f * 1.4) * 0.02;
        const [cx, cz] = [x + Math.cos(heading) * bow, z + Math.sin(heading) * bow];
        const [px, pz] = [-Math.sin(heading) * half, Math.cos(heading) * half];
        position.push(cx - px, y0 + f * length, cz - pz, cx + px, y0 + f * length, cz + pz);
        if (s) {
          const q = (s - 1) * 2;
          index.push(q, q + 1, q + 3, q, q + 3, q + 2);
        }
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
      geometry.setIndex(index);
      geometry.computeVertexNormals();
      const tone = 0.75 + random() * 0.4;
      const phase = random() * TAU;
      parts.push({ geometry, colour: (px, py) => [0.17 * tone, (0.34 + 0.12 * ((py - y0) / length)) * tone, 0.12 * tone], sway: (px, py) => [(py - y0) / Math.max(length, 1e-3), phase, 0.03] });
    }
  }
  return merged(THREE, parts);
}

/** A lily pad: round, with a notch to its middle, its rim turned up a little. One unit across its radius. */
function padGeometry(THREE) {
  const position = [0, 0, 0];
  const uv = [0.5, 0.5];
  const index = [];
  const segments = 40;
  const rings = 4;
  const notch = 0.16;
  for (let j = 1; j <= rings; j += 1) {
    const r = j / rings;
    for (let i = 0; i <= segments; i += 1) {
      const a = notch / 2 + (i / segments) * (TAU - notch);
      const lift = r > 0.85 ? (r - 0.85) * 0.25 : 0;
      position.push(Math.cos(a) * r, -0.015 * r + lift, Math.sin(a) * r);
      uv.push(0.5 + Math.cos(a) * r * 0.5, 0.5 + Math.sin(a) * r * 0.5);
    }
  }
  for (let i = 0; i < segments; i += 1) index.push(0, 1 + i + 1, 1 + i);
  for (let j = 1; j < rings; j += 1) {
    const a = 1 + (j - 1) * (segments + 1);
    const b = 1 + j * (segments + 1);
    for (let i = 0; i < segments; i += 1) index.push(a + i, a + i + 1, b + i + 1, a + i, b + i + 1, b + i);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const n = geometry.attributes.normal;
  for (let k = 0; k < n.count; k += 1) if (n.getY(k) < 0) n.setXYZ(k, -n.getX(k), -n.getY(k), -n.getZ(k));
  return geometry;
}

function padTexture(THREE) {
  const canvas = canvasOf(256);
  const ctx = canvas.getContext('2d');
  const random = seeded(61);
  const g = ctx.createRadialGradient(128, 128, 4, 128, 128, 128);
  g.addColorStop(0, '#4f8a39');
  g.addColorStop(0.75, '#3a7430');
  g.addColorStop(0.95, '#4a5a2a');
  g.addColorStop(1, '#6b3d3a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = 'rgba(160, 200, 120, 0.4)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 26; i += 1) {
    const a = (i / 26) * TAU;
    ctx.beginPath();
    ctx.moveTo(128, 128);
    let [x, y] = [128, 128];
    for (let s = 1; s <= 6; s += 1) {
      const r = (s / 6) * 124;
      x = 128 + Math.cos(a + Math.sin(s + i) * 0.03) * r;
      y = 128 + Math.sin(a + Math.sin(s + i) * 0.03) * r;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  for (let i = 0; i < 40; i += 1) {
    ctx.fillStyle = random() < 0.6 ? `rgba(90, 120, 40, ${0.15 + random() * 0.25})` : `rgba(150, 140, 60, ${0.2 + random() * 0.2})`;
    ctx.beginPath();
    ctx.arc(random() * 256, random() * 256, 2 + random() * 9, 0, TAU);
    ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** A water lily: rings of petals round a golden middle, open or a bud. */
function flowerGeometry(THREE, { colour, open }) {
  const parts = [];
  const tip = colour === 'pink' ? [0.93, 0.5, 0.66] : [0.98, 0.97, 0.94];
  const base = colour === 'pink' ? [0.99, 0.86, 0.9] : [0.9, 0.95, 0.85];
  const rings = [[10, 0.95, 0.32], [9, 0.82, 0.75], [7, 0.62, 1.15]];
  rings.forEach(([count, length, rise], ring) => {
    for (let i = 0; i < count; i += 1) {
      const heading = (i / count) * TAU + ring * 0.33;
      const tilt = mix(1.45, rise, open);
      const position = [];
      const index = [];
      const segments = 6;
      for (let s = 0; s <= segments; s += 1) {
        const f = s / segments;
        const half = 0.22 * Math.sin(Math.PI * Math.min(1, f * 0.95 + 0.05)) * (1 - f * 0.35);
        const curl = f * f * 0.35;
        const along = f * length;
        const r = Math.cos(tilt + curl) * along + 0.06;
        const y = Math.sin(tilt + curl) * along * 0.9;
        const [cx, cz] = [Math.cos(heading) * r, Math.sin(heading) * r];
        const [px, pz] = [-Math.sin(heading) * half, Math.cos(heading) * half];
        position.push(cx - px, y + half * 0.15, cz - pz, cx + px, y + half * 0.15, cz + pz);
        if (s) {
          const k = (s - 1) * 2;
          index.push(k, k + 1, k + 3, k, k + 3, k + 2);
        }
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
      geometry.setIndex(index);
      geometry.computeVertexNormals();
      parts.push({ geometry, colour: (x, y, z) => {
        const f = Math.min(1, Math.hypot(x, z) / (length + 0.06));
        return base.map((c, k) => mix(c, tip[k], f * f));
      } });
    }
  });
  // The golden middle and its stamens.
  const middle = new THREE.CylinderGeometry(0.11, 0.09, 0.08, 16).translate(0, 0.05, 0);
  parts.push({ geometry: middle, colour: [0.96, 0.78, 0.2] });
  for (let i = 0; i < 18; i += 1) {
    const a = (i / 18) * TAU;
    const stamen = new THREE.CylinderGeometry(0.008, 0.012, 0.12, 5).rotateZ(-0.5).rotateY(-a).translate(Math.cos(a) * 0.12, 0.12, Math.sin(a) * 0.12);
    parts.push({ geometry: stamen, colour: [0.98, 0.84, 0.25] });
  }
  return merged(THREE, parts.map((part) => ({ ...part, geometry: part.geometry.index ? part.geometry : part.geometry })));
}

/** A water strider: a slim body on six legs, the middle and hind pairs long, splayed on the water. */
function striderGeometry(THREE) {
  const parts = [];
  parts.push({ geometry: new THREE.SphereGeometry(1, 10, 6).scale(0.0065, 0.0016, 0.0013).translate(0, 0.0028, 0), colour: [0.16, 0.12, 0.09] });
  parts.push({ geometry: new THREE.SphereGeometry(1, 8, 6).scale(0.0018, 0.0014, 0.0014).translate(0.0068, 0.003, 0), colour: [0.12, 0.09, 0.07] });
  const leg = (from, knee, foot) => {
    for (const [a, b] of [[from, knee], [knee, foot]]) {
      const d = new THREE.Vector3().subVectors(new THREE.Vector3(...b), new THREE.Vector3(...a));
      const geometry = new THREE.CylinderGeometry(0.00028, 0.00028, d.length(), 4);
      geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
      geometry.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
      parts.push({ geometry, colour: [0.1, 0.08, 0.06] });
    }
  };
  for (const side of [-1, 1]) {
    leg([0.0045, 0.003, side * 0.001], [0.007, 0.004, side * 0.003], [0.0095, 0.0006, side * 0.004]);
    leg([0.001, 0.003, side * 0.0012], [0.004, 0.006, side * 0.008], [0.011, 0.0004, side * 0.016]);
    leg([-0.001, 0.003, side * 0.0012], [-0.004, 0.0055, side * 0.007], [-0.012, 0.0004, side * 0.013]);
  }
  return merged(THREE, parts);
}

/** Where a strider's feet dimple the water, in its own axes: they cast the round shades on the bed. */
const STRIDER_FEET = [[0.011, 0.016], [0.011, -0.016], [-0.012, 0.013], [-0.012, -0.013]];

/** A fallen leaf: an oval with a point, a little curled, autumn yellow. */
function leafGeometry(THREE) {
  const shape = new THREE.Shape();
  shape.moveTo(-0.5, 0);
  shape.bezierCurveTo(-0.35, 0.32, 0.2, 0.34, 0.5, 0);
  shape.bezierCurveTo(0.2, -0.34, -0.35, -0.32, -0.5, 0);
  const geometry = new THREE.ShapeGeometry(shape, 12);
  geometry.rotateX(-Math.PI / 2);
  const p = geometry.attributes.position;
  const uv = [];
  for (let i = 0; i < p.count; i += 1) {
    const [x, z] = [p.getX(i), p.getZ(i)];
    p.setY(i, z * z * 0.6 + x * x * 0.1);
    uv.push(x + 0.5, z / 0.68 + 0.5);
  }
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  return geometry;
}

function leafTexture(THREE) {
  const canvas = canvasOf(128, 96);
  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 128, 0);
  g.addColorStop(0, '#b65a1e');
  g.addColorStop(0.5, '#d99a2b');
  g.addColorStop(1, '#c9b24a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 96);
  ctx.strokeStyle = 'rgba(120, 60, 20, 0.6)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, 48);
  ctx.lineTo(128, 48);
  for (let i = 1; i < 7; i += 1) {
    ctx.moveTo(i * 18, 48);
    ctx.lineTo(i * 18 + 14, 20);
    ctx.moveTo(i * 18, 48);
    ctx.lineTo(i * 18 + 14, 76);
  }
  ctx.stroke();
  const random = seeded(71);
  for (let i = 0; i < 12; i += 1) {
    ctx.fillStyle = `rgba(90, 50, 20, ${0.2 + random() * 0.3})`;
    ctx.beginPath();
    ctx.arc(random() * 128, 20 + random() * 56, 1 + random() * 3, 0, TAU);
    ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** A soft round spot, for pollen and shades. */
function spotTexture(THREE) {
  const canvas = canvasOf(32);
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, 'rgba(255, 255, 255, 1)');
  g.addColorStop(0.5, 'rgba(255, 255, 255, 0.7)');
  g.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(canvas);
}

/** A flat ring under the coping, from the pond's edge out to where every stone still covers it. */
function mortarGeometry(THREE) {
  const position = [];
  const index = [];
  const segments = 160;
  for (let i = 0; i <= segments; i += 1) {
    const a = -Math.PI + (i / segments) * TAU;
    const r = edgeAt(a);
    for (const grow of [0.0015, COPING * 0.7]) position.push(Math.cos(a) * (r + grow), 0.0015, Math.sin(a) * (r + grow));
  }
  for (let i = 0; i < segments; i += 1) {
    const [a, b] = [i * 2, i * 2 + 2];
    index.push(a, b, b + 1, a, b + 1, a + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  // Up, whichever way the winding came out.
  if (geometry.attributes.normal.getY(0) < 0) {
    for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
    geometry.setIndex(index);
    geometry.computeVertexNormals();
  }
  return geometry;
}

/** A ring of soft shade round the coping, where it meets the floor. */
function contactShade(THREE) {
  const position = [];
  const alpha = [];
  const index = [];
  const segments = 160;
  for (let i = 0; i <= segments; i += 1) {
    const a = -Math.PI + (i / segments) * TAU;
    const r = edgeAt(a);
    for (const [grow, shade] of [[COPING * 0.7, 0.5], [COPING * 1.25, 0.3], [COPING * 2.1, 0]]) {
      position.push(Math.cos(a) * (r + grow), 0.001, Math.sin(a) * (r + grow));
      alpha.push(shade);
    }
  }
  for (let i = 0; i < segments; i += 1) {
    for (let k = 0; k < 2; k += 1) {
      const a = i * 3 + k;
      const b = a + 3;
      index.push(a, b, b + 1, a, b + 1, a + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('aShade', new THREE.Float32BufferAttribute(alpha, 1));
  geometry.setIndex(index);
  return geometry;
}

/**
 * The outline shown on the floor before the pond is sunk: its edge and
 * the coping's outer reach, a line of dashes where the floor is only taken
 * to be there.
 */
export function pondOutline(THREE, { dashed = false, colour = 0xeef6f0 } = {}) {
  const group = new THREE.Group();
  group.name = dashed ? 'pond outline, dashed' : 'pond outline';
  const material = new THREE.MeshBasicMaterial({ color: colour, side: THREE.DoubleSide, transparent: true, opacity: 0.85, depthWrite: false });
  const position = [];
  const index = [];
  const ring = (grow, width) => {
    const steps = 360;
    const points = [];
    for (let i = 0; i <= steps; i += 1) {
      const a = -Math.PI + (i / steps) * TAU;
      const r = edgeAt(a) + grow;
      points.push([Math.cos(a) * r, Math.sin(a) * r]);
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
        const l = Math.hypot(qx - px, qz - pz) || 1;
        const [nx, nz] = [-(qz - pz) / l, (qx - px) / l];
        position.push(x - (nx * width) / 2, 0, z - (nz * width) / 2, x + (nx * width) / 2, 0, z + (nz * width) / 2);
        if (made) {
          const k = first + 2 * (made - 1);
          index.push(k, k + 1, k + 3, k, k + 3, k + 2);
        }
        made += 1;
      }
    };
    if (dashed) {
      const count = Math.max(1, Math.round(total / 0.08));
      const step = total / count;
      for (let i = 0; i < count; i += 1) strip(i * step, i * step + step * 0.55);
    } else {
      strip(0, total);
    }
  };
  ring(0, 0.012);
  ring(COPING, 0.008);
  const outline = new THREE.BufferGeometry();
  outline.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  outline.setIndex(index);
  group.add(new THREE.Mesh(outline, material));
  if (!dashed) {
    const shape = new THREE.Shape();
    outlinePointsAt(0).forEach(([x, z], i) => (i ? shape.lineTo(x, -z) : shape.moveTo(x, -z)));
    const fill = new THREE.Mesh(
      new THREE.ShapeGeometry(shape, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x7fc4b0, side: THREE.DoubleSide, transparent: true, opacity: 0.16, depthWrite: false }),
    );
    group.add(fill);
  }
  for (const part of group.children) part.renderOrder = 5;
  return group;
}

function outlinePointsAt(grow, count = 120) {
  const points = [];
  for (let i = 0; i < count; i += 1) {
    const a = -Math.PI + (i / count) * TAU;
    const r = edgeAt(a) + grow;
    points.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return points;
}

// ------------------------------------------------------------------ the pond, drawn

export class KoiPond {
  constructor(THREE, { detail = 'full' } = {}) {
    this.THREE = THREE;
    this.detail = detail === 'lite' ? 'lite' : 'full';
    const counts = COUNTS[this.detail];
    this.time = 0;
    this.root = new THREE.Group();
    this.root.name = 'koi pond';
    this.pond = new THREE.Group();
    this.pond.name = 'under the floor';
    this.root.add(this.pond);
    // The pond is kept below the floor, what is in the room above it.
    this.pondPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
    this.roomPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.inverse = new THREE.Matrix4();
    const random = seeded(19);

    this.ripples = new Ripples();
    const { nx, nz, cell } = this.ripples;
    this.rippleBytes = new Uint8Array(nx * nz * 4);
    this.ripples.pack(this.rippleBytes);
    this.rippleTexture = new THREE.DataTexture(this.rippleBytes, nx, nz, THREE.RGBAFormat);
    this.rippleTexture.magFilter = THREE.LinearFilter;
    this.rippleTexture.minFilter = THREE.LinearFilter;
    this.rippleTexture.generateMipmaps = false;
    this.rippleTexture.needsUpdate = true;
    this.noise = noiseTexture(THREE, 128);
    this.caustics = causticsTexture(THREE, 256, 6);
    const pebbles = canvasOf(512);
    paintPebbles(pebbles);
    this.pebbles = repeating(THREE, new THREE.CanvasTexture(pebbles));
    this.pebbles.colorSpace = THREE.SRGBColorSpace;
    this.skins = skinsTexture(THREE);
    const sun = new THREE.Vector3(...SUN).normalize();
    this.uniforms = {
      uTime: { value: 0 },
      uEye: { value: new THREE.Vector3(0, 1.4, 1.2) },
      uSun: { value: sun },
      uRipples: { value: this.rippleTexture },
      uField: { value: new THREE.Vector4(this.ripples.x0 - cell / 2, this.ripples.z0 - cell / 2, 1 / (cell * nx), 1 / (cell * nz)) },
      uCaustics: { value: this.caustics },
      uNoise: { value: this.noise },
      uRain: { value: 0 },
      uDetail: { value: this.detail === 'full' ? 1 : 0 },
    };
    const pondMaterial = (vertexShader, fragmentShader, extra = {}, uniforms = {}) => new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: { ...this.uniforms, ...uniforms },
      clipping: true,
      clippingPlanes: [this.pondPlane],
      stencilWrite: true,
      stencilRef: MOUTH,
      stencilFunc: THREE.EqualStencilFunc,
      ...extra,
    });
    const inPondMesh = (mesh, order) => {
      mesh.renderOrder = order;
      mesh.frustumCulled = false;
      this.pond.add(mesh);
      return mesh;
    };

    // ---------------------------------------------------------------- the room's side

    // The pond's own light, from above and to one side: it casts the
    // stones' shades on the floor, and the pond's shaders take it as theirs.
    this.light = new THREE.DirectionalLight(0xfff6e8, 2.1);
    this.light.position.copy(sun).multiplyScalar(2.2);
    this.light.target.position.set(0, 0, 0);
    this.light.castShadow = true;
    this.light.shadow.mapSize.set(counts.shadowMap, counts.shadowMap);
    Object.assign(this.light.shadow.camera, { left: -1.15, right: 1.15, top: 1.15, bottom: -1.15, near: 0.4, far: 5 });
    this.light.shadow.bias = -0.0006;
    this.light.shadow.normalBias = 0.01;
    this.light.shadow.radius = 4;
    this.root.add(this.light, this.light.target);

    const stoneCanvas = canvasOf(256);
    paintStone(stoneCanvas);
    this.stoneTexture = repeating(THREE, new THREE.CanvasTexture(stoneCanvas));
    this.stoneTexture.colorSpace = THREE.SRGBColorSpace;
    const stoneMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, map: this.stoneTexture, roughness: 0.88, metalness: 0 });
    this.stoneMaterial = stoneMaterial;
    const coping = copingGeometry(THREE, random);
    // The stone's picture by where it lies on the floor.
    const uv = [];
    const cp = coping.attributes.position;
    for (let i = 0; i < cp.count; i += 1) uv.push(cp.getX(i) * 3.2, cp.getZ(i) * 3.2 + cp.getY(i) * 3.2);
    coping.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    this.coping = new THREE.Mesh(coping, stoneMaterial);
    this.coping.castShadow = true;
    this.coping.receiveShadow = true;
    this.coping.name = 'coping';
    this.root.add(this.coping);
    // The mortar the stones are bedded in, dark in the joints between them.
    this.mortar = new THREE.Mesh(mortarGeometry(THREE), new THREE.MeshStandardMaterial({ color: 0x3b3936, roughness: 0.95, metalness: 0 }));
    this.mortar.receiveShadow = true;
    this.mortar.name = 'mortar';
    this.root.add(this.mortar);

    const boulders = [
      { a: -2.05, out: 0.07, sx: 0.17, sy: 0.12, sz: 0.12, turn: 0.4, seed: 3 },
      { a: -2.5, out: 0.15, sx: 0.08, sy: 0.06, sz: 0.07, turn: 1.1, seed: 9 },
      { a: 0.3, out: 0.08, sx: 0.095, sy: 0.075, sz: 0.08, turn: -0.3, seed: 17 },
    ];
    const boulderParts = boulders.map((spec) => {
      const geometry = boulder(THREE, { ...spec, flat: -0.3, detail: 4 });
      const r = edgeAt(spec.a) + spec.out;
      geometry.rotateY(spec.turn).translate(Math.cos(spec.a) * r, spec.sy * 0.28, Math.sin(spec.a) * r);
      return {
        geometry,
        colour: (x, y, z) => {
          const n = fbm3(x * 14 + spec.seed, y * 14, z * 14);
          const lichen = Math.max(0, n - 0.58) * 2.2;
          return [mix(0.5, 0.62, n) + lichen * 0.1, mix(0.48, 0.6, n) + lichen * 0.14, mix(0.44, 0.52, n) + lichen * 0.02];
        },
      };
    });
    const boulderGeometry = merged(THREE, boulderParts);
    const buv = [];
    const bp = boulderGeometry.attributes.position;
    for (let i = 0; i < bp.count; i += 1) buv.push(bp.getX(i) * 4 + bp.getY(i) * 2, bp.getZ(i) * 4 + bp.getY(i) * 2);
    boulderGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(buv, 2));
    this.boulders = new THREE.Mesh(boulderGeometry, stoneMaterial);
    this.boulders.castShadow = true;
    this.boulders.receiveShadow = true;
    this.root.add(this.boulders);

    // Grass in two clumps beside the stones, swaying a little.
    this.swayUniform = { value: 0 };
    const grassMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide });
    grassMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.uSway = this.swayUniform;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uSway;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float lift = max(position.y, 0.0) * 4.0;
          transformed.x += sin(uSway * 1.3 + position.x * 9.0 + position.z * 7.0) * 0.012 * lift * lift;
          transformed.z += cos(uSway * 1.1 + position.z * 8.0) * 0.009 * lift * lift;`);
    };
    grassMaterial.customProgramCacheKey = () => 'quar-koi-grass';
    this.grassMaterial = grassMaterial;
    const clumps = [];
    for (const [a, out, tall, colour] of [[-2.3, 0.21, 0.27, [0.66, 0.72, 0.22]], [0.55, 0.2, 0.22, [0.48, 0.62, 0.2]], [-0.25, 0.24, 0.18, [0.5, 0.64, 0.24]]]) {
      const geometry = grassClump(THREE, random, { blades: 56, tall, spread: 0.06, colour });
      const r = edgeAt(a) + out;
      geometry.translate(Math.cos(a) * r, 0, Math.sin(a) * r);
      clumps.push({ geometry, colour: [1, 1, 1] });
    }
    const grassGeometry = merged(THREE, clumps.map(({ geometry }) => ({ geometry, colour: (x, y, z, i) => [geometry.attributes.color.getX(i), geometry.attributes.color.getY(i), geometry.attributes.color.getZ(i)] })));
    this.grass = new THREE.Mesh(grassGeometry, grassMaterial);
    this.grass.castShadow = true;
    this.root.add(this.grass);

    // Iris leaves at the back: above the floor in the room, below it in the pond.
    const irisAt = -1.25;
    const irisR = edgeAt(irisAt) * 0.84;
    const irisBase = [Math.cos(irisAt) * irisR, bedAt(Math.cos(irisAt) * irisR, Math.sin(irisAt) * irisR), Math.sin(irisAt) * irisR];
    const iris = irisGeometry(THREE, random, { base: irisBase, tall: 0.7 });
    this.irisRoom = new THREE.Mesh(iris, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide, clippingPlanes: [this.roomPlane] }));
    this.irisRoom.castShadow = true;
    this.irisRoom.customDepthMaterial = new THREE.MeshDepthMaterial({ clippingPlanes: [this.roomPlane], depthPacking: THREE.RGBADepthPacking });
    this.root.add(this.irisRoom);

    // The floor round the pond: the stones' shade on it, and a soft dark ring where they meet it.
    this.floorShadow = new THREE.Mesh(
      new THREE.CircleGeometry(1.6, 64).rotateX(-Math.PI / 2),
      new THREE.ShadowMaterial({ opacity: 0.34, depthWrite: false, stencilWrite: true, stencilRef: MOUTH, stencilFunc: THREE.NotEqualStencilFunc }),
    );
    this.floorShadow.receiveShadow = true;
    this.floorShadow.renderOrder = 2;
    this.floorShadow.position.y = 0.0005;
    this.root.add(this.floorShadow);
    this.shadeRing = new THREE.Mesh(contactShade(THREE), new THREE.ShaderMaterial({
      vertexShader: 'attribute float aShade; varying float vShade; void main() { vShade = aShade; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying float vShade; void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, vShade * 0.42); }',
      transparent: true,
      depthWrite: false,
      stencilWrite: true,
      stencilRef: MOUTH,
      stencilFunc: THREE.NotEqualStencilFunc,
    }));
    this.shadeRing.renderOrder = 2;
    this.shadeRing.frustumCulled = false;
    this.root.add(this.shadeRing);

    // ---------------------------------------------------------------- the mouth

    this.mouth = new THREE.Mesh(mouthGeometry(THREE), new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: false,
      side: THREE.DoubleSide,
      stencilWrite: true,
      stencilRef: MOUTH,
      stencilFunc: THREE.AlwaysStencilFunc,
      stencilZPass: THREE.ReplaceStencilOp,
    }));
    this.mouth.renderOrder = 1;
    this.mouth.name = 'mouth';
    this.root.add(this.mouth);

    // ---------------------------------------------------------------- the pond

    this.bed = inPondMesh(new THREE.Mesh(pondDisc(THREE, { rings: 44, segments: 144, reach: 1.03 }), pondMaterial(PLAIN_VERTEX, BED_FRAGMENT, {}, { uPebbles: { value: this.pebbles } })), 3);
    this.bed.name = 'bed';
    this.wall = inPondMesh(new THREE.Mesh(wallGeometry(THREE), pondMaterial(PLAIN_VERTEX, WALL_FRAGMENT, { side: THREE.DoubleSide })), 3);
    this.wall.name = 'wall';

    // Rocks on the bed, weeds in tufts, the iris's leaves under the water: one material, colours of their own.
    const rockParts = [];
    for (const [a, s, size, seed] of [[0.4, 0.35, 0.06, 2], [0.55, 0.42, 0.035, 5], [-2.7, 0.5, 0.05, 8], [1.9, 0.3, 0.045, 11], [-0.9, 0.62, 0.04, 14], [2.9, 0.7, 0.05, 21], [-1.6, 0.25, 0.03, 23]]) {
      const r = edgeAt(a) * s;
      const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
      const geometry = boulder(THREE, { sx: size, sy: size * 0.6, sz: size * 0.85, seed, flat: -0.4, detail: 2 });
      geometry.rotateY(seed).translate(x, bedAt(x, z) + size * 0.25, z);
      rockParts.push({ geometry, colour: (px, py, pz) => { const n = fbm3(px * 20 + seed, py * 20, pz * 20); return [0.34 + n * 0.22, 0.33 + n * 0.2, 0.29 + n * 0.16]; } });
    }
    const weedTufts = [];
    for (const [a, s, count, tall] of [[2.95, 0.78, 9, 0.12], [1.55, 0.8, 7, 0.11], [-2.9, 0.76, 8, 0.12], [0.9, 0.82, 6, 0.1], [-0.2, 0.3, 12, 0.32], [2.3, 0.4, 10, 0.3], [-2.4, 0.42, 9, 0.28]]) {
      const r = edgeAt(a) * s;
      weedTufts.push([Math.cos(a) * r, Math.sin(a) * r, count, tall]);
    }
    const weeds = weedGeometry(THREE, random, weedTufts);
    const things = merged(THREE, [
      ...rockParts,
      { geometry: weeds, colour: (x, y, z, i) => [weeds.attributes.color.getX(i), weeds.attributes.color.getY(i), weeds.attributes.color.getZ(i)], sway: (x, y, z, i) => [weeds.attributes.aSway.getX(i), weeds.attributes.aSway.getY(i), weeds.attributes.aSway.getZ(i)] },
      { geometry: iris, colour: (x, y, z, i) => [iris.attributes.color.getX(i), iris.attributes.color.getY(i), iris.attributes.color.getZ(i)], sway: [0, 0, 0] },
    ]);
    this.things = inPondMesh(new THREE.Mesh(things, pondMaterial(THINGS_VERTEX, THINGS_FRAGMENT, { side: THREE.DoubleSide })), 3);
    this.things.name = 'rocks, weeds and iris';

    // The koi: their bodies and, apart, their fins, which let the water through.
    this.koiCount = KOI.length;
    const bodyGeometry = koiBodyGeometry(THREE);
    const finGeometry = koiFinsGeometry(THREE);
    this.koiSkin = new THREE.InstancedBufferAttribute(new Float32Array(this.koiCount), 1);
    this.koiSwim = new THREE.InstancedBufferAttribute(new Float32Array(this.koiCount * 4), 4);
    this.koiFin = new THREE.InstancedBufferAttribute(new Float32Array(this.koiCount * 4), 4);
    for (const geometry of [bodyGeometry, finGeometry]) {
      geometry.setAttribute('aSkin', this.koiSkin);
      geometry.setAttribute('aSwim', this.koiSwim);
      geometry.setAttribute('aFinColour', this.koiFin);
    }
    this.koiBodies = inPondMesh(new THREE.InstancedMesh(bodyGeometry, pondMaterial(KOI_VERTEX, KOI_FRAGMENT, {}, { uSkins: { value: this.skins }, uFins: { value: 0 } }), this.koiCount), 4);
    this.koiFins = inPondMesh(new THREE.InstancedMesh(finGeometry, pondMaterial(KOI_VERTEX, KOI_FRAGMENT, { side: THREE.DoubleSide, transparent: true, depthWrite: false }, { uSkins: { value: this.skins }, uFins: { value: 1 } }), this.koiCount), 4);
    this.koiBodies.name = 'koi';
    this.koiFins.name = 'koi fins';
    KOI.forEach((spec, i) => {
      const row = VARIETIES.findIndex((variety) => variety.id === spec.variety);
      this.koiSkin.setX(i, row);
      const [colour, dark] = FINS[spec.variety];
      this.koiFin.setXYZW(i, colour[0], colour[1], colour[2], dark);
    });

    // Shades on the bed.
    this.mostShades = KOI.length + PADS.length + STRIDERS * 5 + 2;
    const shadeGeometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.shadeData = new THREE.InstancedBufferAttribute(new Float32Array(this.mostShades * 4), 4);
    shadeGeometry.setAttribute('aShade', this.shadeData);
    this.shades = inPondMesh(new THREE.InstancedMesh(shadeGeometry, pondMaterial(SHADE_VERTEX, SHADE_FRAGMENT, {
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.ZeroFactor,
      blendDst: THREE.SrcColorFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    }), this.mostShades), 3);
    this.shades.name = 'shades on the bed';

    // Bubbles.
    this.bubbles = inPondMesh(new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), pondMaterial(BUBBLE_VERTEX, BUBBLE_FRAGMENT, { transparent: true, depthWrite: false, premultipliedAlpha: true }), MOST_BUBBLES), 5);
    this.bubbles.count = 0;

    // The water's surface.
    this.water = inPondMesh(new THREE.Mesh(pondDisc(THREE, { rings: 40, segments: 144, reach: 1.0, y: WATER_Y, power: 0.8 }), pondMaterial(WATER_VERTEX, WATER_FRAGMENT, { transparent: true, depthWrite: false, premultipliedAlpha: true })), 6);
    this.water.name = 'water';

    // On the water: pads, lilies, striders, pollen and a leaf, lit by the room's light.
    const planes = [this.pondPlane];
    this.padTexture = padTexture(THREE);
    this.pads = inPondMesh(new THREE.InstancedMesh(padGeometry(THREE), inPond(THREE, new THREE.MeshStandardMaterial({ map: this.padTexture, roughness: 0.38, metalness: 0 }), planes), PADS.length), 5);
    this.pads.receiveShadow = true;
    this.pads.name = 'lily pads';
    this.flowers = FLOWERS.map((spec) => {
      const mesh = inPondMesh(new THREE.Mesh(flowerGeometry(THREE, spec), inPond(THREE, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide }), planes)), 5);
      mesh.scale.setScalar(spec.size);
      mesh.receiveShadow = true;
      mesh.name = 'water lily';
      return mesh;
    });
    const striderMaterial = inPond(THREE, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 }), planes);
    const striderShape = striderGeometry(THREE);
    this.striders = Array.from({ length: STRIDERS }, () => inPondMesh(new THREE.Mesh(striderShape, striderMaterial), 5));
    this.spot = spotTexture(THREE);
    this.pollen = inPondMesh(new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), inPond(THREE, new THREE.MeshBasicMaterial({ color: 0xd8c06a, alphaMap: this.spot, transparent: true, opacity: 0.5, depthWrite: false }), planes), POLLEN), 7);
    this.pollen.count = counts.pollen;
    this.leafTexture = leafTexture(THREE);
    this.leaf = inPondMesh(new THREE.Mesh(leafGeometry(THREE), inPond(THREE, new THREE.MeshStandardMaterial({ map: this.leafTexture, roughness: 0.6, side: THREE.DoubleSide }), planes)), 5);
    this.leaf.scale.setScalar(0.07);
    this.leaf.receiveShadow = true;

    // Rain: the same streaks drawn twice, above the floor in the room and below it in the pond.
    const quad = new THREE.InstancedBufferGeometry();
    quad.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
    quad.setIndex([0, 1, 2, 0, 2, 3]);
    this.dropData = new THREE.InstancedBufferAttribute(new Float32Array(MOST_DROPS * 4), 4);
    this.dropData.setUsage(THREE.DynamicDrawUsage);
    quad.setAttribute('aDrop', this.dropData);
    quad.instanceCount = 0;
    this.rainGeometry = quad;
    const rainMaterial = (inRoom) => asLight(THREE, new THREE.ShaderMaterial({
      vertexShader: RAIN_VERTEX,
      fragmentShader: RAIN_FRAGMENT,
      uniforms: this.uniforms,
      clipping: true,
      clippingPlanes: [inRoom ? this.roomPlane : this.pondPlane],
      ...(inRoom ? {} : { stencilWrite: true, stencilRef: MOUTH, stencilFunc: THREE.EqualStencilFunc }),
    }));
    this.rainRoom = new THREE.Mesh(quad, rainMaterial(true));
    this.rainRoom.frustumCulled = false;
    this.rainRoom.renderOrder = 8;
    this.root.add(this.rainRoom);
    this.rainPond = inPondMesh(new THREE.Mesh(quad, rainMaterial(false)), 7);

    // Splashes where drops land.
    this.mostSplashes = 48;
    const splashQuad = new THREE.InstancedBufferGeometry();
    splashQuad.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3));
    splashQuad.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    splashQuad.setIndex([0, 1, 2, 0, 2, 3]);
    this.splashData = new THREE.InstancedBufferAttribute(new Float32Array(this.mostSplashes * 4), 4);
    this.splashData.setUsage(THREE.DynamicDrawUsage);
    splashQuad.setAttribute('aSplash', this.splashData);
    splashQuad.instanceCount = 0;
    this.splashGeometry = splashQuad;
    this.splashes = inPondMesh(new THREE.Mesh(splashQuad, asLight(THREE, new THREE.ShaderMaterial({
      vertexShader: SPLASH_VERTEX,
      fragmentShader: SPLASH_FRAGMENT,
      uniforms: { ...this.uniforms, uSplashTime: { value: 0 } },
      clipping: true,
      clippingPlanes: [this.pondPlane],
      stencilWrite: true,
      stencilRef: MOUTH,
      stencilFunc: THREE.EqualStencilFunc,
    }))), 7);
    this.splashList = [];

    this.matrix = new THREE.Matrix4();
    this.euler = new THREE.Euler(0, 0, 0, 'YZX');
    this.quaternion = new THREE.Quaternion();
    this.position = new THREE.Vector3();
    this.scale = new THREE.Vector3();
    this.drawn = { koi: 0, shades: 0, drops: 0, splashes: 0, bubbles: 0 };
    this.root.visible = false;
  }

  /** The other drawing: lighter on a slow device (no more programs). */
  setDetail(detail) {
    this.detail = detail === 'lite' ? 'lite' : 'full';
    this.uniforms.uDetail.value = this.detail === 'full' ? 1 : 0;
    this.pollen.count = COUNTS[this.detail].pollen;
  }

  /** A point of the pond's axes in the world, as the pond stands now. */
  toWorld(local) {
    return new this.THREE.Vector3(...local).applyMatrix4(this.root.matrixWorld);
  }

  /**
   * Where a line of sight (in the world) meets the water, in the pond's
   * axes, if it passes through the opening: `[x, z]`, or null where it meets
   * the floor or the stones first, or misses.
   */
  waterAlong(origin, direction) {
    const { THREE } = this;
    this.root.updateMatrixWorld(true);
    const inverse = new THREE.Matrix4().copy(this.root.matrixWorld).invert();
    const o = new THREE.Vector3(...origin).applyMatrix4(inverse);
    const d = new THREE.Vector3(...direction).transformDirection(inverse);
    if (d.y > -1e-4) return null;
    const atFloor = o.clone().addScaledVector(d, -o.y / d.y);
    if (shareAcross(atFloor.x, atFloor.z) > 1 - OVERHANG / 0.6) return null;
    const at = o.clone().addScaledVector(d, (WATER_Y - o.y) / d.y);
    if (!insidePond(at.x, at.z, 0.005)) return null;
    return [at.x, at.z];
  }

  /** What the pond has just done, seen: a splash where each raindrop lands. */
  hear(events) {
    for (const event of events) {
      if (event.type === 'drop' && !event.onPad && this.splashList.length < this.mostSplashes) {
        this.splashList.push({ x: event.x, z: event.z, born: null, size: event.size });
      }
    }
  }

  /** Draws the pond as it stands; `camera` is the one drawn from, its world matrix up to date. */
  update(dt, { camera, pond }) {
    const { THREE } = this;
    this.time += dt;
    this.uniforms.uTime.value = this.time;
    this.swayUniform.value = this.time;
    this.root.updateMatrixWorld(true);
    const world = this.root.matrixWorld;
    const up = new THREE.Vector3(0, 1, 0).transformDirection(world);
    const floor = new THREE.Vector3(0, 0, 0).applyMatrix4(world);
    this.roomPlane.setFromNormalAndCoplanarPoint(up, floor);
    this.pondPlane.setFromNormalAndCoplanarPoint(up.clone().negate(), floor);
    this.inverse.copy(world).invert();
    this.uniforms.uEye.value.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(this.inverse);
    this.uniforms.uRain.value = pond.rainLevel;

    // The water's surface.
    pond.ripples.pack(this.rippleBytes);
    this.rippleTexture.needsUpdate = true;
    this.ripplesOf = pond.ripples;

    // The koi.
    const { matrix, euler, quaternion, position, scale } = this;
    pond.koi.forEach((koi, i) => {
      euler.set(koi.bank, -koi.heading, koi.pitch, 'YZX');
      quaternion.setFromEuler(euler);
      position.set(koi.x, koi.y, koi.z);
      scale.setScalar(koi.length);
      matrix.compose(position, quaternion, scale);
      this.koiBodies.setMatrixAt(i, matrix);
      this.koiFins.setMatrixAt(i, matrix);
      this.koiSwim.setXYZW(i, koi.phase % (TAU * 64), koi.effort, koi.turn, VARIETY_BY_ID[koi.variety].shine);
    });
    this.koiBodies.count = pond.koi.length;
    this.koiFins.count = pond.koi.length;
    this.koiBodies.instanceMatrix.needsUpdate = true;
    this.koiFins.instanceMatrix.needsUpdate = true;
    this.koiSwim.needsUpdate = true;
    this.drawn.koi = pond.koi.length;

    // Shades on the bed: each thing's straight down the light from it.
    const sun = this.uniforms.uSun.value;
    let shades = 0;
    const shade = (x, y, z, heading, length, width, strength, kind) => {
      if (shades >= this.mostShades) return;
      const bed = bedAt(x, z);
      const above = Math.max(0, y - bed);
      const sx = x - (sun.x / sun.y) * above;
      const sz = z - (sun.z / sun.y) * above;
      const ground = bedAt(sx, sz) + 0.004;
      euler.set(0, -heading, 0, 'YZX');
      quaternion.setFromEuler(euler);
      position.set(sx, ground, sz);
      const blur = 1 + above * 3.2;
      scale.set(length * blur, 1, width * blur);
      matrix.compose(position, quaternion, scale);
      this.shades.setMatrixAt(shades, matrix);
      this.shadeData.setXYZW(shades, strength / (1 + above * 5), Math.min(0.95, 0.35 + above * 2.6), kind, 0);
      shades += 1;
    };
    for (const koi of pond.koi) shade(koi.x, koi.y, koi.z, koi.heading, koi.length * 1.05, koi.length * 0.3, 0.55, 1);
    const surface = WATER_Y;
    pond.pads.forEach((pad, i) => {
      const h = pond.ripples.heightAt(pad.x, pad.z);
      const [sx, sz] = pond.ripples.slopeAt(pad.x, pad.z);
      euler.set(-sz * 0.8, -pad.spin, sx * 0.8, 'YZX');
      quaternion.setFromEuler(euler);
      position.set(pad.x, surface + h + 0.0015, pad.z);
      scale.setScalar(pad.radius);
      matrix.compose(position, quaternion, scale);
      this.pads.setMatrixAt(i, matrix);
      shade(pad.x, surface, pad.z, pad.spin, pad.radius * 2, pad.radius * 2, 0.62, 0);
    });
    this.pads.instanceMatrix.needsUpdate = true;
    pond.flowers.forEach((flower, i) => {
      const mesh = this.flowers[i];
      mesh.position.set(flower.x, surface + pond.ripples.heightAt(flower.x, flower.z) + 0.003, flower.z);
      mesh.rotation.y = i * 1.3;
    });
    pond.striders.forEach((strider, i) => {
      const mesh = this.striders[i];
      const h = pond.ripples.heightAt(strider.x, strider.z);
      mesh.position.set(strider.x, surface + h + 0.0005, strider.z);
      mesh.rotation.set(0, -strider.heading, 0);
      const [c, s] = [Math.cos(strider.heading), Math.sin(strider.heading)];
      for (const [fx, fz] of STRIDER_FEET) shade(strider.x + fx * c - fz * s, surface, strider.z + fx * s + fz * c, 0, 0.012, 0.012, 0.7, 0);
      shade(strider.x, surface, strider.z, strider.heading, 0.016, 0.006, 0.4, 0);
    });
    const leaf = pond.leaf;
    this.leaf.position.set(leaf.x, surface + pond.ripples.heightAt(leaf.x, leaf.z) + 0.002, leaf.z);
    this.leaf.rotation.set(0, -leaf.spin, 0);
    shade(leaf.x, surface, leaf.z, leaf.spin, 0.07, 0.045, 0.45, 0);
    this.shades.count = shades;
    this.shades.instanceMatrix.needsUpdate = true;
    this.shadeData.needsUpdate = true;
    this.drawn.shades = shades;

    // Pollen.
    for (let i = 0; i < this.pollen.count; i += 1) {
      const speck = pond.pollen[i];
      position.set(speck.x, surface + pond.ripples.heightAt(speck.x, speck.z) + 0.001, speck.z);
      quaternion.identity();
      scale.setScalar(0.0035 + (i % 5) * 0.0008);
      matrix.compose(position, quaternion, scale);
      this.pollen.setMatrixAt(i, matrix);
    }
    this.pollen.instanceMatrix.needsUpdate = true;

    // Bubbles.
    pond.bubbles.slice(0, MOST_BUBBLES).forEach((bubble, i) => {
      position.set(bubble.x, bubble.y, bubble.z);
      quaternion.identity();
      scale.setScalar(bubble.size);
      matrix.compose(position, quaternion, scale);
      this.bubbles.setMatrixAt(i, matrix);
    });
    this.bubbles.count = Math.min(MOST_BUBBLES, pond.bubbles.length);
    this.bubbles.instanceMatrix.needsUpdate = true;
    this.drawn.bubbles = this.bubbles.count;

    // Rain and its splashes.
    const drops = pond.drops.slice(0, MOST_DROPS);
    drops.forEach((drop, i) => this.dropData.setXYZW(i, drop.x, drop.y, drop.z, drop.size));
    this.rainGeometry.instanceCount = drops.length;
    this.dropData.needsUpdate = true;
    this.drawn.drops = drops.length;
    // (Counted from the frame that first draws it: a slow phone's frame can last longer than a splash.)
    for (const splash of this.splashList) splash.born ??= this.time;
    this.splashList = this.splashList.filter((splash) => this.time - splash.born < 0.2);
    this.splashList.forEach((splash, i) => {
      const age = (this.time - splash.born) / 0.2;
      this.splashData.setXYZW(i, splash.x, surface + pond.ripples.heightAt(splash.x, splash.z), splash.z, splash.size * (1 - age) * 0.9);
    });
    this.splashGeometry.instanceCount = this.splashList.length;
    this.splashData.needsUpdate = true;
    this.drawn.splashes = this.splashList.length;
  }

  /**
   * Everything made and every program compiled ahead, behind the start
   * screen, so that sinking the pond does not stand the page still: the pond
   * a step ahead of the camera with all of it shown, compiled, drawn once
   * and cleared.
   */
  warmUp(renderer, scene, camera, pond) {
    const { THREE } = this;
    const place = [this.root.position.clone(), this.root.quaternion.clone(), this.root.scale.clone(), this.root.visible];
    camera.updateMatrixWorld();
    this.root.position.copy(new THREE.Vector3(0, -0.9, -1.6).applyMatrix4(camera.matrixWorld));
    this.root.quaternion.identity();
    this.root.scale.setScalar(1);
    this.root.visible = true;
    this.root.updateMatrixWorld(true);
    const rain = pond.rain;
    try {
      // A drop, a splash and a bubble each, so that their programs are made too.
      pond.drops.push({ x: 0, y: 0.3, z: 0, size: 1 });
      pond.drops.push({ x: 0.1, y: -0.03, z: 0, size: 1 });
      pond.bubbles.push({ x: 0, y: -0.2, z: 0, size: 0.003, wobble: 0 });
      this.splashList.push({ x: 0, z: 0, born: this.time, size: 1 });
      this.update(0.016, { camera, pond });
      renderer.compile(scene, camera);
      renderer.render(scene, camera);
    } finally {
      pond.drops = pond.drops.slice(0, -2);
      pond.bubbles = pond.bubbles.slice(0, -1);
      pond.rain = rain;
      this.splashList = [];
      this.root.position.copy(place[0]);
      this.root.quaternion.copy(place[1]);
      this.root.scale.copy(place[2]);
      this.root.visible = place[3];
      this.root.updateMatrixWorld(true);
      renderer.clear();
    }
  }

  /** After the graphics context comes back: every picture sent again. */
  repaint() {
    for (const texture of [this.noise, this.caustics, this.pebbles, this.skins, this.stoneTexture, this.padTexture, this.leafTexture, this.spot, this.rippleTexture]) texture.needsUpdate = true;
  }

  state() {
    return {
      shown: this.root.visible,
      detail: this.detail,
      drawn: { ...this.drawn },
      eye: this.uniforms.uEye.value.toArray(),
      rain: this.uniforms.uRain.value,
    };
  }
}

// ------------------------------------------------------------------ the sounds

function tone({ ctx, now, out }, frequency, to, length, level, type = 'sine', at = 0) {
  const start = now + at;
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, start);
  if (to !== frequency) osc.frequency.exponentialRampToValueAtTime(to, start + length);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(level, start + 0.003);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  osc.connect(gain).connect(out);
  osc.start(start);
  osc.stop(start + length + 0.02);
}

function hiss({ ctx, now, out, noise, random }, low, high, length, level, { rise = 0.004, q = 0.8, at = 0, type = 'bandpass' } = {}) {
  const start = now + at;
  const source = ctx.createBufferSource();
  source.buffer = noise;
  const band = ctx.createBiquadFilter();
  band.type = type;
  band.frequency.setValueAtTime(low, start);
  if (high !== low) band.frequency.exponentialRampToValueAtTime(high, start + length);
  band.Q.value = q;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(level, start + rise);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  source.connect(band).connect(gain).connect(out);
  source.start(start, random() * 1.2);
  source.stop(start + length + 0.02);
}

const SOUNDS = {
  // A finger in the water: the drop's rising bloop and a little splash.
  tap: (s) => {
    const pitch = 900 + s.random() * 500;
    tone(s, pitch, pitch * 2.4, 0.07, 0.42);
    tone(s, pitch * 0.5, pitch * 1.1, 0.05, 0.2, 'sine', 0.008);
    hiss(s, 2400, 5200, 0.09, 0.12, { q: 0.7 });
    hiss(s, 900, 700, 0.16, 0.06, { at: 0.02 });
  },
  // A koi's mouth at the surface: a soft smack.
  gulp: (s) => {
    tone(s, 260 + s.random() * 80, 520, 0.035, 0.22);
    hiss(s, 1600, 2600, 0.03, 0.06, { q: 1.4 });
  },
  // A koi darting away: a thump in the water and a rush.
  bolt: (s) => {
    tone(s, 110, 48, 0.22, 0.32);
    hiss(s, 420, 1500, 0.28, 0.2, { rise: 0.02, q: 0.6 });
    hiss(s, 2200, 3600, 0.12, 0.06, { at: 0.03 });
  },
  // A bubble breaking the surface.
  bubble: (s) => {
    const pitch = 1400 + s.random() * 1400;
    tone(s, pitch, pitch * 1.9, 0.025, 0.08);
  },
  // A raindrop: most are a soft hiss, some a clear plink.
  drop: (s) => {
    if (s.random() < 0.35) {
      const pitch = 1800 + s.random() * 2600;
      tone(s, pitch, pitch * 1.6, 0.03, 0.05);
    } else {
      hiss(s, 3000 + s.random() * 3000, 6000, 0.03, 0.03, { q: 1.2 });
    }
  },
  // A raindrop on a lily pad: a dull tick.
  pad: (s) => {
    hiss(s, 1800, 1400, 0.025, 0.05, { q: 3 });
  },
  // Thunder far off, as the rain begins.
  thunder: (s) => {
    hiss(s, 180, 60, 3.6, 0.22, { rise: 0.5, q: 0.5, type: 'lowpass' });
    hiss(s, 90, 50, 2.6, 0.16, { rise: 0.2, q: 0.6, type: 'lowpass', at: 0.4 });
  },
  // The pond sunk: water settling and a soft chime.
  sunk: (s) => {
    hiss(s, 600, 300, 1.4, 0.12, { rise: 0.2, q: 0.6 });
    for (const [f, at] of [[523.25, 0], [659.26, 0.12], [783.99, 0.24], [1046.5, 0.42]]) tone(s, f, f, 1.6, 0.06, 'sine', at);
  },
};

/**
 * The pond's sounds, made as they are played (Web Audio), nothing
 * recorded: a garden's air with now and then a bird far off, water
 * lapping, a finger's bloop, a koi's smack at the surface and its rush as it
 * darts, bubbles, rain with plinks on the water and ticks on the pads, and
 * thunder far off when it begins. The live context is made and resumed from
 * a tap (`wake`).
 */
export class PondSounds {
  constructor(context = null) {
    this.on = true;
    this.context = null;
    this.live = !context;
    this.air = null;
    this.rain = null;
    this.nextBird = 6;
    this.random = seeded(83);
    if (context) this.attach(context);
  }

  attach(context) {
    this.context = context;
    const length = context.sampleRate * 2;
    this.noise = context.createBuffer(1, length, context.sampleRate);
    const data = this.noise.getChannelData(0);
    const random = seeded(5);
    for (let i = 0; i < length; i += 1) data[i] = random() * 2 - 1;
    this.out = context.createGain();
    this.out.gain.value = 0.85;
    const squeeze = context.createDynamicsCompressor();
    squeeze.threshold.value = -16;
    squeeze.ratio.value = 4;
    squeeze.attack.value = 0.004;
    squeeze.release.value = 0.2;
    this.out.connect(squeeze).connect(context.destination);
  }

  /** From a tap: browsers let sound begin only then. */
  wake() {
    if (!this.live) return;
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    if (!this.context) this.attach(new Context());
    if (this.context.state === 'suspended') this.context.resume();
  }

  get ready() {
    return Boolean(this.on && this.context && (!this.live || this.context.state === 'running'));
  }

  setOn(on) {
    this.on = Boolean(on);
    if (!this.on) this.quiet();
  }

  /** A sound for `kind`, as loud as `strength`, from the left (-1) to the right (1). */
  play(kind, strength = 1, pan = 0) {
    if (!this.ready) return;
    const ctx = this.context;
    let out = ctx.createGain();
    out.gain.value = clamp(strength, 0.02, 1);
    if (ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = clamp(pan, -1, 1);
      out.connect(panner).connect(this.out);
    } else {
      out.connect(this.out);
    }
    const make = SOUNDS[kind];
    if (make) make({ ctx, now: ctx.currentTime, out, noise: this.noise, random: this.random });
    out = null;
  }

  loop(level, filters) {
    const ctx = this.context;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    let node = source;
    for (const [type, frequency, q] of filters) {
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = frequency;
      filter.Q.value = q;
      node.connect(filter);
      node = filter;
    }
    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    gain.gain.setTargetAtTime(level, ctx.currentTime, 0.8);
    node.connect(gain).connect(this.out);
    source.start();
    return { source, gain };
  }

  stop(loop) {
    if (!loop) return;
    const ctx = this.context;
    loop.gain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.4);
    loop.source.stop(ctx.currentTime + 2);
  }

  quiet() {
    this.stop(this.air);
    this.stop(this.rain);
    this.air = null;
    this.rain = null;
  }

  /** A bird far off: a few quick chirps, each a falling whistle. */
  bird() {
    const ctx = this.context;
    const out = ctx.createGain();
    out.gain.value = 0.5;
    if (ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = this.random() * 1.6 - 0.8;
      out.connect(panner).connect(this.out);
    } else {
      out.connect(this.out);
    }
    const s = { ctx, now: ctx.currentTime, out, noise: this.noise, random: this.random };
    const base = 2600 + this.random() * 1400;
    const count = 2 + Math.floor(this.random() * 4);
    for (let i = 0; i < count; i += 1) {
      const pitch = base * (0.9 + this.random() * 0.25);
      tone(s, pitch, pitch * (0.6 + this.random() * 0.2), 0.07 + this.random() * 0.05, 0.035, 'sine', i * (0.11 + this.random() * 0.06));
    }
  }

  /** Each frame: the garden's air and the water while the pond is open, the rain as heavy as it falls. */
  update(dt, { open, rain }) {
    if (!this.ready) {
      if (this.air || this.rain) this.quiet();
      return;
    }
    if (open && !this.air) this.air = this.loop(0.03, [['bandpass', 520, 0.5], ['lowpass', 1800, 0.7]]);
    if (!open && this.air) {
      this.stop(this.air);
      this.air = null;
    }
    const wantRain = open && rain > 0.02;
    if (wantRain && !this.rain) this.rain = this.loop(0.001, [['highpass', 1400, 0.6], ['lowpass', 7000, 0.5]]);
    if (this.rain) this.rain.gain.gain.setTargetAtTime(wantRain ? 0.07 * rain : 0.0001, this.context.currentTime, 0.3);
    if (!wantRain && this.rain && rain <= 0.001) {
      this.stop(this.rain);
      this.rain = null;
    }
    if (open) {
      this.nextBird -= dt;
      if (this.nextBird <= 0) {
        this.nextBird = 9 + this.random() * 16;
        if (rain < 0.3) this.bird();
      }
    }
  }
}
