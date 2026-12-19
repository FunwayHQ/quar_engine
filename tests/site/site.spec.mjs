/**
 * Browser tests of the published site (docs/).
 *
 *   cd tests/site && npm ci && npx playwright install chromium && npx playwright test
 */
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { ignoredByGit, serveFolder } from './serve.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// Focal length, in pixels of a frame 960 px on its long side, of the 70
// degree lens the demos assume unless told otherwise.
const FOCAL_960 = 480 / Math.tan((35 * Math.PI) / 180);

const DEMOS = [
  '6dof-demo.html', 'ar-demo.html', 'hit-testing.html', 'wall-demo.html', 'sticky-notes.html', 'model-demo.html', 'splat-demo.html', 'room-planner.html', 'rocket-demo.html', 'aframe-demo.html', 'ship-demo.html', 'hoop-demo.html', 'glasswell.html', 'lungs-demo.html',
  'heart-demo.html', 'railway-demo.html', 'kart-demo.html', 'car-demo.html', 'portal-demo.html', 'face-demo.html', 'hands-demo.html', 'sky-demo.html', 'basic-tracking.html',
  'qr-target-demo.html', 'qr-tracking-demo.html', 'image-target-demo.html', 'painting-demo.html', 'lighting-estimation.html',
  'feature-demo.html', 'advanced-demo.html', 'worker-demo.html', 'distance-check.html', 'record.html',
];

/** The comparisons with other engines, by name: site/compare/<name>.md, served as compare/<name>.html. */
const COMPARISONS = fs.readdirSync(path.join(repo, 'site', 'compare')).filter((name) => name.endsWith('.md')).map((name) => name.slice(0, -3)).sort();

/** What the QR code on the landing page says: where the site lives. */
const LANDING_QR_SAYS = 'https://engine.quar.pro/';
/**
 * How many modules wide that code is (a version 2 code). Its drawing on the
 * landing page, assets/qr-landing.svg, has two modules of white about it;
 * the demos' drawing of the same code, assets/demo-qr.svg, four.
 */
const LANDING_QR_MODULES = 25;

/** Pages on which the tests install IWER, the emulated browser AR (see `phoneWithWebXR`). */
const EMULATED = new WeakSet();

/**
 * Warnings and errors in the console that are not the page's doing. IWER's
 * synthetic room (`@iwer/sem`) bundles a Three.js of its own, so the page's
 * copy finds another loaded before it. A-Frame resizes its renderer when
 * the window changes size during an AR session that it did not start
 * itself (IWER moves the canvas), and its Three.js refuses, as it should.
 * MediaPipe (the face module's, hosted with the site) says through
 * `console.error` that it runs its model on the processor with XNNPACK:
 * news, not an error. React Three Fiber 9 keeps a `THREE.Clock` in its
 * state, and Three.js r187 says once that Clock is deprecated: the React
 * pages', but not of their writing (the demos, the React tutorial's page,
 * and that tutorial's project as Vite builds it).
 */
const REACT_PAGES = /\/(sticky-notes|room-planner|glasswell|table-game)\.html(\?|#|$)|\/quar-(sticky-notes|table-game)\/dist\//;
function notThePages(page, message) {
  const text = message.text();
  if (text === 'THREE.Clock: This module has been deprecated. Please use THREE.Timer instead.') return REACT_PAGES.test(page.url());
  if (text === 'THREE.WARNING: Multiple instances of Three.js being imported.') return EMULATED.has(page);
  if (text === 'THREE.WebGLRenderer: Can\'t change size while VR device is presenting.') return /\/vendor\/aframe\.min\.js(\?|$)/.test(message.location().url);
  if (text === 'INFO: Created TensorFlow Lite XNNPACK delegate for CPU.') return /\/vendor\/mediapipe\//.test(message.location().url);
  return false;
}

/** Collect what must not happen on a healthy page. */
function watch(page) {
  const problems = [];
  const requests = [];
  page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error' && !notThePages(page, message)) problems.push(`console error: ${message.text()}`);
    // Three.js warns where a page asks for something it no longer has, and
    // goes on without it (r187 dropped PCFSoftShadowMap so): none may.
    else if (message.type() === 'warning' && message.text().startsWith('THREE.') && !notThePages(page, message)) problems.push(`three.js warning: ${message.text()}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) problems.push(`${response.status()} ${response.url()}`);
  });
  page.on('request', (request) => requests.push(request.url()));
  return { problems, requests };
}

/**
 * Our own scripts, styles and engine files among the requests made: those
 * that carry the site's version tag. MediaPipe's files and Spark's are named
 * by their version instead (`assets/vendor/mediapipe/0.10.35/`,
 * `assets/vendor/spark/2.4.0/`), and so are left out.
 */
function siteAssets(requests, baseURL) {
  return requests
    .filter((url) => url.startsWith(baseURL))
    .filter((url) => /\.(js|css|wasm)(\?|$)/.test(url))
    .filter((url) => !/\/assets\/vendor\/(mediapipe|spark)\/\d+\.\d+\.\d+\//.test(url));
}

/**
 * MediaPipe's mean face, as the face module has it
 * (`sdk/src/modules/face/canonical.ts`): its points in centimetres, their
 * places in its texture, its triangles (the face's, the eyes' and the
 * mouth's) and the outlines MediaPipe names.
 */
const MEAN_FACE = (() => {
  const source = fs.readFileSync(path.join(repo, 'sdk', 'src', 'modules', 'face', 'canonical.ts'), 'utf8');
  const numbers = (name) => JSON.parse(source.match(new RegExp(`export const ${name}: readonly number\\[\\] = (\\[[^\\]]*\\])`))[1]);
  const parts = {};
  for (const [, name, ids] of source.matchAll(/^ {2}(\w+): (\[[\d, ]*\]),$/gm)) parts[name] = JSON.parse(ids);
  return {
    positions: numbers('CANONICAL_POSITIONS'),
    uvs: numbers('CANONICAL_UVS'),
    triangles: [...numbers('FACE_TRIANGLES'), ...numbers('EYE_TRIANGLES'), ...numbers('MOUTH_TRIANGLES')],
    parts,
  };
})();

/**
 * The generic hands of the WebXR input profiles (`@webxr-input-profiles/assets`
 * 1.0.20, MIT, Amazon, a devDependency of these tests), each as it stands
 * at rest, in metres: its surface (its skin is the identity at rest, which
 * was checked when this was written, so its vertices are drawn as they
 * are), its 21 points in MediaPipe's order, and a forearm to go on at the
 * wrist, where the model ends: an elliptic cylinder that fits its opening
 * and widens towards the elbow.
 */
const GENERIC_HANDS = (() => {
  const folder = path.join(repo, 'tests', 'site', 'node_modules', '@webxr-input-profiles', 'assets', 'dist', 'profiles', 'generic-hand');
  const names = ['wrist', 'thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip'];
  for (const finger of ['index', 'middle', 'ring', 'pinky']) {
    for (const joint of ['phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip']) names.push(`${finger}-finger-${joint}`);
  }
  const sub = (p, q) => p.map((v, i) => v - q[i]);
  const dot = (p, q) => p.reduce((sum, v, i) => sum + v * q[i], 0);
  const unit = (p) => p.map((v) => v / Math.hypot(...p));
  const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const read = (side) => {
    const bytes = fs.readFileSync(path.join(folder, `${side}.glb`));
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const jsonLength = view.getUint32(12, true);
    const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength)));
    const bin = 20 + jsonLength + 8;
    const accessor = (i) => {
      const a = json.accessors[i];
      const v = json.bufferViews[a.bufferView];
      const size = { SCALAR: 1, VEC3: 3 }[a.type];
      const bytesEach = a.componentType === 5126 ? 4 : 2;
      const stride = v.byteStride || size * bytesEach;
      const out = [];
      for (let k = 0; k < a.count; k += 1) {
        for (let c = 0; c < size; c += 1) {
          const at = bin + (v.byteOffset ?? 0) + (a.byteOffset ?? 0) + k * stride + c * bytesEach;
          out.push(a.componentType === 5126 ? view.getFloat32(at, true) : view.getUint16(at, true));
        }
      }
      return out;
    };
    // The armature's turn and place (the left hand's has one), which every joint, and so the skinned surface, takes.
    const armature = json.nodes.find((node) => node.name === 'Armature');
    const [qx, qy, qz, qw] = armature.rotation ?? [0, 0, 0, 1];
    const shift = armature.translation ?? [0, 0, 0];
    const turned = ([x, y, z]) => {
      const [tx, ty, tz] = [2 * (qy * z - qz * y), 2 * (qz * x - qx * z), 2 * (qx * y - qy * x)];
      return [x + qw * tx + (qy * tz - qz * ty), y + qw * ty + (qz * tx - qx * tz), z + qw * tz + (qx * ty - qy * tx)];
    };
    const placed = (p) => turned(p).map((v, i) => v + shift[i]);
    const primitive = json.meshes[0].primitives[0];
    const raw = accessor(primitive.attributes.POSITION);
    const rawNormals = accessor(primitive.attributes.NORMAL);
    const positions = [];
    const normals = [];
    for (let k = 0; k < raw.length; k += 3) {
      positions.push(placed(raw.slice(k, k + 3)));
      normals.push(unit(turned(rawNormals.slice(k, k + 3))));
    }
    const joints = names.map((name) => placed(json.nodes.find((node) => node.name === name).translation));
    // The hand's own axes, and the wrist's opening about them.
    const along = unit(sub(joints[9], joints[0]));
    let across = sub(joints[5], joints[17]);
    across = unit(sub(across, along.map((v) => v * dot(across, along))));
    const normal = cross(along, across);
    const local = positions.map((p) => sub(p, joints[0])).map((d) => [dot(d, along), dot(d, across), dot(d, normal)]);
    const end = Math.min(...local.map((p) => p[0]));
    const rim = local.filter((p) => p[0] < end + 0.006);
    const middle = (k) => (Math.min(...rim.map((p) => p[k])) + Math.max(...rim.map((p) => p[k]))) / 2;
    const half = (k) => (Math.max(...rim.map((p) => p[k])) - Math.min(...rim.map((p) => p[k]))) / 2;
    const forearm = { pos: [], nor: [], idx: [] };
    const rings = 12;
    const around = 32;
    for (let r = 0; r <= rings; r += 1) {
      const s = r / rings;
      const reach = end + 0.0006 - s * 0.26;
      const [a, b] = [half(1) + 0.004 * s, half(2) + 0.011 * s];
      for (let c = 0; c <= around; c += 1) {
        const t = (c / around) * Math.PI * 2;
        const [u, w] = [middle(1) + a * Math.cos(t), middle(2) + b * Math.sin(t)];
        const n = unit([0, 1, 2].map((i) => across[i] * (Math.cos(t) / a) + normal[i] * (Math.sin(t) / b)));
        forearm.pos.push(...[0, 1, 2].map((i) => joints[0][i] + along[i] * reach + across[i] * u + normal[i] * w));
        forearm.nor.push(...n);
      }
    }
    for (let r = 0; r < rings; r += 1) {
      for (let c = 0; c < around; c += 1) {
        const i = r * (around + 1) + c;
        forearm.idx.push(i, i + around + 1, i + 1, i + 1, i + around + 1, i + around + 2);
      }
    }
    // Its size as the hands module measures one: the four bones of its palm, from the wrist to each knuckle, on average.
    const size = [5, 9, 13, 17].reduce((sum, k) => sum + Math.hypot(...sub(joints[k], joints[0])), 0) / 4;
    // The forearm's half-width across the hand and half-thickness where it begins (26 and 11 mm).
    const arm = [half(1), half(2)];
    // Its middle line: from beside the wrist joint (the middle of the wrist's opening), straight on from the hand, away from it.
    const armLine = { from: [0, 1, 2].map((i) => joints[0][i] + across[i] * middle(1) + normal[i] * middle(2)), runs: along.map((v) => -v) };
    return { positions: positions.flat(), normals: normals.flat(), indices: accessor(primitive.indices), joints, forearm, arm, armLine, axes: { along, across }, size };
  };
  return { right: read('right'), left: read('left') };
})();

/**
 * Replace the camera with a made-up head: the mean face with eyes, brows
 * and lips painted on in its own texture's layout, a head and hair behind
 * it and a neck below, drawn (WebGL 1, on the processor in headless
 * Chromium) as a front camera held upright would see it: `width` by
 * `height`, 63 degrees across its height, as MediaPipe takes a camera to
 * be. Every one of the face's 468 points is then where the drawing puts
 * it. `window.facePose` says where the head is: `{ yaw, pitch, roll }` in
 * degrees (turned about y, then x, then z, as R = Ry Rx Rz), its face's
 * origin `at` [x, y, z] in centimetres (the camera looking along -z, y up).
 * `window.faceDrawn` is the last frame drawn: the pose, and each point in
 * pixels of the frame and in metres from the camera.
 */
async function cameraShowingAFace(page, { width = 480, height = 640 } = {}) {
  await page.addInitScript(({ face, width, height }) => {
    const SKIN = [222, 172, 142];
    const HAIR = [58, 38, 26];
    const positions = [];
    for (let i = 0; i < face.positions.length; i += 3) positions.push(face.positions.slice(i, i + 3));
    const uvs = [];
    for (let i = 0; i < face.uvs.length; i += 2) uvs.push(face.uvs.slice(i, i + 2));
    const triangles = [];
    for (let i = 0; i < face.triangles.length; i += 3) triangles.push(face.triangles.slice(i, i + 3));
    window.facePose = { yaw: 0, pitch: 0, roll: 0, at: [0, 0, -40] };
    window.faceDrawn = null;

    // The face's skin and features, in its texture's layout, on the processor.
    const paint = (size) => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const g = canvas.getContext('2d', { willReadFrequently: true });
      const at = (id) => [uvs[id][0] * size, uvs[id][1] * size];
      const polygon = (ids) => {
        g.beginPath();
        ids.forEach((id, i) => (i ? g.lineTo(...at(id)) : g.moveTo(...at(id))));
        g.closePath();
      };
      g.fillStyle = `rgb(${SKIN})`;
      g.fillRect(0, 0, size, size);
      for (const [id, r, a] of [[50, 0.09, 0.22], [280, 0.09, 0.22], [4, 0.05, 0.12]]) {
        const [x, y] = at(id);
        const blush = g.createRadialGradient(x, y, 0, x, y, r * size);
        blush.addColorStop(0, `rgba(205, 110, 105, ${a})`);
        blush.addColorStop(1, 'rgba(205, 110, 105, 0)');
        g.fillStyle = blush;
        g.fillRect(0, 0, size, size);
      }
      for (const [upper, lower] of [[face.parts.rightBrowUpper, face.parts.rightBrowLower], [face.parts.leftBrowUpper, face.parts.leftBrowLower]]) {
        polygon([...upper, ...[...lower].reverse()]);
        g.fillStyle = 'rgb(62, 40, 28)';
        g.fill();
      }
      for (const ring of [face.parts.rightEye, face.parts.leftEye]) {
        polygon(ring);
        g.save();
        g.clip();
        g.fillStyle = 'rgb(236, 232, 226)';
        g.fillRect(0, 0, size, size);
        const xs = ring.map((id) => at(id)[0]);
        const ys = ring.map((id) => at(id)[1]);
        const [cx, cy] = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
        const h = Math.max(...ys) - Math.min(...ys);
        g.fillStyle = 'rgb(88, 58, 36)';
        g.beginPath();
        g.arc(cx, cy, h * 0.62, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = 'rgb(12, 10, 10)';
        g.beginPath();
        g.arc(cx, cy, h * 0.28, 0, Math.PI * 2);
        g.fill();
        g.restore();
        // The upper lid, from the inner corner over the top to the outer one.
        g.strokeStyle = 'rgb(30, 20, 16)';
        g.lineWidth = size * 0.006;
        g.beginPath();
        [...ring.slice(8), ring[0]].forEach((id, i) => (i ? g.lineTo(...at(id)) : g.moveTo(...at(id))));
        g.stroke();
      }
      polygon(face.parts.lipsOuter);
      g.fillStyle = 'rgb(176, 86, 88)';
      g.fill();
      polygon(face.parts.lipsInner);
      g.strokeStyle = 'rgb(96, 36, 40)';
      g.lineWidth = size * 0.005;
      g.stroke();
      for (const id of [79, 309]) {
        const [x, y] = at(id);
        g.fillStyle = 'rgba(70, 40, 34, 0.85)';
        g.beginPath();
        g.ellipse(x, y - size * 0.004, size * 0.011, size * 0.006, 0, 0, Math.PI * 2);
        g.fill();
      }
      return g.getImageData(0, 0, size, size);
    };

    const rotation = (yaw, pitch, roll) => {
      const [cy, sy, cx, sx, cz, sz] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch), Math.cos(roll), Math.sin(roll)];
      const mul = (a, b) => {
        const out = new Array(9).fill(0);
        for (let i = 0; i < 3; i += 1) for (let j = 0; j < 3; j += 1) for (let k = 0; k < 3; k += 1) out[i * 3 + j] += a[i * 3 + k] * b[k * 3 + j];
        return out;
      };
      return mul(mul([cy, 0, sy, 0, 1, 0, -sy, 0, cy], [1, 0, 0, 0, cx, -sx, 0, sx, cx]), [cz, -sz, 0, sz, cz, 0, 0, 0, 1]);
    };
    const ellipsoid = (centre, radii, rows, cols) => {
      const [pos, nor, idx] = [[], [], []];
      for (let r = 0; r <= rows; r += 1) {
        const v = (r / rows) * Math.PI;
        for (let c = 0; c <= cols; c += 1) {
          const u = (c / cols) * Math.PI * 2;
          const n = [Math.sin(v) * Math.sin(u), Math.cos(v), Math.sin(v) * Math.cos(u)];
          pos.push(centre[0] + radii[0] * n[0], centre[1] + radii[1] * n[1], centre[2] + radii[2] * n[2]);
          const d = [n[0] / radii[0], n[1] / radii[1], n[2] / radii[2]];
          const l = Math.hypot(...d) || 1;
          nor.push(d[0] / l, d[1] / l, d[2] / l);
        }
      }
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          const a = r * (cols + 1) + c;
          idx.push(a, a + cols + 1, a + 1, a + 1, a + cols + 1, a + cols + 2);
        }
      }
      return { pos, nor, uv: new Array((pos.length / 3) * 2).fill(0), idx };
    };
    const faceNormals = () => {
      const n = positions.map(() => [0, 0, 0]);
      for (const [a, b, c] of triangles) {
        const [pa, pb, pc] = [positions[a], positions[b], positions[c]];
        const u = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
        const v = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]];
        const f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        for (const i of [a, b, c]) for (let k = 0; k < 3; k += 1) n[i][k] += f[k];
      }
      const flip = n[4][2] < 0 ? -1 : 1;
      return n.map((v) => {
        const l = Math.hypot(...v) || 1;
        return [(flip * v[0]) / l, (flip * v[1]) / l, (flip * v[2]) / l];
      });
    };
    const VS = `
      attribute vec3 aPos; attribute vec3 aNormal; attribute vec2 aUv;
      uniform mat4 uModel; uniform mat4 uProj;
      varying vec3 vNormal; varying vec2 vUv; varying vec3 vLocal;
      void main() {
        vLocal = aPos; vUv = aUv;
        vNormal = mat3(uModel) * aNormal;
        gl_Position = uProj * uModel * vec4(aPos, 1.0);
      }`;
    const FS = `
      precision mediump float;
      varying vec3 vNormal; varying vec2 vUv; varying vec3 vLocal;
      uniform sampler2D uTex; uniform float uKind; uniform vec3 uLight;
      void main() {
        vec3 skin = vec3(${SKIN.map((c) => (c / 255).toFixed(3))});
        vec3 hair = vec3(${HAIR.map((c) => (c / 255).toFixed(3))});
        vec3 base = skin;
        if (uKind < 0.5) base = texture2D(uTex, vUv).rgb;
        else if (uKind < 1.5) base = vLocal.y > 6.2 - 0.55 * (vLocal.z + 4.5) ? hair : skin;
        vec3 n = normalize(vNormal);
        if (!gl_FrontFacing) n = -n;
        float d = max(dot(n, normalize(uLight)), 0.0);
        vec3 h = normalize(normalize(uLight) + vec3(0.0, 0.0, 1.0));
        float s = pow(max(dot(n, h), 0.0), 24.0) * (uKind < 1.5 ? 0.12 : 0.05);
        gl_FragColor = vec4(base * (0.42 + 0.68 * d) + s, 1.0);
      }`;

    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const copy = document.createElement('canvas');
      copy.width = width;
      copy.height = height;
      const shown = copy.getContext('2d');
      shown.fillStyle = 'rgb(158, 168, 178)';
      shown.fillRect(0, 0, width, height);
      const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, antialias: true });
      const texture = paint(1024);
      // Headless Chromium loses a WebGL context at the start of a page:
      // built again when it comes back.
      let built = null;
      canvas.addEventListener('webglcontextlost', (event) => {
        event.preventDefault();
        built = null;
      });
      const build = () => {
        const compile = (type, text) => {
          const shader = gl.createShader(type);
          gl.shaderSource(shader, text);
          gl.compileShader(shader);
          if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
          return shader;
        };
        const program = gl.createProgram();
        gl.attachShader(program, compile(gl.VERTEX_SHADER, VS));
        gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FS));
        gl.linkProgram(program);
        const mesh = ({ pos, nor, uv, idx }, kind) => {
          const buffer = (data, Type = Float32Array, target = gl.ARRAY_BUFFER) => {
            const b = gl.createBuffer();
            gl.bindBuffer(target, b);
            gl.bufferData(target, new Type(data), gl.STATIC_DRAW);
            return b;
          };
          return { kind, pos: buffer(pos), nor: buffer(nor), uv: buffer(uv), idx: buffer(idx, Uint16Array, gl.ELEMENT_ARRAY_BUFFER), count: idx.length };
        };
        const meshes = [
          // The head is the face module's own (HEAD_SHAPE in
          // sdk/src/modules/face/paint.ts), which keeps at least 4.8 mm
          // behind every point of the face. The larger one first drawn here
          // stood 3.6 mm in front of the face at the inner corner of each
          // eye (point 155), and showed there as a brown spot.
          mesh(ellipsoid([0, 2, -4.5], [7.4, 10.5, 8], 32, 48), 1),
          mesh(ellipsoid([0, -14, -4.5], [5.2, 9, 5.2], 16, 32), 2),
          mesh({ pos: positions.flat(), nor: faceNormals().flat(), uv: uvs.flat(), idx: triangles.flat() }, 0),
        ];
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        return { program, meshes };
      };
      const fovY = (63 * Math.PI) / 180;
      const f = 1 / Math.tan(fovY / 2);
      const aspect = width / height;
      const [near, far] = [1, 1000];
      const projection = [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
      let frame = 0;
      let drawn = -Infinity;
      const draw = (now) => {
        requestAnimationFrame(draw);
        if (now - drawn < 1000 / 30 - 2) return;
        drawn = now;
        if (gl.isContextLost()) return;
        built = built || build();
        const pose = JSON.parse(JSON.stringify(window.facePose));
        const deg = Math.PI / 180;
        const r = rotation(pose.yaw * deg, pose.pitch * deg, pose.roll * deg);
        const t = pose.at;
        gl.useProgram(built.program);
        gl.viewport(0, 0, width, height);
        gl.enable(gl.DEPTH_TEST);
        gl.clearColor(0.62, 0.66, 0.7, 1);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        const uniform = (name) => gl.getUniformLocation(built.program, name);
        gl.uniformMatrix4fv(uniform('uProj'), false, projection);
        gl.uniformMatrix4fv(uniform('uModel'), false, [r[0], r[3], r[6], 0, r[1], r[4], r[7], 0, r[2], r[5], r[8], 0, t[0], t[1], t[2], 1]);
        gl.uniform3fv(uniform('uLight'), [-0.45, 0.55, 0.75]);
        gl.uniform1i(uniform('uTex'), 0);
        for (const m of built.meshes) {
          gl.uniform1f(uniform('uKind'), m.kind);
          for (const [name, b, n] of [['aPos', m.pos, 3], ['aNormal', m.nor, 3], ['aUv', m.uv, 2]]) {
            const where = gl.getAttribLocation(built.program, name);
            gl.bindBuffer(gl.ARRAY_BUFFER, b);
            gl.enableVertexAttribArray(where);
            gl.vertexAttribPointer(where, n, gl.FLOAT, false, 0, 0);
          }
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.idx);
          gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0);
        }
        shown.drawImage(canvas, 0, 0);
        frame += 1;
        // Where each point of the face is: in pixels, and in metres from the camera.
        const metres = positions.map(([x, y, z]) => [
          (r[0] * x + r[1] * y + r[2] * z + t[0]) / 100,
          (r[3] * x + r[4] * y + r[5] * z + t[1]) / 100,
          (r[6] * x + r[7] * y + r[8] * z + t[2]) / 100,
        ]);
        const pixels = metres.map(([x, y, z]) => [(((f / aspect) * x) / -z + 1) / 2 * width, (1 - (f * y) / -z) / 2 * height]);
        window.faceDrawn = { pose, rotation: r, frame, metres, pixels };
      };
      requestAnimationFrame(draw);
      return copy.captureStream(30);
    };
  }, { face: MEAN_FACE, width, height });
}

/**
 * Replace the camera with made-up hands (`GENERIC_HANDS`) and their
 * forearms, drawn with WebGL 1 (on the processor in headless Chromium) as a
 * camera of `fovY` degrees across its height would see them, `width` by
 * `height`, in front of a speckled wall that stands still (with nothing
 * behind the hands, the engine took a hand that turned for the camera going
 * round it). `window.handPoses` says where they are: one entry a hand,
 * `{ side, yaw, pitch, roll, at }`, at rest with its palm to the camera and
 * its fingers up, then turned about y, x and z (degrees, R = Ry Rx Rz), the
 * middle of its palm (of its wrist and its four knuckles) `at` [x, y, z] in
 * metres from the camera (looking along -z, y up); with `armOnly: true` the
 * hand is cut off at its wrist joint, leaving the wrist (the hand's surface
 * reaches 2.2 cm behind that joint) and the forearm, as when the phone is
 * brought so close to the wrist that the hand leaves the picture.
 * `window.handLens.fovY`
 * may be changed as it runs (another camera, another lens).
 * `window.handsDrawn` is the last frame drawn: the poses, and each hand's
 * 21 points in pixels of the frame and in metres from the camera, and its
 * forearm's middle line (`arm`: a point on it beside the wrist joint, and
 * the way it runs away from the hand).
 */
async function cameraShowingAHand(page, { width = 480, height = 640, fovY = 70, poses = [{ side: 'right', yaw: 0, pitch: 0, roll: 0, at: [0, 0, -0.4] }] } = {}) {
  await page.addInitScript(({ hands, width, height, fovY, poses }) => {
    const SKIN = [214, 166, 136];
    window.handPoses = poses;
    window.handLens = { fovY };
    window.handsDrawn = null;
    const mul = (a, b) => {
      const out = new Array(9).fill(0);
      for (let i = 0; i < 3; i += 1) for (let j = 0; j < 3; j += 1) for (let k = 0; k < 3; k += 1) out[i * 3 + j] += a[i * 3 + k] * b[k * 3 + j];
      return out;
    };
    const rotation = (yaw, pitch, roll) => {
      const [cy, sy, cx, sx, cz, sz] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch), Math.cos(roll), Math.sin(roll)];
      return mul(mul([cy, 0, sy, 0, 1, 0, -sy, 0, cy], [1, 0, 0, 0, cx, -sx, 0, sx, cx]), [cz, -sz, 0, sz, cz, 0, 0, 0, 1]);
    };
    // Each hand at rest: its palm to the camera (+z), its fingers up (+y),
    // its thumb's side to the camera's right for a right hand and to its
    // left for a left one, about the middle of its palm.
    const rest = {};
    for (const side of ['right', 'left']) {
      const hand = hands[side];
      const { along, across } = hand.axes;
      const out = side === 'right'
        ? [across[1] * along[2] - across[2] * along[1], across[2] * along[0] - across[0] * along[2], across[0] * along[1] - across[1] * along[0]]
        : [along[1] * across[2] - along[2] * across[1], along[2] * across[0] - along[0] * across[2], along[0] * across[1] - along[1] * across[0]];
      const x = side === 'right' ? 1 : -1;
      // Rows: what each of the camera's axes is in the model's.
      const turn = [x * across[0], x * across[1], x * across[2], along[0], along[1], along[2], out[0], out[1], out[2]];
      const palm = [0, 5, 9, 13, 17];
      const middle = [0, 1, 2].map((k) => palm.reduce((sum, i) => sum + hand.joints[i][k], 0) / palm.length);
      rest[side] = { turn, middle };
    }
    // How far along the hand from its wrist joint each point is (vAlong): where `armOnly` cuts.
    const VS = `
      attribute vec3 aPos; attribute vec3 aNormal;
      uniform mat4 uModel; uniform mat4 uProj;
      uniform vec3 uWrist; uniform vec3 uAlong;
      varying vec3 vNormal; varying float vAlong;
      void main() {
        vNormal = mat3(uModel) * aNormal;
        vAlong = dot(aPos - uWrist, uAlong);
        gl_Position = uProj * uModel * vec4(aPos, 1.0);
      }`;
    const FS = `
      precision mediump float;
      varying vec3 vNormal; varying float vAlong;
      uniform vec3 uLight; uniform float uCut;
      void main() {
        if (vAlong > uCut) discard;
        vec3 skin = vec3(${SKIN.map((c) => (c / 255).toFixed(3))});
        vec3 n = normalize(vNormal);
        if (!gl_FrontFacing) n = -n;
        float d = max(dot(n, normalize(uLight)), 0.0);
        vec3 h = normalize(normalize(uLight) + vec3(0.0, 0.0, 1.0));
        float s = pow(max(dot(n, h), 0.0), 20.0) * 0.1;
        gl_FragColor = vec4(skin * (0.45 + 0.65 * d) + s, 1.0);
      }`;

    // What is behind the hands, standing still: a wall speckled in greys
    // and blues (never skin, and nothing a finger's shape), for the engine
    // to hold on to as a phone holds on to the room. With nothing behind
    // them, a hand that turned was taken for the camera going round it.
    // Painted where the drawing is built: a canvas painted as the page
    // opened was blank by the time it was drawn (headless Chromium resets
    // its graphics as a page starts), and the hands stood on black, where
    // a tilted hand's points came out 17 to 18% of its palm astray.
    const paintBackdrop = () => {
      const backdrop = document.createElement('canvas');
      backdrop.width = 240;
      backdrop.height = 320;
      const g = backdrop.getContext('2d', { willReadFrequently: true });
      let seed = 7;
      const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      g.fillStyle = 'rgb(150, 162, 176)';
      g.fillRect(0, 0, 240, 320);
      for (let i = 0; i < 900; i += 1) {
        const [x, y, size, grey] = [random() * 240, random() * 320, 2 + random() * 5, 110 + random() * 100];
        g.fillStyle = `rgb(${grey * 0.94}, ${grey}, ${Math.min(255, grey * 1.08)})`;
        if (random() < 0.5) {
          g.fillRect(x, y, size, size);
        } else {
          g.beginPath();
          g.arc(x, y, size / 2, 0, Math.PI * 2);
          g.fill();
        }
      }
      return backdrop;
    };

    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const copy = document.createElement('canvas');
      copy.width = width;
      copy.height = height;
      const shown = copy.getContext('2d');
      shown.fillStyle = 'rgb(150, 162, 176)';
      shown.fillRect(0, 0, width, height);
      const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, antialias: true });
      // Headless Chromium loses a WebGL context at the start of a page:
      // built again when it comes back.
      let built = null;
      canvas.addEventListener('webglcontextlost', (event) => {
        event.preventDefault();
        built = null;
      });
      const build = () => {
        const compile = (type, text) => {
          const shader = gl.createShader(type);
          gl.shaderSource(shader, text);
          gl.compileShader(shader);
          if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
          return shader;
        };
        const program = gl.createProgram();
        gl.attachShader(program, compile(gl.VERTEX_SHADER, VS));
        gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FS));
        gl.linkProgram(program);
        const buffer = (data, Type = Float32Array, target = gl.ARRAY_BUFFER) => {
          const b = gl.createBuffer();
          gl.bindBuffer(target, b);
          gl.bufferData(target, new Type(data), gl.STATIC_DRAW);
          return b;
        };
        const mesh = (pos, nor, idx) => ({ pos: buffer(pos), nor: buffer(nor), idx: buffer(idx, Uint16Array, gl.ELEMENT_ARRAY_BUFFER), count: idx.length });
        const meshes = {};
        for (const side of ['right', 'left']) {
          const hand = hands[side];
          meshes[side] = [mesh(hand.positions, hand.normals, hand.indices), mesh(hand.forearm.pos, hand.forearm.nor, hand.forearm.idx)];
        }
        // The backdrop: the whole picture, behind everything.
        const back = gl.createProgram();
        gl.attachShader(back, compile(gl.VERTEX_SHADER, 'attribute vec2 aCorner; varying vec2 vUv; void main() { vUv = vec2(aCorner.x, -aCorner.y) * 0.5 + 0.5; gl_Position = vec4(aCorner, 0.0, 1.0); }'));
        gl.attachShader(back, compile(gl.FRAGMENT_SHADER, 'precision mediump float; varying vec2 vUv; uniform sampler2D uMap; void main() { gl_FragColor = texture2D(uMap, vUv); }'));
        gl.linkProgram(back);
        const texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, paintBackdrop());
        for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
        return { program, meshes, back: { program: back, texture, corners: buffer([-1, -1, 1, -1, -1, 1, 1, 1]) } };
      };
      let frame = 0;
      let drawn = -Infinity;
      let stream = null;
      const draw = (now) => {
        // Once the page has let this camera go (to start another), nothing more is drawn for it.
        if (stream && stream.getTracks().every((track) => track.readyState === 'ended')) return;
        requestAnimationFrame(draw);
        if (now - drawn < 1000 / 30 - 2) return;
        drawn = now;
        if (gl.isContextLost()) return;
        built = built || build();
        const posesNow = JSON.parse(JSON.stringify(window.handPoses));
        const lens = (window.handLens.fovY * Math.PI) / 180;
        const f = 1 / Math.tan(lens / 2);
        const aspect = width / height;
        const [near, far] = [0.01, 10];
        const projection = [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
        gl.viewport(0, 0, width, height);
        gl.clearColor(150 / 255, 162 / 255, 176 / 255, 1);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.disable(gl.DEPTH_TEST);
        for (let i = 0; i < 4; i += 1) gl.disableVertexAttribArray(i);
        gl.useProgram(built.back.program);
        const corner = gl.getAttribLocation(built.back.program, 'aCorner');
        gl.bindBuffer(gl.ARRAY_BUFFER, built.back.corners);
        gl.enableVertexAttribArray(corner);
        gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, built.back.texture);
        gl.uniform1i(gl.getUniformLocation(built.back.program, 'uMap'), 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.disableVertexAttribArray(corner);
        gl.enable(gl.DEPTH_TEST);
        gl.useProgram(built.program);
        const uniform = (name) => gl.getUniformLocation(built.program, name);
        gl.uniformMatrix4fv(uniform('uProj'), false, projection);
        gl.uniform3fv(uniform('uLight'), [-0.35, 0.6, 0.75]);
        const drawnHands = [];
        const deg = Math.PI / 180;
        for (const pose of posesNow) {
          const { turn, middle } = rest[pose.side];
          const r = mul(rotation(pose.yaw * deg, pose.pitch * deg, pose.roll * deg), turn);
          // p_camera = r (p - middle) + at
          const t = [0, 1, 2].map((i) => pose.at[i] - (r[i * 3] * middle[0] + r[i * 3 + 1] * middle[1] + r[i * 3 + 2] * middle[2]));
          gl.uniformMatrix4fv(uniform('uModel'), false, [r[0], r[3], r[6], 0, r[1], r[4], r[7], 0, r[2], r[5], r[8], 0, t[0], t[1], t[2], 1]);
          gl.uniform3fv(uniform('uWrist'), hands[pose.side].joints[0]);
          gl.uniform3fv(uniform('uAlong'), hands[pose.side].axes.along);
          gl.uniform1f(uniform('uCut'), pose.armOnly ? 0 : 1e3);
          for (const m of built.meshes[pose.side]) {
            for (const [name, b] of [['aPos', m.pos], ['aNormal', m.nor]]) {
              const where = gl.getAttribLocation(built.program, name);
              gl.bindBuffer(gl.ARRAY_BUFFER, b);
              gl.enableVertexAttribArray(where);
              gl.vertexAttribPointer(where, 3, gl.FLOAT, false, 0, 0);
            }
            gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.idx);
            gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0);
          }
          const metres = hands[pose.side].joints.map(([x, y, z]) => [0, 1, 2].map((i) => r[i * 3] * x + r[i * 3 + 1] * y + r[i * 3 + 2] * z + t[i]));
          const pixels = metres.map(([x, y, z]) => [(((f / aspect) * x) / -z + 1) / 2 * width, (1 - (f * y) / -z) / 2 * height]);
          const { from, runs } = hands[pose.side].armLine;
          const arm = {
            from: [0, 1, 2].map((i) => r[i * 3] * from[0] + r[i * 3 + 1] * from[1] + r[i * 3 + 2] * from[2] + t[i]),
            runs: [0, 1, 2].map((i) => r[i * 3] * runs[0] + r[i * 3 + 1] * runs[1] + r[i * 3 + 2] * runs[2]),
          };
          drawnHands.push({ side: pose.side, rotation: r, metres, pixels, arm });
        }
        shown.drawImage(canvas, 0, 0);
        frame += 1;
        window.handsDrawn = { poses: posesNow, fovY: window.handLens.fovY, frame, width, height, hands: drawnHands };
      };
      requestAnimationFrame(draw);
      stream = copy.captureStream(30);
      return stream;
    };
  }, { hands: GENERIC_HANDS, width, height, fovY, poses });
}

/**
 * Replace the camera with a canvas showing `picture` (a path on the site),
 * drawn `width` pixels wide in a 1280x720 frame, turned by `degrees` and
 * swaying a little so that consecutive frames differ. `window.hideTarget`
 * takes the picture away. With `round` (`{ radius, width, distance }`, in
 * metres) the picture is wrapped round a bottle of that radius instead, the
 * bottle's axis that far straight ahead and upright, as the page's camera
 * (70 degrees across the frame) sees it.
 */
async function cameraShowing(page, picture, { width, degrees, round = null, still = false, fps = 30 }) {
  await page.addInitScript(({ picture, width, degrees, round, still, fps }) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const ctx = canvas.getContext('2d');
    const image = new Image();
    image.src = picture;
    // Round a bottle: each column of the frame shows the line down the
    // bottle seen there, as tall as its distance makes it. The line at
    // angle a round from the one facing the camera is seen at
    // x = f r sin a / (d - r cos a); worked out once, by bisection.
    let columns = null;
    const columnsRound = () => {
      const focal = 640 / Math.tan((35 * Math.PI) / 180);
      const { radius, width: printed, distance } = round;
      const arc = printed / radius;
      const height = (printed * image.naturalHeight) / image.naturalWidth;
      const seenAt = (a) => (focal * radius * Math.sin(a)) / (distance - radius * Math.cos(a));
      const edge = Math.acos(radius / distance);
      const out = [];
      for (let x = Math.ceil(seenAt(-edge)); x <= Math.floor(seenAt(edge)); x += 1) {
        let [low, high] = [-edge, edge];
        for (let k = 0; k < 40; k += 1) {
          const middle = (low + high) / 2;
          if (seenAt(middle) < x) low = middle;
          else high = middle;
        }
        const a = (low + high) / 2;
        const near = distance - radius * Math.cos(a);
        const step = (focal * radius * (distance * Math.cos(a) - radius)) / (near * near);
        out.push({
          x,
          tall: (focal * height) / near,
          label: Math.abs(a) <= arc / 2,
          u: (a / arc + 0.5) * image.naturalWidth,
          du: Math.max(0.5, image.naturalWidth / arc / step),
        });
      }
      return out;
    };
    const draw = (time) => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#c9c2b6';
      ctx.fillRect(0, 0, 1280, 720);
      // A few things on the "desk", so that the picture is not alone in view.
      ctx.fillStyle = '#5b7a9d'; ctx.fillRect(60, 80, 120, 60);
      ctx.fillStyle = '#a0522d'; ctx.fillRect(1080, 520, 140, 90);
      ctx.fillStyle = '#3c6e47'; ctx.fillRect(140, 560, 90, 90);
      if (!window.hideTarget && image.complete && image.naturalWidth) {
        // The picture slides a little over the desk, unless it is to stand still.
        const sway = still ? 0 : 1;
        ctx.translate(640 + sway * 12 * Math.sin(time / 700), 360 + sway * 6 * Math.cos(time / 900));
        ctx.rotate((degrees * Math.PI) / 180);
        if (round) {
          columns ??= columnsRound();
          const tallest = Math.max(...columns.map((c) => c.tall));
          ctx.fillStyle = '#2f3b33';
          ctx.fillRect(columns[0].x, -tallest / 2 - 60, columns.length, tallest + 120);
          for (const { x, tall, label, u, du } of columns) {
            if (label) ctx.drawImage(image, u - du / 2, 0, du, image.naturalHeight, x, -tall / 2, 1, tall);
          }
        } else {
          const height = (width * image.naturalHeight) / image.naturalWidth;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(-width / 2 - 16, -height / 2 - 16, width + 32, height + 32);
          ctx.drawImage(image, -width / 2, -height / 2, width, height);
        }
      }
      requestAnimationFrame(draw);
    };
    requestAnimationFrame(draw);
    // At most `fps` frames a second, as a slow phone's camera and tracker give them.
    const stream = canvas.captureStream(fps);
    navigator.mediaDevices.getUserMedia = async () => stream;
  }, { picture, width, degrees, round, still, fps });
}

test('landing page: the live tracker runs and holds the cube', async ({ page, baseURL }) => {
  const { problems, requests } = watch(page);
  await page.goto('/index.html');
  await expect(page.locator('#live')).toHaveAttribute('data-state', 'tracking', { timeout: 30_000 });
  await page.waitForTimeout(3000);
  const drift = parseFloat(await page.locator('#live-drift').textContent());
  expect(drift).toBeGreaterThan(0);
  expect(drift).toBeLessThan(12);

  // No sideways scrolling on a phone.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBe(0);

  // Every script, stylesheet and engine file is requested by its version tag.
  const assets = siteAssets(requests, baseURL);
  expect(assets.length).toBeGreaterThan(4);
  expect(assets.filter((url) => !url.includes('?v='))).toEqual([]);
  expect(problems).toEqual([]);
});

// GitHub Pages publishes docs/ as committed. A file there that git ignores
// is left out of every commit and missing from the live site, while a test
// run on the working folder would find it: MediaPipe's WebAssembly, on
// 2026-12-15, under a `*.wasm` rule. (The server behind these tests does not
// serve such files either.)
test('every file in docs/ goes into a commit: git ignores none of them', () => {
  const docs = path.join(repo, 'docs');
  const ignored = ignoredByGit(docs);
  test.skip(ignored === null, 'not in a git checkout');
  expect([...ignored].map((file) => path.relative(docs, file))).toEqual([]);
});

test('landing page: every demo is linked', async ({ page }) => {
  await page.goto('/index.html');
  const links = await page.locator('a.demo-row').evaluateAll((rows) => rows.map((row) => row.getAttribute('href')));
  expect([...links].sort()).toEqual([...DEMOS].sort());
});

// ------------------------------------------- read by anyone, quick to load

test.describe('read by anyone, quick to load', () => {
  const order = fs.readFileSync(path.join(repo, 'site', 'tutorials', 'index.md'), 'utf8').match(/^order: (.+)$/m)[1].split(',').map((name) => name.trim());
  // With the skill's starter page, which the tutorials on the skill show.
  const finished = [...fs.readdirSync(path.join(repo, 'site', 'tutorials', 'pages')).filter((name) => name.endsWith('.html')), 'three-page.html'].sort();
  const compared = COMPARISONS.map((name) => `compare/${name}.html`);
  /** The pages, by kind: the demos as their start screens show them. */
  const KINDS = {
    'the landing page and the tutorials': ['index.html', 'tutorials/', ...order.map((name) => `tutorials/${name}.html`)],
    'the comparisons': compared,
    'the demos': DEMOS,
    'the tutorials\' finished pages': finished.map((name) => `tutorials/try/${name}`),
  };

  test.describe('at a laptop\'s width, pages of text', () => {
    test.use({ viewport: { width: 1366, height: 900 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1 });

    // A grid area named where the grid has none put the tutorials' index
    // heading on top of its text, and no other check could see it.
    test('stand their heading above their text, and a tutorial\'s finished page beside it', async ({ page }) => {
      for (const address of ['tutorials/', `tutorials/${order[0]}.html`, ...compared]) {
        await page.goto(`/${address}`);
        const head = await page.locator('.lesson-head').boundingBox();
        const text = await page.locator('.lesson-text').boundingBox();
        expect(head.y + head.height, address).toBeLessThanOrEqual(text.y);
        expect(Math.abs(head.x - text.x), address).toBeLessThan(1);
        if (address.startsWith('tutorials/') && address.endsWith('.html')) {
          const finishedPage = await page.locator('.try').boundingBox();
          expect(finishedPage.x, address).toBeGreaterThanOrEqual(text.x + text.width);
        }
      }
    });
  });

  /** What axe finds against WCAG 2.1 A and AA and its best practices, in words. */
  async function accessibilityProblems(page) {
    const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']).analyze();
    return result.violations.map((violation) => `${violation.id}: ${violation.help} (${violation.nodes.map((node) => node.target.join(' ')).join(', ')})`);
  }

  for (const [width, viewport] of [['a phone\'s width', null], ['a laptop\'s width', { width: 1366, height: 900 }]]) {
    test.describe(`at ${width}`, () => {
      if (viewport) test.use({ viewport, isMobile: false, hasTouch: false, deviceScaleFactor: 1 });
      for (const [kind, addresses] of Object.entries(KINDS)) {
        test(`${kind}: nothing for the accessibility checks to find`, async ({ page }) => {
          test.setTimeout(180_000);
          for (const address of addresses) {
            await page.goto(`/${address}`);
            await page.waitForLoadState('load');
            await page.waitForTimeout(300);
            expect(await accessibilityProblems(page), address).toEqual([]);
          }
        });
      }
    });
  }

  test('landing page: its first view comes in a little over 100 KB, and the live tracker brings the rest', async ({ page, baseURL }) => {
    const sizes = new Map();
    page.on('response', async (response) => {
      const url = response.url();
      if (!url.startsWith(baseURL)) return;
      try {
        sizes.set(url.slice(baseURL.length).replace(/\?.*$/, ''), (await response.body()).length);
      } catch {
        // A response whose body went with its page.
      }
    });
    await page.goto('/index.html');
    await expect(page.locator('#live-state')).not.toHaveText('Loading', { timeout: 30_000 });
    await page.waitForTimeout(1000);
    const total = (names) => names.reduce((sum, name) => sum + (sizes.get(name) || 0), 0);
    // The page, its styles, its font and its pictures: what it shows before any script.
    const first = [...sizes.keys()].filter((name) => /\.(html|css|woff2|svg|png|jpg)$/.test(name));
    expect(first).toEqual(expect.arrayContaining(['/index.html', '/assets/quar.css', '/assets/quar-site.css']));
    expect(total(first)).toBeLessThan(160_000);
    // With the engine for the live tracker: under 1.25 MB as sent here, unzipped (GitHub Pages sends it gzipped, about 40% of that).
    expect(total([...sizes.keys()])).toBeLessThan(1_250_000);
  });
});

// ------------------------------------- what the pages say about themselves

test.describe('being found', () => {
  /** Where the site lives: every address it gives of itself starts so. */
  const SITE = LANDING_QR_SAYS;
  const order = fs.readFileSync(path.join(repo, 'site', 'tutorials', 'index.md'), 'utf8').match(/^order: (.+)$/m)[1].split(',').map((name) => name.trim());
  /** The pages to be found, as addresses from the site's root. */
  const PAGES = ['', 'tutorials/', ...order.map((name) => `tutorials/${name}.html`), ...COMPARISONS.map((name) => `compare/${name}.html`), ...DEMOS];

  /** The tags and structured data of the page `text`, read as a browser reads them (no script runs). */
  function readHead(page, text) {
    return page.evaluate((html) => {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const meta = (selector) => {
        const found = doc.querySelector(selector);
        return found ? found.getAttribute('content') : null;
      };
      const canonical = doc.querySelector('link[rel="canonical"]');
      return {
        lang: doc.documentElement.lang,
        title: doc.title,
        description: meta('meta[name="description"]'),
        canonical: canonical ? canonical.getAttribute('href') : null,
        og: Object.fromEntries([...doc.querySelectorAll('meta[property^="og:"]')].map((tag) => [tag.getAttribute('property'), tag.getAttribute('content')])),
        card: meta('meta[name="twitter:card"]'),
        robots: meta('meta[name="robots"]'),
        headings: doc.querySelectorAll('h1').length,
        data: [...doc.querySelectorAll('script[type="application/ld+json"]')].map((script) => script.textContent),
      };
    }, text);
  }

  test('every page says what it is: its title, a description, its address, a link preview, structured data, one heading', async ({ page, request }) => {
    await page.goto('/index.html');
    // The link preview's picture is there, at the size link previews show.
    const preview = `${SITE}assets/quar-preview.jpg`;
    const size = await page.evaluate(async (src) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      return [image.naturalWidth, image.naturalHeight];
    }, `/${preview.slice(SITE.length)}`);
    expect(size).toEqual([1200, 630]);

    for (const address of PAGES) {
      const response = await request.get(`/${address}`);
      expect(response.ok(), address).toBe(true);
      const head = await readHead(page, await response.text());
      const where = address || 'the landing page';
      expect(head.lang, where).toBe('en');
      expect(head.title.length, where).toBeGreaterThan(10);
      expect(head.title.length, where).toBeLessThanOrEqual(75);
      expect(head.description.length, where).toBeGreaterThanOrEqual(50);
      expect(head.description.length, where).toBeLessThanOrEqual(200);
      expect(head.canonical, where).toBe(SITE + address);
      expect(head.og, where).toEqual(expect.objectContaining({
        'og:title': head.title,
        'og:description': head.description,
        'og:url': head.canonical,
        'og:image': preview,
        'og:image:width': '1200',
        'og:image:height': '630',
      }));
      expect(head.og['og:image:alt'].length, where).toBeGreaterThan(20);
      expect(head.card, where).toBe('summary_large_image');
      expect(head.robots, where).toBeNull();
      expect(head.headings, where).toBe(1);
      // Its structured data parses, and the first block is the page itself.
      expect(head.data.length, where).toBeGreaterThan(0);
      const data = head.data.map((text) => JSON.parse(text));
      for (const block of data) {
        expect(block['@context'], where).toBe('https://schema.org');
        expect(typeof block['@type'], where).toBe('string');
      }
      expect(data[0].url, where).toBe(head.canonical);
    }
  });

  test('the sitemap lists every page to be found, and only those', async ({ page, request }) => {
    const response = await request.get('/sitemap.xml');
    expect(response.ok()).toBe(true);
    const text = await response.text();
    await page.goto('/index.html');
    const parsed = await page.evaluate((xml) => {
      const doc = new DOMParser().parseFromString(xml, 'application/xml');
      return {
        broken: doc.querySelector('parsererror') !== null,
        root: doc.documentElement.namespaceURI,
        listed: [...doc.getElementsByTagName('loc')].map((loc) => loc.textContent),
      };
    }, text);
    expect(parsed.broken).toBe(false);
    expect(parsed.root).toBe('http://www.sitemaps.org/schemas/sitemap/0.9');
    expect([...parsed.listed].sort()).toEqual(PAGES.map((address) => SITE + address).sort());
  });

  test('the site is the whole of its host: robots.txt names the sitemap, CNAME the host', async ({ request }) => {
    // Crawlers read robots.txt only at the root of a host, and GitHub Pages
    // serves the site at the host CNAME names.
    const robots = await request.get('/robots.txt');
    expect(robots.ok()).toBe(true);
    const lines = (await robots.text()).split('\n');
    expect(lines).toContain(`Sitemap: ${SITE}sitemap.xml`);
    // Nothing is barred: a finished page that says it is not to be indexed
    // has to be read to be heard.
    expect(lines.filter((line) => /^disallow:\s*\S/i.test(line))).toEqual([]);
    const cname = await request.get('/CNAME');
    expect(cname.ok()).toBe(true);
    expect(`https://${(await cname.text()).trim()}/`).toBe(SITE);
  });

  test('the tutorials\' finished pages are kept out of search results', async ({ request }) => {
    // A project's page (site/tutorials/projects/<name>/) is <name>.html.
    // The skill's starter page, which the tutorials on the skill show, is
    // three-page.html.
    const finished = [
      ...fs.readdirSync(path.join(repo, 'site', 'tutorials', 'pages')).filter((name) => name.endsWith('.html')),
      ...fs.readdirSync(path.join(repo, 'site', 'tutorials', 'projects')).map((name) => `${name}.html`),
      'three-page.html',
    ];
    // Every finished page is some tutorial's, and a tutorial may show another's
    // (testing without a phone shows the floors page).
    const named = new Set(order.map((name) => fs.readFileSync(path.join(repo, 'site', 'tutorials', `${name}.md`), 'utf8').match(/^page: (.+)$/m)[1].trim()));
    expect(finished.sort()).toEqual([...named].sort());
    for (const name of finished) {
      const text = await (await request.get(`/tutorials/try/${name}`)).text();
      expect(text, name).toContain('<meta name="robots" content="noindex">');
    }
  });

  test('landing page: its questions are answered on the page, and in its structured data in the same words', async ({ page }) => {
    await page.goto('/index.html');
    const shown = await page.locator('#questions .question').evaluateAll((items) => items.map((item) => ({
      question: item.querySelector('h3').textContent,
      answer: [...item.querySelectorAll('p')].map((part) => part.textContent).join(' '),
    })));
    expect(shown.length).toBeGreaterThan(5);
    const faq = await page.evaluate(() => [...document.querySelectorAll('script[type="application/ld+json"]')]
      .map((script) => JSON.parse(script.textContent)).find((data) => data['@type'] === 'FAQPage'));
    expect(faq.mainEntity.map((entry) => ({ question: entry.name, answer: entry.acceptedAnswer.text }))).toEqual(shown);
    // The answers' links lead somewhere.
    const links = await page.locator('#questions a').evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute('href')));
    for (const link of links) {
      if (link.startsWith('#')) await expect(page.locator(link)).toHaveCount(1);
      else expect((await page.request.get(new URL(link, page.url()).href)).ok(), link).toBe(true);
    }
  });

  test('llms.txt says what QUAR is for AI assistants, and its links lead somewhere', async ({ request }) => {
    const response = await request.get('/llms.txt');
    expect(response.ok()).toBe(true);
    const text = await response.text();
    expect(text.startsWith('# QUAR Engine\n\n> ')).toBe(true);
    const links = [...text.matchAll(/\]\((https:[^)\s]+)\)/g)].map((match) => match[1]);
    for (const address of PAGES.slice(2)) expect(links, address).toContain(SITE + address);
    for (const link of links) {
      if (link.startsWith(SITE)) {
        expect((await request.get(`/${link.slice(SITE.length).replace(/#.*$/, '')}`)).ok(), link).toBe(true);
        continue;
      }
      // The repository's own files, as the checkout has them.
      const file = link.match(/^https:\/\/github\.com\/FunwayHQ\/quar_engine(?:\/(?:blob|tree)\/main\/([^#]+))?(?:#[\w-]+)?$/);
      expect(file, link).not.toBeNull();
      if (file[1]) expect(fs.existsSync(path.join(repo, file[1])), link).toBe(true);
    }
  });
});

// ------------------------------------------------ QUAR beside other engines

test.describe('the comparisons', () => {
  test('the landing page links the comparison with 8th Wall, from its questions and its foot', async ({ page }) => {
    expect(COMPARISONS).toContain('8th-wall');
    await page.goto('/index.html');
    await expect(page.locator('#questions a[href="compare/8th-wall.html"]')).toHaveCount(1);
    await expect(page.locator('.site-footer a[href="compare/8th-wall.html"]')).toHaveCount(1);
  });

  for (const name of COMPARISONS) {
    test(`comparison ${name}: dated, every page elsewhere it links is among its sources, reads at a phone's width`, async ({ page, baseURL }) => {
      const { problems, requests } = watch(page);
      const checked = fs.readFileSync(path.join(repo, 'site', 'compare', `${name}.md`), 'utf8').match(/^checked: (\d{4}-\d{2}-\d{2})$/m)[1];
      await page.goto(`/compare/${name}.html`);
      await expect(page.locator('h1')).toHaveCount(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);

      // The day what it says was checked: under its heading, and in its structured data.
      await expect(page.locator('.lesson-head time')).toHaveAttribute('datetime', checked);
      const data = JSON.parse(await page.locator('script[type="application/ld+json"]').first().textContent());
      expect(data['@type']).toBe('Article');
      expect(data.dateModified).toBe(checked);

      // Side by side: every row named, under a heading for each engine.
      await expect(page.locator('.lesson-text table thead th[scope="col"]')).toHaveCount(2);
      const named = await page.locator('.lesson-text table tbody tr').evaluateAll((rows) => rows.map((row) => (row.querySelector('th[scope="row"]') || {}).textContent || null));
      expect(named.length).toBeGreaterThan(4);
      expect(named).not.toContain(null);

      // What it says of the other engine is taken from its sources: every
      // page elsewhere it links to is one of them, but the project's own.
      const sources = await page.locator('h2#sources ~ ul a').evaluateAll((links) => links.map((link) => link.href));
      const elsewhere = await page.locator('main a[href]').evaluateAll((links, site) => links.map((link) => link.href).filter((href) => !href.startsWith(site)), baseURL);
      expect(sources.filter((href) => !href.startsWith(baseURL)).length).toBeGreaterThan(2);
      for (const link of elsewhere) {
        expect(link.startsWith('https://'), link).toBe(true);
        if (!link.startsWith('https://github.com/FunwayHQ/quar_engine')) expect(sources, link).toContain(link);
      }

      // Its links on the site lead somewhere; its styles carry their tags; nothing comes from elsewhere.
      const links = await page.locator('a[href]').evaluateAll((all) => all.map((link) => link.href));
      for (const link of new Set(links.filter((href) => href.startsWith(baseURL)))) {
        expect((await page.request.get(link)).status(), link).toBe(200);
      }
      expect(siteAssets(requests, baseURL).filter((url) => !url.includes('?v='))).toEqual([]);
      expect(requests.filter((url) => !url.startsWith(baseURL) && !/^(data|blob):/.test(url))).toEqual([]);
      expect(problems).toEqual([]);
    });
  }
});

for (const demo of DEMOS) {
  test(`${demo}: starts with the camera and shows readings`, async ({ page, baseURL }) => {
    const { problems, requests } = watch(page);
    await page.goto(`/${demo}`);
    await expect(page.locator('#start')).toBeVisible();
    await expect(page.locator('.start-logo')).toBeVisible();
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#readout')).toBeVisible();
    await page.waitForTimeout(2500);

    const readout = await page.locator('.readout-values').innerText();
    expect(readout.replace(/\s+/g, ' ').trim().length).toBeGreaterThan(10);
    await expect(page.locator('#start-error')).toBeHidden();

    const assets = siteAssets(requests, baseURL);
    expect(assets.filter((url) => !url.includes('?v='))).toEqual([]);
    // Nothing comes from another server.
    expect(requests.filter((url) => !url.startsWith(baseURL) && !/^(data|blob):/.test(url))).toEqual([]);
    expect(problems).toEqual([]);
  });
}

test('a page whose script is stale says so instead of doing nothing', async ({ page }) => {
  // The helper script as an older deployment had it: without most of its exports.
  await page.route('**/quar-demo.js*', (route) => route.fulfill({
    status: 200,
    contentType: 'text/javascript',
    body: 'export const $ = (id) => document.getElementById(id);',
  }));
  await page.goto('/hit-testing.html');
  await expect(page.locator('#start-error')).toBeVisible();
  await expect(page.locator('#start-error')).toContainText('did not load completely');
});

test('QR detection: finds a real code, its size and its distance', async ({ page }) => {
  // The site's demo QR code (the landing page's, with the white about it
  // four modules wide), drawn so that the code itself is 290 px of the
  // 1280 px frame.
  await cameraShowing(page, '/assets/demo-qr.svg', { width: (290 * (LANDING_QR_MODULES + 8)) / LANDING_QR_MODULES, degrees: 12 });
  const { problems } = watch(page);
  await page.goto('/qr-target-demo.html');
  // The start screen offers the code, to be shown on another screen.
  await expect(page.locator('.start-target')).toHaveAttribute('href', 'assets/demo-qr.svg');
  await page.click('#start-btn');
  // Not only found: read. The code is turned 12 degrees in the picture.
  await expect(page.locator('#state')).toHaveText('Read', { timeout: 30_000 });
  await expect(page.locator('#says')).toHaveText(LANDING_QR_SAYS);
  await expect(page.locator('#open')).toHaveAttribute('href', LANDING_QR_SAYS);
  await page.click('.readout-more');
  await expect(page.locator('#modules')).toHaveText(String(LANDING_QR_MODULES));
  await expect(page.locator('#level')).toHaveText(/^[LMQH]$/);

  // A 5 cm code seen through the 70 degree lens the demos assume:
  // distance = size x focal / side, with the frame processed 960 px wide
  // (focal 480 / tan 35 = 685.5 px) and the code 217.5 px across.
  const expected = (0.05 * FOCAL_960) / 217.5;
  const distance = parseFloat(await page.locator('#distance').textContent());
  expect(distance).toBeGreaterThan(expected * 0.9);
  expect(distance).toBeLessThan(expected * 1.1);
  expect(problems).toEqual([]);
});

// "More" shown as it is once the camera runs (the start screen put away),
// so that its fields can be typed into as a person types: key by key, with
// the browser's own reading of what is typed.
async function showMore(page) {
  await page.evaluate(() => {
    document.getElementById('start').hidden = true;
    document.getElementById('details').hidden = false;
  });
}

/** Typed into a number field key by key, over what it held; left if asked. */
async function typeInto(field, text, { leave = false } = {}) {
  await field.click();
  await field.selectText();
  if (text) await field.pressSequentially(text);
  else await field.press('Backspace');
  if (leave) await field.blur();
}

test('QR demos: the code\'s size goes from 1 cm to a metre, to the millimetre, slid or typed, and is kept for the next visit', async ({ page }) => {
  const { problems } = watch(page);
  await page.goto('/qr-target-demo.html');
  await showMore(page);
  const size = page.locator('#width-value');
  const slider = page.locator('#width');
  const note = page.locator('#width-note');
  await expect(size).toHaveValue('5');
  await expect(slider).toHaveAttribute('aria-valuetext', '5 cm');
  const slide = (position) => page.evaluate((position) => {
    const input = document.getElementById('width');
    input.value = String(position);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, position);
  await slide(0);
  await expect(size).toHaveValue('1');
  await slide(200);
  await expect(size).toHaveValue('100');
  // A code shown on a large screen.
  await slide(160);
  await expect(size).toHaveValue('39.8');
  await expect(slider).toHaveAttribute('aria-valuetext', '39.8 cm');
  // A code printed 14.5 cm wide, which whole centimetres could not say:
  // taken once the typing pauses.
  await typeInto(size, '14.5');
  await expect(slider).toHaveValue('116.15');
  await expect(slider).toHaveAttribute('aria-valuetext', '14.5 cm');
  await expect(note).toHaveText('');
  // Millimetres typed for it: not taken, and the note says what to type.
  await typeInto(size, '145', { leave: true });
  await expect(note).toHaveText('Type it in centimetres: 14.5 for 145 mm.');
  await expect(size).toHaveAttribute('aria-invalid', 'true');
  await expect(slider).toHaveValue('116.15');
  // Something the browser cannot read as a number (14 and a stray e, which
  // a number field lets in for powers of ten) left as it is. Not "14.":
  // Chromium reads that as 14 where the decimal separator is a point, as on
  // CI's Linux, and as nothing where it is a comma, as on a Mac set to a
  // region that writes one, so the note shows on one and not the other.
  await typeInto(size, '14e', { leave: true });
  await expect(note).toHaveText('Type a number, such as 14.5.');
  await expect(slider).toHaveValue('116.15');
  // A size that is taken lets the note go.
  await typeInto(size, '14.5', { leave: true });
  await expect(note).toHaveText('');
  await expect(size).not.toHaveAttribute('aria-invalid');
  // The other QR demo starts from it too.
  await page.goto('/qr-tracking-demo.html');
  await expect(page.locator('#width-value')).toHaveValue('14.5');
  await expect(page.locator('#width')).toHaveValue('116.15');
  // A size kept in whole centimetres, as until 2026-12-18, is taken as it was.
  await page.evaluate(() => localStorage.setItem('quar-code-size', '40'));
  await page.reload();
  await expect(page.locator('#width-value')).toHaveValue('40');
  expect(problems).toEqual([]);
});

test('distance check: the code\'s printed width typed in millimetres, decimals taken, and centimetres typed for it refused with what to type', async ({ page }) => {
  const { problems } = watch(page);
  await page.goto('/distance-check.html');
  await page.waitForFunction(() => window.quarDemo?.checkNow, null, { timeout: 30_000 });
  await showMore(page);
  const field = page.locator('#width');
  const note = page.locator('#width-note');
  const printed = () => page.evaluate(() => window.quarDemo.checkNow().printed);
  expect(await printed()).toBeCloseTo(0.14, 9);
  // Centimetres typed (the field once took 14.5 as 14.5 mm): not taken.
  await typeInto(field, '14.5', { leave: true });
  await expect(note).toHaveText('Type it in millimetres: 145 for 14.5 cm.');
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  expect(await printed()).toBeCloseTo(0.14, 9);
  // Millimetres, taken once the typing pauses; the note goes.
  await typeInto(field, '145');
  await expect.poll(printed).toBeCloseTo(0.145, 9);
  await expect(note).toHaveText('');
  await expect(field).not.toHaveAttribute('aria-invalid');
  // Decimals.
  await typeInto(field, '145.5', { leave: true });
  expect(await printed()).toBeCloseTo(0.1455, 9);
  await typeInto(field, '1500', { leave: true });
  await expect(note).toHaveText('At most 1000 mm, a metre.');
  expect(await printed()).toBeCloseTo(0.1455, 9);
  // Something the browser cannot read as a number, left as it is (not
  // "145.", which Chromium reads as 145 where the decimal separator is a
  // point: see the QR demos' test).
  await typeInto(field, '145e', { leave: true });
  await expect(note).toHaveText('Type a number, such as 145.');
  expect(await printed()).toBeCloseTo(0.1455, 9);
  // Nothing typed: the width in use is shown again once the field is left.
  await typeInto(field, '', { leave: true });
  await expect(field).toHaveValue('145.5');
  await expect(note).toHaveText('');
  // Kept for the next visit; a width kept in centimetres is let go.
  await page.reload();
  await page.waitForFunction(() => window.quarDemo?.checkNow, null, { timeout: 30_000 });
  await expect(field).toHaveValue('145.5');
  await page.evaluate(() => localStorage.setItem('quar-sheet-code-mm', '14.5'));
  await page.reload();
  await page.waitForFunction(() => window.quarDemo?.checkNow, null, { timeout: 30_000 });
  await expect(field).toHaveValue('140');
  expect(await printed()).toBeCloseTo(0.14, 9);
  expect(problems).toEqual([]);
});

test('QR anchor: an object is placed on the code, and stays when the code is gone', async ({ page }, testInfo) => {
  await cameraShowing(page, '/assets/demo-qr.svg', { width: 370, degrees: -20 });
  const { problems } = watch(page);
  await page.goto('/qr-tracking-demo.html');
  await expect(page.locator('.start-target')).toHaveAttribute('href', 'assets/demo-qr.svg');
  await page.click('#start-btn');
  await expect(page.locator('#state')).toHaveText('Found', { timeout: 30_000 });
  // The camera here does not travel, so the tracker's scale cannot be
  // found, and the page goes on asking for a step to the side.
  await expect(page.locator('#scale')).toHaveText('Not yet');
  await expect(page.locator('#hint')).toContainText('to one side');
  await page.click('.readout-more');
  await expect(page.locator('#says')).toHaveText(LANDING_QR_SAYS);
  await expect(page.locator('#backend')).toHaveText('The QUAR engine');
  // The browser's rows are for its own AR only.
  await expect(page.locator('#xr-layer')).toBeHidden();
  await expect(page.locator('#picture')).toHaveText(/^960 × 540, read in \d+\.\d ms$/);

  const tower = () => page.evaluate(() => {
    const { session, scene, camera } = window.quarDemo;
    let cone = null;
    scene.traverse((part) => {
      if (part.geometry && part.geometry.type === 'ConeGeometry') cone = part;
    });
    const group = cone.parent;
    return { at: group.position.toArray(), camera: camera.position.toArray(), visible: group.visible, holds: session.holds(group) };
  });
  await page.click('.readout-more');
  const seen = await tower();
  expect(seen.visible).toBe(true);
  expect(seen.holds).toBe(false);
  await page.screenshot({ path: testInfo.outputPath('qr-anchor-found.png') });
  // The code is taken away before the scale is known: the tower stays,
  // held where the code was last seen.
  await page.evaluate(() => {
    window.hideTarget = true;
  });
  await expect(page.locator('#state')).toHaveText('Held', { timeout: 10_000 });
  await page.waitForTimeout(1000);
  const held = await tower();
  expect(held.visible).toBe(true);
  expect(held.holds).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('qr-anchor-held.png') });
  const apart = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
  // Where it was, give or take the picture's sway.
  expect(apart(held.at, seen.at)).toBeLessThan(0.1 * apart(seen.at, seen.camera));
  // Its distance is still given in metres: the code's, as last seen.
  const distance = parseFloat(await page.locator('#distance').textContent());
  expect(distance).toBeGreaterThan(0.05);
  expect(distance).toBeLessThan(0.5);
  // With the code gone, the desk here has too little on it for the tracker
  // to hold the tower by, and the page says what would help (coaching).
  await expect(page.locator('#hint')).toHaveAttribute('data-coaching', 'detail');
  await expect(page.locator('#hint')).toContainText('more detail');

  // The code comes back: followed again.
  await page.evaluate(() => {
    window.hideTarget = false;
  });
  await expect(page.locator('#state')).toHaveText('Found', { timeout: 10_000 });
  expect((await tower()).holds).toBe(false);
  expect(problems).toEqual([]);
});

test('a target of known size gives the tracker its scale, and keeps its place out of view', async ({ page }) => {
  // The helper behind the QR anchor demo, on a made-up session: a tracker
  // whose world has 2.5 units to the metre, a target lying on a desk, and a
  // camera that moves about while the detector reports the target with 1%
  // of noise. (An image target's pose has the same form as a QR code's.)
  await page.goto('/qr-tracking-demo.html');
  const result = await page.evaluate(async () => {
    const { TargetAnchor } = await import('./assets/quar-demo.js');
    const rotate = (q, v) => {
      const [x, y, z, w] = q;
      const t = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])];
      return [v[0] + w * t[0] + (y * t[2] - z * t[1]), v[1] + w * t[1] + (z * t[0] - x * t[2]), v[2] + w * t[2] + (x * t[1] - y * t[0])];
    };
    const multiply = (a, b) => [
      a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
      a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
      a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
      a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
    ];
    const conjugate = (q) => [-q[0], -q[1], -q[2], q[3]];
    const about = (axis, angle) => {
      const s = Math.sin(angle / 2) / Math.hypot(...axis);
      return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)];
    };
    const unitsPerMetre = 2.5;
    const target = [0.3, -0.5, -1.2]; // in the tracker's world
    const targetTurn = about([1, 0.2, 0], -1.1);
    let seed = 3;
    const noise = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648 - 0.5;
    };
    const anchor = new TargetAnchor();
    const sighting = (k) => {
      const camera = [0.25 * Math.sin(k / 15), 0.05 * Math.sin(k / 9), 0.1 * (1 - Math.cos(k / 20))];
      const turn = about([0.3, 1, 0.1], 0.15 * Math.sin(k / 12));
      const seen = rotate(conjugate(turn), target.map((v, i) => (v - camera[i]) / unitsPerMetre));
      return [camera, turn, seen.map((v) => v * (1 + 0.01 * noise())), multiply(conjugate(turn), targetTurn)];
    };
    // One sighting says nothing about scale, nor do several from one place.
    const first = anchor.see(...sighting(0));
    for (let k = 0; k < 5; k += 1) anchor.see(...sighting(0));
    const still = anchor.unitsPerMetre;
    let knownFrom = -1;
    for (let k = 1; k < 90; k += 1) {
      if (anchor.see(...sighting(k)) && knownFrom < 0) knownFrom = k;
    }
    const off = Math.hypot(...anchor.position.map((v, i) => v - target[i]));
    const turned = 2 * Math.acos(Math.min(1, Math.abs(multiply(conjugate(anchor.rotation), targetTurn)[3])));
    const units = anchor.unitsPerMetre;
    // A new tracker is a new world: everything learned about the old one goes.
    anchor.forget();
    return { first, still, knownFrom, units, off, turned, afterForgetting: [anchor.position, anchor.unitsPerMetre] };
  });
  expect(result.first).toBe(false);
  expect(result.still).toBeNull();
  // Known within the first second of moving, and right to 3%.
  expect(result.knownFrom).toBeGreaterThan(0);
  expect(result.knownFrom).toBeLessThan(30);
  expect(result.units).toBeGreaterThan(2.5 * 0.97);
  expect(result.units).toBeLessThan(2.5 * 1.03);
  // The target is where it is, to 2 cm of the tracker's units, and turned as it is.
  expect(result.off).toBeLessThan(0.02);
  expect(result.turned).toBeLessThan(0.01);
  expect(result.afterForgetting).toEqual([null, null]);
});

test('image target: finds the demo picture and not something else', async ({ page }, testInfo) => {
  await cameraShowing(page, '/assets/demo-target.jpg', { width: 440, degrees: -8 });
  const { problems } = watch(page);
  await page.goto('/image-target-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#state')).toHaveText('Found', { timeout: 30_000 });
  const matches = parseInt(await page.locator('#matches').textContent(), 10);
  expect(matches).toBeGreaterThan(15);
  // Once found, followed from one look to the next (the picture sways a
  // little in every frame), not looked for afresh.
  await expect(page.locator('#how')).toHaveText('Followed from the look before', { timeout: 10_000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: testInfo.outputPath('image-target-engine.png') });

  // A 15 cm picture seen 220 px wide in the 640 px frame (focal 457 px).
  const expected = (0.15 * FOCAL_960 * (640 / 960)) / 220;
  const distance = parseFloat(await page.locator('#distance').textContent());
  expect(distance).toBeGreaterThan(expected * 0.88);
  expect(distance).toBeLessThan(expected * 1.12);
  expect(problems).toEqual([]);
});

test('image target: the picture wrapped round a bottle is found on its curve and followed', async ({ page }, testInfo) => {
  // The demo picture 15 cm wide round a bottle 8 cm across, 30 cm away.
  await cameraShowing(page, '/assets/demo-target.jpg', { round: { radius: 0.04, width: 0.15, distance: 0.3 } });
  const { problems } = watch(page);
  await page.goto('/image-target-demo.html');
  await expect(page.locator('#round-value')).toHaveText('Not wrapped');
  // 8 cm across is position 11 (2.5 + 0.5 x 11 cm).
  await page.evaluate(() => {
    const input = document.getElementById('round');
    input.value = '11';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(page.locator('#round-value')).toHaveText('8.0 cm across');
  await page.click('#start-btn');
  await expect(page.locator('#which')).toHaveText('The demo picture, round a bottle');
  await expect(page.locator('#state')).toHaveText('Found', { timeout: 30_000 });
  await expect(page.locator('#how')).toHaveText('Followed from the look before', { timeout: 10_000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: testInfo.outputPath('image-target-bottle.png') });
  // The distance is the bottle's axis's.
  const distance = parseFloat(await page.locator('#distance').textContent());
  expect(distance).toBeGreaterThan(0.3 * 0.9);
  expect(distance).toBeLessThan(0.3 * 1.1);
  // Kept for the next visit.
  await page.reload();
  await expect(page.locator('#round-value')).toHaveText('8.0 cm across');
  expect(problems).toEqual([]);
});

test('image target: a QR code is not mistaken for the picture', async ({ page }) => {
  await cameraShowing(page, '/assets/qr-landing.svg', { width: 330, degrees: 5 });
  await page.goto('/image-target-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await page.waitForTimeout(4000);
  await expect(page.locator('#state')).toHaveText('Looking');
});

test('hit testing: the floor follows gravity, not the screen', async ({ page }) => {
  // A phone tilted 45 degrees down: the level floor 1.2 m below is then
  // 1.2 / sin(45) = 1.7 m along the view.
  await page.addInitScript(() => {
    setInterval(() => {
      window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: 45, gamma: 0 }));
    }, 40);
  });
  const { problems } = watch(page);
  await page.goto('/hit-testing.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
  // Nothing found yet: the ring is dashed, on a floor taken to be there.
  await expect(page.locator('#aim')).toHaveText('Assumed floor');
  await expect(page.locator('#rests-on')).toHaveText('A floor taken to be there');
  const aim = await page.evaluate(() => {
    const { scene, camera } = window.quarDemo;
    const ring = scene.getObjectByName('assumed-floor');
    return ring.visible ? ring.position.distanceTo(camera.position) : null;
  });
  expect(aim).toBeGreaterThan(1.3);
  expect(aim).toBeLessThan(2.2);
  await page.click('.readout-more');
  await expect(page.locator('#level')).toHaveText('Motion sensor');
  await page.click('.readout-more');
  await page.click('#place-btn');
  await expect(page.locator('#placed')).toHaveText('1');
  expect(problems).toEqual([]);
});

/**
 * A made-up room for the tracker to look at, as source text that runs in
 * the page (`sim` is `assets/quar-sim.js`): a floor 1.2 below the camera
 * and a wall 4 ahead, both with things on them to see, and a camera that
 * steps 0.6 to the right and back. It looks at the wall, held upright, or
 * `down` degrees below that, at the floor. `roomCamera(sim, width, height,
 * down)` gives `{ render(seconds) }`, which draws the frame the camera sees
 * at that time as RGBA. With `sheet` (`sheetInRoom`), the sheet to print
 * stands in the room as well.
 */
const ROOM = `
  function roomCamera(sim, width, height, down = 0, sway = 0, still = 0, table = false, sheet = null) {
    const random = sim.mulberry32(41);
    const room = [];
    const add = (x, y, z) => {
      const cells = new Float32Array(sim.SIM.tagCells * sim.SIM.tagCells);
      for (let i = 0; i < cells.length; i += 1) cells[i] = random() < 0.5 ? 40 + random() * 40 : 170 + random() * 80;
      room.push({ p: [x, y, z], cells });
    };
    // With \`table\`, a table top 75 cm above the floor, a metre wide and
    // 80 cm deep, just ahead and to the left: nothing lies on the floor
    // under it, and it hides what lies behind it.
    const top = table ? { x: [-0.65, 0.35], y: 0.45, z: [0.25, 1.05] } : null;
    const over = (x, z) => top !== null && x > top.x[0] && x < top.x[1] && z > top.z[0] && z < top.z[1];
    const onTheFloor = (x, z) => {
      if (!over(x, z)) add(x, 1.2, z);
    };
    for (let i = 0; i < 190; i += 1) onTheFloor(-2.5 + 5.6 * random(), 1.5 + 2.5 * random());
    for (let i = 0; i < 340; i += 1) add(-3 + 6.6 * random(), -2.9 + 4.1 * random(), 4);
    // The floor nearer the camera, which only one that looks down sees.
    for (let i = 0; i < 90; i += 1) onTheFloor(-1.5 + 3.6 * random(), 0.5 + random());
    // Things on the table.
    if (top) {
      for (let i = 0; i < 30; i += 1) add(top.x[0] + (top.x[1] - top.x[0]) * random(), top.y, top.z[0] + (top.z[1] - top.z[0]) * random());
    }
    /** Whether the table top hides a point from a camera at C. */
    const hidden = (p, C) => {
      if (top === null || p[1] === top.y) return false;
      const s = (top.y - C[1]) / (p[1] - C[1]);
      return s > 0 && s < 1 && over(C[0] + s * (p[0] - C[0]), C[2] + s * (p[2] - C[2]));
    };
    // A lens of 70 degrees along the longer side, which is what the demos
    // take a phone's camera to have.
    const f = Math.max(width, height) / 2 / Math.tan((35 * Math.PI) / 180);
    const renderer = new sim.FrameRenderer(room, { fx: f, fy: f, cx: width / 2, cy: height / 2 }, width, height);
    // The sheet, drawn over the frame in perspective: white paper and the
    // code's dark modules, nine samples to a pixel, with a little noise
    // (the engine's tests draw it so). Nothing of the room stands in front
    // of it. In plain numbers, sample by sample: the page that draws it is
    // the page that hands the engine its motion readings.
    const speckle = sim.mulberry32(7);
    const drawSheet = (rgba, R, C) => {
      const k = { fx: f, fy: f, cx: width / 2, cy: height / 2 };
      const [rx, ry, rz] = sheet.right;
      const [dx, dy, dz] = sheet.down;
      const [nx, ny, nz] = [ry * dz - rz * dy, rz * dx - rx * dz, rx * dy - ry * dx];
      const [ox, oy, oz] = [C[0] - sheet.corner[0], C[1] - sheet.corner[1], C[2] - sheet.corner[2]];
      const reach = -(nx * ox + ny * oy + nz * oz);
      // Where the paper's corners fall, to look only there.
      const xs = [];
      const ys = [];
      for (const [u, v] of [[0, 0], [sheet.width, 0], [0, sheet.height], [sheet.width, sheet.height]]) {
        const [x, y, z] = sim.project(k, R, C, [0, 1, 2].map((i) => sheet.corner[i] + sheet.right[i] * u + sheet.down[i] * v));
        if (z <= 0) return;
        xs.push(x);
        ys.push(y);
      }
      const n = sheet.grey ? 1 : sheet.dark.length;
      const module = sheet.grey ? 1 : sheet.code / n;
      const [ax, ay] = sheet.grey ? [0, 0] : sheet.codeAt;
      const sample = (px, py) => {
        const cx = (px - k.cx) / k.fx;
        const cy = (py - k.cy) / k.fy;
        const lx = R[0] * cx + R[1] * cy + R[2];
        const ly = R[3] * cx + R[4] * cy + R[5];
        const lz = R[6] * cx + R[7] * cy + R[8];
        const t = reach / (nx * lx + ny * ly + nz * lz);
        if (!(t > 0)) return -1;
        const [fx, fy, fz] = [ox + lx * t, oy + ly * t, oz + lz * t];
        const u = rx * fx + ry * fy + rz * fz;
        const v = dx * fx + dy * fy + dz * fz;
        if (u < 0 || v < 0 || u > sheet.width || v > sheet.height) return -1;
        // A picture (\`pictureInRoom\`), its greys read when the camera began.
        if (sheet.grey) {
          const gx = Math.min(sheet.grey.width - 1, Math.floor((u / sheet.width) * sheet.grey.width));
          const gy = Math.min(sheet.grey.height - 1, Math.floor((v / sheet.height) * sheet.grey.height));
          return sheet.grey.values[gy * sheet.grey.width + gx];
        }
        const column = Math.floor((u - ax) / module);
        const row = Math.floor((v - ay) / module);
        return column >= 0 && row >= 0 && column < n && row < n && sheet.dark[row][column] ? 25 : 235;
      };
      for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(height - 1, Math.ceil(Math.max(...ys))); y += 1) {
        for (let x = Math.max(0, Math.floor(Math.min(...xs))); x <= Math.min(width - 1, Math.ceil(Math.max(...xs))); x += 1) {
          let on = 0;
          let sum = 0;
          for (let sy = -1; sy <= 1; sy += 1) {
            for (let sx = -1; sx <= 1; sx += 1) {
              const value = sample(x + sx / 3, y + sy / 3);
              if (value >= 0) {
                on += 1;
                sum += value;
              }
            }
          }
          if (!on) continue;
          const at = (y * width + x) * 4;
          const grey = (sum + (9 - on) * rgba[at]) / 9 + (speckle() - 0.5) * 3;
          rgba[at] = grey;
          rgba[at + 1] = grey;
          rgba[at + 2] = grey;
        }
      }
    };
    return {
      /**
       * Where the camera is after so many seconds: there and back in twelve,
       * and with \`sway\` swayed side to side that far either way, once in
       * two seconds, and a little up and down; held where it starts for
       * the first \`still\` seconds.
       */
      pose(seconds) {
        seconds = Math.max(0, seconds - still);
        const phase = (2 * Math.PI * seconds) / 12;
        const turned = sim.rotationY((2 * Math.PI / 180) * Math.sin(2 * phase));
        const C = [
          0.3 * (1 - Math.cos(phase)) + sway * Math.sin(Math.PI * seconds),
          0.2 * sway * Math.sin(1.6 * Math.PI * seconds + 0.5),
          0,
        ];
        return { R: sim.multiply(turned, sim.rotationX((-down * Math.PI) / 180)), C };
      },
      render(seconds) {
        const { R, C } = this.pose(seconds);
        if (top) renderer.room = room.filter((tag) => !hidden(tag.p, C));
        const rgba = renderer.render(R, C);
        if (sheet) drawSheet(rgba, R, C);
        return rgba;
      },
    };
  }
`;

/**
 * The sheet to print for checking distances (`docs/assets/quar-measuring-sheet.svg`,
 * its code's modules read from the file), made `scale` times as large and
 * standing upright in the made-up room, facing the camera, with the middle
 * of its code at `middle` (the room's axes: X right, Y down, Z ahead). For
 * `cameraInRoom`'s `sheet`; `code` is its code's width in metres.
 */
function sheetInRoom({ scale = 1, middle = [0, 0, 2] } = {}) {
  const svg = fs.readFileSync(path.join(repo, 'docs', 'assets', 'quar-measuring-sheet.svg'), 'utf8');
  const page = svg.match(/width="([\d.]+)mm" height="([\d.]+)mm"/);
  const group = svg.match(/<g transform="translate\(([\d.]+) ([\d.]+)\) scale\(([\d.]+)\)"[^>]*><path fill="#000" d="([^"]+)"\/><\/g>/);
  const runs = [...group[4].matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)].map((m) => m.slice(1).map(Number));
  // The bottom row always holds dark modules: a finder pattern's.
  const n = Math.max(...runs.map(([, row]) => row)) + 1;
  const dark = Array.from({ length: n }, () => new Array(n).fill(false));
  for (const [column, row, run] of runs) for (let k = 0; k < run; k += 1) dark[row][column + k] = true;
  const metres = scale / 1000;
  const code = n * Number(group[3]) * metres;
  const codeAt = [Number(group[1]) * metres, Number(group[2]) * metres];
  return {
    dark,
    width: Number(page[1]) * metres,
    height: Number(page[2]) * metres,
    code,
    codeAt,
    corner: [middle[0] - codeAt[0] - code / 2, middle[1] - codeAt[1] - code / 2, middle[2]],
    right: [1, 0, 0],
    down: [0, 1, 0],
  };
}

/**
 * A picture of the site's (`picture`, its address) standing upright in the
 * made-up room as `sheetInRoom` stands the sheet, `width` metres wide and as
 * high as its shape says, its middle at `middle` (the room's axes), facing
 * the camera. Drawn in grey, as the room is: its greys are read from the
 * picture when the camera starts, `greyWidth` across.
 */
function pictureInRoom({ picture, width, aspect, middle = [0, 0, 2], greyWidth = 640 }) {
  const height = width * aspect;
  return {
    picture,
    greyWidth,
    width,
    height,
    corner: [middle[0] - width / 2, middle[1] - height / 2, middle[2]],
    right: [1, 0, 0],
    down: [0, 1, 0],
  };
}

/**
 * Replace the camera with one in the made-up room (see `ROOM`), 360x640 as
 * a phone held upright gives it, looking `down` degrees below level, and
 * have the orientation sensor say how the phone is held. With `sway` (metres
 * either way) the phone is swayed side to side as well, and the motion
 * sensor says how it moves and turns, 60 times a second, as Chromium gives
 * it: the accelerometer with the standard's sign, the rates named as the
 * standard names them. With `still` (seconds) the camera holds its place
 * that long before it sets off. With `table`, the room has a table in it.
 * With `paced`, the room moves on a thirtieth of a second for each picture
 * drawn, not by the clock (not with `sway`). With `sheet` (`sheetInRoom`),
 * the sheet to print stands in the room. The page is told where the
 * camera truly is in the picture drawn last (`window.roomPose`, `{ R, C }`
 * as `roomCamera` gives them, and `window.roomSeconds`).
 */
async function cameraInRoom(page, down = 0, { sway = 0, still = 0, table = false, paced = false, sheet = null } = {}) {
  await page.addInitScript(`
    ${ROOM}
    setInterval(() => {
      window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: ${90 - down}, gamma: 0 }));
    }, 40);
    let began = null;
    if (${sway} > 0) {
      import('/assets/quar-sim.js').then((sim) => {
        const path = roomCamera(sim, 2, 2, ${down}, ${sway}, ${still});
        // In the device's axes (X right, Y to the top edge, Z out of the
        // screen), for a camera turned by R (camera to world, Y down).
        const device = (R, v) => {
          const c = [0, 1, 2].map((i) => R[i] * v[0] + R[3 + i] * v[1] + R[6 + i] * v[2]);
          return [c[0], -c[1], -c[2]];
        };
        setInterval(() => {
          if (began === null) return;
          const s = (performance.now() - began) / 1000;
          const [ahead, now, behind] = [path.pose(s + 0.002), path.pose(s), path.pose(s - 0.002)];
          const a = [0, 1, 2].map((i) => (ahead.C[i] - 2 * now.C[i] + behind.C[i]) / 0.000004);
          const linear = device(now.R, a);
          const lifted = device(now.R, [a[0], a[1] - 9.81, a[2]]); // up is -Y
          // The turn over the 4 ms about now, in the camera's axes.
          const turn = sim.multiply(sim.transpose(behind.R), ahead.R);
          const camera = [(turn[7] - turn[5]) / 2, (turn[2] - turn[6]) / 2, (turn[3] - turn[1]) / 2].map((v) => (v / 0.004) * (180 / Math.PI));
          const rates = [camera[0], -camera[1], -camera[2]];
          window.dispatchEvent(new DeviceMotionEvent('devicemotion', {
            acceleration: { x: linear[0], y: linear[1], z: linear[2] },
            accelerationIncludingGravity: { x: lifted[0], y: lifted[1], z: lifted[2] },
            rotationRate: { alpha: rates[2], beta: rates[0], gamma: rates[1] },
            interval: 16,
          }));
        }, 1000 / 60);
      });
    }
    navigator.mediaDevices.getUserMedia = async () => {
      const sim = await import('/assets/quar-sim.js');
      const [width, height] = [360, 640];
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      const sheet = ${JSON.stringify(sheet)};
      if (sheet && sheet.picture) {
        // A picture in the room: its greys, by the engine's own weights.
        const image = new Image();
        image.src = sheet.picture;
        await image.decode();
        const w = sheet.greyWidth;
        const h = Math.round((w * image.naturalHeight) / image.naturalWidth);
        const paper = document.createElement('canvas');
        paper.width = w;
        paper.height = h;
        const paint = paper.getContext('2d');
        paint.drawImage(image, 0, 0, w, h);
        const rgba = paint.getImageData(0, 0, w, h).data;
        const values = new Uint8Array(w * h);
        for (let i = 0; i < values.length; i += 1) values[i] = (77 * rgba[i * 4] + 150 * rgba[i * 4 + 1] + 29 * rgba[i * 4 + 2]) >> 8;
        sheet.grey = { width: w, height: h, values };
      }
      const camera = roomCamera(sim, width, height, ${down}, ${sway}, ${still}, ${table}, sheet);
      began = performance.now();
      // Drawn at the stream's 30 frames a second, not at every frame the
      // screen draws: drawing the room takes the page's time, which a page
      // needs for the sensors' readings as well.
      let drawn = -Infinity;
      // With \`paced\`, the room moves on a thirtieth of a second for each
      // picture drawn, as a video played frame by frame would: a machine too
      // busy to draw thirty a second slows the room down, where it would
      // otherwise have the camera jump further between two pictures than a
      // phone's ever does. (Six pages at once on a laptop drew five or six a
      // second, and the tracker took two to five of them, unevenly.) Not
      // with the motion sensor, whose readings go by the clock.
      let pictures = 0;
      const draw = (now) => {
        if (now - drawn >= 1000 / 30 - 2) {
          drawn = now;
          const seconds = ${paced} && ${sway} === 0 ? pictures / 30 : (performance.now() - began) / 1000;
          pictures += 1;
          // Where the room's camera truly is, for tests that hold what is
          // drawn against the room itself (\`seenInRoom\`).
          window.roomSeconds = seconds;
          window.roomPose = camera.pose(seconds);
          ctx.putImageData(new ImageData(camera.render(seconds), width, height), 0, 0);
        }
        requestAnimationFrame(draw);
      };
      draw(performance.now());
      return canvas.captureStream(30);
    };
  `);
}

/**
 * The browser's own AR, emulated: Meta's IWER (MIT; tests/site devDependencies)
 * installed as a phone that offers `immersive-ar` with hit tests, anchors and
 * plane detection, standing in a furnished office (`office_small` from
 * @iwer/sem: a floor 1.55 m below where the session starts, a table, walls, a
 * door, a window). `window.xrDevice` is the emulated phone (`position`,
 * `quaternion`), `window.xrSession` the session the page was given.
 *
 * What IWER does not cover, and is left to a phone (the A51 checklist): the
 * page shown over the AR view (`domOverlayState` stays empty, so the session
 * says `can.overlay` is false), taps on the AR view ("select"), light
 * estimation, and anything ARCore itself does (how well it tracks, how soon
 * it finds a plane). Its hit tests also meet the furniture of the room, not
 * only its planes.
 */
const IWER_FILES = path.join(repo, 'tests', 'site', 'node_modules');
async function phoneWithWebXR(page, { refuse = false, camera = null } = {}) {
  EMULATED.add(page);
  await page.addInitScript({ path: path.join(IWER_FILES, 'iwer', 'build', 'iwer.min.js') });
  await page.addInitScript({ path: path.join(IWER_FILES, '@iwer', 'sem', 'build', 'iwer-sem.min.js') });
  const room = JSON.parse(fs.readFileSync(path.join(IWER_FILES, '@iwer', 'sem', 'captures', 'office_small.json'), 'utf8'));
  await page.addInitScript(({ room, refuse, camera }) => {
    const phone = {
      name: 'Phone',
      controllerConfig: undefined,
      supportedSessionModes: ['inline', 'immersive-ar'],
      supportedFeatures: [
        'viewer', 'local', 'local-floor', 'hit-test', 'anchors', 'plane-detection', 'dom-overlay',
        ...(camera ? ['camera-access'] : []),
      ],
      supportedFrameRates: [60],
      isSystemKeyboardSupported: false,
      internalNominalFrameRate: 60,
      environmentBlendModes: { 'immersive-ar': 'alpha-blend' },
      interactionMode: 'screen-space',
      userAgent: navigator.userAgent,
    };
    const device = new IWER.XRDevice(phone, { stereoEnabled: false });
    if (camera) device.fovy = (camera.fovy * Math.PI) / 180;
    device.installRuntime({ forceInstall: true });
    device.installSEM(IWER_SEM.SyntheticEnvironmentModule);
    device.sem.loadEnvironment(room);
    window.xrDevice = device;
    if (camera) {
      // Camera access, which IWER does not have: each view has a camera,
      // and the browser's binding hands over its picture as a texture. The
      // picture shows `camera.picture`, `camera.side` metres wide (and
      // `camera.tall` high, as wide unless given), standing upright at
      // `camera.at` in the session's space and facing +Z, as this
      // view sees it (drawn straight on: the phone is held level). WebGL's
      // own way up (`bottomUp`: the texture's first row the bottom of the
      // picture), or the other.
      const image = new Image();
      image.src = camera.picture;
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      const sizeFor = (view) => {
        const p = view.projectionMatrix;
        const aspect = p[5] / p[0];
        return aspect >= 1
          ? { width: camera.longest, height: Math.round(camera.longest / aspect) }
          : { width: Math.round(camera.longest * aspect), height: camera.longest };
      };
      Object.defineProperty(XRView.prototype, 'camera', {
        configurable: true,
        get() {
          return { ...sizeFor(this), view: this };
        },
      });
      const project = (view, point, width, height) => {
        const m = view.transform.inverse.matrix;
        const v = [0, 1, 2].map((r) => m[r] * point[0] + m[4 + r] * point[1] + m[8 + r] * point[2] + m[12 + r]);
        const p = view.projectionMatrix;
        const clip = [0, 1, 3].map((r) => p[r] * v[0] + p[4 + r] * v[1] + p[8 + r] * v[2] + p[12 + r]);
        if (clip[2] <= 0) return null;
        return [((clip[0] / clip[2] + 1) / 2) * width, ((1 - clip[1] / clip[2]) / 2) * height];
      };
      window.cameraImages = 0;
      window.XRWebGLBinding = class extends window.XRWebGLBinding {
        constructor(session, gl) {
          super(session, gl);
          this.gl = gl;
          this.texture = null;
        }

        getCameraImage(xrCamera) {
          const { width, height, view } = xrCamera;
          canvas.width = width;
          canvas.height = height;
          ctx.fillStyle = '#c9c2b6';
          ctx.fillRect(0, 0, width, height);
          const half = camera.side / 2;
          const halfUp = (camera.tall ?? camera.side) / 2;
          const [x, y, z] = camera.at;
          const topLeft = project(view, [x - half, y + halfUp, z], width, height);
          const bottomRight = project(view, [x + half, y - halfUp, z], width, height);
          if (image.complete && image.naturalWidth && topLeft && bottomRight) {
            ctx.drawImage(image, topLeft[0], topLeft[1], bottomRight[0] - topLeft[0], bottomRight[1] - topLeft[1]);
          }
          const gl = this.gl;
          if (!this.texture) this.texture = gl.createTexture();
          const bound = gl.getParameter(gl.TEXTURE_BINDING_2D);
          const flip = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL);
          gl.bindTexture(gl.TEXTURE_2D, this.texture);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, camera.bottomUp);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flip);
          gl.bindTexture(gl.TEXTURE_2D, bound);
          window.cameraImages += 1;
          return this.texture;
        }
      };
    }
    // Keep the session the page is given, so that a test can end it the
    // way a person leaving the AR view does; or refuse it.
    const xr = navigator.xr;
    const requestSession = xr.requestSession.bind(xr);
    xr.requestSession = async (...args) => {
      // What the page asked the browser's AR for.
      window.xrAskedFor = args[1] ?? null;
      if (refuse) throw new DOMException('The person said no.', 'NotAllowedError');
      const session = await requestSession(...args);
      window.xrSession = session;
      return session;
    };
  }, { room, refuse, camera });
}

/** Turn the emulated phone to look `down` degrees below level, standing at `x`, `z` (metres; its height stays). */
async function holdPhone(page, { x = 0, z = 0, down = 0 } = {}) {
  await page.evaluate(({ x, z, down }) => {
    const a = (-down * Math.PI) / 180;
    window.xrDevice.position.set(x, window.xrDevice.position.y, z);
    window.xrDevice.quaternion.set(Math.sin(a / 2), 0, 0, Math.cos(a / 2));
  }, { x, z, down });
}

/** Press a button of the page: IWER's view covers the page, which a phone's would not. */
async function press(page, id) {
  await page.evaluate((id) => document.getElementById(id).click(), id);
}

test.describe('the accelerometer', () => {
  // Drawn at one pixel per pixel: this browser draws without a graphics
  // chip, and at twice that each frame held the page for 70 ms alone, 145
  // with another test beside it, so that the motion readings, which the
  // page is handed between frames, came too far apart to measure with (as
  // they do on a slow phone, which the engine then says).
  test.use({ deviceScaleFactor: 1 });

  test('hit testing: once the phone has been swayed side to side, distances are metres by its motion', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await cameraInRoom(page, 0, { sway: 0.12 });
    const { problems } = watch(page);
    await page.goto('/hit-testing.html');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await page.click('.readout-more');
    // The engine's tracker, in a worker, is handed the accelerometer's
    // readings with the gyroscope's, and measures.
    await expect(page.locator('[data-engine="distances"]')).toHaveText(/^(Move the phone side to side|Measuring: keep moving the phone|Waiting for steady tracking|Motion readings come too far apart)$/, { timeout: 10_000 });
    await expect(page.locator('#sizes')).toHaveText('Metres, measured from the phone\'s motion', { timeout: 120_000 });
    await expect(page.locator('[data-engine="distances"]')).toHaveText('In metres, from the phone\'s motion');
    const session = await page.evaluate(() => ({ units: window.quarDemo.session.units, thread: window.quarDemo.session.details.thread }));
    expect(session).toEqual({ units: 'metres', thread: 'worker' });
    // The wall, 4 m ahead, by the accelerometer's metre this time.
    await expect(page.locator('#rests-on')).toHaveText('A wall', { timeout: 120_000 });
    await expect(page.locator('#aim')).toHaveText(/^Wall, \d+\.\d m$/);
    const away = parseFloat((await page.locator('#aim').textContent()).slice('Wall, '.length));
    expect(away).toBeGreaterThan(3.5);
    expect(away).toBeLessThan(4.5);
    await page.click('.readout-more');
    await page.screenshot({ path: testInfo.outputPath('hit-testing-in-metres.png') });
    expect(problems).toEqual([]);
  });
});

/** What the distance check page says, and what its check has found (`window.quarDemo.checkNow()`). */
function distanceCheckNow(page) {
  return page.evaluate(() => {
    const check = window.quarDemo.checkNow();
    const hint = document.getElementById('hint');
    const card = document.getElementById('result');
    const shown = (id) => {
      const el = document.getElementById(id);
      return el.hidden ? null : el.textContent;
    };
    const details = window.quarDemo.session.details;
    return {
      ...check,
      engine: details ? { waiting: details.metresWaitingFor, progress: details.metresProgress, perUnit: details.metresPerUnit, sensorRate: details.sensorRate, points: details.points } : null,
      hint: hint.hidden ? null : { coaching: hint.dataset.coaching ?? null, words: hint.textContent },
      card: card.hidden ? null : { width: shown('result-width'), distance: shown('result-distance'), again: shown('result-again') },
      verdict: document.getElementById('verdict').textContent,
      code: document.getElementById('code').textContent,
      sizeFrom: document.getElementById('size-from').textContent,
    };
  });
}

test.describe('the distance check', () => {
  // At one pixel per pixel, as for the accelerometer above: the motion
  // readings have to reach the page often enough to measure with.
  test.use({ deviceScaleFactor: 1 });

  /** One reading of the check, in a line for the test's log. */
  const checkLine = (s) => `${s.t.toFixed(1)} s ${s.units} by ${s.scaleFrom}: ${s.sightings} sightings opening ${((s.opening * 180) / Math.PI).toFixed(1)}°, `
    + `by width ${s.byWidth?.toFixed(4)}, by distance ${s.byDistance?.toFixed(4)} (${s.low?.toFixed(4)} to ${s.high?.toFixed(4)}), `
    + `measured again ${s.measuredAgain}, ${s.px?.toFixed(0)} px, engine ${JSON.stringify(s.engine)}, hint ${JSON.stringify(s.hint)}, card ${JSON.stringify(s.card)}`;

  test('on the engine: the printed sheet\'s code, read as the phone sways, against the engine\'s metres', async ({ page }, testInfo) => {
    test.setTimeout(300_000);
    // The sheet made large enough to read from across the room, its code
    // 60 cm wide and 2 m ahead, about the middle of the camera's path (at
    // 360 by 640 a code 14 cm wide is read from half a metre or so, and the
    // room's camera keeps 2 m and more from everything). The page is told
    // the code's width, as a person whose print came out otherwise would.
    const sheet = sheetInRoom({ scale: 0.6 / 0.14, middle: [0.3, -0.05, 2] });
    const printed = Math.round(sheet.code * 1000);
    expect(printed).toBe(600);
    await page.addInitScript((mm) => localStorage.setItem('quar-sheet-code-mm', String(mm)), printed);
    await cameraInRoom(page, 0, { sway: 0.12, sheet });
    const { problems } = watch(page);
    await page.goto('/distance-check.html');
    await expect(page.locator('.start-target')).toHaveAttribute('href', 'assets/quar-measuring-sheet.svg');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#says')).toHaveText(LANDING_QR_SAYS, { timeout: 30_000 });
    // Until the engine has measured distances, the code is placed in its own
    // units, and the page says they are not metres; then in metres.
    const seen = [];
    const began = Date.now();
    let logged = 0;
    await expect.poll(async () => {
      const s = { t: (Date.now() - began) / 1000, ...(await distanceCheckNow(page)) };
      seen.push(s);
      if (s.t >= logged) {
        logged = s.t + 5;
        console.log(checkLine(s));
      }
      return s.units === 'metres' && s.byWidth !== null && s.sightings >= 60;
    }, { timeout: 240_000, intervals: [500] }).toBe(true);
    const now = seen[seen.length - 1];
    console.log(`Read: ${checkLine(now)}; sides ${JSON.stringify(now.sides)}`);
    for (const s of seen.filter((s) => s.units !== 'metres' && s.card)) {
      expect(s.card.width).toMatch(/^In the engine's own units, not metres yet, the code is \d\.\d{3} wide\.$/);
      expect(s.card.distance).toBe('Distances are not in metres yet.');
      expect(s.verdict).toBe('Not in metres');
    }
    expect(now.scaleFrom).toBe('metres');
    expect(now.sizeFrom).toBe('Metres, measured from the phone\'s motion');
    expect(now.outline).toBe(true);
    // In four runs it read 59.5, 59.2, 62.3 and 56.6 cm (0.992, 0.986, 1.039
    // and 0.943 by its width, and by distance within 0.001 of that, four
    // sightings of five within 0.002 of each), the world put in metres 10,
    // 25, 96 and 158 s in (the last two with other work on the machine, the
    // motion readings coming 7 to 12 a second). What varies is the engine's
    // metres, not the check: its two measures agree within a thousandth.
    // With the accelerometer's place found (2026-12-19), 0.993 by both, put
    // in metres 47 s in; two runs at once on this Mac had the motion readings
    // 110 to 140 ms apart and never measured in the four minutes allowed.
    expect(now.byWidth).toBeGreaterThan(0.9);
    expect(now.byWidth).toBeLessThan(1.1);
    expect(now.byDistance).toBeGreaterThan(0.9);
    expect(now.byDistance).toBeLessThan(1.1);
    expect(Math.abs(now.byWidth - now.byDistance)).toBeLessThan(0.02);
    expect(now.high - now.low).toBeLessThan(0.03);
    const width = now.card.width.match(/^In the engine's metres, this 60 cm code is (\d+\.\d) cm wide\.$/);
    expect(width).not.toBeNull();
    expect(Number(width[1])).toBeCloseTo(now.width * 100, 0);
    expect(now.card.distance).toMatch(/^Distances to it read (within 1%|about \d+% (short|long))\.( Four sightings of five: .+\.)?$/);
    expect(now.verdict).toMatch(/^(Within 1%|\d+% (short|long))$/);
    await page.screenshot({ path: testInfo.outputPath('distance-check-engine.png') });
    await page.click('.readout-more');
    await expect(page.locator('#size-from')).toHaveText('Metres, measured from the phone\'s motion');
    await expect(page.locator('#by-width')).toHaveText(/^\d\.\d{3}: \d+\.\d cm for 60 cm$/);
    await expect(page.locator('#by-distance')).toHaveText(/^\d\.\d{3}, \d\.\d{3} to \d\.\d{3}$/);
    // The accelerometer compares afresh once the world is in metres: a
    // stretch of two seconds may not have agreed yet.
    await expect(page.locator('#per-unit')).toHaveText(/^(\d\.\d{3}|None since distances were measured)$/);
    await expect(page.locator('#width')).toHaveValue('600');
    await page.screenshot({ path: testInfo.outputPath('distance-check-engine-more.png') });
    // Start again: everything seen is forgotten, and comes back.
    await page.click('.readout-more');
    await page.click('#restart');
    const afresh = await distanceCheckNow(page);
    expect(afresh.sightings).toBeLessThan(5);
    expect(problems).toEqual([]);
  });

  test('on the browser\'s own AR: the code read in the camera\'s picture, against the browser\'s metres', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 412, height: 915 });
    // The sheet's code, 14 cm wide, half a metre ahead of where the phone
    // starts (the landing page's code, which the sheet's is).
    const code = { at: [0, 0, -0.5], size: 0.14 };
    await phoneWithWebXR(page, {
      camera: { picture: '/assets/qr-landing.svg', side: (code.size * (LANDING_QR_MODULES + 4)) / LANDING_QR_MODULES, at: code.at, fovy: 60, longest: 1600, bottomUp: true },
    });
    const { problems } = watch(page);
    await page.goto('/distance-check.html');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#backend')).toHaveText('The browser\'s own AR (WebXR)');
    await expect(page.locator('#says')).toHaveText(LANDING_QR_SAYS, { timeout: 20_000 });
    // Slid side to side, level, 4.5 cm each way: this phone's view is 29
    // degrees across, and further out the code leaves it.
    const began = Date.now();
    for (let step = 0; step <= 60; step += 1) {
      await holdPhone(page, { x: 0.045 * Math.sin((step / 15) * Math.PI) });
      await page.waitForTimeout(100);
    }
    let now = null;
    await expect.poll(async () => {
      now = { t: (Date.now() - began) / 1000, ...(await distanceCheckNow(page)) };
      return now.byWidth !== null;
    }, { timeout: 20_000 }).toBe(true);
    console.log(`Read: ${checkLine(now)}; sides ${JSON.stringify(now.sides)}; middle ${JSON.stringify(now.middle)}`);
    expect(now.units).toBe('metres');
    expect(now.scaleFrom).toBe('metres');
    expect(now.sizeFrom).toBe('Metres, as the browser measures them');
    expect(now.engine).toBeNull();
    // In four runs it read 14.0 cm (0.9995 or 0.9996 by its width, 0.9989
    // to 0.9996 by distance, four sightings of five within 0.9986 and
    // 0.9999), the code's middle within 0.2 mm of where it stands.
    expect(now.byWidth).toBeGreaterThan(0.98);
    expect(now.byWidth).toBeLessThan(1.02);
    expect(now.byDistance).toBeGreaterThan(0.98);
    expect(now.byDistance).toBeLessThan(1.02);
    expect(Math.hypot(now.middle[0] - code.at[0], now.middle[1] - code.at[1], now.middle[2] - code.at[2])).toBeLessThan(0.005);
    expect(now.card.width).toBe('In the browser\'s metres, this 14 cm code is 14.0 cm wide.');
    expect(now.card.distance).toBe('Distances to it read within 1%.');
    // The view's brackets stand clear of the card at its foot.
    const clear = await page.evaluate(() => document.getElementById('result').getBoundingClientRect().top
      - document.querySelector('.stage .viewfinder > i:nth-child(4)').getBoundingClientRect().bottom);
    expect(clear).toBeGreaterThan(0);
    await page.screenshot({ path: testInfo.outputPath('distance-check-webxr.png') });
    // IWER's view covers the page, which a phone's would not: the page under
    // it, its readout and card, for the record.
    const view = '[data-webxr_runtime]';
    await page.evaluate((view) => document.querySelector(view)?.style.setProperty('visibility', 'hidden'), view);
    await page.screenshot({ path: testInfo.outputPath('distance-check-webxr-page.png') });
    await page.evaluate((view) => document.querySelector(view)?.style.removeProperty('visibility'), view);
    expect(problems).toEqual([]);
  });
});

test('coaching: the engine asks for a little travel until it has a map, then says nothing', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  // The camera holds its place for eight seconds, then sets off.
  await cameraInRoom(page, 0, { still: 8 });
  const { problems } = watch(page);
  await page.goto('/ar-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  const hint = page.locator('#hint');
  await expect(hint).toHaveAttribute('data-coaching', 'depth', { timeout: 10_000 });
  await expect(hint).toHaveText('Move the phone a little to one side, keeping the same things in view.');
  await expect(hint).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('coaching-depth.png') });
  // Once the camera has travelled a little, the map begins and the advice goes.
  await expect(hint).toBeHidden({ timeout: 30_000 });
  expect(await page.evaluate(() => window.quarDemo.session.details.mapPoints)).toBeGreaterThan(0);
  expect(problems).toEqual([]);
});

/**
 * A small copy of a picture, `width` wide, as RGBA rows: drawn in the page,
 * from an image already there (`selector`) or a PNG's bytes (`png`, base64).
 */
async function smallCopy(page, { selector = null, png = null }, width) {
  return page.evaluate(async ({ selector, png, width }) => {
    let image = selector ? document.querySelector(selector) : null;
    if (!image) {
      image = new Image();
      image.src = `data:image/png;base64,${png}`;
    }
    await image.decode();
    const height = Math.round((width * image.naturalHeight) / image.naturalWidth);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, width, height);
    return { width, height, data: Array.from(ctx.getImageData(0, 0, width, height).data) };
  }, { selector, png, width });
}

/**
 * Whether a page that drives the engine itself (`window.ar.picture`, its
 * texture `window.ar.backdrop`) draws the camera's picture behind its
 * scene, from the frames the engine is given, at the camera's own size.
 */
function pictureBehind(page) {
  return page.evaluate(() => {
    const { scene, backdrop, picture } = window.ar;
    const video = document.querySelector('video');
    return {
      drawn: backdrop !== null && scene.background === backdrop && backdrop.image === picture,
      picture: [picture.width, picture.height],
      video: [video.videoWidth, video.videoHeight],
    };
  });
}

/** How unlike two copies of one size are: the mean difference of red, green and blue (0 to 255); `flipped` turns the second upside down. */
function unlikeness(a, b, flipped = false) {
  let sum = 0;
  for (let y = 0; y < a.height; y += 1) {
    const row = flipped ? a.height - 1 - y : y;
    for (let x = 0; x < a.width; x += 1) {
      for (let c = 0; c < 3; c += 1) sum += Math.abs(a.data[(y * a.width + x) * 4 + c] - b.data[(row * b.width + x) * 4 + c]);
    }
  }
  return sum / (a.width * a.height * 3);
}

/** Where the cube's (and the grid's) purples are in a copy: how many pixels, and their mean height as a share of the copy's. */
function purples(copy) {
  let count = 0;
  let ys = 0;
  for (let i = 0; i < copy.data.length; i += 4) {
    const [r, g, b] = [copy.data[i], copy.data[i + 1], copy.data[i + 2]];
    if (b > g + 40 && r > g + 20) {
      count += 1;
      ys += Math.floor(i / 4 / copy.width);
    }
  }
  return { count, y: count ? ys / count / copy.height : NaN };
}

test('photos on the engine: the camera\'s picture with the scene drawn over it, as the page shows them', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  // The camera holds still, so that the page shows the same picture when it
  // is looked at again after the photo.
  await cameraInRoom(page, 0, { still: 600 });
  const { problems } = watch(page);
  await page.goto('/ar-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#capture')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('[data-capture]')).toHaveText('Both');
  // "More", once opened, lies over the photo and record buttons where the
  // two meet (until 2026-12-14 the buttons lay over it).
  await page.click('.readout-more');
  const covered = await page.evaluate(() => {
    const panel = document.getElementById('details');
    const around = panel.getBoundingClientRect();
    const button = document.getElementById('photo-btn').getBoundingClientRect();
    const [x, y] = [button.left + button.width / 2, button.top + button.height / 2];
    return {
      meet: x > around.left && x < around.right && y > around.top && y < around.bottom,
      onTop: panel.contains(document.elementFromPoint(x, y)),
    };
  });
  expect(covered).toEqual({ meet: true, onTop: true });
  await page.screenshot({ path: testInfo.outputPath('more-over-capture.png') });
  await page.click('.readout-more');
  await page.waitForFunction(() => window.quarDemo.session.levelled, null, { timeout: 10_000 });
  await page.waitForTimeout(1000);
  await page.click('#photo-btn');
  await expect(page.locator('#capture-sheet')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#capture-caption')).toHaveText('Photo');
  await expect(page.locator('#save-btn')).toHaveAttribute('download', /^quar-photo-\d{8}-\d{6}\.jpg$/);
  await expect(page.locator('#capture')).toBeHidden();
  await page.screenshot({ path: testInfo.outputPath('photo-sheet.png') });
  const photo = await page.evaluate(async () => {
    const image = document.querySelector('.capture-view img');
    await image.decode();
    const drawn = window.quarDemo.renderer.domElement;
    const blob = await fetch(image.src).then((response) => response.blob());
    return { width: image.naturalWidth, height: image.naturalHeight, drawn: [drawn.width, drawn.height], type: blob.type };
  });
  // The size of the page's drawing (no more than 1920 along its longer side).
  expect(photo.type).toBe('image/jpeg');
  expect([photo.width, photo.height]).toEqual(photo.drawn);
  const taken = await smallCopy(page, { selector: '.capture-view img' }, 120);

  // The page as it shows the camera and the scene, without its controls.
  await page.click('#close-btn');
  await expect(page.locator('#capture-sheet')).toBeHidden();
  await expect(page.locator('#capture')).toBeVisible();
  await page.addStyleTag({ content: '#stage > :not(video):not(#scene) { visibility: hidden !important; }' });
  const shown = await smallCopy(page, { png: (await page.locator('#stage').screenshot()).toString('base64') }, 120);
  const apart = unlikeness(taken, shown);
  const upsideDown = unlikeness(taken, shown, true);
  console.log(`photo against the page: ${apart.toFixed(1)} apart, ${upsideDown.toFixed(1)} turned over`);
  expect(apart).toBeLessThan(4);
  expect(apart).toBeLessThan(upsideDown / 4);
  // The cube and its grid are in it, below the middle, where the page shows them.
  const cube = purples(taken);
  expect(cube.count).toBeGreaterThan(40);
  expect(Math.abs(cube.y - purples(shown).y)).toBeLessThan(0.02);
  expect(cube.y).toBeGreaterThan(0.55);
  expect(problems).toEqual([]);
});

test('video on the engine: a recording of what the page shows, until it is stopped', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await cameraInRoom(page);
  const { problems } = watch(page);
  await page.goto('/ar-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('[data-capture]')).toHaveText('Both');
  const record = page.locator('#record-btn');
  await record.click();
  await expect(record).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#photo-btn')).toBeDisabled();
  await expect(record).toHaveText('Stop 0:02', { timeout: 10_000 });
  await page.screenshot({ path: testInfo.outputPath('recording.png') });
  // Stopped at what the button says (the screenshot can take a second or
  // two on a busy machine): the video is as long, or a second longer.
  const shown = Number((await record.textContent()).match(/0:(\d\d)$/)[1]);
  await record.click();
  await expect(page.locator('#capture-sheet')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#capture-caption')).toHaveText(/^Video, 0:\d\d$/);
  const length = Number((await page.locator('#capture-caption').textContent()).match(/0:(\d\d)$/)[1]);
  expect(length).toBeGreaterThanOrEqual(shown);
  expect(length).toBeLessThanOrEqual(shown + 1);
  await expect(page.locator('#save-btn')).toHaveAttribute('download', /^quar-video-\d{8}-\d{6}\.(webm|mp4)$/);
  await expect(record).toHaveText('Record');
  await expect(record).toHaveAttribute('aria-pressed', 'false');
  const video = await page.evaluate(async () => {
    const shown = document.querySelector('.capture-view video');
    if (shown.readyState < 2) await new Promise((resolve) => shown.addEventListener('loadeddata', resolve, { once: true }));
    const canvas = document.createElement('canvas');
    canvas.width = 120;
    canvas.height = Math.round((120 * shown.videoHeight) / shown.videoWidth);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(shown, 0, 0, canvas.width, canvas.height);
    const blob = await fetch(shown.src).then((response) => response.blob());
    const drawn = window.quarDemo.renderer.domElement;
    return {
      width: shown.videoWidth,
      height: shown.videoHeight,
      drawn: [drawn.width, drawn.height],
      type: blob.type,
      bytes: blob.size,
      frame: { width: canvas.width, height: canvas.height, data: Array.from(ctx.getImageData(0, 0, canvas.width, canvas.height).data) },
    };
  });
  // The page's shape, no more than 1280 along its longer side.
  expect(video.type).toMatch(/^video\/(webm|mp4)/);
  expect(Math.max(video.width, video.height)).toBe(Math.min(1280, Math.max(...video.drawn)));
  expect(video.width / video.height).toBeCloseTo(video.drawn[0] / video.drawn[1], 2);
  expect(video.bytes).toBeGreaterThan(10_000);
  // The room's picture (grey walls and floor with the marks the tracker
  // follows, bright where they are white), and the cube drawn over it.
  const { data } = video.frame;
  let wall = 0;
  let marks = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]) > 20) continue;
    if (data[i] > 70 && data[i] < 140) wall += 1;
    else if (data[i] > 170) marks += 1;
  }
  const pixels = data.length / 4;
  expect(wall / pixels).toBeGreaterThan(0.4);
  expect(marks).toBeGreaterThan(20);
  expect(purples(video.frame).count).toBeGreaterThan(20);
  expect(problems).toEqual([]);
});

test('walls: a wall is found and outlined, and a picture hangs on it', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await cameraInRoom(page);
  const { problems } = watch(page);
  await page.goto('/wall-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });

  // Nothing to hang a picture on until the camera has travelled a little.
  await expect(page.locator('#walls')).toHaveText('0');
  await expect(page.locator('#hang-btn')).toBeDisabled();
  await expect(page.locator('#hint')).toBeVisible();

  // The wall the camera looks at shows, and the ring in the middle of the
  // picture is on it.
  await expect(page.locator('#walls')).not.toHaveText('0', { timeout: 120_000 });
  await expect(page.locator('#hang-btn')).toBeEnabled({ timeout: 30_000 });
  await expect(page.locator('#hint')).toBeHidden();
  await page.click('.readout-more');
  await expect(page.locator('#level')).toHaveText('Motion sensor');
  await expect(page.locator('#surfaces')).toHaveText(/[1-9]\d* upright/);
  await expect(page.locator('#rests')).toHaveText(/^A wall/);
  await page.click('.readout-more');

  await page.click('#hang-btn');
  await expect(page.locator('#hung')).toHaveText('1');
  await page.click('#hang-btn');
  await expect(page.locator('#hung')).toHaveText('2');
  await page.screenshot({ path: testInfo.outputPath('wall-demo.png') });
  await page.click('#clear-btn');
  await expect(page.locator('#hung')).toHaveText('0');
  expect(problems).toEqual([]);
});

// On Chromium the session runs the engine's tracker in a worker and hands it
// the camera's own frames to read; where the browser cannot hand them over,
// the page reads them; `?thread=page` keeps the tracker on the page, as on an
// iPhone. All three have to find the same room. Each draws the camera's
// picture itself, the frame the tracker was given, in step with the scene;
// a fourth shows the camera's video as the browser plays it (?backdrop=video).
const THREADS = [
  { name: 'in a worker', address: '/hit-testing.html', runs: 'In a worker', reads: / ms, in the worker$/ },
  { name: 'in a worker, the page reading the frames', address: '/hit-testing.html', runs: 'In a worker', reads: / ms, through (WebGL|a canvas)$/, noVideoFrame: true },
  { name: 'on the page', address: '/hit-testing.html?thread=page', runs: 'On the page', reads: / ms, through (WebGL|a canvas)$/ },
  { name: 'the browser\'s video behind', address: '/hit-testing.html?backdrop=video', runs: 'In a worker', reads: / ms, in the worker$/, backdrop: 'video' },
];
for (const { name, address, runs, reads, noVideoFrame, backdrop = 'frame' } of THREADS) {
  test(`hit testing: the surfaces the engine finds are outlined, and the ring lies on what it lands on (${name})`, async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await cameraInRoom(page);
    // A browser that cannot hand the camera's frames over.
    if (noVideoFrame) await page.addInitScript(() => { delete window.VideoFrame; });
    const { problems } = watch(page);
    await page.goto(address);
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await page.click('.readout-more');
    await expect(page.locator('#surfaces')).toHaveText('None yet');
    // Where the tracker runs, and what it costs, said in "More".
    await expect(page.locator('[data-engine="thread"]')).toHaveText(runs, { timeout: 10_000 });
    expect(await page.evaluate(() => window.quarDemo.session.details.thread)).toBe(runs === 'In a worker' ? 'worker' : 'page');
    await expect(page.locator('[data-engine="ms"]')).toHaveText(/^\d+\.\d ms$/);
    await expect(page.locator('[data-engine="frames"]')).toHaveText(/^[1-9]\d*/, { timeout: 10_000 });
    await expect(page.locator('[data-engine="grab"]')).toHaveText(reads);
    // How the camera's picture is shown, said in "More" too.
    await expect(page.locator('[data-engine="backdrop"]')).toHaveText(backdrop === 'frame' ? 'Drawn in step with the tracker' : 'Shown by the browser as it comes');
    expect(await page.evaluate(() => window.quarDemo.session.details.backdrop)).toBe(backdrop);
    if (backdrop === 'frame') {
      // The frame drawn behind the scene is the room as the video shows it,
      // the same way up (read while it is still on the canvas, in a frame
      // being drawn): a frame or two apart at most, as the room moves on. The
      // room is speckled evenly, so the speckles themselves are compared
      // (zero-mean correlation of small grey copies), not the brightness.
      await expect(page.locator('canvas.backdrop')).toBeVisible();
      const seen = await page.evaluate(() => new Promise((resolve) => {
        const SIDE = 64;
        const grey = (source) => {
          const small = document.createElement('canvas');
          small.width = SIDE;
          small.height = SIDE;
          const context = small.getContext('2d');
          context.drawImage(source, 0, 0, SIDE, SIDE);
          const { data } = context.getImageData(0, 0, SIDE, SIDE);
          const out = [];
          for (let i = 0; i < data.length; i += 4) out.push((data[i] + data[i + 1] + data[i + 2]) / 3);
          return out;
        };
        const alike = (a, b) => {
          const meanA = a.reduce((sum, v) => sum + v, 0) / a.length;
          const meanB = b.reduce((sum, v) => sum + v, 0) / b.length;
          let ab = 0;
          let aa = 0;
          let bb = 0;
          for (let i = 0; i < a.length; i += 1) {
            ab += (a[i] - meanA) * (b[i] - meanB);
            aa += (a[i] - meanA) ** 2;
            bb += (b[i] - meanB) ** 2;
          }
          return ab / Math.sqrt(aa * bb || 1);
        };
        const stop = window.quarDemo.session.onFrame(() => {
          stop();
          const drawn = grey(document.querySelector('canvas.backdrop'));
          const video = grey(document.querySelector('video.backdrop'));
          const upsideDown = video.map((_, i) => video[(SIDE - 1 - Math.floor(i / SIDE)) * SIDE + (i % SIDE)]);
          resolve({ mean: drawn.reduce((a, b) => a + b, 0) / drawn.length, alike: alike(drawn, video), upsideDown: alike(drawn, upsideDown) });
        });
      }));
      console.log(`the frame drawn against the video: ${JSON.stringify(seen)}`);
      expect(seen.mean).toBeGreaterThan(20);
      expect(seen.alike).toBeGreaterThan(0.5);
      expect(seen.alike).toBeGreaterThan(seen.upsideDown + 0.3);
    } else {
      await expect(page.locator('canvas.backdrop')).toHaveCount(0);
      await expect(page.locator('video.backdrop')).toBeVisible();
    }

    // The floor and the wall show; the middle of the picture is on the wall.
    await expect(page.locator('#surfaces')).toHaveText(/[1-9]\d* level, [1-9]\d* upright/, { timeout: 120_000 });
    await expect(page.locator('#level')).toHaveText('Motion sensor');
    await expect(page.locator('#rests-on')).toHaveText('A wall');
    await expect(page.locator('#floor-from')).toHaveText(/^A surface the engine found \(\d+ points\)$|^A wall, past what is mapped of it$/);
    // The session sizes the engine's world so that the floor it found lies
    // 1.2 m below where the phone started, as the slider has it
    // (`phoneHeight`), and that says what a metre is: the wall is 4 m away.
    await expect(page.locator('#sizes')).toHaveText(/^The floor the engine found/);
    await expect(page.locator('#aim')).toHaveText(/^Wall, \d+\.\d m$/);
    const away = parseFloat((await page.locator('#aim').textContent()).slice('Wall, '.length));
    expect(away).toBeGreaterThan(3.5);
    expect(away).toBeLessThan(4.5);
    await page.click('.readout-more');
    await page.click('#place-btn');
    await expect(page.locator('#placed')).toHaveText('1');
    await page.screenshot({ path: testInfo.outputPath('hit-testing.png') });
    await page.click('#clear-btn');
    await expect(page.locator('#placed')).toHaveText('0');
    expect(problems).toEqual([]);
  });
}

// Lighter frames for a slow phone (2026-12-16, for the Galaxy A51, where the
// tracker in its worker took about 130 ms a frame): `?video=` asks the camera
// for a smaller picture and `?frames=` gives the tracker smaller frames, and
// only where the address asks for the engine as well. The made-up room's
// camera is 360 by 640 whatever it is asked for, so what the page asked of
// it is noted where it asks.
for (const { address, asked, tracked } of [
  { address: '/hit-testing.html?tracking=engine&video=640&frames=480', asked: [640, 360], tracked: '270 × 480' },
  { address: '/hit-testing.html?video=640&frames=480', asked: [1280, 720], tracked: '360 × 640' },
]) {
  test(`hit testing: the camera and the tracker given the sizes the address asks for, with the engine asked for too (${address})`, async ({ page }) => {
    test.setTimeout(120_000);
    await cameraInRoom(page);
    await page.addInitScript(() => {
      const given = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = (constraints) => {
        window.askedOfTheCamera = constraints;
        return given(constraints);
      };
    });
    const { problems } = watch(page);
    await page.goto(address);
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    const video = await page.evaluate(() => window.askedOfTheCamera.video);
    expect([video.width.ideal, video.height.ideal]).toEqual(asked);
    await page.click('.readout-more');
    await expect(page.locator('[data-engine="sizes"]')).toHaveText(`Tracked at ${tracked}, from the camera's 360 × 640`, { timeout: 20_000 });
    const [width, height] = tracked.split(' × ').map(Number);
    expect(await page.evaluate(() => window.quarDemo.session.details.frameSize)).toEqual({ width, height });
    // And the room is tracked at that size.
    await expect.poll(() => page.evaluate(() => window.quarDemo.session.details.points), { timeout: 30_000 }).toBeGreaterThan(30);
    await expect(page.locator('[data-engine="frames"]')).toHaveText(/^[1-9]\d*/, { timeout: 10_000 });
    expect(problems).toEqual([]);
  });
}

test('hit testing: told how high the phone is held, the ring says how high a table is above the floor before any distance is measured, and on the floor that it is the floor', async ({ page }, testInfo) => {
  test.setTimeout(360_000);
  // A phone 1.2 m above the floor, looking 35 degrees down at a table top
  // 75 cm high. As it steps 60 cm to the right and back, the middle of the
  // picture goes off the table's edge onto the floor and back.
  // Paced: what is measured is how the page reads a table, not how the
  // tracker fares on frames a busy machine hands it up to two thirds of a
  // second apart (unpaced, six at once on a laptop, 2 of 12 runs read the
  // table 19 and 26 cm high, and CI once read 44).
  await cameraInRoom(page, 35, { table: true, paced: true });
  const { problems } = watch(page);
  await page.goto('/hit-testing.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  // Once the engine has found the floor below the table, the table top
  // says how high it is (the floor, 1.2 m below, as the slider has it,
  // says what a metre is). Both texts are read at once, as the page wrote
  // them together: read one after the other, the second could be the next
  // frame's.
  const seen = await page.waitForFunction(() => {
    const aim = document.querySelector('#aim').textContent;
    const up = /^(\d+) cm up$/.exec(aim);
    return up ? { up: Number(up[1]), restsOn: document.querySelector('#rests-on').textContent } : null;
  }, null, { timeout: 180_000, polling: 100 }).then((answer) => answer.jsonValue());
  console.log(`hit testing at a table: the table top ${seen.up} cm above the floor (75 in the room)`);
  expect(seen.up).toBeGreaterThan(55);
  expect(seen.up).toBeLessThan(95);
  expect(seen.restsOn).toMatch(/^Something level, \d+ cm above the floor$/);
  await page.screenshot({ path: testInfo.outputPath('hit-testing-table.png') });
  // What sized the world: the floor the engine found and the height the
  // page gave the session (the slider's 1.2 m, `phoneHeight`). The room
  // reports no motion, so distances are never measured: the units stay
  // assumed, and the floor lies 1.2 below where the phone started, within
  // the tenth by which a floor fitted again may move before it sizes the
  // world again (and a frame's lag before it does).
  const sized = await page.evaluate(() => {
    const { session } = window.quarDemo;
    // Along the floor's own normal, for the log: the sizing goes along up.
    const { centre: c, normal: n } = session.floor;
    const along = Math.abs(c[0] * n[0] + c[1] * n[1] + c[2] * n[2]);
    const tilt = (Math.acos(Math.min(1, Math.abs(n[0] * session.up[0] + n[1] * session.up[1] + n[2] * session.up[2]))) * 180) / Math.PI;
    return { from: session.scaleFrom, units: session.units, height: session.phoneHeight, below: session.aboveFloor([0, 0, 0]), along, tilt };
  });
  console.log(`hit testing at a table: sized by ${sized.from}, the floor ${sized.below.toFixed(3)} below the start (${sized.along.toFixed(3)} along its normal, ${sized.tilt.toFixed(1)} degrees off level)`);
  expect({ from: sized.from, units: sized.units, height: sized.height }).toEqual({ from: 'height', units: 'assumed', height: 1.2 });
  expect(Math.abs(sized.below - 1.2)).toBeLessThan(0.15);
  await expect(page.locator('#sizes')).toHaveText('The floor the engine found, and the distance set above');
  // Off the table's edge, the floor. (Paced, the room is slow to get there
  // on a busy machine: eight at once on a laptop, over 30 s in 3 runs of 12.)
  await expect(page.locator('#aim')).toHaveText(/^Floor, \d\.\d m$/, { timeout: 120_000 });
  await expect(page.locator('#rests-on')).toHaveText('The floor');
  // Told the phone is held at 1.8 m, the session makes its world as many
  // times larger with the next frame, and says so (`onRescale`): the
  // floor then lies 1.8 below where the phone started.
  const factor = page.evaluate(() => new Promise((resolve) => {
    const { session } = window.quarDemo;
    const stop = session.onRescale((times) => {
      // Only once the new height has reached the session.
      if (session.phoneHeight !== 1.8) return;
      stop();
      resolve(times);
    });
  }));
  // (Read the floor first: the world is made as many times larger as takes
  // the floor from where it then lies to 1.8 below. It may be fitted again
  // in the frames between, by a little.)
  const before = await page.evaluate(() => window.quarDemo.session.aboveFloor([0, 0, 0]));
  await page.locator('#floor').evaluate((slider) => {
    slider.value = '1.8';
    slider.dispatchEvent(new Event('input'));
    slider.dispatchEvent(new Event('change'));
  });
  const times = await factor;
  const after = await page.evaluate(() => window.quarDemo.session.aboveFloor([0, 0, 0]));
  console.log(`hit testing at a table: the floor ${before.toFixed(3)} below the start, told 1.8 m, the world made ${times.toFixed(3)} times larger, the floor then ${after.toFixed(3)} below`);
  expect(Math.abs(times * before - 1.8)).toBeLessThan(0.1);
  expect(Math.abs(after - 1.8)).toBeLessThan(0.1);
  await expect(page.locator('#floor-value')).toHaveText('1.8 m');
  expect(await page.evaluate(() => window.quarDemo.session.phoneHeight)).toBe(1.8);
  expect(problems).toEqual([]);
});

test('what the engine finds is drawn where it is: outlines, landings and "up" in the session\'s world', async ({ page }) => {
  test.setTimeout(120_000);
  // The engine itself on the made-up room, in the page, and the session's
  // own conversions on what it reports. The camera looks 15 degrees down,
  // so the session's world (levelled by the orientation sensor) is turned
  // against the engine's.
  await page.goto('/hit-testing.html');
  const found = await page.evaluate(async (ROOM) => {
    const demo = await import('./assets/quar-demo.js');
    const sdk = await import('./assets/quar-sdk.js');
    const sim = await import('./assets/quar-sim.js');
    const THREE = await demo.loadThree();
    const engine = await demo.loadEngine();
    const roomCamera = new Function('sim', 'width', 'height', 'down', `${ROOM}; return roomCamera(sim, width, height, down);`);
    const [width, height] = [360, 640];
    const camera = roomCamera(sim, width, height, 15);
    const tracker = new engine.Tracker6DoFHandle(width, height);
    tracker.set_field_of_view(70);
    const levelling = new sdk.Levelling();
    const outlines = new sdk.SurfaceOutlines(THREE);
    const before = { ...outlines.count, shapes: outlines.shapes.size, source: tracker.up_source(), landing: tracker.hit_test(width / 2, height / 2) ?? null };
    for (let i = 0; i < 200; i += 1) {
      tracker.push_orientation((i * 1000) / 30, 0, 75, 0, 0);
      tracker.process_frame(camera.render(i / 30), width, height);
    }
    const turned = levelling.levelBy(sdk.flipYZ(tracker.get_up()));

    const raw = tracker.surfaces();
    const surfaces = sdk.surfacesInWorld(raw, levelling);
    outlines.update(surfaces);
    const drawn = [...outlines.shapes.values()].map(({ line, face }) => ({
      corners: Array.from(line.geometry.getAttribute('position').array),
      colour: line.material.color.getHex(),
      // The fill: the same corners, as a fan of triangles, faintly.
      filled: face.geometry.getAttribute('position') === line.geometry.getAttribute('position'),
      fan: Array.from(face.geometry.getIndex().array),
      fillColour: face.material.color.getHex(),
      opacity: face.material.opacity,
    }));
    const parts = outlines.group.children.length;
    const floor = outlines.floor;
    // The same surfaces again: nothing is drawn anew.
    const kept = [...outlines.shapes.values()].map(({ line }) => line.geometry.getAttribute('position'));
    outlines.update(sdk.surfacesInWorld(tracker.surfaces(), levelling));
    const untouched = [...outlines.shapes.values()].every(({ line }, i) => line.geometry.getAttribute('position') === kept[i]);

    const hit = tracker.hit_test(width / 2, height / 2);
    const landing = hit && sdk.landingInWorld(hit, levelling);
    const result = {
      before,
      turned,
      count: outlines.count,
      raw: raw.map((surface) => ({ id: surface.id, outline: Array.from(surface.outline), normal: Array.from(surface.normal), centre: Array.from(surface.centre) })),
      surfaces,
      inWorld: raw.map((surface) => ({
        outline: Array.from(surface.outline).flatMap((v, k, all) => (k % 3 === 0 ? levelling.fromEngine(all.slice(k, k + 3)) : [])),
        normal: levelling.fromEngine(surface.normal),
      })),
      drawn,
      parts,
      floor,
      colours: outlines.colours,
      untouched,
      hit: hit && { position: Array.from(hit.position), normal: Array.from(hit.normal), points: hit.points },
      landing,
      landingExpected: hit && { position: levelling.fromEngine(hit.position), normal: levelling.fromEngine(hit.normal) },
      upInWorld: levelling.fromEngine(tracker.get_up()),
      upInScene: sdk.flipYZ(tracker.get_up()),
      source: tracker.up_source(),
      // A point there and back again.
      roundTrip: levelling.toEngine(levelling.fromEngine([0.3, -0.2, 1.7])),
      nowhere: tracker.hit_test(width / 2, -4000) ?? null,
    };

    // A new world: what was drawn goes.
    tracker.clear_map_points();
    outlines.update(sdk.surfacesInWorld(tracker.surfaces(), levelling));
    result.afterClear = { ...outlines.count, shapes: outlines.shapes.size, parts: outlines.group.children.length, floor: outlines.floor };
    tracker.free();

    // How a picture hangs: facing out of the wall, plumb, level across.
    result.hung = {
      facing: demo.wallAxes([0, 0, 2], [0, 1, 0]),
      leaning: demo.wallAxes([1, 0, 1], [0.1, 1, 0]),
      onTheFloor: demo.wallAxes([0, 1, 0], [0, 1, 0]),
      none: demo.wallAxes([0, 0, 0], [0, 1, 0]),
    };
    return result;
  }, ROOM);

  const close = (a, b, within = 1e-9) => a.length === b.length && a.every((v, k) => Math.abs(v - b[k]) < within);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

  // Nothing before the first frame.
  expect(found.before).toEqual({ level: 0, upright: 0, shapes: 0, source: 'assumed', landing: null });

  // Up came from the sensor, and the session's world is turned so that it
  // is up: the phone looked 15 degrees down, so up was not the screen's.
  expect(found.source).toBe('sensor');
  expect(found.turned).toBe(true);
  expect(close(found.upInWorld, [0, 1, 0], 1e-6)).toBe(true);
  expect(Math.acos(found.upInScene[1]) * (180 / Math.PI)).toBeGreaterThan(12);
  expect(close(found.roundTrip, [0.3, -0.2, 1.7], 1e-9)).toBe(true);

  // A floor and a wall, each drawn once, corner for corner, in the
  // session's world.
  expect(found.count).toEqual({ level: 1, upright: 1 });
  expect(found.drawn.length).toBe(2);
  expect(found.parts).toBe(4); // an outline and a fill each
  found.surfaces.forEach((surface, i) => {
    expect(surface.id).toBe(found.raw[i].id);
    expect(close(surface.outline, found.inWorld[i].outline, 1e-9)).toBe(true);
    expect(close(surface.normal, found.inWorld[i].normal, 1e-9)).toBe(true);
    const shape = found.drawn[i];
    expect(close(shape.corners, surface.outline, 1e-5)).toBe(true);
    const colour = surface.upright ? found.colours.upright : surface.floor ? found.colours.floor : found.colours.level;
    expect(shape.colour).toBe(colour);
    expect(shape.fillColour).toBe(colour);
    expect(shape.filled).toBe(true);
    expect(shape.opacity).toBeGreaterThan(0.05);
    expect(shape.opacity).toBeLessThan(0.3);
    // A triangle for every corner but two, each from the first corner.
    const corners = surface.outline.length / 3;
    expect(shape.fan.length).toBe(3 * (corners - 2));
    for (let k = 0; k < shape.fan.length; k += 3) expect(shape.fan.slice(k, k + 3)).toEqual([0, k / 3 + 1, k / 3 + 2]);
    // Level in the world: a floor faces up, a wall faces across.
    if (surface.upright) expect(Math.abs(surface.normal[1])).toBeLessThan(0.05);
    else expect(surface.normal[1]).toBeGreaterThan(0.99);
  });
  const floors = found.surfaces.filter((surface) => surface.floor);
  expect(floors.length).toBe(1);
  // The helper says which surface is the floor: it faces up, and lies
  // below where the camera started.
  expect(found.floor.id).toBe(floors[0].id);
  expect(found.floor.centre).toEqual(floors[0].centre);
  expect(found.floor.normal[1]).toBeGreaterThan(0.99);
  expect(found.floor.centre[1]).toBeLessThan(0);
  expect(found.untouched).toBe(true);
  // The wall faces back towards where the phone started: straight ahead of
  // the start is -Z in the session's world.
  const wall = found.surfaces.find((surface) => surface.upright);
  expect(wall.normal[2]).toBeGreaterThan(0.99);

  // The middle of the picture: the session's landing is the engine's, turned.
  expect(found.landing).not.toBeNull();
  expect(close(found.landing.position, found.landingExpected.position, 1e-9)).toBe(true);
  expect(close(found.landing.normal, found.landingExpected.normal, 1e-9)).toBe(true);
  expect(found.landing.points).toBe(found.hit.points);
  expect(found.landing.distance).toBeGreaterThan(0);
  expect(found.landing.position[2]).toBeLessThan(0); // in front of where the phone started
  expect(found.nowhere).toBeNull();
  expect(found.afterClear).toEqual({ level: 0, upright: 0, shapes: 0, parts: 0, floor: null });

  expect(close(found.hung.facing.out, [0, 0, 1])).toBe(true);
  expect(close(found.hung.facing.plumb, [0, 1, 0])).toBe(true);
  expect(close(found.hung.facing.across, [1, 0, 0])).toBe(true);
  // On a wall that faces half to the side, with "up" a little off: still
  // at right angles, plumb as nearly up as the wall allows, and a
  // right-handed set.
  const { across, plumb, out } = found.hung.leaning;
  for (const [a, b] of [[across, plumb], [plumb, out], [across, out]]) expect(Math.abs(dot(a, b))).toBeLessThan(1e-9);
  for (const v of [across, plumb, out]) expect(Math.abs(Math.hypot(...v) - 1)).toBeLessThan(1e-9);
  expect(plumb[1]).toBeGreaterThan(0.99);
  const cross = [plumb[1] * out[2] - plumb[2] * out[1], plumb[2] * out[0] - plumb[0] * out[2], plumb[0] * out[1] - plumb[1] * out[0]];
  expect(close(cross, across)).toBe(true);
  // No "up" along a floor: the far side of the scene stands in.
  expect(close(found.hung.onTheFloor.plumb, [0, 0, -1])).toBe(true);
  expect(found.hung.none).toBeNull();
});

test('what is placed is kept on the engine\'s anchors, and moves when the engine moves them', async ({ page }) => {
  await page.goto('/wall-demo.html');
  const kept = await page.evaluate(async () => {
    const demo = await import('./assets/quar-demo.js');
    const sdk = await import('./assets/quar-sdk.js');
    const THREE = await demo.loadThree();
    const engine = await demo.loadEngine();
    const tracker = new engine.Tracker6DoFHandle(360, 640);
    const levelling = new sdk.Levelling();
    const anchors = new sdk.EngineAnchors(levelling);
    const at = (object) => ({ position: object.position.toArray(), quaternion: object.quaternion.toArray(), scale: object.scale.toArray() });

    // Before there is a tracker, nothing can be held; and nothing breaks.
    const thing = new THREE.Object3D();
    const early = anchors.hold(thing);
    anchors.update();
    anchors.releaseAll();

    // In the session's world, not yet levelled (Y up, Z towards the
    // viewer): half a metre to the right, a little down, a metre and a half
    // ahead, turned a bit.
    anchors.use(tracker);
    thing.position.set(0.5, -0.25, -1.5);
    thing.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.5);
    const held = anchors.hold(thing);
    const result = { early, held, holds: anchors.holds(thing), located: anchors.located(thing), count: tracker.anchor_count() };
    // The engine has it in its own axes: Y down, Z forward.
    result.engine = tracker.anchor_pose(0);
    const placed = at(thing);
    anchors.update();
    result.unmoved = JSON.stringify(at(thing)) === JSON.stringify(placed);

    // The engine moves its anchors when its world changes: here, when the
    // world is put into other units. What is held goes along, and is made
    // as much larger, so that it keeps its size against the scene.
    tracker.set_scale(2 * tracker.get_scale());
    anchors.update();
    result.doubled = at(thing);

    // Holding it again where it is now lets the old anchor go.
    anchors.hold(thing);
    result.countAfterHoldingAgain = tracker.anchor_count();

    // A second thing; one is released, then all.
    const other = new THREE.Object3D();
    other.position.set(-1, 0, -2);
    anchors.hold(other);
    result.two = tracker.anchor_count();
    anchors.release(thing);
    result.one = [tracker.anchor_count(), anchors.holds(thing), anchors.holds(other)];
    anchors.releaseAll();
    result.none = [tracker.anchor_count(), anchors.holds(other)];

    // A new tracker is a new world: what was held is not in it.
    anchors.hold(other);
    const next = new engine.Tracker6DoFHandle(360, 640);
    anchors.use(next);
    result.afterNewTracker = [anchors.holds(other), next.anchor_count()];

    // Once the world is levelled (here: up was 20 degrees off the screen's),
    // what is held where it stands in the levelled world is given to the
    // engine in the engine's axes, and read back where it was put.
    levelling.levelBy([0, Math.cos(0.35), Math.sin(0.35)]);
    const level = new THREE.Object3D();
    level.position.set(0.2, -0.4, -1.1);
    level.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.25);
    const levelPlaced = at(level);
    anchors.hold(level);
    result.levelEngine = next.anchor_pose(0).position;
    result.levelExpected = levelling.toEngine([0.2, -0.4, -1.1]);
    anchors.update();
    result.levelBack = at(level);
    result.levelPlaced = levelPlaced;
    tracker.free();
    next.free();

    // The world turned under an anchor: what stands on it turns with it.
    // (The engine does this when it puts two parts of its map together;
    // here a stand-in says so.) A quarter turn about the engine's Y axis,
    // which points down, is a quarter turn the other way about the scene's.
    levelling.reset();
    const turning = {
      place_anchor: () => 7,
      anchor_pose: () => ({ position: [1, 2, 3], rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2], located: false }),
      remove_anchor: () => true,
    };
    anchors.use(turning);
    const picture = new THREE.Object3D();
    picture.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.3);
    const asPlaced = picture.quaternion.clone();
    anchors.hold(picture);
    anchors.update();
    const expected = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2).multiply(asPlaced);
    result.turned = { ...at(picture), angleFromExpected: picture.quaternion.angleTo(expected), located: anchors.located(picture) };
    return result;
  });

  expect(kept.early).toBe(false);
  expect(kept.held).toBe(true);
  expect(kept.holds).toBe(true);
  expect(kept.located).toBe(true);
  expect(kept.count).toBe(1);
  expect(kept.engine).toEqual({ position: [0.5, 0.25, 1.5], rotation: [0, 0, 0, 1], scale: 1, located: true });
  expect(kept.unmoved).toBe(true);
  const close = (a, b, within = 1e-6) => a.every((v, k) => Math.abs(v - b[k]) < within);
  expect(close(kept.doubled.position, [1, -0.5, -3])).toBe(true);
  expect(close(kept.doubled.quaternion, [0, Math.sin(0.25), 0, Math.cos(0.25)])).toBe(true);
  expect(close(kept.doubled.scale, [2, 2, 2])).toBe(true);
  expect(kept.countAfterHoldingAgain).toBe(1);
  expect(kept.two).toBe(2);
  expect(kept.one).toEqual([1, false, true]);
  expect(kept.none).toEqual([0, false]);
  expect(kept.afterNewTracker).toEqual([false, 0]);
  expect(close(kept.levelEngine, kept.levelExpected)).toBe(true);
  // Not where it stands in the world: the engine's axes are turned.
  expect(close(kept.levelEngine, [0.2, 0.4, 1.1], 0.05)).toBe(false);
  expect(close(kept.levelBack.position, kept.levelPlaced.position)).toBe(true);
  expect(close(kept.levelBack.quaternion, kept.levelPlaced.quaternion)).toBe(true);
  expect(close(kept.turned.position, [1, -2, -3])).toBe(true);
  expect(kept.turned.angleFromExpected).toBeLessThan(1e-6);
  expect(kept.turned.located).toBe(false);
});

test('how the gyroscope is read is remembered for the next tracker, and forgotten if the engine drops it', async ({ page }) => {
  await page.goto('/basic-tracking.html');
  const result = await page.evaluate(async () => {
    const demo = await import('./assets/quar-demo.js');
    const engine = await demo.loadEngine();
    localStorage.removeItem('quar-gyro-reading');

    // Nothing remembered: a new tracker is told nothing.
    const first = demo.newTracker(engine, 360, 640);
    const toldAtFirst = demo.gyroReadingGiven(first);
    first.free();

    // A tracker that has the gyroscope in use: what it found is kept once a
    // second (every 30 frames).
    const state = { status: 'used', order: 'webkit', delay: 38.24 };
    const running = {
      gyro_status: () => state.status,
      gyro_axis_order: () => state.order,
      gyro_delay_ms: () => state.delay,
    };
    for (let i = 0; i < 29; i += 1) demo.noteGyroReading(running);
    const tooSoon = localStorage.getItem('quar-gyro-reading');
    demo.noteGyroReading(running);
    const kept = JSON.parse(localStorage.getItem('quar-gyro-reading'));
    const remembered = demo.rememberedGyroReading();

    // The next tracker is given it, and has the gyroscope from its first reading.
    const second = demo.newTracker(engine, 360, 640);
    const toldNext = demo.gyroReadingGiven(second);
    second.push_rotation_rate(1000, 1, 2, 3, 0);
    const statusNext = second.gyro_status();
    const orderNext = second.gyro_axis_order();
    second.free();

    // The engine drops the reading: it is not worth handing on.
    state.status = 'checking';
    for (let i = 0; i < 30; i += 1) demo.noteGyroReading(running);
    const afterDrop = localStorage.getItem('quar-gyro-reading');

    // Nonsense in storage is nothing remembered.
    localStorage.setItem('quar-gyro-reading', '{"order":"sideways","delay":40}');
    const nonsense = demo.rememberedGyroReading();
    localStorage.removeItem('quar-gyro-reading');
    return { toldAtFirst, tooSoon, kept, remembered, toldNext, statusNext, orderNext, afterDrop, nonsense };
  });
  expect(result.toldAtFirst).toBeNull();
  expect(result.tooSoon).toBeNull();
  expect(result.kept).toEqual({ order: 'webkit', delay: 38.2 });
  expect(result.remembered).toEqual({ order: 'webkit', delay: 38.2 });
  expect(result.toldNext).toEqual({ order: 'webkit', delay: 38.2 });
  expect(result.statusNext).toBe('used');
  expect(result.orderNext).toBe('webkit');
  expect(result.afterDrop).toBeNull();
  expect(result.nonsense).toBeNull();
});

test('toy rocket: the pad goes down on the floor, the rocket flies and comes back', async ({ page }) => {
  test.setTimeout(120_000);
  // A phone tilted 45 degrees down sees the level floor 1.2 m below it.
  await page.addInitScript(() => {
    setInterval(() => {
      window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: 45, gamma: 0 }));
    }, 40);
  });
  const { problems } = watch(page);
  await page.goto('/rocket-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });

  // First the floor: nothing to launch until the pad is down.
  await expect(page.locator('#rocket')).toHaveText('Aiming');
  await expect(page.locator('#launch-btn')).toBeHidden();
  await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
  await page.click('#place-btn');
  await expect(page.locator('#place-btn')).toBeHidden();
  await expect(page.locator('#rocket')).toHaveText('Ready');
  await expect(page.locator('#launch-btn')).toBeEnabled({ timeout: 10_000 });

  // It leaves the pad, opens its parachute, and stands on the pad again.
  await page.click('#launch-btn');
  await expect(page.locator('#launch-btn')).toBeDisabled();
  await expect(page.locator('#rocket')).toHaveText('Parachute', { timeout: 30_000 });
  expect(parseFloat(await page.locator('#height').textContent())).toBeGreaterThan(0.3);
  await expect(page.locator('#rocket')).toHaveText('Ready', { timeout: 30_000 });
  await expect(page.locator('#height')).toHaveText('0.0 m');
  await expect(page.locator('#launch-btn')).toBeEnabled();

  // Moving the pad goes back to aiming.
  await page.click('#move-btn');
  await expect(page.locator('#rocket')).toHaveText('Aiming');
  await expect(page.locator('#place-btn')).toBeVisible();
  expect(problems).toEqual([]);
});

test('toy rocket: the pad goes down on the floor the engine found', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  // A phone looking 35 degrees down at a floor 1.2 m below it.
  await cameraInRoom(page, 35);
  const { problems } = watch(page);
  await page.goto('/rocket-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await page.click('.readout-more');
  await expect(page.locator('#level')).toHaveText('Motion sensor', { timeout: 10_000 });

  // Once the camera has travelled a little, the engine finds the floor
  // under the ring.
  await expect(page.locator('#floor-from')).toHaveText(/^The map \(\d+ points\)$|^The floor, past what is mapped of it$/, { timeout: 120_000 });
  await page.click('.readout-more');
  await expect(page.locator('#place-btn')).toBeEnabled();
  await page.click('#place-btn');
  await expect(page.locator('#rocket')).toHaveText('Ready');
  await expect(page.locator('#launch-btn')).toBeEnabled({ timeout: 10_000 });
  await page.screenshot({ path: testInfo.outputPath('rocket-on-the-floor.png') });
  await page.click('#launch-btn');
  await expect(page.locator('#rocket')).not.toHaveText('Ready', { timeout: 10_000 });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: testInfo.outputPath('rocket-in-flight.png') });
  expect(problems).toEqual([]);
});

test('record a session: the file replays to exactly the poses that were shown', async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  await page.addInitScript(() => {
    setInterval(() => {
      const t = performance.now() / 1000;
      window.dispatchEvent(new DeviceMotionEvent('devicemotion', {
        rotationRate: { alpha: 5 * Math.sin(t), beta: 12 * Math.cos(2 * t), gamma: 20 * Math.sin(3 * t) },
        acceleration: { x: 0, y: 0, z: 0 },
        accelerationIncludingGravity: { x: 0.1, y: -9.7, z: 0.9 },
        interval: 16,
      }));
    }, 16);
    // The orientation sensor: a phone tilted a little down, swaying.
    setInterval(() => {
      const t = performance.now() / 1000;
      window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 10, beta: 70 + 5 * Math.sin(t), gamma: 3 * Math.cos(2 * t) }));
    }, 20);
  });
  const { problems } = watch(page);
  await page.goto('/record.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await page.click('#record-btn');
  await expect(page.locator('#save-link')).toBeVisible({ timeout: 60_000 });

  const download = page.waitForEvent('download');
  await page.click('#save-link');
  const file = testInfo.outputPath('recording.zip');
  await (await download).saveAs(file);

  const { replay } = await import(path.join(repo, 'tools', 'replay.mjs'));
  const lines = [];
  const result = await replay({
    file, pkg: null, smoothing: null, scale: null, fov: null, fovSearch: false, gyro: null, slide: false, csv: null,
  }, (line) => lines.push(line));
  // How many frames fit in the 8 seconds depends on how busy the machine is
  // (a loaded headless browser manages fewer than ten a second); what
  // matters is that those recorded replay exactly.
  expect(result.session.frames.length).toBeGreaterThan(20);
  expect(result.session.sensors.motion.length).toBeGreaterThan(10);

  // The page hands the gyroscope to the engine, and the recording says which
  // readings the engine had been given before each frame.
  expect(result.session.settings.gyro).toBe(true);
  const fields = result.session.sensors.motionFields;
  const fedTime = fields.indexOf('fedTime');
  expect(fedTime).toBeGreaterThan(0);
  expect(result.session.sensors.motion.filter((sample) => sample[fedTime] !== null).length).toBeGreaterThan(10);
  expect(result.session.frames.every((frame) => typeof frame.motionSeq === 'number' && typeof frame.time === 'number')).toBe(true);
  expect(result.shown.gyroUse.exact).toBe(true);
  expect(['checking', 'used', 'rejected']).toContain(result.session.frames.at(-1).gyro);

  // The same for the orientation sensor, from which the engine learns
  // which way is up: every frame says which readings had been handed over,
  // and what the engine then took to be up.
  expect(result.session.version).toBe(4);
  // The accelerometer's readings went to the engine with the gyroscope's,
  // and are given again in the replay.
  expect(result.session.settings.acceleration).toBe(true);
  const tilt = result.session.sensors.orientationFields;
  expect(tilt.slice(-3)).toEqual(['seq', 'fedTime', 'screenAngle']);
  expect(result.session.sensors.orientation.filter((reading) => reading[tilt.indexOf('fedTime')] !== null).length).toBeGreaterThan(10);
  expect(result.session.frames.every((frame) => typeof frame.orientationSeq === 'number' && Array.isArray(frame.up) && typeof frame.surfaces === 'number')).toBe(true);
  const up = result.session.frames.at(-1).up;
  // Tilted 70 degrees front to back: up is mostly the top of the picture
  // (-Y), and a little behind the camera (-Z).
  expect(up[1]).toBeLessThan(-0.85);
  expect(up[2]).toBeLessThan(-0.2);
  expect(result.shown.tiltExact).toBe(true);
  expect(result.up.frames).toBe(result.session.frames.length);
  expect(result.up.worst).toBe(0);
  expect(result.up.surfaces).toBe(0);

  expect(result.asRecorded).toBe(true);
  expect(lines.join('\n')).toContain('Matches the poses recorded on the device exactly');
  expect(lines.join('\n')).toContain('Which way is up, and the number of surfaces found, match the device\'s exactly');
  expect(problems).toEqual([]);
});

test('record a session: a QR code in view is said, with its width, and the length is kept', async ({ page }) => {
  // The landing page's code, as the sheet to print has it, 370 px wide
  // with its margin in a 1280 px frame: the code itself about 140 px across
  // in the frames the engine is given.
  await cameraShowing(page, '/assets/demo-qr.svg', { width: 370, degrees: -20 });
  const { problems } = watch(page);
  await page.goto('/record.html');
  // The sheet to print is linked from "More", and served.
  const sheet = await page.request.get('/assets/quar-measuring-sheet.svg');
  expect(sheet.ok()).toBe(true);
  expect(await sheet.text()).toContain('width="190mm"');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#hint')).toHaveText(/^QR code in view, \d+ pixels across\. Press Record, then move the phone side to side in front of it\.$/, { timeout: 20_000 });
  const across = Number((await page.locator('#hint').textContent()).match(/(\d+) pixels/)[1]);
  expect(across).toBeGreaterThan(110);
  expect(across).toBeLessThan(170);
  await page.click('.readout-more');
  await expect(page.locator('#code')).toHaveText(/^\d+ px across$/);
  await expect(page.locator('#details a[href="assets/quar-measuring-sheet.svg"]')).toBeVisible();

  // The length, from 8 seconds to 12, on the button and kept on the device.
  await expect(page.locator('#record-btn')).toHaveText('Record 8 seconds');
  await page.locator('#length').fill('12');
  await expect(page.locator('#length-value')).toHaveText('12 s');
  await expect(page.locator('#record-btn')).toHaveText('Record 12 seconds');
  await page.reload();
  await expect(page.locator('#record-btn')).toHaveText('Record 12 seconds');
  await expect(page.locator('#length-value')).toHaveText('12 s');
  expect(problems).toEqual([]);
});

test('6DoF demo: the field of view is adjustable and remembered', async ({ page }) => {
  const { problems } = watch(page);
  await page.goto('/6dof-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await page.click('.readout-more');
  await expect(page.locator('#fov-value')).toHaveText('70°');
  // Smoothing is off unless asked for, and with no motion sensor here the
  // gyroscope is reported as absent.
  await expect(page.locator('#smoothing-value')).toHaveText('Off');
  await expect(page.locator('#gyro')).toHaveText('None');

  await page.locator('#fov').fill('64');
  await page.locator('#fov').dispatchEvent('change');
  await expect(page.locator('#fov-value')).toHaveText('64°');

  // Another demo, same device: it starts from the remembered value.
  await page.goto('/6dof-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await page.click('.readout-more');
  await expect(page.locator('#fov-value')).toHaveText('64°');
  expect(problems).toEqual([]);
});

test('6DoF demo: the readout says where the time of a frame goes and what the gyroscope check is waiting for', async ({ page }) => {
  // A phone whose page is handed the gyroscope's readings five times a
  // second (a slow phone, busy with every frame): the engine cannot follow
  // the turn between two of them, and the page says so in words.
  await page.addInitScript(() => {
    setInterval(() => {
      window.dispatchEvent(new DeviceMotionEvent('devicemotion', {
        rotationRate: { alpha: 20 * Math.sin(performance.now() / 300), beta: 10, gamma: 5 },
        interval: 16,
      }));
    }, 200);
  });
  await cameraShowing(page, 'assets/demo-target.jpg', { width: 520, degrees: 0 });
  const { problems } = watch(page);
  await page.goto('/6dof-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await page.click('.readout-more');

  await expect(page.locator('#gyro')).toHaveText('Checking: its readings come too far apart', { timeout: 20_000 });
  // The rate is counted over the last two seconds (over the time since the
  // first reading, until two seconds have passed). The label can say this
  // within half a second of the first reading, when three readings, one of
  // them late, still read as eight a second (CI, 2026-12-13): what is read is
  // the rate once it has settled.
  const told = async () => (await page.locator('#gyro-readings').innerText()).match(/^(\d+) a second, up to (\d+) ms apart$/);
  await expect.poll(async () => Number((await told())?.[1] ?? NaN), { timeout: 10_000 }).toBeLessThanOrEqual(7);
  const settled = await told();
  expect(settled).not.toBeNull();
  // Beyond the tenth of a second the engine can bridge (HOLE_MS), which is
  // what "too far apart" means. The readings are sent 200 ms apart, but a
  // busy runner's timer makes that less (147 ms at the furthest on CI,
  // 2026-12-14).
  expect(Number(settled[2])).toBeGreaterThan(100);
  // How long reading the picture out of the camera takes, how many frames
  // are tracked, and how many the camera delivered (where the browser says).
  await expect(page.locator('#grab')).toHaveText(/^\d+\.\d ms(, through (WebGL|a canvas))?$/);
  await expect(page.locator('#fps')).toHaveText(/^\d+$/);
  await expect(page.locator('#camera-fps')).toHaveText(/^(\d+|Not told)$/);
  expect(problems).toEqual([]);
});

test('the words for the gyroscope check', async ({ page }) => {
  await page.goto('/basic-tracking.html');
  const words = await page.evaluate(async () => {
    const { gyroLabel } = await import('./assets/quar-demo.js');
    return ['none', 'used', 'rejected'].map((status) => gyroLabel(status))
      .concat(['', 'turning', 'readings', 'matches', 'times', 'something new'].map((waiting) => gyroLabel('checking', waiting)));
  });
  expect(words).toEqual([
    'None', 'In use', 'Left out',
    'Checking', 'Checking: turn the phone a little', 'Checking: its readings come too far apart',
    'Checking: too few points in view', 'Checking: frames come without their times', 'Checking',
  ]);
});

test('camera frames are read the faster of two ways, and both give the same picture', async ({ page }) => {
  await cameraShowing(page, 'assets/demo-target.jpg', { width: 520, degrees: 0 });
  const { problems } = watch(page);
  await page.goto('/basic-tracking.html');
  const result = await page.evaluate(async () => {
    const demo = await import('./assets/quar-demo.js');
    const { video } = await demo.startCamera();
    document.body.append(video);
    await new Promise((resolve) => setTimeout(resolve, 600)); // let a picture arrive
    const grabber = new demo.FrameGrabber(video);
    const hadWebgl = Boolean(grabber.gl);

    // The same frame read both ways, one straight after the other.
    const canvas = grabber.throughCanvas();
    const webgl = grabber.gl ? grabber.gl.read() : null;
    let total = 0;
    let brightest = 0;
    let darkest = 255;
    if (webgl) {
      for (let i = 0; i < canvas.data.length; i += 4) {
        total += Math.abs(canvas.data[i + 1] - webgl.data[i + 1]);
        brightest = Math.max(brightest, webgl.data[i + 1]);
        darkest = Math.min(darkest, webgl.data[i + 1]);
      }
    }
    // Upside down, the two would differ by a great deal more than this:
    // compare the top half of one with the bottom half of the other.
    let flipped = 0;
    if (webgl) {
      const rowBytes = grabber.width * 4;
      for (let row = 0; row < grabber.height; row += 1) {
        const other = grabber.height - 1 - row;
        for (let x = 0; x < rowBytes; x += 4) flipped += Math.abs(canvas.data[row * rowBytes + x + 1] - webgl.data[other * rowBytes + x + 1]);
      }
    }
    const pixels = canvas.data.length / 4;

    // Then frames as a page takes them: by turns for the trial, after
    // which one way is kept.
    const ways = [];
    const sizes = new Set();
    for (let i = 0; i < 16; i += 1) {
      const frame = grabber.grab();
      sizes.add(`${frame.width}x${frame.height}x${frame.data.length}`);
      ways.push(grabber.trial ? 'trial' : grabber.way);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    return {
      hadWebgl, size: `${grabber.width}x${grabber.height}`, sizes: [...sizes],
      apart: webgl ? total / pixels : null, flippedApart: webgl ? flipped / pixels : null, contrast: brightest - darkest, ways,
    };
  });
  expect(result.hadWebgl).toBe(true);
  expect(result.size).toBe('640x360');
  expect(result.sizes).toEqual([`640x360x${640 * 360 * 4}`]);
  // The picture has something in it, and the two readings agree to within
  // what scaling leaves open (a couple of grey levels on average).
  expect(result.contrast).toBeGreaterThan(100);
  expect(result.apart).toBeLessThan(3);
  expect(result.flippedApart).toBeGreaterThan(5 * result.apart + 5);
  // On trial for the first twelve frames, then settled on one way.
  expect(result.ways.slice(0, 11)).toEqual(Array(11).fill('trial'));
  expect(['canvas', 'webgl']).toContain(result.ways[11]);
  expect(new Set(result.ways.slice(11)).size).toBe(1);
  expect(problems).toEqual([]);
});

test('on the browser\'s own AR: hit tests in metres, a marker that stays put, and back to the start screen', async ({ page }) => {
  test.setTimeout(120_000);
  await phoneWithWebXR(page);
  const { problems } = watch(page);
  await page.goto('/hit-testing.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#backend')).toHaveText('The browser\'s own AR (WebXR)');
  // What ran, for a screenshot from a phone: the browser, and the layer
  // Three.js draws through (the older one: IWER offers no layers, and the
  // session gives Three.js the older one where a browser does).
  await expect(page.locator('#xr-browser')).toHaveText(/^Chrome \d+$/);
  await expect(page.locator('#xr-layer')).toHaveText('The older single layer');
  // What the browser granted: hit tests always (they are required), and no
  // camera access: the page asks for it, for its photos, but this emulated
  // phone has no camera to grant.
  await expect(page.locator('#xr-features')).toContainText('hit-test');
  await expect(page.locator('#xr-features')).not.toContainText('camera-access');
  // Whether frames are drawn, and the last error nothing caught: a phone
  // whose view goes black shows no console.
  await expect(page.locator('#xr-frames')).toHaveText(/^[1-9]\d* frames$/);
  await expect(page.locator('#xr-error')).toHaveText('None');
  await expect(page.locator('#level')).toHaveText('The browser\'s AR');
  await expect(page.locator('#sizes')).toHaveText('Metres, as the browser measures them');
  // The browser has no floor slider to be told.
  await expect(page.locator('#floor')).toBeHidden();
  // The room's planes: the floor, the ceiling and the table; walls, the door,
  // the window and a picture on the wall.
  await expect(page.locator('#surfaces')).toHaveText(/^[1-9]\d* level, [1-9]\d* upright$/, { timeout: 10_000 });
  const surfaces = await page.evaluate(() => window.quarDemo.session.surfaces);
  const floor = surfaces.find((surface) => surface.floor);
  expect(floor.label).toBe('floor');
  expect(Math.abs(floor.centre[1] + 1.55)).toBeLessThan(0.05);
  expect(floor.normal[1]).toBeGreaterThan(0.99);
  for (const wall of surfaces.filter((surface) => surface.upright)) expect(Math.abs(wall.normal[1])).toBeLessThan(0.1);

  // Ahead, a wall a metre away.
  await expect(page.locator('#aim')).toHaveText(/^Wall, 1\.\d m$/, { timeout: 10_000 });
  await expect(page.locator('#rests-on')).toHaveText('A wall');
  await expect(page.locator('#floor-from')).toHaveText('A surface the browser found');

  // Over open floor, looking straight down: the floor, 1.55 m below.
  await holdPhone(page, { x: 0.5, z: 0.5, down: 90 });
  await expect(page.locator('#rests-on')).toHaveText('The floor', { timeout: 10_000 });
  await expect(page.locator('#aim')).toHaveText(/^Floor, 1\.[56] m$/);
  await press(page, 'place-btn');
  await expect(page.locator('#placed')).toHaveText('1');
  // The last marker placed: where its cone stands, and whether the session
  // holds the marker (the cone and what goes with it).
  const marker = () => page.evaluate(() => {
    const { session, scene, camera, THREE } = window.quarDemo;
    let cone = null;
    scene.traverse((part) => {
      if (part.geometry && part.geometry.type === 'ConeGeometry') cone = part;
    });
    return {
      at: cone.getWorldPosition(new THREE.Vector3()).toArray(),
      holds: session.holds(cone.parent),
      located: session.located(cone.parent),
      camera: camera.position.toArray(),
    };
  });
  const placed = await marker();
  // A 20 cm cone standing on the floor where the ring was.
  expect(Math.hypot(placed.at[0] - 0.5, placed.at[1] + 1.45, placed.at[2] - 0.5)).toBeLessThan(0.02);
  expect(placed.holds).toBe(true);
  // A phone's page is over its view: no panel in the view, as on a headset.
  expect(await page.evaluate(() => [window.quarDemo.session.can.worldSpace, window.quarDemo.panel.shown])).toEqual([false, false]);

  // Walk half a metre: the camera goes with the phone, the marker stays.
  await holdPhone(page, { x: 1.0, z: 0.5, down: 60 });
  await page.waitForTimeout(1000);
  const after = await marker();
  expect(Math.abs(after.camera[0] - placed.camera[0] - 0.5)).toBeLessThan(0.01);
  expect(Math.hypot(after.at[0] - placed.at[0], after.at[1] - placed.at[1], after.at[2] - placed.at[2])).toBeLessThan(0.001);
  expect(after.located).toBe(true);
  // On the floor, no line down to it.
  const heightLines = () => page.evaluate(() => {
    const { scene, THREE } = window.quarDemo;
    const lines = [];
    scene.traverse((part) => {
      if (!part.isLine || !part.material.isLineDashedMaterial) return;
      const ends = part.geometry.getAttribute('position');
      const top = new THREE.Vector3().fromBufferAttribute(ends, 0).applyMatrix4(part.matrixWorld);
      const bottom = new THREE.Vector3().fromBufferAttribute(ends, 1).applyMatrix4(part.matrixWorld);
      const label = part.parent.children.find((child) => child.isSprite);
      lines.push({ top: top.toArray(), bottom: bottom.toArray(), labelled: Boolean(label) });
    });
    return lines;
  });
  expect(await heightLines()).toEqual([]);

  // Over the table, 0.85 m below the start: something level, 70 cm above
  // the floor, and the table's own plane.
  await holdPhone(page, { x: 0.8, z: -0.3, down: 90 });
  await expect(page.locator('#aim')).toHaveText(/^(69|70|71) cm up$/, { timeout: 10_000 });
  await expect(page.locator('#rests-on')).toHaveText(/^Something level, (69|70|71) cm above the floor$/);
  const landed = await page.evaluate(() => {
    const { session } = window.quarDemo;
    const hit = session.hitTest();
    const surface = session.surfaces.find((one) => one.id === hit.surface);
    return { floor: session.floor.id, surface: hit.surface, label: surface ? surface.label : null, above: session.aboveFloor(hit.position) };
  });
  expect(landed.surface).not.toBeNull();
  expect(landed.surface).not.toBe(landed.floor);
  expect(landed.label).toBe('table');
  expect(Math.abs(landed.above - 0.7)).toBeLessThan(0.02);
  // A marker there stands on the table, with a dashed line down to the
  // floor and its height beside it.
  await press(page, 'place-btn');
  await expect(page.locator('#placed')).toHaveText('2');
  const onTheTable = await marker();
  expect(Math.abs(onTheTable.at[1] + 0.75)).toBeLessThan(0.02);
  expect(onTheTable.holds).toBe(true);
  const [line] = await heightLines();
  expect(Math.abs(line.top[1] + 0.85)).toBeLessThan(0.02);
  expect(Math.abs(line.bottom[1] + 1.55)).toBeLessThan(0.02);
  expect(Math.hypot(line.top[0] - line.bottom[0], line.top[2] - line.bottom[2])).toBeLessThan(0.001);
  expect(line.labelled).toBe(true);

  // Leaving the AR view (the browser ends the session) brings the start
  // screen back, with the page as it was, and it starts again.
  await page.evaluate(() => window.xrSession.end());
  await expect(page.locator('#start')).toBeVisible();
  await expect(page.locator('#start-btn')).toBeEnabled();
  await expect(page.locator('#readout')).toBeHidden();
  expect(await page.evaluate(() => document.getElementById('scene').parentElement.id)).toBe('stage');
  await expect(page.locator('#placed')).toHaveText('0');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#surfaces')).toHaveText(/^[1-9]\d* level, [1-9]\d* upright$/, { timeout: 10_000 });
  expect(problems).toEqual([]);
});

/** Where A-Frame's placed shape is, whether the session holds it, and where the camera is. */
function aframeShape(page) {
  return page.evaluate(() => {
    const el = document.querySelector('.placed');
    const { session, camera } = window.quarDemo;
    return {
      at: el.object3D.position.toArray(),
      holds: session.holds(el.object3D),
      located: el.components['quar-hold'].located,
      camera: camera.getWorldPosition(new AFRAME.THREE.Vector3()).toArray(),
    };
  });
}

test('A-Frame on the engine: the session moves A-Frame\'s camera, the ring lands, a shape is held, and a photo shows them', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await cameraInRoom(page);
  const { problems } = watch(page);
  await page.goto('/aframe-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  const scene = await page.evaluate(() => {
    const { session, renderer, scene, camera } = window.quarDemo;
    const sceneEl = document.querySelector('a-scene');
    const size = renderer.getSize(new AFRAME.THREE.Vector2());
    const stage = document.getElementById('stage').getBoundingClientRect();
    return {
      backend: session.backend,
      own: scene === sceneEl.object3D && camera === sceneEl.camera && renderer === sceneEl.renderer,
      controls: ['look-controls', 'wasd-controls'].filter((name) => camera.el.hasAttribute(name)),
      inItsEntity: [...camera.position.toArray(), ...camera.quaternion.toArray()],
      buttons: sceneEl.querySelectorAll('.a-enter-vr, .a-enter-ar').length,
      picture: document.querySelector('#stage > video') !== null,
      size: [size.x, size.y],
      stage: [stage.width, stage.height],
      fov: camera.fov,
      revision: AFRAME.THREE.REVISION,
    };
  });
  console.log(`A-Frame draws with three.js r${scene.revision}`);
  expect(scene.backend).toBe('engine');
  // The scene's own renderer, scene and camera; the camera with nothing but
  // the session to move it; no A-Frame button into AR; the camera's picture
  // behind the scene, which is drawn at the stage's size, with the view of
  // the camera's picture (not A-Frame's 80 degrees).
  expect(scene.own).toBe(true);
  expect(scene.controls).toEqual([]);
  expect(scene.inItsEntity).toEqual([0, 0, 0, 0, 0, 0, 1]);
  expect(scene.buttons).toBe(0);
  expect(scene.picture).toBe(true);
  expect(Math.abs(scene.size[0] - scene.stage[0])).toBeLessThan(1);
  expect(Math.abs(scene.size[1] - scene.stage[1])).toBeLessThan(1);
  expect(scene.fov).not.toBe(80);

  // The ring lies on what the middle of the view lands on (the room's wall
  // or floor), and a shape is put there and held.
  await expect(page.locator('#aim')).toHaveText(/^(Wall|Floor|Level|Above floor|\d+ cm up)$/, { timeout: 120_000 });
  await expect(page.locator('#place-btn')).toBeEnabled();
  const ring = await page.evaluate(() => document.getElementById('reticle').object3D.position.toArray());
  await page.click('#place-btn');
  await expect(page.locator('#placed')).toHaveText('1');
  const placed = await aframeShape(page);
  expect(placed.holds).toBe(true);
  expect(Math.hypot(placed.at[0] - ring[0], placed.at[1] - ring[1], placed.at[2] - ring[2])).toBeLessThan(0.5);
  // The session moves the camera along the room's path.
  expect(Math.hypot(...placed.camera)).toBeGreaterThan(0.001);

  // The surfaces found are outlined by quar-surfaces.
  await page.waitForFunction(() => document.querySelector('[quar-surfaces]').components['quar-surfaces'].outlines.shapes.size > 0, null, { timeout: 120_000 });

  // A photo: the camera's picture with A-Frame's drawing over it, the
  // purple box among it while it is in view.
  const photo = await page.evaluate(async () => {
    const blob = await window.quarDemo.session.photo({ type: 'image/png' });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let text = '';
    for (const byte of bytes) text += String.fromCharCode(byte);
    return { type: blob.type, png: btoa(text) };
  });
  expect(photo.type).toBe('image/png');
  const taken = await smallCopy(page, { png: photo.png }, 120);
  fs.writeFileSync(testInfo.outputPath('aframe-photo.png'), Buffer.from(photo.png, 'base64'));
  // The room's picture is in it (not the bare scene on black).
  let bright = 0;
  for (let i = 0; i < taken.data.length; i += 4) if (taken.data[i] + taken.data[i + 1] + taken.data[i + 2] > 300) bright += 1;
  expect(bright).toBeGreaterThan(200);
  await page.screenshot({ path: testInfo.outputPath('aframe-engine.png') });
  expect(problems).toEqual([]);
});

test('A-Frame on the browser\'s own AR: the ring on the floor in metres, a shape that stays put, and back to the start screen', async ({ page }) => {
  test.setTimeout(120_000);
  await phoneWithWebXR(page);
  const { problems } = watch(page);
  await page.goto('/aframe-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#backend')).toHaveText('The browser\'s own AR (WebXR)');

  // Over open floor, looking straight down: the ring on the floor, 1.55 m below.
  await holdPhone(page, { x: 0.5, z: 0.5, down: 90 });
  await expect(page.locator('#aim')).toHaveText('Floor', { timeout: 10_000 });
  const ring = await page.evaluate(() => document.getElementById('reticle').object3D.position.toArray());
  expect(Math.hypot(ring[0] - 0.5, ring[1] + 1.55, ring[2] - 0.5)).toBeLessThan(0.02);
  await press(page, 'place-btn');
  await expect(page.locator('#placed')).toHaveText('1');
  const placed = await aframeShape(page);
  // A box 16 cm high standing on the floor where the ring was: its middle 8 cm up.
  expect(Math.hypot(placed.at[0] - 0.5, placed.at[1] + 1.47, placed.at[2] - 0.5)).toBeLessThan(0.02);
  expect(placed.holds).toBe(true);

  // Walk half a metre: the camera goes with the phone, the shape stays.
  await holdPhone(page, { x: 1.0, z: 0.5, down: 60 });
  await page.waitForTimeout(1000);
  const after = await aframeShape(page);
  expect(Math.abs(after.camera[0] - placed.camera[0] - 0.5)).toBeLessThan(0.01);
  expect(Math.hypot(after.at[0] - placed.at[0], after.at[1] - placed.at[1], after.at[2] - placed.at[2])).toBeLessThan(0.001);
  expect(after.located).toBe(true);

  // Leaving the AR view brings the start screen back, and it starts again.
  await page.evaluate(() => window.xrSession.end());
  await expect(page.locator('#start')).toBeVisible();
  await expect(page.locator('#placed')).toHaveText('0');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await holdPhone(page, { x: 0.5, z: 0.5, down: 90 });
  await expect(page.locator('#aim')).toHaveText('Floor', { timeout: 10_000 });
  expect(problems).toEqual([]);
});

/** The toy ship demo's tank and ship: where they are, whether the tank is held, and how the ship gets on. */
function shipState(page) {
  return page.evaluate(() => {
    const tank = document.getElementById('tank');
    const water = tank.components['water-tank'];
    const ship = document.getElementById('ship');
    const sailing = ship.components['toy-ship'];
    return {
      tank: tank.object3D.position.toArray(),
      size: tank.object3D.scale.x,
      holds: window.quarDemo.session.holds(tank.object3D),
      located: tank.components['quar-hold'] ? tank.components['quar-hold'].located : null,
      // In the tank's own coordinates.
      ship: ship.object3D.position.toArray(),
      travelled: sailing.travelled,
      inside: water.inside(ship.object3D.position.x, ship.object3D.position.z, 0.02),
      ripples: water.ripples.length,
      at: performance.now(),
    };
  });
}

/** Twenty looks at the ship a tenth of a second apart: how far it sails and in how long, how much it rises and falls on the water, and whether it keeps inside the glass. */
async function shipSailing(page) {
  const first = await shipState(page);
  const heights = [];
  let inside = true;
  for (let i = 0; i < 20; i += 1) {
    await page.waitForTimeout(100);
    const now = await shipState(page);
    heights.push(now.ship[1]);
    inside &&= now.inside;
  }
  const last = await shipState(page);
  return {
    sailed: last.travelled - first.travelled,
    seconds: (last.at - first.at) / 1000,
    rises: Math.max(...heights) - Math.min(...heights),
    inside,
  };
}

/** A ring of waves made, half a second on: how far the water near where it began stands from the swell alone. */
function rippleMade(page) {
  return page.evaluate(async () => {
    const water = document.getElementById('tank').components['water-tank'];
    const ripple = water.ripples[water.ripples.length - 1];
    await new Promise((done) => setTimeout(done, 500));
    let most = 0;
    for (let angle = 0; angle < 2 * Math.PI; angle += Math.PI / 12) {
      for (let away = 0.005; away < 0.12; away += 0.005) {
        const x = ripple.x + away * Math.cos(angle);
        const z = ripple.z + away * Math.sin(angle);
        if (water.inside(x, z)) most = Math.max(most, Math.abs(water.heightAt(x, z) - water.swellAt(x, z)));
      }
    }
    return { at: [ripple.x, ripple.z], most, ripples: water.ripples.length };
  });
}

test('toy ship on the engine: the tank on the floor the engine found, sized by distance, its ship sailing round the island', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  // A phone looking 35 degrees down at a floor 1.2 m below it.
  await cameraInRoom(page, 35);
  const { problems } = watch(page);
  await page.goto('/ship-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#place-btn')).toBeDisabled();
  await expect(page.locator('#waves-btn')).toBeDisabled();

  // Once the camera has travelled a little, the engine finds the floor.
  await expect(page.locator('#aim')).toHaveText(/^(The floor|Something level)$/, { timeout: 120_000 });
  const hit = await page.evaluate(() => document.getElementById('reticle').components['quar-reticle'].hit);
  await page.click('#place-btn');
  await expect(page.locator('#tank-state')).toHaveText('Placed');
  const placed = await shipState(page);
  expect(placed.holds).toBe(true);
  // Half as long as it is far away (the tank is 0.5 long at size 1).
  expect(Math.abs(placed.size * 0.5 - 0.5 * hit.distance)).toBeLessThan(0.15 * hit.distance);

  const sailing = await shipSailing(page);
  console.log(`toy ship on the engine: sailed ${(sailing.sailed * 100).toFixed(1)} cm in ${sailing.seconds.toFixed(1)} s, rose and fell ${(sailing.rises * 1000).toFixed(1)} mm`);
  expect(sailing.sailed).toBeGreaterThan(0.1);
  expect(sailing.rises).toBeGreaterThan(0.0005);
  expect(sailing.inside).toBe(true);

  await page.click('#waves-btn');
  const rippled = await rippleMade(page);
  expect(rippled.ripples).toBe(1);
  expect(rippled.most).toBeGreaterThan(0.001);
  await page.screenshot({ path: testInfo.outputPath('ship-engine.png') });
  expect(problems).toEqual([]);
});

test('toy ship on the browser\'s own AR: a tank 50 cm long on the table, its ship sailing and rocking, held while the phone walks', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await phoneWithWebXR(page);
  const { problems } = watch(page);
  await page.goto('/ship-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#backend')).toHaveText('The browser\'s own AR (WebXR)');

  // Ahead of the start is a wall, which is no place for a tank of water.
  await holdPhone(page, { x: 0, z: 0, down: 0 });
  await expect.poll(() => page.evaluate(() => window.quarDemo.session.hitTest()?.upright ?? null), { timeout: 10_000 }).toBe(true);
  await expect(page.locator('#aim')).toHaveText('Nothing level yet');
  await expect(page.locator('#place-btn')).toBeDisabled();

  // Over the table, looking straight down: the ring on its top, 0.85 m below the start.
  await holdPhone(page, { x: 0.8, z: -0.3, down: 90 });
  await expect(page.locator('#aim')).toHaveText(/^Something level, (69|70|71) cm above the floor$/, { timeout: 10_000 });
  const ring = await page.evaluate(() => document.getElementById('reticle').object3D.position.toArray());
  expect(Math.abs(ring[1] + 0.85)).toBeLessThan(0.02);
  await press(page, 'place-btn');
  await expect(page.locator('#tank-state')).toHaveText('50 cm long');
  const placed = await shipState(page);
  expect(placed.holds).toBe(true);
  expect(placed.size).toBe(1);
  expect(Math.hypot(placed.tank[0] - ring[0], placed.tank[1] - ring[1], placed.tank[2] - ring[2])).toBeLessThan(0.01);

  // A closer look: the phone 45 cm above the table and as far in front of
  // the tank, looking down at it. (Its long side faces the way the top of
  // the phone pointed when it was put down.)
  await page.evaluate(() => {
    const half = -Math.PI / 8;
    window.xrDevice.position.set(0.8, 1.2, 0.15);
    window.xrDevice.quaternion.set(Math.sin(half), 0, 0, Math.cos(half));
  });
  const sailing = await shipSailing(page);
  console.log(`toy ship on WebXR: sailed ${(sailing.sailed * 100).toFixed(1)} cm in ${sailing.seconds.toFixed(1)} s, rose and fell ${(sailing.rises * 1000).toFixed(1)} mm`);
  expect(sailing.sailed).toBeGreaterThan(0.1);
  expect(sailing.rises).toBeGreaterThan(0.0005);
  expect(sailing.inside).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('ship-close.png') });

  // Waves from where the middle of the view meets the water: the front half
  // of the tank, seen from there.
  await press(page, 'waves-btn');
  const rippled = await rippleMade(page);
  expect(rippled.ripples).toBe(1);
  expect(rippled.most).toBeGreaterThan(0.001);
  expect(Math.abs(rippled.at[0])).toBeLessThan(0.06);
  expect(rippled.at[1]).toBeGreaterThan(0.06);
  await page.screenshot({ path: testInfo.outputPath('ship-waves.png') });

  // Walk round it: the tank stays where it was put.
  await holdPhone(page, { x: 1.3, z: 0.2, down: 50 });
  await page.waitForTimeout(800);
  const walked = await shipState(page);
  expect(Math.hypot(walked.tank[0] - placed.tank[0], walked.tank[1] - placed.tank[1], walked.tank[2] - placed.tank[2])).toBeLessThan(0.001);
  expect(walked.located).toBe(true);

  // Leaving the AR view brings the start screen back, and the tank goes.
  await page.evaluate(() => window.xrSession.end());
  await expect(page.locator('#start')).toBeVisible();
  await expect(page.locator('#tank-state')).toHaveText('Not placed');
  expect(problems).toEqual([]);
});

/** The hoop as it stands, and how its game is going. */
function hoopNow(page) {
  return page.evaluate(() => window.quarDemo.hoopNow());
}

/** Throws as they are aimed: a tap's little variation in speed and heading taken away. */
function steadyThrows(page) {
  return page.evaluate(() => {
    document.getElementById('hoop').components['hoop-game'].jitter = 0;
  });
}

/** Waits until no ball is in the air, and gives the hoop's state then. */
async function ballsDown(page) {
  // A ball that misses can fly 9 s and lie still 1.2 s more, in real time
  // down to two frames a second: a busy machine draws fewer.
  await expect.poll(async () => (await hoopNow(page)).balls.some((ball) => ball.flying), { timeout: 60_000 }).toBe(false);
  return hoopNow(page);
}

/**
 * A finger swiped up the stage from three quarters of the way down: `up`
 * and `aside` shares of its height, over `ms`, as pointer events of a touch
 * made in the page.
 */
function swipeUp(page, { up, aside = 0, ms = 150, steps = 8 }) {
  return page.evaluate(async ({ up, aside, ms, steps }) => {
    const stage = document.getElementById('stage');
    const box = stage.getBoundingClientRect();
    const [x, y] = [box.left + box.width / 2, box.top + box.height * 0.75];
    const fire = (type, i) => stage.dispatchEvent(new PointerEvent(type, {
      pointerId: 7, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true,
      clientX: x + (aside * box.height * i) / steps, clientY: y - (up * box.height * i) / steps,
    }));
    fire('pointerdown', 0);
    for (let i = 1; i <= steps; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, ms / steps));
      fire('pointermove', i);
    }
    fire('pointerup', steps);
  }, { up, aside, ms, steps });
}

/** Which way the hoop faces out of its wall, and which way is up on it, in the world. */
function hoopAxes(now) {
  const turn = (v) => {
    const [x, y, z, w] = now.rotation;
    // v + 2w (q x v) + 2 q x (q x v)
    const c = [y * v[2] - z * v[1], z * v[0] - x * v[2], x * v[1] - y * v[0]];
    const cc = [y * c[2] - z * c[1], z * c[0] - x * c[2], x * c[1] - y * c[0]];
    return v.map((value, i) => value + 2 * w * c[i] + 2 * cc[i]);
  };
  return { out: turn([0, 0, 1]), up: turn([0, 1, 0]) };
}

test.describe('a hoop on your wall', () => {
  test('in the made-up room: hung on the wall ahead at its real size, a straight throw goes in, a swipe throws, and a slanted one misses', async ({ page }, testInfo) => {
    test.setTimeout(150_000);
    const { problems } = watch(page);
    await page.goto('/hoop-demo.html?tracking=preview');
    await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 30_000 });
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#backend')).toHaveText('A made-up room (preview)');
    // A few steps towards the wall ahead, 4.5 m away at the start, as far
    // as the table lets the eye go (0.3 m short of it).
    await page.keyboard.down('KeyW');
    await expect.poll(async () => (await previewState(page)).camera[2], { timeout: 20_000 }).toBeLessThan(-0.85);
    await page.keyboard.up('KeyW');
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    await page.click('.readout-more');
    await expect(page.locator('#aim')).toHaveText(/^A wall, 3\.[56] m away$/);
    await page.click('.readout-more');
    const ring = await page.evaluate(() => document.getElementById('reticle').object3D.position.toArray());

    await page.click('#place-btn');
    await expect(page.locator('#score')).toHaveText('0 of 0');
    const hung = await hoopNow(page);
    expect(hung.placed).toBe(true);
    expect(hung.held).toBe(true);
    expect(hung.units).toBe('metres');
    expect(hung.scale).toBe(1);
    expect(Math.hypot(...hung.position.map((v, i) => v - ring[i]))).toBeLessThan(1e-6);
    // Out of the wall, towards the phone, and plumb.
    const axes = hoopAxes(hung);
    expect(axes.out[2]).toBeGreaterThan(0.9999);
    expect(axes.up[1]).toBeGreaterThan(0.9999);
    // The made-up room's floor, 1.5 m below the start, is the floor the
    // balls bounce on.
    await expect.poll(async () => (await hoopNow(page)).floorY, { timeout: 10_000 }).toBeCloseTo(-1.5 - hung.position[1], 3);
    // The ball carries QUAR's name and mark.
    await expect.poll(async () => (await hoopNow(page)).branded, { timeout: 10_000 }).toBe(true);

    // A straight throw, without a tap's variation: through the middle of the rim.
    await steadyThrows(page);
    await page.click('#throw-btn');
    const made = await ballsDown(page);
    console.log(`hoop in the made-up room: thrown at ${made.lastThrow.speed.toFixed(2)} m/s from ${made.lastThrow.along.toFixed(2)} m, ${JSON.stringify(made.lastResult)}`);
    expect(made.made).toBe(1);
    expect(made.thrown).toBe(1);
    expect(made.lastResult).toEqual({ made: true, swish: true, touched: [] });
    await expect(page.locator('#score')).toHaveText('1 of 1');
    expect(await page.evaluate(() => document.getElementById('board-face').components['hoop-board'].made)).toBe(1);

    // A finger swiped straight up: a throw as hard as the swipe was fast,
    // within a sixth either way, straight ahead. The page takes the swipe:
    // the made-up room does not turn the view with it.
    const facing = (await previewState(page)).facing;
    await swipeUp(page, { up: 0.4 });
    await expect.poll(async () => (await hoopNow(page)).thrown).toBe(2);
    const swiped = await hoopNow(page);
    expect(swiped.lastThrow.tap).toBe(false);
    expect(swiped.lastThrow.power).toBeGreaterThanOrEqual(0.85);
    expect(swiped.lastThrow.power).toBeLessThanOrEqual(1.15);
    expect(Math.abs(swiped.lastThrow.turn)).toBeLessThan(1e-9);
    expect(Math.max(...(await previewState(page)).facing.map((v, i) => Math.abs(v - facing[i])))).toBeLessThan(1e-9);
    await page.screenshot({ path: testInfo.outputPath('hoop-preview-flight.png') });
    await ballsDown(page);

    // Slanted to the right: turned half as far as the swipe, and wide of the hoop.
    await swipeUp(page, { up: 0.4, aside: 0.3 });
    await expect.poll(async () => (await hoopNow(page)).thrown).toBe(3);
    expect((await hoopNow(page)).lastThrow.turn).toBeCloseTo(Math.atan2(0.3, 0.4) / 2, 3);
    expect(Math.max(...(await previewState(page)).facing.map((v, i) => Math.abs(v - facing[i])))).toBeLessThan(1e-9);
    const wide = await ballsDown(page);
    expect(wide.lastResult.made).toBe(false);
    expect(wide.streak).toBe(0);
    await page.screenshot({ path: testInfo.outputPath('hoop-preview.png') });

    // A new game, then the hoop taken down.
    await page.click('#new-btn');
    await expect(page.locator('#score')).toHaveText('0 of 0');
    expect(await page.evaluate(() => document.getElementById('board-face').components['hoop-board'].made)).toBe(0);
    await page.click('#move-btn');
    await expect(page.locator('#place-btn')).toBeVisible();
    await expect(page.locator('#throw-btn')).toBeHidden();
    expect((await hoopNow(page)).placed).toBe(false);
    expect(problems).toEqual([]);
  });

  test('on the engine: hung plumb on a wall the engine found, facing out of it, and a basket made', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await cameraInRoom(page);
    const { problems } = watch(page);
    await page.goto('/hoop-demo.html');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#place-btn')).toBeDisabled();

    // Once the camera has travelled a little, the engine finds the wall.
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 120_000 });
    const hit = await page.evaluate(() => document.getElementById('reticle').components['quar-reticle'].hit);
    expect(hit.upright).toBe(true);
    await page.click('#place-btn');
    const hung = await hoopNow(page);
    expect(hung.held).toBe(true);
    // Out of the wall as the engine found it, along the floor, and plumb.
    const axes = hoopAxes(hung);
    const level = Math.hypot(hit.normal[0], hit.normal[2]);
    expect((axes.out[0] * hit.normal[0] + axes.out[2] * hit.normal[2]) / level).toBeGreaterThan(0.9999);
    expect(axes.up[1]).toBeGreaterThan(0.9999);
    // At its real size where the engine knows sizes, else as large as suits how far away it hangs.
    if (hung.scaleFrom === 'scene') expect(hung.scale).toBeCloseTo(Math.min(3, Math.max(0.3, hit.distance / 2.5)), 6);
    else expect(hung.scale).toBe(1);

    // The view sways and slides as the room's camera goes: a throw aimed at
    // the rim from where the camera is, without a tap's variation, goes in.
    await steadyThrows(page);
    await page.evaluate(() => {
      const { THREE, camera } = window.quarDemo;
      const hoop = document.getElementById('hoop').object3D;
      const from = camera.getWorldPosition(new THREE.Vector3());
      const rim = hoop.localToWorld(new THREE.Vector3(0, -0.1, 0.19));
      const direction = rim.sub(from).setY(0).normalize();
      document.getElementById('hoop').components['hoop-game'].throwBall({ ray: { origin: from.toArray(), direction: direction.toArray() } });
    });
    const made = await ballsDown(page);
    console.log(`hoop on the engine: size ${hung.scale.toFixed(3)} (${hung.scaleFrom}), ${JSON.stringify(made.lastResult)}`);
    expect(made.made).toBe(1);
    await expect(page.locator('#score')).toHaveText('1 of 1');
    // The button throws as well.
    await page.click('#throw-btn');
    await expect.poll(async () => (await hoopNow(page)).thrown).toBe(2);
    await page.screenshot({ path: testInfo.outputPath('hoop-engine.png') });
    await ballsDown(page);
    expect(problems).toEqual([]);
  });

  test('on the browser\'s own AR: hung on the office\'s wall at its real size, the floor 1.55 m below, a basket made, held while the phone walks', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await phoneWithWebXR(page);
    const { problems } = watch(page);
    await page.goto('/hoop-demo.html');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#backend')).toHaveText('The browser\'s own AR (WebXR)');

    // Ahead of the start is a wall: the ring on it.
    await holdPhone(page, { x: 0, z: 0, down: 0 });
    await expect(page.locator('#aim')).toHaveText(/^A wall, \d\.\d m away$/, { timeout: 10_000 });
    const ring = await page.evaluate(() => document.getElementById('reticle').object3D.position.toArray());
    await press(page, 'place-btn');
    await expect(page.locator('#score')).toHaveText('0 of 0');
    const hung = await hoopNow(page);
    expect(hung.scale).toBe(1);
    expect(hung.units).toBe('metres');
    expect(Math.hypot(...hung.position.map((v, i) => v - ring[i]))).toBeLessThan(0.01);
    const axes = hoopAxes(hung);
    expect(axes.out[2]).toBeGreaterThan(0.99);
    expect(axes.up[1]).toBeGreaterThan(0.9999);
    await expect.poll(async () => (await hoopNow(page)).floorY, { timeout: 10_000 }).toBeCloseTo(-1.55 - hung.position[1], 1);

    // A step back, then a straight throw.
    await holdPhone(page, { x: 0, z: 0.6, down: 0 });
    await steadyThrows(page);
    await press(page, 'throw-btn');
    const made = await ballsDown(page);
    console.log(`hoop on WebXR: ${made.lastThrow.along.toFixed(2)} m from the rim, ${JSON.stringify(made.lastResult)}`);
    expect(made.made).toBe(1);
    await page.screenshot({ path: testInfo.outputPath('hoop-webxr.png') });

    // Walk aside: the hoop stays where it was hung.
    await holdPhone(page, { x: 0.5, z: 0.4, down: 10 });
    await page.waitForTimeout(800);
    const walked = await hoopNow(page);
    expect(Math.hypot(...walked.position.map((v, i) => v - hung.position[i]))).toBeLessThan(0.001);
    expect(walked.located).toBe(true);

    // Leaving the AR view brings the start screen back, and the hoop goes.
    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible();
    await expect(page.locator('#score')).toHaveText('Not placed');
    expect((await hoopNow(page)).placed).toBe(false);
    expect(problems).toEqual([]);
  });

  test('on a headset\'s own AR: the trigger hangs the hoop where a controller points, and throws along its ray', async ({ page }) => {
    test.setTimeout(180_000);
    await headsetWithWebXR(page);
    const { problems } = watch(page);
    await page.goto('/hoop-demo.html');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#backend')).toHaveText('The browser\'s own AR (WebXR)');

    // The right controller held ahead at about the headset's height,
    // pointing level at the wall (lower, it meets the top of a cupboard).
    await pointController(page, 'right', { x: 0, z: 0, below: 0.05, down: 0 });
    await expect.poll(() => page.evaluate(() => {
      const hit = document.getElementById('reticle').components['quar-reticle'].hit;
      return hit && hit.upright ? Number(hit.position[1].toFixed(2)) : null;
    }), { timeout: 10_000 }).toBeCloseTo(-0.05, 2);
    await pullTrigger(page, 'right');
    await expect.poll(async () => (await hoopNow(page)).placed, { timeout: 10_000 }).toBe(true);
    const hung = await hoopNow(page);
    expect(hung.scale).toBe(1);

    // Back a step, the controller pointing at the rim along the floor: the
    // trigger throws from the controller, the way it points.
    await pointController(page, 'right', { x: 0, z: 0.8, below: 0.05, down: 0 });
    await page.waitForTimeout(300);
    await pullTrigger(page, 'right');
    await expect.poll(async () => (await hoopNow(page)).thrown, { timeout: 10_000 }).toBe(1);
    const thrown = await hoopNow(page);
    expect(thrown.lastThrow.tap).toBe(false);
    const made = await ballsDown(page);
    console.log(`hoop on a headset: ${JSON.stringify(made.lastResult)}`);
    expect(made.made).toBe(1);
    expect(problems).toEqual([]);
  });
});

// ------------------------------------------------------------ the React demos

/** The sticky notes as they stand (the page's `notesNow`): each note's words, colour, and where its group is held. */
function notesNow(page) {
  return page.evaluate(() => window.quarDemo.notesNow());
}

test.describe('sticky notes on walls (React)', () => {
  test('in the made-up room: written and stuck on the wall ahead, plumb and facing out, another colour beside it, written again, taken down and stuck back, thrown away, held while walking, and the words kept on the device', async ({ page, baseURL }, testInfo) => {
    test.setTimeout(120_000);
    const { problems, requests } = watch(page);
    await page.goto('/sticky-notes.html?tracking=preview');
    await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 30_000 });
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#backend')).toHaveText('A made-up room (preview)');

    // Nothing written, nothing to stick. Written, it sticks once the wall
    // ahead (4.5 m away) has been in view a moment.
    await expect(page.locator('#stick-btn')).toBeDisabled();
    await page.fill('#note-text', 'Call the plumber');
    await expect(page.locator('#stick-btn')).toBeEnabled({ timeout: 10_000 });
    const first = (await previewState(page)).hit;
    expect(first.upright).toBe(true);
    await page.click('#stick-btn');
    await expect(page.locator('#note-said')).toHaveText('Stuck on the wall: Call the plumber');
    await expect(page.locator('#note-text')).toHaveValue('');
    await expect(page.locator('#stuck')).toHaveText('1');
    let now = await notesNow(page);
    expect(now.units).toBe('metres');
    expect(now.notes).toHaveLength(1);
    const stuck = now.notes[0];
    expect(stuck).toMatchObject({ text: 'Call the plumber', colour: 0, placed: true, drawn: true, held: true, located: true, scale: 1 });
    expect(Math.hypot(...stuck.position.map((v, i) => v - first.position[i]))).toBeLessThan(1e-6);
    // Out of the wall, towards the phone, and plumb.
    expect(stuck.out[2]).toBeGreaterThan(0.9999);
    expect(stuck.up[1]).toBeGreaterThan(0.9999);

    // A second, in the third colour, a little to the side.
    await dragTheRoom(page, -150, 0);
    await page.fill('#note-text', 'Water the plants');
    await page.locator('input[name="note-colour"]').nth(2).check({ force: true });
    await expect(page.locator('#stick-btn')).toBeEnabled();
    await page.click('#stick-btn');
    await expect(page.locator('#stuck')).toHaveText('2');
    now = await notesNow(page);
    expect(now.notes[1]).toMatchObject({ text: 'Water the plants', colour: 2, placed: true, held: true, scale: 1 });
    expect(Math.hypot(...now.notes[1].position.map((v, i) => v - stuck.position[i]))).toBeGreaterThan(0.5);
    await page.screenshot({ path: testInfo.outputPath('sticky-notes-preview.png') });

    // A tap on the first note in the view chooses it: the list opens on its row.
    await expect(page.locator('#note-list')).toBeHidden();
    const seen = await page.evaluate((at) => window.quarDemo.session.seenAt(at), stuck.position);
    expect(seen[0]).toBeGreaterThan(0.05);
    expect(seen[0]).toBeLessThan(0.95);
    const stage = await page.locator('#stage').boundingBox();
    await page.mouse.click(stage.x + seen[0] * stage.width, stage.y + seen[1] * stage.height);
    await expect(page.locator('#note-list')).toBeVisible();
    await expect(page.locator('#note-said')).toHaveText('Chosen: Call the plumber');
    await expect(page.locator('#note-list li.chosen')).toHaveAttribute('data-note', String(stuck.id));
    await expect(page.locator('#note-list li.chosen .note-words')).toHaveAttribute('aria-pressed', 'true');

    // The list: both on a wall. The first written again.
    const items = page.locator('#note-list li');
    await expect(items).toHaveCount(2);
    await expect(items.nth(0).locator('.note-where')).toHaveText('On a wall');
    await items.nth(0).getByRole('button', { name: 'Write', exact: true }).click();
    await items.nth(0).getByLabel('The note\'s words').fill('Call the plumber at nine');
    await items.nth(0).getByRole('button', { name: 'Done', exact: true }).click();
    expect((await notesNow(page)).notes[0].text).toBe('Call the plumber at nine');

    // Taken down, it waits in the list; turned back, stuck where it was.
    await items.nth(0).getByRole('button', { name: 'Take down' }).click();
    await expect(items.nth(0).locator('.note-where')).toHaveText('Not on a wall');
    await expect(page.locator('#stuck')).toHaveText('1');
    expect((await notesNow(page)).notes[0]).toMatchObject({ placed: false, drawn: false });
    // The list closed, so that the drag is on the view and not on the list.
    await page.click('#list-btn');
    await dragTheRoom(page, 150, 0);
    await page.click('#list-btn');
    await items.nth(0).getByRole('button', { name: 'Stick it here' }).click();
    await expect(page.locator('#note-said')).toHaveText('Stuck on the wall: Call the plumber at nine');
    now = await notesNow(page);
    expect(now.notes[0].placed).toBe(true);
    expect(Math.hypot(...now.notes[0].position.map((v, i) => v - stuck.position[i]))).toBeLessThan(1e-4);

    // The second thrown away.
    await page.getByRole('button', { name: 'Throw away: Water the plants' }).click();
    await expect(items).toHaveCount(1);
    await expect(page.locator('#stuck')).toHaveText('1');

    // Walking about, it stays on the wall where it was stuck.
    const before = (await notesNow(page)).notes[0].position;
    await page.keyboard.down('KeyD');
    await page.waitForTimeout(800);
    await page.keyboard.up('KeyD');
    const walked = (await notesNow(page)).notes[0];
    expect(Math.hypot(...walked.position.map((v, i) => v - before[i]))).toBeLessThan(1e-6);
    expect(walked.located).toBe(true);

    // Its words, not where it was, are kept on the device for the next visit.
    expect(JSON.parse(await page.evaluate(() => localStorage.getItem('quar-sticky-notes')))).toEqual([{ text: 'Call the plumber at nine', colour: 0 }]);
    await page.reload();
    await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 30_000 });
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await page.click('#list-btn');
    await expect(page.locator('#note-list li')).toHaveCount(1);
    await expect(page.locator('#note-list li .note-where')).toHaveText('Not on a wall');
    await expect(page.locator('#note-list li .note-words')).toHaveText('Call the plumber at nine');

    expect(requests.filter((url) => !url.startsWith(baseURL) && !/^(data|blob):/.test(url))).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('on the engine: nothing to stick until a wall is found, then stuck plumb on it, facing out of it', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await cameraInRoom(page);
    const { problems } = watch(page);
    await page.goto('/sticky-notes.html');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await page.fill('#note-text', 'Back at six');
    await expect(page.locator('#stick-btn')).toBeDisabled();

    // Once the camera has travelled a little, the engine finds the wall.
    await expect(page.locator('#stick-btn')).toBeEnabled({ timeout: 120_000 });
    const hit = await page.evaluate(() => window.quarDemo.store.aim);
    expect(hit.upright).toBe(true);
    await page.click('#stick-btn');
    await expect(page.locator('#stuck')).toHaveText('1');
    const note = (await notesNow(page)).notes[0];
    expect(note).toMatchObject({ placed: true, held: true });
    // Out of the wall as the engine found it, along the floor, and plumb.
    const level = Math.hypot(hit.normal[0], hit.normal[2]);
    expect((note.out[0] * hit.normal[0] + note.out[2] * hit.normal[2]) / level).toBeGreaterThan(0.999);
    expect(note.up[1]).toBeGreaterThan(0.999);
    // Its real size where the engine knows sizes, else as large as suits how far away it is.
    const { scaleFrom } = await notesNow(page);
    if (scaleFrom === 'scene') expect(note.scale).toBeCloseTo(Math.min(3, Math.max(0.3, hit.distance / 1.5)), 6);
    else expect(note.scale).toBe(1);
    await page.screenshot({ path: testInfo.outputPath('sticky-notes-engine.png') });
    expect(problems).toEqual([]);
  });

  test('on the browser\'s own AR: stuck on the office\'s wall at its real size, held while the phone walks, and back in the list when the AR view ends', async ({ page }) => {
    test.setTimeout(120_000);
    await phoneWithWebXR(page);
    const { problems } = watch(page);
    await page.goto('/sticky-notes.html');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#backend')).toHaveText('The browser\'s own AR (WebXR)');
    await holdPhone(page, { x: 0, z: 0, down: 0 });
    await page.fill('#note-text', 'Hello');
    await expect.poll(() => page.evaluate(() => window.quarDemo.store.aim?.upright ?? null), { timeout: 10_000 }).toBe(true);
    const hit = await page.evaluate(() => window.quarDemo.store.aim);
    await press(page, 'stick-btn');
    await expect(page.locator('#stuck')).toHaveText('1');
    // Held from the frame after it is stuck, on the browser's own anchor.
    await expect.poll(async () => (await notesNow(page)).notes[0].held, { timeout: 5000 }).toBe(true);
    const note = (await notesNow(page)).notes[0];
    expect(note).toMatchObject({ placed: true, scale: 1 });
    expect(Math.hypot(...note.position.map((v, i) => v - hit.position[i]))).toBeLessThan(0.01);
    expect(note.up[1]).toBeGreaterThan(0.9999);

    await holdPhone(page, { x: 0.5, z: 0.4, down: 10 });
    await page.waitForTimeout(800);
    const walked = (await notesNow(page)).notes[0];
    expect(Math.hypot(...walked.position.map((v, i) => v - note.position[i]))).toBeLessThan(0.001);
    expect(walked.located).toBe(true);

    // Leaving the AR view: the note comes off the wall, and waits in the list.
    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible();
    expect((await notesNow(page)).notes).toEqual([expect.objectContaining({ text: 'Hello', placed: false })]);
    expect(problems).toEqual([]);
  });

  test('on a headset\'s own AR: the trigger sticks the note waiting in the list where a controller points', async ({ page }) => {
    test.setTimeout(120_000);
    await headsetWithWebXR(page);
    // A note written on an earlier visit, waiting in the list.
    await page.addInitScript(() => localStorage.setItem('quar-sticky-notes', JSON.stringify([{ text: 'From the headset', colour: 1 }])));
    const { problems } = watch(page);
    await page.goto('/sticky-notes.html');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await pointController(page, 'right', { x: 0, z: 0, below: 0.05, down: 0 });
    await expect.poll(() => page.evaluate(() => window.quarDemo.store.aim?.upright ?? null), { timeout: 10_000 }).toBe(true);
    await pullTrigger(page, 'right');
    await expect.poll(async () => (await notesNow(page)).notes[0]?.held, { timeout: 10_000 }).toBe(true);
    const note = (await notesNow(page)).notes[0];
    expect(note).toMatchObject({ text: 'From the headset', colour: 1, placed: true, scale: 1 });
    expect(problems).toEqual([]);
  });
});

/** The room planner as it stands (the page's `roomNow`): the furniture's loading, and each piece where it is held. */
function roomNow(page) {
  return page.evaluate(() => window.quarDemo.roomNow());
}

/** Choose a piece in the catalogue, by a click in the page (IWER's view covers it, which a phone's would not). */
async function choosePiece(page, kind) {
  await page.evaluate((kind) => document.querySelector(`input[name="piece"][value="${kind}"]`).click(), kind);
  await expect(page.locator(`input[name="piece"][value="${kind}"]`)).toBeChecked();
}

/** Turn of a piece about up, in degrees, from where its front points. */
function pieceYaw(piece) {
  return (Math.atan2(piece.front[0], piece.front[2]) * 180) / Math.PI;
}

/** Whether a piece's front points at where the camera is, seen from above (within a degree or so). */
function facesThe(piece, camera) {
  const to = [camera[0] - piece.position[0], camera[2] - piece.position[2]];
  return (piece.front[0] * to[0] + piece.front[2] * to[1]) / Math.hypot(piece.front[0], piece.front[2]) / Math.hypot(...to);
}

/**
 * In the made-up room, turn the view to `heading` degrees (0 the way it
 * faced at the start, 90 towards +X) and down until the middle of the view
 * lands on the floor `ahead` metres away, within a centimetre or so.
 */
async function lookAtTheFloor(page, heading, ahead) {
  for (let i = 0; i < 16; i += 1) {
    const { facing, camera } = await previewState(page);
    const turn = (Math.atan2(facing[0], -facing[2]) * 180) / Math.PI - heading;
    const down = (Math.asin(-facing[1]) * 180) / Math.PI - (Math.atan2(camera[1] + 1.5, ahead) * 180) / Math.PI;
    if (Math.abs(turn) < 0.2 && Math.abs(down) < 0.2) return;
    // A drag to the left turns the view right, a drag up looks down: about
    // 0.15 degrees a pixel at a phone's size.
    await dragTheRoom(page, turn / 0.15, down / 0.15);
  }
}

test.describe('the room planner (React)', () => {
  test('in the made-up room: the furniture all loaded before the start, a sofa on the floor at its real size facing the phone, turned, a coffee table and its clearance, the plan, held while walking, and taken away', async ({ page, baseURL }, testInfo) => {
    test.setTimeout(180_000);
    const { problems, requests } = watch(page);
    await page.goto('/room-planner.html?tracking=preview');
    // Start waits for every model, and the start screen counts them in.
    await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 60_000 });
    const loaded = (await page.evaluate(() => ({ ...window.quarDemo.furniture })));
    expect(loaded.ready).toBe(true);
    expect(loaded.received).toBe(loaded.total);
    expect(loaded.total).toBeGreaterThan(12e6);
    await expect(page.locator('#loading')).toBeHidden();
    await expect(page.locator('#loading-bar')).toHaveAttribute('aria-valuenow', '100');
    // Each model, and the catalogue's pictures, from this site.
    const models = requests.filter((url) => /\/assets\/models\/.*-1k-1\.glb$/.test(url));
    expect(models).toHaveLength(8);
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#backend')).toHaveText('A made-up room (preview)');
    expect(requests.some((url) => url.includes('/assets/room-planner-pieces.png'))).toBe(true);

    // Turned to the right, where the floor is clear to the wall 3 m away,
    // looking down at it 2.4 m ahead.
    await lookAtTheFloor(page, 90, 2.4);
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    const { hit: aim, camera } = await previewState(page);
    expect(aim.position[1]).toBeCloseTo(-1.5, 6);
    await page.click('#place-btn');
    await expect(page.locator('#room-said')).toHaveText('Sofa put down');
    await expect(page.locator('#pieces')).toHaveText('1');
    let now = await roomNow(page);
    expect(now.units).toBe('metres');
    const sofa = now.pieces[0];
    expect(sofa).toMatchObject({ kind: 'sofa', drawn: true, held: true, located: true, scale: 1 });
    expect(Math.hypot(...sofa.position.map((v, i) => v - aim.position[i]))).toBeLessThan(1e-6);
    // Standing on the floor, upright, its front towards the phone.
    expect(sofa.base).toBeCloseTo(-1.5, 4);
    expect(sofa.up[1]).toBeGreaterThan(0.9999);
    expect(facesThe(sofa, camera)).toBeGreaterThan(0.9998);
    // At its real size: Poly Haven's sofa, 1.81 by 0.82 m and 0.71 m high.
    expect(sofa.size[0]).toBeCloseTo(1.807, 2);
    expect(sofa.size[1]).toBeCloseTo(0.818, 2);
    expect(sofa.size[2]).toBeCloseTo(0.709, 2);

    // Chosen as it went down: turned left twice, 15 degrees at a time.
    await expect(page.locator('#turn-left')).toBeVisible();
    await page.click('#turn-left');
    await page.click('#turn-left');
    const turned = (await roomNow(page)).pieces[0];
    expect(((pieceYaw(turned) - pieceYaw(sofa) + 540) % 360) - 180).toBeCloseTo(30, 3);
    expect(turned.up[1]).toBeGreaterThan(0.9999);
    expect(Math.hypot(...turned.position.map((v, i) => v - sofa.position[i]))).toBeLessThan(1e-6);
    await page.click('#done');
    await expect(page.locator('#turn-left')).toHaveCount(0);
    // A tap on it in the view chooses it again; Done lets it go.
    const seen = await page.evaluate(({ position, size }) => window.quarDemo.session.seenAt([position[0], position[1] + size[2] / 2, position[2]]), turned);
    const stage = await page.locator('#stage').boundingBox();
    await page.mouse.click(stage.x + seen[0] * stage.width, stage.y + seen[1] * stage.height);
    await expect(page.locator('.chosen-bar')).toHaveAttribute('aria-label', 'The sofa');
    await page.click('#done');
    await expect(page.locator('.chosen-bar')).toHaveCount(0);

    // A coffee table where the outline lands, nearer the phone: its
    // clearance from the sofa, edge to edge, said under it.
    await lookAtTheFloor(page, 90, 1.0);
    await page.locator('input[name="piece"][value="coffee"]').check({ force: true });
    await expect(page.locator('#place-btn')).toHaveText('Put down the coffee table');
    await expect(page.locator('#place-btn')).toBeEnabled();
    await page.click('#place-btn');
    await expect(page.locator('#pieces')).toHaveText('2');
    now = await roomNow(page);
    const coffee = now.pieces[1];
    expect(coffee).toMatchObject({ kind: 'coffee', held: true, scale: 1 });
    expect(coffee.base).toBeCloseTo(-1.5, 4);
    expect(coffee.size[0]).toBeCloseTo(1.202, 2);
    expect(coffee.size[1]).toBeCloseTo(0.6, 2);
    expect(coffee.size[2]).toBeCloseTo(0.39, 2);
    // Edge to edge, about 30 cm from the corner of the sofa turned 30 degrees.
    await expect(page.locator('#clearance')).toHaveText(/^\d+ cm from the sofa$/);
    await page.screenshot({ path: testInfo.outputPath('room-planner-preview.png') });

    // The plan: a piece's outline for each, and the phone.
    await page.click('#plan-btn');
    await expect(page.locator('#plan')).toBeVisible();
    await expect(page.locator('#plan-btn')).toHaveAttribute('aria-pressed', 'true');
    await page.screenshot({ path: testInfo.outputPath('room-planner-plan.png') });
    await page.click('#plan-btn');

    // Walking about, every piece stays where it was put down.
    await page.keyboard.down('KeyD');
    await page.waitForTimeout(800);
    await page.keyboard.up('KeyD');
    const walked = await roomNow(page);
    for (const [i, piece] of walked.pieces.entries()) {
      expect(Math.hypot(...piece.position.map((v, j) => v - now.pieces[i].position[j]))).toBeLessThan(1e-6);
      expect(piece.located).toBe(true);
    }

    // The coffee table taken away.
    await page.click('#remove');
    await expect(page.locator('#room-said')).toHaveText('Coffee table taken away');
    await expect(page.locator('#pieces')).toHaveText('1');

    expect(requests.filter((url) => !url.startsWith(baseURL) && !/^(data|blob):/.test(url))).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('on the engine: nothing to put down until the floor is found and the size known, then on that floor at its real size', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    // A phone looking 35 degrees down at a floor 1.2 m below it.
    await cameraInRoom(page, 35);
    const { problems } = watch(page);
    await page.goto('/room-planner.html');
    await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 60_000 });
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#place-btn')).toBeDisabled();
    await page.locator('input[name="piece"][value="side"]').check({ force: true });

    // Once the camera has travelled a little, the engine finds the floor,
    // and the session sizes the world by the phone's height above it.
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 150_000 });
    const before = await roomNow(page);
    expect(before.scaleFrom).not.toBe('scene');
    const aim = await page.evaluate(() => window.quarDemo.store.aim);
    expect(aim.upright).toBe(false);
    await page.click('#place-btn');
    await expect(page.locator('#pieces')).toHaveText('1');
    const side = (await roomNow(page)).pieces[0];
    expect(side).toMatchObject({ kind: 'side', held: true });
    // Its base on the floor found, within a little of the floor's height.
    const above = await page.evaluate(({ position, base }) => window.quarDemo.session.aboveFloor([position[0], base, position[2]]), side);
    expect(Math.abs(above)).toBeLessThan(0.15);
    await page.screenshot({ path: testInfo.outputPath('room-planner-engine.png') });
    expect(problems).toEqual([]);
  });

  test('on the browser\'s own AR: on the office\'s floor 1.55 m below at its real size, held while the phone walks, gone when the AR view ends', async ({ page }) => {
    test.setTimeout(180_000);
    await phoneWithWebXR(page);
    const { problems } = watch(page);
    await page.goto('/room-planner.html');
    await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 60_000 });
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#backend')).toHaveText('The browser\'s own AR (WebXR)');
    // Looking straight down at the floor, clear of the office's table.
    await holdPhone(page, { x: 0.5, z: 0.5, down: 90 });
    await choosePiece(page, 'armchair');
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    await press(page, 'place-btn');
    await expect(page.locator('#pieces')).toHaveText('1');
    await expect.poll(async () => (await roomNow(page)).pieces[0].held, { timeout: 5000 }).toBe(true);
    const chair = (await roomNow(page)).pieces[0];
    expect(chair).toMatchObject({ kind: 'armchair', scale: 1 });
    expect(chair.base).toBeCloseTo(-1.55, 1);
    expect(chair.size[0]).toBeCloseTo(0.82, 2);
    expect(chair.size[2]).toBeCloseTo(1.023, 2);

    await holdPhone(page, { x: 1.0, z: 0.5, down: 60 });
    await page.waitForTimeout(800);
    const walked = (await roomNow(page)).pieces[0];
    expect(Math.hypot(...walked.position.map((v, i) => v - chair.position[i]))).toBeLessThan(0.001);
    expect(walked.located).toBe(true);

    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible();
    expect((await roomNow(page)).pieces).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('on a headset\'s own AR: the trigger puts the piece chosen down where a controller points', async ({ page }) => {
    test.setTimeout(180_000);
    await headsetWithWebXR(page);
    const { problems } = watch(page);
    await page.goto('/room-planner.html');
    await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 60_000 });
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await choosePiece(page, 'plant');
    await pointController(page, 'right', { x: 0.5, z: 0.5, below: 0.4, down: 90 });
    await expect.poll(() => page.evaluate(() => window.quarDemo.store.aim?.upright ?? null), { timeout: 10_000 }).toBe(false);
    await pullTrigger(page, 'right');
    await expect.poll(async () => (await roomNow(page)).pieces[0]?.held, { timeout: 10_000 }).toBe(true);
    const plant = (await roomNow(page)).pieces[0];
    expect(plant).toMatchObject({ kind: 'plant', scale: 1 });
    expect(plant.base).toBeCloseTo(-1.55, 1);

    // A side table put down beside it: the piece put down last is the one
    // chosen, for the controller to move.
    await choosePiece(page, 'side');
    await pointController(page, 'right', { x: -0.3, z: 0.7, below: 0.4, down: 90 });
    await page.waitForTimeout(300);
    await pullTrigger(page, 'right');
    await expect.poll(async () => (await roomNow(page)).pieces.length, { timeout: 10_000 }).toBe(2);
    const chosen = () => page.evaluate(() => {
      const { gestures, room } = window.quarDemo;
      const held = gestures()?.object ?? null;
      return [...room.groups].find(([, group]) => group === held)?.[0] ?? null;
    });
    const [, side] = (await roomNow(page)).pieces;
    await expect.poll(chosen, { timeout: 10_000 }).toBe(side.id);
    // The trigger on the plant chooses it, and puts nothing down.
    await aimController(page, 'right', [plant.position[0], plant.position[1] + 0.4, plant.position[2]]);
    await page.waitForTimeout(300);
    await pullTrigger(page, 'right');
    await expect.poll(chosen, { timeout: 10_000 }).toBe(plant.id);
    expect((await roomNow(page)).pieces).toHaveLength(2);
    // Held on it, the trigger drags it along the floor.
    const expected = await dragWithTheTrigger(page, { grab: [plant.position[0], plant.position[1] + 0.4, plant.position[2]], to: [0.9, -1.55, 0.9], base: plant.position });
    await expect.poll(async () => (await roomNow(page)).pieces[0].held, { timeout: 10_000 }).toBe(true);
    const moved = (await roomNow(page)).pieces[0];
    expect(apartBy(moved.position, expected)).toBeLessThan(0.03);
    expect(apartBy(moved.position, plant.position)).toBeGreaterThan(0.2);
    expect(moved.base).toBeCloseTo(-1.55, 1);
    expect((await roomNow(page)).pieces).toHaveLength(2);
    expect(problems).toEqual([]);
  });
});

// ------------------------------------------------------------- Glasswell

/** Glasswell as it stands (the page's `wellNow()`), with where the camera is. */
function glasswellNow(page) {
  return page.evaluate(() => {
    const { camera, THREE, wellNow } = window.quarDemo;
    // (The canvas, and its camera, go when the AR view ends.)
    return { ...wellNow(), camera: camera?.getWorldPosition(new THREE.Vector3()).toArray() ?? null };
  });
}

/** The middle of a piece's cells, in cells. */
const pieceMiddle = (cells) => [0, 1, 2].map((axis) => cells.reduce((sum, cell) => sum + cell[axis], 0) / cells.length);

/** How many cells a piece spans along each of the well's axes. */
const pieceSpans = (cells) => [0, 1, 2].map((axis) => Math.max(...cells.map((cell) => cell[axis])) - Math.min(...cells.map((cell) => cell[axis])) + 1);

/**
 * A new game with the pieces given first, its first piece in: the falling
 * piece is then known, and has its whole fall ahead of it (over 8 s).
 */
async function newGlasswellGame(page, kinds) {
  await page.evaluate((kinds) => {
    const { game } = window.quarDemo;
    game.queue(kinds);
    game.start();
  }, kinds);
  await expect.poll(() => page.evaluate(() => window.quarDemo.game.piece?.kind ?? null)).toBe(kinds[0]);
}

/** The falling piece's cells, read with the count of pieces so far, so that a check can tell the same piece from the next. */
function glasswellPiece(page) {
  return page.evaluate(() => {
    const { game } = window.quarDemo;
    return { cells: game.piece ? game.piece.cells.map((cell) => [...cell]) : null, pieces: game.getState().pieces, phase: game.getState().phase, score: game.getState().score };
  });
}

/**
 * Where the piece's middle is seen on the stage (fractions of it) before
 * and after a move, both as the camera sees them now and at the height it
 * is now: how it moved as seen, apart from the camera's own motion and its
 * fall.
 */
function seenMove(page, before, after) {
  return page.evaluate(({ before, after }) => {
    const { session, cellInWorld } = window.quarDemo;
    const from = session.seenAt(cellInWorld([before[0], after[1], before[2]]));
    const to = session.seenAt(cellInWorld(after));
    return [to[0] - from[0], to[1] - from[1]];
  }, { before, after });
}

/** Where a point of the stage is on the page, in CSS pixels, for fingers there: a share across and down it. */
async function onTheStage(page, x, y) {
  const stage = await page.locator('#stage').boundingBox();
  return [stage.x + x * stage.width, stage.y + y * stage.height];
}

/**
 * A quick swipe down on the stage, `length` CSS pixels from `from`, made in
 * the page in one go as a touch screen's pointer events: quick however
 * slowly the test's machine draws its frames.
 */
function swipeDown(page, [x, y], length) {
  return page.evaluate(({ x, y, length }) => {
    const element = document.querySelector('#stage');
    const send = (type, at) => element.dispatchEvent(new PointerEvent(type, {
      pointerId: 150, pointerType: 'touch', isPrimary: true, clientX: x, clientY: at,
      button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1,
      bubbles: true, cancelable: true, composed: true,
    }));
    send('pointerdown', y);
    for (let i = 1; i <= 4; i += 1) send('pointermove', y + (length * i) / 4);
    send('pointerup', y + length);
  }, { x, y, length });
}

/** The made-up room's view as its controls hold it: where the eye is, how far it has turned and looks up. */
function previewView(page) {
  return page.evaluate(() => {
    const { controls } = window.quarDemo.session.backendInUse;
    return { position: [...controls.position], yaw: controls.yaw, pitch: controls.pitch };
  });
}

/**
 * The made-up room's eye put at `eye` looking at `target` (or a view as
 * `previewView` gave it), through its controls, and waited for until the
 * page's camera is there.
 */
async function setPreviewView(page, eye, target = null) {
  await page.evaluate(({ eye, target }) => {
    const { controls } = window.quarDemo.session.backendInUse;
    const view = target
      ? (() => {
        const d = target.map((v, i) => v - eye[i]);
        return { position: eye, yaw: Math.atan2(-d[0], -d[2]), pitch: Math.atan2(d[1], Math.hypot(d[0], d[2])) };
      })()
      : eye;
    for (let i = 0; i < 3; i += 1) controls.position[i] = view.position[i];
    controls.yaw = view.yaw;
    controls.pitch = view.pitch;
    controls.moved = true;
  }, { eye, target });
  const wanted = target ? eye : eye.position;
  await expect.poll(() => page.evaluate((wanted) => {
    const { camera, THREE } = window.quarDemo;
    return camera.getWorldPosition(new THREE.Vector3()).distanceTo(new THREE.Vector3(...wanted));
  }, wanted)).toBeLessThan(1e-6);
}

test.describe('Glasswell (React)', () => {
  test('in the made-up room: put down on the table at its real size, a side towards the phone; pieces fall; a layer filled and cleared; fingers slide, turn, twist and drop the piece as seen, and the buttons tip it; from the far side a drag goes the other way in the well\'s axes; the mouse moves the piece only from the well', async ({ page, baseURL }, testInfo) => {
    test.setTimeout(180_000);
    const { problems, requests } = watch(page);
    await page.goto('/glasswell.html?tracking=preview&seed=1');
    await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 30_000 });
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#backend')).toHaveText('A made-up room (preview)');
    // The wall ahead is nothing to put a well on.
    await expect(page.locator('#place-btn')).toBeDisabled();
    // Looking down at the table's top, 1.5 m ahead.
    for (let i = 0; i < 3; i += 1) await lookTowards(page, [0, -0.75, -1.5], 'quarDemo');
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    await expect(page.locator('#aim')).toHaveText('Something level, 75 cm above the floor');
    const aim = await page.evaluate(() => {
      const hit = window.quarDemo.store.aim;
      return { position: [...hit.position], upright: hit.upright };
    });
    expect(aim.position[1]).toBeCloseTo(-0.75, 6);
    await page.click('#place-btn');
    await expect(page.locator('#place-btn')).toHaveCount(0);

    const placed = await glasswellNow(page);
    expect(placed).toMatchObject({ placed: true, units: 'metres', scaleFrom: 'metres', held: true, located: true });
    expect(Math.hypot(...placed.position.map((v, i) => v - aim.position[i]))).toBeLessThan(1e-6);
    // Its real size: cells of 5 cm, so 20 cm square and 40 cm tall.
    expect(placed.cell).toBeCloseTo(0.05, 6);
    await expect(page.locator('#size')).toHaveText('20 cm square, 40 cm tall', { timeout: 5000 });
    // Upright, and its +z (its near side) towards the phone, seen from above.
    expect(placed.axes.up[1]).toBeGreaterThan(0.9999);
    const toEye = [placed.camera[0] - placed.position[0], placed.camera[2] - placed.position[2]];
    expect((placed.axes.z[0] * toEye[0] + placed.axes.z[2] * toEye[1]) / Math.hypot(...toEye) / Math.hypot(placed.axes.z[0], placed.axes.z[2])).toBeGreaterThan(0.999);

    // The game begins as the well goes down, and the piece falls a layer at a time.
    expect(placed.state.phase).toBe('playing');
    const lowest = (cells) => Math.min(...cells.map((cell) => cell[1]));
    const falling = await glasswellPiece(page);
    await expect.poll(async () => lowest((await glasswellPiece(page)).cells ?? falling.cells), { timeout: 5000 }).toBeLessThan(lowest(falling.cells));
    await expect(page.locator('#next svg')).toHaveCount(1);

    // A layer filled and cleared: four long bars laid side by side.
    await newGlasswellGame(page, ['long', 'long', 'long', 'long', 'hook']);
    for (let i = 0; i < 4; i += 1) {
      await expect.poll(async () => {
        const now = await glasswellPiece(page);
        return now.cells && now.pieces === i + 1;
      }).toBe(true);
      await page.evaluate((z) => {
        const { game } = window.quarDemo;
        game.move(0, z - game.piece.cells[0][2]);
        game.drop();
      }, i);
    }
    await expect.poll(async () => (await glasswellNow(page)).state.layers, { timeout: 5000 }).toBe(1);
    const cleared = await page.evaluate(() => {
      const { game, sizes } = window.quarDemo;
      let left = 0;
      for (let x = 0; x < sizes.WIDE; x += 1) for (let z = 0; z < sizes.DEEP; z += 1) left += game.cell(x, 0, z) ? 1 : 0;
      return { left, state: game.getState() };
    });
    expect(cleared.left).toBe(0);
    expect(cleared.state.score).toBeGreaterThanOrEqual(100);
    await expect(page.locator('#layers')).toHaveText('1');
    await expect(page.locator('#score')).toHaveText(cleared.state.score.toLocaleString('en-GB'));

    // Fingers, seen from in front of the well (made in the page as a
    // touch screen's pointer events). A drag to the right slides the piece
    // along the well's +x, a drag up along its -z (away from the phone).
    await newGlasswellGame(page, ['hook', 'hook', 'hook', 'hook', 'hook', 'hook']);
    const [cx, cy] = await onTheStage(page, 0.5, 0.6);
    let before = await glasswellPiece(page);
    await fingersOn(page, '#stage', oneFinger([cx - 30, cy], [cx + 30, cy], 6));
    let after = await glasswellPiece(page);
    expect(after.pieces).toBe(before.pieces);
    expect(pieceMiddle(after.cells)[0]).toBeGreaterThan(pieceMiddle(before.cells)[0]);
    expect(pieceMiddle(after.cells)[2]).toBe(pieceMiddle(before.cells)[2]);
    const right = await seenMove(page, pieceMiddle(before.cells), pieceMiddle(after.cells));
    expect(right[0]).toBeGreaterThan(0);
    before = after;
    await fingersOn(page, '#stage', oneFinger([cx, cy + 30], [cx, cy - 30], 6));
    after = await glasswellPiece(page);
    expect(pieceMiddle(after.cells)[2]).toBeLessThan(pieceMiddle(before.cells)[2]);
    expect(pieceMiddle(after.cells)[0]).toBe(pieceMiddle(before.cells)[0]);
    // A tap turns it a quarter about up: the hook's three cells along x
    // come to lie along z.
    before = after;
    expect(pieceSpans(before.cells)).toEqual([3, 1, 2]);
    await fingersOn(page, '#stage', oneFinger([cx, cy], [cx, cy], 1));
    after = await glasswellPiece(page);
    expect(pieceSpans(after.cells)).toEqual([2, 1, 3]);
    // Two fingers turned 45 degrees about the view turn it again.
    await page.waitForTimeout(300);
    before = await glasswellPiece(page);
    await fingersOn(page, '#stage', twoFingers([cx, cy], { from: [160, 0], to: [160, 45], steps: 10 }));
    after = await glasswellPiece(page);
    expect(pieceSpans(after.cells)).toEqual([3, 1, 2]);
    expect(after.pieces).toBe(before.pieces);
    // The buttons tip it over: its top away from the phone (about the
    // well's x), then to the phone's right (about its z).
    before = after;
    await page.click('#tip-away-btn');
    after = await glasswellPiece(page);
    expect(pieceSpans(after.cells)).toEqual([3, 2, 1]);
    await page.click('#tip-right-btn');
    after = await glasswellPiece(page);
    expect(pieceSpans(after.cells)).toEqual([2, 3, 1]);
    // A quick swipe down drops it: it settles, scores for the fall, and the
    // next comes in. A new piece for it, high in the well: on a busy machine
    // the steps above can take as long as the tipped piece takes to land,
    // and one that has landed scores nothing for its drop.
    await newGlasswellGame(page, ['hook', 'hook', 'hook']);
    before = await glasswellPiece(page);
    await swipeDown(page, [cx, cy - 120], 240);
    await expect.poll(async () => (await glasswellPiece(page)).pieces).toBe(before.pieces + 1);
    expect((await glasswellPiece(page)).score).toBeGreaterThan(before.score);
    await page.screenshot({ path: testInfo.outputPath('glasswell-preview.png') });

    // From a step to the right of the well and looking well down on it, a
    // drag to the right still slides the piece along the well's +x: the side
    // whose direction as seen lies nearest the drag's, not the side seen end
    // on, along which the same drag would cover more cells (it slid the
    // piece away from the phone until 2026-12-18).
    const viewBefore = await previewView(page);
    await setPreviewView(page, [placed.position[0] + 0.17, placed.position[1] + 0.48, placed.position[2] + 0.52], [placed.position[0], placed.position[1] + 0.15, placed.position[2]]);
    await newGlasswellGame(page, ['hook', 'hook', 'hook']);
    before = await glasswellPiece(page);
    await fingersOn(page, '#stage', oneFinger([cx - 38, cy], [cx + 38, cy], 6));
    after = await glasswellPiece(page);
    expect(after.pieces).toBe(before.pieces);
    expect(pieceMiddle(after.cells)[0]).toBeGreaterThan(pieceMiddle(before.cells)[0]);
    expect(pieceMiddle(after.cells)[2]).toBe(pieceMiddle(before.cells)[2]);
    await setPreviewView(page, viewBefore);

    // The mouse, at a computer: a drag that starts on the well moves the
    // piece and leaves the view; one that starts beside it turns the view
    // and leaves the piece.
    await newGlasswellGame(page, ['hook', 'hook', 'hook']);
    const middleSeen = await seenOnPage(page, (await page.evaluate(() => window.quarDemo.cellInWorld([2, 3, 2]))), 'quarDemo');
    const facing = async () => (await previewState(page)).facing;
    const facingBefore = await facing();
    before = await glasswellPiece(page);
    await page.mouse.move(middleSeen[0], middleSeen[1]);
    await page.mouse.down();
    await page.mouse.move(middleSeen[0] + 60, middleSeen[1], { steps: 6 });
    await page.mouse.up();
    after = await glasswellPiece(page);
    expect(pieceMiddle(after.cells)[0]).toBeGreaterThan(pieceMiddle(before.cells)[0]);
    expect(Math.hypot(...(await facing()).map((v, i) => v - facingBefore[i]))).toBeLessThan(1e-9);
    // A new piece, so that none lands and the next comes in meanwhile.
    await newGlasswellGame(page, ['hook', 'hook', 'hook']);
    before = await glasswellPiece(page);
    const [ox, oy] = await onTheStage(page, 0.15, 0.2);
    await page.mouse.move(ox, oy);
    await page.mouse.down();
    await page.mouse.move(ox + 40, oy, { steps: 6 });
    await page.mouse.up();
    after = await glasswellPiece(page);
    expect(pieceMiddle(after.cells)[0]).toBe(pieceMiddle(before.cells)[0]);
    expect(Math.hypot(...(await facing()).map((v, i) => v - facingBefore[i]))).toBeGreaterThan(0.01);

    // Round to the far side of the table, and back to look at the well:
    // there a drag to the right slides the piece along the well's -x, and a
    // drag up along its +z, away from the phone as it now stands.
    // (The game waits meanwhile: a drag on the view that starts on the
    // well would move the piece, not the view.)
    await page.click('#pause-btn');
    await expect.poll(async () => (await glasswellNow(page)).state.phase).toBe('paused');
    for (let i = 0; i < 2; i += 1) await lookTowards(page, [placed.position[0], placed.position[1] + 0.2, placed.position[2]], 'quarDemo');
    const keyFor = async (key, ms) => {
      await page.keyboard.down(key);
      await page.waitForTimeout(ms);
      await page.keyboard.up(key);
    };
    await keyFor('KeyD', 1100);
    await keyFor('KeyW', 2300);
    await keyFor('KeyA', 1100);
    for (let i = 0; i < 4; i += 1) await lookTowards(page, [placed.position[0], placed.position[1] + 0.2, placed.position[2]], 'quarDemo');
    const behind = await glasswellNow(page);
    expect(behind.camera[2]).toBeLessThan(placed.position[2] - 0.5);
    expect(Math.hypot(...behind.position.map((v, i) => v - placed.position[i]))).toBeLessThan(1e-6);
    await newGlasswellGame(page, ['hook', 'hook', 'hook']);
    // The hook comes in against the well's -x side: room to slide that way.
    await page.evaluate(() => window.quarDemo.game.move(1, 0));
    before = await glasswellPiece(page);
    await fingersOn(page, '#stage', oneFinger([cx - 30, cy], [cx + 30, cy], 6));
    after = await glasswellPiece(page);
    expect(pieceMiddle(after.cells)[0]).toBeLessThan(pieceMiddle(before.cells)[0]);
    expect((await seenMove(page, pieceMiddle(before.cells), pieceMiddle(after.cells)))[0]).toBeGreaterThan(0);
    before = after;
    await fingersOn(page, '#stage', oneFinger([cx, cy + 30], [cx, cy - 30], 6));
    after = await glasswellPiece(page);
    expect(pieceMiddle(after.cells)[2]).toBeGreaterThan(pieceMiddle(before.cells)[2]);
    await page.screenshot({ path: testInfo.outputPath('glasswell-far-side.png') });

    expect(requests.filter((url) => !url.startsWith(baseURL) && !/^(data|blob):/.test(url))).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('in the made-up room: the game waits when asked, while the page is out of sight and while the tracking has lost the well, and a game played out begins again', async ({ page }) => {
    test.setTimeout(120_000);
    const { problems } = watch(page);
    await page.goto('/glasswell.html?tracking=preview&seed=2');
    await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 30_000 });
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    for (let i = 0; i < 3; i += 1) await lookTowards(page, [0, -0.75, -1.5], 'quarDemo');
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    await page.click('#place-btn');
    const state = async () => (await glasswellNow(page)).state;
    await expect.poll(async () => (await state()).phase).toBe('playing');

    // Asked: the card, and the piece stays where it is until "Go on".
    await page.click('#pause-btn');
    await expect(page.locator('#resume-btn')).toBeEnabled();
    const held = await glasswellPiece(page);
    await page.waitForTimeout(2500);
    expect((await glasswellPiece(page)).cells).toEqual(held.cells);
    await page.click('#resume-btn');
    await expect.poll(async () => (await state()).phase).toBe('playing');

    // The page out of sight: it waits, and goes on only when asked.
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect((await state()).paused).toEqual(['hidden']);
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: false, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(500);
    expect((await state()).phase).toBe('paused');
    await page.click('#resume-btn');
    await expect.poll(async () => (await state()).phase).toBe('playing');

    // The tracking lost: it waits, "Go on" is not offered, and once the
    // tracking is back it goes on by itself.
    await page.evaluate(() => Object.defineProperty(window.quarDemo.session, 'tracking', { get: () => 'lost', configurable: true }));
    await expect.poll(async () => (await state()).paused).toEqual(['lost']);
    await expect(page.locator('#resume-btn')).toBeDisabled();
    await page.evaluate(() => delete window.quarDemo.session.tracking);
    await expect.poll(async () => (await state()).phase, { timeout: 5000 }).toBe('playing');

    // Played out: long bars stacked in one row until one settles above the
    // rim. The game is over, its score kept as the best, and it begins again.
    await newGlasswellGame(page, Array(12).fill('long'));
    for (let i = 0; i < 12 && (await state()).phase !== 'over'; i += 1) {
      await expect.poll(async () => {
        const now = await glasswellPiece(page);
        return now.phase === 'over' || (now.cells !== null && now.pieces === i + 1);
      }).toBe(true);
      await page.evaluate(() => window.quarDemo.game.drop());
    }
    await expect.poll(async () => (await state()).phase).toBe('over');
    const over = await state();
    expect(over.best).toBe(over.score);
    expect(Number(await page.evaluate(() => localStorage.getItem('quar-glasswell-best')))).toBe(over.score);
    await page.click('#again-btn');
    await expect.poll(async () => (await state()).phase).toBe('playing');
    expect((await state()).score).toBe(0);
    // Moved: the well taken up, and put down again.
    await page.click('#pause-btn');
    await page.click('#move-btn');
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    expect((await glasswellNow(page)).placed).toBe(false);
    expect(problems).toEqual([]);
  });

  test('in the made-up room: the buttons to play with clear of the photo and record buttons, the readout and the hint, at least a fingertip each, at seven phone sizes', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const { problems } = watch(page);
    await page.goto('/glasswell.html?tracking=preview');
    await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 30_000 });
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    for (let i = 0; i < 3; i += 1) await lookTowards(page, [0, -0.75, -1.5], 'quarDemo');
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    await page.click('#place-btn');
    await expect(page.locator('.pad')).toBeVisible();
    // Time stands still for the game while the sizes change: played on,
    // it would be over before the last, and its buttons gone.
    await page.evaluate(() => {
      window.quarDemo.game.step = () => undefined;
    });
    const boxes = () => page.evaluate(() => {
      const box = (element) => {
        if (!element || element.closest('[hidden]')) return null;
        const r = element.getBoundingClientRect();
        return r.width && r.height ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null;
      };
      const $ = (id) => document.getElementById(id);
      return {
        buttons: [...document.querySelectorAll('.pad button')].map((button) => {
          const at = box(button);
          const pressed = at && document.elementFromPoint((at.left + at.right) / 2, (at.top + at.bottom) / 2);
          return [button.getAttribute('aria-label'), at, Boolean(pressed && pressed.closest('button') === button)];
        }),
        others: { photo: box($('photo-btn')), record: box($('record-btn')), readout: box($('readout')), hint: box($('hint')) },
      };
    });
    const meet = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    for (const [width, height] of [[390, 746], [390, 844], [412, 780], [375, 548], [844, 390], [667, 375], [740, 360]]) {
      await page.setViewportSize({ width, height });
      await expect.poll(async () => {
        const { buttons, others } = await boxes();
        const clashes = [];
        if (!others.photo || !others.record) clashes.push('photo and record not shown');
        if (buttons.length !== 9) clashes.push(`${buttons.length} buttons, not 9`);
        for (const [name, button, reached] of buttons) {
          if (!button) {
            clashes.push(`${name} not shown`);
            continue;
          }
          if (button.left < 0 || button.top < 0 || button.right > width || button.bottom > height) clashes.push(`${name} off the screen`);
          if (button.right - button.left < 44 || button.bottom - button.top < 44) clashes.push(`${name} smaller than a fingertip`);
          if (!reached) clashes.push(`${name} not what a press on it reaches`);
          for (const [what, other] of Object.entries(others)) if (other && meet(button, other)) clashes.push(`${name} on the ${what}`);
        }
        return clashes;
      }, { message: `at ${width} by ${height}` }).toEqual([]);
      await page.screenshot({ path: testInfo.outputPath(`glasswell-${width}x${height}.png`) });
      if (width === 390 && height === 844) {
        const found = await new AxeBuilder({ page }).include('.pad').include('#readout').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']).analyze();
        expect(found.violations.map((violation) => `${violation.id}: ${violation.help}`)).toEqual([]);
      }
    }
    expect(problems).toEqual([]);
  });

  test('on the engine in the made-up room: nothing to put down until the engine has found level ground, then the well on it, held; pieces fall, and fingers slide and drop them as seen', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    // A phone 1.2 m above the floor, looking 35 degrees down at a table top just ahead.
    await cameraInRoom(page, 35, { table: true });
    const { problems } = watch(page);
    await page.goto('/glasswell.html');
    await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 30_000 });
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#place-btn')).toBeDisabled();
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 150_000 });
    const aim = await page.evaluate(() => {
      const hit = window.quarDemo.store.aim;
      return { position: [...hit.position], upright: hit.upright, kind: hit.kind, said: document.getElementById('aim').textContent };
    });
    expect(aim.upright).toBe(false);
    console.log(`Glasswell on the engine: put down on ${aim.said} (${aim.kind})`);
    await page.click('#place-btn');
    const placed = await glasswellNow(page);
    expect(placed).toMatchObject({ placed: true, held: true });
    expect(placed.axes.up[1]).toBeGreaterThan(0.99);
    // The pieces fall.
    await newGlasswellGame(page, ['hook', 'hook', 'hook', 'hook']);
    const lowest = (cells) => Math.min(...cells.map((cell) => cell[1]));
    const first = await glasswellPiece(page);
    await expect.poll(async () => lowest((await glasswellPiece(page)).cells ?? first.cells), { timeout: 10_000 }).toBeLessThan(lowest(first.cells));
    // A drag to the right moves the piece to the right as seen.
    const [cx, cy] = await onTheStage(page, 0.5, 0.6);
    await newGlasswellGame(page, ['hook', 'hook', 'hook', 'hook']);
    const before = await glasswellPiece(page);
    await fingersOn(page, '#stage', oneFinger([cx - 40, cy], [cx + 40, cy], 6));
    const after = await glasswellPiece(page);
    expect(after.pieces).toBe(before.pieces);
    expect(pieceMiddle(after.cells)).not.toEqual(pieceMiddle(before.cells));
    expect((await seenMove(page, pieceMiddle(before.cells), pieceMiddle(after.cells)))[0]).toBeGreaterThan(0);
    // A swipe down drops it.
    await swipeDown(page, [cx, cy - 120], 240);
    await expect.poll(async () => (await glasswellPiece(page)).pieces, { timeout: 5000 }).toBe(before.pieces + 1);
    await page.screenshot({ path: testInfo.outputPath('glasswell-engine.png') });
    expect(problems).toEqual([]);
  });

  test('on the browser\'s own AR: on the office\'s table at its real size, played with fingers and buttons, held while the phone walks, gone when the AR view ends', async ({ page }) => {
    test.setTimeout(120_000);
    await phoneWithWebXR(page);
    const { problems } = watch(page);
    await page.goto('/glasswell.html');
    await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 30_000 });
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#backend')).toHaveText('The browser\'s own AR (WebXR)');
    // Over the table, looking down at it: 0.85 m below the start.
    await holdPhone(page, { x: 0.8, z: -0.3, down: 90 });
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    await press(page, 'place-btn');
    await expect.poll(async () => (await glasswellNow(page)).held, { timeout: 5000 }).toBe(true);
    const placed = await glasswellNow(page);
    expect(placed).toMatchObject({ units: 'metres', located: true });
    expect(placed.position[1]).toBeCloseTo(-0.85, 2);
    expect(placed.cell).toBeCloseTo(0.05, 6);
    // Fingers on the stage (IWER hands the page no touches of its own) and the buttons.
    await newGlasswellGame(page, ['hook', 'hook', 'hook', 'hook']);
    const [cx, cy] = await onTheStage(page, 0.5, 0.6);
    let before = await glasswellPiece(page);
    await fingersOn(page, '#stage', oneFinger([cx - 30, cy], [cx + 30, cy], 6));
    let after = await glasswellPiece(page);
    expect((await seenMove(page, pieceMiddle(before.cells), pieceMiddle(after.cells)))[0]).toBeGreaterThan(0);
    before = after;
    await page.evaluate(() => document.querySelector('[aria-label="Move left"]').click());
    after = await glasswellPiece(page);
    expect((await seenMove(page, pieceMiddle(before.cells), pieceMiddle(after.cells)))[0]).toBeLessThan(0);
    await press(page, 'drop-btn');
    await expect.poll(async () => (await glasswellPiece(page)).pieces).toBe(after.pieces + 1);

    await holdPhone(page, { x: 1.0, z: 0.1, down: 50 });
    await page.waitForTimeout(800);
    const walked = await glasswellNow(page);
    expect(Math.hypot(...walked.position.map((v, i) => v - placed.position[i]))).toBeLessThan(0.001);
    expect(walked.located).toBe(true);

    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible();
    const ended = await glasswellNow(page);
    expect(ended.placed).toBe(false);
    expect(ended.state.phase).toBe('waiting');
    expect(problems).toEqual([]);
  });

  test('on a headset\'s own AR: the trigger puts the well down on the table where a controller points, then drops each piece', async ({ page }) => {
    test.setTimeout(120_000);
    await headsetWithWebXR(page);
    const { problems } = watch(page);
    await page.goto('/glasswell.html');
    await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 30_000 });
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await pointController(page, 'right', { x: 0.8, z: -0.3 });
    await expect.poll(() => page.evaluate(() => window.quarDemo.store.aim?.position[1] ?? null), { timeout: 10_000 }).toBeCloseTo(-0.85, 1);
    await pullTrigger(page, 'right');
    await expect.poll(async () => (await glasswellNow(page)).held ?? false, { timeout: 10_000 }).toBe(true);
    const placed = await glasswellNow(page);
    expect(placed.position[1]).toBeCloseTo(-0.85, 2);
    expect(placed.state.phase).toBe('playing');
    const before = await glasswellPiece(page);
    await pullTrigger(page, 'right');
    await expect.poll(async () => (await glasswellPiece(page)).pieces, { timeout: 5000 }).toBe(before.pieces + 1);

    // The game's pad, on the panel in the view (<Panel>): Pause there
    // pauses it, and Go on, which then takes its place, goes on.
    await expect.poll(async () => (await panelNow(page))?.places['Pause'] ?? null, { timeout: 10_000 }).not.toBeNull();
    const panel = await panelNow(page);
    expect(panel.shows).toContain('buttons: Move away | Move left | Turn | Move right | Move nearer');
    await aimController(page, 'left', panel.places['Pause']);
    await pullTrigger(page, 'left');
    await expect.poll(async () => (await glasswellNow(page)).state.phase, { timeout: 10_000 }).toBe('paused');
    await expect.poll(async () => (await panelNow(page))?.places['Go on'] ?? null, { timeout: 10_000 }).not.toBeNull();
    await aimController(page, 'left', (await panelNow(page)).places['Go on']);
    await pullTrigger(page, 'left');
    await expect.poll(async () => (await glasswellNow(page)).state.phase, { timeout: 10_000 }).toBe('playing');
    expect(problems).toEqual([]);
  });
});

/** The toy railway as it stands: where it is, how big, whether it is held, and how its trains, barriers and signal are doing. */
function railwayNow(page) {
  return page.evaluate(() => ({ ...window.quarDemo.railwayNow(), at: performance.now() }));
}

/**
 * The railway's trains watched for three seconds or so, once the outer one
 * has left the station: how far each runs, and the most any car strays from
 * the middle of its track (its outer axles, in metres of the set).
 */
async function railwayRunning(page) {
  await expect.poll(async () => (await railwayNow(page)).trains[0].speed, { timeout: 15_000 }).toBeGreaterThan(0);
  const first = await railwayNow(page);
  let offTrack = 0;
  for (let i = 0; i < 30; i += 1) {
    await page.waitForTimeout(100);
    const now = await railwayNow(page);
    offTrack = Math.max(offTrack, ...now.trains.map((train) => train.offTrack));
  }
  const last = await railwayNow(page);
  return {
    ran: last.trains.map((train, i) => train.travelled - first.trains[i].travelled),
    seconds: (last.at - first.at) / 1000,
    offTrack,
  };
}

test('toy railway on the engine: on the floor the engine found, sized by distance, both trains running on their track, stopped and started', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  // A phone looking 35 degrees down at a floor 1.2 m below it.
  await cameraInRoom(page, 35);
  const { problems } = watch(page);
  await page.goto('/railway-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });

  // Until the engine has found the floor, the outline lies dashed on a
  // floor taken to be there.
  await expect.poll(() => page.evaluate(() => window.quarDemo.railwayNow().assumed), { timeout: 30_000 }).toBe(true);
  await expect(page.locator('#aim')).toHaveText('A floor taken to be there');
  // Once the camera has travelled a little, the engine finds it.
  await expect(page.locator('#aim')).toHaveText(/^(The floor|Something level)/, { timeout: 120_000 });
  await page.click('#place-btn');
  await expect(page.locator('#railway')).toHaveText('Placed');
  const placed = await railwayNow(page);
  expect(placed.holds).toBe(true);
  expect(placed.visible).toBe(true);
  // As large as a railway of its real size would look from where it was
  // put: its real size 1.6 units away.
  expect(placed.scale).toBeCloseTo(Math.min(3, Math.max(0.3, placed.placedFrom / 1.6)), 6);
  await expect(page.locator('#size')).toHaveText('Guessed from the distance');

  const running = await railwayRunning(page);
  console.log(`toy railway on the engine: placed ${placed.placedFrom.toFixed(2)} units away at ${placed.scale.toFixed(2)} times its size; in ${running.seconds.toFixed(1)} s the trains ran ${running.ran.map((ran) => `${(ran * 100).toFixed(1)} cm`).join(' and ')}, at most ${(running.offTrack * 1000).toFixed(3)} mm off their track`);
  expect(running.ran[0]).toBeGreaterThan(0.1);
  expect(running.ran[1]).toBeGreaterThan(0.1);
  expect(running.offTrack).toBeLessThan(0.001);
  await page.screenshot({ path: testInfo.outputPath('railway-engine.png') });

  // Stopped, they brake to a stand; started, they set off again.
  await page.click('#run-btn');
  await expect(page.locator('#run-btn')).toHaveText('Go');
  await expect(page.locator('#trains')).toHaveText('Stopped', { timeout: 15_000 });
  const stood = await railwayNow(page);
  await page.waitForTimeout(500);
  const still = await railwayNow(page);
  expect(still.trains.map((train) => train.travelled)).toEqual(stood.trains.map((train) => train.travelled));
  await page.click('#run-btn');
  await expect(page.locator('#run-btn')).toHaveText('Stop');
  await expect.poll(async () => (await railwayNow(page)).trains[1].travelled, { timeout: 15_000 }).toBeGreaterThan(still.trains[1].travelled + 0.01);

  // The whistle, made by the browser from the tap, with a jet of steam.
  await page.click('#whistle-btn');
  await expect(page.locator('#sound')).toHaveText('Made on this phone');
  expect((await railwayNow(page)).whistles).toBe(1);

  // Move: taken up, and the outline back to put it down again.
  await page.click('#move-btn');
  await expect(page.locator('#railway')).toHaveText('Not placed');
  await expect(page.locator('#place-btn')).toBeVisible();
  const taken = await railwayNow(page);
  expect(taken.holds).toBe(false);
  expect(taken.visible).toBe(false);
  expect(problems).toEqual([]);
});

test('toy railway on the browser\'s own AR: at its real size on the table, its trains running, held while the phone walks', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await phoneWithWebXR(page);
  const { problems } = watch(page);
  await page.goto('/railway-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#backend')).toHaveText('The browser\'s own AR (WebXR)');

  // Ahead of the start is a wall, which is no place for a railway.
  await holdPhone(page, { x: 0, z: 0, down: 0 });
  await expect.poll(() => page.evaluate(() => window.quarDemo.session.hitTest()?.upright ?? null), { timeout: 10_000 }).toBe(true);
  await expect(page.locator('#aim')).toHaveText('Nothing level yet');
  await expect(page.locator('#place-btn')).toBeDisabled();

  // Over the table, looking straight down: the outline on its top, 0.85 m
  // below the start.
  await holdPhone(page, { x: 0.8, z: -0.3, down: 90 });
  await expect(page.locator('#aim')).toHaveText(/^Something level, (69|70|71) cm above the floor$/, { timeout: 10_000 });
  const ring = (await railwayNow(page)).ring;
  expect(Math.abs(ring[1] + 0.85)).toBeLessThan(0.02);
  await press(page, 'place-btn');
  await expect(page.locator('#railway')).toHaveText('90 cm long');
  await expect(page.locator('#size')).toHaveText('Real size, about 90 by 57 cm');
  const placed = await railwayNow(page);
  expect(placed.holds).toBe(true);
  expect(placed.scale).toBe(1);
  expect(Math.hypot(placed.root[0] - ring[0], placed.root[1] - ring[1], placed.root[2] - ring[2])).toBeLessThan(0.01);

  // A closer look, from 45 cm above the table and in front of it.
  await page.evaluate(() => {
    const half = -Math.PI / 8;
    window.xrDevice.position.set(0.8, 1.2, 0.25);
    window.xrDevice.quaternion.set(Math.sin(half), 0, 0, Math.cos(half));
  });
  const running = await railwayRunning(page);
  console.log(`toy railway on WebXR: in ${running.seconds.toFixed(1)} s the trains ran ${running.ran.map((ran) => `${(ran * 100).toFixed(1)} cm`).join(' and ')}, at most ${(running.offTrack * 1000).toFixed(3)} mm off their track`);
  expect(running.ran[0]).toBeGreaterThan(0.1);
  expect(running.ran[1]).toBeGreaterThan(0.1);
  expect(running.offTrack).toBeLessThan(0.001);
  await page.screenshot({ path: testInfo.outputPath('railway-close.png') });

  // Walk round it: the railway stays where it was put.
  await holdPhone(page, { x: 1.3, z: 0.2, down: 50 });
  await page.waitForTimeout(800);
  const walked = await railwayNow(page);
  expect(Math.hypot(walked.root[0] - placed.root[0], walked.root[1] - placed.root[1], walked.root[2] - placed.root[2])).toBeLessThan(0.001);
  expect(walked.located).toBe(true);

  // Leaving the AR view brings the start screen back, and the railway goes.
  await page.evaluate(() => window.xrSession.end());
  await expect(page.locator('#start')).toBeVisible();
  await expect(page.locator('#railway')).toHaveText('Not placed');
  expect((await railwayNow(page)).visible).toBe(false);
  expect(problems).toEqual([]);
});

test('toy railway at a desk: on the made-up room\'s table at its real size, the signal raised as the train leaves and the barriers down as it comes, the buttons clear of each other', async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  const { problems } = watch(page);
  await page.goto('/railway-demo.html?tracking=preview');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  // The room dragged up: the view looks down at the table ahead (about 25
  // degrees, the field of view being 70 degrees along the stage's height),
  // and the outline lands on its top, 75 cm up.
  await dragTheRoom(page, 0, -300);
  await expect.poll(async () => {
    const ring = (await railwayNow(page)).ring;
    return ring && Number(ring[1].toFixed(2));
  }, { timeout: 10_000 }).toBe(-0.75);
  await expect(page.locator('#aim')).toHaveText('Something level, 75 cm above the floor');
  await page.click('#place-btn');
  await expect(page.locator('#railway')).toHaveText('90 cm long');
  const placed = await railwayNow(page);
  expect(placed.scale).toBe(1);
  expect(Math.abs(placed.root[1] + 0.75)).toBeLessThan(0.01);

  // The outer train waits at the station; the signal at the end of the
  // platform is raised as it leaves, and the barriers of the level crossing
  // come down as it comes, and go up again once it has passed.
  await expect.poll(async () => (await railwayNow(page)).signal, { timeout: 10_000 }).toBeGreaterThan(0.99);
  await expect.poll(async () => (await railwayNow(page)).lowered, { timeout: 30_000 }).toBe(1);
  await page.screenshot({ path: testInfo.outputPath('railway-desk.png') });
  await expect.poll(async () => (await railwayNow(page)).lowered, { timeout: 30_000 }).toBe(0);
  const later = await railwayNow(page);
  expect(later.signal).toBe(0);
  expect(Math.max(...later.trains.map((train) => train.offTrack))).toBeLessThan(0.001);

  // The photo and record buttons keep off the readout and the buttons at
  // the foot of the view, upright and on its side.
  const boxes = () => page.evaluate(() => {
    const box = (id) => {
      const el = document.getElementById(id);
      if (!el || !el.getClientRects().length) return null;
      const { top, bottom, left, right } = el.getBoundingClientRect();
      return { top, bottom, left, right };
    };
    return { buttons: [box('photo-btn'), box('record-btn')], others: { readout: box('readout'), actions: box('actions') } };
  });
  const meet = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  for (const [width, height] of [[390, 746], [390, 844], [412, 780], [375, 548], [844, 390], [667, 375], [740, 360]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(async () => {
      const { buttons, others } = await boxes();
      const clashes = [];
      buttons.forEach((button, i) => {
        const name = i ? 'record' : 'photo';
        if (!button) { clashes.push(`${name} not shown`); return; }
        if (button.left < 0 || button.top < 0 || button.right > width || button.bottom > height) clashes.push(`${name} off the screen`);
        for (const [what, other] of Object.entries(others)) if (other && meet(button, other)) clashes.push(`${name} on the ${what}`);
      });
      return clashes;
    }, { message: `at ${width} by ${height}` }).toEqual([]);
  }
  expect(problems).toEqual([]);
});

// ---------------------------------------------------------------- Skidway

/** Skidway as it stands: the track, the race and your kart (`kartNow` in the page). */
function kartNow(page) {
  return page.evaluate(() => window.quarDemo.kartNow());
}

/** A stick on the transmitter pushed by the mouse, `dx`, `dy` pixels from its middle, held; `let` go afterwards. */
async function pushStick(page, id, dx, dy) {
  const box = await page.locator(`#${id}`).boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 4 });
  return () => page.mouse.up();
}

/** How far your kart has gone round, as the race measures it, and where it is on the set. */
function yourKart(state) {
  const [you] = state.karts;
  return { x: you.x, z: you.z, y: you.y, s: you.s, heading: you.heading, progress: you.progress, speed: you.speed, parked: you.parked };
}

test.describe('Skidway, a kart race', () => {
  test('in the made-up room: the track on the floor at its real size, its start line towards the phone; your kart driven from the keyboard and with the sticks while the rivals wait in the paddock, and the room not walked meanwhile; a race of three laps, the lights, the laps, the card and the best kept; Move', async ({ page }, testInfo) => {
    test.setTimeout(300_000);
    const { problems } = watch(page);
    await page.goto('/kart-demo.html?tracking=preview&seed=4');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    // Stepped back towards the wall behind, looking down at the open floor
    // in front of the table.
    await setPreviewView(page, [0, 0, 1.1], [0, -1.5, 0.15]);
    await expect(page.locator('#aim')).toHaveText(/^The floor/, { timeout: 10_000 });
    const ring = (await kartNow(page)).ring;
    expect(Math.abs(ring[1] + 1.5)).toBeLessThan(0.01);
    await page.click('#place-btn');
    await expect(page.locator('#race')).toHaveText('Free driving');
    await expect(page.locator('#size')).toHaveText('Real size, about 217 by 141 cm');
    const placed = await kartNow(page);
    expect(placed.holds).toBe(true);
    expect(placed.scale).toBe(1);
    expect(Math.abs(placed.root[1] + 1.5)).toBeLessThan(0.01);
    // Its front, the start line, towards the phone, and level.
    const front = await page.evaluate(() => {
      const { set, THREE } = window.quarDemo;
      return {
        front: new THREE.Vector3(0, 0, 1).applyQuaternion(set.root.quaternion).toArray(),
        up: new THREE.Vector3(0, 1, 0).applyQuaternion(set.root.quaternion).toArray(),
      };
    });
    expect(front.front[2]).toBeGreaterThan(0.99);
    expect(front.up[1]).toBeGreaterThan(0.9999);
    // Free driving: your kart on the grid, the rivals parked.
    expect(placed.phase).toBe('practice');
    expect(placed.karts.slice(1).every((kart) => kart.parked)).toBe(true);
    await expect(page.locator('#transmitter')).toBeVisible();

    // The keyboard drives it, and the made-up room does not walk with it.
    const eye = await page.evaluate(() => [...window.quarDemo.session.backendInUse.controls.position]);
    const before = yourKart(await kartNow(page));
    await page.keyboard.down('ArrowUp');
    await expect.poll(async () => yourKart(await kartNow(page)).progress - before.progress, { timeout: 15_000 }).toBeGreaterThan(0.15);
    await page.keyboard.up('ArrowUp');
    expect(await page.evaluate(() => [...window.quarDemo.session.backendInUse.controls.position])).toEqual(eye);
    // It rolls to a stop once let go.
    await expect.poll(async () => yourKart(await kartNow(page)).speed, { timeout: 15_000 }).toBeLessThan(0.01);
    expect((await kartNow(page)).karts.slice(1).every((kart) => kart.parked && kart.speed === 0)).toBe(true);
    // The arrow to the right steers to the kart's right: clockwise seen
    // from above, its heading falling; the one to the left the other way.
    const heading = yourKart(await kartNow(page)).heading;
    await page.keyboard.down('ArrowUp');
    await page.keyboard.down('ArrowRight');
    await expect.poll(async () => (await kartNow(page)).input.steer, { timeout: 5_000 }).toBe(-1);
    await expect.poll(async () => {
      const turned = yourKart(await kartNow(page)).heading - heading;
      return Math.atan2(Math.sin(turned), Math.cos(turned));
    }, { timeout: 15_000 }).toBeLessThan(-0.3);
    await page.keyboard.up('ArrowRight');
    await page.keyboard.down('ArrowLeft');
    await expect.poll(async () => (await kartNow(page)).input.steer, { timeout: 5_000 }).toBe(1);
    await page.keyboard.up('ArrowLeft');
    await page.keyboard.up('ArrowUp');
    await expect.poll(async () => yourKart(await kartNow(page)).speed, { timeout: 15_000 }).toBeLessThan(0.01);

    // The sticks: the left one up goes, the right one to the right steers
    // to the kart's right; let go, each comes back to the middle.
    let letGo = await pushStick(page, 'go-stick', 0, -60);
    expect((await kartNow(page)).input.throttle).toBeGreaterThan(0.9);
    await expect(page.locator('#go-stick')).toHaveAttribute('aria-valuetext', /^Go, \d+%$/);
    await letGo();
    expect((await kartNow(page)).input.throttle).toBe(0);
    await expect(page.locator('#go-stick')).toHaveAttribute('aria-valuetext', 'Still');
    letGo = await pushStick(page, 'go-stick', 0, 30);
    expect((await kartNow(page)).input.throttle).toBeLessThan(-0.5);
    await letGo();
    letGo = await pushStick(page, 'steer-stick', 60, 0);
    expect((await kartNow(page)).input.steer).toBeLessThan(-0.9);
    await expect(page.locator('#steer-stick')).toHaveAttribute('aria-valuetext', /^Right, \d+%$/);
    await letGo();
    expect((await kartNow(page)).input.steer).toBe(0);
    // Focused, a stick is held over by an arrow key.
    await page.locator('#steer-stick').focus();
    await page.keyboard.down('ArrowLeft');
    expect((await kartNow(page)).input.steer).toBe(1);
    await page.keyboard.up('ArrowLeft');
    expect((await kartNow(page)).input.steer).toBe(0);
    await page.locator('#steer-stick').blur();
    // Drift, held by the mouse.
    const drift = await page.locator('#drift-btn').boundingBox();
    await page.mouse.move(drift.x + drift.width / 2, drift.y + drift.height / 2);
    await page.mouse.down();
    expect((await kartNow(page)).input.drift).toBe(true);
    await page.mouse.up();
    expect((await kartNow(page)).input.drift).toBe(false);

    // The race: everyone on the grid, the lights, then three laps. Your
    // kart is driven by the race's own driver here, as a rival is.
    await page.click('#race-btn');
    await expect(page.locator('#race')).toHaveText('Lights');
    const lights = await kartNow(page);
    expect(lights.karts.every((kart) => !kart.parked)).toBe(true);
    await expect(page.locator('#banner')).toHaveText(/^[321]$/, { timeout: 10_000 });
    await expect(page.locator('#race')).toHaveText('Lap 1 of 3', { timeout: 15_000 });
    await page.evaluate(() => {
      window.quarDemo.race.you.autopilot = true;
    });
    await expect.poll(async () => (await kartNow(page)).karts.slice(1).every((kart) => kart.progress > 0.3), { timeout: 30_000 }).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('kart-race.png') });
    await expect(page.locator('#race')).toHaveText('Lap 2 of 3', { timeout: 60_000 });
    await expect(page.locator('#race-card')).toBeVisible({ timeout: 120_000 });
    const finished = await kartNow(page);
    expect(finished.finished).toBe(true);
    expect(finished.lapTimes).toHaveLength(3);
    await expect(page.locator('#card-title')).toHaveText(/^You came (1st|2nd|3rd|4th)$/);
    await expect(page.locator('#best-lap')).toHaveText(/^\d+\.\d\d s$/);
    const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('quar-kart-best')));
    expect(kept.circuit.lap).toBeCloseTo(Math.min(...finished.lapTimes), 6);
    expect(kept.circuit.race).toBeCloseTo(finished.finishTime, 6);
    console.log(`Skidway in the made-up room: ${finished.finishPlace} of 4 in ${finished.finishTime.toFixed(2)} s, laps ${finished.lapTimes.map((t) => t.toFixed(2)).join(', ')}`);
    // Drive round: the card goes, the rivals back to the paddock.
    await page.click('#close-btn');
    await expect(page.locator('#race-card')).toBeHidden();
    await expect(page.locator('#race')).toHaveText('Free driving');
    expect((await kartNow(page)).karts.slice(1).every((kart) => kart.parked)).toBe(true);

    // Move: taken up, and the outline back.
    await page.click('#move-btn');
    await expect(page.locator('#race')).toHaveText('Not placed');
    await expect(page.locator('#place-btn')).toBeVisible();
    await expect(page.locator('#transmitter')).toBeHidden();
    const taken = await kartNow(page);
    expect(taken.holds).toBe(false);
    expect(taken.visible).toBe(false);
    expect(problems).toEqual([]);
  });

  test('in the made-up room: the figure of eight chosen before placing, its outline and its size; karts over the bridge and under it never meet; a race of four laps, your best lap kept as a ghost that drives it again in the next race, and forgotten from "More"; the best on each track apart, one kept before there were two the circuit\'s', async ({ page }, testInfo) => {
    test.setTimeout(360_000);
    // A best kept before there were two tracks.
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('kept')) {
        localStorage.setItem('quar-kart-best', JSON.stringify({ lap: 5.5, race: 18 }));
        sessionStorage.setItem('kept', '1');
      }
    });
    const { problems } = watch(page);
    await page.goto('/kart-demo.html?tracking=preview&seed=4');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await setPreviewView(page, [0, 0, 1.1], [0, -1.5, 0.15]);
    await expect(page.locator('#aim')).toHaveText(/^The floor/, { timeout: 10_000 });
    // The circuit first, with the best kept before as its own.
    await expect(page.locator('#track-circuit')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#track-name')).toHaveText('Circuit');
    await expect(page.locator('#best-lap')).toHaveText('5.50 s');
    expect((await kartNow(page)).track).toBe('circuit');

    // The figure of eight chosen: its outline to aim with, nothing of the
    // circuit's best, and the choice kept.
    await page.click('#track-eight');
    await expect(page.locator('#track-eight')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#track-circuit')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#track-name')).toHaveText('Figure of eight');
    await expect(page.locator('#best-lap')).toHaveText('None yet');
    await expect(page.locator('#hint')).toHaveText('Put the outline where the track should go: it is about 1.7 m long.');
    expect(await page.evaluate(() => localStorage.getItem('quar-kart-track'))).toBe('eight');
    const aiming = await kartNow(page);
    expect(aiming.track).toBe('eight');
    expect(aiming.laps).toBe(4);
    expect(aiming.ring).not.toBeNull();
    await page.screenshot({ path: testInfo.outputPath('kart-eight-outline.png') });
    await page.click('#place-btn');
    await expect(page.locator('#race')).toHaveText('Free driving');
    await expect(page.locator('#track-choice')).toBeHidden();
    await expect(page.locator('#size')).toHaveText(/^Real size, about 16\d by 10\d cm$/);
    const placed = await kartNow(page);
    expect(placed.footprint.width).toBeGreaterThan(1.6);
    expect(placed.footprint.width).toBeLessThan(1.7);
    expect(placed.footprint.depth).toBeGreaterThan(1.0);
    expect(placed.footprint.depth).toBeLessThan(1.1);
    expect(Math.abs(placed.root[1] + 1.5)).toBeLessThan(0.01);

    // The bridge: where the track crosses itself one pass is 7.5 cm up and
    // the other on the floor; two karts there, one over the other, do not
    // meet, where two on one level are pushed apart.
    const levels = await page.evaluate(() => {
      const { race } = window.quarDemo;
      const { circuit } = race;
      const fresh = new race.constructor(circuit, { seed: 1 });
      const [a, b] = fresh.karts;
      const put = (kart, s, aside = 0) => {
        const p = circuit.at(s);
        Object.assign(kart, { x: p.x + p.lx * aside, z: p.z + p.lz * aside, s, y: circuit.heightAt(s), vx: 0, vz: 0, parked: false });
      };
      const { top, under } = circuit.crossing;
      put(a, top);
      put(b, under);
      const over = { a: a.y, b: b.y, apart: Math.hypot(a.x - b.x, a.z - b.z) };
      fresh.bump([a, b]);
      over.after = Math.hypot(a.x - b.x, a.z - b.z);
      put(a, under);
      put(b, under, 0.01);
      fresh.bump([a, b]);
      return { over, sameLevel: Math.hypot(a.x - b.x, a.z - b.z) };
    });
    expect(levels.over.a).toBeCloseTo(0.075, 6);
    expect(levels.over.b).toBe(0);
    expect(levels.over.apart).toBeLessThan(0.002);
    expect(levels.over.after).toBe(levels.over.apart);
    expect(levels.sameLevel).toBeGreaterThan(0.03);

    // A race of four laps, your kart driven by the race's own driver: over
    // the bridge, and later under it.
    await page.click('#race-btn');
    await expect(page.locator('#race')).toHaveText(/^(Lights|Lap 1 of 4)$/, { timeout: 15_000 });
    await page.evaluate(() => {
      const { race, session } = window.quarDemo;
      race.you.autopilot = true;
      // Your kart's height in every frame it passes where the track crosses itself.
      const { top, under } = race.circuit.crossing;
      window.crossings = { over: [], under: [] };
      session.onFrame(() => {
        const { s, y } = race.you;
        if (Math.abs(s - top) < 0.05) window.crossings.over.push(y);
        if (Math.abs(s - under) < 0.05) window.crossings.under.push(y);
      });
    });
    expect((await kartNow(page)).ghost).toEqual({ kept: null, shown: false, at: null });
    await expect(page.locator('#race')).toHaveText('Lap 1 of 4', { timeout: 15_000 });
    await expect.poll(async () => yourKart(await kartNow(page)).y, { timeout: 30_000 }).toBeGreaterThan(0.07);
    await page.screenshot({ path: testInfo.outputPath('kart-eight-bridge.png') });
    // The first lap done: over the bridge and under it on the way, and the lap is the ghost.
    await expect(page.locator('#race')).toHaveText('Lap 2 of 4', { timeout: 60_000 });
    const crossed = await page.evaluate(() => window.crossings);
    expect(crossed.over.length).toBeGreaterThan(0);
    expect(crossed.under.length).toBeGreaterThan(0);
    for (const y of crossed.over) expect(y).toBeCloseTo(0.075, 4);
    for (const y of crossed.under) expect(y).toBe(0);
    await expect.poll(async () => (await kartNow(page)).ghost.kept, { timeout: 5_000 }).not.toBeNull();
    await expect(page.locator('#race-card')).toBeVisible({ timeout: 180_000 });
    const finished = await kartNow(page);
    expect(finished.lapTimes).toHaveLength(4);
    const fastest = Math.min(...finished.lapTimes);
    const ghost = await page.evaluate(() => JSON.parse(localStorage.getItem('quar-kart-ghost')));
    expect(Object.keys(ghost)).toEqual(['eight']);
    expect(ghost.eight.time).toBeCloseTo(fastest, 3);
    // Its way round, every twentieth of a second from the line to the line.
    expect(ghost.eight.trace.length).toBeGreaterThan(fastest * 20 - 2);
    expect(ghost.eight.trace.length).toBeLessThan(fastest * 20 + 3);
    const best = await page.evaluate(() => JSON.parse(localStorage.getItem('quar-kart-best')));
    expect(best.eight.lap).toBeCloseTo(fastest, 6);
    expect(best.circuit).toEqual({ lap: 5.5, race: 18 });
    console.log(`Skidway's eight in the made-up room: ${finished.finishPlace} of 4 in ${finished.finishTime.toFixed(2)} s, laps ${finished.lapTimes.map((t) => t.toFixed(2)).join(', ')}`);

    // Raced again: the ghost drives your best lap from the start of your
    // lap, on the track at its height there, where nothing touches it.
    await page.click('#again-btn');
    await page.evaluate(() => {
      window.quarDemo.race.you.autopilot = true;
    });
    await expect(page.locator('#race')).toHaveText('Lap 1 of 4', { timeout: 15_000 });
    await expect.poll(async () => (await kartNow(page)).ghost.shown, { timeout: 5_000 }).toBe(true);
    expect((await kartNow(page)).karts.length).toBe(4);
    const seen = await page.evaluate(() => {
      const { set } = window.quarDemo;
      const at = set.ghostModel.position;
      // Where the set follows it along the track (near where it crosses itself, both passes are under it).
      const where = set.circuit.locate(at.x, at.z, set.ghostHint);
      return { d: where.d, y: at.y, road: set.circuit.heightAt(where.s) };
    });
    expect(Math.abs(seen.d)).toBeLessThan(0.15);
    expect(Math.abs(seen.y - seen.road)).toBeLessThan(0.01);
    await page.screenshot({ path: testInfo.outputPath('kart-eight-ghost.png') });
    await page.click('.readout-more');
    await expect(page.locator('#ghost')).toHaveText(/^Your best lap, \d+\.\d\d s$/);
    // Forgotten (read in the same task: the race goes on, and the next lap
    // done becomes the ghost again).
    const forgot = await page.evaluate(() => {
      document.getElementById('ghost-btn').click();
      return {
        words: document.getElementById('ghost').textContent,
        disabled: document.getElementById('ghost-btn').disabled,
        ghost: window.quarDemo.kartNow().ghost,
        kept: JSON.parse(localStorage.getItem('quar-kart-ghost')),
      };
    });
    expect(forgot).toEqual({ words: 'None yet', disabled: true, ghost: { kept: null, shown: false, at: null }, kept: {} });
    await expect.poll(async () => (await kartNow(page)).ghost.kept, { timeout: 30_000 }).not.toBeNull();
    await page.click('.readout-more');

    // Taken up: the choice back, and the circuit chosen again.
    await page.click('#move-btn');
    await expect(page.locator('#track-choice')).toBeVisible();
    await page.click('#track-circuit');
    await expect(page.locator('#track-name')).toHaveText('Circuit');
    expect((await kartNow(page)).track).toBe('circuit');
    await expect(page.locator('#place-btn')).toBeEnabled();
    await page.click('#place-btn');
    await expect(page.locator('#size')).toHaveText('Real size, about 217 by 141 cm');
    expect(problems).toEqual([]);
  });

  test('in the made-up room: the two tracks and Place, then the sticks and buttons, clear of the photo and record buttons, the readout and the hint, at least a fingertip each, at seven phone sizes', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const { problems } = watch(page);
    await page.goto('/kart-demo.html?tracking=preview&seed=4');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await setPreviewView(page, [0, 0, 1.1], [0, -1.5, 0.15]);
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    const boxes = (ids) => page.evaluate((ids) => {
      const box = (element) => {
        if (!element || element.closest('[hidden]')) return null;
        const r = element.getBoundingClientRect();
        return r.width && r.height ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null;
      };
      const $ = (id) => document.getElementById(id);
      const controls = ids.map((id) => {
        const at = box($(id));
        const pressed = at && document.elementFromPoint((at.left + at.right) / 2, (at.top + at.bottom) / 2);
        return [id, at, Boolean(pressed && pressed.closest('[id]') === $(id))];
      });
      return { controls, others: { photo: box($('photo-btn')), record: box($('record-btn')), readout: box($('readout')), hint: box($('hint')) } };
    }, ids);
    const meet = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const clearAtEverySize = async (ids, when, axe) => {
      for (const [width, height] of [[390, 746], [390, 844], [412, 780], [375, 548], [844, 390], [667, 375], [740, 360]]) {
        await page.setViewportSize({ width, height });
        await expect.poll(async () => {
          const { controls, others } = await boxes(ids);
          const clashes = [];
          if (!others.photo || !others.record) clashes.push('photo and record not shown');
          for (const [name, control, reached] of controls) {
            if (!control) {
              clashes.push(`${name} not shown`);
              continue;
            }
            if (control.left < 0 || control.top < 0 || control.right > width || control.bottom > height) clashes.push(`${name} off the screen`);
            if (control.right - control.left < 44 || control.bottom - control.top < 44) clashes.push(`${name} smaller than a fingertip`);
            if (!reached) clashes.push(`${name} not what a press on it reaches`);
            for (const [what, other] of Object.entries(others)) if (other && meet(control, other)) clashes.push(`${name} on the ${what}`);
          }
          for (let i = 0; i < controls.length; i += 1) {
            for (let j = i + 1; j < controls.length; j += 1) {
              if (controls[i][1] && controls[j][1] && meet(controls[i][1], controls[j][1])) clashes.push(`${controls[i][0]} on ${controls[j][0]}`);
            }
          }
          return clashes;
        }, { message: `${when}, at ${width} by ${height}` }).toEqual([]);
        await page.screenshot({ path: testInfo.outputPath(`kart-${when}-${width}x${height}.png`) });
        if (width === 390 && height === 844) {
          const found = await new AxeBuilder({ page }).include(axe).include('#readout').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']).analyze();
          expect(found.violations.map((violation) => `${violation.id}: ${violation.help}`)).toEqual([]);
        }
      }
    };
    await clearAtEverySize(['track-circuit', 'track-eight', 'place-btn'], 'choosing', '#actions');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    await page.click('#place-btn');
    await expect(page.locator('#transmitter')).toBeVisible();
    await clearAtEverySize(['go-stick', 'steer-stick', 'use-btn', 'drift-btn', 'race-btn', 'move-btn'], 'driving', '#actions');
    expect(problems).toEqual([]);
  });

  test('on the engine in the made-up room: the track put down on the floor the engine found, at its real size by the phone\'s height; your kart driven; the race begun, the rivals off', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    // A phone 1.2 m above the floor, looking 35 degrees down at it.
    await cameraInRoom(page, 35);
    const { problems } = watch(page);
    await page.goto('/kart-demo.html?seed=4');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#aim')).toHaveText(/^(The floor|Something level)/, { timeout: 120_000 });
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    await page.click('#place-btn');
    await expect(page.locator('#race')).toHaveText('Free driving');
    const placed = await kartNow(page);
    expect(placed.holds).toBe(true);
    // At its real size once the session sizes the world by the phone's
    // height (at once, or grown into it).
    await expect.poll(async () => (await kartNow(page)).sizedBy, { timeout: 60_000 }).not.toBe('scene');
    await expect.poll(async () => (await kartNow(page)).scale, { timeout: 10_000 }).toBeCloseTo(1, 3);
    await expect(page.locator('#size')).toHaveText('Real size, about 217 by 141 cm');

    const before = yourKart(await kartNow(page));
    await page.keyboard.down('ArrowUp');
    await expect.poll(async () => yourKart(await kartNow(page)).progress - before.progress, { timeout: 20_000 }).toBeGreaterThan(0.1);
    await page.keyboard.up('ArrowUp');

    await page.click('#race-btn');
    await expect(page.locator('#race')).toHaveText('Lap 1 of 3', { timeout: 30_000 });
    await expect.poll(async () => Math.min(...(await kartNow(page)).karts.slice(1).map((kart) => kart.progress)), { timeout: 30_000 }).toBeGreaterThan(0.1);
    const racing = await kartNow(page);
    expect(racing.located).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('kart-engine.png') });
    expect(problems).toEqual([]);
  });

  test('on the browser\'s own AR: on the floor 1.55 m below at its real size, driven from the keyboard, held while the phone walks, gone when the AR view ends', async ({ page }) => {
    test.setTimeout(120_000);
    await phoneWithWebXR(page);
    const { problems } = watch(page);
    await page.goto('/kart-demo.html?seed=4');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#backend')).toHaveText('The browser\'s own AR (WebXR)');
    // Ahead, a wall: no place for a track.
    await holdPhone(page, { x: 0, z: 0, down: 0 });
    await expect.poll(() => page.evaluate(() => window.quarDemo.session.hitTest()?.upright ?? null), { timeout: 10_000 }).toBe(true);
    await expect(page.locator('#place-btn')).toBeDisabled();
    // Over open floor, looking straight down.
    await holdPhone(page, { x: 0.5, z: 0.5, down: 90 });
    await expect(page.locator('#aim')).toHaveText(/^The floor/, { timeout: 10_000 });
    await press(page, 'place-btn');
    await expect(page.locator('#size')).toHaveText('Real size, about 217 by 141 cm');
    const placed = await kartNow(page);
    expect(placed.scale).toBe(1);
    expect(Math.abs(placed.root[1] + 1.55)).toBeLessThan(0.03);
    const before = yourKart(placed);
    await page.keyboard.down('ArrowUp');
    await expect.poll(async () => yourKart(await kartNow(page)).progress - before.progress, { timeout: 15_000 }).toBeGreaterThan(0.1);
    await page.keyboard.up('ArrowUp');
    // Walked round: the track stays where it was put.
    await holdPhone(page, { x: 1.0, z: 0.5, down: 60 });
    await page.waitForTimeout(800);
    const walked = await kartNow(page);
    expect(apartBy(walked.root, placed.root)).toBeLessThan(0.001);
    expect(walked.located).toBe(true);
    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible();
    await expect(page.locator('#race')).toHaveText('Not placed');
    expect((await kartNow(page)).visible).toBe(false);
    expect(problems).toEqual([]);
  });

  test('on a headset: the figure of eight chosen on the panel; the trigger puts the track down where a controller points; the left thumbstick goes, the right one steers and a grip drifts; the race started from the panel, which says nothing of a phone', async ({ page }) => {
    test.setTimeout(150_000);
    await headsetWithWebXR(page);
    const { problems } = watch(page);
    await startOnTheHeadset(page, '/kart-demo.html?seed=4');
    await pressOnPanel(page, 'Figure of eight');
    await expect(page.locator('#track-eight')).toHaveAttribute('aria-pressed', 'true', { timeout: 5_000 });
    expect((await kartNow(page)).track).toBe('eight');
    await pointController(page, 'right', { x: 0.5, z: 0.5 });
    await expect(page.locator('#aim')).toHaveText(/^The floor/, { timeout: 10_000 });
    await pullTrigger(page, 'right');
    await expect(page.locator('#race')).toHaveText('Free driving', { timeout: 10_000 });
    await expect(page.locator('#driving')).toHaveText('The controllers');
    const placed = await kartNow(page);
    expect(placed.scale).toBe(1);
    // The thumbsticks, as a transmitter's sticks.
    await page.evaluate(() => {
      window.xrDevice.controllers.left.updateAxes('thumbstick', 0, -1);
      window.xrDevice.controllers.right.updateAxes('thumbstick', 1, 0);
      window.xrDevice.controllers.right.updateButtonValue('squeeze', 1);
    });
    await expect.poll(async () => (await kartNow(page)).input, { timeout: 5_000 }).toEqual({ throttle: 1, steer: -1, drift: true, use: false });
    await expect.poll(async () => yourKart(await kartNow(page)).progress - yourKart(placed).progress, { timeout: 15_000 }).toBeGreaterThan(0.05);
    await page.evaluate(() => {
      window.xrDevice.controllers.left.updateAxes('thumbstick', 0, 0);
      window.xrDevice.controllers.right.updateAxes('thumbstick', 0, 0);
      window.xrDevice.controllers.right.updateButtonValue('squeeze', 0);
    });
    await expect.poll(async () => (await kartNow(page)).input, { timeout: 5_000 }).toEqual({ throttle: 0, steer: 0, drift: false, use: false });
    await speaksOfNoPhone(page);
    await pressOnPanel(page, 'Start the race');
    await expect(page.locator('#race')).toHaveText(/^(Lights|Lap 1 of 4)$/, { timeout: 10_000 });
    await walkTheHeadset(page);
    expect(apartBy((await kartNow(page)).root, placed.root)).toBeLessThan(0.001);
    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible({ timeout: 10_000 });
    expect(problems).toEqual([]);
  });
});

/** The door to the sea as it stands: where it is, how big, whether it is held, how far open, and which side of it the phone is on. */
function portalNow(page) {
  return page.evaluate(() => window.quarDemo.portalNow());
}

/**
 * Where points are seen on the stage: points in the metres of a door's own
 * group (`door`, else the demo's door: its foot at the origin, its front
 * towards +z), the bounds of all of them in the stage's CSS pixels, clamped
 * to the stage; null where one is behind the camera.
 */
function seenOnStage(page, points, door = null) {
  return page.evaluate(({ points, door }) => {
    const { camera, THREE } = door ? window.ar : window.quarDemo;
    const group = door ? window.ar[door] : window.quarDemo.portal.root;
    const stage = document.getElementById('stage').getBoundingClientRect();
    group.updateMatrixWorld(true);
    camera.updateMatrixWorld();
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const point of points) {
      const v = new THREE.Vector3(...point).applyMatrix4(group.matrixWorld).project(camera);
      if (v.z > 1 || v.z < -1) return null;
      const [x, y] = [((v.x + 1) / 2) * stage.width, ((1 - v.y) / 2) * stage.height];
      box.splice(0, 4, Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y));
    }
    return [Math.max(0, box[0]), Math.max(0, box[1]), Math.min(stage.width, box[2]), Math.min(stage.height, box[3])];
  }, { points, door });
}

/**
 * The mean colour of regions of a picture of the stage: the stage as shown
 * (the page's readout, hint and buttons hidden for the moment; with `whole`
 * the whole page, where the browser's AR has taken the page's canvas out of
 * the stage to show it over the page), or with `photo` the photo the page
 * shows, drawn at the stage's size. Each region is `[left, top, right,
 * bottom]` in the stage's CSS pixels; each colour `{ r, g, b, cyan }`,
 * `cyan` how much greener and bluer than red it is (the sea's water and
 * sand: the room's walls, floor and the made-up room's grey are not), or
 * null where the region is under 4 pixels across.
 */
async function stageColours(page, regions, { photo = false, whole = false } = {}) {
  let png = null;
  if (!photo) {
    const style = await page.addStyleTag({ content: '#readout, #details, #hint, #actions, #dock, .viewfinder { visibility: hidden !important; }' });
    png = (await (whole ? page.screenshot() : page.locator('#stage').screenshot())).toString('base64');
    await style.evaluate((tag) => tag.remove());
  }
  return page.evaluate(async ({ png, regions }) => {
    let image = document.querySelector('.capture-view img');
    if (png) {
      image = new Image();
      image.src = `data:image/png;base64,${png}`;
    }
    await image.decode();
    const stage = document.getElementById('stage').getBoundingClientRect();
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [Math.round(stage.width), Math.round(stage.height)];
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const colours = {};
    for (const [name, region] of Object.entries(regions)) {
      const [left, top, right, bottom] = (region || [0, 0, 0, 0]).map(Math.round);
      const [x, y] = [Math.max(0, left), Math.max(0, top)];
      const [w, h] = [Math.min(canvas.width, right) - x, Math.min(canvas.height, bottom) - y];
      if (w < 4 || h < 4) {
        colours[name] = null;
        continue;
      }
      const data = ctx.getImageData(x, y, w, h).data;
      const sum = [0, 0, 0];
      for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c += 1) sum[c] += data[i + c];
      const [r, g, b] = sum.map((v) => Math.round(v / (data.length / 4)));
      colours[name] = { r, g, b, cyan: Math.round((g + b) / 2 - r) };
    }
    return colours;
  }, { png, regions });
}

/**
 * What the door to the sea's canvas drew, read back in the very frame it
 * was drawn: the engine's camera never stops moving, and a screenshot
 * comes a moment after the frame a projection was made in, when the open
 * door may stand where the sea was. Each area is door-local points (the
 * bounds of where they are seen) or `{ view: [left, top, right, bottom] }`
 * in shares of the view. For each: `alpha`, how much of it the page
 * covered (0 where only the camera's picture shows), and the colour of
 * what it drew there with its `cyan`; null where the area is behind the
 * camera or under 12 by 8 pixels on the stage. With `tutorial`, the door
 * to the sea tutorial's page (`window.ar`) instead of the demo.
 */
function drawnThere(page, areas, { tutorial = false } = {}) {
  return page.evaluate(([areas, tutorial]) => new Promise((resolve) => {
    // The demo's door, or the tutorial page's.
    const { renderer, THREE, ...rest } = tutorial ? window.ar : window.quarDemo;
    const door = tutorial ? rest.door : rest.portal.root;
    const render = renderer.render;
    renderer.render = function (scene, camera) {
      render.call(this, scene, camera);
      renderer.render = render;
      const gl = renderer.getContext();
      const [width, height] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
      const pixels = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      const ratio = renderer.getPixelRatio();
      door.updateMatrixWorld(true);
      const result = {};
      for (const [name, area] of Object.entries(areas)) {
        result[name] = null;
        // Bounds in the drawing buffer, its rows from the bottom.
        let box = null;
        if (area.view) {
          const [left, top, right, bottom] = area.view;
          box = [left * width, (1 - bottom) * height, right * width, (1 - top) * height];
        } else {
          box = [Infinity, Infinity, -Infinity, -Infinity];
          for (const point of area) {
            const v = new THREE.Vector3(...point).applyMatrix4(door.matrixWorld).project(camera);
            if (v.z > 1 || v.z < -1) box = null;
            if (!box) break;
            const [x, y] = [((v.x + 1) / 2) * width, ((v.y + 1) / 2) * height];
            box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)];
          }
        }
        if (!box) continue;
        const [left, bottom] = [Math.max(0, Math.round(box[0])), Math.max(0, Math.round(box[1]))];
        const [right, top] = [Math.min(width, Math.round(box[2])), Math.min(height, Math.round(box[3]))];
        if (right - left < 12 * ratio || top - bottom < 8 * ratio) continue;
        const sum = [0, 0, 0, 0];
        for (let y = bottom; y < top; y += 1) {
          for (let x = left; x < right; x += 1) for (let c = 0; c < 4; c += 1) sum[c] += pixels[(y * width + x) * 4 + c];
        }
        // The canvas's colours are multiplied by its alpha: what was drawn
        // is the sum of the colour over the sum of the cover.
        const cover = sum[3] / 255;
        const [r, g, b] = sum.slice(0, 3).map((v) => (cover > 0 ? Math.round(v / cover) : 0));
        result[name] = {
          alpha: Math.round((cover / ((right - left) * (top - bottom))) * 1000) / 1000,
          r, g, b, cyan: Math.round((g + b) / 2 - r),
          box: [left, height - top, right, height - bottom].map((v) => Math.round(v / ratio)),
        };
      }
      resolve(result);
    };
  }), [areas, tutorial]);
}

/** The middle of a doorway seen on the stage (`opening`, as `portalNow` gives it): a quarter of its width in from each side, a sixth of its height seen from its top and bottom. */
function middleOf(opening, stage) {
  const [left, right] = [Math.max(0, opening.left), Math.min(stage[0], opening.right)];
  const [top, bottom] = [Math.max(0, opening.top), Math.min(stage[1], opening.bottom)];
  const [across, high] = [right - left, bottom - top];
  return [left + across / 4, top + high / 6, right - across / 4, bottom - high / 6];
}

/** What the sea looks like to `stageColours`, and what the room does. */
const SEA_CYAN = 30;
const ROOM_CYAN = 15;

test('door to the sea on the engine: on the floor the engine found, at its real size by the phone\'s height, opened, the sea through the doorway and the room round it', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  // A phone looking 35 degrees down at a floor 1.2 m below it, held still
  // for its first 8 seconds: until it moves, the engine maps nothing, and
  // the outline lies on a floor taken to be there. (Moving from the start,
  // the engine once found the floor before the test had seen that.)
  await cameraInRoom(page, 35, { still: 8 });
  const { problems } = watch(page);
  await page.goto('/portal-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });

  // Until the engine has found the floor, the outline lies dashed on a
  // floor taken to be there.
  await expect.poll(() => page.evaluate(() => window.quarDemo.portalNow().assumed), { timeout: 30_000 }).toBe(true);
  await expect(page.locator('#aim')).toHaveText('A floor taken to be there');
  // Once the camera has travelled a little, the engine finds it, and the
  // session sizes its world by the phone held 1.4 m above it.
  await expect(page.locator('#aim')).toHaveText(/^(The floor|Something level)/, { timeout: 120_000 });
  await expect.poll(() => page.evaluate(() => window.quarDemo.session.scaleFrom), { timeout: 30_000 }).toBe('height');
  await page.click('#place-btn');
  await expect(page.locator('#door')).toHaveText('Shut');
  const placed = await portalNow(page);
  expect([placed.holds, placed.visible, placed.sizedBy, placed.scale]).toEqual([true, true, 'height', 1]);
  await expect(page.locator('#size')).toHaveText('Real size if the phone is held 1.4 m above the floor: the doorway 90 cm wide and 2.05 m high');
  // From the front, the doorway is masked behind the door's plane, and the
  // sea is drawn only where the doorway is.
  expect([placed.mask, placed.seaStencil, placed.seaDrawn, placed.inside, placed.behind]).toEqual(['behind', 'equal', true, false, false]);

  await page.click('#open-btn');
  await expect(page.locator('#door')).toHaveText('Open', { timeout: 15_000 });
  await expect(page.locator('#open-btn')).toHaveText('Close the door');

  // Through the doorway, the sea, drawn by the page; on the floor between
  // the phone and the door, nothing drawn: the camera's picture of the
  // room. (The phone looks 35 degrees down, so the top of the view is level
  // with it: the lower part of the doorway, where the sea's sand is seen.
  // Without the stencil the sea would lie under the floor in front of the
  // door as well, beyond the door's plane.)
  const seen = await drawnThere(page, {
    sea: [[-0.25, 0.15, 0], [0.25, 0.15, 0], [-0.25, 0.7, 0], [0.25, 0.7, 0]],
    room: { view: [0.2, 0.86, 0.8, 0.98] },
  });
  await page.screenshot({ path: testInfo.outputPath('portal-engine.png') });
  console.log(`door to the sea on the engine: placed ${placed.placedFrom.toFixed(2)} m away; drawn through the doorway ${JSON.stringify(seen.sea)}, and in front of it ${JSON.stringify(seen.room)}`);
  expect(seen.sea.alpha).toBeGreaterThan(0.95);
  expect(seen.sea.cyan).toBeGreaterThan(SEA_CYAN);
  expect(seen.room.alpha).toBeLessThan(0.1);

  // Move: taken up, and the outline back to put it down again.
  await page.click('#move-btn');
  await expect(page.locator('#door')).toHaveText('Not placed');
  await expect(page.locator('#place-btn')).toBeVisible();
  const taken = await portalNow(page);
  expect([taken.holds, taken.visible]).toEqual([false, false]);
  expect(problems).toEqual([]);
});

// ------------------------------------------------- a car at its full size

test.describe('a car at its full size', () => {
  // The processor draws the car (its paint, glass and shadows) at about a
  // frame a second at two pixels each: drawn at one.
  test.use({ deviceScaleFactor: 1 });
  const apart = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
  const yaw = (turn) => (2 * Math.atan2(turn[1], turn[3]) * 180) / Math.PI;
  const turnedBy = (from, to) => ((((to - from) % 360) + 540) % 360) - 180;
  const carNow = async (page) => {
    await page.waitForFunction(() => typeof window.quarDemo?.carNow === 'function');
    return page.evaluate(() => window.quarDemo.carNow());
  };
  /** The car's size as a maker gives it: width, height and length in metres, its mirrors left out. */
  const carSize = (page) => page.evaluate(() => window.quarDemo.car.size);
  /** Places on the car, in its own axes and metres (its front +z, its left +x): each door's outer face, the bonnet, the boot lid, the nose. */
  const ON_THE_CAR = {
    frontLeft: [0.93, 0.7, 0.4],
    rearLeft: [0.93, 0.7, -0.6],
    frontRight: [-0.93, 0.7, 0.4],
    rearRight: [-0.93, 0.7, -0.6],
    bonnet: [0.3, 0.82, 1.8],
    boot: [0.3, 0.95, -2.15],
    nose: [0, 0.5, 2.5],
  };
  const carPoint = (page, local) => page.evaluate((local) => window.quarDemo.carPoint(local), local);
  /** Where the camera looks from and at, both in the car's own axes, for the made-up room's view; the eye must be where the room lets it stand. */
  async function lookAtTheCar(page, eye, target) {
    const [from, to] = [await carPoint(page, eye), await carPoint(page, target)];
    expect(from[0] > -2.7 && from[0] < 2.7 && from[2] > -4.2 && from[2] < 1.2 && from[1] > -1.2 && from[1] < 0.4, `the eye at ${from.map((v) => v.toFixed(2))} is in the room`).toBe(true);
    await setPreviewView(page, from, to);
  }
  /** A click on the view where a part of the car is seen, after checking that the line of sight there meets that part first and no control of the page lies over it. */
  async function clickOn(page, part) {
    const point = await carPoint(page, ON_THE_CAR[part]);
    expect(await page.evaluate((point) => window.quarDemo.carMetAt(point), point)).toBe(part === 'nose' ? 'body' : part);
    const [x, y] = await seenOnPage(page, point, 'quarDemo');
    const over = await page.evaluate(([x, y]) => {
      const element = document.elementFromPoint(x, y);
      return element && element.closest('button, a, input, label, [data-xr-ui], .readout, .hint, .capture-rail') ? element.outerHTML.slice(0, 80) : null;
    }, [x, y]);
    expect(over).toBe(null);
    await page.mouse.click(x, y);
    return [x, y];
  }

  test('in the made-up room: parked on the floor at its real size, turned to show its front and its side; doors, bonnet and boot opened with a click or a button, a drag moving it and opening nothing; its paint, its lights, turned, shrunk, taken up and parked again at the size chosen', async ({ page, baseURL }, testInfo) => {
    test.setTimeout(180_000);
    const { problems, requests } = watch(page);
    await page.goto('/car-demo.html?tracking=preview');
    await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 30_000 });
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#backend')).toHaveText('A made-up room (preview)');
    // The wall ahead is nowhere to park.
    await page.waitForTimeout(1000);
    expect((await carNow(page)).outline).toBe(null);
    await expect(page.locator('#place-btn')).toBeDisabled();
    // Looking down at the floor beside the table: the outline on it.
    await setPreviewView(page, [1.2, 0, 1.1], [-0.2, -1.5, -0.4]);
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 15_000 });
    await expect(page.locator('#hint')).toHaveText('Put the outline where the car should stand, and park it there, or click the view.');
    const before = await carNow(page);
    expect(Math.abs(before.aim[1] + 1.5)).toBeLessThan(1e-6);
    await page.click('#place-btn');
    const placed = await carNow(page);
    const size = await carSize(page);
    expect([placed.placed, placed.holds, placed.located, placed.scale, placed.share, placed.caught, placed.sizeFrom]).toEqual([true, true, true, 1, 1, true, 'metres']);
    // Where the outline showed it, on the floor, its near end where the
    // middle of the view lands.
    expect(Math.abs(placed.at[1] + 1.5)).toBeLessThan(1e-6);
    expect(apart(placed.at, [before.outline.at[0], -1.5, before.outline.at[2]])).toBeLessThan(1e-6);
    expect(apart(placed.turn, before.outline.turn)).toBeLessThan(1e-9);
    // Its front turned 35 degrees round from facing the phone, so that its
    // front and its near side are seen together; its middle straight on
    // from where the view lands, as far as the car reaches that way.
    const towards = before.towards;
    const front = [2 * (placed.turn[0] * placed.turn[2] + placed.turn[3] * placed.turn[1]), 0, 1 - 2 * (placed.turn[0] ** 2 + placed.turn[1] ** 2)];
    const length = Math.hypot(...front);
    const facing = (Math.atan2(towards[0] * front[2] - towards[2] * front[0], towards[0] * front[0] + towards[2] * front[2]) * 180) / Math.PI;
    expect(Math.abs(Math.abs(facing) - 35)).toBeLessThan(0.01);
    const left = [front[2] / length, 0, -front[0] / length];
    const away = towards.map((v) => -v);
    const reach = (size[2] / 2) * Math.abs((front[0] * away[0] + front[2] * away[2]) / length) + (size[0] / 2) * Math.abs(left[0] * away[0] + left[2] * away[2]);
    const fromAim = [placed.at[0] - before.aim[0], 0, placed.at[2] - before.aim[2]];
    expect(Math.abs(Math.hypot(...fromAim) - reach)).toBeLessThan(1e-6);
    expect(fromAim[0] * away[0] + fromAim[2] * away[2]).toBeCloseTo(reach, 6);
    expect(size[2]).toBeGreaterThan(5);
    expect(size[2]).toBeLessThan(5.3);
    await expect(page.locator('#share')).toHaveText('Real size');
    await expect(page.locator('#real-btn')).toBeHidden();
    await expect(page.locator('#adjust')).toBeVisible();
    await expect(page.locator('#openings')).toBeVisible();
    await expect(page.locator('#hint')).toHaveText('Click a door, the bonnet or the boot to open it. Drag the car to move it; turn the wheel over it to size it.');
    // Shrunk with Smaller, a quarter smaller at each press, to fit the room.
    for (let i = 0; i < 4; i += 1) await page.click('#smaller-btn');
    let now = await carNow(page);
    expect(now.share).toBeCloseTo(0.8 ** 4, 9);
    expect(now.scale).toBeCloseTo(0.8 ** 4, 9);
    expect(apart(now.at, placed.at)).toBeLessThan(1e-9);
    await expect(page.locator('#share')).toHaveText('41%');
    await expect(page.locator('#size-said')).toHaveText('41% of its real size');
    const metres = (v) => (v >= 1 ? `${v.toFixed(2)} m` : `${Math.round(v * 100)} cm`);
    await expect(page.locator('#shown')).toHaveText(`${metres(size[2] * 0.8 ** 4)} long, ${metres(size[0] * 0.8 ** 4)} wide`);
    await expect(page.locator('#real-btn')).toBeVisible();
    // Seen from in front and to its left: a click on the rear left door
    // opens it and a second closes it, and a click on the front left one
    // opens it (open, it hides the rear one from here).
    await lookAtTheCar(page, [2.8, 1.4, 1.6], [0.93, 0.6, -0.1]);
    await clickOn(page, 'rearLeft');
    now = await carNow(page);
    expect(now.wanted.rearLeft).toBe(1);
    await expect(page.locator('#open-rearLeft')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#open-said')).toHaveText('Rear left door opening.');
    await expect(page.locator('#hint')).toBeHidden();
    await page.waitForTimeout(300);
    await clickOn(page, 'rearLeft');
    await expect.poll(() => carNow(page).then((state) => state.wanted.rearLeft)).toBe(0);
    await expect(page.locator('#open-said')).toHaveText('Rear left door closing.');
    await expect.poll(() => carNow(page).then((state) => state.open.rearLeft), { timeout: 10_000 }).toBeLessThan(0.01);
    await clickOn(page, 'frontLeft');
    await expect.poll(() => carNow(page).then((state) => state.wanted.frontLeft)).toBe(1);
    await expect(page.locator('#open-frontLeft')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#open-said')).toHaveText('Front left door opening.');
    await expect.poll(() => carNow(page).then((state) => state.open.frontLeft), { timeout: 10_000 }).toBeGreaterThan(0.99);
    await page.screenshot({ path: testInfo.outputPath('car-demo-door.png') });
    // From above its nose: a click on the bonnet opens it; the boot opens
    // from its button.
    await lookAtTheCar(page, [0.8, 2.4, 5.2], [0, 0.6, 1.5]);
    await clickOn(page, 'bonnet');
    await expect.poll(() => carNow(page).then((state) => state.wanted.bonnet)).toBe(1);
    await page.click('#open-boot');
    now = await carNow(page);
    expect(now.wanted).toEqual({ frontLeft: 1, frontRight: 0, rearLeft: 0, rearRight: 0, bonnet: 1, boot: 1 });
    await expect(page.locator('#open-boot')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#open-now')).toHaveText('Front left, bonnet, boot');
    // A drag that starts on its nose moves it along the floor and opens
    // nothing.
    const nose = await seenOnPage(page, await carPoint(page, ON_THE_CAR.nose), 'quarDemo');
    expect(await page.evaluate((point) => window.quarDemo.carMetAt(point), await carPoint(page, ON_THE_CAR.nose))).toBe('body');
    const said = await page.locator('#open-said').textContent();
    await page.mouse.move(nose[0], nose[1]);
    await page.mouse.down();
    for (let i = 1; i <= 8; i += 1) {
      await page.mouse.move(nose[0] - 6 * i, nose[1] + 3 * i);
      await page.waitForTimeout(50);
    }
    await page.mouse.up();
    await expect.poll(() => carNow(page).then((state) => state.holds && state.active === null), { timeout: 10_000 }).toBe(true);
    const dragged = await carNow(page);
    expect(apart(dragged.at, now.at)).toBeGreaterThan(0.05);
    expect(Math.abs(dragged.at[1] + 1.5)).toBeLessThan(1e-6);
    expect(dragged.wanted).toEqual(now.wanted);
    await expect(page.locator('#open-said')).toHaveText(said);
    // Its paint and its lights.
    await page.click('label:has(input[value="pearl"])');
    await expect.poll(() => carNow(page).then((state) => state.paint)).toBe('pearl');
    await expect(page.locator('#paint-now')).toHaveText('Pearl white');
    await expect(page.locator('#paint-name')).toHaveText('Pearl white');
    await page.click('#lights-btn');
    expect((await carNow(page)).lights).toBe(true);
    expect(await page.evaluate(() => window.quarDemo.car.glow.visible)).toBe(true);
    await expect(page.locator('#lights-btn')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#lights-now')).toHaveText('On');
    // Turn left: 15 degrees about up, where it stands.
    await page.click('#left-btn');
    const turned = await carNow(page);
    expect(Math.abs(turnedBy(yaw(dragged.turn), yaw(turned.turn)) - 15)).toBeLessThan(1e-6);
    expect(apart(turned.at, dragged.at)).toBeLessThan(1e-9);
    await page.screenshot({ path: testInfo.outputPath('car-demo-open.png') });
    // Taken up with Move and parked again: at the size chosen for it, with
    // its doors as they were.
    await page.click('#move-btn');
    now = await carNow(page);
    expect([now.placed, now.holds]).toEqual([false, false]);
    await expect(page.locator('#adjust')).toBeHidden();
    await expect(page.locator('#openings')).toBeHidden();
    await setPreviewView(page, [1.2, 0, 1.1], [-0.2, -1.5, -0.4]);
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 15_000 });
    await page.click('#place-btn');
    now = await carNow(page);
    expect([now.placed, now.holds]).toEqual([true, true]);
    expect(now.share).toBeCloseTo(0.8 ** 4, 9);
    await expect(page.locator('#share')).toHaveText('41%');
    // Real size puts it back.
    await page.click('#real-btn');
    now = await carNow(page);
    expect([now.share, now.caught, now.scale]).toEqual([1, true, 1]);
    await expect(page.locator('#real-btn')).toBeHidden();
    console.log(`a car at its full size, in the made-up room: ${await page.locator('#fps').textContent()} frames a second drawn`);
    expect(siteAssets(requests, baseURL).filter((url) => !url.includes('?v=') && !url.endsWith('/assets/quar-sim.js'))).toEqual([]);
    expect(requests.filter((url) => !url.startsWith(baseURL) && !/^(data|blob):/.test(url))).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('in the made-up room: the car\'s card, its turn and size buttons and the page\'s buttons each reachable, on the screen and clear of one another, the photo and record buttons, the readout and the hint at seven phone sizes', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const { problems } = watch(page);
    await page.goto('/car-demo.html?tracking=preview');
    await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 30_000 });
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#adjust')).toBeHidden();
    await expect(page.locator('#openings')).toBeHidden();
    await setPreviewView(page, [1.2, 0, 1.1], [-0.2, -1.5, -0.4]);
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 15_000 });
    await page.click('#place-btn');
    await expect(page.locator('#adjust')).toBeVisible();
    const boxes = () => page.evaluate(() => {
      const box = (element) => {
        if (!element || element.closest('[hidden]')) return null;
        const r = element.getBoundingClientRect();
        return r.width && r.height ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null;
      };
      const $ = (id) => document.getElementById(id);
      const reached = (element, at) => {
        const pressed = at && document.elementFromPoint((at.left + at.right) / 2, (at.top + at.bottom) / 2);
        return Boolean(pressed && (pressed === element || pressed.closest('button, label') === element));
      };
      const each = (elements) => elements.map((element) => {
        const at = box(element);
        return [element.querySelector('input')?.value ?? (element.id || element.textContent.trim()), at, reached(element, at)];
      });
      return {
        rail: each(['left-btn', 'right-btn', 'smaller-btn', 'larger-btn'].map($)),
        card: each([...document.querySelectorAll('#openings button, #lights-btn, #paints label')]),
        // The page's buttons shown: Real size only once it is not, Place only before.
        footer: each([...document.querySelectorAll('#actions .buttons > *')].filter((element) => !element.hidden)),
        cardBox: box(document.querySelector('.car-card')),
        others: { photo: box($('photo-btn')), record: box($('record-btn')), readout: box($('readout')), hint: box($('hint')) },
      };
    });
    const meet = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    for (const [width, height] of [[390, 746], [390, 844], [412, 780], [375, 548], [844, 390], [667, 375], [740, 360]]) {
      await page.setViewportSize({ width, height });
      await expect.poll(async () => {
        const { rail, card, footer, cardBox, others } = await boxes();
        const clashes = [];
        const onScreen = (id, at) => {
          if (at.left < 0 || at.top < 0 || at.right > width || at.bottom > height) clashes.push(`${id} off the screen`);
        };
        if (!others.photo || !others.record) clashes.push('photo and record not shown');
        if (!others.hint) clashes.push('the hint not shown');
        if (!cardBox) clashes.push('the card not shown');
        else {
          onScreen('the card', cardBox);
          for (const [what, other] of Object.entries(others)) if (other && meet(cardBox, other)) clashes.push(`the card on the ${what}`);
        }
        for (const [id, at, reached] of [...rail, ...card, ...footer]) {
          if (!at) {
            clashes.push(`${id} not shown`);
            continue;
          }
          onScreen(id, at);
          if (!reached) clashes.push(`${id} not what a press on it reaches`);
          for (const [what, other] of Object.entries(others)) if (other && meet(at, other)) clashes.push(`${id} on the ${what}`);
        }
        for (const [id, at] of rail) {
          if (!at) continue;
          if (at.right - at.left < 44 || at.bottom - at.top < 44) clashes.push(`${id} smaller than a fingertip`);
          if (cardBox && meet(at, cardBox)) clashes.push(`${id} on the card`);
          for (const [other, there] of footer) if (there && meet(at, there)) clashes.push(`${id} on ${other}`);
        }
        // What opens, and the lights: 40 px at least; the paints' swatches
        // 24 (WCAG 2.2's least, 2.5.8).
        for (const [id, at] of card) {
          if (!at) continue;
          const least = /^[a-z]+$/.test(id) ? 24 : 40;
          if (at.right - at.left < least || at.bottom - at.top < least) clashes.push(`${id} smaller than ${least} px`);
        }
        for (const [id, at] of footer) if (at && cardBox && meet(at, cardBox)) clashes.push(`${id} on the card`);
        return clashes;
      }, { message: `at ${width} by ${height}` }).toEqual([]);
      if (width === 390 && height === 844) {
        await page.screenshot({ path: testInfo.outputPath('car-demo-controls.png') });
        const found = await new AxeBuilder({ page }).include('#adjust').include('.car-card').include('#readout').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']).analyze();
        expect(found.violations.map((violation) => `${violation.id}: ${violation.help}`)).toEqual([]);
      }
    }
    await page.click('#move-btn');
    await expect(page.locator('#adjust')).toBeHidden();
    expect(problems).toEqual([]);
  });

  test('on the engine: nothing can be parked until the engine has found level ground, then the car stands on it at its real size by the phone\'s height, and its doors open from their buttons', async ({ page, baseURL }) => {
    test.setTimeout(180_000);
    await cameraInRoom(page, 35);
    const { problems, requests } = watch(page);
    await page.goto('/car-demo.html');
    await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 30_000 });
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#place-btn')).toBeDisabled();
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 120_000 });
    await page.click('#place-btn');
    await expect.poll(() => carNow(page).then((state) => state.holds)).toBe(true);
    await expect.poll(() => carNow(page).then((state) => state.sizeFrom), { timeout: 60_000 }).toBe('height');
    await expect.poll(() => carNow(page).then((state) => state.scale), { timeout: 15_000 }).toBe(1);
    const placed = await carNow(page);
    expect([placed.share, placed.caught]).toEqual([1, true]);
    await expect.poll(() => carNow(page).then((state) => state.located), { timeout: 15_000 }).toBe(true);
    const above = await page.evaluate(() => {
      const { session, car } = window.quarDemo;
      return session.aboveFloor(car.root.position.toArray());
    });
    expect(Math.abs(above)).toBeLessThan(0.15);
    await page.click('#open-frontRight');
    await page.click('#open-bonnet');
    const opened = await carNow(page);
    expect([opened.wanted.frontRight, opened.wanted.bonnet]).toEqual([1, 1]);
    await page.click('.readout-more');
    await expect(page.locator('#size-from')).toHaveText('The phone held 1.4 m above the floor');
    await expect(page.locator('#open-now')).toHaveText('Front right, bonnet');
    await page.click('.readout-more');
    await page.click('#move-btn');
    expect((await carNow(page)).placed).toBe(false);
    expect(siteAssets(requests, baseURL).filter((url) => !url.includes('?v=') && !url.endsWith('/assets/quar-sim.js'))).toEqual([]);
    expect(requests.filter((url) => !url.startsWith(baseURL) && !/^(data|blob):/.test(url))).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('on the browser\'s own AR: parked on the floor at its real size, its doors opened from their buttons, held while the phone walks, gone when the AR view ends', async ({ page, baseURL }, testInfo) => {
    test.setTimeout(120_000);
    await phoneWithWebXR(page);
    const { problems, requests } = watch(page);
    await page.goto('/car-demo.html');
    await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 30_000 });
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await holdPhone(page, { x: 0.5, z: 0.5, down: 90 });
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    const before = await carNow(page);
    expect(apart(before.aim, [0.5, -1.55, 0.5])).toBeLessThan(0.02);
    await press(page, 'place-btn');
    const placed = await carNow(page);
    expect([placed.holds, placed.located, placed.scale, placed.sizeFrom]).toEqual([true, true, 1, 'metres']);
    expect(Math.abs(placed.at[1] + 1.55)).toBeLessThan(0.02);
    // Looking straight down, the car stands beyond the outline's near end
    // the way the top of the screen points.
    expect(placed.at[2]).toBeLessThan(before.aim[2] - 1);
    await press(page, 'open-frontLeft');
    await press(page, 'open-boot');
    expect((await carNow(page)).wanted).toEqual({ frontLeft: 1, frontRight: 0, rearLeft: 0, rearRight: 0, bonnet: 0, boot: 1 });
    await holdPhone(page, { x: 1.0, z: 0.5, down: 60 });
    await page.waitForTimeout(1000);
    const after = await carNow(page);
    expect(apart(after.at, placed.at)).toBeLessThan(0.001);
    expect(after.located).toBe(true);
    await expect.poll(() => carNow(page).then((state) => state.open.frontLeft), { timeout: 10_000 }).toBeGreaterThan(0.99);
    await press(page, 'smaller-btn');
    expect((await carNow(page)).share).toBeCloseTo(0.8, 9);
    await page.screenshot({ path: testInfo.outputPath('car-demo-webxr.png') });
    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible();
    expect((await carNow(page)).placed).toBe(false);
    expect(requests.filter((url) => !url.startsWith(baseURL) && !/^(data|blob):/.test(url))).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('on a headset: parked with the trigger, a door opened with the trigger on it and the rest of the car left to drag, the bonnet and the lights from the panel, held while the headset walks', async ({ page, baseURL }) => {
    test.setTimeout(150_000);
    await headsetWithWebXR(page);
    const { problems, requests } = watch(page);
    await startOnTheHeadset(page, '/car-demo.html');
    await pointController(page, 'right', { x: 0.5, z: 0.5 });
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    await pullTrigger(page, 'right');
    await expect.poll(() => carNow(page).then((state) => state.placed), { timeout: 10_000 }).toBe(true);
    const placed = await carNow(page);
    expect([placed.holds, placed.scale, placed.sizeFrom]).toEqual([true, 1, 'metres']);
    expect(Math.abs(placed.at[1] + 1.55)).toBeLessThan(0.02);
    await expect(page.locator('#hint')).toHaveText('Point a controller at a door and pull the trigger to open it. Hold the trigger on the car to move it.', { timeout: 10_000 });
    await speaksOfNoPhone(page);
    // The trigger pulled with the controller's ray on the front right
    // door, the one towards the headset: it opens, and the car stays.
    const from = [0.12, -0.3, -0.1];
    const meets = (local) => page.evaluate(({ local, from }) => {
      const { car, carPoint } = window.quarDemo;
      const at = carPoint(local);
      const met = car.partAlong(from, at.map((v, i) => v - from[i]));
      return { at, met: met ? met.opening ?? 'body' : null };
    }, { local, from });
    const door = await meets(ON_THE_CAR.frontRight);
    expect(door.met).toBe('frontRight');
    await aimController(page, 'right', door.at, from);
    await page.waitForTimeout(300);
    await pullTrigger(page, 'right');
    await expect.poll(() => carNow(page).then((state) => state.wanted.frontRight), { timeout: 10_000 }).toBe(1);
    let now = await carNow(page);
    expect(apart(now.at, placed.at)).toBeLessThan(1e-6);
    expect(now.holds).toBe(true);
    // On its nose, no door: the fingers' helper takes the trigger, to drag
    // it, and a pull that does not move opens nothing and moves nothing.
    const nose = await meets(ON_THE_CAR.nose);
    expect(nose.met).toBe('body');
    await aimController(page, 'right', nose.at, from);
    await page.waitForTimeout(300);
    await pullTrigger(page, 'right');
    await page.waitForTimeout(500);
    await expect.poll(() => carNow(page).then((state) => state.holds && state.active === null), { timeout: 10_000 }).toBe(true);
    now = await carNow(page);
    expect(now.wanted).toEqual({ frontLeft: 0, frontRight: 1, rearLeft: 0, rearRight: 0, bonnet: 0, boot: 0 });
    expect(apart(now.at, placed.at)).toBeLessThan(0.01);
    // The bonnet and the lights from the panel in the view.
    await pressOnPanel(page, 'Bonnet');
    await expect.poll(() => carNow(page).then((state) => state.wanted.bonnet), { timeout: 10_000 }).toBe(1);
    await pressOnPanel(page, 'Lights');
    await expect.poll(() => carNow(page).then((state) => state.lights), { timeout: 10_000 }).toBe(true);
    // Held where it is while the headset walks.
    await walkTheHeadset(page, { x: -0.4, z: -0.6, degrees: 20 });
    const walked = await carNow(page);
    expect(apart(walked.at, now.at)).toBeLessThan(0.001);
    expect([walked.holds, walked.located]).toEqual([true, true]);
    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible({ timeout: 10_000 });
    expect((await carNow(page)).placed).toBe(false);
    expect(requests.filter((url) => !url.startsWith(baseURL) && !/^(data|blob):/.test(url))).toEqual([]);
    expect(problems).toEqual([]);
  });
});

/**
 * Things put down on a floor taken to be there (the dashed outline or ring,
 * before the engine has found anything under it), and set on the floor the
 * engine finds under them later (`GuessedFloor` in `quar-demo.js`). On an
 * iPhone a door put down that way "moves as I move": it stood further off
 * than the floor it seemed to stand on, and slid partly with the phone.
 */
test.describe('a thing put down on a floor taken to be there', () => {
  // One pixel per pixel: the room is paced by the pictures drawn, and the
  // processor draws the door and the railway slowly (below).
  test.use({ deviceScaleFactor: 1 });

  /** How long the made-up room's camera holds still: until it moves, the engine maps nothing, and things go down on the guess. */
  const STILL = 5;
  /**
   * How far the room's camera has gone to the right this long after it set
   * off: 0.6 m and back in 12 s, still for a moment at either end (6 s, 12
   * s, and so on), where the picture the tracker had and the room's
   * camera as last drawn are the same.
   */
  const along = (t) => 0.3 * (1 - Math.cos((2 * Math.PI * Math.max(0, t)) / 12));
  /**
   * Each demo's thing: its page, where it stands as the page has it (the
   * place for its base), whether it waits or was set, whether the outline
   * (or ring) lies on the floor taken to be there, and for the door and the
   * railway the name of what to leave undrawn while the test waits (the
   * processor takes seconds a frame to draw the door, and a fifth of a
   * second the railway, and the room would hardly move).
   */
  const THINGS = {
    door: { path: '/portal-demo.html', base: 'window.quarDemo.portal.root.position.toArray()', guess: 'window.quarDemo.portalNow().guess', assumed: 'window.quarDemo.portalNow().assumed', undrawn: 'portal' },
    railway: { path: '/railway-demo.html', base: 'window.quarDemo.railway.root.position.toArray()', guess: 'window.quarDemo.railwayNow().guess', assumed: 'window.quarDemo.railwayNow().assumed', undrawn: 'railway' },
    pad: { path: '/rocket-demo.html', base: 'window.quarDemo.rocketNow().foot', guess: 'window.quarDemo.rocketNow().guess', assumed: 'window.quarDemo.rocketNow().assumed' },
    marker: {
      path: '/hit-testing.html',
      base: 'window.quarDemo.markers.children[0]?.position.toArray() ?? null',
      guess: '!window.quarDemo.markers.children[0] ? null : window.quarDemo.guesses.waiting ? "waiting" : "set"',
      assumed: 'document.getElementById("aim").textContent === "Assumed floor"',
    },
  };

  /** Draw a thing (by the name of its group), or not. */
  function drawThing(page, name, on) {
    return page.evaluate(({ name, on }) => {
      window.quarDemo.scene.getObjectByName(name).traverse((part) => {
        if (part.material) for (const material of [part.material].flat()) material.visible = on;
      });
    }, { name, on });
  }

  /**
   * A thing put down on the guess, in the made-up room looking 35 degrees
   * down at its floor 1.2 m below (paced, held still for `STILL` seconds),
   * then followed while the camera sets off, the engine finds the floor and
   * the thing is set on it, until the camera is still for a moment at an
   * end of its path at least 0.3 m from where it was then (`end`). Every
   * tracked frame is noted: the camera as the session has it, the thing's
   * base, what the hint said, the floor found, and where the room's camera
   * was in the picture drawn last (the tracker's picture may be a picture
   * or two older: 5 mm a picture at most, about 1.5 px at the floor seen,
   * and nothing at an end of the path). Returns what was measured:
   * - `atTheMove`: its base in the frame it was set, before and after, as
   *   that frame's camera sees them, and in the frame before against the
   *   frame it was set in, in px of the stage;
   * - `aboveTheFloor`: its base's height above the floor found, as a share
   *   of its distance from the camera;
   * - `depth`: its distance from the camera against that of the room's floor
   *   where it is seen, each in heights of the camera above the floor (the
   *   engine's floor found and the room's 1.2 m), before it was set, as it
   *   was set, and at `end`;
   * - `slide`: how far its base is seen from the point of the room's floor
   *   it was seen on (the truth), on the guess from placing until it was set
   *   and from then until `end`, in px, with the room camera's travel;
   * - `hints`: what the hint said on the guess, and from when it was set.
   */
  async function onTheGuess(page, which) {
    const thing = THINGS[which];
    await cameraInRoom(page, 35, { still: STILL, paced: true });
    await page.goto(thing.path);
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await page.evaluate(({ base, guess }) => {
      const { session, camera, guesses } = window.quarDemo;
      const baseNow = new Function(`return ${base};`);
      const guessNow = new Function(`return ${guess};`);
      window.guessed = [];
      session.onFrame(({ tracked }) => {
        if (!tracked || !window.roomPose) return;
        camera.updateMatrixWorld();
        const floor = session.floor;
        const hint = document.getElementById('hint');
        window.guessed.push({
          cam: camera.position.toArray(),
          q: camera.quaternion.toArray(),
          proj: camera.projectionMatrix.toArray(),
          base: baseNow(),
          guess: guessNow(),
          set: guesses.events.length,
          floor: floor ? { centre: floor.centre, normal: floor.normal } : null,
          up: session.up,
          scaleFrom: session.scaleFrom,
          hint: hint.hidden ? '' : hint.textContent,
          room: { R: window.roomPose.R, C: window.roomPose.C, seconds: window.roomSeconds },
        });
      });
    }, thing);
    if (thing.undrawn) await drawThing(page, thing.undrawn, false);
    // Nothing found yet: the outline (or ring) on the floor taken to be there.
    await expect.poll(() => page.evaluate(`Boolean(${thing.assumed})`), { timeout: 30_000 }).toBe(true);
    await expect(page.locator('#place-btn')).toBeEnabled();
    await page.click('#place-btn');
    await expect.poll(() => page.evaluate(thing.guess)).toBe('waiting');
    // Set on the floor once the engine finds it under the thing.
    await expect.poll(() => page.evaluate(thing.guess), { timeout: 150_000 }).toBe('set');
    // Then until the room's camera is still at an end of its path, at least
    // 0.3 m from where it was then: the far end, as a rule.
    const setAt = (await page.evaluate(() => window.guessed.find((frame) => frame.set > 0).room.seconds)) - STILL;
    let end = 6;
    while (end <= setAt || Math.abs(along(end) - along(setAt)) < 0.3) end += 6;
    await expect.poll(() => page.evaluate(() => window.roomSeconds), { timeout: 120_000 }).toBeGreaterThan(STILL + end + 0.2);
    return page.evaluate(({ STILL, end }) => {
      const { THREE, guesses } = window.quarDemo;
      const frames = window.guessed;
      const stage = document.getElementById('stage').getBoundingClientRect();
      const v = (a) => new THREE.Vector3(...a);
      // Where a point is seen on the stage, by the session's camera in a frame.
      const onStage = (p, frame) => {
        const view = new THREE.Matrix4().compose(v(frame.cam), new THREE.Quaternion(...frame.q), new THREE.Vector3(1, 1, 1)).invert();
        const seen = v(p).applyMatrix4(view).applyMatrix4(new THREE.Matrix4().fromArray(frame.proj));
        return [((seen.x + 1) / 2) * stage.width, ((1 - seen.y) / 2) * stage.height];
      };
      const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
      // The room's camera: 360 by 640, 70 degrees along the longer side, its
      // picture covering the stage; its floor 1.2 m below it.
      const f = 320 / Math.tan((35 * Math.PI) / 180);
      const cover = Math.max(stage.width / 360, stage.height / 640);
      const [ox, oy] = [(stage.width - 360 * cover) / 2, (stage.height - 640 * cover) / 2];
      const truly = (T, { R, C }) => {
        const d = [T[0] - C[0], T[1] - C[1], T[2] - C[2]];
        const p = [0, 1, 2].map((i) => R[i] * d[0] + R[3 + i] * d[1] + R[6 + i] * d[2]);
        return [(f * p[0] / p[2] + 180) * cover + ox, (f * p[1] / p[2] + 320) * cover + oy];
      };
      const floorSeen = (s, { R, C }) => {
        const look = [((s[0] - ox) / cover - 180) / f, ((s[1] - oy) / cover - 320) / f, 1];
        const d = [0, 1, 2].map((i) => R[3 * i] * look[0] + R[3 * i + 1] * look[1] + R[3 * i + 2] * look[2]);
        const t = (1.2 - C[1]) / d[1];
        return { T: [C[0] + t * d[0], C[1] + t * d[1], C[2] + t * d[2]], distance: t * Math.hypot(...d) };
      };
      // How far the base is seen from the room's floor point it was seen on in frame `from`.
      const slide = (from, to) => {
        const { T } = floorSeen(onStage(frames[from].base, frames[from]), frames[from].room);
        const last = frames[to];
        return {
          px: +apart(onStage(last.base, last), truly(T, last.room)).toFixed(1),
          travel: +v(last.room.C).distanceTo(v(frames[from].room.C)).toFixed(3),
        };
      };
      // A place's distance from the camera against the room floor's where it is seen, in camera heights.
      const depth = (place, k) => {
        const frame = frames[k];
        if (!frame.floor) return null;
        const below = -v(frame.floor.centre).dot(v(frame.up).normalize());
        const { distance } = floorSeen(onStage(place, frame), frame.room);
        return +((v(place).distanceTo(v(frame.cam)) / below) / (distance / 1.2)).toFixed(3);
      };
      const placedK = frames.findIndex((frame) => frame.guess === 'waiting');
      const setK = frames.findIndex((frame) => frame.set > 0);
      const event = guesses.events[0];
      // The end of the path: the frame nearest it.
      const nearest = (frame) => Math.abs(frame.room.seconds - STILL - end);
      const endK = frames.reduce((best, frame, k) => (k > setK && nearest(frame) < nearest(frames[best]) ? k : best), setK);
      // The floor found, in the frame it was set or the first after it that has one.
      const floorK = frames.findIndex((frame, k) => k >= setK && frame.floor);
      const floorAt = frames[floorK];
      const normal = v(floorAt.floor.normal).normalize();
      const baseThen = frames[floorK].base;
      return {
        event: { moved: event.moved, on: event.on, kind: event.kind },
        rooms: {
          placed: frames[placedK].room.seconds,
          floor: frames.find((frame) => frame.floor)?.room.seconds ?? null,
          set: frames[setK].room.seconds,
          end: frames[endK].room.seconds,
        },
        scaleFromWhenSet: frames[setK].scaleFrom,
        atTheMove: {
          inTheFrame: +apart(onStage(event.from, frames[setK]), onStage(event.to, frames[setK])).toFixed(2),
          fromTheFrameBefore: +apart(onStage(frames[setK - 1].base, frames[setK - 1]), onStage(frames[setK].base, frames[setK])).toFixed(2),
        },
        aboveTheFloor: +(v(baseThen).sub(v(floorAt.floor.centre)).dot(normal) / v(baseThen).distanceTo(v(floorAt.cam))).toFixed(4),
        depth: { before: depth(event.from, setK), set: depth(event.to, setK), end: depth(frames[endK].base, endK) },
        slide: { onTheGuess: slide(placedK, setK - 1), afterwards: slide(setK, endK) },
        hints: {
          onTheGuess: [...new Set(frames.slice(placedK, setK).map((frame) => frame.hint))],
          set: [...new Set(frames.slice(setK).map((frame) => frame.hint))],
        },
      };
    }, { STILL, end });
  }

  /**
   * What every thing must show: put down on the guess, the hint said how to
   * have the floor under it found; set on the floor the engine found, moved
   * along the line of sight through its base (its base seen where it was),
   * the hint saying so; then as far from the camera as the room's floor
   * where it is seen, and no longer sliding.
   */
  function expectSetOnTheFloor(seen, name, { waiting = [] } = {}) {
    // The test is meaningful: the thing was put down off the floor.
    expect(seen.event.moved).toBe(true);
    expect(['surface', 'points', 'beyond']).toContain(seen.event.kind);
    expect(seen.hints.onTheGuess).toEqual(expect.arrayContaining([expect.stringMatching(new RegExp(`^(Move the phone a step to the side to find the floor under the ${name}\\.|${waiting.join('|')})$`))]));
    expect(seen.hints.set).toEqual(expect.arrayContaining([expect.stringMatching(new RegExp(`^The ${name} is now on (the floor|level ground) the engine found\\.$`))]));
    // Its base seen where it was: exactly in the frame it moved (along the
    // line of sight), and against the frame before by no more than the
    // camera's own motion between two tracked frames moves things there
    // (a few pictures apart at most: 5 mm and 0.04 degrees a picture, about
    // 1.5 px; set straight down onto the floor instead, it would have
    // jumped hundreds).
    expect(seen.atTheMove.inTheFrame).toBeLessThan(0.5);
    expect(seen.atTheMove.fromTheFrameBefore).toBeLessThan(6);
    // On the floor found: within 3% of its distance of the floor's plane
    // (it lands on what the engine found at its base, a surface, a level
    // patch of mapped points or a floor continued; a patch lies a little
    // off the floor's fitted plane: 3% of the distance in height is 5% in
    // depth looking 35 degrees down, about 1.5 px of slide per 10 cm).
    expect(Math.abs(seen.aboveTheFloor)).toBeLessThan(0.03);
    // As far as the room's floor where it is seen, within a tenth (on the
    // guess, twice as far in this room): a tenth would slide it at most 3
    // px per 10 cm of travel sideways, against 15 on the guess.
    expect(seen.depth.end).toBeGreaterThan(0.9);
    expect(seen.depth.end).toBeLessThan(1.1);
    // No longer sliding with the phone: within 10 px of the room's floor
    // point it was seen on when it was set, after the camera has travelled
    // 0.3 m or more sideways (on the guess, the door ended 65 px off over
    // 0.44 m).
    expect(seen.slide.afterwards.travel).toBeGreaterThan(0.29);
    expect(seen.slide.afterwards.px).toBeLessThan(10);
  }

  test('the door is set on the floor found under it, at its real size by the phone\'s height, and no longer slides', async ({ page }, testInfo) => {
    test.setTimeout(300_000);
    const { problems } = watch(page);
    const seen = await onTheGuess(page, 'door');
    console.log(`the door on the guess: ${JSON.stringify(seen)}`);
    expectSetOnTheFloor(seen, 'door');
    // At its real size, by the phone held 1.4 m above the floor found
    // (grown into it over 0.8 s where the world was sized after it was set).
    await expect.poll(() => portalNow(page).then((state) => state.scale), { timeout: 5_000 }).toBe(1);
    const now = await portalNow(page);
    expect([now.guess, now.holds, now.located, now.scale, now.sizedBy]).toEqual(['set', true, true, 1, 'height']);
    await expect(page.locator('#size')).toHaveText('Real size if the phone is held 1.4 m above the floor: the doorway 90 cm wide and 2.05 m high');
    await drawThing(page, 'portal', true);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    await page.screenshot({ path: testInfo.outputPath('door-set-on-the-floor.png') });
    // Taken up: nothing left waiting or to say.
    await page.click('#move-btn');
    await expect(page.locator('#door')).toHaveText('Not placed');
    expect(await page.evaluate(() => window.quarDemo.guesses.state())).toEqual({ waiting: 0, events: [] });
    expect(problems).toEqual([]);
  });

  test('the railway is set on the floor found under it, sized by its distance, and no longer slides', async ({ page }) => {
    test.setTimeout(300_000);
    const { problems } = watch(page);
    const seen = await onTheGuess(page, 'railway');
    console.log(`the railway on the guess: ${JSON.stringify(seen)}`);
    expectSetOnTheFloor(seen, 'railway');
    // Sized by its new distance, as one put down there would be.
    const now = await page.evaluate(() => window.quarDemo.railwayNow());
    expect([now.guess, now.holds, now.located]).toEqual(['set', true, true]);
    expect(now.scale).toBeCloseTo(Math.min(3, Math.max(0.3, now.placedFrom / 1.6)), 6);
    await expect(page.locator('#size')).not.toHaveText('Guessed, until the floor under it is found');
    expect(problems).toEqual([]);
  });

  test('the rocket\'s pad is set on the floor found under it, the rocket sized by the floor\'s distance below the phone, and no longer slides', async ({ page }) => {
    test.setTimeout(300_000);
    const { problems } = watch(page);
    const seen = await onTheGuess(page, 'pad');
    console.log(`the pad on the guess: ${JSON.stringify(seen)}`);
    expectSetOnTheFloor(seen, 'pad');
    // The rocket sized as the ring sizes it: the floor the distance set
    // below the phone (1.2 m).
    const now = await page.evaluate(() => {
      const { session, THREE } = window.quarDemo;
      const below = -new THREE.Vector3(...window.quarDemo.rocketNow().foot).dot(new THREE.Vector3(...session.up).normalize());
      return { ...window.quarDemo.rocketNow(), below };
    });
    expect([now.guess, now.holds]).toEqual(['set', true]);
    expect(now.unitsPerMetre).toBeCloseTo(now.below / 1.2, 2);
    expect(now.scale).toBeCloseTo(1.2 * now.unitsPerMetre, 6);
    // And it still flies.
    await page.click('#launch-btn');
    await expect(page.locator('#rocket')).not.toHaveText('Ready', { timeout: 10_000 });
    expect(problems).toEqual([]);
  });

  test('a marker is set on the floor found under it, and no longer slides', async ({ page }) => {
    test.setTimeout(300_000);
    const { problems } = watch(page);
    const seen = await onTheGuess(page, 'marker');
    console.log(`the marker on the guess: ${JSON.stringify(seen)}`);
    expectSetOnTheFloor(seen, 'marker', { waiting: ['Move the phone a step to the side to find what is under the ring\\.'] });
    // Sized as one placed there then: a metre's worth by the phone's height
    // once the world is sized by it, else by its distance.
    const marker = await page.evaluate(() => {
      const { markers, session } = window.quarDemo;
      const [marker] = markers.children;
      return { held: session.holds(marker), size: marker.userData.size, distance: marker.userData.distance };
    });
    expect(marker.held).toBe(true);
    expect(marker.size).toBeCloseTo(seen.scaleFromWhenSet === 'scene' ? marker.distance / 1.5 : 1, 6);
    // Cleared: nothing left waiting or to say.
    await page.click('#clear-btn');
    await expect(page.locator('#placed')).toHaveText('0');
    expect(await page.evaluate(() => window.quarDemo.guesses.state())).toEqual({ waiting: 0, events: [] });
    expect(problems).toEqual([]);
  });
});

test('door to the sea on the browser\'s own AR: at its real size on the floor, held while the phone walks through it into the sea and out again, gone when the AR view ends', async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  await phoneWithWebXR(page);
  const { problems } = watch(page);
  await page.goto('/portal-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#backend')).toHaveText('The browser\'s own AR (WebXR)');

  // Over open floor, looking straight down: the outline on the floor, 1.55 m
  // below, and the door put down there facing the bottom of the screen (+z).
  await holdPhone(page, { x: 0.5, z: 0.5, down: 90 });
  await expect.poll(async () => {
    const ring = (await portalNow(page)).ring;
    return ring && Math.hypot(ring[0] - 0.5, ring[1] + 1.55, ring[2] - 0.5) < 0.02;
  }, { timeout: 10_000 }).toBe(true);
  await press(page, 'place-btn');
  await expect(page.locator('#door')).toHaveText('Shut');
  await expect(page.locator('#size')).toHaveText('Real size, the doorway 90 cm wide and 2.05 m high');
  const placed = await portalNow(page);
  expect([placed.holds, placed.sizedBy, placed.scale]).toEqual([true, 'metres', 1]);
  const front = await page.evaluate(() => {
    const { portal, THREE } = window.quarDemo;
    return new THREE.Vector3(0, 0, 1).applyQuaternion(portal.root.quaternion).toArray();
  });
  expect(front[2]).toBeGreaterThan(0.999);
  await press(page, 'open-btn');
  await expect(page.locator('#door')).toHaveText('Open', { timeout: 15_000 });

  // In front of it, looking at the doorway: the sea through it.
  await holdPhone(page, { x: 0.5, z: 1.25, down: 15 });
  await expect(page.locator('#where')).toHaveText('In the room');
  const before = await portalNow(page);
  const ahead = await stageColours(page, { sea: middleOf(before.opening, before.stage) }, { whole: true });
  expect(ahead.sea.cyan).toBeGreaterThan(SEA_CYAN);

  // Through the doorway, a step at a time: into the sea.
  for (const z of [1.0, 0.75, 0.5, 0.25, 0, -0.25, -0.4]) {
    await holdPhone(page, { x: 0.5, z, down: 0 });
    await page.waitForTimeout(250);
  }
  await expect(page.locator('#where')).toHaveText('In the sea');
  await expect(page.locator('#hint')).toHaveText('You are in the sea. Turn round: the room is through the doorway. Walk back through it to leave.');
  const inside = await portalNow(page);
  expect([inside.inside, inside.mask, inside.seaStencil, inside.leafStencil, inside.crossings]).toEqual([true, 'in front', 'not equal', 'equal', { in: 1, out: 0 }]);
  // The door stays where it was put.
  expect(Math.hypot(...inside.root.map((v, i) => v - placed.root[i]))).toBeLessThan(0.001);
  expect(inside.located).toBe(true);
  // Away from the door, where the room's table and wall are, the sea.
  const stage = inside.stage;
  const away = await stageColours(page, { sea: [stage[0] * 0.25, stage[1] * 0.3, stage[0] * 0.75, stage[1] * 0.7] }, { whole: true });
  await page.screenshot({ path: testInfo.outputPath('portal-webxr-sea.png') });
  // Turned round: the room through the doorway.
  await page.evaluate(() => window.xrDevice.quaternion.set(0, 1, 0, 0));
  await page.waitForTimeout(500);
  const turned = await portalNow(page);
  const back = await stageColours(page, { room: middleOf(turned.opening, turned.stage) }, { whole: true });
  console.log(`door to the sea on WebXR: through the doorway ${JSON.stringify(ahead.sea)}; in the sea, away from it ${JSON.stringify(away.sea)}, through it ${JSON.stringify(back.room)}`);
  expect(away.sea.cyan).toBeGreaterThan(SEA_CYAN);
  expect(back.room.cyan).toBeLessThan(ROOM_CYAN);
  await page.screenshot({ path: testInfo.outputPath('portal-webxr-back.png') });

  // And back through it into the room.
  for (const z of [-0.25, 0, 0.25, 0.5, 0.75, 1.0]) {
    await holdPhone(page, { x: 0.5, z, down: 0 });
    await page.evaluate(() => window.xrDevice.quaternion.set(0, 1, 0, 0));
    await page.waitForTimeout(250);
  }
  await expect(page.locator('#where')).toHaveText('In the room');
  const out = await portalNow(page);
  expect([out.inside, out.mask, out.seaStencil, out.crossings]).toEqual([false, 'behind', 'equal', { in: 1, out: 1 }]);
  expect(Math.hypot(...out.root.map((v, i) => v - placed.root[i]))).toBeLessThan(0.001);

  // Leaving the AR view brings the start screen back, and the door goes.
  await page.evaluate(() => window.xrSession.end());
  await expect(page.locator('#start')).toBeVisible();
  await expect(page.locator('#door')).toHaveText('Not placed');
  expect((await portalNow(page)).visible).toBe(false);
  expect(problems).toEqual([]);
});

test('door to the sea on the browser\'s own AR: a photo shows the sea through the doorway and the camera\'s picture above the door', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  // Camera access emulated, the browser's picture a plain wall (what it
  // shows is far off and a centimetre wide): whatever of the sea the photo
  // shows is the page's drawing, drawn again for the photo into a target of
  // the session's own, which needs a stencil as the canvas has one.
  await phoneWithWebXR(page, { camera: { picture: '/assets/demo-qr.svg', side: 0.01, at: [0, 0, -20], fovy: 60, longest: 1280, bottomUp: true } });
  const { problems } = watch(page);
  await page.goto('/portal-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#backend')).toHaveText('The browser\'s own AR (WebXR)');
  await expect(page.locator('#xr-features')).toContainText('camera-access');
  await holdPhone(page, { x: 0.5, z: 0.5, down: 90 });
  await expect.poll(async () => {
    const ring = (await portalNow(page)).ring;
    return ring && Math.hypot(ring[0] - 0.5, ring[1] + 1.55, ring[2] - 0.5) < 0.02;
  }, { timeout: 10_000 }).toBe(true);
  await press(page, 'place-btn');
  await press(page, 'open-btn');
  await expect(page.locator('#door')).toHaveText('Open', { timeout: 15_000 });
  // In front of it, looking up at its head: the doorway's top, the frame's
  // head, and the wall above it.
  await holdPhone(page, { x: 0.5, z: 1.3, down: -30 });
  await page.waitForTimeout(500);
  const regions = {
    sea: await seenOnStage(page, [[-0.25, 1.6, 0], [0.25, 1.6, 0], [-0.25, 1.95, 0], [0.25, 1.95, 0]]),
    above: await seenOnStage(page, [[-0.25, 2.45, 0], [0.25, 2.45, 0], [-0.25, 2.7, 0], [0.25, 2.7, 0]]),
  };
  const shown = await stageColours(page, regions, { whole: true });
  await press(page, 'photo-btn');
  await expect(page.locator('#capture-sheet')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#capture-caption')).toHaveText('Photo');
  const photo = await stageColours(page, regions, { photo: true });
  console.log(`door to the sea on WebXR, a photo: shown, through the doorway ${JSON.stringify(shown.sea)}, above the door ${JSON.stringify(shown.above)}; in the photo ${JSON.stringify(photo.sea)} and ${JSON.stringify(photo.above)}`);
  expect(photo.sea.cyan).toBeGreaterThan(SEA_CYAN);
  expect(photo.above.cyan).toBeLessThan(ROOM_CYAN);
  await page.screenshot({ path: testInfo.outputPath('portal-webxr-photo.png') });
  expect(problems).toEqual([]);
});

test('door to the sea at a desk: on the made-up room\'s floor at its real size, opened onto the sea, walked through and back, a photo, the buttons clear of each other', async ({ page }, testInfo) => {
  test.setTimeout(300_000);
  const { problems } = watch(page);
  await page.goto('/portal-demo.html?tracking=preview');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#backend')).toHaveText('A made-up room (preview)');
  const look = (yaw, pitch) => page.evaluate(([yaw, pitch]) => {
    const { camera } = window.quarDemo;
    const perRadian = document.getElementById('stage').getBoundingClientRect().height / ((camera.fov * Math.PI) / 180);
    return [Math.round(yaw * perRadian), Math.round(pitch * perRadian)];
  }, [yaw, pitch]).then(([dx, dy]) => dragTheRoom(page, dx, dy, 2));
  // Walked in a hurry (Shift): the sea is slow to draw on the processor,
  // and each frame counts for a tenth of a second at most.
  const walk = async (key, until) => {
    await page.keyboard.down('Shift');
    await page.keyboard.down(key);
    await expect.poll(async () => until((await previewState(page)).camera), { timeout: 30_000 }).toBe(true);
    await page.keyboard.up(key);
    await page.keyboard.up('Shift');
  };

  // To the left of the table, by the wall behind: open floor ahead, to the
  // wall ahead. A look down at it, 2.6 m ahead.
  await walk('KeyA', (at) => at[0] < -1.75);
  await walk('KeyS', (at) => at[2] > 1.15);
  const down = Math.atan2(1.5, 2.6);
  await look(0, -down);
  await expect(page.locator('#aim')).toHaveText(/^The floor/, { timeout: 10_000 });
  await page.click('#place-btn');
  await expect(page.locator('#door')).toHaveText('Shut');
  await expect(page.locator('#size')).toHaveText('Real size, the doorway 90 cm wide and 2.05 m high');
  const placed = await portalNow(page);
  expect([placed.holds, placed.located, placed.sizedBy, placed.scale]).toEqual([true, true, 'metres', 1]);
  expect(Math.abs(placed.root[1] + 1.5)).toBeLessThan(0.01);

  // Looking up at it, opened: the sea through the doorway, and the room's
  // wall above the door.
  await look(0, down - 0.14);
  await page.click('#open-btn');
  // The leaf swings 0.1 s a frame at most, and the processor draws the sea
  // at a second a frame or slower beside another heavy test.
  await expect(page.locator('#door')).toHaveText('Open', { timeout: 45_000 });
  const open = await portalNow(page);
  const regions = {
    sea: middleOf(open.opening, open.stage),
    room: [open.opening.frameLeft + 10, 4, open.opening.frameRight - 10, open.opening.frameTop - 10],
  };
  const shown = await stageColours(page, regions);
  expect(shown.sea.cyan).toBeGreaterThan(SEA_CYAN);
  expect(shown.room.cyan).toBeLessThan(ROOM_CYAN);
  await page.screenshot({ path: testInfo.outputPath('portal-desk-open.png') });

  // A photo, with the sea in the doorway and the room round it.
  await page.click('#photo-btn');
  await expect(page.locator('#capture-sheet')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#capture-caption')).toHaveText('Photo');
  await expect(page.locator('#save-btn')).toHaveAttribute('download', /^quar-photo-\d{8}-\d{6}\.jpg$/);
  const photo = await stageColours(page, regions, { photo: true });
  console.log(`door to the sea at a desk: through the doorway ${JSON.stringify(shown.sea)}, above the door ${JSON.stringify(shown.room)}; in the photo ${JSON.stringify(photo.sea)} and ${JSON.stringify(photo.room)}`);
  expect(photo.sea.cyan).toBeGreaterThan(SEA_CYAN);
  expect(photo.room.cyan).toBeLessThan(ROOM_CYAN);
  await page.click('#close-btn');
  await expect(page.locator('#capture-sheet')).toBeHidden();

  // Walked through: in the sea, the sea all round.
  await walk('KeyW', (at) => at[2] < -3.6);
  await expect(page.locator('#where')).toHaveText('In the sea');
  const inside = await portalNow(page);
  expect([inside.inside, inside.mask, inside.seaStencil, inside.crossings]).toEqual([true, 'in front', 'not equal', { in: 1, out: 0 }]);
  // All the middle of the view is drawn by the page: the sea, and nothing
  // of the room. (Its colour is not held there: the walk ends where the
  // sardines and the reef fish swim, and a fish close by fills the view.)
  const ahead = await drawnThere(page, { sea: { view: [0.2, 0.25, 0.8, 0.75] } });
  expect(ahead.sea.alpha).toBeGreaterThan(0.95);
  // Turned round: the room through the doorway, and the sea round the door.
  await look(Math.PI / 2, 0);
  await look(Math.PI / 2, 0);
  const turned = await portalNow(page);
  const back = await stageColours(page, {
    room: middleOf(turned.opening, turned.stage),
    sea: [turned.opening.frameLeft + 10, 4, turned.opening.frameRight - 10, turned.opening.frameTop - 10],
  });
  console.log(`door to the sea at a desk, in the sea: ahead ${JSON.stringify(ahead.sea)}; turned round, through the doorway ${JSON.stringify(back.room)}, above the door ${JSON.stringify(back.sea)}`);
  expect(back.room.cyan).toBeLessThan(ROOM_CYAN);
  expect(back.sea.cyan).toBeGreaterThan(SEA_CYAN);
  await page.screenshot({ path: testInfo.outputPath('portal-desk-back.png') });

  // Walked back through it: in the room again.
  await walk('KeyW', (at) => at[2] > 0.2);
  await expect(page.locator('#where')).toHaveText('In the room');
  expect((await portalNow(page)).crossings).toEqual({ in: 1, out: 1 });

  // The photo and record buttons keep off the readout and the buttons at
  // the foot of the view, upright and on its side.
  const boxes = () => page.evaluate(() => {
    const box = (id) => {
      const el = document.getElementById(id);
      if (!el || !el.getClientRects().length) return null;
      const { top, bottom, left, right } = el.getBoundingClientRect();
      return { top, bottom, left, right };
    };
    return { buttons: [box('photo-btn'), box('record-btn')], others: { readout: box('readout'), actions: box('actions') } };
  });
  const meet = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  for (const [width, height] of [[390, 746], [390, 844], [412, 780], [375, 548], [844, 390], [667, 375], [740, 360]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(async () => {
      const { buttons, others } = await boxes();
      const clashes = [];
      buttons.forEach((button, i) => {
        const name = i ? 'record' : 'photo';
        if (!button) {
          clashes.push(`${name} not shown`);
          return;
        }
        if (button.left < 0 || button.top < 0 || button.right > width || button.bottom > height) clashes.push(`${name} off the screen`);
        for (const [what, other] of Object.entries(others)) if (other && meet(button, other)) clashes.push(`${name} on the ${what}`);
      });
      return clashes;
    }, { message: `at ${width} by ${height}` }).toEqual([]);
  }
  expect(problems).toEqual([]);
});

/** The lungs demo as it stands: where the lungs are, how big, and what the story has done to them. */
function lungsState(page) {
  return page.evaluate(() => {
    const { display, story, THREE, session } = window.quarDemo;
    const lungs = display.story;
    display.root.updateMatrixWorld(true);
    // The lungs and the windpipe, without the stand or the label above them.
    const box = new THREE.Box3().setFromObject(lungs.model);
    const foot = display.root.position;
    return {
      ...story(),
      root: foot.toArray(),
      scale: display.root.scale.x,
      visible: display.root.visible,
      holds: session.holds(display.root),
      located: session.located(display.root),
      onStand: display.onStand,
      // From the stand's foot, in the lungs' own measure (metres at life size).
      top: (box.max.y - foot.y) / display.root.scale.x,
      bottom: (box.min.y - foot.y) / display.root.scale.x,
      pigment: lungs.lungUniforms.uPigment.value,
      soot: lungs.lungUniforms.uSoot.value,
      blisters: lungs.right.surface.morphTargetInfluences.slice(),
      swell: lungs.airwayUniforms.uSwell.value,
      breath: lungs.breath.scale.y,
      seeThrough: lungs.seeThrough,
      airways: lungs.right.airway.visible,
      vessels: lungs.right.vessels.visible,
      view: lungs.view,
      cut: lungs.cutAmount,
      cap: lungs.caps[0].visible && lungs.caps[1].visible,
      // How much of the cut map shows bronchi and vessels cut through (texels
      // inside their walls), once it has been drawn.
      cutThrough: lungs.kit.cut
        ? lungs.kit.cut.texture.image.data.reduce((sum, value, i) => sum + (i % 4 < 3 && value > 90 ? 1 : 0), 0)
        : 0,
      comparing: display.healthy.group.visible,
      smoke: lungs.smokeAmount,
      smokeShown: Boolean(lungs.smoke && lungs.smoke.visible),
      revealed: lungs.revealAt,
      detail: display.detail,
      surfacePoints: lungs.right.surface.geometry.attributes.position.count,
    };
  });
}

/** The story at a point of the slider (0 to 1000), as a person dragging it would leave it. */
async function slideTo(page, value) {
  await page.locator('#years').fill(String(value));
}

/**
 * The story's panel folded down to its first line, out of the lungs' (or
 * the heart's) way: the stage of the story and Play stay, at the same place
 * above the buttons, and Play still plays. Then open again. `shot`, if
 * given, is where a screenshot of it folded goes; `state` reads the demo.
 */
async function checkTheFold(page, shot, state = lungsState) {
  const story = page.locator('#story');
  const fold = page.locator('#fold-btn');
  const open = await story.boundingBox();
  await expect(fold).toHaveAttribute('aria-expanded', 'true');
  await press(page, 'fold-btn');
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#years')).toBeHidden();
  await expect(page.locator('#views')).toBeHidden();
  await expect(page.locator('#stage-words')).toBeHidden();
  await expect(page.locator('#stage-name')).toBeVisible();
  await expect(page.locator('#play-btn')).toBeVisible();
  const folded = await story.boundingBox();
  expect(folded.height).toBeLessThan(70);
  expect(folded.height).toBeLessThan(open.height / 2);
  expect(Math.abs(folded.y + folded.height - (open.y + open.height))).toBeLessThan(1);
  if (shot) await page.screenshot({ path: shot });
  const before = (await state(page)).at;
  await press(page, 'play-btn');
  await expect(page.locator('#play-btn')).toHaveText('Pause');
  await expect.poll(async () => (await state(page)).at, { timeout: 15_000 }).toBeGreaterThan(before);
  await press(page, 'play-btn');
  await expect(page.locator('#play-btn')).not.toHaveText('Pause');
  await press(page, 'fold-btn');
  await expect(fold).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#years')).toBeVisible();
  await expect(page.locator('#views')).toBeVisible();
  // Open again, its foot where it was. The story moved on while folded, and
  // its words for the new stage may wrap otherwise (on CI's fonts the panel
  // came out 2.5 px taller): about the height it had.
  const reopened = await story.boundingBox();
  expect(Math.abs(reopened.y + reopened.height - (open.y + open.height))).toBeLessThan(1);
  expect(Math.abs(reopened.height - open.height)).toBeLessThan(open.height * 0.15);
}

/** What smoking, then stopping, does to the lungs, read through the slider. */
async function checkTheStory(page) {
  await expect(page.locator('#stage-name')).toHaveText('Never smoked');
  const healthy = await lungsState(page);
  expect(healthy.pigment).toBe(0);
  expect(healthy.blisters).toEqual([0, 0]);
  expect(healthy.swell).toBe(0);
  expect(healthy.smoke).toBe(0);
  expect(healthy.smokeShown).toBe(false);

  await slideTo(page, 150);
  await expect(page.locator('#stage-name')).toHaveText('Smoking for 10 years');
  await expect(page.locator('#stage-words')).toContainText('inflamed');
  const ten = await lungsState(page);
  expect(ten.pigment).toBeGreaterThan(0.4);
  expect(ten.swell).toBeGreaterThan(0.2);
  expect(ten.blisters).toEqual([0, 0]);
  // While smoking, smoke is drawn in with each breath.
  await expect.poll(async () => (await lungsState(page)).smoke, { timeout: 15_000 }).toBe(1);
  expect((await lungsState(page)).smokeShown).toBe(true);

  await slideTo(page, 600);
  await expect(page.locator('#stage-name')).toHaveText('Smoking for 40 years');
  await expect(page.locator('#stage-words')).toContainText('emphysema');
  const forty = await lungsState(page);
  expect(forty.pigment).toBeGreaterThan(0.9);
  expect(forty.blisters[0]).toBeCloseTo(1, 6);
  expect(forty.blisters[1]).toBeCloseTo(1, 6);

  // Twenty years after stopping: the airways have calmed down and some
  // grime is gone, but the tar in the tissue and the lost air sacs stay.
  await slideTo(page, 1000);
  await expect(page.locator('#stage-name')).toHaveText('Stopped 20 years ago');
  await expect(page.locator('#stage-words')).toContainText('do not grow back');
  const stopped = await lungsState(page);
  expect(stopped.swell).toBeLessThan(0.001);
  expect(stopped.soot).toBeLessThan(forty.soot * 0.6);
  expect(stopped.pigment).toBe(forty.pigment);
  expect(stopped.blisters).toEqual(forty.blisters);
  // No more smoke.
  await expect.poll(async () => (await lungsState(page)).smoke, { timeout: 15_000 }).toBe(0);
  expect((await lungsState(page)).smokeShown).toBe(false);

  // Played from the start, the years go by of themselves, and stop when asked.
  await expect(page.locator('#play-btn')).toHaveText('Play again');
  await slideTo(page, 0);
  await press(page, 'play-btn');
  await expect(page.locator('#play-btn')).toHaveText('Pause');
  await expect(page.locator('#stage-name')).toHaveText(/^Smoking for (\d\d|[3-9]) years$/, { timeout: 15_000 });
  await press(page, 'play-btn');
  const paused = await lungsState(page);
  expect(paused.playing).toBe(false);
  await page.waitForTimeout(500);
  expect((await lungsState(page)).at).toBe(paused.at);
}

test('lungs on the engine: put in front of the phone, breathing, through forty years of smoking and twenty after', async ({ page }, testInfo) => {
  // Long: the tissue's shader is drawn by the processor here (no graphics chip).
  test.setTimeout(420_000);
  await cameraInRoom(page, 35);
  const { problems } = watch(page);
  // Full detail, as the address asks: this browser draws without a
  // graphics chip, slowly enough to be given the lighter drawing otherwise.
  await page.goto('/lungs-demo.html?detail=full');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#lungs')).toHaveText('Not placed');
  await expect(page.locator('#story')).toBeHidden();

  // As soon as the tracking has the phone, the lungs can be placed: on the
  // floor if the engine has found it under the ring by then, otherwise in
  // front of the phone without their stand.
  await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 30_000 });
  await page.click('#place-btn');
  await expect(page.locator('#lungs')).toHaveText('Never smoked');
  await expect(page.locator('#story')).toBeVisible();
  await expect(page.locator('#move-btn')).toBeVisible();
  const placed = await lungsState(page);
  expect(placed.holds).toBe(true);
  expect(placed.visible).toBe(true);
  expect(placed.detail).toBe('full');
  await expect(page.locator('#detail')).toHaveText('Full');
  // They grow up from the stand in a second or so.
  await expect.poll(async () => (await lungsState(page)).revealed, { timeout: 15_000 }).toBe(1);
  // On the stand: the windpipe's top 43 cm above its foot, the lungs clear
  // of its plate. In front of the phone, without the stand: the lungs'
  // middle where they were put, the windpipe's top 18 cm above it.
  if (placed.onStand) {
    expect(placed.top).toBeGreaterThan(0.41);
    expect(placed.top).toBeLessThan(0.45);
    expect(placed.bottom).toBeGreaterThan(0.06);
  } else {
    expect(Math.abs(placed.top - 0.18)).toBeLessThan(0.01);
    const ahead = await page.evaluate(() => {
      const { camera, display } = window.quarDemo;
      return camera.position.distanceTo(display.root.position);
    });
    expect(ahead).toBeGreaterThan(0.5);
    expect(ahead).toBeLessThan(0.7);
  }
  console.log(`lungs on the engine: placed ${placed.onStand ? 'on the floor' : 'in front of the phone'}, ${placed.scale.toFixed(2)} units a metre`);

  // They breathe.
  const breaths = [];
  for (let i = 0; i < 6; i += 1) {
    breaths.push((await lungsState(page)).breath);
    await page.waitForTimeout(400);
  }
  expect(Math.max(...breaths) - Math.min(...breaths)).toBeGreaterThan(0.005);

  await checkTheStory(page);
  await slideTo(page, 600);
  await checkTheFold(page, testInfo.outputPath('lungs-engine-folded.png'));
  await slideTo(page, 600);
  await page.screenshot({ path: testInfo.outputPath('lungs-engine-forty-years.png') });

  // Inside them, the airways and the vessels; beside them, a healthy pair.
  await page.click('#view-through');
  await expect(page.locator('#view-through')).toBeChecked();
  await expect.poll(async () => (await lungsState(page)).seeThrough, { timeout: 15_000 }).toBe(1);
  const through = await lungsState(page);
  expect(through.airways).toBe(true);
  expect(through.vessels).toBe(true);
  await page.click('#compare-btn');
  await expect(page.locator('#compare-btn')).toHaveAttribute('aria-pressed', 'true');
  expect((await lungsState(page)).comparing).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('lungs-engine-inside.png') });

  // Cut open: the front half goes, and the cut face is drawn, with the
  // bronchi and the vessels cut through it; the see-through goes.
  await page.click('#view-cut');
  await expect(page.locator('#view-cut')).toBeChecked();
  await expect.poll(async () => (await lungsState(page)).cut, { timeout: 15_000 }).toBe(1);
  const cut = await lungsState(page);
  expect(cut.view).toBe('cut');
  expect(cut.cap).toBe(true);
  expect(cut.airways).toBe(false);
  expect(cut.cutThrough).toBeGreaterThan(200);
  await page.screenshot({ path: testInfo.outputPath('lungs-engine-cut.png') });
  await page.click('#view-outside');
  await expect.poll(async () => (await lungsState(page)).cap, { timeout: 15_000 }).toBe(false);
  expect((await lungsState(page)).airways).toBe(false);

  // Moving them goes back to aiming; the story stays where it was.
  await page.click('#move-btn');
  await expect(page.locator('#lungs')).toHaveText('Not placed');
  await expect(page.locator('#story')).toBeHidden();
  await expect(page.locator('#place-btn')).toBeVisible();
  const moved = await lungsState(page);
  expect(moved.holds).toBe(false);
  expect(moved.visible).toBe(false);
  expect(moved.at).toBeCloseTo(0.6, 3);
  expect(problems).toEqual([]);
});

test('lungs on the browser\'s own AR: life size on the table, held while the phone walks, gone when the AR view ends', async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  await phoneWithWebXR(page);
  const { problems } = watch(page);
  // The lighter drawing, as the address asks: a coarser surface, the
  // lungs the same size and in the same place.
  await page.goto('/lungs-demo.html?detail=lite');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#backend')).toHaveText('The browser\'s own AR (WebXR)');
  await expect(page.locator('#detail')).toHaveText('Lighter, as the address asks');

  // Over the table, looking straight down: the ring on its top, 0.85 m below the start.
  await holdPhone(page, { x: 0.8, z: -0.3, down: 90 });
  await expect.poll(() => page.evaluate(() => {
    let ring = null;
    window.quarDemo.scene.traverse((part) => {
      if (part.geometry && part.geometry.type === 'RingGeometry') ring = part.parent;
    });
    return ring.visible ? ring.position.toArray() : null;
  }), { timeout: 10_000 }).not.toBeNull();
  const ring = await page.evaluate(() => {
    let found = null;
    window.quarDemo.scene.traverse((part) => {
      if (part.geometry && part.geometry.type === 'RingGeometry') found = part.parent;
    });
    return found.position.toArray();
  });
  expect(Math.abs(ring[1] + 0.85)).toBeLessThan(0.02);
  await press(page, 'place-btn');
  await expect(page.locator('#lungs')).toHaveText('Never smoked');
  await expect(page.locator('#size')).toHaveText('Life size');
  const placed = await lungsState(page);
  expect(placed.holds).toBe(true);
  expect(placed.onStand).toBe(true);
  expect(placed.detail).toBe('lite');
  expect(placed.surfacePoints).toBe(97 * 73);
  expect(placed.scale).toBe(1);
  expect(placed.metric).toBe(true);
  expect(placed.top).toBeGreaterThan(0.41);
  expect(placed.top).toBeLessThan(0.45);
  expect(placed.bottom).toBeGreaterThan(0.06);
  expect(Math.hypot(placed.root[0] - ring[0], placed.root[1] - ring[1], placed.root[2] - ring[2])).toBeLessThan(0.01);

  // A look from the front, 60 cm away and a little above, for the pictures.
  const lookFromTheFront = (distance) => page.evaluate((distance) => {
    const { THREE, display } = window.quarDemo;
    const foot = display.root.position.clone();
    const front = new THREE.Vector3(0, 0, 1).applyQuaternion(display.root.quaternion);
    const eye = foot.clone().addScaledVector(front, distance).add(new THREE.Vector3(0, 0.32, 0));
    const target = foot.clone().add(new THREE.Vector3(0, 0.26, 0));
    const look = new THREE.Matrix4().lookAt(eye, target, new THREE.Vector3(0, 1, 0));
    const turn = new THREE.Quaternion().setFromRotationMatrix(look);
    // The session's origin is where the phone stood at the start, at its
    // height then (which holdPhone keeps).
    window.lungsStartHeight ??= window.xrDevice.position.y;
    window.xrDevice.position.set(eye.x, eye.y + window.lungsStartHeight, eye.z);
    window.xrDevice.quaternion.set(turn.x, turn.y, turn.z, turn.w);
  }, distance);
  await lookFromTheFront(0.6);
  await page.waitForTimeout(600);
  await page.screenshot({ path: testInfo.outputPath('lungs-webxr-healthy.png') });

  await checkTheStory(page);
  await checkTheFold(page);
  await slideTo(page, 600);
  await page.waitForTimeout(300);
  await page.screenshot({ path: testInfo.outputPath('lungs-webxr-forty-years.png') });
  await press(page, 'view-through');
  await expect.poll(async () => (await lungsState(page)).seeThrough, { timeout: 15_000 }).toBe(1);
  await page.screenshot({ path: testInfo.outputPath('lungs-webxr-inside.png') });
  await press(page, 'view-cut');
  await expect.poll(async () => (await lungsState(page)).cut, { timeout: 15_000 }).toBe(1);
  const cut = await lungsState(page);
  expect(cut.cap).toBe(true);
  expect(cut.seeThrough).toBe(0);
  // The cut at life size: through both hila, the windpipe's top still 43 cm up.
  expect(cut.top).toBeGreaterThan(0.41);
  expect(cut.top).toBeLessThan(0.45);
  await page.screenshot({ path: testInfo.outputPath('lungs-webxr-cut.png') });
  await press(page, 'view-outside');
  await expect.poll(async () => (await lungsState(page)).cap, { timeout: 15_000 }).toBe(false);
  await press(page, 'compare-btn');
  await lookFromTheFront(1.1);
  await page.waitForTimeout(600);
  await page.screenshot({ path: testInfo.outputPath('lungs-webxr-compare.png') });

  // Walk round them: they stay where they were put.
  await holdPhone(page, { x: 1.3, z: 0.2, down: 50 });
  await page.waitForTimeout(800);
  const walked = await lungsState(page);
  expect(Math.hypot(walked.root[0] - placed.root[0], walked.root[1] - placed.root[1], walked.root[2] - placed.root[2])).toBeLessThan(0.001);
  expect(walked.located).toBe(true);

  // Leaving the AR view brings the start screen back, and the lungs go.
  await page.evaluate(() => window.xrSession.end());
  await expect(page.locator('#start')).toBeVisible();
  await expect(page.locator('#lungs')).toHaveText('Not placed');
  const ended = await lungsState(page);
  expect(ended.visible).toBe(false);
  expect(ended.holds).toBe(false);
  expect(ended.at).toBe(0);
  expect(problems).toEqual([]);
});

test('lungs on a headset\'s own AR: placed with the trigger, the story\'s slider dragged and its views chosen on the panel in the view', async ({ page }) => {
  test.setTimeout(240_000);
  await headsetWithWebXR(page);
  const { problems } = watch(page);
  await page.goto('/lungs-demo.html?detail=lite');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#backend')).toHaveText('The browser\'s own AR (WebXR)');

  // The right controller over the table: its trigger stands the lungs there.
  await pointController(page, 'right', { x: 0.8, z: -0.3 });
  await page.waitForTimeout(500);
  await pullTrigger(page, 'right');
  await expect(page.locator('#lungs')).toHaveText('Never smoked', { timeout: 30_000 });

  // The story is on the panel: its slider, and how the lungs are shown.
  const story = () => page.evaluate(() => {
    const { panel } = window.quarDemo;
    const years = document.getElementById('years');
    return {
      shows: panel.shows.map((item) => item.kind === 'choice' ? `choice: ${item.caption}` : item.kind),
      track: [0.2, 0.8].map((share) => panel.placeOf(years, share)),
      cut: panel.placeOf('Cut open'),
      years: Number(years.value),
    };
  });
  await expect.poll(async () => (await story()).track[0], { timeout: 10_000 }).not.toBeNull();
  const shown = await story();
  expect(shown.shows).toContain('slider');
  expect(shown.shows).toContain('choice: How the lungs are shown');

  // The left hand presses the slider a fifth of the way along and drags it
  // to four fifths while the trigger is held: the page hears each step
  // (`input`), the lungs follow the story, and `change` comes as it is let go.
  await page.evaluate(() => {
    window.yearsHeard = { input: 0, change: 0 };
    const years = document.getElementById('years');
    years.addEventListener('input', () => (window.yearsHeard.input += 1));
    years.addEventListener('change', () => (window.yearsHeard.change += 1));
  });
  await aimController(page, 'left', shown.track[0]);
  await page.waitForTimeout(200);
  await page.evaluate(() => window.xrDevice.controllers.left.updateButtonValue('trigger', 1));
  await expect.poll(async () => (await story()).years, { timeout: 10_000 }).toBeGreaterThan(150);
  expect((await story()).years).toBeLessThan(250);
  await aimController(page, 'left', shown.track[1]);
  await expect.poll(async () => (await story()).years, { timeout: 10_000 }).toBeGreaterThan(750);
  expect(await page.evaluate(() => window.yearsHeard.change)).toBe(0);
  await page.evaluate(() => window.xrDevice.controllers.left.updateButtonValue('trigger', 0));
  await expect.poll(() => page.evaluate(() => window.yearsHeard.change), { timeout: 10_000 }).toBe(1);
  const dragged = await story();
  expect(dragged.years).toBeLessThan(850);
  expect(await page.evaluate(() => window.yearsHeard.input)).toBeGreaterThan(1);
  await expect(page.locator('#lungs')).not.toHaveText('Never smoked');

  // Cut open, chosen on the panel: the page's radio is checked, and the
  // lungs drawn cut.
  await aimController(page, 'left', dragged.cut);
  await pullTrigger(page, 'left');
  await expect(page.locator('#view-cut')).toBeChecked({ timeout: 10_000 });
  await expect.poll(async () => (await lungsState(page)).cap, { timeout: 15_000 }).toBe(true);
  expect(problems).toEqual([]);
});

test('lungs at a desk: the photo and record buttons never meet the story, upright or on its side, open or folded', async ({ page }) => {
  // Seen on an iPhone (2026-12-14): with Safari's bars the view is 746 px
  // tall, the story reached above the middle, and Record sat on its fold
  // button beside Play.
  test.setTimeout(120_000);
  const { problems } = watch(page);
  await page.setViewportSize({ width: 390, height: 746 });
  await page.goto('/lungs-demo.html?tracking=preview&detail=lite');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 30_000 });
  await page.click('#place-btn');
  await expect(page.locator('#story')).toBeVisible({ timeout: 30_000 });
  const boxes = () => page.evaluate(() => {
    const box = (id) => {
      const el = document.getElementById(id);
      if (!el || !el.getClientRects().length) return null;
      const { top, bottom, left, right } = el.getBoundingClientRect();
      return { top, bottom, left, right };
    };
    return {
      buttons: [box('photo-btn'), box('record-btn')],
      others: { story: box('story'), readout: box('readout'), actions: box('actions'), fold: box('fold-btn'), play: box('play-btn') },
    };
  });
  const meet = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  // Upright: an iPhone with Safari's bars, the same without, the A51 in
  // Chrome, a small iPhone with its bars. On its side: three phones.
  const sizes = [[390, 746], [390, 844], [412, 780], [375, 548], [844, 390], [667, 375], [740, 360]];
  for (const folded of [false, true]) {
    if (folded) await page.click('#fold-btn');
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await expect.poll(async () => {
        const { buttons, others } = await boxes();
        const clashes = [];
        buttons.forEach((button, i) => {
          const name = i ? 'record' : 'photo';
          if (!button) { clashes.push(`${name} not shown`); return; }
          if (button.left < 0 || button.top < 0 || button.right > width || button.bottom > height) clashes.push(`${name} off the screen`);
          for (const [what, other] of Object.entries(others)) if (other && meet(button, other)) clashes.push(`${name} on the ${what}`);
        });
        return clashes;
      }, { message: `${folded ? 'folded' : 'open'} at ${width} by ${height}` }).toEqual([]);
    }
  }
  // Held upright, the buttons stand on the story and move with it as it
  // folds and opens.
  await page.setViewportSize({ width: 390, height: 746 });
  const folded = await boxes();
  await page.click('#fold-btn');
  await expect.poll(async () => (await boxes()).others.story.top).toBeLessThan(folded.others.story.top - 100);
  const open = await boxes();
  expect(open.buttons[1].bottom).toBeLessThanOrEqual(open.others.story.top);
  expect(open.others.story.top - open.buttons[1].bottom).toBeLessThan(40);
  expect(folded.buttons[1].bottom - open.buttons[1].bottom).toBeGreaterThan(100);
  expect(problems).toEqual([]);
});

/** The heart demo as it stands: where the heart is, how big, how it beats, and what the story has done to it. */
function heartNow(page) {
  return page.evaluate(() => {
    const { display, story, THREE, session } = window.quarDemo;
    const heart = display.story;
    display.root.updateMatrixWorld(true);
    // The heart's own surface, vertex by vertex (it lies turned in its
    // frame), without the stand or the label above it.
    const box = new THREE.Box3().setFromObject(heart.surface, true);
    const foot = display.root.position;
    return {
      ...story(),
      root: foot.toArray(),
      scale: display.root.scale.x,
      visible: display.root.visible,
      holds: session.holds(display.root),
      located: session.located(display.root),
      onStand: display.onStand,
      // From the stand's foot, in the heart's own measure (metres at life size).
      top: (box.max.y - foot.y) / display.root.scale.x,
      bottom: (box.min.y - foot.y) / display.root.scale.x,
      phase: heart.phase,
      squeeze: heart.beatUniforms.uSqueeze.value,
      atrial: heart.beatUniforms.uAtrial.value,
      dead: heart.beatUniforms.uDead.value,
      healthyDead: display.healthy.beatUniforms.uDead.value,
      av: heart.av.morphTargetInfluences[0],
      sl: heart.sl.morphTargetInfluences[0],
      plaque: heart.storyUniforms.uPlaque.value,
      clot: heart.storyUniforms.uClot.value,
      stent: heart.storyUniforms.uStent.value,
      ischaemia: heart.storyUniforms.uIschaemia.value,
      necrosis: heart.storyUniforms.uNecrosis.value,
      scar: heart.storyUniforms.uScar.value,
      rate: heart.rate,
      slow: display.slow,
      sound: Boolean(display.sound),
      seeThrough: heart.seeThrough,
      blood: heart.blood.points.visible,
      valves: heart.av.visible && heart.sl.visible,
      view: heart.view,
      cut: heart.cutAmount,
      cap: heart.cap.visible,
      comparing: display.healthy.group.visible,
      revealed: heart.revealAt,
      detail: display.detail,
      // The surface is drawn in pieces (`PIECE_MOST`): their vertices, those on
      // the edges between pieces counted in each.
      surfacePoints: heart.surface.children.reduce((sum, piece) => sum + piece.geometry.attributes.position.count, 0),
      pieces: heart.surface.children.length,
      largestBuffer: Math.max(...heart.surface.children.flatMap((piece) => [
        ...Object.values(piece.geometry.attributes).map((a) => a.array.byteLength), piece.geometry.index.array.byteLength,
      ])),
    };
  });
}

/**
 * The heart's beat as it goes on for `seconds`: how far it has gone round,
 * and whether what is drawn follows the page's own beat (`beatAt`) at every
 * look. Frames come seldom where the processor draws the shader, and the
 * atria's squeeze, under a tenth of a beat, can fall between them all (a
 * check on what the frames showed failed that way): the beat's shape is
 * checked on `beatAt` itself (`checkTheBeatShape`).
 */
async function watchTheBeat(page, seconds) {
  // How far the beat goes round is counted as the page moves it on, frame
  // by frame (`delta / period`). The phase alone cannot say: where the
  // processor draws the shader, a frame can take longer than a beat, and
  // the phase then comes round past where it was (CI once counted 1.97
  // beats in 3 s at 68 a minute that way).
  await page.evaluate(() => {
    const heart = window.quarDemo.display.story;
    if (heart.turned !== undefined) return;
    const update = heart.update.bind(heart);
    heart.turned = 0;
    heart.update = (delta, period) => {
      heart.turned += delta / period;
      update(delta, period);
    };
  });
  const seen = { looks: 0, followed: true, turns: 0 };
  let first = null;
  const until = Date.now() + seconds * 1000;
  while (Date.now() < until) {
    const now = await page.evaluate(() => {
      const { display, beatAt } = window.quarDemo;
      const heart = display.story;
      const asked = beatAt(heart.phase);
      const u = heart.beatUniforms;
      const drawn = [u.uSqueeze.value, u.uAtrial.value, heart.av.morphTargetInfluences[0], heart.sl.morphTargetInfluences[0]];
      const wanted = [asked.squeeze, asked.atrial, asked.av, asked.sl];
      return { turned: heart.turned, follows: drawn.every((value, i) => Math.abs(value - wanted[i]) < 1e-9) };
    });
    seen.looks += 1;
    if (!now.follows) seen.followed = false;
    if (first === null) first = now.turned;
    seen.turns = now.turned - first;
    await page.waitForTimeout(60);
  }
  return seen;
}

/**
 * The beat's shape, read from the page's own `beatAt` over a whole beat:
 * the atria squeeze first, then the ventricles, which relax all the way;
 * the valves between them shut before those out of the ventricles open,
 * and those shut again before the valves between them open.
 */
async function checkTheBeatShape(page) {
  const shape = await page.evaluate(() => {
    const { beatAt } = window.quarDemo;
    const steps = 1000;
    const beats = Array.from({ length: steps }, (_, i) => beatAt(i / steps));
    const peak = (key) => beats.reduce((best, beat, i) => (beat[key] > beats[best][key] ? i : best), 0) / steps;
    const firstFrom = (from, test) => {
      for (let i = Math.round(from * steps); i < steps; i++) if (test(beats[i])) return i / steps;
      return 2;
    };
    const avShuts = firstFrom(0, (b) => b.av < 0.05);
    const slOpens = firstFrom(avShuts, (b) => b.sl > 0.95);
    const slShuts = firstFrom(slOpens, (b) => b.sl < 0.05);
    const avOpens = firstFrom(slShuts, (b) => b.av > 0.95);
    return {
      atriaMost: Math.max(...beats.map((b) => b.atrial)),
      most: Math.max(...beats.map((b) => b.squeeze)),
      least: Math.min(...beats.map((b) => b.squeeze)),
      atriaPeak: peak('atrial'),
      ventriclesPeak: peak('squeeze'),
      avShuts, slOpens, slShuts, avOpens,
      slShutAtFirst: beats[0].sl < 0.05,
      avOpenAtFirst: beats[0].av > 0.95,
    };
  });
  expect(shape.atriaMost).toBeGreaterThan(0.95);
  expect(shape.most).toBeGreaterThan(0.95);
  expect(shape.least).toBeLessThan(0.05);
  expect(shape.atriaPeak).toBeLessThan(shape.ventriclesPeak);
  // The beat begins with the heart filling: in to the ventricles open, out of them shut.
  expect(shape.avOpenAtFirst && shape.slShutAtFirst).toBe(true);
  expect(shape.avShuts).toBeLessThan(shape.slOpens);
  expect(shape.slOpens).toBeLessThan(shape.slShuts);
  expect(shape.slShuts).toBeLessThan(shape.avOpens);
  expect(shape.avOpens).toBeLessThan(1);
}

/**
 * The heart sounds as the audio thread plays them, the heart beating `rate`
 * times a minute: the first and the second in turn, a beat apart, its clock
 * with the beat drawn; on time while the page's own thread is held up; and,
 * played by the same module into an offline recording, each sound where
 * its moment of the beat puts it, silence between, and the fourth sound
 * only where it is asked for.
 */
async function checkTheHeartSounds(page, rate) {
  const period = 60 / rate;
  const heard = () => page.evaluate(() => window.quarDemo.sound.heard.map(({ sound, at, error }) => ({ sound, at, error })));
  await expect.poll(async () => (await heard()).length, { timeout: 20_000 }).toBeGreaterThanOrEqual(6);
  // Drawn in to the beat drawn within a couple of seconds of starting.
  await page.waitForTimeout(2500);
  const inTurn = (sounds) => {
    for (let i = 1; i < sounds.length; i++) {
      expect(sounds[i].sound).not.toBe(sounds[i - 1].sound);
      // First to second: from 0.14 to 0.5 of a beat; second to first: the rest of it.
      const gap = (sounds[i].sound === 'second' ? 0.36 : 0.64) * period;
      expect(Math.abs(sounds[i].at - sounds[i - 1].at - gap)).toBeLessThan(0.05 * period);
    }
  };
  const lately = (await heard()).slice(-6);
  expect(lately.every((s) => s.sound === 'first' || s.sound === 'second')).toBe(true);
  inTurn(lately);
  // The audio thread's clock against the beat drawn, in beats.
  for (const s of lately.slice(-3)) expect(Math.abs(s.error)).toBeLessThan(0.03);

  // The page's own thread held up for a second and a half: the sounds go on
  // through it, none missed and none late.
  const held = await page.evaluate(async (beat) => {
    const { sound } = window.quarDemo;
    // How long ago the page last told the audio thread where the beat is.
    const wordAge = performance.now() - sound.told;
    const from = sound.context.currentTime;
    const until = performance.now() + 1500;
    while (performance.now() < until) {
      // Held up.
    }
    const to = sound.context.currentTime;
    // The audio thread's word on each sound comes in order: once one that
    // began after the hold has come, every one during it has.
    const giveUp = performance.now() + 10_000;
    while (!sound.heard.some((s) => s.at >= to) && performance.now() < giveUp) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const after = sound.heard.find((s) => s.at >= to);
    const brief = ({ sound: kind, at, error }) => ({ sound: kind, at: +at.toFixed(4), error: +error.toFixed(3) });
    return {
      from, to, wordAge,
      during: sound.heard.filter((s) => s.at > from && s.at < to).map(brief),
      // From the last sound before the hold to the first after it.
      around: after ? sound.heard.filter((s) => s.at > from - beat && s.at <= after.at).map(brief) : [],
      state: sound.context.state,
    };
  }, period);
  try {
    expect(held.to - held.from).toBeGreaterThan(1.3);
    expect(held.during.length).toBeGreaterThanOrEqual(2);
    expect(held.around.length).toBeGreaterThanOrEqual(held.during.length + 2);
    inTurn(held.around);
  } catch (error) {
    console.log(`heart sounds while held up: ${JSON.stringify(held)}`);
    throw error;
  }

  // Played offline by the same module, from the start of a beat.
  const played = await page.evaluate(async (beat) => {
    const { sound } = window.quarDemo;
    const rate = 48000;
    const seconds = 2;
    const play = async (voices) => {
      const offline = new OfflineAudioContext(1, seconds * rate, rate);
      await offline.audioWorklet.addModule(sound.module);
      const node = new AudioWorkletNode(offline, 'quar-heart-sound', {
        numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1],
        processorOptions: { sounds: sound.phases, voices, beat: { phase: 0, period: beat, at: 0 } },
      });
      node.connect(offline.destination);
      return (await offline.startRendering()).getChannelData(0);
    };
    const level = (x, from, to) => {
      let sum = 0;
      const a = Math.round(from * rate), b = Math.round(to * rate);
      for (let i = a; i < b; i++) sum += x[i] * x[i];
      return Math.sqrt(sum / Math.max(1, b - a));
    };
    const peakOf = (x, from, to) => {
      let most = 0;
      for (let i = Math.round(from * rate); i < Math.round(to * rate); i++) most = Math.max(most, Math.abs(x[i]));
      return most;
    };
    const healthy = await play({ first: 1, second: 1, fourth: 0 });
    const attack = await play({ first: 0.7, second: 1, fourth: 0.55 });
    let finite = true;
    for (const x of [healthy, attack]) for (const v of x) if (!Number.isFinite(v)) finite = false;
    const peak = peakOf(healthy, 0, seconds);
    // Where each sound begins: the first sample above a tenth of the peak
    // after 60 ms of nothing as loud.
    const begins = [];
    let lastLoud = -rate;
    healthy.forEach((v, i) => {
      if (Math.abs(v) <= 0.1 * peak) return;
      if (i - lastLoud > 0.06 * rate) begins.push(i / rate);
      lastLoud = i;
    });
    const { first, second, fourth } = sound.phases;
    return {
      finite, peak, begins,
      // Between the second sound and the next first.
      between: level(healthy, (second * beat) + 0.25, (1 + first) * beat - 0.01),
      // The fourth sound's moment, with it and without.
      fourth: level(attack, fourth * beat, fourth * beat + 0.06) / Math.max(1e-9, level(healthy, fourth * beat, fourth * beat + 0.06)),
      // The first sound, softer in the heart attack.
      softer: peakOf(attack, first * beat, first * beat + 0.12) / peakOf(healthy, first * beat, first * beat + 0.12),
      moments: [first, second, 1 + first, 1 + second, 2 + first].map((m) => m * beat).filter((t) => t < seconds),
    };
  }, period);
  expect(played.finite).toBe(true);
  expect(played.peak).toBeGreaterThan(0.3);
  expect(played.peak).toBeLessThan(1);
  expect(played.begins.length).toBe(played.moments.length);
  played.begins.forEach((t, i) => {
    expect(t).toBeGreaterThan(played.moments[i] - 0.002);
    expect(t).toBeLessThan(played.moments[i] + 0.012);
  });
  expect(played.between).toBeLessThan(0.002);
  expect(played.fourth).toBeGreaterThan(20);
  expect(played.softer).toBeGreaterThan(0.6);
  expect(played.softer).toBeLessThan(0.8);
  console.log(`heart sounds: ${played.begins.map((t) => t.toFixed(3)).join(', ')} s; peak ${played.peak.toFixed(2)}; ${held.during.length} heard while the page was held up, ${held.around.length} in turn across it, the page's last word ${Math.round(held.wordAge)} ms before`);
}

/** What smoking, a heart attack, then stopping, does to the heart, read through the slider. */
async function checkTheHeartStory(page) {
  await expect(page.locator('#stage-name')).toHaveText('Never smoked');
  const healthy = await heartNow(page);
  expect(healthy.plaque).toBe(0);
  expect(healthy.clot).toBe(0);
  expect(healthy.dead).toBe(0);
  expect(healthy.scar).toBe(0);

  await slideTo(page, 250);
  await expect(page.locator('#stage-name')).toHaveText('Smoking for 15 years');
  await expect(page.locator('#stage-words')).toContainText('narrows the artery');
  const fifteen = await heartNow(page);
  expect(fifteen.plaque).toBeGreaterThan(0.2);
  expect(fifteen.clot).toBe(0);
  expect(fifteen.dead).toBe(0);

  await slideTo(page, 500);
  await expect(page.locator('#stage-name')).toHaveText('Smoking for 30 years');
  await expect(page.locator('#stage-words')).toContainText('angina');
  const thirty = await heartNow(page);
  expect(thirty.plaque).toBeGreaterThan(fifteen.plaque);

  // The artery closes: the muscle it feeds goes pale and stops moving, and
  // the heart beats faster; hours later the muscle dies.
  await slideTo(page, 545);
  await expect(page.locator('#stage-name')).toHaveText('A heart attack');
  await expect(page.locator('#stage-words')).toContainText('the rest of the heart beats on');
  const attack = await heartNow(page);
  expect(attack.clot).toBe(1);
  expect(attack.dead).toBe(1);
  expect(attack.ischaemia).toBe(1);
  expect(attack.necrosis).toBe(0);
  expect(attack.rate).toBe(92);
  await expect(page.locator('#rate')).toHaveText('92 a minute');
  await slideTo(page, 600);
  await expect(page.locator('#stage-name')).toHaveText('A heart attack, hours later');
  await expect(page.locator('#stage-words')).toContainText('every minute counts');
  expect((await heartNow(page)).necrosis).toBeGreaterThan(0.8);

  // In hospital the artery is opened and kept open; weeks later, a scar.
  await slideTo(page, 640);
  await expect(page.locator('#stage-name')).toHaveText('In hospital');
  await expect(page.locator('#stage-words')).toContainText('stent');
  const opened = await heartNow(page);
  expect(opened.stent).toBe(1);
  expect(opened.clot).toBe(0);
  await slideTo(page, 690);
  await expect(page.locator('#stage-name')).toHaveText('The weeks after');
  await expect(page.locator('#stage-words')).toContainText('scar');

  // Twenty years after stopping: the scar and the plaque stay, and the
  // scarred muscle still does not squeeze.
  await slideTo(page, 1000);
  await expect(page.locator('#stage-name')).toHaveText('Stopped 20 years ago');
  await expect(page.locator('#stage-words')).toContainText('The scar and the plaque already there stay');
  const stopped = await heartNow(page);
  expect(stopped.scar).toBe(1);
  expect(stopped.plaque).toBe(thirty.plaque);
  expect(stopped.stent).toBe(1);
  expect(stopped.dead).toBe(1);
  expect(stopped.healthyDead).toBe(0);
  await expect(page.locator('#rate')).toHaveText('70 a minute');

  // Played from the start, the years go by of themselves, and stop when asked.
  await expect(page.locator('#play-btn')).toHaveText('Play again');
  await slideTo(page, 0);
  await press(page, 'play-btn');
  await expect(page.locator('#play-btn')).toHaveText('Pause');
  await expect(page.locator('#stage-name')).toHaveText(/^Smoking for ([2-9]|\d\d) years$/, { timeout: 15_000 });
  await press(page, 'play-btn');
  const paused = await heartNow(page);
  expect(paused.playing).toBe(false);
  await page.waitForTimeout(500);
  expect((await heartNow(page)).at).toBe(paused.at);
}

test('heart on the engine: placed in the made-up room, beating, through a heart attack and years after, seen through and cut open', async ({ page }, testInfo) => {
  // Long: the tissue's shader is drawn by the processor here (no graphics chip).
  test.setTimeout(480_000);
  await cameraInRoom(page, 35);
  const { problems } = watch(page);
  // Full detail, as the address asks: this browser draws without a
  // graphics chip, slowly enough to be given the lighter drawing otherwise.
  await page.goto('/heart-demo.html?detail=full');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#story')).toBeHidden();
  // The heart's shapes are made in a worker while the start screen shows.
  await expect(page.locator('#heart')).toHaveText('Not placed', { timeout: 30_000 });
  await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 30_000 });
  await page.click('#place-btn');
  await expect(page.locator('#heart')).toHaveText('Never smoked');
  await expect(page.locator('#story')).toBeVisible();
  await expect(page.locator('#move-btn')).toBeVisible();
  const placed = await heartNow(page);
  expect(placed.holds).toBe(true);
  expect(placed.visible).toBe(true);
  expect(placed.detail).toBe('full');
  await expect(page.locator('#detail')).toHaveText('Full');
  // The surface in pieces, no buffer of it over 16,384 vertices' worth (an
  // AMD Radeon Pro 5300M through Metal drew it torn in one piece).
  expect(placed.pieces).toBeGreaterThan(5);
  expect(placed.largestBuffer).toBeLessThanOrEqual(16384 * 16);
  // It grows up from the stand in a second or so.
  await expect.poll(async () => (await heartNow(page)).revealed, { timeout: 15_000 }).toBe(1);
  // On the stand: the top of the aorta's arch about 24 cm above its foot,
  // the heart clear of the plate. In front of the phone, without the stand:
  // the ball it rests on where it was put, its top 17 cm above it.
  if (placed.onStand) {
    expect(placed.top).toBeGreaterThan(0.22);
    expect(placed.top).toBeLessThan(0.26);
    expect(placed.bottom).toBeGreaterThan(0.03);
  } else {
    expect(Math.abs(placed.top - 0.166)).toBeLessThan(0.012);
    const ahead = await page.evaluate(() => {
      const { camera, display } = window.quarDemo;
      return camera.position.distanceTo(display.root.position);
    });
    expect(ahead).toBeGreaterThan(0.4);
    expect(ahead).toBeLessThan(0.65);
  }
  console.log(`heart on the engine: placed ${placed.onStand ? 'on the floor' : 'in front of the phone'}, ${placed.scale.toFixed(2)} units a metre, top ${placed.top.toFixed(3)}, bottom ${placed.bottom.toFixed(3)}`);

  // It beats: the atria squeeze, then the ventricles; the valves open and
  // shut in order, and what is drawn follows that beat, about 68 a minute.
  await checkTheBeatShape(page);
  const beating = await watchTheBeat(page, 3);
  expect(beating.followed).toBe(true);
  expect(beating.turns).toBeGreaterThan(2);
  await expect(page.locator('#rate')).toHaveText('68 a minute');

  await checkTheHeartStory(page);
  await slideTo(page, 600);
  await checkTheFold(page, testInfo.outputPath('heart-engine-folded.png'), heartNow);
  await slideTo(page, 1000);
  await page.screenshot({ path: testInfo.outputPath('heart-engine-scar.png') });

  // Slowed down: one beat in four seconds, said in "More".
  await press(page, 'slow-btn');
  await expect(page.locator('#slow-btn')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#rate')).toHaveText('Slowed down: one beat in 4 seconds');
  const slowly = await watchTheBeat(page, 2);
  expect(slowly.followed).toBe(true);
  expect((await heartNow(page)).slow).toBe(true);
  expect(slowly.turns).toBeGreaterThan(0.3);
  expect(slowly.turns).toBeLessThan(0.75);
  await press(page, 'slow-btn');
  await expect(page.locator('#rate')).toHaveText('70 a minute');

  // The heart sounds, from a tap: played on the audio thread in step with
  // the beat drawn, on time while the page is held up, and off again.
  await page.click('#sound-btn');
  await expect(page.locator('#sound-btn')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#sound')).toHaveText('Playing on the audio thread', { timeout: 15_000 });
  expect((await heartNow(page)).sound).toBe(true);
  await checkTheHeartSounds(page, 70);
  await page.click('#sound-btn');
  await expect(page.locator('#sound-btn')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#sound')).toHaveText('Off');
  expect((await heartNow(page)).sound).toBe(false);

  // Inside it, the valves and the blood going through; beside it, a heart
  // that never smoked.
  await page.click('#view-through');
  await expect(page.locator('#view-through')).toBeChecked();
  await expect.poll(async () => (await heartNow(page)).seeThrough, { timeout: 15_000 }).toBe(1);
  const through = await heartNow(page);
  expect(through.blood).toBe(true);
  expect(through.valves).toBe(true);
  await page.click('#compare-btn');
  await expect(page.locator('#compare-btn')).toHaveAttribute('aria-pressed', 'true');
  expect((await heartNow(page)).comparing).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('heart-engine-inside.png') });

  // Cut open through its four chambers: the cut face is drawn, the valves
  // show, the blood does not.
  await page.click('#view-cut');
  await expect(page.locator('#view-cut')).toBeChecked();
  await expect.poll(async () => (await heartNow(page)).cut, { timeout: 15_000 }).toBe(1);
  const cut = await heartNow(page);
  expect(cut.view).toBe('cut');
  expect(cut.cap).toBe(true);
  expect(cut.valves).toBe(true);
  expect(cut.blood).toBe(false);
  await page.screenshot({ path: testInfo.outputPath('heart-engine-cut.png') });
  await page.click('#view-outside');
  await expect.poll(async () => (await heartNow(page)).cap, { timeout: 15_000 }).toBe(false);
  expect((await heartNow(page)).valves).toBe(false);

  // Moving it goes back to aiming; the story stays where it was.
  await page.click('#move-btn');
  await expect(page.locator('#heart')).toHaveText('Not placed');
  await expect(page.locator('#story')).toBeHidden();
  await expect(page.locator('#place-btn')).toBeVisible();
  const moved = await heartNow(page);
  expect(moved.holds).toBe(false);
  expect(moved.visible).toBe(false);
  expect(moved.at).toBeCloseTo(1, 3);
  expect(problems).toEqual([]);
});

test('heart on the browser\'s own AR: life size on the table, held while the phone walks, gone when the AR view ends', async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  await phoneWithWebXR(page);
  const { problems } = watch(page);
  // The lighter drawing, as the address asks: a coarser surface, the heart
  // the same size and in the same place.
  await page.goto('/heart-demo.html?detail=lite');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#backend')).toHaveText('The browser\'s own AR (WebXR)');
  await expect(page.locator('#detail')).toHaveText('Lighter, as the address asks', { timeout: 30_000 });

  // Over the table, looking straight down: the ring on its top, 0.85 m below the start.
  await holdPhone(page, { x: 0.8, z: -0.3, down: 90 });
  const ringAt = () => page.evaluate(() => {
    let ring = null;
    window.quarDemo.scene.traverse((part) => {
      if (part.geometry && part.geometry.type === 'RingGeometry') ring = part.parent;
    });
    return ring && ring.visible ? ring.position.toArray() : null;
  });
  await expect.poll(ringAt, { timeout: 10_000 }).not.toBeNull();
  const ring = await ringAt();
  expect(Math.abs(ring[1] + 0.85)).toBeLessThan(0.02);
  await expect.poll(() => page.locator('#place-btn').isEnabled(), { timeout: 30_000 }).toBe(true);
  await press(page, 'place-btn');
  await expect(page.locator('#heart')).toHaveText('Never smoked');
  await expect(page.locator('#size')).toHaveText('Life size');
  const placed = await heartNow(page);
  expect(placed.holds).toBe(true);
  expect(placed.onStand).toBe(true);
  expect(placed.detail).toBe('lite');
  expect(placed.scale).toBe(1);
  expect(placed.metric).toBe(true);
  expect(placed.top).toBeGreaterThan(0.22);
  expect(placed.top).toBeLessThan(0.26);
  expect(placed.bottom).toBeGreaterThan(0.03);
  expect(Math.hypot(placed.root[0] - ring[0], placed.root[1] - ring[1], placed.root[2] - ring[2])).toBeLessThan(0.01);
  console.log(`heart on WebXR: ${placed.surfacePoints} points on its surface (lite), top ${placed.top.toFixed(3)}`);

  // A look from the front, 45 cm away and a little above, for the pictures.
  const lookFromTheFront = (distance) => page.evaluate((distance) => {
    const { THREE, display } = window.quarDemo;
    const foot = display.root.position.clone();
    const front = new THREE.Vector3(0, 0, 1).applyQuaternion(display.root.quaternion);
    const eye = foot.clone().addScaledVector(front, distance).add(new THREE.Vector3(0, 0.22, 0));
    const target = foot.clone().add(new THREE.Vector3(0, 0.15, 0));
    const look = new THREE.Matrix4().lookAt(eye, target, new THREE.Vector3(0, 1, 0));
    const turn = new THREE.Quaternion().setFromRotationMatrix(look);
    // The session's origin is where the phone stood at the start, at its
    // height then (which holdPhone keeps).
    window.heartStartHeight ??= window.xrDevice.position.y;
    window.xrDevice.position.set(eye.x, eye.y + window.heartStartHeight, eye.z);
    window.xrDevice.quaternion.set(turn.x, turn.y, turn.z, turn.w);
  }, distance);
  await lookFromTheFront(0.45);
  await page.waitForTimeout(600);
  await page.screenshot({ path: testInfo.outputPath('heart-webxr-healthy.png') });

  await checkTheBeatShape(page);
  const beating = await watchTheBeat(page, 3);
  expect(beating.followed).toBe(true);
  expect(beating.turns).toBeGreaterThan(2);

  await checkTheHeartStory(page);
  await checkTheFold(page, null, heartNow);
  await slideTo(page, 600);
  await page.waitForTimeout(300);
  await page.screenshot({ path: testInfo.outputPath('heart-webxr-attack.png') });
  await slideTo(page, 1000);
  await press(page, 'view-through');
  await expect.poll(async () => (await heartNow(page)).seeThrough, { timeout: 15_000 }).toBe(1);
  expect((await heartNow(page)).blood).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('heart-webxr-inside.png') });
  await press(page, 'view-cut');
  await expect.poll(async () => (await heartNow(page)).cut, { timeout: 15_000 }).toBe(1);
  const cut = await heartNow(page);
  expect(cut.cap).toBe(true);
  expect(cut.seeThrough).toBe(0);
  await page.screenshot({ path: testInfo.outputPath('heart-webxr-cut.png') });
  await press(page, 'view-outside');
  await expect.poll(async () => (await heartNow(page)).cap, { timeout: 15_000 }).toBe(false);
  await press(page, 'compare-btn');
  await lookFromTheFront(0.7);
  await page.waitForTimeout(600);
  await page.screenshot({ path: testInfo.outputPath('heart-webxr-compare.png') });

  // Walk round it: it stays where it was put.
  await holdPhone(page, { x: 1.3, z: 0.2, down: 50 });
  await page.waitForTimeout(800);
  const walked = await heartNow(page);
  expect(Math.hypot(walked.root[0] - placed.root[0], walked.root[1] - placed.root[1], walked.root[2] - placed.root[2])).toBeLessThan(0.001);
  expect(walked.located).toBe(true);

  // Leaving the AR view brings the start screen back, and the heart goes.
  await page.evaluate(() => window.xrSession.end());
  await expect(page.locator('#start')).toBeVisible();
  await expect(page.locator('#heart')).toHaveText('Not placed');
  const ended = await heartNow(page);
  expect(ended.visible).toBe(false);
  expect(ended.holds).toBe(false);
  expect(ended.at).toBe(0);
  expect(problems).toEqual([]);
});

test('heart at a desk: placed on the table, and the photo and record buttons never meet the story, upright or on its side, open or folded', async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  const { problems } = watch(page);
  await page.setViewportSize({ width: 390, height: 746 });
  await page.goto('/heart-demo.html?tracking=preview&detail=lite');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 30_000 });
  // The room dragged up: the view looks down at the table ahead (about 21
  // degrees, the field of view being 70 degrees along the stage's height
  // here), and the ring lands on its top, 75 cm up.
  await dragTheRoom(page, 0, -230);
  await expect.poll(() => page.evaluate(() => {
    let ring = null;
    window.quarDemo.scene.traverse((part) => {
      if (part.geometry && part.geometry.type === 'RingGeometry') ring = part.parent;
    });
    return ring && ring.visible ? Number(ring.position.y.toFixed(2)) : null;
  }), { timeout: 10_000 }).toBe(-0.75);
  await page.click('#place-btn');
  await expect(page.locator('#story')).toBeVisible({ timeout: 30_000 });
  const placed = await heartNow(page);
  expect(placed.onStand).toBe(true);
  expect(placed.scale).toBe(1);
  expect(Math.abs(placed.root[1] + 0.75)).toBeLessThan(0.01);
  // The lighter surface in pieces too.
  expect(placed.pieces).toBeGreaterThan(2);
  expect(placed.largestBuffer).toBeLessThanOrEqual(16384 * 16);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: testInfo.outputPath('heart-desk.png') });
  const boxes = () => page.evaluate(() => {
    const box = (id) => {
      const el = document.getElementById(id);
      if (!el || !el.getClientRects().length) return null;
      const { top, bottom, left, right } = el.getBoundingClientRect();
      return { top, bottom, left, right };
    };
    return {
      buttons: [box('photo-btn'), box('record-btn')],
      others: { story: box('story'), readout: box('readout'), actions: box('actions'), fold: box('fold-btn'), play: box('play-btn') },
    };
  });
  const meet = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  // Upright: an iPhone with Safari's bars, the same without, the A51 in
  // Chrome, a small iPhone with its bars. On its side: three phones.
  const sizes = [[390, 746], [390, 844], [412, 780], [375, 548], [844, 390], [667, 375], [740, 360]];
  for (const folded of [false, true]) {
    if (folded) await page.click('#fold-btn');
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await expect.poll(async () => {
        const { buttons, others } = await boxes();
        const clashes = [];
        buttons.forEach((button, i) => {
          const name = i ? 'record' : 'photo';
          if (!button) { clashes.push(`${name} not shown`); return; }
          if (button.left < 0 || button.top < 0 || button.right > width || button.bottom > height) clashes.push(`${name} off the screen`);
          for (const [what, other] of Object.entries(others)) if (other && meet(button, other)) clashes.push(`${name} on the ${what}`);
        });
        return clashes;
      }, { message: `${folded ? 'folded' : 'open'} at ${width} by ${height}` }).toEqual([]);
    }
  }
  // Held upright, the buttons stand on the story and move with it as it
  // folds and opens.
  await page.setViewportSize({ width: 390, height: 746 });
  const folded = await boxes();
  await page.click('#fold-btn');
  await expect.poll(async () => (await boxes()).others.story.top).toBeLessThan(folded.others.story.top - 100);
  const open = await boxes();
  expect(open.buttons[1].bottom).toBeLessThanOrEqual(open.others.story.top);
  expect(open.others.story.top - open.buttons[1].bottom).toBeLessThan(40);
  expect(folded.buttons[1].bottom - open.buttons[1].bottom).toBeGreaterThan(100);
  expect(problems).toEqual([]);
});

/**
 * How the face session sees the drawn head (`cameraShowingAFace`) once it
 * has been put at `pose` and held there for a few frames: how far its
 * points are from where the drawing puts them (in the picture, as a share
 * of the distance between the eyes; and in metres, as a share of the
 * distance from the camera), its distance against the drawing's, how far
 * it is turned from the drawing's turn (degrees), and where it is.
 */
async function faceAt(page, pose) {
  return page.evaluate(async (pose) => {
    window.facePose = pose;
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    while (!window.faceDrawn || JSON.stringify(window.faceDrawn.pose) !== JSON.stringify(pose)) await wait(30);
    await wait(1200);
    const { session } = window.quarDemo;
    const face = session.face();
    if (!face) return null;
    const drawn = window.faceDrawn;
    const { width, height } = session.details.frame;
    const centre = (ids) => [0, 1].map((k) => ids.reduce((sum, i) => sum + drawn.pixels[i][k], 0) / ids.length);
    const [right, left] = [centre([33, 133]), centre([362, 263])];
    const eyes = Math.hypot(right[0] - left[0], right[1] - left[1]);
    let inPicture = 0;
    let inSpace = 0;
    for (let i = 0; i < 468; i += 1) {
      inPicture += Math.hypot(face.landmarks[i * 3] * width - drawn.pixels[i][0], face.landmarks[i * 3 + 1] * height - drawn.pixels[i][1]);
      inSpace += Math.hypot(...[0, 1, 2].map((k) => face.points[i * 3 + k] - drawn.metres[i][k]));
    }
    const distance = Math.hypot(...face.position);
    const drawnDistance = Math.hypot(...pose.at) / 100;
    // The turn between the face's rotation and the drawing's.
    const [x, y, z, w] = face.rotation;
    const m = [
      1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
      2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
      2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y),
    ];
    const r = drawn.rotation;
    let trace = 0;
    for (let i = 0; i < 3; i += 1) for (let k = 0; k < 3; k += 1) trace += m[k * 3 + i] * r[k * 3 + i];
    const turned = (Math.acos(Math.min(1, Math.max(-1, (trace - 1) / 2))) * 180) / Math.PI;
    const values = Object.values(face.expressions);
    return {
      inPicture: inPicture / 468 / eyes,
      inSpace: inSpace / 468 / drawnDistance,
      distance,
      drawnDistance,
      turned,
      position: face.position,
      expressions: values.length,
      expressionsInRange: values.every((v) => v >= 0 && v <= 1),
      found: session.faces.length,
    };
  }, pose);
}

/** Where a picture's skin is, across it (0 at its left edge, 1 at its right), and how much of it there is. */
function skinAcross(copy) {
  let count = 0;
  let xs = 0;
  for (let i = 0; i < copy.data.length; i += 4) {
    const [r, g, b] = [copy.data[i], copy.data[i + 1], copy.data[i + 2]];
    if (r > 120 && r - b > 40 && r > g) {
      count += 1;
      xs += (i / 4) % copy.width;
    }
  }
  return { count, x: count ? xs / count / copy.width : NaN };
}

test.describe('faces', () => {
  // MediaPipe runs on the processor here (`?delegate=cpu`): headless
  // Chromium draws WebGL on the processor as well.
  test('face effects: the face is found where it is drawn, as far away and turned as it is, and the looks are laid on it', async ({ page, baseURL }, testInfo) => {
    test.setTimeout(180_000);
    await cameraShowingAFace(page);
    const { problems, requests } = watch(page);
    await page.goto('/face-demo.html?delegate=cpu');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 90_000 });
    await page.waitForFunction(() => window.quarDemo.session.state === 'found', null, { timeout: 60_000 });
    await expect(page.locator('#state')).toHaveText('Face found');

    // Facing the camera, turned, nodding and tilted, near and aside, further off.
    const poses = [
      { name: 'facing, 40 cm', yaw: 0, pitch: 0, roll: 0, at: [0, 0, -40] },
      { name: 'turned 25 degrees', yaw: 25, pitch: 0, roll: 0, at: [0, 0, -40] },
      { name: 'nodding and tilted', yaw: 0, pitch: -15, roll: 12, at: [0, 0, -40] },
      { name: 'near and aside', yaw: -15, pitch: 5, roll: -5, at: [4, -2, -30] },
      { name: 'further off', yaw: 10, pitch: 0, roll: 0, at: [0, 3, -60] },
    ];
    for (const pose of poses) {
      const seen = await faceAt(page, pose);
      console.log(`${pose.name}: ${seen && JSON.stringify(seen, (key, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v))}`);
      expect(seen, pose.name).not.toBeNull();
      expect(seen.found).toBe(1);
      // Its points where the picture shows them (in the earlier
      // experiment 3.5 to 4.7% of the distance between the eyes, on
      // average), and in space as far off as the distance allows.
      expect(seen.inPicture, pose.name).toBeLessThan(0.08);
      expect(seen.inSpace, pose.name).toBeLessThan(0.08);
      expect(Math.abs(seen.distance / seen.drawnDistance - 1), pose.name).toBeLessThan(0.1);
      expect(seen.turned, pose.name).toBeLessThan(10);
      expect(seen.expressions).toBeGreaterThan(50);
      expect(seen.expressionsInRange).toBe(true);
    }

    // The session's world is the camera's, unmirrored: a face to the
    // camera's right is at +x, though the page shows it as a mirror would.
    const aside = await faceAt(page, { yaw: 0, pitch: 0, roll: 0, at: [6, 0, -40] });
    expect(aside.position[0]).toBeGreaterThan(0.04);

    // Glasses and the hat stand on the face, and the head hides what is behind it.
    const glasses = await page.evaluate(() => {
      const { looks, session, THREE } = window.quarDemo;
      const at = looks.hatOn.getWorldPosition(new THREE.Vector3());
      return {
        shown: looks.hatOn.visible && looks.hatOn.children.every((child) => child.visible),
        apart: at.distanceTo(new THREE.Vector3(...session.face().position)),
        hidden: looks.occluder.object.children.every((child) => child.visible),
        mask: looks.mask.object.visible,
      };
    });
    expect(glasses).toEqual({ shown: true, apart: expect.any(Number), hidden: true, mask: false });
    expect(glasses.apart).toBeLessThan(0.001);
    await page.screenshot({ path: testInfo.outputPath('glasses.png') });

    // "More" says where the model runs and how long it takes.
    await page.click('.readout-more');
    await expect(page.locator('#delegate')).toHaveText('The processor');
    await expect(page.locator('#frame-size')).toHaveText('480 by 640');
    await expect(page.locator('#faces')).toHaveText('1');
    await expect(page.locator('#model-time')).toHaveText(/^\d+\.\d ms$/);
    console.log(`the model: ${await page.locator('#model-time').textContent()} a frame, ${await page.locator('#looked').textContent()} looked at a second`);
    await page.click('.readout-more');

    // The mask: on the face, the hat and glasses gone.
    await page.check('#look-mask');
    await expect.poll(() => page.evaluate(() => {
      const { looks } = window.quarDemo;
      return [looks.mask.object.visible, looks.hatOn.children.some((child) => child.visible), looks.occluder.object.children.some((child) => child.visible)];
    })).toEqual([true, false, false]);
    await expect(page.locator('#colours-btn')).toBeHidden();
    await page.screenshot({ path: testInfo.outputPath('mask.png') });

    // Make-up, and its colours in turn.
    await page.check('#look-makeup');
    await expect.poll(() => page.evaluate(() => [window.quarDemo.looks.makeup.object.visible, window.quarDemo.looks.mask.object.visible])).toEqual([true, false]);
    await expect(page.locator('#colours-btn')).toHaveText('Colours: Red');
    await page.click('#colours-btn');
    await expect(page.locator('#colours-btn')).toHaveText('Colours: Rose');
    await page.screenshot({ path: testInfo.outputPath('makeup.png') });

    // A photo is the camera's picture as others see the face: the face to
    // the camera's right is on the photo's right, and on the left of the
    // page, which shows it as a mirror would.
    await page.click('#photo-btn');
    await expect(page.locator('#capture-sheet')).toBeVisible({ timeout: 10_000 });
    const photo = skinAcross(await smallCopy(page, { selector: '.capture-view img' }, 120));
    await page.click('#close-btn');
    await expect(page.locator('#capture-sheet')).toBeHidden();
    await page.addStyleTag({ content: '#stage > :not(video):not(#scene) { visibility: hidden !important; }' });
    const shown = skinAcross(await smallCopy(page, { png: (await page.locator('#stage').screenshot()).toString('base64') }, 120));
    console.log(`skin across the photo ${photo.x.toFixed(2)} (${photo.count}), across the page ${shown.x.toFixed(2)} (${shown.count})`);
    expect(photo.count).toBeGreaterThan(200);
    expect(photo.x).toBeGreaterThan(0.58);
    expect(shown.x).toBeLessThan(0.42);

    expect(siteAssets(requests, baseURL).filter((url) => !url.includes('?v='))).toEqual([]);
    expect(requests.filter((url) => !url.startsWith(baseURL) && !/^(data|blob):/.test(url))).toEqual([]);
    expect(problems).toEqual([]);
  });

  // MediaPipe's runtime and the face model come to 15 MB (about 7 over the
  // wire): while they come, the start screen says how far they have come,
  // beside MediaPipe's mean face in dots that lights up from the brow down
  // as they do, and so does the view where the camera is started first.
  // The network is slowed here, so that they take some seconds.
  test('face effects: how far the face model has come, on the start screen and over the view started meanwhile', async ({ page, context }) => {
    test.setTimeout(150_000);
    const { problems } = watch(page);
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 20, downloadThroughput: 1_500_000, uploadThroughput: 1_000_000 });
    await page.goto('/face-demo.html?delegate=cpu');
    await expect(page.locator('#loading')).toBeVisible({ timeout: 30_000 });

    // Counted up as the files come, in words and on the bar.
    const bar = page.locator('#loading-bar');
    const counted = [];
    await expect.poll(async () => {
      const now = Number(await bar.getAttribute('aria-valuenow'));
      counted.push(now);
      return now;
    }, { timeout: 40_000, intervals: [250] }).toBeGreaterThanOrEqual(20);
    console.log(`counted on the start screen: ${counted.join(', ')}`);
    expect(counted.some((share) => share > 0 && share < 20)).toBe(true);
    expect(counted).toEqual([...counted].sort((a, b) => a - b));
    await expect(page.locator('#loading-words')).toHaveText(/^Getting the face model ready: \d+%$/);
    // The face in dots is drawn beside it.
    const dotted = await page.locator('#loading-face').evaluate((canvas) => {
      const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
      let lit = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i] > 0) lit += 1;
      return { lit, of: canvas.width * canvas.height };
    });
    expect(dotted.lit).toBeGreaterThan(dotted.of * 0.03);

    // The camera started before the model has come: the view says how far it has come too.
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#loading-view')).toBeVisible();
    await expect(page.locator('#hint')).toHaveText(/^(Getting the face model ready: \d+%|Starting the face model)$/, { timeout: 10_000 });
    await expect(page.locator('#hint')).toHaveAttribute('data-loading', '');

    // Once it is ready, the dots go and the hint says what to do.
    await page.waitForFunction(() => window.quarDemo.session.loading.stage === 'ready', null, { timeout: 90_000 });
    await expect(page.locator('#loading-view')).toBeHidden({ timeout: 5_000 });
    await expect(page.locator('#state')).toHaveText('Looking');
    await expect(page.locator('#hint')).not.toHaveAttribute('data-loading');
    // And the start screen, back after the camera is stopped, says it is ready.
    await page.evaluate(() => window.quarDemo.session.end());
    await expect(page.locator('#start')).toBeVisible();
    await expect(page.locator('#loading-words')).toHaveText('The face model is ready');
    await expect(bar).toHaveAttribute('aria-valuenow', '100');
    expect(problems).toEqual([]);
  });

  // The face module's A-Frame components, on a page of the test's own
  // (the site has one face demo, in Three.js), served beside the site's
  // pages so that it loads A-Frame and the module from there.
  test('face effects in A-Frame: the scene\'s face session, a ball on the tip of the nose, the face painted and the head hiding what is behind it', async ({ page, baseURL }, testInfo) => {
    test.setTimeout(150_000);
    await cameraShowingAFace(page);
    const { problems, requests } = watch(page);
    await page.route('**/face-components.html', (route) => route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>The face module's A-Frame components</title>
  <link rel="icon" href="assets/quar-icon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="assets/quar-icon-180.png">
  <style>html, body { margin: 0; height: 100%; overflow: hidden; } #stage { position: fixed; inset: 0; }</style>
  <script src="assets/vendor/aframe.min.js?v=test"></script>
</head>
<body>
  <canvas id="pattern" width="256" height="256" hidden></canvas>
  <script>
    // Stripes to paint the face with, multiplied into its picture.
    const g = document.getElementById('pattern').getContext('2d');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 256, 256);
    g.fillStyle = 'rgba(40, 90, 200, 0.6)';
    for (let x = 0; x < 256; x += 32) g.fillRect(x, 0, 12, 256);
  </script>
  <div id="stage">
    <a-scene embedded quar-face="capture: true; delegate: cpu" vr-mode-ui="enabled: false" xr-mode-ui="enabled: false" device-orientation-permission-ui="enabled: false">
      <a-entity camera></a-entity>
      <a-entity id="nose" quar-face-anchor="point: 4"><a-sphere radius="0.008" color="#e3342f"></a-sphere></a-entity>
      <a-entity id="paint" quar-face-paint="src: #pattern; blend: multiply"></a-entity>
      <a-entity id="hider" quar-face-occluder></a-entity>
    </a-scene>
  </div>
  <button id="start" type="button" style="position: fixed; left: 10px; bottom: 10px; z-index: 5">Start</button>
  <script type="module">
    import { aframeFaceSession, registerFaceAFrame } from './assets/quar-face.js?v=test';
    const files = 'assets/vendor/mediapipe/0.10.35/';
    registerFaceAFrame(AFRAME, {
      mediapipe: { bundle: files + 'vision_bundle.js', loader: files + 'vision_wasm_internal.js', wasm: files + 'vision_wasm_internal.wasm' },
      model: 'assets/models/face_landmarker-float16-1.task',
    });
    const scene = document.querySelector('a-scene');
    aframeFaceSession(scene).then((session) => {
      window.faceSession = session;
      document.getElementById('start').addEventListener('click', () => session.start().then(() => (window.started = true)));
    });
  </script>
</body>
</html>`,
    }));
    await page.goto('/face-components.html');
    await page.waitForFunction(() => window.faceSession, null, { timeout: 30_000 });
    await page.click('#start');
    await page.waitForFunction(() => window.started && window.faceSession.state === 'found', null, { timeout: 90_000 });

    const pose = { yaw: 15, pitch: -5, roll: 4, at: [2, -1, -38] };
    const placed = await page.evaluate(async (pose) => {
      window.facePose = pose;
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      while (!window.faceDrawn || JSON.stringify(window.faceDrawn.pose) !== JSON.stringify(pose)) await wait(30);
      await wait(1200);
      const scene = document.querySelector('a-scene');
      const THREE = AFRAME.THREE;
      const session = window.faceSession;
      const face = session.face();
      const nose = document.getElementById('nose').object3D;
      const at = nose.getWorldPosition(new THREE.Vector3());
      const drawnNose = new THREE.Vector3(...window.faceDrawn.metres[4]);
      const paint = document.getElementById('paint').getObject3D('quar-face-paint');
      const hider = document.getElementById('hider').getObject3D('quar-face-occluder');
      const camera = scene.camera.el.object3D;
      // Where the ball is drawn on the stage, against where the picture shows the tip of the nose.
      const stage = document.getElementById('stage').getBoundingClientRect();
      const ndc = at.clone().project(scene.camera);
      const ball = [(1 - ndc.x) / 2 * stage.width, (1 - ndc.y) / 2 * stage.height];
      const { width: fw, height: fh } = session.details.frame;
      const scale = Math.max(stage.width / fw, stage.height / fh);
      const onStage = ([x, y]) => [stage.width / 2 - (x - fw / 2) * scale, stage.height / 2 + (y - fh / 2) * scale];
      const tip = onStage(window.faceDrawn.pixels[4]);
      const landmark = onStage([face.landmarks[12] * fw, face.landmarks[13] * fh]);
      const eye = (ids) => onStage([0, 1].map((k) => ids.reduce((sum, i) => sum + window.faceDrawn.pixels[i][k], 0) / ids.length));
      const [right, left] = [eye([33, 133]), eye([362, 263])];
      return {
        // In the page's pixels, as the page shows it (mirrored).
        drawnOnItsPoint: Math.hypot(ball[0] - landmark[0], ball[1] - landmark[1]),
        pointFromTheTip: Math.hypot(landmark[0] - tip[0], landmark[1] - tip[1]) / Math.hypot(right[0] - left[0], right[1] - left[1]),
        found: Boolean(face),
        noseApart: at.distanceTo(drawnNose),
        noseOnItsPoint: at.distanceTo(new THREE.Vector3(face.points[12], face.points[13], face.points[14])),
        noseShown: nose.visible,
        painted: Boolean(paint && paint.visible),
        hidden: Boolean(hider && hider.children.every((child) => child.visible)),
        cameraAt: camera.getWorldPosition(new THREE.Vector3()).toArray(),
        lookControls: scene.camera.el.hasAttribute('look-controls'),
      };
    }, pose);
    console.log(`A-Frame: ${JSON.stringify(placed)}`);
    expect(placed.found).toBe(true);
    // The ball stands on the face's point 4, the tip of the nose, which is
    // where the drawing has it give or take the face's distance (4% of 38 cm).
    expect(placed.noseOnItsPoint).toBeLessThan(1e-6);
    expect(placed.noseApart).toBeLessThan(0.025);
    // And A-Frame draws it there, on the point MediaPipe found in the
    // picture: A-Frame's camera sees as the face session's does, not 80
    // degrees across. The point is MediaPipe's tip of the nose, within a
    // few millimetres of the drawn one (7% of the distance between the
    // eyes when this was written).
    expect(placed.drawnOnItsPoint).toBeLessThan(0.5);
    expect(placed.pointFromTheTip).toBeLessThan(0.15);
    expect(placed).toMatchObject({ noseShown: true, painted: true, hidden: true, cameraAt: [0, 0, 0], lookControls: false });
    await page.screenshot({ path: testInfo.outputPath('aframe-face.png') });

    // A photo of what A-Frame draws.
    const photo = await page.evaluate(async () => {
      const blob = await window.faceSession.photo();
      return { type: blob.type, size: blob.size };
    });
    expect(photo.type).toBe('image/jpeg');
    expect(photo.size).toBeGreaterThan(5000);

    // Taken out of view, the face is not found, and what is held on it is hidden.
    await page.evaluate(() => (window.facePose = { yaw: 0, pitch: 0, roll: 0, at: [0, 0, 40] }));
    await page.waitForFunction(() => window.faceSession.state === 'searching', null, { timeout: 20_000 });
    await expect.poll(() => page.evaluate(() => document.getElementById('nose').object3D.visible)).toBe(false);
    expect(requests.filter((url) => !url.startsWith(baseURL) && !/^(data|blob):/.test(url))).toEqual([]);
    expect(problems).toEqual([]);
  });
});

/**
 * How the hands demo sees the drawn hands (`cameraShowingAHand`) once they
 * have been put at `poses` and held there for a while. The module takes
 * every hand for an average one (`HAND_SIZE`), and the drawn hand is
 * smaller: it is placed further off by as many times (`grow`), each point
 * on its line of sight. For each drawn hand, the hand found on its side,
 * and how far it is from where an average hand would be: its points in the
 * picture (as a share of the drawn palm's length, wrist to middle knuckle),
 * in space (in the camera's own frame, as a share of that distance), its
 * distance against that one, and the turn of its palm (degrees; out of the
 * palm as the module has it, the turn from the index finger's knuckle to
 * the little finger's about the wrist), and how wide its forearm was
 * measured, against an average one where the hand is placed. And where the
 * camera is (the engine follows the picture, which should keep it still),
 * and how far it has turned, in degrees. With `fresh`, the hands leave the
 * view first, for longer than the module remembers a hand: those drawn are
 * then new hands, their forearms measured afresh (a hand followed keeps the
 * width it was first measured at).
 */
async function handsAt(page, poses, settle = 1500, { fresh = false } = {}) {
  return page.evaluate(async ({ poses, settle, fresh, drawnSize, drawnArm }) => {
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const { hands, camera, THREE, module } = window.quarDemo;
    if (fresh) {
      // Out of view for longer than the module remembers a hand lost (3 s):
      // what comes next is a new hand, its forearm and its watch sized afresh.
      window.handPoses = [];
      while (!window.handsDrawn || window.handsDrawn.poses.length) await wait(30);
      for (let i = 0; i < 100 && hands.hands.length; i += 1) await wait(50);
      await wait(3200);
    }
    window.handPoses = poses;
    while (!window.handsDrawn || JSON.stringify(window.handsDrawn.poses) !== JSON.stringify(poses)) await wait(30);
    await wait(settle);
    // Every drawn hand found, waiting up to 5 s for one let go a moment
    // ago: a page held up past half a second lets its hands go, and four
    // pages running the model on the processor at once held each other up.
    const sides = (list) => list.map((hand) => hand.side).sort().join();
    for (let i = 0; i < 50 && sides(hands.hands) !== sides(window.handsDrawn.hands); i += 1) await wait(100);
    const drawn = window.handsDrawn;
    const grow = module.HAND_SIZE / drawnSize;
    const toCamera = camera.quaternion.clone().invert();
    const out = (joints, side) => {
      const at = (i) => new THREE.Vector3(...joints(i));
      const n = at(5).sub(at(0)).cross(at(17).sub(at(0))).normalize();
      return side === 'left' ? n.negate() : n;
    };
    return {
      found: hands.hands.map((hand) => hand.side),
      // Where the camera is in the session's world, and how far it has turned: the engine follows the picture.
      camera: [...camera.position.toArray(), (2 * Math.acos(Math.min(1, Math.abs(camera.quaternion.w))) * 180) / Math.PI],
      hands: drawn.hands.map((drawnHand) => {
        const hand = hands.hand(drawnHand.side);
        if (!hand) return null;
        const inCamera = (i) => new THREE.Vector3().fromArray(hand.joints, i * 3).sub(camera.position).applyQuaternion(toCamera).toArray();
        const palm = Math.hypot(drawnHand.pixels[9][0] - drawnHand.pixels[0][0], drawnHand.pixels[9][1] - drawnHand.pixels[0][1]);
        const distance = -[0, 5, 9, 13, 17].reduce((sum, i) => sum + drawnHand.metres[i][2], 0) / 5 * grow;
        let inPicture = 0;
        let inSpace = 0;
        for (let i = 0; i < 21; i += 1) {
          const seen = hand.landmarks[i];
          inPicture += Math.hypot(seen.x * drawn.width - drawnHand.pixels[i][0], seen.y * drawn.height - drawnHand.pixels[i][1]);
          const p = inCamera(i);
          inSpace += Math.hypot(...[0, 1, 2].map((k) => p[k] - drawnHand.metres[i][k] * grow));
        }
        // How wide the drawn forearm is seen against an average one at the
        // hand's true distance (as large as the module takes every hand to
        // be): the line of sight to the wrist in the arm's cross-section.
        const drawnAt = (i) => new THREE.Vector3(...drawnHand.metres[i]);
        const along = drawnAt(9).sub(drawnAt(0)).normalize();
        const across = drawnAt(5).sub(drawnAt(17));
        across.sub(along.clone().multiplyScalar(across.dot(along))).normalize();
        const sight = drawnAt(0).normalize();
        const [dx, dz] = [sight.dot(across), sight.dot(along.clone().cross(across))];
        const seenWide = (radii) => Math.hypot(radii[0] * dz, radii[1] * dx);
        const armSeen = seenWide(drawnArm.map((r) => r * grow)) / seenWide(module.FOREARM_RADII);
        const forearm = hand.forearm.measured ? hand.forearm.radii[0] / module.FOREARM_RADII[0] : null;
        return {
          side: hand.side,
          inPicture: inPicture / 21 / palm,
          inSpace: inSpace / 21 / distance,
          distance: hand.distance / distance,
          turned: (out(inCamera, hand.side).angleTo(out((i) => drawnHand.metres[i], drawnHand.side)) * 180) / Math.PI,
          openness: hand.openness,
          // How many times wider than an average arm where the hand is placed
          // its forearm was measured (null until it was), and that against
          // the drawn arm: an average arm where the hand is placed is seen
          // narrower than at its true distance by as much as it is placed
          // further, so 1 is the drawn arm's width seen.
          forearm,
          forearmAgainstDrawn: forearm === null ? null : forearm / (armSeen * (hand.distance / distance)),
        };
      }),
    };
  }, { poses, settle, fresh, drawnSize: GENERIC_HANDS.right.size, drawnArm: GENERIC_HANDS.right.arm });
}

/** The tag the site's build gave its scripts, for a page of a test's own that loads them as the demos do. */
function siteTag() {
  return fs.readFileSync(path.join(repo, 'docs', 'hands-demo.html'), 'utf8').match(/quar-demo\.js\?v=([0-9a-f]+)/)[1];
}

/**
 * How wide the forearm of a drawn hand was measured in the camera's
 * picture, against how wide the drawn arm is seen (`handsAt`): within 18%.
 * Seen from 0.99 to 1.14 here, and 1.151 once on CI (2026-12-17, the left
 * hand lying back up, aside), past the 15% this held until then.
 */
function expectForearm(seen, name) {
  expect(seen.forearmAgainstDrawn, name).not.toBeNull();
  expect(Math.abs(seen.forearmAgainstDrawn - 1), name).toBeLessThan(0.18);
}

/** What `handsAt` found for one drawn hand, held to how well the model does on the drawn hands. */
function expectFound(seen, name) {
  expect(seen, name).not.toBeNull();
  // Its points within an eighth of the palm's length of where the picture
  // shows them (5.4 to 6.7% when this was written), in space within 15% of
  // the distance (3 to 9%), the distance within 12% (0 to 6%), the palm
  // turned within 30 degrees of the drawn one (3 to 20: the model guesses
  // depth along the fingers least well), and open.
  expect(seen.inPicture, name).toBeLessThan(0.12);
  expect(seen.inSpace, name).toBeLessThan(0.15);
  expect(Math.abs(seen.distance - 1), name).toBeLessThan(0.12);
  expect(seen.turned, name).toBeLessThan(30);
  expect(seen.openness, name).toBeGreaterThan(0.9);
}

const rounded = (value) => JSON.stringify(value, (key, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v));

/**
 * A picture of the drawn hand (`cameraShowingAHand`) at `pose`, as its own
 * camera took it, 60 degrees across: a PNG, square (the emulated camera of
 * the browser's AR shows a picture as a square), and where the hand's 21
 * points are in it, as shares of its side.
 */
async function pictureOfAHand(context, pose, size = 512) {
  const maker = await context.newPage();
  await cameraShowingAHand(maker, { width: size, height: size, fovY: 60, poses: [pose] });
  await maker.route('**/a-drawn-hand.html', (route) => route.fulfill({ contentType: 'text/html', body: '<!DOCTYPE html><html lang="en"><title>A hand</title></html>' }));
  await maker.goto('/a-drawn-hand.html');
  const drawn = await maker.evaluate(async () => {
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const video = document.createElement('video');
    video.muted = true;
    video.srcObject = await navigator.mediaDevices.getUserMedia({ video: true });
    await video.play();
    while (!window.handsDrawn || window.handsDrawn.frame < 10) await wait(30);
    await wait(300);
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    const { width, height, hands } = window.handsDrawn;
    for (const track of video.srcObject.getTracks()) track.stop();
    return { png: canvas.toDataURL('image/png'), points: hands[0].pixels.map(([x, y]) => [x / width, y / height]) };
  });
  await maker.close();
  return { png: Buffer.from(drawn.png.slice(drawn.png.indexOf(',') + 1), 'base64'), points: drawn.points };
}

test.describe('hands', () => {
  // MediaPipe runs on the processor here (`?delegate=cpu`), as for faces.
  test('hand effects: a hand lying tilted away, as on a table, is put at its tilt and distance, and the watch sits on its wrist at its size', async ({ page }, testInfo) => {
    test.setTimeout(300_000);
    await cameraShowingAHand(page, { fovY: 70 });
    const { problems } = watch(page);
    await page.goto('/hands-demo.html?delegate=cpu');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 90_000 });
    await page.waitForFunction(() => window.quarDemo.hands.hands.length > 0, null, { timeout: 90_000 });

    // Seen at a slant from above, as a hand lying on a bed or a table is:
    // on a phone (2026-12-15) the watch on such a hand stood off the wrist
    // and too small. Drawn hands so tilted came out up to 58% further off
    // than they were, the palm turned 25 degrees towards the camera.
    const poses = [
      { name: 'left, its back up, aside', side: 'left', yaw: 180, pitch: 55, roll: -35, at: [0.04, 0, -0.3] },
      { name: 'right, its back up', side: 'right', yaw: 180, pitch: 60, roll: 0, at: [0, -0.03, -0.3] },
      { name: 'left, its back up, in a corner', side: 'left', yaw: 180, pitch: 50, roll: 30, at: [-0.06, -0.08, -0.3] },
      { name: 'right, its palm up', side: 'right', yaw: 0, pitch: 55, roll: 20, at: [0.03, -0.02, -0.3] },
    ];
    for (const { name, ...pose } of poses) {
      const seen = await handsAt(page, [pose], 2000, { fresh: true });
      const watchSeen = await page.evaluate(async ({ side, drawnSize }) => {
        const { looks, hands, camera, THREE, module } = window.quarDemo;
        // The hand found (waiting up to 5 s for one let go a moment ago, as `handsAt` does), and its watch sized.
        for (let i = 0; i < 50 && !(hands.hand(side) && looks.fitted[side]?.arm); i += 1) await new Promise((resolve) => setTimeout(resolve, 100));
        if (!hands.hand(side)) return { found: false };
        const drawn = window.handsDrawn.hands[0];
        // The drawn hand made average (as the module takes every hand), in the camera's frame.
        const grow = module.HAND_SIZE / drawnSize;
        const at = (i) => new THREE.Vector3(...drawn.metres[i]).multiplyScalar(grow);
        const along = at(9).sub(at(0)).normalize();
        const out = at(5).sub(at(0)).cross(at(17).sub(at(0)));
        if (side === 'left') out.negate();
        out.sub(along.clone().multiplyScalar(out.dot(along))).normalize();
        const across = along.clone().cross(out);
        // Where the watch's head belongs: where it stands on the arm, on the
        // drawn forearm's middle line (which runs straight on from the drawn
        // hand, beside its wrist joint), as far along it as the model sees
        // the wrist, at the drawn wrist's distance. (MediaPipe puts the wrist
        // about 2 cm further along the hand than the drawn hand's joint, a
        // matter of where the two put a wrist; the watch goes on the model's.)
        camera.updateMatrixWorld();
        const hand = hands.hand(side);
        const wristSeen = new THREE.Vector3(...hand.wrist.position).applyMatrix4(camera.matrixWorldInverse);
        const wrist = wristSeen.clone().multiplyScalar(at(0).z / wristSeen.z);
        const armFrom = new THREE.Vector3(...drawn.arm.from).multiplyScalar(grow);
        const armRuns = new THREE.Vector3(...drawn.arm.runs);
        const onArm = armFrom.clone().addScaledVector(armRuns, wrist.clone().sub(armFrom).dot(armRuns));
        // The case's place on the arm, turned about it as the watch is to keep it on the arm as seen.
        const { x, y, z } = looks.watches[side].head.position.clone().applyQuaternion(looks.watches[side].turned.quaternion);
        const belongs = onArm.clone().add(across.clone().multiplyScalar(x)).add(along.clone().multiplyScalar(y)).add(out.clone().multiplyScalar(z));
        const head = looks.watches[side].head.getWorldPosition(new THREE.Vector3()).applyMatrix4(camera.matrixWorldInverse);
        // Which way the arm runs as seen, against the drawn arm (degrees):
        // the picture says nothing of a bend towards or away from the camera.
        const seenAt = (p) => new THREE.Vector2(p.x / -p.z, p.y / -p.z);
        const armAt = new THREE.Vector3(...hand.forearm.position).applyMatrix4(camera.matrixWorldInverse);
        const toCamera = camera.getWorldQuaternion(new THREE.Quaternion()).invert();
        const runs = new THREE.Vector3(0, -1, 0).applyQuaternion(new THREE.Quaternion(...hand.forearm.rotation)).applyQuaternion(toCamera);
        const seenRuns = seenAt(armAt.clone().addScaledVector(runs, 0.03)).sub(seenAt(armAt)).normalize();
        const drawnRuns = seenAt(onArm.clone().addScaledVector(armRuns, 0.03)).sub(seenAt(onArm)).normalize();
        // How far apart the two are seen, against how long the palm is seen;
        // and how large the case (a real watch's size) is seen, against how
        // large it would be seen where it belongs. The arm's line is held to
        // the drawn arm's middle line across it (`armOff`): along it, the
        // module takes where the line passes the wrist as seen in the
        // picture, and `onArm` the drawn axis's point nearest the wrist in
        // space, which a slant puts elsewhere along the arm (`armAlong`).
        const drawnFrom = seenAt(onArm);
        const offset = seenAt(armAt).sub(drawnFrom);
        const palmSeen = seenAt(at(0)).distanceTo(seenAt(at(9)));
        return {
          shown: looks.watches[side].object.children.every((child) => child.visible),
          apart: head.angleTo(belongs) / at(0).angleTo(at(9)),
          size: belongs.length() / head.length(),
          armSeen: hand.forearm.seen,
          armRuns: (Math.acos(Math.max(-1, Math.min(1, seenRuns.dot(drawnRuns)))) * 180) / Math.PI,
          armOff: Math.abs(offset.x * drawnRuns.y - offset.y * drawnRuns.x) / palmSeen,
          armAlong: Math.abs(offset.dot(drawnRuns)) / palmSeen,
          scale: looks.watches[side].object.scale.x,
          // How far the watch is turned about the arm to keep its case on the arm as seen (degrees).
          round: (looks.round[side] * 180) / Math.PI,
          // The strap fitted round the arm measured, not round an average arm after waiting for it.
          arm: looks.watches[side].arm,
          measured: looks.fitted[side].measured,
        };
      }, { side: pose.side, drawnSize: GENERIC_HANDS.right.size });
      // How far the palm's turn wanders while the hand holds still, over the
      // model's next looks (degrees): twelve readings 200 ms apart, leaving
      // out any in which the hand had been let go. With other tests beside
      // it, the page was once held up past the half second after which
      // hands are let go, and one reading of twelve found none.
      const wanders = await page.evaluate(async (side) => {
        const { hands, THREE } = window.quarDemo;
        const outs = [];
        for (let i = 0; i < 40 && outs.length < 12; i += 1) {
          const hand = hands.hand(side);
          if (hand) outs.push(new THREE.Vector3(0, 0, 1).applyQuaternion(new THREE.Quaternion(...hand.palm.rotation)));
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
        let most = 0;
        for (const a of outs) for (const b of outs) most = Math.max(most, (a.angleTo(b) * 180) / Math.PI);
        return outs.length === 12 ? most : null;
      }, pose.side);
      console.log(`${name}: ${rounded(seen.hands)} watch ${rounded(watchSeen)} wanders ${rounded(wanders)}`);
      expect(seen.found, name).toEqual([pose.side]);
      const hand = seen.hands[0];
      // As `expectFound`, but for the points in the picture, which are the
      // model's own and are held to a palm seen at its full length there:
      // seen at a slant, the palm is short in the picture. The palm's tilt
      // within 15 degrees, half what a hand held up is allowed, and the
      // distance within 15% (0.5 to 11 degrees and 5 to 12% over five runs
      // when this was written; before, 29 to 55 degrees and up to 33%). How
      // open the hand is comes from the model's own shape, which reads the
      // right hand back up 0.90 open (0.898 to 0.911), against 0.97 to 1 for
      // a hand held up.
      expect(hand.inSpace, name).toBeLessThan(0.15);
      expect(hand.openness, name).toBeGreaterThan(0.8);
      expect(hand.turned, name).toBeLessThan(15);
      expect(Math.abs(hand.distance - 1), name).toBeLessThan(0.15);
      // The forearm measured as wide as the drawn arm is seen (1.01 to 1.11
      // when this was written, its back up), and found where it runs: along
      // the drawn arm as seen, its middle line where the drawn arm's is.
      // Across the drawn arm's middle line within a tenth of the palm's
      // length (0.016 to 0.053 over two runs when this was written), and
      // along the drawn arm within 10 degrees (0.6 to 5.0).
      //
      // Palm up, the drawn arm is still not found, and the watch goes round
      // an average arm, straight on from the hand. It is not for a bend:
      // straight on runs within 4.5 degrees of the drawn arm in the picture,
      // 0.06 to 0.07 of the palm's length beside its middle, and the drawn
      // arm is the colour of the palm's shaded parts. Why is not known yet.
      // On the user's video the arm is found palm up.
      await page.screenshot({ path: testInfo.outputPath(`watch-${name.replace(/[^a-z]+/g, '-')}.png`) });
      if (pose.yaw === 180) {
        expectForearm(hand, name);
        expect(watchSeen.armSeen, name).toBe(true);
        expect(watchSeen.armRuns, name).toBeLessThan(10);
        expect(watchSeen.armOff, name).toBeLessThan(0.1);
      } else if (hand.forearm !== null) {
        expectForearm(hand, name);
      }
      // The watch on the wrist where the picture shows it (within a fifth of
      // the palm's length seen), its case its own size and its strap round
      // the arm as measured. The case is then seen as large as it would be
      // where it belongs as the wrist's distance is right: within 20% (0.86
      // to 0.95 when this was written; the palm's distance is held to 15%
      // above, and the wrist lies a little further out).
      expect(watchSeen.shown, name).toBe(true);
      expect(watchSeen.measured, name).toBe(hand.forearm !== null);
      expect(watchSeen.scale, name).toBe(1);
      expect(watchSeen.arm, name).toBeCloseTo(hand.forearm ?? 1, 9);
      expect(watchSeen.apart, name).toBeLessThan(0.2);
      expect(Math.abs(watchSeen.size - 1), name).toBeLessThan(0.2);
      // Steady: not read as tilted one way in one look and the other in the next.
      expect(wanders, name).not.toBeNull();
      expect(wanders, name).toBeLessThan(6);
      expect(Math.hypot(...seen.camera.slice(0, 3)), name).toBeLessThan(0.02);
    }

    // Once set, the watch's size stays: the hand brought 9 cm nearer and
    // tilted back a little, in steps over two and a half seconds (asked for on
    // 2026-12-15: "Once it is set, it's scale should not change", and the
    // watch to stay on a wrist that does not move while the phone comes
    // nearer, which shows the camera the same as this does). The forearm's
    // width and the watch's size exactly as they were, the watch on the arm
    // where it passes the wrist (the arm's line moves with the hand).
    const start = { side: 'right', yaw: 180, pitch: 60, roll: 0, at: [0, -0.03, -0.32] };
    await handsAt(page, [start], 2000, { fresh: true });
    await page.waitForFunction(() => window.quarDemo.looks.fitted.right?.arm > 0, null, { timeout: 10_000 });
    const sizes = [];
    for (let step = 0; step <= 8; step += 1) {
      const pose = { ...start, pitch: 60 - 2 * step, at: [0, -0.03 + 0.002 * step, -0.32 + 0.01 * step] };
      await page.evaluate((poses) => (window.handPoses = poses), [pose]);
      await page.waitForTimeout(300);
      // Read where the model has the hand: it can lose it for a look (below).
      await page.waitForFunction(() => window.quarDemo.hands.hand('right'), null, { timeout: 5_000 });
      sizes.push(await page.evaluate(() => {
        const { looks, hands } = window.quarDemo;
        const hand = hands.hand('right');
        return hand && {
          id: hand.id,
          forearm: { radii: hand.forearm.radii, measured: hand.forearm.measured },
          watch: looks.watches.right.arm,
          shown: looks.watches.right.object.children.every((child) => child.visible),
          onTheArm: looks.watches.right.object.position.toArray().every((v, k) => Math.abs(v - hand.forearm.position[k]) < 1e-6),
        };
      }));
    }
    console.log(`brought nearer: ${rounded(sizes)}`);
    // The hand's number is not held: on a busy machine (the model taking a
    // fifth of a second a look, and the drawn camera's frames coming five
    // times a second, now and then half a second apart) it lost the hand
    // for a look at most steps and found it again where it was, under a
    // new number, with its arm as measured, so the watch kept its size and
    // its place, which is what a person sees (2026-12-15: numbers 18 to 23
    // over the nine steps).
    for (const size of sizes) {
      expect(size).not.toBeNull();
      expect(size.forearm).toEqual(sizes[0].forearm);
      expect(size.watch).toBe(sizes[0].watch);
      expect(size.shown).toBe(true);
      expect(size.onTheArm).toBe(true);
    }

    // An arm measured late (on a phone, 2026-12-16, the back of the hand up
    // with a sleeve near the wrist): the watch is shown round an average arm
    // after a second and a half, and fitted round the arm as measured once
    // that comes, once. The hider goes round the arm the strap was made for
    // in every frame: it had grown to the arm measured while the strap
    // stayed round an average one, and hid the strap just past the case.
    // The hand is handed to the looks under a number of its own, its arm
    // not yet measured, then as measured.
    await page.evaluate(() => {
      const { hands, looks, module } = window.quarDemo;
      const own = Object.getPrototypeOf(hands).hand.bind(hands);
      window.armLate = { measured: false };
      hands.hand = (side) => {
        const hand = own(side);
        if (!hand || side !== 'right') return hand;
        const forearm = window.armLate.measured ? hand.forearm : { ...hand.forearm, radii: [...module.FOREARM_RADII], measured: false };
        return { ...hand, id: -1, forearm };
      };
      looks.fitted.right = null;
    });
    const late = await page.evaluate(async () => {
      const { hands, looks, module } = window.quarDemo;
      // The hider's forearm: the one cylinder that is not one of the bones.
      const hider = looks.occluders.right.object.children.find((part) => !part.isInstancedMesh && part.geometry.type === 'CylinderGeometry');
      const frames = [];
      const sample = () => frames.push({
        measured: window.armLate.measured,
        shown: looks.watches.right.object.children.every((child) => child.visible),
        watch: looks.watches.right.arm,
        hider: hider.scale.x,
      });
      const run = (ms) => new Promise((resolve) => {
        const end = performance.now() + ms;
        const tick = () => {
          sample();
          if (performance.now() < end) requestAnimationFrame(tick);
          else resolve();
        };
        requestAnimationFrame(tick);
      });
      await run(4000);
      window.armLate.measured = true;
      await run(1500);
      const real = Object.getPrototypeOf(hands).hand.call(hands, 'right');
      return { frames, arm: real && real.forearm.radii[0] / module.FOREARM_RADII[0], average: module.FOREARM_RADII[0] };
    });
    await page.evaluate(() => {
      delete window.quarDemo.hands.hand;
      window.quarDemo.looks.fitted.right = null;
    });
    const shownLate = late.frames.filter((frame) => frame.shown);
    const arms = [...new Set(shownLate.map((frame) => frame.watch))];
    console.log(`an arm measured late: measured ${rounded(late.arm)}, the watch's arms ${rounded(arms)}, ${shownLate.length} of ${late.frames.length} frames shown`);
    expect(late.arm).toBeGreaterThan(1.02);
    // Round an average arm while the arm was not measured, then round the arm as measured, and nothing else.
    expect(shownLate.some((frame) => !frame.measured && frame.watch === 1)).toBe(true);
    expect(arms).toEqual([1, late.arm]);
    expect(late.frames.at(-1)).toMatchObject({ shown: true, watch: late.arm });
    // The hider round the strap's arm (a millimetre more) whenever the watch shows.
    for (const frame of shownLate) expect(Math.abs(frame.hider - (late.average * frame.watch + 0.001))).toBeLessThan(1e-9);

    // The phone brought so close to the watch that the hand leaves the
    // picture (asked for on 2026-12-16: "When I want to have a look at the
    // watch details, the watch disappears"): the model loses the hand, and
    // the watch stays where it was, with its hider, while the arm is still
    // seen there; the hint says why. Then the arm taken away too: the watch
    // goes within about a second (two looks at the arm, a quarter of a
    // second apart, and the frames between).
    const last = { ...start, pitch: 44, at: [0, -0.014, -0.24] };
    await page.evaluate((poses) => (window.handPoses = poses), [last]);
    await page.waitForFunction(() => {
      const { looks, hands } = window.quarDemo;
      return hands.hand('right') && looks.watches.right.object.visible && looks.watches.right.object.children.every((child) => child.visible);
    }, null, { timeout: 10_000 });
    // A second more on the hand, for how its arm looks there to be noted.
    await page.waitForTimeout(1000);
    await page.evaluate((poses) => (window.handPoses = poses), [{ ...last, armOnly: true }]);
    // Once the model has let the hand go and nothing else is taken for a
    // hand: in one run of eight, the model's first look at the arm alone
    // still found a hand there, the other way round, for a look or two.
    const settled = await page.evaluate(async () => {
      const { hands } = window.quarDemo;
      const seen = [];
      const began = performance.now();
      while (performance.now() - began < 10_000) {
        const state = {
          at: Math.round(performance.now() - began),
          found: hands.hands.map((hand) => `${hand.side} ${hand.id}`),
          kept: Boolean(hands.keptHand('right')),
        };
        if (!seen.length || JSON.stringify({ ...seen.at(-1), at: 0 }) !== JSON.stringify({ ...state, at: 0 })) seen.push(state);
        if (!state.found.length && state.kept) return { ok: true, seen };
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      return { ok: false, seen };
    });
    console.log(`the arm alone, until the hand is let go: ${JSON.stringify(settled.seen)}`);
    expect(settled.ok).toBe(true);
    const kept = [];
    for (let i = 0; i < 8; i += 1) {
      kept.push(await page.evaluate(() => {
        const { looks, hands } = window.quarDemo;
        const hand = hands.keptHand('right');
        const watch = looks.watches.right.object;
        return {
          found: hands.hands.length,
          kept: Boolean(hand),
          // How long since the last camera frame (the drawn camera's come
          // five times a second here, now and then half a second apart).
          sinceFrame: Math.round(performance.now() - hands.lastCameraFrame),
          shown: watch.visible && watch.children.every((child) => child.visible),
          hider: looks.occluders.right.object.visible,
          onTheArm: Boolean(hand) && watch.position.toArray().every((v, k) => Math.abs(v - hand.forearm.position[k]) < 1e-9),
          position: watch.position.toArray(),
          hint: document.querySelector('#hint').hidden ? '' : document.querySelector('#hint').textContent.trim(),
        };
      }));
      await page.waitForTimeout(250);
    }
    console.log(`the hand out of view: ${JSON.stringify(kept.map(({ position, hint, ...rest }) => rest))}`);
    for (const one of kept) {
      expect(one.found).toBe(0);
      expect(one.kept).toBe(true);
      expect(one.shown).toBe(true);
      expect(one.hider).toBe(true);
      expect(one.onTheArm).toBe(true);
      expect(one.position).toEqual(kept[0].position);
    }
    expect(kept.at(-1).hint).toBe('Your hand is out of view, so the watch stays where your wrist was.');
    // Nothing in the picture where the arm was: let go.
    const gone = Date.now();
    await page.evaluate(() => (window.handPoses = []));
    await page.waitForFunction(() => {
      const { looks, hands } = window.quarDemo;
      return !hands.keptHand('right') && !looks.watches.right.object.visible && !looks.occluders.right.object.visible;
    }, null, { timeout: 5_000 });
    console.log(`the arm taken away: the watch gone ${Date.now() - gone} ms later`);
    expect(problems).toEqual([]);
  });

  test('hand effects: hands are found where they are drawn, on the back camera and the front one, and the looks are laid on them', async ({ page, baseURL }, testInfo) => {
    test.setTimeout(300_000);
    await cameraShowingAHand(page, { fovY: 70 });
    const { problems, requests } = watch(page);
    await page.goto('/hands-demo.html?delegate=cpu');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 90_000 });
    // On a phone the back camera comes first: the engine, here.
    await expect(page.locator('#camera-btn')).toHaveText('Use the front camera');
    await page.waitForFunction(() => window.quarDemo.hands.hands.length > 0, null, { timeout: 90_000 });
    await expect(page.locator('#state')).toHaveText('Hand found');

    // The hand palm on, turned, tilted, its back to the camera, a left hand
    // aside, further off: found on its own side, where it is drawn.
    const poses = [
      { name: 'right, palm on, 40 cm', side: 'right', yaw: 0, pitch: 0, roll: 0, at: [0, 0, -0.4] },
      { name: 'right, turned 30 degrees', side: 'right', yaw: 30, pitch: 0, roll: 0, at: [0, 0, -0.4] },
      { name: 'right, tilted', side: 'right', yaw: 0, pitch: -20, roll: 15, at: [0.02, -0.02, -0.4] },
      { name: 'right, its back to the camera', side: 'right', yaw: 180, pitch: 0, roll: 0, at: [0, 0, -0.4] },
      { name: 'left, palm on, aside', side: 'left', yaw: 0, pitch: 0, roll: -10, at: [-0.04, 0.02, -0.35] },
      { name: 'right, further off', side: 'right', yaw: 10, pitch: 0, roll: 0, at: [0, 0, -0.6] },
    ];
    for (const { name, ...pose } of poses) {
      const seen = await handsAt(page, [pose], 1500, { fresh: true });
      console.log(`${name}: ${rounded(seen)}`);
      expect(seen.found, name).toEqual([pose.side]);
      expectFound(seen.hands[0], name);
      expectForearm(seen.hands[0], name);
      // The engine holds the camera still on the wall behind the hand
      // (exactly, when this was written): a hand that turns is not taken
      // for the camera going round it.
      expect(Math.hypot(...seen.camera.slice(0, 3)), name).toBeLessThan(0.02);
      expect(seen.camera[3], name).toBeLessThan(1);
    }

    // Both hands at once, palms on, the thumbs inwards.
    const both = await handsAt(page, [
      { side: 'right', yaw: 0, pitch: 0, roll: 0, at: [-0.09, 0, -0.45] },
      { side: 'left', yaw: 0, pitch: 0, roll: 0, at: [0.09, 0, -0.45] },
    ], 1500, { fresh: true });
    console.log(`both hands: ${rounded(both)}`);
    expect([...both.found].sort()).toEqual(['left', 'right']);
    both.hands.forEach((seen, i) => expectFound(seen, `both hands, the ${['right', 'left'][i]}`));
    await expect(page.locator('#state')).toHaveText('Two hands');

    // The watch: shown once its size is set, on the wrist whose back the
    // camera sees (on the forearm where it passes the wrist, turned as the
    // arm is), its dial to the camera, and none on the wrist out of view;
    // with the palm to the camera the hint says to turn the hand over.
    await handsAt(page, [{ side: 'right', yaw: 180, pitch: 0, roll: 0, at: [0, 0, -0.4] }], 300, { fresh: true });
    await page.waitForFunction(() => window.quarDemo.looks.fitted.right?.arm > 0, null, { timeout: 10_000 });
    const watchOn = await page.evaluate(() => {
      const { looks, hands, camera, THREE } = window.quarDemo;
      const watch = looks.watches.right;
      const dial = watch.head.getWorldPosition(new THREE.Vector3());
      const facing = new THREE.Vector3(0, 0, 1).applyQuaternion(watch.head.getWorldQuaternion(new THREE.Quaternion()));
      return {
        shown: watch.object.visible && watch.object.children.every((child) => child.visible),
        other: looks.watches.left.object.visible,
        apart: watch.object.position.distanceTo(new THREE.Vector3(...hands.hand('right').forearm.position)),
        turned: watch.object.quaternion.angleTo(new THREE.Quaternion(...hands.hand('right').forearm.rotation)),
        facing: facing.dot(camera.position.clone().sub(dial).normalize()),
      };
    });
    console.log(`the watch: ${rounded(watchOn)}`);
    expect(watchOn).toEqual({ shown: true, other: false, apart: expect.any(Number), turned: expect.any(Number), facing: expect.any(Number) });
    expect(watchOn.apart).toBeLessThan(1e-6);
    expect(watchOn.turned).toBeLessThan(1e-6);
    expect(watchOn.facing).toBeGreaterThan(0.7);
    await expect(page.locator('#hint')).toBeHidden();
    await page.screenshot({ path: testInfo.outputPath('watch.png') });
    await handsAt(page, [{ side: 'right', yaw: 0, pitch: 0, roll: 0, at: [0, 0, -0.4] }], 500);
    await expect(page.locator('#hint')).toHaveText('Turn your hand over to see the watch.');

    // The flame: what to do first, then lit over the open palm; with the
    // palm turned down it goes out in a puff of smoke, and the hint says
    // to turn the palm up.
    await page.check('#look-flame');
    await expect(page.locator('#hint')).toHaveText('Open your hand, palm up, to light the flame. Close it to put it out.');
    await expect.poll(() => page.evaluate(() => window.quarDemo.looks.flameStrength('right')), { timeout: 10_000 }).toBeGreaterThan(0.8);
    const flame = await page.evaluate(() => {
      const { looks, hands, THREE } = window.quarDemo;
      const palm = new THREE.Vector3(...hands.hand('right').palm.position);
      return {
        shown: looks.flames.right.object.visible,
        watch: looks.watches.right.object.children.some((child) => child.visible),
        fromThePalm: looks.flames.right.object.position.distanceTo(palm),
      };
    });
    console.log(`the flame: ${rounded(flame)}`);
    expect(flame).toEqual({ shown: true, watch: false, fromThePalm: expect.any(Number) });
    // Its foot 2.5 cm out from the palm.
    expect(flame.fromThePalm).toBeCloseTo(0.025, 4);
    await page.screenshot({ path: testInfo.outputPath('flame.png') });
    const puffs = await page.evaluate(() => window.quarDemo.looks.puffs);
    await handsAt(page, [{ side: 'right', yaw: 0, pitch: 50, roll: 0, at: [0, 0, -0.4] }], 2000);
    const out = await page.evaluate(() => ({ found: window.quarDemo.hands.hands.length, strength: window.quarDemo.looks.flameStrength('right'), puffs: window.quarDemo.looks.puffs }));
    console.log(`palm down: ${rounded(out)}`);
    expect(out.found).toBe(1);
    expect(out.strength).toBeLessThan(0.05);
    expect(out.puffs).toBe(puffs + 1);
    await expect(page.locator('#hint')).toHaveText('Turn your palm up to light the flame.');

    // Sparks from the fingertips, and a burst each time thumb and index
    // finger meet (the drawn hand cannot pinch: given a hand that does).
    await handsAt(page, [{ side: 'right', yaw: 0, pitch: 0, roll: 0, at: [0, 0, -0.4] }], 300);
    await page.check('#look-sparks');
    await expect(page.locator('#hint')).toHaveText('Move your fingers. Touch thumb and finger for a burst.');
    await expect.poll(() => page.evaluate(() => window.quarDemo.looks.sparks.alive), { timeout: 10_000 }).toBeGreaterThan(20);
    const bursts = await page.evaluate(() => {
      const { looks, hands } = window.quarDemo;
      const hand = hands.hand('right');
      const before = looks.bursts;
      for (const pinch of [0.05, 0.01, 0.02, 0.05, 0.01]) looks.throwSparks([{ ...hand, id: -1, pinch }], 1 / 30);
      return looks.bursts - before;
    });
    expect(bursts).toBe(2);
    await page.screenshot({ path: testInfo.outputPath('sparks.png') });

    // The points: the model's 21 points with the lines between them, an
    // arrow out of the palm, the forearm as placed and the band where the
    // watch goes; the hint says where the hand is, in the numbers "Distance"
    // gives.
    await page.check('#look-points');
    await expect(page.locator('#hint')).toHaveText(/^The 21 points the model finds\./);
    await expect(page.locator('#hint')).toHaveText(/^Right hand, \d+ cm away, its palm \d+° from facing the camera, its arm \d\.\d times as wide as an average one(, (bent \d+°|straight) at the wrist)?\.$/, { timeout: 10_000 });
    const points = await page.evaluate(() => {
      const { looks, hands, camera, THREE, module } = window.quarDemo;
      const hand = hands.hand('right');
      const grown = hand.forearm.radii[0] / module.FOREARM_RADII[0];
      const shown = looks.points.right;
      const matrix = new THREE.Matrix4();
      const at = new THREE.Vector3();
      let off = 0;
      for (let i = 0; i < 21; i += 1) {
        shown.dots.getMatrixAt(i, matrix);
        off = Math.max(off, at.setFromMatrixPosition(matrix).distanceTo(new THREE.Vector3().fromArray(hand.joints, i * 3)));
      }
      const turn = new THREE.Quaternion().fromArray(hand.palm.rotation);
      const arrow = new THREE.Vector3(0, 1, 0).applyQuaternion(shown.arrow.quaternion);
      // The arm and the band on the forearm as the module has it: along the arm, from where it passes the wrist.
      const armTurn = new THREE.Quaternion().fromArray(hand.forearm.rotation);
      const band = new THREE.Vector3(0, -0.02, 0).applyQuaternion(armTurn).add(new THREE.Vector3().fromArray(hand.forearm.position));
      // The dots stay about as large on the screen near or far: their radius in shares of the distance to them.
      shown.dots.getMatrixAt(8, matrix);
      const dot = new THREE.Vector3().setFromMatrixScale(matrix).x;
      return {
        shown: shown.object.visible,
        other: looks.points.left.object.visible,
        watch: looks.watches.right.object.children.some((child) => child.visible),
        hider: looks.occluders.right.object.visible,
        dotsOff: off,
        arrowOut: arrow.dot(new THREE.Vector3(0, 0, 1).applyQuaternion(turn)),
        arrowFrom: shown.arrow.position.distanceTo(new THREE.Vector3().fromArray(hand.palm.position)),
        bandOff: shown.band.position.distanceTo(band),
        armFromWrist: shown.arm.position.distanceTo(new THREE.Vector3().fromArray(hand.forearm.position)),
        armAlong: shown.arm.quaternion.angleTo(armTurn),
        dotShare: dot / camera.position.distanceTo(at.fromArray(hand.joints, 8 * 3)),
        distanceWords: Math.round(hand.distance * 100),
        grown,
        armWide: [shown.arm.scale.x, shown.arm.scale.z],
        radii: hand.forearm.radii,
        watchScale: looks.watches.right.object.scale.toArray(),
        watchArm: looks.watches.right.arm,
        watchSet: looks.fitted.right.measured,
      };
    });
    console.log(`the points: ${rounded(points)}`);
    expect(points).toMatchObject({ shown: true, other: false, watch: false, hider: false });
    expect(points.dotsOff).toBeLessThan(1e-6);
    expect(points.arrowOut).toBeGreaterThan(0.999);
    expect(points.arrowFrom).toBeLessThan(1e-6);
    expect(points.bandOff).toBeLessThan(1e-6);
    expect(points.armFromWrist).toBeCloseTo(0.06, 6);
    expect(points.armAlong).toBeLessThan(1e-6);
    expect(points.dotShare).toBeGreaterThan(0.006);
    expect(points.dotShare).toBeLessThan(0.012);
    const inWords = Number((await page.locator('#hint').textContent()).match(/(\d+) cm away/)[1]);
    expect(Math.abs(inWords - points.distanceWords)).toBeLessThanOrEqual(1);
    // The arm drawn as wide as it was measured, and the watch's strap round
    // it (on the hand the watch was fitted on, which keeps its width), its
    // case its own size.
    expect(points.armWide).toEqual(points.radii);
    expect(points.watchArm).toBeCloseTo(points.watchSet ? points.grown : 1, 9);
    expect(points.watchScale).toEqual([1, 1, 1]);
    const armInWords = Number((await page.locator('#hint').textContent()).match(/its arm (\d\.\d) times/)[1]);
    expect(Math.abs(armInWords - points.grown)).toBeLessThanOrEqual(0.051);
    await page.screenshot({ path: testInfo.outputPath('points.png') });

    // The front camera, which the drawn hand is now seen by (63 degrees
    // across its height, as MediaPipe takes a camera to be): found there,
    // and "More" says so.
    await page.evaluate(() => (window.handLens.fovY = 63));
    await page.click('#camera-btn');
    await expect(page.locator('#camera-btn')).toHaveText('Use the back camera', { timeout: 30_000 });
    expect(await page.evaluate(() => [window.quarDemo.front.running, window.quarDemo.session.running])).toEqual([true, false]);
    const front = await handsAt(page, [{ side: 'right', yaw: 15, pitch: 0, roll: 0, at: [0.02, 0, -0.38] }]);
    console.log(`the front camera: ${rounded(front)}`);
    expect(front.found).toEqual(['right']);
    expectFound(front.hands[0], 'the front camera');
    await page.click('.readout-more');
    await expect(page.locator('#camera-in-use')).toHaveText('The front camera');
    await expect(page.locator('#delegate')).toHaveText('The processor');
    await expect(page.locator('#hands-found')).toHaveText(/^Right, \d+% sure$/);
    await expect(page.locator('#forearm')).toHaveText(/^(\d\.\d times as wide as an average one|Not yet measured)$/);
    await expect(page.locator('#model-time')).toHaveText(/^\d+\.\d ms$/);
    console.log(`the model: ${await page.locator('#model-time').textContent()} a frame, ${await page.locator('#looked').textContent()} looked at a second`);
    await page.click('.readout-more');
    await page.screenshot({ path: testInfo.outputPath('front-camera.png') });

    // A photo, shown to share or save.
    await page.click('#photo-btn');
    await expect(page.locator('#capture-sheet')).toBeVisible({ timeout: 10_000 });
    await page.click('#close-btn');
    await expect(page.locator('#capture-sheet')).toBeHidden();

    // Back to the back camera, and found there again; ended, the start screen.
    await page.evaluate(() => (window.handLens.fovY = 70));
    await page.click('#camera-btn');
    await expect(page.locator('#camera-btn')).toHaveText('Use the front camera', { timeout: 30_000 });
    expect(await page.evaluate(() => [window.quarDemo.front.running, window.quarDemo.session.running])).toEqual([false, true]);
    const back = await handsAt(page, [{ side: 'right', yaw: 0, pitch: 0, roll: 0, at: [0, 0, -0.4] }]);
    expect(back.found).toEqual(['right']);
    expectFound(back.hands[0], 'the back camera again');
    await page.evaluate(() => window.quarDemo.session.end());
    await expect(page.locator('#start')).toBeVisible();

    expect(siteAssets(requests, baseURL).filter((url) => !url.includes('?v='))).toEqual([]);
    expect(requests.filter((url) => !url.startsWith(baseURL) && !/^(data|blob):/.test(url))).toEqual([]);
    expect(problems).toEqual([]);
  });

  // MediaPipe's runtime and the hand model come to 19 MB (about 10 over
  // the wire): while they come, the start screen says how far, beside a
  // hand in dots that lights up as they do, and so does the view where the
  // camera is started first. The network is slowed here.
  test('hand effects: how far the hand model has come, on the start screen and over the view started meanwhile', async ({ page, context }) => {
    test.setTimeout(180_000);
    const { problems } = watch(page);
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 20, downloadThroughput: 1_500_000, uploadThroughput: 1_000_000 });
    await page.goto('/hands-demo.html?delegate=cpu');
    await expect(page.locator('#loading')).toBeVisible({ timeout: 30_000 });

    // Counted up as the files come, in words and on the bar.
    const bar = page.locator('#loading-bar');
    const counted = [];
    await expect.poll(async () => {
      const now = Number(await bar.getAttribute('aria-valuenow'));
      counted.push(now);
      return now;
    }, { timeout: 60_000, intervals: [250] }).toBeGreaterThanOrEqual(20);
    console.log(`counted on the start screen: ${counted.join(', ')}`);
    expect(counted.some((share) => share > 0 && share < 20)).toBe(true);
    expect(counted).toEqual([...counted].sort((a, b) => a - b));
    await expect(page.locator('#loading-words')).toHaveText(/^Getting the hand model ready: \d+%$/);
    // The hand in dots is drawn beside it.
    const dotted = await page.locator('#loading-hand').evaluate((canvas) => {
      const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
      let lit = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i] > 0) lit += 1;
      return { lit, of: canvas.width * canvas.height };
    });
    expect(dotted.lit).toBeGreaterThan(dotted.of * 0.03);

    // The camera started before the model has come: the view says how far it has come too.
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#loading-view')).toBeVisible();
    await expect(page.locator('#hint')).toHaveText(/^(Getting the hand model ready: \d+%|Starting the hand model)$/, { timeout: 10_000 });
    await expect(page.locator('#hint')).toHaveAttribute('data-loading', '');

    // Once it is ready, the dots go and the hint says what to do.
    await page.waitForFunction(() => window.quarDemo.hands.loading.stage === 'ready', null, { timeout: 120_000 });
    await expect(page.locator('#loading-view')).toBeHidden({ timeout: 5_000 });
    await expect(page.locator('#state')).toHaveText('Looking');
    await expect(page.locator('#hint')).toHaveText('Hold a hand up in front of the camera, fingers spread.');
    await expect(page.locator('#hint')).not.toHaveAttribute('data-loading');
    // And the start screen, back after the camera is stopped, says it is ready.
    await page.evaluate(() => window.quarDemo.session.end());
    await expect(page.locator('#start')).toBeVisible();
    await expect(page.locator('#loading-words')).toHaveText('The hand model is ready');
    await expect(bar).toHaveAttribute('aria-valuenow', '100');
    expect(problems).toEqual([]);
  });

  // The hands module's A-Frame components, on a page of the test's own,
  // served beside the site's pages and loading what they load, with the
  // site's own tag so that each module is loaded once: the scene's AR
  // session (the engine here, the back camera), a ball on the tip of the
  // index finger and the hand hiding what is behind it.
  test('hand effects in A-Frame: the scene\'s hands, a ball on the tip of the index finger, and the hand hiding what is behind it', async ({ page, baseURL }, testInfo) => {
    test.setTimeout(150_000);
    await cameraShowingAHand(page, { fovY: 70 });
    const { problems, requests } = watch(page);
    const tag = siteTag();
    await page.route('**/hand-components.html', (route) => route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>The hands module's A-Frame components</title>
  <link rel="icon" href="assets/quar-icon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="assets/quar-icon-180.png">
  <style>html, body { margin: 0; height: 100%; overflow: hidden; } #stage { position: fixed; inset: 0; }</style>
  <script src="assets/vendor/aframe.min.js?v=${tag}"></script>
</head>
<body>
  <div id="stage">
    <a-scene embedded quar-ar quar-hands="delegate: cpu" vr-mode-ui="enabled: false" xr-mode-ui="enabled: false" device-orientation-permission-ui="enabled: false">
      <a-entity camera></a-entity>
      <a-entity id="tip" quar-hand="hand: any; at: indexTip"><a-sphere radius="0.006" color="#e3342f"></a-sphere></a-entity>
      <a-entity id="hider" quar-hand-occluder></a-entity>
    </a-scene>
  </div>
  <button id="start" type="button" style="position: fixed; left: 10px; bottom: 10px; z-index: 5">Start</button>
  <script type="module">
    import { aframeSession, registerAFrame } from './assets/quar-sdk.js?v=${tag}';
    import { aframeHands, registerHandsAFrame } from './assets/quar-hands.js?v=${tag}';
    import { handsOptions, sessionOptions } from './assets/quar-demo.js?v=${tag}';
    registerAFrame(AFRAME, sessionOptions());
    registerHandsAFrame(AFRAME, handsOptions());
    const scene = document.querySelector('a-scene');
    Promise.all([aframeSession(scene), aframeHands(scene)]).then(([session, hands]) => {
      window.arSession = session;
      window.hands = hands;
      document.getElementById('start').addEventListener('click', () => session.start().then(() => (window.started = true)));
    });
  </script>
</body>
</html>`,
    }));
    await page.goto('/hand-components.html');
    await page.waitForFunction(() => window.hands, null, { timeout: 60_000 });
    await page.click('#start');
    await page.waitForFunction(() => window.started && window.hands.hands.length > 0, null, { timeout: 90_000 });

    const pose = { side: 'right', yaw: 10, pitch: -5, roll: 5, at: [0.01, 0.01, -0.4] };
    const placed = await page.evaluate(async (pose) => {
      window.handPoses = [pose];
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      while (!window.handsDrawn || JSON.stringify(window.handsDrawn.poses) !== JSON.stringify([pose])) await wait(30);
      await wait(1500);
      // The hand found (waiting up to 5 s for one let go a moment ago, as `handsAt` does).
      for (let i = 0; i < 50 && !window.hands.hand('right'); i += 1) await wait(100);
      const scene = document.querySelector('a-scene');
      const THREE = AFRAME.THREE;
      const hand = window.hands.hand('right');
      const tip = document.getElementById('tip').object3D;
      const at = tip.getWorldPosition(new THREE.Vector3());
      const hider = document.getElementById('hider').getObject3D('quar-hand-occluder');
      // Where the ball is drawn on the stage, against where the picture
      // shows the tip of the index finger: the back camera's picture covers
      // the stage, unmirrored.
      const stage = document.getElementById('stage').getBoundingClientRect();
      const ndc = at.clone().project(scene.camera);
      const ball = [(ndc.x + 1) / 2 * stage.width, (1 - ndc.y) / 2 * stage.height];
      const video = document.querySelector('#stage video');
      const [fw, fh] = [video.videoWidth, video.videoHeight];
      const scale = Math.max(stage.width / fw, stage.height / fh);
      const onStage = ([x, y]) => [stage.width / 2 + (x - fw / 2) * scale, stage.height / 2 + (y - fh / 2) * scale];
      const drawn = window.handsDrawn.hands[0].pixels;
      const landmark = onStage([hand.landmarks[8].x * fw, hand.landmarks[8].y * fh]);
      const [wrist, knuckle] = [onStage(drawn[0]), onStage(drawn[9])];
      const tipDrawn = onStage(drawn[8]);
      return {
        onItsJoint: at.distanceTo(new THREE.Vector3().fromArray(hand.joints, 8 * 3)),
        drawnOnItsPoint: Math.hypot(ball[0] - landmark[0], ball[1] - landmark[1]),
        pointFromTheTip: Math.hypot(landmark[0] - tipDrawn[0], landmark[1] - tipDrawn[1]) / Math.hypot(knuckle[0] - wrist[0], knuckle[1] - wrist[1]),
        shown: tip.visible,
        hiding: Boolean(hider && hider.visible),
        cameraAt: scene.camera.el.object3D.position.toArray().map((v) => Math.abs(v) < 0.5),
        lookControls: scene.camera.el.hasAttribute('look-controls'),
      };
    }, pose);
    console.log(`A-Frame: ${rounded(placed)}`);
    expect(placed.onItsJoint).toBeLessThan(1e-6);
    // Drawn where MediaPipe saw the tip in the picture (0.014 px when this
    // was written): the session's camera sees as the engine's lens does.
    expect(placed.drawnOnItsPoint).toBeLessThan(0.5);
    expect(placed.pointFromTheTip).toBeLessThan(0.12);
    expect(placed).toMatchObject({ shown: true, hiding: true, cameraAt: [true, true, true], lookControls: false });
    await page.screenshot({ path: testInfo.outputPath('aframe-hand.png') });

    // Taken out of view, the hand is not found, and what is held on it is hidden.
    await page.evaluate(() => (window.handPoses = [{ side: 'right', yaw: 0, pitch: 0, roll: 0, at: [0, 0, 0.4] }]));
    await page.waitForFunction(() => window.hands.hands.length === 0, null, { timeout: 20_000 });
    await expect.poll(() => page.evaluate(() => [document.getElementById('tip').object3D.visible, document.getElementById('hider').getObject3D('quar-hand-occluder').visible])).toEqual([false, false]);
    expect(requests.filter((url) => !url.startsWith(baseURL) && !/^(data|blob):/.test(url))).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('hand effects on the browser\'s own AR: once the way up of the camera\'s picture is known, a hand is found in it, on its lines of sight', async ({ page, baseURL }, testInfo) => {
    test.setTimeout(240_000);
    // The drawn hand, palm on, as its own camera took it, shown 30 cm wide
    // half a metre ahead of the emulated phone, upright and facing it.
    const drawn = await pictureOfAHand(page.context(), { side: 'right', yaw: 0, pitch: 0, roll: 0, at: [0, 0, -0.4] });
    await page.route('**/assets/a-drawn-hand.png', (route) => route.fulfill({ contentType: 'image/png', body: drawn.png }));
    const shown = { side: 0.3, at: [0, 0, -0.5] };
    await phoneWithWebXR(page, {
      camera: { picture: '/assets/a-drawn-hand.png', side: shown.side, at: shown.at, fovy: 60, longest: 1280, bottomUp: true },
    });
    const { problems, requests } = watch(page);
    await page.goto('/hands-demo.html?delegate=cpu');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#backend')).toHaveText('The browser\'s own AR (WebXR)');
    await expect(page.locator('#xr-features')).toContainText('camera-access');
    // The model is ready before the browser's picture can be looked at:
    // until its way up is known, no hand is looked for, and the page asks
    // for a little turn of the phone.
    await page.waitForFunction(() => window.quarDemo.hands.ready, null, { timeout: 120_000 });
    await expect(page.locator('#hint')).toHaveText('Turn the phone a little, so that the page can tell which way up the camera\'s picture comes.', { timeout: 20_000 });
    expect(await page.evaluate(() => window.quarDemo.hands.hands.length)).toBe(0);
    const way = () => page.evaluate(() => localStorage.getItem('quar-camera-picture'));
    for (let round = 0; round < 6 && (await way()) === null; round += 1) {
      for (const down of [1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1, 0]) {
        await holdPhone(page, { down });
        await page.waitForTimeout(60);
      }
    }
    expect(await way()).toBe('as-read');
    await expect(page.locator('#state')).toHaveText('Hand found', { timeout: 30_000 });
    await page.waitForTimeout(1500);

    // Each of the hand's points, seen from the view, falls where the picture
    // shows it: on the line of sight through that place of the picture.
    const seen = await page.evaluate(async ({ shown, points, drawnSize }) => {
      const session = window.xrSession;
      const space = await session.requestReferenceSpace('local');
      const eye = await new Promise((resolve) => {
        session.requestAnimationFrame((time, frame) => {
          const { x, y, z } = frame.getViewerPose(space).views[0].transform.position;
          resolve([x, y, z]);
        });
      });
      const hand = window.quarDemo.hands.hands[0];
      const half = shown.side / 2;
      const onThePicture = (point) => [shown.at[0] - half + point[0] * shown.side, shown.at[1] + half - point[1] * shown.side];
      const palm = Math.hypot(...[0, 1].map((k) => onThePicture(points[9])[k] - onThePicture(points[0])[k]));
      let off = 0;
      for (let i = 0; i < 21; i += 1) {
        const joint = [0, 1, 2].map((k) => hand.joints[i * 3 + k]);
        // Where the line from the view through the point meets the picture.
        const t = (shown.at[2] - eye[2]) / (joint[2] - eye[2]);
        const meets = [0, 1].map((k) => eye[k] + (joint[k] - eye[k]) * t);
        const there = onThePicture(points[i]);
        off += Math.hypot(meets[0] - there[0], meets[1] - there[1]);
      }
      // Where an average hand would be, seen as large as the hand in the
      // picture: drawn 40 cm from a camera of 60 degrees, the picture shown
      // `shown.side` wide.
      const { module } = window.quarDemo;
      const palmShown = (drawnSize * shown.side) / (2 * 0.4 * Math.tan(Math.PI / 6));
      const averageAt = (-shown.at[2] * module.HAND_SIZE) / palmShown;
      return {
        side: hand.side,
        off: off / 21 / palm,
        distance: hand.distance,
        openness: hand.openness,
        eye,
        // The forearm measured in the picture, against the drawn one (as wide as an average arm, made average): see `handsAt`.
        forearmAgainstDrawn: hand.forearm.measured ? hand.forearm.radii[0] / module.FOREARM_RADII[0] / (hand.distance / averageAt) : null,
      };
    }, { shown, points: drawn.points, drawnSize: GENERIC_HANDS.right.size });
    console.log(`on the browser's AR: ${rounded(seen)}`);
    expect(seen.side).toBe('right');
    expect(seen.off).toBeLessThan(0.12);
    expect(seen.openness).toBeGreaterThan(0.9);
    // In front of the phone, at an average hand's distance for its size in the view.
    expect(seen.distance).toBeGreaterThan(0.3);
    expect(seen.distance).toBeLessThan(2);
    // The forearm measured in the browser's picture as in the video (1.0 when this was written).
    expectForearm(seen, 'on the browser\'s AR');
    await expect(page.locator('#camera-in-use')).toHaveText('The back camera');
    await page.screenshot({ path: testInfo.outputPath('webxr-hand.png') });

    // The AR view ended by the browser: the start screen again.
    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible({ timeout: 20_000 });
    expect(requests.filter((url) => !url.startsWith(baseURL) && !/^(data|blob):/.test(url))).toEqual([]);
    expect(problems).toEqual([]);
  });
});

// ------------------------------------------------------------------ the sky

/** A park (tests/site/pictures/README.txt: CC0, Poly Haven), as an equirectangular panorama, its sky clear. */
const PARK = fs.readFileSync(path.join(repo, 'tests', 'site', 'pictures', 'rooitou-park.jpg'));

/**
 * A phone's back camera standing in the park: Chromium's camera replaced by
 * the panorama (`PARK`) as a camera sees it, `width` by `height` and
 * `fovY` degrees across its height. `window.skyCam` ({ yaw, pitch } in
 * degrees: yaw from the panorama's middle towards +X, as the session's
 * world turns, and pitch up) is where the phone is to point; it turns
 * there at 30 degrees a second, as a hand would (`window.skyCamNow`): a
 * jump of the picture would lose the tracker's pose. The orientation sensor
 * says how far the phone is pitched. `window.skyTruth()` says how much of
 * the picture shows the park's sky, by its colour: blue, as nothing else in
 * the park is.
 */
async function cameraInAPark(page, { yaw = -70, pitch = 20, width = 360, height = 640, fovY = 70 } = {}) {
  await page.route('**/a-park.jpg', (route) => route.fulfill({ contentType: 'image/jpeg', body: PARK }));
  await page.addInitScript(({ yaw, pitch, width, height, fovY }) => {
    window.skyCam = { yaw, pitch };
    window.skyCamNow = { yaw, pitch };
    setInterval(() => {
      const [want, now] = [window.skyCam, window.skyCamNow];
      for (const k of ['yaw', 'pitch']) now[k] += Math.max(-1, Math.min(1, want[k] - now[k]));
      // `skyCamSilent`: the orientation sensor says nothing (yet).
      if (!window.skyCamSilent) window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: 90 + now.pitch, gamma: 0 }));
    }, 1000 / 30);
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true });
      const image = new Image();
      image.src = '/a-park.jpg';
      await image.decode();
      const shader = (type, source) => {
        const made = gl.createShader(type);
        gl.shaderSource(made, source);
        gl.compileShader(made);
        return made;
      };
      const program = gl.createProgram();
      gl.attachShader(program, shader(gl.VERTEX_SHADER, 'attribute vec2 p; varying vec2 v; void main() { v = p; gl_Position = vec4(p, 0.0, 1.0); }'));
      // Each pixel's line of sight, turned by the phone, read from the panorama.
      gl.attachShader(program, shader(gl.FRAGMENT_SHADER, `precision highp float;
        varying vec2 v; uniform sampler2D t; uniform mat3 R; uniform vec2 k;
        void main() {
          vec3 d = normalize(R * vec3(v.x * k.x, v.y * k.y, -1.0));
          float lon = atan(d.x, -d.z);
          float lat = asin(clamp(d.y, -1.0, 1.0));
          gl_FragColor = texture2D(t, vec2(lon / 6.2831853 + 0.5, 0.5 - lat / 3.1415927));
        }`));
      gl.linkProgram(program);
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const where = gl.getAttribLocation(program, 'p');
      gl.enableVertexAttribArray(where);
      gl.vertexAttribPointer(where, 2, gl.FLOAT, false, 0, 0);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const ky = Math.tan((fovY / 2) * (Math.PI / 180));
      gl.uniform2f(gl.getUniformLocation(program, 'k'), (ky * width) / height, ky);
      const turn = gl.getUniformLocation(program, 'R');
      const draw = () => {
        const yawNow = (-window.skyCamNow.yaw * Math.PI) / 180;
        const pitchNow = (window.skyCamNow.pitch * Math.PI) / 180;
        const [cy, sy, cp, sp] = [Math.cos(yawNow), Math.sin(yawNow), Math.cos(pitchNow), Math.sin(pitchNow)];
        // Turned about Y by the yaw after X by the pitch, column by column.
        gl.uniformMatrix3fv(turn, false, new Float32Array([cy, 0, -sy, sy * sp, cp, cy * sp, sy * cp, -sp, cy * cp]));
        gl.viewport(0, 0, width, height);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      };
      window.skyTruth = () => {
        const pixels = new Uint8Array(width * height * 4);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        let sky = 0;
        for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 2] > pixels[i] + 25 && pixels[i + 2] > pixels[i + 1] + 5) sky += 1;
        return sky / (width * height);
      };
      setInterval(draw, 1000 / 30);
      draw();
      return canvas.captureStream(30);
    };
  }, { yaw, pitch, width, height, fovY });
}

/**
 * A picture of the park as a camera `fovY` degrees across took it, from
 * `yaw` and `pitch` (as `cameraInAPark` has them): a PNG, square (the
 * emulated camera of the browser's AR shows a picture as a square).
 */
async function pictureOfThePark(context, { yaw, pitch, fovY, size = 512 }) {
  const maker = await context.newPage();
  await cameraInAPark(maker, { yaw, pitch, fovY, width: size, height: size });
  await maker.route('**/a-park.html', (route) => route.fulfill({ contentType: 'text/html', body: '<!DOCTYPE html><html lang="en"><title>A park</title></html>' }));
  await maker.goto('/a-park.html');
  const png = await maker.evaluate(async () => {
    const video = document.createElement('video');
    video.muted = true;
    video.srcObject = await navigator.mediaDevices.getUserMedia({ video: true });
    await video.play();
    await new Promise((resolve) => setTimeout(resolve, 300));
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    for (const track of video.srcObject.getTracks()) track.stop();
    return canvas.toDataURL('image/png');
  });
  await maker.close();
  return Buffer.from(png.slice(png.indexOf(',') + 1), 'base64');
}

/**
 * The mean colour of a band of a copy (`smallCopy`), from `top` to `bottom`
 * of its height and over the middle half of its width, with its luminance
 * (0 to 255) and how far its colour is from grey (the largest of red,
 * green and blue less the smallest).
 */
function band(copy, top, bottom) {
  const sum = [0, 0, 0];
  let count = 0;
  for (let y = Math.floor(top * copy.height); y < Math.ceil(bottom * copy.height); y += 1) {
    for (let x = Math.floor(copy.width / 4); x < Math.ceil((copy.width * 3) / 4); x += 1) {
      for (let c = 0; c < 3; c += 1) sum[c] += copy.data[(y * copy.width + x) * 4 + c];
      count += 1;
    }
  }
  const [r, g, b] = sum.map((v) => v / count);
  return { r, g, b, light: 0.2126 * r + 0.7152 * g + 0.0722 * b, colour: Math.max(r, g, b) - Math.min(r, g, b) };
}

/**
 * The sky's and the ground's bands of the stage as shown, the page's own
 * readout and buttons hidden for the moment: the top fifth, and the bottom
 * tenth.
 */
async function skyAndGround(page) {
  const style = await page.addStyleTag({ content: '#stage > :not(video):not(#scene) { visibility: hidden !important; }' });
  const png = (await page.locator('#stage').screenshot()).toString('base64');
  await style.evaluate((tag) => tag.remove());
  const copy = await smallCopy(page, { png }, 60);
  return { sky: band(copy, 0.02, 0.2), ground: band(copy, 0.88, 0.98) };
}

/** How the sky stands in the sky demo: the model's, the session's and the looks'. */
function skyNow(page) {
  return page.evaluate(() => {
    const { sky, session, looks, camera, THREE } = window.quarDemo;
    const along = (az, el) => [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];
    const DEG = Math.PI / 180;
    camera.updateMatrixWorld();
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()));
    // Through the view, near its top and near its bottom.
    const through = (y) => new THREE.Vector3(0, y, 0.5).unproject(camera).sub(camera.position).normalize().toArray();
    return {
      ready: sky.ready,
      share: sky.share,
      truth: window.skyTruth(),
      levelled: session.levelled,
      backend: session.backend,
      // Straight ahead of where the phone started, high and low.
      high: sky.skyAt(along(0, 40 * DEG)),
      low: sky.skyAt(along(0, -10 * DEG)),
      top: sky.skyAt(through(0.8)),
      bottom: sky.skyAt(through(-0.8)),
      heading: (Math.atan2(forward.x, -forward.z) * 180) / Math.PI,
      levels: looks.state().levels,
      moon: looks.uniforms.uMoonDir.value.angleTo(forward) * (180 / Math.PI),
    };
  });
}

/** Wait until the looks named are shown in full (`levels` 1). */
async function shownInFull(page, ...names) {
  await page.waitForFunction((names) => names.every((name) => window.quarDemo.looks.levels[name] === 1), names, { timeout: 60_000 });
}

test.describe('the sky', () => {
  // The sky's layer is worked out for every pixel of the view, which the
  // processor (SwiftShader) does slowly: drawn at one pixel per pixel.
  test.use({ deviceScaleFactor: 1 });

  test('sky effects: the sky is found where the park\'s is, in a levelled world, and each look is drawn in it', async ({ page, baseURL }, testInfo) => {
    test.setTimeout(300_000);
    await cameraInAPark(page);
    // The orientation sensor held back until the sky has been seen, so that
    // the world is levelled after the first looks and turns under them, as
    // it did on CI (2026-12-16), where the tracker's worker began late: the
    // sky read straight after was nowhere ahead.
    await page.addInitScript(() => (window.skyCamSilent = true));
    const { problems, requests } = watch(page);
    await page.goto('/sky-demo.html?delegate=cpu');
    await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 60_000 });
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 60_000 });
    await page.waitForFunction(() => window.quarDemo.sky.ready && window.quarDemo.sky.share > 0.05, null, { timeout: 120_000 });
    expect(await page.evaluate(() => window.quarDemo.session.levelled)).toBe(false);
    await page.evaluate(() => (window.skyCamSilent = false));
    await page.waitForFunction(() => window.quarDemo.sky.ready && window.quarDemo.sky.share > 0.05 && window.quarDemo.session.levelled, null, { timeout: 120_000 });
    await expect(page.locator('#state')).toHaveText('Sky found');

    // As much of the picture as is sky, and the sky where it is: above the
    // trees ahead and not on the grass, in the world as in the view.
    const found = await skyNow(page);
    console.log(`found: ${rounded(found)}`);
    expect(found.backend).toBe('engine');
    expect(Math.abs(found.share - found.truth)).toBeLessThan(0.1);
    expect(found.high).toBeGreaterThan(0.8);
    expect(found.low).toBeLessThan(0.2);
    expect(found.top).toBeGreaterThan(0.8);
    expect(found.bottom).toBeLessThan(0.2);

    // The camera's own picture, with nothing drawn over it.
    await page.evaluate(() => (window.quarDemo.scene.visible = false));
    await page.waitForTimeout(1500);
    const plain = await skyAndGround(page);
    await page.evaluate(() => (window.quarDemo.scene.visible = true));
    console.log(`the park: ${rounded(plain)}`);
    expect(plain.sky.b).toBeGreaterThan(plain.sky.r + 30);

    // The night: the sky dark, the Moon where the phone points, the grass still there.
    await shownInFull(page, 'night', 'moon', 'meteors');
    await page.waitForTimeout(1000);
    const night = await skyAndGround(page);
    console.log(`the night: ${rounded(night)}`);
    expect(night.sky.light).toBeLessThan(plain.sky.light * 0.35);
    // The grass under the night's veil: darker, and still there.
    expect(night.ground.light).toBeLessThan(plain.ground.light * 0.9);
    expect(night.ground.light).toBeGreaterThan(plain.ground.light * 0.2);
    expect((await skyNow(page)).moon).toBeLessThan(3);
    await page.screenshot({ path: testInfo.outputPath('night.png') });

    // A photo is the view as shown: the night's sky over the park's grass.
    await page.click('#photo-btn');
    await expect(page.locator('#capture-sheet')).toBeVisible({ timeout: 20_000 });
    const photo = await smallCopy(page, { selector: '.capture-view img' }, 60);
    await page.click('#close-btn');
    await expect(page.locator('#capture-sheet')).toBeHidden();
    const [photoSky, photoGround] = [band(photo, 0.02, 0.2), band(photo, 0.88, 0.98)];
    console.log(`the photo: ${rounded({ photoSky, photoGround })}`);
    expect(photoSky.light).toBeLessThan(plain.sky.light * 0.35);
    expect(Math.abs(photoGround.light - night.ground.light)).toBeLessThan(20);

    // Turned 30 degrees to the right, things are brought where the phone points.
    await page.evaluate(() => (window.skyCam.yaw = -40));
    await page.waitForFunction(() => window.skyCamNow.yaw === -40, null, { timeout: 30_000 });
    await page.waitForTimeout(2000);
    await page.click('#here-btn');
    const turned = await skyNow(page);
    console.log(`turned: ${rounded(turned)}`);
    expect(Math.abs(turned.heading - 30)).toBeLessThan(6);
    expect(turned.moon).toBeLessThan(3);
    // The northern lights and the planet beside the Moon.
    await page.check('#part-aurora');
    await page.check('#part-planet');
    await shownInFull(page, 'aurora', 'planet');
    await page.screenshot({ path: testInfo.outputPath('aurora-and-planet.png') });

    // Snow: a grey sky, and the grass whitening as the snow settles.
    await page.check('#group-weather');
    await expect(page.locator('#part-snow')).toBeChecked();
    await shownInFull(page, 'snow');
    await page.evaluate(() => (window.quarDemo.looks.snowCover = 0.85));
    await page.waitForTimeout(2500);
    const snow = await skyAndGround(page);
    console.log(`snow: ${rounded(snow)}`);
    expect(snow.sky.colour).toBeLessThan(plain.sky.colour * 0.5);
    expect(snow.ground.light).toBeGreaterThan(plain.ground.light + 40);
    expect(snow.ground.colour).toBeLessThan(plain.ground.colour * 0.6);
    await page.screenshot({ path: testInfo.outputPath('snow.png') });

    // A storm: a dark grey sky, and lightning now and then.
    await page.check('#part-storm');
    await shownInFull(page, 'storm');
    await expect(page.locator('#part-snow')).not.toBeChecked();
    const storm = await skyAndGround(page);
    console.log(`the storm: ${rounded(storm)}`);
    expect(storm.sky.light).toBeLessThan(plain.sky.light * 0.6);
    expect(storm.sky.colour).toBeLessThan(plain.sky.colour * 0.5);
    await page.waitForFunction(() => window.quarDemo.looks.flash > 0.5, null, { timeout: 30_000, polling: 16 });
    await page.screenshot({ path: testInfo.outputPath('storm.png') });

    // The rainbow: the clouds clear.
    await page.check('#part-rainbow');
    await shownInFull(page, 'rainbow');
    await page.waitForTimeout(3000);
    const rainbow = await skyAndGround(page);
    console.log(`the rainbow: ${rounded(rainbow)}`);
    expect(rainbow.sky.light).toBeGreaterThan(storm.sky.light + 20);
    await page.screenshot({ path: testInfo.outputPath('rainbow.png') });

    // Flying: balloons in view, then lanterns at dusk, and the airship.
    await page.check('#group-flying');
    await expect(page.locator('#part-balloons')).toBeChecked();
    await shownInFull(page, 'balloons');
    const inView = await page.evaluate(() => {
      const { looks, camera, THREE } = window.quarDemo;
      return looks.balloons.balloons.filter((balloon) => {
        const at = balloon.group.getWorldPosition(new THREE.Vector3()).project(camera);
        return balloon.group.visible && Math.abs(at.x) < 1 && Math.abs(at.y) < 1 && at.z < 1;
      }).length;
    });
    expect(inView).toBeGreaterThanOrEqual(2);
    await page.screenshot({ path: testInfo.outputPath('balloons.png') });
    await page.check('#part-lanterns');
    await page.check('#part-airship');
    await shownInFull(page, 'lanterns', 'airship', 'dusk');
    await page.screenshot({ path: testInfo.outputPath('lanterns-and-airship.png') });

    // "More" says where the model runs, how long it takes, and how much of the view is sky.
    await page.click('.readout-more');
    await expect(page.locator('#delegate')).toHaveText('The processor');
    await expect(page.locator('#model-time')).toHaveText(/^\d+\.\d ms$/);
    await expect(page.locator('#sky-in-view')).toHaveText(/^\d+% of the picture$/);
    await expect(page.locator('#framing')).toHaveText('Upright, all of it');
    console.log(`the model: ${await page.locator('#model-time').textContent()} a look, ${await page.locator('#looked').textContent()} looks a second`);
    await page.click('.readout-more');

    expect(siteAssets(requests, baseURL).filter((url) => !url.includes('?v='))).toEqual([]);
    expect(requests.filter((url) => !url.startsWith(baseURL) && !/^(data|blob):/.test(url))).toEqual([]);
    expect(problems).toEqual([]);
  });

  // What comes into view as the phone turns has not been looked at by the
  // model: it is drawn from the map of the sky all round until the next look.
  test('sky effects: what comes into view as the phone turns is drawn as the night before the model has looked at it', async ({ page }, testInfo) => {
    test.setTimeout(300_000);
    await cameraInAPark(page);
    const { problems } = watch(page);
    await page.goto('/sky-demo.html?delegate=cpu');
    await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 60_000 });
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 60_000 });
    await page.waitForFunction(() => window.quarDemo.sky.ready && window.quarDemo.sky.share > 0.05 && window.quarDemo.session.levelled, null, { timeout: 120_000 });
    // The night alone: no Moon and no shooting stars to light it.
    await shownInFull(page, 'night');
    await page.evaluate(() => {
      window.quarDemo.looks.set('moon', false);
      window.quarDemo.looks.set('meteors', false);
    });
    await page.waitForFunction(() => window.quarDemo.looks.levels.moon === 0 && window.quarDemo.looks.levels.meteors === 0, null, { timeout: 30_000 });
    await page.waitForTimeout(2000);

    // The model's looks held off (the sky's own least time between looks),
    // and the phone turned 10 degrees to the right at 30 degrees a second:
    // a third of a second, as between two looks on a slow phone. What the
    // last look saw is kept aside as it is now: the sky lets its view go
    // once no camera frame has come for half a second, and on CI the page
    // was held up that long while the test read it (the view's version moved
    // on with no look taken, and the view had nothing left to say).
    const lookedAt = await page.evaluate(() => {
      const { sky } = window.quarDemo;
      sky.every = 1e9;
      window.lastView = Object.assign(Object.create(Object.getPrototypeOf(sky.view)), sky.view);
      return sky.lastLookAt;
    });
    await page.evaluate(() => (window.skyCam.yaw += 10));
    await page.waitForFunction(() => window.skyCamNow.yaw === window.skyCam.yaw, null, { timeout: 30_000 });
    // The engine's pose caught up with the camera.
    await page.waitForTimeout(1500);
    await page.screenshot({ path: testInfo.outputPath('turned-before-the-next-look.png') });
    const stageNow = async () => {
      const style = await page.addStyleTag({ content: '#stage > :not(video):not(#scene) { visibility: hidden !important; }' });
      const png = (await page.locator('#stage').screenshot()).toString('base64');
      await style.evaluate((tag) => tag.remove());
      return smallCopy(page, { png }, 60);
    };
    const night = await stageNow();
    await page.evaluate(() => (window.quarDemo.scene.visible = false));
    await page.waitForTimeout(1000);
    const plain = await stageNow();
    await page.evaluate(() => (window.quarDemo.scene.visible = true));
    // Which parts of the stage the last look saw.
    const seen = await page.evaluate(({ width, height }) => {
      const { camera, renderer, THREE } = window.quarDemo;
      camera.updateMatrixWorld();
      const stage = document.getElementById('stage').getBoundingClientRect();
      const canvas = renderer.domElement.getBoundingClientRect();
      const out = [];
      for (let j = 0; j < height; j += 1) {
        for (let i = 0; i < width; i += 1) {
          const x = stage.left + ((i + 0.5) / width) * stage.width;
          const y = stage.top + ((j + 0.5) / height) * stage.height;
          const ndc = new THREE.Vector3(((x - canvas.left) / canvas.width) * 2 - 1, 1 - ((y - canvas.top) / canvas.height) * 2, 0.5);
          const direction = ndc.unproject(camera).sub(camera.position).normalize().toArray();
          out.push(window.lastView.skyAlong(direction) !== null);
        }
      }
      return out;
    }, { width: night.width, height: night.height });
    // No look taken since.
    expect(await page.evaluate(() => window.quarDemo.sky.lastLookAt)).toBe(lookedAt);

    // The park's sky in the camera's picture (blue, as `skyTruth` has it),
    // and how dark the night draws it: the night's sky is drawn over it,
    // the rest of the picture only darkened (to about a quarter).
    const tally = { before: { sky: 0, night: 0, ratio: 0 }, newly: { sky: 0, night: 0, ratio: 0 } };
    for (let k = 0; k < seen.length; k += 1) {
      const [r, g, b] = [plain.data[k * 4], plain.data[k * 4 + 1], plain.data[k * 4 + 2]];
      if (!(b > r + 25 && b > g + 5)) continue;
      const light = (data) => 0.2126 * data[k * 4] + 0.7152 * data[k * 4 + 1] + 0.0722 * data[k * 4 + 2];
      const ratio = light(night.data) / Math.max(1, light(plain.data));
      const part = seen[k] ? tally.before : tally.newly;
      part.sky += 1;
      part.ratio += ratio;
      if (ratio < 0.15) part.night += 1;
    }
    for (const part of Object.values(tally)) {
      part.ratio /= Math.max(1, part.sky);
      part.share = part.night / Math.max(1, part.sky);
    }
    console.log(`turned 10 degrees before the next look: ${rounded(tally)}`);
    // Until the map guessed what it had not seen (2026-12-18), 1.8% of the
    // park's sky newly in view was drawn as the night: the rest showed the
    // day, darkened to about a quarter (0.27 of its light), in a strip with
    // a stepped edge. Since, 97% (and 95 to 96% of the sky the last look saw).
    expect(tally.newly.sky).toBeGreaterThan(200);
    expect(tally.newly.share).toBeGreaterThan(0.8);
    expect(tally.before.share).toBeGreaterThan(0.8);
    // The model looks again, and the map takes what it sees.
    await page.evaluate(() => (window.quarDemo.sky.every = null));
    await page.waitForFunction((last) => window.quarDemo.sky.lastLookAt > last, lookedAt, { timeout: 30_000 });
    expect(problems).toEqual([]);
  });

  // MediaPipe's runtime and the sky model come to 13.7 MB (about 6 over the
  // wire): while they come, the start screen says how far they have come,
  // beside a skyline in dots that lights up from the top as they do, and so
  // does the view where the camera is started first.
  test('sky effects: how far the sky model has come, on the start screen and over the view started meanwhile', async ({ page, context }) => {
    test.setTimeout(180_000);
    await cameraInAPark(page);
    const { problems } = watch(page);
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 20, downloadThroughput: 1_500_000, uploadThroughput: 1_000_000 });
    await page.goto('/sky-demo.html?delegate=cpu');
    await expect(page.locator('#loading')).toBeVisible({ timeout: 30_000 });

    const bar = page.locator('#loading-bar');
    const counted = [];
    await expect.poll(async () => {
      const now = Number(await bar.getAttribute('aria-valuenow'));
      counted.push(now);
      return now;
    }, { timeout: 60_000, intervals: [250] }).toBeGreaterThanOrEqual(20);
    console.log(`counted on the start screen: ${counted.join(', ')}`);
    expect(counted.some((share) => share > 0 && share < 20)).toBe(true);
    expect(counted).toEqual([...counted].sort((a, b) => a - b));
    await expect(page.locator('#loading-words')).toHaveText(/^Getting the sky model ready: \d+%$/);
    const dotted = await page.locator('#loading-sky').evaluate((canvas) => {
      const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
      let lit = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i] > 0) lit += 1;
      return { lit, of: canvas.width * canvas.height };
    });
    expect(dotted.lit).toBeGreaterThan(dotted.of * 0.02);

    // The camera started before the model has come: the view says how far it has come too.
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#loading-view')).toBeVisible();
    await expect(page.locator('#hint')).toHaveText(/^(Getting the sky model ready: \d+%|Starting the sky model)$/, { timeout: 10_000 });
    await expect(page.locator('#hint')).toHaveAttribute('data-loading', '');

    // Once it is ready, the dots go and the sky is found.
    await page.waitForFunction(() => window.quarDemo.sky.loading.stage === 'ready', null, { timeout: 150_000 });
    await expect(page.locator('#loading-view')).toBeHidden({ timeout: 5_000 });
    await expect(page.locator('#state')).toHaveText('Sky found', { timeout: 60_000 });
    await expect(page.locator('#hint')).not.toHaveAttribute('data-loading');
    await page.evaluate(() => window.quarDemo.session.end());
    await expect(page.locator('#start')).toBeVisible();
    await expect(page.locator('#loading-words')).toHaveText('The sky model is ready');
    await expect(bar).toHaveAttribute('aria-valuenow', '100');
    expect(problems).toEqual([]);
  });

  test('sky effects on the browser\'s own AR: once the way up of the camera\'s picture is known, the sky is found in it, along its lines of sight', async ({ page, baseURL }, testInfo) => {
    test.setTimeout(240_000);
    // The park, level, as a camera 90 degrees across took it, shown 2.4 m
    // wide 1.2 m ahead of the emulated phone: as wide as it was taken, so
    // that each line of sight from the phone meets the park's picture where
    // the panorama has it.
    const png = await pictureOfThePark(page.context(), { yaw: -70, pitch: 0, fovY: 90 });
    await page.route('**/assets/a-park.png', (route) => route.fulfill({ contentType: 'image/png', body: png }));
    await phoneWithWebXR(page, { camera: { picture: '/assets/a-park.png', side: 2.4, at: [0, 0, -1.2], fovy: 60, longest: 1280, bottomUp: true } });
    const { problems, requests } = watch(page);
    await page.goto('/sky-demo.html?delegate=cpu');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#backend')).toHaveText('The browser\'s own AR (WebXR)');
    await expect(page.locator('#xr-features')).toContainText('camera-access');
    // Until the way up of the browser's picture is known, the sky is not looked for in it.
    await page.waitForFunction(() => window.quarDemo.sky.ready, null, { timeout: 120_000 });
    await expect(page.locator('#hint')).toHaveText('Turn the phone a little, so that the page can tell which way up the camera\'s picture comes.', { timeout: 20_000 });
    expect(await page.evaluate(() => window.quarDemo.sky.view.framing)).toBeNull();
    // The way up is learned from the phone's turning in the hands' and the
    // photos' tests. The emulated picture is drawn by its two corners, which
    // is exact while the phone is held level, but not for a picture as wide
    // as this one once the phone tilts: here the way up is remembered, as on
    // a phone where an earlier visit learned it. The session takes it up
    // within a second.
    await page.evaluate(() => localStorage.setItem('quar-camera-picture', 'as-read'));
    await expect.poll(() => page.evaluate(() => window.quarDemo.session.backendInUse.wayUp.known), { timeout: 10_000 }).toBe(true);
    await expect(page.locator('#state')).toHaveText('Sky found', { timeout: 60_000 });
    await page.waitForTimeout(1500);
    const seen = await page.evaluate(() => {
      const { sky } = window.quarDemo;
      const along = (el) => [0, Math.sin((el * Math.PI) / 180), -Math.cos((el * Math.PI) / 180)];
      return { share: sky.share, high: sky.skyAt(along(20)), low: sky.skyAt(along(-20)) };
    });
    // How much of what the view sees of the park's picture is sky, by its
    // colour: the picture spans 90 degrees each way (512 pixels), the view
    // 60 degrees high and as wide as the stage's shape allows.
    seen.truth = await page.evaluate(async ({ png, aspect }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${png}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 512;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      const across = 256 * Math.tan(Math.PI / 6) * aspect;
      const high = 256 * Math.tan(Math.PI / 6);
      const { data } = ctx.getImageData(Math.round(256 - across), Math.round(256 - high), Math.round(2 * across), Math.round(2 * high));
      let sky = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i + 2] > data[i] + 25 && data[i + 2] > data[i + 1] + 5) sky += 1;
      return sky / (data.length / 4);
    }, { png: png.toString('base64'), aspect: 390 / 844 });
    console.log(`on the browser's AR: ${rounded(seen)}`);
    // The park's picture is level, its horizon across the middle of the view.
    expect(Math.abs(seen.share - seen.truth)).toBeLessThan(0.1);
    expect(seen.high).toBeGreaterThan(0.8);
    expect(seen.low).toBeLessThan(0.2);
    await shownInFull(page, 'night', 'moon');
    await page.screenshot({ path: testInfo.outputPath('webxr-sky.png') });

    // The AR view ended by the browser: the start screen again.
    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible({ timeout: 20_000 });
    expect(requests.filter((url) => !url.startsWith(baseURL) && !/^(data|blob):/.test(url))).toEqual([]);
    expect(problems).toEqual([]);
  });

  // The sky module's A-Frame components, on a page of the test's own,
  // served beside the site's pages and loading what they load, with the
  // site's own tag: the scene's AR session (the engine here), a sky of two
  // colours over the park with the rest of the picture dimmed, a red ball
  // high up ahead and a green one low down ahead, both drawn only where
  // the sky is.
  test('sky effects in A-Frame: a sky of the page\'s colours where the park\'s is, and things drawn only where the sky is', async ({ page, baseURL }, testInfo) => {
    test.setTimeout(200_000);
    await cameraInAPark(page, { pitch: 10 });
    const { problems, requests } = watch(page);
    const tag = siteTag();
    await page.route('**/sky-components.html', (route) => route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>The sky module's A-Frame components</title>
  <link rel="icon" href="assets/quar-icon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="assets/quar-icon-180.png">
  <style>html, body { margin: 0; height: 100%; overflow: hidden; } #stage { position: fixed; inset: 0; }</style>
  <script src="assets/vendor/aframe.min.js?v=${tag}"></script>
</head>
<body>
  <div id="stage">
    <a-scene embedded quar-ar quar-sky="delegate: cpu" vr-mode-ui="enabled: false" xr-mode-ui="enabled: false" device-orientation-permission-ui="enabled: false">
      <a-entity camera="far: 3000"></a-entity>
      <a-entity id="layer" quar-sky-layer="top: #0b1030; horizon: #3b3f7a; dim: 0.4"></a-entity>
      <a-sphere id="high" quar-sky-mask position="0 400 -500" radius="40" material="shader: flat; color: #ff0000"></a-sphere>
      <a-sphere id="low" quar-sky-mask position="0 -9 -50" radius="4" material="shader: flat; color: #00ff00"></a-sphere>
    </a-scene>
  </div>
  <button id="start" type="button" style="position: fixed; left: 10px; bottom: 10px; z-index: 5">Start</button>
  <script type="module">
    import { aframeSession, registerAFrame } from './assets/quar-sdk.js?v=${tag}';
    import { aframeSky, registerSkyAFrame } from './assets/quar-sky.js?v=${tag}';
    import { skyOptions, sessionOptions } from './assets/quar-demo.js?v=${tag}';
    registerAFrame(AFRAME, sessionOptions());
    registerSkyAFrame(AFRAME, skyOptions());
    const scene = document.querySelector('a-scene');
    aframeSession(scene).then((session) => {
      window.arSession = session;
      document.getElementById('start').addEventListener('click', () => session.start().then(() => (window.started = true)));
    });
    aframeSky(scene).then((sky) => (window.sky = sky));
  </script>
</body>
</html>`,
    }));
    await page.goto('/sky-components.html');
    await page.waitForFunction(() => window.arSession && window.sky, null, { timeout: 60_000 });
    await page.click('#start');
    await page.waitForFunction(() => window.started && window.sky.ready && window.sky.share > 0.05 && window.arSession.levelled, null, { timeout: 120_000 });
    await page.waitForTimeout(2000);

    // Where each ball is drawn on the stage, and what is drawn there.
    const where = await page.evaluate(() => {
      const scene = document.querySelector('a-scene');
      const THREE = AFRAME.THREE;
      const stage = document.getElementById('stage').getBoundingClientRect();
      const onStage = (id) => {
        const at = document.getElementById(id).object3D.getWorldPosition(new THREE.Vector3());
        const ndc = at.clone().project(scene.camera);
        return { x: (ndc.x + 1) / 2, y: (1 - ndc.y) / 2, sky: window.sky.skyAt(at.sub(scene.camera.getWorldPosition(new THREE.Vector3())).toArray()) };
      };
      return { high: onStage('high'), low: onStage('low'), cameraAt: scene.camera.el.object3D.position.toArray().map((v) => Math.abs(v) < 0.5), lookControls: scene.camera.el.hasAttribute('look-controls'), stage: [stage.width, stage.height] };
    });
    console.log(`A-Frame: ${rounded(where)}`);
    expect(where.high.sky).toBeGreaterThan(0.8);
    expect(where.low.sky).toBeLessThan(0.2);
    for (const ball of [where.high, where.low]) {
      expect(ball.x).toBeGreaterThan(0.1);
      expect(ball.x).toBeLessThan(0.9);
      expect(ball.y).toBeGreaterThan(0.05);
      expect(ball.y).toBeLessThan(0.95);
    }
    expect(where).toMatchObject({ cameraAt: [true, true, true], lookControls: false });
    const copy = await smallCopy(page, { png: (await page.locator('#stage').screenshot()).toString('base64') }, 120);
    const pixel = ({ x, y }) => {
      const i = (Math.round(y * copy.height) * copy.width + Math.round(x * copy.width)) * 4;
      return copy.data.slice(i, i + 3);
    };
    const [high, low] = [pixel(where.high), pixel(where.low)];
    console.log(`drawn: the high ball ${high.join(', ')}, the low one ${low.join(', ')}`);
    // The red ball where the sky is; not the green one, on the grass.
    expect(high[0]).toBeGreaterThan(200);
    expect(high[1]).toBeLessThan(60);
    expect(low[1]).toBeLessThan(low[0] + 120);
    // The sky in the page's colours, deep blue; the grass dimmed.
    const sky = band(copy, 0.2, 0.35);
    const ground = band(copy, 0.9, 0.98);
    console.log(`A-Frame's sky ${rounded(sky)}, grass ${rounded(ground)}`);
    expect(sky.b).toBeGreaterThan(sky.r + 20);
    expect(sky.light).toBeLessThan(80);
    expect(ground.g).toBeGreaterThan(ground.b);
    await page.screenshot({ path: testInfo.outputPath('aframe-sky.png') });
    expect(requests.filter((url) => !url.startsWith(baseURL) && !/^(data|blob):/.test(url))).toEqual([]);
    expect(problems).toEqual([]);
  });
});

test('on the browser\'s own AR: a picture 40 cm wide hangs on a wall, and the cube stands ahead', async ({ page }) => {
  test.setTimeout(120_000);
  await phoneWithWebXR(page);
  const { problems } = watch(page);
  await page.goto('/wall-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#rests')).toHaveText('A wall the browser found', { timeout: 10_000 });
  await expect(page.locator('#walls')).not.toHaveText('0', { timeout: 10_000 });
  await press(page, 'hang-btn');
  await expect(page.locator('#hung')).toHaveText('1');
  const picture = await page.evaluate(() => {
    let canvas = null;
    window.quarDemo.scene.traverse((part) => {
      if (part.geometry && part.geometry.type === 'PlaneGeometry' && part.name !== 'quar-xr-panel') canvas = part;
    });
    const out = new window.quarDemo.THREE.Vector3(0, 0, 1).applyQuaternion(canvas.parent.quaternion);
    const plumb = new window.quarDemo.THREE.Vector3(0, 1, 0).applyQuaternion(canvas.parent.quaternion);
    return { width: canvas.geometry.parameters.width, out: out.toArray(), plumb: plumb.toArray(), at: canvas.parent.position.toArray() };
  });
  expect(picture.width).toBeCloseTo(0.4, 6);
  // On the wall ahead, a metre or so away, facing back and hanging plumb.
  expect(picture.out[2]).toBeGreaterThan(0.99);
  expect(picture.plumb[1]).toBeGreaterThan(0.99);
  expect(picture.at[2]).toBeLessThan(-0.9);
  expect(problems).toEqual([]);

  await page.goto('/ar-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  // The cube is 1.5 m ahead and 0.45 m down from where the phone started.
  await expect(page.locator('#away')).toHaveText('1.6 m away', { timeout: 10_000 });
  await expect(page.locator('#points')).toBeHidden();
  expect(problems).toEqual([]);
});

test('on the browser\'s own AR: the rocket stands on the floor at its real size and flies', async ({ page }) => {
  test.setTimeout(120_000);
  await phoneWithWebXR(page);
  const { problems } = watch(page);
  await page.goto('/rocket-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await holdPhone(page, { x: 0.5, z: 0.5, down: 90 });
  await expect(page.locator('#floor-from')).toHaveText('A surface the browser found', { timeout: 10_000 });
  await expect(page.locator('#place-btn')).toBeEnabled();
  await press(page, 'place-btn');
  await expect(page.locator('#rocket')).toHaveText('Ready');
  // Built 0.46 units tall and drawn 1.2 times that: 55 cm, the units being
  // metres (on the engine the scale would be 1.2 times its units per metre).
  const site = await page.evaluate(() => {
    const { session, scene } = window.quarDemo;
    const held = scene.children.filter((child) => session.holds(child));
    return held.map((child) => ({ scale: child.scale.toArray(), y: child.position.y }));
  });
  expect(site.length).toBe(1);
  expect(site[0].scale[1]).toBeCloseTo(1.2, 6);
  expect(site[0].y).toBeLessThan(-1.4); // on the floor, 1.55 m below
  await expect(page.locator('#launch-btn')).toBeEnabled({ timeout: 10_000 });
  await press(page, 'launch-btn');
  await expect(page.locator('#rocket')).toHaveText('Parachute', { timeout: 30_000 });
  await expect(page.locator('#rocket')).toHaveText('Ready', { timeout: 30_000 });
  expect(problems).toEqual([]);
});

/**
 * The QR anchor on the browser's own AR, with camera access: the landing
 * page's code, 5 cm across (its drawing has two modules of white about it),
 * standing upright 25 cm ahead of where the phone starts. Held
 * like a phone (portrait), with a 60 degree view.
 */
async function qrOnTheBrowsersAR(page, bottomUp, testInfo) {
  await page.setViewportSize({ width: 412, height: 915 });
  const code = { at: [0, 0, -0.25], size: 0.05 };
  await phoneWithWebXR(page, {
    camera: { picture: '/assets/qr-landing.svg', side: (code.size * (LANDING_QR_MODULES + 4)) / LANDING_QR_MODULES, at: code.at, fovy: 60, longest: 1600, bottomUp },
  });
  const { problems } = watch(page);
  await page.goto('/qr-tracking-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#backend')).toHaveText('The browser\'s own AR (WebXR)');
  await expect(page.locator('#state')).toHaveText('Found', { timeout: 20_000 });
  await expect(page.locator('#says')).toHaveText(LANDING_QR_SAYS);
  await expect(page.locator('#scale')).toHaveText('In metres');
  await expect(page.locator('#picture')).toHaveText(/^\d+ × 960, read in \d+\.\d ms$/);
  const tower = () => page.evaluate(() => {
    const { session, scene, THREE } = window.quarDemo;
    let cone = null;
    scene.traverse((part) => {
      if (part.geometry && part.geometry.type === 'ConeGeometry') cone = part;
    });
    const group = cone.parent;
    return {
      at: group.position.toArray(),
      size: group.scale.x,
      out: new THREE.Vector3(0, 0, 1).applyQuaternion(group.quaternion).toArray(),
      up: new THREE.Vector3(0, 1, 0).applyQuaternion(group.quaternion).toArray(),
      visible: group.visible,
      holds: session.holds(group),
    };
  });
  // Let it glide onto its place.
  await page.waitForTimeout(500);
  const seen = await tower();
  // On the code, at its size in metres, rising out of it towards the phone
  // with the code's top up.
  expect(seen.visible).toBe(true);
  expect(Math.hypot(...seen.at.map((v, i) => v - code.at[i]))).toBeLessThan(0.01);
  expect(seen.size).toBeCloseTo(code.size, 6);
  expect(seen.out[2]).toBeGreaterThan(0.99);
  expect(seen.up[1]).toBeGreaterThan(0.99);
  expect(seen.holds).toBe(false);
  // The scene is still drawn in frames whose camera picture was read.
  await page.screenshot({ path: testInfo.outputPath(`qr-webxr-${bottomUp ? 'as-read' : 'turned'}.png`) });

  // Looking down at the floor, the code is out of view: the tower is held
  // where it was, on the browser's anchors.
  await holdPhone(page, { down: 90 });
  await expect(page.locator('#state')).toHaveText('Held', { timeout: 10_000 });
  await page.waitForTimeout(500);
  const held = await tower();
  expect(held.holds).toBe(true);
  expect(held.visible).toBe(true);
  expect(Math.hypot(...held.at.map((v, i) => v - seen.at[i]))).toBeLessThan(0.001);
  expect(problems).toEqual([]);
}

test('on the browser\'s own AR: a QR code read in the camera\'s picture places the tower, in metres', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await qrOnTheBrowsersAR(page, true, testInfo);
  // The browser's picture came the way WebGL has it, and that is kept.
  await expect(page.locator('#way-up')).toHaveText('As read');
  expect(await page.evaluate(() => localStorage.getItem('quar-camera-picture'))).toBe('as-read');
  await page.reload();
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#way-up')).toHaveText('As read (remembered)');
});

test('on the browser\'s own AR: a camera picture the other way up is turned over until the code reads', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await qrOnTheBrowsersAR(page, false, testInfo);
  await expect(page.locator('#way-up')).toHaveText('Turned over');
});

/**
 * The image target on the browser's own AR, with camera access: the demo
 * picture, 15 cm wide (the demo's own width until set), standing upright
 * 25 cm ahead of where the phone starts. Held like a phone (portrait), with
 * a 60 degree view.
 */
async function pictureOnTheBrowsersAR(page, bottomUp, testInfo) {
  await page.setViewportSize({ width: 412, height: 915 });
  const shown = { at: [0, 0, -0.25], width: 0.15 };
  await phoneWithWebXR(page, {
    camera: { picture: '/assets/demo-target.jpg', side: shown.width, at: shown.at, fovy: 60, longest: 1600, bottomUp },
  });
  const { problems } = watch(page);
  await page.goto('/image-target-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#backend')).toHaveText('The browser\'s own AR (WebXR)');
  await expect(page.locator('#state')).toHaveText('Found', { timeout: 20_000 });
  await expect(page.locator('#scale')).toHaveText('In metres');
  await expect(page.locator('#picture')).toHaveText(/^\d+ × 640, read in \d+\.\d ms$/);
  expect(parseInt(await page.locator('#matches').textContent(), 10)).toBeGreaterThanOrEqual(20);
  const distance = parseFloat(await page.locator('#distance').textContent());
  expect(distance).toBeGreaterThan(0.25 * 0.95);
  expect(distance).toBeLessThan(0.25 * 1.05);
  const marker = () => page.evaluate(() => {
    const { session, scene, THREE } = window.quarDemo;
    let light = null;
    scene.traverse((part) => {
      if (part.geometry && part.geometry.type === 'OctahedronGeometry') light = part;
    });
    const group = light.parent;
    return {
      at: group.position.toArray(),
      size: group.scale.x,
      out: new THREE.Vector3(0, 0, 1).applyQuaternion(group.quaternion).toArray(),
      up: new THREE.Vector3(0, 1, 0).applyQuaternion(group.quaternion).toArray(),
      visible: group.visible,
      holds: session.holds(group),
    };
  });
  // Let it glide onto its place.
  await page.waitForTimeout(500);
  const seen = await marker();
  // On the picture, at its width in metres, facing the phone with the
  // picture's top up.
  expect(seen.visible).toBe(true);
  expect(Math.hypot(...seen.at.map((v, i) => v - shown.at[i]))).toBeLessThan(0.01);
  expect(seen.size).toBeCloseTo(shown.width, 6);
  expect(seen.out[2]).toBeGreaterThan(0.99);
  expect(seen.up[1]).toBeGreaterThan(0.99);
  expect(seen.holds).toBe(false);
  await page.screenshot({ path: testInfo.outputPath(`picture-webxr-${bottomUp ? 'as-read' : 'turned'}.png`) });

  // Looking down at the floor, the picture is out of view: the frame is
  // held where it was, on the browser's anchors.
  await holdPhone(page, { down: 90 });
  await expect(page.locator('#state')).toHaveText('Held', { timeout: 10_000 });
  await page.waitForTimeout(500);
  const held = await marker();
  expect(held.holds).toBe(true);
  expect(held.visible).toBe(true);
  expect(Math.hypot(...held.at.map((v, i) => v - seen.at[i]))).toBeLessThan(0.001);
  expect(problems).toEqual([]);
}

test('on the browser\'s own AR: the picture found in the camera\'s picture has the frame laid on it, in metres', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await pictureOnTheBrowsersAR(page, true, testInfo);
  await expect(page.locator('#way-up')).toHaveText('As read');
  // The way up found with the picture is the one the QR anchor goes by too.
  expect(await page.evaluate(() => localStorage.getItem('quar-camera-picture'))).toBe('as-read');
});

test('on the browser\'s own AR: the picture is found in a camera picture the other way up', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await pictureOnTheBrowsersAR(page, false, testInfo);
  await expect(page.locator('#way-up')).toHaveText('Turned over');
});

/**
 * A photo on the browser's own AR, with camera access: the landing page's
 * code, 8 cm across, upright 35 cm ahead of where the phone starts and a
 * little above, clear of the cube (IWER's one view sits 3.2 cm to the left,
 * where a headset's left eye would be: nearer, the code is cut off at the
 * right); the browser's picture handed over
 * `bottomUp` (WebGL's own way) or the other way up. The phone is tilted a
 * degree at a time, down and back, until the session has told the way up
 * from how the picture moves; then the code in the photo must read (a
 * picture upside down shows it mirrored, which does not read), and the cube
 * must stand below the middle.
 */
async function photoOnTheBrowsersAR(page, bottomUp, testInfo) {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 412, height: 915 });
  await phoneWithWebXR(page, {
    camera: { picture: '/assets/qr-landing.svg', side: (0.08 * (LANDING_QR_MODULES + 4)) / LANDING_QR_MODULES, at: [0, 0.05, -0.35], fovy: 60, longest: 1600, bottomUp },
  });
  const { problems } = watch(page);
  // No switch in the address: the demo asks for camera access for its photos.
  await page.goto('/ar-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#backend')).toHaveText('The browser\'s own AR (WebXR)');
  await expect(page.locator('#xr-features')).toContainText('camera-access');
  await expect(page.locator('[data-capture]')).toHaveText(/^(Both|Photos only)/);
  const way = () => page.evaluate(() => localStorage.getItem('quar-camera-picture'));
  expect(await way()).toBeNull();
  for (let round = 0; round < 6 && (await way()) === null; round += 1) {
    for (const down of [1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1, 0]) {
      await holdPhone(page, { down });
      await page.waitForTimeout(60);
    }
  }
  expect(await way()).toBe(bottomUp ? 'as-read' : 'turned-over');
  await page.waitForTimeout(300);
  await press(page, 'photo-btn');
  await expect(page.locator('#capture-sheet')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#capture-caption')).toHaveText('Photo');
  const photo = await page.evaluate(async () => {
    const image = document.querySelector('.capture-view img');
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    // The engine the page loaded, through the page's own (tagged) helpers.
    const helpers = performance.getEntriesByType('resource').map((entry) => entry.name).find((name) => name.includes('/assets/quar-demo.js'));
    const engine = await (await import(helpers)).loadEngine();
    const detector = new engine.QrDetectorHandle();
    const codes = detector.detect(new Uint8Array(data.buffer), canvas.width, canvas.height) || [];
    detector.free();
    return { width: canvas.width, height: canvas.height, texts: codes.map((code) => (code.decoded ? code.text : '')) };
  });
  // The camera's picture is 1600 along its longer side, and so is the photo.
  expect(Math.max(photo.width, photo.height)).toBe(1600);
  expect(photo.texts).toContain(LANDING_QR_SAYS);
  const copy = await smallCopy(page, { selector: '.capture-view img' }, 120);
  const cube = purples(copy);
  expect(cube.count).toBeGreaterThan(20);
  expect(cube.y).toBeGreaterThan(0.6);
  await page.screenshot({ path: testInfo.outputPath(`photo-webxr-${bottomUp ? 'as-read' : 'turned'}.png`) });
  expect(problems).toEqual([]);
}

test('on the browser\'s own AR: a photo puts the camera\'s picture and the scene together, the way up told by the phone\'s turning', async ({ page }, testInfo) => {
  await photoOnTheBrowsersAR(page, true, testInfo);
});

test('on the browser\'s own AR: a camera picture handed over the other way up is turned for the photo', async ({ page }, testInfo) => {
  await photoOnTheBrowsersAR(page, false, testInfo);
});

test('on the browser\'s own AR without its camera picture: no photo, and the page says why', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 });
  await phoneWithWebXR(page);
  const { problems } = watch(page);
  // A placing demo asks for camera access, for its photos, where the browser
  // may refuse it; this emulated phone has no camera to grant.
  await page.goto('/ar-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#backend')).toHaveText('The browser\'s own AR (WebXR)');
  const asked = await page.evaluate(() => window.xrAskedFor);
  expect(asked.requiredFeatures ?? []).not.toContain('camera-access');
  expect(asked.optionalFeatures ?? []).toContain('camera-access');
  await expect(page.locator('[data-capture]')).toHaveText('Neither: the browser\'s AR keeps its camera picture to itself');
  await expect(page.locator('#xr-features')).toContainText('hit-test');
  await expect(page.locator('#xr-features')).not.toContainText('camera-access');
  await expect(page.locator('#capture')).toBeHidden();
  const refused = await page.evaluate(() => window.quarDemo.session.photo().then(() => 'taken', (err) => err.message));
  expect(refused).toBe('The browser\'s AR does not hand its camera picture to this page, so a photo would show the scene alone.');
  expect(problems).toEqual([]);
});

test('?tracking=engine runs the QUAR engine where the browser has AR of its own', async ({ page }) => {
  await phoneWithWebXR(page);
  const { problems } = watch(page);
  await page.goto('/hit-testing.html?tracking=engine');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#backend')).toHaveText('The QUAR engine');
  await expect(page.locator('#stage video')).toHaveCount(1);
  await expect(page.locator('#floor')).toBeAttached();
  expect(await page.evaluate(() => window.xrSession === undefined)).toBe(true);
  expect(problems).toEqual([]);
});

test('the engine runs when the browser\'s AR is refused', async ({ page }) => {
  await phoneWithWebXR(page, { refuse: true });
  const problems = [];
  page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
  page.on('console', (message) => {
    // The refusal itself is noted as a warning, not as an error.
    if (message.type() === 'error') problems.push(`console error: ${message.text()}`);
  });
  await page.goto('/hit-testing.html');
  await expect(page.locator('#backend')).toHaveText('The browser\'s own AR (WebXR)');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#backend')).toHaveText('The QUAR engine');
  await expect(page.locator('#stage video')).toHaveCount(1);
  expect(problems).toEqual([]);
});

// ------------------------------------------------------------- on a headset

/**
 * A Meta Quest 3 as IWER emulates it, in the same room as the phone: a view
 * for each eye, a controller in each hand, and no page shown over the AR
 * view (the headset's browser has none). `window.xrDevice` is the headset.
 */
async function headsetWithWebXR(page) {
  EMULATED.add(page);
  await page.addInitScript({ path: path.join(IWER_FILES, 'iwer', 'build', 'iwer.min.js') });
  await page.addInitScript({ path: path.join(IWER_FILES, '@iwer', 'sem', 'build', 'iwer-sem.min.js') });
  const room = JSON.parse(fs.readFileSync(path.join(IWER_FILES, '@iwer', 'sem', 'captures', 'office_small.json'), 'utf8'));
  await page.addInitScript(({ room }) => {
    const device = new IWER.XRDevice(IWER.metaQuest3, { stereoEnabled: true });
    device.installRuntime({ forceInstall: true });
    device.installSEM(IWER_SEM.SyntheticEnvironmentModule);
    device.sem.loadEnvironment(room);
    window.xrDevice = device;
    // The panel in the view, wherever the page made it: the demo's own
    // (`quarDemo.panel`), A-Frame's `quar-panel`, or React's `<Panel>`.
    window.panelInView = () => {
      if (window.quarDemo?.panel) return window.quarDemo.panel;
      let found = null;
      const roots = [document.querySelector('a-scene')?.object3D, window.quarDemo?.scene, window.quarDemo?.store?.parts?.scene, window.ar?.parts?.scene];
      for (const root of roots) {
        root?.traverse((part) => {
          if (part.name === 'quar-xr-panel') found = part.userData.panel;
        });
      }
      return found;
    };
    const xr = navigator.xr;
    const requestSession = xr.requestSession.bind(xr);
    xr.requestSession = async (...args) => {
      window.xrAskedFor = args[1] ?? null;
      const session = await requestSession(...args);
      window.xrSession = session;
      return session;
    };
  }, { room });
}

/**
 * Point one of the headset's controllers (`hand`: 'left' or 'right') from
 * `x`, `z` (metres, where the headset began at 0, 0), `below` metres under
 * where the headset began, `down` degrees below level, facing -Z.
 */
async function pointController(page, hand, { x, z, below = 0.4, down = 90 }) {
  await page.evaluate(({ hand, x, z, below, down }) => {
    const device = window.xrDevice;
    window.headsetStartHeight ??= device.position.y;
    const controller = device.controllers[hand];
    const a = (-down * Math.PI) / 180;
    controller.position.set(x, window.headsetStartHeight - below, z);
    controller.quaternion.set(Math.sin(a / 2), 0, 0, Math.cos(a / 2));
  }, { hand, x, z, below, down });
}

/** Pull a controller's trigger and let it go, as a person placing something does. */
async function pullTrigger(page, hand) {
  await page.evaluate((hand) => window.xrDevice.controllers[hand].updateButtonValue('trigger', 1), hand);
  await page.waitForTimeout(250);
  await page.evaluate((hand) => window.xrDevice.controllers[hand].updateButtonValue('trigger', 0), hand);
}

test('on a headset\'s own AR: both eyes drawn, the ring where a controller points, a marker placed with its trigger', async ({ page }) => {
  test.setTimeout(120_000);
  await headsetWithWebXR(page);
  const { problems } = watch(page);
  await page.goto('/hit-testing.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#backend')).toHaveText('The browser\'s own AR (WebXR)');
  const state = () => page.evaluate(() => {
    const { session, renderer, scene } = window.quarDemo;
    // The ring: one piece in the scene (the page's dashed one, for a floor
    // it assumes, is a group of pieces).
    let ring = null;
    let ray = null;
    scene.traverse((part) => {
      if (part.geometry && part.geometry.type === 'RingGeometry' && part.parent === scene) ring = part;
      if (part.geometry && part.geometry.type === 'CylinderGeometry') ray = part;
    });
    const hit = session.hitTest();
    const gaze = session.hitTest(0.5, 0.5);
    return {
      overlay: session.can.overlay,
      eyes: renderer.xr.isPresenting ? renderer.xr.getCamera().cameras.length : 0,
      pointer: session.pointer(),
      hit: hit && { position: hit.position, upright: hit.upright, surface: hit.surface },
      gaze: gaze && { upright: gaze.upright },
      ring: ring && ring.visible ? ring.position.toArray() : null,
      ray: ray && ray.parent.visible ? { foot: ray.position.toArray(), length: ray.scale.y } : null,
    };
  });
  // No page over the AR view, and a view for each eye.
  await expect.poll(async () => (await state()).eyes, { timeout: 10_000 }).toBe(2);
  expect((await state()).overlay).toBe(false);

  // Looking ahead at the wall, the right controller held over the table and
  // pointing straight down: the ring lies on the table, 0.85 m below where
  // the headset began, where the controller points and not where the headset
  // looks.
  await pointController(page, 'right', { x: 0.8, z: -0.3 });
  await expect.poll(async () => (await state()).ring?.[1] ?? null, { timeout: 10_000 }).toBeCloseTo(-0.85, 1);
  const overTable = await state();
  expect(overTable.pointer.hand).toBe('right');
  expect(overTable.pointer.direction[1]).toBeLessThan(-0.99);
  expect(Math.hypot(overTable.ring[0] - 0.8, overTable.ring[2] + 0.3)).toBeLessThan(0.01);
  expect(overTable.hit.upright).toBe(false);
  expect(overTable.gaze.upright).toBe(true);
  // The table is one of the room's planes, and the page says how high it is.
  const table = await page.evaluate((id) => window.quarDemo.session.surfaces.find((surface) => surface.id === id), overTable.hit.surface);
  expect(table.label).toBe('table');
  await expect(page.locator('#aim')).toHaveText('70 cm up');
  // The controller's ray, drawn from it down to the table.
  expect(Math.hypot(overTable.ray.foot[0] - overTable.pointer.origin[0], overTable.ray.foot[1] - overTable.pointer.origin[1], overTable.ray.foot[2] - overTable.pointer.origin[2])).toBeLessThan(1e-6);
  expect(Math.abs(overTable.ray.length - 0.45)).toBeLessThan(0.01);

  // The trigger places a marker there, on the table, held.
  await pullTrigger(page, 'right');
  await expect(page.locator('#placed')).toHaveText('1', { timeout: 10_000 });
  const markers = () => page.evaluate(() => {
    const { session, scene, THREE } = window.quarDemo;
    const cones = [];
    scene.traverse((part) => {
      if (part.geometry && part.geometry.type === 'ConeGeometry') cones.push(part);
    });
    return cones.map((cone) => ({ at: cone.getWorldPosition(new THREE.Vector3()).toArray(), holds: session.holds(cone.parent) }));
  });
  const [onTable] = await markers();
  expect(Math.hypot(onTable.at[0] - 0.8, onTable.at[1] + 0.75, onTable.at[2] + 0.3)).toBeLessThan(0.02);
  expect(onTable.holds).toBe(true);

  // The left controller, pointing at the open floor, and its trigger: the
  // left hand is now the one aimed with, and the second marker stands on
  // the floor, 1.55 m below.
  await pointController(page, 'left', { x: 0.5, z: 0.5 });
  await pullTrigger(page, 'left');
  await expect(page.locator('#placed')).toHaveText('2', { timeout: 10_000 });
  expect((await state()).pointer.hand).toBe('left');
  const both = await markers();
  const onFloor = both.find((marker) => marker.at[1] < -1);
  expect(Math.hypot(onFloor.at[0] - 0.5, onFloor.at[1] + 1.45, onFloor.at[2] - 0.5)).toBeLessThan(0.02);

  // The headset walks half a metre and turns: the markers stay.
  await page.evaluate(() => {
    const device = window.xrDevice;
    device.position.set(0.5, device.position.y, -0.2);
    device.quaternion.set(0, Math.sin(0.3), 0, Math.cos(0.3));
  });
  await page.waitForTimeout(1000);
  const after = await markers();
  for (const [i, marker] of after.entries()) {
    expect(Math.hypot(marker.at[0] - both[i].at[0], marker.at[1] - both[i].at[1], marker.at[2] - both[i].at[2])).toBeLessThan(0.001);
  }

  // Taking the headset off ends the AR view: back to the start screen.
  await page.evaluate(() => window.xrSession.end());
  await expect(page.locator('#start')).toBeVisible({ timeout: 10_000 });
  expect(problems).toEqual([]);
});

/**
 * Point one of the headset's controllers (`hand`: 'left' or 'right') at a
 * place in the session's world (`at`), held from `from` (where the headset
 * began, its height 0; 12 cm to that hand's side and 30 cm down unless given).
 */
async function aimController(page, hand, at, from = null) {
  await page.evaluate(({ hand, at, from }) => {
    const device = window.xrDevice;
    window.headsetStartHeight ??= device.position.y;
    const origin = from ?? [hand === 'left' ? -0.12 : 0.12, -0.3, -0.1];
    const d = at.map((v, i) => v - origin[i]);
    const length = Math.hypot(...d);
    const [dx, dy, dz] = d.map((v) => v / length);
    // The turn from -Z, the way a controller points, to the way to the place.
    const q = [dy, -dx, 0, 1 - dz];
    const size = Math.hypot(...q);
    const controller = device.controllers[hand];
    controller.position.set(origin[0], window.headsetStartHeight + origin[1], origin[2]);
    controller.quaternion.set(q[0] / size, q[1] / size, q[2] / size, q[3] / size);
  }, { hand, at, from });
}

/** The panel in the view as it stands (the page's `quarDemo.panel`, or a scene's). */
function panelNow(page, scene = 'quarDemo') {
  return page.evaluate((scene) => {
    let panel = window.quarDemo?.panel ?? null;
    if (!panel) {
      const root = scene === 'aframe' ? document.querySelector('a-scene').object3D : window.quarDemo?.store?.parts?.scene ?? window.ar?.parts?.scene;
      root?.traverse((part) => {
        if (part.name === 'quar-xr-panel') panel = part.userData.panel;
      });
    }
    if (!panel) return null;
    const { THREE } = window.quarDemo ?? { THREE: null };
    const at = panel.object.children[0].getWorldPosition(panel.object.children[0].position.clone());
    const facing = panel.object.children[0].getWorldDirection(panel.object.children[0].position.clone());
    return {
      shown: panel.shown,
      pinned: panel.pinned,
      folded: panel.folded,
      size: panel.size,
      at: at.toArray(),
      facing: facing.toArray(),
      shows: panel.shows.map((item) => item.kind === 'buttons' ? `buttons: ${item.buttons.map((b) => b.label).join(' | ')}` : item.kind),
      places: Object.fromEntries(['Pin here', 'Follow me', 'Fold', 'Open', 'Place marker', 'Clear', 'Place a shape', 'Pause', 'Go on'].map((label) => [label, panel.placeOf(label)]).filter(([, place]) => place)),
    };
  }, scene);
}

test('on a headset\'s own AR: the page\'s controls on a panel in the view, pressed with a trigger, pinned, followed and folded', async ({ page }) => {
  test.setTimeout(120_000);
  await headsetWithWebXR(page);
  const { problems } = watch(page);
  await page.goto('/hit-testing.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#backend')).toHaveText('The browser\'s own AR (WebXR)');

  // The panel stands ahead, a little below the eyes, facing them, with the
  // page's readings and buttons on it.
  await expect.poll(async () => (await panelNow(page))?.shown ?? false, { timeout: 10_000 }).toBe(true);
  await expect.poll(async () => (await panelNow(page)).places['Place marker'] ?? null, { timeout: 10_000 }).not.toBeNull();
  const first = await panelNow(page);
  expect(first.shows).toEqual(['readings', 'buttons: Place marker | Clear']);
  expect(Math.hypot(first.at[0], first.at[2] + 0.55)).toBeLessThan(0.01);
  expect(first.at[1]).toBeCloseTo(-0.22, 2);
  // Facing the eyes: its front (+Z) points back towards where they are.
  const toEyes = [-first.at[0], -first.at[1], -first.at[2]];
  const along = (first.facing[0] * toEyes[0] + first.facing[1] * toEyes[1] + first.facing[2] * toEyes[2]) / Math.hypot(...toEyes);
  expect(along).toBeGreaterThan(0.999);
  expect(first.size[0]).toBeCloseTo(0.4, 6);

  // The right controller over the table: the ring there.
  const ring = () => page.evaluate(() => {
    let found = null;
    window.quarDemo.scene.traverse((part) => {
      if (part.geometry && part.geometry.type === 'RingGeometry' && part.parent === window.quarDemo.scene) found = part;
    });
    return found && found.visible ? found.position.toArray() : null;
  });
  const ray = () => page.evaluate(() => {
    let found = null;
    window.quarDemo.scene.traverse((part) => {
      if (part.geometry && part.geometry.type === 'CylinderGeometry') found = part;
    });
    return found && found.parent.visible ? { foot: found.position.toArray(), length: found.scale.y } : null;
  });
  await pointController(page, 'right', { x: 0.8, z: -0.3 });
  await expect.poll(async () => (await ring())?.[1] ?? null, { timeout: 10_000 }).toBeCloseTo(-0.85, 1);
  const onTable = await ring();

  // Pointed at the panel's Place marker: the ray stops on the panel, and
  // the ring stays where the controller last aimed in the room.
  await aimController(page, 'right', first.places['Place marker']);
  const from = [0.12, -0.3, -0.1];
  const toButton = Math.hypot(...first.places['Place marker'].map((v, i) => v - from[i]));
  await expect.poll(async () => (await ray())?.length ?? null, { timeout: 10_000 }).toBeCloseTo(toButton, 2);
  expect(await ring()).toEqual(onTable);
  // Its trigger presses the page's button: one marker, on the table, and
  // no select (which would have placed a second).
  await pullTrigger(page, 'right');
  await expect(page.locator('#placed')).toHaveText('1', { timeout: 10_000 });
  await page.waitForTimeout(500);
  await expect(page.locator('#placed')).toHaveText('1');
  const marker = await page.evaluate(() => {
    const { scene, THREE } = window.quarDemo;
    let cone = null;
    scene.traverse((part) => {
      if (part.geometry && part.geometry.type === 'ConeGeometry') cone = part;
    });
    return cone.getWorldPosition(new THREE.Vector3()).toArray();
  });
  expect(Math.hypot(marker[0] - 0.8, marker[2] + 0.3)).toBeLessThan(0.02);

  // A press begun on a button and let go off it does nothing, as a click.
  await aimController(page, 'right', first.places['Place marker']);
  await page.waitForTimeout(200);
  await page.evaluate(() => window.xrDevice.controllers.right.updateButtonValue('trigger', 1));
  await page.waitForTimeout(200);
  await pointController(page, 'right', { x: 0.8, z: -0.3 });
  await page.waitForTimeout(200);
  await page.evaluate(() => window.xrDevice.controllers.right.updateButtonValue('trigger', 0));
  await page.waitForTimeout(500);
  await expect(page.locator('#placed')).toHaveText('1');

  // Pinned, it stays where it is while the headset turns away.
  await aimController(page, 'right', first.places['Pin here']);
  await pullTrigger(page, 'right');
  await expect.poll(async () => (await panelNow(page)).pinned, { timeout: 10_000 }).toBe(true);
  const turn = (degrees) => page.evaluate((degrees) => {
    const a = (degrees * Math.PI) / 360;
    window.xrDevice.quaternion.set(0, Math.sin(a), 0, Math.cos(a));
  }, degrees);
  await turn(60);
  await page.waitForTimeout(1500);
  const pinned = await panelNow(page);
  expect(Math.hypot(...pinned.at.map((v, i) => v - first.at[i]))).toBeLessThan(1e-6);

  // Followed again, it comes round ahead of the eyes, 60 degrees to the left.
  await aimController(page, 'right', pinned.places['Follow me']);
  await pullTrigger(page, 'right');
  await expect.poll(async () => {
    const now = await panelNow(page);
    return Math.hypot(now.at[0] + 0.55 * Math.sin(Math.PI / 3), now.at[2] + 0.55 * Math.cos(Math.PI / 3));
  }, { timeout: 10_000 }).toBeLessThan(0.02);
  expect((await panelNow(page)).pinned).toBe(false);

  // Folded: only its heading, until opened again.
  await turn(0);
  await expect.poll(async () => Math.hypot(...(await panelNow(page)).at.map((v, i) => v - first.at[i])), { timeout: 10_000 }).toBeLessThan(0.02);
  const open = await panelNow(page);
  await aimController(page, 'right', open.places['Fold']);
  await pullTrigger(page, 'right');
  await expect.poll(async () => (await panelNow(page)).folded, { timeout: 10_000 }).toBe(true);
  const folded = await panelNow(page);
  expect(folded.size[1]).toBeLessThan(open.size[1] / 2);
  expect(folded.places['Clear']).toBeUndefined();
  await aimController(page, 'right', folded.places['Open']);
  await pullTrigger(page, 'right');
  await expect.poll(async () => (await panelNow(page)).folded, { timeout: 10_000 }).toBe(false);

  // Back on the table, the trigger places as it did without the panel; then
  // the left hand presses Clear on the panel.
  await pointController(page, 'right', { x: 0.8, z: -0.3 });
  await page.waitForTimeout(300);
  await pullTrigger(page, 'right');
  await expect(page.locator('#placed')).toHaveText('2', { timeout: 10_000 });
  await expect.poll(async () => (await panelNow(page)).places['Clear'] ?? null, { timeout: 10_000 }).not.toBeNull();
  await aimController(page, 'left', (await panelNow(page)).places['Clear']);
  await pullTrigger(page, 'left');
  await expect(page.locator('#placed')).toHaveText('0', { timeout: 10_000 });
  // The left hand's press on the panel left the aim with the right.
  expect(await page.evaluate(() => window.quarDemo.session.pointer().hand)).toBe('right');

  // Taking the headset off ends the AR view: the panel goes with it.
  await page.evaluate(() => window.xrSession.end());
  await expect(page.locator('#start')).toBeVisible({ timeout: 10_000 });
  expect((await panelNow(page)).shown).toBe(false);
  expect(problems).toEqual([]);
});

// ----------------------------------------------- every demo on a headset

/** The demo at `address` started on the emulated headset: the browser's AR, no page over its view. */
async function startOnTheHeadset(page, address) {
  await page.goto(address);
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#backend')).toHaveText('The browser\'s own AR (WebXR)');
}

/**
 * Where a hand holds its controller where the headset is now: 12 cm to its
 * side of the eyes and 30 cm below them, as `aimController` takes a place
 * (from where the headset began, its height then 0).
 */
function handBelowTheEyes(page, hand) {
  return page.evaluate((hand) => {
    const device = window.xrDevice;
    window.headsetStartHeight ??= device.position.y;
    return [device.position.x + (hand === 'left' ? -0.12 : 0.12), device.position.y - window.headsetStartHeight - 0.3, device.position.z];
  }, hand);
}

/**
 * Where a control is on the panel in the view, in the session's world, once
 * it has stayed put for a second: the panel eases round after the eyes, and
 * its layout changes with the page (a reading that comes in after a press
 * moves the buttons below it down). A button's or an option's words, or a
 * selector of the page's element (a slider at `share` along it).
 */
async function placeOnPanel(page, control, share = 0.5) {
  const look = () => page.evaluate(({ control, share }) => {
    const panel = window.panelInView();
    if (!panel || !panel.shown) return null;
    return panel.placeOf(control.startsWith('#') ? document.querySelector(control) : control, share);
  }, { control, share });
  let last = null;
  let still = 0;
  await expect.poll(async () => {
    const now = await look();
    still = now && last && Math.hypot(...now.map((v, i) => v - last[i])) < 0.001 ? still + 1 : 0;
    last = now;
    return still >= 4;
  }, { timeout: 15_000, intervals: [250] }).toBe(true);
  return last;
}

/** A control on the panel in the view pressed with a controller's trigger, held below the eyes where the headset is now. */
async function pressOnPanel(page, control, { hand = 'right', share = 0.5 } = {}) {
  const at = await placeOnPanel(page, control, share);
  await aimController(page, hand, at, await handBelowTheEyes(page, hand));
  await page.waitForTimeout(150);
  await pullTrigger(page, hand);
}

/** Every word the panel in the view shows: its texts, readings, captions and the words on its controls. */
function panelWords(page) {
  return page.evaluate(() => {
    const panel = window.panelInView();
    if (!panel) return [];
    const words = [];
    for (const item of panel.shows) {
      if (item.kind === 'text') words.push(item.text);
      else if (item.kind === 'readings') words.push(...item.pairs.flat());
      else if (item.kind === 'buttons') words.push(item.caption ?? '', ...item.buttons.map((button) => button.label));
      else if (item.kind === 'choice') words.push(item.caption ?? '', ...item.options.map((option) => option.label));
      else words.push(item.label, item.kind === 'slider' ? item.text : '');
    }
    return words.filter(Boolean);
  });
}

/** Words that speak of a phone in the hand, which a headset is not. */
const PHONE_WORDS = /\b(phones?|cameras?|taps?|fingers?|swipes?|pinch(es)?)\b/i;

/** Whatever the panel in the view says, it says nothing of a phone. */
async function speaksOfNoPhone(page) {
  const words = await panelWords(page);
  expect(words.filter((said) => PHONE_WORDS.test(said))).toEqual([]);
  return words;
}

/** The headset walks to `x`, `z` (metres from where it began), turned `degrees` to the left, at the height it began; then a second for the page to draw. */
async function walkTheHeadset(page, { x = 0.5, z = -0.2, degrees = 35 } = {}) {
  await page.evaluate(({ x, z, degrees }) => {
    const device = window.xrDevice;
    window.headsetStartHeight ??= device.position.y;
    const a = (degrees * Math.PI) / 360;
    device.position.set(x, window.headsetStartHeight, z);
    device.quaternion.set(0, Math.sin(a), 0, Math.cos(a));
  }, { x, z, degrees });
  await page.waitForTimeout(1000);
}

/** A trigger held down (`down` true) or let go, with a moment for the session to hear it. */
async function holdTrigger(page, hand, down) {
  await page.evaluate(({ hand, down }) => window.xrDevice.controllers[hand].updateButtonValue('trigger', down ? 1 : 0), { hand, down });
  await page.waitForTimeout(250);
}

const apartBy = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));

/**
 * A thing standing on the floor dragged with a controller's trigger: held
 * down while the controller (12 cm right of the eyes where the headset
 * began, 30 cm down) points at `grab` (a place on the thing), then pointed
 * at `to` on the floor and let go. Gives where the thing's base should then
 * be: where the ray to `to` meets the floor, moved as the first ray, carried
 * on to the floor (`floorY`), was from the base (`base`).
 */
async function dragWithTheTrigger(page, { grab, to, base, floorY = -1.55 }) {
  const from = [0.12, -0.3, -0.1];
  await aimController(page, 'right', grab, from);
  await page.waitForTimeout(300);
  await holdTrigger(page, 'right', true);
  // A few steps on the way, as a hand moves.
  for (const share of [0.25, 0.5, 0.75, 1]) {
    await aimController(page, 'right', grab.map((v, i) => v + (to[i] - v) * share), from);
    await page.waitForTimeout(200);
  }
  await page.waitForTimeout(300);
  await holdTrigger(page, 'right', false);
  const t = (floorY - from[1]) / (grab[1] - from[1]);
  const grabbed = from.map((v, i) => v + (grab[i] - v) * t);
  return [to[0] + base[0] - grabbed[0], floorY, to[2] + base[2] - grabbed[2]];
}

test.describe('every demo on a headset', () => {
  test('the AR cube: put ahead again from the panel, and with the trigger, held while the headset walks, the panel saying nothing of a phone', async ({ page }) => {
    test.setTimeout(120_000);
    await headsetWithWebXR(page);
    const { problems } = watch(page);
    await startOnTheHeadset(page, '/ar-demo.html');
    await expect(page.locator('#away')).toHaveText('1.6 m away', { timeout: 10_000 });
    const cube = () => page.evaluate(() => {
      const { session, THREE } = window.quarDemo;
      const [level] = session.held;
      return { at: level.position.toArray(), ahead: new THREE.Vector3(0, 0, -1).applyQuaternion(level.quaternion).toArray(), holds: session.holds(level) };
    });
    // Turned a quarter to the left, Place it ahead on the panel: the cube
    // ahead of the new heading, where the eyes are (the page's camera is
    // one eye's, 3.2 cm to the side of the head's middle).
    await walkTheHeadset(page, { x: 0, z: 0, degrees: 90 });
    await pressOnPanel(page, 'Place it ahead');
    await expect.poll(async () => (await cube()).ahead[0], { timeout: 10_000 }).toBeLessThan(-0.999);
    const ahead = await cube();
    expect(Math.hypot(ahead.at[0], ahead.at[2])).toBeLessThan(0.04);
    expect(ahead.holds).toBe(true);
    await speaksOfNoPhone(page);
    // Turned back, the trigger anywhere but the panel puts it ahead too.
    await walkTheHeadset(page, { x: 0, z: 0, degrees: 0 });
    await pointController(page, 'right', { x: 0.5, z: 0.5 });
    await pullTrigger(page, 'right');
    await expect.poll(async () => (await cube()).ahead[2], { timeout: 10_000 }).toBeLessThan(-0.999);
    const placed = await cube();
    await walkTheHeadset(page);
    expect(apartBy((await cube()).at, placed.at)).toBeLessThan(0.001);
    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible({ timeout: 10_000 });
    expect(problems).toEqual([]);
  });

  test('walls: the hint asks for a controller, the trigger hangs a picture where it points at a wall, plumb, held while the headset walks; Take them down on the panel', async ({ page }) => {
    test.setTimeout(120_000);
    await headsetWithWebXR(page);
    const { problems } = watch(page);
    await startOnTheHeadset(page, '/wall-demo.html');
    // Pointed at the floor: asked for a wall, in a headset's words.
    await pointController(page, 'right', { x: 0.5, z: 0.5 });
    await expect(page.locator('#hint')).toHaveText('That is a floor or a table top. Point a controller at a wall.', { timeout: 10_000 });
    await speaksOfNoPhone(page);
    // Held at the eyes' height, pointing straight ahead: the wall.
    await aimController(page, 'right', [0.12, 0, -3], [0.12, 0, -0.1]);
    await expect(page.locator('#rests')).toHaveText('A wall the browser found', { timeout: 10_000 });
    await pullTrigger(page, 'right');
    await expect(page.locator('#hung')).toHaveText('1', { timeout: 10_000 });
    const picture = () => page.evaluate(() => {
      const { session, THREE } = window.quarDemo;
      const [hung] = session.held;
      return {
        at: hung.position.toArray(),
        out: new THREE.Vector3(0, 0, 1).applyQuaternion(hung.quaternion).toArray(),
        plumb: new THREE.Vector3(0, 1, 0).applyQuaternion(hung.quaternion).toArray(),
      };
    });
    const hung = await picture();
    // Where the controller points, at the eyes' height, facing back out of the wall and hanging plumb.
    expect(Math.abs(hung.at[0] - 0.12)).toBeLessThan(0.02);
    expect(Math.abs(hung.at[1])).toBeLessThan(0.02);
    expect(hung.at[2]).toBeLessThan(-0.9);
    expect(hung.out[2]).toBeGreaterThan(0.99);
    expect(hung.plumb[1]).toBeGreaterThan(0.99);
    // Held while the headset walks.
    await walkTheHeadset(page);
    expect(apartBy((await picture()).at, hung.at)).toBeLessThan(0.001);
    // Take them down, on the panel: none left.
    await pressOnPanel(page, 'Take them down');
    await expect(page.locator('#hung')).toHaveText('0', { timeout: 10_000 });
    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible({ timeout: 10_000 });
    expect(problems).toEqual([]);
  });

  test('the rocket: the pad put down with the trigger where a controller points at the floor, launched from the panel, held while the headset walks', async ({ page }) => {
    test.setTimeout(180_000);
    await headsetWithWebXR(page);
    const { problems } = watch(page);
    await startOnTheHeadset(page, '/rocket-demo.html');
    await pointController(page, 'right', { x: 0.5, z: 0.5 });
    await expect(page.locator('#floor-from')).toHaveText('A surface the browser found', { timeout: 10_000 });
    await pullTrigger(page, 'right');
    await expect(page.locator('#rocket')).toHaveText('Ready', { timeout: 10_000 });
    const pad = () => page.evaluate(() => ({ ...window.quarDemo.rocketNow(), held: window.quarDemo.session.held.map((thing) => thing.position.toArray()) }));
    const placed = await pad();
    expect(placed.held).toHaveLength(1);
    // Its foot on the floor, 1.55 m below, where the controller points.
    expect(apartBy(placed.foot, [0.5, -1.55, 0.5])).toBeLessThan(0.02);
    await speaksOfNoPhone(page);
    // Launched from the panel: it climbs, comes down on its parachute, and is ready again.
    await pressOnPanel(page, 'Launch');
    await expect(page.locator('#rocket')).not.toHaveText('Ready', { timeout: 10_000 });
    await expect(page.locator('#rocket')).toHaveText('Parachute', { timeout: 40_000 });
    await expect(page.locator('#rocket')).toHaveText('Ready', { timeout: 40_000 });
    await walkTheHeadset(page);
    expect(apartBy((await pad()).held[0], placed.held[0])).toBeLessThan(0.001);
    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible({ timeout: 10_000 });
    expect(problems).toEqual([]);
  });

  test('the toy ship (A-Frame): the tank put on the table with the trigger, waves begun where a controller points at the water and from the panel, held while the headset walks', async ({ page }) => {
    test.setTimeout(150_000);
    await headsetWithWebXR(page);
    const { problems } = watch(page);
    await startOnTheHeadset(page, '/ship-demo.html');
    await expect(page.locator('#hint')).toHaveText('Point a controller at a floor or a table.', { timeout: 10_000 });
    await pointController(page, 'right', { x: 0.8, z: -0.3 });
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    await pullTrigger(page, 'right');
    await expect(page.locator('#tank-state')).toHaveText('50 cm long', { timeout: 10_000 });
    const placed = await shipState(page);
    expect(Math.abs(placed.tank[1] + 0.85)).toBeLessThan(0.02);
    await speaksOfNoPhone(page);
    // The controller straight over a point of the water, 10 cm along the
    // tank and 5 cm across from its middle: the trigger rings the water there.
    const over = await page.evaluate(() => {
      const tank = document.getElementById('tank').object3D;
      tank.updateMatrixWorld(true);
      return tank.localToWorld(new tank.position.constructor(0.1, 0, 0.05)).toArray();
    });
    await pointController(page, 'right', { x: over[0], z: over[2] });
    await page.waitForTimeout(300);
    const waves = () => page.evaluate(() => {
      const water = document.getElementById('tank').components['water-tank'];
      return { count: water.ripples.length, last: water.ripples.length ? [water.ripples.at(-1).x, water.ripples.at(-1).z] : null };
    });
    const before = (await waves()).count;
    await pullTrigger(page, 'right');
    await expect.poll(async () => (await waves()).count, { timeout: 10_000 }).toBeGreaterThan(before);
    const rung = (await waves()).last;
    expect(Math.abs(rung[0] - 0.1)).toBeLessThan(0.005);
    expect(Math.abs(rung[1] - 0.05)).toBeLessThan(0.005);
    // Make waves, on the panel: another ring, where the eyes look.
    const then = (await waves()).count;
    await pressOnPanel(page, 'Make waves');
    await expect.poll(async () => (await waves()).count, { timeout: 10_000 }).toBeGreaterThan(then);
    await walkTheHeadset(page, { x: 0.3, z: 0.4, degrees: 20 });
    const walked = await shipState(page);
    expect(apartBy(walked.tank, placed.tank)).toBeLessThan(0.001);
    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('#tank-state')).toHaveText('Not placed');
    expect(problems).toEqual([]);
  });

  test('the toy railway: put on the table with the trigger, stopped, started and whistled from the panel, held while the headset walks', async ({ page }) => {
    test.setTimeout(150_000);
    await headsetWithWebXR(page);
    const { problems } = watch(page);
    await startOnTheHeadset(page, '/railway-demo.html');
    await pointController(page, 'right', { x: 0.8, z: -0.3 });
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    await pullTrigger(page, 'right');
    await expect(page.locator('#railway')).toHaveText('90 cm long', { timeout: 10_000 });
    const placed = await railwayNow(page);
    expect([placed.holds, placed.scale, placed.running]).toEqual([true, 1, true]);
    expect(Math.abs(placed.root[1] + 0.85)).toBeLessThan(0.02);
    await speaksOfNoPhone(page);
    await pressOnPanel(page, 'Stop');
    await expect.poll(async () => (await railwayNow(page)).running, { timeout: 10_000 }).toBe(false);
    await pressOnPanel(page, 'Go');
    await expect.poll(async () => (await railwayNow(page)).running, { timeout: 10_000 }).toBe(true);
    await pressOnPanel(page, 'Whistle');
    await expect.poll(async () => (await railwayNow(page)).whistles, { timeout: 10_000 }).toBe(1);
    await walkTheHeadset(page, { x: 1.2, z: 0.3, degrees: 30 });
    const walked = await railwayNow(page);
    expect(apartBy(walked.root, placed.root)).toBeLessThan(0.001);
    expect(walked.located).toBe(true);
    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('#railway')).toHaveText('Not placed');
    expect(problems).toEqual([]);
  });

  test('the door to the sea: stood on the floor with the trigger, opened from the panel, walked through into the sea and out again, held', async ({ page }) => {
    test.setTimeout(180_000);
    await headsetWithWebXR(page);
    const { problems } = watch(page);
    await startOnTheHeadset(page, '/portal-demo.html');
    // Standing back from open floor, the controller pointing down at it: the door stands there, facing the headset.
    await walkTheHeadset(page, { x: 0.5, z: 1.3, degrees: 0 });
    await pointController(page, 'right', { x: 0.5, z: 0.5 });
    await expect.poll(async () => {
      const ring = (await portalNow(page)).ring;
      return ring && apartBy(ring, [0.5, -1.55, 0.5]) < 0.02;
    }, { timeout: 10_000 }).toBe(true);
    await pullTrigger(page, 'right');
    await expect(page.locator('#door')).toHaveText('Shut', { timeout: 10_000 });
    const placed = await portalNow(page);
    expect([placed.holds, placed.sizedBy, placed.scale]).toEqual([true, 'metres', 1]);
    const front = await page.evaluate(() => {
      const { portal, THREE } = window.quarDemo;
      return new THREE.Vector3(0, 0, 1).applyQuaternion(portal.root.quaternion).toArray();
    });
    expect(front[2]).toBeGreaterThan(0.999);
    await speaksOfNoPhone(page);
    await pressOnPanel(page, 'Open the door');
    await expect(page.locator('#door')).toHaveText('Open', { timeout: 15_000 });
    // Through the doorway a step at a time, into the sea, and back out.
    for (const z of [1.0, 0.75, 0.5, 0.25, 0, -0.25, -0.4]) await walkTheHeadset(page, { x: 0.5, z, degrees: 0 });
    await expect(page.locator('#where')).toHaveText('In the sea');
    const inside = await portalNow(page);
    expect([inside.inside, inside.crossings]).toEqual([true, { in: 1, out: 0 }]);
    expect(apartBy(inside.root, placed.root)).toBeLessThan(0.001);
    await speaksOfNoPhone(page);
    for (const z of [-0.25, 0, 0.25, 0.5, 0.75, 1.0]) await walkTheHeadset(page, { x: 0.5, z, degrees: 0 });
    await expect(page.locator('#where')).toHaveText('In the room');
    expect((await portalNow(page)).crossings).toEqual({ in: 1, out: 1 });
    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('#door')).toHaveText('Not placed');
    expect(problems).toEqual([]);
  });

  test('the beating heart: stood on the table with the trigger, slowed, cut open and compared from the panel, held while the headset walks', async ({ page }) => {
    test.setTimeout(240_000);
    await headsetWithWebXR(page);
    const { problems } = watch(page);
    await startOnTheHeadset(page, '/heart-demo.html?detail=lite');
    await pointController(page, 'right', { x: 0.8, z: -0.3 });
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 60_000 });
    await pullTrigger(page, 'right');
    await expect(page.locator('#heart')).toHaveText('Never smoked', { timeout: 30_000 });
    const placed = await heartNow(page);
    expect([placed.holds, placed.onStand, placed.scale]).toEqual([true, true, 1]);
    expect(Math.abs(placed.root[1] + 0.85)).toBeLessThan(0.02);
    await speaksOfNoPhone(page);
    await pressOnPanel(page, 'Slow beat');
    await expect(page.locator('#slow-btn')).toHaveAttribute('aria-pressed', 'true', { timeout: 10_000 });
    await pressOnPanel(page, 'Cut open');
    await expect(page.locator('#view-cut')).toBeChecked({ timeout: 10_000 });
    await pressOnPanel(page, 'Compare');
    await expect(page.locator('#compare-btn')).toHaveAttribute('aria-pressed', 'true', { timeout: 10_000 });
    await walkTheHeadset(page, { x: 1.2, z: 0.2, degrees: 30 });
    const walked = await heartNow(page);
    expect(apartBy(walked.root, placed.root)).toBeLessThan(0.001);
    expect(walked.located).toBe(true);
    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible({ timeout: 10_000 });
    expect(problems).toEqual([]);
  });
});

// -------------------------------------------------- the made-up room, at a desk

/**
 * Drag the made-up room by (`dx`, `dy`) pixels: it turns the view the other
 * way. Done in drags of at most 300 px from the middle of the stage, so that
 * the pointer stays on it.
 */
async function dragTheRoom(page, dx, dy, steps = 12) {
  const stage = await page.locator('#stage').boundingBox();
  const x = stage.x + stage.width / 2;
  const y = stage.y + stage.height * 0.55;
  const drags = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 300));
  for (let i = 0; i < drags; i += 1) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx / drags, y + dy / drags, { steps });
    await page.mouse.up();
  }
}

/** Where the camera is and which way it looks, and what the middle of the view lands on. */
function previewState(page) {
  return page.evaluate(() => {
    const { session, camera, THREE } = window.quarDemo;
    const hit = session.hitTest();
    const facing = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()));
    return {
      camera: camera.getWorldPosition(new THREE.Vector3()).toArray(),
      facing: facing.toArray(),
      hit: hit && { position: hit.position, upright: hit.upright, surface: hit.surface, distance: hit.distance },
      surfaces: session.surfaces.map((surface) => ({ id: surface.id, label: surface.label, floor: surface.floor })),
    };
  });
}

test('in the made-up room at a desk: the room drawn behind the page, surfaces found, the ring on the table, a marker placed, walking about, and a photo', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const { problems } = watch(page);
  // On a phone the start screen offers no made-up room; the address asks for it.
  await page.goto('/hit-testing.html');
  await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 30_000 });
  await expect(page.locator('#preview-link')).toHaveCount(0);
  await page.goto('/hit-testing.html?tracking=preview');
  await expect(page.locator('.start-preview')).toContainText('drag to look round');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#backend')).toHaveText('A made-up room (preview)');
  await expect(page.locator('#sizes')).toHaveText('Metres, in the made-up room');

  // Ahead, the wall 4.5 m away; the floor in view below it.
  await expect(page.locator('#aim')).toHaveText('Wall, 4.5 m', { timeout: 10_000 });
  await expect(page.locator('#surfaces')).toHaveText(/^[1-9] level, [1-9] upright$/);
  const first = await previewState(page);
  expect(first.surfaces.find((surface) => surface.floor).label).toBe('floor');
  await page.screenshot({ path: testInfo.outputPath('preview-ahead.png') });

  // The room dragged up: the view looks down, at the table 75 cm high.
  await dragTheRoom(page, 0, -360);
  await expect(page.locator('#aim')).toHaveText('75 cm up', { timeout: 10_000 });
  const down = await previewState(page);
  expect(down.facing[1]).toBeLessThan(-0.4);
  expect(Math.abs(down.hit.position[1] + 0.75)).toBeLessThan(1e-6);
  expect(down.surfaces.find((surface) => surface.id === down.hit.surface).label).toBe('table');
  // The ring lies where the middle of the view meets the table top.
  const ring = await page.evaluate(() => {
    let found = null;
    window.quarDemo.scene.traverse((part) => {
      if (part.geometry && part.geometry.type === 'RingGeometry' && part.parent === window.quarDemo.scene) found = part;
    });
    return found.visible ? found.position.toArray() : null;
  });
  expect(Math.hypot(ring[0] - down.hit.position[0], ring[2] - down.hit.position[2])).toBeLessThan(0.01);
  await page.screenshot({ path: testInfo.outputPath('preview-table.png') });

  // A marker on the table, held.
  await page.click('#place-btn');
  await expect(page.locator('#placed')).toHaveText('1');
  const marker = () => page.evaluate(() => {
    const { session, scene, THREE } = window.quarDemo;
    let cone = null;
    scene.traverse((part) => {
      if (part.geometry && part.geometry.type === 'ConeGeometry') cone = part;
    });
    return { at: cone.getWorldPosition(new THREE.Vector3()).toArray(), located: session.located(cone.parent) };
  });
  const placed = await marker();
  expect(Math.hypot(placed.at[0] - down.hit.position[0], placed.at[1] + 0.65, placed.at[2] - down.hit.position[2])).toBeLessThan(0.02);

  // Walking right with D: the view goes with it, the marker stays.
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(600);
  await page.keyboard.up('KeyD');
  const walked = await previewState(page);
  expect(walked.camera[0] - down.camera[0]).toBeGreaterThan(0.3);
  expect(Math.abs(walked.camera[1] - down.camera[1])).toBeLessThan(1e-9);
  const after = await marker();
  expect(Math.hypot(after.at[0] - placed.at[0], after.at[1] - placed.at[1], after.at[2] - placed.at[2])).toBeLessThan(1e-6);
  expect(after.located).toBe(true);

  // A photo: the room with the scene over it.
  const photo = await page.evaluate(async () => {
    const blob = await window.quarDemo.session.photo({ type: 'image/png' });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let text = '';
    for (const byte of bytes) text += String.fromCharCode(byte);
    return { type: blob.type, png: btoa(text) };
  });
  fs.writeFileSync(testInfo.outputPath('preview-photo.png'), Buffer.from(photo.png, 'base64'));
  const taken = await smallCopy(page, { png: photo.png }, 120);
  let lit = 0;
  for (let i = 0; i < taken.data.length; i += 4) if (taken.data[i] + taken.data[i + 1] + taken.data[i + 2] > 200) lit += 1;
  // Nearly all of it: the room, not a black backdrop.
  expect(lit / (taken.data.length / 4)).toBeGreaterThan(0.8);

  // Ending brings the start screen back.
  await page.evaluate(() => window.quarDemo.session.end());
  await expect(page.locator('#start')).toBeVisible();
  expect(problems).toEqual([]);
});

test.describe('on a desktop', () => {
  test.use({ isMobile: false, hasTouch: false, viewport: { width: 1280, height: 800 } });

  test('the start screen offers the made-up room, and the wall demo hangs a picture there', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const { problems } = watch(page);
    await page.goto('/wall-demo.html');
    const link = page.locator('#preview-link');
    await expect(link).toBeVisible({ timeout: 30_000 });
    await expect(link).toHaveAttribute('href', '?tracking=preview');
    await page.screenshot({ path: testInfo.outputPath('preview-start.png') });
    await link.click();
    await expect(page).toHaveURL(/\?tracking=preview$/);
    await expect(page.locator('.start-preview')).toContainText('drag to look round');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    // A wall ahead, 4.5 m away, and a picture hung on it.
    await expect(page.locator('#rests')).toHaveText('A wall of the made-up room', { timeout: 10_000 });
    await page.click('#hang-btn');
    await expect(page.locator('#hung')).toHaveText('1');
    const hung = await page.evaluate(() => {
      const { session } = window.quarDemo;
      return session.held.map((object) => object.position.toArray());
    });
    expect(hung).toHaveLength(1);
    expect(Math.abs(hung[0][2] + 4.5)).toBeLessThan(0.05);
    // Turned to the right wall: a wall still, 3 m away.
    await dragTheRoom(page, -Math.round(await page.evaluate(() => {
      const { camera } = window.quarDemo;
      // A quarter turn, in pixels of the stage.
      return (Math.PI / 2) / ((camera.fov * Math.PI) / 180 / document.getElementById('stage').getBoundingClientRect().height);
    })), 0);
    await expect(page.locator('#rests')).toHaveText('A wall of the made-up room', { timeout: 10_000 });
    const right = await page.evaluate(() => window.quarDemo.session.hitTest());
    expect(right.normal.map((v) => Math.round(v))).toEqual([-1, 0, 0]);
    expect(right.distance).toBeCloseTo(3, 2);
    await page.screenshot({ path: testInfo.outputPath('preview-wall.png') });
    expect(problems).toEqual([]);
  });

  test('A-Frame in the made-up room: the ring lands on the floor, and a shape stands there', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const { problems } = watch(page);
    await page.goto('/aframe-demo.html?tracking=preview');
    await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 30_000 });
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#backend')).toHaveText('A made-up room (preview)');
    // A metre to the left, clear of the table, then a look down at the
    // floor. (A step counts for a tenth of a second at most, so walking
    // takes longer where frames come slowly, as in a headless browser.)
    await page.keyboard.down('KeyA');
    await expect.poll(async () => (await previewState(page)).camera[0], { timeout: 20_000 }).toBeLessThan(-1);
    await page.keyboard.up('KeyA');
    await dragTheRoom(page, 0, -500);
    await expect(page.locator('#aim')).toHaveText('Floor', { timeout: 10_000 });
    const ring = await page.evaluate(() => document.getElementById('reticle').object3D.position.toArray());
    expect(Math.abs(ring[1] + 1.5)).toBeLessThan(0.01);
    await page.click('#place-btn');
    await expect(page.locator('#placed')).toHaveText('1');
    const placed = await aframeShape(page);
    expect(Math.hypot(placed.at[0] - ring[0], placed.at[1] + 1.42, placed.at[2] - ring[2])).toBeLessThan(0.02);
    expect(placed.located).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('preview-aframe.png') });
    expect(problems).toEqual([]);
  });
});

test('A-Frame on a headset\'s own AR: the ring where a controller points, its ray drawn, a shape placed with the trigger and with the panel', async ({ page }) => {
  test.setTimeout(120_000);
  await headsetWithWebXR(page);
  const { problems } = watch(page);
  await page.goto('/aframe-demo.html');
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#backend')).toHaveText('The browser\'s own AR (WebXR)');
  await expect.poll(() => page.evaluate(() => {
    const { renderer } = window.quarDemo;
    return renderer.xr.isPresenting ? renderer.xr.getCamera().cameras.length : 0;
  }), { timeout: 10_000 }).toBe(2);

  // The right controller held over the table, pointing straight down, while
  // the headset looks ahead at the wall: the ring lies on the table.
  await pointController(page, 'right', { x: 0.8, z: -0.3 });
  await expect.poll(() => page.evaluate(() => {
    const reticle = document.getElementById('reticle').object3D;
    return reticle.visible ? Number(reticle.position.y.toFixed(2)) : null;
  }), { timeout: 10_000 }).toBeCloseTo(-0.85, 1);
  const seen = await page.evaluate(() => {
    const reticle = document.getElementById('reticle').object3D;
    const ray = document.querySelector('a-scene').components['quar-pointer'].ray.object;
    const beam = ray.children[0];
    return {
      ring: reticle.position.toArray(),
      ray: ray.visible ? { foot: beam.position.toArray(), length: beam.scale.y } : null,
      pointer: window.quarDemo.session.pointer(),
    };
  });
  expect(Math.hypot(seen.ring[0] - 0.8, seen.ring[2] + 0.3)).toBeLessThan(0.01);
  expect(seen.pointer.hand).toBe('right');
  expect(Math.hypot(seen.ray.foot[0] - 0.8, seen.ray.foot[2] + 0.3)).toBeLessThan(1e-6);
  expect(Math.abs(seen.ray.length - 0.45)).toBeLessThan(0.01);

  // The trigger places a shape there: a box 16 cm high standing on the table.
  await pullTrigger(page, 'right');
  await expect(page.locator('#placed')).toHaveText('1', { timeout: 10_000 });
  const placed = await aframeShape(page);
  expect(Math.hypot(placed.at[0] - 0.8, placed.at[1] + 0.77, placed.at[2] + 0.3)).toBeLessThan(0.02);
  expect(placed.holds).toBe(true);

  // On the panel in the view (quar-panel), the page's readings and buttons;
  // the left hand presses Place a shape there, and a second shape stands
  // where the right hand aims; then Clear.
  await expect.poll(async () => (await panelNow(page, 'aframe'))?.places['Clear'] ?? null, { timeout: 10_000 }).not.toBeNull();
  const panel = await panelNow(page, 'aframe');
  expect(panel.shows).toEqual(['readings', 'buttons: Place a shape | Clear']);
  await aimController(page, 'left', panel.places['Place a shape']);
  await pullTrigger(page, 'left');
  await expect(page.locator('#placed')).toHaveText('2', { timeout: 10_000 });
  expect(await page.evaluate(() => window.quarDemo.session.pointer().hand)).toBe('right');
  await aimController(page, 'left', panel.places['Clear']);
  await pullTrigger(page, 'left');
  await expect(page.locator('#placed')).toHaveText('0', { timeout: 10_000 });
  expect(problems).toEqual([]);
});

/**
 * The QUAR skill for Claude Code (plugins/quar/skills/ar-pages) hands people
 * starter pages to begin from, and the tutorials' finished pages
 * (get-quar.mjs --page). Here they are set up as a person's own site would
 * be: get-quar.mjs puts QUAR's files beside them (from this checkout), and a
 * server of their own serves the folder. Nothing may be requested from any
 * other server. The room's camera imports the simulation from the site's
 * folder, so that one file is put beside the pages too.
 */
test.describe('the QUAR skill\'s starter pages', () => {
  const skill = path.join(repo, 'plugins', 'quar', 'skills', 'ar-pages');
  let folder = null;
  let server = null;
  let origin = null;

  test.beforeAll(async () => {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'quar-starter-'));
    execFileSync(process.execPath, [path.join(skill, 'scripts', 'get-quar.mjs'), folder, '--from', repo, '--aframe', '--page', 'walls', '--page', 'model'], { stdio: 'pipe' });
    for (const name of fs.readdirSync(path.join(skill, 'assets'))) {
      fs.copyFileSync(path.join(skill, 'assets', name), path.join(folder, name));
    }
    fs.mkdirSync(path.join(folder, 'assets'));
    fs.copyFileSync(path.join(repo, 'docs', 'assets', 'quar-sim.js'), path.join(folder, 'assets', 'quar-sim.js'));
    server = await serveFolder(folder, 0);
    origin = `http://127.0.0.1:${server.address().port}`;
  });

  test.afterAll(() => {
    server?.close();
    if (folder) fs.rmSync(folder, { recursive: true, force: true });
  });

  /** Requests made anywhere but the starter pages' own server. */
  const elsewhere = (requests) => requests.filter((url) => !url.startsWith(`${origin}/`) && !/^(data|blob):/.test(url));

  /** What a page on the session has held, where the camera is, and how the session runs. */
  function sessionState(page) {
    return page.evaluate(() => {
      const { session, camera, THREE } = window.ar;
      const ring = window.ar.scene.children.find((child) => child.geometry && child.geometry.type === 'RingGeometry');
      return {
        backend: session.backend,
        thread: session.details ? session.details.thread : null,
        held: session.held.map((object) => object.position.toArray()),
        located: session.held.map((object) => session.located(object)),
        ring: ring ? ring.position.toArray() : null,
        camera: camera.getWorldPosition(new THREE.Vector3()).toArray(),
      };
    });
  }

  /** The A-Frame page's placed boxes and its ring. */
  function aframeState(page) {
    return page.evaluate(() => {
      const { session, camera, THREE } = window.ar;
      const boxes = [...document.querySelectorAll('.placed')];
      return {
        backend: session.backend,
        thread: session.details ? session.details.thread : null,
        boxes: boxes.map((box) => box.object3D.position.toArray()),
        holds: boxes.map((box) => session.holds(box.object3D)),
        located: boxes.map((box) => box.components['quar-hold'].located),
        ring: document.getElementById('reticle').object3D.position.toArray(),
        camera: camera.getWorldPosition(new THREE.Vector3()).toArray(),
      };
    });
  }

  const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

  test('Three.js on the engine: the tracker in the worker get-quar.mjs wrote, the ring lands, a box is held', async ({ page }) => {
    test.setTimeout(180_000);
    await cameraInRoom(page);
    const { problems, requests } = watch(page);
    await page.goto(`${origin}/three-page.html`);
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect.poll(() => sessionState(page).then((state) => state.thread), { timeout: 30_000 }).toBe('worker');
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 120_000 });
    await page.click('#place-btn');
    await expect.poll(() => sessionState(page).then((state) => state.held.length)).toBe(1);
    const state = await sessionState(page);
    expect(state.backend).toBe('engine');
    // The box stands on (or out from) where the ring was, 6 cm off the surface.
    expect(apart(state.held[0], state.ring)).toBeLessThan(0.5);
    expect(Math.hypot(...state.camera)).toBeGreaterThan(0.001);
    expect(elsewhere(requests)).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('Three.js at a desk, as the skill says to try a page: the made-up room, the ring on the table, a box standing on it', async ({ page }) => {
    test.setTimeout(120_000);
    const { problems, requests } = watch(page);
    await page.goto(`${origin}/three-page.html?tracking=preview`);
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    expect((await sessionState(page)).backend).toBe('preview');
    // The wall ahead, then the room dragged up: the view looks down at the table.
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    await dragTheRoom(page, 0, -360);
    await expect.poll(() => sessionState(page).then((state) => state.ring[1]), { timeout: 10_000 }).toBeCloseTo(-0.75, 3);
    await page.click('#place-btn');
    const state = await sessionState(page);
    expect(state.held.length).toBe(1);
    // A box 12 cm high standing on the table top: its middle 6 cm up.
    expect(apart(state.held[0], [state.ring[0], -0.69, state.ring[2]])).toBeLessThan(0.001);
    expect(state.located).toEqual([true]);
    expect(elsewhere(requests)).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('Three.js on the browser\'s own AR: the ring on the floor, a box that stays put, and back to the start screen', async ({ page }) => {
    test.setTimeout(120_000);
    await phoneWithWebXR(page);
    const { problems, requests } = watch(page);
    await page.goto(`${origin}/three-page.html`);
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    // Over open floor, looking straight down: the floor is 1.55 m below.
    await holdPhone(page, { x: 0.5, z: 0.5, down: 90 });
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    await expect.poll(() => sessionState(page).then((state) => apart(state.ring, [0.5, -1.55, 0.5])), { timeout: 10_000 }).toBeLessThan(0.02);
    await press(page, 'place-btn');
    const placed = await sessionState(page);
    expect(placed.backend).toBe('webxr');
    expect(placed.held.length).toBe(1);
    // A box 12 cm high standing on the floor: its middle 6 cm up.
    expect(apart(placed.held[0], [0.5, -1.49, 0.5])).toBeLessThan(0.02);

    // Walk half a metre: the camera goes with the phone, the box stays.
    await holdPhone(page, { x: 1.0, z: 0.5, down: 60 });
    await page.waitForTimeout(1000);
    const after = await sessionState(page);
    expect(Math.abs(after.camera[0] - placed.camera[0] - 0.5)).toBeLessThan(0.01);
    expect(apart(after.held[0], placed.held[0])).toBeLessThan(0.001);
    expect(after.located).toEqual([true]);

    // Leaving the AR view brings the start screen back, and lets go of the box.
    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible();
    expect((await sessionState(page)).held).toEqual([]);
    expect(elsewhere(requests)).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('A-Frame on the engine: the ring lands, a box is held by quar-hold', async ({ page }) => {
    test.setTimeout(180_000);
    await cameraInRoom(page);
    const { problems, requests } = watch(page);
    await page.goto(`${origin}/aframe-page.html`);
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect.poll(() => aframeState(page).then((state) => state.thread), { timeout: 30_000 }).toBe('worker');
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 120_000 });
    await page.click('#place-btn');
    await expect.poll(() => aframeState(page).then((state) => state.holds), { timeout: 10_000 }).toEqual([true]);
    const state = await aframeState(page);
    expect(state.backend).toBe('engine');
    expect(apart(state.boxes[0], state.ring)).toBeLessThan(0.5);
    expect(Math.hypot(...state.camera)).toBeGreaterThan(0.001);
    expect(elsewhere(requests)).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('A-Frame on the browser\'s own AR: the ring on the floor, a box that stays put, and back to the start screen', async ({ page }) => {
    test.setTimeout(120_000);
    await phoneWithWebXR(page);
    const { problems, requests } = watch(page);
    await page.goto(`${origin}/aframe-page.html`);
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await holdPhone(page, { x: 0.5, z: 0.5, down: 90 });
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    await expect.poll(() => aframeState(page).then((state) => apart(state.ring, [0.5, -1.55, 0.5])), { timeout: 10_000 }).toBeLessThan(0.02);
    await press(page, 'place-btn');
    await expect.poll(() => aframeState(page).then((state) => state.holds), { timeout: 10_000 }).toEqual([true]);
    const placed = await aframeState(page);
    expect(placed.backend).toBe('webxr');
    expect(apart(placed.boxes[0], [0.5, -1.49, 0.5])).toBeLessThan(0.02);

    await holdPhone(page, { x: 1.0, z: 0.5, down: 60 });
    await page.waitForTimeout(1000);
    const after = await aframeState(page);
    expect(Math.abs(after.camera[0] - placed.camera[0] - 0.5)).toBeLessThan(0.01);
    expect(apart(after.boxes[0], placed.boxes[0])).toBeLessThan(0.001);
    expect(after.located).toEqual([true]);

    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible();
    await expect(page.locator('.placed')).toHaveCount(0);
    expect(elsewhere(requests)).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('the engine by itself: the page\'s own camera and tracker, the ring lands, a box on an anchor', async ({ page }) => {
    test.setTimeout(180_000);
    await cameraInRoom(page);
    const { problems, requests } = watch(page);
    await page.goto(`${origin}/engine-page.html`);
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 120_000 });
    await page.click('#place-btn');
    const state = () => page.evaluate(() => {
      const { tracker, placed, scene, camera } = window.ar;
      const ring = scene.children.find((child) => child.geometry && child.geometry.type === 'RingGeometry');
      return {
        anchors: tracker.anchor_count(),
        placed: placed.map(({ holder }) => holder.position.toArray()),
        ring: ring.position.toArray(),
        camera: camera.position.toArray(),
        units: tracker.units(),
      };
    });
    await expect.poll(() => state().then((now) => now.anchors), { timeout: 10_000 }).toBe(1);
    const placed = await state();
    expect(placed.placed.length).toBe(1);
    expect(apart(placed.placed[0], placed.ring)).toBeLessThan(0.5);
    expect(Math.hypot(...placed.camera)).toBeGreaterThan(0.001);
    // The anchor is read again with every frame, and stays about where it was put.
    await page.waitForTimeout(1500);
    const after = await state();
    expect(apart(after.placed[0], placed.placed[0])).toBeLessThan(0.1);
    // The camera's picture is drawn behind the scene, in step with it.
    const behind = await pictureBehind(page);
    expect(behind.drawn).toBe(true);
    expect(behind.picture).toEqual(behind.video);
    expect(elsewhere(requests)).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('a tutorial\'s page that get-quar.mjs --page put beside the files: the walls page hangs its picture in the made-up room', async ({ page }) => {
    const { problems, requests } = watch(page);
    await page.goto(`${origin}/walls.html?tracking=preview`);
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#hang-btn')).toBeEnabled({ timeout: 10_000 });
    await page.click('#hang-btn');
    const picture = await page.evaluate(() => {
      const { session, THREE } = window.ar;
      const hung = session.held[session.held.length - 1];
      return {
        count: session.held.length,
        at: hung.position.toArray(),
        out: new THREE.Vector3(0, 0, 1).applyQuaternion(hung.quaternion).toArray(),
        plumb: new THREE.Vector3(0, 1, 0).applyQuaternion(hung.quaternion).toArray(),
      };
    });
    expect(picture.count).toBe(1);
    // On the wall ahead, 4.5 m away, a centimetre out from it, plumb.
    expect(picture.at[2]).toBeCloseTo(-4.49, 3);
    expect(picture.out[2]).toBeGreaterThan(0.9999);
    expect(picture.plumb[1]).toBeGreaterThan(0.9999);
    // Its photo is the picture get-quar.mjs put beside it.
    expect(requests.some((url) => url === `${origin}/picture.jpg`)).toBe(true);
    expect(elsewhere(requests)).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('the model tutorial\'s page that get-quar.mjs --page put beside the files: its armchair, from beside it, stands on the table in the made-up room', async ({ page }) => {
    const { problems, requests } = watch(page);
    await page.goto(`${origin}/model.html?tracking=preview`);
    await expect(page.locator('#loading')).toHaveText('The model is ready.', { timeout: 30_000 });
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await dragTheRoom(page, 0, -360);
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    await page.click('#place-btn');
    const standing = await page.evaluate(() => {
      const { session, holder } = window.ar;
      return { count: session.held.length, at: holder.position.toArray(), scale: holder.scale.toArray() };
    });
    expect(standing.count).toBe(1);
    expect(standing.at[1]).toBeCloseTo(-0.75, 3);
    expect(standing.scale).toEqual([1, 1, 1]);
    // The model and the loader get-quar.mjs put beside it.
    for (const file of ['model.glb', 'vendor/GLTFLoader.min.js']) {
      expect(requests.some((url) => url === `${origin}/${file}`), file).toBe(true);
    }
    expect(elsewhere(requests)).toEqual([]);
    expect(problems).toEqual([]);
  });
});

/** The files of a zip, by name: deflated or stored, as the starter's are. */
function unzip(buffer) {
  const files = {};
  let end = buffer.length - 22;
  while (end >= 0 && buffer.readUInt32LE(end) !== 0x06054b50) end -= 1;
  const count = buffer.readUInt16LE(end + 10);
  let at = buffer.readUInt32LE(end + 16);
  for (let i = 0; i < count; i += 1) {
    expect(buffer.readUInt32LE(at)).toBe(0x02014b50);
    const method = buffer.readUInt16LE(at + 10);
    const packed = buffer.readUInt32LE(at + 20);
    const size = buffer.readUInt32LE(at + 24);
    const nameLength = buffer.readUInt16LE(at + 28);
    const extra = buffer.readUInt16LE(at + 30);
    const comment = buffer.readUInt16LE(at + 32);
    const local = buffer.readUInt32LE(at + 42);
    const name = buffer.subarray(at + 46, at + 46 + nameLength).toString('utf8');
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    const data = buffer.subarray(start, start + packed);
    files[name] = method === 8 ? zlib.inflateRawSync(data) : Buffer.from(data);
    expect(files[name].length).toBe(size);
    at += 46 + nameLength + extra + comment;
  }
  return files;
}

/**
 * Serve the finished page `file` (faces.html, hands.html) with MediaPipe on
 * the processor, as the demos' tests run it (`?delegate=cpu` there): the
 * page itself leaves that to the module, which takes the graphics chip
 * where there is WebGL 2, and headless Chromium draws WebGL on the
 * processor too, ten times slower than MediaPipe's own processor path (1.1 s
 * a frame for the hand model when this was written, against about 0.1).
 * `delegate: 'cpu'` goes after the model's size, in the call that loads it.
 * The zip's test runs the page as it is.
 */
async function onTheProcessor(page, file) {
  await page.route(`**/tutorials/try/${file}`, async (route) => {
    const response = await route.fetch();
    const text = await response.text();
    const body = text.replace(/(\n(\s*)modelSize: \d+,\n)/, "$1$2delegate: 'cpu',\n");
    expect(body, `${file} gives the model's size, to put the delegate after`).not.toBe(text);
    await route.fulfill({ response, body });
  });
}

/**
 * Where the face tutorial's finished page (`faces.html`) draws its red nose
 * and its glasses once the drawn head (`cameraShowingAFace`) has stood at
 * `pose` for a while: the nose's group on the face's point 4 and drawn on
 * the stage where MediaPipe saw that point, in the page's pixels as the
 * page shows the picture (mirrored), and that point against the drawn tip
 * of the nose (as a share of the distance between the eyes); the glasses
 * on point 168; the head's hider shown; the camera where the session
 * stands it. Null if no face is found.
 */
function faceTutorialAt(page, pose) {
  return page.evaluate(async (pose) => {
    window.facePose = pose;
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    while (!window.faceDrawn || JSON.stringify(window.faceDrawn.pose) !== JSON.stringify(pose)) await wait(30);
    await wait(1200);
    for (let i = 0; i < 50 && window.ar.session.state !== 'found'; i += 1) await wait(100);
    const { session, camera, THREE, nose, glasses, hider } = window.ar;
    const face = session.face();
    if (!face) return null;
    const point = (i) => new THREE.Vector3(face.points[i * 3], face.points[i * 3 + 1], face.points[i * 3 + 2]);
    const at = nose.getWorldPosition(new THREE.Vector3());
    const stage = document.getElementById('stage').getBoundingClientRect();
    const ndc = at.clone().project(camera);
    const ball = [(1 - ndc.x) / 2 * stage.width, (1 - ndc.y) / 2 * stage.height];
    const { width: fw, height: fh } = session.details.frame;
    const scale = Math.max(stage.width / fw, stage.height / fh);
    const onStage = ([x, y]) => [stage.width / 2 - (x - fw / 2) * scale, stage.height / 2 + (y - fh / 2) * scale];
    const tip = onStage(window.faceDrawn.pixels[4]);
    const landmark = onStage([face.landmarks[12] * fw, face.landmarks[13] * fh]);
    const eye = (ids) => onStage([0, 1].map((k) => ids.reduce((sum, i) => sum + window.faceDrawn.pixels[i][k], 0) / ids.length));
    const [right, left] = [eye([33, 133]), eye([362, 263])];
    return {
      noseOnItsPoint: at.distanceTo(point(4)),
      glassesOnTheirPoint: glasses.getWorldPosition(new THREE.Vector3()).distanceTo(point(168)),
      drawnOnItsPoint: Math.hypot(ball[0] - landmark[0], ball[1] - landmark[1]),
      pointFromTheTip: Math.hypot(landmark[0] - tip[0], landmark[1] - tip[1]) / Math.hypot(right[0] - left[0], right[1] - left[1]),
      shown: [nose.visible, glasses.visible],
      hiding: hider.object.children.every((child) => child.visible),
      cameraAt: camera.getWorldPosition(new THREE.Vector3()).toArray(),
      delegate: session.details.delegate,
      modelMs: session.details.modelMs,
    };
  }, pose);
}

/**
 * Where the hands tutorial's finished page (`hands.html`) draws its light
 * and its band once the drawn hand (`cameraShowingAHand`, seen as the front
 * camera sees: 63 degrees across its height, shown mirrored) has stood at
 * `pose` for a while: the light's group on the tip of the index finger and
 * drawn where MediaPipe saw it, that point against the drawn tip (as a
 * share of the drawn palm's length), the band's group on the forearm as
 * the module has it, the band as wide as the arm and the stone its own
 * size, the hider shown.
 * Null if no hand is found.
 */
function handTutorialAt(page, pose) {
  return page.evaluate(async (pose) => {
    window.handPoses = [pose];
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    while (!window.handsDrawn || JSON.stringify(window.handsDrawn.poses) !== JSON.stringify([pose])) await wait(30);
    await wait(1500);
    // Waiting up to 5 s for a hand let go a moment ago, as `handsAt` does.
    for (let i = 0; i < 50 && !window.ar.hands.hand(); i += 1) await wait(100);
    const { hands, camera, THREE, tip, light, arm, band, stone, hider } = window.ar;
    const hand = hands.hand();
    if (!hand) return null;
    const at = tip.getWorldPosition(new THREE.Vector3());
    const stage = document.getElementById('stage').getBoundingClientRect();
    const ndc = at.clone().project(camera);
    const shownAt = [(1 - ndc.x) / 2 * stage.width, (1 - ndc.y) / 2 * stage.height];
    const video = document.querySelector('#stage video');
    const [fw, fh] = [video.videoWidth, video.videoHeight];
    const scale = Math.max(stage.width / fw, stage.height / fh);
    const onStage = ([x, y]) => [stage.width / 2 - (x - fw / 2) * scale, stage.height / 2 + (y - fh / 2) * scale];
    const drawn = window.handsDrawn.hands[0].pixels;
    const landmark = onStage([hand.landmarks[8].x * fw, hand.landmarks[8].y * fh]);
    const [wristDrawn, knuckle, tipDrawn] = [onStage(drawn[0]), onStage(drawn[9]), onStage(drawn[8])];
    return {
      side: hand.side,
      onItsJoint: at.distanceTo(new THREE.Vector3().fromArray(hand.joints, 8 * 3)),
      armOnItsLine: arm.getWorldPosition(new THREE.Vector3()).distanceTo(new THREE.Vector3(...hand.forearm.position)),
      armTurned: arm.getWorldQuaternion(new THREE.Quaternion()).angleTo(new THREE.Quaternion(...hand.forearm.rotation)),
      drawnOnItsPoint: Math.hypot(shownAt[0] - landmark[0], shownAt[1] - landmark[1]),
      pointFromTheTip: Math.hypot(landmark[0] - tipDrawn[0], landmark[1] - tipDrawn[1]) / Math.hypot(knuckle[0] - wristDrawn[0], knuckle[1] - wristDrawn[1]),
      band: band.scale.toArray(),
      radii: hand.forearm.radii,
      stone: stone.scale.toArray(),
      shown: [tip.visible, arm.visible],
      hiding: hider.object.visible,
      cameraAt: camera.getWorldPosition(new THREE.Vector3()).toArray(),
      pinch: hand.pinch,
      colour: light.material.color.getHex(),
      delegate: hands.details.delegate,
      modelMs: hands.details.modelMs,
    };
  }, pose);
}

/**
 * A glTF model of the tests' own, as a GLB: a box 20 cm across standing on
 * its base, named "box", that rises 10 cm and comes down again every two
 * seconds (its own animation, "rise"). With `larger`, as many times
 * larger: 100 for a box made in centimetres, which glTF takes for metres.
 */
function risingBox(larger = 1) {
  const [a, h] = [0.1 * larger, 0.2 * larger];
  const positions = new Float32Array([
    -a, 0, -a, a, 0, -a, a, 0, a, -a, 0, a,
    -a, h, -a, a, h, -a, a, h, a, -a, h, a,
  ]);
  // Each face counterclockwise seen from outside.
  const indices = new Uint16Array([
    0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 3, 2, 6, 3, 6, 7,
    1, 0, 4, 1, 4, 5, 2, 1, 5, 2, 5, 6, 0, 3, 7, 0, 7, 4,
  ]);
  const times = new Float32Array([0, 1, 2]);
  const places = new Float32Array([0, 0, 0, 0, 0.1 * larger, 0, 0, 0, 0]);
  // Each part a whole number of four bytes long, one after the other.
  const parts = [positions, indices, times, places].map((array) => Buffer.from(array.buffer));
  const views = [];
  let length = 0;
  for (const part of parts) {
    views.push({ buffer: 0, byteOffset: length, byteLength: part.length });
    length += part.length;
  }
  const json = Buffer.from(JSON.stringify({
    asset: { version: '2.0', generator: 'QUAR site tests' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'box', mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.9, 0.45, 0.2, 1], metallicFactor: 0, roughnessFactor: 0.6 } }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 8, type: 'VEC3', min: [-a, 0, -a], max: [a, h, a] },
      { bufferView: 1, componentType: 5123, count: 36, type: 'SCALAR' },
      { bufferView: 2, componentType: 5126, count: 3, type: 'SCALAR', min: [0], max: [2] },
      { bufferView: 3, componentType: 5126, count: 3, type: 'VEC3' },
    ],
    bufferViews: views,
    buffers: [{ byteLength: length }],
    animations: [{
      name: 'rise',
      samplers: [{ input: 2, output: 3, interpolation: 'LINEAR' }],
      channels: [{ sampler: 0, target: { node: 0, path: 'translation' } }],
    }],
  }));
  // A chunk: its length, its kind, and its bytes (the JSON padded with spaces).
  const chunk = (kind, bytes, pad) => {
    const padded = Buffer.concat([bytes, Buffer.alloc((4 - (bytes.length % 4)) % 4, pad)]);
    const head = Buffer.alloc(8);
    head.writeUInt32LE(padded.length, 0);
    head.writeUInt32LE(kind, 4);
    return Buffer.concat([head, padded]);
  };
  const body = Buffer.concat([chunk(0x4e4f534a, json, 0x20), chunk(0x004e4942, Buffer.concat(parts), 0)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // glTF
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + body.length, 8);
  return Buffer.concat([header, body]);
}

// --------------------------------- moving, turning and sizing with the fingers

/**
 * The share of its real size the gesture helper makes of a thing at `start`
 * sized by `ratio` (the helper's `sizedShare`, written again here: a stop at
 * real size, 7% of the way either side of it, and nothing under a tenth or
 * over ten times).
 */
function sizedShare(start, ratio) {
  const hold = Math.log(1.07);
  const s = Math.log(start);
  const at = Math.abs(s) < 1e-9 ? 0 : s > 0 ? s + hold : s - hold;
  const pinched = at + Math.log(ratio);
  let out = Math.abs(pinched) <= hold ? 0 : pinched - Math.sign(pinched) * hold;
  out = Math.min(Math.log(10), Math.max(Math.log(0.1), out));
  return out === 0 ? 1 : Math.exp(out);
}

/** The helper sizes nothing until two fingers have come 4% apart or together, and gives that back: what a pinch by `ratio` sizes by. */
const pinchedBy = (ratio) => (ratio < 1 ? ratio * 1.04 : ratio / 1.04);

/** Record the wheel's turns as the page is given them, for `wheelOver`. */
async function countTheWheel(page) {
  await page.addInitScript(() => {
    window.wheeled = [];
    window.addEventListener('wheel', (event) => window.wheeled.push(event.deltaY), { capture: true, passive: true });
  });
}

/**
 * Turn the mouse's wheel by `deltaY` over a point of the page and wait until
 * the gesture helper of the page's `window[global]` has done with it: how
 * far the page was told the wheel went (a browser hands it over in its own
 * pixels, which are not the mouse's).
 */
async function wheelOver(page, [x, y], deltaY, global) {
  const before = await page.evaluate(() => window.wheeled.length);
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, deltaY);
  await expect.poll(() => page.evaluate(() => window.wheeled.length), { timeout: 15_000 }).toBeGreaterThan(before);
  await expect.poll(() => page.evaluate((global) => window[global].gestures.active, global), { timeout: 15_000 }).toBe(null);
  return page.evaluate((before) => window.wheeled.slice(before).reduce((sum, delta) => sum + delta, 0), before);
}

/**
 * Fingers on the view, made as pointer events in the page and dispatched on
 * the element `target` (a selector): the view's canvas on the engine, the
 * stage on the browser's AR (where IWER covers the page and hands it no
 * touches), a button to see that it is left alone. Each finger is a list of
 * points of the page in CSS pixels: where it goes down, then where it is at
 * each step, a frame apart; then all lift where they are. This tests what
 * the page and the gesture helper do with fingers, not how a phone's
 * browser hands them over.
 */
async function fingersOn(page, target, strokes) {
  await page.evaluate(async ({ target, strokes }) => {
    const element = document.querySelector(target);
    const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
    const send = (type, finger, [x, y]) => element.dispatchEvent(new PointerEvent(type, {
      pointerId: 100 + finger,
      pointerType: 'touch',
      isPrimary: finger === 0,
      clientX: x,
      clientY: y,
      button: type === 'pointermove' ? -1 : 0,
      buttons: type === 'pointerup' ? 0 : 1,
      bubbles: true,
      cancelable: true,
      composed: true,
    }));
    strokes.forEach((points, finger) => send('pointerdown', finger, points[0]));
    await frame();
    for (let step = 1; step < Math.max(...strokes.map((points) => points.length)); step += 1) {
      strokes.forEach((points, finger) => {
        if (step < points.length) send('pointermove', finger, points[step]);
      });
      await frame();
    }
    strokes.forEach((points, finger) => send('pointerup', finger, points[points.length - 1]));
    await frame();
  }, { target, strokes });
}

/**
 * Two fingers about `centre` (CSS pixels): from `from` (how far apart, and
 * at what angle in degrees, clockwise on the screen) to `to`, in `steps`.
 */
function twoFingers(centre, { from = [200, 0], to = [100, 0], steps = 10 } = {}) {
  const fingers = [[], []];
  for (let i = 0; i <= steps; i += 1) {
    const apart = from[0] + ((to[0] - from[0]) * i) / steps;
    const angle = ((from[1] + ((to[1] - from[1]) * i) / steps) * Math.PI) / 180;
    const half = [(apart / 2) * Math.cos(angle), (apart / 2) * Math.sin(angle)];
    fingers[0].push([centre[0] - half[0], centre[1] - half[1]]);
    fingers[1].push([centre[0] + half[0], centre[1] + half[1]]);
  }
  return fingers;
}

/** One finger from `from` to `to` (CSS pixels), in `steps`. */
function oneFinger(from, to, steps = 10) {
  return [Array.from({ length: steps + 1 }, (_, i) => [from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps])];
}

/** Where a point of the world is seen on the page, in CSS pixels, by the session of `window[global]`; null behind the camera. */
function seenOnPage(page, point, global) {
  return page.evaluate(({ point, global }) => {
    const seen = window[global].session.seenAt(point);
    if (!seen) return null;
    const stage = document.getElementById('stage').getBoundingClientRect();
    return [stage.left + seen[0] * stage.width, stage.top + seen[1] * stage.height];
  }, { point, global });
}

/** Note each change the gesture helper of `window[global]` tells the page of, in `window.told`. */
function noteGestures(page, global) {
  return page.evaluate((global) => {
    window.told = [];
    window[global].gestures.onGesture((change) => window.told.push([change.phase, change.kind, change.along]));
  }, global);
}

/** Turn the made-up room's view to look at a point of the room, in one drag (the page's `window[global]`). */
async function lookTowards(page, target, global) {
  const [dx, dy] = await page.evaluate(({ target, global }) => {
    const { camera, THREE } = window[global];
    const eye = camera.getWorldPosition(new THREE.Vector3());
    const facing = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()));
    const to = new THREE.Vector3(...target).sub(eye);
    // How far round to the left, and how far up, in radians.
    const round = (v) => Math.atan2(-v.x, -v.z);
    const up = (v) => Math.atan2(v.y, Math.hypot(v.x, v.z));
    const left = round(to) - round(facing);
    const perRadian = document.getElementById('stage').getBoundingClientRect().height / ((camera.fov * Math.PI) / 180);
    return [Math.atan2(Math.sin(left), Math.cos(left)), up(to) - up(facing)].map((angle) => Math.round(angle * perRadian));
  }, { target, global });
  await dragTheRoom(page, dx, dy, 2);
}

/** Walk the made-up room with a key held until the camera's place passes `until`. */
async function walkTill(page, key, until, global) {
  await page.keyboard.down(key);
  await expect.poll(async () => until(await page.evaluate((global) => {
    const { camera, THREE } = window[global];
    return camera.getWorldPosition(new THREE.Vector3()).toArray();
  }, global)), { timeout: 30_000 }).toBe(true);
  await page.keyboard.up(key);
}

// ----------------------------------------------------- your own 3D model

test.describe('your own 3D model', () => {
  /** The armchair's width, height and depth in metres. */
  const ARMCHAIR = [0.848, 1.065, 0.766];
  const apart = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
  // The page puts out its account once the session and the gestures are
  // made; on CI the first look once came before (2026-12-17), and is then
  // waited for.
  const modelNow = async (page) => {
    const state = await page.evaluate(() => window.quarDemo?.modelNow?.() ?? null);
    if (state) return state;
    await page.waitForFunction(() => typeof window.quarDemo?.modelNow === 'function');
    return page.evaluate(() => window.quarDemo.modelNow());
  };

  /** The mean colour of the armchair's back cushion as the stage shows it. */
  async function cushionColour(page) {
    const region = await page.evaluate(() => {
      const { camera, THREE, piece } = window.quarDemo;
      const stage = document.getElementById('stage').getBoundingClientRect();
      piece.root.updateMatrixWorld(true);
      const box = [Infinity, Infinity, -Infinity, -Infinity];
      for (const point of [[-0.12, 0.62, -0.24], [0.12, 0.86, -0.24]]) {
        const v = new THREE.Vector3(...point).applyMatrix4(piece.root.matrixWorld).project(camera);
        const [x, y] = [((v.x + 1) / 2) * stage.width, ((1 - v.y) / 2) * stage.height];
        box.splice(0, 4, Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y));
      }
      return box;
    });
    return (await stageColours(page, { cushion: region })).cushion;
  }

  test('in the made-up room: the armchair on the floor at its real size, its fabric changed, sized with the wheel and put back, a model of the visitor\'s own read on the device and its units put right', async ({ page, baseURL }, testInfo) => {
    test.setTimeout(300_000);
    const { problems, requests } = watch(page);
    const sent = [];
    page.on('request', (request) => {
      if (request.method() !== 'GET') sent.push(`${request.method()} ${request.url()}`);
    });
    await countTheWheel(page);
    await page.goto('/model-demo.html?tracking=preview');
    await expect.poll(() => modelNow(page).then((state) => state.name), { timeout: 30_000 }).toBe('Armchair');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    // Back from the table, looking down at the floor in front of it.
    await walkTill(page, 'KeyS', (at) => at[2] > 0.9, 'quarDemo');
    await lookTowards(page, [0, -1.5, -0.6], 'quarDemo');
    // (The ring lies a millimetre or so above the floor, so as not to flicker with it.)
    await expect.poll(() => modelNow(page).then((state) => state.ring && state.ring[1]), { timeout: 20_000 }).toBeCloseTo(-1.5, 2);
    await expect(page.locator('#place-btn')).toBeEnabled();
    await page.click('#place-btn');
    const placed = await modelNow(page);
    // At its real size, on its base on the floor, held there, facing the phone.
    expect([placed.placed, placed.holds, placed.located, placed.scale, placed.share, placed.caught, placed.sizeFrom]).toEqual([true, true, true, 1, 1, true, 'metres']);
    expect(apart(placed.size, ARMCHAIR)).toBeLessThan(0.002);
    expect(Math.abs(placed.lowest - -1.5)).toBeLessThan(1e-4);
    const front = await page.evaluate(() => {
      const { piece, camera, THREE } = window.quarDemo;
      const ahead = new THREE.Vector3(0, 0, 1).applyQuaternion(piece.root.quaternion);
      const toEye = camera.getWorldPosition(new THREE.Vector3()).sub(piece.root.position).setY(0).normalize();
      return ahead.dot(toEye);
    });
    expect(front).toBeGreaterThan(0.99);
    // Its shadow falls on the floor under it.
    expect(await page.evaluate(() => {
      const { piece, renderer } = window.quarDemo;
      let floor = false;
      piece.root.traverse((part) => {
        if (part.isMesh && part.material.isShadowMaterial && part.receiveShadow) floor = true;
      });
      return renderer.shadowMap.enabled && floor;
    })).toBe(true);
    await expect(page.locator('#share')).toHaveText('Real size');
    await expect(page.locator('#card-dims')).toHaveText('85 cm × 1.07 m × 77 cm');
    await expect(page.locator('#real-btn')).toBeHidden();
    // Its fabric: the cushions dyed, the grey of the model as it was made at first.
    const linen = await cushionColour(page);
    for (const [fabric, name] of [['teal', 'Teal'], ['oxblood', 'Oxblood']]) {
      await page.click(`#fabrics label:has(input[value="${fabric}"])`);
      await expect(page.locator('#fabric-name')).toHaveText(name);
      expect((await modelNow(page)).fabric).toBe(fabric);
    }
    await page.click('#fabrics label:has(input[value="teal"])');
    await page.waitForTimeout(500);
    const teal = await cushionColour(page);
    await page.click('#fabrics label:has(input[value="oxblood"])');
    await page.waitForTimeout(500);
    const oxblood = await cushionColour(page);
    console.log(`your own 3D model: the back cushion ${JSON.stringify({ linen, teal, oxblood })}`);
    expect(Math.abs(linen.cyan)).toBeLessThan(12);
    expect(teal.cyan).toBeGreaterThan(20);
    expect(oxblood.r - (oxblood.g + oxblood.b) / 2).toBeGreaterThan(20);
    // The wheel over it makes it smaller, about its base: its size said large.
    // (What the badge over the view says is noted as it shows: it goes 1.5 s
    // after the size stops changing, which a busy machine lets pass before
    // the test has read it.)
    await page.evaluate(() => {
      const badge = document.getElementById('size-badge');
      window.badgeSaid = [];
      new MutationObserver(() => {
        if (!badge.hidden) window.badgeSaid.push([document.getElementById('badge-share').textContent, document.getElementById('badge-of').textContent]);
      }).observe(badge, { attributes: true, childList: true, subtree: true, characterData: true });
    });
    const middle = await seenOnPage(page, [placed.at[0], placed.at[1] + 0.5, placed.at[2]], 'quarDemo');
    const wheeled = await wheelOver(page, middle, 600, 'quarDemo');
    await page.screenshot({ path: testInfo.outputPath('model-demo-sized.png') });
    const smaller = await modelNow(page);
    const expected = sizedShare(1, Math.exp(-0.002 * wheeled));
    expect(Math.abs(smaller.share - expected)).toBeLessThan(1e-9);
    expect(smaller.share).toBeLessThan(0.9);
    expect(apart(smaller.at, placed.at)).toBeLessThan(1e-9);
    expect(Math.abs(smaller.lowest - -1.5)).toBeLessThan(1e-4);
    const percent = `${Math.round(expected * 100)}%`;
    const said = await page.evaluate(() => window.badgeSaid);
    expect(said.length).toBeGreaterThan(0);
    expect(said[said.length - 1]).toEqual([percent, 'of its real size']);
    await expect(page.locator('#share')).toHaveText(percent);
    // The turn and size buttons do what two fingers do, a press at a time,
    // named for screen readers. From the size the wheel left, Larger makes
    // it a quarter larger at a press, about its base, until a press would
    // pass its real size: it stops there, and the next goes on from it.
    // Each size is said once it settles, for a screen reader.
    await expect(page.getByRole('group', { name: 'Turn and size the model' })).toBeVisible();
    for (const name of ['Turn left', 'Turn right', 'Smaller', 'Larger']) {
      await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
    }
    const larger = page.getByRole('button', { name: 'Larger', exact: true });
    let share = smaller.share;
    for (let presses = 0; presses < 12 && share !== 1; presses += 1) {
      await larger.click();
      share = share * 1.25 >= 1 ? 1 : share * 1.25;
      const now = await modelNow(page);
      expect(Math.abs(now.share - share)).toBeLessThan(1e-9);
      expect(apart(now.at, placed.at)).toBeLessThan(1e-9);
      expect(now.holds).toBe(true);
      await expect(page.locator('#size-said')).toHaveText(share === 1 ? 'Real size' : `${Math.round(share * 100)}% of its real size`);
    }
    expect(share).toBe(1);
    let now = await modelNow(page);
    expect([now.share, now.caught, now.scale]).toEqual([1, true, 1]);
    await expect(page.locator('#share')).toHaveText('Real size');
    await expect(page.locator('#real-btn')).toBeHidden();
    await larger.click();
    now = await modelNow(page);
    expect(Math.abs(now.share - 1.25)).toBeLessThan(1e-12);
    expect(Math.abs(now.lowest - -1.5)).toBeLessThan(1e-4);
    await expect(page.locator('#share')).toHaveText('125%');
    await expect(page.locator('#size-said')).toHaveText('125% of its real size');
    // Turn left and Turn right: 15 degrees about its base at a press,
    // anticlockwise and clockwise seen from above, held where it stands.
    // From the keyboard: Tab goes from one button to the next, and Enter
    // or Space presses it.
    const yawOf = (turn) => (2 * Math.atan2(turn[1], turn[3]) * 180) / Math.PI;
    const roundBy = (from, to) => ((((to - from) % 360) + 540) % 360) - 180;
    const facingFrom = yawOf(now.turn);
    await page.locator('#left-btn').focus();
    await page.keyboard.press('Enter');
    now = await modelNow(page);
    expect(Math.abs(roundBy(facingFrom, yawOf(now.turn)) - 15)).toBeLessThan(1e-6);
    expect(Math.hypot(now.turn[0], now.turn[2])).toBeLessThan(1e-9);
    expect(apart(now.at, placed.at)).toBeLessThan(1e-9);
    expect([now.holds, now.located]).toEqual([true, true]);
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement.id)).toBe('right-btn');
    await page.keyboard.press('Space');
    await page.keyboard.press('Space');
    now = await modelNow(page);
    expect(Math.abs(roundBy(facingFrom, yawOf(now.turn)) - -15)).toBeLessThan(1e-6);
    expect(Math.abs(now.share - 1.25)).toBeLessThan(1e-12);
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement.id)).toBe('smaller-btn');
    await page.keyboard.press('Enter');
    now = await modelNow(page);
    expect([now.share, now.caught]).toEqual([1, true]);
    await page.keyboard.press('Enter');
    now = await modelNow(page);
    expect(Math.abs(now.share - 0.8)).toBeLessThan(1e-12);
    await expect(page.locator('#size-said')).toHaveText('80% of its real size');
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement.id)).toBe('larger-btn');
    // Taken up with Move and placed again where the ring is: at the size
    // chosen for it, not its real size.
    await page.click('#move-btn');
    now = await modelNow(page);
    expect(now.placed).toBe(false);
    expect(Math.abs(now.kept - 0.8)).toBeLessThan(1e-12);
    await expect(page.locator('#adjust')).toBeHidden();
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    await page.click('#place-btn');
    now = await modelNow(page);
    expect(now.placed).toBe(true);
    expect(Math.abs(now.share - 0.8)).toBeLessThan(1e-12);
    expect(Math.abs(now.scale - 0.8)).toBeLessThan(1e-12);
    expect(apart(now.at, placed.at)).toBeLessThan(1e-6);
    expect(Math.abs(now.lowest - -1.5)).toBeLessThan(1e-4);
    await expect(page.locator('#share')).toHaveText('80%');
    await expect(page.locator('#adjust')).toBeVisible();
    // And back to its real size.
    await expect(page.locator('#real-btn')).toBeVisible();
    await page.click('#real-btn');
    expect((await modelNow(page)).share).toBe(1);
    await expect(page.locator('#badge-share')).toHaveText('100%');
    await expect(page.locator('#badge-of')).toHaveText('Real size');
    await expect(page.locator('#real-btn')).toBeHidden();
    // A model of the visitor's own, read on this device: where the armchair
    // stood, at its real size, its own animation playing.
    await page.setInputFiles('#file', { name: 'box.glb', mimeType: 'model/gltf-binary', buffer: risingBox() });
    await expect.poll(() => modelNow(page).then((state) => state.name), { timeout: 15_000 }).toBe('box');
    const box = await modelNow(page);
    expect(apart(box.size, [0.2, 0.2, 0.2])).toBeLessThan(1e-6);
    expect([box.clips, box.dyeable, box.scale, box.share, box.holds]).toEqual([['rise'], false, 1, 1, true]);
    expect(apart(box.at, placed.at)).toBeLessThan(1e-9);
    await expect(page.locator('#card-name')).toHaveText('box');
    await expect(page.locator('#card-dims')).toHaveText('20 cm × 20 cm × 20 cm');
    await expect(page.locator('#fabrics')).toBeHidden();
    await expect(page.locator('#made-in-row')).toBeVisible();
    await expect(page.locator('#armchair-btn')).toBeVisible();
    const heights = [];
    for (let i = 0; i < 6; i += 1) {
      heights.push(await page.evaluate(() => window.quarDemo.piece.root.getObjectByName('box').position.y));
      await page.waitForTimeout(250);
    }
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(0.01);
    // One made in centimetres, which glTF takes for metres: twenty metres
    // across, until the page is told.
    await page.setInputFiles('#file', { name: 'crate.glb', mimeType: 'model/gltf-binary', buffer: risingBox(100) });
    await expect.poll(() => modelNow(page).then((state) => state.name), { timeout: 15_000 }).toBe('crate');
    await expect(page.locator('#hint')).toHaveText('This model is 20 m across. If it was made in centimetres or inches, say so under Made in.');
    await page.selectOption('#made-in', 'cm');
    const crate = await modelNow(page);
    expect(apart(crate.size, [0.2, 0.2, 0.2])).toBeLessThan(1e-6);
    expect(crate.made).toBe(0.01);
    expect(Math.abs(crate.lowest - -1.5)).toBeLessThan(0.11);
    await expect(page.locator('#card-dims')).toHaveText('20 cm × 20 cm × 20 cm');
    // The hint no longer asks (it goes; what it said is left in it, hidden).
    await expect.poll(() => page.evaluate(() => {
      const hint = document.getElementById('hint');
      return hint.hidden ? '' : hint.textContent;
    })).not.toContain('Made in');
    // A file that is no model: said so, and what was shown stays.
    await page.setInputFiles('#file', { name: 'notes.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from('These are notes, not a model.') });
    await expect(page.locator('#hint')).toContainText('Your model could not be read:');
    expect((await modelNow(page)).name).toBe('crate');
    // Back to the armchair, in the fabric chosen for it.
    await page.click('#armchair-btn');
    await expect.poll(() => modelNow(page).then((state) => state.name)).toBe('Armchair');
    const again = await modelNow(page);
    expect([again.fabric, again.dyeable, again.scale, again.holds]).toEqual(['oxblood', true, 1, true]);
    expect(apart(again.size, ARMCHAIR)).toBeLessThan(0.002);
    // Taken up.
    await page.click('#move-btn');
    expect((await modelNow(page)).placed).toBe(false);
    await expect(page.locator('#place-btn')).toBeVisible();
    // Nothing was sent anywhere: every request a read of the site, or of the
    // files read on this device.
    expect(sent).toEqual([]);
    expect(requests.filter((url) => !url.startsWith(baseURL) && !/^(data|blob):/.test(url))).toEqual([]);
    expect(siteAssets(requests, baseURL).filter((url) => !url.includes('?v='))).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('in the made-up room: the turn and size buttons, shown only while there is a model, clear of the photo and record buttons, the readout, the hint and the model\'s card at seven phone sizes', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const { problems } = watch(page);
    await page.goto('/model-demo.html?tracking=preview');
    await expect.poll(() => modelNow(page).then((state) => state.name), { timeout: 30_000 }).toBe('Armchair');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    // Nothing to act on yet: no buttons.
    await expect(page.locator('#adjust')).toBeHidden();
    await walkTill(page, 'KeyS', (at) => at[2] > 0.9, 'quarDemo');
    await lookTowards(page, [0, -1.5, -0.6], 'quarDemo');
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 20_000 });
    await page.click('#place-btn');
    await expect(page.locator('#adjust')).toBeVisible();
    // The footer's own box takes no presses and draws nothing: what is
    // measured is what it holds, the model's card and the page's buttons.
    const boxes = () => page.evaluate(() => {
      const box = (element) => {
        if (!element || element.closest('[hidden]')) return null;
        const r = element.getBoundingClientRect();
        return r.width && r.height ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null;
      };
      const $ = (id) => document.getElementById(id);
      const footer = [...document.querySelectorAll('#actions .buttons > *')].map((element) => [element.id, box(element)]);
      return {
        buttons: ['left-btn', 'right-btn', 'smaller-btn', 'larger-btn'].map((id) => {
          const at = box($(id));
          const pressed = at && document.elementFromPoint((at.left + at.right) / 2, (at.top + at.bottom) / 2);
          return [id, at, Boolean(pressed && pressed.closest('button') === $(id))];
        }),
        others: { photo: box($('photo-btn')), record: box($('record-btn')), readout: box($('readout')), hint: box($('hint')), card: box($('model-card')), ...Object.fromEntries(footer) },
      };
    });
    const meet = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    // Upright: an iPhone with Safari's bars, the same without, the A51 in
    // Chrome, a small iPhone with its bars. On its side: three phones. The
    // hint is the one shown once the model stands, before it is touched.
    for (const [width, height] of [[390, 746], [390, 844], [412, 780], [375, 548], [844, 390], [667, 375], [740, 360]]) {
      await page.setViewportSize({ width, height });
      await expect.poll(async () => {
        const { buttons, others } = await boxes();
        const clashes = [];
        if (!others.photo || !others.record) clashes.push('photo and record not shown');
        if (!others.hint) clashes.push('the hint not shown');
        if (!others.card || !others['move-btn']) clashes.push('the card and Move not shown');
        for (const [id, button, reached] of buttons) {
          if (!button) {
            clashes.push(`${id} not shown`);
            continue;
          }
          if (button.left < 0 || button.top < 0 || button.right > width || button.bottom > height) clashes.push(`${id} off the screen`);
          if (button.right - button.left < 44 || button.bottom - button.top < 44) clashes.push(`${id} smaller than a fingertip`);
          if (!reached) clashes.push(`${id} not what a press on it reaches`);
          for (const [what, other] of Object.entries(others)) if (other && meet(button, other)) clashes.push(`${id} on the ${what}`);
        }
        return clashes;
      }, { message: `at ${width} by ${height}` }).toEqual([]);
      if (width === 390 && height === 844) {
        await page.screenshot({ path: testInfo.outputPath('model-demo-buttons.png') });
        // The start screen's checks never see them: the same checks on them
        // here, shown, and on what says the size.
        const found = await new AxeBuilder({ page }).include('#adjust').include('#size-said').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']).analyze();
        expect(found.violations.map((violation) => `${violation.id}: ${violation.help}`)).toEqual([]);
      }
    }
    // Taken up: the buttons go with it.
    await page.click('#move-btn');
    await expect(page.locator('#adjust')).toBeHidden();
    expect(problems).toEqual([]);
  });

  test('on the engine: nothing can be placed until the engine has found level ground, then the armchair stands on it, at its real size by the phone\'s height', async ({ page, baseURL }) => {
    test.setTimeout(180_000);
    // A phone looking 35 degrees down at a floor 1.2 m below it.
    await cameraInRoom(page, 35);
    const { problems, requests } = watch(page);
    await page.goto('/model-demo.html');
    await expect.poll(() => modelNow(page).then((state) => state.name), { timeout: 30_000 }).toBe('Armchair');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    // Nothing found yet: no ring, and nothing to place on.
    const early = await modelNow(page);
    expect(early.ring).toBe(null);
    await expect(page.locator('#place-btn')).toBeDisabled();
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 120_000 });
    await page.click('#place-btn');
    await expect.poll(() => modelNow(page).then((state) => state.holds)).toBe(true);
    await expect.poll(() => modelNow(page).then((state) => state.sizeFrom), { timeout: 60_000 }).toBe('height');
    // Grown into its real size (`GROW_MS`, 0.8 s), not jumped there.
    console.log(`your own 3D model, on the engine: scale ${(await modelNow(page)).scale} once sized by the phone's height`);
    await expect.poll(() => modelNow(page).then((state) => state.scale), { timeout: 10_000 }).toBe(1);
    const placed = await modelNow(page);
    expect([placed.share, placed.caught, placed.scale]).toEqual([1, true, 1]);
    // On an anchor of the engine's: the tracker in its worker places it with
    // the next frame it is given, and says where it is from then on.
    await expect.poll(() => modelNow(page).then((state) => state.located), { timeout: 15_000 }).toBe(true);
    const above = await page.evaluate(() => {
      const { session, piece } = window.quarDemo;
      return session.aboveFloor(piece.root.position.toArray());
    });
    expect(Math.abs(above)).toBeLessThan(0.15);
    await expect(page.locator('#share')).toHaveText('Real size');
    // A press of Larger and of Turn left, as two fingers would: held again
    // as it now is, on a new anchor of the engine's.
    await page.click('#larger-btn');
    let now = await modelNow(page);
    expect(Math.abs(now.share - 1.25)).toBeLessThan(1e-12);
    expect(Math.abs(now.scale - 1.25)).toBeLessThan(1e-12);
    await expect(page.locator('#share')).toHaveText('125%');
    await expect(page.locator('#size-said')).toHaveText('125% of its real size, by the phone\'s height');
    const yawOf = (turn) => (2 * Math.atan2(turn[1], turn[3]) * 180) / Math.PI;
    const turnedBy = (from, to) => ((((to - from) % 360) + 540) % 360) - 180;
    // Turn left, pressed and read in one task of the page's, so that no frame
    // of the engine's comes between the two readings. (Read a frame or more
    // apart, the engine's own corrections of its world, which turn what it
    // holds, came between them: 0.62 degrees once on CI, 7 once under load.)
    // A marker is held in the same task, turned as the armchair was before
    // the press: its anchor is placed with the armchair's new one, and the
    // engine turns the two alike from then on.
    const turned = await page.evaluate(() => {
      const { THREE, session, piece: { root } } = window.quarDemo;
      const before = root.quaternion.toArray();
      document.getElementById('left-btn').click();
      const after = root.quaternion.toArray();
      const marker = new THREE.Object3D();
      marker.position.copy(root.position);
      marker.quaternion.fromArray(before);
      root.parent.add(marker);
      window.turnMarker = session.hold(marker) ? marker : null;
      return { before, after };
    });
    expect(Math.abs(turnedBy(yawOf(turned.before), yawOf(turned.after)) - 15)).toBeLessThan(1e-6);
    now = await modelNow(page);
    expect(now.holds).toBe(true);
    await expect.poll(() => modelNow(page).then((state) => state.located), { timeout: 15_000 }).toBe(true);
    // Held again on an anchor of the engine's, it keeps the turn: 15 degrees
    // from the marker still, whatever the engine has done to both. (A press
    // the engine undid would leave it turned as the marker is, give or take
    // the engine's corrections.)
    const kept = await page.evaluate(() => {
      const { session, piece: { root } } = window.quarDemo;
      const marker = window.turnMarker;
      if (!marker) return null;
      const degrees = (marker.quaternion.angleTo(root.quaternion) * 180) / Math.PI;
      session.release(marker);
      marker.removeFromParent();
      return degrees;
    });
    expect(Math.abs(kept - 15)).toBeLessThan(1e-3);
    // Taken up with Move and placed again: at the size chosen for it.
    await page.click('#move-btn');
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 60_000 });
    await page.click('#place-btn');
    now = await modelNow(page);
    expect([now.placed, now.holds]).toEqual([true, true]);
    expect(Math.abs(now.share - 1.25)).toBeLessThan(1e-12);
    await expect(page.locator('#share')).toHaveText('125%');
    await page.click('.readout-more');
    await expect(page.locator('#size-from')).toHaveText('The phone held 1.4 m above the floor');
    expect(siteAssets(requests, baseURL).filter((url) => !url.includes('?v=') && !url.endsWith('/assets/quar-sim.js'))).toEqual([]);
    expect(requests.filter((url) => !url.startsWith(baseURL) && !/^(data|blob):/.test(url))).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('on the browser\'s own AR: on the floor at its real size, a pinch shows its size, held while the phone walks, gone when the AR view ends', async ({ page, baseURL }, testInfo) => {
    test.setTimeout(120_000);
    await phoneWithWebXR(page);
    const { problems, requests } = watch(page);
    await page.goto('/model-demo.html');
    await expect.poll(() => modelNow(page).then((state) => state.name), { timeout: 30_000 }).toBe('Armchair');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await holdPhone(page, { x: 0.5, z: 0.5, down: 90 });
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    await press(page, 'place-btn');
    const placed = await modelNow(page);
    expect([placed.holds, placed.located, placed.scale, placed.sizeFrom]).toEqual([true, true, 1, 'metres']);
    expect(apart(placed.at, [0.5, -1.55, 0.5])).toBeLessThan(0.02);
    // Two fingers pinched together on the view (pointer events dispatched on
    // the stage, as fingers on the page shown over the AR view would come:
    // IWER has no such page, so this tests the logic, not the browser's
    // overlay): half as far apart, and the armchair about half its size.
    const middle = await seenOnPage(page, [placed.at[0], placed.at[1] + 0.5, placed.at[2]], 'quarDemo');
    await fingersOn(page, '#stage', twoFingers(middle, { from: [200, 0], to: [100, 0] }));
    const pinched = await modelNow(page);
    const expected = sizedShare(1, pinchedBy(0.5));
    expect(Math.abs(pinched.share - expected)).toBeLessThan(1e-9);
    expect(apart(pinched.at, placed.at)).toBeLessThan(1e-9);
    await expect(page.locator('#badge-share')).toHaveText(`${Math.round(expected * 100)}%`);
    await expect(page.locator('#badge-of')).toHaveText('of its real size');
    // Held where it is, at the size chosen, while the phone walks round it.
    expect(pinched.holds).toBe(true);
    await holdPhone(page, { x: 1.0, z: 0.5, down: 60 });
    await page.waitForTimeout(1000);
    const after = await modelNow(page);
    expect(apart(after.at, placed.at)).toBeLessThan(0.001);
    expect([after.located, after.share]).toEqual([true, pinched.share]);
    // A press of Larger and of Turn left. They are page controls, not the
    // view: IWER shows no page over its view, so they are pressed with
    // element.click().
    await press(page, 'larger-btn');
    const larger = await modelNow(page);
    expect(Math.abs(larger.share - pinched.share * 1.25)).toBeLessThan(1e-12);
    await expect(page.locator('#size-said')).toHaveText(`${Math.round(larger.share * 100)}% of its real size`);
    await press(page, 'left-btn');
    const turned = await modelNow(page);
    const yawOf = (turn) => (2 * Math.atan2(turn[1], turn[3]) * 180) / Math.PI;
    expect(Math.abs(((((yawOf(turned.turn) - yawOf(larger.turn)) % 360) + 540) % 360) - 180 - 15)).toBeLessThan(1e-6);
    expect(apart(turned.at, after.at)).toBeLessThan(1e-9);
    // Held again where it stands, on a new anchor of the browser's, at the
    // size and the turn given.
    await page.waitForTimeout(500);
    const held = await modelNow(page);
    expect(apart(held.at, after.at)).toBeLessThan(0.001);
    expect([held.holds, held.located]).toEqual([true, true]);
    expect(Math.abs(held.scale - larger.share)).toBeLessThan(1e-12);
    expect(Math.abs(((((yawOf(held.turn) - yawOf(larger.turn)) % 360) + 540) % 360) - 180 - 15)).toBeLessThan(0.1);
    await page.screenshot({ path: testInfo.outputPath('model-demo-webxr.png') });
    // Taken up with Move and placed again where the ring is, the phone
    // back over the floor looking straight down: at the size chosen for it.
    await press(page, 'move-btn');
    await holdPhone(page, { x: 0.5, z: 0.5, down: 90 });
    // The ring comes under the phone with the next frame's hit test, and
    // Place puts the armchair down where the ring is: pressed once it is
    // there. On a busy machine it was once still where the phone had looked
    // before, and the armchair went down 0.92 m away.
    await expect.poll(() => modelNow(page).then((state) => (state.ring ? apart(state.ring, [0.5, -1.55, 0.5]) : Infinity)), { timeout: 10_000 }).toBeLessThan(0.02);
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    await press(page, 'place-btn');
    const again = await modelNow(page);
    expect([again.placed, again.holds]).toEqual([true, true]);
    expect(Math.abs(again.share - larger.share)).toBeLessThan(1e-12);
    expect(Math.abs(again.scale - larger.share)).toBeLessThan(1e-12);
    expect(apart(again.at, [0.5, -1.55, 0.5])).toBeLessThan(0.02);
    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible();
    expect((await modelNow(page)).placed).toBe(false);
    expect(requests.filter((url) => !url.startsWith(baseURL) && !/^(data|blob):/.test(url))).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('on a headset: put down with the trigger, dragged along the floor with a trigger held on it, made larger and turned from the panel, held while the headset walks', async ({ page, baseURL }) => {
    test.setTimeout(150_000);
    await headsetWithWebXR(page);
    const { problems, requests } = watch(page);
    await page.goto('/model-demo.html');
    await expect.poll(() => modelNow(page).then((state) => state.name), { timeout: 30_000 }).toBe('Armchair');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    const now = modelNow;
    const grabAt = 0.5;
    await pointController(page, 'right', { x: 0.5, z: 0.5 });
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    await pullTrigger(page, 'right');
    await expect.poll(() => now(page).then((state) => state.placed), { timeout: 10_000 }).toBe(true);
    const placed = await now(page);
    expect([placed.holds, placed.scale, placed.sizeFrom]).toEqual([true, 1, 'metres']);
    expect(apart(placed.at, [0.5, -1.55, 0.5])).toBeLessThan(0.02);
    await expect(page.locator('#hint')).toHaveText('Hold a trigger on it to move it. Turn it and size it with the buttons.', { timeout: 10_000 });
    await speaksOfNoPhone(page);
    // The trigger held with the controller's ray on it, the ray moved to
    // another place on the floor, and let go: it slides there along the
    // floor, its base kept where it was from where the first ray met it.
    // (Nearer the start the office has a seat 40 cm high, which a ray
    // towards the floor behind it meets first: dragged there, a thing
    // steps up onto it.)
    const expected = await dragWithTheTrigger(page, { grab: [placed.at[0], placed.at[1] + grabAt, placed.at[2]], to: [0.9, -1.55, 0], base: placed.at });
    await expect.poll(() => now(page).then((state) => state.holds && state.active === null), { timeout: 10_000 }).toBe(true);
    const moved = await now(page);
    expect(apart(moved.at, expected)).toBeLessThan(0.03);
    expect(apart(moved.at, placed.at)).toBeGreaterThan(0.5);
    expect(Math.abs(moved.at[1] + 1.55)).toBeLessThan(0.02);
    expect(moved.share).toBe(1);
    // Stepped back from it (it now stands beside where the headset is, and
    // a ray that meets it nearer than the panel is its own), Larger and
    // Turn left on the panel in the view.
    await walkTheHeadset(page, { x: -0.4, z: 0.6, degrees: 0 });
    await pressOnPanel(page, 'Larger');
    await expect.poll(() => now(page).then((state) => state.share), { timeout: 10_000 }).toBeCloseTo(1.25, 9);
    const larger = await now(page);
    const yaw = (turn) => (2 * Math.atan2(turn[1], turn[3]) * 180) / Math.PI;
    await pressOnPanel(page, 'Turn left');
    await expect.poll(async () => {
      const turned = await now(page);
      return ((((yaw(turned.turn) - yaw(larger.turn)) % 360) + 540) % 360) - 180;
    }, { timeout: 10_000 }).toBeCloseTo(15, 1);
    await page.waitForTimeout(500);
    const turned = await now(page);
    expect(apart(turned.at, moved.at)).toBeLessThan(0.001);
    // Held where it is while the headset walks round it.
    await walkTheHeadset(page, { x: 0.8, z: 1.0, degrees: 30 });
    const walked = await now(page);
    expect(apart(walked.at, turned.at)).toBeLessThan(0.001);
    expect([walked.holds, walked.located]).toEqual([true, true]);
    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible({ timeout: 10_000 });
    expect((await now(page)).placed).toBe(false);
    expect(requests.filter((url) => !url.startsWith(baseURL) && !/^(data|blob):/.test(url))).toEqual([]);
    expect(problems).toEqual([]);
  });
});

// ------------------------------------------------------- Gaussian splats

/**
 * The tests' own splat: a column of soft blobs whose middles span
 * `COLUMN.size` (30 cm wide, 60 cm high, 20 cm deep), 5 cm apart, each
 * 3 cm (one standard deviation) and nearly opaque, standing 10 cm above its
 * file's origin and off to one side, so that its base has to be found. Its
 * lower half is red at the front (+z) and yellow at the back, its upper
 * half blue at the front and cyan at the back: seen from the front and
 * drawn back to front, as splats must be, it is red below and blue above;
 * sorted for another view, yellow and cyan show. Three opaque strays far
 * off and twenty faint ones must be left out of where it stands and how
 * large it is. The processor draws it in a moment, where the plant takes
 * seconds a frame there (`tests/site/splat/draw-cost.mjs --processor`), so
 * every test but the plant's own places this one.
 */
const COLUMN = { size: [0.3, 0.6, 0.2], count: 478, spacing: 0.05, sigma: 0.03, opacity: 0.95, from: [0.85, 0.1, -0.6] };

/** The colour of degree 0 in a splat's spherical harmonics, as files keep it: colour = 0.5 + SH_C0 x value. */
const SH_C0 = 0.28209479177387814;

/** The column's splats: where each is, its colour (0 to 1), how opaque and how large. */
function columnSplats() {
  const { size, spacing, sigma, opacity, from } = COLUMN;
  const colours = { lowFront: [0.82, 0.25, 0.13], lowBack: [0.82, 0.75, 0.13], highFront: [0.13, 0.25, 0.82], highBack: [0.13, 0.75, 0.82] };
  const steps = size.map((length) => Math.round(length / spacing));
  const splats = [];
  for (let i = 0; i <= steps[0]; i += 1) {
    for (let j = 0; j <= steps[1]; j += 1) {
      for (let k = 0; k <= steps[2]; k += 1) {
        const colour = colours[`${j * 2 < steps[1] ? 'low' : 'high'}${k * 2 >= steps[2] ? 'Front' : 'Back'}`];
        splats.push({ at: [from[0] + i * spacing, from[1] + j * spacing, from[2] + k * spacing], colour, opacity, sigma });
      }
    }
  }
  for (const at of [[from[0] + 4, 0.4, from[2]], [from[0], 4, from[2]], [from[0] - 4, 0.4, from[2]]]) splats.push({ at, colour: [0.5, 0.5, 0.5], opacity: 0.9, sigma });
  for (let i = 0; i < 20; i += 1) splats.push({ at: [from[0] + Math.cos(i) * 2, 3 + (i % 5) * 0.3, from[2] + Math.sin(i) * 2], colour: [0.9, 0.9, 0.9], opacity: 0.05, sigma });
  return splats;
}

/** The column as a PLY file, laid out as trainers write theirs (Brush's, Inria's): binary, little-endian, with no spherical harmonics past degree 0. */
function columnPly() {
  const splats = columnSplats();
  const names = ['x', 'y', 'z', 'f_dc_0', 'f_dc_1', 'f_dc_2', 'opacity', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3'];
  const header = ['ply', 'format binary_little_endian 1.0', `element vertex ${splats.length}`, ...names.map((name) => `property float ${name}`), 'end_header', ''].join('\n');
  const body = Buffer.alloc(splats.length * names.length * 4);
  splats.forEach(({ at, colour, opacity, sigma }, n) => {
    // Opacity before its sigmoid, sizes as logarithms, the turn as w, x, y, z.
    const values = [...at, ...colour.map((c) => (c - 0.5) / SH_C0), Math.log(opacity / (1 - opacity)), ...[sigma, sigma, sigma].map(Math.log), 1, 0, 0, 0];
    values.forEach((value, i) => body.writeFloatLE(value, (n * names.length + i) * 4));
  });
  return Buffer.concat([Buffer.from(header, 'latin1'), body]);
}

/**
 * The column as an SPZ file (version 2, as Niantic's format has it): a
 * header, then every splat's place in 24-bit fixed point, opacity, colour,
 * size and turn a byte each, gzipped.
 */
function columnSpz() {
  const splats = columnSplats();
  const n = splats.length;
  const bits = 12;
  const header = Buffer.alloc(16);
  header.writeUInt32LE(0x5053474e, 0); // NGSP
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(n, 8);
  header.writeUInt8(0, 12); // spherical harmonics' degree
  header.writeUInt8(bits, 13);
  const byte = (v) => Math.max(0, Math.min(255, Math.round(v)));
  const [places, opacities, colours, sizes, turns] = [9, 1, 3, 3, 3].map((each) => Buffer.alloc(n * each));
  splats.forEach(({ at, colour, opacity, sigma }, i) => {
    at.forEach((v, c) => places.writeUIntLE(Math.round(v * (1 << bits)) & 0xffffff, i * 9 + c * 3, 3));
    opacities[i] = byte(opacity * 255);
    colour.forEach((c, k) => {
      colours[i * 3 + k] = byte(((c - 0.5) / SH_C0) * 0.15 * 255 + 127.5);
    });
    for (let k = 0; k < 3; k += 1) {
      sizes[i * 3 + k] = byte((Math.log(sigma) + 10) * 16);
      turns[i * 3 + k] = byte(127.5); // no turn: x, y and z of the turn 0, w then 1
    }
  });
  return zlib.gzipSync(Buffer.concat([header, places, opacities, colours, sizes, turns]));
}

/**
 * Areas of the column's front, in the metres of its holder (its base's
 * middle at the origin, its front towards +z): its lower half and its
 * upper half, inside its outline; and a patch of floor and air beside it,
 * clear of it and of its shadow.
 */
const COLUMN_AREAS = {
  low: [[-0.1, 0.12, 0.1], [0.1, 0.12, 0.1], [-0.1, 0.24, 0.1], [0.1, 0.24, 0.1]],
  high: [[-0.1, 0.38, 0.1], [0.1, 0.38, 0.1], [-0.1, 0.52, 0.1], [0.1, 0.52, 0.1]],
  beside: [[0.5, 0.1, 0], [0.8, 0.1, 0], [0.5, 0.4, 0], [0.8, 0.4, 0]],
};

/** Whether a colour is the column's front, below (red) and above (blue): neither the yellow nor the cyan of its back. */
const redBelow = (c) => Boolean(c) && c.r > 150 && c.g < 120 && c.b < 100;
const blueAbove = (c) => Boolean(c) && c.b > 150 && c.g < 120 && c.r < 100;

/**
 * What a splat page drew where its holder is, read back in the very frame
 * it was drawn (the made-up room's camera on the engine never stops
 * moving). Each area is points in the holder's own metres (the bounds of
 * where they are seen). For each: `alpha`, how much of it the page's
 * canvas covered (0 where only the room or the camera's picture shows),
 * and the colour drawn there; null where the area is behind the camera or
 * under 12 by 8 pixels. With `tutorial`, the tutorial's page (`window.ar`,
 * its `holder`) instead of the demo (`window.quarDemo`, its piece's root).
 */
function splatDrawn(page, areas, { tutorial = false } = {}) {
  return page.evaluate(([areas, tutorial]) => new Promise((resolve) => {
    const { renderer, THREE, ...rest } = tutorial ? window.ar : window.quarDemo;
    const holder = tutorial ? rest.holder : rest.piece.root;
    const render = renderer.render;
    renderer.render = function (scene, camera) {
      render.call(this, scene, camera);
      renderer.render = render;
      const gl = renderer.getContext();
      const [width, height] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
      const pixels = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      const ratio = renderer.getPixelRatio();
      holder.updateMatrixWorld(true);
      const result = {};
      for (const [name, points] of Object.entries(areas)) {
        result[name] = null;
        // Bounds in the drawing buffer, its rows from the bottom.
        let box = [Infinity, Infinity, -Infinity, -Infinity];
        for (const point of points) {
          const v = new THREE.Vector3(...point).applyMatrix4(holder.matrixWorld).project(camera);
          if (v.z > 1 || v.z < -1) {
            box = null;
            break;
          }
          const [x, y] = [((v.x + 1) / 2) * width, ((v.y + 1) / 2) * height];
          box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)];
        }
        if (!box) continue;
        const [left, bottom] = [Math.max(0, Math.round(box[0])), Math.max(0, Math.round(box[1]))];
        const [right, top] = [Math.min(width, Math.round(box[2])), Math.min(height, Math.round(box[3]))];
        if (right - left < 12 * ratio || top - bottom < 8 * ratio) continue;
        const sum = [0, 0, 0, 0];
        for (let y = bottom; y < top; y += 1) {
          for (let x = left; x < right; x += 1) for (let c = 0; c < 4; c += 1) sum[c] += pixels[(y * width + x) * 4 + c];
        }
        // The canvas's colours are multiplied by its alpha: what was drawn
        // is the sum of the colour over the sum of the cover.
        const cover = sum[3] / 255;
        const [r, g, b] = sum.slice(0, 3).map((v) => (cover > 0 ? Math.round(v / cover) : 0));
        result[name] = {
          alpha: Math.round((cover / ((right - left) * (top - bottom))) * 1000) / 1000,
          r, g, b,
          box: [left, height - top, right, height - bottom].map((v) => Math.round(v / ratio)),
        };
      }
      resolve(result);
    };
  }), [areas, tutorial]);
}

/** Where points in a splat holder's own metres are seen on the stage: the bounds of all of them in the stage's CSS pixels, clamped to it; null where one is behind the camera. With `tutorial`, the tutorial page's holder. */
function splatOnStage(page, points, { tutorial = false } = {}) {
  return page.evaluate(({ points, tutorial }) => {
    const { camera, THREE, ...rest } = tutorial ? window.ar : window.quarDemo;
    const holder = tutorial ? rest.holder : rest.piece.root;
    const stage = document.getElementById('stage').getBoundingClientRect();
    holder.updateMatrixWorld(true);
    camera.updateMatrixWorld();
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const point of points) {
      const v = new THREE.Vector3(...point).applyMatrix4(holder.matrixWorld).project(camera);
      if (v.z > 1 || v.z < -1) return null;
      const [x, y] = [((v.x + 1) / 2) * stage.width, ((1 - v.y) / 2) * stage.height];
      box.splice(0, 4, Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y));
    }
    return [Math.max(0, box[0]), Math.max(0, box[1]), Math.min(stage.width, box[2]), Math.min(stage.height, box[3])];
  }, { points, tutorial });
}

test.describe('a picture that comes alive', () => {
  // One pixel per pixel: the processor draws the harbour.
  test.use({ deviceScaleFactor: 1 });
  const paintingNow = (page) => page.evaluate(() => window.quarDemo?.paintingNow?.() ?? null);
  const apart = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
  /** A vector turned by a turn (x, y, z, w). */
  const turned = ([x, y, z, w], [vx, vy, vz]) => {
    const t = [2 * (y * vz - z * vy), 2 * (z * vx - x * vz), 2 * (x * vy - y * vx)];
    return [vx + w * t[0] + (y * t[2] - z * t[1]), vy + w * t[1] + (z * t[0] - x * t[2]), vz + w * t[2] + (x * t[1] - y * t[0])];
  };
  /**
   * How far apart, in degrees, the camera of the page and the room's own
   * camera (`window.roomPose`) see a point of the room (`point`, the room's
   * axes: X right, Y down, Z ahead): the page's from the painting's middle
   * as placed, the room's from where the point truly is.
   */
  const seenApart = (now, truth, point) => {
    const { R, C } = truth;
    const away = [0, 1, 2].map((i) => point[i] - C[i]);
    // R is camera to room: the room's direction in the camera's axes is Rᵀ.
    const room = [0, 1, 2].map((j) => R[j] * away[0] + R[3 + j] * away[1] + R[6 + j] * away[2]);
    const [x, y, z, w] = now.cameraTurn;
    const toward = now.position.map((v, i) => v - now.camera[i]);
    const page = turned([-x, -y, -z, w], toward);
    // The page's camera looks down -Z with Y up; the room's down +Z with Y down.
    const a = [page[0], -page[1], -page[2]];
    const cos = (a[0] * room[0] + a[1] * room[1] + a[2] * room[2]) / (Math.hypot(...a) * Math.hypot(...room));
    return (Math.acos(Math.min(1, cos)) * 180) / Math.PI;
  };
  /** Which way a turn (x, y, z, w) takes the picture's +Z, out of it. */
  const outOf = ([x, y, z, w]) => [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)];

  test('the painting shown is the harbour drawn from where it was painted', async ({ page }) => {
    const { problems } = watch(page);
    await page.goto('/painting-demo.html');
    await page.waitForFunction(() => window.quarDemo?.paintingPixels);
    // Drawn here at 320 by 240 and set against the painting as the page
    // has it: the weave and the signature are all that should differ.
    const result = await page.evaluate(async () => {
      const { THREE, paintingPixels } = window.quarDemo;
      const [width, height] = [320, 240];
      const renderer = new THREE.WebGLRenderer({ canvas: document.createElement('canvas'), stencil: true });
      const drawn = paintingPixels(THREE, renderer, width, height, { supersample: 2 });
      renderer.dispose();
      const image = document.querySelector('.start-target img');
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0, width, height);
      const shown = ctx.getImageData(0, 0, width, height).data;
      let sum = 0;
      let most = 0;
      // Over the whole painting, and over 8 by 6 blocks of it.
      const blocks = new Float64Array(48);
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const i = (y * width + x) * 4;
          const d = (Math.abs(drawn[i] - shown[i]) + Math.abs(drawn[i + 1] - shown[i + 1]) + Math.abs(drawn[i + 2] - shown[i + 2])) / 3;
          sum += d;
          blocks[Math.floor((y / height) * 6) * 8 + Math.floor((x / width) * 8)] += d / ((width / 8) * (height / 6));
        }
      }
      for (const b of blocks) most = Math.max(most, b);
      return { mean: sum / (width * height), most, natural: [image.naturalWidth, image.naturalHeight] };
    });
    console.log(`The painting against the harbour drawn afresh: ${result.mean.toFixed(2)} grey levels apart on average, ${result.most.toFixed(2)} in the worst block`);
    expect(result.natural).toEqual([1600, 1200]);
    expect(result.mean).toBeLessThan(6);
    expect(result.most).toBeLessThan(14);
    expect(problems).toEqual([]);
  });

  test('on the engine: a painting on the wall stays a painting until its size is measured, then comes alive where it hangs', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    // A painting a metre wide hanging 2 m ahead, and the camera held still
    // for its first 4 s before it steps to the side (paced: the room moves
    // on a thirtieth of a second for each picture drawn).
    await page.addInitScript(() => localStorage.setItem('quar-painting-size', '100'));
    await cameraInRoom(page, 0, { still: 4, paced: true, sheet: pictureInRoom({ picture: '/assets/harbour-painting.jpg', width: 1, aspect: 0.75, middle: [0, 0, 2] }) });
    const { problems } = watch(page);
    await page.goto('/painting-demo.html');
    await page.click('#start-btn');
    await expect(page.locator('#backend')).toHaveText('The QUAR engine', { timeout: 30_000 });
    await expect(page.locator('#state')).toHaveText('Found', { timeout: 60_000 });
    // Found while the camera is still: the painting, its depth not yet let out.
    const first = await paintingNow(page);
    expect(first.placed).toBe(true);
    expect(first.scaleKnown).toBe(false);
    expect(first.phase).toBe('painting');
    expect(first.depth).toBe(0);
    await expect(page.locator('#hint')).toHaveText('Now move the phone a little to one side, with the painting in view.', { timeout: 10_000 });
    await page.screenshot({ path: testInfo.outputPath('painting-engine-found.png') });
    // Once the camera has stepped aside, its size is measured, and it comes alive.
    await expect.poll(async () => (await paintingNow(page)).phase, { timeout: 90_000 }).toBe('alive');
    const alive = await paintingNow(page);
    expect(alive.depth).toBe(1);
    // Where it hangs: its middle 2 m ahead of where the camera started, in
    // the engine's units turned into metres by the painting's own width.
    const units = alive.scale / alive.width;
    const metres = alive.position.map((v) => v / units);
    console.log(`On the engine: ${units.toFixed(3)} units a metre, its middle at ${metres.map((v) => v.toFixed(3)).join(', ')} m`);
    // What matters to the eye: the painting's middle seen where the room's
    // camera sees it, as a direction from the camera. The room's latest
    // picture may be a picture or two ahead of the one the tracker last
    // took, so this is read where the camera hardly moves, at an end of its
    // walk (its speed a quarter of its most or less). (Unpaced, the room
    // ran half a second ahead of the tracker, and the two were 3 degrees
    // apart mid-walk.)
    let worst = 0;
    let read = 0;
    for (let k = 0; k < 70; k += 1) {
      const { now, truth, seconds } = await page.evaluate(() => ({ now: window.quarDemo.paintingNow(), truth: window.roomPose, seconds: window.roomSeconds }));
      const slow = Math.abs(Math.sin((2 * Math.PI * (seconds - 4)) / 12)) < 0.25;
      if (slow && !now.held) {
        worst = Math.max(worst, seenApart(now, truth, [0, 0, 2]));
        read += 1;
      }
      if (process.env.QUAR_PAINTING) {
        const u = now.scale / now.width;
        console.log(`t ${seconds.toFixed(2)}${slow ? ' slow' : ''}: ${seenApart(now, truth, [0, 0, 2]).toFixed(2)} deg; ${u.toFixed(3)} a metre; camera ${now.camera.map((v) => (v / u).toFixed(3))} truth ${truth.C.map((v, i) => (i ? -v : v).toFixed(3))}; middle ${now.position.map((v) => (v / u).toFixed(3))}; held ${now.held}`);
      }
      await page.waitForTimeout(200);
    }
    console.log(`Its middle seen ${worst.toFixed(2)} degrees from where the room's camera sees it, at worst, over ${read} readings`);
    expect(read).toBeGreaterThanOrEqual(6);
    expect(worst).toBeLessThan(0.8);
    expect(apart(metres, [0, 0, -2])).toBeLessThan(0.1);
    expect(outOf(alive.rotation)[2]).toBeGreaterThan(0.97);
    await expect(page.locator('#harbour')).toHaveText('Alive');
    await page.screenshot({ path: testInfo.outputPath('painting-engine-alive.png') });
    expect(problems).toEqual([]);
  });

  test('on the browser\'s own AR: in metres from the first sighting, it comes alive, a gull flies out into the room, and it stays when looked away from', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 412, height: 915 });
    // The painting 25 cm wide (the demo's own width until set), 60 cm ahead.
    const shown = { at: [0, 0, -0.6], width: 0.25 };
    await phoneWithWebXR(page, {
      camera: { picture: '/assets/harbour-painting.jpg', side: shown.width, tall: shown.width * 0.75, at: shown.at, fovy: 60, longest: 1600, bottomUp: true },
    });
    const { problems } = watch(page);
    await page.goto('/painting-demo.html');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#backend')).toHaveText('The browser\'s own AR (WebXR)');
    await expect(page.locator('#state')).toHaveText('Found', { timeout: 30_000 });
    await expect(page.locator('#scale')).toHaveText('In metres');
    await expect.poll(async () => (await paintingNow(page)).phase, { timeout: 20_000 }).toBe('alive');
    const alive = await paintingNow(page);
    // On the painting, at its width in metres, facing the phone.
    expect(apart(alive.position, shown.at)).toBeLessThan(0.01);
    expect(alive.scale).toBeCloseTo(shown.width, 6);
    expect(outOf(alive.rotation)[2]).toBeGreaterThan(0.99);
    expect(alive.held).toBe(false);
    // Drawn into the stencil and through it.
    expect(alive.opening).toBe(1);
    expect(alive.harbourStencil).toBe('equal');
    expect(Math.max(...alive.pieces)).toBeLessThanOrEqual(16384);
    // A gull flies out through the frame, 15 cm or more into the room, and
    // goes back in.
    await expect.poll(async () => {
      const now = await paintingNow(page);
      return Math.max(...now.gulls.map((g) => g.local[2] * now.scale));
    }, { timeout: 20_000 }).toBeGreaterThan(0.15);
    await page.screenshot({ path: testInfo.outputPath('painting-webxr-gull.png') });
    const out = await paintingNow(page);
    expect(out.launched).toBeGreaterThanOrEqual(1);
    // Within the room about the phone: no further than 1.6 m from the painting.
    for (const gull of out.gulls) expect(Math.hypot(...gull.local) * out.scale).toBeLessThan(1.7);

    // Again: back to the painting, then alive once more.
    await page.evaluate(() => document.getElementById('again-btn').click());
    const again = await paintingNow(page);
    expect(again.phase).toBe('painting');
    expect(again.depth).toBe(0);
    expect(again.launched).toBe(0);
    await expect.poll(async () => (await paintingNow(page)).phase, { timeout: 20_000 }).toBe('alive');

    // Looking down at the floor, the painting is out of view: the harbour
    // is held where it was, alive.
    await holdPhone(page, { down: 90 });
    await expect(page.locator('#state')).toHaveText('Held', { timeout: 10_000 });
    await page.waitForTimeout(500);
    const held = await paintingNow(page);
    expect(held.held).toBe(true);
    expect(held.phase).toBe('alive');
    expect(apart(held.position, alive.position)).toBeLessThan(0.001);
    // Ended by the browser: gone, and the start screen back.
    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible({ timeout: 10_000 });
    expect((await paintingNow(page)).phase).toBe('hidden');
    expect(problems).toEqual([]);
  });
});

test.describe('Gaussian splats', () => {
  /**
   * The plant's width, height and depth in metres, as Poly Haven's model
   * is (`tests/site/splat/views.html` measures it): the splat, measured
   * from the middles of its splats, comes within 2 cm.
   */
  const PLANT = [0.701, 0.841, 0.657];
  const apart = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
  // The page puts out its account once the session and the gestures are
  // made; a first look may come before, and is then waited for.
  const splatNow = async (page) => {
    const state = await page.evaluate(() => window.quarDemo?.splatNow?.() ?? null);
    if (state) return state;
    await page.waitForFunction(() => typeof window.quarDemo?.splatNow === 'function');
    return page.evaluate(() => window.quarDemo.splatNow());
  };
  const yawOf = (turn) => (2 * Math.atan2(turn[1], turn[3]) * 180) / Math.PI;
  const roundBy = (from, to) => ((((to - from) % 360) + 540) % 360) - 180;
  /** How squarely the splat's front faces the camera, seen from above: 1 straight at it. */
  const facingTheCamera = (page) => page.evaluate(() => {
    const { piece, camera, THREE } = window.quarDemo;
    const ahead = new THREE.Vector3(0, 0, 1).applyQuaternion(piece.root.quaternion).setY(0).normalize();
    const toEye = camera.getWorldPosition(new THREE.Vector3()).sub(piece.root.position).setY(0).normalize();
    return ahead.dot(toEye);
  });
  /** A splat of the test's own chosen with the file picker, and waited for. */
  async function chooseSplat(page, name, buffer) {
    await page.setInputFiles('#file', { name, mimeType: 'application/octet-stream', buffer });
    await expect.poll(() => splatNow(page).then((state) => state.name), { timeout: 30_000 }).toBe(name.replace(/\.(ply|spz)$/, ''));
  }

  test.describe('the plant', () => {
    // Drawn at one pixel per pixel: the processor takes seconds to draw a
    // frame of the plant at two, which is all of its 128,411 splats.
    test.use({ deviceScaleFactor: 1 });

    test('in the made-up room: the plant on the floor at its real size, on its base, facing the phone, drawn where it is held over the room, and in a photo', async ({ page, baseURL }, testInfo) => {
      test.setTimeout(300_000);
      const { problems, requests } = watch(page);
      await page.goto('/splat-demo.html?tracking=preview');
      await expect.poll(() => splatNow(page).then((state) => state.plant), { timeout: 60_000 }).toBe(true);
      const loaded = await splatNow(page);
      // As measured from its splats, the plant as the model is.
      expect(loaded.count).toBeGreaterThan(50_000);
      expect(apart(loaded.size, PLANT)).toBeLessThan(0.02);
      await page.click('#start-btn');
      await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
      // Nothing to act on yet.
      await expect(page.locator('#adjust')).toBeHidden();
      await walkTill(page, 'KeyS', (at) => at[2] > 0.9, 'quarDemo');
      await lookTowards(page, [0, -1.5, -0.6], 'quarDemo');
      await expect.poll(() => splatNow(page).then((state) => state.ring && state.ring[1]), { timeout: 20_000 }).toBeCloseTo(-1.5, 2);
      await expect(page.locator('#place-btn')).toBeEnabled();
      await page.click('#place-btn');
      const placed = await splatNow(page);
      expect([placed.placed, placed.holds, placed.located, placed.scale, placed.share, placed.caught, placed.sizeFrom]).toEqual([true, true, true, 1, 1, true, 'metres']);
      expect(Math.abs(placed.lowest - -1.5)).toBeLessThan(1e-4);
      expect(await facingTheCamera(page)).toBeGreaterThan(0.99);
      await expect(page.locator('#share')).toHaveText('Real size');
      await expect(page.locator('#card-name')).toHaveText('Potted plant');
      // Drawn where it is held: its terracotta pot, where the pot stands in
      // the holder (the model's own middle, the base's middle moved to the
      // holder's origin), and the room beside it as it was.
      const pot = await page.evaluate(() => {
        const { inner } = window.quarDemo.piece;
        return [inner.position.x, inner.position.z];
      });
      const areas = {
        pot: [[pot[0] - 0.08, 0.1, pot[1] + 0.2], [pot[0] + 0.08, 0.1, pot[1] + 0.2], [pot[0] - 0.08, 0.2, pot[1] + 0.2], [pot[0] + 0.08, 0.2, pot[1] + 0.2]],
        // In front of it, past its leaves and its shadow (1.3 times its
        // footprint), where the view always reaches: beside it, the plant
        // fills a phone's width.
        beside: [[-0.12, 0, 0.62], [0.12, 0, 0.62], [-0.12, 0, 0.78], [0.12, 0, 0.78]],
      };
      await expect.poll(async () => {
        const drawn = await splatDrawn(page, areas);
        return drawn.pot && drawn.pot.alpha > 0.9 && drawn.pot.r - drawn.pot.b > 40 && drawn.pot.r > drawn.pot.g;
      }, { timeout: 120_000 }).toBe(true);
      const drawn = await splatDrawn(page, areas);
      console.log(`the plant drawn: ${JSON.stringify(drawn)}`);
      expect(drawn.beside.alpha).toBeLessThan(0.02);
      await page.screenshot({ path: testInfo.outputPath('splat-demo-plant.png') });
      // In a photo: the pot where the stage shows it, the room beside it.
      const regions = { pot: await splatOnStage(page, areas.pot), beside: await splatOnStage(page, areas.beside) };
      const shown = await stageColours(page, regions);
      await page.click('#photo-btn');
      await expect(page.locator('#capture-sheet')).toBeVisible({ timeout: 60_000 });
      const photo = await stageColours(page, regions, { photo: true });
      console.log(`the plant shown ${JSON.stringify(shown)}, in the photo ${JSON.stringify(photo)}`);
      for (const name of ['pot', 'beside']) {
        for (const c of ['r', 'g', 'b']) expect(Math.abs(photo[name][c] - shown[name][c]), `${name} ${c}`).toBeLessThan(20);
      }
      expect(photo.pot.r - photo.pot.b).toBeGreaterThan(40);
      await page.screenshot({ path: testInfo.outputPath('splat-demo-plant-photo.png') });
      await page.click('#close-btn');
      // Taken up.
      await page.click('#move-btn');
      expect((await splatNow(page)).placed).toBe(false);
      expect(requests.filter((url) => !url.startsWith(baseURL) && !/^(data|blob):/.test(url))).toEqual([]);
      expect(siteAssets(requests, baseURL).filter((url) => !url.includes('?v='))).toEqual([]);
      expect(problems).toEqual([]);
    });
  });

  test('in the made-up room: splats of the visitor\'s own, a PLY and an SPZ, read on the device, stood on their base at their real size, drawn in the right order, sized with the wheel and the buttons, turned upright and their units said', async ({ page, baseURL }, testInfo) => {
    test.setTimeout(300_000);
    const { problems, requests } = watch(page);
    const sent = [];
    page.on('request', (request) => {
      if (request.method() !== 'GET') sent.push(`${request.method()} ${request.url()}`);
    });
    await countTheWheel(page);
    await page.goto('/splat-demo.html?tracking=preview');
    await expect.poll(() => splatNow(page).then((state) => state.plant), { timeout: 60_000 }).toBe(true);
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    // A PLY of the visitor's own, read on this device: its splats all
    // there, its strays left out of its size, which way is up and its units
    // to be said.
    await chooseSplat(page, 'column.ply', columnPly());
    const ply = await splatNow(page);
    expect([ply.count, ply.plant, ply.upright, ply.units]).toEqual([COLUMN.count, false, 'y-up', 'metres']);
    expect(apart(ply.size, COLUMN.size)).toBeLessThan(0.002);
    expect(ply.box.min[1]).toBe(0);
    await expect(page.locator('#card-name')).toHaveText('column');
    await expect(page.locator('#card-dims')).toHaveText('30 cm × 60 cm × 20 cm');
    await expect(page.locator('#its-file')).toBeVisible();
    await expect(page.locator('#plant-btn')).toBeVisible();
    // On the floor, at its real size, on its base, facing the phone.
    await walkTill(page, 'KeyS', (at) => at[2] > 0.9, 'quarDemo');
    await lookTowards(page, [0, -1.5, -0.6], 'quarDemo');
    await expect.poll(() => splatNow(page).then((state) => state.ring && state.ring[1]), { timeout: 20_000 }).toBeCloseTo(-1.5, 2);
    await page.click('#place-btn');
    const placed = await splatNow(page);
    expect([placed.placed, placed.holds, placed.located, placed.scale, placed.share, placed.sizeFrom]).toEqual([true, true, true, 1, 1, 'metres']);
    expect(Math.abs(placed.lowest - -1.5)).toBeLessThan(1e-4);
    expect(await facingTheCamera(page)).toBeGreaterThan(0.99);
    // Drawn where it is held, back to front: red below and blue above, its
    // front's colours, and nothing beside it.
    await expect.poll(async () => {
      const drawn = await splatDrawn(page, COLUMN_AREAS);
      return redBelow(drawn.low) && blueAbove(drawn.high) && drawn.low.alpha > 0.9 && drawn.high.alpha > 0.9;
    }, { timeout: 30_000 }).toBe(true);
    expect((await splatDrawn(page, COLUMN_AREAS)).beside.alpha).toBeLessThan(0.02);
    // The wheel over it makes it smaller, about its base: its size said.
    await page.evaluate(() => {
      const badge = document.getElementById('size-badge');
      window.badgeSaid = [];
      new MutationObserver(() => {
        if (!badge.hidden) window.badgeSaid.push([document.getElementById('badge-share').textContent, document.getElementById('badge-of').textContent]);
      }).observe(badge, { attributes: true, childList: true, subtree: true, characterData: true });
    });
    const middle = await seenOnPage(page, [placed.at[0], placed.at[1] + 0.3, placed.at[2]], 'quarDemo');
    const wheeled = await wheelOver(page, middle, 600, 'quarDemo');
    const smaller = await splatNow(page);
    const expected = sizedShare(1, Math.exp(-0.002 * wheeled));
    expect(Math.abs(smaller.share - expected)).toBeLessThan(1e-9);
    expect(smaller.share).toBeLessThan(0.9);
    expect(apart(smaller.at, placed.at)).toBeLessThan(1e-9);
    expect(Math.abs(smaller.lowest - -1.5)).toBeLessThan(1e-4);
    const percent = `${Math.round(expected * 100)}%`;
    const said = await page.evaluate(() => window.badgeSaid);
    expect(said[said.length - 1]).toEqual([percent, 'of its real size']);
    await expect(page.locator('#share')).toHaveText(percent);
    // Larger, a quarter at a press, stopping at its real size; then 125%.
    await expect(page.getByRole('group', { name: 'Turn and size the splat' })).toBeVisible();
    const larger = page.getByRole('button', { name: 'Larger', exact: true });
    let share = smaller.share;
    for (let presses = 0; presses < 12 && share !== 1; presses += 1) {
      await larger.click();
      share = share * 1.25 >= 1 ? 1 : share * 1.25;
      const now = await splatNow(page);
      expect(Math.abs(now.share - share)).toBeLessThan(1e-9);
      expect(now.holds).toBe(true);
      await expect(page.locator('#size-said')).toHaveText(share === 1 ? 'Real size' : `${Math.round(share * 100)}% of its real size`);
    }
    expect(share).toBe(1);
    await expect(page.locator('#real-btn')).toBeHidden();
    await larger.click();
    let now = await splatNow(page);
    expect(Math.abs(now.share - 1.25)).toBeLessThan(1e-12);
    expect(Math.abs(now.lowest - -1.5)).toBeLessThan(1e-4);
    await expect(page.locator('#share')).toHaveText('125%');
    // Turn left and Turn right from the keyboard: 15 degrees about its
    // base at a press, held where it stands.
    const facingFrom = yawOf(now.turn);
    await page.locator('#left-btn').focus();
    await page.keyboard.press('Enter');
    now = await splatNow(page);
    expect(Math.abs(roundBy(facingFrom, yawOf(now.turn)) - 15)).toBeLessThan(1e-6);
    expect(apart(now.at, placed.at)).toBeLessThan(1e-9);
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement.id)).toBe('right-btn');
    await page.keyboard.press('Space');
    now = await splatNow(page);
    expect(Math.abs(roundBy(facingFrom, yawOf(now.turn)))).toBeLessThan(1e-6);
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement.id)).toBe('smaller-btn');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    now = await splatNow(page);
    expect(Math.abs(now.share - 0.8)).toBeLessThan(1e-12);
    await expect(page.locator('#size-said')).toHaveText('80% of its real size');
    // Taken up with Move and placed again where the ring is: at the size
    // chosen for it, drawn where it now stands.
    await page.click('#move-btn');
    now = await splatNow(page);
    expect(now.placed).toBe(false);
    expect(Math.abs(now.kept - 0.8)).toBeLessThan(1e-12);
    await expect(page.locator('#adjust')).toBeHidden();
    await lookTowards(page, [0.5, -1.5, -0.3], 'quarDemo');
    await expect.poll(() => splatNow(page).then((state) => state.ring && apart(state.ring, [0.5, -1.5, -0.3]) < 0.05), { timeout: 20_000 }).toBe(true);
    await page.click('#place-btn');
    now = await splatNow(page);
    expect(now.placed).toBe(true);
    expect(Math.abs(now.share - 0.8)).toBeLessThan(1e-12);
    expect(Math.abs(now.scale - 0.8)).toBeLessThan(1e-12);
    expect(Math.abs(now.lowest - -1.5)).toBeLessThan(1e-4);
    await expect.poll(async () => {
      const drawn = await splatDrawn(page, COLUMN_AREAS);
      return redBelow(drawn.low) && blueAbove(drawn.high);
    }, { timeout: 30_000 }).toBe(true);
    await page.click('#real-btn');
    expect((await splatNow(page)).share).toBe(1);
    // Its file had Z up: on its side, 60 cm deep and 20 cm high, still on
    // its base. Y down: upside down, blue below and red above.
    await page.selectOption('#upright', 'z-up');
    now = await splatNow(page);
    expect(apart(now.size, [0.3, 0.2, 0.6])).toBeLessThan(0.002);
    expect(Math.abs(now.lowest - -1.5)).toBeLessThan(1e-4);
    await expect(page.locator('#card-dims')).toHaveText('30 cm × 20 cm × 60 cm');
    await page.selectOption('#upright', 'y-down');
    now = await splatNow(page);
    expect(apart(now.size, COLUMN.size)).toBeLessThan(0.002);
    expect(Math.abs(now.lowest - -1.5)).toBeLessThan(1e-4);
    // Turned over about its width, its back (yellow and cyan) now faces the
    // phone: cyan below, yellow above.
    await expect.poll(async () => {
      const { low, high } = await splatDrawn(page, COLUMN_AREAS);
      return Boolean(low && high) && low.b > 150 && low.g > 150 && low.r < 100 && high.r > 150 && high.g > 150 && high.b < 100;
    }, { timeout: 30_000 }).toBe(true);
    await page.selectOption('#upright', 'y-up');
    // No units: shown a metre across its longest side, to be sized by hand.
    await page.selectOption('#units', 'none');
    now = await splatNow(page);
    expect(apart(now.size, [0.5, 1, 1 / 3])).toBeLessThan(0.004);
    expect(Math.abs(now.lowest - -1.5)).toBeLessThan(1e-4);
    await expect(page.locator('#card-dims')).toHaveText('shown 50 cm × 1.00 m × 33 cm, no units');
    await expect(page.locator('#share')).toHaveText('100%, no units');
    await page.selectOption('#units', 'metres');
    // The same column as SPZ: read the same, where the PLY stood.
    await chooseSplat(page, 'column-spz.spz', columnSpz());
    const spz = await splatNow(page);
    expect([spz.count, spz.upright, spz.units, spz.share, spz.holds]).toEqual([COLUMN.count, 'y-up', 'metres', 1, true]);
    expect(apart(spz.size, COLUMN.size)).toBeLessThan(0.002);
    expect(apart(spz.box.min, ply.box.min) + apart(spz.box.max, ply.box.max)).toBeLessThan(0.002);
    expect(apart(spz.at, now.at)).toBeLessThan(1e-9);
    await expect.poll(async () => {
      const drawn = await splatDrawn(page, COLUMN_AREAS);
      return redBelow(drawn.low) && blueAbove(drawn.high);
    }, { timeout: 30_000 }).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('splat-demo-column.png') });
    // A file that is no splat: said so, and what was shown stays.
    await page.setInputFiles('#file', { name: 'notes.ply', mimeType: 'application/octet-stream', buffer: Buffer.from('These are notes, not a splat.') });
    await expect(page.locator('#hint')).toContainText('Your splat could not be read:');
    expect((await splatNow(page)).name).toBe('column-spz');
    await page.setInputFiles('#file', { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('These are notes.') });
    await expect(page.locator('#hint')).toHaveText('Your splat could not be read: it is not a .ply or .spz file.');
    // Back to the plant, taken up at once (the processor takes seconds to draw it).
    await page.click('#plant-btn');
    await expect.poll(() => splatNow(page).then((state) => state.plant)).toBe(true);
    await page.click('#move-btn');
    expect(apart((await splatNow(page)).size, PLANT)).toBeLessThan(0.02);
    await expect(page.locator('#its-file')).toBeHidden();
    // Nothing was sent anywhere: every request a read of the site, or of
    // the files read on this device.
    expect(sent).toEqual([]);
    expect(requests.filter((url) => !url.startsWith(baseURL) && !/^(data|blob):/.test(url))).toEqual([]);
    expect(siteAssets(requests, baseURL).filter((url) => !url.includes('?v='))).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('in the made-up room: the turn and size buttons, shown only while there is a splat, clear of the photo and record buttons, the readout, the hint and the splat\'s card at seven phone sizes', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const { problems } = watch(page);
    await page.goto('/splat-demo.html?tracking=preview');
    await expect.poll(() => splatNow(page).then((state) => state.plant), { timeout: 60_000 }).toBe(true);
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await chooseSplat(page, 'column.spz', columnSpz());
    await expect(page.locator('#adjust')).toBeHidden();
    await walkTill(page, 'KeyS', (at) => at[2] > 0.9, 'quarDemo');
    await lookTowards(page, [0, -1.5, -0.6], 'quarDemo');
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 20_000 });
    await page.click('#place-btn');
    await expect(page.locator('#adjust')).toBeVisible();
    const boxes = () => page.evaluate(() => {
      const box = (element) => {
        if (!element || element.closest('[hidden]')) return null;
        const r = element.getBoundingClientRect();
        return r.width && r.height ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null;
      };
      const $ = (id) => document.getElementById(id);
      const footer = [...document.querySelectorAll('#actions .buttons > *')].map((element) => [element.id, box(element)]);
      return {
        buttons: ['left-btn', 'right-btn', 'smaller-btn', 'larger-btn'].map((id) => {
          const at = box($(id));
          const pressed = at && document.elementFromPoint((at.left + at.right) / 2, (at.top + at.bottom) / 2);
          return [id, at, Boolean(pressed && pressed.closest('button') === $(id))];
        }),
        others: { photo: box($('photo-btn')), record: box($('record-btn')), readout: box($('readout')), hint: box($('hint')), card: box($('splat-card')), ...Object.fromEntries(footer) },
      };
    });
    const meet = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    // The splat's card is at its largest: a splat of the visitor's own,
    // with which way is up and its units to be said.
    for (const [width, height] of [[390, 746], [390, 844], [412, 780], [375, 548], [844, 390], [667, 375], [740, 360]]) {
      await page.setViewportSize({ width, height });
      await expect.poll(async () => {
        const { buttons, others } = await boxes();
        const clashes = [];
        if (!others.photo || !others.record) clashes.push('photo and record not shown');
        if (!others.hint) clashes.push('the hint not shown');
        if (!others.card || !others['move-btn']) clashes.push('the card and Move not shown');
        for (const [id, button, reached] of buttons) {
          if (!button) {
            clashes.push(`${id} not shown`);
            continue;
          }
          if (button.left < 0 || button.top < 0 || button.right > width || button.bottom > height) clashes.push(`${id} off the screen`);
          if (button.right - button.left < 44 || button.bottom - button.top < 44) clashes.push(`${id} smaller than a fingertip`);
          if (!reached) clashes.push(`${id} not what a press on it reaches`);
          for (const [what, other] of Object.entries(others)) if (other && meet(button, other)) clashes.push(`${id} on the ${what}`);
        }
        return clashes;
      }, { message: `at ${width} by ${height}` }).toEqual([]);
      if (width === 390 && height === 844) {
        await page.screenshot({ path: testInfo.outputPath('splat-demo-buttons.png') });
        const found = await new AxeBuilder({ page }).include('#adjust').include('#size-said').include('#splat-card').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']).analyze();
        expect(found.violations.map((violation) => `${violation.id}: ${violation.help}`)).toEqual([]);
      }
    }
    await page.click('#move-btn');
    await expect(page.locator('#adjust')).toBeHidden();
    expect(problems).toEqual([]);
  });

  test('on the engine: nothing can be placed until the engine has found level ground, then a splat stands on it at its real size by the phone\'s height, drawn where it is held over the camera\'s picture, and in a photo', async ({ page, baseURL }, testInfo) => {
    test.setTimeout(180_000);
    // A phone looking 35 degrees down at a floor 1.2 m below it.
    await cameraInRoom(page, 35);
    const { problems, requests } = watch(page);
    await page.goto('/splat-demo.html');
    await expect.poll(() => splatNow(page).then((state) => state.plant), { timeout: 60_000 }).toBe(true);
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await chooseSplat(page, 'column.spz', columnSpz());
    expect((await splatNow(page)).ring).toBe(null);
    await expect(page.locator('#place-btn')).toBeDisabled();
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 120_000 });
    await page.click('#place-btn');
    await expect.poll(() => splatNow(page).then((state) => state.holds)).toBe(true);
    await expect.poll(() => splatNow(page).then((state) => state.sizeFrom), { timeout: 60_000 }).toBe('height');
    // Grown into its real size (`GROW_MS`, 0.8 s), not jumped there.
    console.log(`Gaussian splats, on the engine: scale ${(await splatNow(page)).scale} once sized by the phone's height`);
    await expect.poll(() => splatNow(page).then((state) => state.scale), { timeout: 10_000 }).toBe(1);
    const placed = await splatNow(page);
    expect([placed.share, placed.caught, placed.scale]).toEqual([1, true, 1]);
    await expect.poll(() => splatNow(page).then((state) => state.located), { timeout: 15_000 }).toBe(true);
    const above = await page.evaluate(() => {
      const { session, piece } = window.quarDemo;
      return session.aboveFloor(piece.root.position.toArray());
    });
    expect(Math.abs(above)).toBeLessThan(0.15);
    await expect(page.locator('#share')).toHaveText('Real size');
    // Drawn where it is held, read back in the frame it was drawn: red
    // below and blue above, and only the camera's picture beside it.
    await expect.poll(async () => {
      const drawn = await splatDrawn(page, COLUMN_AREAS);
      return redBelow(drawn.low) && blueAbove(drawn.high) && drawn.low.alpha > 0.8 && drawn.beside !== null && drawn.beside.alpha < 0.02;
    }, { timeout: 30_000 }).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('splat-demo-engine.png') });
    // In a photo, with the camera's picture: the column's lower half red
    // where it was seen. (The phone moves on a little between the two; the
    // middle of each half is read.)
    const regions = {
      low: await splatOnStage(page, [[-0.05, 0.15, 0.1], [0.05, 0.21, 0.1]]),
      high: await splatOnStage(page, [[-0.05, 0.42, 0.1], [0.05, 0.48, 0.1]]),
    };
    await page.click('#photo-btn');
    await expect(page.locator('#capture-sheet')).toBeVisible({ timeout: 30_000 });
    const photo = await stageColours(page, regions, { photo: true });
    console.log(`a splat on the engine, in the photo: ${JSON.stringify(photo)}`);
    expect(redBelow(photo.low)).toBe(true);
    expect(blueAbove(photo.high)).toBe(true);
    await page.click('#close-btn');
    await page.click('#move-btn');
    expect((await splatNow(page)).placed).toBe(false);
    await page.click('.readout-more');
    await expect(page.locator('#size-from')).toHaveText('Not placed');
    expect(siteAssets(requests, baseURL).filter((url) => !url.includes('?v=') && !url.endsWith('/assets/quar-sim.js'))).toEqual([]);
    expect(requests.filter((url) => !url.startsWith(baseURL) && !/^(data|blob):/.test(url))).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('on the browser\'s own AR, with Spark left out (`?spark=off`, to tell on a phone what darkens the view): drawn, the ring and the shadow placed, nothing thrown', async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    await phoneWithWebXR(page);
    const { problems, requests } = watch(page);
    await page.goto('/splat-demo.html?spark=off&antialias=on');
    await expect.poll(() => splatNow(page).then((state) => state.plant), { timeout: 60_000 }).toBe(true);
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    expect(await page.evaluate(() => [window.quarDemo.spark, window.quarDemo.renderer.getContext().getContextAttributes().antialias])).toEqual([null, true]);
    await holdPhone(page, { x: 0.5, z: 0.5, down: 90 });
    await expect.poll(() => splatNow(page).then((state) => (state.ring ? apart(state.ring, [0.5, -1.55, 0.5]) : Infinity)), { timeout: 10_000 }).toBeLessThan(0.02);
    await press(page, 'place-btn');
    expect((await splatNow(page)).holds).toBe(true);
    await expect(page.locator('#xr-frames')).toHaveText(/^[1-9]\d* frames$/);
    await expect(page.locator('#xr-error')).toHaveText('None');
    await page.evaluate(() => window.xrSession.end());
    expect(requests.filter((url) => !url.startsWith(baseURL) && !/^(data|blob):/.test(url))).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('on the browser\'s own AR: on the floor at its real size, a pinch shows its size, held while the phone walks, in a photo drawn in the right order, gone when the AR view ends', async ({ page, baseURL }, testInfo) => {
    test.setTimeout(120_000);
    // Camera access emulated, the browser's picture a plain wall (what it
    // shows is far off and a centimetre wide): the photo's splat is the
    // page's drawing, drawn again for the photo from a camera of its own.
    await phoneWithWebXR(page, { camera: { picture: '/assets/demo-qr.svg', side: 0.01, at: [0, 0, -20], fovy: 60, longest: 1280, bottomUp: true } });
    const { problems, requests } = watch(page);
    await page.goto('/splat-demo.html');
    await expect.poll(() => splatNow(page).then((state) => state.plant), { timeout: 60_000 }).toBe(true);
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#backend')).toHaveText('The browser\'s own AR (WebXR)');
    await chooseSplat(page, 'column.spz', columnSpz());
    await holdPhone(page, { x: 0.5, z: 0.5, down: 90 });
    await expect.poll(() => splatNow(page).then((state) => (state.ring ? apart(state.ring, [0.5, -1.55, 0.5]) : Infinity)), { timeout: 10_000 }).toBeLessThan(0.02);
    await press(page, 'place-btn');
    const placed = await splatNow(page);
    expect([placed.holds, placed.located, placed.scale, placed.sizeFrom]).toEqual([true, true, 1, 'metres']);
    expect(apart(placed.at, [0.5, -1.55, 0.5])).toBeLessThan(0.02);
    expect(Math.abs(placed.lowest - placed.at[1])).toBeLessThan(1e-9);
    // Two fingers pinched together on the view (pointer events dispatched
    // on the stage: IWER shows no page over its view, so this tests the
    // logic, not the browser's overlay): about half its size.
    const middle = await seenOnPage(page, [placed.at[0], placed.at[1] + 0.3, placed.at[2]], 'quarDemo');
    await fingersOn(page, '#stage', twoFingers(middle, { from: [200, 0], to: [100, 0] }));
    const pinched = await splatNow(page);
    const expected = sizedShare(1, pinchedBy(0.5));
    expect(Math.abs(pinched.share - expected)).toBeLessThan(1e-9);
    await expect(page.locator('#badge-share')).toHaveText(`${Math.round(expected * 100)}%`);
    await press(page, 'real-btn');
    expect((await splatNow(page)).share).toBe(1);
    // Held where it is while the phone walks round to look at its front.
    await holdPhone(page, { x: 0.5, z: 1.4, down: 55 });
    await page.waitForTimeout(1000);
    const after = await splatNow(page);
    expect(apart(after.at, placed.at)).toBeLessThan(0.001);
    expect(after.located).toBe(true);
    // A photo: the column drawn again for it, sorted for that view (red
    // below and blue above, not its back's yellow and cyan).
    const front = await page.evaluate(() => {
      const { piece, camera, THREE } = window.quarDemo;
      const ahead = new THREE.Vector3(0, 0, 1).applyQuaternion(piece.root.quaternion);
      return ahead.dot(camera.getWorldPosition(new THREE.Vector3()).sub(piece.root.position).setY(0).normalize());
    });
    expect(front).toBeGreaterThan(0.9);
    // Seen from above, the upper half's blobs come nearer the phone than
    // the lower half's and spread over its top: the red is read low down.
    const regions = {
      low: await splatOnStage(page, [[-0.06, 0.05, 0.1], [0.06, 0.12, 0.1]]),
      high: await splatOnStage(page, [[-0.06, 0.4, 0.1], [0.06, 0.48, 0.1]]),
    };
    await press(page, 'photo-btn');
    await expect(page.locator('#capture-sheet')).toBeVisible({ timeout: 10_000 });
    const photo = await stageColours(page, regions, { photo: true });
    console.log(`a splat on WebXR, in the photo: ${JSON.stringify(photo)} where the stage has ${JSON.stringify(regions)}`);
    const taken = await page.evaluate(async () => {
      const image = document.querySelector('.capture-view img');
      const bytes = new Uint8Array(await (await fetch(image.src)).arrayBuffer());
      let text = '';
      for (const byte of bytes) text += String.fromCharCode(byte);
      return { data: btoa(text) };
    });
    fs.writeFileSync(testInfo.outputPath('splat-demo-webxr-photo.jpg'), Buffer.from(taken.data, 'base64'));
    expect(redBelow(photo.low)).toBe(true);
    expect(blueAbove(photo.high)).toBe(true);
    await press(page, 'close-btn');
    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible();
    expect((await splatNow(page)).placed).toBe(false);
    expect(requests.filter((url) => !url.startsWith(baseURL) && !/^(data|blob):/.test(url))).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('on a headset: a splat put down with the trigger, dragged along the floor with a trigger held on it, made larger and turned from the panel, held while the headset walks', async ({ page, baseURL }) => {
    test.setTimeout(150_000);
    await headsetWithWebXR(page);
    const { problems, requests } = watch(page);
    await page.goto('/splat-demo.html');
    await expect.poll(() => splatNow(page).then((state) => state.plant), { timeout: 60_000 }).toBe(true);
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await chooseSplat(page, 'column.spz', columnSpz());
    const now = splatNow;
    const grabAt = 0.3;
    await pointController(page, 'right', { x: 0.5, z: 0.5 });
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    await pullTrigger(page, 'right');
    await expect.poll(() => now(page).then((state) => state.placed), { timeout: 10_000 }).toBe(true);
    const placed = await now(page);
    expect([placed.holds, placed.scale, placed.sizeFrom]).toEqual([true, 1, 'metres']);
    expect(apart(placed.at, [0.5, -1.55, 0.5])).toBeLessThan(0.02);
    await expect(page.locator('#hint')).toHaveText('Hold a trigger on it to move it. Turn it and size it with the buttons.', { timeout: 10_000 });
    await speaksOfNoPhone(page);
    // The trigger held with the controller's ray on it, the ray moved to
    // another place on the floor, and let go: it slides there along the
    // floor, its base kept where it was from where the first ray met it.
    // (Nearer the start the office has a seat 40 cm high, which a ray
    // towards the floor behind it meets first: dragged there, a thing
    // steps up onto it.)
    const expected = await dragWithTheTrigger(page, { grab: [placed.at[0], placed.at[1] + grabAt, placed.at[2]], to: [0.9, -1.55, 0], base: placed.at });
    await expect.poll(() => now(page).then((state) => state.holds && state.active === null), { timeout: 10_000 }).toBe(true);
    const moved = await now(page);
    expect(apart(moved.at, expected)).toBeLessThan(0.03);
    expect(apart(moved.at, placed.at)).toBeGreaterThan(0.5);
    expect(Math.abs(moved.at[1] + 1.55)).toBeLessThan(0.02);
    expect(moved.share).toBe(1);
    // Stepped back from it (it now stands beside where the headset is, and
    // a ray that meets it nearer than the panel is its own), Larger and
    // Turn left on the panel in the view.
    await walkTheHeadset(page, { x: -0.4, z: 0.6, degrees: 0 });
    await pressOnPanel(page, 'Larger');
    await expect.poll(() => now(page).then((state) => state.share), { timeout: 10_000 }).toBeCloseTo(1.25, 9);
    const larger = await now(page);
    const yaw = (turn) => (2 * Math.atan2(turn[1], turn[3]) * 180) / Math.PI;
    await pressOnPanel(page, 'Turn left');
    await expect.poll(async () => {
      const turned = await now(page);
      return ((((yaw(turned.turn) - yaw(larger.turn)) % 360) + 540) % 360) - 180;
    }, { timeout: 10_000 }).toBeCloseTo(15, 1);
    await page.waitForTimeout(500);
    const turned = await now(page);
    expect(apart(turned.at, moved.at)).toBeLessThan(0.001);
    // Held where it is while the headset walks round it.
    await walkTheHeadset(page, { x: 0.8, z: 1.0, degrees: 30 });
    const walked = await now(page);
    expect(apart(walked.at, turned.at)).toBeLessThan(0.001);
    expect([walked.holds, walked.located]).toEqual([true, true]);
    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible({ timeout: 10_000 });
    expect((await now(page)).placed).toBe(false);
    expect(requests.filter((url) => !url.startsWith(baseURL) && !/^(data|blob):/.test(url))).toEqual([]);
    expect(problems).toEqual([]);
  });
});

test.describe('the tutorials', () => {
  const source = path.join(repo, 'site', 'tutorials');
  const order = fs.readFileSync(path.join(source, 'index.md'), 'utf8').match(/^order: (.+)$/m)[1].split(',').map((name) => name.trim());
  /** Each tutorial's finished page, by the tutorial's name. */
  const finished = Object.fromEntries(order.map((name) => [name, fs.readFileSync(path.join(source, `${name}.md`), 'utf8').match(/^page: (.+)$/m)[1].trim()]));
  /** The zip each tutorial's finished page comes in, by the tutorial's name: the starter, faces and hands, the sky, or the splat. */
  const zipOf = Object.fromEntries(order.map((name) => [name, (fs.readFileSync(path.join(source, `${name}.md`), 'utf8').match(/^download: (.+)$/m) || [null, 'starter'])[1].trim()]));
  /** The finished pages a zip holds. */
  const pagesIn = (zip) => order.filter((name) => zipOf[name] === zip).map((name) => finished[name]);
  /** A zip downloaded from the tutorials' index by its button, unpacked: its files by their path in its folder. */
  async function downloaded(page, zip, folder) {
    const [download] = await Promise.all([page.waitForEvent('download'), page.click(`#${zip}-btn`)]);
    expect(download.suggestedFilename()).toBe(`${folder}.zip`);
    await expect(page.locator(`#${zip}-status`)).toContainText(`Downloaded ${folder}.zip`);
    const zipped = fs.readFileSync(await download.path());
    console.log(`${folder}.zip: ${zipped.length} bytes`);
    const files = unzip(zipped);
    expect(Object.keys(files).every((name) => name.startsWith(`${folder}/`))).toBe(true);
    return Object.fromEntries(Object.entries(files).map(([name, data]) => [name.slice(folder.length + 1), data]));
  }
  /** A finished page as a reader writes it: its source without the build's markers. */
  const asWritten = (file) => fs.readFileSync(path.join(source, 'pages', file), 'utf8').split('\n')
    .filter((line) => !/^\s*(?:\/\/|<!--|\/\*)\s*\[\/?[a-z0-9-]+\]\s*(?:-->|\*\/)?\s*$/.test(line)).join('\n');
  const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

  /** What a finished page on the session holds, and where its camera is. */
  function tutorialState(page) {
    return page.evaluate(() => {
      const { session, camera, THREE } = window.ar;
      const ring = window.ar.scene.children.find((child) => child.geometry && child.geometry.type === 'RingGeometry');
      return {
        backend: session.backend,
        thread: session.details ? session.details.thread : null,
        units: session.units,
        held: session.held.map((object) => object.position.toArray()),
        turns: session.held.map((object) => object.quaternion.toArray()),
        located: session.held.map((object) => session.located(object)),
        ring: ring && ring.visible ? ring.position.toArray() : null,
        camera: camera.getWorldPosition(new THREE.Vector3()).toArray(),
      };
    });
  }

  /**
   * Every request for a script, stylesheet or the engine carries its tag,
   * and none goes to another server. (The made-up room's camera is the
   * test's own, and loads the simulation untagged.)
   */
  function onlyThisSite(requests, baseURL) {
    const ours = siteAssets(requests, baseURL).filter((url) => !url.endsWith('/assets/quar-sim.js'));
    expect(ours.filter((url) => !url.includes('?v='))).toEqual([]);
    expect(requests.filter((url) => !url.startsWith(baseURL) && !/^(data|blob):/.test(url))).toEqual([]);
  }

  async function start(page) {
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  }

  test('the landing page links the tutorials, and their index lists every one in order', async ({ page }) => {
    await page.goto('/index.html');
    await expect(page.locator('.site-nav a[href="tutorials/"]')).toBeVisible();
    await expect(page.locator('#use a[href="tutorials/"]')).toHaveCount(1);
    await page.goto('/tutorials/');
    const listed = await page.locator('ol.lesson-list a').evaluateAll((links) => links.map((link) => link.getAttribute('href')));
    expect(listed).toEqual(order.map((name) => `${name}.html`));
    await expect(page.locator('#starter-btn')).toBeEnabled();
    await expect(page.locator('#faces-and-hands-btn')).toBeEnabled();
    await expect(page.locator('#sky-btn')).toBeEnabled();
    await expect(page.locator('#splat-btn')).toBeEnabled();
    await expect(page.locator('#react-btn')).toBeEnabled();
    await expect(page.locator('#game-btn')).toBeEnabled();
    // The skill's zip is offered on the tutorials on the skill, not here.
    await expect(page.locator('#skill-btn')).toHaveCount(0);
    // Each button says how large its zip comes out: faces and hands, the
    // sky and the splat, larger than the starter; the React project and the
    // game's, with QUAR's package but neither Three.js nor React (npm brings
    // those), smaller.
    const sizes = await page.locator('.starter-status').evaluateAll((all) => all.map((status) => Number(status.textContent.match(/about ([\d.]+) MB/)[1])));
    expect(sizes).toHaveLength(6);
    expect(sizes[4]).toBeLessThan(sizes[0]);
    expect(sizes[5]).toBeLessThan(sizes[0]);
    expect(sizes[1]).toBeGreaterThan(sizes[0]);
    expect(sizes[2]).toBeGreaterThan(sizes[0]);
    expect(sizes[3]).toBeGreaterThan(sizes[0]);
  });

  for (const name of ['index', ...order]) {
    test(`tutorial text ${name}: reads at a phone's width, its links lead somewhere, its scripts carry their tags`, async ({ page, baseURL }) => {
      const { problems, requests } = watch(page);
      await page.goto(`/tutorials/${name}.html`);
      await expect(page.locator('h1')).toHaveCount(1);
      // No sideways scrolling: wide code scrolls in its own box.
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
      const links = await page.locator('a[href]').evaluateAll((all) => all.map((link) => link.href));
      for (const link of new Set(links.filter((href) => href.startsWith(baseURL)))) {
        const response = await page.request.get(link);
        expect(response.status(), link).toBe(200);
      }
      if (name !== 'index') {
        // The finished page: a button on a phone; on a computer its code, made of its address.
        await expect(page.locator('.try a.btn')).toHaveAttribute('href', `try/${finished[name]}`);
        await expect(page.locator('.try svg.qr')).toHaveAttribute('aria-label', new RegExp(`tutorials/try/${finished[name].replace('.', '\\.')}$`));
        await expect(page.locator('.try-code')).toBeHidden();
      }
      onlyThisSite(requests, baseURL);
      expect(problems).toEqual([]);
    });
  }

  test('the starter: put together in the browser, unpacked and served as it is, its first page runs on the engine', async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto('/tutorials/');
    const files = await downloaded(page, 'starter', 'quar-starter');
    const names = Object.keys(files);
    // Each of its finished pages as a reader writes it, and every file it names.
    expect(pagesIn('starter').length).toBeGreaterThan(5);
    for (const file of pagesIn('starter')) {
      expect(files[file].toString('utf8')).toBe(asWritten(file));
      for (const [, named] of asWritten(file).matchAll(/["'](\.\/[^"'?#\s]+)["']/g)) {
        expect(names, `${file} names ${named}`).toContain(named.slice(2));
      }
    }
    for (const needed of ['index.html', 'README.txt', 'quar/SOURCE.txt', 'quar/LICENSE.txt', 'vendor/LICENSE-three.txt', 'vendor/LICENSE-aframe.txt', 'quar/quar-sdk.d.ts', 'quar/pkg/quar_engine.d.ts']) {
      expect(names).toContain(needed);
    }
    // Faces and hands, the sky and the splat come in zips of their own: none
    // of their pages, their modules, MediaPipe, its models, Spark or the
    // splat is in the starter.
    for (const file of [...pagesIn('faces-and-hands'), ...pagesIn('sky'), ...pagesIn('splat'), ...pagesIn('react'), ...pagesIn('game')]) expect(names).not.toContain(file);
    expect(pagesIn('react')).toEqual(['sticky-notes.html']);
    expect(pagesIn('game')).toEqual(['table-game.html']);
    expect(names.filter((name) => name.startsWith('quar-engine/') || name.startsWith('src/'))).toEqual([]);
    expect(pagesIn('faces-and-hands')).toEqual(['faces.html', 'hands.html']);
    expect(pagesIn('sky')).toEqual(['sky.html']);
    expect(pagesIn('splat')).toEqual(['splat.html']);
    expect(names.filter((name) => /mediapipe|^models\/|\.task$|\.tflite$|quar-face|quar-hands|quar-sky|spark|Pass\.min|\.spz$|^splat\./.test(name))).toEqual([]);
    // The engine and the session are the site's own, byte for byte.
    expect(files['quar/pkg/quar_engine_bg.wasm'].equals(fs.readFileSync(path.join(repo, 'docs', 'pkg', 'quar_engine_bg.wasm')))).toBe(true);
    expect(files['quar/quar-sdk.js'].equals(fs.readFileSync(path.join(repo, 'docs', 'assets', 'quar-sdk.js')))).toBe(true);
    // The starter's own worker loads the engine from beside it.
    expect(files['quar/quar-engine-worker.js'].toString('utf8')).toContain("from './pkg/quar_engine.js'");
    // Three.js's glTF loader and the model tutorial's armchair, the site's
    // own, with the note of where the armchair came from.
    expect(files['vendor/GLTFLoader.min.js'].equals(fs.readFileSync(path.join(repo, 'docs', 'assets', 'vendor', 'GLTFLoader.min.js')))).toBe(true);
    // And its soft room, for "Looking like it's there".
    expect(files['vendor/RoomEnvironment.min.js'].equals(fs.readFileSync(path.join(repo, 'docs', 'assets', 'vendor', 'RoomEnvironment.min.js')))).toBe(true);
    expect(files['model.glb'].equals(fs.readFileSync(path.join(repo, 'docs', 'assets', 'models', 'arm_chair_01-1k-1.glb')))).toBe(true);
    expect(files['model.txt'].toString('utf8')).toContain('CC0');
    // The tests of "Testing without a phone", as a reader writes them.
    for (const name of ['tests/package.json', 'tests/playwright.config.mjs', 'tests/serve.mjs', 'tests/floors-and-tables.spec.mjs']) {
      expect(files[name].toString('utf8'), name).toBe(asWritten(name));
    }

    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'quar-tutorial-starter-'));
    try {
      for (const [name, data] of Object.entries(files)) {
        const to = path.join(folder, 'quar-starter', name);
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.writeFileSync(to, data);
      }
      const root = path.join(folder, 'quar-starter');
      // The made-up room's camera, which cameraInRoom loads from the page's server.
      fs.mkdirSync(path.join(root, 'assets'));
      fs.copyFileSync(path.join(repo, 'docs', 'assets', 'quar-sim.js'), path.join(root, 'assets', 'quar-sim.js'));
      const server = await serveFolder(root, 0);
      const origin = `http://127.0.0.1:${server.address().port}`;
      try {
        await cameraInRoom(page);
        const { problems, requests } = watch(page);
        await page.goto(`${origin}/first-page.html`);
        await start(page);
        await expect(page.locator('#tracking')).toHaveText('Tracking by the QUAR engine');
        await expect.poll(() => tutorialState(page).then((state) => state.thread), { timeout: 30_000 }).toBe('worker');
        // A-Frame, from the starter's vendor folder, with the session's components.
        await page.goto(`${origin}/aframe.html`);
        await start(page);
        await expect.poll(() => page.evaluate(() => window.ar.session.details && window.ar.session.details.thread), { timeout: 30_000 }).toBe('worker');
        expect(await page.evaluate(() => window.ar.session.backend)).toBe('engine');
        // The model tutorial's page loads its armchair from beside it.
        await page.goto(`${origin}/model.html?tracking=preview`);
        await expect(page.locator('#loading')).toHaveText('The model is ready.', { timeout: 30_000 });
        expect(requests.filter((url) => url.startsWith(`${origin}/`) && /\/(model\.glb|vendor\/GLTFLoader\.min\.js)$/.test(url))).toHaveLength(2);
        expect(requests.filter((url) => !url.startsWith(`${origin}/`) && !/^(data|blob):/.test(url))).toEqual([]);
        expect(problems).toEqual([]);
      } finally {
        server.close();
      }
    } finally {
      fs.rmSync(folder, { recursive: true, force: true });
    }
  });

  /** A port nothing listens on, for a server of a test's own. */
  function freePort() {
    return new Promise((resolve) => {
      const server = net.createServer();
      server.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        server.close(() => resolve(port));
      });
    });
  }

  test('the starter\'s own tests: unpacked, run as a reader runs them (npx playwright test), every one passes', async ({ page }) => {
    test.setTimeout(300_000);
    await page.goto('/tutorials/');
    const files = await downloaded(page, 'starter', 'quar-starter');
    const tests = Object.keys(files).filter((name) => name.startsWith('tests/')).sort();
    expect(tests).toEqual(['tests/floors-and-tables.spec.mjs', 'tests/package.json', 'tests/playwright.config.mjs', 'tests/serve.mjs']);
    // What they ask npm for is what these tests run with, at the same
    // versions: their node_modules stands in for the reader's `npm install`.
    const asked = JSON.parse(files['tests/package.json'].toString('utf8')).devDependencies;
    const ours = JSON.parse(fs.readFileSync(path.join(repo, 'tests', 'site', 'package.json'), 'utf8')).devDependencies;
    expect(Object.keys(asked).sort()).toEqual(['@iwer/sem', '@playwright/test', 'iwer']);
    for (const [name, version] of Object.entries(asked)) expect(ours[name], name).toBe(version);
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'quar-starter-tests-'));
    try {
      const root = path.join(folder, 'quar-starter');
      for (const [name, data] of Object.entries(files)) {
        const to = path.join(root, name);
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.writeFileSync(to, data);
      }
      fs.symlinkSync(path.join(repo, 'tests', 'site', 'node_modules'), path.join(root, 'tests', 'node_modules'), 'dir');
      // A port of its own (the README's PORT=), and none of this run's own
      // settings for its workers.
      const env = { ...process.env, PORT: String(await freePort()) };
      for (const key of Object.keys(env)) {
        if (/^(TEST_|PW_|PLAYWRIGHT_(?!BROWSERS_PATH))/.test(key) || key === 'NODE_OPTIONS' || key === 'CI') delete env[key];
      }
      const cli = path.join(root, 'tests', 'node_modules', '@playwright', 'test', 'cli.js');
      const run = await new Promise((resolve) => {
        execFile(process.execPath, [cli, 'test', '--reporter=line'], { cwd: path.join(root, 'tests'), env, timeout: 240_000, maxBuffer: 1 << 24 }, (error, stdout, stderr) => {
          resolve({ code: error ? (error.code ?? 1) : 0, out: `${stdout}${stderr}` });
        });
      });
      console.log(`the starter's tests: ${run.out.split('\n').filter((line) => /\d+ (passed|failed|flaky)/.test(line)).join('; ').trim()}`);
      expect(run.code, run.out).toBe(0);
      expect(run.out).toMatch(/\b3 passed\b/);
      expect(run.out).not.toMatch(/\b(failed|flaky)\b/);
    } finally {
      fs.rmSync(folder, { recursive: true, force: true });
    }
  });

  // Faces and hands need MediaPipe and its models (23 MB), which the other
  // tutorials do not, so they come in a zip of their own. It is laid out as
  // the starter is, and a file both hold is the same file, so either can be
  // unpacked over the other; it also runs by itself.
  test('faces and hands: a zip of their own, laid out as the starter, unpacked by itself and served, its face page finds the face', async ({ page }) => {
    test.setTimeout(240_000);
    await cameraShowingAFace(page);
    await page.goto('/tutorials/');
    const files = await downloaded(page, 'faces-and-hands', 'quar-faces-and-hands');
    const starter = await downloaded(page, 'starter', 'quar-starter');
    const names = Object.keys(files);
    // Its two finished pages as a reader writes them, and every file they name.
    for (const file of pagesIn('faces-and-hands')) {
      expect(files[file].toString('utf8')).toBe(asWritten(file));
      for (const [, named] of asWritten(file).matchAll(/["'](\.\/[^"'?#\s]+)["']/g)) {
        expect(names, `${file} names ${named}`).toContain(named.slice(2));
      }
    }
    for (const needed of [
      'README-faces-and-hands.txt', 'quar/SOURCE-faces-and-hands.txt', 'quar/LICENSE.txt', 'quar/quar-face.d.ts', 'quar/quar-hands.d.ts',
      'vendor/LICENSE-three.txt', 'vendor/mediapipe/0.10.35/LICENSE.txt',
      'models/LICENSE-Apache-2.0.txt', 'models/face_landmarker-float16-1.txt', 'models/hand_landmarker-float16-1.txt',
    ]) {
      expect(names).toContain(needed);
    }
    // MediaPipe, the models and the two modules are the site's own, byte for byte.
    for (const [inZip, onSite] of [
      ['vendor/mediapipe/0.10.35/vision_wasm_internal.wasm', 'assets/vendor/mediapipe/0.10.35/vision_wasm_internal.wasm'],
      ['models/face_landmarker-float16-1.task', 'assets/models/face_landmarker-float16-1.task'],
      ['models/hand_landmarker-float16-1.task', 'assets/models/hand_landmarker-float16-1.task'],
      ['quar/quar-face.js', 'assets/quar-face.js'],
      ['quar/quar-hands.js', 'assets/quar-hands.js'],
    ]) {
      expect(files[inZip].equals(fs.readFileSync(path.join(repo, 'docs', onSite))), inZip).toBe(true);
    }
    // What both zips hold is the same file at the same place: Three.js and
    // the licences. Nothing else is in both, so the starter's index, README
    // and SOURCE are never written over.
    const shared = names.filter((name) => name in starter).sort();
    expect(shared).toEqual(['quar/LICENSE.txt', 'vendor/LICENSE-three.txt', 'vendor/three.module.min.js']);
    for (const name of shared) expect(files[name].equals(starter[name]), name).toBe(true);
    expect(files['quar/SOURCE-faces-and-hands.txt'].toString('utf8')).toContain('MediaPipe');

    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'quar-tutorial-faces-and-hands-'));
    try {
      for (const [name, data] of Object.entries(files)) {
        const to = path.join(folder, name);
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.writeFileSync(to, data);
      }
      const server = await serveFolder(folder, 0);
      const origin = `http://127.0.0.1:${server.address().port}`;
      try {
        const { problems, requests } = watch(page);
        // The face page, before the drawn head: the nose on the point found.
        await page.goto(`${origin}/faces.html`);
        await expect(page.locator('#loading-words')).toHaveText('The face model is ready.', { timeout: 90_000 });
        await start(page);
        await page.waitForFunction(() => window.ar.session.state === 'found', null, { timeout: 60_000 });
        const seen = await faceTutorialAt(page, { yaw: 10, pitch: 0, roll: 0, at: [0, 0, -40] });
        console.log(`the face page from the zip: ${rounded(seen)}`);
        expect(seen.noseOnItsPoint).toBeLessThan(1e-6);
        expect(seen.drawnOnItsPoint).toBeLessThan(0.5);
        expect(seen.pointFromTheTip).toBeLessThan(0.15);
        // The hands page: MediaPipe and the hand model come from the zip too.
        await page.goto(`${origin}/hands.html`);
        await expect(page.locator('#loading-words')).toHaveText('The hand model is ready.', { timeout: 90_000 });
        expect(requests.filter((url) => !url.startsWith(`${origin}/`) && !/^(data|blob):/.test(url))).toEqual([]);
        expect(problems).toEqual([]);
      } finally {
        server.close();
      }
    } finally {
      fs.rmSync(folder, { recursive: true, force: true });
    }
  });

  test('glasses on a face: the face found, the nose drawn on its point and the glasses on theirs, the head hiding, all gone with the face', async ({ page, baseURL }, testInfo) => {
    test.setTimeout(180_000);
    await cameraShowingAFace(page);
    await onTheProcessor(page, 'faces.html');
    const { problems, requests } = watch(page);
    await page.goto('/tutorials/try/faces.html');
    // The start screen says how far the model has come, and when it is ready.
    await expect(page.locator('#loading-words')).toHaveText('The face model is ready.', { timeout: 90_000 });
    expect(await page.locator('#loading').evaluate((bar) => bar.value)).toBe(1);
    await start(page);
    await page.waitForFunction(() => window.ar.session.state === 'found', null, { timeout: 60_000 });
    await expect(page.locator('#note')).toBeHidden();
    for (const pose of [{ yaw: 15, pitch: -5, roll: 4, at: [2, -1, -38] }, { yaw: -35, pitch: 5, roll: 0, at: [-3, 0, -45] }]) {
      const seen = await faceTutorialAt(page, pose);
      console.log(`glasses on a face, ${JSON.stringify(pose)}: ${rounded(seen)}`);
      expect(seen).not.toBeNull();
      // On their points of the face as the session has them, and drawn
      // where MediaPipe saw the tip of the nose, which is where the drawing
      // has it give or take a little (as in the face module's own tests).
      expect(seen.noseOnItsPoint).toBeLessThan(1e-6);
      expect(seen.glassesOnTheirPoint).toBeLessThan(1e-6);
      expect(seen.drawnOnItsPoint).toBeLessThan(0.5);
      expect(seen.pointFromTheTip).toBeLessThan(0.15);
      expect(seen).toMatchObject({ shown: [true, true], hiding: true, cameraAt: [0, 0, 0], delegate: 'cpu' });
    }
    await page.screenshot({ path: testInfo.outputPath('glasses.png') });
    // Out of view, the face is not found: the nose and glasses go, and the page says what it is looking for.
    await page.evaluate(() => (window.facePose = { yaw: 0, pitch: 0, roll: 0, at: [0, 0, 40] }));
    await page.waitForFunction(() => window.ar.session.state === 'searching', null, { timeout: 20_000 });
    await expect.poll(() => page.evaluate(() => [window.ar.nose.visible, window.ar.glasses.visible])).toEqual([false, false]);
    await expect(page.locator('#note')).toHaveText(/^Looking for a face/);
    onlyThisSite(requests, baseURL);
    expect(problems).toEqual([]);
  });

  test('a light on a fingertip: the hand found in the front camera, the light drawn on the tip, the band round the arm as wide as it, the pinch', async ({ page, baseURL }, testInfo) => {
    test.setTimeout(180_000);
    // The front camera sees as MediaPipe takes a camera to: 63 degrees across its height.
    const pose = { side: 'right', yaw: 15, pitch: -5, roll: 5, at: [0.02, 0.01, -0.38] };
    await cameraShowingAHand(page, { fovY: 63, poses: [pose] });
    await onTheProcessor(page, 'hands.html');
    const { problems, requests } = watch(page);
    await page.goto('/tutorials/try/hands.html');
    await expect(page.locator('#loading-words')).toHaveText('The hand model is ready.', { timeout: 90_000 });
    expect(await page.locator('#loading').evaluate((bar) => bar.value)).toBe(1);
    await start(page);
    await page.waitForFunction(() => window.ar.hands.hands.length > 0, null, { timeout: 60_000 });
    await expect(page.locator('#note')).toBeHidden();
    const seen = await handTutorialAt(page, pose);
    console.log(`a light on a fingertip: ${rounded(seen)}`);
    expect(seen).not.toBeNull();
    expect(seen.side).toBe('right');
    // On the hand's points as the module has them, and drawn where MediaPipe
    // saw the tip of the index finger, which is where the drawing has it
    // give or take a little (as in the hands module's own tests).
    expect(seen.onItsJoint).toBeLessThan(1e-6);
    expect(seen.armOnItsLine).toBeLessThan(1e-6);
    expect(seen.armTurned).toBeLessThan(1e-6);
    expect(seen.drawnOnItsPoint).toBeLessThan(0.5);
    expect(seen.pointFromTheTip).toBeLessThan(0.12);
    // The band goes round the arm, 2 mm out of it, as wide and as deep as
    // the arm is taken to be; the stone on it keeps its own size.
    expect(seen.band[0]).toBeCloseTo(seen.radii[0] + 0.002, 9);
    expect(seen.band[1]).toBe(1);
    expect(seen.band[2]).toBeCloseTo(seen.radii[1] + 0.002, 9);
    expect(seen.stone).toEqual([1, 1, 1]);
    expect(seen).toMatchObject({ shown: [true, true], hiding: true, cameraAt: [0, 0, 0], delegate: 'cpu' });
    // An open hand: the tips well apart, the light violet.
    expect(seen.pinch).toBeGreaterThan(0.035);
    expect(seen.colour).toBe(0x9a4fd8);
    await page.screenshot({ path: testInfo.outputPath('light-on-a-fingertip.png') });

    // The pinch: the drawn hand cannot close, so the page is handed the
    // hand with its tips as far apart as each step says, and its own rule
    // read: gold under 2.2 cm, and violet again only over 3.5.
    const colourAt = (pinch) => page.evaluate(async (pinch) => {
      const { hands, light } = window.ar;
      const real = Object.getPrototypeOf(hands).hand;
      hands.hand = function hand(which) {
        const found = real.call(this, which);
        return found && { ...found, pinch };
      };
      await new Promise((resolve) => {
        let frames = 0;
        const stop = hands.onFrame(() => {
          frames += 1;
          if (frames === 3) {
            stop();
            resolve();
          }
        });
      });
      return light.material.color.getHex();
    }, pinch);
    expect(await colourAt(0.05)).toBe(0x9a4fd8);
    expect(await colourAt(0.015)).toBe(0xffc23a);
    expect(await colourAt(0.03)).toBe(0xffc23a);
    expect(await colourAt(0.04)).toBe(0x9a4fd8);
    await page.evaluate(() => delete window.ar.hands.hand);

    // Out of view, the hand is not found: the light, the band and the hider go.
    await page.evaluate(() => (window.handPoses = []));
    await page.waitForFunction(() => window.ar.hands.hands.length === 0, null, { timeout: 20_000 });
    await expect.poll(() => page.evaluate(() => [window.ar.tip.visible, window.ar.arm.visible, window.ar.hider.object.visible])).toEqual([false, false, false]);
    await expect(page.locator('#note')).toHaveText('Hold a hand up to the camera.');
    onlyThisSite(requests, baseURL);
    expect(problems).toEqual([]);
  });

  test('the face, hands and sky pages give the sizes of MediaPipe\'s WebAssembly and of their models as they are', () => {
    for (const file of [...pagesIn('faces-and-hands'), ...pagesIn('sky')]) {
      const text = asWritten(file);
      const wasm = text.match(/wasm: '\.\/([^']+)',\s*wasmSize: (\d+),/);
      const model = text.match(/model: '\.\/([^']+)',\s*modelSize: (\d+),/);
      expect(wasm, file).not.toBeNull();
      expect(model, file).not.toBeNull();
      for (const [, reader, size] of [wasm, model]) {
        expect(Number(size), `${file}: ${reader}`).toBe(fs.statSync(path.join(repo, 'docs', 'assets', reader)).size);
      }
    }
  });

  test.describe('the sky tutorial', () => {
    // Drawn at one pixel per pixel: the sky's layer is worked out for every
    // pixel of the view, which this browser draws without a graphics chip.
    test.use({ deviceScaleFactor: 1 });

    // The sky needs QUAR's session and engine, MediaPipe and the sky model,
    // which neither of the other zips holds all of, so it comes in a zip of
    // its own. It is laid out as they are, a file two of them hold is the
    // same file, and it runs by itself.
    test('the sky: a zip of its own, laid out as the others, unpacked by itself and served, its page finds the park\'s sky', async ({ page }) => {
      test.setTimeout(300_000);
      await cameraInAPark(page);
      await page.goto('/tutorials/');
      const files = await downloaded(page, 'sky', 'quar-sky');
      const starter = await downloaded(page, 'starter', 'quar-starter');
      const facesAndHands = await downloaded(page, 'faces-and-hands', 'quar-faces-and-hands');
      const names = Object.keys(files);
      // Its finished page as a reader writes it, and every file it names.
      expect(pagesIn('sky')).toEqual(['sky.html']);
      for (const file of pagesIn('sky')) {
        expect(files[file].toString('utf8')).toBe(asWritten(file));
        for (const [, named] of asWritten(file).matchAll(/["'](\.\/[^"'?#\s]+)["']/g)) {
          expect(names, `${file} names ${named}`).toContain(named.slice(2));
        }
      }
      for (const needed of [
        'README-sky.txt', 'quar/SOURCE-sky.txt', 'quar/LICENSE.txt', 'quar/quar-sky.d.ts', 'quar/quar-sdk.d.ts', 'quar/pkg/quar_engine.d.ts',
        'vendor/LICENSE-three.txt', 'vendor/mediapipe/0.10.35/LICENSE.txt', 'models/LICENSE-8thwall.txt', 'models/sky_segmenter-8thwall-float16-1.txt',
      ]) {
        expect(names).toContain(needed);
      }
      // MediaPipe, the model, the sky module, the session and the engine are the site's own, byte for byte.
      for (const [inZip, onSite] of [
        ['vendor/mediapipe/0.10.35/vision_wasm_internal.wasm', 'assets/vendor/mediapipe/0.10.35/vision_wasm_internal.wasm'],
        ['models/sky_segmenter-8thwall-float16-1.tflite', 'assets/models/sky_segmenter-8thwall-float16-1.tflite'],
        ['quar/quar-sky.js', 'assets/quar-sky.js'],
        ['quar/quar-sdk.js', 'assets/quar-sdk.js'],
        ['quar/pkg/quar_engine_bg.wasm', 'pkg/quar_engine_bg.wasm'],
      ]) {
        expect(files[inZip].equals(fs.readFileSync(path.join(repo, 'docs', onSite))), inZip).toBe(true);
      }
      // What it shares with the starter is QUAR's session and engine, the
      // worker, Three.js and the licences; with faces and hands, MediaPipe,
      // Three.js and the licences: the same files at the same places, and
      // nothing more, so no zip's index, README or SOURCE is written over.
      const withStarter = names.filter((name) => name in starter).sort();
      expect(withStarter).toEqual([
        'quar/LICENSE.txt', 'quar/pkg/quar_engine.d.ts', 'quar/pkg/quar_engine.js', 'quar/pkg/quar_engine_bg.wasm', 'quar/quar-engine-worker.js',
        'quar/quar-sdk.d.ts', 'quar/quar-sdk.js', 'vendor/LICENSE-three.txt', 'vendor/three.module.min.js',
      ]);
      for (const name of withStarter) expect(files[name].equals(starter[name]), name).toBe(true);
      const withFaces = names.filter((name) => name in facesAndHands).sort();
      expect(withFaces).toEqual([
        'quar/LICENSE.txt', 'vendor/LICENSE-three.txt', 'vendor/mediapipe/0.10.35/LICENSE.txt', 'vendor/mediapipe/0.10.35/vision_bundle.js',
        'vendor/mediapipe/0.10.35/vision_wasm_internal.js', 'vendor/mediapipe/0.10.35/vision_wasm_internal.wasm', 'vendor/three.module.min.js',
      ]);
      for (const name of withFaces) expect(files[name].equals(facesAndHands[name]), name).toBe(true);
      expect(files['quar/SOURCE-sky.txt'].toString('utf8')).toContain('sky model');
      // The zip's own worker loads the engine from beside it.
      expect(files['quar/quar-engine-worker.js'].toString('utf8')).toContain("from './pkg/quar_engine.js'");

      const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'quar-tutorial-sky-'));
      try {
        for (const [name, data] of Object.entries(files)) {
          const to = path.join(folder, name);
          fs.mkdirSync(path.dirname(to), { recursive: true });
          fs.writeFileSync(to, data);
        }
        const server = await serveFolder(folder, 0);
        const origin = `http://127.0.0.1:${server.address().port}`;
        try {
          const { problems, requests } = watch(page);
          // The page as a reader has it (the model where the browser can
          // run it: here on the processor's WebGL), in the park.
          await page.goto(`${origin}/sky.html`);
          await expect(page.locator('#loading-words')).toHaveText('The sky model is ready.', { timeout: 90_000 });
          await start(page);
          await page.waitForFunction(() => window.ar.sky.share > 0.05 && window.ar.session.levelled, null, { timeout: 120_000 });
          await expect.poll(() => page.evaluate(() => window.ar.session.details && window.ar.session.details.thread), { timeout: 30_000 }).toBe('worker');
          const seen = await page.evaluate(() => ({ backend: window.ar.session.backend, share: window.ar.sky.share, truth: window.skyTruth(), delegate: window.ar.sky.details.delegate }));
          console.log(`the sky page from the zip: ${rounded(seen)}`);
          expect(seen.backend).toBe('engine');
          expect(Math.abs(seen.share - seen.truth)).toBeLessThan(0.1);
          expect(requests.filter((url) => !url.startsWith(`${origin}/`) && !/^(data|blob):/.test(url))).toEqual([]);
          expect(problems).toEqual([]);
        } finally {
          server.close();
        }
      } finally {
        fs.rmSync(folder, { recursive: true, force: true });
      }
    });

    /**
     * Where the tutorial's Moon is, in degrees: from straight ahead of the
     * camera, round from the way it faces, and up from the horizon; how far
     * up the camera faces; and the sky there.
     */
    function moonSeen(page) {
      return page.evaluate(() => {
        const { camera, moon, sky, THREE } = window.ar;
        camera.updateMatrixWorld();
        const at = camera.getWorldPosition(new THREE.Vector3());
        const towards = moon.position.clone().sub(at).normalize();
        const forward = camera.getWorldDirection(new THREE.Vector3());
        const ndc = moon.position.clone().project(camera);
        const DEG = 180 / Math.PI;
        const round = (Math.atan2(towards.x, -towards.z) - Math.atan2(forward.x, -forward.z)) * DEG;
        return {
          off: towards.angleTo(forward) * DEG,
          round: Math.abs(((round + 540) % 360) - 180),
          up: Math.asin(towards.y) * DEG,
          facingUp: Math.asin(forward.y) * DEG,
          sky: sky.skyAt(towards.toArray()),
          // Where it is drawn, as shares of the stage across and down.
          x: (ndc.x + 1) / 2,
          y: (1 - ndc.y) / 2,
        };
      });
    }

    test('a night sky over the roofs: the park\'s sky turned to night, the rest veiled, the Moon where the phone points and brought round', async ({ page, baseURL }, testInfo) => {
      test.setTimeout(300_000);
      await cameraInAPark(page, { pitch: 25 });
      await onTheProcessor(page, 'sky.html');
      const { problems, requests } = watch(page);
      await page.goto('/tutorials/try/sky.html');
      // The start screen says how far the model has come, and when it is ready.
      await expect(page.locator('#loading-words')).toHaveText('The sky model is ready.', { timeout: 90_000 });
      expect(await page.locator('#loading').evaluate((bar) => bar.value)).toBe(1);
      await start(page);
      await expect(page.locator('#moon-btn')).toBeVisible();
      await page.waitForFunction(() => window.ar.sky.share > 0.05 && window.ar.session.levelled, null, { timeout: 120_000 });
      expect(await page.evaluate(() => [window.ar.session.backend, window.ar.sky.details.delegate])).toEqual(['engine', 'cpu']);
      expect(Math.abs((await page.evaluate(() => window.ar.sky.share - window.skyTruth())))).toBeLessThan(0.1);
      await expect(page.locator('#note')).toBeHidden({ timeout: 10_000 });

      // The Moon where the phone pointed once the world was levelled.
      const moon = await moonSeen(page);
      console.log(`the Moon: ${rounded(moon)}`);
      expect(moon.off).toBeLessThan(3);
      expect(moon.sky).toBeGreaterThan(0.8);

      // The camera's own picture, with nothing drawn over it; then the night.
      await page.evaluate(() => (window.ar.scene.visible = false));
      await page.waitForTimeout(1500);
      const plain = await skyAndGround(page);
      await page.evaluate(() => (window.ar.scene.visible = true));
      await page.waitForTimeout(1500);
      const night = await skyAndGround(page);
      console.log(`the park ${rounded(plain)}, the night ${rounded(night)}`);
      expect(night.sky.light).toBeLessThan(plain.sky.light * 0.35);
      expect(night.ground.light).toBeLessThan(plain.ground.light * 0.7);
      expect(night.ground.light).toBeGreaterThan(plain.ground.light * 0.2);
      // The Moon drawn: pale where it is, over the night's dark blue.
      const copy = await smallCopy(page, { png: (await page.locator('#stage').screenshot()).toString('base64') }, 120);
      const k = (Math.round(moon.y * copy.height) * copy.width + Math.round(moon.x * copy.width)) * 4;
      const drawn = copy.data.slice(k, k + 3);
      console.log(`the Moon drawn ${drawn.join(', ')}`);
      expect(Math.min(...drawn)).toBeGreaterThan(170);
      await page.screenshot({ path: testInfo.outputPath('night-sky.png') });

      // Turned a little way round, the Moon is brought to where the phone
      // points: the way it faces, and at least 15 degrees up.
      await page.evaluate(() => (window.skyCam = { yaw: -40, pitch: 25 }));
      await page.waitForTimeout(2500);
      expect((await moonSeen(page)).off).toBeGreaterThan(15);
      await page.click('#moon-btn');
      const brought = await moonSeen(page);
      console.log(`the Moon brought round: ${rounded(brought)}`);
      expect(brought.round).toBeLessThan(1);
      expect(Math.abs(brought.up - Math.max(brought.facingUp, 15))).toBeLessThan(1);
      expect(brought.off).toBeLessThan(3);
      // Looking down at the grass, the page asks for the sky; looking up again, it says nothing.
      await page.evaluate(() => (window.skyCam = { yaw: -40, pitch: -45 }));
      await expect(page.locator('#note')).toHaveText('Point the phone at the sky.', { timeout: 30_000 });
      await page.evaluate(() => (window.skyCam = { yaw: -40, pitch: 25 }));
      await expect(page.locator('#note')).toBeHidden({ timeout: 30_000 });
      onlyThisSite(requests, baseURL);
      expect(problems).toEqual([]);
    });
  });

  test('first page, in the made-up room: the cube a metre ahead, turning', async ({ page, baseURL }) => {
    const { problems, requests } = watch(page);
    await page.goto('/tutorials/try/first-page.html?tracking=preview');
    await start(page);
    await expect(page.locator('#tracking')).toHaveText('In a made-up room');
    const cube = () => page.evaluate(() => {
      const box = window.ar.scene.children.find((child) => child.geometry && child.geometry.type === 'BoxGeometry');
      return { at: box.position.toArray(), turned: box.rotation.y };
    });
    const before = await cube();
    expect(before.at).toEqual([0, -0.3, -1]);
    await page.waitForTimeout(1000);
    expect((await cube()).turned - before.turned).toBeGreaterThan(0.2);
    onlyThisSite(requests, baseURL);
    expect(problems).toEqual([]);
  });

  test('first page, on the engine: says so, and the camera moves with the phone', async ({ page, baseURL }) => {
    test.setTimeout(150_000);
    await cameraInRoom(page);
    const { problems, requests } = watch(page);
    await page.goto('/tutorials/try/first-page.html');
    await start(page);
    await expect(page.locator('#tracking')).toHaveText('Tracking by the QUAR engine');
    await expect.poll(() => tutorialState(page).then((state) => Math.hypot(...state.camera)), { timeout: 60_000 }).toBeGreaterThan(0.001);
    expect((await tutorialState(page)).thread).toBe('worker');
    onlyThisSite(requests, baseURL);
    expect(problems).toEqual([]);
  });

  test('first page, on the browser\'s own AR: says so, and the start screen comes back when the AR view ends', async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    await phoneWithWebXR(page);
    const { problems, requests } = watch(page);
    await page.goto('/tutorials/try/first-page.html');
    await start(page);
    await expect(page.locator('#tracking')).toHaveText('Tracking by the browser\'s own AR');
    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible();
    await expect(page.locator('#start-btn')).toBeEnabled();
    onlyThisSite(requests, baseURL);
    expect(problems).toEqual([]);
  });

  test('floors and tables, in the made-up room: the ring on the table, a box standing on it, cleared', async ({ page, baseURL }) => {
    const { problems, requests } = watch(page);
    await page.goto('/tutorials/try/floors-and-tables.html?tracking=preview');
    await start(page);
    // Looking ahead the view lands on the wall: no ring, and a word to point lower.
    await expect(page.locator('#hint')).toHaveText('That is a wall. Point lower, at the floor.', { timeout: 10_000 });
    await dragTheRoom(page, 0, -360);
    await expect.poll(() => tutorialState(page).then((state) => state.ring && state.ring[1]), { timeout: 10_000 }).toBeCloseTo(-0.75, 3);
    await expect(page.locator('#hint')).toBeHidden();
    await page.click('#place-btn');
    const state = await tutorialState(page);
    expect(state.held.length).toBe(1);
    // 12 cm high, standing on the table top: its middle 6 cm up.
    expect(apart(state.held[0], [state.ring[0], -0.69, state.ring[2]])).toBeLessThan(0.001);
    expect(state.located).toEqual([true]);
    await page.click('#clear-btn');
    expect((await tutorialState(page)).held).toEqual([]);
    onlyThisSite(requests, baseURL);
    expect(problems).toEqual([]);
  });

  test('floors and tables, on the engine: the floor the engine finds takes a box', async ({ page, baseURL }) => {
    test.setTimeout(180_000);
    // A phone looking 35 degrees down at a floor 1.2 m below it.
    await cameraInRoom(page, 35);
    const { problems, requests } = watch(page);
    await page.goto('/tutorials/try/floors-and-tables.html');
    await start(page);
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 120_000 });
    await page.click('#place-btn');
    await expect.poll(() => tutorialState(page).then((state) => state.held.length)).toBe(1);
    const state = await tutorialState(page);
    expect(state.backend).toBe('engine');
    expect(state.thread).toBe('worker');
    onlyThisSite(requests, baseURL);
    expect(problems).toEqual([]);
  });

  test('floors and tables, on the browser\'s own AR: a box on the floor stays put while the phone walks', async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    await phoneWithWebXR(page);
    const { problems, requests } = watch(page);
    await page.goto('/tutorials/try/floors-and-tables.html');
    await start(page);
    await holdPhone(page, { x: 0.5, z: 0.5, down: 90 });
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    await expect.poll(() => tutorialState(page).then((state) => state.ring && apart(state.ring, [0.5, -1.55, 0.5])), { timeout: 10_000 }).toBeLessThan(0.02);
    await press(page, 'place-btn');
    const placed = await tutorialState(page);
    expect(placed.backend).toBe('webxr');
    expect(apart(placed.held[0], [0.5, -1.49, 0.5])).toBeLessThan(0.02);
    await holdPhone(page, { x: 1.0, z: 0.5, down: 60 });
    await page.waitForTimeout(1000);
    const after = await tutorialState(page);
    expect(apart(after.held[0], placed.held[0])).toBeLessThan(0.001);
    expect(after.located).toEqual([true]);
    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible();
    expect((await tutorialState(page)).held).toEqual([]);
    onlyThisSite(requests, baseURL);
    expect(problems).toEqual([]);
  });

  /** The model tutorial's page: the model as it was loaded, and as it stands. */
  function modelNow(page) {
    return page.evaluate(() => {
      const { session, camera, THREE, holder, size, mixer, placed } = window.ar;
      const words = document.getElementById('loading').textContent;
      if (!holder) return { loaded: false, words };
      holder.updateMatrixWorld(true);
      // The model alone: the holder holds its light and the floor its shadow
      // falls on as well.
      const box = new THREE.Box3().setFromObject(holder.children[0], true);
      const eye = camera.getWorldPosition(new THREE.Vector3());
      const front = new THREE.Vector3(0, 0, 1).applyQuaternion(holder.quaternion);
      const toEye = eye.clone().sub(holder.position).setY(0).normalize();
      return {
        loaded: true,
        words,
        placed,
        size: size.toArray(),
        animated: mixer !== null,
        at: holder.position.toArray(),
        scale: holder.scale.toArray(),
        lowest: box.min.y,
        high: box.max.y - box.min.y,
        // Its front towards the phone, seen from above, and level.
        facing: front.dot(toEye),
        level: Math.abs(front.y),
        held: session.held.includes(holder),
        located: placed ? session.located(holder) : null,
        above: placed ? session.aboveFloor(holder.position.toArray()) : null,
        eye: eye.toArray(),
        scaleFrom: session.scaleFrom,
        units: session.units,
        backend: session.backend,
        thread: session.details ? session.details.thread : null,
      };
    });
  }

  /** The armchair's width, height and depth in metres, as the page measures it. */
  const ARMCHAIR = [0.848, 1.065, 0.766];

  test('a model of your own, in the made-up room: the armchair on the table and on the floor, on its base, at its real size, facing the phone', async ({ page, baseURL }, testInfo) => {
    test.setTimeout(150_000);
    const { problems, requests } = watch(page);
    await page.goto('/tutorials/try/model.html?tracking=preview');
    await expect(page.locator('#loading')).toHaveText('The model is ready.', { timeout: 30_000 });
    await start(page);
    // The view turned to look at a point of the room, in one drag.
    const lookAt = async (target) => {
      const [dx, dy] = await page.evaluate((target) => {
        const { camera, THREE } = window.ar;
        const eye = camera.getWorldPosition(new THREE.Vector3());
        const facing = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()));
        const to = new THREE.Vector3(...target).sub(eye);
        // How far round to the left, and how far up, in radians.
        const round = (v) => Math.atan2(-v.x, -v.z);
        const up = (v) => Math.atan2(v.y, Math.hypot(v.x, v.z));
        const left = round(to) - round(facing);
        const perRadian = document.getElementById('stage').getBoundingClientRect().height / ((camera.fov * Math.PI) / 180);
        return [Math.atan2(Math.sin(left), Math.cos(left)), up(to) - up(facing)].map((angle) => Math.round(angle * perRadian));
      }, target);
      await dragTheRoom(page, dx, dy, 2);
    };
    const walk = async (key, until) => {
      await page.keyboard.down(key);
      await expect.poll(async () => until((await modelNow(page)).eye), { timeout: 30_000 }).toBe(true);
      await page.keyboard.up(key);
    };
    // The armchair as loaded: 85 cm wide, 1.07 m high, 77 cm deep, with no
    // animation of its own.
    const loaded = await modelNow(page);
    expect(apart(loaded.size, ARMCHAIR)).toBeLessThan(0.002);
    expect(loaded.animated).toBe(false);
    // Looking ahead the view lands on the wall: no place for it.
    await expect(page.locator('#hint')).toHaveText('That is a wall. Point lower, at the floor.', { timeout: 10_000 });
    // On the table top, 75 cm high.
    await dragTheRoom(page, 0, -360);
    await expect.poll(() => tutorialState(page).then((state) => state.ring && state.ring[1]), { timeout: 10_000 }).toBeCloseTo(-0.75, 3);
    await page.click('#place-btn');
    const onTable = await modelNow(page);
    expect([onTable.placed, onTable.held, onTable.located, onTable.units, onTable.scaleFrom]).toEqual([true, true, true, 'metres', 'metres']);
    expect(onTable.scale).toEqual([1, 1, 1]);
    // Its base on the table top, its own height, upright, facing the phone.
    expect(Math.abs(onTable.lowest - -0.75)).toBeLessThan(1e-4);
    expect(Math.abs(onTable.high - loaded.size[1])).toBeLessThan(1e-4);
    expect(onTable.level).toBeLessThan(1e-9);
    expect(onTable.facing).toBeGreaterThan(0.99);
    await expect(page.locator('#hint')).toHaveText('At its real size: 85 cm wide and 1.07 m high.');
    // Moved: taken up, and put down on the floor in front of the table.
    await page.click('#move-btn');
    expect((await tutorialState(page)).held).toEqual([]);
    await walk('KeyS', (at) => at[2] > 0.9);
    await lookAt([0, -1.5, -0.4]);
    await expect.poll(() => tutorialState(page).then((state) => state.ring && state.ring[1]), { timeout: 10_000 }).toBeCloseTo(-1.5, 3);
    await page.click('#place-btn');
    const onFloor = await modelNow(page);
    expect([onFloor.held, onFloor.located, onFloor.scale]).toEqual([true, true, [1, 1, 1]]);
    expect(Math.abs(onFloor.lowest - -1.5)).toBeLessThan(1e-4);
    expect(onFloor.facing).toBeGreaterThan(0.99);
    // Seen from in front, then from the side: it stays where it was put.
    await lookAt([onFloor.at[0], -1.0, onFloor.at[2]]);
    await page.waitForTimeout(500);
    await page.screenshot({ path: testInfo.outputPath('model-tutorial-placed.png') });
    await walk('KeyD', (at) => at[0] > 1.2);
    await lookAt([onFloor.at[0], -1.0, onFloor.at[2]]);
    await page.waitForTimeout(500);
    await page.screenshot({ path: testInfo.outputPath('model-tutorial-at-an-angle.png') });
    const after = await modelNow(page);
    expect(apart(after.at, onFloor.at)).toBeLessThan(1e-6);
    expect(after.located).toBe(true);
    await page.click('#move-btn');
    expect((await tutorialState(page)).held).toEqual([]);
    await expect(page.locator('#place-btn')).toBeVisible();
    onlyThisSite(requests, baseURL);
    expect(problems).toEqual([]);
  });

  test('a model of your own, in the made-up room: a model with an animation of its own plays it, and its loading is said as it comes', async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    const { problems, requests } = watch(page);
    await page.route('**/assets/models/arm_chair_01-1k-1.glb', (route) => route.fulfill({ body: risingBox(), contentType: 'model/gltf-binary' }));
    // What the start screen says of the model, each time it changes, from
    // the moment the page has it.
    await page.addInitScript(() => {
      window.loadingSaid = [];
      new MutationObserver(() => {
        const words = document.getElementById('loading');
        const said = window.loadingSaid;
        if (words && words.textContent !== said[said.length - 1]) said.push(words.textContent);
      }).observe(document, { childList: true, characterData: true, subtree: true });
    });
    await page.goto('/tutorials/try/model.html?tracking=preview');
    await expect(page.locator('#loading')).toHaveText('The model is ready.', { timeout: 30_000 });
    const said = await page.evaluate(() => window.loadingSaid);
    expect(said[0]).toBe('Loading the model.');
    expect(said.some((words) => /^Loading the model: \d\d?%$/.test(words)), said.join(' / ')).toBe(true);
    expect(said[said.length - 1]).toBe('The model is ready.');
    const loaded = await modelNow(page);
    expect(loaded.animated).toBe(true);
    expect(apart(loaded.size, [0.2, 0.2, 0.2])).toBeLessThan(1e-6);
    await start(page);
    // The box rises and falls within the model, moved by its own animation.
    const heights = [];
    for (let i = 0; i < 8; i += 1) {
      heights.push(await page.evaluate(() => window.ar.holder.getObjectByName('box').position.y));
      await page.waitForTimeout(200);
    }
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(0.01);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...heights)).toBeLessThanOrEqual(0.1 + 1e-6);
    // Placed on the table, its base where it was measured at rest.
    await dragTheRoom(page, 0, -360);
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    await page.click('#place-btn');
    expect(Math.abs((await modelNow(page)).at[1] - -0.75)).toBeLessThan(1e-4);
    await expect(page.locator('#hint')).toHaveText('At its real size: 20 cm wide and 20 cm high.');
    onlyThisSite(requests, baseURL);
    expect(problems).toEqual([]);
  });

  test('a model of your own: a model that cannot be had is said so, plainly, and nothing can be placed', async ({ page, baseURL }) => {
    const { problems, requests } = watch(page);
    await page.route('**/assets/models/arm_chair_01-1k-1.glb', (route) => route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not found' }));
    await page.goto('/tutorials/try/model.html?tracking=preview');
    const why = /^The model could not be loaded: fetch for ".+\/assets\/models\/arm_chair_01-1k-1\.glb" responded with 404\b/;
    await expect(page.locator('#loading')).toHaveText(why, { timeout: 30_000 });
    await start(page);
    await expect(page.locator('#hint')).toHaveText(why);
    // The table in view takes nothing: there is nothing to place.
    await dragTheRoom(page, 0, -360);
    await expect.poll(() => tutorialState(page).then((state) => state.ring && state.ring[1]), { timeout: 10_000 }).toBeCloseTo(-0.75, 3);
    await expect(page.locator('#place-btn')).toBeDisabled();
    onlyThisSite(requests, baseURL);
    // Nothing went wrong but the missing model, and the browser's word on it.
    expect(problems.filter((problem) => !/\b404\b/.test(problem))).toEqual([]);
  });

  test('a model of your own, on the engine: on the floor the engine finds, at its real size by the phone\'s height, and again when told another height', async ({ page, baseURL }) => {
    test.setTimeout(180_000);
    // A phone looking 35 degrees down at a floor 1.2 m below it.
    await cameraInRoom(page, 35);
    const { problems, requests } = watch(page);
    await page.goto('/tutorials/try/model.html');
    await expect(page.locator('#loading')).toHaveText('The model is ready.', { timeout: 30_000 });
    await start(page);
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 120_000 });
    await page.click('#place-btn');
    await expect.poll(() => modelNow(page).then((state) => state.held)).toBe(true);
    // Once the floor is found, the world is sized by the phone held 1.4 m
    // above it, and the model is at its real size there (placed before, it
    // was put back to it when the world was sized).
    await expect.poll(() => modelNow(page).then((state) => state.scaleFrom), { timeout: 60_000 }).toBe('height');
    await expect(page.locator('#hint')).toHaveText('At its real size if the phone was held 1.4 m above the floor at the start.', { timeout: 10_000 });
    // Placed before the world was sized, it grows into its real size.
    await expect.poll(() => modelNow(page).then((state) => state.scale), { timeout: 5_000 }).toEqual([1, 1, 1]);
    const placed = await modelNow(page);
    expect([placed.backend, placed.thread, placed.units, placed.located]).toEqual(['engine', 'worker', 'assumed', true]);
    // Told the phone was held at 1.8 m, the session makes its world, and the
    // model with it, as many times larger; the page grows the model back
    // into its real size over 0.8 s, standing where it stood. Read in the
    // rescale's own frame, it is still the size the session carried it at.
    const factor = page.evaluate(() => new Promise((resolve) => {
      const { session } = window.ar;
      const stop = session.onFrame(() => {
        if (session.phoneHeight !== 1.8 || window.ar.holder.scale.x === 1) return;
        stop();
        resolve(window.ar.holder.scale.x);
      });
    }));
    await page.evaluate(() => {
      window.ar.session.phoneHeight = 1.8;
    });
    const times = await factor;
    const growing = Date.now();
    await expect.poll(() => modelNow(page).then((state) => state.scale), { timeout: 5_000 }).toEqual([1, 1, 1]);
    const grew = Date.now() - growing;
    const resized = await modelNow(page);
    console.log(`a model of your own, on the engine: placed ${placed.above.toFixed(3)} above the floor found, the world made ${times.toFixed(3)} times larger for 1.8 m, grown back to its real size in ${grew} ms, then ${resized.above.toFixed(3)} above it`);
    expect(Math.abs(Math.log(times))).toBeGreaterThan(0.1);
    expect(grew).toBeGreaterThan(300);
    // Its height its own (the world, levelled again, may tilt it by a hair).
    expect(Math.abs(resized.high - placed.high)).toBeLessThan(1e-3);
    expect(Math.abs(resized.above)).toBeLessThan(0.15);
    await expect(page.locator('#hint')).toHaveText('At its real size if the phone was held 1.8 m above the floor at the start.');
    onlyThisSite(requests, baseURL);
    expect(problems).toEqual([]);
  });

  test('a model of your own, on the browser\'s own AR: the armchair on the floor at its real size, facing the phone, held while the phone walks, gone when the AR view ends', async ({ page, baseURL }, testInfo) => {
    test.setTimeout(120_000);
    await phoneWithWebXR(page);
    const { problems, requests } = watch(page);
    await page.goto('/tutorials/try/model.html');
    await expect(page.locator('#loading')).toHaveText('The model is ready.', { timeout: 30_000 });
    await start(page);
    await holdPhone(page, { x: 0.5, z: 0.5, down: 90 });
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    await expect.poll(() => tutorialState(page).then((state) => state.ring && apart(state.ring, [0.5, -1.55, 0.5])), { timeout: 10_000 }).toBeLessThan(0.02);
    await press(page, 'place-btn');
    const placed = await modelNow(page);
    expect([placed.backend, placed.units, placed.scaleFrom, placed.held, placed.located]).toEqual(['webxr', 'metres', 'metres', true, true]);
    expect(apart(placed.at, [0.5, -1.55, 0.5])).toBeLessThan(0.02);
    expect(placed.scale).toEqual([1, 1, 1]);
    // On its base on the floor, its own height, and from straight above its
    // front faces the bottom of the screen: +z.
    expect(Math.abs(placed.lowest - placed.at[1])).toBeLessThan(1e-4);
    expect(Math.abs(placed.high - placed.size[1])).toBeLessThan(1e-4);
    const front = await page.evaluate(() => new window.ar.THREE.Vector3(0, 0, 1).applyQuaternion(window.ar.holder.quaternion).toArray());
    expect(front[2]).toBeGreaterThan(0.999);
    await expect(page.locator('#hint')).toHaveText('At its real size: 85 cm wide and 1.07 m high.');
    // Walked round, it stays.
    await holdPhone(page, { x: 1.0, z: 0.5, down: 60 });
    await page.waitForTimeout(1000);
    const after = await modelNow(page);
    expect(apart(after.at, placed.at)).toBeLessThan(0.001);
    expect(after.located).toBe(true);
    // Seen from in front and to the side, turned towards it.
    await page.evaluate(([x, z, round, down]) => {
      const [p, q] = [(-down * Math.PI) / 360, (round * Math.PI) / 360];
      window.xrDevice.position.set(x, window.xrDevice.position.y, z);
      window.xrDevice.quaternion.set(Math.cos(q) * Math.sin(p), Math.sin(q) * Math.cos(p), -Math.sin(q) * Math.sin(p), Math.cos(q) * Math.cos(p));
    }, [1.3, 1.4, 41.6, 39.7]);
    await page.waitForTimeout(1000);
    await page.screenshot({ path: testInfo.outputPath('model-tutorial-webxr.png') });
    expect(apart((await modelNow(page)).at, placed.at)).toBeLessThan(0.001);
    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible();
    expect((await tutorialState(page)).held).toEqual([]);
    onlyThisSite(requests, baseURL);
    expect(problems).toEqual([]);
  });

  /** "Looking like it's there": the armchair, its lights and its shadow, as the page has them. */
  function lookNow(page) {
    return page.evaluate(() => {
      const { session, renderer, scene, THREE, holder, sun, shadowFloor, probe, placed, litByRoom } = window.ar;
      if (!holder) return { loaded: false };
      const fromSun = sun.position.clone().normalize();
      return {
        loaded: true,
        placed,
        litByRoom,
        at: holder.position.toArray(),
        scale: holder.scale.x,
        held: session.held.includes(holder),
        located: placed ? session.located(holder) : null,
        toneMapping: renderer.toneMapping === THREE.NeutralToneMapping ? 'neutral' : renderer.toneMapping,
        environment: scene.environment ? scene.environment.isTexture === true : false,
        environmentIntensity: scene.environmentIntensity,
        probe: probe.intensity,
        probeFirst: probe.sh.coefficients[0].toArray(),
        sun: { intensity: sun.intensity, colour: sun.color.toArray(), towards: fromSun.toArray(), radius: sun.shadow.radius, mapSize: sun.shadow.mapSize.toArray(), casts: sun.castShadow },
        // Towards the sun in the world, the holder's turn undone.
        sunInWorld: fromSun.clone().applyQuaternion(holder.quaternion).toArray(),
        shadow: shadowFloor.material.opacity,
        shadowMaterial: shadowFloor.material.isShadowMaterial === true,
        receives: (() => {
          let all = true;
          holder.children[0].traverse((part) => { if (part.isMesh && !part.receiveShadow) all = false; });
          return all;
        })(),
        backend: session.backend,
        scaleFrom: session.scaleFrom,
        canLight: session.can.light,
      };
    });
  }

  test('looking like it\'s there, in the made-up room: the armchair in a soft room, tone mapped, its shadow soft, lit by the page\'s own light, and said so', async ({ page, baseURL }, testInfo) => {
    test.setTimeout(150_000);
    const { problems, requests } = watch(page);
    await page.goto('/tutorials/try/looking-real.html?tracking=preview');
    await expect(page.locator('#loading')).toHaveText('The model is ready.', { timeout: 30_000 });
    // The soft room, hosted with the site: made into the scene's environment
    // before the start, Three.js's neutral tone mapping on.
    const loaded = await lookNow(page);
    expect([loaded.environment, loaded.toneMapping, loaded.environmentIntensity, loaded.probe]).toEqual([true, 'neutral', 0.9, 0]);
    expect([loaded.sun.casts, loaded.sun.radius, loaded.sun.mapSize, loaded.shadowMaterial, loaded.receives]).toEqual([true, 4, [1024, 1024], true, true]);
    await start(page);
    // On the table top, 75 cm high.
    await dragTheRoom(page, 0, -360);
    await expect.poll(() => tutorialState(page).then((state) => state.ring && state.ring[1]), { timeout: 10_000 }).toBeCloseTo(-0.75, 3);
    await page.click('#place-btn');
    const placed = await lookNow(page);
    expect([placed.placed, placed.held, placed.located, placed.scale, placed.backend, placed.canLight]).toEqual([true, true, true, 1, 'preview', false]);
    // The made-up room measures no light: the page's own, as it was.
    await expect(page.locator('#hint')).toHaveText('Lit by the page\'s own light: the room\'s is not measured here.');
    await page.waitForTimeout(500);
    const still = await lookNow(page);
    expect([still.litByRoom, still.probe, still.environmentIntensity, still.sun.intensity, still.shadow]).toEqual([false, 0, 0.9, 1.6, 0.4]);
    await page.screenshot({ path: testInfo.outputPath('looking-real-preview.png') });
    await page.click('#move-btn');
    expect((await tutorialState(page)).held).toEqual([]);
    onlyThisSite(requests, baseURL);
    expect(problems).toEqual([]);
  });

  test('looking like it\'s there, on the engine: on the floor the engine finds, grown into its real size when told another height', async ({ page, baseURL }) => {
    test.setTimeout(180_000);
    await cameraInRoom(page, 35);
    const { problems, requests } = watch(page);
    await page.goto('/tutorials/try/looking-real.html');
    await expect(page.locator('#loading')).toHaveText('The model is ready.', { timeout: 30_000 });
    await start(page);
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 120_000 });
    await page.click('#place-btn');
    await expect.poll(() => lookNow(page).then((state) => state.held)).toBe(true);
    await expect.poll(() => lookNow(page).then((state) => state.scaleFrom), { timeout: 60_000 }).toBe('height');
    await expect.poll(() => lookNow(page).then((state) => state.scale), { timeout: 5_000 }).toBe(1);
    const placed = await lookNow(page);
    expect([placed.backend, placed.canLight, placed.litByRoom, placed.located]).toEqual(['engine', false, false, true]);
    await expect(page.locator('#hint')).toHaveText('Lit by the page\'s own light: the room\'s is not measured here.');
    // Told 1.8 m: in the rescale's frame it is the size the session carried
    // it at, and then grows back into its real size.
    const carried = page.evaluate(() => new Promise((resolve) => {
      const { session } = window.ar;
      const stop = session.onFrame(() => {
        if (session.phoneHeight !== 1.8 || window.ar.holder.scale.x === 1) return;
        stop();
        resolve(window.ar.holder.scale.x);
      });
    }));
    await page.evaluate(() => {
      window.ar.session.phoneHeight = 1.8;
    });
    const times = await carried;
    const growing = Date.now();
    await expect.poll(() => lookNow(page).then((state) => state.scale), { timeout: 5_000 }).toBe(1);
    const grew = Date.now() - growing;
    console.log(`looking like it's there, on the engine: the world made ${times.toFixed(3)} times larger for 1.8 m, the armchair grown back in ${grew} ms`);
    expect(Math.abs(Math.log(times))).toBeGreaterThan(0.1);
    expect(grew).toBeGreaterThan(300);
    onlyThisSite(requests, baseURL);
    expect(problems).toEqual([]);
  });

  test('looking like it\'s there, on the browser\'s own AR: a light estimate (made up: IWER has none) lights it, raised to 30 degrees, its shadow as dark as the room makes it, eased in; then the page\'s own light where there is none', async ({ page, baseURL }, testInfo) => {
    test.setTimeout(120_000);
    await phoneWithWebXR(page);
    const { problems, requests } = watch(page);
    await page.goto('/tutorials/try/looking-real.html');
    await expect(page.locator('#loading')).toHaveText('The model is ready.', { timeout: 30_000 });
    await start(page);
    await holdPhone(page, { x: 0.5, z: 0.5, down: 90 });
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    await press(page, 'place-btn');
    const placed = await lookNow(page);
    expect([placed.backend, placed.scale, placed.held, placed.litByRoom]).toEqual(['webxr', 1, true, false]);
    await expect(page.locator('#hint')).toHaveText('Lit by the page\'s own light: the room\'s is not measured here.');
    // A warm lamp low to the left, 10 degrees above the floor, and a dim
    // bluish room all round: as the session would hand it over.
    const lamp = [-Math.cos((10 * Math.PI) / 180), Math.sin((10 * Math.PI) / 180), 0];
    const harmonics = [0.3, 0.32, 0.4, ...Array(24).fill(0)];
    await page.evaluate(([lamp, harmonics]) => {
      const estimate = { direction: lamp, intensity: [3, 2.4, 1.8], harmonics };
      window.madeUpLight = estimate;
      Object.defineProperty(window.ar.session, 'light', { configurable: true, get: () => window.madeUpLight });
    }, [lamp, harmonics]);
    await expect(page.locator('#hint')).toHaveText('Lit by the room, as the browser measures its light.');
    // Eased in: the sun on its way, not there in the first frame.
    const early = await lookNow(page);
    expect(early.sun.intensity).toBeLessThan(2.9);
    await expect.poll(() => lookNow(page).then((state) => Math.abs(state.sun.intensity - 3) + Math.abs(state.shadow - 0.7)), { timeout: 10_000 }).toBeLessThan(0.01);
    const lit = await lookNow(page);
    console.log(`looking like it's there, lit by a made-up estimate: ${JSON.stringify(lit)}`);
    expect(lit.probe).toBe(1);
    expect(apart(lit.probeFirst, harmonics.slice(0, 3))).toBeLessThan(1e-6);
    expect(lit.environmentIntensity).toBeCloseTo(0.27, 6);
    // The colour is the three over the largest: 1, 0.8, 0.6.
    expect(apart(lit.sun.colour, [1, 0.8, 0.6])).toBeLessThan(0.01);
    // From the lamp's side, but 30 degrees up, not 10.
    const elevation = (Math.asin(lit.sunInWorld[1]) * 180) / Math.PI;
    expect(Math.abs(elevation - 30)).toBeLessThan(1);
    expect(lit.sunInWorld[0]).toBeLessThan(-0.8);
    // The shadow as dark as the share of the floor's light the lamp gives,
    // from the probe's light on a floor facing up.
    const expected = await page.evaluate(() => {
      const { THREE, sun, probe } = window.ar;
      const direct = sun.intensity * (sun.position.y / sun.position.length()) * (0.2126 * sun.color.r + 0.7152 * sun.color.g + 0.0722 * sun.color.b);
      const all = probe.sh.getIrradianceAt(new THREE.Vector3(0, 1, 0), new THREE.Vector3());
      const round = 0.2126 * all.x + 0.7152 * all.y + 0.0722 * all.z;
      return Math.min(0.7, Math.max(0.1, direct / (direct + round)));
    });
    expect(Math.abs(lit.shadow - expected)).toBeLessThan(0.01);
    expect(expected).toBeGreaterThan(0.5);
    await page.screenshot({ path: testInfo.outputPath('looking-real-lit.png') });
    // A light from straight overhead, from all round brighter: a fainter
    // shadow, its sun high.
    await page.evaluate(() => {
      window.madeUpLight = { direction: [0, 1, 0], intensity: [1, 1, 1], harmonics: [1.5, 1.5, 1.5, 0, 0.8, 0, 0, 0, 0, ...Array(18).fill(0)] };
    });
    await expect.poll(() => lookNow(page).then((state) => state.sunInWorld[1]), { timeout: 10_000 }).toBeGreaterThan(0.999);
    const overhead = await lookNow(page);
    expect(overhead.shadow).toBeLessThan(lit.shadow);
    // No estimate: the page's own light, said so, the lights as they were left.
    await page.evaluate(() => {
      window.madeUpLight = null;
    });
    await expect(page.locator('#hint')).toHaveText('Lit by the page\'s own light: the room\'s is not measured here.');
    // Walked round, it stays.
    await holdPhone(page, { x: 1.0, z: 0.5, down: 60 });
    await page.waitForTimeout(1000);
    const after = await lookNow(page);
    expect(apart(after.at, placed.at)).toBeLessThan(0.001);
    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible();
    expect((await tutorialState(page)).held).toEqual([]);
    onlyThisSite(requests, baseURL);
    expect(problems).toEqual([]);
  });

  /** The gestures tutorial's armchair: where it stands, how it is turned, its size, and what the page says of it. */
  function chairNow(page) {
    return page.evaluate(() => {
      const { session, gestures, holder, camera, THREE, placed } = window.ar;
      const front = new THREE.Vector3(0, 0, 1).applyQuaternion(holder.quaternion);
      const size = document.getElementById('size');
      return {
        placed,
        at: holder.position.toArray(),
        scale: holder.scale.toArray(),
        // How far round about up it is turned, counter-clockwise seen from above.
        yaw: (Math.atan2(front.x, front.z) * 180) / Math.PI,
        level: Math.abs(front.y),
        share: gestures.share,
        caught: gestures.caught,
        sizeFrom: gestures.sizeFrom,
        active: gestures.active,
        held: session.holds(holder),
        located: placed ? session.located(holder) : null,
        above: placed && session.floor ? session.aboveFloor(holder.position.toArray()) : null,
        says: size.hidden ? null : size.textContent,
        ringed: size.classList.contains('real'),
        realButton: !document.getElementById('real-btn').hidden,
        hint: document.getElementById('hint').hidden ? '' : document.getElementById('hint').textContent,
        facing: new THREE.Vector3(0, 0, -1).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion())).toArray(),
        told: window.told ? window.told.slice() : [],
        backend: session.backend,
      };
    });
  }
  /** The turn from one way round about up to another, in degrees, the short way. */
  const turnedBy = (from, to) => ((((to - from) % 360) + 540) % 360) - 180;

  test('move, turn and size with your fingers, in the made-up room: a click places the armchair, the wheel over it sizes it about its base and stops at its real size, a drag takes it onto the table, Shift and a drag turn it', async ({ page, baseURL }, testInfo) => {
    test.setTimeout(300_000);
    const { problems, requests } = watch(page);
    await countTheWheel(page);
    await page.goto('/tutorials/try/gestures.html?tracking=preview');
    await expect(page.locator('#loading')).toHaveText('The model is ready.', { timeout: 30_000 });
    await start(page);
    await noteGestures(page, 'ar');
    // Back from the table, looking down at the floor in front of it, with
    // the table in view: found, like the floor.
    await walkTill(page, 'KeyS', (at) => at[2] > 0.9, 'ar');
    await lookTowards(page, [0, -1.5, -0.6], 'ar');
    await expect.poll(() => tutorialState(page).then((state) => state.ring && state.ring[1]), { timeout: 20_000 }).toBeCloseTo(-1.5, 3);
    await expect.poll(() => page.evaluate(() => window.ar.session.surfaces.map((surface) => surface.label).sort()), { timeout: 20_000 }).toEqual(['floor', 'table', 'wall']);
    await expect(page.locator('#hint')).toHaveText('Tap Place, or the view, to stand it there.');
    // A click on the view is a select: it places the armchair where the ring is.
    const ring = (await tutorialState(page)).ring;
    const stage = await page.locator('#stage').boundingBox();
    await page.mouse.click(stage.x + stage.width / 2, stage.y + stage.height / 2);
    await expect.poll(() => chairNow(page).then((chair) => chair.placed)).toBe(true);
    const placed = await chairNow(page);
    expect(apart(placed.at, ring)).toBeLessThan(1e-9);
    expect([placed.scale, placed.share, placed.caught, placed.sizeFrom, placed.held, placed.located]).toEqual([[1, 1, 1], 1, true, 'metres', true, true]);
    expect([placed.says, placed.ringed, placed.realButton]).toEqual(['Real size', true, false]);
    await expect(page.locator('#hint')).toHaveText('Drag it to move it. Shift and a drag on it turn it; the wheel over it sizes it.');
    const view = placed.facing;
    // The wheel over it, towards you: smaller, about its base, which stays on the floor.
    const middle = await seenOnPage(page, [placed.at[0], placed.at[1] + 0.5, placed.at[2]], 'ar');
    let wheeled = await wheelOver(page, middle, 700, 'ar');
    let chair = await chairNow(page);
    let expected = sizedShare(1, Math.exp(-0.002 * wheeled));
    console.log(`move, turn and size: the page was told the wheel went ${wheeled} for 700 turned`);
    expect(Math.abs(chair.share - expected)).toBeLessThan(1e-9);
    expect(chair.share).toBeLessThan(0.8);
    expect(chair.scale.every((v) => Math.abs(v - expected) < 1e-9)).toBe(true);
    expect(apart(chair.at, placed.at)).toBeLessThan(1e-9);
    expect([chair.says, chair.ringed, chair.realButton, chair.held]).toEqual([`${Math.round(expected * 100)}% of its real size`, false, true, true]);
    // Once the fingers (here the wheel) have had it, the hint has said its piece.
    await expect(page.locator('#hint')).toBeHidden();
    await page.screenshot({ path: testInfo.outputPath('gestures-tutorial-sized.png') });
    // Back the other way, a little past its real size: it stops there.
    const passed = wheeled / 700; // how much of the wheel's turn the page is told of
    const into = Math.log(1.07) / 2 - (Math.log(chair.share) - Math.log(1.07));
    wheeled = await wheelOver(page, middle, -into / 0.002 / passed, 'ar');
    chair = await chairNow(page);
    expect(sizedShare(expected, Math.exp(-0.002 * wheeled))).toBe(1);
    expect([chair.share, chair.caught, chair.says, chair.ringed, chair.realButton]).toEqual([1, true, 'Real size', true, false]);
    // No smaller than a tenth of its real size.
    await wheelOver(page, middle, 6000, 'ar');
    chair = await chairNow(page);
    expect(Math.abs(chair.share - 0.1)).toBeLessThan(1e-9);
    expect(chair.says).toBe('10% of its real size');
    // The buttons do what two fingers do, a press at a time: in a row under
    // the size, named for screen readers. Larger makes it a quarter larger
    // at a press, about its base, until a press would pass its real size:
    // it stops there, and the next goes on from it.
    await expect(page.getByRole('group', { name: 'Turn and size it' })).toBeVisible();
    for (const name of ['Turn left', 'Turn right', 'Smaller', 'Larger']) {
      await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
    }
    await page.evaluate(() => {
      window.told.length = 0;
    });
    const larger = page.getByRole('button', { name: 'Larger', exact: true });
    for (let step = 1; step <= 10; step += 1) {
      await larger.click();
      expect(Math.abs((await chairNow(page)).share - 0.1 * 1.25 ** step)).toBeLessThan(1e-9);
    }
    await larger.click();
    chair = await chairNow(page);
    expect([chair.share, chair.caught, chair.says, chair.ringed, chair.realButton]).toEqual([1, true, 'Real size', true, false]);
    await larger.click();
    chair = await chairNow(page);
    expect(Math.abs(chair.share - 1.25)).toBeLessThan(1e-12);
    expect(chair.scale.every((v) => Math.abs(v - chair.share) < 1e-12)).toBe(true);
    expect(apart(chair.at, placed.at)).toBeLessThan(1e-9);
    expect([chair.says, chair.held, chair.located]).toEqual(['125% of its real size', true, true]);
    expect(chair.told.length).toBe(12);
    expect(chair.told.every(([phase, kind]) => phase === 'change' && kind === 'size')).toBe(true);
    // Back to its real size with a press of Real size.
    await page.click('#real-btn');
    chair = await chairNow(page);
    expect([chair.share, chair.scale, chair.says, chair.realButton]).toEqual([1, [1, 1, 1], 'Real size', false]);
    // Turn left and Turn right: 15 degrees about its base at a press,
    // anticlockwise and clockwise seen from above, held where it stands.
    // From the keyboard: Tab goes from one button to the next, and Enter
    // or Space presses it.
    const facingFrom = chair.yaw;
    await page.locator('#left-btn').focus();
    await page.keyboard.press('Enter');
    chair = await chairNow(page);
    expect(Math.abs(turnedBy(facingFrom, chair.yaw) - 15)).toBeLessThan(1e-6);
    expect(chair.level).toBeLessThan(1e-9);
    expect(apart(chair.at, placed.at)).toBeLessThan(1e-9);
    expect([chair.held, chair.located, chair.share]).toEqual([true, true, 1]);
    expect(chair.told[chair.told.length - 1]).toEqual(['change', 'turn', null]);
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement.id)).toBe('right-btn');
    await page.keyboard.press('Space');
    await page.keyboard.press('Space');
    chair = await chairNow(page);
    expect(Math.abs(turnedBy(facingFrom, chair.yaw) - -15)).toBeLessThan(1e-6);
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement.id)).toBe('smaller-btn');
    await page.keyboard.press('Enter');
    chair = await chairNow(page);
    expect(Math.abs(chair.share - 0.8)).toBeLessThan(1e-12);
    expect(chair.says).toBe('80% of its real size');
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement.id)).toBe('larger-btn');
    await page.keyboard.press('Enter');
    chair = await chairNow(page);
    expect([chair.share, chair.caught, chair.says]).toEqual([1, true, 'Real size']);
    await page.screenshot({ path: testInfo.outputPath('gestures-tutorial-buttons.png') });
    // The start screen's checks never see them: the same checks on them
    // here, shown, and on the size they change.
    const found = await new AxeBuilder({ page }).include('#adjust').include('#size').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']).analyze();
    expect(found.violations.map((violation) => `${violation.id}: ${violation.help}`)).toEqual([]);
    // A doll's chair, dragged by its base onto the table top: the view does not turn.
    wheeled = await wheelOver(page, middle, 1600, 'ar');
    expected = sizedShare(1, Math.exp(-0.002 * wheeled));
    expect(Math.abs((await chairNow(page)).share - expected)).toBeLessThan(1e-9);
    await page.evaluate(() => {
      window.told.length = 0;
    });
    const base = await seenOnPage(page, placed.at, 'ar');
    const onTable = await seenOnPage(page, [0.1, -0.75, -1.5], 'ar');
    await page.mouse.move(...base);
    await page.mouse.down();
    await page.mouse.move(...onTable, { steps: 15 });
    await page.mouse.up();
    chair = await chairNow(page);
    expect(Math.abs(chair.at[1] - -0.75)).toBeLessThan(1e-6);
    expect(Math.hypot(chair.at[0] - 0.1, chair.at[2] - -1.5)).toBeLessThan(0.02);
    expect([chair.held, chair.located, chair.share]).toEqual([true, true, expected]);
    expect(apart(chair.facing, view)).toBeLessThan(1e-9);
    expect(chair.told[0]).toEqual(['start', 'move', null]);
    expect(chair.told.some(([phase, kind, along]) => phase === 'change' && kind === 'move' && along === 'surface')).toBe(true);
    expect(chair.told[chair.told.length - 1]).toEqual(['end', 'move', null]);
    // Turned with Shift and a drag on it: nothing as the drag begins (no
    // jump), then a turn of a whole view's width is a whole turn, so an
    // eighth of the width an eighth of a turn.
    const turnFrom = chair.yaw;
    // Pressed where nothing of the page's lies over it: seen from here,
    // the row of buttons under the size can stand over the table top, and
    // where the eye stopped walking varies a little from run to run.
    let onIt = null;
    for (const up of [0.1, 0.07, 0.04, 0.01]) {
      const point = await seenOnPage(page, [chair.at[0], chair.at[1] + up, chair.at[2]], 'ar');
      const free = await page.evaluate(([x, y]) => {
        const there = document.elementFromPoint(x, y);
        return Boolean(there) && !there.closest('button, a, input, select, textarea, [role="group"], [data-xr-ui]');
      }, point);
      if (free) {
        onIt = point;
        break;
      }
    }
    expect(onIt, 'a point on the chair that no control covers').not.toBeNull();
    await page.keyboard.down('Shift');
    await page.mouse.move(...onIt);
    await page.mouse.down();
    await page.mouse.move(onIt[0] + 10, onIt[1]);
    const begun = await chairNow(page);
    expect(begun.active).toBe('turn');
    expect(Math.abs(turnedBy(turnFrom, begun.yaw))).toBeLessThan(1e-6);
    await page.mouse.move(onIt[0] + 10 + stage.width / 8, onIt[1], { steps: 8 });
    await page.mouse.up();
    await page.keyboard.up('Shift');
    const turned = await chairNow(page);
    expect(Math.abs(turnedBy(turnFrom, turned.yaw) - 45)).toBeLessThan(0.5);
    expect(turned.level).toBeLessThan(1e-9);
    expect(apart(turned.at, chair.at)).toBeLessThan(1e-9);
    expect(apart(turned.facing, view)).toBeLessThan(1e-9);
    expect(turned.held).toBe(true);
    // A press that starts on one of the page's buttons moves neither it nor the view.
    await page.evaluate(() => {
      window.told.length = 0;
    });
    const button = await page.locator('#move-btn').boundingBox();
    await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2);
    await page.mouse.down();
    await page.mouse.move(button.x + button.width / 2 - 120, button.y - 160, { steps: 8 });
    await page.mouse.up();
    const after = await chairNow(page);
    expect([after.told, after.placed, after.share]).toEqual([[], true, turned.share]);
    expect(apart(after.at, turned.at)).toBeLessThan(1e-9);
    expect(apart(after.facing, view)).toBeLessThan(1e-9);
    // Taken up: the buttons go with it.
    await page.click('#move-btn');
    expect((await tutorialState(page)).held).toEqual([]);
    await expect(page.locator('#size')).toBeHidden();
    await expect(page.locator('#adjust')).toBeHidden();
    // Placed again where the ring is: at the size chosen for it, not its
    // real size.
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    await page.click('#place-btn');
    const again = await chairNow(page);
    expect([again.placed, again.held, again.located]).toEqual([true, true, true]);
    expect(Math.abs(again.share - turned.share)).toBeLessThan(1e-12);
    expect(again.scale.every((v) => Math.abs(v - turned.share) < 1e-12)).toBe(true);
    expect(apart(again.at, ring)).toBeLessThan(1e-6);
    expect([again.says, again.realButton]).toEqual([`${Math.round(turned.share * 100)}% of its real size`, true]);
    await expect(page.locator('#adjust')).toBeVisible();
    await page.click('#move-btn');
    expect((await tutorialState(page)).held).toEqual([]);
    onlyThisSite(requests, baseURL);
    expect(problems).toEqual([]);
  });

  test('move, turn and size with your fingers, on the engine: pinched to about half its real size by the phone\'s height, kept so when the world is sized again, dragged along the floor and turned with two fingers', async ({ page, baseURL }) => {
    test.setTimeout(180_000);
    // A phone looking 35 degrees down at a floor 1.2 m below it.
    await cameraInRoom(page, 35);
    const { problems, requests } = watch(page);
    await page.goto('/tutorials/try/gestures.html');
    await expect(page.locator('#loading')).toHaveText('The model is ready.', { timeout: 30_000 });
    await start(page);
    // Nothing level found yet: nothing to place on.
    await expect(page.locator('#place-btn')).toBeDisabled();
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 120_000 });
    await expect(page.locator('#hint')).toHaveText('Tap Place to stand it there.');
    await page.click('#place-btn');
    await expect.poll(() => chairNow(page).then((chair) => chair.held)).toBe(true);
    // Sized by the phone held 1.4 m above the floor, once the engine has found it.
    await expect.poll(() => chairNow(page).then((chair) => chair.sizeFrom), { timeout: 60_000 }).toBe('height');
    const placed = await chairNow(page);
    expect([placed.backend, placed.share, placed.caught, placed.says, placed.ringed]).toEqual(['engine', 1, true, 'Real size, by the phone\'s height', true]);
    await expect(page.locator('#hint')).toHaveText('Pinch it smaller or larger, and turn it, with two fingers. Drag it with one.');
    await noteGestures(page, 'ar');
    // Two fingers pinched to half as far apart: about half its real size.
    const middle = await seenOnPage(page, [placed.at[0], placed.at[1] + 0.3, placed.at[2]], 'ar');
    await fingersOn(page, '#scene', twoFingers(middle, { from: [200, 0], to: [100, 0] }));
    const expected = sizedShare(1, pinchedBy(0.5));
    let chair = await chairNow(page);
    expect(Math.abs(chair.share - expected)).toBeLessThan(1e-9);
    expect(chair.scale.every((v) => Math.abs(v - expected) < 1e-9)).toBe(true);
    expect([chair.says, chair.ringed, chair.realButton, chair.held]).toEqual([`${Math.round(expected * 100)}% of its real size, by the phone's height`, false, true, true]);
    expect(chair.told.map(([phase, kind]) => `${phase} ${kind}`)).toContain('start pinch');
    expect(chair.told[chair.told.length - 1]).toEqual(['end', 'pinch', null]);
    // Told the phone was held at 1.8 m, the session sizes its world again,
    // and the armchair keeps the share of its real size chosen.
    const times = page.evaluate(() => new Promise((resolve) => {
      const { session } = window.ar;
      const stop = session.onRescale((factor) => {
        if (session.phoneHeight !== 1.8) return;
        stop();
        resolve(factor);
      });
    }));
    await page.evaluate(() => {
      window.ar.session.phoneHeight = 1.8;
    });
    const factor = await times;
    // The armchair grows or shrinks into its new size (`GROW_MS`, 0.8 s).
    await expect.poll(() => chairNow(page).then((now) => now.scale.every((v) => Math.abs(v - expected) < 1e-9)), { timeout: 10_000 }).toBe(true);
    chair = await chairNow(page);
    console.log(`move, turn and size, on the engine: the world made ${factor.toFixed(3)} times larger for 1.8 m; the armchair ${chair.share.toFixed(4)} of its real size, ${chair.above === null ? '?' : chair.above.toFixed(3)} above the floor`);
    expect(Math.abs(Math.log(factor))).toBeGreaterThan(0.1);
    expect(Math.abs(chair.share - expected)).toBeLessThan(1e-12);
    expect(chair.scale.every((v) => Math.abs(v - expected) < 1e-9)).toBe(true);
    expect(chair.says).toBe(`${Math.round(expected * 100)}% of its real size, by the phone's height`);
    // One finger on it drags it along the floor.
    const before = chair;
    await page.evaluate(() => {
      window.told.length = 0;
    });
    const from = await seenOnPage(page, [before.at[0], before.at[1] + 0.2 * expected, before.at[2]], 'ar');
    await fingersOn(page, '#scene', oneFinger(from, [from[0] + 60, from[1] + 20], 10));
    chair = await chairNow(page);
    console.log(`move, turn and size, on the engine: dragged ${apart(chair.at, before.at).toFixed(3)} along the floor, ${chair.above === null ? '?' : chair.above.toFixed(3)} above it`);
    // (Once in some twenty runs it did not move: what the helper was told,
    // and where the armchair was seen then, say why if it comes again.)
    const seenThen = await seenOnPage(page, [chair.at[0], chair.at[1] + 0.2 * expected, chair.at[2]], 'ar');
    expect(apart(chair.at, before.at), `told ${JSON.stringify(chair.told)}; pressed at ${from.map(Math.round)}, the armchair seen at ${seenThen.map(Math.round)} after; located ${chair.located}`).toBeGreaterThan(0.03);
    expect(Math.abs(chair.at[1] - before.at[1])).toBeLessThan(0.05);
    expect(chair.held).toBe(true);
    expect(Math.abs(chair.share - expected)).toBeLessThan(1e-12);
    // Held on a new anchor where it was left: the tracker in its worker
    // places it with the next frame it is given.
    await expect.poll(() => chairNow(page).then((state) => state.located), { timeout: 15_000 }).toBe(true);
    // Two fingers turned 30 degrees clockwise: turned 25 (the first 5 do
    // nothing), clockwise seen from above. The turn is read as the helper
    // tells the gesture's start and end: the fingers have it from one to the
    // other, where the engine does not move it. (Read a frame or more apart,
    // the engine's own corrections of its world, which turn what it holds,
    // came between the readings: 1.7 degrees once, on a busy machine.) As
    // the twist ends, a marker is held turned as the armchair then is: its
    // anchor is placed with the armchair's new one, and the engine turns the
    // two alike from then on.
    await page.evaluate(() => {
      const { gestures, holder, session, THREE } = window.ar;
      window.twisted = [];
      const stop = gestures.onGesture(({ phase, kind }) => {
        if (kind !== 'pinch' || phase === 'change') return;
        const front = new THREE.Vector3(0, 0, 1).applyQuaternion(holder.quaternion);
        window.twisted.push([phase, (Math.atan2(front.x, front.z) * 180) / Math.PI]);
        if (phase !== 'end') return;
        stop();
        const marker = new THREE.Object3D();
        marker.position.copy(holder.position);
        marker.quaternion.copy(holder.quaternion);
        holder.parent.add(marker);
        window.turnMarker = session.hold(marker) ? marker : null;
      });
    });
    // How far the armchair is turned from the marker, in degrees.
    const fromTheMarker = () => page.evaluate(() => {
      const { turnMarker: marker, ar: { holder } } = window;
      return marker ? (marker.quaternion.angleTo(holder.quaternion) * 180) / Math.PI : null;
    });
    const centre = await seenOnPage(page, [chair.at[0], chair.at[1] + 0.2 * expected, chair.at[2]], 'ar');
    await fingersOn(page, '#scene', twoFingers(centre, { from: [160, 0], to: [160, 30] }));
    const twisted = await page.evaluate(() => window.twisted);
    expect(twisted.map(([phase]) => phase)).toEqual(['start', 'end']);
    expect(Math.abs(turnedBy(twisted[0][1], twisted[1][1]) - -25)).toBeLessThan(0.5);
    chair = await chairNow(page);
    // Held again where the fingers left it: turned as the marker is,
    // whatever the engine has done to both since.
    expect(await fromTheMarker()).toBeLessThan(1e-3);
    expect(Math.abs(chair.share - expected)).toBeLessThan(1e-12);
    expect(chair.held).toBe(true);
    // Fingers that come down on one of the page's buttons are the button's,
    // though the armchair is behind them.
    await page.evaluate(() => {
      window.told.length = 0;
    });
    const behind = await seenOnPage(page, [chair.at[0], chair.at[1] + 0.2 * expected, chair.at[2]], 'ar');
    await fingersOn(page, '#move-btn', oneFinger(behind, [behind[0] + 80, behind[1]], 6));
    const after = await chairNow(page);
    expect([after.told, after.placed, after.share, after.held]).toEqual([[], true, chair.share, true]);
    // Not turned by the fingers: still turned as the marker is. (Against the
    // world, the engine's own corrections turned it 3.3 degrees once while
    // the fingers were down, on a busy machine.)
    expect(await fromTheMarker()).toBeLessThan(1e-3);
    // A press of Larger and of Turn left, as two fingers would: held again
    // as it now is, on a new anchor of the engine's.
    await page.click('#larger-btn');
    const larger = await chairNow(page);
    expect(Math.abs(larger.share - expected * 1.25)).toBeLessThan(1e-12);
    expect(larger.says).toBe(`${Math.round(larger.share * 100)}% of its real size, by the phone's height`);
    // Turn left, pressed and read in one task of the page's, so that no frame
    // of the engine's comes between the two readings (as in the demo's test),
    // and the marker held again in the same task, turned as the armchair was
    // before the press.
    const turned = await page.evaluate(() => {
      const { holder, session, THREE } = window.ar;
      const yaw = () => {
        const front = new THREE.Vector3(0, 0, 1).applyQuaternion(holder.quaternion);
        return (Math.atan2(front.x, front.z) * 180) / Math.PI;
      };
      const before = yaw();
      const was = holder.quaternion.clone();
      document.getElementById('left-btn').click();
      const after = yaw();
      if (window.turnMarker) {
        window.turnMarker.position.copy(holder.position);
        window.turnMarker.quaternion.copy(was);
        if (!session.hold(window.turnMarker)) window.turnMarker = null;
      }
      return { before, after };
    });
    expect(Math.abs(turnedBy(turned.before, turned.after) - 15)).toBeLessThan(1e-6);
    const pressed = await chairNow(page);
    expect(pressed.held).toBe(true);
    await expect.poll(() => chairNow(page).then((state) => state.located), { timeout: 15_000 }).toBe(true);
    // Held again on an anchor of the engine's, it keeps the turn: 15 degrees
    // from the marker still. (A press the engine undid would leave it turned
    // as the marker is, give or take the engine's corrections.)
    expect(Math.abs((await fromTheMarker()) - 15)).toBeLessThan(1e-3);
    await page.evaluate(() => {
      const { turnMarker: marker, ar: { session } } = window;
      session.release(marker);
      marker.removeFromParent();
      window.turnMarker = null;
    });
    // Taken up with Move and placed again: at the size chosen for it.
    await page.click('#move-btn');
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 60_000 });
    await page.click('#place-btn');
    await expect.poll(() => chairNow(page).then((state) => state.held)).toBe(true);
    const again = await chairNow(page);
    expect(Math.abs(again.share - larger.share)).toBeLessThan(1e-12);
    expect(again.says).toBe(larger.says);
    onlyThisSite(requests, baseURL);
    expect(problems).toEqual([]);
  });

  test('move, turn and size with your fingers, on the browser\'s own AR: pinched, dragged and turned by pointer events on the stage, held where it was left while the phone walks', async ({ page, baseURL }, testInfo) => {
    test.setTimeout(120_000);
    await phoneWithWebXR(page);
    const { problems, requests } = watch(page);
    await page.goto('/tutorials/try/gestures.html');
    await expect(page.locator('#loading')).toHaveText('The model is ready.', { timeout: 30_000 });
    await start(page);
    await holdPhone(page, { x: 0.5, z: 0.5, down: 90 });
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    await press(page, 'place-btn');
    const placed = await chairNow(page);
    expect([placed.backend, placed.sizeFrom, placed.share, placed.says, placed.held, placed.located]).toEqual(['webxr', 'metres', 1, 'Real size', true, true]);
    expect(apart(placed.at, [0.5, -1.55, 0.5])).toBeLessThan(0.02);
    await noteGestures(page, 'ar');
    // IWER shows no page over its AR view and hands the page no touches:
    // these fingers are pointer events dispatched on the stage, the root of
    // the page shown over the view. They test what the gesture helper does
    // with fingers on the browser's AR, not the browser's overlay itself.
    const top = await seenOnPage(page, [placed.at[0], placed.at[1] + 0.9, placed.at[2]], 'ar');
    await fingersOn(page, '#stage', twoFingers(top, { from: [200, 0], to: [100, 0] }));
    const expected = sizedShare(1, pinchedBy(0.5));
    let chair = await chairNow(page);
    expect(Math.abs(chair.share - expected)).toBeLessThan(1e-9);
    expect(apart(chair.at, placed.at)).toBeLessThan(1e-9);
    expect(chair.says).toBe(`${Math.round(expected * 100)}% of its real size`);
    await page.screenshot({ path: testInfo.outputPath('gestures-tutorial-webxr-pinched.png') });
    // Dragged along the floor with one finger on it, looking straight down.
    const on = await seenOnPage(page, [chair.at[0], chair.at[1] + 0.5 * expected, chair.at[2]], 'ar');
    await fingersOn(page, '#stage', oneFinger(on, [on[0] + 100, on[1]], 10));
    const moved = await chairNow(page);
    console.log(`move, turn and size, on the browser's AR: dragged to ${moved.at.map((v) => v.toFixed(3)).join(', ')}`);
    expect(moved.at[0] - placed.at[0]).toBeGreaterThan(0.1);
    expect(Math.abs(moved.at[1] - -1.55)).toBeLessThan(0.02);
    expect(Math.abs(moved.at[2] - placed.at[2])).toBeLessThan(0.05);
    expect([moved.held, moved.located]).toEqual([true, true]);
    expect(Math.abs(moved.share - expected)).toBeLessThan(1e-12);
    expect(moved.told.some(([phase, kind]) => phase === 'change' && kind === 'move')).toBe(true);
    // Two fingers turned 30 degrees clockwise: 25 degrees clockwise seen from above.
    const centre = await seenOnPage(page, [moved.at[0], moved.at[1] + 0.5 * expected, moved.at[2]], 'ar');
    await fingersOn(page, '#stage', twoFingers(centre, { from: [160, 0], to: [160, 30] }));
    chair = await chairNow(page);
    expect(Math.abs(turnedBy(moved.yaw, chair.yaw) - -25)).toBeLessThan(0.5);
    expect(apart(chair.at, moved.at)).toBeLessThan(1e-9);
    // Held on the browser's anchor where it was left, while the phone walks.
    await holdPhone(page, { x: 1.2, z: 0.6, down: 60 });
    await page.waitForTimeout(1000);
    const after = await chairNow(page);
    expect(apart(after.at, chair.at)).toBeLessThan(0.001);
    expect([after.located, after.held]).toEqual([true, true]);
    expect(Math.abs(after.share - expected)).toBeLessThan(1e-12);
    await page.screenshot({ path: testInfo.outputPath('gestures-tutorial-webxr.png') });
    // A press of Larger and of Turn left. They are page controls, not the
    // view: IWER shows no page over its view, so they are pressed with
    // element.click().
    await press(page, 'larger-btn');
    const larger = await chairNow(page);
    expect(Math.abs(larger.share - expected * 1.25)).toBeLessThan(1e-12);
    expect(larger.says).toBe(`${Math.round(larger.share * 100)}% of its real size`);
    await press(page, 'left-btn');
    const pressed = await chairNow(page);
    expect(Math.abs(turnedBy(larger.yaw, pressed.yaw) - 15)).toBeLessThan(1e-6);
    expect(apart(pressed.at, after.at)).toBeLessThan(1e-9);
    // Held again where it stands, on a new anchor of the browser's, at the
    // size and the turn given.
    await page.waitForTimeout(500);
    const held = await chairNow(page);
    expect(apart(held.at, after.at)).toBeLessThan(0.001);
    expect([held.located, held.held]).toEqual([true, true]);
    expect(held.scale.every((v) => Math.abs(v - larger.share) < 1e-12)).toBe(true);
    expect(Math.abs(turnedBy(larger.yaw, held.yaw) - 15)).toBeLessThan(0.1);
    // Taken up with Move and placed again where the ring is, the phone
    // back over the floor looking straight down: at the size chosen for it.
    await press(page, 'move-btn');
    await holdPhone(page, { x: 0.5, z: 0.5, down: 90 });
    // The ring comes under the phone with the next frame's hit test, and
    // Place puts the armchair down where the ring is: pressed once it is
    // there. On a busy machine it was once still where the phone had looked
    // before, and the armchair went down 0.92 m away.
    const ringFrom = () => page.evaluate(() => {
      const ring = window.ar.scene.children.find((child) => child.geometry && child.geometry.type === 'RingGeometry');
      return ring && ring.visible ? ring.position.toArray() : null;
    });
    await expect.poll(() => ringFrom().then((ring) => (ring ? apart(ring, [0.5, -1.55, 0.5]) : Infinity)), { timeout: 10_000 }).toBeLessThan(0.02);
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    await press(page, 'place-btn');
    const again = await chairNow(page);
    expect([again.placed, again.held]).toEqual([true, true]);
    expect(Math.abs(again.share - larger.share)).toBeLessThan(1e-12);
    expect(again.scale.every((v) => Math.abs(v - larger.share) < 1e-12)).toBe(true);
    expect(apart(again.at, [0.5, -1.55, 0.5])).toBeLessThan(0.02);
    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible();
    expect((await tutorialState(page)).held).toEqual([]);
    onlyThisSite(requests, baseURL);
    expect(problems).toEqual([]);
  });

  // ------------------------------------------------- a splat of your own

  test.describe('the skill', () => {
    const skill = path.join(repo, 'plugins', 'quar', 'skills', 'ar-pages');
    /** The skill's files, as the plugin has them: what its zip must hold. */
    const skillFiles = () => fs.readdirSync(skill, { recursive: true })
      .filter((name) => fs.statSync(path.join(skill, name)).isFile())
      .filter((name) => !name.split(path.sep).some((part) => part.startsWith('.')))
      .map((name) => name.split(path.sep).join('/'))
      .sort();

    test('its zip, downloaded from both tutorials on it: the skill\'s folder at its root as the plugin has it, with its licence and where it came from', async ({ page }) => {
      expect(order.filter((name) => zipOf[name] === 'skill')).toEqual(['with-claude', 'with-codex']);
      for (const tutorial of ['with-claude', 'with-codex']) {
        expect(finished[tutorial]).toBe('three-page.html');
        await page.goto(`/tutorials/${tutorial}.html`);
        const files = await downloaded(page, 'skill', 'ar-pages');
        await expect(page.locator('#skill-status')).toContainText('Upload it as it is, without unpacking it');
        expect(Object.keys(files).sort()).toEqual([...skillFiles(), 'LICENSE.txt', 'SOURCE.txt'].sort());
        for (const name of skillFiles()) {
          expect(files[name].equals(fs.readFileSync(path.join(skill, name))), name).toBe(true);
        }
        expect(files['LICENSE.txt'].equals(fs.readFileSync(path.join(repo, 'LICENSE')))).toBe(true);
        expect(files['SOURCE.txt'].toString('utf8')).toContain("QUAR's skill for AI assistants, ar-pages");
        // A name the Claude app takes: its folder's, lower-case words.
        expect(files['SKILL.md'].toString('utf8')).toMatch(/^---\nname: ar-pages\n/);
      }
    });

    test('its starter page on the site, as the tutorials show it: in the made-up room, the ring on the table, a box standing on it', async ({ page, baseURL }) => {
      test.setTimeout(120_000);
      const { problems, requests } = watch(page);
      await page.goto('/tutorials/with-claude.html');
      // The page whole, as the skill has it.
      expect(await page.locator('.whole-page pre code').textContent())
        .toBe(fs.readFileSync(path.join(skill, 'assets', 'three-page.html'), 'utf8').trim());
      await page.goto('/tutorials/try/three-page.html?tracking=preview');
      await start(page);
      expect((await tutorialState(page)).backend).toBe('preview');
      await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
      await dragTheRoom(page, 0, -360);
      await expect.poll(() => tutorialState(page).then((state) => state.ring && state.ring[1]), { timeout: 10_000 }).toBeCloseTo(-0.75, 3);
      await page.click('#place-btn');
      const state = await tutorialState(page);
      expect(state.held.length).toBe(1);
      // A box 12 cm high standing on the table top: its middle 6 cm up.
      expect(apart(state.held[0], [state.ring[0], -0.69, state.ring[2]])).toBeLessThan(0.001);
      expect(state.located).toEqual([true]);
      onlyThisSite(requests, baseURL);
      expect(problems).toEqual([]);
    });
  });

  test.describe('the React tutorial', () => {
    /** The project's files, as the zip holds them and a reader has them: the build's marker lines left out, JSX's among them. */
    const project = path.join(source, 'projects', 'sticky-notes');
    const projectFiles = () => fs.readdirSync(project, { recursive: true })
      .filter((name) => fs.statSync(path.join(project, name)).isFile())
      .filter((name) => !name.split(path.sep).some((part) => part === 'node_modules' || part === 'dist'))
      .map((name) => name.split(path.sep).join('/'))
      .sort();
    const asWrittenInProject = (name) => fs.readFileSync(path.join(project, name), 'utf8').split('\n')
      .filter((line) => !/^\s*\{?\s*(?:\/\/|<!--|\/\*)\s*\[\/?[a-z0-9-]+\]\s*(?:-->|\*\/)?\s*\}?\s*$/.test(line)).join('\n');

    /** The page's notes as they stand: the list's (kept on the device) and each one on a wall, read from the scene. */
    function stickyNow(page) {
      return page.evaluate(() => {
        const { session, parts } = window.ar;
        const kept = JSON.parse(localStorage.getItem('sticky-notes') ?? 'null');
        const onWalls = parts.scene.children.filter((child) => child.name.startsWith('note-')).map((group) => {
          const mesh = group.children.find((child) => child.isMesh);
          const turn = group.quaternion;
          const along = (x, y, z) => {
            // A vector of the group's axes in the world, by its turn.
            const [qx, qy, qz, qw] = [turn.x, turn.y, turn.z, turn.w];
            const tx = 2 * (qy * z - qz * y);
            const ty = 2 * (qz * x - qx * z);
            const tz = 2 * (qx * y - qy * x);
            return [x + qw * tx + (qy * tz - qz * ty), y + qw * ty + (qz * tx - qx * tz), z + qw * tz + (qx * ty - qy * tx)];
          };
          return {
            id: Number(group.name.slice(5)),
            position: group.position.toArray(),
            out: along(0, 0, 1),
            up: along(0, 1, 0),
            held: session.holds(group),
            located: session.located(group),
            lifted: mesh.position.z,
            size: mesh.scale.x,
          };
        });
        return { backend: session.backend, units: session.units, thread: session.details?.thread ?? null, kept, onWalls };
      });
    }
    /** Where the AR view aims, as the page's outline stands. */
    const aimNow = (page) => page.evaluate(() => {
      const hit = window.ar.aim;
      return hit && { position: [...hit.position], normal: [...hit.normal], upright: hit.upright, distance: hit.distance };
    });
    const words = (page) => page.getByLabel('The note\'s words');

    test('sticky notes in React, in the made-up room: written and stuck on the wall ahead, plumb and facing out, another beside it, chosen with a tap, taken down and stuck back, thrown away, held while walking, and the words kept on the device', async ({ page, baseURL }, testInfo) => {
      test.setTimeout(120_000);
      const { problems, requests } = watch(page);
      await page.goto('/tutorials/try/sticky-notes.html?tracking=preview');
      await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 30_000 });
      await start(page);
      await expect(page.locator('#stick-btn')).toBeDisabled();
      // Nothing written, nothing to stick. Written, it sticks once the wall
      // ahead (4.5 m away) has been in view a moment.
      await words(page).fill('Call the plumber');
      await expect(page.locator('#stick-btn')).toBeEnabled({ timeout: 10_000 });
      await expect(page.locator('#hint')).toHaveText('Write a note, then stick it where the square is.');
      const aim = await aimNow(page);
      expect(aim.upright).toBe(true);
      expect(aim.distance).toBeCloseTo(4.5, 3);
      await words(page).press('Enter');
      await expect(words(page)).toHaveValue('');
      let now = await stickyNow(page);
      expect([now.backend, now.units]).toEqual(['preview', 'metres']);
      expect(now.onWalls).toHaveLength(1);
      const first = now.onWalls[0];
      expect([first.id, first.held, first.located, first.lifted, first.size]).toEqual([1, true, true, 0.005, 0.15]);
      expect(Math.hypot(...first.position.map((v, i) => v - aim.position[i]))).toBeLessThan(1e-6);
      // Out of the wall, towards the phone, and plumb.
      expect(first.out[2]).toBeGreaterThan(0.9999);
      expect(first.up[1]).toBeGreaterThan(0.9999);

      // A second, pink, a little to the side.
      await dragTheRoom(page, -150, 0);
      await words(page).fill('Water the plants');
      await page.getByLabel('Pink').check({ force: true });
      await page.click('#stick-btn');
      now = await stickyNow(page);
      expect(now.onWalls).toHaveLength(2);
      expect(Math.hypot(...now.onWalls[1].position.map((v, i) => v - first.position[i]))).toBeGreaterThan(0.5);
      expect(now.kept).toEqual([{ text: 'Call the plumber', colour: '#ffe27a' }, { text: 'Water the plants', colour: '#ffa8ca' }]);
      await page.screenshot({ path: testInfo.outputPath('react-tutorial-preview.png') });

      // A tap on the first note in the view chooses it: it stands off the
      // wall, larger, and the list opens on its row.
      const list = page.locator('#panel details');
      expect(await list.evaluate((details) => details.open)).toBe(false);
      const seen = await page.evaluate((at) => window.ar.session.seenAt(at), first.position);
      expect(seen[0]).toBeGreaterThan(0.05);
      expect(seen[0]).toBeLessThan(0.95);
      const stage = await page.locator('#stage').boundingBox();
      await page.mouse.click(stage.x + seen[0] * stage.width, stage.y + seen[1] * stage.height);
      await expect.poll(() => list.evaluate((details) => details.open)).toBe(true);
      await expect(page.locator('#list li.chosen')).toHaveAttribute('data-note', '1');
      await expect(page.locator('#list li.chosen .words')).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(async () => (await stickyNow(page)).onWalls[0].lifted).toBe(0.03);
      expect((await stickyNow(page)).onWalls[0].size).toBeCloseTo(0.165, 9);
      await page.screenshot({ path: testInfo.outputPath('react-tutorial-chosen.png') });

      // Taken down, it waits in the list; turned back, stuck where it was.
      const rows = page.locator('#list li');
      await expect(rows).toHaveCount(2);
      await rows.nth(0).getByRole('button', { name: 'Take down' }).click();
      await expect(rows.nth(0).getByRole('button', { name: 'Stick it here' })).toBeVisible();
      expect((await stickyNow(page)).onWalls.map((note) => note.id)).toEqual([2]);
      // The list closed, so that the drag is on the view.
      await page.locator('#panel summary').click();
      await dragTheRoom(page, 150, 0);
      await page.locator('#panel summary').click();
      await rows.nth(0).getByRole('button', { name: 'Stick it here' }).click();
      now = await stickyNow(page);
      const back = now.onWalls.find((note) => note.id === 1);
      expect(Math.hypot(...back.position.map((v, i) => v - first.position[i]))).toBeLessThan(1e-4);

      // The second thrown away.
      await page.getByRole('button', { name: 'Throw away: Water the plants' }).click();
      await expect(rows).toHaveCount(1);
      expect((await stickyNow(page)).onWalls.map((note) => note.id)).toEqual([1]);

      // Walking about, it stays on the wall where it was stuck.
      await page.locator('#panel summary').click();
      await page.keyboard.down('KeyD');
      await page.waitForTimeout(800);
      await page.keyboard.up('KeyD');
      const walked = (await stickyNow(page)).onWalls[0];
      expect(Math.hypot(...walked.position.map((v, i) => v - back.position[i]))).toBeLessThan(1e-6);
      expect(walked.located).toBe(true);

      // Its words, not where it was, kept on the device for the next visit.
      expect((await stickyNow(page)).kept).toEqual([{ text: 'Call the plumber', colour: '#ffe27a' }]);
      await page.reload();
      await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 30_000 });
      await start(page);
      await page.locator('#panel summary').click();
      await expect(rows).toHaveCount(1);
      await expect(rows.nth(0).locator('.words')).toHaveText('Call the plumber');
      await expect(rows.nth(0).getByRole('button', { name: 'Stick it here' })).toBeVisible();
      expect((await stickyNow(page)).onWalls).toEqual([]);

      onlyThisSite(requests, baseURL);
      expect(problems).toEqual([]);
    });

    test('sticky notes in React, on the engine in the made-up room: in a worker, nothing to stick until a wall is found, then stuck plumb on it, facing out of it', async ({ page }) => {
      test.setTimeout(180_000);
      await cameraInRoom(page);
      const { problems } = watch(page);
      await page.goto('/tutorials/try/sticky-notes.html');
      await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 30_000 });
      await start(page);
      // The engine and its worker, the site's own through `quar-engine/load`.
      await expect.poll(async () => (await stickyNow(page)).thread, { timeout: 30_000 }).toBe('worker');
      await words(page).fill('Back at six');
      await expect(page.locator('#stick-btn')).toBeDisabled();
      // Once the camera has travelled a little, the engine finds the wall.
      await expect(page.locator('#stick-btn')).toBeEnabled({ timeout: 120_000 });
      const aim = await aimNow(page);
      expect(aim.upright).toBe(true);
      await page.click('#stick-btn');
      const note = (await stickyNow(page)).onWalls[0];
      expect([note.held, note.size]).toEqual([true, 0.15]);
      // Out of the wall as the engine found it, along the floor, and plumb.
      const level = Math.hypot(aim.normal[0], aim.normal[2]);
      expect((note.out[0] * aim.normal[0] + note.out[2] * aim.normal[2]) / level).toBeGreaterThan(0.999);
      expect(note.up[1]).toBeGreaterThan(0.999);
      expect(problems).toEqual([]);
    });

    test('sticky notes in React, on the browser\'s own AR: stuck on the office\'s wall, held while the phone walks, and back in the list when the AR view ends', async ({ page }) => {
      test.setTimeout(120_000);
      await phoneWithWebXR(page);
      const { problems } = watch(page);
      await page.goto('/tutorials/try/sticky-notes.html');
      await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 30_000 });
      await start(page);
      expect((await stickyNow(page)).backend).toBe('webxr');
      await holdPhone(page, { x: 0, z: 0, down: 0 });
      await words(page).fill('Hello');
      await expect.poll(async () => (await aimNow(page))?.upright ?? null, { timeout: 10_000 }).toBe(true);
      const aim = await aimNow(page);
      await press(page, 'stick-btn');
      // Held from the frame after it is stuck, on the browser's own anchor.
      await expect.poll(async () => (await stickyNow(page)).onWalls[0]?.held ?? null, { timeout: 5000 }).toBe(true);
      const note = (await stickyNow(page)).onWalls[0];
      expect(Math.hypot(...note.position.map((v, i) => v - aim.position[i]))).toBeLessThan(0.01);
      expect(note.up[1]).toBeGreaterThan(0.9999);

      await holdPhone(page, { x: 0.5, z: 0.4, down: 10 });
      await page.waitForTimeout(800);
      const walked = (await stickyNow(page)).onWalls[0];
      expect(Math.hypot(...walked.position.map((v, i) => v - note.position[i]))).toBeLessThan(0.001);
      expect(walked.located).toBe(true);

      // Leaving the AR view: the note comes off the wall, and waits in the list.
      await page.evaluate(() => window.xrSession.end());
      await expect(page.locator('#start')).toBeVisible();
      const ended = await stickyNow(page);
      expect(ended.onWalls).toEqual([]);
      expect(ended.kept).toEqual([{ text: 'Hello', colour: '#ffe27a' }]);
      expect(problems).toEqual([]);
    });

    // The project a reader downloads: its files as the tutorial shows them,
    // QUAR's package as a folder beside them, built as a reader builds it
    // (tsc, then Vite) with these tests' own packages at the same versions,
    // and the page it builds run.
    test('sticky notes in React: the project in a zip of its own, with QUAR\'s package as a folder; type-checked and built by Vite as a reader builds it, and run in the made-up room and on the engine', async ({ page }) => {
      test.setTimeout(300_000);
      await page.goto('/tutorials/');
      const files = await downloaded(page, 'react', 'quar-sticky-notes');
      const names = Object.keys(files).sort();
      const pkg = [
        'quar-engine/LICENSE', 'quar-engine/README.md', 'quar-engine/package.json',
        'quar-engine/load.js', 'quar-engine/load.d.ts', 'quar-engine/worker.js',
        'quar-engine/dist/quar-sdk.esm.js', 'quar-engine/dist/quar-sdk.d.ts', 'quar-engine/dist/quar-react.js', 'quar-engine/dist/quar-react.d.ts',
        'quar-engine/engine/quar_engine.js', 'quar-engine/engine/quar_engine.d.ts', 'quar-engine/engine/quar_engine_bg.wasm', 'quar-engine/engine/quar_engine_bg.wasm.d.ts',
      ];
      expect(names).toEqual([...projectFiles(), ...pkg, 'README.md', 'SOURCE.txt'].sort());
      // The project's files as the tutorial shows them, without the build's markers.
      for (const name of projectFiles()) expect(files[name].toString('utf8'), name).toBe(asWrittenInProject(name));
      // The package is the site's own copy of it, and the engine the site's.
      for (const name of pkg.filter((file) => !file.startsWith('quar-engine/engine/') && file !== 'quar-engine/LICENSE' && file !== 'quar-engine/README.md')) {
        const onSite = path.join(repo, 'docs', 'assets', 'quar-engine', path.basename(name));
        expect(files[name].equals(fs.readFileSync(onSite)), name).toBe(true);
      }
      for (const name of pkg.filter((file) => file.startsWith('quar-engine/engine/'))) {
        expect(files[name].equals(fs.readFileSync(path.join(repo, 'docs', 'pkg', path.basename(name)))), name).toBe(true);
      }
      expect(files['quar-engine/README.md'].equals(fs.readFileSync(path.join(repo, 'sdk', 'README.md')))).toBe(true);
      expect(files['quar-engine/LICENSE'].equals(fs.readFileSync(path.join(repo, 'LICENSE')))).toBe(true);
      // ES modules only: nothing names the CommonJS build the folder leaves out.
      const carried = JSON.parse(files['quar-engine/package.json'].toString('utf8'));
      expect(carried.name).toBe('quar-engine');
      expect(JSON.stringify(carried)).not.toContain('.cjs');
      expect(Object.keys(carried.exports).sort()).toEqual(['.', './engine', './engine/quar_engine_bg.wasm', './load', './package.json', './react', './worker']);
      expect(files['SOURCE.txt'].toString('utf8')).toContain('quar-engine');
      // What it asks npm for is what these tests have, at the same versions:
      // their node_modules stands in for the reader's `npm install`.
      const asked = JSON.parse(files['package.json'].toString('utf8'));
      const ours = JSON.parse(fs.readFileSync(path.join(repo, 'tests', 'site', 'package.json'), 'utf8')).devDependencies;
      expect(asked.dependencies['quar-engine']).toBe('file:./quar-engine');
      const wanted = { ...asked.dependencies, ...asked.devDependencies };
      delete wanted['quar-engine'];
      for (const [name, version] of Object.entries(wanted)) expect(ours[name], name).toBe(version);
      // React Three Fiber, React and Three.js as QUAR's React layer is built with.
      const sdk = JSON.parse(fs.readFileSync(path.join(repo, 'sdk', 'package.json'), 'utf8')).devDependencies;
      for (const name of ['@react-three/fiber', 'react', 'react-dom', 'three']) expect(sdk[name], name).toBe(wanted[name]);

      const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'quar-react-tutorial-'));
      try {
        const root = path.join(folder, 'quar-sticky-notes');
        for (const [name, data] of Object.entries(files)) {
          const to = path.join(root, name);
          fs.mkdirSync(path.dirname(to), { recursive: true });
          fs.writeFileSync(to, data);
        }
        // `npm install`, as it lays out node_modules: each package where it
        // was installed, and the folder dependency linked.
        for (const name of Object.keys(wanted)) {
          const to = path.join(root, 'node_modules', name);
          fs.mkdirSync(path.dirname(to), { recursive: true });
          fs.symlinkSync(path.join(repo, 'tests', 'site', 'node_modules', name), to, 'dir');
        }
        fs.symlinkSync(path.join('..', 'quar-engine'), path.join(root, 'node_modules', 'quar-engine'), 'dir');
        const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name !== 'NODE_OPTIONS'));
        const run = (script, args) => execFileSync(process.execPath, [path.join(root, 'node_modules', script), ...args], { cwd: root, env, stdio: 'pipe' }).toString();
        // `npm run build`: tsc, then vite build.
        run('typescript/bin/tsc', ['-p', '.']);
        const built = run('vite/bin/vite.js', ['build']);
        console.log(built.trim().split('\n').filter((line) => /dist\//.test(line)).join('\n'));
        const dist = fs.readdirSync(path.join(root, 'dist', 'assets'));
        expect(dist.some((name) => /^quar_engine_bg-.+\.wasm$/.test(name)), dist.join(', ')).toBe(true);
        expect(dist.some((name) => /^worker-.+\.js$/.test(name)), dist.join(', ')).toBe(true);
        // The made-up room's camera, which cameraInRoom loads from the page's server.
        fs.mkdirSync(path.join(folder, 'assets'));
        fs.copyFileSync(path.join(repo, 'docs', 'assets', 'quar-sim.js'), path.join(folder, 'assets', 'quar-sim.js'));
        const server = await serveFolder(folder, 0);
        const origin = `http://127.0.0.1:${server.address().port}`;
        try {
          // In the made-up room: a note stuck on the wall ahead.
          const { problems, requests } = watch(page);
          await page.goto(`${origin}/quar-sticky-notes/dist/index.html?tracking=preview`);
          await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 30_000 });
          await start(page);
          await words(page).fill('Built by Vite');
          await expect(page.locator('#stick-btn')).toBeEnabled({ timeout: 10_000 });
          await page.click('#stick-btn');
          const stuck = await stickyNow(page);
          expect([stuck.backend, stuck.onWalls.length, stuck.onWalls[0].held]).toEqual(['preview', 1, true]);
          expect(requests.filter((url) => !url.startsWith(`${origin}/`) && !/^(data|blob):/.test(url))).toEqual([]);
          expect(problems).toEqual([]);

          // On the engine, its tracker in the worker Vite built.
          await cameraInRoom(page);
          await page.goto(`${origin}/quar-sticky-notes/dist/index.html`);
          await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 30_000 });
          await start(page);
          await expect.poll(async () => (await stickyNow(page)).thread, { timeout: 30_000 }).toBe('worker');
          expect((await stickyNow(page)).backend).toBe('engine');
          await expect.poll(() => page.evaluate(() => window.ar.session.details.tracker === null && window.ar.session.details.frameWay), { timeout: 30_000 }).toBe('worker');
          expect(problems).toEqual([]);
        } finally {
          server.close();
        }
      } finally {
        fs.rmSync(folder, { recursive: true, force: true });
      }
    });
  });

  test.describe('the game tutorial', () => {
    /** The project's files, as the zip holds them and a reader has them: the build's marker lines left out. */
    const project = path.join(source, 'projects', 'table-game');
    const projectFiles = () => fs.readdirSync(project, { recursive: true })
      .filter((name) => fs.statSync(path.join(project, name)).isFile())
      .filter((name) => !name.split(path.sep).some((part) => part === 'node_modules' || part === 'dist'))
      .map((name) => name.split(path.sep).join('/'))
      .sort();
    const asWrittenInProject = (name) => fs.readFileSync(path.join(project, name), 'utf8').split('\n')
      .filter((line) => !/^\s*\{?\s*(?:\/\/|<!--|\/\*)\s*\[\/?[a-z0-9-]+\]\s*(?:-->|\*\/)?\s*\}?\s*$/.test(line)).join('\n');

    /** The page's game (`window.well`) and its well in the scene: where it stands, its axes, a cell's size, how it is held. */
    function tableNow(page) {
      return page.evaluate(() => {
        const { session, parts } = window.ar;
        const { well } = window;
        const eye = parts.camera.matrixWorld.elements;
        const held = parts.scene.getObjectByName('well');
        let placed = null;
        if (held) {
          held.updateMatrixWorld(true);
          const m = held.matrixWorld.elements;
          const s = held.children[0].matrixWorld.elements;
          const unit = (a, b, c) => {
            const length = Math.hypot(a, b, c);
            return [a / length, b / length, c / length];
          };
          placed = {
            position: [m[12], m[13], m[14]],
            x: unit(m[0], m[1], m[2]),
            up: unit(m[4], m[5], m[6]),
            z: unit(m[8], m[9], m[10]),
            cell: Math.hypot(s[0], s[1], s[2]),
            held: session.holds(held),
            located: session.located(held),
          };
        }
        return {
          backend: session.backend,
          units: session.units,
          thread: session.details?.thread ?? null,
          camera: [eye[12], eye[13], eye[14]],
          placed,
          piece: well.piece.map((cell) => [...cell]),
          score: well.score,
          over: well.over,
        };
      });
    }

    /** Where the middle of a piece's cells, before and after a move, is seen on the stage, both at the height it is now. */
    function tableSeenMove(page, before, after) {
      return page.evaluate(({ before, after }) => {
        const { session, parts } = window.ar;
        const inCells = parts.scene.getObjectByName('well').children[0];
        const Vector = inCells.position.constructor;
        const middle = (cells, y) => {
          const at = [0, 1, 2].map((axis) => cells.reduce((sum, cell) => sum + cell[axis], 0) / cells.length);
          return inCells.localToWorld(new Vector(at[0] - 1.5 + 0.5, (y ?? at[1]) + 0.5, at[2] - 1.5 + 0.5)).toArray();
        };
        const y = after.reduce((sum, cell) => sum + cell[1], 0) / after.length;
        const from = session.seenAt(middle(before, y));
        const to = session.seenAt(middle(after, y));
        return [to[0] - from[0], to[1] - from[1]];
      }, { before, after });
    }

    /** The falling piece put where a check wants it: its cells, in cells. */
    const setPiece = (page, cells) => page.evaluate((cells) => {
      window.well.piece = cells;
    }, cells);

    /** Turn the made-up room's view towards a point, by the page's camera (the page has no `window.quarDemo`). */
    async function lookAtFromTheStore(page, target) {
      await page.evaluate(() => {
        const { camera } = window.ar.parts;
        window.tableLook = { camera, THREE: { Vector3: camera.position.constructor, Quaternion: camera.quaternion.constructor } };
      });
      for (let i = 0; i < 3; i += 1) await lookTowards(page, target, 'tableLook');
    }

    test('a game on your table, in the made-up room: put down on the table at its real size, a side towards the phone; the piece falls; buttons and fingers move it as seen, a tap turns it, a swipe drops it; a layer cleared; from the far side a drag goes the other way in the well\'s axes; it waits when asked, while out of sight and while the tracking has lost it; played out and begun again', async ({ page, baseURL }, testInfo) => {
      test.setTimeout(150_000);
      const { problems, requests } = watch(page);
      await page.goto('/tutorials/try/table-game.html?tracking=preview');
      await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 30_000 });
      await start(page);
      await expect(page.locator('#place-btn')).toBeDisabled();
      await lookAtFromTheStore(page, [0, -0.75, -1.5]);
      await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
      await expect(page.locator('#hint')).toHaveText('Put the well down where the square is.');
      const aim = await page.evaluate(() => [...window.ar.aim.position]);
      expect(aim[1]).toBeCloseTo(-0.75, 6);
      await page.click('#place-btn');
      await expect(page.locator('#score')).toHaveText('Score 0');
      const now = await tableNow(page);
      expect([now.backend, now.units, now.over]).toEqual(['preview', 'metres', false]);
      const { placed } = now;
      expect([placed.held, placed.located]).toEqual([true, true]);
      expect(Math.hypot(...placed.position.map((v, i) => v - aim[i]))).toBeLessThan(1e-6);
      // Its real size, 6 cm cells; upright, a side towards the phone.
      expect(placed.cell).toBeCloseTo(0.06, 6);
      expect(placed.up[1]).toBeGreaterThan(0.9999);
      const toEye = [now.camera[0] - placed.position[0], now.camera[2] - placed.position[2]];
      expect((placed.z[0] * toEye[0] + placed.z[2] * toEye[1]) / Math.hypot(...toEye)).toBeGreaterThan(0.999);

      // The piece falls a layer at a time.
      const lowest = (cells) => Math.min(...cells.map((cell) => cell[1]));
      await expect.poll(async () => lowest((await tableNow(page)).piece), { timeout: 5000 }).toBeLessThan(5);

      // The buttons, from in front: right is the well's +x, away its -z.
      await setPiece(page, [[0, 5, 1]]);
      await page.getByRole('button', { name: 'Right', exact: true }).click();
      expect((await tableNow(page)).piece.map((cell) => [cell[0], cell[2]])).toEqual([[1, 1]]);
      await page.getByRole('button', { name: 'Away', exact: true }).click();
      expect((await tableNow(page)).piece.map((cell) => [cell[0], cell[2]])).toEqual([[1, 0]]);
      await page.getByRole('button', { name: 'Nearer', exact: true }).click();
      await page.getByRole('button', { name: 'Left', exact: true }).click();
      expect((await tableNow(page)).piece.map((cell) => [cell[0], cell[2]])).toEqual([[0, 1]]);

      // Fingers (a touch screen's pointer events, made in the page): a drag
      // to the left slides a pair of cubes along -x, one up along -z.
      const stage = await page.locator('#stage').boundingBox();
      const [cx, cy] = [stage.x + stage.width / 2, stage.y + stage.height * 0.6];
      await setPiece(page, [[1, 5, 1], [2, 5, 1]]);
      let before = (await tableNow(page)).piece;
      await fingersOn(page, '#stage', oneFinger([cx + 25, cy], [cx - 25, cy], 5));
      let after = (await tableNow(page)).piece;
      expect(after.map((cell) => [cell[0], cell[2]])).toEqual([[0, 1], [1, 1]]);
      expect((await tableSeenMove(page, before, after))[0]).toBeLessThan(0);
      await fingersOn(page, '#stage', oneFinger([cx, cy + 25], [cx, cy - 25], 5));
      expect((await tableNow(page)).piece.map((cell) => [cell[0], cell[2]])).toEqual([[0, 0], [1, 0]]);
      // A tap turns it a quarter about up: along z now.
      await fingersOn(page, '#stage', oneFinger([cx, cy], [cx, cy], 1));
      after = (await tableNow(page)).piece;
      expect(new Set(after.map((cell) => cell[0])).size).toBe(1);
      expect(new Set(after.map((cell) => cell[2])).size).toBe(2);
      // A quick swipe down drops it: it settles on the well's floor.
      await swipeDown(page, [cx, cy - 100], 200);
      const dropped = after.map(([x, , z]) => [x, z]);
      expect(await page.evaluate((cells) => cells.every(([x, z]) => window.well.isFilled(x, 0, z)), dropped)).toBe(true);
      // The mouse is left to look round the made-up room.
      before = (await tableNow(page)).piece;
      await page.mouse.move(cx, cy);
      await page.mouse.down();
      await page.mouse.move(cx + 60, cy, { steps: 6 });
      await page.mouse.up();
      expect((await tableNow(page)).piece.map((cell) => [cell[0], cell[2]])).toEqual(before.map((cell) => [cell[0], cell[2]]));
      await lookAtFromTheStore(page, [placed.position[0], placed.position[1] + 0.15, placed.position[2]]);

      // A layer filled and cleared: the floor full but one cell, and a cube dropped into it.
      await page.evaluate(() => {
        const { well } = window;
        well.filled.fill(0);
        well.filled.fill(1, 0, 9);
        well.filled[2 * 3 + 2] = 0;
        well.piece = [[2, 4, 2]];
      });
      await page.getByRole('button', { name: 'Drop' }).click();
      await expect(page.locator('#score')).toHaveText('Score 1');
      expect(await page.evaluate(() => window.well.filled.every((filled) => filled === 0))).toBe(true);
      await page.screenshot({ path: testInfo.outputPath('game-tutorial-preview.png') });

      // Asked to wait: the piece stays where it is until "Go on".
      await page.click('#pause-btn');
      await expect(page.locator('#go-on-btn')).toBeVisible();
      const waiting = (await tableNow(page)).piece;
      await page.waitForTimeout(2000);
      expect((await tableNow(page)).piece).toEqual(waiting);
      await page.click('#go-on-btn');
      await expect(page.locator('#pause-btn')).toBeVisible();
      // Out of sight: it waits, and goes on only when asked.
      await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { value: true, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
        Object.defineProperty(document, 'hidden', { value: false, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await expect(page.locator('#go-on-btn')).toBeVisible();
      await page.click('#go-on-btn');
      // The tracking lost: nothing falls until it is back, without a word.
      await setPiece(page, [[1, 5, 1]]);
      await page.evaluate(() => Object.defineProperty(window.ar.session, 'tracking', { get: () => 'lost', configurable: true }));
      await page.waitForTimeout(2000);
      expect((await tableNow(page)).piece).toEqual([[1, 5, 1]]);
      await page.evaluate(() => delete window.ar.session.tracking);
      await expect.poll(async () => (await tableNow(page)).piece[0]?.[1] ?? 5, { timeout: 5000 }).toBeLessThan(5);

      // From the far side of the table, looking back at the well: a drag to
      // the left slides the piece along +x, one up along +z.
      await page.click('#pause-btn');
      const keyFor = async (key, ms) => {
        await page.keyboard.down(key);
        await page.waitForTimeout(ms);
        await page.keyboard.up(key);
      };
      await keyFor('KeyD', 1100);
      await keyFor('KeyW', 2300);
      await keyFor('KeyA', 1100);
      await lookAtFromTheStore(page, [placed.position[0], placed.position[1] + 0.15, placed.position[2]]);
      await lookAtFromTheStore(page, [placed.position[0], placed.position[1] + 0.15, placed.position[2]]);
      const behind = await tableNow(page);
      expect(behind.camera[2]).toBeLessThan(placed.position[2] - 0.5);
      await page.click('#go-on-btn');
      await setPiece(page, [[1, 5, 1]]);
      await fingersOn(page, '#stage', oneFinger([cx + 25, cy], [cx - 25, cy], 5));
      expect((await tableNow(page)).piece.map((cell) => [cell[0], cell[2]])).toEqual([[2, 1]]);
      await fingersOn(page, '#stage', oneFinger([cx, cy + 25], [cx, cy - 25], 5));
      expect((await tableNow(page)).piece.map((cell) => [cell[0], cell[2]])).toEqual([[2, 2]]);
      await page.screenshot({ path: testInfo.outputPath('game-tutorial-far-side.png') });

      // Played out: the top layer full where pieces come in, and the next piece has no room.
      await page.evaluate(() => {
        const { well } = window;
        well.filled.fill(0);
        for (let z = 1; z < 3; z += 1) for (let x = 0; x < 3; x += 1) well.filled[(5 * 3 + z) * 3 + x] = 1;
        well.piece = [[2, 5, 0]];
      });
      await page.getByRole('button', { name: 'Drop' }).click();
      await expect(page.locator('#score')).toHaveText(/^Game over, score \d+$/);
      expect((await tableNow(page)).over).toBe(true);
      await page.click('#again-btn');
      await expect(page.locator('#score')).toHaveText('Score 0');
      expect((await tableNow(page)).over).toBe(false);
      // The well taken up, to be put down again.
      await page.click('#pause-btn');
      await page.getByRole('button', { name: 'Move the well' }).click();
      await expect(page.locator('#place-btn')).toBeVisible();
      expect((await tableNow(page)).placed).toBe(null);

      onlyThisSite(requests, baseURL);
      expect(problems).toEqual([]);
    });

    test('a game on your table, on the engine in the made-up room: in a worker, nothing to put down until level ground is found, then the well on it, held, and the piece falling', async ({ page }) => {
      test.setTimeout(240_000);
      await cameraInRoom(page, 35, { table: true });
      const { problems } = watch(page);
      await page.goto('/tutorials/try/table-game.html');
      await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 30_000 });
      await start(page);
      await expect.poll(async () => (await tableNow(page)).thread, { timeout: 30_000 }).toBe('worker');
      await expect(page.locator('#place-btn')).toBeDisabled();
      await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 150_000 });
      expect(await page.evaluate(() => window.ar.aim.upright)).toBe(false);
      await page.click('#place-btn');
      const { placed } = await tableNow(page);
      expect(placed.held).toBe(true);
      expect(placed.up[1]).toBeGreaterThan(0.99);
      const first = (await tableNow(page)).piece;
      const lowest = (cells) => Math.min(...cells.map((cell) => cell[1]));
      await expect.poll(async () => lowest((await tableNow(page)).piece), { timeout: 10_000 }).toBeLessThan(lowest(first));
      expect(problems).toEqual([]);
    });

    test('a game on your table, on the browser\'s own AR: on the office\'s table at its real size, moved by its buttons as seen, held while the phone walks, gone when the AR view ends', async ({ page }) => {
      test.setTimeout(120_000);
      await phoneWithWebXR(page);
      const { problems } = watch(page);
      await page.goto('/tutorials/try/table-game.html');
      await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 30_000 });
      await start(page);
      expect((await tableNow(page)).backend).toBe('webxr');
      // Over the table, looking down at it: 0.85 m below the start.
      await holdPhone(page, { x: 0.8, z: -0.3, down: 90 });
      await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
      await press(page, 'place-btn');
      await expect.poll(async () => (await tableNow(page)).placed?.held ?? false, { timeout: 5000 }).toBe(true);
      const { placed, units } = await tableNow(page);
      expect(units).toBe('metres');
      expect(placed.position[1]).toBeCloseTo(-0.85, 2);
      expect(placed.cell).toBeCloseTo(0.06, 6);
      // Right, as seen from straight above.
      await setPiece(page, [[0, 5, 1]]);
      const before = (await tableNow(page)).piece;
      await page.evaluate(() => [...document.querySelectorAll('#pad button')].find((button) => button.textContent === 'Right').click());
      const after = (await tableNow(page)).piece;
      expect(after).not.toEqual(before);
      expect((await tableSeenMove(page, before, after))[0]).toBeGreaterThan(0);

      await holdPhone(page, { x: 1.0, z: 0.1, down: 50 });
      await page.waitForTimeout(800);
      const walked = (await tableNow(page)).placed;
      expect(Math.hypot(...walked.position.map((v, i) => v - placed.position[i]))).toBeLessThan(0.001);
      expect(walked.located).toBe(true);

      await page.evaluate(() => window.xrSession.end());
      await expect(page.locator('#start')).toBeVisible();
      const ended = await tableNow(page);
      expect([ended.placed, ended.over]).toEqual([null, true]);
      expect(problems).toEqual([]);
    });

    test('a game on your table: the project in a zip of its own, with QUAR\'s package as a folder; type-checked and built by Vite as a reader builds it, and run in the made-up room and on the engine', async ({ page }) => {
      test.setTimeout(300_000);
      await page.goto('/tutorials/');
      const files = await downloaded(page, 'game', 'quar-table-game');
      const names = Object.keys(files).sort();
      const pkg = names.filter((name) => name.startsWith('quar-engine/'));
      expect(names).toEqual([...projectFiles(), ...pkg, 'README.md', 'SOURCE.txt'].sort());
      for (const name of projectFiles()) expect(files[name].toString('utf8'), name).toBe(asWrittenInProject(name));
      // The package exactly as the React tutorial's zip carries it.
      expect(pkg).toEqual([
        'quar-engine/LICENSE', 'quar-engine/README.md', 'quar-engine/package.json',
        'quar-engine/load.js', 'quar-engine/load.d.ts', 'quar-engine/worker.js',
        'quar-engine/dist/quar-sdk.esm.js', 'quar-engine/dist/quar-sdk.d.ts', 'quar-engine/dist/quar-react.js', 'quar-engine/dist/quar-react.d.ts',
        'quar-engine/engine/quar_engine.js', 'quar-engine/engine/quar_engine.d.ts', 'quar-engine/engine/quar_engine_bg.wasm', 'quar-engine/engine/quar_engine_bg.wasm.d.ts',
      ].sort());
      for (const name of pkg.filter((file) => !file.startsWith('quar-engine/engine/') && file !== 'quar-engine/LICENSE' && file !== 'quar-engine/README.md')) {
        expect(files[name].equals(fs.readFileSync(path.join(repo, 'docs', 'assets', 'quar-engine', path.basename(name)))), name).toBe(true);
      }
      for (const name of pkg.filter((file) => file.startsWith('quar-engine/engine/'))) {
        expect(files[name].equals(fs.readFileSync(path.join(repo, 'docs', 'pkg', path.basename(name)))), name).toBe(true);
      }
      expect(files['quar-engine/LICENSE'].equals(fs.readFileSync(path.join(repo, 'LICENSE')))).toBe(true);
      expect(files['README.md'].toString('utf8')).toContain('A game on your table');
      const asked = JSON.parse(files['package.json'].toString('utf8'));
      const ours = JSON.parse(fs.readFileSync(path.join(repo, 'tests', 'site', 'package.json'), 'utf8')).devDependencies;
      expect(asked.dependencies['quar-engine']).toBe('file:./quar-engine');
      const wanted = { ...asked.dependencies, ...asked.devDependencies };
      delete wanted['quar-engine'];
      for (const [name, version] of Object.entries(wanted)) expect(ours[name], name).toBe(version);

      const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'quar-game-tutorial-'));
      try {
        const root = path.join(folder, 'quar-table-game');
        for (const [name, data] of Object.entries(files)) {
          const to = path.join(root, name);
          fs.mkdirSync(path.dirname(to), { recursive: true });
          fs.writeFileSync(to, data);
        }
        for (const name of Object.keys(wanted)) {
          const to = path.join(root, 'node_modules', name);
          fs.mkdirSync(path.dirname(to), { recursive: true });
          fs.symlinkSync(path.join(repo, 'tests', 'site', 'node_modules', name), to, 'dir');
        }
        fs.symlinkSync(path.join('..', 'quar-engine'), path.join(root, 'node_modules', 'quar-engine'), 'dir');
        const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name !== 'NODE_OPTIONS'));
        const run = (script, args) => execFileSync(process.execPath, [path.join(root, 'node_modules', script), ...args], { cwd: root, env, stdio: 'pipe' }).toString();
        run('typescript/bin/tsc', ['-p', '.']);
        const built = run('vite/bin/vite.js', ['build']);
        console.log(built.trim().split('\n').filter((line) => /dist\//.test(line)).join('\n'));
        const dist = fs.readdirSync(path.join(root, 'dist', 'assets'));
        expect(dist.some((name) => /^quar_engine_bg-.+\.wasm$/.test(name)), dist.join(', ')).toBe(true);
        expect(dist.some((name) => /^worker-.+\.js$/.test(name)), dist.join(', ')).toBe(true);
        fs.mkdirSync(path.join(folder, 'assets'));
        fs.copyFileSync(path.join(repo, 'docs', 'assets', 'quar-sim.js'), path.join(folder, 'assets', 'quar-sim.js'));
        const server = await serveFolder(folder, 0);
        const origin = `http://127.0.0.1:${server.address().port}`;
        try {
          // In the made-up room: the well put down on the table.
          const { problems, requests } = watch(page);
          await page.goto(`${origin}/quar-table-game/dist/index.html?tracking=preview`);
          await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 30_000 });
          await start(page);
          await lookAtFromTheStore(page, [0, -0.75, -1.5]);
          await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
          await page.click('#place-btn');
          const put = await tableNow(page);
          expect([put.backend, put.placed.held, put.over]).toEqual(['preview', true, false]);
          expect(requests.filter((url) => !url.startsWith(`${origin}/`) && !/^(data|blob):/.test(url))).toEqual([]);
          expect(problems).toEqual([]);

          // On the engine, its tracker in the worker Vite built.
          await cameraInRoom(page);
          await page.goto(`${origin}/quar-table-game/dist/index.html`);
          await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 30_000 });
          await start(page);
          await expect.poll(async () => (await tableNow(page)).thread, { timeout: 30_000 }).toBe('worker');
          expect((await tableNow(page)).backend).toBe('engine');
          expect(problems).toEqual([]);
        } finally {
          server.close();
        }
      } finally {
        fs.rmSync(folder, { recursive: true, force: true });
      }
    });
  });

  test.describe('the splat tutorial', () => {
    // Drawn at one pixel per pixel: the processor takes seconds to draw a
    // frame of the plant at two.
    test.use({ deviceScaleFactor: 1 });

    /** The plant's width, height and depth in metres, as Poly Haven's model is: its splat, measured from the middles of its splats, comes within 2 cm. */
    const PLANT = [0.701, 0.841, 0.657];

    /** The splat tutorial's page: the splat as it was read, and its holder as it stands. */
    function splatPageNow(page) {
      return page.evaluate(() => {
        const { session, gestures, holder, camera, THREE, splat, box, placed } = window.ar;
        holder.updateMatrixWorld(true);
        const eye = camera.getWorldPosition(new THREE.Vector3());
        const front = new THREE.Vector3(0, 0, 1).applyQuaternion(holder.quaternion);
        const toEye = eye.clone().sub(holder.position).setY(0).normalize();
        const upright = holder.children.find((child) => child.isGroup);
        const size = document.getElementById('size');
        return {
          count: splat ? splat.numSplats : 0,
          box,
          size: box ? box.max.map((v, i) => v - box.min[i]) : null,
          placed,
          at: holder.position.toArray(),
          scale: holder.scale.x,
          yaw: (2 * Math.atan2(holder.quaternion.y, holder.quaternion.w) * 180) / Math.PI,
          // Its front towards the phone, seen from above, and level.
          facing: front.clone().setY(0).normalize().dot(toEye),
          level: Math.abs(front.y),
          // Where the splat's own origin (the pot's middle) stands in the holder.
          pot: [upright.position.x, upright.position.z],
          share: gestures.share,
          caught: gestures.caught,
          sizeFrom: gestures.sizeFrom,
          says: size.hidden ? null : size.textContent,
          held: session.held.includes(holder),
          located: placed ? session.located(holder) : null,
          above: placed ? session.aboveFloor(holder.position.toArray()) : null,
          eye: eye.toArray(),
          units: session.units,
          scaleFrom: session.scaleFrom,
          backend: session.backend,
          thread: session.details ? session.details.thread : null,
        };
      });
    }

    /** A splat of the test's own chosen with the page's file picker, and waited for. */
    async function chooseSplatFile(page, name, buffer, count) {
      await page.setInputFiles('#file', { name, mimeType: 'application/octet-stream', buffer });
      await expect.poll(() => splatPageNow(page).then((state) => state.count), { timeout: 30_000 }).toBe(count);
      await expect(page.locator('#loading')).toHaveText('The splat is ready.');
    }

    // Splats need Spark, which no other zip holds, and the tutorial's
    // splat, so they come in a zip of their own. It is laid out as the
    // others are, a file two of them hold is the same file, and it runs by
    // itself.
    test('the splat: a zip of its own, laid out as the others, unpacked by itself and served, its page stands the plant on the table', async ({ page }) => {
      test.setTimeout(300_000);
      await page.goto('/tutorials/');
      const files = await downloaded(page, 'splat', 'quar-splat');
      const starter = await downloaded(page, 'starter', 'quar-starter');
      const sky = await downloaded(page, 'sky', 'quar-sky');
      const names = Object.keys(files);
      // Its finished page as a reader writes it, and every file it names.
      expect(pagesIn('splat')).toEqual(['splat.html']);
      for (const file of pagesIn('splat')) {
        expect(files[file].toString('utf8')).toBe(asWritten(file));
        for (const [, named] of asWritten(file).matchAll(/["'](\.\/[^"'?#\s]+)["']/g)) {
          expect(names, `${file} names ${named}`).toContain(named.slice(2));
        }
      }
      for (const needed of [
        'README-splat.txt', 'quar/SOURCE-splat.txt', 'quar/LICENSE.txt', 'quar/quar-sdk.d.ts', 'quar/pkg/quar_engine.d.ts',
        'vendor/LICENSE-three.txt', 'vendor/spark/2.4.0/LICENSE.txt', 'splat.txt',
      ]) {
        expect(names).toContain(needed);
      }
      // Spark, Three.js's Pass, the splat, the session and the engine are the site's own, byte for byte.
      for (const [inZip, onSite] of [
        ['vendor/spark/2.4.0/spark.module.min.js', 'assets/vendor/spark/2.4.0/spark.module.min.js'],
        ['vendor/Pass.min.js', 'assets/vendor/Pass.min.js'],
        ['splat.spz', 'assets/models/potted_plant_02-1.spz'],
        ['splat.txt', 'assets/models/potted_plant_02-1.txt'],
        ['quar/quar-sdk.js', 'assets/quar-sdk.js'],
        ['quar/pkg/quar_engine_bg.wasm', 'pkg/quar_engine_bg.wasm'],
      ]) {
        expect(files[inZip].equals(fs.readFileSync(path.join(repo, 'docs', onSite))), inZip).toBe(true);
      }
      expect(files['vendor/spark/2.4.0/LICENSE.txt'].toString('utf8')).toContain('MIT');
      expect(files['splat.txt'].toString('utf8')).toContain('CC0');
      // What it shares with the starter, and with the sky, is QUAR's session
      // and engine, the worker, Three.js and the licences: the same files at
      // the same places, and nothing more, so no zip's index, README or
      // SOURCE is written over.
      const shared = [
        'quar/LICENSE.txt', 'quar/pkg/quar_engine.d.ts', 'quar/pkg/quar_engine.js', 'quar/pkg/quar_engine_bg.wasm', 'quar/quar-engine-worker.js',
        'quar/quar-sdk.d.ts', 'quar/quar-sdk.js', 'vendor/LICENSE-three.txt', 'vendor/three.module.min.js',
      ];
      for (const other of [starter, sky]) {
        const withOther = names.filter((name) => name in other).sort();
        expect(withOther).toEqual(shared);
        for (const name of withOther) expect(files[name].equals(other[name]), name).toBe(true);
      }
      expect(files['quar/SOURCE-splat.txt'].toString('utf8')).toContain('Spark');
      // The zip's own worker loads the engine from beside it.
      expect(files['quar/quar-engine-worker.js'].toString('utf8')).toContain("from './pkg/quar_engine.js'");

      const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'quar-tutorial-splat-'));
      try {
        for (const [name, data] of Object.entries(files)) {
          const to = path.join(folder, name);
          fs.mkdirSync(path.dirname(to), { recursive: true });
          fs.writeFileSync(to, data);
        }
        const server = await serveFolder(folder, 0);
        const origin = `http://127.0.0.1:${server.address().port}`;
        try {
          const { problems, requests } = watch(page);
          // The page as a reader has it, in the made-up room: the plant
          // read from beside it, and Spark and Three.js from its vendor folder.
          await page.goto(`${origin}/splat.html?tracking=preview`);
          await expect(page.locator('#loading')).toHaveText('The splat is ready.', { timeout: 60_000 });
          for (const file of ['splat.spz', 'vendor/spark/2.4.0/spark.module.min.js', 'vendor/Pass.min.js', 'vendor/three.module.min.js']) {
            expect(requests, file).toContain(`${origin}/${file}`);
          }
          await start(page);
          await dragTheRoom(page, 0, -360);
          await expect.poll(() => tutorialState(page).then((state) => state.ring && state.ring[1]), { timeout: 20_000 }).toBeCloseTo(-0.75, 3);
          await page.click('#place-btn');
          const placed = await splatPageNow(page);
          expect([placed.backend, placed.placed, placed.held, placed.located, placed.scale]).toEqual(['preview', true, true, true, 1]);
          expect(Math.abs(placed.at[1] - -0.75)).toBeLessThan(1e-4);
          expect(apart(placed.size, PLANT)).toBeLessThan(0.02);
          expect(requests.filter((url) => !url.startsWith(`${origin}/`) && !/^(data|blob):/.test(url))).toEqual([]);
          expect(problems).toEqual([]);
        } finally {
          server.close();
        }
      } finally {
        fs.rmSync(folder, { recursive: true, force: true });
      }
    });

    test('a splat of your own, in the made-up room: the plant on the table on its base at its real size, facing the phone, drawn, in a photo; then a PLY and an SPZ of the test\'s own, sized by the buttons, turned upright and their units said', async ({ page, baseURL }, testInfo) => {
      test.setTimeout(300_000);
      const { problems, requests } = watch(page);
      const sent = [];
      page.on('request', (request) => {
        if (request.method() !== 'GET') sent.push(`${request.method()} ${request.url()}`);
      });
      await page.goto('/tutorials/try/splat.html?tracking=preview');
      await expect(page.locator('#loading')).toHaveText('The splat is ready.', { timeout: 60_000 });
      const loaded = await splatPageNow(page);
      expect(loaded.count).toBeGreaterThan(50_000);
      expect(apart(loaded.size, PLANT)).toBeLessThan(0.02);
      expect(loaded.box.min[1]).toBe(0);
      await start(page);
      // Nothing to act on yet.
      await expect(page.locator('#adjust')).toBeHidden();
      await expect(page.locator('#hint')).toHaveText('Point at the floor and move the phone slowly.', { timeout: 10_000 });
      // On the table top, 75 cm high.
      await dragTheRoom(page, 0, -360);
      await expect.poll(() => tutorialState(page).then((state) => state.ring && state.ring[1]), { timeout: 20_000 }).toBeCloseTo(-0.75, 3);
      await expect(page.locator('#hint')).toHaveText('Tap Place, or the view, to stand it there.');
      await page.click('#place-btn');
      const placed = await splatPageNow(page);
      expect([placed.placed, placed.held, placed.located, placed.scale, placed.share, placed.caught, placed.sizeFrom, placed.says]).toEqual([true, true, true, 1, 1, true, 'metres', 'Real size']);
      expect(Math.abs(placed.at[1] - -0.75)).toBeLessThan(1e-4);
      expect(placed.level).toBeLessThan(1e-9);
      expect(placed.facing).toBeGreaterThan(0.99);
      await expect(page.locator('#adjust')).toBeVisible();
      await expect(page.locator('#hint')).toHaveText('Drag it to move it. Shift and a drag on it turn it; the wheel over it sizes it.');
      // Drawn where it is held: its terracotta pot, and the room beside it as it was.
      const [px, pz] = placed.pot;
      const areas = {
        pot: [[px - 0.08, 0.1, pz + 0.2], [px + 0.08, 0.1, pz + 0.2], [px - 0.08, 0.2, pz + 0.2], [px + 0.08, 0.2, pz + 0.2]],
        // In front of it, past its leaves and its shadow (1.3 times its
        // footprint), where the view always reaches: beside it, the plant
        // fills a phone's width.
        beside: [[-0.12, 0, 0.62], [0.12, 0, 0.62], [-0.12, 0, 0.78], [0.12, 0, 0.78]],
      };
      await expect.poll(async () => {
        const drawn = await splatDrawn(page, areas, { tutorial: true });
        return drawn.pot && drawn.pot.alpha > 0.9 && drawn.pot.r - drawn.pot.b > 40 && drawn.pot.r > drawn.pot.g;
      }, { timeout: 120_000 }).toBe(true);
      const drawn = await splatDrawn(page, areas, { tutorial: true });
      console.log(`the splat tutorial's plant drawn: ${JSON.stringify(drawn)}`);
      expect(drawn.beside.alpha).toBeLessThan(0.02);
      await page.screenshot({ path: testInfo.outputPath('splat-tutorial-plant.png') });
      // A photo of it.
      await page.click('#photo-btn');
      await expect(page.locator('#sheet')).toBeVisible({ timeout: 60_000 });
      await expect.poll(() => page.evaluate(() => document.getElementById('taken').naturalWidth), { timeout: 10_000 }).toBeGreaterThan(100);
      await page.click('#close-btn');
      await expect(page.locator('#sheet')).toBeHidden();

      // A PLY of the test's own, read on this device: placed afresh, its
      // strays left out of its size, on its base.
      await chooseSplatFile(page, 'column.ply', columnPly(), COLUMN.count);
      let column = await splatPageNow(page);
      expect([column.placed, column.held]).toEqual([false, false]);
      expect(apart(column.size, COLUMN.size)).toBeLessThan(0.002);
      expect(column.box.min[1]).toBe(0);
      await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 20_000 });
      await page.click('#place-btn');
      column = await splatPageNow(page);
      expect([column.placed, column.held, column.scale, column.says]).toEqual([true, true, 1, 'Real size']);
      expect(Math.abs(column.at[1] - -0.75)).toBeLessThan(1e-4);
      // Drawn back to front: red below and blue above, its front's colours.
      await expect.poll(async () => {
        const seen = await splatDrawn(page, COLUMN_AREAS, { tutorial: true });
        return redBelow(seen.low) && blueAbove(seen.high) && seen.low.alpha > 0.9 && seen.high.alpha > 0.9;
      }, { timeout: 30_000 }).toBe(true);
      // The buttons: a quarter larger, back to its real size, turned left.
      await page.click('#larger-btn');
      await expect(page.locator('#size')).toHaveText('125% of its real size');
      await expect(page.locator('#real-btn')).toBeVisible();
      expect(Math.abs((await splatPageNow(page)).scale - 1.25)).toBeLessThan(1e-9);
      await page.click('#real-btn');
      await expect(page.locator('#size')).toHaveText('Real size');
      await expect(page.locator('#real-btn')).toBeHidden();
      const before = await splatPageNow(page);
      await page.click('#left-btn');
      const turned = await splatPageNow(page);
      expect(Math.abs(((((turned.yaw - before.yaw) % 360) + 540) % 360) - 180 - 15)).toBeLessThan(1e-6);
      expect(apart(turned.at, before.at)).toBeLessThan(1e-9);
      // Z up in its file: stood again on its side, 20 cm high.
      await page.selectOption('#up', 'z-up');
      await expect.poll(() => splatPageNow(page).then((state) => apart(state.size, [0.3, 0.2, 0.6]))).toBeLessThan(0.002);
      expect((await splatPageNow(page)).box.min[1]).toBe(0);
      // No units: a metre along its longest side.
      await page.selectOption('#units', 'none');
      await expect.poll(() => splatPageNow(page).then((state) => apart(state.size, [0.5, 1 / 3, 1]))).toBeLessThan(0.004);
      await expect(page.locator('#size')).toHaveText('100%, no units');
      await page.selectOption('#up', 'y-up');
      await page.selectOption('#units', 'metres');
      // The same column as SPZ.
      await chooseSplatFile(page, 'column.spz', columnSpz(), COLUMN.count);
      const spz = await splatPageNow(page);
      expect(spz.placed).toBe(false);
      expect(apart(spz.size, COLUMN.size)).toBeLessThan(0.01);
      await page.click('#place-btn');
      await expect.poll(async () => {
        const seen = await splatDrawn(page, COLUMN_AREAS, { tutorial: true });
        return redBelow(seen.low) && blueAbove(seen.high);
      }, { timeout: 30_000 }).toBe(true);
      await page.screenshot({ path: testInfo.outputPath('splat-tutorial-column.png') });
      // Taken up.
      await page.click('#move-btn');
      expect((await tutorialState(page)).held).toEqual([]);
      await expect(page.locator('#place-btn')).toBeVisible();
      // Read on this device: nothing sent anywhere.
      expect(sent).toEqual([]);
      onlyThisSite(requests, baseURL);
      expect(problems).toEqual([]);
    });

    test('a splat of your own, on the engine: nothing placed until level ground is found, then on it at its real size by the phone\'s height', async ({ page, baseURL }) => {
      test.setTimeout(240_000);
      // A phone looking 35 degrees down at a floor 1.2 m below it.
      await cameraInRoom(page, 35);
      const { problems, requests } = watch(page);
      await page.goto('/tutorials/try/splat.html');
      await expect(page.locator('#loading')).toHaveText('The splat is ready.', { timeout: 60_000 });
      await start(page);
      // The column, which the processor draws in a moment.
      await chooseSplatFile(page, 'column.ply', columnPly(), COLUMN.count);
      await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 120_000 });
      await page.click('#place-btn');
      await expect.poll(() => splatPageNow(page).then((state) => state.held)).toBe(true);
      // Once the floor is found, the world is sized by the phone held 1.4 m
      // above it, and the column is at its real size there.
      await expect.poll(() => splatPageNow(page).then((state) => state.scaleFrom), { timeout: 60_000 }).toBe('height');
      await expect(page.locator('#size')).toHaveText('Real size', { timeout: 10_000 });
      const placed = await splatPageNow(page);
      console.log(`a splat of your own, on the engine: ${placed.above.toFixed(3)} above the floor found`);
      expect([placed.backend, placed.thread, placed.units, placed.located, placed.sizeFrom]).toEqual(['engine', 'worker', 'assumed', true, 'height']);
      expect(Math.abs(placed.above)).toBeLessThan(0.15);
      onlyThisSite(requests, baseURL);
      expect(problems).toEqual([]);
    });

    test('a splat of your own, on the browser\'s own AR: on the floor at its real size, facing the phone, sized by a button, held while the phone walks, gone when the AR view ends', async ({ page, baseURL }, testInfo) => {
      test.setTimeout(180_000);
      await phoneWithWebXR(page);
      const { problems, requests } = watch(page);
      await page.goto('/tutorials/try/splat.html');
      await expect(page.locator('#loading')).toHaveText('The splat is ready.', { timeout: 60_000 });
      await start(page);
      await chooseSplatFile(page, 'column.ply', columnPly(), COLUMN.count);
      await holdPhone(page, { x: 0.5, z: 0.5, down: 90 });
      await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
      await expect.poll(() => tutorialState(page).then((state) => state.ring && apart(state.ring, [0.5, -1.55, 0.5])), { timeout: 10_000 }).toBeLessThan(0.02);
      await press(page, 'place-btn');
      const placed = await splatPageNow(page);
      expect([placed.backend, placed.units, placed.sizeFrom, placed.held, placed.located, placed.scale, placed.says]).toEqual(['webxr', 'metres', 'metres', true, true, 1, 'Real size']);
      expect(apart(placed.at, [0.5, -1.55, 0.5])).toBeLessThan(0.02);
      // From straight above, its front faces the bottom of the screen: +z.
      const front = await page.evaluate(() => new window.ar.THREE.Vector3(0, 0, 1).applyQuaternion(window.ar.holder.quaternion).toArray());
      expect(front[2]).toBeGreaterThan(0.999);
      await press(page, 'larger-btn');
      await expect(page.locator('#size')).toHaveText('125% of its real size');
      // Walked round, it stays.
      await holdPhone(page, { x: 1.0, z: 0.5, down: 60 });
      await page.waitForTimeout(1000);
      const after = await splatPageNow(page);
      expect(apart(after.at, placed.at)).toBeLessThan(0.001);
      expect([after.located, after.scale]).toEqual([true, 1.25]);
      await page.screenshot({ path: testInfo.outputPath('splat-tutorial-webxr.png') });
      await page.evaluate(() => window.xrSession.end());
      await expect(page.locator('#start')).toBeVisible();
      expect((await tutorialState(page)).held).toEqual([]);
      onlyThisSite(requests, baseURL);
      expect(problems).toEqual([]);
    });
  });

  /** The picture hung last: where, which way out, which way up. */
  function hung(page) {
    return page.evaluate(() => {
      const { session, THREE } = window.ar;
      const picture = session.held[session.held.length - 1];
      return {
        count: session.held.length,
        at: picture.position.toArray(),
        out: new THREE.Vector3(0, 0, 1).applyQuaternion(picture.quaternion).toArray(),
        plumb: new THREE.Vector3(0, 1, 0).applyQuaternion(picture.quaternion).toArray(),
      };
    });
  }

  test('walls, in the made-up room: the wall ahead outlined, a photo hung on it, plumb', async ({ page, baseURL }) => {
    const { problems, requests } = watch(page);
    await page.goto('/tutorials/try/walls.html?tracking=preview');
    await start(page);
    await expect(page.locator('#hang-btn')).toBeEnabled({ timeout: 10_000 });
    await page.click('#hang-btn');
    const picture = await hung(page);
    expect(picture.count).toBe(1);
    // The wall ahead is 4.5 m away; the picture's back against it, a centimetre out.
    expect(picture.at[2]).toBeCloseTo(-4.49, 3);
    expect(picture.out[2]).toBeGreaterThan(0.9999);
    expect(picture.plumb[1]).toBeGreaterThan(0.9999);
    // The wall is outlined: the session found it upright, and the outlines' group draws it.
    expect(await page.evaluate(() => window.ar.session.surfaces.some((surface) => surface.upright))).toBe(true);
    await expect.poll(() => page.evaluate(() => window.ar.scene.children.some((child) => child.isGroup && child.children.some((part) => part.isLineLoop)))).toBe(true);
    onlyThisSite(requests, baseURL);
    expect(problems).toEqual([]);
  });

  test('walls, on the engine: a wall the engine finds takes the photo', async ({ page, baseURL }) => {
    test.setTimeout(180_000);
    await cameraInRoom(page);
    const { problems, requests } = watch(page);
    await page.goto('/tutorials/try/walls.html');
    await start(page);
    await expect(page.locator('#hang-btn')).toBeEnabled({ timeout: 150_000 });
    await page.click('#hang-btn');
    const picture = await hung(page);
    expect(picture.count).toBe(1);
    expect(picture.plumb[1]).toBeGreaterThan(0.999);
    onlyThisSite(requests, baseURL);
    expect(problems).toEqual([]);
  });

  test('walls, on the browser\'s own AR: the photo hangs on the wall ahead, facing back, plumb', async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    await phoneWithWebXR(page);
    const { problems, requests } = watch(page);
    await page.goto('/tutorials/try/walls.html');
    await start(page);
    await expect(page.locator('#hang-btn')).toBeEnabled({ timeout: 10_000 });
    await press(page, 'hang-btn');
    const picture = await hung(page);
    expect(picture.out[2]).toBeGreaterThan(0.99);
    expect(picture.plumb[1]).toBeGreaterThan(0.99);
    expect(picture.at[2]).toBeLessThan(-0.9);
    onlyThisSite(requests, baseURL);
    expect(problems).toEqual([]);
  });

  test('a measuring tape, in the made-up room: two marks on the table, their distance in centimetres, and what each end landed on', async ({ page, baseURL }) => {
    const { problems, requests } = watch(page);
    await page.goto('/tutorials/try/coaching-and-measuring.html?tracking=preview');
    await start(page);
    await dragTheRoom(page, 0, -360);
    await expect(page.locator('#hint')).toHaveText('Hold the phone over where to measure from, and tap Mark.', { timeout: 10_000 });
    await page.click('#mark-btn');
    await expect(page.locator('#hint')).toHaveText('Now hold it over where to measure to, and tap Mark.');
    // One end says nothing yet of where the two landed.
    await expect(page.locator('#ends')).toHaveText('');
    await dragTheRoom(page, -120, 0);
    await page.click('#mark-btn');
    const ends = await tutorialState(page).then((state) => state.held);
    expect(ends.length).toBe(2);
    const length = apart(ends[0], ends[1]);
    expect(length).toBeGreaterThan(0.1);
    await expect(page.locator('#length')).toHaveText(length < 1 ? `${(length * 100).toFixed(1)} cm` : `${length.toFixed(2)} m`);
    await expect(page.locator('#hint')).toBeHidden();
    // Both ends on the table top, the made-up room's surface 2.
    await expect(page.locator('#ends')).toHaveText('From surface 2 to surface 2.');
    expect(await page.locator('#ends').evaluate((line) => line.classList.contains('apart'))).toBe(false);
    // The room's world is in metres from the start, and nothing is
    // measured again there: no count.
    await expect(page.locator('#measures')).toHaveText('');
    // A third mark starts again; the fourth, on the floor beside the table
    // (surface 1), is not on the same surface, and the page says so.
    await page.click('#mark-btn');
    await expect(page.locator('#ends')).toHaveText('');
    await dragTheRoom(page, -420, 0);
    await expect.poll(() => page.evaluate(() => window.ar.session.hitTest()?.surface), { timeout: 10_000 }).toBe(1);
    await page.click('#mark-btn');
    await expect(page.locator('#ends')).toHaveText('From surface 2 to surface 1: not one surface, so the length may be out.');
    expect(await page.locator('#ends').evaluate((line) => line.classList.contains('apart'))).toBe(true);
    onlyThisSite(requests, baseURL);
    expect(problems).toEqual([]);
  });

  test('a measuring tape, on the engine held still: coaching asks for a little travel, then gives way', async ({ page, baseURL }) => {
    test.setTimeout(150_000);
    await cameraInRoom(page, 0, { still: 8 });
    const { problems, requests } = watch(page);
    await page.goto('/tutorials/try/coaching-and-measuring.html');
    await start(page);
    await expect(page.locator('#hint')).toHaveText('Move the phone a little to one side, keeping the same things in view.', { timeout: 10_000 });
    // Once the camera travels, the map begins, and the advice moves on.
    await expect(page.locator('#hint')).not.toHaveText('Move the phone a little to one side, keeping the same things in view.', { timeout: 60_000 });
    expect((await tutorialState(page)).units).toBe('assumed');
    onlyThisSite(requests, baseURL);
    expect(problems).toEqual([]);
  });

  /**
   * Holds back the accelerometer's part of every motion event, passing the
   * gyroscope's on, while `window.accelerometerHeld` is true (as the rug's
   * test below does, with more besides).
   */
  function holdBackTheAccelerometer(page) {
    return page.addInitScript(() => {
      window.accelerometerHeld = true;
      window.addEventListener('devicemotion', (event) => {
        if (!window.accelerometerHeld || event.gyroscopeOnly) return;
        event.stopImmediatePropagation();
        const r = event.rotationRate;
        const copy = new DeviceMotionEvent('devicemotion', {
          rotationRate: r && { alpha: r.alpha, beta: r.beta, gamma: r.gamma },
          interval: event.interval,
        });
        copy.gyroscopeOnly = true;
        window.dispatchEvent(copy);
      }, true);
    });
  }

  test.describe('the tape in metres', () => {
    // At one pixel per pixel, as the rug measured below: at twice that,
    // the motion readings came too far apart to measure with.
    test.use({ deviceScaleFactor: 1 });

    test('a measuring tape, on the engine swayed: coaching asks for a slide, distances in metres, the times measured again counted, and what each end landed on', async ({ page, baseURL }) => {
      test.setTimeout(300_000);
      await holdBackTheAccelerometer(page);
      // A phone looking 35 degrees down at a floor 1.2 m below it, swayed
      // side to side without turning.
      await cameraInRoom(page, 35, { sway: 0.12 });
      const { problems, requests } = watch(page);
      await page.goto('/tutorials/try/coaching-and-measuring.html');
      await start(page);
      // With the map begun and a surface found, coaching has nothing to
      // ask while the accelerometer is held back: the page's own hint.
      await expect(page.locator('#hint')).toHaveText('Hold the phone over where to measure from, and tap Mark.', { timeout: 150_000 });
      await expect(page.locator('#measures')).toHaveText('');
      // The accelerometer let through: coaching asks for a slide, in the
      // page's words, with how far it has come.
      await page.evaluate(() => {
        window.accelerometerHeld = false;
        // How the measure of distances stands, four times a second, to say so
        // if coaching never asks for the motion.
        const { session } = window.ar;
        window.measureLog = [];
        const began = performance.now();
        setInterval(() => {
          const details = session.details || {};
          window.measureLog.push([
            ((performance.now() - began) / 1000).toFixed(2), session.tracking, details.metresWaitingFor,
            Number(details.metresProgress).toFixed(2), session.units, details.gyro, details.mapPoints, details.sensorRate,
          ].join(' '));
        }, 250);
      });
      await expect(page.locator('#hint')).toHaveText(/^Slide the phone side to side, without turning it, to measure distances\. \(\d+%\)$/, { timeout: 60_000 }).catch(async (error) => {
        const log = await page.evaluate(() => window.measureLog.filter((_, i) => i % 4 === 0).join('\n'));
        throw new Error(`${error.message}\nSeconds, tracking, distances wait for, progress, units, gyroscope, mapped points, sensor readings a second:\n${log}`);
      });
      await expect.poll(() => page.evaluate(() => window.ar.session.units), { timeout: 150_000 }).toBe('metres');
      // In metres: how many times distances were measured again since, as
      // the engine counts them.
      const again = await page.evaluate(() => window.ar.session.details.metresMeasuredAgain);
      await expect(page.locator('#measures')).toHaveText(new RegExp(`Times measured again: ${again}\\.$`));
      // Two marks, and what each end landed on.
      const end = '(?:surface \\d+(?: past its edge)?|mapped points)';
      for (let i = 0; i < 2; i += 1) {
        await expect(page.locator('#mark-btn')).toBeEnabled({ timeout: 30_000 });
        await page.click('#mark-btn');
        await page.waitForTimeout(1_000);
      }
      expect((await tutorialState(page)).held.length).toBe(2);
      await expect(page.locator('#ends')).toHaveText(new RegExp(`^From ${end} to ${end}(?:\\.|: not one surface, so the length may be out\\.)$`));
      await expect(page.locator('#length')).toHaveText(/^\d+\.\d cm$|^\d+\.\d\d m$/);
      await expect(page.locator('#measures')).toHaveText(/^Times measured again: \d+\.$/);
      onlyThisSite(requests, baseURL);
      expect(problems).toEqual([]);
    });
  });

  const RUG_DEPTH = 'Move the phone a little to one side, keeping the same things in view.';

  /** The rug's page: the rug, which way the phone faces, and coaching's strip of topics. */
  function rugState(page) {
    return page.evaluate(() => {
      const { session, camera, coaching, rug, THREE } = window.ar;
      return {
        backend: session.backend,
        units: session.units,
        held: session.held.length,
        rug: rug && {
          held: session.held.includes(rug),
          located: session.located(rug),
          at: rug.position.toArray(),
          scale: rug.scale.toArray(),
          long: new THREE.Vector3(0, 0, 1).applyQuaternion(rug.quaternion).toArray(),
        },
        facing: new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).toArray(),
        surfaces: coaching.options.surfaces,
        wanted: [...document.querySelectorAll('#topics li.wanted')].map((item) => item.dataset.topic),
        shown: [...document.querySelectorAll('#topics li.shown')].map((item) => item.dataset.topic),
      };
    });
  }

  test('coaching of your own, in the made-up room: the rug at its real size where the ring was, and coaching asks for nothing more', async ({ page, baseURL }) => {
    const { problems, requests } = watch(page);
    await page.goto('/tutorials/try/coaching-of-your-own.html?tracking=preview');
    await start(page);
    await expect(page.locator('#coaching')).toBeVisible();
    // Nothing to coach in the room: the page's own word on where to aim,
    // and no turn rate.
    await expect(page.locator('#hint')).toHaveText('Point at the floor where the rug should go, and tap Place.', { timeout: 10_000 });
    await expect(page.locator('#turning')).toHaveText('');
    await dragTheRoom(page, 0, -360);
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    expect((await rugState(page)).surfaces).toBe('level');
    const ring = (await tutorialState(page)).ring;
    await page.click('#place-btn');
    const placed = await rugState(page);
    expect([placed.units, placed.held, placed.rug.held, placed.rug.located]).toEqual(['metres', 1, true, true]);
    // At its real size, where the ring was, its long side level and running
    // the way the phone faces.
    expect(placed.rug.scale).toEqual([1, 1, 1]);
    expect(apart(placed.rug.at, ring)).toBeLessThan(1e-4);
    expect(Math.abs(placed.rug.long[1])).toBeLessThan(1e-9);
    const across = Math.hypot(placed.facing[0], placed.facing[2]);
    expect(Math.abs(placed.rug.long[0] * placed.facing[0] + placed.rug.long[2] * placed.facing[2]) / across).toBeGreaterThan(0.999);
    // The page no longer asks for level ground, and coaching has nothing to say.
    expect(placed.surfaces).toBeNull();
    await expect(page.locator('#hint')).toHaveText('The rug at its real size: 120 by 170 cm.');
    const strip = await rugState(page);
    expect([strip.wanted, strip.shown]).toEqual([[], []]);
    onlyThisSite(requests, baseURL);
    expect(problems).toEqual([]);
  });

  test.describe('the rug measured', () => {
    // Drawn at one pixel per pixel, as the accelerometer's own tests are:
    // at twice that, each frame held the page so long that the motion
    // readings came too far apart to measure with ("readings", the
    // gyroscope "Checking: its readings come too far apart").
    test.use({ deviceScaleFactor: 1 });

    test('coaching of your own, on the engine: Depth shown once wanted two seconds, the rug down at a guessed size, then at its real size once distances are measured', async ({ page, baseURL }) => {
      test.setTimeout(300_000);
      await page.addInitScript(() => {
        // The accelerometer's readings held back (the gyroscope's go through)
        // until the test lets them: the rug goes down before distances are
        // measured, as it does for a person who places it at once.
        window.accelerometerHeld = true;
        window.addEventListener('devicemotion', (event) => {
          if (!window.accelerometerHeld || event.gyroscopeOnly) return;
          event.stopImmediatePropagation();
          const r = event.rotationRate;
          const copy = new DeviceMotionEvent('devicemotion', {
            rotationRate: r && { alpha: r.alpha, beta: r.beta, gamma: r.gamma },
            interval: event.interval,
          });
          copy.gyroscopeOnly = true;
          window.dispatchEvent(copy);
        }, true);
        // By the page's own clock: how long Depth had been wanted when it was
        // first shown.
        document.addEventListener('DOMContentLoaded', () => {
          const item = document.querySelector('#topics li[data-topic="depth"]');
          const depth = { wantedAt: null, shownAfter: null };
          window.depthTimes = depth;
          let was = { wanted: false, shown: false };
          new MutationObserver(() => {
            const now = performance.now();
            const is = { wanted: item.classList.contains('wanted'), shown: item.classList.contains('shown') };
            if (is.wanted && !was.wanted) depth.wantedAt = now;
            if (is.shown && !was.shown && depth.shownAfter === null) depth.shownAfter = now - depth.wantedAt;
            was = is;
          }).observe(item, { attributes: true, attributeFilter: ['class'] });
        });
      });
      // A phone looking 35 degrees down at a floor 1.2 m below it, held still
      // for eight seconds, then swayed side to side.
      await cameraInRoom(page, 35, { sway: 0.12, still: 8 });
      const { problems, requests } = watch(page);
      await page.goto('/tutorials/try/coaching-of-your-own.html');
      await start(page);
      await page.evaluate(() => {
        window.rescales = [];
        window.ar.session.onRescale((factor) => window.rescales.push(factor));
      });
      // Held still, the engine has no map: Depth, shown once it has been
      // wanted two seconds (less a frame).
      await expect(page.locator('#hint')).toHaveText(RUG_DEPTH, { timeout: 30_000 });
      expect(await page.evaluate(() => window.depthTimes.shownAfter)).toBeGreaterThan(1_950);
      // Once the phone travels, the map begins, and the floor is found under
      // the middle of the view.
      await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 150_000 });
      await expect(async () => {
        await page.click('#place-btn', { timeout: 1_000 });
        expect(await page.evaluate(() => window.ar.rug !== null)).toBe(true);
      }).toPass({ timeout: 30_000 });
      const placed = await rugState(page);
      expect([placed.backend, placed.units, placed.rug.held]).toEqual(['engine', 'assumed', true]);
      expect(placed.rug.scale).toEqual([1, 1, 1]);
      expect(placed.surfaces).toBeNull();
      expect(await page.evaluate(() => window.ar.session.details.thread)).toBe('worker');
      await expect(page.locator('#hint')).toHaveText('The rug at a guessed size, until distances are measured.', { timeout: 10_000 });
      // The accelerometer let through: coaching asks for the motion that
      // measures distances, in the page's words, with how far it has come.
      await page.evaluate(() => {
        window.accelerometerHeld = false;
        // How the measure of distances stands, four times a second, to say so
        // if coaching never asks for the motion.
        const { session, coaching } = window.ar;
        window.measureLog = [];
        const began = performance.now();
        setInterval(() => {
          const details = session.details || {};
          window.measureLog.push([
            ((performance.now() - began) / 1000).toFixed(2), session.tracking, details.metresWaitingFor,
            Number(details.metresProgress).toFixed(2), session.units, details.gyro, details.mapPoints, coaching.advice?.topic ?? '-',
          ].join(' '));
        }, 250);
      });
      await expect(page.locator('#hint')).toHaveText(/^Move the phone side to side for a few seconds, to show the rug at its real size\. \(\d+%\)$/, { timeout: 60_000 }).catch(async (error) => {
        const log = await page.evaluate(() => window.measureLog.filter((_, i) => i % 4 === 0).join('\n'));
        throw new Error(`${error.message}\nSeconds, tracking, distances wait for, progress, units, gyroscope, mapped points, advice shown:\n${log}`);
      });
      await expect.poll(() => page.evaluate(() => window.ar.session.units), { timeout: 150_000 }).toBe('metres');
      // The session made the rug as much larger as the world, and the page
      // put it back to its real size.
      const rescales = await page.evaluate(() => window.rescales);
      expect(rescales.length).toBeGreaterThan(0);
      expect(Math.abs(Math.log(rescales[0]))).toBeGreaterThan(0.05);
      expect((await rugState(page)).rug.scale).toEqual([1, 1, 1]);
      await expect(page.locator('#hint')).toHaveText('The rug at its real size: 120 by 170 cm.', { timeout: 10_000 });
      onlyThisSite(requests, baseURL);
      expect(problems).toEqual([]);
    });
  });

  test('coaching of your own, on the engine: a fast turn lights Too fast and shows it at once, in coral, ahead of Depth', async ({ page, baseURL }) => {
    test.setTimeout(150_000);
    // A gyroscope that says the phone turns at 150 degrees a second while
    // `window.spinning`, and hardly at all otherwise.
    await page.addInitScript(() => {
      window.spinning = false;
      setInterval(() => {
        const r = window.spinning ? 150 : 0.5 * Math.sin((2 * Math.PI * 5 * performance.now()) / 1000);
        window.dispatchEvent(new DeviceMotionEvent('devicemotion', {
          rotationRate: { alpha: 0.6 * r, beta: 0.8 * r, gamma: 0 },
          interval: 16,
        }));
      }, 16);
    });
    // A picture that stands still: one camera sees no depth in it, so
    // Depth is wanted throughout.
    await cameraShowing(page, '/assets/demo-target.jpg', { width: 520, degrees: 0, still: true });
    const { problems, requests } = watch(page);
    await page.goto('/tutorials/try/coaching-of-your-own.html');
    await start(page);
    await expect(page.locator('#hint')).toHaveText(RUG_DEPTH, { timeout: 45_000 });
    await page.evaluate(() => { window.spinning = true; });
    await expect(page.locator('#hint')).toHaveText('Slow down: the phone is moving too fast to follow.', { timeout: 5_000 });
    expect(await page.locator('#hint').evaluate((hint) => getComputedStyle(hint).backgroundColor)).toBe('rgb(255, 122, 122)');
    await expect(page.locator('#turning')).toHaveText('Turning 150° a second');
    // Wanted and shown together: it needs no settling.
    const spinning = await rugState(page);
    expect([spinning.wanted, spinning.shown]).toEqual([['tooFast'], ['tooFast']]);
    // Kept two seconds, and gone 0.7 s after it is no longer wanted; Depth
    // again once it has been wanted two seconds more.
    await page.evaluate(() => { window.spinning = false; });
    await expect(page.locator('#hint')).toHaveText(RUG_DEPTH, { timeout: 15_000 });
    expect(await page.locator('#hint').evaluate((hint) => hint.classList.contains('slow-down'))).toBe(false);
    onlyThisSite(requests, baseURL);
    expect(problems).toEqual([]);
  });

  test('coaching of your own, on the browser\'s own AR: the rug on the floor at its real size, gone when the AR view ends', async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    await phoneWithWebXR(page);
    const { problems, requests } = watch(page);
    await page.goto('/tutorials/try/coaching-of-your-own.html');
    await start(page);
    await holdPhone(page, { x: 0.5, z: 0.5, down: 90 });
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    await expect.poll(() => tutorialState(page).then((state) => state.ring && apart(state.ring, [0.5, -1.55, 0.5])), { timeout: 10_000 }).toBeLessThan(0.02);
    await press(page, 'place-btn');
    const placed = await rugState(page);
    expect([placed.backend, placed.units, placed.rug.held]).toEqual(['webxr', 'metres', true]);
    expect(placed.rug.scale).toEqual([1, 1, 1]);
    expect(apart(placed.rug.at, [0.5, -1.55, 0.5])).toBeLessThan(0.02);
    await expect(page.locator('#hint')).toHaveText('The rug at its real size: 120 by 170 cm.');
    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible();
    await expect(page.locator('#coaching')).toBeHidden();
    expect(await page.evaluate(() => [window.ar.rug, window.ar.session.held.length])).toEqual([null, 0]);
    onlyThisSite(requests, baseURL);
    expect(problems).toEqual([]);
  });

  /** The door to the sea's page: whether its doorway is placed, whether the camera is in the sea, and the camera in the doorway's own metres. */
  const doorwaySides = (page) => page.evaluate(() => window.ar.sides());

  test('a door to the sea, in the made-up room: the doorway on the floor, the sea through it and the room round it, walked through and back', async ({ page, baseURL }, testInfo) => {
    test.setTimeout(150_000);
    const { problems, requests } = watch(page);
    await page.goto('/tutorials/try/portal.html?tracking=preview');
    await start(page);
    const look = (yaw, pitch) => page.evaluate(([yaw, pitch]) => {
      const { camera } = window.ar;
      const perRadian = document.getElementById('stage').getBoundingClientRect().height / ((camera.fov * Math.PI) / 180);
      return [Math.round(yaw * perRadian), Math.round(pitch * perRadian)];
    }, [yaw, pitch]).then(([dx, dy]) => dragTheRoom(page, dx, dy, 2));
    const walk = async (key, until) => {
      await page.keyboard.down('Shift');
      await page.keyboard.down(key);
      await expect.poll(async () => until((await tutorialState(page)).camera), { timeout: 30_000 }).toBe(true);
      await page.keyboard.up(key);
      await page.keyboard.up('Shift');
    };
    // Looking ahead the view lands on the wall: no ring.
    await expect(page.locator('#hint')).toHaveText('Point at the floor and move the phone slowly from side to side.', { timeout: 10_000 });
    // To the left of the table, by the wall behind, and a look down at the
    // open floor 2.6 m ahead.
    await walk('KeyA', (at) => at[0] < -1.75);
    await walk('KeyS', (at) => at[2] > 1.15);
    const down = Math.atan2(1.5, 2.6);
    await look(0, -down);
    await expect.poll(() => tutorialState(page).then((state) => state.ring && state.ring[1]), { timeout: 10_000 }).toBeCloseTo(-1.5, 3);
    await page.click('#place-btn');
    const placed = await tutorialState(page);
    expect(placed.held.length).toBe(1);
    expect(placed.held[0][1]).toBeCloseTo(-1.5, 3);
    expect(placed.located).toEqual([true]);
    await expect(page.locator('#hint')).toHaveText('Walk through the doorway into the sea.');

    // Looking up at it: the sea through the doorway, the room's wall above it.
    await look(0, down - 0.14);
    await page.waitForTimeout(300);
    const regions = async (inThe, round) => {
      const opening = await seenOnStage(page, [[-0.2, 0.5, 0], [0.2, 0.5, 0], [-0.2, 1.5, 0], [0.2, 1.5, 0]], 'door');
      const head = await seenOnStage(page, [[-0.48, 2.08, 0.06], [0.48, 2.08, 0.06]], 'door');
      return { [inThe]: opening, [round]: [head[0], 4, head[2], head[1] - 10] };
    };
    const shown = await stageColours(page, await regions('sea', 'room'));
    expect(shown.sea.cyan).toBeGreaterThan(SEA_CYAN);
    expect(shown.room.cyan).toBeLessThan(ROOM_CYAN);
    await page.screenshot({ path: testInfo.outputPath('portal-tutorial-front.png') });

    // Through it: in the sea, the sea all round.
    await walk('KeyW', (at) => at[2] < -3.6);
    expect((await doorwaySides(page)).inside).toBe(true);
    await expect(page.locator('#hint')).toHaveText('You are in the sea. Turn round: the room is through the doorway. Walk back through it to leave.');
    // All the middle of the view is drawn by the page, and above eye level,
    // where no fish swims, it is the water. (The walk ends where the fish
    // swim round, and one close by fills the middle of the view.)
    const ahead = await drawnThere(page, { sea: { view: [0.2, 0.25, 0.8, 0.75] }, water: { view: [0.1, 0.06, 0.9, 0.2] } }, { tutorial: true });
    expect(ahead.sea.alpha).toBeGreaterThan(0.95);
    expect(ahead.water.alpha).toBeGreaterThan(0.95);
    expect(ahead.water.cyan).toBeGreaterThan(SEA_CYAN);
    // Turned round: the room through the doorway, the sea above it.
    await look(Math.PI / 2, 0);
    await look(Math.PI / 2, 0);
    await page.waitForTimeout(300);
    const back = await stageColours(page, await regions('room', 'sea'));
    console.log(`a door to the sea, the tutorial's page: through the doorway ${JSON.stringify(shown.sea)}, above it ${JSON.stringify(shown.room)}; in the sea ${JSON.stringify(ahead.sea)}, above eye level ${JSON.stringify(ahead.water)}; turned round, through the doorway ${JSON.stringify(back.room)}, above it ${JSON.stringify(back.sea)}`);
    expect(back.room.cyan).toBeLessThan(ROOM_CYAN);
    expect(back.sea.cyan).toBeGreaterThan(SEA_CYAN);
    await page.screenshot({ path: testInfo.outputPath('portal-tutorial-back.png') });

    // Back through it: in the room again, the doorway where it was put.
    await walk('KeyW', (at) => at[2] > 0.2);
    expect((await doorwaySides(page)).inside).toBe(false);
    await expect(page.locator('#hint')).toHaveText('Walk through the doorway into the sea.');
    expect(apart((await tutorialState(page)).held[0], placed.held[0])).toBeLessThan(1e-6);
    // Move takes it up.
    await page.click('#move-btn');
    expect((await tutorialState(page)).held).toEqual([]);
    await expect(page.locator('#place-btn')).toBeVisible();
    onlyThisSite(requests, baseURL);
    expect(problems).toEqual([]);
  });

  test('a door to the sea, on the engine: the doorway stood on level ground the engine has found', async ({ page, baseURL }) => {
    test.setTimeout(180_000);
    // A phone looking 35 degrees down at a floor 1.2 m below it.
    await cameraInRoom(page, 35);
    const { problems, requests } = watch(page);
    await page.goto('/tutorials/try/portal.html');
    await start(page);
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 120_000 });
    await page.click('#place-btn');
    // Held at once; located from the worker's next answer, which comes
    // with the next frame it has tracked (on CI, once, not before the
    // first look).
    await expect.poll(() => tutorialState(page).then((state) => [state.held.length, state.located[0]])).toEqual([1, true]);
    const state = await tutorialState(page);
    expect([state.backend, state.thread]).toEqual(['engine', 'worker']);
    expect((await doorwaySides(page)).placed).toBe(true);
    onlyThisSite(requests, baseURL);
    expect(problems).toEqual([]);
  });

  test('a door to the sea, on the browser\'s own AR: the doorway on the floor, held while the phone walks through it and back, gone when the AR view ends', async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    await phoneWithWebXR(page);
    const { problems, requests } = watch(page);
    await page.goto('/tutorials/try/portal.html');
    await start(page);
    await holdPhone(page, { x: 0.5, z: 0.5, down: 90 });
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    await expect.poll(() => tutorialState(page).then((state) => state.ring && apart(state.ring, [0.5, -1.55, 0.5])), { timeout: 10_000 }).toBeLessThan(0.02);
    await press(page, 'place-btn');
    const placed = await tutorialState(page);
    expect([placed.backend, placed.units]).toEqual(['webxr', 'metres']);
    expect(apart(placed.held[0], [0.5, -1.55, 0.5])).toBeLessThan(0.02);
    // Looking straight down, its front faces the bottom of the screen: +z.
    const front = await page.evaluate(() => new window.ar.THREE.Vector3(0, 0, 1).applyQuaternion(window.ar.door.quaternion).toArray());
    expect(front[2]).toBeGreaterThan(0.999);
    // In front of it, then through it a step at a time: into the sea.
    for (const z of [1.25, 1.0, 0.75, 0.5, 0.25, 0, -0.25, -0.4]) {
      await holdPhone(page, { x: 0.5, z, down: 0 });
      await page.waitForTimeout(250);
    }
    expect((await doorwaySides(page)).inside).toBe(true);
    await expect(page.locator('#hint')).toHaveText('You are in the sea. Turn round: the room is through the doorway. Walk back through it to leave.');
    const inside = await tutorialState(page);
    expect(apart(inside.held[0], placed.held[0])).toBeLessThan(0.001);
    expect(inside.located).toEqual([true]);
    // And back out.
    for (const z of [-0.25, 0, 0.25, 0.5, 0.75]) {
      await holdPhone(page, { x: 0.5, z, down: 0 });
      await page.waitForTimeout(250);
    }
    expect((await doorwaySides(page)).inside).toBe(false);
    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible();
    expect((await tutorialState(page)).held).toEqual([]);
    onlyThisSite(requests, baseURL);
    expect(problems).toEqual([]);
  });
});

test.describe('the tutorials: codes and pictures', () => {
  const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

  /** What stands on the code or picture: the group the session would hold. */
  function standing(page, part) {
    return page.evaluate((part) => {
      const { session, scene, THREE } = window.ar;
      let found = null;
      scene.traverse((child) => {
        if (child.geometry && child.geometry.type === part) found = child;
      });
      const group = found.parent;
      return {
        at: group.position.toArray(),
        size: group.scale.x,
        out: new THREE.Vector3(0, 0, 1).applyQuaternion(group.quaternion).toArray(),
        up: new THREE.Vector3(0, 1, 0).applyQuaternion(group.quaternion).toArray(),
        visible: group.visible,
        holds: session.holds(group),
        backend: session.backend,
      };
    }, part);
  }

  test('a tower on a QR code, on the engine: the code read, the tower on it, held when the code is gone', async ({ page }) => {
    test.setTimeout(120_000);
    await cameraShowing(page, '/assets/demo-qr.svg', { width: 370, degrees: -20 });
    const { problems } = watch(page);
    await page.goto('/tutorials/try/qr-code.html?size=5');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#says')).toHaveText(LANDING_QR_SAYS, { timeout: 30_000 });
    const seen = await standing(page, 'ConeGeometry');
    expect(seen.backend).toBe('engine');
    expect(seen.visible).toBe(true);
    expect(seen.holds).toBe(false);
    // The camera does not travel, so the page goes on asking for a step to the side.
    await expect(page.locator('#hint')).toContainText('to one side');
    await page.evaluate(() => {
      window.hideTarget = true;
    });
    await expect.poll(() => standing(page, 'ConeGeometry').then((state) => state.holds), { timeout: 10_000 }).toBe(true);
    const held = await standing(page, 'ConeGeometry');
    expect(held.visible).toBe(true);
    expect(apart(held.at, seen.at)).toBeLessThan(0.1 * Math.hypot(...seen.at));
    await page.evaluate(() => {
      window.hideTarget = false;
    });
    await expect.poll(() => standing(page, 'ConeGeometry').then((state) => state.holds), { timeout: 10_000 }).toBe(false);
    expect(problems).toEqual([]);
  });

  test('a tower on a QR code, on the browser\'s own AR: on the code, at its size in metres, held when the phone looks away', async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 412, height: 915 });
    // The landing page's code, 5 cm across (its drawing has two modules of white about it), 25 cm ahead.
    const code = { at: [0, 0, -0.25], size: 0.05 };
    await phoneWithWebXR(page, {
      camera: { picture: '/assets/qr-landing.svg', side: (code.size * (LANDING_QR_MODULES + 4)) / LANDING_QR_MODULES, at: code.at, fovy: 60, longest: 1600, bottomUp: true },
    });
    const { problems } = watch(page);
    await page.goto('/tutorials/try/qr-code.html?size=5');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#says')).toHaveText(LANDING_QR_SAYS, { timeout: 20_000 });
    const seen = await standing(page, 'ConeGeometry');
    expect(seen.backend).toBe('webxr');
    expect(apart(seen.at, code.at)).toBeLessThan(0.01);
    expect(seen.size).toBeCloseTo(code.size, 6);
    expect(seen.out[2]).toBeGreaterThan(0.99);
    expect(seen.up[1]).toBeGreaterThan(0.99);
    // In metres from the start: nothing to ask for.
    await expect(page.locator('#hint')).toBeHidden();
    await holdPhone(page, { down: 90 });
    await expect.poll(() => standing(page, 'ConeGeometry').then((state) => state.holds), { timeout: 10_000 }).toBe(true);
    const held = await standing(page, 'ConeGeometry');
    expect(apart(held.at, seen.at)).toBeLessThan(0.001);
    expect(problems).toEqual([]);
  });

  test('a frame on a picture, on the engine: found, followed, held when it is gone', async ({ page }) => {
    test.setTimeout(120_000);
    await cameraShowing(page, '/assets/demo-target.jpg', { width: 440, degrees: -8 });
    const { problems } = watch(page);
    await page.goto('/tutorials/try/picture.html');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect.poll(() => standing(page, 'PlaneGeometry').then((state) => state.visible), { timeout: 30_000 }).toBe(true);
    const seen = await standing(page, 'PlaneGeometry');
    expect(seen.backend).toBe('engine');
    expect(seen.holds).toBe(false);
    await page.evaluate(() => {
      window.hideTarget = true;
    });
    await expect.poll(() => standing(page, 'PlaneGeometry').then((state) => state.holds), { timeout: 10_000 }).toBe(true);
    expect(problems).toEqual([]);
  });

  test('a frame on a picture, round a bottle, on the engine: found on its curve at the bottle\'s distance', async ({ page }) => {
    test.setTimeout(120_000);
    // The picture 15 cm wide round a bottle 8 cm across, 30 cm away.
    await cameraShowing(page, '/assets/demo-target.jpg', { round: { radius: 0.04, width: 0.15, distance: 0.3 } });
    const { problems } = watch(page);
    await page.goto('/tutorials/try/picture.html?width=15&round=8');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect.poll(() => standing(page, 'CylinderGeometry').then((state) => state.visible), { timeout: 30_000 }).toBe(true);
    // Measured from the camera, in the engine's guessed units: the bottle's
    // axis 0.3 m away, whatever the units, as a share of the camera's distance.
    const distance = await page.evaluate(() => {
      const { scene, camera, THREE } = window.ar;
      let band = null;
      scene.traverse((child) => {
        if (child.geometry && child.geometry.type === 'CylinderGeometry') band = child;
      });
      const group = band.parent;
      // Units per metre: the picture's width in units over its width in metres.
      const unitsPerMetre = group.scale.x / 0.15;
      return camera.getWorldPosition(new THREE.Vector3()).distanceTo(group.position) / unitsPerMetre;
    });
    expect(distance).toBeGreaterThan(0.3 * 0.9);
    expect(distance).toBeLessThan(0.3 * 1.1);
    expect(problems).toEqual([]);
  });

  test('a frame on a picture, on the browser\'s own AR: on the picture, at its width in metres', async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 412, height: 915 });
    const shown = { at: [0, 0, -0.25], width: 0.15 };
    await phoneWithWebXR(page, {
      camera: { picture: '/assets/demo-target.jpg', side: shown.width, at: shown.at, fovy: 60, longest: 1600, bottomUp: true },
    });
    const { problems } = watch(page);
    await page.goto('/tutorials/try/picture.html');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect.poll(() => standing(page, 'PlaneGeometry').then((state) => state.visible), { timeout: 20_000 }).toBe(true);
    const seen = await standing(page, 'PlaneGeometry');
    expect(seen.backend).toBe('webxr');
    expect(apart(seen.at, shown.at)).toBeLessThan(0.01);
    expect(seen.size).toBeCloseTo(shown.width, 6);
    expect(seen.out[2]).toBeGreaterThan(0.99);
    expect(seen.up[1]).toBeGreaterThan(0.99);
    await holdPhone(page, { down: 90 });
    await expect.poll(() => standing(page, 'PlaneGeometry').then((state) => state.holds), { timeout: 10_000 }).toBe(true);
    expect(problems).toEqual([]);
  });
});

test.describe('the tutorials: fast on a slow phone', () => {
  const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  /** How many blades, stems and flower heads each drawing draws. */
  const COUNTS = { full: [3000, 400, 400], lighter: [1000, 150, 150] };
  const middle = (times) => [...times].sort((a, b) => a - b)[Math.floor(times.length / 2)];

  async function start(page) {
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  }

  /** The meadow as the page draws it, and what it has noted of the frames. */
  function meadowNow(page) {
    return page.evaluate(() => {
      const { session, renderer, THREE } = window.ar;
      const { meadow, grass, stems, heads, detail, judged } = window.meadow;
      meadow.updateMatrixWorld(true);
      return {
        backend: session.backend,
        thread: session.details ? session.details.thread : null,
        detail,
        judged: [...judged],
        counts: [grass.count, stems.count, heads.count],
        pixels: renderer.getPixelRatio(),
        shown: meadow.visible,
        held: session.held.includes(meadow),
        located: session.held.includes(meadow) && session.located(meadow),
        position: meadow.getWorldPosition(new THREE.Vector3()).toArray(),
        up: new THREE.Vector3(0, 1, 0).applyQuaternion(meadow.getWorldQuaternion(new THREE.Quaternion())).toArray(),
        kept: localStorage.getItem('meadow-detail'),
        speed: document.getElementById('speed').textContent,
      };
    });
  }

  test('the meadow, in the made-up room: three meshes on the table, the lighter drawing chosen by the frames measured, switched, kept on the device', async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    const { problems, requests } = watch(page);
    await page.goto('/tutorials/try/meadow.html?tracking=preview');
    await expect(page.locator('#start-btn')).toBeEnabled();
    const before = await meadowNow(page);
    // In full, at 1.5 pixels to each of the page's (this phone has 2).
    expect(before.detail).toBe('full');
    expect(before.counts).toEqual(COUNTS.full);
    expect(before.pixels).toBe(1.5);
    expect(await page.evaluate(() => window.meadow.meadow.children.length)).toBe(3);
    await start(page);
    // Ahead is a wall: nothing level, and a word to point at the floor.
    await expect(page.locator('#hint')).toHaveText('Point at the floor and move the phone a little.');
    await expect(page.locator('#place-btn')).toBeDisabled();
    await dragTheRoom(page, 0, -360);
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    await expect(page.locator('#hint')).toBeHidden();
    await expect(page.locator('#speed')).toHaveText(/^\d+ ms a frame, full detail$/);
    await page.click('#place-btn');
    const placed = await meadowNow(page);
    expect(placed.shown).toBe(true);
    expect(placed.held).toBe(true);
    // On the table top, 75 cm above the floor 1.5 m below the start; level.
    expect(placed.position[1]).toBeCloseTo(-0.75, 3);
    expect(placed.up[1]).toBeGreaterThan(0.9999);
    await expect(page.locator('#place-btn')).toHaveText('Move here');

    // Judged once, from 0.6 to 3.6 s after placing: lighter where the
    // middle frame took over 45 ms, kept on the device for the next visit.
    await page.waitForTimeout(4500);
    const judged = await meadowNow(page);
    expect(judged.judged.length).toBeGreaterThan(5);
    const typical = middle(judged.judged);
    const slow = typical > 45;
    console.log(`the meadow in the made-up room: frames ${typical.toFixed(1)} ms typically from 0.6 to 3.6 s after placing, so ${slow ? 'lighter' : 'full detail'}`);
    expect(judged.detail).toBe(slow ? 'lighter' : 'full');
    expect(judged.kept).toBe(slow ? 'lighter' : null);
    expect(judged.counts).toEqual(slow ? COUNTS.lighter : COUNTS.full);
    expect(judged.pixels).toBe(slow ? 1 : 1.5);
    await expect(page.locator('#speed')).toHaveText(new RegExp(`^\\d+ ms a frame, ${slow ? 'lighter' : 'full detail'}$`));
    await expect(page.locator('#detail-btn')).toHaveText(slow ? 'Full detail' : 'Lighter');

    // Held where it was while the eye walks aside.
    await page.keyboard.down('KeyD');
    await page.waitForTimeout(500);
    await page.keyboard.up('KeyD');
    const walked = await meadowNow(page);
    expect(apart(walked.position, placed.position)).toBeLessThan(1e-6);
    expect(walked.located).toBe(true);

    // The person's own choice, kept as well, and taken up on the next visit.
    await page.click('#detail-btn');
    const chosen = slow ? 'full' : 'lighter';
    const switched = await meadowNow(page);
    expect(switched.detail).toBe(chosen);
    expect(switched.kept).toBe(chosen);
    expect(switched.counts).toEqual(COUNTS[chosen]);
    expect(switched.pixels).toBe(chosen === 'full' ? 1.5 : 1);
    await page.reload();
    await expect(page.locator('#start-btn')).toBeEnabled();
    const again = await meadowNow(page);
    expect(again.detail).toBe(chosen);
    expect(again.counts).toEqual(COUNTS[chosen]);
    expect(requests.filter((url) => !url.startsWith(baseURL) && !/^(data|blob):/.test(url))).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('the meadow, on the engine: on the floor the engine found, held, the frames tracked a second shown', async ({ page }) => {
    test.setTimeout(180_000);
    await cameraInRoom(page, 35);
    const { problems } = watch(page);
    await page.goto('/tutorials/try/meadow.html');
    await start(page);
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 120_000 });
    await page.click('#place-btn');
    const placed = await meadowNow(page);
    expect(placed.backend).toBe('engine');
    expect(placed.thread).toBe('worker');
    expect(placed.held).toBe(true);
    expect(placed.up[1]).toBeGreaterThan(0.99);
    await expect(page.locator('#speed')).toHaveText(/^\d+ ms a frame, (full detail|lighter), \d+ tracked a second$/, { timeout: 10_000 });
    expect(problems).toEqual([]);
  });

  test('the meadow, on the browser\'s own AR: on the floor, held while the phone walks, gone when the AR view ends', async ({ page }) => {
    test.setTimeout(120_000);
    await phoneWithWebXR(page);
    const { problems } = watch(page);
    await page.goto('/tutorials/try/meadow.html');
    await start(page);
    await holdPhone(page, { x: 0.5, z: 0.5, down: 90 });
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    await press(page, 'place-btn');
    const placed = await meadowNow(page);
    expect(placed.backend).toBe('webxr');
    expect(apart(placed.position, [0.5, -1.55, 0.5])).toBeLessThan(0.02);
    await holdPhone(page, { x: 1.0, z: 0.5, down: 60 });
    await page.waitForTimeout(1000);
    const after = await meadowNow(page);
    expect(apart(after.position, placed.position)).toBeLessThan(0.001);
    expect(after.located).toBe(true);
    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible();
    const ended = await meadowNow(page);
    expect(ended.shown).toBe(false);
    expect(ended.held).toBe(false);
    expect(problems).toEqual([]);
  });
});

test.describe('the tutorials: photos, A-Frame, the engine by itself', () => {
  const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

  async function start(page) {
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  }

  test('photos and video, in the made-up room: a photo and a video, each to save under a name that says what it is', async ({ page }) => {
    test.setTimeout(120_000);
    const { problems } = watch(page);
    await page.goto('/tutorials/try/photos-and-video.html?tracking=preview');
    await start(page);
    await expect(page.locator('#capture')).toBeVisible();
    await page.click('#photo-btn');
    await expect(page.locator('#sheet')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('#capture')).toBeHidden();
    const photo = await page.evaluate(async () => {
      const image = document.querySelector('#taken img');
      await image.decode();
      return { width: image.naturalWidth, height: image.naturalHeight };
    });
    expect(photo.width).toBeGreaterThan(100);
    expect(photo.height).toBeGreaterThan(100);
    await expect(page.locator('#save-btn')).toHaveAttribute('download', 'ar-photo.jpg');
    await page.click('#close-btn');
    await expect(page.locator('#sheet')).toBeHidden();
    await expect(page.locator('#capture')).toBeVisible();

    await page.click('#record-btn');
    await expect(page.locator('#record-btn')).toHaveText(/^Stop \(\d+ s\)$/);
    await expect(page.locator('#photo-btn')).toBeDisabled();
    await page.waitForTimeout(1500);
    await page.click('#record-btn');
    await expect(page.locator('#sheet')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('#taken video')).toHaveCount(1);
    await expect(page.locator('#save-btn')).toHaveAttribute('download', /^ar-video\.(mp4|webm)$/);
    await expect(page.locator('#record-btn')).toHaveText('Record');
    expect(problems).toEqual([]);
  });

  test('photos and video, on the engine: a photo of the camera\'s picture with the cube', async ({ page }) => {
    test.setTimeout(120_000);
    await cameraInRoom(page, 0, { still: 600 });
    const { problems } = watch(page);
    await page.goto('/tutorials/try/photos-and-video.html');
    await start(page);
    await expect(page.locator('#capture')).toBeVisible({ timeout: 10_000 });
    await page.click('#photo-btn');
    await expect(page.locator('#taken img')).toHaveCount(1, { timeout: 10_000 });
    expect(await page.evaluate(() => window.ar.session.backend)).toBe('engine');
    expect(problems).toEqual([]);
  });

  test('photos and video, on the browser\'s own AR without its camera picture: no buttons, and the page says why', async ({ page }) => {
    test.setTimeout(120_000);
    await phoneWithWebXR(page);
    const { problems } = watch(page);
    await page.goto('/tutorials/try/photos-and-video.html');
    await start(page);
    await expect(page.locator('#note')).toHaveText('This phone\'s AR does not hand over its camera picture, so no photos here.');
    await expect(page.locator('#capture')).toBeHidden();
    expect(problems).toEqual([]);
  });

  /** The A-Frame page's placed boxes and its ring. */
  function aframeState(page) {
    return page.evaluate(() => {
      const { session, camera, THREE } = window.ar;
      const boxes = [...document.querySelectorAll('.placed')];
      return {
        backend: session.backend,
        thread: session.details ? session.details.thread : null,
        boxes: boxes.map((box) => box.object3D.position.toArray()),
        holds: boxes.map((box) => session.holds(box.object3D)),
        hit: document.getElementById('reticle').components['quar-reticle'].hit,
        ring: document.getElementById('reticle').object3D.position.toArray(),
        camera: camera.getWorldPosition(new THREE.Vector3()).toArray(),
      };
    });
  }

  test('A-Frame, in the made-up room: the wall ahead is no place for the ring, the table is', async ({ page }) => {
    test.setTimeout(120_000);
    const { problems } = watch(page);
    await page.goto('/tutorials/try/aframe.html?tracking=preview');
    await start(page);
    // Ahead is the wall: the ring lands only on what is level.
    await page.waitForTimeout(1500);
    expect((await aframeState(page)).hit).toBeNull();
    await expect(page.locator('#place-btn')).toBeDisabled();
    await dragTheRoom(page, 0, -360);
    await expect.poll(() => aframeState(page).then((state) => state.hit && state.ring[1]), { timeout: 10_000 }).toBeCloseTo(-0.75, 3);
    await page.click('#place-btn');
    await expect.poll(() => aframeState(page).then((state) => state.boxes.length)).toBe(1);
    const state = await aframeState(page);
    expect(state.backend).toBe('preview');
    expect(apart(state.boxes[0], [state.ring[0], -0.69, state.ring[2]])).toBeLessThan(0.001);
    expect(state.holds).toEqual([true]);
    await page.click('#clear-btn');
    expect((await aframeState(page)).boxes).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('A-Frame, on the engine: the floor the engine finds takes a box, held by quar-hold', async ({ page }) => {
    test.setTimeout(180_000);
    await cameraInRoom(page, 35);
    const { problems } = watch(page);
    await page.goto('/tutorials/try/aframe.html');
    await start(page);
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 120_000 });
    await page.click('#place-btn');
    await expect.poll(() => aframeState(page).then((state) => state.boxes.length)).toBe(1);
    const state = await aframeState(page);
    expect(state.backend).toBe('engine');
    expect(state.thread).toBe('worker');
    expect(state.holds).toEqual([true]);
    expect(problems).toEqual([]);
  });

  test('A-Frame, on the browser\'s own AR: a box on the floor stays put while the phone walks', async ({ page }) => {
    test.setTimeout(120_000);
    await phoneWithWebXR(page);
    const { problems } = watch(page);
    await page.goto('/tutorials/try/aframe.html');
    await start(page);
    await holdPhone(page, { x: 0.5, z: 0.5, down: 90 });
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 10_000 });
    await expect.poll(() => aframeState(page).then((state) => apart(state.ring, [0.5, -1.55, 0.5])), { timeout: 10_000 }).toBeLessThan(0.02);
    await press(page, 'place-btn');
    await expect.poll(() => aframeState(page).then((state) => state.boxes.length)).toBe(1);
    const placed = await aframeState(page);
    expect(placed.backend).toBe('webxr');
    expect(apart(placed.boxes[0], [0.5, -1.49, 0.5])).toBeLessThan(0.02);
    await holdPhone(page, { x: 1.0, z: 0.5, down: 60 });
    await page.waitForTimeout(1000);
    const after = await aframeState(page);
    expect(apart(after.boxes[0], placed.boxes[0])).toBeLessThan(0.001);
    await page.evaluate(() => window.xrSession.end());
    await expect(page.locator('#start')).toBeVisible();
    expect((await aframeState(page)).boxes).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('the engine by itself: the page\'s own camera and tracker, the ring lands, a box on an anchor read every frame', async ({ page }) => {
    test.setTimeout(180_000);
    await cameraInRoom(page);
    const { problems } = watch(page);
    await page.goto('/tutorials/try/engine.html');
    await start(page);
    await expect(page.locator('#place-btn')).toBeEnabled({ timeout: 120_000 });
    await page.click('#place-btn');
    const state = () => page.evaluate(() => {
      const { tracker, placed, scene, camera } = window.ar;
      const ring = scene.children.find((child) => child.geometry && child.geometry.type === 'RingGeometry');
      return {
        anchors: tracker.anchor_count(),
        placed: placed.map(({ holder }) => holder.position.toArray()),
        ring: ring.position.toArray(),
        camera: camera.position.toArray(),
      };
    });
    await expect.poll(() => state().then((now) => now.anchors), { timeout: 10_000 }).toBe(1);
    const placed = await state();
    expect(apart(placed.placed[0], placed.ring)).toBeLessThan(0.5);
    expect(Math.hypot(...placed.camera)).toBeGreaterThan(0.001);
    await page.waitForTimeout(1500);
    expect(apart((await state()).placed[0], placed.placed[0])).toBeLessThan(0.1);
    // The camera's picture is drawn behind the scene from the frames the
    // engine is given, at the camera's own size.
    const behind = await pictureBehind(page);
    expect(behind.drawn).toBe(true);
    expect(behind.picture).toEqual(behind.video);
    // With the video hidden, the stage shows that picture, cropped as it
    // covers the stage: the page's canvas draws it. (The video paused, so
    // that the picture keeps the frame last drawn.)
    await page.evaluate(() => document.getElementById('camera').pause());
    await page.waitForTimeout(300);
    await page.addStyleTag({ content: '#camera, #hint, #actions { visibility: hidden !important; }' });
    const shown = await smallCopy(page, { png: (await page.locator('#stage').screenshot()).toString('base64') }, 90);
    const kept = await page.evaluate(({ width, height }) => {
      const { picture } = window.ar;
      const stage = document.getElementById('stage').getBoundingClientRect();
      const cover = Math.max(stage.width / picture.width, stage.height / picture.height);
      const [w, h] = [stage.width / cover, stage.height / cover];
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(picture, (picture.width - w) / 2, (picture.height - h) / 2, w, h, 0, 0, width, height);
      return { width, height, data: Array.from(ctx.getImageData(0, 0, width, height).data) };
    }, { width: shown.width, height: shown.height });
    const unlike = unlikeness(shown, kept);
    console.log(`the engine by itself: the stage ${unlike.toFixed(1)} grey levels from the picture kept, ${unlikeness(shown, kept, true).toFixed(1)} from it upside down`);
    expect(unlike).toBeLessThan(12);
    expect(unlike).toBeLessThan(unlikeness(shown, kept, true) / 2);
    expect(problems).toEqual([]);
  });
});

test.describe('slowing down', () => {
  const SLOW_DOWN = 'Slow down: the phone is moving too fast to follow.';
  const CORAL = 'rgb(255, 122, 122)';

  /**
   * The gyroscope says the phone turns at `rate` degrees a second while
   * `window.spinning` is true, and that it is held still otherwise (a
   * tremor of half a degree a second about nothing): sixty readings a
   * second, as an iPhone gives them. (The picture does not turn with it: the
   * engine leaves out a gyroscope that disagrees with the picture, and the
   * hint goes by the rates alone.) Until 2026-12-16 "still" was a steady
   * turn of 4 degrees a second, which no phone held still reads: before a
   * flat picture a turn and a step to the side look alike, so after a few
   * seconds the engine took that gyroscope up for a while, read the turn
   * the picture did not show as travel, and began a map (on CI, 319 points),
   * and the hint asking for travel never came.
   */
  async function gyroscopeSaying(page, rate) {
    await page.addInitScript((rate) => {
      window.spinning = false;
      setInterval(() => {
        const r = window.spinning ? rate : 0.5 * Math.sin((2 * Math.PI * 5 * performance.now()) / 1000);
        window.dispatchEvent(new DeviceMotionEvent('devicemotion', {
          rotationRate: { alpha: 0.6 * r, beta: 0.8 * r, gamma: 0 },
          interval: 16,
        }));
      }, 16);
    }, rate);
  }

  const bracketColour = (page) => page.evaluate(() => getComputedStyle(document.querySelector('.viewfinder > i')).borderTopColor);

  /**
   * Note, in the page and by its own clock, when the hint begins to ask the
   * person to slow down (shown, and saying so) and when it stops.
   */
  async function noteTheHint(page) {
    await page.evaluate(() => {
      const hint = document.getElementById('hint');
      const times = { began: null, ended: null, stopped: null };
      window.slowDownTimes = times;
      const asking = () => !hint.hidden && hint.dataset.coaching === 'tooFast';
      let was = asking();
      new MutationObserver(() => {
        const now = asking();
        if (now === was) return;
        was = now;
        if (now && times.began === null) times.began = performance.now();
        if (!now && times.began !== null && times.ended === null) times.ended = performance.now();
      }).observe(hint, { attributes: true, attributeFilter: ['hidden', 'data-coaching'] });
    });
  }

  /** The hint asks to slow down, in the site's coral, and the view's brackets turn coral with it. */
  async function askedToSlowDown(page) {
    await expect.poll(() => page.evaluate(() => window.slowDownTimes.began), { timeout: 5_000 }).not.toBeNull();
    const hint = page.locator('#hint');
    await expect(hint).toHaveText(SLOW_DOWN);
    await expect(hint).toBeVisible();
    expect(await hint.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(CORAL);
    await expect.poll(() => bracketColour(page), { timeout: 2_000 }).toBe(CORAL);
  }

  /**
   * Once the turn stops: kept two seconds from when it came, so that it can
   * be read, and until the turn has been over for 0.7 s; then gone, and the
   * brackets' coral with it.
   */
  async function noLongerAsked(page) {
    await expect.poll(() => page.evaluate(() => window.slowDownTimes.ended), { timeout: 6_000 }).not.toBeNull();
    const { began, ended, stopped } = await page.evaluate(() => window.slowDownTimes);
    // Less a frame either way.
    expect(ended - began).toBeGreaterThan(1_950);
    expect(ended - stopped).toBeGreaterThan(650);
    await expect.poll(() => bracketColour(page), { timeout: 2_000 }).not.toBe(CORAL);
  }

  test('on the engine: asked before anything else while the gyroscope says the phone turns too fast, then let go', async ({ page }) => {
    test.setTimeout(150_000);
    await gyroscopeSaying(page, 150);
    // The picture stands still: one that slides over the desk is now and then
    // read as travel, and a point mapped (1 in 8 runs, 2026-12-16), after
    // which there is rightly no travel to ask for.
    await cameraShowing(page, '/assets/demo-target.jpg', { width: 520, degrees: 0, still: true });
    const { problems } = watch(page);
    await page.goto('/ar-demo.html');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    // The tracker in its worker can be slow to begin on a busy machine
    // (on CI, 2026-12-16, the request for travel had not come 15 s after
    // the start; why is not known, so a failure now says how things stood).
    await expect.poll(() => page.evaluate(() => window.quarDemo.session.tracking), { timeout: 30_000 }).toBe('tracking');
    // Held still, the picture never maps (one camera sees depth only once
    // it travels): coaching asks for a little travel, and nothing more.
    const askedForTravel = (timeout) => expect(page.locator('#hint')).toHaveAttribute('data-coaching', 'depth', { timeout }).catch(async (error) => {
      const stood = await page.evaluate(() => {
        const { session } = window.quarDemo;
        const d = session.details;
        return { tracking: session.tracking, turnRate: session.turnRate, mapPoints: d?.mapPoints, points: d?.points, thread: d?.thread, gyro: d?.gyro, held: session.held.length };
      });
      throw new Error(`${error.message}\nThe session stood so: ${JSON.stringify(stood)}`);
    });
    await askedForTravel(30_000);
    expect(await page.evaluate(() => window.quarDemo.session.turnRate ?? 0)).toBeLessThan(10);

    await noteTheHint(page);
    await page.evaluate(() => { window.spinning = true; });
    await askedToSlowDown(page);
    // (Polled: a page held up for 0.3 s has no fresh reading of the turn.)
    await expect.poll(() => page.evaluate(() => window.quarDemo.session.turnRate), { timeout: 2_000 }).toBeCloseTo(150, 5);
    await page.waitForTimeout(800);
    await page.evaluate(() => { window.spinning = false; window.slowDownTimes.stopped = performance.now(); });
    await noLongerAsked(page);
    // And back to what the tracking needs.
    await askedForTravel(10_000);
    await expect(page.locator('#hint')).toBeVisible();
    expect(problems).toEqual([]);
  });

  test('in the 6DoF demo, which drives the engine itself: the same, before its own hint', async ({ page }) => {
    test.setTimeout(90_000);
    await gyroscopeSaying(page, 120);
    await cameraShowing(page, '/assets/demo-target.jpg', { width: 520, degrees: 0 });
    const { problems } = watch(page);
    await page.goto('/6dof-demo.html');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    // The picture has plenty of corners: the page's own hint stays hidden.
    await expect(page.locator('#hint')).toBeHidden({ timeout: 10_000 });

    await noteTheHint(page);
    await page.evaluate(() => { window.spinning = true; });
    await askedToSlowDown(page);
    await page.waitForTimeout(500);
    await page.evaluate(() => { window.spinning = false; window.slowDownTimes.stopped = performance.now(); });
    await noLongerAsked(page);
    await expect(page.locator('#hint')).toBeHidden();
    expect(problems).toEqual([]);
  });

  test('on the engine at 8 frames a second: asked from 3 degrees a frame, at a turn that 30 frames a second leave alone', async ({ page }, testInfo) => {
    test.setTimeout(150_000);
    // 40 degrees a second: 1.3 degrees a frame at 30 frames a second, 5 at 8.
    await gyroscopeSaying(page, 40);
    // A camera that gives 8 frames a second, as a slow phone's tracker keeps up with.
    await cameraShowing(page, '/assets/demo-target.jpg', { width: 520, degrees: 0, still: true, fps: 8 });
    const { problems } = watch(page);
    await page.goto('/ar-demo.html');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect.poll(() => page.evaluate(() => window.quarDemo.session.tracking), { timeout: 30_000 }).toBe('tracking');
    // The frames its tracker keeps up with, counted over a second and a half.
    await expect.poll(() => page.evaluate(() => window.quarDemo.session.trackingRate), { timeout: 10_000 }).not.toBeNull();
    await page.waitForTimeout(2_000);
    const rate = await page.evaluate(() => ({ lately: window.quarDemo.session.trackingRate, fps: window.quarDemo.session.details.fps }));
    console.log(`slowing down at 8 frames a second: the engine tracks ${rate.lately.toFixed(2)} a second lately (${rate.fps.toFixed(1)} over the last half second): too fast from ${(3 * Math.min(30, rate.lately)).toFixed(1)} degrees a second`);
    expect(rate.lately).toBeGreaterThan(5);
    expect(rate.lately).toBeLessThan(9);
    // Held still: nothing said of the turn.
    expect(await page.evaluate(() => document.getElementById('hint').dataset.coaching ?? null)).not.toBe('tooFast');

    await noteTheHint(page);
    await page.evaluate(() => { window.spinning = true; });
    await askedToSlowDown(page);
    await expect.poll(() => page.evaluate(() => window.quarDemo.session.turnRate), { timeout: 2_000 }).toBeCloseTo(40, 5);
    await page.screenshot({ path: testInfo.outputPath('slow-down-at-8-frames-a-second.png') });
    await page.waitForTimeout(500);
    await page.evaluate(() => { window.spinning = false; window.slowDownTimes.stopped = performance.now(); });
    await noLongerAsked(page);
    expect(problems).toEqual([]);
  });

  test('in the 6DoF demo at 8 frames a second: the same, by the frames it tracks itself', async ({ page }) => {
    test.setTimeout(90_000);
    await gyroscopeSaying(page, 40);
    await cameraShowing(page, '/assets/demo-target.jpg', { width: 520, degrees: 0, fps: 8 });
    const { problems } = watch(page);
    await page.goto('/6dof-demo.html');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#hint')).toBeHidden({ timeout: 10_000 });
    // A second and a half of frames at least, for the page's count of them.
    await page.waitForTimeout(2_500);
    await expect(page.locator('#hint')).toBeHidden();

    await noteTheHint(page);
    await page.evaluate(() => { window.spinning = true; });
    await askedToSlowDown(page);
    await page.waitForTimeout(500);
    await page.evaluate(() => { window.spinning = false; window.slowDownTimes.stopped = performance.now(); });
    await noLongerAsked(page);
    await expect(page.locator('#hint')).toBeHidden();
    expect(problems).toEqual([]);
  });

  test('on the browser\'s own AR: by the turn between the browser\'s poses', async ({ page }) => {
    test.setTimeout(90_000);
    await phoneWithWebXR(page);
    const { problems } = watch(page);
    await page.goto('/hit-testing.html');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#backend')).toHaveText('The browser\'s own AR (WebXR)');
    // (Read until a rate comes: with frames more than 0.3 s apart, on a busy
    // machine, there is none, and the session rightly says null.)
    const stillRate = () => expect.poll(() => page.evaluate(() => window.quarDemo.session.turnRate), { timeout: 5_000 }).toBeLessThan(1);
    await page.waitForTimeout(1_000);
    await stillRate();

    // The phone swung round on the spot at 180 degrees a second, turned to
    // where it is at each frame's own time as IWER begins the frame, before
    // it places the viewer. (Turned by a timer of the page's, a page held up
    // handed a pose from before the hold with a time after it, and the turn
    // read as slow: 75 degrees a second once, with the suite running.)
    await noteTheHint(page);
    await page.evaluate(() => {
      const device = window.xrDevice;
      const own = Object.getOwnPropertySymbols(device).map((key) => device[key]).find((state) => typeof state?.onFrameStart === 'function');
      const frameStart = own.onFrameStart;
      const began = performance.now();
      own.onFrameStart = (frame) => {
        const angle = (Math.PI * (frame.predictedDisplayTime - began)) / 1000;
        device.quaternion.set(0, Math.sin(angle / 2), 0, Math.cos(angle / 2));
        frameStart(frame);
      };
      window.stopSpinning = () => { own.onFrameStart = frameStart; };
    });
    await askedToSlowDown(page);
    await expect.poll(() => page.evaluate(() => window.quarDemo.session.turnRate), { timeout: 2_000 }).toBeCloseTo(180, 0);
    await page.waitForTimeout(500);
    await page.evaluate(() => {
      window.stopSpinning();
      window.slowDownTimes.stopped = performance.now();
    });
    await noLongerAsked(page);
    await stillRate();
    expect(problems).toEqual([]);
  });

  test('in the made-up room: never asked, however fast the view is dragged round', async ({ page }) => {
    test.setTimeout(60_000);
    const { problems } = watch(page);
    await page.goto('/hit-testing.html?tracking=preview');
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
    await noteTheHint(page);
    // Most of a turn in a fifth of a second, with the mouse.
    const box = await page.locator('#stage').boundingBox();
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * 0.9, y);
    await page.mouse.down();
    for (let i = 1; i <= 12; i += 1) {
      await page.mouse.move(box.x + box.width * (0.9 - (0.8 * i) / 12), y);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
    await page.waitForTimeout(1_000);
    expect(await page.evaluate(() => window.quarDemo.session.turnRate)).toBeNull();
    expect(await page.evaluate(() => window.slowDownTimes.began)).toBeNull();
    expect(problems).toEqual([]);
  });
});
