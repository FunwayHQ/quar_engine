/**
 * Glasswell: a game of falling blocks in a glass well on your table, written
 * with React and React Three Fiber on QUAR's React layer
 * (`quar-engine/react`). The well stands where the outline lands on level
 * ground, at its real size (20 cm square, 40 cm tall) where the session's
 * sizes are known; pieces of three and four cubes come in above its rim,
 * and a layer that fills is cleared.
 *
 * The controls go by how the person sees the well, wherever they stand: a
 * drag slides the piece along the well's side nearest the drag as seen, a
 * tap or a twist of two fingers turns it, a swipe down drops it; buttons do
 * all of it too, and tip it about the two level sides, named as the view
 * sees them. The game waits while the page is hidden or the tracking has
 * lost the well.
 *
 * The rules are in glasswell-game.ts, the sounds in glasswell-sounds.ts.
 * The page (site/demos/glasswell.html) wires the site's own chrome (the
 * start screen, the readout, the hint, photos) to what this makes.
 */

import { StrictMode, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { Canvas, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { isTap, isThePages, takeEvent, turnBetween, type ARHit, type ARSession } from 'quar-engine';
import { AR, Held, Panel as HeadsetPanel, Pointer, Reticle, RoomOccluder, createAR, useAR, useARFrame, useARStore, type AROptions, type ARStore } from 'quar-engine/react';
import {
  CELL, CLEAR_S, DEEP, Game, KINDS, KIND_NAMES, ROOM, TALL, WIDE,
  type Axis, type Cell, type GameEvent, type GameState, type KindName,
} from './glasswell-game';
import { GlassSounds } from './glasswell-sounds';

/** On a headset, these of the page's elements are drawn on a panel in the view (`<Panel>`). */
const PANEL_FROM = '.hint, .readout-values, .actions, [data-xr-panel]';

export { Game, KINDS, KIND_NAMES, CELL, WIDE, DEEP, TALL } from './glasswell-game';

/** How far off a well looks its real size where sizes are not known yet: a table at arm's length. */
const VIEW_DISTANCE = 0.75;
/** The base the glass stands on, in cells: a little wider than the well, and its height. */
const BASE_MARGIN = 0.35;
const BASE_HEIGHT = 0.3;
/** Each layer's colour, from the bottom up: violet to amber, so that how high a cube lies reads at a glance. */
export const LAYER_COLOURS = ['#5a3fd8', '#7745df', '#9550d9', '#b05bcd', '#c867b7', '#dd769c', '#ef8f7f', '#ffb44f'];
/** The falling piece: the brackets' near white, lit from within. */
const PIECE_COLOUR = '#eef0ff';
/** A drag must pass this many pixels along a side as seen for a cell's move, however small the well looks. */
const LEAST_STEP_PX = 26;
/** ... and no more than this, however large. */
const MOST_STEP_PX = 70;
/** A twist of two fingers turns the piece once for each this many radians. */
const TWIST_STEP = (35 * Math.PI) / 180;
/** A swipe down drops: this share of the view's height or more, faster than this many view heights a second over its last tenth of a second. */
const SWIPE_SHARE = 0.08;
const SWIPE_SPEED = 0.9;
/** Seconds the tracking must have had the well again before the game goes on by itself. */
const BACK_FOR_S = 0.6;

/** Whether the person has asked for less motion. */
function lessMotion(): boolean {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** A layer's colour; above the rim, the top one's. */
export function layerColour(y: number): string {
  return LAYER_COLOURS[Math.max(0, Math.min(LAYER_COLOURS.length - 1, y))];
}

/**
 * A cube with rounded edges, `radius` of its unit side: a box of odd
 * segments whose outer ones are bent round its corners (the way Three.js's
 * RoundedBoxGeometry makes one).
 */
export function roundedCube(radius = 0.12, segments = 2): THREE.BufferGeometry {
  const parts = segments * 2 + 1;
  const geometry = new THREE.BoxGeometry(1, 1, 1, parts, parts, parts).toNonIndexed();
  const position = geometry.attributes.position as THREE.BufferAttribute;
  const normal = geometry.attributes.normal as THREE.BufferAttribute;
  const half = 0.5 / parts;
  const inner = 0.5 - radius;
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i);
    n.set(p.x - Math.sign(p.x) * half, p.y - Math.sign(p.y) * half, p.z - Math.sign(p.z) * half).normalize();
    position.setXYZ(i, inner * Math.sign(p.x) + n.x * radius, inner * Math.sign(p.y) + n.y * radius, inner * Math.sign(p.z) + n.z * radius);
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  return geometry;
}

const CUBE = roundedCube(0.14, 2);
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const CUBE_EDGES = new THREE.EdgesGeometry(UNIT_BOX);
/** The most cubes the well can hold. */
const MOST_CUBES = WIDE * DEEP * (TALL + ROOM);

/** Where a cell's middle is, in the well's own units (cells), its floor's middle at the origin. */
export function cellMiddle([x, y, z]: Cell | [number, number, number], into = new THREE.Vector3()): THREE.Vector3 {
  return into.set(x - WIDE / 2 + 0.5, y + 0.5, z - DEEP / 2 + 0.5);
}

/** A light that adds to the picture under the canvas and leaves its alpha alone (an additive blend would darken the camera's picture there). */
function glowMaterial(colour: string, opacity = 1): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: new THREE.Color(colour).multiplyScalar(opacity),
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  });
}

// ------------------------------------------------------------ placing

/** How many times its real size the well is drawn where the outline lands: real size where sizes are known, else as large as one would look at that distance. */
export function wellScale(hit: ARHit, session: ARSession): number {
  if (session.scaleFrom !== 'scene') return 1;
  return Math.min(3, Math.max(0.3, hit.distance / VIEW_DISTANCE));
}

/** How the well faces the phone where it is put down: a side squarely towards the camera, seen from above (the bottom of the screen where it looks straight down). */
export function facingThePhone(at: ArrayLike<number>, camera: THREE.Camera): number {
  camera.updateMatrixWorld();
  const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
  let dx = eye.x - at[0];
  let dz = eye.z - at[2];
  if (Math.hypot(dx, dz) < 0.05) {
    const down = new THREE.Vector3(0, -1, 0).transformDirection(camera.matrixWorld);
    dx = down.x;
    dz = down.z;
  }
  return Math.atan2(dx, dz);
}

export interface Placed {
  position: [number, number, number];
  /** The turn about up, radians. */
  yaw: number;
  /** How many times its real size, as guessed where it was put down (1 where sizes were known). */
  guess: number;
}

// ------------------------------------------------------------ the view's own directions

