/**
 * Gyrolane's robots as they are built and as they look at you: four toys on
 * one wheel each, made here from simple shapes, with faces and emblems
 * painted on canvases. Nothing is downloaded for them.
 *
 * Quar wears QUAR's logo and colours, and its face is the logo's own mark:
 * the two upright bars are its eyes, and when it is happy the bar under them
 * joins them into the U.
 *
 * A robot's own axes: x ahead, y up from the bottom of its wheel, z to its
 * right. `Robot.group` is put where the race has it; its
 * shapes are drawn 11 cm high, and made `BOT.size` times larger.
 */

import { Parts, place, roundedBox } from './quar-kart.js?v=7d02315182';
import { BOT, ROBOTS, BACK_S, RISE_S } from './quar-gyrolane-race.js?v=7d02315182';

const WHITE = 0xf5f1fb;
const INK = 0x1a1428;
const STEEL = 0x4a4558;
const VIOLET_HI = 0xa855e0;
const VIOLET_LO = 0x7b3fe4;
const LILAC = 0xcdb2f5;

/** The faces, in the order they stand in the picture. */
const MOODS = ['calm', 'blink', 'happy', 'angry', 'dizzy', 'scared', 'proud', 'keen'];
const LIGHT = { quar: '#f3ecff', grumble: '#ffe2b8', biscuit: '#fff3cf', tock: '#a8fff2' };

// ------------------------------------------------------------------ pictures

/** QUAR's mark on its tile, `size` square, its corner at x, y. */
export function drawMark(g, x, y, size) {
  const k = size / 204;
  g.save();
  g.translate(x, y);
  g.scale(k, k);
  const tile = g.createLinearGradient(174, 30, 30, 174);
  tile.addColorStop(0, '#a855e0');
  tile.addColorStop(1, '#7b3fe4');
  g.fillStyle = tile;
  g.beginPath();
  g.roundRect(0, 0, 204, 204, 22);
  g.fill();
  g.fillStyle = '#ffffff';
  // The logo's own bars: two uprights and the one that joins them.
  g.fillRect(50, 27, 32, 150);
  g.fillRect(122, 27, 32, 150);
  g.fillRect(50, 145, 104, 32);
  g.restore();
}

