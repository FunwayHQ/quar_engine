---
type: llm
focus: { source: file, path: site/tracker.html }
weight: 3
---

PASS if all of these hold for the page:
- It imports `Tracker6DoFHandle` from `./quar/pkg/quar_engine.js` (and awaits the module's `init` default export) and does not use `ARSession`; nothing is loaded from another server.
- `devicemotion` readings go to `push_rotation_rate(time, alpha, beta, gamma, screenAngle)` and `push_acceleration(...)`, and `deviceorientation` readings to `push_orientation(...)`, with the values exactly as the event gives them: no axis swapping, unit conversion, sign change or filtering in JavaScript.
- `DeviceMotionEvent.requestPermission` / `DeviceOrientationEvent.requestPermission` are called inside the button's tap handler before anything is awaited there (where they exist).
- Frames are drawn at the camera's own aspect ratio (not stretched to a fixed size) and handed to `process_frame_at` with a capture time from `requestVideoFrameCallback` metadata, or the current time as a fallback.
- The pose is turned into Three.js's axes by negating Y and Z: position `(t[0], -t[1], -t[2])`, quaternion `(q[0], -q[1], -q[2], q[3])`, and the same for hit positions.
- Pin calls `hit_test` with pixels of the frames given to the tracker (for example the middle of the frame), then `place_anchor`, and the sphere's position is updated from `anchor_pose` every frame rather than left where it was put.

FAIL if any of these is missing or wrong.
