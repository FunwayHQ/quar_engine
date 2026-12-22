/* Mogsworth's theme: the composition and its synthesis, for the cat's 30 s video.
 *
 * Runs in a page, as synth.js and the other themes do, and answers to the
 * same calls: window.QUAR.render(30) renders it in an OfflineAudioContext
 * (48 kHz, stereo) and keeps the result for window.QUAR.readChunk();
 * window.QUAR.meta(30) says where its bars, sections and hits fall.
 * Everything is made here from oscillators and noise computed in code; all
 * randomness comes from seeded generators. His own voice is in it, as the
 * demo makes it (docs/assets/quar-mogsworth-voice.js, put in the page by
 * render.mjs as window.CAT).
 *
 * A cat on a wall at midnight: 120 beats a minute, swung, in D minor (a
 * sixteenth is 0.125 s before the swing; a bar 2 s, so that the video's shots
 * start on bar lines). A double bass that walks, finger snaps, brushes, a
 * vibraphone, a muted trumpet. Fifteen bars:
 *
 *   1-2   bass on tiptoe and snaps; he is let in on the third beat (1.0 s),
 *         and says so at 3.2 s
 *   3-4   the vibraphone, and his purr under it: he is stroked
 *   5     tiptoeing up by half steps: the cup, a push at a time
 *   6     the cup off the table on the downbeat (10 s), the clatter, and the
 *         band comes in
 *   7     the trumpet's tune: the feather
 *   8     he pounces on the downbeat (14 s): a hit, a bell, and on
 *   9     his bowl: crunching on the beat
 *   10    his tray: the trumpet's wah-wah, and a plop at 19.0 s
 *   11    the band drops out but for the bass on tiptoe: he strolls off
 *   12    the build (QUAR's door to the sea)
 *   13-15 the arrival on the downbeat (24 s, the end card); he meows at
 *         25.5 s, and has the last word
 */
