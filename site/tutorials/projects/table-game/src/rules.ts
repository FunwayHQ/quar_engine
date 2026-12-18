// [grid]
/** The well: three cells by three, six layers deep. */
export const SIDE = 3;
export const LAYERS = 6;
/** A cell's side in metres: the well is 18 cm square, 36 cm tall. */
export const CELL = 0.06;

/** A cell of the well: across (x), up (y) and towards you (z). */
export type Cell = [number, number, number];
// [/grid]

// [shapes]
/** The pieces: flat, of one to three cubes. */
const SHAPES: Cell[][] = [
  [[0, 0, 0]],
  [[0, 0, 0], [1, 0, 0]],
  [[0, 0, 0], [1, 0, 0], [2, 0, 0]],
  [[0, 0, 0], [1, 0, 0], [0, 0, 1]],
];
// [/shapes]

/** What happened, for the sounds. */
export type Happened =
  | 'start' | 'move' | 'turn' | 'land' | 'clear' | 'over';

// [well]
/** The game's rules, with nothing of drawing or of the phone. */
export class Well {
  /** Settled cubes: 1 where one lies, by `at(x, y, z)`. */
  filled = new Uint8Array(SIDE * SIDE * LAYERS);
  /** The falling piece's cells; none once the game is over. */
  piece: Cell[] = [];
  score = 0;
  over = true;
  /** Seconds until the piece falls a layer. */
  private wait = 0;
  private heard = new Set<(what: Happened) => void>();

  /** Calls `hear(what)` when something happens; gives its undo. */
  hear(hear: (what: Happened) => void) {
    this.heard.add(hear);
    return () => {
      this.heard.delete(hear);
    };
  }

  start() {
    this.filled.fill(0);
    this.score = 0;
    this.over = false;
    this.tell('start');
    this.next();
  }

  /** Ends the game where it is, without a word. */
  stop() {
    this.over = true;
    this.piece = [];
  }
// [/well]

  // [time]
  /** Seconds between layers: quicker as the score grows. */
  private get pace() {
    return Math.max(0.25, 0.9 - this.score * 0.03);
  }

  /** Time passes: `seconds` since the frame before. */
  step(seconds: number) {
    if (this.over) return;
    this.wait -= Math.min(seconds, 0.5);
    while (this.wait <= 0 && !this.over) {
      this.wait += this.pace;
      if (!this.shift(0, -1, 0)) this.settle();
    }
  }
  // [/time]

  // [moves]
  /** Slides the piece a cell across (dx) or towards you (dz). */
  move(dx: number, dz: number) {
    if (this.shift(dx, 0, dz)) this.tell('move');
  }

  /** A quarter turn about up, about the piece's first cube. */
  turn() {
    if (this.over) return;
    const [x0, , z0] = this.piece[0];
    const turned = this.piece.map(([x, y, z]): Cell =>
      [x0 + (z - z0), y, z0 - (x - x0)]);
    // Against a wall, a cell aside may make room for it.
    for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0],
      [0, 1], [0, -1]]) {
      const tried = turned.map(([x, y, z]): Cell =>
        [x + dx, y, z + dz]);
      if (this.fits(tried)) {
        this.piece = tried;
        this.tell('turn');
        return;
      }
    }
  }

  /** Drops the piece as far as it goes, where it settles. */
  drop() {
    if (this.over) return;
    while (this.shift(0, -1, 0));
    this.settle();
  }
  // [/moves]

  // [landing]
  /** How many layers the piece would fall if dropped now. */
  landing() {
    let fall = 0;
    const below = (n: number) =>
      this.piece.map(([x, y, z]): Cell => [x, y - n, z]);
    while (this.piece.length && this.fits(below(fall + 1))) {
      fall += 1;
    }
    return fall;
  }
  // [/landing]

  // [fits]
  /** Whether a cell is filled. */
  isFilled(x: number, y: number, z: number) {
    return this.filled[(y * SIDE + z) * SIDE + x] === 1;
  }

  /** Whether cells are all inside the well and free. */
  private fits(cells: Cell[]) {
    return cells.every(([x, y, z]) =>
      x >= 0 && x < SIDE && z >= 0 && z < SIDE &&
      y >= 0 && y < LAYERS && !this.isFilled(x, y, z));
  }

  /** Moves the piece if it fits there; says whether it did. */
  private shift(dx: number, dy: number, dz: number) {
    if (this.over) return false;
    const moved = this.piece.map(([x, y, z]): Cell =>
      [x + dx, y + dy, z + dz]);
    if (!this.fits(moved)) return false;
    this.piece = moved;
    return true;
  }
  // [/fits]

  // [settle]
  /** The piece stays where it is; full layers go. */
  private settle() {
    for (const [x, y, z] of this.piece) {
      this.filled[(y * SIDE + z) * SIDE + x] = 1;
    }
    const layer = SIDE * SIDE;
    let cleared = 0;
    for (let y = LAYERS - 1; y >= 0; y -= 1) {
      const cells = this.filled.subarray(y * layer, (y + 1) * layer);
      if (!cells.every((filled) => filled === 1)) continue;
      // What lies above comes down a layer.
      this.filled.copyWithin(y * layer, (y + 1) * layer);
      this.filled.fill(0, (LAYERS - 1) * layer);
      cleared += 1;
    }
    this.score += cleared;
    this.tell(cleared ? 'clear' : 'land');
    this.next();
  }

  /** A new piece at the top, in the middle; none: game over. */
  private next() {
    const shape = SHAPES[Math.floor(Math.random() * SHAPES.length)];
    this.piece = shape.map(([x, y, z]): Cell =>
      [x, LAYERS - 1 + y, z + 1]);
    this.wait = this.pace;
    if (!this.fits(this.piece)) {
      this.over = true;
      this.piece = [];
      this.tell('over');
    }
  }
  // [/settle]

  private tell(what: Happened) {
    for (const hear of this.heard) hear(what);
  }
}
