/**
 * The face demo's looks, drawn on the face the face session (quar-face.js)
 * finds: glasses and a top hat, a painted mask with feathers, and make-up.
 * Each is made once; `show(name)` switches between them, and
 * `update(face, ms)` lays them on the face in every frame.
 *
 * Sizes are those of an average face (MediaPipe's mean face), in metres, in
 * the face's own axes: x towards the face's left, y up, z out of the face,
 * from the face's origin (inside the head, level with the tip of the nose
 * and 7.6 cm behind it). Pictures painted for the face (the mask, the
 * make-up) are laid out as MediaPipe's texture of its mean face, and are
 * drawn here by places on the face (`painter`), so they move with every
 * expression.
 */

import { FaceMesh, FaceOccluder, FACE_PARTS, FACE_TRIANGLES, canonicalPoint, canonicalUv } from './quar-face.js?v=a6978e6a05';

/** The looks, in the order the page offers them. */
export const LOOKS = ['glasses', 'mask', 'makeup'];

/** The make-up's colours: lips, blush, eyeshadow, eyeliner (RGB, multiplied into the picture of the face). */
export const PALETTES = [
  { name: 'Red', lips: [168, 22, 48], blush: [235, 120, 125], shadow: [128, 84, 62], liner: [28, 18, 18] },
  { name: 'Rose', lips: [206, 86, 112], blush: [242, 142, 152], shadow: [176, 112, 150], liner: [62, 32, 50] },
  { name: 'Plum', lips: [112, 32, 72], blush: [214, 112, 132], shadow: [96, 56, 116], liner: [22, 12, 32] },
];

const rgba = ([r, g, b], a) => `rgba(${r}, ${g}, ${b}, ${a})`;

/**
 * Where a place on the mean face, given in centimetres across and up (x, y,
 * as the face's own axes have them), lies in its texture layout: found on
 * the triangle of the face seen from the front that holds it, as [u, v].
 */
function uvMapper() {
  const triangles = [];
  for (let k = 0; k < FACE_TRIANGLES.length; k += 3) {
    const ids = [FACE_TRIANGLES[k], FACE_TRIANGLES[k + 1], FACE_TRIANGLES[k + 2]];
    const [a, b, c] = ids.map((i) => canonicalPoint(i).map((v) => v * 100));
    // Only the ones that face the front, as a picture of the face shows them.
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (area <= 1e-6) continue;
    triangles.push({ a, b, c, area, uv: ids.map(canonicalUv) });
  }
  return (x, y) => {
    for (const { a, b, c, area, uv } of triangles) {
      const wa = ((b[0] - x) * (c[1] - y) - (c[0] - x) * (b[1] - y)) / area;
      const wb = ((c[0] - x) * (a[1] - y) - (a[0] - x) * (c[1] - y)) / area;
      const wc = 1 - wa - wb;
      if (wa < -1e-9 || wb < -1e-9 || wc < -1e-9) continue;
      return [wa * uv[0][0] + wb * uv[1][0] + wc * uv[2][0], wa * uv[0][1] + wb * uv[1][1] + wc * uv[2][1]];
    }
    // Off the face: the nearest point of it.
    let best = 0;
    let nearest = Infinity;
    for (let i = 0; i < 468; i += 1) {
      const [px, py] = canonicalPoint(i);
      const d = (px * 100 - x) ** 2 + (py * 100 - y) ** 2;
      if (d < nearest) {
        nearest = d;
        best = i;
      }
    }
    return canonicalUv(best);
  };
}

let mapper = null;

