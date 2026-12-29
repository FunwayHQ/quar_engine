"""The page on how QUAR is built, from site/architecture.html, for scripts/build-site.py.

    site/architecture.html        its fields, then its text as HTML, with a
                                  `<!-- figure: name -->` line where each drawing goes
    site/tutorials/layout.html    the reading layout, shared with the tutorials

What is written: docs/architecture/index.html, with `?v=0` references
(stamped by build-site.py).

The drawings are made here (FIGURES), as SVG written into the page: boxes,
the bands they sit in, and arrows from what uses to what is used. They are
styled by quar-tutorials.css (`.arch-*`), so they take the site's colours and
its font, and they need no script. A box's words are given line by line;
text between backticks is set in the mono, as code is. The site tests hold
that every line lies inside its box, that no two boxes overlap and that no
arrow's label lies on a box: change a drawing, and run them.

Its fields:

    title        the page's title: the browser's tab, search results, link previews
    heading      its one h1
    summary      the line under the heading
    description  for search results and link previews (at most 200 characters)
    published    the day it was first published, YYYY-MM-DD
    checked      the day what it says was last checked against the code, YYYY-MM-DD:
                 shown under the heading, and given in its structured data
"""
import datetime
import html
import re

import site_found
from site_tutorials import TutorialError, inline, page_layout, plain, read_front

FIELDS = {"title", "heading", "summary", "description", "published", "checked"}
MONTHS = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
]
PATH = "architecture/"


def escape(text):
    return html.escape(text, quote=True)


# ------------------------------------------------------------- drawing


# A box's words: the title's baseline 25 below its top, the first line's 20
# below that, then 18 apart, and 13 under the last.
def box_height(lines):
    return 40 if not lines else 58 + 18 * (len(lines) - 1)


def words(text):
    """A line's text as SVG: what is between backticks set as code."""
    out = []
    for index, part in enumerate(text.split("`")):
        if not part:
            continue
        out.append(f'<tspan class="arch-code">{escape(part)}</tspan>' if index % 2 else escape(part))
    return "".join(out)


class Box:
    def __init__(self, x, y, w, h):
        self.x, self.y, self.w, self.h = x, y, w, h

    @property
    def top(self):
        return self.y

    @property
    def bottom(self):
        return self.y + self.h

    @property
    def left(self):
        return self.x

    @property
    def right(self):
        return self.x + self.w

    @property
    def middle(self):
        return self.x + self.w / 2

    @property
    def centre(self):
        return self.y + self.h / 2


