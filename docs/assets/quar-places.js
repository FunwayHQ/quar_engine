/**
 * What the demos of places on a map draw (signposts.html, notes-here.html,
 * treasure-hunt.html): a signpost with an arrow board for each place it
 * points to and a compass rose at its foot, the Sun, a note on a stand, a
 * treasure chest that opens, an arrow that floats ahead of the phone and
 * points the way, and their sounds.
 *
 * Everything is built from Three.js shapes when the page starts, in metres,
 * each with its origin on the ground at its foot and +Y up; the page scales
 * it to the session's units. Each is handed the page's Three.js and imports
 * nothing. Nothing is downloaded.
 */

import { pictureTexture } from './quar-shared.js?v=bdd4c19e25';

/** The site's colours, from the logo. */
export const COLOURS = {
  violet: 0x7b3fe4,
  lilac: 0xcdb2f5,
  amber: 0xffb84d,
  coral: 0xff7a6b,
  teal: 0x2fb5a5,
  cream: 0xf4ecd8,
  ink: 0x241a3f,
  night: 0x130c22,
  wood: 0x8a5a33,
  darkWood: 0x4a2c18,
  brass: 0xc9a24a,
  gold: 0xffc94a,
};

const FONT = '"Atkinson Hyperlegible Next", system-ui, -apple-system, "Segoe UI", sans-serif';

const hex = (colour) => `#${colour.toString(16).padStart(6, '0')}`;
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smoothstep = (x) => {
  const u = clamp01(x);
  return u * u * (3 - 2 * u);
};

/** Load the site's font before words are drawn on canvases (a canvas does not wait for it). */
export async function fontsReady() {
  if (!document.fonts || !document.fonts.load) return;
  try {
    await Promise.all([document.fonts.load(`800 40px ${FONT}`), document.fonts.load(`500 40px ${FONT}`)]);
  } catch {
    // Drawn in the system's font.
  }
}

