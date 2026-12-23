/**
 * Two feet, followed from look to look: which shoe is on which, held still
 * while they stand and followed closely while they move, and the steps they
 * take.
 */

import type { Vec3 } from '../../session/types';
import { rotationFrom, type PlacedShoe } from './place';
import type { LegMemory } from './leg';
import type { Shoe, ShoeLeg, ShoeSide, ShoeStep } from './types';

const apart = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const unit = (a: Vec3): Vec3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const smooth = (from: number, to: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
/** The value that `share` of a list lies below. */
const quantile = (list: readonly number[], share: number): number => {
  const sorted = [...list].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];
};

/** A resting shoe settles over this long; a moving one is followed within the other (seconds). */
const SETTLES = 0.9;
const FOLLOWS = 0.04;
/** How far the looks must lie from where the shoe is held, over the time below, to be a move, in its lengths: together the model's wavering stays below the first. */
const MOVED = [0.035, 0.1] as const;
const TOGETHER = 0.2;
/** However long ago the last look was, one counts for no more than this: among those that say a shoe has moved, and for the place of one that has not. */
const ONE_LOOK = [0.3, 0.15] as const;
/**
 * A shoe not found is let go after this long, in milliseconds: one that moved
 * when last seen, one that stood (the model misses a standing shoe for a
 * second at times, under trousers above all), and one out of the camera's view.
 */
const LOST_MS = 500;
const STOOD_MS = 4000;
const AWAY_MS = 20_000;
/** And no sooner than after so many looks without it, moving and standing: a slow phone looks seldom. */
const MISSED = [3, 14] as const;
/** Both feet must look swapped for this long before they are, in milliseconds. */
const SWAP_MS = 600;
/** A foot moves from this speed on, and has come to rest below the other, in lengths of the shoe a second. */
const MOVES = 1.5;
const RESTS = 0.55;
/**
 * A look at a shoe on the floor that is shorter than this share of its length
 * is not taken: on a recording of slippers under jeans nearly all such looks
 * had missed the shoe's front, and put the toe 10 cm back; of the longer ones
 * none was more than 4 cm off.
 */
const SHORTEST = 0.8;
/** How far behind the middle of a shoe the model's part of the picture is aimed, in its lengths. */
const HEELS = 0.5;
/** So far to the side of a foot, in lengths of the shoe, the other one stands. */
const BESIDE = [0.4, 2.5] as const;
/** So far from where it is held, in its lengths, a shoe is somewhere else. */
const ELSEWHERE = 0.7;
/** A shoe somewhere new is believed if it is seen again within so many milliseconds, or so many looks. */
const RUMOUR = [700, 3] as const;
/** How many looks at resting shoes say how long they are. */
const ENOUGH = 8;
const KEPT = 60;
/** Trousers over a heel make a shoe look shorter, and nothing makes it look longer as often: this share of the looks lies below the length taken. */
const SHORTER = 0.7;

class Foot {
  /** Null until it is seen. */
  place: { position: Vec3; up: Vec3; toe: Vec3 } | null = null;
  /** How far the last looks lay from it, together: wavering cancels itself out, a move does not. */
  private drift: Vec3 = [0, 0, 0];
  /** What the looks at it since it last moved are worth together: the first few are averaged, so that a poor first one does not stay. */
  private worth = 0;
  /** How long it is drawn: as long as it is, or, while it moves, as it looks. */
  drawn = 0;
  width = 0;
  height = 0;
  /** The leg over it, and what is kept of it for the next look (see `findLeg`). */
  leg: ShoeLeg | null = null;
  memory: LegMemory | null = null;
  seen = -Infinity;
  /** How many looks have not found it since. */
  missed = 0;
  moving = false;
  private fastest = 0;
  private lastPlace: { position: Vec3; time: number } | null = null;
  /** Whether it was off the floor at the last look. */
  private lifted = false;
  /** A look far from where it is held, waiting for another that agrees. */
  private rumour: { position: Vec3; time: number; look: number } | null = null;
  /** How many looks there have been, whatever they found. */
  looked = 0;
  private speed = 0;

  constructor(public side: ShoeSide) {}

  forget(): void {
    this.place = null;
    this.leg = null;
    this.memory = null;
    this.lastPlace = null;
    this.moving = false;
    this.lifted = false;
    this.speed = 0;
    this.seen = -Infinity;
  }

