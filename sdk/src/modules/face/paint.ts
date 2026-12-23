/**
 * What a page draws a face with: the face's own mesh, to paint (make-up, a
 * mask), and what hides the parts of things that are behind the head (the
 * arms of a pair of glasses, the back of a hat's brim).
 *
 * Three.js is passed in (`new FaceMesh(THREE)`), so that these are made by
 * the page's own copy of it; the module imports none.
 */

import type * as ThreeModule from 'three';
import type { BufferAttribute, BufferGeometry, Group, Material, Mesh } from 'three';
import { CANONICAL_UVS, EYE_TRIANGLES, FACE_POINTS, FACE_TRIANGLES, MOUTH_TRIANGLES } from './canonical';
import type { Face } from './types';

type Three = typeof ThreeModule;

export interface FaceMeshOptions {
  /**
   * What it is drawn with. Its map is laid on the face by MediaPipe's own
   * texture layout (the mean face's texture coordinates: the forehead at the
   * top of the picture, the chin at the bottom, the face's right on the
   * left, as a face looking out of the picture has it). A plain white
   * `MeshBasicMaterial` unless given.
   */
  material?: Material;
  /** Whether the eyes are covered over (false unless given: the real eyes show through). */
  closeEyes?: boolean;
  /** Whether the mouth is covered over (false unless given: the real mouth shows through). */
  closeMouth?: boolean;
  /** How far it stands out from the face, in metres (0 unless given): a mask a few millimetres off the skin. */
  lift?: number;
}

/**
 * The face's own surface: 468 points and the triangles between them, moved
 * with the face in every frame (`update`), so that whatever is painted on it
 * stays on the skin as the face talks, smiles and frowns. Add `object` to
 * the scene itself, and call `update(session.face())` from `onFrame`; it is
 * hidden while there is no face.
 */
export class FaceMesh {
  readonly object: Mesh;
  private readonly geometry: BufferGeometry;
  private readonly positions: BufferAttribute;
  private readonly lift: number;
  /** The points it was last laid on: a face followed between two camera frames has the same ones. */
  private laidOn: Float32Array | null = null;
  /** The material, where it is the mesh's own. */
  private readonly own: Material | null;

  constructor(THREE: Three, { material, closeEyes = false, closeMouth = false, lift = 0 }: FaceMeshOptions = {}) {
    const geometry = new THREE.BufferGeometry();
    const positions = new THREE.BufferAttribute(new Float32Array(FACE_POINTS * 3), 3);
    positions.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', positions);
    // Three.js reads a picture from its bottom row up: v turned over.
    const uvs = new Float32Array(FACE_POINTS * 2);
    for (let i = 0; i < FACE_POINTS; i += 1) {
      uvs[i * 2] = CANONICAL_UVS[i * 2];
      uvs[i * 2 + 1] = 1 - CANONICAL_UVS[i * 2 + 1];
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geometry.setIndex([...FACE_TRIANGLES, ...(closeEyes ? EYE_TRIANGLES : []), ...(closeMouth ? MOUTH_TRIANGLES : [])]);
    this.geometry = geometry;
    this.positions = positions;
    this.lift = lift;
    this.own = material ? null : new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.object = new THREE.Mesh(geometry, material ?? (this.own as Material));
    // It moves every frame: its bounds are never known in advance.
    this.object.frustumCulled = false;
    this.object.visible = false;
  }

  /** Lay the mesh on `face` (hidden if it is null). */
  update(face: Face | null): void {
    if (!face) {
      this.object.visible = false;
      return;
    }
    if (this.laidOn === face.points) {
      this.object.visible = true;
      return;
    }
    this.laidOn = face.points;
    const array = this.positions.array as Float32Array;
    array.set(face.points.subarray(0, FACE_POINTS * 3));
    this.positions.needsUpdate = true;
    this.geometry.computeVertexNormals();
    if (this.lift) {
      const normals = this.geometry.getAttribute('normal').array as Float32Array;
      for (let i = 0; i < array.length; i += 1) array[i] += normals[i] * this.lift;
    }
    this.object.visible = true;
  }

  dispose(): void {
    this.geometry.dispose();
    this.own?.dispose();
  }
}

/**
 * The rest of an average head, as far as it hides things: an ellipsoid in
 * the face's own axes, in metres, 15 cm wide, its top 12.5 cm above the
 * face's origin and its back 12.5 cm behind it, kept at least 4.8 mm behind
 * every point of MediaPipe's mean face (which hides what is in front).
 */
export const HEAD_SHAPE = {
  centre: [0, 0.02, -0.045] as const,
  radii: [0.074, 0.105, 0.08] as const,
};

export interface FaceOccluderOptions {
  /** Whether the face's own surface hides what is behind it (true unless given). */
  face?: boolean;
  /** Whether the rest of the head does (true unless given): an ellipsoid the size of an average head. */
  head?: boolean;
}

/**
 * What hides the parts of things that are behind the head: the face's own
 * surface, and an ellipsoid the size of an average head, drawn into the
 * depth only (nothing of them is seen) and before everything else. Add
 * `object` to the scene itself, and call `update(session.face())` from
 * `onFrame`.
 */
export class FaceOccluder {
  readonly object: Group;
  private readonly surface: FaceMesh | null;
  private readonly head: Mesh | null;

  constructor(THREE: Three, { face = true, head = true }: FaceOccluderOptions = {}) {
    const hide = () => new THREE.MeshBasicMaterial({ colorWrite: false });
    this.object = new THREE.Group();
    this.surface = face ? new FaceMesh(THREE, { material: hide(), closeEyes: true, closeMouth: true }) : null;
    if (this.surface) {
      this.surface.object.renderOrder = -1;
      this.object.add(this.surface.object);
    }
    if (head) {
      const geometry = new THREE.SphereGeometry(1, 32, 24);
      geometry.scale(HEAD_SHAPE.radii[0], HEAD_SHAPE.radii[1], HEAD_SHAPE.radii[2]);
      geometry.translate(HEAD_SHAPE.centre[0], HEAD_SHAPE.centre[1], HEAD_SHAPE.centre[2]);
      this.head = new THREE.Mesh(geometry, hide());
      this.head.renderOrder = -1;
      this.head.visible = false;
      this.object.add(this.head);
    } else {
      this.head = null;
    }
  }

  /** Put it on `face` (hidden if it is null). */
  update(face: Face | null): void {
    this.surface?.update(face);
    if (this.head) {
      this.head.visible = Boolean(face);
      if (face) {
        this.head.position.fromArray(face.position);
        this.head.quaternion.fromArray(face.rotation);
      }
    }
  }

  dispose(): void {
    this.surface?.dispose();
    this.head?.geometry.dispose();
    for (const part of [this.surface?.object, this.head]) if (part) (part.material as Material).dispose();
  }
}
