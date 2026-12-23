/**
 * A hand drawn into the depth only, so that what lies behind the real hand
 * in the picture is hidden by it: the face of a watch on the back of the
 * wrist while the palm is turned to the camera, a flame in the palm while
 * its back is. Made with the page's own copy of Three.js; the module
 * imports none.
 *
 * Its shape is an average hand's: rounded bones between the 21 points, a
 * slab for the palm, and the forearm as an elliptic cylinder from the wrist,
 * as wide as the hand's forearm was measured (`Hand.forearm`).
 */

import type * as ThreeModule from 'three';
import type { BufferAttribute, BufferGeometry, Group, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3 } from 'three';
import { FOREARM_RADII } from './forearm';
import type { Hand } from './types';

type Three = typeof ThreeModule;

/** Each bone: two points and the radius about the line between them, in metres. */
const BONES: ReadonlyArray<readonly [number, number, number]> = [
  // The thumb, from the wrist.
  [0, 1, 0.016],
  [1, 2, 0.012],
  [2, 3, 0.011],
  [3, 4, 0.0105],
  // The fingers, from the knuckles.
  [5, 6, 0.0095],
  [6, 7, 0.009],
  [7, 8, 0.0085],
  [9, 10, 0.0095],
  [10, 11, 0.009],
  [11, 12, 0.0085],
  [13, 14, 0.009],
  [14, 15, 0.0085],
  [15, 16, 0.008],
  [17, 18, 0.008],
  [18, 19, 0.0075],
  [19, 20, 0.007],
  // The edges of the palm: the knuckles, and its outer side.
  [5, 9, 0.011],
  [9, 13, 0.011],
  [13, 17, 0.011],
  [0, 17, 0.013],
];

/** The radius of the rounded end at each point. */
const ENDS: readonly number[] = [
  0.02, 0.016, 0.012, 0.011, 0.0095, 0.011, 0.0095, 0.009, 0.0085, 0.011, 0.0095, 0.009, 0.0085, 0.011, 0.009, 0.0085, 0.008, 0.011, 0.008,
  0.0075, 0.007,
];

/** The palm's outline, round from the wrist: the thumb's base and the four knuckles. */
const PALM: readonly number[] = [0, 1, 5, 9, 13, 17];

/** How thick the palm is, in metres. */
const PALM_THICKNESS = 0.026;

export interface HandOccluderOptions {
  /** Added to every radius, in metres (0 unless given): a little more hides more of what is behind an edge, and also what is just in front of it. */
  grow?: number;
  /** How far the forearm reaches back from the wrist, in metres (0.25 unless given; 0 for none). */
  forearm?: number;
}

export class HandOccluder {
  /** Add it to the scene, left at the origin, unturned: it is laid in the world. */
  readonly object: Group;
  private readonly bones: InstancedMesh;
  private readonly ends: InstancedMesh;
  private readonly palm: Mesh;
  private readonly forearm: Mesh | null;
  private readonly palmPositions: BufferAttribute;
  private readonly grow: number;
  private readonly reach: number;
  private readonly matrix: Matrix4;
  private readonly turn: Quaternion;
  private readonly at: Vector3;
  private readonly size: Vector3;
  private readonly up: Vector3;
  private readonly along: Vector3;

