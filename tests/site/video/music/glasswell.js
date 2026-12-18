/* Glasswell's theme: the composition and its synthesis, for the game's 30 s video.
 *
 * Runs in a page, as synth.js does, and answers to the same calls:
 * window.QUAR.render(30) renders it in an OfflineAudioContext (48 kHz, stereo)
 * and keeps the result for window.QUAR.readChunk(); window.QUAR.meta(30) says
 * where its bars, sections and hits fall. Everything is made here from
 * oscillators and noise computed in code; all randomness comes from seeded
 * generators.
 *
 * Lighter than QUAR's theme: 120 beats a minute in 4/4 (a sixteenth is
 * 0.125 s, 6000 frames; a bar 2 s, 96000 frames), in D, on the game's own
 * pentatonic scale. A marimba and the game's struck glass (the same partials
 * as its chimes, glasswell-sounds.ts), a round bass, a soft pad and a small
 * kit. Fifteen bars:
 *
 *   1-2   the well appears: a glass chime, the pad, the marimba stealing in
 *   3-6   the pulse: bass, kit and marimba; a run up the glass into bar 6
 *   6     a layer clears (10 s): a crash, a glass chord and a shower of pings
 *   7-10  the tune on the marimba, the glass above it from bar 9
 *   11    the kit drops out (QUAR's own demos come in)
 *   12    the build: claps doubling, a riser
 *   13-15 the arrival on the downbeat (24 s, the end card), ringing out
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
  // D, B minor, G, A: the upper voices hardly move (A, B, D, E, F# are the
  // game's own scale), the bass carries the changes.
  const CHORDS = {
    D: { name: 'Dadd9', bass: 'D2', pad: ['A3', 'D4', 'E4', 'F#4'], arp: ['D4', 'A4', 'E5', 'A4', 'F#5', 'A4', 'E5', 'A4'] },
    Bm: { name: 'Bm7', bass: 'B1', pad: ['A3', 'B3', 'D4', 'F#4'], arp: ['B3', 'F#4', 'D5', 'F#4', 'E5', 'F#4', 'D5', 'F#4'] },
    G: { name: 'Gmaj9', bass: 'G1', pad: ['A3', 'B3', 'D4', 'F#4'], arp: ['G3', 'D4', 'B4', 'D4', 'A4', 'D4', 'B4', 'D4'] },
    A: { name: 'Asus4', bass: 'A1', pad: ['A3', 'B3', 'D4', 'E4'], arp: ['A3', 'E4', 'B4', 'E4', 'D5', 'E4', 'B4', 'E4'] },
  };
  // A bar each: D under the chime, round the four for the pulse and the
  // tune, G and A for the drop and the build, and home to D.
  const PROGRESSION = ['D', 'D', 'D', 'Bm', 'G', 'A', 'D', 'Bm', 'G', 'A', 'G', 'A', 'D', 'D', 'D'];

  // The tune, bars 7 to 10: [step, note, sixteenths].
  const TUNE = [
    [[0, 'F#5', 2], [2, 'A5', 2], [4, 'F#5', 2], [6, 'E5', 2], [8, 'D5', 3], [11, 'E5', 1], [12, 'F#5', 4]],
    [[0, 'D5', 2], [2, 'B4', 2], [4, 'D5', 2], [6, 'E5', 2], [8, 'F#5', 4], [12, 'E5', 2], [14, 'D5', 2]],
    [[0, 'B4', 2], [2, 'D5', 2], [4, 'E5', 2], [6, 'D5', 2], [8, 'B4', 3], [11, 'A4', 1], [12, 'B4', 4]],
    [[0, 'A4', 2], [2, 'B4', 2], [4, 'D5', 2], [6, 'E5', 2], [8, 'E5', 2], [10, 'F#5', 2], [12, 'A5', 4]],
  ];
  // The glass above it, bars 9 and 10.
  const ABOVE = [
    [[0, 'D6', 6], [6, 'B5', 2], [8, 'A5', 8]],
    [[0, 'E6', 6], [6, 'D6', 2], [8, 'F#6', 8]],
  ];
  // The glass's chime as the well appears, bars 1 and 2.
  const CHIME = [
    [[0, 'D5'], [0, 'A5'], [4, 'E5'], [6, 'F#5'], [8, 'A5'], [12, 'B5']],
    [[0, 'A5'], [4, 'F#5'], [6, 'E5'], [8, 'D5'], [10, 'E5'], [14, 'A4']],
  ];
  // A run up the scale, sixteenth by sixteenth.
  const RUN = ['D5', 'E5', 'F#5', 'A5', 'B5', 'D6', 'E6', 'F#6'];
  const SCALE_HIGH = ['D6', 'E6', 'F#6', 'A6', 'B6', 'D7', 'E7', 'F#7'];

  const SECTIONS = [
    { name: 'appears', from: 1, to: 2 },
    { name: 'pulse', from: 3, to: 6 },
    { name: 'tune', from: 7, to: 10 },
    { name: 'drop', from: 11, to: 11 },
    { name: 'build', from: 12, to: 12 },
    { name: 'arrival', from: 13, to: 15 },
  ];
  const HITS = [
    { time: 0, what: 'the glass chime: the well appears' },
    { time: 4, what: 'the pulse comes in' },
    { time: 10, what: 'a layer clears: crash, glass chord, a shower of pings' },
    { time: 12, what: 'the tune' },
    { time: 20, what: 'the kit drops out' },
    { time: 24, what: 'the arrival on the downbeat (the end card)' },
    { time: 29.92, what: 'silence' },
  ];

  function plan(version) {
    if (version !== 30) throw new Error('Glasswell\'s theme has one length: 30 s');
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
    const rand = seeded(20261218);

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

    const MARIMBA = out(-6, 0, 0.25, 0.12);
    const MARIMBA_LEAD = out(-3, 0.05, 0.3, 0.2);
    const GLASS = out(-11, 0, 0.55, 0.35);
    const BASS = out(-5);
    const PAD = out(-21, 0, 0.6);
    const KIT = out(-6);
    const BRIGHT = out(-14, 0, 0.35);

    // ---- a marimba: a struck bar, its tuned partials (1, 3.93, 9.2) dying fast, a mallet's tap
    function marimba(t, note, vel, bus, pan = 0) {
      const f = hz(note);
      const tau = Math.min(0.9, 0.42 * Math.pow(440 / f, 0.45));
      const p = panner(pan);
      p.connect(bus);
      for (const [ratio, level, k] of [[1, 1, 1], [3.93, 0.32, 0.22], [9.2, 0.09, 0.08]]) {
        if (f * ratio > 16000) continue;
        const o = ctx.createOscillator(); o.frequency.value = f * ratio;
        const g = gain(0);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(vel * level, t + 0.003);
        g.gain.setTargetAtTime(0, t + 0.003, tau * k);
        chain(o, g, p);
        o.start(t); o.stop(t + tau * k * 7 + 0.05);
      }
      const tap = gain(0);
      tap.gain.setValueAtTime(vel * 0.25, t); tap.gain.setTargetAtTime(0, t, 0.004);
      noiseAt(t, 0.04, biquad('bandpass', Math.min(9000, f * 3), 1.5), tap, p);
    }

    // ---- struck glass, as the game strikes it: a few inharmonic partials, each at its own rate
    function glass(t, note, vel, ring = 1.2, pan = 0, bus = GLASS) {
      const f = hz(note);
      const p = panner(pan);
      p.connect(bus);
      for (const [ratio, level, k] of [[1, 1, 1], [2.32, 0.42, 0.55], [4.25, 0.18, 0.3], [6.63, 0.07, 0.2]]) {
        if (f * ratio > 17000) continue;
        const o = ctx.createOscillator(); o.frequency.value = f * ratio;
        const g = gain(0);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(vel * level, t + 0.002);
        g.gain.exponentialRampToValueAtTime(0.0001, t + ring * k);
        chain(o, g, p);
        o.start(t); o.stop(t + ring * k + 0.02);
      }
    }

    // ---- a round bass: a soft tone and a sine below it, its filter closing
    const ROUND = (() => {
      const n = 24, re = new Float32Array(n + 1), im = new Float32Array(n + 1);
      for (let k = 1; k <= n; k++) im[k] = k % 2 ? 1 / Math.pow(k, 1.6) : 0.3 / Math.pow(k, 2);
      return ctx.createPeriodicWave(re, im);
    })();
    function bass(t, note, sixteenths, vel, ring = 0) {
      const f = hz(note), len = sixteenths * STEP;
      const o = ctx.createOscillator(); o.setPeriodicWave(ROUND); o.frequency.value = f;
      const s = ctx.createOscillator(); s.frequency.value = f;
      const lp = biquad('lowpass', 700, 0.9);
      lp.frequency.setValueAtTime(1400, t); lp.frequency.setTargetAtTime(380, t, 0.08);
      const g = gain(0);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vel, t + 0.006);
      g.gain.setTargetAtTime(vel * 0.6, t + 0.006, 0.12);
      // A note that rings dies away of itself; the others stop at their length.
      if (ring) g.gain.setTargetAtTime(0, t + 0.3, ring);
      else g.gain.setTargetAtTime(0, t + len - 0.02, 0.03);
      const sg = gain(0.55);
      o.connect(lp); lp.connect(g); s.connect(sg); sg.connect(g); g.connect(BASS);
      o.start(t); s.start(t); o.stop(t + len + 0.25); s.stop(t + len + 0.25);
    }

    // ---- a soft pad: two detuned soft tones a note, slow to come and go
    function pad(t0, t1, notes, vel) {
      for (const note of notes) {
        for (const cents of [-6, 6]) {
          const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = hz(note); o.detune.value = cents;
          const g = gain(0);
          g.gain.setValueAtTime(0, t0);
          g.gain.linearRampToValueAtTime(vel, t0 + 0.7);
          g.gain.setValueAtTime(vel, t1);
          g.gain.setTargetAtTime(0, t1, 0.35);
          chain(o, biquad('lowpass', 1600, 0.5), g, panner(cents < 0 ? -0.35 : 0.35), PAD);
          o.start(t0); o.stop(t1 + 2);
        }
      }
    }

    // ---- the kit
    function kick(t, vel) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.09);
      const g = gain(0);
      g.gain.setValueAtTime(vel, t); g.gain.setTargetAtTime(0, t + 0.01, 0.11);
      chain(o, g, KIT); o.start(t); o.stop(t + 0.7);
      const c = gain(0); c.gain.setValueAtTime(vel * 0.3, t); c.gain.setTargetAtTime(0, t, 0.003);
      noiseAt(t, 0.02, biquad('highpass', 2000, 0.7), c, KIT);
    }
    function clap(t, vel, pan = 0) {
      const g = gain(0);
      for (const [d, v] of [[0, 0.7], [0.011, 0.6], [0.022, 1]]) { g.gain.setValueAtTime(vel * v, t + d); g.gain.setTargetAtTime(0, t + d + 0.002, 0.006); }
      g.gain.setTargetAtTime(0, t + 0.03, 0.09);
      noiseAt(t, 0.4, biquad('bandpass', 1400, 1.1), biquad('highshelf', 4000, 0.7, 4), g, panner(pan), KIT);
    }
    function hat(t, vel, pan = 0.25) {
      const g = gain(0); g.gain.setValueAtTime(vel, t); g.gain.setTargetAtTime(0, t, 0.022);
      noiseAt(t, 0.15, biquad('highpass', 7500, 0.7), g, panner(pan), KIT);
    }
    function shaker(t, vel, pan = -0.3) {
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.012); g.gain.setTargetAtTime(0, t + 0.012, 0.035);
      noiseAt(t, 0.2, biquad('bandpass', 6800, 0.8), g, panner(pan), KIT);
    }
    function crash(t, vel) {
      const g = gain(0); g.gain.setValueAtTime(vel, t); g.gain.setTargetAtTime(0, t + 0.01, 0.7);
      noiseAt(t, 3.5, biquad('highpass', 4200, 0.7), biquad('lowpass', 12500, 0.5), g, BRIGHT);
    }
    function riser(t0, t1, vel) {
      const bp = biquad('bandpass', 400, 1.8);
      bp.frequency.setValueAtTime(400, t0); bp.frequency.exponentialRampToValueAtTime(7000, t1);
      const g = gain(0);
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vel, t1 - 0.01); g.gain.linearRampToValueAtTime(0, t1);
      noiseAt(t0, t1 - t0 + 0.05, bp, g, BRIGHT);
    }
    function boom(t, vel) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(36, t + 0.8);
      const g = gain(0); g.gain.setValueAtTime(vel, t); g.gain.setTargetAtTime(0, t + 0.02, 0.45);
      chain(o, g, BASS); o.start(t); o.stop(t + 3);
    }
    // A shower of small glass pings over `seconds`, high on the scale, spread across.
    function shower(t, seconds, count, vel) {
      for (let i = 0; i < count; i++) {
        const at = t + seconds * Math.pow(rand(), 1.6);
        const note = SCALE_HIGH[Math.floor(rand() * SCALE_HIGH.length)];
        glass(at, note, vel * (0.4 + 0.6 * rand()) * (1 - (at - t) / (seconds * 1.4)), 0.5 + 0.4 * rand(), rand() * 1.6 - 0.8);
      }
    }

    // ------------------------------------------------------------------ the arrangement
    const chordOf = (bar) => CHORDS[PROGRESSION[bar - 1]];

    // The pad: under the chime, out for the pulse, back for the tune, the drop and the end.
    pad(T(1), T(3), CHORDS.D.pad, 0.05);
    for (let bar = 7; bar <= 12; bar++) pad(T(bar), T(bar + 1), chordOf(bar).pad, bar === 11 ? 0.06 : 0.035);
    pad(T(13), T(15, 8), CHORDS.D.pad, 0.07);

    // 1-2: the chime, and the marimba stealing in on bar 2.
    CHIME.forEach((bar, i) => bar.forEach(([step, note]) => glass(T(1 + i, step), note, step === 0 && i === 0 ? 0.9 : 0.55, 1.6, (rand() - 0.5) * 0.6)));
    chordOf(2).arp.forEach((note, i) => marimba(T(2, i * 2), note, 0.12 + 0.05 * i, MARIMBA, i % 2 ? 0.3 : -0.3));
    riser(T(2, 8), T(3), 0.12);

    // 3-10 and 12: the marimba's eighths; 11 sparer.
    for (let bar = 3; bar <= 12; bar++) {
      const arp = chordOf(bar).arp;
      arp.forEach((note, i) => {
        if (bar === 11 && i % 2) return;
        const accent = i % 4 === 0 ? 1 : i % 2 ? 0.55 : 0.75;
        marimba(T(bar, i * 2), note, (bar >= 7 && bar <= 10 ? 0.26 : 0.34) * accent, MARIMBA, i % 2 ? 0.35 : -0.35);
      });
      // A sixteenth pick-up in the second half of every other bar.
      if (bar % 2 === 0 && bar !== 12) marimba(T(bar, 15), arp[2], 0.16, MARIMBA, 0.2);
    }

    // The bass: root, fifth, octave, bars 3 to 12; long on the arrival.
    const BASS_LINE = [[0, 0, 3], [3, 0, 1], [6, 7, 2], [8, 0, 3], [11, 12, 1], [14, 7, 2]];
    for (let bar = 3; bar <= 12; bar++) {
      const root = midi(chordOf(bar).bass);
      const line = bar === 11 ? [[0, 0, 8], [8, 7, 8]] : BASS_LINE;
      for (const [step, up, len] of line) {
        const name = noteName(root + up);
        bass(T(bar, step), name, len, bar === 11 ? 0.45 : 0.62);
      }
    }
    bass(T(13), 'D2', 40, 0.75, 1.1);

    // The kit: bars 3 to 10, and 12; claps doubling into the arrival.
    for (let bar = 3; bar <= 12; bar++) {
      if (bar === 11) {
        for (let s = 0; s < 16; s += 2) shaker(T(bar, s), 0.22);
        continue;
      }
      const build = bar === 12;
      for (const s of build ? [0, 4, 8, 12] : [0, 8, ...(bar % 2 ? [] : [10])]) kick(T(bar, s), 0.95);
      if (build) {
        for (let s = 0; s < 16; s += s < 8 ? 2 : 1) clap(T(bar, s), 0.18 + 0.5 * (s / 16), (rand() - 0.5) * 0.4);
      } else {
        clap(T(bar, 4), 0.62); clap(T(bar, 12), 0.62);
      }
      for (const s of [2, 6, 10, 14]) hat(T(bar, s), 0.22);
      if (bar >= 5) for (let s = 0; s < 16; s++) shaker(T(bar, s), s % 4 === 2 ? 0.2 : 0.1);
    }

    // Into bar 6: a run up the glass and a riser; on its downbeat, the layer clears.
    RUN.forEach((note, i) => glass(T(5, 8 + i), note, 0.35 + 0.05 * i, 0.7, -0.6 + i * 0.17));
    riser(T(5, 4), T(6), 0.3);
    crash(T(6), 0.55);
    boom(T(6), 0.55);
    for (const note of ['A5', 'D6', 'E6']) glass(T(6), note, 0.75, 2.2);
    shower(T(6), 1.6, 34, 0.5);

    // 7-10: the tune on the marimba, a glass an octave up doubling it lightly; the glass above it from bar 9.
    TUNE.forEach((bar, i) => bar.forEach(([step, note, len]) => {
      marimba(T(7 + i, step), note, 0.62, MARIMBA_LEAD, 0.05);
      if (len >= 3) glass(T(7 + i, step), raise(note, 12), 0.16, 0.9, 0.2);
    }));
    ABOVE.forEach((bar, i) => bar.forEach(([step, note]) => glass(T(9 + i, step), note, 0.4, 2.0, -0.25)));
    crash(T(7), 0.3);

    // 11: the tune's first bar again, softly, echoing.
    TUNE[0].forEach(([step, note]) => marimba(T(11, step), note, 0.34, MARIMBA_LEAD, -0.1));
    // 12: the build.
    riser(T(12), T(13), 0.36);
    RUN.forEach((note, i) => glass(T(12, 8 + i), note, 0.3 + 0.05 * i, 0.7, 0.6 - i * 0.17));

    // 13: the arrival, ringing out.
    crash(T(13), 0.6);
    boom(T(13), 0.65);
    kick(T(13), 1);
    for (const note of ['D5', 'F#5', 'A5', 'D6']) glass(T(13), note, 0.8, 3.2);
    [['D5', 0], ['E5', 2], ['F#5', 4], ['A5', 6], ['D6', 8]].forEach(([note, step]) => marimba(T(13, step), note, 0.55, MARIMBA_LEAD, 0));
    shower(T(13), 2.4, 30, 0.38);
    glass(T(14), 'A5', 0.3, 2.5, 0.3);
    glass(T(14, 8), 'D6', 0.22, 2.5, -0.3);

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
