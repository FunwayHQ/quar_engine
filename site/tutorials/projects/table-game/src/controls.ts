import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { isTap, isThePages, takeEvent } from 'quar-engine';
import { useAR } from 'quar-engine/react';
import { ar } from './ar';

// [sides]
/**
 * The well's sides as you see it now: which of its axes, and
 * which way along it, is your right, and which is away from
 * you; each as a cell's move [dx, dz].
 */
export function sidesAsSeen(
  inCells: THREE.Object3D, camera: THREE.Camera,
) {
  const toWell = inCells.getWorldQuaternion(new THREE.Quaternion())
    .invert();
  const seen = (x: number, y: number, z: number) =>
    new THREE.Vector3(x, y, z)
      .applyQuaternion(camera.getWorldQuaternion(
        new THREE.Quaternion()))
      .applyQuaternion(toWell);
  const right = seen(1, 0, 0);
  // Up the screen, laid flat: ahead, or the top of the screen
  // where the phone looks straight down.
  const away = seen(0, 0, -1).add(seen(0, 1, 0));
  return { right: nearest(right), away: nearest(away) };
}

/** The level axis of the well nearest a direction, as a move. */
function nearest(v: THREE.Vector3): [number, number] {
  return Math.abs(v.x) >= Math.abs(v.z)
    ? [Math.sign(v.x), 0] : [0, Math.sign(v.z)];
}
// [/sides]

/** What the fingers ask of the game. */
export interface Moves {
  move(side: 'left' | 'right' | 'away' | 'near'): void;
  turn(): void;
  drop(): void;
}

// [fingers]
/** Pixels a drag goes for each cell the piece slides. */
const STEP_PX = 40;

/**
 * Fingers on the view: a drag slides the piece, a tap turns
 * it, a quick swipe down drops it. `playing` says whether the
 * game wants them now.
 */
export function useFingers(moves: Moves, playing: boolean) {
  const { session } = useAR(ar);
  const latest = useRef({ moves, playing });
  latest.current = { moves, playing };

  useEffect(() => {
    if (!session) return;
    const stage = session.stage;
    let down: { x: number; y: number; at: number } | null = null;
    let slid = [0, 0];

    const press = (event: PointerEvent) => {
      // The page's buttons are theirs; and a mouse is left to
      // look round the made-up room.
      if (!latest.current.playing || isThePages(event.target)
        || event.pointerType !== 'touch') return;
      // Taken: the made-up room does not turn with the drag.
      takeEvent(event);
      down = { x: event.clientX, y: event.clientY,
        at: event.timeStamp };
      slid = [0, 0];
    };
// [/fingers]

    // [drag]
    const drag = (event: PointerEvent) => {
      if (!down) return;
      const dx = event.clientX - down.x - slid[0];
      const dy = event.clientY - down.y - slid[1];
      // A step at a time, along whichever way it went most.
      if (Math.abs(dx) >= STEP_PX && Math.abs(dx) > Math.abs(dy)) {
        latest.current.moves.move(dx > 0 ? 'right' : 'left');
        slid[0] += Math.sign(dx) * STEP_PX;
      } else if (Math.abs(dy) >= STEP_PX && dy < 0) {
        latest.current.moves.move('away');
        slid[1] -= STEP_PX;
      } else if (dy >= STEP_PX && event.timeStamp - down.at > 250) {
        // Slowly down is nearer; quickly, it is a swipe.
        latest.current.moves.move('near');
        slid[1] += STEP_PX;
      }
    };
    // [/drag]

    // [lift]
    const lift = (event: PointerEvent) => {
      const was = down;
      down = null;
      if (!was) return;
      const dx = event.clientX - was.x;
      const dy = event.clientY - was.y;
      const ms = event.timeStamp - was.at;
      if (isTap(Math.hypot(dx, dy), ms)) {
        latest.current.moves.turn();
      } else if (dy > 2 * STEP_PX && dy > 2 * Math.abs(dx)
        && ms < 250) {
        latest.current.moves.drop();
      }
    };
    // [/lift]

    stage.addEventListener('pointerdown', press, true);
    window.addEventListener('pointermove', drag, true);
    window.addEventListener('pointerup', lift, true);
    return () => {
      stage.removeEventListener('pointerdown', press, true);
      window.removeEventListener('pointermove', drag, true);
      window.removeEventListener('pointerup', lift, true);
    };
  }, [session]);
}
