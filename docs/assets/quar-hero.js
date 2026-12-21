/**
 * The live demo at the top of the landing page.
 *
 * A simulated room is drawn as camera frames and handed to the real engine.
 * Because the camera's true path is known, the page can show both where a
 * virtual cube belongs (dashed outline) and where the engine's pose puts it
 * (solid cube), and report the difference.
 */
import {
  SIM, makeRoom, intrinsics, truePose, project, visibleTags, quaternionToMatrix, angleBetween, createSimulation,
} from './quar-sim.js?v=a408e47a5c';

const TWO_PI = Math.PI * 2;
const FRAME_MS = 33;            // the simulated camera delivers about 30 frames a second
const CUBE_CENTRE = [0, 0.85, 4.2];
const CUBE_HALF = 0.35;         // a 0.7 m cube standing on the floor
const IDENTITY_POSE = { rotation: [0, 0, 0, 1], translation: [0, 0, 0] };

const figure = document.getElementById('live');
const canvas = document.getElementById('live-canvas');
const toggle = document.getElementById('live-toggle');
const caption = document.getElementById('live-caption');
const fields = {
  state: document.getElementById('live-state'),
  drift: document.getElementById('live-drift'),
  rotation: document.getElementById('live-rotation'),
  engine: document.getElementById('live-engine'),
};

const k = intrinsics();
const room = makeRoom();
const ctx = canvas.getContext('2d');

// ---------------------------------------------------------------- drawing

/** Display colour for a grey level of the engine's frame: ink, through violet, to lilac. */
function tint(grey) {
  const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  const ink = [12, 7, 22];
  const wall = [29, 20, 51];      // --ink-raised: the empty room
  const light = [239, 230, 255];
  if (grey <= SIM.background) return mix(ink, wall, grey / SIM.background);
  return mix(wall, light, Math.pow((grey - SIM.background) / (255 - SIM.background), 0.8));
}

/**
 * All tag textures in one small canvas. Each texture gets a one-pixel border
 * that repeats its edge, so that scaling one tag never blends in its neighbour.
 * A canvas the browser gives back after losing its graphics context is blank,
 * so the textures are put in again then: drawn only here, they were lost for
 * good, and the room showed as an empty wall behind the cube (headless
 * Chromium on a Mac loses the context a third of a second into the page).
 */
function buildAtlas() {
  const n = SIM.tagCells;
  const pitch = n + 2;
  const columns = 32;
  const rows = Math.ceil(room.length / columns);
  const atlas = document.createElement('canvas');
  atlas.width = columns * pitch;
  atlas.height = rows * pitch;
  const actx = atlas.getContext('2d');
  const image = actx.createImageData(atlas.width, atlas.height);
  room.forEach((tag, index) => {
    const ox = (index % columns) * pitch;
    const oy = Math.floor(index / columns) * pitch;
    tag.atlasX = ox + 1;
    tag.atlasY = oy + 1;
    for (let y = 0; y < pitch; y++) {
      for (let x = 0; x < pitch; x++) {
        const cx = Math.max(0, Math.min(n - 1, x - 1));
        const cy = Math.max(0, Math.min(n - 1, y - 1));
        const [r, g, b] = tint(tag.cells[cy * n + cx]);
        const o = ((oy + y) * atlas.width + ox + x) * 4;
        image.data[o] = r;
        image.data[o + 1] = g;
        image.data[o + 2] = b;
        image.data[o + 3] = 255;
      }
    }
  });
  actx.putImageData(image, 0, 0);
  atlas.addEventListener('contextrestored', () => actx.putImageData(image, 0, 0));
  return atlas;
}

const atlas = buildAtlas();
const [wallR, wallG, wallB] = tint(SIM.background);
const WALL = `rgb(${wallR}, ${wallG}, ${wallB})`;

const CUBE_CORNERS = [];
for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
  CUBE_CORNERS.push([CUBE_CENTRE[0] + sx * CUBE_HALF, CUBE_CENTRE[1] + sy * CUBE_HALF, CUBE_CENTRE[2] + sz * CUBE_HALF]);
}
// Corner index = 4*x + 2*y + z, each 0 or 1.
const CUBE_FACES = [
  { corners: [0, 1, 3, 2], fill: 'rgba(123, 63, 228, 0.82)' },  // left
  { corners: [4, 5, 7, 6], fill: 'rgba(123, 63, 228, 0.82)' },  // right
  { corners: [0, 1, 5, 4], fill: 'rgba(190, 130, 240, 0.9)' },  // top (Y points down)
  { corners: [2, 3, 7, 6], fill: 'rgba(100, 50, 190, 0.82)' },  // bottom
  { corners: [0, 2, 6, 4], fill: 'rgba(154, 79, 216, 0.86)' },  // front
  { corners: [1, 3, 7, 5], fill: 'rgba(154, 79, 216, 0.86)' },  // back
];
const CUBE_EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];

