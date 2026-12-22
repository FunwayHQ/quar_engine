/* Brookboard's theme: the composition and its synthesis, for the water puzzle's 30 s video.
 *
 * Runs in a page, as synth.js and the other themes do, and answers to the
 * same calls: window.QUAR.render(30) renders it in an OfflineAudioContext
 * (48 kHz, stereo) and keeps the result for window.QUAR.readChunk();
 * window.QUAR.meta(30) says where its bars, sections and hits fall.
 * Everything is made here from oscillators and noise computed in code; all
 * randomness comes from seeded generators.
 *
 * Running water: 120 beats a minute in 4/4 (a sixteenth is 0.125 s; a bar 2 s,
 * so that the video's shots start on bar lines), in C, so that the game's own
 * sounds sit in it (its chime for a glass filled is C5, E5, G5, its tune for
 * three stars C5, E5, G5, C6, E6, G6, C7: BrookSounds in
 * quar-brookboard.js). A harp that runs in sixteenths as the water does, a
 * kalimba for the tune, a hang drum, drops of water, a soft pad, a round
 * bass, a trickle under it while the tap is open, and a light kit. Fifteen
 * bars:
 *
 *   1-2   drops, one by one; the board put down on the third beat (1.0 s), a
 *         knock of wood and the harp running up; the hang drum
 *   3     two pieces set on the board (4.5 and 5.2 s: wood and brass), the
 *         tap opened at 5.93 s
 *   4-5   the water runs: the trickle, the harp's sixteenths rising, a drop
 *         for each that falls in the glass
 *   6     the glass full to its mark on the downbeat (10 s): the game's
 *         chime, a crash, a boom; the beat comes in
 *   7     the bucket tips at 13.57 s with a rush
 *   8     the gate opens on the downbeat (14 s): a clunk and two bells
 *   9-10  the tune in two voices, as the blue and the yellow run together
 *   11    the kit drops out (QUAR's own demos come in)
 *   12    the build: the harp running up, the riser
 *   13-15 the arrival on the downbeat (24 s, the end card): the game's tune
 *         for three stars, ringing out into drops
 */
