"""Plan one continuous stroke and preflight the measured motion before playback."""
from math import acos, atan2, ceil, cos, dist, hypot, isfinite, sin, tau
from pathlib import Path
from time import perf_counter

import mujoco
import numpy as np

from routing import transfer

MODEL = mujoco.MjModel.from_xml_path(str(Path(__file__).with_name("arm.xml")))
DT = MODEL.opt.timestep
HOME = (.6, -1.2)
A, B = .4, .32
LIMIT = int(45 / DT)


def fk(q):
    a, b = q
    return A*cos(a) + B*cos(a+b), A*sin(a) + B*sin(a+b)


def solutions(xy):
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
    if not choices:
        raise ValueError("Stroke unreachable · shoulder limit")
    return choices


def ik(xy, previous):
    return min(solutions(xy), key=lambda q: dist(q, previous))


class Discontinuity(ValueError):
    pass


def intersects(p, end, block, radius, tip_radius=None):
    """Clip the centerline against a box expanded by the tapered link radius."""
    taper = 0 if tip_radius is None else tip_radius-radius
    lo, hi = 0., 1.
    for start, stop, center in zip(p, end, block):
        for sign in (-1, 1):
            # sign * (x(t) - center) <= radius + taper*t
            slope = sign*(stop-start)-taper
            bound = radius-sign*(start-center)
            if slope > 0:
                hi = min(hi, bound/slope)
            elif slope < 0:
                lo = max(lo, bound/slope)
            elif bound < 0:
                return False
            if lo > hi:
                return False
    return True


class Blocked(ValueError):
    def __init__(self, pose, message):
        super().__init__(message)
        self.pose = pose


def check(q, block, margin=0.003):
    joint = A*cos(q[0]), A*sin(q[0])
    r = .05 + margin
    # Protect the wider base flange and elbow housing visible in the studio.
    dx, dy = (max(0., abs(v)-.05) for v in block)
    if hypot(dx, dy) <= .07 + margin:
        raise Blocked(q, "Base blocked · move the cube off the mount")
    if intersects(joint, joint, block, r + .036):
        raise Blocked(q, "Elbow blocked · pen path may be clear")
    if intersects((0, 0), joint, block, r + .047, r + .034):
        raise Blocked(q, "Upper link blocked")
    if intersects(joint, fk(q), block, r + .036, r + .025):
        raise Blocked(q, "Forearm blocked")


def targets(points, alternate=False):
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
            if not i and alternate:
                q = max(solutions(xy), key=lambda candidate: dist(candidate, HOME))
            if i and dist(q, previous) > .25:
                raise Discontinuity("Stroke unreachable · joint discontinuity")
            yield q, bool(i)
            previous = q
        start = end


def plan(points, block):
    if not 1 <= len(points) <= 2000:
        raise ValueError("Draw a stroke with 1–2000 points")
    if any(len(p) != 2 or not all(isfinite(v) and abs(v) <= 10 for v in p)
           for p in [*points, block]):
        raise ValueError("Stroke unreachable · invalid coordinates")
    check(HOME, block)

    def clear(q):
        try:
            check(q, block, .012)
            return True
        except Blocked:
            return False

    candidates = []
    failure = None
    for alternate in (False, True):
        poses, runs, skipped = [], [], []
        try:
            for q, _ in targets(points, alternate):
                if len(poses) >= LIMIT:
                    raise ValueError("Stroke too long · shorten the route")
                i = len(poses)
                poses.append(q)
                try:
                    check(q, block, .012)
                except Blocked as exc:
                    failure = failure or exc
                else:
                    if not runs or runs[-1][1] != i-1:
                        runs.append([i, i])
                    else:
                        runs[-1][1] = i
        except Discontinuity as exc:
            failure = failure or exc
            continue
        runs = [(a,b) for a,b in runs if a < b or len(poses) == 1]
        if not runs:
            continue
        cursor = 0
        for a, b in runs:
            if a > cursor:
                skipped.append([fk(q) for q in poses[cursor:a+1]])
            cursor = b
        if cursor < len(poses)-1:
            skipped.append([fk(q) for q in poses[cursor:]])
        lost = sum(dist(a,b) for line in skipped for a,b in zip(line,line[1:]))
        candidates.append((round(lost, 7), alternate, poses, runs, skipped))

    for _, alternate, poses, runs, skipped in sorted(candidates):
        try:
            if len(runs)*650 > LIMIT:
                raise ValueError("Stroke too long · shorten the route")
            paths = []
            previous = HOME
            for a, b in runs:
                paths.append(transfer(previous, poses[a], clear))
                previous = poses[b]
            count = len(paths)-1 + int(len(paths[0]) > 1)
            return commands(poses, runs, paths, block), skipped, count, alternate
        except ValueError as exc:
            failure = exc
    raise failure or ValueError("No safe route found")


