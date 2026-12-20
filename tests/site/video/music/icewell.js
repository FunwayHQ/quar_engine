/* Icewell's theme: the composition and its synthesis, for the ice-fishing game's 30 s video.
 *
 * Runs in a page, as synth.js, glasswell.js and skidway.js do, and answers to
 * the same calls: window.QUAR.render(30) renders it in an OfflineAudioContext
 * (48 kHz, stereo) and keeps the result for window.QUAR.readChunk();
 * window.QUAR.meta(30) says where its bars, sections and hits fall. Everything
 * is made here from oscillators and noise computed in code; all randomness
 * comes from seeded generators.
 *
 * A calm winter's theme: 96 beats a minute in 4/4 (a sixteenth is 0.15625 s;
 * a bar 2.5 s, so that the video's shots, two bars or one each, start on bar
 * lines), in C, so that the game's own sounds sit in it (its chimes for a kind
 * new to the log are C6, E6, G6 and C7, its strike twangs on G3: IcewellSounds
 * in quar-icewell.js). Frost bells struck as the game strikes its own (the
 * same partials), plucked strings, a round soft bass, an airy pad, the wind,
 * and a kit of felt, brushes and the reel's own click. Twelve bars:
 *
 *   1-2   the hole cut on the second beat (0.625 s): the ice cracks and
 *         sings, a chime; the wind and the pad; a music box begins
 *   3-4   the jig let down on the second beat (5.625 s): a plop, a falling
 *         figure as it sinks; then waiting, the strings ticking, the float
 *         twitching, a soft riser
 *   5     the strike on the downbeat (10 s): the rod's whoosh, a crash, a
 *         boom, a splash; the beat comes in
 *   6-7   the fight: the tune on the bells over plucked strings, the reel's
 *         click as the hat
 *   8     landed on the third beat (18.75 s): the splash, and the game's
 *         chimes for a kind new to the log
 *   9     the kit drops out (QUAR's own demos come in)
 *   10    the build: a brushed roll, the wind rising
 *   11-12 the arrival on the downbeat (25 s, the end card), ringing out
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

  // ------------------------------------------------------------------ harmony
  // Open, wintry chords: C with its ninth, A minor with its seventh, F with its
  // major seventh, G with its fourth held over.
  const CHORDS = {
    C: { name: 'Cadd9', bass: 'C2', pad: ['G3', 'D4', 'E4'], arp: ['C3', 'G3', 'D4', 'E4', 'G4', 'E4', 'D4', 'G3'] },
    Am: { name: 'Am7', bass: 'A1', pad: ['G3', 'C4', 'E4'], arp: ['A2', 'E3', 'G3', 'C4', 'E4', 'C4', 'G3', 'E3'] },
    F: { name: 'Fmaj7', bass: 'F1', pad: ['A3', 'C4', 'E4'], arp: ['F2', 'C3', 'E3', 'A3', 'C4', 'A3', 'E3', 'C3'] },
    G: { name: 'Gsus4', bass: 'G1', pad: ['G3', 'C4', 'D4'], arp: ['G2', 'D3', 'G3', 'C4', 'D4', 'C4', 'G3', 'D3'] },
    Gm: { name: 'G', bass: 'G1', pad: ['G3', 'B3', 'D4'], arp: ['G2', 'D3', 'G3', 'B3', 'D4', 'B3', 'G3', 'D3'] },
  };
  const PROGRESSION = ['C', 'C', 'Am', 'G', 'C', 'F', 'Am', 'Gm', 'F', 'G', 'C', 'C'];

  // The music box, bars 2 and 9: [step, note, sixteenths].
  const MUSIC_BOX = [[0, 'E5', 4], [4, 'G5', 2], [6, 'D5', 2], [8, 'C5', 4], [12, 'D5', 2], [14, 'G4', 2]];
  // The jig sinking, bar 3 after the plop: a figure that falls and slows.
  const SINKING = [[6, 'G5', 1], [7, 'E5', 1], [8, 'C5', 2], [10, 'A4', 2], [13, 'E4', 3]];
  // The tune, bars 5 to 8.
  const TUNE = [
    [[0, 'G5', 3], [3, 'E5', 1], [4, 'D5', 2], [6, 'C5', 2], [8, 'D5', 2], [10, 'E5', 2], [12, 'G5', 4]],
    [[0, 'A5', 3], [3, 'G5', 1], [4, 'E5', 2], [6, 'C5', 2], [8, 'F5', 2], [10, 'E5', 2], [12, 'C5', 4]],
    [[0, 'E5', 3], [3, 'D5', 1], [4, 'C5', 2], [6, 'A4', 2], [8, 'C5', 2], [10, 'E5', 2], [12, 'A5', 4]],
    [[0, 'G5', 4], [4, 'D5', 2], [6, 'B4', 2]],
  ];
  // The game's own chimes for a kind new to the log, on bar 8's third beat.
  const NEW_KIND = ['C6', 'E6', 'G6', 'C7'];
  // The arrival, bar 11.
  const ARRIVAL = [[0, 'C5', 2], [2, 'E5', 2], [4, 'G5', 2], [6, 'D6', 4], [10, 'C6', 6]];

  const SECTIONS = [
    { name: 'the hole cut', from: 1, to: 2 },
    { name: 'the line down', from: 3, to: 4 },
    { name: 'the strike', from: 5, to: 5 },
    { name: 'the fight', from: 6, to: 7 },
    { name: 'landed', from: 8, to: 8 },
    { name: 'drop', from: 9, to: 9 },
    { name: 'build', from: 10, to: 10 },
    { name: 'arrival', from: 11, to: 12 },
  ];
  const HITS = [
    { time: T(1, 4), what: 'the hole cut: the ice cracks and sings, a chime' },
    { time: T(3, 4), what: 'the jig let down: a plop, then a falling figure' },
    { time: T(5), what: 'the strike: a whoosh, a crash, a boom; the beat comes in' },
    { time: T(5, 8), what: 'the tune on the bells' },
    { time: T(8, 8), what: 'landed: the splash and the chimes of a kind new to the log' },
    { time: T(9), what: 'the kit drops out' },
    { time: T(11), what: 'the arrival on the downbeat (the end card)' },
    { time: 29.92, what: 'silence' },
  ];

  function plan(version) {
    if (version !== 30) throw new Error('Icewell\'s theme has one length: 30 s');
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
    const rand = seeded(20261220);

    const gain = (v = 1) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    const biquad = (type, f, Q = 0.707, g = 0) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = Q; b.gain.value = g; return b; };
    const panner = (pan) => { const n = ctx.createStereoPanner(); n.pan.value = pan; return n; };
    const chain = (...nodes) => { for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]); return nodes[nodes.length - 1]; };

    // ---- noise, for the kit, the wind and the water
    const noise = ctx.createBuffer(2, 4 * SR, SR);
    for (let ch = 0; ch < 2; ch++) {
      const r = seeded(9100 + ch);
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

    // ---- the bus: a long cold room, a dotted-eighth echo, no rumble, gentle glue
    const bus = gain(1);
    const hp = biquad('highpass', 30, 0.7);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.knee.value = 10; comp.ratio.value = 2; comp.attack.value = 0.02; comp.release.value = 0.3;
    chain(bus, hp, comp, ctx.destination);

    // A wide, bright hall: decaying stereo noise, about 3 s.
    const ir = ctx.createBuffer(2, Math.round(3.6 * SR), SR);
    for (let ch = 0; ch < 2; ch++) {
      const r = seeded(5200 + ch * 37);
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / SR;
        const a = 1 - Math.exp(-2 * Math.PI * (2500 + 8000 * Math.exp(-t / 0.7)) / SR);
        lp += a * ((r() * 2 - 1) - lp);
        d[i] = lp * Math.exp(-6.9 * t / 3) * Math.min(1, t / 0.012) * 0.3;
      }
    }
    const reverb = gain(1);
    const conv = ctx.createConvolver(); conv.normalize = true; conv.buffer = ir;
    chain(reverb, biquad('highpass', 250, 0.7), conv, gain(dB(-4)), bus);
    const echo = gain(1);
    const dl = ctx.createDelay(1); dl.delayTime.value = 3 * STEP;
    const dr = ctx.createDelay(1); dr.delayTime.value = 3 * STEP;
    const back = gain(0.42);
    const merge = ctx.createChannelMerger(2);
    chain(echo, biquad('highpass', 600, 0.7), biquad('lowpass', 6000, 0.6), dl);
    dl.connect(merge, 0, 0); dl.connect(dr); dr.connect(merge, 0, 1); dr.connect(back); back.connect(dl);
    chain(merge, gain(dB(-8)), bus);
    const out = (level, pan = 0, toRoom = 0, toEcho = 0) => {
      const g = gain(dB(level));
      chain(g, panner(pan), bus);
      if (toRoom) g.connect(gain(toRoom)).connect(reverb);
      if (toEcho) g.connect(gain(toEcho)).connect(echo);
      return g;
    };

    const BELLS = out(-11, 0, 0.45, 0.3);
    const BELLS_HIGH = out(-19, 0, 0.55, 0.35);
    const STRINGS = out(-13, 0, 0.35, 0.1);
    const BASS = out(-7);
    const PAD = out(-21, 0, 0.7);
    const WIND = out(-24, 0, 0.3);
    const KIT = out(-9, 0, 0.12);
    const WATER = out(-12, 0, 0.3);
    const ICE = out(-13, 0, 0.5, 0.2);
    const BRIGHT = out(-17, 0, 0.45);

    // ---- a frost bell, struck as the game strikes its own: partials at 1, 2.76, 5.4 and 8.93, each dying at its own rate
    function bell(t, note, vel, seconds = 2, bus = BELLS, pan = 0) {
      const f = typeof note === 'number' ? note : hz(note);
      const p = panner(pan); p.connect(bus);
      for (const [ratio, share, die] of [[1, 1, 1], [2, 0.18, 0.7], [2.76, 0.32, 0.5], [5.4, 0.12, 0.28], [8.93, 0.05, 0.16]]) {
        const o = ctx.createOscillator(); o.frequency.value = f * ratio;
        const g = gain(0);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(vel * share, t + 0.003);
        g.gain.setTargetAtTime(0, t + 0.003, seconds * die / 4.5);
        chain(o, g, p);
        o.start(t); o.stop(t + seconds * die + 0.1);
      }
    }

    // ---- plucked strings: a short noise burst through a comb (Karplus-Strong in a delay loop), a triangle under it
    function pluck(t, note, vel, pan = 0, ring = 0.5) {
      const f = hz(note);
      const p = panner(pan); p.connect(STRINGS);
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.003); g.gain.setTargetAtTime(0, t + 0.003, ring * 0.35);
      chain(o, biquad('lowpass', Math.min(6000, f * 6), 0.7), g, p);
      o.start(t); o.stop(t + ring * 3);
      // The string's bite: a click of noise tuned to the note.
      const bg = gain(0); bg.gain.setValueAtTime(vel * 0.5, t); bg.gain.setTargetAtTime(0, t, 0.012);
      noiseAt(t, 0.08, biquad('bandpass', f * 3, 2.5), bg, p);
    }

    // ---- the bass: round, a sine and a soft triangle
    function bass(t, note, sixteenths, vel, ring = 0) {
      const f = hz(note), len = sixteenths * STEP;
      const s = ctx.createOscillator(); s.frequency.value = f;
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
      const lp = biquad('lowpass', 700, 0.8);
      const g = gain(0);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vel, t + 0.012);
      g.gain.setTargetAtTime(vel * 0.7, t + 0.012, 0.15);
      if (ring) g.gain.setTargetAtTime(0, t + 0.4, ring);
      else g.gain.setTargetAtTime(0, t + len - 0.03, 0.04);
      const og = gain(0.45);
      s.connect(g); o.connect(lp); lp.connect(og); og.connect(g); g.connect(BASS);
      const end = t + len + (ring ? ring * 7 : 0.3);
      s.start(t); o.start(t); s.stop(end); o.stop(end);
    }

    // ---- an airy pad: detuned triangles, slow to come and go
    function pad(t0, t1, notes, vel) {
      for (const note of notes) {
        for (const cents of [-7, 7]) {
          const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = hz(note); o.detune.value = cents;
          const g = gain(0);
          g.gain.setValueAtTime(0, t0);
          g.gain.linearRampToValueAtTime(vel, t0 + 1.1);
          g.gain.setValueAtTime(vel, t1);
          g.gain.setTargetAtTime(0, t1, 0.6);
          chain(o, biquad('lowpass', 1500, 0.5), g, panner(cents < 0 ? -0.45 : 0.45), PAD);
          o.start(t0); o.stop(t1 + 4);
        }
      }
    }

    // ---- the wind over the ice: noise through a band that wanders, swelling and settling
    function wind(t0, t1, level, swells = []) {
      for (const [pan, seed] of [[-0.6, 0], [0.6, 1]]) {
        const bp = biquad('bandpass', 600, 1.6);
        const r = seeded(300 + seed);
        for (let t = t0; t < t1; t += 0.6) bp.frequency.linearRampToValueAtTime(380 + 900 * r(), t + 0.6);
        const g = gain(0);
        g.gain.setValueAtTime(0, t0);
        g.gain.linearRampToValueAtTime(level, t0 + 1.5);
        for (const [at, to, by] of swells) { g.gain.linearRampToValueAtTime(level, at); g.gain.linearRampToValueAtTime(to, at + by); }
        g.gain.setValueAtTime(g.gain.value, t1 - 1.5);
        g.gain.linearRampToValueAtTime(0, t1);
        noiseAt(t0, t1 - t0, bp, g, panner(pan), WIND);
      }
    }

    // ---- the ice cracking and singing: a sharp crack, then the long falling ping of ice under strain
    function iceCrack(t, vel) {
      const c = gain(0); c.gain.setValueAtTime(vel, t); c.gain.setTargetAtTime(0, t, 0.01);
      noiseAt(t, 0.12, biquad('highpass', 1800, 0.7), c, ICE);
      for (const [from, to, seconds, level] of [[2600, 520, 0.9, 0.18], [1300, 260, 1.4, 0.22], [72, 38, 1.6, 0.6]]) {
        const o = ctx.createOscillator();
        o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + seconds);
        const g = gain(0);
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel * level, t + 0.004); g.gain.setTargetAtTime(0, t + 0.004, seconds / 4);
        chain(o, g, from < 100 ? BASS : ICE); o.start(t); o.stop(t + seconds + 0.1);
      }
    }

    // ---- the jig going in, as the game drops it: a bloop and a little splash
    function plop(t, vel) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(640, t); o.frequency.exponentialRampToValueAtTime(170, t + 0.15);
      const g = gain(0); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.004); g.gain.setTargetAtTime(0, t + 0.004, 0.05);
      chain(o, g, WATER); o.start(t); o.stop(t + 0.4);
      const bp = biquad('bandpass', 1400, 1.1); bp.frequency.setValueAtTime(1400, t); bp.frequency.exponentialRampToValueAtTime(500, t + 0.22);
      const ng = gain(0); ng.gain.setValueAtTime(0, t + 0.008); ng.gain.linearRampToValueAtTime(vel * 0.45, t + 0.014); ng.gain.setTargetAtTime(0, t + 0.014, 0.06);
      noiseAt(t, 0.3, bp, ng, WATER);
    }

    // ---- a fish at the jig: two light taps of the float, as the game taps them
    function nibble(t, vel) {
      for (const [at, from, to, level] of [[0, 1750, 1500, 1], [0.075, 1620, 1380, 0.7]]) {
        const o = ctx.createOscillator();
        o.frequency.setValueAtTime(from, t + at); o.frequency.exponentialRampToValueAtTime(to, t + at + 0.035);
        const g = gain(0); g.gain.setValueAtTime(0, t + at); g.gain.linearRampToValueAtTime(vel * level, t + at + 0.003); g.gain.setTargetAtTime(0, t + at + 0.003, 0.012);
        chain(o, g, WATER); o.start(t + at); o.stop(t + at + 0.1);
      }
    }

    // ---- the float pulled under: a low bloop
    function bite(t, vel) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(430, t); o.frequency.exponentialRampToValueAtTime(115, t + 0.32);
      const g = gain(0); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.006); g.gain.setTargetAtTime(0, t + 0.006, 0.1);
      chain(o, g, WATER); o.start(t); o.stop(t + 0.6);
    }

    // ---- the strike: the rod's whoosh rising into the downbeat, the line twanging tight on G
    function strike(t, vel) {
      const bp = biquad('bandpass', 420, 0.9);
      bp.frequency.setValueAtTime(420, t - 0.24); bp.frequency.exponentialRampToValueAtTime(3300, t);
      const g = gain(0); g.gain.setValueAtTime(0, t - 0.24); g.gain.linearRampToValueAtTime(vel, t - 0.02); g.gain.setTargetAtTime(0, t, 0.06);
      noiseAt(t - 0.24, 0.6, bp, g, BRIGHT);
      for (const [f, level, type] of [[196, 0.5, 'triangle'], [392, 0.2, 'sine'], [98, 0.4, 'sine']]) {
        const o = ctx.createOscillator(); o.type = type;
        o.frequency.setValueAtTime(f * 1.04, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.08);
        const og = gain(0); og.gain.setValueAtTime(0, t); og.gain.linearRampToValueAtTime(vel * level, t + 0.004); og.gain.setTargetAtTime(0, t + 0.004, 0.35);
        chain(o, og, f < 150 ? BASS : ICE); o.start(t); o.stop(t + 2);
      }
    }

    // ---- water thrown up: a splash swelling and falling back
    function splash(t, vel, seconds = 0.65) {
      const bp = biquad('bandpass', 400, 0.7);
      bp.frequency.setValueAtTime(400, t); bp.frequency.exponentialRampToValueAtTime(2600, t + seconds * 0.45); bp.frequency.exponentialRampToValueAtTime(1500, t + seconds);
      const g = gain(0); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.02); g.gain.setTargetAtTime(0, t + 0.08, seconds / 3);
      noiseAt(t, seconds + 0.6, bp, g, WATER);
    }

    // ---- the kit: a felt kick, a brushed snare, the reel's pawl clicking for the hat
    function kick(t, vel) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(44, t + 0.1);
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.006); g.gain.setTargetAtTime(0, t + 0.02, 0.12);
      chain(o, g, KIT); o.start(t); o.stop(t + 0.8);
    }
    function brush(t, vel, pan = 0, swish = false) {
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + (swish ? 0.08 : 0.004)); g.gain.setTargetAtTime(0, t + (swish ? 0.08 : 0.004), swish ? 0.12 : 0.06);
      noiseAt(t, 0.6, biquad('bandpass', 3200, 0.6), biquad('lowpass', 7000, 0.5), g, panner(pan), KIT);
    }
    function click(t, vel, pan = 0.3) {
      const g = gain(0); g.gain.setValueAtTime(vel, t); g.gain.setTargetAtTime(0, t, 0.004);
      noiseAt(t, 0.03, biquad('bandpass', 4200, 5), g, panner(pan), KIT);
    }
    function crash(t, vel) {
      const g = gain(0); g.gain.setValueAtTime(vel, t); g.gain.setTargetAtTime(0, t + 0.01, 1);
      noiseAt(t, 4.5, biquad('highpass', 4500, 0.7), biquad('lowpass', 12000, 0.5), g, BRIGHT);
    }
    function boom(t, vel) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(34, t + 0.9);
      const g = gain(0); g.gain.setValueAtTime(vel, t); g.gain.setTargetAtTime(0, t + 0.02, 0.5);
      chain(o, g, BASS); o.start(t); o.stop(t + 3.5);
    }
    function riser(t0, t1, vel) {
      const bp = biquad('bandpass', 300, 2);
      bp.frequency.setValueAtTime(300, t0); bp.frequency.exponentialRampToValueAtTime(6000, t1);
      const g = gain(0);
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vel, t1 - 0.01); g.gain.linearRampToValueAtTime(0, t1);
      noiseAt(t0, t1 - t0 + 0.05, bp, g, BRIGHT);
    }

    // ------------------------------------------------------------------ the arrangement
    const chordOf = (bar) => CHORDS[PROGRESSION[bar - 1]];

    // The wind all through, swelling into the strike and the arrival.
    wind(0, 30, 0.5, [[T(4, 8), 0.8, 2.4], [T(5, 4), 0.45, 1.5], [T(10), 0.9, 2.5], [T(11, 2), 0.4, 2]]);

    // The pad under everything but the fight's start.
    for (let bar = 1; bar <= 10; bar++) pad(T(bar), T(bar + 1), chordOf(bar).pad, bar >= 5 && bar <= 8 ? 0.032 : 0.05);
    pad(T(11), T(12, 12), ['G3', 'C4', 'D4', 'E4'], 0.055);

    // 1: the hole cut on the second beat: the ice cracks and sings, and a chime.
    iceCrack(T(1, 4), 0.85);
    bell(T(1, 4), 'C6', 0.3, 3.2, BELLS, 0.2);
    bell(T(1, 8), 'G5', 0.14, 2.6, BELLS, -0.25);
    // 2: the music box over strings that begin ticking.
    MUSIC_BOX.forEach(([step, note, len]) => bell(T(2, step), note, 0.26, 1 + len * STEP * 4, BELLS, (rand() - 0.5) * 0.5));
    chordOf(2).arp.forEach((note, i) => pluck(T(2, i * 2), note, 0.16 + 0.015 * i, i % 2 ? 0.35 : -0.35));
    bass(T(2), 'C2', 16, 0.35, 0.8);

    // 3: the jig let down on the second beat: the plop, then a figure that falls as it sinks.
    plop(T(3, 4), 0.75);
    splash(T(3, 4) + 0.01, 0.18, 0.3);
    SINKING.forEach(([step, note, len]) => bell(T(3, step), note, 0.22, 0.9 + len * STEP * 3, BELLS, 0.15));
    bass(T(3), 'A1', 16, 0.32, 0.9);
    // 3-4: waiting: the strings ticking in eighths, quietly; the float twitches; the bite, then the strike.
    for (let bar = 3; bar <= 4; bar++) {
      chordOf(bar).arp.forEach((note, i) => pluck(T(bar, i * 2), note, bar === 3 ? 0.11 : 0.14, i % 2 ? 0.3 : -0.3, 0.35));
    }
    bass(T(4), 'G1', 16, 0.32, 0.9);
    nibble(T(4, 1), 0.35);
    nibble(T(4, 5), 0.3);
    bite(T(4, 14), 0.55);
    riser(T(4), T(5), 0.22);
    for (let s = 8; s < 16; s++) brush(T(4, s), 0.06 + 0.035 * (s - 8), (rand() - 0.5) * 0.5);

    // 5: the strike on the downbeat.
    strike(T(5), 0.8);
    crash(T(5), 0.5);
    boom(T(5), 0.6);
    splash(T(5) + 0.04, 0.4, 0.9);
    bell(T(5), 'C6', 0.2, 2.2, BELLS_HIGH, 0.3);

    // 5-8: the beat: a felt kick, brushes on two and four, the reel clicking in sixteenths; the bass in eighths.
    for (let bar = 5; bar <= 8; bar++) {
      const chord = chordOf(bar);
      for (const s of [0, 6, 8]) kick(T(bar, s), s === 6 ? 0.55 : 0.85);
      brush(T(bar, 4), 0.42); brush(T(bar, 12), 0.42);
      brush(T(bar, 10), 0.12, -0.3, true);
      for (let s = 0; s < 16; s++) click(T(bar, s), s % 4 === 2 ? 0.34 : s % 2 ? 0.14 : 0.22, 0.3 - (s % 2) * 0.5);
      const root = midi(chord.bass);
      for (let s = 0; s < 16; s += 2) bass(T(bar, s), noteName(root + (s === 6 || s === 14 ? 12 : 0)), 2, s % 4 ? 0.42 : 0.55);
      chord.arp.forEach((note, i) => pluck(T(bar, i * 2 + 1), raise(note, 12), 0.09, i % 2 ? 0.45 : -0.45, 0.3));
    }

    // 5-8: the tune on the bells, from bar 5's third beat; doubled an octave up from bar 6.
    TUNE.forEach((bar, i) => bar.forEach(([step, note, len]) => {
      if (i === 0 && step < 8) return;          // bar 5's first half is the strike's
      const at = T(5 + i, step);
      bell(at, note, 0.34, 1.2 + len * STEP * 3, BELLS, (rand() - 0.5) * 0.3);
      if (i >= 1 && i <= 2) bell(at, raise(note, 12), 0.1, 1 + len * STEP * 2, BELLS_HIGH, 0.25);
    }));

    // 8: landed on the third beat: the splash, and the game's own chimes rising.
    splash(T(8, 8) - 0.08, 0.5, 0.7);
    NEW_KIND.forEach((note, i) => bell(T(8, 8) + i * 0.11, note, 0.26, 2.6, BELLS_HIGH, -0.3 + i * 0.2));
    crash(T(8, 8), 0.22);

    // 9: the kit drops out: the music box again, softly, over a held bass.
    MUSIC_BOX.forEach(([step, note, len]) => bell(T(9, step), note, 0.2, 1.2 + len * STEP * 4, BELLS, (rand() - 0.5) * 0.5));
    bass(T(9), 'F1', 16, 0.42, 1);
    chordOf(9).arp.forEach((note, i) => pluck(T(9, i * 2), note, 0.1, i % 2 ? 0.35 : -0.35));

    // 10: the build: strings in sixteenths rising, a brushed roll, the wind and a riser.
    chordOf(10).arp.concat(chordOf(10).arp.map((n) => raise(n, 12))).forEach((note, i) => pluck(T(10, i), note, 0.08 + 0.007 * i, i % 2 ? 0.4 : -0.4, 0.25));
    for (let s = 0; s < 16; s += s < 8 ? 2 : 1) brush(T(10, s), 0.1 + 0.3 * (s / 16), (rand() - 0.5) * 0.4);
    bass(T(10), 'G1', 16, 0.45, 1);
    riser(T(10), T(11), 0.32);

    // 11: the arrival: a crash and a boom, the bells' rising line, the strings, ringing out.
    crash(T(11), 0.5);
    boom(T(11), 0.55);
    kick(T(11), 0.9);
    bass(T(11), 'C2', 32, 0.6, 1.6);
    ARRIVAL.forEach(([step, note, len]) => {
      bell(T(11, step), note, 0.36, 1.6 + len * STEP * 3, BELLS, 0);
      bell(T(11, step), raise(note, 12), 0.1, 1.2 + len * STEP * 2, BELLS_HIGH, 0.25);
    });
    ['C3', 'G3', 'D4', 'E4', 'G4', 'C5'].forEach((note, i) => pluck(T(11, i), note, 0.16, -0.5 + i * 0.2, 0.8));
    // 12: the last of it: the game's chimes once more, high and soft.
    NEW_KIND.forEach((note, i) => bell(T(12, 4) + i * 0.13, note, 0.12, 2.4, BELLS_HIGH, 0.3 - i * 0.2));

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
      version, seconds: p.seconds, bars: p.bars, bpm: BPM, barSeconds: 16 * STEP, arrival: T(11),
      sections: p.sections.map(({ name, from, to, start, end }) => ({ name, bars: [from, to], start, end })),
      chords: PROGRESSION.map((c, i) => ({ bar: i + 1, time: T(i + 1), chord: CHORDS[c].name })),
      hits: HITS,
    };
  }

  window.QUAR = { render, readChunk, meta, SR, STEP };
})();
