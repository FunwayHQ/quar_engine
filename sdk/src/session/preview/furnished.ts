/**
 * What draws the made-up room, on a computer (`PreviewBackend`) and in VR
 * (`VRBackend`): the painted room of this folder (`RoomPainter`), or another
 * that the page brings (`furnishMadeUpRoom`). Only what is seen is the
 * page's: the floor, the walls and the table top are found, and hit tests
 * land, where `room.ts` has them, so another room has to have them there too.
 */

import { RoomPainter } from './painter';

/** What draws the made-up room. The session's own is `RoomPainter`. */
export interface MadeUpRoomPainter {
  /** The canvas it draws on: its own, or that of the context it was asked for. */
  readonly canvas: HTMLCanvasElement;
  /** On its own canvas: the drawing buffer's size in pixels. */
  resize(width: number, height: number): void;
  /**
   * On its own canvas: the room as the camera with this projection (as
   * Three.js keeps it, its depth range the painter's to set) and view (the
   * world to the eye) sees it. Column by column.
   */
  draw(projection: ArrayLike<number>, view: Float32Array): void;
  /**
   * On another's context, once a frame and before `drawView`: everything in
   * the framebuffer bound cleared, colour, depth and stencil. Whether the
   * room can be drawn. Its owner takes stock of the context's state afterwards.
   */
  clearShared(): boolean;
  /** On another's context: one eye's view, within `viewport` (x, y, width, height). */
  drawView(projection: ArrayLike<number>, view: Float32Array, viewport: readonly [number, number, number, number]): void;
  /** The session has ended. (A painter that is kept for the next start takes its canvas off the page here.) */
  dispose(): void;
}

/**
 * Gives the painter for a session that is starting: on a canvas of its own,
 * or (in VR) on `context`, the renderer's. Null where it has none ready; the
 * painted room is drawn then. It is asked from inside the tap, so nothing
 * can be waited for: load and upload on the start screen.
 */
export type MadeUpRoomSource = (context?: WebGLRenderingContext | WebGL2RenderingContext) => MadeUpRoomPainter | null;

let source: MadeUpRoomSource | null = null;

/** Have every session of this page draw its made-up room with another painter; null for the painted one again. */
export function furnishMadeUpRoom(from: MadeUpRoomSource | null): void {
  source = from;
}

/** The painter for a session that is starting. */
export function roomPainter(context?: WebGLRenderingContext | WebGL2RenderingContext): MadeUpRoomPainter {
  if (source) {
    try {
      const brought = source(context);
      if (brought) return brought;
    } catch (err) {
      console.warn('[QUAR] The page\'s own made-up room could not be drawn; the painted one is instead.', err);
    }
  }
  return new RoomPainter(context);
}