function canvasTexture(THREE, canvas) {
  const texture = pictureTexture(THREE, canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** Words cut into lines no wider than `width` on `context`, at most `most` lines (the last ending in an ellipsis where cut short). */
function wrap(context, words, width, most) {
  const lines = [];
  let line = '';
  for (const word of String(words).split(/\s+/).filter(Boolean)) {
    const tried = line ? `${line} ${word}` : word;
    if (context.measureText(tried).width <= width || !line) line = tried;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (lines.length > most) {
    lines.length = most;
    let last = lines[most - 1];
    while (last.length > 1 && context.measureText(`${last}…`).width > width) last = last.slice(0, -1);
    lines[most - 1] = `${last.trimEnd()}…`;
  }
  return lines;
}

/** A soft round shade on the ground, a metre across: what stands on it looks set down. */
function shadeDisc(THREE, darkness = 0.45) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, `rgba(0,0,0,${darkness})`);
  gradient.addColorStop(0.55, `rgba(0,0,0,${darkness * 0.45})`);
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 128, 128);
  const material = new THREE.MeshBasicMaterial({ map: canvasTexture(THREE, canvas), transparent: true, depthWrite: false, toneMapped: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material);
  mesh.position.y = 0.003;
  mesh.renderOrder = -1;
  return mesh;
}

// ------------------------------------------------------------- the signpost

/** How tall the post stands, and how far its boards reach from it. */
export const POST = { height: 2.05, radius: 0.045, board: 0.64, boardHeight: 0.13, spacing: 0.165, top: 1.86 };

const BOARD_COLOURS = [
  { board: COLOURS.cream, words: COLOURS.ink },
  { board: COLOURS.violet, words: 0xffffff },
  { board: COLOURS.amber, words: COLOURS.ink },
  { board: COLOURS.teal, words: COLOURS.ink },
  { board: COLOURS.lilac, words: COLOURS.ink },
  { board: COLOURS.coral, words: COLOURS.ink },
];

/** An arrow board's outline: from the post out to its tip along +x, `h` high. */
function boardShape(THREE, length, h) {
  const tip = h * 0.55;
  const shape = new THREE.Shape();
  shape.moveTo(0, -h / 2);
  shape.lineTo(length - tip, -h / 2);
  shape.lineTo(length, 0);
  shape.lineTo(length - tip, h / 2);
  shape.lineTo(0, h / 2);
  shape.closePath();
  return shape;
}

/** The words on a board: its name, and on the right how far. */
function boardWords(THREE, name, far, colours) {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 112;
  const context = canvas.getContext('2d');
  context.fillStyle = hex(colours.board);
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = hex(colours.words);
  context.textBaseline = 'middle';
  context.font = `800 54px ${FONT}`;
  let size = 54;
  const room = far ? 380 : 600;
  while (size > 28 && context.measureText(name).width > room) {
    size -= 2;
    context.font = `800 ${size}px ${FONT}`;
  }
  context.textAlign = 'left';
  context.fillText(name, 18, 58);
  if (far) {
    context.font = `500 40px ${FONT}`;
    context.textAlign = 'right';
    context.fillText(far, canvas.width - 18, 60);
  }
  return canvasTexture(THREE, canvas);
}

/**
 * A signpost: a wooden post with an arrow board for each place it points to,
 * stacked from its top down, and a compass rose round its foot. The page
 * says which way each board points (`point(id, yaw)`, a turn about the
 * post's own up) and where north is (`turnRose(yaw)`).
 */
export class Signpost {
  constructor(THREE) {
    this.THREE = THREE;
    this.object = new THREE.Group();
    this.object.name = 'signpost';
    this.boards = new Map();
    // A board kept out of sight: the cities' come once the phone knows where
    // it is, and are painted on what this one had compiled on the start screen.
    const { group } = this.makeBoard({ id: 'none', name: '', far: '', colour: 0 }, '');
    group.visible = false;
    this.object.add(group);

    const wood = new THREE.MeshStandardMaterial({ color: COLOURS.wood, roughness: 0.72, metalness: 0 });
    const dark = new THREE.MeshStandardMaterial({ color: COLOURS.darkWood, roughness: 0.6, metalness: 0 });
    const brass = new THREE.MeshStandardMaterial({ color: COLOURS.brass, roughness: 0.32, metalness: 0.9 });

    const post = new THREE.Mesh(new THREE.CylinderGeometry(POST.radius * 0.92, POST.radius, POST.height, 24), wood);
    post.position.y = POST.height / 2;
    post.castShadow = true;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(POST.radius * 1.5, 24, 12), brass);
    cap.position.y = POST.height + POST.radius * 0.6;
    cap.castShadow = true;
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(POST.radius * 1.25, POST.radius * 1.25, 0.035, 24), brass);
    collar.position.y = POST.height - 0.02;
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(POST.radius * 1.8, POST.radius * 2.2, 0.12, 24), dark);
    foot.position.y = 0.06;
    foot.castShadow = true;
    this.object.add(post, cap, collar, foot);

    const shade = shadeDisc(THREE, 0.5);
    shade.scale.setScalar(0.9);
    this.object.add(shade);

    // The compass rose round the foot: N points to true north.
    this.rose = new THREE.Group();
    this.rose.position.y = 0.006;
    const rose = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
      map: canvasTexture(THREE, this.drawRose()), transparent: true, depthWrite: false, toneMapped: false,
    }));
    rose.renderOrder = 1;
    this.rose.add(rose);
    this.rose.visible = false;
    this.object.add(this.rose);
  }

  drawRose() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 768;
    const c = canvas.getContext('2d');
    const m = 384;
    c.translate(m, m);
    c.strokeStyle = 'rgba(244,236,216,0.85)';
    c.lineWidth = 6;
    c.beginPath();
    c.arc(0, 0, 300, 0, Math.PI * 2);
    c.stroke();
    c.lineWidth = 3;
    c.beginPath();
    c.arc(0, 0, 255, 0, Math.PI * 2);
    c.stroke();
    for (let d = 0; d < 360; d += 15) {
      const a = (d * Math.PI) / 180;
      const long = d % 90 === 0 ? 40 : d % 45 === 0 ? 28 : 16;
      c.beginPath();
      c.moveTo(Math.sin(a) * 300, -Math.cos(a) * 300);
      c.lineTo(Math.sin(a) * (300 - long), -Math.cos(a) * (300 - long));
      c.stroke();
    }
    // The north point in coral, the others in cream.
    const point = (angle, length, colour) => {
      c.save();
      c.rotate(angle);
      c.fillStyle = colour;
      c.beginPath();
      c.moveTo(0, -length);
      c.lineTo(22, -110);
      c.lineTo(-22, -110);
      c.closePath();
      c.fill();
      c.restore();
    };
    for (let i = 1; i < 4; i += 1) point((i * Math.PI) / 2, 200, 'rgba(244,236,216,0.8)');
    point(0, 236, hex(COLOURS.coral));
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `800 76px ${FONT}`;
    const letters = [['N', 0, hex(COLOURS.coral)], ['E', 90, '#f4ecd8'], ['S', 180, '#f4ecd8'], ['W', 270, '#f4ecd8']];
    for (const [letter, deg, colour] of letters) {
      const a = (deg * Math.PI) / 180;
      c.fillStyle = colour;
      c.fillText(letter, Math.sin(a) * 348, -Math.cos(a) * 348 + 4);
    }
    return canvas;
  }

  /**
   * The boards, top first: `{ id, name, far, colour }` (`far` the distance
   * in words, `colour` an index into the boards' colours). A board already
   * there with the same words is kept, with the way it points.
   */
  setBoards(list) {
    const wanted = new Set(list.map((b) => b.id));
    for (const [id, board] of this.boards) {
      if (wanted.has(id)) continue;
      this.object.remove(board.group);
      board.dispose();
      this.boards.delete(id);
    }
    list.forEach((spec, i) => {
      let board = this.boards.get(spec.id);
      const words = `${spec.name}|${spec.far ?? ''}|${spec.colour}`;
      if (board && board.words !== words) {
        this.object.remove(board.group);
        board.dispose();
        this.boards.delete(spec.id);
        board = null;
      }
      if (!board) {
        board = this.makeBoard(spec, words);
        this.boards.set(spec.id, board);
        this.object.add(board.group);
      }
      board.group.position.y = POST.top - i * POST.spacing;
    });
  }

  makeBoard(spec, words) {
    const THREE = this.THREE;
    const colours = BOARD_COLOURS[spec.colour % BOARD_COLOURS.length];
    const h = POST.boardHeight;
    const length = POST.board;
    const geometry = new THREE.ExtrudeGeometry(boardShape(THREE, length, h), { depth: 0.022, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 1 });
    geometry.translate(POST.radius + 0.005, 0, -0.011);
    const paint = new THREE.MeshStandardMaterial({ color: colours.board, roughness: 0.55, metalness: 0 });
    const mesh = new THREE.Mesh(geometry, paint);
    mesh.castShadow = true;
    const texture = boardWords(THREE, spec.name, spec.far, colours);
    const face = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
    const width = length - h * 0.55 - 0.02;
    const front = new THREE.Mesh(new THREE.PlaneGeometry(width, h * 0.86), face);
    front.position.set(POST.radius + 0.01 + width / 2, 0, 0.0145);
    const back = front.clone();
    back.position.z = -0.0145;
    back.rotation.y = Math.PI;
    const group = new THREE.Group();
    group.add(mesh, front, back);
    group.name = `board-${spec.id}`;
    return {
      group,
      words,
      yaw: null,
      dispose() {
        geometry.dispose();
        paint.dispose();
        texture.dispose();
        face.dispose();
        front.geometry.dispose();
      },
    };
  }

  /** Point a board along a level direction in the post's own axes (its tip towards `[x, z]`). */
  point(id, x, z) {
    const board = this.boards.get(id);
    if (!board || !(Math.hypot(x, z) > 1e-9)) return;
    board.group.rotation.y = Math.atan2(-z, x);
  }

  /** Turn the compass rose so that its N lies along `[x, z]` (north in the post's own axes), or hide it with null. */
  turnRose(north) {
    this.rose.visible = Boolean(north);
    if (north) this.rose.rotation.y = Math.atan2(-north[0], -north[1]);
  }
}

