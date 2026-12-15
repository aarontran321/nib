# Nib

Watch `captures/nib.mp4` first. The silent 13-second film opens on the
requested stroke, cuts to the tip at touchdown and shows the two lifts.
The camera is choreographed. The joint positions, pen contact and ink are
from a single MuJoCo simulation. The MP4 stays local.

## Try it

From `/Users/aarontran/trace-arm`, run `.venv/bin/python serve.py` and open
http://127.0.0.1:8765/. If already running, open the link directly.
A fresh checkout also needs the Python environment and `npm ci --ignore-scripts`
as described in README.md.

1. Draw a loop to the right of the base. Release to run it. The dotted line
   is your request and the solid blue trail is measured pen contact.
2. Drag the orange cube over the line or press D. On the preset the pen
   lifts twice. Orange dashes mark skipped ink. Blue dashes show transfers.
3. Press B to see the arm use the opposite elbow configuration. Drag in
   Orbit mode to inspect the pen, then T for an overhead drawing view.
4. Move the cube onto the base. The planner refuses the blocked start.
   Z undoes an edit and R resets the scene. Space pauses or replays.
5. F opens the film without replacing your drawing. Escape returns to it.

## Engineering notes

The browser projects pointer rays onto the paper. The planner compares
two continuous elbow branches and uses bounded joint-space A* between
drawable runs. The 500 Hz simulation drives two hinges and a vertical
pen actuator. Its normal load settles near 0.88 N. The planner also checks
the wider visual housings. The physics model still uses capsule links.

Run `.venv/bin/python -m pytest -q` for the 28 tests. With the local server
and Chrome running on the machine, `node test_studio.mjs` checks the main
interactions. Recreate the film with `node record.mjs` and FFmpeg.

This is a simulated instrument with illustrative parameters. It accepts
one continuous stroke at a time. The search can miss narrow passages and
the radial guide cannot guarantee that the elbow can reach every pose.

## Three draft posts

1. I built Nib, a robot you can draw with. Sketch a path on the table, then drag the orange cube into it. The dotted line shows what you asked for. The blue line shows where the simulated pen touched the paper.

2. The pen had room, but the elbow didn’t. On this figure eight the robot can reach the entire drawing by bending its elbow the other way. Try the Elbow button to see the difference.

3. An early version of the simulated pen bounced hundreds of times in a single stroke. Separating normal contact from sliding drag gave me one clean touchdown. Now I can watch it lift twice to get around the block.
