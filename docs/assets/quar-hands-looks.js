/**
 * The hands demo's looks, drawn on the hands the hands module
 * (quar-hands.js) finds: a watch on the wrist, a little flame over an open
 * palm, sparks from the fingertips, and the points the model finds with
 * the hand as it is placed from them. Each is made once; `show(name)`
 * switches between them, and `update(hands, ms)` lays them on the hands in
 * every frame.
 *
 * Sizes are those of a hand of usual size, in metres, as the hands module
 * places a hand. The watch's case is a real watch's size; its strap goes
 * round the forearm as wide as it was measured (`hand.forearm`), so that it
 * goes round the arm in the picture, and the watch sits on the arm as it
 * runs from the wrist (`at: 'forearm'`), along it where the wrist is bent.
 * The strap is fitted once for each hand
 * followed, and the watch is shown from then on: once the arm is measured,
 * or round an average arm if it has not been in a second and a half (and
 * then round the arm as measured, once it is). A
 * hand's own axes: y along the hand
 * towards the middle finger, z out of the palm, x across (towards the thumb
 * on a right hand, the little finger on a left one). The world's y is up:
 * along gravity on the back camera, the picture's up on the front one.
 */

import { FINGERTIPS, FOREARM_RADII, HandOccluder } from './quar-hands.js?v=041c3749f9';
import { LoadingDots } from './quar-demo.js?v=1c8b40e114';
import { pictureTexture, repainted } from './quar-shared.js?v=bdd4c19e25';

/** The looks, in the order the page offers them. */
export const LOOKS = ['watch', 'flame', 'sparks', 'points'];

/** The site's colours, as the sparks have them: amber, coral, lilac, violet. */
const SPARK_COLOURS = [0xffb84d, 0xff7a7a, 0xcdb2f5, 0x9a4fd8];

/** An average forearm, as the hands module has it: half-width across and half-thickness, in metres. The watch is made for it. */
const FOREARM = FOREARM_RADII;

/** How many times wider than an average forearm a hand's was measured (1 where it was not). */
export const armScale = (hand) => (hand?.forearm ? hand.forearm.radii[0] / FOREARM[0] : 1);

/**
 * A hand's watch waits this long (milliseconds), and for this many of the
 * model's looks at the hand (a slow device looks less often, and measures
 * as often as it looks), for its arm to be measured: four measures that
 * agree, taken over half a second, usually come within 0.6 to 1 s. It is
 * then shown round an average arm until the arm is measured, and its strap
 * is fitted round the arm as measured once that comes. From then on the
 * strap is kept as it was fitted while the hand is followed: asked for on
 * 2026-12-15, "Once it is set, it's scale should not change". The case is
 * a real watch's size throughout.
 */
const WATCH_WAITS_MS = 1500;
const WATCH_WAITS_LOOKS = 10;

const clamp = (v, low, high) => Math.min(high, Math.max(low, v));
const smoothstep = (low, high, v) => {
  const t = clamp((v - low) / (high - low), 0, 1);
  return t * t * (3 - 2 * t);
};

// ------------------------------------------------------------------ light

/**
 * A photographer's studio for the metal and the glass to reflect: walls
 * lighter overhead than underfoot, a large softbox above, a tall strip
 * light either side (warm on the left, cool on the right) and a dim panel
 * behind the viewer. Polished gold shows what it reflects: in an even grey
 * room it looks like brass.
 */
function studio(THREE, renderer) {
  const room = new THREE.Scene();
  const walls = new THREE.SphereGeometry(10, 48, 24);
  const position = walls.getAttribute('position');
  const [top, middle, bottom] = [new THREE.Color(0x938a80), new THREE.Color(0x5e554c), new THREE.Color(0x3a3029)];
  const colour = new THREE.Color();
  const colours = [];
  for (let i = 0; i < position.count; i += 1) {
    const up = position.getY(i) / 10;
    if (up > 0) colour.lerpColors(middle, top, up);
    else colour.lerpColors(middle, bottom, Math.min(1, -up * 1.6));
    colours.push(colour.r, colour.g, colour.b);
  }
  walls.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  room.add(new THREE.Mesh(walls, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const lamp = (width, height, at, strength, tint) => {
    const panel = new THREE.Mesh(
      new THREE.PlaneGeometry(width, height),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(tint).multiplyScalar(strength), side: THREE.DoubleSide })
    );
    panel.position.set(...at);
    panel.lookAt(0, 0, 0);
    room.add(panel);
  };
  lamp(7, 4, [0, 7.5, 0], 3.2, 0xffffff);
  lamp(1.4, 8, [-8, 1, 2.5], 5, 0xffe6c8);
  lamp(1.4, 8, [8, 1, -2.5], 3.5, 0xdfe8ff);
  lamp(3, 1.2, [0, 2.4, 8.5], 1, 0xffffff);
  const generator = new THREE.PMREMGenerator(renderer);
  const map = generator.fromScene(room, 0.02).texture;
  generator.dispose();
  room.traverse((part) => {
    part.geometry?.dispose();
    part.material?.dispose();
  });
  return map;
}

/** A texture from a canvas `width` by `height` drawn by `paint(context, width, height)`: in sRGB, or as data (`data`). */
function canvasTexture(THREE, width, height, paint, data = false) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext('2d'), width, height);
  const texture = pictureTexture(THREE, canvas);
  if (!data) texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** A soft round glow, white in the middle, for additive drawing. */
function glowTexture(THREE) {
  return canvasTexture(THREE, 128, 128, (g, size) => {
    const glow = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    glow.addColorStop(0, 'rgba(255, 255, 255, 1)');
    glow.addColorStop(0.25, 'rgba(255, 255, 255, 0.55)');
    glow.addColorStop(0.6, 'rgba(255, 255, 255, 0.12)');
    glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, size, size);
  });
}

/** A random number generator that gives the same numbers every time. */
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// ------------------------------------------------------------------ the watch

/*
 * A dress watch in yellow gold, 39 mm across: a polished bezel and lugs on
 * a satin case, a fluted crown with an amethyst in its end, an aubergine
 * sunburst dial that darkens towards its edge, applied gold markers and
 * the site's mark, faceted dauphine hands, a seconds hand that sweeps in
 * eighths of a second as a mechanical watch's does, the date at three, a
 * domed crystal, and a plum alligator strap with a gold buckle on the
 * inside of the wrist, its shadow on the skin.
 *
 * The case has axes of its own: +z out of the dial, +y to twelve, +x to
 * three. The strap, its buckle and the shadow are in the hand's.
 */

/**
 * How far behind the wrist joint the strap goes round the forearm, along
 * the hand, in metres: where the case sits. It was 2.7 cm until 2026-12-16,
 * when on a phone the case sat on a jacket's cuff, further up the arm than
 * a watch is worn.
 */
const STRAP_AT = -0.02;
/** How far out from the hider's forearm the strap's inside lies, and the shadow on the skin (the hider stands 1 mm out). */
const STRAP_OFF = 0.0017;
const SHADOW_OFF = 0.0014;
/** The case's middle, out of the back of the wrist: the case back against the skin of an arm `arm` times as wide as an average one. */
const headZ = (arm) => -(FOREARM[1] * arm + 0.001) + 0.0002 - 0.0041;
/** Where the strap meets the case (hand x, either side) and how high (hand z). */
const strapEnd = (arm) => [0.02, headZ(arm) + 0.0033];
const DIAL_Z = 0.0016;
const DIAL_RADIUS = 0.0163;
/** The crystal over the dial: its rim's radius, how high above the case's middle it begins, and how high its dome rises. */
const CRYSTAL = [0.0167, 0.0036, 0.0013];

/**
 * How far from the arm's middle line, against the arm's half-width as seen,
 * the top of the crystal may be seen before the watch is turned about the
 * arm (see `roundTheArm`).
 */
const CASE_WITHIN = 0.75;
/**
 * How far round from the back of the arm the camera may be before the case
 * is left where the arm's placing has it (radians): beyond this the camera
 * sees the palm's side of the arm, and the case belongs behind the arm, as
 * a real one would be.
 */
const ROUND_UNTIL = (120 * Math.PI) / 180;

/**
 * How far round from facing the camera the case may be seen before the
 * watch is turned about the arm, on an arm `arm` times as wide as an
 * average one (radians): where the top of its crystal, the part that
 * stands out furthest, would be seen `CASE_WITHIN` of the way from the
 * arm's middle line to its outline. About 39 degrees on an average arm, 42
 * on one 1.25 times as wide.
 */
function caseLimit(arm) {
  const across = FOREARM[0] * arm;
  const thick = FOREARM[1] * arm;
  const out = -headZ(arm) + CRYSTAL[1] + CRYSTAL[2];
  const k = CASE_WITHIN;
  return Math.asin(Math.sqrt((k * k * across * across) / (out * out + k * k * (across * across - thick * thick))));
}

/**
 * How far to turn the watch about the arm (radians, about the arm's own y,
 * as `hand.forearm` has it), so that its case is seen on the arm: 0 while
 * the case is seen within `caseLimit` of facing the camera, and while the
 * camera sees the palm's side of the arm (beyond `ROUND_UNTIL`). Between
 * the two the case is seen no further round than the limit at first, and
 * goes round with the arm the faster the nearer the palm's side comes, so
 * that it is behind the arm by then.
 *
 * Which way the arm is turned about its length is the least certain part
 * of a hand's placing. On a phone (2026-12-16) the case sat on the edge of
 * the wrist, half off the arm, where the placing had the back of the wrist
 * 40 to 60 degrees from facing the camera and the picture showed it facing
 * the camera nearly squarely. `camera`: where the camera is, in the world.
 */
function roundTheArm(THREE, forearm, camera, arm) {
  const to = new THREE.Vector3().subVectors(camera, new THREE.Vector3().fromArray(forearm.position));
  to.applyQuaternion(new THREE.Quaternion().fromArray(forearm.rotation).invert());
  if (Math.hypot(to.x, to.z) < 1e-6) return 0;
  // From the back of the arm (the case's side, its -z) round to the camera: towards +x is positive.
  const round = Math.atan2(to.x, -to.z);
  const from = Math.abs(round);
  const limit = caseLimit(arm);
  if (from <= limit || from >= ROUND_UNTIL) return 0;
  const t = (from - limit) / (ROUND_UNTIL - limit);
  const seen = limit + (ROUND_UNTIL - limit) * t * t;
  // A turn about +y takes the case (on -z) towards -x: turn the other way to bring it towards the camera.
  return -Math.sign(round) * (from - seen);
}

/**
 * The hand with its forearm as the watch has it, for the hider: as wide as
 * the arm its strap was made for (`arm` times an average one), and turned
 * about its own length by `round` (radians), as the watch is. A hider wider
 * than the strap's arm swallows the strap just past the case: on a phone
 * (2026-12-16) the watch was shown round an average arm while the arm was
 * being measured, the hider grew to the arm measured a moment later (1.25
 * times average), and the strap was cut off at the lugs.
 */
