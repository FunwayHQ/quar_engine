/* The Red Mill's theme: the composition and its synthesis, for Moara Roșie's 30 s video.
 *
 * Runs in a page, as synth.js and the other themes do, and answers to the
 * same calls: window.QUAR.render(30) renders it in an OfflineAudioContext
 * (48 kHz, stereo) and keeps the result for window.QUAR.readChunk();
 * window.QUAR.meta(30) says where its bars, sections and hits fall.
 * Everything is made here from oscillators and noise computed in code; all
 * randomness comes from seeded generators.
 *
 * A hora of its own, 120 beats a minute, bars of 2 s, on D with a raised
 * fourth and sixth, as dances from Moldova often have it: a cimbalom, a pan
 * flute with its breath, a fiddle beside it once the band is in, a bass, a
 * big drum with a cymbal on its rim. The mill keeps the time: its steam
 * engine's four beats to a turn, its belts' slap, its whistle. By the bar:
 *
 *   1-2   the ruin on the table: the flute alone over a trembling cimbalom;
 *         stone set down at 1 s
 *   3-4   back to 1902: the cimbalom climbs with the slider, the wind turns
 *         into the engine's breath
 *   5     the whistle calls; the engine begins to turn, slowly, faster
 *   6-9   the front opens on the downbeat at 10 s: a crash, a boom, the
 *         band and the tune; a card's chime at 16.5 s
 *   10-11 evening: the flute low, crickets, a bell for each lamp
 *   12    the mill at its own size, set down at 22.75 s; the build
 *   13    the arrival, in D major (the end card); the engine runs down
 */
