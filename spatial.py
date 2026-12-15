"""Spatial plotter with yaw, two elevation joints and a level pen carriage."""
from math import acos, atan2, ceil, cos, dist, hypot, isfinite, sin
from pathlib import Path
from time import perf_counter

import mujoco
import numpy as np

from trace_arm import intersects

MODEL = mujoco.MjModel.from_xml_path(str(Path(__file__).with_name("spatial.xml")))
DT = MODEL.opt.timestep
PAPER = MODEL.geom("paper").id
NIB = MODEL.geom("nib").id
TOWERS = {MODEL.geom(f"tower{i}").id for i in range(2)}
UPPER, FORE, PIVOT, DRAW = .40, .36, .19, .13
LIMIT = int(45/DT)


def ik(x, y, z=DRAW):
    r, h = hypot(x, y), z-PIVOT
    c = (r*r+h*h-UPPER**2-FORE**2)/(2*UPPER*FORE)
    if not -1 <= c <= 1 or r < .18:
        raise ValueError("Stroke unreachable · draw closer to the middle of the table")
    b = -acos(c)
    a = atan2(h, r)-atan2(FORE*sin(b), UPPER+FORE*cos(b))
    q = atan2(y, x), a, b
    for angle, (lo, hi) in zip((*q, -a-b), MODEL.jnt_range):
        if not lo+.004 <= angle <= hi-.004:
            raise ValueError("Stroke unreachable · joint limit")
    return q


HOME = ik(.40, .035, .55)


def fk(q):
    yaw, a, b = q
    r = UPPER*cos(a)+FORE*cos(a+b)
    return r*cos(yaw), r*sin(yaw), PIVOT+UPPER*sin(a)+FORE*sin(a+b)


def clear(q, blocks, margin=.014):
    yaw, a, _ = q
    wrist = fk(q)
    elbow = UPPER*cos(a)*cos(yaw), UPPER*cos(a)*sin(yaw), PIVOT+UPPER*sin(a)
    for x, y in blocks:
        for start, end, radius in (((0,0,PIVOT), elbow, .052),
                                   (elbow,wrist,.042),
                                   (wrist,(*wrist[:2],wrist[2]-.13),.027)):
            # Intersect only the part below the expanded top of the tower.
            top = .27+radius+margin
            low, high = sorted((start,end),key=lambda p:p[2])
            if low[2] > top:
                continue
            if high[2] > top:
                t = (top-low[2])/(high[2]-low[2])
                high = [low[j]+t*(high[j]-low[j]) for j in range(2)]
            if intersects(low[:2],high[:2],(x,y),.05+radius+margin):
                return False
    return True


def sample(points):
    last = points[0]
    for p in points:
        n = max(1,ceil(dist(p,last)/.003))
        for i in range(1,n+1):
            xy = tuple(a+(b-a)*i/n for a,b in zip(last,p))
            try:
                q = ik(*xy)
            except ValueError:
                q = None  # Out of reach: drawn around like an obstacle.
            yield xy,q
        last = p


