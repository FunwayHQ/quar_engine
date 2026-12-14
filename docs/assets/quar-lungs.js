// The lungs demo's model (lungs-demo.html): a pair of lungs drawn from
// shapes, with the windpipe and the airways inside them, what smoking does
// to them over the years, and what stopping undoes and what it does not.
//
// A teaching sketch: the shapes, the colours and the pace of the changes are
// drawn to show the idea, not measured from anyone's lungs.
//
// Model space is in metres at life size: y up from the foot of the stand,
// +z the front of the body (the side shown to whoever looks at the model),
// +x the body's left, which is the viewer's right. Nothing here imports
// Three.js: the page hands it over.

/** How high the lungs' own origin (their lowest base) stands above the stand's foot. */
export const LUNGS_LIFT = 0.13;
/** From the stand's foot to the top of the windpipe. */
export const MODEL_HEIGHT = LUNGS_LIFT + 0.3;
/** How far apart two pairs stand side by side, middle to middle. */
export const SIDE_BY_SIDE = 0.34;

/** The story the slider tells, from 0 to 1: forty years of smoking, then twenty after stopping. */
export const SMOKING_SHARE = 0.6;
export const YEARS_SMOKING = 40;
export const YEARS_STOPPED = 20;

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const bump = (x, centre, half) => {
  const d = (x - centre) / half;
  return d * d >= 1 ? 0 : (1 - d * d) ** 2;
};

/** What smoking has done after so many years: each from 0 (none) to 1. */
function damage(years) {
  return {
    // Tar carried into the tissue, where it stays (black specks and lines).
    pigment: 1 - Math.exp(-years / 14),
    // Grime over the surface, cleared in part once the smoke stops.
    soot: 1 - Math.exp(-years / 8),
    // Inflamed airways making more mucus (bronchitis).
    inflammation: smooth(0, 8, years),
    // Walls between the air sacs broken down (emphysema): never mended.
    emphysema: smooth(12, 40, years),
  };
}

/**
 * The lungs at a point of the story (0 to 1): which part of it (`smoking`
 * or `stopped`), how many years into it, and the damage. After stopping,
 * the airways calm down and some grime is cleared; the tar in the tissue
 * and the lost air sacs stay.
 */
export function lungState(at) {
  const v = Math.min(1, Math.max(0, at));
  if (v <= SMOKING_SHARE) {
    const years = (YEARS_SMOKING * v) / SMOKING_SHARE;
    return { phase: years === 0 ? 'never' : 'smoking', years, ...damage(years) };
  }
  const years = (YEARS_STOPPED * (v - SMOKING_SHARE)) / (1 - SMOKING_SHARE);
  const before = damage(YEARS_SMOKING);
  return {
    phase: 'stopped',
    years,
    pigment: before.pigment,
    soot: before.soot * (0.45 + 0.55 * Math.exp(-years / 3)),
    inflammation: before.inflammation * Math.exp(-years / 0.7),
    emphysema: before.emphysema,
  };
}

/** Where the story is, in words: a short title and what is happening. */
export function stageWords(state) {
  const years = Math.round(state.years);
  const count = (n) => `${n} ${n === 1 ? 'year' : 'years'}`;
  if (state.phase === 'never') {
    return {
      title: 'Never smoked',
      short: 'Never smoked',
      words: 'Healthy lungs are pink and spongy. Air reaches hundreds of millions of tiny air sacs, where oxygen passes into the blood.',
    };
  }
  if (state.phase === 'smoking') {
    const title = `Smoking for ${count(Math.max(1, years))}`;
    const short = `Smoked ${count(Math.max(1, years))}`;
    if (state.years <= 5) {
      return { title, short, words: 'Tar from the smoke settles in the lungs. Cleaning cells carry it into the tissue, where it stays as black specks.' };
    }
    if (state.years <= 15) {
      return { title, short, words: 'The airways are inflamed and make more mucus, and the fine hairs that sweep it out are damaged: the smoker\'s cough.' };
    }
    return { title, short, words: 'The walls between the air sacs break down (emphysema). Fewer, larger sacs leave less surface for oxygen, and the lungs lose their spring.' };
  }
  const title = years === 0 ? 'Just stopped, after 40 years' : `Stopped ${count(years)} ago`;
  const short = years === 0 ? 'Just stopped' : `Stopped ${count(years)} ago`;
  if (state.years < 2.5) {
    return { title, short, words: 'The airways calm down and the fine hairs recover. Within months, coughing and breathlessness often ease.' };
  }
  return { title, short, words: 'Air sacs lost to emphysema do not grow back, and much of the tar stays. But the damage stops getting worse, and the risk of lung cancer keeps falling.' };
}

/** A repeatable stream of numbers from 0 to 1 (mulberry32). */
function numbers(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth noise from 0 to 1 over space, for the shapes' small irregularities. */
function noise(seed) {
  const hash = (x, y, z) => {
    let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1440662683) + seed) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const mix = (a, b, t) => a + (b - a) * t;
  return (x, y, z) => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const xf = x - xi, yf = y - yi, zf = z - zi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
    return mix(
      mix(mix(hash(xi, yi, zi), hash(xi + 1, yi, zi), u), mix(hash(xi, yi + 1, zi), hash(xi + 1, yi + 1, zi), u), v),
      mix(mix(hash(xi, yi, zi + 1), hash(xi + 1, yi, zi + 1), u), mix(hash(xi, yi + 1, zi + 1), hash(xi + 1, yi + 1, zi + 1), u), v),
      w,
    );
  };
}

// The two lungs. The right lung (the body's right, on the viewer's left) is
// wider and sits higher, over the liver; the left one is narrower, with the
// notch in its front edge where the heart lies.
const RIGHT = {
  side: -1, height: 0.232, lift: 0.012, lateral: 0.082, heart: 0.5, notch: 0, seed: 11,
  // Where the main bronchus comes into the lung, and where its hollow is on the surface.
  hilum: [-0.044, 0.14, -0.012], hollow: [-0.032, 0.14, -0.012], bronchus: 0.0068,
};
const LEFT = {
  side: 1, height: 0.245, lift: 0, lateral: 0.074, heart: 1, notch: 1, seed: 23,
  hilum: [0.046, 0.16, -0.012], hollow: [0.034, 0.16, -0.012], bronchus: 0.006,
};
const MEDIAL = 0.42;      // how far the inner face reaches, as a share of the outer
const HALF_DEPTH = 0.088;
const GAP = 0.028;        // from the middle of the body to each lung's inner face
const CARINA = [0, 0.205, -0.014];
const TRACHEA_TOP = 0.3;
const TRACHEA_RADIUS = 0.0095;

/** Where a point of the unit sphere goes on a lung's surface. */
function lungShape(spec, dx, dy, dz) {
  const { side, height, lift, lateral, heart, notch } = spec;
  const s = (dy + 1) / 2;
  const c = Math.hypot(dx, dz);
  const lx = c > 1e-9 ? (dx * side) / c : 1;  // towards the outer side
  const lz = c > 1e-9 ? dz / c : 0;           // towards the front
  // Broad low down, narrowing steadily to a blunt, rounded apex.
  const widest = 0.2;
  const u = (s - widest) / (1 - widest);
  const R = s < widest
    ? Math.pow(Math.max(0, 1 - Math.pow((widest - s) / widest, 2.4)), 1 / 2.4)
    : (1 - 0.3 * u) * Math.pow(Math.max(0, 1 - Math.pow(u, 2.6)), 1 / 2.6);
  // Across: full on the outer side and at the back (the rounded posterior
  // border), flattened on the inner face, and drawn to a thin edge where
  // the inner face meets the front (the sharp anterior border).
  const round = 2.5 - 1.15 * smooth(-0.1, 0.8, lz) * smooth(0.3, -0.6, lx);
  const k = Math.pow(Math.abs(lx) ** round + Math.abs(lz) ** round, 1 / round);
  const ex = lx / k, ez = lz / k;
  let px = ex * lateral * (ex < 0 ? MEDIAL : 1);
  let pz = ez * HALF_DEPTH * (ez > 0 ? 0.84 : 1);
  // The front of each lung curves in towards the middle, over the heart.
  px -= 0.3 * lateral * smooth(0.2, 1, ez);
  // The heart's hollow in the inner face, low and to the front.
  if (ex < 0) px += lateral * 0.2 * heart * ex * ex * bump(s, 0.3, 0.3) * smooth(-0.5, 0.5, ez);
  // The left lung's cardiac notch: low down, the front of its inner side
  // drawn in where the heart lies; below it the lingula, a tongue of the
  // upper lobe reaching forward and in.
  if (notch) {
    // Which way the surface faces, in degrees: 0 outwards, 90 to the front,
    // 180 inwards. It is measured as a turn from each way it is compared with
    // (-180 to 180 about it), so it is the same on both sides of the line
    // straight inwards. The sphere's seam runs down that line in this lung;
    // taken as one angle from -180 to 180, the facing jumped from one end to
    // the other across it, and the notch tore the seam open (up to 6 mm wide
    // and 7 cm long, on the inner face).
    const facing = (Math.atan2(ez, ex) * 180) / Math.PI;
    const from = (way) => ((((facing - way) % 360) + 540) % 360) - 180;
    const scoop = 1 - 0.58 * bump(s, 0.3, 0.15) * bump(from(135), 0, 70) + 0.16 * bump(s, 0.1, 0.09) * bump(from(118), 0, 55);
    px *= scoop;
    pz *= scoop;
  }
  const middle = side * (GAP + MEDIAL * lateral);
  let X = middle + side * px * R;
  const Z = pz * R;
  let Y = lift + height * s;
  // The base: domed up by the diaphragm, lower at the back and the outer side.
  const low = 1 - smooth(0, 0.3, s);
  Y += 0.04 * (1 - R * R) * (1 - smooth(0, 0.05, s));
  Y -= (0.036 * Math.max(0, -ez) + 0.014 * Math.max(0, ex)) * low;
  Y += 0.008 * Math.max(0, ez) * low;
  // The apex leans in a little.
  X -= side * 0.012 * smooth(0.6, 1, s);
  return { X, Y, Z, s, ex, ez };
}

/**
 * A SphereGeometry's seam and poles are made of vertices that stand in one
 * place with normals of their own: they are given one normal between them,
 * or the seam shows as a line.
 */
function mendNormals(normal, columns, rows) {
  const n = normal.array;
  const per = columns + 1;
  const join = (indices) => {
    let x = 0, y = 0, z = 0;
    for (const i of indices) { x += n[i * 3]; y += n[i * 3 + 1]; z += n[i * 3 + 2]; }
    const length = Math.hypot(x, y, z) || 1;
    for (const i of indices) { n[i * 3] = x / length; n[i * 3 + 1] = y / length; n[i * 3 + 2] = z / length; }
  };
  for (let row = 0; row <= rows; row += 1) {
    if (row === 0 || row === rows) join(Array.from({ length: per }, (_, i) => row * per + i));
    else join([row * per, row * per + columns]);
  }
  normal.needsUpdate = true;
}

function normalsOf(THREE, geometry, positions, columns, rows) {
  const probe = new THREE.BufferGeometry();
  probe.setIndex(geometry.index);
  probe.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  probe.computeVertexNormals();
  mendNormals(probe.attributes.normal, columns, rows);
  return probe.attributes.normal.array;
}

/**
 * One lung: its surface, with the fissures between its lobes, the ribs'
 * marks, the hollow where the bronchus comes in, and the blisters of
 * emphysema (bullae) as two stages of morph targets, the larger ones in the
 * upper lobe first. Also points spread through it, for the airways to reach.
 */
/** The lungs' surface: rows and columns of the sphere it is shaped from, full and light. */
const SURFACE_GRID = { full: [144, 108], lite: [96, 72] };

