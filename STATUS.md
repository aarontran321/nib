## Planner milestone

Run `.venv/bin/python -m pytest -q` from the repo. 15 tests passed.
The 181-point figure eight centered at (0.455, -0.075) ran for 6.09 simulated
seconds with block (0.125, -0.172). Block (0.23, 0.39) stopped the elbow.
References start at home, move at up to 1 rad/s per joint, settle pen-up,
then trace and settle pen-down. MuJoCo advances at 500 Hz and returns 100 Hz
samples plus transitions. The block is a geometric veto on reference and
measured motion, with conservative square corners. No contact dynamics,
branch search or obstacle detours. Next priority is the interactive replay.

## Interactive milestone

Launch with `.venv/bin/python serve.py` and open http://127.0.0.1:8765/.
See MORNING.md for the walkthrough. 16 tests passed including the example
and rejected pose. Chrome exercised a custom stroke, unreachable input, B,
Z and dragging the block over the stroke. The last case returned “Skipped
ink” and zero frames. Added the rejected pose because the stationary home
arm alone did not explain the elbow failure. Verified the outline in Chrome.
The local capture samples window.seek at 30 fps from a single measured run.
ffprobe reported one H.264 stream, 192 frames, 1920 × 1080, 6.4 seconds.
Next priority is collision-free pen-up routing with explicit skipped sections.

## Automatic routing

The original 16 tests passed before editing. The old blocked-line and elbow
expectations changed to require recovery. Run `.venv/bin/python -m pytest -q`
for 22 passing tests. The figure eight with block (0.50, -0.17) now has two
pen-up transfers. A regression checks that the first straight joint-space
transfer is obstructed and A* finds intermediate waypoints. Independent checks
sample both measured links and verify speed and repeatability. Block (0.23,
0.39) allows all the ink using the second elbow configuration. A blocked home,
fully covered stroke and unreachable shoulder seam all return no playback.

The planner compares two continuous branches by skipped length. Pen-up A*
uses a 0.06 rad grid and a 4,500-node budget per transfer. It can miss narrow
routes. A failed reference or measured clearance check still stops playback.
Next step is checking the presentation of lifted travel and skipped ink.

## Minimal canvas and replay

Chrome at 1920 × 1080 and 360 × 740 showed the requested stroke, measured
ink, skipped sections and lifted travel. D produced two bypasses in 8.54
simulated seconds. B finished in 8.616 seconds without a gap. Dragging the
square to the D position reproduced the bypasses. Undo, reset, a custom
stroke and unreachable input passed. The viewport now includes the request,
block and measured elbow sweep. Repeated the browser checks and all 22 tests.
Local captures/detour.mp4 samples the D run at 30 fps. ffprobe confirmed one
H.264 stream, 1920 × 1080, 270 frames, 9 seconds. See MORNING.md for steps.

Next priority is a fixed suite of obstacle placements measuring missed stroke
length, minimum clearance and search time before changing the routing policy.

## Physical pen

Baseline 22 tests passed. The original tip site was 60 mm off the paper.
Added a vertical servo, nib, table and fixed collision box. The first
coupled sliding contact trial showed 975 contact transitions on the clear
stroke. Using a normal contact solve and separate velocity-dependent drag
reduced that to one touchdown. The D preset has five transitions including
two lifts. Median contact load was 0.876 N. Simulated durations were 6.09 s
(clear), 8.94 s (D) and 8.616 s (B). Run `.venv/bin/python -m pytest -q`
for 26 tests, including lift clearance, drag power and independent obstacle
contact veto. These are chosen model parameters, without bench calibration.

## Contact playback

The canvas shows force, moving carriage, shaft orientation and tapered links.
Chrome verified clear, D and B playback, drag, undo, reset, custom drawing
and unreachable input on the local server. ffprobe confirmed the local
captures/physical.mp4 is silent H.264, 1920 × 1080, 285 frames at 30 fps.
Reproduce with the steps in MORNING.md. The top-down view exaggerates
carriage motion for legibility. Next priority is comparing tracking error
and contact stability under changes in motor limits or carriage mass.

## Nib · 3D studio

Install with `npm ci --ignore-scripts` and run `.venv/bin/python serve.py`.
Local Three.js uses the same measured frames as the overhead renderer.
Chrome at 1280 × 800 and 375 × 790 passed both presets, undo/reset, cube
drag from the top face, a freehand stroke and unreachable input. The 26
Python tests passed. The full model is illustrative. The small surface
penetration in MuJoCo is clamped to zero in the visual nib only. Next pass
tightens framing, checks housing clearance and records the film.