function path(points, indices) {
  ctx.beginPath();
  indices.forEach((index, i) => {
    const [u, v] = points[index];
    if (i) ctx.lineTo(u, v); else ctx.moveTo(u, v);
  });
}

/** Draw the frame for `phase`, with the cube placed by `pose`. */
function draw(phase, pose) {
  const rect = canvas.getBoundingClientRect();
  if (!rect.width) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.round(rect.width * dpr);
  const height = Math.round((rect.width * dpr * SIM.height) / SIM.width);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const scale = width / SIM.width;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.fillStyle = WALL;
  ctx.fillRect(0, 0, SIM.width, SIM.height);

  // The room, exactly as the engine is shown it, only in colour and sharper.
  const truth = truePose(phase);
  const size = SIM.tagPx;
  const n = SIM.tagCells;
  ctx.imageSmoothingEnabled = true;
  for (const { u, v, tag } of visibleTags(room, k, truth.R, truth.C)) {
    ctx.drawImage(atlas, tag.atlasX, tag.atlasY, n, n, u - size / 2, v - size / 2, size, size);
  }

  // The cube where the engine's pose puts it.
  const estimatedR = quaternionToMatrix(pose.rotation);
  const estimated = CUBE_CORNERS.map((corner) => project(k, estimatedR, pose.translation, corner));
  const faces = CUBE_FACES
    .map((face) => ({ ...face, depth: face.corners.reduce((sum, c) => sum + estimated[c][2], 0) }))
    .sort((a, b) => b.depth - a.depth);
  ctx.lineJoin = 'round';
  ctx.lineWidth = 1.25;
  ctx.strokeStyle = 'rgba(238, 240, 255, 0.55)';
  for (const face of faces) {
    path(estimated, face.corners);
    ctx.closePath();
    ctx.fillStyle = face.fill;
    ctx.fill();
    ctx.stroke();
  }

  // The outline where the cube truly belongs.
  const actual = CUBE_CORNERS.map((corner) => project(k, truth.R, truth.C, corner));
  ctx.setLineDash([5, 4]);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#eef0ff';
  for (const edge of CUBE_EDGES) {
    path(actual, edge);
    ctx.stroke();
  }
  ctx.setLineDash([]);
}

// ---------------------------------------------------------------- readout

function setField(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

function setState(state, label) {
  if (figure.dataset.state !== state) figure.dataset.state = state;
  setField(fields.state, label);
}

const window500 = { since: 0, frames: 0, drift: 0, rotation: 0, ms: 0 };

function record(now, phase, result) {
  const pose = result.pose || IDENTITY_POSE;
  const truth = truePose(phase);
  const estimatedR = quaternionToMatrix(pose.rotation);
  const a = project(k, truth.R, truth.C, CUBE_CENTRE);
  const b = project(k, estimatedR, pose.translation, CUBE_CENTRE);

  window500.frames += 1;
  window500.drift += Math.hypot(a[0] - b[0], a[1] - b[1]);
  window500.rotation += angleBetween(truth.R, estimatedR);
  window500.ms += result.ms;
  if (now - window500.since < 500) return;

  const frames = window500.frames;
  setField(fields.drift, `${(window500.drift / frames).toFixed(1)} px`);
  setField(fields.rotation, `${(window500.rotation / frames).toFixed(2)}°`);
  setField(fields.engine, `${(window500.ms / frames).toFixed(1)} ms`);
  if (result.points >= 40) setState('tracking', 'Tracking');
  else if (result.points >= 8) setState('searching', 'Few features');
  else setState('lost', 'Lost');
  Object.assign(window500, { since: now, frames: 0, drift: 0, rotation: 0, ms: 0 });
}

// ----------------------------------------------------------------- engine

/** The simulation in a worker: `{ step(phase, restart) -> Promise<result> }`. */
function startInWorker() {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./hero-worker.js?v=a408e47a5c', import.meta.url), { type: 'module' });
    let pending = null;
    const fail = (err) => {
      worker.terminate();
      if (pending) pending.reject(err);
      pending = null;
      reject(err);
    };
    worker.onerror = (event) => fail(new Error(event.message || 'The worker did not load.'));
    worker.onmessage = ({ data }) => {
      if (data.type === 'ready') {
        resolve({
          step: (phase, restart) => new Promise((done, failed) => {
            pending = { resolve: done, reject: failed };
            worker.postMessage({ type: 'step', phase, restart });
          }),
        });
      } else if (data.type === 'result') {
        const waiting = pending;
        pending = null;
        if (waiting) waiting.resolve(data);
      } else if (data.type === 'error') {
        fail(new Error(data.message));
      }
    };
  });
}