function lungGeometry(THREE, spec, detail = 'full') {
  const [columns, rows] = SURFACE_GRID[detail] || SURFACE_GRID.full;
  const geometry = new THREE.SphereGeometry(1, columns, rows);
  const count = geometry.attributes.position.count;
  const unit = geometry.attributes.position.array.slice();
  const positions = new Float32Array(count * 3);
  const where = [];
  for (let i = 0; i < count; i += 1) {
    const shaped = lungShape(spec, unit[i * 3], unit[i * 3 + 1], unit[i * 3 + 2]);
    positions.set([shaped.X, shaped.Y, shaped.Z], i * 3);
    where.push(shaped);
  }
  let normals = normalsOf(THREE, geometry, positions, columns, rows);

  // Small things on the surface, pressed in or out along the normal; and
  // what the tissue's shader needs to know of each place: how far it is
  // from each fissure (signed: the shader draws the cleft sharp from it),
  // how hidden it is from the light round about, how high in the lung, and
  // how far down and to the back.
  const rough = noise(spec.seed);
  const { height: H, lift } = spec;
  const obliqueSlope = (0.26 * H) / HALF_DEPTH;
  const fissure = new Float32Array(count * 2);
  const cavity = new Float32Array(count);
  const upper = new Float32Array(count);
  const back = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    const [X, Y, Z] = [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
    const { s, ex, ez } = where[i];
    let push = 0.0012 * (rough(X * 18, Y * 18, Z * 18) - 0.5);
    // The fissures between the lobes: the oblique one in both lungs, high at
    // the back and low at the front; the horizontal one in the right lung,
    // in front of the oblique one. Both are planes, so their signed
    // distances are exact wherever the shader takes them between vertices.
    const oblique = (Y - (lift + H * (0.36 - (0.26 * Z) / HALF_DEPTH))) / Math.hypot(1, obliqueSlope);
    const horizontal = spec.side < 0 ? Y - (lift + 0.56 * H) : 1;
    // A cleft between rounded lips: deep and narrow, each lobe's edge
    // curving down into it.
    const cleft = (d) => -0.0048 * Math.exp(-((d / 0.0027) ** 2)) + 0.0007 * Math.exp(-(((Math.abs(d) - 0.0062) / 0.0028) ** 2));
    let groove = cleft(oblique);
    if (spec.side < 0) {
      const share = smooth(-0.003, 0.004, oblique);
      const other = cleft(horizontal) * share;
      groove = Math.abs(other) > Math.abs(groove) && other < 0 ? other : Math.min(groove, groove + other);
    }
    fissure[i * 2] = oblique;
    fissure[i * 2 + 1] = horizontal;
    push += groove;
    // The hollow where the bronchus and the vessels come in.
    const d = Math.hypot(X - spec.hollow[0], Y - spec.hollow[1], Z - spec.hollow[2]);
    const hollow = Math.exp(-((d / 0.022) ** 2)) * smooth(0, -0.4, ex);
    push -= 0.011 * hollow;
    for (let a = 0; a < 3; a += 1) positions[i * 3 + a] += normals[i * 3 + a] * push;
    upper[i] = smooth(lift + 0.3 * H, lift + 0.85 * H, Y);
    // Hidden from the light round about: in the clefts, in the hollow, in
    // the heart's hollow, and under the base.
    const near = Math.exp(-((oblique / 0.006) ** 2))
      + (spec.side < 0 ? Math.exp(-((horizontal / 0.006) ** 2)) * smooth(-0.003, 0.004, oblique) : 0);
    cavity[i] = Math.min(1, 0.5 * Math.min(1, near)
      + 0.9 * Math.exp(-((d / 0.03) ** 2)) * smooth(0.2, -0.5, ex)
      + 0.3 * smooth(0, -0.9, ex) * bump(s, 0.3, 0.3)
      + 0.45 * (1 - smooth(0.0, 0.07, s)));
    // Down and to the back, where blood settles in the tissue.
    back[i] = 0.6 * smooth(-0.2, -0.95, ez) + 0.4 * (1 - smooth(0.05, 0.45, s));
  }
  normals = normalsOf(THREE, geometry, positions, columns, rows);

  // The blisters of emphysema: mostly in the upper lobes and along the
  // edges, few on the inner face. The first stage holds the larger ones.
  // Where they go is drawn from the full grid whatever the detail, so that a
  // lighter surface has them, and the airways' ends, in the same places.
  const grid = columns === SURFACE_GRID.full[0] && rows === SURFACE_GRID.full[1] ? where : fullGrid(THREE, spec);
  const random = numbers(spec.seed * 7 + 3);
  const bullae = [];
  const wanted = [7, 14];
  for (let stage = 0; stage < 2; stage += 1) {
    let placed = 0;
    for (let tries = 0; placed < wanted[stage] && tries < 20000; tries += 1) {
      const { s, ex, X, Y, Z } = grid[Math.floor(random() * grid.length)];
      if (s < 0.25 || s > 0.985) continue;
      const weight = (0.12 + smooth(lift + 0.3 * H, lift + 0.85 * H, Y) ** 2) * (ex < -0.35 ? 0.15 : 1);
      if (random() * 1.12 > weight) continue;
      const r = stage === 0
        ? 0.008 + 0.009 * random() ** 1.3 + (s > 0.82 ? 0.004 : 0)
        : 0.004 + 0.006 * random() ** 1.5;
      const centre = [X, Y, Z];
      if (bullae.some((b) => Math.hypot(b.centre[0] - centre[0], b.centre[1] - centre[1], b.centre[2] - centre[2]) < 0.8 * (b.r + r))) continue;
      bullae.push({ centre, r, stage });
      placed += 1;
    }
  }
  const stagePositions = [positions.slice(), positions.slice()];
  const stageWeights = [new Float32Array(count), new Float32Array(count)];
  const lifted = [new Float32Array(count), new Float32Array(count)];
  for (const { centre, r, stage } of bullae) {
    for (let i = 0; i < count; i += 1) {
      const dx = positions[i * 3] - centre[0], dy = positions[i * 3 + 1] - centre[1], dz = positions[i * 3 + 2] - centre[2];
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= r * r) continue;
      const t = 1 - d2 / (r * r);
      lifted[stage][i] = Math.max(lifted[stage][i], 0.32 * r * t ** 0.8);
      stageWeights[stage][i] = Math.max(stageWeights[stage][i], Math.sqrt(t));
    }
  }
  for (let stage = 0; stage < 2; stage += 1) {
    for (let i = 0; i < count; i += 1) {
      for (let a = 0; a < 3; a += 1) stagePositions[stage][i * 3 + a] += normals[i * 3 + a] * lifted[stage][i];
    }
  }
  const stageNormals = stagePositions.map((p) => normalsOf(THREE, geometry, p, columns, rows));

  // Points through the lung, for the airways to reach: taken a little way in
  // from the surface, towards where the bronchus comes in.
  const targets = [];
  const pick = numbers(spec.seed * 13 + 5);
  while (targets.length < 220) {
    const { s, X, Y, Z } = grid[Math.floor(pick() * grid.length)];
    if (s < 0.06 || s > 0.97) continue;
    const share = 0.13 + 0.17 * pick();
    targets.push([X, Y, Z].map((x, a) => x + (spec.hilum[a] - x) * share));
  }

  // Everything about the hilum, which is where the lung is scaled from.
  const shift = (array) => {
    for (let i = 0; i < count; i += 1) for (let a = 0; a < 3; a += 1) array[i * 3 + a] -= spec.hilum[a];
    return array;
  };
  geometry.setAttribute('position', new THREE.BufferAttribute(shift(positions), 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('aFissure', new THREE.BufferAttribute(fissure, 2));
  geometry.setAttribute('aCavity', new THREE.BufferAttribute(cavity, 1));
  geometry.setAttribute('aUpper', new THREE.BufferAttribute(upper, 1));
  geometry.setAttribute('aBack', new THREE.BufferAttribute(back, 1));
  geometry.setAttribute('aBullaA', new THREE.BufferAttribute(stageWeights[0], 1));
  geometry.setAttribute('aBullaB', new THREE.BufferAttribute(stageWeights[1], 1));
  geometry.morphAttributes.position = stagePositions.map((p) => new THREE.BufferAttribute(shift(p), 3));
  geometry.morphAttributes.normal = stageNormals.map((n) => new THREE.BufferAttribute(n, 3));
  geometry.morphTargetsRelative = false;
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  // The morph targets stand out further than the base: room for them.
  geometry.boundingSphere.radius += 0.02;
  geometry.userData.bullae = bullae.map(({ centre, r, stage }) => ({
    centre: centre.map((x, a) => x - spec.hilum[a]), r, stage,
  }));
  return { geometry, targets };
}

/** The lung's shape at every point of the full grid (for a lighter surface's blisters). */
function fullGrid(THREE, spec) {
  const sphere = new THREE.SphereGeometry(1, ...SURFACE_GRID.full);
  const unit = sphere.attributes.position.array;
  const grid = [];
  for (let i = 0; i < unit.length; i += 3) grid.push(lungShape(spec, unit[i], unit[i + 1], unit[i + 2]));
  sphere.dispose();
  return grid;
}

/** A tube from `a` to `b`, `ra` and `rb` thick, with a ball at `a` to round the joint. */
function tubePieces(THREE, a, b, ra, rb, segments, ball) {
  const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b);
  const along = end.clone().sub(start);
  const length = along.length();
  const pieces = [];
  if (length > 1e-5) {
    const tube = new THREE.CylinderGeometry(rb, ra, length, segments, 1, true);
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.clone().normalize());
    tube.applyMatrix4(new THREE.Matrix4().compose(start.clone().addScaledVector(along, 0.5), turn, new THREE.Vector3(1, 1, 1)));
    pieces.push({ geometry: tube, a: start, b: end });
  }
  if (ball) {
    const joint = new THREE.SphereGeometry(ra, segments, Math.max(4, segments / 2));
    joint.translate(start.x, start.y, start.z);
    pieces.push({ geometry: joint, a: start, b: start });
  }
  return pieces;
}

/**
 * Pieces into one geometry, each vertex with `aRadius`: how far it stands
 * from the line of its piece (how thick the airway is there), which is how
 * far it swells when the airway is inflamed.
 */
function mergePieces(THREE, pieces, swells = true) {
  let vertices = 0, indices = 0;
  for (const { geometry } of pieces) {
    vertices += geometry.attributes.position.count;
    indices += geometry.index.count;
  }
  const position = new Float32Array(vertices * 3);
  const normal = new Float32Array(vertices * 3);
  const radius = new Float32Array(vertices);
  const index = new Uint32Array(indices);
  let v = 0, k = 0;
  const p = new THREE.Vector3(), closest = new THREE.Vector3(), line = new THREE.Line3();
  for (const piece of pieces) {
    const g = piece.geometry;
    const count = g.attributes.position.count;
    position.set(g.attributes.position.array, v * 3);
    normal.set(g.attributes.normal.array, v * 3);
    line.set(piece.a, piece.b);
    const point = piece.a.equals(piece.b);
    for (let i = 0; i < count; i += 1) {
      p.fromBufferAttribute(g.attributes.position, i);
      if (!swells) radius[v + i] = 0;
      else radius[v + i] = point ? p.distanceTo(piece.a) : p.distanceTo(line.closestPointToPoint(p, true, closest));
    }
    const gi = g.index.array;
    for (let i = 0; i < gi.length; i += 1) index[k + i] = gi[i] + v;
    v += count;
    k += gi.length;
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(position, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  merged.setAttribute('aRadius', new THREE.BufferAttribute(radius, 1));
  merged.setIndex(new THREE.BufferAttribute(index, 1));
  merged.computeBoundingSphere();
  return merged;
}

/**
 * The bronchial tree of one lung, from where its bronchus comes in to the
 * points spread through it: each branch goes part of the way towards its
 * share of the points, then splits them in two across their longest spread
 * (Murray's law for the branches' thickness).
 */
function airwayTree(THREE, spec, targets) {
  const pieces = [];
  const lines = [];
  const centreOf = (points) => [0, 1, 2].map((a) => points.reduce((sum, q) => sum + q[a], 0) / points.length);
  const spreadOf = (points, centre) => {
    // The direction of longest spread: a few rounds of power iteration.
    const m = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (const q of points) {
      const d = [q[0] - centre[0], q[1] - centre[1], q[2] - centre[2]];
      for (let r = 0; r < 3; r += 1) for (let c = 0; c < 3; c += 1) m[r * 3 + c] += d[r] * d[c];
    }
    let axis = [0.3, 1, 0.2];
    for (let round = 0; round < 8; round += 1) {
      const next = [0, 1, 2].map((r) => m[r * 3] * axis[0] + m[r * 3 + 1] * axis[1] + m[r * 3 + 2] * axis[2]);
      const length = Math.hypot(...next) || 1;
      axis = next.map((x) => x / length);
    }
    return axis;
  };
  const grow = (start, radius, points, depth) => {
    const centre = centreOf(points);
    const segments = radius > 0.003 ? 10 : radius > 0.0016 ? 7 : 5;
    if (points.length <= 2 || depth >= 8) {
      pieces.push(...tubePieces(THREE, start, centre, radius, radius * 0.6, segments, depth > 0));
      lines.push([start, centre, radius, radius * 0.6, 0]);
      return;
    }
    const end = [0, 1, 2].map((a) => start[a] + (centre[a] - start[a]) * 0.45);
    pieces.push(...tubePieces(THREE, start, end, radius, radius * 0.93, segments, depth > 0));
    lines.push([start, end, radius, radius * 0.93, 0]);
    const axis = spreadOf(points, centre);
    const sorted = [...points].sort((p, q) => (
      (p[0] - q[0]) * axis[0] + (p[1] - q[1]) * axis[1] + (p[2] - q[2]) * axis[2]
    ));
    const half = Math.floor(sorted.length / 2);
    grow(end, radius * 0.79, sorted.slice(0, half), depth + 1);
    grow(end, radius * 0.79, sorted.slice(half), depth + 1);
  };
  grow(spec.hilum, spec.bronchus * 0.92, targets, 0);
  const tree = mergePieces(THREE, pieces);
  tree.translate(-spec.hilum[0], -spec.hilum[1], -spec.hilum[2]);
  tree.userData.lines = aboutTheHilum(lines, spec);
  return tree;
}

/** Lines of tubes, `[from, to, thickness at each end, kind]`, as seen from the hilum. */
function aboutTheHilum(lines, spec) {
  return lines.map(([a, b, ra, rb, kind]) => [
    a.map((x, i) => x - spec.hilum[i]),
    b.map((x, i) => x - spec.hilum[i]),
    ra, rb, kind,
  ]);
}

/**
 * The windpipe: a tube flattened at the back, where its wall is muscle, and
 * ridged by its C-shaped rings of cartilage everywhere else (paler than the
 * wall between them); cut across at the top. With the two main bronchi
 * from the carina to the lungs, the right one shorter and steeper.
 * Colours are per vertex: the material's colour tints them all.
 */
function windpipe(THREE) {
  const rows = 120, around = 40;
  const bottom = CARINA[1], top = TRACHEA_TOP;
  const positions = [], normals = [], colours = [], radii = [], index = [];
  const wall = [0.93, 0.8, 0.76], cartilage = [0.98, 0.94, 0.9], inside = [0.62, 0.36, 0.38];
  const pitch = (top - bottom - 0.004) / 15;
  // The cross-section: round in front and at the sides, flat at the back.
  const section = (angle) => {
    const x = Math.sin(angle), z = Math.cos(angle);
    return [x, Math.max(z, -0.72)];
  };
  for (let r = 0; r <= rows; r += 1) {
    const y = bottom + ((top - bottom) * r) / rows;
    // How far up the rings: each 60% cartilage, rounded at its edges.
    const t = ((top - 0.002 - y) / pitch) % 1;
    const ring = y > top - 0.002 ? 0 : Math.pow(Math.max(0, Math.sin(Math.PI * Math.min(1, Math.max(0, t / 0.62)))), 0.45);
    for (let a = 0; a <= around; a += 1) {
      const angle = (2 * Math.PI * a) / around;
      const [sx, sz] = section(angle);
      // Cartilage only where the wall is round: not across the flat back.
      const onCartilage = smooth(-0.6, -0.45, Math.cos(angle));
      const lift = 0.00055 * ring * onCartilage;
      const radius = TRACHEA_RADIUS + lift;
      positions.push(sx * radius, y, CARINA[2] + sz * radius);
      const c = wall.map((w, i) => w + (cartilage[i] - w) * ring * onCartilage);
      colours.push(...c);
      radii.push(radius);
      normals.push(0, 0, 0);
    }
  }
  const per = around + 1;
  for (let r = 0; r < rows; r += 1) {
    for (let a = 0; a < around; a += 1) {
      const i = r * per + a;
      index.push(i, i + 1, i + per, i + 1, i + per + 1, i + per);
    }
  }
  // The cut at the top: the wall's thickness, and the dark inside.
  const cutStart = positions.length / 3;
  for (let a = 0; a <= around; a += 1) {
    const angle = (2 * Math.PI * a) / around;
    const [sx, sz] = section(angle);
    for (const [share, colour] of [[1, cartilage], [0.8, inside], [0, inside]]) {
      positions.push(sx * TRACHEA_RADIUS * share, top, CARINA[2] + sz * TRACHEA_RADIUS * share);
      normals.push(0, 1, 0);
      colours.push(...colour);
      radii.push(0);
    }
  }
  for (let a = 0; a < around; a += 1) {
    const i = cutStart + a * 3;
    index.push(i, i + 3, i + 1, i + 1, i + 3, i + 4, i + 1, i + 4, i + 2, i + 2, i + 4, i + 5);
  }
  const trachea = new THREE.BufferGeometry();
  trachea.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  trachea.setIndex(index);
  trachea.computeVertexNormals();
  // The flat cut keeps its own normals.
  const n = trachea.attributes.normal.array;
  for (let i = cutStart; i < positions.length / 3; i += 1) n.set([0, 1, 0], i * 3);
  trachea.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  trachea.setAttribute('aRadius', new THREE.Float32BufferAttribute(radii, 1));

  // The main bronchi and the rounded floor of the windpipe at the carina.
  const bronchi = mergePieces(THREE, [
    ...tubePieces(THREE, CARINA, CARINA, TRACHEA_RADIUS, TRACHEA_RADIUS, 20, true),
    ...tubePieces(THREE, CARINA, RIGHT.hilum, RIGHT.bronchus * 1.12, RIGHT.bronchus, 16, false),
    ...tubePieces(THREE, CARINA, LEFT.hilum, LEFT.bronchus * 1.12, LEFT.bronchus, 16, false),
  ]);
  const count = bronchi.attributes.position.count;
  bronchi.setAttribute('color', new THREE.Float32BufferAttribute(new Array(count).fill(wall).flat(), 3));
  return { tube: mergeGeometries(THREE, [trachea, bronchi]) };
}

/** Geometries with the same attributes as one. */
function mergeGeometries(THREE, geometries) {
  const names = Object.keys(geometries[0].attributes);
  const merged = new THREE.BufferGeometry();
  for (const name of names) {
    const size = geometries[0].attributes[name].itemSize;
    const total = geometries.reduce((sum, g) => sum + g.attributes[name].array.length, 0);
    const array = new Float32Array(total);
    let at = 0;
    for (const g of geometries) {
      array.set(g.attributes[name].array, at);
      at += g.attributes[name].array.length;
    }
    merged.setAttribute(name, new THREE.BufferAttribute(array, size));
  }
  const indices = [];
  let offset = 0;
  for (const g of geometries) {
    const gi = g.index.array;
    for (let i = 0; i < gi.length; i += 1) indices.push(gi[i] + offset);
    offset += g.attributes.position.count;
  }
  merged.setIndex(new THREE.BufferAttribute(new Uint32Array(indices), 1));
  merged.computeBoundingSphere();
  for (const g of geometries) g.dispose();
  return merged;
}

/** A smooth tube along points (Catmull-Rom), with a cut end at its last point. */
function vesselPieces(THREE, points, radius, colour, cut, { cutAtStart = false } = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const length = curve.getLength();
  const steps = Math.max(6, Math.round(length / 0.004));
  const tube = new THREE.TubeGeometry(curve, steps, radius, 14, false);
  tube.deleteAttribute('uv');
  const pieces = [{ geometry: tube, colour }];
  const ends = cutAtStart ? [0, 1] : [1];
  for (const at of ends) {
    const centre = curve.getPointAt(at);
    const facing = curve.getTangentAt(at).multiplyScalar(at === 0 ? -1 : 1);
    // The cut: the wall's thickness, and the dark inside.
    const lip = new THREE.RingGeometry(radius * 0.72, radius, 18, 1);
    const hole = new THREE.CircleGeometry(radius * 0.72, 18);
    for (const g of [lip, hole]) {
      g.deleteAttribute('uv');
      g.applyMatrix4(new THREE.Matrix4().compose(
        centre,
        new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), facing),
        new THREE.Vector3(1, 1, 1),
      ));
    }
    pieces.push({ geometry: lip, colour: colour.map((c) => Math.min(1, c * 1.25 + 0.08)) }, { geometry: hole, colour: cut });
  }
  return pieces;
}

