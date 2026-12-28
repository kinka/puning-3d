import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,statSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {chromium} from 'playwright-core';
import {PNG} from 'pngjs';
import {gunzipSync} from 'node:zlib';
import {checkJourney,checkMood,checkNotes,checkSound} from './journey.mjs';
import {checkMobile} from './mobile.mjs';
import {serve} from './server.mjs';

// 可选分段并行：core / journey / mood / mobile；不带参数依次全跑。四段合起来等于完整验收。
const part=process.argv[2]||'all';assert(['all','core','journey','mood','mobile'].includes(part));
const has=name=>part==='all'||part===name;
process.env.TMPDIR=resolve('raw');mkdirSync('shots',{recursive:true});
const json=name=>JSON.parse(readFileSync('web/data/'+name));
const m=json('model.json'),records=json('records.json');
const grid=new Int32Array(Uint8Array.from(gunzipSync(readFileSync('web/data/grid.bin'))).buffer);
const [nx,ny]=m.size;assert.equal(grid.length,nx*ny);
for(let j=0;j<ny;j++)for(let i=1;i<nx;i++)grid[j*nx+i]+=grid[j*nx+i-1];
for(let i=nx;i<grid.length;i++)grid[i]+=grid[i-nx];
let foot=0,vertices=0;
function checkFoot(r){
  for(let i=0;i<r.length;i+=3){
    const x=(r[i]-m.lo[0])/30,y=(r[i+1]-m.lo[1])/30,k=Math.floor(y)*nx+Math.floor(x);
    const a=x%1,b=y%1,h=Math.max(0,a+b-1);
    const z=((1-a-b+h)*grid[k]+(a-h)*grid[k+1]+(b-h)*grid[k+nx]+h*grid[k+nx+1])/100;
    foot=Math.max(foot,Math.abs(z-r[i+2]));vertices++;
  }
}
const centres=gunzipSync(readFileSync('web/data/centres.bin')),source=readFileSync('web/data/points.bin');
assert.equal(centres.length,m.count*16);
for(let i=0;i<m.count;i++)assert(source.subarray(i*20,i*20+16).equals(centres.subarray(i*16,i*16+16)));
const ids=new Set();let triangles=0;
for(const [key,count] of Object.entries(m.chunks)){
  const rows=json(`b${key}.json`);assert.equal(rows.length,count);
  for(const [id,z,v,tri,...walls] of rows){
    assert(!ids.has(id)&&records[id]&&records[id][3]>0);ids.add(id);
    assert(v.length>=6&&tri.length>=3&&tri.length%3===0&&walls.length&&Math.abs(z-records[id][4]-records[id][3])<.001);
    walls.forEach(checkFoot);
    triangles+=tri.length/3;
  }
}
assert(m.count>0);assert.equal(ids.size,m.count);assert.equal(records.length,m.count);
assert.equal(readFileSync('web/data/points.bin').length,20*m.count);
console.log(`数据：${m.count} 个建筑体块 / ${Object.keys(m.chunks).length} 建筑块 / ${triangles} 屋顶三角形 / ${m.terrain.length} 地形块`);
console.log(`轻量高程：${vertices} 个原墙脚顶点对解码地形最大误差 ${foot.toFixed(6)} m；质心及高度逐字节一致`);
assert(foot<.01);
const s=await serve(),origin=`http://127.0.0.1:${s.address().port}`;
const errors=[],external=[];let browser;
try{
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-gpu']});
  if(has('core')){
  const p=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1,serviceWorkers:'block'});
  p.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())});
  p.on('pageerror',e=>errors.push(String(e)));
  p.on('response',r=>{if(r.status()>=400)errors.push(`${r.status()} ${r.url()}`)});
  p.on('requestfailed',r=>errors.push(r.url()+' '+r.failure()?.errorText));
  p.on('websocket',w=>external.push(w.url()));
  await p.route('**/*',r=>{const url=r.request().url();if(new URL(url).origin!==origin){external.push(url);return r.abort()}return r.continue()});
  const observationRequests=[];
  p.on('request',r=>{if(r.url().includes('/observations/'))observationRequests.push(r.url())});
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
    if(id==='qianyang'){assert(await p.isVisible('#notice')&&/后山行政村/.test(await p.textContent('#notice')));assert(await p.locator('#pins button',{hasText:'前洋村'}).isVisible());}assert(await p.isHidden('#yixiao'));
    await shot(id);console.log(`飞行 ${id}：距离 ${d} m，三维 ${a.meshes} 个建筑体块，点与面合计 ${a.represented}${id==='qianyang'?'，村名标签与说明可见':''}`);
  };
  await fly('city');
  // 同一块 1000×580 地图像素做差，不将右侧新增面板的复选框悬停色当作地物改变。
  const crop=async()=>PNG.sync.read(await p.screenshot({clip:{x:260,y:140,width:1000,height:580},style:'body > :not(#map){visibility:hidden!important}'})).data;
  function changed(a,b){let n=0;for(let i=0;i<a.length;i+=4)if(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])>15)n++;return n}
  const on=await crop();
  for(const k of ['land','road','water','building']){
    await click('#'+k);assert.equal((await atlas()).layers[k],false);const off=await crop(),diff=changed(on,off);assert(diff>100,k+' 未使地图像素发生改变');
    if(k==='building')assert.equal((await atlas()).represented,0);
    await click('#'+k);assert.equal((await atlas()).layers[k],true);const residual=changed(on,await crop());assert(residual<100);
    console.log(`图层 ${k}：关/开通过，地图中心变化 ${diff} 像素，恢复差 ${residual}`);
  }
  await click('#estimated');assert.equal((await atlas()).represented,m.count-m.illustrative.length);await click('#estimated');console.log(`示意高度单独过滤：${m.illustrative.length} 个建筑体块`);
  for(const id of ['qilin','qianyang','urban'])await fly(id);
  async function measure(){
  await p.mouse.move(730,450);await p.mouse.down({button:'right'});
  const perf=await p.evaluate(async()=>{
    const canvas=document.querySelector('canvas');const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
    const start=await frame(),first=atlas.frames;let t=start;
    while(t-start<3500){canvas.dispatchEvent(new PointerEvent('pointermove',{clientX:730+95*Math.sin((t-start)/510),clientY:450+35*Math.sin((t-start)/620),buttons:2}));t=await frame()}
    return {ms:Math.round(t-start),frames:atlas.frames-first,angle:atlas.view.angle,fps:+((atlas.frames-first)*1000/(t-start)).toFixed(1)};
  });
  await p.mouse.up({button:'right'});assert(Math.abs(perf.angle)>.02);assert(perf.fps>0);
  return perf;
  }
  const perf=await measure();
  console.log(`城区近景连续右拖：${perf.frames} 帧 / ${perf.ms} ms = ${perf.fps} fps（目标 ≥30）`);
  writeFileSync('shots/perf.json',JSON.stringify({...perf,gpu,chrome:browser.version()},null,2));
  assert(perf.fps>=30,'城区帧率未达标');
  await fly('urban');
  const {years,counts}=json('years.json'),birth=readFileSync('web/data/epoch.bin');
  assert.equal(birth.length,m.count);assert.deepEqual(years,[1980,1990,2000,2010,2020]);
  assert.equal(await p.locator('[data-year]').count(),years.length+2);
  assert.match(await p.textContent('article'),/个建筑体块/);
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
    console.log(`${y} 同机位：推断存量 ${total}，${i?'新增 '+(total-prev):'首期'}，三维 ${a.meshes} 个建筑体块`);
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
  // 二期：资源、精度门槛及专题掩膜独立核算。
  assert.equal(observationRequests.length,0,'基准与历史首屏不应加载观测文件');
  const folder='web/data/observations/',info=json('observations/summary.json');
  const sizes=readdirSync(folder).map(name=>statSync(folder+name).size),bytes=sizes.reduce((a,b)=>a+b,0);
  assert(bytes<40_000_000&&Math.max(...sizes)<20_000_000);
  console.log(`影像按需加载：基准及历史请求 0，总计 ${bytes} B，最大文件 ${Math.max(...sizes)} B`);
  const audit=JSON.parse(readFileSync('review/metrics.json'));
  const rows=readFileSync('review/points.csv','utf8').trim().split(/\r?\n/).slice(1);
  const confusion=[[0,0],[0,0]];
  for(const row of rows){const [,,,a,b]=row.split(',');confusion[+a][+b]++}
  assert(rows.length>=100&&confusion.every(row=>row[0]+row[1]>0));assert.deepEqual(confusion,audit.matrix);
  const ua=confusion[1][1]/(confusion[1][0]+confusion[1][1]);assert.equal(info.approved,ua>=.8);
  const zones=PNG.sync.read(readFileSync(folder+'zones.png'));let added=0,gaps=0;
  assert.equal(zones.width*10,info.bounds[2]-info.bounds[0]);assert.equal(zones.height*10,info.bounds[3]-info.bounds[1]);
  for(let j=0;j<zones.data.length;j+=4){const v=zones.data[j];if(v===255)added++;else if(v===128)gaps++;else assert.equal(v,0)}
  assert.equal(gaps/100,info.gapHa);assert.equal(added/100,info.changeHa);assert(gaps>0);
  assert(info.approved?added>0&&info.patches>0:added===0&&info.patches===0);
  console.log(`判读 ${rows.length} 点：${JSON.stringify(confusion)}，变化用户精度 ${ua*100}%，缺轮廓 ${info.gapHa} ha，疑似新增 ${info.patches} 片 / ${info.changeHa} ha`);
  const compareState=()=>p.evaluate(()=>window.comparison);
  async function latestPlace(id){
    await click(`[data-place="${id}"]`);const a=await atlas();assert.equal(a.place,id);assert.equal(a.represented,m.count);
    assert.equal((await compareState()).year,2026);assert.equal((await compareState()).overlay[0],1);
    if(id==='qianyang')assert.match(await p.textContent('#notice'),/后山行政村.*缺轮廓/);
    await shot('2026-'+id);
  }
  await click('[data-year="2026"]');assert.equal((await atlas()).represented,m.count);
  assert.match(await p.textContent('#dates'),/2026-10-07.*11-21/);
  assert(!observationRequests.some(url=>url.endsWith('2019.webp')));
  const sat=await crop();await click('#image');const imgDiff=changed(sat,await crop());assert(imgDiff>10000);
  await click('#image');assert(changed(sat,await crop())<100);
  assert.equal(await p.isVisible('#changeLabel'),info.approved);
  if(info.approved){
    await click('#example');const withChange=await crop();await shot('2026-patch');
    await click('#change');const delta=changed(withChange,await crop());assert(delta>300);await click('#change');
    assert.equal((await atlas()).represented,m.count);console.log(`变化开关：${delta} 像素改变，斑块未计入体块数`);
  }
  await latestPlace('city');await latestPlace('urban');
  const perf26=await measure();assert(perf26.fps>=30);
  console.log(`2026 城区连续右拖：${perf26.frames} 帧 / ${perf26.ms} ms = ${perf26.fps} fps（目标 ≥30）`);
  writeFileSync('shots/perf-2026.json',JSON.stringify({...perf26,gpu,chrome:browser.version()},null,2));
  await click('[data-place="urban"]');for(let i=0;i<3;i++)await click('#minus');
  await p.locator('#split').evaluate(el=>{el.value=50;el.dispatchEvent(new Event('input'))});
  await click('#compare');
  for(let i=0;i<=years.length;i++){
    await p.selectOption('#leftYear',String(i));const left=counts[i]??m.count;
    await p.waitForFunction(n=>atlas.ready&&comparison.leftCount===n,left);
    assert.equal((await compareState()).year,2026);assert.equal((await atlas()).represented,m.count);
    if(i===0)await shot('1980-2026');
  }
  await click('#compare');await click('#photos');assert((await compareState()).photosOnly);
  assert.match(await p.textContent('#dates'),/2019-10-04.*11-18[\s\S]*2026-10-07.*11-21/);
  await shot('urban-photos');const half=await crop();
  await p.mouse.move(bar.x+bar.width*.5,bar.y+bar.height*.5);await p.mouse.down();await p.mouse.move(bar.x+bar.width*.8,bar.y+bar.height*.5,{steps:10});await p.mouse.up();await p.waitForTimeout(200);
  assert(Number(await p.inputValue('#split'))>70);assert(changed(half,await crop())>10000);
  await click('#photos');await click('[data-place="qianyang"]');
  const village=await crop();await click('#gap');const gapDiff=changed(village,await crop());assert(gapDiff>1000);
  {
      await click('[data-year="基准"]');assert(await p.isHidden('#yixiao'));await click('#toYixiao');const [ex,ey]=m.places.qianyang,v=(await atlas()).view;
      assert(Math.hypot(v.x-28474.15,v.y-6258.31)<1&&Math.abs(v.x-ex-480)<5&&Math.abs(v.y-ey+541)<5);
      assert(await p.isVisible('#yixiao'));assert.equal(await p.getAttribute('#yixiao a','href'),'https://uri.amap.com/marker?position=116.324253,23.382087&name=%E5%89%8D%E6%B4%8B%E6%9D%91%E6%80%A1%E5%AD%9D%E6%A5%BC&coordinate=gaode&src=web&callnative=1');
      await shot('yixiao');await click('[data-year="2020"]');assert(await p.isHidden('#yixiao'));await click('[data-year="2026"]');assert(await p.isVisible('#yixiao'));await click('[data-place="qianyang"]');
      console.log('怡孝楼：基准与 2020 不显示，点按钮切到 2026 并飞抵，标牌与高德链接通过');
  }
  await latestPlace('qianyang');await click('#photos');await shot('qianyang-photos');
  console.log(`2026 全市、城区、前洋村通过；影像切换 ${imgDiff} 像素，前洋缺轮廓切换 ${gapDiff} 像素`);
  console.log('1980、1990、2000、2010、2020、基准 / 2026 对比通过；2019 / 2026 纯影像滑动通过');
  const sub=await serve(0,'/puning-3d');
  try{
    const base=`http://127.0.0.1:${sub.address().port}/puning-3d/`;
    await p.unrouteAll();await p.route('**/*',r=>{if(r.request().url().startsWith(base))return r.continue();external.push(r.request().url());return r.abort()});
    await p.goto(base);await ready();await click('[data-year="2026"]');await click('[data-place="qianyang"]');await click('#photos');
    assert((await compareState()).photosOnly);assert(observationRequests.some(url=>url.startsWith(base)&&url.endsWith('2019.webp')));
    console.log('子目录 /puning-3d/：页面、模型、前洋及两期相对路径影像通过');
  }finally{sub.close()}
  }
  if(has('journey'))await checkJourney(browser,origin+'/',errors,external);
  if(has('mood')){
    await checkMood(browser,origin+'/',errors,external);
    await checkNotes(browser,origin+'/',errors,external);
    await checkSound(browser,origin+'/',errors,external);
  }
  if(has('mobile'))await checkMobile(browser,errors,external);
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log('控制台及页面错误 0；外网请求 0；验收通过。'+(part==='all'?'':`（分段 ${part}）`));
}finally{
  if(errors.length||external.length)console.error({errors,external});
  // Chrome 退出后 Playwright 的 close 偶尔不返回，收尾最多等 10 秒；断言失败仍会抛出并以非 0 退出。
  await Promise.race([browser?.close(),new Promise(done=>setTimeout(done,10000))]);s.close();s.closeAllConnections();
}
process.exit(0);
