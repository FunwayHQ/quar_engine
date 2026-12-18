// [store]
import {
  preferenceFromAddress, threadFromAddress,
} from 'quar-engine';
import { createAR } from 'quar-engine/react';
import { engineWorker, loadEngine } from 'quar-engine/load';

// One AR session for the page: the <Canvas> runs it, a button
// starts it, and the hooks read how it stands.
export const ar = createAR({
  engine: loadEngine,
  engineWorker,
  // ?tracking=preview in the address: a made-up room on a computer.
  prefer: preferenceFromAddress(),
  engineThread: threadFromAddress(),
});
// [/store]

// For the browser's console: ar.session, ar.parts.scene.
declare global {
  interface Window {
    ar: typeof ar;
  }
}
window.ar = ar;
