# Trace Arm · physical pen contact

From `/Users/aarontran/trace-arm`, run `.venv/bin/python serve.py` and open
http://127.0.0.1:8765/. Ctrl-C stops the server. The new silent 1080p replay
is local at `captures/physical.mp4`.

1. Watch the default figure eight, then press D. The block covers the request.
   The arm makes two pen-up transfers and resumes drawing. Blue is measured
   ink, pale blue dashes show lifted travel and orange dashes mark skipped ink.
   White dashes keep the request visible over the block.
2. Press B. The original elbow route is obstructed. The arm takes the other
   elbow configuration and draws the full stroke. Space pauses or replays.
3. Drag the square onto the base. The planner refuses to start. Z undoes
   the change and R restores the original example.

Run `.venv/bin/python -m pytest -q` for the 26 tests. Chrome checks covered
both presets, dragging, undo, reset, drawing and unreachable input. The
square is checked by the planner and by MuJoCo. The top-left readout shows
simulated normal force. The nib settles at about 0.88 N and retracts between
runs. No hardware measurements were used to calibrate the model. Search is bounded and can miss narrow
paths. A failed clearance check prevents playback. The planner chooses one
elbow branch per stroke and may skip more ink than a global optimum.

## Draft posts

1. My drawing robot used to switch ink on in software. Now a simulated pen has to press against the table. In the figure eight it settles near 0.88 N, lifts twice around the block and keeps drawing.

2. The tricky case was a clear pen path with a blocked elbow. Trace Arm now tries both elbow configurations. On this example the second one drew the entire figure eight.

3. One failure case is easy to reproduce. Put the block on the base. The arm can’t even start safely, so the demo stops before playback. The simulation checks both links along the route.
