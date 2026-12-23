import { ARSessionOptions, ARSession, ARHit, ARFrame, CoachingOptions, CoachingAdvice } from './quar-sdk.js';
import * as THREE from 'three';
import { WebGLRenderer, Scene, Camera } from 'three';
import * as react from 'react';
import { ReactNode, Ref } from 'react';
import { ThreeElements } from '@react-three/fiber';

/**
 * What the React layer keeps outside React: one AR session, made by `<AR>`
 * inside React Three Fiber's `<Canvas>` from the canvas's own renderer, scene
 * and camera, and started from a tap on a button that may be anywhere on the
 * page. Both sides hold the same store (`createAR`), as `@react-three/xr`'s
 * store is held.
 */

/**
 * The session's options. The renderer, the scene and the camera are the
 * canvas's own, and the loop is React Three Fiber's; the stage is the element
 * given to `store.stage` (a ref), else `stage` here, else the element the
 * `<Canvas>` is in.
 */
type AROptions = Partial<Omit<ARSessionOptions, 'renderer' | 'scene' | 'camera' | 'loop'>>;
/** How the session stands, for React (`useAR`): it changes only when one of these does. */
interface ARState {
    /** The session, once made (shortly after the canvas is); null until then. */
    session: ARSession | null;
    /** Whether it is being started. */
    starting: boolean;
    /** Whether it runs: started, and not yet ended. */
    running: boolean;
    /** Why the session could not be made, started or kept running; null while all is well. */
    error: unknown;
    /** Whether a `<Reticle>` lands on something in this frame (where it lands: `store.aim`). */
    aiming: boolean;
}
/** What `<AR>` hands the store: the canvas's renderer, scene and camera. */
interface CanvasParts {
    renderer: WebGLRenderer;
    scene: Scene;
    camera: Camera;
}
/** A callback of every frame the session takes part in (`useARFrame`). */
type FrameCallback = (frame: ARFrame, session: ARSession) => void;
/**
 * The store of one AR session for React. Make it once, outside a component
 * (or in `useState(() => createAR(options))`), and hand it to `<AR>` inside
 * the `<Canvas>` and to the hooks anywhere.
 */
declare class ARStore {
    readonly options: AROptions;
    private state;
    private readonly listeners;
    private readonly frames;
    private stageElement;
    private madeFrom;
    /** Bumped at every `attach`: a session made for an earlier one is let go. */
    private generation;
    private letGo;
    private unsubscribe;
    private drew;
    private drawTime;
    /** Where a `<Reticle>` landed in this frame, or null. */
    private aimed;
    constructor(options?: AROptions);
    /**
     * A ref for the stage: put it on the element that holds the `<Canvas>` and
     * the page's buttons (`<div ref={store.stage}>`). On the engine the
     * camera's picture is put in it, behind the canvas; on the browser's own AR
     * it is shown over the AR view, so the buttons in it keep working. Without
     * it, the element the `<Canvas>` is in serves.
     */
    readonly stage: (element: HTMLElement | null) => void;
    /** How the session stands now. */
    getState: () => ARState;
    /** Be told when the state changes (`useSyncExternalStore`). */
    subscribe: (listener: () => void) => (() => void);
    /** The session, once made. */
    get session(): ARSession | null;
    /** Where a `<Reticle>` lands in this frame, or null (read it when a button is pressed). */
    get aim(): ARHit | null;
    /** The canvas's renderer, scene and camera, once `<AR>` is in it; else null. */
    get parts(): CanvasParts | null;
    /**
     * The session, once it is made: for code outside React that wires a
     * button or a panel of its own to it. Rejects if it cannot be made.
     */
    ready(): Promise<ARSession>;
    /**
     * Start, from a tap (call it in the click's handler itself: the browser
     * grants AR, the camera and the motion sensors only from inside one, and
     * nothing is awaited before the session asks for them). Errors are kept
     * in the state (`error`) as well as thrown.
     */
    start: () => Promise<void>;
    /** Stop: the camera and the browser's AR are let go. */
    end: () => Promise<void>;
    /** Call `callback` in every frame the session takes part in, before the scene is drawn. */
    onFrame(callback: FrameCallback): () => void;
    /** For `<Reticle>`: where it landed in this frame. */
    noteAim(hit: ARHit | null): void;
    /**
     * For `<AR>`: the canvas's parts, as they are now. The session is made
     * from them (once: React's Strict Mode mounts, unmounts and mounts again,
     * and the same canvas keeps the same session). Returns what lets it go.
     */
    attach(parts: CanvasParts): () => void;
    /**
     * For `<AR>`: before the scene is drawn, with the browser's frame where its
     * AR runs. Returns whether to draw: always while the session does not run
     * (the canvas is React Three Fiber's as usual), and while it runs only in
     * the frames it takes part in (with a pose to draw from).
     */
    beforeDraw(xrFrame: XRFrame | null): boolean;
    /** For `<AR>`: once the scene has been drawn (photos and recordings are taken from it). */
    afterDraw(): void;
    private detach;
    private dispose;
    private set;
}
/** Make the store of an AR session (once: not in a component's body, or in `useState`). */
declare function createAR(options?: AROptions): ARStore;

