/**
 * Things kept for the person's next visit: on a Meta Quest, the anchor a
 * held thing stands on is made lasting (WebXR's persistent anchors), and
 * its handle is written down on the device with what the page wants kept
 * with it (its words, its colour, its size). On the next visit the page
 * asks for it back (`ARSession.bringBack`) and the thing stands where it
 * stood, in the same room.
 *
 * The browser keeps at most eight such anchors for a site (`MOST_KEPT`, Meta's
 * own limit), forgets them in a private window and when the site's data is
 * cleared, and gives back only those of the room the headset is in.
 */

import type { Object3D } from 'three';
import type { Backend, KeptAnchor } from './backend';
import type { ARKeptThing } from './types';

/** Where a page's kept things are written down: this, then the page's path. */
export const KEPT_KEY_PREFIX = 'quar-kept:';

/** How many anchors a Meta Quest keeps for one site at a time. */
export const MOST_KEPT = 8;

/** What is written down for each thing kept. */
interface KeptRecord extends KeptAnchor {
  data: unknown;
}

type Records = Record<string, KeptRecord>;

const storage = (): Storage | null => {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
};

/** Whether `value` is a record as `keep` writes one. */
function isRecord(value: unknown): value is KeptRecord {
  if (!value || typeof value !== 'object') return false;
  const r = value as Partial<KeptRecord>;
  const triple = (v: unknown, n: number) => Array.isArray(v) && v.length === n && v.every((x) => typeof x === 'number' && Number.isFinite(x));
  return typeof r.handle === 'string' && r.handle.length > 0 && Boolean(r.relative) && triple(r.relative?.p, 3) && triple(r.relative?.q, 4);
}

export class Keeper {
  /** The name each thing brought back or kept goes by, in this session. */
  private readonly names = new Map<Object3D, string>();
  /** What the page keeps with each name, in this session: the record may not be written yet. */
  private readonly data = new Map<string, unknown>();
  /** How often each name has been asked to be kept: only the last asking still counts. */
  private readonly asked = new Map<string, number>();
  /** The last asking under each name, for those before it that it took the place of. */
  private readonly last = new Map<string, Promise<boolean>>();
  /** One change at a time: a thing held again while it is being kept waits its turn. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly backend: () => Backend, private readonly key: () => string) {}

  private read(): Records {
    const store = storage();
    if (!store) return {};
    try {
      const parsed = JSON.parse(store.getItem(this.key()) ?? '{}') as Record<string, unknown>;
      const records: Records = {};
      for (const [name, value] of Object.entries(parsed ?? {})) if (isRecord(value)) records[name] = value;
      return records;
    } catch {
      return {};
    }
  }

  private write(records: Records): void {
    const store = storage();
    if (!store) return;
    try {
      if (Object.keys(records).length === 0) store.removeItem(this.key());
      else store.setItem(this.key(), JSON.stringify(records));
    } catch {
      // Full, or refused: the things are not kept.
    }
  }

  /** What is kept for this page, with what the page kept with each. */
  things(): ARKeptThing[] {
    return Object.entries(this.read()).map(([name, record]) => ({ name, data: record.data ?? null }));
  }