// ------------------------------------------------------------------ the Sun

/** The Sun as a soft disc in the sky, far off along where it is: a sprite the page puts there. */
export class SunMark {
  constructor(THREE) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const c = canvas.getContext('2d');
    const glow = c.createRadialGradient(128, 128, 0, 128, 128, 128);
    glow.addColorStop(0, 'rgba(255,250,225,1)');
    glow.addColorStop(0.22, 'rgba(255,236,170,1)');
    glow.addColorStop(0.3, 'rgba(255,200,90,0.55)');
    glow.addColorStop(0.6, 'rgba(255,170,60,0.15)');
    glow.addColorStop(1, 'rgba(255,160,60,0)');
    c.fillStyle = glow;
    c.fillRect(0, 0, 256, 256);
    this.object = new THREE.Sprite(new THREE.SpriteMaterial({ map: canvasTexture(THREE, canvas), transparent: true, depthWrite: false, depthTest: false, toneMapped: false }));
    this.object.name = 'sun';
    this.object.renderOrder = 5;
    this.object.visible = false;
  }
}

// ------------------------------------------------------------------ a note

export const NOTE_COLOURS = [
  { name: 'Lemon', paper: 0xffe27a },
  { name: 'Lilac', paper: COLOURS.lilac },
  { name: 'Mint', paper: 0xa6ead6 },
  { name: 'Coral', paper: 0xffb3a7 },
];

