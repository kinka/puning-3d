import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {readFileSync,writeFileSync} from 'node:fs';
import {serve} from './server.mjs';

export async function watch(p,base,errors,external){
  const requests=[];
  p.on('pageerror',e=>errors.push(String(e)));
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  p.on('response',r=>{if(!r.ok()&&r.status()!==304)errors.push(`${r.status()} ${r.url()}`)});
  p.on('requestfailed',r=>errors.push(r.url()));p.on('websocket',w=>external.push(w.url()));
  await p.route('**/*',r=>{
    const url=r.request().url();
    if(!url.startsWith(base)){external.push(url);return r.abort()}
    requests.push(url.slice(base.length).split('?')[0]||'index.html');return r.continue();
  });
  return requests;
}
export async function settle(p){
  await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  await p.waitForFunction(()=>window.atlas?.ready);
}
async function fits(p){
  const problems=await p.evaluate(()=>{
    const issues=[];
    if(document.documentElement.scrollWidth>innerWidth)issues.push('页面横向溢出');
    for(const el of document.querySelectorAll('button,label,select,article,header,nav,#history,#layers,#notice')){
      const r=el.getBoundingClientRect();if(!r.width)continue;
      if(el.matches('button,label,select')&&(r.width<44||r.height<44))issues.push('触控区 '+el.innerText);
      if(r.left<-.5||r.right>innerWidth+.5||(!el.parentElement.closest('#layers')&&(r.top<0||r.bottom>innerHeight+.5)))issues.push('越界 '+el.id+el.innerText);
      if(parseFloat(getComputedStyle(el).fontSize)<16)issues.push('字号 '+el.innerText);
    }
    return issues;
  });assert.deepEqual(problems,[]);
}
export async function checkMobile(browser,errors,external){
  const server=await serve(0,'/puning'),base=`http://127.0.0.1:${server.address().port}/puning/`;
  try{
    for(const [width,height] of [[390,844],[360,740]]){
      const p=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:3,serviceWorkers:'block'});
      const requests=await watch(p,base,errors,external);
      const cdp=await p.context().newCDPSession(p);
      await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
      await p.goto(base);await settle(p);await fits(p);
      const size=requests.reduce((n,path)=>n+gzipSync(readFileSync('web/'+path)).length,0);
      assert(!requests.some(s=>/observations|records|dem\.bin|\.mp4/.test(s)));assert(size<6_000_000,`首屏 ${size} B`);
      assert(await p.evaluate(()=>map.width<=innerWidth*1.25+1));
      const shot=name=>p.screenshot({path:`shots/mobile-${width}-${name}.png`,scale:'css'});
      await shot('city');
      const tap=async sel=>{await p.tap(sel);await settle(p)};
      await tap('[data-place=qianyang]');await fits(p);await shot('qianyang');
      assert(await p.isVisible('#notice'));
      await tap('#toYixiao');await fits(p);await shot('yixiao');
      assert(await p.evaluate(()=>{const a=document.querySelector('#yixiao a').getBoundingClientRect(),n=document.querySelector('#yixiao').getBoundingClientRect(),hit=document.elementFromPoint(a.x+a.width/2,a.y+a.height/2);
        return a.height>=44&&n.left>=0&&n.right<=innerWidth&&n.top>=0&&hit?.closest('#yixiao a')}),'怡孝楼标牌遮挡或越界');
      await tap('[data-year="基准"]');assert(await p.isHidden('#yixiao'));await tap('[data-place=qianyang]');
      await tap('#menu');await fits(p);await tap('#menu');
      const touch=(type,...points)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points.map(([x,y],id)=>({x,y,id}))});
      const view=()=>p.evaluate(()=>atlas.view);
      const before=await view();await touch('touchStart',[80,330]);await touch('touchMove',[140,365]);await touch('touchEnd');await settle(p);
      const pan=await view();assert(Math.hypot(pan.x-before.x,pan.y-before.y)>20);
      await touch('touchStart',[90,310],[220,310]);await touch('touchMove',[55,270],[265,350]);await touch('touchEnd');await settle(p);
      const pinch=await view();assert(pinch.d<pan.d*.8&&Math.abs(pinch.angle)>.15);
      await tap('[data-year="2026"]');await fits(p);
      assert(requests.some(s=>s.endsWith('2026-small.webp'))&&!requests.some(s=>s.endsWith('/2026.webp')));
      await tap('#compare');await fits(p);await tap('#compare');await tap('[data-year="基准"]');await tap('[data-place=urban]');
      await p.mouse.move(150,350);await p.mouse.down();
      const perf=await p.evaluate(async()=>{
        const frame=()=>new Promise(r=>requestAnimationFrame(r));
        const start=await frame(),first=atlas.frames,x=atlas.view.x;let t=start;

        while(t-start<3500){map.dispatchEvent(new PointerEvent('pointermove',{pointerId:1,clientX:150+50*Math.sin((t-start)/470),clientY:350}));t=await frame()}

        return {frames:atlas.frames-first,ms:Math.round(t-start),fps:+((atlas.frames-first)*1000/(t-start)).toFixed(1),moved:Math.abs(x-atlas.view.x),meshes:atlas.meshes};
      });
      await p.mouse.up();assert(perf.moved>5&&perf.meshes>0&&perf.fps>0);
      writeFileSync(`shots/mobile-${width}.json`,JSON.stringify({...perf,width,height,cpu:4,chrome:browser.version()},null,2));
      console.log(`/puning/ ${width}×${height}：首屏逐文件 gzip ${size} B；单指平移、双指缩放旋转、触区与无溢出、轻量影像通过；Chrome 模拟 CPU 4× 降速城区 ${perf.frames} 帧 / ${perf.ms} ms = ${perf.fps} fps（非真机）`);
      if(width===360){
        await tap('[data-year="1980"]');await tap('#menu');await fits(p);await p.mouse.move(5,5);await p.waitForTimeout(250);await shot('note');await tap('#menu');
        const start=Date.now();await p.tap('#play');
        await p.waitForSelector('#explore',{timeout:40000});await settle(p);
        const elapsed=Date.now()-start;assert(elapsed>=29500&&elapsed<40000);
        assert(await p.evaluate(()=>explore.getBoundingClientRect().bottom<legend.getBoundingClientRect().top));
        await fits(p);await shot('end');await p.tap('#explore');await settle(p);
        assert(await p.isVisible('#notice'));assert.deepEqual(await p.evaluate(()=>comparison.overlay),[1,0,1]);
        console.log(`360×740 自然播放 ${elapsed} ms，片尾按钮与字幕不重叠，点「自己看看」进入前洋 2026`);
      }
      await p.close();
    }
    const p=await browser.newPage();await watch(p,base,errors,external);
    await p.addInitScript(()=>{HTMLCanvasElement.prototype.getContext=()=>null});await p.goto(base);
    await p.waitForFunction(()=>document.querySelector('#fallback img')?.naturalWidth>0);
    assert.match(await p.innerText('body'),/WebGL2/);assert.equal(await p.getAttribute('[property="og:image"]','content'),'https://8.148.192.250/puning/preview.webp');
    for(const key of ['title','description'])assert(await p.getAttribute(`[property="og:${key}"]`,'content'));
    console.log('无 WebGL2 中文提示、本地静态图与分享元数据通过');await p.close();
  }finally{server.close()}
}
