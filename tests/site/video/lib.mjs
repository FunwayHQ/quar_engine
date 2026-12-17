/**
 * What the video's scripts share: where things go, the browser, a phone-sized
 * page, the demos' chrome hidden, the made-up room's view moved by script, and
 * frames stepped on a faked clock.
 *
 * Footage goes to `$QUAR_VIDEO_OUT/shots/<shot>.mp4` (30 frames a second,
 * H.264 at a quality near lossless, the frames piped straight into ffmpeg:
 * no folders of pictures), the site is the worktree's docs/ served on port 8813
 * (`node tests/site/serve.mjs docs 8813`, from the repository's root:
 * `cd tests/site && node serve.mjs ../../docs 8813`).
 */
import { createRequire } from 'node:module';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(HERE, '..', '..', '..');
export const OUT = process.env.QUAR_VIDEO_OUT || path.join(os.tmpdir(), 'quar-video');
export const SITE = process.env.QUAR_VIDEO_SITE || 'http://127.0.0.1:8813';
export const SHOTS = path.join(OUT, 'shots');

const require = createRequire(path.join(REPO, 'tests', 'site', 'package.json'));
export const { chromium } = require('@playwright/test');

/** Frames a second, everywhere. */
export const FPS = 30;
/** A phone held upright: CSS pixels and pixels per CSS pixel (1080 by 2400 pixels). */
export const PHONE = { width: 432, height: 960, dpr: 2.5 };

/** Chromium drawing with the Mac's graphics chip (the Intel one), through ANGLE's Metal. */
export const GPU_ARGS = ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu'];

/**
 * With `scale`, the browser's own pixels per CSS pixel are forced to it: a
 * screencast is then taken at that many pixels per CSS pixel. Without it the
 * screencast is taken at one pixel per CSS pixel whatever the page's ratio
 * (Chromium copies the view as it is laid out; only a screenshot draws the
 * page again at its emulated ratio).
 */
export async function launch({ gpu = true, scale = null } = {}) {
  return chromium.launch({
    args: [
      ...(gpu ? GPU_ARGS : ['--enable-unsafe-swiftshader']),
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
      ...(scale ? [`--force-device-scale-factor=${scale}`] : []),
    ],
  });
}

/** A phone-sized page; with `clock`, Playwright's clock installed before anything loads. */
export async function phonePage(browser, { width = PHONE.width, height = PHONE.height, dpr = PHONE.dpr, clock = false, log = true } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: dpr,
    isMobile: true,
    hasTouch: true,
    permissions: ['camera'],
  });
  const page = await context.newPage();
  if (log) {
    page.on('pageerror', (error) => console.log(`  page error: ${error.message}`));
    page.on('console', (message) => {
      const text = message.text();
      if (message.type() === 'error' && !/XNNPACK|GPU stall|GL Driver/.test(text)) console.log(`  console error: ${text}`);
    });
  }
  if (clock) await page.clock.install();
  return { context, page };
}

/** The demos' chrome: the start screen, readout, details, hint, buttons, brackets, the photo buttons. */
export const CHROME_CSS = `
  #start, .start, #readout, .readout, #details, .details, #hint, .hint, #actions, .actions, #dock, .dock,
  .viewfinder, .capture-rail, .capture-sheet, .capture-flash, #loading-view, #preview-link, .start-preview,
  a-enter-vr, a-enter-ar, .a-enter-vr, .a-enter-ar, .a-loader-title, .a-orientation-modal {
    visibility: hidden !important;
  }
`;

export async function hideChrome(page) {
  await page.addStyleTag({ content: CHROME_CSS });
}

/** The made-up room's view (`PreviewControls`): where the eye is, how far it has turned left, and looks up. */
export function setView(page, view) {
  return page.evaluate((view) => {
    const controls = window.quarDemo.session.backendInUse.controls;
    if (view.position) for (let i = 0; i < 3; i += 1) controls.position[i] = view.position[i];
    if (Number.isFinite(view.yaw)) controls.yaw = view.yaw;
    if (Number.isFinite(view.pitch)) controls.pitch = view.pitch;
    controls.moved = true;
  }, view);
}

