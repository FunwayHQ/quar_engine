/**
 * The made-up room of the desktop preview, in the session's world: metres,
 * Y up, the origin where the view begins (1.5 m above the floor), facing
 * -Z. Its floor, walls and a table are surfaces, found as they come into
 * view, as a phone finds them; what a line of sight meets is worked out
 * here, the table's legs and edges included.
 */

import type { ARHit, ARSurface } from '../types';
import type { Vec3 } from '../world';

/** The floor, 1.5 m below where the view begins, and the ceiling, 2.6 m above the floor. */
export const FLOOR_Y = -1.5;
export const CEILING_Y = 1.1;
/** The walls: a room 6 m wide and 6 m deep, most of it ahead. */
export const ROOM = { minX: -3, maxX: 3, minZ: -4.5, maxZ: 1.5 } as const;
/** The table: 1.2 by 0.8 m, 75 cm high, its near edge 1.2 m ahead. */
export const TABLE = { minX: -0.6, maxX: 0.6, minZ: -2.0, maxZ: -1.2, top: FLOOR_Y + 0.75, thickness: 0.04, leg: 0.05, inset: 0.04 } as const;

/** A flat rectangle of the room, facing into it. */
export interface Panel {
  id: number;
  label: 'floor' | 'table' | 'wall' | 'ceiling';
  /** The axis it lies across (0 x, 1 y, 2 z), where along it, and which way it faces along it. */
  axis: 0 | 1 | 2;
  at: number;
  facing: 1 | -1;
  /** Its extent along the other two axes, the lower-numbered first. */
  from: readonly [number, number];
  to: readonly [number, number];
  /** Reported as a surface once seen (the ceiling is not: a phone seldom finds one). */
  surface: boolean;
}

/** The table top's number: the top face of its slab. */
export const TABLE_TOP = 2;

export const PANELS: readonly Panel[] = [
  { id: 1, label: 'floor', axis: 1, at: FLOOR_Y, facing: 1, from: [ROOM.minX, ROOM.minZ], to: [ROOM.maxX, ROOM.maxZ], surface: true },
  { id: TABLE_TOP, label: 'table', axis: 1, at: TABLE.top, facing: 1, from: [TABLE.minX, TABLE.minZ], to: [TABLE.maxX, TABLE.maxZ], surface: true },
  // Ahead, to the right, behind, to the left.
  { id: 3, label: 'wall', axis: 2, at: ROOM.minZ, facing: 1, from: [ROOM.minX, FLOOR_Y], to: [ROOM.maxX, CEILING_Y], surface: true },
  { id: 4, label: 'wall', axis: 0, at: ROOM.maxX, facing: -1, from: [FLOOR_Y, ROOM.minZ], to: [CEILING_Y, ROOM.maxZ], surface: true },
  { id: 5, label: 'wall', axis: 2, at: ROOM.maxZ, facing: -1, from: [ROOM.minX, FLOOR_Y], to: [ROOM.maxX, CEILING_Y], surface: true },
  { id: 6, label: 'wall', axis: 0, at: ROOM.minX, facing: 1, from: [FLOOR_Y, ROOM.minZ], to: [CEILING_Y, ROOM.maxZ], surface: true },
  { id: 7, label: 'ceiling', axis: 1, at: CEILING_Y, facing: -1, from: [ROOM.minX, ROOM.minZ], to: [ROOM.maxX, ROOM.maxZ], surface: false },
];

/** A solid block: the table's slab and its legs. `top` is the panel its top face is, if any. */
export interface Block {
  min: Vec3;
  max: Vec3;
  top: number | null;
}

function tableBlocks(): Block[] {
  const t = TABLE;
  const under = t.top - t.thickness;
  const blocks: Block[] = [{ min: [t.minX, under, t.minZ], max: [t.maxX, t.top, t.maxZ], top: TABLE_TOP }];
  for (const x of [t.minX + t.inset, t.maxX - t.inset - t.leg]) {
    for (const z of [t.minZ + t.inset, t.maxZ - t.inset - t.leg]) {
      blocks.push({ min: [x, FLOOR_Y, z], max: [x + t.leg, under, z + t.leg], top: null });
    }
  }
  return blocks;
}

