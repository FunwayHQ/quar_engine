/**
 * The hoop demo's A-Frame components. The hoop itself (its board, rim,
 * bracket, net and balls, their light and the shadows they cast on the
 * wall and the floor) is A-Frame markup in the page, made of A-Frame's own
 * shapes; what is here is what A-Frame has no shape or component for:
 *
 * - `hoop-game` (on the hoop's entity, the balls its children): balls
 *   thrown, flying, bouncing off the rim, the board, the wall behind the
 *   hoop, the floor and whatever surfaces the session has found, and
 *   counted when they drop through the rim. It works in the hoop's own
 *   metres, so that the hoop and everything round it keep their sizes
 *   whatever the world's units, and the balls go where the hoop goes when
 *   the tracking puts it right.
 * - `hoop-net`: the net (an `a-cone` with a lattice drawn on it) pushed
 *   out by a ball going through it, and swinging after.
 * - `hoop-board`: the board's front, drawn on a canvas, with the balls made
 *   so far in lit segments.
 *
 * The page paints the canvases the A-Frame markup takes as pictures
 * (`paintBall`, `paintNet`, `paintBoard`) before the scene starts, and
 * hands `hoop-game` the session (`game.session`). Lengths are metres at
 * the hoop's own size (`HOOP`): a page makes the hoop's entity larger or
 * smaller as a whole.
 *
 *   registerHoop(AFRAME);
 *   <a-entity hoop-game="balls: .ball"> ... </a-entity>
 */

/** The hoop's measures, in metres, in its own axes: its origin on the wall, +Z out of it, +Y up. */
export const HOOP = Object.freeze({
  /** The board: its width and height, and how far it stands off the wall, front and back. */
  board: Object.freeze({ width: 0.46, height: 0.3, back: 0.02, front: 0.035 }),
  /** The rim: the middle of its round bar, its radius to the bar's middle, and the bar's own radius. */
  rim: Object.freeze({ y: -0.1, z: 0.19, radius: 0.1225, bar: 0.008 }),
  /** The net: how far it hangs below the rim, and its radius at the bottom. */
  net: Object.freeze({ depth: 0.2, bottom: 0.08 }),
  /** A mini ball's radius. */
  ball: 0.07,
});

/** Throws, and how a ball flies and bounces (metres and seconds). */
const GRAVITY = 9.81;
/** How much of its speed into a thing a ball keeps when it bounces off it. */
const BOUNCE = Object.freeze({ floor: 0.72, board: 0.6, rim: 0.5, wall: 0.55, surface: 0.6 });
/** How much of its speed along a thing a ball keeps when it bounces off it. */
const GRIP = 0.85;
/** Slower than this into a floor, it stops bouncing and rolls. */
const SETTLES = 0.35;
/** The air's slowing: a share of the speed a second. */
const AIR = 0.08;
/** Inside the net, the ball is slowed by this share a second. */
const NET_SLOWS = 3;
/** The longest step of a flight, seconds: a ball at 8 m/s goes 2 cm in it. */
const STEP_S = 1 / 400;
/**
 * A frame's time counted at most, seconds: down to two frames a second the
 * balls keep real time (on a slow phone, as a phone's browser draws at five
 * or ten frames a second, they flew in slow motion when a frame counted
 * 0.05 s), and a page held up longer (a hidden tab) does not send them off.
 */
const LONGEST_FRAME_S = 0.5;
/** How long a ball lies still (on the floor, a table, the rim), or flies at most, before it goes, seconds. */
const RESTS_S = 1.2;
const FLIES_S = 9;
/** Further than this from the hoop, a ball is gone, metres. */
const FARTHEST_M = 12;
/** Where a ball leaves the hand: ahead of the camera, and below it, metres. */
const HAND_AHEAD = 0.25;
const HAND_BELOW = 0.12;
/** A throw's rise above the straight line to the rim, radians, and the least and most it may leave the hand at. */
const ARC = 0.85;
const LEAST_RISE = 0.85;
const MOST_RISE = 1.25;
/** Within this of the way to the rim, a throw is turned half way towards it (radians). */
const AIM_HELP = (6 * Math.PI) / 180;
/** A tap's throw varies by this much in speed (a share) and heading (radians). */
const TAP_SPEED = 0.01;
const TAP_HEADING = (1 * Math.PI) / 180;
/** A swipe at this many screen heights a second throws just far enough to reach the rim. */
export const SWIPE_REACHES = 2.5;
/**
 * How a swipe's speed changes the throw's: the swipe's against
 * `SWIPE_REACHES`, to this power (twice as fast a swipe, 4% faster a
 * throw, which goes about 8% further), and kept within these.
 */
const SWIPE_POWER = 0.06;
const SWIPE_LEAST = 0.85;
const SWIPE_MOST = 1.15;
/** How much a swipe's slant turns the throw: a share of its angle off straight up, and the most. */
const SWIPE_TURN = 0.5;
const SWIPE_MOST_TURN = (25 * Math.PI) / 180;
/** The floor taken to be there, below where the phone started, until one is found (metres). */
export const ASSUMED_PHONE_HEIGHT = 1.4;
/** The hoop's wall, as far as balls bounce off it either side and below its middle (metres). */
const WALL_REACH = 2;

/** A small seeded generator (mulberry32). */
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------ pictures

/**
 * A mini basketball's skin on a canvas, laid round a sphere as A-Frame's
 * `a-sphere` takes a picture: orange, pebbled, with its eight panels' seams
 * (two great circles at right angles, and a small circle round each end of
 * the axis they share), and pictures printed on its panels (`prints`, from
 * `ballPrints`: each laid on the sphere about a point between the seams,
 * as the ball's own surface would carry it, shaded by its pebbles).
 */
