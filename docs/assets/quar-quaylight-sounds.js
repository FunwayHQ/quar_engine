/**
 * Quaylight's sounds, made as they are played (Web Audio), nothing recorded:
 * the tower's bell, the bridges' bells and the rumble of their leaves, boats'
 * motors and horns, oars, wood knocking on stone, the siren before a high
 * water, pigeons and gulls, a chime for an errand done, water lapping, the
 * murmur of the squares, and in the evening an accordion somewhere, playing a
 * waltz of the city's own.
 */
import { seeded } from './quar-quaylight-plan.js?v=72950b3129';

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

/** A bell's partials against its strike note, how loud and how long each rings. */
const BELL = [[0.5, 0.5, 1.6], [1, 1, 1.1], [1.19, 0.62, 0.9], [1.5, 0.42, 0.7], [2, 0.6, 0.6], [2.52, 0.26, 0.4], [3.01, 0.18, 0.28], [4.1, 0.1, 0.18]];

const SOUNDS = {
  // The tower strikes: a large bell some way off.
  bell: (s) => { for (const [ratio, level, long] of BELL) tone(s, 233 * ratio * (1 + (s.random() - 0.5) * 0.001), 233 * ratio, 3.4 * long, 0.17 * level, 'sine', 0, 0.006); hiss(s, 1800, 900, 0.06, 0.05); },
  // The bridge's bell: quick and bright.
  ding: (s) => { for (const [ratio, level, long] of [[1, 1, 1], [2.76, 0.5, 0.5], [5.4, 0.22, 0.25]]) tone(s, 1180 * ratio, 1180 * ratio, 0.42 * long, 0.09 * level); },
  // Its leaves come to rest.
  clunk: (s) => { tone(s, 92, 52, 0.34, 0.4); hiss(s, 380, 160, 0.2, 0.18, { q: 0.7 }); tone(s, 610, 580, 0.16, 0.05, 'triangle', 0.02); },
  // A boat's horn: two reeds a little apart.
  horn: (s) => { for (const [f, l] of [[311, 0.07], [392, 0.055], [313.4, 0.05]]) { tone(s, f, f * 0.995, 0.75, l, 'sawtooth', 0, 0.05); } },
  // The siren before a high water: long notes that climb.
  siren: (s) => { [392, 440, 493.9].forEach((f, k) => { for (const d of [0.997, 1.003]) tone(s, f * 0.94 * d, f * d, 1.5, 0.055, 'triangle', k * 1.25, 0.4); }); },
  ebb: (s) => { [493.9, 392].forEach((f, k) => tone(s, f, f * 0.97, 1.3, 0.05, 'triangle', k * 0.9, 0.3)); },
  // Wood against stone, harder or softer.
  bump: (s) => { tone(s, 170, 78, 0.16, 0.42); hiss(s, 900, 300, 0.09, 0.2, { q: 0.8 }); hiss(s, 2600, 1200, 0.2, 0.05, { at: 0.03 }); },
  // An oar's blade in the water.
  oar: (s) => { hiss(s, 700, 1500, 0.2, 0.075, { rise: 0.05, q: 0.8 }); tone(s, 340, 560, 0.05, 0.035, 'sine', 0.05); },
  // Alongside: ropes, a knock, a step on the boards.
  moor: (s) => { hiss(s, 420, 700, 0.22, 0.05, { rise: 0.08, q: 5 }); tone(s, 150, 96, 0.12, 0.16, 'sine', 0.22); },
  loaded: (s) => { tone(s, 130, 84, 0.12, 0.3); tone(s, 126, 80, 0.12, 0.26, 'sine', 0.16); for (const [f, at] of [[587.3, 0.3], [880, 0.42]]) tone(s, f, f, 0.5, 0.075, 'triangle', at); },
  job: (s) => { for (const [f, at] of [[659.3, 0], [784, 0.1]]) tone(s, f, f, 0.4, 0.07, 'triangle', at); },
  helm: (s) => { for (const at of [0, 0.22]) for (const [ratio, level, long] of [[1, 1, 1], [2.7, 0.45, 0.5], [5.2, 0.2, 0.25]]) tone(s, 880 * ratio, 880 * ratio, 0.6 * long, 0.09 * level, 'sine', at); },
  left: (s) => { for (const [f, at] of [[784, 0], [587.3, 0.12]]) tone(s, f, f, 0.4, 0.06, 'triangle', at); },
  // An errand done: as many notes as stars, and a last one that stays.
  done: (s, stars) => { const notes = [523.3, 659.3, 784, 1046.5]; for (let k = 0; k <= stars; k += 1) { const f = notes[k]; tone(s, f, f, k === stars ? 1.5 : 0.5, 0.1, 'triangle', k * 0.15); tone(s, f * 2, f * 2, 0.5, 0.03, 'sine', k * 0.15); } },
  // Wings, many at once.
  flutter: (s) => { for (let k = 0; k < 16; k += 1) hiss(s, 900 + 700 * s.random(), 500, 0.05, 0.05 * (1 - k / 20), { at: k * 0.052 + s.random() * 0.02, q: 0.9 }); },
  gull: (s) => { const base = 1150 + 260 * s.random(); for (let k = 0; k < 3 + Math.floor(s.random() * 2); k += 1) { tone(s, base * 0.8, base * 1.18, 0.11, 0.028, 'sawtooth', k * 0.3, 0.03); tone(s, base * 1.18, base * 0.72, 0.17, 0.028, 'sawtooth', k * 0.3 + 0.11, 0.01); } },
  placed: (s) => { hiss(s, 260, 900, 0.9, 0.09, { rise: 0.3, q: 0.6 }); SOUNDS.bell({ ...s, out: s.out }); },
};

