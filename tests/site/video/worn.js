/**
 * Lacelight's shoes drawn onto the feet of a photograph, for its video. Where
 * each shoe stands is worked out from a few points of the shoe that is in the
 * picture (its toe, its heel, its sides), the camera of a picture of feet on
 * the ground with them; what the trousers hide is cut out by hand and laid
 * over the new shoe, as the page does by itself on a phone. A page hands its
 * Three.js in.
 */
const RAD = Math.PI / 180;

/** The least squares of `off(p)` from `p`, by Levenberg and Marquardt, its slopes by small steps. */
export function fit(off, p, { turns = 200 } = {}) {
  const sum = (r) => r.reduce((s, v) => s + v * v, 0);
  let at = [...p], r = off(at), e = sum(r), damp = 1e-2;
  for (let k = 0; k < turns && damp < 1e12; k += 1) {
    const n = at.length;
    const J = at.map((v, j) => { const h = 1e-5 * Math.max(1, Math.abs(v)); const q = [...at]; q[j] += h; return off(q).map((x, i) => (x - r[i]) / h); });
    const A = J.map((a) => J.map((b) => a.reduce((s, v, i) => s + v * b[i], 0)));
    const g = J.map((a) => a.reduce((s, v, i) => s + v * r[i], 0));
    for (;;) {
      const M = A.map((row, i) => [...row.map((v, j) => (i === j ? v * (1 + damp) + 1e-12 : v)), -g[i]]);
      for (let i = 0; i < n; i += 1) {
        let best = i;
        for (let j = i + 1; j < n; j += 1) if (Math.abs(M[j][i]) > Math.abs(M[best][i])) best = j;
        [M[i], M[best]] = [M[best], M[i]];
        for (let j = 0; j < n; j += 1) if (j !== i) { const f = M[j][i] / M[i][i]; for (let c = i; c <= n; c += 1) M[j][c] -= f * M[i][c]; }
      }
      const next = at.map((v, i) => v + M[i][n] / M[i][i]);
      const s = off(next), f = sum(s);
      if (f < e) { const done = e - f < 1e-10 * e; [at, r, e] = [next, s, f]; damp = Math.max(1e-9, damp / 5); if (done) return { at, e }; break; }
      damp *= 6;
      if (damp > 1e12) break;
    }
  }
  return { at, e };
}

export class Feet {
  /** `one` a photograph's entry (shots-feet.mjs), `image` it, `light` what `prepareRenderer` gave for the renderer. */
  constructor(THREE, renderer, scene, one, image) {
    Object.assign(this, { THREE, renderer, scene, one, image });
    const [w, h] = [image.naturalWidth, image.naturalHeight];
    this.size = [w, h];
    this.camera = new THREE.PerspectiveCamera(one.fov, w / h, 0.05, 30);
    this.feet = { left: new THREE.Group(), right: new THREE.Group() };
    // The ground the feet stand on, for the shadow; the air under feet that hang has none.
    this.ground = new THREE.Group();
    scene.add(this.ground, this.feet.left, this.feet.right);
    this.place();
    // As it was, a maker's name on it painted over; and that with what sticks out from under the new shoes gone as well.
    this.before = this.mended(image, one.labels);
    this.picture = this.mended(this.before, one.mends);
    this.over = this.legs();
  }

