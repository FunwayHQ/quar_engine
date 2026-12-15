#!/usr/bin/env python3
"""Write sdk/src/modules/face/canonical.ts: MediaPipe's canonical face.

The face module draws on the face that MediaPipe's face landmarker finds.
Its 468 points (478 with the irises) are always the same points of a face,
in the same order, and MediaPipe publishes the mean face they belong to:
where each point lies on an average face, in centimetres, with a texture
coordinate for each and the triangles between them. This writes that face,
and the outlines MediaPipe names (lips, eyes, brows, irises, the face's
oval), into the SDK as plain arrays.

Both inputs are MediaPipe's own files, at the release whose runtime the site
hosts (v0.10.35, commit f8ef212d5c962c0e853db7e59d217056b187084b):

    mediapipe/modules/face_geometry/data/geometry_pipeline_metadata_landmarks.pbtxt
    mediapipe/python/solutions/face_mesh_connections.py

    curl -O https://raw.githubusercontent.com/google-ai-edge/mediapipe/f8ef212d5c962c0e853db7e59d217056b187084b/mediapipe/modules/face_geometry/data/geometry_pipeline_metadata_landmarks.pbtxt
    curl -O https://raw.githubusercontent.com/google-ai-edge/mediapipe/f8ef212d5c962c0e853db7e59d217056b187084b/mediapipe/python/solutions/face_mesh_connections.py
    python3 scripts/canonical_face.py geometry_pipeline_metadata_landmarks.pbtxt face_mesh_connections.py

Both are Copyright The MediaPipe Authors, under the Apache License 2.0, and
so is what this writes from them.

The mean face has no openings: its eyes and mouth are covered by triangles
between the points round them. The triangles inside an eye's outline or
between the lips are written apart (`EYE_TRIANGLES`, `MOUTH_TRIANGLES`), so
that paint on the face leaves the real eyes and mouth to show.
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "sdk" / "src" / "modules" / "face" / "canonical.ts"
SOURCE = "f8ef212d5c962c0e853db7e59d217056b187084b"


def read_mesh(path):
    text = pathlib.Path(path).read_text(encoding="utf-8")
    buffer = [float(x) for x in re.findall(r"vertex_buffer: ([-\d.eE]+)", text)]
    indices = [int(x) for x in re.findall(r"index_buffer: (\d+)", text)]
    if len(buffer) != 468 * 5 or len(indices) % 3:
        raise SystemExit(f"{path}: expected 468 vertices of position and texture coordinate, got {len(buffer) / 5}")
    positions = [buffer[i * 5:i * 5 + 3] for i in range(468)]
    uvs = [buffer[i * 5 + 3:i * 5 + 5] for i in range(468)]
    triangles = [indices[i:i + 3] for i in range(0, len(indices), 3)]
    return positions, uvs, triangles


def read_connections(path):
    """Each FACEMESH_<NAME> = frozenset([(a, b), ...]) that lists pairs itself."""
    text = pathlib.Path(path).read_text(encoding="utf-8")
    found = {}
    for name, body in re.findall(r"^FACEMESH_([A-Z_]+) = frozenset\(\[(.*?)\]\)", text, re.S | re.M):
        pairs = [(int(a), int(b)) for a, b in re.findall(r"\((\d+),\s*(\d+)\)", body)]
        if pairs:
            found[name] = pairs
    return found


def paths_of(pairs):
    """The pairs chained into paths: open ones from their ends, then closed loops (first point not repeated)."""
    links = {}
    for a, b in pairs:
        links.setdefault(a, []).append(b)
        links.setdefault(b, []).append(a)
    used = set()

    def walk(first):
        path = [first]
        at = first
        while True:
            step = next((n for n in links[at] if frozenset((at, n)) not in used), None)
            if step is None:
                return path
            used.add(frozenset((at, step)))
            if step == first:
                return path
            path.append(step)
            at = step

    paths = []
    for start in [p for p in links if len(links[p]) == 1]:
        if any(frozenset((start, n)) not in used for n in links[start]):
            paths.append((walk(start), False))
    for start in links:
        if any(frozenset((start, n)) not in used for n in links[start]):
            paths.append((walk(start), True))
    return paths


def inside(point, ring):
    """Whether `point` lies inside the polygon `ring` (even-odd)."""
    x, y = point
    hit = False
    for i in range(len(ring)):
        x1, y1 = ring[i]
        x2, y2 = ring[(i + 1) % len(ring)]
        if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
            hit = not hit
    return hit


def numbers(values, places):
    return ", ".join(f"{v:.{places}f}".rstrip("0").rstrip(".") if round(v, places) else "0" for v in values)


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    positions, uvs, triangles = read_mesh(sys.argv[1])
    connections = read_connections(sys.argv[2])
    # Counter-clockwise seen from outside, as Three.js takes a front face: the
    # triangles round the tip of the nose (point 4) must face +z.
    def facing(t):
        a, b, c = (positions[i] for i in t)
        u = [b[k] - a[k] for k in range(3)]
        v = [c[k] - a[k] for k in range(3)]
        return u[0] * v[1] - u[1] * v[0]
    if sum(facing(t) for t in triangles if 4 in t) < 0:
        triangles = [[t[0], t[2], t[1]] for t in triangles]
    mean_v = lambda ids: sum(uvs[i][1] for i in ids) / len(ids)

    def one_loop(name):
        loops = [p for p, closed in paths_of(connections[name]) if closed]
        if len(loops) != 1:
            raise SystemExit(f"FACEMESH_{name}: expected one closed outline, got {len(loops)}")
        return loops[0]

    def brow(name):
        lines = [p for p, closed in paths_of(connections[name]) if not closed]
        if len(lines) != 2:
            raise SystemExit(f"FACEMESH_{name}: expected two lines, got {len(lines)}")
        upper, lower = sorted(lines, key=mean_v)
        # Both from the end nearer the nose (the middle of the face, u = 0.5).
        towards = lambda line: line if abs(uvs[line[0]][0] - 0.5) < abs(uvs[line[-1]][0] - 0.5) else line[::-1]
        return towards(upper), towards(lower)

    lips = [p for p, closed in paths_of(connections["LIPS"]) if closed]
    if len(lips) != 2:
        raise SystemExit(f"FACEMESH_LIPS: expected two closed outlines, got {len(lips)}")
    span = lambda ids: max(uvs[i][1] for i in ids) - min(uvs[i][1] for i in ids)
    lips_outer, lips_inner = sorted(lips, key=span, reverse=True)
    right_eye = one_loop("RIGHT_EYE")
    left_eye = one_loop("LEFT_EYE")
    oval = one_loop("FACE_OVAL")
    right_brow = brow("RIGHT_EYEBROW")
    left_brow = brow("LEFT_EYEBROW")
    right_iris = one_loop("RIGHT_IRIS")
    left_iris = one_loop("LEFT_IRIS")

    # The triangles that close each eye and the mouth: every corner on the
    # outline, and the middle inside it.
    def closing(ring):
        on = set(ring)
        polygon = [uvs[i] for i in ring]
        found = []
        for t in triangles:
            if all(i in on for i in t):
                middle = (sum(uvs[i][0] for i in t) / 3, sum(uvs[i][1] for i in t) / 3)
                if inside(middle, polygon):
                    found.append(t)
        return found

    eyes = closing(right_eye) + closing(left_eye)
    mouth = closing(lips_inner)
    holes = {tuple(t) for t in eyes + mouth}
    face = [t for t in triangles if tuple(t) not in holes]
    if not eyes or not mouth:
        raise SystemExit("no triangles found inside the eyes or between the lips")

    ids = lambda values: ", ".join(str(v) for v in values)
    flat = lambda tris: ", ".join(str(i) for t in tris for i in t)
    out = f"""// MediaPipe's canonical face: the mean face that the face landmarker's