/** A square picture `size` across in the face's texture layout, and ways to name places in it. */
function painter(size) {
  mapper = mapper || uvMapper();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  /** A place on the face (centimetres across and up), in the picture's pixels. */
  const at = (x, y) => {
    const [u, v] = mapper(x, y);
    return [u * size, v * size];
  };
  /** A point of the face (MediaPipe's numbering), in the picture's pixels. */
  const of = (i) => {
    const [u, v] = canonicalUv(i);
    return [u * size, v * size];
  };
  /** A smooth closed path through points in pixels. */
  const smooth = (points) => {
    g.beginPath();
    const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    const n = points.length;
    g.moveTo(...mid(points[n - 1], points[0]));
    for (let k = 0; k < n; k += 1) g.quadraticCurveTo(...points[k], ...mid(points[k], points[(k + 1) % n]));
    g.closePath();
  };
  /** A path along points in pixels. */
  const line = (points) => {
    g.beginPath();
    points.forEach((p, k) => (k ? g.lineTo(...p) : g.moveTo(...p)));
  };
  return { canvas, g, at, of, smooth, line, size };
}

/** The upper lid of an eye (its outline from the inner corner over the top to the outer corner). */
function upperLid(ring) {
  return [...ring.slice(8), ring[0]];
}

// ------------------------------------------------------------------ glasses and a hat

function glasses(THREE) {
  const group = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0xc9a24c, metalness: 1, roughness: 0.24 });
  const glass = new THREE.MeshStandardMaterial({
    color: 0x2c4a56, metalness: 0.1, roughness: 0.05, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false,
  });
  const pads = new THREE.MeshStandardMaterial({ color: 0xece6da, roughness: 0.25, transparent: true, opacity: 0.75 });
  // Round lenses before the eyes, the frame 5.4 cm in front of the face's origin.
  const across = 0.032;
  const up = 0.0265;
  const out = 0.054;
  const radius = 0.0235;
  const squash = 0.86;
  for (const side of [-1, 1]) {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.0015, 10, 72), metal);
    rim.scale.set(1, squash, 1);
    rim.position.set(side * across, up, out);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(radius, 72), glass);
    lens.scale.set(1, squash, 1);
    lens.position.set(side * across, up, out - 0.0004);
    lens.renderOrder = 2;
    // The arm runs back along the side of the head to behind the ear.
    const arm = new THREE.CatmullRomCurve3(
      [[0.0555, 0.028, 0.0535], [0.066, 0.0285, 0.050], [0.0765, 0.028, 0.031], [0.0786, 0.025, -0.004], [0.0786, 0.021, -0.040], [0.0765, 0.012, -0.062], [0.072, 0.002, -0.071]]
        .map(([x, y, z]) => new THREE.Vector3(side * x, y, z))
    );
    const hinge = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.0045, 0.006), metal);
    hinge.position.set(side * 0.0565, 0.028, 0.052);
    const pad = new THREE.Mesh(new THREE.SphereGeometry(0.0022, 12, 8), pads);
    pad.scale.set(0.6, 1.3, 0.6);
    pad.position.set(side * 0.0088, 0.0185, 0.0525);
    group.add(rim, lens, hinge, pad, new THREE.Mesh(new THREE.TubeGeometry(arm, 64, 0.0013, 8), metal));
  }
  const bridge = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(-0.0088, 0.0315, 0.0545), new THREE.Vector3(0, 0.0356, 0.0578), new THREE.Vector3(0.0088, 0.0315, 0.0545)
  );
  group.add(new THREE.Mesh(new THREE.TubeGeometry(bridge, 20, 0.0014, 8), metal));
  return group;
}

/** A top hat, its band at the origin; a head is longer than it is wide, and so is the hat. */
function topHat(THREE) {
  const group = new THREE.Group();
  const felt = new THREE.MeshStandardMaterial({ color: 0x221d28, roughness: 0.86, side: THREE.DoubleSide });
  const satin = new THREE.MeshStandardMaterial({ color: 0x7e1630, roughness: 0.4, metalness: 0.08, side: THREE.DoubleSide });
  const lathe = (profile, segments, material) => new THREE.Mesh(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments), material);
  group.add(
    lathe([[0.0815, 0], [0.0822, 0.04], [0.0838, 0.09], [0.0862, 0.14], [0.0866, 0.1475], [0.084, 0.1515], [0.06, 0.1535], [0.0001, 0.154]], 96, felt),
    lathe([[0.0805, 0.004], [0.104, 0.002], [0.125, 0.0045], [0.137, 0.0105], [0.1435, 0.019], [0.1448, 0.0165], [0.138, 0.0062], [0.125, 0.0003], [0.104, -0.0018], [0.0805, -0.001]], 128, felt)
  );
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0834, 0.083, 0.026, 96, 1, true), satin);
  band.position.y = 0.0165;
  group.add(band);
  group.scale.set(1, 1, 1.13);
  return group;
}

