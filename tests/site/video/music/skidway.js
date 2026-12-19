/* Skidway's theme: the composition and its synthesis, for the kart game's 30 s video.
 *
 * Runs in a page, as synth.js and glasswell.js do, and answers to the same
 * calls: window.QUAR.render(30) renders it in an OfflineAudioContext (48 kHz,
 * stereo) and keeps the result for window.QUAR.readChunk(); window.QUAR.meta(30)
 * says where its bars, sections and hits fall. Everything is made here from
 * oscillators and noise computed in code; all randomness comes from seeded
 * generators.
 *
 * A toy racer's theme: 120 beats a minute in 4/4 (a sixteenth is 0.125 s; a
 * bar 2 s), in C, so that the countdown is the game's own (its lights beep C5
 * and its green C6 with G6 above, KartSounds in quar-kart.js). A bright lead
 * of two detuned squares, a plucked arpeggio, a saw bass, short brassy stabs,
 * an engine that revs, a soft pad and a kit. Fifteen bars:
 *
 *   1-2   the track is put down: the pad, the pluck, an engine idling
 *   3-4   the lights: C5 at 4, 5 and 6 s over a held G; green at 7 s (C6),
 *         the engines rev and a roll runs into
 *   5-6   the race: the full beat and the riff; a boost on bar 6's
 *         downbeat (10 s): a whoosh, a crash and the riff an octave up
 *   7-10  the tune, the stabs under it
 *   11    the kit drops out (QUAR's own demos come in)
 *   12    the build: a snare roll, a riser
 *   13-15 the arrival on the downbeat (24 s, the end card): a chequered
 *         flag's fanfare, ringing out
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

  // ------------------------------------------------------------------ harmony
  // C, A minor, F, G; a G with C above it held through the lights.
  const CHORDS = {
    C: { name: 'C', bass: 'C2', pad: ['G3', 'C4', 'E4'], stab: ['E4', 'G4', 'C5'], arp: ['C4', 'G4', 'E5', 'G4', 'C5', 'G4', 'E5', 'G4'] },
    Am: { name: 'Am', bass: 'A1', pad: ['A3', 'C4', 'E4'], stab: ['E4', 'A4', 'C5'], arp: ['A3', 'E4', 'C5', 'E4', 'A4', 'E4', 'C5', 'E4'] },
    F: { name: 'F', bass: 'F1', pad: ['A3', 'C4', 'F4'], stab: ['F4', 'A4', 'C5'], arp: ['F3', 'C4', 'A4', 'C4', 'F4', 'C4', 'A4', 'C4'] },
    G: { name: 'G', bass: 'G1', pad: ['G3', 'B3', 'D4'], stab: ['D4', 'G4', 'B4'], arp: ['G3', 'D4', 'B4', 'D4', 'G4', 'D4', 'B4', 'D4'] },
    Gsus: { name: 'Gsus4', bass: 'G1', pad: ['G3', 'C4', 'D4'], stab: ['D4', 'G4', 'C5'], arp: ['G3', 'D4', 'C5', 'D4', 'G4', 'D4', 'C5', 'D4'] },
  };
  const PROGRESSION = ['C', 'C', 'Gsus', 'Gsus', 'C', 'F', 'C', 'Am', 'F', 'G', 'F', 'G', 'C', 'C', 'C'];

  // The riff, bars 5 and 6: [step, note, sixteenths].
  const RIFF = [
    [[0, 'G4', 2], [2, 'C5', 2], [4, 'G4', 1], [6, 'E4', 1], [7, 'G4', 1], [8, 'C5', 2], [10, 'D5', 2], [12, 'E5', 4]],
    [[0, 'F5', 3], [3, 'E5', 1], [4, 'C5', 2], [6, 'A4', 2], [8, 'C5', 2], [10, 'F5', 2], [12, 'A5', 4]],
  ];
  // The tune, bars 7 to 10.
  const TUNE = [
    [[0, 'E5', 3], [3, 'D5', 1], [4, 'C5', 2], [6, 'G4', 2], [8, 'C5', 2], [10, 'D5', 2], [12, 'E5', 2], [14, 'G5', 2]],
    [[0, 'E5', 3], [3, 'D5', 1], [4, 'C5', 4], [8, 'A4', 2], [10, 'C5', 2], [12, 'E5', 4]],
    [[0, 'F5', 3], [3, 'E5', 1], [4, 'D5', 2], [6, 'C5', 2], [8, 'A4', 2], [10, 'C5', 2], [12, 'F5', 4]],
    [[0, 'G5', 2], [2, 'F5', 2], [4, 'E5', 2], [6, 'D5', 2], [8, 'B4', 2], [10, 'D5', 2], [12, 'G5', 4]],
  ];
  // The chequered flag, bar 13.
  const FANFARE = [[0, 'C5', 2], [2, 'E5', 2], [4, 'G5', 2], [6, 'C6', 10]];

  const SECTIONS = [
    { name: 'put down', from: 1, to: 2 },
    { name: 'lights', from: 3, to: 4 },
    { name: 'race', from: 5, to: 6 },
    { name: 'tune', from: 7, to: 10 },
    { name: 'drop', from: 11, to: 11 },
    { name: 'build', from: 12, to: 12 },
    { name: 'arrival', from: 13, to: 15 },
  ];
  const HITS = [
    { time: 0, what: 'the track is put down' },
    { time: 4, what: 'the first light (C5)' },
    { time: 5, what: 'the second light' },
    { time: 6, what: 'the third light' },
    { time: 7, what: 'green (C6): the engines rev' },
    { time: 8, what: 'the race: the full beat and the riff' },
    { time: 10, what: 'a boost: a whoosh, a crash, the riff an octave up' },
    { time: 12, what: 'the tune' },
    { time: 20, what: 'the kit drops out' },
    { time: 24, what: 'the arrival on the downbeat (the end card)' },
    { time: 29.92, what: 'silence' },
  ];

  function plan(version) {
    if (version !== 30) throw new Error('Skidway\'s theme has one length: 30 s');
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
    const rand = seeded(20261219);

    const gain = (v = 1) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    const biquad = (type, f, Q = 0.707, g = 0) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = Q; b.gain.value = g; return b; };
    const panner = (pan) => { const n = ctx.createStereoPanner(); n.pan.value = pan; return n; };
    const chain = (...nodes) => { for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]); return nodes[nodes.length - 1]; };

    // ---- noise, for the kit
    const noise = ctx.createBuffer(2, 4 * SR, SR);
    for (let ch = 0; ch < 2; ch++) {
      const r = seeded(7700 + ch);
      const d = noise.getChannelData(ch);
      for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
    }
    const noiseAt = (t, seconds, ...nodes) => {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      chain(src, ...nodes);
      src.start(t, rand() * 3, seconds);
      return src;
    };

    // ---- the bus: a little room, a dotted-eighth echo, no rumble, gentle glue
    const bus = gain(1);
    const hp = biquad('highpass', 30, 0.7);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 8; comp.ratio.value = 2.2; comp.attack.value = 0.015; comp.release.value = 0.22;
    chain(bus, hp, comp, ctx.destination);

    // A small bright room: decaying stereo noise, about 1.6 s.
    const ir = ctx.createBuffer(2, Math.round(2 * SR), SR);
    for (let ch = 0; ch < 2; ch++) {
      const r = seeded(4100 + ch * 31);
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / SR;
        const a = 1 - Math.exp(-2 * Math.PI * (3000 + 9000 * Math.exp(-t / 0.4)) / SR);
        lp += a * ((r() * 2 - 1) - lp);
        d[i] = lp * Math.exp(-6.9 * t / 1.6) * Math.min(1, t / 0.008) * 0.3;
      }
    }
    const reverb = gain(1);
    const conv = ctx.createConvolver(); conv.normalize = true; conv.buffer = ir;
    chain(reverb, biquad('highpass', 300, 0.7), conv, gain(dB(-6)), bus);
    const echo = gain(1);
    const dl = ctx.createDelay(1); dl.delayTime.value = 3 * STEP;
    const dr = ctx.createDelay(1); dr.delayTime.value = 3 * STEP;
    const back = gain(0.38);
    const merge = ctx.createChannelMerger(2);
    chain(echo, biquad('highpass', 500, 0.7), biquad('lowpass', 5000, 0.6), dl);
    dl.connect(merge, 0, 0); dl.connect(dr); dr.connect(merge, 0, 1); dr.connect(back); back.connect(dl);
    chain(merge, gain(dB(-9)), bus);
    const out = (level, pan = 0, toRoom = 0, toEcho = 0) => {
      const g = gain(dB(level));
      chain(g, panner(pan), bus);
      if (toRoom) g.connect(gain(toRoom)).connect(reverb);
      if (toEcho) g.connect(gain(toEcho)).connect(echo);
      return g;
    };

    const LEAD = out(-9, 0, 0.22, 0.2);
    const LEAD_HIGH = out(-17, 0, 0.3, 0.25);
    const PLUCK = out(-12, 0, 0.25, 0.15);
    const BASS = out(-6);
    const STAB = out(-15, 0, 0.3);
    const PAD = out(-22, 0, 0.6);
    const KIT = out(-6);
    const BRIGHT = out(-14, 0, 0.35);
    const ENGINE = out(-15, 0, 0.15);
    const BEEP = out(-9, 0, 0.3);

    // ---- the lead: two squares a few cents apart and a saw, the filter opening and settling, a little vibrato once held
    function lead(t, note, sixteenths, vel, bus = LEAD, pan = 0) {
      const f = hz(note), len = sixteenths * STEP;
      const p = panner(pan); p.connect(bus);
      const lp = biquad('lowpass', 2000, 1.2);
      lp.frequency.setValueAtTime(4200, t); lp.frequency.setTargetAtTime(1500, t, 0.09);
      const g = gain(0);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vel, t + 0.008);
      g.gain.setTargetAtTime(vel * 0.7, t + 0.008, 0.1);
      g.gain.setValueAtTime(vel * 0.7, t + Math.max(0.02, len - 0.03));
      g.gain.setTargetAtTime(0, t + Math.max(0.02, len - 0.03), 0.04);
      chain(lp, g, p);
      const vib = ctx.createOscillator(); vib.frequency.value = 5.6;
      const depth = gain(0); depth.gain.setValueAtTime(0, t); depth.gain.setValueAtTime(0, t + 0.15); depth.gain.linearRampToValueAtTime(f * 0.006, t + 0.4);
      vib.connect(depth);
      for (const [type, cents, level] of [['square', -7, 0.5], ['square', 7, 0.5], ['sawtooth', 0, 0.35]]) {
        const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = cents;
        depth.connect(o.frequency);
        const og = gain(level);
        o.connect(og); og.connect(lp);
        o.start(t); o.stop(t + len + 0.3);
      }
      vib.start(t); vib.stop(t + len + 0.3);
    }

    // ---- a pluck: a triangle and its octave, dying fast
    function pluck(t, note, vel, pan = 0) {
      const f = hz(note);
      const p = panner(pan); p.connect(PLUCK);
      for (const [type, ratio, level, tau] of [['triangle', 1, 1, 0.16], ['square', 2, 0.12, 0.05]]) {
        const o = ctx.createOscillator(); o.type = type; o.frequency.value = f * ratio;
        const g = gain(0);
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel * level, t + 0.002); g.gain.setTargetAtTime(0, t + 0.002, tau);
        chain(o, biquad('lowpass', 5000, 0.7), g, p);
        o.start(t); o.stop(t + tau * 8);
      }
    }

    // ---- the bass: a saw and a sine below it, its filter closing
    function bass(t, note, sixteenths, vel, ring = 0) {
      const f = hz(note), len = sixteenths * STEP;
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
      const s = ctx.createOscillator(); s.frequency.value = f;
      const lp = biquad('lowpass', 600, 1.4);
      lp.frequency.setValueAtTime(1800, t); lp.frequency.setTargetAtTime(320, t, 0.06);
      const g = gain(0);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vel, t + 0.005);
      g.gain.setTargetAtTime(vel * 0.65, t + 0.005, 0.1);
      if (ring) g.gain.setTargetAtTime(0, t + 0.3, ring);
      else g.gain.setTargetAtTime(0, t + len - 0.02, 0.025);
      const sg = gain(0.7);
      o.connect(lp); lp.connect(g); s.connect(sg); sg.connect(g); g.connect(BASS);
      o.start(t); s.start(t); o.stop(t + len + (ring ? ring * 7 : 0.25)); s.stop(t + len + (ring ? ring * 7 : 0.25));
    }

    // ---- a brassy stab: saws through a filter that opens and shuts in a moment
    function stab(t, notes, vel, sixteenths = 1) {
      const len = sixteenths * STEP;
      for (const note of notes) {
        for (const cents of [-9, 9]) {
          const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz(note); o.detune.value = cents;
          const lp = biquad('lowpass', 900, 0.9);
          lp.frequency.setValueAtTime(3500, t); lp.frequency.setTargetAtTime(900, t, 0.05);
          const g = gain(0);
          g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.006); g.gain.setTargetAtTime(0, t + len * 0.6, 0.05);
          chain(o, lp, g, panner(cents < 0 ? -0.4 : 0.4), STAB);
          o.start(t); o.stop(t + len + 0.4);
        }
      }
    }

    // ---- a soft pad
    function pad(t0, t1, notes, vel) {
      for (const note of notes) {
        for (const cents of [-6, 6]) {
          const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = hz(note); o.detune.value = cents;
          const g = gain(0);
          g.gain.setValueAtTime(0, t0);
          g.gain.linearRampToValueAtTime(vel, t0 + 0.6);
          g.gain.setValueAtTime(vel, t1);
          g.gain.setTargetAtTime(0, t1, 0.35);
          chain(o, biquad('lowpass', 1800, 0.5), g, panner(cents < 0 ? -0.35 : 0.35), PAD);
          o.start(t0); o.stop(t1 + 2);
        }
      }
    }

    // ---- the countdown, as the game beeps it: a sine and a softer one an octave and a fifth above
    function beep(t, note, seconds, vel) {
      for (const [ratio, level, type] of [[1, 1, 'sine'], [1.5, 0.3, 'triangle'], [2, 0.18, 'sine']]) {
        const o = ctx.createOscillator(); o.type = type; o.frequency.value = hz(note) * ratio;
        const g = gain(0);
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel * level, t + 0.005);
        g.gain.setValueAtTime(vel * level, t + seconds * 0.7); g.gain.setTargetAtTime(0, t + seconds * 0.7, 0.05);
        chain(o, g, BEEP);
        o.start(t); o.stop(t + seconds + 0.4);
      }
    }

    // ---- an engine: a saw and a square a fifth apart through a filter, its pitch from `f0` to `f1`, a throb on top
    function engine(t0, t1, f0, f1, vel, pan = 0) {
      const lp = biquad('lowpass', 500, 2);
      lp.frequency.setValueAtTime(f0 * 6, t0); lp.frequency.exponentialRampToValueAtTime(f1 * 9, t1);
      const g = gain(0);
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vel, t0 + 0.05);
      g.gain.setValueAtTime(vel, t1 - 0.1); g.gain.linearRampToValueAtTime(0, t1);
      const throb = ctx.createOscillator(); throb.frequency.value = 22;
      const tg = gain(0.35); throb.connect(tg);
      const am = gain(0.65); tg.connect(am.gain);
      chain(lp, am, g, panner(pan), ENGINE);
      for (const [type, ratio, level] of [['sawtooth', 1, 0.7], ['square', 1.5, 0.3]]) {
        const o = ctx.createOscillator(); o.type = type;
        o.frequency.setValueAtTime(f0 * ratio, t0); o.frequency.exponentialRampToValueAtTime(f1 * ratio, t1);
        const og = gain(level); o.connect(og); og.connect(lp);
        o.start(t0); o.stop(t1 + 0.05);
      }
      throb.start(t0); throb.stop(t1 + 0.05);
    }

    // ---- the kit
    function kick(t, vel) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(160, t); o.frequency.exponentialRampToValueAtTime(46, t + 0.08);
      const g = gain(0);
      g.gain.setValueAtTime(vel, t); g.gain.setTargetAtTime(0, t + 0.01, 0.1);
      chain(o, g, KIT); o.start(t); o.stop(t + 0.7);
      const c = gain(0); c.gain.setValueAtTime(vel * 0.35, t); c.gain.setTargetAtTime(0, t, 0.003);
      noiseAt(t, 0.02, biquad('highpass', 2200, 0.7), c, KIT);
    }
    function snare(t, vel, pan = 0) {
      const o = ctx.createOscillator(); o.type = 'triangle';
      o.frequency.setValueAtTime(240, t); o.frequency.exponentialRampToValueAtTime(170, t + 0.06);
      const og = gain(0); og.gain.setValueAtTime(vel * 0.55, t); og.gain.setTargetAtTime(0, t, 0.04);
      chain(o, og, panner(pan), KIT); o.start(t); o.stop(t + 0.3);
      const g = gain(0); g.gain.setValueAtTime(vel, t); g.gain.setTargetAtTime(0, t + 0.005, 0.07);
      noiseAt(t, 0.35, biquad('bandpass', 2600, 0.8), biquad('highshelf', 6000, 0.7, 3), g, panner(pan), KIT);
    }
    function hat(t, vel, pan = 0.25, open = false) {
      const g = gain(0); g.gain.setValueAtTime(vel, t); g.gain.setTargetAtTime(0, t, open ? 0.12 : 0.02);
      noiseAt(t, open ? 0.5 : 0.15, biquad('highpass', 8000, 0.7), g, panner(pan), KIT);
    }
    function crash(t, vel) {
      const g = gain(0); g.gain.setValueAtTime(vel, t); g.gain.setTargetAtTime(0, t + 0.01, 0.75);
      noiseAt(t, 3.5, biquad('highpass', 4000, 0.7), biquad('lowpass', 13000, 0.5), g, BRIGHT);
    }
    function riser(t0, t1, vel) {
      const bp = biquad('bandpass', 400, 1.8);
      bp.frequency.setValueAtTime(400, t0); bp.frequency.exponentialRampToValueAtTime(7500, t1);
      const g = gain(0);
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vel, t1 - 0.01); g.gain.linearRampToValueAtTime(0, t1);
      noiseAt(t0, t1 - t0 + 0.05, bp, g, BRIGHT);
    }
    // A boost: air rushing past, swept up and dying away.
    function whoosh(t, vel) {
      const bp = biquad('bandpass', 500, 1.2);
      bp.frequency.setValueAtTime(500, t); bp.frequency.exponentialRampToValueAtTime(5500, t + 0.35); bp.frequency.exponentialRampToValueAtTime(1800, t + 1.4);
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.12); g.gain.setTargetAtTime(0, t + 0.3, 0.35);
      noiseAt(t, 2.2, bp, g, BRIGHT);
    }
    function boom(t, vel) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(72, t); o.frequency.exponentialRampToValueAtTime(36, t + 0.8);
      const g = gain(0); g.gain.setValueAtTime(vel, t); g.gain.setTargetAtTime(0, t + 0.02, 0.45);
      chain(o, g, BASS); o.start(t); o.stop(t + 3);
    }

    // ------------------------------------------------------------------ the arrangement
    const chordOf = (bar) => CHORDS[PROGRESSION[bar - 1]];

    // The pad: under the putting down and the lights, the tune, the drop and the end.
    pad(T(1), T(5), CHORDS.C.pad, 0.075);
    for (let bar = 7; bar <= 12; bar++) pad(T(bar), T(bar + 1), chordOf(bar).pad, bar === 11 ? 0.06 : 0.03);
    pad(T(13), T(15, 8), CHORDS.C.pad, 0.065);

    // 1-2: an engine idling, the pluck coming in on bar 2, a riser into the lights.
    // The track put down: a soft thud and a shimmer.
    boom(T(1), 0.4);
    crash(T(1), 0.12);
    engine(T(1), T(3), 38, 40, 0.38, -0.2);
    chordOf(1).arp.forEach((note, i) => pluck(T(1, i * 2), note, 0.18 + 0.03 * i, i % 2 ? 0.3 : -0.3));
    chordOf(2).arp.forEach((note, i) => pluck(T(2, i * 2), note, 0.28 + 0.03 * i, i % 2 ? 0.3 : -0.3));
    for (let s = 0; s < 16; s += 2) hat(T(2, s), 0.06 + 0.005 * s, 0.25);
    bass(T(2), 'C2', 8, 0.35);
    bass(T(2, 8), 'C2', 8, 0.4);
    riser(T(2, 8), T(3), 0.2);

    // 3-4: the lights over a held G: kick on the half bar, hats ticking, the bass on G in eighths, filtered.
    for (let bar = 3; bar <= 4; bar++) {
      for (const s of [0, 8]) kick(T(bar, s), 0.75);
      for (let s = 2; s < 16; s += 4) hat(T(bar, s), 0.18);
      for (let s = 0; s < 16; s += 2) bass(T(bar, s), 'G1', 2, 0.42);
      chordOf(bar).arp.forEach((note, i) => pluck(T(bar, i * 2), note, 0.16, i % 2 ? 0.3 : -0.3));
    }
    beep(T(3), 'C5', 0.18, 0.5);
    beep(T(3, 8), 'C5', 0.18, 0.5);
    beep(T(4), 'C5', 0.18, 0.5);
    beep(T(4, 8), 'C6', 0.45, 0.6);
    // Green: the engines rev, a crash, a roll into the race.
    engine(T(4, 8), T(5, 4), 55, 150, 0.4, -0.25);
    engine(T(4, 9), T(5, 4), 60, 165, 0.3, 0.3);
    crash(T(4, 8), 0.4);
    for (let s = 12; s < 16; s++) snare(T(4, s), 0.3 + 0.1 * (s - 12), (rand() - 0.5) * 0.3);

    // 5-10 and 12: the stabs on the off-beats, the bass in driving eighths.
    for (let bar = 5; bar <= 12; bar++) {
      const chord = chordOf(bar);
      if (bar !== 11) for (const s of [2, 6, 10, 14]) stab(T(bar, s), chord.stab, bar >= 7 ? 0.11 : 0.09);
      const root = midi(chord.bass);
      if (bar === 11) {
        bass(T(bar), noteName(root), 16, 0.5);
        continue;
      }
      for (let s = 0; s < 16; s += 2) bass(T(bar, s), noteName(root + (s % 4 === 2 ? 12 : 0)), 2, s % 4 ? 0.5 : 0.62);
    }
    bass(T(13), 'C2', 40, 0.75, 1.1);

    // The kit: four on the floor, the snare on two and four; bar 11 bare; bar 12 a roll.
    for (let bar = 5; bar <= 12; bar++) {
      if (bar === 11) {
        for (let s = 0; s < 16; s += 2) hat(T(bar, s), 0.12, 0.25);
        continue;
      }
      for (const s of [0, 4, 8, 12]) kick(T(bar, s), 0.95);
      if (bar === 12) {
        for (let s = 0; s < 16; s += s < 8 ? 2 : 1) snare(T(bar, s), 0.2 + 0.45 * (s / 16), (rand() - 0.5) * 0.4);
      } else {
        snare(T(bar, 4), 0.62); snare(T(bar, 12), 0.62);
        if (bar % 2 === 0) snare(T(bar, 15), 0.25);
      }
      for (let s = 0; s < 16; s++) hat(T(bar, s), s % 4 === 2 ? 0.2 : s % 2 ? 0.08 : 0.12, 0.25, s === 14 && bar % 2 === 0);
    }

    // 5-6: the riff; bar 6 an octave up after the boost on its downbeat.
    crash(T(5), 0.45);
    RIFF[0].forEach(([step, note, len]) => lead(T(5, step), note, len, 0.5));
    whoosh(T(5, 12), 0.5);
    crash(T(6), 0.55);
    boom(T(6), 0.5);
    engine(T(6), T(6, 6), 120, 220, 0.3, 0.2);
    RIFF[1].forEach(([step, note, len]) => {
      lead(T(6, step), note, len, 0.5);
      lead(T(6, step), raise(note, 12), len, 0.28, LEAD_HIGH, 0.15);
    });

    // 7-10: the tune; the pluck above it from bar 9.
    crash(T(7), 0.3);
    TUNE.forEach((bar, i) => bar.forEach(([step, note, len]) => {
      lead(T(7 + i, step), note, len, 0.55);
      if (i >= 2) lead(T(7 + i, step), raise(note, 12), len, 0.2, LEAD_HIGH, -0.15);
    }));
    for (let bar = 9; bar <= 10; bar++) chordOf(bar).arp.forEach((note, i) => pluck(T(bar, i * 2 + 1), raise(note, 12), 0.1, i % 2 ? 0.4 : -0.4));

    // 11: the tune's first bar again, softly.
    TUNE[0].forEach(([step, note, len]) => lead(T(11, step), note, len, 0.28));
    // 12: the build.
    riser(T(12), T(13), 0.36);
    engine(T(12, 8), T(13), 60, 200, 0.3, 0);

    // 13: the arrival: the chequered flag's fanfare, the stab and the bells, ringing out.
    crash(T(13), 0.6);
    boom(T(13), 0.65);
    kick(T(13), 1);
    stab(T(13), ['C4', 'E4', 'G4', 'C5'], 0.16, 2);
    FANFARE.forEach(([step, note, len]) => {
      lead(T(13, step), note, len, 0.55);
      lead(T(13, step), raise(note, 12), len, 0.2, LEAD_HIGH);
    });
    for (const [i, note] of ['C5', 'E5', 'G5', 'C6', 'E6', 'G6'].entries()) pluck(T(13, 8 + i), note, 0.22, -0.5 + i * 0.2);
    beep(T(14), 'C6', 0.4, 0.22);
    pad(T(14), T(15, 12), ['C4', 'E4', 'G4', 'C5'], 0.06);
    for (const [i, note] of ['G5', 'E5', 'C5', 'G4'].entries()) pluck(T(14, 8 + i * 2), note, 0.14 - 0.02 * i, 0.4 - i * 0.25);


    // ---- render
    const t0 = performance.now();
    const buf = await ctx.startRendering();
    last = { buf, plan: p };
    return { version, frames: buf.length, channels: 2, latency, renderMs: Math.round(performance.now() - t0), seconds: p.seconds, summary: summary(buf, latency, p) };
  }

  function noteName(m) {
    const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
    return names[m % 12] + (Math.floor(m / 12) - 1);
  }
  const raise = (note, semitones) => noteName(midi(note) + semitones);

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
