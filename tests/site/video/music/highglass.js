/* Highglass's theme: the composition and its synthesis, for the glass city's 30 s video.
 *
 * Runs in a page, as synth.js and quaylight.js do, and answers to the same
 * calls: window.QUAR.render(30) renders it in an OfflineAudioContext (48 kHz,
 * stereo) and keeps the result for window.QUAR.readChunk(); window.QUAR.meta(30)
 * says where its bars, sections and hits fall. Everything is made here from
 * oscillators and noise computed in code; all randomness comes from seeded
 * generators.
 *
 * A night drive: 96 beats a minute in 4/4 (a sixteenth is 0.15625 s; a bar
 * 2.5 s), in D minor, as the city's own synthesizer plays at night
 * (HighglassSounds in quar-highglass-sounds.js), and home in D major, on the
 * chime a paid fare makes there. A lead that glides, an arpeggio in
 * sixteenths, wide saws that breathe with the kick, a running bass, a snare
 * whose room is cut off short, glass struck lightly (the page's partials),
 * and flying cars going past. Twelve bars:
 *
 *   1-2   the city is put down at 1.25 s: glass and a pad
 *   3     cars go past, one ear to the other
 *   4     dusk falls over the build
 *   5     night on the downbeat (10 s): the band and the tune
 *   6     through the Ring on the downbeat (12.5 s)
 *   7     a tower's glass clears (15 s): a scale of glass, the kit away
 *   8     rain (17.5 s): half as fast, thunder far off
 *   9     two thumbs on the sticks (20 s): the band back
 *   10    round the city, and the build
 *   11-12 the arrival on the downbeat (25 s, the end card), in D major
 */
