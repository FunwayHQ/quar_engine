/* TestoRace's theme: the composition and its synthesis, for the monster trucks' 30 s video.
 *
 * Runs in a page, as synth.js and gyrolane.js do, and answers to the same
 * calls: window.QUAR.render(30) renders it in an OfflineAudioContext (48 kHz,
 * stereo) and keeps the result for window.QUAR.readChunk(); window.QUAR.meta(30)
 * says where its bars, sections and hits fall. Everything is made here from
 * oscillators and noise computed in code; all randomness comes from seeded
 * generators.
 *
 * A stomp: heavy blues rock, 128 beats a minute in 4/4 (a sixteenth is
 * 0.1171875 s; a bar 1.875 s), in G, so that the lights are the game's own
 * (they beep G4, the green G5: TestoSounds in quar-testorace-sounds.js). Two
 * guitars through driven amplifiers, one on each side, a third that sings, a
 * bass, a big kit in a big hall, an arena full of people who stamp, clap and
 * shout "hey", and the trucks' own engines, eight cylinders that do not fire
 * quite alike. Sixteen bars:
 *
 *   1-4   the four trucks in their landscapes, a bar each: a chord, the
 *         truck's engine, and an answer: a guitar for Quarter Ton, a horn for
 *         Big Dill, a bell for Granny Smash, a whistle for Kettle Black
 *   5-6   quiet; the arena is put down (8.44 s) and the people wake
 *   7     the last red light, revs; green (12.19 s)
 *   8     the riff; the old cars crushed (14.06 s)
 *   9     off the ramp, the band gone; wheels up (15.94 s), down (16.41 s)
 *   10    the floodlights thrown on (17.34 s): half as fast, an octave down
 *   11    the riff again, the third guitar over it
 *   12-13 one at its real size: wide chords; its doors, bonnet and back, three
 *         sixteenths apart from 21.09 s; the build
 *   14-16 the arrival on the downbeat (24.375 s, the end card), in G major
 */
