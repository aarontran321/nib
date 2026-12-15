# Nib

Draw a line directly on a 3D workbench. Drag either orange tower into
the way. The physical question is whether a simulated arm can keep the pen
on your line, lift it clear of each obstruction and resume the drawing.

## Local launch

Use Python 3.13, Node 18+ and a browser with WebGL 2.

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
npm ci --ignore-scripts
.venv/bin/python serve.py
```

Open http://127.0.0.1:8765/. The server binds to loopback and the browser
loads the renderer locally. The separate historical overhead experiment at
`/flat` uses planar physics. It also serves as a fallback when the 3D
renderer is unavailable.

## Try it

MuJoCo runs live in the browser, using DeepMind's official WebAssembly build
at 500 Hz. Nothing is pre-recorded, and you can touch everything.

- **Draw** anywhere on the sheet. Strokes queue, and the arm works through
  them. Ink appears only where the simulated nib presses the paper with more
  than 0.01 N. A faint ghost arm shows the planned pose. It becomes visible
  when the physics pulls the real arm off that plan.
- **Grab the arm** and shove it. A spring (700 N/m, capped at 160 N) pulls
  the link you hold. The controller fights back with its real torque limits,
  and the ink shows the disturbance.
- **Carry a tower.** Its route pauses while you hold it. Put it down on a
  line and the rest of the stroke re-plans around it. Push the arm through a
  tower to knock it over: both towers are free bodies with mass and friction.
- **Physics knobs** are behind the sliders button: speed, motor strength,
  stiffness, payload and pen drag. There are also pause and slow motion. The
  controller is not told about the payload, so a heavy payload makes it sag
  honestly.
- **Sound** is synthesized only from simulation signals: pen contact, hits,
  tower thuds and joint speed. M mutes it.

Keys: 1–4 pick an ink, Z undoes, Delete clears, Space pauses, S toggles slow
motion, T toggles the top view, O switches to orbit, C opens the controls.
Right-drag or two fingers orbit, and scroll or pinch zooms.

## Physical model

The live page loads `live.xml`, which is `spatial.xml` with free-body towers.
The Python `/spatial` endpoint is still the reference the browser is tested against.
The motorized base turns about vertical. A shoulder 19 cm above the worktop
and a moving elbow pitch the 40 cm and 36 cm links. A tendon constraint
levels the wrist. A separate motor drives a sliding nib. MuJoCo advances
at 500 Hz with gravity, link inertia, damping, contact and actuator limits
of 16, 24 and 12 N·m at the rotary joints and 4 N at the linear actuator.

Analytic IK produces a raised-elbow solution. The planner tests the links
and pen against both towers. For each clear section it checks an overhead
approach and exit, using a 51.5 cm wrist height for transfers. Commands are
smoothed over 49 samples. The controller combines position and velocity
feedback with compensation for the model's bias forces. The simulator checks
contacts and measured clearance. In the browser the same controller runs
live. When a tower moves, the rest of the stroke is re-planned from the pose
the arm is actually in. If no route exists, the arm stops and says so.
Ink requires more than 0.01 N of nib load. Sliding drag is a smooth
approximation capped at 16% of the preceding normal load.

There is no learned policy or hardware calibration. Collision shapes
approximate the illustrated castings. The bounded overhead strategy can
miss other feasible paths. The 2,000 point and 45 second limits apply per
request.
The separate planar demo uses a different, two-branch A* planner.

## Verification and capture

With the server running:

- `.venv/bin/python -m pytest -q` runs the Python planner and simulator.
- `node test_planner.mjs` checks that the JS planner matches Python.
- `node test_live.mjs` checks that the browser MuJoCo matches Python MuJoCo.
  The joint difference stays below 1e-16 rad, and the ink matches.
- `node test_studio.mjs` runs Chrome checks. These cover drawing, the queue,
  shoving, carrying, knock-overs and the knobs, at desktop and phone sizes.

`node record.mjs` writes a deterministic 20-second film of the live sim to
`captures/live.mp4` and keeps the previous copy as `live-previous.mp4`.
Captures and dependency directories stay out of git.
