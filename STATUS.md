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
