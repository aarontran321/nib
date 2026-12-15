import {makeView} from './view.js';
import {makeSim} from './sim.js';
import * as planner from './planner.js';
import {makeAudio} from './audio.js';

// Everything here is live: MuJoCo steps at 500 Hz in this page, the motors
// follow planned setpoints, and the ink is wherever the simulated nib presses
// on the paper. Grab the arm, carry a tower, change the physics.
const $=s=>document.querySelector(s), canvas=$('canvas'), view=makeView(canvas);
const INKS=['#1849bb','#26282b','#c4283d','#178a5c'];
const TOWERS=[[-.24,-.20],[.12,.4]];
const PARTS=['Yaw','Shoulder','Elbow','Chuck','Stylus'];   // sim.bodies order
const eight=()=>Array.from({length:181},(_,i)=>[.455+.17*Math.sin(i*Math.PI/90),-.075+.125*Math.sin(i*Math.PI/45)]);

const xml=await fetch('/live.xml').then(r=>r.text());
const sim=await makeSim(xml);
sim.reset(planner.HOME,TOWERS);

let ink=0, strokes=[], queue=[], job=null, sketch=null, drag=null, hover=null;
let paused=false, slow=false, top=false, orbitMode=false, hint, touched=false;
let towersAtPlan=null, lastTip=null, error='', shot=null, scripted=null;
const pointers=new Map();
// Sound is synthesized from the simulation: motor hum and strain, pen scratch, knocks.
const audio=makeAudio({muted:localStorage.getItem('muted')==='1'});
let lastFrame=performance.now();
function sound(){
  const now=performance.now(),p=sim.pose();
  audio.update({dt:(now-lastFrame)/1000,jointSpeed:sim.jointSpeed(),torque:p.torque,saturated:p.saturated,
    penLoad:p.load,tipSpeed:p.load>.01?sim.tipSpeed():0,hits:sim.events()});
  lastFrame=now;
}
function soundButton(){$('#sound').setAttribute('aria-pressed',!audio.muted);$('#sound').title=audio.muted?'Sound off (M)':'Sound on (M)'}
addEventListener('pointerdown',()=>audio.start(),{once:true});
addEventListener('keydown',()=>audio.start(),{once:true});

// ---------- chrome ----------
function tools(open){$('#panel').hidden=!open;$('#tools').setAttribute('aria-expanded',open)}
$('#tools').onclick=()=>tools($('#panel').hidden);
function show(text,bad=false){
  clearTimeout(hint);
  const out=$('#toast');
  if(!text){out.classList.remove('active');return}
  hint=setTimeout(()=>out.classList.remove('active'),bad?6000:2800);
  out.textContent=text;out.className=bad?'active bad':'active';
}
function setInk(i){ink=i;document.querySelectorAll('.ink').forEach((b,j)=>b.setAttribute('aria-pressed',j===i))}
document.querySelectorAll('.ink').forEach((b,i)=>{b.style.setProperty('--c',INKS[i]);b.onclick=()=>setInk(i)});
function refresh(){
  const any=strokes.length||job||queue.length;
  $('#undo').disabled=!any;$('#clear').disabled=!any;
  $('#queue').textContent=queue.length?'+'+queue.length:'';
  $('#pause').textContent=paused?'Resume':'Pause';
  $('#slow').setAttribute('aria-pressed',slow);
}

// ---------- towers as the planner sees them ----------
// A tower is a 100 x 100 x 270 mm box that can stand, lean or lie down. The
// planner gets its footprint as an oriented rectangle plus its top height.
const HALF=[.05,.05,.135];
// A tower thrown or carried far beyond the arm's reach (0.76 m) can't matter, so the
// planner sees a parked stand-in at a valid table position instead of rejecting the stroke.
function obstacles(){
  return sim.towers().map(({pos,mat},i)=>{
    if(Math.hypot(pos[0],pos[1])>1.2)return {x:1.6,y:i?1.6:-1.6,yaw:0,hx:.05,hy:.05,top:.27};
    const axes=[0,1,2].map(c=>[mat[c],mat[3+c],mat[6+c]]);
    const up=axes.reduce((a,b)=>Math.abs(b[2])>Math.abs(a[2])?b:a);
    const flat=axes.filter(a=>a!==up);
    const u=Math.hypot(flat[0][0],flat[0][1])>1e-6?flat[0]:flat[1];
    const yaw=Math.atan2(u[1],u[0]), dir=[[Math.cos(yaw),Math.sin(yaw)],[-Math.sin(yaw),Math.cos(yaw)]];
    const [hx,hy]=dir.map(d=>axes.reduce((s,a,i)=>s+HALF[i]*Math.abs(a[0]*d[0]+a[1]*d[1]),0));
    const top=pos[2]+axes.reduce((s,a,i)=>s+HALF[i]*Math.abs(a[2]),0);
    return {x:pos[0],y:pos[1],yaw,hx,hy,top};
  });
}
const settled=()=>sim.towers().every(t=>t.speed<.02);
function towersMoved(){
  if(!towersAtPlan)return false;
  return sim.towers().some((t,i)=>Math.hypot(t.pos[0]-towersAtPlan[i][0],t.pos[1]-towersAtPlan[i][1],t.pos[2]-towersAtPlan[i][2])>.004);
}

