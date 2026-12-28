import assert from 'node:assert/strict';
import {watch,settle} from './mobile.mjs';

export async function checkJourney(browser,base,errors,external){
  const p=await browser.newPage({viewport:{width:1440,height:900},serviceWorkers:'block'});
  const requests=await watch(p,base,errors,external);
  try{
    await p.goto(base);await settle(p);assert(!await p.isVisible('#cinema'));
    await p.click('#play');await p.waitForFunction(()=>comparison.year===1980);assert(await p.isVisible('#skip'));
    await p.waitForTimeout(300);assert(!requests.some(s=>s.includes('observations/')));
    await p.click('#skip');await settle(p);assert.equal(await p.evaluate(()=>atlas.place),'qianyang');
    assert.deepEqual(await p.evaluate(()=>comparison.overlay),[1,0,1]);assert.match(await p.textContent('#play'),/重播/);
    await p.emulateMedia({reducedMotion:'reduce'});await p.click('#play');await settle(p);
    const first=await p.evaluate(()=>atlas.view);await p.waitForTimeout(400);assert.deepEqual(await p.evaluate(()=>atlas.view),first);
    await p.click('#skip');await settle(p);await p.emulateMedia({reducedMotion:'no-preference'});
    await p.goto(base+'?film');await settle(p);
    const start=requests.length;
    for(const [i,y] of [1980,1990,2000,2010,2020,2026].entries()){
      await p.evaluate(t=>seekMovie(t),[1,9,12,18.9,23.6,29][i]);await settle(p);
      assert.equal(await p.evaluate(()=>comparison.year),y);assert.equal(await p.textContent('#bigYear'),String(y));
      assert.match(await p.innerText('#legend'),/依据卫星数据推断/);
      if(i<5)assert(!requests.slice(start).some(s=>s.includes('observations/')));
      else assert.deepEqual(await p.evaluate(()=>comparison.overlay),[1,0,1]);
      await p.screenshot({path:`shots/flight-${y}.png`});
    }
    await p.evaluate(()=>seekMovie(30));await settle(p);
    assert(await p.evaluate(()=>!document.querySelector('#explore').hidden));
    console.log('四十年回前洋：默认静止、播放、跳过、重播、减弱动态、六期镜头、2026 影像与变化开启、缺口层关闭及片尾通过');
  }finally{await p.close()}
}

export async function checkMood(browser,base,errors,external){
  const p=await browser.newPage({viewport:{width:1440,height:900},serviceWorkers:'block'});
  await watch(p,base,errors,external);
  try{
    await p.goto(base);await settle(p);
    const click=async sel=>{await p.click(sel);await settle(p)};
    const mode=()=>p.evaluate(()=>atlas.mode);
    for(const place of ['qianyang','urban']){
      await click(`[data-place=${place}]`);
      const clip={x:300,y:180,width:820,height:470};
      const day=await p.screenshot({clip});let last=day;
      for(const key of ['dusk','night','day']){
        await click(`[data-light=${key}]`);assert.equal(await mode(),key);
        const img=await p.screenshot({clip});assert(!img.equals(last));last=img;
        if(key==='night')assert(await p.evaluate(()=>atlas.lamps>0));
        if(key==='day')assert(day.equals(img));else await p.screenshot({path:`shots/${key}-${place}.png`});
      }
    }
    await click('[data-year="2026"]');await click('[data-light=night]');assert.deepEqual(await p.evaluate(()=>comparison.overlay),[0,0,0]);
    await click('#change');assert.equal(await mode(),'day');assert.equal(await p.evaluate(()=>comparison.overlay[2]),1);
    console.log('前洋、城区白天→黄昏→夜晚→白天像素切换及复原、道路灯点、变化层自动回白天通过');
  }finally{await p.close()}
}

export async function checkNotes(browser,base,errors,external){
  const p=await browser.newPage({viewport:{width:1440,height:900},serviceWorkers:'block'});
  await watch(p,base,errors,external);
  try{
    await p.goto(base);await settle(p);
    for(const y of [1980,1990,2000,2010,2020]){
      await p.click(`[data-year="${y}"]`);await settle(p);
      const text=await p.innerText('#event');assert(text.length>0&&text.length<=40);
      const links=await p.locator('#sources a').evaluateAll(list=>list.map(a=>a.hostname));assert.equal(new Set(links).size,2);
    }
    const clip={x:300,y:180,width:820,height:380},old=await p.screenshot({clip});
    await p.click('#vintage');await settle(p);assert(!old.equals(await p.screenshot({clip})));
    await p.click('#vintage');await settle(p);assert(old.equals(await p.screenshot({clip})));
    await p.click('#compare');await settle(p);assert.equal(await p.locator('#map').evaluate(el=>getComputedStyle(el).filter),'none');
    console.log('五个历史年代小注均 ≤40 字、各有两处来源；怀旧色调开关复原、分屏不着色通过');
  }finally{await p.close()}
}

export async function checkSound(browser,base,errors,external){
  const p=await browser.newPage({viewport:{width:1440,height:900},serviceWorkers:'block'});
  const requests=await watch(p,base,errors,external);
  await p.addInitScript(()=>{
    window.AudioContext=class extends AudioContext{
      constructor(...args){super(...args);window.audioCtx=this}
      createGain(){const node=super.createGain();window.monitor=this.createAnalyser();node.connect(monitor);return node}
    };
  });
  try{
    await p.goto(base);await settle(p);
    assert.equal(await p.getAttribute('#sound','aria-pressed'),'false');assert(await p.evaluate(()=>!window.audioCtx));
    const count=requests.length;
    await p.click('#sound');await p.waitForFunction(()=>window.audioCtx?.state==='running');
    await p.waitForFunction(()=>{
      const data=new Float32Array(monitor.fftSize);monitor.getFloatTimeDomainData(data);return data.some(v=>Math.abs(v)>.001);
    });
    await p.click('#sound');await p.waitForFunction(()=>audioCtx.state==='suspended');
    assert.equal(requests.length,count);assert.equal(await p.getAttribute('#sound','aria-pressed'),'false');
    console.log('环境声：默认关闭且未创建 AudioContext；点击后检测到非零波形，再点挂起，无音频下载');
  }finally{await p.close()}
}
