/**
 * Things kept on the engine's anchors, in the session's world.
 *
 * The tracker revises its own past. When it finds its way back to a part of
 * its map that it had drifted away from, what it mapped in between is moved
 * by the drift that is taken out; a thing placed in between has to move with
 * it, or it ends up beside the wall it was hung on. The engine does that for
 * anything placed on an anchor (`place_anchor`) and says where each anchor is
 * now (`anchor_pose`). This keeps Three.js objects on them.
 *
 * When the engine puts its world in metres, it makes the world larger or
 * smaller about its origin, anchors included, and says by how much under
 * each (`scale`). A held object is made as much larger with it, so that it
 * keeps its size against the scene: it was sized for what it stands among.
 */

import type { Object3D } from 'three';
import { flipYZQuat, multiply, type Levelling, type Quat } from '../world';

/** What of a tracker the anchors use. */
export interface AnchorTracker {
  place_anchor(x: number, y: number, z: number): number | null | undefined;
  anchor_pose(
    id: number
  ): { position: ArrayLike<number>; rotation: ArrayLike<number>; scale?: number; located: boolean } | null | undefined;
  remove_anchor(id: number): boolean;
}

export class EngineAnchors {
  private tracker: AnchorTracker | null = null;
  /**
   * What is held: its anchor, how it was turned (in scene axes) when it was
   * put there, and how much larger the world had been made under the anchor
   * when the object's size was last made to follow it.
   */
  private readonly held = new Map<Object3D, { id: number; turned: Quat; scaled: number }>();

  /** `levelling` turns the engine's world into the session's; the same one the session uses. */
  constructor(private readonly levelling: Levelling) {}

  /** Work with this tracker from here on. A new tracker is a new world: nothing held is in it. */
  use(tracker: AnchorTracker | null): void {
    this.tracker = tracker;
    this.held.clear();
  }

  /**
   * Keep `object` where it is now. Its own position and turn are taken for
   * its place in the session's world. Returns whether the engine took it.
   */
  hold(object: Object3D): boolean {
    const tracker = this.tracker;
    if (!tracker) return false;
    this.release(object);
    const p = object.position;
    const e = this.levelling.toEngine([p.x, p.y, p.z]);
    const id = tracker.place_anchor(e[0], e[1], e[2]);
    if (id === undefined || id === null) return false;
    const q = object.quaternion;
    this.held.set(object, { id, turned: this.levelling.toScene([q.x, q.y, q.z, q.w]), scaled: 1 });
    return true;
  }

  /** Stop keeping `object` in place; it stays where it is. */
  release(object: Object3D): void {
    const entry = this.held.get(object);
    if (!entry) return;
    this.tracker?.remove_anchor(entry.id);
    this.held.delete(object);
  }

  /** Stop keeping anything in place. */
  releaseAll(): void {
    for (const entry of this.held.values()) this.tracker?.remove_anchor(entry.id);
    this.held.clear();
  }

  holds(object: Object3D): boolean {
    return this.held.has(object);
  }

  /** Everything held. */
  objects(): Object3D[] {
    return [...this.held.keys()];
  }

  /**
   * Whether the tracker knows where `object` is against what it sees now. It
   * does not while it stands on a part of its map that it has not yet tied
   * to the part the object was placed on (after a swing of the arm that
   * smeared the picture, say): the object is then drawn at its best guess,
   * and put right when its own surroundings are seen again.
   */
  located(object: Object3D): boolean {
    const entry = this.held.get(object);
    const pose = entry && this.tracker ? this.tracker.anchor_pose(entry.id) : null;
    return Boolean(pose && pose.located);
  }

  /** Put every held object where its anchor is now. Once a frame, after the tracker has had the frame. */
  update(): void {
    const tracker = this.tracker;
    if (!tracker) return;
    for (const [object, entry] of this.held) {
      const pose = tracker.anchor_pose(entry.id);
      if (!pose) continue;
      const p = this.levelling.fromEngine(pose.position);
      object.position.set(p[0], p[1], p[2]);
      // How the world has been turned under the anchor since (none, as a
      // rule), and then the object's own turn.
      const q = this.levelling.fromScene(multiply(flipYZQuat(pose.rotation), entry.turned));
      object.quaternion.set(q[0], q[1], q[2], q[3]);
      // The world made larger under the anchor since: the object with it.
      // Only the change is applied, so that a page may size the object
      // meanwhile.
      const scale = typeof pose.scale === 'number' && pose.scale > 0 ? pose.scale : 1;
      if (scale !== entry.scaled) {
        object.scale.multiplyScalar(scale / entry.scaled);
        entry.scaled = scale;
      }
    }
  }
}
