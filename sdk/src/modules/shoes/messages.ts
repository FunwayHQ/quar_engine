/** What the page and the shoes' worker say to each other. */

import type { LegMemory, PictureRect, ShoeInView } from './leg';
import type { ShoeLens } from './eye';

export type ToShoesWorker =
  | { type: 'open'; folder: string; files: Array<[name: string, address: string]>; confidence: number }
  | { type: 'look'; id: number; picture: ImageBitmap; lens: ShoeLens; cut: PictureRect }
  | { type: 'leg'; id: number; rect: PictureRect; size: readonly [number, number]; shoe: ShoeInView; memory: LegMemory | null }
  | { type: 'reset' };

export type FromShoesWorker =
  | { type: 'opened' }
  | { type: 'failed'; message: string }
  | { type: 'answer'; id: number; value: unknown }
  | { type: 'refused'; id: number; message: string };
