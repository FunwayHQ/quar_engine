/**
 * Brookboard's rules: water let down an upright board, led by pieces set on
 * its grid into the glasses at its foot. No Three.js here, so Node can run
 * them.
 *
 * The board is WIDE cells across and HIGH down; in these axes x goes right
 * and y down, in cells, and row HIGH is where the glasses stand. Water is
 * let go a millilitre at a time (a drop). It falls down the middle of a
 * column until it meets a piece:
 *
 *   chute    leads it off one of its lower corners, into the next column
 *   split    sends every other drop left, the others right
 *   wheel    is turned by it and lets it on straight down; turned enough,
 *            it opens the gates of its own colour. A stiff wheel is turned
 *            only by a rush, such as a bucket gives
 *   gate     holds it until its wheel has opened it
 *   bucket   fills, then tips it all out at once over one side
 *   knot     a knot in the wood: it splashes off and is lost
 */
export const WIDE = 7;
export const HIGH = 7;
export const RATE = 15;            // ml a second from a tap
export const WHEEL_NEEDS = 15;     // ml past a wheel to open its gates
export const BUCKET = 20;
export const GLASS = 130;
/** Water that falls further than this, in cells, splashes some of itself away. */
export const CLEAN_DROP = 3;
export const LONGEST_FRAME_S = 0.25;
export const splashShare = (drop) => Math.min(0.6, Math.max(0, drop - CLEAN_DROP) * 0.15);

export const PIECES = {
  chute: { name: 'Chute', turns: true },
  split: { name: 'Splitter', turns: false },
  bucket: { name: 'Bucket', turns: true },
  wheel: { name: 'Wheel', turns: false },
};
export const HUES = { blue: 'blue', yellow: 'yellow', green: 'green' };

const at = (c, r) => r * WIDE + c;
const STEP = 1 / 120;

/**
 * The levels. `give` is the tray. tests/site holds each solvable with three
 * stars from its tray, and none by doing nothing.
 */
export const LEVELS = [
  { name: 'First drops', taps: [{ c: 2, ml: 60, hue: 'blue' }], glasses: [{ c: 4, need: 40, hue: 'blue' }], give: { chute: 2 } },
  { name: 'Round the knot', taps: [{ c: 3, ml: 60, hue: 'blue' }], glasses: [{ c: 3, need: 40, hue: 'blue' }], knots: [[3, 3], [2, 4], [4, 5]], give: { chute: 2 } },
  { name: 'One for each', taps: [{ c: 3, ml: 90, hue: 'blue' }], glasses: [{ c: 1, need: 35, hue: 'blue' }, { c: 5, need: 35, hue: 'blue' }], knots: [[3, 2]], give: { chute: 2, split: 1 } },
  { name: 'The wheel and the gate', taps: [{ c: 3, ml: 90, hue: 'blue' }], glasses: [{ c: 0, need: 35, hue: 'blue' }, { c: 5, need: 35, hue: 'blue' }], fixed: [{ kind: 'wheel', c: 1, r: 4, link: 'a' }, { kind: 'gate', c: 5, r: 6, link: 'a' }], knots: [[4, 6], [6, 6]], give: { chute: 4, split: 1 } },
  { name: 'A bucketful', taps: [{ c: 1, ml: 80, hue: 'blue' }], glasses: [{ c: 4, need: 60, hue: 'blue' }], fixed: [{ kind: 'wheel', c: 3, r: 3, link: 'a', stiff: true }, { kind: 'gate', c: 4, r: 6, link: 'a' }], knots: [[2, 3], [3, 6], [5, 6]], give: { chute: 3, bucket: 1 } },
  { name: 'Blue and yellow', taps: [{ c: 1, ml: 60, hue: 'blue' }, { c: 4, ml: 60, hue: 'yellow' }], glasses: [{ c: 3, need: 40, hue: 'blue' }, { c: 5, need: 40, hue: 'yellow' }], knots: [[1, 3], [2, 5], [4, 4], [5, 5]], give: { chute: 6 } },
  { name: 'Make it green', taps: [{ c: 0, ml: 50, hue: 'blue' }, { c: 6, ml: 50, hue: 'yellow' }], glasses: [{ c: 3, need: 70, hue: 'green' }], knots: [[2, 3], [4, 4]], give: { chute: 6 } },
  { name: 'Half and half', taps: [{ c: 2, ml: 80, hue: 'blue' }, { c: 4, ml: 40, hue: 'yellow' }], glasses: [{ c: 1, need: 30, hue: 'blue' }, { c: 4, need: 55, hue: 'green' }], knots: [[3, 1], [5, 3], [1, 4]], give: { chute: 5, split: 1 } },
  { name: 'Wait for the rush', taps: [{ c: 3, ml: 120, hue: 'blue' }], glasses: [{ c: 0, need: 45, hue: 'blue' }, { c: 6, need: 45, hue: 'blue' }], fixed: [{ kind: 'wheel', c: 1, r: 4, link: 'a', stiff: true }, { kind: 'gate', c: 6, r: 6, link: 'a' }], knots: [[3, 4], [5, 6]], give: { chute: 5, split: 1, bucket: 1 } },
  { name: 'The whole brook', taps: [{ c: 1, ml: 80, hue: 'blue' }, { c: 5, ml: 40, hue: 'yellow' }], glasses: [{ c: 0, need: 30, hue: 'blue' }, { c: 4, need: 60, hue: 'green' }], fixed: [{ kind: 'wheel', c: 0, r: 4, link: 'a' }, { kind: 'gate', c: 4, r: 6, link: 'a' }], knots: [[5, 3], [2, 5], [3, 6], [5, 6]], give: { chute: 6, split: 1 } },
];

