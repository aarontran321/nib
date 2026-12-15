import {film} from './film.js';
import {makeView} from './view.js';

// A sheet of paper the arm keeps drawing on. Each stroke is simulated in
// MuJoCo starting from the pose where the previous stroke physically ended.
const $=s=>document.querySelector(s), canvas=$('canvas'), view=makeView(canvas);
const minRadius=.18, maxRadius=.757;
const INKS=['#1849bb','#26282b','#c4283d','#178a5c'];
const TOWERS=[[-.24,-.20],[.12,.4]];
const eight=()=>Array.from({length:181},(_,i)=>[.455+.17*Math.sin(i*Math.PI/90),-.075+.125*Math.sin(i*Math.PI/45)]);
const play=$('#play'),slider=$('#time');

let towers=TOWERS.map(t=>t.slice());
let sheet=[];          // committed strokes: {frames,color,points}
let live=null;         // {points,color,start,data,index}
let queue=[];          // drawn strokes waiting for the arm
let rest=null;         // last measured frame: where the arm is now
let restGap=.012;
let armEnd=null;       // measured joint pose handed to the next stroke
let ink=0, sketch=null, drag=null, top=false, orbitMode=false, camera=null;
let animation=0, request=0, busy=false, hint, screening=null, touched=false;
const pointers=new Map();

const data=()=>live?.data;
const frames=()=>data()?.frames||[];
const current=()=>frames()[live?.index??0]?.[0]||0;
const duration=()=>frames().at(-1)?.[0]||0;

// ---------- chrome ----------
function tools(open){
  $('#panel').hidden=!open;
  $('#tools').setAttribute('aria-expanded',open);
}
$('#tools').onclick=()=>tools($('#panel').hidden);
$('#panel').addEventListener('click',e=>{
  if(e.target.closest('button')&&!['play','orbit','draw'].includes(e.target.id))tools(false);
});
function show(text,bad=false){
  clearTimeout(hint);
  const out=$('output');
  if(!text){out.classList.remove('active');return}
  hint=setTimeout(()=>out.classList.remove('active'),bad?6000:2800);
  out.textContent=text;
  out.className=bad?'active bad':'active';
}
function setInk(i){
  ink=i;
  document.querySelectorAll('.ink').forEach((b,j)=>b.setAttribute('aria-pressed',j===i));
}
document.querySelectorAll('.ink').forEach((b,i)=>{b.style.setProperty('--c',INKS[i]);b.onclick=()=>setInk(i)});
function refreshButtons(){
  const any=!!(sheet.length||live||queue.length);
  $('#undo').disabled=!any;$('#clear').disabled=!any;
  slider.disabled=play.disabled=busy||!duration();
  $('#queue').textContent=queue.length?'+'+queue.length:'';
}

// ---------- rendering ----------
function paint(){
  const f=frames(), i=live?.index??0;
  const sample=f[i]||rest;
  const gap=f.length?data().physics?.[i]?.[0]??.012:restGap;
  view.draw({
    towers,sample,gap,
    request:sketch?{points:sketch.points}:(!live||live.erased?null:live),
    pending:queue.map(q=>({points:q.points,color:INKS[q.color]})),
    live:live&&f.length&&!live.erased?{frames:f,index:i,color:INKS[live.color],skipped:data().skipped}:null,
    editing:!!sketch,shot:camera,
  });
  const force=data()?.physics?.[i]?.[1]||0;
  $('#load').textContent=f[i]?.[5]?('Contact · '+force.toFixed(2)+' N'):'Pen raised';
  slider.max=duration()||1;slider.value=current();
  $('time').textContent=current().toFixed(2)+' s';
}
function commitSheet(){view.setSheet(sheet.map(s=>({frames:s.frames,color:INKS[s.color]})))}

