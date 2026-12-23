/**
 * What of a press is the page's own: one on its buttons, links and fields,
 * which the view leaves alone (it neither turns, nor places, nor drags).
 */

/** Elements a press on which is the page's, not the view's. */
const THE_PAGES = 'button, a, input, select, textarea, label, details, summary, [role="button"], [contenteditable], [data-xr-ui]';

/** Whether a press on `target` is the page's own (a button, a link, a field, anything inside `[data-xr-ui]`). */
export function isThePages(target: EventTarget | null): boolean {
  return typeof Element !== 'undefined' && target instanceof Element && Boolean(target.closest(THE_PAGES));
}
