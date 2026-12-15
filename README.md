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
