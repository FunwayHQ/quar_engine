/**
 * Bangerdome's dome: the stands round its floor and the ribs of lamps over
 * it, the boards of light, the big screen; and in it one of four arenas
 * (`quar-bangerdome-sets.js`) with what stands about in it, the old cars, the
 * crane and what is picked up. A page hands its Three.js in; everything is in
 * the dome's own metres.
 */
import { pictureTexture, repainted } from './quar-shared.js?v=66e4bd7ac0';
import { FONT, SUNK, boardPicture, boardsOf, roundOf, signOf, stands, wreck } from './quar-testorace-arena.js?v=a1a6c7a5b3';
import { packedAs } from './quar-testorace-bodies.js?v=3f004a88f0';
import { geometryOf, paint } from './quar-testorace-paint.js?v=bada7d695f';
import { ARENAS, CAR, ORDER, RING, smooth } from './quar-bangerdome-arenas.js?v=5a186b8e65';
import { FINDS } from './quar-bangerdome-arms.js?v=536b4e19fe';
import { Floor, Lava } from './quar-bangerdome-floor.js?v=855616b119';
import { TINTS, findShapes, thing } from './quar-bangerdome-props.js?v=a9ac7da1f6';
import { CRANE, CROWN, STANDS, crane, heaped, ribs, setting, stacks } from './quar-bangerdome-sets.js?v=e1d4562620';

export { SUNK };

/** The stands round the floor: one row before the one who watches, five behind it all. */
export const ROUND = roundOf({
  field: RING, split: { x: 7, z: 4, corner: 5 }, rows: (nz) => (nz > 0.96 ? 1 : nz > 0.62 ? 2 : nz > 0.2 ? 3 : nz > -0.5 ? 4 : 5),
  wall: { high: 0.0452, thick: 0.012 }, row: { deep: 0.0165, high: 0.0118, first: 0.0478 },
});
/** Half how wide and deep all of it is, with what rises behind. */
export const REACH = { x: RING.x + 0.142, z: RING.z + 0.142 };
export const SCREEN = { wide: 0.3, high: 0.16875, y: 0.298, z: -(RING.z + 0.108), leans: -0.16 };

const BRIGHT = [0xe5473c, 0x2f8fd8, 0xf2b632, 0x4bae5a, 0xe9e4d8, 0xd66bb0, 0x5c6bd8, 0xee7f33];
/** What colour each pick-up's light on the ground is. */
export const FIND_TINT = { rockets: [1.6, 0.3, 0.2], mines: [1.5, 0.7, 0.1], gun: [1.4, 0.4, 0.3], fireworks: [1.1, 0.4, 1.7], oil: [1.3, 0.8, 0.15], glove: [1.7, 0.25, 0.35], magnet: [1.6, 0.35, 0.25], nitro: [0.1, 1.5, 1.3], repair: [1.5, 1.1, 0.25] };

/** So many old cars there may be to drive over. */
const OLD_CARS = 24;

