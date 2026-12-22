/* Quaylight's theme: the composition and its synthesis, for the canal city's 30 s video.
 *
 * Runs in a page, as synth.js and the other themes do, and answers to the
 * same calls: window.QUAR.render(30) renders it in an OfflineAudioContext
 * (48 kHz, stereo) and keeps the result for window.QUAR.readChunk();
 * window.QUAR.meta(30) says where its bars, sections and hits fall.
 * Everything is made here from oscillators and noise computed in code; all
 * randomness comes from seeded generators.
 *
 * A musette waltz: 180 beats a minute in 3/4, so that a bar of it lasts one
 * second and two of them the 2 s that the video's shots are laid out on. In G
 * minor, turning to B flat at the end, so that the city's own bells sit in it:
 * its tower strikes B flat (233 Hz) and its bridges ring D (1180 Hz:
 * CitySounds in quar-quaylight-sounds.js). An accordion with three reeds a
 * little apart, a mandolin's tremolo, a plucked bass, brushes, a
 * glockenspiel, the water against the quays, a gull. Bars of the waltz, which
 * are also seconds:
 *
 *   0     the water, a gull; the city put down at 1 s: the tower's bell
 *   1-5   the bass and the chords, alone at first, then the mandolin
 *   6-7   high water: the siren's notes climbing
 *   8-9   the bridge's bell rings, the barriers down, a roll
 *   10    its leaves begin to rise on the downbeat: a crash, a boom, the
 *         whole band and the tune
 *   14    a launch under your hand: its motor under the band
 *   18-21 night: the band falls away to the accordion, the mandolin above it
 *   22-23 the build
 *   24    the arrival, in B flat (the end card): the tower's bell and the
 *         bridges' together
 */