// 468 points belong to, in centimetres (x across to the face's left, y up,
// z out of the face towards whoever looks at it), with a texture coordinate
// for each point (u across to the face's left, v down) and the triangles
// between them; and the outlines MediaPipe names.
//
// Written by scripts/canonical_face.py from MediaPipe v0.10.35 (commit
// {SOURCE[:12]}): mediapipe/modules/face_geometry/data/
// geometry_pipeline_metadata_landmarks.pbtxt and
// mediapipe/python/solutions/face_mesh_connections.py. Do not edit by hand.
//
// Copyright 2020 The MediaPipe Authors. Licensed under the Apache License,
// Version 2.0 (the "License"); you may not use this file except in
// compliance with the License. You may obtain a copy of the License at
// http://www.apache.org/licenses/LICENSE-2.0. Unless required by applicable
// law or agreed to in writing, software distributed under the License is
// distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
// KIND, either express or implied. See the License for the specific language
// governing permissions and limitations under the License.

/** The face's points (not the irises): 468. */
export const FACE_POINTS = 468;
/** With the irises (a middle and four round each): 478, as the landmarker gives them. */
export const FACE_POINTS_WITH_IRISES = 478;

/** Where each point lies on the mean face, in centimetres: x, y, z for each of the 468. */
export const CANONICAL_POSITIONS: readonly number[] = [{numbers((c for p in positions for c in p), 4)}];

/** Each point's texture coordinate: u, v for each of the 468 (u across to the face's left, v down, both 0 to 1). */
export const CANONICAL_UVS: readonly number[] = [{numbers((c for p in uvs for c in p), 5)}];

/** The triangles of the face, its eyes and mouth left open: three points each, facing out of the face. */
export const FACE_TRIANGLES: readonly number[] = [{flat(face)}];

/** The triangles that close the eyes, right then left. */
export const EYE_TRIANGLES: readonly number[] = [{flat(eyes)}];

/** The triangles that close the mouth, between the lips. */
export const MOUTH_TRIANGLES: readonly number[] = [{flat(mouth)}];

/**
 * Outlines of the face's parts, as MediaPipe names them: closed ones are
 * listed once round (the first point is not repeated at the end). Left and
 * right are the face's own, as MediaPipe has them: the right eye is on the
 * left of a picture of someone facing the camera.
 */
export const FACE_PARTS = {{
  /** The lips' outer edge, closed. */
  lipsOuter: [{ids(lips_outer)}],
  /** Where the lips meet, closed: the mouth's opening. */
  lipsInner: [{ids(lips_inner)}],
  rightEye: [{ids(right_eye)}],
  leftEye: [{ids(left_eye)}],
  /** A brow's upper and lower edge, each from the end nearer the nose. */
  rightBrowUpper: [{ids(right_brow[0])}],
  rightBrowLower: [{ids(right_brow[1])}],
  leftBrowUpper: [{ids(left_brow[0])}],
  leftBrowLower: [{ids(left_brow[1])}],
  /** Round each iris (its middle is 468 for the right, 473 for the left). */
  rightIris: [{ids(right_iris)}],
  leftIris: [{ids(left_iris)}],
  /** The face's outline. */
  oval: [{ids(oval)}],
}} as const;
"""
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(out, encoding="utf-8")
    print(f"{OUT.relative_to(ROOT)}: {len(positions)} points, {len(face)} triangles, eyes {len(eyes)}, mouth {len(mouth)}")


if __name__ == "__main__":
    main()
