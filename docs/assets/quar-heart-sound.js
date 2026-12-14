/**
 * The heart sounds, played on the browser's audio thread (a module for an
 * AudioWorklet), so that nothing the page does in the meantime (tracking,
 * drawing, cutting the heart open) can hold them up or bunch them together.
 *
 * Each sound is made once, when the audio thread starts this module, and
 * played again at every beat: the first ("lub"), the second ("dub") and the
 * fourth (an atrial gallop), each as loud as the page asks. Nothing is
 * recorded.
 *
 * The audio thread keeps the beat's clock. The page says now and then where
 * the beat it draws is (`beat`: its phase, the length of a beat, and when
 * that phase is heard); the clock is drawn gently towards the page's, and
 * each sound starts as the clock passes the moment its valves shut. Between
 * the page's words it beats on by itself, so a page held up for a second
 * still sounds on time; after `LONELY` seconds without a word it falls
 * silent until the page is back.
 *
 * Each closing is made as a struck thing sounds: a low tone that falls in
 * pitch as it dies away, overtones that die sooner, and a short rustle for
 * the valves' snap. The first sound is two closings 25 ms apart (the mitral
 * valve, then the tricuspid), low and long; the second two 22 ms apart (the
 * aortic valve, then the pulmonary), higher and shorter; the fourth low and
 * soft, as the atria push blood into a stiffened ventricle. A phone's small
 * speaker plays little below 200 Hz: the overtones, whole multiples of the
 * tone, are what it plays of the thud, and the ear hears the low tone in
 * them.
 *
 * In a page this module registers `quar-heart-sound`; elsewhere (Node, for
 * tests) it only exports `makeSounds` and `HeartSounds`.
 */

/** Where in a beat each sound comes, unless the page says otherwise (beat 0 is the start of the atria's squeeze). */
export const SOUND_PHASES = { fourth: 0.025, first: 0.14, second: 0.5 };
/**
 * Seconds without a word from the page after which the sounds stop. Every
 * silence the page means is said (`rest`), so this is for a page that has
 * stopped: long enough to sound on through a thread held up for a second or
 * two (drawing a new view can compile its shaders that long on a phone).
 */
export const LONELY = 4;
/** An error larger than this, in beats, is put right at once rather than drawn in. */
const JUMP = 0.12;
/** Seconds over which a smaller error is drawn in. */
const PULL = 0.4;
/** Seconds over which the sound fades in and out. */
const FADE = 0.015;
/** Each sound's peak at its full loudness. */
const PEAKS = { fourth: 0.5, first: 0.8, second: 0.6 };
/** Sounds that can play at once: one with the tail of the one before, and room to spare. */
const PLAYERS = 4;
const KINDS = ['fourth', 'first', 'second'];

// Overtones: multiple of the tone, loudness, how much sooner they die
// (their decay as a share of the tone's), and where in its cycle each
// begins (so that they do not all peak together in one spike).
const LOW = [[1, 1, 1, 0], [2, 0.6, 0.85, 1.7], [3, 0.5, 0.72, 4.1], [4, 0.42, 0.62, 2.6], [5, 0.34, 0.55, 5.3], [6, 0.27, 0.5, 0.9], [8, 0.17, 0.44, 3.7]];
const HIGH = [[1, 1, 1, 0], [2, 0.65, 0.85, 1.7], [3, 0.55, 0.74, 4.1], [4, 0.46, 0.64, 2.6], [5, 0.38, 0.57, 5.3], [6, 0.3, 0.52, 0.9], [8, 0.2, 0.46, 3.7]];
const DULL = [[1, 1, 1, 0], [2, 0.6, 0.85, 1.7], [3, 0.5, 0.72, 4.1], [4, 0.38, 0.62, 2.6], [5, 0.26, 0.55, 5.3]];

/**
 * One valve's closing: its tone in Hz, falling from `from` to `to` (most of
 * the way in `fall` seconds), how fast it swells (`attack`) and dies
 * (`decay`), its overtones, and its snap (noise about `snap` Hz, dying in
 * `snapDecay`).
 */
