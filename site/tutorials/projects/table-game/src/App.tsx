import {
  useEffect, useRef, useState, useSyncExternalStore,
} from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import {
  AR, Pointer, useAR, useARFrame, useCoaching,
} from 'quar-engine/react';
import { ar } from './ar';
import { Well } from './rules';
import { PlacedWell, WellOutline, placeAt, type Place } from './Well';
import { sidesAsSeen, useFingers, type Moves } from './controls';
import { play, wakeSound } from './sound';

// [game]
/** One game for the page, as there is one AR session. */
const well = new Well();
// [/game]

// [score]
/** The score and whether the game is over, as React reads them. */
function useGame() {
  const read = () => `${well.score}:${well.over}`;
  const seen = useSyncExternalStore(
    (changed) => well.hear(changed), read, read);
  const [score, over] = seen.split(':');
  return { score: Number(score), over: over === 'true' };
}
// [/score]

export function App() {
  const { session, running, starting, error, aiming } = useAR(ar);
  // [state]
  const { score, over } = useGame();
  const [place, setPlace] = useState<Place | null>(null);
  const inCells = useRef<THREE.Group>(null);
  // Paused by the person, or while the page was out of sight.
  const [paused, setPaused] = useState(false);
  // Whether the tracking knows where the well is now.
  const located = useRef(true);
  // [/state]

  // [sounds]
  useEffect(() => well.hear(play), []);
  // [/sounds]

  // [loop]
  // The game's time is the frames' own: it goes on in the frames
  // the session draws, and only while the well is where it was.
  useARFrame((frame, session) => {
    const lost = !located.current || session.tracking === 'lost';
    if (place && !paused && !lost) well.step(frame.delta);
  }, ar);
  // [/loop]

  // [hidden]
  // The page out of sight: the game waits until asked to go on.
  useEffect(() => {
    const seen = () => {
      if (document.hidden) setPaused(true);
    };
    document.addEventListener('visibilitychange', seen);
    return () =>
      document.removeEventListener('visibilitychange', seen);
  }, []);
  // [/hidden]

  // [new-world]
  // A new world (the AR view ended, or tracking began afresh):
  // the well belonged to the one before.
  useEffect(() => {
    if (!session) return;
    const forget = () => {
      setPlace(null);
      well.stop();
    };
    const offs = [session.onEnd(forget), session.onReset(forget)];
    return () => offs.forEach((off) => off());
  }, [session]);
  // [/new-world]

  // [put-down]
  const putDown = () => {
    const camera = ar.parts?.camera;
    const here = camera && placeAt(ar.aim, session, camera);
    if (!here) return;
    wakeSound();
    setPlace(here);
    setPaused(false);
    well.start();
  };
  // [/put-down]

  // [moves]
  // The buttons and the fingers say left, right, away and near
  // as you see the well; here they become the well's own axes.
  const moves: Moves = {
    move(side) {
      const camera = ar.parts?.camera;
      if (!inCells.current || !camera) return;
      const { right, away } = sidesAsSeen(inCells.current, camera);
      const [dx, dz] = side === 'left' || side === 'right'
        ? right : away;
      const sign = side === 'left' || side === 'near' ? -1 : 1;
      well.move(sign * dx, sign * dz);
    },
    turn: () => well.turn(),
    drop: () => well.drop(),
  };
  const playing = place !== null && !over && !paused;
  useFingers(moves, playing);
  // [/moves]

  // [hint]
  const advice = useCoaching({
    surfaces: 'level',
    words: { lookBack: 'Point the camera back at the well.' },
  }, ar);
  const hint = advice?.words ?? (place ? null : aiming
    ? 'Put the well down where the square is.'
    : 'Point the phone at a table, and move it a little.');
  // [/hint]

  return (
    <main>
      <div id="stage" ref={ar.stage}>
        <Canvas flat style={{ pointerEvents: 'none' }}
          camera={{ near: 0.01, far: 100 }}>
          <AR store={ar}>
            <hemisphereLight args={['#ffffff', '#554466', 2]} />
            <Pointer />
            {!place && <WellOutline />}
            {place && (
              <PlacedWell place={place} well={well} inCells={inCells}
                onLocated={(is) => (located.current = is)} />
            )}
          </AR>
        </Canvas>
        {running && (
          <>
            {hint && <p id="hint" role="status">{hint}</p>}
            {place && (
              <p id="score">
                {over ? `Game over, score ${score}` : `Score ${score}`}
              </p>
            )}
            {/* [buttons] */}
            <div id="panel">
              {!place && (
                <button type="button" id="place-btn"
                  disabled={!aiming} onClick={putDown}>
                  Put the well down
                </button>
              )}
              {playing && (
                <div id="pad" role="group" aria-label="The piece">
                  <button type="button" onClick={() =>
                    moves.move('left')}>Left</button>
                  <button type="button" onClick={() =>
                    moves.move('away')}>Away</button>
                  <button type="button" onClick={() =>
                    moves.move('near')}>Nearer</button>
                  <button type="button" onClick={() =>
                    moves.move('right')}>Right</button>
                  <button type="button" onClick={moves.turn}>
                    Turn</button>
                  <button type="button" id="drop-btn"
                    onClick={moves.drop}>Drop</button>
                  <button type="button" id="pause-btn"
                    onClick={() => setPaused(true)}>Pause</button>
                </div>
              )}
              {place && paused && !over && (
                <button type="button" id="go-on-btn"
                  onClick={() => setPaused(false)}>Go on</button>
              )}
              {place && over && (
                <button type="button" id="again-btn"
                  onClick={() => well.start()}>Play again</button>
              )}
              {place && (over || paused) && (
                <button type="button" onClick={() => {
                  well.stop();
                  setPlace(null);
                }}>Move the well</button>
              )}
            </div>
            {/* [/buttons] */}
          </>
        )}
      </div>

      {!running && (
        <div id="start">
          <h1>A game on your table</h1>
          <p>Cubes fall into a glass well. Fill a layer to clear it.</p>
          <button type="button" id="start-btn"
            disabled={!session || starting}
            onClick={() => {
              wakeSound();
              ar.start().catch(() => undefined);
            }}>
            Start
          </button>
          {error ? (
            <p id="start-error">
              {error instanceof Error ? error.message : String(error)}
            </p>
          ) : null}
        </div>
      )}
    </main>
  );
}

// For the browser's console, and the site's tests: window.well.
declare global {
  interface Window {
    well: Well;
  }
}
window.well = well;