/**
 * The well's sides as the view has them now: which of its level axes (and
 * which way along it) is the view's right, and which is away from the
 * person (up the screen), each as a cell step; and the axes a tip turns
 * about so that the piece's top goes away, or to the right.
 */
export interface ViewSides {
  right: [number, number];
  away: [number, number];
  tipAway: { axis: Axis; dir: 1 | -1 };
  tipRight: { axis: Axis; dir: 1 | -1 };
}

/** The well axis (x or z) nearest a level direction in the well's own axes, and which way along it. */
function nearestSide(v: THREE.Vector3): [number, number] {
  return Math.abs(v.x) >= Math.abs(v.z) ? [Math.sign(v.x) || 1, 0] : [0, Math.sign(v.z) || 1];
}

export function viewSides(well: THREE.Object3D, camera: THREE.Camera): ViewSides {
  camera.updateMatrixWorld();
  well.updateWorldMatrix(true, false);
  const into = new THREE.Quaternion().setFromRotationMatrix(well.matrixWorld).invert();
  const local = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).transformDirection(camera.matrixWorld).applyQuaternion(into);
  const right = local(1, 0, 0).setY(0);
  // Up the screen, laid level: ahead where the camera looks level, the top of the screen where it looks straight down.
  const away = local(0, 0, -1).add(local(0, 1, 0)).setY(0);
  const r = nearestSide(right);
  const a = nearestSide(away);
  // A quarter turn about u takes up to u x up: for the top to go towards d, u = up x d.
  const about = (d: [number, number]): { axis: Axis; dir: 1 | -1 } => {
    const u = new THREE.Vector3(0, 1, 0).cross(new THREE.Vector3(d[0], 0, d[1]));
    return Math.abs(u.x) > Math.abs(u.z) ? { axis: 'x', dir: u.x > 0 ? 1 : -1 } : { axis: 'z', dir: u.z > 0 ? 1 : -1 };
  };
  return { right: r, away: a, tipAway: about(a), tipRight: about(r) };
}

// ------------------------------------------------------------ the scene

/** The room the glass and the cubes reflect: Three.js's soft room, made once (and again after a lost context). */
function SoftRoom() {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  useEffect(() => {
    let made: THREE.Texture | null = null;
    const make = () => {
      const pmrem = new THREE.PMREMGenerator(gl);
      made?.dispose();
      made = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();
      scene.environment = made;
      scene.environmentIntensity = 0.9;
    };
    make();
    gl.domElement.addEventListener('webglcontextrestored', make);
    return () => {
      gl.domElement.removeEventListener('webglcontextrestored', make);
      if (scene.environment === made) scene.environment = null;
      made?.dispose();
    };
  }, [gl, scene]);
  return null;
}

