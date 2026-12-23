/**
 * Highglass, drawn: towers of glass that mirror the room you are in, with
 * rooms behind their windows, the streets, the flying cars, the neon, rain,
 * cloud between the towers, and the inside of a tower once it is opened. What
 * happens in it is quar-highglass-life.js; where things stand,
 * quar-highglass-plan.js; the shapes, quar-highglass-build.js; the shaders,
 * quar-highglass-paint.js.
 *
 * Everything is in the plan's axes and metres, under `root`, which the page
 * puts down, turns and sizes. `world` holds the dusk that falls over the view.
 */
import { CITY, PAD, seeded, street } from './quar-highglass-plan.js?v=7d02315182';
import {
  WORDS, buildAirship, buildBridges, buildCars, buildFish, buildGround, buildInside, buildLift, buildPads, buildPerson, buildRail, buildRing,
  buildSigns, buildTower, buildTree, streetTrees,
} from './quar-highglass-build.js?v=7d02315182';
import { CITY_GLSL, PAINT, ROOMS, SHEEN, f } from './quar-highglass-paint.js?v=7d02315182';
import { KINDS, PAINTS, darkAt } from './quar-highglass-life.js?v=7d02315182';
import { RoomMap } from './quar-quickgleam-metal.js?v=7d02315182';
import { compiled } from './quar-compile.js?v=7d02315182';
import { Soup, light } from './quar-soup.js?v=7d02315182';

export { RoomMap };

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix3 = (a, b, t) => a.map((v, k) => lerp(v, b[k], t));

/** As far away as the city is looked at from where its real size is not known. */
export const VIEW_DISTANCE = 1.25;
/** What stands in the wet streets' mirror is on this layer as well. */
const MIRRORED = 1;
const MOST_RAIN = 900;
const MOST_INSIDE = 340;
const MOST_PARKED = 60;

// --------------------------------------------------------------------- the light

/** The sun and the sky at an hour from noon (12) to two at night (26). */
export function lightAt(hour) {
  const dark = darkAt(hour);
  const share = clamp((hour - 6) / 13.2);
  const up = hour < 19.2 ? Math.sin(Math.PI * share) : 0;
  const day = smoothstep(0, 0.16, up);
  const around = lerp(1.2, -1.25, share);
  const high = lerp(0.12, 0.98, up ** 0.8);
  const low = 1 - smoothstep(0.1, 0.6, up);
  const isSun = day > 0.001;
  const sun = [Math.sin(around) * Math.cos(high), Math.sin(high), Math.cos(around) * Math.cos(high) * 0.6 + 0.18];
  const way = isSun ? sun : [0.4, 0.75, 0.5];
  const long = Math.hypot(...way);
  const gold = isSun ? low * (1 - dark) : 0;
  return {
    dark,
    way: way.map((v) => v / long),
    colour: isSun ? mix3([1, 0.95, 0.87], [1, 0.5, 0.26], low * 0.9) : [0.5, 0.52, 1],
    power: isSun ? 2.9 * day : 0.42 * smoothstep(0.55, 1, dark),
    skyUp: mix3(mix3([0.16, 0.36, 0.74], [0.3, 0.26, 0.6], gold), [0.018, 0.012, 0.06], dark),
    skyLow: mix3(mix3([0.7, 0.82, 0.95], [1.05, 0.5, 0.36], gold), [0.12, 0.055, 0.2], dark),
    above: mix3(mix3([0.74, 0.84, 1], [0.9, 0.66, 0.74], gold), [0.26, 0.22, 0.5], dark),
    below: mix3([0.5, 0.47, 0.44], [0.16, 0.09, 0.2], dark),
    round: lerp(lerp(1.25, 1.0, gold), 1.15, dark),
    fog: mix3(mix3([0.82, 0.86, 0.92], [1.0, 0.66, 0.52], gold), [0.13, 0.075, 0.2], dark),
  };
}

/** How many of its windows are lit, by what goes on inside. */
const litAt = (hour) => {
  const evening = smoothstep(17, 19.6, hour);
  const late = smoothstep(21.5, 25.5, hour);
  return [0.4 + 0.24 * evening - 0.4 * late, 0.12 + 0.56 * evening - 0.36 * late, 0.2 + 0.5 * evening - 0.3 * late, 1, 1, 0.94 - 0.2 * late, 0.8, 0.95 - 0.5 * late];
};

// ------------------------------------------------------------------- what moves

const MOTION = {
  car: /* glsl */ `
    if (extra.y > 6.5 && extra.y < 7.5) transformed = mix(vec3(0.0, 0.0012, 0.0), transformed, aState.z);
    vState = aState;
  `,
  person: /* glsl */ `
    float limb = extra.x;
    float beat = sin(aState.x) * aState.w;
    if (limb > 0.5 && limb < 2.5) { transformed.z += (0.0025 - transformed.y) * beat * 0.62 * (limb < 1.5 ? 1.0 : -1.0); transformed.yz = mix(transformed.yz, vec2(max(transformed.y, 0.0014), transformed.y < 0.0014 ? 0.0014 : 0.0014 - transformed.y * 0.2 + 0.0006), step(0.5, aState.z)); }
    else if (limb > 2.5 && limb < 3.5) transformed.z += (0.0041 - transformed.y) * beat * -0.5;
    else if (limb > 3.5) {
      // The arm that waves goes up beside the head and to and fro.
      float down = 0.0041 - transformed.y;
      float swing = sin(uTime * 9.0 + aState.x) * 0.45;
      vec3 up1 = vec3(transformed.x + down * (0.35 + swing), 0.0041 + down * 0.95, transformed.z);
      transformed = mix(transformed + vec3(0.0, 0.0, down * beat * 0.5), up1, step(1.5, aState.y));
    }
    if (aState.z > 0.5) transformed.y -= 0.0008;
    vState = vec3(aState.x, step(0.5, aState.y) * uDark, 0.0);
  `,
  tree: 'transformed.xz += sin(uTime * 1.2 + instanceMatrix[3].x * 90.0 + position.y * 3.0) * 0.012 * position.y;',
};

const VERTEX_HEAD = /* glsl */ `
  uniform mat4 uToCity;
  uniform mat4 uMirrorMatrix;
  attribute vec4 extra;
  varying vec3 vCity;
  varying vec3 vFace;
  varying vec4 vExtra;
  varying vec2 vMetres;
  varying vec3 vFrame;
  varying vec3 vState;
  varying vec4 vMirror;
`;
/** What opens before the car you fly. */
const OPENS = new Set(['glass', 'stone', 'signs', 'tree', 'inside']);

export class GlassCity {
  /** `plan` a Plan, `city` the life in it, `map` a RoomMap of the room it stands in. `detail` 'full' or 'lite'. */
  constructor(THREE, { plan, city, map = new RoomMap(), detail = 'full' }) {
    Object.assign(this, { THREE, plan, city, map, detail });
    this.root = new THREE.Group();
    this.root.name = 'highglass';
    this.world = new THREE.Group();
    this.world.name = 'highglass-dusk';
    this.time = 0;
    this.materials = {};
    this.cells = signPicture();
    this.uniforms = this.makeUniforms();
    this.build();
    this.makeCars();
    this.makePeople();
    this.makeInside();
    this.makeGlows();
    this.makeSigns();
    this.makeRain();
    this.makeLights();
    this.makeDusk();
    this.makeShade();
    this.setDetail(detail);
    this.update(0, {});
  }

