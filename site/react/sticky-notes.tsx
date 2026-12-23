/**
 * Sticky notes on walls, written with React and React Three Fiber on QUAR's
 * React layer (`quar-engine/react`). A note is typed in a React form, stuck
 * where the ring lands on a wall, and kept in a list beside the view, where
 * it can be written again, taken down and stuck somewhere else. The words
 * are kept on the device; where the notes hang is not (a new session is a
 * new world), but on a headset that keeps things (a Meta Quest) up to six
 * stuck notes are kept where they hang for the next visit (`MOST_KEPT_NOTES`). A note on a wall is chosen by a tap on it, or on its words in
 * the list: it lifts off the wall, and its row in the list opens.
 *
 * The page (site/demos/sticky-notes.html) wires the site's own chrome (the
 * start screen, the readout, the hint, photos) to the session this makes.
 */

import { StrictMode, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { isTap, isThePages, wallAxes, type ARHit, type ARSession } from 'quar-engine';
import { AR, Held, Panel as HeadsetPanel, Pointer, Reticle, RoomOccluder, Surfaces, createAR, useAR, useARFrame, type AROptions, type ARStore } from 'quar-engine/react';

/** On a headset, these of the page's elements are drawn on a panel in the view (`<Panel>`). */
const PANEL_FROM = '.hint, .readout-values, .actions, [data-xr-panel]';

/** A note's side, metres: a large sticky note, readable from a step or two away. */
export const NOTE_SIZE = 0.15;
/** The most letters a note takes. */
export const MOST_LETTERS = 140;
/** The most notes kept. */
const MOST_NOTES = 30;
/** Where the words are kept on the device. */
const KEPT = 'quar-sticky-notes';
/**
 * The most notes kept where they hang for the next visit, on a headset that
 * keeps things: a Meta Quest keeps eight anchors for a site, and the site's
 * hoop and car may want one each.
 */
export const MOST_KEPT_NOTES = 6;
/** Each note stands this much further out from the wall than the one stuck before it, in its own sizes. */
const LAYER = 0.012;
/** The texture's side, pixels. */
const TEXTURE = 512;

export const COLOURS = [
  { name: 'Yellow', paper: '#ffe27a' },
  { name: 'Pink', paper: '#ffa8ca' },
  { name: 'Green', paper: '#b7ec9f' },
  { name: 'Blue', paper: '#a8d8ff' },
  { name: 'Orange', paper: '#ffbf7e' },
] as const;

/** Where a note hangs: on the wall, facing out of it, plumb. */
export interface Placed {
  position: [number, number, number];
  quaternion: [number, number, number, number];
  /** How many times its real size it is drawn (1 where sizes are known; a guess from the wall's distance before that). */
  scale: number;
  /** Its place among the notes on the wall: later ones stand a little further out. */
  layer: number;
  /** Brought back from the last visit: it stands where the headset says, once it says. */
  back?: boolean;
}

export interface Note {
  id: number;
  /** Its name for good, across visits: what its place is kept under (`note-` and this). */
  key: string;
  text: string;
  colour: number;
  placed: Placed | null;
}

/** The notes, for React (`useSyncExternalStore`) and for the page. */
export class NoteBook {
  private notes: Note[];
  private next: number;
  private layers = 0;
  private readonly listeners = new Set<() => void>();

  constructor() {
    this.notes = keptNotes();
    this.next = this.notes.length + 1;
  }

  getState = (): Note[] => this.notes;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Told when a note comes off its wall for good (taken down or thrown away): its place is no longer kept. */
  onLetGo: ((note: Note) => void) | null = null;

  /** Whether there is no room for another note. */
  get full(): boolean {
    return this.notes.length >= MOST_NOTES;
  }

  /** A new note, stuck where given (or not yet); its number, or null where there is no room for it. */
  add(text: string, colour: number, placed: Omit<Placed, 'layer'> | null): number | null {
    if (this.full) return null;
    const id = this.next++;
    const note: Note = { id, key: newKey(), text: tidy(text), colour, placed: placed && { ...placed, layer: this.layers++ } };
    this.set([...this.notes, note]);
    return id;
  }

  write(id: number, text: string): void {
    this.change(id, (note) => ({ ...note, text: text.slice(0, MOST_LETTERS) }));
  }

  stick(id: number, placed: Omit<Placed, 'layer'>): void {
    this.change(id, (note) => ({ ...note, placed: { ...placed, layer: this.layers++ } }));
  }

  takeDown(id: number): void {
    const note = this.notes.find((each) => each.id === id);
    if (note?.placed) this.onLetGo?.(note);
    this.change(id, (each) => ({ ...each, placed: null }));
  }

  remove(id: number): void {
    const note = this.notes.find((each) => each.id === id);
    if (note) this.onLetGo?.(note);
    this.set(this.notes.filter((each) => each.id !== id));
  }

  /**
   * A note whose place was kept on the last visit, back on its wall: drawn
   * where the headset says it hangs (`placed.back`), `scale` and `layer` as
   * it was kept.
   */
  comeBack(key: string, kept: { scale?: unknown; layer?: unknown }): boolean {
    const note = this.notes.find((each) => each.key === key);
    if (!note || note.placed) return false;
    const scale = typeof kept.scale === 'number' && Number.isFinite(kept.scale) ? Math.min(3, Math.max(0.3, kept.scale)) : 1;
    const layer = typeof kept.layer === 'number' && Number.isInteger(kept.layer) ? kept.layer : this.layers;
    this.layers = Math.max(this.layers, layer + 1);
    this.change(note.id, (each) => ({ ...each, placed: { position: [0, 0, 0], quaternion: [0, 0, 0, 1], scale, layer, back: true } }));
    return true;
  }

  /** A note brought back is where the headset says: from now on as any stuck note. */
  cameBack(id: number): void {
    this.change(id, (note) => (note.placed?.back ? { ...note, placed: { ...note.placed, back: false } } : note));
  }

  /** The world is new (a new session, or the engine starting afresh): every note comes off its wall, and stays in the list. */
  takeAllDown(): void {
    if (this.notes.some((note) => note.placed)) this.set(this.notes.map((note) => ({ ...note, placed: null })));
    this.layers = 0;
  }

  private change(id: number, how: (note: Note) => Note): void {
    this.set(this.notes.map((note) => (note.id === id ? how(note) : note)));
  }

  private set(notes: Note[]): void {
    this.notes = notes;
    try {
      localStorage.setItem(KEPT, JSON.stringify(notes.map(({ key, text, colour }) => ({ key, text, colour }))));
    } catch {
      // Private browsing: kept for this visit only.
    }
    for (const listener of this.listeners) listener();
  }
}

function tidy(text: string): string {
  return text.trim().slice(0, MOST_LETTERS);
}

/** A name for a note for good. */
function newKey(): string {
  const random = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return random.replace(/-/g, '').slice(0, 16);
}

/** What a note's place is kept under, for the next visit. */
export function keptName(note: Pick<Note, 'key'>): string {
  return `note-${note.key}`;
}

function keptNotes(): Note[] {
  try {
    const kept = JSON.parse(localStorage.getItem(KEPT) ?? '[]') as Array<{ key?: unknown; text?: unknown; colour?: unknown }>;
    return kept
      .filter((note) => typeof note.text === 'string' && note.text.trim())
      .slice(-MOST_NOTES)
      .map((note, index) => ({
        id: index + 1,
        key: typeof note.key === 'string' && /^[a-z0-9]{6,32}$/.test(note.key) ? note.key : newKey(),
        text: tidy(note.text as string),
        colour: Number.isInteger(note.colour) && (note.colour as number) >= 0 && (note.colour as number) < COLOURS.length ? (note.colour as number) : 0,
        placed: null,
      }));
  } catch {
    return [];
  }
}

/**
 * How many times its real size a note is drawn where the ring lands: real
 * size where the session's sizes are known (metres, or by the phone's
 * height), and otherwise as large as one would look from 1.5 m at that
 * distance (the engine's units are a guess until it has measured).
 */
export function noteScale(hit: ARHit, session: ARSession): number {
  if (session.scaleFrom !== 'scene') return 1;
  return Math.min(3, Math.max(0.3, hit.distance / 1.5));
}

/** A note where the ring lands on a wall: facing out of it, plumb by the room's up. */
export function onTheWall(hit: ARHit, session: ARSession): Omit<Placed, 'layer'> | null {
  const axes = wallAxes(hit.normal, session.up);
  if (!axes) return null;
  const [across, plumb, out] = [axes.across, axes.plumb, axes.out].map((v) => new THREE.Vector3().fromArray(v));
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(across, plumb, out));
  return { position: [hit.position[0], hit.position[1], hit.position[2]], quaternion: [q.x, q.y, q.z, q.w], scale: noteScale(hit, session) };
}

