/* Bangerdome's theme: the composition and its synthesis, for the arena game's 30 s video.
 *
 * Runs in a page, as synth.js and testorace.js do, and answers to the same
 * calls: window.QUAR.render(30) renders it in an OfflineAudioContext (48 kHz,
 * stereo) and keeps the result for window.QUAR.readChunk(); window.QUAR.meta(30)
 * says where its bars, sections and hits fall. Everything is made here from
 * oscillators and noise computed in code; all randomness comes from seeded
 * generators.
 *
 * A wrecking circus: ska and punk, 160 beats a minute in 4/4 (a sixteenth is
 * 0.09375 s; a bar 1.5 s), in E, so that the lights are the game's own (they
 * beep E4, the green E5: quar-bangerdome-sounds.js). Two guitars through
 * driven amplifiers and one that chops between the beats, a bass, a kit, three
 * horns, a fairground organ, an arena full of people, four engines, and what
 * the cars do to each other. Twenty bars:
 *
 *   1-2   two cars meet head-on (0.375 s); one goes up (1.875 s)
 *   3-4   the organ; the dome is put down (3.75 s)
 *   5     the last red light (6.5 s)
 *   6     green (7.5 s): everyone, and the horns' tune; into each other (8.25 s)
 *   7-9   a rocket (9.75 s), the glove (11.25 s), pickles (12.75 s)
 *   10-13 the band stops for each: the crane takes one up (13.875 s), one goes
 *         over the edge (15.375 s) and lands (15.75 s), the clock tower falls
 *         (17.63 s), the lava is up
 *   14-15 the tune in G, over the two sticks
 *   16-17 half as fast: the last knock-out again, slowly (the hit at 24 s)
 *   18-20 the arrival on the downbeat (25.5 s, the end card), in E major, and
 *         a knock on the door to end with: its last two are the cars' horns
 */
