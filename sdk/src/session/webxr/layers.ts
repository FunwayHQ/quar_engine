/**
 * Which kind of layer Three.js draws the scene through on the browser's AR.
 *
 * Three.js takes a WebXR projection layer wherever the browser offers layers
 * (release 160, which the site hosted until 2026-12-14: where the session's
 * render state has `layers`; releases 184, which A-Frame 1.8 bundles, and
 * 187, which the site hosts: where `XRWebGLBinding` can make one), and the
 * older single layer (`XRWebGLLayer`) elsewhere. The
 * session gives it the older layer unless the page asks for projection
 * layers (`projectionLayers`).
 *
 * - The older layer is the one every browser's AR has offered from the
 *   start, the one Chrome's camera access was made for (its own example
 *   takes it), and the one the site's tests draw through (IWER, the emulated
 *   phone, offers no layers).
 * - With a projection layer, camera access crashed the page in Chrome 147
 *   and 148 (three.js issue 33404, put down by Chrome's developers to the
 *   projection layer), and Chrome 149 reworked it.
 * - On 2026-12-14 an Android phone (a Galaxy A51, with Chrome 159 the day
 *   before) showed a black camera picture in every demo on the browser's
 *   AR: first in those that asked for camera access, and once they no longer
 *   did, in all of them, while the demos on the engine showed the camera.
 *   The pages without camera access started their sessions as they had the
 *   day before, when the camera showed. The older layer was made the rule
 *   then, and the view stayed black; so did the immersive-web project's own
 *   AR sample, which draws through that layer with no library, and nothing
 *   was tracked. The phone's AR service got no camera picture, for any page.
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
