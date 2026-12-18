import { wallAxes, type ARHit, type ARSession } from 'quar-engine';
import * as THREE from 'three';

// [note]
/** Where a note hangs: a place and a turn in the AR world. */
export interface Place {
  position: [number, number, number];
  quaternion: [number, number, number, number];
}

export interface Note {
  id: number;
  text: string;
  colour: string;
  /** Where it hangs on a wall, or null: in the list only. */
  place: Place | null;
}
// [/note]

export const COLOURS = [
  { name: 'Yellow', paper: '#ffe27a' },
  { name: 'Pink', paper: '#ffa8ca' },
  { name: 'Green', paper: '#b7ec9f' },
  { name: 'Blue', paper: '#a8d8ff' },
];

// [kept]
const KEPT = 'sticky-notes';

/** The notes kept on this device, none of them on a wall. */
export function keptNotes(): Note[] {
  try {
    const kept = JSON.parse(localStorage.getItem(KEPT) ?? '[]');
    return kept
      .filter((note: Note) => typeof note.text === 'string')
      .map((note: Note, i: number) => ({
        id: i + 1, text: note.text, colour: note.colour, place: null,
      }));
  } catch {
    return [];
  }
}

/** Keep the words and colours. Where notes hang is not kept. */
export function keepNotes(notes: Note[]) {
  const words = notes.map(({ text, colour }) => ({ text, colour }));
  localStorage.setItem(KEPT, JSON.stringify(words));
}
// [/kept]

// [on-the-wall]
/**
 * A note where the ring lands on a wall: flat on it, facing out of
 * it, and upright by the room's up, however the phone is tilted.
 */
export function onTheWall(
  hit: ARHit, session: ARSession,
): Place | null {
  const axes = wallAxes(hit.normal, session.up);
  if (!axes) return null;
  const [x, y, z] = [axes.across, axes.plumb, axes.out]
    .map((v) => new THREE.Vector3().fromArray(v));
  const turn = new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(x, y, z),
  );
  return {
    position: [...hit.position],
    quaternion: [turn.x, turn.y, turn.z, turn.w],
  };
}
// [/on-the-wall]
