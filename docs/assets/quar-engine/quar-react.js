import { ARSessionError, ARSession, Coaching, XRPanel, PointerRay, RoomOccluder as RoomOccluder$1, SurfaceOutlines } from './quar-sdk.esm.js';
import { createContext, useSyncExternalStore, useRef, useEffect, useContext, useMemo, useState, useImperativeHandle } from 'react';
import { jsx } from 'react/jsx-runtime';
import { useThree, useFrame } from '@react-three/fiber';
import * as THREE from 'three';

/**
 * What the React layer keeps outside React: one AR session, made by `<AR>`
 * inside React Three Fiber's `<Canvas>` from the canvas's own renderer, scene
 * and camera, and started from a tap on a button that may be anywhere on the
 * page. Both sides hold the same store (`createAR`), as `@react-three/xr`'s
 * store is held.
 */
const NOTHING = { session: null, starting: false, running: false, error: null, aiming: false };
/**
 * The store of one AR session for React. Make it once, outside a component
 * (or in `useState(() => createAR(options))`), and hand it to `<AR>` inside
 * the `<Canvas>` and to the hooks anywhere.
 */
class ARStore {
    constructor(options = {}) {
        this.options = options;
        this.state = NOTHING;
        this.listeners = new Set();
        this.frames = new Set();
        this.stageElement = null;
        this.madeFrom = null;
        /** Bumped at every `attach`: a session made for an earlier one is let go. */
        this.generation = 0;
        this.letGo = null;
        this.unsubscribe = [];
        this.drew = false;
        this.drawTime = 0;
        /** Where a `<Reticle>` landed in this frame, or null. */
        this.aimed = null;
        /**
         * A ref for the stage: put it on the element that holds the `<Canvas>` and
         * the page's buttons (`<div ref={store.stage}>`). On the engine the
         * camera's picture is put in it, behind the canvas; on the browser's own AR
         * it is shown over the AR view, so the buttons in it keep working. Without
         * it, the element the `<Canvas>` is in serves.
         */
        this.stage = (element) => {
            this.stageElement = element;
        };
        /** How the session stands now. */
        this.getState = () => this.state;
        /** Be told when the state changes (`useSyncExternalStore`). */
        this.subscribe = (listener) => {
            this.listeners.add(listener);
            return () => this.listeners.delete(listener);
        };
        /**
         * Start, from a tap (call it in the click's handler itself: the browser
         * grants AR, the camera and the motion sensors only from inside one, and
         * nothing is awaited before the session asks for them). Errors are kept
         * in the state (`error`) as well as thrown.
         */
        this.start = () => {
            const session = this.state.session;
            if (!session) {
                const err = new ARSessionError('The AR session is not ready yet: wait until useAR(store).session is there before starting it.');
                this.set({ error: err });
                return Promise.reject(err);
            }
            if (this.state.running || this.state.starting)
                return Promise.resolve();
            // Asked for at once: nothing before it in this task.
            const started = session.start();
            this.set({ starting: true, error: null });
            return started.then(() => {
                if (this.state.session === session)
                    this.set({ starting: false, running: session.running });
            }, (err) => {
                // (Let go of meanwhile: another session's state is not touched.)
                if (this.state.session === session)
                    this.set({ starting: false, running: false, error: err });
                throw err;
            });
        };
        /** Stop: the camera and the browser's AR are let go. */
        this.end = async () => {
            await this.state.session?.end();
        };
    }
    /** The session, once made. */
    get session() {
        return this.state.session;
    }
    /** Where a `<Reticle>` lands in this frame, or null (read it when a button is pressed). */
    get aim() {
        return this.aimed;
    }
    /** The canvas's renderer, scene and camera, once `<AR>` is in it; else null. */
    get parts() {
        return this.madeFrom;
    }
    /**
     * The session, once it is made: for code outside React that wires a
     * button or a panel of its own to it. Rejects if it cannot be made.
     */
    ready() {
        return new Promise((resolve, reject) => {
            const check = () => {
                const { session, error } = this.state;
                if (session)
                    resolve(session);
                else if (error)
                    reject(error);
                else
                    return false;
                return true;
            };
            if (check())
                return;
            const off = this.subscribe(() => {
                if (check())
                    off();
            });
        });
    }
    /** Call `callback` in every frame the session takes part in, before the scene is drawn. */
    onFrame(callback) {
        this.frames.add(callback);
        return () => this.frames.delete(callback);
    }
    /** For `<Reticle>`: where it landed in this frame. */
    noteAim(hit) {
        this.aimed = hit;
        if (this.state.aiming !== Boolean(hit))
            this.set({ aiming: Boolean(hit) });
    }
    /**
     * For `<AR>`: the canvas's parts, as they are now. The session is made
     * from them (once: React's Strict Mode mounts, unmounts and mounts again,
     * and the same canvas keeps the same session). Returns what lets it go.
     */
    attach(parts) {
        if (this.letGo !== null && this.madeFrom && sameParts(this.madeFrom, parts)) {
            clearTimeout(this.letGo);
            this.letGo = null;
            return () => this.detach();
        }
        this.dispose();
        this.madeFrom = parts;
        const generation = ++this.generation;
        const stage = this.stageElement ?? this.options.stage ?? stageOf(parts.renderer);
        if (!stage) {
            this.set({ error: new ARSessionError('There is no stage for the AR view: put store.stage on the element that holds the <Canvas>.') });
            return () => this.detach();
        }
        ARSession.create({
            ...this.options,
            renderer: parts.renderer,
            scene: parts.scene,
            camera: parts.camera,
            stage,
            loop: 'page',
        }).then((session) => {
            if (generation !== this.generation)
                return;
            this.unsubscribe = [
                session.onFrame((frame) => {
                    for (const callback of this.frames)
                        callback(frame, session);
                }),
                session.onEnd(() => this.set({ running: false, starting: false })),
                session.onError((err) => this.set({ running: false, starting: false, error: err })),
                session.onReset(() => this.noteAim(null)),
            ];
            this.set({ session, error: null });
        }, (err) => {
            if (generation === this.generation)
                this.set({ error: err });
        });
        return () => this.detach();
    }
    /**
     * For `<AR>`: before the scene is drawn, with the browser's frame where its
     * AR runs. Returns whether to draw: always while the session does not run
     * (the canvas is React Three Fiber's as usual), and while it runs only in
     * the frames it takes part in (with a pose to draw from).
     */
    beforeDraw(xrFrame) {
        const session = this.state.session;
        this.drew = false;
        // Started by anyone (a button of the page's own that calls
        // session.start()), not only by `store.start`.
        if (session && session.running !== this.state.running && !this.state.starting)
            this.set({ running: session.running });
        if (!session || !session.running)
            return true;
        this.drawTime = performance.now();
        this.drew = true;
        return session.beforeDraw(this.drawTime, xrFrame);
    }
    /** For `<AR>`: once the scene has been drawn (photos and recordings are taken from it). */
    afterDraw() {
        if (!this.drew)
            return;
        this.drew = false;
        this.state.session?.afterDraw(this.drawTime);
    }
    detach() {
        // Let go a moment later, unless the same canvas comes back at once
        // (Strict Mode's second mount).
        if (this.letGo !== null)
            clearTimeout(this.letGo);
        this.letGo = setTimeout(() => {
            this.letGo = null;
            this.dispose();
        }, 0);
    }
    dispose() {
        // Whatever was to be let go of is let go of now: a timer left running
        // would take the next session with it.
        if (this.letGo !== null)
            clearTimeout(this.letGo);
        this.letGo = null;
        this.generation += 1;
        for (const off of this.unsubscribe)
            off();
        this.unsubscribe = [];
        const session = this.state.session;
        this.madeFrom = null;
        this.aimed = null;
        if (session)
            session.end().catch(() => undefined);
        if (this.state !== NOTHING)
            this.set({ ...NOTHING });
    }
    set(change) {
        this.state = { ...this.state, ...change };
        for (const listener of this.listeners)
            listener();
    }
}
/** Make the store of an AR session (once: not in a component's body, or in `useState`). */
function createAR(options = {}) {
    return new ARStore(options);
}
function sameParts(a, b) {
    return a.renderer === b.renderer && a.scene === b.scene && a.camera === b.camera;
}
/**
 * The element the `<Canvas>` is in: React Three Fiber puts its canvas in a
 * div of its own, in another, in the element the `<Canvas>` is given.
 */
