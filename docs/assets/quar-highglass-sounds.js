/**
 * Highglass's sounds, made as they are played (Web Audio), nothing recorded:
 * the hum of the car you fly, horns, doors, a chime for a fare, glass that
 * clears, rain, the murmur of traffic, and at night a slow synthesizer
 * somewhere high up, playing a piece of the city's own.
 */
import { seeded } from './quar-highglass-plan.js?v=90c2eb7757';

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));

/** A note: from one pitch to another over `length` seconds, dying away. */
function tone(s, from, to, length, level, type = 'sine', at = 0, rise = 0.004) {
  const { ctx, out, now } = s;
  const start = now + at;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, start);
  if (to !== from) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), start + length);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(level, start + rise);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  osc.connect(gain).connect(out);
  osc.start(start);
  osc.stop(start + length + 0.02);
}

/** Noise through a band that moves from one pitch to another. */
function hiss(s, from, to, length, level, { at = 0, rise = 0.004, q = 1, type = 'bandpass' } = {}) {
  const { ctx, out, now, noise, random } = s;
  const start = now + at;
  const source = ctx.createBufferSource();
  source.buffer = noise;
  source.loop = true;
  const band = ctx.createBiquadFilter();
  band.type = type;
  band.Q.value = q;
  band.frequency.setValueAtTime(from, start);
  band.frequency.exponentialRampToValueAtTime(to, start + length);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(level, start + rise);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  source.connect(band).connect(gain).connect(out);
  source.start(start, random() * 1.5);
  source.stop(start + length + 0.02);
}

/** Glass struck lightly: partials that are not in tune with one another. */
const glass = (s, f, level, long, at = 0) => { for (const [ratio, l, t] of [[1, 1, 1], [2.32, 0.42, 0.6], [4.25, 0.2, 0.34], [6.6, 0.09, 0.2]]) tone(s, f * ratio, f * ratio, long * t, level * l, 'sine', at, 0.003); };