(function () {
  'use strict';

  const SR = 48000;
  const BPM = 120;
  const STEP = 60 / BPM / 4;            // a sixteenth: an eighth of a second
  const BAR_FRAMES = Math.round(16 * STEP * SR);
  const COMP_LATENCY = 288;             // Chromium's DynamicsCompressorNode delays its output 6 ms
  const T = (bar, step = 0) => ((bar - 1) * 16 + step) * STEP;   // bars count from 1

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
  function noteName(m) {
    const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
    return names[m % 12] + (Math.floor(m / 12) - 1);
  }
  const raise = (note, semitones) => noteName(midi(note) + semitones);

  // ------------------------------------------------------------------ harmony
  const CHORDS = {
    Dm: { name: 'Dm', bass: ['D2', 'A2'], notes: ['A3', 'D4', 'F4', 'A4'] },
    E: { name: 'E', bass: ['E2', 'B1'], notes: ['G#3', 'B3', 'E4', 'G#4'] },
    Am: { name: 'Am', bass: ['A1', 'E2'], notes: ['A3', 'C4', 'E4', 'A4'] },
    C: { name: 'C', bass: ['C2', 'G2'], notes: ['G3', 'C4', 'E4', 'G4'] },
    Bb: { name: 'Bb', bass: ['Bb1', 'F2'], notes: ['Bb3', 'D4', 'F4', 'Bb4'] },
    A7: { name: 'A7', bass: ['A1', 'E2'], notes: ['G3', 'C#4', 'E4', 'A4'] },
    D: { name: 'D', bass: ['D2', 'A2'], notes: ['A3', 'D4', 'F#4', 'A4'] },
    G: { name: 'G', bass: ['G1', 'D2'], notes: ['B3', 'D4', 'G4', 'B4'] },
  };
  // [bar, step, chord]: each lasts until the next.
  const HARMONY = [
    [1, 0, 'Dm'], [3, 0, 'Dm'], [3, 8, 'E'], [4, 0, 'Am'], [4, 8, 'E'], [5, 0, 'A7'],
    [6, 0, 'Dm'], [7, 0, 'E'], [8, 0, 'Dm'], [8, 8, 'C'], [9, 0, 'Am'], [9, 8, 'Dm'],
    [10, 0, 'Dm'], [10, 8, 'Bb'], [11, 0, 'Am'], [11, 8, 'Dm'], [12, 0, 'E'], [12, 8, 'A7'],
    [13, 0, 'D'], [13, 8, 'G'], [14, 0, 'A7'], [14, 8, 'D'],
  ];
  const chordAt = (bar, step = 0) => { let found = 'Dm'; for (const [b, s, c] of HARMONY) if (b < bar || (b === bar && s <= step)) found = c; return CHORDS[found]; };
  // The tune: for each bar, [step, note, steps].
  const TUNE = {
    1: [[2, 'A4', 5], [7, 'G#4', 1], [8, 'A4', 8]], 2: [[0, 'B4', 3], [3, 'A4', 1], [4, 'G#4', 3], [7, 'F4', 1], [8, 'E4', 2], [10, 'F4', 1], [11, 'E4', 1], [12, 'D4', 4]],
    6: [[0, 'A5', 3], [3, 'G#5', 1], [4, 'A5', 2], [6, 'F5', 2], [8, 'D5', 3], [11, 'E5', 1], [12, 'F5', 2], [14, 'G#5', 2]],
    7: [[0, 'B5', 3], [3, 'A5', 1], [4, 'G#5', 2], [6, 'E5', 2], [8, 'G#5', 2], [10, 'F5', 1], [11, 'E5', 1], [12, 'E5', 4]],
    8: [[0, 'F5', 2], [2, 'G#5', 2], [4, 'A5', 2], [6, 'B5', 2], [8, 'C6', 3], [11, 'B5', 1], [12, 'C6', 2], [14, 'E6', 2]],
    9: [[0, 'A5', 2], [2, 'C6', 1], [3, 'B5', 1], [4, 'A5', 1], [5, 'G#5', 1], [6, 'F5', 1], [7, 'E5', 1], [8, 'F5', 1], [9, 'E5', 1], [10, 'D5', 6]],
    10: [[0, 'A4', 6], [6, 'G#4', 1], [7, 'A4', 1], [8, 'D5', 8]], 11: [[0, 'C5', 4], [4, 'B4', 2], [6, 'A4', 2], [8, 'F4', 2], [10, 'E4', 2], [12, 'D4', 4]],
    13: [[0, 'A5', 3], [3, 'B5', 1], [4, 'A5', 2], [6, 'F#5', 2], [8, 'G5', 2], [10, 'B5', 2], [12, 'D6', 4]],
    14: [[0, 'C#6', 2], [2, 'E6', 1], [3, 'D6', 1], [4, 'C#6', 1], [5, 'B5', 1], [6, 'A5', 1], [7, 'G5', 1], [8, 'F#5', 1], [9, 'E5', 1], [10, 'D5', 8]],
  };

  // When things happen in the shots (see edit.mjs's moara cut and shots-room.mjs).
  const PLACED = 1;                     // the mill put down on the table
  const SLIDE = [4.4, 7.3];             // from today to 1902
  const WHISTLE = 8.4;
  const OPENS = 10;                     // the front opens
  const CARD = 16.5;                    // the tower tapped
  const EVENING = 18;
  const STANDS = 22.75;                 // the mill in its lines, at its real size
  const ARRIVAL = 24;

  const SECTIONS = [
    { name: 'the ruin: a flute', from: 1, to: 2 },
    { name: 'back to 1902', from: 3, to: 4 },
    { name: 'the whistle, the engine turning over', from: 5, to: 5 },
    { name: 'the front opens: the band', from: 6, to: 9 },
    { name: 'evening', from: 10, to: 11 },
    { name: 'at its own size', from: 12, to: 12 },
    { name: 'arrival', from: 13, to: 15 },
  ];
  const HITS = [
    { time: PLACED, what: 'the mill set down on the table: stone' },
    { time: SLIDE[0], what: 'the slide back to 1902: the cimbalom climbing' },
    { time: WHISTLE, what: "the mill's whistle" },
    { time: OPENS, what: 'the front opens: a crash, a boom, the engine, the band and the tune' },
    { time: CARD, what: "a card's chime" },
    { time: EVENING, what: 'evening: the flute low, crickets, bells for the lamps' },
    { time: STANDS, what: 'the mill stands at its real size' },
    { time: ARRIVAL, what: 'the arrival on the downbeat (the end card), in D major' },
    { time: 29.92, what: 'silence' },
  ];

  function plan(version) {
    if (version !== 30) throw new Error('The mill\'s theme has one length: 30 s');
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
    const rand = seeded(19021222);

    const gain = (v = 1) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    const biquad = (type, f, Q = 0.707, g = 0) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = Q; b.gain.value = g; return b; };
    const panner = (pan) => { const n = ctx.createStereoPanner(); n.pan.value = pan; return n; };
    const chain = (...nodes) => { for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]); return nodes[nodes.length - 1]; };

    // ---- noise, for the kit and the whooshes
    const noise = ctx.createBuffer(2, 4 * SR, SR);
    for (let ch = 0; ch < 2; ch++) {
      const r = seeded(7100 + ch);
      const d = noise.getChannelData(ch);
      for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
    }
    const noiseAt = (t, seconds, ...nodes) => {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      src.loop = seconds > 3.5;
      chain(src, ...nodes);
      src.start(t, rand() * 0.4, src.loop ? undefined : seconds);
      if (src.loop) src.stop(t + seconds);
      return src;
    };

    // ---- the bus: a warm room, a little slap, no rumble, gentle glue
    const bus = gain(1);
    const hp = biquad('highpass', 32, 0.7);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 8; comp.ratio.value = 2.5; comp.attack.value = 0.012; comp.release.value = 0.2;
    chain(bus, hp, comp, ctx.destination);

    // A stone hall with timber floors: decaying stereo noise, about 1.7 s, its top going first.
    const ir = ctx.createBuffer(2, Math.round(2.0 * SR), SR);
    for (let ch = 0; ch < 2; ch++) {
      const r = seeded(5600 + ch * 31);
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / SR;
        const a = 1 - Math.exp(-2 * Math.PI * (2600 + 6000 * Math.exp(-t / 0.25)) / SR);
        lp += a * ((r() * 2 - 1) - lp);
        d[i] = lp * Math.exp(-6.9 * t / 1.7) * Math.min(1, t / 0.004) * 0.32;
      }
    }
    const reverb = gain(1);
    const conv = ctx.createConvolver(); conv.normalize = true; conv.buffer = ir;
    chain(reverb, biquad('highpass', 220, 0.7), conv, gain(dB(-5)), bus);
    const echo = gain(1);
    const dl = ctx.createDelay(1); dl.delayTime.value = 2 * STEP;
    const dr = ctx.createDelay(1); dr.delayTime.value = 2 * STEP;
    const back = gain(0.32);
    const merge = ctx.createChannelMerger(2);
    chain(echo, biquad('highpass', 700, 0.7), biquad('lowpass', 5500, 0.6), dl);
    dl.connect(merge, 0, 0); dl.connect(dr); dr.connect(merge, 0, 1); dr.connect(back); back.connect(dl);
    chain(merge, gain(dB(-10)), bus);
    const out = (level, pan = 0, toRoom = 0, toEcho = 0) => {
      const g = gain(dB(level));
      chain(g, panner(pan), bus);
      if (toRoom) g.connect(gain(toRoom)).connect(reverb);
      if (toEcho) g.connect(gain(toEcho)).connect(echo);
      return g;
    };

    const FLUTE = out(-11, -0.1, 0.42, 0.16);
    const FIDDLE = out(-17.5, 0.3, 0.3);
    const CIMBALOM = out(-13, 0.22, 0.34);
    const PAD = out(-22, 0, 0.4);
    const BASS = out(-6);
    const BELLS = out(-13, 0, 0.5, 0.15);
    const KIT = out(-10.5, 0, 0.1);
    const FX = out(-12, 0, 0.3);
    const ENGINE = out(-12.5, -0.25, 0.14);
    const BRIGHT = out(-19, 0, 0.4);

    // ---- one voice: an oscillator with a quick start and a dying away
    function pluck(t, f, vel, decay, bus, pan = 0, type = 'sine', attack = 0.003) {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = f;
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + attack); g.gain.setTargetAtTime(0, t + attack, decay / 4);
      chain(o, g, panner(pan), bus);
      o.start(t); o.stop(t + decay + 0.1);
      return o;
    }
    // ---- a pad: soft voices a few cents apart, opening slowly
    function pad(t, notes, seconds, vel) {
      notes.forEach((note, i) => {
        for (const cents of [-7, 7]) {
          const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = hz(note); o.detune.value = cents;
          const g = gain(0);
          g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + Math.min(0.6, seconds * 0.4));
          g.gain.setValueAtTime(vel, t + seconds - 0.1); g.gain.linearRampToValueAtTime(0, t + seconds + 0.5);
          chain(o, biquad('lowpass', 1800, 0.6), g, panner((i - 1.5) * 0.35), PAD);
          o.start(t); o.stop(t + seconds + 0.6);
        }
      });
    }

    // ---- the bass: round, plucked
    function bass(t, note, sixteenths, vel) {
      const f = hz(note), len = sixteenths * STEP;
      const s = ctx.createOscillator(); s.frequency.value = f;
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
      const lp = biquad('lowpass', 900, 0.9);
      lp.frequency.setValueAtTime(1800, t); lp.frequency.setTargetAtTime(500, t, 0.08);
      const g = gain(0);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vel, t + 0.008);
      g.gain.setTargetAtTime(vel * 0.45, t + 0.008, 0.12);
      g.gain.setTargetAtTime(0, t + len - 0.03, 0.05);
      const og = gain(0.5);
      s.connect(g); o.connect(lp); lp.connect(og); og.connect(g); g.connect(BASS);
      s.start(t); o.start(t); s.stop(t + len + 0.4); o.stop(t + len + 0.4);
    }

    // ---- a bell: partials at 1, 2.76 and 5.4, each dying at its own rate
    function bell(t, note, vel, seconds = 1.6, pan = 0) {
      const f = typeof note === 'number' ? note : hz(note);
      const p = panner(pan); p.connect(BELLS);
      for (const [ratio, share, die] of [[1, 1, 1], [2.76, 0.4, 0.5], [5.4, 0.18, 0.3]]) {
        const o = ctx.createOscillator(); o.frequency.value = f * ratio;
        const g = gain(0);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(vel * share, t + 0.003);
        g.gain.setTargetAtTime(0, t + 0.003, seconds * die / 4.5);
        chain(o, g, p);
        o.start(t); o.stop(t + seconds * die + 0.1);
      }
    }

    function tone(t, from, to, length, level, type = 'sine', bus = FX) {
      const o = ctx.createOscillator(); o.type = type;
      o.frequency.setValueAtTime(from, t);
      if (to !== from) o.frequency.exponentialRampToValueAtTime(to, t + length);
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + 0.004); g.gain.setTargetAtTime(0, t + 0.004, length / 3);
      chain(o, g, bus); o.start(t); o.stop(t + length + 0.3);
    }
    function hiss(t, low, high, length, level, { q = 1, rise = 0.005 } = {}) {
      const band = biquad('bandpass', low, q);
      band.frequency.setValueAtTime(low, t);
      if (high !== low) band.frequency.exponentialRampToValueAtTime(high, t + length);
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + rise); g.gain.setTargetAtTime(0, t + Math.max(rise, length * 0.5), length / 3);
      noiseAt(t, length + 0.3, band, g, FX);
    }

    // ---- the kit: a soft kick, a rim, a shaker, claps
    function kick(t, vel) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.09);
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.004); g.gain.setTargetAtTime(0, t + 0.02, 0.09);
      chain(o, g, KIT); o.start(t); o.stop(t + 0.6);
    }
    function rim(t, vel, pan = 0.15) {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = 1750;
      const g = gain(0); g.gain.setValueAtTime(vel * 0.6, t); g.gain.setTargetAtTime(0, t, 0.012);
      chain(o, g, panner(pan), KIT); o.start(t); o.stop(t + 0.1);
      const ng = gain(0); ng.gain.setValueAtTime(vel * 0.5, t); ng.gain.setTargetAtTime(0, t, 0.02);
      noiseAt(t, 0.08, biquad('bandpass', 3000, 1.5), ng, panner(pan), KIT);
    }
    function shaker(t, vel, pan = 0.35) {
      const g = gain(0); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.012); g.gain.setTargetAtTime(0, t + 0.012, 0.025);
      noiseAt(t, 0.12, biquad('highpass', 5500, 0.7), biquad('lowpass', 11000, 0.6), g, panner(pan), KIT);
    }
    function clap(t, vel) {
      for (const [at, share] of [[0, 0.7], [0.011, 0.8], [0.022, 1]]) {
        const g = gain(0); g.gain.setValueAtTime(vel * share, t + at); g.gain.setTargetAtTime(0, t + at, at === 0.022 ? 0.07 : 0.008);
        noiseAt(t + at, 0.3, biquad('bandpass', 1300, 1.1), g, panner(-0.1), KIT);
      }
    }
    function brush(t, vel, pan = 0.12) {
      const g = gain(0); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.008); g.gain.setTargetAtTime(0, t + 0.012, 0.045);
      noiseAt(t, 0.3, biquad('bandpass', 2600, 0.6), g, panner(pan), KIT);
    }
    function snare(t, vel) {
      const g = gain(0); g.gain.setValueAtTime(vel, t); g.gain.setTargetAtTime(0, t, 0.035);
      noiseAt(t, 0.2, biquad('bandpass', 2100, 0.7), g, KIT);
      tone(t, 190, 150, 0.05, vel * 0.4, 'triangle', KIT);
    }
    function crash(t, vel) {
      const g = gain(0); g.gain.setValueAtTime(vel, t); g.gain.setTargetAtTime(0, t + 0.01, 0.9);
      noiseAt(t, 4, biquad('highpass', 4800, 0.7), biquad('lowpass', 12500, 0.5), g, BRIGHT);
    }
    function boom(t, vel) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(80, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.7);
      const g = gain(0); g.gain.setValueAtTime(vel, t); g.gain.setTargetAtTime(0, t + 0.02, 0.35);
      chain(o, g, BASS); o.start(t); o.stop(t + 2.5);
    }
    function riser(t0, t1, vel) {
      const bp = biquad('bandpass', 400, 2);
      bp.frequency.setValueAtTime(400, t0); bp.frequency.exponentialRampToValueAtTime(7000, t1);
      const g = gain(0);
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vel, t1 - 0.01); g.gain.linearRampToValueAtTime(0, t1);
      noiseAt(t0, t1 - t0 + 0.05, bp, g, BRIGHT);
    }

    // ---- a pan flute: a stopped pipe (odd partials, soft), the breath before it and in it, a slide into the note
    const pipe = ctx.createPeriodicWave(new Float32Array(8), Float32Array.from([0, 1, 0.05, 0.24, 0.02, 0.07, 0.01, 0.025]));
    function flute(t, note, seconds, vel, { from = -90, vibrato = 1 } = {}) {
      const f = hz(note);
      const o = ctx.createOscillator(); o.setPeriodicWave(pipe); o.frequency.value = f;
      o.detune.setValueAtTime(from, t); o.detune.setTargetAtTime(0, t, 0.022);
      const wobble = ctx.createOscillator(); wobble.frequency.value = 5.4;
      const deep = gain(0); deep.gain.setValueAtTime(0, t + 0.12); deep.gain.linearRampToValueAtTime(13 * vibrato, t + 0.4);
      chain(wobble, deep, o.detune);
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.045); g.gain.linearRampToValueAtTime(vel * 0.86, t + Math.min(0.25, seconds * 0.7));
      g.gain.setValueAtTime(vel * 0.86, t + Math.max(0.05, seconds - 0.05)); g.gain.linearRampToValueAtTime(0, t + seconds + 0.05);
      chain(o, biquad('lowpass', 4200, 0.5), g, FLUTE);
      o.start(t); o.stop(t + seconds + 0.1); wobble.start(t); wobble.stop(t + seconds + 0.1);
      // The breath: a puff at the start and a little all along, about the note.
      const air = gain(0);
      air.gain.setValueAtTime(0, t - 0.012 < 0 ? 0 : t - 0.012); air.gain.linearRampToValueAtTime(vel * 0.75, t + 0.012); air.gain.setTargetAtTime(vel * 0.13, t + 0.02, 0.03);
      air.gain.setValueAtTime(vel * 0.13, t + Math.max(0.12, seconds - 0.02)); air.gain.linearRampToValueAtTime(0, t + Math.max(0.16, seconds + 0.04));
      noiseAt(Math.max(0, t - 0.012), seconds + 0.08, biquad('bandpass', Math.min(5200, f * 2.1), 1.6), air, FLUTE);
    }
    // ---- a fiddle: a bowed string through its body, a slow start to the bow, some vibrato
    function fiddle(t, note, seconds, vel) {
      const f = hz(note);
      const body = [biquad('peaking', 460, 1.4, 7), biquad('peaking', 1150, 1.6, 5), biquad('peaking', 2700, 1.2, 6), biquad('lowpass', 5200, 0.6)];
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.035); g.gain.setValueAtTime(vel * 0.9, t + Math.max(0.05, seconds - 0.04)); g.gain.linearRampToValueAtTime(0, t + seconds + 0.02);
      const wobble = ctx.createOscillator(); wobble.frequency.value = 6.1; const deep = gain(0); deep.gain.setValueAtTime(0, t + 0.08); deep.gain.linearRampToValueAtTime(16, t + 0.3); wobble.connect(deep);
      for (const cents of [-5, 6]) {
        const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.setValueAtTime(cents - 60, t); o.detune.setTargetAtTime(cents, t, 0.018); deep.connect(o.detune);
        o.connect(body[0]); o.start(t); o.stop(t + seconds + 0.06);
      }
      chain(...body, g, FIDDLE); wobble.start(t); wobble.stop(t + seconds + 0.06);
    }
    // ---- a cimbalom: three strings to a note struck by a padded hammer, bright at first, ringing on
    function struck(t, note, vel, ring = 1.1, pan = 0) {
      const f = hz(note);
      for (const [d, share] of [[0.9988, 0.4], [1, 0.5], [1.0013, 0.4]]) pluck(t + rand() * 0.002, f * d, vel * share, ring, CIMBALOM, pan, 'triangle', 0.0015);
      pluck(t, f * 2.003, vel * 0.34, ring * 0.55, CIMBALOM, pan, 'sine', 0.001);
      pluck(t, f * 3.01, vel * 0.26, ring * 0.32, CIMBALOM, pan, 'triangle', 0.001);
      pluck(t, f * 5.04, vel * 0.13, ring * 0.16, CIMBALOM, pan, 'sine', 0.001);
      const knock = gain(0); knock.gain.setValueAtTime(vel * 0.22, t); knock.gain.setTargetAtTime(0, t, 0.006); noiseAt(t, 0.05, biquad('bandpass', 2300, 0.9), knock, CIMBALOM);
    }
    /** Two hammers going between two notes, as fast as hands go. */
    function tremble(t, seconds, notes, vel, { swell = 0.5 } = {}) {
      const each = 0.072;
      const count = Math.round(seconds / each);
      for (let k = 0; k < count; k += 1) { const s = k / count; struck(t + k * each + (rand() - 0.5) * 0.008, notes[k % notes.length], vel * (0.45 + 0.55 * Math.sin(Math.PI * s ** swell)) * (k % 2 ? 0.82 : 1), 0.5, (k % 2) * 0.24 - 0.12); }
    }
    // ---- the mill: one beat of its engine (the steam let out, the rod's knock), a belt's joint, its whistle, stone set down
    function chuff(t, vel, accent = false) {
      const g = gain(0); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.012); g.gain.setTargetAtTime(0, t + 0.03, accent ? 0.05 : 0.034);
      const low = biquad('bandpass', accent ? 520 : 680, 0.8); low.frequency.setTargetAtTime(accent ? 260 : 380, t + 0.01, 0.05);
      noiseAt(t, 0.36, low, g, ENGINE);
      const top = gain(0); top.gain.setValueAtTime(0, t); top.gain.linearRampToValueAtTime(vel * 0.2, t + 0.01); top.gain.setTargetAtTime(0, t + 0.02, 0.03); noiseAt(t, 0.25, biquad('highpass', 3200, 0.6), top, ENGINE);
      if (accent) tone(t, 96, 58, 0.12, vel * 0.7, 'sine', ENGINE);
    }
    function slap(t, vel) { const g = gain(0); g.gain.setValueAtTime(vel, t); g.gain.setTargetAtTime(0, t, 0.008); noiseAt(t, 0.06, biquad('bandpass', 1500, 1.4), g, panner(0.5), ENGINE); }
    function whistle(t, seconds, vel) {
      for (const [f, share] of [[587.3, 1], [740, 0.7], [880, 0.55]]) for (const d of [0.997, 1.004]) {
        const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(f * d * 0.94, t); o.frequency.setTargetAtTime(f * d, t, 0.05); o.frequency.setTargetAtTime(f * d * 0.93, t + seconds - 0.1, 0.06);
        const g = gain(0); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel * share, t + 0.07); g.gain.setValueAtTime(vel * share, t + seconds - 0.12); g.gain.linearRampToValueAtTime(0, t + seconds + 0.06);
        chain(o, g, FX); o.start(t); o.stop(t + seconds + 0.1);
      }
      const g = gain(0); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel * 1.1, t + 0.05); g.gain.setValueAtTime(vel * 0.9, t + seconds - 0.1); g.gain.linearRampToValueAtTime(0, t + seconds + 0.18);
      noiseAt(t, seconds + 0.25, biquad('bandpass', 2400, 0.8), g, FX);
    }
    function stone(t, vel) { tone(t, 120, 62, 0.22, vel, 'sine', FX); hiss(t, 900, 240, 0.12, vel * 0.7, { q: 0.6 }); hiss(t + 0.05, 2600, 1400, 0.4, vel * 0.09, { q: 0.7 }); }
    function cricket(t, vel, pan) { const q = panner(pan); q.connect(BRIGHT); for (let k = 0; k < 4; k += 1) tone(t + k * 0.034, 4300, 4240, 0.026, vel, 'sine', q); }
    /** The big drum with a cymbal on its rim: `boom` on the beat, the cymbal between. */
    function rim2(t, vel) { const g = gain(0); g.gain.setValueAtTime(vel, t); g.gain.setTargetAtTime(0, t + 0.004, 0.05); noiseAt(t, 0.35, biquad('highpass', 5200, 0.7), biquad('lowpass', 10500, 0.5), g, panner(0.2), KIT); }

    // ------------------------------------------------------------------ the arrangement
    const at = (bar, step = 0) => T(bar, step);
    function tune(bar, vel, { up = 0, bow = 0, grace = true } = {}) {
      for (const [step, note, long] of TUNE[bar] ?? []) {
        const t = at(bar, step); const high = up ? raise(note, up) : note;
        if (grace && long >= 3 && vel > 0.3) flute(Math.max(0, t - 0.055), raise(high, 1), 0.04, vel * 0.5, { from: 0, vibrato: 0 });
        flute(t, high, long * STEP * 0.93, vel, { vibrato: long >= 3 ? 1 : 0.2 });
        if (bow) fiddle(t, raise(high, -12), long * STEP * 0.95, bow);
      }
    }
    /** The band under the tune: the bass on the beats, the cimbalom between them, the drum and its cymbal. */
    function band(bar, { low = 0.72, strings = 0.3, drum = 1 } = {}) {
      for (let beat = 0; beat < 4; beat += 1) {
        const step = beat * 4; const { bass: [one, other], notes } = chordAt(bar, step);
        bass(at(bar, step), beat % 2 ? other : one, 3, low * (beat % 2 ? 0.86 : 1));
        for (const s of [2, 3]) notes.slice(s === 2 ? 0 : 1).forEach((note, k) => struck(at(bar, step + s) + k * 0.004, note, strings * (s === 2 ? 0.62 : 0.36), 0.32, 0.1 * k - 0.15));
        struck(at(bar, step), raise(notes[beat % 3], 12), strings * 0.55, 0.5, 0.2);
        if (drum) { kick(at(bar, step), (beat % 2 ? 0.62 : 0.85) * drum); rim2(at(bar, step + 2), 0.2 * drum); if (beat % 2) snare(at(bar, step), 0.12 * drum); }
      }
    }
    /** The engine: four beats to a turn of its flywheel, and the joint of its belt coming round. */
    function engine(bar, vel) { for (let k = 0; k < 8; k += 1) chuff(at(bar, k * 2), vel * (k % 4 === 0 ? 1 : 0.62), k % 4 === 0); slap(at(bar, 5), vel * 0.4); slap(at(bar, 13), vel * 0.4); }

    // 1-2: the ruin. Wind; the flute alone over the cimbalom trembling on D and A.
    { const g = gain(0); g.gain.setValueAtTime(0, 0); g.gain.linearRampToValueAtTime(0.2, 0.8); g.gain.linearRampToValueAtTime(0.11, 3); g.gain.linearRampToValueAtTime(0.36, 7.2); g.gain.linearRampToValueAtTime(0, 8.4); const b = biquad('bandpass', 420, 0.8); b.frequency.linearRampToValueAtTime(640, 2); b.frequency.linearRampToValueAtTime(380, 4.2); b.frequency.linearRampToValueAtTime(1100, 7.4); noiseAt(0, 8.5, b, g, FX); }
    stone(PLACED, 0.62); boom(PLACED, 0.24);
    pad(0.05, ['D3', 'A3'], 3.8, 0.1);
    tremble(PLACED, 2.9, ['D4', 'A3'], 0.15);
    tune(1, 0.27); tune(2, 0.27);

    // 3-4: the slider: the cimbalom climbs the scale as the years go back, a note to a sixteenth, louder as it goes.
    const SCALE = ['D4', 'E4', 'F4', 'G#4', 'A4', 'B4', 'C5', 'D5', 'E5', 'F5', 'G#5', 'A5', 'B5', 'C6', 'D6'];
    pad(4, ['A3', 'D4', 'E4'], 3.7, 0.11);
    for (let k = 0; k < 24; k += 1) { const t = SLIDE[0] + 0.1 + k * STEP; const i = Math.min(SCALE.length - 1, Math.floor(k / 2) + (k % 2 ? 2 : 0)); struck(t, SCALE[i], 0.17 + 0.012 * k, 0.6, -0.3 + 0.025 * k); }
    [['D2', 3, 0], ['E2', 3, 8], ['A1', 4, 0], ['E2', 4, 8]].forEach(([note, bar, step]) => bass(at(bar, step), note, 7, 0.42));
    ['D6', 'A5', 'F5'].forEach((note, k) => bell(SLIDE[1] + 0.1 + 0.09 * k, note, 0.12, 1.4, 0.3 - 0.3 * k));
    for (let k = 0; k < 6; k += 1) shaker(at(4, 4 + k * 2), 0.05 + 0.012 * k);

    // 5: the whistle; the engine turns over, slowly, then faster; the drum rolls.
    whistle(WHISTLE, 0.95, 0.085);
    bass(at(5), 'A1', 14, 0.5); pad(8, ['A3', 'C#4', 'E4', 'G4'], 1.9, 0.12);
    [8.0, 8.52, 8.94, 9.28, 9.55, 9.77, 9.9].forEach((t, k) => chuff(t, 0.42 + 0.06 * k, k % 2 === 0));
    tremble(8.9, 1.05, ['A3', 'E4', 'G4'], 0.2, { swell: 1.6 });
    for (let k = 0; k < 14; k += 1) snare(9 + k * (1 / 14), 0.03 + 0.17 * (k / 14) ** 1.5);
    riser(9, OPENS, 0.24);

    // 6-9: the front opens: the band, the tune, the fiddle under it, the engine all through.
    crash(OPENS, 0.5); boom(OPENS, 0.55);
    for (let bar = 6; bar <= 9; bar += 1) { band(bar); engine(bar, 0.5); tune(bar, bar % 2 ? 0.52 : 0.56, { bow: bar >= 8 ? 0.36 : 0.24 }); for (let k = 0; k < 8; k += 1) shaker(at(bar, k * 2 + 1), 0.055); }
    crash(at(8), 0.24);
    // The card.
    ['A5', 'D6', 'F6'].forEach((note, k) => bell(CARD + 0.07 * k, note, 0.17 - 0.02 * k, 1.3, 0.1 * k));

    // 10-11: evening: the band falls away, the engine slower and further off, the flute low; crickets; a bell for each lamp.
    crash(EVENING, 0.13);
    pad(18, ['D3', 'A3', 'D4', 'F4'], 1.9, 0.12); pad(20, ['E3', 'A3', 'C4', 'E4'], 0.9, 0.12); pad(21, ['D3', 'A3', 'D4', 'F4'], 0.9, 0.12);
    tune(10, 0.29); tune(11, 0.28);
    [['D2', 10, 0], ['Bb1', 10, 8], ['A1', 11, 0], ['D2', 11, 8]].forEach(([note, bar, step]) => bass(at(bar, step), note, 7, 0.46));
    for (let k = 0; k < 8; k += 1) chuff(18 + k * 0.5, 0.2 - 0.015 * k, k % 4 === 0);
    for (let bar = 10; bar <= 11; bar += 1) for (let beat = 0; beat < 4; beat += 1) chordAt(bar, beat * 4).notes.slice(0, 3).forEach((note, k) => struck(at(bar, beat * 4 + 2 * (k % 2)) + 0.02 * k, note, 0.085, 0.8, 0.2 - 0.2 * k));
    ['A6', 'D7', 'F6', 'A6', 'C7', 'E6', 'D7'].forEach((note, k) => bell(18.9 + k * 0.33, note, 0.06, 1.5, -0.6 + 0.2 * k));
    for (let t = 18.4; t < 22.2; t += 0.62) cricket(t + rand() * 0.1, 0.05, rand() * 1.2 - 0.6);

    // 12: its lines, then the mill at its own size; the build.
    ['E4', 'G#4', 'B4', 'E5', 'G#5'].forEach((note, k) => struck(22 + k * STEP, note, 0.2 + 0.02 * k, 0.7, 0.3 - 0.15 * k));
    bass(at(12), 'E2', 5, 0.6); stone(STANDS, 0.6); boom(STANDS, 0.45); crash(STANDS, 0.2);
    bass(at(12, 8), 'A1', 7, 0.62);
    for (let k = 0; k < 10; k += 1) { const t = STANDS + k * STEP; if (t < ARRIVAL - 0.01) { struck(t, ['A4', 'C#5', 'E5', 'G5', 'A5', 'C#6', 'E6', 'G5', 'A5', 'C#6'][k], 0.24 + 0.012 * k, 0.5, -0.2 + 0.05 * k); snare(t, 0.04 + 0.02 * k); } }
    for (let k = 0; k < 6; k += 1) chuff(22.75 + k * 0.21, 0.36, k % 2 === 0);
    riser(22.3, ARRIVAL, 0.26);

    // 13-14: the arrival, in D major: everyone; then the engine runs down, and one last breath of steam.
    crash(ARRIVAL, 0.5); boom(ARRIVAL, 0.55);
    for (let bar = 13; bar <= 14; bar += 1) { band(bar, bar === 14 ? { drum: 0.85 } : {}); engine(bar, 0.44); tune(bar, 0.54, { bow: 0.36 }); }
    // 15: the last chord.
    kick(at(15), 0.9); crash(at(15), 0.34); boom(at(15), 0.36); bass(at(15), 'D2', 9, 0.7);
    ['D3', 'A3', 'D4', 'F#4', 'A4', 'D5'].forEach((note, k) => struck(at(15) + 0.012 * k, note, 0.3, 1.9, 0.3 - 0.12 * k));
    flute(at(15), 'D5', 0.9, 0.4); fiddle(at(15), 'F#4', 0.9, 0.3);
    [28.3, 28.72, 29.22].forEach((t, k) => chuff(t, 0.32 - 0.09 * k, k === 0));
    ['D6', 'A6'].forEach((note, k) => bell(28.55 + 0.12 * k, note, 0.09, 1.2, 0.2 - 0.4 * k));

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
      version, seconds: p.seconds, bars: p.bars, bpm: BPM, barSeconds: 16 * STEP, arrival: T(13),
      sections: p.sections.map(({ name, from, to, start, end }) => ({ name, bars: [from, to], start, end })),
      chords: HARMONY.map(([bar, step, c]) => ({ bar, time: T(bar, step), chord: CHORDS[c].name })),
      hits: HITS,
    };
  }

  window.QUAR = { render, readChunk, meta, SR, STEP };
})();
