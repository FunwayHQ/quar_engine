import { useEffect, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import {
  AR, Pointer, Surfaces, useAR, useCoaching,
} from 'quar-engine/react';
import { ar } from './ar';
import {
  COLOURS, keepNotes, keptNotes, onTheWall, type Note,
} from './notes';
import { NoteOutline, StuckNote } from './Note';
import { useTapOnNotes } from './tap';

export function App() {
  // [state]
  const { session, running, starting, error, aiming } = useAR(ar);
  const [notes, setNotes] = useState<Note[]>(keptNotes);
  const [words, setWords] = useState('');
  const [colour, setColour] = useState(COLOURS[0].paper);
  const [chosen, setChosen] = useState<number | null>(null);
  const [listOpen, setListOpen] = useState(false);
  // [/state]

  // [keep]
  useEffect(() => keepNotes(notes), [notes]);
  // [/keep]

  // [new-world]
  // A new world (the AR view ended, or tracking began afresh): the
  // notes come off their walls, and stay in the list.
  useEffect(() => {
    if (!session) return;
    const takeAllDown = () => setNotes((all) =>
      all.map((note) => ({ ...note, place: null })));
    const offs = [session.onEnd(takeAllDown),
      session.onReset(takeAllDown)];
    return () => offs.forEach((off) => off());
  }, [session]);
  // [/new-world]

  // [stick]
  /** Where the outline is now, as a place for a note; or null. */
  const here = () => {
    const hit = ar.aim;
    return hit && session ? onTheWall(hit, session) : null;
  };

  const stickNew = () => {
    const place = here();
    if (!place || !words.trim()) return;
    const id = Math.max(0, ...notes.map((note) => note.id)) + 1;
    const text = words.trim();
    setNotes([...notes, { id, text, colour, place }]);
    setWords('');
  };
  // [/stick]

  // [change]
  const change = (id: number, how: (note: Note) => Note) =>
    setNotes(notes.map((note) => note.id === id ? how(note) : note));
  const stickAgain = (id: number) => {
    const place = here();
    if (place) change(id, (note) => ({ ...note, place }));
  };
  const takeDown = (id: number) =>
    change(id, (note) => ({ ...note, place: null }));
  const throwAway = (id: number) =>
    setNotes(notes.filter((note) => note.id !== id));
  // [/change]

  // [choose]
  // A tap on a note in the view chooses it, and opens the list.
  useTapOnNotes((id) => {
    setChosen(id);
    setListOpen(true);
  });
  // [/choose]

  // [hint]
  // What the tracking needs first (to slow down, to see a wall),
  // then what to do here.
  const advice = useCoaching({ surfaces: 'upright' }, ar);
  const hint = advice?.words ?? (aiming
    ? 'Write a note, then stick it where the square is.'
    : 'Point the phone at a wall.');
  // [/hint]

  return (
    <main>
      {/* [stage] */}
      <div id="stage" ref={ar.stage}>
        {/* Presses go through the canvas to the stage. */}
        <Canvas flat style={{ pointerEvents: 'none' }}
          camera={{ near: 0.01, far: 100 }}>
          <AR store={ar}>
            <Surfaces />
            <Pointer />
            <NoteOutline colour={colour} />
            {notes.map((note) => note.place && (
              <StuckNote key={note.id} note={note}
                chosen={note.id === chosen} />
            ))}
          </AR>
        </Canvas>
      {/* [/stage] */}
        {running && (
          <>
            <p id="hint" role="status">{hint}</p>
            <div id="panel">
              {/* [write] */}
              <form id="write" onSubmit={(event) => {
                event.preventDefault();
                stickNew();
              }}>
                <input type="text" value={words} maxLength={80}
                  aria-label="The note's words"
                  placeholder="Write a note"
                  onChange={(event) =>
                    setWords(event.target.value)} />
                <fieldset className="colours">
                  <legend>Colour</legend>
                  {COLOURS.map(({ name, paper }) => (
                    <label key={paper} style={{ background: paper }}>
                      <input type="radio" name="colour"
                        aria-label={name} checked={colour === paper}
                        onChange={() => setColour(paper)} />
                    </label>
                  ))}
                </fieldset>
                <button type="submit" id="stick-btn"
                  disabled={!aiming || !words.trim()}>
                  Stick it
                </button>
              </form>
              {/* [/write] */}
              {/* [list] */}
              <details open={listOpen}
                onToggle={(event) =>
                  setListOpen(event.currentTarget.open)}>
                <summary>Notes ({notes.length})</summary>
                <ul id="list">
                  {notes.map((note) => (
                    <li key={note.id} data-note={note.id}
                      className={note.id === chosen ? 'chosen' : ''}>
                      <button type="button" className="words"
                        style={{ borderColor: note.colour }}
                        aria-pressed={note.id === chosen}
                        onClick={() => setChosen(
                          note.id === chosen ? null : note.id)}>
                        {note.text}
                      </button>
                      {note.place ? (
                        <button type="button"
                          onClick={() => takeDown(note.id)}>
                          Take down
                        </button>
                      ) : (
                        <button type="button" disabled={!aiming}
                          onClick={() => stickAgain(note.id)}>
                          Stick it here
                        </button>
                      )}
                      <button type="button"
                        aria-label={`Throw away: ${note.text}`}
                        onClick={() => throwAway(note.id)}>
                        Throw away
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
              {/* [/list] */}
            </div>
          </>
        )}
      </div>

      {/* [start] */}
      {!running && (
        <div id="start">
          <h1>Sticky notes</h1>
          <p>Write a note, and stick it on a wall.</p>
          {/* start() must be called in the tap itself. Its errors
              are kept in useAR's `error`, written for people. */}
          <button type="button" id="start-btn"
            disabled={!session || starting}
            onClick={() => ar.start().catch(() => undefined)}>
            Start
          </button>
          {error ? (
            <p id="start-error">
              {error instanceof Error ? error.message : String(error)}
            </p>
          ) : null}
        </div>
      )}
      {/* [/start] */}
    </main>
  );
}
