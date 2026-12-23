/**
 * Triangles gathered with what each corner carries, for the demos whose
 * towns are made in code (Quaylight, Highglass). Numbers only (no Three.js):
 * the drawing makes meshes of the pieces.
 */
/** A mesh with more corners than this draws wrongly on some chips (as the heart did): each soup is cut into pieces below it. */
export const PIECE_MOST = 16000;

export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const unit = (v) => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

/** Colours as light (linear), from how a screen gives them. */
export const light = (hex) => [16, 8, 0].map((shift) => { const v = ((hex >> shift) & 255) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });

/** Triangles gathered with what each corner carries: place, facing, `uv`, colour, and four numbers of its own. */
export class Soup {
  constructor() { this.pieces = []; this.fresh(); }

  fresh() {
    if (this.now?.index.length) this.pieces.push(this.now);
    this.now = { position: [], normal: [], uv: [], color: [], extra: [], index: [] };
  }

  room(corners) { if (this.now.position.length / 3 + corners > PIECE_MOST) this.fresh(); return this.now.position.length / 3; }

  corner(p, n, uv, c, e) {
    const { now } = this;
    now.position.push(p[0], p[1], p[2]);
    now.normal.push(n[0], n[1], n[2]);
    now.uv.push(uv[0], uv[1]);
    now.color.push(c[0], c[1], c[2]);
    now.extra.push(e[0], e[1], e[2], e[3]);
  }

  /** Four corners in turn, anticlockwise from outside. */
  quad(a, b, c, d, { colour = [1, 1, 1], extra = ZERO, uv = SQUARE, normal = null } = {}) {
    const at = this.room(4);
    const n = normal ?? unit(cross(minus(b, a), minus(d, a)));
    [a, b, c, d].forEach((p, k) => this.corner(p, n, uv[k], colour, extra));
    this.now.index.push(at, at + 1, at + 2, at, at + 2, at + 3);
  }

  tri(a, b, c, { colour = [1, 1, 1], extra = ZERO, uv = SQUARE, normal = null } = {}) {
    const at = this.room(3);
    const n = normal ?? unit(cross(minus(b, a), minus(c, a)));
    [a, b, c].forEach((p, k) => this.corner(p, n, uv[k], colour, extra));
    this.now.index.push(at, at + 1, at + 2);
  }

  /** A grid of places (rows of points), smooth across it: `out(p, i, j)` a normal, or worked out. */
  sheet(rows, { colour = [1, 1, 1], extra = ZERO, uv = null, flip = false, tint = null } = {}) {
    const m = rows.length;
    const n = rows[0].length;
    const at = this.room(m * n);
    const facing = (i, j) => cross(minus(rows[j][Math.min(n - 1, i + 1)], rows[j][Math.max(0, i - 1)]), minus(rows[Math.min(m - 1, j + 1)][i], rows[Math.max(0, j - 1)][i]));
    for (let j = 0; j < m; j += 1) {
      for (let i = 0; i < n; i += 1) {
        // Where a row draws together to a point, its neighbour says which way it faces.
        let normal = facing(i, j);
        if (Math.hypot(...normal) < 1e-12) normal = facing(i, j ? j - 1 : 1);
        if (Math.hypot(...normal) < 1e-12) normal = [0, 1, 0];
        normal = unit(normal);
        if (flip) normal = normal.map((v) => -v);
        this.corner(rows[j][i], normal, uv ? uv(i, j) : [i / (n - 1), j / (m - 1)], tint ? tint(i, j) : colour, extra);
      }
    }
    for (let j = 0; j < m - 1; j += 1) {
      for (let i = 0; i < n - 1; i += 1) {
        const a = at + j * n + i;
        const [b, c, d] = [a + 1, a + n + 1, a + n];
        if (flip) this.now.index.push(a, c, b, a, d, c);
        else this.now.index.push(a, b, c, a, c, d);
      }
    }
  }

  /** A box about a middle, turned about up. `skip`: sides left out ('bottom', 'top'). */
  box(at, size, turn = 0, options = {}) {
    const [w, h, d] = size.map((v) => v / 2);
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const p = (x, y, z) => [at[0] + x * c + z * s, at[1] + y, at[2] - x * s + z * c];
    const v = [p(-w, -h, d), p(w, -h, d), p(w, h, d), p(-w, h, d), p(-w, -h, -d), p(w, -h, -d), p(w, h, -d), p(-w, h, -d)];
    const { skip = [] } = options;
    this.quad(v[0], v[1], v[2], v[3], options);
    this.quad(v[1], v[5], v[6], v[2], options);
    this.quad(v[5], v[4], v[7], v[6], options);
    this.quad(v[4], v[0], v[3], v[7], options);
    if (!skip.includes('top')) this.quad(v[3], v[2], v[6], v[7], options);
    if (!skip.includes('bottom')) this.quad(v[4], v[5], v[1], v[0], options);
  }

  /** A turned shape: `profile` of `[radius, height]` from the bottom up, about a place. */
  lathe(at, profile, sides = 8, { colour = [1, 1, 1], extra = ZERO, tint = null, turn = 0, squash = 1 } = {}) {
    const rows = profile.map(([r, y]) => Array.from({ length: sides + 1 }, (_, k) => { const a = (k / sides) * Math.PI * 2 + turn; return [at[0] + Math.sin(a) * r, at[1] + y, at[2] + Math.cos(a) * r * squash]; }));
    const first = this.now.position.length;
    this.sheet(rows, { colour, extra, tint: tint ? (i, j) => tint(j) : null });
    // Round, not by the sheet's own differences, which tear where a profile stands still.
    const { now } = this;
    const start = now.position.length === first ? 0 : now.position.length - rows.length * (sides + 1) * 3;
    profile.forEach(([r], j) => {
      const below = profile[Math.max(0, j - 1)];
      const above = profile[Math.min(profile.length - 1, j + 1)];
      const slope = [above[1] - below[1], below[0] - above[0]];
      for (let k = 0; k <= sides; k += 1) {
        const a = (k / sides) * Math.PI * 2 + turn;
        const n = unit([Math.sin(a) * slope[0], slope[1], Math.cos(a) * slope[0]]);
        const o = start + (j * (sides + 1) + k) * 3;
        now.normal[o] = n[0]; now.normal[o + 1] = n[1]; now.normal[o + 2] = n[2];
      }
      void r;
    });
  }

  /** A round bar between two places. */
  bar(a, b, r, { colour = [1, 1, 1], extra = ZERO, sides = 5, thin = r } = {}) {
    const way = unit(minus(b, a));
    const u = unit(cross(way, Math.abs(way[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
    const v = cross(way, u);
    const at = this.room((sides + 1) * 2);
    for (const [p, far] of [[a, r], [b, thin]]) for (let k = 0; k <= sides; k += 1) { const t = (k / sides) * Math.PI * 2; const n = [0, 1, 2].map((i) => u[i] * Math.cos(t) + v[i] * Math.sin(t)); this.corner([0, 1, 2].map((i) => p[i] + n[i] * far), n, [k / sides, far === r ? 0 : 1], colour, extra); }
    for (let k = 0; k < sides; k += 1) { const o = at + k; this.now.index.push(o, o + 1, o + sides + 2, o, o + sides + 2, o + sides + 1); }
  }

  /** The pieces, done with. */
  done() { this.fresh(); this.now = null; return this.pieces; }
}
const ZERO = [0, 0, 0, 0];
const SQUARE = [[0, 0], [1, 0], [1, 1], [0, 1]];