def plan(points, blocks, start=None):
    if not 1 < len(points) <= 2000 or len(blocks)!=2:
        raise ValueError("Draw a continuous stroke")
    if any(len(p)!=2 or not all(isfinite(x) and abs(x)<2 for x in p) for p in [*points,*blocks]):
        raise ValueError("Stroke unreachable · outside table")
    if any(hypot(*(max(0,abs(x)-.05) for x in b)) < .105 for b in blocks):
        raise ValueError("Base blocked · move the tower away")
    if max(abs(a-b) for a,b in zip(*blocks))<.1:
        raise ValueError("Separate the towers")
    start = HOME if start is None else tuple(map(float, start))
    if len(start) != 3 or not all(isfinite(v) for v in start) or any(
            not lo <= v <= hi for v, (lo, hi) in zip((*start, -start[1]-start[2]), MODEL.jnt_range)):
        raise ValueError("Invalid starting pose")
    if not clear(start,blocks):
        raise ValueError("Starting pose blocked · move the tower off the arm")
    def overhead(xy):
        r = hypot(*xy)
        scale = max(.34,min(r,.55))/r
        return ik(xy[0]*scale,xy[1]*scale,.515)

    def can_lift(i):
        xy,q = samples[i]
        high = overhead(xy)
        return all(clear(tuple(x+(y-x)*j/30 for x,y in zip(q,high)),blocks,.011)
                   for j in range(31))

    samples, runs = [], []
    for xy,q in sample(points):
        i = len(samples)
        if i>=LIMIT:
            raise ValueError("Shorten the stroke")
        # A large joint step (crossing the yaw seam) ends the run: lift, swing, resume.
        seam = i and q and samples[-1][1] and dist(samples[-1][1],q)>.3
        samples.append((xy,q))
        if q and clear(q,blocks):
            if not runs or runs[-1][1]!=i-1 or seam:
                runs.append([i,i])
            else:
                runs[-1][1]=i
    safe = []
    for a,b in runs:
        while a<b and not can_lift(a):
            a += 1
        while b>a and not can_lift(b):
            b -= 1
        if a<b:
            safe.append((a,b))
    runs = safe
    if not runs:
        if not any(q for _,q in samples):
            raise ValueError("Stroke unreachable · draw closer to the arm")
        raise ValueError("No drawable section · move a tower")
    if len(runs)>10:
        raise ValueError("Too many transfers · simplify the stroke")
    route, skipped = [], []
    prev = start
    cursor = 0

    def move(q, down=False, minimum=1, smooth=False):
        nonlocal prev
        n = max(minimum,ceil(max(abs(a-b) for a,b in zip(q,prev))*(1.5 if smooth else 1)/(.92*DT)))
        if n+len(route)>LIMIT:
            raise ValueError("Stroke too long · shorten the route")
        for i in range(1,n+1):
            t = i/n
            if smooth:
                t = t*t*(3-2*t)
            p = tuple(a+(b-a)*t for a,b in zip(prev,q))
            route.append((*p,.015 if down else 0.))
        prev = q

    for j,(a,b) in enumerate(runs):
        if a>cursor:
            skipped.append([p for p,_ in samples[cursor:a+1]])
        if j:
            move(prev,False,100)
            move(overhead(samples[cursor][0]),smooth=True)
        move(overhead(samples[a][0]),smooth=True)
        move(samples[a][1],smooth=True)
        move(prev,False,125)
        move(prev,True,110)
        for _,q in samples[a+1:b+1]:
            move(q,True)
        move(prev,True,160)
        cursor=b
    if cursor<len(samples)-1:
        skipped.append([p for p,_ in samples[cursor:]])
    move(prev,False,110)
    move(overhead(samples[cursor][0]),smooth=True)
    move(prev,False,150)  # Settle so the next stroke can start from rest.
    # Include the actual home sample. Odd reflection keeps the centered
    # filter anchored there instead of kicking the velocity feedforward.
    raw = np.asarray([(*start, 0.), *route])
    kernel = np.ones(49)/49
    arr = np.stack([np.convolve(np.pad(col, 24, mode="reflect", reflect_type="odd"),
                                kernel, "valid")[1:] for col in raw.T], axis=1)
    # Validate the actual filtered setpoints at 500 Hz, including corners.
    for q in arr[:, :3]:
        if not clear(q, blocks, .006):
            raise ValueError("Transfer blocked · move a tower")
    return arr,skipped,len(runs)-1,not all(q for _,q in samples)


def simulate(points, blocks, start=None):
    t0 = split = perf_counter()
    frames,physics = [],[]
    try:
        route,skipped,detours,reach = plan(points,blocks,start)
        start = np.asarray(HOME if start is None else start, float)
        split = perf_counter()
        d = mujoco.MjData(MODEL)
        d.mocap_pos[:,:2] = blocks
        d.qpos[:3] = start
        d.qpos[3] = -sum(start[1:])
        mujoco.mj_forward(MODEL,d)
        tip = d.site("tip").xpos
        jac = np.empty((3,MODEL.nv))
        wrench = np.zeros(6)
        load = 0.
        gains = np.array([650.,950.,620.])
        damp = np.array([34.,43.,25.])
        prev = np.array(start)
        for i in range(len(route)+1):
            if i:
                cmd = route[i-1]
                vel = (cmd[:3]-prev)/DT
                prev = cmd[:3]
                # Feed forward gravity and commanded velocity. Motor limits are in XML.
                d.ctrl[:3] = d.qfrc_bias[:3]+gains*(prev-d.qpos[:3])+damp*(vel-d.qvel[:3])
                d.ctrl[3] = d.qfrc_bias[4]+400*(cmd[3]-d.qpos[4])-9*d.qvel[4]
                d.qfrc_applied[:] = 0
                if load:
                    mujoco.mj_jacSite(MODEL,d,jac,None,MODEL.site("tip").id)
                    v = jac[:2]@d.qvel
                    d.qfrc_applied[:] = jac[:2].T@(-.16*load*v/hypot(*v,.01))
                mujoco.mj_step(MODEL,d)
                mujoco.mj_forward(MODEL,d)
            load = 0.
            for k,c in enumerate(d.contact):
                pair = {c.geom1,c.geom2}
                if pair=={PAPER,NIB}:
                    mujoco.mj_contactForce(MODEL,d,k,wrench)
                    load += float(wrench[0])
                elif pair & TOWERS:
                    raise ValueError("Tower contact · movement stopped")
                else:
                    raise ValueError("Arm contact · movement stopped")
            yaw,a,b,level,lift = d.qpos
            if not clear((yaw,a,b),blocks,.002):
                raise ValueError("Measured clearance too small · move a tower")
            ink = load>.01
            if i%5==0 or i==len(route) or ink!=frames[-1][5]:
                frames.append([d.time,yaw,a,*tip[:2],ink,b,tip[2],level])
                physics.append([.012-lift,load,*d.actuator_force])
        if not any(f[5] for f in frames):
            raise ValueError("Pen did not reach paper")
        return dict(frames=frames,physics=physics,skipped=skipped,detours=detours,outOfReach=reach,
                    end=[float(v) for v in d.qpos[:3]],error="",planMs=(split-t0)*1000,simMs=(perf_counter()-split)*1000)
    except ValueError as exc:
        return dict(error=str(exc),frames=[],physics=[],skipped=[],detours=0)