export const SOUNDS = {
  taken: (s) => { hiss(s, 300, 1800, 0.35, 0.09, { rise: 0.12, q: 0.8 }); for (const [f, at] of [[392, 0], [587.3, 0.09], [784, 0.18]]) tone(s, f, f, 0.45, 0.07, 'triangle', at); },
  left: (s) => { for (const [f, at] of [[784, 0], [587.3, 0.1], [392, 0.2]]) tone(s, f, f, 0.4, 0.055, 'triangle', at); },
  call: (s) => { for (const at of [0, 0.16]) glass(s, 1318.5, 0.06, 0.5, at); },
  up: (s) => { tone(s, 130, 300, 0.4, 0.09, 'triangle', 0, 0.06); hiss(s, 400, 1500, 0.45, 0.06, { rise: 0.12, q: 0.7 }); },
  down: (s) => { tone(s, 260, 120, 0.3, 0.09, 'triangle', 0, 0.02); hiss(s, 1200, 320, 0.4, 0.07, { rise: 0.02, q: 0.7 }); tone(s, 96, 70, 0.12, 0.2, 'sine', 0.05); },
  aboard: (s) => { hiss(s, 500, 900, 0.14, 0.07, { q: 3 }); tone(s, 150, 96, 0.12, 0.24, 'sine', 0.16); glass(s, 987.8, 0.06, 0.7, 0.26); glass(s, 1318.5, 0.05, 0.8, 0.36); },
  // A fare paid: as many notes as stars, and coins.
  paid: (s, stars = 3) => { const notes = [587.3, 740, 880, 1174.7]; for (let k = 0; k <= stars; k += 1) { tone(s, notes[k], notes[k], k === stars ? 1.3 : 0.45, 0.09, 'triangle', k * 0.13); glass(s, notes[k] * 2, 0.03, 0.6, k * 0.13); } for (let k = 0; k < 4; k += 1) glass(s, 2600 + 500 * s.random(), 0.022, 0.25, 0.12 * stars + 0.2 + k * 0.06); },
  putOut: (s) => { tone(s, 330, 262, 0.4, 0.07, 'triangle'); },
  // Against glass: it rings, it does not break.
  bump: (s) => { tone(s, 160, 70, 0.18, 0.4); glass(s, 410 + 120 * s.random(), 0.12, 0.7); hiss(s, 1800, 500, 0.12, 0.14, { q: 0.7 }); },
  horn: (s) => { const f = 415 + 180 * s.random(); for (const at of s.random() < 0.5 ? [0] : [0, 0.17]) { tone(s, f, f, 0.13, 0.05, 'square', at, 0.01); tone(s, f * 1.26, f * 1.26, 0.13, 0.035, 'square', at, 0.01); } },
  // Through the Ring.
  ring: (s) => { hiss(s, 300, 2600, 0.7, 0.13, { rise: 0.28, q: 0.9 }); for (const [f, at] of [[440, 0.05], [554.4, 0.1], [659.3, 0.15], [880, 0.2], [1108.7, 0.25]]) tone(s, f, f, 1.4, 0.045, 'triangle', at, 0.03); },
  high: (s) => { [880, 1108.7, 1318.5, 1760].forEach((f, k) => glass(s, f, 0.045, 1.2, k * 0.09)); },
  shift: (s) => { for (const at of [0, 0.18, 0.36]) tone(s, 660, 660, 0.12, 0.09, 'square', at, 0.008); tone(s, 990, 990, 0.5, 0.09, 'square', 0.54, 0.008); },
  tick: (s) => { glass(s, 1760, 0.07, 0.2); },
  lastRide: (s) => { for (const at of [0, 0.2]) tone(s, 440, 440, 0.16, 0.08, 'square', at, 0.008); },
  shiftOver: (s) => { [523.3, 659.3, 784, 1046.5, 1318.5].forEach((f, k) => tone(s, f, f, k === 4 ? 1.8 : 0.5, 0.085, 'triangle', k * 0.12)); hiss(s, 600, 4000, 0.9, 0.05, { rise: 0.5 }); },
  // A tower's glass clears from the street up.
  open: (s) => { for (let k = 0; k < 14; k += 1) glass(s, 520 * 2 ** (k / 7) * (1 + 0.01 * s.random()), 0.03, 0.9, k * 0.11); hiss(s, 700, 5200, 1.7, 0.05, { rise: 1.1, q: 1.2 }); },
  close: (s) => { for (let k = 0; k < 9; k += 1) glass(s, 1900 / 2 ** (k / 5), 0.026, 0.6, k * 0.08); },
  rain: (s) => { tone(s, 58, 34, 2.4, 0.22, 'sine', 0.2, 0.3); hiss(s, 180, 70, 2.6, 0.22, { at: 0.2, rise: 0.35, q: 0.6 }); },
  fog: (s) => { for (const at of [0, 1.1]) { tone(s, 98, 96, 0.9, 0.1, 'sawtooth', at, 0.14); tone(s, 147, 145, 0.9, 0.05, 'triangle', at, 0.14); } },
  placed: (s) => { hiss(s, 200, 1600, 1.0, 0.08, { rise: 0.5, q: 0.6 }); [261.6, 392, 523.3, 784].forEach((f, k) => glass(s, f, 0.07, 1.6, 0.1 + k * 0.09)); },
};

/** The night's piece: four bars of a chord each, and the notes that climb through it in eighths. */
const PIECE = [
  { bass: 38, notes: [62, 69, 72, 77, 76, 72, 69, 65] },
  { bass: 34, notes: [62, 65, 70, 74, 77, 74, 70, 65] },
  { bass: 41, notes: [60, 65, 69, 72, 76, 72, 69, 64] },
  { bass: 36, notes: [60, 64, 67, 71, 74, 71, 67, 64] },
  { bass: 38, notes: [62, 69, 74, 77, 81, 77, 74, 69] },
  { bass: 31, notes: [58, 62, 67, 70, 74, 70, 67, 65] },
  { bass: 34, notes: [62, 65, 69, 74, 76, 74, 69, 65] },
  { bass: 33, notes: [61, 64, 69, 73, 76, 79, 76, 73] },
];
const EIGHTH = 60 / 84 / 2;
const pitch = (midi) => 440 * 2 ** ((midi - 69) / 12);

