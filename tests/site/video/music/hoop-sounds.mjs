// Renders the hoop demo's sounds offline, one after another, into a WAV to
// listen to: the page's own `HoopSounds` (docs/assets/quar-hoop.js), played
// into an OfflineAudioContext in headless Chromium, nothing recorded. This is
// how the sounds were heard and judged before they went into the demo (the
// user, 2026-12-18: "Good as they are").
//
//   node tests/site/video/music/hoop-sounds.mjs
//
// It serves docs/ from this checkout on a port of its own, and writes
// $QUAR_VIDEO_OUT/music/hoop-sounds.wav (see ../lib.mjs), never into the
// repository. Each sound's peak and loudness are printed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, OUT as VIDEO_OUT } from '../lib.mjs';
import { serveFolder } from '../../serve.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../../..');
const OUT = path.join(VIDEO_OUT, 'music');
fs.mkdirSync(OUT, { recursive: true });

/** What is played, and when: [kind, strength 0 to 1, seconds]. */
const PLAN = [
  ['throw', 0.7, 0.3], ['rim', 0.6, 1.1], ['board', 0.5, 1.5], ['net', 0.8, 2.1], ['made', 1, 2.1],
  ['throw', 1, 3.2], ['net', 0.8, 4.0], ['swish', 1, 4.0],
  ['floor', 1, 5.2], ['floor', 0.65, 5.62], ['floor', 0.4, 5.95], ['floor', 0.22, 6.2],
  ['wall', 0.6, 6.8],
  ['cheer', 0.45, 7.6], ['cheer', 0.7, 10.6], ['cheer', 1, 13.8],
  ['buzzer', 1, 17.6],
];
const SECONDS = 19;
const RATE = 44100;

const server = await serveFolder(path.join(repo, 'docs'), 0);
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log('page error:', e.message));
  await page.goto(`${origin}/index.html`);
  const result = await page.evaluate(async ({ plan, seconds, rate }) => {
    const { HoopSounds } = await import('./assets/quar-hoop.js');
    const ctx = new OfflineAudioContext(1, rate * seconds, rate);
    const sounds = new HoopSounds(ctx);
    for (const [kind, strength, at] of plan) sounds.play(kind, strength, at);
    const buffer = await ctx.startRendering();
    const data = buffer.getChannelData(0);
    const parts = plan.map(([kind, , at], i) => {
      // Up to the next sound that starts later: sounds begun together (the
      // net and a basket's chime) are measured together, over one window.
      const next = plan.slice(i + 1).find((later) => later[2] > at);
      const end = next ? next[2] : seconds;
      let peak = 0;
      let sum = 0;
      const from = Math.floor(at * rate);
      const to = Math.max(from + 1, Math.floor(end * rate));
      for (let j = from; j < to; j += 1) {
        peak = Math.max(peak, Math.abs(data[j]));
        sum += data[j] * data[j];
      }
      return { kind, at, peak: +peak.toFixed(3), rms: +Math.sqrt(sum / (to - from)).toFixed(4) };
    });
    // 16-bit WAV, mono.
    const bytes = new DataView(new ArrayBuffer(44 + data.length * 2));
    const text = (o, s) => [...s].forEach((c, i) => bytes.setUint8(o + i, c.charCodeAt(0)));
    text(0, 'RIFF'); bytes.setUint32(4, 36 + data.length * 2, true); text(8, 'WAVE'); text(12, 'fmt ');
    bytes.setUint32(16, 16, true); bytes.setUint16(20, 1, true); bytes.setUint16(22, 1, true);
    bytes.setUint32(24, rate, true); bytes.setUint32(28, rate * 2, true); bytes.setUint16(32, 2, true); bytes.setUint16(34, 16, true);
    text(36, 'data'); bytes.setUint32(40, data.length * 2, true);
    for (let i = 0; i < data.length; i += 1) bytes.setInt16(44 + i * 2, Math.max(-1, Math.min(1, data[i])) * 32767, true);
    let binary = '';
    const u8 = new Uint8Array(bytes.buffer);
    for (let i = 0; i < u8.length; i += 0x8000) binary += String.fromCharCode(...u8.subarray(i, i + 0x8000));
    return { parts, wav: btoa(binary) };
  }, { plan: PLAN, seconds: SECONDS, rate: RATE });
  const file = path.join(OUT, 'hoop-sounds.wav');
  fs.writeFileSync(file, Buffer.from(result.wav, 'base64'));
  for (const p of result.parts) console.log(p.kind.padEnd(7), String(p.at).padEnd(5), 'peak', p.peak, 'rms', p.rms);
  console.log(`written: ${file}`);
} finally {
  await browser.close();
  server.close();
}
