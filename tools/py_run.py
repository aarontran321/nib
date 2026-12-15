"""Dump a Python plan and simulation as JSON for the browser-physics cross-check."""
import json, sys
import numpy as np
import spatial

req = json.loads(sys.stdin.read())
route, skipped, detours, reach = spatial.plan(req["points"], req["blocks"], req.get("start"))
sim = spatial.simulate(req["points"], req["blocks"], req.get("start"))
print(json.dumps({"route": route.ravel().tolist(), "frames": sim["frames"], "physics": sim["physics"],
                  "end": sim.get("end"), "error": sim["error"]}))