class Figure:
    """One drawing: `title` and `desc` are what it says to someone who cannot see it."""

    def __init__(self, name, width, height, title, desc):
        self.name, self.width, self.height = name, width, height
        self.title, self.desc = title, desc
        self.under, self.parts, self.over = [], [], []

    def band(self, x, y, w, h, label, align="start", at=None):
        """A layer: a faint ground with its name at its top left (or right, `align` end; or from `at`)."""
        lx = at if at is not None else x + 14 if align == "start" else x + w - 14
        self.under.append(
            f'<g class="arch-band"><rect x="{x}" y="{y}" width="{w}" height="{h}" rx="14"/>'
            f'<text class="arch-band-label" x="{lx}" y="{y + 22}" text-anchor="{align}">{words(label)}</text></g>'
        )
        return Box(x, y, w, h)

    def box(self, x, y, w, title, lines=(), kind="", h=None):
        """A part, with its title and lines of words. `kind`: '' (QUAR's), engine,
        theirs (another project's), browser (the browser's own), maybe (only now
        and then), or several of them."""
        h = h or box_height(lines)
        text = [f'<text class="arch-title" x="{x + 13}" y="{y + 25}">{words(title)}</text>']
        for index, line in enumerate(lines):
            text.append(f'<text class="arch-line" x="{x + 13}" y="{y + 45 + 18 * index}">{words(line)}</text>')
        classes = " ".join(["arch-box", *kind.split()])
        self.parts.append(
            f'<g class="{classes}"><rect x="{x}" y="{y}" width="{w}" height="{h}" rx="9"/>{"".join(text)}</g>'
        )
        return Box(x, y, w, h)

    def pills(self, x, y, names, lead=None, gap=8):
        """A row of names, each in a pill of its own, after `lead` if given."""
        out = []
        if lead:
            out.append(f'<text class="arch-line" x="{x}" y="{y + 18}">{words(lead)}</text>')
            x += 8.2 * len(lead) + 10
        for name in names:
            w = round(7.6 * len(name) + 24)
            out.append(
                f'<g class="arch-pill"><rect x="{x}" y="{y}" width="{w}" height="26" rx="13"/>'
                f'<text x="{x + w / 2}" y="{y + 17.5}" text-anchor="middle">{escape(name)}</text></g>'
            )
            x += w + gap
        self.parts.append("".join(out))

    def arrow(self, points, label=None, at=None, anchor="start", kind="", both=False):
        """A line from the first point to the last, its head at the last (and at
        the first too where `both`), with `label` at `at` (lines split on `/`)."""
        d = "M " + " L ".join(f"{px:g} {py:g}" for px, py in points)
        heads = "" if "bus" in kind.split() else f' marker-end="url(#{self.name}-head)"'
        if both:
            heads += f' marker-start="url(#{self.name}-head)"'
        classes = " ".join(["arch-arrow", *kind.split()])
        self.parts.insert(0, f'<path class="{classes}" d="{d}"{heads}/>')
        if label:
            self.label(at, label, anchor)

    def label(self, at, label, anchor="start"):
        lx, ly = at
        for index, line in enumerate(label.split(" / ")):
            self.over.append(
                f'<text class="arch-label" x="{lx}" y="{ly + 16 * index}" text-anchor="{anchor}">{words(line)}</text>'
            )

    def note(self, x, y, lines, anchor="start"):
        for index, line in enumerate(lines):
            self.over.append(
                f'<text class="arch-note" x="{x}" y="{y + 18 * index}" text-anchor="{anchor}">{words(line)}</text>'
            )

    def axes(self, x, y, arms):
        """A set of axes at (x, y): each arm (dx, dy, its name, where the name goes)."""
        out = [f'<circle class="arch-origin" cx="{x}" cy="{y}" r="3.5"/>']
        for dx, dy, name, (nx, ny) in arms:
            out.append(
                f'<path class="arch-axis" d="M {x} {y} L {x + dx} {y + dy}" marker-end="url(#{self.name}-axis)"/>'
                f'<text class="arch-axis-name" x="{x + nx}" y="{y + ny}" text-anchor="middle">{words(name)}</text>'
            )
        self.parts.append("".join(out))

    def svg(self):
        name = self.name
        return (
            f'<svg class="arch-svg" viewBox="0 0 {self.width} {self.height}" width="{self.width}" '
            f'height="{self.height}" role="img" aria-labelledby="{name}-title {name}-desc">'
            f'<title id="{name}-title">{escape(self.title)}</title>'
            f'<desc id="{name}-desc">{escape(self.desc)}</desc>'
            "<defs>"
            f'<marker id="{name}-head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" '
            'orient="auto-start-reverse"><path class="arch-head" d="M 0 0 L 10 5 L 0 10 z"/></marker>'
            f'<marker id="{name}-axis" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" '
            'orient="auto"><path class="arch-axis-head" d="M 0 0 L 10 5 L 0 10 z"/></marker>'
            "</defs>"
            + "".join(self.under + self.parts + self.over)
            + "</svg>"
        )


# ----------------------------------------------------------- the drawings


