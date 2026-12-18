import { useEffect, useMemo } from 'react';
import { Held, Reticle } from 'quar-engine/react';
import * as THREE from 'three';
import type { Note } from './notes';

// [size]
/** A note's side: a large sticky note, 15 cm square. */
const SIZE = 0.15;
// [/size]

// [texture]
/** A note's paper with its words on it, drawn on a canvas. */
function useNoteTexture(text: string, colour: string) {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const made = new THREE.CanvasTexture(canvas);
    made.colorSpace = THREE.SRGBColorSpace;
    return made;
  }, []);
  // Drawn again whenever the words or the colour change.
  useEffect(() => {
    drawNote(texture.image, text, colour);
    texture.needsUpdate = true;
  }, [texture, text, colour]);
  useEffect(() => () => texture.dispose(), [texture]);
  return texture;
}
// [/texture]

// [draw]
function drawNote(
  canvas: HTMLCanvasElement, text: string, paper: string,
) {
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = '#2a2140';
  // The largest type at which the words fit on the paper.
  for (let size = 44; size >= 14; size -= 2) {
    ctx.font = `700 ${size}px system-ui, sans-serif`;
    const lines = wrap(ctx, text, 216);
    if (lines.length * size * 1.2 <= 216 || size === 14) {
      lines.forEach((line, i) => {
        ctx.fillText(line, 20, 20 + size * (1 + i * 1.2));
      });
      return;
    }
  }
}

/** Words in lines no wider than `width`. */
function wrap(
  ctx: CanvasRenderingContext2D, text: string, width: number,
) {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const longer = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(longer).width > width) {
      lines.push(line);
      line = word;
    } else {
      line = longer;
    }
  }
  if (line) lines.push(line);
  return lines;
}
// [/draw]

// [stuck]
/** A note on its wall, kept there by <Held>. */
export function StuckNote(
  { note, chosen }: { note: Note; chosen: boolean },
) {
  const texture = useNoteTexture(note.text, note.colour);
  const { position, quaternion } = note.place!;
  return (
    <Held name={`note-${note.id}`}
      position={position} quaternion={quaternion}>
      {/* Half a centimetre off the wall; the one chosen, 3 cm. */}
      <mesh position-z={chosen ? 0.03 : 0.005}
        scale={chosen ? SIZE * 1.1 : SIZE}>
        <planeGeometry />
        <meshBasicMaterial map={texture} toneMapped={false} />
      </mesh>
    </Held>
  );
}
// [/stuck]

// [outline]
/** Where a note would go: a square on the wall, in its colour. */
export function NoteOutline({ colour }: { colour: string }) {
  return (
    <Reticle on="upright">
      {/* Its +Y is the wall's normal: laid flat on the wall. */}
      <mesh rotation-x={-Math.PI / 2} scale={SIZE}>
        <planeGeometry />
        <meshBasicMaterial color={colour} transparent opacity={0.45}
          depthWrite={false} toneMapped={false} />
      </mesh>
    </Reticle>
  );
}
// [/outline]