const CLOSINGS = {
  mitral: { from: 70, to: 42, fall: 0.025, attack: 0.004, decay: 0.032, overtones: LOW, snap: 220, snapQ: 1.2, snapLoud: 0.18, snapDecay: 0.009 },
  tricuspid: { from: 60, to: 38, fall: 0.025, attack: 0.004, decay: 0.03, overtones: LOW, snap: 200, snapQ: 1.2, snapLoud: 0.12, snapDecay: 0.008 },
  aortic: { from: 115, to: 72, fall: 0.018, attack: 0.0025, decay: 0.022, overtones: HIGH, snap: 380, snapQ: 1.4, snapLoud: 0.22, snapDecay: 0.006 },
  pulmonary: { from: 100, to: 64, fall: 0.018, attack: 0.0025, decay: 0.02, overtones: HIGH, snap: 340, snapQ: 1.4, snapLoud: 0.14, snapDecay: 0.006 },
  atrial: { from: 55, to: 38, fall: 0.03, attack: 0.008, decay: 0.028, overtones: DULL, snap: 0, snapQ: 1, snapLoud: 0, snapDecay: 0.01 },
};

/** Each sound's closings: which, how long after the sound begins (s), and how loud. */
const SOUNDS = {
  fourth: [['atrial', 0, 1]],
  first: [['mitral', 0, 1], ['tricuspid', 0.025, 0.6]],
  second: [['aortic', 0, 1], ['pulmonary', 0.022, 0.55]],
};

/** The fraction of a phase, from 0 to 1. */
function fraction(x) {
  return x - Math.floor(x);
}

/** A phase difference wrapped to the nearest way round, from -0.5 to 0.5. */
function nearest(x) {
  return x - Math.round(x);
}

/** A second-order filter (the audio cookbook's): 'lowpass', 'highpass' or 'bandpass'. */
function filter(type, frequency, q, sampleRate) {
  const w = (2 * Math.PI * Math.min(frequency, sampleRate * 0.45)) / sampleRate;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  let b0, b1, b2;
  if (type === 'lowpass') [b0, b1, b2] = [(1 - cos) / 2, 1 - cos, (1 - cos) / 2];
  else if (type === 'highpass') [b0, b1, b2] = [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2];
  else [b0, b1, b2] = [alpha, 0, -alpha];
  const a0 = 1 + alpha;
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: (-2 * cos) / a0, a2: (1 - alpha) / a0, x1: 0, x2: 0, y1: 0, y2: 0 };
}

function filtered(f, x) {
  const y = f.b0 * x + f.b1 * f.x1 + f.b2 * f.x2 - f.a1 * f.y1 - f.a2 * f.y2;
  f.x2 = f.x1;
  f.x1 = x;
  f.y2 = f.y1;
  f.y1 = y;
  return y;
}

/** A number from 0 to 1 for each call, the same every run from the same seed. */
function numbers(seed) {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x / 4294967296;
  };
}

/** The samples of one closing, `delay` seconds into its sound, as loud as `loud`, added into `out`. */
function addClosing(out, closing, delay, loud, sampleRate, random) {
  const begin = Math.round(delay * sampleRate);
  const band = closing.snap > 0 ? filter('bandpass', closing.snap, closing.snapQ, sampleRate) : null;
  const tones = closing.overtones.map(([multiple, amount, sooner, offset]) => ({
    multiple, amount, offset, envelope: 1, dying: Math.exp(-1 / (closing.decay * sooner * sampleRate)),
  }));
  const falling = Math.exp(-1 / (closing.fall * sampleRate));
  const swelling = Math.exp(-1 / (closing.attack * sampleRate));
  const snapDying = Math.exp(-1 / (closing.snapDecay * sampleRate));
  let above = closing.from - closing.to;
  let unswollen = 1;
  let snap = 1;
  let cycles = 0;
  for (let i = begin; i < out.length; i += 1) {
    cycles += (closing.to + above) / sampleRate;
    above *= falling;
    const swell = 1 - unswollen;
    unswollen *= swelling;
    const turn = 2 * Math.PI * cycles;
    let sample = 0;
    for (const tone of tones) {
      sample += tone.amount * tone.envelope * Math.sin(turn * tone.multiple + tone.offset);
      tone.envelope *= tone.dying;
    }
    if (band) {
      sample += closing.snapLoud * snap * filtered(band, 2 * random() - 1);
      snap *= snapDying;
    }
    out[i] += loud * swell * sample;
  }
}