/**
 * The waltz, in three: eight bars and their answer, in A minor. Each bar is the
 * bass note, the chord on two and three, and the melody as `[beat, note, beats]`.
 */
const WALTZ = [
  ['A2', ['C4', 'E4', 'A4'], [[0, 'E5', 1.5], [1.5, 'D5', 0.5], [2, 'C5', 1]]],
  ['E2', ['C4', 'E4', 'A4'], [[0, 'B4', 1], [1, 'C5', 1], [2, 'A4', 1]]],
  ['D3', ['D4', 'F4', 'A4'], [[0, 'D5', 1.5], [1.5, 'E5', 0.5], [2, 'F5', 1]]],
  ['A2', ['D4', 'F4', 'A4'], [[0, 'A5', 2], [2, 'F5', 1]]],
  ['G2', ['D4', 'F4', 'B4'], [[0, 'G5', 1], [1, 'F5', 1], [2, 'D5', 1]]],
  ['C3', ['C4', 'E4', 'G4'], [[0, 'E5', 2], [2, 'G4', 1]]],
  ['E2', ['D4', 'E4', 'G#4'], [[0, 'B4', 1], [1, 'D5', 1], [2, 'G#4', 1]]],
  ['A2', ['C4', 'E4', 'A4'], [[0, 'A4', 3]]],
  ['F2', ['C4', 'F4', 'A4'], [[0, 'C5', 1], [1, 'F5', 1], [2, 'A5', 1]]],
  ['C3', ['C4', 'E4', 'G4'], [[0, 'G5', 1.5], [1.5, 'E5', 0.5], [2, 'C5', 1]]],
  ['D3', ['D4', 'F4', 'A4'], [[0, 'D5', 1], [1, 'F5', 1], [2, 'E5', 1]]],
  ['A2', ['C4', 'E4', 'A4'], [[0, 'C5', 2], [2, 'A4', 1]]],
  ['B2', ['D4', 'F4', 'A4'], [[0, 'B4', 1], [1, 'D5', 1], [2, 'F5', 1]]],
  ['E2', ['D4', 'E4', 'G#4'], [[0, 'E5', 1.5], [1.5, 'D5', 0.5], [2, 'B4', 1]]],
  ['A2', ['C4', 'E4', 'A4'], [[0, 'C5', 1], [1, 'B4', 1], [2, 'G#4', 1]]],
  ['A2', ['C4', 'E4', 'A4'], [[0, 'A4', 3]]],
];
const BEAT = 60 / 138;
const STEPS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const pitch = (name) => 440 * 2 ** ((STEPS[name[0]] + (name[1] === '#' ? 1 : 0) + (Number(name.at(-1)) - 4) * 12 - 9) / 12);