  /** Take a look in. Returns the step it ended, if it did. */
  take(look: PlacedShoe, time: number, length: number): ShoeStep | null {
    // The model takes other things for shoes now and then, for one look: a shoe somewhere else, or lifted, is believed at the second.
    if (!this.place || apart(look.position, this.place.position) > ELSEWHERE * length || (look.raised > 0.5 && !this.lifted)) {
      const { rumour } = this;
      this.rumour = { position: look.position, time, look: this.looked };
      if (!rumour || (time - rumour.time > RUMOUR[0] && this.looked - rumour.look > RUMOUR[1]) || apart(rumour.position, look.position) > ELSEWHERE * length) return null;
    }
    this.rumour = null;
    this.lifted = look.raised > 0.5;
    const fresh = !this.place;
    const dt = fresh ? 1 : Math.min(0.5, Math.max(0.001, (time - this.seen) / 1000));
    this.seen = time;
    this.missed = 0;
    if (!this.place) {
      this.place = { position: look.position, up: look.up, toe: look.toe };
      [this.width, this.height, this.drawn] = [look.width, look.height, look.length];
      this.drift = [0, 0, 0];
      this.worth = 0.05 + look.trust;
      this.lastPlace = { position: look.position, time };
      return null;
    }
    const away: Vec3 = [look.position[0] - this.place.position[0], look.position[1] - this.place.position[1], look.position[2] - this.place.position[2]];
    const trust = 0.12 + 0.88 * look.trust;
    this.drift = mix(this.drift, away, trust * Math.min(ONE_LOOK[0], 1 - Math.exp(-dt / TOGETHER)));
    const off = Math.max(Math.hypot(...this.drift) / length, 0.35 * look.trust * apart(look.toe, this.place.toe));
    const moves = smooth(MOVED[0], MOVED[1], off);
    this.worth = (this.worth + trust) * (1 - moves);
    const most = ONE_LOOK[1] + (1 - ONE_LOOK[1]) * moves;
    const t = Math.max(trust * Math.min(most, 1 - Math.exp(-dt / (SETTLES + (FOLLOWS - SETTLES) * moves))), this.worth < 8 ? trust / Math.max(1, this.worth) : 0);
    this.place = { position: mix(this.place.position, look.position, t), up: unit(mix(this.place.up, look.up, t)), toe: unit(mix(this.place.toe, look.toe, t)) };
    // No more than a third longer or shorter than it is, however it looks.
    const asSeen = Math.max(0.75 * length, Math.min(1.33 * length, look.length));
    this.drawn += (length * (1 - moves) + asSeen * moves - this.drawn) * (1 - Math.exp(-dt / 0.12));
    const slow = 1 - Math.exp(-dt / 0.8);
    this.width += (look.width - this.width) * slow;
    this.height += (look.height - this.height) * slow;
    return this.stepped(time, length);
  }

  private stepped(time: number, length: number): ShoeStep | null {
    const { place, lastPlace } = this;
    if (!place || !lastPlace || time <= lastPlace.time) return null;
    const now = apart(place.position, lastPlace.position) / length / ((time - lastPlace.time) / 1000);
    this.lastPlace = { position: place.position, time };
    this.speed += (now - this.speed) * 0.6;
    if (this.speed > MOVES) {
      this.moving = true;
      this.fastest = Math.max(this.fastest, this.speed);
    } else if (this.moving && this.speed < RESTS) {
      const speed = this.fastest * length;
      this.moving = false;
      this.fastest = 0;
      return { side: this.side, position: place.position, speed };
    }
    return null;
  }

  /** Everything larger or smaller, seen from a point. */
  resize(factor: number, [x, y, z]: Vec3): void {
    const larger = (v: Vec3): Vec3 => [v[0] * factor, v[1] * factor, v[2] * factor];
    const about = (v: Vec3): Vec3 => [x + (v[0] - x) * factor, y + (v[1] - y) * factor, z + (v[2] - z) * factor];
    if (this.place) this.place = { ...this.place, position: about(this.place.position) };
    if (this.lastPlace) this.lastPlace = { ...this.lastPlace, position: about(this.lastPlace.position) };
    if (this.rumour) this.rumour = { ...this.rumour, position: about(this.rumour.position) };
    this.drift = larger(this.drift);
    this.drawn *= factor;
    this.width *= factor;
    this.height *= factor;
  }
}

