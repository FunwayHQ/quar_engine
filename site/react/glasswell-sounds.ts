/**
 * Glasswell's sounds, made in code with Web Audio as they are played: glass
 * and soft wood, nothing recorded. A cube tapping glass for a move, two for
 * a turn, a dull knock where a piece cannot go, a clink as a piece settles,
 * a rush for a drop, a chime that rises with the layers cleared, a phrase
 * up a step for a new pace and down for the end of a game.
 *
 * Browsers let sound begin only from a tap: `wake()` is called from one.
 */

import type { GameEvent } from './glasswell-game';

/** The notes of the chimes: a pentatonic scale on D, in hertz. */
const SCALE = [587.33, 659.25, 739.99, 880, 987.77, 1174.66, 1318.51, 1479.98, 1760];

export class GlassSounds {
  /** Whether sounds are played (the switch under More). */
  on = true;
  private context: AudioContext | null = null;
  private out: GainNode | null = null;
  private echo: GainNode | null = null;
  private noise: AudioBuffer | null = null;

  /** From a tap: makes the sound's context, or lets it go on after the page was away. */
  wake(): void {
    const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Context) return;
    if (!this.context) this.attach(new Context());
    if (this.context?.state === 'suspended') void this.context.resume();
  }

  /** Whether a sound played now would be heard. */
  get ready(): boolean {
    return Boolean(this.on && this.context && this.context.state === 'running');
  }

  /** The page hidden: the context rests (a phone's speaker otherwise keeps its hum). */
  rest(): void {
    if (this.context?.state === 'running') void this.context.suspend();
  }

  /** A sound for what happened in the game. */
  hear(event: GameEvent): void {
    if (!this.ready) return;
    switch (event.type) {
      case 'move':
        this.tap(2400, 0.16);
        break;
      case 'turn':
        this.tap(2900, 0.16);
        this.tap(3600, 0.12, 0.045);
        break;
      case 'blocked':
        this.knock();
        break;
      case 'land':
        this.clink(0.45);
        break;
      case 'drop':
        this.rush(Math.min(1, 0.35 + event.fell / 8));
        break;
      case 'clear':
        this.chime(event.layers.length);
        break;
      case 'level':
        this.phrase([0, 2, 4, 7], 0.11);
        break;
      case 'over':
        this.phrase([6, 4, 2, 1, 0], 0.16, 0.5);
        break;
      default:
        break;
    }
  }

  private attach(context: AudioContext): void {
    this.context = context;
    const length = context.sampleRate;
    this.noise = context.createBuffer(1, length, context.sampleRate);
    const data = this.noise.getChannelData(0);
    let seed = 7;
    for (let i = 0; i < length; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      data[i] = seed / 0x3fffffff - 1;
    }
    // One gentle compressor for all, and a short echo for the glass to ring in.
    this.out = context.createGain();
    this.out.gain.value = 0.7;
    const squeeze = context.createDynamicsCompressor();
    squeeze.threshold.value = -16;
    squeeze.ratio.value = 4;
    this.out.connect(squeeze).connect(context.destination);
    const delay = context.createDelay(0.5);
    delay.delayTime.value = 0.13;
    const back = context.createGain();
    back.gain.value = 0.28;
    const dull = context.createBiquadFilter();
    dull.type = 'lowpass';
    dull.frequency.value = 3200;
    this.echo = context.createGain();
    this.echo.gain.value = 0.35;
    this.echo.connect(delay);
    delay.connect(dull).connect(back).connect(delay);
    dull.connect(this.out);
  }

  /** A struck glass: a few inharmonic partials, each dying away at its own rate. */
  private glass(frequency: number, loud: number, at: number, ring = 0.5, echo = 0.4): void {
    const ctx = this.context as AudioContext;
    const partials = [[1, 1, 1], [2.32, 0.42, 0.55], [4.25, 0.18, 0.3], [6.63, 0.07, 0.2]];
    for (const [ratio, gain, length] of partials) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = frequency * ratio;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, at);
      env.gain.linearRampToValueAtTime(loud * gain, at + 0.002);
      env.gain.exponentialRampToValueAtTime(0.0001, at + ring * length);
      osc.connect(env).connect(this.out as GainNode);
      if (echo) {
        const send = ctx.createGain();
        send.gain.value = echo;
        env.connect(send).connect(this.echo as GainNode);
      }
      osc.start(at);
      osc.stop(at + ring * length + 0.02);
    }
  }

  private tap(frequency: number, loud: number, after = 0): void {
    const at = (this.context as AudioContext).currentTime + after;
    this.glass(frequency, loud, at, 0.09, 0);
  }

  private knock(): void {
    const ctx = this.context as AudioContext;
    const at = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(190, at);
    osc.frequency.exponentialRampToValueAtTime(110, at + 0.06);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.22, at);
    env.gain.exponentialRampToValueAtTime(0.0001, at + 0.09);
    osc.connect(env).connect(this.out as GainNode);
    osc.start(at);
    osc.stop(at + 0.1);
  }

  private clink(loud: number): void {
    const at = (this.context as AudioContext).currentTime;
    this.glass(1320, loud * 0.5, at, 0.35, 0.25);
    this.thud(0.25, at);
  }

  /** A soft knock of something settling: low, short, filtered noise. */
  private thud(loud: number, at: number): void {
    const ctx = this.context as AudioContext;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    const low = ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = 420;
    const env = ctx.createGain();
    env.gain.setValueAtTime(loud, at);
    env.gain.exponentialRampToValueAtTime(0.0001, at + 0.12);
    source.connect(low).connect(env).connect(this.out as GainNode);
    source.start(at);
    source.stop(at + 0.14);
  }

  /** A piece let fall: a rush of air sweeping down, then it lands. */
  private rush(loud: number): void {
    const ctx = this.context as AudioContext;
    const at = ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 1.4;
    band.frequency.setValueAtTime(2600, at);
    band.frequency.exponentialRampToValueAtTime(320, at + 0.16);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(0.32 * loud, at + 0.04);
    env.gain.exponentialRampToValueAtTime(0.0001, at + 0.18);
    source.connect(band).connect(env).connect(this.out as GainNode);
    source.start(at);
    source.stop(at + 0.2);
    this.thud(0.4 * loud, at + 0.15);
  }

  /** Layers cleared: a chime of as many notes and two, up the scale, brighter for more. */
  private chime(layers: number): void {
    const ctx = this.context as AudioContext;
    const at = ctx.currentTime;
    const notes = Math.min(SCALE.length, layers + 2);
    for (let i = 0; i < notes; i++) this.glass(SCALE[i + Math.min(3, layers - 1)], 0.22, at + i * 0.07, 1.4, 0.7);
    // A shimmer of high noise under it.
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    const high = ctx.createBiquadFilter();
    high.type = 'highpass';
    high.frequency.value = 6000;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(0.06 * layers, at + 0.05);
    env.gain.exponentialRampToValueAtTime(0.0001, at + 0.5);
    source.connect(high).connect(env).connect(this.out as GainNode);
    source.start(at);
    source.stop(at + 0.55);
  }

  /** A short phrase on the scale's notes, `step` seconds apart. */
  private phrase(steps: number[], step: number, loud = 0.2): void {
    const at = (this.context as AudioContext).currentTime;
    steps.forEach((n, i) => this.glass(SCALE[n] / 2, loud, at + i * step, 0.9, 0.5));
  }
}
