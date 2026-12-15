import {film} from "./film.js";
import {makeView} from './view.js';
const $=s=>document.querySelector(s), canvas=$('canvas'), view=makeView(canvas);
const minRadius=.18;
const play=$('#play'),slider=$('#time'),history=[];
const example=(block=[-.24,-.20])=>({
  points:Array.from({length:181},(_,i)=>[.455+.17*Math.sin(i*Math.PI/90),-.075+.125*Math.sin(i*Math.PI/45)]),blocks:[block,[.12,.4]]
});
let scene=example(), data=null, index=0, drag=null, orbit=false, top=false;
let animation=0, request=0, busy=false, camera=null;
const current=()=>data?.frames[index]?.[0]||0;
const duration=()=>data?.frames.at(-1)?.[0]||0;
let hint;
function tools(open){
  $('#panel').hidden=!open;
  $('#tools').setAttribute('aria-expanded',open);
}
$('#tools').onclick=()=>tools($('#panel').hidden);
$('#panel').addEventListener('click',e=>{
  if(e.target.closest('button')&&e.target.id!=='play')tools(false);
});
function show(text,bad=false){
  clearTimeout(hint);
  hint=setTimeout(()=>$('output').classList.remove('active'),bad?6500:3100);
  $('output').textContent=text;
  $('output').className=bad?'active bad':'active';
}
function paint(){
  view.draw(scene,data,index,!!drag&&!drag.orbit,camera);
  const force=data?.physics?.[index]?.[1]||0;
  $('#load').textContent=data?.frames[index]?.[5]?('Contact · '+force.toFixed(2)+' N'):'Pen raised';
  slider.value=current();
  $('time').textContent=current().toFixed(2)+' s';
}
function seek(t){
  while(index>0 && current()>t)index--;
  while(index+1<data.frames.length&&data.frames[index+1][0]<=t)index++;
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
    if(current()>=duration())pause();else animation=requestAnimationFrame(tick);
  }
  animation=requestAnimationFrame(tick);
}
async function rewind(token){
  const from=current(),start=performance.now();
  while(index>0&&token===request){
    await new Promise(requestAnimationFrame);
    if(token===request)seek(Math.max(0,from*(1-(performance.now()-start)/600)));
  }
}
function lock(value){
  busy=value;slider.disabled=play.disabled=value||!duration();
}
async function submit(next){
  const token=++request;
  pause();lock(true);window.runData=null;
  show('Planning…');$('small').textContent='';
  try{
    const [result]=await Promise.all([
      fetch('/spatial',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(next)}).then(r=>r.json()),
      rewind(token)
    ]);
    if(token!==request)return;
    scene=next;data=result;index=0;
    window.runData=data;slider.max=duration()||1;
    view.fit(scene,data.frames);paint();lock(false);
    if(!duration()){show(data.error||'No safe route',true);return}
    $('small').textContent='Plan '+Math.round(data.planMs)+' ms · Sim '+Math.round(data.simMs)+' ms';
    const notes=[];

    if(data.detours)notes.push(data.detours+' pen-up detour'+(data.detours===1?'':'s'));
    if(data.skipped.length)notes.push('Orange dashes mark skipped ink');
    show(notes.join(' · ')||'Draw on the table or drag the orange towers.');
    resume();
  }catch(error){
    if(token===request){console.error(error);lock(false);show('Simulation unavailable. Try Reset.',true)}
  }
}
function replace(next){
  if(drag||busy)return;
  history.push(scene);if(history.length>40)history.shift();
  $('#undo').disabled=false;submit(next);
}
function mode(value){
  orbit=value;
  $('#orbit').setAttribute('aria-pressed',orbit);
  $('#draw').setAttribute('aria-pressed',!orbit);
  canvas.style.cursor=orbit?'grab':'crosshair';
}
function resetCamera(overhead){
  top=overhead;view.reset(top);mode(false);
  $('#top').textContent=top?'Studio':'Top view';paint();
}
$('#orbit').onclick=()=>mode(true);
$('#draw').onclick=()=>mode(false);
$('#top').onclick=()=>resetCamera(!top);
canvas.oncontextmenu=e=>e.preventDefault();
canvas.onpointerdown=e=>{
  if(drag||busy)return;
  canvas.setPointerCapture(e.pointerId);
  const rotate=orbit||e.button===2||e.shiftKey;
  const hit=rotate?null:view.hit(e),tower=hit?.tower,block=!!hit;
  tools(false);
  const p=view.point(e,hit?.height);
  if(!rotate&&(!p||Math.abs(p[0])>.82||Math.abs(p[1])>.78))return;
  drag={id:e.pointerId,orbit:rotate,block,tower,x:e.clientX,y:e.clientY,p,height:hit?.height,old:scene,playing:!!animation};
  if(rotate){canvas.style.cursor='grabbing';return}
  pause();
  if(!block){scene={...scene,points:[drag.p]};drag.outside=outside(drag.p)}
  show(block?'Release to check clearance.':'Release to trace.');paint();
};
function outside(p){
  const r=Math.hypot(...p);
  return r<minRadius||r>.757;
}
canvas.onpointermove=e=>{
  if(!drag){canvas.style.cursor=orbit||view.hit(e)?'grab':'crosshair';return}
  if(e.pointerId!==drag.id)return;
  if(drag.orbit){
    view.orbit(e.clientX-drag.x,e.clientY-drag.y);drag.x=e.clientX;drag.y=e.clientY;
    top=false;$('#top').textContent='Top view';
  }else if(drag.block){
    const p=view.point(e,drag.height);
    if(!p)return;
    const blocks=drag.old.blocks.slice();
    blocks[drag.tower]=blocks[drag.tower].map((v,i)=>Math.max(-.71,Math.min(.71,v+p[i]-drag.p[i])));
    scene={...scene,blocks};
  }else{
    const coalesced=e.getCoalescedEvents?.();
    for(const event of coalesced?.length?coalesced:[e]){
      const p=view.point(event),last=scene.points.at(-1);
      if(!p)continue;
      drag.outside||=outside(p);
      if(Math.hypot(p[0]-last[0],p[1]-last[1])>.002)scene.points.push(p);
    }
    if(drag.outside)show('Outside reach · keep your stroke between the guides.',true);
  }
  paint();
};
canvas.onpointercancel=canvas.onlostpointercapture=e=>{
  if(!drag||e.pointerId!==drag.id)return;
  const prev=drag,next=scene;drag=null;scene=prev.old;mode(orbit);
  if(prev.orbit)return;
  if(e.type==='pointercancel'||next===scene||next.points.length<2){
    paint();show(data.error||'Draw on the table or drag the orange towers.',!!data.error);if(prev.playing)resume();
  }else replace(next);
};
canvas.onwheel=e=>{e.preventDefault();if(!busy&&!drag){view.zoomBy(Math.exp(-e.deltaY*.001));paint()}};
play.onclick=async()=>{
  if(drag||busy)return;
  if(animation){pause();return}
  if(index===data.frames.length-1){lock(true);await rewind(++request);lock(false)}
  resume();
};
slider.oninput=()=>{seek(+slider.value);pause()};
$('#detour').onclick=()=>replace(example([.55,-.19]));
$('#challenge').onclick=()=>replace(example([.125,-.172]));
$('#reset').onclick=()=>{if(!drag&&!busy){resetCamera(false);replace(example())}};
$('#undo').onclick=()=>{
  if(drag||busy||!history.length)return;
  submit(history.pop());$('#undo').disabled=!history.length;
};
window.onkeydown=e=>{
  if(screening){if(e.key==="Escape")exitFilm();return}
  if(e.repeat||e.altKey||e.ctrlKey||e.metaKey||drag||busy)return;
  if(e.key==='Escape'){tools(false);return}
  const id={c:'tools',f:"watch",' ':'play',d:'detour',b:'challenge',r:'reset',z:'undo',t:'top'}[e.key.toLowerCase()];
  if(id){e.preventDefault();$('#'+id).click()}
};
window.onresize=()=>{view.resize();paint()};
window.seek=t=>{seek(t);pause()};
window.screenPoint=(...p)=>view.screen(...p);
view.fit(scene,[]);paint();submit(new URLSearchParams(location.search).has('detour')?example([.55,-.19]):scene);

