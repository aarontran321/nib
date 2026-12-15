## Planner milestone

Run `.venv/bin/python -m pytest -q` from the repo. 15 tests passed.
The 181-point figure eight centered at (0.455, -0.075) ran for 6.09 simulated
seconds with block (0.125, -0.172). Block (0.23, 0.39) stopped the elbow.
References start at home, move at up to 1 rad/s per joint, settle pen-up,
then trace and settle pen-down. MuJoCo advances at 500 Hz and returns 100 Hz
samples plus transitions. The block is a geometric veto on reference and
measured motion, with conservative square corners. No contact dynamics,
branch search or obstacle detours. Next priority is the interactive replay.