function armUnderTheWatch(THREE, hand, round, arm) {
  const turn = new THREE.Quaternion().fromArray(hand.forearm.rotation).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), round));
  return { ...hand, forearm: { ...hand.forearm, radii: [FOREARM[0] * arm, FOREARM[1] * arm], rotation: turn.toArray() } };
}
/** The date's window, at three: its middle, its width and its height. */
const DATE_WINDOW = [0.0116, 0.003, 0.0023];

/** Geometries as one, without indices: positions, normals and texture places. */
function mergeGeometries(THREE, geometries) {
  const parts = geometries.map((geometry) => (geometry.index ? geometry.toNonIndexed() : geometry));
  const count = parts.reduce((sum, part) => sum + part.getAttribute('position').count, 0);
  const merged = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]]) {
    const array = new Float32Array(count * size);
    let at = 0;
    for (const part of parts) {
      const length = part.getAttribute('position').count * size;
      const attribute = part.getAttribute(name);
      if (attribute) array.set(attribute.array.subarray(0, length), at);
      at += length;
    }
    merged.setAttribute(name, new THREE.BufferAttribute(array, size));
  }
  return merged;
}

/** A shape drawn in x and y and extruded along z, laid so that its x goes along `x`, its y along `y` and its depth along x times y. */
function laid(THREE, geometry, x, y) {
  const z = new THREE.Vector3().crossVectors(x, y);
  return geometry.applyMatrix4(new THREE.Matrix4().makeBasis(x, y, z));
}

/** A rounded rectangle `w` by `h` about (cx, cy), its corners of radius `r`, as a shape or added to `path`. */
function roundedRect(THREE, cx, cy, w, h, r, path = new THREE.Shape()) {
  const [x0, y0, x1, y1] = [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2];
  path.moveTo(x0 + r, y0);
  path.lineTo(x1 - r, y0);
  path.quadraticCurveTo(x1, y0, x1, y0 + r);
  path.lineTo(x1, y1 - r);
  path.quadraticCurveTo(x1, y1, x1 - r, y1);
  path.lineTo(x0 + r, y1);
  path.quadraticCurveTo(x0, y1, x0, y1 - r);
  path.lineTo(x0, y0 + r);
  path.quadraticCurveTo(x0, y0, x0 + r, y0);
  return path;
}

/** The case turned on a lathe: its satin middle and back, and its polished bezel with the ring inside it down to the dial. */
function caseGeometries(THREE) {
  const lathe = (points) => {
    const geometry = new THREE.LatheGeometry(points.map(([r, h]) => new THREE.Vector2(r, h)), 112);
    geometry.rotateX(Math.PI / 2);
    return geometry;
  };
  const middle = lathe([
    [0, -0.0041], [0.0125, -0.0041], [0.016, -0.0039], [0.0178, -0.0035], [0.0189, -0.0029],
    [0.0195, -0.002], [0.0197, -0.0008], [0.0197, 0.0004], [0.0195, 0.0011],
  ]);
  const bezel = lathe([
    [0.0195, 0.0011], [0.0193, 0.0018], [0.0189, 0.0025], [0.0183, 0.0031], [0.0176, 0.0035],
    [0.017, 0.0037], [0.0167, 0.0036], [0.0165, 0.0031], [DIAL_RADIUS, DIAL_Z],
  ]);
  return { middle, bezel };
}

/** The four lugs, curving down from the case to the strap. */
function lugsGeometries(THREE) {
  const side = new THREE.Shape();
  side.moveTo(0.015, 0.001);
  side.lineTo(0.018, 0.001);
  side.bezierCurveTo(0.0205, 0.0011, 0.0228, 0.0006, 0.0241, -0.0006);
  side.quadraticCurveTo(0.0249, -0.0016, 0.0244, -0.0029);
  side.lineTo(0.0236, -0.0037);
  side.bezierCurveTo(0.0222, -0.0036, 0.0205, -0.0031, 0.0186, -0.0031);
  side.lineTo(0.015, -0.0028);
  side.closePath();
  const width = 0.0016;
  const lugs = [];
  for (const across of [-1, 1]) {
    for (const end of [-1, 1]) {
      const lug = new THREE.ExtrudeGeometry(side, { depth: width, bevelEnabled: true, bevelThickness: 0.0003, bevelSize: 0.00025, bevelSegments: 3, curveSegments: 10 });
      lug.translate(0, 0, -width / 2);
      laid(THREE, lug, new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1));
      lug.translate(across * 0.0103, 0, 0);
      if (end < 0) lug.rotateZ(Math.PI);
      lugs.push(lug);
    }
  }
  return lugs;
}

/** The crown at three: fluted, on its stem. */
function crownGeometry(THREE) {
  const flutes = 22;
  const outline = new THREE.Shape();
  const steps = flutes * 4;
  for (let i = 0; i <= steps; i += 1) {
    const a = (i / steps) * Math.PI * 2;
    const r = 0.0022 - 0.00017 * (0.5 + 0.5 * Math.cos(a * flutes));
    if (i === 0) outline.moveTo(r * Math.cos(a), r * Math.sin(a));
    else outline.lineTo(r * Math.cos(a), r * Math.sin(a));
  }
  const crown = new THREE.ExtrudeGeometry(outline, { depth: 0.0021, bevelEnabled: true, bevelThickness: 0.0003, bevelSize: 0.0002, bevelSegments: 3, curveSegments: 4 });
  laid(THREE, crown, new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1));
  crown.translate(0.0206, 0, -0.0009);
  const stem = new THREE.CylinderGeometry(0.001, 0.001, 0.0016, 24);
  stem.rotateZ(Math.PI / 2);
  stem.translate(0.02, 0, -0.0009);
  return mergeGeometries(THREE, [crown, stem]);
}

/** The amethyst in the end of the crown. */
function stoneGeometry(THREE) {
  const r = 0.00125;
  const open = 1.0;
  const stone = new THREE.SphereGeometry(r, 24, 10, 0, Math.PI * 2, 0, open);
  stone.rotateZ(-Math.PI / 2);
  stone.translate(0.0206 + 0.0021 + 0.0003 - r * Math.cos(open) - 0.00005, 0, -0.0009);
  return stone;
}

/** The dial: a disc with the date's window cut out, its texture laid flat across it. */
function dialGeometry(THREE) {
  const disc = new THREE.Shape();
  disc.absarc(0, 0, DIAL_RADIUS, 0, Math.PI * 2, false);
  const [x, width, height] = DATE_WINDOW;
  disc.holes.push(roundedRect(THREE, x, 0, width, height, 0.0002, new THREE.Path()));
  const geometry = new THREE.ShapeGeometry(disc, 96);
  const position = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i += 1) uv.setXY(i, position.getX(i) / (2 * DIAL_RADIUS) + 0.5, position.getY(i) / (2 * DIAL_RADIUS) + 0.5);
  geometry.translate(0, 0, DIAL_Z);
  return geometry;
}

/** What is applied to the dial in gold: the hour markers (two at twelve, the date at three), the site's mark and the date's frame. */
function appliedGeometry(THREE) {
  const raised = { depth: 0.00022, bevelEnabled: true, bevelThickness: 0.00006, bevelSize: 0.00006, bevelSegments: 2, curveSegments: 6 };
  const parts = [];
  const bar = (width, from, to, shift = 0) => {
    const shape = new THREE.Shape();
    shape.moveTo(shift - width / 2, from);
    shape.lineTo(shift + width / 2, from);
    shape.lineTo(shift + width / 2, to);
    shape.lineTo(shift - width / 2, to);
    shape.closePath();
    return new THREE.ExtrudeGeometry(shape, raised);
  };
  for (let hour = 0; hour < 12; hour += 1) {
    if (hour === 3) continue;
    const pieces = hour === 0
      ? [bar(0.00078, 0.0103, 0.0141, -0.00068), bar(0.00078, 0.0103, 0.0141, 0.00068)]
      : [bar(0.00105, 0.0107, 0.0141)];
    for (const piece of pieces) {
      piece.rotateZ(-(hour / 12) * Math.PI * 2);
      parts.push(piece);
    }
  }
  // The site's mark, a U as on its icon, under twelve.
  const k = 0.0021 / 150;
  const mark = new THREE.Shape();
  [[-52, 75], [-52, -75], [52, -75], [52, 75], [20, 75], [20, -43], [-20, -43], [-20, 75]].forEach(([x, y], i) => {
    if (i === 0) mark.moveTo(x * k, 0.0083 + y * k);
    else mark.lineTo(x * k, 0.0083 + y * k);
  });
  mark.closePath();
  parts.push(new THREE.ExtrudeGeometry(mark, raised));
  // The date's frame.
  const [x, width, height] = DATE_WINDOW;
  const frame = roundedRect(THREE, x, 0, width + 0.0006, height + 0.0006, 0.0004);
  frame.holes.push(roundedRect(THREE, x, 0, width, height, 0.0002, new THREE.Path()));
  parts.push(new THREE.ExtrudeGeometry(frame, raised));
  const applied = mergeGeometries(THREE, parts);
  applied.translate(0, 0, DIAL_Z + 0.00006);
  return applied;
}

/**
 * A dauphine hand, `length` from the middle to its tip and `width` at its
 * widest, with a ridge down its middle so that each side has two facets
 * that catch the light apart, and a hub of radius `hub`.
 */
function dauphineGeometry(THREE, length, width, tail, hub) {
  const ridge = 0.00016;
  const thick = 0.0001;
  const widest = length * 0.17;
  const c = [0, -tail, ridge * 0.4];
  const l = [-width / 2, widest, 0];
  const r = [width / 2, widest, 0];
  const m = [0, widest, ridge];
  const t = [0, length, 0];
  const down = (p) => [p[0], p[1], -thick];
  const triangles = [
    [c, m, l], [l, m, t], [c, r, m], [m, r, t],
    [down(c), down(l), down(t)], [down(c), down(t), down(r)],
  ];
  // The sides, round the outline.
  const outline = [c, l, t, r];
  for (let i = 0; i < 4; i += 1) {
    const [a, b] = [outline[i], outline[(i + 1) % 4]];
    triangles.push([a, b, down(a)], [b, down(b), down(a)]);
  }
  const blade = new THREE.BufferGeometry();
  blade.setAttribute('position', new THREE.Float32BufferAttribute(triangles.flat(2), 3));
  blade.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(triangles.length * 6).fill(0), 2));
  blade.computeVertexNormals();
  const ring = new THREE.CylinderGeometry(hub, hub, 0.0003, 28);
  ring.rotateX(Math.PI / 2);
  ring.translate(0, 0, -0.00005);
  return mergeGeometries(THREE, [blade, ring]);
}

/** The seconds hand: a needle with a ring for a counterweight. */
function secondsGeometry(THREE) {
  // From the counterweight's ring to the minute track.
  const needle = new THREE.BoxGeometry(0.00026, 0.0154 + 0.0023, 0.0001);
  needle.translate(0, (0.0154 - 0.0023) / 2, 0);
  const weight = new THREE.TorusGeometry(0.00072, 0.0002, 10, 32);
  weight.translate(0, -0.0031, 0);
  const hub = new THREE.CylinderGeometry(0.0006, 0.0006, 0.00022, 24);
  hub.rotateX(Math.PI / 2);
  return mergeGeometries(THREE, [needle, weight, hub]);
}

