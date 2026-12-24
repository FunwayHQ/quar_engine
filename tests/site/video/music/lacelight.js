/* Lacelight's theme: the composition and its synthesis, for the shoes' 30 s video.
 *
 * Runs in a page, as synth.js and bangerdome.js do, and answers to the same
 * calls: window.QUAR.render(30) renders it in an OfflineAudioContext (48 kHz,
 * stereo) and keeps the result for window.QUAR.readChunk(); window.QUAR.meta(30)
 * says where its bars, sections and hits fall. Everything is made here from
 * oscillators and noise computed in code; all randomness comes from seeded
 * generators.
 *
 * A shop window at night: deep house, 120 beats a minute in 4/4 (a sixteenth
 * is 0.125 s, the second of each pair a little late; a bar 2 s), in F minor,
 * its chords ninths on an electric piano, a round bass that gives way to the
 * drum, fingers snapped, and shoes: soles on a pavement keep time where the
 * pairs walk, a heel knocks for the boots, a sole squeaks. Fifteen bars:
 *
 *   1     two steps up to the line, and snaps
 *   2     the light goes over them (2 s): the drum and the bass
 *   3-4   the boots, knocked (4.5 s); a colour on every beat (6 to 7.5 s)
 *   5-6   the rockets light (8 s): everyone, and a voice
 *   7-8   the band steps back: a step on every beat, and what it leaves
 *   9-10  the pair on its stand: everyone again, higher, a pair a second
 *   11    the page: the piano alone, and a tap (21 s)
 *   12    a cut on every beat (22 to 23.5 s), the drum rolling
 *   13    the light goes back (24.5 s)
 *   14-15 the arrival (26 s, the end card), in A flat; two steps to end with
 */