/** The glass well, its base and its marks, in cells. */
function Glass() {
  const parts = useMemo(() => {
    const glass = new THREE.MeshPhysicalMaterial({
      color: '#dfe5ff',
      roughness: 0.04,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
      transparent: true,
      opacity: 0.13,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const walls: Array<{ size: [number, number]; at: [number, number, number]; turn: number }> = [
      { size: [WIDE, TALL], at: [0, TALL / 2, DEEP / 2], turn: 0 },
      { size: [WIDE, TALL], at: [0, TALL / 2, -DEEP / 2], turn: Math.PI },
      { size: [DEEP, TALL], at: [WIDE / 2, TALL / 2, 0], turn: Math.PI / 2 },
      { size: [DEEP, TALL], at: [-WIDE / 2, TALL / 2, 0], turn: -Math.PI / 2 },
    ];
    // A mark etched round the glass at every layer, stronger every second one.
    const marks: number[] = [];
    const strong: number[] = [];
    for (let y = 1; y < TALL; y++) {
      const ring = y % 2 === 0 ? strong : marks;
      const w = WIDE / 2 + 0.012;
      const d = DEEP / 2 + 0.012;
      const corners = [[-w, -d], [w, -d], [w, d], [-w, d]];
      for (let i = 0; i < 4; i++) {
        const [ax, az] = corners[i];
        const [bx, bz] = corners[(i + 1) % 4];
        ring.push(ax, y, az, bx, y, bz);
      }
    }
    const lines = (points: number[]) => new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    // The floor's grid.
    const grid: number[] = [];
    for (let x = 0; x <= WIDE; x++) grid.push(x - WIDE / 2, 0.01, -DEEP / 2, x - WIDE / 2, 0.01, DEEP / 2);
    for (let z = 0; z <= DEEP; z++) grid.push(-WIDE / 2, 0.01, z - DEEP / 2, WIDE / 2, 0.01, z - DEEP / 2);
    const metal = new THREE.MeshStandardMaterial({ color: '#d7d9ea', metalness: 0.92, roughness: 0.28 });
    const lacquer = new THREE.MeshPhysicalMaterial({ color: '#1d1433', roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08 });
    return {
      glass,
      walls,
      marks: lines(marks),
      strong: lines(strong),
      grid: lines(grid),
      metal,
      lacquer,
      wall: new THREE.PlaneGeometry(1, 1),
    };
  }, []);
  const posts: Array<[number, number]> = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  return (
    <group>
      {/* The base, lacquered night violet, with a soft shade under it. */}
      <mesh geometry={UNIT_BOX} material={parts.lacquer} position={[0, -BASE_HEIGHT / 2, 0]} scale={[WIDE + 2 * BASE_MARGIN, BASE_HEIGHT, DEEP + 2 * BASE_MARGIN]} castShadow receiveShadow />
      <lineSegments geometry={parts.grid}>
        <lineBasicMaterial color="#cdb2f5" transparent opacity={0.35} toneMapped={false} />
      </lineSegments>
      {/* Brushed metal at the glass's corners and round its rim. */}
      {posts.map(([sx, sz]) => (
        <mesh key={`${sx}${sz}`} geometry={UNIT_BOX} material={parts.metal} position={[(sx * WIDE) / 2, TALL / 2, (sz * DEEP) / 2]} scale={[0.07, TALL, 0.07]} castShadow />
      ))}
      {[0, 1, 2, 3].map((i) => {
        const along = i % 2 === 0;
        const side = i < 2 ? 1 : -1;
        return (
          <mesh
            key={i}
            geometry={UNIT_BOX}
            material={parts.metal}
            position={along ? [0, TALL, (side * DEEP) / 2] : [(side * WIDE) / 2, TALL, 0]}
            scale={along ? [WIDE + 0.07, 0.07, 0.07] : [0.07, 0.07, DEEP + 0.07]}
          />
        );
      })}
      <lineSegments geometry={parts.marks} renderOrder={3}>
        <lineBasicMaterial color="#cdb2f5" transparent opacity={0.3} depthWrite={false} toneMapped={false} />
      </lineSegments>
      <lineSegments geometry={parts.strong} renderOrder={3}>
        <lineBasicMaterial color="#eef0ff" transparent opacity={0.5} depthWrite={false} toneMapped={false} />
      </lineSegments>
      {parts.walls.map((w, i) => (
        <mesh key={i} geometry={parts.wall} material={parts.glass} position={w.at} rotation-y={w.turn} scale={[w.size[0], w.size[1], 1]} renderOrder={4} />
      ))}
    </group>
  );
}

/** Things that happen for a moment: a drop's trail, a cleared layer's flash. */
interface Effects {
  trails: Array<{ cells: Cell[]; fell: number; at: number }>;
  rings: Array<{ y: number; at: number }>;
  /** When the layers being cleared began to go, and which; for the cubes above to come down after. */
  cleared: { layers: number[]; at: number } | null;
}

/** The cubes: those settled in the well (by their layer's colour), those of a layer being cleared, the falling piece, where it would land, and the effects. */
function Cubes({ game, effects }: { game: Game; effects: Effects }) {
  const settled = useRef<THREE.InstancedMesh>(null);
  const bursting = useRef<THREE.InstancedMesh>(null);
  const falling = useRef<THREE.InstancedMesh>(null);
  const ghost = useRef<THREE.InstancedMesh>(null);
  const ghostLines = useRef<THREE.LineSegments>(null);
  const trails = useRef<THREE.InstancedMesh>(null);
  const rings = useRef<THREE.InstancedMesh>(null);
  const shown = useRef({ middle: [0, 0, 0] as Cell, piece: 0, offset: new THREE.Vector3() });

  const made = useMemo(() => {
    const cube = new THREE.MeshPhysicalMaterial({ roughness: 0.26, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.1 });
    const lit = new THREE.MeshPhysicalMaterial({
      color: PIECE_COLOUR,
      emissive: '#b08cf0',
      emissiveIntensity: 0.32,
      roughness: 0.2,
      clearcoat: 1,
      clearcoatRoughness: 0.06,
    });
    const burst = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false });
    const ghostFill = new THREE.MeshBasicMaterial({ color: '#cdb2f5', transparent: true, opacity: 0.16, depthWrite: false, toneMapped: false });
    const ghostEdges = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(4 * 24 * 3), 3));
    const trail = glowMaterial('#cdb2f5', 0.55);
    const ring = glowMaterial('#ffd79a', 0.9);
    // A square ring just outside the glass: a ring of four sides turned to square.
    const ringShape = new THREE.RingGeometry(Math.SQRT2 * (WIDE / 2 + 0.15), Math.SQRT2 * (WIDE / 2 + 0.5), 4, 1, Math.PI / 4).rotateX(-Math.PI / 2);
    return { cube, lit, burst, ghostFill, ghostEdges, trail, ring, ringShape };
  }, []);

  useEffect(() => {
    // Instance colours exist from the start, so that the shaders are made with them.
    const white = new THREE.Color('#ffffff');
    for (const mesh of [settled.current, bursting.current]) {
      if (!mesh) continue;
      for (let i = 0; i < MOST_CUBES; i++) mesh.setColorAt(i, white);
      mesh.count = 0;
    }
    if (falling.current) falling.current.count = 0;
    if (ghost.current) ghost.current.count = 0;
  }, []);

  const m = useMemo(() => ({ matrix: new THREE.Matrix4(), at: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(), colour: new THREE.Color() }), []);

  useARFrame((frame) => {
    const now = performance.now();
    const still = lessMotion();
    const { matrix, at, q, s, colour } = m;

    // The cubes above a cleared layer come down into its place.
    const cleared = effects.cleared;
    const comeDown = (y: number): number => {
      if (!cleared || game.clearing) return 0;
      const since = (now - cleared.at) / 1000;
      const left = still ? 0 : 1 - Math.min(1, since / 0.2);
      if (left <= 0) return 0;
      const sorted = [...cleared.layers].sort((a, b) => a - b);
      let below = 0;
      sorted.forEach((layer, i) => {
        if (layer - i <= y) below += 1;
      });
      return below * left * left;
    };

    // Settled cubes, and a layer being cleared.
    const clearing = game.clearing;
    const share = clearing ? Math.min(1, clearing.t / CLEAR_S) : 0;
    let n = 0;
    let b = 0;
    const settledMesh = settled.current;
    const burstMesh = bursting.current;
    if (settledMesh && burstMesh) {
      for (let y = 0; y < TALL + ROOM; y++) {
        const goes = clearing?.layers.includes(y) ?? false;
        for (let z = 0; z < DEEP; z++) {
          for (let x = 0; x < WIDE; x++) {
            if (!game.cell(x, y, z)) continue;
            cellMiddle([x, y, z], at);
            if (goes) {
              // Lit white, then swelling and fading.
              const swell = still ? 1 : 1 + 0.35 * Math.max(0, (share - 0.25) / 0.75);
              matrix.compose(at, q.identity(), s.setScalar(0.9 * swell));
              burstMesh.setMatrixAt(b, matrix);
              colour.set(layerColour(y)).lerp(new THREE.Color('#ffffff'), Math.min(1, share * 4));
              burstMesh.setColorAt(b, colour);
              b += 1;
            } else {
              at.y += comeDown(y);
              matrix.compose(at, q.identity(), s.setScalar(0.94));
              settledMesh.setMatrixAt(n, matrix);
              settledMesh.setColorAt(n, colour.set(layerColour(y)));
              n += 1;
            }
          }
        }
      }
      settledMesh.count = n;
      settledMesh.instanceMatrix.needsUpdate = true;
      if (settledMesh.instanceColor) settledMesh.instanceColor.needsUpdate = true;
      burstMesh.count = b;
      burstMesh.instanceMatrix.needsUpdate = true;
      if (burstMesh.instanceColor) burstMesh.instanceColor.needsUpdate = true;
      (burstMesh.material as THREE.MeshBasicMaterial).opacity = 1 - Math.max(0, (share - 0.3) / 0.7);
    }

    // The falling piece, sliding the last of each step it takes.
    const piece = game.piece;
    const fallingMesh = falling.current;
    const view = shown.current;
    const pieces = game.getState().pieces;
    if (fallingMesh) {
      if (piece) {
        if (view.piece !== pieces) {
          view.piece = pieces;
          view.offset.set(0, still ? 0 : 0.6, 0);
        } else {
          view.offset.x += (view.middle[0] - piece.middle[0]) / 2;
          view.offset.y += (view.middle[1] - piece.middle[1]) / 2;
          view.offset.z += (view.middle[2] - piece.middle[2]) / 2;
        }
        view.middle = [...piece.middle] as Cell;
        view.offset.multiplyScalar(still ? 0 : Math.exp(-frame.delta / 0.05));
        piece.cells.forEach((c, i) => {
          cellMiddle(c, at).add(view.offset);
          matrix.compose(at, q.identity(), s.setScalar(0.94));
          fallingMesh.setMatrixAt(i, matrix);
        });
        fallingMesh.count = piece.cells.length;
      } else {
        fallingMesh.count = 0;
      }
      fallingMesh.instanceMatrix.needsUpdate = true;
    }

    // Where it would land: faint cubes and their edges.
    const ghostMesh = ghost.current;
    const edges = ghostLines.current;
    if (ghostMesh && edges) {
      const fall = piece ? game.landing() : 0;
      const shownGhost = piece !== null && fall > 0;
      const positions = made.ghostEdges.attributes.position as THREE.BufferAttribute;
      const edge = CUBE_EDGES.attributes.position as THREE.BufferAttribute;
      let e = 0;
      if (shownGhost && piece) {
        piece.cells.forEach((c, i) => {
          cellMiddle([c[0], c[1] - fall, c[2]], at);
          matrix.compose(at, q.identity(), s.setScalar(0.96));
          ghostMesh.setMatrixAt(i, matrix);
          for (let k = 0; k < edge.count; k++) {
            positions.setXYZ(e++, at.x + edge.getX(k) * 0.96, at.y + edge.getY(k) * 0.96, at.z + edge.getZ(k) * 0.96);
          }
        });
      }
      ghostMesh.count = shownGhost && piece ? piece.cells.length : 0;
      ghostMesh.instanceMatrix.needsUpdate = true;
      made.ghostEdges.setDrawRange(0, e);
      positions.needsUpdate = true;
      edges.visible = e > 0;
    }

    // A drop's trail: a column of light from where it was to where it lands, fading in a fifth of a second.
    const trailMesh = trails.current;
    if (trailMesh) {
      effects.trails = effects.trails.filter((t) => now - t.at < 220);
      let k = 0;
      for (const t of effects.trails) {
        const fade = 1 - (now - t.at) / 220;
        for (const c of t.cells) {
          cellMiddle(c, at);
          at.y += t.fell / 2;
          matrix.compose(at, q.identity(), s.set(0.7 * fade + 0.1, t.fell + 1, 0.7 * fade + 0.1));
          trailMesh.setMatrixAt(k++, matrix);
        }
      }
      trailMesh.count = still ? 0 : k;
      trailMesh.instanceMatrix.needsUpdate = true;
    }

    // A cleared layer's ring of light, spreading out from the glass.
    const ringMesh = rings.current;
    if (ringMesh) {
      effects.rings = effects.rings.filter((r) => now - r.at < 700);
      let k = 0;
      for (const r of effects.rings) {
        const t = (now - r.at) / 700;
        matrix.compose(at.set(0, r.y + 0.5, 0), q.identity(), s.set(1 + 0.9 * t, 1, 1 + 0.9 * t));
        ringMesh.setMatrixAt(k++, matrix);
      }
      ringMesh.count = still ? 0 : k;
      ringMesh.instanceMatrix.needsUpdate = true;
      const newest = effects.rings.length ? (now - effects.rings[effects.rings.length - 1].at) / 700 : 1;
      (ringMesh.material as THREE.MeshBasicMaterial).color.set('#ffd79a').multiplyScalar(0.9 * (1 - newest));
    }
  });

  return (
    <>
      <instancedMesh ref={settled} args={[CUBE, made.cube, MOST_CUBES]} frustumCulled={false} castShadow receiveShadow />
      <instancedMesh ref={bursting} args={[CUBE, made.burst, WIDE * DEEP * 4]} frustumCulled={false} renderOrder={5} />
      <instancedMesh ref={falling} args={[CUBE, made.lit, 4]} frustumCulled={false} castShadow />
      <instancedMesh ref={ghost} args={[UNIT_BOX, made.ghostFill, 4]} frustumCulled={false} renderOrder={2} />
      <lineSegments ref={ghostLines} geometry={made.ghostEdges} frustumCulled={false} renderOrder={2}>
        <lineBasicMaterial color="#cdb2f5" transparent opacity={0.85} depthWrite={false} toneMapped={false} />
      </lineSegments>
      <instancedMesh ref={trails} args={[UNIT_BOX, made.trail, 16]} frustumCulled={false} renderOrder={6} />
      <instancedMesh ref={rings} args={[made.ringShape, made.ring, 8]} frustumCulled={false} renderOrder={6} />
    </>
  );
}

