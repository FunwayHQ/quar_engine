// Renders the QUAR Engine theme from scratch: both arrangements are synthesised in headless
// Chromium (Web Audio, OfflineAudioContext, 48 kHz stereo, no network), then mastered here to
// -16 LUFS with true peaks under -1 dBTP, and written as 24-bit WAV, AAC, pictures and cues.
//
//   node tests/site/video/music/render.mjs            everything
//   node tests/site/video/music/render.mjs --stems    only the per-stem loudness of each section (for balancing)
//   node tests/site/video/music/render.mjs --theme glasswell   Glasswell's theme instead (glasswell.js, 30 s only)
//   node tests/site/video/music/render.mjs --theme skidway     Skidway's theme instead (skidway.js, 30 s only)
//   node tests/site/video/music/render.mjs --theme icewell     Icewell's theme instead (icewell.js, 30 s only)
//   node tests/site/video/music/render.mjs --theme feltway     Feltway's theme instead (feltway.js, 30 s only)
//   node tests/site/video/music/render.mjs --theme kite        the kite's theme instead (kite.js, 30 s only)
//   node tests/site/video/music/render.mjs --theme bees        the bees' theme instead (bees.js, 30 s only)
//
// Its files go to $QUAR_VIDEO_OUT/music (see ../lib.mjs), where the video's render.mjs and mux.sh
// look for them.
import { chromium, OUT as VIDEO_OUT } from '../lib.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as M from './master.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(VIDEO_OUT, 'music');
const BUILD = path.join(OUT, 'build');
const SR = M.SR;
const TARGET_LUFS = -16;
const CEILING_DBTP = -1.5;          // the limiter's ceiling; the requirement is -1 dBTP
const args = process.argv.slice(2);
// Which theme: QUAR's (synth.js, 60 and 30 s), Glasswell's (glasswell.js, 30 s), Skidway's (skidway.js, 30 s), Icewell's (icewell.js, 30 s), Feltway's (feltway.js, 30 s), the kite's (kite.js, 30 s), the bees' (bees.js, 30 s), Brookboard's (brookboard.js, 30 s), Hoverlea's (hoverlea.js, 30 s), Mogsworth's (mogsworth.js, 30 s, with his voice as the demo makes it), Quaylight's (quaylight.js, 30 s), the Red Mill's (moara.js, 30 s), Gyrolane's (gyrolane.js, 30 s), Highglass's (highglass.js, 30 s), TestoRace's (testorace.js, 30 s) Bangerdome's (bangerdome.js, 30 s), Lacelight's (lacelight.js, 30 s) or Roundkeep's (roundkeep.js, 30 s).
const THEME = args.includes('--theme') ? args[args.indexOf('--theme') + 1] : 'quar';
const THEMES = {
  quar: { file: 'synth.js', label: 'quar-theme', title: 'QUAR Engine theme', versions: [60, 30], cues: 'cues.json', report: 'report' },
  glasswell: { file: 'glasswell.js', label: 'glasswell-theme', title: 'Glasswell theme', versions: [30], cues: 'glasswell-cues.json', report: 'glasswell-report' },
  skidway: { file: 'skidway.js', label: 'skidway-theme', title: 'Skidway theme', versions: [30], cues: 'skidway-cues.json', report: 'skidway-report' },
  icewell: { file: 'icewell.js', label: 'icewell-theme', title: 'Icewell theme', versions: [30], cues: 'icewell-cues.json', report: 'icewell-report' },
  feltway: { file: 'feltway.js', label: 'feltway-theme', title: 'Feltway theme', versions: [30], cues: 'feltway-cues.json', report: 'feltway-report' },
  kite: { file: 'kite.js', label: 'kite-theme', title: 'Kite theme', versions: [30], cues: 'kite-cues.json', report: 'kite-report' },
  bees: { file: 'bees.js', label: 'bees-theme', title: 'Bees theme', versions: [30], cues: 'bees-cues.json', report: 'bees-report' },
  brookboard: { file: 'brookboard.js', label: 'brookboard-theme', title: 'Brookboard theme', versions: [30], cues: 'brookboard-cues.json', report: 'brookboard-report' },
  hoverlea: { file: 'hoverlea.js', label: 'hoverlea-theme', title: 'Hoverlea theme', versions: [30], cues: 'hoverlea-cues.json', report: 'hoverlea-report' },
  mogsworth: { file: 'mogsworth.js', label: 'mogsworth-theme', title: 'Mogsworth theme', versions: [30], cues: 'mogsworth-cues.json', report: 'mogsworth-report', voice: true },
  quaylight: { file: 'quaylight.js', label: 'quaylight-theme', title: 'Quaylight theme', versions: [30], cues: 'quaylight-cues.json', report: 'quaylight-report' },
  moara: { file: 'moara.js', label: 'moara-theme', title: 'Red Mill theme', versions: [30], cues: 'moara-cues.json', report: 'moara-report' },
  gyrolane: { file: 'gyrolane.js', label: 'gyrolane-theme', title: 'Gyrolane theme', versions: [30], cues: 'gyrolane-cues.json', report: 'gyrolane-report' },
  highglass: { file: 'highglass.js', label: 'highglass-theme', title: 'Highglass theme', versions: [30], cues: 'highglass-cues.json', report: 'highglass-report' },
  testorace: { file: 'testorace.js', label: 'testorace-theme', title: 'TestoRace theme', versions: [30], cues: 'testorace-cues.json', report: 'testorace-report' },
  bangerdome: { file: 'bangerdome.js', label: 'bangerdome-theme', title: 'Bangerdome theme', versions: [30], cues: 'bangerdome-cues.json', report: 'bangerdome-report' },
  lacelight: { file: 'lacelight.js', label: 'lacelight-theme', title: 'Lacelight theme', versions: [30], cues: 'lacelight-cues.json', report: 'lacelight-report' },
  roundkeep: { file: 'roundkeep.js', label: 'roundkeep-theme', title: 'Roundkeep theme', versions: [30], cues: 'roundkeep-cues.json', report: 'roundkeep-report' },
};
if (!THEMES[THEME]) throw new Error(`no theme called ${THEME}`);
const theme = THEMES[THEME];
const versions = args.includes('--30') ? [30] : args.includes('--60') ? [60] : theme.versions;

