/**
 * TestoRace's sounds, made by the browser's Web Audio as they play: big
 * engines that fire cylinder by cylinder, the blower's whine, nitro, springs
 * and thuds, old cars crushed, the kettle's whistle, and an arena full of
 * people. Nothing is recorded or fetched. Begun from a tap (`begin()`), which
 * a browser needs first.
 */
import { KartSounds } from './quar-kart.js?v=5cfce2c113';

/** Each truck's engine: how high it runs, how rough, and its own voice. */
const ENGINES = [
  { pitch: 1, rough: 0.5, bright: 1 },
  { pitch: 0.82, rough: 0.75, bright: 0.75 },
  { pitch: 1.14, rough: 0.35, bright: 1.1 },
  { pitch: 0.92, rough: 0.65, bright: 1.2 },
];

export class TestoSounds extends KartSounds {
  /** How each vehicle's engine sounds, by its number. */
  get voices() { return ENGINES; }

  /** A running engine: pulses of a V8, through its pipes. Yours, and the others' together further off. */
  makeEngine() {
    const audio = this.context;
    const make = (loud) => {
      const real = new Float32Array(17), imag = new Float32Array(17);
      // Eight cylinders that do not fire quite alike: strong on the eighth, with a lope under it.
      [0, 0.34, 0.5, 0.22, 0.85, 0.2, 0.34, 0.16, 1, 0.1, 0.16, 0.08, 0.36, 0.05, 0.08, 0.04, 0.26].forEach((v, k) => { imag[k] = v; real[k] = k % 3 === 1 ? v * 0.5 : 0; });
      const fire = audio.createOscillator();
      fire.setPeriodicWave(audio.createPeriodicWave(real, imag));
      const drive = audio.createWaveShaper();
      drive.curve = Float32Array.from({ length: 257 }, (_, k) => Math.tanh(((k - 128) / 128) * 3.2));
      const pipe = audio.createBiquadFilter();
      Object.assign(pipe, { type: 'lowpass' });
      pipe.Q.value = 1.2;
      const body = audio.createBiquadFilter();
      Object.assign(body, { type: 'peaking' });
      body.frequency.value = 150;
      body.gain.value = 7;
      const level = audio.createGain();
      level.gain.value = 0;
      const whine = audio.createOscillator();
      whine.type = 'triangle';
      const whineLevel = audio.createGain();
      whineLevel.gain.value = 0;
      whine.connect(whineLevel).connect(this.master);
      fire.connect(drive).connect(pipe).connect(body).connect(level).connect(this.master);
      fire.start();
      whine.start();
      return { fire, pipe, level, whine, whineLevel, loud };
    };
    this.engine = { you: make(0.13), others: make(0.045) };
    // The arena: many voices far off, always; and dirt under the tyres; and the nitro's roar.
    const bed = (type, hz, q) => {
      const noise = audio.createBufferSource();
      noise.buffer = this.noise(2.7);
      noise.loop = true;
      const band = audio.createBiquadFilter();
      band.type = type;
      band.frequency.value = hz;
      band.Q.value = q;
      const level = audio.createGain();
      level.gain.value = 0;
      noise.connect(band).connect(level).connect(this.master);
      noise.start();
      return { band, level };
    };
    this.crowd = [bed('bandpass', 540, 1.4), bed('bandpass', 1050, 2)];
    this.dirt = bed('bandpass', 900, 0.7);
    this.nitro = bed('lowpass', 900, 0.6);
    this.revs = 0;
  }

  /** One of the two engines, sounding as truck `id`'s at `revs` (0 to 1). */
  run(engine, id, revs) {
    const now = this.context.currentTime, kind = this.voices[id];
    const set = (param, value, soon) => param.setTargetAtTime(value, now, soon);
    const hz = (15 + revs * 34) * kind.pitch * (1 + (Math.random() - 0.5) * 0.03 * kind.rough * (1 - revs));
    set(engine.fire.frequency, hz, 0.03);
    set(engine.pipe.frequency, (260 + revs * 1900) * kind.bright, 0.05);
    set(engine.level.gain, engine.loud * (0.5 + 0.6 * revs), 0.06);
    set(engine.whine.frequency, hz * 21, 0.03);
    set(engine.whineLevel.gain, engine.loud * 0.07 * revs * revs, 0.06);
  }