export function getView(page) {
  return page.evaluate(() => {
    const controls = window.quarDemo.session.backendInUse.controls;
    return { position: [...controls.position], yaw: controls.yaw, pitch: controls.pitch };
  });
}

/** The renderer drawn at `ratio` pixels per CSS pixel (the demos stop at 2). */
export function sharpen(page, ratio = PHONE.dpr) {
  return page.evaluate((ratio) => {
    const { renderer } = window.quarDemo;
    renderer.setPixelRatio(ratio);
    window.dispatchEvent(new Event('resize'));
  }, ratio);
}

/** Click a page's button without Playwright's checks (the chrome is hidden). */
export function press(page, id) {
  return page.evaluate((id) => {
    const element = document.getElementById(id);
    if (!element) throw new Error(`no #${id}`);
    element.click();
  }, id);
}

/**
 * Run the faked clock in steps of a frame (`frames` of them), without
 * taking pictures: for setting things up on the same clock as the shot.
 */
export async function runFrames(page, frames, each = null) {
  for (let i = 0; i < frames; i += 1) {
    if (each) await each(i);
    await page.clock.runFor(Math.round(((i + 1) * 1000) / FPS) - Math.round((i * 1000) / FPS));
  }
}

/** Smooth easing, 0 to 1. */
export const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
export const easeInOut = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
export const lerp = (a, b, t) => a + (b - a) * t;
export const lerp3 = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));

/** Free space on the disk the outputs go to, in GB; stops the run under `least` GB. */
export function checkDisk(least = 4) {
  const free = freeGB();
  if (free < least) throw new Error(`only ${free.toFixed(1)} GB free on the disk: stopping before it fills`);
  return free;
}

/** Free space on the disk the outputs go to, in GB. */
export function freeGB() {
  const line = execFileSync('df', ['-k', OUT], { encoding: 'utf8' }).trim().split('\n').pop();
  return Number(line.split(/\s+/)[3]) / 1024 / 1024;
}

/**
 * Waits until the disk has `need` GB free besides the 4 GB to be left free
 * (other jobs on the machine come and go), for up to `patience` minutes, then
 * throws rather than fill it.
 */
export async function waitForSpace(need, label = '', patience = 30) {
  const least = 4;
  const until = Date.now() + patience * 60_000;
  let told = false;
  for (;;) {
    const free = freeGB();
    if (free >= least + need) return free;
    if (Date.now() > until) throw new Error(`only ${free.toFixed(1)} GB free on the disk, and ${label || 'the next step'} needs ${need.toFixed(1)} GB besides the ${least} GB to be left free: stopping before it fills`);
    if (!told) console.log(`  waiting for ${(least + need).toFixed(1)} GB to be free${label ? ` before ${label}` : ''} (${free.toFixed(1)} GB now)`);
    told = true;
    await new Promise((resolve) => setTimeout(resolve, 15_000));
  }
}

/**
 * An ffmpeg that takes JPEG or PNG pictures one after another on its input
 * and writes a clip at 30 frames a second: H.264, near lossless (crf 12),
 * 4:2:0, a key frame every second. With `tenBit`, 4:4:4 in 10 bits instead:
 * for dark gradients (the night sky), which 8 bits of 4:2:0 put in rings.
 */
