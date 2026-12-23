/**
 * Gyrolane's sounds, made by the browser's Web Audio as they play: your
 * robot's motor, rising with its speed and wavering as it wobbles, the four
 * robots' chirps, each in a voice of its own, hops, somersaults, falls, the
 * pick-ups, the crowd, the start lights and the finish. Nothing is recorded
 * or fetched. Begun from a tap (`begin()`), which a browser needs first.
 */

import { KartSounds } from './quar-kart.js?v=a8191ec9b7';
import { ROBOTS } from './quar-gyrolane-race.js?v=62b72d498a';

/** What a robot says: notes in semitones above its own, each `[from, to, seconds]`. */
const WORDS = {
  happy: [[0, 5, 0.07], [5, 12, 0.09], [12, 17, 0.13]],
  proud: [[0, 0, 0.09], [4, 4, 0.08], [7, 12, 0.2]],
  angry: [[-7, -9, 0.1], [-6, -12, 0.17]],
  dizzy: [[9, 2, 0.13], [7, -1, 0.14], [4, -5, 0.2]],
  scared: [[14, 17, 0.05], [13, 16, 0.05], [14, 18, 0.05], [12, 9, 0.09]],
  keen: [[0, 7, 0.08], [7, 7, 0.07]],
  hop: [[2, 14, 0.09]],
};

export class GyroSounds extends KartSounds {
  constructor() {
    super();
    this.spoke = {};
  }

  /** Your motor: a whine that goes with the wheel, and the gyro's steady hum under it. */
  makeEngine() {
    const audio = this.context;
    const make = (type, gain) => { const osc = audio.createOscillator(); osc.type = type; const level = audio.createGain(); level.gain.value = gain; osc.connect(level); osc.start(); return { osc, level }; };
    const whine = make('triangle', 0.6);
    const over = make('sawtooth', 0.16);
    const hum = make('sine', 0);
    // What makes it waver: a slow swing of the pitch, as deep as it wobbles.
    const sway = make('sine', 0);
    sway.osc.frequency.value = 11;
    const filter = audio.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1400;
    const level = audio.createGain();
    level.gain.value = 0;
    whine.level.connect(filter);
    over.level.connect(filter);
    filter.connect(level).connect(this.master);
    hum.level.connect(this.master);
    sway.level.connect(whine.osc.frequency);
    sway.level.connect(over.osc.frequency);
    this.engine = { whine, over, hum, sway, filter, level };
  }

  /** Every frame: your motor by how fast your robot goes and how well it stands. */
  drive(state, running) {
    if (!this.engine || this.context.state !== 'running') return;
    const now = this.context.currentTime;
    const { whine, over, hum, sway, filter, level } = this.engine;
    if (!running) {
      level.gain.setTargetAtTime(0, now, 0.08);
      hum.level.gain.setTargetAtTime(0, now, 0.2);
      return;
    }
    const standing = state.mode === 'ride' || state.mode === 'air';
    const speed = Math.abs(state.speed) * (state.mode === 'air' ? 1.25 : 1);
    const pitch = 130 + speed * 460 + (state.boost > 0 ? 90 : 0);
    whine.osc.frequency.setTargetAtTime(pitch, now, 0.05);
    over.osc.frequency.setTargetAtTime(pitch * 3.01, now, 0.05);
    sway.level.gain.setTargetAtTime((1 - state.balance) * 60 + (state.shaken > 0 ? 45 : 0), now, 0.05);
    filter.frequency.setTargetAtTime(700 + speed * 2100, now, 0.08);
    level.gain.setTargetAtTime(standing ? 0.012 + speed * 0.05 : 0, now, 0.08);
    hum.osc.frequency.setTargetAtTime(standing ? 294 : 120, now, 0.25);
    hum.level.gain.setTargetAtTime(0.007, now, 0.2);
  }

  /** Robot `n` says a word, quieter where it is not yours. */
  say(n, word, delay = 0) {
    const audio = this.context;
    if (!audio || audio.state !== 'running') return;
    const now = audio.currentTime;
    if ((this.spoke[n] ?? -1) > now - 0.35) return;
    this.spoke[n] = now;
    const voice = 520 * ROBOTS[n].voice;
    const loud = n === 0 ? 0.075 : 0.036;
    let at = now + 0.01 + delay;
    const mouth = audio.createBiquadFilter();
    mouth.type = 'bandpass';
    mouth.Q.value = 1.4;
    mouth.frequency.value = Math.min(3200, voice * 2.6);
    mouth.connect(this.master);
    for (const [from, to, seconds] of WORDS[word]) {
      const osc = audio.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(voice * 2 ** (from / 12), at);
      osc.frequency.exponentialRampToValueAtTime(voice * 2 ** (to / 12), at + seconds);
      const gain = audio.createGain();
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(loud, at + seconds * 0.2);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
      osc.connect(gain).connect(mouth);
      osc.start(at);
      osc.stop(at + seconds + 0.02);
      at += seconds * 0.86;
    }
  }

