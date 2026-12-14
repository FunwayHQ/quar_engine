/**
 * Which kind of layer Three.js draws the scene through on the browser's AR.
 *
 * Three.js takes a WebXR projection layer wherever the browser offers layers
 * (release 160, which the site hosts: where the session's render state has
 * `layers`; release 184, which A-Frame 1.8 bundles: where `XRWebGLBinding`
 * can make one), and the older single layer (`XRWebGLLayer`) elsewhere.
 * Chrome's camera access was made for the older layer. With a projection
 * layer it crashed the page in Chrome 147 and 148 (three.js issue 33404),
 * and Chrome 149 reworked it; on 2026-12-14 an Android phone (a Galaxy A51,
 * Chrome 159) showed a black camera picture in every demo that asked for
 * camera access, on a projection layer. The older layer is the path
 * Chrome's own camera access example takes.
 */

type WithPrototype = { prototype?: object } | undefined;

/**
 * Runs `act` (the renderer being handed the session) with the browser's
 * offer of projection layers hidden, so that Three.js takes the older single
 * layer, and puts the offer back afterwards, whatever happens. Three.js reads
 * the offer only while it is handed a session.
 */
export async function withoutProjectionLayers<T>(act: () => Promise<T>): Promise<T> {
  const hidden: Array<[object, string, PropertyDescriptor]> = [];
  const hide = (owner: WithPrototype, key: string) => {
    const prototype = owner?.prototype;
    if (!prototype) return;
    const descriptor = Object.getOwnPropertyDescriptor(prototype, key);
    if (!descriptor?.configurable) return;
    delete (prototype as Record<string, unknown>)[key];
    hidden.push([prototype, key, descriptor]);
  };
  const browser = globalThis as { XRRenderState?: WithPrototype; XRWebGLBinding?: WithPrototype };
  hide(browser.XRRenderState, 'layers');
  hide(browser.XRWebGLBinding, 'createProjectionLayer');
  try {
    return await act();
  } finally {
    for (const [prototype, key, descriptor] of hidden) Object.defineProperty(prototype, key, descriptor);
  }
}
