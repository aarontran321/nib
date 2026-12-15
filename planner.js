// Browser port of the geometric planner in spatial.py (the reference). Same
// arithmetic in the same order, so legacy [x, y] towers give the same route.
// Towers may also be oriented boxes {x, y, yaw, hx, hy, top}: a live tower
// that has been knocked over is a long low footprint instead of a square.
export const UPPER = .40, FORE = .36, PIVOT = .19, DRAW = .13, DT = .002;
// spatial.xml joint ranges: yaw, shoulder, elbow, level (= -shoulder-elbow).
export const RANGE = [[-3.14, 3.14], [-.4, 1.68], [-2.78, -.05], [-1.6, 2.1]];
const LIMIT = Math.trunc(45/DT), TOWER = {hx: .05, hy: .05, top: .27};
const fail = m => { throw new Error(m) };

export function ik(x, y, z = DRAW) {
  const r = Math.hypot(x, y), h = z-PIVOT;
  const c = (r*r+h*h-UPPER**2-FORE**2)/(2*UPPER*FORE);
  if (!(c >= -1 && c <= 1) || r < .18) fail('Stroke unreachable · draw closer to the middle of the table');
  const b = -Math.acos(c);
  const a = Math.atan2(h, r)-Math.atan2(FORE*Math.sin(b), UPPER+FORE*Math.cos(b));
  const q = [Math.atan2(y, x), a, b];
  [...q, -a-b].forEach((v, i) => {
    if (!(RANGE[i][0]+.004 <= v && v <= RANGE[i][1]-.004)) fail('Stroke unreachable · joint limit');
  });
  return q;
}

export const HOME = ik(.40, .035, .55);

export function fk([yaw, a, b]) {
  const r = UPPER*Math.cos(a)+FORE*Math.cos(a+b);
  return [r*Math.cos(yaw), r*Math.sin(yaw), PIVOT+UPPER*Math.sin(a)+FORE*Math.sin(a+b)];
}

// Footprint in its own frame: c, s rotate world offsets into box axes. Exactly
// c=1, s=0 for an upright tower, which keeps the legacy arithmetic bit-identical.
const box = b => Array.isArray(b) ? {x: b[0], y: b[1], c: 1, s: 0, ...TOWER}
  : {...TOWER, ...b, c: Math.cos(b.yaw||0), s: Math.sin(b.yaw||0)};
const local = (b, x, y) => [b.c*x+b.s*y, b.c*y-b.s*x];

// trace_arm.intersects in the box frame: clip the segment p→e against each
// slab of the footprint grown by radius+margin (a square-cornered, conservative Minkowski sum).
function hits(p, e, b, radius, margin) {
  const o = local(b, p[0]-b.x, p[1]-b.y), d = local(b, e[0]-p[0], e[1]-p[1]);
  const half = [b.hx+radius+margin, b.hy+radius+margin];
  let lo = 0, hi = 1;
  for (let k = 0; k < 2; k++) for (const sign of [-1, 1]) {
    const slope = sign*d[k], bound = half[k]-sign*o[k];
    if (slope > 0) hi = Math.min(hi, bound/slope);
    else if (slope < 0) lo = Math.max(lo, bound/slope);
    else if (bound < 0) return false;
    if (lo > hi) return false;
  }
  return true;
}

function clearIn(q, boxes, margin) {
  const [yaw, a] = q, wrist = fk(q);
  const elbow = [UPPER*Math.cos(a)*Math.cos(yaw), UPPER*Math.cos(a)*Math.sin(yaw), PIVOT+UPPER*Math.sin(a)];
  const links = [[[0, 0, PIVOT], elbow, .052], [elbow, wrist, .042], [wrist, [wrist[0], wrist[1], wrist[2]-.13], .027]];
  for (const b of boxes) for (const [start, end, radius] of links) {
    // Intersect only the part below the expanded top of the tower.
    const top = b.top+radius+margin;
    let [low, high] = end[2] < start[2] ? [end, start] : [start, end];
    if (low[2] > top) continue;
    if (high[2] > top) {
      const t = (top-low[2])/(high[2]-low[2]);
      high = [0, 1].map(j => low[j]+t*(high[j]-low[j]));
    }
    if (hits(low, high, b, radius, margin)) return false;
  }
  return true;
}