// ------------------------------------------------------------------ the mask

/** The right half of the mask's outline, in centimetres on the face (the left is its mirror). */
const MASK_HALF = [
  [0, 6.1], [-1.1, 6.5], [-2.6, 7.15], [-4.3, 7.05], [-5.7, 6.2], [-6.7, 4.7], [-7.15, 3.2], [-6.9, 1.9],
  [-6.1, 0.95], [-4.8, 0.45], [-3.4, 0.55], [-2.25, 1.05], [-1.45, 1.75], [-0.95, 1.1], [0, 0.7],
];

function maskOutline() {
  const left = MASK_HALF.slice(1, -1).map(([x, y]) => [-x, y]).reverse();
  return [...MASK_HALF, ...left];
}

/** The mask painted in gold, with scrolls, a jewel and openings for the eyes. */
function maskPicture(size) {
  const p = painter(size);
  const { g, at, smooth } = p;
  const outline = maskOutline();
  const middle = (scale) => outline.map(([x, y]) => at(x * scale, 3.9 + (y - 3.9) * scale));
  // Gold, lighter at the top.
  smooth(outline.map(([x, y]) => at(x, y)));
  const [, top] = at(0, 7.2);
  const [, bottom] = at(0, 0.5);
  const gold = g.createLinearGradient(0, top, 0, bottom);
  gold.addColorStop(0, '#f6df97');
  gold.addColorStop(0.45, '#d8ac4c');
  gold.addColorStop(1, '#9c6c22');
  g.fillStyle = gold;
  g.fill();
  // A trim round the edge, and a second line inside it.
  g.lineJoin = 'round';
  g.strokeStyle = '#5d3e10';
  g.lineWidth = size * 0.006;
  g.stroke();
  smooth(middle(0.86));
  g.strokeStyle = 'rgba(93, 62, 16, 0.75)';
  g.lineWidth = size * 0.0028;
  g.stroke();
  // Scrolls over each brow and at each temple, in a darker gold.
  const scroll = (cx, cy, turns, radius, flip) => {
    g.beginPath();
    for (let k = 0; k <= 80; k += 1) {
      const t = (k / 80) * turns * Math.PI * 2;
      const r = radius * (1 - k / 95);
      const [x, y] = at(cx + flip * r * Math.cos(t), cy + r * Math.sin(t));
      if (k) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.strokeStyle = 'rgba(110, 70, 18, 0.9)';
    g.lineWidth = size * 0.0032;
    g.stroke();
  };
  for (const side of [-1, 1]) {
    scroll(side * 3.4, 5.95, 1.6, 0.75, side);
    scroll(side * 5.9, 4.1, 1.4, 0.6, -side);
    scroll(side * 5.3, 1.6, 1.2, 0.5, side);
  }
  // Openings for the eyes: wider than the eyes, drawn out to a point at the outer corner.
  g.save();
  g.globalCompositeOperation = 'destination-out';
  for (const ring of [FACE_PARTS.rightEye, FACE_PARTS.leftEye]) {
    const points = ring.map((i) => canonicalPoint(i).map((v) => v * 100));
    const cx = points.reduce((s, q) => s + q[0], 0) / points.length;
    const cy = points.reduce((s, q) => s + q[1], 0) / points.length;
    const opening = points.map(([x, y]) => at(cx + (x - cx) * 1.42, cy + (y - cy) * 2.1 + 0.15));
    const outer = Math.sign(cx);
    opening.splice(1, 0, at(cx + outer * 3.1, cy + 0.9));
    smooth(opening);
    g.fill();
  }
  g.restore();
  for (const ring of [FACE_PARTS.rightEye, FACE_PARTS.leftEye]) {
    const points = ring.map((i) => canonicalPoint(i).map((v) => v * 100));
    const cx = points.reduce((s, q) => s + q[0], 0) / points.length;
    const cy = points.reduce((s, q) => s + q[1], 0) / points.length;
    const opening = points.map(([x, y]) => at(cx + (x - cx) * 1.42, cy + (y - cy) * 2.1 + 0.15));
    opening.splice(1, 0, at(cx + Math.sign(cx) * 3.1, cy + 0.9));
    smooth(opening);
    g.strokeStyle = '#5d3e10';
    g.lineWidth = size * 0.005;
    g.stroke();
  }
  // A jewel between the brows.
  const [jx, jy] = at(0, 5.05);
  const jewel = g.createRadialGradient(jx - size * 0.004, jy - size * 0.005, 0, jx, jy, size * 0.02);
  jewel.addColorStop(0, '#fbe6ff');
  jewel.addColorStop(0.25, '#b04ad8');
  jewel.addColorStop(1, '#3d0f57');
  g.fillStyle = jewel;
  g.beginPath();
  g.ellipse(jx, jy, size * 0.017, size * 0.022, 0, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#5d3e10';
  g.lineWidth = size * 0.004;
  g.stroke();
  return p.canvas;
}

/** A feather, painted down a tall picture: its quill up the middle, its barbs out to each side. */
function featherPicture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 512;
  const g = canvas.getContext('2d');
  const colour = g.createLinearGradient(0, 512, 0, 0);
  colour.addColorStop(0, '#1d5f6a');
  colour.addColorStop(0.55, '#3d7fa0');
  colour.addColorStop(1, '#7b3fe4');
  g.strokeStyle = colour;
  g.lineWidth = 1.6;
  for (let y = 500; y > 18; y -= 3) {
    const t = 1 - y / 512;
    const width = 58 * Math.sin(Math.PI * Math.min(1, t * 1.05)) ** 0.7 * (0.85 + 0.15 * Math.sin(y * 0.37));
    for (const side of [-1, 1]) {
      g.beginPath();
      g.moveTo(64, y);
      g.quadraticCurveTo(64 + side * width * 0.5, y - 10, 64 + side * width, y - 26);
      g.stroke();
    }
  }
  g.strokeStyle = '#f2ead6';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(64, 512);
  g.lineTo(64, 12);
  g.stroke();
  return canvas;
}

function feathers(THREE) {
  const map = new THREE.CanvasTexture(featherPicture());
  map.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshStandardMaterial({ map, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.65 });
  const group = new THREE.Group();
  for (const [turn, lean, length] of [[-0.62, 0.32, 0.15], [-0.3, 0.42, 0.19], [0.02, 0.36, 0.165]]) {
    const geometry = new THREE.PlaneGeometry(0.045, length, 1, 14);
    geometry.translate(0, length / 2, 0);
    // Each bends back as it rises.
    const position = geometry.getAttribute('position');
    for (let i = 0; i < position.count; i += 1) {
      const t = position.getY(i) / length;
      position.setZ(i, position.getZ(i) - 0.05 * t * t);
    }
    geometry.computeVertexNormals();
    const feather = new THREE.Mesh(geometry, material);
    feather.rotation.set(-lean, 0, turn);
    group.add(feather);
  }
  return group;
}

// ------------------------------------------------------------------ make-up

/** Make-up painted in the face's texture layout, to be multiplied into the picture of the face. */
function makeupPicture(size, palette) {
  const p = painter(size);
  const { g, at, of, line } = p;
  // Blush on the cheekbones.
  for (const x of [-4.7, 4.7]) {
    const [cx, cy] = at(x, -1.2);
    g.save();
    g.translate(cx, cy);
    g.scale(1.25, 1);
    const blush = g.createRadialGradient(0, 0, 0, 0, 0, size * 0.075);
    blush.addColorStop(0, rgba(palette.blush, 0.42));
    blush.addColorStop(1, rgba(palette.blush, 0));
    g.fillStyle = blush;
    g.fillRect(-size * 0.08, -size * 0.08, size * 0.16, size * 0.16);
    g.restore();
  }
  for (const [ring, brow] of [[FACE_PARTS.rightEye, FACE_PARTS.rightBrowLower], [FACE_PARTS.leftEye, FACE_PARTS.leftBrowLower]]) {
    const lid = upperLid(ring).map(of);
    const under = brow.map(of);
    // Eyeshadow, from the lid fading up towards the brow.
    g.save();
    g.beginPath();
    lid.forEach((q, k) => (k ? g.lineTo(...q) : g.moveTo(...q)));
    [...under].reverse().forEach((q) => g.lineTo(...q));
    g.closePath();
    g.clip();
    const [lx, ly] = lid[Math.floor(lid.length / 2)];
    const reach = Math.max(...under.map(([x, y]) => Math.hypot(x - lx, y - ly)));
    const shadow = g.createRadialGradient(lx, ly + size * 0.01, 0, lx, ly + size * 0.01, reach);
    shadow.addColorStop(0, rgba(palette.shadow, 0.62));
    shadow.addColorStop(0.55, rgba(palette.shadow, 0.3));
    shadow.addColorStop(1, rgba(palette.shadow, 0));
    g.fillStyle = shadow;
    g.fillRect(0, 0, size, size);
    g.restore();
    // Eyeliner along the lid, out to a wing past the outer corner.
    const inner = lid[0];
    const outer = lid[lid.length - 1];
    const wing = [outer[0] + (outer[0] - inner[0]) * 0.2, outer[1] - size * 0.011];
    g.strokeStyle = rgba(palette.liner, 0.9);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.lineWidth = size * 0.0055;
    line(lid);
    g.stroke();
    g.fillStyle = rgba(palette.liner, 0.9);
    g.beginPath();
    const before = lid[lid.length - 3];
    g.moveTo(...before);
    g.quadraticCurveTo(outer[0], outer[1] - size * 0.002, ...wing);
    g.quadraticCurveTo(outer[0], outer[1] + size * 0.004, ...before);
    g.fill();
  }
  // Lipstick, soft at its edge, and none between the lips.
  g.save();
  g.shadowColor = rgba(palette.lips, 0.7);
  g.shadowBlur = size * 0.006;
  g.fillStyle = rgba(palette.lips, 0.74);
  p.smooth(FACE_PARTS.lipsOuter.map(of));
  g.fill();
  g.restore();
  g.save();
  g.globalCompositeOperation = 'destination-out';
  p.smooth(FACE_PARTS.lipsInner.map(of));
  g.fill();
  g.restore();
  return p.canvas;
}

// ------------------------------------------------------------------ the looks together

/** A soft room for the metal and the glass to reflect. */
function reflections(THREE, renderer) {
  const room = new THREE.Scene();
  room.add(new THREE.Mesh(new THREE.BoxGeometry(12, 7, 12), new THREE.MeshBasicMaterial({ color: 0x57515e, side: THREE.BackSide })));
  const lamp = (width, height, position, strength, colour) => {
    const panel = new THREE.Mesh(
      new THREE.PlaneGeometry(width, height),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(colour).multiplyScalar(strength), side: THREE.DoubleSide })
    );
    panel.position.set(...position);
    panel.lookAt(0, 0, 0);
    room.add(panel);
  };
  lamp(5, 1.2, [0, 3.4, 0], 6, 0xffffff);
  lamp(2.6, 3, [-5.9, 0.6, -1.5], 4, 0xdfe9ff);
  lamp(2, 2, [4.5, 1.5, 4], 2.2, 0xffe2c4);
  const generator = new THREE.PMREMGenerator(renderer);
  const map = generator.fromScene(room, 0.04).texture;
  generator.dispose();
  return map;
}