def layers():
    f = Figure(
        "layers", 820, 1000,
        "The layers: your page, the SDK, its back ends, the engine and the browser",
        "A page written with Three.js, A-Frame or React Three Fiber uses one object of the SDK, the AR "
        "session: directly, through the A-Frame components, or through the React layer. Beside it stand "
        "four optional modules, each a file of its own: quar-face.js for faces, quar-hands.js for hands, "
        "quar-shoes.js for the shoes on a person's feet and quar-geo.js for places on a map, which also asks the browser itself for "
        "the phone's GPS and compass. The session runs on one of four back "
        "ends, chosen when it starts: the engine back end, which uses QUAR's engine in WebAssembly and the "
        "browser's camera and motion sensors; the WebXR back end, which uses the browser's own AR through "
        "the WebXR Device API; the preview, a made-up room for a desk; and VR, the same room drawn all round "
        "in a headset's VR view through WebXR, for a headset whose browser has no AR. The engine offers four handles: "
        "the 6DoF tracker, the QR code detector, the image target detector and the lighting estimator.",
    )
    slot = [12, 214, 416, 618]
    w = 188

    f.band(0, 0, 820, 112, "Your page", "end")
    three = f.box(slot[0], 38, w, "Three.js r187", ["a scene, a renderer"], "theirs")
    aframe = f.box(slot[1], 38, w, "A-Frame 1.8", ["entities, components"], "theirs")
    react = f.box(slot[2], 38, w, "React Three Fiber", ["React 19, a canvas"], "theirs")
    f.note(slot[3] + 4, 62, ["Each draws with Three.js:", "the SDK is handed the", "page's own copy."])

    f.band(0, 132, 820, 430, "The SDK, in TypeScript", "end")
    components = f.box(slot[1], 168, w, "A-Frame components", ["`registerAFrame`:", "`quar-ar`, `quar-hold`, …"])
    layer = f.box(slot[2], 168, w, "React layer", ["`quar-engine/react`:", "`createAR`, `<Held>`, …"])
    modules = f.box(slot[3], 168, w, "Optional modules",
                    ["`quar-face.js`: faces", "`quar-hands.js`: hands", "`quar-shoes.js`: feet",
                     "`quar-geo.js`: the map"], "maybe")
    session = f.box(
        12, 290, 762, "`ARSession`: one AR session, written once",
        ["`create` · `start` · `onFrame` · `hitTest` · `hold` · `surfaces` · `floor` · `up` · `units` · `photo`"],
        h=104,
    )
    f.pills(25, 354, ["Gestures", "Coaching", "XRPanel", "RoomOccluder", "TargetAnchor", "DistanceCheck"], lead="Beside it:")

    f.note(160, 424, ["One, chosen when it starts:"])
    end_w = 246
    ends = [12, 270, 528]
    engine_end = f.box(ends[0], 440, end_w, "The engine back end",
                       ["QUAR's own tracker, for a", "phone with a camera; in a", "worker on Chromium's browsers"])
    webxr_end = f.box(ends[1], 440, end_w, "The WebXR back end",
                      ["the browser's own AR: ARCore", "on Android, or a headset's", "own browser"])
    preview_end = f.box(ends[2], 440, end_w, "The preview, or VR",
                        ["a made-up room, behind the", "page at a desk, or all round", "in a headset's VR view"])

    f.arrow([(three.middle, three.bottom), (three.middle, session.top)], "directly", (three.middle + 10, 216))
    f.arrow([(aframe.middle, aframe.bottom), (aframe.middle, components.top)])
    f.arrow([(react.middle, react.bottom), (react.middle, layer.top)])
    f.arrow([(components.middle, components.bottom), (components.middle, session.top)])
    f.arrow([(layer.middle, layer.bottom), (layer.middle, session.top)])
    f.arrow([(modules.middle, modules.bottom), (modules.middle, session.top)])
    for end in (engine_end, webxr_end, preview_end):
        f.arrow([(end.middle, session.bottom), (end.middle, end.top)])

    f.band(0, 640, 400, 360, "QUAR Engine, in WebAssembly", "end")
    tracker = f.box(12, 676, 376, "`Tracker6DoFHandle`",
                    ["the camera's pose, the map, surfaces,", "hit tests, anchors, up, metres"], "engine")
    qr = f.box(12, 764, 376, "`QrDetectorHandle`", ["QR codes found, read and placed"], "engine")
    picture = f.box(12, 834, 376, "`ImageTargetDetectorHandle`", ["pictures, flat or round a bottle"], "engine")
    f.box(12, 904, 376, "`LightingEstimatorHandle`", ["the light, from the picture"], "engine")
    f.note(14, 984, ["under 300 KB as the site sends it"])

    # Its name stands clear of the line that comes down the right edge.
    f.band(420, 640, 400, 360, "The browser", "end", at=session.right)
    sensors = f.box(432, 676, 166, "Camera, sensors", ["`getUserMedia`,", "`devicemotion`, …"], "browser")
    webxr = f.box(610, 676, 164, "WebXR", ["`immersive-ar` or", "`-vr`, hit tests, …"], "browser")
    f.box(432, 764, 342, "WebGL, WebAssembly, workers", ["what every back end draws and runs on"], "browser")
    where = f.box(432, 862, 342, "GPS, compass", ["`geolocation`, `deviceorientationabsolute`"], "browser")

    f.arrow([(engine_end.middle, engine_end.bottom), (engine_end.middle, tracker.top)],
            "frames, readings", (engine_end.middle - 10, 596), "end")
    f.arrow([(engine_end.right - 30, engine_end.bottom), (engine_end.right - 30, 620), (sensors.middle - 30, 620),
             (sensors.middle - 30, sensors.top)], "camera, sensors", (300, 612))
    f.arrow([(webxr_end.middle + 40, webxr_end.bottom), (webxr_end.middle + 40, 596), (webxr.middle - 20, 596),
             (webxr.middle - 20, webxr.top)], "a WebXR session", (560, 588))
    # The map module asks the browser itself, beside the session.
    edge = 790
    f.arrow([(edge, modules.bottom), (edge, 842), (where.right - 50, 842), (where.right - 50, where.top)],
            "`quar-geo.js`", (edge - 8, 612), "end")
    del qr, picture
    return f