/** The cap over the hands' middle. */
function capGeometry(THREE) {
  const cap = new THREE.SphereGeometry(0.00068, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  cap.rotateX(Math.PI / 2);
  return cap;
}

/** The crystal: a shallow dome on the bezel. */
function crystalGeometry(THREE) {
  const [rim, base, dome] = CRYSTAL;
  const radius = (rim * rim + dome * dome) / (2 * dome);
  const crystal = new THREE.SphereGeometry(radius, 96, 6, 0, Math.PI * 2, 0, Math.asin(rim / radius));
  crystal.rotateX(Math.PI / 2);
  crystal.translate(0, 0, base + dome - radius);
  return crystal;
}

/**
 * The strap's inner side, in the hand's x and z: from the case on one side,
 * flat at first, bending down round the forearm (an ellipse just outside
 * the hider's), round the inside of the wrist, and back up to the case on
 * the other side. Each point with the way out from the wrist there, the
 * way along the strap, and how far along the strap it is.
 */
function strapLine(arm) {
  const [a, b] = [FOREARM[0] * arm + STRAP_OFF, FOREARM[1] * arm + STRAP_OFF];
  const end = strapEnd(arm);
  const on = (t) => [a * Math.cos(t), b * Math.sin(t)];
  const along = (t) => {
    const [x, z] = [-a * Math.sin(t), b * Math.cos(t)];
    const n = Math.hypot(x, z);
    return [x / n, z / n];
  };
  // Where the strap meets the forearm, 20 degrees round from either side.
  const meet = (20 * Math.PI) / 180;
  const [tFrom, tTo] = [-meet, Math.PI + meet];
  const bezier = (p0, c1, c2, p1, u) => [0, 1].map((k) => {
    const v = 1 - u;
    return v * v * v * p0[k] + 3 * v * v * u * c1[k] + 3 * v * u * u * c2[k] + u * u * u * p1[k];
  });
  // From the case (u = 0) towards the forearm, `count` points, the forearm's own left out.
  const bend = (sign, count) => {
    const p0 = [sign * end[0], end[1]];
    const t = sign > 0 ? tFrom : tTo;
    const p1 = on(t);
    const way = along(t);
    // Arriving at the forearm the way the strap goes on round it.
    const into = sign > 0 ? way : [-way[0], -way[1]];
    const c1 = [p0[0] + sign * 0.004, p0[1]];
    const c2 = [p1[0] - into[0] * 0.006, p1[1] - into[1] * 0.006];
    const out = [];
    for (let i = 0; i < count; i += 1) out.push(bezier(p0, c1, c2, p1, i / count));
    return out;
  };
  const points = [...bend(1, 14)];
  const arc = 100;
  for (let i = 0; i <= arc; i += 1) points.push(on(tFrom + ((tTo - tFrom) * i) / arc));
  points.push(...bend(-1, 14).reverse());
  const line = [];
  let length = 0;
  for (let i = 0; i < points.length; i += 1) {
    const [before, after] = [points[Math.max(0, i - 1)], points[Math.min(points.length - 1, i + 1)]];
    const [dx, dz] = [after[0] - before[0], after[1] - before[1]];
    const n = Math.hypot(dx, dz) || 1;
    // Square to the line, away from the forearm's middle.
    let out = [dz / n, -dx / n];
    if (out[0] * points[i][0] + out[1] * points[i][1] < 0) out = [-out[0], -out[1]];
    if (i > 0) length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    line.push({ at: points[i], out, length, way: [dx / n, dz / n] });
  }
  return line;
}

/**
 * The strap as two meshes, its alligator top and the rest (its rolled
 * edges, its underside and its ends), and where on it the buckle and the
 * keeper go. Padded and 18 mm wide at the case, flat and 16 mm wide at the
 * buckle.
 */
function strapGeometries(THREE, arm) {
  const line = strapLine(arm);
  const total = line[line.length - 1].length;
  const shape = (s) => {
    const nearBuckle = 1 - Math.min(1, Math.abs(s - total / 2) / (total / 2));
    const taper = smoothstep(0.25, 0.95, nearBuckle);
    return { width: 0.018 - 0.002 * taper, middle: 0.0034 - 0.001 * taper, edge: 0.0023 };
  };
  const across = 16;
  const round = 6;
  const top = { positions: [], uvs: [], index: [] };
  const rest = { positions: [], uvs: [], index: [] };
  const restRing = 2 * round + 4;
  const point = (p, w, h) => [p.at[0] + p.out[0] * h, STRAP_AT + w, p.at[1] + p.out[1] * h];
  for (const p of line) {
    const { width, middle, edge } = shape(p.length);
    const inner = width / 2 - edge / 2;
    for (let k = 0; k <= across; k += 1) {
      const q = (k / across) * 2 - 1;
      const h = edge + (middle - edge) * (1 - Math.abs(q) ** 2.6);
      top.positions.push(...point(p, q * inner, h));
      top.uvs.push(p.length / 0.072, (q + 1) / 2);
    }
    // From the top's far edge round that edge, along the underside, and round the near edge back up.
    const ring = [];
    for (let k = 0; k <= round; k += 1) {
      const a = Math.PI / 2 - (k / round) * Math.PI;
      ring.push([inner + (edge / 2) * Math.cos(a), edge / 2 + (edge / 2) * Math.sin(a)]);
    }
    ring.push([inner * 0.4, 0], [-inner * 0.4, 0]);
    for (let k = 0; k <= round; k += 1) {
      const a = -Math.PI / 2 - (k / round) * Math.PI;
      ring.push([-inner + (edge / 2) * Math.cos(a), edge / 2 + (edge / 2) * Math.sin(a)]);
    }
    for (const [w, h] of ring) {
      rest.positions.push(...point(p, w, h));
      rest.uvs.push(0, 0);
    }
  }
  // Facing out of the strap.
  const grid = (mesh, width) => {
    for (let i = 0; i < line.length - 1; i += 1) {
      for (let k = 0; k < width - 1; k += 1) {
        const p = i * width + k;
        const q = p + width;
        mesh.index.push(p, p + 1, q, p + 1, q + 1, q);
      }
    }
  };
  grid(top, across + 1);
  grid(rest, restRing);
  // The ends, closed against the case: a fan round each end's outline, facing out of the strap.
  for (const i of [0, line.length - 1]) {
    const p = line[i];
    const { middle, edge } = shape(p.length);
    const middlePoint = rest.positions.length / 3;
    rest.positions.push(...point(p, 0, (middle + edge) / 4));
    rest.uvs.push(0, 0);
    const start = rest.positions.length / 3;
    for (let k = 0; k <= across; k += 1) {
      const v = i * (across + 1) + k;
      rest.positions.push(top.positions[v * 3], top.positions[v * 3 + 1], top.positions[v * 3 + 2]);
      rest.uvs.push(0, 0);
    }
    for (let k = 0; k < restRing; k += 1) {
      const v = i * restRing + k;
      rest.positions.push(rest.positions[v * 3], rest.positions[v * 3 + 1], rest.positions[v * 3 + 2]);
      rest.uvs.push(0, 0);
    }
    const loop = [];
    for (let k = 0; k <= across + restRing; k += 1) loop.push(start + k);
    loop.push(start);
    for (let k = 0; k < loop.length - 1; k += 1) {
      if (i === 0) rest.index.push(middlePoint, loop[k + 1], loop[k]);
      else rest.index.push(middlePoint, loop[k], loop[k + 1]);
    }
  }
  const make = (mesh) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(mesh.positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(mesh.uvs, 2));
    geometry.setIndex(mesh.index);
    geometry.computeVertexNormals();
    return geometry;
  };
  // Where something sits on the strap, `from` along it from the middle of the inside of the wrist.
  const onTop = (from) => {
    const s = total / 2 + from;
    let i = 0;
    while (i < line.length - 2 && line[i + 1].length < s) i += 1;
    const p = line[i];
    const { width, middle, edge } = shape(s);
    return {
      at: new THREE.Vector3(...point(p, 0, 0)),
      out: new THREE.Vector3(p.out[0], 0, p.out[1]),
      thick: edge + (middle - edge) * 0.5,
      width,
    };
  };
  return { top: make(top), rest: make(rest), buckle: onTop(0.004), keeper: onTop(-0.0105) };
}

/** The buckle: a rounded gold frame across the strap with its tongue, laid on the strap where `place` says. */
function buckleGeometry(THREE, place) {
  const width = place.width + 0.0022;
  const frame = roundedRect(THREE, 0, 0, 0.0078, width, 0.0016);
  frame.holes.push(roundedRect(THREE, 0, 0, 0.0049, width - 0.0028, 0.0008, new THREE.Path()));
  const ring = new THREE.ExtrudeGeometry(frame, { depth: 0.0009, bevelEnabled: true, bevelThickness: 0.0003, bevelSize: 0.0003, bevelSegments: 3, curveSegments: 10 });
  const tongue = new THREE.BoxGeometry(0.0074, 0.0008, 0.0006);
  tongue.translate(0, 0, 0.0012);
  const buckle = mergeGeometries(THREE, [ring, tongue]);
  const y = new THREE.Vector3(0, 1, 0);
  const x = new THREE.Vector3().crossVectors(y, place.out);
  buckle.applyMatrix4(new THREE.Matrix4().makeBasis(x, y, place.out));
  buckle.translate(...place.at.clone().addScaledVector(place.out, place.thick + 0.0003).toArray());
  return buckle;
}

/** The keeper: a loop of plain leather round the strap. */
function keeperGeometry(THREE, place) {
  const [w, t] = [place.width, place.thick];
  const loop = roundedRect(THREE, 0, t / 2, w + 0.0014, t + 0.0014, 0.0008);
  loop.holes.push(roundedRect(THREE, 0, t / 2, w + 0.0002, t + 0.0002, 0.0004, new THREE.Path()));
  const keeper = new THREE.ExtrudeGeometry(loop, { depth: 0.0055, bevelEnabled: true, bevelThickness: 0.0002, bevelSize: 0.00015, bevelSegments: 2, curveSegments: 8 });
  keeper.translate(0, 0, -0.00275);
  const y = new THREE.Vector3(0, 1, 0);
  keeper.applyMatrix4(new THREE.Matrix4().makeBasis(y, place.out, new THREE.Vector3().crossVectors(y, place.out)));
  keeper.translate(...place.at.toArray());
  return keeper;
}

/** The shadow the watch casts on the skin: a sleeve just outside the hider's forearm, dark only where the strap and the case are near. */
function sleeveGeometry(THREE, arm) {
  const [a, b] = [FOREARM[0] * arm + SHADOW_OFF, FOREARM[1] * arm + SHADOW_OFF];
  const [low, high] = [STRAP_AT - 0.03, -0.002];
  const around = 96;
  const positions = [];
  const normals = [];
  const uvs = [];
  const index = [];
  for (let i = 0; i <= around; i += 1) {
    const t = (i / around) * Math.PI * 2;
    const n = Math.hypot(Math.cos(t) / a, Math.sin(t) / b);
    for (const [j, y] of [[0, low], [1, high]]) {
      positions.push(a * Math.cos(t), y, b * Math.sin(t));
      normals.push(Math.cos(t) / a / n, 0, Math.sin(t) / b / n);
      uvs.push(i / around, j);
    }
  }
  // Facing out from the forearm.
  for (let i = 0; i < around; i += 1) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  return { geometry, low, high };
}