/**
 * Each sound, made once at `sampleRate`: `{ fourth, first, second }`, each a
 * Float32Array at its full loudness (`PEAKS`), through the same filters (the
 * edge taken off above 1100 Hz, and nothing below 22 Hz).
 */
export function makeSounds(sampleRate) {
  const made = {};
  KINDS.forEach((kind, k) => {
    const parts = SOUNDS[kind];
    const seconds = Math.max(...parts.map(([name, delay]) => delay + 9 * Math.max(CLOSINGS[name].decay, CLOSINGS[name].snapDecay)));
    const out = new Float32Array(Math.ceil(seconds * sampleRate));
    const random = numbers(0x9e3779b9 + k);
    for (const [name, delay, loud] of parts) addClosing(out, CLOSINGS[name], delay, loud, sampleRate, random);
    const lowpass = filter('lowpass', 1100, Math.SQRT1_2, sampleRate);
    const highpass = filter('highpass', 22, Math.SQRT1_2, sampleRate);
    let peak = 0;
    for (let i = 0; i < out.length; i += 1) {
      out[i] = filtered(highpass, filtered(lowpass, out[i]));
      peak = Math.max(peak, Math.abs(out[i]));
    }
    // To its peak, and the last 10 ms brought down to nothing, so that the
    // filters' last ripple does not stop short.
    const scale = peak > 0 ? PEAKS[kind] / peak : 0;
    const end = Math.round(0.01 * sampleRate);
    for (let i = 0; i < out.length; i += 1) out[i] *= scale * Math.min(1, (out.length - 1 - i) / end);
    made[kind] = out;
  });
  return made;
}

/**
 * The heart sounds as the audio thread plays them: the beat's clock, and
 * each sound, made once, played again as the clock passes its moment.
 * `options`: `sounds` (where in a beat each comes, as `SOUND_PHASES`),
 * `voices` (how loud each is: `first`, `second`, `fourth`, from 0 to 1),
 * `beat` (the page's first word, as `beat` takes it), `lonely` (seconds, as
 * `LONELY`).
 */
export class HeartSounds {
  constructor(sampleRate, options = {}) {
    this.sampleRate = sampleRate;
    const made = makeSounds(sampleRate);
    this.made = KINDS.map((kind) => made[kind]);
    const phases = { ...SOUND_PHASES, ...(options.sounds || {}) };
    // Where each sound comes (in the order of `KINDS`), and the last beat in which it came.
    this.phases = Float64Array.from(KINDS, (kind) => phases[kind]);
    this.came = new Float64Array(KINDS.length).fill(-Infinity);
    this.loud = Float64Array.from(KINDS, (kind) => (kind === 'fourth' ? 0 : 1));
    this.voice(options.voices || {});
    this.lonely = options.lonely > 0 ? options.lonely : LONELY;
    // The clock: where in the beats it is, beats a sample, and the error
    // still to be drawn in (beats).
    this.phase = 0;
    this.step = 1 / (0.88 * sampleRate);
    this.pull = 0;
    this.pullShare = 1 / (PULL * sampleRate);
    this.error = 0;
    this.synced = false;
    this.resting = false;
    this.heardFrom = -Infinity;
    this.gain = 0;
    this.fading = 1 - Math.exp(-1 / (FADE * sampleRate));
    // The sounds playing: which, how far through, how loud.
    this.players = Array.from({ length: PLAYERS }, () => ({ sound: null, at: 0, loud: 0 }));
    this.sounds = 0;
    /** Called with each sound as it begins: `{ sound, at, beat, error }`. */
    this.onSound = null;
    if (options.beat) this.beat(options.beat, options.beat.at);
  }

  /**
   * The page's word on its beat: at audio time `at` (seconds, as heard) the
   * beat it draws is at `phase` (0 to 1), and lasts `period` seconds.
   * `now` is the audio time of the next sample to be played.
   */
  beat({ phase, period, at }, now) {
    if (!(period > 0) || !Number.isFinite(phase) || !Number.isFinite(at)) return;
    // Where this clock will be (or was) at `at`, going as it goes now.
    const there = this.phase + (at - now) * this.step * this.sampleRate;
    const error = nearest(phase - fraction(there));
    this.step = 1 / (period * this.sampleRate);
    this.heardFrom = now;
    this.error = error;
    if (!this.synced || this.resting || Math.abs(error) > JUMP) {
      // Put right at once; what is jumped over does not sound.
      this.phase += error;
      this.pull = 0;
      for (let k = 0; k < KINDS.length; k += 1) this.came[k] = Math.max(this.came[k], Math.floor(this.phase - this.phases[k]));
    } else {
      this.pull = error;
    }
    this.synced = true;
    this.resting = false;
  }