export class Feet {
  readonly feet: Record<ShoeSide, Foot> = { left: new Foot('left'), right: new Foot('right') };
  /** What resting shoes measured by the floor. */
  private lengths: number[] = [];
  private swappedSince: number | null = null;

  constructor(readonly usual: number) {}

  /** How long the shoes are by the floor, once enough looks have said it. */
  get measured(): number | null {
    return this.lengths.length >= ENOUGH ? quantile(this.lengths, SHORTER) : null;
  }

  /** How long the shoes are taken to be. */
  get length(): number {
    return this.measured ?? this.usual;
  }

  forget(): void {
    this.feet.left.forget();
    this.feet.right.forget();
    this.lengths = [];
    this.swappedSince = null;
  }

  /**
   * All of it is `factor` times as large, seen from `about`: the world was
   * rescaled (about its origin), or the floor turns out to lie nearer or
   * farther than was thought (about the camera, from where nothing changes).
   */
  resize(factor: number, about: Vec3 = [0, 0, 0]): void {
    this.feet.left.resize(factor, about);
    this.feet.right.resize(factor, about);
    this.lengths = this.lengths.map((l) => l * factor);
  }

  /** The middle of the feet known, or null: of their heels, about, since the model finds a shoe more often where it sees the leg as well. */
  get middle(): Vec3 | null {
    const at = [this.feet.left, this.feet.right].flatMap(({ place, drawn }) => (place ? [mix(place.position, [0, 1, 2].map((i) => place.position[i] - place.toe[i]) as Vec3, HEELS * drawn)] : []));
    return at.length ? [0, 1, 2].map((i) => at.reduce((sum, p) => sum + p[i], 0) / at.length) as Vec3 : null;
  }

  /** The left foot turns out to be the right one. */
  private swap(): void {
    const { left, right } = this.feet;
    this.feet.left = right;
    this.feet.right = left;
    right.side = 'left';
    left.side = 'right';
    this.swappedSince = null;
  }

  /** Take in what one look found. Returns the steps that ended. */
  take(found: readonly PlacedShoe[], time: number): ShoeStep[] {
    const looks = this.pair(found);
    const steps: ShoeStep[] = [];
    for (const side of ['left', 'right'] as const) {
      this.feet[side].missed += 1;
      this.feet[side].looked += 1;
    }
    const alone = !this.feet.left.place || !this.feet.right.place;
    for (const [side, look] of this.sides(looks, time)) {
      const foot = this.feet[side];
      // Until it is measured, it is as long as it looks.
      const step = foot.take(look, time, this.measured ?? look.length);
      if (foot.seen !== time) continue;
      if (step) steps.push(step);
      if (look.onFloor !== null && look.raised < 0.2 && !foot.moving) {
        this.lengths.push(look.onFloor);
        if (this.lengths.length > KEPT) this.lengths.shift();
      }
    }
    const [left, right] = [this.feet.left.place, this.feet.right.place];
    if (alone && left && right && dot(left.toe, right.toe) > 0) {
      // The second foot has come: the first was called left or right on a guess.
      const toRight = dot(cross(left.toe, left.up), [0, 1, 2].map((i) => right.position[i] - left.position[i]) as Vec3);
      if (toRight < 0) this.swap();
    }
    return steps;
  }

  /** The two looks, at most, that are likeliest to be of this pair: the model finds one shoe twice at times, and others where none is. */
  private pair(found: readonly PlacedShoe[]): PlacedShoe[] {
    const size = this.measured ?? Math.max(...this.lengths, ...found.map((look) => look.onFloor ?? 0));
    /** How far from the right size it looks; trousers make a shoe shorter, so that counts for less. */
    const wrong = ({ onFloor, raised }: PlacedShoe): number => {
      if (onFloor === null || raised > 0.5) return 0.3;
      const by = Math.log(onFloor / size);
      return by < 0 ? -0.7 * by : 1.5 * by;
    };
    const known = (look: PlacedShoe): boolean =>
      [this.feet.left, this.feet.right].some(({ place }) => place !== null && apart(place.position, look.position) < 0.4 * look.length);
    const like = found.filter((look) => look.onFloor === null || look.raised > 0.5 || look.onFloor > SHORTEST * size).sort((a, b) => wrong(a) - wrong(b));
    const each = like.filter((look, i) => !like.slice(0, i).some((other) => apart(other.position, look.position) < 0.35 * look.length));
    return each.length > 2 ? [...each.filter(known), ...each.filter((look) => !known(look))].slice(0, 2) : each;
  }

