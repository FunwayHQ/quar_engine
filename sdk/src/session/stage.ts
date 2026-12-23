/**
 * The stage's size, followed. A stage may change size without the window
 * doing so (a panel opened beside it), and one that is hidden while the
 * session starts has none until it is shown.
 */

/** Call `changed` whenever `stage` has another size. Returns a function that stops. Nothing where the browser cannot say. */
export function watchStage(stage: Element, changed: () => void): () => void {
  if (typeof ResizeObserver === 'undefined') return () => undefined;
  const observer = new ResizeObserver(changed);
  observer.observe(stage);
  return () => observer.disconnect();
}
