/**
 * The React example of `sdk/README.md`, compiled (as `readme.ts` compiles
 * the others): `quar-engine/react` is `../react`, and `quar-engine/load` the
 * package's own `load.js`, by its declarations. Nothing here runs.
 */

import { useState } from 'react';
import { Canvas } from '@react-three/fiber';
import {
  AR, Held, Reticle, Surfaces, createAR, useAR, useCoaching,
} from '../react';
import { engineWorker, loadEngine } from '../../load';

// One session for the page, made once, outside any component. It takes the
// session's options but the renderer, the scene and the camera.
const ar = createAR({ engine: loadEngine, engineWorker });

type Spot = [number, number, number];

export function App() {
  const { session, running, starting, error, aiming } = useAR(ar);
  const advice = useCoaching({ surfaces: 'level' }, ar);
  const [boxes, setBoxes] = useState<Spot[]>([]);
  const place = () => {
    const hit = ar.aim; // where the <Reticle> lands now
    if (hit) setBoxes([...boxes, [...hit.position] as Spot]);
  };
  return (
    // The stage: the canvas and the page's own controls.
    <div ref={ar.stage} className="stage">
      {/* Presses go through the canvas to the stage. */}
      <Canvas flat style={{ pointerEvents: 'none' }}>
        <AR store={ar}>
          <Surfaces />
          <Reticle on="level">
            <mesh rotation-x={-Math.PI / 2}>
              <ringGeometry args={[0.08, 0.1, 48]} />
            </mesh>
          </Reticle>
          {boxes.map((at, i) => (
            <Held key={i} position={at}>
              <mesh position-y={0.05}>
                <boxGeometry args={[0.1, 0.1, 0.1]} />
                <meshNormalMaterial />
              </mesh>
            </Held>
          ))}
        </AR>
      </Canvas>
      {running ? (
        <>
          <p className="hint">{advice?.words}</p>
          <button disabled={!aiming} onClick={place}>Place a box</button>
        </>
      ) : (
        // start() in the tap itself: a phone hands over the camera only then.
        <button disabled={!session || starting}
          onClick={() => ar.start().catch(() => undefined)}>
          Start AR
        </button>
      )}
      {error ? <p>{error instanceof Error ? error.message : String(error)}</p> : null}
    </div>
  );
}