  /** Where the camera is and each shoe, by the points given. */
  place() {
    const { THREE, one, camera, size: [w, h] } = this;
    const v = new THREE.Vector3(), turn = new THREE.Quaternion(), about = new THREE.Euler(0, 0, 0, 'YXZ');
    const seen = (point, position, way) => {
      v.set(...point).applyQuaternion(way).add(position).applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
      return [(v.x * 0.5 + 0.5) * w, (0.5 - v.y * 0.5) * h];
    };
    const names = Object.keys(one.shoes), given = names.flatMap((side) => one.shoes[side].at);
    const spot = new THREE.Vector3();
    const put = (p) => {
      let k = 0;
      if (one.ground) {
        const [high, down, roll] = p; k = 3;
        camera.position.set(0, high, 0);
        camera.quaternion.setFromEuler(about.set(-down * RAD, 0, roll * RAD, 'YXZ'));
      }
      camera.updateMatrixWorld(true);
      return names.map((side) => { const q = p.slice(k, k + given.length); k += one.shoes[side].at.length; return q; });
    };
    const poseOf = (q) => {
      // On the ground: x, z, which way it points, and how far its heel is off it. In the air: x, y, z, and its three turns.
      if (one.ground) { spot.set(q[0], 0, q[1]); turn.setFromEuler(about.set((q[3] ?? 0) * RAD, q[2] * RAD, 0, 'YXZ')); } else { spot.set(q[0], q[1], q[2]); turn.setFromEuler(about.set(q[4] * RAD, q[3] * RAD, q[5] * RAD, 'YXZ')); }
      // (About its toe, not its middle.)
      if (one.ground && q[3]) spot.add(v.set(0, 0, 0.1)).sub(v.set(0, 0, 0.1).applyEuler(about.set(q[3] * RAD, 0, 0, 'YXZ'))).setY(Math.sin(q[3] * RAD) * 0.1);
      return [spot, turn];
    };
    const start = [...(one.ground ?? []), ...given];
    const loose = [...(one.ground ? one.loose ?? [0.3, 6, 3] : []), ...names.flatMap((side) => one.shoes[side].loose ?? (one.ground ? [0.5, 0.5, 40, 0.01] : [0.3, 0.3, 0.3, 30, 30, 30]).slice(0, one.shoes[side].at.length))];
    const off = (p) => {
      const each = put(p), out = [];
      names.forEach((side, i) => {
        const [position, way] = poseOf(each[i]);
        for (const [x, y, z, u, t] of one.shoes[side].points) { const [a, b] = seen([x, y, z], position, way); out.push((a - u) / 20, (b - t) / 20); }
      });
      p.forEach((value, i) => out.push((value - start[i]) / loose[i]));
      return out;
    };
    const { at, e } = one.shoes[names[0]].points ? fit(off, start) : { at: start, e: 0 };
    this.fitted = { at: at.map((x) => Number(x.toFixed(4))), e };
    const each = put(at);
    names.forEach((side, i) => { const [position, way] = poseOf(each[i]); this.feet[side].position.copy(position); this.feet[side].quaternion.copy(way); this.feet[side].scale.fromArray([one.shoes[side].size ?? 1].flat().length === 3 ? one.shoes[side].size : Array(3).fill(one.shoes[side].size ?? 1)); });
    for (const side of ['left', 'right']) this.feet[side].visible = names.includes(side);
  }

  /** A picture with soft ellipses in it painted over with what is beside them. */
  mended(image, places = []) {
    const { size: [w, h] } = this;
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const g = canvas.getContext('2d');
    g.drawImage(image, 0, 0);
    for (const [x, y, wide, high, dx, dy, lean = 0] of places) {
      const r = Math.ceil(Math.max(wide, high) * 1.2);
      const bit = Object.assign(document.createElement('canvas'), { width: r * 2, height: r * 2 });
      const b = bit.getContext('2d');
      b.drawImage(image, x + dx - r, y + dy - r, r * 2, r * 2, 0, 0, r * 2, r * 2);
      b.globalCompositeOperation = 'destination-in';
      b.translate(r, r);
      b.rotate(lean * RAD);
      b.scale(wide, high);
      const soft = b.createRadialGradient(0, 0, 0.78, 0, 0, 1);
      soft.addColorStop(0, '#000');
      soft.addColorStop(1, 'transparent');
      b.fillStyle = soft;
      b.fillRect(-3, -3, 6, 6);
      g.drawImage(bit, x - r, y - r);
    }
    return canvas;
  }

  /** The legs alone, cut out along `one.legs`, softened by a pixel or two. */
  legs() {
    const { image, one, size: [w, h] } = this;
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const g = canvas.getContext('2d');
    g.filter = `blur(${one.soft ?? 2}px)`;
    for (const line of one.legs ?? []) {
      // Through the points, rounded.
      g.beginPath();
      const n = line.length;
      for (let i = 0; i < n; i += 1) {
        const [a, b] = [line[i], line[(i + 1) % n]], middle = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        if (i === 0) g.moveTo(...middle);
        else g.quadraticCurveTo(a[0], a[1], ...middle);
      }
      g.quadraticCurveTo(...line[0], (line[0][0] + line[1][0]) / 2, (line[0][1] + line[1][1]) / 2);
      g.fill();
    }
    g.filter = 'none';
    g.globalCompositeOperation = 'source-in';
    g.drawImage(image, 0, 0);
    return canvas;
  }