  /** Every frame: the engines by how the trucks go, the arena by how it feels. */
  drive(race, running, dt = 0.016) {
    if (!this.engine || this.context.state !== 'running') return;
    const now = this.context.currentTime;
    const set = (param, value, soon = 0.06) => param.setTargetAtTime(value, now, soon);
    if (!running) {
      for (const one of Object.values(this.engine)) { set(one.level.gain, 0, 0.1); set(one.whineLevel.gain, 0, 0.1); }
      for (const one of [...this.crowd, this.dirt, this.nitro]) set(one.level.gain, 0, 0.15);
      return;
    }
    const { you } = race;
    // The revs: they rise with the pedal, higher with the wheels off the ground, and drop as it changes up.
    const speed = Math.abs(you.speed);
    const gears = Math.min(2.99, speed / 0.15);
    const load = Math.abs(you.control.throttle);
    const wants = you.mode === 'air' ? 0.35 + 0.65 * load : Math.min(1, 0.12 + (0.32 + 0.55 * (gears % 1)) * (0.45 + 0.55 * load) + 0.12 * gears * 0.33 + (you.burning ? 0.2 : 0));
    this.revs += (wants - this.revs) * Math.min(1, dt * (wants > this.revs ? 9 : 5));
    this.run(this.engine.you, you.id, this.revs);
    const rival = (race.trucks ?? race.cars).filter((one) => !(one.out > 0)).filter((one) => one !== you).sort((a, b) => Math.hypot(a.p[0] - you.p[0], a.p[2] - you.p[2]) - Math.hypot(b.p[0] - you.p[0], b.p[2] - you.p[2]))[0];
    if (rival) this.run(this.engine.others, rival.id, 0.2 + Math.min(0.75, Math.abs(rival.speed) * 1.9));
    const slip = Math.max(...you.wheels.map((wheel) => (wheel.on ? wheel.slip : 0)));
    set(this.dirt.level.gain, Math.min(0.06, speed * 0.05 + slip * 0.05) * (you.on ? 1 : 0), 0.05);
    set(this.dirt.band.frequency, 700 + speed * 1500, 0.1);
    set(this.nitro.level.gain, you.burning ? 0.2 : 0, 0.05);
    set(this.nitro.band.frequency, you.burning ? 2400 : 500, 0.12);
    const [low, high] = this.crowd;
    set(low.level.gain, 0.012 + 0.07 * race.hype ** 2, 0.25);
    set(high.level.gain, 0.004 + 0.045 * race.hype ** 2, 0.25);
    set(low.band.frequency, 480 + 190 * race.hype, 0.3);
  }

  /** The people: a roar shaped by a mouth's own notes, whoops over it, and horns. */
  cheer(seconds, loud, horns = false) {
    const audio = this.context;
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
    for (let i = 0; i < 4 + seconds * 3; i += 1) { const from = 640 + Math.random() * 700; this.tone('triangle', from, from * (1.25 + Math.random() * 0.4), 0.14 + Math.random() * 0.14, loud * 0.13, 0.06 + Math.random() * seconds * 0.6); }
    if (horns) for (const [f, d] of [[233, 0], [233, 0.22], [311, 0.44]]) { this.tone('sawtooth', f, f, d > 0.4 ? 0.5 : 0.16, loud * 0.32, d); this.tone('sawtooth', f * 1.005, f * 1.005, d > 0.4 ? 0.5 : 0.16, loud * 0.28, d); }
  }

  /** The kettle whistles. */
  whistle(loud) { for (const [f, d] of [[1720, 0], [1755, 0.03]]) { this.tone('sine', f * 0.8, f, 0.22, loud, d); this.tone('sine', f, f * 1.04, 0.7, loud, d + 0.2); } }