/**
 * The light the well casts its shadow by, and the table that takes it: a
 * plane that shows nothing but shadow under the base. Both in the well's
 * own cells; the shadow's box is kept in metres round it as it grows.
 */
function Light() {
  const light = useRef<THREE.DirectionalLight>(null);
  const target = useRef<THREE.Object3D>(null);
  useEffect(() => {
    const sun = light.current;
    if (!sun || !target.current) return;
    sun.target = target.current;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.radius = 3;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.02;
  }, []);
  useARFrame(() => {
    const sun = light.current;
    if (!sun) return;
    const scale = new THREE.Vector3().setFromMatrixScale(sun.matrixWorld).x || 1;
    const box = sun.shadow.camera;
    const reach = 9 * scale;
    if (Math.abs(box.right - reach) > 1e-6) {
      box.left = box.bottom = -reach;
      box.right = box.top = reach;
      box.near = 0.01;
      box.far = 40 * scale;
      box.updateProjectionMatrix();
    }
  });
  return (
    <>
      <directionalLight ref={light} color="#fff4e6" intensity={1.6} position={[5, 16, 7]} castShadow />
      <object3D ref={target} position={[0, 2, 0]} />
      <mesh rotation-x={-Math.PI / 2} position={[0, -BASE_HEIGHT + 0.004, 0]} scale={16} receiveShadow renderOrder={-2}>
        <planeGeometry args={[1, 1]} />
        <shadowMaterial opacity={0.32} depthWrite={false} />
      </mesh>
    </>
  );
}

/**
 * The well where it was put down: held there by the session; inside, a group
 * in cells (`well`), drawn at its real size once the session's sizes are
 * known, grown into it from the size it was guessed at.
 */