/** The dial's face: aubergine, lighter in the middle and darkening towards the edge, its minutes and the site's name printed in gold. */
function dialFace(g, size) {
  const c = size / 2;
  const face = g.createRadialGradient(c, c, 0, c, c, c);
  face.addColorStop(0, '#6b44a8');
  face.addColorStop(0.45, '#4a2a80');
  face.addColorStop(0.8, '#2a1550');
  face.addColorStop(1, '#12081f');
  g.fillStyle = face;
  g.fillRect(0, 0, size, size);
  g.translate(c, c);
  // The brushing: fine lines out from the middle.
  g.lineWidth = 1;
  for (let i = 0; i < 720; i += 1) {
    const a = (i / 720) * Math.PI * 2;
    g.strokeStyle = i % 2 ? 'rgba(255, 255, 255, 0.025)' : 'rgba(0, 0, 0, 0.03)';
    g.beginPath();
    g.moveTo(Math.sin(a) * c * 0.06, -Math.cos(a) * c * 0.06);
    g.lineTo(Math.sin(a) * c, -Math.cos(a) * c);
    g.stroke();
  }
  // The minutes round the edge, as a railway track.
  const gold = 'rgba(236, 214, 160, 0.92)';
  g.strokeStyle = gold;
  g.lineWidth = size * 0.0022;
  for (const r of [0.915, 0.975]) {
    g.beginPath();
    g.arc(0, 0, c * r, 0, Math.PI * 2);
    g.stroke();
  }
  for (let i = 0; i < 60; i += 1) {
    const a = (i / 60) * Math.PI * 2;
    g.lineWidth = size * (i % 5 === 0 ? 0.0055 : 0.0026);
    g.beginPath();
    g.moveTo(Math.sin(a) * c * 0.915, -Math.cos(a) * c * 0.915);
    g.lineTo(Math.sin(a) * c * 0.975, -Math.cos(a) * c * 0.975);
    g.stroke();
  }
  // The site's name under its mark, letter by letter, spaced.
  g.fillStyle = gold;
  g.font = `600 ${Math.round(size * 0.04)}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const letters = 'QUAR';
  const step = size * 0.034;
  for (let i = 0; i < letters.length; i += 1) g.fillText(letters[i], (i - (letters.length - 1) / 2) * step, -c * 0.355);
}

/**
 * Which way the dial's sunburst brushing makes it rough, at each point:
 * round the middle, square to the lines out from it, so that a light
 * catches it in a bar through the middle that turns as the wrist turns.
 */
function sunburst(g, size) {
  const image = g.createImageData(size, size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (x + 0.5) / size - 0.5;
      const dy = 0.5 - (y + 0.5) / size;
      const r = Math.hypot(dx, dy) || 1;
      const i = (y * size + x) * 4;
      image.data[i] = Math.round(((-dy / r) * 0.5 + 0.5) * 255);
      image.data[i + 1] = Math.round(((dx / r) * 0.5 + 0.5) * 255);
      image.data[i + 2] = Math.round(smoothstep(0, 0.04, r) * 255);
      image.data[i + 3] = 255;
    }
  }
  g.putImageData(image, 0, 0);
}

/**
 * The strap's alligator: a column of large scales down the middle, smaller
 * ones towards the edges, each column's scales of their own lengths (so the
 * rows do not line up), a smooth border with a row of stitches along each
 * edge. Its colour, how rough it is and its relief, as three textures that
 * repeat along the strap.
 */
function alligator(THREE) {
  const [w, h] = [1024, 256];
  const height = new Float32Array(w * h).fill(0.55);
  const tint = new Float32Array(w * h);
  const kind = new Uint8Array(w * h); // 0 border, 1 scale, 2 stitch
  const random = seeded(11);
  const columns = [[0.105, 0.19, 22], [0.19, 0.335, 34], [0.335, 0.665, 54], [0.665, 0.81, 34], [0.81, 0.895, 22]];
  for (const [from, to, typical] of columns) {
    const lengths = [];
    let sum = 0;
    while (sum < w) {
      const length = typical * (0.72 + 0.56 * random());
      lengths.push(length);
      sum += length;
    }
    const fit = w / sum;
    let u = random() * typical;
    const [v0, v1] = [from * h, to * h];
    for (const length of lengths) {
      const l = length * fit;
      const [cx, cy, hx, hy] = [u + l / 2, (v0 + v1) / 2, l / 2, (v1 - v0) / 2];
      const corner = Math.min(hx, hy) * 0.45;
      const lift = 0.85 + 0.15 * random();
      const lean = (random() - 0.5) * 0.25;
      const shade = random() * 2 - 1;
      for (let y = Math.floor(v0); y < Math.ceil(v1); y += 1) {
        for (let xx = Math.floor(u); xx < Math.ceil(u + l); xx += 1) {
          const px = xx + 0.5;
          const py = y + 0.5;
          if (px < u || px >= u + l || py < v0 || py >= v1) continue;
          const x = ((xx % w) + w) % w;
          const qx = Math.abs(px - cx) - (hx - corner);
          const qy = Math.abs(py - cy) - (hy - corner);
          const inside = -(Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - corner);
          const at = y * w + x;
          height[at] = smoothstep(1.6, 9, inside) ** 0.7 * lift * (1 + lean * ((px - cx) / hx));
          tint[at] = shade;
          kind[at] = 1;
        }
      }
      u += l;
    }
  }
  // The stitches, slanted, a little proud of the border.
  const period = w / 34;
  for (const row of [0.052 * h, 0.948 * h]) {
    for (let s = 0; s < 34; s += 1) {
      const x0 = s * period;
      for (let y = Math.floor(row - 4); y <= Math.ceil(row + 4); y += 1) {
        for (let xx = Math.floor(x0); xx < Math.ceil(x0 + period * 0.68); xx += 1) {
          const along = (xx + 0.5 - x0) / (period * 0.68);
          const centre = row + (along - 0.5) * 3;
          const d = Math.abs(y + 0.5 - centre);
          if (d > 2.6 || along < 0 || along > 1) continue;
          const at = y * w + (((xx % w) + w) % w);
          height[at] = 0.55 + 0.4 * (1 - (d / 2.6) ** 2) * Math.sin(Math.PI * along) ** 0.5;
          kind[at] = 2;
        }
      }
    }
  }
  const colour = canvasTexture(THREE, w, h, (g) => {
    const image = g.createImageData(w, h);
    for (let i = 0; i < w * h; i += 1) {
      let rgb;
      if (kind[i] === 2) rgb = [164, 134, 176];
      else if (kind[i] === 1) {
        const s = height[i];
        const shade = 1 + tint[i] * 0.07;
        rgb = [22 + 40 * s, 9 + 16 * s, 22 + 38 * s].map((v) => v * shade);
      } else rgb = [50, 22, 50];
      // Darker towards the edges, where the edge's paint comes over.
      const y = Math.floor(i / w);
      const dark = 0.55 + 0.45 * smoothstep(0, 0.03, Math.min(y, h - 1 - y) / h);
      image.data.set([rgb[0] * dark, rgb[1] * dark, rgb[2] * dark, 255], i * 4);
    }
    g.putImageData(image, 0, 0);
  });
  const rough = canvasTexture(THREE, w, h, (g) => {
    const image = g.createImageData(w, h);
    for (let i = 0; i < w * h; i += 1) {
      const v = Math.round((kind[i] === 2 ? 0.75 : kind[i] === 1 ? 0.82 - 0.46 * height[i] : 0.5) * 255);
      image.data.set([v, v, v, 255], i * 4);
    }
    g.putImageData(image, 0, 0);
  }, true);
  const relief = canvasTexture(THREE, w, h, (g) => {
    const image = g.createImageData(w, h);
    const k = 3.2;
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const at = (dx, dy) => height[Math.min(h - 1, Math.max(0, y + dy)) * w + ((x + dx + w) % w)];
        const du = (at(1, 0) - at(-1, 0)) / 2;
        const dv = (at(0, 1) - at(0, -1)) / 2;
        const n = [-k * du, k * dv, 1];
        const length = Math.hypot(...n);
        image.data.set([(n[0] / length) * 127.5 + 127.5, (n[1] / length) * 127.5 + 127.5, (n[2] / length) * 127.5 + 127.5, 255], (y * w + x) * 4);
      }
    }
    g.putImageData(image, 0, 0);
  }, true);
  for (const made of [colour, rough, relief]) made.wrapS = THREE.RepeatWrapping;
  return { colour, rough, relief };
}

/** The shadow on the skin: under and beside the strap, and about the case on the back of the wrist. */
function shadowPicture(low, high, arm) {
  return (g, w, h) => {
    const image = g.createImageData(w, h);
    const [a, b] = [FOREARM[0] * arm + SHADOW_OFF, FOREARM[1] * arm + SHADOW_OFF];
    for (let py = 0; py < h; py += 1) {
      const y = low + (1 - (py + 0.5) / h) * (high - low);
      const strap = 0.46 * (1 - smoothstep(0.0072, 0.0135, Math.abs(y - STRAP_AT)));
      const fade = 1 - smoothstep(-0.008, -0.002, y);
      for (let px = 0; px < w; px += 1) {
        const t = ((px + 0.5) / w) * Math.PI * 2;
        const [x, z] = [a * Math.cos(t), b * Math.sin(t)];
        const back = smoothstep(0.1, 0.5, -z / b);
        const under = 0.58 * (1 - smoothstep(0.0165, 0.0275, Math.hypot(x, y - STRAP_AT))) * back;
        image.data.set([18, 8, 6, Math.round(Math.max(strap, under) * fade * 255)], (py * w + px) * 4);
      }
    }
    g.putImageData(image, 0, 0);
  };
}

/**
 * The shadow's drawing: its picture, faded where the sleeve is seen edge on
 * (at the forearm's outline it would otherwise darken the air beside an arm
 * a little thinner than the hider's).
 */
const SHADOW_VERTEX = `
  varying vec2 vUv;
  varying float vFacing;
  void main() {
    vUv = uv;
    vec4 at = modelViewMatrix * vec4(position, 1.0);
    vFacing = abs(dot(normalize(normalMatrix * normal), normalize(-at.xyz)));
    gl_Position = projectionMatrix * at;
  }
`;

const SHADOW_FRAGMENT = `
  uniform sampler2D map;
  varying vec2 vUv;
  varying float vFacing;
  void main() {
    vec4 shade = texture2D(map, vUv);
    gl_FragColor = vec4(shade.rgb, shade.a * smoothstep(0.4, 0.75, vFacing));
  }
`;

/** The date, in its window: a cream wheel with the day in dark violet. */
function datePicture(day) {
  return (g, w, h) => {
    g.fillStyle = '#f2ecdf';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#2a1650';
    g.font = `600 ${Math.round(h * 0.7)}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(day), w / 2, h * 0.54);
  };
}