function stageOf(renderer) {
    return renderer.domElement.parentElement?.parentElement?.parentElement ?? null;
}

/**
 * The hooks of the React layer. Inside `<AR>` they find the store by
 * themselves; elsewhere on the page (a button, a list beside the view) they
 * are handed it.
 */
/** The store `<AR>` was given, for what is inside it. */
const ARContext = createContext(null);
/** The store given, else the one of the `<AR>` this is inside. */
function useARStore(given) {
    const found = useContext(ARContext);
    const store = given ?? found;
    if (!store)
        throw new Error('No AR store here: hand the hook the store from createAR(), or use it inside <AR>.');
    return store;
}
/**
 * How the session stands: `{ session, starting, running, error, aiming }`.
 * The component is drawn again only when one of those changes, not every
 * frame.
 */
function useAR(given) {
    const store = useARStore(given);
    return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}
/**
 * Call `callback(frame, session)` in every frame the session takes part
 * in, once the camera and what is held have been put where they are and
 * before the scene is drawn: the place for work that needs this frame's
 * pose (React Three Fiber's own `useFrame` runs before it). The callback may
 * change from one render to the next.
 */
function useARFrame(callback, given) {
    const store = useARStore(given);
    const latest = useRef(callback);
    latest.current = callback;
    useEffect(() => store.onFrame((frame, session) => latest.current(frame, session)), [store]);
}
/**
 * What the person should do next for the tracking to work and the page to
 * have what it asks for (`Coaching`, settled in time so that it does not
 * flicker), or null. The component is drawn again only when the advice
 * changes. `options` may change from one render to the next.
 */