function PlacedWell({ placed, game, effects, wellRef, onLocated }: {
  placed: Placed;
  game: Game;
  effects: Effects;
  wellRef: React.RefObject<THREE.Group | null>;
  onLocated: (located: boolean) => void;
}) {
  const held = useRef<THREE.Group>(null);
  const store = useARStore();
  const size = useRef(placed.guess);
  const quaternion = useMemo(() => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), placed.yaw).toArray() as [number, number, number, number], [placed.yaw]);
  useARFrame((frame, session) => {
    const g = held.current;
    const well = wellRef.current;
    if (!g || !well) return;
    // Once sizes are known, the well is its real size whatever the session has done to the group it stands in.
    const target = session.scaleFrom === 'scene' ? placed.guess : 1 / (g.scale.x || 1);
    const ease = lessMotion() ? 1 : 1 - Math.exp(-frame.delta / 0.27);
    size.current = Math.exp(Math.log(size.current) + (Math.log(target) - Math.log(size.current)) * ease);
    if (Math.abs(size.current / target - 1) < 0.002) size.current = target;
    well.scale.setScalar(CELL * size.current);
  }, store);
  return (
    <Held ref={held} name="glasswell" position={placed.position} quaternion={quaternion} onLocated={onLocated}>
      <group ref={wellRef} name="glasswell-cells" scale={CELL * placed.guess} position={[0, 0, 0]}>
        {/* The base's foot on the table: the well's floor stands a base's height above it. */}
        <group position={[0, BASE_HEIGHT, 0]}>
          <Light />
          <Glass />
          <Cubes game={game} effects={effects} />
        </group>
      </group>
    </Held>
  );
}

/** Where the well would go: its base's outline on level ground, and the glass's height drawn faintly, facing the phone. */
function Outline({ store, onPlace }: { store: ARStore; onPlace: (place: Placed | null) => void }) {
  const turn = useRef<THREE.Group>(null);
  const camera = useThree((state) => state.camera);
  const shape = useMemo(() => {
    const w = WIDE / 2 + BASE_MARGIN;
    const d = DEEP / 2 + BASE_MARGIN;
    const foot = new THREE.BufferGeometry().setFromPoints([[-w, -d], [w, -d], [w, d], [-w, d]].map(([x, z]) => new THREE.Vector3(x, 0.02, z)));
    const column = new THREE.EdgesGeometry(new THREE.BoxGeometry(WIDE, TALL, DEEP)).translate(0, TALL / 2 + BASE_HEIGHT, 0);
    const fill = new THREE.PlaneGeometry(2 * w, 2 * d).rotateX(-Math.PI / 2);
    return { foot, column, fill };
  }, []);
  const tell = (hit: ARHit | null) => {
    const session = store.session;
    if (!hit || !session || !turn.current) {
      onPlace(null);
      return;
    }
    const yaw = facingThePhone(hit.position, camera);
    const guess = wellScale(hit, session);
    turn.current.rotation.y = yaw;
    turn.current.scale.setScalar(CELL * guess);
    onPlace({ position: [hit.position[0], hit.position[1], hit.position[2]], yaw, guess });
  };
  return (
    <Reticle on="level" onHit={tell}>
      <group ref={turn}>
        <lineLoop geometry={shape.foot}>
          <lineBasicMaterial color="#eef0ff" toneMapped={false} />
        </lineLoop>
        <mesh geometry={shape.fill}>
          <meshBasicMaterial color="#cdb2f5" transparent opacity={0.22} depthWrite={false} toneMapped={false} />
        </mesh>
        <lineSegments geometry={shape.column}>
          <lineBasicMaterial color="#cdb2f5" transparent opacity={0.4} depthWrite={false} toneMapped={false} />
        </lineSegments>
      </group>
    </Reticle>
  );
}

// ------------------------------------------------------------ the panel

/** A piece drawn as cubes seen from above and to one side, for the card that shows what comes next. */
export function PieceDrawing({ kind, size = 88 }: { kind: KindName; size?: number }) {
  const cells = KINDS[kind].cells.map((c) => [...c] as Cell);
  // Seen from the front, the right and above: x to the right and down, z to the left and down, y up.
  const flat = (x: number, y: number, z: number): [number, number] => [(x - z) * 0.866, (x + z) * 0.5 - y];
  const faces: Array<{ points: Array<[number, number]>; shade: string; depth: number }> = [];
  for (const [x, y, z] of cells) {
    const depth = x + y + z;
    const quad = (corners: Array<[number, number, number]>) => corners.map(([a, b, c]) => flat(a, b, c));
    faces.push({ points: quad([[x, y + 1, z], [x + 1, y + 1, z], [x + 1, y + 1, z + 1], [x, y + 1, z + 1]]), shade: '#f6f4ff', depth: depth + 0.3 });
    faces.push({ points: quad([[x + 1, y, z], [x + 1, y + 1, z], [x + 1, y + 1, z + 1], [x + 1, y, z + 1]]), shade: '#c9b5f2', depth: depth + 0.2 });
    faces.push({ points: quad([[x, y, z + 1], [x + 1, y, z + 1], [x + 1, y + 1, z + 1], [x, y + 1, z + 1]]), shade: '#9a7fe0', depth: depth + 0.1 });
  }
  faces.sort((a, b) => a.depth - b.depth);
  const all = faces.flatMap((f) => f.points);
  const xs = all.map((p) => p[0]);
  const ys = all.map((p) => p[1]);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const span = Math.max(maxX - minX, maxY - minY);
  const pad = span * 0.08;
  return (
    <svg viewBox={`${minX - pad} ${minY - pad} ${span + 2 * pad} ${span + 2 * pad}`} width={size} height={size} aria-hidden="true">
      <g transform={`translate(${(span - (maxX - minX)) / 2} ${(span - (maxY - minY)) / 2})`}>
        {faces.map((f, i) => (
          <polygon key={i} points={f.points.map((p) => p.join(',')).join(' ')} fill={f.shade} stroke="#2a2140" strokeWidth={0.04} strokeLinejoin="round" />
        ))}
      </g>
    </svg>
  );
}

const ICONS: Record<string, ReactNode> = {
  away: <path d="M12 5l6 7h-4v7h-4v-7H6z" />,
  near: <path d="M12 19l-6-7h4V5h4v7h4z" />,
  left: <path d="M5 12l7-6v4h7v4h-7v4z" />,
  right: <path d="M19 12l-7 6v-4H5v-4h7V6z" />,
  turn: <path d="M12 4a8 8 0 1 0 8 8h-2.6A5.4 5.4 0 1 1 12 6.6V9l4-3.6L12 2z" />,
  tipAway: <path d="M6 18h12v2H6zM8 15l2-9 2 2 3-3 2 2-3 3 2 2z" />,
  tipRight: <path d="M4 6h2v12H4zM9 16l9-2-2-2 3-3-2-2-3 3-2-2z" />,
  drop: <path d="M11 3h2v11l3.5-3.5 1.4 1.4L12 17.8l-5.9-5.9 1.4-1.4L11 14zM5 19h14v2H5z" />,
  pause: <path d="M7 5h4v14H7zM13 5h4v14h-4z" />,
};