  makeUniforms() {
    const { THREE, map, cells } = this;
    const room = new THREE.DataTexture(map.data, map.width, map.height, THREE.RGBAFormat, THREE.UnsignedByteType);
    room.wrapS = THREE.RepeatWrapping;
    room.minFilter = THREE.LinearFilter;
    room.magFilter = THREE.LinearFilter;
    room.needsUpdate = true;
    this.roomSeen = map.changed;
    const signs = new THREE.CanvasTexture(cells);
    signs.anisotropy = 4;
    this.mirrors = [0, 1].map(() => {
      const target = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, samples: 0 });
      target.texture.generateMipmaps = false;
      return { target, matrix: new THREE.Matrix4(), camera: new THREE.PerspectiveCamera() };
    });
    const v3 = () => ({ value: new THREE.Vector3() });
    return {
      uTime: { value: 0 }, uDark: { value: 0 }, uRain: { value: 0 }, uWet: { value: 0 }, uFog: { value: 0 }, uMirroring: { value: 0 }, uDetail: { value: 1 },
      uEye: { value: new THREE.Vector3(0, 1, 1) }, uSeek: { value: new THREE.Vector4(0, 0, 0, 0) }, uOpened: { value: new THREE.Vector4(-9, 0, 0, 0) }, uShow: { value: new THREE.Vector4(0, 0, 0, 0) }, uShowTop: { value: 0 },
      uSunWay: v3(), uSunLight: v3(), uSkyUp: v3(), uSkyLow: v3(), uFogColour: v3(), uToRoom: { value: new THREE.Matrix3() }, uRoomShare: { value: 0.62 },
      uLit: { value: litAt(17) }, uRoom: { value: room }, uNoise: { value: noiseMap(THREE) }, uSigns: { value: signs }, uToCity: { value: new THREE.Matrix4() },
      uMirrored: { value: 0 }, uMirror: { value: this.mirrors[0].target.texture }, uMirrorMatrix: { value: this.mirrors[0].matrix },
    };
  }

  /** A paint: Three.js's own Lambert material, lit and shadowed as it does, with the city's colours worked out in it. */
  paint(name, { motion = null, side = null, instanced = false } = {}) {
    const key = `${name}${motion ?? ''}${instanced ? 'i' : ''}${side ?? ''}`;
    if (this.materials[key]) return this.materials[key];
    const { THREE, uniforms } = this;
    const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: side ?? THREE.FrontSide });
    material.name = `highglass-${key}`;
    const states = motion === 'car' ? 'attribute vec3 aState;' : motion === 'person' ? 'attribute vec4 aState;' : '';
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      if (OPENS.has(name)) shader.fragmentShader = `#define QUAR_OPENS\n${shader.fragmentShader}`;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n uniform float uTime; uniform float uDark;\n${VERTEX_HEAD}${states}`)
        .replace('#include <begin_vertex>', `vec3 transformed = vec3(position);\n vState = vec3(0.0);\n${motion ? MOTION[motion] : ''}`)
        // The paint, or the coat, belongs only to the parts that take it.
        .replace('#include <color_vertex>', states ? '#include <color_vertex>\n if (abs(extra.y - 1.0) > 0.5) vColor.rgb = color.rgb;' : '#include <color_vertex>')
        .replace('#include <project_vertex>', `#include <project_vertex>
          vec4 quarAt = vec4(transformed, 1.0);
          vec3 quarFace = objectNormal;
          #ifdef USE_INSTANCING
            quarAt = instanceMatrix * quarAt;
            quarFace = mat3(instanceMatrix) * quarFace;
          #endif
          mat4 quarTo = uToCity * modelMatrix;
          vCity = (quarTo * quarAt).xyz;
          vFace = normalize(mat3(quarTo) * quarFace);
          vExtra = extra;
          vMetres = uv;
          vMirror = uMirrorMatrix * modelMatrix * quarAt;
          vec3 packed1 = vec3(floor(extra.w / 65536.0), floor(mod(extra.w, 65536.0) / 256.0), mod(extra.w, 256.0)) / 255.0;
          vFrame = packed1 * packed1;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${CITY_GLSL}\nvarying vec3 vCity;\nvarying vec3 vFace;\nvarying vec4 vExtra;\nvarying vec2 vMetres;\nvarying vec3 vFrame;\nvarying vec3 vState;\nvarying vec4 vMirror;\nuniform sampler2D uMirror;\nuniform float uMirrored;\n${name === 'glass' ? ROOMS : ''}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          if (uMirroring > 0.5 && vCity.y < ${f(CITY.ground + 0.0004)}) discard;
          #ifdef QUAR_OPENS
          {
            float left1 = inTheWay(vCity);
            if (abs(vExtra.x - uOpened.x) > 0.5) left1 = min(left1, beforeShown(vCity));
            vec2 dots = mod(floor(gl_FragCoord.xy), 4.0);
            float grain1 = fract((dots.x * 5.0 + dots.y * 7.0 + 0.5) / 16.0);
            if (left1 < 0.999 && grain1 > left1 * left1) discard;
          }
          #endif
          vec3 glow = vec3(0.0);
          float open = 1.0;
          { ${PAINT[name]} }`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += glow;')
        .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= open;')
        .replace('#include <opaque_fragment>', 'if (uMirroring < 0.5) outgoingLight = mix(outgoingLight, uFogColour, fogTo(vCity));\n#include <opaque_fragment>');
    };
    material.customProgramCacheKey = () => key;
    this.materials[key] = material;
    return material;
  }

  geometry(piece) {
    const { THREE } = this;
    const g = new THREE.BufferGeometry();
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['color', 3], ['extra', 4]]) g.setAttribute(name, new THREE.Float32BufferAttribute(piece[name], size));
    g.setIndex(piece.index);
    return g;
  }

  /** A soup's meshes under a parent. */
  meshes(soup, material, parent, { cast = true, receive = true, mirrored = true, name = '' } = {}) {
    const { THREE } = this;
    return soup.done().map((piece) => {
      const mesh = new THREE.Mesh(this.geometry(piece), material);
      mesh.name = name;
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
      if (mirrored) mesh.layers.enable(MIRRORED);
      parent.add(mesh);
      return mesh;
    });
  }

  instances(soup, material, count, name, { parent = this.root, state = 0, mirrored = true, cast = true } = {}) {
    const { THREE } = this;
    const mesh = new THREE.InstancedMesh(this.geometry(soup.done()[0]), material, count);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    if (mirrored) mesh.layers.enable(MIRRORED);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (state) {
      const step = new THREE.InstancedBufferAttribute(new Float32Array(count * state), state);
      step.setUsage(THREE.DynamicDrawUsage);
      mesh.geometry.setAttribute('aState', step);
      mesh.userData.state = step;
      mesh.setColorAt(0, new THREE.Color(1, 1, 1));
      mesh.instanceColor.array.fill(1);
    }
    parent.add(mesh);
    return mesh;
  }

  // -------------------------------------------------------------- what stands

  build() {
    const { THREE, plan, root } = this;
    const S = Object.fromEntries(['glass', 'stone', 'pads', 'ground', 'plate', 'signs'].map((name) => [name, new Soup()]));
    this.towers = [];
    this.beacons = [];
    const trees = streetTrees(plan);
    const glass = this.paint('glass');
    const stone = this.paint('stone', { side: THREE.DoubleSide });
    const add = (tower, made) => {
      const meshes = this.meshes(made.glass, glass, root, { name: `glass-${tower.id}` });
      this.meshes(made.stone, stone, root, { name: `stone-${tower.id}` });
      trees.push(...made.trees);
      this.beacons.push(...made.lamps);
      this.towers.push({ tower, meshes });
    };
    for (const tower of plan.towers) add(tower, buildTower(plan, tower));
    add(plan.ring, buildRing(plan));
    buildBridges(plan, S);
    buildPads(plan, S);
    buildGround(S);
    buildRail(plan, S);
    this.signGlows = buildSigns(plan, S);
    this.meshes(S.glass, glass, root, { name: 'bridges' });
    this.meshes(S.stone, stone, root, { name: 'stone' });
    this.meshes(S.pads, this.paint('pads'), root, { name: 'pads' });
    this.meshes(S.plate, this.paint('plate', { side: THREE.DoubleSide }), root, { name: 'plate', mirrored: false, cast: false });
    this.meshes(S.signs, this.paint('signs'), root, { name: 'signs', cast: false });
    this.ground = this.meshes(S.ground, this.paint('ground'), root, { name: 'ground', mirrored: false, cast: false });
    // Each eye of a headset has a mirror of its own.
    for (const mesh of this.ground) mesh.onBeforeRender = (renderer, scene, camera) => {
      const eyes = renderer.xr.isPresenting ? renderer.xr.getCamera().cameras : [];
      const { target, matrix } = this.mirrors[Math.max(0, eyes.indexOf(camera))] ?? this.mirrors[0];
      this.uniforms.uMirror.value = target.texture;
      this.uniforms.uMirrorMatrix.value = matrix;
      mesh.material.uniformsNeedUpdate = true;
    };
    this.trees = this.instances(buildTree(), this.paint('tree', { motion: 'tree', instanced: true }), trees.length, 'trees', { mirrored: false });
    const m = new THREE.Matrix4();
    const colour = new THREE.Color();
    const rand = seeded(4);
    trees.forEach(({ at, size }, k) => { m.makeRotationY(rand() * 6.28).scale(new THREE.Vector3(size, size, size)).setPosition(...at); this.trees.setMatrixAt(k, m); const g = rand(); this.trees.setColorAt(k, g > 0.9 ? colour.setRGB(0.62, 0.3, 0.4) : colour.setRGB(0.1 + 0.12 * g, 0.24 + 0.12 * rand(), 0.07)); });
  }

  // ------------------------------------------------------------------- the cars

  makeCars() {
    const { THREE, city, root } = this;
    const material = this.paint('car', { motion: 'car', side: THREE.DoubleSide, instanced: true });
    const shapes = buildCars();
    this.fleet = {};
    this.parked = {};
    for (const kind of Object.keys(KINDS)) {
      const count = city.cars.filter((car) => car.kind === kind).length;
      const soup = shapes[kind];
      const mesh = this.instances(soup, material, Math.max(1, count), `cars-${kind}`, { state: 3, cast: false, mirrored: false });
      this.fleet[kind] = { mesh, cars: city.cars.filter((car) => car.kind === kind) };
      this.fleet[kind].cars.forEach((car, k) => mesh.setColorAt(k, this.paintOf(car.paint)));
    }
    // The same shapes, for a car park once it is opened.
    for (const kind of ['cab', 'dart', 'pod', 'van']) {
      const { mesh } = this.fleet[kind];
      const geometry = new THREE.BufferGeometry();
      for (const name of ['position', 'normal', 'uv', 'color', 'extra']) geometry.setAttribute(name, mesh.geometry.attributes[name]);
      geometry.setIndex(mesh.geometry.index);
      geometry.setAttribute('aState', new THREE.InstancedBufferAttribute(new Float32Array(MOST_PARKED * 3).fill(0), 3));
      const parked = new THREE.InstancedMesh(geometry, material, MOST_PARKED);
      parked.name = `parked-${kind}`;
      parked.frustumCulled = false;
      parked.count = 0;
      parked.setColorAt(0, new THREE.Color(1, 1, 1));
      root.add(parked);
      this.parked[kind] = parked;
    }
    this.couriers = this.instances(shapes.courier, material, city.couriers.length, 'couriers', { state: 3, cast: false, mirrored: false });
    this.train = this.instances(shapes.carriage, material, 5, 'monorail', { state: 3, cast: false });
    this.airship = this.instances(buildAirship(), material, 1, 'airship', { state: 3, cast: false });
  }

  paintOf(k) { const c = light(PAINTS[k % PAINTS.length]); return new this.THREE.Color().setRGB(...c); }

  makePeople() {
    const { THREE } = this;
    const material = this.paint('person', { motion: 'person', side: THREE.DoubleSide, instanced: true });
    this.personMaterial = material;
    this.people = this.instances(buildPerson(), material, 110, 'people', { state: 4, cast: false, mirrored: false });
    const rand = seeded(23);
    const coats = [0x35507a, 0xc23b4a, 0xe0b04a, 0x2f8f6c, 0x6a4bc0, 0xd8d2c4, 0xe07a3a, 0x3b4152, 0xd05a90, 0x5fa6d0].map((hex) => new THREE.Color().setRGB(...light(hex)));
    this.coats = coats;
    this.walkers = [];
    for (let k = 0; k < 90; k += 1) {
      const [i, j] = [Math.floor(rand() * 6), Math.floor(rand() * 5)];
      this.walkers.push({ u: i - 2.5, v: j - 2, at: rand() * 4, pace: (0.055 + 0.04 * rand()) * (rand() < 0.5 ? 1 : -1), out: 0.325 + 0.028 * rand(), seed: rand() * 9 });
      this.people.setColorAt(k, coats[Math.floor(rand() * coats.length)]);
    }
  }

  // ------------------------------------------------------------ inside a tower

  makeInside() {
    const { THREE, root, uniforms } = this;
    this.inside = { group: new THREE.Group(), for: null, meshes: [], lifts: [], fish: [] };
    const { group } = this.inside;
    group.visible = false;
    group.name = 'inside';
    root.add(group);
    const paint = this.paint('inside', { side: THREE.DoubleSide });
    const moving = this.paint('inside', { side: THREE.DoubleSide, instanced: true });
    this.inside.paint = paint;
    this.inside.people = this.instances(buildPerson(), this.personMaterial, MOST_INSIDE, 'inside-people', { parent: group, state: 4, mirrored: false, cast: false });
    this.inside.cabs = this.instances(buildLift(), moving, 4, 'inside-lifts', { parent: group, mirrored: false, cast: false });
    this.inside.shoal = this.instances(buildFish(), moving, 64, 'inside-fish', { parent: group, mirrored: false, cast: false });
    const tones = [0xff8a3a, 0xffd25a, 0xf4f6ff, 0xff5f8f, 0x7af0d8].map((hex) => new THREE.Color().setRGB(...light(hex)));
    for (let k = 0; k < 64; k += 1) this.inside.shoal.setColorAt(k, tones[k % tones.length]);
    for (let k = 0; k < 4; k += 1) this.inside.cabs.setColorAt(k, new THREE.Color(1, 1, 1));
    this.sheen = new THREE.ShaderMaterial({ uniforms, vertexShader: SHEEN.vertex, fragmentShader: SHEEN.fragment, transparent: true, depthWrite: false, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    this.sheens = [0, 1].map((k) => { const mesh = new THREE.Mesh(this.towers[0].meshes[0].geometry, this.sheen); mesh.name = 'sheen'; mesh.renderOrder = 5; mesh.visible = k === 0; mesh.frustumCulled = false; group.add(mesh); return mesh; });
  }

  /** The inside of a tower made, once its glass is to clear. */
  furnish(tower) {
    const { THREE, inside, plan } = this;
    if (inside.for === tower.id) return;
    inside.for = tower.id;
    for (const mesh of inside.meshes) { mesh.geometry.dispose(); mesh.removeFromParent(); }
    const made = buildInside(plan, tower);
    inside.meshes = this.meshes(made.soup, inside.paint, inside.group, { cast: false, receive: false, mirrored: false, name: 'inside-rooms' });
    inside.lifts = made.lifts;
    inside.fish = made.fish;
    inside.tower = tower;
    const { geometry } = this.towers.find((one) => one.tower === tower).meshes[0];
    const { meshes } = this.towers.find((one) => one.tower === tower);
    this.sheens.forEach((mesh, k) => { mesh.visible = Boolean(meshes[k]); mesh.geometry = meshes[k]?.geometry ?? geometry; });
    const m = new THREE.Matrix4();
    const rand = seeded(tower.index + 40);
    const { people } = inside;
    people.count = Math.min(MOST_INSIDE, made.people.length);
    made.people.slice(0, MOST_INSIDE).forEach(({ at, way, sit }, k) => {
      m.makeRotationY(way + (tower.id === 'ring' ? 0 : tower.turn)).scale(new THREE.Vector3(0.86, 0.86, 0.86)).setPosition(...at);
      people.setMatrixAt(k, m);
      people.setColorAt(k, this.coats[Math.floor(rand() * this.coats.length)]);
      people.userData.state.setXYZW(k, rand() * 9, 1, sit, 0);
    });
    people.instanceMatrix.needsUpdate = true;
    people.instanceColor.needsUpdate = true;
    people.userData.state.needsUpdate = true;
    for (const [kind, mesh] of Object.entries(this.parked)) {
      const cars = made.cars.filter((car) => car.kind === kind).slice(0, MOST_PARKED);
      cars.forEach(({ at, way, paint }, k) => { m.makeRotationY(way).scale(new THREE.Vector3(0.8, 0.8, 0.8)).setPosition(...at); mesh.setMatrixAt(k, m); mesh.setColorAt(k, this.paintOf(paint)); });
      mesh.userData.count = cars.length;
      mesh.count = cars.length;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    }
    inside.cabs.count = Math.min(4, inside.lifts.length);
    inside.shoal.count = Math.min(64, inside.fish.length);
    inside.shoal.visible = inside.fish.length > 0;
    inside.cabs.visible = inside.lifts.length > 0;
  }

  placeInside(m) {
    const { inside, city } = this;
    const open = city.opened;
    if (open && inside.for !== open.id) this.furnish(open.tower);
    inside.group.visible = Boolean(open);
    const { uOpened } = this.uniforms;
    const parkedShown = Boolean(open) && inside.tower?.use === 'cars';
    if (!open) { uOpened.value.set(-9, 0, 0, 0); this.uniforms.uShow.value.w = 0; for (const mesh of Object.values(this.parked)) mesh.visible = false; return; }
    const { tower } = open;
    const low = tower.id === 'ring' ? tower.y - tower.r - tower.thick - 0.001 : CITY.ground;
    const high = tower.id === 'ring' ? tower.y + tower.r + tower.thick + 0.001 : tower.top;
    const share = open.share * open.share * (3 - 2 * open.share);
    const sweep = lerp(low - 0.002, high + 0.012, share);
    uOpened.value.set(tower.index, sweep, open.share, 0);
    this.uniforms.uShow.value.set(tower.x, tower.z, tower.most ?? tower.r + tower.thick, smoothstep(0, 0.4, open.share));
    this.uniforms.uShowTop.value = high;
    for (const mesh of Object.values(this.parked)) mesh.visible = parkedShown && mesh.count > 0 && share > 0.5;
    inside.people.visible = inside.people.count > 0;
    // People appear as the glass above them clears.
    inside.lifts.forEach((lift, k) => {
      const trip = (this.time * lift.pace + lift.off) % 2;
      const there = smoothstep(0.08, 0.92, trip < 1 ? trip : 2 - trip);
      const y = lift.at[1] + there * lift.tall;
      const s = y < sweep ? 1 : 0.0001;
      m.a.makeScale(s, s, s).setPosition(lift.at[0], y, lift.at[2]);
      inside.cabs.setMatrixAt(k, m.a);
    });
    inside.cabs.instanceMatrix.needsUpdate = true;
    inside.fish.forEach((fish, k) => {
      const a = fish.at + this.time * fish.speed;
      const y = fish.y + 0.004 * Math.sin(this.time * 0.5 + k);
      m.e.set(0, a + (fish.speed > 0 ? Math.PI / 2 : -Math.PI / 2), 0);
      m.a.compose(m.p.set(tower.x + Math.sin(a) * fish.r, y, tower.z + Math.cos(a) * fish.r), m.q.setFromEuler(m.e), m.s.setScalar(y < sweep ? fish.size : 0.0001));
      inside.shoal.setMatrixAt(k, m.a);
    });
    inside.shoal.instanceMatrix.needsUpdate = true;
  }

  // -------------------------------------------------------------------- lights

  /** Every lamp's glow in the air: the cars', the signs', the red ones on the masts. Light is added: it never darkens the camera's picture. */
  makeGlows() {
    const { THREE, root, uniforms, city } = this;
    const still = this.signGlows.length + this.beacons.length;
    const count = still + city.cars.length * 2 + city.couriers.length + 3;
    const quad = new THREE.InstancedBufferGeometry();
    quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    quad.setIndex([0, 1, 2, 0, 2, 3]);
    this.glowAt = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
    this.glowTone = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
    this.glowAt.setUsage(THREE.DynamicDrawUsage);
    // Their colour and how much higher than wide; the core's sharpness is the sign of it.
    this.signGlows.forEach(({ at, wide, high, tone }, k) => { this.glowAt.setXYZW(k, ...at, wide * 1.25); this.glowTone.setXYZW(k, ...tone.map((v) => v * 0.16), high / wide); });
    this.beacons.forEach((at, k) => { const i = this.signGlows.length + k; this.glowAt.setXYZW(i, ...at, 0.011); this.glowTone.setXYZW(i, 1, 0.08, 0.06, -2 - (k % 3)); });
    this.carGlow = still;
    for (let k = 0; k < city.cars.length; k += 1) { this.glowTone.setXYZW(still + k * 2, 1, 0.93, 0.8, -1); this.glowTone.setXYZW(still + k * 2 + 1, 1, 0.09, 0.06, -1); }
    for (let k = still + city.cars.length * 2; k < count; k += 1) this.glowTone.setXYZW(k, 0.75, 0.6, 1, -1);
    quad.setAttribute('aAt', this.glowAt);
    quad.setAttribute('aTone', this.glowTone);
    quad.instanceCount = count;
    const material = new THREE.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: /* glsl */ `
        attribute vec4 aAt; attribute vec4 aTone; uniform float uDark; uniform float uTime; uniform float uFog; varying vec2 vAt; varying vec3 vTone; varying float vSharp; varying vec3 vCity;
        void main() {
          vAt = position.xy;
          float power = smoothstep(0.02, 0.9, uDark);
          vSharp = aTone.w < 0.0 ? 1.0 : 0.0;
          if (aTone.w < -1.5) power = (0.12 + uDark) * smoothstep(0.75, 1.0, sin(uTime * 2.2 + aTone.w * 1.9));
          vTone = aTone.rgb * power * (vSharp > 0.5 ? 1.0 : 1.0 + 1.6 * uFog);
          vCity = aAt.xyz;
          vec4 eye = modelViewMatrix * vec4(aAt.xyz, 1.0);
          float big = length(modelViewMatrix[0].xyz);
          float tall = vSharp > 0.5 ? 1.0 : aTone.w;
          eye.xy += position.xy * vec2(1.0, tall) * aAt.w * big * step(0.004, power) * (1.0 + 0.7 * uFog);
          eye.z += (vSharp > 0.5 ? 0.0022 : 0.006) * big;
          gl_Position = projectionMatrix * eye;
        }`,
      fragmentShader: /* glsl */ `
        ${CITY_GLSL}
        varying vec2 vAt; varying vec3 vTone; varying float vSharp; varying vec3 vCity;
        void main() {
          float d = dot(vAt, vAt);
          if (d > 1.0) discard;
          float edge = (1.0 - d) * (1.0 - d);
          float c = vSharp > 0.5 ? edge * 0.09 + exp(-d * 36.0) * 0.85 : edge * edge;
          gl_FragColor = vec4(vTone * c * (1.0 - 0.72 * fogTo(vCity)), 0.0);
        }`,
    });
    this.glows = new THREE.Mesh(quad, material);
    this.glows.name = 'glows';
    this.glows.frustumCulled = false;
    this.glows.renderOrder = 6;
    this.glows.layers.enable(MIRRORED);
    root.add(this.glows);
  }

  // ------------------------------------------------- signs for whoever flies

  makeSigns() {
    const { THREE, root } = this;
    const violet = new THREE.Color(0xcdb2f5);
    const plain = (opacity, through) => new THREE.MeshBasicMaterial({ color: violet, transparent: true, opacity, depthWrite: false, depthTest: !through, side: THREE.DoubleSide });
    const make = (geometry, name, opacity = 0.95, through = false) => { const mesh = new THREE.Mesh(geometry, plain(opacity, through)); mesh.name = name; mesh.renderOrder = through ? 7 : 8; mesh.visible = false; mesh.frustumCulled = false; root.add(mesh); return mesh; };
    const ring = new THREE.RingGeometry(0.9, 1, 48);
    ring.rotateX(-Math.PI / 2);
    // The car you fly: a ring round it, a line down to what is under it, and a spot there.
    this.mine = make(ring, 'taxi-ring', 0.8, true);
    const line = new THREE.CylinderGeometry(0.00035, 0.00035, 1, 5, 1, true);
    line.translate(0, -0.5, 0);
    this.plumb = make(line, 'taxi-plumb', 0.55, true);
    const spot = new THREE.CircleGeometry(1, 28);
    spot.rotateX(-Math.PI / 2);
    this.spot = make(spot, 'taxi-spot', 0.5, true);
    // The way: darts in the air, faint where a tower hides them.
    const dart = new THREE.BufferGeometry();
    dart.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 1, -0.55, 0, -0.55, 0, 0.3, -0.25, 0, 0, 1, 0, 0.3, -0.25, 0.55, 0, -0.55, 0, 0, 1, 0, -0.3, -0.25, -0.55, 0, -0.55, 0, 0, 1, 0.55, 0, -0.55, 0, -0.3, -0.25], 3));
    const way = (opacity, through) => { const mesh = new THREE.InstancedMesh(dart, plain(opacity, through), 70); mesh.name = through ? 'way-through' : 'way'; mesh.frustumCulled = false; mesh.renderOrder = through ? 7 : 8; mesh.visible = false; root.add(mesh); return mesh; };
    this.ways = [way(0.9, false), way(0.22, true)];
    this.ways[1].instanceMatrix = this.ways[0].instanceMatrix;
    // Who waits, and where to: a pin over the pad.
    const pin = new THREE.LatheGeometry([[0, 0], [0.18, 0.42], [0.46, 0.86], [0.5, 1.12], [0.36, 1.42], [0, 1.52]].map(([x, y]) => new THREE.Vector2(x, y)), 18);
    this.pin = make(pin, 'pin', 0.95, false);
    this.pinThrough = make(pin, 'pin-through', 0.3, true);
    this.pinRing = make(ring.clone(), 'pin-ring', 0.95, true);
    this.waits = [0, 1, 2].map((k) => make(pin, `waits-${k}`, 0.6, false));
  }

  makeRain() {
    const { THREE, root, uniforms } = this;
    const quad = new THREE.InstancedBufferGeometry();
    quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    quad.setIndex([0, 1, 2, 0, 2, 3]);
    const rand = seeded(7);
    quad.setAttribute('aDrop', new THREE.InstancedBufferAttribute(Float32Array.from({ length: MOST_RAIN * 4 }, () => rand()), 4));
    quad.instanceCount = MOST_RAIN;
    this.drops = new THREE.Mesh(quad, new THREE.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */ `
        attribute vec4 aDrop; uniform float uTime; uniform float uRain; uniform vec3 uEye; varying float vA;
        void main() {
          float fall = fract(aDrop.y - uTime * (0.95 + 0.35 * aDrop.w));
          vec3 at = vec3((aDrop.x - 0.5) * ${f(2 * CITY.x + 0.02)}, ${f(CITY.ground)} + fall * 0.82, (aDrop.z - 0.5) * ${f(2 * CITY.z + 0.02)});
          at.x += fall * 0.03;
          vec3 to = uEye - at;
          vec3 side = normalize(vec3(to.z, 0.0, -to.x));
          at += side * position.x * 0.00028 + vec3(0.0007, 0.021, 0.0) * position.y;
          vA = (aDrop.w * 0.35 + 0.3) * step(aDrop.x * 0.999 + 0.0005, 2.0) * step(fract(aDrop.w * 7.3), uRain) * (0.25 + 0.75 * position.y);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(at, 1.0);
        }`,
      fragmentShader: 'uniform float uDark; varying float vA; void main() { float a = vA * mix(0.5, 0.3, uDark); gl_FragColor = vec4(mix(vec3(0.82, 0.88, 0.96), vec3(0.62, 0.56, 0.9), uDark) * a, a * 0.8); }',
    }));
    this.drops.name = 'rain';
    this.drops.frustumCulled = false;
    this.drops.renderOrder = 7;
    root.add(this.drops);
  }

  makeLights() {
    const { THREE, root } = this;
    this.sky = new THREE.HemisphereLight(0xffffff, 0x888888, 1);
    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.radius = 1.8;
    this.sky.layers.enable(MIRRORED);
    this.sun.layers.enable(MIRRORED);
    this.sun.target.position.set(0, 0.2, 0);
    root.add(this.sky, this.sun, this.sun.target);
  }

  /** The shadows are drawn again only once the sun, the city or a tower's glass has moved: what flies casts none. */
  shade(renderer) {
    const { root, city } = this;
    renderer.shadowMap.autoUpdate = false;
    const e = root.matrixWorld.elements;
    const now = [Math.round(city.hour * 40), Math.round(e[12] * 900), Math.round(e[13] * 900), Math.round(e[14] * 900), Math.round(e[0] * 500), Math.round(e[2] * 500), Math.round((city.opened?.share ?? 0) * 12), city.opened?.id ?? '', this.detail, root.visible].join();
    if (now === this.shaded) return;
    this.shaded = now;
    renderer.shadowMap.needsUpdate = true;
  }

  /** The shadows' box, as large as the city now is. */
  fitShadow() {
    const { sun, root } = this;
    const s = root.getWorldScale(this.scaleNow ??= new this.THREE.Vector3()).x;
    if (this.shadowFor === s) return;
    this.shadowFor = s;
    const c = sun.shadow.camera;
    const r = 0.72 * s;
    Object.assign(c, { left: -r, right: r, top: r, bottom: -r, near: 0.1 * s, far: 2.8 * s });
    c.updateProjectionMatrix();
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = 0.0016 * s;
  }

  /**
   * The dusk over the view, and the cloud where nothing of the city stands
   * behind it. Both are drawn among the solid things and first, so that the
   * city is drawn over them (a transparent one would be drawn after it).
   */
  makeDusk() {
    const { THREE, uniforms, root } = this;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const over = { transparent: false, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
    this.dusk = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms, ...over,
      vertexShader: 'varying vec2 vAt; void main() { vAt = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform float uDark; varying vec2 vAt; void main() { float edge = smoothstep(0.35, 1.5, length(vAt)); float a = uDark * (0.62 + 0.24 * edge); gl_FragColor = vec4(vec3(0.02, 0.012, 0.05) * a, a); }',
    }));
    this.dusk.frustumCulled = false;
    this.dusk.renderOrder = -1000;
    this.world.add(this.dusk);
    const box = new THREE.BoxGeometry(1.12, 0.3, 0.96);
    box.translate(0, 0.15, 0);
    this.cloud = new THREE.Mesh(box, new THREE.ShaderMaterial({
      uniforms, ...over, side: THREE.BackSide,
      vertexShader: 'varying vec3 vCity; void main() { vCity = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        ${CITY_GLSL}
        varying vec3 vCity;
        void main() {
          float a = fogTo(vCity);
          gl_FragColor = vec4(uFogColour, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor = vec4(gl_FragColor.rgb * a, a);
        }`,
    }));
    this.cloud.name = 'cloud';
    this.cloud.frustumCulled = false;
    this.cloud.renderOrder = -900;
    root.add(this.cloud);
  }

  /** The soft shade the plate leaves on what it stands on, and at night its light. */
  makeShade() {
    const { THREE, root, uniforms } = this;
    const more = 0.16;
    const plane = new THREE.PlaneGeometry(2 * (CITY.x + more), 2 * (CITY.z + more));
    plane.rotateX(-Math.PI / 2);
    this.under = new THREE.Mesh(plane, new THREE.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: 'varying vec2 vAt; void main() { vAt = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uDark; varying vec2 vAt; void main() { vec2 d = abs(vAt) - vec2(${f(CITY.x - 0.006)}, ${f(CITY.z - 0.006)}); float off = length(max(d, 0.0)); float end = smoothstep(${f(more)}, ${f(more * 0.55)}, off); float a = (exp(-off * 34.0) * 0.5 + exp(-off * 95.0) * 0.32) * end; gl_FragColor = vec4(vec3(0.42, 0.27, 0.8) * exp(-off * 17.0) * 0.34 * uDark * end, a * mix(1.0, 0.55, uDark)); }`,
    }));
    this.under.name = 'shade';
    this.under.position.y = 0.0006;
    this.under.renderOrder = -2;
    root.add(this.under);
  }

  // -------------------------------------------------------------------- a frame

  setDetail(detail) {
    this.detail = detail;
    const full = detail === 'full';
    this.uniforms.uDetail.value = full ? 1 : 0;
    const size = full ? 2048 : 1024;
    if (this.sun && this.sun.shadow.mapSize.x !== size) { this.sun.shadow.mapSize.set(size, size); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
    if (this.drops) this.drops.geometry.instanceCount = full ? MOST_RAIN : 350;
  }

  toWorld(at) { this.root.updateWorldMatrix(true, false); return new this.THREE.Vector3(...at).applyMatrix4(this.root.matrixWorld); }

  /** A line of sight in the city's axes: `[origin, direction]`. */
  lineInCity(origin, direction) {
    const { THREE, root } = this;
    root.updateWorldMatrix(true, false);
    const inverse = new THREE.Matrix4().copy(root.matrixWorld).invert();
    return [new THREE.Vector3(...origin).applyMatrix4(inverse).toArray(), new THREE.Vector3(...direction).transformDirection(inverse).toArray()];
  }

  /** Everything as it is now. With a `renderer`, `scene` and `camera`, the wet streets' mirror is drawn as well. */
  update(dt, { camera = null, renderer = null, scene = null } = {}) {
    const { THREE, city, root, uniforms: u, map } = this;
    this.time += dt;
    const m = this.m ??= { a: new THREE.Matrix4(), q: new THREE.Quaternion(), e: new THREE.Euler(0, 0, 0, 'YXZ'), p: new THREE.Vector3(), s: new THREE.Vector3(1, 1, 1), up: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1), d: new THREE.Vector3() };
    root.updateWorldMatrix(true, false);
    u.uToCity.value.copy(root.matrixWorld).invert();
    u.uToRoom.value.setFromMatrix4(root.matrixWorld);
    u.uTime.value = this.time % 3600;
    const now = lightAt(city.hour);
    const cloudy = 1 - 0.72 * Math.max(city.rain, city.fog * 0.75);
    u.uDark.value = now.dark;
    u.uRain.value = city.rain;
    u.uWet.value = city.wet;
    u.uFog.value = city.fog;
    const lit = litAt(city.hour);
    for (let k = 0; k < 8; k += 1) u.uLit.value[k] = lit[k];
    if (camera) u.uEye.value.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(u.uToCity.value);
    this.sun.position.set(now.way[0] * 1.3, 0.2 + now.way[1] * 1.3, now.way[2] * 1.3);
    this.sun.color.setRGB(...now.colour);
    this.sun.intensity = now.power * cloudy;
    this.sky.color.setRGB(...now.above);
    this.sky.groundColor.setRGB(...now.below);
    this.sky.intensity = now.round * lerp(0.86, 1, cloudy);
    this.fitShadow();
    u.uSunWay.value.set(...now.way);
    u.uSunLight.value.set(...now.colour).multiplyScalar(now.power * cloudy);
    const grey = (c) => mix3(c, [0.42, 0.46, 0.54].map((v) => v * lerp(1, 0.12, now.dark)), city.rain * 0.7);
    u.uSkyUp.value.set(...grey(now.skyUp));
    u.uSkyLow.value.set(...grey(now.skyLow));
    u.uFogColour.value.set(...now.fog);
    if (map.changed !== this.roomSeen) { this.roomSeen = map.changed; u.uRoom.value.needsUpdate = true; }
    this.dusk.visible = root.visible && now.dark > 0.004;
    this.cloud.visible = city.fog > 0.004;
    this.drops.visible = city.rain > 0.01;
    this.placeCars(m);
    this.placePeople(m, dt);
    this.placeInside(m);
    this.placeSigns(m);
    if (renderer) this.shade(renderer);
    // The streets mirror the city only once they are wet.
    if (renderer && scene && camera && root.visible && city.wet > 0.02) this.drawMirror(renderer, scene, camera);
    u.uMirrored.value = city.wet > 0.02 ? 1 : 0;
  }

  placeCars(m) {
    const { city, plan, glowAt } = this;
    const lamps = this.uniforms.uDark.value > 0.01;
    for (const { mesh, cars } of Object.values(this.fleet)) {
      const { state } = mesh.userData;
      cars.forEach((car, k) => {
        m.e.set(-car.pitch, car.way, car.roll);
        m.a.compose(m.p.set(car.x, car.y, car.z), m.q.setFromEuler(m.e), m.s.set(1, 1, 1));
        mesh.setMatrixAt(k, m.a);
        state.setXYZ(k, car.brake, car.mode === 'yours' ? 1 : 0, 0);
        const i = this.carGlow + car.id * 2;
        if (lamps) {
          const nose = car.long * 0.5;
          m.d.set(0, -0.0006, nose).applyQuaternion(m.q);
          glowAt.setXYZW(i, car.x + m.d.x, car.y + m.d.y, car.z + m.d.z, 0.0105);
          glowAt.setXYZW(i + 1, car.x - m.d.x, car.y - m.d.y, car.z - m.d.z, 0.0068 + 0.005 * car.brake);
        }
      });
      mesh.instanceMatrix.needsUpdate = true;
      state.needsUpdate = true;
    }
    let glow = this.carGlow + city.cars.length * 2;
    const { state } = this.couriers.userData;
    city.couriers.forEach((one, k) => {
      m.e.set(-one.pitch, one.way, one.roll);
      m.a.compose(m.p.set(one.x, one.y, one.z), m.q.setFromEuler(m.e), m.s.setScalar(1.25));
      this.couriers.setMatrixAt(k, m.a);
      state.setXYZ(k, 0, 0, one.load ? 1 : 0);
      glowAt.setXYZW(glow, one.x, one.y + 0.001, one.z, 0.006);
      glow += 1;
    });
    this.couriers.instanceMatrix.needsUpdate = true;
    state.needsUpdate = true;
    for (let k = 0; k < 5; k += 1) {
      const at = plan.rail.at(city.train - k * 0.0252);
      m.a.compose(m.p.set(at.x, at.y, at.z), m.q.setFromAxisAngle(m.up, at.way), m.s.set(1, 1, 1));
      this.train.setMatrixAt(k, m.a);
      if (k === 0) { glowAt.setXYZW(glow, at.x + Math.sin(at.way) * 0.0125, at.y + 0.001, at.z + Math.cos(at.way) * 0.0125, 0.014); glow += 1; }
    }
    this.train.instanceMatrix.needsUpdate = true;
    const a = this.time * 0.045 + 2.4;
    const [x, z] = [Math.sin(a) * 0.44, Math.cos(a) * 0.36];
    const y = 0.765 + 0.008 * Math.sin(this.time * 0.3);
    m.a.compose(m.p.set(x, y, z), m.q.setFromAxisAngle(m.up, Math.atan2(Math.cos(a) * 0.44, -Math.sin(a) * 0.36)), m.s.setScalar(1.05));
    this.airship.setMatrixAt(0, m.a);
    this.airship.instanceMatrix.needsUpdate = true;
    m.d.set(0, -0.029, 0.004).applyQuaternion(m.q);
    glowAt.setXYZW(glow, x + m.d.x, y + m.d.y, z + m.d.z, 0.016);
    glowAt.setXYZW(glow + 1, 0, -1, 0, 0);
    glowAt.needsUpdate = true;
  }

  placePeople(m) {
    const { city, people, walkers } = this;
    const { state } = people.userData;
    // Round their own block, on the pavement.
    walkers.forEach((one, k) => {
      const t = (((one.at + this.time * one.pace) % 4) + 4) % 4;
      const side = Math.floor(t);
      const along = (t - side) * 2 - 1;
      const [a, b] = [[along, -1], [1, along], [-along, 1], [-1, -along]][side];
      const [x, z] = street(one.u + a * one.out, one.v + b * one.out);
      const way = [Math.PI / 2, 0, -Math.PI / 2, Math.PI][side] + (one.pace < 0 ? Math.PI : 0);
      const inside = Math.abs(x) < CITY.x - 0.004 && Math.abs(z) < CITY.z - 0.004 ? 1 : 0.0001;
      m.a.compose(m.p.set(x, CITY.ground, z), m.q.setFromAxisAngle(m.up, way), m.s.setScalar(inside));
      people.setMatrixAt(k, m.a);
      state.setXYZW(k, this.time * Math.abs(one.pace) * 95 + one.seed, 0, 0, 1);
    });
    let k = walkers.length;
    const { taxi } = city;
    for (const who of city.waiting) {
      const [sx, sz] = [Math.sin(who.side) * PAD * 0.72, Math.cos(who.side) * PAD * 0.72];
      let [x, z] = [who.pad.x + sx, who.pad.z + sz];
      const walk = who.walk ?? 0;
      if (walk > 0 && taxi) { x = lerp(x, taxi.x, walk * 0.86); z = lerp(z, taxi.z, walk * 0.86); }
      // Turned to the car you fly, else to the street.
      const way = taxi ? Math.atan2(taxi.x - x, taxi.z - z) : who.side;
      const s = smoothstep(0, 1, who.out) * (1 - smoothstep(0.85, 1, walk)) * 1.3;
      m.a.compose(m.p.set(x, who.pad.y, z), m.q.setFromAxisAngle(m.up, way), m.s.setScalar(Math.max(0.0001, s)));
      people.setMatrixAt(k, m.a);
      people.setColorAt(k, this.coats[who.look % this.coats.length]);
      state.setXYZW(k, walk > 0 ? this.time * 11 : who.side, walk > 0 ? 1 : 2, 0, walk > 0 ? 1 : 0);
      k += 1;
    }
    for (const who of city.gone) {
      const t = 1 - who.left / 2.2;
      const r = lerp(0.004, PAD * 0.8, smoothstep(0, 0.6, t));
      m.a.compose(m.p.set(who.pad.x + Math.sin(who.side) * r, who.pad.y, who.pad.z + Math.cos(who.side) * r), m.q.setFromAxisAngle(m.up, who.side + (t > 0.62 ? Math.PI : 0)), m.s.setScalar(1.3 * (1 - smoothstep(0.9, 1, t)) + 0.0001));
      people.setMatrixAt(k, m.a);
      people.setColorAt(k, this.coats[who.look % this.coats.length]);
      state.setXYZW(k, this.time * 11, t > 0.62 ? 2 : 1, 0, t > 0.62 ? 0 : 1);
      k += 1;
      if (k >= 110) break;
    }
    people.count = Math.min(110, k);
    people.instanceMatrix.needsUpdate = true;
    if (people.instanceColor) people.instanceColor.needsUpdate = true;
    state.needsUpdate = true;
  }

  placeSigns(m) {
    const { city, plan } = this;
    const { taxi, job } = city;
    const seek = this.uniforms.uSeek.value;
    if (taxi) seek.set(taxi.x, taxi.y, taxi.z, Math.min(1, seek.w + 0.05));
    else seek.w = Math.max(0, seek.w - 0.05);
    for (const mesh of [this.mine, this.plumb, this.spot]) mesh.visible = Boolean(taxi);
    if (taxi) {
      const beat = 0.5 + 0.5 * Math.sin(this.time * 3);
      this.mine.position.set(taxi.x, taxi.y - 0.001, taxi.z);
      this.mine.scale.setScalar(taxi.long * (0.78 + 0.05 * beat));
      this.mine.material.opacity = 0.55 + 0.25 * beat;
      // Down to what is under it.
      const under = taxi.pad ? null : plan.along([taxi.x, taxi.y - 0.006, taxi.z], [0, -1, 0]);
      const y = under ? under.at[1] : CITY.ground;
      this.plumb.visible = this.spot.visible = !taxi.pad;
      this.plumb.position.set(taxi.x, taxi.y - 0.0045, taxi.z);
      this.plumb.scale.set(1, Math.max(0.0001, taxi.y - 0.0045 - y), 1);
      this.spot.position.set(taxi.x, y + 0.0012, taxi.z);
      this.spot.scale.setScalar(0.0045);
    }
    const going = Boolean(taxi && job && job.state !== 'done');
    const goal = going ? (job.state === 'fetch' ? job.from : job.to) : null;
    const there = going && taxi.pad === goal;
    for (const mesh of [this.pin, this.pinThrough, this.pinRing]) mesh.visible = going && !there;
    const places = going && !there ? city.guide() : [];
    const count = Math.min(70, Math.max(0, places.length - 1));
    for (const mesh of this.ways) { mesh.visible = count > 0; mesh.count = count; }
    for (let k = 0; k < count; k += 1) {
      const { at, way } = places[k];
      const run = Math.max(0, Math.sin((this.time * 1.5 - k * 0.13) * Math.PI * 2));
      const s = 0.0033 * (0.75 + 0.45 * run) * smoothstep(0, 1.5, k + 0.6);
      m.a.compose(m.p.set(...at), m.q.setFromUnitVectors(m.z, m.d.set(...way)), m.s.setScalar(s));
      this.ways[0].setMatrixAt(k, m.a);
    }
    this.ways[0].instanceMatrix.needsUpdate = true;
    if (goal) {
      const bob = 0.003 * Math.sin(this.time * 2.4);
      for (const mesh of [this.pin, this.pinThrough]) { mesh.position.set(goal.x, goal.y + 0.026 + bob, goal.z); mesh.rotation.y = this.time * 0.9; mesh.scale.setScalar(0.0125); }
      this.pinRing.position.set(goal.x, goal.y + 0.0012, goal.z);
      this.pinRing.scale.setScalar(goal.r * (0.98 + 0.05 * Math.sin(this.time * 4)));
    }
    // The others who wave, while you have a car and nobody aboard.
    this.waits.forEach((mesh, k) => {
      const who = city.waiting[k];
      mesh.visible = Boolean(taxi && who && job?.state !== 'aboard' && who !== job?.who && who.out > 0.5);
      if (mesh.visible) { mesh.position.set(who.pad.x, who.pad.y + 0.013, who.pad.z); mesh.scale.setScalar(0.007); mesh.rotation.y = this.time; }
    });
  }

  /** What the wet streets and the pond mirror, drawn for each eye before the view itself. */
  drawMirror(renderer, scene, camera) {
    const { THREE, root } = this;
    const eyes = renderer.xr.isPresenting ? renderer.xr.getCamera().cameras : [camera];
    root.updateWorldMatrix(true, false);
    const plane = this.plane ??= { point: new THREE.Vector3(), normal: new THREE.Vector3(), at: new THREE.Vector3(), look: new THREE.Vector3(), up: new THREE.Vector3(), size: new THREE.Vector2() };
    plane.point.set(0, CITY.ground, 0).applyMatrix4(root.matrixWorld);
    plane.normal.set(0, 1, 0).transformDirection(root.matrixWorld);
    renderer.getDrawingBufferSize(plane.size);
    const share = this.detail === 'full' ? 0.42 : 0.24;
    const kept = { target: renderer.getRenderTarget(), xr: renderer.xr.enabled, shadows: renderer.shadowMap.autoUpdate, alpha: renderer.getClearAlpha(), clear: renderer.autoClear };
    this.uniforms.uMirroring.value = 1;
    renderer.xr.enabled = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.setClearAlpha(0);
    renderer.autoClear = true;
    eyes.slice(0, 2).forEach((eye, k) => {
      const { target, matrix, camera: seen } = this.mirrors[k];
      const wide = Math.max(64, Math.round((plane.size.x / eyes.length) * share));
      const high = Math.max(64, Math.round(plane.size.y * share));
      if (target.width !== wide || target.height !== high) target.setSize(wide, high);
      eye.updateWorldMatrix?.(true, false);
      const over = (v, isPoint) => { if (isPoint) v.sub(plane.point); v.addScaledVector(plane.normal, -2 * v.dot(plane.normal)); if (isPoint) v.add(plane.point); return v; };
      over(plane.at.setFromMatrixPosition(eye.matrixWorld), true);
      over(plane.look.set(0, 0, -1).transformDirection(eye.matrixWorld), false);
      over(plane.up.set(0, 1, 0).transformDirection(eye.matrixWorld), false);
      seen.position.copy(plane.at);
      seen.up.copy(plane.up);
      seen.lookAt(plane.at.clone().add(plane.look));
      seen.updateMatrixWorld(true);
      seen.projectionMatrix.copy(eye.projectionMatrix);
      seen.projectionMatrixInverse.copy(eye.projectionMatrixInverse);
      seen.layers.set(MIRRORED);
      matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(seen.projectionMatrix).multiply(seen.matrixWorldInverse);
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene, seen);
    });
    this.uniforms.uMirroring.value = 0;
    renderer.setRenderTarget(kept.target);
    renderer.xr.enabled = kept.xr;
    renderer.shadowMap.autoUpdate = kept.shadows;
    renderer.setClearAlpha(kept.alpha);
    renderer.autoClear = kept.clear;
  }

  /** Everything shown a step ahead of the camera while `run` runs, then as it was. */
  ahead(scene, camera, run) {
    const { root, world, city, plan } = this;
    const kept = { parent: root.parent, visible: root.visible, position: root.position.clone(), turn: root.quaternion.clone(), scale: root.scale.clone(), dusk: world.parent, rain: city.rain, fog: city.fog, wet: city.wet, opened: city.opened };
    const hidden = [];
    const counts = [];
    try {
      if (!root.parent) scene.add(root);
      if (!world.parent) scene.add(world);
      camera.updateMatrixWorld();
      root.position.set(0, -0.35, -1.3).applyMatrix4(camera.matrixWorld);
      root.quaternion.identity();
      root.scale.setScalar(1);
      root.visible = true;
      Object.assign(city, { rain: 1, fog: 0.5, wet: 1, opened: { id: 'stack', tower: plan.byId.stack, share: 0.5, closing: false } });
      this.update(0, { camera });
      root.traverse((object) => {
        if (!object.visible) { hidden.push(object); object.visible = true; }
        if (object.isInstancedMesh && object.count === 0) { counts.push(object); object.count = 1; }
      });
      this.dusk.visible = true;
      run();
    } finally {
      for (const object of hidden) object.visible = false;
      for (const object of counts) object.count = 0;
      Object.assign(city, { rain: kept.rain, fog: kept.fog, wet: kept.wet, opened: kept.opened });
      root.position.copy(kept.position);
      root.quaternion.copy(kept.turn);
      root.scale.copy(kept.scale);
      root.visible = kept.visible;
      if (!kept.parent) root.removeFromParent();
      if (!kept.dusk) world.removeFromParent();
      this.dusk.visible = false;
      this.shaded = null;
    }
  }

  /** Every program compiled with the page alive, then everything drawn once, before anyone waits for it. `told(done, all)` as they come. */
  async warmUp(renderer, scene, camera, told) {
    await compiled(renderer, () => this.ahead(scene, camera, () => {
      renderer.compile(scene, camera);
      // What the wet streets mirror is drawn into a picture of its own, with programs of its own.
      const seen = new Set();
      const kept = renderer.getRenderTarget();
      renderer.setRenderTarget(this.mirrors[0].target);
      const mirror = this.mirrors[0].camera;
      this.root.traverse((object) => { if (object.material && object.layers.isEnabled(MIRRORED)) { const key = `${object.material.uuid}${object.isInstancedMesh ? 'i' : ''}`; if (!seen.has(key)) { seen.add(key); renderer.compile(object, mirror, scene); } } });
      renderer.setRenderTarget(kept);
    }), told);
    this.ahead(scene, camera, () => {
      // A shadow's programs go by the lights of the frame before: once after a
      // frame without the city's sun, as when it is put down, and once after one with it.
      this.root.visible = false;
      renderer.render(scene, camera);
      this.root.visible = true;
      for (let k = 0; k < 2; k += 1) {
        renderer.shadowMap.needsUpdate = true;
        renderer.render(scene, camera);
      }
      this.drawMirror(renderer, scene, camera);
    });
    renderer.clear();
  }

  /** The city drawn into a 2D canvas as it looks at `hour`, for the start screen. */
  portrait(canvas, renderer, scene, hour = 20.2) {
    const { THREE, root, city } = this;
    const kept = { parent: root.parent, visible: root.visible, position: root.position.clone(), turn: root.quaternion.clone(), scale: root.scale.clone(), hour: city.hour, wet: city.wet };
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const wide = Math.min(size.x, (size.y * canvas.width) / canvas.height);
    const high = (wide * canvas.height) / canvas.width;
    const across = 2 * Math.atan(Math.tan((31 * Math.PI) / 360) * (canvas.width / canvas.height));
    const camera = new THREE.PerspectiveCamera((2 * Math.atan((Math.tan(across / 2) * size.y) / wide) * 180) / Math.PI, size.x / size.y, 0.05, 10);
    camera.position.set(-0.46, 0.66, 1.42);
    camera.lookAt(0.02, 0.29, 0);
    camera.updateMatrixWorld();
    const exposure = renderer.toneMappingExposure;
    try {
      if (!root.parent) scene.add(root);
      root.position.set(0, 0, 0);
      root.quaternion.identity();
      root.scale.setScalar(1);
      root.visible = true;
      city.hour = hour;
      city.wet = 1;
      this.update(0, { camera, renderer, scene });
      this.dusk.visible = false;
      this.under.visible = false;
      this.airship.visible = false;
      renderer.toneMappingExposure = 1.5;
      renderer.render(scene, camera);
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(renderer.domElement, (size.x - wide) / 2, (size.y - high) / 2, wide, high, 0, 0, canvas.width, canvas.height);
    } finally {
      renderer.toneMappingExposure = exposure;
      this.airship.visible = true;
      this.under.visible = true;
      Object.assign(city, { hour: kept.hour, wet: kept.wet });
      root.position.copy(kept.position);
      root.quaternion.copy(kept.turn);
      root.scale.copy(kept.scale);
      root.visible = kept.visible;
      if (!kept.parent) root.removeFromParent();
      renderer.clear();
    }
  }

  /** The pictures sent again after a graphics context has come back. */
  repaint() {
    signPicture(this.cells);
    const { uRoom, uNoise, uSigns } = this.uniforms;
    for (const { value } of [uRoom, uNoise, uSigns]) value.needsUpdate = true;
  }

  state() {
    const { uniforms: u } = this;
    return {
      detail: this.detail, dark: u.uDark.value, rain: this.drops.visible ? u.uRain.value : 0, fog: this.cloud.visible ? u.uFog.value : 0, wet: u.uWet.value,
      room: { pictures: this.map.pictures, share: this.map.share }, opened: this.inside.group.visible ? { id: this.inside.for, sweep: u.uOpened.value.y, people: this.inside.people.count } : null,
      signs: { ring: this.mine.visible, way: this.ways[0].visible ? this.ways[0].count : 0, pin: this.pin.visible, waits: this.waits.filter((mesh) => mesh.visible).length },
      people: this.people.count, mirror: this.mirrors[0].target.width,
    };
  }
}

