import {setupAudio} from './ambience.js';
import {notes} from './notes.js';
import {illuminate,lamps,windows} from './lighting.js';
import {cameraAt,riseShader} from './journey.js';
import * as T from './three.module.js';
const $=s=>document.querySelector(s), canvas=$('#map');
setupAudio($('#sound'));
const dir=location.search.includes('pilot')?'pilot/':'data/';
async function load(name){
  const r=await fetch(dir+name);if(!r.ok)throw Error(`${name}: ${r.status}`);
  return name.endsWith('.json')?r.json():r.arrayBuffer();
}
const mobile=matchMedia('(max-width:1000px), (max-height:700px)');
const film=new URLSearchParams(location.search).has('film');
const light=!film&&(mobile.matches||navigator.maxTouchPoints>0);
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const playAnchor=document.createComment('play');$('#play').before(playAnchor);
const progress=$('#loading');
let loaded=0;
const files=['model.json',dir==='pilot/'?'dem.bin':'grid.bin','terrain.bin',dir==='pilot/'?'points.bin':'centres.bin'];
const [m,demBuf,terrainBuf,pointBuf]=await Promise.all(files.map(async name=>{
  const value=await load(name);progress.textContent=`读取地图 ${++loaded} / ${files.length}`;return value;
}));
const [nx,ny]=m.size;
async function inflate(buf){
  const stream=new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}
