"""Plan one continuous stroke and preflight the measured motion before playback."""
from math import acos, atan2, ceil, cos, dist, hypot, isfinite, sin, tau
from pathlib import Path
from time import perf_counter

import mujoco

MODEL = mujoco.MjModel.from_xml_path(str(Path(__file__).with_name("arm.xml")))
DT = MODEL.opt.timestep
HOME = (.6, -1.2)
A, B = .4, .32
LIMIT = int(45 / DT) - 650


def fk(q):
    a, b = q
    return A*cos(a) + B*cos(a+b), A*sin(a) + B*sin(a+b)


def ik(xy, previous):
    x, y = xy
    c = (x*x + y*y - A*A - B*B) / (2*A*B)
    if not cos(2.8)-1e-12 <= c <= 1+1e-12:
        raise ValueError("Stroke unreachable · outside joint range")
    angle = min(2.8, acos(min(1., c)))
    choices = []
    for b in (angle, -angle):
        a = atan2(y, x) - atan2(B*sin(b), A+B*cos(b))
        for shoulder in (a, a-tau, a+tau):
            if abs(shoulder) <= 3.14+1e-12:
                choices.append((max(-3.14, min(3.14, shoulder)), b))
    return min(choices, key=lambda q: dist(q, previous))


def intersects(p, end, block, radius):
    """Clip the segment against a conservatively expanded square."""
    lo, hi = 0., 1.
    for start, stop, center in zip(p, end, block):
        d = stop-start
        offset = center-start
        if d == 0:
            if abs(offset) > radius:
                return False
        else:
            left, right = (offset-radius)/d, (offset+radius)/d
            lo, hi = max(lo, min(left, right)), min(hi, max(left, right))
            if lo > hi:
                return False
    return True


class Blocked(ValueError):
    def __init__(self, pose, message):
        super().__init__(message)
        self.pose = pose


def check(q, block, margin=0.003):
    joint = A*cos(q[0]), A*sin(q[0])
    r = .05 + .025 + margin
    if intersects(joint, joint, block, r):
        raise Blocked(q, "Elbow blocked · pen path may be clear")
    if intersects((0, 0), joint, block, r):
        raise Blocked(q, "Upper link blocked")
    if intersects(joint, fk(q), block, r):
        raise Blocked(q, "Forearm blocked")


def targets(points):
    previous = HOME
    start = points[0]
    for i, end in enumerate(points):
        dx, dy = end[0]-start[0], end[1]-start[1]
        length = hypot(dx, dy)
        if length > 1.45:
            raise ValueError("Stroke unreachable")
        if length > 1e-12:
            # Test the closest point too, even for a chord grazing the inner limit.
            t = max(0., min(1., -(start[0]*dx + start[1]*dy)/length**2))
            ik((start[0]+t*dx, start[1]+t*dy), previous)
        count = max(1, ceil(length/.002))
        for j in range(1, count+1):
            xy = start[0]+dx*j/count, start[1]+dy*j/count
            q = ik(xy, previous)
            if i and dist(q, previous) > .25:
                raise ValueError("Stroke unreachable · joint discontinuity")
            yield q, bool(i)
            previous = q
        start = end


def references(points, block):
    if not 1 <= len(points) <= 2000:
        raise ValueError("Draw a stroke with 1–2000 points")
    if any(len(p) != 2 or not all(isfinite(v) and abs(v) <= 10 for v in p)
           for p in [*points, block]):
        raise ValueError("Stroke unreachable · invalid coordinates")
    if any(intersects(points[i-1] if i else p, p, block, .05)
           for i, p in enumerate(points)):
        raise ValueError("Skipped ink · block covers stroke")
    previous = HOME
    check(previous, block)
    elapsed = 0
    for q, ink in targets(points):
        da, db = q[0]-previous[0], q[1]-previous[1]
        steps = max(1, ceil(max(abs(da), abs(db))/DT))
        elapsed += steps
        if elapsed > LIMIT:
            raise ValueError("Stroke too long · shorten the route")
        for j in range(1, steps+1):
            pose = previous[0]+da*j/steps, previous[1]+db*j/steps
            check(pose, block)
            yield pose, ink
        if not ink:
            for _ in range(300):
                yield q, False
        previous = q
    for _ in range(350):
        yield previous, True


def simulate(points, block):
    blocked = None
    begin = planned = perf_counter()
    try:
        route = list(references(points, block))
        planned = perf_counter()
        data = mujoco.MjData(MODEL)
        data.qpos[:] = HOME
        mujoco.mj_forward(MODEL, data)
        tip = data.site("tip").xpos
        frames = [[0., *HOME, *tip[:2], False]]
        last = HOME
        for i, (q, ink) in enumerate(route, 1):
            data.ctrl[:] = q
            mujoco.mj_step(MODEL, data)
            a, b = data.qpos
            # Bound link displacement during this step by the travelled arcs.
            check((a, b), block, .72*abs(a-last[0]) + B*abs(b-last[1]))
            last = a, b
            if i % 5 == 0 or i == len(route) or ink != frames[-1][-1]:
                mujoco.mj_fwdPosition(MODEL, data)
                frames.append([data.time, a, b, *tip[:2], ink])
        error = ""
    except ValueError as exc:
        frames, error = [], str(exc)
        if isinstance(exc, Blocked):
            blocked = exc.pose
        if planned == begin:
            planned = perf_counter()
    return dict(blockedPose=blocked, frames=frames, error=error, planMs=(planned-begin)*1000,
                simMs=(perf_counter()-planned)*1000)
