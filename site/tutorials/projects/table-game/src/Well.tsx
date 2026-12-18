import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { ARHit, ARSession } from 'quar-engine';
import { Held, Reticle, useARFrame } from 'quar-engine/react';
import { ar } from './ar';
import { CELL, LAYERS, SIDE, type Cell, type Well } from './rules';

// [place]
/** Where the well goes: a place on level ground, and its size. */
export interface Place {
  position: [number, number, number];
  /** Its turn about up, radians: a side towards the phone. */
  turn: number;
  /** Its size: 1 is real size, in metres. */
  size: number;
}

/** The well's place where the outline lands now; or null. */
export function placeAt(
  hit: ARHit | null, session: ARSession | null,
  camera: THREE.Camera,
): Place | null {
  if (!hit || !session || hit.upright) return null;
  // A side towards the phone: back along the view and down the
  // screen, laid flat, so that it is the bottom of the screen where
  // the phone looks straight down.
  const facing = camera.getWorldQuaternion(new THREE.Quaternion());
  const back = new THREE.Vector3(0, -1, 1).applyQuaternion(facing);
  const turn = Math.atan2(back.x, back.z);
  // Before the engine has measured distances, sizes are a
  // guess: as large as the real well would look from 70 cm.
  const size = session.scaleFrom === 'scene'
    ? hit.distance / 0.7 : 1;
  const [x, y, z] = hit.position;
  return { position: [x, y, z], turn, size };
}
// [/place]

// [outline]
/** Where the well would go: its floor, on level ground. */
export function WellOutline() {
  const square = useMemo(() => new THREE.EdgesGeometry(
    new THREE.BoxGeometry(SIDE, 0, SIDE)), []);
  const turn = useRef<THREE.Group>(null);
  return (
    <Reticle on="level" onHit={(hit) => {
      const camera = ar.parts?.camera;
      const place = camera && placeAt(hit, ar.session, camera);
      if (!place || !turn.current) return;
      turn.current.rotation.y = place.turn;
      turn.current.scale.setScalar(CELL * place.size);
    }}>
      <group ref={turn}>
        <lineSegments geometry={square}>
          <lineBasicMaterial color="#ffffff" />
        </lineSegments>
      </group>
    </Reticle>
  );
}
// [/outline]

// [cells]
/** Where a cell's middle is, in cells, the well's floor at 0. */
function middleOf([x, y, z]: Cell, into: THREE.Vector3) {
  return into.set(x - SIDE / 2 + 0.5, y + 0.5, z - SIDE / 2 + 0.5);
}
// [/cells]

// [well]
/** The well where it was put: held there by the session. */
export function PlacedWell({ place, well, inCells, onLocated }: {
  place: Place;
  well: Well;
  /** The group in cells, for the controls. */
  inCells: React.RefObject<THREE.Group | null>;
  /** Told whether the tracking knows where the well is. */
  onLocated: (located: boolean) => void;
}) {
  const quaternion = useMemo(() => new THREE.Quaternion()
    .setFromAxisAngle(new THREE.Vector3(0, 1, 0), place.turn)
    .toArray() as [number, number, number, number], [place]);
  return (
    <Held name="well" position={place.position}
      quaternion={quaternion} onLocated={onLocated}>
      {/* Inside, one unit is a cell. */}
      <group ref={inCells} scale={CELL * place.size}>
        <Glass />
        <Cubes well={well} />
      </group>
    </Held>
  );
}
// [/well]

// [glass]
/** The glass: a box open at the top, and the floor's grid. */
function Glass() {
  const edges = useMemo(() => new THREE.EdgesGeometry(
    new THREE.BoxGeometry(SIDE, LAYERS, SIDE))
    .translate(0, LAYERS / 2, 0), []);
  const grid = useMemo(() => new THREE.GridHelper(SIDE, SIDE,
    '#cdb2f5', '#cdb2f5'), []);
  return (
    <>
      <mesh position-y={LAYERS / 2} renderOrder={1}>
        <boxGeometry args={[SIDE, LAYERS, SIDE]} />
        <meshStandardMaterial color="#dfe5ff" transparent
          opacity={0.12} depthWrite={false}
          side={THREE.DoubleSide} />
      </mesh>
      <lineSegments geometry={edges}>
        <lineBasicMaterial color="#eef0ff" />
      </lineSegments>
      <primitive object={grid} position-y={0.01} />
    </>
  );
}
// [/glass]

// [cubes]
/** Each layer's colour, from the floor up. */
const LAYER_COLOURS = ['#5a3fd8', '#8547e0', '#b05bcd',
  '#dd769c', '#ef8f7f', '#ffb44f'].map((c) => new THREE.Color(c));
const FALLING = new THREE.Color('#eef0ff');
const MOST = SIDE * SIDE * LAYERS;

/** The settled cubes, the falling piece and where it would land. */
function Cubes({ well }: { well: Well }) {
  const cubes = useRef<THREE.InstancedMesh>(null);
  const ghost = useRef<THREE.InstancedMesh>(null);
  const kept = useMemo(() => ({
    at: new THREE.Vector3(), matrix: new THREE.Matrix4(),
  }), []);

  // Every frame, from the rules as they stand.
  useARFrame(() => {
    const mesh = cubes.current;
    const shadow = ghost.current;
    if (!mesh || !shadow) return;
    const { at, matrix } = kept;
    let n = 0;
    const put = (cell: Cell, colour: THREE.Color) => {
      matrix.makeScale(0.92, 0.92, 0.92)
        .setPosition(middleOf(cell, at));
      mesh.setMatrixAt(n, matrix);
      mesh.setColorAt(n, colour);
      n += 1;
    };
    for (let y = 0; y < LAYERS; y += 1) {
      for (let z = 0; z < SIDE; z += 1) {
        for (let x = 0; x < SIDE; x += 1) {
          if (well.isFilled(x, y, z)) {
            put([x, y, z], LAYER_COLOURS[y]);
          }
        }
      }
    }
    for (const cell of well.piece) put(cell, FALLING);
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    // Where the piece would land: faint cubes below it.
    const fall = well.landing();
    well.piece.forEach(([x, y, z], i) => {
      matrix.makeScale(0.96, 0.96, 0.96)
        .setPosition(middleOf([x, y - fall, z], at));
      shadow.setMatrixAt(i, matrix);
    });
    shadow.count = fall > 0 ? well.piece.length : 0;
    shadow.instanceMatrix.needsUpdate = true;
  }, ar);

  return (
    <>
      <instancedMesh ref={cubes} args={[undefined, undefined, MOST]}
        frustumCulled={false}>
        <boxGeometry />
        <meshStandardMaterial roughness={0.35} />
      </instancedMesh>
      <instancedMesh ref={ghost} args={[undefined, undefined, 4]}
        frustumCulled={false}>
        <boxGeometry />
        <meshBasicMaterial color="#cdb2f5" transparent
          opacity={0.25} depthWrite={false} />
      </instancedMesh>
    </>
  );
}
// [/cubes]
