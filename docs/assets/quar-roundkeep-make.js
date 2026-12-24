/**
 * Roundkeep: a splat trained on this device, on its own graphics chip (WebGPU),
 * from pictures whose cameras are known. The trainer is Splat.js (MIT, Stratum1
 * GmbH; `sdk/vendor-splat-js.mjs`); nothing leaves the device.
 *
 * 1. The pictures are read and shrunk; the trainer's own solver works out the
 *    lens and the exact places from them, beginning where the engine had the
 *    cameras, and its room is laid back on the engine's.
 * 2. The first splats go where the pictures were found to share a point, and on
 *    the thing itself wherever a depth can be measured. They are trained: moved,
 *    coloured, split and dropped until the pictures come out of them. Every ten
 *    steps are shown.
 * 3. What is chosen can be sharpened: trained on, against windows cut round it
 *    from the pictures at their full size, the room round it left as it is.
 *
 * A phone takes the graphics from a page that is left, that holds them long, or
 * for reasons of its own: a copy of the splats is kept as they grow, and the
 * training goes on from it, on new graphics where they are to be had, with the
 * page loaded again where they are not.
 */

import { cutWindows, linedUp, middlesOf, seenByWindows } from './quar-roundkeep-windows.js?v=93153c3524';
import { lensSeen, picturePairs, settle } from './quar-roundkeep-settle.js?v=a8cfa224e1';
import { insideOf, trimmed } from './quar-roundkeep-trim.js?v=c985357e54';
import { depthPoints, smallPicture, splatsOf } from './quar-roundkeep-depth.js?v=54a0945cb4';

/** Splat.js, fetched once. */
export const loadTrainer = () => import('./vendor/splat-js/b2959ff/splat.module.min.js');

/** Whether this browser can train at all: null where it can, else why not, for people. */
export async function whyNot() {
  if (!navigator.gpu) return 'This browser has no WebGPU, which making a splat needs. Safari has it from iOS 26, Chrome on most phones from Android 12.';
  const adapter = await navigator.gpu.requestAdapter().catch(() => null);
  return adapter ? null : 'This browser found no graphics chip that it can make a splat with.';
}

const SETTINGS = {
  /** The pictures' longer side in the first training, in pixels. */
  side: 640,
  /** The most splats in the first training, and in the sharpening (at 142,000, with room taken for 300,000, an iPhone stopped). */
  splats: 80_000,
  sharpSplats: 150_000,
  /** The first splats: so many that a phone can turn them over quickly, however many points there are. */
  seeds: [12_000, 20_000],
  /** And so many more at most where a depth was measured within the ring. */
  depths: 10_000,
  /** Every so many steps splats are split and dropped. */
  refineEvery: 250,
  /** Steps shown together. */
  shownEvery: 10,
  /** Steps of the sharpening, windows no longer than so many pixels, and so many pixels in all. */
  sharpen: 6000,
  longest: 900,
  pixels: 28e6,
  /** A copy after so many steps, the first of them early: until then there is nothing to go on from. */
  firstCopy: 200,
  copyEvery: 1000,
  /** Graphics that say nothing for so long are taken to have stopped, in milliseconds. */
  silence: 15_000,
};
/** Of the pictures, every so many-th is never trained on: how well the splat looks is measured on those. */
const UNSEEN = 8;

const count = (n) => Math.round(n).toLocaleString('en-GB');
const later = (ms) => new Promise((done) => { setTimeout(done, ms); });

/** What is asked of the graphics, or an error where they never answer: on a lost device it can wait for ever. */
function within(ms, promise) {
  let late;
  const silence = new Promise((_, no) => { late = setTimeout(no, ms, new Error('the graphics did not answer')); });
  return Promise.race([promise, silence]).finally(() => clearTimeout(late));
}

/** A picture's pixels in bytes, red, green, blue and whether there is one: the edges of a straightened picture are empty, below nought. */
function packed({ rgb }) {
  const out = new Uint8ClampedArray((rgb.length / 3) * 4);
  for (let i = 0, o = 0; i < rgb.length; i += 3, o += 4) {
    out[o] = rgb[i] * 255;
    out[o + 1] = rgb[i + 1] * 255;
    out[o + 2] = rgb[i + 2] * 255;
    out[o + 3] = rgb[i] < 0 ? 0 : 1;
  }
  return out;
}

