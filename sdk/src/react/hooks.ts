/**
 * The hooks of the React layer. Inside `<AR>` they find the store by
 * themselves; elsewhere on the page (a button, a list beside the view) they
 * are handed it.
 */

import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Coaching } from 'quar-engine';
import type { CoachingAdvice, CoachingOptions } from 'quar-engine';
import type { ARState, ARStore, FrameCallback } from './store';

/** The store `<AR>` was given, for what is inside it. */
export const ARContext = createContext<ARStore | null>(null);

/** The store given, else the one of the `<AR>` this is inside. */
export function useARStore(given?: ARStore): ARStore {
  const found = useContext(ARContext);
  const store = given ?? found;
  if (!store) throw new Error('No AR store here: hand the hook the store from createAR(), or use it inside <AR>.');
  return store;
}

/**
 * How the session stands: `{ session, starting, running, error, aiming }`.
 * The component is drawn again only when one of those changes, not every
 * frame.
 */
export function useAR(given?: ARStore): ARState {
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
export function useARFrame(callback: FrameCallback, given?: ARStore): void {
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
export function useCoaching(options: CoachingOptions = {}, given?: ARStore): CoachingAdvice | null {
  const store = useARStore(given);
  const { session, running } = useAR(store);
  const coaching = useMemo(() => (session ? new Coaching(session, options) : null), [session]);
  if (coaching) coaching.options = options;
  const [advice, setAdvice] = useState<CoachingAdvice | null>(null);
  useEffect(() => {
    if (!coaching) return undefined;
    let shown: CoachingAdvice | null = null;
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
function sameAdvice(a: CoachingAdvice | null, b: CoachingAdvice | null): boolean {
  if (!a || !b) return a === b;
  const step = (p: number | null) => (p === null ? null : Math.round(p * 50));
  return a.topic === b.topic && a.words === b.words && step(a.progress) === step(b.progress);
}
