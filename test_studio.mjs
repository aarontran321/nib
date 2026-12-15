import {chromium} from 'playwright';
import assert from 'node:assert/strict';

// Browser regression for the drawing table. Run against a live server:
//   PORT=8765 .venv/bin/python serve.py & node test_studio.mjs
const URL=process.env.URL||'http://127.0.0.1:8765/';
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
try{
  const page=await browser.newPage({viewport:{width:1280,height:800}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(URL);
  // Wait for the arm to be idle, skipping playback to the measured end.
  async function idle(){
    for(;;){
      await page.waitForFunction(()=>window.inspect&&!inspect().busy);
      const s=await page.evaluate(()=>{seek(1e9);return inspect()});
      if(!s.queue&&!s.busy)return page.evaluate(()=>[runData?.error??'',runData?.detours??0,inspect()]);
    }
  }
  async function stroke(points,z=0){
    const s=await page.evaluate(([p,z])=>p.map(q=>screenPoint(...q,z)),[points,z]);
    await page.mouse.move(...s[0]);await page.mouse.down();
    for(const q of s.slice(1))await page.mouse.move(...q,{steps:8});
    await page.mouse.up();
  }
  let [error,detours,state]=await idle();
  assert.deepEqual([error,detours,state.sheet,state.live],['',0,0,true]);
  assert.equal(await page.locator('#panel').isVisible(),false);
  assert.equal(await page.getByText('Nib',{exact:true}).count(),0);

  // Several strokes drawn back to back queue up and chain without jumps.
  const before=state.last;
  await stroke([[.30,.25],[.42,.30],[.52,.18]]);
  await stroke([[.30,-.30],[.45,-.36],[.60,-.30]]);
  assert((await page.evaluate(()=>inspect().queue))>=1);
  [error,,state]=await idle();
  assert.equal(error,'');
  assert.equal(state.sheet,2);
  assert.ok(state.first[1]!==before[1]); // started from the previous stroke's end, not home
  await page.keyboard.press('z');
  assert.equal((await page.evaluate(()=>inspect())).live,false);
  await page.keyboard.press('z');
  assert.equal((await page.evaluate(()=>inspect())).sheet,1);
  await page.keyboard.press('Delete');
  assert.equal((await page.evaluate(()=>inspect())).sheet,0);

  // Towers: blocking the base is refused; parking one on a stroke forces lifts.
  await page.keyboard.press('d');
  [error,detours]=await idle();
  assert.deepEqual([error,detours],['',2]);
  await page.keyboard.press('t');
  await page.waitForTimeout(50);
  assert.equal((await page.evaluate(()=>hitAt(...screenPoint(.55,-.19,.27))))?.tower,0);
  await stroke([[.55,-.19],[.02,0]],.27);
  [error]=await idle();
  assert.match(error,/Base blocked/);
  await page.keyboard.press('r');
  await idle();

  // Orbit with right drag, then a mobile stroke lands where it was drawn.
  await page.mouse.move(520,420);await page.mouse.down({button:'right'});
  await page.mouse.move(610,440,{steps:4});await page.mouse.up({button:'right'});
  await page.setViewportSize({width:375,height:790});
  await page.waitForFunction(()=>document.querySelector('canvas').width===375*devicePixelRatio);
  await page.keyboard.press('t');
  await stroke([[.4,-.1],[.54,.02]]);
  [error,,state]=await idle();
  assert.equal(error,'');
  const end=await page.evaluate(()=>runData.frames.filter(f=>f[5]).at(-1));
  assert(Math.hypot(end[3]-.54,end[4]-.02)<.004);

  // Film plays a separate run and restores the drawing.
  await page.keyboard.press('f');
  await page.waitForSelector('body.film');
  await page.keyboard.press('Escape');
  await page.waitForSelector('body:not(.film)');
  assert.deepEqual(await page.evaluate(()=>runData.frames.filter(f=>f[5]).at(-1)),end);

  // Leaving the reach is forgiven: the reachable part is drawn, the rest skipped.
  await stroke([[.45,.02],[.78,.02]]);
  [error,,state]=await idle();
  assert.equal(error,'');
  assert.ok(await page.evaluate(()=>runData.outOfReach&&runData.skipped.length>0));
  // A stroke entirely inside the base's dead zone cannot be drawn at all.
  await stroke([[.06,0],[-.04,.06]]);
  [error]=await idle();
  assert.match(error,/unreachable/);
  assert.deepEqual(errors,[]);
  console.log('Passed queueing, chaining, undo, clear, towers, orbit, mobile drawing, film and unreachable input');
}finally{await browser.close()}
