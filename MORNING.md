# Morning handoff

Watch `captures/film.mp4` (16 s, 1080p, silent). `captures/hero.png` shows
a three-colour doodle drawn by the simulated arm, including one honest
failure: the green loop ran past the reach and the arm skipped that part
(orange dashes) instead of faking it.

## Try it

```sh
cd /Users/aarontran/trace-arm && git pull --ff-only
.venv/bin/python serve.py          # PORT=8770 to use another port
```

Open http://127.0.0.1:8765/ and just draw. Nothing on screen but the arm,
two orange towers and a small dock.

1. Draw several strokes quickly. They queue; the arm works through them and
   the ink stays on the paper. 1–4 pick a colour, Z undoes, Delete clears.
2. Drag an orange tower onto your latest line. The arm re-plans that stroke,
   lifts over the tower and marks the missing ink.
3. Right drag (or two fingers) to orbit, scroll or pinch to zoom, T for the
   top view. The sliders button holds examples, the film and playback.
4. Failure case: drag a tower onto the base, or draw right next to the base.
   Both are refused with a reason, and nothing moves.

## What changed overnight

- Free drawing sheet with chained physics: each stroke starts from where the
  arm physically stopped. No teleporting between strokes.
- Strokes that leave the reach are drawn where possible instead of rejected.
- New sculpted arm and seamless studio, designed by two Claude agents in
  parallel and checked against the planner's collision radii.
- 48 Python tests and a browser regression pass. Details in STATUS.md.

## Limits

Uncalibrated simulation parameters. One elbow branch and a raised overhead
transfer, so some feasible routes are missed. Playback is real time, so a
long queue takes a while. Moving a tower only re-plans the newest stroke;
earlier ink is already on the paper.

## Three draft posts

1. Draw anything on the table and a simulated arm draws it after you, stroke by stroke. Each stroke starts from the exact pose where the physics left the last one. No resets, no teleporting.

2. Drag an orange tower onto your line and the arm re-plans: it lifts the pen, clears the 27 cm tower and resumes. Missing ink is marked, not hidden.

3. A design pass made the elbow look better and broke physics honesty: a 152° fold clipped through the shell. The fix was in the model, not the reach. The robot you see now matches the one being checked for collisions.