export const clear = (q, blocks, margin = .014) => clearIn(q, blocks.map(box), margin);

// Separating-axis test for two footprints; touching edges do not overlap.
function overlap(A, B) {
  const dx = B.x-A.x, dy = B.y-A.y, reach = (b, u) => b.hx*Math.abs(b.c*u[0]+b.s*u[1])+b.hy*Math.abs(b.c*u[1]-b.s*u[0]);
  for (const b of [A, B]) for (const u of [[b.c, b.s], [-b.s, b.c]])
    if (Math.abs(dx*u[0]+dy*u[1]) >= reach(A, u)+reach(B, u)) return false;
  return true;
}

// Resample at 3 mm. f is the fractional index of the sample in the input points.
function sample(points) {
  const out = [];
  let last = points[0];
  points.forEach((p, k) => {
    const n = Math.max(1, Math.ceil(Math.hypot(p[0]-last[0], p[1]-last[1])/.003));
    for (let i = 1; i <= n; i++) {
      const xy = [0, 1].map(j => last[j]+(p[j]-last[j])*i/n);
      let q = null;
      try { q = ik(xy[0], xy[1]) } catch {}  // Out of reach: drawn around like an obstacle.
      out.push({xy, q, f: k ? k-1+i/n : 0});
    }
    last = p;
  });
  return out;
}

const table = v => Number.isFinite(v) && Math.abs(v) < 2;
const valid = b => Array.isArray(b) ? b.length === 2 && b.every(table)
  : b && table(b.x) && table(b.y) && ['yaw', 'hx', 'hy', 'top'].every(k => b[k] === undefined || Number.isFinite(b[k]))
    && !(b.hx <= 0 || b.hy <= 0 || b.top <= 0);