export class HighglassSounds {
  constructor(context = null) {
    this.on = true;
    this.context = null;
    this.live = !context;
    this.loops = {};
    this.random = seeded(31);
    this.piece = { step: 0, at: 0 };
    if (context) this.attach(context);
  }

  attach(context) {
    this.context = context;
    const length = context.sampleRate * 2;
    this.noise = context.createBuffer(1, length, context.sampleRate);
    const data = this.noise.getChannelData(0);
    const random = seeded(5);
    for (let i = 0; i < length; i += 1) data[i] = random() * 2 - 1;
    this.out = context.createGain();
    this.out.gain.value = 0.85;
    const squeeze = context.createDynamicsCompressor();
    squeeze.threshold.value = -16;
    squeeze.ratio.value = 4;
    squeeze.attack.value = 0.004;
    squeeze.release.value = 0.2;
    this.out.connect(squeeze).connect(context.destination);
    // The synthesizer's own way out: soft, with an echo between the towers.
    this.far = context.createBiquadFilter();
    this.far.type = 'lowpass';
    this.far.frequency.value = 1500;
    this.band = context.createGain();
    this.band.gain.value = 0.0001;
    const echo = context.createDelay(1);
    echo.delayTime.value = EIGHTH * 1.5;
    const back = context.createGain();
    back.gain.value = 0.42;
    echo.connect(back).connect(echo);
    this.far.connect(this.band).connect(this.out);
    this.far.connect(echo);
    echo.connect(this.band);
  }

  /** From a tap: browsers let sound begin only then. */
  wake() {
    if (!this.live) return;
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    if (!this.context) this.attach(new Context());
    if (this.context.state === 'suspended') this.context.resume();
  }

  get ready() { return Boolean(this.on && this.context && (!this.live || this.context.state === 'running')); }

  setOn(on) { this.on = Boolean(on); if (!this.on) this.quiet(); }

  /** A sound, as loud as `strength`, from the left (-1) to the right (1). */
  play(kind, strength = 1, pan = 0, more = undefined) {
    const make = SOUNDS[kind];
    if (!this.ready || !make) return;
    const ctx = this.context;
    const out = ctx.createGain();
    out.gain.value = clamp(strength, 0.02, 1);
    if (ctx.createStereoPanner) { const panner = ctx.createStereoPanner(); panner.pan.value = clamp(pan, -1, 1); out.connect(panner).connect(this.out); } else out.connect(this.out);
    make({ ctx, now: ctx.currentTime, out, noise: this.noise, random: this.random }, more);
  }

  /** What goes on: noise through filters, or two reeds a little apart. */
  loop(name, { filters = [], reeds = null }) {
    if (this.loops[name]) return this.loops[name];
    const ctx = this.context;
    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    const loop = { gain, sources: [], filters: [] };
    const into = filters.reduceRight((next, [type, frequency, q]) => { const filter = ctx.createBiquadFilter(); filter.type = type; filter.frequency.value = frequency; filter.Q.value = q; filter.connect(next); loop.filters.unshift(filter); return filter; }, gain);
    if (reeds) for (const [type, ratio] of reeds) { const osc = ctx.createOscillator(); osc.type = type; osc.frequency.value = 80 * ratio; osc.connect(into); osc.start(); loop.sources.push(osc); (loop.reeds ??= []).push([osc, ratio]); } else { const source = ctx.createBufferSource(); source.buffer = this.noise; source.loop = true; source.connect(into); source.start(); loop.sources.push(source); }
    gain.connect(this.out);
    this.loops[name] = loop;
    return loop;
  }