/** A sheet that curls away from the wall towards its foot, as a sticky note does: its glue is along the top. */
function curledSheet(): THREE.BufferGeometry {
  const geometry = new THREE.PlaneGeometry(1, 1, 10, 10);
  const position = geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const below = 0.5 - position.getY(i);
    position.setZ(i, 0.045 * below ** 2.4 + 0.05 * Math.max(0, x) * below ** 3);
  }
  return geometry;
}

const SHEET = curledSheet();
const SQUARE = new THREE.PlaneGeometry(1, 1);

/** What is painted on a canvas: it outlives the graphics, which a browser may take away and give back with every canvas blank. */
const pixelsOf = (canvas: HTMLCanvasElement): ImageData => (canvas.getContext('2d') as CanvasRenderingContext2D).getImageData(0, 0, canvas.width, canvas.height);

/** A soft shadow on the wall under a note. */
function shadowTexture(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.filter = 'blur(10px)';
  ctx.fillStyle = 'rgba(0, 0, 0, 1)';
  ctx.fillRect(24, 22, 80, 86);
  const texture = new THREE.CanvasTexture(pixelsOf(canvas));
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

let shadow: THREE.Texture | null = null;

/** The site's own type, once the browser has it: until then a note is written in the fallback, and again once it comes. */
function useTypeReady(): boolean {
  const [ready, setReady] = useState(() => document.fonts?.check?.('700 48px "Atkinson Hyperlegible Next"') ?? true);
  useEffect(() => {
    if (ready || !document.fonts) return;
    let gone = false;
    document.fonts.load('700 48px "Atkinson Hyperlegible Next"').then(() => !gone && setReady(true), () => undefined);
    return () => {
      gone = true;
    };
  }, [ready]);
  return ready;
}

/** The note drawn: its paper, the glue's band, and the words as large as they fit. */
export function drawNote(canvas: HTMLCanvasElement, text: string, paper: string): void {
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  const S = TEXTURE;
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, S, S);
  const light = ctx.createLinearGradient(0, 0, S * 0.4, S);
  light.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
  light.addColorStop(1, 'rgba(0, 0, 0, 0.09)');
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.045)';
  ctx.fillRect(0, 0, S, 70);

  const words = text.split(/\s+/).filter(Boolean);
  const margin = 44;
  const width = S - 2 * margin;
  const top = 92;
  const height = S - top - margin;
  ctx.fillStyle = '#2a2140';
  ctx.textBaseline = 'alphabetic';
  for (let size = 84; size >= 26; size -= 4) {
    ctx.font = `700 ${size}px "Atkinson Hyperlegible Next", system-ui, sans-serif`;
    const lines = wrap(ctx, words, width);
    const leading = size * 1.18;
    if (lines && lines.length * leading <= height) {
      lines.forEach((line, i) => ctx.fillText(line, margin, top + size + i * leading));
      return;
    }
  }
  // Too long to fit even small: what fits, cut short.
  ctx.font = '700 26px "Atkinson Hyperlegible Next", system-ui, sans-serif';
  const lines = wrap(ctx, words, width, true) ?? [];
  const most = Math.floor(height / (26 * 1.18));
  lines.slice(0, most).forEach((line, i) => ctx.fillText(i === most - 1 && lines.length > most ? `${line}…` : line, margin, top + 26 + i * 26 * 1.18));
}

