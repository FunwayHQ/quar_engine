/**
 * Gathers the room as it is drawn, with its baked light, for thin.mjs: each
 * mesh in the world's own places, its pictures with the relief and the steel
 * painted in, the light maps and the look of the room from its middle. Into
 * work/got.json.
 *
 *   node tools/made-up-room/pack.mjs
 */
import fs from 'node:fs';
import { launch, SITE } from '../../tests/site/video/lib.mjs';
import path from 'node:path';
import { ROOM, serveRoom } from './serve.mjs';
const b = await launch(), c = await b.newContext(); await serveRoom(c); const p = await c.newPage();
p.on('pageerror', (e) => console.log('page error', e.message)); p.on('console', (m) => { if (m.type() === 'error' || /^##/.test(m.text())) console.log(m.text().slice(0, 300)); });
await p.goto(`${SITE}/__room/index.html`);
const got = await p.evaluate(async () => {
  const THREE = await import('/__room/three.js');
  const { furnish, HighRoom } = await import('/__room/room.js');
  const b64 = (a) => { const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); };
  const index = await (await fetch('/__room/bake/index.json')).json();
  const data = new Float32Array(await (await fetch('/__room/bake/light.bin')).arrayBuffer());
  // What is seen from the room's middle: for what shines, and for how the relief lies to the light.
  const high = await HighRoom.open(document.getElementById('c'));
  const size = 128, cube = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType });
  const eye = new THREE.CubeCamera(0.05, 100, cube); eye.position.set(0.3, -0.35, -1.9);
  high.renderer.toneMapping = THREE.NoToneMapping; high.scene.add(eye); eye.update(high.renderer, high.scene);
  const faces = [];
  for (let f = 0; f < 6; f += 1) { const half = new Uint16Array(size * size * 4); high.renderer.readRenderTargetPixels(cube, 0, 0, size, size, half, f); const full = new Float32Array(size * size * 3); for (let i = 0; i < size * size; i += 1) for (let k = 0; k < 3; k += 1) full[3 * i + k] = THREE.DataUtils.fromHalfFloat(half[4 * i + k]); faces.push(full); }
  // Irradiance by spherical harmonics. A cube face's texel to its direction as WebGL reads it (and Three's flip of x for its cube cameras).
  const dir = (f, x, y) => { const a = 2 * (x + 0.5) / size - 1, v = 2 * (y + 0.5) / size - 1; const d = [[1, -v, -a], [-1, -v, a], [a, 1, v], [a, -1, -v], [a, -v, 1], [-a, -v, -1]][f]; const l = Math.hypot(...d); return [d[0] / l, d[1] / l, d[2] / l, 1 / (l * l * l)]; };
  const Y = (x, y, z) => [0.282095, 0.488603 * y, 0.488603 * z, 0.488603 * x, 1.092548 * x * y, 1.092548 * y * z, 0.315392 * (3 * z * z - 1), 1.092548 * x * z, 0.546274 * (x * x - y * y)];
  const sh = new Float64Array(9); let weight = 0;
  for (let f = 0; f < 6; f += 1) for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) { const [dx, dy, dz, w] = dir(f, x, y), i = 3 * (y * size + x), L = (faces[f][i] + faces[f][i + 1] + faces[f][i + 2]) / 3; const q = Y(dx, dy, dz); for (let k = 0; k < 9; k += 1) sh[k] += q[k] * L * w; weight += w; }
  const A = [Math.PI, 2.0944, 2.0944, 2.0944, 0.7854, 0.7854, 0.7854, 0.7854, 0.7854]; for (let k = 0; k < 9; k += 1) sh[k] *= (4 * Math.PI / weight) * A[k];
  const lit = (x, y, z) => { const q = Y(x, y, z); let s = 0; for (let k = 0; k < 9; k += 1) s += sh[k] * q[k]; return Math.max(1e-3, s); };
  console.log(`## light from up ${lit(0, 1, 0).toFixed(2)} down ${lit(0, -1, 0).toFixed(2)} window ${lit(-1, 0, 0).toFixed(2)} slats ${lit(1, 0, 0).toFixed(2)} ahead ${lit(0, 0, -1).toFixed(2)} behind ${lit(0, 0, 1).toFixed(2)}`);

  const { root } = await furnish();
  const toLinear = new Float32Array(256).map((_, i) => { const s = i / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  const toByte = (v) => { const s = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055; return Math.max(0, Math.min(255, Math.round(255 * s))); };
  const canvasOf = (image, w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; if (image) g.drawImage(image, 0, 0, w, h); return [c, g]; };
  const pictures = [], known = new Map();
  /** A material's picture, with its relief painted in as the light lies on a flat with these axes. */
  const picture = (m, w, h, q, frame) => {
    const key = `${m.map?.image ? m.map.uuid : 'none'}|${frame ? m.normalMap?.image?.src ?? '' : ''}|${w}`;
    if (known.has(key)) return known.get(key);
    const [cv, g] = canvasOf(m.map?.image, w, h);
    if (!m.map) { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); }
    let boost = 1;
    if (frame && m.normalMap) {
      const d = g.getImageData(0, 0, w, h), n = canvasOf(m.normalMap.image, w, h)[1].getImageData(0, 0, w, h).data, [U, V, N] = frame, s = m.normalScale.x, E0 = lit(...N);
      const one = new Float32Array(w * h); let most = 0;
      for (let i = 0; i < w * h; i += 1) { const a = s * (2 * n[4 * i] / 255 - 1), e = s * (2 * n[4 * i + 1] / 255 - 1), z = 2 * n[4 * i + 2] / 255 - 1; const v = [0, 1, 2].map((k) => a * U[k] + e * V[k] + z * N[k]), l = Math.hypot(...v); const t = Math.max(0.45, Math.min(1.7, lit(v[0] / l, v[1] / l, v[2] / l) / E0)); one[i] = t; most = Math.max(most, t); }
      boost = Math.min(most, 1.35);
      for (let i = 0; i < w * h; i += 1) for (let k = 0; k < 3; k += 1) d.data[4 * i + k] = toByte(toLinear[d.data[4 * i + k]] * one[i] / boost);
      g.putImageData(d, 0, 0);
    }
    if (m.metalnessMap && m.metalness > 0.5) {
      // Steel takes its colour from what shines in it: darker here, for nothing tells it from cloth later.
      const d = g.getImageData(0, 0, w, h), n = canvasOf(m.metalnessMap.image, w, h)[1].getImageData(0, 0, w, h).data;
      for (let i = 0; i < w * h; i += 1) { const t = 1 - 0.72 * n[4 * i + 2] / 255; for (let k = 0; k < 3; k += 1) d.data[4 * i + k] = toByte(toLinear[d.data[4 * i + k]] * t); }
      g.putImageData(d, 0, 0);
    }
    const id = pictures.length; pictures.push({ key, w, h, boost, wrap: m.map ? m.map.wrapS === THREE.RepeatWrapping : true, data: cv.toDataURL('image/webp', q).split(',')[1] });
    known.set(key, id); return id;
  };
  const up = [[1, 0, 0], [0, 0, -1], [0, 1, 0]], ahead = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], down = [[1, 0, 0], [0, 0, 1], [0, -1, 0]], in_ = [[0, 0, -1], [0, 1, 0], [1, 0, 0]];
  const FRAMES = { floor: up, rug: up, table: up, ceiling: down, ahead, behind: ahead, left: ahead };
  const meshes = []; let next = 0;
  const p = new THREE.Vector3(), turn = new THREE.Matrix3(), uvAt = new THREE.Vector2();
  root.updateMatrixWorld(true);
  root.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const { plane, corners, outside, emits } = mesh.userData, g = mesh.geometry, m = mesh.material, count = g.attributes.position.count;
    let light = null;
    if (!plane && !outside && !emits && corners) { const { at, count: n } = index.corners[next]; next += 1; if (n !== count) throw new Error('another room'); light = data.slice(at, at + 3 * n); }
    if (outside) return;
    const position = new Float32Array(3 * count), normal = new Float32Array(3 * count), uv = new Float32Array(2 * count);
    turn.getNormalMatrix(mesh.matrixWorld);
    if (m.map) m.map.updateMatrix(); else if (m.normalMap) m.normalMap.updateMatrix();
    const way = m.map?.matrix ?? m.normalMap?.matrix ?? null;
    for (let i = 0; i < count; i += 1) {
      p.fromBufferAttribute(g.attributes.position, i).applyMatrix4(mesh.matrixWorld); position.set([p.x, p.y, p.z], 3 * i);
      p.fromBufferAttribute(g.attributes.normal, i).applyMatrix3(turn).normalize(); normal.set([p.x, p.y, p.z], 3 * i);
      if (g.attributes.uv) { uvAt.fromBufferAttribute(g.attributes.uv, i); if (way) uvAt.applyMatrix3(way); const flip = (m.map ?? m.normalMap)?.flipY ?? true; uv.set([uvAt.x, flip ? 1 - uvAt.y : uvAt.y], 2 * i); }
    }
    const uv1 = g.attributes.uv1 ? Float32Array.from(g.attributes.uv1.array) : null;
    const name = mesh.name || mesh.parent?.name || '', image = m.map?.image;
    const large = plane === 'floor' ? 2048 : 1024;
    let pic = -1;
    if (/^(mid|modern_wooden|wooden|potted|pachira|ceramic|Cyl)/.test(name) && image) pic = picture(m, /cabinet|chair|shelves/.test(name) ? 1024 : 512, /cabinet|chair|shelves/.test(name) ? 1024 : 512, 0.82, null);
    else if (image && m.normalMap) pic = picture(m, large, large, 0.8, FRAMES[plane] ?? up);
    else if (image) pic = picture(m, Math.min(1024, image.width), Math.round(Math.min(1024, image.width) * image.height / image.width), 0.85, null);
    else if (m.normalMap) pic = picture(m, 512, 512, 0.8, in_);
    const basic = m.isMeshBasicMaterial;
    meshes.push({ name, plane: plane ?? null, position: b64(position), normal: b64(normal), uv: b64(uv), uv1: uv1 ? b64(uv1) : null, light: light ? b64(light) : null, index: b64(g.index ? Uint32Array.from(g.index.array) : Uint32Array.from({ length: count }, (_, i) => i)),
      look: { picture: pic, colour: m.color.toArray().map((v) => +v.toFixed(5)), rough: basic ? 1 : m.roughness * (m.roughnessMap && !/^(mid|modern|wooden|potted|pachira|ceramic|Cyl)/.test(name) ? 0.75 : m.roughnessMap ? 0.55 : 1), metal: basic ? 0 : (m.metalnessMap && !(m.metalness < 0.5) ? 0 : m.metalness), glow: m.emissive && m.emissive.r > 0 ? m.emissive.toArray() : null, basic, cut: Boolean(m.transparent || m.alphaTest > 0), shines: plane === 'floor' } });
  });
  // The light of the flats, and the view.
  const planes = {};
  const CODE = (L) => Math.log2(1 + 8 * Math.max(0, L)) / Math.log2(1 + 8 * 64);
  const coded = (w, h, at) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d'), d = g.createImageData(w, h); let s = 7; const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647 - 0.5; }; for (let i = 0; i < w * h; i += 1) { for (let k = 0; k < 3; k += 1) d.data[4 * i + k] = Math.max(0, Math.min(255, Math.round(255 * CODE(at(i, k)) + 0.9 * r()))); d.data[4 * i + 3] = 255; } g.putImageData(d, 0, 0); return cv.toDataURL('image/webp', 0.92).split(',')[1]; };
  for (const [name, { at, w, h }] of Object.entries(index.planes)) planes[name] = { w, h, data: coded(w, h, (i, k) => data[at + 3 * i + k]) };
  const shine = { size, faces: faces.map((f) => coded(size, size, (i, k) => f[3 * i + k])) };
  return { meshes, pictures, planes, shine };
});
await b.close();
fs.writeFileSync(path.join(ROOM, 'got.json'), JSON.stringify(got));
console.log('meshes', got.meshes.length, 'pictures', got.pictures.length, got.pictures.map((q) => `${q.w}:${(q.data.length * 0.75 / 1024) | 0}K`).join(' '));
console.log('light maps', Object.entries(got.planes).map(([n, q]) => `${n} ${(q.data.length * 0.75 / 1024) | 0}K`).join(', '), 'shine', got.shine.faces.reduce((a, f) => a + f.length * 0.75 / 1024, 0) | 0, 'K');
process.exit(0);
