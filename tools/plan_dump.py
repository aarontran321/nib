"""Run spatial.plan on JSON cases from stdin and print JSON results (for test_planner.mjs)."""
import json, sys
from math import nan
from pathlib import Path
from time import perf_counter

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import spatial
from test_spatial import CLEAR, DETOUR, EIGHT

NAMES = dict(EIGHT=[[float(v) for v in p] for p in EIGHT], CLEAR=CLEAR, DETOUR=DETOUR)
fix = lambda v: NAMES[v] if isinstance(v, str) else nan if v is None else [fix(x) for x in v] if isinstance(v, list) else v
out = []
for case in json.load(sys.stdin):
    points, blocks, start = (fix(case.get(k)) for k in ("points", "blocks", "start"))
    if case.get("start") is None:
        start = None
    # Echo resolved inputs; NaN goes back as null so JSON.parse accepts it.
    res = json.loads(json.dumps(dict(points=points, blocks=blocks, start=start)).replace("NaN", "null"))
    try:
        t = perf_counter()
        route, skipped, detours, reach = spatial.plan(points, blocks, start)
        res.update(ms=(perf_counter()-t)*1000, route=route.tolist(), skipped=[[list(p) for p in s] for s in skipped],
                   detours=detours, outOfReach=reach)
    except ValueError as exc:
        res["error"] = str(exc)
    out.append(res)
json.dump(out, sys.stdout, allow_nan=False)
