// The browser simulation (sim.js + live.xml, MuJoCo WASM) must reproduce the
// Python simulation (spatial.py + spatial.xml) for the same planned route.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import loadMujoco from '@mujoco/mujoco';
import {makeSim} from './sim.js';

const xml=readFileSync(new URL('./live.xml',import.meta.url),'utf8');
const T=Array.from({length:181},(_,i)=>2*Math.PI*i/180);
const EIGHT=T.map(t=>[.455+.17*Math.sin(t),-.075+.125*Math.sin(2*t)]);
const py=req=>JSON.parse(execFileSync('.venv/bin/python',['tools/py_run.py'],{input:JSON.stringify(req),env:{...process.env,PYTHONPATH:'.'},maxBuffer:1<<28}));
const HOME=[0.08727771294946145,1.4618303857010064,-1.5665428417469149];

for(const blocks of [[[-.24,-.2],[.12,.4]],[[.55,-.19],[.12,.4]]]){
  const ref=py({points:EIGHT,blocks});
  const sim=await makeSim(xml,loadMujoco);
  sim.reset(HOME,blocks);
  const route=Float64Array.from(ref.route);
  sim.run(route,new Float32Array(route.length/4),new Uint8Array(route.length/4));
  let worst=0,inkMismatch=0,i=0,t0=performance.now();
  // Python exports frame k at step 5k (plus ink transitions); compare at those steps.
  const byStep=new Map(ref.frames.map(f=>[Math.round(f[0]/.002),f]));
  for(let k=1;k<=route.length/4;k++){
    sim.step();
    const f=byStep.get(k);
    if(!f)continue;
    const p=sim.pose();
    worst=Math.max(worst,Math.abs(p.q[0]-f[1]),Math.abs(p.q[1]-f[2]),Math.abs(p.q[2]-f[6]));
    if((p.load>.01)!==f[5])inkMismatch++;
    i++;
  }
  const ms=performance.now()-t0;
  console.log(`towers ${JSON.stringify(blocks[0])}: ${i} frames, max joint diff ${worst.toExponential(2)} rad, ink mismatches ${inkMismatch}, ${(route.length/4/ms*1000/500).toFixed(1)}x real time`);
  assert(worst<1e-6,'joint trajectories diverge');
  assert.equal(inkMismatch,0);
}
console.log('Browser physics matches Python physics');