/** Pieces with a colour each into one geometry, coloured per vertex. */
function colouredGeometry(THREE, pieces) {
  for (const piece of pieces) {
    const count = piece.geometry.attributes.position.count;
    piece.geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Array(count).fill(piece.colour).flat(), 3));
    if (!piece.geometry.index) {
      piece.geometry.setIndex(Array.from({ length: count }, (_, i) => i));
    }
  }
  return mergeGeometries(THREE, pieces.map((piece) => piece.geometry));
}

/** The blue of the arteries and the red of the veins, as anatomical models draw them. */
const ARTERY = [0.24, 0.36, 0.74];
const VEIN = [0.72, 0.16, 0.18];
const ARTERY_CUT = [0.1, 0.12, 0.26];
const VEIN_CUT = [0.3, 0.05, 0.07];

/**
 * The roots of the lungs, cut where the heart was taken away: the pulmonary
 * trunk in front of and below the carina, splitting into the right
 * pulmonary artery, which passes in front of the right main bronchus, and
 * the left, which arches over the left main bronchus (blue); and two
 * pulmonary veins from each lung, below and in front of the artery, cut
 * where they would reach the heart (red).
 */
function lungRoots(THREE) {
  const split = [0.004, 0.176, 0.014];
  const joint = new THREE.SphereGeometry(0.0098, 16, 10).translate(...split);
  joint.deleteAttribute('uv');
  const pieces = [
    { geometry: joint, colour: ARTERY },
    // The trunk, cut where it leaves the heart.
    ...vesselPieces(THREE, [split, [0.008, 0.158, 0.026], [0.012, 0.138, 0.038]], 0.0105, ARTERY, ARTERY_CUT),
    // The right pulmonary artery, its end inside the lung.
    ...vesselPieces(THREE, [split, [-0.016, 0.17, 0.012], [-0.034, 0.148, 0.006], [-0.05, 0.134, 0.002]], 0.0072, ARTERY, ARTERY_CUT),
    // The left, over the left main bronchus.
    ...vesselPieces(THREE, [split, [0.018, 0.186, 0.004], [0.036, 0.184, -0.006], [0.052, 0.172, -0.008]], 0.0068, ARTERY, ARTERY_CUT),
    // The veins: from inside each lung to their cut ends.
    ...vesselPieces(THREE, [[-0.05, 0.122, 0.008], [-0.036, 0.12, 0.007], [-0.021, 0.116, 0.004]], 0.0052, VEIN, VEIN_CUT),
    ...vesselPieces(THREE, [[-0.048, 0.102, -0.008], [-0.034, 0.104, -0.008], [-0.02, 0.107, -0.01]], 0.0052, VEIN, VEIN_CUT),
    ...vesselPieces(THREE, [[0.05, 0.14, 0.006], [0.037, 0.134, 0.005], [0.022, 0.128, 0.002]], 0.005, VEIN, VEIN_CUT),
    ...vesselPieces(THREE, [[0.048, 0.12, -0.01], [0.034, 0.118, -0.01], [0.021, 0.115, -0.011]], 0.005, VEIN, VEIN_CUT),
  ];
  return colouredGeometry(THREE, pieces);
}

/**
 * The vessels inside one lung, for the see-through view: an artery beside
 * every bronchus (they run together), and veins of their own, which run
 * between the bronchi's branches to the lower front of the hilum.
 */
function vesselTrees(THREE, spec, targets) {
  const pieces = [];
  const centreOf = (points) => [0, 1, 2].map((a) => points.reduce((sum, q) => sum + q[a], 0) / points.length);
  const longest = (points, centre, avoid) => {
    const m = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (const q of points) {
      const d = [q[0] - centre[0], q[1] - centre[1], q[2] - centre[2]];
      for (let r = 0; r < 3; r += 1) for (let c = 0; c < 3; c += 1) m[r * 3 + c] += d[r] * d[c];
    }
    let axis = [0.3, 1, 0.2];
    for (let round = 0; round < 8; round += 1) {
      let next = [0, 1, 2].map((r) => m[r * 3] * axis[0] + m[r * 3 + 1] * axis[1] + m[r * 3 + 2] * axis[2]);
      if (avoid) {
        const along = next[0] * avoid[0] + next[1] * avoid[1] + next[2] * avoid[2];
        next = next.map((x, i) => x - along * avoid[i]);
      }
      const length = Math.hypot(...next) || 1;
      axis = next.map((x) => x / length);
    }
    return axis;
  };
  const side = (from, to, by) => {
    // A way off the line from `from` to `to`, the same way for every branch.
    const d = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
    const length = Math.hypot(...d) || 1;
    const u = d.map((x) => x / length);
    let o = [u[1] * 0 - u[2] * 1, u[2] * 0 - u[0] * 0, u[0] * 1 - u[1] * 0]; // u x (0, 0, 1)
    const ol = Math.hypot(...o);
    if (ol < 0.2) o = [0, 1, 0];
    else o = o.map((x) => x / ol);
    return [0, 1, 2].map((a) => o[a] * by);
  };
  const lines = [];
  const tube = (a, b, ra, rb, colour, ball) => {
    for (const piece of tubePieces(THREE, a, b, ra, rb, 6, ball)) pieces.push({ geometry: piece.geometry, colour });
    lines.push([a, b, ra, rb, colour === ARTERY ? 1 : 2]);
  };
  // The arteries: alongside each bronchus.
  const arteries = (start, radius, points, depth) => {
    const centre = centreOf(points);
    const offset = side(start, centre, radius * 1.9);
    const from = start.map((x, a) => x + offset[a]);
    if (points.length <= 3 || depth >= 6) {
      tube(from, centre.map((x, a) => x + offset[a]), radius * 0.8, radius * 0.5, ARTERY, depth > 0);
      return;
    }
    const end = [0, 1, 2].map((a) => start[a] + (centre[a] - start[a]) * 0.45);
    tube(from, end.map((x, a) => x + offset[a]), radius * 0.8, radius * 0.75, ARTERY, depth > 0);
    const axis = longest(points, centre);
    const sorted = [...points].sort((p, q) => (p[0] - q[0]) * axis[0] + (p[1] - q[1]) * axis[1] + (p[2] - q[2]) * axis[2]);
    const half = Math.floor(sorted.length / 2);
    arteries(end, radius * 0.79, sorted.slice(0, half), depth + 1);
    arteries(end, radius * 0.79, sorted.slice(half), depth + 1);
  };
  arteries(spec.hilum, spec.bronchus * 0.92, targets, 0);
  // The veins: their own tree, split across another spread, so that they
  // run between the bronchi's branches.
  const veins = (start, radius, points, depth) => {
    const centre = centreOf(points);
    if (points.length <= 3 || depth >= 6) {
      tube(start, centre, radius, radius * 0.6, VEIN, depth > 0);
      return;
    }
    const end = [0, 1, 2].map((a) => start[a] + (centre[a] - start[a]) * 0.5);
    tube(start, end, radius, radius * 0.92, VEIN, depth > 0);
    const first = longest(points, centre);
    const axis = longest(points, centre, first);
    const sorted = [...points].sort((p, q) => (p[0] - q[0]) * axis[0] + (p[1] - q[1]) * axis[1] + (p[2] - q[2]) * axis[2]);
    const half = Math.floor(sorted.length / 2);
    veins(end, radius * 0.8, sorted.slice(0, half), depth + 1);
    veins(end, radius * 0.8, sorted.slice(half), depth + 1);
  };
  const venousHilum = [spec.hilum[0], spec.hilum[1] - 0.026, spec.hilum[2] + 0.006];
  veins(venousHilum, 0.0048, targets.filter((t) => t[1] < spec.hilum[1] + 0.02), 0);
  veins([spec.hilum[0], spec.hilum[1] - 0.012, spec.hilum[2] + 0.014], 0.0042, targets.filter((t) => t[1] >= spec.hilum[1] + 0.02), 0);
  const tree = colouredGeometry(THREE, pieces);
  tree.translate(-spec.hilum[0], -spec.hilum[1], -spec.hilum[2]);
  tree.userData.lines = aboutTheHilum(lines, spec);
  return tree;
}

/**
 * The geometries every pair of lungs shares (a pair for the story and one
 * healthy pair beside it draw the same shapes). Made once: it takes a
 * moment, mostly the blisters.
 */
export function buildLungKit(THREE, { detail = 'full' } = {}) {
  const right = lungGeometry(THREE, RIGHT, detail);
  const left = lungGeometry(THREE, LEFT, detail);
  return {
    detail,
    right: right.geometry,
    left: left.geometry,
    rightTree: airwayTree(THREE, RIGHT, right.targets),
    leftTree: airwayTree(THREE, LEFT, left.targets),
    rightVessels: vesselTrees(THREE, RIGHT, right.targets),
    leftVessels: vesselTrees(THREE, LEFT, left.targets),
    roots: lungRoots(THREE),
    ...windpipe(THREE),
    ...stand(THREE),
  };
}

