import {chromium} from 'playwright';
import {mkdir} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {once} from 'node:events';

await mkdir('captures',{recursive:true});
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
try{
  const page=await browser.newPage({viewport:{width:1920,height:1080}});
  await page.goto((process.env.URL||'http://127.0.0.1:8765/')+'?detour');
  await page.waitForFunction(()=>window.runData?.detours===2&&window.filmFrame!==undefined);
  await page.evaluate(()=>document.body.classList.add("recording"));
  const stills=process.argv.includes('--stills');
  const encoder=stills?null:spawn('ffmpeg',['-loglevel','error','-y','-f','image2pipe',
    '-framerate','30','-vcodec','mjpeg','-i','-','-an','-pix_fmt','yuv420p',
    '-c:v','libx264','-crf','16','-movflags','+faststart','captures/film.mp4'],
    {stdio:['pipe','inherit','inherit']});
  const done=encoder&&once(encoder,'close');
  for(const i of stills?[6,30,86,94,120,164,201,251,327,383,450]:Array.from({length:480},(_,i)=>i)){
    await page.evaluate(t=>filmFrame(t),i/30);
    const frame=await page.screenshot({type:'jpeg',quality:96,path:stills?'captures/frame'+i+'.jpg':undefined});
    if(encoder&&!encoder.stdin.write(frame))await once(encoder.stdin,'drain');
  }
  if(encoder){
    encoder.stdin.end();
    if((await done)[0])throw Error('Encoding failed');
  }
}finally{await browser.close()}
