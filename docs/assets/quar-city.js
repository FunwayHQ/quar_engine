/**
 * What the two cities in miniature share in how they are drawn: pieces and
 * lights, the mirror in the water or the wet streets, the dusk over the view,
 * the shade under the block, the outline to aim with, and being made ready and
 * pictured behind the start screen. What each city is made of is its own.
 */

import { compiled } from './quar-compile.js?v=4f7750d627';

export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const mix3 = (a, b, t) => a.map((v, k) => lerp(v, b[k], t));

/** What stands in the mirror is on this layer as well. */
export const MIRRORED = 1;

/**
 * A city, drawn. Everything is in its plan's axes and metres, under `root`,
 * which the page puts down, turns and sizes; `world` holds the dusk that falls
 * over the view. A city gives:
 *
 * - `look`: `ahead`, where it stands before the camera while it is made ready;
 *   `shadows`, their box from the sun: `{ half, from, to, off }`; `mirror`,
 *   the share of the view its mirror is drawn at, with full detail and less;
 * - `mirrorAt()`: how high its mirror lies;
 * - `update(dt, { camera, renderer, scene })`: everything as it is now;
 * - `atItsMost()`: for the making ready, all of it called for at once; returns
 *   what puts it back.
 */
export class CityDrawing {
  constructor(THREE, { name, plan, city, detail, look }) {
    Object.assign(this, { THREE, plan, city, detail, look });
    this.root = new THREE.Group();
    this.root.name = name;
    this.world = new THREE.Group();
    this.world.name = `${name}-dusk`;
    this.time = 0;
    this.materials = {};
    this.mirrors = [0, 1].map(() => {
      const target = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, samples: 0 });
      target.texture.generateMipmaps = false;
      return { target, matrix: new THREE.Matrix4(), camera: new THREE.PerspectiveCamera() };
    });
  }

  atItsMost() { return () => {}; }

  // --------------------------------------------------------------- pieces and lights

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

  addGlows(quad, material) {
    this.glows = new this.THREE.Mesh(quad, material);
    this.glows.name = 'glows';
    this.glows.frustumCulled = false;
    this.glows.renderOrder = 6;
    this.glows.layers.enable(MIRRORED);
    this.root.add(this.glows);
  }

  /** The sky and the sun, which shines on the middle of the city at `height`. */
  addLights({ height, radius }) {
    const { THREE, root } = this;
    this.sky = new THREE.HemisphereLight(0xffffff, 0x888888, 1);
    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.radius = radius;
    this.sky.layers.enable(MIRRORED);
    this.sun.layers.enable(MIRRORED);
    this.sun.target.position.set(0, height, 0);
    root.add(this.sky, this.sun, this.sun.target);
  }

  /** The shadows' box, as large as the city now is. */
  fitShadow() {
    const { sun, root } = this;
    const { half, from, to, off } = this.look.shadows;
    const s = root.getWorldScale(this.scaleNow ??= new this.THREE.Vector3()).x;
    if (this.shadowFor === s) return;
    this.shadowFor = s;
    const c = sun.shadow.camera;
    const r = half * s;
    Object.assign(c, { left: -r, right: r, top: r, bottom: -r, near: from * s, far: to * s });
    c.updateProjectionMatrix();
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = off * s;
  }

  sizeShadows(size) {
    const { shadow } = this.sun ?? {};
    if (!shadow || shadow.mapSize.x === size) return;
    shadow.mapSize.set(size, size);
    shadow.map?.dispose();
    shadow.map = null;
    this.shaded = null;
  }

  /**
   * Night over the camera's picture, `least` of it in the middle of the view.
   * Drawn among the solid things and first, so that the city is drawn over it:
   * a transparent veil comes after them, and took half the light out of its
   * own lit windows and lamps.
   */
  addDusk(ink, least) {
    const { THREE, uniforms } = this;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.dusk = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms, ...this.overTheView(),
      vertexShader: 'varying vec2 vAt; void main() { vAt = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `uniform float uDark; varying vec2 vAt; void main() { float edge = smoothstep(0.35, 1.5, length(vAt)); float a = uDark * (${least} + 0.24 * edge); gl_FragColor = vec4(vec3(${ink}) * a, a); }`,
    }));
    this.dusk.frustumCulled = false;
    this.dusk.renderOrder = -1000;
    this.world.add(this.dusk);
  }

  /** How something is drawn that lies over the camera's picture and under the city. */
  overTheView() {
    const { THREE } = this;
    return { transparent: false, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
  }

  /** The soft shade the block leaves on what it stands on; `wide` and `deep` are the plane's, in metres. */
  addShade(wide, deep, material) {
    const { THREE, root } = this;
    const plane = new THREE.PlaneGeometry(wide, deep);
    plane.rotateX(-Math.PI / 2);
    this.under = new THREE.Mesh(plane, new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 vAt; void main() { vAt = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      ...material,
    }));
    this.under.name = 'shade';
    this.under.position.y = 0.0006;
    this.under.renderOrder = -2;
    root.add(this.under);
  }

  // ---------------------------------------------------------------------- the mirror

  /** The city as its mirror has it, drawn into a picture for each eye. */
  drawMirror(renderer, scene, camera) {
    const { THREE, root } = this;
    const eyes = renderer.xr.isPresenting ? renderer.xr.getCamera().cameras : [camera];
    root.updateWorldMatrix(true, false);
    const plane = this.plane ??= { point: new THREE.Vector3(), normal: new THREE.Vector3(), at: new THREE.Vector3(), look: new THREE.Vector3(), up: new THREE.Vector3(), size: new THREE.Vector2() };
    plane.point.set(0, this.mirrorAt(), 0).applyMatrix4(root.matrixWorld);
    plane.normal.set(0, 1, 0).transformDirection(root.matrixWorld);
    renderer.getDrawingBufferSize(plane.size);
    const share = this.look.mirror[this.detail === 'full' ? 0 : 1];
    const kept = { target: renderer.getRenderTarget(), xr: renderer.xr.enabled, shadows: [renderer.shadowMap.autoUpdate, renderer.shadowMap.needsUpdate], alpha: renderer.getClearAlpha(), clear: renderer.autoClear };
    this.uniforms.uMirroring.value = 1;
    renderer.xr.enabled = false;
    // (Its camera sees only what is mirrored: shadows drawn for it would be of that alone.)
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = false;
    renderer.setClearAlpha(0);
    renderer.autoClear = true;
    const over = (v, isPoint) => { if (isPoint) v.sub(plane.point); v.addScaledVector(plane.normal, -2 * v.dot(plane.normal)); if (isPoint) v.add(plane.point); return v; };
    eyes.slice(0, 2).forEach((eye, k) => {
      const { target, matrix, camera: seen } = this.mirrors[k];
      const wide = Math.max(64, Math.round((plane.size.x / eyes.length) * share));
      const high = Math.max(64, Math.round(plane.size.y * share));
      if (target.width !== wide || target.height !== high) target.setSize(wide, high);
      eye.updateWorldMatrix?.(true, false);
      over(plane.at.setFromMatrixPosition(eye.matrixWorld), true);
      over(plane.look.set(0, 0, -1).transformDirection(eye.matrixWorld), false);
      over(plane.up.set(0, 1, 0).transformDirection(eye.matrixWorld), false);
      seen.position.copy(plane.at);
      seen.up.copy(plane.up);
      seen.lookAt(plane.at.clone().add(plane.look));
      seen.updateMatrixWorld(true);
      // Upside down and seen from below, right and left stand as they do above it.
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
    [renderer.shadowMap.autoUpdate, renderer.shadowMap.needsUpdate] = kept.shadows;
    renderer.setClearAlpha(kept.alpha);
    renderer.autoClear = kept.clear;
  }

  /** A mesh that shows the mirror, through `uniforms`: each eye of a headset has one of its own. */
  showsTheMirror(mesh, uniforms) {
    mesh.onBeforeRender = (renderer, scene, camera) => {
      const eyes = renderer.xr.isPresenting ? renderer.xr.getCamera().cameras : [];
      const { target, matrix } = this.mirrors[Math.max(0, eyes.indexOf(camera))] ?? this.mirrors[0];
      uniforms.uMirror.value = target.texture;
      uniforms.uMirrorMatrix.value = matrix;
      mesh.material.uniformsNeedUpdate = true;
    };
  }

  // --------------------------------------------------------------- places and sights

  toWorld(at) { this.root.updateWorldMatrix(true, false); return new this.THREE.Vector3(...at).applyMatrix4(this.root.matrixWorld); }

  /** A line of sight in the city's axes: `[origin, direction]`. */
  lineInCity(origin, direction) {
    const { THREE, root } = this;
    root.updateWorldMatrix(true, false);
    const inverse = new THREE.Matrix4().copy(root.matrixWorld).invert();
    return [new THREE.Vector3(...origin).applyMatrix4(inverse).toArray(), new THREE.Vector3(...direction).transformDirection(inverse).toArray()];
  }

  // --------------------------------------------------------- behind the start screen

  /** `run` with the city at `at`, upright and at its own size; then back where it was. */
  standing(scene, at, run) {
    const { root } = this;
    const kept = { parent: root.parent, visible: root.visible, position: root.position.clone(), turn: root.quaternion.clone(), scale: root.scale.clone() };
    try {
      if (!root.parent) scene.add(root);
      root.position.copy(at);
      root.quaternion.identity();
      root.scale.setScalar(1);
      root.visible = true;
      run();
    } finally {
      root.position.copy(kept.position);
      root.quaternion.copy(kept.turn);
      root.scale.copy(kept.scale);
      root.visible = kept.visible;
      if (!kept.parent) root.removeFromParent();
    }
  }

  /** `run` with the city ahead of the camera and all of it shown; everything as it was afterwards. */
  ahead(scene, camera, run) {
    const { root, world } = this;
    const had = world.parent;
    const hidden = [];
    const none = [];
    const back = this.atItsMost();
    camera.updateMatrixWorld();
    try {
      this.standing(scene, new this.THREE.Vector3(...this.look.ahead).applyMatrix4(camera.matrixWorld), () => {
        if (!had) scene.add(world);
        this.update(0, { camera });
        root.traverse((object) => {
          if (!object.visible) { hidden.push(object); object.visible = true; }
          if (object.isInstancedMesh && object.count === 0) { none.push(object); object.count = 1; }
        });
        this.dusk.visible = true;
        run();
      });
    } finally {
      for (const object of hidden) object.visible = false;
      for (const object of none) object.count = 0;
      back();
      if (!had) world.removeFromParent();
      this.dusk.visible = false;
      this.shaded = null;
    }
  }

  /** Every program compiled with the page alive, then everything drawn once, before anyone waits for it. `told(done, all)` as they come. */
  async warmUp(renderer, scene, camera, told) {
    await compiled(renderer, () => this.ahead(scene, camera, () => {
      renderer.compile(scene, camera);
      // What is mirrored is drawn into a picture of its own, with programs of its own.
      const seen = new Set();
      const kept = renderer.getRenderTarget();
      const { target, camera: mirror } = this.mirrors[0];
      renderer.setRenderTarget(target);
      this.root.traverse((object) => {
        if (!object.material || !object.layers.isEnabled(MIRRORED)) return;
        const key = `${object.material.uuid}${object.isInstancedMesh ? 'i' : ''}`;
        if (seen.has(key)) return;
        seen.add(key);
        renderer.compile(object, mirror, scene);
      });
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

  /**
   * The city drawn into a 2D canvas, for the start screen: from `from` towards
   * `to`, `across` degrees high for a square picture, the light `exposure`.
   */
  picture(canvas, renderer, scene, { from, to, across, exposure }) {
    const { THREE } = this;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const wide = Math.min(size.x, (size.y * canvas.width) / canvas.height);
    const high = (wide * canvas.height) / canvas.width;
    // The view is as wide as the picture wants, whatever the shape of the screen.
    const view = 2 * Math.atan(Math.tan((across * Math.PI) / 360) * (canvas.width / canvas.height));
    const camera = new THREE.PerspectiveCamera((2 * Math.atan((Math.tan(view / 2) * size.y) / wide) * 180) / Math.PI, size.x / size.y, 0.05, 10);
    camera.position.set(...from);
    camera.lookAt(...to);
    camera.updateMatrixWorld();
    const kept = renderer.toneMappingExposure;
    try {
      this.standing(scene, new THREE.Vector3(), () => {
        this.shaded = null;
        this.update(0, { camera, renderer, scene });
        this.dusk.visible = false;
        this.under.visible = false;
        renderer.toneMappingExposure = exposure;
        renderer.shadowMap.needsUpdate = true;
        renderer.render(scene, camera);
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(renderer.domElement, (size.x - wide) / 2, (size.y - high) / 2, wide, high, 0, 0, canvas.width, canvas.height);
      });
    } finally {
      renderer.toneMappingExposure = kept;
      this.under.visible = true;
      renderer.clear();
    }
  }

  /** After a lost graphics context has come back: the pictures come back by themselves, the shadows are drawn again. */
  repaint() { this.shaded = null; }
}

/**
 * Where a city will stand: its block's edge (`half`: half of it, { x, z }) and
 * some of its lines, `[line, half as wide, dashed]`, each line a list of
 * [x, z]; dashed where the ground is only taken to be there.
 */
export function groundMark(THREE, half, lines, { dashed = false, colour = 0xeef0ff } = {}) {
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
  const { x, z } = half;
  const edge = [];
  const push = (a, b) => { for (let k = 0; k < 40; k += 1) edge.push([lerp(a[0], b[0], k / 40), lerp(a[1], b[1], k / 40)]); };
  push([-x, z], [x, z]); push([x, z], [x, -z]); push([x, -z], [-x, -z]); push([-x, -z], [-x, z]);
  edge.push([-x, z]);
  ribbon(edge, 0.0036, dashed);
  for (const line of lines) ribbon(...line);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }));
  mesh.renderOrder = 3;
  return mesh;
}