export class FaceLooks {
  /**
   * The looks for `session`'s faces, in `scene`. `renderer` makes the room
   * the metal reflects, again after the drawing's context was lost.
   */
  constructor(THREE, renderer, scene, session) {
    this.THREE = THREE;
    this.renderer = renderer;
    this.scene = scene;
    this.session = session;
    this.look = null;
    this.palette = 0;
    this.lift = 0;

    // Light from above and in front, as a room's would come.
    const sky = new THREE.HemisphereLight(0xffffff, 0x4a3f4c, 1.15);
    const sun = new THREE.DirectionalLight(0xffffff, 1.7);
    sun.position.set(0.5, 1, 0.7);
    scene.add(sky, sun);
    scene.environment = null;
    this.environment = () => {
      scene.environment?.dispose();
      scene.environment = reflections(THREE, renderer);
    };
    renderer.domElement.addEventListener('webglcontextrestored', () => this.environment());

    // What hides the parts behind the head.
    this.occluder = new FaceOccluder(THREE);
    scene.add(this.occluder.object);

    // Glasses and a hat, on the face.
    this.hatOn = new THREE.Group();
    this.hat = topHat(THREE);
    this.hatOn.add(glasses(THREE), this.hat);
    scene.add(this.hatOn);
    session.attach(this.hatOn);

    // The mask, a few millimetres off the skin, and the feathers at the left temple.
    const maskMap = new THREE.CanvasTexture(maskPicture(1024));
    maskMap.colorSpace = THREE.SRGBColorSpace;
    maskMap.anisotropy = 4;
    this.mask = new FaceMesh(THREE, {
      material: new THREE.MeshStandardMaterial({ map: maskMap, metalness: 0.78, roughness: 0.3, alphaTest: 0.5 }),
      lift: 0.0025,
    });
    this.plume = new THREE.Group();
    this.plume.add(feathers(THREE));
    scene.add(this.mask.object, this.plume);
    session.attach(this.plume, { point: 251 });

    // Make-up, multiplied into the picture of the face.
    this.makeupMap = new THREE.CanvasTexture(makeupPicture(1024, PALETTES[0]));
    this.makeupMap.colorSpace = THREE.SRGBColorSpace;
    this.makeup = new FaceMesh(THREE, {
      material: new THREE.MeshBasicMaterial({
        map: this.makeupMap, transparent: true, depthWrite: false, blending: THREE.MultiplyBlending, premultipliedAlpha: true,
      }),
    });
    scene.add(this.makeup.object);
    this.show('glasses');
  }