export const BLOCKS: readonly Block[] = tableBlocks();

/** The other two axes of a panel, the lower-numbered first. */
export function across(axis: 0 | 1 | 2): [number, number] {
  return axis === 0 ? [1, 2] : axis === 1 ? [0, 2] : [0, 1];
}

/** A point of a panel's plane, `a` and `b` along its other two axes. */
function pointOn(panel: Panel, a: number, b: number): Vec3 {
  const point: Vec3 = [0, 0, 0];
  const [first, second] = across(panel.axis);
  point[panel.axis] = panel.at;
  point[first] = a;
  point[second] = b;
  return point;
}

function normalOf(panel: Panel): Vec3 {
  const normal: Vec3 = [0, 0, 0];
  normal[panel.axis] = panel.facing;
  return normal;
}

/** A panel as the session reports a surface. `changed` is the frame it was found in. */
export function surfaceOf(panel: Panel, changed: number): ARSurface {
  const [a0, b0] = panel.from;
  const [a1, b1] = panel.to;
  const outline = [pointOn(panel, a0, b0), pointOn(panel, a1, b0), pointOn(panel, a1, b1), pointOn(panel, a0, b1)].flat();
  return {
    id: panel.id,
    upright: panel.axis !== 1,
    floor: panel.label === 'floor',
    centre: pointOn(panel, (a0 + a1) / 2, (b0 + b1) / 2),
    normal: normalOf(panel),
    outline,
    area: (a1 - a0) * (b1 - b0),
    changed,
    label: panel.label,
  };
}

/** Where a line of sight first meets the room: how far along it, the point, the way the face met faces, and the panel (null for a leg or an edge of the table). */
export interface Meeting {
  distance: number;
  position: Vec3;
  normal: Vec3;
  panel: Panel | null;
}

/** Where the line from `origin` along `direction` (a unit vector) first meets something of the room, or null. */
export function meet(origin: Vec3, direction: Vec3): Meeting | null {
  let best: Meeting | null = null;
  for (const panel of PANELS) {
    // The table top is its slab's top face, below.
    if (panel.id === TABLE_TOP) continue;
    const along = direction[panel.axis];
    // Only from the side it faces.
    if (along * panel.facing >= 0) continue;
    const distance = (panel.at - origin[panel.axis]) / along;
    if (distance <= 1e-6 || (best && distance >= best.distance)) continue;
    const position: Vec3 = [origin[0] + direction[0] * distance, origin[1] + direction[1] * distance, origin[2] + direction[2] * distance];
    const [first, second] = across(panel.axis);
    if (position[first] < panel.from[0] || position[first] > panel.to[0] || position[second] < panel.from[1] || position[second] > panel.to[1]) continue;
    best = { distance, position, normal: normalOf(panel), panel };
  }
  for (const block of BLOCKS) {
    const met = enter(origin, direction, block);
    if (met && (!best || met.distance < best.distance)) best = met;
  }
  return best;
}

/** Where a line enters a block from outside (the slab method), or null. */
function enter(origin: Vec3, direction: Vec3, block: Block): Meeting | null {
  let near = -Infinity;
  let far = Infinity;
  let axis = -1;
  let side = 0;
  for (let i = 0; i < 3; i += 1) {
    const d = direction[i];
    if (Math.abs(d) < 1e-12) {
      if (origin[i] < block.min[i] || origin[i] > block.max[i]) return null;
      continue;
    }
    const t1 = (block.min[i] - origin[i]) / d;
    const t2 = (block.max[i] - origin[i]) / d;
    const t0 = Math.min(t1, t2);
    if (t0 > near) {
      near = t0;
      axis = i;
      // The face entered faces back along the line.
      side = d > 0 ? -1 : 1;
    }
    far = Math.min(far, Math.max(t1, t2));
  }
  if (axis < 0 || near > far || near <= 1e-6) return null;
  const normal: Vec3 = [0, 0, 0];
  normal[axis] = side;
  const position: Vec3 = [origin[0] + direction[0] * near, origin[1] + direction[1] * near, origin[2] + direction[2] * near];
  const panel = block.top !== null && axis === 1 && side === 1 ? PANELS.find((p) => p.id === block.top) ?? null : null;
  return { distance: near, position, normal, panel };
}

