# Nib

Draw a route on a tabletop. Move a block into the way. Can the arm still finish the stroke?

The first experiment uses a two-link horizontal robot. A drawing is a request, the planner chooses joint targets, and MuJoCo computes the motion. The key comparison is between the requested stroke and the measured tip trail. If the tip must leave the line, keep the deviation visible. If no route is found, stop and explain why.

## Roadmap

1. Measure a physical arm following a target under motor limits.
2. Turn pointer strokes into continuous joint targets.
3. Check both links against obstacles and replan through free configurations.
4. Compare the same stroke with and without a block. Export a reproducible demo.

This is motion planning and feedback control. No learned policy or physical hardware is involved.

## Run the motor test

With Python 3.13, run `python3 -m venv .venv`, then `.venv/bin/pip install -r requirements.txt` and `.venv/bin/python -m pytest -q`. The test sends two joint targets and checks the measured tip after two simulated seconds against the analytical endpoint with the nib raised (1 mm tolerance per axis).

## Draw and replay

After the setup above, run `npm ci --ignore-scripts` for the local Three.js renderer, then `.venv/bin/python serve.py` and open
http://127.0.0.1:8765/. The figure eight plays immediately. Draw a new stroke
or move the orange square. Space pauses or replays, D loads the detour, B loads the elbow test,
Z undoes the latest edit and R restores the example. Each request starts at
home. The fast rewind is review of the previous run.

The dotted line is the request. Blue ink uses the measured tip site. The
planner picks the nearest legal analytic IK solution along a sampled stroke,
rejects branch jumps and interpolates joint commands at up to 1 rad/s per
axis. Limits are 2,000 vertices and 45 simulated seconds. Plan and MuJoCo
times are wall-clock costs. Motion is simulated duration.

## Obstacle routing

The planner tries both starting elbow configurations and prioritizes the
continuous branch with less skipped ink. It divides the stroke into clear
runs and connects them with the pen up. When straight joint interpolation
is blocked, a bounded A* search finds intermediate shoulder and elbow angles.
Both links are checked against a padded square, including the measured motion
at each simulation step. A failed check or missing route stops playback.

D demonstrates two pen-up detours. Orange dashes mark omitted sections and
pale blue dashes show measured travel between ink runs. B demonstrates the
other elbow configuration with no omitted ink. Drag the block over the base
to test an invalid start.

The search uses a 0.06 rad grid and a 4,500-node budget per transfer. It may
miss narrow passages. It uses one branch per stroke. The planner checks geometry before
simulation. A separate MuJoCo obstacle contact check can veto the result.

## What drives the ink

Two horizontal hinges drive 40 cm and 32 cm links. The position servos
use proportional and velocity feedback (120 N·m/rad and 8 N·m·s/rad)
with ±6 N·m output limits. MuJoCo integrates the moving masses and inertia,
joint damping and contacts every 2 ms. The 1 rad/s bound applies to commands.

A 70 g counterbalanced carriage starts 12 mm above the plane. The lift servo
ramps to a 14 mm target with 450 N/m stiffness and a 3 N limit. The extra
2 mm loads the paper. A 3 mm radius spherical nib contacts a compliant plane.
The normal force comes from MuJoCo. A separate smooth sliding drag opposes
tip velocity, capped at 0.16 times the previous step's normal load. This
approximation avoids the contact chatter observed with coupled friction.

Ink requires more than 0.01 N normal force. The API pairs each frame with
[gap in m, load in N, shoulder torque in N·m, elbow torque in N·m] in
`physics`. Negative gap indicates soft contact penetration. All values are
simulated. The physical parameters are illustrative and uncalibrated.

## Studio controls

Draw directly on the paper in any view. Drag the cube by its visible faces.
Orbit with the Orbit tool, Shift-drag or right drag. Scroll to zoom. T switches
between studio and overhead views. The timeline scrubs the recorded run.
The browser loads local assets only. Without WebGL2 or the installed Three.js
package, the original overhead renderer is available at `/flat`.

## Short film and browser regression

F starts the 13-second detour film. Escape exits back to the previous
drawing and playhead. While the server is running, `node test_studio.mjs`
uses installed Chrome to exercise the desktop and phone-sized views.
Run `node record.mjs --stills` for a shot check or `node record.mjs`
to capture a silent 1920 × 1080 H.264 movie at 30 fps. Install FFmpeg on
the machine before recording. The output is `captures/nib.mp4` and stays
out of git. The shot timings follow the D preset.
