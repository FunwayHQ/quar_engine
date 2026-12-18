/**
 * Glasswell's rules, with nothing of the page in them: a glass well four
 * cells wide, four deep and eight tall; pieces of three or four cubes come
 * in above its rim and fall a layer at a time; a layer that fills is
 * cleared, and what stood above it comes down. The pace quickens every four
 * layers cleared.
 *
 * Cells are counted in the well's own axes: x across, z from back to front,
 * y up from the well's floor. A piece is moved, turned about the vertical
 * (y) and tipped about the two level axes (x and z), each a quarter turn,
 * nudged aside where it would turn into a wall or another cube.
 */

/** The well's size in cells. */
export const WIDE = 4;
export const DEEP = 4;
export const TALL = 8;
/** Layers above the rim where a piece comes in and may be turned. */
export const ROOM = 4;
/** A cell's side, metres: the well is 20 cm square and 40 cm tall at its real size. */
export const CELL = 0.05;

export type Cell = [number, number, number];
export type Axis = 'x' | 'y' | 'z';

/** The pieces: Glasswell's own set, flat ones and three that stand out of a plane. */
export const KINDS = {
  bar: { name: 'Bar', cells: [[0, 0, 0], [1, 0, 0], [2, 0, 0]] },
  corner: { name: 'Corner', cells: [[0, 0, 0], [1, 0, 0], [0, 0, 1]] },
  long: { name: 'Long bar', cells: [[0, 0, 0], [1, 0, 0], [2, 0, 0], [3, 0, 0]] },
  block: { name: 'Block', cells: [[0, 0, 0], [1, 0, 0], [0, 0, 1], [1, 0, 1]] },
  tee: { name: 'Tee', cells: [[0, 0, 0], [1, 0, 0], [2, 0, 0], [1, 0, 1]] },
  hook: { name: 'Hook', cells: [[0, 0, 0], [1, 0, 0], [2, 0, 0], [2, 0, 1]] },
  step: { name: 'Step', cells: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [2, 0, 1]] },
  tripod: { name: 'Tripod', cells: [[0, 0, 0], [1, 0, 0], [0, 0, 1], [0, 1, 0]] },
  twist: { name: 'Twist', cells: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [1, 1, 1]] },
} as const satisfies Record<string, { name: string; cells: readonly (readonly [number, number, number])[] }>;

export type KindName = keyof typeof KINDS;
export const KIND_NAMES = Object.keys(KINDS) as KindName[];

/** Seconds a piece waits on what it rests on before it settles; a move or a turn there waits again, up to `MOST_WAITS` times. */
const LOCK_S = 0.5;
const MOST_WAITS = 10;
/** Seconds a full layer shows its clearing before it goes. */
export const CLEAR_S = 0.55;
/** Seconds between one piece settling and the next coming in. */
const SPAWN_S = 0.12;
/** Layers cleared for each step of pace. */
export const LAYERS_A_LEVEL = 4;
/** Points for one, two, three and four layers cleared at once, times the level. */
const CLEARED_SCORE = [0, 100, 300, 600, 1000];
/** Points for each layer a piece is dropped. */
const DROP_SCORE = 2;

/** Seconds a piece takes to fall one layer at a level: 1.1 s at the first, a sixth less at each, never under 0.14. */
export function fallEvery(level: number): number {
  return Math.max(0.14, 1.1 * 0.84 ** (level - 1));
}

export type Phase = 'waiting' | 'playing' | 'clearing' | 'paused' | 'over';
/** Why the game waits: asked to, the page hidden, or the tracking lost the well. */
export type PauseReason = 'asked' | 'hidden' | 'lost';

export type GameEvent =
  | { type: 'spawn'; kind: KindName }
  | { type: 'move' }
  | { type: 'turn'; axis: Axis }
  | { type: 'blocked' }
  | { type: 'land' }
  | { type: 'drop'; fell: number }
  | { type: 'clear'; layers: number[] }
  | { type: 'level'; level: number }
  | { type: 'over'; score: number; best: boolean }
  | { type: 'pause'; reason: PauseReason }
  | { type: 'resume' };

