import {chromium} from 'playwright';
import assert from 'node:assert/strict';

const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
try{
  const page=await browser.newPage({viewport:{width:1280,height:800}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:8765/');
  async function ready(key){
    if(key)await page.keyboard.press(key);
    await page.waitForFunction(()=>window.runData&&window.screenPoint);
    return page.evaluate(()=>{
      seek(100);
      return [runData.error,runData.detours,runData.frames.at(-1)?.[7]>.3];
    });
  }
  async function move(a,b,z=0){
    const [x,y,X,Y]=await page.evaluate(([a,b,z])=>[...screenPoint(...a,z),...screenPoint(...b,z)],[a,b,z]);
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(X,Y,{steps:12});
    await page.mouse.up();
    return ready();
  }
  assert.deepEqual(await ready(),['',0,true]);
  assert.equal(await page.locator('#panel').isVisible(),false);
  assert.equal(await page.getByText('Nib',{exact:true}).count(),0);
  await page.keyboard.press('t');
  assert.match((await move([.12,.4],[.02,0],.27))[0],/Base blocked/);
  assert.deepEqual(await ready('z'),['',0,true]);
  await page.keyboard.press('t');
  assert.deepEqual(await ready('d'),['',2,true]);
  assert.deepEqual(await ready('b'),['',2,true]);
  assert.equal((await ready('z'))[1],2);
  await ready('r');
  await page.click("#tools");
  await page.click('#orbit');
  await page.mouse.move(520,420);
  await page.mouse.down();
  await page.mouse.move(610,440,{steps:4});
  await page.mouse.up();
  await page.click("#tools");
  await page.click('#draw');
  assert.equal((await move([-.24,-.20],[.55,-.19],.27))[1],2);
  await ready('r');
  await page.setViewportSize({width:375,height:790});
  await page.waitForFunction(()=>document.querySelector("canvas").width===375*devicePixelRatio);
  assert.equal((await move([.4,-.1],[.54,.02]))[0],'');
  const before=await page.evaluate(()=>runData.frames.filter(f=>f[5]).at(-1));
  assert(Math.hypot(before[3]-.54,before[4]-.02)<.004);
  await page.click("#tools");
  await page.click('#watch');
  await page.waitForSelector('body.film');
  await page.keyboard.press('Escape');
  await page.waitForSelector('body:not(.film)');
  assert.deepEqual(await page.evaluate(()=>runData.frames.filter(f=>f[5]).at(-1)),before);
  await page.keyboard.press('t');
  assert.match((await move([.45,.02],[.78,.02]))[0],/unreachable/);
  assert.deepEqual(errors,[]);
  console.log('Passed studio, detours, orbit, mobile drawing, film restoration and unreachable input');
}finally{await browser.close()}
