# React Three Fiber on the QUAR session

For a project already in React, or asked for in React: QUAR's npm package,
`quar-engine`, has a layer for [React Three Fiber](https://r3f.docs.pmnd.rs/)
(version 9, React 19), `quar-engine/react`. The session runs inside
React Three Fiber's `<Canvas>`, and the page reads how it stands through
hooks. It is new (2026-12-18): QUAR's tests build and run it in a desktop
browser, in the made-up room, on the engine and on an emulated Android
phone. Two of the site's demos made with it, sticky notes and a room
planner, work on an iPhone (2026-12-18, by eye); it has not been tried on
Android yet. Say so.

## Getting the package

`quar-engine` is **not on npm yet**, and get-quar.mjs does not fetch it
(it hands out the session as one module for pages without a bundler).
Two ways to have it, both from QUAR itself:

- QUAR's React tutorial, "Sticky notes in React"
  (https://engine.quar.pro/tutorials/react.html), offers its project as a
  zip (Download the React project), with the package as a folder in it,
  `quar-engine/`, which its `package.json` installs from there
  (`"quar-engine": "file:./quar-engine"`). Copy that folder into the
  user's project and install it the same way.
- From a checkout of QUAR's repository: `cd sdk && npm install &&
  npm pack` (after `make site`, which builds the engine) writes
  `quar-engine-0.7.1.tgz`; `npm install ./quar-engine-0.7.1.tgz`.

Once it is on npm, `npm install quar-engine` replaces either. Nothing in the
code changes.

The package has three parts a page imports: `quar-engine` (the session, as
`quar-sdk.js` is elsewhere in this skill), `quar-engine/react`, and
`quar-engine/load` (`loadEngine()` loads the engine packed with it, and
`engineWorker()` makes the worker its tracker runs in).

## Vite's settings

The engine's WebAssembly and the worker's script are files beside the
package's own, found with `new URL(..., import.meta.url)`. Vite follows
that only if it serves the package as it is, not prebundled:

<!-- compiled in site/tutorials/projects/sticky-notes/vite.config.js -->
```js
export default defineConfig({
  // QUAR finds its engine's WebAssembly and its worker beside its
  // own files: Vite must serve the package as it is, not bundle it
  // beforehand with the other dependencies.
  optimizeDeps: { exclude: ['quar-engine'] },
  // The tracker's worker is a module, as the page is.
  worker: { format: 'es' },
  // Paths relative to the page: dist/ works in any folder of a site.
  base: './',
```

No React plugin is needed for this: Vite compiles JSX by itself. Add
`@vitejs/plugin-react` if the user wants Fast Refresh.

## A page

<!-- compiled in sdk/src/contract/readme-react.tsx -->
```tsx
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
```

The stage (`ref={ar.stage}`) fills the screen with CSS, as the starter
pages' does: on the engine the camera's picture goes in it behind the
canvas, and on Android's own AR it is shown over the AR view, so the
buttons in it keep working. The rules of this skill hold as they are:
`ar.start()` in the click's handler, nothing awaited before it; what is
placed goes in a `<Held>` straight inside `<AR>`, never at a fixed
position; sizes on the engine are approximate until it has measured them.

- `useAR(store)`: `{ session, starting, running, error, aiming }`.
- `store.aim`: where the `<Reticle>` lands now (an `ARHit`), read when it
  is needed, not kept in state (it changes every frame).
- `useARFrame((frame, session) => ...)`: every frame, after the session's
  own work and before the draw; React Three Fiber's `useFrame` works too.
- `useCoaching(options, store)`: the session's advice (`Coaching`), or
  null.
- `<Surfaces />` outlines what was found; `<Pointer />` draws a headset
  controller's ray; `<Panel from="..." />` puts the page's own controls on
  a panel in a headset's view (`XRPanel`; nothing on a phone).
- A tap on something placed: listen on the stage (the canvas lets presses
  through), and cast along `session.lineOfSight(x, y)` with a Three.js
  `Raycaster`; React Three Fiber's own `onClick` on meshes does not see
  presses that go through the canvas.

QUAR's SDK README (`sdk/README.md` in the repository) lists every member,
and the React tutorial's project is a whole page built this way.
