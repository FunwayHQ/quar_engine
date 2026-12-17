// Checks a rendered WAV: octave-band levels per stretch of time (relative to the 125 Hz band),
// and how much of the low end is in the side channel.
//   node tests/site/video/music/analyse.mjs "$QUAR_VIDEO_OUT/music/quar-theme-60s.wav" 0:10 10:30 30:50 50:55 55:60
import fs from 'node:fs';

const [file, ...spans] = process.argv.slice(2);
const b = fs.readFileSync(file);
let o = 12, fmt = null, data = null;
while (o < b.length) {
  const id = b.toString('ascii', o, o + 4), len = b.readUInt32LE(o + 4);
  if (id === 'fmt ') fmt = { tag: b.readUInt16LE(o + 8), ch: b.readUInt16LE(o + 10), sr: b.readUInt32LE(o + 12), bits: b.readUInt16LE(o + 22) };
  if (id === 'data') data = [o + 8, len];
  o += 8 + len + (len % 2);
}
const SR = fmt.sr, bps = fmt.bits / 8, n = data[1] / (bps * fmt.ch);
const L = new Float64Array(n), R = new Float64Array(n);
for (let i = 0, p = data[0]; i < n; i++) {
  for (const x of [L, R]) {
    x[i] = fmt.bits === 32 ? b.readFloatLE(p) : b.readIntLE(p, 3) / 8388608;
    p += bps;
  }
}
// RBJ band-pass (0 dB peak), applied twice: an octave band with steep enough skirts
function bandpass(x, f, Q = 1.414) {
  const w = 2 * Math.PI * f / SR, al = Math.sin(w) / (2 * Q), a0 = 1 + al;
  const b0 = al / a0, b2 = -al / a0, a1 = -2 * Math.cos(w) / a0, a2 = (1 - al) / a0;
  let y = x;
  for (let pass = 0; pass < 2; pass++) {
    const out = new Float64Array(y.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < y.length; i++) {
      const v = b0 * y[i] + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = y[i]; y2 = y1; y1 = v; out[i] = v;
    }
    y = out;
  }
  return y;
}
const bands = [40, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const mid = L.map((v, i) => (v + R[i]) / 2), side = L.map((v, i) => (v - R[i]) / 2);
const ranges = spans.map((s) => s.split(':').map(Number));
const rows = ranges.map(() => []);
const sideRows = ranges.map(() => []);
for (const f of bands) {
  const yl = bandpass(L, f), yr = bandpass(R, f);
  const ym = f <= 250 ? bandpass(mid, f) : null, ys = f <= 250 ? bandpass(side, f) : null;
  ranges.forEach(([a, z], k) => {
    let e = 0, em = 0, es = 0;
    for (let i = Math.round(a * SR); i < Math.round(z * SR); i++) {
      e += yl[i] * yl[i] + yr[i] * yr[i];
      if (ym) { em += ym[i] * ym[i]; es += ys[i] * ys[i]; }
    }
    rows[k].push(10 * Math.log10(e / ((z - a) * SR * 2) + 1e-20));
    if (ym) sideRows[k].push(10 * Math.log10(es / em));
  });
}
console.log('octave bands, dB relative to the 125 Hz band (absolute level of 125 Hz band in brackets)');
console.log('span'.padEnd(9) + bands.map((f) => String(f).padStart(7)).join(''));
ranges.forEach(([a, z], k) => {
  const ref = rows[k][2];
  console.log(`${a}-${z}`.padEnd(9) + rows[k].map((v) => (v - ref).toFixed(1).padStart(7)).join('') + `   [${ref.toFixed(1)} dBFS]`);
});
console.log('side against mid in the low bands (dB): ' + bands.filter((f) => f <= 250).join(', ') + ' Hz');
ranges.forEach(([a, z], k) => console.log(`${a}-${z}`.padEnd(9) + sideRows[k].map((v) => v.toFixed(1).padStart(7)).join('')));