export function paintBall(canvas, prints = []) {
  const [width, height] = [canvas.width, canvas.height];
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(width, height);
  const random = seeded(23);
  const SEAM = 0.032;
  const laid = prints.map((print) => {
    const c = print.centre;
    const a = print.along;
    // Up on the print: square to both, out of the ball turned to the right.
    const u = [c[1] * a[2] - c[2] * a[1], c[2] * a[0] - c[0] * a[2], c[0] * a[1] - c[1] * a[0]];
    const halfHeight = (print.halfWidth * print.picture.height) / print.picture.width;
    return { ...print, up: u, halfHeight, reach: Math.cos(Math.atan(Math.hypot(print.halfWidth, halfHeight)) + 0.01) };
  });
  for (let y = 0; y < height; y += 1) {
    const theta = (Math.PI * (y + 0.5)) / height;
    for (let x = 0; x < width; x += 1) {
      const phi = (2 * Math.PI * (x + 0.5)) / width;
      // As Three.js's sphere lays its picture round it.
      const d = [-Math.cos(phi) * Math.sin(theta), Math.cos(theta), Math.sin(phi) * Math.sin(theta)];
      const seam = Math.min(Math.abs(d[0]), Math.abs(d[1]), Math.abs(Math.abs(d[2]) - 0.7));
      const pebble = 0.9 + 0.1 * random();
      // A shade towards each seam, where the panels dip into it.
      const dip = Math.min(1, seam / (SEAM * 2.4));
      const at = (y * width + x) * 4;
      if (seam < SEAM) {
        image.data.set([30, 22, 18, 255], at);
        continue;
      }
      const light = pebble * (0.72 + 0.28 * dip);
      let colour = [214, 98, 40];
      for (const print of laid) {
        const facing = d[0] * print.centre[0] + d[1] * print.centre[1] + d[2] * print.centre[2];
        if (facing < print.reach) continue;
        // Where the line from the ball's middle meets the plane touching it
        // at the print's middle: the print as the panel carries it.
        const across = (d[0] * print.along[0] + d[1] * print.along[1] + d[2] * print.along[2]) / facing;
        const upward = (d[0] * print.up[0] + d[1] * print.up[1] + d[2] * print.up[2]) / facing;
        const pu = (across / print.halfWidth) * 0.5 + 0.5;
        const pv = 0.5 - (upward / print.halfHeight) * 0.5;
        if (pu < 0 || pu >= 1 || pv < 0 || pv >= 1) continue;
        const { picture } = print;
        const from = (Math.floor(pv * picture.height) * picture.width + Math.floor(pu * picture.width)) * 4;
        const alpha = picture.data[from + 3] / 255;
        colour = colour.map((value, i) => value * (1 - alpha) + picture.data[from + i] * alpha);
      }
      image.data.set([Math.round(colour[0] * light), Math.round(colour[1] * light), Math.round(colour[2] * light), 255], at);
    }
  }
  ctx.putImageData(image, 0, 0);
}

/**
 * A picture (an SVG or any image the browser reads) drawn `width` pixels
 * wide, as the ball's prints take it.
 */