def modules():
    f = Figure(
        "modules", 820, 610,
        "The optional modules: faces, hands and feet",
        "Three files a page loads only if it needs them. Each looks at camera frames: the face module at "
        "the front camera through a session of its own, the hands module at the AR session's frames or a "
        "face session's, and the shoes module at the AR session's. Each hands them to a model of Google's, "
        "hosted with the site: the face and hand landmarkers in MediaPipe 0.10.35, on the page, and "
        "Objectron, for shoes, in a worker. The module then places what was found, steadies it, and gives the "
        "page ways to put things on it.",
    )
    xs = [0, 279, 558]
    bw, inner = 262, 238

    sources = [
        f.box(xs[0] + 12, 12, inner, "The front camera", ["a session of its own,", "`FaceSession`, mirrored"], "browser"),
        f.box(xs[1] + 12, 12, inner, "Either camera", ["the AR session's frames, or", "a face session's, no faces"],
              "browser"),
        f.box(xs[2] + 12, 12, inner, "The back camera", ["the AR session's frames; on", "WebXR, its camera picture"],
              "browser"),
    ]

    f.band(0, 118, 820, 130, "Google's models, in the browser", at=110)
    models = [
        f.box(xs[0] + 12, 160, inner, "Face landmarker", ["MediaPipe's, 3.8 MB: 478", "points and 52 expressions"], "theirs"),
        f.box(xs[1] + 12, 160, inner, "Hand landmarker", ["MediaPipe's, 7.8 MB: 21", "points for each hand"], "theirs"),
        f.box(xs[2] + 12, 160, inner, "Objectron", ["in a worker, 5.2 MB: a box", "round each shoe"],
              "theirs"),
    ]

    files = [
        ("`quar-face.js`, 23 KB",
         ("Placed", ["the pose from MediaPipe's", "matrix; the points in metres,", "as on an average face"]),
         ("For the page", ["`attach` to a point, `FaceMesh`,", "`FaceOccluder`; `quar-face-*`"])),
        ("`quar-hands.js`, 14 KB",
         ("Placed and steadied", ["fitted to the lines of sight", "through the 21 points, and", "filtered in the world"]),
         ("For the page", ["`attach` at the wrist, palm or", "a finger's; `HandOccluder`"])),
        ("`quar-shoes.js`, 17 KB",
         ("Placed and steadied", ["set on the session's floor, left", "told from right, held where it", "stands; the leg found"]),
         ("For the page", ["`WornShoe`, in under the", "trousers; `onStep`"])),
    ]
    work, given = [], []
    for x, (label, (title, lines), (title2, lines2)) in zip(xs, files):
        f.band(x, 268, bw, 270, label, "end")
        work.append(f.box(x + 12, 310, inner, title, lines))
        given.append(f.box(x + 12, 434, inner, title2, lines2))

    for source, model, done, out in zip(sources, models, work, given):
        at = source.x + 44
        f.arrow([(at, source.bottom), (at, model.top)])
        f.arrow([(at, model.bottom), (at, done.top)])
        f.arrow([(at, done.bottom), (at, out.top)])
    f.note(12, 566, [
        "Neither the engine nor `quar-sdk.js` holds any of it: a page that shows no faces loads none of it.",
        "Sizes as the site sends them; MediaPipe's own WebAssembly is 3.3 MB more, one for the first two.",
    ])
    return f