function unpacked(bytes) {
  const rgb = new Float32Array((bytes.length / 4) * 3);
  for (let o = 0, i = 0; o < bytes.length; o += 4, i += 3) {
    rgb[i] = bytes[o + 3] ? bytes[o] / 255 : -1;
    rgb[i + 1] = bytes[o + 1] / 255;
    rgb[i + 2] = bytes[o + 2] / 255;
  }
  return rgb;
}

const eyeOf = (R, t) => [0, 1, 2].map((c) => -(R[c] * t[0] + R[3 + c] * t[1] + R[6 + c] * t[2]));

export class Making {
  /**
   * It is shown on `canvas`. What it tells the page:
   * - `say(words)`: what it does now.
   * - `grew({ iter, goal, share, left, splats, db })`: ten more steps were made; `left` in milliseconds.
   * - `trained({ splats, db, pace })`: it is done, and `whole` is there to be trimmed.
   * - `keep(state)`: a copy to be kept on the device; a promise.
   * - `reload(line, iter)`: only the page loaded again will get graphics; it goes on from the last copy.
   * - `lens(degrees)`: what the phone's camera sees along the longer side of its picture, by the pictures themselves.
   * - `failed(error)`, `note(line)`.
   */
  constructor(canvas, page, settings = {}) {
    this.canvas = canvas;
    this.page = page;
    this.settings = { ...SETTINGS, ...settings };
    this.done = false;
    this.busy = false;
    this.lost = 0;
    this.over = new AbortController();
    this.camera = null;
  }

  // ------------------------------------------------------------- the beginning

  /**
   * `files` the pictures, `set` what is known of them (`Walk.gathered`), `steps`
   * how long to train. `from` a copy kept earlier: `{ iter, state, recon, steps }`,
   * gone on with where it has `steps` still to make, else only shown.
   */
  async open({ files, set }, { steps, from = null }) {
    const { page, settings } = this;
    this.files = files;
    this.set = set;
    this.goal = from?.steps ?? steps;
    this.start = 0;
    this.began = performance.now();
    await this.keepAwake();
    const { createSession, parseCameras } = await loadTrainer();
    const { frames } = set.cameras;
    // Pictures taken while the phone was held still are all sharp: by its count
    // of edges the plain back of a thing was "blurry", and left out.
    const allStill = frames.every(({ smear }) => smear <= 4);
    this.session = createSession({
      maxIters: this.goal,
      evalSplit: UNSEEN,
      holdout: -1,
      lowMem: true,
      maxViewW: this.canvas.width,
      maxViewH: this.canvas.height,
      refineEvery: settings.refineEvery,
      frames: { alphaMask: false, trainMaxDim: settings.side, featMaxDim: settings.side },
      ...(set.own ? { excludeBlurry: !allStill } : {}),
      trainer: { maxSplats: settings.splats, capMult: 1000, shDeg: 1 },
    });
    this.listen();
    page.say('Reading the pictures…');
    const cameras = parseCameras({ ...set.cameras, frames });
    // A set made here says exactly where its cameras are; a walk's are settled first.
    await this.session.load(files.map((file, i) => (set.own ? { source: file, name: file.name, pose: { R: cameras[i].R, t: cameras[i].t } } : file)));
    this.tell(`Pictures read in ${this.seconds()}`);
    if (from) this.session.useReconstruction(from.recon);
    else if (!set.own || !(await this.settled(cameras))) {
      const points = set.points.map(([x, y, z, r, g, b]) => ({ X: [x, y, z], rgb: [r / 255, g / 255, b / 255] }));
      this.session.useKnownCameras(cameras, { points });
    }
    const { session } = this;
    const [fewest, most] = settings.seeds;
    session.opts.initTarget = Math.min(most, Math.max(fewest, 3 * session.recon.points.length));
    // The pictures go to the graphics chip and are dropped here: a quarter of
    // their size is kept, for a new chip where one is needed.
    this.small = session.frames.map(packed);
    const more = from ? null : await this.measured(set.crop).catch((error) => this.tell(`No depths: ${error.message}`));
    page.say('Placing the first splats…');
    if (from) await session.seedFrom(from.state, { iter: from.iter });
    else if (session.deviceLost) await session.recover();
    else await session.seed(more ? { appendGaussians: more } : {});
    this.attach();
    if (from && !from.steps) {
      this.start = from.iter;
      await this.finished({ splats: from.state.n, db: null, pace: null });
      return;
    }
    this.clocked = 0;
    if (from) {
      this.clocked = from.iter;
      this.copy = { iter: from.iter, state: from.state };
      this.tell(`Going on from step ${count(from.iter)} of ${count(this.goal)}, the page loaded again`);
    }
    this.first = performance.now();
    await this.timed();
    this.wire();
    this.watch();
    session.start();
  }