  /** Which look is of which foot. */
  private sides(looks: readonly PlacedShoe[], time: number): Array<[ShoeSide, PlacedShoe]> {
    const { left, right } = this.feet;
    const near = (foot: Foot, look: PlacedShoe) => (foot.place ? apart(foot.place.position, look.position) : null);
    if (looks.length === 1) {
      const [look] = looks;
      const [l, r] = [near(left, look), near(right, look)];
      if (l === null && r === null) return [['right', look]];
      const known = l === null ? right : r === null ? left : null;
      if (known?.place && !known.moving) {
        // Beside the foot known, and too far from it to be the same: the other one. (Which is which is said once it is believed.)
        const beside = dot(cross(known.place.toe, known.place.up), [0, 1, 2].map((i) => look.position[i] - (known.place as { position: Vec3 }).position[i]) as Vec3) / look.length;
        if (Math.abs(beside) > BESIDE[0] && Math.abs(beside) < BESIDE[1] && dot(look.toe, known.place.toe) > 0) return [[known.side === 'left' ? 'right' : 'left', look]];
      }
      return [[(l ?? Infinity) <= (r ?? Infinity) ? 'left' : 'right', look]];
    }
    if (looks.length < 2) return [];
    const [a, b] = looks;
    // Of two feet side by side, the right one lies to the right of the way they point.
    const ahead: Vec3 = [a.toe[0] + b.toe[0], a.toe[1] + b.toe[1], a.toe[2] + b.toe[2]];
    const up: Vec3 = [a.up[0] + b.up[0], a.up[1] + b.up[1], a.up[2] + b.up[2]];
    const toRight = dot(cross(ahead, up), [b.position[0] - a.position[0], b.position[1] - a.position[1], b.position[2] - a.position[2]]);
    const together = dot(a.toe, b.toe) > 0;
    const bySide: Array<[ShoeSide, PlacedShoe]> = toRight > 0 ? [['left', a], ['right', b]] : [['left', b], ['right', a]];
    if (!left.place || !right.place) {
      // One was known, on a guess: it stays with the shoe it was seen on.
      const known: ShoeSide | null = left.place ? 'left' : right.place ? 'right' : null;
      const at = known && this.feet[known].place;
      if (at) {
        const nearest = apart(at.position, a.position) <= apart(at.position, b.position) ? a : b;
        if (bySide.some(([side, look]) => look === nearest && side !== known)) this.swap();
      }
      return bySide;
    }
    // Known feet stay what they are, unless they have looked swapped for a while (a first guess was wrong; crossed feet uncross sooner).
    const straight = apart(left.place.position, a.position) + apart(right.place.position, b.position);
    const crossed = apart(left.place.position, b.position) + apart(right.place.position, a.position);
    const byPlace: Array<[ShoeSide, PlacedShoe]> = straight <= crossed ? [['left', a], ['right', b]] : [['left', b], ['right', a]];
    if (!together || byPlace[0][1] === bySide[0][1]) {
      this.swappedSince = null;
      return byPlace;
    }
    this.swappedSince ??= time;
    if (time - this.swappedSince < SWAP_MS) return byPlace;
    this.swap();
    return bySide;
  }

  /** A foot as it is now. `inView` says whether a place lies in the camera's picture. */
  shoe(side: ShoeSide, time: number, inView: (position: Vec3) => boolean): Shoe {
    const foot = this.feet[side];
    const { place } = foot;
    if (place) {
      const away = time - foot.seen;
      const gone = inView(place.position) && away > (foot.moving ? LOST_MS : STOOD_MS) && foot.missed >= MISSED[foot.moving ? 0 : 1];
      if (gone || away > AWAY_MS) foot.forget();
    }
    const at = foot.place;
    return {
      side,
      visible: at !== null,
      resting: at !== null && !foot.moving,
      position: at ? [...at.position] : [0, 0, 0],
      rotation: at ? rotationFrom(at.up, at.toe) : [0, 0, 0, 1],
      length: foot.drawn || this.length,
      width: foot.width || this.length * 0.38,
      height: foot.height || this.length * 0.36,
      leg: foot.leg,
      seen: foot.seen,
    };
  }
}