  private serial<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work, work);
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** Keep `object`, held, for next time under `name`, with `data`. */
  keep(object: Object3D, name: string, data: unknown): Promise<boolean> {
    for (const [other, its] of this.names) if (its === name && other !== object) this.names.delete(other);
    this.names.set(object, name);
    this.data.set(name, data);
    const turn = (this.asked.get(name) ?? 0) + 1;
    this.asked.set(name, turn);
    const result = this.serial(() => this.keepNow(object, name, data, turn)).then((kept) => (kept === 'again' ? this.last.get(name) ?? false : kept));
    this.last.set(name, result);
    return result;
  }

  /**
   * Keep `object` where it is held now. 'again' where it has been asked for
   * once more since (it was moved meanwhile): that asking keeps it.
   */
  private async keepNow(object: Object3D, name: string, data: unknown, turn: number): Promise<boolean | 'again'> {
    const backend = this.backend();
    const wanted = () => this.asked.get(name) === turn && this.names.get(object) === name && backend === this.backend() && backend.holds(object);
    const unwanted = () => (this.names.get(object) === name && (this.asked.get(name) ?? 0) > turn ? 'again' : false);
    if (!backend.keepAnchor) return false;
    if (!wanted()) return unwanted();
    const old = this.read()[name] ?? null;
    let kept = await backend.keepAnchor(object);
    // At the browser's limit, perhaps: anchors no page wrote down make room first.
    if (!kept && wanted() && (await this.freeOrphans(backend)) && wanted()) kept = await backend.keepAnchor(object);
    // Let go, moved again or the session over while its anchor was being
    // made: that is no word of the browser's, and what was kept stands.
    if (!kept && !wanted()) return unwanted();
    if (!kept && old) {
      // At the browser's limit, perhaps: the thing's old anchor makes room.
      await backend.forgetAnchor?.(old.handle);
      kept = await backend.keepAnchor(object);
      if (!kept) {
        if (!wanted() && unwanted()) return 'again';
        const records = this.read();
        delete records[name];
        this.write(records);
        return false;
      }
    }
    if (!kept) return false;
    const records = this.read();
    const before = records[name];
    records[name] = { handle: kept.handle, relative: kept.relative, data: (this.data.has(name) ? this.data.get(name) : data) ?? null };
    this.write(records);
    if (before && before.handle !== kept.handle) await backend.forgetAnchor?.(before.handle);
    return true;
  }

  /**
   * Anchors the browser keeps for this site that no page of it has written
   * down (forgotten while no session ran, or written down in a tab since
   * closed), let go to make room. True if any were.
   */
  private async freeOrphans(backend: Backend): Promise<boolean> {
    const handles = backend.keptHandles?.() ?? null;
    const store = storage();
    if (!handles || handles.length === 0 || !store || !backend.forgetAnchor) return false;
    const known = new Set<string>();
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (!key || !key.startsWith(KEPT_KEY_PREFIX)) continue;
      try {
        const parsed = JSON.parse(store.getItem(key) ?? '{}') as Record<string, unknown>;
        for (const value of Object.values(parsed ?? {})) if (isRecord(value)) known.add(value.handle);
      } catch {
        // Not ours to read.
      }
    }
    const orphans = handles.filter((handle) => !known.has(handle));
    for (const handle of orphans) await backend.forgetAnchor(handle);
    return orphans.length > 0;
  }

  /** What the page keeps with a thing kept, changed without moving it. */
  setData(name: string, data: unknown): boolean {
    // (One being kept is written down with this.)
    if (this.data.has(name)) this.data.set(name, data);
    const records = this.read();
    const record = records[name];
    if (!record) return false;
    record.data = data ?? null;
    this.write(records);
    return true;
  }

  /** Stand `object` where the thing kept as `name` stood, on its anchor. */
  bringBack(object: Object3D, name: string): Promise<boolean> {
    return this.serial(async () => {
      const backend = this.backend();
      const record = this.read()[name];
      if (!record || !backend.bringBack) return false;
      const handles = backend.keptHandles?.() ?? null;
      const known = !handles || handles.includes(record.handle);
      const back = known && (await backend.bringBack(object, record));
      if (!back) {
        // The browser no longer keeps it (its data was cleared): neither does
        // the page. One it keeps and cannot give back here (another room,
        // perhaps) stays written down for where it stands.
        if (!known) {
          const records = this.read();
          delete records[name];
          this.write(records);
        }
        return false;
      }
      for (const [other, its] of this.names) if (its === name && other !== object) this.names.delete(other);
      this.names.set(object, name);
      this.data.set(name, record.data ?? null);
      return true;
    });
  }

  /** Forget the thing kept as `name`: its anchor too. */
  forget(name: string): Promise<void> {
    for (const [object, its] of this.names) if (its === name) this.names.delete(object);
    this.data.delete(name);
    return this.serial(async () => {
      const records = this.read();
      const record = records[name];
      if (!record) return;
      delete records[name];
      this.write(records);
      await this.backend().forgetAnchor?.(record.handle);
    });
  }

  /** `object` was held again (moved by a gesture, placed again): what is kept of it follows. */
  heldAgain(object: Object3D): void {
    const name = this.names.get(object);
    if (name === undefined) return;
    const data = this.data.has(name) ? this.data.get(name) : this.read()[name]?.data ?? null;
    void this.keep(object, name, data);
  }

  /** The name `object` is kept under, in this session; null if none. */
  nameOf(object: Object3D): string | null {
    return this.names.get(object) ?? null;
  }

  /** The session ended: what it held is no longer followed. */
  ended(): void {
    this.names.clear();
    this.data.clear();
    this.last.clear();
  }
}