function useCoaching(options = {}, given) {
    const store = useARStore(given);
    const { session, running } = useAR(store);
    const coaching = useMemo(() => (session ? new Coaching(session, options) : null), [session]);
    if (coaching)
        coaching.options = options;
    const [advice, setAdvice] = useState(null);
    useEffect(() => {
        if (!coaching)
            return undefined;
        let shown = null;
        return store.onFrame(() => {
            const now = coaching.update();
            if (!sameAdvice(now, shown)) {
                shown = now;
                setAdvice(now);
            }
        });
    }, [store, coaching]);
    return running ? advice : null;
}
/** Two pieces of advice alike enough not to draw the page again: progress to the nearest 2%. */
function sameAdvice(a, b) {
    if (!a || !b)
        return a === b;
    const step = (p) => (p === null ? null : Math.round(p * 50));
    return a.topic === b.topic && a.words === b.words && step(a.progress) === step(b.progress);
}

/** Before everything else the canvas does in a frame; and last. */
const FIRST = -1e3;
const LAST = 1000;
/** Surfaces are looked at every sixth frame (as `quar-surfaces` does). */
const SURFACES_EVERY = 6;
/**
 * The AR session in a `<Canvas>`: made from the canvas's own renderer,
 * scene and camera once it is there, and run from React Three Fiber's frame
 * loop (on the browser's own AR, from the frames it hands Three.js). In
 * every frame it puts the camera and what is held where they are first,
 * then calls `useARFrame` callbacks, then React Three Fiber's own `useFrame`
 * ones, then draws.
 */