  level(name, level, made, rate = null, bright = null) {
    if (level <= 0.0002 && !this.loops[name]) return;
    const loop = this.loop(name, made);
    const now = this.context.currentTime;
    loop.gain.gain.setTargetAtTime(Math.max(0.0001, level), now, 0.14);
    if (rate && loop.reeds) for (const [osc, ratio] of loop.reeds) osc.frequency.setTargetAtTime(rate * ratio, now, 0.09);
    if (bright) loop.filters[0].frequency.setTargetAtTime(bright, now, 0.1);
  }

  quiet() {
    for (const [name, loop] of Object.entries(this.loops)) { const now = this.context.currentTime; loop.gain.gain.setTargetAtTime(0.0001, now, 0.15); for (const source of loop.sources) source.stop(now + 1); delete this.loops[name]; }
    if (this.band) this.band.gain.setTargetAtTime(0.0001, this.context.currentTime, 0.3);
  }

  /** The night's piece a step at a time, a little ahead of the clock. */
  playPiece(level) {
    const ctx = this.context;
    const now = ctx.currentTime;
    this.band.gain.setTargetAtTime(Math.max(0.0001, level), now, 1.6);
    const { piece } = this;
    if (level < 0.002) { piece.at = 0; return; }
    if (piece.at < now) piece.at = now + (piece.at ? 0.05 : 0.3);
    const note = (midi, at, long, loud, type, rise) => {
      for (const apart of [0.997, 1.0035]) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.value = pitch(midi) * apart;
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.linearRampToValueAtTime(loud, at + rise);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + long);
        osc.connect(gain).connect(this.far);
        osc.start(at);
        osc.stop(at + long + 0.02);
      }
    };
    while (piece.at < now + 0.5) {
      const bar = PIECE[Math.floor(piece.step / 8) % PIECE.length];
      const k = piece.step % 8;
      if (k === 0) { note(bar.bass, piece.at, EIGHTH * 7.5, 0.16, 'sawtooth', 0.4); for (const n of [bar.notes[0], bar.notes[1], bar.notes[3]]) note(n, piece.at, EIGHTH * 8.4, 0.035, 'sawtooth', EIGHTH * 2); }
      note(bar.notes[k] + 12, piece.at, EIGHTH * 1.8, 0.05, 'triangle', 0.008);
      piece.step += 1;
      piece.at += EIGHTH;
    }
  }

  /** Each frame: the traffic, the car you fly, the rain, and at night the synthesizer. */
  update({ open, city = null, near = 0.8 }) {
    if (!this.ready) return;
    if (!open || !city) { if (Object.keys(this.loops).length) this.quiet(); return; }
    const close = clamp(1.3 - near * 0.55, 0.3, 1);
    this.level('traffic', 0.02 * close, { filters: [['bandpass', 260, 0.7], ['lowpass', 700, 0.6]] });
    this.level('air', 0.006 * close, { filters: [['bandpass', 1500, 0.8]] });
    const { taxi } = city;
    const flying = taxi && !taxi.pad;
    const pace = flying ? clamp(Math.hypot(...taxi.move) / 0.25) : 0;
    this.level('hum', taxi ? 0.018 + 0.05 * pace + (flying ? 0.014 : 0) : 0, { reeds: [['sawtooth', 1], ['sawtooth', 1.007], ['triangle', 2.005], ['sine', 3.01]], filters: [['lowpass', 420, 2]] }, 68 + 96 * pace + (flying ? taxi.move[1] * 160 : 0), 330 + 1100 * pace);
    this.level('wind', flying ? 0.05 * pace * pace : 0, { filters: [['bandpass', 900, 0.7]] });
    this.level('rain', 0.045 * city.rain * close, { filters: [['highpass', 1300, 0.4], ['lowpass', 7000, 0.5]] });
    this.level('drips', 0.02 * city.rain * close, { filters: [['bandpass', 520, 0.8]] });
    const h = city.hour;
    this.playPiece(0.22 * clamp((h - 18.8) / 1.0) * close);
  }
}