// ---------- jobs ----------
function begin(result){
  sim.run(result.route,result.progress,result.ink);
  towersAtPlan=sim.towers().map(t=>t.pos);
}
function start(item){
  let result;
  try{result=planner.plan(item.points,obstacles(),sim.measured())}
  catch(e){return e.message}
  job={...item,plan:result,stroke:{color:INKS[item.color],segments:[]}};idle=null;
  strokes.push(job.stroke);
  begin(result);
  const notes=[];
  if(result.detours)notes.push(result.detours+' pen-up detour'+(result.detours>1?'s':''));
  if(result.outOfReach)notes.push('out-of-reach parts skipped');
  else if(result.skipped.length)notes.push('orange dashes mark skipped ink');
  if(notes.length)show(notes.join(' · ').replace(/^./,c=>c.toUpperCase()));
  return '';
}
function next(){
  while(!job&&queue.length){
    const item=queue.shift(), err=start(item);
    error=err;if(err)show(err,true);
  }
  refresh();
}
// A tower moved under a running stroke: plan the rest from where the arm is now.
function replan(){
  const k=sim.progress()??0, pts=job.points, i=Math.min(Math.floor(k),pts.length-1), f=k-i;
  const here=i+1<pts.length?[pts[i][0]+(pts[i+1][0]-pts[i][0])*f,pts[i][1]+(pts[i+1][1]-pts[i][1])*f]:pts[i];
  const rest=[here,...pts.slice(i+1)];
  try{
    if(rest.length<2)throw Error('done');
    const result=planner.plan(rest,obstacles(),sim.measured());
    job.points=rest;job.plan=result;begin(result);
    show(result.skipped.length?'Re-planned · orange dashes mark skipped ink':'Re-planned around the tower');
  }catch(e){
    // No safe way on: lift the pen where it is and drop the rest of the stroke.
    sim.stop();job=null;towersAtPlan=null;
    if(e.message!=='done'){error=e.message;show(e.message,true)}
    next();
  }
}
function finishJob(){sim.finish();job=null;next()}
function addStroke(points){
  queue.push({points,color:ink});
  if(!touched){touched=true;document.body.classList.add('touched')}
  if(job)show(queue.length+' queued');
  next();
}

// ---------- the loop ----------
let last=performance.now(), acc=0;
function tick(){
  absorb();
  if(job&&sim.done())finishJob();
  else if(job&&!drag?.tower&&towersMoved()&&settled())replan();
}
function frame(now){
  const dt=Math.min(.05,(now-last)/1000);last=now;
  if(!paused){
    acc+=dt*(slow?.2:1);
    let n=Math.floor(acc/sim.DT);acc-=n*sim.DT;
    n=Math.min(n,40);   // a slow device runs in slow motion rather than skipping physics
    for(let i=0;i<n;i++)sim.step();
    tick();
    sound();
  }else sim.events();
  render();
  requestAnimationFrame(frame);
}
// Paint ink exactly where MuJoCo measured nib contact. Contact outside a job (you
// dragged the pen across the paper, or a weak arm sagged onto it) is real ink too:
// it becomes its own stroke in the current colour, so undo removes just that.
let idle=null;
function absorb(){
  for(const [x,y,down] of sim.drain()){
    if(down&&lastTip){
      if(Math.hypot(x-lastTip[0],y-lastTip[1])<.0006)continue;
      let stroke=job?.stroke;
      if(!stroke){
        if(!idle||!strokes.includes(idle)){idle={color:INKS[ink],segments:[]};strokes.push(idle);refresh()}
        stroke=idle;
      }
      let seg=stroke.segments.at(-1);
      if(!seg||!seg.open){seg=[lastTip];seg.open=true;stroke.segments.push(seg)}
      seg.push([x,y]);
      view.ink(lastTip,[x,y],stroke.color);
    }else if(!down)for(const s of [job?.stroke,idle]){const g=s?.segments.at(-1);if(g)g.open=false}
    lastTip=[x,y];
  }
}
function render(){
  const p=sim.pose(), ref=sim.reference();
  // Distance between where the wrist is and where the controller wants it.
  const want=planner.fk(ref), have=planner.fk(p.q);
  const offset=Math.hypot(want[0]-have[0],want[1]-have[1],want[2]-have[2]);
  view.draw({
    pose:p,towers:sim.towers(),
    request:sketch?.points||job?.points,
    pending:queue.map(q=>({points:q.points,color:INKS[q.color]})),
    skipped:job?.plan.skipped,guides:!!sketch,
    fx:{load:p.torque,hover:drag?.part?null:hover,grab:drag?.part||scripted||null},
    pull:sim.pull(),shot,ghost:{q:ref,opacity:Math.min(1,Math.max(0,(offset-.005)/.035))},
  });
  $('#load').textContent=p.load>.01?('Pen · '+p.load.toFixed(2)+' N'):'Pen up';
  $('small').textContent=job?'Off target '+(offset*1000).toFixed(1)+' mm':'';
}