/** How a note stands: a card 32 by 22 cm on a stand 1.15 m tall, leaning back. */
export const NOTE = { width: 0.32, height: 0.22, stand: 1.15, lean: 0.35 };

/** When, in words: "just now", "5 minutes ago", "3 days ago", or the date. */
export function agoWords(time, now = Date.now()) {
  const s = Math.max(0, (now - time) / 1000);
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return m === 1 ? 'a minute ago' : `${m} minutes ago`;
  const h = Math.round(s / 3600);
  if (h < 24) return h === 1 ? 'an hour ago' : `${h} hours ago`;
  const d = Math.round(s / 86400);
  if (d < 30) return d === 1 ? 'yesterday' : `${d} days ago`;
  return new Date(time).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

/**
 * A note on a stand: the words on a card at about eye level, leaning back a
 * little, facing +Z, and a ring on the ground as wide as where it may be
 * (`setSpread`, for a note placed by the map rather than held in the room).
 */
export class NoteCard {
  constructor(THREE, { words, colour = 0, time = Date.now() }) {
    this.THREE = THREE;
    this.object = new THREE.Group();
    this.object.name = 'note';
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, NOTE.stand, 12), new THREE.MeshStandardMaterial({ color: 0x2b2238, roughness: 0.4, metalness: 0.5 }));
    stand.position.y = NOTE.stand / 2;
    stand.castShadow = true;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.02, 24), stand.material);
    base.position.y = 0.01;
    this.card = new THREE.Group();
    this.card.position.y = NOTE.stand;
    this.card.rotation.x = -NOTE.lean;
    this.paper = new THREE.MeshBasicMaterial({ toneMapped: false, side: THREE.DoubleSide });
    const card = new THREE.Mesh(new THREE.PlaneGeometry(NOTE.width, NOTE.height), this.paper);
    card.position.y = NOTE.height / 2 - 0.02;
    card.castShadow = true;
    this.card.add(card);
    const shade = shadeDisc(THREE, 0.35);
    shade.scale.setScalar(0.4);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.97, 1, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: COLOURS.lilac, transparent: true, opacity: 0.5, depthWrite: false, toneMapped: false }));
    this.ring.position.y = 0.004;
    this.ring.visible = false;
    this.object.add(stand, base, this.card, shade, this.ring);
    this.set({ words, colour, time });
  }

  /** The words, the paper's colour, and when it was left. */
  set({ words, colour, time }) {
    this.words = words;
    this.colour = colour;
    this.time = time;
    this.draw();
  }

  draw(now = Date.now()) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 352;
    const c = canvas.getContext('2d');
    c.fillStyle = hex(NOTE_COLOURS[this.colour % NOTE_COLOURS.length].paper);
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.fillStyle = 'rgba(0,0,0,0.06)';
    c.fillRect(0, 0, canvas.width, 26);
    c.fillStyle = hex(COLOURS.ink);
    c.textBaseline = 'top';
    let size = 54;
    let lines;
    do {
      c.font = `800 ${size}px ${FONT}`;
      lines = wrap(c, this.words, 460, 4);
      size -= 4;
    } while (size > 30 && lines.length * (size + 14) > 250);
    lines.forEach((line, i) => c.fillText(line, 26, 46 + i * (size + 16)));
    c.font = `500 28px ${FONT}`;
    c.fillStyle = 'rgba(36,26,63,0.7)';
    c.fillText(`Left ${agoWords(this.time, now)}`, 26, canvas.height - 50);
    if (this.paper.map) this.paper.map.dispose();
    this.paper.map = canvasTexture(this.THREE, canvas);
    this.paper.needsUpdate = true;
  }

  /** The ring on the ground: where the note may truly be, `radius` in the object's own units (null hides it). */
  setSpread(radius) {
    this.ring.visible = Number.isFinite(radius) && radius > 0;
    if (this.ring.visible) this.ring.scale.setScalar(radius);
  }

  dispose() {
    this.object.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
    });
    if (this.paper.map) this.paper.map.dispose();
  }
}

