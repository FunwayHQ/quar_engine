/**
 * Put a cut together, in three passes of ffmpeg:
 *
 * 1. the footage: the shots' clips (shots/<clip>.mp4, placed by edit.mjs) on
 *    the night violet, into a near-lossless picture of the whole cut (H.264,
 *    4:4:4 in 10 bits, crf 6; deleted at the end), a clip with `dither` given
 *    a little noise first (Gaussian, `dither` its strength: the night sky's
 *    glow otherwise comes out in rings in 8 bits of 4:2:0);
 * 2. the layer over it (compositor.html, a frame for every thirtieth of a
 *    second, photographed with its background left transparent and piped in),
 *    written twice: H.264 for the web (crf 18, 4:2:0) and a ProRes 422 HQ
 *    master (4:2:2, 10 bits);
 * 3. the music added to each, the pictures copied as they are (AAC 256 kb/s
 *    and faststart for the web, PCM for the master).
 *
 * (In one pass, with the layer piped in beside clips whose times lay up to 45 s
 * behind it, ffmpeg 8.1 stopped for good 54.6 s into the wide cut, every
 * process idle.)
 *
 * It waits for any run of the site tests to end first (`--now` does not), and
 * before each pass for room on the disk: 4 GB left free besides what the pass
 * writes (`waitForSpace` in lib.mjs).
 *
 *   node tests/site/video/render.mjs [wide] [vertical] [glasswell] [skidway] [icewell] [feltway] [kite] [bees] [brookboard] [hoverlea] [mogsworth] [quaylight] [moara] [gyrolane] [highglass] [testorace] [bangerdome] [lacelight] [roundkeep] [--silent] [--now] [--layer t,t,...]
 *
 * --silent leaves the music out; --layer saves only the layer, at those
 * times, as PNGs in layer/ (for looking at the words and phones).
 */
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, HERE, REPO, OUT, SHOTS, FPS, checkDisk, waitForQuiet, waitForSpace } from './lib.mjs';
import { CUTS, GEOMETRY, placements } from './edit.mjs';

const MUSIC = path.join(OUT, 'music');
const ORIGIN = 'http://video.local';

/** Where a shot's clip is: a name in shots/, or a path of its own. */
const clipFile = (clip) => (path.isAbsolute(clip) ? clip : path.join(SHOTS, `${clip}.mp4`));

function clipSize(clip) {
  const file = clipFile(clip);
  if (!fs.existsSync(file)) throw new Error(`no clip for ${clip}: ${file}`);
  const [width, height] = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file], { encoding: 'utf8' })
    .trim().split(',').map(Number);
  const duration = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' }).trim());
  return { width, height, duration };
}

/** The site's logo with its brackets left out: they are drawn, and moved, by the compositor. */
function logoLetters() {
  const svg = fs.readFileSync(path.join(REPO, 'docs', 'assets', 'quar-logo.svg'), 'utf8');
  const defs = svg.match(/<defs>[\s\S]*?<\/defs>/)[0];
  const groups = svg.split('<g transform="translate(0,120)">');
  // groups[0]: up to the letters; groups[1]: the letters; groups[2]: the brackets.
  const outer = groups[0].slice(groups[0].indexOf('</defs>') + '</defs>'.length);
  const letters = `<g transform="translate(0,120)">${groups[1]}`;
  return `${defs}${outer}${letters}<g id="logo-space" transform="translate(0,120)"></g></g></g></g>`;
}

/** The clip placed in its screen: scaled to cover it, and cropped (in the middle, or `y` from the top). */
function cover(use) {
  const { w, h } = use.screen;
  const { width, height } = use.size;
  // `zoom` above 1 crops that much more, about the middle (or `y`).
  const scale = Math.max(w / width, h / height) * (use.zoom ?? 1);
  const sw = Math.max(w, Math.round((width * scale) / 2) * 2);
  const sh = Math.max(h, Math.round((height * scale) / 2) * 2);
  const cx = Math.round((sw - w) / 2);
  const cy = Number.isFinite(use.y) ? Math.min(sh - h, Math.max(0, Math.round(use.y * scale))) : Math.round((sh - h) / 2);
  return { sw, sh, cx, cy };
}