/** Where the stand's rod stands: behind the windpipe. */
const ROD_Z = -0.029;
/** How high the clamp holds the windpipe, above the lungs' own origin: near its top, which breathing hardly moves. */
const CLAMP_AT = TRACHEA_TOP - 0.02;

/**
 * The stand, as anatomical models have them: a round foot of black lacquer
 * with a rounded edge and a boss for the rod, and a steel rod up behind the
 * windpipe to a clamp round the back of it. `foot` and `steel` are in the
 * stand's frame: y up from the table, the lungs' origin LUNGS_LIFT above it.
 */
function stand(THREE) {
  const rim = [[0, 0], [0.091, 0], [0.095, 0.0015], [0.0965, 0.005], [0.0955, 0.0095], [0.092, 0.0135], [0.087, 0.0155], [0.06, 0.0165], [0, 0.0168]];
  const foot = new THREE.LatheGeometry(rim.map(([r, y]) => new THREE.Vector2(r, y)), 72);
  const boss = new THREE.CylinderGeometry(0.0105, 0.0135, 0.011, 40).translate(0, 0.0168 + 0.0055, ROD_Z);
  for (const g of [foot, boss]) g.deleteAttribute('uv');
  const top = LUNGS_LIFT + CLAMP_AT;
  const rod = new THREE.CylinderGeometry(0.0036, 0.0036, top - 0.02, 24, 1, true).translate(0, 0.02 + (top - 0.02) / 2, ROD_Z);
  // The clamp: half a ring round the back of the windpipe, and the screw
  // that holds it to the rod.
  const clamp = new THREE.TorusGeometry(TRACHEA_RADIUS + 0.0018, 0.0016, 10, 28, Math.PI).rotateX(-Math.PI / 2).translate(0, top, CARINA[2]);
  const screw = new THREE.CylinderGeometry(0.0026, 0.0026, 0.012, 16).rotateX(Math.PI / 2).translate(0, top, ROD_Z - 0.002);
  const cap = new THREE.SphereGeometry(0.0036, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, top, ROD_Z);
  for (const g of [rod, clamp, screw, cap]) g.deleteAttribute('uv');
  return { foot: mergeGeometries(THREE, [foot, boss]), steel: mergeGeometries(THREE, [rod, clamp, screw, cap]) };
}

/** A soft dark ring on the table round the stand's foot, where little light reaches. */
function contactShadow(THREE) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const glow = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  glow.addColorStop(0, 'rgba(0, 0, 0, 0.62)');
  glow.addColorStop(0.5, 'rgba(0, 0, 0, 0.5)');
  glow.addColorStop(0.62, 'rgba(0, 0, 0, 0.22)');
  glow.addColorStop(0.8, 'rgba(0, 0, 0, 0.05)');
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas);
  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry(0.31, 0.31).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false }),
  );
  blob.position.y = 0.0006;
  blob.renderOrder = -1;
  return blob;
}

// The lungs' surface: the shader of MeshPhysicalMaterial with the tissue
// drawn in. Under a wet, glossy pleura: the lobules, their borders (septa)
// faintly paler and pressed in a little; in a smoker, tar along those
// borders as blue-black lines and in dots where they meet (worst in the
// upper lobes), a grey-brown cast over all, and the pale, thin-walled
// blisters of emphysema. The fissures between the lobes are drawn sharp,
// as clefts, from their exact distance. LUNG_CLEAN leaves out everything
// smoking does (the pair that never smoked); LUNG_LITE the finest detail
// and the relief (for slow phones).
const NOISE_COMMON = /* glsl */ `
float lungHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
vec3 lungHash3(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
float lungNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(lungHash(i), lungHash(i + vec3(1.0, 0.0, 0.0)), f.x), mix(lungHash(i + vec3(0.0, 1.0, 0.0)), lungHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(lungHash(i + vec3(0.0, 0.0, 1.0)), lungHash(i + vec3(1.0, 0.0, 1.0)), f.x), mix(lungHash(i + vec3(0.0, 1.0, 1.0)), lungHash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
    f.z);
}
`;
const LUNG_VERTEX_HEAD = /* glsl */ `
attribute vec2 aFissure;
attribute float aCavity;
attribute float aUpper;
attribute float aBack;
attribute float aBullaA;
attribute float aBullaB;
uniform float uBullaA;
uniform float uBullaB;
varying vec3 vLungPlace;
varying vec3 vLungNoise;
varying vec2 vLungFissure;
varying float vLungCavity;
varying float vLungUpper;
varying float vLungBack;
varying float vLungBulla;
${NOISE_COMMON}
`;
const LUNG_VERTEX_BODY = /* glsl */ `
// Where on the lung, before any blister lifts it: the tissue's pattern
// stays put as the blisters grow.
vLungPlace = position;
// The broad changes of colour, a few centimetres across: once a vertex.
vLungNoise = vec3(lungNoise(position * 14.0), lungNoise(position * 46.0 + 3.1), lungNoise(position * 9.0 + 11.3));
vLungFissure = aFissure;
vLungCavity = aCavity;
vLungUpper = aUpper;
vLungBack = aBack;
vLungBulla = max(aBullaA * uBullaA, aBullaB * uBullaB);
`;
// Shared by the lungs' surface and their cut face: noise, the lobules, and
// a surface's normal tilted by a relief given as a height.
const TISSUE_COMMON = /* glsl */ `
${NOISE_COMMON}
// The nearest, second and third nearest of points scattered one to a cell,
// and the nearest one's own number: lobules, their borders, the places
// where three meet, and which lobule.
vec4 lungCells(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  float d1 = 9.0;
  float d2 = 9.0;
  float d3 = 9.0;
  vec3 nearest = i;
  for (int z = -1; z <= 1; z++) {
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec3 g = vec3(float(x), float(y), float(z));
        vec3 r = g + 0.15 + 0.7 * lungHash3(i + g) - f;
        float d = dot(r, r);
        if (d < d1) { d3 = d2; d2 = d1; d1 = d; nearest = i + g; }
        else if (d < d2) { d3 = d2; d2 = d; }
        else if (d < d3) { d3 = d; }
      }
    }
  }
  return vec4(sqrt(d1), sqrt(d2), sqrt(d3), lungHash(nearest + 5.17));
}
vec3 lungLinear(vec3 c) { return pow(c, vec3(2.2)); }
// A normal tilted by the slope of a relief (Mikkelsen's bump mapping of
// surfaces without texture coordinates). In millimetres, which keeps the
// numbers well inside a phone's precision.
vec3 lungPerturb(vec3 surfPos, vec3 n, vec2 dHdxy, float faceDir) {
  vec3 sx = dFdx(surfPos);
  vec3 sy = dFdy(surfPos);
  vec3 r1 = cross(sy, n);
  vec3 r2 = cross(n, sx);
  float det = dot(sx, r1) * faceDir;
  vec3 grad = sign(det) * (dHdxy.x * r1 + dHdxy.y * r2);
  return normalize(abs(det) * n - grad);
}
`;
const LUNG_FRAGMENT_HEAD = /* glsl */ `
uniform float uPigment;
uniform float uSoot;
uniform float uSeeThrough;
uniform float uModelScale;
varying vec3 vLungPlace;
varying vec3 vLungNoise;
varying vec2 vLungFissure;
varying float vLungCavity;
varying float vLungUpper;
varying float vLungBack;
varying float vLungBulla;
float lungRelief;
float lungTar;
float lungPale;
${TISSUE_COMMON}
`;
const LUNG_FRAGMENT_BODY = /* glsl */ `
{
  vec3 p = vLungPlace;
  float wide = vLungNoise.x;
  float mottle = vLungNoise.y;
  // The lobules, their borders wavering as real ones do.
  vec4 cells = lungCells((p + (vLungNoise - 0.5) * 0.007) * 64.0);
  // The septa: thin lines where two lobules meet, drawn at least about a
  // pixel wide however far off they are.
  float edge = cells.y - cells.x;
  float edgeWidth = fwidth(edge);
  float septum = 1.0 - smoothstep(0.012, 0.012 + max(1.3 * edgeWidth, 0.02), edge);
  // Where three lobules meet.
  float knot = cells.z - cells.x;
  float knotSize = 0.05 + 0.08 * fract(cells.w * 3.71);
  float junction = 1.0 - smoothstep(knotSize, knotSize + max(1.3 * fwidth(knot), 0.05), knot);
  #ifdef LUNG_LITE
    float fineFade = 0.0;
    float fine = 0.5;
  #else
    // Fine grain, faded out once it is finer than the pixels.
    float fineFade = 1.0 - smoothstep(0.35, 0.9, length(fwidth(p * 320.0)));
    float fine = mix(0.5, lungNoise(p * 320.0), fineFade);
  #endif

  // Healthy tissue: salmon pink, gently mottled, each lobule a shade of
  // its own, deeper red low down and at the back, the septa faintly paler
  // under the pleura.
  vec3 tissue = mix(lungLinear(vec3(0.82, 0.45, 0.45)), lungLinear(vec3(0.97, 0.70, 0.66)), clamp(0.2 + 0.6 * wide + 0.25 * mottle, 0.0, 1.0));
  tissue *= 0.95 + 0.09 * cells.w;
  tissue = mix(tissue, lungLinear(vec3(0.66, 0.29, 0.33)), 0.42 * vLungBack * (0.6 + 0.4 * mottle));
  tissue = mix(tissue, lungLinear(vec3(0.98, 0.84, 0.80)), 0.1 * septum);
  tissue *= 0.94 + 0.12 * fine;
  vec3 lung = tissue;
  lungTar = 0.0;
  lungPale = 0.0;
  float bulla = 0.0;
  float vessels = 0.0;

  #ifndef LUNG_CLEAN
    // Grime: a grey-brown cast over the pink, heavier at the top.
    float soot = clamp(uSoot * (0.7 + 0.35 * vLungUpper) * (0.8 + 0.4 * mottle), 0.0, 1.0);
    lung = mix(lung, lungLinear(vec3(0.5, 0.44, 0.42)) * (0.8 + 0.35 * wide), soot * 0.88);

    // Tar carried into the tissue, where it stays: blue-black along the
    // septa (broken at first, joined up later), in dots where they meet
    // and at the middle of some lobules, and in patches under the pleura,
    // all of it worst in the upper lobes.
    float reach = uPigment * (0.4 + 0.8 * vLungUpper);
    float broken = lungNoise(p * 110.0 + 7.7);
    // Along the septa: thin, beaded, only some stretches at first.
    float thin = 1.0 - smoothstep(0.006, 0.006 + max(1.2 * edgeWidth, 0.014), edge);
    #ifdef LUNG_LITE
      float beads = 0.7;
    #else
      float beads = smoothstep(0.3, 0.7, lungNoise(p * 240.0 + 1.3));
    #endif
    float stretches = smoothstep(0.66 - 0.5 * reach, 0.8 - 0.42 * reach, 0.6 * broken + 0.4 * mottle);
    float lines = thin * mix(0.5, 1.0, beads) * stretches * smoothstep(0.02, 0.5, reach) * mix(0.6, 1.0, broken);
    // In dots of different sizes where septa meet, and a few in the middle
    // of lobules.
    float dots = junction * smoothstep(0.05, 0.5, reach) * step(0.6 - 0.45 * min(reach, 1.0), fract(cells.w * 7.13));
    float middleSize = 0.04 + 0.05 * fract(cells.w * 5.3);
    float middle = 1.0 - smoothstep(middleSize, middleSize + max(1.3 * fwidth(cells.x), 0.04), cells.x);
    float specks = middle * step(1.0 - 0.5 * reach, fract(cells.w * 13.7)) * smoothstep(0.25, 0.8, reach);
    // Fine stippling between them, and, after long smoking, dark blotches
    // under the pleura.
    float stipple = smoothstep(0.74, 0.86, fine) * fineFade * smoothstep(0.3, 1.0, reach);
    float patches = smoothstep(0.62, 0.84, 0.5 * wide + 0.5 * mottle + 0.4 * (reach - 0.8)) * smoothstep(0.5, 1.1, reach);
    // A blister's wall is stretched thin: little of the tar shows there.
    bulla = vLungBulla;
    lungTar = clamp(max(max(lines * 0.9, dots * 0.95), max(max(specks * 0.85, patches * 0.7), stipple * 0.45)), 0.0, 1.0) * (1.0 - 0.85 * bulla);
    lung = mix(lung, lungLinear(vec3(0.07, 0.07, 0.095)), lungTar);

    // The blisters of emphysema: thin walls, pale and glassy, with fine
    // vessels across them; seen face on, the darker hollow shows through
    // the wall, and the wall is palest where it is seen edge on.
    vec3 pale = lungLinear(vec3(0.92, 0.84, 0.82)) * (0.92 + 0.1 * mottle);
    #ifndef LUNG_LITE
      float vesselNoise = lungNoise(p * 150.0);
      vessels = 1.0 - smoothstep(0.0, 0.05 + fwidth(vesselNoise), abs(vesselNoise - 0.5));
      pale = mix(pale, lungLinear(vec3(0.72, 0.33, 0.35)), vessels * 0.4);
    #endif
    float edgeOn = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));
    vec3 bubble = mix(lungLinear(vec3(0.6, 0.5, 0.5)), pale, 0.45 + 0.55 * smoothstep(0.0, 0.7, edgeOn));
    lungPale = bulla;
    lung = mix(lung, bubble, bulla * 0.85);
  #endif

  // The fissures: a sharp dark cleft, a softer shade on its lips.
  float obl = vLungFissure.x;
  float hor = vLungFissure.y;
  float frontOfOblique = smoothstep(-0.001, 0.002, obl);
  float crease = max(
    1.0 - smoothstep(0.0, 0.0006 + 1.5 * fwidth(obl), abs(obl)),
    (1.0 - smoothstep(0.0, 0.0006 + 1.5 * fwidth(hor), abs(hor))) * frontOfOblique);
  float lips = max(1.0 - smoothstep(0.0, 0.004, abs(obl)), (1.0 - smoothstep(0.0, 0.004, abs(hor))) * frontOfOblique);
  lung *= 1.0 - 0.62 * crease - 0.15 * lips;
  lung *= 1.0 - 0.3 * vLungCavity;

  diffuseColor.rgb = lung;
  roughnessFactor = mix(mix(0.5, 0.68, lungTar), 0.22, bulla);
  // The relief, in metres: each lobule a little domed between its septa
  // (not on a blister, which is smooth and taut), the clefts deep, a fine
  // grain, and the vessels raised on the blisters.
  lungRelief = 0.00018 * smoothstep(0.0, 0.7, edge) * (1.0 - bulla) - 0.0001 * septum - 0.0009 * crease
    + 0.00006 * (fine - 0.5) + 0.00012 * (mottle - 0.5) + 0.0002 * bulla * vessels;
}
`;
const LUNG_FRAGMENT_NORMAL = /* glsl */ `
#ifndef LUNG_LITE
{
  // The relief tilts the tissue's normal a little and the wet film's more:
  // the highlights break up over the lobules as on a real pleura.
  vec2 slope = vec2(dFdx(lungRelief), dFdy(lungRelief)) * uModelScale * 1000.0;
  normal = lungPerturb(-vViewPosition * 1000.0, normal, slope * 0.6, faceDirection);
}
#endif
{
  // Seen through, the outline stays: the surface is clearer where it faces the eye.
  float facing = abs(dot(normalize(normal), normalize(vViewPosition)));
  diffuseColor.a = mix(diffuseColor.a, 1.0, uSeeThrough * pow(1.0 - facing, 2.0) * 0.8);
}
`;
const LUNG_FRAGMENT_CLEARCOAT = /* glsl */ `
#if defined(USE_CLEARCOAT) && !defined(LUNG_LITE)
{
  vec2 slope = vec2(dFdx(lungRelief), dFdy(lungRelief)) * uModelScale * 1000.0;
  clearcoatNormal = lungPerturb(-vViewPosition * 1000.0, clearcoatNormal, slope, faceDirection);
}
#endif
`;
const LUNG_FRAGMENT_MATERIAL = /* glsl */ `
#ifdef USE_SHEEN
  // Light scattered back out of the tissue at grazing angles: less where
  // tar darkens it, less through a blister's thin wall.
  material.sheenColor *= (1.0 - 0.85 * lungTar) * (1.0 - 0.5 * lungPale);
#endif
#ifdef USE_CLEARCOAT
  material.clearcoatRoughness = mix(material.clearcoatRoughness, 0.05, lungPale);
#endif
`;
// The brightest highlights rolled off softly rather than cut at white:
// wet tissue under a bright light. The renderer itself maps no tones (the
// AR view's photos are drawn without them), so this is done here.
const SOFT_HIGHLIGHTS = /* glsl */ `
outgoingLight = mix(outgoingLight, 0.8 + 0.2 * (1.0 - exp(-(outgoingLight - 0.8) / 0.2)), step(0.8, outgoingLight));
`;
const LUNG_FRAGMENT_SHADE = /* glsl */ `
{
  // Clefts, hollows and the underside see less of the room's light.
  float shade = 1.0 - 0.55 * vLungCavity;
  reflectedLight.indirectDiffuse *= shade;
  reflectedLight.indirectSpecular *= shade;
  #ifdef USE_CLEARCOAT
    clearcoatSpecularIndirect *= shade;
  #endif
  #ifdef USE_SHEEN
    sheenSpecularIndirect *= shade;
  #endif
}
`;