export function encoder(file, { fps = FPS, crf = 12, input = 'mjpeg', tenBit = false } = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const pixels = tenBit ? 'yuv444p10le' : 'yuv420p';
  const ffmpeg = spawn('ffmpeg', [
    '-loglevel', 'error', '-y',
    '-f', 'image2pipe', '-framerate', String(fps), '-c:v', input, '-i', '-',
    // Chromium's JPEGs are JFIF: BT.601, full range. The clips are BT.709, studio range.
    '-vf', `scale=in_color_matrix=bt601:in_range=full:out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=${pixels}`,
    // aq-mode 3: more of the bits to dark, flat parts of the picture.
    '-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf), '-x264-params', 'aq-mode=3', '-pix_fmt', pixels,
    '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-g', String(fps), '-movflags', '+faststart', file,
  ], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((resolve, reject) => {
    ffmpeg.on('error', reject);
    ffmpeg.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited with ${code} for ${file}`))));
  });
  return {
    async write(picture) {
      if (!ffmpeg.stdin.write(picture)) await new Promise((resolve) => ffmpeg.stdin.once('drain', resolve));
    },
    async end() {
      ffmpeg.stdin.end();
      await done;
    },
  };
}

/**
 * Film a shot on the faked clock: for each frame, the view moved to
 * `view(t)` (t in seconds from the shot's start), the actions due run, the
 * clock moved on a frame, and the page photographed (JPEG, quality 95) into
 * ffmpeg: shots/<name>.mp4, and what was done beside it (shot/<name>.json).
 * With `stills` (times in seconds), only the frames at those times are
 * kept, small, in stills/: for looking at a shot before filming it.
 */
/** Which graphics chip the page's own renderer draws with (the heart once tore on the AMD chip). */
export async function gpuOf(page) {
  return page.evaluate(() => {
    const gl = window.quarDemo?.renderer?.getContext?.();
    if (!gl) return null;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  }).catch(() => null);
}

export async function film(page, { name, seconds, view = null, actions = [], quality = 95, note = {}, stills = null }) {
  const frames = Math.round(seconds * FPS);
  const wanted = stills ? new Set(stills.map((t) => Math.min(frames - 1, Math.round(t * FPS)))) : null;
  const clip = path.join(SHOTS, `${name}.mp4`);
  if (stills) fs.mkdirSync(path.join(OUT, 'stills'), { recursive: true });
  else checkDisk();
  const out = stills ? null : encoder(clip);
  const pending = actions.map((action) => ({ ...action }));
  const began = Date.now();
  try {
    for (let i = 0; i < frames; i += 1) {
      const t = i / FPS;
      for (const action of pending) {
        if (!action.done && t >= action.at - 1e-6) {
          action.done = true;
          await action.run(page, t);
        }
      }
      if (view) await setView(page, await view(t));
      await page.clock.runFor(Math.round(((i + 1) * 1000) / FPS) - Math.round((i * 1000) / FPS));
      if (wanted && !wanted.has(i)) continue;
      const picture = await page.screenshot({ type: 'jpeg', quality: stills ? 80 : quality, scale: stills ? 'css' : 'device' });
      if (stills) fs.writeFileSync(path.join(OUT, 'stills', `${name}-${t.toFixed(2)}.jpg`), picture);
      else await out.write(picture);
    }
  } finally {
    if (out) await out.end();
  }
  const took = (Date.now() - began) / 1000;
  const gpu = await gpuOf(page);
  if (!stills) {
    fs.writeFileSync(path.join(SHOTS, `${name}.json`), JSON.stringify({ name, clip, frames, fps: FPS, seconds, filmed: new Date().toISOString(), took, gpu, ...note }, null, 2));
  } else {
    console.log(`  ${name}: drawn by ${gpu}`);
  }
  console.log(`  ${name}: ${stills ? `${wanted.size} stills` : `${frames} frames, ${(fs.statSync(clip).size / 1e6).toFixed(1)} MB`} in ${took.toFixed(0)} s`);
  return clip;
}

/**
 * Film a page in real time, for the shots whose cameras and models run by
 * the clock (MediaPipe, the engine in its worker): Chromium's screencast,
 * every frame the page puts on the screen with the time it did, then
 * resampled to 30 frames a second (each output frame the last one shown by
 * its time) and piped into ffmpeg. `during(seconds)`, if given, is called
 * about every 30 ms while filming (moving the drawn hand, say). With
 * `stills`, a few screenshots at those times instead, into stills/.
 */
/**
 * Film a shot in real time from Chromium's screencast, resampled to 30 frames
 * a second. With `slow` above 1, the shot is played `slow` times slower than
 * it is shown (`during` is given the time of the shot as shown), and the
 * frames are put back at their times divided by `slow`: what moves by the
 * page's own clock (the demos' animations) then moves `slow` times faster in
 * the clip than it did. With `blend`, each frame of the clip mixes the two
 * frames shown either side of its time, by how near each is (ffmpeg's
 * framerate filter), instead of holding the last one shown.
 */
export async function screencast(page, { name, seconds, during = null, quality = 95, note = {}, stills = null, slow = 1, blend = false, crf = 12, tenBit = false }) {
  const size = page.viewportSize();
  const dpr = await page.evaluate(() => window.devicePixelRatio);
  if (stills) {
    fs.mkdirSync(path.join(OUT, 'stills'), { recursive: true });
    const began = Date.now();
    const times = [...stills].sort((a, b) => a - b);
    while (times.length) {
      const t = (Date.now() - began) / 1000;
      if (during) await during(t);
      if (t >= times[0]) {
        const at = times.shift();
        fs.writeFileSync(path.join(OUT, 'stills', `${name}-${at.toFixed(2)}.jpg`), await page.screenshot({ type: 'jpeg', quality: 80, scale: 'css' }));
      }
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    console.log(`  ${name}: ${stills.length} stills`);
    return null;
  }
  checkDisk();
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  let keeping = true;
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    if (keeping) frames.push({ at: metadata.timestamp, data });
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', {
    format: 'jpeg', quality, maxWidth: Math.round(size.width * dpr), maxHeight: Math.round(size.height * dpr), everyNthFrame: 1,
  });
  // A moment for the first frames, then the shot.
  await new Promise((resolve) => setTimeout(resolve, 400));
  const start = Date.now() / 1000;
  const lasts = (seconds + 0.2) * slow;
  while (Date.now() / 1000 - start < lasts) {
    if (during) await during((Date.now() / 1000 - start) / slow);
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  keeping = false;
  await cdp.send('Page.stopScreencast');
  await cdp.detach();

  // Each frame shown, at its time in the shot as shown.
  const shown = frames.filter((frame) => frame.at <= start + lasts).map((frame) => ({ ...frame, t: (frame.at - start) / slow }));
  const count = Math.round(seconds * FPS);
  const clip = path.join(SHOTS, `${name}.mp4`);
  let distinct = 0;
  if (blend) {
    distinct = await blended(shown, count, clip, { crf, tenBit });
  } else {
    // Resampled: each output frame is the last one shown by its time.
    const out = encoder(clip, { crf, tenBit });
    let index = 0;
    let last = -1;
    for (let i = 0; i < count; i += 1) {
      const due = i / FPS;
      while (index + 1 < shown.length && shown[index + 1].t <= due) index += 1;
      if (index !== last) distinct += 1;
      last = index;
      await out.write(Buffer.from(shown[index].data, 'base64'));
    }
    await out.end();
  }
  const span = shown.length > 1 ? shown[shown.length - 1].at - shown[0].at : 0;
  const rate = span ? (shown.length - 1) / span : 0;
  const gpu = await gpuOf(page);
  const pixels = shown.length ? jpegSize(Buffer.from(shown[0].data, 'base64')) : null;
  fs.writeFileSync(path.join(SHOTS, `${name}.json`), JSON.stringify({
    name, clip, frames: count, fps: FPS, seconds, filmed: new Date().toISOString(), realTime: true, gpu, pixels,
    shownPerSecond: Number(rate.toFixed(1)), distinctFrames: distinct,
    encoded: `screencast JPEG quality ${quality}; H.264 ${tenBit ? '4:4:4 10-bit' : '4:2:0 8-bit'}, crf ${crf}`,
    ...(slow !== 1 ? { slowedBy: slow, slowedNote: `played ${slow} times slower than shown; the demo's own animations run ${slow} times faster in the clip` } : {}),
    ...(blend ? { blended: true } : {}),
    ...note,
  }, null, 2));
  console.log(`  ${name}: ${count} frames from ${shown.length} shown (${rate.toFixed(1)} a second${slow !== 1 ? `, ${(rate * slow).toFixed(1)} a second of the shot` : ''}, ${distinct} distinct), ${(fs.statSync(clip).size / 1e6).toFixed(1)} MB`);
  return clip;
}

