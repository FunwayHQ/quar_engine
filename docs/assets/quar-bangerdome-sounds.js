/**
 * Bangerdome's sounds, made by the browser's Web Audio as they play: nine
 * engines of their own, crashes with tin and glass in them, every weapon and
 * every trick, what topples and what sinks, and the dome's viewers.
 * TestoRace's sounds are under it. Nothing is recorded or fetched.
 */
import { TestoSounds } from './quar-testorace-sounds.js?v=1b34ac8e92';
import { KINDS } from './quar-bangerdome-drive.js?v=a152df3aa7';

/** Each one's engine, by `KINDS`: how high it runs, how rough, how bright. The van putters, the tractor thumps. */
const VOICES = Object.fromEntries(Object.entries({
  quar: [1, 0.5, 1], dill: [0.82, 0.75, 0.75], granny: [1.14, 0.35, 1.1], kettle: [0.92, 0.65, 1.2], duke: [1.05, 0.15, 0.7],
  tow: [0.78, 0.6, 0.85], fire: [0.66, 0.5, 0.8], plough: [0.5, 1, 0.65], van: [1.75, 0.95, 1.5],
}).map(([id, [pitch, rough, bright]]) => [KINDS.findIndex((kind) => kind.id === id), { pitch, rough, bright }]));

/** The same thing is not heard again within so long, in seconds: eight cars make many knocks at once. */
const APART = { bang: 0.06, wall: 0.1, knocked: 0.05, shot: 0.05, crush: 0.1, smashed: 0.06, panel: 0.08, lava: 0.5 };

export class BangerSounds extends TestoSounds {
  get voices() { return VOICES; }

  /** Something goes off. */
  boom(loud, long = 0.7) {
    this.tone('sine', 110, 26, long * 0.8, loud);
    this.rush(2600, 120, long, loud * 0.75);
    this.rush(5200, 900, long * 0.3, loud * 0.35);
  }

  /** Tin and glass. */
  crash(loud, strength) {
    this.tone('sine', 170, 48, 0.18, loud);
    this.rush(2400, 420, 0.14 + strength * 0.22, loud * 0.75);
    for (let k = 0; k < 2 + strength * 9; k += 1) { const f = 1100 + Math.random() * 4200; this.tone(k % 2 ? 'triangle' : 'sine', f, f * 0.86, 0.05 + Math.random() * 0.1, loud * 0.17, Math.random() * (0.08 + strength * 0.3)); }
  }

  boing(loud, from = 130, wait = 0) { for (let k = 0; k < 3; k += 1) this.tone('triangle', from * (1 + k * 0.1), from * (2.6 - k * 0.5), 0.13, loud * (1 - k * 0.25), wait + k * 0.11); }

