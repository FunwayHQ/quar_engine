/**
 * What the demos that place things share on the graphics chip: the renderer's
 * shadows and the soft room shiny things reflect, and everything made ready
 * behind the start screen, so that the press that puts a thing in the room
 * waits for nothing. A page hands its Three.js in.
 */
import { compiled } from './quar-compile.js?v=4f7750d627';

/**
 * How much of the soft room's light the model's surfaces take (its own
 * lights do the rest): the scene's `environmentIntensity`. Three.js takes
 * the room's strength from the scene, not from each material, wherever the
 * room is the scene's environment (since r163). r160 took each material's
 * `envMapIntensity`, which r187 ignores there: the lungs then took the room
 * at full strength and came out a fifth brighter and flatter.
 */
const ROOM_LIGHT = 0.5;

/** 0 below `from`, 1 above `to`, smoothly between. */
const smooth = (from, to, x) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/**
 * The renderer as most demos want it: soft shadows on the real floor, cut
 * faces (local clipping planes), and a soft room for shiny things to reflect.
 * Gives back the function that lights the scene with that room, to be called
 * before anything is made ready (`makeReady` calls it). The room is drawn on
 * the graphics chip, and again whenever the browser gives the page's graphics
 * back after taking them (a phone takes them from a page in the background).
 */
export function prepareRenderer(THREE, renderer, scene) {
  renderer.shadowMap.enabled = true;
  // Soft at the edges: Three's PCF shadows are blurred over a small disk (as
  // soft as r160's PCFSoftShadowMap, which r187 no longer has).
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.localClippingEnabled = true;
  let lit = false;
  const light = () => {
    if (scene.environment) scene.environment.dispose();
    scene.environment = softRoom(THREE, renderer);
    scene.environmentIntensity = ROOM_LIGHT;
  };
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    if (lit) light();
  });
  return () => {
    if (lit) return;
    lit = true;
    light();
  };
}

/**
 * Soft light from all round for shiny wet surfaces to reflect: a room made
 * of a sky, a floor and two bright panels, prefiltered for the renderer.
 */
export function softRoom(THREE, renderer) {
  const room = new THREE.Scene();
  const sphere = new THREE.SphereGeometry(4, 32, 16);
  const colours = [];
  const position = sphere.attributes.position;
  const top = new THREE.Color(0xf2eefa), bottom = new THREE.Color(0x4a4252), c = new THREE.Color();
  for (let i = 0; i < position.count; i += 1) {
    c.lerpColors(bottom, top, smooth(-0.6, 0.8, position.getY(i) / 4));
    colours.push(c.r, c.g, c.b);
  }
  sphere.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  room.add(new THREE.Mesh(sphere, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const panel = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 5, 5), side: THREE.DoubleSide });
  const key = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.6), panel);
  key.position.set(1.5, 2.2, 2);
  key.lookAt(0, 0, 0);
  const fill = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 2.4), panel);
  fill.position.set(-2.6, 0.8, 0.6);
  fill.lookAt(0, 0, 0);
  room.add(key, fill);
  const prefilter = new THREE.PMREMGenerator(renderer);
  const map = prefilter.fromScene(room, 0.03).texture;
  prefilter.dispose();
  sphere.dispose();
  return map;
}

/**
 * Make ready what a page will show once it is placed: `things` (objects, in
 * the scene or not yet; or a function that gives them), every part of them
 * shown for it, hidden or not. Their programs are asked for all at once and
 * waited for with the page alive; then the scene is drawn once without them
 * and twice with them (a shadow's programs go by the lights of the frame
 * before), a few pixels large, which sends their shapes and pictures to the
 * graphics chip as well. Left to the press that places them, all this stood
 * the page still for a tenth of a second to a second on this Mac's chips, and
 * for longer on a phone.
 *
 * `ways` are the other ways the things may come to be drawn (seen through, or
 * lighter on a slow phone): each a function that puts them so and gives back
 * one that undoes it. A material keeps every program it has been drawn with,
 * so that turning to one of them later compiles nothing.
 *
 * `light` is what `prepareRenderer` gave. Lights that are hidden stay so: one
 * more light means other programs. Done again when the browser gives the
 * page's graphics back, while `waits()` (nothing placed yet), where that is
 * given; otherwise things are then made ready as they are drawn. Never
 * fails: what cannot be made ready now is made as it is first drawn.
 */