/** What both watches are made of, made once. */
let kit = null;

function watchKit(THREE) {
  if (kit && kit.THREE === THREE) return kit;
  const polished = new THREE.MeshStandardMaterial({ color: 0xf7c873, metalness: 1, roughness: 0.13 });
  const satin = new THREE.MeshStandardMaterial({ color: 0xebbd6c, metalness: 1, roughness: 0.34 });
  const leather = alligator(THREE);
  const strap = new THREE.MeshStandardMaterial({
    map: leather.colour, roughnessMap: leather.rough, normalMap: leather.relief,
    roughness: 1, metalness: 0, side: THREE.DoubleSide,
  });
  const edge = new THREE.MeshStandardMaterial({ color: 0x24102a, roughness: 0.42, metalness: 0, side: THREE.DoubleSide });
  const dial = new THREE.MeshPhysicalMaterial({
    map: canvasTexture(THREE, 1024, 1024, dialFace),
    metalness: 0.55, roughness: 0.32,
    anisotropy: 0.9, anisotropyMap: canvasTexture(THREE, 256, 256, sunburst, true),
    clearcoat: 0.6, clearcoatRoughness: 0.06,
  });
  const seconds = new THREE.MeshStandardMaterial({ color: 0xcdb2f5, metalness: 0.85, roughness: 0.22 });
  const stone = new THREE.MeshPhysicalMaterial({ color: 0x7b3fe4, roughness: 0.05, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03, ior: 1.54, emissive: 0x1d0a3d });
  const crystal = new THREE.MeshPhysicalMaterial({
    color: 0x000000, metalness: 0, roughness: 0.03, ior: 1.77,
    iridescence: 0.35, iridescenceIOR: 1.35, iridescenceThicknessMinimum: 180, iridescenceThicknessMaximum: 360,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  let shownDay = new Date().getDate();
  const dateTexture = canvasTexture(THREE, 128, 96, datePicture(shownDay));
  const date = new THREE.MeshStandardMaterial({ map: dateTexture, roughness: 0.5, metalness: 0 });
  const { middle, bezel } = caseGeometries(THREE);
  const [x, width, height] = DATE_WINDOW;
  const wheel = new THREE.PlaneGeometry(width + 0.0004, height + 0.0004);
  wheel.translate(x, 0, DIAL_Z - 0.00025);
  kit = {
    THREE,
    materials: { polished, satin, strap, edge, dial, seconds, stone, crystal, date },
    geometries: {
      middle,
      polished: mergeGeometries(THREE, [bezel, ...lugsGeometries(THREE), crownGeometry(THREE), appliedGeometry(THREE)]),
      stone: stoneGeometry(THREE),
      dial: dialGeometry(THREE),
      wheel,
      hour: dauphineGeometry(THREE, 0.0092, 0.0018, 0.0016, 0.0011),
      minute: dauphineGeometry(THREE, 0.0141, 0.00135, 0.0018, 0.0009),
      seconds: secondsGeometry(THREE),
      cap: capGeometry(THREE),
      crystal: crystalGeometry(THREE),
    },
    /** The date in the window, drawn again when the day changes. */
    showDate(day) {
      if (day === shownDay) return;
      shownDay = day;
      const canvas = Object.assign(document.createElement('canvas'), { width: 128, height: 96 });
      datePicture(day)(canvas.getContext('2d'), 128, 96);
      repainted(dateTexture, canvas);
    },
  };
  return kit;
}

/**
 * The strap, its buckle and keeper, and the shadow on the skin, for a
 * forearm `arm` times as wide (and thick) as an average one: made again
 * for each hand, once its arm is known. The case is the same on every arm.
 */
function strapFor(THREE, arm) {
  const parts = strapGeometries(THREE, arm);
  const { geometry: sleeve, low, high } = sleeveGeometry(THREE, arm);
  const shadow = new THREE.ShaderMaterial({
    uniforms: { map: { value: canvasTexture(THREE, 256, 128, shadowPicture(low, high, arm)) } },
    vertexShader: SHADOW_VERTEX,
    fragmentShader: SHADOW_FRAGMENT,
    transparent: true,
    depthWrite: false,
  });
  return {
    top: parts.top,
    rest: parts.rest,
    buckle: buckleGeometry(THREE, parts.buckle),
    keeper: keeperGeometry(THREE, parts.keeper),
    sleeve,
    shadow,
    dispose() {
      for (const geometry of [this.top, this.rest, this.buckle, this.keeper, this.sleeve]) geometry.dispose();
      shadow.uniforms.map.value.dispose();
      shadow.dispose();
    },
  };
}

/**
 * A watch for a wrist of `side`, showing the time: its strap round the
 * forearm behind the wrist, its face on the back of the wrist, twelve
 * across the wrist and three towards the hand (the crown towards the
 * fingers on a left wrist, as watches are worn). Keep it on the wrist
 * (`attach` at 'wrist'); `tick(date)` sets its hands and its date;
 * `fit(arm)` puts its strap round a forearm `arm` times as wide as an
 * average one, the case staying its own size. Everything but the outer
 * group (`object`) is in `turned`, which turns about the arm.
 */
function makeWatch(THREE, side) {
  const { materials, geometries } = watchKit(THREE);
  const watch = new THREE.Group();
  watch.name = `watch-${side}`;
  // The strap and the case turn about the arm together (see `roundTheArm`).
  const turned = new THREE.Group();
  watch.add(turned);
  const add = (parent, geometry, material, order = 0) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.renderOrder = order;
    parent.add(mesh);
    return mesh;
  };
  let fitted = 1;
  let strap = strapFor(THREE, fitted);
  const strapTop = add(turned, strap.top, materials.strap);
  const strapRest = add(turned, strap.rest, materials.edge);
  const buckle = add(turned, strap.buckle, materials.polished);
  const keeper = add(turned, strap.keeper, materials.edge);
  const shade = add(turned, strap.sleeve, strap.shadow, 1);

  // The head, on the back of the wrist (the hand's -z): its own +z out of the dial, +y to twelve, +x to three.
  const head = new THREE.Group();
  const twelve = side === 'left' ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(-1, 0, 0);
  const three = side === 'left' ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, -1, 0);
  head.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(three, twelve, new THREE.Vector3(0, 0, -1)));
  head.position.set(0, STRAP_AT, headZ(fitted));
  turned.add(head);
  add(head, geometries.middle, materials.satin);
  add(head, geometries.polished, materials.polished);
  add(head, geometries.stone, materials.stone);
  add(head, geometries.dial, materials.dial);
  add(head, geometries.wheel, materials.date);
  const hour = add(head, geometries.hour, materials.polished);
  hour.position.z = DIAL_Z + 0.0007;
  const minute = add(head, geometries.minute, materials.polished);
  minute.position.z = DIAL_Z + 0.001;
  const second = add(head, geometries.seconds, materials.seconds);
  second.position.z = DIAL_Z + 0.0013;
  const cap = add(head, geometries.cap, materials.polished);
  cap.position.z = DIAL_Z + 0.0014;
  add(head, geometries.crystal, materials.crystal, 2);

  const tick = (date) => {
    // Eight beats a second, as a mechanical watch's seconds hand sweeps.
    const seconds = date.getSeconds() + Math.floor(date.getMilliseconds() / 125) / 8;
    const minutes = date.getMinutes() + seconds / 60;
    const hours = (date.getHours() % 12) + minutes / 60;
    // Clockwise, seen from the dial's front.
    hour.rotation.z = -(hours / 12) * Math.PI * 2;
    minute.rotation.z = -(minutes / 60) * Math.PI * 2;
    second.rotation.z = -(seconds / 60) * Math.PI * 2;
    watchKit(THREE).showDate(date.getDate());
  };
  const fit = (arm) => {
    if (Math.abs(arm - fitted) < 1e-4) return;
    const old = strap;
    strap = strapFor(THREE, arm);
    strapTop.geometry = strap.top;
    strapRest.geometry = strap.rest;
    buckle.geometry = strap.buckle;
    keeper.geometry = strap.keeper;
    shade.geometry = strap.sleeve;
    shade.material = strap.shadow;
    old.dispose();
    fitted = arm;
    // The case on the back of this arm.
    head.position.z = headZ(arm);
  };
  return {
    object: watch,
    turned,
    tick,
    head,
    fit,
    /** How many times wider than an average arm the strap goes round. */
    get arm() {
      return fitted;
    },
  };
}

// ------------------------------------------------------------------ the flame

const FLAME_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const FLAME_FRAGMENT = `
  varying vec2 vUv;
  uniform float uTime;
  uniform float uStrength;
  uniform float uSeed;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p *= 2.03;
      a *= 0.5;
    }
    return v;
  }
  void main() {
    float y = vUv.y;
    float x = vUv.x - 0.5;
    float h = clamp((y - 0.06) / 0.94, 0.0, 1.0);
    // Turbulence rising through it, stronger towards the tip, and a sway.
    float n = fbm(vec2(x * 3.2 + uSeed, y * 2.6 - uTime * 2.4));
    x += (n - 0.5) * 0.3 * h;
    x += sin(uTime * 3.1 + y * 4.0 + uSeed) * 0.035 * h;
    // Round at its foot, drawn to a point at its tip.
    float width = 0.42 * pow(h, 0.38) * pow(1.0 - h, 0.9);
    float d = abs(x) / max(width, 0.001);
    float body = smoothstep(1.0, 0.5, d) * step(0.002, width);
    body *= smoothstep(1.0, 0.72, h + (n - 0.5) * 0.35);
    float core = smoothstep(0.8, 0.0, d) * smoothstep(0.9, 0.12, h);
    vec3 colour = mix(vec3(1.0, 0.32, 0.07), vec3(1.0, 0.74, 0.3), core);
    colour = mix(colour, vec3(1.0, 0.97, 0.86), core * core * 0.85);
    float blue = smoothstep(0.22, 0.0, h) * smoothstep(1.0, 0.25, d) * (1.0 - core);
    colour = mix(colour, vec3(0.38, 0.5, 1.0), blue * 0.75);
    float alpha = body * uStrength;
    gl_FragColor = vec4(colour * alpha, alpha);
  }`;

/**
 * A little flame, drawn on an upright card that keeps facing the camera,
 * with a glow about it and a warm light on the palm under it.
 */
/**
 * How a light is drawn (the flame, its glow, sparks): its colour, already
 * multiplied by its alpha, added to what is behind it, and the canvas's
 * alpha left as it is. The camera's picture shows through the page's
 * transparent canvas, and Three's additive blending adds to the canvas's
 * alpha as well, which darkened the picture under every spark by more than
 * the spark lit it.
 */
function asLight(THREE) {
  return {
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  };
}