(function () {
  'use strict';

  const SR = 48000;
  const BPM = 160;
  const STEP = 60 / BPM / 4;            // a sixteenth note: 0.09375 s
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
  const PROGRESSION = ['E5', 'G5', 'Em', 'B7', 'B7', 'Em', 'Em', 'C', 'B7', 'Am', 'Em', 'C', 'B7', 'G', 'D', 'Em', 'C', 'E', 'A', 'E'];
  const TONES = { Em: ['E', 'G', 'B'], E: ['E', 'G#', 'B'], C: ['C', 'E', 'G'], B7: ['B', 'D#', 'F#', 'A'], Am: ['A', 'C', 'E'], G: ['G', 'B', 'D'], D: ['D', 'F#', 'A'], A: ['A', 'C#', 'E'], B: ['B', 'D#', 'F#'] };
  // The low guitars: [step, note, sixteenths, held down by the hand's edge].
  const RIFF = [
    [0, 'E2', 2], [2, 'E2', 1, true], [3, 'E2', 1, true], [4, 'G2', 2], [6, 'E2', 1, true], [7, 'E2', 1, true],
    [8, 'A2', 2], [10, 'E2', 1, true], [11, 'E2', 1, true], [12, 'Bb2', 2], [14, 'A2', 1], [15, 'G2', 1],
  ];
  // The horns: [step, note, sixteenths]; the other two find their own places under it.
  const TUNE = {
    Em: [[0, 'E5', 2], [2, 'F#5', 1], [3, 'G5', 3], [6, 'F#5', 1], [7, 'G5', 1], [8, 'A5', 2], [10, 'G5', 1], [11, 'F#5', 1], [12, 'E5', 2], [14, 'B4', 2]],
    C: [[0, 'C5', 2], [2, 'D5', 1], [3, 'E5', 3], [6, 'D5', 1], [7, 'E5', 1], [8, 'G5', 2], [10, 'F#5', 1], [11, 'E5', 1], [12, 'C5', 2], [14, 'E5', 2]],
    B7: [[0, 'D#5', 2], [2, 'E5', 1], [3, 'F#5', 3], [6, 'A5', 2], [8, 'B5', 3], [11, 'A5', 1], [12, 'F#5', 1], [13, 'D#5', 1], [14, 'B4', 2]],
    G: [[0, 'D5', 1], [1, 'D5', 1], [2, 'G5', 3], [5, 'A5', 1], [6, 'B5', 4], [10, 'A5', 2], [12, 'G5', 2], [14, 'E5', 2]],
    D: [[0, 'F#5', 3], [3, 'A5', 3], [6, 'D6', 2], [8, 'B5', 3], [11, 'A5', 1], [12, 'F#5', 2], [14, 'D#5', 2]],
    E: [[0, 'E5', 2], [2, 'G#5', 2], [4, 'B5', 3], [7, 'C#6', 1], [8, 'B5', 2], [10, 'G#5', 2], [12, 'F#5', 1], [13, 'G#5', 1], [14, 'A5', 2]],
  };
  // The organ, while nothing has happened yet.
  const FAIR = [
    [[0, 'E5', 1], [1, 'D#5', 1], [2, 'E5', 2], [4, 'G5', 1], [5, 'F#5', 1], [6, 'G5', 1]],
    [[0, 'B5', 1], [1, 'A5', 1], [2, 'F#5', 2], [4, 'D#5', 1], [5, 'E5', 1], [6, 'F#5', 2], [8, 'A5', 1], [9, 'G5', 1], [10, 'F#5', 1], [11, 'E5', 1], [12, 'D#5', 2], [14, 'B4', 2]],
  ];
  // The engines, as the game has them: how high each runs, how rough, how bright.
  const ENGINES = [
    { pitch: 1, rough: 0.5, bright: 1 },
    { pitch: 0.82, rough: 0.75, bright: 0.75 },
    { pitch: 1.14, rough: 0.35, bright: 1.1 },
    { pitch: 0.92, rough: 0.65, bright: 1.2 },
  ];
  const CYLINDERS = [0, 0.34, 0.5, 0.22, 0.85, 0.2, 0.34, 0.16, 1, 0.1, 0.16, 0.08, 0.36, 0.05, 0.08, 0.04, 0.26];

  const SECTIONS = [
    { name: 'bang', from: 1, to: 2 },
    { name: 'put down', from: 3, to: 4 },
    { name: 'lights', from: 5, to: 5 },
    { name: 'derby', from: 6, to: 6 },
    { name: 'battle', from: 7, to: 9 },
    { name: 'mind the', from: 10, to: 13 },
    { name: 'sticks', from: 14, to: 15 },
    { name: 'slowly', from: 16, to: 17 },
    { name: 'arrival', from: 18, to: 20 },
  ];
  const HITS = [
    { time: T(1, 4), what: 'head-on: the band' },
    { time: T(2, 4), what: 'one goes up' },
    { time: T(3, 8), what: 'the dome is put down' },
    { time: 6.5, what: 'the last red light (E4)' },
    { time: T(6), what: 'green (E5): the horns' },
    { time: T(6, 8), what: 'everyone into everyone' },
    { time: T(7, 8), what: 'a rocket hits' },
    { time: T(8, 8), what: 'the glove' },
    { time: T(9, 8), what: 'the first pickle; two more, two sixteenths apart' },
    { time: T(10, 4), what: 'the magnet takes one up' },
    { time: T(11, 4), what: 'over the edge' },
    { time: T(11, 8), what: 'down' },
    { time: T(12, 12), what: 'the clock tower is down' },
    { time: T(13), what: 'the lava is up' },
    { time: T(14), what: 'the tune in G' },
    { time: T(14, 7), what: 'a rocket, by the button' },
    { time: T(15, 3.5), what: 'the bounce; down again at 22.125 s' },
    { time: T(16), what: 'half as fast' },
    { time: T(17), what: 'the hit, slowly' },
    { time: T(18), what: 'the arrival on the downbeat (the end card)' },
    { time: T(20, 4), what: 'two horns, the second at 29.25 s' },
    { time: 29.92, what: 'silence' },
  ];

  function plan(version) {
    if (version !== 30) throw new Error('Bangerdome\'s theme has one length: 30 s');
    const bars = 20;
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
    const GUITAR = out(-10, 0.08);
    const CHOP = out(-10, 0.16);
    const HORNS = out(-5.5, 0.24);
    const ORGAN = out(-10.5, 0.3);
    const BASS = out(-8.5);
    const KIT = out(-5.5, 0.09);
    const SNARE = out(-6, 0.24);
    const BRIGHT = out(-12, 0.26);
    const PEOPLE = out(-13, 0.4);
    const CLAPS = out(-11, 0.35);
    const MOTOR = out(-14, 0.1);
    const FX = out(-9, 0.26);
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

    // ---- the people: they clap, shout and roar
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
    function beep(t, note, seconds, vel) { for (const [ratio, level, type] of [[1, 0.7, 'sine'], [1, 0.28, 'square']]) chain(osc(type, hz(note) * ratio, t, t + seconds + 0.3), swell(t, vel * level, 0.004, 0.05, seconds * 0.8), BEEP); }

    /** Three horns: a trumpet, and under it two more on the chord's nearest notes. */
    function blow(t, note, sixteenths, vel, { pan = 0, dark = 1, late = 0, falls = 0 } = {}) {
      const f = hz(note), len = sixteenths * STEP, at = t + late, end = at + Math.max(0.07, len * 0.88);
      const g = gain(0);
      g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(vel, at + 0.018); g.gain.setTargetAtTime(vel * 0.72, at + 0.018, 0.07); g.gain.setTargetAtTime(0, end, 0.022);
      const lp = biquad('lowpass', 700, 0.9);
      lp.frequency.setValueAtTime(700 * dark, at); lp.frequency.linearRampToValueAtTime(5200 * dark, at + 0.03); lp.frequency.setTargetAtTime(2700 * dark, at + 0.03, 0.09);
      for (const [cents, level] of [[-5, 0.4], [4, 0.4]]) {
        const o = osc('sawtooth', f, at, end + 0.2, cents);
        o.frequency.setValueAtTime(f * 0.965, at); o.frequency.exponentialRampToValueAtTime(f, at + 0.035);
        if (falls) { o.frequency.setValueAtTime(f, end - falls); o.frequency.exponentialRampToValueAtTime(f * 0.62, end + 0.06); }
        if (len > 0.25) { const shake = osc('sine', 5.6, at, end + 0.2), deep = gain(0); deep.gain.setValueAtTime(0, at + 0.12); deep.gain.linearRampToValueAtTime(f * 0.009, at + 0.3); chain(shake, deep, o.frequency); }
        chain(o, gain(level), lp);
      }
      chain(lp, biquad('peaking', 1250, 1, 5), biquad('highpass', 180, 0.7), g, panner(pan), HORNS);
    }
    /** The chord's own note next under one, three semitones off at least. */
    const under = (note, chord) => { const low = midi(note); for (let m = low - 3; m > low - 14; m -= 1) if (TONES[chord].some((name) => midi(`${name}4`) % 12 === m % 12)) return noteName(m); return raise(note, -12); };
    function horns(t, note, sixteenths, chord, vel = 0.4, more = {}) {
      const second = under(note, chord);
      blow(t, note, sixteenths, vel, { pan: -0.2, ...more });
      blow(t, second, sixteenths, vel * 0.72, { pan: 0.34, dark: 0.8, late: 0.004 + rand() * 0.006, ...more });
      blow(t, raise(under(second, chord), -12), sixteenths, vel * 0.85, { pan: 0.08, dark: 0.55, late: 0.006 + rand() * 0.006, ...more });
    }
    const tune = (bar, chord, { vel = 0.4, from = 0, to = 16, over = chord } = {}) => TUNE[chord].forEach(([step, note, len]) => { if (step >= from && step < to) horns(T(bar, step), note, len, over, vel); });

    /** A chord chopped off between the beats. */
    function chop(t, chord, vel = 0.3) {
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.002); g.gain.setTargetAtTime(0, t + 0.045, 0.014);
      const bp = biquad('bandpass', 1900, 0.55);
      TONES[chord].slice(0, 3).forEach((name, k) => { const m = midi(`${name}4`), f = 440 * 2 ** ((m + (m < 64 ? 12 : 0) - 69) / 12); chain(osc('sawtooth', f, t + k * 0.003, t + 0.2, k * 3 - 3), gain(0.3), bp); chain(osc('square', f * 2, t + k * 0.003, t + 0.2, 4), gain(0.08), bp); });
      chain(bp, biquad('highpass', 420, 0.7), g, panner(-0.42), CHOP);
      noiseAt(t, 0.02, biquad('bandpass', 3200, 1), gain(vel * 0.25), g);
    }
    /** The organ of the fair: pipes that do not agree, all shaking together. */
    function pipe(t, note, sixteenths, vel, pan = 0) {
      const f = hz(note), len = sixteenths * STEP * 0.9;
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.012); g.gain.setValueAtTime(vel, t + len); g.gain.linearRampToValueAtTime(0, t + len + 0.03);
      const shake = gain(1);
      chain(osc('sine', 6.4, t, t + len + 0.05), gain(0.18), shake.gain);
      for (const [type, ratio, level, cents] of [['square', 1, 0.16, -6], ['triangle', 1, 0.5, 5], ['sine', 2, 0.3, 7], ['sine', 4, 0.12, -8]]) chain(osc(type, f * ratio, t, t + len + 0.05, cents), gain(level), shake);
      chain(shake, g, panner(pan), ORGAN);
      noiseAt(t, 0.03, biquad('bandpass', f * 3, 2), swell(t, vel * 0.5, 0.002, 0.008), panner(pan), ORGAN);
    }
    const fair = (t, chord, vel = 0.12, pan = 0.3) => TONES[chord].forEach((name) => pipe(t, `${name}4`, 1, vel, pan));

    // ---- what the cars do to each other
    function blast(t, vel) {
      const lp = biquad('lowpass', 2600, 0.8);
      lp.frequency.setValueAtTime(4200, t); lp.frequency.exponentialRampToValueAtTime(240, t + 0.5);
      noiseAt(t, 1.1, lp, swell(t, vel, 0.002, 0.16, 0.03), FX);
      boom(t, vel * 0.7);
    }
    function rocket(t0, t1, vel, pan = 0) {
      const bp = biquad('bandpass', 700, 1.1);
      bp.frequency.setValueAtTime(700, t0); bp.frequency.exponentialRampToValueAtTime(3000, t1);
      const g = gain(0);
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vel, t0 + 0.02); g.gain.linearRampToValueAtTime(vel * 0.7, t1); g.gain.linearRampToValueAtTime(0, t1 + 0.02);
      noiseAt(t0, t1 - t0 + 0.05, bp, g, panner(pan), FX);
      const o = osc('sawtooth', 500, t0, t1 + 0.02);
      o.frequency.setValueAtTime(420, t0); o.frequency.exponentialRampToValueAtTime(1500, t1);
      chain(o, biquad('lowpass', 2200, 1), gain(0.12), g);
    }
    /** A spring let go. */
    function boing(t, f, seconds, vel, pan = 0) {
      const o = osc('triangle', f, t, t + seconds + 0.1);
      o.frequency.setValueAtTime(f * 0.6, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.05); o.frequency.exponentialRampToValueAtTime(f * 1.25, t + seconds);
      const shake = osc('sine', 17, t, t + seconds + 0.1), deep = gain(f * 0.32);
      deep.gain.setValueAtTime(f * 0.32, t + 0.03); deep.gain.exponentialRampToValueAtTime(f * 0.04, t + seconds);
      chain(shake, deep, o.frequency);
      chain(o, swell(t, vel, 0.004, seconds * 0.35, 0.05), panner(pan), FX);
    }
    function thump(t, vel) { for (const [f, level] of [[120, 1], [210, 0.4]]) { const o = osc('sine', f, t, t + 0.4); o.frequency.setValueAtTime(f * 2, t); o.frequency.exponentialRampToValueAtTime(f * 0.6, t + 0.1); chain(o, swell(t, vel * level, 0.001, 0.07), FX); } noiseAt(t, 0.06, biquad('bandpass', 1400, 0.8), swell(t, vel * 0.7, 0.001, 0.016), FX); }
    function splat(t, vel, pan = 0) {
      const bp = biquad('bandpass', 1500, 1.6);
      bp.frequency.setValueAtTime(1900, t); bp.frequency.exponentialRampToValueAtTime(260, t + 0.16);
      noiseAt(t, 0.3, bp, swell(t, vel * 1.6, 0.002, 0.05), panner(pan), FX);
      const o = osc('sine', 700, t, t + 0.3);
      o.frequency.setValueAtTime(760, t); o.frequency.exponentialRampToValueAtTime(130, t + 0.13);
      chain(o, swell(t, vel * 0.7, 0.002, 0.04), panner(pan), FX);
    }
    /** A slide whistle, up or down. */
    function slide(t0, t1, from, to, vel, pan = 0) {
      const g = gain(0);
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vel, t0 + 0.03); g.gain.setValueAtTime(vel, t1 - 0.04); g.gain.linearRampToValueAtTime(0, t1);
      for (const [ratio, level] of [[1, 0.8], [3, 0.08]]) {
        const o = osc('sine', from * ratio, t0, t1 + 0.02);
        o.frequency.setValueAtTime(from * ratio, t0); o.frequency.exponentialRampToValueAtTime(to * ratio, t1);
        chain(osc('sine', 7, t0, t1 + 0.02), gain(from * ratio * 0.012), o.frequency);
        chain(o, gain(level), g);
      }
      noiseAt(t0, t1 - t0, biquad('bandpass', 2600, 0.8), gain(0.08), g);
      chain(g, panner(pan), FX);
    }
    function clang(t, f, vel, rings = 0.3, pan = 0) { for (const [ratio, level] of [[1, 0.8], [2.76, 0.6], [5.4, 0.35], [8.93, 0.18]]) chain(osc('sine', f * ratio, t, t + rings * 6), swell(t, vel * level, 0.001, rings / Math.sqrt(ratio)), panner(pan), FX); noiseAt(t, 0.03, biquad('highpass', 3000, 0.7), swell(t, vel * 0.5, 0.001, 0.008), panner(pan), FX); }
    function clock(t, vel) { for (const [ratio, level] of [[0.5, 0.5], [1, 1], [1.2, 0.5], [1.5, 0.35], [2, 0.5], [2.67, 0.2], [3, 0.2]]) chain(osc('sine', 329.6 * ratio, t, t + 3), swell(t, vel * level, 0.002, 0.5 / Math.sqrt(ratio)), FX); clang(t, 990, vel * 0.16, 0.05); }
    /** The crane's motor, winding. */
    function winch(t0, t1, vel) {
      const g = gain(0);
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vel, t0 + 0.05); g.gain.setValueAtTime(vel, t1 - 0.06); g.gain.linearRampToValueAtTime(0, t1);
      const o = osc('sawtooth', 70, t0, t1); o.frequency.setValueAtTime(70, t0); o.frequency.linearRampToValueAtTime(118, t0 + 0.3); o.frequency.linearRampToValueAtTime(126, t1);
      chain(o, biquad('bandpass', 620, 0.8), g); chain(osc('square', 24, t0, t1), biquad('highpass', 900, 0.7), gain(0.3), g);
      chain(g, panner(-0.3), FX);
    }
    function bubbles(t0, t1, much, vel) {
      for (let i = 0; i < much; i += 1) { const at = t0 + rand() * (t1 - t0 - 0.1), f = 130 + rand() * 420; const o = osc('sine', f, at, at + 0.2); o.frequency.setValueAtTime(f, at); o.frequency.exponentialRampToValueAtTime(f * (1.8 + rand()), at + 0.05 + rand() * 0.06); chain(o, swell(at, vel * (0.4 + rand() * 0.6), 0.004, 0.025), panner(rand() * 1.4 - 0.7), FX); }
      const lp = biquad('lowpass', 260, 1);
      noiseAt(t0, t1 - t0 + 0.05, lp, swell(t0, vel * 1.4, 0.2, 0.1, t1 - t0 - 0.25), FX);
    }
    /** Voices held: "ah", as if time stood still. */
    function choir(t0, t1, notes, vel) {
      for (const [f, q, level] of [[720, 5, 1], [1150, 7, 0.6], [2700, 8, 0.2]]) {
        const bp = biquad('bandpass', f, q), g = gain(0);
        g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vel * level * 2, t0 + (t1 - t0) * 0.5); g.gain.linearRampToValueAtTime(vel * level * 2.4, t1 - 0.05); g.gain.linearRampToValueAtTime(0, t1);
        for (const note of notes) for (const cents of [-9, 0, 8]) chain(osc('sawtooth', hz(note), t0, t1 + 0.02, cents), gain(0.12), bp);
        chain(bp, g, PEOPLE);
      }
    }

    // ------------------------------------------------------------------ the arrangement
    const riff = (bar, line, { from = 0, to = 16, vel = 0.56, up = 0 } = {}) => line.forEach(([step, note, len, held]) => {
      if (step < from || step >= to) return;
      power(T(bar, step), up ? raise(note, up) : note, len, held ? vel * 0.85 : vel, held);
      bass(T(bar, step), midi(note) + up - 12 + (midi(note) + up < 40 ? 12 : 0), len, (held ? 0.44 : 0.58) * (vel / 0.56));
    });
    /** Everyone at once, short. */
    const stab = (t, chord, root, vel = 0.6, sixteenths = 1.6) => { power(t, root, sixteenths, vel); bass(t, midi(root) - 12 + (midi(root) < 40 ? 12 : 0), sixteenths, vel); kick(t, 1); snare(t, 0.6); crash(t, 0.26); horns(t, { Em: 'E5', C: 'G5', B7: 'A5', Am: 'C5', E: 'G#5', G: 'G5', D: 'A5' }[chord] ?? 'E5', sixteenths, chord, 0.36); };
    /** The kit: ska's (the snare on two and four, the hat between the beats) or punk's, twice as busy. */
    function drums(bar, { from = 0, to = 16, vel = 1, fast = false } = {}) {
      const on = (step) => step >= from && step < to;
      for (const step of fast ? [0, 3, 6, 8, 11, 14] : [0, 6, 8]) if (on(step)) kick(T(bar, step), (step % 8 ? 0.7 : 0.95) * vel);
      for (const step of [4, 12]) if (on(step)) { snare(T(bar, step), 0.8 * vel); claps(T(bar, step), 0.3 * vel); }
      for (let step = 0; step < 16; step += 1) if (on(step) && (fast ? step % 2 === 0 : step % 4 === 2 || step % 4 === 3)) hat(T(bar, step), (step % 4 === 2 ? 0.2 : 0.11) * vel, step === 14);
    }
    /** Ska: the bass walks, the guitar and the organ chop. */
    const WALKS = { Em: ['E2', 'E2', 'G2', 'B2', 'E2', 'D2', 'B1', 'D2'], C: ['C2', 'C2', 'E2', 'G2', 'C2', 'E2', 'G2', 'A2'], B7: ['B1', 'B1', 'D#2', 'F#2', 'A2', 'F#2', 'D#2', 'B1'], G: ['G1', 'G2', 'D2', 'G2', 'B1', 'B2', 'D2', 'E2'], D: ['D2', 'D2', 'F#2', 'A2', 'B1', 'B1', 'D#2', 'F#2'], E: ['E2', 'E2', 'G#2', 'B2', 'C#2', 'E2', 'G#2', 'B2'], A: ['A1', 'A1', 'C#2', 'E2', 'B1', 'B1', 'D#2', 'F#2'] };
    const walk = (bar, chord, { from = 0, to = 16, vel = 0.56 } = {}) => WALKS[chord].forEach((note, k) => { if (k * 2 >= from && k * 2 < to) bass(T(bar, k * 2), midi(note), 1.7, vel); });
    const chops = (bar, chord, { from = 0, to = 16, vel = 0.34, later = chord } = {}) => { for (const step of [2, 6, 10, 14]) if (step >= from && step < to) { chop(T(bar, step), step < 8 ? chord : later, vel); fair(T(bar, step), step < 8 ? chord : later, 0.05, 0.45); } };
    const roll = (bar, notes) => notes.forEach(([step, f, vel], i) => tom(T(bar, step), f, vel, 0.5 - i * (1 / notes.length)));

    // 1-2: straight at each other; then one of them is no more.
    engine(0, [[0, 0.5], [T(1, 4), 1], [T(1, 5), 0.3], [T(1, 12), 0.8], [T(2), 0.6]], 0.55, -0.5);
    engine(1, [[0, 0.45], [T(1, 4), 0.95], [T(1, 5), 0.25], [T(2), 0.7]], 0.5, 0.5);
    for (const [step, vel] of [[0, 0.5], [1, 0.4], [2, 0.6], [3, 0.8]]) snare(T(1, step), vel, 0.2);
    power(T(1), 'D3', 4, 0.4, false); sweep(T(1), T(1, 4), 500, 5000, 0.4);
    crunch(T(1, 4), 1.05); blast(T(1, 4), 0.4); crash(T(1, 4), 0.55); boom(T(1, 4), 0.7);
    riff(1, RIFF.map((n) => [n[0] + 4, ...n.slice(1)]), { from: 4 });
    drums(1, { from: 4, fast: true }); kick(T(1, 4), 1);
    hey(T(1, 12), 0.55);
    riff(2, [[0, 'G2', 2], [2, 'G2', 1, true], [3, 'F#2', 1]]);
    drums(2, { to: 4, fast: true });
    rocket(T(2), T(2, 4), 0.4, 0.4);
    blast(T(2, 4), 1.1); crunch(T(2, 4), 0.6); crash(T(2, 4), 0.6, 0.3); kick(T(2, 4), 1); snare(T(2, 4), 0.9);
    power(T(2, 4), 'E2', 6, 0.62); bass(T(2, 4), midi('E1'), 5, 0.66);
    roar(T(2, 4), 1.4, 0.44, 0.1, 9);
    horns(T(2, 10), 'G5', 1, 'Em', 0.34); horns(T(2, 11), 'F#5', 1, 'B7', 0.34); horns(T(2, 12), 'E5', 3, 'Em', 0.38, { falls: 0.12 });
    roll(2, [[12, 196, 0.6], [13, 165, 0.6], [14, 123, 0.7], [15, 92, 0.8]]);

    // 3-4: the fair's organ, and the dome set down in the middle of it (3.75 s).
    FAIR[0].forEach(([step, note, len]) => pipe(T(3, step), note, len, 0.26, -0.15));
    for (const step of [0, 4]) bass(T(3, step), midi(step ? 'B1' : 'E2'), 1.6, 0.5);
    for (const step of [2, 6]) fair(T(3, step), 'Em');
    kick(T(3), 0.6);
    sweep(T(3, 4), T(3, 8), 300, 4200, 0.3);
    boom(T(3, 8), 1); kick(T(3, 8), 1); thump(T(3, 8), 0.8); crash(T(3, 8), 0.4); clang(T(3, 8), 210, 0.4, 0.35);
    roar(T(3, 8), 2.6, 0.4, 0.5, 14);
    for (const [step, note] of [[11, 'B4'], [12, 'D#5'], [13, 'F#5'], [14, 'A5']]) pipe(T(3, step), note, 1, 0.22, -0.15);
    FAIR[1].forEach(([step, note, len]) => pipe(T(4, step), note, len, 0.27, -0.15));
    for (const [step, note] of [[0, 'B1'], [4, 'F#2'], [8, 'B1'], [12, 'F#2']]) { bass(T(4, step), midi(note), 1.6, 0.52); kick(T(4, step), 0.55); }
    for (const step of [2, 6, 10, 14]) { fair(T(4, step), 'B7', 0.13); chop(T(4, step), 'B7', 0.22); hat(T(4, step), 0.16); }
    for (const step of [12, 13, 14, 15]) snare(T(4, step), 0.2 + (step - 12) * 0.1);

    // 5: on the pedal; the last red light, everybody's foot down.
    for (let step = 0; step < 16; step += 1) { power(T(5, step), 'B2', 1, 0.24 + step * 0.018, true, [0, 7]); bass(T(5, step), midi('B1') + (step % 4 === 3 ? 12 : 0), 0.9, 0.3 + step * 0.016); }
    kick(T(5), 0.9); kick(T(5, 4), 0.7); kick(T(5, 8), 0.8); kick(T(5, 12), 0.9);
    beep(6.5, 'E4', 0.24, 0.62);
    [0, 1, 2, 3].forEach((n) => engine(n, [[T(5), 0.15], [T(5, 3), 0.6 + n * 0.05], [T(5, 6), 0.3], [T(5, 9), 0.8], [T(5, 11), 0.45], [T(6), 1], [T(6, 8), 0.7], [T(6, 12), 0.3]], 0.36, [-0.6, 0.6, -0.2, 0.25][n]));
    for (let step = 8; step < 16; step += 1) snare(T(5, step), 0.2 + (step - 8) * 0.07, (rand() - 0.5) * 0.5);
    for (const [step, note] of [[8, 'B4'], [10, 'D#5'], [12, 'F#5'], [14, 'A5']]) horns(T(5, step), note, 1.6, 'B7', 0.24 + (step - 8) * 0.02);

    // 6: green; everyone into everyone on 8.25 s.
    beep(T(6), 'E5', 0.5, 0.7); crash(T(6), 0.55); boom(T(6), 0.6);
    tune(6, 'Em', { to: 8, vel: 0.44 }); walk(6, 'Em', { to: 8 }); chops(6, 'Em', { to: 8 }); drums(6, { to: 8, fast: true });
    power(T(6), 'E2', 6, 0.5);
    roar(T(6), 1.3, 0.36, 0.1, 6);
    crunch(T(6, 8), 1.05); blast(T(6, 8), 0.5); crash(T(6, 8), 0.5, -0.3); kick(T(6, 8), 1); snare(T(6, 8), 0.8);
    power(T(6, 8), 'E2', 2, 0.62); bass(T(6, 8), midi('E1'), 2, 0.64);
    crunch(T(6, 10), 0.55); thump(T(6, 11), 0.5); crunch(T(6, 13), 0.45);
    riff(6, RIFF, { from: 12 }); drums(6, { from: 11, fast: true });
    hey(T(6, 12), 0.5);

    // 7-9: a rocket, the glove, three pickles, each on the bar's middle.
    riff(7, RIFF, { to: 8 }); drums(7, { fast: true });
    horns(T(7), 'E5', 1, 'Em', 0.4); horns(T(7, 2), 'E5', 1, 'Em', 0.36); horns(T(7, 3), 'G5', 2, 'Em', 0.4);
    rocket(T(7, 4), T(7, 8), 0.75, 0.2);
    blast(T(7, 8), 1.05); crash(T(7, 8), 0.4, 0.3); power(T(7, 8), 'A2', 3, 0.6); bass(T(7, 8), midi('A1'), 3, 0.6);
    horns(T(7, 11), 'A5', 1, 'Am', 0.36); horns(T(7, 12), 'G5', 1, 'Em', 0.36); horns(T(7, 13), 'F#5', 1, 'B7', 0.36); horns(T(7, 14), 'E5', 2, 'Em', 0.38);
    riff(7, RIFF, { from: 12 });
    tune(8, 'C', { to: 6, vel: 0.4 }); walk(8, 'C', { to: 6 }); chops(8, 'C', { to: 6 }); drums(8);
    boing(T(8, 5), 170, 0.4, 0.75, -0.2);
    thump(T(8, 8), 1.2); crunch(T(8, 8), 0.4); boom(T(8, 8), 0.6); hey(T(8, 8), 0.45, 0.16);
    slide(T(8, 9), T(8, 15), 1500, 420, 0.24, 0.3);
    walk(8, 'C', { from: 10 }); chops(8, 'C', { from: 10 });
    tune(9, 'B7', { to: 6, vel: 0.4 }); walk(9, 'B7'); chops(9, 'B7'); drums(9);
    for (const step of [2, 4, 6]) { const o = osc('sine', 220, T(9, step), T(9, step) + 0.2); o.frequency.setValueAtTime(190, T(9, step)); o.frequency.exponentialRampToValueAtTime(760, T(9, step) + 0.07); chain(o, swell(T(9, step), 0.6, 0.002, 0.03), panner(-0.4), FX); }
    [[8, -0.4], [10, 0.4], [12, 0]].forEach(([step, pan]) => { splat(T(9, step), 0.8, pan); kick(T(9, step), 0.7); });
    roll(9, [[12, 196, 0.6], [13, 165, 0.65], [14, 123, 0.75], [15, 92, 0.85]]);

    // 10-13: the band stops for each of them.
    stab(T(10), 'Am', 'A2');
    winch(T(10, 1), T(10, 15), 0.34);
    clang(T(10, 4), 300, 0.75, 0.3, 0.1); thump(T(10, 4), 0.5); kick(T(10, 4), 0.8);
    slide(T(10, 5), T(10, 15), 420, 1500, 0.26, 0.1);
    [[6, 'A4'], [8, 'C5'], [10, 'D5'], [12, 'E5'], [13, 'F5'], [14, 'F#5'], [15, 'G5']].forEach(([step, note]) => pipe(T(10, step), note, 1, 0.2, -0.3));
    for (const step of [4, 12]) snare(T(10, step), 0.4);
    for (let step = 2; step < 16; step += 2) hat(T(10, step), 0.13);
    bass(T(10, 8), midi('E2'), 1.5, 0.45); bass(T(10, 12), midi('A1'), 1.5, 0.45);

    stab(T(11), 'Em', 'E2');
    engine(0, [[T(11), 0.6], [T(11, 4), 0.95], [T(11, 7), 1], [T(11, 8), 0.3], [T(11, 14), 0.2]], 0.42, -0.2);
    slide(T(11, 3), T(11, 8), 1900, 300, 0.34, 0.2);
    hat(T(11, 2), 0.16); chop(T(11, 2), 'Em', 0.24);
    crunch(T(11, 8), 1); boom(T(11, 8), 0.8); kick(T(11, 8), 1); crash(T(11, 8), 0.35); hey(T(11, 9), 0.45, 0.3);
    power(T(11, 8), 'E2', 3, 0.6); bass(T(11, 8), midi('E1'), 3, 0.6);
    // (A hubcap rolls to rest.)
    [[11, 0.3], [12, 0.24], [12.8, 0.2], [13.5, 0.16], [14.1, 0.13], [14.6, 0.1], [15, 0.08]].forEach(([step, vel]) => clang(T(11, step), 620, vel, 0.05, 0.4));
    chop(T(11, 14), 'Em', 0.3);

    stab(T(12), 'C', 'C3');
    clock(T(12, 2), 0.42); clock(T(12, 6), 0.46);
    [[3, 'G4'], [4, 'A4'], [5, 'Bb4'], [7, 'B4'], [8, 'C5'], [9, 'C#5'], [10, 'D5'], [11, 'D#5']].forEach(([step, note]) => pipe(T(12, step), note, 1, 0.17, 0.3));
    { const o = osc('sawtooth', 90, T(12, 5), T(12, 12)); o.frequency.setValueAtTime(74, T(12, 5)); o.frequency.exponentialRampToValueAtTime(190, T(12, 12)); chain(o, biquad('bandpass', 900, 3), swell(T(12, 5), 0.5, 0.3, 0.03, 0.33), FX); }
    blast(T(12, 12), 1); crunch(T(12, 12), 0.5); clang(T(12, 12), 247, 0.7, 0.5); kick(T(12, 12), 1); crash(T(12, 12), 0.4);
    power(T(12, 12), 'C3', 3, 0.6); bass(T(12, 12), midi('C2'), 3, 0.6);
    roar(T(12, 12), 1.4, 0.4, 0.1, 6);

    stab(T(13), 'B7', 'B2');
    bubbles(T(13), T(14), 26, 0.4);
    for (let step = 2; step < 16; step += 1) { power(T(13, step), step < 12 ? 'B1' : 'D#2', 1, 0.26 + step * 0.014, true, [0, 6]); if (step % 2 === 0) bass(T(13, step), midi(step < 12 ? 'B1' : 'D#2'), 1.6, 0.4 + step * 0.01); }
    for (const [step, note] of [[4, 'B4'], [6, 'C5'], [8, 'D#5'], [10, 'F#5'], [12, 'A5'], [14, 'B5']]) horns(T(13, step), note, 1.7, 'B7', 0.26 + step * 0.008);
    for (let step = 8; step < 16; step += 1) snare(T(13, step), 0.24 + (step - 8) * 0.07, (rand() - 0.5) * 0.4);
    for (const step of [2, 4, 6]) tom(T(13, step), 110, 0.5, 0);
    sweep(T(13, 6), T(14), 400, 7000, 0.4);

    // 14-15: the tune in G, everybody playing.
    crash(T(14), 0.6); boom(T(14), 0.6);
    tune(14, 'G', { vel: 0.46 }); walk(14, 'G', { vel: 0.62 }); chops(14, 'G', { vel: 0.4 }); drums(14, { fast: true });
    power(T(14), 'G2', 7, 0.44); power(T(14, 8), 'E2', 7, 0.44);
    engine(0, [[T(14), 0.4], [T(14, 6), 0.95], [T(14, 7), 0.5], [T(14, 14), 1], [T(15, 2), 0.6], [T(15, 10), 0.95], [T(16), 0.4]], 0.3, -0.2);
    rocket(T(14, 6), T(14, 7), 0.4, 0); blast(T(14, 7), 0.6);
    hey(T(14, 4), 0.4); hey(T(14, 12), 0.4);
    tune(15, 'D', { to: 8, vel: 0.46 }); tune(15, 'D', { from: 8, over: 'B7', vel: 0.46 }); walk(15, 'D', { vel: 0.62 }); chops(15, 'D', { later: 'B7', vel: 0.4 }); drums(15, { fast: true });
    power(T(15), 'D3', 7, 0.44); power(T(15, 8), 'B2', 7, 0.44);
    boing(T(15, 3.5), 130, 0.5, 0.6); thump(T(15, 12), 1); blast(T(15, 12), 0.5);
    hey(T(15, 4), 0.4); hey(T(15, 12), 0.4);
    roll(15, [[12, 196, 0.6], [13, 165, 0.65], [14, 123, 0.75], [15, 92, 0.85]]);

    // 16-17: time slows; the hit, once more, on 24 s.
    for (const [note, level] of [['E3', 0.4], ['B3', 0.3], ['E4', 0.25]]) for (const cents of [-7, 6]) {
      const o = osc('sawtooth', hz(note), T(16), T(16, 9), cents);
      o.frequency.setValueAtTime(hz(note), T(16)); o.frequency.exponentialRampToValueAtTime(hz(note) * 0.28, T(16, 8));
      chain(o, biquad('lowpass', 1500, 0.8), swell(T(16), level * 0.7, 0.004, 0.16, 0.24), FX);
    }
    kick(T(16), 0.9); boom(T(16), 0.7); crash(T(16), 0.25);
    for (const [step, vel] of [[4, 0.6], [5.5, 0.4], [10, 0.7], [11.5, 0.46]]) { const o = osc('sine', 62, T(16, step), T(16, step) + 0.4); o.frequency.setValueAtTime(82, T(16, step)); o.frequency.exponentialRampToValueAtTime(44, T(16, step) + 0.12); chain(o, swell(T(16, step), vel, 0.004, 0.09), KIT); }
    choir(T(16, 2), T(17), ['E3', 'B3', 'E4', 'G4'], 0.2);
    bass(T(16, 8), midi('C2'), 7, 0.4);
    engine(1, [[T(16, 4), 0.02], [T(17), 0.22]], 0.4, 0.3);
    sweep(T(16, 6), T(17), 200, 2600, 0.4, 1);
    boom(T(17), 1.1); blast(T(17), 0.8); kick(T(17), 1);
    { const low = (f, late, level) => { const o = osc('sawtooth', f, T(17) + late, T(17) + late + 1); o.frequency.setValueAtTime(f * 1.2, T(17) + late); o.frequency.exponentialRampToValueAtTime(f * 0.4, T(17) + late + 0.7); chain(o, biquad('bandpass', f * 3, 2), swell(T(17) + late, level, 0.004, 0.2), panner(rand() - 0.5), FX); }; low(74, 0, 0.6); low(104, 0.06, 0.45); low(166, 0.14, 0.35); low(233, 0.26, 0.28); }
    for (let i = 0; i < 18; i += 1) { const at = T(17) + 0.05 + rand() * 1.0; chain(osc('sine', 900 + rand() * 1900, at, at + 0.5), swell(at, 0.07, 0.002, 0.05 + rand() * 0.09), panner(rand() * 1.6 - 0.8), FX); }
    choir(T(17), T(18), ['C3', 'G3', 'E4', 'B4'], 0.17);
    bass(T(17), midi('C2'), 8, 0.5); bass(T(17, 8), midi('B1'), 8, 0.5);
    snare(T(17, 8), 0.8);
    for (let step = 10; step < 16; step += 1) snare(T(17, step), 0.2 + (step - 10) * 0.1, (rand() - 0.5) * 0.4);
    sweep(T(17, 4), T(18), 300, 9000, 0.5);
    roar(T(17, 6), 2.4, 0.34, 0.8, 5);

    // 18-20: home, in E major; and a knock on the door.
    crash(T(18), 0.7, -0.3); crash(T(18), 0.5, 0.3); boom(T(18), 0.9);
    tune(18, 'E', { vel: 0.5 }); walk(18, 'E', { vel: 0.64 }); chops(18, 'E', { vel: 0.42 }); drums(18, { fast: true });
    power(T(18), 'E2', 8, 0.52); power(T(18, 8), 'C#3', 4, 0.48); power(T(18, 12), 'B2', 4, 0.5);
    roar(T(18), 3.4, 0.46, 0.1, 18);
    [0, 1, 2, 3].forEach((n) => engine(n, [[T(18), 0.6], [T(18, 6), 0.3 + n * 0.1], [T(18, 12), 0.9], [T(19), 0.3]], 0.22, [-0.6, 0.6, -0.2, 0.25][n]));
    // (Four beats and two: one everybody knows, played by a wrecked band.)
    for (const [step, note, chord, root] of [[0, 'E5', 'E', 'E2'], [4, 'B4', 'E', 'E2'], [6, 'B4', 'E', 'E2'], [8, 'C#5', 'A', 'A2'], [12, 'B4', 'E', 'E2']]) {
      horns(T(19, step), note, step === 4 || step === 6 ? 1.6 : 3, chord, 0.5); power(T(19, step), root, step === 4 || step === 6 ? 1.5 : 2.6, 0.58); bass(T(19, step), midi(root) - 12 + (midi(root) < 44 ? 12 : 0), 1.6, 0.6); kick(T(19, step), 1); snare(T(19, step), 0.7);
    }
    crash(T(19), 0.4);
    horn(T(20, 4), 0.17, 0.5, ['D#4', 'F#4', 'A4'], -0.3); horn(T(20, 8), 0.22, 0.56, ['E4', 'G#4', 'B4'], 0.3);
    for (const [step, vel] of [[4, 0.8], [8, 1]]) { kick(T(20, step), vel); snare(T(20, step), vel); crunch(T(20, step), step === 8 ? 0.5 : 0.25); }
    boom(T(20, 8), 0.5);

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
      version, seconds: p.seconds, bars: p.bars, bpm: BPM, barSeconds: 16 * STEP, arrival: T(18),
      sections: p.sections.map(({ name, from, to, start, end }) => ({ name, bars: [from, to], start, end })),
      chords: PROGRESSION.map((chord, i) => ({ bar: i + 1, time: T(i + 1), chord })),
      hits: HITS,
    };
  }

  window.QUAR = { render, readChunk, meta, SR, STEP };
})();
