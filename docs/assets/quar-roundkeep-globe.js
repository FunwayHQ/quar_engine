/**
 * Roundkeep's globe: the ways a thing can be looked at from, in tiles. Half a
 * globe, since the thing stands on something: a round of tiles low down, one at
 * half height, one high up, and one on top. A tile is lit once a picture was
 * taken from there.
 *
 * It is drawn twice: small at the foot of the screen (`Globe`), where it turns
 * with whoever walks and a white dot climbs as the phone is lifted, and as a
 * dome of little phones round the thing itself, with a larger one to follow
 * (`quar-roundkeep-guide.js`). No Three.js.
 */

import { Gauge, made } from './quar-roundkeep-dial.js?v=c6758002ac';

const RAD = Math.PI / 180;
const TURN = 2 * Math.PI;

/** The rounds, by how high one looks from (degrees above the thing's foot), and into how many tiles each is cut. */
export const ROUNDS = [
  { name: 'low', from: 0, to: 24, tiles: 16 },
  { name: 'middle', from: 24, to: 48, tiles: 16 },
  { name: 'high', from: 48, to: 72, tiles: 10 },
  { name: 'top', from: 72, to: 90, tiles: 1 },
];

/** Which way a turn round the thing and a height lead, as a step of length one: +Z at a turn of nought, +X a quarter on. */
const wayOf = (turn, rise) => [Math.cos(rise) * Math.sin(turn), Math.sin(rise), Math.cos(rise) * Math.cos(turn)];

/** Every tile, round by round: `turn` and `rise` of its middle and its edges, in radians, and the `way` to its middle. */
export const TILES = ROUNDS.flatMap(({ from, to, tiles }, round) => Array.from({ length: tiles }, (_, i) => {
  const [left, right] = [(i * TURN) / tiles, ((i + 1) * TURN) / tiles];
  const turn = (left + right) / 2;
  const rise = tiles === 1 ? Math.PI / 2 : ((from + to) / 2) * RAD;
  return { round, left, right, from: from * RAD, to: to * RAD, turn, rise, way: wayOf(turn, rise) };
}));

/** From the thing's foot to a place: which side of it, and how high. */
export function lookedFrom(x, y, z) {
  return { turn: Math.atan2(x, z), rise: Math.atan2(y, Math.hypot(x, z)) };
}

/** The number of the tile that lies that way. */
export function tileAt({ turn, rise }) {
  const at = Math.max(0, ROUNDS.findIndex(({ to }) => rise / RAD < to));
  const round = rise / RAD >= ROUNDS.at(-1).to ? ROUNDS.length - 1 : at;
  const before = ROUNDS.slice(0, round).reduce((sum, { tiles }) => sum + tiles, 0);
  const { tiles } = ROUNDS[round];
  return before + Math.min(tiles - 1, Math.floor((((turn / TURN) % 1 + 1) % 1) * tiles));
}

/** Which tiles the pictures of a set were taken from (`set.cameras.frames`: the thing's foot is the origin). */
export function litBy({ cameras }) {
  const lit = new Array(TILES.length).fill(false);
  for (const { transform_matrix: m } of cameras.frames) lit[tileAt(lookedFrom(m[0][3], m[1][3], m[2][3]))] = true;
  return lit;
}

/** So much of a round has its pictures that it counts as gone round. */
const ROUND_DONE = 0.7;

/** How much of each round is lit, 0 to 1. */
export const roundsOf = (lit) => ROUNDS.map(({ tiles }, round) => TILES.filter((tile, i) => tile.round === round && lit[i]).length / tiles);

/** The rounds still to go, of the three one can walk: the high one first, a phone being held at half height by itself. */
export const roundsLeft = (lit) => {
  const shares = roundsOf(lit);
  return [2, 0, 1].filter((round) => shares[round] < ROUND_DONE).map((round) => ({ name: ROUNDS[round].name, share: shares[round] }));
};

/**
 * The tile to go to next: the nearest that is not lit, one of the same round
 * before one higher or lower, and one ahead before one behind (`ahead`: 1 where
 * the turn grows as one walks, -1 where it falls, 0 not known). A round that
 * counts as gone round is left for the next, the few still dark in it for last.
 * `kept`: the one so far, which stays while it is about as good. -1 when all are lit.
 */
