/**
 * The demos' sounds, what they have in common. Every one is made as it is
 * played (Web Audio), nothing recorded: a note is an oscillator that dies
 * away, everything else noise through a filter that moves. Here are those
 * two, and what every page's set of sounds begins with: its context, made
 * from a tap, its noise and its way out.
 */

/**
 * A maker of notes that begin over `rise` seconds: `tone(s, from, to, length,
 * level)`, from one pitch to another over `length` seconds, dying away; `at`
 * seconds after `s.now`. `s` holds the context, when, and where it goes to.
 */
export const toneWith = (rise) => (s, from, to, length, level, type = 'sine', at = 0, own = rise) => {
  if (!(level > 0.0001)) return;   // too soft to hear, and Web Audio throws at a fade to nothing
  const start = s.now + at;
  const osc = s.ctx.createOscillator();
  const gain = s.ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, start);
  if (to !== from) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), start + length);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(level, start + own);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  osc.connect(gain).connect(s.out);
  osc.start(start);
  osc.stop(start + length + 0.02);
};

/**
 * A maker of noises: `hiss(s, from, to, length, level, options)`, noise
 * through a band that moves from one pitch to another (by way of `peak`, if
 * there is one). `habits` are the options where a sound does not say its own.
 * `loop`: the noise goes round, for what is longer than it is.
 */
export const hissWith = (habits) => (s, from, to, length, level, options) => {
  const { rise = 0.004, q = 0.8, at = 0, type = 'bandpass', peak = null, loop = false } = { ...habits, ...options };
  if (!(level > 0.0001)) return;
  const start = s.now + at;
  const source = s.ctx.createBufferSource();
  source.buffer = s.noise;
  source.loop = loop;
  const band = s.ctx.createBiquadFilter();
  band.type = type;
  band.Q.value = q;
  band.frequency.setValueAtTime(from, start);
  if (peak) band.frequency.exponentialRampToValueAtTime(peak, start + length * 0.45);
  if (peak || to !== from) band.frequency.exponentialRampToValueAtTime(to, start + length);
  const gain = s.ctx.createGain();
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(level, start + rise);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  source.connect(band).connect(gain).connect(s.out);
  source.start(start, s.random() * (loop ? 1.5 : 1.2));
  source.stop(start + length + 0.02);
};

/** The browser's own audio context, or null where there is none. */
const ownContext = () => window.AudioContext || window.webkitAudioContext || null;

/**
 * What a page's set of sounds begins with. A class of its own makes itself
 * ready in `attach(context)`: from the first tap (`wake`), or at once when
 * given a context to play into, such as one that is not heard but measured.
 * `on` switches it; `ready` is whether a sound played now would be heard.
 */
export class MadeSounds {
  constructor(context = null) {
    this.on = true;
    this.context = null;
    this.live = !context;
  }

  /**
   * Two seconds of noise from `random` (seeded: the same each time), and the way out:
   * `volume`, then one gentle compressor, so that many sounds at once never
   * clip. `soft`, `[keep, white, low]`: mixed with itself through a low-pass
   * that keeps so much of what was, for a noise that is rounder.
   */
  begin(context, { random, soft = null, volume, threshold = -16, attack = 0.004, release = 0.2 }) {
    this.context = context;
    const length = context.sampleRate * 2;
    this.noise = context.createBuffer(1, length, context.sampleRate);
    const data = this.noise.getChannelData(0);
    let under = 0;
    for (let i = 0; i < length; i += 1) {
      const white = random() * 2 - 1;
      if (soft) under = soft[0] * under + (1 - soft[0]) * white;
      data[i] = soft ? soft[1] * white + soft[2] * under : white;
    }
    this.out = context.createGain();
    this.out.gain.value = volume;
    const squeeze = context.createDynamicsCompressor();
    squeeze.threshold.value = threshold;
    squeeze.ratio.value = 4;
    squeeze.attack.value = attack;
    squeeze.release.value = release;
    this.out.connect(squeeze).connect(context.destination);
  }

  /** From a tap: browsers let sound begin only then. */
  wake() {
    if (!this.live) return;
    const Context = ownContext();
    if (!Context) return;
    if (!this.context) this.attach(new Context());
    if (this.context.state === 'suspended') this.context.resume();
  }

  /** Whether a sound played now would be heard. */
  get ready() {
    return Boolean(this.on && this.context && (!this.live || this.context.state === 'running'));
  }
}

/** The same for the quieter pages: notes and noises on one compressor, each with a volume and an attack. */
export class SmallSounds extends MadeSounds {
  attach(context) {
    this.context = context;
    this.out = context.createDynamicsCompressor();
    this.out.connect(context.destination);
  }

  /** A note of `frequency`, from `start` on the context's clock; `bend` is what it ends at, as a share of it. */
  tone(frequency, start, length, { type = 'sine', volume = 0.2, bend = 0, attack = 0.005 } = {}) {
    const c = this.context;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, start);
    if (bend) osc.frequency.exponentialRampToValueAtTime(frequency * bend, start + length);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(volume, start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    osc.connect(gain).connect(this.out);
    osc.start(start);
    osc.stop(start + length + 0.05);
  }
}