/** The store `<AR>` was given, for what is inside it. */
declare const ARContext: react.Context<ARStore | null>;
/** The store given, else the one of the `<AR>` this is inside. */
declare function useARStore(given?: ARStore): ARStore;
/**
 * How the session stands: `{ session, starting, running, error, aiming }`.
 * The component is drawn again only when one of those changes, not every
 * frame.
 */
declare function useAR(given?: ARStore): ARState;
/**
 * Call `callback(frame, session)` in every frame the session takes part
 * in, once the camera and what is held have been put where they are and
 * before the scene is drawn: the place for work that needs this frame's
 * pose (React Three Fiber's own `useFrame` runs before it). The callback may
 * change from one render to the next.
 */
declare function useARFrame(callback: FrameCallback, given?: ARStore): void;
/**
 * What the person should do next for the tracking to work and the page to
 * have what it asks for (`Coaching`, settled in time so that it does not
 * flicker), or null. The component is drawn again only when the advice
 * changes. `options` may change from one render to the next.
 */
declare function useCoaching(options?: CoachingOptions, given?: ARStore): CoachingAdvice | null;

interface ARProps {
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
declare function AR({ store, render, children }: ARProps): react.JSX.Element;
type HeldProps = ThreeElements['group'] & {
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
declare function Held({ ref, onLocated, paused, ...props }: HeldProps): react.JSX.Element;
type ReticleProps = Omit<ThreeElements['group'], 'visible'> & {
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
declare function Reticle({ on, x, y, accept, onHit, ...props }: ReticleProps): react.JSX.Element;
interface SurfacesProps {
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
declare function Surfaces({ level, floor, upright, fill }: SurfacesProps): react.JSX.Element;
interface PointerProps {
    /** The ray's colour. */
    colour?: THREE.ColorRepresentation;
    /** How opaque it is, 0 to 1. */
    opacity?: number;
}
/**
 * On a headset, the ray of the controller or hand the person aims with, to
 * where it lands (`session.pointer`); nothing on a phone.
 */
declare function Pointer({ colour, opacity }: PointerProps): react.JSX.Element;
interface RoomOccluderProps {
    /** How much further from the eye each corner of the room is drawn, in metres (0.04). */
    push?: number;
}
/**
 * On a headset whose browser reports the room's meshes (a Meta Quest with
 * its room set up), the room's real things drawn into the depth alone, so
 * that a real wall, couch or table hides what stands behind it
 * (`RoomOccluder`); nothing on a phone.
 */
declare function RoomOccluder({ push }: RoomOccluderProps): react.JSX.Element;
interface PanelProps {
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
declare function Panel({ from, title }: PanelProps): react.JSX.Element | null;

export { AR, ARContext, ARStore, Held, Panel, Pointer, Reticle, RoomOccluder, Surfaces, createAR, useAR, useARFrame, useARStore, useCoaching };
export type { AROptions, ARProps, ARState, CanvasParts, FrameCallback, HeldProps, PanelProps, PointerProps, ReticleProps, RoomOccluderProps, SurfacesProps };
