/* Roundkeep's theme: the composition and its synthesis, for the scanner's 30 s video.
 *
 * Runs in a page, as synth.js and lacelight.js do, and answers to the same
 * calls: window.QUAR.render(30) renders it in an OfflineAudioContext (48 kHz,
 * stereo) and keeps the result for window.QUAR.readChunk(); window.QUAR.meta(30)
 * says where its bars, sections and hits fall. Everything is made here from
 * oscillators and noise computed in code; all randomness comes from seeded
 * generators.
 *
 * A music box in a bright room: 120 beats a minute in 4/4, straight (a
 * sixteenth is 0.125 s, a bar 2 s), in E major, its chords ninths. The
 * shutter keeps the time while the walk goes round, a note of the box to every
 * picture; the splat grows out of a cloud of grains, each of them out of tune
 * at first and in tune at the end. Fifteen bars:
 *
 *   1     the truck, then its scan (1 s)
 *   2     the ring: drawn in, and put down (3.5 s)
 *   3-5   the walk: a picture on every eighth (4.25 to 8 s), then on every
 *         sixteenth (to 9.5 s), and all round
 *   6-7   the training: the grains find their notes, the drums come in
 *   8     the trimming: everything through a closing filter, and a snip (15.5 s)
 *   9-10  the scan turns: everyone, and the tune
 *   11-12 it stands in a room (20.5 s): the tune higher, a fifth under it
 *   13    the shelf: the box alone
 *   14-15 the arrival (26 s, the end card), and one last click
 */