  /** How loud each sound is (0 to 1): `first`, `second`, `fourth`. */
  voice(loud) {
    KINDS.forEach((kind, k) => {
      if (Number.isFinite(loud[kind])) this.loud[k] = Math.min(1, Math.max(0, loud[kind]));
    });
  }

  /** The heart is not shown: fade out, and start nothing until the page's next word. */
  rest() {
    this.resting = true;
  }

  /** A message from the page. */
  message(data, now) {
    if (!data) return;
    if (data.type === 'beat') this.beat(data, now);
    else if (data.type === 'voice') this.voice(data);
    else if (data.type === 'rest') this.rest();
  }

  /** Whether sounds are being started: the page has spoken lately and shows the heart. */
  listening(now) {
    return this.synced && !this.resting && now - this.heardFrom < this.lonely;
  }

  /** Sound `k` (of `KINDS`) from now, heard at audio time `at`. */
  start(k, at) {
    const loud = this.loud[k];
    if (!(loud > 0.005)) return;
    let player = this.players[0];
    for (const p of this.players) {
      if (!p.sound) {
        player = p;
        break;
      }
      // All busy: the one nearest its end makes way.
      if (p.sound.length - p.at < player.sound.length - player.at) player = p;
    }
    player.sound = this.made[k];
    player.at = 0;
    player.loud = loud;
    this.sounds += 1;
    if (this.onSound) this.onSound({ sound: KINDS[k], at, beat: Math.floor(this.phase), error: this.error });
  }

  /** Fills `out` (a Float32Array) with the samples that begin at audio time `time`. */
  render(out, time) {
    const listening = this.listening(time);
    const target = listening ? 1 : 0;
    for (let i = 0; i < out.length; i += 1) {
      let step = this.step;
      if (this.pull !== 0) {
        const take = this.pull * this.pullShare;
        step += take;
        this.pull -= take;
        if (Math.abs(this.pull) < 1e-9) this.pull = 0;
      }
      this.phase += step;
      for (let k = 0; k < KINDS.length; k += 1) {
        const beat = Math.floor(this.phase - this.phases[k]);
        if (beat > this.came[k]) {
          this.came[k] = beat;
          if (listening) this.start(k, time + i / this.sampleRate);
        }
      }
      let sample = 0;
      for (let p = 0; p < PLAYERS; p += 1) {
        const player = this.players[p];
        if (!player.sound) continue;
        sample += player.sound[player.at] * player.loud;
        player.at += 1;
        if (player.at >= player.sound.length) player.sound = null;
      }
      this.gain += (target - this.gain) * this.fading;
      const value = sample * this.gain;
      out[i] = value > 1 ? 1 : value < -1 ? -1 : value;
    }
  }
}

// In the browser's audio thread: the processor the page asks for by name.
if (typeof AudioWorkletProcessor === 'function' && typeof registerProcessor === 'function') {
  class HeartSoundProcessor extends AudioWorkletProcessor {
    constructor(options) {
      super();
      // eslint-disable-next-line no-undef
      this.sounds = new HeartSounds(sampleRate, (options && options.processorOptions) || {});
      this.sounds.onSound = (sound) => this.port.postMessage({ type: 'sound', ...sound });
      // eslint-disable-next-line no-undef
      this.port.onmessage = (event) => this.sounds.message(event.data, currentTime);
    }

    process(inputs, outputs) {
      const channels = outputs[0];
      if (!channels || !channels[0]) return true;
      // eslint-disable-next-line no-undef
      this.sounds.render(channels[0], currentTime);
      for (let c = 1; c < channels.length; c += 1) channels[c].set(channels[0]);
      return true;
    }
  }
  registerProcessor('quar-heart-sound', HeartSoundProcessor);
}