/** The signs' words painted: tubes in red, their white cores in green, their halo in blue. */
function signPicture(canvas = Object.assign(document.createElement('canvas'), { width: 1024, height: 1024 })) {
  const ctx = canvas.getContext('2d');
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 1024, 1024);
  ctx.globalCompositeOperation = 'lighter';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const font = (size) => `800 ${size}px "Atkinson Hyperlegible Next", "Atkinson Hyperlegible", system-ui, sans-serif`;
  const word = (text, x, y, most, size) => {
    ctx.font = font(size);
    const wide = ctx.measureText(text).width;
    const s = Math.min(size, (size * most) / wide);
    ctx.font = font(s);
    ctx.shadowColor = '#00f';
    ctx.shadowBlur = 16;
    ctx.strokeStyle = '#f00';
    ctx.lineWidth = s * 0.05;
    ctx.fillStyle = '#c00';
    ctx.fillText(text, x, y);
    ctx.strokeText(text, x, y);
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(0, 150, 0, 1)';
    ctx.fillText(text, x, y);
  };
  const box = (x, y, w, h) => { ctx.strokeStyle = '#a00'; ctx.lineWidth = 4; ctx.beginPath(); ctx.roundRect?.(x, y, w, h, 16); ctx.stroke(); };
  WORDS.wide.forEach((text, k) => {
    const [x, y] = [(k % 2) * 512, Math.floor(k / 2) * 128];
    if (k !== 1) box(x + 8, y + 8, 496, 112);
    if (text === 'QUAR') {
      // The mark's own: its U on a solid square, and the brackets of a viewfinder.
      const at = [96, 204, 308, 416];
      [...'QUAR'].forEach((letter, n) => {
        if (n === 1) { ctx.fillStyle = '#f00'; ctx.fillRect(x + at[1] - 44, y + 20, 88, 88); ctx.globalCompositeOperation = 'source-over'; ctx.font = font(84); ctx.fillStyle = '#ff6000'; ctx.fillText(letter, x + at[1], y + 68); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = '#0f0'; ctx.fillText(letter, x + at[1], y + 68); } else word(letter, x + at[n], y + 68, 100, 96);
      });
    } else word(text, x + 256, y + 68, k === 1 ? 480 : 456, 92);
  });
  WORDS.tall.forEach((text, k) => {
    const [x, y] = [k * 128, 512];
    box(x + 8, y + 8, 112, 496);
    const letters = [...text];
    const step = Math.min(104, 464 / letters.length);
    letters.forEach((letter, n) => { if (letter !== ' ') word(letter, x + 64, y + 256 + (n - (letters.length - 1) / 2) * step, 84, Math.min(92, step * 1.02)); });
  });
  ctx.globalCompositeOperation = 'source-over';
  return canvas;
}

