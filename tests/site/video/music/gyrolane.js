/* Gyrolane's theme: the composition and its synthesis, for the robot race's 30 s video.
 *
 * Runs in a page, as synth.js and skidway.js do, and answers to the same
 * calls: window.QUAR.render(30) renders it in an OfflineAudioContext (48 kHz,
 * stereo) and keeps the result for window.QUAR.readChunk(); window.QUAR.meta(30)
 * says where its bars, sections and hits fall. Everything is made here from
 * oscillators and noise computed in code; all randomness comes from seeded
 * generators.
 *
 * Robot funk: 120 beats a minute in 4/4 (a sixteenth is 0.125 s; a bar 2 s),
 * in C minor, so that the countdown is the game's own (its lights beep C5,
 * its green C6 with G6 above, GyroSounds in quar-gyrolane-sounds.js), and
 * home in C major. A lead that talks (saws through a mouth's formants, going
 * from one vowel to the next), a plucked clavinet in sixteenths, a bass that
 * slides, claps, a cowbell and a drum machine, gyros spinning up, and the four
 * robots' own words as the game says them, each in its own voice. Fifteen
 * bars:
 *
 *   1-2   the track is put down at 1 s; the gyros spin up; the four robots
 *         say a word each, one to a beat
 *   3-4   the lights: C5 at 4, 5 and 6 s; green at 7 s (C6), a roll of toms
 *   5     the race: the whole band and the riff
 *   6     over the top of the loop on the downbeat (10 s): a crash, the riff
 *         an octave up
 *   7     over their own road: the band stops for the jump (13 s) and lands
 *   8     the corkscrew: everything turns round the listener
 *   9     off the tower: a whistle falling, a landing (17.5 s)
 *   10    somebody falls over (18.5 s): the band winds down like a tape, a
 *         clatter, a dizzy word; and up again
 *   11-12 the tune, and the build
 *   13-15 the arrival on the downbeat (24 s, the end card), in C major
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
  const CHORDS = {
    Cm: { name: 'Cm7', root: 'C2', clav: ['C4', 'Eb4', 'Bb4'], pad: ['G3', 'Bb3', 'Eb4'] },
    Gsus: { name: 'Gsus4', root: 'G1', clav: ['C4', 'D4', 'G4'], pad: ['G3', 'C4', 'D4'] },
    F7: { name: 'F7', root: 'F1', clav: ['C4', 'Eb4', 'A4'], pad: ['A3', 'C4', 'Eb4'] },
    Ab: { name: 'Abmaj7', root: 'Ab1', clav: ['C4', 'Eb4', 'G4'], pad: ['Ab3', 'C4', 'G4'] },
    Bb: { name: 'Bb', root: 'Bb1', clav: ['D4', 'F4', 'Bb4'], pad: ['Bb3', 'D4', 'F4'] },
    G7: { name: 'G7', root: 'G1', clav: ['B3', 'F4', 'G4'], pad: ['G3', 'B3', 'F4'] },
    C: { name: 'C6/9', root: 'C2', clav: ['E4', 'A4', 'D5'], pad: ['G3', 'C4', 'E4'] },
  };
  const PROGRESSION = ['Cm', 'Cm', 'Gsus', 'Gsus', 'Cm', 'F7', 'Ab', 'Bb', 'Cm', 'Cm', 'F7', 'G7', 'C', 'C', 'C'];
  // The clavinet: which sixteenths it plays, and how hard; the rest are damped ticks.
  const CLAV = [0.9, 0, 0.25, 0.7, 0, 0.25, 0.8, 0, 0.3, 0, 0.75, 0.25, 0, 0.7, 0.25, 0.45];
  // The bass: [step, semitones above the root, sixteenths, slides from].
  const BASS_LINE = [[0, 0, 3], [3, 12, 1], [6, 10, 1], [7, 12, 1], [8, 0, 2], [11, 7, 1, 3], [12, 10, 2, 7], [14, 12, 1], [15, -2, 1]];
  // The lead: [step, note, sixteenths, vowel, vowel it goes to].
  const RIFF = [
    [[0, 'C4', 2, 'a'], [3, 'Eb4', 1, 'e'], [4, 'F4', 2, 'o', 'a'], [7, 'G4', 1, 'a'], [8, 'Bb4', 2, 'i'], [10, 'G4', 2, 'a', 'o'], [12, 'F4', 1, 'e'], [13, 'Eb4', 1, 'e'], [14, 'C4', 2, 'o', 'u']],
    [[0, 'C5', 4, 'u', 'a'], [4, 'Bb4', 2, 'a'], [6, 'A4', 2, 'e', 'i'], [8, 'C5', 2, 'a'], [10, 'Eb5', 2, 'i'], [12, 'D5', 1, 'e'], [13, 'C5', 1, 'a'], [14, 'A4', 2, 'o', 'u']],
  ];
  const TUNE = {
    8: [[0, 'D5', 3, 'a', 'i'], [3, 'C5', 1, 'e'], [4, 'Bb4', 2, 'o'], [6, 'F4', 2, 'a'], [8, 'Bb4', 2, 'a', 'i'], [10, 'C5', 2, 'e'], [12, 'D5', 2, 'i'], [14, 'F5', 2, 'i', 'a']],
    9: [[0, 'Eb5', 3, 'a'], [3, 'D5', 1, 'e'], [4, 'C5', 2, 'o', 'u']],
    11: [[0, 'C5', 2, 'a'], [2, 'A4', 1, 'e'], [3, 'C5', 1, 'e'], [4, 'Eb5', 2, 'i'], [6, 'C5', 2, 'a', 'o'], [8, 'A4', 2, 'a'], [10, 'C5', 1, 'e'], [11, 'D5', 1, 'e'], [12, 'Eb5', 4, 'i', 'a']],
    12: [[0, 'D5', 2, 'a'], [2, 'B4', 1, 'e'], [3, 'D5', 1, 'e'], [4, 'F5', 2, 'i'], [6, 'D5', 2, 'a', 'o'], [8, 'G5', 8, 'u', 'a']],
    13: [[0, 'E5', 3, 'a'], [3, 'D5', 1, 'e'], [4, 'C5', 2, 'o'], [6, 'G4', 2, 'a'], [8, 'C5', 2, 'e'], [10, 'E5', 2, 'i'], [12, 'G5', 8, 'a', 'i']],
  };
  const VOWELS = { a: [730, 1090, 2440], e: [530, 1840, 2480], i: [280, 2290, 3010], o: [570, 840, 2410], u: [310, 870, 2240] };
  // The robots, as the game has them: their voices, and their words (semitones from, to, seconds).
  const VOICES = [1, 0.55, 1.7, 1.15];
  const WORDS = {
    happy: [[0, 5, 0.07], [5, 12, 0.09], [12, 17, 0.13]],
    proud: [[0, 0, 0.09], [4, 4, 0.08], [7, 12, 0.2]],
    angry: [[-7, -9, 0.1], [-6, -12, 0.17]],
    dizzy: [[9, 2, 0.13], [7, -1, 0.14], [4, -5, 0.2]],
    scared: [[14, 17, 0.05], [13, 16, 0.05], [14, 18, 0.05], [12, 9, 0.09]],
    keen: [[0, 7, 0.08], [7, 7, 0.07]],
  };

  const SECTIONS = [
    { name: 'put down', from: 1, to: 2 },
    { name: 'lights', from: 3, to: 4 },
    { name: 'race', from: 5, to: 6 },
    { name: 'stunts', from: 7, to: 9 },
    { name: 'over you go', from: 10, to: 10 },
    { name: 'tune and build', from: 11, to: 12 },
    { name: 'arrival', from: 13, to: 15 },
  ];
  const HITS = [
    { time: 1, what: 'the track is put down' },
    { time: 2, what: 'the four robots say a word each, a beat apart' },
    { time: 4, what: 'the first light (C5)' },
    { time: 5, what: 'the second light' },
    { time: 6, what: 'the third light' },
    { time: 7, what: 'green (C6)' },
    { time: 8, what: 'the race: the whole band' },
    { time: 10, what: 'over the top of the loop: a crash, the riff an octave up' },
    { time: 13, what: 'the jump over their own road: the band stops, and lands at 13.5' },
    { time: 15, what: 'upside down in the corkscrew' },
    { time: 16.75, what: 'off the tower: a whistle falls, and lands at 17.5' },
    { time: 18.5, what: 'over it goes: the band winds down; a clatter' },
    { time: 20, what: 'the band back, the tune' },
    { time: 24, what: 'the arrival on the downbeat (the end card)' },
    { time: 29.92, what: 'silence' },
  ];

  function plan(version) {
    if (version !== 30) throw new Error('Gyrolane\'s theme has one length: 30 s');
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
    const rand = seeded(20261222);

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

    // ---- the bus: a small hard room, a sixteenth-and-a-half echo, gentle glue
    const bus = gain(1);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 8; comp.ratio.value = 2.4; comp.attack.value = 0.012; comp.release.value = 0.18;
    chain(bus, biquad('highpass', 30, 0.7), comp, ctx.destination);
    const ir = ctx.createBuffer(2, Math.round(1.6 * SR), SR);
    for (let ch = 0; ch < 2; ch++) {
      const r = seeded(5200 + ch * 17);
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / SR;
        lp += (1 - Math.exp(-2 * Math.PI * (3500 + 8000 * Math.exp(-t / 0.3)) / SR)) * ((r() * 2 - 1) - lp);
        d[i] = lp * Math.exp(-6.9 * t / 1.2) * Math.min(1, t / 0.004) * 0.3;
      }
    }
    const reverb = gain(1);
    const conv = ctx.createConvolver(); conv.normalize = true; conv.buffer = ir;
    chain(reverb, biquad('highpass', 320, 0.7), conv, gain(dB(-7)), bus);
    const echo = gain(1);
    const dl = ctx.createDelay(1); dl.delayTime.value = 3 * STEP;
    const dr = ctx.createDelay(1); dr.delayTime.value = 3 * STEP;
    const back = gain(0.34);
    const merge = ctx.createChannelMerger(2);
    chain(echo, biquad('highpass', 600, 0.7), biquad('lowpass', 4500, 0.6), dl);
    dl.connect(merge, 0, 0); dl.connect(dr); dr.connect(merge, 0, 1); dr.connect(back); back.connect(dl);
    chain(merge, gain(dB(-9)), bus);
    const out = (level, toRoom = 0, toEcho = 0) => {
      const g = gain(dB(level));
      g.connect(bus);
      if (toRoom) g.connect(gain(toRoom)).connect(reverb);
      if (toEcho) g.connect(gain(toEcho)).connect(echo);
      return g;
    };
    const LEAD = out(-4, 0.2, 0.16);
    const HIGH = out(-13, 0.3, 0.3);
    const CLAVI = out(-10, 0.16, 0.05);
    const BASS = out(-6);
    const PAD = out(-20, 0.6);
    const KIT = out(-6, 0.05);
    const CLAP = out(-9, 0.28);
    const BRIGHT = out(-14, 0.35);
    const BOTS = out(-10, 0.22, 0.2);
    const BEEP = out(-9, 0.3);
    const FX = out(-11, 0.3);

    // ---- the lead talks: two saws and a square through a mouth, its formants going from one vowel to the next
    function talk(t, note, sixteenths, from, to = from, vel = 0.5, bus = LEAD, pan = 0) {
      const f = hz(note), len = sixteenths * STEP;
      const source = gain(1);
      for (const [type, cents, level] of [['sawtooth', -8, 0.45], ['sawtooth', 8, 0.45], ['square', 0, 0.3]]) {
        const o = osc(type, f, t, t + len + 0.2, cents);
        // It scoops up to the note, as a mouth on a tube does.
        o.frequency.setValueAtTime(f * 0.94, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.035);
        chain(o, gain(level), source);
      }
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.012);
      g.gain.setValueAtTime(vel * 0.9, t + Math.max(0.03, len - 0.04)); g.gain.setTargetAtTime(0, t + Math.max(0.03, len - 0.04), 0.022);
      VOWELS[from].forEach((hz0, i) => {
        const bp = biquad('bandpass', hz0, [7, 9, 10][i]);
        bp.frequency.setValueAtTime(hz0, t); bp.frequency.exponentialRampToValueAtTime(VOWELS[to][i], t + Math.max(0.05, len * 0.8));
        chain(source, bp, gain([1.5, 1.1, 0.55][i]), g);
      });
      chain(source, biquad('lowpass', 420, 0.7), gain(0.32), g);
      chain(g, panner(pan), bus);
    }

    // ---- the clavinet: a pulse plucked and damped; at 0.3 and under, only the tick of a string held
    function clav(t, notes, vel, pan) {
      const damped = vel <= 0.3;
      for (const note of notes) {
        const f = hz(note);
        const g = swell(t, vel * (damped ? 0.5 : 0.34), 0.002, damped ? 0.018 : 0.075);
        const bp = biquad('bandpass', damped ? 1500 : 2300, 0.8);
        bp.frequency.setValueAtTime(3400, t); bp.frequency.setTargetAtTime(1200, t, 0.05);
        const sum = gain(1);
        chain(osc('square', f, t, t + 0.6, -4), gain(0.6), sum);
        chain(osc('sawtooth', f * 2, t, t + 0.6, 5), gain(0.35), sum);
        chain(sum, bp, g, panner(pan), CLAVI);
      }
    }

    // ---- the bass: a square and a sine, its filter quacking, sliding where it is told
    function bass(t, m, sixteenths, vel, slide = null, ring = 0) {
      const f = 440 * 2 ** ((m - 69) / 12), len = sixteenths * STEP;
      const end = t + len + (ring ? ring * 7 : 0.2);
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.005); g.gain.setTargetAtTime(vel * 0.7, t + 0.005, 0.08);
      g.gain.setTargetAtTime(0, ring ? t + 0.3 : t + len - 0.03, ring || 0.02);
      const lp = biquad('lowpass', 500, 5);
      lp.frequency.setValueAtTime(260, t); lp.frequency.exponentialRampToValueAtTime(1500, t + 0.05); lp.frequency.setTargetAtTime(300, t + 0.05, 0.07);
      for (const [type, ratio, level, node] of [['sawtooth', 1, 0.5, lp], ['square', 1, 0.3, lp], ['sine', 1, 0.75, g]]) {
        const o = osc(type, f * ratio, t, end);
        if (slide !== null) { o.frequency.setValueAtTime(f * ratio * 2 ** (slide / 12), t); o.frequency.exponentialRampToValueAtTime(f * ratio, t + 0.07); }
        chain(o, gain(level), node);
      }
      chain(lp, g, BASS);
    }

    function pad(t0, t1, notes, vel) {
      for (const note of notes) for (const cents of [-7, 7]) {
        const g = gain(0);
        g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vel, t0 + 0.5); g.gain.setValueAtTime(vel, t1); g.gain.setTargetAtTime(0, t1, 0.3);
        chain(osc('sawtooth', hz(note), t0, t1 + 2, cents), biquad('lowpass', 1300, 0.6), g, panner(cents < 0 ? -0.5 : 0.5), PAD);
      }
    }

    // ---- a robot says a word, as the game has them say it
    function say(t, n, word, vel = 0.4, pan = 0, stretch = 1) {
      const voice = 523.25 * VOICES[n];
      const mouth = biquad('bandpass', Math.min(3200, voice * 2.6), 1.3);
      chain(mouth, panner(pan), BOTS);
      let at = t;
      for (const [from, to, seconds] of WORDS[word]) {
        const long = seconds * stretch;
        const o = osc('square', voice, at, at + long + 0.03);
        o.frequency.setValueAtTime(voice * 2 ** (from / 12), at); o.frequency.exponentialRampToValueAtTime(voice * 2 ** (to / 12), at + long);
        chain(o, swell(at, vel, long * 0.2, long * 0.22, long * 0.45), mouth);
        at += long * 0.88;
      }
    }

    // ---- a gyro spinning up (or down): a whine and its third, and a shimmer turning with it
    function gyro(t0, t1, f0, f1, vel, pan = 0) {
      const g = gain(0);
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vel, t0 + (t1 - t0) * 0.6); g.gain.setValueAtTime(vel, t1 - 0.08); g.gain.linearRampToValueAtTime(0, t1);
      const lp = biquad('lowpass', 900, 1.2);
      lp.frequency.setValueAtTime(f0 * 5, t0); lp.frequency.exponentialRampToValueAtTime(Math.max(300, f1 * 5), t1);
      const am = gain(0.75);
      const wob = osc('sine', 7, t0, t1 + 0.05); wob.frequency.linearRampToValueAtTime(26, t1);
      chain(wob, gain(0.25), am.gain);
      for (const [type, ratio, level] of [['triangle', 1, 0.8], ['sawtooth', 3.01, 0.16]]) {
        const o = osc(type, f0 * ratio, t0, t1 + 0.05);
        o.frequency.setValueAtTime(f0 * ratio, t0); o.frequency.exponentialRampToValueAtTime(f1 * ratio, t1);
        chain(o, gain(level), lp);
      }
      chain(lp, am, g, panner(pan), FX);
    }

    function beep(t, note, seconds, vel) {
      for (const [ratio, level, type] of [[1, 1, 'sine'], [1.5, 0.3, 'triangle'], [2, 0.18, 'sine']]) chain(osc(type, hz(note) * ratio, t, t + seconds + 0.4), swell(t, vel * level, 0.005, 0.05, seconds * 0.7), BEEP);
    }

    // ---- the kit: a drum machine's
    function kick(t, vel) {
      const o = osc('sine', 150, t, t + 0.8);
      o.frequency.setValueAtTime(170, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.07);
      chain(o, swell(t, vel, 0.001, 0.13, 0.03), KIT);
      noiseAt(t, 0.02, biquad('highpass', 2500, 0.7), swell(t, vel * 0.3, 0.001, 0.003), KIT);
    }
    function clap(t, vel) {
      for (const [late, level] of [[0, 0.6], [0.011, 0.6], [0.022, 0.7], [0.034, 1]]) noiseAt(t + late, 0.4, biquad('bandpass', 1500, 1.1), swell(t + late, vel * level, 0.001, late === 0.034 ? 0.07 : 0.006), CLAP);
    }
    function snare(t, vel, pan = 0) {
      const o = osc('triangle', 220, t, t + 0.3);
      o.frequency.setValueAtTime(250, t); o.frequency.exponentialRampToValueAtTime(175, t + 0.05);
      chain(o, swell(t, vel * 0.5, 0.001, 0.035), panner(pan), KIT);
      noiseAt(t, 0.3, biquad('highpass', 1800, 0.8), swell(t, vel * 0.6, 0.001, 0.05), panner(pan), KIT);
    }
    function hat(t, vel, open = false) {
      noiseAt(t, open ? 0.4 : 0.12, biquad('highpass', 8200, 0.8), swell(t, vel, 0.001, open ? 0.1 : 0.016), panner(0.25), KIT);
    }
    function cowbell(t, vel) {
      const bp = biquad('bandpass', 880, 1.4);
      for (const f of [562, 845]) chain(osc('square', f, t, t + 0.5), gain(0.4), bp);
      chain(bp, swell(t, vel, 0.001, 0.055), panner(-0.35), KIT);
    }
    function tom(t, f, vel, pan) {
      const o = osc('sine', f, t, t + 0.7);
      o.frequency.setValueAtTime(f * 1.5, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.07);
      chain(o, swell(t, vel, 0.001, 0.11, 0.02), panner(pan), KIT);
    }
    function crash(t, vel) { noiseAt(t, 3.4, biquad('highpass', 4200, 0.7), biquad('lowpass', 13000, 0.5), swell(t, vel, 0.002, 0.7), BRIGHT); }
    function boom(t, vel) {
      const o = osc('sine', 60, t, t + 2.6);
      o.frequency.setValueAtTime(78, t); o.frequency.exponentialRampToValueAtTime(36, t + 0.7);
      chain(o, swell(t, vel, 0.002, 0.4, 0.03), BASS);
    }
    function sweep(t0, t1, f0, f1, vel, Q = 1.6, shape = 'rise') {
      const bp = biquad('bandpass', f0, Q);
      bp.frequency.setValueAtTime(f0, t0); bp.frequency.exponentialRampToValueAtTime(f1, t1);
      const g = gain(0);
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vel, shape === 'rise' ? t1 - 0.01 : t0 + (t1 - t0) * 0.25); g.gain.linearRampToValueAtTime(0, t1);
      noiseAt(t0, t1 - t0 + 0.05, bp, g, BRIGHT);
    }
    /** A plate or an arm knocking on the floor. */
    function clatter(t, vel, pan) {
      for (const [f, level] of [[310, 1], [523, 0.6], [1190, 0.4], [1870, 0.25]]) chain(osc('triangle', f * (0.94 + rand() * 0.12), t, t + 0.4), swell(t, vel * level * 0.5, 0.001, 0.03), panner(pan), FX);
      noiseAt(t, 0.1, biquad('bandpass', 2600, 0.9), swell(t, vel * 0.8, 0.001, 0.014), panner(pan), FX);
    }

    // ------------------------------------------------------------------ the arrangement
    const chordOf = (bar) => CHORDS[PROGRESSION[bar - 1]];
    const rootOf = (bar) => midi(chordOf(bar).root);
    const sing = (bar, line, vel = 0.5) => line.forEach(([step, note, len, from, to]) => talk(T(bar, step), note, len, from, to ?? from, vel));
    const sparkle = (bar, line, vel = 0.24) => line.forEach(([step, note, len, from, to]) => talk(T(bar, step), raise(note, 12), len, from, to ?? from, vel, HIGH, 0.25));
    /** The band for a bar, or for its sixteenths from `from` up to `to`. */
    function band(bar, { from = 0, to = 16, vel = 1, bell = true } = {}) {
      const chord = chordOf(bar);
      const root = rootOf(bar);
      for (const [step, up, len, slide] of BASS_LINE) if (step >= from && step < to) bass(T(bar, step), root + up, len, (step % 8 ? 0.5 : 0.62) * vel, slide === undefined ? null : slide - up);
      CLAV.forEach((v, step) => { if (v && step >= from && step < to) clav(T(bar, step), v > 0.3 ? chord.clav : [chord.clav[0]], v * vel, step % 4 < 2 ? 0.4 : 0.28); });
      for (const step of [0, 6, 8, 10]) if (step >= from && step < to) kick(T(bar, step), (step % 8 ? 0.7 : 0.95) * vel);
      for (const step of [4, 12]) if (step >= from && step < to) { clap(T(bar, step), 0.62 * vel); snare(T(bar, step), 0.3 * vel); }
      for (let step = from; step < to; step += 1) hat(T(bar, step), (step % 4 === 2 ? 0.2 : step % 2 ? 0.07 : 0.13) * vel, step === 14);
      if (bell) for (const step of [0, 3, 6, 10, 12]) if (step >= from && step < to) cowbell(T(bar, step), 0.17 * vel);
    }

    // 1-2: the gyros spin up; the track put down on 1 s; a word from each robot, a beat apart.
    pad(T(1), T(5), CHORDS.Cm.pad, 0.07);
    gyro(T(1), T(3), 60, 330, 0.4, -0.2);
    gyro(T(1, 4), T(3), 70, 420, 0.28, 0.3);
    sweep(T(1), T(1, 8), 300, 5000, 0.2);
    boom(T(1, 8), 0.75);
    crash(T(1, 8), 0.24);
    [0, 0.05, 0.11].forEach((late, i) => clatter(T(1, 8) + late, 0.4 - i * 0.12, (i - 1) * 0.4));
    bass(T(1, 8), rootOf(1), 3, 0.5); bass(T(1, 14), rootOf(1) + 10, 1, 0.4); bass(T(1, 15), rootOf(1) + 12, 1, 0.45);
    band(2, { vel: 0.72, bell: false });
    ['keen', 'angry', 'happy', 'keen'].forEach((word, n) => say(T(2, n * 4), n, word, 0.5, [-0.1, -0.45, 0.45, 0.15][n]));

    // 3-4: the lights over a held G, the clavinet ticking, a scared word before the last; green, and the toms.
    for (let bar = 3; bar <= 4; bar += 1) {
      for (const step of [0, 8]) kick(T(bar, step), 0.8);
      for (let step = 0; step < 16; step += 2) bass(T(bar, step), midi('G1') + (step % 8 === 6 ? 10 : 0), 1, 0.44);
      for (let step = 2; step < 16; step += 4) hat(T(bar, step), 0.18);
      for (let step = 0; step < 16; step += 1) if (T(bar, step) < T(4, 8)) clav(T(bar, step), ['C4'], step % 4 === 3 ? 0.3 : 0.16, step % 2 ? 0.35 : -0.35);
    }
    beep(T(3), 'C5', 0.18, 0.55);
    beep(T(3, 8), 'C5', 0.18, 0.55);
    beep(T(4), 'C5', 0.18, 0.55);
    beep(T(4, 8), 'C6', 0.45, 0.65);
    say(T(3, 5), 2, 'scared', 0.34, 0.45);
    say(T(4, 4), 1, 'angry', 0.4, -0.45);
    crash(T(4, 8), 0.42);
    gyro(T(4, 8), T(5, 2), 180, 620, 0.5, -0.35);
    gyro(T(4, 8), T(5, 2), 140, 520, 0.4, 0.35);
    [[9, 220], [10, 220], [11, 175], [12, 175], [13, 140], [14, 110], [15, 110]].forEach(([step, f], i) => tom(T(4, step), f, 0.4 + i * 0.06, 0.4 - i * 0.13));

    // 5: the race. 6: over the top of the loop.
    crash(T(5), 0.42);
    band(5);
    sing(5, RIFF[0]);
    sweep(T(5, 8), T(6), 400, 7000, 0.34);
    gyro(T(5, 8), T(6), 300, 900, 0.3, 0);
    crash(T(6), 0.55);
    boom(T(6), 0.6);
    band(6);
    sing(6, RIFF[1]);
    sparkle(6, RIFF[1]);
    say(T(6, 13), 0, 'happy', 0.42, -0.2);

    // 7: over their own road. Hits, then nothing but air (13 s), and down on 13.5.
    for (const step of [0, 3, 6]) { bass(T(7, step), rootOf(7), 1, 0.62); clav(T(7, step), chordOf(7).clav, 0.95, 0); kick(T(7, step), 0.9); talk(T(7, step), ['C5', 'Eb5', 'G5'][step / 3], 2, 'a', 'e', 0.45); }
    clap(T(7, 6), 0.5);
    sweep(T(7, 7), T(7, 12), 900, 3800, 0.6, 1, 'pass');
    gyro(T(7, 7), T(7, 12), 420, 760, 0.42, 0);
    say(T(7, 9), 2, 'scared', 0.36, 0.4);
    kick(T(7, 12), 1); boom(T(7, 12), 0.4); clap(T(7, 12), 0.6); crash(T(7, 12), 0.25);
    bass(T(7, 12), rootOf(7), 2, 0.62); bass(T(7, 14), rootOf(7) + 12, 1, 0.5); bass(T(7, 15), rootOf(7) + 14, 1, 0.5);
    snare(T(7, 14), 0.4); snare(T(7, 15), 0.5);

    // 8: the corkscrew: the tune, and a gyro that goes right round the listener.
    band(8);
    sing(8, TUNE[8]);
    {
      const turnRound = panner(0);
      const steps = 48;
      for (let i = 0; i <= steps; i += 1) turnRound.pan.setValueAtTime(Math.sin((i / steps) * Math.PI * 4) * 0.95, T(8) + (i / steps) * 2);
      const g = gain(0);
      g.gain.setValueAtTime(0, T(8)); g.gain.linearRampToValueAtTime(0.34, T(8, 8)); g.gain.linearRampToValueAtTime(0, T(9));
      const bp = biquad('bandpass', 700, 4);
      const o = osc('sawtooth', 233, T(8), T(9)); const o2 = osc('sawtooth', 235.5, T(8), T(9));
      for (const one of [o, o2]) { one.frequency.setValueAtTime(233, T(8)); one.frequency.exponentialRampToValueAtTime(699, T(8, 8)); one.frequency.exponentialRampToValueAtTime(233, T(9)); chain(one, gain(0.5), bp); }
      bp.frequency.setValueAtTime(500, T(8)); bp.frequency.exponentialRampToValueAtTime(3600, T(8, 8)); bp.frequency.exponentialRampToValueAtTime(500, T(9));
      chain(bp, g, turnRound, FX);
    }

    // 9: up the tower and off it (16.75 s): a whistle falls, and a landing on 17.5.
    band(9, { to: 6 });
    sing(9, TUNE[9]);
    {
      const [t0, t1] = [T(9, 6), T(9, 12)];
      for (const [type, level] of [['sine', 0.5], ['triangle', 0.18]]) {
        const o = osc(type, 1900, t0, t1 + 0.02);
        o.frequency.setValueAtTime(1500, t0); o.frequency.linearRampToValueAtTime(1960, t0 + 0.12); o.frequency.exponentialRampToValueAtTime(330, t1);
        const vib = osc('sine', 9, t0, t1); chain(vib, gain(26), o.frequency);
        const g = gain(0); g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(level, t0 + 0.05); g.gain.setValueAtTime(level, t1 - 0.05); g.gain.linearRampToValueAtTime(0, t1);
        chain(o, g, FX);
      }
      sweep(t0, t1, 3000, 500, 0.4, 1, 'pass');
      boom(t1, 0.75); kick(t1, 1); crash(t1, 0.4); clap(t1, 0.6);
      say(t1 + 0.12, 0, 'proud', 0.5, -0.1);
      bass(t1, rootOf(9), 3, 0.62); bass(T(9, 15), rootOf(9) - 2, 1, 0.5);
    }

    // 10: somebody goes over (18.5 s): the band winds down like a tape, a clatter, a dizzy word; up again.
    band(10, { to: 4 });
    [['C4', 0], ['Eb4', 2]].forEach(([note, step]) => talk(T(10, step), note, 2, 'a', 'o', 0.42));
    {
      const t0 = T(10, 4);
      for (const [f, level] of [[hz('C3'), 0.4], [hz('G3'), 0.24], [hz('Eb4'), 0.2]]) {
        const o = osc('sawtooth', f, t0, t0 + 0.6);
        o.frequency.setValueAtTime(f, t0); o.frequency.exponentialRampToValueAtTime(f * 0.16, t0 + 0.5);
        const lp = biquad('lowpass', 2400, 0.8); lp.frequency.setValueAtTime(2400, t0); lp.frequency.exponentialRampToValueAtTime(160, t0 + 0.5);
        chain(o, lp, swell(t0, level, 0.004, 0.09, 0.34), FX);
      }
      [[0.1, 0.9, -0.3], [0.26, 0.7, 0.2], [0.37, 0.55, -0.1], [0.5, 0.42, 0.35], [0.57, 0.3, 0.1], [0.62, 0.2, 0.3]].forEach(([late, vel, pan]) => clatter(t0 + late, vel, pan));
      boom(t0 + 0.1, 0.35);
    }
    say(T(10, 9), 1, 'dizzy', 0.55, 0.1, 1.15);
    gyro(T(10, 12), T(11), 90, 480, 0.42, 0.1);
    say(T(10, 14), 1, 'keen', 0.45, 0.1);
    for (const [i, step] of [14, 15].entries()) snare(T(10, step), 0.35 + i * 0.15);

    // 11-12: the tune, and the build.
    crash(T(11), 0.4);
    band(11);
    sing(11, TUNE[11]);
    sparkle(11, TUNE[11], 0.16);
    band(12, { bell: false });
    sing(12, TUNE[12]);
    for (let step = 8; step < 16; step += 1) snare(T(12, step), 0.18 + 0.05 * (step - 8), (rand() - 0.5) * 0.4);
    sweep(T(12), T(13), 400, 8000, 0.4);
    gyro(T(12, 8), T(13), 200, 800, 0.36, 0);

    // 13-15: home, in C major; each robot a word; the gyros wind down.
    crash(T(13), 0.6);
    boom(T(13), 0.7);
    kick(T(13), 1);
    clap(T(13), 0.55);
    bass(T(13), rootOf(13), 24, 0.7, null, 0.9);
    pad(T(13), T(15, 6), ['C4', 'E4', 'G4', 'D5'], 0.08);
    sing(13, TUNE[13], 0.52);
    sparkle(13, TUNE[13], 0.22);
    for (const step of [0, 3, 6, 10]) clav(T(13, step), chordOf(13).clav, 0.8, 0.3);
    for (const step of [4, 8, 12]) { kick(T(13, step), 0.6); cowbell(T(13, step), 0.12); }
    clap(T(13, 12), 0.45);
    ['proud', 'keen', 'happy', 'keen'].forEach((word, i) => say(T(14, 4 + i * 2), [1, 3, 2, 0][i], word, 0.3, [-0.45, 0.2, 0.5, -0.1][i]));
    clav(T(14, 14), ['C4', 'E4', 'G4', 'C5'], 0.9, 0);
    bass(T(14, 14), rootOf(13), 2, 0.6, null, 0.5);
    kick(T(14, 14), 0.8);
    say(T(15), 0, 'proud', 0.4, 0);
    gyro(T(14, 8), T(15, 12), 480, 70, 0.16, 0);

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