function Icon({ name }: { name: string }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="currentColor">
      {ICONS[name]}
    </svg>
  );
}

interface Controls {
  move(side: 'left' | 'right' | 'away' | 'near'): void;
  turn(): void;
  tip(way: 'away' | 'right'): void;
  drop(): void;
}

const PAUSED_WORDS: Record<string, string> = {
  lost: 'Waiting for the tracking to find the well again. Point the camera back at it.',
  hidden: 'Paused while the page was out of sight.',
  asked: 'Paused.',
};

function Panel({ game, controls, sounds, placed, aiming, place, again, moveWell }: {
  game: Game;
  controls: Controls;
  sounds: GlassSounds;
  placed: boolean;
  aiming: boolean;
  place: () => void;
  again: () => void;
  moveWell: () => void;
}) {
  const state = useSyncExternalStore(game.subscribe, game.getState);
  const said = useSaid(game);
  const press = (act: () => void) => () => {
    sounds.wake();
    act();
  };
  if (!placed) {
    return (
      <div className="well-row">
        <button className="btn btn-primary" type="button" id="place-btn" disabled={!aiming} onClick={press(place)}>
          Place the well
        </button>
        <p className="said" role="status" id="game-said">{said}</p>
      </div>
    );
  }
  if (state.phase === 'over' || state.phase === 'paused') {
    const over = state.phase === 'over';
    const reason = state.paused.includes('lost') ? 'lost' : state.paused.includes('hidden') ? 'hidden' : 'asked';
    return (
      <div className="game-card" data-xr-ui>
        <h2>{over ? 'Game over' : 'Paused'}</h2>
        {over ? (
          <p>
            {`Score ${state.score.toLocaleString('en-GB')}, ${state.layers} ${state.layers === 1 ? 'layer' : 'layers'} cleared. `}
            {state.score >= state.best && state.score > 0 ? 'Your best yet.' : `Best ${state.best.toLocaleString('en-GB')}.`}
          </p>
        ) : (
          <p>{PAUSED_WORDS[reason]}</p>
        )}
        <div className="card-buttons">
          {over ? (
            <button className="btn btn-primary" type="button" id="again-btn" onClick={press(again)}>Play again</button>
          ) : (
            <button className="btn btn-primary" type="button" id="resume-btn" disabled={reason === 'lost'} onClick={press(() => game.resume())}>Go on</button>
          )}
          {!over && <button className="btn" type="button" id="new-btn" onClick={press(again)}>New game</button>}
          <button className="btn" type="button" id="move-btn" onClick={press(moveWell)}>Move the well</button>
        </div>
        <p className="said" role="status" id="game-said">{said}</p>
      </div>
    );
  }
  return (
    <div className="pad" role="group" aria-label="Move the piece" data-xr-ui>
      <div className="moves">
        <button type="button" className="away" aria-label="Move away" title="Move away" onClick={press(() => controls.move('away'))}><Icon name="away" /></button>
        <button type="button" className="left" aria-label="Move left" title="Move left" onClick={press(() => controls.move('left'))}><Icon name="left" /></button>
        <button type="button" className="turn" id="turn-btn" aria-label="Turn" title="Turn (clockwise, seen from above)" onClick={press(controls.turn)}><Icon name="turn" /></button>
        <button type="button" className="right" aria-label="Move right" title="Move right" onClick={press(() => controls.move('right'))}><Icon name="right" /></button>
        <button type="button" className="near" aria-label="Move nearer" title="Move nearer" onClick={press(() => controls.move('near'))}><Icon name="near" /></button>
      </div>
      <div className="acts">
        <button type="button" id="tip-away-btn" aria-label="Tip away" title="Tip away: its top away from you" onClick={press(() => controls.tip('away'))}><Icon name="tipAway" /></button>
        <button type="button" id="tip-right-btn" aria-label="Tip right" title="Tip right: its top to your right" onClick={press(() => controls.tip('right'))}><Icon name="tipRight" /></button>
        <button type="button" id="pause-btn" aria-label="Pause" title="Pause" onClick={press(() => game.pause('asked'))}><Icon name="pause" /></button>
        <button type="button" id="drop-btn" className="drop" aria-label="Drop" title="Drop" onClick={press(controls.drop)}><Icon name="drop" /></button>
      </div>
      <p className="said" role="status" id="game-said">{said}</p>
    </div>
  );
}

/** What a screen reader hears of the game: layers cleared, a new pace, the end. */
function useSaid(game: Game): string {
  const [said, setSaid] = useState('');
  useEffect(
    () =>
      game.hear((event) => {
        if (event.type === 'clear') setSaid(event.layers.length === 1 ? 'A layer cleared.' : `${event.layers.length} layers cleared.`);
        else if (event.type === 'level') setSaid(`Faster: speed ${event.level}.`);
        else if (event.type === 'over') setSaid(`Game over. Score ${event.score}.`);
      }),
    [game],
  );
  return said;
}

/** The next piece, drawn small in the readout (and its name for a screen reader); a dash between games. */
function NextPiece({ game }: { game: Game }) {
  const state = useSyncExternalStore(game.subscribe, game.getState);
  if (state.phase === 'waiting' || state.phase === 'over') return <span className="next-none">None</span>;
  return (
    <span className="next-piece" role="img" aria-label={KINDS[state.next].name}>
      <PieceDrawing kind={state.next} size={30} />
    </span>
  );
}

// ------------------------------------------------------------ the app

export interface Shared {
  /** Where the outline is now, for the page's place button and a headset's trigger. */
  aim: Placed | null;
  /** The well's group in cells, once placed. */
  well: THREE.Group | null;
  place(): boolean;
  controls: Controls | null;
}