// ---------- playback ----------
function seek(t){
  if(!live)return paint();
  const f=frames();
  while(live.index>0&&f[live.index][0]>t)live.index--;
  while(live.index+1<f.length&&f[live.index+1][0]<=t)live.index++;
  paint();
}
function pause(){
  cancelAnimationFrame(animation);animation=0;
  play.textContent=duration()&&current()>=duration()?'↻ Replay':'▶ Play';
}
function resume(){
  if(!duration()||busy)return;
  const start=performance.now()-current()*1000;
  play.textContent='Ⅱ Pause';
  function tick(now){
    seek((now-start)/1000);
    if(current()>=duration()){pause();finished()}
    else animation=requestAnimationFrame(tick);
  }
  animation=requestAnimationFrame(tick);
}
async function rewind(token){
  if(!live||!frames().length)return;
  const from=current(),start=performance.now();
  while(live&&live.index>0&&token===request){
    await new Promise(requestAnimationFrame);
    if(token===request)seek(Math.max(0,from*(1-(performance.now()-start)/600)));
  }
}
// When a run ends the arm rests at its last measured frame.
function finished(){
  const f=frames();
  if(f.length){rest=f.at(-1);restGap=data().physics.at(-1)[0];armEnd=data().end}
  if(queue.length)next();
}
function settle(){
  // Move the live stroke onto the sheet. The ink is exactly what MuJoCo drew.
  if(live&&frames().length&&!live.erased){sheet.push({frames:frames(),color:live.color,points:live.points});commitSheet()}
  live=null;
}