(function () {
  'use strict';

  const SR = 48000;
  const BPM = 128;
  const STEP = 60 / BPM / 4;            // a sixteenth note: 0.1171875 s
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
  const PROGRESSION = ['G5', 'Bb5', 'C5', 'D5', 'G5', 'G5', 'D5', 'G5', 'G5', 'G5', 'C5', 'Eb', 'D', 'G', 'G', 'G'];
  // The riff, for the low guitars: [step, note, sixteenths, held down by the hand's edge].
  const RIFF = [
    [0, 'G2', 2], [2, 'G2', 1, true], [3, 'G2', 1, true], [4, 'F3', 1], [5, 'G2', 1, true], [6, 'D3', 2],
    [8, 'G2', 1, true], [9, 'G2', 1, true], [10, 'Bb2', 1], [11, 'B2', 2], [13, 'G2', 1, true], [14, 'D3', 1], [15, 'F3', 1],
  ];
  const RIFF_UP = [
    [0, 'C3', 2], [2, 'C3', 1, true], [3, 'C3', 1, true], [4, 'Bb3', 1], [5, 'C3', 1, true], [6, 'G3', 2],
    [8, 'C3', 1, true], [9, 'C3', 1, true], [10, 'Eb3', 1], [11, 'E3', 2], [13, 'F3', 1], [14, 'D3', 2],
  ];
  // The third guitar: [step, note, sixteenths, semitones it is bent up from].
  const LICK = [[7, 'G4', 1], [8, 'Bb4', 1], [9, 'C5', 2, -2], [11, 'Bb4', 1], [12, 'G4', 1], [13, 'F4', 1], [14, 'G4', 2]];
  const SOLO = [[0, 'G5', 3, -2], [3, 'E5', 1], [4, 'D5', 1], [5, 'C5', 1], [6, 'Eb5', 2, -1], [8, 'C5', 1], [9, 'Bb4', 1], [10, 'C5', 1], [11, 'E5', 1], [12, 'G5', 1], [13, 'A5', 1], [14, 'C6', 2, -2]];
  const WIDE = {
    12: [[0, 'Bb4', 4, -2], [4, 'Eb5', 3], [7, 'G5', 3], [10, 'F5', 3], [13, 'Eb5', 3]],
    13: [[0, 'F#5', 5, -2], [5, 'E5', 1], [6, 'D5', 2], [8, 'A5', 8, -2]],
    14: [[0, 'B5', 4, -2], [4, 'A5', 2], [6, 'G5', 2], [8, 'D5', 2], [10, 'E5', 1, -1], [11, 'D5', 1], [12, 'G5', 10]],
  };
  // The engines, as the game has them: how high each runs, how rough, how bright.
  const ENGINES = [
    { pitch: 1, rough: 0.5, bright: 1 },
    { pitch: 0.82, rough: 0.75, bright: 0.75 },
    { pitch: 1.14, rough: 0.35, bright: 1.1 },
    { pitch: 0.92, rough: 0.65, bright: 1.2 },
  ];
  const CYLINDERS = [0, 0.34, 0.5, 0.22, 0.85, 0.2, 0.34, 0.16, 1, 0.1, 0.16, 0.08, 0.36, 0.05, 0.08, 0.04, 0.26];

  const SECTIONS = [
    { name: 'the four', from: 1, to: 4 },
    { name: 'put down', from: 5, to: 6 },
    { name: 'lights', from: 7, to: 7 },
    { name: 'race', from: 8, to: 9 },
    { name: 'night', from: 10, to: 10 },
    { name: 'sticks', from: 11, to: 11 },
    { name: 'real size', from: 12, to: 13 },
    { name: 'arrival', from: 14, to: 16 },
  ];
  const HITS = [
    { time: T(1), what: 'Quarter Ton: a chord, its engine, a guitar' },
    { time: T(2), what: 'Big Dill: its horn' },
    { time: T(3), what: 'Granny Smash: a bell' },
    { time: T(4), what: 'Kettle Black: it whistles' },
    { time: T(5, 8), what: 'the arena is put down' },
    { time: T(7), what: 'the last red light (G4)' },
    { time: T(7, 8), what: 'green (G5)' },
    { time: T(8), what: 'the riff: the whole band' },
    { time: T(8, 8), what: 'the old cars crushed' },
    { time: T(9, 3), what: 'off the ramp: the band stops' },
    { time: T(9, 8), what: 'wheels up' },
    { time: T(9, 12), what: 'down again' },
    { time: T(10, 4), what: 'the floodlights thrown on: half as fast' },
    { time: T(11), what: 'the riff again, a third guitar over it' },
    { time: T(12, 4), what: 'a door; the other, the bonnet and the back three sixteenths after each other' },
    { time: T(14), what: 'the arrival on the downbeat (the end card)' },
    { time: 29.92, what: 'silence' },
  ];

  function plan(version) {
    if (version !== 30) throw new Error('TestoRace\'s theme has one length: 30 s');
    const bars = 16;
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
    const osc = (type, f, t0, t1, cents = 0) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = cents; o.start(t0); o.stop(t1); return o; };
    /** A gain that comes up in `rise` seconds and dies away with the time constant `tau`, from `hold` seconds on. */
    const swell = (t, vel, rise, tau, hold = 0) => { const g = gain(0); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + rise); g.gain.setTargetAtTime(0, t + rise + hold, tau); return g; };

    const noise = ctx.createBuffer(2, 4 * SR, SR);
    for (let ch = 0; ch < 2; ch++) {
      const r = seeded(8800 + ch);
      const d = noise.getChannelData(ch);
      for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
    }
    const noiseAt = (t, seconds, ...nodes) => {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      chain(src, ...nodes);
      src.start(t, rand() * 3, seconds);
    };

    // ---- the bus: a hall the size of an arena, an echo for the third guitar, gentle glue
    const bus = gain(1);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -15; comp.knee.value = 8; comp.ratio.value = 2.6; comp.attack.value = 0.014; comp.release.value = 0.16;
    chain(bus, biquad('highpass', 30, 0.7), comp, ctx.destination);
    const ir = ctx.createBuffer(2, Math.round(2.6 * SR), SR);
    for (let ch = 0; ch < 2; ch++) {
      const r = seeded(6100 + ch * 17);
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / SR;
        lp += (1 - Math.exp(-2 * Math.PI * (1800 + 7000 * Math.exp(-t / 0.4)) / SR)) * ((r() * 2 - 1) - lp);
        d[i] = lp * Math.exp(-6.9 * t / 2.1) * Math.min(1, t / 0.006) * 0.3;
      }
    }
    const reverb = gain(1);
    const conv = ctx.createConvolver(); conv.normalize = true; conv.buffer = ir;
    chain(reverb, biquad('highpass', 260, 0.7), conv, gain(dB(-7)), bus);
    const echo = gain(1);
    const dl = ctx.createDelay(1); dl.delayTime.value = 3 * STEP;
    const dr = ctx.createDelay(1); dr.delayTime.value = 3 * STEP;
    const back = gain(0.3);
    const merge = ctx.createChannelMerger(2);
    chain(echo, biquad('highpass', 500, 0.7), biquad('lowpass', 3600, 0.6), dl);
    dl.connect(merge, 0, 0); dl.connect(dr); dr.connect(merge, 0, 1); dr.connect(back); back.connect(dl);
    chain(merge, gain(dB(-10)), bus);
    const out = (level, toRoom = 0, toEcho = 0) => {
      const g = gain(dB(level));
      g.connect(bus);
      if (toRoom) g.connect(gain(toRoom)).connect(reverb);
      if (toEcho) g.connect(gain(toEcho)).connect(echo);
      return g;
    };
    const GUITAR = out(-9.5, 0.1);
    const LEAD = out(-9, 0.28, 0.3);
    const BASS = out(-7.5);
    const KIT = out(-5, 0.1);
    const SNARE = out(-6, 0.3);
    const BRIGHT = out(-11, 0.3);
    const PEOPLE = out(-13, 0.4);
    const CLAPS = out(-10, 0.4);
    const MOTOR = out(-13, 0.1);
    const FX = out(-10, 0.3);
    const BEEP = out(-10, 0.35);

    // ---- an amplifier: driven until it bends, then through a loudspeaker's cone, which passes nothing very high or low
    const bend = (drive, lean) => Float32Array.from({ length: 2049 }, (_, i) => { const x = (i - 1024) / 1024; return Math.tanh(x * drive + lean) - Math.tanh(lean); });
    function amplifier(drive, lean, pan, bus, { low = 85, mid = 2400, high = 4600 } = {}) {
      const input = gain(1);
      const shaper = ctx.createWaveShaper();
      shaper.curve = bend(drive, lean); shaper.oversample = '4x';
      chain(input, biquad('highpass', 95, 0.7), biquad('peaking', 720, 0.8, 5), shaper, biquad('highpass', low, 0.8), biquad('peaking', 420, 1, -3), biquad('peaking', mid, 0.9, 4), biquad('lowpass', high, 0.9), biquad('lowpass', high * 1.15, 0.7), gain(0.5), panner(pan), bus);
      return input;
    }
    const AMPS = [amplifier(9, 0.2, -0.78, GUITAR), amplifier(8, 0.28, 0.78, GUITAR, { mid: 2100, high: 4200 })];
    const SINGER = amplifier(7, 0.15, 0.06, LEAD, { low: 180, mid: 1500, high: 4000 });

    /** A string plucked: a saw and a pulse whose top goes first; `held` by the hand's edge it is only a thud with a note in it. */
    function pluck(t, f, seconds, vel, held, cents, into) {
      const g = gain(0);
      const end = t + (held ? 0.09 : seconds);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.002);
      g.gain.setTargetAtTime(vel * (held ? 0.2 : 0.62), t + 0.002, held ? 0.03 : 0.4);
      g.gain.setTargetAtTime(0, end - 0.012, 0.012);
      const lp = biquad('lowpass', 5200, 0.6);
      lp.frequency.setValueAtTime(held ? 1500 : 5600, t); lp.frequency.setTargetAtTime(held ? 420 : 2600, t, held ? 0.03 : 0.3);
      for (const [type, level, off] of [['sawtooth', 0.6, 0], ['square', 0.25, 3]]) {
        const o = osc(type, f, t, end + 0.12, cents + off);
        // Struck, a string begins a little sharp.
        o.frequency.setValueAtTime(f * 1.012, t); o.frequency.setTargetAtTime(f, t, 0.02);
        chain(o, gain(level), lp);
      }
      chain(lp, g, into);
      noiseAt(t, 0.012, biquad('bandpass', 2600, 1), gain(vel * 0.25), g);
    }
    /** The two low guitars: root and fifth (and the octave above, left to ring), each played twice, never quite alike. */
    function power(t, note, sixteenths, vel = 0.5, held = false, ups = held ? [0, 7] : [0, 7, 12]) {
      AMPS.forEach((amp, side) => {
        const late = rand() * 0.007;
        for (const up of ups) pluck(t + late, hz(note) * 2 ** (up / 12), sixteenths * STEP * (held ? 1 : 0.94), vel * (up ? 0.34 : 0.5), held, (side ? 6 : -5) + (rand() - 0.5) * 5, amp);
      });
    }
    /** The third guitar sings: bent up to its notes, and shaken when they are long. */
    function solo(t, note, sixteenths, bent = 0, vel = 0.42) {
      const f = hz(note), len = sixteenths * STEP;
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.005); g.gain.setTargetAtTime(vel * 0.7, t + 0.01, 0.5); g.gain.setTargetAtTime(0, t + len - 0.01, 0.02);
      const lp = biquad('lowpass', 3800, 0.8);
      for (const [type, level, cents] of [['sawtooth', 0.55, -3], ['square', 0.3, 3]]) {
        const o = osc(type, f, t, t + len + 0.25, cents);
        if (bent) { o.frequency.setValueAtTime(f * 2 ** (bent / 12), t); o.frequency.setValueAtTime(f * 2 ** (bent / 12), t + 0.03); o.frequency.exponentialRampToValueAtTime(f, t + 0.03 + Math.min(0.12, len * 0.45)); }
        if (len > 0.3) { const shake = osc('sine', 5.8, t, t + len + 0.25); const deep = gain(0); deep.gain.setValueAtTime(0, t + 0.2); deep.gain.linearRampToValueAtTime(f * 0.013, t + 0.45); chain(shake, deep, o.frequency); }
        chain(o, gain(level), lp);
      }
      chain(lp, g, SINGER);
    }

    // ---- the bass, with a little of the amplifier in it
    const bassShaper = ctx.createWaveShaper(); bassShaper.curve = bend(2.6, 0.12); bassShaper.oversample = '2x';
    chain(bassShaper, biquad('lowpass', 1500, 0.7), BASS);
    function bass(t, m, sixteenths, vel, ring = 0) {
      const f = 440 * 2 ** ((m - 69) / 12), len = sixteenths * STEP;
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.004); g.gain.setTargetAtTime(vel * 0.72, t + 0.004, 0.12); g.gain.setTargetAtTime(0, ring ? t + 0.4 : t + len - 0.02, ring || 0.018);
      for (const [type, ratio, level] of [['sawtooth', 1, 0.34], ['triangle', 1, 0.5], ['sine', 1, 0.4]]) chain(osc(type, f * ratio, t, t + len + (ring ? ring * 6 : 0.2)), gain(level), g);
      chain(g, bassShaper);
    }

    // ---- the kit, struck hard in a big hall
    function kick(t, vel) {
      const o = osc('sine', 150, t, t + 0.8);
      o.frequency.setValueAtTime(190, t); o.frequency.exponentialRampToValueAtTime(52, t + 0.055);
      chain(o, swell(t, vel, 0.001, 0.1, 0.03), KIT);
      noiseAt(t, 0.02, biquad('bandpass', 3400, 0.8), swell(t, vel * 0.55, 0.0005, 0.004), KIT);
    }
    function snare(t, vel, pan = 0) {
      for (const [f, level] of [[196, 0.5], [286, 0.28]]) { const o = osc('triangle', f, t, t + 0.4); o.frequency.setValueAtTime(f * 1.25, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.03); chain(o, swell(t, vel * level, 0.001, 0.055), panner(pan), SNARE); }
      noiseAt(t, 0.5, biquad('highpass', 1300, 0.7), biquad('lowpass', 9500, 0.6), swell(t, vel * 0.62, 0.001, 0.075), panner(pan), SNARE);
    }
    function hat(t, vel, open = false) { noiseAt(t, open ? 0.5 : 0.12, biquad('highpass', 7600, 0.8), swell(t, vel, 0.001, open ? 0.13 : 0.018), panner(0.3), KIT); }
    function tom(t, f, vel, pan) {
      const o = osc('sine', f, t, t + 0.9);
      o.frequency.setValueAtTime(f * 1.6, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.06);
      chain(o, swell(t, vel, 0.001, 0.14, 0.03), panner(pan), KIT);
      noiseAt(t, 0.04, biquad('bandpass', 1800, 0.8), swell(t, vel * 0.3, 0.001, 0.01), panner(pan), KIT);
    }
    function crash(t, vel, pan = 0) { noiseAt(t, 3.4, biquad('highpass', 3600, 0.7), biquad('lowpass', 13000, 0.5), swell(t, vel, 0.002, 0.65), panner(pan), BRIGHT); }
    function boom(t, vel) {
      const o = osc('sine', 60, t, t + 2.6);
      o.frequency.setValueAtTime(92, t); o.frequency.exponentialRampToValueAtTime(34, t + 0.6);
      chain(o, swell(t, vel, 0.002, 0.34, 0.03), BASS);
    }
    function sweep(t0, t1, f0, f1, vel, Q = 1.6, shape = 'rise') {
      const bp = biquad('bandpass', f0, Q);
      bp.frequency.setValueAtTime(f0, t0); bp.frequency.exponentialRampToValueAtTime(f1, t1);
      const g = gain(0);
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vel, shape === 'rise' ? t1 - 0.01 : t0 + (t1 - t0) * 0.25); g.gain.linearRampToValueAtTime(0, t1);
      noiseAt(t0, t1 - t0 + 0.05, bp, g, BRIGHT);
    }

    // ---- the people: they stamp, clap, shout and roar
    function stamp(t, vel) {
      for (let i = 0; i < 7; i += 1) {
        const late = i ? rand() * 0.028 : 0;
        const o = osc('sine', 80, t + late, t + late + 0.4);
        o.frequency.setValueAtTime(100 + rand() * 40, t + late); o.frequency.exponentialRampToValueAtTime(46 + rand() * 12, t + late + 0.07);
        chain(o, swell(t + late, vel * (i ? 0.22 : 0.8), 0.002, 0.07), panner(i ? rand() * 1.6 - 0.8 : 0), KIT);
        noiseAt(t + late, 0.06, biquad('lowpass', 700, 0.7), swell(t + late, vel * 0.2, 0.002, 0.02), panner(rand() * 1.6 - 0.8), KIT);
      }
    }
    function claps(t, vel) {
      for (let i = 0; i < 12; i += 1) {
        const late = rand() * rand() * 0.045;
        noiseAt(t + late, 0.12, biquad('bandpass', 1100 + rand() * 1300, 1.3), swell(t + late, vel * (0.3 + rand() * 0.3), 0.001, 0.012 + rand() * 0.02), panner(rand() * 1.8 - 0.9), CLAPS);
      }
    }
    /** "Hey!": thirty voices, each its own height, through a mouth going from one vowel to the next. */
    function hey(t, vel, seconds = 0.2) {
      const mouth = [[560, 480, 5, 1], [1750, 2150, 7, 0.7], [2600, 2900, 8, 0.4]].map(([from, to, q, level]) => {
        const bp = biquad('bandpass', from, q);
        bp.frequency.setValueAtTime(from, t); bp.frequency.linearRampToValueAtTime(to, t + seconds);
        chain(bp, gain(level * 1.6), PEOPLE);
        return bp;
      });
      for (let i = 0; i < 16; i += 1) {
        const f = (i % 3 ? 165 : 250) * (0.86 + rand() * 0.34), late = rand() * 0.03;
        const o = osc('sawtooth', f, t + late, t + seconds + 0.3);
        o.frequency.setValueAtTime(f * 0.92, t + late); o.frequency.linearRampToValueAtTime(f * 1.06, t + late + 0.05); o.frequency.linearRampToValueAtTime(f * 0.86, t + seconds + 0.1);
        const g = swell(t + late, vel * 0.24, 0.015, 0.045, seconds * 0.6);
        const pan = panner(rand() * 1.6 - 0.8);
        chain(o, g, pan);
        for (const bp of mouth) pan.connect(bp);
      }
      noiseAt(t, seconds + 0.1, biquad('bandpass', 1500, 0.8), swell(t, vel * 0.3, 0.01, 0.05, seconds * 0.4), PEOPLE);
    }
    /** The roar, as the game's: noise shaped by a mouth's own notes, and whoops over it. */
    function roar(t, seconds, vel, rise = 0.16, whoops = 6) {
      for (const [f, q, level] of [[620, 3, 1], [1120, 4, 0.7], [2500, 5, 0.28]]) for (const side of [-0.6, 0.6]) {
        const g = gain(0);
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel * level, t + rise); g.gain.setValueAtTime(vel * level, t + Math.max(rise, seconds * 0.5)); g.gain.setTargetAtTime(0, t + Math.max(rise, seconds * 0.5), seconds * 0.16);
        const bp = biquad('bandpass', f * (side > 0 ? 1.06 : 0.95), q);
        for (let at = 0; at < seconds; at += 3.6) noiseAt(t + at, Math.min(3.7, seconds + 0.4 - at), bp);
        chain(bp, g, panner(side), PEOPLE);
      }
      for (let i = 0; i < whoops; i += 1) {
        const from = 620 + rand() * 620, at = t + rise * 0.5 + rand() * seconds * 0.6, long = 0.14 + rand() * 0.18;
        const o = osc('triangle', from, at, at + long + 0.1);
        o.frequency.setValueAtTime(from, at); o.frequency.exponentialRampToValueAtTime(from * (1.25 + rand() * 0.4), at + long);
        chain(o, swell(at, vel * 0.16, 0.03, 0.04, long * 0.6), panner(rand() * 1.6 - 0.8), PEOPLE);
      }
    }

    // ---- an engine: eight cylinders that do not fire quite alike, through its pipes; `revs` is [[seconds, 0 to 1], ...]
    const cylinders = ctx.createPeriodicWave(Float32Array.from(CYLINDERS, (v, k) => (k % 3 === 1 ? v * 0.5 : 0)), Float32Array.from(CYLINDERS));
    const pipes = bend(3.2, 0);
    function engine(n, revs, vel, pan = 0) {
      const { pitch, rough, bright } = ENGINES[n];
      const [t0, t1] = [revs[0][0], revs[revs.length - 1][0]];
      const o = ctx.createOscillator(); o.setPeriodicWave(cylinders); o.start(t0); o.stop(t1 + 0.1);
      const drive = ctx.createWaveShaper(); drive.curve = pipes;
      const lp = biquad('lowpass', 400, 1.2);
      const whine = osc('triangle', 300, t0, t1 + 0.1);
      const whineLevel = gain(0);
      const g = gain(0);
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vel, t0 + 0.04); g.gain.setValueAtTime(vel, Math.max(t0 + 0.05, t1 - 0.12)); g.gain.linearRampToValueAtTime(0, t1);
      const at = (t) => { let k = 0; while (k < revs.length - 2 && revs[k + 1][0] < t) k += 1; const [[a, x], [b, y]] = [revs[k], revs[k + 1]]; return x + (y - x) * Math.min(1, Math.max(0, (t - a) / (b - a))); };
      for (let t = t0; t <= t1; t += 0.02) {
        const r = at(t);
        const f = (15 + r * 34) * pitch * (1 + (rand() - 0.5) * 0.05 * rough * (1 - r));
        o.frequency.linearRampToValueAtTime(f, t + 0.0001); lp.frequency.linearRampToValueAtTime((300 + r * 2300) * bright, t + 0.0001);
        whine.frequency.linearRampToValueAtTime(f * 21, t + 0.0001); whineLevel.gain.linearRampToValueAtTime(0.09 * r * r, t + 0.0001);
      }
      chain(o, drive, lp, biquad('peaking', 150, 1, 7), g);
      chain(whine, whineLevel, g);
      chain(g, panner(pan), MOTOR);
    }
    /** A lorry's horn: two trumpets of its own. */
    function horn(t, seconds, vel, notes = ['Bb3', 'D4'], pan = 0) {
      const bp = biquad('peaking', 900, 0.8, 6);
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.03); g.gain.setValueAtTime(vel, t + seconds - 0.03); g.gain.linearRampToValueAtTime(0, t + seconds);
      for (const note of notes) for (const cents of [-6, 7]) { const o = osc('sawtooth', hz(note), t, t + seconds + 0.02, cents); o.frequency.setValueAtTime(hz(note) * 0.97, t); o.frequency.linearRampToValueAtTime(hz(note), t + 0.05); chain(o, gain(0.3), bp); }
      chain(bp, biquad('lowpass', 3000, 0.8), g, panner(pan), FX);
    }
    /** A bicycle's bell: two thumbs' worth. */
    function bell(t, vel, pan = 0) {
      for (let i = 0; i < 6; i += 1) for (const [f, level] of [[2093, 1], [3520, 0.5], [5274, 0.3]]) chain(osc('sine', f * (i % 2 ? 1.004 : 1), t + i * 0.034, t + i * 0.034 + 0.9), swell(t + i * 0.034, vel * level * (1 - i * 0.08), 0.001, i === 5 ? 0.16 : 0.05), panner(pan), FX);
    }
    /** The kettle comes to the boil. */
    function whistle(t0, t1, vel, pan = 0) {
      const g = gain(0);
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vel, t0 + (t1 - t0) * 0.55); g.gain.setValueAtTime(vel, t1 - 0.06); g.gain.linearRampToValueAtTime(0, t1);
      for (const [f, level] of [[1568, 0.5], [1601, 0.4], [3136, 0.08]]) {
        const o = osc('sine', f, t0, t1 + 0.02);
        o.frequency.setValueAtTime(f * 0.62, t0); o.frequency.exponentialRampToValueAtTime(f, t0 + (t1 - t0) * 0.6); o.frequency.linearRampToValueAtTime(f * 1.02, t1);
        chain(osc('sine', 11, t0, t1), gain(f * 0.006), o.frequency);
        chain(o, gain(level), g);
      }
      noiseAt(t0, t1 - t0, biquad('bandpass', 3800, 1.2), gain(0.35), g);
      chain(g, panner(pan), FX);
    }
    /** Old cars under big wheels: sheet metal, glass, and what is under it all. */
    function crunch(t, vel) {
      noiseAt(t, 0.5, biquad('bandpass', 900, 0.6), swell(t, vel, 0.002, 0.09), FX);
      noiseAt(t + 0.03, 0.4, biquad('highpass', 3500, 0.7), swell(t + 0.03, vel * 0.5, 0.002, 0.07), FX);
      for (const [f, late, level] of [[147, 0, 0.7], [208, 0.02, 0.5], [331, 0.05, 0.4], [466, 0.09, 0.3]]) {
        const o = osc('sawtooth', f, t + late, t + late + 0.4);
        o.frequency.setValueAtTime(f * 1.4, t + late); o.frequency.exponentialRampToValueAtTime(f * 0.4, t + late + 0.25);
        chain(o, biquad('bandpass', f * 3, 2), swell(t + late, vel * level, 0.002, 0.07), panner(rand() - 0.5), FX);
      }
      for (let i = 0; i < 16; i += 1) { const at = t + 0.02 + rand() * 0.5; chain(osc('sine', 2300 + rand() * 4200, at, at + 0.3), swell(at, vel * 0.11, 0.001, 0.015 + rand() * 0.05), panner(rand() * 1.6 - 0.8), FX); }
    }
    /** A latch, and what it held swinging out on its gas strut. */
    function latch(t, vel, pan) {
      for (const [f, late, level] of [[640, 0, 0.5], [220, 0.008, 0.9], [1480, 0.004, 0.3]]) chain(osc('triangle', f, t + late, t + late + 0.3), swell(t + late, vel * level, 0.001, 0.025), panner(pan), FX);
      noiseAt(t, 0.06, biquad('bandpass', 2400, 1), swell(t, vel * 0.8, 0.001, 0.01), panner(pan), FX);
      const bp = biquad('bandpass', 2600, 1.2);
      bp.frequency.setValueAtTime(1600, t + 0.03); bp.frequency.exponentialRampToValueAtTime(4200, t + 0.32);
      noiseAt(t + 0.03, 0.36, bp, swell(t + 0.03, vel * 0.3, 0.06, 0.08, 0.1), panner(pan), FX);
    }
    function beep(t, note, seconds, vel) { for (const [ratio, level, type] of [[1, 0.7, 'sine'], [1, 0.28, 'square']]) chain(osc(type, hz(note) * ratio, t, t + seconds + 0.3), swell(t, vel * level, 0.004, 0.05, seconds * 0.8), BEEP); }

    // ------------------------------------------------------------------ the arrangement
    const riff = (bar, line, { from = 0, to = 16, vel = 0.6, down = 0 } = {}) => line.forEach(([step, note, len, held]) => {
      if (step < from || step >= to) return;
      power(T(bar, step), down ? raise(note, -down) : note, len, held ? vel * 0.85 : vel, held);
      bass(T(bar, step), midi(note) - 12, len, (held ? 0.46 : 0.62) * (vel / 0.6));
    });
    const sing = (bar, line, vel) => line.forEach(([step, note, len, bent]) => solo(T(bar, step), note, len, bent ?? 0, vel));
    /** The kit for a bar, or for its sixteenths from `from` up to `to`. */
    function drums(bar, { from = 0, to = 16, vel = 1, people = true } = {}) {
      const on = (step) => step >= from && step < to;
      for (const step of [0, 3, 8, 11]) if (on(step)) kick(T(bar, step), (step % 8 ? 0.7 : 0.95) * vel);
      for (const step of [4, 12]) if (on(step)) { snare(T(bar, step), 0.8 * vel); if (people) claps(T(bar, step), 0.5 * vel); }
      for (let step = from; step < to; step += 2) hat(T(bar, step), (step % 4 ? 0.13 : 0.2) * vel, step === 14);
    }
    const roll = (bar, notes) => notes.forEach(([step, f, vel], i) => tom(T(bar, step), f, vel, 0.5 - i * (1 / notes.length)));

    // 1-4: the four, a bar each: a chord and a boom, the people stamping, an engine, and each truck's own answer.
    [['G2', 0], ['Bb2', 1], ['C3', 2], ['D3', 3]].forEach(([root, i]) => {
      const bar = i + 1, t = T(bar);
      power(t, root, 7, 0.62);
      bass(t, midi(root) - 12, 6, 0.66);
      boom(t, 0.55);
      crash(t, i ? 0.3 : 0.42, i % 2 ? 0.3 : -0.3);
      kick(t, 1);
      for (const step of [0, 6, 8]) stamp(T(bar, step), 0.6);
      for (const step of [4, 12]) { claps(T(bar, step), 0.62); snare(T(bar, step), 0.5); }
      engine(i, [[t, 0.1], [T(bar, 3), 0.95], [T(bar, 5), 0.35], [T(bar, 8), 0.85], [T(bar, 12), 0.2], [T(bar, 16), 0.16]], 0.5, [-0.25, 0.25, -0.2, 0.2][i]);
    });
    sing(1, LICK, 0.42);
    horn(T(2, 8), 0.14, 0.4); horn(T(2, 10), 0.14, 0.4); horn(T(2, 12), 0.4, 0.46);
    for (const [step, note] of [[13, 'Bb2'], [14, 'B2'], [15, 'B2']]) power(T(2, step), note, 1, 0.44, true);
    bell(T(3, 7), 0.32, 0.3); bell(T(3, 10), 0.32, -0.3);
    sing(3, [[12, 'E5', 1, -1], [13, 'D5', 1], [14, 'C5', 2]], 0.38);
    whistle(T(4, 4), T(4, 15), 0.42, 0.1);
    roll(4, [[10, 196, 0.6], [11, 196, 0.6], [12, 147, 0.7], [13, 147, 0.7], [14, 110, 0.8], [15, 82, 0.9]]);

    // 5-6: quiet. A string held down, ticking; the arena on 8.44 s, and its people.
    power(T(5), 'G2', 6, 0.5); bass(T(5), midi('G1'), 5, 0.5); kick(T(5), 0.8); crash(T(5), 0.2);
    for (let step = 4; step < 8; step += 1) hat(T(5, step), step % 2 ? 0.08 : 0.15);
    sweep(T(5, 2), T(5, 8), 300, 5200, 0.34);
    boom(T(5, 8), 0.9); kick(T(5, 8), 1); crash(T(5, 8), 0.3); crunch(T(5, 8), 0.16);
    roar(T(5, 8), 3.0, 0.4, 0.5, 14);
    for (const step of [10, 11, 12, 13, 14, 15]) power(T(5, step), 'G2', 1, 0.36, true);
    for (let step = 0; step < 16; step += 1) { power(T(6, step), step < 12 ? 'G2' : 'F2', 1, 0.36 + step * 0.012, true); if (step % 2 === 0) bass(T(6, step), midi(step < 12 ? 'G1' : 'F1'), 1.6, 0.42); }
    for (const step of [0, 6, 8]) stamp(T(6, step), 0.7);
    for (const step of [4, 12]) { claps(T(6, step), 0.75); hey(T(6, step), 0.5); }
    for (let step = 0; step < 16; step += 2) hat(T(6, step), step % 4 ? 0.1 : 0.17);
    engine(0, [[T(6, 8), 0.1], [T(6, 10), 0.5], [T(6, 11), 0.2], [T(6, 13), 0.7], [T(6, 14), 0.3], [T(7), 0.3]], 0.4, -0.4);
    engine(3, [[T(6, 9), 0.1], [T(6, 12), 0.6], [T(6, 13), 0.25], [T(6, 15), 0.75], [T(7), 0.4]], 0.36, 0.4);

    // 7: the last red; everyone on the pedal; green, and away.
    beep(T(7), 'G4', 0.2, 0.6);
    kick(T(7), 0.9);
    for (let step = 0; step < 8; step += 1) power(T(7, step), 'D2', 1, 0.3 + step * 0.03, true, [0, 7]);
    for (let step = 0; step < 8; step += 1) bass(T(7, step), midi('D1') + (step % 4 === 3 ? 12 : 0), 0.9, 0.34 + step * 0.025);
    [0, 1, 2, 3].forEach((n) => engine(n, [[T(7), 0.25], [T(7, 3), 0.7 + n * 0.04], [T(7, 5), 0.5], [T(7, 8), 0.9], [T(7, 9), 0.7], [T(8), 1], [T(8, 6), 0.55]], 0.34, [-0.6, 0.6, -0.2, 0.25][n]));
    beep(T(7, 8), 'G5', 0.5, 0.75);
    crash(T(7, 8), 0.45); boom(T(7, 8), 0.6);
    power(T(7, 8), 'D3', 4, 0.6); bass(T(7, 8), midi('D2'), 4, 0.6);
    roar(T(7, 8), 2.2, 0.42, 0.12, 9);
    for (const [step, vel] of [[8, 0.7], [10, 0.7], [11, 0.6]]) snare(T(7, step), vel);
    roll(7, [[12, 196, 0.8], [13, 165, 0.8], [14, 123, 0.9], [15, 92, 1]]);

    // 8: the riff. Down on the old cars on 14.06 s: the band stops for it, and goes on.
    crash(T(8), 0.5); boom(T(8), 0.5);
    riff(8, RIFF, { to: 8 });
    drums(8, { to: 8 });
    crunch(T(8, 8), 1); boom(T(8, 8), 0.85); kick(T(8, 8), 1); crash(T(8, 8), 0.4, 0.3);
    power(T(8, 8), 'G2', 2, 0.66); bass(T(8, 8), midi('G1'), 2, 0.66);
    crunch(T(8, 10), 0.4);
    riff(8, RIFF, { from: 10 });
    drums(8, { from: 10 });
    hey(T(8, 12), 0.5);

    // 9: two hits, up the ramp, and nothing but air; the wheels up on 15.94 s; down on 16.41 s.
    for (const step of [0, 2]) { power(T(9, step), step ? 'F2' : 'G2', step ? 1 : 2, 0.62); bass(T(9, step), midi(step ? 'F1' : 'G1'), 1, 0.62); kick(T(9, step), 0.95); }
    snare(T(9, 2), 0.6);
    engine(0, [[T(9), 0.5], [T(9, 3), 0.8], [T(9, 5), 1], [T(9, 11), 0.96], [T(9, 12), 0.4], [T(9, 14), 0.75], [T(10), 0.4]], 0.42, 0);
    sweep(T(9, 2), T(9, 12), 500, 3200, 0.5, 1, 'pass');
    solo(T(9, 3), 'G5', 8, -12, 0.3);
    roar(T(9, 4), 1.0, 0.34, 0.7, 3);
    crash(T(9, 8), 0.16);
    boom(T(9, 12), 1); kick(T(9, 12), 1); crash(T(9, 12), 0.55); snare(T(9, 12), 0.9); claps(T(9, 12), 0.6);
    power(T(9, 12), 'G2', 3, 0.66); bass(T(9, 12), midi('G1'), 3, 0.66);
    roar(T(9, 12), 1.5, 0.5, 0.08, 9);

    // 10: a switch thrown (17.34 s), and the floodlights: half as fast, an octave down, a hum of them over it.
    power(T(10), 'G2', 3, 0.5); bass(T(10), midi('G1'), 3, 0.55); kick(T(10), 0.9);
    latch(T(10, 4), 0.9, 0); boom(T(10, 4), 0.7);
    {
      const g = gain(0);
      g.gain.setValueAtTime(0, T(10, 4)); g.gain.linearRampToValueAtTime(0.14, T(10, 5)); g.gain.setValueAtTime(0.14, T(10, 14)); g.gain.linearRampToValueAtTime(0, T(11));
      for (const [f, level] of [[98, 1], [196, 0.6], [392.5, 0.4], [787, 0.2]]) chain(osc('sawtooth', f, T(10, 4), T(11)), gain(level), g);
      chain(g, biquad('lowpass', 2400, 0.7), FX);
    }
    [[4, 'G1', 3], [7, 'Bb1', 1], [8, 'C2', 2], [10, 'G1', 2, true], [12, 'F1', 3], [15, 'D2', 1]].forEach(([step, note, len, held]) => { power(T(10, step), raise(note, 12), len, 0.56, Boolean(held)); bass(T(10, step), midi(note), len, 0.62); });
    for (const step of [4, 7, 8]) kick(T(10, step), step === 4 ? 1 : 0.7);
    snare(T(10, 12), 1); claps(T(10, 12), 0.6); hey(T(10, 12), 0.5);
    for (let step = 4; step < 16; step += 2) hat(T(10, step), 0.15, step % 4 === 2);
    roar(T(10, 4), 1.6, 0.3, 0.2, 5);

    // 11: the riff up a fourth, the third guitar over it.
    crash(T(11), 0.5); boom(T(11), 0.4);
    riff(11, RIFF_UP);
    drums(11);
    sing(11, SOLO, 0.46);
    engine(0, [[T(11), 0.4], [T(11, 6), 0.95], [T(11, 7), 0.55], [T(11, 14), 1], [T(12), 0.6]], 0.3, -0.2);

    // 12-13: at its real size. Wide chords, half as fast; a latch for each thing opened; and the build.
    crash(T(12), 0.55); boom(T(12), 0.75); kick(T(12), 1);
    power(T(12), 'Eb3', 15, 0.6); bass(T(12), midi('Eb2'), 15, 0.6);
    engine(0, [[T(12), 0.3], [T(12, 6), 0.12], [T(13), 0.1], [T(13, 8), 0.12]], 0.4, 0);
    [[4, -0.5], [7, 0.5], [10, 0], [13, 0.15]].forEach(([step, pan]) => { latch(T(12, step), 0.95, pan); stamp(T(12, step), 0.4); });
    snare(T(12, 8), 0.85); claps(T(12, 8), 0.5); kick(T(12, 11), 0.7);
    sing(12, WIDE[12], 0.42);
    power(T(13), 'D3', 8, 0.6); bass(T(13), midi('D2'), 8, 0.6); kick(T(13), 1); crash(T(13), 0.35);
    sing(13, WIDE[13], 0.44);
    snare(T(13, 4), 0.8); kick(T(13, 6), 0.7);
    for (let step = 8; step < 16; step += 1) { snare(T(13, step), 0.3 + 0.07 * (step - 8), (rand() - 0.5) * 0.4); power(T(13, step), 'D3', 1, 0.34 + 0.03 * (step - 8), true); bass(T(13, step), midi('D2'), 0.9, 0.4 + 0.025 * (step - 8)); }
    for (const step of [8, 12]) { kick(T(13, step), 0.9); hey(T(13, step), 0.5); }
    hey(T(13, 14), 0.55);
    sweep(T(13, 4), T(14), 400, 8000, 0.45);

    // 14-16: home, in G major: the people, all four engines, the lorry's horn, and a last chord.
    crash(T(14), 0.7, -0.3); crash(T(14), 0.5, 0.3); boom(T(14), 0.9); kick(T(14), 1); snare(T(14), 0.7);
    power(T(14), 'G2', 12, 0.66); bass(T(14), midi('G1'), 12, 0.68);
    sing(14, WIDE[14], 0.46);
    roar(T(14), 4.4, 0.5, 0.1, 22);
    for (const step of [4, 12]) { snare(T(14, step), 0.8); claps(T(14, step), 0.65); }
    for (const step of [3, 6, 8, 11]) kick(T(14, step), 0.8);
    power(T(14, 12), 'C3', 2, 0.6); bass(T(14, 12), midi('C2'), 2, 0.6);
    power(T(14, 14), 'D3', 2, 0.6); bass(T(14, 14), midi('D2'), 2, 0.6);
    horn(T(14, 13), 0.12, 0.26, ['B3', 'D4'], 0.3); horn(T(14, 15), 0.5, 0.28, ['B3', 'D4'], 0.3);
    roll(15, [[4, 196, 0.6], [5, 165, 0.65], [6, 123, 0.75], [7, 92, 0.85]]);
    power(T(15), 'G2', 6, 0.6); bass(T(15), midi('G1'), 6, 0.6); kick(T(15), 1); crash(T(15), 0.3);
    [0, 1, 2, 3].forEach((n) => engine(n, [[T(14, 8), 0.2], [T(15), 0.55 + n * 0.1], [T(15, 4), 0.35], [T(15, 7), 1], [T(15, 9), 0.4], [T(16, 6), 0.05]], 0.24, [-0.6, 0.6, -0.2, 0.25][n]));
    crash(T(15, 8), 0.7); boom(T(15, 8), 0.95); kick(T(15, 8), 1); snare(T(15, 8), 0.9); claps(T(15, 8), 0.7); hey(T(15, 8), 0.6, 0.3);
    power(T(15, 8), 'G2', 18, 0.66, false, [0, 7, 12, 16]); bass(T(15, 8), midi('G1'), 12, 0.7, 0.35);
    roar(T(15, 8), 2.0, 0.32, 0.1, 8);
    whistle(T(15, 10), T(16, 2), 0.12, 0.35);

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
      version, seconds: p.seconds, bars: p.bars, bpm: BPM, barSeconds: 16 * STEP, arrival: T(14),
      sections: p.sections.map(({ name, from, to, start, end }) => ({ name, bars: [from, to], start, end })),
      chords: PROGRESSION.map((chord, i) => ({ bar: i + 1, time: T(i + 1), chord })),
      hits: HITS,
    };
  }

  window.QUAR = { render, readChunk, meta, SR, STEP };
})();