/** What the page shows of the game, as one value that changes only when one of these does. */
export interface GameState {
  phase: Phase;
  score: number;
  layers: number;
  level: number;
  pieces: number;
  next: KindName;
  best: number;
  paused: PauseReason[];
}

const BEST_KEY = 'quar-glasswell-best';

/** A small seeded generator (mulberry32). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A quarter turn of `v` about `axis`, anticlockwise as seen from the axis's positive end for `dir` 1. */
export function quarterTurn([x, y, z]: Cell, axis: Axis, dir: 1 | -1): Cell {
  if (axis === 'y') return dir > 0 ? [z, y, -x] : [-z, y, x];
  if (axis === 'x') return dir > 0 ? [x, -z, y] : [x, z, -y];
  return dir > 0 ? [-y, x, z] : [y, -x, z];
}

/**
 * A falling piece. It turns about its own middle, which lies on a cell or
 * between two (each counted in half cells, `middle`), and its cubes are
 * kept as where they lie from it (`offsets`, in half cells too). Turned,
 * a piece whose middle must move half a cell to keep its cubes on cells
 * moves it back and forth between the same two places, so that four turns
 * bring it back where it was.
 */
export interface Piece {
  kind: KindName;
  middle: Cell;
  offsets: Cell[];
  /** Its cubes' cells. */
  cells: Cell[];
}

export function makePiece(kind: KindName, at: Cell): Piece {
  const cells = KINDS[kind].cells.map((c) => [c[0] + at[0], c[1] + at[1], c[2] + at[2]] as Cell);
  const middle = [0, 1, 2].map((a) => Math.min(...cells.map((c) => c[a])) + Math.max(...cells.map((c) => c[a]))) as Cell;
  return { kind, middle, offsets: cells.map((c) => c.map((v, a) => 2 * v - middle[a]) as Cell), cells };
}

function cellsOf(middle: Cell, offsets: Cell[]): Cell[] {
  return offsets.map((o) => [(middle[0] + o[0]) / 2, (middle[1] + o[1]) / 2, (middle[2] + o[2]) / 2] as Cell);
}

/** The piece a quarter turn about its middle (not yet nudged). */
export function turnedPiece(piece: Piece, axis: Axis, dir: 1 | -1): Piece {
  const offsets = piece.offsets.map((o) => quarterTurn(o, axis, dir));
  const middle = piece.middle.map((m, a) => ((m + offsets[0][a]) % 2 === 0 ? m : m + (((m % 2) + 2) % 2 === 0 ? 1 : -1))) as Cell;
  return { kind: piece.kind, middle, offsets, cells: cellsOf(middle, offsets) };
}

/** The piece moved whole cells. */
export function movedPiece(piece: Piece, by: Cell): Piece {
  const middle = piece.middle.map((m, a) => m + 2 * by[a]) as Cell;
  return { kind: piece.kind, middle, offsets: piece.offsets, cells: cellsOf(middle, piece.offsets) };
}

/** Where a turned piece may be nudged to, in order: not at all, a cell aside, up a cell, two cells aside. */
const NUDGES: Cell[] = [
  [0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0],
  [2, 0, 0], [-2, 0, 0], [0, 0, 2], [0, 0, -2], [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1],
];

export class Game {
  /** Each cell of the well: 0 empty, else 1 and the number of the kind it came from. */
  readonly grid = new Uint8Array(WIDE * DEEP * (TALL + ROOM));
  /** The falling piece, or null between pieces. */
  piece: Piece | null = null;
  /** The layers being cleared and how far through (seconds). */
  clearing: { layers: number[]; t: number } | null = null;
  /** How many times the falling piece has come down a layer, for the drawing to follow smoothly. */
  fallen = 0;
  /** Seconds since the piece last came down, against how long a fall takes now: for the drawing. */
  fallShare = 0;

