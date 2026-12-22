/**
 * Gyrolane, drawn: four stunt tracks to lay on the floor, one at a time,
 * with their banked curves, jumps, loop, corkscrew and tower; four robots on
 * one wheel each; the crowd; and its sounds. The race itself is
 * `quar-gyrolane-race.js`, the robots' shapes and faces
 * `quar-gyrolane-robots.js`. Everything is made here from simple shapes and
 * pictures drawn on canvases: nothing is downloaded but QUAR's own logo.
 *
 * `GyroSet.root` is what the page holds in the room; inside it, metres at
 * the set's real size, the middle of the set at the origin, its front (the
 * start line) towards +z.
 */

import { Parts, place, roundedBox, Sparks, asLight } from './quar-kart.js?v=6c9c57fbd1';
import { Ribbon, Race, HALF_WIDTH, BOT, PADDOCK, GRID, ROBOTS, TRACKS } from './quar-gyrolane-race.js?v=6c9c57fbd1';
import { Robot, GhostRobot, robotPictures, itemShapes, picture, drawMark } from './quar-gyrolane-robots.js?v=6c9c57fbd1';

export { Ribbon, Race };
export { ITEMS, LAPS, ROBOTS, TRACKS, Ghost } from './quar-gyrolane-race.js?v=6c9c57fbd1';

/** Placed before the engine knows sizes: as large as the set would look from this far. */
export const VIEW_DISTANCE = 2.3;

const COLOUR = {
  shell: 0xf4f1f8, shade: 0xd9d2e6, violet: 0x7b3fe4, violetHi: 0xa855e0, ink: 0x1d1433, lilac: 0xcdb2f5, amber: 0xffb21e, coral: 0xff6b57, teal: 0x1fc8b4, tyre: 0x1c1a22, glass: 0x14121f,
};
const LIP = { wide: 0.007, high: 0.0065 };
const THICK = 0.007;

// ------------------------------------------------------------------ the ribbon's skins

/**
 * A strip along the ribbon between two places across it, each `[d, n]`: how
 * far to the left, and how far above the surface. Made for the samples from
 * `from` for `steps`, facing `out` (`[left, up]`), skipping the gap; `u`
 * across it and `v` along it in its picture.
 */
function strip(THREE, parts, ribbon, [d0, n0], [d1, n1], out, colour, { from = 0, steps = ribbon.count, every = 2, where = () => true, u = [0, 1], v = 1 / 0.22, over = false } = {}) {
  const c = new THREE.Color(colour);
  let last = null;
  for (let m = 0; m <= steps; m += every) {
    const q = ribbon.samples[(from + m) % ribbon.count];
    if ((q.gone && !over) || !where(q)) { last = null; continue; }
    const at = (d, n) => [0, 1, 2].map((k) => q.P[k] + q.L[k] * d + q.N[k] * n);
    const normal = [0, 1, 2].map((k) => q.L[k] * out[0] + q.N[k] * out[1]);
    const s = m * ribbon.step * v;
    const a = parts.vertex(...at(d0, n0), ...normal, c, u[0], s);
    const b = parts.vertex(...at(d1, n1), ...normal, c, u[1], s);
    if (last) {
      // Wound so that its front is the way it faces.
      const lies = (d1 - d0) * out[1] - (n1 - n0) * out[0];
      if (lies > 0) parts.quad(last[0], a, b, last[1]);
      else parts.quad(last[0], last[1], b, a);
    }
    last = [a, b];
  }
}

/** A flat face with corners in order round it, seen from both sides. */
function panel(parts, THREE, corners, colour) {
  const c = new THREE.Color(colour);
  const [a, b, d] = corners;
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const w = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
  let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
  const long = Math.hypot(...n) || 1;
  n = n.map((x) => x / long);
  for (const side of [1, -1]) {
    const ids = corners.map((p) => parts.vertex(p[0], p[1], p[2], n[0] * side, n[1] * side, n[2] * side, c));
    for (let i = 1; i + 1 < ids.length; i += 1) {
      if (side > 0) parts.index.push(ids[0], ids[i], ids[i + 1]);
      else parts.index.push(ids[0], ids[i + 1], ids[i]);
    }
  }
}

function bar(THREE, parts, a, b, r, colour, sides = 10) {
  const from = new THREE.Vector3(...a);
  const to = new THREE.Vector3(...b);
  const long = from.distanceTo(to);
  if (long < 1e-4) return;
  const m = new THREE.Matrix4().compose(from.clone().add(to).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).divideScalar(long)), new THREE.Vector3(1, 1, 1));
  parts.add(new THREE.CylinderGeometry(r, r, long, sides), colour, m);
}

/** The deck's picture: a dark non-slip mat with fine hexagons, lines at its edges and a broken one down its middle. */
function deckPicture(THREE) {
  const texture = picture(THREE, 512, 512, (g, w, h) => {
    g.fillStyle = '#2f2850';
    g.fillRect(0, 0, w, h);
    const r = 512 / 24 / Math.sqrt(3);
    g.lineWidth = 1.6;
    for (let row = -1; row < 25; row += 1) {
      for (let k = -1; k < 25; k += 1) {
        const x = (k + (row % 2 ? 0.5 : 0)) * (512 / 24);
        const y = row * (512 / 24) * (24 / 24);
        g.strokeStyle = (row * 7 + k * 13) % 11 === 0 ? 'rgba(205,178,245,0.34)' : 'rgba(205,178,245,0.13)';
        g.beginPath();
        for (let i = 0; i < 6; i += 1) { const a = (i * Math.PI) / 3 + Math.PI / 6; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); }
        g.closePath();
        g.stroke();
      }
    }
    g.fillStyle = '#f4f1f8';
    for (const x of [18, w - 26]) g.fillRect(x, 0, 8, h);
    g.fillStyle = 'rgba(205,178,245,0.85)';
    g.fillRect(w / 2 - 4, 0, 8, h * 0.42);
  });
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