  /** Switch to a look: 'glasses', 'mask' or 'makeup'. */
  show(look) {
    this.look = look;
    // The hat and glasses group, the feathers: shown with their face by the
    // session; their contents here.
    for (const child of this.hatOn.children) child.visible = look === 'glasses';
    for (const child of this.plume.children) child.visible = look === 'mask';
  }

  /** The make-up's next colours; their name. */
  nextPalette() {
    this.palette = (this.palette + 1) % PALETTES.length;
    const palette = PALETTES[this.palette];
    this.makeupMap.image = makeupPicture(1024, palette);
    this.makeupMap.needsUpdate = true;
    return palette.name;
  }

  /** Lay the looks on `face` (null: none found), `ms` since the frame before. */
  update(face, ms) {
    if (!this.scene.environment) this.environment();
    this.occluder.update(face && this.look === 'glasses' ? face : null);
    this.mask.update(face && this.look === 'mask' ? face : null);
    this.makeup.update(face && this.look === 'makeup' ? face : null);
    if (!face) return;
    // Eyebrows raised lift the hat, and tip it back a little.
    const e = face.expressions;
    const raised = (e.browInnerUp ?? 0) * 0.6 + ((e.browOuterUpLeft ?? 0) + (e.browOuterUpRight ?? 0)) * 0.2;
    const wanted = Math.min(1, Math.max(0, (raised - 0.12) / 0.45));
    this.lift += (wanted - this.lift) * (1 - Math.exp(-Math.max(0, ms) / 90));
    this.hat.position.set(0, 0.087 + 0.026 * this.lift, -0.048);
    this.hat.rotation.set(-0.09 - 0.16 * this.lift, 0, 0);
  }
}

