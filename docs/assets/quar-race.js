/**
 * What the two races share: the best laps and the ghosts kept on the device,
 * the banner over the track, what a race says as it goes, and the card at the
 * end.
 */

import { $, keepOnDevice, readKept, say, setText } from './quar-demo.js?v=1a4168b82b';

const PLACES = ['1st', '2nd', '3rd', '4th'];

/** A time, in words: '12.34 s'. */
export const seconds = (t) => `${t.toFixed(2)} s`;
export const placeOf4 = (place) => `${PLACES[place - 1]} of 4`;

function kept(key) {
  try {
    return JSON.parse(readKept(key) || 'null');
  } catch {
    return null;
  }
}

/**
 * Your best lap and race on each track, and the ghost of your best lap to race
 * against. `Ghost` is the race's own (what it keeps of a lap differs);
 * `older(from)` finds what was kept before there were several tracks.
 */
export class Records {
  constructor(tracks, Ghost, { bestKey, ghostKey, older = () => null }) {
    Object.assign(this, { Ghost, bestKey, ghostKey, bests: {}, ghosts: {} });
    const [bests, ghosts] = [kept(bestKey), kept(ghostKey)];
    const time = (t) => (Number.isFinite(t) ? t : null);
    for (const id of Object.keys(tracks)) {
      const best = bests?.[id] ?? older(bests, id);
      this.bests[id] = { lap: time(best?.lap), race: time(best?.race) };
      this.ghosts[id] = Ghost.from(ghosts?.[id]);
    }
  }

  /** The best lap and race kept, where these are better. Whether one was. */
  keepBest(id, { bestLap, finishTime }) {
    const best = this.bests[id];
    let better = false;
    if (bestLap !== null && (best.lap === null || bestLap < best.lap)) {
      best.lap = bestLap;
      better = true;
    }
    if (finishTime !== null && (best.race === null || finishTime < best.race)) {
      best.race = finishTime;
      better = true;
    }
    if (better) keepOnDevice(this.bestKey, JSON.stringify(this.bests));
    return better;
  }

  /** A lap of yours faster than the ghost's becomes the ghost: which lap it is, in words, or null where it is slower. */
  offerGhost(id, { trace, time }) {
    const ghost = this.ghosts[id];
    if (ghost && ghost.time <= time) return null;
    this.ghosts[id] = new this.Ghost(trace, time);
    this.keepGhosts();
    const best = this.bests[id].lap;
    return best === null || time <= best ? 'your best lap' : 'that lap';
  }

  forgetGhost(id) {
    this.ghosts[id] = null;
    this.keepGhosts();
  }

  keepGhosts() {
    const all = Object.entries(this.ghosts).filter(([, ghost]) => ghost).map(([id, ghost]) => [id, ghost.toJSON()]);
    keepOnDevice(this.ghostKey, JSON.stringify(Object.fromEntries(all)));
  }
}

let bannerUntil = 0;

/** Large words over the track for `lasts` seconds, a line of small ones under them. */
export function banner(words, tone = '', small = '', lasts = 1.2) {
  const el = $('banner');
  el.textContent = words;
  if (small) {
    const line = document.createElement('small');
    line.textContent = small;
    el.append(line);
  }
  el.dataset.tone = tone;
  el.hidden = false;
  bannerUntil = performance.now() + lasts * 1000;
}

/** In every frame: the banner taken down once its time is over. */
export function restBanner() {
  if (!$('banner').hidden && performance.now() > bannerUntil) $('banner').hidden = true;
}

/** What any race has to say, shown and said: the lights, a lap, the finish, a pick-up. `yours`: it happened to you. */
export function tellRace(event, { yours, laps, items }) {
  if (event.type === 'light') banner(String(4 - event.n), 'light', '', 0.95);
  else if (event.type === 'go') {
    banner('Go!', 'go', '', 1);
    say('Go!');
  } else if (yours && event.type === 'lap') {
    const final = event.lap === laps;
    banner(final ? 'Final lap' : `Lap ${event.lap}`, '', `Last lap ${seconds(event.time)}`, 1.4);
    say(`${final ? 'Final lap' : `Lap ${event.lap} of ${laps}`}. Last lap ${seconds(event.time)}.`);
  } else if (yours && event.type === 'finish') {
    banner(`${PLACES[event.place - 1]}!`, event.place === 1 ? 'go' : '', `${seconds(event.time)}`, 2);
  } else if (yours && event.type === 'item') {
    say(`Pick-up: ${items[event.item].name}.`);
  }
}

/** The card at the end: your place, your times, and whether one was a best. */
export function showRaceCard(state, laps, better) {
  const place = PLACES[(state.finishPlace ?? 4) - 1];
  setText('card-title', `You came ${place}`);
  setText('card-words', `${seconds(state.finishTime)} for ${laps} laps (${state.lapTimes.map(seconds).join(', ')}). Best lap ${seconds(state.bestLap)}.${better ? ' A best on this device.' : ''}`);
  $('race-card').hidden = false;
  say(`You came ${place}, in ${seconds(state.finishTime)}.`);
}

/** The pick-up you hold, on its button and in the readout. */
export function showItem(item, items) {
  const choosing = item === 'rolling';
  setText('item', !item ? 'None' : choosing ? 'Choosing' : items[item].name);
  const use = $('use-btn');
  use.disabled = !item || choosing;
  use.dataset.item = item || '';
  setText('use-btn', choosing ? 'Choosing' : item ? items[item].name : 'No pick-up');
  use.setAttribute('aria-label', item && !choosing ? items[item].use : 'No pick-up yet');
}