/** Soft noise that repeats: two of its own in red and green. */
function noiseMap(THREE, size = 256) {
  const layer = (seed, cells) => {
    const rand = seeded(seed);
    const grid = Float32Array.from({ length: cells * cells }, () => rand());
    const s = (t) => t * t * (3 - 2 * t);
    return (u, v) => { const [x, y] = [u * cells, v * cells]; const [i, j] = [Math.floor(x), Math.floor(y)]; const g = (a, b) => grid[(b % cells) * cells + (a % cells)]; const [a, b] = [s(x - i), s(y - j)]; return lerp(lerp(g(i, j), g(i + 1, j), a), lerp(g(i, j + 1), g(i + 1, j + 1), a), b); };
  };
  const rough = (seed) => { const parts = [[16, 0.5], [32, 0.28], [64, 0.22]].map(([cells, share], k) => [layer(seed + k * 7, cells), share]); return (u, v) => parts.reduce((sum, [one, share]) => sum + one(u, v) * share, 0); };
  const [r, g] = [rough(3), rough(51)];
  const bytes = new Uint8Array(size * size * 4);
  const spread = (n) => clamp((n - 0.5) * 1.7 + 0.5) * 255;
  for (let j = 0; j < size; j += 1) for (let i = 0; i < size; i += 1) { const o = (j * size + i) * 4; bytes[o] = spread(r(i / size, j / size)); bytes[o + 1] = spread(g(i / size, j / size)); bytes[o + 3] = 255; }
  const map = new THREE.DataTexture(bytes, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  Object.assign(map, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, needsUpdate: true });
  return map;
}

