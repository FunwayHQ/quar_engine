import type { Happened } from './rules';

// [sound]
let context: AudioContext | null = null;

/** From a tap: a browser lets a page make sound only after one. */
export function wakeSound() {
  context ??= new AudioContext();
  if (context.state === 'suspended') void context.resume();
}

/** A note for each thing that happens, made as it plays. */
const NOTES: Record<Happened, [hertz: number, seconds: number]> = {
  start: [660, 0.15],
  move: [1800, 0.04],
  turn: [2400, 0.05],
  land: [330, 0.12],
  clear: [880, 0.5],
  over: [196, 0.9],
};

export function play(what: Happened) {
  if (!context || context.state !== 'running') return;
  const [hertz, seconds] = NOTES[what];
  const now = context.currentTime;
  const tone = context.createOscillator();
  tone.type = what === 'clear' ? 'triangle' : 'sine';
  tone.frequency.setValueAtTime(hertz, now);
  if (what === 'clear') {
    // Up an octave as it rings.
    tone.frequency.exponentialRampToValueAtTime(hertz * 2,
      now + seconds / 2);
  }
  // Struck, then dying away: no click at either end.
  const loud = context.createGain();
  loud.gain.setValueAtTime(0.0001, now);
  loud.gain.exponentialRampToValueAtTime(0.25, now + 0.005);
  loud.gain.exponentialRampToValueAtTime(0.0001, now + seconds);
  tone.connect(loud).connect(context.destination);
  tone.start(now);
  tone.stop(now + seconds + 0.02);
}
// [/sound]
