/**
 * QUAR for React Three Fiber (`quar-engine/react`): the AR session in a
 * `<Canvas>`, and components and hooks for what is placed in it.
 *
 * @example
 * ```tsx
 * import { Canvas } from '@react-three/fiber';
 * import { AR, Held, Reticle, createAR, useAR } from 'quar-engine/react';
 *
 * const ar = createAR({ engine: loadEngine, engineWorker });
 *
 * function App() {
 *   const { session, running } = useAR(ar);
 *   return (
 *     <div ref={ar.stage} className="stage">
 *       <Canvas>
 *         <AR store={ar}>
 *           <Reticle on="level"><mesh rotation-x={-Math.PI / 2}><ringGeometry args={[0.08, 0.1, 48]} /></mesh></Reticle>
 *         </AR>
 *       </Canvas>
 *       {!running && <button disabled={!session} onClick={ar.start}>Start AR</button>}
 *     </div>
 *   );
 * }
 * ```
 */

export { ARStore, createAR } from './store';
export type { AROptions, ARState, CanvasParts, FrameCallback } from './store';
export { ARContext, useAR, useARFrame, useARStore, useCoaching } from './hooks';
export { AR, Held, Panel, Pointer, Reticle, RoomOccluder, Surfaces } from './components';
export type { ARProps, HeldProps, PanelProps, PointerProps, ReticleProps, RoomOccluderProps, SurfacesProps } from './components';