export class Dome {
  /** `shared` what the paint reads (`seen`), `lite` for slower chips. */
  constructor(THREE, { shared, lite = false }) {
    Object.assign(this, { THREE, shared, lite });
    this.group = new THREE.Group();
    this.group.name = 'dome';
    this.plain = paint(THREE, shared);
    this.floor = new Floor(THREE, { lite });
    this.lava = new Lava(THREE, this.floor);
    this.group.add(this.floor.group, this.lava.mesh);
    this.still(stands(ROUND, STANDS), 'stands', this.group);
    const { parts, bulbs } = ribs(ROUND);
    this.still(parts, 'ribs', this.group, { receive: false });
    this.lamps(bulbs);
    const { mesh, uniforms } = boardsOf(THREE, ROUND, { low: 0.0345, high: 0.0452, out: -0.0016 });
    this.boardUniforms = uniforms;
    this.group.add(mesh);
    this.boards = {};
    const sign = signOf(THREE, 'BANGERDOME', '#ff8a2a');
    sign.scale.setScalar(1.08);
    sign.position.set(0, 0.037, RING.z + ROUND.outerOf(3) + 0.0028);
    this.group.add(sign);
    this.signMaterial = sign.material;
    this.screenOf();
    this.cars = this.many(wreck(), OLD_CARS, 'old cars', { crushed: true, cast: true });
    this.crush = new THREE.InstancedBufferAttribute(new Float32Array(OLD_CARS), 1);
    this.cars.geometry.setAttribute('crush', this.crush);
    this.finds = Object.fromEntries(Object.entries(findShapes()).map(([what, piece]) => [what, this.many(piece, 8, `find ${what}`)]));
    this.halos();
    this.sets = {};
    this.scratch = { m: new THREE.Matrix4(), n: new THREE.Matrix4(), q: new THREE.Quaternion(), r: new THREE.Quaternion(), p: new THREE.Vector3(), s: new THREE.Vector3(1, 1, 1), up: new THREE.Vector3(0, 1, 0), axis: new THREE.Vector3(), colour: new THREE.Color() };
    this.time = 0;
  }

  /** Parts as meshes, as many as their points ask for. */
  still(parts, name, into, { receive = true, cast = false } = {}) {
    const { THREE } = this;
    let list = [], points = 0;
    const done = () => {
      if (!list.length) return;
      const mesh = new THREE.Mesh(geometryOf(THREE, packedAs(list)), this.plain);
      Object.assign(mesh, { name, receiveShadow: receive, castShadow: cast });
      into.add(mesh);
      [list, points] = [[], 0];
    };
    for (const one of parts) {
      const n = one[0].position.length / 3;
      if (points + n > 16000) done();
      list.push(one);
      points += n;
    }
    done();
  }

  many(piece, count, name, { crushed = false, cast = false, into = this.group } = {}) {
    const { THREE } = this;
    const mesh = new THREE.InstancedMesh(geometryOf(THREE, piece), crushed ? paint(THREE, this.shared, { crushed }) : this.plain, count);
    Object.assign(mesh, { name, castShadow: cast, receiveShadow: true, frustumCulled: false });
    const white = new THREE.Color(1, 1, 1);
    for (let i = 0; i < count; i += 1) mesh.setColorAt(i, white);
    mesh.count = 0;
    into.add(mesh);
    return mesh;
  }

