/**
 * The components of the React layer, for inside React Three Fiber's
 * `<Canvas>`: `<AR>` runs the session there, and what is inside it can be
 * held in place (`<Held>`), follow where the person aims (`<Reticle>`), draw
 * the surfaces found (`<Surfaces>`) and a headset's pointer (`<Pointer>`),
 * and on a headset the page's own controls are drawn in the view (`<Panel>`).
 */

import { useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { useFrame, useThree, type ThreeElements } from '@react-three/fiber';
import * as THREE from 'three';
import { PointerRay, RoomOccluder as Occluder, SurfaceOutlines, XRPanel } from 'quar-engine';
import type { ARHit, ARSession } from 'quar-engine';
import { ARContext, useAR, useARFrame, useARStore } from './hooks';
import type { ARStore } from './store';

/** Before everything else the canvas does in a frame; and last. */
const FIRST = -1000;
const LAST = 1000;
/** Surfaces are looked at every sixth frame (as `quar-surfaces` does). */
const SURFACES_EVERY = 6;

export interface ARProps {
  /** The store from `createAR()`, which the page's buttons start and the hooks read. */
  store: ARStore;
  /**
   * Whether `<AR>` draws the scene (true unless given). False for a page
   * that draws it itself, in a `useFrame` of priority between 1 and 999
   * (with postprocessing, say): `<AR>` still puts the camera where it is
   * before that, and takes photos once it has drawn.
   */
  render?: boolean;
  children?: ReactNode;
}

/**
 * The AR session in a `<Canvas>`: made from the canvas's own renderer,
 * scene and camera once it is there, and run from React Three Fiber's frame
 * loop (on the browser's own AR, from the frames it hands Three.js). In
 * every frame it puts the camera and what is held where they are first,
 * then calls `useARFrame` callbacks, then React Three Fiber's own `useFrame`
 * ones, then draws.
 */
export function AR({ store, render = true, children }: ARProps) {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  const drawThis = useRef(true);
  useEffect(() => store.attach({ renderer: gl, scene, camera }), [store, gl, scene, camera]);
  useFrame((_state, _delta, frame?: XRFrame) => {
    drawThis.current = store.beforeDraw(frame ?? null);
  }, FIRST);
  useFrame((state) => {
    if (render && drawThis.current) state.gl.render(state.scene, state.camera);
    store.afterDraw();
  }, LAST);
  return <ARContext.Provider value={store}>{children}</ARContext.Provider>;
}

export type HeldProps = ThreeElements['group'] & {
  ref?: Ref<THREE.Group>;
  /** Told whether the tracking knows where it is: false while it is drawn at a best guess. */
  onLocated?: (located: boolean) => void;
  /**
   * While true, `<Held>` neither holds it nor lets it go: for while
   * something else has it. A function is asked every frame: with
   * `Gestures`, which lets go of what fingers move and holds it again where
   * it is left, `() => gestures.object === thing && gestures.active !== null`.
   */
  paused?: boolean | (() => boolean);
};

/**
 * A group kept where it is in the world while the session runs
 * (`session.hold`): put things in it at the place where they belong, and
 * it stays there while the tracking puts itself right. It must be a child
 * of the scene itself (put it straight inside `<AR>`, not in a group that
 * moves). Changing its `position`, `quaternion` or `rotation` moves it:
 * it is let go and held again where it is put.
 */
export function Held({ ref, onLocated, paused = false, ...props }: HeldProps) {
  const store = useARStore();
  const group = useRef<THREE.Group>(null);
  useImperativeHandle(ref, () => group.current as THREE.Group, []);
  const told = useRef<boolean | null>(null);
  const tell = useRef(onLocated);
  tell.current = onLocated;
  const pause = useRef(paused);
  pause.current = paused;
  const isPaused = (): boolean => (typeof pause.current === 'function' ? pause.current() : pause.current);
  const place = placeOf(props);
  useEffect(() => {
    // Put somewhere else: let go, and held again where it now is.
    const g = group.current;
    if (g && !isPaused()) store.session?.release(g);
  }, [store, place]);
  useEffect(() => {
    // Noted now: React has taken the ref away by the time this is cleaned up.
    const g = group.current;
    return () => {
      if (g) store.session?.release(g);
    };
  }, [store]);
  useARFrame((_frame, session) => {
    const g = group.current;
    if (!g) return;
    // Held from the first frame the session runs, and again after the world
    // starts afresh (which lets go of everything held).
    if (!isPaused() && !session.holds(g)) session.hold(g);
    const located = session.located(g);
    if (located !== told.current) {
      told.current = located;
      tell.current?.(located);
    }
  });
  return <group ref={group} {...props} />;
}

/** Where a group's props put it, as a key that changes only when the place does. */
function placeOf(props: ThreeElements['group']): string {
  const { position, quaternion, rotation } = props;
  return JSON.stringify([asNumbers(position), asNumbers(quaternion), asNumbers(rotation)]);
}

function asNumbers(value: unknown): unknown {
  if (value === undefined || value === null || typeof value === 'number') return value ?? null;
  if (Array.isArray(value)) return value;
  if (value instanceof THREE.Vector3) return value.toArray();
  if (value instanceof THREE.Quaternion) return value.toArray();
  if (value instanceof THREE.Euler) return value.toArray();
  return String(value);
}

export type ReticleProps = Omit<ThreeElements['group'], 'visible'> & {
  /** What it may land on: any surface (unless given), level ones only, or upright ones only. */
  on?: 'any' | 'level' | 'upright';
  /** Where on the view the line of sight goes through, 0 to 1 across; unless given, where the person aims. */
  x?: number;
  /** The same, 0 to 1 down. */
  y?: number;
  /**
   * Which landings it takes, beyond `on`: asked of each, with the session
   * (the floor only, say: `(hit, session) => Math.abs(session.aboveFloor(hit.position) ?? 1) < 0.08`).
   */
  accept?: (hit: ARHit, session: ARSession) => boolean;
  /** Told where it lands in each frame (null where nothing is hit). */
  onHit?: (hit: ARHit | null) => void;
};

/**
 * A group put where the person aims (`session.hitTest`: the middle of the
 * view on a phone, the ray of a controller or a hand on a headset), lying
 * on the surface (its +Y along the surface's normal), and hidden where
 * nothing is hit. Where it lands is `store.aim`, and `useAR().aiming` says
 * whether it does.
 */
export function Reticle({ on = 'any', x, y, accept, onHit, ...props }: ReticleProps) {
  const store = useARStore();
  const group = useRef<THREE.Group>(null);
  const tell = useRef(onHit);
  tell.current = onHit;
  const takes = useRef(accept);
  takes.current = accept;
  useEffect(() => () => store.noteAim(null), [store]);
  useFrame(() => {
    // Hidden whenever the session does not run.
    if (group.current && !store.session?.running) group.current.visible = false;
  });
  useARFrame((_frame, session) => {
    const g = group.current;
    if (!g) return;
    const given = x !== undefined || y !== undefined;
    const found = given ? session.hitTest(x ?? 0.5, y ?? 0.5) : session.hitTest();
    const kind = found && (on === 'level' ? !found.upright : on === 'upright' ? found.upright : true);
    const hit = found && kind && (!takes.current || takes.current(found, session)) ? found : null;
    g.visible = Boolean(hit);
    if (hit) {
      g.position.fromArray(hit.position);
      // Its up along the surface's normal: the turn from +Y to the normal.
      const [nx, ny, nz] = hit.normal;
      if (ny < -0.999999) g.quaternion.set(1, 0, 0, 0);
      else g.quaternion.set(nz, 0, -nx, 1 + ny).normalize();
    }
    store.noteAim(hit);
    tell.current?.(hit);
  });
  return <group ref={group} visible={false} {...props} />;
}

export interface SurfacesProps {
  /** The colour of level surfaces' outlines (CSS, or a number). */
  level?: THREE.ColorRepresentation;
  /** The floor's. */
  floor?: THREE.ColorRepresentation;
  /** Upright surfaces' (walls). */
  upright?: THREE.ColorRepresentation;
  /** How strongly they are filled in, 0 to 1. */
  fill?: number;
}

/** The floors, table tops and walls found, outlined and lightly filled in. */
export function Surfaces({ level = '#7ee0a8', floor = '#4dd68c', upright = '#ffb84d', fill = 0.14 }: SurfacesProps) {
  const store = useARStore();
  const colours = [level, floor, upright].map((c) => new THREE.Color(c).getHex()).join();
  const outlines = useMemo(() => {
    const [l, f, u] = colours.split(',').map(Number);
    return new SurfaceOutlines(THREE, { level: l, floor: f, upright: u, fill });
  }, [colours, fill]);
  useEffect(() => () => outlines.clear(), [outlines]);
  const frames = useRef(0);
  useFrame(() => {
    if (!store.session?.running && outlines.shapes.size) outlines.clear();
  });
  useARFrame((_frame, session) => {
    frames.current += 1;
    if (frames.current % SURFACES_EVERY === 1) outlines.update(session.surfaces);
  });
  return <primitive object={outlines.group} />;
}

export interface PointerProps {
  /** The ray's colour. */
  colour?: THREE.ColorRepresentation;
  /** How opaque it is, 0 to 1. */
  opacity?: number;
}

/**
 * On a headset, the ray of the controller or hand the person aims with, to
 * where it lands (`session.pointer`); nothing on a phone.
 */
export function Pointer({ colour = '#ffffff', opacity = 0.65 }: PointerProps) {
  const store = useARStore();
  const hex = new THREE.Color(colour).getHex();
  const ray = useMemo(() => new PointerRay(THREE, { colour: hex, opacity }), [hex, opacity]);
  useEffect(() => () => ray.dispose(), [ray]);
  useFrame(() => {
    const session = store.session;
    if (session && session.running) ray.update(session);
    else ray.object.visible = false;
  });
  return <primitive object={ray.object} />;
}

export interface RoomOccluderProps {
  /** How much further from the eye each corner of the room is drawn, in metres (0.04). */
  push?: number;
}

/**
 * On a headset whose browser reports the room's meshes (a Meta Quest with
 * its room set up), the room's real things drawn into the depth alone, so
 * that a real wall, couch or table hides what stands behind it
 * (`RoomOccluder`); nothing on a phone.
 */
export function RoomOccluder({ push = 0.04 }: RoomOccluderProps) {
  const store = useARStore();
  const occluder = useMemo(() => new Occluder(THREE), []);
  useEffect(() => () => occluder.dispose(), [occluder]);
  useEffect(() => {
    occluder.push = push;
  }, [occluder, push]);
  useFrame(() => {
    const session = store.session;
    if (session) occluder.update(session);
    else occluder.object.visible = false;
  });
  return <primitive object={occluder.object} />;
}

export interface PanelProps {
  /**
   * A selector of the page's elements the panel is made from: its controls,
   * its hint, its readings (`[data-xr-panel]` unless given).
   */
  from?: string;
  /** Its heading: the page's `h1` (else its title) unless given. */
  title?: string;
}

/**
 * On a headset, the page's own controls on a panel in the view
 * (`XRPanel`), pressed with a controller's trigger or a hand's pinch; a
 * press on it is never a select. Nothing on a phone, where the page is
 * shown over the view.
 */
export function Panel({ from = '[data-xr-panel]', title }: PanelProps) {
  const store = useARStore();
  const { session } = useAR(store);
  const [panel, setPanel] = useState<XRPanel | null>(null);
  // Made in an effect, so that one disposed of (as React's strict mode does
  // to every effect once) is made again.
  useEffect(() => {
    if (!session) return undefined;
    const made = new XRPanel(THREE, session, { from, title });
    setPanel(made);
    return () => {
      made.dispose();
      setPanel(null);
    };
  }, [session, from, title]);
  return panel ? <primitive object={panel.object} /> : null;
}
