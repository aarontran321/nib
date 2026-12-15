# Trace Arm

Draw a route on a tabletop. Move a block into the way. Can the arm still finish the stroke?

The first experiment uses a two-link horizontal robot. A drawing is a request, the planner chooses joint targets, and MuJoCo computes the motion. The key comparison is between the requested stroke and the measured tip trail. If the tip must leave the line, keep the deviation visible. If no route is found, stop and explain why.

## Roadmap

1. Measure a physical arm following a target under motor limits.
2. Turn pointer strokes into continuous joint targets.
3. Check both links against obstacles and replan through free configurations.
4. Compare the same stroke with and without a block. Export a reproducible demo.

This is motion planning and feedback control. No learned policy or physical hardware is involved.

## Run the motor test

With Python 3.13, run `python3 -m venv .venv`, then `.venv/bin/pip install -r requirements.txt` and `.venv/bin/python -m pytest -q`. The test sends two joint targets and checks the measured tip after two simulated seconds against the analytical endpoint (1 mm tolerance per axis).

## Draw and replay

After the setup above, run `.venv/bin/python serve.py` and open
http://127.0.0.1:8765/. The figure eight plays immediately. Draw a new stroke
or move the orange square. Space pauses or replays, B loads the elbow test,
Z undoes the latest edit and R restores the example. Each request starts at
home. The fast rewind is review of the previous run.

The dotted line is the request. Blue ink uses the measured tip site. The
planner picks the nearest legal analytic IK solution along a sampled stroke,
rejects branch jumps and interpolates joint commands at up to 1 rad/s per
axis. Limits are 2,000 vertices and 45 simulated seconds. Plan and MuJoCo
times are wall-clock costs. Motion is simulated duration.

This version checks both links against a padded square before playback.
An unsafe or unreachable request stops the entire stroke. A dashed arm
shows the rejected pose. Searching for alternative routes remains open.