function AR({ store, render = true, children }) {
    const gl = useThree((state) => state.gl);
    const scene = useThree((state) => state.scene);
    const camera = useThree((state) => state.camera);
    const drawThis = useRef(true);
    useEffect(() => store.attach({ renderer: gl, scene, camera }), [store, gl, scene, camera]);
    useFrame((_state, _delta, frame) => {
        drawThis.current = store.beforeDraw(frame ?? null);
    }, FIRST);
    useFrame((state) => {
        if (render && drawThis.current)
            state.gl.render(state.scene, state.camera);
        store.afterDraw();
    }, LAST);
    return jsx(ARContext.Provider, { value: store, children: children });
}
/**
 * A group kept where it is in the world while the session runs
 * (`session.hold`): put things in it at the place where they belong, and
 * it stays there while the tracking puts itself right. It must be a child
 * of the scene itself (put it straight inside `<AR>`, not in a group that
 * moves). Changing its `position`, `quaternion` or `rotation` moves it:
 * it is let go and held again where it is put.
 */
function Held({ ref, onLocated, paused = false, ...props }) {
    const store = useARStore();
    const group = useRef(null);
    useImperativeHandle(ref, () => group.current, []);
    const told = useRef(null);
    const tell = useRef(onLocated);
    tell.current = onLocated;
    const pause = useRef(paused);
    pause.current = paused;
    const isPaused = () => (typeof pause.current === 'function' ? pause.current() : pause.current);
    const place = placeOf(props);
    useEffect(() => {
        // Put somewhere else: let go, and held again where it now is.
        const g = group.current;
        if (g && !isPaused())
            store.session?.release(g);
    }, [store, place]);
    useEffect(() => {
        // Noted now: React has taken the ref away by the time this is cleaned up.
        const g = group.current;
        return () => {
            if (g)
                store.session?.release(g);
        };
    }, [store]);
    useARFrame((_frame, session) => {
        const g = group.current;
        if (!g)
            return;
        // Held from the first frame the session runs, and again after the world
        // starts afresh (which lets go of everything held).
        if (!isPaused() && !session.holds(g))
            session.hold(g);
        const located = session.located(g);
        if (located !== told.current) {
            told.current = located;
            tell.current?.(located);
        }
    });
    return jsx("group", { ref: group, ...props });
}
/** Where a group's props put it, as a key that changes only when the place does. */
function placeOf(props) {
    const { position, quaternion, rotation } = props;
    return JSON.stringify([asNumbers(position), asNumbers(quaternion), asNumbers(rotation)]);
}
function asNumbers(value) {
    if (value === undefined || value === null || typeof value === 'number')
        return value ?? null;
    if (Array.isArray(value))
        return value;
    if (value instanceof THREE.Vector3)
        return value.toArray();
    if (value instanceof THREE.Quaternion)
        return value.toArray();
    if (value instanceof THREE.Euler)
        return value.toArray();
    return String(value);
}
/**
 * A group put where the person aims (`session.hitTest`: the middle of the
 * view on a phone, the ray of a controller or a hand on a headset), lying
 * on the surface (its +Y along the surface's normal), and hidden where
 * nothing is hit. Where it lands is `store.aim`, and `useAR().aiming` says
 * whether it does.
 */
