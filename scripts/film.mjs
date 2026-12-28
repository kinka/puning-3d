// 同一个 Chrome 地图、同一套秒表。每帧等瓦片、纹理和合成器，不做实时录屏。
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {mkdirSync,statSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {chromium} from 'playwright-core';
import {PNG} from 'pngjs';
import {serve} from './server.mjs';
import {watch,settle} from './mobile.mjs';

process.env.TMPDIR=resolve('raw');
for(const dir of ['raw','shots','share'])mkdirSync(dir,{recursive:true});
const video='share/qianyang.mp4',s=await serve(),url=`http://127.0.0.1:${s.address().port}/`;
const errors=[],external=[];
let browser,ff;
async function open(width,height){
  const p=await browser.newPage({viewport:{width,height},deviceScaleFactor:1,serviceWorkers:'block',reducedMotion:'no-preference'});
  await watch(p,url,errors,external);await p.goto(url+'?film');await settle(p);return p;
}
async function seek(p,t){
  await p.evaluate(time=>seekMovie(time),t);await settle(p);
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
}
async function readcheck(p){
  const {width,height}=p.viewportSize();let prev,minStd=Infinity,motion=0;
  for(const t of [1,6,9,12,14.5,18.9,23,26,29.9]){
    await seek(p,t);
    const ok=await p.evaluate(()=>{
      const [a,b]=['caption','legend'].map(id=>document.getElementById(id).getBoundingClientRect());
      const walker=document.createTreeWalker(document.querySelector('#cinema'),NodeFilter.SHOW_TEXT);
      while(walker.nextNode()){
        const range=document.createRange();range.selectNodeContents(walker.currentNode);
        for(const box of range.getClientRects())if(box.width&&(box.left<14||box.right>innerWidth-14||box.top<14||box.bottom>innerHeight-14))return false;
      }
      return a.bottom<b.top&&document.querySelector('#legend').innerText.includes('依据卫星数据推断');
    });assert(ok,`字幕越界或重叠 ${t}s`);
    const png=await p.screenshot(),image=PNG.sync.read(png),{data}=image;
    assert.equal(image.width,width);assert.equal(image.height,height);
    const sample=[];let sum=0,sq=0,diff=0;
    for(let y=Math.floor(height*.32);y<height*.68;y+=6)for(let x=0;x<width;x+=6){
      const i=(y*width+x)*4,v=.299*data[i]+.587*data[i+1]+.114*data[i+2];
      if(prev)diff+=Math.abs(v-prev[sample.length]);sample.push(v);sum+=v;sq+=v*v;
    }
    prev=sample;minStd=Math.min(minStd,Math.sqrt(sq/sample.length-(sum/sample.length)**2));motion=Math.max(motion,diff/sample.length);
    if(width===1080&&process.argv.includes('--preview'))writeFileSync(`shots/portrait-${t}.png`,png);
  }
  console.log(`${width}×${height} 字幕边界、无重叠；画面标准差最小 ${minStd.toFixed(1)}，帧差最大 ${motion.toFixed(1)}`);
  assert(minStd>=4.5&&motion>=1.2);
}
try{
  browser=await chromium.launch({channel:'chrome',args:['--enable-gpu']});console.log('Google Chrome',browser.version());
  for(const [w,h] of [[1920,1080],[1080,1920]]){const p=await open(w,h);await readcheck(p);await p.close()}
  if(!process.argv.includes('--preview')){
    const p=await open(1080,1920);
    ff=spawn('ffmpeg',['-v','error','-y','-f','image2pipe','-framerate','30','-vcodec','mjpeg','-i','pipe:0','-an','-vf','scale=out_color_matrix=bt709:out_range=tv,format=yuv420p','-colorspace','bt709','-c:v','libx264','-crf','17','-maxrate','11M','-bufsize','12M','-movflags','+faststart',video],{stdio:['pipe','inherit','inherit']});
    const exit=once(ff,'exit');
    for(let i=0;i<900;i++){
      await seek(p,i/30);
      const data=await p.screenshot({type:'jpeg',quality:96,clip:{x:0,y:0,width:1080,height:1920}});
      if(!ff.stdin.write(data))await once(ff.stdin,'drain');
      if((i+1)%150===0)console.log(`${i+1} / 900`);
    }
    ff.stdin.end();assert.equal((await exit)[0],0);
    const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=width,height,codec_name,avg_frame_rate,nb_frames,duration:format=size','-of','json',video]));
    const v=probe.streams[0];console.log(probe);assert.equal(v.codec_name,'h264');assert.equal(v.width,1080);assert.equal(v.height,1920);
    assert.equal(v.avg_frame_rate,'30/1');assert.equal(+v.nb_frames,900);assert.equal(+v.duration,30);assert(statSync(video).size<50_000_000);
    execFileSync('ffmpeg',['-v','error','-y','-i',video,'-vf',"select='eq(n,30)+eq(n,269)+eq(n,360)+eq(n,565)+eq(n,705)+eq(n,881)',scale=432:768,tile=3x2",'-frames:v','1','shots/film.png']);
  }
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
}finally{if(ff?.exitCode===null)ff.kill();await browser?.close();s.close()}