// --------------------------------------------------------------- the arrow

/**
 * An arrow that floats ahead of the phone, low in the view and level, and
 * points along a way in the world, with how far written over it. The page
 * calls `follow(camera, way, words, size)` each frame (`way` a level
 * direction in the world, or null to hide it; `size` the session's units
 * for a metre).
 */
export class WayArrow {
  constructor(THREE) {
    this.THREE = THREE;
    this.object = new THREE.Group();
    this.object.name = 'way-arrow';
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.16);
    shape.lineTo(0.11, 0.03);
    shape.lineTo(0.045, 0.03);
    shape.lineTo(0.045, -0.12);
    shape.lineTo(-0.045, -0.12);
    shape.lineTo(-0.045, 0.03);
    shape.lineTo(-0.11, 0.03);
    shape.closePath();
    // Laid flat, its tip along -Z.
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.025, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2 });
    geometry.translate(0, 0, -0.0125);
    geometry.rotateX(-Math.PI / 2);
    this.arrow = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: COLOURS.coral, emissive: COLOURS.coral, emissiveIntensity: 0.35, roughness: 0.4, metalness: 0.1 }));
    this.turn = new THREE.Group();
    this.turn.add(this.arrow);
    this.label = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, depthTest: false, toneMapped: false }));
    this.label.renderOrder = 10;
    this.label.scale.set(0.24, 0.06, 1);
    this.label.position.y = 0.09;
    this.object.add(this.turn, this.label);
    this.object.visible = false;
    this.words = '';
    this.arrow.renderOrder = 9;
    // Over everything, yet right in itself: its depth squeezed into the
    // nearest fiftieth of the range. With the depth test off, as it was, its
    // far sides were painted over its near ones.
    this.arrow.material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
        gl_Position.z = gl_Position.z * 0.02 - gl_Position.w * 0.98;`);
    };
    this.arrow.material.customProgramCacheKey = () => 'quar-way-arrow';
  }

  setWords(words) {
    if (words === this.words) return;
    this.words = words;
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const c = canvas.getContext('2d');
    c.fillStyle = 'rgba(19,12,34,0.78)';
    c.beginPath();
    c.roundRect(4, 14, 504, 100, 50);
    c.fill();
    c.fillStyle = '#fff';
    c.font = `800 56px ${FONT}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(words, 256, 66);
    if (this.label.material.map) this.label.material.map.dispose();
    this.label.material.map = canvasTexture(this.THREE, canvas);
    this.label.material.needsUpdate = true;
  }

  follow(camera, way, words, size = 1) {
    const THREE = this.THREE;
    this.object.visible = Boolean(way);
    if (!way) return;
    const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
    const ahead = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()));
    ahead.y = 0;
    if (ahead.lengthSq() < 1e-6) ahead.set(way[0], 0, way[2]);
    ahead.normalize();
    this.object.position.copy(eye).addScaledVector(ahead, 0.7 * size);
    this.object.position.y -= 0.32 * size;
    this.object.scale.setScalar(size);
    this.turn.rotation.y = Math.atan2(-way[0], -way[2]);
    this.setWords(words);
  }
}

// --------------------------------------------------------------- a chest

/** A treasure chest's size: 40 cm wide, 26 deep, 22 high to its rim, its lid a half round above. */
export const CHEST = { width: 0.4, depth: 0.26, height: 0.22 };

/**
 * A treasure chest of the demo's own: wood bound in brass, a lock plate, a
 * rounded lid hinged at its back, and gold inside. `reveal()` brings it up
 * out of the ground; `open()` swings its lid back and throws up its coins;
 * `update(dt)` moves both on. Its front is +Z.
 */