  private phase: Phase = 'waiting';
  private beforePause: Phase = 'playing';
  private readonly paused = new Set<PauseReason>();
  private score = 0;
  private layers = 0;
  private level = 1;
  private pieces = 0;
  private best = 0;
  private next: KindName;
  private fallIn = 0;
  private lockIn: number | null = null;
  private waits = 0;
  private spawnIn: number | null = null;
  private bag: KindName[] = [];
  private queued: KindName[] = [];
  private random: () => number;
  private state: GameState;
  private readonly listeners = new Set<() => void>();
  private readonly hearers = new Set<(event: GameEvent) => void>();

  constructor({ seed = Date.now() }: { seed?: number } = {}) {
    this.random = seeded(seed);
    try {
      this.best = Number(localStorage.getItem(BEST_KEY)) || 0;
    } catch {
      this.best = 0;
    }
    this.next = this.draw();
    this.state = this.snapshot();
  }

  // ------------------------------------------------ for React and the page

  getState = (): GameState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Told of what happens, for sounds and effects. */
  hear(hearer: (event: GameEvent) => void): () => void {
    this.hearers.add(hearer);
    return () => this.hearers.delete(hearer);
  }

  /** Whether the cell is taken (outside the well counts as taken, but for the room above it). */
  taken(x: number, y: number, z: number): boolean {
    if (x < 0 || x >= WIDE || z < 0 || z >= DEEP || y < 0) return true;
    if (y >= TALL + ROOM) return false;
    return this.grid[this.at(x, y, z)] !== 0;
  }

  /** What settled in a cell: the kind's number and 1, or 0. */
  cell(x: number, y: number, z: number): number {
    return this.grid[this.at(x, y, z)];
  }

  /** How many layers the falling piece would fall if dropped now. */
  landing(): number {
    if (!this.piece) return 0;
    let fall = 0;
    while (this.fits(this.piece.cells, [0, -(fall + 1), 0])) fall += 1;
    return fall;
  }

  /** The pieces to come next, before the drawn ones: for the tests, and for a game played to a plan. */
  queue(kinds: KindName[]): void {
    if (!kinds.length) return;
    // First of all, the next piece already drawn coming after them.
    this.queued = [...kinds, this.next, ...this.queued];
    this.next = this.draw();
    this.changed();
  }

  // ------------------------------------------------ playing

  /** A new game: the well emptied, the score to nothing, the first piece in. */
  start(): void {
    this.grid.fill(0);
    this.score = this.layers = this.pieces = 0;
    this.level = 1;
    this.clearing = null;
    this.paused.clear();
    this.phase = 'playing';
    this.piece = null;
    this.spawnIn = null;
    this.spawn();
    this.changed();
  }

  /** The game set aside: nothing in the well, waiting for a new one. */
  stop(): void {
    this.grid.fill(0);
    this.piece = null;
    this.clearing = null;
    this.paused.clear();
    this.phase = 'waiting';
    this.changed();
  }

  /** Time goes on by `dt` seconds (the frame's own time: the game keeps pace however often it is drawn). */
  step(dt: number): void {
    let left = Math.min(Math.max(0, dt), 0.5);
    // In steps no longer than a fall at the fastest, so that a slow frame does not skip a layer's check.
    while (left > 0) {
      const t = Math.min(left, 0.05);
      left -= t;
      this.tick(t);
    }
  }

  private tick(dt: number): void {
    if (this.phase === 'clearing' && this.clearing) {
      this.clearing.t += dt;
      if (this.clearing.t >= CLEAR_S) this.finishClearing();
      return;
    }
    if (this.phase !== 'playing') return;
    if (this.spawnIn !== null) {
      this.spawnIn -= dt;
      if (this.spawnIn <= 0) {
        this.spawnIn = null;
        this.spawn();
      }
      return;
    }
    const piece = this.piece;
    if (!piece) return;
    const every = fallEvery(this.level);
    if (this.lockIn !== null) {
      this.fallShare = 0;
      this.lockIn -= dt;
      if (this.fits(piece.cells, [0, -1, 0])) {
        this.lockIn = null;
        this.fallIn = every;
      } else if (this.lockIn <= 0) {
        this.settle();
      }
      return;
    }
    this.fallIn -= dt;
    this.fallShare = Math.min(1, 1 - this.fallIn / every);
    if (this.fallIn > 0) return;
    if (this.fits(piece.cells, [0, -1, 0])) {
      this.piece = movedPiece(piece, [0, -1, 0]);
      this.fallen += 1;
      this.fallIn += every;
      this.fallShare = 0;
      if (!this.fits(this.piece.cells, [0, -1, 0])) this.lockIn = LOCK_S;
    } else {
      this.lockIn = LOCK_S;
    }
  }

