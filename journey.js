// 时间以秒计。只沿已有机位插值，距离用对数刻度，以免近景骤停。
export function cameraAt(t,places,aspect,reduced){
  const {city,urban,qilin,qianyang}=places;
  const end=qianyang[3]*(aspect<1?1.32:1);
  const keys=[
    [0,city,city[3]*Math.max(1.28,1.08/aspect),.04,.36],
    [3,city,city[3]*Math.max(1.2,1/aspect),0,.29],
    [8.8,urban,4100,-.42,.76],
    [13,urban,1020,.1,1.01],
    [16.5,qilin,6200,.42,.68],
    [19,qilin,1520,.12,.94],
    [22.5,qianyang,end*1.95,-.43,.68],
    [25,qianyang,end*1.25,-.18,.92],
    [30,qianyang,end,.04,.93]
  ];
  if(reduced)t=[1,8.8,13,19,23,30][Math.min(5,Math.floor(t/5))];
  let i=1;while(keys[i][0]<t)i++;
  const [s,p,d,a,b]=keys[i-1],[stop,q,r,c,e]=keys[i];
  const f=(t-s)/(stop-s),u=f*f*(3-2*f),mix=(x,y)=>x+(y-x)*u;
  const arc=Math.hypot(p[0]-q[0],p[1]-q[1])*Math.sin(Math.PI*u)*.38;
  return {x:mix(p[0],q[0]),y:mix(p[1],q[1]),z:mix(p[2],q[2]),d:Math.exp(mix(Math.log(d),Math.log(r)))+arc,angle:mix(a,c),tilt:mix(b,e)};
}

// 每个体块按首次达标期和固定序号错开；未达标者只在基准揭示。
export function riseShader(shader,clock){
  shader.uniforms.growth=clock;
  shader.vertexShader='attribute vec3 rise;uniform vec2 growth;\n'+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
    if(abs(rise.x-growth.x)<.1) transformed.z-=rise.y*(1.-smoothstep(0.,1.4,growth.y-rise.z*.85));`);
}