function Reticle({ on = 'any', x, y, accept, onHit, ...props }) {
    const store = useARStore();
    const group = useRef(null);
    const tell = useRef(onHit);
    tell.current = onHit;
    const takes = useRef(accept);
    takes.current = accept;
    useEffect(() => () => store.noteAim(null), [store]);
    useFrame(() => {
        // Hidden whenever the session does not run.
        if (group.current && !store.session?.running)
            group.current.visible = false;
    });
    useARFrame((_frame, session) => {
        const g = group.current;
        if (!g)
            return;
        const given = x !== undefined || y !== undefined;
        const found = given ? session.hitTest(x ?? 0.5, y ?? 0.5) : session.hitTest();
        const kind = found && (on === 'level' ? !found.upright : on === 'upright' ? found.upright : true);
        const hit = found && kind && (!takes.current || takes.current(found, session)) ? found : null;
        g.visible = Boolean(hit);
        if (hit) {
            g.position.fromArray(hit.position);
            // Its up along the surface's normal: the turn from +Y to the normal.
            const [nx, ny, nz] = hit.normal;
            if (ny < -0.999999)
                g.quaternion.set(1, 0, 0, 0);
            else
                g.quaternion.set(nz, 0, -nx, 1 + ny).normalize();
        }
        store.noteAim(hit);
        tell.current?.(hit);
    });
    return jsx("group", { ref: group, visible: false, ...props });
}
/** The floors, table tops and walls found, outlined and lightly filled in. */
function Surfaces({ level = '#7ee0a8', floor = '#4dd68c', upright = '#ffb84d', fill = 0.14 }) {
    const store = useARStore();
    const colours = [level, floor, upright].map((c) => new THREE.Color(c).getHex()).join();
    const outlines = useMemo(() => {
        const [l, f, u] = colours.split(',').map(Number);
        return new SurfaceOutlines(THREE, { level: l, floor: f, upright: u, fill });
    }, [colours, fill]);
    useEffect(() => () => outlines.clear(), [outlines]);
    const frames = useRef(0);
    useFrame(() => {
        if (!store.session?.running && outlines.shapes.size)
            outlines.clear();
    });
    useARFrame((_frame, session) => {
        frames.current += 1;
        if (frames.current % SURFACES_EVERY === 1)
            outlines.update(session.surfaces);
    });
    return jsx("primitive", { object: outlines.group });
}
/**
 * On a headset, the ray of the controller or hand the person aims with, to
 * where it lands (`session.pointer`); nothing on a phone.
 */
function Pointer({ colour = '#ffffff', opacity = 0.65 }) {
    const store = useARStore();
    const hex = new THREE.Color(colour).getHex();
    const ray = useMemo(() => new PointerRay(THREE, { colour: hex, opacity }), [hex, opacity]);
    useEffect(() => () => ray.dispose(), [ray]);
    useFrame(() => {
        const session = store.session;
        if (session && session.running)
            ray.update(session);
        else
            ray.object.visible = false;
    });
    return jsx("primitive", { object: ray.object });
}
/**
 * On a headset whose browser reports the room's meshes (a Meta Quest with
 * its room set up), the room's real things drawn into the depth alone, so
 * that a real wall, couch or table hides what stands behind it
 * (`RoomOccluder`); nothing on a phone.
 */
function RoomOccluder({ push = 0.04 }) {
    const store = useARStore();
    const occluder = useMemo(() => new RoomOccluder$1(THREE), []);
    useEffect(() => () => occluder.dispose(), [occluder]);
    useEffect(() => {
        occluder.push = push;
    }, [occluder, push]);
    useFrame(() => {
        const session = store.session;
        if (session)
            occluder.update(session);
        else
            occluder.object.visible = false;
    });
    return jsx("primitive", { object: occluder.object });
}
/**
 * On a headset, the page's own controls on a panel in the view
 * (`XRPanel`), pressed with a controller's trigger or a hand's pinch; a
 * press on it is never a select. Nothing on a phone, where the page is
 * shown over the view.
 */
function Panel({ from = '[data-xr-panel]', title }) {
    const store = useARStore();
    const { session } = useAR(store);
    const [panel, setPanel] = useState(null);
    // Made in an effect, so that one disposed of (as React's strict mode does
    // to every effect once) is made again.
    useEffect(() => {
        if (!session)
            return undefined;
        const made = new XRPanel(THREE, session, { from, title });
        setPanel(made);
        return () => {
            made.dispose();
            setPanel(null);
        };
    }, [session, from, title]);
    return panel ? jsx("primitive", { object: panel.object }) : null;
}

export { AR, ARContext, ARStore, Held, Panel, Pointer, Reticle, RoomOccluder, Surfaces, createAR, useAR, useARFrame, useARStore, useCoaching };
