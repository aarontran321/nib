import {chromium} from 'playwright';
import assert from 'node:assert/strict';

// Browser regression for the live table: MuJoCo WASM steps in the page, so
// these checks drive it deterministically with app.advance() and real pointers.
//   PORT=8765 .venv/bin/python serve.py & node test_studio.mjs
const URL=process.env.URL||'http://127.0.0.1:8765/';
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
try{
  const page=await browser.newPage({viewport:{width:1280,height:800}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
    localStorage.setItem('muted','0'); // Old opt-in must not enable sound on load.
    window.audioContexts=0;
    window.AudioContext=class extends AudioContext {
      constructor(...args){super(...args);window.audioContexts++}
    };
  });
  await page.goto(URL);
  await page.waitForFunction(()=>window.app);
  await page.evaluate(()=>app.pause());
  const settle=()=>page.evaluate(()=>{let t=0;while(app.inspect().job&&t<60){app.advance(.1);t+=.1}return {t,...app.inspect()}});
  const inkError=pts=>page.evaluate(pts=>{
    const seg=(p,a,b)=>{const dx=b[0]-a[0],dy=b[1]-a[1],u=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy||1)));return Math.hypot(p[0]-a[0]-u*dx,p[1]-a[1]-u*dy)};
    const d=[];
    for(const g of app.strokes().at(-1).segments)for(const p of g){let m=1;for(let i=1;i<pts.length;i++)m=Math.min(m,seg(p,pts[i-1],pts[i]));d.push(m)}
    d.sort((a,b)=>a-b);return {n:d.length,p95:d[Math.floor(d.length*.95)]};
  },pts);
  async function stroke(points,z=0){
    const s=await page.evaluate(([p,z])=>p.map(q=>screenPoint(...q,z)),[points,z]);
    await page.mouse.move(...s[0]);await page.mouse.down();
    for(const q of s.slice(1))await page.mouse.move(...q,{steps:8});
    await page.mouse.up();
  }
  const EIGHT=Array.from({length:181},(_,i)=>[.455+.17*Math.sin(i*Math.PI/90),-.075+.125*Math.sin(i*Math.PI/45)]);

  // Ordinary interaction stays silent until the user explicitly enables sound.
  const sound=page.locator('#sound');
  await page.keyboard.press('Escape');
  await page.mouse.click(2,2);
  assert.equal(await sound.getAttribute('aria-pressed'),'false');
  assert.equal(await page.evaluate(()=>window.audioContexts),0);
  await sound.click();
  assert.equal(await sound.getAttribute('aria-pressed'),'true');
  assert.equal(await page.evaluate(()=>window.audioContexts),1);
  await page.keyboard.press('m');
  assert.equal(await sound.getAttribute('aria-pressed'),'false');

  // The opening figure eight is drawn live and lands on the request.
  let s=await settle();
  assert.equal(s.error,'');assert.equal(s.strokes,1);
  assert((await inkError(EIGHT)).p95<.0015);
  assert.equal(await page.getByText('Nib',{exact:true}).count(),0);

  // Drawn strokes queue and are drawn from wherever the arm actually is.
  await stroke([[.30,.25],[.42,.30],[.52,.18]]);
  await stroke([[.30,-.30],[.45,-.36],[.60,-.30]]);
  assert.equal((await page.evaluate(()=>app.inspect())).queue,1);
  s=await settle();
  assert.equal(s.strokes,3);assert.equal(s.error,'');
  await page.keyboard.press('z');
  assert.equal((await page.evaluate(()=>app.inspect())).strokes,2);
  await page.keyboard.press('Delete');
  assert.equal((await page.evaluate(()=>app.inspect())).strokes,0);

  // Shoving the elbow mid-stroke moves the pen; the motors recover the stroke.
  const shove=await page.evaluate(()=>{
    app.draw([[.3,-.25],[.6,-.25]]);app.advance(2.5);
    const a=app.sim.pose().tip;app.grab('Elbow',[.3,-.1,.6]);app.advance(.5);
    const b=app.sim.pose().tip,sat=app.sim.pose().saturated.slice();app.grab('Elbow',null);
    return {moved:Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2]),sat};
  });
  assert(shove.moved>.05,'a shove should move the pen');
  assert(shove.sat.some(Boolean),'a hard shove saturates a motor');
  s=await settle();assert.equal(s.error,'');

  // Carrying a tower onto a running stroke makes the arm re-plan around it.
  const carried=await page.evaluate(()=>{
    app.draw([[.35,.25],[.62,.05]]);app.advance(1.2);
    app.carry(0,[.5,.14]);app.advance(1.5);app.carry(0,null);app.advance(1);
    return app.sim.towers()[0].pos;
  });
  assert.match(await page.locator('#toast').textContent(),/Re-planned.*skipped ink/);
  assert(Math.hypot(carried[0]-.5,carried[1]-.14)<.01&&Math.abs(carried[2]-.135)<.003);
  s=await settle();assert.equal(s.error,'');

  // Pushing the arm through a tower knocks it over; the planner then treats it
  // as a lying box and skips ink across it rather than drawing through it.
  const fallen=await page.evaluate(()=>{
    app.grab('Elbow',[.05,.62,.2]);app.advance(1.5);app.grab('Elbow',null);app.advance(2);
    const t=app.sim.towers()[1];return {z:t.pos[2],up:Math.abs(t.mat[8])};
  });
  assert(fallen.z<.07&&fallen.up<.2,'tower should be lying down');

  // Physics settings change the drawing: weak motors sag, fast drawing overshoots.
  for(const [knobs,lo] of [[{speed:4},.004],[{strength:.12},.01]]){
    await page.evaluate(k=>{document.querySelector('#clear').click();app.sim.reset(app.planner.HOME,[[-.24,-.2],[.12,.4]]);
      app.sim.setKnobs({speed:1,strength:1,stiffness:1,payload:0,drag:.16,...k})},knobs);
    await page.evaluate(p=>app.draw(p),EIGHT);await settle();
    assert((await inkError(EIGHT)).p95>lo,JSON.stringify(knobs)+' should visibly degrade the ink');
  }
  await page.click('#tools');await page.click('#defaults');await page.keyboard.press('Escape');

  // Mobile: a real touch-sized stroke lands where it was drawn.
  await page.setViewportSize({width:375,height:790});
  await page.evaluate(()=>{document.querySelector('#clear').click();app.sim.reset(app.planner.HOME,[[-.24,-.2],[.12,.4]])});
  await page.keyboard.press('t');
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  await stroke([[.4,-.1],[.54,.02]]);
  s=await settle();assert.equal(s.error,'');
  const end=await page.evaluate(()=>app.strokes().at(-1).segments.at(-1).at(-1));
  assert(Math.hypot(end[0]-.54,end[1]-.02)<.004,JSON.stringify(end));

  // A stroke entirely inside the base's dead zone is refused with a reason.
  await stroke([[-.13,.06],[-.12,-.07]]);
  s=await settle();assert.match(s.error,/unreachable/);

  // A tower thrown far off the table no longer blocks drawing.
  await page.evaluate(()=>{document.querySelector('#clear').click();app.sim.reset(app.planner.HOME,[[2.3,.4],[.12,.4]])});
  await page.evaluate(()=>app.draw(Array.from({length:40},(_,i)=>[.35+i*.004,-.1])));
  s=await settle();assert.equal(s.error,'');assert(s.ink>20,'far tower blocked the stroke');

  // Dragging the pen across the paper by hand leaves its own, undoable ink.
  const idle=await page.evaluate(()=>{
    document.querySelector('#clear').click();app.sim.reset(app.planner.HOME,[[-.24,-.2],[.12,.4]]);
    app.pause(true);
    for(let i=0;i<40;i++){app.grab('Stylus',[.45+i*.004,0,-.05]);app.advance(.05)}
    app.grab('Stylus',null);app.advance(1);
    const n=app.inspect().ink;document.querySelector('#undo').click();
    const r={n,strokes:app.strokes().length,after:app.inspect().ink};app.pause(false);return r;
  });
  assert(idle.n>20&&idle.after===0,JSON.stringify(idle));
  assert.deepEqual(errors,[]);
  console.log('Passed live drawing, queueing, undo, clear, shove, tower carry, knock-over, physics knobs, mobile, unreachable input, far towers and hand-drawn ink');
}finally{await browser.close()}
