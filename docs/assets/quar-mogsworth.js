/* Mogsworth, drawn, with his bowl, his tray, a cup and a feather, and his sounds. Three.js is handed over by the page.
 * His skin, his fur's pattern and his voice are made by `maker()` in quar-mogsworth-coats.js, in a worker. */
import { BONES, BONE, restOf, HEAD_AT, HEAD_SIZE, EYE, eyeAxes, earAt, earAxes } from './quar-mogsworth-body.js?v=6d2ba945e4';
import { COATS, BOXES } from './quar-mogsworth-coats.js?v=deb4793477';
import { solve, turn, add } from './quar-mogsworth-pose.js?v=0febe65859';
import { compiled } from './quar-compile.js?v=4f7750d627';
export { COATS } from './quar-mogsworth-coats.js?v=deb4793477';

const LIGHT = /* glsl */`
  uniform vec3 uSunAt, uSun, uSky, uGround;
  vec3 around(vec3 n) { return mix(uGround, uSky, 0.5 + 0.5 * n.y); }
`;
const seeded = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
/** The most layers of fur, close by. */
export const SHELLS = { full: 20, lite: 11, least: 5 };

/** From this far off (metres) his fur is drawn on the coarser skin. */
export const COARSE_FROM = { full: 0.95, lite: 0.55 };

export class CatDrawing {
  /** `made`: what the maker gave. */
  constructor(THREE, made) {
    const shells = SHELLS.full;
    this.most = SHELLS.full;
    this.THREE = THREE;
    this.root = new THREE.Group();
    this.uniforms = {
      uSunAt: { value: new THREE.Vector3(0.45, 0.8, 0.4).normalize() }, uSun: { value: new THREE.Color(1.0, 0.95, 0.88).multiplyScalar(2.1) },
      uSky: { value: new THREE.Color(0.62, 0.66, 0.74) }, uGround: { value: new THREE.Color(0.34, 0.28, 0.23) },
      uShells: { value: shells }, uTime: { value: 0 },
      uHair: { value: null }, uBody: { value: null }, uHead: { value: null },
      uBodyFrom: { value: new THREE.Vector3(...BOXES.body.from) }, uBodySize: { value: new THREE.Vector3(...BOXES.body.size) },
      uHeadFrom: { value: new THREE.Vector3(...BOXES.head.from) }, uHeadSize: { value: new THREE.Vector3(...BOXES.head.size) },
      uLeather: { value: new THREE.Color() }, uRim: { value: new THREE.Color() }, uPads: { value: new THREE.Color() }, uEar: { value: new THREE.Color() }, uTuft: { value: new THREE.Color() },
      uIris: { value: new THREE.Color() }, uIris2: { value: new THREE.Color() }, uIris3: { value: new THREE.Color() }, uPupil: { value: 0.35 }, uWhisker: { value: new THREE.Color() },
    };
    const volume = (data, n) => {
      const t = new THREE.Data3DTexture(data, ...n);
      t.format = THREE.RGBAFormat;
      t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter;
      t.unpackAlignment = 1; t.needsUpdate = true;
      return t;
    };
    this.volume = volume;
    const hair = volume(made.hair, [64, 64, 64]);
    hair.wrapS = THREE.RepeatWrapping; hair.wrapT = THREE.RepeatWrapping; hair.wrapR = THREE.RepeatWrapping;
    hair.generateMipmaps = true; hair.minFilter = THREE.LinearMipmapLinearFilter;
    this.uniforms.uHair.value = hair;
    this.body = new THREE.Group();
    this.makeBody(made.skin, made.plain, shells);
    this.makeShade(made.plain);
    this.head = new THREE.Group();
    this.head.matrixAutoUpdate = false;
    this.eyes = [1, -1].map((side) => this.makeEye(side));
    this.head.add(...this.eyes, this.makeWhiskers());
    this.tufts = [1, -1].map((side) => { const one = new THREE.Group(); one.matrixAutoUpdate = false; one.add(this.makeTufts(side)); return one; });
    this.root.add(this.body, this.head, ...this.tufts);
    this.setCoat(made.coat);
    this.rest();
  }

  /** A skin's piece as a geometry; drawn `shells` times, each a layer of fur further out. */
  geometry(data, shells = 0) {
    const { THREE } = this;
    const g = shells ? new THREE.InstancedBufferGeometry() : new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(data.position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(data.normal, 3));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(data.bones, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(data.weights, 4));
    g.setIndex(new THREE.BufferAttribute(data.index, 1));
    if (!shells) return g;
    g.setAttribute('aComb', new THREE.BufferAttribute(data.comb, 3));
    g.setAttribute('aAbout', new THREE.BufferAttribute(data.about, 4));
    this.drawLayers(g, 1, shells - 1);
    return g;
  }
  /** Which layers of a fur's geometry are drawn: the skin is layer 0. */
  drawLayers(g, from, count) {
    g.setAttribute('aShell', new this.THREE.InstancedBufferAttribute(new Float32Array(Array.from({ length: count }, (_, i) => from + i)), 1));
    g.instanceCount = count;
  }

  /** A plain skin that only casts his shadow: his fur would cast it once for each layer. */
  makeShade(pieces) {
    const { THREE } = this;
    const material = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    this.shade = pieces.map((piece) => {
      const mesh = new THREE.SkinnedMesh(this.geometry(piece), material);
      mesh.bindMode = 'detached';
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.bind(this.skeleton, new THREE.Matrix4());
      this.body.add(mesh);
      return mesh;
    });
  }

  /** Fewer layers and a coarser skin further off, sooner on a slow phone. `far`: how far the eye is, in his own metres. */
  layers(far) {
    const from = this.most < SHELLS.full ? COARSE_FROM.lite : COARSE_FROM.full;
    const coarse = far > from * (this.coarse ? 0.92 : 1);
    let wanted = Math.round(Math.max(SHELLS.least, Math.min(this.most, this.most * 0.62 / Math.max(0.3, far))));
    if (Math.abs(wanted - this.shells) < 2 && wanted !== this.most) wanted = this.shells;
    if (coarse === this.coarse && wanted === this.shells) return;
    this.coarse = coarse;
    this.shells = wanted;
    this.uniforms.uShells.value = wanted;
    for (const [which, meshes] of Object.entries(this.furs)) for (const mesh of meshes) { mesh.visible = (which === 'coarse') === coarse; if (!mesh.userData.skin) mesh.geometry.instanceCount = wanted - 1; }
  }