async function openPage() {
  const browser = await chromium.launch({
    headless: true,
    args: ['--disable-background-networking', '--disable-component-update', '--disable-sync', '--no-first-run', '--disable-default-apps'],
  });
  const context = await browser.newContext({ offline: true });
  await context.route('**/*', (route) => route.abort());          // nothing may leave the machine
  const page = await context.newPage();
  page.on('pageerror', (e) => console.error('[page error]', e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.error('[page]', m.text()); });
  await page.setContent(`<!doctype html><meta charset="utf-8"><title>${theme.title}</title>`);
  // His voice, as the demo's own module makes it, handed over as window.CAT.
  if (theme.voice) {
    const voice = fs.readFileSync(path.join(here, '..', '..', '..', '..', 'docs', 'assets', 'quar-mogsworth-voice.js'), 'utf8').replace(/^export /gm, '');
    await page.addScriptTag({ content: `(() => {\n${voice}\nwindow.CAT = { makeCall, makePurr, makeHiss };\n})();` });
  }
  await page.addScriptTag({ content: fs.readFileSync(path.join(here, theme.file), 'utf8') });
  return { browser, page };
}

async function fetchSamples(page, frames) {
  const L = new Float32Array(frames), R = new Float32Array(frames);
  const chunk = 480000;
  for (let s = 0; s < frames; s += chunk) {
    const n = Math.min(chunk, frames - s);
    const b64 = await page.evaluate(([a, b]) => window.QUAR.readChunk(a, b), [s, n]);
    const bytes = Buffer.from(b64, 'base64');
    const f = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
    for (let i = 0; i < n; i++) { L[s + i] = f[2 * i]; R[s + i] = f[2 * i + 1]; }
  }
  return [L, R];
}

