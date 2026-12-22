/**
 * The Red Mill's sounds, made as they are played (Web Audio), nothing
 * recorded: the engine's breath at each half turn, the stones' low grinding,
 * the belts' slap and the reels' rustle while the front is open, crickets and
 * a dog far off of an evening, and what the page's own doings sound like.
 */
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));

function seeded(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** A note: from one pitch to another over `length` seconds, dying away. */
function tone(s, from, to, length, level, type = 'sine', at = 0, rise = 0.004) {
  const start = s.now + at; const osc = s.ctx.createOscillator(); const gain = s.ctx.createGain(); osc.type = type; osc.frequency.setValueAtTime(from, start); if (to !== from) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), start + length);
  gain.gain.setValueAtTime(0.0001, start); gain.gain.exponentialRampToValueAtTime(level, start + rise); gain.gain.exponentialRampToValueAtTime(0.0001, start + length); osc.connect(gain).connect(s.out); osc.start(start); osc.stop(start + length + 0.02);
}

/** Noise through a band that moves from one pitch to another. */
function hiss(s, from, to, length, level, { at = 0, rise = 0.004, q = 1, type = 'bandpass' } = {}) {
  const start = s.now + at; const source = s.ctx.createBufferSource(); source.buffer = s.noise; source.loop = true; const band = s.ctx.createBiquadFilter(); band.type = type; band.Q.value = q; band.frequency.setValueAtTime(from, start); band.frequency.exponentialRampToValueAtTime(to, start + length);
  const gain = s.ctx.createGain(); gain.gain.setValueAtTime(0.0001, start); gain.gain.exponentialRampToValueAtTime(level, start + rise); gain.gain.exponentialRampToValueAtTime(0.0001, start + length); source.connect(band).connect(gain).connect(s.out); source.start(start, s.random() * 1.5); source.stop(start + length + 0.02);
}

const SOUNDS = {
  // Set down: stone on stone, dust running after.
  placed: (s) => { tone(s, 96, 44, 0.42, 0.5); hiss(s, 420, 140, 0.3, 0.26, { q: 0.7 }); for (let k = 0; k < 7; k += 1) hiss(s, 1500 + 900 * s.random(), 700, 0.05, 0.03, { at: 0.12 + k * 0.05 + s.random() * 0.03, q: 2 }); },
  // The front drawn aside: a bolt, a long low rolling, and the valve opened.
  open: (s) => { tone(s, 420, 380, 0.07, 0.16, 'triangle'); tone(s, 170, 120, 0.12, 0.3, 'sine', 0.05); hiss(s, 130, 230, 1.5, 0.34, { at: 0.12, rise: 0.4, q: 1.6 }); hiss(s, 3200, 5200, 1.1, 0.05, { at: 0.8, rise: 0.4, q: 0.6 }); },
  shut: (s) => { hiss(s, 230, 120, 1.2, 0.3, { rise: 0.3, q: 1.6 }); tone(s, 120, 58, 0.34, 0.46, 'sine', 1.12); tone(s, 400, 360, 0.08, 0.14, 'triangle', 1.2); },
  // A card: a page turned.
  card: (s) => { hiss(s, 1600, 3600, 0.16, 0.06, { rise: 0.05, q: 0.7 }); tone(s, 620, 610, 0.09, 0.05, 'triangle', 0.05); },
  mark: (s) => { tone(s, 880, 880, 0.12, 0.1, 'triangle'); tone(s, 1320, 1320, 0.16, 0.06, 'sine', 0.05); },
  // Laid over the real one: the noon bell of a church down the hill.
  lined: (s) => { for (const [ratio, level, long] of [[0.5, 0.4, 1.7], [1, 1, 1.2], [1.19, 0.55, 0.9], [1.5, 0.4, 0.7], [2, 0.5, 0.5], [2.74, 0.2, 0.3]]) tone(s, 294 * ratio, 293.4 * ratio, 2.6 * long, 0.13 * level, 'sine', 0, 0.005); },
  poor: (s) => { tone(s, 330, 262, 0.3, 0.1, 'triangle'); },
  chuff: (s, hard = 1) => { hiss(s, 520, 240, 0.2, 0.2 * hard, { rise: 0.02, q: 0.8 }); hiss(s, 2600, 1500, 0.12, 0.045 * hard, { rise: 0.015, q: 0.6 }); tone(s, 74, 52, 0.16, 0.2 * hard); },
  slap: (s) => { hiss(s, 1300, 700, 0.035, 0.07, { q: 1.2 }); tone(s, 210, 160, 0.04, 0.05); },
  cricket: (s) => { const f = 4100 + 500 * s.random(); const n = 3 + Math.floor(s.random() * 3); for (let k = 0; k < n; k += 1) tone(s, f, f * 0.99, 0.045, 0.02, 'sine', k * 0.062, 0.01); },
  dog: (s) => { for (const at of s.random() > 0.5 ? [0, 0.36] : [0]) { tone(s, 420, 250, 0.14, 0.016, 'sawtooth', at, 0.012); hiss(s, 900, 500, 0.12, 0.012, { at }); } },
};