export class Chest {
  constructor(THREE, { seed = 1 } = {}) {
    this.THREE = THREE;
    this.object = new THREE.Group();
    this.object.name = 'chest';
    this.inner = new THREE.Group();
    this.object.add(this.inner);
    const { width: w, depth: d, height: h } = CHEST;
    const wood = new THREE.MeshStandardMaterial({ color: 0x7a4522, roughness: 0.7, metalness: 0 });
    const brass = new THREE.MeshStandardMaterial({ color: COLOURS.brass, roughness: 0.3, metalness: 0.95 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2a160b, roughness: 0.9 });
    this.gold = new THREE.MeshStandardMaterial({ color: COLOURS.gold, roughness: 0.25, metalness: 1, emissive: 0x6b4a00, emissiveIntensity: 0.25 });
    const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wood);
    box.position.y = h / 2;
    box.castShadow = true;
    // The inside, dark, seen when the lid is open.
    const inside = new THREE.Mesh(new THREE.BoxGeometry(w - 0.03, 0.01, d - 0.03), dark);
    inside.position.y = h + 0.0001;
    this.inner.add(box, inside);
    // Brass bands round it, and its corners.
    for (const x of [-w * 0.3, w * 0.3]) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.03, h + 0.004, d + 0.006), brass);
      band.position.set(x, h / 2, 0);
      this.inner.add(band);
    }
    const rim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.006, 0.022, d + 0.006), brass);
    rim.position.y = h - 0.011;
    const sole = rim.clone();
    sole.position.y = 0.011;
    this.inner.add(rim, sole);
    // The lid: a half round, hinged along its back edge.
    this.lid = new THREE.Group();
    this.lid.position.set(0, h, -d / 2);
    const dome = new THREE.CylinderGeometry(d / 2, d / 2, w, 32, 1, false, 0, Math.PI);
    dome.rotateZ(Math.PI / 2);
    dome.translate(0, 0, d / 2);
    const lid = new THREE.Mesh(dome, wood);
    lid.castShadow = true;
    // Its inside, lined dark: seen once the lid swings back.
    const lining = new THREE.Mesh(dome, new THREE.MeshStandardMaterial({ color: 0x3a2010, roughness: 0.9, side: THREE.BackSide }));
    this.lid.add(lid, lining);
    for (const x of [-w * 0.3, w * 0.3]) {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(d / 2 + 0.003, d / 2 + 0.003, 0.03, 32, 1, false, 0, Math.PI).rotateZ(Math.PI / 2), brass);
      band.position.set(x, 0, d / 2);
      this.lid.add(band);
    }
    const hasp = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.07, 0.012), brass);
    hasp.position.set(0, -0.01, d + 0.006);
    this.lid.add(hasp);
    const lock = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.07, 0.014), brass);
    lock.position.set(0, h - 0.06, d / 2 + 0.006);
    const keyhole = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.02, 12).rotateX(Math.PI / 2), dark);
    keyhole.position.set(0, h - 0.065, d / 2 + 0.01);
    this.inner.add(lock, keyhole, this.lid);

    // The gold: a heap of coins inside, and some to throw up.
    let s = seed * 9301 + 49297;
    const random = () => {
      s = (s * 9301 + 49297) % 233280;
      return s / 233280;
    };
    const coin = new THREE.CylinderGeometry(0.017, 0.017, 0.004, 18);
    this.coins = new THREE.InstancedMesh(coin, this.gold, 60);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    this.heap = [];
    for (let i = 0; i < 60; i += 1) {
      const x = (random() - 0.5) * (w - 0.06);
      const z = (random() - 0.5) * (d - 0.06);
      const y = h - 0.004 + random() * 0.035 * (1 - Math.abs(x) / w);
      e.set((random() - 0.5) * 0.8, random() * Math.PI, (random() - 0.5) * 0.8);
      q.setFromEuler(e);
      m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1));
      this.coins.setMatrixAt(i, m);
      this.heap.push({ x, y, z, q: q.clone(), vx: (random() - 0.5) * 0.5, vy: 0.9 + random() * 0.9, vz: (random() - 0.5) * 0.5 + 0.25, spin: random() * 20 });
    }
    this.inner.add(this.coins);
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.035), new THREE.MeshStandardMaterial({ color: 0xd65cff, emissive: 0x7b3fe4, emissiveIntensity: 0.8, roughness: 0.1, metalness: 0.2 }));
    gem.position.set(0.05, h + 0.045, 0.02);
    this.gem = gem;
    this.inner.add(gem);

    const shade = shadeDisc(THREE, 0.55);
    shade.scale.set(0.7, 1, 0.5);
    this.object.add(shade);

    // Sparkles round it once it is found.
    const sparkle = document.createElement('canvas');
    sparkle.width = sparkle.height = 64;
    const c = sparkle.getContext('2d');
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,240,1)');
    g.addColorStop(0.25, 'rgba(255,220,120,0.8)');
    g.addColorStop(1, 'rgba(255,200,80,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
    this.sparkles = [];
    const sparkleMaterial = new THREE.SpriteMaterial({ map: canvasTexture(THREE, sparkle), transparent: true, depthWrite: false, toneMapped: false });
    for (let i = 0; i < 14; i += 1) {
      const sprite = new THREE.Sprite(sparkleMaterial);
      sprite.visible = false;
      this.object.add(sprite);
      this.sparkles.push({ sprite, phase: random() * Math.PI * 2, speed: 0.6 + random() * 0.8, radius: 0.18 + random() * 0.14, height: 0.1 + random() * 0.4 });
    }

    this.shown = 0;       // how far it has risen out of the ground, 0 to 1
    this.showing = false;
    this.opened = 0;      // how far its lid is open, 0 to 1
    this.opening = false;
    this.time = 0;
    this.thrown = 0;
    this.object.visible = false;
  }

  /** Bring it up out of the ground (at once with `now`). */
  reveal(now = false) {
    this.object.visible = true;
    this.showing = true;
    if (now) this.shown = 1;
  }

  /** Swing its lid back and throw its gold up (at once with `now`). */
  open(now = false) {
    this.reveal(now);
    if (this.opening) return;
    this.opening = true;
    this.thrown = 0;
    if (now) {
      this.opened = 1;
      this.thrown = 2;
    }
  }

  /** Give its memory back, once it is taken out of the scene. */
  dispose() {
    const materials = new Set();
    this.object.traverse((part) => {
      part.geometry?.dispose();
      if (part.isInstancedMesh) part.dispose();
      if (part.material) materials.add(part.material);
    });
    for (const material of materials) {
      material.map?.dispose();
      material.dispose();
    }
  }

  /** Its box in its own axes, for a press to meet: [min, max]. */
  get box() {
    return [[-CHEST.width / 2, 0, -CHEST.depth / 2], [CHEST.width / 2, CHEST.height + CHEST.depth / 2, CHEST.depth / 2]];
  }

  update(dt) {
    const THREE = this.THREE;
    this.time += dt;
    if (this.showing && this.shown < 1) this.shown = Math.min(1, this.shown + dt / 0.9);
    const rise = smoothstep(this.shown);
    this.inner.position.y = (rise - 1) * (CHEST.height + CHEST.depth / 2 + 0.02);
    this.inner.visible = this.shown > 0;
    if (this.opening && this.opened < 1) this.opened = Math.min(1, this.opened + dt / 0.8);
    const swing = this.opened < 1 ? 1 - (1 - this.opened) ** 3 : 1;
    this.lid.rotation.x = -1.95 * swing;
    this.gem.rotation.y += dt * 1.6;
    this.gem.position.y = CHEST.height + 0.045 + (this.opening ? 0.06 * swing + 0.015 * Math.sin(this.time * 3) : 0);
    // The coins thrown up once the lid is half open, falling back in.
    if (this.opening && this.opened > 0.4 && this.thrown < 2) {
      this.thrown = Math.min(2, this.thrown + dt);
      const t = this.thrown;
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const turn = new THREE.Quaternion();
      for (let i = 0; i < 24; i += 1) {
        const c = this.heap[i];
        const flight = Math.min(t, (2 * c.vy) / 9.81);
        turn.setFromAxisAngle(new THREE.Vector3(1, 0, 0), c.spin * flight);
        q.copy(c.q).multiply(turn);
        const y = c.y + c.vy * flight - 0.5 * 9.81 * flight * flight;
        m.compose(new THREE.Vector3(c.x + c.vx * flight * 0.3, Math.max(c.y, y), c.z + c.vz * flight * 0.3), q, new THREE.Vector3(1, 1, 1));
        this.coins.setMatrixAt(i, m);
      }
      this.coins.instanceMatrix.needsUpdate = true;
    }
    const glitter = this.shown >= 1;
    for (const s of this.sparkles) {
      s.sprite.visible = glitter;
      if (!glitter) continue;
      const a = s.phase + this.time * s.speed;
      const twinkle = 0.5 + 0.5 * Math.sin(this.time * 5 * s.speed + s.phase * 3);
      s.sprite.position.set(Math.cos(a) * s.radius, s.height + 0.05 * Math.sin(a * 2), Math.sin(a) * s.radius * 0.8);
      const size = (this.opening ? 0.07 : 0.045) * (0.4 + twinkle);
      s.sprite.scale.set(size, size, 1);
    }
  }
}