/** The city from above, for the start screen while it is being built. */
export function drawChart(canvas, plan) {
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas;
  const scale = Math.min((width - 24) / (2 * CITY.x), (height - 24) / (2 * CITY.z));
  const at = (x, z) => [width / 2 + x * scale, height / 2 + z * scale];
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = 'rgba(205, 178, 245, 0.1)';
  ctx.beginPath();
  ctx.roundRect?.(width / 2 - CITY.x * scale, height / 2 - CITY.z * scale, 2 * CITY.x * scale, 2 * CITY.z * scale, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 180, 84, 0.8)';
  ctx.lineWidth = 1.5;
  for (const lane of plan.lanes) { ctx.beginPath(); lane.points.forEach(([x, z], k) => { const p = at(x, z); if (k) ctx.lineTo(...p); else ctx.moveTo(...p); }); ctx.stroke(); }
  for (const tower of plan.towers) {
    ctx.beginPath();
    for (let k = 0; k <= 60; k += 1) { const [x, , z] = tower.onGlass((k / 60) * Math.PI * 2, CITY.ground); const p = at(x, z); if (k) ctx.lineTo(...p); else ctx.moveTo(...p); }
    ctx.fillStyle = `rgba(109, 59, 224, ${0.25 + tower.h})`;
    ctx.fill();
    ctx.strokeStyle = '#cdb2f5';
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.lineWidth = 5;
  const { ring } = plan;
  ctx.moveTo(...at(ring.x - ring.r * Math.cos(ring.turn), ring.z + ring.r * Math.sin(ring.turn)));
  ctx.lineTo(...at(ring.x + ring.r * Math.cos(ring.turn), ring.z - ring.r * Math.sin(ring.turn)));
  ctx.stroke();
}

/** Where the city will stand: its plate's edge and its towers, dashed where the ground is only taken to be there. */
export function cityMark(THREE, plan, { dashed = false, colour = 0xeef0ff } = {}) {
  const position = [];
  const index = [];
  const ribbon = (line, wide, gaps) => {
    let far = 0;
    for (let i = 0; i < line.length - 1; i += 1) {
      const [a, b] = [line[i], line[i + 1]];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      far += l;
      if (gaps && far % 0.05 > 0.03) continue;
      const n = [(-(b[1] - a[1]) / l) * wide, ((b[0] - a[0]) / l) * wide];
      const at = position.length / 3;
      position.push(a[0] - n[0], 0, a[1] - n[1], b[0] - n[0], 0, b[1] - n[1], b[0] + n[0], 0, b[1] + n[1], a[0] + n[0], 0, a[1] + n[1]);
      index.push(at, at + 2, at + 1, at, at + 3, at + 2);
    }
  };
  const { x, z } = CITY;
  const edge = [];
  const push = (a, b) => { for (let k = 0; k < 40; k += 1) edge.push([lerp(a[0], b[0], k / 40), lerp(a[1], b[1], k / 40)]); };
  push([-x, z], [x, z]); push([x, z], [x, -z]); push([x, -z], [-x, -z]); push([-x, -z], [-x, z]);
  edge.push([-x, z]);
  ribbon(edge, 0.0036, dashed);
  for (const tower of plan.towers) ribbon(Array.from({ length: 37 }, (_, k) => { const at = tower.onGlass((k / 36) * Math.PI * 2, CITY.ground); return [at[0], at[2]]; }), 0.0012, false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }));
  mesh.renderOrder = 3;
  return mesh;
}