/** The boost pads' chevrons, the way the race goes (up the picture). */
function chevronPicture(THREE) {
  const texture = picture(THREE, 128, 128, (g) => {
    g.fillStyle = '#3a1fa0';
    g.fillRect(0, 0, 128, 128);
    g.strokeStyle = '#ffcf5e';
    g.lineWidth = 17;
    g.lineJoin = 'miter';
    for (const y of [-64, 0, 64, 128]) { g.beginPath(); g.moveTo(14, y + 52); g.lineTo(64, y + 12); g.lineTo(114, y + 52); g.stroke(); }
  });
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

/** The start arch's board, the logo beside the name; QUAR's own letters are put in once they are read. */
function boardPicture(THREE, logo) {
  return picture(THREE, 1024, 192, (g, w, h) => {
    const fade = g.createLinearGradient(0, 0, w, 0);
    fade.addColorStop(0, '#2a1a5e');
    fade.addColorStop(1, '#4a2196');
    g.fillStyle = fade;
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffffff';
    g.font = '800 128px "Atkinson Hyperlegible Next", system-ui, sans-serif';
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    g.letterSpacing = '6px';
    const words = g.measureText('GYROLANE').width;
    const mark = 132;
    const from = (w - words - mark - 34) / 2;
    if (logo.ready) g.drawImage(logo.image, from, (h - mark) / 2, mark, mark);
    else drawMark(g, from, (h - mark) / 2, mark);
    g.fillText('GYROLANE', from + mark + 34, h / 2 + 8);
  });
}

function flagPicture(THREE) {
  return picture(THREE, 256, 160, (g, w, h) => {
    const fade = g.createLinearGradient(w, 0, 0, h);
    fade.addColorStop(0, '#a855e0');
    fade.addColorStop(1, '#7b3fe4');
    g.fillStyle = fade;
    g.fillRect(0, 0, w, h);
    g.save();
    g.translate(w / 2 - 62, h / 2 - 62);
    g.scale(124 / 204, 124 / 204);
    g.fillStyle = '#ffffff';
    g.fillRect(50, 27, 32, 150);
    g.fillRect(122, 27, 32, 150);
    g.fillRect(50, 145, 104, 32);
    g.restore();
  });
}

const CROWD = [{ r: 0.205, y: 0.018, many: 19 }, { r: 0.15, y: 0.042, many: 13 }, { r: 0.093, y: 0.066, many: 8 }];

// ------------------------------------------------------------------ the set

/**
 * The tracks and everything on them. The robots, the lights and the effects
 * are made once; each track is added with its own race (`addTrack`), and the
 * one to be seen and raced on is chosen with `use(id)`. Then
 * `update(dt, camera, renderer)` every frame drawn and `react(events)` with
 * what the race says happened.
 */
export class GyroSet {
  constructor(THREE) {
    this.THREE = THREE;
    /** The tracks made, by their names, each `{ id, race, ribbon, group, footprint, middle, ... }`; `track` the one in use. */
    this.tracks = {};
    this.track = null;
    this.race = null;
    this.ribbon = null;
    this.root = new THREE.Group();
    this.root.name = 'gyrolane';
    this.content = new THREE.Group();
    this.root.add(this.content);
    this.time = 0;
    this.logo = { image: new Image(), ready: false };
    /** Settles once QUAR's logo has been read (or could not be: it is then drawn). */
    this.pictured = new Promise((done) => {
      this.logo.image.onload = () => { this.logo.ready = true; this.board.repaint(); done(); };
      this.logo.image.onerror = () => done();
    });
    this.board = boardPicture(THREE, this.logo);
    this.flag = flagPicture(THREE);
    this.deck = deckPicture(THREE);
    this.chevrons = chevronPicture(THREE);
    this.robotPictures = robotPictures(THREE);
    this.pictures = [this.board, this.flag, this.deck, this.chevrons, this.robotPictures.faces, this.robotPictures.emblems];
    this.logo.image.src = new URL('./quar-icon.svg', import.meta.url).href;

    const shell = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.34, clearcoat: 0.7, clearcoatRoughness: 0.18 });
    const deck = new THREE.MeshStandardMaterial({ map: this.deck, vertexColors: true, roughness: 0.62, metalness: 0.05 });
    this.materials = {
      shell, deck,
      paint: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.07 }),
      tyre: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }),
      badge: new THREE.MeshStandardMaterial({ map: this.robotPictures.emblems, emissive: 0xffffff, emissiveMap: this.robotPictures.emblems, emissiveIntensity: 0.3, transparent: true, roughness: 0.32, polygonOffset: true, polygonOffsetFactor: -2 }),
      line: new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uGlow: { value: 1 } },
        vertexShader: /* glsl */ `
          attribute vec3 color;
          varying vec2 vAt; varying vec3 vColour;
          void main() { vAt = uv; vColour = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `
          uniform float uTime; uniform float uGlow;
          varying vec2 vAt; varying vec3 vColour;
          void main() {
            // Light running round the edges the way the race goes.
            float run = fract(vAt.y * 0.62 - uTime * 0.85);
            float pulse = smoothstep(0.0, 0.5, run) * smoothstep(1.0, 0.96, run);
            gl_FragColor = vec4(vColour * (0.75 + 1.1 * pulse * uGlow), 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    };

    this.face = new THREE.MeshStandardMaterial({ map: this.board, roughness: 0.35, emissive: 0xffffff, emissiveMap: this.board, emissiveIntensity: 0.35 });
    this.materials.flat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -1 });
    this.materials.pads = new THREE.MeshStandardMaterial({ map: this.chevrons, emissive: 0xffffff, emissiveMap: this.chevrons, emissiveIntensity: 0.8, roughness: 0.75 });
    this.materials.lamp = new THREE.MeshBasicMaterial({ toneMapped: false });
    this.materials.cell = new THREE.MeshPhysicalMaterial({ color: 0x8f63ff, emissive: 0x7b3fe4, emissiveIntensity: 1.4, roughness: 0.1, clearcoat: 1 });
    this.makeFlag();
    this.pulses();
    this.robots();
    this.sparks = new Sparks(THREE);
    this.content.add(this.sparks.points);

    // Its own light: warm from above and in front, throwing the shadows; cooler from behind; light from all round.
    this.root.add(new THREE.HemisphereLight(0xfff7ec, 0x7c7068, 0.6));
    this.light = new THREE.DirectionalLight(0xfff0dc, 2.4);
    this.light.position.set(0.55, 1.6, 0.85);
    this.light.castShadow = true;
    this.light.shadow.mapSize.set(2048, 2048);
    this.rim = new THREE.DirectionalLight(0xdfe7ff, 0.9);
    this.rim.position.set(-0.8, 0.6, -0.9);
    this.root.add(this.light, this.light.target, this.rim, this.rim.target);
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(3, 2.1).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ color: 0x140c08, opacity: 0.36 }));
    this.shadow.name = 'shadow';
    this.shadow.position.y = 0.0004;
    this.shadow.receiveShadow = true;
    this.shadow.material.depthWrite = false;
    this.shadow.renderOrder = -1;
    this.root.add(this.shadow);
    this.shadowScale = 0;
    this.excited = 0;
  }

  /** A track, built from its race; hidden until it is used. */
  addTrack(race) {
    const { THREE } = this;
    const { track } = race;
    const layer = { id: track.id, race, ribbon: race.ribbon, group: new THREE.Group() };
    layer.group.name = `track ${track.id}`;
    layer.group.visible = false;
    this.content.add(layer.group);
    Object.assign(this, { race, ribbon: race.ribbon, layer });
    const parts = { deck: new Parts(THREE), shell: new Parts(THREE), line: new Parts(THREE) };
    this.lay(parts);
    this.hold(parts.shell);
    this.under(parts.shell);
    this.stage(parts.shell);
    this.paddock(parts.shell);
    this.arch(parts.shell);
    for (const [key, material] of [['deck', this.materials.deck], ['shell', this.materials.shell], ['line', this.materials.line]]) layer.group.add(parts[key].mesh(material, `set ${key}`, { cast: key !== 'line', receive: key !== 'line' }));
    this.painted();
    this.crowd();
    this.cells();
    const box = new THREE.Box3();
    for (const part of layer.group.children) if (/^set (deck|shell)$/.test(part.name)) { part.geometry.computeBoundingBox(); box.union(part.geometry.boundingBox); }
    layer.footprint = { width: box.max.x - box.min.x, depth: box.max.z - box.min.z, height: box.max.y };
    layer.middle = [(box.min.x + box.max.x) / 2, (box.min.z + box.max.z) / 2];
    this.tracks[track.id] = layer;
    if (this.track) Object.assign(this, { race: this.track.race, ribbon: this.track.ribbon, layer: this.track });
    return layer;
  }

  /** The track to see and to race on; the robots go to it. */
  use(id) {
    const track = this.tracks[id];
    for (const one of Object.values(this.tracks)) one.group.visible = one === track;
    Object.assign(this, { track, race: track.race, ribbon: track.ribbon, layer: track, footprint: track.footprint });
    this.content.position.set(-track.middle[0], 0, -track.middle[1]);
    this.shadowScale = 0;
    return track.race;
  }

  // ---------------------------------------------------------------- the track

  lay({ deck, shell, line }) {
    const { THREE, ribbon } = this;
    const W = HALF_WIDTH;
    const railed = (q) => q.rail;
    const open = (q) => !q.rail;
    const inner = W - LIP.wide;
    strip(THREE, deck, ribbon, [W, 0], [-W, 0], [0, 1], 0xffffff);
    // Its shell: under it, and down each edge.
    strip(THREE, shell, ribbon, [W, -THICK], [-W, -THICK], [0, -1], COLOUR.shell);
    for (const side of [1, -1]) {
      strip(THREE, shell, ribbon, [side * W, 0], [side * W, -THICK], [side, 0], COLOUR.shell, { where: open });
      strip(THREE, shell, ribbon, [side * W, LIP.high], [side * W, -THICK], [side, 0], COLOUR.shell, { where: railed });
      strip(THREE, shell, ribbon, [side * inner, 0], [side * inner, LIP.high], [-side, 0], COLOUR.shell, { where: railed });
      strip(THREE, shell, ribbon, [side * W, LIP.high], [side * inner, LIP.high], [0, 1], COLOUR.shell, { where: railed });
      // Light along the lip; along an edge with none, amber, as a warning.
      strip(THREE, line, ribbon, [side * (W - 0.0052), LIP.high + 0.0005], [side * (W - 0.0018), LIP.high + 0.0005], [0, 1], COLOUR.lilac, { where: railed });
      strip(THREE, line, ribbon, [side * (W - 0.0034), 0.0006], [side * (W - 0.0004), 0.0006], [0, 1], COLOUR.amber, { where: open });
    }
    // The ends of the lips, and of the deck at the gap.
    ribbon.samples.forEach((q, i) => {
      const next = ribbon.samples[(i + 2) % ribbon.count];
      const at = (p, d, n) => [0, 1, 2].map((k) => p.P[k] + p.L[k] * d + p.N[k] * n);
      if (i % 2) return;
      if (q.rail !== next.rail && !q.gone && !next.gone) {
        const p = q.rail ? q : next;
        for (const side of [1, -1]) panel(shell, THREE, [at(p, side * W, LIP.high), at(p, side * inner, LIP.high), at(p, side * inner, 0), at(p, side * W, 0)], COLOUR.shell);
      }
      if (q.gone !== next.gone) {
        const p = q.gone ? next : q;
        panel(shell, THREE, [at(p, W, 0), at(p, -W, 0), at(p, -W, -THICK), at(p, W, -THICK)], COLOUR.coral);
      }
    });
  }

  /** Whether something standing at `x`, `z` up to `high` would stand on a part of the track that runs lower down. */
  inTheWay(x, z, high) {
    return this.ribbon.samples.some((q, i) => {
      if (i % 3 || q.P[1] > high - 0.045) return false;
      const dx = x - q.P[0];
      const dz = z - q.P[2];
      return Math.abs(dx * q.T[0] + dz * q.T[2]) < 0.02 && Math.abs(dx * q.L[0] + dz * q.L[2]) < HALF_WIDTH + 0.014;
    });
  }

  /** What holds it up: posts, ramps closed in down to the floor, the loop between two arms, hoops round a corkscrew, a column in a spiral. */
  hold(shell) {
    const { THREE, ribbon } = this;
    const W = HALF_WIDTH;
    const at = (q, d, n) => [0, 1, 2].map((k) => q.P[k] + q.L[k] * d + q.N[k] * n);
    const foot = (x, z, r) => shell.add(new THREE.CylinderGeometry(r * 2.1, r * 2.6, 0.003, 18), COLOUR.violet, place(THREE, x, 0.0015, z));
    const post = (top, r = 0.0034) => { bar(THREE, shell, [top[0], 0, top[2]], top, r, COLOUR.shell); foot(top[0], top[2], r); };
    const every = Math.round(0.105 / ribbon.step);
    const low = (jump) => ribbon.at(jump.ramp[0]).P[1] < 0.1;
    for (let i = 0; i < ribbon.count; i += every) {
      const q = ribbon.samples[i];
      if (['loop', 'roll', 'gap', 'landing', 'spiral'].includes(q.part) || (q.part === 'ramp' && low(ribbon.jumpAt(q.s) ?? ribbon.jumps[0]))) continue;
      for (const side of [1, -1]) {
        const top = at(q, side * (W - 0.016), -THICK);
        if (top[1] > 0.016 && !this.inTheWay(top[0], top[2], top[1])) post(top);
      }
    }
    // Each ramp and landing closed at its sides, with a stripe under the edge, and a wall under its lip; a high one on posts at its lip instead.
    for (const jump of ribbon.jumps) {
      for (const [part, span] of [['ramp', jump.ramp], ['landing', jump.landing]]) {
        const lip = ribbon.at(part === 'ramp' ? jump.gap[0] - 0.004 : jump.gap[1] + 0.006);
        if (part === 'ramp' && !low(jump)) {
          for (const side of [1, -1]) post(at(lip, side * (W - 0.012), -THICK), 0.0044);
          continue;
        }
        const steps = Math.max(2, Math.round(ribbon.wrap(span[1] - span[0]) / 0.01));
        for (let m = 0; m < steps; m += 1) {
          const a = ribbon.at(span[0] + ribbon.wrap(span[1] - span[0]) * (m / steps));
          const b = ribbon.at(span[0] + ribbon.wrap(span[1] - span[0]) * ((m + 1) / steps));
          for (const side of [1, -1]) {
            const [p, r] = [at(a, side * (W - 0.002), -THICK), at(b, side * (W - 0.002), -THICK)];
            const under = (one) => [one[0], Math.max(0, one[1] - 0.007), one[2]];
            panel(shell, THREE, [p, r, under(r), under(p)], COLOUR.coral);
            panel(shell, THREE, [under(p), under(r), [r[0], 0, r[2]], [p[0], 0, p[2]]], COLOUR.shell);
          }
        }
        const [p, r] = [at(lip, W - 0.002, -THICK), at(lip, -W + 0.002, -THICK)];
        panel(shell, THREE, [p, r, [r[0], 0, r[2]], [p[0], 0, p[2]]], COLOUR.shade);
      }
    }
    for (const [from, to] of ribbon.rolls) {
      const long = ribbon.wrap(to - from);
      const start = ribbon.at(from);
      if (start.part === 'loop') {
        // Ribs round its outside, and on each side an arm from the floor to its shoulder.
        for (let m = 1; m < 14; m += 1) {
          const q = ribbon.at(from + long * (0.07 + m * 0.0615));
          bar(THREE, shell, at(q, W + 0.003, -THICK - 0.0022), at(q, -W - 0.003, -THICK - 0.0022), 0.0034, COLOUR.violet);
        }
        for (const [share, side] of [[0.27, -1], [0.73, 1]]) {
          const top = at(ribbon.at(from + long * share), side * (W + 0.008), -0.003);
          const stand = [0, 1, 2].map((k) => top[k] + start.L[k] * side * 0.012);
          const lean = (k, y) => [stand[0] + start.T[0] * k, y, stand[2] + start.T[2] * k];
          for (const k of [-0.055, 0.055]) {
            bar(THREE, shell, lean(k, 0), top, 0.0048, COLOUR.shell, 14);
            foot(lean(k, 0)[0], lean(k, 0)[2], 0.0048);
          }
          shell.add(new THREE.SphereGeometry(0.0095, 20, 14), COLOUR.violetHi, place(THREE, ...top));
          bar(THREE, shell, lean(-0.03, top[1] * 0.46), lean(0.03, top[1] * 0.46), 0.003, COLOUR.shell);
        }
      } else {
        // Hoops along the corkscrew's axis, big enough for the track and whoever hangs from it.
        const end = ribbon.at(to);
        const turn = Math.atan2(end.P[0] - start.P[0], end.P[2] - start.P[2]);
        const high = (start.P[1] + end.P[1]) / 2 + 0.11;
        for (let m = 0; m < 6; m += 1) {
          const f = 0.11 + (m * 0.78) / 5;
          const [x, z] = [start.P[0] + (end.P[0] - start.P[0]) * f, start.P[2] + (end.P[2] - start.P[2]) * f];
          shell.add(new THREE.TorusGeometry(0.174, 0.005, 12, 64), m % 2 ? COLOUR.shell : COLOUR.violet, place(THREE, x, high, z, 0, turn, 0));
          for (const side of [-1, 1]) {
            const out = [Math.cos(turn) * side, -Math.sin(turn) * side];
            bar(THREE, shell, [x + out[0] * 0.15, 0, z + out[1] * 0.15], [x + out[0] * 0.166, high - 0.05, z + out[1] * 0.166], 0.0042, COLOUR.shell);
            foot(x + out[0] * 0.15, z + out[1] * 0.15, 0.0042);
          }
        }
      }
    }
    const spiral = ribbon.samples.filter((q) => q.part === 'spiral');
    if (spiral.length) {
      const middle = [0, 2].map((k) => { const all = spiral.map((q) => q.P[k]); return (Math.min(...all) + Math.max(...all)) / 2; });
      const top = Math.max(...spiral.map((q) => q.P[1]));
      // Posts up its outside, past every turn below; and a column with QUAR's mark in the middle.
      for (let i = 0; i < 8; i += 1) {
        const angle = (i / 8) * Math.PI * 2 + 0.2;
        let best = null;
        for (const q of spiral) {
          const off = Math.abs(Math.atan2(Math.sin(Math.atan2(q.P[2] - middle[1], q.P[0] - middle[0]) - angle), Math.cos(Math.atan2(q.P[2] - middle[1], q.P[0] - middle[0]) - angle)));
          if (off < 0.03 && (!best || q.P[1] > best.P[1])) best = q;
        }
        if (best && best.P[1] > 0.09) post(at(best, -Math.sign(best.kg) * (W + 0.0065), 0), 0.0046);
      }
      shell.add(new THREE.CylinderGeometry(0.052, 0.066, top + 0.09, 40), COLOUR.shell, place(THREE, middle[0], (top + 0.09) / 2, middle[1]));
      for (const y of [0.09, 0.2, 0.31]) shell.add(new THREE.TorusGeometry(0.064 - y * 0.03, 0.0032, 10, 48), COLOUR.violet, place(THREE, middle[0], y, middle[1], Math.PI / 2, 0, 0));
      shell.add(new THREE.CylinderGeometry(0.078, 0.052, 0.02, 40), COLOUR.violetHi, place(THREE, middle[0], top + 0.1, middle[1]));
      shell.add(new THREE.CylinderGeometry(0.0032, 0.0042, 0.12, 14), COLOUR.shell, place(THREE, middle[0], top + 0.17, middle[1]));
      shell.add(new THREE.SphereGeometry(0.0072, 18, 12), COLOUR.amber, place(THREE, middle[0], top + 0.233, middle[1]));
      this.layer.flagAt = [middle[0], top + 0.198, middle[1]];
      const marks = new Parts(THREE);
      for (let i = 0; i < 4; i += 1) {
        const turn = (i * Math.PI) / 2 + 0.35;
        const plane = new THREE.PlaneGeometry(0.058, 0.058);
        const uv = plane.attributes.uv;
        for (let k = 0; k < uv.count; k += 1) uv.setX(k, uv.getX(k) / ROBOTS.length);
        marks.add(plane, 0xffffff, place(THREE, middle[0] + Math.sin(turn) * 0.0575, top + 0.045, middle[1] + Math.cos(turn) * 0.0575, 0, turn, 0));
      }
      this.layer.group.add(marks.mesh(this.materials.badge, 'marks', { cast: false }));
    }
  }

  /** What a jump goes over. */
  under(shell) {
    const { THREE, ribbon } = this;
    const { under } = this.race.track;
    if (!under) return;
    const jump = ribbon.jumps[0];
    const [from, to] = jump.gap.map((s) => ribbon.at(s));
    // Its own axes: along the jump, up, and to its right; the middle of the gap on the floor.
    const F = new THREE.Vector3(to.P[0] - from.P[0], 0, to.P[2] - from.P[2]);
    const long = F.length();
    F.normalize();
    const base = new THREE.Matrix4().makeBasis(F, new THREE.Vector3(0, 1, 0), new THREE.Vector3(-F.z, 0, F.x));
    base.setPosition((from.P[0] + to.P[0]) / 2, 0, (from.P[2] + to.P[2]) / 2);
    const add = (geometry, colour, m, inner = null) => shell.add(geometry, colour, inner ? base.clone().multiply(inner).multiply(m) : base.clone().multiply(m));
    if (under === 'karts') {
      const wide = long / 4;
      [COLOUR.coral, COLOUR.amber, COLOUR.teal, 0x4d8dff].forEach((colour, i) => {
        const own = place(THREE, wide * (i - 1.5), 0, i % 2 ? 0.012 : -0.008, 0, Math.PI / 2 + (i - 1.5) * 0.05, 0);
        add(roundedBox(THREE, 0.084, 0.013, 0.036, 0.006, 3), colour, place(THREE, 0, 0.0145, 0), own);
        add(roundedBox(THREE, 0.03, 0.007, 0.022, 0.0034, 3), colour, place(THREE, 0.033, 0.0135, 0, 0, 0, -0.1), own);
        add(new THREE.SphereGeometry(1, 24, 14), COLOUR.glass, place(THREE, 0.002, 0.0185, 0, 0, 0, 0, 0.021, 0.0125, 0.0135), own);
        add(roundedBox(THREE, 0.011, 0.0028, 0.046, 0.0012, 2), COLOUR.shell, place(THREE, -0.041, 0.0315, 0), own);
        for (const z of [-1, 1]) {
          add(roundedBox(THREE, 0.004, 0.013, 0.002, 0.0008, 1), COLOUR.ink, place(THREE, -0.04, 0.0245, z * 0.012), own);
          for (const x of [-0.029, 0.029]) {
            add(new THREE.CylinderGeometry(0.0108, 0.0108, 0.0105, 22).rotateX(Math.PI / 2), COLOUR.tyre, place(THREE, x, 0.0108, z * 0.0215), own);
            add(new THREE.CylinderGeometry(0.0058, 0.0058, 0.0112, 16).rotateX(Math.PI / 2), COLOUR.shell, place(THREE, x, 0.0108, z * 0.0215), own);
          }
        }
      });
    } else if (under === 'ducks') {
      add(roundedBox(THREE, long - 0.006, 0.008, 0.38, 0.0038, 3), COLOUR.shell, place(THREE, 0, 0.0036, 0));
      add(roundedBox(THREE, long - 0.026, 0.004, 0.36, 0.0018, 2), 0x3fb4ea, place(THREE, 0, 0.0066, 0));
      [[-0.042, -0.115, 0.4], [0.035, -0.05, 2.2], [-0.03, 0.03, 1.1], [0.045, 0.095, -0.6], [-0.045, 0.14, 2.9]].forEach(([x, z, turn], i) => {
        const own = place(THREE, x, 0.0075, z, 0, turn, 0, i === 1 ? 1.25 : 0.95);
        add(new THREE.SphereGeometry(1, 22, 14), 0xffd23e, place(THREE, 0, 0.007, 0, 0, 0, 0, 0.0175, 0.0098, 0.0125), own);
        add(new THREE.ConeGeometry(0.0058, 0.012, 14), 0xffd23e, place(THREE, -0.0165, 0.0125, 0, 0, 0, 0.9), own);
        add(new THREE.SphereGeometry(0.0082, 20, 14), 0xffd23e, place(THREE, 0.0095, 0.0205, 0), own);
        add(roundedBox(THREE, 0.0072, 0.0026, 0.0068, 0.0012, 2), COLOUR.coral, place(THREE, 0.0188, 0.0195, 0), own);
        for (const side of [-1, 1]) add(new THREE.SphereGeometry(0.0014, 10, 8), COLOUR.ink, place(THREE, 0.0152, 0.0232, side * 0.0042), own);
      });
    } else if (under === 'town') {
      // A street of toy houses, lower towards the landing.
      const tones = [0xf4f1f8, 0xffd9a0, 0xbfe6df, 0xf6c3b8, 0xd9ccf6];
      const roofs = [COLOUR.coral, COLOUR.violet, 0x3f7f86, 0xb35a3c];
      let k = 0;
      for (const z of [-0.074, 0, 0.074]) {
        for (const x of [-0.145, -0.075, -0.005, 0.065, 0.135]) {
          k += 1;
          const tall = (0.052 + ((k * 7) % 5) * 0.011) * (1 - Math.max(0, x) * 2.4);
          const wide = 0.044 + ((k * 3) % 3) * 0.004;
          const own = place(THREE, x + ((k * 5) % 3) * 0.004, 0, z);
          add(roundedBox(THREE, wide, tall, 0.046, 0.002, 1), tones[k % tones.length], place(THREE, 0, tall / 2, 0), own);
          if (k % 4) add(new THREE.CylinderGeometry(0.0005, wide * 0.75, 0.022, 4).rotateY(Math.PI / 4), roofs[k % roofs.length], place(THREE, 0, tall + 0.011, 0), own);
          else add(roundedBox(THREE, wide + 0.004, 0.005, 0.05, 0.0015, 1), roofs[(k >> 1) % roofs.length], place(THREE, 0, tall + 0.002, 0), own);
          for (const side of [-1, 1]) {
            for (const wx of [-1, 1]) for (let y = 0.02; y < tall - 0.012; y += 0.018) add(new THREE.BoxGeometry(0.0085, 0.0095, 0.0012), y > 0.03 && (k + wx) % 3 === 0 ? 0xffe08a : 0x35506e, place(THREE, wx * wide * 0.24, y, side * 0.0231), own);
          }
        }
      }
    }
  }

  /** Where the crowd stands: a round stage in three steps, and a flag on it where nothing higher carries one. */
  stage(shell) {
    const { THREE } = this;
    const { at: [x, z], size } = this.race.track.stage;
    CROWD.forEach(({ r, y }, i) => {
      const wide = r * size + 0.024;
      shell.add(new THREE.CylinderGeometry(wide, wide + 0.002, y, 56), i % 2 ? COLOUR.violetHi : COLOUR.shell, place(THREE, x, y / 2, z));
      shell.add(new THREE.TorusGeometry(wide, 0.0018, 8, 64), i % 2 ? COLOUR.shell : COLOUR.violet, place(THREE, x, y, z, Math.PI / 2, 0, 0));
    });
    if (this.layer.flagAt) return;
    shell.add(new THREE.CylinderGeometry(0.0032, 0.0042, 0.26, 14), COLOUR.shell, place(THREE, x, 0.13, z));
    shell.add(new THREE.SphereGeometry(0.0072, 18, 12), COLOUR.amber, place(THREE, x, 0.263, z));
    this.layer.flagAt = [x, 0.226, z];
  }

  /** Where the rivals wait and watch: a mat with a round for each. */
  paddock(shell) {
    const { THREE } = this;
    const { width, depth, apart } = PADDOCK;
    const [x, z] = this.race.track.paddock.at;
    shell.add(roundedBox(THREE, width, 0.005, depth, 0.0024, 2), 0x3d3466, place(THREE, x, 0.0026, z));
    for (let i = 0; i < 3; i += 1) {
      const at = x + (i - 1) * apart;
      shell.add(new THREE.CylinderGeometry(0.042, 0.044, 0.004, 44), COLOUR.shell, place(THREE, at, 0.005, z));
      shell.add(new THREE.TorusGeometry(0.0385, 0.0018, 8, 48), ROBOTS[i + 1].colour, place(THREE, at, 0.0072, z, Math.PI / 2, 0, 0));
    }
    for (const side of [-1, 1]) {
      const px = x + side * (width / 2 - 0.036);
      shell.add(roundedBox(THREE, 0.042, 0.03, 0.03, 0.006, 3), COLOUR.violet, place(THREE, px, 0.02, z - 0.02));
      shell.add(roundedBox(THREE, 0.03, 0.0035, 0.018, 0.0015, 2), COLOUR.amber, place(THREE, px, 0.036, z - 0.02));
    }
  }

  /** The start arch over the line: its board, and the three lamps. */
  arch(shell) {
    const { THREE, ribbon, layer } = this;
    const q = ribbon.at(0.012);
    // Its own axes: along the track, up, and to its right.
    const base = new THREE.Matrix4().makeBasis(new THREE.Vector3(q.T[0], 0, q.T[2]).normalize(), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-q.L[0], 0, -q.L[2]).normalize());
    base.setPosition(q.P[0], 0, q.P[2]);
    const add = (geometry, colour, m) => shell.add(geometry, colour, base.clone().multiply(m));
    const high = 0.262;
    for (const side of [-1, 1]) {
      const at = side * (HALF_WIDTH + 0.02);
      add(roundedBox(THREE, 0.016, high, 0.013, 0.005, 3), COLOUR.shell, place(THREE, 0, high / 2, at));
      add(roundedBox(THREE, 0.05, 0.008, 0.026, 0.0035, 3), COLOUR.violet, place(THREE, 0, 0.004, at));
    }
    const board = new THREE.Group();
    const wide = HALF_WIDTH * 2 + 0.062;
    add(roundedBox(THREE, 0.018, 0.054, wide, 0.006, 3), COLOUR.ink, place(THREE, 0, high - 0.004, 0));
    for (const side of [-1, 1]) {
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(wide - 0.014, 0.0455), this.face);
      plane.position.set(side * 0.0094, high - 0.004, 0);
      plane.rotation.y = (side * Math.PI) / 2;
      board.add(plane);
    }
    board.name = 'board';
    board.applyMatrix4(base);
    layer.group.add(board);
    // Three lamps under it, facing those who wait.
    layer.lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.0082, 20, 14), this.materials.lamp, 3);
    for (let i = 0; i < 3; i += 1) {
      const at = (i - 1) * 0.034;
      add(new THREE.CylinderGeometry(0.0125, 0.0125, 0.012, 24).rotateZ(Math.PI / 2), COLOUR.ink, place(THREE, -0.004, high - 0.045, at));
      layer.lamps.setMatrixAt(i, base.clone().multiply(place(THREE, -0.009, high - 0.045, at)));
      layer.lamps.setColorAt(i, new THREE.Color(0x3a1010));
    }
    add(roundedBox(THREE, 0.006, 0.008, 0.09, 0.002, 2), COLOUR.ink, place(THREE, 0, high - 0.034, 0));
    layer.lamps.frustumCulled = false;
    layer.group.add(layer.lamps);
  }

  /** What is painted on the deck: the boost pads, the start line, the grid and the warning before the jump. */
  painted() {
    const { THREE, ribbon, race, layer } = this;
    const flat = new Parts(THREE);
    const patch = (parts, s, along, d, across, colour, n = 0.0006, u = [0, 1], v = 1) => {
      const from = Math.round(ribbon.wrap(s - along / 2) / ribbon.step) % ribbon.count;
      const steps = Math.max(1, Math.round(along / ribbon.step));
      strip(THREE, parts, ribbon, [d + across / 2, n], [d - across / 2, n], [0, 1], colour, { from, steps, every: 1, u, v });
    };
    const square = 0.0148;
    for (let i = 0; i < 2; i += 1) for (let k = 0; k < 14; k += 1) patch(flat, 0.0035 + i * square, square, -HALF_WIDTH + 0.0085 + (k + 0.5) * square * 0.985, square * 0.985, (i + k) % 2 ? 0x15121f : 0xf6f3fb);
    for (const { back, lane } of GRID) {
      patch(flat, -back + 0.032, 0.004, lane, 0.05, 0xf6f3fb);
      for (const side of [-1, 1]) patch(flat, -back + 0.02, 0.026, lane + side * 0.0238, 0.0034, 0xf6f3fb);
    }
    // Stripes at both lips of a jump.
    for (const { gap } of ribbon.jumps) {
      for (const s of [gap[0] - 0.012, gap[1] + 0.014]) {
        for (let k = 0; k < 10; k += 1) patch(flat, s, 0.018, (k - 4.5) * 0.0205, 0.0205, k % 2 ? 0x15121f : COLOUR.amber);
      }
    }
    layer.group.add(flat.mesh(this.materials.flat, 'paint', { cast: false }));
    const pads = new Parts(THREE);
    for (const { s, d, length, width } of race.pads) patch(pads, s, length, d, width, 0xffffff, 0.0009, [0, 1], 18);
    layer.group.add(pads.mesh(this.materials.pads, 'boost pads', { cast: false }));
  }

  /** QUAR's flag, waving in its shader; it goes to the highest place on the track in use. */
  makeFlag() {
    const { THREE } = this;
    const material = new THREE.MeshStandardMaterial({ map: this.flag, side: THREE.DoubleSide, roughness: 0.7 });
    this.flagTime = { value: 0 };
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.flagTime;
      shader.vertexShader = `uniform float uTime;\n${shader.vertexShader}`.replace('#include <begin_vertex>', `
        vec3 transformed = position;
        float far = uv.x;
        transformed.z += sin(far * 7.0 - uTime * 5.0) * 0.006 * far;
        transformed.y += sin(far * 5.0 - uTime * 4.0) * 0.002 * far;`);
    };
    material.customProgramCacheKey = () => 'gyrolane-flag';
    this.waving = new THREE.Mesh(new THREE.PlaneGeometry(0.088, 0.055, 18, 4).translate(0.046, 0, 0), material);
    this.waving.castShadow = true;
    this.waving.name = 'flag';
    this.content.add(this.waving);
  }

  /** Little one-eyed watchers, that hop when there is something to cheer. */
  crowd() {
    const { THREE, layer } = this;
    const { at: [sx, sz], size } = this.race.track.stage;
    const body = new Parts(THREE);
    body.add(new THREE.SphereGeometry(1, 16, 12), 0xffffff, place(THREE, 0, 0.0135, 0, 0, 0, 0, 0.0092, 0.0135, 0.0092));
    const eye = new Parts(THREE);
    eye.add(new THREE.SphereGeometry(0.0046, 14, 10), 0xffffff, place(THREE, 0, 0.0172, 0.0066, 0, 0, 0, 1, 1, 0.6));
    eye.add(new THREE.SphereGeometry(0.0023, 10, 8), 0x120d1d, place(THREE, 0, 0.0172, 0.0092, 0, 0, 0, 1, 1, 0.5));
    layer.watchers = [];
    const tints = [0x8d5cf6, 0xff6b57, 0xffb21e, 0x1fc8b4, 0xf3a6d8, 0x6fb6ff, 0xf4f1f8];
    CROWD.forEach(({ r: wide, y, many: most }, row) => {
      const r = wide * size;
      const many = Math.round(most * size);
      for (let i = 0; i < many; i += 1) {
        const a = ((i + row * 0.37) / many) * Math.PI * 2;
        layer.watchers.push({ x: sx + Math.cos(a) * r, z: sz + Math.sin(a) * r, y, a, size: 0.86 + ((i * 7 + row * 3) % 5) * 0.075, tint: tints[(i * 3 + row) % tints.length], beat: (i * 1.7 + row) % 6.28 });
      }
    });
    const count = layer.watchers.length;
    layer.bodies = new THREE.InstancedMesh(body.geometry(), this.materials.paint, count);
    layer.eyes = new THREE.InstancedMesh(eye.geometry(), this.materials.paint, count);
    const c = new THREE.Color();
    layer.watchers.forEach((one, i) => layer.bodies.setColorAt(i, c.set(one.tint)));
    for (const mesh of [layer.bodies, layer.eyes]) {
      mesh.castShadow = mesh === layer.bodies;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      layer.group.add(mesh);
    }
  }

  // ---------------------------------------------------------------- what moves

  cells() {
    const { THREE, race, layer } = this;
    const shape = new Parts(THREE);
    shape.add(new THREE.CapsuleGeometry(0.0082, 0.0125, 8, 20), 0xffffff);
    const caps = new Parts(THREE);
    for (const y of [-1, 1]) caps.add(new THREE.CylinderGeometry(0.0086, 0.0086, 0.0046, 24), COLOUR.shell, place(THREE, 0, y * 0.0092, 0));
    caps.add(new THREE.CylinderGeometry(0.0036, 0.0036, 0.004, 16), COLOUR.amber, place(THREE, 0, 0.0162, 0));
    layer.glow = new THREE.InstancedMesh(shape.geometry(), this.materials.cell, race.cells.length);
    layer.caps = new THREE.InstancedMesh(caps.geometry(), this.materials.paint, race.cells.length);
    for (const mesh of [layer.glow, layer.caps]) {
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      layer.group.add(mesh);
    }
  }

  /** Each pulse as the wall of light it is: two low curtains across the track, running away from where it began. */
  pulses() {
    const { THREE } = this;
    const across = 10;
    this.curtains = [];
    const material = asLight(THREE, new THREE.ShaderMaterial({
      uniforms: { uShow: { value: 1 } },
      vertexShader: /* glsl */ 'varying vec2 vAt; void main() { vAt = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform float uShow; varying vec2 vAt;
        void main() {
          float up = 1.0 - vAt.y;
          float ripple = 0.7 + 0.3 * sin(vAt.x * 40.0);
          gl_FragColor = vec4(mix(vec3(0.25, 0.5, 1.0), vec3(0.8, 0.95, 1.0), up * up) * up * ripple * uShow * 1.5, 1.0);
        }`,
      side: THREE.DoubleSide,
    }));
    for (let i = 0; i < 6; i += 1) {
      const geometry = new THREE.PlaneGeometry(1, 1, across, 1);
      const mesh = new THREE.Mesh(geometry, material.clone());
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 8;
      mesh.name = 'pulse';
      this.curtains.push(mesh);
      this.content.add(mesh);
    }
    // The magnet's pull: a ribbon of light along the track to whoever it draws you to.
    this.beam = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 24, 1), asLight(THREE, new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ 'varying vec2 vAt; void main() { vAt = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform float uTime; varying vec2 vAt;
        void main() {
          float edge = 1.0 - abs(vAt.y * 2.0 - 1.0);
          float run = 0.45 + 0.55 * step(0.5, fract(vAt.x * 7.0 + uTime * 3.2));
          gl_FragColor = vec4(vec3(1.0, 0.36, 0.3) * edge * run * 1.2, 1.0);
        }`,
      side: THREE.DoubleSide,
    })));
    this.beam.frustumCulled = false;
    this.beam.visible = false;
    this.beam.renderOrder = 8;
    this.beam.name = 'magnet';
    this.content.add(this.beam);
  }

  robots() {
    const { THREE } = this;
    const { paint, tyre, badge } = this.materials;
    const shared = { paint, tyre, badge, faces: this.robotPictures.faces };
    this.models = ROBOTS.map((_, n) => new Robot(THREE, n, shared));
    this.pictures.push(...this.models.map((model) => ({ repaint: () => { model.face.needsUpdate = true; } })));
    const shapes = itemShapes(THREE);
    this.held = this.models.map((model) => {
      const group = new THREE.Group();
      for (const [item, geometry] of Object.entries(shapes)) {
        const mesh = new THREE.Mesh(geometry, paint);
        mesh.name = item;
        mesh.visible = false;
        mesh.castShadow = true;
        group.add(mesh);
      }
      this.content.add(model.group, group);
      return group;
    });
    // Stars round a head that has had a knock.
    const star = new THREE.OctahedronGeometry(0.0042);
    this.stars = new THREE.InstancedMesh(star, new THREE.MeshBasicMaterial({ color: 0xffd36b, toneMapped: false }), ROBOTS.length * 4);
    this.stars.frustumCulled = false;
    this.content.add(this.stars);
    const arrow = new THREE.ConeGeometry(0.009, 0.016, 3).rotateX(Math.PI);
    this.yours = new THREE.Mesh(arrow, asLight(THREE, new THREE.MeshBasicMaterial({ color: 0x9d7bff })));
    this.yours.name = 'yours';
    this.content.add(this.yours);
    this.ghost = new GhostRobot(THREE, this.models[0]);
    this.content.add(this.ghost.group);
    this.ghostLap = null;
    this.ghostShown = false;
  }

  /** The lap to race against, a `Ghost`, or null for none. */
  setGhost(ghost) {
    this.ghostLap = ghost || null;
    if (!ghost) {
      this.ghostShown = false;
      this.ghost.group.visible = false;
    }
  }

  /** The race says what happened: sparks for it, and the crowd up on its feet. */
  react(events) {
    const { THREE, race } = this;
    const c = new THREE.Color();
    for (const event of events) {
      const bot = race.bots[event.bot];
      const at = bot && race.pose(bot).at;
      const burst = (colour, many, fast, up, size, lasts, high = 0.02) => {
        c.set(colour);
        for (let i = 0; i < many; i += 1) {
          const a = Math.random() * Math.PI * 2;
          const v = fast * (0.4 + Math.random() * 0.6);
          this.sparks.emit(at[0], at[1] + high, at[2], Math.cos(a) * v, up * (0.5 + Math.random()), Math.sin(a) * v, c, size, lasts, Math.max(0, at[1] - 0.02));
        }
      };
      if (event.type === 'bump') burst(0xfff1c4, 9, 0.3, 0.25, 0.0045, 0.35, 0.05);
      else if (event.type === 'rail') burst(0xffd9a0, 7, 0.25, 0.2, 0.004, 0.3, 0.008);
      else if (event.type === 'land' && event.strength > 0.25) burst(0xcfc6e6, 12, 0.32, 0.08, 0.006, 0.4, 0.005);
      else if (event.type === 'fall') burst(0xff8a72, 14, 0.35, 0.35, 0.006, 0.5, 0.05);
      else if (event.type === 'thud') burst(0xcfc6e6, 7, 0.24, 0.12, 0.006, 0.4, 0.01);
      else if (event.type === 'cell') burst(0xb08cff, 16, 0.3, 0.22, 0.006, 0.45, 0.04);
      else if (event.type === 'back') burst(0xcdb2f5, 18, 0.2, 0.4, 0.006, 0.6, 0.02);
      else if (event.type === 'stunt') { for (const colour of [0xffcf5e, 0xa47bff, 0x5fe8d8]) burst(colour, 12, 0.4, 0.4, 0.007, 0.7, 0.04); }
      if (event.type === 'stunt' || event.type === 'finish' || event.type === 'go') this.excited = Math.max(this.excited, event.type === 'finish' ? 3.5 : 1.8);
      if (event.type === 'fall') this.excited = Math.max(this.excited, 0.7);
    }
  }

  update(dt, camera, renderer) {
    const { THREE, race, ribbon, layer } = this;
    this.time += dt;
    const { time } = this;
    this.fitShadow();
    const height = renderer ? renderer.getDrawingBufferSize(this.size || (this.size = new THREE.Vector2())).y : 800;
    const scale = this.root.getWorldScale(this.scaleNow || (this.scaleNow = new THREE.Vector3())).x;
    this.sparks.material.uniforms.scale.value = (height / 2) * (camera ? camera.projectionMatrix.elements[5] : 1.5) * scale;
    this.materials.line.uniforms.uTime.value = time;
    this.flagTime.value = time;
    this.waving.position.fromArray(layer.flagAt);
    this.chevrons.offset.y = -(time * 1.7) % 1;
    this.excited = Math.max(0, this.excited - dt);

    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const v = new THREE.Vector3();
    const one = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    // The crowd turns to look at you, and hops.
    const { you } = race;
    const at = race.pose(you).at;
    const keen = Math.min(1, this.excited);
    layer.watchers.forEach((w, i) => {
      const hop = Math.max(0, Math.sin(time * (7 + (i % 3)) + w.beat)) * 0.011 * keen + Math.max(0, Math.sin(time * 1.3 + w.beat * 3) - 0.92) * 0.03;
      let turnTo = Math.atan2(at[0] - w.x, at[2] - w.z);
      // No further round than its own way out over the edge lets it look.
      const out = Math.atan2(Math.cos(w.a), Math.sin(w.a));
      let off = turnTo - out;
      off = Math.atan2(Math.sin(off), Math.cos(off));
      turnTo = out + Math.max(-1.2, Math.min(1.2, off));
      q.setFromAxisAngle(up, turnTo);
      m.compose(v.set(w.x, w.y + hop, w.z), q, one.set(w.size, w.size * (1 + hop * 9), w.size));
      layer.bodies.setMatrixAt(i, m);
      layer.eyes.setMatrixAt(i, m);
    });
    layer.bodies.instanceMatrix.needsUpdate = true;
    layer.eyes.instanceMatrix.needsUpdate = true;

    race.cells.forEach((cell, i) => {
      const f = ribbon.near(cell.s);
      const size = cell.back > 0 ? (cell.back < 0.25 ? 1 - cell.back / 0.25 : 0) : 1;
      const high = 0.034 + Math.sin(time * 3 + i) * 0.003;
      v.set(...[0, 1, 2].map((k) => f.P[k] + f.L[k] * cell.d + f.N[k] * high));
      q.setFromUnitVectors(up, one.set(...f.N)).multiply(new THREE.Quaternion().setFromAxisAngle(up, time * 2 + i)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.35));
      m.compose(v, q, one.setScalar(Math.max(1e-4, size)));
      layer.glow.setMatrixAt(i, m);
      layer.caps.setMatrixAt(i, m);
    });
    layer.glow.instanceMatrix.needsUpdate = true;
    layer.caps.instanceMatrix.needsUpdate = true;

    const lamps = new THREE.Color();
    for (let i = 0; i < 3; i += 1) {
      if (race.phase === 'countdown') lamps.set(race.lights > i ? 0xffb21e : 0x3a1010);
      else if (race.phase === 'racing' && race.clock < 1.2) lamps.set(0x4dff8e);
      else lamps.set(0x3a1010);
      layer.lamps.setColorAt(i, lamps);
    }
    layer.lamps.instanceColor.needsUpdate = true;

    this.updateLights();
    this.updateRobots(dt);
    this.sparks.update(dt);
  }

  /** The pulses' curtains, and the magnet's ribbon. */
  updateLights() {
    const { race, ribbon } = this;
    const put = (attribute, i, p, d, n) => attribute.setXYZ(i, ...[0, 1, 2].map((k) => p.P[k] + p.L[k] * d + p.N[k] * n));
    this.curtains.forEach((mesh, i) => {
      const pulse = race.pulses[i >> 1];
      mesh.visible = Boolean(pulse);
      if (!pulse) return;
      const f = ribbon.at(pulse.s + (i % 2 ? pulse.r : -pulse.r));
      const p = mesh.geometry.attributes.position;
      const across = p.count / 2;
      for (let k = 0; k < across; k += 1) {
        const d = HALF_WIDTH * (1 - (2 * k) / (across - 1));
        put(p, k, f, d, 0.03);
        put(p, k + across, f, d, 0.001);
      }
      p.needsUpdate = true;
      const uv = mesh.geometry.attributes.uv;
      if (!mesh.userData.laid) {
        for (let k = 0; k < across; k += 1) { uv.setY(k, 1); uv.setY(k + across, 0); }
        uv.needsUpdate = true;
        mesh.userData.laid = true;
      }
      mesh.material.uniforms.uShow.value = 1 - (pulse.r / 0.42) ** 2 * 0.7;
    });
    const bot = race.bots.find((one) => one.magnet > 0 && one.pulled !== null && one.mode !== 'tumble');
    this.beam.visible = Boolean(bot);
    if (!bot) return;
    const other = race.bots[bot.pulled];
    const gap = Math.max(0.01, ribbon.apart(bot.s, other.s));
    const p = this.beam.geometry.attributes.position;
    const along = p.count / 2;
    for (let k = 0; k < along; k += 1) {
      const f = k / (along - 1);
      const q = ribbon.at(bot.s + gap * f);
      const d = bot.d + (other.d - bot.d) * f;
      const n = 0.05 + Math.sin(f * Math.PI) * 0.02;
      put(p, k, q, d + 0.006, n);
      put(p, k + along, q, d - 0.006, n);
    }
    p.needsUpdate = true;
    this.beam.material.uniforms.uTime.value = this.time;
  }

  updateRobots(dt) {
    const { THREE, race } = this;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const v = new THREE.Vector3();
    const c = new THREE.Color();
    const you = race.pose(race.you).at;
    race.bots.forEach((bot, n) => {
      const model = this.models[n];
      const pose = race.pose(bot);
      // A rival waiting watches you go by, and cheers a somersault.
      const look = bot.parked ? Math.atan2(you[0] - pose.at[0], you[2] - pose.at[2]) : bot.steer * 0.7;
      const cheer = bot.parked ? Math.min(1, this.excited) * (n % 2 ? 0.8 : 1) : bot.mood === 'happy' || bot.mood === 'proud' ? (bot.finished ? 1 : 0.6) : 0;
      model.update(dt, bot, pose, { look, cheer });
      if (bot.boost > 0 && bot.mode === 'ride' && Math.random() < 0.7) {
        c.set(bot.boostKind === 'stunt' ? 0xffcf5e : bot.boostKind === 'pad' ? 0xff9a3a : 0xa47bff);
        v.set(-0.03, 0.012, (Math.random() - 0.5) * 0.012).applyQuaternion(model.group.quaternion).add(model.group.position);
        this.sparks.emit(v.x, v.y, v.z, (Math.random() - 0.5) * 0.08, 0.06 + Math.random() * 0.08, (Math.random() - 0.5) * 0.08, c, 0.0065, 0.26, Math.max(0, pose.at[1] - 0.02));
      }
      const held = this.held[n];
      const item = bot.magnet > 0 ? 'magnet' : bot.springing ? null : bot.roulette > 0 ? ['magnet', 'spring', 'pulse'][Math.floor(this.time * 9) % 3] : bot.item;
      const standing = bot.mode === 'ride' || bot.mode === 'air';
      for (const mesh of held.children) mesh.visible = !bot.parked && standing && mesh.name === item;
      if (item && standing) {
        const high = 0.137 * BOT.size * bot.tall + Math.sin(this.time * 4 + n) * 0.003;
        held.position.set(0, high, 0).applyQuaternion(model.group.quaternion).add(model.group.position);
        held.quaternion.copy(model.group.quaternion).multiply(q.setFromAxisAngle(v.set(0, 1, 0), bot.magnet > 0 ? Math.PI / 2 : this.time * 2.4));
        held.scale.setScalar((bot.roulette > 0 ? 0.85 : 1.05) * BOT.size);
      }
      const dizzy = bot.mode === 'tumble' || bot.mode === 'rise' || (bot.shaken > 0 && standing);
      for (let k = 0; k < 4; k += 1) {
        if (!dizzy) { this.stars.setMatrixAt(n * 4 + k, m.makeScale(0, 0, 0)); continue; }
        const a = this.time * 5 + (k * Math.PI) / 2;
        v.set(0, 0.118 * BOT.size * bot.tall, 0).applyQuaternion(model.group.quaternion).add(model.group.position);
        m.compose(v.add(new THREE.Vector3(Math.cos(a) * 0.026, 0.004 * Math.sin(a * 2), Math.sin(a) * 0.026)), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), a * 2), new THREE.Vector3(1, 1.3, 1));
        this.stars.setMatrixAt(n * 4 + k, m);
      }
    });
    this.stars.instanceMatrix.needsUpdate = true;
    this.yours.visible = race.you.mode !== 'back';
    this.yours.position.set(you[0], you[1] + 0.158 * BOT.size + (race.you.item || race.you.roulette > 0 || race.you.magnet > 0 ? 0.018 : 0) + Math.sin(this.time * 3) * 0.004, you[2]);
    this.yours.rotation.y = this.time * 1.5;

    const ghost = this.ghostLap;
    const lap = ghost && race.phase === 'racing' && !race.you.finished ? ghost.at(race.clock - race.you.lapStart, this.ribbon.length) : null;
    this.ghostShown = Boolean(lap);
    this.ghost.group.visible = this.ghostShown;
    if (lap) {
      const pose = race.stood(lap);
      this.ghost.group.position.fromArray(pose.at);
      this.ghost.group.quaternion.fromArray(pose.turn);
    }
  }

  /** The shadow's reach fitted to the set at whatever size it is drawn. */
  fitShadow() {
    const scale = this.root.getWorldScale(this.scaleNow || (this.scaleNow = new this.THREE.Vector3())).x;
    if (Math.abs(scale - this.shadowScale) < 1e-6) return;
    this.shadowScale = scale;
    const { camera } = this.light.shadow;
    const reach = (Math.max(this.footprint.width, this.footprint.depth * 1.2) / 2 + 0.16) * scale;
    Object.assign(camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.1 * scale, far: 4 * scale });
    camera.updateProjectionMatrix();
    this.light.position.set(0.55, 1.6, 0.85);
    this.light.shadow.bias = -0.0003;
    this.light.shadow.normalBias = 0.0008 * scale;
  }

  /** Painted again: the browser gives a lost canvas back blank. */
  repaint() {
    for (const one of this.pictures) one.repaint();
  }

  /** Everything compiled and drawn once ahead of the start, so that putting it down waits for nothing. */
  warmUp(renderer, scene, camera) {
    const { root, THREE } = this;
    const kept = { visible: root.visible, position: root.position.clone(), rotation: root.quaternion.clone(), scale: root.scale.clone() };
    const shown = [];
    root.traverse((one) => shown.push([one, one.visible]));
    try {
      camera.updateMatrixWorld();
      root.position.set(0, -0.5, -1.8).applyMatrix4(camera.matrixWorld);
      root.quaternion.identity();
      root.scale.setScalar(1);
      this.update(0, camera, renderer);
      root.traverse((one) => { one.visible = true; });
      renderer.compile(scene, camera);
      // Once without it and twice with it: a shadow's programs go by the
      // lights of the frame before, of which there are none as it is put down.
      root.visible = false;
      renderer.render(scene, camera);
      root.visible = true;
      renderer.render(scene, camera);
      renderer.render(scene, camera);
      renderer.clear();
    } finally {
      for (const [one, visible] of shown) one.visible = visible;
      root.visible = kept.visible;
      root.position.copy(kept.position);
      root.quaternion.copy(kept.rotation);
      root.scale.copy(kept.scale);
      void THREE;
    }
  }

  /** Where a place on the set is in the room. */
  toWorld(at) {
    return this.content.localToWorld(new this.THREE.Vector3(...at));
  }

  /** Where a place in the room is on the set. */
  toSet(point) {
    return this.content.worldToLocal(point.clone()).toArray();
  }

  /** The place on the track nearest a point of the floor as seen from above; where it passes there more than once, the one that comes next after `from`. */
  nearest(x, z, from = 0) {
    const { ribbon } = this;
    let best = null;
    for (const q of ribbon.samples) {
      if (q.N[1] < 0.3) continue;
      const far = Math.hypot(q.P[0] - x, q.P[2] - z);
      // Under half the track's width off counts as on it.
      const cost = Math.max(far, HALF_WIDTH) + 0.02 * ribbon.wrap(q.s - from + 0.3);
      if (!best || cost < best.cost) best = { cost, s: q.s };
    }
    return best.s;
  }
}