/** Texels across and up for each lung in the cut map: about a millimetre each. */
const CUT_TEXELS = [128, 256];
/** How far from its edge the cut map measures, in metres. */
const CUT_EDGE_REACH = 0.03;
/** Where the cut begins (in front of the lungs) and where it stops (through both hila). */
const CUT_FROM = 0.11;
const CUT_AT = RIGHT.hilum[2];

/**
 * What a cut through the lungs from top to bottom, through both hila,
 * shows besides the tissue, drawn once, at the first cut: the bronchi and
 * the vessels cut across or along (red: airways, green: arteries, blue:
 * veins; each 1 on its middle line, 0.29 at its outer wall, 0 beyond),
 * and how far each point is from the lung's outline (alpha: 0.5 on it,
 * more inside, less outside, where only blisters reach). The right lung on
 * the left half of the picture, the left lung on the right. Also the
 * blisters the cut passes through.
 */
function cutMap(THREE, kit) {
  const [w, h] = CUT_TEXELS;
  const data = new Uint8Array(2 * w * h * 4);
  const rects = [];
  const bullae = [];
  const lungs = [
    { geometry: kit.right, lines: [...kit.rightTree.userData.lines, ...kit.rightVessels.userData.lines] },
    { geometry: kit.left, lines: [...kit.leftTree.userData.lines, ...kit.leftVessels.userData.lines] },
  ];
  lungs.forEach(({ geometry, lines }, side) => {
    const box = geometry.boundingBox;
    const margin = 0.008;
    const x0 = box.min.x - margin, y0 = box.min.y - margin;
    const sx = box.max.x - box.min.x + 2 * margin, sy = box.max.y - box.min.y + 2 * margin;
    rects.push([x0, y0, sx, sy]);
    const texel = (i, j) => (j * 2 * w + side * w + i) * 4;
    const xAt = (i) => x0 + ((i + 0.5) / w) * sx;
    const yAt = (j) => y0 + ((j + 0.5) / h) * sy;

    // The outline: where the lung's surface (without blisters) meets the cut.
    const p = geometry.attributes.position.array;
    const index = geometry.index.array;
    const edges = [];
    for (let t = 0; t < index.length; t += 3) {
      const corners = [index[t], index[t + 1], index[t + 2]].map((v) => [p[v * 3], p[v * 3 + 1], p[v * 3 + 2]]);
      const crossings = [];
      for (let k = 0; k < 3; k += 1) {
        const a = corners[k], b = corners[(k + 1) % 3];
        if ((a[2] < 0) === (b[2] < 0)) continue;
        const f = a[2] / (a[2] - b[2]);
        crossings.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
      }
      if (crossings.length === 2) edges.push([...crossings[0], ...crossings[1]]);
    }
    // How far each texel is from the outline, as far as that is measured:
    // each piece of the outline reaches the texels about it.
    const nearest = new Float32Array(w * h).fill(CUT_EDGE_REACH * CUT_EDGE_REACH);
    for (const [ax, ay, bx, by] of edges) {
      const i0 = Math.max(0, Math.floor(((Math.min(ax, bx) - CUT_EDGE_REACH - x0) / sx) * w));
      const i1 = Math.min(w - 1, Math.ceil(((Math.max(ax, bx) + CUT_EDGE_REACH - x0) / sx) * w));
      const j0 = Math.max(0, Math.floor(((Math.min(ay, by) - CUT_EDGE_REACH - y0) / sy) * h));
      const j1 = Math.min(h - 1, Math.ceil(((Math.max(ay, by) + CUT_EDGE_REACH - y0) / sy) * h));
      const dx = bx - ax, dy = by - ay;
      const length2 = dx * dx + dy * dy;
      for (let j = j0; j <= j1; j += 1) {
        const y = yAt(j);
        for (let i = i0; i <= i1; i += 1) {
          const x = xAt(i);
          const f = length2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / length2)) : 0;
          const ex = ax + dx * f - x, ey = ay + dy * f - y;
          const d2 = ex * ex + ey * ey;
          if (d2 < nearest[j * w + i]) nearest[j * w + i] = d2;
        }
      }
    }
    // Inside or out: along each row, the outline crossed an odd number of
    // times on the way from the left.
    for (let j = 0; j < h; j += 1) {
      const y = yAt(j);
      const crossings = [];
      for (const [ax, ay, bx, by] of edges) {
        if ((ay <= y) !== (by <= y)) crossings.push(ax + ((y - ay) / (by - ay)) * (bx - ax));
      }
      crossings.sort((m, n) => m - n);
      let crossed = 0;
      for (let i = 0; i < w; i += 1) {
        const x = xAt(i);
        while (crossed < crossings.length && crossings[crossed] <= x) crossed += 1;
        const reach = Math.sqrt(nearest[j * w + i]) / CUT_EDGE_REACH;
        data[texel(i, j) + 3] = Math.round(255 * (0.5 + 0.5 * (crossed % 2 ? reach : -reach)));
      }
    }

    // The bronchi and the vessels the cut passes through.
    for (const [a, b, ra, rb, kind] of lines) {
      const r = Math.max(ra, rb);
      if (Math.min(Math.abs(a[2]), Math.abs(b[2])) > r && (a[2] > 0) === (b[2] > 0)) continue;
      const i0 = Math.max(0, Math.floor(((Math.min(a[0], b[0]) - r - x0) / sx) * w));
      const i1 = Math.min(w - 1, Math.ceil(((Math.max(a[0], b[0]) + r - x0) / sx) * w));
      const j0 = Math.max(0, Math.floor(((Math.min(a[1], b[1]) - r - y0) / sy) * h));
      const j1 = Math.min(h - 1, Math.ceil(((Math.max(a[1], b[1]) + r - y0) / sy) * h));
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const length2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
      for (let j = j0; j <= j1; j += 1) {
        for (let i = i0; i <= i1; i += 1) {
          const q = [xAt(i) - a[0], yAt(j) - a[1], -a[2]];
          const f = length2 > 0 ? Math.min(1, Math.max(0, (q[0] * d[0] + q[1] * d[1] + q[2] * d[2]) / length2)) : 0;
          const off = Math.hypot(q[0] - d[0] * f, q[1] - d[1] * f, q[2] - d[2] * f);
          const near = Math.max(0, 1 - off / (ra + (rb - ra) * f) / 1.4);
          const at = texel(i, j) + kind;
          data[at] = Math.max(data[at], Math.round(255 * near));
        }
      }
    }

    // The blisters the cut passes through, largest first.
    const cut = geometry.userData.bullae
      .filter(({ centre, r }) => Math.abs(centre[2]) < r)
      .map(({ centre, r, stage }) => [centre[0], centre[1], Math.sqrt(r * r - centre[2] * centre[2]), stage])
      .sort((m, n) => n[2] - m[2])
      .slice(0, CUT_BULLAE);
    while (cut.length < CUT_BULLAE) cut.push([0, 0, 0, 0]);
    bullae.push(cut);
  });
  const texture = new THREE.DataTexture(data, 2 * w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return { texture, rects, bullae };
}

/** How many of the blisters a cut passes through are drawn, for each lung. */
const CUT_BULLAE = 6;

