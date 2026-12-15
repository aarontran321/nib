// Live MuJoCo in the browser. The arm, controller, pen contact and drag are the
// same as spatial.py, stepped at 500 Hz while you watch. People can shove the
// arm, carry the towers and change the physics while it draws.

const DT = .002;
const GAINS = [650, 950, 620], DAMP = [34, 43, 25];
const G = 9.81;

export async function makeSim(xml, loader) {
  const mj = await (loader ?? (await import('/mujoco.js')).default)();
  const m = mj.MjModel.from_xml_string(xml);
  const d = new mj.MjData(m);
  // The controller's own model never hears about the payload, like a real
  // robot carrying an unexpected weight: its gravity feed-forward is wrong.
  const nominalModel = mj.MjModel.from_xml_string(xml);
  const nominal = new mj.MjData(nominalModel);
  const id = (type, name) => mj.mj_name2id(m, type, name);
  const OBJ = mj.mjtObj;
  const tip = id(OBJ.mjOBJ_SITE.value, 'tip');
  const paper = id(OBJ.mjOBJ_GEOM.value, 'paper'), nib = id(OBJ.mjOBJ_GEOM.value, 'nib');
  const penBody = id(OBJ.mjOBJ_BODY.value, 'pen');
  const towerBody = [0, 1].map(i => id(OBJ.mjOBJ_BODY.value, 'tower' + i));
  const towerGeom = new Set([0, 1].map(i => id(OBJ.mjOBJ_GEOM.value, 'tower' + i)));
  const towerAdr = [0, 1].map(i => m.jnt_qposadr[id(OBJ.mjOBJ_JOINT.value, 'tower' + i)]);
  const towerDof = [0, 1].map(i => m.jnt_dofadr[id(OBJ.mjOBJ_JOINT.value, 'tower' + i)]);
  const bodies = ['turret', 'upper', 'forearm', 'wrist', 'pen'].map(n => id(OBJ.mjOBJ_BODY.value, n));
  const range0 = Float64Array.from(m.actuator_forcerange);
  const jac = new mj.DoubleBuffer(3 * m.nv), wrench = new mj.DoubleBuffer(6);
  const penMass = m.body_mass[penBody];

  const knobs = {speed: 1, strength: 1, stiffness: 1, payload: 0, drag: .16};
  let job = null;            // {route, progress, ink, s}
  let hold = null;           // final reference while idle
  let load = 0, grab = null, carry = null;
  const trail = [];          // tip samples since the last drain: [x, y, down]
  let impacts = 0, saturated = [0, 0, 0];
  // Contact onsets for sound: a pair that was not touching last step.
  // A pair counts as a new hit only after 80 ms apart, so corner chatter is one sound.
  const lastTouch = new Map(); let stepCount = 0, wasDown = false;
  // Floor hits are found by the tower's sudden loss of speed, because a toppling tower
  // keeps an edge on the floor the whole way down and never makes a fresh contact.
  const towerVel = [new Float64Array(6), new Float64Array(6)], lastThud = [-1e9, -1e9];
  const events = [];
  const towerOf = g => [...towerGeom].indexOf(g);
  function speedOf(g) {
    const t = towerOf(g);
    if (t >= 0) return Math.hypot(...d.qvel.subarray(towerDof[t], towerDof[t] + 3));
    return Math.hypot(d.qvel[0], d.qvel[1], d.qvel[2]) * .5;   // arm links: rough surface speed
  }

  function setKnobs(k) {
    Object.assign(knobs, k);
    for (let i = 0; i < m.nu * 2; i++) m.actuator_forcerange[i] = range0[i] * (i < 6 ? knobs.strength : 1);
    m.body_mass[penBody] = penMass + knobs.payload;
  }

  function reset(q, towers) {
    mj.mj_resetData(m, d);
    d.qpos.set(q, 0);
    d.qpos[3] = -q[1] - q[2];
    towers.forEach(([x, y], i) => {
      d.qpos.set([x, y, .135, 1, 0, 0, 0], towerAdr[i]);
    });
    mj.mj_forward(m, d);
    hold = [...q, 0];
    job = null;
  }

  // Interpolated reference and its velocity at fractional route step s.
  // Sample k of the route is the setpoint for physics step k+1; velocity is the
  // backward difference from the previous setpoint (the start pose for k=0),
  // exactly as spatial.simulate feeds it forward.
  function at(k, j) {
    const r = job.route;
    return k < 0 ? job.start[j] : r[4 * Math.min(k, r.length / 4 - 1) + j];
  }
  function reference(s) {
    const i = Math.floor(s), f = s - i, out = [0, 0, 0, 0, 0, 0, 0];
    for (let j = 0; j < 4; j++) out[j] = at(i, j) + (at(i + 1, j) - at(i, j)) * f;
    for (let j = 0; j < 3; j++) {
      const v0 = at(i, j) - at(i - 1, j), v1 = at(i + 1, j) - at(i, j);
      out[4 + j] = (v0 + (v1 - v0) * f) / DT * knobs.speed;
    }
    return out;
  }

  function bodyPoint(b, local) {
    const R = d.xmat.subarray(9 * b, 9 * b + 9), p = d.xpos.subarray(3 * b, 3 * b + 3);
    return [0, 1, 2].map(r => p[r] + R[3 * r] * local[0] + R[3 * r + 1] * local[1] + R[3 * r + 2] * local[2]);
  }
  // Apply a world force at a world point on body b, as wrench about its COM.
  function push(b, point, f) {
    const c = d.xipos.subarray(3 * b, 3 * b + 3);
    const r = [point[0] - c[0], point[1] - c[1], point[2] - c[2]];
    const x = d.xfrc_applied;
    x[6 * b] += f[0]; x[6 * b + 1] += f[1]; x[6 * b + 2] += f[2];
    x[6 * b + 3] += r[1] * f[2] - r[2] * f[1];
    x[6 * b + 4] += r[2] * f[0] - r[0] * f[2];
    x[6 * b + 5] += r[0] * f[1] - r[1] * f[0];
  }
  // A damped spring on the grabbed point; clamped so a person feels like a hand, not a crane.
  function spring(b, point, target, prev, k, c, limit) {
    const f = [0, 1, 2].map(j => k * (target[j] - point[j]) - c * (point[j] - prev[j]) / DT);
    const n = Math.hypot(...f);
    return n > limit ? f.map(v => v * limit / n) : f;
  }

  function step() {
    const q = d.qpos, v = d.qvel;
    let ref;
    if (job) {
      ref = reference(job.s);
      if (carry) ref.fill(0, 4);
      if (!carry) job.s = Math.min(job.s + knobs.speed, job.route.length / 4 - 1);  // a hand in the workspace pauses the motion
    } else ref = [...hold, 0, 0, 0];
    // Gravity and Coriolis from the nominal model (no payload knowledge).
    nominal.qpos.set(q); nominal.qvel.set(v);
    mj.mj_forward(nominalModel, nominal);
    const g = knobs.stiffness;
    for (let j = 0; j < 3; j++)
      d.ctrl[j] = nominal.qfrc_bias[j] + GAINS[j] * g * (ref[j] - q[j]) + DAMP[j] * Math.sqrt(g) * (ref[4 + j] - v[j]);
    d.ctrl[3] = nominal.qfrc_bias[4] + 400 * (ref[3] - q[4]) - 9 * v[4];

    d.qfrc_applied.fill(0);
    d.xfrc_applied.fill(0);
    if (load && knobs.drag) {
      // Sliding friction on the nib opposes tip velocity, as in spatial.py.
      mj.mj_jacSite(m, d, jac, null, tip);
      const J = jac.GetView();
      let vx = 0, vy = 0;
      for (let k = 0; k < m.nv; k++) { vx += J[k] * v[k]; vy += J[m.nv + k] * v[k]; }
      const s = -knobs.drag * load / Math.hypot(vx, vy, .01);
      for (let k = 0; k < m.nv; k++) d.qfrc_applied[k] += (J[k] * vx + J[m.nv + k] * vy) * s;
    }
    if (grab) {
      const p = bodyPoint(grab.body, grab.local);
      push(grab.body, p, spring(grab.body, p, grab.target, grab.prev || p, 700, 30, 160));
      grab.prev = p;
    }
    if (carry) {
      // Carry a tower: spring its centre to the cursor a hair above the paper and
      // gently right it. Release and it drops and settles under gravity.
      const b = towerBody[carry.tower], p = d.xipos.subarray(3 * b, 3 * b + 3);
      const target = [carry.target[0], carry.target[1], .147];
      push(b, [p[0], p[1], p[2]], spring(b, p, target, carry.prev || [...p], 900, 60, 140));
      carry.prev = [...p];
      // Righting torque turns the tower's own z axis back to world up.
      const R = d.xmat.subarray(9 * b, 9 * b + 9), up = [R[2], R[5], R[8]];
      const w = d.qvel.subarray(towerDof[carry.tower] + 3, towerDof[carry.tower] + 6);  // local frame
      const ww = [0, 1, 2].map(r => R[3 * r] * w[0] + R[3 * r + 1] * w[1] + R[3 * r + 2] * w[2]);
      const right = [up[1], -up[0], 0];
      for (let j = 0; j < 3; j++) d.xfrc_applied[6 * b + 3 + j] += 9 * right[j] - .5 * ww[j];
      d.xfrc_applied[6 * b + 2] += 1.2 * G;   // carried weight
    }

    for (let t = 0; t < 2; t++) towerVel[t].set(d.qvel.subarray(towerDof[t], towerDof[t] + 6));
    mj.mj_step(m, d);
    mj.mj_forward(m, d);
    for (let t = 0; t < 2; t++) {
      const v = d.qvel, o = towerDof[t], w = towerVel[t];
      // Speed of the tower's corners: linear plus angular times half its height.
      const jump = Math.hypot(v[o] - w[0], v[o + 1] - w[1], v[o + 2] - w[2]) +
                   .135 * Math.hypot(v[o + 3] - w[3], v[o + 4] - w[4], v[o + 5] - w[5]);
      if (jump > .12 && stepCount - lastThud[t] > 40 && events.length < 32 && carry?.tower !== t) {
        lastThud[t] = stepCount;
        events.push({kind: 'tower-floor', strength: Math.min(1, jump / 1.2)});
      }
    }

    load = 0;
    const contacts = d.contact;
    for (let k = 0; k < d.ncon; k++) {
      const c = contacts.get(k);
      const a = c.geom1, b = c.geom2;
      if ((a === paper && b === nib) || (a === nib && b === paper)) {
        mj.mj_contactForce(m, d, k, wrench);
        load += wrench.GetView()[0];
      } else if (towerGeom.has(a) || towerGeom.has(b)) {
        const key = Math.min(a, b) * 4096 + Math.max(a, b);
        const before = lastTouch.get(key);
        lastTouch.set(key, stepCount);
        const floor = a === paper || b === paper;
        if (!floor && (before === undefined || stepCount - before > 40)) {
          const both = towerGeom.has(a) && towerGeom.has(b);
          const kind = both ? 'tower-tower' : 'arm-tower';
          if (kind === 'arm-tower') impacts++;
          const v = Math.max(speedOf(a), speedOf(b));
          if (v > .05 && events.length < 32) events.push({kind, strength: Math.min(1, v / 2.5)});
        }
      }
      c.delete?.();
    }
    contacts.delete();
    stepCount++;
    const down = load > .01;
    if (down !== wasDown && events.length < 32) events.push({kind: down ? 'pen-down' : 'pen-up', strength: .5});
    wasDown = down;
    for (let j = 0; j < 3; j++)
      saturated[j] = Math.abs(d.actuator_force[j]) >= m.actuator_forcerange[2 * j + 1] - 1e-6 ? 1 : 0;
    const x = d.site_xpos;
    trail.push([x[3 * tip], x[3 * tip + 1], load > .01]);
  }

  return {
    m, d, knobs, setKnobs, reset, step, DT,
    advance(seconds) {
      const n = Math.round(seconds / DT);
      for (let i = 0; i < n; i++) step();
      return n;
    },
    run(route, progress, ink) {
      job = {route, progress, ink, s: 0, start: [d.qpos[0], d.qpos[1], d.qpos[2], 0]};
    },
    done: () => !job || job.s >= job.route.length / 4 - 1,
    // Lift the pen and hold the arm where it actually is.
    stop() { hold = [d.qpos[0], d.qpos[1], d.qpos[2], 0]; job = null },
    reference: () => job ? reference(job.s).slice(0, 3) : hold.slice(0, 3),
    placeTowers(towers) {
      towers.forEach(([x, y], i) => {
        d.qpos.set([x, y, .135, 1, 0, 0, 0], towerAdr[i]);
        d.qvel.fill(0, towerDof[i], towerDof[i] + 6);
      });
      mj.mj_forward(m, d);
    },
    finish() { if (job) { const r = job.route; hold = Array.from(r.subarray(r.length - 4)); job = null } },
    progress: () => job ? job.progress[Math.floor(job.s)] : null,
    drain() { return trail.splice(0) },
    grab(g) { grab = g },
    // Where a grabbed point is and where the hand is pulling it, for drawing.
    pull() {
      if (grab) return {from: bodyPoint(grab.body, grab.local), to: grab.target};
      if (carry) { const b = towerBody[carry.tower]; return {from: Array.from(d.xipos.subarray(3 * b, 3 * b + 3)), to: [...carry.target, .147]} }
      return null;
    },
    carry(c) { carry = c },
    pose() {
      const q = d.qpos;
      return {q: [q[0], q[1], q[2]], level: q[3], gap: .012 - q[4], load,
              torque: [0, 1, 2].map(j => d.actuator_force[j] / m.actuator_forcerange[2 * j + 1]),
              saturated, tip: Array.from(d.site_xpos.subarray(3 * tip, 3 * tip + 3))};
    },
    measured: () => [d.qpos[0], d.qpos[1], d.qpos[2]],
    speed: () => Math.hypot(...d.qvel.subarray(0, 3)),
    towers() {
      return towerBody.map(b => ({pos: Array.from(d.xpos.subarray(3 * b, 3 * b + 3)),
                                  quat: Array.from(d.xquat.subarray(4 * b, 4 * b + 4)),
                                  mat: Array.from(d.xmat.subarray(9 * b, 9 * b + 9)),
                                  speed: Math.hypot(...d.qvel.subarray(towerDof[towerBody.indexOf(b)], towerDof[towerBody.indexOf(b)] + 6))}));
    },
    bodies, towerBody, impacts: () => impacts,
    events: () => events.splice(0),
    jointSpeed: () => [d.qvel[0], d.qvel[1], d.qvel[2]],
    tipSpeed() {
      mj.mj_jacSite(m, d, jac, null, tip);
      const J = jac.GetView();
      let vx = 0, vy = 0;
      for (let k = 0; k < m.nv; k++) { vx += J[k] * d.qvel[k]; vy += J[m.nv + k] * d.qvel[k]; }
      return Math.hypot(vx, vy);
    },
    bodyPoint,
    local(b, world) {
      const R = d.xmat.subarray(9 * b, 9 * b + 9), p = d.xpos.subarray(3 * b, 3 * b + 3);
      const w = [world[0] - p[0], world[1] - p[1], world[2] - p[2]];
      return [0, 1, 2].map(c => R[c] * w[0] + R[3 + c] * w[1] + R[6 + c] * w[2]);
    },
  };
}