// --------------------------------------------------------------- sounds

/**
 * The demos' sounds, made as they play (Web Audio): a soft wooden knock
 * when something is set down, a glassy rising chime when a chest is found,
 * a creak and a shower of coins when it opens, and a fanfare when the last
 * is found. Woken from a tap (`wake()`); `on` switches them.
 */
export class PlacesSounds {
  constructor() {
    this.context = null;
    this.on = true;
  }

  wake() {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    if (!this.context) {
      this.context = new Context();
      this.out = this.context.createDynamicsCompressor();
      this.out.connect(this.context.destination);
    }
    if (this.context.state === 'suspended') this.context.resume();
  }

  tone(frequency, start, length, { type = 'sine', volume = 0.2, bend = 0, attack = 0.005 } = {}) {
    const c = this.context;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, start);
    if (bend) osc.frequency.exponentialRampToValueAtTime(frequency * bend, start + length);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(volume, start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    osc.connect(gain).connect(this.out);
    osc.start(start);
    osc.stop(start + length + 0.05);
  }

  noise(start, length, { volume = 0.2, from = 800, to = 800, q = 4 } = {}) {
    const c = this.context;
    const samples = Math.ceil(length * c.sampleRate);
    const buffer = c.createBuffer(1, samples, c.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < samples; i += 1) data[i] = Math.random() * 2 - 1;
    const source = c.createBufferSource();
    source.buffer = buffer;
    const filter = c.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = q;
    filter.frequency.setValueAtTime(from, start);
    filter.frequency.exponentialRampToValueAtTime(to, start + length);
    const gain = c.createGain();
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    source.connect(filter).connect(gain).connect(this.out);
    source.start(start);
  }