(function () {
  'use strict';

  const SR = 48000;
  const BPM = 120;
  const STEP = 60 / BPM / 4;            // a sixteenth note: 0.125 s
  const LATE = 0.014;                   // how late the second of a pair of sixteenths is
  const BAR_FRAMES = Math.round(16 * STEP * SR);
  const COMP_LATENCY = 288;             // Chromium's DynamicsCompressorNode delays its output 6 ms
  const T = (bar, step = 0) => ((bar - 1) * 16 + step) * STEP + (step % 2 === 1 ? LATE : 0);

  // ------------------------------------------------------------------ helpers
  function seeded(seed) {               // mulberry32
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  function midi(name) {
    const m = /^([A-G])(#|b)?(-?\d)$/.exec(name);
    if (!m) throw new Error('Not a note: ' + name);
    return 12 * (Number(m[3]) + 1) + PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  }
  const hz = (name) => 440 * Math.pow(2, (midi(name) - 69) / 12);
  const dB = (d) => Math.pow(10, d / 20);

  // ------------------------------------------------------------------ harmony
  const CHORDS = {
    Fm9: ['Ab3', 'C4', 'Eb4', 'G4'],
    Dbmaj9: ['Ab3', 'C4', 'Eb4', 'F4'],
    Abmaj9: ['G3', 'Bb3', 'C4', 'Eb4'],
    Eb9sus: ['Ab3', 'Bb3', 'Db4', 'F4'],
    C7alt: ['Bb3', 'Db4', 'E4', 'Ab4'],
  };
  const ROOTS = { Fm9: 'F1', Dbmaj9: 'Db2', Abmaj9: 'Ab1', Eb9sus: 'Eb2', C7alt: 'C2' };
  const PROGRESSION = ['Fm9', 'Fm9', 'Dbmaj9', 'Eb9sus', 'Fm9', 'Dbmaj9', 'Fm9', 'Eb9sus', 'Dbmaj9', 'Eb9sus', 'Abmaj9', 'C7alt', 'Dbmaj9', 'Abmaj9', 'Abmaj9'];
  // What the plucked line plays, a note to a sixteenth, by its place in the chord (4 and more: the octave above).
  const LINE = [0, null, 2, 4, null, 3, null, 5, 2, null, 4, null, 6, null, 5, 3];
  const VOICE = [[3, 'C5', 2], [6, 'Eb5', 1], [7, 'C5', 2], [11, 'Bb4', 1], [12, 'Ab4', 3]];

  const SECTIONS = [
    { name: 'your shoes', from: 1, to: 1 },
    { name: 'these', from: 2, to: 2 },
    { name: 'pairs', from: 3, to: 4 },
    { name: 'rockets', from: 5, to: 6 },
    { name: 'steps', from: 7, to: 8 },
    { name: 'the stand', from: 9, to: 10 },
    { name: 'the page', from: 11, to: 11 },
    { name: 'cuts', from: 12, to: 12 },
    { name: 'your own', from: 13, to: 13 },
    { name: 'arrival', from: 14, to: 15 },
  ];
  const HITS = [
    { time: 2, what: 'the light over the shoes: the drum and the bass' },
    { time: 4.5, what: 'the boots: a heel, twice' },
    { time: 6, what: 'a colour on every beat, to 7.5 s' },
    { time: 8, what: 'the rockets light: everyone' },
    { time: 10, what: 'their other colour' },
    { time: 12, what: 'a step on every beat, to 15.5 s' },
    { time: 16, what: 'the stand: everyone, higher; a pair a second' },
    { time: 20, what: 'the page: the piano' },
    { time: 21, what: 'the tap' },
    { time: 22, what: 'a cut on every beat, to 23.5 s' },
    { time: 24.5, what: 'the light goes back' },
    { time: 26, what: 'the arrival (the end card)' },
    { time: 28, what: 'two steps, half a second apart' },
    { time: 29.92, what: 'silence' },
  ];

  function plan(version) {
    if (version !== 30) throw new Error('Lacelight\'s theme has one length: 30 s');
    const bars = 15;
    return {
      version, bars, seconds: bars * 16 * STEP,
      sections: SECTIONS.map((s) => ({ ...s, start: T(s.from), end: T(s.to + 1) })),
    };
  }

  // ------------------------------------------------------------------ the render
  let last = null;

  async function render(version) {
    const p = plan(version);
    const latency = COMP_LATENCY;
    const length = Math.round(p.seconds * SR) + latency;
    const ctx = new OfflineAudioContext({ numberOfChannels: 2, length, sampleRate: SR });
    const rand = seeded(20261225);

    const gain = (v = 1) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    const biquad = (type, f, Q = 0.707, g = 0) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = Q; b.gain.value = g; return b; };
    const panner = (pan) => { const n = ctx.createStereoPanner(); n.pan.value = pan; return n; };
    const chain = (...nodes) => { for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]); return nodes[nodes.length - 1]; };
    const osc = (type, f, t0, t1, cents = 0) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = cents; o.start(t0); o.stop(t1); return o; };
    /** A gain that comes up in `rise` seconds and dies away with the time constant `tau`, from `hold` seconds on. */
    const swell = (t, vel, rise, tau, hold = 0) => { const g = gain(0); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + rise); g.gain.setTargetAtTime(0, t + rise + hold, tau); return g; };

    const noise = ctx.createBuffer(2, 4 * SR, SR);
    for (let ch = 0; ch < 2; ch++) {
      const r = seeded(9900 + ch);
      const d = noise.getChannelData(ch);
      for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
    }
    const noiseAt = (t, seconds, ...nodes) => {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      chain(src, ...nodes);
      src.start(t, rand() * 3, seconds);
    };

    // ---- the bus: a wide dark room, an echo a dotted eighth long, gentle glue
    const bus = gain(1);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 8; comp.ratio.value = 2.4; comp.attack.value = 0.018; comp.release.value = 0.18;
    chain(bus, biquad('highpass', 28, 0.7), comp, ctx.destination);
    const ir = ctx.createBuffer(2, Math.round(3 * SR), SR);
    for (let ch = 0; ch < 2; ch++) {
      const r = seeded(6200 + ch * 17);
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / SR;
        lp += (1 - Math.exp(-2 * Math.PI * (1500 + 8000 * Math.exp(-t / 0.5)) / SR)) * ((r() * 2 - 1) - lp);
        d[i] = lp * Math.exp(-6.9 * t / 2.5) * Math.min(1, t / 0.012) * 0.3;
      }
    }
    const reverb = gain(1);
    const conv = ctx.createConvolver(); conv.normalize = true; conv.buffer = ir;
    chain(reverb, biquad('highpass', 300, 0.7), conv, gain(dB(-6)), bus);
    const echo = gain(1);
    const dl = ctx.createDelay(1); dl.delayTime.value = 3 * STEP;
    const dr = ctx.createDelay(1); dr.delayTime.value = 3 * STEP;
    const back = gain(0.42);
    const merge = ctx.createChannelMerger(2);
    chain(echo, biquad('highpass', 600, 0.7), biquad('lowpass', 4200, 0.6), dl);
    dl.connect(merge, 0, 0); dl.connect(dr); dr.connect(merge, 0, 1); dr.connect(back); back.connect(dl);
    chain(merge, gain(dB(-8)), bus);
    // What gives way to the drum goes through here.
    const duck = gain(1);
    duck.connect(bus);
    const out = (level, { room = 0, wet = 0, ducked = false } = {}) => {
      const g = gain(dB(level));
      g.connect(ducked ? duck : bus);
      if (room) g.connect(gain(room)).connect(reverb);
      if (wet) g.connect(gain(wet)).connect(echo);
      return g;
    };
    const KICK = out(-4);
    const SNAP = out(-8, { room: 0.3 });
    const HATS = out(-12, { room: 0.05 });
    const BASS = out(-7, { ducked: true });
    const KEYS = out(-9, { room: 0.28, wet: 0.12, ducked: true });
    const PADS = out(-13, { room: 0.4, ducked: true });
    const LEAD = out(-12, { room: 0.25, wet: 0.45, ducked: true });
    const VOX = out(-10, { room: 0.35, wet: 0.4, ducked: true });
    const SHOES = out(-5, { room: 0.16 });
    const LIGHT = out(-11, { room: 0.55, wet: 0.2 });
    const FX = out(-10, { room: 0.3 });

    // ---- the drums
    function kick(t, vel = 1, bow = true) {
      const o = osc('sine', 120, t, t + 0.6);
      o.frequency.setValueAtTime(165, t); o.frequency.exponentialRampToValueAtTime(49, t + 0.075);
      chain(o, swell(t, vel, 0.001, 0.1, 0.06), KICK);
      noiseAt(t, 0.012, biquad('bandpass', 2800, 0.8), swell(t, vel * 0.3, 0.0005, 0.003), KICK);
      if (bow) { duck.gain.setValueAtTime(1, Math.max(0, t - 0.004)); duck.gain.linearRampToValueAtTime(1 - 0.72 * vel, t + 0.012); duck.gain.setTargetAtTime(1, t + 0.05, 0.085); duck.gain.setValueAtTime(1, t + 0.44); }
    }
    /** Fingers snapped, three hands not quite together, with a clap under them. */
    function snap(t, vel = 0.7, clap = 0.5) {
      for (const [late, f, pan] of [[0, 1900, -0.25], [0.009, 2300, 0.3], [0.017, 1650, 0.05]]) noiseAt(t + late, 0.14, biquad('bandpass', f, 3.4), swell(t + late, vel * 1.3, 0.0008, 0.016), panner(pan), SNAP);
      if (clap) for (const late of [0, 0.011, 0.021]) noiseAt(t + late, 0.3, biquad('bandpass', 1250, 0.9), biquad('highpass', 700, 0.7), swell(t + late, vel * clap, 0.001, late > 0.02 ? 0.07 : 0.008), SNAP);
    }
    function hat(t, vel, open = false, pan = 0.25) { noiseAt(t, open ? 0.4 : 0.1, biquad('highpass', 8200, 0.8), swell(t, vel, 0.001, open ? 0.09 : 0.015), panner(pan), HATS); }
    function shaker(t, vel) { noiseAt(t, 0.12, biquad('bandpass', 6400, 1.1), swell(t, vel, 0.02, 0.022), panner(-0.35), HATS); }
    function crash(t, vel) { noiseAt(t, 3.6, biquad('highpass', 4200, 0.7), biquad('lowpass', 13000, 0.5), swell(t, vel, 0.002, 0.7), FX); }
    function boom(t, vel) {
      const o = osc('sine', 50, t, t + 2.6);
      o.frequency.setValueAtTime(88, t); o.frequency.exponentialRampToValueAtTime(31, t + 0.7);
      chain(o, swell(t, vel, 0.002, 0.42, 0.05), KICK);
    }

    // ---- shoes
    /** A sole set down on a pavement: the heel, then the rest of it, and grit. */
    function sole(t, vel = 0.8, pan = 0, hard = 0) {
      for (const [late, f, level] of [[0, 150, 1], [0.055, 205, 0.45]]) {
        const o = osc('sine', f, t + late, t + late + 0.3);
        o.frequency.setValueAtTime(f * 1.7, t + late); o.frequency.exponentialRampToValueAtTime(f * 0.7, t + late + 0.05);
        chain(o, swell(t + late, vel * level * 0.7, 0.001, 0.028), panner(pan), SHOES);
        noiseAt(t + late, 0.1, biquad('bandpass', 950 + 1500 * hard, 0.9), swell(t + late, vel * level * 0.9, 0.001, 0.014), panner(pan), SHOES);
      }
      noiseAt(t + 0.02, 0.2, biquad('highpass', 3600, 0.7), swell(t + 0.02, vel * 0.16, 0.02, 0.035), panner(pan), SHOES);
    }
    /** A leather heel knocked on stone. */
    function heel(t, vel = 0.8, pan = 0) {
      for (const [f, level, tau] of [[430, 0.8, 0.02], [1120, 0.55, 0.012], [2350, 0.3, 0.007]]) chain(osc('sine', f, t, t + 0.25), swell(t, vel * level, 0.0006, tau), panner(pan), SHOES);
      noiseAt(t, 0.05, biquad('bandpass', 1800, 0.7), swell(t, vel * 0.8, 0.0005, 0.006), panner(pan), SHOES);
    }
    /** A rubber sole turned on the spot. */
    function squeak(t, vel = 0.2, f = 1150, pan = 0) {
      const o = osc('sawtooth', f, t, t + 0.2);
      o.frequency.setValueAtTime(f, t); o.frequency.linearRampToValueAtTime(f * 1.42, t + 0.05); o.frequency.linearRampToValueAtTime(f * 1.2, t + 0.12);
      chain(o, biquad('bandpass', f * 2, 3), swell(t, vel, 0.012, 0.018, 0.05), panner(pan), SHOES);
    }

    // ---- the bass: round, a little rough at the top
    const bend = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh(((i - 512) / 512) * 2.2));
    const rough = ctx.createWaveShaper(); rough.curve = bend; rough.oversample = '2x';
    chain(rough, biquad('lowpass', 900, 0.8), BASS);
    function bass(t, m, sixteenths, vel = 0.6, from = m) {
      const f = 440 * 2 ** ((m - 69) / 12), len = sixteenths * STEP;
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.006); g.gain.setTargetAtTime(vel * 0.7, t + 0.01, 0.12); g.gain.setTargetAtTime(0, t + len - 0.02, 0.022);
      const lp = biquad('lowpass', 420, 3);
      lp.frequency.setValueAtTime(700, t); lp.frequency.setTargetAtTime(230, t, 0.09);
      for (const [type, level] of [['sine', 0.75], ['sawtooth', 0.4]]) {
        const o = osc(type, f, t, t + len + 0.2);
        if (from !== m) { o.frequency.setValueAtTime(f * 2 ** ((from - m) / 12), t); o.frequency.exponentialRampToValueAtTime(f, t + 0.07); }
        chain(o, gain(level), type === 'sine' ? g : lp);
      }
      chain(lp, g, rough);
    }

    // ---- the electric piano: a fork struck, and the bar beside it
    function fork(t, note, seconds, vel, pan = 0) {
      const f = hz(note);
      const g = swell(t, vel, 0.003, seconds * 0.45, seconds * 0.35);
      for (const [cents, side] of [[-4, -0.3], [4, 0.3]]) {
        const o = osc('sine', f, t, t + seconds * 2.6, cents);
        const m = osc('sine', f, t, t + seconds * 2.6);
        const deep = gain(0); deep.gain.setValueAtTime(f * 2.1 * vel * 2.2, t); deep.gain.setTargetAtTime(f * 0.35, t, 0.16);
        chain(m, deep, o.frequency);
        chain(o, gain(0.42), panner(Math.max(-1, Math.min(1, pan + side))), g);
      }
      const tine = osc('sine', f * 7.02, t, t + 0.4);
      chain(tine, swell(t, 0.14, 0.001, 0.05), g);
      g.connect(KEYS);
    }
    const keys = (t, chord, seconds, vel = 0.3, up = 0) => { CHORDS[chord].forEach((note, k) => fork(t + k * 0.006, `${note.slice(0, -1)}${Number(note.at(-1)) + up}`, seconds, vel * (0.8 + rand() * 0.25), (k - 1.5) * 0.3)); };

    // ---- strings behind it all: saws, slow and low
    function pad(t0, t1, chord, vel, bright = 900, up = 0) {
      const g = gain(0);
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vel, t0 + 0.25); g.gain.setValueAtTime(vel, t1 - 0.12); g.gain.linearRampToValueAtTime(0, t1 + 0.2);
      const lp = biquad('lowpass', bright, 0.8);
      lp.frequency.setValueAtTime(bright * 0.6, t0); lp.frequency.linearRampToValueAtTime(bright * 1.5, t1);
      CHORDS[chord].forEach((note, k) => { for (const cents of [-11, -3, 6, 12]) chain(osc('sawtooth', hz(note) * 2 ** up, t0, t1 + 0.3, cents + k), panner(cents / 14), gain(0.09), lp); });
      chain(lp, g, PADS);
    }

    // ---- the plucked line, and the voice
    function pluck(t, note, vel, pan = 0) {
      const f = hz(note);
      const lp = biquad('lowpass', 900, 4);
      lp.frequency.setValueAtTime(5200, t); lp.frequency.setTargetAtTime(700, t, 0.05);
      const g = swell(t, vel, 0.002, 0.09, 0.02);
      for (const [type, cents, level] of [['sawtooth', -6, 0.35], ['square', 5, 0.22], ['triangle', 0, 0.5]]) chain(osc(type, f, t, t + 0.8, cents), gain(level), lp);
      chain(lp, g, panner(pan), LEAD);
    }
    const line = (bar, chord, { from = 0, to = 16, vel = 0.3, up = 1 } = {}) => LINE.forEach((k, step) => {
      if (k === null || step < from || step >= to) return;
      const note = CHORDS[chord][k % 4];
      pluck(T(bar, step), `${note.slice(0, -1)}${Number(note.at(-1)) + up + Math.floor(k / 4)}`, vel * (step % 4 ? 0.75 : 1), (step % 3 - 1) * 0.5);
    });
    /** Somebody singing "ah", cut up. */
    function voice(t, note, sixteenths, vel) {
      const f = hz(note), len = sixteenths * STEP * 0.92;
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.018); g.gain.setTargetAtTime(vel * 0.8, t + 0.02, 0.1); g.gain.setTargetAtTime(0, t + len - 0.03, 0.025);
      const source = gain(1);
      for (const cents of [-8, 0, 7]) {
        const o = osc('sawtooth', f, t, t + len + 0.2, cents);
        o.frequency.setValueAtTime(f * 0.94, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.05);
        const shake = osc('sine', 5.4, t, t + len + 0.2), deep = gain(0);
        deep.gain.setValueAtTime(0, t + 0.12); deep.gain.linearRampToValueAtTime(f * 0.008, t + 0.3);
        chain(shake, deep, o.frequency);
        chain(o, gain(0.2), source);
      }
      noiseAt(t, len, biquad('highpass', 2500, 0.7), gain(0.03), source);
      for (const [formant, q, level] of [[820, 6, 1], [1230, 8, 0.65], [2850, 9, 0.35], [3700, 9, 0.18]]) chain(source, biquad('bandpass', formant, q), gain(level * 2), g);
      chain(source, biquad('lowpass', f * 1.4, 0.7), gain(0.3), g);
      g.connect(VOX);
    }
    const sing = (bar, vel = 0.36, up = 0) => VOICE.forEach(([step, note, len]) => voice(T(bar, step), `${note.slice(0, -1)}${Number(note.at(-1)) + up}`, len, vel));

    // ---- light: what a line of it sounds like going over a shoe, and what a step leaves
    function glint(t0, seconds, vel, way = 1) {
      const scale = ['F5', 'Ab5', 'Bb5', 'C6', 'Eb6', 'F6', 'G6', 'Ab6', 'C7', 'Eb7', 'F7', 'G7'];
      if (way < 0) scale.reverse();
      scale.forEach((note, k) => { const t = t0 + (k / scale.length) * seconds; for (const [ratio, level] of [[1, 0.6], [2.01, 0.2]]) chain(osc('sine', hz(note) * ratio, t, t + 1.6), swell(t, vel * level, 0.002, 0.16), panner((k / (scale.length - 1)) * 1.4 - 0.7), LIGHT); });
      const bp = biquad('bandpass', 1200, 1.4);
      bp.frequency.setValueAtTime(way > 0 ? 900 : 7000, t0); bp.frequency.exponentialRampToValueAtTime(way > 0 ? 8000 : 700, t0 + seconds);
      const g = gain(0);
      g.gain.setValueAtTime(0, t0 - 0.05); g.gain.linearRampToValueAtTime(vel * 1.4, t0 + seconds * 0.5); g.gain.linearRampToValueAtTime(0, t0 + seconds + 0.15);
      noiseAt(Math.max(0, t0 - 0.05), seconds + 0.25, bp, g, LIGHT);
    }
    function bell(t, note, vel, pan = 0) { for (const [ratio, level, tau] of [[1, 0.6, 0.32], [2, 0.25, 0.2], [3.01, 0.12, 0.09]]) chain(osc('sine', hz(note) * ratio, t, t + 2), swell(t, vel * level, 0.003, tau), panner(pan), LIGHT); }
    function rise(t0, t1, vel, top = 7000) {
      const bp = biquad('bandpass', 400, 1.2);
      bp.frequency.setValueAtTime(400, t0); bp.frequency.exponentialRampToValueAtTime(top, t1);
      const g = gain(0);
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vel, t1 - 0.02); g.gain.linearRampToValueAtTime(0, t1);
      for (let at = t0; at < t1; at += 3.5) noiseAt(at, Math.min(3.6, t1 - at), bp);
      chain(bp, g, FX);
    }
    /** Two small engines at each heel. */
    function burn(t0, t1, vel) {
      const lp = biquad('lowpass', 700, 0.9);
      lp.frequency.setValueAtTime(3600, t0); lp.frequency.setTargetAtTime(620, t0 + 0.02, 0.22);
      const g = gain(0);
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vel, t0 + 0.03); g.gain.setTargetAtTime(vel * 0.28, t0 + 0.06, 0.3); g.gain.setValueAtTime(vel * 0.28, t1 - 0.3); g.gain.linearRampToValueAtTime(0, t1);
      for (let at = t0; at < t1; at += 3.5) noiseAt(at, Math.min(3.6, t1 - at), lp);
      chain(lp, g, FX);
      const w = osc('triangle', 300, t0, t1); w.frequency.setValueAtTime(180, t0); w.frequency.exponentialRampToValueAtTime(860, t0 + 0.5); w.frequency.linearRampToValueAtTime(820, t1);
      chain(w, biquad('bandpass', 900, 1), gain(0.14), g);
    }

    // ------------------------------------------------------------------ the arrangement
    function drums(bar, { hats = 1, open = true, from = 0, to = 16, kicks = [0, 4, 8, 12] } = {}) {
      const on = (step) => step >= from && step < to;
      for (const step of kicks) if (on(step)) kick(T(bar, step), 0.95);
      for (const step of [4, 12]) if (on(step)) snap(T(bar, step), 0.62);
      for (let step = 0; step < 16; step += 1) {
        if (!on(step)) continue;
        if (open && step % 4 === 2) hat(T(bar, step), 0.34 * hats, true);
        else if (step % 2) hat(T(bar, step), (step % 4 === 3 ? 0.2 : 0.12) * hats);
        shaker(T(bar, step), (step % 4 === 2 ? 0.2 : 0.1) * hats);
      }
    }
    /** The bass: on the drum's heels, the last one a run into the next bar's root. */
    const WALK = [[0, 0, 1.6], [3, 0, 1], [6, 12, 0.9], [7, 0, 1.6], [10, 0, 1], [11, 7, 1], [14, 10, 0.9], [15, 12, 0.9]];
    const low = (bar, chord, { from = 0, to = 16, vel = 0.6 } = {}) => WALK.forEach(([step, up, len]) => { if (step >= from && step < to) bass(T(bar, step), midi(ROOTS[chord]) + up + (midi(ROOTS[chord]) < 33 && up === 0 ? 0 : 0), len, vel, step === 7 ? midi(ROOTS[chord]) + 2 : undefined); });
    /** The piano's own time: long, short, short. */
    const comping = (bar, chord, { vel = 0.27, up = 0, to = 16 } = {}) => { for (const [step, long] of [[0, 0.5], [3, 0.16], [6, 0.3], [10, 0.16], [13, 0.34]]) if (step < to) keys(T(bar, step), chord, long, vel * (step ? 0.85 : 1), up); };
    const chordOf = (bar) => PROGRESSION[bar - 1];

    // Bar 1: up to the line. Two steps, the piano far off, snaps.
    sole(T(1, 0) + 0.02, 1.5, -0.3); sole(T(1, 4), 1.6, 0.3);
    keys(T(1, 0) + 0.02, 'Fm9', 1.4, 0.34);
    for (const step of [4, 12]) snap(T(1, step), 0.8, 0.2);
    for (const step of [8, 10, 11]) shaker(T(1, step), 0.12);
    rise(T(1, 6), 2, 0.3, 6000);
    pad(T(1, 0), 2, 'Fm9', 0.75, 520);

    // Bar 2: the light, and everything under it.
    glint(1.86, 0.42, 0.24);
    boom(2, 0.7); crash(2, 0.22);
    drums(2, { hats: 0.7, open: false }); low(2, 'Fm9'); keys(2, 'Fm9', 0.9, 0.3); keys(T(2, 10), 'Fm9', 0.2, 0.24); keys(T(2, 13), 'Fm9', 0.3, 0.24);
    squeak(T(2, 14), 0.2, 1100, 0.2); squeak(T(2, 15), 0.16, 1350, -0.2);

    // Bars 3 and 4: the boots knock; each colour a note higher.
    drums(3); low(3, 'Dbmaj9'); comping(3, 'Dbmaj9');
    glint(4.42, 0.3, 0.2);
    heel(4.5, 0.9, -0.2); heel(T(3, 6), 0.75, 0.2); heel(T(3, 14), 0.6, -0.2); heel(T(3, 15), 0.7, 0.2);
    drums(4, { to: 14 }); low(4, 'Eb9sus', { to: 14 }); comping(4, 'Eb9sus', { to: 12 });
    [['Bb5', -0.5], ['Db6', 0.4], ['F6', -0.3], ['Ab6', 0.5]].forEach(([note, pan], k) => { bell(6 + k * 0.5, note, 0.34, pan); squeak(6 + k * 0.5, 0.12, 1000 + k * 170, pan); });
    rise(6.6, 8, 0.5); snap(T(4, 14), 0.5, 0.3); snap(T(4, 15), 0.6, 0.3);

    // Bars 5 and 6: they light.
    burn(7.94, 12, 0.85); boom(8, 1); crash(8, 0.4);
    for (const bar of [5, 6]) { drums(bar, { hats: 1.15 }); low(bar, chordOf(bar), { vel: 0.66 }); comping(bar, chordOf(bar), { vel: 0.3 }); pad(T(bar), T(bar + 1), chordOf(bar), 0.6, 1500, 0); line(bar, chordOf(bar), { vel: 0.26 }); sing(bar, 0.36); }
    glint(9.96, 0.25, 0.16); crash(10, 0.18);

    // Bars 7 and 8: a step on every beat. The drum is the soles.
    for (const bar of [7, 8]) {
      for (let beat = 0; beat < 4; beat += 1) {
        const t = T(bar, beat * 4), n = (bar - 7) * 4 + beat, pan = n % 2 ? 0.35 : -0.35;
        // The boots walk from 14 s.
        if (n === 4 || n === 5) heel(t, 1, pan);
        sole(t, 1, pan, n >= 6 ? 0 : 0.3);
        kick(t, 0.5);
        bell(t + 0.02, ['F5', 'Ab5', 'C6', 'Eb6', 'Bb5', 'Db6', 'F6', 'Ab6'][n], 0.36, pan);
      }
      for (const step of [4, 12]) snap(T(bar, step), 0.6, 0.12);
      for (const step of [2, 3, 6, 7, 10, 11, 14, 15]) shaker(T(bar, step), step % 4 === 2 ? 0.16 : 0.09);
      const chord = chordOf(bar);
      bass(T(bar, 0), midi(ROOTS[chord]), 2.6, 0.5); bass(T(bar, 7), midi(ROOTS[chord]), 1.4, 0.45, midi(ROOTS[chord]) + 2); bass(T(bar, 10), midi(ROOTS[chord]) + 7, 1.2, 0.4);
      keys(T(bar, 0), chord, 1.1, 0.2); keys(T(bar, 11), chord, 0.4, 0.17);
    }
    rise(14.2, 16, 0.5);
    for (let k = 0; k < 4; k += 1) snap(T(8, 12 + k), 0.35 + k * 0.1, 0.4);
    burn(15.05, 16, 0.24);

    // Bars 9 and 10: the stand. Everyone, the line an octave up, a pair a second.
    boom(16, 0.9); crash(16, 0.36);
    for (const bar of [9, 10]) { drums(bar, { hats: 1.15, to: bar === 10 ? 14 : 16 }); low(bar, chordOf(bar), { vel: 0.66 }); comping(bar, chordOf(bar), { vel: 0.28, up: 0 }); pad(T(bar), T(bar + 1), chordOf(bar), 0.65, 1700, 0); line(bar, chordOf(bar), { vel: 0.24, up: 2 }); sing(bar, 0.3); }
    ['Ab5', 'C6', 'Eb6', 'F6'].forEach((note, k) => { bell(16 + k, note, 0.34, k % 2 ? 0.4 : -0.4); if (k) glint(15.95 + k, 0.2, 0.1); });

    // Bar 11: the page. The piano alone, and a tap.
    keys(20, 'Abmaj9', 1.2, 0.32); keys(20.02, 'Abmaj9', 1, 0.16, 1);
    pad(20, 22, 'Abmaj9', 0.4, 700);
    for (const step of [4, 12]) snap(T(11, step), 0.5, 0.12);
    noiseAt(21, 0.03, biquad('bandpass', 2400, 1.2), swell(21, 0.8, 0.0006, 0.006), SHOES); bell(21, 'Eb6', 0.4); bell(21.07, 'Ab6', 0.34);
    rise(21, 22, 0.42);
    for (const step of [10, 11, 13, 14, 15]) kick(T(11, step), 0.24 + step * 0.012, false);

    // Bar 12: a cut on every beat.
    [['Fm9', 'F1'], ['Ab', 'Ab1'], ['Bb', 'Bb1'], ['C7alt', 'C2']].forEach(([, root], k) => {
      const t = 22 + k * 0.5, chord = ['Fm9', 'Abmaj9', 'Eb9sus', 'C7alt'][k];
      kick(t, 1); snap(t, 0.5, 0.7); crash(t, 0.14); keys(t, chord, 0.3, 0.34); keys(t, chord, 0.2, 0.18, 1); bass(t, midi(root), 2.6, 0.66);
      bell(t, ['C6', 'Eb6', 'F6', 'Ab6'][k], 0.3, k % 2 ? 0.4 : -0.4);
      hat(t + 0.25, 0.32, true);
    });
    for (let k = 0; k < 16; k += 1) noiseAt(T(12, k), 0.14, biquad('bandpass', 1500 + k * 60, 0.8), swell(T(12, k), 0.08 + 0.02 * k, 0.001, 0.02), SNAP);

    // Bar 13: the light goes back, and there they are.
    keys(24, 'Dbmaj9', 1.5, 0.28); pad(24, 26, 'Dbmaj9', 0.5, 800); bass(24, midi('Db2'), 7, 0.5); kick(24, 0.8);
    snap(T(13, 4), 0.5, 0.12); glint(24.5, 0.42, 0.22, -1);
    snap(T(13, 12), 0.5, 0.12); squeak(T(13, 9), 0.14, 1200, 0.2); squeak(T(13, 10), 0.12, 1500, -0.2);
    rise(24.8, 26, 0.45);
    for (let k = 0; k < 4; k += 1) sole(T(13, 12 + k), 0.35 + k * 0.12, k % 2 ? 0.3 : -0.3);

    // Bars 14 and 15: the arrival.
    boom(26, 1); crash(26, 0.34); kick(26, 1);
    keys(26, 'Abmaj9', 2, 0.36); keys(26.02, 'Abmaj9', 1.6, 0.2, 1); bass(26, midi('Ab1'), 11, 0.62);
    pad(26, 28.6, 'Abmaj9', 0.6, 1300); glint(26, 0.6, 0.18);
    line(14, 'Abmaj9', { vel: 0.2, up: 2, from: 2 });
    voice(T(14, 3), 'C5', 2, 0.3); voice(T(14, 6), 'Eb5', 5, 0.3);
    for (const step of [4, 12]) snap(T(14, step), 0.5, 0.2);
    sole(28, 1, -0.3); sole(28.5, 1, 0.3); bell(28.02, 'Eb6', 0.34, -0.3); bell(28.52, 'Ab6', 0.4, 0.3); keys(28.5, 'Abmaj9', 0.5, 0.22);

    // ---- render
    const t0 = performance.now();
    const buf = await ctx.startRendering();
    last = { buf, plan: p };
    return { version, frames: buf.length, channels: 2, latency, renderMs: Math.round(performance.now() - t0), seconds: p.seconds, summary: summary(buf, latency, p) };
  }

  // ------------------------------------------------------------------ analysis in the page
  function kWeighted(x) {
    const y = new Float32Array(x.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) {
      const v = 1.53512485958697 * x[i] - 2.69169618940638 * x1 + 1.19839281085285 * x2 + 1.69065929318241 * y1 - 0.73248077421585 * y2;
      x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
    }
    x1 = x2 = y1 = y2 = 0;
    for (let i = 0; i < y.length; i++) {
      const xi = y[i];
      const v = xi - 2 * x1 + x2 + 1.99004745483398 * y1 - 0.99007225036621 * y2;
      x2 = x1; x1 = xi; y2 = y1; y1 = v; y[i] = v;
    }
    return y;
  }
  function summary(buf, latency, p) {
    const L = buf.getChannelData(0), R = buf.getChannelData(1);
    let pk = 0;
    for (let i = 0; i < L.length; i++) pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i]));
    const kL = kWeighted(L), kR = kWeighted(R);
    const bars = [];
    for (let b = 0; b < p.bars; b++) {
      const a = latency + b * BAR_FRAMES, e = a + BAR_FRAMES;
      let ms = 0;
      for (let i = a; i < e; i++) ms += kL[i] * kL[i] + kR[i] * kR[i];
      bars.push(+(-0.691 + 10 * Math.log10(ms / BAR_FRAMES + 1e-20)).toFixed(1));
    }
    return { peakDb: +(20 * Math.log10(pk)).toFixed(2), barLoudness: bars };
  }

  // ------------------------------------------------------------------ handing the samples over
  function readChunk(start, count) {
    const L = last.buf.getChannelData(0), R = last.buf.getChannelData(1);
    const f = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) { f[2 * i] = L[start + i]; f[2 * i + 1] = R[start + i]; }
    return new Promise((resolve) => {
      const r = new FileReader();
      r.onload = () => { const s = String(r.result); resolve(s.slice(s.indexOf(',') + 1)); };
      r.readAsDataURL(new Blob([f.buffer]));
    });
  }

  function meta(version) {
    const p = plan(version);
    return {
      version, seconds: p.seconds, bars: p.bars, bpm: BPM, barSeconds: 16 * STEP, arrival: T(14),
      sections: p.sections.map(({ name, from, to, start, end }) => ({ name, bars: [from, to], start, end })),
      chords: PROGRESSION.map((chord, i) => ({ bar: i + 1, time: T(i + 1), chord })),
      hits: HITS,
    };
  }

  window.QUAR = { render, readChunk, meta, SR, STEP };
})();