// ---------- simulation ----------
async function simulate(stroke){
  const body={points:stroke.points,blocks:towers,...(stroke.start?{start:stroke.start}:{})};
  const r=await fetch('/spatial',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  return r.json();
}
async function run(stroke,{replay=false}={}){
  const token=++request;
  pause();busy=true;refreshButtons();window.runData=null;
  // Most plans take a few hundred ms; only mention planning if it drags on.
  const waiting=queue.length;
  const slow=setTimeout(()=>token===request&&busy&&show(waiting?'Planning · '+(waiting+1)+' strokes waiting':'Planning…'),450);
  try{
    const [result]=await Promise.all([simulate(stroke),replay?rewind(token):null]);
    if(token!==request)return;
    clearTimeout(slow);window.runData=result;busy=false;
    if(!result.frames.length){
      if(replay&&live){
        // The arm was rewound to this stroke's start; it stays there.
        rest=frames()[0]||rest;restGap=data()?.physics?.[0]?.[0]??restGap;armEnd=live.start||null;
        live.data=result;live.index=0;
      }
      show(result.error||'No safe route',true);
      refreshButtons();paint();
      if(!replay&&queue.length)next();
      return;
    }
    live={...stroke,data:result,index:0};
    $('small').textContent='Plan '+Math.round(result.planMs)+' ms · Sim '+Math.round(result.simMs)+' ms';
    const notes=[];
    if(result.detours)notes.push(result.detours+' pen-up detour'+(result.detours===1?'':'s'));
    if(result.outOfReach)notes.push('out-of-reach parts skipped');
    else if(result.skipped.length)notes.push('orange dashes mark skipped ink');
    if(notes.length)show(notes.join(' · ').replace(/^./,c=>c.toUpperCase()));else show('');
    refreshButtons();paint();resume();
  }catch(error){
    if(token===request){console.error(error);busy=false;refreshButtons();show('Simulation unavailable. Try again.',true)}
  }
}
function next(){
  if(busy||animation||!queue.length)return;
  // Never start a stroke from a half-finished motion: let the arm finish first.
  if(live&&frames().length&&live.index<frames().length-1){resume();return}
  settle();
  const stroke=queue.shift();
  run({...stroke,start:armEnd});
}
function addStroke(points){
  queue.push({points,color:ink});
  if(!touched){touched=true;document.body.classList.add('touched')}
  refreshButtons();
  if(!busy&&!animation)next();else{paint();show(queue.length+' stroke'+(queue.length>1?'s':'')+' queued')}
}
// Moving a tower re-plans the newest stroke from the pose it started at.
function replan(){
  if(!live||live.erased){paint();return}
  run({points:live.points,color:live.color,start:live.start},{replay:true}).then(()=>{if(!animation&&!busy&&queue.length)next()});
}

// ---------- actions ----------
function undo(){
  if(busy||drag)return;
  if(queue.length)queue.pop();
  else if(live&&!live.erased)erase();
  else if(sheet.length){sheet.pop();commitSheet()}
  refreshButtons();paint();
}
// Erasing a stroke the arm is still drawing hides its ink; the arm keeps moving
// to its measured end so the next stroke starts from a real resting pose.
function erase(){
  if(live.index>=frames().length-1){live=null;window.runData=null}
  else live.erased=true;
}
function clearSheet(){
  if(busy||drag)return;
  queue=[];sheet=[];commitSheet();
  if(live)erase();
  refreshButtons();paint();
}
function preset(blocks,points=eight()){
  if(busy||drag)return;
  pause();queue=[];if(live)live.erased=true;
  towers=blocks.map(b=>b.slice());
  queue.push({points,color:ink});next();
}
function resetAll(){
  if(busy||drag)return;
  pause();queue=[];sheet=[];commitSheet();if(live)live.erased=true;
  towers=TOWERS.map(t=>t.slice());resetCamera(false);
  queue.push({points:eight(),color:0});next();
}
function resetCamera(overhead){
  top=overhead;view.reset(top);
  $('#top').textContent=top?'Studio view':'Top view';paint();
}
function mode(value){
  orbitMode=value;
  $('#orbit').setAttribute('aria-pressed',orbitMode);
  $('#draw').setAttribute('aria-pressed',!orbitMode);
  canvas.style.cursor=orbitMode?'grab':'crosshair';
}

$('#undo').onclick=undo;
$('#clear').onclick=clearSheet;
$('#orbit').onclick=()=>mode(true);
$('#draw').onclick=()=>mode(false);
$('#top').onclick=()=>resetCamera(!top);
$('#detour').onclick=()=>preset([[.55,-.19],[.12,.4]]);
$('#challenge').onclick=()=>preset([[.125,-.172],[.12,.4]]);
$('#reset').onclick=resetAll;
play.onclick=async()=>{
  if(drag||busy||!live)return;
  if(animation){pause();return}
  if(live.index===frames().length-1){busy=true;await rewind(++request);busy=false}
  resume();
};
slider.oninput=()=>{seek(+slider.value);pause()};

// ---------- pointer: draw, drag towers, orbit, pinch ----------
const outside=p=>{const r=Math.hypot(...p);return r<minRadius||r>maxRadius};
function pinchState(){
  const [a,b]=[...pointers.values()];
  return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.hypot(a.x-b.x,a.y-b.y)};
}
canvas.oncontextmenu=e=>e.preventDefault();
canvas.onpointerdown=e=>{
  if(screening)return;
  pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  canvas.setPointerCapture(e.pointerId);
  tools(false);
  if(pointers.size===2){
    // A second finger turns any gesture into orbit and pinch zoom.
    if(drag?.block){towers=drag.old}
    sketch=null;drag={pinch:true,...pinchState()};paint();return;
  }
  if(drag)return;
  const rotate=orbitMode||e.button===2||e.shiftKey||e.button===1;
  if(rotate){drag={id:e.pointerId,orbit:true,x:e.clientX,y:e.clientY};canvas.style.cursor='grabbing';return}
  const hit=busy?null:view.hit(e);
  const p=view.point(e,hit?.height);
  if(!p||Math.abs(p[0])>2||Math.abs(p[1])>2)return;
  if(hit){
    drag={id:e.pointerId,block:true,tower:hit.tower,p,height:hit.height,old:towers.map(t=>t.slice())};
    pause();show('Release to re-plan around it');paint();return;
  }
  drag={id:e.pointerId,draw:true};
  sketch={points:[p],outside:outside(p)};
  paint();
};
canvas.onpointermove=e=>{
  if(!pointers.has(e.pointerId)){
    if(!drag&&!screening)canvas.style.cursor=orbitMode?'grab':view.hit(e)?'grab':'crosshair';
    return;
  }
  pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(!drag)return;
  if(drag.pinch){
    if(pointers.size<2)return;
    const s=pinchState();
    view.orbit(s.x-drag.x,s.y-drag.y);
    if(drag.d>10&&s.d>10)view.zoomBy(s.d/drag.d);
    Object.assign(drag,s);top=false;paint();return;
  }
  if(e.pointerId!==drag.id)return;
  if(drag.orbit){
    view.orbit(e.clientX-drag.x,e.clientY-drag.y);drag.x=e.clientX;drag.y=e.clientY;
    top=false;$('#top').textContent='Top view';
  }else if(drag.block){
    const p=view.point(e,drag.height);
    if(!p)return;
    towers=drag.old.map(t=>t.slice());
    towers[drag.tower]=towers[drag.tower].map((v,i)=>Math.max(-.85,Math.min(.85,v+p[i]-drag.p[i])));
  }else if(drag.draw){
    const list=e.getCoalescedEvents?.();
    for(const event of list?.length?list:[e]){
      const p=view.point(event),last=sketch.points.at(-1);
      if(!p)continue;
      sketch.outside||=outside(p);
      if(Math.hypot(p[0]-last[0],p[1]-last[1])>.002)sketch.points.push(p);
    }
    if(sketch.outside)show('Outside reach · the arm will skip that part');
  }
  paint();
};
function release(e){
  if(!pointers.has(e.pointerId))return;
  pointers.delete(e.pointerId);
  if(!drag)return;
  if(drag.pinch){if(!pointers.size)drag=null;return}
  if(e.pointerId!==drag.id)return;
  const done=drag;drag=null;mode(orbitMode);
  if(done.orbit)return;
  if(done.block){
    const moved=towers.some((t,i)=>t[0]!==done.old[i][0]||t[1]!==done.old[i][1]);
    if(e.type==='pointercancel'||!moved){towers=done.old;paint();show('');return}
    replan();return;
  }
  const s=sketch;sketch=null;
  if(e.type==='pointercancel'||!s||s.points.length<2){paint();return}
  addStroke(s.points);
}
canvas.onpointerup=canvas.onpointercancel=release;
canvas.onlostpointercapture=release;
canvas.onwheel=e=>{e.preventDefault();if(!drag&&!screening){view.zoomBy(Math.exp(-e.deltaY*.0015));paint()}};

