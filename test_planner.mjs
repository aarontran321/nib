// Cross-checks planner.js against the Python reference (spatial.plan): node test_planner.mjs
import {execFileSync} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import {plan, clear, ik, HOME} from './planner.js';

let failures = 0, checks = 0;
const check = (ok, msg) => { checks++; if (!ok) { failures++; console.log('FAIL', msg) } };
const python = cases => JSON.parse(execFileSync('.venv/bin/python', ['tools/plan_dump.py'],
  {input: JSON.stringify(cases), maxBuffer: 1 << 30}));
const run = (points, blocks, start) => {
  try { return plan(points, blocks, start) } catch (e) { return {error: e.message} }
};
const nan = v => Array.isArray(v) ? v.map(nan) : v ?? NaN;  // JSON null → NaN

// Seeded freehand strokes and tower placements.
let seed = 7;
const rand = () => { seed = seed+0x6D2B79F5|0; let t = Math.imul(seed^seed>>>15, 1|seed);
  t = t+Math.imul(t^t>>>7, 61|t)^t; return ((t^t>>>14)>>>0)/2**32 };
const polar = (lo, hi) => { const r = lo+(hi-lo)*rand(), a = (2*rand()-1)*Math.PI; return [r*Math.cos(a), r*Math.sin(a)] };
const freehand = () => {
  let [x, y] = polar(.2, .7), heading = 2*Math.PI*rand(), turn = 0;
  return Array.from({length: 20+Math.floor(rand()*260)}, () => {
    turn = .9*turn+.12*(rand()-.5); heading += turn;
    const step = .002+.008*rand(); x += step*Math.cos(heading); y += step*Math.sin(heading);
    return [x, y];
  });
};

const W = [[-.5, .5], [.12, .4]];
const cases = [
  {name: 'eight clear', points: 'EIGHT', blocks: 'CLEAR'},
  {name: 'eight detour', points: 'EIGHT', blocks: 'DETOUR'},
  {name: 'eight tight turn', points: 'EIGHT', blocks: [[.125, -.172], [.12, .4]]},
  {name: 'inner stroke', points: [[.25, 0], [.55, 0]], blocks: 'CLEAR'},
  {name: 'leaves outer reach', points: [[.35, .1], [.9, .2]], blocks: W},
  {name: 'passes over base', points: [[.35, .1], [-.35, -.1]], blocks: W},
  {name: 'reject far', points: [[.9, .1], [1.1, .2]], blocks: 'CLEAR'},
  {name: 'reject near base', points: [[.05, 0], [-.05, .05]], blocks: 'CLEAR'},
  {name: 'reject under tower', points: [[.4, -.01], [.4, .01]], blocks: [[.4, 0], [.12, .4]]},
  {name: 'reject base blocked', points: 'EIGHT', blocks: [[0, 0], [.12, .4]]},
  {name: 'reject overlapping towers', points: 'EIGHT', blocks: [[.45, .2], [.47, .2]]},
  {name: 'reject nan', points: [[.4, .1], [null, .2]], blocks: 'CLEAR'},
  {name: 'reject invalid start', points: 'EIGHT', blocks: 'CLEAR', start: [0, 9, 0]},
  {name: 'reject start blocked', points: 'EIGHT', blocks: [[.3, -.2], [.12, .4]], start: ik(.3, -.2)},
  {name: 'reject one point', points: [[.4, .1]], blocks: 'CLEAR'},
  {name: 'reject three towers', points: [[.4, .1], [.5, .1]], blocks: [...W, [.3, .3]]},
  {name: 'reject long', points: Array.from({length: 2001}, (_, i) => [.4, i*1e-4]), blocks: 'CLEAR'},
  {name: 'reject off table', points: [[.4, .1], [2.5, .1]], blocks: 'CLEAR'},
];
for (let i = 0; i < 30; i++) {
  let blocks;
  do blocks = [polar(.12, .75), polar(.12, .75)];
  while (i % 6 && Math.hypot(blocks[0][0]-blocks[1][0], blocks[0][1]-blocks[1][1]) < .15);  // mostly valid layouts
  cases.push({name: `random ${i}`, points: freehand(), blocks});
}

function compare(name, py, js) {
  if (py.error || js.error) return check(py.error === js.error, `${name}: error py=${py.error} js=${js.error}`), 0;
  const n = py.route.length;
  check(js.route.length === 4*n, `${name}: route length py=${n} js=${js.route.length/4}`);
  let diff = 0;
  py.route.forEach((row, i) => row.forEach((v, k) => diff = Math.max(diff, Math.abs(v-js.route[4*i+k]))));
  check(diff < 1e-9, `${name}: max route diff ${diff}`);
  check(py.detours === js.detours && py.outOfReach === js.outOfReach && py.skipped.length === js.skipped.length,
    `${name}: detours/skipped/reach py=${[py.detours, py.skipped.length, py.outOfReach]} js=${[js.detours, js.skipped.length, js.outOfReach]}`);
  const sk = Math.max(0, ...py.skipped.flatMap((s, i) => s.flatMap((p, j) => p.map((v, k) => Math.abs(v-js.skipped[i]?.[j]?.[k] ?? Infinity)))));
  check(sk < 1e-12, `${name}: skipped polylines differ by ${sk}`);
  check(js.progress.length === n && js.ink.length === n, `${name}: progress/ink length`);
  check(js.progress.every((v, i) => !i || v >= js.progress[i-1]), `${name}: progress not monotonic`);
  return diff;
}