export class CitySounds {
  constructor(context = null) {
    this.on = true;
    this.context = null;
    this.live = !context;
    this.loops = {};
    this.random = seeded(29);
    this.nextGull = 5;
    this.nextDing = {};
    this.waltz = { bar: 0, at: 0, rest: 4 };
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
    // The accordion's reeds: strong odd partials, softened by the streets between.
    const partials = [0, 1, 0.62, 0.74, 0.34, 0.42, 0.18, 0.22, 0.1, 0.1, 0.05];
    this.reed = context.createPeriodicWave(new Float32Array(partials.length), Float32Array.from(partials));
    this.far = context.createBiquadFilter();
    this.far.type = 'lowpass';
    this.far.frequency.value = 1750;
    this.band = context.createGain();
    this.band.gain.value = 0.0001;
    this.far.connect(this.band).connect(this.out);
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

  /** Noise that goes on, through filters; `beat` gives it a motor's pulse. */
  loop(name, filters, beat = null) {
    if (this.loops[name]) return this.loops[name];
    const ctx = this.context;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    let node = source;
    for (const [type, frequency, q] of filters) { const filter = ctx.createBiquadFilter(); filter.type = type; filter.frequency.value = frequency; filter.Q.value = q; node.connect(filter); node = filter; }
    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    const loop = { source, gain, sources: [source] };
    if (beat) {
      const pulse = ctx.createGain();
      pulse.gain.value = 0.5;
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = beat;
      const deep = ctx.createGain();
      deep.gain.value = 0.5;
      osc.connect(deep).connect(pulse.gain);
      node.connect(pulse);
      node = pulse;
      osc.start();
      loop.beat = osc;
      loop.sources.push(osc);
    }
    node.connect(gain).connect(this.out);
    source.start();
    this.loops[name] = loop;
    return loop;
  }

  level(name, level, filters, beat = null, rate = null) {
    if (level <= 0.0002 && !this.loops[name]) return;
    const loop = this.loop(name, filters, beat);
    const now = this.context.currentTime;
    loop.gain.gain.setTargetAtTime(Math.max(0.0001, level), now, 0.18);
    if (rate && loop.beat) loop.beat.frequency.setTargetAtTime(rate, now, 0.12);
  }

  quiet() {
    for (const [name, loop] of Object.entries(this.loops)) { const now = this.context.currentTime; loop.gain.gain.setTargetAtTime(0.0001, now, 0.15); for (const source of loop.sources) source.stop(now + 1); delete this.loops[name]; }
    if (this.band) this.band.gain.setTargetAtTime(0.0001, this.context.currentTime, 0.3);
  }

  /** The waltz a bar at a time, a little ahead of the clock. */
  playWaltz(level) {
    const ctx = this.context;
    const now = ctx.currentTime;
    this.band.gain.setTargetAtTime(Math.max(0.0001, level), now, 1.2);
    const { waltz } = this;
    if (level < 0.002) { waltz.at = 0; return; }
    if (waltz.at < now) waltz.at = now + (waltz.at ? 0.05 : 0.4);
    while (waltz.at < now + 0.5) {
      const [bass, chord, melody] = WALTZ[waltz.bar % WALTZ.length];
      const note = (name, at, long, loud) => {
        for (const apart of [0.9985, 1.0022]) {
          const osc = ctx.createOscillator();
          osc.setPeriodicWave(this.reed);
          osc.frequency.value = pitch(name) * apart;
          const gain = ctx.createGain();
          gain.gain.setValueAtTime(0.0001, at);
          gain.gain.linearRampToValueAtTime(loud, at + 0.05);
          gain.gain.setValueAtTime(loud, at + Math.max(0.06, long - 0.07));
          gain.gain.linearRampToValueAtTime(0.0001, at + long);
          osc.connect(gain).connect(this.far);
          osc.start(at);
          osc.stop(at + long + 0.02);
        }
      };
      const lean = (beat) => waltz.at + beat * BEAT + (beat === 1 ? -0.018 : 0);
      note(bass, lean(0), BEAT * 0.8, 0.17);
      for (const beat of [1, 2]) for (const name of chord) note(name, lean(beat), BEAT * 0.42, 0.055);
      for (const [beat, name, beats] of melody) note(name, waltz.at + beat * BEAT, beats * BEAT * 0.96, 0.15);
      waltz.bar += 1;
      waltz.at += 3 * BEAT;
      // Between two times round, the player rests.
      if (waltz.bar % WALTZ.length === 0) waltz.at += 7;
    }
  }

  /**
   * Each frame: the water, the squares, the motor or oar of the boat at your
   * hand, the bridges' machinery, gulls by day and the accordion in the evening.
   */
  update(dt, { open, city = null, near = 0.6 }) {
    if (!this.ready) return;
    if (!open || !city) { if (Object.keys(this.loops).length) this.quiet(); return; }
    const close = clamp(1.25 - near * 0.55, 0.3, 1);
    this.level('water', 0.026 * close * (1 + 0.5 * city.tide), [['bandpass', 480, 0.6], ['lowpass', 1500, 0.6]]);
    const people = city.people.reduce((n, one) => n + (one.out > 0.5 ? 1 : 0), 0) / Math.max(1, city.people.length);
    this.level('murmur', 0.02 * people * close, [['bandpass', 420, 1.6], ['bandpass', 700, 0.8]]);
    const { helm } = city;
    const drive = helm?.motor ? 0.25 + 0.75 * Math.min(1, Math.abs(helm.throttle) * 0.7 + Math.abs(helm.v) / helm.top * 0.5) : 0;
    this.level('motor', helm?.motor ? 0.11 * drive * helm.motor : 0, [['lowpass', 420, 1.2], ['highpass', 60, 0.7]], 14, helm?.motor ? (helm.kind === 'taxi' ? 17 : 10) + 17 * drive : null);
    const moving = city.bridges.some((bridge) => bridge.state === 'rising' || bridge.state === 'lowering');
    this.level('gears', moving ? 0.075 * close : 0, [['bandpass', 210, 1.4], ['lowpass', 700, 0.7]], 9);
    for (const bridge of city.bridges) {
      if (bridge.state !== 'bell') continue;
      this.nextDing[bridge.id] = (this.nextDing[bridge.id] ?? 0) - dt;
      if (this.nextDing[bridge.id] <= 0) { this.nextDing[bridge.id] = 0.26; this.play('ding', 0.55 * close, clamp(bridge.x * 1.6, -1, 1)); }
    }
    this.nextGull -= dt;
    if (this.nextGull <= 0) { this.nextGull = 8 + 14 * this.random(); if (city.dark < 0.5) this.play('gull', 0.5, this.random() * 1.6 - 0.8); }
    const h = city.hour;
    const evening = h > 17.4 && h < 24.6 ? Math.min(1, (h - 17.4) / 0.8, (24.6 - h) / 0.8) : 0;
    this.playWaltz(0.2 * evening * close);
  }
}
