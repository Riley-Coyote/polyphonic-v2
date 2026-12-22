import { birds } from './seven-neighbors.mjs';

// The 240 points from the study lift off, watched by their seven nearest
// neighbors in flight. The optional signal is a replay of the fixed graph.
// It travels by bird ID, so a visitor's result survives the change of scene.
export function harbor(canvas, toggle, reduced) {
  const ctx = canvas.getContext('2d');
  const signalButton = document.querySelector('#echo-run');
  if (!ctx) { toggle.hidden = signalButton.hidden = true; return; }
  const image = document.querySelector('.landscape img');
  const legend = document.querySelector('.signal-legend');
  const counter = document.querySelector('#echo-result');
  const status = document.querySelector('#status');
  let width, height, mobile, ridge, light, spread, arc;
  let running = !reduced.matches, visible = false;
  let frame, last, time = 0;
  let run, custom = false, echo = false, round = 0, previousRound = -1, arrival, totals;
  const {sin, cos, PI, min, max, abs} = Math;
  let seed = 7563;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const flock = birds.map(([u,v])=>{
    const x=(u-766)*.39, y=(v-365)*.24;
    return {x,y,homeX:x,homeY:y,vx:0,vy:0,size:1.54+random()*1.56,wing:random()*PI*2,speed:9+random()*6};
  });
  const nearest = new Array(7), distances = new Float32Array(7);
  function steer(dt) {
    // Determine all velocities before advancing any bird.
    for (const p of flock) {
      distances.fill(Infinity);
      for (const q of flock) {
        if (q === p) continue;
        const d = (q.x-p.x)**2+(q.y-p.y)**2;
        if (d>=distances[6]) continue;
        let j=6;
        while (j && d<distances[j-1]) {
          distances[j]=distances[j-1]; nearest[j]=nearest[j-1]; j--;
        }
        nearest[j]=q;
        distances[j]=d;
      }
      let ax=0,ay=0;
      for (let j=0;j<7;j++) {
        const q=nearest[j];
        const pull=min(.4,28/(distances[j]+.1))-25/(distances[j]+.1);
        ax+=pull*(q.x-p.x)+.29*(q.vx-p.vx);
        ay+=pull*(q.y-p.y)+.29*(q.vy-p.vy);
      }
      // A long, rolling gust folds the sheet back along its original spine.
      const phase=time*.64+p.homeY*.037-p.homeX*.018;
      const x=p.homeX*(.9+.1*cos(time*.35))+18*sin(phase)+9*cos(time+phase*.57);
      const y=p.homeY*(.85+.15*cos(time*.5))+12*sin(phase*1.13)+6*sin(p.homeX*.037+time*1.18);
      p.dx=(ax+.88*(x-p.x)+cos(time+p.wing)*2.55)*dt;
      p.dy=(ay+.91*(y-p.y)+sin(time*1.6+p.wing)*2.15)*dt;
    }
    for (const p of flock) {
      p.vx=(p.vx+p.dx)/(1+dt*.68);
      p.vy=(p.vy+p.dy)/(1+dt*.68);
      p.x+=p.vx*dt;
      p.y+=p.vy*dt;
    }
  }

  function paint() {
    if (!width || !height) return;
    const n=Math.floor(round);
    if (echo && n!==previousRound) {
      previousRound=n;
      counter.textContent='Bird '+run.start+' · '+totals[n]+' of '+run.total+' reached';
      if(n===run.rounds.length-1) status.textContent=counter.textContent;
    }
    ctx.clearRect(0,0,width,height);
    const x=(mobile?.654:.548)*width+arc*cos(time*.092+.83);
    const y=ridge+sin(time*.264)*12*spread;
    ctx.save();
    ctx.translate(x,y);
    ctx.scale(spread,spread);
    ctx.lineCap='round';
    if (echo) {
      for(let i=0;i<flock.length;i++) {
        if(arrival[i]>n+1||run.parent[i]===-1)continue;
        const a=flock[run.parent[i]],b=flock[i];
        const distance=arrival[i]<=n?1:round-n;
        ctx.strokeStyle='#ffdf99';
        ctx.globalAlpha=distance<1?.91:.38;
        ctx.lineWidth=distance<1?1.2:.72;
        ctx.beginPath();
        ctx.moveTo(a.x,a.y);
        ctx.lineTo(a.x+(b.x-a.x)*distance,a.y+(b.y-a.y)*distance);
        ctx.stroke();
      }
    }
    for (let i=0;i<flock.length;i++) {
      const p=flock[i];
      const lit=echo&&arrival[i]<=n;
      const wing=sin(time*p.speed+p.wing);
      const half=p.size*(.77+abs(wing)*.22);
      ctx.strokeStyle=lit?'#ffde88':'#010827';
      ctx.lineWidth=(lit?1.62:1.38)/max(.68,Math.sqrt(spread));
      ctx.globalAlpha=lit?1:.42+.176*p.size;
      ctx.beginPath();
      ctx.moveTo(p.x-half,p.y+wing*half*.68);
      ctx.quadraticCurveTo(p.x-half*.56,p.y-.4,p.x,p.y+.45);
      ctx.quadraticCurveTo(p.x+half*.53,p.y-.2,p.x+half,p.y+wing*half*.54);
      ctx.stroke();
      // The underside catches the last light as a bird banks toward the sun.
      if (!lit) {
        const rim=sin(p.wing+time*.87+p.x*.035);
        ctx.strokeStyle='#f3dcd0';
        ctx.globalAlpha=(echo?.27:.59)+.23*rim;
        ctx.lineWidth=.79/max(.62,spread);
        ctx.beginPath();
        ctx.moveTo(p.x-half,p.y+wing*half*.68+.65);
        ctx.quadraticCurveTo(p.x-half*.56,p.y+.45,p.x,p.y+1.06);
        ctx.quadraticCurveTo(p.x+half*.53,p.y+.57,p.x+half,p.y+wing*half*.54+.64);
        ctx.stroke();
      }
      if (lit&&arrival[i]===n&&n<run.rounds.length-1) {
        ctx.beginPath();
        ctx.arc(p.x,p.y,2.2,0,PI*2);
        ctx.fillStyle='#fff4cc';
        ctx.fill();
      }
    }
    if (echo) {
      const p=flock[run.start-1];
      ctx.globalAlpha=1;
      ctx.strokeStyle='#ffecba';
      ctx.lineWidth=1.5;
      ctx.beginPath();
      ctx.arc(p.x,p.y,6.8,0,2*PI);
      ctx.stroke();
    }
    ctx.restore();
    const beacon=max(0,cos(time*1.28))**14;
    if (beacon>.02) {
      ctx.globalAlpha=.85*beacon;
      ctx.fillStyle='#ffebbc';
      ctx.beginPath();
      ctx.arc(light.x,light.y,2.6*spread,0,PI*2);
      ctx.fill();
      ctx.globalAlpha=1;
    }
  }
  function size() {
    width=canvas.clientWidth;
    height=canvas.clientHeight;
    if (!width||!height)return;
    mobile=image.currentSrc.includes('harbor-tall');
    const ratio=mobile?864/1824:1.5;
    const w=max(width,height*ratio), h=max(height,width/ratio);
    const top=(height-h)*(mobile?.52:.6);
    ridge=mobile?max(height*.327,top+h*.367):max(height*.33,top+h*.495-min(height*.147,87*width/1280));
    light={x:(width-w)/2+w*(mobile?.918:.901),y:top+h*(mobile?.71:.645)};
    spread=mobile?min(height/582,width/651):min(1.64,height/635,width/552,max(.88,width/1290));
    arc=mobile?width*.052:min(width*.24,max(0,width*.44-217*spread));
    const scale=min(devicePixelRatio||1,2);
    canvas.width=Math.round(width*scale);
    canvas.height=Math.round(height*scale);
    ctx.setTransform(scale,0,0,scale,0,0);
    paint();
  }
  function tick(now) {
    if (now-last>=1000/36) {
      const dt=min(.065,(now-last)/1000);
      last=now;
      time+=dt;
      steer(dt);
      if(echo)round=min(run.rounds.length-1,round+dt*min(14,max(2,run.rounds.length/4.5)));
      paint();
    }
    frame=requestAnimationFrame(tick);
  }
  function sync() {
    cancelAnimationFrame(frame);
    toggle.title=running?'Pause motion':'Play motion';
    toggle.setAttribute('aria-label',toggle.title);
    toggle.querySelector('use').setAttribute('href',running?'#pause':'#play');
    if(running&&visible&&!document.hidden&&!document.querySelector('dialog[open]')) {
      last=performance.now();
      frame=requestAnimationFrame(tick);
    }
  }
  function playSignal(on) {
    echo=on;
    previousRound=-1;
    round=on&&!running?run.rounds.length-1:0;
    legend.hidden=!on;
    signalButton.setAttribute('aria-pressed',String(on));
    signalButton.querySelector('span').textContent=on?'Return to the flock':custom?'Play your signal over Saltglass':'Send a signal through the flock';
    signalButton.querySelector('use').setAttribute('href',on?'#cross':'#replay');
    paint();
  }
  signalButton.onclick=()=>playSignal(!echo);
  document.querySelector('.harbor-replay').addEventListener('click', e=>{
    if (!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey)playSignal(true);
  });
  toggle.onclick=()=>{running=!running;sync();};
  reduced.addEventListener('change',()=>{running=!reduced.matches;sync();});
  document.addEventListener('visibilitychange',sync);
  new MutationObserver(sync).observe(document.querySelector('#viewer'),{attributes:true,attributeFilter:['open']});
  new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;sync();}).observe(canvas);
  new ResizeObserver(size).observe(canvas);
  image.addEventListener('load',size);
  size();
  sync();
  return {
    setStudy(data,hasChoice) {
      run=data;
      custom=hasChoice;
      arrival=Array(run.total).fill(Infinity);
      let count=0;
      totals=run.rounds.map((ids,i)=>{
        ids.forEach(id=>{arrival[id]=i;});
        return count+=ids.length;
      });
      playSignal(false);
    },
  };
}
