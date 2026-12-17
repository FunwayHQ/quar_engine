// Mastering and measuring, in Node: a true-peak limiter (4x interpolated peaks, look-ahead,
// smooth release), the end fade, WAV files, and ffmpeg's own loudness measurements.
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

export const SR = 48000;
export const FFMPEG = process.env.FFMPEG || 'ffmpeg';
export const FFPROBE = process.env.FFPROBE || 'ffprobe';

// ---------------------------------------------------------------- WAV files
// 24-bit PCM as WAVE_FORMAT_EXTENSIBLE (front left and right), or 32-bit float.
export function wavBytes([L, R], { float = false } = {}) {
  const n = L.length, ch = 2, bps = float ? 4 : 3;
  const dataBytes = n * ch * bps;
  const fmtLen = float ? 18 : 40;
  const headerBytes = 12 + 8 + fmtLen + 8;
  const buf = Buffer.alloc(headerBytes + dataBytes);
  let o = 0;
  o += buf.write('RIFF', o); o = buf.writeUInt32LE(headerBytes + dataBytes - 8, o); o += buf.write('WAVE', o);
  o += buf.write('fmt ', o); o = buf.writeUInt32LE(fmtLen, o);
  o = buf.writeUInt16LE(float ? 3 : 0xfffe, o);
  o = buf.writeUInt16LE(ch, o);
  o = buf.writeUInt32LE(SR, o);
  o = buf.writeUInt32LE(SR * ch * bps, o);
  o = buf.writeUInt16LE(ch * bps, o);
  o = buf.writeUInt16LE(bps * 8, o);
  if (float) o = buf.writeUInt16LE(0, o);
  else {
    o = buf.writeUInt16LE(22, o);
    o = buf.writeUInt16LE(24, o);
    o = buf.writeUInt32LE(3, o);
    Buffer.from([0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x10, 0x00, 0x80, 0x00, 0x00, 0xaa, 0x00, 0x38, 0x9b, 0x71]).copy(buf, o); o += 16;
  }
  o += buf.write('data', o); o = buf.writeUInt32LE(dataBytes, o);
  let clipped = 0;
  for (let i = 0; i < n; i++) {
    for (const x of [L, R]) {
      if (float) o = buf.writeFloatLE(x[i], o);
      else {
        let v = Math.round(x[i] * 8388608);
        if (v > 8388607) { v = 8388607; clipped++; } else if (v < -8388608) { v = -8388608; clipped++; }
        o = buf.writeIntLE(v, o, 3);
      }
    }
  }
  return { buf, clipped };
}
export function writeWav(file, chs, opts) {
  const { buf, clipped } = wavBytes(chs, opts);
  fs.writeFileSync(file, buf);
  return clipped;
}

// ---------------------------------------------------------------- true peaks
// Values between samples, at quarter steps, by windowed-sinc interpolation over 16 samples.
function interpPhases(half = 8) {
  return [0.25, 0.5, 0.75].map((mu) => {
    const h = new Float64Array(2 * half);
    let s = 0;
    for (let j = 0; j < 2 * half; j++) {
      const t = mu - (j - half + 1);
      const w = 0.42 + 0.5 * Math.cos(Math.PI * t / half) + 0.08 * Math.cos(2 * Math.PI * t / half);
      h[j] = (t === 0 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t)) * w;
      s += h[j];
    }
    for (let j = 0; j < h.length; j++) h[j] /= s;
    return h;
  });
}
const PHASES = interpPhases(8);

// The largest magnitude, either channel, between sample i and sample i + 1.
export function truePeaks(chs) {
  const n = chs[0].length, K = 16, back = 7;
  const tp = new Float32Array(n);
  for (const x of chs) {
    for (let i = 0; i < n; i++) {
      let m = Math.abs(x[i]);
      if (i >= back && i - back + K <= n) {
        for (const h of PHASES) {
          let v = 0;
          const b = i - back;
          for (let j = 0; j < K; j++) v += x[b + j] * h[j];
          if (v > m) m = v; else if (-v > m) m = -v;
        }
      } else {
        for (const h of PHASES) {
          let v = 0;
          for (let j = 0; j < K; j++) { const k = i - back + j; if (k >= 0 && k < n) v += x[k] * h[j]; }
          if (Math.abs(v) > m) m = Math.abs(v);
        }
      }
      if (m > tp[i]) tp[i] = m;
    }
  }
  return tp;
}
export function truePeakDb(chs) {
  const tp = truePeaks(chs);
  let m = 0;
  for (let i = 0; i < tp.length; i++) if (tp[i] > m) m = tp[i];
  return 20 * Math.log10(m);
}

