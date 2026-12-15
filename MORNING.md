# Morning handoff

The big change overnight: **the physics now runs live in your browser**, so
you can touch it. Before, a server ran MuJoCo and the page replayed a
recording. Now DeepMind's official MuJoCo WebAssembly build steps the arm at
500 Hz in the page. You can shove the arm while it draws, carry the towers
around, and knock them over.

Watch `captures/live.mp4` (20 s, 1080p, silent). It shows a figure eight, a
shove at the elbow (the ink wobbles where it was hit), a tower carried onto a
fresh line (the arm re-plans around it), and the wrist sweeping a tower over.

## Try it

```sh
cd /Users/aarontran/trace-arm && git pull --ff-only
.venv/bin/python serve.py
```

Open http://127.0.0.1:8765/. Turn the sound on: every click and thud is
driven by a real contact in the sim.

1. **Draw** something. Ink appears only where the simulated nib actually
   presses the paper.
2. **Grab the arm mid-stroke** and pull it. It fights back within its real
   motor limits, and the ink records the disturbance. The faint ghost is
   where the arm *wants* to be.
3. **Pick up an orange tower** and drop it on your line. The arm waits while
   you hold it, then re-plans the rest of the stroke around it.
4. **Knock a tower over**: drag the arm through it.
5. Open the sliders. Push speed to 4× or strength down to 0.12, and watch the
   drawing fall apart.
6. Failure case: draw right next to the base. It's unreachable, so the arm
   refuses with a reason and doesn't fake it.

## Evidence

p95 ink error on the figure eight, measured from the nib contact:

| Setting | p95 error |
|---|---|
| Default | 0.72 mm |
| Payload 2 kg | 1.4 mm |
| Speed 3× | 2.7 mm |
| Speed 4× | 9.1 mm |
| Strength 0.12 | 28 mm |

The browser sim matches the Python MuJoCo reference to 1.4e-17 rad, with
identical ink. The JS planner matches Python to 4.5e-15 and runs in about
5 ms, against 60 ms for Python. All 48 Python tests, 225 planner checks and
the Chrome suite pass.

## Limits

The parameters are uncalibrated. Grab and carry use spring "hands", not real
grippers. Carry hovers the tower and compensates for its weight. Ink already
on the paper isn't re-planned. Sounds are synthesized from contact events,
not from acoustics. Large queues still run in real time.

## Three draft posts

1. You can shove this robot arm while it draws. MuJoCo runs live in the browser at 500 Hz, so the wobble in the ink is a real physics disturbance and not an animation.

2. Drop a tower on the line and the arm waits, then re-plans the rest of the stroke from wherever it actually is. Knock the tower over and it falls like a 1.2 kg block, because it is one.

3. Turn the motor strength down and the drawing sags: 0.7 mm error at default, 28 mm when weak. Every sound is a real contact in the sim. No canned animation anywhere.