function master(raw, seconds, label) {
  const tmp = path.join(BUILD, `${label}-trial.wav`);
  const apply = (gainDb) => {
    const g = Math.pow(10, gainDb / 20);
    const chs = raw.map((x) => Float64Array.from(x, (v) => v * g));
    let lim = M.limit(chs, CEILING_DBTP);
    let out = lim.chs;
    const passes = [lim];
    for (let i = 0; i < 3 && M.truePeakDb(out) > CEILING_DBTP + 0.01; i++) { lim = M.limit(out, CEILING_DBTP); out = lim.chs; passes.push(lim); }
    M.fadeTail(out, seconds - 2.6, seconds - 0.08);
    return { chs: out, maxGrDb: Math.max(...passes.map((p) => p.maxGrDb)), reducedMs: passes[0].reducedMs, passes: passes.length };
  };
  M.writeWav(tmp, raw, { float: true });
  const rawI = M.loudnorm(tmp);
  let gainDb = TARGET_LUFS - parseFloat(rawI.input_i);
  let result, measured;
  for (let iter = 0; iter < 5; iter++) {
    result = apply(gainDb);
    M.writeWav(tmp, result.chs, { float: true });
    measured = M.loudnorm(tmp);
    const I = parseFloat(measured.input_i);
    console.log(`  ${label}: gain ${gainDb.toFixed(2)} dB -> ${I.toFixed(2)} LUFS, true peak ${measured.input_tp} dBTP, limiter up to ${result.maxGrDb.toFixed(2)} dB over ${result.reducedMs} ms`);
    if (Math.abs(I - TARGET_LUFS) < 0.03) break;
    gainDb += TARGET_LUFS - I;
  }
  fs.rmSync(tmp);
  return { chs: result.chs, gainDb, limiterMaxDb: result.maxGrDb, limitedMs: result.reducedMs, rawLufs: parseFloat(rawI.input_i), rawTp: parseFloat(rawI.input_tp) };
}

// Low end in the side channel, against the middle: how mono the bass is.
function bassMonoCheck([L, R]) {
  const lp = (x, fc) => {           // two one-pole low-passes
    const a = 1 - Math.exp(-2 * Math.PI * fc / SR);
    const y = new Float64Array(x.length);
    let s1 = 0, s2 = 0;
    for (let i = 0; i < x.length; i++) { s1 += a * (x[i] - s1); s2 += a * (s1 - s2); y[i] = s2; }
    return y;
  };
  const mid = L.map((v, i) => (v + R[i]) / 2), side = L.map((v, i) => (v - R[i]) / 2);
  const m = lp(mid, 120), s = lp(side, 120);
  let em = 0, es = 0, lr = 0, ll = 0, rr = 0;
  for (let i = 0; i < m.length; i++) {
    em += m[i] * m[i]; es += s[i] * s[i];
    const l = m[i] + s[i], r = m[i] - s[i];
    lr += l * r; ll += l * l; rr += r * r;
  }
  return { sideBelow120Db: +(10 * Math.log10(es / em)).toFixed(1), correlationBelow120: +(lr / Math.sqrt(ll * rr)).toFixed(4) };
}

