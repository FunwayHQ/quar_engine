/* Feltway's theme: the composition and its synthesis, for the mini golf game's 30 s video.
 *
 * Runs in a page, as synth.js, glasswell.js, skidway.js and icewell.js do,
 * and answers to the same calls: window.QUAR.render(30) renders it in an
 * OfflineAudioContext (48 kHz, stereo) and keeps the result for
 * window.QUAR.readChunk(); window.QUAR.meta(30) says where its bars,
 * sections and hits fall. Everything is made here from oscillators and noise
 * computed in code; all randomness comes from seeded generators.
 *
 * A sunny, bouncy theme: 120 beats a minute in 4/4 (a sixteenth is 0.125 s;
 * a bar 2 s, so that the video's shots start on bar lines), in C, so that the
 * game's own sounds sit in it (its bells for a hole in one run up C5, E5,
 * G5, C6, E6, G6; its fanfare for a round is G4, C5, E5, G5, E5, G5 and C6:
 * GolfSounds in quar-golf.js). A marimba, a whistle, a ukulele, a plucked
 * upright bass, a slide whistle, the game's bells, and a light kit of a
 * shaker, a rim, claps and a soft kick. Fifteen bars:
 *
 *   1-2   the hole put down on the third beat (1.0 s): a pop, the marimba
 *         running up as it rises out of the floor, a chime; the marimba's
 *         riff over the ukulele
 *   3     the riff again, over F
 *   4     the finger on the ball: the slide whistle rising as it is pulled
 *         back (6 to 7.1 s), then held, trembling, over a marimba roll on G
 *   5     let go at 8.667 s: the putter's tock,
 *         the marimba running after the ball, a whoop round the loop
 *         (9.1 to 9.47 s), the rattle on the cup's rim
 *   6     into the cup on the downbeat (10 s): a plunk, a crash, a boom, the
 *         game's bells for a hole in one; the beat comes in
 *   7-10  the tune on the whistle and marimba; the next hole put up (a tap at
 *         12.6 s, the Loop sinking with the slide whistle falling, the next
 *         rising with the marimba, up on bar 8's downbeat at 14 s)
 *   11    the kit drops out (QUAR's own demos come in)
 *   12    the build: a roll, the marimba running up
 *   13-15 the arrival on the downbeat (24 s, the end card): the game's own
 *         fanfare for a round, ringing out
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
    C: { name: 'C6', bass: ['C2', 'E2', 'G2', 'A2'], uke: ['G4', 'C5', 'E5', 'A4'] },
    Am: { name: 'Am7', bass: ['A1', 'C2', 'E2', 'G2'], uke: ['G4', 'C5', 'E5', 'A4'] },
    F: { name: 'Fmaj7', bass: ['F1', 'A1', 'C2', 'E2'], uke: ['A4', 'C5', 'E5', 'F4'] },
    G: { name: 'G7', bass: ['G1', 'B1', 'D2', 'F2'], uke: ['G4', 'B4', 'D5', 'F4'] },
    Gs: { name: 'Gsus4', bass: ['G1', 'G1', 'G1', 'G1'], uke: ['G4', 'C5', 'D5', 'F4'] },
  };
  const PROGRESSION = ['C', 'C', 'F', 'Gs', 'G', 'C', 'Am', 'F', 'G', 'C', 'F', 'G', 'C', 'C', 'C'];

  // The marimba's riff, bars 2, 3 and 11: [step, note, sixteenths].
  const RIFF = [[0, 'C5', 1], [2, 'E5', 1], [3, 'G5', 1], [4, 'A5', 2], [6, 'G5', 1], [8, 'E5', 1], [10, 'C5', 1], [11, 'D5', 1], [12, 'E5', 2], [14, 'G4', 2]];
  const RIFF_F = [[0, 'C5', 1], [2, 'F5', 1], [3, 'A5', 1], [4, 'C6', 2], [6, 'A5', 1], [8, 'F5', 2], [12, 'E5', 1], [13, 'F5', 1], [14, 'G5', 2]];
  // The tune, bar 6's second half to bar 10.
  const TUNE = [
    [[8, 'E5', 2], [10, 'G5', 2], [12, 'C6', 3], [15, 'B5', 1]],
    [[0, 'A5', 4], [4, 'G5', 2], [6, 'E5', 2], [8, 'C5', 2], [10, 'E5', 2], [12, 'A5', 4]],
    [[0, 'A5', 3], [3, 'G5', 1], [4, 'F5', 2], [6, 'A5', 2], [8, 'C6', 4], [12, 'A5', 2], [14, 'F5', 2]],
    [[0, 'G5', 3], [3, 'F5', 1], [4, 'E5', 2], [6, 'D5', 2], [8, 'B4', 2], [10, 'D5', 2], [12, 'G5', 4]],
    [[0, 'E5', 2], [2, 'D5', 2], [4, 'C5', 4], [8, 'G4', 2], [10, 'C5', 2], [12, 'E5', 2], [14, 'G5', 2]],
  ];
  // The game's own bells for a hole in one, on the drop.
  const ACE = ['C5', 'E5', 'G5', 'C6', 'E6', 'G6'];
  // The game's own fanfare for a round, on the arrival: [step, note, sixteenths].
  const FANFARE = [[0, 'G4', 1], [1, 'C5', 1], [2, 'E5', 2], [4, 'G5', 1], [5, 'E5', 1], [6, 'G5', 2], [8, 'C6', 8]];

  // When things happen in the shots (see edit.mjs's feltway cut).
  const PLACED = T(1, 8);               // 1.0 s: the hole put down
  const RISEN = PLACED + 0.7;           // it has risen (RISE_S)
  const PRESSED = 5.9;                  // the finger on the ball
  const PULLED = 7.1;                   // pulled back as far as it goes
  const DROP = T(6);                    // 10 s: into the cup
  const LET_GO = DROP - 1.333;          // 8.667 s: the putt (the ball rolls 1.333 s to the cup)
  const LOOP_IN = LET_GO + 0.43;        // into the loop (the rules, in Node and in the page)
  const LOOP_OUT = LET_GO + 0.8;
  const NEXT = 12.6;                    // Next hole: the Loop sinks, the next rises
  const NEXT_UP = NEXT + 1.4;

  const SECTIONS = [
    { name: 'the hole put down', from: 1, to: 2 },
    { name: 'the riff', from: 3, to: 3 },
    { name: 'pulled back', from: 4, to: 4 },
    { name: 'the putt', from: 5, to: 5 },
    { name: 'a hole in one', from: 6, to: 6 },
    { name: 'the tune', from: 7, to: 10 },
    { name: 'drop', from: 11, to: 11 },
    { name: 'build', from: 12, to: 12 },
    { name: 'arrival', from: 13, to: 15 },
  ];
  const HITS = [
    { time: PLACED, what: 'the hole put down: a pop, the marimba running up as it rises' },
    { time: PRESSED, what: 'the finger on the ball; the slide whistle rises as it is pulled back' },
    { time: LET_GO, what: "let go: the putter's tock" },
    { time: LOOP_IN, what: 'a whoop round the loop' },
    { time: DROP, what: 'into the cup: a plunk, a crash, a boom, the bells for a hole in one; the beat comes in' },
    { time: NEXT, what: 'Next hole: the slide whistle falling as the Loop sinks, the marimba as the next rises' },
    { time: T(11), what: 'the kit drops out' },
    { time: T(13), what: "the arrival on the downbeat (the end card): the game's fanfare" },
    { time: 29.92, what: 'silence' },
  ];

  function plan(version) {
    if (version !== 30) throw new Error('Feltway\'s theme has one length: 30 s');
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
    const rand = seeded(20261221);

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

    // A small bright room: decaying stereo noise, about 1.4 s.
    const ir = ctx.createBuffer(2, Math.round(1.6 * SR), SR);
    for (let ch = 0; ch < 2; ch++) {
      const r = seeded(4400 + ch * 29);
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / SR;
        const a = 1 - Math.exp(-2 * Math.PI * (3000 + 7000 * Math.exp(-t / 0.4)) / SR);
        lp += a * ((r() * 2 - 1) - lp);
        d[i] = lp * Math.exp(-6.9 * t / 1.3) * Math.min(1, t / 0.006) * 0.3;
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

    const MARIMBA = out(-9, 0, 0.25, 0.12);
    const WHISTLE = out(-13, 0.1, 0.3, 0.22);
    const UKE = out(-17, 0, 0.2);
    const BASS = out(-6);
    const BELLS = out(-12, 0, 0.4, 0.25);
    const SLIDE = out(-15, -0.1, 0.3, 0.15);
    const BRASS = out(-15, 0, 0.35);
    const KIT = out(-10, 0, 0.1);
    const FX = out(-12, 0, 0.3);
    const BRIGHT = out(-18, 0, 0.4);

    // ---- a marimba: a rosewood bar's fundamental, its fourth harmonic tuned in, a mallet's knock
    function marimba(t, note, vel, pan = 0, ring = 1) {
      const f = typeof note === 'number' ? note : hz(note);
      const p = panner(pan); p.connect(MARIMBA);
      const decay = Math.min(1.1, 0.35 + 140 / f) * ring;
      for (const [ratio, share, die] of [[1, 1, 1], [4, 0.28, 0.35], [9.9, 0.06, 0.12]]) {
        if (f * ratio > 16000) continue;
        const o = ctx.createOscillator(); o.frequency.value = f * ratio;
        const g = gain(0);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(vel * share, t + 0.002);
        g.gain.setTargetAtTime(0, t + 0.002, decay * die / 4);
        chain(o, g, p);
        o.start(t); o.stop(t + decay * die + 0.1);
      }
      const kg = gain(0); kg.gain.setValueAtTime(vel * 0.25, t); kg.gain.setTargetAtTime(0, t, 0.006);
      noiseAt(t, 0.05, biquad('bandpass', Math.min(5000, f * 2.2), 1.5), kg, p);
    }

    // ---- a whistle: a sine with breath, a little scoop up into each note, and vibrato once it is held
    function whistle(t, note, sixteenths, vel, pan = 0.1) {
      const f = hz(note), len = sixteenths * STEP;
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(f * 0.97, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.04);
      const vib = ctx.createOscillator(); vib.frequency.value = 5.6;
      const vg = gain(0); vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(f * 0.012, t + Math.min(0.5, len * 0.8));
      vib.connect(vg); vg.connect(o.frequency);
      const g = gain(0);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vel, t + 0.03);
      g.gain.setValueAtTime(vel * 0.9, t + Math.max(0.04, len - 0.05));
      g.gain.linearRampToValueAtTime(0, t + len + 0.02);
      chain(o, g, panner(pan), WHISTLE);
      o.start(t); vib.start(t); o.stop(t + len + 0.1); vib.stop(t + len + 0.1);
      const bg = gain(0); bg.gain.setValueAtTime(0, t); bg.gain.linearRampToValueAtTime(vel * 0.12, t + 0.02); bg.gain.setTargetAtTime(vel * 0.04, t + 0.03, 0.05); bg.gain.linearRampToValueAtTime(0, t + len + 0.02);
      noiseAt(t, len + 0.1, biquad('bandpass', f * 1.5, 3), bg, panner(pan), WHISTLE);
    }

    // ---- a slide whistle: a sine glided from one pitch to another, breathy
    function slide(t0, t1, from, to, vel, { hold = 0, wobble = 0 } = {}) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(from, t0);
      o.frequency.exponentialRampToValueAtTime(to, t1);
      const vib = ctx.createOscillator(); vib.frequency.value = 7;
      const vg = gain(0);
      vg.gain.setValueAtTime(0, t1); vg.gain.linearRampToValueAtTime(to * wobble, t1 + hold * 0.9 + 0.001);
      vib.connect(vg); vg.connect(o.frequency);
      const end = t1 + hold;
      const g = gain(0);
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vel, t0 + 0.04);
      g.gain.setValueAtTime(vel, end - 0.03); g.gain.linearRampToValueAtTime(0, end);
      chain(o, g, SLIDE);
      o.start(t0); vib.start(t0); o.stop(end + 0.05); vib.stop(end + 0.05);
      const bg = gain(0); bg.gain.setValueAtTime(0, t0); bg.gain.linearRampToValueAtTime(vel * 0.15, t0 + 0.04); bg.gain.setValueAtTime(vel * 0.15, end - 0.03); bg.gain.linearRampToValueAtTime(0, end);
      const band = biquad('bandpass', from * 1.4, 2.5); band.frequency.setValueAtTime(from * 1.4, t0); band.frequency.exponentialRampToValueAtTime(to * 1.4, t1);
      noiseAt(t0, end - t0 + 0.05, band, bg, SLIDE);
    }

    // ---- a ukulele strum: four nylon strings plucked a few milliseconds apart
    function strum(t, notes, vel, down = true, pan = -0.3) {
      const order = down ? notes : notes.slice().reverse();
      order.forEach((note, i) => {
        const at = t + i * 0.012;
        const f = hz(note);
        const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
        const g = gain(0);
        g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(vel, at + 0.003); g.gain.setTargetAtTime(0, at + 0.003, 0.11);
        chain(o, biquad('lowpass', Math.min(5000, f * 5), 0.8), g, panner(pan + i * 0.08), UKE);
        o.start(at); o.stop(at + 0.7);
      });
      const ng = gain(0); ng.gain.setValueAtTime(vel * 0.35, t); ng.gain.setTargetAtTime(0, t, 0.02);
      noiseAt(t, 0.12, biquad('bandpass', 2600, 1.2), ng, panner(pan), UKE);
    }

    // ---- the upright bass: plucked, round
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

    // ---- the game's bell: partials at 1, 2.76 and 5.4, each dying at its own rate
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

    // ---- soft brass for the fanfare: two saws through a filter that opens and closes
    function brass(t, note, sixteenths, vel, pan = 0) {
      const f = hz(note), len = sixteenths * STEP;
      const lp = biquad('lowpass', f * 1.5, 1.2);
      lp.frequency.setValueAtTime(f * 1.5, t); lp.frequency.linearRampToValueAtTime(f * 5, t + 0.06); lp.frequency.setTargetAtTime(f * 2.6, t + 0.06, 0.2);
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.03);
      g.gain.setTargetAtTime(vel * 0.75, t + 0.03, 0.15);
      g.gain.setTargetAtTime(0, t + len - 0.02, len > 0.5 ? 0.35 : 0.05);
      chain(lp, g, panner(pan), BRASS);
      for (const cents of [-6, 6]) {
        const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = cents;
        o.connect(lp); o.start(t); o.stop(t + len + 2);
      }
    }

    // ---- the game's own sounds, as GolfSounds makes them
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
    function tock(t, vel) {                       // the putter on the ball
      tone(t, 1420, 1300, 0.06, 0.45 * vel);
      tone(t, 3100, 2900, 0.03, 0.18 * vel);
      hiss(t, 5000, 3000, 0.03, 0.25 * vel, { q: 1.2 });
      tone(t, 220, 180, 0.05, 0.2 * vel);
    }
    function rattle(t, vel) {                     // the ball round the cup's rim
      tone(t, 2100, 1900, 0.04, 0.25 * vel);
      tone(t + 0.06, 1800, 1650, 0.04, 0.22 * vel);
      tone(t + 0.11, 2300, 2100, 0.03, 0.15 * vel);
    }
    function plunk(t, vel) {                      // and at the bottom
      tone(t, 170, 120, 0.16, 0.7 * vel, 'sine', BASS);
      hiss(t, 700, 300, 0.12, 0.3 * vel);
    }
    function pop(t, vel) {                        // the hole put down: a cork's pop
      tone(t, 700, 1400, 0.05, 0.5 * vel, 'sine');
      hiss(t, 1800, 1200, 0.04, 0.35 * vel, { q: 1.4 });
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
    // The ukulele's off-beat chop and the walking bass, a bar.
    function groove(bar, { uke = 0.13, bassVel = 0.55, walk = true } = {}) {
      const chord = chordOf(bar);
      for (const s of [2, 6, 10, 14]) strum(T(bar, s), chord.uke, uke * (s === 6 || s === 14 ? 1 : 0.85), s % 4 === 2);
      if (walk) chord.bass.forEach((note, i) => bass(T(bar, i * 4), note, 3.5, bassVel * (i % 2 ? 0.85 : 1)));
    }
    function kit(bar, { claps = true, level = 1 } = {}) {
      for (const s of [0, 8]) kick(T(bar, s), 0.75 * level);
      kick(T(bar, 11), 0.35 * level);
      for (const s of [4, 12]) (claps ? clap : rim)(T(bar, s), (claps ? 0.42 : 0.4) * level);
      for (let s = 0; s < 16; s++) shaker(T(bar, s), (s % 2 ? 0.08 : 0.15) * level, 0.35 - (s % 2) * 0.2);
    }

    // 1: a shaker alone, then the hole put down on the third beat: a pop, the marimba running up as it rises, a chime.
    for (let s = 0; s < 8; s++) shaker(T(1, s), s % 2 ? 0.05 : 0.09);
    marimba(T(1, 4), 'G4', 0.35, -0.2);
    marimba(T(1, 6), 'C5', 0.4, 0.2);
    pop(PLACED, 1);
    hiss(PLACED, 300, 1400, 0.5, 0.12, { q: 1.2, rise: 0.2 });   // the game's own rise
    ['C4', 'E4', 'G4', 'C5', 'E5', 'G5', 'C6'].forEach((note, i) => marimba(PLACED + 0.04 + i * 0.09, note, 0.22 + 0.03 * i, -0.4 + i * 0.13));
    bell(RISEN + 0.05, 'C6', 0.28, 2, 0.25);
    bell(RISEN + 0.05, 'G5', 0.14, 1.6, -0.25);
    for (const s of [10, 12, 14]) strum(T(1, s), CHORDS.C.uke, 0.1, true);
    bass(T(1, 12), 'G1', 3.5, 0.45);

    // 2-3: the marimba's riff over the ukulele and the walking bass; a light shaker and rim.
    RIFF.forEach(([s, note]) => marimba(T(2, s), note, 0.42, (rand() - 0.5) * 0.4));
    RIFF_F.forEach(([s, note]) => marimba(T(3, s), note, 0.42, (rand() - 0.5) * 0.4));
    for (const bar of [2, 3]) {
      groove(bar);
      for (let s = 0; s < 16; s++) shaker(T(bar, s), s % 2 ? 0.06 : 0.11);
      rim(T(bar, 4), 0.3); rim(T(bar, 12), 0.3);
    }

    // 4: the finger on the ball, pulled back: the slide whistle rising, then held and trembling; a marimba roll on G.
    slide(PRESSED + 0.06, PULLED, hz('G4'), hz('D6'), 0.5, { hold: LET_GO - 0.03 - PULLED, wobble: 0.02 });
    for (let t = T(4); t < LET_GO - 0.02; t += STEP / 2) {
      const roll = (t - T(4)) / (LET_GO - T(4));
      marimba(t, Math.round(t / (STEP / 2)) % 2 ? 'D5' : 'G4', 0.08 + 0.14 * roll, 0.25 * (Math.round(t / (STEP / 2)) % 2 ? 1 : -1), 0.5);
    }
    bass(T(4), 'G1', 16, 0.5);
    bass(T(5), 'G1', 5, 0.5);
    for (let s = 0; s < 16; s += 2) shaker(T(4, s), 0.05 + 0.004 * s);
    strum(T(4), CHORDS.Gs.uke, 0.12);
    strum(T(5), CHORDS.G.uke, 0.1);

    // 5: let go: the putter's tock, the marimba running after the ball, a whoop round the loop, the rattle on the rim.
    tock(LET_GO, 1);
    kick(LET_GO, 0.4);
    ['G4', 'B4', 'D5', 'F5'].forEach((note, i) => marimba(LET_GO + 0.02 + i * STEP / 2 + (i ? 0.06 : 0), note, 0.32, -0.3 + 0.2 * i));
    slide(LOOP_IN, (LOOP_IN + LOOP_OUT) / 2, hz('C5'), hz('C6'), 0.42);
    slide((LOOP_IN + LOOP_OUT) / 2, LOOP_OUT, hz('C6'), hz('E5'), 0.42);
    hiss(LOOP_IN, 600, 2600, LOOP_OUT - LOOP_IN, 0.2, { rise: 0.1, q: 2 });
    ['G5', 'F5', 'D5', 'B4'].forEach((note, i) => marimba(LOOP_OUT + 0.05 + i * STEP, note, 0.28, 0.3 - 0.2 * i));
    for (let s = 12; s < 16; s++) rim(T(5, s), 0.12 + 0.05 * (s - 12), (rand() - 0.5) * 0.4);
    riser(LET_GO, DROP, 0.18);
    rattle(DROP - 0.16, 1);

    // 6: into the cup on the downbeat: a plunk, a crash, a boom, the game's bells for a hole in one; the beat comes in.
    plunk(DROP, 1.2);
    crash(DROP, 0.5);
    boom(DROP, 0.55);
    kick(DROP, 0.9);
    ACE.forEach((note, i) => bell(DROP + 0.02 + i * STEP / 1.5, note, 0.34, 1.6, -0.4 + 0.16 * i));
    bell(DROP + 0.6, 'C7', 0.28, 2.2, 0.2);
    for (let i = 0; i < 10; i += 1) {
      const at = DROP + 0.6 + i * 0.05;
      tone(at, 3000 + rand() * 3000, 2500, 0.08, 0.05, 'sine', BRIGHT);
    }
    groove(6);
    for (let s = 8; s < 16; s++) shaker(T(6, s), s % 2 ? 0.08 : 0.15);
    clap(T(6, 12), 0.4);

    // 7-10: the tune on the whistle, the marimba doubling it an octave down, over the full groove.
    for (let bar = 7; bar <= 10; bar++) { groove(bar); kit(bar); }
    TUNE.forEach((bar, i) => bar.forEach(([s, note, len]) => {
      const at = T(6 + i, s);
      whistle(at, note, len, 0.36);
      marimba(at, raise(note, -12), 0.28, -0.25);
    }));
    // The marimba answers between the tune's phrases.
    [[7, 14, 'E5'], [7, 15, 'G5'], [9, 14, 'A5'], [9, 15, 'B5']].forEach(([bar, s, note]) => marimba(T(bar, s), note, 0.25, 0.35));
    // Next hole: the Loop sinking with the slide whistle falling, the next rising with the marimba, up on bar 8's downbeat.
    rim(NEXT, 0.35, -0.2);
    slide(NEXT + 0.02, NEXT + 0.68, hz('G5'), hz('G4'), 0.3);
    ['C5', 'E5', 'G5', 'C6', 'E6'].forEach((note, i) => marimba(NEXT + 0.72 + i * 0.13, note, 0.2 + 0.02 * i, 0.4 - 0.2 * i, 0.7));
    bell(NEXT_UP, 'G6', 0.12, 1.4, 0.35);
    // 9: a putt as the course is walked round.
    tock(T(9, 4), 0.7);

    // 11: the kit drops out: the riff softly over F, the bass held.
    RIFF_F.forEach(([s, note]) => marimba(T(11, s), note, 0.3, (rand() - 0.5) * 0.4));
    bass(T(11), 'F1', 8, 0.5); bass(T(11, 8), 'A1', 8, 0.45);
    for (const s of [2, 6, 10, 14]) strum(T(11, s), CHORDS.F.uke, 0.09, s % 4 === 2);

    // 12: the build: the marimba running up in sixteenths, a rim roll, the riser.
    ['G4', 'B4', 'D5', 'F5', 'G5', 'B5', 'D6', 'F6'].concat(['G4', 'B4', 'D5', 'F5', 'G5', 'B5', 'D6', 'F6']).forEach((note, i) => marimba(T(12, i), i < 8 ? note : raise(note, 0), 0.14 + 0.014 * i, i % 2 ? 0.35 : -0.35, 0.6));
    for (let s = 0; s < 16; s += s < 8 ? 2 : 1) rim(T(12, s), 0.12 + 0.3 * (s / 16), (rand() - 0.5) * 0.4);
    bass(T(12), 'G1', 8, 0.5); bass(T(12, 8), 'D2', 8, 0.5);
    strum(T(12, 14), CHORDS.G.uke, 0.14);
    riser(T(12), T(13), 0.3);

    // 13: the arrival: a crash and a boom, the game's own fanfare on brass, bells and marimba, ringing out.
    crash(T(13), 0.5);
    boom(T(13), 0.5);
    kick(T(13), 0.9);
    bass(T(13), 'C2', 6, 0.6); bass(T(13, 8), 'C2', 14, 0.5);
    FANFARE.forEach(([s, note, len]) => {
      brass(T(13, s), note, len, 0.2, 0);
      bell(T(13, s), note, 0.24, 1.2 + len * STEP * 2, (rand() - 0.5) * 0.4);
      marimba(T(13, s), note, 0.3, 0.2);
    });
    brass(T(13, 8), 'E5', 8, 0.12, -0.3);
    brass(T(13, 8), 'G4', 8, 0.12, 0.3);
    strum(T(13, 8), CHORDS.C.uke, 0.16);
    strum(T(14), CHORDS.C.uke, 0.12);
    // 14: the last of it: the bells for a hole in one, high and soft.
    ACE.forEach((note, i) => bell(T(14, 4) + i * 0.1, raise(note, 12), 0.1, 2, 0.3 - i * 0.12));
    marimba(T(14, 8), 'C4', 0.25, 0, 1.2);
    bass(T(14, 8), 'C2', 12, 0.4);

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
