/**
 * Draws the surfaces a session has found: each as its outline with a faint
 * fill, floors and table tops in one colour, walls in another.
 */

import type * as ThreeModule from 'three';
import type { ARSurface, Vec3 } from './types';

type Three = typeof ThreeModule;

interface Shape {
  line: ThreeModule.LineLoop<ThreeModule.BufferGeometry, ThreeModule.LineBasicMaterial>;
  face: ThreeModule.Mesh<ThreeModule.BufferGeometry, ThreeModule.MeshBasicMaterial>;
  changed: number;
  kind: 'level' | 'floor' | 'upright';
}

export interface SurfaceColours {
  /** Level surfaces that are not the floor (table tops). */
  level?: number;
  floor?: number;
  /** Walls. */
  upright?: number;
  /** How opaque the fill is, 0 to 1. */
  fill?: number;
}

/**
 * Add `group` to the scene and call `update(session.surfaces)` every few
 * frames; a surface is drawn again only when it has changed.
 *
 * Three.js is passed in (`new SurfaceOutlines(THREE)`), so that the outlines
 * are made by the same copy of it as the rest of the page's scene.
 */
export class SurfaceOutlines {
  readonly group: ThreeModule.Group;
  readonly colours: { level: number; floor: number; upright: number };
  readonly fill: number;
  /** What is drawn, by surface id. */
  readonly shapes = new Map<number, Shape>();
  /** How many surfaces were drawn at the last update. */
  count = { level: 0, upright: 0 };
  /** The surface taken for the floor at the last update, if any: its id, middle and normal (which points up). */
  floor: { id: number; centre: Vec3; normal: Vec3 } | null = null;

  constructor(private readonly THREE: Three, { level = 0x7ee0a8, floor = 0x4dd68c, upright = 0xffb84d, fill = 0.14 }: SurfaceColours = {}) {
    this.group = new THREE.Group();
    this.colours = { level, floor, upright };
    this.fill = fill;
  }

  update(surfaces: readonly ARSurface[]): void {
    const { THREE } = this;
    const seen = new Set<number>();
    this.count = { level: 0, upright: 0 };
    this.floor = null;
    for (const surface of surfaces) {
      seen.add(surface.id);
      this.count[surface.upright ? 'upright' : 'level'] += 1;
      if (surface.floor) this.floor = { id: surface.id, centre: [...surface.centre], normal: [...surface.normal] };
      const kind = surface.upright ? 'upright' : surface.floor ? 'floor' : 'level';
      let shape = this.shapes.get(surface.id);
      if (shape && shape.changed === surface.changed && shape.kind === kind) continue;
      if (!shape) {
        const line = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: this.colours[kind] }));
        const face = new THREE.Mesh(
          new THREE.BufferGeometry(),
          new THREE.MeshBasicMaterial({ color: this.colours[kind], transparent: true, opacity: this.fill, side: THREE.DoubleSide, depthWrite: false })
        );
        // Their bounds change as the surface grows.
        line.frustumCulled = false;
        face.frustumCulled = false;
        shape = { line, face, changed: -1, kind };
        this.shapes.set(surface.id, shape);
        this.group.add(face, line);
      }
      const corners = new Float32Array(surface.outline);
      // An outline runs round its surface without turning back on itself,
      // so a fan of triangles from its first corner fills it.
      const position = new THREE.BufferAttribute(corners, 3);
      const fan: number[] = [];
      for (let corner = 1; corner + 1 < corners.length / 3; corner += 1) fan.push(0, corner, corner + 1);
      shape.line.geometry.setAttribute('position', position);
      shape.face.geometry.setAttribute('position', position);
      shape.face.geometry.setIndex(fan);
      shape.line.material.color.setHex(this.colours[kind]);
      shape.face.material.color.setHex(this.colours[kind]);
      shape.changed = surface.changed;
      shape.kind = kind;
    }
    for (const [id, shape] of this.shapes) {
      if (!seen.has(id)) this.remove(id, shape);
    }
  }

  /** Forget what was drawn: the world has started afresh. */
  clear(): void {
    for (const [id, shape] of this.shapes) this.remove(id, shape);
    this.count = { level: 0, upright: 0 };
    this.floor = null;
  }

  private remove(id: number, shape: Shape): void {
    for (const part of [shape.line, shape.face]) {
      this.group.remove(part);
      part.geometry.dispose();
      part.material.dispose();
    }
    this.shapes.delete(id);
  }
}