## Housing clearance

The rendering review found that the 70 mm mounting flange and tapered shells
extend past the original 25 mm physics capsules. Added a circle/square base
guard and linearly expanded centerline clipping for each link. Using one
maximum width everywhere lost a valid ink run in the detour regression.
Tapered bounds restored it. The two new tests and all 26 previous tests
pass via `.venv/bin/python -m pytest -q`. D now runs 8.932 s with two lifts.
The dynamics still use the simpler capsule inertia and collision proxies.

## Film and interactive QA

The first film framing nearly cropped the elbow. Widened that shot and
recorded the updated housing-aware trajectory. ffprobe verified 390 frames,
1920 × 1080, 13 seconds and a single H.264 stream in captures/nib.mp4.
The in-app film restores the previous drawing and uses a wider field in
portrait. Added radial guides during drawing. Ran node test_studio.mjs
against the live server, including orbit, block drag, mobile endpoint error
below 4 mm, film exit and invalid input. The resize test waits for the new
canvas dimensions before projecting points. All 28 Python tests passed.
Next priority is measuring freehand tracking error across stroke speeds.

## Spatial mechanism

The default studio is moving to an actual yaw and elevation model, separate
from the historical /flat experiment. Added a simulated 19 cm shoulder
pedestal, 40/36 cm links, two motorized pitch joints, a coupled wrist
leveling constraint and a motorized pen. Two movable 27 cm towers are
represented in both planning and MuJoCo. The route planner retracts the
tip above the towers, checks the ascent and descent and rejects unsafe
motion before replay. Inner targets initially failed because vertical
retraction exceeded the shoulder range. Clamping the raised radius to
34–55 cm restored the 25 cm regression stroke.

Run `.venv/bin/python -m pytest -q`. 43 tests passed, including 15 new
spatial tests. Independent per-step MuJoCo geomDistance checks on the
two-lift preset found a minimum 24.36 mm gap. Wrist tilt stayed below
0.001 rad. Detour contact starts three times, with two mid-stroke lifts
and a final retraction. Peak sampled load 1.65 N. The planner uses a
bounded overhead strategy and may reject other feasible trajectories.

## Freestanding studio and film

Both orange towers can be dragged. Selection uses the grabbed face's height,
which matters under perspective. Controls and force readings live behind the
bottom-right icon. The camera orbits a finite tabletop with a visible base,
working pitch joints and a measured wrist angle. The 16 s film opens wide
on the bench before moving to the tip. No front branding. ffprobe verified
480 H.264 frames, 1920 × 1080, 30 fps and no audio in captures/nib-spatial.mp4.

A browser regression caught the top of the second tower outside the overhead
viewport. Narrowed the overhead field of view, then verified both tower drags,
a blocked base, undo, custom mobile drawing and film restoration using
`node test_studio.mjs`. Use `.venv/bin/python -m pytest -q` for 43 tests.
Across eight placements seven ran and one was fully obstructed. The D run's
95th percentile nearest-segment error was 0.632 mm for sampled ink. Skipped
parts are excluded. Next priority is testing difficult starts and endpoints
that require a different ascent strategy. No dependency bug was established.

The final shot review found depth flicker where the floor and contact shadow
overlapped at distance. Increasing depth precision and separating those
surfaces fixed it in the opening frame. Kept PCF shadow filtering after
checking the installed Three.js shader, which scales the PCF offsets by the
shadow radius. The observed artifacts were in the project scene.

## Free drawing sheet, sculpted arm and seamless studio (Claude pass)

Picked up the uncommitted filter fix from the interrupted run, verified it
(44 tests) and pushed it. The page is now a sheet you keep drawing on:
strokes queue while the arm works, ink accumulates in four colours, undo and
clear sit in a small dock. Each stroke is simulated from the joint pose where
the previous run physically stopped, after a 0.3 s settle hold, so playback
never jumps home between strokes. The server validates the start pose
against joint limits and tower clearance. Undoing a stroke mid-motion hides
its ink but lets the arm finish, so the next start is always a resting pose.

Out-of-reach samples are now handled like obstructed ink: the arm draws the
reachable parts, lifts over the rest and reports it. A stroke with no
reachable sample is still rejected. Crossing the yaw seam splits the run.