function slidingMin(x, before, after) {
  const n = x.length, out = new Float64Array(n), dq = new Int32Array(n);
  let head = 0, tail = 0, j = 0;
  for (let i = 0; i < n; i++) {
    const hi = Math.min(n - 1, i + after);
    while (j <= hi) { while (tail > head && x[dq[tail - 1]] >= x[j]) tail--; dq[tail++] = j; j++; }
    while (dq[head] < i - before) head++;
    out[i] = x[dq[head]];
  }
  return out;
}

// Gain that keeps every interpolated peak under the ceiling: the needed gain held over the
// look-ahead and the interpolation span, released smoothly, then ramped in over the look-ahead.
export function limit(chs, ceilingDb, { lookahead = 96, release = 0.12, half = 8 } = {}) {
  const n = chs[0].length, ceil = Math.pow(10, ceilingDb / 20);
  const tp = truePeaks(chs);
  const req = new Float64Array(n);
  let over = 0;
  for (let i = 0; i < n; i++) { req[i] = tp[i] > ceil ? ceil / tp[i] : 1; if (req[i] < 1) over++; }
  if (!over) return { chs, maxGrDb: 0, samplesOver: 0, reducedMs: 0 };
  const hold = slidingMin(req, half, lookahead + half);
  const rc = Math.exp(-1 / (release * SR));
  const env = new Float64Array(n);
  let e = 1;
  for (let i = 0; i < n; i++) { e = 1 - (1 - e) * rc; if (hold[i] < e) e = hold[i]; env[i] = e; }
  const out = chs.map(() => new Float64Array(n));
  let acc = 0, minG = 1, reduced = 0;
  for (let i = 0; i < n; i++) {
    acc += env[i] - (i >= lookahead ? env[i - lookahead] : 1);
    const g = (acc + lookahead) / lookahead;   // the samples before the start count as unity
    if (g < minG) minG = g;
    if (g < 0.9999) reduced++;
    for (let c = 0; c < chs.length; c++) out[c][i] = chs[c][i] * g;
  }
  return { chs: out, maxGrDb: -20 * Math.log10(minG), samplesOver: over, reducedMs: Math.round(reduced / SR * 1000) };
}

// A raised-cosine fade from `from` to `to` seconds; silence after it.
export function fadeTail(chs, from, to) {
  const a = Math.round(from * SR), b = Math.round(to * SR);
  for (const x of chs) {
    for (let i = a; i < x.length; i++) x[i] *= i >= b ? 0 : 0.5 * (1 + Math.cos(Math.PI * (i - a) / (b - a)));
  }
}

// ---------------------------------------------------------------- ffmpeg
function ffmpeg(args) {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-nostats', ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error('ffmpeg failed: ' + args.join(' ') + '\n' + r.stderr.slice(-2000));
  return r.stderr;
}
export function ebur128(file) {
  const s = ffmpeg(['-i', file, '-filter_complex', 'ebur128=peak=true:framelog=quiet', '-f', 'null', '-']);
  const sum = s.slice(s.lastIndexOf('Summary:'));
  const num = (re) => { const m = re.exec(sum); return m ? (m[1] === '-inf' ? -Infinity : parseFloat(m[1])) : null; };
  return {
    I: num(/I:\s+(-?[\d.]+|-inf) LUFS/),
    LRA: num(/LRA:\s+(-?[\d.]+) LU/),
    lraLow: num(/LRA low:\s+(-?[\d.]+|-inf) LUFS/),
    lraHigh: num(/LRA high:\s+(-?[\d.]+|-inf) LUFS/),
    TP: num(/Peak:\s+(-?[\d.]+|-inf) dBFS/),
  };
}
export function loudnorm(file) {
  const s = ffmpeg(['-i', file, '-af', 'loudnorm=I=-16:TP=-1:LRA=11:print_format=json', '-f', 'null', '-']);
  return JSON.parse(s.slice(s.lastIndexOf('{'), s.lastIndexOf('}') + 1));
}
export function astats(file) {
  const s = ffmpeg(['-i', file, '-af', 'astats=measure_perchannel=none:measure_overall=Peak_level+RMS_level+Number_of_samples', '-f', 'null', '-']);
  const num = (re) => { const m = re.exec(s); return m ? parseFloat(m[1]) : null; };
  return { peakDb: num(/Peak level dB:\s+(-?[\d.]+)/), rmsDb: num(/RMS level dB:\s+(-?[\d.]+)/), samples: num(/Number of samples:\s+(\d+)/) };
}
export function probe(file) {
  const r = spawnSync(FFPROBE, ['-v', 'error', '-show_entries', 'stream=codec_name,sample_rate,channels,bits_per_sample,bits_per_raw_sample,duration,duration_ts,bit_rate:format=duration,format_name', '-of', 'json', file], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('ffprobe failed: ' + r.stderr);
  return JSON.parse(r.stdout);
}
export function run(args) { return ffmpeg(args); }