export async function printPicture(url, width) {
  const picture = new Image();
  picture.src = url;
  await picture.decode();
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = Math.round((width * picture.naturalHeight) / picture.naturalWidth);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

/**
 * Where the ball carries its maker's name and badge: `name` (a wide
 * picture, the QUAR wordmark) on one panel, `badge` (the mark) on the
 * panel opposite, each in the middle of its panel, clear of the seams by
 * about 15 degrees.
 */
export function ballPrints(name, badge) {
  const h = Math.SQRT1_2;
  return [
    { picture: name, centre: [h, h, 0], along: [0, 0, 1], halfWidth: Math.tan((27 * Math.PI) / 180) },
    { picture: badge, centre: [-h, -h, 0], along: [0, 0, -1], halfWidth: Math.tan((19 * Math.PI) / 180) },
  ];
}

/**
 * The net's lattice on a canvas, with nothing between its cords: laid round
 * the cone it is drawn on, repeated round it (`repeat` in its material).
 */
export function paintNet(canvas) {
  const [width, height] = [canvas.width, canvas.height];
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(width, height);
  const CORD = 0.07;
  for (let y = 0; y < height; y += 1) {
    const v = (y + 0.5) / height;
    for (let x = 0; x < width; x += 1) {
      const u = (x + 0.5) / width;
      const a = (u + v * 4) % 1;
      const b = (((u - v * 4) % 1) + 1) % 1;
      const near = Math.min(a, 1 - a, b, 1 - b);
      // The loop that hangs it from the rim.
      const top = v < 0.04;
      const at = (y * width + x) * 4;
      if (near < CORD || top) image.data.set([246, 244, 238, 255], at);
    }
  }
  ctx.putImageData(image, 0, 0);
}

/** The board's front: a millimetre a pixel when the canvas is 460 by 300. */
export function paintBoard(canvas, made = 0) {
  const [width, height] = [canvas.width, canvas.height];
  const ctx = canvas.getContext('2d');
  const mm = width / (HOOP.board.width * 1000);
  ctx.fillStyle = '#f4f5f7';
  ctx.fillRect(0, 0, width, height);
  // A sheen, lighter towards the top.
  const sheen = ctx.createLinearGradient(0, 0, 0, height);
  sheen.addColorStop(0, 'rgba(255,255,255,0.6)');
  sheen.addColorStop(1, 'rgba(210,214,224,0.4)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, width, height);
  // The edge and the square above the rim, in the site's violet.
  ctx.strokeStyle = '#7b3fe4';
  ctx.lineWidth = 12 * mm;
  ctx.strokeRect(9 * mm, 9 * mm, width - 18 * mm, height - 18 * mm);
  const rimY = (HOOP.board.height / 2 - HOOP.rim.y) * 1000 * mm;
  ctx.lineWidth = 9 * mm;
  ctx.strokeRect(width / 2 - 90 * mm, rimY - 140 * mm, 180 * mm, 128 * mm);
  // What has gone in, in lit segments, in a dark panel at the top.
  const panel = { x: width / 2 - 48 * mm, y: 20 * mm, w: 96 * mm, h: 62 * mm };
  ctx.fillStyle = '#1c1530';
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(panel.x, panel.y, panel.w, panel.h, 8 * mm);
  else ctx.rect(panel.x, panel.y, panel.w, panel.h);
  ctx.fill();
  const digits = String(Math.min(made, 99)).padStart(2, '0');
  for (let i = 0; i < 2; i += 1) {
    drawDigit(ctx, digits[i], panel.x + (14 + i * 38) * mm, panel.y + 9 * mm, 30 * mm, 44 * mm, made < 10 && i === 0);
  }
}

/** The segments lit for each digit: top, top right, bottom right, bottom, bottom left, top left, middle. */
const SEGMENTS = {
  0: 0b1111110, 1: 0b0110000, 2: 0b1101101, 3: 0b1111001, 4: 0b0110011,
  5: 0b1011011, 6: 0b1011111, 7: 0b1110000, 8: 0b1111111, 9: 0b1111011,
};

function drawDigit(ctx, digit, x, y, w, h, dim) {
  const t = w * 0.18;
  const lit = SEGMENTS[digit];
  const bars = [
    [x + t, y, w - 2 * t, t], [x + w - t, y + t, t, h / 2 - 1.5 * t], [x + w - t, y + h / 2 + t / 2, t, h / 2 - 1.5 * t],
    [x + t, y + h - t, w - 2 * t, t], [x, y + h / 2 + t / 2, t, h / 2 - 1.5 * t], [x, y + t, t, h / 2 - 1.5 * t],
    [x + t, y + h / 2 - t / 2, w - 2 * t, t],
  ];
  bars.forEach((bar, i) => {
    const on = !dim && (lit >> (6 - i)) & 1;
    ctx.fillStyle = on ? '#ffb84d' : 'rgba(255,184,77,0.1)';
    ctx.fillRect(...bar);
  });
}

// ------------------------------------------------------------------ throws

/**
 * What a swipe says of a throw: `{ power, turn, speed }` (the throw's speed
 * as a share of the speed that reaches the rim, how far it is turned to the
 * right, radians, and the swipe's own speed, view heights a second), or
 * null for a swipe that is not a throw. `whole` is the swipe from where it
 * began (`dx`, `dy` in pixels, up negative), `last` its last part, with
 * how long that took (`ms`), on a view `height` pixels high: a swipe goes
 * up at least 8% of the view, more up than sideways.
 */
export function swipeThrow(whole, last, height) {
  if (!(whole.dy < -0.08 * height) || Math.abs(whole.dx) > 1.2 * Math.abs(whole.dy) || !(last.ms > 0)) return null;
  const speed = Math.max(0, -last.dy) / height / (last.ms / 1000);
  const power = Math.min(SWIPE_MOST, Math.max(SWIPE_LEAST, (Math.max(speed, 1e-3) / SWIPE_REACHES) ** SWIPE_POWER));
  const turn = Math.max(-SWIPE_MOST_TURN, Math.min(SWIPE_MOST_TURN, Math.atan2(whole.dx, -whole.dy) * SWIPE_TURN));
  return { power, turn, speed };
}

/**
 * How fast a ball must leave `from` (a THREE.Vector3), going along `way` (a
 * unit vector along the floor) and rising at `rise` radians, to come down
 * through the height of `target` where it is `along` ahead: worked out by
 * flying it through the air as the game does (gravity, and the air's
 * slowing), halving the range of speeds 30 times.
 */
export function speedThrough(from, target, along, rise) {
  const up = target.y - from.y;
  const flies = (speed) => {
    let x = 0;
    let y = 0;
    let vx = speed * Math.cos(rise);
    let vy = speed * Math.sin(rise);
    const dt = 1 / 240;
    for (let t = 0; t < 6; t += dt) {
      vy -= GRAVITY * dt;
      vx *= 1 - AIR * dt;
      vy *= 1 - AIR * dt;
      x += vx * dt;
      y += vy * dt;
      if (vy < 0 && y < up) return x;
    }
    return x;
  };
  let low = 0.3;
  let high = 30;
  if (flies(high) < along) return high;
  for (let i = 0; i < 30; i += 1) {
    const mid = (low + high) / 2;
    if (flies(mid) < along) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

// ------------------------------------------------------------------ sounds

/** When a run of baskets is cheered, and how loud (0 to 1). */
export function cheerFor(streak) {
  if (streak === 3) return 0.45;
  if (streak === 5) return 0.7;
  if (streak >= 10 && streak % 5 === 0) return 1;
  return 0;
}

/**
 * The game's sounds, made as they are played (Web Audio), nothing
 * recorded: a throw's whoosh, a ball on the floor, on the board or the
 * wall, on the rim, through the net, the chime of a basket, an arcade
 * jingle for a swish, a small crowd's cheer for a run of baskets, and the
 * buzzer of a new game. The live context is made and resumed from a tap
 * (`wake`); `new HoopSounds(context)` plays into another, such as an
 * `OfflineAudioContext` to record them. `play(kind, strength, when)`.
 */
export class HoopSounds {
  constructor(context = null) {
    this.on = true;
    this.context = null;
    this.live = !context;
    if (context) this.attach(context);
  }

  attach(context) {
    this.context = context;
    const length = context.sampleRate * 2;
    this.noise = context.createBuffer(1, length, context.sampleRate);
    const data = this.noise.getChannelData(0);
    const random = seeded(5);
    // Pinkish: white noise through a gentle one-pole low-pass, mixed with itself.
    let low = 0;
    for (let i = 0; i < length; i += 1) {
      const white = random() * 2 - 1;
      low = 0.97 * low + 0.03 * white;
      data[i] = 0.55 * white + 2.2 * low;
    }
    // Everything goes through one gentle compressor, so that a cheer over a
    // bounce over a chime never clips.
    this.out = context.createGain();
    this.out.gain.value = 0.8;
    const squeeze = context.createDynamicsCompressor();
    squeeze.threshold.value = -14;
    squeeze.ratio.value = 4;
    squeeze.attack.value = 0.004;
    squeeze.release.value = 0.2;
    this.out.connect(squeeze).connect(context.destination);
    this.random = seeded(11);
  }

  /** From a tap: browsers let sound begin only then. */
  wake() {
    if (!this.live) return;
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    if (!this.context) this.attach(new Context());
    if (this.context.state === 'suspended') this.context.resume();
  }

  /** Whether a sound played now would be heard. */
  get ready() {
    return Boolean(this.on && this.context && (!this.live || this.context.state === 'running'));
  }

  /**
   * A sound for `kind` (throw, floor, board, wall, surface, rim, net, made,
   * swish, cheer, buzzer), as loud as `strength` (0 to 1), at `when` on the
   * context's clock (now unless given).
   */
  play(kind, strength = 1, when = null) {
    if (!this.ready) return;
    const ctx = this.context;
    const now = when ?? ctx.currentTime;
    const loud = Math.min(1, Math.max(0.05, strength));
    const out = ctx.createGain();
    out.gain.value = loud;
    out.connect(this.out);
    const make = SOUNDS[kind];
    if (make) make({ ctx, now, out, noise: this.noise, random: this.random, loud });
  }
}

/** A tone from `frequency` gliding to `to` over `length` seconds, starting at `level` and dying away. */
function tone({ ctx, now, out }, frequency, to, length, level, type = 'sine', at = 0) {
  const start = now + at;
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, start);
  if (to !== frequency) osc.frequency.exponentialRampToValueAtTime(to, start + length);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(level, start + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  osc.connect(gain).connect(out);
  osc.start(start);
  osc.stop(start + length + 0.02);
}

/** Noise through a band from `low` to `high` Hz, rising in `rise` seconds and dying by `length`. */
function hiss({ ctx, now, out, noise, random }, low, high, length, level, { rise = 0.005, q = 0.8, at = 0, peak = null } = {}) {
  const start = now + at;
  const source = ctx.createBufferSource();
  source.buffer = noise;
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.setValueAtTime(low, start);
  if (peak) {
    band.frequency.exponentialRampToValueAtTime(peak, start + length * 0.45);
    band.frequency.exponentialRampToValueAtTime(high, start + length);
  } else {
    band.frequency.exponentialRampToValueAtTime(high, start + length);
  }
  band.Q.value = q;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(level, start + rise);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  source.connect(band).connect(gain).connect(out);
  source.start(start, random() * 1.2);
  source.stop(start + length + 0.02);
}

/** A run of square-wave notes, as an arcade machine plays them. */
function arcade(sound, notes, step, level) {
  const { ctx, now, out } = sound;
  const soft = ctx.createBiquadFilter();
  soft.type = 'lowpass';
  soft.frequency.value = 3200;
  soft.connect(out);
  notes.forEach((frequency, i) => {
    const start = now + i * step;
    const length = i === notes.length - 1 ? step * 3 : step * 0.9;
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(frequency, start);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(level, start + 0.005);
    gain.gain.setValueAtTime(level, start + length * 0.6);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    osc.connect(gain).connect(soft);
    osc.start(start);
    osc.stop(start + length + 0.02);
  });
}

/**
 * A small crowd: a roar of breath shaped by the formants of an open "ah"
 * and "oh", swelling and falling as voices do, a dozen voices whooping up
 * at pitches of their own, and hands clapping. Louder and longer for a
 * longer run (`loud`).
 */
function cheer(sound) {
  const { ctx, now, out, noise, random, loud } = sound;
  const length = 1.6 + 1.2 * loud;
  // The roar.
  const roar = ctx.createGain();
  roar.gain.setValueAtTime(0.0001, now);
  roar.gain.exponentialRampToValueAtTime(3, now + 0.25);
  roar.gain.setValueAtTime(3, now + length * 0.45);
  roar.gain.exponentialRampToValueAtTime(0.0001, now + length);
  roar.connect(out);
  for (const [frequency, q, level] of [[650, 2.5, 1], [1100, 3, 0.7], [2500, 4, 0.35], [420, 2, 0.6]]) {
    const source = ctx.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = frequency;
    band.Q.value = q;
    // Voices come and go: the band's loudness wanders at a syllable's pace.
    const sway = ctx.createGain();
    sway.gain.setValueAtTime(level, now);
    for (let t = 0.1; t < length; t += 0.12 + random() * 0.15) sway.gain.linearRampToValueAtTime(level * (0.55 + 0.45 * random()), now + t);
    source.connect(band).connect(sway).connect(roar);
    source.start(now, random());
    source.stop(now + length + 0.05);
  }
  // Voices whooping up and falling back.
  const voices = Math.round(6 + 8 * loud);
  for (let i = 0; i < voices; i += 1) {
    const start = now + 0.05 + random() * 0.5;
    const pitch = 160 + random() * 260;
    const hold = 0.5 + random() * (0.6 + loud);
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(pitch, start);
    osc.frequency.exponentialRampToValueAtTime(pitch * (1.35 + 0.3 * random()), start + 0.18);
    osc.frequency.exponentialRampToValueAtTime(pitch * (0.9 + 0.2 * random()), start + hold);
    // A little waver, as a voice has.
    const vibrato = ctx.createOscillator();
    vibrato.frequency.value = 5 + random() * 2;
    const depth = ctx.createGain();
    depth.gain.value = pitch * 0.02;
    vibrato.connect(depth).connect(osc.frequency);
    const vowel = ctx.createBiquadFilter();
    vowel.type = 'bandpass';
    vowel.frequency.value = 700 + random() * 500;
    vowel.Q.value = 3;
    const second = ctx.createBiquadFilter();
    second.type = 'peaking';
    second.frequency.value = 1100 + random() * 900;
    second.gain.value = 9;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.1, start + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + hold);
    osc.connect(vowel).connect(second).connect(gain).connect(out);
    osc.start(start);
    vibrato.start(start);
    osc.stop(start + hold + 0.02);
    vibrato.stop(start + hold + 0.02);
  }
  // Hands clapping, thicker for a longer run.
  const claps = Math.round(length * (10 + 22 * loud));
  for (let i = 0; i < claps; i += 1) {
    const at = 0.1 + random() * (length - 0.4);
    const fade = 1 - at / length;
    hiss(sound, 1100 + random() * 900, 700, 0.03 + random() * 0.02, 0.5 * fade, { rise: 0.002, q: 1.2, at });
  }
}

const SOUNDS = {
  // A rush of air as the ball leaves the hand.
  throw: (s) => hiss(s, 350, 500, 0.32, 2.4, { rise: 0.09, q: 1.1, peak: 1600 }),
  // A ball on something soft underneath (a floor, a table): a low thud.
  floor: (s) => { tone(s, 150, 60, 0.12, 0.9); hiss(s, 900, 300, 0.05, 0.25); },
  surface: (s) => SOUNDS.floor(s),
  // On something hard and hollow: a knock.
  board: (s) => { tone(s, 240, 150, 0.1, 0.7, 'triangle'); hiss(s, 1800, 700, 0.06, 0.3); },
  wall: (s) => { tone(s, 200, 120, 0.09, 0.6, 'triangle'); hiss(s, 1400, 500, 0.05, 0.25); },
  // A steel ring: partials that are not whole multiples, dying at their own rates.
  rim: (s) => {
    for (const [f, level, length] of [[523, 0.35, 0.5], [1307, 0.25, 0.35], [2153, 0.15, 0.25], [3342, 0.08, 0.15]]) tone(s, f, f * 0.995, length, level);
    hiss(s, 4000, 2500, 0.04, 0.2);
  },
  // Cords brushing the ball.
  net: (s) => hiss(s, 2500, 5000, 0.28, 0.5, { rise: 0.04 }),
  // In: two notes.
  made: (s) => {
    tone(s, 784, 784, 0.18, 0.25, 'triangle');
    tone(s, 1175, 1175, 0.3, 0.25, 'triangle', 0.11);
  },
  // In without touching the rim or the board: an arcade machine's run up.
  swish: (s) => arcade(s, [1047, 1319, 1568, 2093], 0.065, 0.11),
  cheer,
  // A new game: the buzzer.
  buzzer: (s) => {
    const { ctx, now, out } = s;
    const soft = ctx.createBiquadFilter();
    soft.type = 'lowpass';
    soft.frequency.value = 2400;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.07, now + 0.01);
    gain.gain.setValueAtTime(0.07, now + 0.62);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.72);
    soft.connect(gain).connect(out);
    for (const f of [131, 139, 196]) {
      const osc = ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.value = f;
      osc.connect(soft);
      osc.start(now);
      osc.stop(now + 0.75);
    }
  },
};

// ------------------------------------------------------------------ components

/** Whether a point (in a plane's own two axes) lies inside a polygon, or within `margin` of it. */
function insideOutline(point, polygon, margin) {
  let inside = false;
  let nearest = Infinity;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const [ax, ay] = polygon[i];
    const [bx, by] = polygon[j];
    if (ay > point[1] !== by > point[1] && point[0] < ((bx - ax) * (point[1] - ay)) / (by - ay) + ax) inside = !inside;
    const ex = bx - ax;
    const ey = by - ay;
    const t = Math.max(0, Math.min(1, ((point[0] - ax) * ex + (point[1] - ay) * ey) / (ex * ex + ey * ey || 1)));
    nearest = Math.min(nearest, Math.hypot(point[0] - ax - t * ex, point[1] - ay - t * ey));
  }
  return inside || nearest < margin;
}