Two Claude Opus agents redesigned the arm (machine.js) and environment
(studio.js) in parallel. The arm is meshed from signed distance fields;
every vertex was checked against the planner radii (turret 86/95 mm, upper
48.3/50, forearm 32.8/40, tool 17.1/25). Integration found the elbow
reaches 152 degrees at the inner reach, which clipped the forearm into the
upper link. The slot now covers the 159 degree MuJoCo limit; verified with a
rendered 150.7 degree fold. Portrait screens got their own default angle.

`.venv/bin/python -m pytest -q`: 48 passed. `node test_studio.mjs` (server
up, `URL=` to override): queueing, chaining, undo, clear, tower drag, base
refusal, orbit, mobile endpoint error below 4 mm, film restore, forgiving
out-of-reach and a fully unreachable stroke. Clear figure eight 7.54 s, D
preset 13.07 s with two lifts, median contact load 1.07 N; planning 40-63 ms,
simulation 142-222 ms. ffprobe: captures/film.mp4 is 480 H.264 frames,
1920 x 1080, 16 s, silent.

Next priority: a speed control for long queues and a benchmark of freehand
doodles (completion, skipped length, clearance) across random tower layouts.

## Live physics in the browser

MuJoCo 4.1.0 runs in the page through the official `@mujoco/mujoco` WASM
build (`sim.js`). The 500 Hz PD controller uses gravity feed-forward from a
separate nominal model, so payload is unknown to the controller. `planner.js`
is a line-for-line port of `spatial.plan` that re-plans the rest of a stroke
mid-motion.

Parity:
- `test_planner.mjs`: 225/225 checks, worst route difference 4.5e-15.
- `test_live.mjs`: max joint difference 1.39e-17 rad and 0 ink mismatches
  against `tools/py_run.py`, at 30–37× real time in Node.

Interaction:
- Grab spring: 700 N/m, 30 N·s/m, 160 N cap.
- Tower carry: 900/60/140 N with a righting torque. The route pauses while a
  tower is carried.
- Towers are 1.2 kg free bodies in `live.xml`.

Knob evidence (p95 eight error):

| Setting | p95 error |
|---|---|
| Default | 0.72 mm |
| 2 kg payload | 1.4 mm |
| 3× speed | 2.7 mm |
| 4× speed | 9.1 mm |
| 0.12 strength | 28 mm |

Sound (`audio.js`) is Web Audio synthesis from sim events. Contact onsets are
debounced per geom pair over 80 ms. Tower thuds come from a sudden velocity
change, because a toppling tower keeps an edge on the floor and never makes a
fresh contact. One topple went from about 30 full-strength clicks to a hit plus
a few fading thuds. Measured levels: drawing −27 dBFS RMS, idle silent.

`record.mjs` films the live sim deterministically: 600 frames, 1920×1080,
the same final state across runs. The old replay `film.js` is removed.

## Dec 15 · live tower regression

The initial Chrome regression checked the carried tower's position but could
pass without telling the user about missing ink. Replanning now explains the
orange dashes when the new route skips ink. With the loopback server running,
`node test_studio.mjs` passed including the new message assertion after moving
a tower onto a running stroke. The dashes are visible during the job only.
Next check the simulation clock against the encoded movie.

## Dec 15 · verified morning capture

From the repo with `.venv/bin/python serve.py` on loopback, reran
`.venv/bin/python -m pytest -q`, `node test_planner.mjs`, `node test_live.mjs`
and `node test_studio.mjs`. All passed (48 tests, 225 checks, zero contact
mismatches across two routes, Chrome desktop and phone). See MORNING.md.

The first movie advanced 17 steps every frame, accumulating 400 ms of
extra simulation. The recorder now rounds cumulative frame boundaries and
checks elapsed MuJoCo time. `node record.mjs` finished with 20 simulated
seconds, 1,318 ink points, two strokes, empty queue, no error and one fallen
tower. `ffprobe -v error -show_streams captures/live.mp4` showed a single
H.264 video stream, 1920×1080, 600 frames at 30 fps, 20.000 seconds.
Inspected decoded frames 15, 84, 200, 325, 400, 475, 520 and 599 for the
opening, elbow pull, broken eight, tower move, wrist sweep and fallen tower.
The upright tower obscures part of the red line. Next priority is a clearer
overhead view of skipped ink after the tower moves away. Captures remain local.
