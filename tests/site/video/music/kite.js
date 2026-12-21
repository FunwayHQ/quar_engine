/* The kite's theme: the composition and its synthesis, for the kite demo's 30 s video.
 *
 * Runs in a page, as synth.js, glasswell.js, skidway.js, icewell.js and
 * feltway.js do, and answers to the same calls: window.QUAR.render(30)
 * renders it in an OfflineAudioContext (48 kHz, stereo) and keeps the result
 * for window.QUAR.readChunk(); window.QUAR.meta(30) says where its bars,
 * sections and hits fall. Everything is made here from oscillators and noise
 * computed in code; all randomness comes from seeded generators.
 *
 * A breezy summer's afternoon in a park: 120 beats a minute in 4/4 (a
 * sixteenth is 0.125 s; a bar 2 s, so that the video's shots start on bar
 * lines), in G, so that the page's own chimes sit in it (its chime for a
 * kite brought in is E5, G5 and B5; for a record C5, E5, G5, C6 and E6, here
 * a fifth higher on the arrival: KiteSounds in quar-kite.js). A flute, a
 * fingerpicked guitar, a glockenspiel, a round bass, an airy pad with the
 * wind in it, and a light kit of a shaker, a rim, claps and a soft kick.
 * Fifteen bars:
 *
 *   1-2   the wind, the pad, the guitar picking; Launch on the third beat
 *         (1.0 s): the kite's own rush rising and the glockenspiel running
 *         up as it climbs from the hand
 *   3-4   the phone twisted: the kite swoops left (4.5 s) and right (6.3 s),
 *         the flute gliding with it and the wind panned after it
 *   5     the dive into the trees: the flute falling (8.4 to 9.4 s), leaves
 *         rustling louder, a roll on the rim
 *   6     snagged on the downbeat (10 s): twigs cracking, the leaves
 *         rattling, a crash and a boom, the flute's "oh no"; the beat comes in
 *   7-10  the card at 12.2 s (the page's own chime); the tune on the flute;
 *         the delta launched on bar 8's third beat (15 s) with its rush; a
 *         gust at 17.5 s, the wind swelling under the tune
 *   11    the kit drops out (QUAR's own demos come in)
 *   12    the build: a roll, the glockenspiel running up, the wind rising
 *   13-15 the arrival on the downbeat (24 s, the end card): the page's chime
 *         for a record, a fifth up, on glockenspiel and flute, ringing out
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
  // The guitar's six notes, picked low to high and back; the bass's walk; the pad's voicing.
  const CHORDS = {
    G: { name: 'Gadd9', bass: ['G1', 'B1', 'D2', 'A1'], pick: ['G2', 'D3', 'A3', 'B3', 'D4', 'G4'], pad: ['D4', 'G4', 'A4', 'B4'] },
    C: { name: 'Cmaj7', bass: ['C2', 'E2', 'G2', 'B1'], pick: ['C3', 'G3', 'B3', 'E4', 'G4', 'B4'], pad: ['E4', 'G4', 'B4', 'C5'] },
    D: { name: 'Dsus2', bass: ['D2', 'F#2', 'A2', 'E2'], pick: ['D3', 'A3', 'D4', 'E4', 'F#4', 'A4'], pad: ['D4', 'E4', 'F#4', 'A4'] },
    Em: { name: 'Em7', bass: ['E2', 'G2', 'B1', 'D2'], pick: ['E2', 'B2', 'D3', 'G3', 'B3', 'E4'], pad: ['D4', 'E4', 'G4', 'B4'] },
    Am: { name: 'Am7', bass: ['A1', 'C2', 'E2', 'G2'], pick: ['A2', 'E3', 'G3', 'C4', 'E4', 'A4'], pad: ['C4', 'E4', 'G4', 'A4'] },
  };
  const PROGRESSION = ['G', 'G', 'C', 'D', 'Em', 'C', 'G', 'D', 'Em', 'C', 'C', 'D', 'G', 'G', 'G'];
  // The picking pattern of a bar: which of the six strings on each eighth.
  const PICKING = [0, 2, 3, 4, 1, 3, 5, 3];

  // The tune, bars 7 to 10: [step, note, sixteenths].
  const TUNE = [
    [[0, 'D5', 2], [2, 'G5', 2], [4, 'A5', 2], [6, 'B5', 4], [10, 'A5', 2], [12, 'G5', 2], [14, 'D5', 2]],
    [[0, 'F#5', 4], [4, 'E5', 2], [6, 'D5', 2], [8, 'A5', 6], [14, 'F#5', 2]],
    [[0, 'G5', 3], [3, 'F#5', 1], [4, 'E5', 2], [6, 'G5', 2], [8, 'B5', 4], [12, 'D6', 4]],
    [[0, 'C6', 3], [3, 'B5', 1], [4, 'A5', 2], [6, 'G5', 2], [8, 'E5', 4], [12, 'A5', 2], [14, 'B5', 2]],
  ];
  // The glockenspiel's motif, bars 2 and 11: [step, note].
  const MOTIF = [[0, 'B5'], [2, 'D6'], [4, 'G6'], [7, 'F#6'], [8, 'D6'], [10, 'B5'], [12, 'A5'], [14, 'D6']];
  const MOTIF_C = [[0, 'C6'], [2, 'E6'], [4, 'G6'], [7, 'F#6'], [8, 'E6'], [10, 'B5'], [12, 'G5'], [14, 'B5']];
  // The page's chime for a record (C5, E5, G5, C6, E6), a fifth up, on the arrival.
  const RECORD = ['G5', 'B5', 'D6', 'G6', 'B6'];
  // The page's chime for a kite brought in, on the card.
  const CHIME = ['E5', 'G5', 'B5'];

  // When things happen in the shots (see edit.mjs's kite cut).
  const LAUNCH = T(1, 8);               // 1.0 s: Launch pressed
  const SWOOP_LEFT = 4.5;               // the phone twisted left
  const SWOOP_RIGHT = 6.3;              // and right
  const DIVE = 8.4;                     // the kite turned down into the trees
  const IN_THE_TREES = 9.4;             // behind the first leaves
  const SNAG = T(6);                    // 10 s: snagged
  const CARD = 12.2;                    // the flight's card (AFTER_S later)
  const LAUNCH_DELTA = T(8, 8);         // 15 s: the delta launched
  const GUST = 17.5;                    // a gust

  const SECTIONS = [
    { name: 'launched', from: 1, to: 2 },
    { name: 'steered', from: 3, to: 4 },
    { name: 'the dive', from: 5, to: 5 },
    { name: 'snagged', from: 6, to: 6 },
    { name: 'the tune', from: 7, to: 10 },
    { name: 'drop', from: 11, to: 11 },
    { name: 'build', from: 12, to: 12 },
    { name: 'arrival', from: 13, to: 15 },
  ];
  const HITS = [
    { time: LAUNCH, what: "Launch: the kite's rush rising, the glockenspiel running up" },
    { time: SWOOP_LEFT, what: 'twisted left: the flute gliding down, the wind panned left' },
    { time: SWOOP_RIGHT, what: 'twisted right: the flute gliding up, the wind panned right' },
    { time: DIVE, what: 'the dive: the flute falling, the leaves rustling louder' },
    { time: SNAG, what: 'snagged: twigs cracking, a crash and a boom; the beat comes in' },
    { time: CARD, what: "the flight's card: the page's own chime" },
    { time: LAUNCH_DELTA, what: 'the delta launched: its rush' },
    { time: GUST, what: 'a gust: the wind swelling' },
    { time: T(11), what: 'the kit drops out' },
    { time: T(13), what: "the arrival on the downbeat (the end card): the page's chime for a record" },
    { time: 29.92, what: 'silence' },
  ];

  function plan(version) {
    if (version !== 30) throw new Error("The kite's theme has one length: 30 s");
    const bars = 15;
    return {
      version, bars, seconds: bars * 16 * STEP,
      sections: SECTIONS.map((s) => ({ ...s, start: T(s.from), end: T(s.to + 1) })),
    };
  }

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

    // ---- noise, for the wind, the kit and the leaves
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

    // ---- the bus: an open air, a little echo, no rumble, gentle glue
    const bus = gain(1);
    const hp = biquad('highpass', 32, 0.7);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 8; comp.ratio.value = 2.5; comp.attack.value = 0.012; comp.release.value = 0.2;
    chain(bus, hp, comp, ctx.destination);

    // A wide, airy space: decaying stereo noise, about 2 s.
    const ir = ctx.createBuffer(2, Math.round(2.4 * SR), SR);
    for (let ch = 0; ch < 2; ch++) {
      const r = seeded(5300 + ch * 31);
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / SR;
        const a = 1 - Math.exp(-2 * Math.PI * (2400 + 6000 * Math.exp(-t / 0.5)) / SR);
        lp += a * ((r() * 2 - 1) - lp);
        d[i] = lp * Math.exp(-6.9 * t / 2) * Math.min(1, t / 0.012) * 0.3;
      }
    }
    const reverb = gain(1);
    const conv = ctx.createConvolver(); conv.normalize = true; conv.buffer = ir;
    chain(reverb, biquad('highpass', 240, 0.7), conv, gain(dB(-4)), bus);
    const echo = gain(1);
    const dl = ctx.createDelay(1); dl.delayTime.value = 3 * STEP;
    const dr = ctx.createDelay(1); dr.delayTime.value = 3 * STEP;
    const back = gain(0.35);
    const merge = ctx.createChannelMerger(2);
    chain(echo, biquad('highpass', 700, 0.7), biquad('lowpass', 5000, 0.6), dl);
    dl.connect(merge, 0, 0); dl.connect(dr); dr.connect(merge, 0, 1); dr.connect(back); back.connect(dl);
    chain(merge, gain(dB(-9)), bus);
    const out = (level, pan = 0, toRoom = 0, toEcho = 0) => {
      const g = gain(dB(level));
      chain(g, panner(pan), bus);
      if (toRoom) g.connect(gain(toRoom)).connect(reverb);
      if (toEcho) g.connect(gain(toEcho)).connect(echo);
      return g;
    };

    const FLUTE = out(-12, 0.05, 0.4, 0.28);
    const GUITAR = out(-15, -0.15, 0.25, 0.1);
    const GLOCK = out(-14, 0.15, 0.45, 0.3);
    const BASS = out(-7);
    const PAD = out(-21, 0, 0.5);
    const WIND = out(-14, 0, 0.15);
    const KIT = out(-11, 0, 0.12);
    const FX = out(-12, 0, 0.3);
    const BRIGHT = out(-18, 0, 0.4);

    // ---- a flute: a sine with a little of its octave and twelfth, breath, a scoop into each note, vibrato once held
    function flute(t, note, sixteenths, vel, { pan = 0.05, glideTo = null, glideAt = 0.5 } = {}) {
      const f = typeof note === 'number' ? note : hz(note);
      const len = sixteenths * STEP;
      const p = panner(pan); p.connect(FLUTE);
      const g = gain(0);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vel, t + 0.045);
      g.gain.setTargetAtTime(vel * 0.85, t + 0.05, 0.2);
      g.gain.setValueAtTime(vel * 0.85, t + Math.max(0.06, len - 0.06));
      g.gain.linearRampToValueAtTime(0, t + len + 0.04);
      g.connect(p);
      const vib = ctx.createOscillator(); vib.frequency.value = 5.2;
      const oscs = [];
      for (const [ratio, share] of [[1, 1], [2, 0.18], [3, 0.06]]) {
        const o = ctx.createOscillator(); o.frequency.setValueAtTime(f * ratio * 0.985, t);
        o.frequency.exponentialRampToValueAtTime(f * ratio, t + 0.05);
        if (glideTo) {
          const to = typeof glideTo === 'number' ? glideTo : hz(glideTo);
          o.frequency.setValueAtTime(f * ratio, t + len * glideAt);
          o.frequency.exponentialRampToValueAtTime(to * ratio, t + len);
        }
        const vg = gain(0); vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(f * ratio * 0.01, t + Math.min(0.6, len * 0.8));
        vib.connect(vg); vg.connect(o.frequency);
        const og = gain(share);
        chain(o, og, g);
        oscs.push(o);
      }
      for (const o of oscs) { o.start(t); o.stop(t + len + 0.15); }
      vib.start(t); vib.stop(t + len + 0.15);
      const bg = gain(0); bg.gain.setValueAtTime(0, t); bg.gain.linearRampToValueAtTime(vel * 0.16, t + 0.03); bg.gain.setTargetAtTime(vel * 0.05, t + 0.05, 0.08); bg.gain.linearRampToValueAtTime(0, t + len + 0.04);
      noiseAt(t, len + 0.15, biquad('bandpass', Math.min(9000, f * 2), 2.2), bg, p);
    }

    // ---- a nylon string, picked: a triangle and a saw through a closing filter
    function pluck(t, note, vel, pan = -0.15, ring = 1) {
      const f = hz(note);
      const lp = biquad('lowpass', Math.min(7000, f * 8), 0.8);
      lp.frequency.setValueAtTime(Math.min(7000, f * 8), t); lp.frequency.setTargetAtTime(Math.min(3000, f * 3), t, 0.08);
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.003);
      g.gain.setTargetAtTime(0, t + 0.003, 0.35 * ring * Math.min(1.4, 220 / f + 0.4));
      chain(lp, g, panner(pan), GUITAR);
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
      const s = ctx.createOscillator(); s.type = 'sawtooth'; s.frequency.value = f; s.detune.value = 4;
      const sg = gain(0.25);
      o.connect(lp); s.connect(sg); sg.connect(lp);
      o.start(t); s.start(t); o.stop(t + 2.4 * ring); s.stop(t + 2.4 * ring);
    }

    // ---- the glockenspiel: partials at 1, 2.76 and 5.4, each dying at its own rate
    function glock(t, note, vel, seconds = 1.6, pan = 0) {
      const f = typeof note === 'number' ? note : hz(note);
      const p = panner(pan); p.connect(GLOCK);
      for (const [ratio, share, die] of [[1, 1, 1], [2.76, 0.35, 0.45], [5.4, 0.14, 0.25]]) {
        if (f * ratio > 16000) continue;
        const o = ctx.createOscillator(); o.frequency.value = f * ratio;
        const g = gain(0);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(vel * share, t + 0.002);
        g.gain.setTargetAtTime(0, t + 0.002, seconds * die / 4.5);
        chain(o, g, p);
        o.start(t); o.stop(t + seconds * die + 0.1);
      }
    }

    // ---- the round bass, plucked
    function bass(t, note, sixteenths, vel) {
      const f = hz(note), len = sixteenths * STEP;
      const s = ctx.createOscillator(); s.frequency.value = f;
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
      const lp = biquad('lowpass', 900, 0.9);
      lp.frequency.setValueAtTime(1600, t); lp.frequency.setTargetAtTime(450, t, 0.08);
      const g = gain(0);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vel, t + 0.008);
      g.gain.setTargetAtTime(vel * 0.5, t + 0.008, 0.14);
      g.gain.setTargetAtTime(0, t + len - 0.03, 0.05);
      const og = gain(0.5);
      s.connect(g); o.connect(lp); lp.connect(og); og.connect(g); g.connect(BASS);
      s.start(t); o.start(t); s.stop(t + len + 0.4); o.stop(t + len + 0.4);
    }

    // ---- the pad: four detuned saws a chord, slow to come and go, through a soft filter
    function pad(t, notes, seconds, vel, { open = 1400 } = {}) {
      const lp = biquad('lowpass', open, 0.5);
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.6);
      g.gain.setValueAtTime(vel, t + seconds - 0.4); g.gain.linearRampToValueAtTime(0, t + seconds + 0.3);
      chain(lp, g, PAD);
      notes.forEach((note, i) => {
        for (const cents of [-7, 7]) {
          const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz(note); o.detune.value = cents + (i - 1.5) * 2;
          const pg = gain(0.25);
          chain(o, pg, panner(cents < 0 ? -0.4 : 0.4), lp);
          o.start(t); o.stop(t + seconds + 0.4);
        }
      });
    }

    // ---- the wind: noise through a band that wanders, as loud as `curve` says, panned as `pans` says
    function wind(t, seconds, curve, { centre = 700, q = 0.6, pans = null, sweep = null } = {}) {
      const band = biquad('bandpass', centre, q);
      const g = gain(0);
      const p = panner(0);
      g.gain.setValueAtTime(0, t);
      curve.forEach(([at, level]) => g.gain.linearRampToValueAtTime(level, t + at));
      if (pans) pans.forEach(([at, pan]) => p.pan.linearRampToValueAtTime(pan, t + at));
      if (sweep) sweep.forEach(([at, f]) => band.frequency.exponentialRampToValueAtTime(f, t + at));
      else {
        // A slow wander of the band, as a breeze has.
        const steps = Math.ceil(seconds / 0.5);
        for (let i = 1; i <= steps; i++) band.frequency.linearRampToValueAtTime(centre * (0.75 + rand() * 0.6), t + i * 0.5);
      }
      noiseAt(t, seconds, biquad('lowpass', 4500, 0.5), band, g, p, WIND);
    }

    // ---- the kite's own sounds, as KiteSounds makes them
    function burst(t, length, { level, from, to, q = 1 }) {
      const band = biquad('bandpass', from, q);
      band.frequency.setValueAtTime(from, t);
      band.frequency.exponentialRampToValueAtTime(to, t + length);
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + Math.min(0.08, length * 0.3)); g.gain.setTargetAtTime(0, t + length * 0.5, length / 4);
      noiseAt(t, length + 0.4, band, g, FX);
    }
    function tone(t, from, to, length, level, type = 'sine', dest = FX) {
      const o = ctx.createOscillator(); o.type = type;
      o.frequency.setValueAtTime(from, t);
      if (to !== from) o.frequency.exponentialRampToValueAtTime(to, t + length);
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + 0.004); g.gain.setTargetAtTime(0, t + 0.004, length / 3);
      chain(o, g, dest); o.start(t); o.stop(t + length + 0.3);
    }
    function launchRush(t, vel = 1) {          // let go into the wind: a rising rush and the sail filling
      burst(t, 1.1, { level: 0.5 * vel, from: 300, to: 2400, q: 1.2 });
      burst(t + 0.35, 0.12, { level: 0.55 * vel, from: 1400, to: 600, q: 2 });
      tone(t + 0.35, 160, 120, 0.18, 0.2 * vel, 'triangle');
    }
    function twigs(t, vel) {                   // caught in the branches
      for (let i = 0; i < 7; i++) {
        const at = t + i * 0.055 + rand() * 0.03;
        burst(at, 0.05, { level: (0.55 - i * 0.04) * vel, from: 2600 + rand() * 800, to: 1200, q: 3 });
      }
      burst(t, 1.3, { level: 0.32 * vel, from: 3000, to: 5200, q: 0.7 });
      tone(t, 110, 66, 0.3, 0.35 * vel, 'triangle');
    }
    function rustle(t0, t1, vel) {             // leaves, louder as the kite goes in
      const band = biquad('bandpass', 3500, 0.8);
      const g = gain(0);
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vel, t1);
      const am = ctx.createOscillator(); am.frequency.value = 13;
      const amg = gain(vel * 0.6); am.connect(amg); amg.connect(g.gain);
      noiseAt(t0, t1 - t0 + 0.05, band, g, panner(-0.1), FX);
      am.start(t0); am.stop(t1 + 0.05);
    }

    // ---- the kit: a soft kick, a rim, a shaker, claps
    function kick(t, vel) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(115, t); o.frequency.exponentialRampToValueAtTime(46, t + 0.09);
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.004); g.gain.setTargetAtTime(0, t + 0.02, 0.09);
      chain(o, g, KIT); o.start(t); o.stop(t + 0.6);
    }
    function rim(t, vel, pan = 0.15) {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = 1700;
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
    // The guitar picking eighths, a bar (from `from`, a sixteenth, to `to`).
    function picking(bar, vel = 0.2, { from = 0, to = 16 } = {}) {
      const chord = chordOf(bar);
      PICKING.forEach((string, i) => {
        const s = i * 2;
        if (s < from || s >= to) return;
        pluck(T(bar, s), chord.pick[string], vel * (i % 4 === 0 ? 1 : 0.8), -0.3 + string * 0.1);
      });
    }
    function walk(bar, vel = 0.5) {
      chordOf(bar).bass.forEach((note, i) => bass(T(bar, i * 4), note, 3.5, vel * (i % 2 ? 0.85 : 1)));
    }
    function kit(bar, { claps = true, level = 1 } = {}) {
      for (const s of [0, 8]) kick(T(bar, s), 0.72 * level);
      kick(T(bar, 10), 0.3 * level);
      for (const s of [4, 12]) (claps ? clap : rim)(T(bar, s), (claps ? 0.38 : 0.36) * level);
      for (let s = 0; s < 16; s++) shaker(T(bar, s), (s % 2 ? 0.07 : 0.13) * level, 0.35 - (s % 2) * 0.2);
    }

    // The wind under it all: a breeze from the start, swelling with the swoops, the dive and the gust, and gone on the arrival.
    wind(0, 24.5, [[0.6, 0.12], [3.8, 0.13], [SWOOP_LEFT, 0.3], [5.6, 0.12], [SWOOP_RIGHT, 0.3], [7.4, 0.12], [DIVE, 0.18], [9.9, 0.28], [10.4, 0.1], [GUST - 0.8, 0.12], [GUST + 0.4, 0.42], [GUST + 1.8, 0.12], [T(12), 0.1], [T(13) - 0.05, 0.3], [24.5, 0]],
      { centre: 650, pans: [[SWOOP_LEFT - 0.6, 0], [SWOOP_LEFT + 0.3, -0.7], [SWOOP_RIGHT - 0.6, -0.2], [SWOOP_RIGHT + 0.3, 0.7], [DIVE, 0], [GUST, 0.3], [T(11), 0]] });
    wind(0, 30, [[1, 0.05], [29, 0.05], [30, 0]], { centre: 2600, q: 0.9 });

    // The pad, chord by chord, from the start; quiet while the kit plays.
    for (let bar = 1; bar <= 15; bar++) {
      if (bar === 6) continue;
      const level = bar <= 5 ? 0.11 : bar === 11 ? 0.12 : bar >= 13 ? 0.1 : 0.07;
      pad(T(bar), chordOf(bar).pad, 2, level, { open: bar >= 13 ? 2200 : 1400 });
    }

    // 1: the breeze, the guitar's first notes, then Launch on the third beat: the kite's rush, the glockenspiel running up.
    picking(1, 0.14, { to: 8 });
    launchRush(LAUNCH, 1);
    ['G4', 'B4', 'D5', 'G5', 'B5', 'D6', 'G6'].forEach((note, i) => glock(LAUNCH + 0.05 + i * 0.1, note, 0.18 + 0.03 * i, 1.4, -0.4 + i * 0.13));
    picking(1, 0.18, { from: 12 });
    bass(T(1, 12), 'D2', 3.5, 0.4);

    // 2: the guitar and bass settle in; the glockenspiel's motif as the kite climbs.
    picking(2, 0.2);
    walk(2, 0.45);
    MOTIF.forEach(([s, note]) => glock(T(2, s), note, 0.26, 1.3, (rand() - 0.5) * 0.5));
    for (let s = 0; s < 16; s += 2) shaker(T(2, s), 0.06);

    // 3-4: twisted left, then right: the flute gliding down and up with the kite, the picking going on.
    for (const bar of [3, 4]) {
      picking(bar, 0.2);
      walk(bar, 0.45);
      for (let s = 0; s < 16; s += 2) shaker(T(bar, s), 0.07);
      rim(T(bar, 12), 0.22);
    }
    flute(T(3), 'B5', 4, 0.3);
    flute(T(3, 4), 'A5', 4, 0.3, { glideTo: 'E5', glideAt: 0.3 });   // the swoop left, 4.5 s
    flute(T(3, 10), 'G5', 6, 0.26);
    flute(T(4), 'F#5', 4, 0.28);
    flute(SWOOP_RIGHT - 0.05, 'D5', 6, 0.3, { glideTo: 'A5', glideAt: 0.25 });   // the swoop right, 6.3 s
    flute(T(4, 12), 'A5', 4, 0.26);
    burst(SWOOP_LEFT - 0.1, 0.8, { level: 0.2, from: 1800, to: 500, q: 1 });
    burst(SWOOP_RIGHT - 0.1, 0.8, { level: 0.2, from: 500, to: 1800, q: 1 });

    // 5: the dive: the flute falling from high to low, the leaves rustling louder, a roll on the rim into the snag.
    picking(5, 0.18, { to: 6 });
    bass(T(5), 'E2', 6, 0.45);
    flute(DIVE, 'D6', 8, 0.3, { glideTo: 'G4', glideAt: 0.05 });
    burst(DIVE, 1, { level: 0.25, from: 2400, to: 350, q: 1.2 });
    rustle(IN_THE_TREES - 0.3, SNAG, 0.3);
    for (let s = 8; s < 16; s += s < 12 ? 2 : 1) rim(T(5, s), 0.1 + 0.025 * (s - 8), (rand() - 0.5) * 0.4);
    riser(DIVE + 0.3, SNAG, 0.14);
    pad(T(5, 8), CHORDS.D.pad, 1, 0.08);

    // 6: snagged on the downbeat: twigs cracking, a crash and a boom, the flute's "oh no"; the beat comes in.
    twigs(SNAG, 1);
    crash(SNAG, 0.45);
    boom(SNAG, 0.55);
    kick(SNAG, 0.9);
    flute(SNAG + 0.25, 'B5', 3, 0.26, { glideTo: 'G5', glideAt: 0.4 });
    flute(SNAG + 0.25 + 3 * STEP, 'A5', 3, 0.24, { glideTo: 'E5', glideAt: 0.4 });
    for (let s = 8; s < 16; s++) shaker(T(6, s), s % 2 ? 0.07 : 0.13);
    picking(6, 0.2, { from: 8 });
    bass(T(6, 8), 'C2', 3.5, 0.5); bass(T(6, 12), 'D2', 3.5, 0.5);
    clap(T(6, 12), 0.38);
    pad(T(6, 4), CHORDS.C.pad, 1.5, 0.07);

    // 7-10: the card's chime, the tune on the flute over the full groove, the delta's rush, a gust.
    for (let bar = 7; bar <= 10; bar++) { picking(bar, 0.17); walk(bar, 0.55); kit(bar); }
    CHIME.forEach((note, i) => glock(CARD + i * 0.1, note, 0.24, 1.6, -0.2 + 0.2 * i));
    TUNE.forEach((bar, i) => bar.forEach(([s, note, len]) => flute(T(7 + i, s), note, len, 0.34)));
    // The glockenspiel answers between the tune's phrases.
    [[8, 14, 'D6'], [8, 15, 'E6'], [10, 14, 'G6']].forEach(([bar, s, note]) => glock(T(bar, s), note, 0.2, 1.2, 0.35));
    launchRush(LAUNCH_DELTA, 0.8);
    ['D5', 'G5', 'B5', 'D6', 'G6'].forEach((note, i) => glock(LAUNCH_DELTA + 0.08 + i * 0.09, note, 0.14 + 0.02 * i, 1.2, 0.4 - i * 0.18));
    burst(GUST - 0.5, 2.2, { level: 0.3, from: 400, to: 1500, q: 0.8 });
    crash(GUST - 0.02, 0.18);

    // 11: the kit drops out: the motif over C, the bass held, the picking soft.
    MOTIF_C.forEach(([s, note]) => glock(T(11, s), note, 0.22, 1.3, (rand() - 0.5) * 0.5));
    bass(T(11), 'C2', 8, 0.48); bass(T(11, 8), 'E2', 8, 0.42);
    picking(11, 0.13);

    // 12: the build: the glockenspiel running up in sixteenths, a rim roll, the wind and the riser rising.
    ['D5', 'F#5', 'A5', 'D6', 'E5', 'G5', 'B5', 'E6', 'F#5', 'A5', 'C6', 'F#6', 'G5', 'B5', 'D6', 'A6']
      .forEach((note, i) => glock(T(12, i), note, 0.1 + 0.012 * i, 0.9, i % 2 ? 0.35 : -0.35));
    for (let s = 0; s < 16; s += s < 8 ? 2 : 1) rim(T(12, s), 0.1 + 0.28 * (s / 16), (rand() - 0.5) * 0.4);
    bass(T(12), 'D2', 8, 0.5); bass(T(12, 8), 'A1', 8, 0.5);
    picking(12, 0.15, { to: 12 });
    riser(T(12), T(13), 0.3);

    // 13: the arrival: a crash and a boom, the page's chime for a record on glockenspiel and flute, ringing out.
    crash(T(13), 0.45);
    boom(T(13), 0.5);
    kick(T(13), 0.85);
    bass(T(13), 'G1', 8, 0.6); bass(T(13, 8), 'G1', 16, 0.45);
    RECORD.forEach((note, i) => {
      glock(T(13, i * 2), note, 0.3, 2.4, -0.4 + 0.2 * i);
      flute(T(13, i * 2), note, i === RECORD.length - 1 ? 12 : 2, 0.3);
    });
    flute(T(14, 6), 'D6', 4, 0.22);
    flute(T(14, 10), 'G5', 12, 0.24);
    for (const s of [0, 4, 8]) CHORDS.G.pick.forEach((note, i) => pluck(T(13, s) + i * 0.015, note, 0.13, -0.3 + i * 0.12, 1.4));
    for (const note of CHORDS.G.pick) pluck(T(14), note, 0.1, 0, 1.6);
    // 14: the last of it: the glockenspiel high and soft.
    ['G6', 'D6', 'B5', 'G5'].forEach((note, i) => glock(T(14, 4) + i * 0.15, note, 0.1, 2, 0.3 - i * 0.2));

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