// The cut face. Where a line of sight goes in through the cut, the first
// thing it meets is the inside of the lung's far wall: that is drawn (the
// lung's surface again, its inner side), shaded as the cut face would be
// where the line of sight crossed the cut. Spongy tissue with its lobules;
// in a smoker, black pigment along the septa and about the airways, holes
// in the middle of the lobules of the upper lungs (emphysema) and blisters
// cut open; the bronchi and vessels cut across, drawn from the cut map once
// the cut is through.
const CAP_VERTEX_HEAD = /* glsl */ `
varying vec3 vCapWorld;
`;
const CAP_VERTEX_BODY = /* glsl */ `
vCapWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
`;
const CAP_FRAGMENT_HEAD = /* glsl */ `
uniform sampler2D uCutMap;
uniform vec4 uRects[2];
uniform vec3 uHila[2];
uniform vec2 uSpans[2];
uniform vec4 uBullae[${2 * CUT_BULLAE}];
uniform float uPivotScale;
uniform float uOverlay;
uniform float uPigment;
uniform float uSoot;
uniform float uInflammation;
uniform float uEmphysema;
uniform float uBullaA;
uniform float uBullaB;
uniform float uModelScale;
// The cut in the world (its normal towards what is kept) and the lungs' own frame.
uniform vec4 uPlane;
uniform mat4 uWorldToInner;
varying vec3 vCapWorld;
float lungRelief;
vec3 capView;
${TISSUE_COMMON}
// Pores: the small air spaces, about a millimetre and a half apart.
float lungPores(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float nearest = 9.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 r = g + 0.15 + 0.7 * lungHash3(vec3(i + g, 7.0)).xy - f;
      nearest = min(nearest, dot(r, r));
    }
  }
  return sqrt(nearest);
}
`;
const CAP_FRAGMENT_BODY = /* glsl */ `
{
  // Where the line of sight crossed the cut.
  vec3 sight = vCapWorld - cameraPosition;
  vec3 capWorld = cameraPosition - sight * (dot(uPlane.xyz, cameraPosition) + uPlane.w) / dot(uPlane.xyz, sight);
  vec3 capPlace = (uWorldToInner * vec4(capWorld, 1.0)).xyz;
  capView = (viewMatrix * vec4(capWorld, 1.0)).xyz;
  bool rightLung = capPlace.x < 0.0;
  vec3 hilum = rightLung ? uHila[0] : uHila[1];
  vec2 span = rightLung ? uSpans[0] : uSpans[1];
  // Where in the lung, as seen from its hilum (the lungs swell about it).
  vec3 local = (capPlace - hilum) / uPivotScale;
  vec4 rect = rightLung ? uRects[0] : uRects[1];
  vec2 uv = clamp((local.xy - rect.xy) / rect.zw, 0.002, 0.998);
  uv.x = 0.5 * uv.x + (rightLung ? 0.0 : 0.5);
  vec4 cut = texture2D(uCutMap, uv);
  float overlay = uOverlay;
  float fromEdge = (cut.a - 0.5) * 2.0 * ${CUT_EDGE_REACH};
  float upper = smoothstep(span.x + 0.3 * span.y, span.x + 0.85 * span.y, capPlace.y);
  // The septa between the lobules are plainest under the pleura.
  float outer = mix(0.75, 1.0 - 0.45 * smoothstep(0.01, 0.028, fromEdge), overlay);

  // The lobules, as on the surface.
  vec3 noise = vec3(lungNoise(local * 14.0), lungNoise(local * 46.0 + 3.1), lungNoise(local * 9.0 + 11.3));
  vec4 cells = lungCells((local + (noise - 0.5) * 0.007) * 64.0);
  float edge = cells.y - cells.x;
  float aa = max(1.3 * fwidth(edge), 0.016);
  float septum = (1.0 - smoothstep(0.01, 0.01 + aa, edge)) * outer;
  // The air spaces, about a millimetre and a half apart, faded to their
  // average once finer than the pixels.
#ifdef LUNG_LITE
  float pore = 0.22;
#else
  vec2 porePlace = local.xy * 650.0;
  float poreFade = 1.0 - smoothstep(0.25, 0.6, length(fwidth(porePlace)));
  float pore = (1.0 - smoothstep(0.18, 0.34, lungPores(porePlace))) * poreFade + 0.22 * (1.0 - poreFade);
#endif

  // Healthy: pink and spongy, the air spaces darker, the septa faintly paler.
  vec3 tissue = mix(lungLinear(vec3(0.8, 0.44, 0.44)), lungLinear(vec3(0.93, 0.63, 0.6)), clamp(0.3 + 0.5 * noise.x + 0.25 * noise.y, 0.0, 1.0));
  tissue = mix(tissue, lungLinear(vec3(0.55, 0.2, 0.22)), 0.5 * pore);
  tissue = mix(tissue, lungLinear(vec3(0.97, 0.84, 0.8)), 0.14 * septum);
  // Inflammation reddens it a little; grime greys it, most at the top.
  tissue = mix(tissue, lungLinear(vec3(0.78, 0.3, 0.3)), 0.2 * uInflammation);
  tissue = mix(tissue, lungLinear(vec3(0.5, 0.45, 0.43)) * (0.85 + 0.3 * noise.x), 0.7 * uSoot * (0.65 + 0.35 * upper));

  // Tar: black, in thin broken lines along the septa, in blotches, about
  // the airways and vessels and under the pleura; worst at the top.
  float reach = uPigment * (0.35 + 0.85 * upper);
  float bundle = max(max(cut.r, cut.g), cut.b);
  float about = smoothstep(0.02, 0.2, bundle) * (1.0 - smoothstep(0.24, 0.3, bundle)) * overlay;
  float under = (1.0 - smoothstep(0.0005, 0.003, fromEdge)) * step(0.0, fromEdge) * overlay;
  float broken = lungNoise(local * 110.0 + 7.7);
  float line = (1.0 - smoothstep(0.009, 0.009 + aa, edge)) * outer;
  float tar = 0.92 * line * smoothstep(0.1, 0.6, reach) * smoothstep(0.62 - 0.32 * reach, 0.8 - 0.25 * reach, 0.6 * broken + 0.4 * noise.y);
  tar = max(tar, 0.7 * smoothstep(0.78 - 0.22 * reach, 0.92 - 0.2 * reach, noise.z) * smoothstep(0.15, 0.7, reach) * (0.6 + 0.4 * broken));
  tar = max(tar, about * smoothstep(0.1, 0.6, reach) * (0.5 + 0.5 * broken));
  tar = max(tar, under * smoothstep(0.1, 0.7, reach) * (0.6 + 0.4 * broken));
  // Pigment in the middle of the lobules, about the smallest airways.
  float specks = (1.0 - smoothstep(0.05, 0.1, cells.x + 0.04 * (broken - 0.5))) * step(1.0 - 0.65 * reach, fract(cells.w * 13.7));
  tar = max(tar, specks * smoothstep(0.15, 0.6, reach));

  // Emphysema in the middle of the lobules, in the upper lungs: holes
  // with blackened rims, darkest under their edge.
  float holeSize = uEmphysema * upper * (0.08 + 0.24 * fract(cells.w * 9.1)) * step(0.3, fract(cells.w * 4.7));
  float holeEdge = max(1.3 * fwidth(cells.x), 0.012);
  float hole = (1.0 - smoothstep(holeSize - holeEdge, holeSize + holeEdge, cells.x)) * step(0.0005, holeSize);
  float holeDepth = clamp(cells.x / max(holeSize, 0.001), 0.0, 1.0);
  float rim = (1.0 - smoothstep(holeSize, holeSize + 0.07, cells.x)) * (1.0 - hole) * step(0.0005, holeSize);
  tar = max(tar, rim * smoothstep(0.2, 0.8, reach));

  // Blisters cut open: near the edge, and wherever the cut is outside the
  // lung as it is without them.
  float bulla = overlay * (1.0 - smoothstep(-0.0012, 0.0, fromEdge));
  float bullaDepth = 1.0;
  for (int b = 0; b < ${CUT_BULLAE}; b++) {
    vec4 blister = rightLung ? uBullae[b] : uBullae[b + ${CUT_BULLAE}];
    float grown = blister.z * (blister.w < 0.5 ? uBullaA : uBullaB);
    float away = length(local.xy - blister.xy) / max(grown, 0.0005);
    float inside = (1.0 - smoothstep(0.88, 1.0, away)) * step(0.0005, grown) * overlay;
    bulla = max(bulla, inside);
    bullaDepth = min(bullaDepth, mix(1.0, away, inside));
  }

  vec3 colour = mix(tissue, lungLinear(vec3(0.07, 0.065, 0.08)), clamp(tar, 0.0, 1.0) * 0.88);
  // Inside a hole or a blister: the far wall, lit less under the near edge.
  float depth = hole > bulla ? holeDepth : bullaDepth;
  vec3 cavity = mix(lungLinear(vec3(0.36, 0.2, 0.2)), lungLinear(vec3(0.1, 0.05, 0.06)), depth * depth);
  colour = mix(colour, cavity, max(hole, bulla));

  // The pleura: a thin pale line along the outline.
  float pleura = (1.0 - smoothstep(0.0004, 0.0011, abs(fromEdge))) * overlay * (1.0 - bulla);
  colour = mix(colour, lungLinear(vec3(0.94, 0.84, 0.82)), pleura * 0.8);

  // The bronchi and the vessels, cut across or along: their walls, and
  // what is inside them.
  float near = max(cut.r, max(cut.g, cut.b));
  float wallOut = 1.0 - smoothstep(0.27, 0.3, near);
  float airway = step(max(cut.g, cut.b), cut.r);
  float artery = (1.0 - airway) * step(cut.b, cut.g);
  // Inflamed airways: a thicker, redder wall and mucus inside.
  float lumenAt = mix(0.5, mix(0.5, 0.6, uInflammation), airway);
  float wall = (1.0 - wallOut) * (1.0 - smoothstep(lumenAt - 0.02, lumenAt + 0.02, near));
  float lumen = smoothstep(lumenAt - 0.02, lumenAt + 0.02, near);
  float middle = smoothstep(lumenAt, 1.0, near);
  vec3 wallColour = airway > 0.5
    ? mix(lungLinear(vec3(0.95, 0.9, 0.84)), lungLinear(vec3(0.88, 0.46, 0.4)), uInflammation)
    : artery > 0.5 ? lungLinear(vec3(0.32, 0.44, 0.8)) : lungLinear(vec3(0.76, 0.2, 0.22));
  vec3 lumenColour = airway > 0.5
    ? mix(mix(lungLinear(vec3(0.5, 0.3, 0.31)), lungLinear(vec3(0.22, 0.12, 0.13)), middle), lungLinear(vec3(0.86, 0.8, 0.6)), 0.6 * uInflammation * smoothstep(0.75, 0.9, near))
    : artery > 0.5 ? lungLinear(vec3(0.2, 0.06, 0.12)) : lungLinear(vec3(0.3, 0.04, 0.06));
  float shown = overlay * (1.0 - wallOut);
  colour = mix(colour, wallColour, wall * overlay);
  colour = mix(colour, lumenColour, lumen * overlay);

  diffuseColor.rgb = colour;
  roughnessFactor = mix(0.55, 0.32, shown);
  // Relief: air spaces and holes go in, walls stand a little.
  lungRelief = -0.00012 * pore - 0.002 * max(hole, bulla) * (1.0 - 0.5 * depth) - 0.0012 * lumen * overlay * (0.4 + 0.6 * middle) + 0.00015 * wall * overlay + 0.00004 * septum;
}
`;
// The cut face faces where the cut was made from, whatever the wall behind it does.
const CAP_FRAGMENT_FACING = /* glsl */ `
normal = normalize((viewMatrix * vec4(-uPlane.xyz, 0.0)).xyz);
nonPerturbedNormal = normal;
`;
const CAP_FRAGMENT_NORMAL = /* glsl */ `
{
  vec2 slope = vec2(dFdx(lungRelief), dFdy(lungRelief)) * uModelScale * 1000.0;
  normal = lungPerturb(capView * 1000.0, normal, slope, 1.0);
}
`;

/** How many wisps of smoke: one draw, a few hundred triangles. */
const SMOKE_WISPS = 150;
/** The share of them drawn in with each breath; the rest are breathed out. */
const SMOKE_IN = 0.72;

/**
 * Smoke, while the story is smoking: on each breath in a faint cloud above
 * the open windpipe is drawn down into it, faster as it nears the opening;
 * on each breath out a little of it comes back up and spreads. Each wisp is
 * a square turned to face the viewer, placed here from the breath's phase.
 */
const SMOKE_VERTEX = /* glsl */ `
attribute vec4 aSeed;
attribute vec2 aCorner;
uniform float uPhase;
uniform float uTime;
uniform float uAmount;
uniform vec3 uTop;
varying vec2 vCorner;
varying vec2 vSeed;
varying float vAlpha;
#include <common>
#include <clipping_planes_pars_vertex>
void main() {
  vec4 s = aSeed;
  float angle = 6.2831853 * s.y;
  vec3 centre;
  float size;
  float alpha;
  if (s.w < ${SMOKE_IN}) {
    // Drawn in: from a funnel above the opening (wider higher up) along
    // the lines of the flow into it, the last part inside the windpipe.
    float t = clamp(uPhase * 2.0 * 1.6 - s.x * 0.6, 0.0, 1.0);
    float u = 1.0 - 1.4 * t * t * (1.5 - 0.5 * t);
    float high = 0.018 + 0.05 * s.z;
    float wide = 0.004 + 0.45 * high;
    float spread = wide * pow(max(u, 0.0), 1.3);
    centre = uTop + vec3(cos(angle) * spread, high * u, sin(angle) * spread);
    size = (0.006 + 0.01 * s.z) * (0.45 + 0.55 * clamp(u, 0.0, 1.0));
    alpha = smoothstep(0.0, 0.1, uPhase) * smoothstep(-0.12, 0.08, u) * step(uPhase, 0.5);
  } else {
    // Breathed out: up from the opening, spreading and slowing as it goes.
    float q = clamp((uPhase - 0.5) * 2.0 * 1.4 - s.x * 0.4, 0.0, 1.0);
    float rise = 1.0 - (1.0 - q) * (1.0 - q);
    float spread = 0.003 + 0.028 * q * s.z;
    centre = uTop + vec3(cos(angle) * spread, (0.035 + 0.045 * s.z) * rise, sin(angle) * spread);
    size = (0.006 + 0.008 * s.z) * (1.0 + 1.8 * q);
    alpha = 0.55 * pow(sin(3.1415927 * q), 0.7) * step(0.5, uPhase);
  }
  // Curling as smoke does.
  float h = centre.y - uTop.y;
  centre.x += 0.0035 * sin(uTime * 1.3 + 6.2831853 * s.z + h * 70.0);
  centre.z += 0.0035 * cos(uTime * 1.1 + 6.2831853 * s.x + h * 55.0);
  vec4 mvPosition = modelViewMatrix * vec4(centre, 1.0);
  float turn = angle + 0.4 * uTime * (s.z - 0.5);
  vec2 corner = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * aCorner;
  mvPosition.xy += corner * size * length(modelViewMatrix[0].xyz);
  gl_Position = projectionMatrix * mvPosition;
  vCorner = aCorner;
  vSeed = s.xy;
  vAlpha = alpha * uAmount * (0.1 + 0.08 * s.x);
  #include <clipping_planes_vertex>
}
`;
const SMOKE_FRAGMENT = /* glsl */ `
varying vec2 vCorner;
varying vec2 vSeed;
varying float vAlpha;
#include <clipping_planes_pars_fragment>
void main() {
  #include <clipping_planes_fragment>
  float r2 = dot(vCorner, vCorner);
  if (r2 > 1.0 || vAlpha < 0.002) discard;
  float puff = (1.0 - r2) * (1.0 - r2);
  // Uneven, as smoke is: a few soft folds across each wisp.
  float folds = 0.6 + 0.4 * sin(vCorner.x * 2.6 + vSeed.x * 23.0) * sin(vCorner.y * 3.1 + vSeed.y * 19.0);
  gl_FragColor = vec4(0.62, 0.64, 0.7, vAlpha * puff * folds);
  #include <colorspace_fragment>
}
`;

/** The wisps' squares: four corners each, every corner with its wisp's numbers. */
function smokeGeometry(THREE) {
  const random = numbers(97);
  const seeds = new Float32Array(SMOKE_WISPS * 4 * 4);
  const corners = new Float32Array(SMOKE_WISPS * 4 * 2);
  const index = [];
  const square = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let w = 0; w < SMOKE_WISPS; w += 1) {
    const seed = [random(), random(), random(), (w + 0.5) / SMOKE_WISPS];
    for (let c = 0; c < 4; c += 1) {
      seeds.set(seed, (w * 4 + c) * 4);
      corners.set(square[c], (w * 4 + c) * 2);
    }
    index.push(w * 4, w * 4 + 1, w * 4 + 2, w * 4, w * 4 + 2, w * 4 + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SMOKE_WISPS * 4 * 3), 3));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  geometry.setAttribute('aCorner', new THREE.BufferAttribute(corners, 2));
  geometry.setIndex(index);
  return geometry;
}

