// 固定噪声种子；只合成自然声，不取录音样本。
function landscape(ctx){
  const rate=24000,seconds=24,buffer=ctx.createBuffer(2,seconds*rate,rate);
  let seed=445281;
  const noise=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2147483648-1);
  for(let side=0;side<2;side++){
    const out=buffer.getChannelData(side);
    let air=0,stream=0;
    for(let i=0;i<out.length;i++){
      const t=i/rate;
      air+=.032*(noise()-air);stream+=.37*(noise()-stream);
      const wind=air*(.26+.10*Math.sin(1.31*t)+.05*Math.sin(.52*t));
      const water=stream*(.035+.012*Math.sin(4.71*t+side));
      out[i]=wind+water;
    }
    for(let t=.4;t<seconds-1;t+=1.7+noise()*.8){
      const freq=3880+noise()*470;
      for(let j=0;j<5;j++)for(let i=0;i<rate*.055;i++){
        const u=i/rate,env=Math.sin(Math.PI*u/.055)**2;
        out[Math.floor((t+j*.087)*rate)+i]+=.022*env*Math.sin(2*Math.PI*u*(freq+880*u));
      }
    }
    for(let i=0;i<rate*.12;i++){
      const fade=i/(rate*.12);out[i]*=fade;out[out.length-1-i]*=fade;
    }
  }
  const src=ctx.createBufferSource();src.buffer=buffer;src.loop=true;
  const gain=ctx.createGain();gain.gain.value=0;src.connect(gain).connect(ctx.destination);src.start();
  return gain;
}

export function setupAudio(button){
  let ctx,volume;
  button.onclick=async()=>{
    button.disabled=true;
    try{
      if(!ctx){ctx=new AudioContext();volume=landscape(ctx)}
      const on=button.getAttribute('aria-pressed')!=='true';
      if(on)await ctx.resume();
      volume.gain.setTargetAtTime(on?.75:0,ctx.currentTime,.035);
      if(!on){await new Promise(r=>setTimeout(r,180));await ctx.suspend()}
      button.setAttribute('aria-pressed',on);button.textContent='环境声 · '+(on?'开':'关');
    }catch{button.textContent='环境声不可用'}finally{button.disabled=false}
  };
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden&&button.getAttribute('aria-pressed')==='true')button.click();
  });
}
