/**
 * Hands in an A-Frame scene (tried with A-Frame 1.8), on the scene's own
 * session: the AR session's (`quar-ar`, the back camera) or the face
 * session's (`quar-face`, the front camera). Three components:
 *
 * - `quar-hands`, on `<a-scene>` beside `quar-ar` or `quar-face`: looks for
 *   hands in that session's camera.
 * - `quar-hand`: keeps its entity on a hand (`hand`: left, right or any), at
 *   its wrist, the middle of its palm or one of its 21 points (`at`), turned
 *   as the hand is, and shows it only while that hand is found. Its children
 *   are in the hand's own axes, in metres (y along the hand towards the
 *   fingers, z out of the palm).
 * - `quar-hand-occluder`: hides what is behind the hand and the forearm,
 *   drawing nothing itself; on an entity left at the origin, unturned.
 *
 * Register them once, before A-Frame starts the scene (from a module script,
 * before anything is awaited), after or before the session's own.
 *
 * @example
 * ```html
 * <a-scene embedded quar-ar quar-hands xr-mode-ui="enabled: false" device-orientation-permission-ui="enabled: false">
 *   <a-entity camera></a-entity>
 *   <a-entity quar-hand="hand: any; at: indexTip"><a-sphere radius="0.01" color="gold"></a-sphere></a-entity>
 * </a-scene>
 * <script type="module">
 *   registerAFrame(AFRAME, { engine: loadEngine });
 *   registerHandsAFrame(AFRAME, { mediapipe, model });
 * </script>
 * ```
 */

import { sceneSessionOf, type AFrameEntity, type AFrameLike, type AFrameScene, type Definition } from '../../session/aframeScene';
import { ARSessionError } from '../../session/errors';
import type { HandJointName, HandSide } from './geometry';
import { Hands } from './Hands';
import { HandOccluder } from './occluder';
import type { HandAttachment, HandsCamera, HandsOptions } from './types';

/** The hands' options, for every scene with `quar-hands`: where MediaPipe and the model are hosted, at least. */
export type AFrameHandsOptions = Omit<HandsOptions, 'session'>;

/** The components' names. */
export const HANDS_AFRAME_COMPONENTS = ['quar-hands', 'quar-hand', 'quar-hand-occluder'] as const;

interface Waiting {
  promise: Promise<Hands>;
  resolve(hands: Hands): void;
  reject(err: unknown): void;
}

const made = new WeakMap<Element, Hands>();
const waiting = new WeakMap<Element, Waiting>();

function waitingFor(scene: Element): Waiting {
  let entry = waiting.get(scene);
  if (!entry) {
    let resolve: (hands: Hands) => void = () => undefined;
    let reject: (err: unknown) => void = () => undefined;
    const promise = new Promise<Hands>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    promise.catch(() => undefined);
    entry = { promise, resolve, reject };
    waiting.set(scene, entry);
  }
  return entry;
}

/** The hands of a scene with `quar-hands`, once its session is made. */
export function aframeHands(scene: Element): Promise<Hands> {
  const hands = made.get(scene);
  return hands ? Promise.resolve(hands) : waitingFor(scene).promise;
}

function handsOf(el: AFrameEntity): Hands | null {
  const scene = el.sceneEl;
  return scene ? made.get(scene) ?? null : null;
}

interface QuarHands {
  el: AFrameScene;
  data: { hands: number; delegate: string; smoothing: number };
  hands: Hands | null;
  stopWaiting: (() => void) | null;
}

interface QuarHand {
  el: AFrameEntity;
  data: { hand: string; at: string; whenLost: string };
  on: Hands | null;
  as: string;
}

interface QuarHandOccluder {
  el: AFrameEntity;
  data: { hand: string; grow: number; forearm: number; whenLost: string };
  occluder: HandOccluder | null;
  on: Hands | null;
  stop: (() => void) | null;
}

const SIDES: readonly string[] = ['any', 'left', 'right'];
const DELEGATES: readonly string[] = ['auto', 'gpu', 'cpu'];

/** `whenLost` as an attribute gives it, checked. */
function whenLostOf(value: string, component: string): 'hide' | 'stay' {
  if (value === 'hide' || value === 'stay') return value;
  console.warn(`${component}: whenLost is 'hide' or 'stay', not '${value}'; it is taken as 'hide'.`);
  return 'hide';
}

/** `hand` as an attribute gives it, checked. */
function sideOf(value: string, component: string): HandSide | 'any' {
  if (SIDES.includes(value)) return value as HandSide | 'any';
  console.warn(`${component}: hand is 'any', 'left' or 'right', not '${value}'; it is taken as 'any'.`);
  return 'any';
}

/** `at` as an attribute gives it: 'wrist', 'palm', 'forearm', a point's name or its number. */
function placeOf(value: string): HandAttachment['at'] {
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  if (trimmed === 'wrist' || trimmed === 'palm' || trimmed === 'forearm') return trimmed;
  return trimmed as HandJointName;
}

/**
 * Register the components with A-Frame (`AFRAME`), with the hands' options
 * for every scene that has `quar-hands` (its own attributes `hands`,
 * `delegate` and `smoothing` come first). Call it once, before A-Frame
 * starts the scene; a second call changes nothing.
 */
