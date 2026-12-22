// Mogsworth's voice, worked out sample by sample (no recording of any cat is used).
// A call is a voice (its pitch gliding) sounding through a cat's throat (its resonances gliding as the mouth opens and shuts).
const seeded = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const smooth = (t) => { const x = Math.max(0, Math.min(1, t)); return x * x * (3 - 2 * x); };
/** A curve through points [share of the call, value], easing between them. */
const curve = (points, t) => {
  if (t <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i += 1) if (t <= points[i][0]) {
    const [a, u] = points[i - 1]; const [b, v] = points[i];
    return u + (v - u) * smooth((t - a) / (b - a));
  }
  return points[points.length - 1][1];
};

// A cat's throat is about 9 cm long: its resonances lie roughly twice as high as a person's.
const MOUTH = { // resonances (Hz), how wide each is, how loud
  m: [[330, 120, 1], [1500, 380, 0.045], [2900, 500, 0.02], [5200, 900, 0.006]],
  i: [[640, 170, 0.9], [2750, 330, 0.55], [4300, 520, 0.28], [6800, 1000, 0.07]],
  a: [[1180, 260, 1], [2150, 330, 0.8], [4250, 560, 0.3], [6900, 1100, 0.1]],
  o: [[830, 200, 1], [1480, 260, 0.5], [3900, 560, 0.1], [6500, 1100, 0.03]],
  u: [[520, 140, 0.9], [1080, 220, 0.24], [3400, 560, 0.035], [6100, 1100, 0.01]],
};
/** What he says: the pitch (Hz), the mouth, how loud, and how much rough and breath there is in it, over the call. */
export const CALLS = {
  meow: { seconds: 0.86, pitch: [[0, 430], [0.2, 610], [0.42, 700], [0.72, 560], [1, 385]], mouth: [[0, 'm'], [0.11, 'm'], [0.24, 'i'], [0.46, 'a'], [0.74, 'o'], [1, 'u']], loud: [[0, 0], [0.07, 0.35], [0.24, 0.72], [0.45, 1], [0.75, 0.62], [1, 0]], rough: 0.05, breath: 0.05 },
  plead: { seconds: 1.18, pitch: [[0, 470], [0.14, 640], [0.34, 790], [0.55, 730], [0.8, 610], [1, 450]], mouth: [[0, 'm'], [0.07, 'm'], [0.18, 'i'], [0.4, 'a'], [0.7, 'a'], [0.88, 'o'], [1, 'u']], loud: [[0, 0], [0.05, 0.35], [0.2, 0.8], [0.42, 1], [0.72, 0.82], [1, 0]], rough: 0.1, breath: 0.06 },
  mew: { seconds: 0.4, pitch: [[0, 600], [0.35, 800], [1, 640]], mouth: [[0, 'm'], [0.16, 'i'], [0.55, 'a'], [1, 'o']], loud: [[0, 0], [0.14, 0.6], [0.45, 0.8], [1, 0]], rough: 0.02, breath: 0.06 },
  trill: { seconds: 0.46, pitch: [[0, 330], [0.45, 440], [0.8, 640], [1, 700]], mouth: [[0, 'm'], [0.55, 'm'], [0.82, 'i'], [1, 'i']], loud: [[0, 0], [0.1, 0.85], [0.6, 0.9], [0.85, 0.6], [1, 0]], rough: 0.03, breath: 0.04, rolled: 27 },
  yowl: { seconds: 1.5, pitch: [[0, 360], [0.2, 500], [0.5, 590], [0.75, 520], [1, 330]], mouth: [[0, 'u'], [0.2, 'o'], [0.45, 'a'], [0.72, 'o'], [1, 'u']], loud: [[0, 0], [0.12, 0.55], [0.45, 1], [0.8, 0.7], [1, 0]], rough: 0.24, breath: 0.07 },
};

const throat = (mouth, t, out) => {
  let i = 1;
  while (i < mouth.length - 1 && t > mouth[i][0]) i += 1;
  const a = MOUTH[mouth[i - 1][1]]; const b = MOUTH[mouth[i][1]];
  const s = smooth((t - mouth[i - 1][0]) / (mouth[i][0] - mouth[i - 1][0]));
  for (let k = 0; k < 4; k += 1) for (let j = 0; j < 3; j += 1) out[k][j] = a[k][j] + (b[k][j] - a[k][j]) * s;
  return out;
};
const passes = (formants, f) => {
  let sum = 0;
  for (const [at, wide, loud] of formants) { const d = (f - at) / wide; sum += loud / (1 + d * d); }
  return sum;
};
const level = (samples, peak) => {
  let most = 0;
  for (const v of samples) most = Math.max(most, Math.abs(v));
  for (let i = 0; i < samples.length; i += 1) samples[i] *= peak / (most || 1);
  return samples;
};

/** How far his mouth is open, `t` seconds into a call (0 shut, 1 wide). */
export function mouthAt(kind, t) {
  const call = CALLS[kind];
  const s = t / call.seconds;
  if (s <= 0 || s >= 1) return 0;
  const open = { m: 0, i: 0.4, a: 1, o: 0.55, u: 0.12 };
  return curve(call.mouth.map(([at, one]) => [at, open[one]]), s);
}