  /**
   * The picture from `x, y` on, `wide` of its pixels wide, on the canvas `g`;
   * `shoes` false for it as it was. `after(ctx)` draws on it between the new
   * shoes and the legs.
   */
  draw(g, [x, y, wide], { shoes = true, legs = true } = {}) {
    const { renderer, scene, camera, size: [w, h] } = this;
    const { width, height } = g.canvas;
    const high = (wide * height) / width;
    g.drawImage(shoes ? this.picture : this.before, x, y, wide, high, 0, 0, width, height);
    if (!shoes) return;
    camera.setViewOffset(w, h, x, y, wide, high);
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    camera.clearViewOffset();
    g.drawImage(renderer.domElement, 0, 0, width, height);
    if (legs) g.drawImage(this.over, x, y, wide, high, 0, 0, width, height);
  }
}

const clamp01 = (t) => Math.min(1, Math.max(0, t));
const smooth = (a, b, t) => { const s = clamp01((t - a) / (b - a)); return s * s * (3 - 2 * s); };

/**
 * One foot of somebody walking towards +z with nobody in the shoes: `t`
 * seconds, `beat` how long a step takes, `long` how far it goes, metres. A
 * foot lies flat on the floor on its beat: on every even one for the left.
 * Gives the middle of the sole (y, z) and how far the toe is up, radians.
 */
export function gait(side, t, { beat = 0.5, long = 0.62 } = {}) {
  const cycle = beat * 2, lead = 0.09;
  const at = (t + lead) / cycle - (side === 'left' ? 0 : 0.5);
  const n = Math.floor(at), p = at - n;
  const here = (n * 2 + (side === 'left' ? 0 : 1)) * long, next = here + long * 2;
  const HEEL = -0.13, BALL = 0.062, STRIKE = 0.32, OFF = -0.98;
  // About a point on the floor: the heel while the toe is up, the ball of the foot while the heel is.
  const about = (z, pivot, up) => { const [c, s] = [Math.cos(up), Math.sin(up)]; return { y: -pivot * s, z: z + pivot - pivot * c, up }; };
  if (p < 0.09) return about(here, HEEL, STRIKE * (1 - smooth(0, 0.09, p)));
  if (p < 0.36) return about(here, HEEL, 0);
  if (p < 0.6) return about(here, BALL, OFF * ((p - 0.36) / 0.24) ** 1.6);
  const [a, b] = [about(here, BALL, OFF), about(next, HEEL, STRIKE)];
  const s = (p - 0.6) / 0.4, e = 0.5 - 0.5 * Math.cos(Math.PI * s);
  const up = OFF + (STRIKE - OFF) * smooth(0.02, 0.86, s) + 0.1 * Math.sin(Math.PI * smooth(0.55, 1, s));
  return { y: a.y + (b.y - a.y) * smooth(0, 0.8, s) + 0.045 * Math.sin(Math.PI * s) ** 1.3, z: a.z + (b.z - a.z) * e, up };
}

/** A floor to walk on, from a picture of one, its bumps and its shine (Poly Haven, CC0): `across` metres a tile. */
export async function floorOf(THREE, renderer, name, { across = 2, shine = 1, tint = 0xffffff, wide = 24, bumps = 1 } = {}) {
  const loader = new THREE.TextureLoader();
  const [diff, nor, rough] = await Promise.all(['diff', 'nor', 'rough'].map((what) => loader.loadAsync(`/__feet/floors/${name}-${what}.jpg`)));
  for (const one of [diff, nor, rough]) { one.wrapS = one.wrapT = THREE.RepeatWrapping; one.repeat.setScalar(wide / across); one.anisotropy = renderer.capabilities.getMaxAnisotropy(); }
  diff.colorSpace = THREE.SRGBColorSpace;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(wide, wide).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: diff, normalMap: nor, roughnessMap: rough, roughness: shine, color: tint }));
  floor.material.normalScale.setScalar(bumps);
  floor.receiveShadow = true;
  return floor;
}