/** The same simulation on the page's own thread, for browsers without module workers. */
async function startOnPage() {
  const engine = await import('../pkg/quar_engine.js?v=a408e47a5c');
  await engine.default({ module_or_path: new URL('../pkg/quar_engine_bg.wasm?v=a408e47a5c', import.meta.url) });
  const simulation = createSimulation(engine.Tracker6DoFHandle);
  return { step: async (phase, restart) => simulation.step(phase, restart) };
}

async function startEngine() {
  try {
    return await startInWorker();
  } catch (err) {
    console.warn('Running the live demo on the page thread:', err);
    return startOnPage();
  }
}

// ------------------------------------------------------------------- loop

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let runner = null;
let playing = !reducedMotion.matches;
let visible = true;
let busy = false;
let phase = 0;
let restart = true;
let last = 0;
let shown = { phase: 0, pose: IDENTITY_POSE };

function tick(now) {
  requestAnimationFrame(tick);
  if (!runner || !playing || !visible) {
    last = now;
    return;
  }
  if (busy || now - last < FRAME_MS - 3) return;

  // Follow the clock, but never jump more than two frames' worth of motion.
  phase += (TWO_PI * Math.min(now - last, 2 * FRAME_MS)) / SIM.period;
  last = now;
  // Round and round the same path. The tracker is not restarted: the map it
  // builds on the first round is what holds the cube in place on the later
  // ones.
  if (phase >= TWO_PI) phase -= TWO_PI;

  const stepPhase = phase;
  busy = true;
  runner.step(stepPhase, restart).then(
    (result) => {
      busy = false;
      shown = { phase: stepPhase, pose: result.pose || IDENTITY_POSE };
      draw(shown.phase, shown.pose);
      record(performance.now(), stepPhase, result);
    },
    (err) => {
      console.error(err);
      runner = null;
      setState('lost', 'Stopped');
      caption.textContent = 'The live demo stopped after an error. Reload the page to restart it.';
    },
  );
  restart = false;
}

function setPlaying(next) {
  playing = next;
  toggle.textContent = playing ? 'Pause' : 'Play';
}

toggle.addEventListener('click', () => setPlaying(!playing));
setPlaying(playing);

new IntersectionObserver((entries) => {
  visible = entries[entries.length - 1].isIntersecting;
}, { threshold: 0.05 }).observe(canvas);

new ResizeObserver(() => draw(shown.phase, shown.pose)).observe(canvas);
// A canvas given back after its graphics context was lost is blank: paused,
// or with less motion asked for, nothing else would draw it again.
canvas.addEventListener('contextrestored', () => draw(shown.phase, shown.pose));

draw(shown.phase, shown.pose);
startEngine().then(
  (started) => {
    runner = started;
    toggle.disabled = false;
    setState('searching', playing ? 'Starting' : 'Paused');
    requestAnimationFrame(tick);
  },
  (err) => {
    console.error(err);
    setState('lost', 'Not running');
    caption.textContent = 'The engine did not load, so the live demo is not running. Check the connection and reload the page.';
  },
);

// ------------------------------------------------------------------- reel

// Six seconds of the demos at the top of their section: nothing of it is
// fetched until the section comes into view, it plays only while in view,
// and not by itself where less motion is asked for.
const reel = document.getElementById('reel');
const reelToggle = document.getElementById('reel-toggle');
if (reel && reelToggle) {
  let wanted = !reducedMotion.matches;
  let inView = false;
  const showReel = () => {
    reelToggle.textContent = wanted ? 'Pause' : 'Play';
    reelToggle.setAttribute('aria-label', wanted ? 'Pause the reel' : 'Play the reel');
    if (wanted && inView) reel.play().catch(() => {});
    else reel.pause();
  };
  new IntersectionObserver((entries) => {
    inView = entries.some((entry) => entry.isIntersecting);
    if (inView && !reel.getAttribute('src')) {
      reel.poster = 'assets/quar-demos.jpg';
      reel.src = 'assets/quar-demos.mp4';
      reel.preload = 'auto';
      reelToggle.hidden = false;
    }
    showReel();
  }).observe(reel);
  reelToggle.addEventListener('click', () => {
    wanted = !wanted;
    showReel();
  });
}