// The airways: swollen by `uSwell` (inflammation), as much as they are thick.
const AIRWAY_VERTEX_HEAD = /* glsl */ `
attribute float aRadius;
uniform float uSwell;
`;
const AIRWAY_VERTEX_BODY = /* glsl */ `
transformed += normal * aRadius * uSwell;
`;

/**
 * How much of the soft room's light the model's surfaces take (its own
 * lights do the rest): the scene's `environmentIntensity`. Three.js takes
 * the room's strength from the scene, not from each material, wherever the
 * room is the scene's environment (since r163). r160 took each material's
 * `envMapIntensity`, which r187 ignores there: the lungs then took the room
 * at full strength and came out a fifth brighter and flatter.
 */
const ROOM_LIGHT = 0.5;

const AIRWAY_HEALTHY = 0xedcfc5;
const AIRWAY_INFLAMED = 0xd9806e;

/**
 * One pair of lungs on its stand, set by `setState` to a point of the story,
 * breathing as `update` is called. `group` is what to place; the model's
 * foot is its origin.
 */
export class Lungs {
  constructor(THREE, kit, { label = null, clean = false } = {}) {
    this.THREE = THREE;
    this.group = new THREE.Group();
    this.model = new THREE.Group();
    this.group.add(this.model);
    this.lungUniforms = {
      uPigment: { value: 0 },
      uSoot: { value: 0 },
      uSeeThrough: { value: 0 },
      uBullaA: { value: 0 },
      uBullaB: { value: 0 },
      // How large the model is drawn (the relief is given at life size).
      uModelScale: { value: 1 },
    };
    this.airwayUniforms = { uSwell: { value: 0 } };
    this.kit = kit;
    // The cut: a plane that keeps what lies behind it (in the lungs' own
    // frame, z less than the cut's), in the world's frame for the renderer.
    this.cutPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 10);
    this.innerPlane = new THREE.Plane();
    // When placed, the pair grows up from its stand: everything above a
    // rising height is left out (in the pair's own frame, far above when
    // it is all shown).
    this.revealPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 100);
    this.groupPlane = new THREE.Plane();
    this.revealAt = 1;

    const lungs = this.lungUniforms;
    // A wet film over the tissue (the clearcoat) and light scattered back
    // out of it at grazing angles (the sheen, warm red).
    this.lungMaterial = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.5,
      metalness: 0,
      clearcoat: 0.9,
      clearcoatRoughness: 0.16,
      sheen: 1,
      sheenRoughness: 0.45,
      sheenColor: new THREE.Color(0.78, 0.3, 0.27),
    });
    // A pair that never smoked is drawn without what smoking does.
    // (Added to the material's own defines, which make it the physical one.)
    if (clean) this.lungMaterial.defines.LUNG_CLEAN = '';
    // Always clipped (far in front of the lungs when not cut), so that the
    // cut needs no new shader.
    this.lungMaterial.clippingPlanes = [this.cutPlane, this.revealPlane];
    this.lungMaterial.clipShadows = true;
    this.lungMaterial.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, lungs);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${LUNG_VERTEX_HEAD}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${LUNG_VERTEX_BODY}`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${LUNG_FRAGMENT_HEAD}`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${LUNG_FRAGMENT_BODY}`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${LUNG_FRAGMENT_NORMAL}`)
        .replace('#include <clearcoat_normal_fragment_begin>', `#include <clearcoat_normal_fragment_begin>\n${LUNG_FRAGMENT_CLEARCOAT}`)
        .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>\n${LUNG_FRAGMENT_MATERIAL}`)
        .replace('#include <aomap_fragment>', `#include <aomap_fragment>\n${LUNG_FRAGMENT_SHADE}`)
        .replace('#include <opaque_fragment>', `${SOFT_HIGHLIGHTS}\n#include <opaque_fragment>`);
    };
    const airways = this.airwayUniforms;
    // Both sides: the open top of the windpipe shows its inside.
    this.airwayMaterial = new THREE.MeshPhysicalMaterial({
      color: AIRWAY_HEALTHY, roughness: 0.4, metalness: 0, clearcoat: 0.5, clearcoatRoughness: 0.3, side: THREE.DoubleSide,
    });
    this.airwayMaterial.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, airways);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${AIRWAY_VERTEX_HEAD}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${AIRWAY_VERTEX_BODY}`);
    };
    // The vessels, wet and smooth, coloured per vertex: arteries blue, veins red.
    this.vesselMaterial = new THREE.MeshPhysicalMaterial({
      vertexColors: true, roughness: 0.42, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.25,
    });
    this.healthyAirway = new THREE.Color(AIRWAY_HEALTHY);
    this.inflamedAirway = new THREE.Color(AIRWAY_INFLAMED);
    // The windpipe's own colours are per vertex: inflammation tints them.
    this.white = new THREE.Color(1, 1, 1);
    this.inflamedTint = new THREE.Color(AIRWAY_INFLAMED).multiply(new THREE.Color(AIRWAY_HEALTHY).set(1 / 0.93, 1 / 0.8, 1 / 0.76));

    // What breathes: the lungs, scaled from the top of the windpipe, the base
    // moving most, as the diaphragm moves it.
    this.breath = new THREE.Group();
    const inner = new THREE.Group();
    inner.position.set(0, -TRACHEA_TOP, 0);
    this.breath.add(inner);
    this.model.add(this.breath);
    this.model.position.set(0, LUNGS_LIFT, 0);
    this.breath.position.set(0, TRACHEA_TOP, 0);

    const lung = (geometry, tree, vesselTree, spec) => {
      const pivot = new THREE.Group();
      pivot.position.fromArray(spec.hilum);
      const surface = new THREE.Mesh(geometry, this.lungMaterial);
      surface.castShadow = true;
      surface.renderOrder = 2;
      const airway = new THREE.Mesh(tree, this.airwayMaterial);
      airway.visible = false;
      airway.renderOrder = 1;
      const vessels = new THREE.Mesh(vesselTree, this.vesselMaterial);
      vessels.visible = false;
      vessels.renderOrder = 1;
      pivot.add(airway, vessels, surface);
      inner.add(pivot);
      return { pivot, surface, airway, vessels };
    };
    this.right = lung(kit.right, kit.rightTree, kit.rightVessels, RIGHT);
    this.left = lung(kit.left, kit.leftTree, kit.leftVessels, LEFT);
    this.inner = inner;

    this.capUniforms = {
      uPlane: { value: new THREE.Vector4() },
      uWorldToInner: { value: new THREE.Matrix4() },
      uCutMap: { value: null },
      uRects: { value: [new THREE.Vector4(), new THREE.Vector4()] },
      uHila: { value: [new THREE.Vector3().fromArray(RIGHT.hilum), new THREE.Vector3().fromArray(LEFT.hilum)] },
      uSpans: { value: [new THREE.Vector2(RIGHT.lift, RIGHT.height), new THREE.Vector2(LEFT.lift, LEFT.height)] },
      uBullae: { value: Array.from({ length: 2 * CUT_BULLAE }, () => new THREE.Vector4()) },
      uPivotScale: { value: 1 },
      uOverlay: { value: 0 },
      uPigment: this.lungUniforms.uPigment,
      uSoot: this.lungUniforms.uSoot,
      uInflammation: { value: 0 },
      uEmphysema: { value: 0 },
      uBullaA: this.lungUniforms.uBullaA,
      uBullaB: this.lungUniforms.uBullaB,
      uModelScale: this.lungUniforms.uModelScale,
    };
    const capUniforms = this.capUniforms;
    this.capMaterial = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.5,
      metalness: 0,
      clearcoat: 0.7,
      clearcoatRoughness: 0.2,
      side: THREE.BackSide,
    });
    this.capMaterial.clippingPlanes = [this.cutPlane, this.revealPlane];
    this.capMaterial.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, capUniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${CAP_VERTEX_HEAD}`)
        .replace('#include <project_vertex>', `#include <project_vertex>\n${CAP_VERTEX_BODY}`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${CAP_FRAGMENT_HEAD}`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${CAP_FRAGMENT_BODY}`)
        .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>\n${CAP_FRAGMENT_FACING}`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${CAP_FRAGMENT_NORMAL}`)
        .replace('#include <opaque_fragment>', `${SOFT_HIGHLIGHTS}\n#include <opaque_fragment>`);
    };
    // Each lung's surface again, its inner side, after the surface itself
    // (whatever the surface hides is then not shaded at all).
    this.caps = [this.right, this.left].map(({ pivot, surface }) => {
      const cap = new THREE.Mesh(surface.geometry, this.capMaterial);
      cap.morphTargetInfluences = surface.morphTargetInfluences;
      cap.renderOrder = 3;
      cap.visible = false;
      pivot.add(cap);
      return cap;
    });
    this.view = 'outside';
    this.cutWanted = 0;
    this.cutAmount = 0;
    // The windpipe's outside: bronchitis inflames the lining inside, so it
    // darkens only a little.
    this.windpipeMaterial = new THREE.MeshPhysicalMaterial({
      color: 0xffffff, vertexColors: true, roughness: 0.4, metalness: 0, clearcoat: 0.5, clearcoatRoughness: 0.3, side: THREE.DoubleSide,
    });
    // Seen through the open top, the inside of the windpipe is in shadow.
    this.windpipeMaterial.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        '#include <color_fragment>\n  if (!gl_FrontFacing) diffuseColor.rgb *= vec3(0.55, 0.36, 0.38);',
      );
    };
    const tube = new THREE.Mesh(kit.tube, this.windpipeMaterial);
    tube.castShadow = true;

    // Smoke above the open windpipe, for the pair whose story is smoking.
    this.smokeAmount = 0;
    this.smokeTime = 0;
    this.smoke = null;
    if (!clean) {
      this.smokeUniforms = {
        uPhase: { value: 0 },
        uTime: { value: 0 },
        uAmount: { value: 0 },
        uTop: { value: new THREE.Vector3(0, TRACHEA_TOP, CARINA[2]) },
      };
      this.smoke = new THREE.Mesh(smokeGeometry(THREE), new THREE.ShaderMaterial({
        uniforms: this.smokeUniforms,
        vertexShader: SMOKE_VERTEX,
        fragmentShader: SMOKE_FRAGMENT,
        transparent: true,
        depthWrite: false,
      }));
      this.smoke.frustumCulled = false;
      this.smoke.visible = false;
      this.smoke.renderOrder = 2;
      inner.add(this.smoke);
    }
    // The roots of the lungs, where the heart was taken away.
    const roots = new THREE.Mesh(kit.roots, this.vesselMaterial);
    roots.castShadow = true;
    inner.add(tube, roots);

    // The stand: black lacquer, and brushed steel.
    const lacquer = new THREE.MeshPhysicalMaterial({
      color: 0x16131b, roughness: 0.38, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.08,
    });
    // A metal shows little but the room it reflects, at the scene's strength:
    // its colour carries the 1.3 times as much it is meant to reflect.
    const steel = new THREE.MeshStandardMaterial({ color: new THREE.Color(0xc4c6ce).multiplyScalar(1.3), roughness: 0.3, metalness: 1 });
    this.stand = new THREE.Group();
    const foot = new THREE.Mesh(kit.foot, lacquer);
    const rod = new THREE.Mesh(kit.steel, steel);
    foot.castShadow = rod.castShadow = true;
    foot.receiveShadow = true;
    this.contact = contactShadow(THREE);
    this.stand.add(foot, rod, this.contact);
    this.group.add(this.stand);

    // Everything of this pair grows up from the stand when placed.
    for (const m of [this.airwayMaterial, this.vesselMaterial, this.windpipeMaterial, lacquer, steel]) {
      m.clippingPlanes = [this.revealPlane];
      m.clipShadows = true;
    }

    this.label = label ? makeLabel(THREE, label) : null;
    if (this.label) {
      this.label.position.set(0, MODEL_HEIGHT + 0.035, 0);
      this.group.add(this.label);
    }

    this.state = lungState(0);
    this.seeThrough = 0;
    this.seeThroughWanted = 0;
    this.phase = 0;
    this.setState(this.state);
  }

  /** Show a point of the story (`lungState`). */
  setState(state) {
    this.state = state;
    const u = this.lungUniforms;
    u.uPigment.value = state.pigment;
    u.uSoot.value = state.soot;
    const e = state.emphysema;
    const first = smooth(0, 0.6, e), second = smooth(0.4, 1, e);
    u.uBullaA.value = first;
    u.uBullaB.value = second;
    for (const { surface, pivot } of [this.right, this.left]) {
      surface.morphTargetInfluences[0] = first;
      surface.morphTargetInfluences[1] = second;
      // Emphysema leaves the lungs overinflated.
      pivot.scale.setScalar(1 + 0.06 * e);
    }
    this.airwayUniforms.uSwell.value = 0.28 * state.inflammation;
    this.capUniforms.uInflammation.value = state.inflammation;
    this.capUniforms.uEmphysema.value = e;
    this.capUniforms.uPivotScale.value = 1 + 0.06 * e;
    this.airwayMaterial.color.lerpColors(this.healthyAirway, this.inflamedAirway, state.inflammation);
    this.windpipeMaterial.color.lerpColors(this.white, this.inflamedTint, 0.25 * state.inflammation);
  }

  /**
   * How the lungs are shown: 'outside'; 'through', see-through with the
   * airways and the vessels inside them; or 'cut', cut from top to bottom
   * through both hila, the front half taken away.
   */
  setView(view) {
    this.view = view === 'through' || view === 'cut' ? view : 'outside';
    this.seeThroughWanted = this.view === 'through' ? 1 : 0;
    this.cutWanted = this.view === 'cut' ? 1 : 0;
    if (this.cutWanted && !this.kit.cut) this.kit.cut = cutMap(this.THREE, this.kit);
  }

  /** Whether the lungs are drawn see-through, the airways inside them shown. */
  setInside(on) {
    this.setView(on ? 'through' : 'outside');
  }

  /** The cut face with less detail too, where the tissue has it. */
  liteCut(lite) {
    const m = this.capMaterial;
    if (lite === 'LUNG_LITE' in m.defines) return;
    if (lite) m.defines.LUNG_LITE = '';
    else delete m.defines.LUNG_LITE;
    m.needsUpdate = true;
  }

  /** Whether the stand is shown; without it the model's middle is at the group's origin. */
  setStand(on) {
    this.stand.visible = on;
    this.model.position.y = on ? LUNGS_LIFT : -0.12;
  }

  /** Grow up from the stand (or from the lungs' base, without it), from now on. */
  reveal() {
    this.revealAt = 0;
    this.drawReveal();
  }

  drawReveal() {
    const t = this.revealAt;
    const bottom = this.stand.visible ? 0 : this.model.position.y - 0.01;
    const top = this.model.position.y + TRACHEA_TOP + 0.01;
    const height = t >= 1 ? 100 : bottom + (top - bottom) * (1 - (1 - t) ** 3);
    this.group.updateWorldMatrix(true, false);
    this.groupPlane.set(this.groupPlane.normal.set(0, -1, 0), height);
    this.revealPlane.copy(this.groupPlane).applyMatrix4(this.group.matrixWorld);
    this.contact.material.opacity = smooth(0, 0.35, t);
    if (this.label) this.label.material.opacity = smooth(0.75, 1, t);
  }

  /**
   * Less detail, for a slow phone: no relief, no finest grain, no light
   * scattered back at grazing angles. Nothing moves or changes size.
   */
  setLite(lite) {
    const m = this.lungMaterial;
    if (lite === 'LUNG_LITE' in m.defines) return;
    if (lite) m.defines.LUNG_LITE = '';
    else delete m.defines.LUNG_LITE;
    m.sheen = lite ? 0 : 1;
    m.needsUpdate = true;
    this.liteCut(lite);
  }

  /** A new title on the label, where there is one. */
  setLabel(text) {
    if (this.label) this.label.userData.write(text);
  }

  /** Breathe, and fade towards see-through or back, `delta` seconds on. */
  update(delta) {
    this.revealAt = Math.min(1, this.revealAt + delta / 1.1);
    this.drawReveal();
    // About 15 breaths a minute, shallower with emphysema.
    const e = this.state.emphysema;
    this.phase = (this.phase + delta / (4 - 0.8 * e)) % 1;
    const depth = 1 - 0.6 * e - 0.15 * this.state.inflammation;
    const b = (0.5 - 0.5 * Math.cos(2 * Math.PI * this.phase)) * depth;
    this.breath.scale.set(1 + 0.025 * b, 1 + 0.045 * b, 1 + 0.025 * b);

    // Faster out of see-through on the way to the cut, which waits for it.
    const step = Math.min(1, delta * (this.cutWanted ? 8 : 4));
    const before = this.seeThrough;
    this.seeThrough += (this.seeThroughWanted - this.seeThrough) * step;
    if (Math.abs(this.seeThroughWanted - this.seeThrough) < 0.01) this.seeThrough = this.seeThroughWanted;
    if (this.seeThrough !== before || this.seeThrough !== this.drawnSeeThrough) this.drawSeeThrough();

    // Smoke while the story is smoking: it comes and goes in a second or so.
    if (this.smoke) {
      const wanted = this.state.phase === 'smoking' ? 1 : 0;
      this.smokeAmount = Math.min(1, Math.max(0, this.smokeAmount + (wanted ? delta : -delta) * 1.5));
      this.smokeTime = (this.smokeTime + delta) % 1000;
      this.smoke.visible = this.smokeAmount > 0 && this.revealAt >= 1;
      const u = this.smokeUniforms;
      u.uAmount.value = this.smokeAmount;
      u.uPhase.value = this.phase;
      u.uTime.value = this.smokeTime;
    }

    // The cut sweeps in from the front in a second or so, and back out.
    const cutting = this.cutWanted && this.seeThrough === 0;
    this.cutAmount = Math.min(1, Math.max(0, this.cutAmount + (cutting ? delta / 1.2 : -delta / 0.7)));
    this.drawCut();
  }

  drawCut() {
    const t = this.cutAmount;
    const on = t > 0;
    for (const cap of this.caps) cap.visible = on;
    const eased = t * t * (3 - 2 * t);
    const z = on ? CUT_FROM + (CUT_AT - CUT_FROM) * eased : 10;
    const u = this.capUniforms;
    // The bronchi and the vessels, the outline and the blisters are known
    // only where the cut stops: they come in as it gets there.
    u.uOverlay.value = smooth(0.82, 1, t);
    const cut = this.kit.cut;
    if (cut && u.uCutMap.value !== cut.texture) {
      u.uCutMap.value = cut.texture;
      cut.rects.forEach((rect, k) => u.uRects.value[k].fromArray(rect));
      cut.bullae.forEach((list, k) => list.forEach((b, i) => u.uBullae.value[k * CUT_BULLAE + i].fromArray(b)));
    }
    // The plane in the world's frame: the lungs' own frame moves with the
    // breath and wherever the session holds them.
    this.inner.updateWorldMatrix(true, false);
    this.innerPlane.set(this.innerPlane.normal.set(0, 0, -1), z);
    this.cutPlane.copy(this.innerPlane).applyMatrix4(this.inner.matrixWorld);
    u.uPlane.value.set(this.cutPlane.normal.x, this.cutPlane.normal.y, this.cutPlane.normal.z, this.cutPlane.constant);
    u.uWorldToInner.value.copy(this.inner.matrixWorld).invert();
  }

  drawSeeThrough() {
    const t = this.seeThrough;
    this.drawnSeeThrough = t;
    const through = t > 0;
    const m = this.lungMaterial;
    if (m.transparent !== through) {
      m.transparent = through;
      m.depthWrite = !through;
      m.needsUpdate = true;
    }
    m.opacity = 1 - 0.78 * t;
    this.lungUniforms.uSeeThrough.value = t;
    this.right.airway.visible = this.left.airway.visible = through;
    this.right.vessels.visible = this.left.vessels.visible = through;
  }
}