def frame():
    f = Figure(
        "frame", 820, 960,
        "One frame through the engine",
        "Into the engine, raw: the camera's frame with its capture time, the gyroscope's rates, the "
        "orientation sensor and the accelerometer. Each frame: the picture made grey with a pyramid; the "
        "points followed by optical flow, led by the gyroscope in a brisk turn; new corners; the motion "
        "since the keyframe, a turn alone or a turn and travel, with the gyroscope weighed against the "
        "matches; the camera fitted to the map; from metres on, the last twelve places solved together with "
        "the two motion sensors; the map kept up; the place found again when the tracker is "
        "adrift; surfaces, up and metres; the anchors moved with the map. The map is kept between frames. "
        "Out of it come the pose and what a page reads.",
    )
    inputs_x, inputs_w = 12, 190
    steps_x, steps_w = 246, 332
    map_x, map_w = 622, 186
    f.note(inputs_x + 2, 22, ["In, raw"])
    f.note(steps_x + 2, 22, ["Each frame"])
    f.note(map_x + 2, 22, ["Kept between frames"])

    y = 40
    steps = []
    for title, lines, kind in [
        ("1. Grey, and a pyramid", ["the engine's own grey; 3 levels"], ""),
        ("2. Follow the points", ["pyramidal Lucas-Kanade, led by", "the gyroscope in a brisk turn"], ""),
        ("3. New corners", ["FAST-9 on a grid, up to 150"], ""),
        ("4. Motion since the keyframe", ["a turn alone, or a turn and travel", "(five-point, in MSAC), with the",
                                          "gyroscope weighed against the matches"], ""),
        ("5. The camera on the map", ["fitted to the mapped points, its", "turn held to the gyroscope's"], ""),
        ("6. Camera and sensors together", ["the last 12 places, solved with what", "both motion sensors said between;",
                                            "leads once the world is in metres"], ""),
        ("7. Keep the map", ["place new points; find lost ones", "anywhere in the picture; join its", "parts; spread a correction"], ""),
        ("8. Find its place again", ["only when adrift: described", "corners, P3P, then a try-out"], "maybe"),
        ("9. Surfaces, up and metres", ["floors, tables, walls every 6", "frames; up from the orientation;",
                                        "metres from the accelerometer"], ""),
        ("10. Anchors", ["moved with the part they stand on"], ""),
    ]:
        steps.append(f.box(steps_x, y, steps_w, title, lines, kind))
        y = steps[-1].bottom + 22
    for above, below in zip(steps, steps[1:]):
        f.arrow([(above.middle, above.bottom), (above.middle, below.top)])

    camera = f.box(inputs_x, steps[0].y, inputs_w, "Camera frame", ["RGBA, with its time"], "browser")
    gyro = f.box(inputs_x, steps[3].y + 9, inputs_w, "Gyroscope", ["its rates, as the browser", "gives them"], "browser")
    accel = f.box(inputs_x, steps[8].y - 40, inputs_w, "Accelerometer", ["with and without gravity"], "browser")
    orientation = f.box(inputs_x, steps[8].y + 36, inputs_w, "Orientation", ["alpha, beta, gamma"], "browser")

    f.arrow([(camera.right, steps[0].centre), (steps[0].left, steps[0].centre)])
    trunk = 224
    f.arrow([(gyro.right, gyro.centre), (steps[3].left, gyro.centre)])
    f.arrow([(trunk, gyro.centre), (trunk, steps[1].centre), (steps[1].left, steps[1].centre)])
    f.arrow([(trunk, gyro.centre), (trunk, steps[4].centre), (steps[4].left, steps[4].centre)])
    f.arrow([(trunk, gyro.centre), (trunk, steps[5].centre - 8), (steps[5].left, steps[5].centre - 8)])
    f.arrow([(accel.right, accel.centre), (trunk, accel.centre), (trunk, steps[8].centre - 8),
             (steps[8].left, steps[8].centre - 8)])
    f.arrow([(trunk, accel.centre), (trunk, steps[5].centre + 8), (steps[5].left, steps[5].centre + 8)])
    f.arrow([(orientation.right, orientation.centre), (trunk, orientation.centre), (trunk, steps[8].centre + 8),
             (steps[8].left, steps[8].centre + 8)])

    store = f.box(map_x, steps[4].y, map_w, "The map",
                  ["up to 3,000 points,", "in parts, each with a", "piece of picture and", "a description; the", "last 900 keyframes"],
                  h=steps[9].bottom - steps[4].y)
    for step in steps[4:]:
        f.arrow([(step.right, step.centre), (store.left, step.centre)], both=True)

    out = f.box(steps_x, steps[9].bottom + 40, map_x + map_w - steps_x, "Out, for the page",
                ["the pose, camera to world · `frame_report()` · `surfaces()`", "`hit_test(x, y)` · `anchor_pose(id)` · `get_up()` · `units()`"])
    f.arrow([(steps[9].middle, steps[9].bottom), (steps[9].middle, out.top)])
    f.height = out.bottom + 4
    return f


