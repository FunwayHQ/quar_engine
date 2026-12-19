/**
 * The room's real things drawn into the depth alone, so that a real wall,
 * a real couch or a real table hides what the page has placed behind it: on
 * a headset whose browser reports the room's meshes (`ARSession.meshes()`,
 * a Meta Quest with its room set up). The room's own mesh where there is
 * one, else the boxes of its furniture and the surfaces found.
 *
 * Only on a headset, or where the browser reports the room's meshes: a
 * phone's AR finds planes that reach past the real table or wall, and
 * would hide things that are in plain view.
 *
 * Every corner is drawn a little further from the eye than it is (`push`,
 * 4 cm unless given), so that what stands on a real surface, or hangs on a
 * real wall, is not cut by the surface itself where the room's mesh is a
 * little out.
 */

import type * as ThreeModule from 'three';
import type { ARCapabilities, ARMesh, ARSurface } from './types';

type Three = typeof ThreeModule;

/** What the occluder follows: an `ARSession`, as far as it is used here. */
export interface RoomSource {
  meshes(): ARMesh[];
  readonly surfaces: ARSurface[];
  readonly running: boolean;
  readonly can: Pick<ARCapabilities, 'meshes' | 'worldSpace'>;
}

export interface RoomOccluderOptions {
  /** How much further from the eye each corner is drawn, in the session's units (0.04). */
  push?: number;
  /**
   * What hides: the room's own mesh where there is one, else its furniture's
   * boxes and its surfaces ('room', the default); the furniture's boxes and
   * the surfaces alone ('boxes'); nothing ('none').
   */
  from?: 'room' | 'boxes' | 'none';
}

/** Drawn before everything else. */
export const ROOM_OCCLUDER_ORDER = -100000;

const VERTEX = /* glsl */ `
uniform float push;
void main() {
  vec4 seen = modelViewMatrix * vec4(position, 1.0);
  float d = length(seen.xyz);
  seen.xyz *= (d + push) / max(d, 1e-4);
  gl_Position = projectionMatrix * seen;
}
`;

const FRAGMENT = /* glsl */ `
void main() {
  gl_FragColor = vec4(0.0);
}
`;

interface Drawn {
  mesh: ThreeModule.Mesh;
  changed: number;
}

/**
 * Add `object` to the scene (at its origin, unturned) and call
 * `update(session)` in every frame, from `onFrame`. Three.js is passed in
 * (`new RoomOccluder(THREE)`), so that it is made by the page's copy.
 */
export class RoomOccluder {
  readonly object: ThreeModule.Group;
  /** Whether it hides anything: off, it draws nothing. */
  enabled = true;
  private readonly THREE: Three;
  private readonly material: ThreeModule.ShaderMaterial;
  private readonly drawn = new Map<string, Drawn>();
  private readonly from: 'room' | 'boxes' | 'none';

  constructor(THREE: Three, { push = 0.04, from = 'room' }: RoomOccluderOptions = {}) {
    this.THREE = THREE;
    this.from = from;
    this.material = new THREE.ShaderMaterial({
      uniforms: { push: { value: push } },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      colorWrite: false,
      depthWrite: true,
      depthTest: true,
      side: THREE.DoubleSide,
    });
    this.object = new THREE.Group();
    this.object.name = 'quar-room-occluder';
    this.object.renderOrder = ROOM_OCCLUDER_ORDER;
  }

  /** How much further from the eye each corner is drawn. */
  get push(): number {
    return this.material.uniforms.push.value as number;
  }

  set push(metres: number) {
    this.material.uniforms.push.value = metres;
  }

  /** How many pieces of the room it draws now. */
  get pieces(): number {
    let shown = 0;
    for (const { mesh } of this.drawn.values()) if (mesh.visible) shown += 1;
    return shown;
  }

  /** Follow the room as the session reports it. */
  update(session: RoomSource): void {
    const on = this.enabled && this.from !== 'none' && session.running && (session.can.worldSpace || session.can.meshes);
    this.object.visible = on;
    if (!on) return;
    const meshes = session.meshes();
    const rooms = meshes.filter((mesh) => mesh.room);
    const useRoom = this.from === 'room' && rooms.length > 0;
    const seen = new Set<string>();
    for (const mesh of useRoom ? rooms : meshes.filter((m) => !m.room)) {
      const key = `mesh:${mesh.id}`;
      seen.add(key);
      this.meshPiece(key, mesh);
    }
    if (!useRoom) {
      for (const surface of session.surfaces) {
        const key = `surface:${surface.id}`;
        seen.add(key);
        this.surfacePiece(key, surface);
      }
    }
    for (const [key, { mesh }] of this.drawn) {
      if (seen.has(key)) continue;
      mesh.removeFromParent();
      mesh.geometry.dispose();
      this.drawn.delete(key);
    }
  }

  private piece(key: string, changed: number, make: () => ThreeModule.BufferGeometry): ThreeModule.Mesh {
    const THREE = this.THREE;
    let drawn = this.drawn.get(key);
    if (drawn && drawn.changed === changed) return drawn.mesh;
    const geometry = make();
    if (drawn) {
      drawn.mesh.geometry.dispose();
      drawn.mesh.geometry = geometry;
      drawn.changed = changed;
      return drawn.mesh;
    }
    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.name = 'quar-room-occluder-piece';
    mesh.renderOrder = ROOM_OCCLUDER_ORDER;
    mesh.frustumCulled = false;
    // Not something a page's ray should meet.
    mesh.raycast = () => undefined;
    this.object.add(mesh);
    drawn = { mesh, changed };
    this.drawn.set(key, drawn);
    return mesh;
  }

  private meshPiece(key: string, source: ARMesh): void {
    const THREE = this.THREE;
    const mesh = this.piece(key, source.changed, () => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(source.vertices), 3));
      geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(source.indices), 1));
      return geometry;
    });
    mesh.position.set(source.position[0], source.position[1], source.position[2]);
    mesh.quaternion.set(source.rotation[0], source.rotation[1], source.rotation[2], source.rotation[3]);
  }

  private surfacePiece(key: string, surface: ARSurface): void {
    const THREE = this.THREE;
    this.piece(key, surface.changed, () => {
      // A fan from the middle: an outline found is convex enough for it.
      const corners = Math.floor(surface.outline.length / 3);
      const positions = new Float32Array(3 * (corners + 1));
      positions.set(surface.centre, 0);
      positions.set(surface.outline.slice(0, 3 * corners), 3);
      const indices: number[] = [];
      for (let i = 0; i < corners; i += 1) indices.push(0, 1 + i, 1 + ((i + 1) % corners));
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setIndex(indices);
      return geometry;
    });
  }

  dispose(): void {
    this.object.removeFromParent();
    for (const { mesh } of this.drawn.values()) mesh.geometry.dispose();
    this.drawn.clear();
    this.material.dispose();
  }
}
