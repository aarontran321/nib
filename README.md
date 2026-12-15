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

## Try the workbench

Draw a single continuous stroke and release. The dotted line is the request.
Solid blue ink follows the measured contact point. Orange dashes mark sections
that cannot be drawn. Grab either 10 × 10 × 27 cm tower to replan. A tower
cannot overlap the base or another tower. If the route fails, move the
obstruction or undo the edit.

The small controls button opens playback, orbit, examples and telemetry.
Right-drag or Shift-drag orbits directly. Scroll zooms. T toggles the overhead
view. D tries two lifts, B tries a tighter passage, Z undoes an edit and R
resets. Space pauses or replays. F opens the film and Escape returns to your
previous drawing. C toggles the controls.

## Physical model

The default `/spatial` endpoint simulates the mechanism in `spatial.xml`.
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
contacts and measured clearance before offering the run for playback.
Ink requires more than 0.01 N of nib load. Sliding drag is a smooth
approximation capped at 16% of the preceding normal load.

There is no learned policy or hardware calibration. Collision shapes
approximate the illustrated castings. The bounded overhead strategy can
miss other feasible paths. The 2,000 point and 45 second limits apply per
request. The quick backwards replay between runs is a visual rewind.
The separate planar demo uses a different, two-branch A* planner.

## Verification and capture

Run `.venv/bin/python -m pytest -q`. With the server running, run
`node test_studio.mjs` for installed Chrome checks at desktop and phone sizes.
Use `node record.mjs --stills` to inspect the edit and `node record.mjs` with
FFmpeg to write `captures/nib-spatial.mp4`. The silent 16-second film uses
the D preset, a timed camera and a single measured simulation at real speed.
Captures and dependency directories stay out of git.