def threads():
    f = Figure(
        "threads", 820, 792,
        "The engine back end on two threads",
        "On the page's thread: each new camera frame, from requestVideoFrameCallback, is handed over "
        "unread as a VideoFrame, and the motion readings are posted as they come. In a worker: one queue "
        "keeps the readings in their order and takes one frame at a time; the frame is read, averaged down "
        "to 640 pixels along its longer side, and tracked. The result goes back to the page, where "
        "TrackerWorker answers between frames, Levelling turns the engine's world into the session's, held "
        "things are put on their anchors, the frame tracked is shown with its pose, and the page's onFrame "
        "runs before Three.js draws. On Safari the whole of it runs on the page.",
    )
    f.band(0, 0, 400, 792, "The page")
    f.band(420, 0, 400, 792, "A worker, on Chromium's browsers")
    x_page, x_worker, w = 12, 432, 376

    picture = f.box(x_page, 40, w, "The camera's picture",
                    ["each new frame from", "`requestVideoFrameCallback`,", "handed over unread: a `VideoFrame`"])
    sensors = f.box(x_page, 152, w, "Sensor readings",
                    ["`devicemotion`, `deviceorientation`:", "posted as they come, untouched"])

    queue = f.box(x_worker, 96, w, "One queue",
                  ["readings in the order they came;", "one frame at a time, the rest let go"])
    read = f.box(x_worker, 190, w, "Read the frame", ["its brightness, averaged down to", "640 along its longer side"])
    track = f.box(x_worker, 284, w, "`Tracker6DoFHandle`",
                  ["`process_frame_at`, with the", "readings pushed before it"], "engine")
    result = f.box(x_worker, 378, w, "The result",
                   ["the pose, surfaces, anchors, the hit", "tests asked for, up, metres"])

    answers = f.box(x_page, 400, w, "`TrackerWorker`",
                    ["the worker's side on the page: hit", "tests answered from the last result"])
    level = f.box(x_page, 494, w, "`Levelling`", ["the engine's world turned to the session's"])
    held = f.box(x_page, 570, w, "Held things", ["each on one of the engine's anchors"])
    backdrop = f.box(x_page, 646, w, "`CameraBackdrop`", ["the frame tracked, shown with its pose"])
    draw = f.box(x_page, 722, w, "`onFrame`, then the draw", ["the page's own work, then Three.js"])

    f.arrow([(picture.right, picture.centre), (410, picture.centre), (410, queue.y + 26), (queue.left, queue.y + 26)])
    f.arrow([(sensors.right, sensors.centre), (410, sensors.centre), (410, queue.y + 54), (queue.left, queue.y + 54)])
    for above, below in [(queue, read), (read, track), (track, result)]:
        f.arrow([(above.middle, above.bottom), (above.middle, below.top)])
    f.arrow([(result.left, result.centre), (410, result.centre), (410, answers.centre), (answers.right, answers.centre)])
    for above, below in [(answers, level), (level, held), (held, backdrop), (backdrop, draw)]:
        f.arrow([(above.middle, above.bottom), (above.middle, below.top)])
    f.note(x_page + 2, 276, ["On Safari all of this runs on the page:", "each frame is read into pixels there",
                             "and handed to the engine."])
    f.note(x_worker + 2, 490, ["A worker that has not loaded the", "engine in 15 s leaves the tracker",
                               "to the page."])
    return f