/** One call, as samples. Each `seed` says it a little differently; `high` lifts his whole voice. */
export function makeCall(kind, rate, seed = 1, high = 1) {
  const call = CALLS[kind];
  const rand = seeded(seed * 7919 + 13);
  const stretch = 0.92 + 0.18 * rand(); const lift = high * (0.95 + 0.1 * rand());
  const count = Math.round(call.seconds * stretch * rate);
  const out = new Float32Array(count);
  const formants = [0, 1, 2, 3].map(() => [0, 0, 0]);
  const BLOCK = 64;
  const most = Math.floor(9500 / 330);
  const loudness = new Float32Array(most + 1); const before = new Float32Array(most + 1);
  const bands = [0, 1, 2].map(() => [0, 0]);
  let phase = 0; let drift = 0; let wander = 0;
  for (let i = 0; i < count; i += BLOCK) {
    const t = i / count;
    throat(call.mouth, t, formants);
    // No throat holds a note exactly: the pitch wanders, and shakes a little.
    drift += (rand() - 0.5) * 0.0045 - drift * 0.04; wander += (rand() - 0.5) * 0.35 - wander * 0.25;
    const f0 = curve(call.pitch, t) * lift * (1 + drift + 0.006 * Math.sin(i / rate * 2 * Math.PI * 6.3) * smooth(t * 2.5));
    const loud = curve(call.loud, t);
    before.set(loudness);
    // Louder, a voice is brighter.
    for (let n = 1; n <= most; n += 1) loudness[n] = n * f0 < 9500 ? loud * passes(formants, n * f0) / n ** (1.25 - 0.45 * loud) : 0;
    for (let j = 0; j < BLOCK && i + j < count; j += 1) {
      const s = j / BLOCK;
      phase += f0 / rate;
      let v = 0;
      for (let n = 1; n <= most; n += 1) v += (before[n] + (loudness[n] - before[n]) * s) * Math.sin(2 * Math.PI * phase * n + n * n * 0.21);
      // Rough: every other beat of the voice falls short.
      v *= 1 + call.rough * (Math.sin(Math.PI * phase) * 1.4 + wander);
      if (call.rolled) v *= 0.42 + 0.58 * (0.5 + 0.5 * Math.sin((i + j) / rate * 2 * Math.PI * call.rolled)) ** 1.5 * (1 - smooth((t - 0.55) / 0.3)) + 0.58 * smooth((t - 0.55) / 0.3);
      // Breath through the same mouth.
      const air = (rand() * 2 - 1) * loud * call.breath;
      for (let k = 0; k < 3; k += 1) {
        const w = 2 * Math.sin(Math.PI * Math.min(formants[k][0], rate / 7) / rate); const band = bands[k];
        band[0] += w * band[1]; band[1] += w * (air - band[0] - 0.3 * band[1]);
        v += band[1] * formants[k][2] * 1.3;
      }
      out[i + j] = v;
    }
  }
  return level(out, 0.8);
}

/** A purr, in and out, `breaths` times: a soft knock about 26 times a second as his voice box opens. Its end meets its beginning, so it can go round. */
export function makePurr(rate, seed = 5, breaths = 3) {
  const rand = seeded(seed);
  const plan = [];
  for (let i = 0; i < breaths; i += 1) plan.push({ seconds: 1.18 + 0.2 * rand(), beat: 27.4, loud: 0.72, dark: 0.75 }, { seconds: 1.42 + 0.22 * rand(), beat: 24.6, loud: 1, dark: 1 });
  const count = Math.round(plan.reduce((s, p) => s + p.seconds, 0) * rate);
  const out = new Float32Array(count);
  let from = 0;
  for (const p of plan) {
    const n = p.seconds;
    let t = 0;
    while (t < n) {
      const s = t / n;
      const loud = p.loud * Math.min(1, smooth(s / 0.13)) * Math.min(1, smooth((1 - s) / 0.13)) * (0.86 + 0.28 * rand());
      // One knock: a thud from the chest, and a puff through the nose after it.
      const at = Math.round((from + t) * rate);
      const low = 74 * (0.94 + 0.12 * rand()); const mid = 212 * (0.9 + 0.2 * rand()); const nose = 560 * (0.85 + 0.3 * rand());
      let lp = 0; let hp = 0;
      for (let j = 0; j < rate * 0.05; j += 1) {
        const u = j / rate;
        const air = rand() * 2 - 1;
        lp += (air - lp) * 0.16; hp += (lp - hp) * 0.02;
        const v = Math.sin(2 * Math.PI * low * u) * Math.exp(-u * 62) * 0.9 * p.dark
          + Math.sin(2 * Math.PI * mid * u) * Math.exp(-u * 95) * 0.5
          + Math.sin(2 * Math.PI * nose * u) * Math.exp(-u * 150) * 0.17
          + (lp - hp) * Math.exp(-u * 70) * 0.62;
        out[(at + j) % count] += v * loud * Math.min(1, u * 900);
      }
      t += (1 / p.beat) * (0.965 + 0.07 * rand());
    }
    from += n;
  }
  return level(out, 0.6);
}

/** A hiss: breath forced between his teeth. */
export function makeHiss(rate, seed = 3) {
  const rand = seeded(seed);
  const count = Math.round(0.85 * rate);
  const out = new Float32Array(count);
  const a = [0, 0]; const b = [0, 0];
  for (let i = 0; i < count; i += 1) {
    const t = i / count;
    const loud = smooth(t / 0.06) * (1 - smooth((t - 0.45) / 0.55));
    const air = (rand() * 2 - 1);
    const f = 2 * Math.sin(Math.PI * (3300 + 900 * Math.sin(t * 3)) / rate); const g = 2 * Math.sin(Math.PI * 6200 / rate);
    a[0] += f * a[1]; a[1] += f * (air - a[0] - 0.7 * a[1]);
    b[0] += g * b[1]; b[1] += g * (air - b[0] - 0.8 * b[1]);
    out[i] = (a[1] + 0.8 * b[1]) * loud;
  }
  return level(out, 0.5);
}