(function () {
  'use strict';

  const SR = 48000;
  const BPM = 180;
  const STEP = 60 / BPM / 2;            // an eighth note: a sixth of a second
  const BAR_FRAMES = Math.round(12 * STEP * SR);
  const COMP_LATENCY = 288;             // Chromium's DynamicsCompressorNode delays its output 6 ms
  const W = (bar, step = 0) => (bar * 6 + step) * STEP;          // the waltz's bars count from 0: each is a second
  const T = (bar, step = 0) => ((bar - 1) * 12 + step) * STEP;   // the video's, of two waltz bars, from 1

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
    Gm: { name: 'Gm', bass: ['G2', 'D2'], notes: ['Bb3', 'D4', 'G4'] },
    Cm: { name: 'Cm', bass: ['C2', 'G2'], notes: ['C4', 'Eb4', 'G4'] },
    D7: { name: 'D7', bass: ['D2', 'A2'], notes: ['C4', 'F#4', 'A4'] },
    Eb: { name: 'Eb', bass: ['Eb2', 'Bb2'], notes: ['Bb3', 'Eb4', 'G4'] },
    F7: { name: 'F7', bass: ['F2', 'C2'], notes: ['A3', 'Eb4', 'F4'] },
    Bb: { name: 'Bb', bass: ['Bb1', 'F2'], notes: ['Bb3', 'D4', 'F4'] },
    Am: { name: 'Am7b5', bass: ['A1', 'Eb2'], notes: ['C4', 'Eb4', 'A4'] },
  };
  // One to each bar of the waltz (a second).
  const WALTZ = ['Gm', 'Gm', 'Gm', 'D7', 'Gm', 'Cm', 'D7', 'D7', 'Eb', 'D7', 'Gm', 'Gm', 'Cm', 'F7', 'Bb', 'Eb', 'Am', 'D7', 'Gm', 'Cm', 'F7', 'Bb', 'Eb', 'F7', 'Bb', 'Eb', 'Bb', 'Bb', 'Bb', 'Bb'];
  const PROGRESSION = WALTZ.filter((_, k) => k % 2 === 0);
  // The tune: for each bar, [eighth, note, eighths].
  const TUNE = {
    2: [[0, 'D5', 4], [4, 'G4', 2]], 3: [[0, 'F#4', 4], [4, 'A4', 2]], 4: [[0, 'Bb4', 4], [4, 'D5', 2]], 5: [[0, 'C5', 3], [3, 'Eb5', 3]],
    10: [[0, 'D5', 2], [2, 'G5', 2], [4, 'Bb5', 2]], 11: [[0, 'A5', 3], [3, 'Bb5', 1], [4, 'G5', 2]],
    12: [[0, 'Eb5', 2], [2, 'G5', 2], [4, 'C6', 2]], 13: [[0, 'Bb5', 1], [1, 'A5', 3], [4, 'F5', 2]],
    14: [[0, 'D5', 2], [2, 'F5', 2], [4, 'Bb5', 2]], 15: [[0, 'G5', 3], [3, 'Bb5', 3]],
    16: [[0, 'A5', 2], [2, 'G5', 2], [4, 'Eb5', 2]], 17: [[0, 'D5', 1], [1, 'F#5', 1], [2, 'A5', 1], [3, 'C6', 3]],
    18: [[0, 'Bb5', 4], [4, 'A5', 2]], 19: [[0, 'G5', 3], [3, 'Eb5', 3]], 20: [[0, 'A5', 4], [4, 'G5', 2]], 21: [[0, 'F5', 3], [3, 'D5', 3]],
    22: [[0, 'Eb5', 1], [1, 'G5', 1], [2, 'Bb5', 1], [3, 'Eb6', 1], [4, 'D6', 1], [5, 'C6', 1]], 23: [[0, 'C6', 1], [1, 'A5', 1], [2, 'F5', 1], [3, 'A5', 1], [4, 'C6', 1], [5, 'Eb6', 1]],
    24: [[0, 'D6', 5]], 25: [[0, 'Eb6', 2], [2, 'D6', 2], [4, 'C6', 2]], 26: [[0, 'Bb5', 6]],
  };

  // When things happen in the shots (see edit.mjs's quaylight cut and shots-room.mjs).
  const PLACED = 1;                     // the city put down
  const SIREN = 6;                      // the high water
  const RINGS = [8, 10];                // the bridge's bell
  const RISES = 10;                     // its leaves leave the ground
  const LAUNCH = 14;                    // a launch under your hand
  const NIGHT = 18;                     // the lamps
  const ARRIVAL = 24;

  const SECTIONS = [
    { name: 'the water, the city put down', from: 1, to: 1 },
    { name: 'the waltz, quietly', from: 2, to: 3 },
    { name: 'high water', from: 4, to: 4 },
    { name: "the bridge's bell", from: 5, to: 5 },
    { name: 'the bridge rises: the band', from: 6, to: 7 },
    { name: 'a launch', from: 8, to: 9 },
    { name: 'night', from: 10, to: 11 },
    { name: 'build', from: 12, to: 12 },
    { name: 'arrival', from: 13, to: 15 },
  ];
  const HITS = [
    { time: PLACED, what: "the city put down: the tower's bell" },
    { time: SIREN, what: "high water: the siren's notes climbing" },
    { time: RINGS[0], what: "the bridge's bell" },
    { time: RISES, what: 'its leaves begin to rise: a crash, a boom, the band and the tune' },
    { time: LAUNCH, what: 'a launch: its motor under the band' },
    { time: NIGHT, what: 'night: the accordion alone with the mandolin' },
    { time: ARRIVAL, what: "the arrival on the downbeat (the end card), in B flat: the tower's bell and the bridges'" },
    { time: 29.92, what: 'silence' },
  ];

  function plan(version) {
    if (version !== 30) throw new Error('Quaylight\'s theme has one length: 30 s');
    const bars = 15;
    return {
      version, bars, seconds: bars * 12 * STEP,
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
    const rand = seeded(20261223);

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

    const REED = out(-12.5, -0.12, 0.26);
    const CHORD = out(-18.5, 0.16, 0.22);
    const MANDOLIN = out(-17, 0.4, 0.35, 0.2);
    const PAD = out(-22, 0, 0.4);
    const BASS = out(-6.5);
    const BELLS = out(-12, 0, 0.5, 0.15);
    const KIT = out(-12.5, 0, 0.1);
    const FX = out(-13, 0, 0.3);
    const WATER = out(-21, 0, 0.2);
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
    // ---- an accordion: three reeds a little apart, each strong in its odd partials, the bellows leaning into the note
    const REEDS = [0, 1, 0.58, 0.72, 0.3, 0.42, 0.18, 0.24, 0.12, 0.12, 0.07, 0.05];
    const wave = ctx.createPeriodicWave(new Float32Array(REEDS.length), Float32Array.from(REEDS));
    function reed(t, note, seconds, vel, bus = REED, { cents = [-11, 0, 12], bright = 3600, swell = 0.12 } = {}) {
      const f = hz(note);
      const g = gain(0);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vel * 0.75, t + 0.03);
      g.gain.linearRampToValueAtTime(vel, t + Math.min(seconds * 0.6, swell));
      g.gain.setValueAtTime(vel * 0.96, t + Math.max(0.05, seconds - 0.05));
      g.gain.linearRampToValueAtTime(0, t + seconds + 0.02);
      const lp = biquad('lowpass', bright, 0.5);
      chain(lp, g, bus);
      cents.forEach((c, i) => {
        const o = ctx.createOscillator(); o.setPeriodicWave(wave); o.frequency.value = f; o.detune.value = c;
        chain(o, gain(i === 1 ? 0.5 : 0.34), lp); o.start(t); o.stop(t + seconds + 0.05);
      });
    }
    // ---- a mandolin: pairs of strings plucked over and over
    function mandolin(t, note, seconds, vel) {
      const f = hz(note);
      const each = STEP / 2.5;
      const count = Math.max(1, Math.round(seconds / each));
      for (let k = 0; k < count; k += 1) {
        const at = t + k * each + (rand() - 0.5) * 0.006;
        const v = vel * (0.7 + 0.3 * Math.sin((Math.PI * (k + 0.5)) / count)) * (k % 2 ? 0.8 : 1);
        for (const d of [0.9985, 1.0015]) { pluck(at, f * d, v * 0.5, 0.42, MANDOLIN, 0, 'triangle', 0.002); pluck(at, f * 2 * d, v * 0.26, 0.2, MANDOLIN, 0, 'sawtooth', 0.002); }
      }
    }
    // ---- the water against the quays: slow bands of noise, a slap now and then
    function lapping(t0, t1, vel) {
      for (const [f, q, share, pan, slow] of [[420, 0.7, 1, -0.4, 0.31], [1200, 0.9, 0.5, 0.35, 0.43]]) {
        const g = gain(0);
        for (let t = t0; t <= t1; t += 0.25) g.gain.linearRampToValueAtTime(vel * share * (0.55 + 0.45 * Math.sin(t * Math.PI * 2 * slow + f)) * Math.min(1, (t - t0) / 0.6 + 0.05) * Math.min(1, (t1 - t) / 0.8), Math.max(t, t0 + 0.001));
        noiseAt(t0, t1 - t0 + 0.05, biquad('bandpass', f, q), g, panner(pan), WATER);
      }
      for (let t = t0 + 0.3; t < t1 - 0.4; t += 0.4 + rand() * 0.7) hiss(t, 500 + 300 * rand(), 900 + 500 * rand(), 0.16, vel * 0.22, { q: 0.8, rise: 0.04 });
    }
    // ---- the city's own sounds, as CitySounds makes them
    function towerBell(t, vel) {
      for (const [ratio, level, long] of [[0.5, 0.5, 1.6], [1, 1, 1.1], [1.19, 0.62, 0.9], [1.5, 0.42, 0.7], [2, 0.6, 0.6], [2.52, 0.26, 0.4], [3.01, 0.18, 0.28], [4.1, 0.1, 0.18]]) tone(t, 233.08 * ratio, 233.08 * ratio, 3.2 * long, vel * level, 'sine', BELLS);
    }
    function ding(t, vel) { for (const [ratio, level, long] of [[1, 1, 1], [2.76, 0.5, 0.5], [5.4, 0.22, 0.25]]) tone(t, 1174.7 * ratio, 1174.7 * ratio, 0.5 * long, vel * level, 'sine', BELLS); }
    function siren(t, vel) {
      ['G4', 'A4', 'Bb4', 'D5'].forEach((note, k) => { for (const d of [0.997, 1.003]) tone(t + k * 0.42, hz(note) * 0.95 * d, hz(note) * d, 0.62, vel, 'triangle', FX); });
    }
    function gull(t, vel, pan) {
      const p = panner(pan); p.connect(FX);
      for (let k = 0; k < 3; k += 1) { tone(t + k * 0.28, 940, 1390, 0.1, vel, 'sawtooth', p); tone(t + k * 0.28 + 0.1, 1390, 850, 0.15, vel, 'sawtooth', p); }
    }
    function motor(t0, t1, vel) {
      const beat = ctx.createOscillator(); beat.type = 'sawtooth';
      beat.frequency.setValueAtTime(15, t0); beat.frequency.linearRampToValueAtTime(33, t0 + 1.4); beat.frequency.setValueAtTime(33, t1 - 0.8); beat.frequency.linearRampToValueAtTime(20, t1);
      const pulse = gain(0.5); chain(beat, gain(0.5), pulse.gain);
      const g = gain(0); g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vel, t0 + 0.5); g.gain.setValueAtTime(vel, t1 - 0.5); g.gain.linearRampToValueAtTime(0, t1);
      noiseAt(t0, t1 - t0 + 0.05, biquad('lowpass', 460, 1.1), biquad('highpass', 60, 0.7), pulse, g, panner(-0.15), FX);
      beat.start(t0); beat.stop(t1 + 0.05);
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

    // ------------------------------------------------------------------ the arrangement
    const chordOf = (bar) => CHORDS[WALTZ[bar]];
    /** The left hand: the bass on one, the chord on two and three, two a hair early. */
    function oom(bar, { low = 0.6, chord = 0.3, root = 0 } = {}) {
      const { bass: [one, other], notes } = chordOf(bar);
      bass(W(bar), (bar + root) % 2 ? other : one, 3, low);
      for (const step of [2, 4]) for (const note of notes) reed(W(bar, step) - (step === 2 ? 0.014 : 0), note, STEP * 0.95, chord, CHORD, { cents: [-7, 0, 8], bright: 2200, swell: 0.05 });
    }
    function brushes(bar, level = 1) {
      kick(W(bar), 0.62 * level);
      for (const step of [2, 4]) brush(W(bar, step) - (step === 2 ? 0.014 : 0), (step === 2 ? 0.34 : 0.28) * level);
      for (let step = 1; step < 6; step += 2) shaker(W(bar, step), 0.06 * level);
    }
    function tune(bar, vel, { up = 0, third = false } = {}) {
      for (const [step, note, long] of TUNE[bar] ?? []) {
        // A grace note into the first of a bar, as musette players put one.
        if (step === 0 && long >= 2 && vel > 0.4) reed(W(bar) - 0.05, raise(note, up + 2), 0.045, vel * 0.5);
        reed(W(bar, step), raise(note, up), long * STEP * 0.94, vel);
        if (third) {
          // Below it, the note of the chord nearest a third or so away.
          const under = chordOf(bar).notes.flatMap((n) => [n, raise(n, 12)]).filter((n) => midi(n) < midi(note) - 2).sort((a, b) => midi(b) - midi(a))[0];
          if (under) reed(W(bar, step), under, long * STEP * 0.92, vel * 0.5, REED, { bright: 2600 });
        }
      }
    }

    // The water under all of it, louder at both ends and at the high water; a gull.
    lapping(0, 10.4, 0.5);
    lapping(17.6, 24.2, 0.45);
    lapping(26.5, 29.7, 0.4);
    gull(0.28, 0.045, 0.5);

    // 1: the city put down: the tower's bell. The bass and the chords come in under it, and the tune, quietly.
    towerBell(PLACED, 0.3);
    boom(PLACED, 0.2);
    pad(PLACED, ['G3', 'D4', 'G4', 'Bb4'], 2.6, 0.09);
    for (let bar = 2; bar <= 5; bar += 1) { oom(bar, { low: 0.42 + 0.03 * bar, chord: 0.17 + 0.015 * bar }); tune(bar, 0.26 + 0.02 * bar); }
    mandolin(W(4), 'D5', 1, 0.16); mandolin(W(5), 'G5', 1, 0.2);
    for (let bar = 4; bar <= 5; bar += 1) for (const step of [2, 4]) brush(W(bar, step), 0.14);

    // 6-7: the siren's notes climbing over D7, the water rising with it.
    siren(SIREN, 0.17);
    oom(6, { low: 0.5, chord: 0.22 }); oom(7, { low: 0.5, chord: 0.24 });
    hiss(SIREN + 0.3, 380, 1500, 1.6, 0.4, { q: 0.6, rise: 0.9 });
    mandolin(W(7), 'A5', 1, 0.2);

    // 8-9: the bridge's bell, quick and bright; a roll that swells towards the downbeat.
    for (let t = RINGS[0]; t < RINGS[1] - 0.05; t += STEP * 1.5) ding(t, 0.13);
    reed(W(8), 'Eb3', 0.96, 0.3, CHORD, { bright: 1800 }); reed(W(9), 'D3', 0.96, 0.34, CHORD, { bright: 1800 });
    bass(W(8), 'Eb2', 5, 0.55); bass(W(9), 'D2', 5, 0.6);
    for (let k = 0; k < 24; k += 1) snare(W(8) + k * (2 / 24), 0.03 + 0.2 * (k / 24) ** 1.6);
    ['D5', 'F#5', 'A5', 'C6'].forEach((note, k) => reed(W(9, 2 + k), note, STEP * 0.9, 0.3 + 0.04 * k));
    riser(W(8, 3), RISES, 0.22);

    // 10-17: the leaves begin to rise: a crash, a boom, the whole band and the tune, a second voice below it.
    crash(RISES, 0.5); boom(RISES, 0.5);
    for (let bar = 10; bar <= 17; bar += 1) { oom(bar, { low: 0.72, chord: 0.36, root: bar === 14 ? 0 : 0 }); brushes(bar); tune(bar, 0.6, { third: true }); }
    [[10, 'G5'], [12, 'C6'], [14, 'D6'], [15, 'Eb6'], [16, 'C6'], [17, 'A5']].forEach(([bar, note]) => mandolin(W(bar), note, 1, 0.24));
    // The leaves up (13.8 s): they come to rest.
    tone(13.8, 92, 52, 0.34, 0.5); hiss(13.8, 380, 160, 0.2, 0.3, { q: 0.7 });
    // 14-17: the launch's motor under it.
    motor(LAUNCH, NIGHT, 0.5);
    hiss(LAUNCH + 0.2, 500, 2400, 1.1, 0.24, { q: 0.6, rise: 0.4 });

    // 18-21: night: the band falls away; the accordion an octave down, the mandolin above it, a bell for each lamp.
    crash(NIGHT, 0.16);
    for (let bar = 18; bar <= 21; bar += 1) {
      const { bass: [one], notes } = chordOf(bar);
      bass(W(bar), one, 5, 0.42);
      for (const note of notes) reed(W(bar), raise(note, -12), 0.94, 0.12, CHORD, { bright: 1500, swell: 0.4 });
      tune(bar, 0.34, { up: -12 });
      for (const [step, note, long] of TUNE[bar]) mandolin(W(bar, step), note, long * STEP * 0.95, 0.2);
    }
    ['G6', 'Bb6', 'D7', 'C7', 'Eb7', 'A6', 'F6', 'Bb6'].forEach((note, k) => bell(NIGHT + 0.25 + k * 0.5, note, 0.075, 1.6, -0.6 + 0.17 * k));

    // 22-23: the build: running eighths, the brushes and a roll.
    for (let bar = 22; bar <= 23; bar += 1) { oom(bar, { low: 0.62, chord: 0.3 }); brushes(bar, 0.85); tune(bar, 0.5 + 0.06 * (bar - 22)); }
    for (let k = 0; k < 18; k += 1) snare(W(23) - 0.5 + k * (1.5 / 18), 0.04 + 0.2 * (k / 18) ** 1.5);
    riser(W(22), ARRIVAL, 0.28);

    // 24: the arrival, in B flat: the tower's bell and the bridges' ringing over the last of the waltz.
    crash(ARRIVAL, 0.5); boom(ARRIVAL, 0.5); kick(ARRIVAL, 0.9);
    towerBell(ARRIVAL, 0.32); towerBell(ARRIVAL + 2, 0.18);
    for (let bar = 24; bar <= 25; bar += 1) { oom(bar, { low: 0.66, chord: 0.32 }); brushes(bar, 0.8); tune(bar, 0.56, { third: true }); }
    tune(26, 0.42, { third: true });
    for (const note of ['Bb3', 'D4', 'F4']) reed(W(26), note, 1.5, 0.2, CHORD, { bright: 2000, swell: 0.3 });
    bass(W(26), 'Bb1', 10, 0.6);
    ['D6', 'F6', 'Bb6', 'D7', 'F7'].forEach((note, k) => bell(ARRIVAL + k * STEP, note, 0.2 - 0.02 * k, 2, -0.4 + 0.2 * k));
    [0, 2, 4, 6, 8].forEach((step) => ding(W(26, step), 0.06));
    gull(27.9, 0.03, -0.5);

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
      version, seconds: p.seconds, bars: p.bars, bpm: BPM, barSeconds: 12 * STEP, arrival: T(13),
      sections: p.sections.map(({ name, from, to, start, end }) => ({ name, bars: [from, to], start, end })),
      chords: WALTZ.map((c, i) => ({ bar: Math.floor(i / 2) + 1, time: W(i), chord: CHORDS[c].name })),
      hits: HITS,
    };
  }

  window.QUAR = { render, readChunk, meta, SR, STEP };
})();