// 1–2. Python parity, including a stroke chained from where the first one ended.
const results = python(cases);
if (process.env.STATS) console.log(results.map((r, i) => `${cases[i].name}: ${r.error ?? `${r.route.length} steps, ${r.detours} detours, ${r.skipped.length} skipped${r.outOfReach ? ", out of reach" : ""}`}`).join("\n"));
const eight = results[0];
cases.push({name: 'chained start', points: [[.30, .25], [.45, .30], [.55, .15]], blocks: 'CLEAR', start: eight.route.at(-1).slice(0, 3)});
results.push(...python(cases.slice(-1)));
let worst = 0, ok = 0, errors = 0;
results.forEach((py, i) => {
  const js = run(nan(py.points), py.blocks, py.start && nan(py.start));
  worst = Math.max(worst, compare(cases[i].name, py, js));
  py.error ? errors++ : ok++;
});
console.log(`parity: ${results.length} cases (${ok} planned, ${errors} rejected), worst route diff ${worst.toExponential(2)}`);
const eightPts = eight.points, CLEAR = results[0].blocks, DETOUR = results[1].blocks;

// 3. Oriented boxes.
const upright = ([x, y]) => ({x, y, yaw: 0, hx: .05, hy: .05, top: .27});
const poses = Array.from({length: 4000}, () => [(2*rand()-1)*3, -.4+2*rand(), -2.7+2.6*rand()]);
const towers = [[.3, -.2], [.12, .4]];
check(poses.every(q => clear(q, towers) === clear(q, towers.map(upright))), 'yaw=0 box differs from legacy tower');
check(poses.every(q => clear(q, towers) === clear(q, towers.map(t => ({...upright(t), yaw: Math.PI/2})))), 'square turned 90° differs');
const legacy = plan(eightPts, DETOUR), boxed = plan(eightPts, DETOUR.map(upright));
check(legacy.route.every((v, i) => v === boxed.route[i]), 'object towers change the legacy route');
const line = Array.from({length: 31}, (_, i) => [.3+.01*i, -.1]);
const fallen = {x: .45, y: -.28, yaw: Math.PI/2, hx: .135, hy: .05, top: .10};
const standing = run(line, [[.45, -.28], [-.5, .5]]), knocked = run(line, [fallen, [-.5, .5]]);
check(!standing.error && !standing.skipped.length, `upright tower beside the line should not block: ${standing.error}`);
check(!knocked.error && knocked.skipped.length === 1 && !knocked.outOfReach, `fallen tower across the line should be skipped: ${knocked.error}`);
const gap = knocked.skipped?.[0]?.map(p => p[0]) ?? [];
check(Math.min(...gap) < .45-.05 && Math.max(...gap) > .45+.05, 'skipped part should cover the fallen tower');
check(!clear(ik(.45, -.1), [fallen, [-.5, .5]]) && clear(ik(.45, -.1), [[.45, -.28], [-.5, .5]]), 'pen over the fallen tower');
const far = run(eightPts, [{x: -.5, y: .5, yaw: .7, hx: .135, hy: .05, top: .10}, [.12, .4]]);
check(!far.error && !far.skipped.length && !far.detours, `fallen tower far away should not matter: ${far.error}`);
check(run(eightPts, [{...fallen, x: .3, y: .45}, {...fallen, x: .3, y: .45, yaw: 0}]).error === 'Separate the towers', 'crossed fallen towers overlap');
check(run(eightPts, [{...fallen, x: .1, y: 0, yaw: 0}, [.12, .4]]).error === 'Base blocked · move the tower away', 'fallen tower on the base');

// 4. Progress and ink.
const p = plan(eightPts, CLEAR), d = plan(eightPts, DETOUR);
check(p.progress[0] < 1e-6 && p.progress.at(-1) === eightPts.length-1, `progress ends ${p.progress[0]} … ${p.progress.at(-1)}`);
for (const r of [p, d, knocked]) check(r.progress.every((v, i) => !i || v >= r.progress[i-1]), 'progress monotonic');
const switches = r => r.ink.reduce((n, v, i) => n+(i && v !== r.ink[i-1]), 0);
check(switches(p) === 2 && switches(d) === 6 && !p.ink[0] && !p.ink.at(-1), `ink switches ${switches(p)} ${switches(d)}`);
check(d.progress[d.ink.indexOf(1)] < 1 && d.progress.at(-1) === eightPts.length-1, 'detour progress');

// 5. Timing.
const time = (pts, blocks) => { const t = []; for (let i = 0; i < 20; i++) { const s = performance.now(); plan(pts, blocks); t.push(performance.now()-s) }
  return `first ${t[0].toFixed(1)} ms, median ${t.sort((a, b) => a-b)[10].toFixed(1)} ms`; };
console.log(`plan EIGHT/CLEAR: ${time(eightPts, CLEAR)} (python ${eight.ms.toFixed(1)} ms)`);
console.log(`plan EIGHT/DETOUR: ${time(eightPts, DETOUR)} (python ${results[1].ms.toFixed(1)} ms)`);
console.log(`${checks-failures}/${checks} checks passed`);
process.exit(failures ? 1 : 0);
