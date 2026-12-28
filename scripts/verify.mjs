import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {chromium} from 'playwright-core';
import {PNG} from 'pngjs';
import {serve} from './server.mjs';

process.env.TMPDIR=resolve('raw');mkdirSync('shots',{recursive:true});
const json=name=>JSON.parse(readFileSync('web/data/'+name));
const m=json('model.json'),records=json('records.json');
const ids=new Set();let triangles=0;
for(const [key,count] of Object.entries(m.chunks)){
  const rows=json(`b${key}.json`);assert.equal(rows.length,count);
  for(const [id,z,v,tri,...walls] of rows){
    assert(!ids.has(id)&&records[id]&&records[id][3]>0);ids.add(id);
    assert(v.length>=6&&tri.length>=3&&tri.length%3===0&&walls.length&&Math.abs(z-records[id][4]-records[id][3])<.001);
    triangles+=tri.length/3;
  }
}
assert(m.count>0);assert.equal(ids.size,m.count);assert.equal(records.length,m.count);
assert.equal(readFileSync('web/data/points.bin').length,20*m.count);
console.log(`数据：${m.count} 栋 / ${Object.keys(m.chunks).length} 建筑块 / ${triangles} 屋顶三角形 / ${m.terrain.length} 地形块`);
const s=await serve(),origin=`http://127.0.0.1:${s.address().port}`;
const errors=[],external=[];let browser;
try{
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-gpu']});
  const p=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1,serviceWorkers:'block'});
  p.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())});
  p.on('pageerror',e=>errors.push(String(e)));
  p.on('response',r=>{if(r.status()>=400)errors.push(`${r.status()} ${r.url()}`)});
  p.on('requestfailed',r=>errors.push(r.url()+' '+r.failure()?.errorText));
  p.on('websocket',w=>external.push(w.url()));
  await p.route('**/*',r=>{const url=r.request().url();if(new URL(url).origin!==origin){external.push(url);return r.abort()}return r.continue()});
  const atlas=()=>p.evaluate(()=>window.atlas);
  const ready=async(prev=0)=>{
    // 等点击后的渲染帧，避免把上一段拖动的尾帧当成新飞行结束。
    await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    await p.waitForFunction(n=>window.atlas?.ready&&window.atlas.frames>n,prev);
    await p.waitForTimeout(220);assert((await atlas()).ready);assert.deepEqual(errors,[]);
  };
  const click=async sel=>{const n=(await atlas()).frames;await p.click(sel);await ready(n)};
  const shot=async name=>p.screenshot({path:`shots/${name}.png`});
  await p.goto(origin);await ready();
  const gpu=await p.evaluate(()=>{const gl=document.querySelector('canvas').getContext('webgl2'),ext=gl.getExtension('WEBGL_debug_renderer_info');return ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)});
  console.log(`Chrome ${browser.version()} · 1440×900 DPR 1 · ${gpu}`);
  assert.equal((await atlas()).represented,m.count);
  assert.equal((await p.textContent('#count')).replaceAll(',',''),String(m.count));
  const fly=async id=>{
    await click(`[data-place="${id}"]`);const a=await atlas(),[x,y,z,d]=m.places[id];
    assert.equal(a.place,id);assert(Math.hypot(a.view.x-x,a.view.y-y,a.view.z-z)<.01&&Math.abs(a.view.d-d)<1);
    assert(a.triangles>0&&a.represented===m.count);if(id!=='city')assert(a.meshes>0);
    if(id==='qianyang'){assert(await p.isVisible('#notice')&&/后山行政村/.test(await p.textContent('#notice')));assert(await p.locator('#pins button',{hasText:'前洋村'}).isVisible())}
    await shot(id);console.log(`飞行 ${id}：距离 ${d} m，三维 ${a.meshes} 栋，点与面合计 ${a.represented}${id==='qianyang'?'，村名标签与说明可见':''}`);
  };
  await fly('city');
  const crop=async()=>PNG.sync.read(await p.screenshot({clip:{x:260,y:140,width:1000,height:580}})).data;
  function changed(a,b){let n=0;for(let i=0;i<a.length;i+=4)if(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])>15)n++;return n}
  const on=await crop();
  for(const k of ['land','road','water','building']){
    await click('#'+k);assert.equal((await atlas()).layers[k],false);const off=await crop(),diff=changed(on,off);assert(diff>100,k+' 未使地图像素发生改变');
    if(k==='building')assert.equal((await atlas()).represented,0);
    await click('#'+k);assert.equal((await atlas()).layers[k],true);const residual=changed(on,await crop());assert(residual<100);
    console.log(`图层 ${k}：关/开通过，地图中心变化 ${diff} 像素，恢复差 ${residual}`);
  }
  await click('#estimated');assert.equal((await atlas()).represented,m.count-m.illustrative.length);await click('#estimated');console.log(`示意高度单独过滤：${m.illustrative.length} 栋`);
  for(const id of ['qilin','qianyang','urban'])await fly(id);
  await p.mouse.move(730,450);await p.mouse.down({button:'right'});
  const perf=await p.evaluate(async()=>{
    const canvas=document.querySelector('canvas');const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
    const start=await frame(),first=atlas.frames;let t=start;
    while(t-start<3500){canvas.dispatchEvent(new PointerEvent('pointermove',{clientX:730+95*Math.sin((t-start)/510),clientY:450+35*Math.sin((t-start)/620),buttons:2}));t=await frame()}
    return {ms:Math.round(t-start),frames:atlas.frames-first,angle:atlas.view.angle,fps:+((atlas.frames-first)*1000/(t-start)).toFixed(1)};
  });
  await p.mouse.up({button:'right'});assert(Math.abs(perf.angle)>.02);assert(perf.fps>0);
  console.log(`城区近景连续右拖：${perf.frames} 帧 / ${perf.ms} ms = ${perf.fps} fps（目标 ≥30）`);
  writeFileSync('shots/perf.json',JSON.stringify({...perf,gpu,chrome:browser.version()},null,2));
  assert(perf.fps>=30,'城区帧率未达标');
  await fly('urban');
  const {years,counts}=json('years.json'),birth=readFileSync('web/data/epoch.bin');
  assert.equal(birth.length,m.count);assert.deepEqual(years,[1980,1990,2000,2010,2020]);
  assert.equal(await p.locator('[data-year]').count(),years.length+1);
  // 从老城区近景退三档纳入城市扩展区，然后锁定同一机位检查所有切片。
  for(let i=0;i<3;i++)await click('#minus');
  const fixed=(await atlas()).view;let prev=0,last;
  console.log(`年代机位：普宁城区，距离 ${fixed.d.toFixed(1)} m，倾角 ${fixed.tilt} rad`);
  for(const [i,y] of years.entries()){
    await click(`[data-year="${y}"]`);
    const a=await atlas(),total=birth.filter(v=>v<=i).length;
    assert.equal(counts[i],total);assert(total>prev);assert.deepEqual(a.view,fixed);
    assert.equal(a.represented,total);assert.equal((await p.textContent('#count')).replaceAll(',',''),String(total));
    const image=await crop();if(last)assert(changed(last,image)>100,'同机位年代几何没有变化');last=image;
    console.log(`${y} 同机位：推断存量 ${total}，${i?'新增 '+(total-prev):'首期'}，三维 ${a.meshes} 栋`);
    await shot(y);prev=total;
  }
  await click('#compare');assert(await p.isVisible('#split'));
  assert.equal(await p.evaluate(()=>comparison.leftCount),counts[0]);assert.equal((await atlas()).represented,counts.at(-1));
  const mid=await crop();await shot('compare');
  const bar=await p.locator('#split').boundingBox();
  await p.mouse.move(bar.x+bar.width*.5,bar.y+bar.height*.5);await p.mouse.down();await p.mouse.move(bar.x+bar.width*.78,bar.y+bar.height*.5,{steps:12});await p.mouse.up();await p.waitForTimeout(250);
  assert(Number(await p.inputValue('#split'))>70);assert(changed(mid,await crop())>10000);
  await p.selectOption('#leftYear','1');await p.waitForFunction(n=>comparison.leftCount===n,counts[1]);
  console.log('滑动对比：1980 / 2020，拖动分界与左侧切换 1990 通过');
  await click('#compare');await click('[data-year="基准"]');assert.equal((await atlas()).represented,m.count);
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log('控制台及页面错误 0；外网请求 0；验收通过。');
}finally{
  if(errors.length||external.length)console.error({errors,external});await browser?.close();s.close();
}