/**
 * MediaPipe's mean face in dots, drawn on a canvas of its own while the face
 * model loads (`show(loading)`, with the face session's `loading`). The dots
 * light from the brow down as the files come, with a line along where they
 * have reached; while the model is being started a line runs down the face
 * again and again. A face that turns (`turn`) does so a little from side to
 * side while it waits. Once the model is ready it turns to face out and
 * stands still, or fades away (`fade`). Where the visitor asks for less
 * motion it neither turns nor runs a line.
 */
export class LoadingFace {
  /**
   * `height`: the face's height as a share of the canvas's (less where the
   * canvas is narrow); `middle`: where its middle stands, as a share of the
   * canvas's height down; `halo`: a dark rim round each dot, for drawing
   * over the camera's picture; `dots`: their size, as a share of the face's
   * height.
   */
  constructor(canvas, { fade = false, halo = false, turn = true, height = 0.86, middle = 0.5, dots = 0.0065 } = {}) {
    this.canvas = canvas;
    this.context = canvas.getContext('2d');
    this.fade = fade;
    this.halo = halo;
    this.turn = turn;
    this.dots = dots;
    this.height = height;
    this.middle = middle;
    this.points = [];
    for (let i = 0; i < 468; i += 1) this.points.push(canonicalPoint(i).map((v) => v * 100));
    const ys = this.points.map((p) => p[1]);
    const xs = this.points.map((p) => p[0]);
    const zs = this.points.map((p) => p[2]);
    this.top = Math.max(...ys);
    this.bottom = Math.min(...ys);
    this.across = Math.max(...xs) - Math.min(...xs);
    this.deep = [Math.min(...zs), Math.max(...zs)];
    // The order the dots light in: from the brow down.
    const order = this.points.map((_, i) => i).sort((a, b) => this.points[b][1] - this.points[a][1]);
    this.rank = new Float32Array(468);
    order.forEach((i, k) => {
      this.rank[i] = (k + 0.5) / 468;
    });
    this.heightAt = order.map((i) => this.points[i][1]);
    this.loading = { stage: 'fetching', share: 0 };
    this.still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    this.began = performance.now();
    this.readyAt = null;
    this.frame = 0;
  }