// The film uses the same renderer, pen loads and timestamped poses as playback.
window.filmFrame=t=>{
  pause();
  const shot=film(t);
  document.body.classList.add('film');

  camera={...shot.shot,reveal:shot.reveal};
  seek(shot.motion);
};

// Watch a separate measured example without losing a drawing or its playhead.
let screening=null;
function exitFilm(){
  if(!screening)return;
  const saved=screening;screening=null;
  cancelAnimationFrame(saved.raf);
  document.body.classList.remove('film');
  scene=saved.scene;data=saved.data;index=saved.index;camera=null;
  lock(false);paint();pause();
  if(saved.playing)resume();
}
$('#exit').onclick=exitFilm;
$('#watch').onclick=async()=>{
  if(drag||busy||screening)return;
  const saved={scene,data,index,playing:!!animation};
  pause();lock(true);
  const preset=example([.55,-.19]);
  try{
    const result=await fetch('/spatial',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(preset)}).then(r=>r.json());
    if(!result.frames.length)throw Error(result.error);
    scene=preset;data=result;index=0;screening=saved;
    const start=performance.now();
    function step(now){
      const t=(now-start)/1000;
      if(t>=16){exitFilm();return}
      window.filmFrame(t);
      saved.raf=requestAnimationFrame(step);
    }
    saved.raf=requestAnimationFrame(step);
  }catch(error){lock(false);show('Film unavailable. Try again.',true)}
};
