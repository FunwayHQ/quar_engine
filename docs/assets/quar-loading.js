/**
 * What a page shows while a model comes (faces, hands, the sky): words and a
 * line on the start screen, and the same in the hint over the camera.
 */

import { $, setText } from './quar-demo.js?v=36d3cb435a';

/** How far a model is (the module's `loading`), in words; `what` is 'hand', 'face' or 'sky'. */
export function modelWords({ stage, share, received }, what) {
  if (stage === 'starting') return `Starting the ${what} model`;
  if (stage === 'ready') return `The ${what} model is ready`;
  if (stage === 'failed') return `The ${what} model could not be loaded`;
  if (share !== null) return `Getting the ${what} model ready: ${Math.floor(share * 100)}%`;
  return `Getting the ${what} model ready: ${(received / 1e6).toFixed(1)} MB`;
}

/** The start screen's words and line; hidden where it failed (the start screen says why). */
export function showModel(loading, what) {
  $('loading').hidden = loading.stage === 'failed';
  setText('loading-words', modelWords(loading, what));
  const bar = $('loading-bar');
  if (loading.share === null) bar.removeAttribute('aria-valuenow');
  else bar.setAttribute('aria-valuenow', String(Math.floor(loading.share * 100)));
  bar.dataset.known = loading.share === null ? 'no' : 'yes';
  bar.style.setProperty('--progress', String(loading.share ?? 0));
}

/** The hint's words, with a line along its foot while the model's files come (`progress`, 0 to 1). */
export function modelHint(text, progress = null) {
  const box = $('hint');
  delete box.dataset.coaching;
  box.hidden = !text;
  if (text) setText(box, text);
  if (progress === null) {
    delete box.dataset.loading;
  } else {
    box.dataset.loading = '';
    box.style.setProperty('--progress', String(progress));
  }
}
