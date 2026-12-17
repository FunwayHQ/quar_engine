/**
 * How a person looks round and walks in the desktop preview's made-up room:
 * drag on the view to look round (the room keeps up with the pointer), W A S D
 * or the arrow keys to walk, Q and E to crouch and rise, Shift to hurry, the
 * wheel to step forward or back. A click on the view that does not drag is a
 * select, as a tap on a phone's AR view is. A press or a wheel turn that the
 * gestures helper took (on the thing it moves) does not turn the view or
 * walk; a click on the thing is still a select.
 */

import { FLOOR_Y, ROOM, TABLE } from './room';
import type { Quat, Vec3 } from '../world';
import { eventTaken } from '../gate';

/** Walking pace, and how fast the eye rises or sinks, in metres a second. */
const WALK = 1.2;
const RISE = 0.6;
/** How near a wall or the table the eye may come, in metres. */
const KEEP_OFF = 0.3;
/** How low and how high the eye may be above the floor. */
const LOWEST = 0.3;
const HIGHEST = 1.9;
/** How far up or down the view may look: just short of straight. */
const STEEPEST = (85 * Math.PI) / 180;
/** A click: moved less than this many pixels, in less than this long. */
const CLICK_PX = 6;
const CLICK_MS = 500;

const FORWARD = ['KeyW', 'ArrowUp'];
const BACK = ['KeyS', 'ArrowDown'];
const LEFT = ['KeyA', 'ArrowLeft'];
const RIGHT = ['KeyD', 'ArrowRight'];
const DOWN = ['KeyQ'];
const UP = ['KeyE'];
const HURRY = ['ShiftLeft', 'ShiftRight'];
const WALKING_KEYS = new Set([...FORWARD, ...BACK, ...LEFT, ...RIGHT, ...DOWN, ...UP, ...HURRY]);

/** Elements a press on which is the page's, not the view's. */
const THE_PAGES = 'button, a, input, select, textarea, label, summary, [contenteditable], [data-xr-ui]';

function editing(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest('input, select, textarea, [contenteditable]'));
}

export class PreviewControls {
  /** Where the eye is. */
  readonly position: Vec3 = [0, 0, 0];
  /** How far the view has turned left from -Z, and looks up, in radians. */
  yaw = 0;
  pitch = 0;
  /** Radians of turn for each pixel dragged: set so that the room keeps up with the pointer. */
  turnPerPixel = 0.002;
  /** Whether the person has looked round or walked yet. */
  moved = false;
  private readonly keys = new Set<string>();
  /** The press under way; `taken` where the gestures helper has it, and the view does not turn. */
  private drag: { id: number; x: number; y: number; travelled: number; at: number; taken: boolean } | null = null;

  constructor(private readonly stage: HTMLElement, private readonly clicked: () => void) {}

  attach(): void {
    this.stage.addEventListener('pointerdown', this.press);
    this.stage.addEventListener('pointermove', this.slide);
    this.stage.addEventListener('pointerup', this.lift);
    this.stage.addEventListener('pointercancel', this.lift);
    this.stage.addEventListener('wheel', this.roll, { passive: false });
    window.addEventListener('keydown', this.keyDown);
    window.addEventListener('keyup', this.keyUp);
    window.addEventListener('blur', this.letGo);
  }

  detach(): void {
    this.stage.removeEventListener('pointerdown', this.press);
    this.stage.removeEventListener('pointermove', this.slide);
    this.stage.removeEventListener('pointerup', this.lift);
    this.stage.removeEventListener('pointercancel', this.lift);
    this.stage.removeEventListener('wheel', this.roll);
    window.removeEventListener('keydown', this.keyDown);
    window.removeEventListener('keyup', this.keyUp);
    window.removeEventListener('blur', this.letGo);
    this.letGo();
  }

  /** Back to where the view began. */
  home(): void {
    this.position[0] = 0;
    this.position[1] = 0;
    this.position[2] = 0;
    this.yaw = 0;
    this.pitch = 0;
    this.moved = false;
  }

  /** Walk for `seconds` with the keys held. */
  step(seconds: number): void {
    const held = (codes: string[]) => (codes.some((code) => this.keys.has(code)) ? 1 : 0);
    const forward = held(FORWARD) - held(BACK);
    const side = held(RIGHT) - held(LEFT);
    const rise = held(UP) - held(DOWN);
    if (!forward && !side && !rise) return;
    const pace = WALK * (held(HURRY) ? 2 : 1) * seconds;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const before: Vec3 = [...this.position];
    this.position[0] += (-sin * forward + cos * side) * pace;
    this.position[2] += (-cos * forward - sin * side) * pace;
    this.position[1] += rise * RISE * seconds;
    this.keepInside(before);
    this.moved = true;
  }