export async function makeReady({ renderer, scene, camera }, things, { light = () => {}, waits = null, ways = [] } = {}) {
  const list = () => (typeof things === 'function' ? things() : things).filter(Boolean);
  const inEachWay = (run) => {
    for (const way of [null, ...ways]) {
      const back = way?.();
      try {
        shownFor(scene, list(), run);
      } finally {
        back?.();
      }
    }
  };
  const once = async () => {
    try {
      light();
      await compiled(renderer, () => inEachWay(() => renderer.compile(scene, camera)));
      // (Not into a browser's AR view already running, which is drawn only in its own frames.)
      if (renderer.xr.isPresenting) return;
      drawSmall(renderer, () => {
        const draw = () => {
          renderer.shadowMap.needsUpdate = true;
          renderer.render(scene, camera);
        };
        draw();
        inEachWay(() => {
          draw();
          draw();
        });
        renderer.shadowMap.needsUpdate = true;
      });
    } catch (err) {
      console.info('Not made ready ahead of time:', err);
    }
  };
  if (waits) {
    renderer.domElement.addEventListener('webglcontextrestored', () => {
      if (waits()) requestAnimationFrame(once);
    });
  }
  await once();
}

/** `run`, with `things` in the scene and every part of them shown and drawn, wherever they are; all as it was afterwards. */
function shownFor(scene, things, run) {
  const parts = [];
  const lent = [];
  for (const thing of things) {
    let top = thing;
    while (top.parent) top = top.parent;
    if (top !== scene) {
      lent.push(top);
      scene.add(top);
    }
    for (let above = thing.parent; above && above !== scene; above = above.parent) {
      parts.push([above, above.visible, above.frustumCulled]);
      above.visible = true;
    }
    thing.traverse((part) => {
      parts.push([part, part.visible, part.frustumCulled]);
      if (part.isLight && !part.visible) return;
      part.visible = true;
      part.frustumCulled = false;
    });
  }
  try {
    run();
  } finally {
    // The last noted first, for a part noted twice.
    for (const [part, visible, culled] of parts.reverse()) {
      part.visible = visible;
      part.frustumCulled = culled;
    }
    for (const one of lent) scene.remove(one);
  }
}

/** `run` with the renderer drawing into a corner of a few pixels, wiped afterwards. */
function drawSmall(renderer, run) {
  const { width, height } = renderer.domElement;
  const ratio = renderer.getPixelRatio();
  renderer.setViewport(0, 0, 16 / ratio, 16 / ratio);
  try {
    run();
  } finally {
    renderer.setViewport(0, 0, width / ratio, height / ratio);
    renderer.clear();
  }
}

/** How far a part may have come, in its own numbers (metres, or the sine of a turn), before its shadow is drawn again. */
const SHADOW_STEP = 2e-4;

/**
 * Shadows drawn again only when what casts them in `root` (or its light) has
 * moved, come or gone: left to itself, Three.js draws every caster a second
 * time in every frame, for a parked car or a door that stands still too. Call
 * what it gives back in each frame, before the scene is drawn, with true
 * where something bends that it cannot see (it sees where the parts stand: a
 * model that plays its animation, a flag that waves in its shader). It
 * answers whether they are drawn afresh. `step`: how far a part may have
 * come first, larger for what always shakes a little (a running engine).
 */
export function stillShadows(renderer, root, { step = SHADOW_STEP } = {}) {
  renderer.shadowMap.autoUpdate = false;
  let last = [];
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    last = [];
  });
  return (bending = false) => {
    const now = [];
    let moved = bending;
    const note = (value) => {
      const i = now.push(value) - 1;
      if (i >= last.length || Math.abs(value - last[i]) > step) moved = true;
    };
    if (root.visible) {
      root.updateWorldMatrix(true, true);
      root.traverseVisible((part) => {
        if (!part.isLight && !(part.isMesh && part.castShadow)) return;
        // Its axes and its place: twelve numbers of its sixteen.
        const e = part.matrixWorld.elements;
        for (let i = 0; i < 16; i += 1) if (i % 4 !== 3) note(e[i]);
        if (part.isInstancedMesh) {
          note(part.count);
          note(part.instanceMatrix.version);
        }
        if (part.isLight && part.castShadow) {
          note(part.shadow.mapSize.x);
          note(part.shadow.camera.right ?? 0);
        }
      });
    }
    if (now.length !== last.length) moved = true;
    // (Kept as it was drawn: many small steps add up to one that shows.)
    if (moved) {
      last = now;
      renderer.shadowMap.needsUpdate = true;
    }
    return moved;
  };
}