(function () {
  'use strict';

  const SR = 48000;
  const BPM = 120;
  const STEP = 60 / BPM / 4;            // a sixteenth note: 0.125 s
  const BAR_FRAMES = Math.round(16 * STEP * SR);
  const COMP_LATENCY = 288;             // Chromium's DynamicsCompressorNode delays its output 6 ms
  const T = (bar, step = 0) => ((bar - 1) * 16 + step) * STEP;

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
  const CHORDS = {
    Emaj9: ['G#3', 'B3', 'D#4', 'F#4'],
    'C#m9': ['G#3', 'B3', 'D#4', 'E4'],
    Amaj9: ['G#3', 'B3', 'C#4', 'E4'],
    B11: ['A3', 'C#4', 'E4', 'F#4'],
    'F#m9': ['A3', 'C#4', 'E4', 'G#4'],
  };
  const ROOTS = { Emaj9: 'E2', 'C#m9': 'C#2', Amaj9: 'A1', B11: 'B1', 'F#m9': 'F#1' };
  const PROGRESSION = ['Amaj9', 'B11', 'Emaj9', 'C#m9', 'B11', 'Emaj9', 'C#m9', 'F#m9', 'Amaj9', 'B11', 'Emaj9', 'C#m9', 'F#m9', 'Emaj9', 'Emaj9'];
  /** The tune, bars 9 to 12: [sixteenth, note, how many sixteenths]. */
  const TUNE = {
    9: [[0, 'B4', 3], [3, 'C#5', 3], [6, 'E5', 2], [8, 'G#5', 3], [11, 'F#5', 3], [14, 'E5', 2]],
    10: [[0, 'F#5', 3], [3, 'E5', 3], [6, 'C#5', 2], [8, 'B4', 4], [12, 'C#5', 2], [14, 'E5', 2]],
    11: [[0, 'G#5', 3], [3, 'B5', 3], [6, 'G#5', 2], [8, 'F#5', 3], [11, 'E5', 3], [14, 'F#5', 2]],
    12: [[0, 'G#5', 4], [4, 'F#5', 2], [6, 'E5', 2], [8, 'D#5', 3], [11, 'E5', 3], [14, 'B4', 2]],
  };
  /** When each of the walk's pictures is taken: 28 of them (the cut's own `CLICKS`, in edit.mjs, are the same). */
  const CLICKS = [...Array.from({ length: 16 }, (_, k) => 4.25 + 0.25 * k), ...Array.from({ length: 12 }, (_, k) => 8.125 + 0.125 * k)];

  const SECTIONS = [
    { name: 'the truck and its scan', from: 1, to: 1 },
    { name: 'the ring', from: 2, to: 2 },
    { name: 'the walk', from: 3, to: 5 },
    { name: 'the training', from: 6, to: 7 },
    { name: 'the trimming', from: 8, to: 8 },
    { name: 'it turns', from: 9, to: 10 },
    { name: 'in a room', from: 11, to: 12 },
    { name: 'the shelf', from: 13, to: 13 },
    { name: 'arrival', from: 14, to: 15 },
  ];
  const HITS = [
    { time: 1, what: 'the truck becomes its scan' },
    { time: 3.5, what: 'the ring is put down' },
    { time: 4.25, what: 'a picture on every eighth, to 8 s' },
    { time: 8.125, what: 'a picture on every sixteenth, to 9.5 s' },
    { time: 10, what: 'the training: the drums' },
    { time: 14, what: 'trained: the grains are in tune' },
    { time: 15.5, what: 'the snip' },
    { time: 16, what: 'it turns: everyone' },
    { time: 20.5, what: 'it is put down in a room' },
    { time: 24, what: 'the shelf: the box alone' },
    { time: 26, what: 'the arrival (the end card)' },
    { time: 28.5, what: 'one last click' },
    { time: 29.92, what: 'silence' },
  ];

  function plan(version) {
    if (version !== 30) throw new Error('Roundkeep\'s theme has one length: 30 s');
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
    const osc = (type, f, t0, t1, cents = 0) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = cents; o.start(t0); o.stop(t1); return o; };
    /** A gain that comes up in `rise` seconds and dies away with the time constant `tau`, from `hold` seconds on. */
    const swell = (t, vel, rise, tau, hold = 0) => { const g = gain(0); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + rise); g.gain.setTargetAtTime(0, t + rise + hold, tau); return g; };

    const noise = ctx.createBuffer(2, 4 * SR, SR);
    for (let ch = 0; ch < 2; ch++) {
      const r = seeded(4400 + ch);
      const d = noise.getChannelData(ch);
      for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
    }
    const noiseAt = (t, seconds, ...nodes) => {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      chain(src, ...nodes);
      src.start(t, rand() * 3, seconds);
    };

    // ---- the bus: a light room, an echo a dotted eighth long, gentle glue
    const bus = gain(1);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -13; comp.knee.value = 8; comp.ratio.value = 2.2; comp.attack.value = 0.016; comp.release.value = 0.16;
    // What the trimming closes, and opens again (bar 8).
    const shut = biquad('lowpass', 20000, 0.8);
    shut.frequency.setValueAtTime(20000, T(8)); shut.frequency.exponentialRampToValueAtTime(620, 15.45); shut.frequency.setValueAtTime(620, 15.96); shut.frequency.exponentialRampToValueAtTime(20000, 16);
    const inside = gain(1);
    chain(inside, shut, bus);
    chain(bus, biquad('highpass', 30, 0.7), comp, ctx.destination);
    const ir = ctx.createBuffer(2, Math.round(2.4 * SR), SR);
    for (let ch = 0; ch < 2; ch++) {
      const r = seeded(7100 + ch * 19);
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / SR;
        lp += (1 - Math.exp(-2 * Math.PI * (2200 + 9000 * Math.exp(-t / 0.4)) / SR)) * ((r() * 2 - 1) - lp);
        d[i] = lp * Math.exp(-6.9 * t / 1.9) * Math.min(1, t / 0.008) * 0.3;
      }
    }
    const reverb = gain(1);
    const conv = ctx.createConvolver(); conv.normalize = true; conv.buffer = ir;
    chain(reverb, biquad('highpass', 320, 0.7), conv, gain(dB(-6)), inside);
    const echo = gain(1);
    const dl = ctx.createDelay(1); dl.delayTime.value = 3 * STEP;
    const dr = ctx.createDelay(1); dr.delayTime.value = 3 * STEP;
    const back = gain(0.38);
    const merge = ctx.createChannelMerger(2);
    chain(echo, biquad('highpass', 700, 0.7), biquad('lowpass', 5200, 0.6), dl);
    dl.connect(merge, 0, 0); dl.connect(dr); dr.connect(merge, 0, 1); dr.connect(back); back.connect(dl);
    chain(merge, gain(dB(-9)), inside);
    // What gives way to the drum goes through here.
    const duck = gain(1);
    duck.connect(inside);
    const out = (level, { room = 0, wet = 0, ducked = false, over = false } = {}) => {
      const g = gain(dB(level));
      g.connect(over ? bus : ducked ? duck : inside);
      if (room) g.connect(gain(room)).connect(reverb);
      if (wet) g.connect(gain(wet)).connect(echo);
      return g;
    };
    const KICK = out(-4);
    const DRUMS = out(-9, { room: 0.18 });
    const HATS = out(-13, { room: 0.05 });
    const BASS = out(-7, { ducked: true });
    const PADS = out(-12, { room: 0.4, ducked: true });
    const BOX = out(-8, { room: 0.35, wet: 0.22 });
    const LEAD = out(-11, { room: 0.3, wet: 0.3, ducked: true });
    const PLUCK = out(-13, { room: 0.25, wet: 0.35, ducked: true });
    const GRAINS = out(-12, { room: 0.35 });
    const SHUTTER = out(-6, { room: 0.12, over: true });
    const FX = out(-10, { room: 0.3, over: true });

    // ---- the drums
    function kick(t, vel = 1, bow = true) {
      const o = osc('sine', 120, t, t + 0.6);
      o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.08);
      chain(o, swell(t, vel, 0.001, 0.1, 0.06), KICK);
      noiseAt(t, 0.012, biquad('bandpass', 2600, 0.8), swell(t, vel * 0.26, 0.0005, 0.003), KICK);
      if (bow) { duck.gain.setValueAtTime(1, Math.max(0, t - 0.004)); duck.gain.linearRampToValueAtTime(1 - 0.6 * vel, t + 0.012); duck.gain.setTargetAtTime(1, t + 0.05, 0.08); duck.gain.setValueAtTime(1, t + 0.44); }
    }
    /** Hands clapped, and a small drum under them. */
    function clap(t, vel = 0.7) {
      for (const late of [0, 0.012, 0.024]) noiseAt(t + late, 0.3, biquad('bandpass', 1500, 0.9), biquad('highpass', 700, 0.7), swell(t + late, vel * 0.8, 0.001, late > 0.02 ? 0.075 : 0.008), DRUMS);
      const o = osc('triangle', 210, t, t + 0.3);
      o.frequency.setValueAtTime(260, t); o.frequency.exponentialRampToValueAtTime(180, t + 0.05);
      chain(o, swell(t, vel * 0.5, 0.001, 0.05), DRUMS);
    }
    function hat(t, vel, open = false, pan = 0.25) { noiseAt(t, open ? 0.4 : 0.1, biquad('highpass', 8400, 0.8), swell(t, vel, 0.001, open ? 0.085 : 0.014), panner(pan), HATS); }
    function shaker(t, vel) { noiseAt(t, 0.12, biquad('bandpass', 6200, 1.1), swell(t, vel, 0.018, 0.022), panner(-0.35), HATS); }
    function crash(t, vel) { noiseAt(t, 3.6, biquad('highpass', 4200, 0.7), biquad('lowpass', 13000, 0.5), swell(t, vel, 0.002, 0.7), FX); }
    function boom(t, vel) {
      const o = osc('sine', 50, t, t + 2.6);
      o.frequency.setValueAtTime(92, t); o.frequency.exponentialRampToValueAtTime(33, t + 0.6);
      chain(o, swell(t, vel, 0.002, 0.4, 0.05), KICK);
    }

    // ---- a camera's shutter: one curtain, and the other
    function shutter(t, vel = 0.8, pan = 0) {
      for (const [late, f, level] of [[0, 2500, 1], [0.052, 1700, 0.75]]) {
        noiseAt(t + late, 0.06, biquad('bandpass', f, 1.6), swell(t + late, vel * level * 1.5, 0.0005, 0.007), panner(pan), SHUTTER);
        noiseAt(t + late, 0.04, biquad('highpass', 6000, 0.7), swell(t + late, vel * level * 0.4, 0.0004, 0.004), panner(pan), SHUTTER);
        chain(osc('sine', f * 0.21, t + late, t + late + 0.1), swell(t + late, vel * level * 0.4, 0.0006, 0.01), panner(pan), SHUTTER);
      }
    }
    /** Something set down on wood. */
    function setDown(t, vel = 0.9) {
      for (const [f, level, tau] of [[170, 1, 0.05], [410, 0.5, 0.025], [930, 0.3, 0.012]]) chain(osc('sine', f, t, t + 0.4), swell(t, vel * level, 0.0008, tau), SHUTTER);
      noiseAt(t, 0.08, biquad('bandpass', 1300, 0.7), swell(t, vel * 0.7, 0.0005, 0.01), SHUTTER);
    }

    // ---- the bass: round
    const bend = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh(((i - 512) / 512) * 1.9));
    const rough = ctx.createWaveShaper(); rough.curve = bend; rough.oversample = '2x';
    chain(rough, biquad('lowpass', 1000, 0.8), BASS);
    function bass(t, m, sixteenths, vel = 0.6) {
      const f = 440 * 2 ** ((m - 69) / 12), len = sixteenths * STEP;
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.006); g.gain.setTargetAtTime(vel * 0.72, t + 0.01, 0.14); g.gain.setTargetAtTime(0, t + len - 0.02, 0.022);
      const lp = biquad('lowpass', 420, 2);
      lp.frequency.setValueAtTime(820, t); lp.frequency.setTargetAtTime(280, t, 0.1);
      for (const [type, level] of [['sine', 0.75], ['triangle', 0.5], ['sawtooth', 0.22]]) chain(osc(type, f, t, t + len + 0.2), gain(level), type === 'sine' ? g : lp);
      chain(lp, g, rough);
    }

    // ---- the music box: a steel tooth plucked, its overtones not quite in tune, and the click of the pin
    function box(t, note, vel, pan = 0, up = 0) {
      const f = hz(note) * 2 ** up;
      for (const [ratio, level, tau] of [[1, 0.62, 0.42], [2.003, 0.2, 0.26], [3.01, 0.05, 0.1], [5.42, 0.11, 0.055], [8.9, 0.05, 0.02]]) {
        if (f * ratio > 15000) continue;
        chain(osc('sine', f * ratio, t, t + 2.6), swell(t, vel * level, 0.0015, tau), panner(pan), BOX);
      }
      noiseAt(t, 0.02, biquad('bandpass', 4200, 1.4), swell(t, vel * 0.16, 0.0004, 0.003), panner(pan), BOX);
    }
    // ---- a soft reed that carries the tune with the box
    function reed(t, note, sixteenths, vel) {
      const f = hz(note), len = sixteenths * STEP * 0.96;
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.03); g.gain.setTargetAtTime(vel * 0.75, t + 0.04, 0.12); g.gain.setTargetAtTime(0, t + len - 0.02, 0.04);
      const lp = biquad('lowpass', 2600, 0.8);
      for (const [type, cents, level] of [['square', -5, 0.2], ['square', 6, 0.2], ['triangle', 0, 0.5]]) {
        const o = osc(type, f, t, t + len + 0.4, cents);
        const shake = osc('sine', 5.2, t, t + len + 0.4), deep = gain(0);
        deep.gain.setValueAtTime(0, t + 0.1); deep.gain.linearRampToValueAtTime(f * 0.006, t + 0.3);
        chain(shake, deep, o.frequency);
        chain(o, gain(level), lp);
      }
      chain(lp, g, LEAD);
    }

    // ---- strings behind it all: saws, slow
    function pad(t0, t1, chord, vel, bright = 1100, up = 0) {
      const g = gain(0);
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vel, t0 + 0.22); g.gain.setValueAtTime(vel, t1 - 0.1); g.gain.linearRampToValueAtTime(0, t1 + 0.22);
      const lp = biquad('lowpass', bright, 0.7);
      lp.frequency.setValueAtTime(bright * 0.7, t0); lp.frequency.linearRampToValueAtTime(bright * 1.4, t1);
      CHORDS[chord].forEach((note, k) => { for (const cents of [-10, -3, 5, 11]) chain(osc('sawtooth', hz(note) * 2 ** up, t0, t1 + 0.3, cents + k), panner(cents / 13), gain(0.085), lp); });
      chain(lp, g, PADS);
    }
    function pluck(t, note, vel, pan = 0) {
      const f = hz(note);
      const lp = biquad('lowpass', 900, 3);
      lp.frequency.setValueAtTime(4800, t); lp.frequency.setTargetAtTime(800, t, 0.05);
      const g = swell(t, vel, 0.002, 0.09, 0.02);
      for (const [type, cents, level] of [['sawtooth', -6, 0.35], ['square', 5, 0.2], ['triangle', 0, 0.5]]) chain(osc(type, f, t, t + 0.8, cents), gain(level), lp);
      chain(lp, g, panner(pan), PLUCK);
    }
    const raised = (note, up) => `${note.slice(0, -1)}${Number(note.at(-1)) + up}`;
    const LINE = [0, null, 2, 1, null, 3, 2, null, 4, null, 3, 5, null, 2, 4, null];
    const line = (bar, chord, { vel = 0.24, up = 1, from = 0, to = 16 } = {}) => LINE.forEach((k, step) => {
      if (k === null || step < from || step >= to) return;
      pluck(T(bar, step), raised(CHORDS[chord][k % 4], up + Math.floor(k / 4)), vel * (step % 4 ? 0.75 : 1), (step % 3 - 1) * 0.5);
    });

    // ---- what grows: a cloud of short notes, each off its pitch by less and less
    function grains(t0, t1, chords, vel) {
      let t = t0;
      while (t < t1) {
        const s = (t - t0) / (t1 - t0), chord = CHORDS[chords[Math.min(chords.length - 1, Math.floor(s * chords.length))]];
        const f = hz(chord[Math.floor(rand() * 4)]) * 2 ** (1 + Math.floor(rand() * 3));
        const off = (rand() * 2 - 1) * 900 * (1 - s) ** 1.6;
        const long = 0.018 + 0.09 * s * rand();
        chain(osc(rand() < 0.5 * (1 - s) ? 'triangle' : 'sine', f, t, t + long * 8 + 0.05, off), swell(t, vel * (0.35 + 0.65 * rand()), 0.002, long), panner(rand() * 1.8 - 0.9), GRAINS);
        t += (0.009 + 0.03 * s) * (0.5 + rand());
      }
      const g = gain(0);
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vel * 0.55, t0 + 0.05); g.gain.exponentialRampToValueAtTime(0.002, t1);
      const bp = biquad('bandpass', 5200, 0.5);
      for (let at = t0; at < t1; at += 3.5) noiseAt(at, Math.min(3.6, t1 - at), bp);
      chain(bp, g, GRAINS);
    }
    function rise(t0, t1, vel, top = 7000) {
      const bp = biquad('bandpass', 400, 1.2);
      bp.frequency.setValueAtTime(400, t0); bp.frequency.exponentialRampToValueAtTime(top, t1);
      const g = gain(0);
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vel, t1 - 0.02); g.gain.linearRampToValueAtTime(0, t1);
      for (let at = t0; at < t1; at += 3.5) noiseAt(at, Math.min(3.6, t1 - at), bp);
      chain(bp, g, FX);
    }
    /** A slider drawn along: a small tone that goes with it. */
    function drawn(t0, t1, from, to, vel) {
      const o = osc('triangle', from, t0, t1 + 0.1);
      o.frequency.setValueAtTime(from, t0); o.frequency.exponentialRampToValueAtTime(to, t1);
      const g = gain(0);
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vel, t0 + 0.03); g.gain.setValueAtTime(vel, t1 - 0.03); g.gain.linearRampToValueAtTime(0, t1 + 0.02);
      chain(o, biquad('bandpass', 1500, 0.6), g, FX);
      for (let t = t0; t < t1; t += 0.03) noiseAt(t, 0.01, biquad('bandpass', 3200, 2), swell(t, vel * 0.6, 0.0005, 0.002), FX);
    }

    // ------------------------------------------------------------------ the arrangement
    const chordOf = (bar) => PROGRESSION[bar - 1];
    function drums(bar, { hats = 1, to = 16, kicks = [0, 4, 8, 12], claps = [4, 12] } = {}) {
      for (const step of kicks) if (step < to) kick(T(bar, step), 0.92);
      for (const step of claps) if (step < to) clap(T(bar, step), 0.6);
      for (let step = 0; step < to; step += 1) {
        if (step % 4 === 2) hat(T(bar, step), 0.32 * hats, true);
        else if (step % 2) hat(T(bar, step), 0.13 * hats);
        shaker(T(bar, step), (step % 4 === 2 ? 0.2 : 0.1) * hats);
      }
    }
    const WALK = [[0, 0, 2.4], [3, 0, 1], [6, 12, 1.6], [8, 0, 2.4], [11, 7, 1], [14, 12, 1.6]];
    const low = (bar, chord, { to = 16, vel = 0.58 } = {}) => WALK.forEach(([step, up, len]) => { if (step < to) bass(T(bar, step), midi(ROOTS[chord]) + up, len, vel); });
    const tune = (bar, vel, up = 0) => TUNE[bar].forEach(([step, note, len], k) => { box(T(bar, step), raised(note, up), vel, (k % 3 - 1) * 0.3); reed(T(bar, step), raised(note, up), len, vel * 0.5); });

    // Bar 1: a truck. A click, and it is its scan.
    pad(0.02, 1, 'Amaj9', 0.5, 700); box(0.02, 'E5', 0.42, -0.3); box(T(1, 3), 'G#5', 0.36, 0.2); box(T(1, 6), 'B5', 0.4, -0.1);
    rise(0.4, 1, 0.36, 6000);
    shutter(1, 1.1); boom(1, 0.75); crash(1, 0.2); grains(1, 1.9, ['Amaj9'], 0.22); pad(1, 2, 'Amaj9', 0.8, 1700);
    box(1, 'C#6', 0.4, 0.3); box(T(1, 11), 'B5', 0.36, -0.2); box(T(1, 14), 'E6', 0.4, 0.2); bass(1, midi('A1'), 7, 0.5);

    // Bar 2: the ring, drawn in and put down.
    pad(2, 4, 'B11', 0.55, 900); bass(2, midi('B1'), 5, 0.42); bass(T(2, 8), midi('B1'), 3, 0.42);
    box(2, 'F#5', 0.36, -0.2); box(T(2, 3), 'E5', 0.3, 0.2);
    drawn(2.5, 3.1, 1300, 620, 0.2);
    for (const step of [2, 6, 10]) shaker(T(2, step), 0.14);
    setDown(3.5, 1); box(3.5, 'A5', 0.4, 0); box(T(2, 14), 'C#6', 0.36, 0.3);

    // Bars 3 to 5: round it. A note to every picture.
    const ROUND = { Emaj9: ['E5', 'G#5', 'B5', 'F#5', 'G#5', 'B5', 'D#6', 'B5'], 'C#m9': ['E5', 'G#5', 'C#6', 'B5', 'G#5', 'B5', 'E6', 'D#6'], B11: ['F#5', 'A5', 'C#6', 'E6', 'F#6', 'E6', 'C#6', 'A5', 'C#6', 'E6', 'F#6', 'A6'] };
    CLICKS.forEach((t, k) => {
      const bar = t < 6.01 ? 3 : t < 8.01 ? 4 : 5, notes = ROUND[chordOf(bar)], turn = Math.sin((k / 28) * Math.PI * 2) * 0.7;
      shutter(t, bar === 5 ? 0.62 : 0.78, turn);
      box(t, notes[(k - (bar === 3 ? 0 : bar === 4 ? 8 : 16)) % notes.length], 0.26 + 0.004 * k, turn);
    });
    for (const bar of [3, 4, 5]) {
      const chord = chordOf(bar), to = bar === 5 ? 12 : 16;
      pad(T(bar), bar === 5 ? 9.5 : T(bar + 1), chord, 0.5 + 0.08 * (bar - 3), 900 + 350 * (bar - 3));
      bass(T(bar), midi(ROOTS[chord]), 5, 0.5); bass(T(bar, 6), midi(ROOTS[chord]) + 7, 1.6, 0.42); bass(T(bar, 8), midi(ROOTS[chord]), 3.4, 0.5);
      // (Steps: a soft foot on every beat.)
      for (let step = 0; step < to; step += 4) kick(T(bar, step), 0.5 + 0.06 * (bar - 3));
      if (bar > 3) for (const step of [4, 12]) if (step < to) clap(T(bar, step), 0.3 + 0.08 * (bar - 3));
      for (let step = 0; step < to; step += 1) shaker(T(bar, step), step % 4 === 2 ? 0.18 : 0.08);
    }
    rise(8, 9.5, 0.4); box(9.5, 'B6', 0.42, 0); box(9.5, 'E6', 0.34, 0); setDown(9.5, 0.5); rise(9.5, 10, 0.4, 9000);

    // Bars 6 and 7: it grows.
    boom(10, 1); crash(10, 0.32); grains(10, 14, ['Emaj9', 'C#m9'], 0.3);
    for (const bar of [6, 7]) {
      const chord = chordOf(bar);
      drums(bar, { hats: 0.7 + 0.25 * (bar - 6), kicks: bar === 6 ? [0, 6, 8] : [0, 6, 8, 14], claps: [4, 12] });
      low(bar, chord); pad(T(bar), T(bar + 1), chord, 0.7, 1100 + 500 * (bar - 6)); line(bar, chord, { vel: 0.14 + 0.07 * (bar - 6) });
    }
    [['B5', 12], ['D#6', 13], ['E6', 13.5]].forEach(([note, t], k) => box(t, note, 0.3 + 0.03 * k, k % 2 ? 0.3 : -0.3));

    // Bar 8: trimmed. Everything closes; what the sliders do; the snip.
    boom(14, 0.6); pad(14, 15.5, 'F#m9', 0.75, 2600); low(8, 'F#m9', { to: 12 }); line(8, 'F#m9', { to: 12, vel: 0.24 });
    for (const step of [0, 4, 8]) kick(T(8, step), 0.8);
    ['A5', 'C#6', 'E6', 'G#6'].forEach((note, k) => box(14 + k * 0.02, note, 0.3, k * 0.3 - 0.45));
    drawn(14.25, 14.8, 700, 1500, 0.16); drawn(14.95, 15.4, 1500, 800, 0.16);
    shutter(15.5, 1.1); setDown(15.5, 0.6); rise(15.5, 16, 0.45, 9000);
    for (let k = 0; k < 4; k += 1) noiseAt(15.5 + k * STEP, 0.2, biquad('bandpass', 1500, 0.8), swell(15.5 + k * STEP, 0.16 + 0.07 * k, 0.001, 0.03), FX);

    // Bars 9 to 12: it turns, and it stands in a room.
    boom(16, 0.9); crash(16, 0.34);
    for (const bar of [9, 10, 11, 12]) {
      const chord = chordOf(bar), high = bar > 10;
      drums(bar, { hats: high ? 1.2 : 1, to: bar === 12 ? 14 : 16 });
      low(bar, chord, { vel: 0.64 }); pad(T(bar), T(bar + 1), chord, 0.62, high ? 2100 : 1600); line(bar, chord, { vel: high ? 0.22 : 0.17, up: high ? 2 : 1 });
      tune(bar, 0.42);
      if (high) TUNE[bar].forEach(([step, note, len]) => reed(T(bar, step), raised(note, -1), len, 0.12));
    }
    crash(20, 0.24); setDown(20.5, 1.1); shutter(22.5, 0.8, 0.3); shutter(23.5, 0.8, -0.3);
    for (const [step, vel] of [[14, 0.4], [15, 0.5]]) clap(T(12, step), vel);

    // Bar 13: the shelf. The box, winding down.
    pad(24, 26, 'F#m9', 0.45, 800); bass(24, midi('F#1'), 7, 0.45); bass(25, midi('B1'), 7, 0.42); kick(24, 0.7);
    [['G#5', 0], ['E5', 2], ['C#5', 4], ['A5', 6], ['G#5', 8], ['F#5', 10], ['E5', 12], ['F#5', 14]].forEach(([note, step], k) => box(T(13, step), note, 0.38 - 0.012 * k, k % 2 ? 0.35 : -0.35));
    rise(24.8, 26, 0.36);

    // Bars 14 and 15: the arrival, and one last picture.
    boom(26, 1); crash(26, 0.32); kick(26, 0.9); shutter(26, 0.7);
    pad(26, 28.7, 'Emaj9', 0.7, 1700); bass(26, midi('E1'), 14, 0.62);
    [['E5', 0], ['G#5', 2], ['B5', 4], ['D#6', 6], ['F#6', 8], ['E6', 12]].forEach(([note, step], k) => box(T(14, step), note, 0.42, k % 2 ? 0.35 : -0.35));
    clap(T(14, 4), 0.3); clap(T(14, 12), 0.3); for (const step of [2, 6, 10, 14]) shaker(T(14, step), 0.14);
    box(28, 'B5', 0.36, -0.2); box(28.25, 'G#5', 0.32, 0.2); shutter(28.5, 1); box(28.5, 'E6', 0.44, 0); box(28.5, 'B6', 0.26, 0.2); bass(28.5, midi('E2'), 5, 0.4);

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
      version, seconds: p.seconds, bars: p.bars, bpm: BPM, barSeconds: 16 * STEP, arrival: T(14),
      sections: p.sections.map(({ name, from, to, start, end }) => ({ name, bars: [from, to], start, end })),
      chords: PROGRESSION.map((chord, i) => ({ bar: i + 1, time: T(i + 1), chord })),
      hits: HITS,
    };
  }

  window.QUAR = { render, readChunk, meta, SR, STEP };
})();