/** What a level's board holds before anything is set on it: a map from cell to piece. */
export function boardOf(level) {
  const board = new Map();
  for (const [c, r] of level.knots || []) board.set(at(c, r), { kind: 'knot', c, r, fixed: true });
  for (const piece of level.fixed || []) board.set(at(piece.c, piece.r), { dir: 1, ...piece, fixed: true });
  return board;
}

/** Whether a glass has what it asks for: enough, and of the right colour. */
export function glassRight({ hue, need }, [blue, yellow]) {
  const all = blue + yellow;
  if (all < need) return false;
  const share = blue / all;
  if (hue === 'blue') return share >= 0.9;
  if (hue === 'yellow') return share <= 0.1;
  return share >= 0.35 && share <= 0.65;
}

/** Stars for how much of the water ended in glasses that are right: 0 where any is not. */
export function starsFor(level, caught) {
  if (!level.glasses.every((glass, i) => glassRight(glass, caught[i]))) return 0;
  const poured = level.taps.reduce((sum, tap) => sum + tap.ml, 0);
  const kept = caught.reduce((sum, [blue, yellow]) => sum + blue + yellow, 0) / poured;
  return kept >= 0.95 ? 3 : kept >= 0.8 ? 2 : 1;
}

/**
 * Where the water ends up, worked out at once and not drop by drop: what
 * each glass catches, which cells the water comes to, which gates open.
 * Water is told apart as [blue, yellow, blue in a rush, yellow in a rush].
 */
export function flowOf(level, board) {
  const open = new Set();
  for (;;) {
    const into = Array.from({ length: (HIGH + 1) * WIDE }, () => null);
    const wet = new Set();
    const caught = level.glasses.map(() => [0, 0]);
    let lost = 0, held = 0;
    const sum = (w) => w[0] + w[1] + w[2] + w[3];
    const drop = (c, row, water) => {
      if (!sum(water)) return;
      if (c < 0 || c >= WIDE) { lost += sum(water); return; }
      let r = row;
      while (r < HIGH && !board.has(at(c, r))) {
        wet.add(at(c, r));
        r += 1;
      }
      const stay = 1 - splashShare(r - row);
      lost += sum(water) * (1 - stay);
      const cell = at(c, r);
      into[cell] = (into[cell] || [0, 0, 0, 0]).map((v, i) => v + water[i] * stay);
    };
    for (const tap of level.taps) drop(tap.c, 0, tap.hue === 'yellow' ? [0, tap.ml, 0, 0] : [tap.ml, 0, 0, 0]);
    let opened = false;
    for (let r = 0; r < HIGH; r += 1) {
      for (let c = 0; c < WIDE; c += 1) {
        const water = into[at(c, r)];
        const piece = board.get(at(c, r));
        if (!water || !piece) continue;
        if (piece.kind === 'knot') lost += sum(water);
        else if (piece.kind === 'chute') drop(c + piece.dir, r + 1, water);
        else if (piece.kind === 'split') {
          const half = [(water[0] + water[2]) / 2, (water[1] + water[3]) / 2, 0, 0];
          drop(c - 1, r + 1, half);
          drop(c + 1, r + 1, half);
        } else if (piece.kind === 'bucket') {
          const all = sum(water);
          const share = (Math.floor((all + 0.5) / BUCKET) * BUCKET) / all;
          held += all * Math.max(0, 1 - share);
          drop(c + piece.dir, r + 1, [0, 0, (water[0] + water[2]) * Math.min(1, share), (water[1] + water[3]) * Math.min(1, share)]);
        } else if (piece.kind === 'gate') {
          if (open.has(piece.link)) drop(c, r + 1, water);
          else held += sum(water);
        } else if (piece.kind === 'wheel') {
          if ((piece.stiff ? water[2] + water[3] : sum(water)) >= WHEEL_NEEDS && piece.link && !open.has(piece.link)) {
            open.add(piece.link);
            opened = true;
          }
          drop(c, r + 1, water);
        }
      }
    }
    if (opened) continue;
    for (let c = 0; c < WIDE; c += 1) {
      const water = into[at(c, HIGH)];
      if (!water) continue;
      const i = level.glasses.findIndex((glass) => glass.c === c);
      if (i < 0) lost += sum(water);
      else caught[i] = [water[0] + water[2], water[1] + water[3]];
    }
    return { caught, wet, lost, held, open, stars: starsFor(level, caught) };
  }
}

