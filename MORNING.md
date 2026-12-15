# Trace Arm

From `/Users/aarontran/trace-arm`, run `.venv/bin/python serve.py` and open
http://127.0.0.1:8765/. Use Ctrl-C to stop it. The silent local replay is
`captures/trace.mp4` (1920 × 1080, 30 fps, 6.4 s).

1. Watch the blue measured trail follow the dotted figure eight. Space pauses
   or replays. The 6.09 s motion includes approach and settling.
2. Press B. The pen line stays clear, but the dashed elbow reaches the block's
   clearance boundary. No motion is played.
3. Press Z, drag the block onto the line and release. White dashes mark covered
   ink. Reset with R and draw a short curve to the right of the base.

All 16 tests passed with `.venv/bin/python -m pytest -q`. Chrome checks covered
drawing, undo, the elbow test, unreachable input and covered ink. The square
is checked geometrically. The planner rejects the whole request on a conflict.
It cannot detour, simulate contact or resume on the far side of a block.

## Draft posts

1. I drew a figure eight for a simulated arm. The dotted line is my request. The blue line comes from the pen position measured in MuJoCo. Watch the turns to see where the motor response shows up.

2. The pen had a clear path and the arm still couldn't draw. I moved the orange block into the elbow's path. Trace Arm shows the rejected pose as a dashed outline and stops before playback.

3. I dragged the block right onto the stroke. White dashes showed which ink was covered. For now the whole stroke stops. Next question is whether the arm can find a safe way around the block.