function pictures(wav, label, meta) {
  const spec = path.join(OUT, `${label}-spectrum.png`);
  M.run(['-y', '-v', 'error', '-i', wav, '-lavfi',
    'showspectrumpic=s=1600x720:mode=combined:color=intensity:scale=log:fscale=log:legend=1:drange=100:start=20:stop=20000',
    '-frames:v', '1', spec]);
  const wave = path.join(OUT, `${label}-wave.png`);
  const W = 1920, H = 480, px = (t) => Math.round(t / meta.seconds * W);
  const marks = meta.sections.map((s) => `drawbox=x=${Math.max(0, px(s.start) - 1)}:y=0:w=2:h=${H}:color=white@0.55:t=fill`);
  const graph = [
    `[0:a]showwavespic=s=${W}x${H}:split_channels=1:colors=0x9d8cff|0xffb46b:draw=full[w]`,
    `color=c=0x14111f:s=${W}x${H}:d=1[bg]`,
    `[bg][w]overlay=format=auto,drawgrid=w=${W / meta.bars}:h=${H}:t=1:c=white@0.16,${marks.join(',')}[v]`,
  ].join(';');
  M.run(['-y', '-v', 'error', '-i', wav, '-filter_complex', graph, '-map', '[v]', '-frames:v', '1', wave]);
  return { spec, wave };
}

// ffmpeg's own AAC encoder: its edit list gives the exact length (2,880,000 samples from time 0)
// to ffmpeg-based readers and to Apple's alike. Through AudioToolbox the file came out 528 samples
// long, and afconvert's file starts 44 ms late in ffmpeg-based readers.
function encodeAac(wav, m4a) {
  M.run(['-y', '-v', 'error', '-i', wav, '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', m4a]);
  return 'aac (ffmpeg native), 256 kb/s';
}

async function stemsReport(page) {
  for (const v of versions) {
    const info = await page.evaluate((x) => window.QUAR.render(x, { stems: true }), v);
    console.log(`\n${v} s: stems, K-weighted loudness per section (LUFS, ungated) / sample peak (dBFS), rendered in ${info.renderMs} ms`);
    const names = Object.keys(info.stems).filter((n) => n !== '_bars');
    const secs = info.stems[names[0]].map((x) => x.section);
    console.log('stem'.padEnd(9) + secs.map((s) => s.padStart(16)).join(''));
    for (const n of names) console.log(n.padEnd(9) + info.stems[n].map((x) => `${x.lufs.toFixed(1)}/${x.peakDb.toFixed(1)}`.padStart(16)).join(''));
    if (args.includes('--bars')) {
      console.log('\nper bar (LUFS, ungated)');
      console.log('stem'.padEnd(9) + info.stems._bars[names[0]].map((_, i) => String(i + 1).padStart(6)).join(''));
      for (const n of names) console.log(n.padEnd(9) + info.stems._bars[n].map((v) => (v < -90 ? '-' : v.toFixed(1)).padStart(6)).join(''));
    }
  }
}