export function registerHandsAFrame(aframe: AFrameLike, options: AFrameHandsOptions): void {
  if (aframe.components['quar-hands']) return;
  const { THREE } = aframe;

  const scene: Definition<QuarHands> = {
    schema: {
      hands: { type: 'int', default: 0 },
      delegate: { type: 'string', default: '' },
      smoothing: { type: 'number', default: -1 },
    },
    sceneOnly: true,
    init() {
      this.hands = null;
      this.stopWaiting = null;
      const el = this.el;
      const entry = waitingFor(el);
      const failed = (err: unknown) => {
        entry.reject(err);
        el.emit('quar-error', { error: err }, false);
        console.error(err);
      };
      if (!el.hasAttribute('quar-ar') && !el.hasAttribute('quar-face')) {
        failed(new ARSessionError('quar-hands looks for hands in the camera of the scene\'s session: give the scene quar-ar (the back camera) or quar-face (the front camera) as well.'));
        return;
      }
      const { hands, delegate, smoothing } = this.data;
      if (delegate && !DELEGATES.includes(delegate)) {
        failed(new ARSessionError(`quar-hands: delegate is 'auto', 'gpu' or 'cpu', not '${delegate}'.`));
        return;
      }
      const begin = (session: HandsCamera) => {
        Hands.create({
          ...options,
          session,
          ...(hands > 0 ? { hands } : {}),
          ...(delegate ? { delegate: delegate as 'auto' | 'gpu' | 'cpu' } : {}),
          ...(smoothing >= 0 ? { smoothing } : {}),
        }).then((found) => {
          if (waiting.get(el) !== entry) {
            // Removed while it was being made.
            found.close();
            return;
          }
          this.hands = found;
          made.set(el, found);
          entry.resolve(found);
          el.emit('quar-hands-ready', { hands: found }, false);
        }, failed);
      };
      const session = sceneSessionOf(el) as HandsCamera | null;
      if (session) {
        begin(session);
        return;
      }
      const ready = (event: Event) => {
        const detail = (event as CustomEvent<{ session?: HandsCamera }>).detail;
        if (!detail?.session) return;
        el.removeEventListener('quar-ready', ready);
        this.stopWaiting = null;
        begin(detail.session);
      };
      el.addEventListener('quar-ready', ready);
      this.stopWaiting = () => el.removeEventListener('quar-ready', ready);
    },
    remove() {
      this.stopWaiting?.();
      this.stopWaiting = null;
      this.hands?.close();
      this.hands = null;
      made.delete(this.el);
      waiting.delete(this.el);
    },
  };

  const hand: Definition<QuarHand> = {
    schema: {
      hand: { type: 'string', default: 'any' },
      // 'wrist', 'palm', 'forearm', one of the 21 points by name (as HAND_JOINT_NAMES has them) or by number.
      at: { type: 'string', default: 'palm' },
      // When the hand is lost: 'hide', or 'stay' where it was while its arm is still seen there.
      whenLost: { type: 'string', default: 'hide' },
    },
    init() {
      this.on = null;
      this.as = '';
      this.el.object3D.visible = false;
    },
    tick() {
      const hands = handsOf(this.el);
      if (!hands) return;
      const as = `${this.data.hand}:${this.data.at}:${this.data.whenLost}`;
      if (this.on === hands && this.as === as && hands.attaches(this.el.object3D)) return;
      this.on?.detach(this.el.object3D);
      this.on = hands;
      this.as = as;
      const whenLost = whenLostOf(this.data.whenLost, 'quar-hand');
      try {
        hands.attach(this.el.object3D, { hand: sideOf(this.data.hand, 'quar-hand'), at: placeOf(this.data.at), whenLost });
      } catch (err) {
        console.warn(`quar-hand: ${err instanceof Error ? err.message : String(err)} It is put in the palm.`);
        hands.attach(this.el.object3D, { hand: sideOf(this.data.hand, 'quar-hand'), at: 'palm', whenLost });
      }
    },
    remove() {
      this.on?.detach(this.el.object3D);
      this.on = null;
    },
  };

  const occluder: Definition<QuarHandOccluder> = {
    schema: {
      hand: { type: 'string', default: 'any' },
      grow: { type: 'number', default: 0 },
      forearm: { type: 'number', default: 0.25 },
      // When the hand is lost: 'hide', or 'stay' with what is worn on it (a quar-hand with whenLost: stay).
      whenLost: { type: 'string', default: 'hide' },
    },
    init() {
      this.occluder = null;
      this.on = null;
      this.stop = null;
    },
    update() {
      // Followed afresh at the next tick, with the hand as it is now given.
      this.stop?.();
      this.stop = null;
      this.on = null;
      if (this.occluder) {
        this.el.removeObject3D('quar-hand-occluder');
        this.occluder.dispose();
      }
      this.occluder = new HandOccluder(THREE, { grow: this.data.grow, forearm: this.data.forearm });
      this.el.setObject3D('quar-hand-occluder', this.occluder.object);
    },
    tick() {
      const hands = handsOf(this.el);
      if (!hands || this.on === hands) return;
      this.stop?.();
      this.on = hands;
      const side = sideOf(this.data.hand, 'quar-hand-occluder');
      const stays = whenLostOf(this.data.whenLost, 'quar-hand-occluder') === 'stay';
      const handNow = () => hands.hand(side) ?? (stays ? hands.keptHand(side) : null);
      // Moved in the session's frame, once the hands of that frame are known, before the scene is drawn.
      this.stop = hands.onFrame(() => this.occluder?.update(handNow()));
      this.occluder?.update(handNow());
    },
    remove() {
      this.stop?.();
      this.stop = null;
      this.on = null;
      this.el.removeObject3D('quar-hand-occluder');
      this.occluder?.dispose();
      this.occluder = null;
    },
  };

  aframe.registerComponent('quar-hands', scene);
  aframe.registerComponent('quar-hand', hand);
  aframe.registerComponent('quar-hand-occluder', occluder);
}