  /** The lamps along the ribs: light runs up them. */
  lamps(places) {
    const { THREE } = this;
    this.bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.0026, 7, 5), new THREE.MeshBasicMaterial({ toneMapped: false }), places.length);
    this.bulbs.frustumCulled = false;
    this.bulbs.name = 'bulbs';
    const m = new THREE.Matrix4(), c = new THREE.Color(1, 1, 1);
    places.forEach(([x, y, z], k) => { this.bulbs.setMatrixAt(k, m.makeTranslation(x, y, z)); this.bulbs.setColorAt(k, c); });
    this.bulbPlaces = places;
    /** What they do: 'run', or all of one colour for a while. */
    this.signal = { colour: null, for: 0 };
    this.group.add(this.bulbs);
  }

  /** The ribs' lamps all one colour, for so many seconds. */
  blaze(colour, seconds) { this.signal = { colour, for: seconds }; }

  /** The light on the ground under what can be picked up. */
  halos() {
    const { THREE } = this;
    this.halo = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.05, 0.05).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      uniforms: { time: { value: 0 } },
      vertexShader: 'varying vec2 at; varying vec3 tint; void main() { at = uv * 2.0 - 1.0; tint = instanceColor; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform float time; varying vec2 at; varying vec3 tint;
        void main() {
          float r = length(at), a = atan(at.y, at.x);
          float ring = exp(-pow((r - 0.72) / 0.07, 2.0)) * (0.55 + 0.45 * smoothstep(0.0, 0.3, sin(a * 3.0 + time * 3.0)));
          float pulse = exp(-pow((r - fract(time * 0.6) * 0.72) / 0.09, 2.0)) * (1.0 - fract(time * 0.6)) * 0.5;
          gl_FragColor = vec4(tint * (ring + pulse + 0.16 * (1.0 - smoothstep(0.2, 0.75, r))), 1.0);
          #include <colorspace_fragment>
        }`,
    }), 8);
    this.halo.name = 'halos';
    this.halo.frustumCulled = false;
    this.halo.renderOrder = 6;
    for (let i = 0; i < 8; i += 1) this.halo.setColorAt(i, new THREE.Color(1, 1, 1));
    this.halo.count = 0;
    this.group.add(this.halo);
  }

  // -------------------------------------------------------------- the screen

  /** The big screen, held up behind the viewers: words, or a picture of the arena itself. */
  screenOf() {
    const { THREE } = this;
    const { wide, high, y, z, leans } = SCREEN;
    this.canvas = document.createElement('canvas');
    this.canvas.width = 768;
    this.canvas.height = 432;
    this.picture = pictureTexture(THREE, this.canvas);
    this.picture.colorSpace = THREE.SRGBColorSpace;
    const hung = new THREE.Group();
    hung.position.set(0, y, z);
    hung.rotation.x = leans;
    this.screen = new THREE.Mesh(new THREE.PlaneGeometry(wide, high), new THREE.MeshBasicMaterial({ map: this.picture, toneMapped: false }));
    // What was copied off the canvas is as the eye sees it already.
    this.copied = { value: 0 };
    this.screen.material.onBeforeCompile = (shader) => {
      shader.uniforms.copied = this.copied;
      shader.fragmentShader = `uniform float copied;\n${shader.fragmentShader.replace('#include <map_fragment>', 'vec4 seen = texture2D(map, vMapUv);\nif (copied > 0.5) seen = sRGBTransferEOTF(seen);\ndiffuseColor.rgb *= seen.rgb;')}`;
    };
    this.screen.material.customProgramCacheKey = () => "Bangerdome's screen";
    this.screen.name = 'screen';
    hung.add(this.screen);
    this.hung = hung;
    this.group.add(hung);
    this.show({ title: 'BANGERDOME', words: 'Eight go in.' });
  }

  /** `title` and `words`, or `rows` of `{ name, colour, words, out }` in order, up to eight. */
  show({ title = null, words = '', rows = null, colour = '#ffffff' }) {
    const g = this.canvas.getContext('2d'), [w, h] = [768, 432];
    const back = g.createLinearGradient(0, 0, w, h);
    back.addColorStop(0, '#3a1408');
    back.addColorStop(1, '#100a14');
    g.globalAlpha = 1;
    g.fillStyle = back;
    g.fillRect(0, 0, w, h);
    g.textBaseline = 'middle';
    const fit = (text, size, most) => { g.font = `800 ${size}px ${FONT}`; const wide = g.measureText(text).width; if (wide > most) g.font = `800 ${(size * most) / wide}px ${FONT}`; };
    if (rows) {
      rows.slice(0, 8).forEach((row, k) => {
        const [x, y] = [12 + Math.floor(k / 4) * 376, 58 + (k % 4) * 104];
        g.globalAlpha = row.out ? 0.42 : 1;
        g.fillStyle = k === 0 ? '#ffffff2e' : '#ffffff14';
        g.fillRect(x, y - 44, 368, 92);
        g.fillStyle = row.colour;
        g.fillRect(x, y - 44, 14, 92);
        g.textAlign = 'left';
        fit(row.name, 46, 218);
        g.fillStyle = '#ffffff';
        g.fillText(row.name, x + 30, y + 4);
        if (row.out) { const wide = g.measureText(row.name).width; g.fillRect(x + 28, y + 1, wide + 6, 5); }
        g.textAlign = 'right';
        fit(row.words, 44, 92);
        g.fillStyle = '#ffd24a';
        g.fillText(row.words, x + 354, y + 4);
      });
      g.globalAlpha = 1;
    } else {
      // Stripes above and below, the words between.
      for (const y of [0, h - 34]) { g.save(); g.beginPath(); g.rect(0, y, w, 34); g.clip(); g.fillStyle = '#ffb21a'; g.fillRect(0, y, w, 34); g.fillStyle = '#15101a'; for (let x = -40; x < w + 40; x += 56) { g.beginPath(); g.moveTo(x, y + 34); g.lineTo(x + 28, y + 34); g.lineTo(x + 62, y); g.lineTo(x + 34, y); g.closePath(); g.fill(); } g.restore(); }
      g.textAlign = 'center';
      fit(title, 128, 660);
      g.fillStyle = colour;
      g.fillText(title, w / 2, words ? 190 : 222);
      if (words) { fit(words, 52, 650); g.fillStyle = '#ffd9a8'; g.fillText(words, w / 2, 308); }
    }
    repainted(this.picture, this.canvas);
    this.shows(null);
  }

  /** The screen shows what was copied off the canvas instead of its words (`null`: the words again). */
  shows(texture) { this.copied.value = texture ? 1 : 0; const map = texture ?? this.picture; if (this.screen.material.map !== map) this.screen.material.map = map; }

  // -------------------------------------------------------------- the arenas

  /** One arena's own things, made once. */
  setOf(ground) {
    const { THREE } = this;
    const { id, arena } = ground;
    if (this.sets[id]) return this.sets[id];
    const group = new THREE.Group();
    group.name = `set ${id}`;
    this.still(setting(id, ROUND, arena), `set ${id}`, group, { cast: id === 'deck' });
    const counts = {};
    for (const [type] of arena.things) counts[type] = (counts[type] ?? 0) + 1;
    const things = {};
    for (const [type, n] of Object.entries(counts)) {
      const mesh = this.many(thing(type, id), n, `things ${type}`, { cast: true, into: group });
      const tints = TINTS[type];
      if (tints) for (let i = 0; i < n; i += 1) mesh.setColorAt(i, new THREE.Color(tints[i % tints.length]));
      things[type] = mesh;
    }
    const own = { group, things };
    if (arena.crane) own.crane = this.craneOf(arena.crane, group);
    if (id === 'heap') this.pile(stacks(ROUND), group);
    group.visible = false;
    this.group.add(group);
    return (this.sets[id] = own);
  }

  /** The old cars on the heaps behind the viewers: there to be seen, never touched. */
  pile(list, into) {
    const { THREE } = this;
    const { q, p, s, up, m, colour } = this.scratch;
    const mesh = this.many(heaped(), list.length, 'heaped cars', { crushed: true, into });
    const crush = new Float32Array(list.length);
    list.forEach(([x, y, z, turn, much, look], k) => {
      mesh.setMatrixAt(k, m.compose(p.set(x, y, z), q.setFromAxisAngle(up, turn), s.setScalar(CAR.long / 1.745)));
      mesh.setColorAt(k, colour.set(BRIGHT[look]).multiplyScalar(0.8));
      crush[k] = much;
    });
    s.setScalar(1);
    mesh.count = list.length;
    mesh.geometry.setAttribute('crush', new THREE.InstancedBufferAttribute(crush, 1));
  }

  craneOf({ mast: at }, into) {
    const { THREE } = this;
    const parts = crane(at);
    const set = (list, cast = true) => { const group = new THREE.Group(); this.still(list, 'crane', group, { cast, receive: false }); return group; };
    into.add(set(parts.mast, false));
    const arm = set(parts.arm, false);
    arm.position.set(at[0], CRANE.high, at[1]);
    const trolley = set(parts.trolley, false), magnet = set(parts.magnet);
    const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.0007, 0.0007, 1, 5).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ color: 0x2a2a30 }));
    // Where it is, seen on the ground: a disc of shade that closes in.
    into.add(arm, trolley, magnet, rope);
    return { arm, trolley, magnet, rope, at };
  }

  /** Set out for an arena. */
  lay(ground) {
    const { THREE } = this;
    this.ground = ground;
    for (const id of ORDER) if (this.sets[id]) this.sets[id].group.visible = false;
    this.set = this.setOf(ground);
    this.set.group.visible = true;
    this.floor.lay(ground, this.lite ? 2 : 1);
    this.lava.mesh.visible = ground.lava !== null;
    this.shared.dirt.value.setRGB(...this.floor.seen);
    if (!this.boards[ground.id]) {
      const picture = pictureTexture(THREE, boardPicture(THREE, [['BANGERDOME', '#ffffff'], null, ['QUAR ENGINE', '#c9a8ff'], [ARENAS[ground.id].name.toUpperCase(), '#ffd24a'], ['LAST ONE ROLLING', '#ff8a2a'], null, ['MIND THE PAINT', '#35e0d0'], ['AR IN YOUR BROWSER', '#ffffff']]));
      this.boards[ground.id] = Object.assign(picture, { colorSpace: THREE.SRGBColorSpace, wrapS: THREE.RepeatWrapping, anisotropy: 4 });
    }
    this.boardUniforms.picture.value = this.boards[ground.id];
    // The old cars to drive over.
    const { q, p, s, up, m, colour } = this.scratch;
    const small = CAR.long / 1.745;
    let n = 0;
    for (const car of ground.cars) {
      q.setFromAxisAngle(up, car.heading + Math.PI / 2);
      this.cars.setMatrixAt(n, m.compose(p.set(car.x, car.floor, car.z), q, s.setScalar(small)));
      this.cars.setColorAt(n, colour.set(BRIGHT[car.look % BRIGHT.length]));
      this.crush.array[n] = car.crush;
      n += 1;
    }
    s.setScalar(1);
    this.cars.count = n;
    this.cars.instanceMatrix.needsUpdate = this.cars.instanceColor.needsUpdate = this.crush.needsUpdate = true;
  }

  // -------------------------------------------------------------- each frame

  /** `view` what the bout has now, or had when it is shown again. */
  update(dt, view) {
    this.time = (this.time + dt) % 3600;
    this.boardUniforms.shift.value = (this.time * 0.035) % 1;
    this.boardUniforms.flash.value = Math.max(0, this.boardUniforms.flash.value - dt * 1.4);
    this.halo.material.uniforms.time.value = this.time;
    this.runs(dt);
    const { ground } = this;
    let changed = false;
    ground.cars.forEach((car, i) => { if (Math.abs(this.crush.array[i] - car.crush) > 1e-4) { this.crush.array[i] = car.crush; changed = true; } });
    if (changed) this.crush.needsUpdate = true;
    if (view.lava !== null) { this.lava.update(dt, view.lava); this.floor.uniforms.lavaAt.value = view.lava; this.floor.uniforms.beat.value = Math.sin(this.time * 2.1); }
    this.stood(view.things);
    this.offered(view.finds ?? []);
    if (this.set.crane && view.crane) this.hangs(view.crane);
  }

  runs(dt) {
    const { signal, bulbs, bulbPlaces, scratch: { colour } } = this;
    signal.for -= dt;
    const t = this.time;
    bulbPlaces.forEach(([, , , up, k], i) => {
      if (signal.for > 0) colour.setRGB(...signal.colour).multiplyScalar(0.75 + 0.25 * Math.sin(t * 20 + k));
      else { const run = (((up * 1.4 - t * 0.55 + k * 0.09) % 1) + 1) % 1; const b = 0.42 + 1.5 * Math.max(0, 1 - Math.abs(run - 0.5) * 5); colour.setRGB(1.5 * b, 0.78 * b, 0.22 * b); }
      bulbs.setColorAt(i, colour);
    });
    bulbs.instanceColor.needsUpdate = true;
  }

  /** What stands about, rolls or lies. */
  stood(list) {
    const { m, n, q, r, p, s, axis } = this.scratch;
    const count = {};
    for (const one of list) {
      const mesh = this.set.things[one.type];
      const i = (count[one.type] = (count[one.type] ?? -1) + 1);
      const middle = one.what.high / 2;
      if (one.state === 'gone') { mesh.setMatrixAt(i, m.makeScale(0, 0, 0)); continue; }
      if (one.what.holds) {
        // Turned about its foot as it topples.
        q.setFromAxisAngle(axis.set(0, 1, 0), one.turn);
        if (one.lean > 0) q.premultiply(r.setFromAxisAngle(axis.set(one.way[1], 0, -one.way[0]), one.lean));
        m.compose(p.set(one.x, one.y, one.z), q, s.setScalar(1));
      } else m.compose(p.set(one.x, one.y + middle, one.z), q.fromArray(one.q), s.setScalar(1)).multiply(n.makeTranslation(0, -middle, 0));
      mesh.setMatrixAt(i, m);
    }
    for (const [type, mesh] of Object.entries(this.set.things)) { mesh.count = (count[type] ?? -1) + 1; mesh.instanceMatrix.needsUpdate = true; }
  }

  /** What can be picked up, turning in its light. */
  offered(finds) {
    const { m, q, p, s, up, colour } = this.scratch;
    const count = Object.fromEntries(Object.keys(FINDS).map((what) => [what, 0]));
    let lit = 0;
    const { lava } = this.ground;
    for (const find of finds) {
      if (!find.what || (lava !== null && find.y < lava)) continue;
      // Gone and coming back: it grows out of nothing.
      const there = find.gone > 0 ? smooth(0.5, 0, find.gone) : 1;
      if (there <= 0) continue;
      const mesh = this.finds[find.what];
      q.setFromAxisAngle(up, this.time * 1.9 + find.id);
      mesh.setMatrixAt(count[find.what]++, m.compose(p.set(find.x, find.y + 0.0205 + 0.0022 * Math.sin(this.time * 2.6 + find.id), find.z), q, s.setScalar(1.12 * there)));
      const n = this.ground.facing(find.x, find.z);
      q.setFromUnitVectors(up, p.fromArray(n));
      this.halo.setMatrixAt(lit, m.compose(p.set(find.x + n[0] * 0.001, find.y + 0.0012, find.z + n[2] * 0.001), q, s.setScalar(there)));
      this.halo.setColorAt(lit, colour.setRGB(...FIND_TINT[find.what]).multiplyScalar(0.55 * there));
      lit += 1;
    }
    s.setScalar(1);
    for (const [what, mesh] of Object.entries(this.finds)) { mesh.count = count[what]; mesh.instanceMatrix.needsUpdate = true; }
    this.halo.count = lit;
    this.halo.visible = lit > 0;
    this.halo.instanceMatrix.needsUpdate = this.halo.instanceColor.needsUpdate = true;
  }

  /** The crane: its arm over the magnet, the trolley above it, the rope between. */
  hangs({ p: [x, y, z] }) {
    const { arm, trolley, magnet, rope, at } = this.set.crane;
    const turn = Math.atan2(-(z - at[1]), x - at[0]);
    arm.rotation.y = turn;
    const top = CRANE.high - 0.003;
    trolley.position.set(x, top, z);
    trolley.rotation.y = turn;
    magnet.position.set(x, y, z);
    rope.position.set(x, y + 0.027, z);
    rope.scale.y = Math.max(0.001, top - y - 0.031);
  }

  dispose() {
    this.group.traverse((one) => { if (one.isMesh) { one.geometry.dispose(); one.material.dispose(); one.dispose?.(); } });
    this.floor.dispose();
    for (const one of [...Object.values(this.boards), this.picture]) one.dispose();
  }
}
void CROWN;