/**
 * What a line of sight lands on, as the session reports it: a surface found
 * so far (`found`), or a leg or an edge of the table (no surface). Null
 * where it meets the ceiling, or a surface not yet found.
 */
export function landing(origin: Vec3, direction: Vec3, found: (id: number) => boolean): ARHit | null {
  const met = meet(origin, direction);
  if (!met) return null;
  const { panel } = met;
  if (panel && (!panel.surface || !found(panel.id))) return null;
  return {
    position: met.position,
    normal: met.normal,
    upright: Math.abs(met.normal[1]) < 0.5,
    distance: met.distance,
    kind: 'surface',
    surface: panel ? panel.id : null,
    points: null,
  };
}

/** How many points of a panel are looked at to tell how much of it is in view. */
const GRID = 5;

/**
 * How much of a panel is in view: the share of a grid of its points that
 * fall inside the picture, in front of the camera at `eye`, within `reach`
 * metres, seen from the side it faces. `viewProjection` takes the world to
 * clip space (column by column, as WebGL and Three.js keep matrices).
 */
export function shareInView(panel: Panel, eye: Vec3, viewProjection: ArrayLike<number>, reach = 7): number {
  if ((eye[panel.axis] - panel.at) * panel.facing <= 0) return 0;
  const m = viewProjection;
  let seen = 0;
  for (let i = 0; i < GRID; i += 1) {
    for (let j = 0; j < GRID; j += 1) {
      const a = panel.from[0] + ((i + 0.5) / GRID) * (panel.to[0] - panel.from[0]);
      const b = panel.from[1] + ((j + 0.5) / GRID) * (panel.to[1] - panel.from[1]);
      const [x, y, z] = pointOn(panel, a, b);
      if (Math.hypot(x - eye[0], y - eye[1], z - eye[2]) > reach) continue;
      const w = m[3] * x + m[7] * y + m[11] * z + m[15];
      if (w <= 1e-6) continue;
      const cx = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w;
      const cy = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w;
      if (Math.abs(cx) <= 1 && Math.abs(cy) <= 1) seen += 1;
    }
  }
  return seen / (GRID * GRID);
}

/** How long a surface has to be in view before it is found, in seconds, and how much of it. */
export const FIND_AFTER = 0.4;
export const FIND_SHARE = 0.1;

/** The surfaces of the room as they are found: each once enough of it has been in view for long enough. */
export class Finding {
  private readonly seen = new Map<number, number>();
  private readonly found = new Map<number, ARSurface>();
  private list: ARSurface[] = [];

  /** Look about for a frame: `seconds` since the last, from `eye`, with the camera's `viewProjection`. `frame` is this frame's number. */
  look(seconds: number, eye: Vec3, viewProjection: ArrayLike<number>, frame: number): void {
    let more = false;
    for (const panel of PANELS) {
      if (!panel.surface || this.found.has(panel.id)) continue;
      if (shareInView(panel, eye, viewProjection) < FIND_SHARE) continue;
      const time = (this.seen.get(panel.id) ?? 0) + seconds;
      this.seen.set(panel.id, time);
      if (time >= FIND_AFTER) {
        this.found.set(panel.id, surfaceOf(panel, frame));
        more = true;
      }
    }
    if (more) this.list = PANELS.filter((panel) => this.found.has(panel.id)).map((panel) => this.found.get(panel.id) as ARSurface);
  }

  has(id: number): boolean {
    return this.found.has(id);
  }

  get surfaces(): ARSurface[] {
    return this.list;
  }

  /** Every surface found at once (`everything`), or none. */
  reset(everything = false): void {
    this.seen.clear();
    this.found.clear();
    if (everything) for (const panel of PANELS) if (panel.surface) this.found.set(panel.id, surfaceOf(panel, 0));
    this.list = PANELS.filter((panel) => this.found.has(panel.id)).map((panel) => this.found.get(panel.id) as ARSurface);
  }
}