// ------------------------------------------------------------------ outline

/** The outline to aim with: both edges of a track (from `addTrack`) as seen from above, laid flat; dashed where the floor under it is only assumed. */
export function trackOutline(THREE, track, { dashed = false, colour = 0xeef0ff } = {}) {
  const { ribbon } = track;
  const [ox, oz] = track.middle.map((v) => -v);
  const position = [];
  const index = [];
  const dash = Math.round(0.05 / ribbon.step);
  for (const side of [-1, 1]) {
    let run = false;
    for (let m = 0; m <= ribbon.count; m += 1) {
      const q = ribbon.samples[m % ribbon.count];
      if (dashed && Math.floor(m / dash) % 2) { run = false; continue; }
      const base = position.length / 3;
      for (const d of [HALF_WIDTH - 0.006, HALF_WIDTH + 0.006]) position.push(q.P[0] + q.L[0] * d * side + ox, 0, q.P[2] + q.L[2] * d * side + oz);
      if (run) index.push(base - 2, base - 1, base + 1, base - 2, base + 1, base);
      run = true;
    }
  }
  const mesh = (points, order, opacity) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    geometry.setIndex(order);
    const one = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: colour, side: THREE.DoubleSide, transparent: true, opacity, depthWrite: false }));
    one.renderOrder = 5;
    return one;
  };
  const group = new THREE.Group();
  group.name = dashed ? 'outline, dashed' : 'outline';
  group.add(mesh(position, index, 0.85));
  if (!dashed) {
    const fill = [];
    const order = [];
    for (let m = 0; m <= ribbon.count; m += 2) {
      const q = ribbon.samples[m % ribbon.count];
      for (const d of [-HALF_WIDTH, HALF_WIDTH]) fill.push(q.P[0] + q.L[0] * d + ox, 0, q.P[2] + q.L[2] * d + oz);
      const b = fill.length / 3;
      if (m) order.push(b - 4, b - 3, b - 1, b - 4, b - 1, b - 2);
    }
    group.add(mesh(fill, order, 0.13));
  }
  return group;
}