window.onkeydown=e=>{
  if(screening){if(e.key==='Escape')exitFilm();return}
  if(e.repeat||e.altKey||e.ctrlKey||e.metaKey||drag)return;
  if(e.key==='Escape'){tools(false);return}
  if('1234'.includes(e.key)&&e.key!==''){setInk(+e.key-1);return}
  if(e.key==='Backspace'||e.key==='Delete'){e.preventDefault();clearSheet();return}
  const id={c:'tools',f:'watch',' ':'play',d:'detour',b:'challenge',r:'reset',z:'undo',t:'top',o:'orbit'}[e.key.toLowerCase()];
  if(id){e.preventDefault();$('#'+id).click()}
};
window.onresize=()=>{view.resize();paint()};

// Hooks for tests and the recorder.
window.seek=t=>{seek(t);pause();if(live&&duration()&&current()>=duration())finished()};
window.inspect=()=>({sheet:sheet.length,queue:queue.length,live:!!live&&!live.erased,busy,playing:!!animation,towers,
  first:frames()[0],last:frames().at(-1)});
window.screenPoint=(...p)=>view.screen(...p);
window.hitAt=(x,y)=>view.hit({clientX:x,clientY:y});

view.fit({blocks:towers,points:eight()},[]);
setInk(0);refreshButtons();paint();
queue.push({points:eight(),color:0});
if(new URLSearchParams(location.search).has('detour'))towers=[[.55,-.19],[.12,.4]];
next();

// ---------- film ----------
// The film uses the same renderer, pen loads and timestamped poses as playback.
window.filmFrame=t=>{
  pause();
  const shot=film(t);
  document.body.classList.add('film');
  camera={...shot.shot,reveal:shot.reveal};
  seek(shot.motion);
};
function exitFilm(){
  if(!screening)return;
  const saved=screening;screening=null;
  cancelAnimationFrame(saved.raf);
  document.body.classList.remove('film');
  ({towers,live,rest,restGap}=saved);camera=null;
  window.runData=live?.data||null;busy=false;
  refreshButtons();paint();pause();
  if(saved.playing)resume();
}
$('#exit').onclick=exitFilm;
$('#watch').onclick=async()=>{
  if(drag||busy||screening)return;
  const saved={towers,live,rest,restGap,playing:!!animation};
  pause();busy=true;
  const blocks=[[.55,-.19],[.12,.4]];
  try{
    const result=await fetch('/spatial',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({points:eight(),blocks})}).then(r=>r.json());
    if(!result.frames.length)throw Error(result.error);
    towers=blocks;live={points:eight(),color:0,data:result,index:0};screening=saved;
    const start=performance.now();
    function step(now){
      const t=(now-start)/1000;
      if(t>=16){exitFilm();return}
      window.filmFrame(t);
      saved.raf=requestAnimationFrame(step);
    }
    saved.raf=requestAnimationFrame(step);
  }catch(error){busy=false;show('Film unavailable. Try again.',true)}
};
