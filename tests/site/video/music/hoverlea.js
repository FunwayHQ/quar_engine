/* Hoverlea's theme: the composition and its synthesis, for the flying school's 30 s video.
 *
 * Runs in a page, as synth.js and the other themes do, and answers to the
 * same calls: window.QUAR.render(30) renders it in an OfflineAudioContext
 * (48 kHz, stereo) and keeps the result for window.QUAR.readChunk();
 * window.QUAR.meta(30) says where its bars, sections and hits fall.
 * Everything is made here from oscillators and noise computed in code; all
 * randomness comes from seeded generators.
 *
 * A test pilot's swagger: 120 beats a minute in 4/4 (a sixteenth is 0.125 s;
 * a bar 2 s, so that the video's shots start on bar lines), in D with a flat
 * seventh. An electric piano, a muted guitar, a round bass that walks, a
 * glide of a lead, short brass, a kit with a snare, and the aircraft
 * themselves: four motors, a rotor's beat. Fifteen bars:
 *
 *   1-2   the electric piano; the pad put down on the third beat (1.0 s), the
 *         motors spun up at 1.9 s and lifting off
 *   3-4   guitar and bass: the sticks shown
 *   5     the snare rolls up; the brass climbs
 *   6     upside down on the downbeat (10 s): a crash, a boom; the beat
 *         comes in
 *   7     the lead's tune, the motors rising
 *   8     into the wall on the downbeat (14 s): the band stops dead, bits of
 *         propeller ringing on the floor; two beats later it shrugs and goes on
 *   9-10  the helicopter; its motor cut at 17.3 s, the rotor running down
 *         under the band, down softly at 18.93 s
 *   11    the kit drops out (QUAR's own demos come in)
 *   12    the build
 *   13-15 the arrival on the downbeat (24 s, the end card)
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
    D: { name: 'D7sus', bass: ['D2', 'A1', 'C2'], keys: ['C4', 'E4', 'G4', 'A4'], pad: ['D4', 'A4', 'C5', 'E5'] },
    C: { name: 'Cadd9', bass: ['C2', 'G1', 'B1'], keys: ['E4', 'G4', 'B4', 'D5'], pad: ['C4', 'G4', 'D5', 'E5'] },
    G: { name: 'G6/9', bass: ['G1', 'D2', 'A1'], keys: ['B3', 'E4', 'A4', 'D5'], pad: ['B3', 'D4', 'A4', 'E5'] },
    Bm: { name: 'Bm9', bass: ['B1', 'F#2', 'A1'], keys: ['D4', 'F#4', 'A4', 'C#5'], pad: ['B3', 'F#4', 'A4', 'D5'] },
    As: { name: 'A7sus', bass: ['A1', 'E2', 'G1'], keys: ['G3', 'B3', 'D4', 'E4'], pad: ['A3', 'D4', 'G4', 'B4'] },
    E: { name: 'Dmaj9', bass: ['D2', 'A1', 'D2'], keys: ['F#4', 'A4', 'C#5', 'E5'], pad: ['D4', 'A4', 'C#5', 'F#5'] },
  };
  const PROGRESSION = ['D', 'C', 'D', 'G', 'As', 'D', 'C', 'G', 'Bm', 'C', 'G', 'As', 'E', 'E', 'E'];
  // The electric piano's two bars of rhythm: [sixteenth, how long, how hard].
  const COMP = [[[0, 3, 0.9], [6, 1, 0.55], [10, 2, 0.75], [15, 1, 0.5]], [[3, 2, 0.75], [8, 1, 0.6], [11, 3, 0.8]]];
  // The lead, bar 6's second half to bar 10: [step, note, sixteenths].
  const TUNE = [
    [[8, 'A4', 2], [10, 'C5', 1], [11, 'D5', 3], [14, 'E5', 2]],
    [[0, 'G5', 3], [3, 'E5', 3], [6, 'D5', 2], [8, 'E5', 2], [10, 'C5', 2], [12, 'D5', 4]],
    [[8, 'B4', 1], [9, 'D5', 1], [10, 'E5', 2], [12, 'G5', 4]],
    [[0, 'F#5', 3], [3, 'E5', 1], [4, 'D5', 4], [10, 'B4', 2], [12, 'D5', 2], [14, 'E5', 2]],
    [[0, 'G5', 5], [6, 'E5', 2], [8, 'D5', 3], [11, 'C5', 1], [12, 'D5', 4]],
  ];

  // When things happen in the shots (see edit.mjs's hoverlea cut and shots-room.mjs).
  const PLACED = T(1, 8);               // 1.0 s: the pad put down
  const MOTORS = 1.9;                   // the motors started
  const FLIP = T(6);                    // 10 s: upside down
  const WALL = T(8);                    // 14 s: into the wall
  const CUT = 17.3;                     // the helicopter's motor cut
  const DOWN = 18.93;                   // and down

  const SECTIONS = [
    { name: 'the pad, the motors', from: 1, to: 2 },
    { name: 'the sticks', from: 3, to: 4 },
    { name: 'the climb', from: 5, to: 5 },
    { name: 'upside down', from: 6, to: 7 },
    { name: 'the wall', from: 8, to: 8 },
    { name: 'the helicopter', from: 9, to: 10 },
    { name: 'drop', from: 11, to: 11 },
    { name: 'build', from: 12, to: 12 },
    { name: 'arrival', from: 13, to: 15 },
  ];
  const HITS = [
    { time: PLACED, what: 'the pad put down' },
    { time: MOTORS, what: 'the motors spun up' },
    { time: FLIP, what: 'upside down: a crash, a boom; the beat comes in' },
    { time: WALL, what: 'into the wall: the band stops, bits ring on the floor' },
    { time: T(8, 8), what: 'the band goes on' },
    { time: CUT, what: "the helicopter's motor cut: its rotor runs down" },
    { time: DOWN, what: 'down softly' },
    { time: T(11), what: 'the kit drops out' },
    { time: T(13), what: 'the arrival on the downbeat (the end card)' },
    { time: 29.92, what: 'silence' },
  ];

  function plan(version) {
    if (version !== 30) throw new Error('Hoverlea\'s theme has one length: 30 s');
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

    const KEYS = out(-11, 0, 0.22, 0.1);
    const GUITAR = out(-13, 0, 0.18);
    const LEAD = out(-13, 0, 0.3, 0.3);
    const BRASS = out(-14, 0, 0.3);
    const PAD = out(-21, 0, 0.4);
    const BASS = out(-6);
    const BELLS = out(-13, 0, 0.45, 0.25);
    const KIT = out(-9, 0, 0.12);
    const FX = out(-11, 0, 0.3);
    const MOTOR = out(-15, 0, 0.12);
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
    // ---- an electric piano: a sine bent by another fourteen times as high (its tine) and by one its own height
    function keys(t, notes, seconds, vel) {
      notes.forEach((note, i) => {
        const f = hz(note);
        const o = ctx.createOscillator(); o.frequency.value = f;
        for (const [ratio, depth, die] of [[1, 1.1, 0.5], [14, 0.32, 0.04]]) {
          const m = ctx.createOscillator(); m.frequency.value = f * ratio;
          const g = gain(0);
          g.gain.setValueAtTime(f * depth * (0.5 + vel) * Math.min(1, 500 / f), t); g.gain.setTargetAtTime(0, t, die);
          m.connect(g); g.connect(o.frequency); m.start(t); m.stop(t + seconds + 0.5);
        }
        const g = gain(0);
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel * 0.3, t + 0.004);
        g.gain.setTargetAtTime(vel * 0.12, t + 0.004, 0.35); g.gain.setTargetAtTime(0, t + seconds, 0.05);
        chain(o, g, panner(-0.35 + i * 0.12), KEYS); o.start(t); o.stop(t + seconds + 0.5);
      });
    }
    // ---- a muted guitar: a bright pluck choked by the palm
    function guitar(t, note, vel, pan = 0.4) {
      const f = hz(note);
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
      const lp = biquad('lowpass', 2600, 1.4);
      lp.frequency.setValueAtTime(3200, t); lp.frequency.setTargetAtTime(420, t, 0.025);
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.002); g.gain.setTargetAtTime(0, t + 0.002, 0.045);
      chain(o, lp, g, panner(pan), GUITAR); o.start(t); o.stop(t + 0.4);
      const ng = gain(0); ng.gain.setValueAtTime(vel * 0.3, t); ng.gain.setTargetAtTime(0, t, 0.006);
      noiseAt(t, 0.04, biquad('bandpass', 2400, 1), ng, panner(pan), GUITAR);
    }
    // ---- the lead: a hollow voice that glides from the note before, with a late shake
    let leadWas = null;
    function lead(t, note, sixteenths, vel) {
      const f = hz(note), len = sixteenths * STEP;
      const o = ctx.createOscillator(); o.type = 'square';
      const o2 = ctx.createOscillator(); o2.type = 'triangle';
      for (const one of [o, o2]) { one.frequency.setValueAtTime(leadWas ?? f * 0.94, t); one.frequency.exponentialRampToValueAtTime(f, t + 0.045); }
      const shake = ctx.createOscillator(); shake.frequency.value = 5.6;
      const much = gain(0); much.gain.setValueAtTime(0, t + 0.12); much.gain.linearRampToValueAtTime(f * 0.007, t + 0.35);
      shake.connect(much); much.connect(o.frequency); much.connect(o2.frequency);
      const lp = biquad('lowpass', 1900, 0.8);
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.012);
      g.gain.setTargetAtTime(vel * 0.7, t + 0.012, 0.15); g.gain.setTargetAtTime(0, t + len - 0.02, 0.035);
      o.connect(gain(0.35)).connect(lp); o2.connect(lp); chain(lp, g, panner(-0.1), LEAD);
      for (const one of [o, o2, shake]) { one.start(t); one.stop(t + len + 0.3); }
      leadWas = f;
    }
    // ---- brass, short: saws through a filter that opens as they are blown
    function brass(t, notes, seconds, vel) {
      notes.forEach((note, i) => {
        for (const cents of [-6, 6]) {
          const o = ctx.createOscillator(); o.type = 'sawtooth'; o.detune.value = cents;
          o.frequency.setValueAtTime(hz(note) * 0.985, t); o.frequency.linearRampToValueAtTime(hz(note), t + 0.03);
          const lp = biquad('lowpass', 500, 0.9);
          lp.frequency.setValueAtTime(500, t); lp.frequency.linearRampToValueAtTime(3300, t + 0.05); lp.frequency.setTargetAtTime(1300, t + 0.05, 0.12);
          const g = gain(0);
          g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel * 0.2, t + 0.018); g.gain.setTargetAtTime(0, t + seconds, 0.045);
          chain(o, lp, g, panner((i - 1.5) * 0.3), BRASS); o.start(t); o.stop(t + seconds + 0.4);
        }
      });
    }
    // ---- the aircraft: a shape of [seconds, how fast 0 to 1, how loud] followed by four motors, or by a rotor
    function motors(t0, shape, { top = 520, pan = [0, 0] } = {}) {
      const end = t0 + shape[shape.length - 1][0];
      const p = panner(pan[0]); p.pan.setValueAtTime(pan[0], t0); p.pan.linearRampToValueAtTime(pan[1], end);
      p.connect(MOTOR);
      for (const apart of [0.985, 0.996, 1.006, 1.017]) {
        const o = ctx.createOscillator(); o.type = 'sawtooth';
        const lp = biquad('lowpass', 900, 1);
        const g = gain(0);
        shape.forEach(([at, fast, loud], i) => {
          const f = Math.max(30, top * apart * fast);
          const now = t0 + at;
          if (i) { o.frequency.exponentialRampToValueAtTime(f, now); lp.frequency.exponentialRampToValueAtTime(f * 3.2, now); g.gain.linearRampToValueAtTime(loud * 0.16, now); }
          else { o.frequency.setValueAtTime(f, now); lp.frequency.setValueAtTime(f * 3.2, now); g.gain.setValueAtTime(loud * 0.16, now); }
        });
        chain(o, lp, g, p); o.start(t0); o.stop(end + 0.05);
      }
    }
    function rotor(t0, shape) {
      const end = t0 + shape[shape.length - 1][0];
      const chop = gain(0.5);
      const beat = ctx.createOscillator(); const half = gain(0.5); beat.connect(half); half.connect(chop.gain);
      const thud = ctx.createOscillator(); thud.type = 'triangle';
      const g = gain(0);
      shape.forEach(([at, fast, loud], i) => {
        const f = 86 * fast;
        const now = t0 + at;
        if (i) { beat.frequency.exponentialRampToValueAtTime(f, now); thud.frequency.exponentialRampToValueAtTime(f, now); g.gain.linearRampToValueAtTime(loud, now); }
        else { beat.frequency.setValueAtTime(f, now); thud.frequency.setValueAtTime(f, now); g.gain.setValueAtTime(loud, now); }
      });
      noiseAt(t0, end - t0, biquad('bandpass', 520, 0.7), chop, gain(1.1), g);
      chain(thud, gain(0.5), g); g.connect(MOTOR);
      beat.start(t0); thud.start(t0); beat.stop(end); thud.stop(end);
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
    function knock(t, vel) {
      tone(t, 190, 95, 0.12, 0.8 * vel, 'triangle');
      hiss(t, 900, 500, 0.05, 0.35 * vel, { q: 1 });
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
    function snare(t, vel) {
      tone(t, 235, 165, 0.09, vel * 0.8, 'triangle', KIT);
      const g = gain(0); g.gain.setValueAtTime(vel * 0.8, t); g.gain.setTargetAtTime(0, t, 0.055);
      noiseAt(t, 0.4, biquad('highpass', 1500, 0.7), biquad('lowpass', 9000, 0.6), g, KIT);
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
    /** The electric piano's rhythm over a bar, from one step to another. */
    function chords(bar, vel, { from = 0, to = 16 } = {}) {
      for (const [s, long, hard] of COMP[bar % 2]) if (s >= from && s < to) keys(T(bar, s), chordOf(bar).keys, long * STEP, vel * hard);
    }
    /** The bass walking: the root, its octave, the fifth and the way to the next. */
    function walk(bar, vel = 0.6, { from = 0, to = 16 } = {}) {
      const [root, fifth, on] = chordOf(bar).bass;
      for (const [s, note, long, hard] of [[0, root, 3, 1], [3, root, 1, 0.55], [6, raise(root, 12), 1, 0.6], [8, fifth, 3, 0.85], [11, root, 1, 0.55], [14, on, 2, 0.8]]) if (s >= from && s < to) bass(T(bar, s), note, long, vel * hard);
    }
    function pick(bar, vel, { from = 0, to = 16 } = {}) {
      const { keys: notes } = chordOf(bar);
      const order = [0, 2, 1, 3, 2, 0, 3, 1];
      for (let s = from; s < to; s += 1) if (s % 4 !== 3) guitar(T(bar, s) + (rand() - 0.5) * 0.006, notes[order[s % 8]], vel * (s % 4 ? 0.65 : 1), s % 2 ? 0.45 : 0.25);
    }
    function kit(bar, level = 1, { from = 0, to = 16 } = {}) {
      const on = (s) => s >= from && s < to;
      for (const [s, v] of [[0, 0.85], [7, 0.5], [10, 0.75]]) if (on(s)) kick(T(bar, s), v * level);
      for (const s of [4, 12]) if (on(s)) snare(T(bar, s), 0.42 * level);
      for (const s of [9, 15]) if (on(s)) snare(T(bar, s), 0.09 * level);
      for (let s = 0; s < 16; s += 1) if (on(s)) shaker(T(bar, s), (s % 4 === 2 ? 0.2 : s % 2 ? 0.08 : 0.13) * level, 0.35 - (s % 2) * 0.2);
    }

    // 1-2: the electric piano, the pad put down, the motors spun up and away.
    keys(T(1), CHORDS.D.keys, 0.7, 0.6);
    keys(T(1, 6), CHORDS.D.keys, 0.15, 0.4);
    knock(PLACED, 1.1); boom(PLACED, 0.2);
    keys(PLACED, CHORDS.D.keys, 0.35, 0.8);
    bass(PLACED, 'D2', 6, 0.5);
    motors(MOTORS, [[0, 0.1, 0], [0.12, 0.3, 0.5], [0.6, 0.66, 0.8], [1.2, 0.95, 1], [1.8, 0.8, 0.7], [2.3, 0.8, 0]], { top: 560, pan: [-0.2, 0.2] });
    chords(2, 0.7); walk(2, 0.45, { from: 6 });
    for (let s = 8; s < 16; s += 2) shaker(T(2, s), 0.1);

    // 3-4: the sticks: guitar, bass, rim and shaker.
    for (const bar of [3, 4]) {
      chords(bar, 0.75); walk(bar, 0.55); pick(bar, 0.3);
      for (const s of [4, 12]) rim(T(bar, s), 0.34);
      for (const s of [0, 10]) kick(T(bar, s), 0.5);
      for (let s = 0; s < 16; s += 2) shaker(T(bar, s), s % 4 ? 0.15 : 0.09);
    }
    motors(T(3), [[0, 0.8, 0], [0.3, 0.84, 0.28], [1.2, 0.9, 0.34], [2.1, 0.8, 0.28], [3, 0.92, 0.34], [4, 0.82, 0]], { top: 700, pan: [-0.4, 0.4] });

    // 5: the climb: the snare rolling up, the brass by steps, the motors rising.
    chords(5, 0.8, { to: 8 }); pick(5, 0.32); bass(T(5), 'A1', 8, 0.55); bass(T(5, 8), 'A1', 7, 0.6);
    for (let s = 0; s < 16; s += s < 8 ? 2 : 1) snare(T(5, s), 0.08 + 0.022 * s);
    [[8, ['E4', 'A4']], [10, ['G4', 'B4']], [12, ['A4', 'D5']], [14, ['B4', 'E5']]].forEach(([s, notes], i) => brass(T(5, s), notes, 0.13, 0.5 + i * 0.12));
    motors(T(5, 10), [[0, 0.75, 0], [0.15, 0.8, 0.7], [0.45, 1.5, 1.2], [0.8, 1.1, 0.7], [1.2, 0.7, 0.7], [1.6, 0.95, 0]], { top: 560, pan: [-0.5, 0.5] });
    riser(T(5), FLIP, 0.2);

    // 6: upside down on the downbeat: a crash, a boom, the brass, and the beat.
    crash(FLIP, 0.45); boom(FLIP, 0.5);
    brass(FLIP, ['D4', 'A4', 'C5', 'E5'], 0.3, 0.9);
    hiss(FLIP - 0.1, 700, 3200, 0.4, 0.5, { q: 0.8, rise: 0.12 });
    chords(6, 0.85, { from: 4 }); walk(6); pick(6, 0.3, { from: 4 }); kit(6);

    // 7: the tune, the motors coming at the wall.
    chords(7, 0.85); walk(7); pick(7, 0.3); kit(7);
    motors(T(7), [[0, 0.8, 0], [0.4, 0.85, 0.4], [1.3, 0.95, 0.6], [2, 1.25, 1.1], [2.03, 0.4, 0]], { top: 560, pan: [-0.6, 0.6] });

    // 8: into the wall: everything stops but the bits on the floor; two beats later the band goes on.
    knock(WALL, 1.6); boom(WALL, 0.45); snare(WALL, 0.5);
    hiss(WALL, 3000, 900, 0.12, 0.9, { q: 0.7 });
    tone(WALL + 0.01, 1500, 380, 0.1, 0.4, 'square');
    [[0.24, 'F#6', 0.4], [0.37, 'C#6', -0.3], [0.52, 'A6', 0.2], [0.6, 'E6', -0.1], [0.73, 'F#6', 0.35]].forEach(([after, note, p], i) => { bell(WALL + after, hz(note) * 1.02, 0.17 - i * 0.02, 0.25, p); rim(WALL + after, 0.24 - i * 0.03, p); });
    keys(T(8, 8), CHORDS.G.keys, 0.3, 0.85); brass(T(8, 12), ['D4', 'G4', 'B4'], 0.12, 0.55); brass(T(8, 14), ['E4', 'A4', 'D5'], 0.12, 0.65);
    walk(8, 0.6, { from: 8 }); pick(8, 0.3, { from: 8 }); kit(8, 1, { from: 8 });

    // 6-10: the lead over it.
    TUNE.forEach((bar, i) => bar.forEach(([s, note, long]) => lead(T(6 + i, s), note, long, 0.32)));

    // 9-10: the helicopter's beat under the band; its motor cut, the rotor running down, and down.
    chords(9, 0.85); walk(9); pick(9, 0.3); kit(9);
    chords(10, 0.8); walk(10); pick(10, 0.3); kit(10, 1, { to: 7 }); kit(10, 0.9, { from: 9 });
    rotor(T(9), [[0, 1, 0], [0.25, 1, 0.75], [CUT - T(9), 1, 0.8], [CUT - T(9) + 0.5, 0.86, 0.6], [DOWN - T(9) - 0.35, 0.8, 0.7], [DOWN - T(9), 0.55, 0.6], [DOWN - T(9) + 1.0, 0.2, 0]]);
    tone(CUT, 900, 240, 0.3, 0.28, 'triangle');
    knock(DOWN, 0.8);
    bell(DOWN + 0.07, 'A5', 0.3, 1.4, -0.2); bell(DOWN + 0.19, 'D6', 0.3, 1.8, 0.2);
    pad(T(9), CHORDS.Bm.pad, 2, 0.08); pad(T(10), CHORDS.C.pad, 2, 0.08);

    // 11: the kit drops out. 12: the build.
    chords(11, 0.75); pad(T(11), CHORDS.G.pad, 2, 0.12); pick(11, 0.22); bass(T(11), 'G1', 14, 0.5);
    chords(12, 0.85); pad(T(12), CHORDS.As.pad, 1.95, 0.14); pick(12, 0.32); bass(T(12), 'A1', 8, 0.5); bass(T(12, 8), 'A1', 8, 0.55);
    for (let s = 0; s < 16; s += s < 8 ? 2 : 1) snare(T(12, s), 0.07 + 0.024 * s);
    [[8, ['E4', 'A4']], [10, ['G4', 'B4']], [12, ['A4', 'D5']], [14, ['C#5', 'E5']]].forEach(([s, notes], i) => brass(T(12, s), notes, 0.13, 0.5 + i * 0.12));
    riser(T(12), T(13), 0.3);

    // 13: the arrival, ringing out; a last lift off, away to one side.
    crash(T(13), 0.45); boom(T(13), 0.5); kick(T(13), 0.9);
    brass(T(13), ['D4', 'A4', 'C#5', 'F#5'], 0.45, 0.95);
    keys(T(13), CHORDS.E.keys, 3, 0.9); pad(T(13), CHORDS.E.pad, 4, 0.13); bass(T(13), 'D2', 14, 0.6);
    ['D5', 'F#5', 'A5', 'C#6', 'E6', 'A6'].forEach((note, i) => bell(T(13, 2) + i * 0.125, note, 0.3, 2, -0.4 + i * 0.16));
    leadWas = null;
    [[8, 'A4', 2], [10, 'D5', 2], [12, 'E5', 2], [14, 'F#5', 8]].forEach(([s, note, long]) => lead(T(13, s), note, long, 0.26));
    keys(T(14, 8), CHORDS.E.keys, 1.4, 0.5); bass(T(14), 'D2', 14, 0.4);
    motors(T(13, 8), [[0, 0.6, 0], [0.4, 0.85, 0.35], [1.6, 0.95, 0.3], [3, 0.9, 0]], { top: 560, pan: [0, 0.9] });
    keys(T(15, 2), ['D4', 'A4'], 0.6, 0.35);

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