/** Where a chute's floor is at x (0 to 1 across the cell), down from its top. */
export const chuteFloor = (dir, x) => 0.26 + 0.62 * (dir > 0 ? x : 1 - x);

export class Game {
  constructor(level = LEVELS[0]) {
    this.events = [];
    this.load(level);
  }

  load(level) {
    this.level = level;
    this.board = boardOf(level);
    this.left = { ...level.give };
    this.lastId = 0;
    this.empty();
  }

  tell(type, more = {}) { this.events.push({ type, ...more }); }
  take() { return this.events.splice(0); }

  // ---------------------------------------------------------------- setting pieces

  pieceAt(c, r) { return this.board.get(at(c, r)) || null; }
  canSet(c, r) { return c >= 0 && c < WIDE && r >= 0 && r < HIGH && !this.board.has(at(c, r)); }

  /** A piece out of the tray onto a cell; null where it cannot go. */
  set(kind, c, r, dir = 1) {
    if (this.running || !this.left[kind] || !this.canSet(c, r)) return null;
    this.left[kind] -= 1;
    this.lastId += 1;
    const piece = { id: this.lastId, kind, c, r, dir, stiff: false, link: null };
    this.board.set(at(c, r), piece);
    this.empty();
    this.tell('set', { piece });
    return piece;
  }

  turn(piece) {
    if (this.running || piece.fixed || !PIECES[piece.kind]?.turns) return false;
    piece.dir = -piece.dir;
    this.empty();
    this.tell('turned', { piece });
    return true;
  }

  move(piece, c, r) {
    if (this.running || piece.fixed || !this.canSet(c, r)) return false;
    this.board.delete(at(piece.c, piece.r));
    piece.c = c;
    piece.r = r;
    this.board.set(at(c, r), piece);
    this.empty();
    this.tell('set', { piece });
    return true;
  }

  takeOut(piece) {
    if (this.running || piece.fixed) return false;
    this.board.delete(at(piece.c, piece.r));
    this.left[piece.kind] += 1;
    this.empty();
    this.tell('out', { piece });
    return true;
  }

  clear() {
    if (this.running) return;
    for (const piece of [...this.board.values()]) if (!piece.fixed) this.takeOut(piece);
  }

  get placed() { return [...this.board.values()].filter((piece) => !piece.fixed); }

  // ---------------------------------------------------------------- the water

  /** Dry again: glasses empty, gates shut. */
  empty() {
    this.running = false;
    this.done = null;
    this.time = 0;
    this.owed = 0;
    this.drops = [];
    this.lost = 0;
    this.poured = 0;
    this.caught = this.level.glasses.map(() => [0, 0]);
    this.open = new Set();
    this.taps = this.level.taps.map((tap) => ({ ...tap, left: tap.ml, owed: 0 }));
    this.splashing = new Map();
    this.parts = new Map();
    for (const piece of this.board.values()) this.parts.set(piece, { spin: 0, speed: 0, taken: 0, held: [], next: [], tip: 0, tipping: false, owed: 0, swing: {}, open: 0 });
  }

  start() {
    this.empty();
    this.running = true;
    this.tell('open');
  }

  stop() {
    const was = this.running;
    this.empty();
    if (was) this.tell('shut');
  }

  step(dt) {
    if (!this.running) return;
    this.owed = Math.min(LONGEST_FRAME_S, this.owed + dt);
    while (this.owed >= STEP && this.running) {
      this.owed -= STEP;
      this.tick(STEP);
    }
  }