const stride=m.pilot?5:4,pts=new Float32Array(m.pilot?pointBuf:await inflate(pointBuf));
async function unpack(buf){
  const dz=new Int32Array(await inflate(buf));
  for(let i=0;i<dz.length;i++){
    if(i%nx)dz[i]+=dz[i-1];
  }
  for(let i=nx;i<dz.length;i++)dz[i]+=dz[i-nx];
  return Float32Array.from(dz,z=>z/100);
}
const dem=m.pilot?new Float32Array(demBuf):await unpack(demBuf);
function menu(open){
  document.body.classList.toggle('expanded',open);$('#menu').setAttribute('aria-expanded',open);
  $('#menu').textContent=open?'收起 ×':'图层与说明';
}
$('#menu').onclick=()=>menu(!document.body.classList.contains('expanded'));
const movable=['#mood','#memory','article','#method','#explain','footer'].map(sel=>{
  const node=$(sel),anchor=document.createComment(sel);node.before(anchor);return {node,anchor};
});
function layout(){
  menu(false);
  if(mobile.matches)$('#options').append($('#play'));else playAnchor.after($('#play'));
  for(const {node,anchor} of movable)if(mobile.matches&&['mood','memory'].includes(node.id))$('#mobileInfo').after(node);else if(mobile.matches)$('#layers').append(node);else anchor.after(node);
}
mobile.onchange=layout;layout();
if(light)$('#resolution').textContent=' · 缩略显示';
if(pts.length!==m.count*stride||dem.length!==nx*ny)throw Error('数据索引不一致');
const num=n=>n.toLocaleString('zh-CN');
$('#count').textContent=num(m.count);$('#region').textContent=m.pilot?'麒麟试区':'市域合计';
const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true});
renderer.setPixelRatio(Math.min(light?1.25:1.5,devicePixelRatio));
renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap;
const scene=new T.Scene(), camera=new T.PerspectiveCamera(42,1,1,200000);
camera.up.set(0,0,1);
const sun=new T.DirectionalLight(0xfff6df,2.05), sky=new T.HemisphereLight(0xf1faff,0xc5c8d3,1.6);
sky.position.set(0,0,1);scene.add(sky,sun,sun.target);sun.castShadow=true;
sun.shadow.mapSize.setScalar(light?1024:2048);sun.shadow.normalBias=.35;sun.shadow.bias=-.00015;
const clamp=T.MathUtils.clamp;
function zAt(x,y){
  const u=clamp((x-m.lo[0])/30,0,nx-1.001),v=clamp((y-m.lo[1])/30,0,ny-1.001);
  const i=Math.floor(u),j=Math.floor(v),f=u-i,g=v-j,k=Math.max(f+g-1,0),p=i+nx*j;
  return (1-f-g+k)*dem[p]+(f-k)*dem[p+1]+(g-k)*dem[p+nx]+k*dem[p+nx+1];
}
const layers={land:true,water:true,road:true,building:true};
const flags={value:new T.Vector3(1,1,1)};
// 两侧共用同一地形和相机；每次 draw 仅切换纹理及标记，不改体块索引。
const overlays={photo:{value:null},zones:{value:null},extent:{value:new T.Vector4(0,0,1,1)},show:{value:new T.Vector3()}};
const maps=new Map();
let summary,fetching=0,photosOnly=false;
function requestLayer(name){
  if(maps.has(name))return;
  maps.set(name,null);fetching++;
  const url=dir+'observations/'+(light?name.replace('.webp','-small.webp'):name);
  const task=name.endsWith('.json')?load('observations/'+name):new T.TextureLoader().loadAsync(url);
  task.then(resource=>{
    if(name==='summary.json'){
      summary=resource;
      const [a,b,c,d]=summary.bounds;
      overlays.extent.value.set(a-m.origin[0],b-m.origin[1],c-a,d-b);
      $('#gapInfo').textContent=`约 2019 · ${num(summary.gapHa)} 公顷`;
    }else if(name.endsWith('.webp')){
      resource.colorSpace=T.SRGBColorSpace;resource.anisotropy=4;
    }else{
      resource.magFilter=T.NearestFilter;resource.minFilter=T.NearestFilter;resource.generateMipmaps=false;
    }
    maps.set(name,resource);
  }).catch(e=>{console.error(e);$('#dates').textContent='本地观测文件加载失败'}).finally(()=>{fetching--;dirty=true});
}
function overlay(i){
  const current=i===latest,photo=$('#image').checked&&i>=all;
  const gap=$('#gap').checked&&i>=all&&!photosOnly;
  const change=current&&$('#change').checked&&!photosOnly;
  const key=current?'2026.webp':'2019.webp';
  if(current||photo||gap)requestLayer('summary.json');
  if(photo)requestLayer(key);
  if(gap||(change&&summary?.approved))requestLayer('zones.png');
  overlays.photo.value=maps.get(key)||null;overlays.zones.value=maps.get('zones.png')||null;
  overlays.show.value.set(+(photo&&!!maps.get(key)&&!!summary),+(gap&&!!maps.get('zones.png')&&!!summary),+(change&&!!summary?.approved&&!!maps.get('zones.png')));
}
const palette=['#b9cfaf','#98bb9b','#709e84','#477d6e','#355f57'].map(c=>new T.Color(c));
const color=new T.Color();
// 道路、水面和河道写入独立通道，逐片元贴在同一个三角网上。
function texture(t,res){
  const a=document.createElement('canvas');a.width=a.height=res;
  const g=a.getContext('2d');g.fillStyle='black';g.fillRect(0,0,res,res);g.scale(res/3840,res/3840);
  g.lineJoin=g.lineCap='round';g.globalCompositeOperation='lighten';
  for(const [s,...paths] of t.paint){
    g.fillStyle=g.strokeStyle=s<4?'#00ff00':s===4?'#0000ff':'#ff0000';
    g.lineWidth=Math.max([0,22,9,4,16,10,5][s],(s===6?.52:1.3)*3840/res);
    g.beginPath();for(const p of paths){g.moveTo(p[0],p[1]);for(let i=2;i<p.length;i+=2)g.lineTo(p[i],p[i+1])}
    if(s)g.stroke();else g.fill('evenodd');
  }
  const tex=new T.CanvasTexture(a);tex.flipY=false;tex.anisotropy=4;return tex;
}
const attr=(v,n=3)=>new T.Float32BufferAttribute(v,n);
const coarse=light?128:384;
let off=0;
const pending=m.terrain.map(t=>{
  const mask=new Uint8Array(terrainBuf,off,2048);off+=2048;
  const extra=new Float32Array(terrainBuf,off,t.extra*2);off+=t.extra*8;
  return {t,mask,extra};
});
const land=[];
function buildTile({t,mask,extra}){
  const geo=new T.BufferGeometry(),pos=[],nor=[],uv=[],col=[],idx=[];
  function vertex(x,y){
    const z=zAt(x,y),f=clamp(Math.sqrt(Math.max(z-12,0)/700)*3.99,0,3.99),l=Math.floor(f);
    color.copy(palette[l]).lerp(palette[l+1],f-l);
    const dx=(zAt(x-30,y)-zAt(x+30,y))/60,dy=(zAt(x,y-30)-zAt(x,y+30))/60;
    const shade=clamp(.94+(-dx+dy)*.56,.56,1.25);
    pos.push(x,y,z);nor.push(dx,dy,1);uv.push((x-t.x)/3840,(y-t.y)/3840);col.push(color.r*shade,color.g*shade,color.b*shade);
  }
  for(let j=0;j<=128;j++)for(let i=0;i<=128;i++)vertex(t.x+i*30,t.y+j*30);
  for(let i=0;i<16384;i++)if(mask[i>>3]&(1<<(i&7))){const n=i+(i>>7);idx.push(n,n+1,n+129,n+130,n+129,n+1)}
  for(let i=0;i<extra.length;i+=2){idx.push(pos.length/3);vertex(extra[i],extra[i+1])}
  geo.setAttribute('position',attr(pos));geo.setAttribute('normal',attr(nor));geo.setAttribute('uv',attr(uv,2));geo.setAttribute('color',attr(col));geo.setIndex(idx);
  const tex={value:texture(t,coarse)};
  const mat=new T.MeshLambertMaterial({vertexColors:true});
  mat.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,overlays,{maskTex:tex,flags});
    shader.vertexShader='uniform vec4 extent;varying vec2 st,orthoUV;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nst=uv;orthoUV=(position.xy-extent.xy)/extent.zw;');
    shader.fragmentShader='uniform vec4 extent;uniform sampler2D maskTex,photo,zones;uniform vec3 flags,show;varying vec2 st,orthoUV;\n'+shader.fragmentShader.replace('#include <opaque_fragment>','if(show.x>.5)outgoingLight=diffuseColor.rgb;\n#include <opaque_fragment>').replace('#include <color_fragment>',`#include <color_fragment>
      vec3 ink=texture2D(maskTex,st).rgb;
      float r=ink.r*flags.y, mainRoad=ink.b*flags.y, w=ink.g*flags.z;
      float zone=show.y+show.z>.5?texture2D(zones,orthoUV).r:0.;
      bool missing=show.y>.5 && zone>.25 && zone<.75;
      bool added=show.z>.5 && zone>.75;
      if(flags.x+show.x<0.5 && !missing && !added && max(max(r,mainRoad),w)<0.22) discard;
      if(show.x>.5)diffuseColor.rgb=texture2D(photo,orthoUV).rgb;
      if(missing)diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.33,.10,.55),mod((orthoUV.x*extent.z+orthoUV.y*extent.w)/24.,1.)<.5?.72:.34);
      if(added)diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.,.02,.22),.91);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.042,.35,.63),min(1.,w*1.5));
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.96,.91,.77),min(1.,r*1.35));
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.94,.46,.135),min(1.,mainRoad*1.45));`);
  };
  const mesh=new T.Mesh(geo,mat);mesh.receiveShadow=true;scene.add(mesh);
  land.push({t,tex,mesh});
}
if(off!==terrainBuf.byteLength)throw Error('地形分块错位');
const chunks=new Map(Object.keys(m.chunks).map(key=>[key,{key,ids:[],xy:key.split('_').map(n=>(Number(n)+.5)*1920)}]));
for(let i=0;i<m.count;i++)chunks.get(Math.floor(pts[i*stride]/1920)+'_'+Math.floor(pts[i*stride+1]/1920)).ids.push(i);
const dots=new T.PointsMaterial({color:0x785047,size:1.55,sizeAttenuation:false});
const stone=new T.MeshLambertMaterial({vertexColors:true,flatShading:true});
const growth={value:new T.Vector2(-1,0)};
const depth=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking});
let mode='day',street;
const night={value:false};
depth.onBeforeCompile=shader=>riseShader(shader,growth);
stone.onBeforeCompile=shader=>{riseShader(shader,growth);windows(shader,night)};
function setMode(next){
  mode=next;night.value=mode==='night';dirty=true;
  if(mode!=='day'){
    $('#image').checked=$('#gap').checked=false;
    if(year===latest||($('#compare').checked&&+$('#leftYear').value===latest))$('#change').checked=false;
  }
  if(night.value&&!street){street=lamps(m.terrain,zAt);scene.add(street)}
  illuminate(mode,scene,sun,sky);
}
for(const b of document.querySelectorAll('[data-light]'))b.onclick=()=>{setMode(b.dataset.light);menu(false)};
for(const c of chunks.values()){
  if(m.chunks[c.key]!==c.ids.length)throw Error('分块计数不一致');
  const g=new T.BufferGeometry();g.setAttribute('position',attr(c.ids.flatMap(i=>[pts[stride*i],pts[stride*i+1],pts[stride*i+2]])));
  c.points=new T.Points(g,dots);scene.add(c.points);
}
const illustrative=new Set(m.illustrative);
const {years}=m.pilot?{years:[]}:await load('years.json');
const epoch=m.pilot?new Uint8Array(m.count):new Uint8Array(await load('epoch.bin'));
if(epoch.length!==m.count)throw Error('年代索引与模型不一致');
const all=years.length,latest=all+1,labels=[...years,'基准',2026];
let version=0,year=all;
function choose(i){
  if(i===latest&&year!==latest){setMode('day');$('#image').checked=true;$('#change').checked=true}
  year=i;
  $('#memory').hidden=i>=all;
  if(i<all){
    const [text,...links]=notes[i];$('#event').textContent=text;
    $('#sources').replaceChildren(...links.map(([name,url])=>{
      const a=document.createElement('a');a.textContent=name;a.href=url;a.rel='noreferrer noopener';a.target='_blank';return a;
    }));
  }
  const compare=$('#compare').checked;
  for(const [j,b] of [...$('#years').children].entries())b.classList.toggle('active',i===j);
  $('#swipe').hidden=$('#pair').hidden=!compare;$('#hint').hidden=compare;
  $('#rightYear').textContent=labels[i];
  $('#period').textContent=i===latest?'2026　/　基准体块':i===all?'基准模型　/　约 2019':years[i]+'　/　推断存量';
  dirty=true;
}
function describe(left){
  const sides=[left,year],current=sides.includes(latest),modern=sides.some(i=>i>=all);
  $('#image').disabled=$('#gap').disabled=!modern||photosOnly;
  $('#vintage').disabled=$('#compare').checked||mode!=='day';
  $('#method').hidden=!sides.some(i=>i>=0&&i<all);
  $('#explain').hidden=!current;
  $('#changeLabel').hidden=!current||photosOnly||!summary?.approved;
  $('#changeInfo').hidden=!current||photosOnly;
  $('#example').hidden=year!==latest||photosOnly||!summary?.example;
  if(summary){
    const ranges=[];
    for(const [i,y] of [[all,2019],[latest,2026]])if(sides.includes(i)){
      const ds=Object.keys(summary.observations[y]).filter(k=>k!=='noData'&&summary.observations[y][k]).sort();
      ranges.push(`${ds[0]} 至 ${ds.at(-1).slice(5)}`);
    }
    $('#dates').textContent=$('#image').checked?ranges.join('\n'):'';
    $('#changeInfo').textContent=summary.approved?`${num(summary.changeHa)} 公顷 · ${num(summary.patches)} 斑块`:'精度不足 · 不展示变化层';
    $('#explain').textContent=photosOnly?'左 2019 · 右 2026　同季真彩观测，已隐藏模型及专题层。':
      `2026 = 基准体块${summary.approved?' + 疑似新增斑块':' + 影像（变化层未达标）'}。与历史口径不同，不可相减计新增建筑。`;
  }
}
if(!m.pilot){
  $('#history').hidden=$('#observations').hidden=false;
  labels.forEach((yr,i)=>{
    const b=document.createElement('button');b.dataset.year=yr;b.textContent=yr;b.onclick=()=>choose(i);
    $('#years').append(b);$('#leftYear').add(new Option(i===all?'基准 2019':yr,i));
  });
  $('#years').children[all].classList.add('active');
  $('#compare').onchange=()=>{
    if($('#compare').checked&&+$('#leftYear').value===latest)$('#leftYear').onchange();
    choose(year===all&&$('#compare').checked?all-1:year);
  };
  $('#leftYear').onchange=()=>{
    if(+$('#leftYear').value===latest){setMode('day');$('#image').checked=$('#change').checked=true}
    dirty=true;
  };
  $('#split').oninput=()=>dirty=true;
  for(const id of ['image','gap','change'])$('#'+id).onchange=e=>{if(e.target.checked)setMode('day');dirty=true};
  $('#toYixiao').onclick=()=>{$('#compare').checked=false;choose(latest);go('yixiao')};
  $('#example').onclick=()=>{
    const [x,y]=summary.example.map((v,j)=>v-m.origin[j]);
    m.places.example=[x,y,zAt(x,y),1150];
    setMode('day');$('#compare').checked=false;$('#change').checked=true;choose(latest);go('example');
  };
  let saved;
  $('#photos').onclick=()=>{
    menu(false);setMode('day');photosOnly=!photosOnly;
    if(photosOnly){
      saved={year,left:$('#leftYear').value,compare:$('#compare').checked,image:$('#image').checked,tilt:view.tilt,split:$('#split').value};
      $('#compare').checked=$('#image').checked=true;$('#leftYear').value=all;$('#split').value=50;
      manual();view.tilt=.001;choose(latest);
    }else{
      $('#compare').checked=saved.compare;$('#leftYear').value=saved.left;$('#split').value=saved.split;
      manual();view.tilt=saved.tilt;choose(saved.year);$('#image').checked=saved.image;
    }
    document.body.classList.toggle('photos',photosOnly);
    for(const el of document.querySelectorAll('#layers input,#years button,#compare,#leftYear'))el.disabled=photosOnly;
    $('#photos').setAttribute('aria-pressed',photosOnly);$('#photos').textContent=photosOnly?'返回模型':'2019 / 2026 纯影像';
  };
}
// 按首次达标期排列索引，滑动分屏只调整 drawRange，不复制网格。
function filter(c,i){
  if(c.version!==version){
    const order=c.ids.map((id,j)=>j).filter(j=>$('#estimated').checked||!illustrative.has(c.ids[j]));
    order.sort((a,b)=>epoch[c.ids[a]]-epoch[c.ids[b]]);
    c.totals=years.map((_,k)=>order.filter(j=>epoch[c.ids[j]]<=k).length).concat(order.length);
    c.points.geometry.setIndex(order);
    if(c.mesh){
      const active=[];c.ends=[0];
      for(const j of order){
        for(let k=c.starts[j];k<c.starts[j+1];k++)active.push(c.indices[k]);
        c.ends.push(active.length);
      }
      c.mesh.geometry.setIndex(active);
    }
    c.version=version;
  }
  c.n=c.totals[i];c.points.geometry.setDrawRange(0,c.n);
  if(c.mesh)c.mesh.geometry.setDrawRange(0,c.ends[c.n]);
}
$('#vintage').onchange=()=>dirty=true;
$('#estimated').onchange=()=>{version++;dirty=true};
let loading=0;
async function detail(c){
  c.loading=true;loading++;
  try{
    const rows=await load('b'+c.key+'.json');
    if(rows.length!==c.ids.length)throw Error('建筑块缺失');
    const position=[],colors=[],indices=[],rise=[];c.starts=[0];
    for(const [id,z,xy,tri,...rings] of rows){
      const offset=position.length/3,h=pts[id*stride+3];
      color.set('#f0dec0').lerp(new T.Color('#ce7953'),Math.min(1,h/42));
      for(let i=0;i<xy.length;i+=2){position.push(xy[i],xy[i+1],z);colors.push(color.r,color.g,color.b)}
      for(const n of tri)indices.push(offset+n);
      for(const r of rings){
        const n=position.length/3;
        for(let j=0;j<r.length;j+=3){
          const a=n+j/3*2,b=n+((j+3)%r.length)/3*2;
          position.push(r[j],r[j+1],zAt(r[j],r[j+1]),r[j],r[j+1],z);
          colors.push(.37,.31,.27,.83,.76,.65);indices.push(a,b,b+1,a,b+1,a+1);
        }
      }
      const birth=Math.min(epoch[id],all),delay=(id*.618033989)%1;
      for(let j=offset*3;j<position.length;j+=3){
        const lift=position[j+2]-zAt(position[j],position[j+1]);
        rise.push(birth,lift,delay);
      }
      c.starts.push(indices.length);
    }
    c.indices=indices;c.version=-1;
    const g=new T.BufferGeometry();g.setAttribute('position',attr(position));g.setAttribute('color',attr(colors));g.setAttribute('rise',attr(rise));g.setIndex(indices);g.computeVertexNormals();
    c.mesh=new T.Mesh(g,stone);c.mesh.customDepthMaterial=depth;c.mesh.castShadow=c.mesh.receiveShadow=true;scene.add(c.mesh);
  }finally{loading--;c.loading=false;dirty=true}
}
let view,flight,dirty=true,place='city',drag,frames=0,lastMove=0;
const pins=[];
// 高德 POI B0HB5AVC1L「前洋村怡孝楼」，GCJ-02 换算为 WGS84 116.319645, 23.384587 后投影。
m.places.yixiao=[28474.15,6258.31,zAt(28474.15,6258.31),520];
const yixiao=new T.Vector3(...m.places.yixiao.slice(0,3)).add(new T.Vector3(0,0,14));
for(const el of document.querySelectorAll('nav button')){
  const id=el.dataset.place;el.hidden=!m.places[id];el.onclick=()=>go(id);
  if(!el.hidden&&['urban','qilin','qianyang'].includes(id)){
    const b=el.cloneNode(true);b.removeAttribute('data-place');b.onclick=el.onclick;$('#pins').append(b);
    pins.push([b,new T.Vector3(...m.places[id].slice(0,3)),id==='qianyang']);
  }
}
function go(id,instant=false){
  menu(false);const [x,y,z,d]=m.places[id];place=id;
  const target={x,y,z,d:id==='city'?d*Math.max(1,(mobile.matches?1.04:1.33)/camera.aspect):id==='qianyang'&&camera.aspect<1?d*1.32:d,angle:0,tilt:id==='city'?.32:.93};
  if(instant||reduced.matches){flight=null;view=target;}else flight={from:{...view},target,start:performance.now()};
  document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active',b.dataset.place===id));
  $('#notice').hidden=id!=='qianyang';dirty=true;
}
function resize(){renderer.setSize(innerWidth,innerHeight);camera.aspect=innerWidth/innerHeight;dirty=true}
window.onresize=resize;resize();go(m.pilot?'qilin':'city',true);
function manual(){flight=null;dirty=true;lastMove=performance.now()}
function zoom(f){manual();view.d=clamp(view.d*f,100,350000)}
canvas.oncontextmenu=e=>e.preventDefault();canvas.onwheel=e=>{e.preventDefault();zoom(Math.exp(clamp(e.deltaY,-200,200)*.0017))};
const fingers=new Map();
canvas.onpointerdown=e=>{
  menu(false);canvas.setPointerCapture(e.pointerId);
  if(e.pointerType==='touch')fingers.set(e.pointerId,[e.clientX,e.clientY]);
  drag=[e.clientX,e.clientY,e.button||e.shiftKey];
};
canvas.onpointerup=canvas.onpointercancel=e=>{
  fingers.delete(e.pointerId);drag=fingers.size?[...fingers.values().next().value,false]:null;
};
canvas.onpointermove=e=>{
  if(!drag)return;
  let dx=e.clientX-drag[0],dy=e.clientY-drag[1];
  if(e.pointerType==='touch'){
    const old=fingers.get(e.pointerId);if(!old)return;
    const next=[e.clientX,e.clientY];fingers.set(e.pointerId,next);
    if(fingers.size===2){
      const [x,y]=[...fingers.values()].find(p=>p!==next);
      const a=Math.hypot(old[0]-x,old[1]-y),b=Math.hypot(next[0]-x,next[1]-y);
      if(Math.min(a,b)>5){
        zoom(a/b);
        const turn=Math.atan2(next[1]-y,next[0]-x)-Math.atan2(old[1]-y,old[0]-x);
        view.angle-=Math.atan2(Math.sin(turn),Math.cos(turn));
      }
      return;
    }
    if(fingers.size>2)return;
  }
  manual();drag[0]=e.clientX;drag[1]=e.clientY;
  if(drag[2]){view.angle-=dx*.005;view.tilt=clamp(view.tilt+dy*.004,.001,1.12)}
  else{
    const a=view.angle,r=view.d*.768/innerHeight,s=dy/Math.cos(view.tilt);
    view.x-=r*(dx*Math.cos(a)+s*Math.sin(a));view.y+=r*(-dx*Math.sin(a)+s*Math.cos(a));
    view.z=zAt(view.x,view.y);
  }
};
$('#plus').onclick=()=>zoom(.6);$('#minus').onclick=()=>zoom(1.66);
$('#north').onclick=()=>{manual();view.angle=0};$('#tilt').onclick=()=>{manual();view.tilt=view.tilt>.2?.001:.93};
for(const k in layers)$('#'+k).onchange=e=>{layers[k]=e.target.checked;dirty=true};
let movie=null;
function sceneAt(seconds){
  const t=clamp(seconds,0,30),part=Math.min(5,Math.floor(t/5)),i=part===5?latest:part;
  if(year!==i)choose(i);
  view=cameraAt(t,m.places,camera.aspect,reduced.matches);
  growth.value.set(reduced.matches||part===5?-1:part,t-part*5);
  $('#bigYear').textContent=labels[i];
  $('#location').textContent=reduced.matches?['普宁全市','普宁城区','普宁城区','麒麟镇','前洋村','前洋村'][part]:
    t<4?'普宁全市':t<8.8?'驶向普宁城区':t<13?'普宁城区':t<19?'驶向麒麟镇':t<22.5?'麒麟镇 · 前洋方向':'麒麟镇 · 前洋村';
  $('#qualifier').textContent=part===5?'地面为 2026 年卫星影像\n村中老厝未收录，看影像可见':part===4?'村中空白处有老厝，数据未收录':'基准轮廓回推 · 非历史测绘';
  $('#elapsed').hidden=reduced.matches;$('#elapsed').style.transform=`scaleX(${t/30})`;
  if(t>=30){place='qianyang';movie.done=true;$('#skip').hidden=true;$('#explore').hidden=false}
  dirty=true;
}
function startMovie(){
  setMode('day');menu(false);flight=null;
  if(photosOnly)$('#photos').click();
  $('#compare').checked=$('#gap').checked=false;$('#change').checked=true;
  for(const k in layers)layers[k]=$('#'+k).checked=true;
  document.body.classList.add('playing');document.body.classList.toggle('film',film);
  $('#cinema').hidden=$('#skip').hidden=false;$('#explore').hidden=true;
  movie={start:performance.now(),done:false};sceneAt(0);
}
function endMovie(){
  movie=null;growth.value.set(-1,0);document.body.classList.remove('playing');
  $('#cinema').hidden=true;$('#play').textContent='↻ 重播 · 四十年回前洋';
  choose(latest);go('qianyang',true);
}
if(!m.pilot){
  $('#play').hidden=false;$('#play').onclick=startMovie;
  $('#skip').onclick=$('#explore').onclick=endMovie;
  if(film)window.seekMovie=t=>{if(!movie)startMovie();sceneAt(t)};
}
function render(time){
  if(flight){
    const {from,target,start}=flight,t=clamp((time-start)/1100,0,1),u=t*t*(3-2*t);
    for(const k in view)view[k]=from[k]+(target[k]-from[k])*u;
    view.d+=Math.sin(Math.PI*u)*Math.hypot(target.x-from.x,target.y-from.y)*.42;
    if(t===1)flight=null;
  }
  const {x,y,z,d,angle,tilt}=view,near=d<8600;
  camera.near=d*.015;camera.far=d*5+1200;
  camera.setViewOffset(innerWidth,innerHeight,0,innerHeight*(mobile.matches?.018:.075)*clamp((d-25000)/50000,0,1),innerWidth,innerHeight);
  camera.position.set(x+d*Math.sin(tilt)*Math.sin(angle),y-d*Math.sin(tilt)*Math.cos(angle),z+d*Math.cos(tilt));camera.lookAt(x,y,z);camera.updateMatrixWorld();
  const width=Math.max(550,d*.94);
  if(scene.fog){scene.fog.near=d*.7;scene.fog.far=d*2.25}
  sun.position.set(x-width,y+width*.65,z+width*(mode==='dusk'?.28:1.45));sun.target.position.set(x,y,z);
  Object.assign(sun.shadow.camera,{left:-width,right:width,bottom:-width,top:width,near:.5,far:width*4});sun.shadow.camera.updateProjectionMatrix();
  const bodies=layers.building&&!photosOnly;
  if(street)street.visible=night.value&&near&&layers.road&&!photosOnly;
  const shadows=(!light||mode==='dusk')&&near&&bodies&&!night.value;
  if(renderer.shadowMap.enabled!==shadows){
    renderer.shadowMap.enabled=shadows;stone.needsUpdate=true;
    for(const {mesh} of land)mesh.material.needsUpdate=true;
  }
  flags.value.set(+layers.land,+(layers.road&&!photosOnly),+(layers.water&&!photosOnly));
  for(const {t,tex,mesh} of land){
    mesh.visible=layers.land||layers.road||layers.water||$('#image').checked||$('#gap').checked||$('#change').checked;
    const res=near&&Math.hypot(x-t.x-1920,y-t.y-1920)<3000+1.35*d&&d<3800?(light?1024:2048):coarse;
    if(!flight&&!drag&&time-lastMove>150&&tex.value.image.width!==res){tex.value.dispose();tex.value=texture(t,res)}
  }
  function draw(i){
    overlay(i);
    let meshes=0,represented=0,previous=0;
    for(const c of chunks.values()){
      filter(c,Math.min(i,all));
      const full=near&&Math.hypot(x-c.xy[0],y-c.xy[1])<(light?Math.min(3900,1450+1.25*d):movie?Math.min(6000,1500+2*d):1500+2*d);
      if(full&&!flight&&(!light||loading<2)&&!c.mesh&&!c.loading&&bodies)detail(c);
      if(c.mesh){c.mesh.visible=bodies&&full;if(c.mesh.visible)meshes+=c.n}
      c.points.visible=bodies&&!(full&&c.mesh);
      if(c.mesh?.visible||c.points.visible){represented+=c.n;if(i>0)previous+=c.totals[i-1]}
    }
    renderer.render(scene,camera);
    return {meshes,represented,previous};
  }
  // 手机上释放已离开邻域的网格；保留点和索引以便返回。
  if(light&&!flight)for(const c of chunks.values()){
    if(!c.mesh||Math.hypot(x-c.xy[0],y-c.xy[1])<5600)continue;
    scene.remove(c.mesh);c.mesh.geometry.dispose();c.mesh=c.indices=c.starts=c.ends=null;
  }
  const compare=$('#compare').checked;
  canvas.classList.toggle('vintage',year<all&&!compare&&mode==='day'&&$('#vintage').checked);
  let leftCount=null;
  if(compare){
    const cut=Math.round(innerWidth*$('#split').value/100);
    $('#divider').style.left=cut+'px';
    renderer.setScissorTest(true);renderer.setScissor(0,0,cut,innerHeight);
    leftCount=draw(Number($('#leftYear').value)).represented;
    $('#leftCount').textContent=num(leftCount)+' 个体块';
    renderer.setScissor(cut,0,innerWidth-cut,innerHeight);
  }
  const {meshes,represented,previous}=draw(year);
  renderer.setScissorTest(false);frames++;
  $('#count').textContent=num(represented);
  $('#region').textContent=(compare?'右侧 · ':'')+(m.pilot?'麒麟试区':'市域合计');
  $('#detail').textContent=year===latest?'非 2026 逐栋普查 · 斑块不计入':year===all?'GBA 高度估算 · 远景为点':year===0?'首期存量 · 非当年新增':`较 ${years[year-1]} 推断新增 ${num(represented-previous)} 个体块`;
  if(!m.pilot)describe(compare?Number($('#leftYear').value):-1);
  window.comparison={year:labels[year],leftCount,photosOnly,overlay:overlays.show.value.toArray()};
  for(const [b,p,village] of pins){const v=p.clone().project(camera);b.hidden=(village?d>12000:d<33000)||(mobile.matches&&(!village||compare||Math.abs(v.x)>.75||Math.abs(v.y)>.36))||Math.abs(v.x)>.8||Math.abs(v.y)>.7;b.style.left=(v.x+1)*50+'%';b.style.top=(1-v.y)*50+'%'}
  {const v=yixiao.clone().project(camera),s=$('#yixiao');
    s.hidden=year!==latest||d>4000||compare||Math.abs(v.x)>(mobile.matches?.45:.75)||v.y>.36||v.y<-.6;
    s.style.left=(v.x+1)*50+'%';s.style.top=(1-v.y)*50+'%'}
  $('#north i').style.transform=`rotate(${angle}rad)`;$('#tilt').textContent=tilt>.2?'俯视':'斜视';
  const unit=d*.768/innerHeight,scale=[10,20,50,100,200,500,1000,2000,5000,10000,20000,50000].filter(n=>n/unit<145).at(-1)||10;
  $('#scale').style.width=scale/unit+'px';$('#scale').textContent=scale>=1000?scale/1000+' km':scale+' m';
  $('#status').textContent=mobile.matches?(loading||fetching?'加载中…':photosOnly?'左 2019 · 右 2026':`${labels[year]} · ${num(represented)} 体块`):(m.pilot?'麒麟试区':m.area.toFixed(1)+' km²')+'　·　'+(loading||fetching?'加载中':photosOnly?'真彩影像':near?num(meshes)+' 个近景体块':'市域总览');
  window.atlas={mode,lamps:street?.visible?street.geometry.attributes.position.count:0,view:{...view},place,layers:{...layers},represented,meshes,frames,ready:!pending.length&&!flight&&!loading&&!fetching,triangles:renderer.info.render.triangles};
}
function tick(time){
  if(pending.length){
    const start=performance.now();
    pending.sort((a,b)=>distance(b.t)-distance(a.t));
    function distance(t){return Math.hypot(view.x-t.x-1920,view.y-t.y-1920)}
    do{buildTile(pending.pop())}while(pending.length&&performance.now()-start<16);
    progress.textContent=`绘制地形 ${Math.round(100*land.length/m.terrain.length)}%`;
    progress.hidden=!pending.length;dirty=true;
  }
  if(movie&&!movie.done&&!film)sceneAt((time-movie.start)/1000);
  if(dirty||flight||time-lastMove<220){dirty=false;render(time)}
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