/** Words in lines no wider than `width`; null where one word alone is wider (unless it may be broken). */
function wrap(ctx: CanvasRenderingContext2D, words: string[], width: number, breakWords = false): string[] | null {
  const lines: string[] = [];
  let line = '';
  for (let word of words) {
    while (ctx.measureText(word).width > width) {
      if (!breakWords) return null;
      let cut = word.length - 1;
      while (cut > 1 && ctx.measureText(word.slice(0, cut)).width > width) cut--;
      if (line) lines.push(line);
      lines.push(word.slice(0, cut));
      line = '';
      word = word.slice(cut);
    }
    const tried = line ? `${line} ${word}` : word;
    if (ctx.measureText(tried).width <= width) line = tried;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function useNoteTexture(text: string, colour: number): THREE.CanvasTexture<ImageData> {
  const typeReady = useTypeReady();
  const texture = useMemo(() => {
    const made = new THREE.CanvasTexture(new ImageData(TEXTURE, TEXTURE));
    made.colorSpace = THREE.SRGBColorSpace;
    made.anisotropy = 4;
    return made;
  }, []);
  useLayoutEffect(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = TEXTURE;
    drawNote(canvas, text, COLOURS[colour].paper);
    texture.image = pixelsOf(canvas);
    texture.needsUpdate = true;
  }, [texture, text, colour, typeReady]);
  useEffect(() => () => texture.dispose(), [texture]);
  return texture;
}

/** What is being brought back in each session, so that strict mode's second run of an effect asks once. */
const comingBack = new WeakMap<ARSession, Map<string, Promise<boolean>>>();

function bringBackOnce(session: ARSession, group: THREE.Group, name: string): Promise<boolean> {
  let asked = comingBack.get(session);
  if (!asked) comingBack.set(session, (asked = new Map()));
  let promise = asked.get(name);
  if (!promise) asked.set(name, (promise = session.bringBack(group, name)));
  return promise;
}

/** A note on its wall. */
function StuckNote({ note, chosen, store, book }: { note: Note; chosen: boolean; store: ARStore; book: NoteBook }) {
  const placed = note.placed as Placed;
  const texture = useNoteTexture(note.text, note.colour);
  const holder = useRef<THREE.Group>(null);
  const sheet = useRef<THREE.Group>(null);
  const since = useRef(0);
  // Kept for the next visit once held (on a headset that keeps things).
  const keptYet = useRef(false);
  // Brought back: hidden until the headset says where it hangs.
  const [seen, setSeen] = useState(!placed.back);
  shadow ??= shadowTexture();
  useEffect(() => {
    const session = store.session;
    const group = holder.current;
    if (!placed.back || !session || !group) return;
    let alive = true;
    bringBackOnce(session, group, keptName(note)).then((back) => {
      if (!alive) return;
      keptYet.current = true;
      if (back) book.cameBack(note.id);
      else book.takeDown(note.id);
    });
    return () => {
      alive = false;
    };
  }, [store, book, note.id, placed.back]);
  useARFrame((_frame, session) => {
    const group = holder.current;
    if (!group || placed.back || keptYet.current || !session.can.keep || !session.holds(group)) return;
    keptYet.current = true;
    if (session.keptThings().length >= MOST_KEPT_NOTES) return;
    session.keep(group, keptName(note), { scale: placed.scale, layer: placed.layer });
  });
  useFrame((_state, delta) => {
    const g = sheet.current;
    if (!g) return;
    since.current = chosen ? since.current + delta : 0;
    // The note chosen in the list lifts off the wall a little, twice, to be found.
    const lift = chosen ? Math.max(0, Math.sin(Math.min(since.current, 1.2) * Math.PI * 2 / 0.6)) : 0;
    g.position.z = LAYER * (1 + (placed.layer % 12)) + 0.1 * lift;
    g.scale.setScalar(1 + 0.05 * lift);
  });
  return (
    <Held
      ref={holder}
      name={`note-${note.id}`}
      position={placed.position}
      quaternion={placed.quaternion}
      scale={placed.scale}
      visible={seen}
      paused={Boolean(placed.back)}
      onLocated={(located) => {
        if (located) setSeen(true);
      }}
    >
      <group scale={NOTE_SIZE}>
        <mesh geometry={SQUARE} position={[0.05, -0.07, 0.002]} scale={1.25} renderOrder={1}>
          <meshBasicMaterial map={shadow} transparent opacity={0.32} depthWrite={false} toneMapped={false} />
        </mesh>
        <group ref={sheet}>
          <mesh geometry={SHEET} renderOrder={2}>
            <meshBasicMaterial map={texture} side={THREE.DoubleSide} toneMapped={false} />
          </mesh>
        </group>
      </group>
    </Held>
  );
}

/** Where the next note would go: its outline, in its colour, at the size it would be. */
function NoteOutline({ colour, store }: { colour: number; store: ARStore }) {
  const frame = useRef<THREE.Group>(null);
  const outline = useMemo(() => {
    const points = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map(([x, y]) => new THREE.Vector3(x, y, 0));
    return new THREE.BufferGeometry().setFromPoints(points);
  }, []);
  const tell = (hit: ARHit | null) => {
    const session = store.session;
    if (hit && session && frame.current) frame.current.scale.setScalar(NOTE_SIZE * noteScale(hit, session));
  };
  return (
    <Reticle on="upright" onHit={tell}>
      {/* The reticle's +Y is the wall's normal: the outline is turned to lie on the wall. */}
      <group ref={frame} rotation-x={-Math.PI / 2}>
        <lineLoop geometry={outline}>
          <lineBasicMaterial color={COLOURS[colour].paper} toneMapped={false} />
        </lineLoop>
        <mesh geometry={SQUARE}>
          <meshBasicMaterial color={COLOURS[colour].paper} transparent opacity={0.28} depthWrite={false} toneMapped={false} />
        </mesh>
      </group>
    </Reticle>
  );
}

interface PanelProps {
  store: ARStore;
  book: NoteBook;
  notes: Note[];
  colour: number;
  setColour: (colour: number) => void;
  chosen: number | null;
  setChosen: (id: number | null) => void;
  /** How many times a note has been chosen by a tap on it in the view: the list opens on it each time. */
  tapped: number;
}

/** The form for a new note, and the list of notes: React's own DOM, in the page's footer. */
function Panel({ store, book, notes, colour, setColour, chosen, setChosen, tapped }: PanelProps) {
  const { running, aiming } = useAR(store);
  const [text, setText] = useState('');
  const [listOpen, setListOpen] = useState(() => matchMedia('(min-width: 900px)').matches);
  const [editing, setEditing] = useState<number | null>(null);
  const [said, setSaid] = useState('');
  const onWall = notes.filter((note) => note.placed).length;

  // A note tapped in the view: the list opens on its row, and says so.
  useEffect(() => {
    if (!tapped || chosen === null) return;
    setListOpen(true);
    const note = notes.find((n) => n.id === chosen);
    if (note) setSaid(`Chosen: ${note.text}`);
    requestAnimationFrame(() => document.querySelector(`#note-list [data-note="${chosen}"]`)?.scrollIntoView({ block: 'nearest' }));
    // Only a new tap opens it, not every change of the notes.
  }, [tapped]);

  const stickHere = (stick: (placed: Omit<Placed, 'layer'>) => void): boolean => {
    const hit = store.aim;
    const session = store.session;
    const placed = hit && session?.running ? onTheWall(hit, session) : null;
    if (!placed) return false;
    stick(placed);
    return true;
  };

  const stickNew = () => {
    const words = tidy(text);
    if (!words || book.full) return;
    if (stickHere((placed) => book.add(words, colour, placed))) {
      setText('');
      setSaid(`Stuck on the wall: ${words}`);
    }
  };

  return (
    <>
      <form
        className="note-form"
        data-xr-ui
        onSubmit={(event) => {
          event.preventDefault();
          stickNew();
        }}
      >
        <label className="said" htmlFor="note-text">Your note</label>
        <textarea
          id="note-text"
          rows={2}
          maxLength={MOST_LETTERS}
          placeholder="Write a note"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <div className="note-row">
          <fieldset className="note-colours">
            <legend className="said">Colour</legend>
            {COLOURS.map((c, i) => (
              <label key={c.name} title={c.name}>
                <input type="radio" name="note-colour" checked={colour === i} onChange={() => setColour(i)} />
                <span className="swatch" style={{ '--swatch': c.paper } as CSSProperties} />
                <span className="said">{c.name}</span>
              </label>
            ))}
          </fieldset>
          <button className="btn btn-primary" type="submit" id="stick-btn" disabled={!running || !aiming || !tidy(text) || book.full}>
            Stick it on the wall
          </button>
        </div>
        {book.full && <p className="note-full" id="note-full">{MOST_NOTES} notes are the most there is room for. Throw one away to write another.</p>}
        <button
          className="link-btn"
          type="button"
          id="list-btn"
          aria-expanded={listOpen}
          aria-controls="note-list"
          onClick={() => setListOpen((open) => !open)}
        >
          {listOpen ? 'Hide the list' : `Your notes: ${notes.length}, ${onWall} on a wall`}
        </button>
      </form>
      <section className="note-list" id="note-list" aria-label="Your notes" hidden={!listOpen} data-xr-ui>
        <h2>Your notes <span>{notes.length ? `${onWall} of ${notes.length} on a wall` : 'None yet'}</span></h2>
        {notes.length === 0 && <p className="note-empty">Write one below, point at a wall, and stick it there.</p>}
        <ul>
          {notes.map((note) => (
            <li key={note.id} className={chosen === note.id ? 'chosen' : undefined} data-note={note.id}>
              <span className="chip" style={{ '--swatch': COLOURS[note.colour].paper } as CSSProperties} aria-hidden="true" />
              {editing === note.id ? (
                <textarea
                  aria-label="The note's words"
                  rows={2}
                  maxLength={MOST_LETTERS}
                  value={note.text}
                  autoFocus
                  onChange={(event) => book.write(note.id, event.target.value)}
                />
              ) : (
                <button
                  className="note-words"
                  type="button"
                  aria-pressed={chosen === note.id}
                  disabled={!note.placed}
                  onClick={() => setChosen(chosen === note.id ? null : note.id)}
                >
                  {note.text || 'Nothing written'}
                </button>
              )}
              <span className="note-where">{note.placed ? 'On a wall' : 'Not on a wall'}</span>
              <span className="note-actions">
                <button
                  type="button"
                  onClick={() => {
                    if (editing === note.id && !tidy(note.text)) book.remove(note.id);
                    setEditing(editing === note.id ? null : note.id);
                  }}
                >
                  {editing === note.id ? 'Done' : 'Write'}
                </button>
                {note.placed ? (
                  <button
                    type="button"
                    onClick={() => {
                      book.takeDown(note.id);
                      if (chosen === note.id) setChosen(null);
                      setSaid(`Taken down: ${note.text}`);
                    }}
                  >
                    Take down
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!running || !aiming}
                    onClick={() => stickHere((placed) => book.stick(note.id, placed)) && setSaid(`Stuck on the wall: ${note.text}`)}
                  >
                    Stick it here
                  </button>
                )}
                <button
                  type="button"
                  aria-label={`Throw away: ${note.text}`}
                  onClick={() => {
                    book.remove(note.id);
                    if (chosen === note.id) setChosen(null);
                  }}
                >
                  Throw away
                </button>
              </span>
            </li>
          ))}
        </ul>
      </section>
      <p className="said" role="status" id="note-said">{said}</p>
    </>
  );
}