function makeFlame(THREE, glow) {
  const object = new THREE.Group();
  object.name = 'flame';
  const uniforms = { uTime: { value: 0 }, uStrength: { value: 0 }, uSeed: { value: Math.random() * 10 } };
  const card = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.ShaderMaterial({
      uniforms, vertexShader: FLAME_VERTEX, fragmentShader: FLAME_FRAGMENT, side: THREE.DoubleSide, ...asLight(THREE),
    })
  );
  card.frustumCulled = false;
  object.add(card);
  const halo = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    // A glow, not a thing: never cut by the hand's hider, which bulges in front of it.
    new THREE.MeshBasicMaterial({ map: glow, color: 0xff9a40, opacity: 0, premultipliedAlpha: true, depthTest: false, ...asLight(THREE) })
  );
  halo.frustumCulled = false;
  object.add(halo);
  // The light it throws on the palm, kept on the palm.
  const palmLight = new THREE.Mesh(
    new THREE.CircleGeometry(0.05, 48),
    new THREE.MeshBasicMaterial({ map: glow, color: 0xff8a3a, opacity: 0, premultipliedAlpha: true, depthTest: false, ...asLight(THREE) })
  );
  palmLight.position.z = 0.0145;
  const onPalm = new THREE.Group();
  onPalm.name = 'flame-light';
  onPalm.add(palmLight);
  return { object, card, halo, uniforms, onPalm, palmLight };
}

// ------------------------------------------------------------------ sparks

const SPARK_VERTEX = `
  attribute vec3 tint;
  attribute vec4 life;
  uniform float uTime;
  uniform float uHalfHeight;
  varying vec3 vTint;
  varying float vAlpha;
  varying float vGlow;
  void main() {
    // life: when it was made, how long it lasts, its size, how it fades (1 shines, 0 smoke).
    float age = (uTime - life.x) / life.y;
    vec4 seen = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * seen;
    float alive = step(0.0, age) * step(age, 1.0);
    float fade = pow(max(1.0 - age, 0.0), 1.5);
    vAlpha = alive * mix(0.45 * (1.0 - age) * smoothstep(0.0, 0.15, age), fade, life.w);
    vGlow = life.w;
    vTint = tint;
    float grows = mix(1.0 + 2.5 * age, 0.55 + 0.45 * fade, life.w);
    gl_PointSize = alive * life.z * grows * projectionMatrix[1][1] * uHalfHeight / max(-seen.z, 0.01);
  }`;

const SPARK_FRAGMENT = `
  varying vec3 vTint;
  varying float vAlpha;
  varying float vGlow;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    float soft = smoothstep(1.0, 0.0, r);
    float alpha = soft * soft * vAlpha;
    // A spark: a white-hot core in a glow of its colour. Smoke: its colour, see-through.
    float core = smoothstep(0.3, 0.0, r) * vGlow * vAlpha;
    gl_FragColor = vec4(vTint * alpha * (1.0 + vGlow) + core, alpha);
  }`;

/**
 * Specks that fly, fall and fade, made one at a time (`emit`) and moved in
 * every frame (`update`): sparks and embers that shine (drawn added to the
 * picture), or smoke. At most `most` at once; the oldest make way.
 */
class Specks {
  constructor(THREE, most, { shine = true } = {}) {
    this.most = most;
    this.next = 0;
    this.time = 0;
    this.position = new Float32Array(most * 3);
    this.velocity = new Float32Array(most * 3);
    this.tint = new Float32Array(most * 3);
    this.life = new Float32Array(most * 4);
    // How each is pulled (m/s² along the world's y) and slowed (a share a second).
    this.pull = new Float32Array(most);
    this.drag = new Float32Array(most);
    for (let i = 0; i < most; i += 1) this.life[i * 4] = -1e9;
    const geometry = new THREE.BufferGeometry();
    this.positions = new THREE.BufferAttribute(this.position, 3).setUsage(THREE.DynamicDrawUsage);
    this.tints = new THREE.BufferAttribute(this.tint, 3).setUsage(THREE.DynamicDrawUsage);
    this.lives = new THREE.BufferAttribute(this.life, 4).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', this.positions);
    geometry.setAttribute('tint', this.tints);
    geometry.setAttribute('life', this.lives);
    this.uniforms = { uTime: { value: 0 }, uHalfHeight: { value: 400 } };
    this.object = new THREE.Points(
      geometry,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms, vertexShader: SPARK_VERTEX, fragmentShader: SPARK_FRAGMENT,
        // Smoke over the picture as any see-through thing is, its colour already multiplied by its alpha.
        ...(shine ? asLight(THREE) : { transparent: true, depthWrite: false, blending: THREE.NormalBlending, premultipliedAlpha: true }),
      })
    );
    this.object.frustumCulled = false;
    this.colour = new THREE.Color();
    // The shader writes its colours to the picture as they are, so they are kept as given, not turned to linear light.
    this.asGiven = THREE.LinearSRGBColorSpace;
  }

  /** A speck at `at` going at `velocity` (m/s), of `colour`, `size` across (m), lasting `seconds`. */
  emit(at, velocity, colour, size, seconds, { pull = -0.9, drag = 1.4, shine = 1 } = {}) {
    const i = this.next;
    this.next = (this.next + 1) % this.most;
    this.position.set(at, i * 3);
    this.velocity.set(velocity, i * 3);
    this.colour.setHex(colour, this.asGiven);
    this.tint.set([this.colour.r, this.colour.g, this.colour.b], i * 3);
    this.life.set([this.time, seconds, size, shine], i * 4);
    this.pull[i] = pull;
    this.drag[i] = drag;
    this.changedTints = true;
  }

  /** Move them on by `dt` seconds; `halfHeight`: half the drawing's height in pixels. */
  update(dt, halfHeight) {
    this.time += dt;
    const { position, velocity, life, pull, drag } = this;
    for (let i = 0; i < this.most; i += 1) {
      const age = this.time - life[i * 4];
      if (age > life[i * 4 + 1]) continue;
      const slow = Math.max(0, 1 - drag[i] * dt);
      const k = i * 3;
      velocity[k] *= slow;
      velocity[k + 1] = velocity[k + 1] * slow + pull[i] * dt;
      velocity[k + 2] *= slow;
      position[k] += velocity[k] * dt;
      position[k + 1] += velocity[k + 1] * dt;
      position[k + 2] += velocity[k + 2] * dt;
    }
    this.positions.needsUpdate = true;
    if (this.changedTints) {
      this.tints.needsUpdate = true;
      this.lives.needsUpdate = true;
      this.changedTints = false;
    }
    this.uniforms.uTime.value = this.time;
    this.uniforms.uHalfHeight.value = halfHeight;
  }

  /** How many are alive. */
  get alive() {
    let count = 0;
    for (let i = 0; i < this.most; i += 1) if (this.time - this.life[i * 4] <= this.life[i * 4 + 1]) count += 1;
    return count;
  }
}

/** A random direction, evenly over the sphere. */
function anyWay() {
  const z = Math.random() * 2 - 1;
  const a = Math.random() * Math.PI * 2;
  const r = Math.sqrt(1 - z * z);
  return [r * Math.cos(a), r * Math.sin(a), z];
}

// ------------------------------------------------------------------ what the model finds

/**
 * The lines between the 21 points, as MediaPipe draws a hand, each with
 * its part: 0 the palm, 1 the thumb, 2 to 5 the fingers from the index.
 */
const SKELETON = [
  [0, 1, 1], [1, 2, 1], [2, 3, 1], [3, 4, 1],
  [0, 5, 0], [5, 6, 2], [6, 7, 2], [7, 8, 2],
  [5, 9, 0], [9, 10, 3], [10, 11, 3], [11, 12, 3],
  [9, 13, 0], [13, 14, 4], [14, 15, 4], [15, 16, 4],
  [13, 17, 0], [0, 17, 0], [17, 18, 5], [18, 19, 5], [19, 20, 5],
];

/** Each point's part, as for the lines. */
const POINT_PART = [0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5];

/** The parts in the site's colours: the palm grey, the thumb amber, then coral, lilac, violet and white. */
const PART_COLOURS = [0xa99fbe, 0xffb84d, 0xff7a7a, 0xcdb2f5, 0x9a4fd8, 0xeef0ff];

/** How far back from the wrist the forearm is drawn, in metres. */
const ARM_SHOWN = 0.12;

/**
 * A hand as the hands module finds and places it: the model's 21 points
 * and the lines between them, the way it takes the palm to face (an arrow
 * out of the palm), and the forearm the watch is laid round, with a band
 * where the watch goes. The points and lines are drawn over everything,
 * at a size that stays the same on the screen whatever the distance.
 */
class HandPoints {
  constructor(THREE) {
    this.THREE = THREE;
    this.object = new THREE.Group();
    this.object.name = 'hand-points';
    this.object.visible = false;
    // Drawn among the see-through things, in this order, so that each lies over the last.
    const flat = (colour, order) => {
      const material = new THREE.MeshBasicMaterial({ color: colour, transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
      return { material, order };
    };
    const add = (mesh, order) => {
      mesh.renderOrder = order;
      mesh.frustumCulled = false;
      this.object.add(mesh);
      return mesh;
    };
    const line = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true);
    const ball = new THREE.SphereGeometry(1, 16, 10);
    const dark = 0x130c22;
    let { material, order } = flat(dark, 10);
    this.lineRims = add(new THREE.InstancedMesh(line, material, SKELETON.length), order);
    ({ material, order } = flat(0xffffff, 11));
    this.lines = add(new THREE.InstancedMesh(line, material, SKELETON.length), order);
    ({ material, order } = flat(dark, 13));
    this.dotRims = add(new THREE.InstancedMesh(ball, material, POINT_PART.length), order);
    ({ material, order } = flat(0xffffff, 14));
    this.dots = add(new THREE.InstancedMesh(ball, material, POINT_PART.length), order);
    const colour = new THREE.Color();
    SKELETON.forEach(([, , part], i) => this.lines.setColorAt(i, colour.setHex(PART_COLOURS[part])));
    POINT_PART.forEach((part, i) => this.dots.setColorAt(i, colour.setHex(PART_COLOURS[part])));

    // Which way the palm faces: an arrow out of its middle.
    this.arrow = new THREE.Group();
    const shaft = new THREE.CylinderGeometry(1, 1, 1, 10);
    shaft.translate(0, 0.5, 0);
    const head = new THREE.ConeGeometry(1, 1, 14);
    head.translate(0, 0.5, 0);
    ({ material } = flat(0xffb84d, 12));
    this.shaft = new THREE.Mesh(shaft, material);
    this.head = new THREE.Mesh(head, material);
    for (const part of [this.shaft, this.head]) {
      part.renderOrder = 12;
      this.arrow.add(part);
    }
    add(this.arrow, 12);
    // The arrow is made along +y; the palm faces along the hand's +z.
    this.yToZ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);

    // The forearm as placed, and the band where the watch's strap goes round it.
    const tube = new THREE.CylinderGeometry(1, 1, 1, 40, 1, true);
    this.arm = add(new THREE.Mesh(tube, new THREE.MeshBasicMaterial({
      color: 0x9a4fd8, transparent: true, opacity: 0.38, depthWrite: false, toneMapped: false,
    })), 5);
    this.band = add(new THREE.Mesh(tube, new THREE.MeshBasicMaterial({
      color: 0xeef0ff, transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false,
    })), 6);

    this.matrix = new THREE.Matrix4();
    this.turn = new THREE.Quaternion();
    this.at = new THREE.Vector3();
    this.from = new THREE.Vector3();
    this.along = new THREE.Vector3();
    this.size = new THREE.Vector3();
    this.up = new THREE.Vector3(0, 1, 0);
  }