  play(name) {
    if (!this.on || !this.context || this.context.state !== 'running') return;
    const t = this.context.currentTime + 0.01;
    if (name === 'knock') {
      this.tone(180, t, 0.18, { type: 'triangle', volume: 0.35, bend: 0.6 });
      this.noise(t, 0.06, { volume: 0.15, from: 1600, to: 600, q: 2 });
    } else if (name === 'mark') {
      this.tone(880, t, 0.25, { volume: 0.18 });
      this.tone(1320, t + 0.09, 0.35, { volume: 0.14 });
    } else if (name === 'reveal') {
      [1047, 1319, 1568, 2093].forEach((f, i) => {
        this.tone(f, t + i * 0.07, 0.9, { volume: 0.12 });
        this.tone(f * 2.76, t + i * 0.07, 0.4, { volume: 0.03 });
      });
    } else if (name === 'open') {
      this.noise(t, 0.55, { volume: 0.25, from: 300, to: 900, q: 9 });
      this.tone(110, t, 0.5, { type: 'sawtooth', volume: 0.04, bend: 1.6 });
      for (let i = 0; i < 18; i += 1) {
        const at = t + 0.35 + i * 0.045 + Math.random() * 0.03;
        const f = 2400 + Math.random() * 2600;
        this.tone(f, at, 0.12, { volume: 0.05 });
        this.tone(f * 1.48, at, 0.08, { volume: 0.025 });
      }
    } else if (name === 'all') {
      [523, 659, 784, 1047, 784, 1047].forEach((f, i) => {
        this.tone(f, t + i * 0.13, i === 5 ? 1.2 : 0.3, { type: 'triangle', volume: 0.16 });
        this.tone(f / 2, t + i * 0.13, i === 5 ? 1.2 : 0.3, { type: 'sine', volume: 0.1 });
      });
    }
  }
}