  /** What the bout, or its tape, says happened: louder the nearer it is to yours. `slow` when it is shown again. */
  hear(events, bout, { slow = false } = {}) {
    if (!this.context || this.context.state !== 'running') return;
    const now = this.context.currentTime, { you } = bout;
    this.last ??= {};
    for (const event of events) {
      const { type, at } = event;
      const strength = event.strength ?? 0;
      const mine = event.id === you.id || event.other === you.id;
      const far = at ? Math.hypot(at[0] - you.p[0], at[2] - you.p[2]) : 0;
      const near = mine ? 1 : slow ? 0.8 : 0.24 + 0.5 * Math.max(0, 1 - far / 0.45);
      const key = type === 'burst' ? `burst ${event.how}` : type;
      if (now - (this.last[key] ?? -9) < (APART[type] ?? 0.03)) continue;
      this.last[key] = now;
      switch (type) {
        case 'light': this.tone('square', 330, 330, 0.2, 0.07); this.tone('sine', 330, 330, 0.24, 0.16); break;
        case 'go': this.tone('square', 660, 660, 0.6, 0.09); this.tone('sawtooth', 220, 220, 0.6, 0.07); this.cheer(1.8, 0.07, true); break;
        case 'bang': if (strength > 0.05) this.crash(Math.min(0.4, 0.08 + strength * 0.55) * near, Math.min(1, strength * 1.6)); break;
        case 'wall': if (mine || strength > 0.25) { this.tone('sine', 120, 42, 0.18, Math.min(0.34, 0.1 + strength) * near); this.rush(1100, 280, 0.14, 0.12 * near); } break;
        case 'crush': this.rush(1800, 320, 0.26, 0.2 * near); this.tone('sawtooth', 190, 58, 0.24, 0.08 * near); break;
        case 'knocked': {
          const deep = { barrel: [210, 96, 'triangle'], tyre: [130, 72, 'sine'], cone: [420, 220, 'triangle'], crate: [260, 120, 'square'] }[event.what] ?? [180, 80, 'triangle'];
          this.tone(deep[2], deep[0], deep[1], 0.12, Math.min(0.14, 0.04 + strength * 0.3) * near);
          break;
        }
        case 'smashed':
          this.rush(3200, 500, 0.24, 0.16 * near);
          for (let k = 0; k < 5; k += 1) this.tone('square', 180 + Math.random() * 260, 90 + Math.random() * 90, 0.06, 0.04 * near, Math.random() * 0.2);
          if (event.what === 'fountain') this.rush(900, 5200, 0.9, 0.1 * near);
          break;
        case 'topples': this.tone('sawtooth', 90, 62, 0.45, 0.05 * near); break;
        case 'fallen':
          if (event.what === 'tower') {
            this.boom(0.34, 1.6);
            // Its bell, on the way down.
            for (const [f, l] of [[392, 0.12], [784, 0.07], [1108, 0.05], [1576, 0.03]]) this.tone('sine', f, f * 0.995, 2.4, l, 0.1);
            this.cheer(2.2, 0.08);
          } else { this.tone('sine', 140, 50, 0.2, 0.16 * near); this.rush(1500, 300, 0.2, 0.1 * near); }
          break;
        case 'panel': this.tone('square', 640, 420, 0.06, 0.04 * near); this.tone('triangle', 900, 520, 0.14, 0.09 * near, 0.03); this.tone('triangle', 780, 610, 0.1, 0.06 * near, 0.34); break;
        case 'use': this.uses(event.what, near); break;
        case 'trick': this.tricks(event.what, near); break;
        case 'burst': this.bursts(event.how, near); break;
        case 'shot': this.rush(4200, 700, 0.05, 0.12 * near); this.tone('square', 190, 80, 0.05, 0.07 * near); if (event.hit !== null) this.tone('triangle', 1900 + Math.random() * 900, 1300, 0.06, 0.05 * near, 0.03); break;
        case 'tangled': this.boing(0.09 * near, 90); this.rush(700, 260, 0.3, 0.09 * near); break;
        case 'hooked': for (let k = 0; k < 7; k += 1) this.tone('triangle', 1500 + Math.random() * 900, 1200, 0.045, 0.07 * near, k * 0.035); this.tone('square', 520, 340, 0.12, 0.06 * near, 0.26); break;
        case 'out':
          this.boom((slow ? 0.5 : 0.44) * Math.max(0.55, near), 1.3);
          this.crash(0.3 * near, 1);
          this.cheer(1.7, 0.075, event.by === you.id);
          if (event.by === you.id && !slow) [523, 659, 784, 1046].forEach((f, i) => this.tone('triangle', f, f, 0.16, 0.1, 0.1 + i * 0.055));
          if (event.id === you.id && !slow) [392, 330, 262, 196].forEach((f, i) => this.tone('triangle', f, f * 0.97, 0.22, 0.1, 0.15 + i * 0.14));
          break;
        case 'find':
          if (!mine) break;
          if (event.what === 'nitro') { this.rush(600, 3600, 0.35, 0.09); this.tone('sine', 660, 1320, 0.24, 0.09); } else if (event.what === 'repair') [880, 1175, 1760].forEach((f, i) => this.tone('sine', f, f, 0.14, 0.09, i * 0.07));
          else { this.tone('square', 220, 220, 0.07, 0.06); this.tone('square', 330, 330, 0.12, 0.07, 0.08); this.rush(2400, 3800, 0.06, 0.08, 0.02); }
          break;
        case 'roof': this.tone('sine', 95, 40, 0.3, 0.22 * near); this.rush(1300, 260, 0.35, 0.14 * near); break;
        case 'right': this.tone('triangle', 130, 420, 0.5, 0.05 * near); break;
        case 'hoist': for (let k = 0; k < 12; k += 1) this.tone('square', 150 + k * 9, 150 + k * 9, 0.05, 0.022 * near, k * 0.12); break;
        case 'lands': this.tone('sine', 120, 36, 0.24, 0.24 * near); this.tone('triangle', 210, 150, 0.09, 0.05 * near, 0.05); break;
        case 'fell': this.tone('sine', 900, 170, 0.45, 0.07 * near); this.crash(0.3 * near, 0.7); break;
        case 'lava': this.rush(5200, 2400, 0.55, 0.12 * near); this.tone('sine', 70, 48, 0.4, 0.12 * near); break;
        case 'sinks': this.rush(3000, 500, 0.7, 0.07 * near); break;
        case 'crane': this.tone('sawtooth', 70, 130, 0.5, 0.05 * near); break;
        case 'grabbed': this.tone('square', 330, 180, 0.09, 0.12 * near); this.tone('triangle', 1250, 900, 0.3, 0.08 * near); for (let k = 0; k < 8; k += 1) this.tone('sawtooth', 62, 62, 0.08, 0.035 * near, 0.1 + k * 0.1); break;
        case 'dropped': this.tone('square', 180, 90, 0.08, 0.08 * near); break;
        case 'twice': for (let k = 0; k < 3; k += 1) { this.tone('sawtooth', 440, 620, 0.3, 0.09, k * 0.42); this.tone('square', 220, 310, 0.3, 0.05, k * 0.42); } break;
        case 'last': this.tone('square', event.n <= 3 ? 880 : 660, event.n <= 3 ? 880 : 660, 0.08, 0.06); break;
        case 'won':
          this.cheer(3.8, 0.11, true);
          for (let k = 0; k < 9; k += 1) { this.rush(900, 2600, 0.5, 0.022, 0.2 + k * 0.38); this.tone('sine', 90, 30, 0.4, 0.15, 0.9 + k * 0.38); this.rush(3000, 300, 0.6, 0.06, 0.9 + k * 0.38); }
          (event.id === you.id ? [392, 523, 659, 784, 1046] : [392, 440, 392]).forEach((f, i) => this.tone('triangle', f, f, 0.24, 0.13, i * 0.12));
          break;
        default: break;
      }
    }
  }