  /** Lay it on `hand` (hidden if it is null). */
  update(hand) {
    this.object.visible = Boolean(hand);
    if (!hand) return;
    const { joints } = hand;
    const { matrix, turn, at, from, along, size, up } = this;
    // Sizes in shares of the hand's distance, so the same on the screen near or far.
    const reach = Math.max(0.05, hand.distance);
    const line = 0.0034 * reach;
    const dot = 0.0085 * reach;
    const rim = 1.5;
    SKELETON.forEach(([a, b], i) => {
      from.fromArray(joints, a * 3);
      along.fromArray(joints, b * 3).sub(from);
      const length = along.length();
      at.copy(from).addScaledVector(along, 0.5);
      if (length > 1e-6) turn.setFromUnitVectors(up, along.multiplyScalar(1 / length));
      else turn.identity();
      this.lines.setMatrixAt(i, matrix.compose(at, turn, size.set(line, Math.max(length, 1e-6), line)));
      this.lineRims.setMatrixAt(i, matrix.compose(at, turn, size.set(line * rim, Math.max(length, 1e-6), line * rim)));
    });
    turn.identity();
    POINT_PART.forEach((part, i) => {
      at.fromArray(joints, i * 3);
      // The wrist larger: the watch hangs from it.
      const r = i === 0 ? dot * 1.4 : dot;
      this.dots.setMatrixAt(i, matrix.compose(at, turn, size.setScalar(r)));
      this.dotRims.setMatrixAt(i, matrix.compose(at, turn, size.setScalar(r * 1.3)));
    });
    for (const mesh of [this.lines, this.lineRims, this.dots, this.dotRims]) mesh.instanceMatrix.needsUpdate = true;

    turn.fromArray(hand.palm.rotation);
    // 4.5 cm out of the middle of the palm.
    this.arrow.position.fromArray(hand.palm.position);
    this.arrow.quaternion.copy(turn).multiply(this.yToZ);
    const shaft = 0.0028 * reach;
    this.shaft.scale.set(shaft, 0.034, shaft);
    this.head.scale.set(shaft * 2.8, 0.011, shaft * 2.8);
    this.head.position.y = 0.034;

    // The forearm back from the wrist, along the arm as it was seen (else
    // straight on from the hand), as wide as it was measured, and the band
    // where the watch has its strap (2 cm back from the wrist), round it.
    const grown = armScale(hand);
    const [across, thick] = hand.forearm?.radii ?? FOREARM;
    turn.fromArray(hand.forearm?.rotation ?? hand.palm.rotation);
    const armFrom = hand.forearm?.position ?? hand.wrist.position;
    this.arm.quaternion.copy(turn);
    this.arm.position.fromArray(armFrom).add(along.set(0, -ARM_SHOWN / 2, 0).applyQuaternion(turn));
    this.arm.scale.set(across, ARM_SHOWN, thick);
    this.band.quaternion.copy(turn);
    this.band.position.fromArray(armFrom).add(along.set(0, STRAP_AT, 0).applyQuaternion(turn));
    this.band.scale.set(FOREARM[0] * grown + STRAP_OFF, 0.018, FOREARM[1] * grown + STRAP_OFF);
  }
}

// ------------------------------------------------------------------ the looks together

export class HandLooks {
  /**
   * The looks for the hands of `hands` (the hands module's `Hands`), in
   * `scene`, seen by `camera`. `renderer` makes the room the metal
   * reflects, again after the drawing's context was lost.
   */
  constructor(THREE, renderer, scene, camera, hands) {
    this.THREE = THREE;
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.hands = hands;
    this.look = null;
    this.size = new THREE.Vector2();

    const sky = new THREE.HemisphereLight(0xffffff, 0x4a3f4c, 1.15);
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(0.4, 1, 0.6);
    scene.add(sky, sun);
    // Highlights on the gold roll off as a photograph's do, rather than clip to white.
    renderer.toneMapping = THREE.NeutralToneMapping;
    this.environment = () => {
      scene.environment?.dispose();
      scene.environment = studio(THREE, renderer);
    };
    renderer.domElement.addEventListener('webglcontextrestored', () => this.environment());

    // What hides what is behind each hand, a hair larger than an average hand.
    this.occluders = { left: new HandOccluder(THREE, { grow: 0.001 }), right: new HandOccluder(THREE, { grow: 0.001 }) };
    for (const occluder of Object.values(this.occluders)) scene.add(occluder.object);

    // A watch on each wrist, on the forearm as it runs: the hands module keeps them there, and
    // keeps each where it was while its hand is lost with its arm still in view (the phone
    // brought close to look at the watch: the fingers leave the view).
    this.watches = {};
    // Each watch's strap, fitted once for the hand wearing it: { id, arm (null until set), measured, since, looks }.
    this.fitted = { left: null, right: null };
    // How far each watch is turned about its arm to keep its case on the arm as seen (radians; see `roundTheArm`).
    this.round = { left: 0, right: 0 };
    for (const side of ['left', 'right']) {
      const watch = makeWatch(THREE, side);
      scene.add(watch.object);
      hands.attach(watch.object, { hand: side, at: 'forearm', whenLost: 'stay' });
      this.watches[side] = watch;
    }

    // A flame over each hand's palm, and its light on the palm.
    const glow = glowTexture(THREE);
    this.flames = {};
    for (const side of ['left', 'right']) {
      const flame = makeFlame(THREE, glow);
      flame.strength = 0;
      // Whether it has burnt well since it was last put out.
      flame.lit = false;
      scene.add(flame.object, flame.onPalm);
      hands.attach(flame.onPalm, { hand: side, at: 'palm' });
      this.flames[side] = flame;
    }

    this.sparks = new Specks(THREE, 1800);
    this.smoke = new Specks(THREE, 160, { shine: false });
    scene.add(this.sparks.object, this.smoke.object);

    // What the model finds, on each hand.
    this.points = { left: new HandPoints(THREE), right: new HandPoints(THREE) };
    for (const points of Object.values(this.points)) scene.add(points.object);
    // Where each fingertip was a frame ago, by hand: for how fast it moves.
    this.tips = new Map();
    this.carry = new Map();
    this.pinched = new Map();
    this.time = 0;
    // How many flames went out in smoke, and how many bursts of sparks were thrown (for the tests).
    this.puffs = 0;
    this.bursts = 0;
    this.show('watch');
  }

  /** Switch to a look: 'watch', 'flame', 'sparks' or 'points'. */
  show(look) {
    this.look = look;
    for (const watch of Object.values(this.watches)) {
      for (const child of watch.object.children) child.visible = look === 'watch';
    }
    for (const flame of Object.values(this.flames)) {
      flame.object.visible = look === 'flame';
      flame.palmLight.visible = look === 'flame';
      if (look !== 'flame') flame.strength = 0;
    }
    if (look !== 'points') for (const points of Object.values(this.points)) points.object.visible = false;
  }

  /** How strong each hand's flame is, 0 to 1 (for the tests and the hint). */
  flameStrength(side) {
    return this.flames[side].strength;
  }

  /** Whether the watch of a side waits for its arm to be measured (for the hint). */
  watchWaits(side) {
    const fit = this.fitted[side];
    return Boolean(fit && fit.arm === null);
  }

  /**
   * How wide the arm the watch on `hand` of `side` goes round, against an
   * average one: once for each hand followed, as the arm is measured; null
   * while it waits for that. A watch shown round an average arm while the
   * arm was not yet measured is fitted once more when it is, and then no
   * more. `looked`: whether the model looked at the hand in this frame.
   */
  watchArm(side, hand, now, looked) {
    if (!hand) return this.fitted[side]?.arm ?? null;
    let fit = this.fitted[side];
    if (!fit || fit.id !== hand.id) {
      // Another hand, or this one found again where it was lost a moment ago: the hands module has kept its arm, if it was measured.
      fit = this.fitted[side] = { id: hand.id, arm: null, measured: false, since: now, looks: 0 };
    }
    if (looked) fit.looks += 1;
    if (!fit.measured && hand.forearm?.measured) {
      fit.arm = armScale(hand);
      fit.measured = true;
    } else if (fit.arm === null && now - fit.since >= WATCH_WAITS_MS && fit.looks >= WATCH_WAITS_LOOKS) {
      fit.arm = 1;
    }
    return fit.arm;
  }

  /** Lay the looks on the hands found, `ms` after the frame before; `looked`: whether the model looked for them in this frame. */
  update(found, ms, looked = true) {
    const THREE = this.THREE;
    if (!this.scene.environment) this.environment();
    const dt = clamp(ms / 1000, 0, 0.1);
    this.time += dt;
    this.lastDt = dt;
    const now = performance.now();
    this.camera.updateWorldMatrix(true, false);
    const cameraAt = this.camera.getWorldPosition(new THREE.Vector3());
    for (const side of ['left', 'right']) {
      const hand = this.hands.hand(side);
      // The watch's strap round the arm as wide as it was measured (the hands module places the watch, and sizes nothing), shown once that is known.
      const arm = this.watchArm(side, hand, now, looked);
      const watch = this.watches[side];
      if (arm !== null) watch.fit(arm);
      for (const child of watch.object.children) child.visible = this.look === 'watch' && arm !== null;
      // The case kept on the arm as seen while the hand is followed; a watch kept where a lost hand was stays as it was.
      if (this.look !== 'watch' || arm === null) this.round[side] = 0;
      else if (hand?.forearm) this.round[side] = roundTheArm(THREE, hand.forearm, cameraAt, arm);
      watch.turned.rotation.set(0, this.round[side], 0);
      // The hider stays with the watch where the hand is kept, goes round the arm its strap was made for, and turns with it about the arm.
      const hidden = hand ?? (this.look === 'watch' ? this.hands.keptHand(side) : null);
      const withWatch = this.look === 'watch' && arm !== null && hidden?.forearm;
      this.occluders[side].update(withWatch ? armUnderTheWatch(THREE, hidden, this.round[side], watch.arm) : hidden);
      // Nothing hides behind a hand drawn as points: the forearm drawn see-through has to show.
      if (this.look === 'points') {
        this.occluders[side].object.visible = false;
        this.points[side].update(hand);
      }
    }
    const clock = new Date();
    for (const watch of Object.values(this.watches)) watch.tick(clock);

    // The flames: lit by an open hand, its palm not turned down.
    const up = new THREE.Vector3(0, 1, 0);
    const out = new THREE.Vector3();
    const turn = new THREE.Quaternion();
    for (const side of ['left', 'right']) {
      const flame = this.flames[side];
      const hand = this.hands.hand(side);
      let wanted = 0;
      if (hand && this.look === 'flame') {
        out.set(0, 0, 1).applyQuaternion(turn.fromArray(hand.palm.rotation));
        wanted = smoothstep(0.55, 0.85, hand.openness) * smoothstep(-0.45, 0, out.dot(up));
      }
      // Quick to catch, quicker to go out.
      const rate = wanted > flame.strength ? 3 : 5;
      flame.strength += (wanted - flame.strength) * (1 - Math.exp(-rate * dt));
      if (flame.strength < 0.002) flame.strength = 0;
      // Put out by a closing hand, or a palm turned down: a puff of smoke.
      if (!hand) flame.lit = false;
      else if (flame.strength > 0.45) flame.lit = true;
      else if (flame.lit && flame.strength < 0.3 && wanted < 0.1) {
        flame.lit = false;
        this.puff(flame.object.position);
      }
      this.placeFlame(flame, hand, out, up);
    }

    if (this.look === 'sparks') this.throwSparks(found, dt);
    else this.tips.clear();
    const half = this.renderer.getDrawingBufferSize(this.size).y / 2;
    this.sparks.update(dt, half);
    this.smoke.update(dt, half);
  }