def commands(poses, runs, paths, block):
    previous = HOME
    elapsed = 0

    def move(q, ink):
        nonlocal previous, elapsed
        da, db = q[0]-previous[0], q[1]-previous[1]
        steps = max(1, ceil(max(abs(da), abs(db))/DT))
        elapsed += steps
        if elapsed > LIMIT:
            raise ValueError("Stroke too long · shorten the route")
        for j in range(1, steps+1):
            pose = previous[0]+da*j/steps, previous[1]+db*j/steps
            check(pose, block)
            yield pose, ink
        previous = q

    for run, ((a,b), path) in enumerate(zip(runs, paths)):
        if run:
            # Retract at rest before any lateral transfer.
            elapsed += 100
            for _ in range(100):
                yield previous, False
        for waypoint in path:
            yield from move(waypoint, False)
        elapsed += 650
        if elapsed > LIMIT:
            raise ValueError("Stroke too long · shorten the route")
        for _ in range(300):
            yield previous, False
        for q in poses[a+1:b+1]:
            yield from move(q, True)
        for _ in range(350):
            yield previous, True


def references(points, block):
    return plan(points, block)[0]


PAPER = MODEL.geom("paper").id
NIB = MODEL.geom("nib").id
OBSTACLE = MODEL.geom("obstacle").id


def contact_load(data, wrench):
    load = 0.
    for i, contact in enumerate(data.contact):
        pair = {contact.geom1, contact.geom2}
        if OBSTACLE in pair:
            raise ValueError("Obstacle contact · playback stopped")
        if pair == {PAPER, NIB}:
            mujoco.mj_contactForce(MODEL, data, i, wrench)
            load += wrench[0]
    return load


def pen_targets(route):
    # Ramp 12 mm of travel plus 2 mm of spring preload during stationary holds.
    down = np.array([ink for _, ink in route], dtype=float)
    for start in np.flatnonzero(np.diff(down) > 0) + 1:
        down[start-100:start] = 1
    return .014 * np.convolve(down, np.ones(50)/50, mode="full")[:len(route)]


def nib_drag(data, load, jacobian):
    """Regularized sliding friction, capped at 0.16 times normal load."""
    data.qfrc_applied[:] = 0
    if load > 0:
        mujoco.mj_jacSite(MODEL, data, jacobian, None, MODEL.site("tip").id)
        velocity = jacobian[:2] @ data.qvel
        force = -.16 * load * velocity / hypot(*velocity, .01)
        data.qfrc_applied[:] = jacobian[:2].T @ force


def simulate(points, block):
    blocked = None
    skipped, detours, alternate = [], 0, False
    begin = planned = perf_counter()
    try:
        route, skipped, detours, alternate = plan(points, block)
        route = list(route)
        lift = pen_targets(route)
        planned = perf_counter()
        data = mujoco.MjData(MODEL)
        data.mocap_pos[0, :2] = block
        data.qpos[:2] = HOME
        mujoco.mj_forward(MODEL, data)
        tip = data.site("tip").xpos
        frames = [[0., *HOME, *tip[:2], False]]
        physics = [[tip[2], 0., 0., 0.]]
        wrench = np.zeros(6)
        last = HOME
        load = 0.
        jacobian = np.empty((3, MODEL.nv))
        for i, (q, _) in enumerate(route, 1):
            data.ctrl[:2] = q
            data.ctrl[2] = lift[i-1]
            nib_drag(data, load, jacobian)
            mujoco.mj_step(MODEL, data)
            mujoco.mj_forward(MODEL, data)
            load = contact_load(data, wrench)
            touching = bool(load > .01)
            a, b = data.qpos[:2]
            # Bound link displacement during this step by the travelled arcs.
            check((a, b), block, .72*abs(a-last[0]) + B*abs(b-last[1]))
            last = a, b
            if i % 5 == 0 or i == len(route) or touching != frames[-1][-1]:
                frames.append([data.time, a, b, *tip[:2], touching])
                physics.append([tip[2], load, *data.actuator_force[:2]])
        error = ""
    except ValueError as exc:
        frames, physics, error = [], [], str(exc)
        skipped, detours, alternate = [], 0, False
        if isinstance(exc, Blocked):
            blocked = exc.pose
        if planned == begin:
            planned = perf_counter()
    return dict(physics=physics, skipped=skipped, detours=int(detours), alternate=alternate,
                blockedPose=blocked, frames=frames, error=error, planMs=(planned-begin)*1000,
                simMs=(perf_counter()-planned)*1000)