  constructor(THREE: Three, { grow = 0, forearm = 0.25 }: HandOccluderOptions = {}) {
    const hide = () => new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
    this.grow = grow;
    this.reach = Math.max(0, forearm);
    this.object = new THREE.Group();
    this.object.name = 'quar-hand-occluder';

    // A cylinder of radius 1 from y -0.5 to 0.5, and a ball of radius 1: each bone and each point is one of them, scaled.
    this.bones = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 12, 1, true), hide(), BONES.length);
    this.ends = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8), hide(), ENDS.length);

    // The palm: a slab round its outline, its middle, top and bottom.
    const corners = PALM.length;
    const geometry = new THREE.BufferGeometry();
    this.palmPositions = new THREE.BufferAttribute(new Float32Array((corners + 1) * 2 * 3), 3);
    geometry.setAttribute('position', this.palmPositions);
    const index: number[] = [];
    const top = (i: number) => i;
    const bottom = (i: number) => corners + 1 + i;
    for (let i = 0; i < corners; i += 1) {
      const next = (i + 1) % corners;
      // Corner i is vertex i + 1; the middle is vertex 0.
      index.push(top(0), top(i + 1), top(next + 1));
      index.push(bottom(0), bottom(next + 1), bottom(i + 1));
      index.push(top(i + 1), bottom(i + 1), bottom(next + 1), top(i + 1), bottom(next + 1), top(next + 1));
    }
    geometry.setIndex(index);
    this.palm = new THREE.Mesh(geometry, hide());

    if (this.reach > 0) {
      const arm = new THREE.CylinderGeometry(1, 1, 1, 20, 1, false);
      this.forearm = new THREE.Mesh(arm, hide());
    } else {
      this.forearm = null;
    }

    for (const part of [this.bones, this.ends, this.palm, this.forearm]) {
      if (!part) continue;
      // Drawn before everything else, so that what is behind is hidden whatever its order.
      part.renderOrder = -1;
      part.frustumCulled = false;
      this.object.add(part);
    }
    this.object.visible = false;

    this.matrix = new THREE.Matrix4();
    this.turn = new THREE.Quaternion();
    this.at = new THREE.Vector3();
    this.size = new THREE.Vector3();
    this.up = new THREE.Vector3(0, 1, 0);
    this.along = new THREE.Vector3();
  }

  /** Put it on `hand` (hidden if it is null). */
  update(hand: Hand | null): void {
    this.object.visible = Boolean(hand);
    if (!hand) return;
    const { joints } = hand;
    const { matrix, turn, at, size, up, along } = this;
    const grow = this.grow;

    BONES.forEach(([from, to, radius], i) => {
      along.set(joints[to * 3] - joints[from * 3], joints[to * 3 + 1] - joints[from * 3 + 1], joints[to * 3 + 2] - joints[from * 3 + 2]);
      const length = along.length();
      at.set(joints[from * 3], joints[from * 3 + 1], joints[from * 3 + 2]).addScaledVector(along, 0.5);
      if (length > 1e-6) turn.setFromUnitVectors(up, along.multiplyScalar(1 / length));
      else turn.identity();
      size.set(radius + grow, Math.max(length, 1e-6), radius + grow);
      this.bones.setMatrixAt(i, matrix.compose(at, turn, size));
    });
    this.bones.instanceMatrix.needsUpdate = true;

    turn.identity();
    ENDS.forEach((radius, i) => {
      at.fromArray(joints, i * 3);
      size.setScalar(radius + grow);
      this.ends.setMatrixAt(i, matrix.compose(at, turn, size));
    });
    this.ends.instanceMatrix.needsUpdate = true;

    // The palm's slab, about the plane of its outline (out of the palm: the hand's z).
    turn.fromArray(hand.palm.rotation);
    const out = along.set(0, 0, 1).applyQuaternion(turn);
    const half = PALM_THICKNESS / 2 + grow;
    const positions = this.palmPositions.array as Float32Array;
    const middle = hand.palm.position;
    const corners = PALM.length;
    const put = (vertex: number, x: number, y: number, z: number, side: number) => {
      positions[vertex * 3] = x + out.x * half * side;
      positions[vertex * 3 + 1] = y + out.y * half * side;
      positions[vertex * 3 + 2] = z + out.z * half * side;
    };
    for (const side of [1, -1]) {
      const first = side > 0 ? 0 : corners + 1;
      put(first, middle[0], middle[1], middle[2], side);
      PALM.forEach((point, i) => put(first + i + 1, joints[point * 3], joints[point * 3 + 1], joints[point * 3 + 2], side));
    }
    this.palmPositions.needsUpdate = true;
    (this.palm.geometry as BufferGeometry).computeBoundingSphere();

    // The forearm: from the wrist back along the arm (as seen, else the hand's length), as wide as a wrist across and thinner out of the palm.
    if (this.forearm) {
      const arm = hand.forearm;
      const [across, thick] = arm?.radii ?? FOREARM_RADII;
      if (arm?.rotation) turn.fromArray(arm.rotation);
      along.set(0, -this.reach / 2, 0).applyQuaternion(turn);
      at.fromArray(arm?.position ?? hand.wrist.position).add(along);
      this.forearm.position.copy(at);
      this.forearm.quaternion.copy(turn);
      this.forearm.scale.set(across + grow, this.reach, thick + grow);
    }
  }

  dispose(): void {
    for (const part of [this.bones, this.ends, this.palm, this.forearm]) {
      if (!part) continue;
      part.geometry.dispose();
      (part.material as ThreeModule.Material).dispose();
      // (An instanced mesh has a buffer of its own for its matrices.)
      if (part === this.bones || part === this.ends) (part as InstancedMesh).dispose();
    }
  }
}