  seconds(from = this.began) {
    return `${((performance.now() - from) / 1000).toFixed(1)} s`;
  }

  tell(line) {
    this.page.note(line);
  }

  /** The screen stays on: a phone that sleeps takes the graphics away. */
  async keepAwake() {
    try {
      this.awake = await navigator.wakeLock?.request('screen');
    } catch {
      // It may go dark.
    }
  }

  /** The trainer's own events, and the page being left and come back to. */
  listen() {
    const { session } = this;
    const { signal } = this.over;
    session.on('log', (line) => {
      this.tell(`  ${line}`);
      // Just after new graphics that is a last frame of the old ones: asked
      // first whether they answer.
      if (/^frame loop: /.test(line) && !document.hidden) this.wake(performance.now() - (this.renewed ?? 0) > 3000);
    });
    session.on('metrics', (metrics) => {
      if (this.done) return;
      this.last = metrics;
      const { firstCopy, copyEvery } = this.settings;
      if (this.copy ? metrics.iter - this.copy.iter >= copyEvery : metrics.iter >= firstCopy) this.keepCopy().catch(() => {});
    });
    session.on('event', (event) => {
      if (event.kind === 'device-lost') {
        this.tell(`The phone took the graphics away at step ${event.iter}`);
        if (session.trainer && !document.hidden) this.wake();
      } else if (event.kind === 'train-complete' && !this.done) {
        this.complete(event).catch((error) => this.page.failed(error));
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (!session.trainer) return;
      if (document.hidden) {
        this.tell(`The page was left at step ${count(session.trainer.iter)}`);
        session.pause();
        return;
      }
      if (!this.done) this.keepAwake();
      this.wake();
    }, { signal });
  }

  /** The lens and the exact places from the pictures themselves, beginning where the engine had the cameras, and laid back in its room. */
  async settled(cameras) {
    const { session, settings, set } = this;
    this.page.say('Working out the lens and the exact places from the pictures…');
    const began = performance.now();
    const { w, h, fl_x: lens } = set.cameras;
    try {
      const recon = await session.solve({
        focalPrior: lens * Math.min(1, settings.side / Math.max(w, h)),
        pairs: picturePairs(session.frames.map(({ pose }) => pose)),
      });
      const { off, most, size, cameras: placed } = settle(recon, cameras);
      const found = recon.cams[0].f / (session.frames[0].fw / w);
      this.tell(`Settled in ${this.seconds(began)}: ${placed} of ${cameras.length} pictures, ${count(recon.points.length)} points, lens ${lens.toFixed(0)} to ${found.toFixed(0)} px, places moved ${(off * 100).toFixed(1)} cm (most ${(most * 100).toFixed(1)})`);
      const degrees = lensSeen({ f: found, longer: Math.max(w, h), placed, count: cameras.length });
      if (degrees && size > 0) this.page.lens(degrees);
      if (placed >= 0.7 * cameras.length && size > 0) return true;
      this.tell("Too few of them: the engine's own places are used");
    } catch (error) {
      this.tell(`Not settled (${error.message}): the engine's own places are used`);
    }
    return false;
  }

  /**
   * More places to begin from, within the ring: the depth of many pixels,
   * measured between pictures whose cameras are known. (A trick of people who
   * make splats by hand, too: the points found on the way are the best seeds.)
   */
  async measured(trim) {
    const { session, settings, page } = this;
    if (settings.depths < 100) return null;
    const began = performance.now();
    const column = { ...trim, round: 1.1 * trim.round };
    const cell = column.round / 60;
    // Those it is measured by in the end are left out here as well.
    const pictures = session.recon.cams.filter(({ imgIdx }) => imgIdx % UNSEEN).map((cam) => {
      const { rgb, tw: w, th: h, fw } = session.frames[cam.imgIdx];
      return smallPicture({ rgb, w, h }, cam, fw);
    });
    const points = await depthPoints(pictures, column, {
      most: settings.depths,
      cell,
      between: async (k, n) => {
        page.say(`Measuring how far off its parts are: picture ${k} of ${n}…`);
        await later(0);
      },
    });
    this.tell(`Depths measured in ${this.seconds(began)}: ${count(points.length)} points within the ring`);
    return points.length < 100 ? null : { ...splatsOf(points, cell), note: 'where a depth was measured' };
  }

  /** How long a step takes here, and so how many are sent together: the more on their way at once, the less a step takes. */
  async timed() {
    const { session, settings } = this;
    const { trainer } = session;
    this.page.say("Getting to know this device's graphics…");
    let each = 1000;
    for (const steps of [1, 1, 4, 16]) {
      const from = performance.now();
      for (let k = 0; k < steps; k += 1) trainer.stepOnce();
      await trainer.device.queue.onSubmittedWorkDone();
      const took = performance.now() - from;
      each = took / steps;
      if (took > 4000) break;
    }
    session.opts.itersPerFrame = settings.shownEvery;
    session.opts.fenceRing = each > 60 ? 1 : each > 20 ? 2 : 4;
    this.tell(`A step takes ${each.toFixed(1)} ms`);
  }

  // ------------------------------------------------------------------ the view

  attach() {
    const { session } = this;
    session.view.attach(this.canvas);
    session.gpu.device.addEventListener('uncapturederror', ({ error }) => this.tell(`Graphics error: ${String(error?.message).slice(0, 400)}`));
    if (this.camera) this.look(this.camera);
  }

  /** Seen from there (`Orbit.camera`, for the canvas's own size). */
  look({ R, t, f, cx, cy, w, h }) {
    this.camera = { R, t, f, cx, cy, w, h };
    if (this.session?.trainer) this.session.view.setCamera({ R, t, f, cx, cy, w, h });
  }

  /**
   * The training waits while the view is turned, and no longer than a moment
   * after the last move: a finger whose end iOS never told of would keep it
   * waiting for good.
   */
  waitForFinger() {
    if (this.done || !this.session) return;
    this.session.hold(true);
    clearTimeout(this.resting);
    this.resting = setTimeout(() => this.session?.hold(false), 1200);
  }

  /** These splats shown instead of what was trained (a trimmed copy of them). */
  put(data) {
    const { trainer } = this.session;
    trainer.device.queue.writeBuffer(trainer.bufParams, 0, data);
    this.shown = data;
    if (this.camera) this.look(this.camera);
  }

  // -------------------------------------------------------------- the training

  /** What a trainer is told by this page, once more where a new one takes over: what it may not touch, and a word after every ten steps. */
  wire() {
    const { session, settings } = this;
    const { trainer } = session;
    const step = trainer.stepOnce.bind(trainer);
    Object.assign(trainer, this.limits ?? {});
    trainer.stepOnce = () => {
      step();
      if (trainer.iter % settings.shownEvery) return;
      session.view._dirty = true; // (drawn at the end of this round)
      const { iter, n } = trainer;
      trainer.device.queue.onSubmittedWorkDone().then(() => this.grew(iter, n)).catch(() => {});
    };
  }

  grew(iter, splats) {
    if (this.done) return;
    const spent = performance.now() - this.first;
    const made = Math.max(1, iter - this.clocked);
    // By the pace of the last while: the more splats, the slower.
    this.paces = [...(this.paces ?? []), [iter, performance.now()]].slice(-60);
    const [old, now] = [this.paces[0], this.paces.at(-1)];
    const each = now[0] > old[0] ? (now[1] - old[1]) / (now[0] - old[0]) : spent / made;
    this.page.grew({
      iter, goal: this.goal, splats,
      share: (iter - this.start) / Math.max(1, this.goal - this.start),
      left: each * (this.goal - iter),
      db: this.last?.psnrTrain ?? null,
    });
  }

  /** Enough: what there is, is it. */
  stop() {
    this.session?.finish().catch((error) => this.page.failed(error));
  }

  async complete({ iter, splats }) {
    this.done = true;
    const spent = performance.now() - this.first;
    const pace = ((iter - this.clocked) / spent) * 1000;
    this.tell(`Trained: ${count(iter - this.clocked)} steps in ${this.seconds(this.first)} (${pace.toFixed(0)} a second), ${count(splats)} splats`);
    this.page.say('Looking how good it is…');
    // Copied before anything else is asked of the graphics: they may go at any time.
    await this.keepCopy().catch(() => {});
    const unseen = await this.surely(() => this.session.evalTestPsnr());
    if (unseen) this.tell(`Against ${unseen.frames.length} pictures it never saw: ${unseen.psnr.toFixed(2)} dB${Number.isFinite(this.last?.psnrTrain) ? `; against its own: ${this.last.psnrTrain.toFixed(2)} dB` : ''}`);
    await this.finished({ splats, db: unseen?.psnr ?? null, pace });
    this.awake?.release?.();
  }

  /** Done: the splats are read back, to be trimmed. */
  async finished(said) {
    this.done = true;
    const state = await this.surely(() => this.session.exportRawState());
    if (!state) {
      // The copy on the device is as far as this: the page loaded again has it.
      this.reload('The graphics did not give the splats back');
      return;
    }
    this.whole = { data: state.data, n: state.n };
    this.page.trained(said);
  }

  /** A copy of the splats as they stand, on the device too: iOS stops a page's graphics when it is left, at times for good. */
  async keepCopy() {
    if (this.copying) return;
    this.copying = true;
    const { session } = this;
    try {
      const { iter } = session.trainer;
      const state = await session.exportRawState();
      this.copy = { iter, state };
    } finally {
      this.copying = false;
    }
    const cams = this.full?.cams ?? session.recon.cams;
    const steps = this.done || this.full ? null : this.goal;
    await this.page.keep({ iter: this.copy.iter, state: this.copy.state, recon: { ...session.recon, cams }, steps });
  }

  /** Asked of the graphics when the training is done; again where they went in the middle of it, once they are back. Null where it cannot be had. */
  async surely(ask) {
    for (let k = 0; k < 3; k += 1) {
      try {
        return await within(60_000, ask());
      } catch (error) {
        this.tell(`Asked again: ${error.message}`);
      }
      for (let waited = 0; waited < 600 && (document.hidden || this.busy || this.session.deviceLost); waited += 1) await later(500);
    }
    return null;
  }

  // ------------------------------------------------- graphics that go or are silent

  /** Graphics that say nothing at all: no error, no loss, only no answer. */
  watch() {
    if (this.watching) return;
    let heard = { iter: -1, at: performance.now() };
    let patience = this.settings.silence;
    // The longest a round took here: a slow machine is not a silent one.
    let slowest = 0;
    let quietAt = -1;
    this.watching = setInterval(() => {
      const { session } = this;
      const iter = session.trainer?.iter ?? -1;
      const now = performance.now();
      if (this.done || this.busy || document.hidden || iter < 0 || iter !== heard.iter) {
        if (heard.iter >= 0 && iter > heard.iter && !this.busy) slowest = Math.max(slowest, now - heard.at);
        heard = { iter, at: now };
        return;
      }
      // The first round is the longest, every program of the trainer being made
      // in it; and after the last one all that was asked for is waited for.
      const long = !slowest || iter >= this.goal;
      if (now - heard.at < Math.max(long ? 4 * patience : patience, (long ? 20 : 5) * slowest)) return;
      // Twice at the same place: new graphics fell silent before they got as
      // far, and only a page loaded again gets any that work.
      const twice = iter <= quietAt;
      if (twice) patience *= 2;
      quietAt = Math.max(quietAt, iter);
      const waits = !session._framePending;
      const why = session._held ? 'it was held by a finger' : waits ? 'the graphics do not answer' : 'the page draws nothing';
      const line = `No round for ${((now - heard.at) / 1000).toFixed(0)} s at step ${count(iter)}: ${why}`;
      heard = { iter: -1, at: now };
      this.tell(line);
      if (session._held) session.hold(false);
      else if (!waits) this.wake();
      else if (twice) this.reload(line);
      else this.wake(true);
    }, 1000);
  }

  reload(line) {
    this.busy = true;
    this.session.pause();
    this.page.reload(line, this.copy?.iter ?? null);
  }

  /** Back on the page, or the graphics were taken away: on with the same trainer where it still answers, or with a new one from the last copy. */
  async wake(stalled = false) {
    if (this.busy) return;
    this.busy = true;
    const { session, page } = this;
    const began = performance.now();
    try {
      if (!this.done) page.say('Going on where it was…');
      Object.assign(session, { training: false, _fences: [], _framePending: false });
      if (stalled) this.copying = false;
      const answers = !stalled && !session.deviceLost && await within(4000, session.trainer.sanityProbe()).catch(() => false);
      // What was being read back ends first, where it still can: two at once fail.
      if (answers) await within(4000, session._metricsLock).catch(() => {});
      session._metricsLock = null;
      if (!answers) {
        this.lost += 1;
        // It stalled at 142,000 splats, twice: no more of them than there were
        // at the last copy. Nor where the graphics go for a second time.
        if (stalled || this.lost > 1) this.limits = { ...this.limits, growLimit: this.copy?.state?.n ?? 20_000 };
        if (!(await this.onNewGraphics())) return;
      }
      if (this.camera) this.look(this.camera);
      this.tell(`Back at step ${count(session.trainer.iter)}, ${answers ? 'with the same graphics' : 'from the last copy, with new graphics'}, after ${this.seconds(began)}`);
      if (!this.done) session.start();
    } catch (error) {
      page.failed(error);
    } finally {
      this.busy = false;
    }
  }

  /** New graphics, asked for up to four times. False where only the page loaded again will get any. */
  async onNewGraphics() {
    for (let k = 1; ; k += 1) {
      try {
        await within(45_000, this.anew(this.copy?.state, this.copy?.iter));
        break;
      } catch (error) {
        if (k === 4 || /did not answer/.test(error.message)) {
          this.reload(`No new graphics: ${error.message}`);
          return false;
        }
        this.page.say('Asking for the graphics again…');
        await later(1500 * k);
      }
    }
    if (this.done && this.shown) this.put(this.shown);
    return true;
  }

  /** A new trainer on a new device, going on from these splats; without any, from the beginning. */
  async anew(state, iter) {
    const { session } = this;
    this.copying = false;
    try {
      session.gpu.onLost = () => {};
      session.gpu.dispose();
    } catch {
      // Gone already.
    }
    // One at a time, as they are asked for: all of them at once are large.
    session.frames.forEach((frame, i) => Object.defineProperty(frame, 'rgb', { configurable: true, get: () => unpacked(this.small[i]), set: () => {} }));
    Object.assign(session, { _lost: false, gpu: null, trainer: null });
    if (state) await session.seedFrom(state, { iter });
    else await session.recover();
    for (const frame of session.frames) Object.defineProperty(frame, 'rgb', { configurable: true, writable: true, value: null });
    this.wire();
    this.attach();
    this.renewed = performance.now();
  }

  // ------------------------------------------------------------ the sharpening

  /** How far across a pixel is on the thing, in metres, as its pictures see it. */
  pixelOn({ at, from, to }) {
    const { cams } = this.session.recon;
    const middle = [at[0], (from + to) / 2, at[1]];
    const far = cams.map(({ R, t }) => Math.hypot(...eyeOf(R, t).map((v, c) => v - middle[c]))).sort((a, b) => a - b)[cams.length >> 1];
    const [frame] = this.session.frames;
    return far / (cams[0].f * (frame.tw / frame.fw));
  }

  /**
   * Trained on, with new splats only inside `trim`: the room round it stays as
   * it is, behind the thing.
   */
  async sharpen(trim) {
    if (!this.done || this.busy) return;
    const { session, settings, page } = this;
    const more = settings.sharpen;
    this.put(this.whole.data);
    this.shown = null;
    // Nothing else begins a new trainer meanwhile.
    this.busy = true;
    try {
      this.start = session.trainer.iter;
      try {
        await this.atFullSize(trim, await session.exportRawState(), this.start);
        await this.keepCopy();
      } catch (error) {
        if (!session.trainer) throw error;
        this.tell(`Not at their full size: ${error.message}`);
      }
    } finally {
      this.busy = false;
    }
    const { trainer } = session;
    const { at, round, from, to } = trim;
    const keepOut = (x, y, z) => Math.hypot(x - at[0], z - at[1]) > round * 1.05 || y < from - 0.05 * round || y > to * 1.05;
    // No more than a thing of that size has room for: two splats for every five
    // pixels its outside covers, as its pictures see it. (A figure of 25 cm had
    // grown to 142,000, far finer than its pictures, and five times slower.)
    const pixel = this.pixelOn(trim);
    const outside = 2 * Math.PI * round * (Math.max(0.05, to - from) + round);
    const room = Math.max(10_000, Math.round((0.4 * outside) / pixel ** 2));
    const growLimit = Math.max(trainer.n, Math.min(this.full ? settings.sharpSplats : settings.splats, trainer.n + room));
    this.limits = { keepOut, growLimit };
    Object.assign(trainer, this.limits);
    // Shorter commands for more splats: iOS takes the graphics from a page that holds them long.
    if (growLimit > 90_000) session.opts.itersPerFrame = settings.shownEvery / 2;
    this.last = null;
    this.paces = [];
    this.done = false;
    this.first = performance.now();
    this.clocked = this.start;
    this.tell(`Sharpening inside: ${count(more)} more steps from ${count(this.start)}, ${count(trainer.n)} splats, up to ${count(growLimit)}; a pixel is ${(pixel * 1000).toFixed(2)} mm there`);
    page.say('Sharpening what is inside…');
    await this.keepAwake();
    this.watch();
    this.goal = session.continueFor(more - (session.opts.maxIters - this.start));
    // Left meanwhile: it begins as one comes back.
    if (document.hidden) session.pause();
    else if (session.deviceLost) this.wake();
  }

  /** From here on the pictures are windows round the thing, cut from them as they were taken, and the room that none of them shows is dropped. */
  async atFullSize(trim, state, iter) {
    const { session, settings, page, files } = this;
    const began = performance.now();
    const inside = insideOf(trim);
    // All the windows lie in one buffer, four bytes a pixel: no larger than
    // this device's graphics allow.
    const room = (session.trainer?.bindLimit ?? 128 * 2 ** 20) / 4;
    const full = this.full ?? { cams: session.recon.cams, frames: session.frames };
    const cut = await cutWindows({
      files,
      recon: { ...session.recon, cams: full.cams },
      frames: full.frames,
      points: middlesOf(state, inside),
      longest: settings.longest,
      most: Math.min(settings.pixels, 0.98 * room),
      told: (k, n) => page.say(`Cutting it out of the pictures at their full size: ${k} of ${n}…`),
    });
    if (cut.cams.length < 12) throw new Error('too few of the pictures show it');
    this.full = full;
    const near = seenByWindows(cut.cams, cut.frames, state, inside);
    // Never seen are the same pictures as before, wherever they stand in the row now.
    session.opts.evalFrames = files.filter((_, i) => i % UNSEEN === 0).map(({ name }) => name);
    session.opts.lossCams = (cam) => !cam.poor;
    this.small = cut.frames.map(({ bytes }) => bytes);
    session.recon.cams = cut.cams;
    session.frames = cut.frames;
    // `camGrads`: which way a camera would have to move is worked out too, which `linedUp` needs.
    Object.assign(session.opts.trainer, { maxSplats: settings.sharpSplats, camGrads: true });
    this.tell(`${cut.frames.length} windows round it (${cut.left} pictures show too little), ${(cut.pixels / 1e6).toFixed(1)} million pixels, ${cut.scale === 1 ? 'as taken' : `${Math.round(cut.scale * 100)}% of the size taken`}, in ${this.seconds(began)}; ${count(near.n)} of ${count(state.n)} splats stay`);
    await this.anew(near, iter);
    try {
      await this.lineUp(cut);
    } catch (error) {
      // The graphics went meanwhile: new ones, and all the pictures are used as they are.
      this.tell(`Which pictures fit could not be seen: ${error.message}`);
      await this.anew(near, iter);
    }
  }

  /**
   * How well each picture fits: one whose camera is a little wrong would only
   * blur the thing. Those that fit much worse are not left out at once, being
   * often the ones of the back: their cameras are lined up first.
   */
  async lineUp(cut) {
    const { session, page } = this;
    const { trainer } = session;
    const fit = [];
    for (let i = 0; i < cut.cams.length; i += 1) {
      page.say(`Looking which pictures fit: ${i + 1} of ${cut.cams.length}…`);
      fit.push(await within(15_000, session._locked(() => trainer.evalCamPsnr(i))));
    }
    const middle = [...fit].sort((a, b) => a - b)[fit.length >> 1];
    const poor = fit.flatMap((v, i) => (v < middle - 3 ? [i] : []));
    const said = [];
    for (const [k, i] of poor.entries()) {
      page.say(`Lining up the cameras that are a little off: ${k + 1} of ${poor.length}…`);
      const cam = cut.cams[i];
      const { R, t, psnr } = await within(60_000, session._locked(() => linedUp(trainer, i)));
      if (psnr <= fit[i] + 0.3) continue;
      const [was, now] = [eyeOf(cam.R, cam.t), eyeOf(R, t)];
      said.push(`${cut.frames[i].name}: ${fit[i].toFixed(1)} to ${psnr.toFixed(1)} dB by ${(1000 * Math.hypot(...was.map((v, c) => v - now[c]))).toFixed(0)} mm`);
      fit[i] = psnr;
      const meta = trainer.camMeta[i];
      Object.assign(cam, { R: [...R], t: [...t] });
      Object.assign(meta, { R: [...R], t: [...t] });
      trainer.camUniforms[i] = trainer._camUniform(meta, 1, meta.offset, i);
    }
    const out = poor.filter((i) => fit[i] < middle - 5);
    if (out.length < fit.length / 4) {
      for (const i of out) {
        cut.cams[i].poor = true;
        trainer.excluded.add(i);
      }
    }
    this.tell(`The pictures fit by ${middle.toFixed(1)} dB; ${poor.length} much worse than the rest${said.length ? `, lined up ${said.join(', ')}` : ''}${out.length ? `; left out ${out.map((i) => cut.frames[i].name).join(', ')}` : ''}`);
    if (this.camera) this.look(this.camera);
  }

  // -------------------------------------------------------------------- the end

  /** The column round what is kept, shown: the rest is faint. How many splats are inside. */
  preview(trim) {
    const { data, kept } = trimmed(this.whole, trim, 0.1);
    this.put(data);
    return kept;
  }

  /** What is inside `trim`, as a .ply file's bytes (as the trainer writes it: what was trimmed away is not in it). */
  async ply(trim) {
    this.put(trimmed(this.whole, trim, 0).data);
    const blob = await this.surely(() => this.session.exportPlyBlob());
    if (!blob) throw new Error('the graphics did not give the splats back');
    return new Uint8Array(await blob.arrayBuffer());
  }

  /** The graphics are given back. */
  close() {
    this.over.abort();
    this.done = true;
    this.busy = true;
    clearInterval(this.watching);
    clearTimeout(this.resting);
    this.awake?.release?.();
    try {
      this.session?.dispose();
    } catch {
      // Gone already.
    }
    this.session = null;
  }
}