export function nextTile(lit, { turn, rise }, ahead = 0, kept = -1) {
  const way = wayOf(turn, rise);
  const { round: mine } = TILES[tileAt({ turn, rise })];
  const shares = roundsOf(lit);
  const [first] = roundsLeft(lit);
  let best = -1;
  let least = Infinity;
  TILES.forEach((tile, i) => {
    if (lit[i]) return;
    const apart = Math.acos(Math.min(1, tile.way.reduce((sum, v, k) => sum + v * way[k], 0))) / RAD;
    const on = Math.sin(tile.turn - turn) * ahead;
    const cost = apart + (tile.round === mine ? 0 : 14) + (tile.round === 3 ? 40 : 0) + (on < -0.1 ? 25 : 0)
      + (shares[tile.round] >= ROUND_DONE ? 60 : 0) + (ROUNDS[tile.round].name === first?.name ? 0 : 12) - (i === kept ? 6 : 0);
    if (cost < least) [best, least] = [i, cost];
  });
  return best;
}

// ---------------------------------------------------------------- how it is drawn

/** It is seen from a little above: its top and the round nearest one show at once. */
const TILT = 24 * RAD;
/** Its radius and its middle, in the gauge's own 120 by 120; the words stand under it. */
const RADIUS = 47;
const MIDDLE = -5;
/** What is left free between two tiles, in degrees, and how finely their edges are bent. */
const GAP = 1.7 * RAD;
const BEND = 7 * RAD;

/** Where a way is seen, one standing at `from`: across, down, and towards one. */
function seenAt(turn, rise, from) {
  const [x, y, z] = wayOf(turn - from, rise);
  return [RADIUS * x, MIDDLE - RADIUS * (y * Math.cos(TILT) - z * Math.sin(TILT)), y * Math.sin(TILT) + z * Math.cos(TILT)];
}

/** A tile's outline, as an SVG path. */
function outline({ left, right, from, to, round }, standing) {
  const line = (a, b) => {
    const steps = Math.max(1, Math.ceil(Math.hypot((b[0] - a[0]) * Math.cos((a[1] + b[1]) / 2), b[1] - a[1]) / BEND));
    return Array.from({ length: steps }, (_, k) => [a[0] + ((b[0] - a[0]) * k) / steps, a[1] + ((b[1] - a[1]) * k) / steps]);
  };
  let around;
  if (ROUNDS[round].tiles === 1) around = line([0, from + GAP], [TURN, from + GAP]);
  else {
    // The gap is as wide at the foot of a tile as at its head.
    const [low, high] = [from + GAP, to - GAP];
    const [a, b] = [GAP / Math.cos(low), GAP / Math.cos(high)];
    const corners = [[left + a, low], [right - a, low], [right - b, high], [left + b, high]];
    around = corners.flatMap((corner, k) => line(corner, corners[(k + 1) % 4]));
  }
  return `M${around.map(([turn, rise]) => seenAt(turn, rise, standing).slice(0, 2).map((v) => v.toFixed(1)).join(' ')).join('L')}Z`;
}

/** The globe at the foot of the screen. Whoever holds the phone stands before it: an unlit tile on the right is a side to be found on the right, one above the white dot is found higher up. */
export class Globe extends Gauge {
  constructor(host) {
    super(host, 'globe');
    this.back = made('g', { class: 'globe-back' });
    this.front = made('g', {});
    this.dot = made('circle', { r: 4.2, class: 'globe-here' });
    this.svg.append(this.back, this.front, this.dot);
    this.tiles = TILES.map(() => made('path', { class: 'tile' }));
    this.from = null;
    this.stand({ turn: 0, rise: null });
  }

  /** The tiles that have their picture, and the one to go to next. */
  light(lit, next = -1) {
    this.tiles.forEach((tile, i) => {
      tile.classList.toggle('lit', Boolean(lit[i]));
      tile.classList.toggle('next', i === next);
    });
  }

  /** One stands there; with a `rise` of null nobody does, and the globe is only looked at. */
  stand({ turn, rise }) {
    this.dot.style.display = rise === null ? 'none' : '';
    if (rise !== null) {
      const [x, y] = seenAt(0, Math.min(88 * RAD, Math.max(0, rise)), 0);
      this.dot.setAttribute('cx', x.toFixed(1));
      this.dot.setAttribute('cy', y.toFixed(1));
    }
    // A degree more or less is not seen, and forty paths are not drawn anew for it.
    if (this.from !== null && Math.abs(Math.sin((turn - this.from) / 2)) < 0.5 * RAD) return;
    this.from = turn;
    TILES.forEach((tile, i) => {
      const path = this.tiles[i];
      path.setAttribute('d', outline(tile, turn));
      const side = seenAt(tile.turn, tile.rise, turn)[2] > 0 ? this.front : this.back;
      if (path.parentNode !== side) side.append(path);
    });
  }
}
