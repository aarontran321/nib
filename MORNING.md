# Nib morning handoff

Start with the live 3D table. The local movie is `captures/live.mp4`.
The silent 1080p H.264 file runs 20.000 seconds at 30 fps (600 frames).
The camera and hand movements are scripted. Browser MuJoCo produces the
motion and the ink from simulated pen contact.

## Launch

```sh
cd /Users/aarontran/trace-arm
.venv/bin/python serve.py
```

Open http://127.0.0.1:8765/ in Chrome with WebGL 2. If the server is
already running, open that address directly. Reload to replay the opening.

## Demo

1. Pull the elbow while the figure eight is drawing. The blue ghost shows
   the controller target. When the nib loses contact, the ink stops.
2. Draw a long diagonal. Carry a tower onto the unfinished part and release
   it. The route pauses during the carry. Orange dashes mark skipped ink
   during execution. Drag the wrist across the other tower to tip it.
3. For a failure case, draw a short stroke entirely inside the dead zone
   next to the base. The planner reports it as unreachable. This refusal
   was tested separately and is outside the movie.

## Verification

All 48 Python tests and 225 planner checks passed. Across two reference
runs, browser and Python MuJoCo had zero ink mismatches and a maximum joint
difference of 1.39e-17 rad. Chrome passed drawing, queue, undo, reset, shove,
tower carry, skipped-ink messaging, knock-over, physics settings, mobile,
unreachable input, distant towers and hand-drawn ink.

Median JS planning took 3.5 ms for the clear eight and 5.7 ms with a
detour. Those times exclude execution. The two runs compared 755 and 1,311
frames respectively, including contact transitions.

## Limits

The model is uncalibrated. Spring forces simulate hands. The overhead
planner can miss feasible paths and leaves earlier ink alone. The film
shows a shove and tower interactions. The separate planar experiment at
`/flat` demonstrates an elbow constraint with a clear pen path.

## Three draft posts

1/3 I asked a simulated robot arm to draw a figure eight, then pulled its elbow mid-stroke. Watch the blue ghost keep following the plan while the pen lifts off the paper. The gap in the ink stays.

2/3 The orange tower lands on the second line. Nib pauses while I move it, then plans the remaining stroke from the arm’s current pose. The pen lifts over the blocked section and leaves a gap in red.

3/3 Watch the far tower when I pull the wrist sideways. It tips over and stays down. Both towers are free bodies in MuJoCo, running in the browser at 500 physics steps per simulated second.
