---
tags: [skill-creator, quar, engine]
max_turns: 60
timeout_seconds: 1500
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

I'm experimenting with the QUAR engine's tracker directly and don't want the ARSession wrapper. Please write `site/tracker.html`: it shows the phone's camera full screen, runs Tracker6DoFHandle on the frames using the gyroscope and the other motion sensors, moves a Three.js camera with the pose, prints the camera's position in Three.js coordinates on screen, and has a "Pin" button that leaves a small green sphere where the middle of the screen hits a surface. The sphere should stay on the surface even when the tracker corrects itself.
