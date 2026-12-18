import { useEffect, useRef } from 'react';
import { isTap, isThePages } from 'quar-engine';
import { useAR } from 'quar-engine/react';
import * as THREE from 'three';
import { ar } from './ar';

// [tap]
/** Calls `chose(id)` when a tap on the view lands on a note. */
export function useTapOnNotes(chose: (id: number) => void) {
  const { session } = useAR(ar);
  const latest = useRef(chose);
  latest.current = chose;

  useEffect(() => {
    if (!session) return;
    const stage = session.stage;
    let down: PointerEvent | null = null;
    // A press on the page's own buttons and fields is theirs.
    const press = (event: PointerEvent) => {
      down = isThePages(event.target) ? null : event;
    };
    const lift = (event: PointerEvent) => {
      const was = down;
      down = null;
      if (!was || !session.running) return;
      const moved = Math.hypot(
        event.clientX - was.clientX, event.clientY - was.clientY,
      );
      if (!isTap(moved, event.timeStamp - was.timeStamp)) return;
      const box = stage.getBoundingClientRect();
      const id = noteAt(
        (event.clientX - box.left) / box.width,
        (event.clientY - box.top) / box.height,
      );
      if (id !== null) latest.current(id);
    };
    stage.addEventListener('pointerdown', press);
    stage.addEventListener('pointerup', lift);
    return () => {
      stage.removeEventListener('pointerdown', press);
      stage.removeEventListener('pointerup', lift);
    };
  }, [session]);
}
// [/tap]

// [note-at]
/** The note seen at (x, y) on the view, 0 to 1 each way; or null. */
function noteAt(x: number, y: number): number | null {
  const sight = ar.session?.lineOfSight(x, y);
  const scene = ar.parts?.scene;
  if (!sight || !scene) return null;
  const caster = new THREE.Raycaster(
    new THREE.Vector3().fromArray(sight.origin),
    new THREE.Vector3().fromArray(sight.direction),
  );
  const notes = scene.children
    .filter((thing) => thing.name.startsWith('note-'));
  // The nearest thing hit, and the note it belongs to.
  const [nearest] = caster.intersectObjects(notes, true);
  let thing: THREE.Object3D | null = nearest?.object ?? null;
  while (thing && !thing.name.startsWith('note-')) {
    thing = thing.parent;
  }
  return thing ? Number(thing.name.slice('note-'.length)) : null;
}
// [/note-at]
