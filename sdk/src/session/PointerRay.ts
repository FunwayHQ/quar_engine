/**
 * The ray of the controller or hand the person aims with, drawn from it to
 * where it lands: on a headset, in the browser's AR, whose browser draws
 * nothing of the kind for the page. Hidden wherever there is no pointer (a
 * phone, the engine).
 */

import type * as ThreeModule from 'three';
import type { ARHit, ARPointer } from './types';

type Three = typeof ThreeModule;

/** What the ray follows: an `ARSession`, as far as it is used here. */
export interface PointerSource {
  pointer(): ARPointer | null;
  hitTest(): ARHit | null;
  /** Where along a ray a panel drawn in the view is met (`ARSession.metAlong`): the ray stops there. */
  metAlong?(ray: ARPointer): number | null;
}

export interface PointerRayOptions {
  /** Its colour. */
  colour?: number;
  /** How opaque it is, 0 to 1. */
  opacity?: number;
  /** How far it reaches where it lands on nothing, in the session's units. */
  reach?: number;
  /** How thick it is, in the session's units. */
  thickness?: number;
}

/**
 * Add `object` to the scene (at its origin, unturned) and call
 * `update(session)` in every frame, from `onFrame`.
 *
 * Three.js is passed in (`new PointerRay(THREE)`), so that the ray is made by
 * the same copy of it as the rest of the page's scene.
 */
export class PointerRay {
  readonly object: ThreeModule.Group;
  private readonly beam: ThreeModule.Mesh<ThreeModule.CylinderGeometry, ThreeModule.MeshBasicMaterial>;
  private readonly reach: number;
  private readonly along: ThreeModule.Vector3;
  private readonly up: ThreeModule.Vector3;

  constructor(THREE: Three, { colour = 0xffffff, opacity = 0.65, reach = 3, thickness = 0.003 }: PointerRayOptions = {}) {
    // A thin tube a unit long from its foot up +Y, turned and stretched to
    // the ray in every frame.
    const geometry = new THREE.CylinderGeometry(thickness / 2, thickness / 2, 1, 8, 1, true);
    geometry.translate(0, 0.5, 0);
    const material = new THREE.MeshBasicMaterial({ color: colour, transparent: opacity < 1, opacity, depthWrite: false });
    this.beam = new THREE.Mesh(geometry, material);
    this.beam.frustumCulled = false;
    this.object = new THREE.Group();
    this.object.add(this.beam);
    this.object.visible = false;
    this.reach = reach;
    this.along = new THREE.Vector3();
    this.up = new THREE.Vector3(0, 1, 0);
  }

  /** Follow the pointer the session aims with, to where `hitTest()` lands; hidden where there is none. */
  update(session: PointerSource): void {
    const ray = session.pointer();
    // A look-and-pinch's ray starts between the eyes: nothing to draw.
    if (!ray || ray.transient) {
      this.object.visible = false;
      return;
    }
    const hit = session.hitTest();
    const [ox, oy, oz] = ray.origin;
    let length = hit ? Math.hypot(hit.position[0] - ox, hit.position[1] - oy, hit.position[2] - oz) : this.reach;
    const met = session.metAlong?.(ray) ?? null;
    if (met !== null && met < length) length = met;
    this.beam.position.set(ox, oy, oz);
    this.beam.quaternion.setFromUnitVectors(this.up, this.along.set(ray.direction[0], ray.direction[1], ray.direction[2]).normalize());
    this.beam.scale.set(1, Math.max(length, 1e-3), 1);
    this.object.visible = true;
  }

  dispose(): void {
    this.object.removeFromParent();
    this.beam.geometry.dispose();
    this.beam.material.dispose();
  }
}