def world():
    f = Figure(
        "world", 820, 430,
        "From the engine's world to the session's",
        "The engine's world has the axes of computer vision: x to the right, y down, z ahead, with its "
        "origin where the camera was in the first frame. Its y and z are flipped to give Three.js's axes, "
        "still tilted as the phone was held, and the world is then turned so that up, from the orientation "
        "sensor, is +y. The session's world has y up along gravity, its origin where the phone started and "
        "minus z the way it faced then, level, in metres once they are measured. The browser's own AR gives "
        "a world like it, already in metres.",
    )
    w, y = 216, 36
    xs = [12, 302, 592]
    panels = [
        f.box(xs[0], y, w, "The engine's world", ["computer vision's axes,", "its origin the first", "frame's camera"],
              "engine", h=300),
        f.box(xs[1], y, w, "Flipped", ["Three.js's axes, still", "tilted as the phone", "was held"], h=300),
        f.box(xs[2], y, w, "The session's world", ["level, its origin where", "the phone started, −z", "the way it faced"],
              h=300),
    ]
    centre_y = y + 200
    f.axes(xs[0] + 84, centre_y, [(64, 0, "x", (78, 5)), (0, 64, "y", (16, 64)), (44, -40, "z, ahead", (64, -50))])
    f.axes(xs[1] + 96, centre_y, [(64, 0, "x", (78, 5)), (0, -64, "y", (14, -56)), (-44, 40, "z", (-56, 54))])
    f.axes(xs[2] + 96, centre_y, [(64, 0, "x", (78, 5)), (0, -64, "y, up", (30, -58)), (-44, 40, "z", (-56, 54))])
    f.arrow([(panels[0].right + 6, centre_y), (panels[1].left - 6, centre_y)], "flip y / and z",
            ((panels[0].right + panels[1].left) / 2, centre_y + 28), "middle")
    f.arrow([(panels[1].right + 6, centre_y), (panels[2].left - 6, centre_y)], "turn up / to +y",
            ((panels[1].right + panels[2].left) / 2, centre_y + 28), "middle")
    f.note(12, 376, [
        "Units: the engine's own (a typical point 1.5 away), until the accelerometer has measured metres.",
        "The browser's own AR: its `local` space as it is, in metres. The made-up room: in metres.",
        "`scaleFrom` says what sizes go by: metres, the phone's height above the floor, or the scene.",
    ])
    return f


def delivery():
    f = Figure(
        "delivery", 820, 500,
        "How the engine and the SDK reach a page",
        "The Rust crate in src/ is built by wasm-pack into docs/pkg: the engine's JavaScript, its "
        "WebAssembly and its types. The TypeScript in sdk/src/ is built by rollup into docs/assets: "
        "quar-sdk.js and its types, and the four optional modules: quar-face.js, quar-hands.js, "
        "quar-shoes.js and quar-geo.js; and by npm pack into the "
        "package quar-engine, with the engine copied in. The contract in sdk/src/contract/ checks the SDK "
        "against the engine's types. The site, engine.quar.pro, serves docs/; the tutorials' zips are put "
        "together from it in the browser; the plugin for Claude Code and Codex has get-quar.mjs copy the "
        "session and the engine into a site; npm install is to come.",
    )
    f.note(14, 22, ["Written"])
    f.note(256, 22, ["Built"])
    f.note(578, 22, ["Where it goes"])

    crate = f.box(12, 40, 180, "`src/`", ["the Rust crate", "`quar-engine` 0.7.4"], "engine")
    sdk = f.box(12, 170, 180, "`sdk/src/`", ["TypeScript: the", "session, the React", "layer, the modules"])
    f.box(12, 304, 180, "`sdk/src/contract/`", ["fails the type check", "where the SDK and", "the engine's types", "differ"])

    pkg = f.box(262, 40, 272, "`docs/pkg/`", ["`quar_engine.js`, its", "WebAssembly and its types"], "engine")
    assets = f.box(262, 156, 272, "`docs/assets/`", ["`quar-sdk.js` and its types;", "`quar-face.js`, `quar-hands.js`,", "`quar-shoes.js`, `quar-geo.js`"])
    package = f.box(262, 300, 272, "The package `quar-engine`",
                    ["`dist/`, `react`, `load`, `worker`,", "and the engine, copied in", "from `docs/pkg/`"])

    site = f.box(576, 40, 232, "engine.quar.pro", ["GitHub Pages: the demos", "and the tutorials"])
    zips = f.box(576, 128, 232, "The tutorials' zips", ["the starter and five more,", "put together in the browser"])
    plugin = f.box(576, 216, 232, "The plugin", ["for Claude Code and Codex:", "`get-quar.mjs` copies the", "session and the engine"])
    npm = f.box(576, 323, 232, "npm", ["`npm install quar-engine`:", "not published yet"], "maybe")

    f.arrow([(crate.right, 78), (pkg.left, 78)], "wasm-pack", (227, 70), "middle")
    f.arrow([(sdk.right, 194), (assets.left, 194)], "rollup", (227, 186), "middle")
    f.arrow([(sdk.right, 250), (228, 250), (228, package.centre), (package.left, package.centre)],
            "npm pack", (222, 288), "end")
    bus = 555
    f.arrow([(pkg.right, pkg.centre), (bus, pkg.centre)], kind="bus")
    f.arrow([(assets.right, assets.centre), (bus, assets.centre)], kind="bus")
    f.arrow([(bus, pkg.centre), (bus, plugin.centre)], kind="bus")
    for target in (site, zips, plugin):
        f.arrow([(bus, target.centre), (target.left, target.centre)])
    f.arrow([(package.right, npm.centre), (npm.left, npm.centre)], kind="maybe")
    f.note(12, 466, [
        "Hosted beside them, and never fetched from anywhere else: Three.js r187, A-Frame 1.8,",
        "Google's MediaPipe 0.10.35 for faces and hands, and World Labs' Spark 2.4.0 for splats.",
    ])
    return f