/** A JPEG's width and height, from its frame header. */
function jpegSize(buffer) {
  for (let i = 2; i < buffer.length - 9; i += 1) {
    if (buffer[i] === 0xff && buffer[i + 1] >= 0xc0 && buffer[i + 1] <= 0xc2) return [buffer.readUInt16BE(i + 7), buffer.readUInt16BE(i + 5)];
  }
  return null;
}

/**
 * Frames shown at uneven times, made into `count` frames a 30th of a second
 * apart, each a mix of the two shown either side of it (ffmpeg's framerate
 * filter, given each frame's time through a concat list). The pictures go to a
 * folder of their own for the while, deleted afterwards.
 */
async function blended(shown, count, clip, { crf = 12, tenBit = false } = {}) {
  const pixels = tenBit ? 'yuv444p10le' : 'yuv420p';
  const folder = fs.mkdtempSync(path.join(OUT, 'blend-'));
  try {
    // The last frame shown by the start, then every later one.
    let first = 0;
    while (first + 1 < shown.length && shown[first + 1].t <= 0) first += 1;
    const used = shown.slice(first);
    const lines = ['ffconcat version 1.0'];
    used.forEach((frame, i) => {
      const file = path.join(folder, `f${String(i).padStart(5, '0')}.jpg`);
      fs.writeFileSync(file, Buffer.from(frame.data, 'base64'));
      const from = Math.max(0, frame.t);
      const to = i + 1 < used.length ? used[i + 1].t : count / FPS + 0.5;
      lines.push(`file '${file}'`, `duration ${Math.max(0.001, to - from).toFixed(6)}`);
    });
    // The concat demuxer wants the last file again, for its duration to count.
    lines.push(`file '${path.join(folder, `f${String(used.length - 1).padStart(5, '0')}.jpg`)}'`);
    const list = path.join(folder, 'list.txt');
    fs.writeFileSync(list, `${lines.join('\n')}\n`);
    execFileSync('ffmpeg', [
      '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list,
      '-vf', [
        'scale=in_color_matrix=bt601:in_range=full:out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int',
        `format=${pixels}`, `framerate=fps=${FPS}:interp_start=0:interp_end=255:scene=100`,
        `trim=end_frame=${count}`, 'setpts=PTS-STARTPTS',
      ].join(','),
      '-frames:v', String(count),
      '-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf), '-x264-params', 'aq-mode=3', '-pix_fmt', pixels,
      '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
      '-g', String(FPS), '-movflags', '+faststart', clip,
    ], { stdio: ['ignore', 'inherit', 'inherit'] });
    return used.filter((frame) => frame.t < count / FPS).length;
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

/** Whether the site's Playwright tests (another agent's) are running now. */
export function testsRunning() {
  // The runners themselves: npm's or npx's `playwright test`, or node running
  // Playwright's command line. Not a shell or a script whose command merely
  // names them (a loop that waits on this very check did, and held it up).
  const runner = /playwright test|@playwright\/test\/cli|playwright\/cli\.js test/;
  const wrapper = /^(\S*\/)?(zsh|bash|sh|dash|python\d*(\.\d+)?|pgrep|ps)( |$)/;
  try {
    const listed = execFileSync('ps', ['-Ao', 'pid=,command='], { encoding: 'utf8' });
    return listed.split('\n').some((line) => {
      const match = /^\s*(\d+)\s+(.*)$/.exec(line);
      if (!match || Number(match[1]) === process.pid) return false;
      const command = match[2];
      return runner.test(command) && !wrapper.test(command);
    });
  } catch {
    return false;
  }
}

export async function waitForQuiet(label = '') {
  let told = false;
  while (testsRunning()) {
    if (!told) console.log(`  waiting for the site tests to finish${label ? ` before ${label}` : ''}`);
    told = true;
    await new Promise((resolve) => setTimeout(resolve, 15_000));
  }
}