export class MillSounds {
  constructor(context = null) { this.on = true; this.context = null; this.live = !context; this.random = seeded(31); this.beat = 0; this.next = { slap: 0, cricket: 0.6, dog: 6 }; if (context) this.attach(context); }

  attach(context) {
    this.context = context; const length = context.sampleRate * 2; this.noise = context.createBuffer(1, length, context.sampleRate); const data = this.noise.getChannelData(0); const random = seeded(5); for (let i = 0; i < length; i += 1) data[i] = random() * 2 - 1;
    this.out = context.createGain(); this.out.gain.value = 0.85; const squeeze = context.createDynamicsCompressor(); squeeze.threshold.value = -16; squeeze.ratio.value = 4; squeeze.attack.value = 0.004; squeeze.release.value = 0.2; this.out.connect(squeeze).connect(context.destination);
    // The stones: a low, uneven grinding that never stops while they turn; the sliding edge: a dry whisper.
    const loop = (type, frequency, q) => { const source = context.createBufferSource(); source.buffer = this.noise; source.loop = true; const band = context.createBiquadFilter(); band.type = type; band.frequency.value = frequency; band.Q.value = q; const gain = context.createGain(); gain.gain.value = 0; source.connect(band).connect(gain).connect(this.out); source.start(); return { band, gain }; };
    this.loops = { stones: loop('bandpass', 105, 1.1), silk: loop('bandpass', 2300, 0.5), slide: loop('bandpass', 900, 0.8) };
  }

  /** From a tap: the browser lets sounds begin only then. */
  wake() { if (!this.on) return; try { if (!this.context) this.attach(new (window.AudioContext || window.webkitAudioContext)()); if (this.live && this.context.state !== 'running') this.context.resume().catch(() => {}); } catch { this.on = false; } }

  setOn(on) { this.on = on; if (!on && this.context) for (const { gain } of Object.values(this.loops)) gain.gain.value = 0; }

  get ready() { return Boolean(this.context && this.context.state === 'running'); }

  play(name, level = 0.8, what = undefined) {
    if (!this.on || !this.context) return; const { context: ctx } = this; const out = ctx.createGain(); out.gain.value = level; out.connect(this.out); SOUNDS[name]({ ctx, out, now: ctx.currentTime + 0.01, noise: this.noise, random: this.random }, what); setTimeout(() => out.disconnect(), 6000);
  }

  /** Each frame: `open` how far the front is open, `turn` the engine's angle, `near` how close one is (0 to 1), `sliding` the edge moving, `dusk`. */
  update(delta, { running = true, open = 0, turn = 0, near = 1, sliding = 0, dusk = 0 } = {}) {
    if (!this.on || !this.context) return; const now = this.context.currentTime; const set = (name, value) => this.loops[name].gain.gain.setTargetAtTime(value, now, 0.12); const heard = running ? open * near : 0;
    set('stones', 0.5 * heard); set('silk', 0.012 * heard); set('slide', running ? 0.05 * clamp(sliding) : 0); this.loops.stones.band.frequency.setTargetAtTime(100 + 16 * Math.sin(turn * 0.63), now, 0.1); if (!running) return;
    const beat = Math.floor(turn / Math.PI); if (beat !== this.beat) { this.beat = beat; if (heard > 0.02) this.play('chuff', heard, beat % 2 ? 1 : 0.82); }
    for (const id of Object.keys(this.next)) this.next[id] -= delta; if (this.next.slap <= 0) { this.next.slap = 0.41; if (heard > 0.02) this.play('slap', 0.7 * heard); }
    if (this.next.cricket <= 0) { this.next.cricket = 0.35 + 0.9 * this.random(); if (dusk > 0.4) this.play('cricket', 0.5 * dusk * (0.3 + 0.7 * this.random())); } if (this.next.dog <= 0) { this.next.dog = 11 + 14 * this.random(); if (dusk > 0.6) this.play('dog', 0.7); }
  }

  quiet() { if (this.context) for (const { gain } of Object.values(this.loops)) gain.gain.setTargetAtTime(0, this.context.currentTime, 0.1); }
}