// ---------- physics knobs ----------
const knobs=[...document.querySelectorAll('#physics input')];
function readKnobs(){
  const k={};
  for(const input of knobs){
    k[input.name]=+input.value;
    input.nextElementSibling.textContent=input.dataset.fmt.replace('#',(+input.value).toFixed(+input.dataset.dp||0));
  }
  sim.setKnobs(k);
}
knobs.forEach(i=>{i.oninput=readKnobs;i.dataset.init=i.value});
$('#defaults').onclick=()=>{knobs.forEach(i=>i.value=i.dataset.init);readKnobs()};
readKnobs();

// ---------- actions ----------
function stopJob(){if(job){sim.stop();job=null}}
function undo(){
  if(queue.length)queue.pop();
  else if(strokes.length){const s=strokes.pop();if(job?.stroke===s)stopJob();view.setSheet(strokes)}
  next();
}
function clearSheet(){queue=[];strokes=[];stopJob();view.setSheet(strokes);refresh()}
function preset(blocks){
  queue=[];stopJob();sim.placeTowers(blocks);
  queue.push({points:eight(),color:ink});next();
}
function resetAll(){
  queue=[];strokes=[];job=null;view.setSheet(strokes);lastTip=null;
  sim.reset(planner.HOME,TOWERS);
  queue.push({points:eight(),color:0});next();
}
function resetCamera(overhead){top=overhead;view.reset(top);$('#top').textContent=top?'Studio view':'Top view'}
function mode(v){orbitMode=v;$('#orbit').setAttribute('aria-pressed',v);$('#draw').setAttribute('aria-pressed',!v)}
$('#sound').onclick=()=>{audio.start();audio.setMuted(!audio.muted);localStorage.setItem('muted',audio.muted?'1':'0');soundButton()};
$('#undo').onclick=undo;$('#clear').onclick=clearSheet;
$('#orbit').onclick=()=>mode(true);$('#draw').onclick=()=>mode(false);
$('#top').onclick=()=>resetCamera(!top);
$('#detour').onclick=()=>preset([[.55,-.19],[.12,.4]]);
$('#challenge').onclick=()=>preset([[.125,-.172],[.12,.4]]);
$('#reset').onclick=resetAll;
$('#pause').onclick=()=>{paused=!paused;refresh()};
$('#slow').onclick=()=>{slow=!slow;refresh()};

