/* The bees' theme: the composition and its synthesis, for the 30 s video of
 * Bees in your wall.
 *
 * Runs in a page, as synth.js and the games' themes do, and answers to the
 * same calls: window.QUAR.render(30) renders it in an OfflineAudioContext
 * (48 kHz, stereo) and keeps the result for window.QUAR.readChunk();
 * window.QUAR.meta(30) says where its bars, sections and hits fall.
 * Everything is made here from oscillators and noise computed in code (the
 * pizzicato by Karplus and Strong's plucked string, worked out sample by
 * sample); all randomness comes from seeded generators.
 *
 * A warm summer's theme: 120 beats a minute in 4/4 (a sixteenth is 0.125 s;
 * a bar 2 s, so that the video's shots start on bar lines), in C with a flat
 * seventh, so that the page's own sounds sit in it. The colony's hum is the
 * pad (the page's hum, a few sawtooth voices drifting against each other
 * with a breath of noise at the wings' pitch, here tuned to the chord); the
 * page's chime for finding the queen runs C6, E6, G6, C7 (BeeSounds in
 * quar-bees.js); the queen's piping is a long toot rising to B flat and short
 * toots on it, as the page's rises to 470 Hz. Pizzicato strings, a clarinet,
 * a glockenspiel, an upright bass plucked, and a kit of brushes, a soft kick,
 * a shaker and a woodblock. Fifteen bars:
 *
 *   1     the outline on the wall; opened on the third beat (1.0 s): plaster
 *         crunching and crumbs falling, the hum swelling in from the hole
 *   2-3   the pizzicato's busy motif over the hum
 *   4     inside: the motif again, a forager's buzz flying out past the
 *         camera (6.2 s), left to right, her pitch bent as she passes
 *   5     the search: the woodblock ticking like a clock over B flat, the
 *         pizzicato climbing, the queen piping (8.25 s), a riser
 *   6     found on the downbeat (10 s): the page's chime, a crash, a boom;
 *         the beat comes in
 *   7-10  the tune on the clarinet and the glockenspiel; a drone tapped on
 *         bar 7's second beat (12.5 s): the page's tick and his deep buzz;
 *         foragers flying out past the camera through bars 9 and 10
 *   11    the kit drops out (QUAR's own demos come in)
 *   12    the build: the pizzicato running up, the riser
 *   13-15 the arrival on the downbeat (24 s, the end card): the chime as a
 *         fanfare, the hum resolving, a last bee flying off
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
  // Each chord: its bass walk, the pizzicato's chord, and the hum's three voices.
  const CHORDS = {
    C: { name: 'C', bass: ['C2', 'G2', 'E2', 'G2'], pizz: ['C4', 'E4', 'G4'], hum: ['C3', 'G3', 'C4'] },
    C7: { name: 'C7', bass: ['C2', 'G2', 'Bb2', 'G2'], pizz: ['E4', 'G4', 'Bb4'], hum: ['C3', 'G3', 'Bb3'] },
    F: { name: 'F/C', bass: ['F1', 'C2', 'A1', 'C2'], pizz: ['F4', 'A4', 'C5'], hum: ['C3', 'F3', 'A3'] },
    Bb: { name: 'Bb', bass: ['Bb1', 'F2', 'D2', 'F2'], pizz: ['F4', 'Bb4', 'D5'], hum: ['Bb2', 'F3', 'D4'] },
    Am: { name: 'Am7', bass: ['A1', 'E2', 'G2', 'E2'], pizz: ['E4', 'G4', 'C5'], hum: ['A2', 'E3', 'C4'] },
    G: { name: 'G7', bass: ['G1', 'D2', 'F2', 'D2'], pizz: ['F4', 'B4', 'D5'], hum: ['G2', 'D3', 'B3'] },
  };
  const PROGRESSION = ['C', 'C', 'F', 'C7', 'Bb', 'C', 'Am', 'F', 'C', 'G', 'F', 'G', 'C', 'C', 'C'];

  // The pizzicato's busy motif, bars 2, 3, 4 and 11: [step, note].
  const MOTIF = [[0, 'C5'], [1, 'E5'], [2, 'G5'], [3, 'E5'], [4, 'F5'], [6, 'E5'], [7, 'D5'], [8, 'C5'], [10, 'G4'], [11, 'A4'], [12, 'B4'], [14, 'D5']];
  const MOTIF_F = [[0, 'C5'], [1, 'F5'], [2, 'A5'], [3, 'F5'], [4, 'G5'], [6, 'F5'], [7, 'E5'], [8, 'D5'], [10, 'A4'], [11, 'B4'], [12, 'C5'], [14, 'E5']];
  const MOTIF_C7 = [[0, 'C5'], [1, 'E5'], [2, 'G5'], [3, 'Bb5'], [4, 'A5'], [6, 'G5'], [7, 'E5'], [8, 'C5'], [10, 'Bb4'], [11, 'C5'], [12, 'D5'], [14, 'E5']];
  // The tune, a pickup in bar 6 and bars 7 to 10: [step, note, sixteenths].
  // A bee's chromatic hop up into the long notes, and a slide down in bar 9.
  const TUNE = [
    [[12, 'G4', 1], [13, 'A4', 1], [14, 'B4', 2]],
    [[0, 'C5', 3], [3, 'B4', 1], [4, 'C5', 1], [5, 'C#5', 1], [6, 'D5', 2], [8, 'E5', 4], [12, 'C5', 2], [14, 'A4', 2]],
    [[0, 'F5', 3], [3, 'E5', 1], [4, 'F5', 1], [5, 'F#5', 1], [6, 'G5', 2], [8, 'A5', 4], [12, 'F5', 2], [14, 'C5', 2]],
    [[0, 'E5', 2], [2, 'G5', 2], [4, 'C6', 4], [8, 'B5', 1], [9, 'Bb5', 1], [10, 'A5', 1], [11, 'Ab5', 1], [12, 'G5', 4]],
    [[0, 'F5', 2], [2, 'E5', 2], [4, 'D5', 2], [6, 'B4', 2], [8, 'G4', 2], [10, 'B4', 2], [12, 'D5', 2], [14, 'F5', 2]],
  ];
  // The page's own chime for finding the queen (BeeSounds.play('found')).
  const CHIME = [1046.5, 1318.5, 1568, 2093];

  // When things happen in the shots (see edit.mjs's bees cut).
  const OPENED = T(1, 8);               // 1.0 s: the wall opened
  const FORAGER = 6.2;                  // a forager out past the camera, inside the hole's shot
  const SEARCH = T(5);                  // 8 s: the search's clock running
  const PIPING = T(5, 2);               // 8.25 s: the queen piping, the search's clue
  const FOUND = T(6);                   // 10 s: the queen tapped
  const DRONE = T(7, 4);                // 12.5 s: a drone tapped
  const OUT = [16.3, 16.9, 17.5, 18.1, 18.7];   // foragers out past the camera (bees-out's take-offs, a moment later)
  const LAST = T(14, 8);                // 27 s: a last bee flying off

  const SECTIONS = [
    { name: 'the wall opened', from: 1, to: 1 },
    { name: 'the motif', from: 2, to: 3 },
    { name: 'inside', from: 4, to: 4 },
    { name: 'the search', from: 5, to: 5 },
    { name: 'found', from: 6, to: 6 },
    { name: 'the tune', from: 7, to: 10 },
    { name: 'drop', from: 11, to: 11 },
    { name: 'build', from: 12, to: 12 },
    { name: 'arrival', from: 13, to: 15 },
  ];
  const HITS = [
    { time: OPENED, what: 'the wall opened: plaster crunching, crumbs falling, the hum swelling in' },
    { time: FORAGER, what: "a forager's buzz flying out past the camera" },
    { time: SEARCH, what: 'the search: the woodblock ticking like a clock' },
    { time: PIPING, what: 'the queen piping' },
    { time: FOUND, what: "the queen tapped: the page's chime, a crash, a boom; the beat comes in" },
    { time: DRONE, what: "a drone tapped: the page's tick and his deep buzz" },
    { time: OUT[0], what: 'foragers flying out past the camera, one after another' },
    { time: T(11), what: 'the kit drops out' },
    { time: T(13), what: 'the arrival on the downbeat (the end card): the chime as a fanfare' },
    { time: LAST, what: 'a last bee flying off' },
    { time: 29.92, what: 'silence' },
  ];

  function plan(version) {
    if (version !== 30) throw new Error("The bees' theme has one length: 30 s");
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

    // ---- noise, for the kit, the plaster and the wings' breath
    const noise = ctx.createBuffer(2, 4 * SR, SR);
    for (let ch = 0; ch < 2; ch++) {
      const r = seeded(8300 + ch);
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

    // ---- the bus: a warm wooden room, a little echo, no rumble, gentle glue
    const bus = gain(1);
    const hp = biquad('highpass', 32, 0.7);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 8; comp.ratio.value = 2.5; comp.attack.value = 0.012; comp.release.value = 0.2;
    chain(bus, hp, comp, ctx.destination);

    // A warm room: decaying stereo noise, about 1.6 s, darker than Feltway's.
    const ir = ctx.createBuffer(2, Math.round(1.9 * SR), SR);
    for (let ch = 0; ch < 2; ch++) {
      const r = seeded(5100 + ch * 31);
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / SR;
        const a = 1 - Math.exp(-2 * Math.PI * (2200 + 5000 * Math.exp(-t / 0.35)) / SR);
        lp += a * ((r() * 2 - 1) - lp);
        d[i] = lp * Math.exp(-6.9 * t / 1.6) * Math.min(1, t / 0.008) * 0.3;
      }
    }
    const reverb = gain(1);
    const conv = ctx.createConvolver(); conv.normalize = true; conv.buffer = ir;
    chain(reverb, biquad('highpass', 200, 0.7), conv, gain(dB(-5)), bus);
    const echo = gain(1);
    const dl = ctx.createDelay(1); dl.delayTime.value = 3 * STEP;
    const dr = ctx.createDelay(1); dr.delayTime.value = 3 * STEP;
    const back = gain(0.3);
    const merge = ctx.createChannelMerger(2);
    chain(echo, biquad('highpass', 600, 0.7), biquad('lowpass', 5000, 0.6), dl);
    dl.connect(merge, 0, 0); dl.connect(dr); dr.connect(merge, 0, 1); dr.connect(back); back.connect(dl);
    chain(merge, gain(dB(-11)), bus);
    const out = (level, pan = 0, toRoom = 0, toEcho = 0) => {
      const g = gain(dB(level));
      chain(g, panner(pan), bus);
      if (toRoom) g.connect(gain(toRoom)).connect(reverb);
      if (toEcho) g.connect(gain(toEcho)).connect(echo);
      return g;
    };

    const PIZZ = out(-7, 0, 0.3, 0.1);
    const REED = out(-14, 0.05, 0.3, 0.2);
    const GLOCK = out(-15, 0, 0.4, 0.25);
    const BASS = out(-6);
    const HUM = out(-11, 0, 0.25);
    const BUZZ = out(-9, 0, 0.15);
    const PIPE = out(-12, 0.1, 0.4, 0.15);
    const KIT = out(-11, 0, 0.12);
    const FX = out(-10, 0, 0.25);
    const BRIGHT = out(-18, 0, 0.4);

    // ---- a plucked string, by Karplus and Strong: a burst of noise round a delay line
    // that loses its highs each time round. Worked out once a note and kept.
    const plucked = new Map();
    function string(f, seconds, bright) {
      const key = `${f.toFixed(2)}:${seconds}:${bright}`;
      if (plucked.has(key)) return plucked.get(key);
      const r = seeded(Math.round(f * 100) + 17);
      const n = Math.round(seconds * SR);
      const period = SR / f;
      const whole = Math.floor(period);
      const frac = period - whole;
      const line = new Float32Array(whole + 2);
      let lp = 0;
      for (let i = 0; i < line.length; i++) {             // the pluck: noise, softened by how bright it is
        lp += bright * ((r() * 2 - 1) - lp);
        line[i] = lp;
      }
      const buf = ctx.createBuffer(1, n, SR);
      const d = buf.getChannelData(0);
      const loss = Math.pow(0.5, 1 / (f * 0.22));        // half its energy in 0.22 s whatever the note: pizzicato dies quickly
      let at = 0;
      for (let i = 0; i < n; i++) {
        const a = line[at % line.length];
        const b = line[(at + 1) % line.length];
        const y = a + (b - a) * frac;
        d[i] = y;
        line[at % line.length] = 0.5 * (a + b) * loss;
        at += 1;
      }
      let peak = 0;
      for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(d[i]));
      for (let i = 0; i < n; i++) d[i] /= peak || 1;
      plucked.set(key, buf);
      return buf;
    }
    function pizz(t, note, vel, pan = 0, { seconds = 0.6, bright = 0.55, bus = PIZZ } = {}) {
      const f = typeof note === 'number' ? note : hz(note);
      const src = ctx.createBufferSource();
      src.buffer = string(f, seconds, bright);
      const body = biquad('peaking', 420, 1.2, 4);         // the body of the instrument
      const g = gain(vel);
      chain(src, body, biquad('lowpass', 6000, 0.6), g, panner(pan), bus);
      src.start(t);
    }

    // ---- a clarinet: a square wave's odd harmonics, a reed's breath, vibrato once held
    function reed(t, note, sixteenths, vel, pan = 0.05) {
      const f = hz(note), len = sixteenths * STEP;
      const o = ctx.createOscillator(); o.type = 'square';
      o.frequency.setValueAtTime(f * 0.985, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.035);
      const vib = ctx.createOscillator(); vib.frequency.value = 5.2;
      const vg = gain(0); vg.gain.setValueAtTime(0, t + 0.12); vg.gain.linearRampToValueAtTime(f * 0.008, t + Math.min(0.6, len));
      vib.connect(vg); vg.connect(o.frequency);
      const lp = biquad('lowpass', f * 3.2, 0.9);
      lp.frequency.setValueAtTime(f * 2, t); lp.frequency.linearRampToValueAtTime(f * 3.6, t + 0.05); lp.frequency.setTargetAtTime(f * 3, t + 0.05, 0.2);
      const g = gain(0);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vel, t + 0.025);
      g.gain.setValueAtTime(vel * 0.88, t + Math.max(0.03, len - 0.05));
      g.gain.linearRampToValueAtTime(0, t + len + 0.03);
      chain(o, lp, g, panner(pan), REED);
      o.start(t); vib.start(t); o.stop(t + len + 0.1); vib.stop(t + len + 0.1);
      const bg = gain(0); bg.gain.setValueAtTime(0, t); bg.gain.linearRampToValueAtTime(vel * 0.08, t + 0.02); bg.gain.setTargetAtTime(vel * 0.025, t + 0.03, 0.06); bg.gain.linearRampToValueAtTime(0, t + len + 0.03);
      noiseAt(t, len + 0.1, biquad('bandpass', f * 2.5, 2.5), bg, panner(pan), REED);
    }

    // ---- a glockenspiel: partials at 1, 2.76 and 5.4, the higher dying sooner
    function glock(t, note, vel, seconds = 1.4, pan = 0) {
      const f = typeof note === 'number' ? note : hz(note);
      const p = panner(pan); p.connect(GLOCK);
      for (const [ratio, share, die] of [[1, 1, 1], [2.76, 0.35, 0.4], [5.4, 0.15, 0.22]]) {
        if (f * ratio > 16000) continue;
        const o = ctx.createOscillator(); o.frequency.value = f * ratio;
        const g = gain(0);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(vel * share, t + 0.002);
        g.gain.setTargetAtTime(0, t + 0.002, seconds * die / 4.5);
        chain(o, g, p);
        o.start(t); o.stop(t + seconds * die + 0.1);
      }
    }

    // ---- the upright bass: plucked, round
    function bass(t, note, sixteenths, vel) {
      const f = hz(note), len = sixteenths * STEP;
      const s = ctx.createOscillator(); s.frequency.value = f;
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
      const lp = biquad('lowpass', 900, 0.9);
      lp.frequency.setValueAtTime(1700, t); lp.frequency.setTargetAtTime(480, t, 0.08);
      const g = gain(0);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vel, t + 0.008);
      g.gain.setTargetAtTime(vel * 0.45, t + 0.008, 0.12);
      g.gain.setTargetAtTime(0, t + len - 0.03, 0.05);
      const og = gain(0.5);
      s.connect(g); o.connect(lp); lp.connect(og); og.connect(g); g.connect(BASS);
      s.start(t); o.start(t); s.stop(t + len + 0.4); o.stop(t + len + 0.4);
    }

    // ---- the colony's hum, as the page makes it, its voices tuned to the chord and moved with it
    const humVoices = [];
    function hum(from, to) {
      const level = gain(0);
      level.gain.setValueAtTime(0.0001, from);
      level.gain.exponentialRampToValueAtTime(1, from + 1.6);      // the page swells it in over 1.6 s
      const swell = ctx.createOscillator(); swell.frequency.value = 0.21;
      const swellDepth = gain(0.16);
      swell.connect(swellDepth).connect(level.gain);
      swell.start(from); swell.stop(to + 0.1);
      const tone = biquad('lowpass', 950, 0.6);
      chain(tone, level, HUM);
      const shares = [0.05, 0.06, 0.055];
      for (let v = 0; v < 3; v++) {
        for (const [detune, pan] of [[-7, -0.35], [6, 0.35]]) {
          const o = ctx.createOscillator(); o.type = 'sawtooth';
          o.detune.value = detune;
          const drift = ctx.createOscillator(); drift.frequency.value = 0.07 + rand() * 0.25;
          const depth = gain(3 + rand() * 3);
          drift.connect(depth).connect(o.frequency);
          const g = gain(shares[v]);
          chain(o, g, panner(pan), tone);
          o.start(from); drift.start(from); o.stop(to + 0.1); drift.stop(to + 0.1);
          humVoices.push({ o, v });
        }
      }
      // A breath of noise at the wings' pitch and its octave (the page's 240 and 490 Hz).
      for (const [f, q, share] of [[240, 1.6, 0.5], [490, 2.2, 0.16]]) {
        noiseAt(from, to - from + 0.1, biquad('bandpass', f, q), gain(share), level);
      }
      return level;
    }
    function humChord(t, chord) {
      for (const { o, v } of humVoices) o.frequency.setTargetAtTime(hz(chord.hum[v]), t, 0.08);
    }

    // ---- a bee flying past: the page's buzz (a sawtooth, a triangle an octave up, a flutter),
    // carried across from one side to the other, her pitch bent as she comes and goes
    function buzz(t, seconds, { pitch = 232, from = -0.9, to = 0.9, level = 0.5, drone = false } = {}) {
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      const over = ctx.createOscillator(); over.type = 'triangle';
      const bendUp = pitch * 1.14, bendDown = pitch * 0.88;
      for (const [osc, ratio] of [[o, 1], [over, 2.01]]) {
        osc.frequency.setValueAtTime(bendUp * ratio, t);
        osc.frequency.setTargetAtTime(pitch * ratio, t + seconds * 0.3, seconds * 0.08);
        osc.frequency.setTargetAtTime(bendDown * ratio, t + seconds * 0.5, seconds * 0.1);
      }
      const og = gain(0.3);
      const tone = biquad('lowpass', drone ? 1500 : 2300, 0.7);
      const g = gain(0);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(level, t + seconds * 0.5);
      g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
      const flutter = ctx.createOscillator(); flutter.frequency.value = 7 + rand() * 5;
      const fg = gain(level * (drone ? 0.08 : 0.06) * 4);
      flutter.connect(fg).connect(g.gain);
      const pan = panner(from);
      pan.pan.setValueAtTime(from, t); pan.pan.linearRampToValueAtTime(to, t + seconds);
      o.connect(tone); over.connect(og).connect(tone);
      chain(tone, g, pan, BUZZ);
      for (const n of [o, over, flutter]) { n.start(t); n.stop(t + seconds + 0.1); }
    }

    // ---- the queen's piping, as the page pipes: a long toot rising, then short ones on one note
    function piping(t, toots, vel = 1) {
      const muffle = biquad('lowpass', 1800, 0.7);
      muffle.connect(PIPE);
      const toot = (start, length, from, to) => {
        for (const [ratio, type, level] of [[1, 'triangle', 0.3], [2, 'sine', 0.09], [3, 'sine', 0.04]]) {
          const o = ctx.createOscillator(); o.type = type;
          o.frequency.setValueAtTime(from * ratio, start);
          o.frequency.linearRampToValueAtTime(to * ratio, start + length);
          const vib = ctx.createOscillator(); vib.frequency.value = 9;
          const depth = gain(6 * ratio);
          vib.connect(depth).connect(o.frequency);
          const g = gain(0);
          g.gain.setValueAtTime(0.0001, start);
          g.gain.exponentialRampToValueAtTime(level * vel, start + 0.04);
          g.gain.setValueAtTime(level * vel, start + length - 0.06);
          g.gain.exponentialRampToValueAtTime(0.0001, start + length);
          chain(o, g, muffle);
          o.start(start); vib.start(start); o.stop(start + length + 0.05); vib.stop(start + length + 0.05);
        }
      };
      toot(t, 1.0, hz('G#4'), hz('Bb4'));
      for (let i = 0; i < toots; i++) toot(t + 1.12 + i * 0.34, 0.22, hz('Bb4'), hz('Bb4') * 1.01);
    }

    // ---- the page's own short sounds
    function chime(t, vel = 1, octave = 1) {             // the queen found
      CHIME.forEach((f, i) => {
        const o = ctx.createOscillator(); o.frequency.value = f * octave;
        const g = gain(0);
        const at = t + i * 0.09;
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(0.22 * vel, at + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, at + 1.3);
        chain(o, g, panner(-0.3 + 0.2 * i), GLOCK);
        o.start(at); o.stop(at + 1.4);
      });
    }
    function tick(t, vel = 1) {                          // a bee or a cell tapped
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(1400, t); o.frequency.exponentialRampToValueAtTime(900, t + 0.06);
      const g = gain(0); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5 * vel, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      chain(o, g, FX); o.start(t); o.stop(t + 0.12);
    }
    function crumble(t) {                                // plaster breaking away, crumbs falling
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(55, t + 0.15);
      const og = gain(0); og.gain.setValueAtTime(0.7, t); og.gain.setTargetAtTime(0, t + 0.01, 0.06);
      chain(o, og, FX); o.start(t); o.stop(t + 0.5);
      for (let i = 0; i < 5; i++) {
        const at = t + i * 0.025 + rand() * 0.01;
        const g = gain(0); g.gain.setValueAtTime(0.5 - i * 0.07, at); g.gain.setTargetAtTime(0, at, 0.03);
        noiseAt(at, 0.2, biquad('bandpass', 900 + rand() * 1600, 1.1), g, panner((rand() - 0.5) * 0.4), FX);
      }
      for (let i = 0; i < 16; i++) {                     // crumbs, bouncing down the wall
        const at = t + 0.12 + i * 0.04 + rand() * 0.05;
        const g = gain(0); g.gain.setValueAtTime(0.16 * (1 - i / 18), at); g.gain.setTargetAtTime(0, at, 0.006);
        noiseAt(at, 0.05, biquad('bandpass', 2600 + rand() * 3500, 2.2), g, panner((rand() - 0.5) * 0.8), FX);
      }
    }

    // ---- the kit: a soft kick, brushes, a shaker, a woodblock
    function kick(t, vel) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(115, t); o.frequency.exponentialRampToValueAtTime(46, t + 0.09);
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.004); g.gain.setTargetAtTime(0, t + 0.02, 0.09);
      chain(o, g, KIT); o.start(t); o.stop(t + 0.6);
    }
    function brush(t, vel, swish = false) {
      const g = gain(0);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vel, t + (swish ? 0.06 : 0.004));
      g.gain.setTargetAtTime(0, t + (swish ? 0.06 : 0.004), swish ? 0.08 : 0.05);
      noiseAt(t, 0.4, biquad('bandpass', swish ? 3800 : 2400, 0.7), biquad('highpass', 900, 0.7), g, panner(-0.12), KIT);
    }
    function shaker(t, vel, pan = 0.35) {
      const g = gain(0); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.012); g.gain.setTargetAtTime(0, t + 0.012, 0.025);
      noiseAt(t, 0.12, biquad('highpass', 5500, 0.7), biquad('lowpass', 11000, 0.6), g, panner(pan), KIT);
    }
    function block(t, vel, high = true) {                // a woodblock: the search's clock
      const f = high ? 1180 : 880;
      for (const [ratio, share] of [[1, 1], [2.3, 0.35]]) {
        const o = ctx.createOscillator(); o.frequency.value = f * ratio;
        const g = gain(0); g.gain.setValueAtTime(vel * share, t); g.gain.setTargetAtTime(0, t, 0.018);
        chain(o, g, panner(0.25), KIT); o.start(t); o.stop(t + 0.15);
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
    // The pizzicato's off-beat chords and the walking bass, a bar.
    function groove(bar, { pizzVel = 0.32, bassVel = 0.55, walk = true } = {}) {
      const chord = chordOf(bar);
      for (const s of [2, 6, 10, 14]) chord.pizz.forEach((note, i) => pizz(T(bar, s) + i * 0.008, note, pizzVel * (s === 6 || s === 14 ? 1 : 0.8), -0.4 + 0.12 * i, { seconds: 0.4, bright: 0.45 }));
      if (walk) chord.bass.forEach((note, i) => bass(T(bar, i * 4), note, 3.5, bassVel * (i % 2 ? 0.85 : 1)));
    }
    function kit(bar, { level = 1 } = {}) {
      for (const s of [0, 8]) kick(T(bar, s), 0.7 * level);
      kick(T(bar, 11), 0.3 * level);
      for (const s of [4, 12]) brush(T(bar, s), 0.4 * level);
      for (const s of [6, 14]) brush(T(bar, s) - 0.04, 0.12 * level, true);
      for (let s = 0; s < 16; s++) shaker(T(bar, s), (s % 2 ? 0.07 : 0.13) * level, 0.35 - (s % 2) * 0.2);
    }
    const motif = (bar, notes, vel = 0.5) => notes.forEach(([s, note]) => pizz(T(bar, s), note, vel * (s % 4 === 0 ? 1 : 0.8), (rand() - 0.5) * 0.5));

    // The hum, from the opening to the end, tuned to each bar's chord.
    const humLevel = hum(OPENED, 30);
    for (let bar = 1; bar <= 15; bar++) humChord(T(bar), chordOf(bar));
    humLevel.gain.setValueAtTime(1, T(10, 15));          // softer under the tune's last bar and the drop, back for the arrival
    humLevel.gain.linearRampToValueAtTime(0.6, T(11));
    humLevel.gain.setValueAtTime(0.6, T(12));
    humLevel.gain.linearRampToValueAtTime(1, T(13));
    humLevel.gain.setValueAtTime(1, 28.4);
    humLevel.gain.exponentialRampToValueAtTime(0.0001, 29.85);

    // 1: two plucks, then the wall opened on the third beat: plaster crunching, crumbs falling, the hum swelling in.
    pizz(T(1, 4), 'G4', 0.35, -0.2);
    pizz(T(1, 6), 'C5', 0.4, 0.2);
    crumble(OPENED);
    glock(OPENED + 0.35, 'G5', 0.2, 1.6, 0.25);
    glock(OPENED + 0.5, 'C6', 0.24, 2, -0.2);
    bass(T(1, 12), 'G1', 3.5, 0.4);

    // 2-3: the pizzicato's busy motif over the hum, the bass walking, a light shaker.
    motif(2, MOTIF);
    motif(3, MOTIF_F);
    for (const bar of [2, 3]) {
      chordOf(bar).bass.forEach((note, i) => bass(T(bar, i * 4), note, 3.5, 0.5 * (i % 2 ? 0.85 : 1)));
      for (let s = 0; s < 16; s++) shaker(T(bar, s), s % 2 ? 0.05 : 0.09);
    }
    glock(T(3, 12), 'E6', 0.12, 1.2, 0.3);

    // 4: inside: the motif over C7, a forager's buzz flying out past the camera.
    motif(4, MOTIF_C7, 0.45);
    chordOf(4).bass.forEach((note, i) => bass(T(4, i * 4), note, 3.5, 0.5 * (i % 2 ? 0.85 : 1)));
    for (let s = 0; s < 16; s++) shaker(T(4, s), s % 2 ? 0.06 : 0.1);
    buzz(FORAGER - 0.55, 1.2, { pitch: hz('Bb3'), from: -0.85, to: 0.9, level: 0.55 });

    // 5: the search: the woodblock ticking like a clock, the pizzicato climbing over B flat, the queen piping, a riser.
    for (let s = 0; s < 16; s += 2) block(T(5, s), s % 4 === 0 ? 0.32 : 0.22, s % 4 === 0);
    ['Bb3', 'D4', 'F4', 'Bb4', 'C5', 'D5', 'F5', 'G5'].forEach((note, i) => pizz(T(5, i * 2), note, 0.2 + 0.03 * i, i % 2 ? 0.3 : -0.3));
    bass(T(5), 'Bb1', 7.5, 0.5); bass(T(5, 8), 'F2', 7.5, 0.45);
    piping(PIPING, 2, 1);
    riser(T(5, 8), FOUND, 0.2);

    // 6: the queen tapped on the downbeat: the page's tick and chime, a crash, a boom; the beat comes in.
    tick(FOUND - 0.01, 0.9);
    chime(FOUND, 1.4);
    crash(FOUND, 0.45);
    boom(FOUND, 0.55);
    kick(FOUND, 0.9);
    glock(FOUND + 0.5, 'C7', 0.16, 2.2, 0.25);
    groove(6);
    for (let s = 8; s < 16; s++) shaker(T(6, s), s % 2 ? 0.07 : 0.13);
    brush(T(6, 12), 0.4);

    // 7-10: the tune on the clarinet, the glockenspiel doubling its long notes, over the full groove.
    for (let bar = 7; bar <= 10; bar++) { groove(bar); kit(bar); }
    TUNE.forEach((bar, i) => bar.forEach(([s, note, len]) => {
      const at = T(6 + i, s);
      reed(at, note, len, 0.32);
      if (len >= 3) glock(at, raise(note, 12), 0.1, 1.2, 0.2);
    }));
    // A drone tapped: the page's tick, and his deep buzz as his close-up turns.
    tick(DRONE, 0.8);
    buzz(DRONE + 0.08, 1.5, { pitch: hz('E3'), from: -0.15, to: 0.2, level: 0.4, drone: true });
    // Foragers flying out past the camera, one after another, left and right.
    OUT.forEach((t, i) => buzz(t - 0.4, 1.05, { pitch: hz(i % 2 ? 'A3' : 'G3') * (1 + 0.03 * i), from: i % 2 ? 0.85 : -0.85, to: i % 2 ? -0.9 : 0.9, level: 0.42 }));

    // 11: the kit drops out: the motif softly over F, the bass held.
    motif(11, MOTIF_F, 0.32);
    bass(T(11), 'F1', 8, 0.5); bass(T(11, 8), 'C2', 8, 0.45);
    glock(T(11, 8), 'A5', 0.1, 1.4, -0.25);

    // 12: the build: the pizzicato running up in sixteenths, a brush roll, the riser.
    ['G3', 'B3', 'D4', 'F4', 'G4', 'B4', 'D5', 'F5', 'G5', 'B5', 'D6', 'F6', 'G5', 'B5', 'D6', 'G6'].forEach((note, i) => pizz(T(12, i), note, 0.14 + 0.02 * i, i % 2 ? 0.35 : -0.35, { seconds: 0.35 }));
    for (let s = 0; s < 16; s += s < 8 ? 2 : 1) brush(T(12, s), 0.1 + 0.3 * (s / 16), true);
    bass(T(12), 'G1', 8, 0.5); bass(T(12, 8), 'D2', 8, 0.5);
    riser(T(12), T(13), 0.3);

    // 13: the arrival: a crash and a boom, the chime as a fanfare on the clarinet and glockenspiel, the hum full.
    crash(T(13), 0.5);
    boom(T(13), 0.5);
    kick(T(13), 0.9);
    chime(T(13), 1.2);
    chime(T(13, 2), 0.7, 0.5);
    bass(T(13), 'C2', 6, 0.6); bass(T(13, 8), 'C2', 14, 0.5);
    [[0, 'C5', 1], [1, 'E5', 1], [2, 'G5', 2], [4, 'E5', 1], [5, 'G5', 1], [6, 'Bb5', 2], [8, 'C6', 8]].forEach(([s, note, len]) => {
      reed(T(13, s), note, len, 0.3);
      glock(T(13, s), raise(note, 12), 0.14, 1 + len * STEP, (rand() - 0.5) * 0.4);
      pizz(T(13, s), note, 0.35, 0.2);
    });
    CHORDS.C.pizz.forEach((note, i) => pizz(T(13, 8) + i * 0.03, note, 0.3, -0.3 + 0.3 * i, { seconds: 0.9 }));
    // 14: the last of it: the chime high and soft, and a last bee flying off.
    chime(T(14, 4), 0.5, 2);
    pizz(T(14, 8), 'C4', 0.3, 0, { seconds: 1.2 });
    bass(T(14, 8), 'C2', 12, 0.4);
    buzz(LAST, 2.4, { pitch: hz('C4') * 0.9, from: -0.2, to: 0.95, level: 0.3 });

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