  /** The crowd: a roar shaped by a mouth's own notes, with a few whoops over it. */
  cheer(seconds, loud) {
    const audio = this.context;
    if (!audio || audio.state !== 'running') return;
    const at = audio.currentTime + 0.02;
    const source = audio.createBufferSource();
    source.buffer = this.noise(seconds + 0.1);
    for (const [hz, q, gain] of [[620, 3, 1], [1120, 4, 0.7], [2500, 5, 0.25]]) {
      const band = audio.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = hz;
      band.Q.value = q;
      const level = audio.createGain();
      level.gain.setValueAtTime(0.0001, at);
      level.gain.exponentialRampToValueAtTime(loud * gain, at + 0.16);
      level.gain.setValueAtTime(loud * gain, at + seconds * 0.45);
      level.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
      source.connect(band).connect(level).connect(this.master);
    }
    source.start(at);
    for (let i = 0; i < 3 + seconds * 2; i += 1) {
      const from = 640 + Math.random() * 700;
      this.tone('triangle', from, from * (1.25 + Math.random() * 0.4), 0.14 + Math.random() * 0.14, loud * 0.16, 0.06 + Math.random() * seconds * 0.6);
    }
  }

  /** What the race says happened, heard: yours in full, the others' further off. */
  hear(events, you = 0) {
    for (const event of events) {
      const mine = event.bot === you;
      const far = mine ? 1 : 0.35;
      const strength = event.strength ?? 0;
      switch (event.type) {
        case 'light': this.tone('sine', 523, 523, 0.18, 0.2); break;
        case 'go': this.tone('sine', 1046, 1046, 0.45, 0.24); this.tone('triangle', 1568, 1568, 0.35, 0.08); this.cheer(1.2, 0.05); this.say(you, 'keen', 0.12); break;
        case 'pad': if (mine) this.tone('triangle', 880, 1320, 0.12, 0.08); break;
        case 'boost': if (mine) this.rush(500, 3000, 0.5, 0.17); break;
        case 'cell': if (mine) { this.tone('sine', 1320, 1320, 0.09, 0.11); this.tone('sine', 1760, 1760, 0.14, 0.09, 0.07); } break;
        case 'item': if (mine) { this.tone('triangle', 784, 784, 0.1, 0.09); this.tone('triangle', 1175, 1175, 0.18, 0.09, 0.08); } break;
        case 'use':
          if (event.item === 'spring') { this.tone('triangle', 170, 760, 0.34, 0.14 * far); this.tone('sine', 340, 1500, 0.3, 0.06 * far, 0.02); }
          if (event.item === 'magnet') { this.tone('sawtooth', 96, 190, 1.1, 0.05 * far); this.tone('sine', 192, 384, 1.1, 0.08 * far); }
          if (event.item === 'pulse') { this.tone('sine', 420, 70, 0.6, 0.22 * far); this.rush(2600, 300, 0.5, 0.1 * far); }
          break;
        case 'hop': this.tone('sine', 230, 520, 0.13, 0.09 * far); if (mine && Math.random() < 0.3) this.say(you, 'hop'); break;
        case 'flip': this.rush(600, 2400, 0.34, 0.11 * far); break;
        case 'stunt':
          if (mine) { [784, 988, 1318].forEach((f, i) => this.tone('triangle', f, f, 0.16, 0.1, i * 0.06)); this.cheer(1.1, 0.055); }
          this.say(event.bot, 'happy', 0.1);
          break;
        case 'dodge': if (mine) { this.tone('triangle', 988, 1318, 0.12, 0.09); this.say(you, 'happy', 0.08); } break;
        case 'land': if (strength > 0.1) { this.tone('sine', 150, 62, 0.1, Math.min(0.24, 0.08 + strength * 0.25) * far); this.rush(900, 400, 0.06, 0.04 * far); } break;
        case 'bump':
          if (mine || event.other === you) { this.tone('sine', 190, 90, 0.08, Math.min(0.26, 0.08 + strength * 0.5)); this.rush(2200, 1200, 0.05, 0.06); }
          if (strength > 0.2) this.say(mine ? event.other : event.bot, 'angry', 0.05);
          break;
        case 'rail': if (mine) { this.rush(3400, 2200, 0.09, 0.07); this.tone('square', 300, 220, 0.05, 0.02); } break;
        case 'shaken': this.tone('sine', 660, 330, 0.5, 0.07 * far); this.say(event.bot, 'scared'); break;
        case 'fall': this.rush(1500, 500, 0.25, 0.1 * far); this.say(event.bot, 'dizzy', 0.12); break;
        case 'thud': this.tone('triangle', 260 * ROBOTS[event.bot].voice ** 0.4, 90, 0.08, Math.min(0.2, 0.05 + strength * 0.25) * far); this.tone('square', 1900, 1500, 0.025, 0.02 * far); break;
        case 'rise': if (mine) this.tone('triangle', 180, 520, 0.45, 0.05); break;
        case 'back': if (mine) { this.tone('sine', 1318, 659, 0.22, 0.07); this.tone('sine', 659, 1318, 0.24, 0.07, 0.34); } break;
        case 'lap':
          if (!mine) break;
          this.tone('triangle', 784, 784, 0.12, 0.11);
          this.tone('triangle', 1046, 1046, 0.2, 0.11, 0.1);
          break;
        case 'finish':
          if (!mine) break;
          [523, 659, 784, 1046].forEach((f, i) => this.tone('triangle', f, f, 0.22, 0.13, i * 0.11));
          if (event.place === 1) [1318, 1568, 2093].forEach((f, i) => this.tone('sine', f, f, 0.35, 0.08, 0.5 + i * 0.09));
          this.cheer(event.place === 1 ? 3 : 1.8, event.place === 1 ? 0.09 : 0.05);
          this.say(you, event.place === 1 ? 'proud' : 'happy', 0.3);
          break;
        default: break;
      }
    }
  }
}