/** The footage: the clips on the night violet ([footage], 4:4:4). Inputs 0 to n-1 are the clips. */
function footageGraph(cut, placed) {
  const [w, h] = cut.size;
  const lines = [`color=c=0x130c22:s=${w}x${h}:r=${FPS}:d=${cut.seconds},format=gbrp[b0]`];
  placed.forEach((use, i) => {
    const input = i;
    const { sw, sh, cx, cy } = cover(use);
    const duration = (use.end - use.start).toFixed(4);
    lines.push(`[${input}:v]trim=start=${use.in}:duration=${duration},setpts=PTS-STARTPTS+${use.start}/TB,`
      + `scale=${sw}:${sh}:flags=lanczos+accurate_rnd+full_chroma_int:in_color_matrix=bt709:in_range=tv,`
      + `crop=${use.screen.w}:${use.screen.h}:${cx}:${cy},format=gbrp${use.dither ? `,noise=alls=${use.dither}:allf=t` : ''}[c${i}]`);
    lines.push(`[b${i}][c${i}]overlay=x=${use.screen.x}:y=${use.screen.y}:eof_action=pass:format=gbrp:`
      + `enable='gte(t,${(use.start - 0.001).toFixed(3)})*lt(t,${(use.end - 0.001).toFixed(3)})'[b${i + 1}]`);
  });
  lines.push(`[b${placed.length}]scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv444p10le[footage]`);
  return lines.join(';\n');
}

/** The layer (input 0, piped) over the footage (input 1), for the master and the web. */
function layerGraph() {
  return [
    '[1:v]scale=in_color_matrix=bt709:in_range=tv:flags=accurate_rnd+full_chroma_int,format=gbrp[footage]',
    '[0:v]format=gbrap[layer]',
    '[footage][layer]overlay=0:0:format=gbrp:eof_action=pass,split=2[m][web]',
    '[m]scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv422p10le[master]',
    '[web]scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p[mp4]',
  ].join(';\n');
}

