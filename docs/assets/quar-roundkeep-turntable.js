/**
 * Roundkeep: a finished scan on a turntable, drawn by Spark in Three.js; the
 * small picture of it for the shelf, and a video of one whole turn to share.
 *
 * Handed the page's Three.js and Spark's classes, a canvas and an `Orbit` on it.
 */

import { SplatPiece } from './quar-splat.js?v=eb2ef74043';
import { canRecord, videoTypeFor } from './quar-sdk.js?v=a87f08df81';
import { farFor, VIEW_DEG, WHOLE } from './quar-roundkeep-orbit.js?v=0ba618830c';

/** One turn of the video, in seconds, and its size: upright, as phones show videos. */
const TURN_S = 6;
const CLIP = { width: 1080, height: 1920 };
const CLIP_BITS = 8_000_000;
/** The shelf's small picture. */
const SMALL = { width: 480, height: 600 };
/** Turning by itself on the table, in radians a second. */
const SPIN = 0.35;
/** The view of the small picture. */
const FROM = { turn: 0.55, rise: 0.32 };

export class Turntable {
  constructor({ THREE, SparkRenderer, SplatMesh, canvas, orbit }) {
    Object.assign(this, { THREE, canvas, orbit });
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false });
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(VIEW_DEG, 1, 0.01, 100);
    this.spark = new SparkRenderer({ renderer: this.renderer, maxStdDev: Math.sqrt(6) });
    this.scene.add(this.spark);
    this.piece = new SplatPiece(THREE, SplatMesh);
    this.scene.add(this.piece.root);
    this.scene.add(this.table = this.makeTable());
    this.filming = false;
    this.running = false;
    this.last = 0;
    this.logo = Object.assign(new Image(), { src: new URL('./quar-logo.svg', import.meta.url).href });
  }

  /** The table: the scanner's own ring of lights, all of them lit. */
  makeTable() {
    const { THREE } = this;
    const table = new THREE.Group();
    const paint = (colour, opacity) => new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
    table.add(new THREE.Mesh(new THREE.RingGeometry(0.985, 1, 128).rotateX(-Math.PI / 2), paint(0xc8a5ff, 0.55)));
    const beads = new THREE.InstancedMesh(new THREE.CircleGeometry(0.022, 16).rotateX(-Math.PI / 2), paint(0xc8a5ff, 0.9), 36);
    const at = new THREE.Matrix4();
    for (let i = 0; i < 36; i += 1) beads.setMatrixAt(i, at.makeTranslation(1.07 * Math.sin((i * Math.PI) / 18), 0, 1.07 * Math.cos((i * Math.PI) / 18)));
    table.add(beads);
    table.renderOrder = -2;
    for (const part of table.children) part.renderOrder = -2;
    return table;
  }

  /** A scan's .spz stood on the table, and the view set on it, in what is `free` of it. Its size in metres. */
  async show(bytes, name, free = WHOLE) {
    const { piece, table, orbit } = this;
    await piece.load({ bytes, fileName: 'scan.spz', name });
    const { size } = piece;
    table.scale.setScalar(0.62 * Math.max(size.x, size.z, 0.35 * size.y));
    table.position.y = -0.002 * size.y;
    orbit.set({ at: [0, 0.5 * size.y, 0], far: this.farFor(this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight), free), free, ...FROM });
    if (!orbit.calm) orbit.spin = SPIN;
    this.start();
    return size;
  }

  /** From how far off all of it is seen, its table too, in what is `free` of a picture of that shape. */
  farFor(aspect, free) {
    const { size } = this.piece;
    return farFor(2.3 * this.table.scale.x, 1.15 * size.y + 0.5 * this.table.scale.x, aspect, free);
  }

  start() {
    if (this.running) return;
    this.running = true;
    const step = (now) => {
      if (!this.running) return;
      requestAnimationFrame(step);
      const passed = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      if (this.filming) return;
      const { orbit } = this;
      if (orbit.spin && !document.hidden) orbit.turn += orbit.spin * passed;
      this.fit(this.canvas.clientWidth, this.canvas.clientHeight, Math.min(window.devicePixelRatio || 1, 2));
      this.draw(orbit.free);
    };
    this.last = performance.now();
    requestAnimationFrame(step);
  }

  stop() {
    this.running = false;
  }

  fit(width, height, ratio) {
    const { renderer, camera } = this;
    if (width < 1 || height < 1) return;
    const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)];
    if (this.canvas.width === w && this.canvas.height === h) return;
    renderer.setPixelRatio(1);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
  }

  /** With what is looked at in the middle of what is `free` of the picture. */
  draw(free = WHOLE, far = this.orbit.far) {
    const { camera, renderer, scene, orbit, canvas } = this;
    const { ahead, at } = orbit;
    camera.position.set(...at.map((v, i) => v - ahead[i] * far));
    camera.lookAt(...at);
    camera.near = far / 50;
    camera.far = far * 20;
    const { width, height } = canvas;
    camera.setViewOffset(width, height, (0.5 - free.across) * width, (0.5 - free.down) * height, width, height);
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
  }

  /** What stands on the canvas put before the studio's backdrop, on `film`. */
  compose(film, words) {
    const pen = film.getContext('2d');
    const { width: w, height: h } = film;
    const light = pen.createRadialGradient(w / 2, h * 0.46, 0, w / 2, h * 0.46, h * 0.62);
    light.addColorStop(0, '#3a2a63');
    light.addColorStop(0.55, '#1d1433');
    light.addColorStop(1, '#130c22');
    pen.fillStyle = light;
    pen.fillRect(0, 0, w, h);
    pen.drawImage(this.canvas, 0, 0, w, h);
    if (!words) return;
    const u = w / 1080;
    pen.textAlign = 'left';
    pen.textBaseline = 'alphabetic';
    pen.fillStyle = '#eef0ff';
    pen.font = `800 ${58 * u}px "Atkinson Hyperlegible Next", system-ui, sans-serif`;
    pen.fillText(words.name, 72 * u, h - 176 * u, w - 144 * u);
    pen.fillStyle = '#a99fbe';
    pen.font = `500 ${36 * u}px "Atkinson Hyperlegible Next", system-ui, sans-serif`;
    pen.fillText(words.line, 72 * u, h - 116 * u, w - 144 * u);
    if (this.logo.complete && this.logo.naturalWidth) pen.drawImage(this.logo, 60 * u, 72 * u, 270 * u, (270 * u * 270) / 830);
  }

  /** The canvas drawn at another size for a while, by itself: `act(film)` between. */
  async apart({ width, height }, act) {
    const film = Object.assign(document.createElement('canvas'), { width, height });
    this.filming = true;
    const { turn, rise, spin } = this.orbit;
    try {
      this.fit(width, height, 1);
      return await act(film);
    } finally {
      Object.assign(this.orbit, { turn, rise, spin });
      this.filming = false;
    }
  }

  /** So many frames drawn: Spark sorts its splats beside the page, for the frame after. */
  async drawn(frames, far) {
    for (let i = 0; i < frames; i += 1) {
      this.draw(WHOLE, far);
      await new Promise((done) => { requestAnimationFrame(done); });
    }
    this.draw(WHOLE, far);
  }

  /** The small picture for the shelf, a JPEG's bytes. */
  picture() {
    return this.apart(SMALL, async (film) => {
      Object.assign(this.orbit, FROM);
      await this.drawn(8, this.farFor(SMALL.width / SMALL.height, { ...WHOLE, high: 0.86, broad: 0.94 }));
      this.compose(film, null);
      const blob = await new Promise((done) => { film.toBlob(done, 'image/jpeg', 0.86); });
      if (!blob) throw new Error('the browser made no picture');
      return blob.arrayBuffer();
    });
  }

  /** Whether this browser can make the video. */
  get canFilm() {
    return canRecord();
  }

  /** One whole turn, as a video: `words` `{ name, line }` stand under it, `told(share)` how far it has come. */
  film(words, { told = () => {}, seconds = TURN_S, size = CLIP } = {}) {
    return this.apart(size, async (film) => {
      // Its name stands under it, and the mark over it.
      const far = this.farFor(size.width / size.height, { ...WHOLE, high: 0.66, broad: 0.92 });
      const { orbit } = this;
      const from = orbit.turn;
      orbit.rise = FROM.rise;
      await this.drawn(4, far);
      this.compose(film, words);
      const type = videoTypeFor();
      if (!type) throw new Error('this browser cannot record video');
      const stream = film.captureStream(30);
      const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: CLIP_BITS });
      const pieces = [];
      recorder.ondataavailable = ({ data }) => data.size && pieces.push(data);
      const stopped = new Promise((done, no) => {
        recorder.onstop = done;
        recorder.onerror = ({ error }) => no(error ?? new Error('the recording stopped'));
      });
      recorder.start(1000);
      const began = performance.now();
      await new Promise((done) => {
        const step = () => {
          const share = Math.min(1, (performance.now() - began) / 1000 / seconds);
          orbit.turn = from + share * 2 * Math.PI;
          this.draw(WHOLE, far);
          this.compose(film, words);
          told(share);
          if (share < 1) requestAnimationFrame(step);
          else done();
        };
        requestAnimationFrame(step);
      });
      recorder.stop();
      await stopped;
      stream.getTracks().forEach((track) => track.stop());
      return new Blob(pieces, { type: recorder.mimeType || type });
    });
  }
}