async function main() {
  fs.mkdirSync(BUILD, { recursive: true });
  const { browser, page } = await openPage();
  try {
    if (args.includes('--stems')) { await stemsReport(page); return; }
    const report = { generated: 'node src/render.mjs', target: { lufs: TARGET_LUFS, limiterCeilingDbtp: CEILING_DBTP }, versions: {} };
    const first = await page.evaluate((x) => window.QUAR.meta(x), versions[0]);
    const bpm = first.bpm;
    const barSeconds = first.barSeconds ?? 2.5;
    const cues = { title: theme.title, tempo_bpm: bpm, meter: '4/4', beat_seconds: barSeconds / 4, bar_seconds: barSeconds, sample_rate: SR, versions: {} };
    for (const v of versions) {
      const label = `${theme.label}-${v}s`;
      const meta = await page.evaluate((x) => window.QUAR.meta(x), v);
      console.log(`\n${v} s: rendering in Chromium...`);
      const info = await page.evaluate((x) => window.QUAR.render(x), v);
      console.log(`  rendered ${info.frames} frames in ${info.renderMs} ms (compressor latency ${info.latency} frames trimmed), raw peak ${info.summary.peakDb} dBFS`);
      console.log(`  loudness per bar (K-weighted, before mastering): ${info.summary.barLoudness.join(' ')}`);
      const all = await fetchSamples(page, info.frames);
      const N = Math.round(v * SR);
      const raw = all.map((x) => x.slice(info.latency, info.latency + N));
      const hash = crypto.createHash('sha256').update(Buffer.from(raw[0].buffer)).update(Buffer.from(raw[1].buffer)).digest('hex').slice(0, 16);
      const m = master(raw, v, label);
      const wav = path.join(OUT, `${label}.wav`);
      const clipped = M.writeWav(wav, m.chs);
      const m4a = path.join(OUT, `${label}.m4a`);
      const codec = encodeAac(wav, m4a);
      const pics = v === 60 || THEME !== 'quar' ? pictures(wav, label, meta) : null;
      const e = M.ebur128(wav), ln = M.loudnorm(wav), st = M.astats(wav), pr = M.probe(wav);
      const eA = M.ebur128(m4a), prA = M.probe(m4a);
      const mono = bassMonoCheck(m.chs);
      report.versions[label] = {
        renderedHash: hash,
        wav: { file: wav, ebur128: e, loudnorm: { I: ln.input_i, TP: ln.input_tp, LRA: ln.input_lra }, samplePeakDb: st.peakDb, samples: st.samples, clippedSamples: clipped, probe: pr.streams[0] },
        m4a: { file: m4a, codec, ebur128: eA, probe: { format: prA.format, stream: prA.streams[0] } },
        mastering: { gainDb: +m.gainDb.toFixed(2), limiterMaxDb: +m.limiterMaxDb.toFixed(2), limitedMs: m.limitedMs, rawLufs: m.rawLufs, rawTp: m.rawTp },
        bass: mono,
        pictures: pics,
      };
      cues.versions[`${v}s`] = {
        file: `${label}.wav`,
        tempo_bpm: bpm,
        bar_seconds: barSeconds,
        length_seconds: v,
        samples: v * SR,
        bars: meta.bars,
        bar_lines: Array.from({ length: meta.bars + 1 }, (_, i) => ({ bar: i < meta.bars ? i + 1 : null, time: +(i * barSeconds).toFixed(3), ...(i === meta.bars ? { note: 'end of the last bar: the file ends here' } : {}) })),
        sections: meta.sections.map((s) => ({ name: s.name, bars: s.bars, start: s.start, end: s.end })),
        hits: meta.hits ? meta.hits : v === 60
          ? [{ time: 10, what: 'the pulse comes in' }, { time: 30, what: 'full section, theme enters' }, { time: 40, what: 'the lift, counter-melody enters' }, { time: 50, what: 'breakdown' }, { time: 55, what: 'the arrival on the downbeat (logo)' }, { time: 59.92, what: 'silence' }]
          : [{ time: 5, what: 'the pulse comes in' }, { time: 15, what: 'full section, theme and counter-melody enter' }, { time: 25, what: 'the arrival on the downbeat (logo)' }, { time: 29.92, what: 'silence' }],
        chords: meta.chords,
      };
      console.log(`  ${label}.wav: I ${e.I} LUFS, LRA ${e.LRA} LU, true peak ${e.TP} dBTP, sample peak ${st.peakDb} dBFS, ${pr.streams[0].duration_ts} samples = ${pr.streams[0].duration} s, clipped ${clipped}`);
      console.log(`  ${label}.m4a: I ${eA.I} LUFS, true peak ${eA.TP} dBTP, ${prA.format.duration} s (${codec})`);
      console.log(`  bass: side/mid below 120 Hz ${mono.sideBelow120Db} dB, L/R correlation below 120 Hz ${mono.correlationBelow120}`);
    }
    if (versions.length === theme.versions.length) {
      fs.writeFileSync(path.join(OUT, theme.cues), JSON.stringify(cues, null, 2) + '\n');
      fs.writeFileSync(path.join(BUILD, `${theme.report}.json`), JSON.stringify(report, null, 2) + '\n');
    } else {
      fs.writeFileSync(path.join(BUILD, `${theme.report}-${versions[0]}.json`), JSON.stringify(report, null, 2) + '\n');
    }
  } finally {
    await browser.close();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