  tick(dt) {
    this.time += dt;
    for (const tap of this.taps) {
      if (tap.left <= 0) continue;
      tap.owed += RATE * dt;
      while (tap.owed >= 1 && tap.left > 0) {
        tap.owed -= 1;
        tap.left -= 1;
        this.poured += 1;
        this.drops.push({ n: this.poured, hue: tap.hue, gush: false, x: tap.c + 0.5, y: -0.25, vx: 0, vy: 1.5, c: tap.c, from: 0, path: null });
      }
    }
    for (const [piece, part] of this.parts) this.work(piece, part, dt);
    const drops = this.drops;
    this.drops = [];
    for (const drop of drops) if (this.fall(drop, dt)) this.drops.push(drop);
    if (this.drops.length || this.taps.some((tap) => tap.left > 0)) return;
    for (const [piece, part] of this.parts) if (part.tipping || (piece.kind === 'bucket' && part.held.length >= BUCKET) || (piece.kind === 'gate' && part.held.length && this.open.has(piece.link))) return;
    this.running = false;
    this.done = { stars: starsFor(this.level, this.caught), caught: this.caught.map((one) => [...one]), lost: this.level.taps.reduce((sum, tap) => sum + tap.ml, 0) - this.caught.reduce((sum, [b, y]) => sum + b + y, 0) };
    this.tell('done', this.done);
  }

  /** What a piece does by itself: a wheel runs down, an open gate lets go, a full bucket tips. */
  work(piece, part, dt) {
    if (piece.kind === 'wheel') {
      part.speed *= 1 - Math.min(1, dt * 1.1);
      part.spin += part.speed * dt;
    } else if (piece.kind === 'gate') {
      const open = this.open.has(piece.link);
      part.open += ((open ? 1 : 0) - part.open) * Math.min(1, dt * 7);
      if (!open) return;
      part.owed = Math.min(1, part.owed + 40 * dt);
      if (part.owed >= 1 && part.held.length && part.open > 0.5) {
        part.owed -= 1;
        this.drops.push({ ...part.held.shift(), x: piece.c + 0.5, y: piece.r + 0.94, vx: 0, vy: 2, c: piece.c, from: piece.r + 1, path: null });
      }
    } else if (piece.kind === 'bucket') {
      if (!part.tipping && part.held.length >= BUCKET) {
        part.tipping = true;
        this.tell('tip', { piece });
      }
      const to = part.tipping && part.held.length ? 1 : 0;
      part.tip += Math.sign(to - part.tip) * Math.min(Math.abs(to - part.tip), dt / 0.28);
      if (part.tipping && part.tip > 0.6 && part.held.length) {
        part.owed += 90 * dt;
        while (part.owed >= 1 && part.held.length) {
          part.owed -= 1;
          this.drops.push({ ...part.held.shift(), gush: true, x: piece.c + 0.5 + piece.dir * 0.5, y: piece.r + 0.8, vx: piece.dir * 2, vy: 1, c: piece.c + piece.dir, from: piece.r + 1, path: null });
        }
      }
      if (part.tipping && !part.held.length && part.tip <= 0) {
        part.tipping = false;
        part.held = part.next.splice(0);
      }
    }
  }

  /** A drop moved on; false once it is gone. */
  fall(drop, dt) {
    if (drop.path) return this.follow(drop, dt);
    drop.vy = Math.min(9, drop.vy + 34 * dt);
    drop.y += drop.vy * dt;
    // Into the middle of its column, as fast as it falls there.
    drop.vx += ((drop.c + 0.5 - drop.x) * 9 - drop.vx) * Math.min(1, dt * 12);
    drop.x += drop.vx * dt;
    const r = Math.floor(drop.y);
    if (drop.c < 0 || drop.c >= WIDE) {
      if (drop.y < HIGH + 0.9) return true;
      return this.spill(drop);
    }
    if (r >= HIGH) return this.toTheFoot(drop);
    if (r < drop.from) return true;
    const piece = this.board.get(at(drop.c, r));
    if (!piece) return true;
    const x = drop.x - piece.c;
    const top = { chute: chuteFloor(piece.dir, Math.min(1, Math.max(0, x))), knot: 0.3, wheel: 0.14 }[piece.kind] ?? 0.2;
    if (drop.y - r < top) return true;
    // Fallen far, some of it splashes away: one drop in so many, told apart by colour.
    if (this.splashed(piece, drop, r)) return this.spill(drop, true);
    return this.land(drop, piece);
  }

  splashed(where, drop, r) {
    const share = splashShare(r - drop.from);
    if (!share) return false;
    const key = `${where.c},${r},${drop.hue}`;
    const all = (this.splashing.get(key) || 0) + share;
    this.splashing.set(key, all % 1);
    return all >= 1;
  }

