// A motion study of “each one watching seven”, after Opus 5.5's sketchbook,
// page 1, 22 September 2026. The two spines, curls and population sizes are
// from the drawing. Birds now fly along the sheet as a turn moves through it.
// This is distinct from both the 240-point experiment and the Saltglass flock.
const { sin, cos, exp, hypot, min, max, floor } = Math;
const steps = 512;
const main = {
  keys: [[560,300,820],[820,250,760],[1120,330,700],[1180,470,720],
    [1000,560,760],[860,660,740],[780,790,720],[745,922,700]],
  twist: [.2,3], count: 40000, seed: 542777609,
  width: u => 3 + 150 * bell(u,.3,.22) + 50 * bell(u,.6,.1) + 28 * bell(u,.8,.1),
};
const far = {
  keys: [[196,468,1700],[238,446,1660],[262,470,1640],[300,452,1620],[352,470,1600]],
  twist: [2,4.5], count: 520, seed: 365598334,
  width: u => 3 + 30 * bell(u,.3,.16) + 8 * bell(u,.75,.15),
};
function stream(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const bell = (u,m,w) => exp(-(((u-m)/w)**2));
function spine(keys,u) {
  const f = min(keys.length - 1 - 1e-9,u * (keys.length - 1));
  const i = floor(f), a = keys[max(0,i-1)], b = keys[i], c = keys[i+1], d = keys[min(keys.length-1,i+2)];
  const t = f - i;
  const [x,y,z] = b.map((v,k) => v + .5*t*(c[k]-a[k] + t*(2*a[k]-5*v+4*c[k]-d[k] + t*(3*(v-c[k])+d[k]-a[k]))));
  return [(x-900)*z/1300,(930-y)*z/1300,z];
}

function volume(spec) {
  const late = spec === far;
  const random = stream(spec.seed);
  const { count, keys, width, twist } = spec;
  const path = [], span = [], integral = [0];
  // Travel in units of cumulative density, so the thin end doesn't bunch up.
  for (let i=0; i<=steps; i++) {
    const u = i / steps;
    const p = spine(keys,u);
    span.push(width(u));
    if (i) integral.push(integral[i-1]+span[i]*hypot(...p.map((v,k)=>v-path[i-1][k])));
    path.push(p);
  }
  const sample = new Float32Array(8193);
  for (let i=0, j=1; i<sample.length; i++) {
    const mass = i / sample.length * integral[steps];
    while (mass > integral[j]) j++;
    sample[i] = j - 1 + (mass-integral[j-1])/(integral[j]-integral[j-1]);
  }
  const birds = new Float32Array(count * 7);
  for (let i=0; i<birds.length; i+=7) {
    const mass = random(), u = sample[floor(mass*8192)] / steps;
    let v = random()*2-1;
    if (Math.abs(v) > .85 && random() < (Math.abs(v)-.85)/.15) v *= .9;
    const n = random()+random()+random()-1.5;
    const edge = random() < .017 ? 3.7 : 1;
    birds[i] = mass;
    birds[i+1] = sin(1.5*v) / 1.5;
    birds[i+2] = (1 - cos(1.5*v)) / 1.5;
    birds[i+3] = n*edge;
    birds[i+4] = .006 + .0026*random();
    birds[i+5] = random()*6.283;
    birds[i+6] = (.56+random()*.83) * (1+.35*bell(u-.1*v,.37,.035));
  }

  // Each sample holds the local frame: position, two axes normal to
  // the tangent, half-width. Project only after banking in three dimensions.
  const frames = new Float32Array((steps+1)*10);
  const sun = new Float32Array(steps + 1);
  function bank(time) {
    for (let i=0; i<=steps; i++) {
      const u=i/steps, k=i*10, p=path[i], r=span[i];
      const phase = time*.46 - u*7.1;
      const swing=sin(time*.24);
      frames[k]   = p[0] + swing*((.14*r+6)*sin(phase) + r*.075*cos(time*.78-u*12));
      frames[k+1] = p[1] + swing*r*(.18*sin(phase*.8+1.4) + .085*sin(time*.8-u*13));
      frames[k+2] = p[2] + swing*r*.098*cos(phase+2);
      frames[k+9] = r*(1+.065*swing*sin(phase*2));
    }
    for (let i=0; i<=steps; i++) {
      const u=i/steps, k=i*10, a=max(0,k-10), b=min(steps*10,k+10);
      let x=frames[b]-frames[a], y=frames[b+1]-frames[a+1], z=frames[b+2]-frames[a+2];
      const scale=1/hypot(x,y,z);
      x*=scale; y*=scale; z*=scale;
      const h = hypot(x,z), nx = -z/h, nz = x/h;
      const bx = -y*nz, by = h, bz = y*nx;
      const tilt=twist[0]+twist[1]*u+.5*sin(u*5)+sin(time*.275)*(.36*sin(time*.44-u*8)+.104*sin(time*.94-u*16));
      const s=sin(tilt), c=cos(tilt);
      frames[k+3]=nx*c+bx*s; frames[k+4]=by*s; frames[k+5]=nz*c+bz*s;
      frames[k+6]=bx*c-nx*s; frames[k+7]=by*c; frames[k+8]=bz*c-nz*s;
      // A low sun catches the exposed wing on the outward side of a turn.
      // The bank propagates along the sheet, well below wingbeat frequency.
      const incidence=sin(tilt*2.1-u*18+time*.74+2.75);
      sun[i]=.12+.67*max(0,incidence)**2;
    }
  }

  return function fly(t, {width, height, ox, oy, sx, sy, weight, pixels}) {
    bank(t);
    const f=frames;
    for (let i=0; i<birds.length; i+=7) {
      const s=birds[i]+t*birds[i+4];
      const lookup=(s-floor(s))*8192;
      const idx=floor(lookup);
      const frame=sample[idx]+(lookup-idx)*(sample[idx+1]-sample[idx]);
      const j=floor(frame), q=frame-j, k=j*10;
      const r=f[k+9]+q*(f[k+19]-f[k+9]);
      const phase=birds[i+5], wing=sin(phase+t*(14+phase*.7));
      const d=r*birds[i+1]+1.3*sin(phase+t*.81);
      const e=r*birds[i+2]+birds[i+3]*(3.9+.071*r)+1.6*cos(phase*7+t*1.16);
      const X=f[k]+d*f[k+3]+e*f[k+6], Y=f[k+1]+d*f[k+4]+e*f[k+7], Z=f[k+2]+d*f[k+5]+e*f[k+8];
      const z=Z+q*(f[k+12]+d*f[k+15]+e*f[k+18]-Z);
      const x=ox+sx*(900+1300*(X+q*(f[k+10]+d*f[k+13]+e*f[k+16]-X))/z);
      const y=oy+sy*(930-1300*(Y+q*(f[k+11]+d*f[k+14]+e*f[k+17]-Y))/z);
      if (x<4 || y<4 || x>=width-5 || y>=height-5) continue;
      // Accumulate subpixel coverage. Two separate wing tips turn in and
      // out of view. This keeps the grain intact even on a small phone.
      const span=min(3.3,weight*birds[i+6]*740/z);
      const ink=min(.92,span*(late?.95:.68));
      dab(pixels,width,x,y,ink);
      if (span>.56) {
        const w=span*(.66+.2*cos(phase*9+t*.63)), rise=span*(wing*.38+.12);
        dab(pixels,width,x+w,y+rise,ink*.78);
        dab(pixels,width,x-w,y+rise,ink*.78);
        if (span>1.7) {
          dab(pixels,width,x+w*.51,y+rise*.58,ink*.83);
          dab(pixels,width,x-w*.51,y+rise*.58,ink*.83);
        }
        if (!late && birds[i+3]>.41) {
          const edge=min(1,(birds[i+3]-.41)*2.1);
          const light=sun[j]*edge*(.81+.19*wing)*ink;
          if (light>.025) {
            rim(pixels,width,x+w,y+rise+span*.34,light);
            if (span>1.2) rim(pixels,width,x+w*.5,y+rise*.55+span*.37,light*.76);
          }
        }
      }
    }
  };
}

// Composite the sunlit edge in straight RGBA so even the smallest tips
// stay smooth at fractional coordinates, including on a dark background.
function rim(data,width,x,y,p) {
  const a=floor(x), b=floor(y), fx=x-a, fy=y-b;
  const pos=(a+b*width)*4, next=pos+width*4;
  tint(data,pos,(1-fx)*(1-fy)*p);
  tint(data,pos+4,fx*(1-fy)*p);
  tint(data,next,(1-fx)*fy*p);
  tint(data,next+4,fx*fy*p);
}

function tint(data,i,p) {
  if (p<.002) return;
  const alpha=data[i+3]*(1-p)+255*p, mix=255*p/alpha;
  data[i]+=(255-data[i])*mix;
  data[i+1]+=(209-data[i+1])*mix;
  data[i+2]+=(168-data[i+2])*mix;
  data[i+3]=alpha;
}

function dab(data,width,x,y,p) {
  const a=floor(x), b=floor(y), fx=x-a, fy=y-b;
  const pos=(a+b*width)*4+3, next=pos+width*4;
  data[pos]+=(255-data[pos])*(1-fx)*(1-fy)*p;
  data[pos+4]+=(255-data[pos+4])*fx*(1-fy)*p;
  data[next]+=(255-data[next])*(1-fx)*fy*p;
  data[next+4]+=(255-data[next+4])*fx*fy*p;
}

// The ship, clock and lighthouse occupy different places in each painting.
// Positions are measured in source pixels. Keep every reflection on the
// water even if the browser changes the picture source during a rotation.
const shores = {
  'reed-bed.webp': {
    light:[1383,815], reflections:[[1383,878,69], [456,871,54], [505,871,56], [991,895,36]],
  },
  'reed-bed-square.webp': {
    light:[1132,1084], reflections:[[1132,1132,47], [370,1125,38], [408,1125,42], [795,1144,31]],
  },
  'reed-bed-tall.webp': {
    light:[866,1367], reflections:[[866,1444,102], [320,1440,78], [377,1440,69], [626,1466,73]],
  },
};

function inlet(hero) {
  const image=hero.querySelector('.inlet-view img');
  const canvas=hero.querySelector('#waterline'), ctx=canvas.getContext('2d');
  if (!ctx) return {};
  const random=stream(6303);
  const crests=Array.from({length:40},()=>({
    v:random(), offset:random()+random()-1, span:1.7+random()*6,
    phase:random()*Math.PI*2, rate:1.1+random()*1.4,
  }));
  let shore, top, width, height;
  function fit() {
    shore=shores[image.currentSrc.split('/').pop()];
    if (!shore || !image.naturalWidth || !canvas.clientWidth) { shore=null; return; }
    width=image.naturalWidth;
    height=image.naturalHeight;
    const plate=image.getBoundingClientRect(), water=canvas.getBoundingClientRect();
    const ratio=min(devicePixelRatio,2);
    canvas.width=Math.round(water.width*ratio);
    canvas.height=Math.round(water.height*ratio);
    top=height*(water.top-plate.top)/plate.height;
    const scaleY=canvas.height/(height-top);
    ctx.setTransform(canvas.width/width,0,0,scaleY,0,-top*scaleY);
  }
  function paint(time) {
    if (!shore) return;
    ctx.clearRect(0,top,width,height-top);
    // The lantern turns once every 4.91 seconds, just as it does in the
    // closing scene. Its light runs down the column as the beam passes.
    const beam=max(0,cos(time*1.28))**14;
    const [x,y]=shore.light;
    if (beam>.01) {
      ctx.globalAlpha=beam*.93;
      ctx.fillStyle='#fff3cc';
      ctx.beginPath();
      ctx.arc(x,y,3.2,0,2*Math.PI);
      ctx.fill();
      ctx.globalAlpha=beam*.69;
      ctx.fillRect(x-13,y-.45,26,.9);
    }
    ctx.fillStyle='#ffdc98';
    for (let i=0; i<shore.reflections.length; i++) {
      const [cx,cy,length]=shore.reflections[i];
      for (const {v,offset,span,phase,rate} of crests) {
        const angle=phase+time*rate+i*1.83;
        const flash=max(0,cos(angle))**4;
        if (flash<.045) continue;
        const drift=sin(time*1.45-v*14+i);
        const reach=span*(.68+v)*(.62+.38*flash);
        const left=cx+(offset*13+drift*3)*(1+v)-reach*.5;
        const crest=cy+v*length+1.35*sin(angle);
        ctx.globalAlpha=flash*(1-v*.55)*(i===0?.47+.47*beam:.52);
        ctx.fillRect(left,crest,reach,1.05+.68*v);
      }
    }
  }
  return { fit,paint };
}

// Reframe the actual birds when the words go away. The flight clock,
// individual positions and lit wings continue across the change of view.
function camera(normal, wide, amount) {
  if (!amount) return normal;
  if (amount===1) return wide;
  const t=amount*amount*(3-2*amount);
  const view={...normal};
  for (const k of ['sx','sy','ox','oy','weight']) view[k]+=(wide[k]-normal[k])*t;
  return view;
}

export function murmuration(hero, button, reduced) {
  const sky=hero.querySelector('.sky'), canvas=sky.querySelector('#turning');
  const ctx=canvas.getContext('2d');
  if (!ctx) return;
  const water=inlet(hero);
  const viewer=document.querySelector('#viewer');
  const invitation=hero.querySelector('.invitation');
  const watch=hero.querySelector('#skywatch'), expand=hero.querySelector('#watch-sky');
  const controls=[button,watch.querySelector('#sky-motion')];
  let flock, stragglers, surface, nearView, farView, wideNear, wideFar, sizeKey;
  let running=!reduced.matches, visible=false, raf, last, time=0, zoom=0;
  // Aim for a fluid turn where possible. On slow frames ease down to
  // 30 Hz, leaving the browser time to scroll and handle input.
  let cost=0, interval=1000/64;
  function paint() {
    if (!surface) return;
    surface.fill(0x00140a04);
    flock(time,camera(nearView,wideNear,zoom));
    stragglers(time,camera(farView,wideFar,zoom));
    ctx.putImageData(nearView.image,0,0);
    water.paint?.(time);
    // The eased camera has covered 97% of its return here. Release the
    // links only once both flocks are clear, even after a dropped frame.
    if (invitation.inert && zoom<=.1) invitation.inert=false;
  }
  function fit() {
    if (!visible && !watch.open) return;
    const w=sky.clientWidth, h=sky.clientHeight;
    const hz=canvas.parentElement.clientHeight;
    if (!w || !h || !hz) return;
    const tall=getComputedStyle(hero).getPropertyValue('--stack').trim()==='1';
    const copyBottom=invitation.getBoundingClientRect().bottom-hero.getBoundingClientRect().top;
    const top=tall ? copyBottom + 12 : h*.09;
    const key=[w,h,hz,top,copyBottom,devicePixelRatio].join(',');
    if (key===sizeKey) return;
    sizeKey=key;
    flock ??= volume(main);
    stragglers ??= volume(far);
    const scale=min(2.15,max(1.38,devicePixelRatio),Math.sqrt(2400000/(w*hz)));
    const width=canvas.width=Math.round(w*scale), height=canvas.height=Math.round(hz*scale);
    const image=ctx.createImageData(width,height);
    surface=new Uint32Array(image.data.buffer);
    const frame={image,width,height,pixels:image.data};
    function projection(wide) {
      const sh=wide ? min(hz-h*.027,1.32*w) : max(1,hz-top);
      const sx=min((wide?.697:tall?.674:.427)*w,sh*(wide?1.14:1.32))/918;
      const sy=sh/1110;
      const weight=max(.54,min(1.65,1.27*Math.sqrt(sx*sy)))*scale;
      const near={...frame,weight,sx:sx*scale,sy:sy*scale,
        ox:((wide?.53:tall?.55:.714)*w-sx*950)*scale, oy:height-sh*.852*scale};
      // On a short screen, let the smaller flock cross the space between
      // the last word and the curl, clear of both the title and the links.
      const short=!tall && copyBottom+max(30,sh*.065)>top+sh*.82;
      const cx=wide ? max(.11,.414-sx*430/w) : tall ? .132 : short ? .536 : .336;
      const shortBand=w<630 ? .645 : .51;
      const farBand=wide ? .38 : tall ? .405 : short ? shortBand : .556;
      const far={...frame,weight,sx:w*scale*.00057,sy:sy*scale*.64,
        ox:(cx-.00057*276)*width, oy:height-(1-farBand)*sh*scale};
      return [near,far];
    }
    [nearView,farView]=projection(false);
    [wideNear,wideFar]=projection(true);
    water.fit?.();
    paint();
    hero.classList.add('drawn');
    button.hidden=expand.hidden=false;
  }
  function tick(now) {
    if (now-last>=interval) {
      const dt=min((now-last)*.001,.07);
      time+=dt;
      zoom=watch.open ? min(1,zoom+dt/.82) : max(0,zoom-dt/.66);
      last=now;
      const then=performance.now();
      paint();
      cost=cost*.92+(performance.now()-then)*.08;
      if (cost>9) interval=1000/32;
      else if (cost<6) interval=1000/64;
    }
    raf=requestAnimationFrame(tick);
  }
  function sync() {
    cancelAnimationFrame(raf);
    for (const control of controls) {
      control.title=running?'Pause the murmuration':'Play the murmuration';
      control.setAttribute('aria-label',control.title);
      control.querySelector('use').setAttribute('href',running?'#pause':'#play');
    }
    const active=running && (visible || watch.open) && !document.hidden && !viewer.open;
    if ((!active || reduced.matches) && zoom!==Number(watch.open)) {
      zoom=Number(watch.open);
      paint();
    }
    if (active) {
      last=performance.now();
      raf=requestAnimationFrame(tick);
    }
  }
  for (const control of controls) control.onclick=()=>{running=!running;sync();};
  expand.onclick=()=>{
    watch.prepend(sky);
    watch.showModal();
    fit();
    sync();
  };
  function closeSky() {
    hero.prepend(sky);
    watch.close();
    invitation.inert=zoom>.1 && running && !reduced.matches;
    fit();
    sync();
  }
  watch.querySelector('#close-sky').onclick=closeSky;
  watch.addEventListener('cancel',e=>{e.preventDefault();closeSky();});
  window.addEventListener('hashchange',()=>{if (watch.open) closeSky();});
  reduced.addEventListener('change',()=>{running=!reduced.matches;sync();});
  document.addEventListener('visibilitychange',sync);
  new MutationObserver(sync).observe(viewer,{attributes:true,attributeFilter:['open']});
  new IntersectionObserver(([e])=>{visible=e.isIntersecting;fit();sync();}).observe(hero);
  const observer=new ResizeObserver(fit);
  observer.observe(sky);
  observer.observe(canvas.parentElement);
  observer.observe(invitation);
  sky.querySelector('.inlet-view img').addEventListener('load',()=>{
    water.fit?.();
    water.paint?.(time);
  });
  sync();
}