  /** The flame over the palm, standing up and facing the camera. */
  placeFlame(flame, hand, out, up) {
    const THREE = this.THREE;
    const strength = flame.strength;
    flame.object.visible = this.look === 'flame' && Boolean(hand) && strength > 0;
    flame.palmLight.material.opacity = 0;
    if (!hand || strength <= 0) return;
    const t = this.time;
    const flicker = 0.86 + 0.08 * Math.sin(t * 17.3 + flame.uniforms.uSeed.value) + 0.06 * Math.sin(t * 29.1);
    // Its foot 2.5 cm out from the middle of the palm.
    const foot = new THREE.Vector3().fromArray(hand.palm.position).addScaledVector(out, 0.025);
    const height = 0.085 * (0.35 + 0.65 * strength) * flicker;
    const width = 0.05 * (0.5 + 0.5 * strength);
    flame.object.position.copy(foot);
    // Facing the camera about the upright.
    const toCamera = new THREE.Vector3().subVectors(this.camera.position, foot);
    toCamera.addScaledVector(up, -toCamera.dot(up));
    if (toCamera.lengthSq() < 1e-8) toCamera.set(0, 0, 1);
    toCamera.normalize();
    const across = new THREE.Vector3().crossVectors(up, toCamera);
    flame.object.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(across, up, toCamera));
    flame.card.scale.set(width, height, 1);
    flame.card.position.set(0, height * 0.44, 0);
    flame.uniforms.uTime.value = t;
    flame.uniforms.uStrength.value = clamp(strength * 1.1, 0, 1);
    const glow = 0.11 * (0.6 + 0.4 * strength);
    flame.halo.scale.set(glow, glow, 1);
    flame.halo.position.set(0, height * 0.3, -0.001);
    flame.halo.material.opacity = 0.32 * strength * flicker;
    // The light on the palm, where the camera sees the palm (it is drawn through whatever is in front).
    const palmTowards = toCamera.copy(this.camera.position).sub(new THREE.Vector3().fromArray(hand.palm.position)).normalize().dot(out);
    flame.palmLight.material.opacity = 0.42 * strength * flicker * smoothstep(0.15, 0.5, palmTowards);
    // Embers from its tip, now and then.
    if (Math.random() < this.lastDt * 9 * strength) {
      const tip = foot.clone().addScaledVector(up, height * 0.85);
      const drift = anyWay();
      this.sparks.emit(
        [tip.x + drift[0] * 0.004, tip.y, tip.z + drift[2] * 0.004],
        [drift[0] * 0.03, 0.12 + Math.random() * 0.1, drift[2] * 0.03],
        Math.random() < 0.6 ? 0xffb84d : 0xff7a7a,
        0.0022 + Math.random() * 0.0018,
        0.6 + Math.random() * 0.7,
        { pull: 0.05, drag: 0.6 }
      );
    }
  }

  /** A puff of smoke where a flame went out. */
  puff(at) {
    this.puffs += 1;
    for (let i = 0; i < 14; i += 1) {
      const drift = anyWay();
      this.smoke.emit(
        [at.x + drift[0] * 0.008, at.y + 0.01 + Math.random() * 0.02, at.z + drift[2] * 0.008],
        [drift[0] * 0.025, 0.06 + Math.random() * 0.06, drift[2] * 0.025],
        0x8a8496,
        0.018 + Math.random() * 0.014,
        0.9 + Math.random() * 0.8,
        { pull: 0.02, drag: 0.8, shine: 0 }
      );
    }
  }

  /** Sparks from every fingertip, more the faster it moves; a burst where thumb and index finger meet. */
  throwSparks(found, dt) {
    if (dt <= 0) return;
    const seen = new Set();
    for (const hand of found) {
      seen.add(hand.id);
      const joints = hand.joints;
      const before = this.tips.get(hand.id);
      const carry = this.carry.get(hand.id) ?? new Float32Array(FINGERTIPS.length);
      FINGERTIPS.forEach((tip, k) => {
        const at = [joints[tip * 3], joints[tip * 3 + 1], joints[tip * 3 + 2]];
        let moving = [0, 0, 0];
        if (before) moving = [0, 1, 2].map((axis) => (at[axis] - before[k * 3 + axis]) / dt);
        const speed = Math.hypot(...moving);
        // A sudden jump is a hand found again, not a flick.
        if (speed > 4) moving = [0, 0, 0];
        const rate = 14 + 240 * Math.min(speed, 2);
        carry[k] += rate * dt;
        // Along the finger, from its last joint to its tip.
        const joint = tip - 1;
        const along = [0, 1, 2].map((axis) => at[axis] - joints[joint * 3 + axis]);
        const length = Math.hypot(...along) || 1;
        while (carry[k] >= 1) {
          carry[k] -= 1;
          const spread = anyWay();
          const kick = 0.06 + Math.random() * 0.2;
          this.sparks.emit(
            [at[0] + spread[0] * 0.002, at[1] + spread[1] * 0.002, at[2] + spread[2] * 0.002],
            [0, 1, 2].map((axis) => moving[axis] * 0.55 + spread[axis] * kick + (along[axis] / length) * 0.08),
            SPARK_COLOURS[Math.floor(Math.random() * SPARK_COLOURS.length)],
            0.004 + Math.random() * 0.004,
            0.45 + Math.random() * 0.65
          );
        }
      });
      this.tips.set(hand.id, FINGERTIPS.flatMap((tip) => [joints[tip * 3], joints[tip * 3 + 1], joints[tip * 3 + 2]]));
      this.carry.set(hand.id, carry);

      // Thumb and index finger together: a burst.
      const wasPinched = this.pinched.get(hand.id) ?? false;
      const pinched = wasPinched ? hand.pinch < 0.035 : hand.pinch < 0.022;
      if (pinched && !wasPinched) {
        const middle = [0, 1, 2].map((axis) => (joints[4 * 3 + axis] + joints[8 * 3 + axis]) / 2);
        for (let i = 0; i < 90; i += 1) {
          const way = anyWay();
          const speed = 0.25 + Math.random() * 0.5;
          this.sparks.emit(middle, way.map((v) => v * speed), SPARK_COLOURS[i % SPARK_COLOURS.length], 0.005 + Math.random() * 0.004, 0.6 + Math.random() * 0.8, { pull: -0.5, drag: 1.8 });
        }
        this.bursts += 1;
      }
      this.pinched.set(hand.id, pinched);
    }
    for (const id of [...this.tips.keys()]) {
      if (!seen.has(id)) {
        this.tips.delete(id);
        this.carry.delete(id);
        this.pinched.delete(id);
      }
    }
  }
}

// ------------------------------------------------------------------ while the model comes

/**
 * An open hand, palm on and fingers spread, as dots: [x, y, z] in
 * centimetres, x across (the thumb to the left), y up from the wrist, z
 * towards the viewer, about as a hand of usual size is.
 */
export function handDots(spacing = 0.55) {
  // The hand's points, as MediaPipe numbers them.
  const J = [
    [0, 0], [-2.3, 1.5], [-4.1, 3.4], [-5.3, 5.1], [-6.2, 6.6],
    [-2.4, 8.2], [-3.0, 11.7], [-3.35, 13.9], [-3.6, 15.8],
    [-0.35, 8.6], [-0.45, 12.5], [-0.5, 15.0], [-0.55, 17.0],
    [1.6, 8.2], [2.05, 11.9], [2.35, 14.2], [2.6, 16.0],
    [3.4, 7.3], [4.25, 10.0], [4.75, 11.8], [5.15, 13.4],
  ];
  // Rounded bones: two points and the radius at each.
  const bones = [
    [[-1.0, 0.7], [-3.4, 3.3], 1.35, 1.0],
    [J[2], J[3], 1.05, 0.95], [J[3], J[4], 0.95, 0.85],
    [J[5], J[6], 0.92, 0.84], [J[6], J[7], 0.84, 0.78], [J[7], J[8], 0.78, 0.72],
    [J[9], J[10], 0.95, 0.86], [J[10], J[11], 0.86, 0.8], [J[11], J[12], 0.8, 0.74],
    [J[13], J[14], 0.9, 0.82], [J[14], J[15], 0.82, 0.76], [J[15], J[16], 0.76, 0.7],
    [J[17], J[18], 0.78, 0.7], [J[18], J[19], 0.7, 0.65], [J[19], J[20], 0.65, 0.6],
  ];
  const palm = [[-2.7, -0.2], [-3.3, 3.4], [-3.3, 7.9], [-2.4, 9.0], [-0.35, 9.4], [1.6, 9.0], [3.45, 8.1], [4.15, 7.0], [3.7, 2.6], [2.95, -0.2]];
  const inside = (x, y) => {
    let hit = false;
    for (let i = 0, j = palm.length - 1; i < palm.length; j = i, i += 1) {
      const [xi, yi] = palm[i];
      const [xj, yj] = palm[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  };
  const points = [];
  const row = spacing * Math.sqrt(3) / 2;
  for (let r = 0, y = -2.6; y < 18; r += 1, y += row) {
    for (let x = -7.5 + (r % 2) * (spacing / 2); x < 6.5; x += spacing) {
      let z = null;
      for (const [a, b, ra, rb] of bones) {
        const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
        const t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy), 0, 1);
        const d = Math.hypot(x - (a[0] + t * dx), y - (a[1] + t * dy));
        const radius = ra + t * (rb - ra);
        if (d < radius) z = Math.max(z ?? -1, Math.sqrt(radius * radius - d * d) * 0.8);
      }
      if (inside(x, y)) z = Math.max(z ?? -1, 0.9 * (1 - ((x - 0.3) / 4.2) ** 2) + 0.2);
      if (y < 0.2 && y > -2.6 && x > -2.65 && x < 2.9) z = Math.max(z ?? -1, 0.8 * (1 - (x / 3) ** 2));
      if (z !== null) points.push([x, y, z]);
    }
  }
  return points;
}

/** An open hand in dots (`LoadingDots`), drawn while the hand model loads: lit from the wrist up as the files come. */
export class LoadingHand extends LoadingDots {
  constructor(canvas, options = {}) {
    super(canvas, handDots(), { from: 'bottom', ...options });
  }
}