function App({ store, game, sounds, panel, next, shared }: { store: ARStore; game: Game; sounds: GlassSounds; panel: HTMLElement; next: HTMLElement; shared: Shared }) {
  const { session, aiming } = useAR(store);
  const [placed, setPlaced] = useState<Placed | null>(null);
  const wellRef = useRef<THREE.Group | null>(null);
  const effects = useRef<Effects>({ trails: [], rings: [], cleared: null }).current;
  const located = useRef(true);
  const backSince = useRef<number | null>(null);

  // The game's moments, for the effects and the sounds.
  useEffect(
    () =>
      game.hear((event: GameEvent) => {
        sounds.hear(event);
        const now = performance.now();
        if (event.type === 'drop' && game.piece && event.fell > 0) effects.trails.push({ cells: game.piece.cells.map((c) => [...c] as Cell), fell: event.fell, at: now });
        if (event.type === 'clear') {
          for (const y of event.layers) effects.rings.push({ y, at: now });
          effects.cleared = { layers: event.layers, at: now + CLEAR_S * 1000 };
        }
      }),
    [game, sounds, effects],
  );

  // The well is no longer there to share once the canvas has gone (the AR view ended).
  useEffect(
    () => () => {
      shared.well = null;
    },
    [],
  );

  // Time goes on by the frame's own time; the game waits while the tracking has lost the well.
  useARFrame((frame, s) => {
    shared.well = wellRef.current;
    if (!placed) return;
    const lost = !located.current || s.tracking === 'lost';
    if (lost) {
      backSince.current = null;
      game.pause('lost');
    } else if (game.getState().paused.includes('lost')) {
      backSince.current ??= frame.time;
      if (frame.time - backSince.current >= BACK_FOR_S * 1000) game.resume('lost');
    }
    game.step(frame.delta);
  }, store);

  // The page out of sight: the game waits, and the sound rests, until the person says to go on.
  useEffect(() => {
    const seen = () => {
      if (document.hidden) {
        game.pause('hidden');
        sounds.rest();
      }
    };
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, [game, sounds]);

  // A new world (the session ended or began afresh): the well belonged to the one before.
  useEffect(() => {
    if (!session) return;
    const clear = () => {
      game.stop();
      setPlaced(null);
    };
    const offs = [session.onReset(clear), session.onEnd(clear)];
    return () => offs.forEach((off) => off());
  }, [session, game]);

  // What the buttons do, by the view's own directions.
  const controls = useMemo<Controls>(() => {
    const sides = (): ViewSides | null => {
      const well = wellRef.current;
      const camera = store.parts?.camera;
      return well && camera ? viewSides(well, camera) : null;
    };
    return {
      move(side) {
        const v = sides();
        if (!v) return;
        const [dx, dz] = side === 'left' || side === 'right' ? v.right : v.away;
        const sign = side === 'left' || side === 'near' ? -1 : 1;
        game.move(sign * dx, sign * dz);
      },
      // Clockwise seen from above: a quarter turn about down.
      turn: () => game.turn('y', -1),
      tip(way) {
        const v = sides();
        if (!v) return;
        const t = way === 'away' ? v.tipAway : v.tipRight;
        game.turn(t.axis, t.dir);
      },
      drop: () => game.drop(),
    };
  }, [game, store]);
  shared.controls = controls;

  shared.place = () => {
    const at = shared.aim;
    if (!at || !session?.running) return false;
    setPlaced(at);
    located.current = true;
    game.start();
    return true;
  };

  // Fingers on the view: a drag slides, a tap or a twist turns, a swipe down drops.
  useEffect(() => {
    if (!session) return;
    const stage = session.stage;
    const fingers = new Map<number, { x: number; y: number; x0: number; y0: number; at: number; trail: Array<[number, number, number]> }>();
    let drag: { id: number; along: [number, number] } | null = null;
    let twist: { angle: number } | null = null;

    const playing = () => placed !== null && game.getState().phase === 'playing';

    /** Whether a mouse's press lands on the well (its box as seen, a cell round it): elsewhere it turns the made-up room. */
    const onTheWell = (event: PointerEvent): boolean => {
      const well = wellRef.current;
      if (!well) return false;
      const rect = stage.getBoundingClientRect();
      const sight = session.lineOfSight((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);
      if (!sight) return false;
      well.updateWorldMatrix(true, false);
      const inverse = well.matrixWorld.clone().invert();
      const ray = new THREE.Ray(new THREE.Vector3().fromArray(sight.origin), new THREE.Vector3().fromArray(sight.direction)).applyMatrix4(inverse);
      const box = new THREE.Box3(new THREE.Vector3(-WIDE / 2 - 1, -1, -DEEP / 2 - 1), new THREE.Vector3(WIDE / 2 + 1, TALL + ROOM + BASE_HEIGHT, DEEP / 2 + 1));
      return ray.intersectsBox(box);
    };

    /** One cell along the well's x and z as seen now, in pixels of the stage, where the piece is. */
    const cellAsSeen = (): { x: [number, number]; z: [number, number] } | null => {
      const well = wellRef.current;
      const piece = game.piece;
      if (!well || !piece) return null;
      const middle = new THREE.Vector3(piece.middle[0] / 2 - WIDE / 2 + 0.5, piece.middle[1] / 2 + 0.5 + BASE_HEIGHT, piece.middle[2] / 2 - DEEP / 2 + 0.5);
      const rect = stage.getBoundingClientRect();
      const seen = (v: THREE.Vector3) => {
        const s = session.seenAt(well.localToWorld(v.clone()).toArray());
        return s ? [s[0] * rect.width, s[1] * rect.height] : null;
      };
      const along = (axis: THREE.Vector3): [number, number] | null => {
        const a = seen(middle.clone().add(axis));
        const b = seen(middle.clone().sub(axis));
        return a && b ? [(a[0] - b[0]) / 2, (a[1] - b[1]) / 2] : null;
      };
      const x = along(new THREE.Vector3(1, 0, 0));
      const z = along(new THREE.Vector3(0, 0, 1));
      return x && z ? { x, z } : null;
    };

    const angleOf = (): number => {
      const [a, b] = [...fingers.values()];
      return Math.atan2(b.y - a.y, b.x - a.x);
    };

    /** The drag so far, along the well's side it is nearest as seen: a cell's move for each cell it passes. */
    const slide = () => {
      if (!drag) return;
      const seen = cellAsSeen();
      if (!seen) return;
      for (let tries = 0; tries < 4; tries++) {
        let best: { dx: number; dz: number; step: [number, number]; length: number; along: number } | null = null;
        for (const [axis, v] of [['x', seen.x], ['z', seen.z]] as const) {
          const length = Math.hypot(v[0], v[1]);
          if (length < 1e-3) continue;
          for (const sign of [1, -1]) {
            const unit: [number, number] = [(sign * v[0]) / length, (sign * v[1]) / length];
            const along = drag.along[0] * unit[0] + drag.along[1] * unit[1];
            const step = Math.min(MOST_STEP_PX, Math.max(LEAST_STEP_PX, length));
            // The side whose direction as seen lies nearest the drag's: the
            // most of the drag along it. Not the most cells: a side seen end
            // on looks short, and a drag across it would cover more of its
            // cells than of the side it plainly runs along.
            if (!best || along > best.along) {
              best = { dx: axis === 'x' ? sign : 0, dz: axis === 'z' ? sign : 0, step: unit, length: step, along };
            }
          }
        }
        if (!best || best.along < best.length) return;
        game.move(best.dx, best.dz);
        drag.along[0] -= best.step[0] * best.length;
        drag.along[1] -= best.step[1] * best.length;
      }
    };

    const down = (event: PointerEvent) => {
      if (!playing() || isThePages(event.target)) return;
      if (event.pointerType !== 'touch' && !onTheWell(event)) return;
      takeEvent(event);
      sounds.wake();
      fingers.set(event.pointerId, { x: event.clientX, y: event.clientY, x0: event.clientX, y0: event.clientY, at: performance.now(), trail: [[event.clientX, event.clientY, performance.now()]] });
      if (fingers.size === 1) drag = { id: event.pointerId, along: [0, 0] };
      else if (fingers.size === 2) {
        drag = null;
        twist = { angle: angleOf() };
      }
    };

    const moved = (event: PointerEvent) => {
      const finger = fingers.get(event.pointerId);
      if (!finger) return;
      const now = performance.now();
      const dx = event.clientX - finger.x;
      const dy = event.clientY - finger.y;
      finger.x = event.clientX;
      finger.y = event.clientY;
      finger.trail.push([finger.x, finger.y, now]);
      while (finger.trail.length > 2 && now - finger.trail[0][2] > 120) finger.trail.shift();
      if (twist && fingers.size >= 2) {
        const turn = turnBetween(twist.angle, angleOf());
        if (Math.abs(turn) >= TWIST_STEP) {
          // Clockwise on the screen is clockwise seen from above: a quarter turn about down.
          game.turn('y', turn > 0 ? -1 : 1);
          twist.angle += Math.sign(turn) * TWIST_STEP;
        }
        return;
      }
      if (!drag || drag.id !== event.pointerId) return;
      drag.along[0] += dx;
      drag.along[1] += dy;
      // A finger flicking down is a drop on its way: it moves nothing as it goes.
      const height = stage.getBoundingClientRect().height || 1;
      const [fx, fy, ft] = finger.trail[0];
      const span = Math.max(1, now - ft) / 1000;
      const down = (finger.y - fy) / height / span;
      if (down > SWIPE_SPEED && finger.y - fy > 2 * Math.abs(finger.x - fx)) return;
      slide();
    };

    const lifted = (event: PointerEvent) => {
      const finger = fingers.get(event.pointerId);
      if (!finger) return;
      fingers.delete(event.pointerId);
      if (twist) {
        if (!fingers.size) twist = null;
        drag = null;
        return;
      }
      if (!drag || drag.id !== event.pointerId) return;
      drag = null;
      if (event.type !== 'pointerup' || !playing()) return;
      const now = performance.now();
      const rect = stage.getBoundingClientRect();
      const height = rect.height || 1;
      const dx = finger.x - finger.x0;
      const dy = finger.y - finger.y0;
      if (isTap(Math.hypot(dx, dy), now - finger.at)) {
        game.turn('y', -1);
        return;
      }
      const [fx, fy, ft] = finger.trail[0];
      const speed = (finger.y - fy) / height / (Math.max(1, now - ft) / 1000);
      if (dy > SWIPE_SHARE * height && dy > 2 * Math.abs(dx) && speed > SWIPE_SPEED && finger.y - fy > 1.5 * Math.abs(finger.x - fx)) game.drop();
    };

    stage.addEventListener('pointerdown', down, { capture: true });
    window.addEventListener('pointermove', moved, { capture: true });
    window.addEventListener('pointerup', lifted, { capture: true });
    window.addEventListener('pointercancel', lifted, { capture: true });
    return () => {
      stage.removeEventListener('pointerdown', down, { capture: true });
      window.removeEventListener('pointermove', moved, { capture: true });
      window.removeEventListener('pointerup', lifted, { capture: true });
      window.removeEventListener('pointercancel', lifted, { capture: true });
    };
  }, [session, placed, game, sounds]);

  return (
    <>
      <Canvas
        shadows="percentage"
        dpr={[1, 2]}
        camera={{ near: 0.02, far: 60 }}
        gl={{ toneMapping: THREE.NeutralToneMapping }}
        onCreated={({ gl }) => {
          gl.toneMapping = THREE.NeutralToneMapping;
        }}
        style={{ pointerEvents: 'none' }}
      >
        <AR store={store}>
          <SoftRoom />
          <hemisphereLight args={['#fffaf0', '#5a4a6e', 0.45]} />
          <Pointer />
          <RoomOccluder />
          <HeadsetPanel from={PANEL_FROM} />
          {!placed && <Outline store={store} onPlace={(at) => (shared.aim = at)} />}
          {placed && <PlacedWell placed={placed} game={game} effects={effects} wellRef={wellRef} onLocated={(l) => (located.current = l)} />}
        </AR>
      </Canvas>
      {createPortal(
        <Panel
          game={game}
          controls={controls}
          sounds={sounds}
          placed={placed !== null}
          aiming={aiming}
          place={() => shared.place()}
          again={() => game.start()}
          moveWell={() => {
            game.stop();
            setPlaced(null);
          }}
        />,
        panel,
      )}
      {createPortal(<NextPiece game={game} />, next)}
    </>
  );
}

export interface Glasswell {
  store: ARStore;
  game: Game;
  sounds: GlassSounds;
  shared: Shared;
  ready: Promise<{ session: ARSession; renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.Camera }>;
}

/**
 * The app: the canvas in `scene` (an element that fills the stage), the
 * controls in `panel`, the next piece in `next` (emptied: React draws it
 * there), the session made
 * with `options`. `seed` makes the pieces come in the same order each time
 * (for the tests).
 */
export function startGlasswell({ scene, panel, next, options, seed }: { scene: HTMLElement; panel: HTMLElement; next: HTMLElement; options: AROptions; seed?: number }): Glasswell {
  const store = createAR(options);
  const game = new Game({ seed });
  const sounds = new GlassSounds();
  const shared: Shared = { aim: null, well: null, place: () => false, controls: null };
  createRoot(scene).render(
    <StrictMode>
      <App store={store} game={game} sounds={sounds} panel={panel} next={next} shared={shared} />
    </StrictMode>,
  );
  const ready = store.ready().then((session) => {
    const parts = store.parts;
    if (!parts) throw new Error('The canvas went before the session was made.');
    return { session, renderer: parts.renderer, scene: parts.scene, camera: parts.camera };
  });
  return { store, game, sounds, shared, ready };
}

export type { GameState };