  land(drop, piece) {
    const part = this.parts.get(piece);
    const { c, r } = piece;
    if (!drop.quiet && this.time - (part.heard || -1) > 0.09) {
      part.heard = this.time;
      this.tell('land', { piece, drop: r - drop.from, hue: drop.hue });
    }
    if (piece.kind === 'knot') return this.spill(drop, true);
    if (piece.kind === 'chute') {
      const end = piece.dir > 0 ? 1.02 : -0.02;
      drop.path = [[c + end, r + chuteFloor(piece.dir, end)]];
      drop.speed = Math.max(1.6, Math.min(4, drop.vy * 0.5));
      drop.to = { c: c + piece.dir, from: r + 1, vx: piece.dir * 2.4 };
      return true;
    }
    if (piece.kind === 'split') {
      part.swing[drop.hue] = -(part.swing[drop.hue] || 1);
      const side = part.swing[drop.hue];
      drop.gush = false;
      drop.thin = (drop.thin || 0) + 1;
      drop.path = [[c + 0.5, r + 0.42], [c + 0.5 + side * 0.52, r + 0.88]];
      drop.speed = 3;
      drop.to = { c: c + side, from: r + 1, vx: side * 2.2 };
      return true;
    }
    if (piece.kind === 'wheel') {
      const turns = !piece.stiff || drop.gush;
      if (turns) {
        part.taken += 1;
        part.speed = Math.min(7, part.speed + 0.7);
        if (piece.link && part.taken >= WHEEL_NEEDS && !this.open.has(piece.link)) {
          this.open.add(piece.link);
          this.tell('gate', { link: piece.link });
        }
      }
      drop.path = [[c + 0.84, r + 0.3], [c + 0.88, r + 0.6], [c + 0.5, r + 0.95]];
      drop.speed = 4;
      drop.to = { c, from: r + 1, vx: 0 };
      return true;
    }
    if (piece.kind === 'gate') part.held.push({ n: drop.n, hue: drop.hue, gush: drop.gush });
    if (piece.kind === 'bucket') (part.tipping ? part.next : part.held).push({ n: drop.n, hue: drop.hue, gush: drop.gush });
    return false;
  }

  /** Along a piece: from bend to bend, then let fall. */
  follow(drop, dt) {
    drop.speed = Math.min(4.6, drop.speed + 5 * dt);
    let go = drop.speed * dt;
    while (go > 0 && drop.path.length) {
      const [x, y] = drop.path[0];
      const [dx, dy] = [x - drop.x, y - drop.y];
      const far = Math.hypot(dx, dy);
      if (far <= go) {
        drop.x = x;
        drop.y = y;
        drop.path.shift();
        go -= far;
      } else {
        drop.vx = (dx / far) * drop.speed;
        drop.vy = (dy / far) * drop.speed;
        drop.x += (dx / far) * go;
        drop.y += (dy / far) * go;
        go = 0;
      }
    }
    if (!drop.path.length) Object.assign(drop, { path: null, vy: Math.min(3, Math.max(1, drop.vy)), ...drop.to });
    return true;
  }

  toTheFoot(drop) {
    const i = this.level.glasses.findIndex((glass) => glass.c === drop.c);
    if (i < 0) return drop.y < HIGH + 1.7 ? true : this.spill(drop);
    if (!drop.in && this.splashed({ c: drop.c }, drop, HIGH)) return this.spill(drop, true);
    drop.in = true;
    const caught = this.caught[i];
    const all = caught[0] + caught[1];
    if (drop.y < HIGH + 1.7 - (all / GLASS) * 1.5) return true;
    const before = glassRight(this.level.glasses[i], caught);
    caught[drop.hue === 'yellow' ? 1 : 0] += 1;
    if (!before && glassRight(this.level.glasses[i], caught)) this.tell('right', { glass: i });
    if (all % 3 === 0) this.tell('in', { glass: i, all, hue: drop.hue });
    return false;
  }

  spill(drop, splash = false) {
    this.lost += 1;
    this.tell('spill', { x: drop.x, y: drop.y, hue: drop.hue, splash });
    return false;
  }

  state() {
    return {
      time: this.time,
      running: this.running,
      done: this.done,
      poured: this.poured,
      lost: this.lost,
      caught: this.caught.map((one) => [...one]),
      drops: this.drops.length,
      open: [...this.open],
      left: { ...this.left },
      placed: this.placed.map(({ id, kind, c, r, dir }) => ({ id, kind, c, r, dir })),
    };
  }
}