/** A small sign that faces the viewer, for a pair shown beside another. */
function makeLabel(THREE, text) {
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
  sprite.scale.set(0.2, 0.04, 1);
  sprite.renderOrder = 3;
  sprite.userData.write = (words) => {
    if (sprite.userData.text === words) return;
    sprite.userData.text = words;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = '600 108px system-ui, -apple-system, "Segoe UI", sans-serif';
    const width = Math.min(canvas.width - 16, ctx.measureText(words).width + 128);
    ctx.fillStyle = 'rgba(19, 12, 34, 0.78)';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect((canvas.width - width) / 2, 28, width, 200, 100);
    else ctx.rect((canvas.width - width) / 2, 28, width, 200);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(words, canvas.width / 2, 132, canvas.width - 144);
    texture.needsUpdate = true;
  };
  sprite.userData.write(text);
  return sprite;
}

/**
 * What the page places: the pair for the story, a healthy pair beside it
 * when asked to compare, their light, and the shadow they throw on the
 * table. `root` is what to hold in place; its origin is the stands' foot
 * (or, without the stands, the lungs' middle).
 */
export class LungDisplay {
  constructor(THREE, kit) {
    this.THREE = THREE;
    this.root = new THREE.Group();
    this.story = new Lungs(THREE, kit, { label: 'Never smoked' });
    this.healthy = new Lungs(THREE, kit, { label: 'Never smoked', clean: true });
    this.healthy.group.visible = false;
    this.story.label.visible = false;
    this.root.add(this.story.group, this.healthy.group);

    // Its own light, so that it looks the same in any room: a warm key light
    // from above and in front that throws a shadow on the table, a cooler
    // light from behind that draws the outline, and light from all round,
    // warmer from below as off a table.
    this.root.add(new THREE.HemisphereLight(0xffffff, 0x9a7468, 0.6));
    this.light = new THREE.DirectionalLight(0xfff3e8, 1.7);
    this.light.position.set(0.25, 0.9, 0.55);
    this.light.castShadow = true;
    this.light.shadow.mapSize.set(1024, 1024);
    this.light.shadow.bias = -0.0005;
    this.light.shadow.normalBias = 0.01;
    this.rim = new THREE.DirectionalLight(0xe6ecff, 1.1);
    this.rim.position.set(-0.5, 0.55, -0.75);
    this.root.add(this.light, this.light.target, this.rim, this.rim.target);
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.4, 1).rotateX(-Math.PI / 2),
      new THREE.ShadowMaterial({ opacity: 0.28 }),
    );
    this.shadow.position.y = 0.001;
    this.shadow.receiveShadow = true;
    this.root.add(this.shadow);
    this.comparing = false;
    this.detail = 'full';
    this.setStand(true);
  }

  /**
   * How much is drawn: 'full', or 'lite' for a slow phone (less detail in
   * the tissue, no shadow cast by the light). Nothing moves or changes size.
   */
  setDetail(detail) {
    this.detail = detail === 'lite' ? 'lite' : 'full';
    const lite = this.detail === 'lite';
    this.story.setLite(lite);
    this.healthy.setLite(lite);
    this.light.castShadow = !lite;
  }

  setState(state) {
    this.story.setState(state);
    this.story.setLabel(stageWords(state).short);
  }

  setInside(on) {
    this.setView(on ? 'through' : 'outside');
  }

  /** 'outside', 'through' (see-through) or 'cut' (cut open), for both pairs. */
  setView(view) {
    this.story.setView(view);
    this.healthy.setView(view);
  }

  setStand(on) {
    this.onStand = on;
    this.story.setStand(on);
    this.healthy.setStand(on);
    this.shadow.visible = on;
  }

  /**
   * A healthy pair to the left of the story's pair, each with its label:
   * the story's pair moves aside and the healthy one grows up beside it.
   */
  setCompare(on) {
    if (on === this.comparing) return;
    this.comparing = on;
    this.healthy.group.visible = on;
    this.story.label.visible = on;
    this.healthy.group.position.x = -SIDE_BY_SIDE / 2;
    if (on) {
      this.healthy.cutAmount = this.story.cutAmount;
      this.healthy.reveal();
    }
  }

  /** The pair (or pairs) grow up from the stand, from now on. */
  reveal() {
    this.story.group.position.x = this.comparing ? SIDE_BY_SIDE / 2 : 0;
    this.story.reveal();
    if (this.comparing) this.healthy.reveal();
  }

  update(delta) {
    // Side by side, or the story's pair alone in the middle: there in half a second or so.
    const x = this.story.group.position;
    const wanted = this.comparing ? SIDE_BY_SIDE / 2 : 0;
    x.x += (wanted - x.x) * Math.min(1, delta * 7);
    if (Math.abs(wanted - x.x) < 0.0005) x.x = wanted;
    this.story.update(delta);
    if (this.comparing) this.healthy.update(delta);
    else this.healthy.cutAmount = this.story.cutAmount;
    // The shadow's reach, and the relief drawn on the tissue, follow the
    // size the model is drawn at.
    const scale = this.root.getWorldScale(new this.THREE.Vector3()).x;
    this.story.lungUniforms.uModelScale.value = scale;
    this.healthy.lungUniforms.uModelScale.value = scale;
    const camera = this.light.shadow.camera;
    const reach = 0.5 * scale;
    if (camera.right !== reach) {
      camera.left = -reach;
      camera.right = reach;
      camera.top = reach;
      camera.bottom = -reach;
      camera.near = 0.01 * scale;
      camera.far = 3 * scale;
      camera.updateProjectionMatrix();
    }
  }
}

/**
 * The renderer as the lungs want it: soft shadows on the table, cut faces
 * (local clipping planes), and a soft room for the wet surfaces to reflect.
 * Gives back the function that lights the scene with that room: call it
 * when the lungs are first shown. The room is drawn on the graphics chip
 * then, not while the page starts, when the browser may still take the
 * graphics context away (headless Chromium does, and a room drawn then
 * fails), and it is drawn again whenever the context is given back (a
 * phone takes it from a page in the background).
 */
export function prepareRenderer(THREE, renderer, scene) {
  renderer.shadowMap.enabled = true;
  // Soft at the edges: Three's PCF shadows are blurred over a small disk (as
  // soft as r160's PCFSoftShadowMap, which r187 no longer has).
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.localClippingEnabled = true;
  let lit = false;
  const light = () => {
    if (scene.environment) scene.environment.dispose();
    scene.environment = softRoom(THREE, renderer);
    scene.environmentIntensity = ROOM_LIGHT;
  };
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    if (lit) light();
  });
  return () => {
    if (lit) return;
    lit = true;
    light();
  };
}

/**
 * Soft light from all round for shiny wet surfaces to reflect: a room made
 * of a sky, a floor and two bright panels, prefiltered for the renderer.
 */
export function softRoom(THREE, renderer) {
  const room = new THREE.Scene();
  const sphere = new THREE.SphereGeometry(4, 32, 16);
  const colours = [];
  const position = sphere.attributes.position;
  const top = new THREE.Color(0xf2eefa), bottom = new THREE.Color(0x4a4252), c = new THREE.Color();
  for (let i = 0; i < position.count; i += 1) {
    c.lerpColors(bottom, top, smooth(-0.6, 0.8, position.getY(i) / 4));
    colours.push(c.r, c.g, c.b);
  }
  sphere.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  room.add(new THREE.Mesh(sphere, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const panel = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 5, 5), side: THREE.DoubleSide });
  const key = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.6), panel);
  key.position.set(1.5, 2.2, 2);
  key.lookAt(0, 0, 0);
  const fill = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 2.4), panel);
  fill.position.set(-2.6, 0.8, 0.6);
  fill.lookAt(0, 0, 0);
  room.add(key, fill);
  const prefilter = new THREE.PMREMGenerator(renderer);
  const map = prefilter.fromScene(room, 0.03).texture;
  prefilter.dispose();
  sphere.dispose();
  return map;
}