/** A track drawn small, seen from in front and above, for the button that chooses it. */
export function drawTrack(canvas, ribbon, { deck = '#cdb2f5', edge = '#eef0ff' } = {}) {
  const g = canvas.getContext('2d');
  const { width, height } = canvas;
  g.clearRect(0, 0, width, height);
  const seen = (p) => [p[0], p[2] * 0.56 - p[1] * 0.95];
  const edges = ribbon.samples.map((q) => [1, -1].map((side) => seen([0, 1, 2].map((k) => q.P[k] + q.L[k] * side * HALF_WIDTH * 0.72))));
  const all = edges.flat();
  const [x0, x1] = [Math.min(...all.map((p) => p[0])), Math.max(...all.map((p) => p[0]))];
  const [y0, y1] = [Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[1]))];
  const k = Math.min((width - 6) / (x1 - x0), (height - 6) / (y1 - y0));
  const on = ([x, y]) => [width / 2 + (x - (x0 + x1) / 2) * k, height / 2 + (y - (y0 + y1) / 2) * k];
  const step = 6;
  const pieces = [];
  for (let i = 0; i < ribbon.count; i += step) {
    const q = ribbon.samples[i];
    if (q.gone || ribbon.samples[(i + step) % ribbon.count].gone) continue;
    pieces.push({ corners: [...edges[i], ...[...edges[(i + step) % ribbon.count]].reverse()].map(on), far: q.P[2] + q.P[1] * 0.4, up: q.N[1], high: q.P[1] });
  }
  // The far ones first, so that what is in front covers them.
  pieces.sort((a, b) => a.far - b.far);
  for (const { corners, up, high } of pieces) {
    g.globalAlpha = up > 0 ? 0.62 + Math.min(0.38, high * 1.2) : 0.42;
    g.fillStyle = deck;
    g.beginPath();
    corners.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.fill();
    g.globalAlpha = 1;
    g.strokeStyle = edge;
    g.lineWidth = 1;
    for (const [a, b] of [[0, 3], [1, 2]]) { g.beginPath(); g.moveTo(...corners[a]); g.lineTo(...corners[b]); g.stroke(); }
  }
}

export { GyroSounds } from './quar-gyrolane-sounds.js?v=6c9c57fbd1';
