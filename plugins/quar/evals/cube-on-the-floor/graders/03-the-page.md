---
type: llm
focus: { source: file, path: site/index.html }
weight: 3
---

PASS if all of these hold for the page:
- It imports ARSession (and anything else it uses from QUAR) from `./quar/quar-sdk.js`, and Three.js through an import map pointing at `./vendor/three.module.min.js`; no script, module or style comes from another server (no CDN, no unpkg, no jsdelivr, no https URL in an import or a src).
- The renderer is made with `alpha: true`, and its canvas is inside the element passed as `stage`.
- `ARSession.create` is called when the page loads, with an `engine` loader that imports `./quar/pkg/quar_engine.js` and awaits its default export.
- The Start button's click handler awaits `session.start()` before awaiting anything else, and shows the error's message if it fails.
- A hit test (`session.hitTest()`) inside `session.onFrame` moves a marker, and Place puts the cube only where the hit is level (`!hit.upright`, or coaching or a reticle restricted to level surfaces), standing on the surface (raised by half its size along the normal or up).
- The cube is red, about 0.2 across, added to the scene itself, and held with `session.hold`.
- The page never calls `renderer.setAnimationLoop` or `renderer.render` itself.

FAIL if any of these is missing or wrong.