  /** What the race says happened, heard: yours in full, the others' further off. */
  hear(events, race) {
    if (!this.context || this.context.state !== 'running') return;
    const you = race.you.id;
    for (const event of events) {
      const mine = event.bot === you;
      const far = mine ? 1 : 0.4;
      const strength = event.strength ?? 0;
      switch (event.type) {
        case 'light': this.tone('square', 392, 392, 0.2, 0.07); this.tone('sine', 392, 392, 0.24, 0.16); break;
        case 'go': this.tone('square', 784, 784, 0.55, 0.08); this.tone('sine', 784, 784, 0.6, 0.18); this.cheer(1.6, 0.07, true); break;
        case 'jump': if (mine) this.rush(300, 1500, 0.4, 0.05); break;
        case 'land':
          this.tone('sine', 120, 34, 0.24, Math.min(0.42, 0.14 + strength * 0.36) * far);
          this.rush(700, 160, 0.16, 0.13 * strength * far);
          if (strength > 0.3) this.tone('triangle', 210, 150, 0.09, 0.05 * far, 0.05);   // the springs
          break;
        case 'crush':
          this.rush(1800, 320, 0.28, 0.24 * far);
          this.tone('sawtooth', 190, 58, 0.24, 0.1 * far);
          for (let k = 0; k < 6; k += 1) this.tone('sine', 2300 + Math.random() * 3400, 2100 + Math.random() * 3000, 0.07, 0.035 * far, 0.02 + Math.random() * 0.22);
          break;
        case 'stunt':
          this.cheer(event.kind === 'wheelie' ? 0.9 : 1.7, (event.kind === 'wheelie' ? 0.04 : 0.08) * (mine ? 1 : 0.7), event.kind.endsWith('flip'));
          if (mine) [523, 659, 784, 1046].forEach((f, i) => this.tone('triangle', f, f, 0.16, 0.09, i * 0.055));
          if (event.bot === 3) this.whistle(0.035 * far);
          break;
        case 'wreck': this.rush(1100, 180, 0.4, 0.2 * far); this.tone('sine', 95, 32, 0.35, 0.3 * far); this.tone('triangle', 330, 208, 0.7, 0.05, 0.15); break;
        case 'right': this.tone('triangle', 130, 420, 0.5, 0.05 * far); break;
        case 'bump':
          if (mine || event.other === you) { this.tone('sine', 150, 55, 0.13, Math.min(0.34, 0.1 + strength)); this.rush(1500, 420, 0.1, 0.12); }
          break;
        case 'wall': if (mine) { this.tone('sine', 120, 45, 0.16, Math.min(0.34, 0.1 + strength)); this.rush(1100, 300, 0.12, 0.12); } break;
        case 'panel': this.tone('square', 640, 420, 0.06, 0.035 * far); this.tone('triangle', 900, 520, 0.14, 0.07 * far, 0.03); this.tone('triangle', 780, 610, 0.1, 0.05 * far, 0.34); break;
        case 'find':
          if (!mine) break;
          if (event.what === 'nitro') { this.rush(600, 3600, 0.35, 0.09); this.tone('sine', 660, 1320, 0.24, 0.09); } else [880, 1175, 1760].forEach((f, i) => this.tone('sine', f, f, 0.14, 0.09, i * 0.07));
          break;
        case 'lap': if (mine) { this.tone('triangle', 659, 659, 0.12, 0.11); this.tone('triangle', 988, 988, 0.22, 0.11, 0.1); } break;
        case 'finish':
          if (event.place === 1) {
            this.cheer(3.6, 0.1, true);
            // The fireworks: up, and off.
            for (let k = 0; k < 9; k += 1) { this.rush(900, 2600, 0.5, 0.025, 0.2 + k * 0.42); this.tone('sine', 90, 30, 0.4, 0.17, 1 + k * 0.42); this.rush(3000, 300, 0.6, 0.07, 1 + k * 0.42); }
          }
          if (mine) { [392, 523, 659, 784].forEach((f, i) => this.tone('triangle', f, f, 0.24, 0.13, i * 0.12)); if (event.place === 1) [1046, 1318, 1568].forEach((f, i) => this.tone('sine', f, f, 0.4, 0.08, 0.52 + i * 0.09)); }
          break;
        default: break;
      }
    }
  }
}