  /** How loading stands: the face session's `loading`. */
  show(loading) {
    if (loading.stage === 'ready' && this.loading.stage !== 'ready') this.readyAt = performance.now();
    if (loading.stage !== 'ready') this.readyAt = null;
    this.loading = loading;
    this.wake();
  }

  /** Whether it is drawn at all (its canvas is hidden otherwise). */
  set visible(on) {
    this.canvas.hidden = !on;
    if (on) {
      this.wake();
    } else if (this.frame) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    }
  }

  get visible() {
    return !this.canvas.hidden;
  }

  wake() {
    if (!this.frame && this.visible) this.frame = requestAnimationFrame((now) => this.draw(now));
  }

  /** The height on the face, in centimetres, that a share of the dots has reached from the brow down. */
  reached(share) {
    const k = Math.min(467, Math.max(0, share * 468 - 0.5));
    const below = Math.floor(k);
    const above = Math.min(467, below + 1);
    return this.heightAt[below] + (this.heightAt[above] - this.heightAt[below]) * (k - below);
  }

  draw(now) {
    this.frame = 0;
    const canvas = this.canvas;
    const ratio = Math.min(window.devicePixelRatio || 1, 2.5);
    const width = Math.round(canvas.clientWidth * ratio);
    const height = Math.round(canvas.clientHeight * ratio);
    if (!width || !height || !this.context) return;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const context = this.context;
    context.clearRect(0, 0, width, height);

    const { stage, share } = this.loading;
    const since = now - this.began;
    // Settling once ready: the turn eases out, and a face that fades goes.
    const settled = this.readyAt === null ? 0 : Math.min(1, (now - this.readyAt) / 700);
    const ease = settled * settled * (3 - 2 * settled);
    const opacity = this.fade ? 1 - ease : 1;
    if (opacity <= 0) {
      this.visible = false;
      return;
    }
    const swing = this.still || !this.turn ? 0 : 1 - ease;
    const yaw = 0.42 * swing * Math.sin((2 * Math.PI * since) / 6500);
    const pitch = 0.07 * swing * Math.sin((2 * Math.PI * since) / 9100);

    // How far the dots are lit, and where the line runs.
    const fetching = stage === 'fetching';
    const lit = fetching ? (share ?? 0) : 1;
    let line = null;
    if (fetching && share !== null && share > 0 && share < 1) line = share;
    else if (!this.still && (stage === 'starting' || (fetching && share === null))) line = ((since / 1900) % 1.25) - 0.1;

    const faceHeight = this.top - this.bottom;
    const scale = Math.min((this.height * height) / faceHeight, (0.86 * width) / this.across);
    const ox = width / 2;
    const oy = this.middle * height;
    const mid = (this.top + this.bottom) / 2;
    const radius = Math.max(1.1 * ratio, faceHeight * scale * this.dots);
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const [near, far] = [this.deep[1], this.deep[0]];

    const dim = new Path2D();
    const halo = new Path2D();
    const bright = new Path2D();
    const depth = [new Path2D(), new Path2D(), new Path2D(), new Path2D()];
    this.points.forEach((p, i) => {
      const x = p[0] * cy + p[2] * sy;
      const z = -p[0] * sy + p[2] * cy;
      const y = p[1] - mid;
      const y2 = y * cp - z * sp;
      const z2 = y * sp + z * cp;
      const sx = ox + x * scale;
      const syy = oy - y2 * scale;
      const rank = this.rank[i];
      if (this.halo) {
        halo.moveTo(sx + radius + 0.5 * ratio, syy);
        halo.arc(sx, syy, radius + 0.5 * ratio, 0, 2 * Math.PI);
      }
      if (line !== null && Math.abs(rank - line) < 0.025) {
        bright.moveTo(sx + radius * 1.35, syy);
        bright.arc(sx, syy, radius * 1.35, 0, 2 * Math.PI);
      } else if (rank < lit) {
        const nearness = (z2 - far) / (near - far);
        const bucket = depth[Math.max(0, Math.min(3, Math.floor(nearness * 4)))];
        bucket.moveTo(sx + radius, syy);
        bucket.arc(sx, syy, radius, 0, 2 * Math.PI);
      } else {
        dim.moveTo(sx + radius, syy);
        dim.arc(sx, syy, radius, 0, 2 * Math.PI);
      }
    });

    context.globalAlpha = opacity;
    if (this.halo) {
      context.fillStyle = 'rgba(19, 12, 34, 0.5)';
      context.fill(halo);
    }
    context.fillStyle = 'rgba(205, 178, 245, 0.2)';
    context.fill(dim);
    // Nearer dots brighter; over the camera's picture, all of them bright enough to see.
    const [faint, step] = this.halo ? [0.72, 0.09] : [0.45, 0.18];
    depth.forEach((path, k) => {
      context.fillStyle = `rgba(205, 178, 245, ${faint + step * k})`;
      context.fill(path);
    });
    if (line !== null && line > 0 && line < 1) {
      // Along where the dots have reached, a little wider than the face.
      const at = oy - (this.reached(line) - mid) * cp * scale;
      const half = (this.across / 2 + 1.2) * scale;
      context.strokeStyle = 'rgba(238, 240, 255, 0.55)';
      context.lineWidth = Math.max(1, 0.6 * ratio);
      context.beginPath();
      context.moveTo(ox - half, at);
      context.lineTo(ox + half, at);
      context.stroke();
    }
    context.fillStyle = '#eef0ff';
    context.fill(bright);
    context.globalAlpha = 1;

    // Moving while it waits; still once settled, or where less motion is asked for.
    const moving = !this.still && (stage === 'fetching' || stage === 'starting');
    if (moving || (this.readyAt !== null && settled < 1)) this.wake();
  }
}