const quoted = (args) => ['ffmpeg', ...args.map((a) => (/[\s'";[\]]/.test(a) ? `'${a.replace(/'/g, "'\\''")}'` : a))].join(' ');

/** Run ffmpeg to the end, its errors shown. */
function ffmpegRun(args) {
  const run = spawnSync('ffmpeg', args, { stdio: ['ignore', 'inherit', 'inherit'] });
  if (run.status !== 0) throw new Error(`ffmpeg exited with ${run.status}: ${quoted(args).slice(0, 300)}`);
}

async function compositorPage(browser, cut, placed) {
  const [w, h] = cut.size;
  const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', (error) => console.log(`  compositor error: ${error.message}`));
  await page.route(`${ORIGIN}/**`, (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/compositor.html') return route.fulfill({ contentType: 'text/html', body: fs.readFileSync(path.join(HERE, 'compositor.html')) });
    if (url.pathname.startsWith('/fonts/')) return route.fulfill({ contentType: 'font/woff2', body: fs.readFileSync(path.join(REPO, 'docs', 'assets', 'fonts', path.basename(url.pathname))) });
    return route.fulfill({ status: 404, body: '' });
  });
  await page.goto(`${ORIGIN}/compositor.html`);
  await page.evaluate(async () => {
    await document.fonts.load('800 84px "Atkinson Hyperlegible Next"');
    await document.fonts.load('600 26px "Atkinson Hyperlegible Next"');
    await document.fonts.ready;
  });
  await page.evaluate((data) => window.setup(data), {
    name: cut.name, size: cut.size, seconds: cut.seconds, shots: cut.shots, words: cut.words, card: cut.card,
    geometry: GEOMETRY[cut.name], placed, logoLetters: logoLetters(),
  });
  return { context, page };
}

async function renderLayerStills(browser, cut, times) {
  const dir = path.join(OUT, 'layer');
  fs.mkdirSync(dir, { recursive: true });
  const placed = placements(cut, (clip) => (fs.existsSync(clipFile(clip)) ? clipSize(clip) : { width: 1080, height: 2400, duration: 10 }));
  const { context, page } = await compositorPage(browser, cut, placed);
  for (const t of times) {
    await page.evaluate((t) => window.renderAt(t), t);
    const file = path.join(dir, `${cut.name}-${t.toFixed(2)}.png`);
    await page.screenshot({ path: file, omitBackground: true });
    console.log(`  ${file}`);
  }
  await context.close();
}

async function render(browser, cut, { silent }) {
  checkDisk();
  const placed = placements(cut, clipSize);
  for (const use of placed) {
    const needs = use.in + (use.end - use.start);
    if (use.size.duration + 1e-3 < needs) throw new Error(`${use.clip} is ${use.size.duration.toFixed(2)} s long; the ${cut.name} cut needs ${needs.toFixed(2)} s of it`);
  }
  const music = path.join(MUSIC, cut.music);
  const withMusic = !silent && fs.existsSync(music);
  const base = path.join(OUT, cut.file ? cut.file : `quar-engine-${cut.name}`);
  const mp4 = `${base}.mp4`;
  const mov = `${base}-master.mov`;
  const footage = `${base}-footage.mkv`;
  const silentMp4 = withMusic ? `${base}-silent.mp4` : mp4;
  const silentMov = withMusic ? `${base}-silent.mov` : mov;
  const colour = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'];
  const frames = Math.round(cut.seconds * FPS);
  const began = Date.now();
  // What each pass writes, at most (GB): the footage at about 15 MB a second;
  // the master at ProRes 422 HQ's most, about 28 MB a second at 1920 by 1080.
  const footageGB = (cut.seconds * 15) / 1024;
  const masterGB = (cut.seconds * 28 * ((cut.size[0] * cut.size[1]) / (1920 * 1080))) / 1024;
  const sizeGB = (file) => (fs.existsSync(file) ? fs.statSync(file).size / 1024 ** 3 : 0);

  // 1. The footage.
  const footageArgs = [
    '-loglevel', 'error', '-stats', '-y',
    ...placed.flatMap((use) => ['-i', clipFile(use.clip)]),
    '-filter_complex', footageGraph(cut, placed),
    '-map', '[footage]', '-c:v', 'libx264', '-preset', 'fast', '-crf', '6', '-x264-params', 'aq-mode=3', '-pix_fmt', 'yuv444p10le', ...colour,
    '-r', String(FPS), '-frames:v', String(frames), footage,
  ];
  // 2. The layer over it.
  const layerArgs = [
    '-loglevel', 'error', '-stats', '-y',
    '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', 'pipe:0',
    '-i', footage,
    '-filter_complex', layerGraph(),
    // The master: ProRes 422 HQ.
    '-map', '[master]', '-c:v', 'prores_ks', '-profile:v', '3', '-vendor', 'apl0', '-pix_fmt', 'yuv422p10le', ...colour,
    '-r', String(FPS), '-frames:v', String(frames), silentMov,
    // For the web: H.264.
    // aq-mode 3: more of the bits to dark, flat parts (the night violet, the night sky).
    '-map', '[mp4]', '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-x264-params', 'aq-mode=3', '-pix_fmt', 'yuv420p', '-profile:v', 'high', ...colour,
    '-r', String(FPS), '-frames:v', String(frames), '-movflags', '+faststart', silentMp4,
  ];
  // 3. The music.
  const musicArgs = (video, out, audio) => [
    '-loglevel', 'error', '-y', '-i', video, '-i', music, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', ...audio,
    '-t', String(cut.seconds), ...(out.endsWith('.mp4') ? ['-movflags', '+faststart'] : []), out,
  ];
  fs.writeFileSync(`${base}.ffmpeg.txt`, [
    `# 1. the footage\n${quoted(footageArgs)}`,
    `# 2. the layer, piped in from compositor.html\n${quoted(layerArgs)}`,
    ...(withMusic ? [
      `# 3. the music\n${quoted(musicArgs(silentMov, mov, ['-c:a', 'pcm_s24le']))}`,
      quoted(musicArgs(silentMp4, mp4, ['-c:a', 'aac', '-b:a', '256k', '-ar', '48000'])),
    ] : []),
  ].join('\n\n'));

  await waitForSpace(footageGB + masterGB, `the ${cut.name} cut`);
  console.log(`  ${cut.name}: the footage`);
  ffmpegRun(footageArgs);
  console.log(`  ${cut.name}: the footage is ${(sizeGB(footage) * 1024).toFixed(0)} MB`);
  await waitForSpace(masterGB, `the layer over the ${cut.name} cut's footage`);
  console.log(`  ${cut.name}: the layer over it`);
  const ffmpeg = spawn('ffmpeg', layerArgs, { stdio: ['pipe', 'inherit', 'inherit'] });
  const finished = new Promise((resolve, reject) => {
    ffmpeg.on('error', reject);
    ffmpeg.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited with ${code}`))));
  });
  const write = async (buffer) => {
    if (!ffmpeg.stdin.write(buffer)) await new Promise((resolve) => ffmpeg.stdin.once('drain', resolve));
  };

  const { context, page } = await compositorPage(browser, cut, placed);
  let lastKey = null;
  let lastPicture = null;
  let photographed = 0;
  for (let i = 0; i < frames; i += 1) {
    const key = await page.evaluate((t) => window.renderAt(t), i / FPS);
    if (key !== lastKey) {
      lastPicture = await page.screenshot({ type: 'png', omitBackground: true });
      lastKey = key;
      photographed += 1;
    }
    await write(lastPicture);
  }
  ffmpeg.stdin.end();
  await finished;
  await context.close();
  fs.rmSync(footage, { force: true });
  if (withMusic) {
    console.log(`  ${cut.name}: the music`);
    // The master is copied with the music beside it: room for a second one.
    await waitForSpace(sizeGB(silentMov) + 0.1, `the music in the ${cut.name} cut's master`);
    ffmpegRun(musicArgs(silentMov, mov, ['-c:a', 'pcm_s24le']));
    fs.rmSync(silentMov, { force: true });
    ffmpegRun(musicArgs(silentMp4, mp4, ['-c:a', 'aac', '-b:a', '256k', '-ar', '48000']));
    fs.rmSync(silentMp4, { force: true });
  }
  const took = (Date.now() - began) / 1000;
  console.log(`  ${cut.name}: ${frames} frames (${photographed} layers photographed) in ${took.toFixed(0)} s`);

  // The edit list beside the videos.
  const edit = {
    cut: cut.name, size: cut.size, seconds: cut.seconds, fps: FPS, music: withMusic ? music : null,
    files: { mp4, master: mov },
    shots: cut.shots.map((shot) => ({
      start: shot.start,
      end: shot.end,
      bars: [shot.start / (cut.bar ?? 2.5) + 1, shot.end / (cut.bar ?? 2.5)],
      what: shot.what,
      tag: shot.tag,
      layout: shot.layout,
      words: cut.words.filter((w) => w.start < shot.end && w.end > shot.start).map((w) => ({ start: w.start, end: w.end, text: w.text })),
      labels: shot.labels || null,
      clips: placed.filter((p) => p.start === shot.start).map((p) => ({
        clip: p.clip, file: clipFile(p.clip), in: p.in, out: Number((p.in + p.end - p.start).toFixed(3)),
        size: [p.size.width, p.size.height], screen: p.screen, ...(Number.isFinite(p.y) ? { y: p.y } : {}), ...(p.zoom ? { zoom: p.zoom } : {}),
        ...(p.dither ? { dither: `Gaussian noise of strength ${p.dither} (ffmpeg's noise filter), against rings in the dark gradients` } : {}),
        source: readNote(p.clip),
      })),
    })),
    swap: 'To show a phone\'s screen recording instead of a shot: make it 30 frames a second and at least as long as the shot (in to out), set that shot\'s clip in tests/site/video/edit.mjs to the file (an absolute path), and run node tests/site/video/render.mjs ' + cut.name + '. A 9:20 recording (1080x2400) fills the drawn phone exactly; another shape is scaled to cover the screen and cropped in the middle (`y` moves the crop of the upright cut). Take the tag off a shot you replace with a real phone (tag: null).',
  };
  edit.loudness = withMusic ? { mp4: loudness(mp4), master: loudness(mov) } : null;
  edit.renderSeconds = Math.round(took);
  fs.writeFileSync(`${base}-edit.json`, JSON.stringify(edit, null, 2));
  return { mp4, mov, edit: `${base}-edit.json`, loudness: edit.loudness };
}

/** The sound's loudness in a finished video: integrated (LUFS), range (LU) and true peak (dBTP); null without sound. */
export function loudness(file) {
  const run = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-map', '0:a:0', '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' });
  const text = `${run.stdout}${run.stderr}`;
  const summary = text.slice(text.lastIndexOf('Summary:'));
  if (run.status !== 0 || !summary.startsWith('Summary:')) return null;
  const number = (pattern) => Number((summary.match(pattern) || [])[1]);
  return { integratedLUFS: number(/I:\s+(-?[\d.]+) LUFS/), rangeLU: number(/LRA:\s+(-?[\d.]+) LU/), truePeakDBTP: number(/Peak:\s+(-?[\d.]+) dBFS/) };
}

function readNote(clip) {
  const note = path.join(SHOTS, `${clip}.json`);
  if (!fs.existsSync(note)) return null;
  const { page, camera, realTime, shownPerSecond, gpu, pixels, slowedBy, slowedNote } = JSON.parse(fs.readFileSync(note, 'utf8'));
  return {
    page,
    camera: camera || 'the desktop preview\'s made-up room (?tracking=preview), stepped frame by frame',
    realTime: Boolean(realTime),
    shownPerSecond: shownPerSecond ?? null,
    ...(gpu ? { drawnBy: gpu } : {}),
    ...(pixels ? { pixels } : {}),
    ...(slowedBy ? { slowedBy, slowedNote } : {}),
  };
}

const args = process.argv.slice(2);
const silent = args.includes('--silent');
const layerAt = args.find((arg) => arg.startsWith('--layer'));
const names = args.filter((arg) => !arg.startsWith('--') && CUTS[arg]);
const chosen = names.length ? names : ['wide', 'vertical'];
// A render is heavy: let a run of the site tests (another agent's) end first.
if (!layerAt && !args.includes('--now')) await waitForQuiet('rendering');
const browser = await chromium.launch();
try {
  for (const name of chosen) {
    console.log(name);
    if (layerAt) {
      const times = (layerAt.split('=')[1] || args[args.indexOf(layerAt) + 1] || '0').split(',').map(Number);
      await renderLayerStills(browser, CUTS[name], times);
    } else {
      const made = await render(browser, CUTS[name], { silent });
      console.log(`  ${made.mp4}\n  ${made.mov}\n  ${made.edit}${made.loudness ? `\n  loudness ${JSON.stringify(made.loudness)}` : ''}`);
    }
  }
} finally {
  await browser.close();
}