  uses(what, near) {
    if (what === 'rockets') { this.rush(700, 4600, 0.55, 0.2 * near); this.tone('sawtooth', 130, 420, 0.4, 0.05 * near); } else if (what === 'mines') { this.tone('square', 260, 150, 0.08, 0.08 * near); this.tone('sine', 1500, 1500, 0.07, 0.07 * near, 0.4); } else if (what === 'fireworks') for (let k = 0; k < 7; k += 1) this.tone('sine', 700 + k * 90, 2300 + Math.random() * 900, 0.4, 0.035 * near, k * 0.05);
    else if (what === 'oil') for (let k = 0; k < 4; k += 1) this.tone('sine', 190 - k * 14, 95, 0.11, 0.13 * near, k * 0.1);
    else if (what === 'glove') this.boing(0.12 * near, 150);
    else if (what === 'magnet') for (const f of [98, 147, 196]) this.tone('sawtooth', f, f * 1.12, 2.4, 0.028 * near);
  }

  tricks(what, near) {
    if (what === 'bounce') this.boing(0.16 * near, 105);
    else if (what === 'pickles') for (let k = 0; k < 3; k += 1) { this.tone('sine', 150, 60, 0.14, 0.24 * near, k * 0.2); this.rush(700, 1500, 0.12, 0.08 * near, k * 0.2); } else if (what === 'knitting') { this.rush(900, 2600, 0.3, 0.12 * near); for (let k = 0; k < 6; k += 1) this.tone('square', 2100, 1900, 0.025, 0.035 * near, k * 0.05); } else if (what === 'steam') { this.whistle(0.055 * near); this.rush(4200, 6200, 1.6, 0.14 * near); } else if (what === 'cork') { this.tone('sine', 380, 90, 0.09, 0.34 * near); this.rush(5200, 7200, 0.9, 0.09 * near, 0.05); } else if (what === 'hook') this.rush(500, 1900, 0.16, 0.12 * near);
    else if (what === 'hose') { this.rush(1500, 2900, 1.9, 0.18 * near); this.tone('sawtooth', 660, 880, 0.35, 0.04 * near); this.tone('sawtooth', 880, 660, 0.35, 0.04 * near, 0.36); } else if (what === 'lift') { this.tone('sawtooth', 52, 88, 1.1, 0.13 * near); this.tone('square', 311, 311, 0.35, 0.05 * near); } else if (what === 'whirl') { this.tone('triangle', 220, 980, 1.2, 0.08 * near); this.tone('triangle', 980, 300, 1.1, 0.07 * near, 1.2); }
  }

  bursts(how, near) {
    if (how === 'rocket') this.boom(0.36 * near, 0.8);
    else if (how === 'mine') this.boom(0.42 * near, 0.95);
    else if (how === 'pickle') { this.tone('sine', 210, 60, 0.14, 0.24 * near); this.rush(1500, 360, 0.22, 0.2 * near); this.rush(500, 180, 0.3, 0.12 * near, 0.05); } else if (how === 'firework') { this.tone('sine', 130, 46, 0.2, 0.12 * near); for (let k = 0; k < 6; k += 1) this.rush(5200, 2800, 0.04, 0.07 * near, 0.06 + Math.random() * 0.4); } else if (how === 'bounce') { this.tone('sine', 88, 24, 0.55, 0.42 * near); this.rush(420, 90, 0.5, 0.2 * near); } else if (how === 'glove') { this.tone('sine', 240, 62, 0.13, 0.36 * near); this.rush(2600, 600, 0.08, 0.24 * near); } else if (how === 'cork') { this.tone('triangle', 620, 240, 0.08, 0.16 * near); }
  }
}