/** One face, drawn from -1 to 1 each way, y down. */
function drawFace(g, id, mood) {
  const light = LIGHT[id];
  g.fillStyle = light;
  g.strokeStyle = light;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const bar = (x, y, w, h, r = 0.05) => { g.beginPath(); g.roundRect(x - w / 2, y - h / 2, w, h, r); g.fill(); };
  const line = (width, ...points) => { g.lineWidth = width; g.beginPath(); points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
  const curve = (width, x, y, r, from, to) => { g.lineWidth = width; g.beginPath(); g.arc(x, y, r, from, to); g.stroke(); };
  const swirl = (x, y, r) => { g.lineWidth = 0.09; g.beginPath(); for (let i = 0; i <= 40; i += 1) { const a = i * 0.36; const q = (r * i) / 40; const at = [x + Math.cos(a) * q, y + Math.sin(a) * q]; if (i) g.lineTo(...at); else g.moveTo(...at); } g.stroke(); };
  const dark = (draw) => { g.save(); g.globalCompositeOperation = 'destination-out'; draw(); g.restore(); };

  if (id === 'quar') {
    const eyes = (h, y = -0.08, w = 0.26) => { bar(-0.42, y, w, h); bar(0.42, y, w, h); };
    if (mood === 'calm') eyes(0.92);
    else if (mood === 'keen') { eyes(1.16, -0.04); }
    else if (mood === 'blink') eyes(0.14, 0.05, 0.34);
    else if (mood === 'happy') { eyes(1.2, -0.04); bar(0, 0.44, 1.1, 0.25); }
    else if (mood === 'proud') { eyes(0.5, 0.06); bar(0, 0.5, 0.84, 0.16); }
    else if (mood === 'angry') { eyes(0.72, 0.1); dark(() => { g.beginPath(); g.moveTo(-0.7, -0.62); g.lineTo(0, 0.06); g.lineTo(0.7, -0.62); g.lineTo(0, -0.9); g.fill(); }); line(0.12, [-0.68, -0.5], [-0.2, -0.16]); line(0.12, [0.68, -0.5], [0.2, -0.16]); }
    else if (mood === 'dizzy') { swirl(-0.44, -0.08, 0.36); swirl(0.44, -0.08, 0.36); line(0.1, [-0.3, 0.62], [-0.1, 0.5], [0.1, 0.62], [0.3, 0.5]); }
    else { bar(-0.44, -0.14, 0.24, 0.4, 0.12); bar(0.44, -0.14, 0.24, 0.4, 0.12); curve(0.1, 0, 0.7, 0.24, Math.PI * 1.15, Math.PI * 1.85); }
    return;
  }
  if (id === 'grumble') {
    // One great eye with a pupil, and a lid.
    const eye = (r, pupil = 0.2, look = 0) => { g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill(); dark(() => { g.beginPath(); g.arc(look, 0.02, pupil, 0, 7); g.fill(); }); g.beginPath(); g.arc(look - pupil * 0.35, -pupil * 0.35, pupil * 0.28, 0, 7); g.fill(); };
    const lid = (...points) => dark(() => { g.beginPath(); points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.fill(); });
    if (mood === 'dizzy') swirl(0, 0, 0.62);
    else if (mood === 'blink') line(0.16, [-0.55, 0.02], [0.55, 0.02]);
    else if (mood === 'happy') { curve(0.2, 0, 0.3, 0.52, Math.PI * 1.08, Math.PI * 1.92); }
    else if (mood === 'scared') eye(0.66, 0.11);
    else {
      eye(0.64, mood === 'keen' ? 0.28 : 0.23);
      if (mood === 'calm') lid([-1, -1], [1, -1], [1, -0.26], [-1, -0.26]);
      if (mood === 'angry') lid([-1, -1], [1, -1], [1, -0.5], [0, -0.02], [-1, -0.5]);
      if (mood === 'proud') lid([-1, -1], [1, -1], [1, -0.05], [-1, -0.05]);
    }
    return;
  }
  if (id === 'biscuit') {
    // Two round eyes that sparkle, and a small mouth.
    const eye = (x, r, pupil = 0.6) => { g.beginPath(); g.arc(x, -0.1, r, 0, 7); g.fill(); dark(() => { g.beginPath(); g.arc(x, -0.06, r * pupil, 0, 7); g.fill(); }); g.beginPath(); g.arc(x - r * 0.22, -0.1 - r * 0.24, r * 0.2, 0, 7); g.fill(); };
    if (mood === 'dizzy') { swirl(-0.42, -0.1, 0.34); swirl(0.42, -0.1, 0.34); curve(0.09, 0, 0.6, 0.12, 0, 7); }
    else if (mood === 'blink') { line(0.12, [-0.62, -0.06], [-0.24, -0.06]); line(0.12, [0.24, -0.06], [0.62, -0.06]); curve(0.08, 0, 0.3, 0.16, 0.3, Math.PI - 0.3); }
    else if (mood === 'happy' || mood === 'proud') { curve(0.13, -0.42, 0.06, 0.25, Math.PI * 1.05, Math.PI * 1.95); curve(0.13, 0.42, 0.06, 0.25, Math.PI * 1.05, Math.PI * 1.95); g.beginPath(); g.arc(0, 0.28, 0.24, 0, Math.PI); g.fill(); }
    else if (mood === 'scared') { eye(-0.44, 0.4, 0.36); eye(0.44, 0.4, 0.36); curve(0.08, 0, 0.62, 0.13, 0, 7); }
    else { eye(-0.42, 0.34); eye(0.42, 0.34); if (mood === 'angry') { line(0.11, [-0.72, -0.62], [-0.2, -0.42]); line(0.11, [0.72, -0.62], [0.2, -0.42]); line(0.08, [-0.14, 0.5], [0.14, 0.5]); } else curve(0.08, 0, 0.32, 0.18, 0.35, Math.PI - 0.35); }
    return;
  }
  // Tock: two slits, that narrow, slant and tick.
  const slit = (x, slant, h = 0.22, w = 0.62) => { g.save(); g.translate(x, 0); g.rotate(slant); bar(0, 0, w, h, h / 2); g.restore(); };
  if (mood === 'dizzy') { line(0.12, [-0.66, -0.2], [-0.24, 0.2]); line(0.12, [-0.24, -0.2], [-0.66, 0.2]); line(0.12, [0.66, -0.2], [0.24, 0.2]); line(0.12, [0.24, -0.2], [0.66, 0.2]); }
  else if (mood === 'blink') { slit(-0.45, 0, 0.08); slit(0.45, 0, 0.08); }
  else if (mood === 'happy' || mood === 'proud') { curve(0.16, -0.45, 0.24, 0.32, Math.PI * 1.12, Math.PI * 1.88); curve(0.16, 0.45, 0.24, 0.32, Math.PI * 1.12, Math.PI * 1.88); }
  else if (mood === 'scared') { slit(-0.45, 0, 0.46, 0.4); slit(0.45, 0, 0.46, 0.4); }
  else { const slant = mood === 'angry' ? 0.42 : mood === 'keen' ? 0.24 : 0.1; slit(-0.45, slant, mood === 'keen' ? 0.28 : 0.22); slit(0.45, -slant, mood === 'keen' ? 0.28 : 0.22); }
}

/** An emblem for each: QUAR's mark, a nut, a biscuit with a bite out of it, a clock's face. */
function drawEmblem(g, id, size) {
  g.save();
  g.scale(size / 2, size / 2);
  g.translate(1, 1);
  const disc = (colour, r) => { g.fillStyle = colour; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill(); };
  if (id === 'quar') { drawMark(g, -1, -1, 2); g.restore(); return; }
  if (id === 'grumble') {
    disc('#2a2233', 1);
    g.fillStyle = '#ffd9cf';
    g.beginPath();
    for (let i = 0; i < 6; i += 1) g.lineTo(Math.cos((i * Math.PI) / 3) * 0.78, Math.sin((i * Math.PI) / 3) * 0.78);
    g.fill();
    disc('#ff6b57', 0.36);
  } else if (id === 'biscuit') {
    disc('#fff3d6', 1);
    disc('#d98b2b', 0.8);
    g.fillStyle = '#6b3b14';
    for (const [x, y] of [[-0.3, -0.3], [0.1, -0.05], [-0.35, 0.25], [0.15, 0.42], [0.05, -0.5]]) { g.beginPath(); g.arc(x, y, 0.11, 0, 7); g.fill(); }
    g.fillStyle = '#fff3d6';
    for (const [x, y, r] of [[0.66, -0.5, 0.3], [0.86, -0.16, 0.22], [0.4, -0.8, 0.2]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
  } else {
    disc('#0f2f33', 1);
    disc('#e9fffb', 0.8);
    g.strokeStyle = '#0f2f33';
    g.lineCap = 'round';
    g.lineWidth = 0.1;
    for (let i = 0; i < 12; i += 1) { const a = (i * Math.PI) / 6; g.beginPath(); g.moveTo(Math.cos(a) * 0.62, Math.sin(a) * 0.62); g.lineTo(Math.cos(a) * 0.7, Math.sin(a) * 0.7); g.stroke(); }
    g.lineWidth = 0.14;
    g.beginPath(); g.moveTo(0, -0.5); g.lineTo(0, 0); g.lineTo(0.34, 0.2); g.stroke();
  }
  g.restore();
}

/** A picture on a canvas that can be painted again when the browser takes the graphics away. */
export function picture(THREE, width, height, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.repaint = () => {
    const g = canvas.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, width, height);
    paint(g, width, height);
    texture.needsUpdate = true;
  };
  texture.repaint();
  return texture;
}

const CELL = 128;

export function robotPictures(THREE) {
  const faces = picture(THREE, CELL * MOODS.length, CELL * ROBOTS.length, (g) => {
    ROBOTS.forEach(({ id }, row) => MOODS.forEach((mood, column) => {
      // Each in a sheet of its own first: what is rubbed out of one leaves the others alone.
      const sheet = document.createElement('canvas');
      sheet.width = CELL;
      sheet.height = CELL;
      const s = sheet.getContext('2d');
      s.translate(CELL / 2, CELL / 2);
      s.scale(CELL * 0.46, CELL * 0.46);
      drawFace(s, id, mood);
      g.fillStyle = '#000000';
      g.fillRect(column * CELL, row * CELL, CELL, CELL);
      g.drawImage(sheet, column * CELL, row * CELL);
    }));
  });
  const emblems = picture(THREE, 1024, 256, (g) => ROBOTS.forEach(({ id }, n) => { g.save(); g.translate(n * 256, 0); drawEmblem(g, id, 256); g.restore(); }));
  return { faces, emblems };
}

// ------------------------------------------------------------------ shapes

/** Something added in a colour that changes from its foot to its top. */
function shaded(THREE, parts, geometry, low, high, matrix) {
  const from = parts.count;
  parts.add(geometry, 0xffffff, matrix);
  let bottom = Infinity;
  let top = -Infinity;
  for (let i = from; i < parts.count; i += 1) { bottom = Math.min(bottom, parts.position[i * 3 + 1]); top = Math.max(top, parts.position[i * 3 + 1]); }
  const a = new THREE.Color(low);
  const b = new THREE.Color(high);
  const c = new THREE.Color();
  for (let i = from; i < parts.count; i += 1) {
    c.lerpColors(a, b, (parts.position[i * 3 + 1] - bottom) / (top - bottom || 1));
    parts.colour[i * 3] = c.r;
    parts.colour[i * 3 + 1] = c.g;
    parts.colour[i * 3 + 2] = c.b;
  }
}

/** Something thinner at the top than at its foot. */
function tapered(geometry, at) {
  const p = geometry.attributes.position;
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  for (let i = 0; i < p.count; i += 1) {
    const k = 1 + (at - 1) * ((p.getY(i) - min.y) / (max.y - min.y));
    p.setX(i, p.getX(i) * k);
    p.setZ(i, p.getZ(i) * k);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** The part of a face plate the face is painted on, seen from in front: its picture's row for robot `n`. */
function faced(geometry, n, width, height) {
  const p = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  const clamp = (v) => Math.min(0.995, Math.max(0.005, v));
  for (let i = 0; i < p.count; i += 1) uv.setXY(i, clamp(0.5 - p.getZ(i) / width) / MOODS.length, (ROBOTS.length - 1 - n + clamp(0.5 + p.getY(i) / height)) / ROBOTS.length);
  return geometry;
}

/** Robot `n`'s emblem, `size` across: a square for QUAR's tile, a disc for the others. */
function emblem(THREE, n, size) {
  const geometry = n === 0 ? new THREE.PlaneGeometry(size, size) : new THREE.CircleGeometry(size / 2, 28);
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i += 1) uv.setX(i, (n + uv.getX(i)) / ROBOTS.length);
  return geometry;
}

const turned = (THREE, points, segments = 32) => new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), segments);

/** An arm hung from its shoulder: a joint, a sleeve and a mitten. `side` 1 its right. */
function arm(THREE, { joint, sleeve, hand, thick, long, big }) {
  const parts = new Parts(THREE);
  parts.add(new THREE.SphereGeometry(thick * 1.25, 16, 12), joint);
  parts.add(new THREE.CapsuleGeometry(thick * 0.72, long, 6, 12), sleeve, place(THREE, 0, -long * 0.62, 0));
  parts.add(roundedBox(THREE, big, big * 0.92, big * 0.8, big * 0.36, 3), hand, place(THREE, 0.0006, -long * 1.28, 0));
  parts.add(new THREE.CapsuleGeometry(big * 0.16, big * 0.3, 4, 8), hand, place(THREE, big * 0.5, -long * 1.2, 0, 0, 0, 0.6));
  return parts.geometry();
}

/** The wheel as it is drawn. */
const HUB = BOT.wheel / BOT.size;

/** The arch over its wheel and the fork that holds it. */
function fork(THREE, parts, wide, colour, metal) {
  const w = wide / 2 + 0.0022;
  const profile = [[0.0264, -w], [0.0286, -w + 0.0016], [0.0286, w - 0.0016], [0.0264, w], [0.0264, -w]];
  const arch = new THREE.BoxGeometry(1, 1, 1, 26, 1, 1);
  const p = arch.attributes.position;
  for (let i = 0; i < p.count; i += 1) {
    // From low behind the wheel, over its top, to a little ahead of it.
    const a = Math.PI * (0.27 + (0.5 - p.getX(i)) * 0.71);
    const far = p.getY(i) > 0 ? profile[1][0] : profile[0][0];
    const taper = 1 - 0.3 * Math.max(0, Math.abs(p.getX(i)) * 2 - 0.8) * 5 * 0.5;
    p.setXYZ(i, Math.cos(a) * far, Math.sin(a) * far, p.getZ(i) * 2 * w * taper);
  }
  arch.computeVertexNormals();
  parts.add(arch, colour, place(THREE, 0, HUB, 0));
  for (const side of [-1, 1]) {
    parts.add(roundedBox(THREE, 0.0085, 0.032, 0.003, 0.0012), metal, place(THREE, 0, HUB + 0.014, side * (w + 0.001)));
    parts.add(new THREE.CylinderGeometry(0.0052, 0.0052, 0.0036, 20), metal, place(THREE, 0, HUB, side * (w + 0.0012), Math.PI / 2, 0, 0));
  }
}

/** Each robot's body, head and arms, and where they hang. */
const BUILDS = {
  quar(THREE, n) {
    const body = new Parts(THREE);
    const head = new Parts(THREE);
    const badges = new Parts(THREE);
    const headBadges = new Parts(THREE);
    fork(THREE, body, 0.018, WHITE, WHITE);
    shaded(THREE, body, roundedBox(THREE, 0.031, 0.031, 0.036, 0.0085, 4), VIOLET_LO, VIOLET_HI, place(THREE, 0, 0.0685, 0));
    body.add(roundedBox(THREE, 0.026, 0.006, 0.03, 0.0026, 3), INK, place(THREE, 0, 0.0525, 0));
    body.add(roundedBox(THREE, 0.0325, 0.0034, 0.0375, 0.0016, 2), WHITE, place(THREE, 0, 0.0575, 0));
    body.add(new THREE.CylinderGeometry(0.0072, 0.0092, 0.006, 24), INK, place(THREE, 0, 0.0855, 0));
    badges.add(emblem(THREE, n, 0.0205), 0xffffff, place(THREE, 0.0158, 0.0695, 0, 0, Math.PI / 2, 0));
    badges.add(emblem(THREE, n, 0.0235), 0xffffff, place(THREE, -0.0158, 0.0695, 0, 0, -Math.PI / 2, 0));
    // The head, its foot at the neck: a white tile with the viewfinder's brackets at its corners.
    head.add(roundedBox(THREE, 0.027, 0.0285, 0.0405, 0.0075, 4), WHITE, place(THREE, 0, 0.0145, 0));
    for (const y of [-1, 1]) {
      for (const z of [-1, 1]) {
        head.add(roundedBox(THREE, 0.0036, 0.0024, 0.0116, 0.001), VIOLET_LO, place(THREE, 0.0128, 0.0145 + y * 0.0134, z * 0.0146));
        head.add(roundedBox(THREE, 0.0036, 0.0088, 0.0024, 0.001), VIOLET_LO, place(THREE, 0.0128, 0.0145 + y * 0.0103, z * 0.0194));
      }
    }
    for (const z of [-1, 1]) {
      shaded(THREE, head, new THREE.CylinderGeometry(0.0072, 0.0072, 0.0042, 24), VIOLET_LO, VIOLET_HI, place(THREE, -0.001, 0.0145, z * 0.0212, Math.PI / 2, 0, 0));
      head.add(new THREE.CylinderGeometry(0.0034, 0.0034, 0.005, 16), WHITE, place(THREE, -0.001, 0.0145, z * 0.0214, Math.PI / 2, 0, 0));
    }
    headBadges.add(emblem(THREE, n, 0.0195), 0xffffff, place(THREE, -0.0006, 0.02895, 0, -Math.PI / 2, 0, -Math.PI / 2));
    headBadges.add(emblem(THREE, n, 0.0205), 0xffffff, place(THREE, -0.0138, 0.0145, 0, 0, -Math.PI / 2, 0));
    const visor = faced(roundedBox(THREE, 0.0042, 0.0212, 0.0335, 0.0052, 4), n, 0.03, 0.0195).applyMatrix4(place(THREE, 0.0128, 0.0145, 0));
    return { wide: 0.018, body, head, badges, headBadges, visor, neck: 0.0868, shoulder: [0, 0.0765, 0.0215], arm: arm(THREE, { joint: WHITE, sleeve: VIOLET_LO, hand: WHITE, thick: 0.0043, long: 0.016, big: 0.0088 }), hang: 0.34 };
  },
  grumble(THREE, n) {
    const coral = ROBOTS[n].colour;
    const body = new Parts(THREE);
    const head = new Parts(THREE);
    const badges = new Parts(THREE);
    const headBadges = new Parts(THREE);
    fork(THREE, body, 0.023, STEEL, STEEL);
    shaded(THREE, body, turned(THREE, [[0.0001, 0], [0.013, 0.0005], [0.0205, 0.005], [0.0248, 0.0135], [0.0252, 0.022], [0.0235, 0.028], [0.0001, 0.0285]], 40), 0xc9402f, coral, place(THREE, 0, 0.0505, 0));
    body.add(new THREE.TorusGeometry(0.0246, 0.0017, 10, 44), STEEL, place(THREE, 0, 0.0695, 0, Math.PI / 2, 0, 0));
    for (let i = 0; i < 10; i += 1) { const a = (i / 10) * 7 + 0.3; body.add(new THREE.SphereGeometry(0.0013, 8, 6), 0xd9d4e2, place(THREE, Math.cos(a) * 0.0262, 0.0695, Math.sin(a) * 0.0262)); }
    for (const z of [-1, 1]) {
      body.add(new THREE.CylinderGeometry(0.0028, 0.0028, 0.03, 14), 0xb9b4c6, place(THREE, -0.0235, 0.074, z * 0.0085, 0, 0, 0.12));
      body.add(new THREE.CylinderGeometry(0.0034, 0.0028, 0.004, 14), INK, place(THREE, -0.0254, 0.0897, z * 0.0085, 0, 0, 0.12));
    }
    badges.add(emblem(THREE, n, 0.013), 0xffffff, place(THREE, 0.0236, 0.0605, 0, 0, Math.PI / 2, 0).multiply(place(THREE, 0, 0, 0, 0.3, 0, 0)));
    shaded(THREE, head, turned(THREE, [[0.0238, 0], [0.0242, 0.006], [0.0222, 0.0165], [0.0172, 0.0243], [0.0095, 0.029], [0.0001, 0.0305]], 40), coral, 0xff8a72, place(THREE, 0, 0, 0));
    head.add(new THREE.TorusGeometry(0.0128, 0.0026, 12, 36), STEEL, place(THREE, 0.0205, 0.0125, 0, 0, Math.PI / 2, 0));
    head.add(roundedBox(THREE, 0.0095, 0.0052, 0.0325, 0.0022, 3), INK, place(THREE, 0.0215, 0.0243, 0, 0, 0, -0.32));
    head.add(new THREE.SphereGeometry(0.0035, 14, 10), STEEL, place(THREE, 0, 0.0305, 0));
    const eye = new THREE.SphereGeometry(0.0122, 28, 18).scale(0.55, 1, 1);
    const visor = faced(eye, n, 0.0205, 0.0205).applyMatrix4(place(THREE, 0.0205, 0.0125, 0));
    return { wide: 0.023, body, head, badges, headBadges, visor, neck: 0.0795, shoulder: [0, 0.0755, 0.0262], arm: arm(THREE, { joint: STEEL, sleeve: STEEL, hand: coral, thick: 0.0056, long: 0.0165, big: 0.0145 }), hang: 0.42 };
  },
  biscuit(THREE, n) {
    const amber = ROBOTS[n].colour;
    const body = new Parts(THREE);
    const head = new Parts(THREE);
    const badges = new Parts(THREE);
    const headBadges = new Parts(THREE);
    fork(THREE, body, 0.017, 0xfff3d6, amber);
    shaded(THREE, body, new THREE.SphereGeometry(1, 32, 22), 0xe08a10, amber, place(THREE, 0, 0.0645, 0, 0, 0, 0, 0.0186, 0.0165, 0.0195));
    body.add(new THREE.SphereGeometry(1, 28, 18), 0xfff3d6, place(THREE, 0.0042, 0.0635, 0, 0, 0, 0, 0.0158, 0.0138, 0.0162));
    badges.add(emblem(THREE, n, 0.0118), 0xffffff, place(THREE, 0.0203, 0.0645, 0, 0, Math.PI / 2, 0));
    badges.add(emblem(THREE, n, 0.0118), 0xffffff, place(THREE, -0.0188, 0.0645, 0, 0, -Math.PI / 2, 0));
    shaded(THREE, head, new THREE.SphereGeometry(1, 40, 26), amber, 0xffcb5e, place(THREE, 0, 0.0172, 0, 0, 0, 0, 0.0228, 0.0203, 0.0252));
    for (const z of [-1, 1]) {
      head.add(new THREE.TorusGeometry(0.0062, 0.0022, 10, 24), 0xfff3d6, place(THREE, -0.002, 0.0315, z * 0.0172, 0.5 * z, 0, 0));
      head.add(new THREE.SphereGeometry(0.005, 14, 10), 0xe08a10, place(THREE, -0.002, 0.0315, z * 0.0172, 0, 0, 0, 1, 1, 0.5));
    }
    head.add(new THREE.CylinderGeometry(0.0007, 0.001, 0.0125, 8), INK, place(THREE, -0.004, 0.0425, 0, 0, 0, 0.18));
    head.add(new THREE.SphereGeometry(0.0032, 14, 10), 0xff6b57, place(THREE, -0.0052, 0.0498, 0));
    const face = new THREE.SphereGeometry(1, 36, 22).scale(0.0128, 0.0136, 0.0212);
    const visor = faced(face, n, 0.0345, 0.0222).applyMatrix4(place(THREE, 0.0118, 0.0165, 0));
    return { wide: 0.017, body, head, badges, headBadges, visor, neck: 0.0762, shoulder: [0, 0.0705, 0.0202], arm: arm(THREE, { joint: 0xfff3d6, sleeve: amber, hand: 0xfff3d6, thick: 0.0036, long: 0.0095, big: 0.0082 }), hang: 0.62 };
  },
  tock(THREE, n) {
    const teal = ROBOTS[n].colour;
    const body = new Parts(THREE);
    const head = new Parts(THREE);
    const badges = new Parts(THREE);
    const headBadges = new Parts(THREE);
    fork(THREE, body, 0.016, INK, INK);
    // A metronome: broad at its foot, narrow at the shoulders, its needle on its chest.
    shaded(THREE, body, tapered(roundedBox(THREE, 0.033, 0.041, 0.039, 0.0055, 4), 0.56), 0x0d8f86, teal, place(THREE, 0, 0.0715, 0));
    body.add(roundedBox(THREE, 0.035, 0.004, 0.041, 0.0018, 2), INK, place(THREE, 0, 0.0525, 0));
    body.add(tapered(roundedBox(THREE, 0.0025, 0.03, 0.02, 0.001, 2), 0.62), 0x0f2f33, place(THREE, 0.0132, 0.0715, 0, 0, 0, 0.17));
    body.add(new THREE.CylinderGeometry(0.0034, 0.0046, 0.0085, 20), INK, place(THREE, 0, 0.0955, 0));
    badges.add(emblem(THREE, n, 0.0135), 0xffffff, place(THREE, -0.0142, 0.0685, 0, 0, -Math.PI / 2, 0).multiply(place(THREE, 0, 0, 0, -0.17, 0, 0)));
    shaded(THREE, head, roundedBox(THREE, 0.023, 0.0165, 0.0385, 0.0072, 4), teal, 0x5fe8d8, place(THREE, 0, 0.0085, 0));
    for (const z of [-1, 1]) head.add(tapered(roundedBox(THREE, 0.0075, 0.0125, 0.0018, 0.0008, 2), 0.35), INK, place(THREE, -0.004, 0.0205, z * 0.0135, z * -0.22, 0, 0.25));
    const visor = faced(roundedBox(THREE, 0.0042, 0.0088, 0.0335, 0.0036, 4), n, 0.032, 0.0135).applyMatrix4(place(THREE, 0.0108, 0.0088, 0));
    const needle = new Parts(THREE);
    needle.add(new THREE.CylinderGeometry(0.0006, 0.0006, 0.025, 8), 0xe9fffb, place(THREE, 0, 0.0125, 0));
    needle.add(roundedBox(THREE, 0.0022, 0.0048, 0.0058, 0.0009), 0xffb21e, place(THREE, 0, 0.0165, 0));
    return { wide: 0.016, body, head, badges, headBadges, visor, needle: { geometry: needle.geometry(), at: [0.0168, 0.0575, 0], tilt: 0.17 }, neck: 0.099, shoulder: [0, 0.0855, 0.0142], arm: arm(THREE, { joint: INK, sleeve: teal, hand: INK, thick: 0.0032, long: 0.021, big: 0.0078 }), hang: 0.3 };
  },
};

/** The wheel: a soft round tyre with a tread cut in it, and a rim with the robot's emblem at its middle. */
function wheelShapes(THREE, n, wide) {
  const h = wide / 2;
  const r = HUB;
  const tyre = new Parts(THREE);
  tyre.add(turned(THREE, [[r * 0.6, -h * 0.9], [r * 0.86, -h], [r * 0.955, -h * 0.72], [r * 0.985, -h * 0.3], [r * 0.985, h * 0.3], [r * 0.955, h * 0.72], [r * 0.86, h], [r * 0.6, h * 0.9]], 40), 0x23202c, place(THREE, 0, 0, 0, Math.PI / 2, 0, 0));
  for (let i = 0; i < 20; i += 1) {
    for (const side of [-1, 1]) {
      const a = ((i + (side > 0 ? 0.5 : 0)) / 20) * Math.PI * 2;
      const lug = roundedBox(THREE, 0.0014, 0.0042, h * 0.86, 0.0005, 1);
      tyre.add(lug, 0x2e2a3a, new THREE.Matrix4().makeRotationZ(a).multiply(place(THREE, r * 0.985, 0, side * h * 0.44, side * 0.42, 0, 0)));
    }
  }
  const rim = new Parts(THREE);
  const colour = [WHITE, STEEL, 0xfff3d6, 0x0f2f33][n];
  rim.add(turned(THREE, [[0.0001, -h * 0.72], [r * 0.4, -h * 0.72], [r * 0.6, -h * 0.94], [r * 0.64, -h * 0.94], [r * 0.64, h * 0.94], [r * 0.6, h * 0.94], [r * 0.4, h * 0.72], [0.0001, h * 0.72]], 36), colour, place(THREE, 0, 0, 0, Math.PI / 2, 0, 0));
  const caps = new Parts(THREE);
  for (const side of [-1, 1]) caps.add(emblem(THREE, n, n ? r * 0.76 : r * 0.62), 0xffffff, place(THREE, 0, 0, side * (h * 0.72 + 0.0004), 0, side > 0 ? 0 : Math.PI, 0));
  return { tyre: tyre.geometry(), rim: rim.geometry(), caps: caps.geometry() };
}

/** What a robot holds over its head until it is used, and what lies in the cells: made once for all four. */
export function itemShapes(THREE) {
  const magnet = new Parts(THREE);
  magnet.add(new THREE.TorusGeometry(0.0072, 0.0028, 12, 24, Math.PI), 0xff5a4a, place(THREE, 0, 0.002, 0));
  for (const x of [-1, 1]) {
    magnet.add(new THREE.CylinderGeometry(0.0028, 0.0028, 0.006, 14), 0xff5a4a, place(THREE, x * 0.0072, -0.001, 0));
    magnet.add(new THREE.CylinderGeometry(0.0029, 0.0029, 0.0036, 14), WHITE, place(THREE, x * 0.0072, -0.0056, 0));
  }
  const spring = new Parts(THREE);
  class Coil extends THREE.Curve {
    getPoint(t, out = new THREE.Vector3()) { const a = t * Math.PI * 7; return out.set(Math.cos(a) * 0.0062, -0.0075 + t * 0.015, Math.sin(a) * 0.0062); }
  }
  spring.add(new THREE.TubeGeometry(new Coil(), 80, 0.0013, 8), 0x9dffb0);
  for (const y of [-1, 1]) spring.add(new THREE.CylinderGeometry(0.0082, 0.0082, 0.0018, 24), WHITE, place(THREE, 0, y * 0.0084, 0));
  const pulse = new Parts(THREE);
  pulse.add(new THREE.SphereGeometry(0.0046, 20, 14), 0x8fd8ff);
  for (const [a, b] of [[0.5, 0], [-0.5, 1.2]]) pulse.add(new THREE.TorusGeometry(0.0092, 0.001, 8, 36), WHITE, place(THREE, 0, 0, 0, Math.PI / 2 + a, b, 0));
  return { magnet: magnet.geometry(), spring: spring.geometry(), pulse: pulse.geometry() };
}

// ------------------------------------------------------------------ a robot, drawn

export class Robot {
  constructor(THREE, n, shared) {
    const { id, tall } = ROBOTS[n];
    this.THREE = THREE;
    this.n = n;
    this.id = id;
    this.group = new THREE.Group();
    this.group.name = `robot ${id}`;
    this.sized = new THREE.Group();
    this.sized.scale.setScalar(tall * BOT.size);
    this.group.add(this.sized);
    const build = BUILDS[id](THREE, n);
    this.build = build;
    const { paint, tyre, badge } = shared;
    const mesh = (geometry, material, cast = true) => { const m = new THREE.Mesh(geometry, material); m.castShadow = cast; m.receiveShadow = true; return m; };

    const wheel = wheelShapes(THREE, n, build.wide);
    this.wheel = new THREE.Group();
    this.wheel.position.y = HUB;
    this.wheel.add(mesh(wheel.tyre, tyre), mesh(wheel.rim, paint, false), mesh(wheel.caps, badge, false));
    // The gyro: a ring of light each side of the wheel, its colour how well it balances.
    this.light = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    const ring = new Parts(THREE);
    for (const side of [-1, 1]) ring.add(new THREE.TorusGeometry(HUB * 0.72, 0.0011, 8, 44), 0xffffff, place(THREE, 0, 0, side * (build.wide / 2 + 0.0002)));
    this.ring = mesh(ring.geometry(), this.light, false);
    this.ring.position.y = HUB;

    // What stands on it, squashed a little when it lands.
    this.upper = new THREE.Group();
    this.upper.add(mesh(build.body.geometry(), paint));
    if (build.badges.count) this.upper.add(mesh(build.badges.geometry(), badge, false));
    this.head = new THREE.Group();
    this.head.position.y = build.neck;
    this.head.add(mesh(build.head.geometry(), paint));
    if (build.headBadges.count) this.head.add(mesh(build.headBadges.geometry(), badge, false));
    this.face = shared.faces.clone();
    this.face.needsUpdate = true;
    this.visor = mesh(build.visor, new THREE.MeshPhysicalMaterial({ color: 0x0b0812, roughness: 0.16, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, emissive: 0xffffff, emissiveMap: this.face, emissiveIntensity: 1.35 }), false);
    this.head.add(this.visor);
    this.upper.add(this.head);
    this.arms = [-1, 1].map((side) => {
      const hung = new THREE.Group();
      hung.position.set(build.shoulder[0], build.shoulder[1], side * build.shoulder[2]);
      const m = mesh(build.arm, paint);
      if (side < 0) m.scale.z = -1;
      hung.add(m);
      hung.userData.side = side;
      hung.rotation.order = 'ZXY';
      this.upper.add(hung);
      return hung;
    });
    if (build.needle) {
      this.needle = mesh(build.needle.geometry, paint, false);
      this.needle.position.set(...build.needle.at);
      this.upper.add(this.needle);
    }
    this.sized.add(this.wheel, this.ring, this.upper);

    this.colour = new THREE.Color(ROBOTS[n].colour);
    this.shown = { out: build.hang, swing: 0, lift: 0, look: 0, nod: 0, squash: 0 };
    this.blinkAt = 1 + n * 0.7;
    this.mood = null;
    this.tick = n * 1.7;
    this.m = new THREE.Matrix4();
  }

  setMood(mood) {
    if (mood === this.mood) return;
    this.mood = mood;
    this.face.offset.x = Math.max(0, MOODS.indexOf(mood)) / MOODS.length;
  }

  /**
   * As the race has it now. `look`, which way its head turns (radians to its
   * left), and `cheer`, 0 to 1, how high its arms go.
   */
  update(dt, bot, pose, { look = 0, cheer = 0 } = {}) {
    const { THREE, shown, build } = this;
    this.tick += dt;
    const { group } = this;
    group.position.fromArray(pose.at);
    group.quaternion.fromArray(pose.turn);
    // Taken up and set down again, it shrinks to nothing and grows back.
    let size = 1;
    if (bot.mode === 'back') {
      const f = bot.since / BACK_S;
      size = f < 0.5 ? 1 - f * 2 : Math.min(1, (f - 0.5) * 2 * 1.15);
    }
    group.scale.setScalar(Math.max(0.001, size));
    this.wheel.rotation.z = -bot.spin;

    const air = bot.mode === 'air';
    const down = bot.mode === 'tumble';
    const rising = bot.mode === 'rise' ? Math.sin(Math.min(1, bot.since / RISE_S) * Math.PI) : 0;
    const off = bot.parked ? 0 : 1 - bot.balance;
    const ease = 1 - Math.exp(-dt * 14);
    const flail = down ? Math.sin(this.tick * 26) * 0.8 : bot.shaken > 0 ? Math.sin(this.tick * 21) * 0.7 : 0;
    // Arms out to balance, up in the air, tucked in a somersault.
    const tucked = bot.flipping ? 1 : 0;
    const out = Math.min(2.7, build.hang + off * 1.5 + (air ? 0.9 : 0) * (1 - tucked) + cheer * 2.1 + rising * 0.6 + (down ? 1 : 0));
    shown.out += (out - shown.out) * ease;
    const swing = tucked ? 1.5 : Math.max(-1, Math.min(1, -bot.pitch * 1.5)) + (bot.parked ? Math.sin(this.tick * 1.6) * 0.07 : 0);
    shown.swing += (swing - shown.swing) * ease;
    for (const hung of this.arms) {
      const { side } = hung.userData;
      // The arm on the high side of a lean goes out further.
      const lean = bot.parked ? 0 : side * bot.roll * 0.8;
      hung.rotation.set(-side * Math.max(0.05, shown.out + lean + flail * side + (cheer ? Math.sin(this.tick * 17 + side) * 0.22 * cheer : 0)), 0, shown.swing);
    }
    // The head keeps nearer upright than the body, and looks where it is going.
    shown.look += (Math.max(-1.3, Math.min(1.3, look)) - shown.look) * (1 - Math.exp(-dt * 7));
    this.head.rotation.set(bot.parked ? 0 : bot.roll * 0.35 + flail * 0.25, shown.look, bot.parked ? Math.sin(this.tick * 1.1) * 0.04 : bot.pitch * 0.45 + flail * 0.2);
    shown.squash += (bot.squash - shown.squash) * (1 - Math.exp(-dt * 30));
    const bob = bot.parked ? Math.sin(this.tick * 2.3) * 0.012 : cheer * Math.abs(Math.sin(this.tick * 9)) * 0.05;
    this.upper.scale.set(1 + shown.squash * 0.16, 1 - shown.squash * 0.2 + bob, 1 + shown.squash * 0.16);
    if (this.needle) this.needle.rotation.set(Math.sin(this.tick * 6.6) * 0.42, 0, build.needle.tilt);

    this.blinkAt -= dt;
    if (this.blinkAt < -0.12) this.blinkAt = 1.6 + ((this.tick * 7.13) % 2.8);
    const calm = bot.mood === 'calm' || bot.mood === 'keen';
    this.setMood(down ? 'dizzy' : calm && this.blinkAt < 0 ? 'blink' : bot.mood === 'calm' && bot.boost > 0 ? 'keen' : bot.mood);

    const c = this.light.color.copy(this.colour).lerp(new THREE.Color(0xffffff), 0.35);
    if (!bot.parked) {
      if (off > 0.45 || down) c.set(0xff4a3a);
      else if (off > 0.22 || bot.shaken > 0) c.set(0xffb21e);
    }
    const flicker = bot.fresh > 0 || bot.shaken > 0 ? 0.55 + 0.45 * Math.sign(Math.sin(this.tick * 40)) : 1;
    c.multiplyScalar((bot.boost > 0 ? 2.4 : 1.5) * flicker);
  }
}

/** Your best lap, see-through: Quar's own shapes in one pale light, which nothing touches. */
export class GhostRobot {
  constructor(THREE, model) {
    this.group = new THREE.Group();
    this.group.name = 'ghost';
    this.group.visible = false;
    const material = new THREE.MeshStandardMaterial({ color: 0xbfa6ff, emissive: 0x4a2fb0, roughness: 0.4, transparent: true, opacity: 0.38, depthWrite: false });
    model.sized.updateWorldMatrix(true, true);
    const from = new THREE.Matrix4().copy(model.sized.matrixWorld).invert();
    model.sized.traverse((part) => {
      if (!part.isMesh || part.material === model.light || part.material.map) return;
      const mesh = new THREE.Mesh(part.geometry, material);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.multiplyMatrices(from, part.matrixWorld);
      mesh.renderOrder = 6;
      this.group.add(mesh);
    });
  }
}

export { MOODS, LILAC };