export function registerHoop(aframe) {
  const { THREE } = aframe;
  if (aframe.components['hoop-game']) return;

  aframe.registerComponent('hoop-game', {
    schema: {
      balls: { type: 'selectorAll', default: '.ball' },
      light: { type: 'selector' },
      floorShadow: { type: 'selector' },
    },
    after: ['quar-ar', 'quar-hold'],

    init() {
      /** The AR session, handed over by the page. */
      this.session = null;
      /** The surface the hoop hangs on (its number), left out of what the balls bounce off: the hoop's own wall stands for it. */
      this.wallSurface = null;
      /** A tap's throw varies by so much: 1 as made; 0 for none (the tests). */
      this.jitter = 1;
      this.random = seeded(7);
      this.balls = [];
      this.made = 0;
      this.thrown = 0;
      this.streak = 0;
      this.best = 0;
      this.lastThrow = null;
      this.lastResult = null;
      this.events = [];
      this.local = new THREE.Matrix4();
      this.floorY = null;
      this.planes = [];
      /** The furniture a headset's room setup knows, as boxes in the hoop's axes. */
      this.boxes = [];
      this.lightBase = null;
    },

    /** The balls, made into flights once their entities are there. */
    flights() {
      if (this.balls.length === 0 && this.data.balls) {
        this.balls = Array.from(this.data.balls, (el) => ({
          el, flying: false, p: new THREE.Vector3(), v: new THREE.Vector3(), spin: new THREE.Vector3(), age: 0, still: 0,
          touched: [], entered: false, counted: false, thrownAt: 0,
        }));
        for (const ball of this.balls) ball.el.object3D.visible = false;
      }
      return this.balls;
    },

    /** Back to nothing thrown, no ball in the air. */
    reset() {
      for (const ball of this.flights()) this.land(ball);
      this.made = 0;
      this.thrown = 0;
      this.streak = 0;
      this.lastThrow = null;
      this.lastResult = null;
      this.events = [];
      this.el.emit('hoop-score', { made: 0, thrown: 0, streak: 0, best: this.best, swish: false, reset: true });
    },

    /** The hoop's own axes from the world, in metres (its matrix holds its size). */
    toLocal() {
      this.el.object3D.updateWorldMatrix(true, false);
      return this.local.copy(this.el.object3D.matrixWorld).invert();
    },

    /**
     * Throw from where the camera is, or from a pointer's ray: `{ origin,
     * direction }` in the world. `power` and `turn` as `swipeThrow` gives
     * them (a tap: 1 and 0, varied a little).
     */
    throwBall({ camera = null, ray = null, power = 1, turn = 0, tap = false } = {}) {
      const toLocal = this.toLocal();
      let origin;
      let ahead;
      let down;
      if (ray) {
        origin = new THREE.Vector3(...ray.origin).applyMatrix4(toLocal);
        ahead = new THREE.Vector3(...ray.direction).transformDirection(toLocal);
        down = new THREE.Vector3(0, -1, 0);
      } else {
        camera.updateWorldMatrix(true, false);
        const world = new THREE.Matrix4().multiplyMatrices(toLocal, camera.matrixWorld);
        origin = new THREE.Vector3().setFromMatrixPosition(world);
        // The camera's axes, in the hoop's.
        ahead = new THREE.Vector3(0, 0, -1).transformDirection(world);
        down = new THREE.Vector3(0, -1, 0).transformDirection(world);
      }
      const from = origin.clone().addScaledVector(ahead, HAND_AHEAD).addScaledVector(down, HAND_BELOW);
      // Never from behind the wall.
      from.z = Math.max(from.z, HOOP.ball + 0.01);
      const rim = new THREE.Vector3(0, HOOP.rim.y, HOOP.rim.z);
      // The heading: the way ahead along the floor, or the way to the rim if
      // the camera looks straight up or down.
      let heading = Math.atan2(ahead.x, -ahead.z);
      if (Math.hypot(ahead.x, ahead.z) < 0.2) heading = Math.atan2(rim.x - from.x, -(rim.z - from.z));
      const toRim = Math.atan2(rim.x - from.x, -(rim.z - from.z));
      const vary = tap ? this.jitter : 0;
      heading += turn + vary * (this.random() * 2 - 1) * TAP_HEADING;
      // Near the way to the rim, half way towards it.
      const off = Math.atan2(Math.sin(toRim - heading), Math.cos(toRim - heading));
      if (Math.abs(off) < AIM_HELP) heading += off / 2;
      const way = new THREE.Vector3(Math.sin(heading), 0, -Math.cos(heading));
      const along = Math.max(0.3, rim.clone().sub(from).dot(way));
      const up = rim.y - from.y;
      const rise = Math.min(MOST_RISE, Math.max(LEAST_RISE, Math.atan2(up, along) + ARC));
      let speed = speedThrough(from, rim, along, rise);
      speed *= power * (1 + vary * (this.random() * 2 - 1) * TAP_SPEED);
      const velocity = way.multiplyScalar(speed * Math.cos(rise));
      velocity.y = speed * Math.sin(rise);
      // The ball that has been in the air longest, if none is free.
      const balls = this.flights();
      const ball = balls.find((b) => !b.flying) ?? balls.reduce((a, b) => (a.age > b.age ? a : b));
      ball.p.copy(from);
      ball.v.copy(velocity);
      // Backspin, as a good shot has.
      ball.spin.set(-Math.cos(heading), 0, -Math.sin(heading)).multiplyScalar(-2 * Math.PI * 2);
      ball.flying = true;
      ball.age = 0;
      ball.still = 0;
      ball.touched = [];
      ball.entered = false;
      ball.counted = false;
      ball.thrownAt = performance.now();
      ball.el.object3D.position.copy(from);
      ball.el.object3D.visible = true;
      this.thrown += 1;
      this.lastThrow = { from: from.toArray(), velocity: velocity.toArray(), speed, rise, heading, along, up, power, turn, tap };
      this.events.push({ kind: 'throw', at: performance.now() });
      this.el.emit('hoop-throw', this.lastThrow);
      return this.lastThrow;
    },

    /** A ball done with: put away, and counted as a miss if it never went in. */
    land(ball) {
      if (ball.flying && !ball.counted) {
        this.streak = 0;
        this.lastResult = { made: false, touched: ball.touched.slice() };
        this.el.emit('hoop-miss', this.lastResult);
      }
      ball.flying = false;
      ball.el.object3D.visible = false;
    },

    /** The floor and the surfaces found, in the hoop's axes and metres, for this frame. */
    surroundings(toLocal) {
      const session = this.session;
      const scale = this.el.object3D.scale.x;
      const world = new THREE.Vector3();
      if (session && session.floor) {
        world.fromArray(session.floor.centre);
      } else {
        // Taken to be there: below where the phone started, in the world's
        // units as the hoop's size says them.
        world.set(0, -ASSUMED_PHONE_HEIGHT * scale, 0);
      }
      this.floorY = world.applyMatrix4(toLocal).y;
      this.planes = [];
      this.boxes = [];
      if (!session) return;
      // The furniture a headset's room setup knows (a Meta Quest's): each a
      // box, in the hoop's axes and metres.
      const hoopTurn = this.el.object3D.getWorldQuaternion(new THREE.Quaternion()).invert();
      for (const mesh of session.meshes ? session.meshes() : []) {
        if (!mesh.box) continue;
        const centre = new THREE.Vector3(...mesh.box.centre).applyMatrix4(toLocal);
        const turn = hoopTurn.clone().multiply(new THREE.Quaternion(...mesh.box.rotation));
        const half = new THREE.Vector3(...mesh.box.size).multiplyScalar(0.5 / scale);
        this.boxes.push({ centre, turn, back: turn.clone().invert(), half, label: mesh.label ?? 'furniture' });
      }
      for (const surface of session.surfaces) {
        if (surface.floor || surface.id === this.wallSurface) continue;
        const point = new THREE.Vector3(...surface.centre).applyMatrix4(toLocal);
        const normal = new THREE.Vector3(...surface.normal).transformDirection(toLocal);
        // Another find of the hoop's own wall: it stands for it already.
        if (surface.upright && Math.abs(normal.z) > 0.95 && Math.abs(point.z) < 0.15) continue;
        const across = surface.upright ? new THREE.Vector3(0, 1, 0).cross(normal).normalize() : new THREE.Vector3(1, 0, 0);
        const along = new THREE.Vector3().crossVectors(normal, across).normalize();
        const outline = [];
        for (let i = 0; i < surface.outline.length; i += 3) {
          const corner = new THREE.Vector3(surface.outline[i], surface.outline[i + 1], surface.outline[i + 2]).applyMatrix4(toLocal).sub(point);
          outline.push([corner.dot(across), corner.dot(along)]);
        }
        this.planes.push({ point, normal, across, along, outline, margin: surface.upright ? 0.3 : HOOP.ball });
      }
    },

    tick(time, delta) {
      const balls = this.flights();
      if (!this.el.object3D.visible) return;
      const toLocal = this.toLocal();
      this.surroundings(toLocal);
      this.fitLight();
      if (!balls.some((b) => b.flying)) return;
      let left = Math.min(LONGEST_FRAME_S, (delta || 16) / 1000);
      while (left > 1e-6) {
        const step = Math.min(STEP_S, left);
        left -= step;
        for (const ball of balls) if (ball.flying) this.fly(ball, step);
      }
      for (const ball of balls) {
        if (!ball.flying) continue;
        ball.el.object3D.position.copy(ball.p);
        // Turned in the hoop's axes, which are the ball's parent's.
        const turn = ball.spin.length() * Math.min(LONGEST_FRAME_S, (delta || 16) / 1000);
        if (turn > 0) ball.el.object3D.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(ball.spin.clone().normalize(), turn));
      }
    },

    /** One step of a ball's flight: through the air, off whatever it meets, and counted if it goes in. */
    fly(ball, dt) {
      const r = HOOP.ball;
      const before = ball.p.y;
      ball.v.y -= GRAVITY * dt;
      ball.v.multiplyScalar(1 - AIR * dt);
      ball.p.addScaledVector(ball.v, dt);
      ball.age += dt;

      // The net: slowed in it, and kept inside it.
      const rim = HOOP.rim;
      const below = rim.y - ball.p.y;
      const sideways = Math.hypot(ball.p.x, ball.p.z - rim.z);
      if (below > 0 && below < HOOP.net.depth && sideways < rim.radius) {
        const radius = rim.radius - (below / HOOP.net.depth) * (rim.radius - HOOP.net.bottom);
        ball.v.multiplyScalar(1 - NET_SLOWS * dt);
        const room = Math.max(0.004, radius - r * 0.85);
        if (sideways > room) {
          const k = room / sideways;
          ball.p.x *= k;
          ball.p.z = rim.z + (ball.p.z - rim.z) * k;
          const out = new THREE.Vector3(ball.p.x, 0, ball.p.z - rim.z).normalize();
          const into = ball.v.dot(out);
          if (into > 0) ball.v.addScaledVector(out, -into);
        }
      }

      // The rim: the nearest point of its round bar.
      const flat = new THREE.Vector3(ball.p.x, 0, ball.p.z - rim.z);
      if (flat.lengthSq() < 1e-12) flat.set(1, 0, 0);
      flat.setLength(rim.radius);
      const onRim = new THREE.Vector3(flat.x, rim.y, flat.z + rim.z);
      this.bounce(ball, ball.p.clone().sub(onRim), r + rim.bar, BOUNCE.rim, 'rim');

      // The board: the nearest point of its box.
      const b = HOOP.board;
      const nearest = new THREE.Vector3(
        Math.max(-b.width / 2, Math.min(b.width / 2, ball.p.x)),
        Math.max(-b.height / 2, Math.min(b.height / 2, ball.p.y)),
        Math.max(b.back, Math.min(b.front, ball.p.z)),
      );
      this.bounce(ball, ball.p.clone().sub(nearest), r, BOUNCE.board, 'board');

      // The wall behind the hoop.
      if (ball.p.z < r && Math.abs(ball.p.x) < WALL_REACH && ball.p.y > -WALL_REACH * 2 && ball.p.y < WALL_REACH) {
        this.bounce(ball, new THREE.Vector3(0, 0, Math.max(ball.p.z, 1e-6)), r, BOUNCE.wall, 'wall', true);
      }

      // Tables and other walls the session found.
      for (const plane of this.planes) {
        const away = ball.p.clone().sub(plane.point);
        const depth = away.dot(plane.normal);
        if (Math.abs(depth) > r) continue;
        const spot = [away.dot(plane.across), away.dot(plane.along)];
        if (!insideOutline(spot, plane.outline, plane.margin)) continue;
        this.bounce(ball, plane.normal.clone().multiplyScalar(depth), r, BOUNCE.surface, 'surface', true);
      }

      // The furniture a headset's room setup knows: the nearest point of each box.
      for (const box of this.boxes) {
        const inBox = ball.p.clone().sub(box.centre).applyQuaternion(box.back);
        if (Math.abs(inBox.x) > box.half.x + r || Math.abs(inBox.y) > box.half.y + r || Math.abs(inBox.z) > box.half.z + r) continue;
        const nearest = inBox.clone().clamp(box.half.clone().negate(), box.half);
        let apart = inBox.clone().sub(nearest);
        let reach = r;
        if (apart.lengthSq() < 1e-12) {
          // Inside it: out through the nearest side.
          const out = ['x', 'y', 'z'].map((k) => ({ k, gap: box.half[k] - Math.abs(inBox[k]) })).sort((a, b) => a.gap - b.gap)[0];
          apart = new THREE.Vector3();
          apart[out.k] = (Math.sign(inBox[out.k]) || 1) * 1e-6;
          reach = r + out.gap;
        }
        this.bounce(ball, apart.applyQuaternion(box.turn), reach, BOUNCE.surface, 'surface', false, box.label);
      }

      // The floor, found or taken to be there.
      if (this.floorY !== null && ball.p.y - r < this.floorY) {
        ball.p.y = this.floorY + r;
        if (ball.v.y < 0) {
          const speed = -ball.v.y;
          if (speed > SETTLES) {
            ball.v.y = speed * BOUNCE.floor;
            ball.v.x *= GRIP;
            ball.v.z *= GRIP;
            this.touch(ball, 'floor', speed);
          } else {
            ball.v.y = 0;
          }
        }
        // Rolling: slowing, and turning as it rolls.
        if (Math.abs(ball.v.y) < 1e-6) {
          ball.v.x *= 1 - 1.2 * dt;
          ball.v.z *= 1 - 1.2 * dt;
          ball.spin.set(ball.v.z, 0, -ball.v.x).divideScalar(r);
        }
      }

      // Counted: down through the rim, then on down through the net.
      const inside = Math.hypot(ball.p.x, ball.p.z - rim.z) < rim.radius - rim.bar;
      if (before > rim.y && ball.p.y <= rim.y) ball.entered = inside && ball.v.y < 0;
      if (ball.p.y > rim.y + 0.02) ball.entered = false;
      if (ball.entered && !ball.counted && ball.p.y < rim.y - 0.1) {
        ball.counted = inside;
        if (inside) this.score(ball);
      }

      // Done with: lying still, flown too long, or gone far off. Still
      // wherever it lies: on a table found, a ball lay there until it had
      // flown its longest.
      const resting = ball.v.length() < 0.08;
      ball.still = resting ? ball.still + dt : 0;
      if (ball.still > RESTS_S || ball.age > FLIES_S || ball.p.length() > FARTHEST_M) this.land(ball);
    },

    /**
     * A ball `apart` from the nearest point of something (from it to the
     * ball's middle) closer than `reach`: pushed out, and bounced if it was
     * going into it. `flat`: `apart`'s way is the thing's own facing, and the
     * ball is pushed out to the side it faces.
     */
    bounce(ball, apart, reach, keeps, what, flat = false, named = what) {
      const distance = apart.length();
      if (distance >= reach) return;
      const normal = distance > 1e-9 ? apart.clone().divideScalar(distance) : new THREE.Vector3(0, 0, 1);
      if (flat && distance < 1e-9) normal.set(0, 0, 1);
      ball.p.addScaledVector(normal, reach - distance);
      const into = ball.v.dot(normal);
      if (into >= 0) return;
      const tangent = ball.v.clone().addScaledVector(normal, -into);
      ball.v.copy(tangent.multiplyScalar(GRIP)).addScaledVector(normal, -into * keeps);
      this.touch(ball, what, -into, named);
    },

    /** `what` it sounds like; `named`, what it is called in `touched` (the furniture's label). */
    touch(ball, what, speed, named = what) {
      if (speed < 0.15) return;
      if (ball.touched[ball.touched.length - 1] !== named) ball.touched.push(named);
      this.events.push({ kind: what, speed, at: performance.now() });
      this.el.emit('hoop-bounce', { what, speed });
    },

    score(ball) {
      this.made += 1;
      this.streak += 1;
      this.best = Math.max(this.best, this.streak);
      const swish = !ball.touched.includes('rim') && !ball.touched.includes('board');
      this.lastResult = { made: true, swish, touched: ball.touched.slice() };
      this.events.push({ kind: 'made', swish, at: performance.now() });
      this.el.emit('hoop-score', { made: this.made, thrown: this.thrown, streak: this.streak, best: this.best, swish, touched: ball.touched.slice(), speed: ball.v.length() });
    },

    /** The light's shadow box, kept as large as the hoop is in the world. */
    fitLight() {
      // The floor's shadow where the floor is.
      const floor = this.data.floorShadow;
      if (floor && this.floorY !== null) floor.object3D.position.y = this.floorY + 0.002;
      const lightEl = this.data.light;
      const light = lightEl && lightEl.getObject3D('light');
      if (!light || !light.shadow) return;
      const scale = this.el.object3D.scale.x;
      if (this.lightBase && Math.abs(this.lightBase.scale - scale) < 1e-6) return;
      const camera = light.shadow.camera;
      if (!this.lightBase) this.lightBase = { left: camera.left, right: camera.right, top: camera.top, bottom: camera.bottom, near: camera.near, far: camera.far, scale };
      const base = this.lightBase;
      Object.assign(camera, { left: base.left * scale, right: base.right * scale, top: base.top * scale, bottom: base.bottom * scale, near: base.near * scale, far: base.far * scale });
      this.lightBase.scale = scale;
      camera.updateProjectionMatrix();
    },

    /** What the game stands at, for the page and its tests. */
    state() {
      return {
        made: this.made,
        thrown: this.thrown,
        streak: this.streak,
        best: this.best,
        floorY: this.floorY,
        planes: this.planes.length,
        furniture: this.boxes.map((box) => box.label),
        lastThrow: this.lastThrow,
        lastResult: this.lastResult,
        balls: this.flights().map((b) => ({ flying: b.flying, local: b.p.toArray(), velocity: b.v.toArray(), age: b.age, touched: b.touched.slice(), entered: b.entered })),
      };
    },
  });

  // A-Frame has no material that shows only the shadows falling on it: a
  // plane of Three.js's own, with Three.js's `ShadowMaterial`.
  aframe.registerComponent('hoop-shadow-catcher', {
    schema: {
      width: { default: 1 },
      height: { default: 1 },
      opacity: { default: 0.3 },
      color: { type: 'color', default: '#0a0614' },
    },
    init() {
      this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ depthWrite: false }));
      this.mesh.receiveShadow = true;
      this.mesh.renderOrder = -1;
      this.el.setObject3D('mesh', this.mesh);
    },
    update() {
      this.mesh.scale.set(this.data.width, this.data.height, 1);
      this.mesh.material.color.set(this.data.color);
      this.mesh.material.opacity = this.data.opacity;
    },
    remove() {
      this.el.removeObject3D('mesh');
      this.mesh.geometry.dispose();
      this.mesh.material.dispose();
    },
  });

  aframe.registerComponent('hoop-net', {
    schema: { game: { type: 'selector' } },
    after: ['hoop-game'],
    init() {
      this.base = null;
      this.swing = new THREE.Vector3();
      this.swingAt = -Infinity;
      this.pulled = 0;
      this.onScore = (event) => {
        if (event.detail.reset) return;
        this.swingAt = performance.now();
        this.pulled = 1;
      };
      if (this.data.game) this.data.game.addEventListener('hoop-score', this.onScore);
    },
    remove() {
      if (this.data.game) this.data.game.removeEventListener('hoop-score', this.onScore);
    },
    tick() {
      const mesh = this.el.getObject3D('mesh');
      const game = this.data.game && this.data.game.components['hoop-game'];
      if (!mesh || !game) return;
      const position = mesh.geometry.attributes.position;
      if (!this.base) this.base = Float32Array.from(position.array);
      // The cone stands about its own middle, its top at the rim.
      const top = HOOP.net.depth / 2;
      const since = (performance.now() - this.swingAt) / 1000;
      const sway = since < 3 ? Math.exp(-since * 3) * Math.sin(since * 14) * 0.02 : 0;
      const stretch = since < 3 ? Math.exp(-since * 6) * 0.03 : 0;
      const balls = game.balls.filter((b) => b.flying);
      let moved = false;
      for (let i = 0; i < position.count; i += 1) {
        let x = this.base[i * 3];
        let y = this.base[i * 3 + 1];
        let z = this.base[i * 3 + 2];
        const down = (top - y) / HOOP.net.depth;
        // A ball in the net pushes its cords out.
        for (const ball of balls) {
          const bx = ball.p.x;
          const by = ball.p.y - (HOOP.rim.y - top);
          const bz = ball.p.z - HOOP.rim.z;
          if (Math.abs(by - y) > HOOP.ball) continue;
          const reach = Math.sqrt(HOOP.ball ** 2 - (by - y) ** 2) * 1.05;
          const dx = x - bx;
          const dz = z - bz;
          const apart = Math.hypot(dx, dz);
          if (apart < reach && apart > 1e-6) {
            x = bx + (dx / apart) * reach;
            z = bz + (dz / apart) * reach;
          }
        }
        x += sway * down * down;
        y -= stretch * down;
        const at = i * 3;
        if (position.array[at] !== x || position.array[at + 1] !== y || position.array[at + 2] !== z) moved = true;
        position.array[at] = x;
        position.array[at + 1] = y;
        position.array[at + 2] = z;
      }
      if (moved) position.needsUpdate = true;
    },
  });

  aframe.registerComponent('hoop-board', {
    schema: { game: { type: 'selector' }, canvas: { type: 'selector' } },
    init() {
      this.made = 0;
      this.onScore = (event) => this.show(event.detail.made);
      if (this.data.game) this.data.game.addEventListener('hoop-score', this.onScore);
    },
    remove() {
      if (this.data.game) this.data.game.removeEventListener('hoop-score', this.onScore);
    },
    show(made) {
      if (!this.data.canvas || made === this.made) return;
      this.made = made;
      paintBoard(this.data.canvas, made);
      const mesh = this.el.getObject3D('mesh');
      if (mesh && mesh.material.map) mesh.material.map.needsUpdate = true;
    },
  });
}