(function () {
  'use strict';

  const SR = 48000;
  const BPM = 96;
  const STEP = 60 / BPM / 4;            // a sixteenth note: 0.15625 s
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
    Dm: { name: 'Dm9', root: 'D2', pad: ['D3', 'A3', 'C4', 'E4', 'F4'], arp: ['D4', 'F4', 'A4', 'E5', 'C5', 'A4'] },
    Bb: { name: 'Bbmaj7', root: 'Bb1', pad: ['Bb2', 'F3', 'A3', 'D4', 'F4'], arp: ['D4', 'F4', 'Bb4', 'D5', 'A4', 'F4'] },
    F: { name: 'Fmaj9', root: 'F1', pad: ['F3', 'A3', 'C4', 'E4', 'G4'], arp: ['C4', 'F4', 'A4', 'E5', 'C5', 'G4'] },
    C: { name: 'C', root: 'C2', pad: ['C3', 'G3', 'C4', 'D4', 'E4'], arp: ['C4', 'E4', 'G4', 'D5', 'C5', 'G4'] },
    Gm: { name: 'Gm9', root: 'G1', pad: ['G2', 'D3', 'F3', 'A3', 'Bb3'], arp: ['D4', 'G4', 'Bb4', 'F5', 'D5', 'A4'] },
    A: { name: 'A7', root: 'A1', pad: ['A2', 'E3', 'G3', 'C#4', 'E4'], arp: ['C#4', 'E4', 'A4', 'E5', 'C#5', 'G4'] },
    D: { name: 'D6/9', root: 'D2', pad: ['D3', 'A3', 'D4', 'E4', 'F#4'], arp: ['D4', 'F#4', 'A4', 'E5', 'D5', 'B4'] },
    G: { name: 'G/D', root: 'D2', pad: ['D3', 'B3', 'D4', 'G4', 'A4'], arp: ['D4', 'G4', 'B4', 'D5', 'B4', 'A4'] },
  };
  // Two to a bar.
  const PROGRESSION = [['Dm', 'Dm'], ['Bb', 'Bb'], ['F', 'C'], ['Gm', 'A'], ['Dm', 'Bb'], ['A', 'Dm'], ['Bb', 'F'], ['Gm', 'Dm'], ['Bb', 'F'], ['Gm', 'A'], ['D', 'G'], ['D', 'D']];
  // The tune: [step, note, sixteenths].
  const TUNE = {
    5: [[0, 'A4', 3], [3, 'D5', 3], [6, 'F5', 2], [8, 'F5', 3], [11, 'E5', 1], [12, 'D5', 4]],
    6: [[0, 'C#5', 3], [3, 'E5', 3], [6, 'A5', 2], [8, 'F5', 3], [11, 'E5', 1], [12, 'D5', 2], [14, 'A4', 2]],
    7: [[0, 'D5', 8], [8, 'C5', 4], [12, 'A4', 4]],
    8: [[0, 'Bb4', 6], [6, 'D5', 2], [8, 'A4', 8]],
    9: [[0, 'D5', 3], [3, 'F5', 3], [6, 'Bb5', 2], [8, 'A5', 3], [11, 'G5', 1], [12, 'F5', 4]],
    10: [[0, 'G5', 3], [3, 'F5', 3], [6, 'D5', 2], [8, 'E5', 3], [11, 'C#5', 1], [12, 'E5', 4]],
    11: [[0, 'F#5', 3], [3, 'A5', 3], [6, 'D6', 2], [8, 'B5', 3], [11, 'A5', 1], [12, 'F#5', 4]],
    12: [[0, 'D5', 10]],
  };

  const PLACED = 1.25;
  const NIGHT = T(5);
  const THROUGH = T(6);
  const OPENS = T(7);
  const RAIN = T(8);
  const STICKS = T(9);
  const ARRIVAL = T(11);

  const SECTIONS = [
    { name: 'the city put down', from: 1, to: 2 },
    { name: 'cars go past', from: 3, to: 3 },
    { name: 'dusk, and the build', from: 4, to: 4 },
    { name: 'night: the band', from: 5, to: 6 },
    { name: 'a tower opens', from: 7, to: 7 },
    { name: 'rain', from: 8, to: 8 },
    { name: 'the sticks, and round the city', from: 9, to: 10 },
    { name: 'arrival', from: 11, to: 12 },
  ];
  const HITS = [
    { time: PLACED, what: 'the city is put down: glass, and a boom' },
    { time: 5.7, what: 'cars go past, one ear to the other (and at 6.5 and 7.2)' },
    { time: NIGHT, what: 'night: a crash, the band and the tune' },
    { time: THROUGH, what: "through the Ring: the page's own rush and rising notes" },
    { time: OPENS, what: "a tower's glass clears: a scale of glass over 1.7 s, the kit away" },
    { time: RAIN, what: 'rain: half as fast, thunder far off' },
    { time: STICKS, what: 'the band back' },
    { time: ARRIVAL, what: "the arrival on the downbeat (the end card), in D major: a paid fare's chime" },
    { time: 29.92, what: 'silence' },
  ];

  function plan(version) {
    if (version !== 30) throw new Error('Highglass\'s theme has one length: 30 s');
    const bars = 12;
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

    // A tall room between glass walls: decaying stereo noise, about 2.3 s.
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

    // What breathes with the kick goes through here.
    const pump = gain(1);
    pump.connect(bus);
    const breathing = (level, pan = 0, toRoom = 0) => {
      const g = gain(dB(level));
      chain(g, panner(pan), pump);
      if (toRoom) g.connect(gain(toRoom)).connect(reverb);
      return g;
    };
    const LEAD = out(-13.5, 0.06, 0.24, 0.34);
    const ARP = out(-19.5, -0.22, 0.24, 0.3);
    const PAD = breathing(-20, 0, 0.35);
    const BASS = breathing(-8);
    const DEEP = out(-7);
    const GLASS = out(-13, 0, 0.5, 0.18);
    const KIT = out(-9.5, 0, 0.05);
    const SNARE = out(-10.5, 0, 0);
    const FX = out(-13, 0, 0.3);
    const BRIGHT = out(-19, 0, 0.4);

    // ---- the lead: two saws and a square an octave down, gliding from the note before
    let sung = null;
    function lead(t, note, seconds, vel) {
      const f = hz(note);
      const lp = biquad('lowpass', 900, 3);
      lp.frequency.setValueAtTime(700, t); lp.frequency.linearRampToValueAtTime(3400 * (0.7 + 0.5 * vel), t + 0.05); lp.frequency.setTargetAtTime(1700, t + 0.05, 0.25);
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.018); g.gain.setTargetAtTime(vel * 0.72, t + 0.03, 0.2); g.gain.setTargetAtTime(0, t + seconds - 0.02, 0.045);
      chain(lp, g, LEAD);
      const wobble = ctx.createOscillator(); wobble.frequency.value = 5.4;
      const deep = gain(0); deep.gain.setValueAtTime(0, t); deep.gain.setValueAtTime(0, t + 0.16); deep.gain.linearRampToValueAtTime(13, t + 0.42);
      wobble.connect(deep); wobble.start(t); wobble.stop(t + seconds + 0.3);
      for (const [type, ratio, cents, share] of [['sawtooth', 1, -7, 0.4], ['sawtooth', 1, 7, 0.4], ['square', 0.5, 0, 0.2]]) {
        const o = ctx.createOscillator(); o.type = type; o.detune.value = cents;
        if (sung) { o.frequency.setValueAtTime(sung * ratio, t); o.frequency.exponentialRampToValueAtTime(f * ratio, t + 0.055); } else o.frequency.value = f * ratio;
        deep.connect(o.detune);
        chain(o, gain(share), lp); o.start(t); o.stop(t + seconds + 0.3);
      }
      sung = f;
    }
    // ---- the arpeggio: one saw and one square, a filter that `open` opens
    function arp(t, note, vel, open) {
      const lp = biquad('lowpass', 500, 4);
      lp.frequency.setValueAtTime(500 + 3800 * open, t); lp.frequency.setTargetAtTime(320 + 700 * open, t, 0.06);
      const g = gain(0); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.004); g.gain.setTargetAtTime(0, t + 0.03, 0.06);
      chain(lp, g, ARP);
      for (const [type, cents] of [['sawtooth', -5], ['square', 6]]) { const o = ctx.createOscillator(); o.type = type; o.frequency.value = hz(note); o.detune.value = cents; chain(o, gain(0.5), lp); o.start(t); o.stop(t + 0.5); }
    }
    // ---- wide saws, their filter opening from one brightness to another
    function pad(t, notes, seconds, vel, from = 700, to = from) {
      const lp = biquad('lowpass', from, 0.8);
      lp.frequency.setValueAtTime(from, t); lp.frequency.exponentialRampToValueAtTime(to, t + seconds);
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + Math.min(0.35, seconds * 0.3)); g.gain.setValueAtTime(vel, t + seconds - 0.05); g.gain.linearRampToValueAtTime(0, t + seconds + 0.35);
      chain(lp, g, PAD);
      notes.forEach((note, i) => { for (const cents of [-11, 0, 11]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz(note); o.detune.value = cents + (i % 2 ? 2 : -2); chain(o, gain(cents ? 0.3 : 0.24), panner((cents / 11) * 0.7), lp); o.start(t); o.stop(t + seconds + 0.5); } });
    }
    // ---- the bass: a saw with a closing filter, and a sine under it
    function bass(t, note, sixteenths, vel, bright = 900) {
      const f = hz(note), len = sixteenths * STEP;
      const lp = biquad('lowpass', bright, 3); lp.frequency.setValueAtTime(bright, t); lp.frequency.setTargetAtTime(190, t, 0.075);
      const g = gain(0); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.006); g.gain.setTargetAtTime(vel * 0.6, t + 0.01, 0.1); g.gain.setTargetAtTime(0, t + len - 0.03, 0.02);
      for (const cents of [-6, 6]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = cents; chain(o, gain(0.42), lp); o.start(t); o.stop(t + len + 0.2); }
      const s = ctx.createOscillator(); s.frequency.value = f; chain(s, gain(0.55), g); s.start(t); s.stop(t + len + 0.2);
      chain(lp, g, BASS);
    }
    // ---- glass struck lightly: the page's own partials
    function glass(t, note, vel, seconds = 1.1, pan = 0) {
      const f = typeof note === 'number' ? note : hz(note);
      const p = panner(pan); p.connect(GLASS);
      for (const [ratio, share, die] of [[1, 1, 1], [2.32, 0.42, 0.6], [4.25, 0.2, 0.34], [6.6, 0.09, 0.2]]) {
        const o = ctx.createOscillator(); o.frequency.value = f * ratio;
        const g = gain(0); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel * share, t + 0.003); g.gain.setTargetAtTime(0, t + 0.003, (seconds * die) / 4.2);
        chain(o, g, p); o.start(t); o.stop(t + seconds * die + 0.1);
      }
    }
    // ---- a flying car going past: its hum falls as it goes by, its wind with it
    function pass(t, vel, from, to, pitch = 1) {
      const p = ctx.createStereoPanner(); p.pan.setValueAtTime(from, t - 0.55); p.pan.linearRampToValueAtTime(to, t + 0.55); p.connect(FX);
      const g = gain(0); g.gain.setValueAtTime(0, t - 0.6); g.gain.setTargetAtTime(vel, t - 0.45, 0.14); g.gain.setTargetAtTime(0, t + 0.02, 0.16);
      const lp = biquad('lowpass', 900, 2); lp.frequency.setValueAtTime(700, t - 0.6); lp.frequency.exponentialRampToValueAtTime(2600, t); lp.frequency.exponentialRampToValueAtTime(600, t + 0.6);
      chain(lp, g, p);
      for (const [type, ratio] of [['sawtooth', 1], ['sawtooth', 1.007], ['triangle', 2.005]]) { const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(178 * pitch * ratio, t - 0.6); o.frequency.setValueAtTime(174 * pitch * ratio, t - 0.12); o.frequency.exponentialRampToValueAtTime(128 * pitch * ratio, t + 0.14); chain(o, gain(0.34), lp); o.start(t - 0.6); o.stop(t + 1.1); }
      const w = gain(0); w.gain.setValueAtTime(0, t - 0.4); w.gain.setTargetAtTime(vel * 0.8, t - 0.25, 0.08); w.gain.setTargetAtTime(0, t + 0.02, 0.12);
      noiseAt(t - 0.4, 1.3, biquad('bandpass', 1100, 0.8), w, p);
    }
    // ---- the page's own sounds are made of these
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

    // ---- the kit: a deep kick that everything breathes with, a snare whose room is cut off short, hats, toms
    function kick(t, vel, breathe = true) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(170, t); o.frequency.exponentialRampToValueAtTime(47, t + 0.085);
      const g = gain(0); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.003); g.gain.setTargetAtTime(0, t + 0.05, 0.1);
      chain(o, g, KIT); o.start(t); o.stop(t + 0.8);
      const c = gain(0); c.gain.setValueAtTime(vel * 0.35, t); c.gain.setTargetAtTime(0, t, 0.004); noiseAt(t, 0.05, biquad('highpass', 2500, 0.7), c, KIT);
      if (breathe) { pump.gain.cancelScheduledValues(t); pump.gain.setValueAtTime(0.34, t); pump.gain.linearRampToValueAtTime(1, t + STEP * 1.9); }
    }
    function snare(t, vel) {
      // The room, let ring and then shut.
      const g = gain(0); g.gain.setValueAtTime(vel, t); g.gain.setTargetAtTime(vel * 0.5, t + 0.01, 0.05); g.gain.setValueAtTime(vel * 0.5, t + 0.2); g.gain.linearRampToValueAtTime(0, t + 0.235);
      for (const pan of [-0.45, 0.45]) noiseAt(t, 0.26, biquad('bandpass', 1900, 0.35), biquad('highpass', 380, 0.7), g, panner(pan), SNARE);
      tone(t, 215, 168, 0.09, vel * 0.85, 'triangle', KIT);
    }
    function hat(t, vel, open = 0.03, pan = 0.25) {
      const g = gain(0); g.gain.setValueAtTime(vel, t); g.gain.setTargetAtTime(0, t, open);
      noiseAt(t, open * 6 + 0.03, biquad('highpass', 7600, 0.8), g, panner(pan), KIT);
    }
    function tom(t, f, vel, pan) {
      const o = ctx.createOscillator(); o.frequency.setValueAtTime(f * 1.7, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.07);
      const g = gain(0); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.003); g.gain.setTargetAtTime(0, t + 0.03, 0.11);
      chain(o, g, panner(pan), KIT); o.start(t); o.stop(t + 0.8);
      const n = gain(0); n.gain.setValueAtTime(vel * 0.3, t); n.gain.setTargetAtTime(0, t, 0.05); noiseAt(t, 0.24, biquad('bandpass', f * 6, 0.6), n, panner(pan), SNARE);
    }
    function crash(t, vel) {
      const g = gain(0); g.gain.setValueAtTime(vel, t); g.gain.setTargetAtTime(0, t + 0.01, 0.9);
      noiseAt(t, 4, biquad('highpass', 4800, 0.7), biquad('lowpass', 12500, 0.5), g, BRIGHT);
    }
    function boom(t, vel) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(80, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.7);
      const g = gain(0); g.gain.setValueAtTime(vel, t); g.gain.setTargetAtTime(0, t + 0.02, 0.35);
      chain(o, g, DEEP); o.start(t); o.stop(t + 2.5);
    }
    function riser(t0, t1, vel) {
      const bp = biquad('bandpass', 400, 2);
      bp.frequency.setValueAtTime(400, t0); bp.frequency.exponentialRampToValueAtTime(7000, t1);
      const g = gain(0);
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vel, t1 - 0.01); g.gain.linearRampToValueAtTime(0, t1);
      noiseAt(t0, t1 - t0 + 0.05, bp, g, BRIGHT);
    }

    // ------------------------------------------------------------------ the arrangement
    const chord = (bar, half) => CHORDS[PROGRESSION[bar - 1][half]];
    const PATTERN = [0, 1, 2, 3, 4, 2, 5, 3];
    function arpeggio(bar, vel, from, to, { every = 1, up = 0 } = {}) {
      for (let step = 0; step < 16; step += every) { const { arp: notes } = chord(bar, step < 8 ? 0 : 1); const s = step / 16; arp(T(bar, step), raise(notes[PATTERN[(step / every) % 8] % notes.length], up), vel * (step % 4 === 0 ? 1 : 0.72), from + (to - from) * s); }
    }
    const pads = (bar, vel, from, to) => { for (const half of [0, 1]) pad(T(bar, half * 8), chord(bar, half).pad, 8 * STEP, vel, half ? Math.sqrt(from * to) : from, half ? to : Math.sqrt(from * to)); };
    function running(bar, vel, bright) { for (let step = 0; step < 16; step += 2) { const root = chord(bar, step < 8 ? 0 : 1).root; bass(T(bar, step), step % 8 === 6 ? raise(root, 12) : root, 1.7, vel * (step % 4 === 0 ? 1 : 0.86), bright); } }
    function beat(bar, { hats = 0.13, last = true } = {}) {
      for (const step of [0, 8, 10]) kick(T(bar, step), step === 10 ? 0.75 : 0.95);
      for (const step of [4, 12]) snare(T(bar, step), 0.62);
      for (let step = 0; step < 16; step += 1) if (step % 4 === 2) hat(T(bar, step), hats * 1.3, 0.075); else hat(T(bar, step), hats * (step % 2 ? 0.5 : 0.85), 0.022, step % 2 ? -0.2 : 0.25);
      if (last) for (const [step, f, pan] of [[14, 150, -0.35], [15, 112, 0.35]]) tom(T(bar, step), f, 0.4, pan);
    }
    const tune = (bar, vel) => { for (const [step, note, long] of TUNE[bar]) lead(T(bar, step), note, long * STEP * 0.96, vel); };

    // 1-2: a pad and the arpeggio far off; the city put down on the third beat: the page's own chord of glass.
    pads(1, 0.1, 380, 700); pads(2, 0.12, 600, 1100);
    arpeggio(1, 0.13, 0, 0.08, { every: 2 }); arpeggio(2, 0.2, 0.08, 0.22);
    [261.6, 392, 523.3, 784].forEach((f, k) => glass(PLACED + 0.02 + k * 0.08, f * 1.1225, 0.2, 1.8, -0.4 + 0.27 * k));
    hiss(0.35, 200, 1700, 1.0, 0.24, { rise: 0.85, q: 0.6 });
    boom(PLACED, 0.5);
    ['A5', 'E6', 'D6', 'A6'].forEach((note, k) => glass(T(2, 2 + k * 4), note, 0.075, 1.4, k % 2 ? 0.5 : -0.5));
    for (const step of [0, 8]) bass(T(2, step), 'Bb1', 7, 0.4, 420);

    // 3: the bass runs, a kick to each half; cars go past.
    pads(3, 0.13, 900, 1500); arpeggio(3, 0.22, 0.2, 0.36); running(3, 0.5, 520);
    for (const step of [0, 4, 8, 12]) kick(T(3, step), 0.62);
    for (let step = 2; step < 16; step += 4) hat(T(3, step), 0.12, 0.05);
    pass(5.7, 0.34, -0.9, 0.9); pass(6.5, 0.28, 0.9, -0.8, 1.22); pass(7.2, 0.36, -0.9, 0.9, 0.86);

    // 4: dusk: everything opens; signs come on one by one; a fill.
    pads(4, 0.15, 1300, 3600); arpeggio(4, 0.25, 0.36, 0.85); running(4, 0.56, 760);
    for (const step of [0, 4, 8, 12]) kick(T(4, step), 0.7);
    ['D6', 'G6', 'Bb6', 'A6', 'C#7', 'E7'].forEach((note, k) => glass(T(4, 1 + k * 2.2), note, 0.07, 0.9, -0.7 + 0.28 * k));
    for (let k = 0; k < 8; k += 1) snare(T(4, 8 + k), 0.12 + 0.05 * k);
    [[12, 190, -0.5], [13, 160, -0.15], [14, 130, 0.15], [15, 100, 0.5]].forEach(([step, f, pan]) => tom(T(4, step), f, 0.5, pan));
    riser(T(4), NIGHT, 0.3);

    // 5-6: night: the band and the tune; through the Ring on the second downbeat, with the page's own rush and notes.
    crash(NIGHT, 0.55); boom(NIGHT, 0.5);
    for (const bar of [5, 6]) { pads(bar, 0.17, 2200, 2600); arpeggio(bar, 0.2, 0.45, 0.6); running(bar, 0.72, 1000); beat(bar, { last: bar === 5 }); tune(bar, 0.5); }
    hiss(THROUGH - 0.34, 300, 2600, 0.8, 0.5, { rise: 0.34, q: 0.9 }); crash(THROUGH, 0.32);
    ['A4', 'C#5', 'E5', 'A5', 'C#6'].forEach((note, k) => { glass(THROUGH + 0.02 + k * 0.05, note, 0.17, 1.6, -0.5 + 0.25 * k); });
    pass(13.6, 0.24, 0.9, -0.9, 1.3); pass(14.3, 0.22, -0.9, 0.9, 1.05);
    tone(T(6, 14), 300, 90, 0.35, 0.3, 'triangle', FX);

    // 7: a tower opens: the kit away, a scale of glass from the street up, the tune held high.
    boom(OPENS, 0.45); pads(7, 0.2, 2800, 1300); arpeggio(7, 0.13, 0.3, 0.2, { every: 2, up: 12 });
    for (let k = 0; k < 14; k += 1) glass(OPENS + k * 0.115, 523.3 * 2 ** ([0, 2, 4, 5, 7, 9, 10, 12, 14, 16, 17, 19, 21, 22][k] / 12) * 0.8909, 0.13, 1.1, Math.sin(k * 1.3) * 0.6);
    hiss(OPENS, 700, 5200, 1.8, 0.22, { rise: 1.2, q: 1.2 });
    for (const [half, long] of [[0, 8], [1, 7]]) bass(T(7, half * 8), chord(7, half).root, long, 0.5, 380);
    tune(7, 0.3);
    for (const step of [12, 14]) kick(T(7, step), 0.4, false);

    // 8: rain: half as fast, thunder far off, drops of glass.
    tone(RAIN + 0.1, 62, 34, 2.2, 0.55, 'sine', DEEP); hiss(RAIN + 0.05, 170, 70, 2.2, 0.55, { rise: 0.3, q: 0.6 });
    const drops = gain(0); drops.gain.setValueAtTime(0, RAIN - 0.3); drops.gain.linearRampToValueAtTime(0.32, RAIN + 0.4); drops.gain.setValueAtTime(0.32, STICKS - 0.5); drops.gain.linearRampToValueAtTime(0, STICKS + 0.1);
    noiseAt(RAIN - 0.3, 3.2, biquad('highpass', 1500, 0.4), biquad('lowpass', 8200, 0.5), drops, BRIGHT);
    pads(8, 0.18, 1100, 1500); tune(8, 0.36);
    for (const [half, long] of [[0, 7], [1, 7]]) bass(T(8, half * 8), chord(8, half).root, long, 0.6, 500);
    kick(T(8), 0.9); snare(T(8, 8), 0.6); kick(T(8, 11), 0.6);
    for (let step = 0; step < 16; step += 2) hat(T(8, step), 0.07, 0.03);
    for (let k = 0; k < 13; k += 1) glass(RAIN + 0.15 + k * 0.175 + 0.05 * rand(), ['D6', 'F6', 'A6', 'C7', 'E7'][Math.floor(rand() * 5)], 0.05 + 0.03 * rand(), 0.6, rand() * 1.6 - 0.8);
    [[13, 170, -0.4], [14, 135, 0], [15, 104, 0.4]].forEach(([step, f, pan]) => tom(T(8, step), f, 0.5, pan));

    // 9-10: the band back, the tune climbing; the fare paid; then everything opens again.
    crash(STICKS, 0.45);
    for (const bar of [9, 10]) { pads(bar, 0.18, bar === 9 ? 2200 : 2600, bar === 9 ? 2600 : 4600); arpeggio(bar, 0.21, bar === 9 ? 0.45 : 0.55, bar === 9 ? 0.6 : 0.95); running(bar, 0.74, bar === 9 ? 1000 : 1300); beat(bar, { last: bar === 9 }); tune(bar, 0.52); }
    ['D5', 'F#5', 'A5', 'D6'].forEach((note, k) => { glass(21.9 + k * 0.13, raise(note, k === 1 ? -1 : 0), 0.13, 1.1, 0.3); });
    for (let k = 0; k < 8; k += 1) snare(T(10, 8 + k), 0.14 + 0.05 * k);
    riser(T(10), ARRIVAL, 0.3);

    // 11-12: the arrival, in D major: a paid fare's chime over the last of the tune.
    crash(ARRIVAL, 0.6); boom(ARRIVAL, 0.55);
    pads(11, 0.2, 3600, 2200); arpeggio(11, 0.2, 0.7, 0.4); running(11, 0.7, 1000); beat(11, { last: false }); tune(11, 0.5);
    ['D5', 'F#5', 'A5', 'D6'].forEach((note, k) => { glass(ARRIVAL + k * 0.13, note, 0.24, k === 3 ? 2.6 : 1, -0.4 + 0.27 * k); glass(ARRIVAL + k * 0.13, raise(note, 12), 0.1, 1, 0.4 - 0.27 * k); });
    kick(T(12), 0.9); boom(T(12), 0.3);
    pad(T(12), CHORDS.D.pad, 1.7, 0.18, 2200, 500); bass(T(12), 'D2', 9, 0.6, 700); tune(12, 0.4);
    arpeggio(12, 0.1, 0.25, 0, { every: 2 });
    ['A5', 'E6', 'F#6', 'D7'].forEach((note, k) => glass(T(12, 1 + 2 * k), note, 0.1 - 0.015 * k, 1.4, k % 2 ? 0.5 : -0.5));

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
      version, seconds: p.seconds, bars: p.bars, bpm: BPM, barSeconds: 16 * STEP, arrival: T(11),
      sections: p.sections.map(({ name, from, to, start, end }) => ({ name, bars: [from, to], start, end })),
      chords: PROGRESSION.flatMap((two, i) => two.map((c, half) => ({ bar: i + 1, time: T(i + 1, half * 8), chord: CHORDS[c].name }))),
      hits: HITS,
    };
  }

  window.QUAR = { render, readChunk, meta, SR, STEP };
})();