FIGURES = {figure.name: figure for figure in (layers(), modules(), frame(), threads(), world(), delivery())}


def figure_html(name, caption):
    figure = FIGURES[name]
    return (
        f'<figure class="arch-figure" id="figure-{name}">'
        f'<div class="arch-scroll" tabindex="0" role="group" aria-labelledby="caption-{name}">{figure.svg()}</div>'
        f'<figcaption id="caption-{name}">{caption}</figcaption>'
        "</figure>"
    )


# ------------------------------------------------------------- the page


def day(fields, field):
    try:
        return datetime.date.fromisoformat(fields[field])
    except ValueError:
        raise TutorialError(f"architecture.html: `{field}:` should be a day as YYYY-MM-DD, not {fields[field]!r}") from None


def read(root):
    path = root / "site" / "architecture.html"
    fields, body = read_front(path)
    missing = sorted(FIELDS - set(fields))
    if missing:
        raise TutorialError(f"{path.name}: no `{missing[0]}:` line")
    unknown = sorted(set(fields) - FIELDS)
    if unknown:
        raise TutorialError(f"{path.name}: unknown field(s) {', '.join(unknown)}")
    if day(fields, "checked") < day(fields, "published"):
        raise TutorialError(f"{path.name}: checked before it was published")
    return fields, "\n".join(body)


FIGURE_LINE = re.compile(r"^[ \t]*<!-- figure: (\w+) -->\n<figcaption>(.*?)</figcaption>[ \t]*$", re.M | re.S)


def text_with_figures(body):
    """The body with each `<!-- figure: name -->` line, and the caption after it, drawn."""
    used = []

    def drawn(match):
        name = match.group(1)
        if name not in FIGURES:
            raise TutorialError(f"architecture.html: no figure called {name!r} (there are {', '.join(FIGURES)})")
        used.append(name)
        return figure_html(name, match.group(2).strip())

    text = FIGURE_LINE.sub(drawn, body)
    if "<!-- figure:" in text:
        raise TutorialError("architecture.html: a `<!-- figure: name -->` line wants a `<figcaption>` on the line after it")
    unused = [name for name in FIGURES if name not in used]
    if unused:
        raise TutorialError(f"architecture.html: figure {unused[0]!r} is drawn but not shown")
    return text


def listing(root):
    """The page, for the sitemap and llms.txt: (path, title, description)."""
    fields, _ = read(root)
    return [(PATH, plain(fields["title"]), plain(fields["description"]))]


def build(root):
    """{path: text} for docs/architecture/index.html. Raises TutorialError."""
    layout = (root / "site" / "tutorials" / "layout.html").read_text(encoding="utf-8")
    fields, body = read(root)
    checked = day(fields, "checked")
    content = (
        '<article class="lesson architecture">'
        '<header class="lesson-head">'
        f'<p class="lesson-place">Checked against the code on <time datetime="{checked.isoformat()}">'
        f"{checked.day} {MONTHS[checked.month - 1]} {checked.year}</time></p>"
        f'<h1>{inline(fields["heading"])}</h1>'
        f'<p class="lesson-lede">{inline(fields["summary"])}</p>'
        "</header>"
        f'<div class="lesson-text">{text_with_figures(body)}</div>'
        "</article>"
    )
    found = site_found.technical_tags(
        PATH,
        plain(fields["title"]),
        plain(fields["heading"]),
        plain(fields["description"]),
        fields["published"],
        fields["checked"],
    )
    return {
        root / "docs" / "architecture" / "index.html": page_layout(
            layout, plain(fields["title"]), found, content, tutorials="../tutorials/"
        )
    }