(function () {
  'use strict';

  const SR = 48000;
  const BPM = 120;
  const STEP = 60 / BPM / 4;            // a sixteenth note: 0.125 s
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
    C: { name: 'Cadd9', bass: ['C2', 'G2'], harp: ['C4', 'E4', 'G4', 'D5', 'E5', 'G5'], pad: ['C4', 'G4', 'D5', 'E5'] },
    Em: { name: 'Em7', bass: ['E2', 'B2'], harp: ['E4', 'G4', 'B4', 'D5', 'E5', 'B5'], pad: ['B3', 'G4', 'D5', 'E5'] },
    Am: { name: 'Am9', bass: ['A1', 'E2'], harp: ['A3', 'E4', 'G4', 'B4', 'C5', 'E5'], pad: ['A3', 'E4', 'B4', 'C5'] },
    F: { name: 'Fmaj9', bass: ['F1', 'C2'], harp: ['F3', 'C4', 'E4', 'G4', 'A4', 'C5'], pad: ['A3', 'E4', 'G4', 'C5'] },
    G: { name: 'G6', bass: ['G1', 'D2'], harp: ['G3', 'D4', 'E4', 'G4', 'B4', 'D5'], pad: ['B3', 'D4', 'G4', 'E5'] },
    Gs: { name: 'Gsus4', bass: ['G1', 'G1'], harp: ['G3', 'C4', 'D4', 'G4', 'C5', 'D5'], pad: ['C4', 'D4', 'G4', 'D5'] },
  };
  const PROGRESSION = ['C', 'C', 'Am', 'F', 'Gs', 'C', 'Em', 'Am', 'F', 'G', 'F', 'Gs', 'C', 'C', 'C'];
  // How the harp runs over a chord's six notes, a bar of sixteenths.
  const RUN = [0, 1, 2, 3, 4, 5, 4, 3, 1, 2, 3, 4, 5, 4, 3, 2];
  // The kalimba's tune, bar 6's second half to bar 10: [step, note, sixteenths].
  const TUNE = [
    [[8, 'G5', 2], [10, 'E5', 2], [12, 'D5', 2], [14, 'E5', 2]],
    [[0, 'G5', 3], [3, 'E5', 3], [6, 'B5', 4], [12, 'A5', 2], [14, 'G5', 2]],
    [[0, 'C6', 3], [3, 'B5', 1], [4, 'G5', 4], [8, 'E5', 2], [10, 'G5', 2], [12, 'A5', 4]],
    [[0, 'A5', 3], [3, 'C6', 3], [6, 'G5', 4], [10, 'E5', 2], [12, 'F5', 2], [14, 'G5', 2]],
    [[0, 'D6', 3], [3, 'B5', 3], [6, 'G5', 4], [10, 'A5', 2], [12, 'B5', 4]],
  ];
  const CHIME = ['C5', 'E5', 'G5'];                                   // the game's, for a glass filled
  const STARS = ['C5', 'E5', 'G5', 'C6', 'E6', 'G6', 'C7'];           // and for three stars

  // When things happen in the shots (see edit.mjs's brookboard cut and shots-room.mjs).
  const PLACED = T(1, 8);               // 1.0 s: the board put down
  const SET = [4.5, 5.2];               // two chutes set
  const FULL = T(6);                    // 10 s: the glass full to its mark
  const OPEN = FULL - 4.07;             // 5.93 s: the tap opened (the rules, in Node)
  const FIRST = OPEN + 1.53;            // the first drop in the glass
  const GATE = T(8);                    // 14 s: the gate opens
  const TIP = GATE - 0.43;              // 13.57 s: the bucket tips

  const SECTIONS = [
    { name: 'drops, the board put down', from: 1, to: 2 },
    { name: 'pieces set, the tap opened', from: 3, to: 3 },
    { name: 'the water runs', from: 4, to: 5 },
    { name: 'the glass full', from: 6, to: 6 },
    { name: 'the bucket and the gate', from: 7, to: 8 },
    { name: 'blue and yellow', from: 9, to: 10 },
    { name: 'drop', from: 11, to: 11 },
    { name: 'build', from: 12, to: 12 },
    { name: 'arrival', from: 13, to: 15 },
  ];
  const HITS = [
    { time: PLACED, what: 'the board put down: a knock of wood, the harp running up' },
    { time: SET[0], what: 'a chute set' },
    { time: SET[1], what: 'another' },
    { time: OPEN, what: 'the tap opened: the trickle begins' },
    { time: FULL, what: "the glass full to its mark: the game's chime, a crash, a boom; the beat comes in" },
    { time: TIP, what: 'the bucket tips with a rush' },
    { time: GATE, what: 'the gate opens: a clunk and two bells' },
    { time: T(11), what: 'the kit drops out' },
    { time: T(13), what: "the arrival on the downbeat (the end card): the game's tune for three stars" },
    { time: 29.92, what: 'silence' },
  ];

  function plan(version) {
    if (version !== 30) throw new Error('Brookboard\'s theme has one length: 30 s');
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
    const rand = seeded(20261222);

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

    // A bright hall, as over water: decaying stereo noise, about 2.3 s.
    const ir = ctx.createBuffer(2, Math.round(2.6 * SR), SR);
    for (let ch = 0; ch < 2; ch++) {
      const r = seeded(4400 + ch * 29);
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / SR;
        const a = 1 - Math.exp(-2 * Math.PI * (3400 + 7000 * Math.exp(-t / 0.4)) / SR);
        lp += a * ((r() * 2 - 1) - lp);
        d[i] = lp * Math.exp(-6.9 * t / 2.3) * Math.min(1, t / 0.006) * 0.3;
      }
    }
    const reverb = gain(1);
    const conv = ctx.createConvolver(); conv.normalize = true; conv.buffer = ir;
    chain(reverb, biquad('highpass', 220, 0.7), conv, gain(dB(-5)), bus);
    const echo = gain(1);
    const dl = ctx.createDelay(1); dl.delayTime.value = 3 * STEP;
    const dr = ctx.createDelay(1); dr.delayTime.value = 3 * STEP;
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

    const HARP = out(-13, 0, 0.35, 0.15);
    const KALIMBA = out(-9, 0, 0.3, 0.28);
    const HANG = out(-9, 0, 0.35);
    const DROPS = out(-13, 0, 0.5, 0.3);
    const PAD = out(-19, 0, 0.4);
    const BASS = out(-6);
    const BELLS = out(-12, 0, 0.45, 0.25);
    const KIT = out(-11, 0, 0.1);
    const FX = out(-12, 0, 0.3);
    const WATER = out(-20, 0, 0.15);
    const BRIGHT = out(-18, 0, 0.4);

    // ---- one voice: an oscillator with a quick start and a dying away
    function pluck(t, f, vel, decay, bus, pan = 0, type = 'sine', attack = 0.003) {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = f;
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + attack); g.gain.setTargetAtTime(0, t + attack, decay / 4);
      chain(o, g, panner(pan), bus);
      o.start(t); o.stop(t + decay + 0.1);
      return o;
    }
    // ---- a harp: a triangle's body and a sine an octave up, each string dying at its own rate
    function harp(t, note, vel, pan = 0) {
      const f = typeof note === 'number' ? note : hz(note);
      const long = Math.min(1.8, 0.5 + 260 / f);
      pluck(t, f, vel, long, HARP, pan, 'triangle');
      pluck(t, f * 2.002, vel * 0.32, long * 0.5, HARP, pan);
      pluck(t, f * 4.01, vel * 0.08, long * 0.2, HARP, pan);
    }
    // ---- a kalimba: a tine's fundamental, its high ring, and the thumb's knock on the box
    function kalimba(t, note, vel, pan = 0) {
      const f = hz(note);
      pluck(t, f, vel, 1.5, KALIMBA, pan);
      pluck(t, f * 2.99, vel * 0.16, 0.4, KALIMBA, pan);
      pluck(t, f * 5.43, vel * 0.10, 0.16, KALIMBA, pan);
      const g = gain(0); g.gain.setValueAtTime(vel * 0.22, t); g.gain.setTargetAtTime(0, t, 0.007);
      noiseAt(t, 0.05, biquad('bandpass', 900, 1.3), g, panner(pan), KALIMBA);
    }
    // ---- a hang drum: a note with its octave and twelfth, struck softly
    function hang(t, note, vel, pan = 0) {
      const f = hz(note);
      pluck(t, f, vel, 1.7, HANG, pan, 'sine', 0.006);
      pluck(t, f * 2.003, vel * 0.42, 1.2, HANG, pan, 'sine', 0.006);
      pluck(t, f * 2.99, vel * 0.22, 0.8, HANG, pan, 'sine', 0.006);
    }
    // ---- a drop of water: a bubble's note gliding up as it closes
    function drop(t, f, vel, pan = 0, length = 0.09) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 1.9, t + length);
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.004); g.gain.setTargetAtTime(0, t + length * 0.4, length / 3.2);
      chain(o, g, panner(pan), DROPS); o.start(t); o.stop(t + length * 3);
    }
    // ---- the trickle: bands of noise that waver, and small drops in it
    function trickle(t0, t1, vel) {
      for (const [f, q, share, pan] of [[900, 0.8, 0.8, -0.3], [2300, 1, 0.7, 0.3], [5200, 0.8, 0.35, 0]]) {
        const g = gain(0);
        g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vel * share, t0 + 0.5);
        g.gain.setValueAtTime(vel * share, t1 - 0.6); g.gain.linearRampToValueAtTime(0, t1);
        noiseAt(t0, t1 - t0 + 0.05, biquad('bandpass', f, q), g, panner(pan), WATER);
      }
      for (let t = t0 + 0.2; t < t1 - 0.3; t += 0.05 + rand() * 0.11) drop(t, 700 + rand() * 1500, 0.035 + rand() * 0.05, (rand() - 0.5) * 1.2, 0.03 + rand() * 0.04);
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

    // ---- the game's own sounds, as BrookSounds makes them, and what they are made of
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
    function knock(t, vel) {                      // a piece set: wood, and its brass
      tone(t, 240, 130, 0.07, 0.8 * vel, 'triangle');
      tone(t, 1900, 1500, 0.05, 0.12 * vel);
      hiss(t, 1400, 900, 0.03, 0.25 * vel, { q: 1.2 });
    }
    function squeak(t, vel) {                     // the tap opened
      tone(t, 520, 700, 0.06, 0.3 * vel, 'triangle');
      tone(t + 0.09, 640, 520, 0.06, 0.3 * vel, 'triangle');
    }
    function clunk(t, vel) {                      // a gate
      tone(t, 120, 80, 0.12, 0.35 * vel, 'square');
      tone(t, 900, 700, 0.05, 0.2 * vel);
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

    // ------------------------------------------------------------------ the arrangement
    const chordOf = (bar) => CHORDS[PROGRESSION[bar - 1]];
    /** The harp running over a bar's chord, as loud as `vel(step)`; every `each` sixteenths. */
    function run(bar, vel, { each = 1, up = 0, from = 0, to = 16 } = {}) {
      const { harp: notes } = chordOf(bar);
      for (let s = from; s < to; s += each) harp(T(bar, s) + (rand() - 0.5) * 0.008, raise(notes[RUN[s]], up), vel(s) * (s % 4 ? 0.78 : 1), -0.45 + (RUN[s] / 5) * 0.9);
    }
    function low(bar, vel = 0.55) {
      const [root, fifth] = chordOf(bar).bass;
      bass(T(bar), root, 6, vel); bass(T(bar, 6), root, 2, vel * 0.7); bass(T(bar, 8), fifth, 4, vel * 0.85); bass(T(bar, 14), root, 2, vel * 0.75);
    }
    function kit(bar, level = 1) {
      for (const s of [0, 6, 8]) kick(T(bar, s), (s === 6 ? 0.4 : 0.75) * level);
      for (const s of [4, 12]) clap(T(bar, s), 0.34 * level);
      for (let s = 0; s < 16; s += 1) shaker(T(bar, s), (s % 4 === 2 ? 0.17 : s % 2 ? 0.07 : 0.11) * level, 0.35 - (s % 2) * 0.2);
      rim(T(bar, 10), 0.2 * level); rim(T(bar, 15), 0.14 * level);
    }

    // 1-2: drops, one by one; the board put down on the third beat, the harp running up; the hang drum.
    [[0, 520, -0.4], [3, 780, 0.35], [6, 620, 0]].forEach(([s, f, p]) => drop(T(1, s) + 0.02, f, 0.5, p, 0.12));
    knock(PLACED, 1.1);
    boom(PLACED, 0.22);
    ['C4', 'E4', 'G4', 'C5', 'D5', 'E5', 'G5', 'C6', 'E6'].forEach((note, i) => harp(PLACED + 0.06 + i * 0.07, note, 0.2 + i * 0.012, -0.5 + i * 0.12));
    pad(PLACED, CHORDS.C.pad, 3, 0.10);
    [[0, 'C4'], [3, 'G4'], [6, 'E4'], [8, 'D5'], [11, 'G4'], [14, 'E4']].forEach(([s, note], i) => hang(T(2, s), note, 0.42 - (i % 2) * 0.1, (i % 2 ? 0.25 : -0.25)));
    bass(T(2), 'C2', 8, 0.45); bass(T(2, 8), 'G1', 8, 0.4);
    drop(T(2, 5), 900, 0.3, 0.5); drop(T(2, 13), 700, 0.35, -0.5);

    // 3: two pieces set, wood and brass; the tap opened.
    pad(T(3), CHORDS.Am.pad, 2, 0.10);
    [[0, 'A3'], [8, 'E4'], [11, 'C4'], [13, 'B4']].forEach(([s, note], i) => hang(T(3, s), note, 0.4, i % 2 ? 0.25 : -0.25));
    bass(T(3), 'A1', 14, 0.45);
    SET.forEach((t, i) => { knock(t, 1); bell(t, i ? 'E5' : 'C5', 0.12, 0.9, i ? 0.25 : -0.25); });
    squeak(OPEN, 1);

    // 4-5: the water runs: the trickle, the harp's sixteenths swelling, a drop for each that lands in the glass, higher as it fills.
    trickle(OPEN + 0.1, T(11) + 0.4, 0.5);
    run(4, (s) => 0.10 + 0.006 * s);
    run(5, (s) => 0.19 + 0.008 * s);
    pad(T(4), CHORDS.F.pad, 2, 0.10); pad(T(5), CHORDS.Gs.pad, 1.95, 0.13);
    bass(T(4), 'F1', 15, 0.5); bass(T(5), 'G1', 15, 0.5);
    for (let t = FIRST; t < FULL - 0.05; t += 0.2) { const full = (t - FIRST) / (FULL - FIRST); drop(t, 440 + 620 * full, 0.22 + 0.14 * full, 0.25, 0.1); }
    for (let s = 0; s < 16; s += 2) shaker(T(5, s), 0.05 + 0.006 * s);
    for (let s = 12; s < 16; s += 1) rim(T(5, s), 0.12 + 0.05 * (s - 12), (rand() - 0.5) * 0.4);
    riser(T(5), FULL, 0.2);

    // 6: the glass full to its mark, on the downbeat: the game's chime, a crash, a boom; the beat comes in.
    CHIME.forEach((note, i) => { bell(FULL + i * 0.08, note, 0.42, 2, -0.25 + i * 0.25); bell(FULL + i * 0.08, raise(note, 12), 0.16, 1.5, 0.25 - i * 0.25); });
    crash(FULL, 0.45); boom(FULL, 0.5); kick(FULL, 0.9);
    pad(FULL, CHORDS.C.pad, 2, 0.11);
    run(6, () => 0.2); low(6);
    for (let s = 8; s < 16; s += 1) shaker(T(6, s), s % 2 ? 0.08 : 0.15);
    clap(T(6, 12), 0.34);

    // 7-10: the kalimba's tune over the running harp; from bar 9 a second voice, as the yellow runs into the blue.
    for (let bar = 7; bar <= 10; bar += 1) { run(bar, () => 0.17); low(bar); kit(bar); pad(T(bar), chordOf(bar).pad, 2, 0.10); }
    TUNE.forEach((bar, i) => bar.forEach(([s, note]) => {
      kalimba(T(6 + i, s), note, 0.42, -0.12);
      if (i >= 3) kalimba(T(6 + i, s) + 0.01, raise(note, -12), 0.26, 0.4);
    }));
    // 7: the bucket tips: a creak and a rush of water. 8: the gate, on the downbeat.
    tone(TIP, 150, 90, 0.16, 0.6, 'triangle');
    hiss(TIP + 0.04, 2600, 600, 0.5, 0.5, { q: 0.8, rise: 0.08 });
    for (let i = 0; i < 9; i += 1) drop(TIP + 0.1 + i * 0.04, 1100 - i * 70, 0.2, -0.3 + i * 0.06, 0.07);
    clunk(GATE, 1.1);
    bell(GATE + 0.05, 'E6', 0.24, 1.8, 0.25); bell(GATE + 0.17, 'A6', 0.2, 1.8, -0.2);
    // 10: the green glass at its mark (19.37 s).
    CHIME.forEach((note, i) => bell(T(10, 11) + i * 0.08, raise(note, 12), 0.18, 1.6, 0.3 - i * 0.2));

    // 11: the kit drops out: the harp in eighths, the hang drum.
    run(11, () => 0.17, { each: 2 });
    pad(T(11), CHORDS.F.pad, 2, 0.12);
    [[0, 'F3'], [6, 'C4'], [10, 'A4']].forEach(([s, note], i) => hang(T(11, s), note, 0.42, i % 2 ? 0.25 : -0.25));
    bass(T(11), 'F1', 15, 0.5);

    // 12: the build: the harp running up two octaves, the riser.
    run(12, (s) => 0.14 + 0.012 * s, { up: 0, to: 8 });
    run(12, (s) => 0.14 + 0.012 * s, { up: 12, from: 8 });
    pad(T(12), CHORDS.Gs.pad, 1.95, 0.14);
    for (let s = 0; s < 16; s += s < 8 ? 2 : 1) rim(T(12, s), 0.1 + 0.28 * (s / 16), (rand() - 0.5) * 0.4);
    bass(T(12), 'G1', 8, 0.5); bass(T(12, 8), 'D2', 8, 0.5);
    riser(T(12), T(13), 0.3);

    // 13: the arrival: a crash and a boom, the game's tune for three stars, ringing out.
    crash(T(13), 0.45); boom(T(13), 0.5); kick(T(13), 0.9);
    bass(T(13), 'C2', 14, 0.6);
    pad(T(13), CHORDS.C.pad, 4.2, 0.13);
    STARS.forEach((note, i) => {
      bell(T(13) + i * 0.125, note, 0.34, 2.2, -0.45 + i * 0.15);
      kalimba(T(13) + i * 0.125, note, 0.34, 0.45 - i * 0.15);
      harp(T(13) + i * 0.125, raise(note, -12), 0.2, 0);
    });
    [[8, 'C4'], [11, 'G4'], [14, 'E4']].forEach(([s, note], i) => hang(T(13, s), note, 0.4, i % 2 ? 0.25 : -0.25));
    [[0, 'C4'], [3, 'E4'], [6, 'G4'], [8, 'D5'], [12, 'C5']].forEach(([s, note], i) => harp(T(14, s), note, 0.2 - i * 0.015, -0.3 + i * 0.15));
    bass(T(14), 'C2', 14, 0.4);
    // 15: the last drops.
    [[0, 620, 0.35], [4, 780, -0.35], [7, 520, 0.1]].forEach(([s, f, p]) => drop(T(15, s), f, 0.32, p, 0.12));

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
      chords: PROGRESSION.map((c, i) => ({ bar: i + 1, time: T(i + 1), chord: CHORDS[c].name })),
      hits: HITS,
    };
  }

  window.QUAR = { render, readChunk, meta, SR, STEP };
})();
