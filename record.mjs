import {chromium} from 'playwright';
import {mkdir, rename, access} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {once} from 'node:events';

// A 20 s film of the live simulation. Each frame lands on the nearest
// physics step to its end time, so the film is deterministic and shows real physics:
// a shove, a carried tower forcing a re-plan, and a tower knocked over.
//   PORT=8765 .venv/bin/python serve.py & node record.mjs [--stills]
const URL=process.env.URL||'http://127.0.0.1:8765/';
const OUT='captures/live.mp4', FPS=30, LENGTH=20;
const stills=process.argv.includes('--stills');

// Camera keyframes: azimuth, tilt from vertical, span (m), centre, and how much
// the centre follows the pen tip (0..1).
const KEYS=[
  [0,   {az:.95,tilt:1.17,span:1.55,center:[.2,0,.18],follow:0}],
  [2.0, {az:.55,tilt:1.08,span:1.05,center:[.28,-.05,.22],follow:0}],
  [3.4, {az:.25,tilt:1.02,span:.9,center:[.3,-.06,.25],follow:0}],
  [4.6, {az:-.15,tilt:1.1,span:.55,center:[.45,-.08,.1],follow:.6}],
  [8.0, {az:-.5,tilt:1.05,span:.6,center:[.45,-.08,.1],follow:.6}],
  [9.3, {az:-.35,tilt:1.0,span:1.25,center:[.25,-.08,.12],follow:0}],
  [12.4,{az:-.15,tilt:1.05,span:1.15,center:[.33,-.1,.12],follow:.2}],
  [14.6,{az:.55,tilt:1.12,span:1.3,center:[.18,.15,.16],follow:0}],
  [17.6,{az:.8,tilt:.95,span:1.35,center:[.2,.08,.14],follow:0}],
  [20,  {az:.35,tilt:.55,span:1.6,center:[.28,0,.05],follow:0}],
];
const ease=x=>x*x*(3-2*x);
function camera(t,tip){
  let i=0;while(i<KEYS.length-2&&KEYS[i+1][0]<=t)i++;
  const [t0,a]=KEYS[i],[t1,b]=KEYS[i+1],u=ease(Math.min(1,Math.max(0,(t-t0)/(t1-t0))));
  const mix=(x,y)=>x+(y-x)*u;
  const follow=mix(a.follow,b.follow);
  const center=a.center.map((c,j)=>mix(c,b.center[j]));
  if(tip)for(let j=0;j<3;j++)center[j]+=(tip[j]-center[j])*follow;
  return {az:mix(a.az,b.az),tilt:mix(a.tilt,b.tilt),span:mix(a.span,b.span),center};
}

// Scripted hands. Each returns what to do at film time t.
const EIGHT=Array.from({length:181},(_,i)=>[.455+.17*Math.sin(i*Math.PI/90),-.075+.125*Math.sin(i*Math.PI/45)]);
const LINE=Array.from({length:40},(_,i)=>[.27+i*.0095,-.3+i*.0068]);
function script(t,page){
  return page.evaluate(([t,EIGHT,LINE])=>{
    const s=window.__film||(window.__film={});
    const once=(k,f)=>{if(!s[k]){s[k]=1;f()}};
    if(t>=0)once('eight',()=>{app.setInk(0);app.draw(EIGHT)});
    // A shove: pull the elbow up and sideways, then let go.
    if(t>=2.3&&t<3.1){
      const e=app.sim.bodyPoint(app.sim.bodies[2],[0,0,0]);
      s.shove??=[e[0]-.06,e[1]+.1,e[2]+.16];
      app.grab('Elbow',s.shove);
    }
    if(t>=3.1)once('release',()=>app.grab('Elbow',null));
    if(t>=9.0)once('line',()=>{app.setInk(2);app.draw(LINE)});
    // Carry the near tower onto the red line while it is being drawn.
    if(t>=9.6&&t<11.4){
      const u=Math.min(1,(t-9.6)/1.5),k=u*u*(3-2*u);
      app.carry(0,[-.24+(.455+.24)*k,-.2+(-.135+.2)*k]);
    }
    if(t>=11.4)once('drop',()=>app.carry(0,null));
    // Push the arm through the far tower.
    if(t>=15.0&&t<16.8){
      // Take the wrist by hand and sweep it low through the far tower.
      const u=Math.min(1,(t-15)/1.6),k=u*u*(3-2*u);
      app.grab('Chuck',[.42-.5*k,.12+.45*k,.14]);
    }
    if(t>=16.8)once('free',()=>app.grab('Chuck',null));
  },[t,EIGHT,LINE]);
}

await mkdir('captures',{recursive:true});
try{await access(OUT);await rename(OUT,OUT.replace('.mp4','-previous.mp4'))}catch{}
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
try{
  const page=await browser.newPage({viewport:{width:1920,height:1080}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(URL);
  await page.waitForFunction(()=>window.app);
  await page.evaluate(()=>{
    app.pause();document.querySelector('#clear').click();
    app.sim.reset(app.planner.HOME,[[-.24,-.20],[.12,.4]]);
  });
  const startTime=await page.evaluate(()=>app.sim.d.time);
  const encoder=stills?null:spawn('ffmpeg',['-loglevel','error','-y','-f','image2pipe','-framerate',String(FPS),
    '-vcodec','mjpeg','-i','-','-an','-pix_fmt','yuv420p','-c:v','libx264','-crf','16','-movflags','+faststart',OUT],
    {stdio:['pipe','inherit','inherit']});
  const done=encoder&&once(encoder,'close');
  const marks=new Set([15,75,110,200,290,330,380,470,520,590]);
  for(let f=0;f<FPS*LENGTH;f++){
    const t=f/FPS;
    await script(t,page);
    const tip=await page.evaluate(([frame,fps])=>{
      const dt=app.sim.DT;
      const step=i=>Math.round(i/(fps*dt));
      app.advance((step(frame+1)-step(frame))*dt);
      return app.sim.pose().tip;
    },[f,FPS]);
    await page.evaluate(s=>app.shot(s),camera(t,tip));
    if(stills&&!marks.has(f))continue;
    const frame=await page.screenshot({type:'jpeg',quality:94,path:stills?`captures/still${f}.jpg`:undefined});
    if(encoder&&!encoder.stdin.write(frame))await once(encoder.stdin,'drain');
  }
  const elapsed=await page.evaluate(()=>app.sim.d.time)-startTime;
  console.log('Simulated seconds:',elapsed);
  if(!Number.isFinite(elapsed)||Math.abs(elapsed-LENGTH)>1e-6)throw Error('Simulation clock drift');
  console.log(JSON.stringify(await page.evaluate(()=>({...app.inspect(),towers:app.sim.towers().map(t=>[...t.pos.map(v=>+v.toFixed(3)),+t.mat[8].toFixed(2)])}))));
  if(encoder){encoder.stdin.end();if((await done)[0])throw Error('Encoding failed')}
  if(errors.length)throw Error(errors.join('\n'));
}finally{await browser.close()}