function App({ store, book, panel }: { store: ARStore; book: NoteBook; panel: HTMLElement }) {
  const notes = useSyncExternalStore(book.subscribe, book.getState);
  const [colour, setColour] = useState(0);
  const [chosen, setChosen] = useState<number | null>(null);
  const [tapped, setTapped] = useState(0);
  const { session } = useAR(store);

  // A tap on a note on a wall chooses it (the nearest, where notes lie one
  // over another); a tap elsewhere leaves the choice as it was.
  useEffect(() => {
    if (!session) return;
    const stage = session.stage;
    let press: { x: number; y: number; at: number; id: number } | null = null;
    const down = (event: PointerEvent) => {
      press = isThePages(event.target) ? null : { x: event.clientX, y: event.clientY, at: performance.now(), id: event.pointerId };
    };
    const up = (event: PointerEvent) => {
      const was = press;
      press = null;
      const scene = store.parts?.scene;
      if (!was || was.id !== event.pointerId || !session.running || !scene) return;
      if (!isTap(Math.hypot(event.clientX - was.x, event.clientY - was.y), performance.now() - was.at)) return;
      const rect = stage.getBoundingClientRect();
      const sight = session.lineOfSight((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);
      if (!sight) return;
      const caster = new THREE.Raycaster(new THREE.Vector3().fromArray(sight.origin), new THREE.Vector3().fromArray(sight.direction));
      let best: { id: number; distance: number } | null = null;
      for (const note of book.getState()) {
        const group = note.placed && scene.getObjectByName(`note-${note.id}`);
        if (!group) continue;
        const hit = caster.intersectObject(group, true).find((h) => (h.object as THREE.Mesh).geometry === SHEET);
        if (hit && (!best || hit.distance < best.distance)) best = { id: note.id, distance: hit.distance };
      }
      if (!best) return;
      setChosen(best.id);
      setTapped((n) => n + 1);
    };
    stage.addEventListener('pointerdown', down);
    stage.addEventListener('pointerup', up);
    return () => {
      stage.removeEventListener('pointerdown', down);
      stage.removeEventListener('pointerup', up);
    };
  }, [session, store, book]);
  return (
    <>
      {/* Presses go through it to the stage (the made-up room's controls, a select). */}
      <Canvas flat dpr={[1, 2]} camera={{ near: 0.02, far: 60 }} style={{ pointerEvents: 'none' }}>
        <AR store={store}>
          <Surfaces />
          <Pointer />
          <RoomOccluder />
          <HeadsetPanel from={PANEL_FROM} />
          <NoteOutline colour={colour} store={store} />
          {notes.map((note) => note.placed && <StuckNote key={note.id} note={note} chosen={chosen === note.id} store={store} book={book} />)}
        </AR>
      </Canvas>
      {createPortal(
        <Panel store={store} book={book} notes={notes} colour={colour} setColour={setColour} chosen={chosen} setChosen={setChosen} tapped={tapped} />,
        panel,
      )}
    </>
  );
}

export interface StickyNotes {
  store: ARStore;
  book: NoteBook;
  /** Once the session is made: it, and the canvas's renderer, scene and camera. */
  ready: Promise<{ session: ARSession; renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.Camera }>;
}

/**
 * The app: the canvas in `scene` (an element that fills the stage), the
 * form and the list in `panel`, the session made with `options`.
 */
export function startStickyNotes({ scene, panel, options }: { scene: HTMLElement; panel: HTMLElement; options: AROptions }): StickyNotes {
  const store = createAR(options);
  const book = new NoteBook();
  createRoot(scene).render(
    <StrictMode>
      <App store={store} book={book} panel={panel} />
    </StrictMode>,
  );
  const ready = store.ready().then((session) => {
    const parts = store.parts;
    if (!parts) throw new Error('The canvas went before the session was made.');
    return { session, renderer: parts.renderer, scene: parts.scene, camera: parts.camera };
  });
  return { store, book, ready };
}