(function () {
  'use strict';

  const SR = 48000;
  const BPM = 120;
  const STEP = 60 / BPM / 4;            // a sixteenth note: 0.125 s
  const BAR_FRAMES = Math.round(16 * STEP * SR);
  const COMP_LATENCY = 288;             // Chromium's DynamicsCompressorNode delays its output 6 ms
  /** Where a step falls; the off-beats swung, two parts to one. Bars count from 1. */
  const SWING = [0, 1.33, 2.67, 3.33];
  const T = (bar, step = 0) => { const whole = Math.floor(step); return ((bar - 1) * 16 + Math.floor(whole / 4) * 4 + SWING[((whole % 4) + 4) % 4] + step - whole) * STEP; };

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
    Dm: { name: 'Dm6/9', walk: ['D2', 'F2', 'A2', 'C#2'], vibes: ['F4', 'B4', 'E5'], pad: ['F3', 'B3', 'E4'] },
    Gm: { name: 'Gm9', walk: ['G1', 'Bb1', 'D2', 'Eb2'], vibes: ['F4', 'Bb4', 'D5'], pad: ['F3', 'Bb3', 'D4'] },
    A7: { name: 'A7b9', walk: ['A1', 'C#2', 'E2', 'Eb2'], vibes: ['G4', 'C#5', 'Bb4'], pad: ['G3', 'C#4', 'Bb3'] },
    Bb: { name: 'Bb7', walk: ['Bb1', 'D2', 'F2', 'Bb1'], vibes: ['Ab4', 'D5', 'G5'], pad: ['Ab3', 'D4', 'G4'] },
    Em: { name: 'Em7b5', walk: ['E2', 'G2', 'Bb1', 'A1'], vibes: ['G4', 'Bb4', 'D5'], pad: ['G3', 'Bb3', 'D4'] },
    End: { name: 'Dm(maj9)', walk: ['D2', 'A1', 'D2', 'A1'], vibes: ['F4', 'A4', 'C#5', 'E5'], pad: ['F3', 'A3', 'C#4', 'E4'] },
  };
  const PROGRESSION = ['Dm', 'Dm', 'Dm', 'Gm', 'A7', 'Dm', 'Gm', 'Dm', 'Bb', 'A7', 'Gm', 'A7', 'End', 'End', 'End'];
  // The trumpet's tune, bars 6 to 10: [step, note, sixteenths, how open its mute].
  const TUNE = [
    [[4, 'D5', 1], [6, 'F5', 1], [8, 'G#5', 2], [10, 'A5', 3], [14, 'F5', 2]],
    [[0, 'G5', 2], [2, 'F5', 1], [4, 'D5', 3], [8, 'Bb4', 1], [10, 'D5', 1], [12, 'E5', 2], [14, 'F5', 1]],
    [[4, 'A5', 3], [8, 'G#5', 1], [10, 'G5', 1], [12, 'F5', 2], [14, 'D5', 2]],
    [[0, 'F5', 2], [2, 'G5', 1], [4, 'Ab5', 4], [10, 'F5', 1], [12, 'D5', 3]],
  ];

  // When things happen in the shots (see edit.mjs's mogsworth cut and shots-room.mjs).
  const LET_IN = T(1, 8);               // 1.0 s: he is let in
  const TRILL = 3.2;                    // he says so
  const STROKED = 4.7;                  // his purr begins
  const CUP = T(6);                     // 10 s: the cup goes off the edge
  const POUNCE = T(8);                  // 14 s: he lands on the feather
  const PLOP = 19.0;                    // in his tray
  const MEOW = 25.5;                    // on the end card

  const SECTIONS = [
    { name: 'on tiptoe', from: 1, to: 2 },
    { name: 'stroked', from: 3, to: 4 },
    { name: 'the cup, a push at a time', from: 5, to: 5 },
    { name: 'the band', from: 6, to: 7 },
    { name: 'the pounce', from: 8, to: 8 },
    { name: 'his bowl', from: 9, to: 9 },
    { name: 'his tray', from: 10, to: 10 },
    { name: 'drop', from: 11, to: 11 },
    { name: 'build', from: 12, to: 12 },
    { name: 'arrival', from: 13, to: 15 },
  ];
  const HITS = [
    { time: LET_IN, what: 'he is let in' },
    { time: TRILL, what: 'his trill' },
    { time: STROKED, what: 'his purr begins' },
    { time: CUP, what: 'the cup off the table; the clatter, and the band' },
    { time: POUNCE, what: 'he pounces' },
    { time: T(9), what: 'crunching' },
    { time: PLOP, what: 'a plop' },
    { time: T(11), what: 'the band drops out; the bass on tiptoe' },
    { time: T(13), what: 'the arrival on the downbeat (the end card)' },
    { time: MEOW, what: 'he meows' },
    { time: 29.92, what: 'silence' },
  ];

  function plan(version) {
    if (version !== 30) throw new Error('Mogsworth\'s theme has one length: 30 s');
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
    const rand = seeded(20261224);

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

    // A room, not large: decaying stereo noise, about 1.3 s.
    const ir = ctx.createBuffer(2, Math.round(2.6 * SR), SR);
    for (let ch = 0; ch < 2; ch++) {
      const r = seeded(4400 + ch * 29);
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / SR;
        const a = 1 - Math.exp(-2 * Math.PI * (3400 + 7000 * Math.exp(-t / 0.4)) / SR);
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

    const VIBES = out(-10, 0, 0.35, 0.12);
    const TRUMPET = out(-11, 0, 0.3, 0.22);
    const PAD = out(-20, 0, 0.4);
    const BASS = out(-4.5);
    const BELLS = out(-13, 0, 0.45, 0.25);
    const KIT = out(-8, 0, 0.2);
    const FX = out(-9, 0, 0.3);
    const CATS = out(-3, 0, 0.22, 0.06);
    const PURR = out(-1, 0, 0.05);
    const BRIGHT = out(-18, 0, 0.4);

    // ---- his own voice, the samples as the demo makes them
    function sample(t, data, level, pan, bus) {
      const b = ctx.createBuffer(1, data.length, SR); b.copyToChannel(Float32Array.from(data), 0);
      const src = ctx.createBufferSource(); src.buffer = b;
      const g = gain(level);
      chain(src, g, panner(pan), bus); src.start(t);
      return { src, g };
    }
    const says = (t, kind, seed, level, pan = 0) => sample(t, window.CAT.makeCall(kind, SR, seed), level, pan, CATS);

    // ---- a vibraphone: a bar struck, its octaves, and the discs turning
    function vibes(t, notes, seconds, vel, pan = 0) {
      [].concat(notes).forEach((note, i) => {
        const f = hz(note);
        const turning = gain(0.8); const disc = ctx.createOscillator(); disc.frequency.value = 5.2; const much = gain(0.2); disc.connect(much); much.connect(turning.gain); disc.start(t); disc.stop(t + seconds + 1.6);
        const p = panner(pan + (i - 1) * 0.14);
        for (const [ratio, share, die] of [[1, 1, 1], [4, 0.24, 0.32], [10, 0.05, 0.08]]) {
          const o = ctx.createOscillator(); o.frequency.value = f * ratio;
          const g = gain(0);
          g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel * share * 0.42, t + 0.003); g.gain.setTargetAtTime(0, t + 0.003, (0.5 + seconds * 0.4) * die); g.gain.setTargetAtTime(0, t + seconds, 0.07);
          chain(o, g, turning); o.start(t); o.stop(t + seconds + 1.6);
        }
        chain(turning, p, VIBES);
      });
    }
    // ---- a trumpet with a mute in it: a buzz through a mouth that opens ('wah') as the hand comes off
    let blown = null;
    function trumpet(t, note, sixteenths, vel, { wah = 0.55, bend = 0 } = {}) {
      const f = hz(note), len = sixteenths * STEP * 0.92;
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(blown && Math.abs(blown.end - t) < 0.12 ? blown.f : f * 0.955, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.05);
      if (bend) o.frequency.setTargetAtTime(f * 2 ** (bend / 12), t + len * 0.45, 0.12);
      const shake = ctx.createOscillator(); shake.frequency.value = 5.4; const much = gain(0);
      much.gain.setValueAtTime(0, t + 0.14); much.gain.linearRampToValueAtTime(f * 0.011, t + 0.4); shake.connect(much); much.connect(o.frequency);
      const low = biquad('bandpass', 700, 2.2); const high = biquad('bandpass', 1500, 3.2);
      for (const [b, shut, open] of [[low, 520, 950], [high, 1250, 2300]]) { b.frequency.setValueAtTime(shut, t); b.frequency.linearRampToValueAtTime(shut + (open - shut) * wah, t + Math.min(0.13, len * 0.5)); b.frequency.setTargetAtTime(shut * 1.08, t + len * 0.65, 0.09); }
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.022); g.gain.setTargetAtTime(vel * 0.75, t + 0.03, 0.12); g.gain.setTargetAtTime(0, t + len, 0.03);
      const sum = gain(1); o.connect(low); o.connect(high); low.connect(sum); high.connect(gain(0.85)).connect(sum);
      chain(sum, g, panner(0.16), TRUMPET);
      for (const one of [o, shake]) { one.start(t); one.stop(t + len + 0.3); }
      blown = { f, end: t + sixteenths * STEP };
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

    // ---- a double bass, plucked: the string, its body, and the finger letting go
    function bass(t, note, sixteenths, vel) {
      const f = hz(note), len = sixteenths * STEP;
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.006); g.gain.setTargetAtTime(vel * 0.5, t + 0.006, 0.1); g.gain.setTargetAtTime(0, t + len - 0.02, 0.055);
      for (const [ratio, share, type, die] of [[1, 0.9, 'sine', 9], [2, 0.42, 'sine', 0.4], [3, 0.2, 'sine', 0.22], [1, 0.3, 'triangle', 0.3]]) {
        const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f * ratio * 1.012, t); o.frequency.setTargetAtTime(f * ratio, t, 0.02);
        const each = gain(share); if (die < 9) each.gain.setTargetAtTime(share * 0.12, t, die);
        chain(o, each, g); o.start(t); o.stop(t + len + 0.45);
      }
      g.connect(BASS);
      const ng = gain(0); ng.gain.setValueAtTime(vel * 0.16, t); ng.gain.setTargetAtTime(0, t, 0.012);
      noiseAt(t, 0.08, biquad('bandpass', 1300, 1.1), ng, BASS);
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

    // ---- the page's own sounds, as CatSounds makes them, and what they are made of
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
    // ---- the kit: brushes, a soft kick, snaps
    function kick(t, vel) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(105, t); o.frequency.exponentialRampToValueAtTime(46, t + 0.09);
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.005); g.gain.setTargetAtTime(0, t + 0.02, 0.08);
      chain(o, g, KIT); o.start(t); o.stop(t + 0.6);
    }
    /** Two fingers: a click and the palm it lands on. */
    function snap(t, vel, pan = 0.2) {
      const g = gain(0); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.0015); g.gain.setTargetAtTime(0, t + 0.002, 0.016);
      noiseAt(t, 0.2, biquad('bandpass', 2500, 2.6), g, panner(pan), KIT);
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(1750, t); o.frequency.exponentialRampToValueAtTime(1150, t + 0.03);
      const og = gain(0); og.gain.setValueAtTime(vel * 0.5, t); og.gain.setTargetAtTime(0, t, 0.01); chain(o, og, panner(pan), KIT); o.start(t); o.stop(t + 0.12);
    }
    /** A brush: swept (`long`) or tapped. */
    function brush(t, vel, long = 0.05, pan = -0.2) {
      const g = gain(0); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + long * 0.4); g.gain.setTargetAtTime(0, t + long * 0.45, long * 0.5);
      noiseAt(t, long * 3 + 0.1, biquad('highpass', 2400, 0.6), biquad('lowpass', 8600, 0.5), g, panner(pan), KIT);
    }
    function ride(t, vel) {
      const g = gain(0); g.gain.setValueAtTime(vel * 0.5, t); g.gain.setTargetAtTime(vel * 0.16, t, 0.02); g.gain.setTargetAtTime(0, t + 0.05, 0.16);
      noiseAt(t, 0.8, biquad('bandpass', 7600, 1.4), g, panner(0.35), KIT);
      for (const f of [3170, 4620, 5830]) { const o = ctx.createOscillator(); o.frequency.value = f; const og = gain(0); og.gain.setValueAtTime(vel * 0.045, t); og.gain.setTargetAtTime(0, t, 0.14); chain(o, og, panner(0.35), KIT); o.start(t); o.stop(t + 0.8); }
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
    /** The bass on the four beats, now and then a ghost before one. */
    function walk(bar, vel = 0.6, { from = 0, to = 4, short = false } = {}) {
      chordOf(bar).walk.forEach((note, i) => { if (i >= from && i < to) { bass(T(bar, i * 4), note, short ? 1.3 : 3.7, vel * (i % 2 ? 0.92 : 1)); if (!short && i === 2 && bar % 2) bass(T(bar, 14), note, 0.9, vel * 0.45); } });
    }
    function snaps(bar, vel = 0.5) { for (const s of [4, 12]) snap(T(bar, s), vel, s === 4 ? 0.22 : 0.28); }
    /** Brushes and a ride: ding, ding-a-ding. */
    function kit(bar, level = 1, { from = 0, to = 16 } = {}) {
      const on = (s) => s >= from && s < to;
      for (const [s, v] of [[0, 0.3], [4, 0.34], [6, 0.2], [8, 0.3], [12, 0.34], [14, 0.2]]) if (on(s)) ride(T(bar, s), v * level);
      for (const [s, v, long] of [[0, 0.1, 0.16], [4, 0.26, 0.05], [8, 0.1, 0.16], [12, 0.28, 0.05], [14, 0.1, 0.04]]) if (on(s)) brush(T(bar, s), v * level, long, s % 8 ? -0.1 : -0.35);
      for (const [s, v] of [[0, 0.5], [10, 0.34]]) if (on(s)) kick(T(bar, s), v * level);
    }
    function stabs(bar, vel, places = [6, 14]) { for (const s of places) vibes(T(bar, s), chordOf(bar).vibes, 0.24, vel, -0.25); }

    // 1-2: on tiptoe: short notes, snaps, and a door opened.
    walk(1, 0.6, { short: true, to: 2 }); snap(T(1, 4), 0.42);
    hiss(LET_IN - 0.02, 500, 1400, 0.22, 0.14, { q: 0.8, rise: 0.08 });
    [['A4', 0], ['D5', 0.09], ['F5', 0.18]].forEach(([note, after]) => vibes(LET_IN + after, note, 0.9, 0.5));
    for (const s of [8, 12]) bass(T(1, s), s === 8 ? 'A2' : 'C#2', 1.3, 0.55); snap(T(1, 12), 0.42);
    walk(2, 0.6, { short: true, to: 2 }); snaps(2, 0.45); brush(T(2, 0), 0.07, 0.2); brush(T(2, 8), 0.07, 0.2);
    says(TRILL, 'trill', 2, 0.85, 0.1);
    bass(T(2, 12), 'A1', 1.3, 0.5); bass(T(2, 14), 'C#2', 1, 0.45);

    // 3-4: stroked: the vibraphone, long; his purr under it.
    [3, 4].forEach((bar) => { walk(bar, 0.5); snaps(bar, 0.34); for (const s of [0, 8]) brush(T(bar, s), 0.09, 0.3); });
    [[3, 0, ['F4', 'A4', 'E5'], 6], [3, 8, 'D5', 2], [3, 10, 'C#5', 2], [3, 12, 'D5', 4], [4, 0, ['F4', 'Bb4', 'D5'], 6], [4, 8, 'A4', 2], [4, 10, 'Bb4', 2], [4, 12, 'G4', 4]].forEach(([bar, s, notes, long]) => vibes(T(bar, s), notes, long * STEP, 0.55));
    pad(T(3), CHORDS.Dm.pad, 2, 0.09); pad(T(4), CHORDS.Gm.pad, 2, 0.09);
    const purr = window.CAT.makePurr(SR);
    for (let t = STROKED; t < 8.2; t += purr.length / SR) {
      const { src, g } = sample(t, purr, 0, 0, PURR);
      g.gain.setValueAtTime(t === STROKED ? 0 : 0.9, t); g.gain.linearRampToValueAtTime(0.9, t + 0.5); g.gain.setValueAtTime(0.9, Math.max(t + 0.5, 7.75)); g.gain.linearRampToValueAtTime(0, Math.max(t + 0.6, 8.3));
      src.stop(Math.min(t + purr.length / SR, 8.35));
    }

    // 5: the cup, a push at a time: tiptoe up by half steps, held breath, then nothing.
    ['A1', 'Bb1', 'B1', 'C2', 'C#2', 'D2', 'Eb2'].forEach((note, i) => { bass(T(5, i * 2), note, 1, 0.42 + 0.03 * i); vibes(T(5, i * 2), raise(note, 36), 0.12, 0.3 + 0.03 * i, 0.2); });
    for (const s of [4, 12]) snap(T(5, s), 0.4);
    riser(T(5, 6), CUP - 0.1, 0.1);

    // 6: off the edge, the clatter, and the band.
    boom(CUP, 0.3); crash(CUP, 0.3); kick(CUP, 0.8);
    vibes(CUP, ['F4', 'A4', 'D5'], 0.3, 0.7);
    // (It falls for a third of a second or so, and lands more than once.)
    [[0.4, 1], [0.72, 0.5], [0.93, 0.28], [1.05, 0.16]].forEach(([after, loud], k) => { [1460, 2380, 3910, 890].forEach((f, i) => tone(CUP + after, f * (0.98 + 0.05 * rand()), f * 0.99, 0.2 - k * 0.03, 0.3 * loud * [1, 0.7, 0.45, 0.6][i])); hiss(CUP + after, 3400, 1500, 0.05, 0.6 * loud, { q: 0.7 }); });
    walk(6, 0.66); kit(6); snaps(6, 0.36);

    // 7: the feather: the tune goes on; a roll up to the pounce.
    walk(7, 0.66); kit(7, 1, { to: 8 }); snaps(7, 0.34); stabs(7, 0.4, [6]);
    for (let s = 8; s < 16; s += 1) brush(T(7) + s * STEP, 0.07 + 0.026 * (s - 8), 0.035, 0.1);
    for (const at of [12.3, 12.75, 13.1, 13.4]) bell(at, 3520 + 240 * rand(), 0.07, 0.3, 0.3);
    riser(T(7, 8), POUNCE, 0.16);

    // 8: he pounces.
    boom(POUNCE, 0.35); crash(POUNCE, 0.26); kick(POUNCE, 0.85); snap(POUNCE, 0.5, 0);
    vibes(POUNCE, ['F4', 'B4', 'E5', 'A5'], 0.3, 0.8);
    [0, 0.08, 0.2, 0.36].forEach((after, i) => bell(POUNCE + 0.03 + after, 3520 * (1 + 0.05 * i), 0.13 - 0.025 * i, 0.4, 0.2));
    walk(8, 0.66, { from: 1 }); kit(8, 1, { from: 4 }); snaps(8, 0.36); stabs(8, 0.42, [14]);

    // 6-9: the trumpet over it.
    TUNE.forEach((bar, i) => bar.forEach(([s, note, long]) => trumpet(T(6 + i, s), note, long, 0.62, { wah: long > 2 ? 0.9 : 0.45 })));

    // 9: his bowl: crunching, three bites to the beat.
    walk(9, 0.62); kit(9, 0.9); snaps(9, 0.34);
    for (const s of [0, 3, 6, 8, 11, 14]) for (let k = 0; k < 3; k += 1) hiss(T(9, s) + k * 0.042 + 0.01 * rand(), 1700 + 900 * rand(), 900, 0.035, 0.4, { q: 2 });

    // 10: his tray: the trumpet's comment, and a plop.
    walk(10, 0.62); kit(10, 0.7, { to: 8 }); snaps(10, 0.34);
    trumpet(T(10, 0), 'E5', 3, 0.6, { wah: 1 }); trumpet(T(10, 4), 'Eb5', 3, 0.6, { wah: 1 });
    tone(PLOP, 235, 118, 0.09, 0.75); tone(PLOP + 0.24, 215, 108, 0.08, 0.5);
    trumpet(T(10, 10), 'D5', 1.4, 0.5, { wah: 0.9 }); trumpet(T(10, 12), 'C#5', 4, 0.6, { wah: 1, bend: -1.6 });

    // 11: the band stops to stare; then the bass alone, on tiptoe, and a snap or two. 12: the build.
    ['D3', 'C#3', 'C3', 'B2', 'Bb2', 'A2'].forEach((note, k) => bass(T(11, 4 + k * 2), note, 1, 0.5));
    snap(T(11, 12), 0.42); vibes(T(11, 14), ['F5', 'B5'], 0.2, 0.3, 0.2);
    pad(T(12), CHORDS.A7.pad, 1.95, 0.15); walk(12, 0.62); snaps(12, 0.42);
    [['C#4', 0], ['E4', 2], ['G4', 4], ['Bb4', 6], ['C#5', 8], ['E5', 10], ['G5', 12], ['Bb5', 14]].forEach(([note, s]) => vibes(T(12, s), note, 0.4, 0.46, 0.1));
    kit(12, 0.7, { from: 8 });
    for (let s = 0; s < 16; s += s < 8 ? 2 : 1) brush(T(12) + s * STEP, 0.05 + 0.016 * s, 0.035, 0.1);
    riser(T(12), T(13), 0.22);

    // 13: the arrival, ringing out; then only snaps and the bass, and he has the last word.
    crash(T(13), 0.36); boom(T(13), 0.42); kick(T(13), 0.9);
    vibes(T(13), CHORDS.End.vibes, 2.6, 0.75); pad(T(13), CHORDS.End.pad, 3.4, 0.13); bass(T(13), 'D2', 7, 0.7);
    blown = null; trumpet(T(13), 'E5', 6, 0.55, { wah: 0.8 });
    for (const s of [4, 12]) snap(T(13, s), 0.4);
    says(MEOW, 'meow', 1, 1, 0);
    [['D2', 14, 0], ['C#2', 14, 2], ['C2', 14, 4], ['B1', 14, 6], ['Bb1', 14, 8], ['A1', 14, 10]].forEach(([note, bar, s]) => bass(T(bar, s) + 0.5, note, 1.2, 0.5));
    for (const s of [2, 6, 10]) snap(T(14, s) + 0.5, 0.32);
    bass(T(14, 12) + 0.5, 'D2', 4, 0.6); vibes(T(14, 12) + 0.5, ['F4', 'C#5', 'E5'], 1.4, 0.4);
    says(28.55, 'mew', 3, 0.5, 0.15);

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
