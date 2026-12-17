/* QUAR Engine theme: the composition and its synthesis.
 *
 * Runs in a page. window.QUAR.render(version, options) renders the 60 s or the 30 s
 * arrangement in an OfflineAudioContext (48 kHz, stereo) and keeps the result for
 * window.QUAR.readChunk(). Everything is made here from oscillators, noise and
 * buffers computed in code; all randomness comes from seeded generators.
 *
 * 96 beats a minute in 4/4: a sixteenth is 0.15625 s (7500 frames), a bar 2.5 s
 * (120000 frames). Every note starts on a whole frame of that grid.
 */
(function () {
  'use strict';

  const SR = 48000;
  const BPM = 96;
  const STEP = 60 / BPM / 4;            // a sixteenth note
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
  function hashString(s) {              // FNV-1a, so a buffer's noise never depends on render order
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  function midi(name) {
    const m = /^([A-G])(#|b)?(-?\d)$/.exec(name);
    if (!m) throw new Error('Not a note: ' + name);
    return 12 * (Number(m[3]) + 1) + PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  }
  const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const dB = (d) => Math.pow(10, d / 20);

  // ------------------------------------------------------------------ harmony
  // D major. Upper voices barely move (F#, A and E are common to every chord);
  // the bass line D, B, G, A carries the harmony underneath.
  const CHORDS = {
    D:   { name: 'Dmaj9',      bass: 'D2',  root: 'D3',  pad: ['F#3', 'A3', 'C#4', 'E4', 'A4'], arp: ['D4', 'F#4', 'A4', 'C#5', 'E5'] },
    Bm:  { name: 'Bm11',       bass: 'B1',  root: 'B2',  pad: ['F#3', 'A3', 'D4', 'E4', 'A4'],  arp: ['B3', 'D4', 'F#4', 'A4', 'E5'] },
    G:   { name: 'Gmaj9(#11)', bass: 'G1',  root: 'G2',  pad: ['F#3', 'B3', 'C#4', 'E4', 'A4'], arp: ['B3', 'D4', 'F#4', 'A4', 'C#5'] },
    A:   { name: 'A6sus4',     bass: 'A1',  root: 'A2',  pad: ['F#3', 'A3', 'D4', 'E4', 'A4'],  arp: ['A3', 'D4', 'E4', 'F#4', 'B4'] },
    Fsm: { name: 'F#m7',       bass: 'F#1', root: 'F#2', pad: ['F#3', 'A3', 'C#4', 'E4', 'A4'], arp: ['A3', 'C#4', 'F#4', 'A4', 'E5'] },
    A9:  { name: 'A9sus4',     bass: 'A1',  root: 'A2',  pad: ['G3', 'B3', 'D4', 'E4', 'A4'],   arp: ['A3', 'D4', 'E4', 'G4', 'B4'] },
  };

  // ------------------------------------------------------------------ melodies
  // [bar offset, step, note, length in steps, velocity]
  // The theme: a rising 3+3+2 motto (5, 1, 2, 3 of the key) answered by a falling line.
  const THEME = [
    [0, 0, 'A4', 3, 0.80], [0, 3, 'D5', 3, 0.78], [0, 6, 'E5', 2, 0.74], [0, 8, 'F#5', 8, 0.86],
    [1, 6, 'E5', 2, 0.72], [1, 8, 'D5', 4, 0.78], [1, 12, 'B4', 4, 0.70],
    [2, 0, 'A4', 3, 0.80], [2, 3, 'D5', 3, 0.78], [2, 6, 'E5', 2, 0.76], [2, 8, 'A5', 8, 0.90],
    [3, 6, 'F#5', 2, 0.74], [3, 8, 'E5', 8, 0.80],
  ];
  // The same motto over G, A, F#m7, Bm11: the lift.
  const THEME_LIFT = [
    [0, 0, 'A4', 3, 0.82], [0, 3, 'D5', 3, 0.80], [0, 6, 'E5', 2, 0.76], [0, 8, 'F#5', 8, 0.88],
    [1, 6, 'E5', 2, 0.74], [1, 8, 'D5', 4, 0.80], [1, 12, 'E5', 4, 0.78],
    [2, 0, 'A4', 3, 0.82], [2, 3, 'C#5', 3, 0.80], [2, 6, 'E5', 2, 0.78], [2, 8, 'A5', 8, 0.92],
    [3, 6, 'F#5', 2, 0.76], [3, 8, 'E5', 4, 0.80], [3, 12, 'D5', 12, 0.76],
  ];
  // Counter-melodies, low and slow, moving while the theme holds.
  const COUNTER = [            // over D, Bm, G, A: down a scale and back up, to F# at the arrival
    [0, 0, 'F#4', 10, 0.70], [0, 10, 'E4', 6, 0.66],
    [1, 0, 'D4', 8, 0.68], [1, 8, 'C#4', 8, 0.66],
    [2, 0, 'B3', 10, 0.68], [2, 10, 'C#4', 6, 0.66],
    [3, 0, 'D4', 8, 0.68], [3, 8, 'E4', 8, 0.70],
  ];
  const COUNTER_LIFT = [       // over G, A, F#m7, Bm11, into G
    [0, 0, 'B3', 8, 0.68], [0, 8, 'C#4', 4, 0.64], [0, 12, 'D4', 4, 0.66],
    [1, 0, 'E4', 10, 0.70], [1, 10, 'D4', 6, 0.66],
    [2, 0, 'C#4', 8, 0.68], [2, 8, 'E4', 8, 0.70],
    [3, 0, 'D4', 8, 0.68], [3, 8, 'C#4', 8, 0.66],
    [4, 0, 'B3', 16, 0.56],
  ];
  // The glass motif, in each version's own bars: [bar, step, note, velocity]
  const GLASS = {
    60: [
      [1, 4, 'F#6', 0.55], [1, 7, 'E6', 0.45], [1, 10, 'A5', 0.50],
      [2, 4, 'F#6', 0.50], [2, 7, 'E6', 0.42], [2, 10, 'D6', 0.46],
      [3, 4, 'A6', 0.45], [3, 7, 'F#6', 0.42], [3, 10, 'C#6', 0.50],
      [4, 4, 'E6', 0.48], [4, 7, 'D6', 0.42], [4, 10, 'A5', 0.46],
      [9, 0, 'F#6', 0.34], [10, 0, 'E6', 0.30], [11, 0, 'C#6', 0.34], [12, 0, 'E6', 0.30],
      [17, 8, 'F#6', 0.30], [19, 8, 'A6', 0.28],
      [21, 4, 'A6', 0.42], [21, 7, 'F#6', 0.40], [21, 10, 'C#6', 0.46],
      [22, 8, 'A5', 0.52], [22, 11, 'D6', 0.58], [22, 14, 'E6', 0.64],
      [23, 0, 'F#6', 0.80], [23, 0, 'D6', 0.46],
    ],
    30: [
      [1, 4, 'A6', 0.45], [1, 7, 'F#6', 0.42], [1, 10, 'C#6', 0.50],
      [2, 4, 'E6', 0.48], [2, 7, 'D6', 0.42], [2, 10, 'A5', 0.46],
      [5, 0, 'C#6', 0.32], [6, 0, 'E6', 0.30],
      [9, 8, 'A6', 0.28],
      [10, 8, 'A5', 0.52], [10, 11, 'D6', 0.58], [10, 14, 'E6', 0.64],
      [11, 0, 'F#6', 0.80], [11, 0, 'D6', 0.46],
    ],
  };
  const ARP_ORDER = [0, 2, 4, 1, 3, 2, 4, 1];
  const ARP_VEL16 = [1.0, 0.55, 0.76, 0.50, 0.86, 0.55, 0.72, 0.50, 0.95, 0.55, 0.76, 0.50, 0.86, 0.55, 0.72, 0.52];
  const ARP_VEL8 = [1.0, 0.62, 0.80, 0.60, 0.90, 0.62, 0.78, 0.60];
  const SHAKER_VEL = [0.40, 0.22, 0.62, 0.26];

  // ------------------------------------------------------------------ the arrangements
  function buildPlan(version) {
    const v60 = version === 60;
    const S = v60
      ? { intro: [1, 4], pulseA: [5, 8], pulseB: [9, 12], fullA: [13, 16], fullB: [17, 20], breakdown: [21, 22], arrival: [23, 24] }
      : { intro: [1, 2], pulseA: [3, 4], pulseB: [5, 6], fullA: [7, 10], fullB: null, breakdown: null, arrival: [11, 12] };
    const bars = v60 ? 24 : 12;
    const seconds = bars * 16 * STEP;
    const chords = v60
      ? ['D', 'Bm', 'G', 'A', 'D', 'Bm', 'G', 'A', 'D', 'Bm', 'G', 'A', 'D', 'Bm', 'G', 'A', 'G', 'A', 'Fsm', 'Bm', 'G', 'A9', 'D', 'D']
      : ['G', 'A', 'D', 'Bm', 'G', 'A', 'D', 'Bm', 'G', 'A', 'D', 'D'];
    const role = (bar) => {
      for (const k of Object.keys(S)) if (S[k] && bar >= S[k][0] && bar <= S[k][1]) return k;
      return null;
    };
    const A = S.arrival[0];            // the bar of the arrival
    const pre = A - 1;                 // the bar before it
    const preDrop = !S.breakdown;      // the 30 s version builds into the arrival within its last full bar
    const last = (sec, bar) => S[sec] && bar === S[sec][1];
    const rv = seeded(version * 7919 + 13);
    const human = (v) => v * (1 + 0.05 * (rv() * 2 - 1));

    const ev = { kick: [], hats: [], shaker: [], arp: [], lead: [], counter: [], glass: [], risers: [], crashes: [], impact: T(A) };

    for (let bar = 1; bar <= bars; bar++) {
      const r = role(bar);
      // kick
      const k = (step, vel) => ev.kick.push({ t: T(bar, step), vel });
      if (r === 'pulseA') { k(0, 0.86); k(8, 0.72); if (last('pulseA', bar)) k(14, 0.42); }
      if (r === 'pulseB') {
        k(0, 0.90); k(4, 0.66); k(8, 0.82);
        if (last('pulseB', bar)) k(14, 0.50); else k(12, 0.66);
      }
      if (r === 'fullA' || r === 'fullB') {
        if (preDrop && bar === pre) { k(0, 0.95); k(4, 0.70); k(8, 0.86); }
        else {
          k(0, bar === S[r][0] ? 1.0 : 0.94); k(4, 0.70); k(8, 0.86); k(12, 0.70);
          if (r === 'fullA' && last('fullA', bar) && S.fullB) k(14, 0.46);
        }
      }
      // closed hats
      const h = (step, vel) => ev.hats.push({ t: T(bar, step), vel: human(vel) });
      if (r === 'pulseB') for (const s of [2, 6, 10, 14]) h(s, s === 2 || s === 10 ? 0.56 : 0.48);
      if (r === 'fullA') {
        if (preDrop && bar === pre) {
          h(2, 0.62); h(6, 0.62);
          for (let s = 8; s <= 13; s++) h(s, 0.16 + 0.5 * Math.pow((s - 8) / 5, 1.4));
        } else { for (const s of [2, 6, 10, 14]) h(s, 0.62); h(7, 0.20); h(15, 0.22); }
      }
      if (r === 'fullB') {
        for (const s of [2, 6, 10, 14]) h(s, 0.64);
        for (const s of [1, 3, 5, 7, 9, 11, 13, 15]) h(s, s % 4 === 3 ? 0.22 : 0.15);
      }
      if (r === 'breakdown' && last('breakdown', bar)) for (let s = 0; s <= 13; s++) h(s, 0.05 + 0.48 * Math.pow(s / 13, 1.6));
      // shaker, from two bars before the full section (one in the short version)
      const shakerFrom = S.fullA[0] - (v60 ? 2 : 1);
      if (bar >= shakerFrom && (r === 'pulseB' || r === 'fullA' || r === 'fullB')) {
        const scale = bar < S.fullA[0] ? 0.65 : 1;
        for (let s = 0; s < 16; s++) {
          if (preDrop && bar === pre && s > 7) break;
          ev.shaker.push({ t: T(bar, s), vel: human(SHAKER_VEL[s % 4] * scale), pan: s % 2 ? -0.32 : -0.22 });
        }
      }
      // the arpeggio
      const set = CHORDS[chords[bar - 1]].arp.map(midi);
      const arp = (step, i, vel) => {
        const idx = ARP_ORDER[i % 8];
        ev.arp.push({ t: T(bar, step), note: set[idx], vel: human(vel), pan: (idx - 2) * 0.13, kind: 'arp', variant: Math.floor(rv() * 3) });
      };
      if (r === 'pulseA') for (let i = 0; i < 8; i++) arp(2 * i, i, ARP_VEL8[i] * 0.9);
      if (r === 'pulseB' || r === 'fullA' || r === 'fullB' || r === 'breakdown') {
        for (let s = 0; s < 16; s++) {
          if (preDrop && bar === pre && s > 13) break;
          let vel = ARP_VEL16[s];
          if (r === 'breakdown') vel *= 0.72 + 0.28 * ((bar - S.breakdown[0]) * 16 + s) / 31;
          arp(s, s, vel);
        }
      }
    }
    // the strum at the arrival: Dmaj9 upwards over two octaves, 35 ms apart
    ['D4', 'F#4', 'A4', 'C#5', 'E5', 'F#5', 'A5'].forEach((n, i) => {
      ev.arp.push({ t: T(A) + i * 1680 / SR, note: midi(n), vel: 0.95 - i * 0.05, pan: -0.36 + i * 0.12, kind: 'strum', variant: i % 3 });
    });

    // melodies
    const place = (list, bar0, into) => {
      for (const [b, s, n, len, vel] of list) into.push({ t: T(bar0 + b, s), dur: len * STEP, note: midi(n), vel });
    };
    place(THEME, S.fullA[0], ev.lead);
    if (S.fullB) place(THEME_LIFT, S.fullB[0], ev.lead);
    if (S.breakdown) ev.lead.push({ t: T(S.breakdown[1], 8), dur: 8 * STEP, note: midi('E5'), vel: 0.62, swell: true });
    ev.lead.push({ t: T(A), dur: 6 * 16 * STEP, note: midi('F#5'), vel: 0.86, final: true });
    if (S.fullB) place(COUNTER_LIFT, S.fullB[0], ev.counter);
    else {
      place(COUNTER, S.fullA[0], ev.counter);
      ev.counter.push({ t: T(A), dur: 2 * 16 * STEP, note: midi('F#4'), vel: 0.62, final: true });
    }
    for (const [b, s, n, vel] of GLASS[version]) ev.glass.push({ t: T(b, s), note: midi(n), vel });
    ev.glass.forEach((g, i) => { g.pan = [-0.3, 0.12, 0.34, -0.12][i % 4]; });

    // risers (filtered noise swelling into a downbeat) and soft crashes
    ev.risers.push({ from: T(S.pulseA[0] - 1), to: T(S.pulseA[0]), peak: 0.2 });
    ev.risers.push({ from: T(S.fullA[0] - 1), to: T(S.fullA[0]), peak: 0.55 });
    if (S.fullB) ev.risers.push({ from: T(S.fullB[0] - 1, 8), to: T(S.fullB[0]), peak: 0.45 });
    ev.risers.push({ from: S.breakdown ? T(S.breakdown[0]) : T(pre), to: T(A), peak: 1.0 });
    ev.crashes.push({ t: T(S.fullA[0]), vel: 0.55 });
    if (S.fullB) ev.crashes.push({ t: T(S.fullB[0]), vel: 0.45 });
    ev.crashes.push({ t: T(A), vel: 1.0 });

    // the bass: one sine, its note per bar
    const bassOn = (bar) => {
      const r = role(bar);
      return r === 'pulseA' || r === 'pulseB' || r === 'fullA' || r === 'fullB' || r === 'arrival';
    };
    const bass = [];
    for (let bar = 1; bar <= bars; bar++) bass.push({ t: T(bar), note: midi(CHORDS[chords[bar - 1]].bass), on: bassOn(bar) });

    // pad voices, held across chords where a voice keeps its note; a fresh attack at the arrival
    const segments = (bars0, noteOf, params) => {
      const segs = [];
      let cur = null;
      for (let bar = 1; bar <= bars; bar++) {
        const note = bars0(bar) ? noteOf(CHORDS[chords[bar - 1]]) : null;
        if (cur && cur.note === note && bar !== A) { cur.t1 = T(bar + 1); continue; }
        if (cur) segs.push(cur);
        cur = note == null ? null : { note, t0: T(bar), t1: T(bar + 1) };
      }
      if (cur) segs.push(cur);
      for (const s of segs) {
        Object.assign(s, params.normal);
        if (s.t0 === 0) Object.assign(s, params.first);
        if (s.t0 === T(A)) Object.assign(s, params.final, { final: true });
        if (Math.abs(s.t1 - T(A)) < 1e-9) Object.assign(s, params.beforeArrival);
      }
      return segs;
    };
    const padParams = {
      normal: { lead: 0.12, att: 0.42, relLead: 0.06, relTau: 0.30 },
      first: { lead: 0, att: 1.6 },
      final: { lead: 0, att: 0.03, hold: 1.0, tau: 0.85 },
      beforeArrival: { relLead: 0.03, relTau: 0.09 },
    };
    const pad = [];
    for (let v = 0; v < 5; v++) pad.push(...segments(() => true, (c) => midi(c.pad[v]), padParams));
    const rootOn = (bar) => { const r = role(bar); return r === 'intro' || r === 'breakdown' || r === 'arrival'; };
    const root = segments(rootOn, (c) => midi(c.root), padParams);
    const airOn = (bar) => { const r = role(bar); return r === 'fullB' || r === 'arrival' || (!S.fullB && r === 'fullA' && bar >= S.fullA[0] + 2); };
    const air = [];
    for (let v = 2; v < 5; v++) air.push(...segments(airOn, (c) => midi(c.pad[v]) + 12, padParams));
    air.push(...segments((bar) => role(bar) === 'arrival', () => midi('F#5'), padParams));

    // automation: [time, value, 'set' | 'lin' | 'exp']
    const end = seconds;
    const auto = v60 ? {
      padSwell: 9.4,
      padLevel: [[T(5), 0.8, 'set'], [T(6), 0.68, 'lin'], [T(9), 0.68, 'set'], [T(9) + 1, 0.72, 'lin'], [T(13), 0.72, 'set'], [T(13) + 0.5, 0.74, 'lin'],
        [T(17), 0.74, 'set'], [T(17) + 0.5, 0.8, 'lin'], [T(21), 0.8, 'set'], [T(21) + 0.6, 0.55, 'lin'], [T(22), 0.66, 'lin'], [T(23) - 0.02, 1.0, 'lin'], [T(23), 1.0, 'lin']],
      padCut: [[0, 260, 'set'], [T(4), 1100, 'exp'], [T(5), 1700, 'exp'], [T(9), 2100, 'exp'], [T(13), 2500, 'exp'], [T(17), 3000, 'exp'],
        [T(21), 3000, 'set'], [T(21) + 0.35, 1100, 'exp'], [T(23) - 0.03, 4200, 'exp'], [T(23) + 0.6, 3600, 'exp'], [T(24, 4), 1600, 'exp'], [end, 700, 'exp']],
      rootLevel: [[T(5), 0.8, 'set'], [T(6), 0, 'lin'], [T(21), 0, 'set'], [T(21) + 1, 0.55, 'lin'], [T(23) - 0.02, 0.9, 'lin'], [T(23), 1, 'lin']],
      airLevel: [[0, 0, 'set'], [T(17) - 0.3, 0, 'set'], [T(17) + 0.8, 1, 'lin'], [T(21), 1, 'set'], [T(21) + 0.8, 0.4, 'lin'], [T(23) - 0.02, 0.6, 'lin'], [T(23), 1, 'lin']],
      arpLevel: [[0, 0, 'set'], [T(5), 0.7, 'set'], [T(9), 0.88, 'lin'], [T(13), 0.95, 'lin'], [T(21), 0.95, 'set'], [T(21) + 0.3, 0.55, 'lin'], [T(23) - 0.05, 1.05, 'lin'], [T(23), 1, 'lin']],
      arpCut: [[0, 1600, 'set'], [T(5), 1600, 'set'], [T(9), 2300, 'exp'], [T(13), 3000, 'exp'], [T(21), 3500, 'exp'], [T(21) + 0.25, 750, 'exp'], [T(23) - 0.03, 5200, 'exp'], [T(23), 4800, 'exp'], [end, 2500, 'exp']],
      subLevel: [[0, 0, 'set'], [T(5) - 0.01, 0, 'set'], [T(5) + 0.004, 0.72, 'lin'], [T(9), 0.72, 'set'], [T(9) + 0.3, 0.86, 'lin'],
        [T(13), 0.86, 'set'], [T(13) + 0.004, 1, 'lin'], [T(21) - 0.02, 1, 'set'], [T(21) + 0.25, 0, 'lin']],
    } : {
      padSwell: 4.6,
      padLevel: [[T(3), 0.8, 'set'], [T(4), 0.68, 'lin'], [T(5), 0.68, 'set'], [T(5) + 1, 0.72, 'lin'], [T(7), 0.72, 'set'], [T(7) + 0.5, 0.75, 'lin'],
        [T(10), 0.75, 'set'], [T(11) - 0.02, 0.92, 'lin'], [T(11), 1.0, 'lin']],
      padCut: [[0, 260, 'set'], [T(2), 1000, 'exp'], [T(3), 1700, 'exp'], [T(5), 2100, 'exp'], [T(7), 2500, 'exp'], [T(10), 2800, 'exp'],
        [T(11) - 0.03, 3800, 'exp'], [T(11) + 0.6, 3400, 'exp'], [T(12, 4), 1500, 'exp'], [end, 700, 'exp']],
      rootLevel: [[T(3), 0.8, 'set'], [T(4), 0, 'lin'], [T(11) - 0.02, 0, 'set'], [T(11), 1, 'lin']],
      airLevel: [[0, 0, 'set'], [T(9) - 0.3, 0, 'set'], [T(9) + 0.8, 0.8, 'lin'], [T(11) - 0.02, 0.8, 'set'], [T(11), 1, 'lin']],
      arpLevel: [[0, 0, 'set'], [T(3), 0.7, 'set'], [T(5), 0.88, 'lin'], [T(7), 0.95, 'lin'], [T(11), 1, 'lin']],
      arpCut: [[0, 1600, 'set'], [T(3), 1600, 'set'], [T(5), 2300, 'exp'], [T(7), 3000, 'exp'], [T(10), 3400, 'exp'], [T(11) - 0.03, 4400, 'exp'], [T(11), 4800, 'exp'], [end, 2500, 'exp']],
      subLevel: [[0, 0, 'set'], [T(3) - 0.01, 0, 'set'], [T(3) + 0.004, 0.72, 'lin'], [T(5), 0.72, 'set'], [T(5) + 0.3, 0.86, 'lin'],
        [T(7), 0.86, 'set'], [T(7) + 0.004, 1, 'lin'], [T(10, 12), 1, 'set'], [T(10, 12) + 0.04, 0, 'lin']],
    };
    auto.subLevel.push([T(A), 0, 'set'], [T(A) + 0.004, 1.5, 'lin'], [T(A) + 0.35, 1.2, 'tau']);

    const names = { intro: 'intro', pulseA: 'pulse', pulseB: 'pulse (build)', fullA: 'full', fullB: 'lift', breakdown: 'breakdown', arrival: 'arrival' };
    const sections = Object.keys(S).filter((k) => S[k]).map((k) => ({ key: k, name: names[k], from: S[k][0], to: S[k][1], start: T(S[k][0]), end: T(S[k][1] + 1) }));
    return { version, bars, seconds, S, A, chords, role, sections, ev, bass, pad, root, air, auto };
  }

  // ------------------------------------------------------------------ computed buffers
  function makeNoise(ctx, seconds, seed, channels = 2) {
    const b = ctx.createBuffer(channels, Math.round(seconds * SR), SR);
    for (let ch = 0; ch < channels; ch++) {
      const r = seeded(seed + ch * 1013);
      const d = b.getChannelData(ch);
      for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
    }
    return b;
  }

  // A synthesised hall: decaying stereo noise, darker as it fades, about 2.5 s to -60 dB.
  function makeIR(ctx) {
    const len = Math.round(3.2 * SR);
    const ir = ctx.createBuffer(2, len, SR);
    const t60 = 2.5, pre = Math.round(0.018 * SR);
    const hpA = Math.exp(-2 * Math.PI * 160 / SR);
    let energy = 0;
    for (let ch = 0; ch < 2; ch++) {
      const r = seeded(91000 + ch * 77);
      const d = ir.getChannelData(ch);
      let lp = 0, hpX = 0, hpY = 0;
      for (let i = pre; i < len; i++) {
        const t = (i - pre) / SR;
        const fc = 2400 + 9600 * Math.exp(-t / 0.6);
        const a = 1 - Math.exp(-2 * Math.PI * fc / SR);
        lp += a * ((r() * 2 - 1) - lp);
        const y = hpA * (hpY + lp - hpX); hpX = lp; hpY = y;
        let env = Math.exp(-6.9078 * t / t60);
        if (t < 0.012) env *= t / 0.012;
        const tail = (len - i) / SR;
        if (tail < 0.3) env *= tail / 0.3;
        d[i] = y * env;
        energy += d[i] * d[i];
      }
    }
    const k = Math.sqrt(2 / energy);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] *= k; }
    return ir;
  }

  // Karplus-Strong pluck with a fractional delay, a soft (low-passed) excitation, a pick-position
  // comb, and a sine at the fundamental for body. Peak-normalised; velocity is applied later.
  function ksPluck(freq, o, r) {
    const n = Math.round(o.len * SR);
    const y = new Float32Array(n);
    const N = SR / freq;
    const D = N - 0.5;                          // the averaging filter adds half a sample
    const exLen = Math.max(2, Math.round(N));
    const ex = new Float32Array(exLen);
    let lp = 0, mean = 0;
    const a = 0.08 + 0.55 * o.bright;
    for (let i = 0; i < exLen; i++) { lp += a * ((r() * 2 - 1) - lp); ex[i] = lp; mean += lp; }
    mean /= exLen;
    const P = Math.max(1, Math.round(N * o.pick));
    let pk = 0;
    const ex2 = new Float32Array(exLen);
    for (let i = 0; i < exLen; i++) {
      ex2[i] = (ex[i] - mean) - (i >= P ? ex[i - P] - mean : 0);
      pk = Math.max(pk, Math.abs(ex2[i]));
    }
    for (let i = 0; i < exLen; i++) ex2[i] /= pk || 1;
    const g = Math.pow(10, -3 / (o.t60 * freq));
    for (let i = 0; i < n; i++) {
      let v = i < exLen ? ex2[i] : 0;
      const p = i - D;
      if (p >= 1) {
        const i0 = Math.floor(p), f = p - i0;
        const ya = y[i0] + f * (y[i0 + 1] - y[i0]);
        const yb = y[i0 - 1] + f * (y[i0] - y[i0 - 1]);
        v += g * 0.5 * (ya + yb);
      }
      y[i] = v;
    }
    // soften, add the body, fade the end
    const lpA = 1 - Math.exp(-2 * Math.PI * o.tone / SR);
    let s = 0, peak = 0;
    const w = 2 * Math.PI * freq / SR;
    const bodyDecay = 1 / (o.bodyTau * SR);
    const fade = Math.round(0.04 * SR);
    for (let i = 0; i < n; i++) {
      s += lpA * (y[i] - s);
      let v = s + o.body * Math.sin(w * i) * Math.exp(-i * bodyDecay) * Math.min(1, i / 48);
      if (i > n - fade) v *= (n - i) / fade;
      y[i] = v;
      peak = Math.max(peak, Math.abs(v));
    }
    for (let i = 0; i < n; i++) y[i] /= peak;
    return y;
  }
  const PLUCKS = {
    arp: { len: 1.5, t60: 0.95, bright: 0.42, pick: 0.17, tone: 3600, body: 0.35, bodyTau: 0.16 },
    strum: { len: 4.4, t60: 2.8, bright: 0.55, pick: 0.21, tone: 4800, body: 0.30, bodyTau: 0.5 },
  };

  // ------------------------------------------------------------------ the render
  const STEMS = ['pad', 'root', 'air', 'arp', 'lead', 'counter', 'glass', 'sub', 'kick', 'hats', 'shaker', 'fx', 'reverb', 'delay'];

  // Mix levels in dB (group outputs), and send amounts (linear).
  const MIX = {
    pad: -29, root: -22, air: -31, arp: -10, lead: -16.5, counter: -24, glass: -15,
    sub: -17, subBody: -13, kick: -11.5, hats: -13.5, shaker: -16, riser: -17, crash: -22, impact: -12,
    reverb: -1, delay: -5, bus: 0,
  };

  let last = null;

  async function render(version, opts = {}) {
    const plan = buildPlan(version);
    const stems = !!opts.stems;
    const bypass = !!opts.bypassComp;
    const mixLevels = Object.assign({}, MIX, opts.mix || {});
    const latency = stems || bypass ? 0 : COMP_LATENCY;
    const length = Math.round(plan.seconds * SR) + latency;
    const ctx = new OfflineAudioContext({ numberOfChannels: stems ? STEMS.length : 2, length, sampleRate: SR });
    const end = length / SR;
    const ev = plan.ev;

    const gain = (v = 1) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    const biquad = (type, f, Q = 0.707, g = 0) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = Q; b.gain.value = g; return b; };
    const chain = (...nodes) => { for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]); return nodes[nodes.length - 1]; };
    const automate = (param, pts) => {
      for (const [t, v, kind] of pts) {
        if (kind === 'set') param.setValueAtTime(v, t);
        else if (kind === 'exp') param.exponentialRampToValueAtTime(Math.max(v, 1e-4), t);
        else if (kind === 'tau') param.setTargetAtTime(0, t, v);
        else param.linearRampToValueAtTime(v, t);
      }
    };
    const swell = (param, from, to, value, power) => {
      const n = 512, c = new Float32Array(n);
      for (let i = 0; i < n; i++) c[i] = value * Math.pow(i / (n - 1), power);
      param.setValueCurveAtTime(c, from, to - from);
    };
    const softCurve = (drive, bias = 0) => {
      const n = 4096, c = new Float32Array(n), off = Math.tanh(drive * bias), norm = Math.tanh(drive * (1 + bias)) - off;
      for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; c[i] = (Math.tanh(drive * (x + bias)) - off) / norm; }
      return c;
    };

    // ---- the mix bus, or one channel per stem
    const mix = gain(dB(mixLevels.bus));
    let stemMerger = null;
    if (stems) { stemMerger = ctx.createChannelMerger(STEMS.length); stemMerger.connect(ctx.destination); }
    const outs = {};
    const out = (name, level) => {
      const g = gain(dB(level));
      if (stems) {
        const m = gain(1); m.channelCount = 1; m.channelCountMode = 'explicit'; m.channelInterpretation = 'speakers';
        g.connect(m); m.connect(stemMerger, 0, STEMS.indexOf(name));
      } else g.connect(mix);
      return g;
    };

    // ---- reverb: a synthesised hall, kept out of the low end
    const reverbIn = gain(1);
    const conv = ctx.createConvolver(); conv.normalize = false; conv.buffer = makeIR(ctx);
    chain(reverbIn, biquad('highpass', 220, 0.7), conv, biquad('lowpass', 10000, 0.5), out('reverb', mixLevels.reverb));
    // ---- a ping-pong delay of a dotted eighth (exactly 22500 frames each way)
    const delayIn = gain(1); delayIn.channelCount = 1; delayIn.channelCountMode = 'explicit';
    const dL = ctx.createDelay(2), dR = ctx.createDelay(2);
    dL.delayTime.value = 3 * STEP; dR.delayTime.value = 3 * STEP;
    const cross = gain(0.72), fb = gain(0.40), fbLP = biquad('lowpass', 3000, 0.5);
    const dMerge = ctx.createChannelMerger(2);
    chain(delayIn, biquad('highpass', 380, 0.7), biquad('lowpass', 4200, 0.6), dL);
    dL.connect(dMerge, 0, 0); dL.connect(cross); cross.connect(dR);
    dR.connect(dMerge, 0, 1); dR.connect(fb); fb.connect(fbLP); fbLP.connect(dL);
    const delayOut = out('delay', mixLevels.delay);
    dMerge.connect(delayOut);
    const delayToVerb = gain(0.25); dMerge.connect(delayToVerb); delayToVerb.connect(reverbIn);
    const send = (node, rev, del) => {
      if (rev) { const g = gain(rev); node.connect(g); g.connect(reverbIn); }
      if (del) { const g = gain(del); node.connect(g); g.connect(delayIn); }
    };

    // ---- the master chain: a pocket for a voice, no rumble, mono lows, gentle glue
    if (!stems) {
      const pocket = biquad('peaking', 2600, 0.8, -2.0);
      const hp = biquad('highpass', 28, 0.7);
      const shelf = biquad('highshelf', 8000, 0.7, 0.5);
      chain(mix, pocket, hp, shelf);
      // mid/side: the side signal is high-passed at 120 Hz, so the bass is mono
      const split = ctx.createChannelSplitter(2);
      const mid = gain(1), side = gain(1);
      for (const n of [mid, side]) { n.channelCount = 1; n.channelCountMode = 'explicit'; }
      const lHalf = gain(0.5), rHalf = gain(0.5), rNeg = gain(-0.5);
      shelf.connect(split);
      split.connect(lHalf, 0); split.connect(rHalf, 1); split.connect(rNeg, 1);
      lHalf.connect(mid); rHalf.connect(mid); lHalf.connect(side); rNeg.connect(side);
      const sideHi = chain(side, biquad('highpass', 120, 0.54), biquad('highpass', 120, 1.31));
      const inv = gain(-1), merge = ctx.createChannelMerger(2);
      mid.connect(merge, 0, 0); sideHi.connect(merge, 0, 0);
      mid.connect(merge, 0, 1); sideHi.connect(inv); inv.connect(merge, 0, 1);
      if (bypass) merge.connect(ctx.destination);
      else {
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -18; comp.knee.value = 9; comp.ratio.value = 2; comp.attack.value = 0.02; comp.release.value = 0.28;
        merge.connect(comp); comp.connect(ctx.destination);
      }
    }

    // ---- waveforms
    const wave = (fn, n = 96) => {
      const re = new Float32Array(n + 1), im = new Float32Array(n + 1);
      for (let k = 1; k <= n; k++) im[k] = fn(k);
      return ctx.createPeriodicWave(re, im);
    };
    const WARM = wave((k) => Math.exp(-(k - 1) / 34) / k);                    // a saw with its top rolled off
    const SOFT = wave((k) => (k % 2 ? 1 / Math.pow(k, 1.35) : 0.22 / Math.pow(k, 1.8)), 40); // a soft, slightly hollow tone

    // ---- kick times, for ducking the pads, the bass and the arpeggio
    const kickTimes = ev.kick.map((k) => k.t);
    const duck = (param, depth, release = 0.11) => {
      param.setValueAtTime(1, 0);
      for (const t of kickTimes) {
        param.setTargetAtTime(depth, t, 0.002);
        param.setTargetAtTime(1, t + 0.035, release);
      }
    };
    const lfo = (rate, amount, start = 0, stop = end) => {
      const o = ctx.createOscillator(); o.frequency.value = rate;
      const g = gain(amount); o.connect(g); o.start(start); o.stop(Math.min(end, stop)); return g;
    };

    // ================================================================ pads
    const padBus = gain(1);
    const padFilt = biquad('lowpass', 1000, 0.55);
    const padDuck = gain(1), padLvl = gain(0);
    const padOut = out('pad', mixLevels.pad);
    chain(padBus, padFilt, biquad('peaking', 520, 0.8, -3), padDuck, padLvl);
    // a light stereo chorus
    {
      padLvl.connect(padOut);
      const split = ctx.createChannelSplitter(2), merge = ctx.createChannelMerger(2);
      padLvl.connect(split);
      [[0, 0.011, 0.0016, 0.21], [1, 0.0145, 0.0021, 0.29]].forEach(([ch, base, depth, rate]) => {
        const d = ctx.createDelay(0.05); d.delayTime.value = base;
        lfo(rate, depth).connect(d.delayTime);
        split.connect(d, ch); d.connect(merge, 0, ch);
      });
      const wet = gain(0.32); merge.connect(wet); wet.connect(padOut);
    }
    send(padOut, 0.34, 0);
    automate(padFilt.frequency, plan.auto.padCut);
    swell(padLvl.gain, 0, plan.auto.padSwell, 0.8, 2.4);
    automate(padLvl.gain, plan.auto.padLevel);
    duck(padDuck.gain, 0.80, 0.16);
    const drift = [lfo(0.11, 3.5), lfo(0.17, 2.5), lfo(0.13, 3.0)];
    const PAD_OSC = [[-11, -0.6, 0], [1, 0.05, 1], [10, 0.6, 2]];
    const envFor = (seg, on) => {
      const env = gain(0);
      env.gain.setValueAtTime(0, on);
      env.gain.linearRampToValueAtTime(1, on + seg.att);
      if (seg.final) { env.gain.setValueAtTime(1, seg.t0 + seg.hold); env.gain.setTargetAtTime(0, seg.t0 + seg.hold, seg.tau); }
      else { env.gain.setValueAtTime(1, seg.t1 - seg.relLead); env.gain.setTargetAtTime(0, seg.t1 - seg.relLead, seg.relTau); }
      return env;
    };
    const stopFor = (seg) => Math.min(end, seg.final ? end : seg.t1 + seg.relTau * 9);
    for (const seg of plan.pad) {
      const on = Math.max(0, seg.t0 - seg.lead);
      const env = envFor(seg, on);
      for (const [det, pan, li] of PAD_OSC) {
        const o = ctx.createOscillator(); o.setPeriodicWave(WARM); o.frequency.value = hz(seg.note); o.detune.value = det;
        drift[li].connect(o.detune);
        const p = ctx.createStereoPanner(); p.pan.value = pan;
        o.connect(p); p.connect(env);
        o.start(on); o.stop(stopFor(seg));
      }
      env.connect(padBus);
    }
    // the pad's root, an octave above the bass, in the intro, the breakdown and the arrival
    const rootBus = gain(1), rootLvl = gain(0);
    const rootOut = out('root', mixLevels.root);
    chain(rootBus, biquad('lowpass', 700, 0.5), rootLvl, rootOut);
    send(rootOut, 0.22, 0);
    swell(rootLvl.gain, 0, plan.auto.padSwell, 0.8, 2.4);
    automate(rootLvl.gain, plan.auto.rootLevel);
    for (const seg of plan.root) {
      const on = Math.max(0, seg.t0 - seg.lead);
      const env = envFor(seg, on);
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = hz(seg.note);
      o.connect(env); env.connect(rootBus);
      o.start(on); o.stop(stopFor(seg));
    }
    // the air: the upper voices an octave up, wide and soft, in the lift and the arrival
    const airBus = gain(1), airLvl = gain(0);
    const airOut = out('air', mixLevels.air);
    chain(airBus, biquad('highpass', 400, 0.6), biquad('lowpass', 5200, 0.5), airLvl, airOut);
    send(airOut, 0.5, 0);
    automate(airLvl.gain, plan.auto.airLevel);
    for (const seg of plan.air) {
      const on = Math.max(0, seg.t0 - seg.lead);
      const env = envFor(seg, on);
      [[-7, -0.75], [7, 0.75]].forEach(([det, pan]) => {
        const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = hz(seg.note); o.detune.value = det;
        drift[2].connect(o.detune);
        const p = ctx.createStereoPanner(); p.pan.value = pan;
        o.connect(p); p.connect(env);
        o.start(on); o.stop(stopFor(seg));
      });
      env.connect(airBus);
    }

    // ================================================================ arpeggio (Karplus-Strong)
    const arpBus = gain(1);
    const arpFilt = biquad('lowpass', 1000, 0.6);
    const arpDuck = gain(1), arpLvl = gain(0);
    const arpOut = out('arp', mixLevels.arp);
    chain(arpBus, biquad('highpass', 150, 0.6), arpFilt, arpDuck, arpLvl, arpOut);
    send(arpOut, 0.16, 0.34);
    automate(arpFilt.frequency, plan.auto.arpCut);
    automate(arpLvl.gain, plan.auto.arpLevel);
    duck(arpDuck.gain, 0.86, 0.12);
    const plucks = new Map();
    const pluckBuffer = (note, kind, variant) => {
      const key = `${kind}:${note}:${variant}`;
      if (!plucks.has(key)) {
        const data = ksPluck(hz(note), PLUCKS[kind], seeded(hashString(key)));
        const b = ctx.createBuffer(1, data.length, SR); b.copyToChannel(data, 0);
        plucks.set(key, b);
      }
      return plucks.get(key);
    };
    for (const e of ev.arp) {
      const src = ctx.createBufferSource(); src.buffer = pluckBuffer(e.note, e.kind, e.variant);
      const g = gain(e.vel * (e.kind === 'strum' ? 1.1 : 1));
      const p = ctx.createStereoPanner(); p.pan.value = e.pan;
      chain(src, g, p, arpBus);
      src.start(e.t);
    }

    // ================================================================ lead (a soft, round synth voice)
    const leadBus = gain(1);
    const leadOut = out('lead', mixLevels.lead);
    const leadPan = ctx.createStereoPanner(); leadPan.pan.value = -0.06;
    chain(leadBus, biquad('highpass', 180, 0.6), leadPan, leadOut);
    send(leadOut, 0.30, 0.22);
    let prev = null;
    for (const e of ev.lead) {
      const f = hz(e.note), t = e.t;
      const o1 = ctx.createOscillator(); o1.type = 'triangle'; o1.frequency.value = f; o1.detune.value = -4;
      const o2 = ctx.createOscillator(); o2.setPeriodicWave(SOFT); o2.frequency.value = f; o2.detune.value = 5;
      const o2g = gain(0.42);
      const filt = biquad('lowpass', 800, 0.6);
      filt.frequency.setValueAtTime(800, t);
      filt.frequency.exponentialRampToValueAtTime(2500, t + 0.06);
      filt.frequency.exponentialRampToValueAtTime(1700, t + 0.5);
      const amp = gain(0);
      const relAt = t + e.dur;
      if (e.swell) {
        amp.gain.setValueAtTime(0, t); amp.gain.linearRampToValueAtTime(e.vel, relAt - 0.02);
        amp.gain.setTargetAtTime(0, relAt - 0.02, 0.03);
      } else if (e.final) {
        amp.gain.setValueAtTime(0, t); amp.gain.linearRampToValueAtTime(e.vel, t + 0.02);
        amp.gain.setTargetAtTime(e.vel * 0.7, t + 0.02, 0.4);
        amp.gain.setTargetAtTime(0, t + 1.2, 0.9);
      } else {
        amp.gain.setValueAtTime(0, t); amp.gain.linearRampToValueAtTime(e.vel, t + 0.022);
        amp.gain.setTargetAtTime(e.vel * 0.8, t + 0.022, 0.22);
        amp.gain.setValueAtTime(e.vel * 0.8 + (e.vel * 0.2) * Math.exp(-(e.dur - 0.022) / 0.22), relAt);
        amp.gain.setTargetAtTime(0, relAt, 0.12);
      }
      const stop = e.final ? end : Math.min(end, relAt + 1.2);
      const vib = lfo(5.1, 0, t, stop);
      vib.gain.setValueAtTime(0, t + 0.28); vib.gain.linearRampToValueAtTime(9, t + 0.8);
      vib.connect(o1.detune); vib.connect(o2.detune);
      if (prev && !e.final && !e.swell && Math.abs(prev.t + prev.dur - t) < 0.02 && prev.note !== e.note) {
        const c = (prev.note - e.note) * 100;     // a short glide from the note before
        o1.detune.setValueAtTime(-4 + c, t); o1.detune.linearRampToValueAtTime(-4, t + 0.035);
        o2.detune.setValueAtTime(5 + c, t); o2.detune.linearRampToValueAtTime(5, t + 0.035);
      }
      o1.connect(filt); o2.connect(o2g); o2g.connect(filt);
      chain(filt, amp, leadBus);
      [o1, o2].forEach((o) => { o.start(t); o.stop(stop); });
      prev = e;
    }

    // ================================================================ counter-melody (warm strings)
    const counterBus = gain(1);
    const counterOut = out('counter', mixLevels.counter);
    chain(counterBus, biquad('highpass', 140, 0.6), biquad('lowpass', 1300, 0.5), counterOut);
    send(counterOut, 0.42, 0);
    for (const e of ev.counter) {
      const f = hz(e.note), t = e.t;
      const amp = gain(0);
      amp.gain.setValueAtTime(0, t - 0.04);
      amp.gain.linearRampToValueAtTime(e.vel, t + 0.2);
      if (e.final) amp.gain.setTargetAtTime(0, t + 0.8, 0.8);
      else { amp.gain.setValueAtTime(e.vel, t + e.dur - 0.05); amp.gain.setTargetAtTime(0, t + e.dur - 0.05, 0.22); }
      const vib = lfo(4.6, 0, t, e.final ? end : t + e.dur + 1.6);
      vib.gain.setValueAtTime(0, t + 0.3); vib.gain.linearRampToValueAtTime(6, t + 0.9);
      [[-8, 0.0], [1, 0.3], [9, 0.6]].forEach(([det, pan]) => {
        const o = ctx.createOscillator(); o.setPeriodicWave(WARM); o.frequency.value = f; o.detune.value = det;
        vib.connect(o.detune);
        const p = ctx.createStereoPanner(); p.pan.value = pan;
        chain(o, p, amp);
        o.start(Math.max(0, t - 0.04)); o.stop(Math.min(end, e.final ? end : t + e.dur + 1.6));
      });
      amp.connect(counterBus);
    }

    // ================================================================ glass (FM bells)
    const glassBus = gain(1);
    const glassOut = out('glass', mixLevels.glass);
    chain(glassBus, biquad('highpass', 300, 0.6), biquad('lowpass', 9000, 0.5), glassOut);
    send(glassOut, 0.55, 0.42);
    for (const e of ev.glass) {
      const f = hz(e.note), t = e.t;
      const car = ctx.createOscillator(); car.frequency.value = f;
      const m1 = ctx.createOscillator(); m1.frequency.value = f * 3;
      const m1g = gain(0); m1g.gain.setValueAtTime(1.25 * f * 3, t); m1g.gain.setTargetAtTime(0.05 * f * 3, t, 0.11);
      const m2 = ctx.createOscillator(); m2.frequency.value = f * 7.13;
      const m2g = gain(0); m2g.gain.setValueAtTime(0.3 * f * 7.13, t); m2g.gain.setTargetAtTime(0, t, 0.03);
      m1.connect(m1g); m1g.connect(car.frequency); m2.connect(m2g); m2g.connect(car.frequency);
      const amp = gain(0);
      amp.gain.setValueAtTime(0, t); amp.gain.linearRampToValueAtTime(e.vel, t + 0.003);
      amp.gain.setTargetAtTime(0, t + 0.003, e.t >= ev.impact ? 0.9 : 0.6);
      const oct = ctx.createOscillator(); oct.frequency.value = f * 2;
      const octg = gain(0); octg.gain.setValueAtTime(0, t); octg.gain.linearRampToValueAtTime(e.vel * 0.12, t + 0.003); octg.gain.setTargetAtTime(0, t + 0.003, 0.25);
      const p = ctx.createStereoPanner(); p.pan.value = e.pan;
      chain(car, amp, p, glassBus); chain(oct, octg, p);
      const stop = Math.min(end, t + 5.5);
      [car, m1, m2, oct].forEach((o) => { o.start(t); o.stop(stop); });
    }

    // ================================================================ sub-bass (one sine, mono)
    const subOsc = ctx.createOscillator(); subOsc.type = 'sine';
    const subLvl = gain(0), subDuck = gain(1), subNote = gain(1);
    const subOut = out('sub', mixLevels.sub);
    chain(subOsc, subNote, subLvl, subDuck, subOut);
    // the low notes are heard less than the high ones: even them out (G1 as it is, D2 -3.5 dB)
    const subEven = (f) => Math.pow(f / hz(midi('G1')), -1);
    const body = ctx.createWaveShaper(); body.curve = softCurve(2.4, 0.18);
    chain(subDuck, body, biquad('highpass', 150, 0.6), biquad('lowpass', 520, 0.6), gain(dB(mixLevels.subBody - mixLevels.sub)), subOut);
    automate(subLvl.gain, plan.auto.subLevel);
    duck(subDuck.gain, 0.32, 0.10);
    {
      let cur = null;
      for (const b of plan.bass) {
        const f = hz(b.note);
        if (cur === null) { subOsc.frequency.setValueAtTime(f, 0); subNote.gain.setValueAtTime(subEven(f), 0); }
        else if (f !== cur) {
          subOsc.frequency.setValueAtTime(cur, Math.max(0, b.t - 0.035)); subOsc.frequency.exponentialRampToValueAtTime(f, b.t);
          subNote.gain.setValueAtTime(subEven(cur), Math.max(0, b.t - 0.035)); subNote.gain.linearRampToValueAtTime(subEven(f), b.t);
        }
        cur = f;
      }
    }
    subOsc.start(0); subOsc.stop(end);

    // ================================================================ drums
    const kickBus = gain(1);
    const kickShape = ctx.createWaveShaper(); kickShape.curve = softCurve(1.6);
    const kickOut = out('kick', mixLevels.kick);
    chain(kickBus, kickShape, kickOut);
    const noise = makeNoise(ctx, 3, 4242);
    const rn = seeded(777);
    const noiseHit = (t, dest, env, dur = 0.4) => {
      const src = ctx.createBufferSource(); src.buffer = noise;
      const g = gain(0); env(g.gain);
      chain(src, g, dest);
      const offset = Math.floor(rn() * (noise.length - SR)) / SR;
      src.start(t, offset, dur);
    };
    const clickBus = gain(1);
    chain(clickBus, biquad('bandpass', 1800, 0.9), gain(0.5), kickBus);
    for (const k of ev.kick) {
      const t = k.t;
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(128, t); o.frequency.exponentialRampToValueAtTime(47, t + 0.11); o.frequency.exponentialRampToValueAtTime(43, t + 0.5);
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(k.vel, t + 0.0015); g.gain.setTargetAtTime(0, t + 0.0015, 0.085);
      chain(o, g, kickBus); o.start(t); o.stop(t + 0.9);
      noiseHit(t, clickBus, (p) => { p.setValueAtTime(0, t); p.linearRampToValueAtTime(0.16 * k.vel, t + 0.0005); p.setTargetAtTime(0, t + 0.0005, 0.0025); });
    }
    // the arrival: a deep boom under everything
    {
      const t = ev.impact;
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(100, t); o.frequency.exponentialRampToValueAtTime(36, t + 0.7);
      const g = gain(0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + 0.002); g.gain.setTargetAtTime(0, t + 0.002, 0.5);
      const impOut = gain(dB(mixLevels.impact - mixLevels.kick));
      chain(o, g, impOut, kickBus); o.start(t); o.stop(Math.min(end, t + 4.5));
    }
    // hats and shaker: noise, filtered
    const hatBus = gain(1);
    const hatOut = out('hats', mixLevels.hats);
    const hatPan = ctx.createStereoPanner(); hatPan.pan.value = 0.2;
    chain(hatBus, biquad('highpass', 6800, 0.7), biquad('peaking', 9000, 1.0, 1.5), biquad('lowpass', 12500, 0.7), hatPan, hatOut);
    send(hatOut, 0.12, 0);
    for (const h of ev.hats) {
      noiseHit(h.t, hatBus, (p) => { p.setValueAtTime(0, h.t); p.linearRampToValueAtTime(h.vel, h.t + 0.0006); p.setTargetAtTime(0, h.t + 0.0006, 0.021); });
    }
    const shakerBus = gain(1);
    const shakerOut = out('shaker', mixLevels.shaker);
    chain(shakerBus, biquad('bandpass', 5600, 1.2), biquad('highpass', 3200, 0.7), shakerOut);
    send(shakerOut, 0.2, 0);
    for (const s of ev.shaker) {
      const p = ctx.createStereoPanner(); p.pan.value = s.pan; p.connect(shakerBus);
      noiseHit(s.t, p, (q) => { q.setValueAtTime(0, s.t); q.linearRampToValueAtTime(s.vel, s.t + 0.012); q.setTargetAtTime(0, s.t + 0.012, 0.03); });
    }

    // ================================================================ risers and crashes
    const fxOut = out('fx', 0);
    const riserLvl = gain(dB(mixLevels.riser)), crashLvl = gain(dB(mixLevels.crash));
    riserLvl.connect(fxOut); crashLvl.connect(fxOut);
    send(riserLvl, 0.5, 0); send(crashLvl, 0.6, 0);
    for (const r of ev.risers) {
      const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true;
      const lp = biquad('lowpass', 350, 1.6);
      lp.frequency.setValueAtTime(350, r.from); lp.frequency.exponentialRampToValueAtTime(7000, r.to);
      const g = gain(0);
      swell(g.gain, r.from, r.to - 0.012, r.peak, 2.6);
      g.gain.setValueAtTime(r.peak, r.to - 0.012); g.gain.linearRampToValueAtTime(0, r.to);
      chain(src, biquad('highpass', 250, 0.6), lp, g, riserLvl);
      src.start(r.from, Math.floor(rn() * SR) / SR); src.stop(r.to + 0.01);
    }
    for (const c of ev.crashes) {
      const src = ctx.createBufferSource(); src.buffer = noise;
      const g = gain(0);
      g.gain.setValueAtTime(0, c.t); g.gain.linearRampToValueAtTime(c.vel, c.t + 0.002); g.gain.setTargetAtTime(0, c.t + 0.002, 0.75);
      chain(src, biquad('highpass', 5000, 0.7), biquad('lowpass', 13000, 0.6), g, crashLvl);
      src.start(c.t, Math.floor(rn() * SR) / SR, 2.9);
    }

    // ---- render
    const t0 = performance.now();
    const buf = await ctx.startRendering();
    const ms = Math.round(performance.now() - t0);
    last = { buf, plan };
    const info = { version, frames: buf.length, channels: buf.numberOfChannels, latency, renderMs: ms, seconds: plan.seconds };
    if (stems) info.stems = analyseStems(buf, plan);
    else info.summary = summary(buf, latency, plan);
    return info;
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
  function analyseStems(buf, plan) {
    const out = {};
    STEMS.forEach((name, ch) => {
      const x = buf.getChannelData(ch);
      const k = kWeighted(x);
      out[name] = plan.sections.map((s) => {
        const a = Math.round(s.start * SR), b = Math.round(s.end * SR);
        let ms = 0, pk = 0;
        for (let i = a; i < b; i++) { ms += k[i] * k[i]; pk = Math.max(pk, Math.abs(x[i])); }
        ms /= (b - a);
        return { section: s.name, lufs: +(ms > 0 ? -0.691 + 10 * Math.log10(ms) : -99).toFixed(1), peakDb: +(pk > 0 ? 20 * Math.log10(pk) : -99).toFixed(1) };
      });
      const bars = (out._bars = out._bars || {})[name] = [];
      for (let b = 0; b < plan.bars; b++) {
        let ms = 0;
        for (let i = b * 120000; i < (b + 1) * 120000; i++) ms += k[i] * k[i];
        bars.push(+(ms > 0 ? -0.691 + 10 * Math.log10(ms / 120000) : -99).toFixed(1));
      }
    });
    return out;
  }
  function summary(buf, latency, plan) {
    const L = buf.getChannelData(0), R = buf.getChannelData(1);
    let pk = 0;
    for (let i = 0; i < L.length; i++) pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i]));
    const kL = kWeighted(L), kR = kWeighted(R);
    const bars = [];
    for (let b = 0; b < plan.bars; b++) {
      const a = latency + b * 120000, e = a + 120000;
      let ms = 0;
      for (let i = a; i < e; i++) ms += kL[i] * kL[i] + kR[i] * kR[i];
      ms /= 120000;
      bars.push(+(-0.691 + 10 * Math.log10(ms + 1e-20)).toFixed(1));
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
    const p = buildPlan(version);
    return {
      version, seconds: p.seconds, bars: p.bars, bpm: BPM, arrival: T(p.A),
      sections: p.sections.map(({ name, from, to, start, end }) => ({ name, bars: [from, to], start, end })),
      chords: p.chords.map((c, i) => ({ bar: i + 1, time: T(i + 1), chord: CHORDS[c].name })),
    };
  }

  window.QUAR = { render, readChunk, meta, SR, STEP, _test: { ksPluck, PLUCKS, seeded, hz, midi } };
})();
