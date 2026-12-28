import * as T from './three.module.js';

// 窗灯只绘在现有墙面上。用空间格子作固定取样，不随相机闪烁。
export function windows(shader,night){
  shader.uniforms.night=night;
  shader.vertexShader='varying vec4 facade;\n'+shader.vertexShader.replace('#include <project_vertex>',`facade=vec4(position.xy,rise.y,position.z);
    #include <project_vertex>`);
  shader.fragmentShader='uniform bool night;varying vec4 facade;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
    if(night && facade.z>1. && abs(dFdx(facade.w))+abs(dFdy(facade.w))>.02){
      vec2 delta=abs(dFdx(facade.xy))+abs(dFdy(facade.xy));
      vec2 grid=vec2(delta.x>delta.y?facade.x:facade.y,facade.z)/vec2(4.,3.6);
      float seed=fract(sin(dot(mod(floor(grid),83.),vec2(21.37,13.8)))*437.41);
      vec2 pane=abs(fract(grid)-.5);
      float lit=(1.-smoothstep(.17,.32,max(pane.x,pane.y)))*step(.50,seed);
      outgoingLight+=vec3(1.,.52,.16)*lit*(.6+seed);
    }
    #include <opaque_fragment>`);
}

// 仅沿已有 OSM 道路布置光点，排除相邻瓦片重复收录的线段。
export function lamps(tiles,zAt){
  const points=[];
  for(const {x,y,paint} of tiles)for(const [style,...paths] of paint){
    if(style<4)continue;
    for(const path of paths){
      let next=12;
      for(let j=2;j<path.length;j+=2){
        const dx=path[j]-path[j-2],dy=path[j+1]-path[j-1],len=Math.hypot(dx,dy);
        for(;next<len;next+=style===6?54:36){
          const u=path[j-2]+dx*next/len,v=path[j-1]+dy*next/len;
          if(u>=0&&v>=0&&u<3840&&v<3840)points.push(x+u,y+v,zAt(x+u,y+v)+4);
        }
        next-=len;
      }
    }
  }
  const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(points,3));
  const mat=new T.ShaderMaterial({transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    vertexShader:`void main(){vec4 v=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*v;gl_PointSize=clamp(22000./-v.z,2.,48.);}`,
    fragmentShader:`void main(){float r=length(gl_PointCoord-.5)*2.;float a=exp(-r*4.)+.75*exp(-r*r*150.);gl_FragColor=vec4(1.,.68,.24,a);}`});
  return new T.Points(geo,mat);
}

export function illuminate(mode,scene,sun,sky){
  const dusk=mode==='dusk',night=mode==='night';
  sun.color.set(dusk?0xffa758:night?0x95b5ff:0xfff6df);sun.intensity=dusk?3.5:night?.36:2.05;
  sky.color.set(dusk?0xffd2be:night?0x779bd9:0xf1faff);
  sky.groundColor.set(dusk?0xab90a2:night?0x223451:0xc5c8d3);sky.intensity=dusk?1.12:night?.39:1.6;
  scene.fog=mode==='day'?null:new T.Fog(dusk?0xffcca6:0x102342,0,1);
  document.body.dataset.time=mode;
  for(const b of document.querySelectorAll('[data-light]'))b.setAttribute('aria-pressed',b.dataset.light===mode);
}