export function plan(points, blocks, start = null) {
  if (!(points.length > 1 && points.length <= 2000) || blocks.length !== 2) fail('Draw a continuous stroke');
  if (!points.every(p => p.length === 2 && [...p].every(table)) || !blocks.every(valid)) fail('Stroke unreachable · outside table');
  const boxes = blocks.map(box);
  // Distance from the yaw axis to the footprint.
  if (boxes.some(b => Math.hypot(...local(b, -b.x, -b.y).map((v, k) => Math.max(0, Math.abs(v)-[b.hx, b.hy][k]))) < .105))
    fail('Base blocked · move the tower away');
  if (overlap(...boxes)) fail('Separate the towers');
  start = start == null ? HOME : Array.from(start, Number);
  if (start.length !== 3 || !start.every(Number.isFinite)
      || [...start, -start[1]-start[2]].some((v, i) => !(RANGE[i][0] <= v && v <= RANGE[i][1])))
    fail('Invalid starting pose');
  if (!clearIn(start, boxes, .014)) fail('Starting pose blocked · move the tower off the arm');

  const overhead = ([x, y]) => {
    const r = Math.hypot(x, y), scale = Math.max(.34, Math.min(r, .55))/r;
    return ik(x*scale, y*scale, .515);
  };
  const canLift = i => {
    const {xy, q} = samples[i], high = overhead(xy);
    for (let j = 0; j <= 30; j++)
      if (!clearIn(q.map((x, k) => x+(high[k]-x)*j/30), boxes, .011)) return false;
    return true;
  };

  const samples = [];
  let runs = [];
  for (const s of sample(points)) {
    const i = samples.length, q = s.q, last = samples[i-1]?.q;
    if (i >= LIMIT) fail('Shorten the stroke');
    // A large joint step (crossing the yaw seam) ends the run: lift, swing, resume.
    const seam = i && q && last && Math.hypot(q[0]-last[0], q[1]-last[1], q[2]-last[2]) > .3;
    samples.push(s);
    if (q && clearIn(q, boxes, .014)) {
      if (!runs.length || runs.at(-1)[1] !== i-1 || seam) runs.push([i, i]);
      else runs.at(-1)[1] = i;
    }
  }
  runs = runs.flatMap(([a, b]) => {
    while (a < b && !canLift(a)) a++;
    while (b > a && !canLift(b)) b--;
    return a < b ? [[a, b]] : [];
  });
  if (!runs.length) {
    if (!samples.some(s => s.q)) fail('Stroke unreachable · draw closer to the arm');
    fail('No drawable section · move a tower');
  }
  if (runs.length > 10) fail('Too many transfers · simplify the stroke');

  const route = [], progress = [], ink = [], skipped = [];
  let prev = start, cursor = 0, at = 0;  // at: stroke position last drawn
  const move = (q, down = false, minimum = 1, smooth = false, to = at) => {
    const n = Math.max(minimum, Math.ceil(Math.max(...q.map((v, k) => Math.abs(v-prev[k])))*(smooth ? 1.5 : 1)/(.92*DT)));
    if (n+progress.length > LIMIT) fail('Stroke too long · shorten the route');
    for (let i = 1; i <= n; i++) {
      let t = i/n;
      if (smooth) t = t*t*(3-2*t);
      for (let k = 0; k < 3; k++) route.push(prev[k]+(q[k]-prev[k])*t);
      route.push(down ? .015 : 0);
      progress.push(i === n ? to : Math.min(to, at+(to-at)*i/n));
      ink.push(down);
    }
    prev = q; at = to;
  };

  runs.forEach(([a, b], j) => {
    if (a > cursor) skipped.push(samples.slice(cursor, a+1).map(s => s.xy));
    if (j) {
      move(prev, false, 100);
      move(overhead(samples[cursor].xy), false, 1, true);
    }
    move(overhead(samples[a].xy), false, 1, true);
    move(samples[a].q, false, 1, true);
    move(prev, false, 125);
    at = samples[a].f;
    move(prev, true, 110);
    for (const s of samples.slice(a+1, b+1)) move(s.q, true, 1, false, s.f);
    move(prev, true, 160);
    cursor = b;
  });
  if (cursor < samples.length-1) skipped.push(samples.slice(cursor).map(s => s.xy));
  move(prev, false, 110);
  move(overhead(samples[cursor].xy), false, 1, true);
  move(prev, false, 150);  // Settle so the next stroke can start from rest.

  // Centred 49-tap box filter over [start, ...route]. Odd reflection about the
  // first and last samples keeps it anchored there instead of kicking the
  // velocity feedforward; the start sample itself is dropped from the output.
  const N = progress.length, M = N+1, W = 24, K = 1/49, out = new Float64Array(N*4), pad = new Float64Array(M+2*W);
  for (let c = 0; c < 4; c++) {
    const raw = i => i ? route[(i-1)*4+c] : c < 3 ? start[c] : 0;
    for (let i = 0; i < M; i++) pad[W+i] = raw(i);
    for (let k = 1; k <= W; k++) {
      pad[W-k] = 2*raw(0)-raw(k);
      pad[W+M-1+k] = 2*raw(M-1)-raw(M-1-k);
    }
    for (let i = 1; i < M; i++) {
      let sum = 0;
      for (let k = 0; k < 49; k++) sum += pad[i+k]*K;
      out[(i-1)*4+c] = sum;
    }
  }
  // Validate the actual filtered setpoints at 500 Hz, including corners.
  for (let i = 0; i < N; i++)
    if (!clearIn([out[i*4], out[i*4+1], out[i*4+2]], boxes, .006)) fail('Transfer blocked · move a tower');
  return {route: out, progress: Float32Array.from(progress), ink: Uint8Array.from(ink, Number),
    skipped, detours: runs.length-1, outOfReach: !samples.every(s => s.q)};
}
