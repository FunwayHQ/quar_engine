/**
 * What the grand saloon is fitted with: its wheels, mirrors, badges, lamps'
 * lenses, wipers and plate, and the small shapes the cabin is made of too. A
 * page hands its Three.js in.
 */
import { pictureTexture } from './quar-shared.js?v=66e4bd7ac0';
import { WHEEL, AXLES, clamp, lerp, smooth } from './quar-car-body.js?v=b46c918691';

/**
 * A box with rounded edges: `w`, `h`, `d` its size, `r` how round, about
 * its middle. Made from a box of many faces with each point pushed out
 * onto the rounding.
 */
export function roundedBox(THREE, w, h, d, r, steps = 4) {
  const geometry = new THREE.BoxGeometry(w, h, d, steps * 2, steps * 2, steps * 2);
  const position = geometry.attributes.position;
  const inner = [w / 2 - r, h / 2 - r, d / 2 - r];
  const v = [0, 0, 0];
  for (let k = 0; k < position.count; k += 1) {
    v[0] = position.getX(k);
    v[1] = position.getY(k);
    v[2] = position.getZ(k);
    const c = v.map((x, a) => clamp(x, -inner[a], inner[a]));
    const o = v.map((x, a) => x - c[a]);
    const l = Math.hypot(...o) || 1;
    position.setXYZ(k, c[0] + (o[0] / l) * r, c[1] + (o[1] / l) * r, c[2] + (o[2] / l) * r);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** A picture drawn on a canvas, as a texture: `draw(context, width, height)`. */
export function drawn(THREE, width, height, draw, { colour = true } = {}) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const texture = pictureTexture(THREE, canvas);
  if (colour) texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** Quilted leather: diamonds pressed in, stitched at their seams; grey, to be tinted by the material and used as its bumps. */
export function quilting(ctx, w, h) {
  ctx.fillStyle = '#d8d8d8';
  ctx.fillRect(0, 0, w, h);
  const cell = w / 4;
  for (let y = -cell; y < h + cell; y += cell) {
    for (let x = -cell; x < w + cell; x += cell) {
      const g = ctx.createRadialGradient(x + cell / 2, y + cell / 2, 2, x + cell / 2, y + cell / 2, cell * 0.62);
      g.addColorStop(0, '#f2f2f2');
      g.addColorStop(1, '#a8a8a8');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(x + cell / 2, y);
      ctx.lineTo(x + cell, y + cell / 2);
      ctx.lineTo(x + cell / 2, y + cell);
      ctx.lineTo(x, y + cell / 2);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.strokeStyle = '#707070';
  ctx.lineWidth = 2;
  ctx.setLineDash([3, 3]);
  for (let k = -4; k <= 8; k += 1) {
    ctx.beginPath();
    ctx.moveTo(k * cell, 0);
    ctx.lineTo(k * cell + h, h);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(k * cell, 0);
    ctx.lineTo(k * cell - h, h);
    ctx.stroke();
  }
}

/** The wood's grain, along its length. */
export function grain(ctx, w, h) {
  ctx.fillStyle = '#5b3a22';
  ctx.fillRect(0, 0, w, h);
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let k = 0; k < 90; k += 1) {
    const y = random() * h;
    const wave = 2 + random() * 6;
    ctx.strokeStyle = `rgba(${random() < 0.5 ? '40,22,12' : '120,82,50'},${0.15 + random() * 0.3})`;
    ctx.lineWidth = 0.6 + random() * 2.2;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 8) ctx.lineTo(x, y + Math.sin(x / (40 + random() * 4) + k) * wave);
    ctx.stroke();
  }
}

/**
 * The screens across the dash, drawn: the instruments before the driver,
 * the middle screen with a map of streets and what plays. Made up: no
 * maker's marks.
 */
export function screens(ctx, w, h) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#0d0b16');
  g.addColorStop(1, '#05040a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // The instruments, on the left (the driver's side): the speed in a ring.
  const cx = w * 0.17;
  const cy = h * 0.55;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#2a2440';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(cx, cy, h * 0.36, Math.PI * 0.8, Math.PI * 2.2);
  ctx.stroke();
  ctx.strokeStyle = '#8f6bff';
  ctx.beginPath();
  ctx.arc(cx, cy, h * 0.36, Math.PI * 0.8, Math.PI * 1.35);
  ctx.stroke();
  ctx.fillStyle = '#f2eefc';
  ctx.font = `600 ${Math.round(h * 0.26)}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText('0', cx, cy + h * 0.08);
  ctx.font = `${Math.round(h * 0.07)}px sans-serif`;
  ctx.fillStyle = '#b3a8d8';
  ctx.fillText('km/h', cx, cy + h * 0.2);
  ctx.fillText('P  R  N  D', w * 0.38, h * 0.85);
  ctx.fillStyle = '#7fe0b0';
  ctx.fillText('412 km', w * 0.38, h * 0.3);
  // The middle screen: streets, a route, and what plays.
  const x0 = w * 0.52;
  ctx.fillStyle = '#100e1c';
  ctx.fillRect(x0, h * 0.06, w * 0.46, h * 0.88);
  ctx.strokeStyle = '#2c2846';
  ctx.lineWidth = 3;
  let seed = 3;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let k = 0; k < 16; k += 1) {
    ctx.beginPath();
    const y = h * (0.1 + random() * 0.8);
    ctx.moveTo(x0, y);
    ctx.bezierCurveTo(x0 + w * 0.15, y + (random() - 0.5) * h * 0.5, x0 + w * 0.3, y + (random() - 0.5) * h * 0.5, x0 + w * 0.46, h * (0.1 + random() * 0.8));
    ctx.stroke();
  }
  ctx.strokeStyle = '#8f6bff';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(x0 + w * 0.06, h * 0.82);
  ctx.bezierCurveTo(x0 + w * 0.14, h * 0.5, x0 + w * 0.28, h * 0.62, x0 + w * 0.38, h * 0.2);
  ctx.stroke();
  ctx.fillStyle = '#f2eefc';
  ctx.beginPath();
  ctx.arc(x0 + w * 0.06, h * 0.82, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(16,14,28,0.9)';
  ctx.fillRect(x0 + w * 0.29, h * 0.66, w * 0.16, h * 0.24);
  ctx.fillStyle = '#d9d1f2';
  ctx.textAlign = 'left';
  ctx.font = `${Math.round(h * 0.07)}px sans-serif`;
  ctx.fillText('Night drive', x0 + w * 0.3, h * 0.76);
  ctx.fillStyle = '#8f6bff';
  ctx.fillRect(x0 + w * 0.3, h * 0.82, w * 0.09, 4);
  ctx.fillStyle = '#3a3456';
  ctx.fillRect(x0 + w * 0.39, h * 0.82, w * 0.05, 4);
}

/** A mesh's data as Three's geometry: positions, normals, and what else is given. */
export function geometryOf(THREE, { position, normal, uv, index }) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  if (normal) geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  if (uv) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (index) geometry.setIndex(index);
  if (!normal) geometry.computeVertexNormals();
  return geometry;
}

/** A sheet through `at(u, v)`, `u` and `v` 0 to 1, in `across` by `up` steps, seen from the side where u runs to the right and v up. */
export function sheet(THREE, across, up, at) {
  const position = [], uv = [], index = [];
  for (let j = 0; j <= up; j += 1) {
    for (let i = 0; i <= across; i += 1) {
      position.push(...at(i / across, j / up));
      uv.push(i / across, j / up);
    }
  }
  for (let j = 0; j < up; j += 1) {
    for (let i = 0; i < across; i += 1) {
      const a = j * (across + 1) + i, b = a + across + 1;
      index.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  return geometryOf(THREE, { position, uv, index });
}

/** A mesh put into `into`: placed, turned (x, y, z in radians), named. */
export function put(THREE, into, geometry, material, at = [0, 0, 0], turn = [0, 0, 0], name = '') {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...at);
  mesh.rotation.set(...turn);
  mesh.name = name;
  into.add(mesh);
  return mesh;
}

/** QUAR's mark and its word, as bars: wide, high, across, up, and how far turned, in the drawing's own units (the mark 150 high). */
const MARK = [[32, 150, -36, 0, 0], [32, 150, 36, 0, 0], [40, 32, 0, -59, 0]];
const WORD = [
  [32, 150, -318, 0, 0], [32, 150, -246, 0, 0], [40, 32, -282, 59, 0], [40, 32, -282, -59, 0], [74, 32, -240, -73, -45],
  [32, 150, -108, 0, 0], [32, 150, -36, 0, 0], [40, 32, -72, -59, 0],
  [32, 150, 88, 0, 0], [32, 150, 160, 0, 0], [40, 32, 124, 59, 0], [40, 32, 124, -4, 0],
  [32, 150, 230, 0, 0], [40, 32, 266, 59, 0], [32, 79, 302, 35.5, 0], [40, 32, 266, -4, 0], [32, 96, 284, -39, 45],
];

/**
 * The mark or the word raised out of a surface: `on(x, y)` gives a seat
 * (`seat` in the body) `x` across and `y` up from its middle, in metres;
 * `high` its letters' height, `thick` how far they stand out.
 */
export function badge(THREE, on, { word = false, high = 0.05, thick = 0.003 } = {}) {
  const group = new THREE.Group();
  const k = high / 150;
  for (const [w, h, x, y, turn] of word ? WORD : MARK) {
    const [across, up, out, at] = on(x * k, y * k);
    const bar = new THREE.Mesh(roundedBox(THREE, w * k, h * k, thick * 2, Math.min(thick * 0.6, w * k * 0.2), 1));
    bar.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(...[across, up, out].map((v) => new THREE.Vector3(...v))));
    bar.rotateZ((turn * Math.PI) / 180);
    bar.position.set(...at);
    group.add(bar);
  }
  return group;
}

/** A shape turned about the wheel's axle (its x): `[radius, along]` points. */
function turned(THREE, points, round) {
  const geometry = new THREE.LatheGeometry(points.map(([r, a]) => new THREE.Vector2(r, a)), round);
  return geometry.rotateZ(-Math.PI / 2);
}

/** Four wheels: tyres with their grooves, rims of five pairs of blades, brakes behind them. */
export function wheels(THREE, m) {
  const group = new THREE.Group();
  group.name = 'wheels';
  const { radius: R, rim, width } = WHEEL;
  const half = width / 2;
  // The tyre: bead, wall with its ridges, shoulder, tread with four grooves.
  const wall = [[rim - 0.004, half - 0.016], [rim + 0.008, half - 0.004], [rim + 0.016, half + 0.003], [rim + 0.019, half + 0.003], [rim + 0.021, half], [rim + 0.04, half + 0.004], [rim + 0.044, half + 0.0055], [rim + 0.048, half + 0.004], [R - 0.02, half - 0.001], [R - 0.011, half - 0.008], [R - 0.004, half - 0.02], [R - 0.001, half - 0.032]];
  const tread = [];
  for (const g of [0.066, 0.022]) tread.push([R, g + 0.006], [R, g + 0.0055], [R - 0.007, g + 0.0045], [R - 0.007, g - 0.0045], [R, g - 0.0055], [R, g - 0.006]);
  const section = [...wall, ...tread];
  const tyre = turned(THREE, [...section, ...section.map(([r, a]) => [r, -a]).reverse()].reverse(), 60);
  // The rim: its lip, its well, its inner lip.
  const lip = turned(THREE, [[rim - 0.026, half - 0.05], [rim - 0.02, half - 0.026], [rim - 0.011, half - 0.012], [rim - 0.006, half - 0.0065], [rim + 0.002, half - 0.0035], [rim + 0.006, half - 0.0045], [rim + 0.0075, half - 0.009], [rim + 0.004, half - 0.014]].reverse(), 72);
  const barrel = turned(THREE, [[rim - 0.004, -half + 0.01], [rim - 0.02, -half + 0.02], [rim - 0.03, -half + 0.06], [rim - 0.034, half - 0.07], [rim - 0.026, half - 0.05]].reverse(), 48);
  barrel.scale(1, 1, 1);
  // A blade from the hub to the lip: its face, bright, dished in towards the hub; its dark flanks behind.
  const steps = 14;
  const blade = (side) => {
    const path = Array.from({ length: steps + 1 }, (_, k) => {
      const t = k / steps, r = lerp(0.045, rim - 0.018, t);
      return { r, turn: side * lerp(0.36, 0.17, t ** 0.7), wide: lerp(0.027, 0.022, smooth(0, 0.7, t)) + 0.01 * smooth(0.8, 1, t), out: half - 0.03 - 0.056 * (1 - t) ** 1.7 };
    });
    const strip = (rows, uvs = false) => {
      const position = [], index = [];
      path.forEach(({ r, turn, wide, out }) => {
        for (const [w, d] of rows) {
          // Across the blade at right angles to its radius.
          const across = w * wide;
          position.push(out + d, r * Math.cos(turn) - across * Math.sin(turn), r * Math.sin(turn) + across * Math.cos(turn));
        }
      });
      const n = rows.length;
      for (let k = 0; k < steps; k += 1) for (let i = 0; i < n - 1; i += 1) { const a = k * n + i, b = a + n; index.push(a, b, a + 1, a + 1, b, b + 1); }
      return geometryOf(THREE, { position, index, uv: uvs ? [] : undefined });
    };
    return {
      face: strip([[-0.5, -0.0022], [-0.42, 0], [-0.04, 0.0035], [0.04, 0.0035], [0.42, 0], [0.5, -0.0022]]),
      flanks: [strip([[-0.72, -0.034], [-0.5, -0.0022]]), strip([[0.5, -0.0022], [0.72, -0.034]])],
    };
  };
  const blades = [blade(1), blade(-1)];
  const hub = turned(THREE, [[0.062, half - 0.13], [0.062, half - 0.096], [0.056, half - 0.088], [0.034, half - 0.084], [0.033, half - 0.08], [0.0305, half - 0.077], [0, half - 0.076]], 40);
  const bolt = new THREE.CylinderGeometry(0.0062, 0.0062, 0.014, 6).rotateZ(-Math.PI / 2);
  const disc = turned(THREE, [[0.095, -0.016], [0.206, -0.016], [0.207, -0.012], [0.202, -0.004], [0.202, 0.004], [0.207, 0.012], [0.206, 0.016], [0.095, 0.016]], 64);
  const bell = turned(THREE, [[0.097, 0.012], [0.094, 0.03], [0.088, 0.036], [0, 0.037]], 40);
  // The caliper: a block bent round the disc's edge.
  const caliper = sheetRound(THREE, 0.128, 0.242, 1.25, 0.05);
  for (const [axle, z] of [['front', AXLES.front], ['rear', AXLES.rear]]) {
    for (const side of [1, -1]) {
      const wheel = new THREE.Group();
      wheel.name = `${axle} ${side > 0 ? 'left' : 'right'} wheel`;
      wheel.position.set(side * WHEEL.track, R, z);
      // Its outer face towards +x on the left, -x on the right.
      if (side < 0) wheel.rotation.y = Math.PI;
      const turning = new THREE.Group();
      put(THREE, turning, tyre, m.tyre);
      put(THREE, turning, lip, m.rim);
      put(THREE, turning, barrel, m.barrel);
      put(THREE, turning, hub, m.black);
      for (let k = 0; k < 5; k += 1) {
        const at = (k * 2 * Math.PI) / 5;
        for (const { face, flanks } of blades) {
          put(THREE, turning, face, m.rim, undefined, [at, 0, 0]);
          for (const flank of flanks) put(THREE, turning, flank, m.pocket, undefined, [at, 0, 0]);
        }
        put(THREE, turning, bolt, m.rim, [half - 0.088, 0.045 * Math.cos(at + 0.6283), 0.045 * Math.sin(at + 0.6283)]);
      }
      const mark = badge(THREE, (x, y) => [[0, 0, -1], [0, 1, 0], [1, 0, 0], [half - 0.0755, y + 0.002, -x]], { high: 0.026, thick: 0.0016 });
      mark.traverse((bar) => { if (bar.isMesh) bar.material = m.chrome; });
      turning.add(mark);
      // Turned a little, each its own way, as a parked car's are.
      turning.rotation.x = (axle === 'front' ? 0.35 : 1.2) * side;
      wheel.add(turning);
      put(THREE, wheel, disc, m.disc, [-0.012, 0, 0]);
      put(THREE, wheel, bell, m.barrel, [-0.012, 0, 0]);
      // Behind the axle, on both sides of the car.
      put(THREE, wheel, caliper, m.caliper, [-0.012, 0, 0], [side > 0 ? Math.PI + 0.25 : -0.25, 0, 0]);
      group.add(wheel);
    }
  }
  return group;
}

/** A block bent round the axle: between two radii, over `angle`, `deep` along the axle, its edges rounded. */
function sheetRound(THREE, r0, r1, angle, deep) {
  const n = 14;
  const ring = [];
  for (let k = 0; k < 24; k += 1) {
    const a = (k / 24) * Math.PI * 2;
    const power = (v) => Math.sign(v) * Math.abs(v) ** 0.35;
    ring.push([power(Math.cos(a)), power(Math.sin(a))]);
  }
  const position = [], index = [];
  for (let k = 0; k <= n; k += 1) {
    const t = k / n, a = (t - 0.5) * angle;
    const end = Math.min(1, Math.sin(Math.PI * clamp(t, 0.0, 1)) ** 0.18 + 0.02);
    for (const [u, v] of ring) {
      const r = (r0 + r1) / 2 + ((r1 - r0) / 2) * v * end;
      position.push((deep / 2 + 0.012) * u * end, r * Math.sin(a), r * Math.cos(a));
    }
  }
  const m = ring.length;
  for (let k = 0; k < n; k += 1) for (let i = 0; i < m; i += 1) { const a = k * m + i, b = k * m + ((i + 1) % m); index.push(a, b, a + m, b, b + m, a + m); }
  return geometryOf(THREE, { position, index });
}

/** A mirror for side `side`, on its arm: a shell whose lower half is black, its glass towards the driver. `at` where it stands on the door. */
export function mirror(THREE, m, side, at) {
  const group = new THREE.Group();
  const [w, h] = [0.106, 0.066];
  const shell = (from, to, steps) => sheet(THREE, 20, steps, (u, v) => {
    // Round its section from below to above by its front; across from its inner end to its outer one.
    const x = lerp(-1, 1, u), a = lerp(from, to, v);
    const fat = (1 - Math.abs(x) ** 3.2) ** (1 / 2.4);
    const lean = 0.012 * x;
    return [side * x * w, h * fat * Math.sin(a) * (1 - 0.1 * x) + 0.008 * x, 0.078 * fat * Math.max(0, Math.cos(a)) ** 0.8 * (1 - 0.18 * x) - 0.012 + 0.0001 * a - lean * 1.6];
  });
  const both = (geometry) => (side > 0 ? geometry : flipped(geometry));
  const head = new THREE.Group();
  head.position.set(at[0] + side * 0.142, at[1] + 0.093, at[2] - 0.004);
  head.rotation.y = side * -0.1;
  put(THREE, head, both(shell(-0.22, Math.PI / 2, 12)), m.paint, undefined, undefined, 'mirror shell');
  put(THREE, head, both(shell(-Math.PI / 2, -0.28, 8)), m.black, undefined, undefined, 'mirror foot');
  put(THREE, head, both(shell(-0.28, -0.22, 1)), m.chrome, undefined, undefined, 'mirror line');
  // Its back: a black rim, and the glass in it.
  const plate = (k, z, material) => put(THREE, head, both(sheet(THREE, 24, 8, (u, v) => {
    const x = lerp(-1, 1, 1 - u);
    const fat = (1 - Math.abs(x) ** 3.2) ** (1 / 2.4);
    return [side * x * w * k, h * k * fat * lerp(-1, 1, v) * (1 - 0.1 * x) + 0.008 * x, z - 0.019 * x];
  })), material, undefined, undefined, 'mirror back');
  plate(0.998, -0.0125, m.black);
  plate(0.9, -0.0145, m.mirror);
  group.add(head);
  // Its arm: from the door's edge up to its foot.
  const arm = sheet(THREE, 16, 8, (u, v) => {
    const a = u * Math.PI * 2;
    const c = [lerp(at[0] - side * 0.02, at[0] + side * 0.1, v), lerp(at[1] - 0.012, at[1] + 0.045, v ** 1.6), at[2] + 0.004];
    const [wide, thick] = [lerp(0.042, 0.03, v), lerp(0.011, 0.009, v)];
    return [c[0] - side * Math.sin(a) * thick * 0.5, c[1] + Math.sin(a) * thick, c[2] + Math.cos(a) * wide];
  });
  put(THREE, group, side > 0 ? arm : flipped(arm), m.blackBoth, undefined, undefined, 'mirror arm');
  return group;
}

/** A geometry's triangles turned about, for its mirror image. */
export function flipped(geometry) {
  const index = geometry.index.array;
  for (let k = 0; k < index.length; k += 3) [index[k + 1], index[k + 2]] = [index[k + 2], index[k + 1]];
  geometry.computeVertexNormals();
  return geometry;
}

/** A thing put on a seat (`seat` in the body): turned so that its x runs across, its y up and its z out. */
export function seated(THREE, thing, [across, up, out, at]) {
  thing.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(...[across, up, out].map((v) => new THREE.Vector3(...v))));
  thing.position.set(...at);
  return thing;
}

/** One of a headlamp's lenses: a bright square cup with a round lens in it. */
export function beam(THREE, m) {
  const group = new THREE.Group();
  const [w, d] = [0.0235, 0.022];
  const cup = sheet(THREE, 24, 3, (u, v) => {
    const a = -u * Math.PI * 2;
    const square = 1 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))) ** 0.8;
    const r = lerp(0.55, 1, v) * w * lerp(1, square, v);
    return [r * Math.cos(a), r * Math.sin(a), lerp(-d, 0, v ** 0.8)];
  });
  put(THREE, group, cup, m.rim, undefined, undefined, 'cup');
  const lens = new THREE.SphereGeometry(0.0155, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(1, 1, 0.55);
  put(THREE, group, lens, m.beam, [0, 0, -d * 0.86], undefined, 'lens');
  return group;
}

