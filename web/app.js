import * as T from './three.module.js';
const $=s=>document.querySelector(s), canvas=$('#map');
const dir=location.search.includes('pilot')?'pilot/':'data/';
async function load(name){
  const r=await fetch(dir+name);if(!r.ok)throw Error(`${name}: ${r.status}`);
  return name.endsWith('.json')?r.json():r.arrayBuffer();
}
const [m,demBuf,terrainBuf,pointBuf]=await Promise.all(['model.json','dem.bin','terrain.bin','points.bin'].map(load));
const dem=new Float32Array(demBuf), pts=new Float32Array(pointBuf),[nx,ny]=m.size;
if(pts.length!==m.count*5||dem.length!==nx*ny)throw Error('数据索引不一致');
const num=n=>n.toLocaleString('zh-CN');
$('#count').textContent=num(m.count);$('#region').textContent=m.pilot?'麒麟试区':'市域合计';
const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true});
renderer.setPixelRatio(Math.min(1.5,devicePixelRatio));
renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap;
const scene=new T.Scene(), camera=new T.PerspectiveCamera(42,1,1,200000);
camera.up.set(0,0,1);
const sun=new T.DirectionalLight(0xfff6df,2.05), sky=new T.HemisphereLight(0xf1faff,0xc5c8d3,1.6);
sky.position.set(0,0,1);scene.add(sky,sun,sun.target);sun.castShadow=true;
sun.shadow.mapSize.set(2048,2048);sun.shadow.normalBias=.35;sun.shadow.bias=-.00015;
const clamp=T.MathUtils.clamp;
function zAt(x,y){
  const u=clamp((x-m.lo[0])/30,0,nx-1.001),v=clamp((y-m.lo[1])/30,0,ny-1.001);
  const i=Math.floor(u),j=Math.floor(v),f=u-i,g=v-j,k=Math.max(f+g-1,0),p=i+nx*j;
  return (1-f-g+k)*dem[p]+(f-k)*dem[p+1]+(g-k)*dem[p+nx]+k*dem[p+nx+1];
}
const layers={land:true,water:true,road:true,building:true};
const flags={value:new T.Vector3(1,1,1)};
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
let off=0;
const land=m.terrain.map(t=>{
  const mask=new Uint8Array(terrainBuf,off,2048);off+=2048;
  const extra=new Float32Array(terrainBuf,off,t.extra*2);off+=t.extra*8;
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
  const tex={value:texture(t,384)};
  const mat=new T.MeshLambertMaterial({vertexColors:true});
  mat.onBeforeCompile=shader=>{
    shader.uniforms.maskTex=tex;shader.uniforms.flags=flags;
    shader.vertexShader='varying vec2 st;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nst=uv;');
    shader.fragmentShader='uniform sampler2D maskTex;uniform vec3 flags;varying vec2 st;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      vec3 ink=texture2D(maskTex,st).rgb;
      float r=ink.r*flags.y, mainRoad=ink.b*flags.y, w=ink.g*flags.z;
      if(flags.x<0.5 && max(max(r,mainRoad),w)<0.22) discard;
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.042,.35,.63),min(1.,w*1.5));
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.96,.91,.77),min(1.,r*1.35));
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.94,.46,.135),min(1.,mainRoad*1.45));`);
  };
  const mesh=new T.Mesh(geo,mat);mesh.receiveShadow=true;scene.add(mesh);
  return {t,tex,mesh};
});
if(off!==terrainBuf.byteLength)throw Error('地形分块错位');
const chunks=new Map(Object.keys(m.chunks).map(key=>[key,{key,ids:[],xy:key.split('_').map(n=>(Number(n)+.5)*1920)}]));
for(let i=0;i<m.count;i++)chunks.get(Math.floor(pts[i*5]/1920)+'_'+Math.floor(pts[i*5+1]/1920)).ids.push(i);
const dots=new T.PointsMaterial({color:0x785047,size:1.55,sizeAttenuation:false});
const stone=new T.MeshLambertMaterial({vertexColors:true,flatShading:true});
for(const c of chunks.values()){
  if(m.chunks[c.key]!==c.ids.length)throw Error('分块计数不一致');
  const g=new T.BufferGeometry();g.setAttribute('position',attr(c.ids.flatMap(i=>[pts[5*i],pts[5*i+1],pts[5*i+2]])));
  c.points=new T.Points(g,dots);scene.add(c.points);
}
const illustrative=new Set(m.illustrative);
const {years}=m.pilot?{years:[]}:await load('years.json');
const epoch=m.pilot?new Uint8Array(m.count):new Uint8Array(await load('epoch.bin'));
if(epoch.length!==m.count)throw Error('年代索引与模型不一致');
const all=years.length;
let version=0,year=all;
function choose(i){
  year=i;
  const compare=$('#compare').checked;
  for(const [j,b] of [...$('#years').children].entries())b.classList.toggle('active',i===j);
  $('#swipe').hidden=$('#pair').hidden=!compare;$('#hint').hidden=compare;
  $('#method').hidden=!compare&&i===all;
  $('#rightYear').textContent=years[i]||'基准';
  $('#period').textContent=i===all?'基准模型　/　约 2019':years[i]+'　/　推断存量';
  dirty=true;
}
if(!m.pilot){
  $('#history').hidden=false;
  [...years,'基准'].forEach((yr,i)=>{
    const b=document.createElement('button');b.dataset.year=yr;b.textContent=yr;b.onclick=()=>choose(i);
    $('#years').append(b);$('#leftYear').add(new Option(yr,i));
  });
  $('#years').lastChild.classList.add('active');
  $('#compare').onchange=()=>choose(year===all&&$('#compare').checked?all-1:year);
  $('#leftYear').onchange=$('#split').oninput=()=>dirty=true;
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
$('#estimated').onchange=()=>{version++;dirty=true};
let loading=0;
async function detail(c){
  c.loading=true;loading++;
  try{
    const rows=await load('b'+c.key+'.json');
    if(rows.length!==c.ids.length)throw Error('建筑块缺失');
    const position=[],colors=[],indices=[];c.starts=[0];
    for(const [id,z,xy,tri,...rings] of rows){
      const offset=position.length/3,h=pts[id*5+3];
      color.set('#f0dec0').lerp(new T.Color('#ce7953'),Math.min(1,h/42));
      for(let i=0;i<xy.length;i+=2){position.push(xy[i],xy[i+1],z);colors.push(color.r,color.g,color.b)}
      for(const n of tri)indices.push(offset+n);
      for(const r of rings){
        const n=position.length/3;
        for(let j=0;j<r.length;j+=3){
          const a=n+j/3*2,b=n+((j+3)%r.length)/3*2;
          position.push(r[j],r[j+1],r[j+2],r[j],r[j+1],z);
          colors.push(.37,.31,.27,.83,.76,.65);indices.push(a,b,b+1,a,b+1,a+1);
        }
      }
      c.starts.push(indices.length);
    }
    c.indices=indices;c.version=-1;
    const g=new T.BufferGeometry();g.setAttribute('position',attr(position));g.setAttribute('color',attr(colors));g.setIndex(indices);g.computeVertexNormals();
    c.mesh=new T.Mesh(g,stone);c.mesh.castShadow=c.mesh.receiveShadow=true;scene.add(c.mesh);
  }finally{loading--;c.loading=false;dirty=true}
}
let view,flight,dirty=true,place='city',drag,frames=0,lastMove=0;
const pins=[];
for(const el of document.querySelectorAll('nav button')){
  const id=el.dataset.place;el.hidden=!m.places[id];el.onclick=()=>go(id);
  if(!el.hidden&&['urban','qilin','qianyang'].includes(id)){
    const b=el.cloneNode(true);b.removeAttribute('data-place');b.onclick=el.onclick;$('#pins').append(b);
    pins.push([b,new T.Vector3(...m.places[id].slice(0,3)),id==='qianyang']);
  }
}
function go(id,instant=false){
  const [x,y,z,d]=m.places[id];place=id;
  const target={x,y,z,d:id==='city'?d*Math.max(1,1.33/camera.aspect):d,angle:0,tilt:id==='city'?.32:.93};
  if(instant)view=target;else flight={from:{...view},target,start:performance.now()};
  document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active',b.dataset.place===id));
  $('#notice').hidden=id!=='qianyang';dirty=true;
}
function resize(){renderer.setSize(innerWidth,innerHeight);camera.aspect=innerWidth/innerHeight;dirty=true}
window.onresize=resize;resize();go(m.pilot?'qilin':'city',true);
function manual(){flight=null;dirty=true;lastMove=performance.now()}
function zoom(f){manual();view.d=clamp(view.d*f,100,180000)}
canvas.oncontextmenu=e=>e.preventDefault();canvas.onwheel=e=>{e.preventDefault();zoom(Math.exp(clamp(e.deltaY,-200,200)*.0017))};
canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY,e.button||e.shiftKey]};
canvas.onpointerup=canvas.onpointercancel=()=>drag=null;
canvas.onpointermove=e=>{
  if(!drag)return;manual();const dx=e.clientX-drag[0],dy=e.clientY-drag[1];drag[0]=e.clientX;drag[1]=e.clientY;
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
function render(time){
  if(flight){
    const {from,target,start}=flight,t=clamp((time-start)/1100,0,1),u=t*t*(3-2*t);
    for(const k in view)view[k]=from[k]+(target[k]-from[k])*u;
    view.d+=Math.sin(Math.PI*u)*Math.hypot(target.x-from.x,target.y-from.y)*.42;
    if(t===1)flight=null;
  }
  const {x,y,z,d,angle,tilt}=view,near=d<8600;
  camera.near=d*.015;camera.far=d*5+1200;
  camera.setViewOffset(innerWidth,innerHeight,0,innerHeight*.075*clamp((d-25000)/50000,0,1),innerWidth,innerHeight);
  camera.position.set(x+d*Math.sin(tilt)*Math.sin(angle),y-d*Math.sin(tilt)*Math.cos(angle),z+d*Math.cos(tilt));camera.lookAt(x,y,z);camera.updateMatrixWorld();
  const width=Math.max(550,d*.94);
  sun.position.set(x-width,y+width*.65,z+width*1.45);sun.target.position.set(x,y,z);
  Object.assign(sun.shadow.camera,{left:-width,right:width,bottom:-width,top:width,near:.5,far:width*4});sun.shadow.camera.updateProjectionMatrix();
  renderer.shadowMap.enabled=near&&layers.building;
  flags.value.set(+layers.land,+layers.road,+layers.water);
  for(const {t,tex,mesh} of land){
    mesh.visible=layers.land||layers.road||layers.water;
    const res=near&&Math.hypot(x-t.x-1920,y-t.y-1920)<3000+1.35*d&&d<3800?2048:384;
    if(!flight&&!drag&&time-lastMove>150&&tex.value.image.width!==res){tex.value.dispose();tex.value=texture(t,res)}
  }
  function draw(i){
    let meshes=0,represented=0,previous=0;
    for(const c of chunks.values()){
      filter(c,i);
      const full=near&&Math.hypot(x-c.xy[0],y-c.xy[1])<1500+2*d;
      if(full&&!flight&&!c.mesh&&!c.loading&&layers.building)detail(c);
      if(c.mesh){c.mesh.visible=layers.building&&full;if(c.mesh.visible)meshes+=c.n}
      c.points.visible=layers.building&&!(full&&c.mesh);
      if(c.mesh?.visible||c.points.visible){represented+=c.n;if(i>0)previous+=c.totals[i-1]}
    }
    renderer.render(scene,camera);
    return {meshes,represented,previous};
  }
  const compare=$('#compare').checked;
  let leftCount=null;
  if(compare){
    const cut=Math.round(innerWidth*$('#split').value/100);
    $('#divider').style.left=cut+'px';
    renderer.setScissorTest(true);renderer.setScissor(0,0,cut,innerHeight);
    leftCount=draw(Number($('#leftYear').value)).represented;
    $('#leftCount').textContent=num(leftCount)+' 栋';
    renderer.setScissor(cut,0,innerWidth-cut,innerHeight);
  }
  const {meshes,represented,previous}=draw(year);
  renderer.setScissorTest(false);frames++;
  $('#count').textContent=num(represented);
  $('#region').textContent=(compare?'右侧 · ':'')+(m.pilot?'麒麟试区':'市域合计');
  $('#detail').textContent=year===all?'GBA 高度估算 · 远景为点':year===0?'首期存量 · 非当年新增':`较 ${years[year-1]} 推断新增 ${num(represented-previous)} 栋`;
  window.comparison={year:years[year],leftCount};
  for(const [b,p,village] of pins){const v=p.clone().project(camera);b.hidden=(village?d>12000:d<33000)||Math.abs(v.x)>.8||Math.abs(v.y)>.7;b.style.left=(v.x+1)*50+'%';b.style.top=(1-v.y)*50+'%'}
  $('#north i').style.transform=`rotate(${angle}rad)`;$('#tilt').textContent=tilt>.2?'俯视':'斜视';
  const unit=d*.768/innerHeight,scale=[10,20,50,100,200,500,1000,2000,5000,10000,20000,50000].filter(n=>n/unit<145).at(-1)||10;
  $('#scale').style.width=scale/unit+'px';$('#scale').textContent=scale>=1000?scale/1000+' km':scale+' m';
  $('#status').textContent=(m.pilot?'麒麟试区':m.area.toFixed(1)+' km²')+'　·　'+(loading?'加载中':near?num(meshes)+' 栋近景':'市域总览');
  window.atlas={view:{...view},place,layers:{...layers},represented,meshes,frames,ready:!flight&&!loading,triangles:renderer.info.render.triangles};
}
function tick(time){if(dirty||flight||time-lastMove<220){dirty=false;render(time)}requestAnimationFrame(tick)}
requestAnimationFrame(tick);
