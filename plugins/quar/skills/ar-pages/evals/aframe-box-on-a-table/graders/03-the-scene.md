---
type: llm
focus: { source: file, path: site/index.html }
weight: 3
---

PASS if all of these hold for the page:
- A-Frame is loaded from `./vendor/aframe.min.js` and QUAR from `./quar/quar-sdk.js`; nothing is loaded from another server (no CDN, no https URL in a src or an import).
- `registerAFrame(AFRAME, ...)` runs in the module script before anything in it is awaited, with an `engine` loader for `./quar/pkg/quar_engine.js`.
- `<a-scene>` is `embedded`, has `quar-ar`, and has `xr-mode-ui="enabled: false"` and `device-orientation-permission-ui="enabled: false"`.
- The ring entity has `quar-reticle` restricted to level surfaces (`on: level`), or the page otherwise refuses to place on upright hits.
- The page awaits `aframeSession(...)` before the Start button can be used, and the Start handler awaits `session.start()` before anything else.
- Place reads the reticle's hit (`components['quar-reticle'].hit` or `session.hitTest()`), and appends a blue `a-box` with `quar-hold` directly to the `a-scene`, at the hit.
- The page does not import Three.js separately (it uses `AFRAME.THREE` if it needs Three.js at all).

FAIL if any of these is missing or wrong.
