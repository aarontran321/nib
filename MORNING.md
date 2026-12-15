# Nib · morning handoff

Start with `captures/nib-spatial.mp4`. This is the new freestanding arm.
The older captures in this folder show previous planar experiments.
The 16-second film follows one measured run with a separately directed
camera. It stays local.

## Try it

From `/Users/aarontran/trace-arm`, run `.venv/bin/python serve.py` and open
http://127.0.0.1:8765/. A fresh checkout needs the Python and npm setup in
README.md. The controls live behind the small button at bottom right.

1. Draw on the table to the right of the base. Drag the front orange tower
   over your stroke. The arm lifts over blocked sections. Orange dashes
   identify the missing ink. The other tower moves independently.
2. Press D for the two-lift example. Orbit with a right drag to see the
   shoulder pitch, elbow and self-leveling wrist. T looks down on the paper.
3. Move a tower onto the base to see a refused motion. Z undoes and R resets.
   Press F to watch the film. Escape returns to your drawing.

## Evidence

Run `.venv/bin/python -m pytest -q` and, with the server up, `node test_studio.mjs`.
The D run lasted 12.766 simulated seconds. The closest measured collision
shape stayed 24.36 mm from a tower across 500 Hz checks. Median drawing load
was 1.07 N. Among exported ink samples, 95% landed within 0.64 mm of the
nearest requested segment. That metric excludes skipped sections.

The model uses simplified collision and friction parameters. It is not
calibrated against a hardware prototype. The planner uses one elbow branch
and a raised transfer, so it may miss feasible routes. Each gesture replaces
the previous stroke. No uploads, deployment or external posts were made.

## Three draft posts

1. Sketch a line, then drag a tower into its path. My simulated drawing arm has to decide where to lift, how to clear the tower and where it can start drawing again.

2. The two orange towers are 27 cm tall. I checked the simulated arm at 500 Hz during the two-lift demo. The closest gap between a tower and the robot’s collision geometry was about 24 mm.

3. I found a stroke the pen could reach but the shoulder couldn’t lift away from. Moving the raised waypoint farther from the base fixed it. Now that exact stroke is a regression test.