  /** The way the view faces: turned left by `yaw`, then up by `pitch`. */
  quaternion(): Quat {
    const sy = Math.sin(this.yaw / 2);
    const cy = Math.cos(this.yaw / 2);
    const sp = Math.sin(this.pitch / 2);
    const cp = Math.cos(this.pitch / 2);
    // About +Y, then about the turned +X.
    return [cy * sp, sy * cp, -sy * sp, cy * cp];
  }

  /** Step forward (or back, if negative) along the way the view faces, level. */
  stepForward(metres: number): void {
    const before: Vec3 = [...this.position];
    this.position[0] -= Math.sin(this.yaw) * metres;
    this.position[2] -= Math.cos(this.yaw) * metres;
    this.keepInside(before);
    this.moved = true;
  }

  /** Keep the eye in the room, above the floor, and out of the table, which it came at from `before`. */
  private keepInside(before: Vec3): void {
    const p = this.position;
    p[0] = Math.min(ROOM.maxX - KEEP_OFF, Math.max(ROOM.minX + KEEP_OFF, p[0]));
    p[2] = Math.min(ROOM.maxZ - KEEP_OFF, Math.max(ROOM.minZ + KEEP_OFF, p[2]));
    p[1] = Math.min(FLOOR_Y + HIGHEST, Math.max(FLOOR_Y + LOWEST, p[1]));
    const x0 = TABLE.minX - KEEP_OFF;
    const x1 = TABLE.maxX + KEEP_OFF;
    const z0 = TABLE.minZ - KEEP_OFF;
    const z1 = TABLE.maxZ + KEEP_OFF;
    if (p[0] <= x0 || p[0] >= x1 || p[2] <= z0 || p[2] >= z1) return;
    // Back out on the side it came from (a long step must not carry it
    // through), else the way it went in least.
    if (before[2] >= z1) p[2] = z1;
    else if (before[2] <= z0) p[2] = z0;
    else if (before[0] <= x0) p[0] = x0;
    else if (before[0] >= x1) p[0] = x1;
    else {
      const least = Math.min(p[0] - x0, x1 - p[0], z1 - p[2], p[2] - z0);
      if (least === p[0] - x0) p[0] = x0;
      else if (least === x1 - p[0]) p[0] = x1;
      else if (least === z1 - p[2]) p[2] = z1;
      else p[2] = z0;
    }
  }

  private readonly press = (event: PointerEvent): void => {
    if (event.button !== 0 || this.drag) return;
    if (event.target instanceof Element && event.target.closest(THE_PAGES)) return;
    this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY, travelled: 0, at: performance.now(), taken: eventTaken(event) };
    try {
      this.stage.setPointerCapture(event.pointerId);
    } catch {
      // A pointer that has already gone: the drag ends with it.
    }
  };

  private readonly slide = (event: PointerEvent): void => {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.id) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    drag.x = event.clientX;
    drag.y = event.clientY;
    drag.travelled += Math.hypot(dx, dy);
    // A thing dragged by the gestures helper, not the room.
    if (drag.taken) return;
    // The room is dragged: to the right, and the view turns left.
    this.yaw += dx * this.turnPerPixel;
    this.pitch = Math.max(-STEEPEST, Math.min(STEEPEST, this.pitch + dy * this.turnPerPixel));
    if (drag.travelled >= CLICK_PX) this.moved = true;
  };

  private readonly lift = (event: PointerEvent): void => {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.id) return;
    this.drag = null;
    if (event.type === 'pointerup' && drag.travelled < CLICK_PX && performance.now() - drag.at < CLICK_MS) this.clicked();
  };

  private readonly roll = (event: WheelEvent): void => {
    if (eventTaken(event) || (event.target instanceof Element && event.target.closest(THE_PAGES))) return;
    event.preventDefault();
    // Lines, pages or pixels; up (away from the person) is forward.
    const per = event.deltaMode === 1 ? 0.05 : event.deltaMode === 2 ? 1 : 0.002;
    this.stepForward(Math.max(-0.5, Math.min(0.5, -event.deltaY * per)));
  };

  private readonly keyDown = (event: KeyboardEvent): void => {
    if (!WALKING_KEYS.has(event.code) || event.ctrlKey || event.metaKey || event.altKey || editing(event.target)) return;
    this.keys.add(event.code);
    // The arrows would scroll the page as well.
    if (event.code.startsWith('Arrow')) event.preventDefault();
  };

  private readonly keyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.code);
  };

  private readonly letGo = (): void => {
    this.keys.clear();
    this.drag = null;
  };
}