  /** The piece a cell along the well's floor; false where that is taken. */
  move(dx: number, dz: number): boolean {
    if (!this.canAct()) return false;
    const piece = this.piece as Piece;
    if (!this.fits(piece.cells, [dx, 0, dz])) {
      this.tell({ type: 'blocked' });
      return false;
    }
    this.piece = movedPiece(piece, [dx, 0, dz]);
    this.rested();
    this.tell({ type: 'move' });
    return true;
  }

  /** The piece a quarter turn about `axis` (anticlockwise seen from its positive end for 1), nudged aside where it must be; false where it cannot turn. */
  turn(axis: Axis, dir: 1 | -1): boolean {
    if (!this.canAct()) return false;
    const next = turnedPiece(this.piece as Piece, axis, dir);
    for (const nudge of NUDGES) {
      if (this.fits(next.cells, nudge)) {
        this.piece = movedPiece(next, nudge);
        this.rested();
        this.tell({ type: 'turn', axis });
        return true;
      }
    }
    this.tell({ type: 'blocked' });
    return false;
  }

  /** The piece straight down onto what is below it, and settled there; how many layers it fell. */
  drop(): number {
    if (!this.canAct()) return 0;
    const fell = this.landing();
    this.piece = movedPiece(this.piece as Piece, [0, -fell, 0]);
    this.fallen += fell;
    this.score += DROP_SCORE * fell;
    this.tell({ type: 'drop', fell });
    this.settle();
    return fell;
  }

  /** The game waits, for `reason`, until every reason it waits for is gone. */
  pause(reason: PauseReason): void {
    if (this.phase === 'waiting' || this.phase === 'over') return;
    const had = this.paused.size;
    this.paused.add(reason);
    if (!had) {
      this.beforePause = this.phase;
      this.phase = 'paused';
    }
    if (this.paused.size !== had) {
      this.tell({ type: 'pause', reason });
      this.changed();
    }
  }

  /** One reason to wait gone (all of them where none is given, but the tracking's); the game goes on once none is left. */
  resume(reason?: PauseReason): void {
    if (this.phase !== 'paused') return;
    if (reason) this.paused.delete(reason);
    else {
      this.paused.delete('asked');
      this.paused.delete('hidden');
    }
    if (this.paused.size) {
      this.changed();
      return;
    }
    this.phase = this.beforePause;
    this.tell({ type: 'resume' });
    this.changed();
  }

  private canAct(): boolean {
    return this.phase === 'playing' && this.piece !== null && this.spawnIn === null;
  }

  /** A piece resting on something waits again after a move or a turn, a few times. */
  private rested(): void {
    const piece = this.piece;
    if (!piece) return;
    if (this.fits(piece.cells, [0, -1, 0])) {
      if (this.lockIn !== null) {
        this.lockIn = null;
        this.fallIn = fallEvery(this.level);
      }
    } else if (this.lockIn !== null && this.waits < MOST_WAITS) {
      this.waits += 1;
      this.lockIn = LOCK_S;
    }
  }

  private spawn(): void {
    const kind = this.next;
    this.next = this.draw();
    const cells = KINDS[kind].cells;
    const size = [0, 2].map((a) => Math.max(...cells.map((c) => c[a])) + 1);
    this.piece = makePiece(kind, [Math.floor((WIDE - size[0]) / 2), TALL, Math.floor((DEEP - size[1]) / 2)]);
    this.fallIn = fallEvery(this.level);
    this.fallShare = 0;
    this.lockIn = null;
    this.waits = 0;
    this.pieces += 1;
    this.tell({ type: 'spawn', kind });
    this.changed();
  }