  makeBody(near, coarse, shells) {
    const { THREE } = this;
    this.shells = shells;
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */`
        attribute vec3 aComb; attribute vec4 aAbout; attribute float aShell;
        uniform float uShells;
        varying vec3 vRest, vN, vComb, vAt; varying vec4 vAbout; varying float vH; flat varying float vKind;
        #include <common>
        #include <skinning_pars_vertex>
        void main() {
          #include <skinbase_vertex>
          float h = aShell / (uShells - 1.0);
          // Locks: here a little longer, there lying another way.
          vec3 k = position * 95.0;
          float lock = sin(k.x * 1.7 + sin(k.y * 1.3)) * sin(k.y * 1.9 + sin(k.z * 1.1)) + 0.6 * sin(k.z * 2.3 + sin(k.x * 1.9 + k.y));
          float along = aAbout.x * (1.0 + 0.2 * lock);
          mat4 skin = skinWeight.x * boneMatX + skinWeight.y * boneMatY + skinWeight.z * boneMatZ + skinWeight.w * boneMatW;
          vec3 n = normalize(mat3(skin) * normal);
          vec3 c = mat3(skin) * aComb;
          c = normalize(c - n * dot(c, n) + cross(n, c) * 0.22 * lock + 1e-5);
          vec3 p = (skin * vec4(position, 1.0)).xyz;
          // Each hair stands out of the skin, then lies over the way it is combed.
          p += (n * 0.62 * h * (1.0 - 0.28 * h) + c * 0.95 * h * h) * along;
          vRest = position; vAbout = aAbout; vH = h; vKind = aAbout.w;
          vN = normalize(mat3(modelMatrix) * n); vComb = normalize(mat3(modelMatrix) * c);
          vec4 at = modelMatrix * vec4(p, 1.0);
          vAt = at.xyz;
          gl_Position = projectionMatrix * viewMatrix * at;
        }`,
      fragmentShader: /* glsl */`
        precision highp sampler3D;
        uniform sampler3D uHair, uBody, uHead;
        uniform vec3 uBodyFrom, uBodySize, uHeadFrom, uHeadSize, uLeather, uRim, uPads, uEar, uTuft;
        uniform float uShells;
        varying vec3 vRest, vN, vComb, vAt; varying vec4 vAbout; varying float vH; flat varying float vKind;
        ${LIGHT}
        vec3 coat(vec3 p) {
          vec3 b = (p - uBodyFrom) / uBodySize;
          vec3 h = (p - uHeadFrom) / uHeadSize;
          vec3 e = min(h, 1.0 - h);
          float in_ = smoothstep(0.0, 0.06, min(e.x, min(e.y, e.z)));
          vec3 c = in_ > 0.0 ? mix(texture(uBody, b).rgb, texture(uHead, h).rgb, in_) : texture(uBody, b).rgb;
          return c * c * (0.3 + 0.7 * c);
        }
        void main() {
          vec3 V = normalize(cameraPosition - vAt);
          vec3 N = normalize(vN);
          vec3 T0 = normalize(vComb);
          float bare = vAbout.z, kind = vKind;
          vec4 out_;
          if (vH > 0.0 && vAbout.x < 0.00025) discard;
          vec4 hair = texture(uHair, vRest * 74.0);
          vec4 fine = texture(uHair, vRest * 151.0 + 0.37);
          float sun = dot(N, uSunAt);
          if (bare > 0.5) {
            if (vH > 0.0) discard;
            vec3 c = kind > 7.5 ? vec3(0.78, 0.3, 0.31) : kind > 6.5 ? vec3(1.05, 0.98, 0.84) : kind > 4.5 ? uRim : kind > 3.5 ? vec3(0.32, 0.09, 0.09) : kind > 2.5 ? uPads : kind > 1.5 ? uEar : uLeather;
            // Pebbled leather, thin skin the light comes through.
            float grain = kind < 1.5 ? 0.82 + 0.36 * fine.r : 0.92 + 0.16 * hair.r;
            vec3 lit = around(N) * vAbout.y + uSun * max(0.0, sun) * vAbout.y;
            if (kind > 1.5 && kind < 2.5) lit += uSun * 0.35 * vec3(1.0, 0.45, 0.35) * max(0.0, -sun);
            vec3 H = normalize(V + uSunAt);
            float gloss = kind < 1.5 ? 0.35 * pow(max(0.0, dot(N, H)), 38.0) : kind > 3.5 ? 0.3 * pow(max(0.0, dot(N, H)), 60.0) : 0.04;
            out_ = vec4(c * grain * lit * 0.62 + gloss * uSun * vAbout.y * 0.4, 1.0);
          } else {
            float tall = 0.5 + 0.5 * hair.b;
            float t = vH / tall;
            float a = 1.0;
            if (vH > 0.0) {
              float thick = mix(0.62, 0.12, t);
              // (Thin on the ground inside an ear.)
              if (kind > 5.5) thick *= smoothstep(0.0, 0.0035, vAbout.x);
              float w = fwidth(hair.r) + 0.06;
              a = smoothstep(thick + w, thick - w, hair.r) * step(t, 1.0);
              if (a < 0.12) discard;
            }
            // The coat's edges fray: each hair is coloured where it grows, a little way off.
            vec3 c = coat(vRest + (vec3(hair.g, fine.g, hair.b) - 0.5) * 0.0045);
            if (kind > 5.5) c = vH > 0.0 ? uTuft * 0.8 : uEar * 0.95;
            // Agouti: each hair pale, then dark, then pale to its end.
            float band = 0.8 + 0.42 * (hair.g - 0.4) + 0.2 * sin(t * 6.0 + hair.g * 5.0);
            c *= mix(0.5, 1.45, smoothstep(0.0, 0.8, vH)) * band;
            vec3 T = normalize(mix(N, T0, 0.35 + 0.6 * vH) + (vec3(hair.g, hair.b, fine.g) - 0.5) * 0.35);
            float tl = dot(T, uSunAt), tv = dot(T, V);
            float shade = clamp(sun * 0.75 + 0.35, 0.0, 1.0);
            float spec = pow(max(0.0, sqrt(1.0 - tl * tl) * sqrt(1.0 - tv * tv) - tl * tv), 22.0) * smoothstep(-0.1, 0.4, sun);
            float open = vAbout.y * mix(0.55, 1.0, vH);
            float edge = pow(1.0 - max(0.0, dot(N, V)), 3.0);
            vec3 lit = (around(N) * open + uSun * shade * sqrt(max(0.0, 1.0 - tl * tl)) * open * 0.8) * 1.3;
            // An ear's skin lets the light through from behind.
            if (kind > 5.5 && vH == 0.0) lit = around(N) * vAbout.y + uSun * (0.55 * max(0.0, sun) + 0.42 * vec3(1.0, 0.5, 0.4) * max(0.0, -sun)) * vAbout.y;
            out_ = vec4(c * lit + (0.09 + c * 0.35) * uSun * spec * 0.26 * open + c * edge * uSky * 0.6 * open, a);
          }
          gl_FragColor = vec4(out_.rgb, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor = vec4(gl_FragColor.rgb * out_.a, out_.a);
        }`,
      transparent: true, premultipliedAlpha: true, depthWrite: true, side: THREE.FrontSide,
    });
    this.fur = material;
    this.bones = BONES.map((name) => ({ name, rest: restOf(name), matrixWorld: new THREE.Matrix4(), isBone: true }));
    const inverses = this.bones.map(({ rest }) => new THREE.Matrix4().makeTranslation(-rest[0], -rest[1], -rest[2]));
    this.skeleton = new THREE.Skeleton(this.bones, inverses);
    // All of his skin first, then the fur: drawn a piece at a time, skin and
    // fur together, the soft tips of one piece's hairs blended with whatever
    // was behind him where they lay over the next piece's skin, which could
    // then no longer be drawn under them (a dotted line round his shoulders).
    const furs = (pieces) => pieces.flatMap((piece) => {
      const fur = this.geometry(piece, shells);
      const skin = new THREE.InstancedBufferGeometry();
      for (const [name, attribute] of Object.entries(fur.attributes)) if (name !== 'aShell') skin.setAttribute(name, attribute);
      skin.setIndex(fur.index);
      this.drawLayers(skin, 0, 1);
      return [skin, fur].map((geometry) => {
        const mesh = new THREE.SkinnedMesh(geometry, material);
        mesh.bindMode = 'detached';
        mesh.frustumCulled = false;
        mesh.userData.skin = geometry === skin;
        if (geometry === skin) mesh.renderOrder = -0.1;
        mesh.bind(this.skeleton, new THREE.Matrix4());
        this.body.add(mesh);
        return mesh;
      });
    });
    // The same fur on a coarser skin, a third as many triangles, for further off.
    this.furs = { near: furs(near), coarse: furs(coarse) };
    this.coarse = false;
  }

  makeEye(side) {
    const { THREE } = this;
    const { look: lids } = eyeAxes(side);
    // (Each eye looks nearly straight ahead inside lids that face further out.)
    const look = (() => { const v = [0.05 * side, lids[1], 1]; const l = Math.hypot(...v); return v.map((one) => one / l); })();
    const eye = new THREE.Mesh(new THREE.SphereGeometry(EYE.r, 40, 28), this.eyeMaterial ??= new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: 'varying vec3 vP, vN, vAt; varying mat3 vBack; void main() { vP = position; vN = normalize(mat3(modelMatrix) * normal); vec4 at = modelMatrix * vec4(position, 1.0); vAt = at.xyz; vBack = transpose(mat3(modelMatrix)); gl_Position = projectionMatrix * viewMatrix * at; }',
      fragmentShader: /* glsl */`
        uniform vec3 uIris, uIris2, uIris3, uRim; uniform float uPupil;
        varying vec3 vP, vN, vAt; varying mat3 vBack;
        ${LIGHT}
        float hash(float n) { return fract(sin(n) * 43758.5453); }
        float n1(float x) { float i = floor(x); float f = fract(x); return mix(hash(i), hash(i + 1.0), f * f * (3.0 - 2.0 * f)); }
        void main() {
          vec3 V = normalize(cameraPosition - vAt);
          vec3 N = normalize(vN);
          // In through the cornea to the iris, a flat disc a little way behind it.
          vec3 v = normalize(vBack * V), n = normalize(vP);
          vec3 r = refract(-v, n, 1.0 / 1.36);
          float R = ${EYE.r.toFixed(5)};
          float deep = (vP.z - R * 0.56) / max(0.05, -r.z);
          vec2 q = (vP + r * max(0.0, deep)).xy / (R * 0.83);
          float d = length(q);
          float ang = atan(q.y, q.x);
          float wide = mix(0.075, 0.74, uPupil), tall = mix(0.8, 0.8, uPupil);
          float slit = length(vec2(q.x / wide, q.y / tall)) + 0.18 * (1.0 - uPupil) * abs(q.y);
          float w = fwidth(slit) + 0.02;
          float pupil = 1.0 - smoothstep(1.0 - w, 1.0 + w, slit);
          float fibre = n1(ang * 26.0 + n1(d * 9.0) * 3.0) * 0.5 + n1(ang * 61.0) * 0.5;
          vec3 c = mix(uIris3, uIris, smoothstep(0.15, 0.62, d));
          c = mix(c, uIris2, smoothstep(0.55, 0.98, d) * 0.85);
          c *= 0.72 + 0.5 * fibre;
          c *= mix(1.0, 0.12, smoothstep(0.86, 1.03, d));
          c = mix(c, uRim * 0.5, smoothstep(0.99, 1.08, d));
          c = mix(c, vec3(0.004), pupil);
          float sun = max(0.0, dot(N, uSunAt));
          // Light gathers in the iris on the side away from the lamp.
          float glow = 0.6 + 0.6 * max(0.0, dot(normalize(vec3(q, 0.35)), -(vBack * uSunAt) * vec3(1.0, 1.0, -1.0)));
          vec3 col = c * (around(N) * 0.75 + uSun * (0.25 + 0.45 * sun) * glow);
          // The upper lid's shadow, and the wet front of the eye.
          col *= mix(0.45, 1.0, smoothstep(0.75, 0.15, q.y + 0.12 * q.x * q.x));
          vec3 L = reflect(-V, N);
          float f = 0.03 + 0.97 * pow(1.0 - max(0.0, dot(N, V)), 5.0);
          float window = smoothstep(0.935, 0.955, dot(L, normalize(uSunAt + vec3(0.0, 0.25, 0.35))));
          col += window * uSun * 0.42 + around(L) * f * 0.8;
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    eye.position.set(EYE.at[0] * side, EYE.at[1], EYE.at[2]);
    // (The slit stands upright whatever the corners' slant.)
    eye.userData.rest = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(
      new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...look)).normalize(),
      new THREE.Vector3(0, 1, 0).addScaledVector(new THREE.Vector3(...look), -look[1]).normalize(), new THREE.Vector3(...look)));
    eye.quaternion.copy(eye.userData.rest);
    eye.renderOrder = -1;
    return eye;
  }

  /** Whiskers: long tapering hairs from the pads, a few over the eyes. */
  makeWhiskers() {
    const list = [];
    const rand = seeded(7);
    for (const side of [1, -1]) {
      for (let row = 0; row < 4; row += 1) for (let i = 0; i < 4; i += 1) {
        const y = -0.0148 - row * 0.0024; const z = 0.0425 - i * 0.0034;
        const x = 0.0115 + i * 0.0013 - Math.abs(row - 1.5) * 0.0006;
        const rise = (1.2 - row) * 0.17 + (rand() - 0.5) * 0.12;
        list.push({ root: [side * x, y, z].map((v) => v * HEAD_SIZE), way: [side, rise, 0.42 - i * 0.2], length: 0.038 + 0.026 * rand() + (row === 1 || row === 2 ? 0.012 : 0) - i * 0.002, droop: 0.006 + 0.008 * rand(), back: 0.22, thick: 0.00019 });
      }
      for (let i = 0; i < 3; i += 1) list.push({ root: [side * (0.0145 + i * 0.003), 0.0185, 0.0262 - i * 0.002].map((v) => v * HEAD_SIZE), way: [side * (0.35 + i * 0.25), 1, 0.3], length: 0.026 + 0.008 * rand(), droop: -0.002 + 0.01 * rand(), back: 0.22, thick: 0.00014 });
    }
    return this.makeStrands(list, 'uWhisker');
  }

  /** The long pale hairs that cross an ear's opening from its inner edge, a few from its outer. */
  makeTufts(side) {
    const rand = seeded(side > 0 ? 31 : 77);
    const { up, front, across } = earAxes(side);
    const rest = restOf(side > 0 ? 'earL' : 'earR');
    const list = [];
    for (let i = 0; i < 120; i += 1) {
      const inner = rand() < 0.72;
      const edge = (inner ? -side : side) * (0.62 + 0.36 * rand());
      const t = -0.02 + (inner ? 0.62 : 0.3) * rand() ** 1.35;
      const root = earAt(side, edge, t, 0.001).map((v, k) => v - rest[k]);
      const over = (inner ? side : -side) * (0.55 + 0.6 * rand());
      const rise = 0.55 + 0.8 * rand();
      list.push({
        root, way: [0, 1, 2].map((k) => across[k] * over + up[k] * rise + front[k] * (0.1 + 0.4 * rand())),
        length: (0.011 + 0.014 * rand()) * (1 - 0.45 * t), droop: 0.001, back: 0.05, thick: 0.0001,
      });
    }
    return this.makeStrands(list, 'uTuft');
  }

  /** Single hairs: a ribbon each, never thinner than a pixel, fainter instead. */
  makeStrands(list, colour) {
    const { THREE } = this;
    const position = []; const next = []; const about = []; const index = [];
    for (const { root, way, length, droop, back, thick } of list) {
      const l = Math.hypot(...way);
      const w = way.map((v) => v / l);
      const N = 12;
      const base = position.length / 3;
      const at = (t) => root.map((v, k) => v + w[k] * length * t + (k === 1 ? -droop * t * t : k === 2 ? -length * back * t * t : 0));
      for (let i = 0; i <= N; i += 1) {
        const p = at(i / N); const q = at((i + 0.5) / N);
        for (const side of [-1, 1]) { position.push(...p); next.push(...q.map((v, k) => v - p[k])); about.push(side, i / N, thick); }
        if (i < N) { const a = base + i * 2; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('aNext', new THREE.Float32BufferAttribute(next, 3));
    g.setAttribute('aAbout', new THREE.Float32BufferAttribute(about, 3));
    g.setIndex(index);
    const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, premultipliedAlpha: true,
      vertexShader: /* glsl */`
        attribute vec3 aNext, aAbout; varying float vA, vT;
        void main() {
          vec4 at = modelViewMatrix * vec4(position, 1.0);
          vec3 way = normalize(mat3(modelViewMatrix) * aNext);
          vec3 side = normalize(cross(way, at.xyz) + 1e-6);
          float thick = aAbout.z * (1.0 - 0.86 * aAbout.y);
          float pixel = -at.z / projectionMatrix[1][1] / 800.0;
          float drawn = max(thick, pixel);
          vA = thick / drawn; vT = aAbout.y;
          at.xyz += side * drawn * aAbout.x;
          gl_Position = projectionMatrix * at;
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 ${colour}; varying float vA, vT; ${LIGHT}
        void main() {
          gl_FragColor = vec4(${colour} * (uSky * 0.6 + uSun * 0.35), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          float a = clamp(vA * 1.25, 0.0, 1.0) * (1.0 - 0.4 * vT);
          gl_FragColor = vec4(gl_FragColor.rgb * a, a);
        }`,
    }));
    mesh.renderOrder = 5;
    mesh.frustumCulled = false;
    return mesh;
  }

  /** Another coat: `made` as the maker bakes it, `{ id, body, head }`. */
  setCoat(made) {
    const { uniforms: u } = this;
    const coat = COATS[made.id];
    this.coat = made.id;
    u.uBody.value?.dispose(); u.uHead.value?.dispose();
    u.uBody.value = this.volume(made.body, BOXES.body.n);
    u.uHead.value = this.volume(made.head, BOXES.head.n);
    const set = (name, h) => u[name].value.setHex(h);
    set('uLeather', coat.leather); set('uRim', coat.rim); set('uPads', coat.pads); set('uEar', coat.ear); set('uWhisker', coat.whiskers); set('uTuft', coat.tuft ?? 0xe9ddce);
    set('uIris', coat.eyes[0]); set('uIris2', coat.eyes[1]); set('uIris3', coat.eyes[2]);
  }

  /** As he was made: standing square. */
  rest() {
    for (const bone of this.bones) bone.matrixWorld.makeTranslation(...bone.rest);
    this.settle();
  }

  /** Stood as `solve` (pose.js) has him: a place and a turn for each bone. */
  pose(solved) {
    const { THREE } = this;
    this.scratch ??= { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(1, 1, 1) };
    const { p, q, s } = this.scratch;
    this.bones.forEach((bone, i) => {
      const one = solved[i];
      bone.matrixWorld.compose(p.set(...one.at), q.set(...one.turn), s);
    });
    this.settle();
  }

  /** The head's own things follow its bone. */
  settle() {
    const m = this.bones[BONE.head].matrixWorld;
    const r = restOf('head');
    this.head.matrix.copy(m).multiply(new this.THREE.Matrix4().makeTranslation(HEAD_AT[0] - r[0], HEAD_AT[1] - r[1], HEAD_AT[2] - r[2]));
    this.head.matrixWorldNeedsUpdate = true;
    ['earL', 'earR'].forEach((name, i) => { this.tufts[i].matrix.copy(this.bones[BONE[name]].matrixWorld); this.tufts[i].matrixWorldNeedsUpdate = true; });
  }
}

// ------------------------------------------------------------------ what is his

const rounded = (THREE, w, d, r) => {
  const s = new THREE.Shape(); const [x, y] = [w / 2, d / 2];
  s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.quadraticCurveTo(x, -y, x, -y + r); s.lineTo(x, y - r); s.quadraticCurveTo(x, y, x - r, y); s.lineTo(-x + r, y); s.quadraticCurveTo(-x, y, -x, y - r); s.lineTo(-x, -y + r); s.quadraticCurveTo(-x, -y, -x + r, -y);
  return s;
};
/** A soft shade on the floor under a thing that stays put: `w` by `d` metres, as dark as `dark`. */
function makeUnder(THREE, w, d, dark, square = 0) {
  const n = 48; const data = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j += 1) for (let i = 0; i < n; i += 1) {
    const [x, y] = [Math.abs((i + 0.5) / n * 2 - 1), Math.abs((j + 0.5) / n * 2 - 1)];
    const far = square ? (x ** 6 + y ** 6) ** (1 / 6) : Math.hypot(x, y); const t = Math.max(0, Math.min(1, (1 - far) / (square ? 0.24 : 0.42)));
    data[(j * n + i) * 4 + 3] = 255 * t * t * (3 - 2 * t);
  }
  const map = new THREE.DataTexture(data, n, n); map.magFilter = THREE.LinearFilter; map.needsUpdate = true;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map, color: 0x000000, transparent: true, opacity: dark, depthWrite: false }));
  mesh.position.y = 0.0006; mesh.renderOrder = -2;
  return mesh;
}
/** His bowl: glazed, his name round it, and as much food in it as there is. */
function makeBowl(THREE) {
  const root = new THREE.Group();
  const V = (x, y) => new THREE.Vector2(x, y);
  const glaze = new THREE.MeshPhysicalMaterial({ color: 0xf2ede2, roughness: 0.28, clearcoat: 0.7, clearcoatRoughness: 0.2 });
  const bowl = new THREE.Mesh(new THREE.LatheGeometry([V(0, 0.004), V(0.056, 0.004), V(0.06, 0.0015), V(0.068, 0.0015), V(0.071, 0.005), V(0.0655, 0.034), V(0.0645, 0.038), V(0.0615, 0.0385), V(0.0595, 0.036), V(0.054, 0.016), V(0.046, 0.011), V(0, 0.0105)], 56), glaze);
  const canvas = Object.assign(document.createElement('canvas'), { width: 1024, height: 64 });
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4;
  const paint = () => {
    const g = canvas.getContext('2d'); g.clearRect(0, 0, 1024, 64); g.fillStyle = '#3d4f7c'; g.font = '700 44px Atkinson, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const x of [256, 768]) g.fillText('MOGSWORTH', x, 34, 400);
    texture.needsUpdate = true;
  };
  paint();
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0672, 0.07, 0.019, 64, 1, true), new THREE.MeshStandardMaterial({ map: texture, transparent: true, roughness: 0.35 }));
  band.position.y = 0.0185;
  const most = 120; const kibble = new THREE.InstancedMesh(new THREE.SphereGeometry(0.0058, 7, 5).scale(1, 0.55, 1), new THREE.MeshStandardMaterial({ color: 0x8a5a33, roughness: 0.8 }), most);
  const m = new THREE.Matrix4(); const q = new THREE.Quaternion(); const rand = seeded(17); const one = new THREE.Vector3(1, 1, 1);
  for (let i = 0; i < most; i += 1) {
    const layer = i / most; const a = rand() * 6.283; const far = Math.sqrt(rand()) * (0.041 + 0.012 * layer);
    q.setFromEuler(new THREE.Euler((rand() - 0.5) * 1.6, rand() * 6, (rand() - 0.5) * 1.6));
    kibble.setMatrixAt(i, m.compose(new THREE.Vector3(Math.cos(a) * far, 0.0135 + layer * 0.02 * (1.15 - far * 9), Math.sin(a) * far), q, one));
  }
  root.add(bowl, band, kibble, makeUnder(THREE, 0.2, 0.2, 0.5));
  for (const o of [bowl, kibble]) o.receiveShadow = true;
  return { root, paint, fill: (share) => { kibble.count = Math.round(most * Math.max(0, Math.min(1, share))); } };
}
/** His tray: litter raked by whoever was in it last, and what he has left there half buried. */
function makeTray(THREE) {
  const root = new THREE.Group(); const [w, d, high] = [0.42, 0.32, 0.075];
  const plastic = new THREE.MeshStandardMaterial({ color: 0x5f7b78, roughness: 0.55 });
  const wall = rounded(THREE, w, d, 0.05); wall.holes.push(rounded(THREE, w - 0.016, d - 0.016, 0.043));
  const rim = rounded(THREE, w + 0.022, d + 0.022, 0.06); rim.holes.push(rounded(THREE, w - 0.012, d - 0.012, 0.045));
  const flat = (shape, depth, y) => { const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 8 }); g.rotateX(-Math.PI / 2); g.translate(0, y, 0); const mesh = new THREE.Mesh(g, plastic); mesh.receiveShadow = true; return mesh; };
  root.add(makeUnder(THREE, w + 0.13, d + 0.13, 0.5, 1), flat(wall, high, 0), flat(rim, 0.006, high), flat(rounded(THREE, w - 0.01, d - 0.01, 0.045), 0.004, 0.001));
  const nx = 64; const nz = 48; const g = new THREE.PlaneGeometry(w - 0.017, d - 0.017, nx, nz); g.rotateX(-Math.PI / 2);
  const rand = seeded(29); const colour = new Float32Array(g.attributes.position.count * 3); const p = g.attributes.position;
  // Kept inside the tray's rounded corners.
  const inside = (x, z, spare) => { const [a, b, r] = [w / 2 - 0.0085 - spare, d / 2 - 0.0085 - spare, 0.043]; const [u, v] = [Math.abs(x) - (a - r), Math.abs(z) - (b - r)]; const far = Math.hypot(Math.max(u, 0), Math.max(v, 0)); const k = far > r ? r / far : 1; return [Math.sign(x) * (u > 0 && v > 0 ? a - r + u * k : Math.min(Math.abs(x), a)), Math.sign(z) * (u > 0 && v > 0 ? b - r + v * k : Math.min(Math.abs(z), b))]; };
  for (let i = 0; i < p.count; i += 1) {
    const [x, z] = inside(p.getX(i), p.getZ(i), 0); p.setX(i, x); p.setZ(i, z); const near = Math.min(1, Math.min(w / 2 - Math.abs(x), d / 2 - Math.abs(z)) / 0.03);
    p.setY(i, 0.034 + 0.006 * Math.sin(x * 38 + Math.sin(z * 25) * 1.4) * Math.cos(z * 30) * near + 0.0022 * rand());
    const v = 0.62 + 0.3 * rand(); colour.set([v * 0.96, v * 0.93, v * 0.86], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colour, 3)); g.computeVertexNormals();
  const litter = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })); litter.receiveShadow = true; root.add(litter);
  const grains = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.0024, 0), new THREE.MeshStandardMaterial({ color: 0xd9d2c2, roughness: 1 }), 700);
  const m = new THREE.Matrix4(); const c = new THREE.Color();
  for (let i = 0; i < 700; i += 1) { const [x, z] = inside((rand() - 0.5) * (w - 0.03), (rand() - 0.5) * (d - 0.03), 0.004); m.makeRotationY(rand() * 6); m.setPosition(x, 0.036 + 0.005 * rand(), z); grains.setMatrixAt(i, m); grains.setColorAt(i, c.setScalar(0.65 + 0.45 * rand())); }
  grains.receiveShadow = true; root.add(grains);
  const left = [0, 1, 2, 3].map((i) => { const one = makeLeft(THREE, i % 2 ? 'clump' : 'poo', i + 3); one.position.set([-0.09, 0.08, 0.11, -0.04][i], 0.034, [0.05, -0.05, 0.07, -0.08][i]); one.rotation.y = i * 2; root.add(one); return one; });
  return { root, used: (n) => left.forEach((one, i) => { one.visible = i < n; }) };
}
/** What he leaves. */
function makeLeft(THREE, kind, seed = 1) {
  const root = new THREE.Group(); const rand = seeded(seed * 71);
  if (kind === 'poo') {
    const brown = makeLeft.brown ??= new THREE.MeshStandardMaterial({ color: 0x3f2817, roughness: 0.62 });
    for (let i = 0; i < 3; i += 1) {
      const long = 0.034 - i * 0.006; const a = i * 1.1 + rand() * 0.8; const y = 0.0085 + (i === 2 ? 0.008 : 0);
      // The third lies on the other two, near their middle.
      const out = i === 1 ? 1 : i === 2 ? 0.4 : 0; const at = [Math.cos(a * 1.9) * 0.012 * out, y, Math.sin(a * 1.9) * 0.013 * out]; const pts = [-1, -0.4, 0.3, 1].map((t) => new THREE.Vector3(at[0] + Math.cos(a) * long * t * 0.5, at[1] + 0.002 * t * t, at[2] + Math.sin(a) * long * t * 0.5 + 0.004 * t * t));
      const curve = new THREE.CatmullRomCurve3(pts); const g = new THREE.TubeGeometry(curve, 18, 0.0082, 9);
      // Tapered at its ends, and lumpy.
      const p = g.attributes.position; for (let k = 0; k < p.count; k += 1) { const t = Math.floor(k / 10) / 18; const c = curve.getPointAt(Math.min(1, t)); const s = Math.sqrt(Math.max(0.0004, Math.sin(Math.PI * Math.min(0.999, Math.max(0.001, t))))) * (0.9 + 0.16 * Math.sin(t * 23 + i)); p.setXYZ(k, c.x + (p.getX(k) - c.x) * s, c.y + (p.getY(k) - c.y) * s, c.z + (p.getZ(k) - c.z) * s); }
      g.computeVertexNormals(); const mesh = new THREE.Mesh(g, brown); mesh.castShadow = true; mesh.receiveShadow = true; root.add(mesh);
    }
  } else if (kind === 'clump') {
    const g = new THREE.IcosahedronGeometry(0.02, 2); const p = g.attributes.position; for (let k = 0; k < p.count; k += 1) { const v = 1 + 0.16 * Math.sin(p.getX(k) * 420) * Math.cos(p.getZ(k) * 390); p.setXYZ(k, p.getX(k) * v * 1.2, p.getY(k) * 0.36 * v, p.getZ(k) * v); } g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, makeLeft.damp ??= new THREE.MeshStandardMaterial({ color: 0x9a8c6c, roughness: 0.95 })); mesh.castShadow = true; mesh.receiveShadow = true; root.add(mesh);
  } else {
    const shape = new THREE.Shape(); for (let i = 0; i <= 40; i += 1) { const a = (i / 40) * Math.PI * 2; const f = 0.062 + 0.012 * Math.sin(a * 3 + seed) + 0.007 * Math.sin(a * 5 + 2 * seed); shape[i ? 'lineTo' : 'moveTo'](Math.cos(a) * f * 1.25, Math.sin(a) * f); }
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), makeLeft.puddle ??= new THREE.MeshPhysicalMaterial({ color: 0xd9bf52, transparent: true, opacity: 0.42, roughness: 0.06, clearcoat: 1, depthWrite: false })); mesh.position.y = 0.0025; mesh.renderOrder = 1; root.add(mesh);
  }
  return root;
}
/** A cup, for him to push off. */
function makeCup(THREE) {
  const root = new THREE.Group(); const V = (x, y) => new THREE.Vector2(x, y); const glaze = new THREE.MeshPhysicalMaterial({ color: 0xc8553d, roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.15 });
  const mug = new THREE.Mesh(new THREE.LatheGeometry([V(0, 0.001), V(0.028, 0.001), V(0.032, 0.005), V(0.036, 0.03), V(0.0375, 0.078), V(0.036, 0.0805), V(0.0345, 0.078), V(0.033, 0.03), V(0.029, 0.007), V(0, 0.006)], 44), glaze);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.02, 0.0044, 10, 28, Math.PI * 1.08), glaze); handle.rotation.z = -Math.PI / 2 - 0.12; handle.position.set(0.036, 0.042, 0);
  for (const o of [mug, handle]) { o.castShadow = true; o.receiveShadow = true; root.add(o); }
  // Its middle, for it to turn about as it falls.
  for (const o of [mug, handle]) o.position.y -= 0.04;
  return root;
}
/** A bunch of feathers with a bell, on a string. */
function makeFeather(THREE) {
  const root = new THREE.Group(); const canvas = Object.assign(document.createElement('canvas'), { width: 128, height: 512 }); const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  const paint = () => {
    const g = canvas.getContext('2d'); g.clearRect(0, 0, 128, 512); const rand = seeded(5);
    for (let i = 0; i < 520; i += 1) { const y = 30 + 440 * rand(); const t = (y - 30) / 440; const wide = 58 * Math.sin(Math.PI * Math.min(1, 0.1 + t * 0.92)) ** 0.7; const side = rand() < 0.5 ? -1 : 1; g.strokeStyle = `rgba(255,255,255,${0.35 + 0.4 * rand()})`; g.lineWidth = 1.6; g.beginPath(); g.moveTo(64, y); g.quadraticCurveTo(64 + side * wide * 0.6, y - 12, 64 + side * wide * (0.75 + 0.3 * rand()), y - 34 - 20 * rand()); g.stroke(); }
    g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.moveTo(64, 10); g.lineTo(64, 508); g.stroke(); texture.needsUpdate = true;
  };
  paint();
  [0x8b5cf6, 0x35b8a6, 0xf2a03d].forEach((colour, i) => {
    const g = new THREE.PlaneGeometry(0.03, 0.1, 2, 10); g.translate(0, 0.05, 0); const p = g.attributes.position; for (let k = 0; k < p.count; k += 1) { const y = p.getY(k); p.setZ(k, y * y * 4.2 + Math.abs(p.getX(k)) * 0.25); } g.rotateX(Math.PI / 2 + 0.25); g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: texture, color: colour, side: THREE.DoubleSide, transparent: true, alphaTest: 0.25, roughness: 0.7 })); mesh.rotation.y = (i - 1) * 0.75; mesh.castShadow = true; root.add(mesh);
  });
  const bell = new THREE.Mesh(new THREE.SphereGeometry(0.0085, 18, 12), new THREE.MeshStandardMaterial({ color: 0xe6bf5a, metalness: 0.9, roughness: 0.25 })); bell.castShadow = true; root.add(bell);
  return { root, paint };
}

/** Everything of his in the room, about the place he was let in: its origin on the floor there, +z towards the phone. */
export class CatSet {
  constructor(THREE, made) {
    this.THREE = THREE; this.root = new THREE.Group(); this.cat = new CatDrawing(THREE, made); this.bowl = makeBowl(THREE); this.tray = makeTray(THREE); this.cup = makeCup(THREE); this.feather = makeFeather(THREE);
    this.mess = []; this.solved = null; this.time = 0;
    this.sun = new THREE.DirectionalLight(0xfff2e0, 2.2); this.sun.castShadow = true; this.sun.shadow.mapSize.set(1024, 1024); this.sun.shadow.radius = 5; Object.assign(this.sun.shadow.camera, { left: -0.55, right: 0.55, top: 0.55, bottom: -0.55, near: 0.4, far: 3.4 }); this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.004;
    this.sky = new THREE.HemisphereLight(0xe6ebf5, 0x9a8068, 1.1);
    const shade = new THREE.ShadowMaterial({ opacity: 0.34 }); this.floor = new THREE.Mesh(new THREE.CircleGeometry(3, 40).rotateX(-Math.PI / 2), shade); this.floor.position.y = 0.0008; this.floor.receiveShadow = true; this.floor.renderOrder = -1;
    this.shelf = new THREE.Mesh(new THREE.BufferGeometry(), shade); this.shelf.receiveShadow = true; this.shelf.visible = false; this.shelf.renderOrder = -1;
    const string = new THREE.BufferGeometry(); string.setAttribute('position', new THREE.BufferAttribute(new Float32Array(33 * 3), 3)); this.string = new THREE.Line(string, new THREE.LineBasicMaterial({ color: 0xf4efe4, transparent: true, opacity: 0.8 })); this.string.frustumCulled = false;
    this.cupShade = makeUnder(THREE, 0.13, 0.13, 0.45);
    this.root.add(this.cupShade, this.cat.root, this.bowl.root, this.tray.root, this.cup, this.feather.root, this.string, this.floor, this.shelf, this.sun, this.sun.target, this.sky); this.cup.visible = false; this.feather.root.visible = false; this.string.visible = false;
  }
  repaint() { this.bowl.paint(); this.feather.paint(); }

  /** A shadow falls on the top he is on, or has his paws on: `outline` as his room has it. */
  setTop(top) {
    if (this.top === top) return; this.top = top; this.shelf.visible = Boolean(top); if (!top) return;
    const { THREE } = this; const shape = new THREE.Shape(top.outline.map(([x, z]) => new THREE.Vector2(x, -z))); this.shelf.geometry.dispose(); this.shelf.geometry = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2); this.shelf.position.y = top.y + 0.0012;
  }

  /** `life` his life, `pose` from Moves, `eye` the camera in the set's own axes, `wand` where the string is held. */
  update(dt, { life, pose, eye, wand = null }) {
    this.time += dt; const { cat, THREE } = this; this.pose = pose; this.solved = solve(pose); cat.pose(this.solved); cat.root.position.set(...life.at); cat.root.rotation.y = life.heading;
    const far = Math.hypot(eye[0] - life.at[0], eye[1] - life.at[1] - 0.15, eye[2] - life.at[2]); cat.layers(far); this.far = far;
    // His pupils: wide at play and in alarm, narrow at rest.
    const wide = life.name === 'hunt' || life.upset > 0 ? 0.85 : life.purring > 0.3 ? 0.5 : 0.36; const u = cat.uniforms.uPupil; u.value += (wide - u.value) * Math.min(1, dt * 3);
    this.sun.target.position.set(life.at[0], life.at[1] + 0.1, life.at[2]); this.sun.position.set(life.at[0] + 0.55, life.at[1] + 1.75, life.at[2] + 0.75);
    this.root.updateMatrixWorld(); const way = (this.way ??= new THREE.Vector3()).set(0.55, 1.65, 0.75).normalize().transformDirection(this.root.matrixWorld); cat.uniforms.uSunAt.value.copy(way);
    this.bowl.fill(life.bowl / 5); this.tray.used(life.tray);
    while (this.mess.length > life.mess.length || this.mess.some((m, i) => m.userData.of !== life.mess[i])) this.mess.pop().removeFromParent();
    for (let i = this.mess.length; i < life.mess.length; i += 1) { const m = life.mess[i]; const one = makeLeft(THREE, m.kind === 'poo' ? 'poo' : 'puddle', i + 1); one.position.set(...m.at); one.rotation.y = m.turn ?? 0; one.userData.of = m; this.root.add(one); this.mess.push(one); }
    this.moveCup(dt, life.room.cup); this.moveFeather(dt, life.toy, wand);
    const top = life.on ?? (life.act === 'paws' ? life.room.tops.find((t) => Math.abs(t.y - life.detail.y) < 1e-6) : null) ?? (life.room.cup && !life.room.cup.fallen ? life.room.tops.find((t) => t.id === life.room.cup.top) : null) ?? null; this.setTop(top);
    // His shadow falls on what he is on, not on the floor under it as well.
    this.floor.visible = !life.on;
  }

  moveCup(dt, cup) {
    this.cup.visible = Boolean(cup); this.cupShade.visible = Boolean(cup) && !cup.fallen; if (!cup) return; const c = this.cup;
    this.cupShade.position.set(cup.at[0], cup.at[1] + 0.0016, cup.at[2]);
    if (!cup.fallen) { this.fall = null; c.position.set(cup.at[0], cup.at[1] + 0.04, cup.at[2]); c.quaternion.identity(); c.rotation.y = cup.turn ?? 0.6; return; }
    const f = this.fall ??= { v: [cup.out[0] * 0.42, 0, cup.out[1] * 0.42], spin: 7, bounces: 0, tilt: 0, still: false };
    if (f.still) return; const step = Math.min(dt, 0.05); f.v[1] -= 9.8 * step; c.position.x += f.v[0] * step; c.position.y += f.v[1] * step; c.position.z += f.v[2] * step; f.tilt += f.spin * step;
    const low = f.bounces ? 0.0385 : 0.04;
    if (c.position.y < low) { c.position.y = low; const hard = -f.v[1]; this.heard = { kind: 'clatter', loud: Math.min(1, hard / 3.5) }; f.bounces += 1; f.v = [f.v[0] * 0.62, hard > 0.5 ? hard * 0.32 : 0, f.v[2] * 0.62]; f.spin = f.bounces === 1 ? 5 : f.spin * 0.4; if (f.bounces > 4 || hard < 0.35) { f.still = true; } }
    const lie = f.still ? Math.PI / 2 : f.tilt; const axis = (this.axis ??= new this.THREE.Vector3()).set(cup.out[1], 0, -cup.out[0]); c.quaternion.setFromAxisAngle(axis, f.bounces > 1 || f.still ? Math.PI / 2 : lie);
  }

  moveFeather(dt, toy, wand) {
    const shown = Boolean(toy); this.feather.root.visible = shown; this.string.visible = shown && Boolean(wand); if (!shown) return;
    const f = this.feather.root; const was = this.toyAt ?? toy.at; const v = [0, 1, 2].map((i) => (toy.at[i] - was[i]) / Math.max(dt, 0.001)); this.toyAt = [...toy.at]; f.position.set(...toy.at);
    const fast = Math.hypot(v[0], v[2]); if (fast > 0.05) { const to = Math.atan2(-v[0], -v[2]); f.rotation.y += Math.atan2(Math.sin(to - f.rotation.y), Math.cos(to - f.rotation.y)) * Math.min(1, dt * 7); } f.rotation.z = 0.18 * Math.sin(this.time * 9) * Math.min(1, fast * 2);
    if (wand) { const p = this.string.geometry.attributes.position; for (let i = 0; i <= 32; i += 1) { const t = i / 32; const sag = 0.09 * Math.sin(Math.PI * t); p.setXYZ(i, wand[0] + (toy.at[0] - wand[0]) * t, wand[1] + (toy.at[1] - wand[1]) * t - sag, wand[2] + (toy.at[2] - wand[2]) * t); } p.needsUpdate = true; }
  }

  /** Parts of him in the set's axes, for a hand to find: `{ where, at, r }`. */
  parts(life) {
    if (!this.solved) return []; const c = Math.cos(life.heading); const s = Math.sin(life.heading); const put = (p) => [life.at[0] + p[0] * c + p[2] * s, life.at[1] + p[1], life.at[2] - p[0] * s + p[2] * c];
    const of = (name, off) => { const b = this.solved[BONE[name]]; return put(add(b.at, turn(b.turn, off))); };
    return [{ where: 'head', at: of('head', [0, 0.012, 0.03]), r: 0.055 }, { where: 'back', at: of('neck', [0, 0, 0]), r: 0.055 }, { where: 'back', at: of('chest', [0, 0, 0]), r: 0.066 }, { where: 'back', at: of('thorax', [0, 0, 0]), r: 0.068 }, { where: 'back', at: of('pelvis', [0, 0, 0.02]), r: 0.066 }, { where: 'belly', at: of('thorax', [0, -0.055, 0]), r: 0.045 }, { where: 'tail', at: of('tail3', [0, 0, 0]), r: 0.035 }, { where: 'tail', at: of('tail6', [0, 0, 0]), r: 0.035 }];
  }

  /** `run` with him, his things and one of each thing he may leave shown ahead of the camera; everything as it was afterwards. */
  ahead(scene, camera, run) {
    const { THREE, root } = this;
    const spare = ['poo', 'clump', 'puddle'].map((k) => makeLeft(THREE, k));
    const was = { visible: root.visible, at: root.position.clone() };
    const hidden = [];
    const culled = [];
    root.add(...spare);
    root.visible = true;
    root.traverse((o) => {
      if (!o.visible) { hidden.push(o); o.visible = true; }
      if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; }
    });
    root.position.copy(camera.getWorldPosition(new THREE.Vector3())).addScaledVector(camera.getWorldDirection(new THREE.Vector3()), 1.2);
    this.shelf.geometry.dispose();
    this.shelf.geometry = this.floor.geometry.clone();
    try {
      run();
    } finally {
      for (const o of hidden) o.visible = false;
      for (const o of culled) o.frustumCulled = true;
      for (const o of spare) o.removeFromParent();
      root.position.copy(was.at);
      root.visible = was.visible;
      this.top = undefined;
    }
  }

  /**
   * Every program compiled with the page alive, then everything drawn, so that
   * nothing is made ready when he comes in. Drawn three times: a shadow's
   * shaders go by the lights of the frame before, so once without his lights,
   * then with them twice, as the frames when he comes in go.
   */
  async warmUp(renderer, scene, camera) {
    await compiled(renderer, () => this.ahead(scene, camera, () => renderer.compile(scene, camera)));
    this.ahead(scene, camera, () => {
      this.root.visible = false;
      renderer.render(scene, camera);
      this.root.visible = true;
      renderer.render(scene, camera);
      renderer.render(scene, camera);
    });
    renderer.clear();
  }
}

// ------------------------------------------------------------------ what is heard

export class CatSounds {
  constructor() { this.on = true; this.context = null; this.made = null; this.rand = seeded(41); }
  /** The samples the maker made. */
  give(made) { this.made = made; }
  wake() {
    if (!this.context) {
      const Kind = window.AudioContext ?? window.webkitAudioContext; if (!Kind) return; const c = this.context = new Kind(); try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* As it is. */ }
      this.out = c.createDynamicsCompressor(); this.main = c.createGain(); this.main.gain.value = this.on ? 0.9 : 0; this.main.connect(this.out).connect(c.destination);
      this.air = c.createBuffer(1, c.sampleRate, c.sampleRate); const d = this.air.getChannelData(0); for (let i = 0; i < d.length; i += 1) d[i] = this.rand() * 2 - 1;
      const load = (samples) => { const b = c.createBuffer(1, samples.length, this.made.rate); b.copyToChannel(samples, 0); return b; };
      if (this.made) { this.calls = Object.fromEntries(Object.entries(this.made.calls).map(([k, list]) => [k, list.map(load)])); this.hissing = load(this.made.hiss); this.purring = load(this.made.purr); }
    }
    if (this.context.state === 'suspended') this.context.resume();
  }
  setOn(on) { this.on = on; if (this.main) this.main.gain.setTargetAtTime(on ? 0.9 : 0, this.context.currentTime, 0.05); }
  /** Where he is, from the phone: `aside` -1 (left) to 1, `far` in metres. */
  place(aside, far) { this.aside = Math.max(-1, Math.min(1, aside)); this.near = Math.min(1.25, 0.95 / Math.max(0.55, far)); if (this.purr) { const t = this.context.currentTime; this.purr.pan.pan.setTargetAtTime(this.aside * 0.7, t, 0.1); } }
  voice(buffer, loud = 1, rate = 1, loop = false) {
    const c = this.context; if (!c || !buffer) return null; const source = c.createBufferSource(); source.buffer = buffer; source.playbackRate.value = rate; source.loop = loop; const gain = c.createGain(); gain.gain.value = loud * (this.near ?? 1); const pan = c.createStereoPanner(); pan.pan.value = (this.aside ?? 0) * 0.7; source.connect(gain).connect(pan).connect(this.main); source.start(); return { source, gain, pan };
  }
  call(kind) { const list = this.calls?.[kind]; if (list) this.voice(list[Math.floor(this.rand() * list.length) % list.length], kind === 'trill' || kind === 'mew' ? 0.42 : 0.6); }
  hiss() { this.voice(this.hissing, 0.6); }
  /** His purr, as loud as he is pleased (0 to 1). */
  purrs(much) {
    if (!this.context || !this.purring) return; if (much > 0.02 && !this.purr) { this.purr = this.voice(this.purring, 0, 1, true); }
    if (this.purr) { const t = this.context.currentTime; this.purr.gain.gain.setTargetAtTime(much * 0.75 * (this.near ?? 1), t, 0.12); if (much <= 0.02) { const p = this.purr; this.purr = null; p.gain.gain.setTargetAtTime(0, t, 0.1); p.source.stop(t + 0.6); } }
  }
  /** Noise through a band: `from` to `to` Hz, for `seconds`. */
  brush(from, to, seconds, loud, sharp = 1.2, after = 0) {
    const c = this.context; if (!c) return; const t = c.currentTime + after; const s = c.createBufferSource(); s.buffer = this.air; s.loop = true; const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = sharp; f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + seconds); const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(loud * (this.near ?? 1), t + Math.min(0.012, seconds / 4)); g.gain.exponentialRampToValueAtTime(0.0001, t + seconds); const pan = c.createStereoPanner(); pan.pan.value = (this.aside ?? 0) * 0.7; s.connect(f).connect(g).connect(pan).connect(this.main); s.start(t, this.rand()); s.stop(t + seconds + 0.02);
  }
  tone(hz, seconds, loud, after = 0, to = hz, type = 'sine') { const c = this.context; if (!c) return; const t = c.currentTime + after; const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(hz, t); if (to !== hz) o.frequency.exponentialRampToValueAtTime(to, t + seconds); const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(loud, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + seconds); o.connect(g).connect(this.main); o.start(t); o.stop(t + seconds + 0.02); }
  hear(news) {
    if (!this.context) return; const { kind } = news; const r = this.rand;
    if (kind === 'call') this.call(news.call); else if (kind === 'hiss') this.hiss();
    else if (kind === 'crunch') { for (let i = 0; i < 3; i += 1) this.brush(1700 + 900 * r(), 900, 0.035, 0.22, 2.2, i * 0.045 + 0.02 * r()); }
    else if (kind === 'dig') this.brush(2600, 1500, 0.2, 0.2, 0.7);
    else if (kind === 'scratch') { for (let i = 0; i < 7; i += 1) this.brush(3300 + 700 * r(), 2300, 0.03, 0.17, 3, i * 0.026); }
    else if (kind === 'jump') this.brush(420, 900, 0.16, 0.08, 0.8); else if (kind === 'land') { this.tone(105, 0.12, 0.2 + 0.2 * Math.max(0, news.hard), 0, 58); this.brush(600, 200, 0.08, 0.14); }
    else if (kind === 'tap') { this.tone(1900, 0.07, 0.05); this.brush(1100, 700, 0.09, 0.05); }
    else if (kind === 'clatter') { for (const [hz, l] of [[1460, 0.2], [2380, 0.13], [3910, 0.08], [890, 0.12]]) this.tone(hz * (0.97 + 0.06 * r()), 0.16 + 0.1 * r(), l * news.loud); this.brush(3200, 1500, 0.05, 0.3 * news.loud); }
    else if (kind === 'went') { if (news.what === 'pee') { for (let i = 0; i < 16; i += 1) this.brush(1500 + 900 * r(), 1300, 0.07, 0.05, 2, i * 0.05); } else for (let i = 0; i < 2; i += 1) this.tone(230, 0.07, 0.12, i * 0.22, 120); }
    else if (kind === 'filled') { for (let i = 0; i < 26; i += 1) this.tone(1500 + 2400 * r(), 0.03, 0.035, i * 0.022 + 0.03 * r()); this.brush(3000, 1800, 0.55, 0.1, 0.6); }
    else if (kind === 'cleaned') { for (let i = 0; i < 3; i += 1) this.brush(1900, 3300, 0.2, 0.13, 0.8, i * 0.19); this.tone(1318, 0.5, 0.05, 0.6); this.tone(1760, 0.6, 0.05, 0.7); }
    else if (kind === 'bell') this.tone(3520 + 300 * r(), 0.25, 0.025);
  }
  rest() { this.purrs(0); }
}