// ---------- pointer: draw, shove the arm, carry towers, orbit, pinch ----------
const outside=p=>{const r=Math.hypot(...p);return r<.18||r>.757};
const pinchState=()=>{const [a,b]=[...pointers.values()];return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.hypot(a.x-b.x,a.y-b.y)}};
canvas.oncontextmenu=e=>e.preventDefault();
canvas.onpointerdown=e=>{
  pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  canvas.setPointerCapture(e.pointerId);
  tools(false);
  if(pointers.size===2){sim.grab(null);sim.carry(null);sketch=null;drag={pinch:true,...pinchState()};return}
  if(drag)return;
  if(orbitMode||e.button===2||e.button===1||e.shiftKey){drag={id:e.pointerId,orbit:true,x:e.clientX,y:e.clientY};canvas.style.cursor='grabbing';return}
  const hit=view.pick(e);
  if(hit?.kind==='arm'){
    const body=sim.bodies[PARTS.indexOf(hit.part)];
    drag={id:e.pointerId,part:hit.part,body,anchor:hit.point,local:sim.local(body,hit.point)};
    sim.grab({body,local:drag.local,target:hit.point});
    canvas.style.cursor='grabbing';return;
  }
  if(hit?.kind==='tower'){
    const t=sim.towers()[hit.tower].pos, p=view.point(e,hit.height);
    drag={id:e.pointerId,tower:true,index:hit.tower,height:hit.height,offset:[t[0]-p[0],t[1]-p[1]]};
    sim.carry({tower:hit.tower,target:[t[0],t[1]]});
    canvas.style.cursor='grabbing';return;
  }
  const p=view.point(e);
  if(!p||Math.abs(p[0])>2||Math.abs(p[1])>2)return;
  drag={id:e.pointerId,draw:true};sketch={points:[p],outside:outside(p)};
};
canvas.onpointermove=e=>{
  if(!pointers.has(e.pointerId)){
    if(!drag){
      const hit=orbitMode?null:view.pick(e);
      hover=hit?.kind==='arm'?hit.part:null;
      canvas.style.cursor=orbitMode||hit?'grab':'crosshair';
    }
    return;
  }
  pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(!drag)return;
  if(drag.pinch){
    if(pointers.size<2)return;
    const s=pinchState();view.orbit(s.x-drag.x,s.y-drag.y);
    if(drag.d>10&&s.d>10)view.zoomBy(s.d/drag.d);
    Object.assign(drag,s);top=false;return;
  }
  if(e.pointerId!==drag.id)return;
  if(drag.orbit){view.orbit(e.clientX-drag.x,e.clientY-drag.y);drag.x=e.clientX;drag.y=e.clientY;top=false;return}
  if(drag.part){const p=view.drag(e,drag.anchor);if(p)sim.grab({body:drag.body,local:drag.local,target:p});return}
  if(drag.tower){
    const p=view.point(e,drag.height);
    const sheet=v=>Math.max(-.85,Math.min(.85,v));   // keep carried towers on the paper
    if(p)sim.carry({tower:drag.index,target:[sheet(p[0]+drag.offset[0]),sheet(p[1]+drag.offset[1])]});
    return;
  }
  for(const event of e.getCoalescedEvents?.()||[e]){
    const p=view.point(event),last=sketch.points.at(-1);
    if(!p)continue;
    sketch.outside||=outside(p);
    if(Math.hypot(p[0]-last[0],p[1]-last[1])>.002)sketch.points.push(p);
  }
  if(sketch.outside)show('Outside reach · the arm will skip that part');
};
function release(e){
  if(!pointers.has(e.pointerId))return;
  pointers.delete(e.pointerId);
  if(!drag)return;
  if(drag.pinch){if(!pointers.size)drag=null;return}
  if(e.pointerId!==drag.id)return;
  const done=drag;drag=null;canvas.style.cursor=orbitMode?'grab':'crosshair';
  if(done.part){sim.grab(null);return}
  if(done.tower){sim.carry(null);return}
  if(done.orbit)return;
  const s=sketch;sketch=null;
  if(e.type==='pointercancel'||!s||s.points.length<2)return;
  addStroke(s.points);
}
canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=release;
canvas.onwheel=e=>{e.preventDefault();if(!drag)view.zoomBy(Math.exp(-e.deltaY*.0015))};

window.onkeydown=e=>{
  if(e.repeat||e.altKey||e.ctrlKey||e.metaKey||drag)return;
  if(e.key==='Escape'){tools(false);return}
  if('1234'.includes(e.key)){setInk(+e.key-1);return}
  if(e.key==='Backspace'||e.key==='Delete'){e.preventDefault();clearSheet();return}
  if(e.key.toLowerCase()==='m'){$('#sound').click();return}
  const id={c:'tools',' ':'pause',s:'slow',d:'detour',b:'challenge',r:'reset',z:'undo',t:'top',o:'orbit'}[e.key.toLowerCase()];
  if(id){e.preventDefault();$('#'+id).click()}
};
window.onresize=()=>view.resize();

// Hooks for tests and the film recorder: deterministic stepping and inspection.
window.screenPoint=(...p)=>view.screen(...p);
window.app={sim,planner,
  inspect:()=>({strokes:strokes.length,queue:queue.length,job:!!job,error,
    ink:strokes.reduce((s,k)=>s+k.segments.reduce((a,g)=>a+g.length,0),0)}),
  pause(v=true){paused=v;refresh()},
  advance(seconds){
    const n=Math.round(seconds/sim.DT);
    for(let i=0;i<n;i++){sim.step();if(i%25===24)tick()}
    tick();render();
  },
  draw:points=>addStroke(points),
  setInk,
  strokes:()=>strokes,
  grab:(part,target,local=[0,0,0])=>{const body=sim.bodies[PARTS.indexOf(part)];scripted=target?part:null;sim.grab(target?{body,local,target}:null)},
  shot:s=>{shot=s;document.body.classList.toggle('film',!!s);render()},
  carry:(tower,target)=>sim.carry(target?{tower,target}:null)};

view.fit({blocks:TOWERS,points:eight()},[]);
setInk(0);refresh();soundButton();
if(new URLSearchParams(location.search).has('detour'))sim.placeTowers([[.55,-.19],[.12,.4]]);
queue.push({points:eight(),color:0});
next();
requestAnimationFrame(frame);