  /** The piece becomes part of the well; full layers begin to clear, or the next piece comes. */
  private settle(): void {
    const piece = this.piece;
    if (!piece) return;
    const mark = 1 + KIND_NAMES.indexOf(piece.kind);
    for (const [x, y, z] of piece.cells) this.grid[this.at(x, y, z)] = mark;
    this.piece = null;
    this.lockIn = null;
    this.tell({ type: 'land' });
    if (piece.cells.some((c) => c[1] >= TALL)) {
      this.gameOver();
      return;
    }
    const full: number[] = [];
    for (let y = 0; y < TALL; y++) if (this.full(y)) full.push(y);
    if (full.length) {
      this.phase = 'clearing';
      this.clearing = { layers: full, t: 0 };
      this.tell({ type: 'clear', layers: full });
    } else {
      this.spawnIn = SPAWN_S;
    }
    this.changed();
  }

  private finishClearing(): void {
    const layers = this.clearing?.layers ?? [];
    this.clearing = null;
    // From the top down, so that each layer's number still holds.
    for (const y of [...layers].sort((a, b) => b - a)) {
      for (let above = y; above < TALL + ROOM - 1; above++) {
        for (let x = 0; x < WIDE; x++) for (let z = 0; z < DEEP; z++) this.grid[this.at(x, above, z)] = this.grid[this.at(x, above + 1, z)];
      }
      for (let x = 0; x < WIDE; x++) for (let z = 0; z < DEEP; z++) this.grid[this.at(x, TALL + ROOM - 1, z)] = 0;
    }
    const before = this.level;
    this.layers += layers.length;
    this.score += CLEARED_SCORE[Math.min(4, layers.length)] * this.level;
    this.level = 1 + Math.floor(this.layers / LAYERS_A_LEVEL);
    if (this.level !== before) this.tell({ type: 'level', level: this.level });
    this.phase = this.paused.size ? 'paused' : 'playing';
    if (this.phase === 'paused') this.beforePause = 'playing';
    this.spawnIn = SPAWN_S;
    this.changed();
  }

  private gameOver(): void {
    this.phase = 'over';
    const best = this.score > this.best;
    if (best) {
      this.best = this.score;
      try {
        localStorage.setItem(BEST_KEY, String(this.best));
      } catch {
        // Private browsing: kept for this visit only.
      }
    }
    this.tell({ type: 'over', score: this.score, best });
    this.changed();
  }

  private full(y: number): boolean {
    for (let x = 0; x < WIDE; x++) for (let z = 0; z < DEEP; z++) if (!this.grid[this.at(x, y, z)]) return false;
    return true;
  }

  private fits(cells: Cell[], by: Cell): boolean {
    return cells.every(([x, y, z]) => !this.taken(x + by[0], y + by[1], z + by[2]));
  }

  private draw(): KindName {
    const queued = this.queued.shift();
    if (queued) return queued;
    if (!this.bag.length) {
      // Every kind once in each bag, in a shuffled order: no long wait for any of them.
      this.bag = [...KIND_NAMES];
      for (let i = this.bag.length - 1; i > 0; i--) {
        const j = Math.floor(this.random() * (i + 1));
        [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]];
      }
    }
    return this.bag.pop() as KindName;
  }

  private at(x: number, y: number, z: number): number {
    return (y * DEEP + z) * WIDE + x;
  }

  private tell(event: GameEvent): void {
    for (const hearer of this.hearers) hearer(event);
  }

  private snapshot(): GameState {
    return {
      phase: this.phase,
      score: this.score,
      layers: this.layers,
      level: this.level,
      pieces: this.pieces,
      next: this.next,
      best: this.best,
      paused: [...this.paused],
    };
  }

  private changed(): void {
    this.state = this.snapshot();
    for (const listener of this.listeners) listener();
  }
}

export function shift(cells: Cell[], [dx, dy, dz]: Cell): Cell[] {
  return cells.map(([x, y, z]) => [x + dx, y + dy, z + dz] as Cell);
}
