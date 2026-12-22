// A plate for Nora's recorded recall. Position and connections come from
// What Lights Up. The enlarged cells borrow its anatomical drawing language.
// Branches and grains are illustrative. They are not additional memories.
import trace from './nora.js';

const {sin,cos,hypot,PI,abs,min,max} = Math;
const [request,lesson] = trace.focus;
const dot = (a,b) => a.reduce((t,x,i)=>t+x*b[i],0);
const unit = a => a.map(v=>v/hypot(...a));
const diff = (a,b) => a.slice(0,3).map((p,i)=>p-b[i]);
const [start,end] = trace.focus.map(id=>trace.points[id]);
const axis = unit(diff(end,start));
const up = unit([-axis[2],0,axis[0]]);
const center = start.slice(0,3).map((v,i)=>(v+end[i])*.5);

function stream(seed) {
  return () => {
    seed = (Math.imul(1664525,seed)+1013904223)>>>0;
    return seed / 4294967296;
  };
}

// Look straight at the two memories that form the link. Compress distant
// points to give this tiny pair a legible share of the field of view.
function project(w,h) {
  const scale = min(w/940,h/690);
  return trace.points.map((p,id)=>{
    const d=diff(p,center);
    const near=trace.focus.includes(id);
    const u=dot(d,axis), v=dot(d,up), f=1/(near ? 1.32+hypot(u,v) : 2.7+.45*hypot(u,v)+.143*hypot(...d));
    const x=(.96*u-.28*v)*f;
    const y=(.28*u+.96*v)*f;
    const k=p[6] ? .78 : 1;
    return {id,x:w*(.5+x*.5),y:h*(.56+y*.313),
      r:(near ? 36*scale : 5.5+7*p[3])*k*(.7+.5*p[4]),near,
      stable:p[5], access:p[3], strength:p[4], lesson:p[6]};
  });
}

function segment(ctx,x,y,x1,y1,width,alpha) {
  ctx.globalAlpha=alpha;
  ctx.lineWidth=width;
  ctx.beginPath();
  ctx.moveTo(x,y);
  ctx.lineTo(x1,y1);
  ctx.stroke();
}
function grain(ctx,x,y,size,alpha) {
  ctx.globalAlpha=alpha;
  ctx.fillRect(x-size*.5,y-size*.5,size,size);
}

function neuron(ctx,node) {
  const {id,r,stable,strength,lesson}=node;
  const random=stream(id*241+732);
  const scale=r/34;
  const branches=lesson ? 5 : 7;
  const orientation=lesson ? -.38 : -2.64;
  ctx.save();
  ctx.translate(node.x,node.y);
  ctx.lineCap='round';
  ctx.strokeStyle=ctx.fillStyle='#fff9e9';
  // The branching arbour. Short spines and tiny gaps let the light through.
  function branch(x,y,a,len,w,depth) {
    const count=Math.ceil(12+len*.24);
    const bend=(random()-.5)*.66;
    for(let i=0;i<count;i++) {
      const t=i/count;
      a+=bend/count+(random()-.5)*.26;
      const nx=x+len*cos(a)/count, ny=y+len*sin(a)/count;
      const width=w*(1-t*.3)*(.75+random()*.58);
      segment(ctx,x,y,nx,ny,max(.36,width),(.38+depth*.1)*(.54+.45*random()));
      if (random()<.4) {
        const side=(random()-.5)*scale*9;
        const sx=x+side*sin(a),sy=y-side*cos(a);
        segment(ctx,x,y,sx,sy,.4,.43);
        grain(ctx,sx,sy,.62+scale*random(),.42+.45*random());
      }
      if (random()<.26) grain(ctx,x,y,max(.8,width*1.52),.85);
      x=nx; y=ny;
    }
    if (!depth) return;
    for(const sign of [-1,1]) branch(x,y,a+sign*(.12+random()*.58),len*(.52+.23*random()),w*.62,depth-1);
  }
  for(let i=0;i<branches;i++) {
    const a=orientation+2*PI*i/branches+(random()-.5)*.61;
    const apical=!i && !lesson;
    const reach=(apical?3.6:1.5+random()*1.45)*r;
    branch(cos(a)*r*.78,sin(a)*r*.78,a,reach,(apical?2.55:1.65)*scale,apical?3:2);
  }
  // A stippled, transparent cell. A stored lesson is rounder and smaller.
  const n=Math.floor(3000*max(.68,scale));
  for(let i=0;i<n;i++){
    const a=i*2.39996323+(random()-.5)*.03;
    const z=2*(i+.5)/n-1;
    const apex=lesson?0:.34*max(0,cos(a-orientation))**4;
    const radius=r*Math.sqrt(1-z*z)*(1+apex+.09*sin(a*3+2)*cos(a-.5)+.04*(random()-.5));
    grain(ctx,cos(a)*radius,sin(a)*radius, (.6+random()*.85)*scale,(.19+.67*(1-abs(z)))*(.5+.5*random()));
  }
  for(let i=0;i<360*strength;i++){
    const a=random()*PI*2,d=r*random()**.45;
    grain(ctx,cos(a)*d,sin(a)*d,(.38+random())*scale,.56);
  }
  for(let i=0;i<490;i++){
    const a=random()*PI*2,d=r*(.23+.12*stable)*Math.sqrt(random());
    grain(ctx,cos(a)*d,sin(a)*d,(.75+random()*.82)*scale,.36+.5*random());
  }
  ctx.restore();
}

function fibre(ctx,a,b,w,index,power=1,progress=1) {
  const dx=b.x-a.x,dy=b.y-a.y;
  const random=stream(index*771+86);
  const ink=index===trace.through;
  const bow=ink?.16:(.16+random()*.19)*(index%2?-1:1);
  const x=(a.x+b.x)*.5-dy*bow, y=(a.y+b.y)*.5+dx*bow;
  const at=t=>[a.x*(1-t)**2+2*t*(1-t)*x+b.x*t*t,a.y*(1-t)**2+2*t*(1-t)*y+b.y*t*t];
  ctx.save();
  ctx.strokeStyle=ctx.fillStyle='#fbf8e7';
  const low=ink ? a.r/hypot(dx,dy)*.97 : 0;
  const high=ink ? 1-b.r/hypot(dx,dy) : 1;
  const last=low+progress*(high-low);
  const [sx,sy]=at(low);
  ctx.lineWidth=ink ? 1.25 : .5+w*.9;
  ctx.beginPath();
  ctx.moveTo(sx,sy);
  for(let i=1;i<=40;i++)ctx.lineTo(...at(low+(last-low)*i/40));
  ctx.globalAlpha=power*.7;
  ctx.stroke();
  for(let i=0;i<=72;i++) {
    const t=low+(high-low)*i/72;
    if (t>last) break;
    const [px,py]=at(t);
    grain(ctx,px+(random()-.5)*2,py+(random()-.5)*2,(ink?1.2:.6)+random(),power*(.42+.54*random()));
  }
  if(ink && progress<1){
    const [px,py]=at(last);
    ctx.globalAlpha=1;
    ctx.beginPath(); ctx.arc(px,py,3.3,0,2*PI); ctx.fill();
  }
  ctx.restore();
}

function plate(canvas) {
  const w=canvas.clientWidth,h=canvas.clientHeight;
  const ratio=min(2,devicePixelRatio,Math.sqrt(2700000/(w*h)));
  canvas.width=Math.round(w*ratio);
  canvas.height=Math.round(h*ratio);
  const ctx=canvas.getContext('2d');
  const nodes=project(w,h);
  const layers=[];
  function layer(draw,box=[0,0,w,h]){
    const sheet=document.createElement('canvas');
    sheet.width=Math.ceil(box[2]*ratio); sheet.height=Math.ceil(box[3]*ratio);
    const c=sheet.getContext('2d');
    c.scale(ratio,ratio);
    c.translate(-box[0],-box[1]);
    draw(c);
    layers.push((alpha)=>{
      if(alpha<=0) return;
      ctx.globalAlpha=alpha;
      ctx.drawImage(sheet,box[0],box[1],sheet.width/ratio,sheet.height/ratio);
    });
  }
  function distant(c,id,alpha) {
    const node=nodes[id];
    const {x,y,r}=node;
    const random=stream(id+1984);
    c.strokeStyle=c.fillStyle='#cfdef4';
    for(let j=0;j<6;j++){
      const a=random()*PI*2, d=r*(3.4+3.5*random());
      const dx=d*cos(a),dy=d*sin(a);
      segment(c,x,y,x+dx,y+dy,.55,alpha*.28);
      segment(c,x+dx,y+dy,x+1.35*dx-.21*dy,y+1.35*dy+.21*dx,.5,alpha*.26);
    }
    for(let k=0;k<340;k++){
      const a=k*2.39996,d=r*(k<80?.31:1)*Math.sqrt(1-(random()*2-1)**2);
      grain(c,x+cos(a)*d,y+sin(a)*d,.95,alpha*.7);
    }
  }
  layer(c=>{
    trace.links.slice(0,trace.fresh).forEach(([a,b,w],i)=>{
      if(i!==trace.through)fibre(c,nodes[a],nodes[b],w,i,.078);
    });
    for(const n of nodes)if(!n.near)distant(c,n.id,.26+.12*n.access);
  });
  for(const id of trace.focus){
    const n=nodes[id],len=n.r*10;
    layer(c=>neuron(c,n),[n.x-len,n.y-len,len*2,len*2]);
  }
  return (index,t)=>{
    ctx.setTransform(ratio,0,0,ratio,0,0);
    ctx.clearRect(0,0,w,h);
    layers[0](.57);
    if(index>0)for(const id of trace.returned) if(!nodes[id].near)distant(ctx,id,t*.67);
    if(index===2 && t>.65) {
      trace.links.slice(trace.fresh).forEach(([a,b,w],i)=>fibre(ctx,nodes[a],nodes[b],w,i+trace.fresh,(t-.65)*.49));
    }
    layers[1](index===0?.88:index===1?.62+.38*t:1-.47*t);
    layers[2](index===0?.7:index===1?.68-.42*t:.26+.74*min(1,max(0,t-.45)*2));
    fibre(ctx,nodes[request],nodes[lesson],.9,trace.through,index===0?.53:.3);
    if(index===2)fibre(ctx,nodes[request],nodes[lesson],.9,trace.through,1,min(1,t*1.46));
  };
}

export function recall(reduced) {
  const canvas=document.querySelector('#connections');
  const controls=[...document.querySelectorAll('[data-recall]')];
  const lines=[...document.querySelectorAll('[data-turn]')];
  const notes=[
    'Nora asks a question. Her agent has 58 memories to draw on.',
    'Four memories match. One records an edit Nora asked her agent to leave alone.',
    'A link brings back a fifth memory. It explains why Nora wanted the dialogue left alone.',
  ];
  let step=0,render,frame,near=false;
  function choose(index,animate=true) {
    step=index;
    controls.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===step)));
    lines.forEach((line,i)=>{line.hidden=i!==step;});
    document.querySelector('#explanation').textContent=notes[step];
    cancelAnimationFrame(frame);
    if(!render)return;
    if(!animate||reduced.matches||!near) {render(step,1);return;}
    const start=performance.now();
    function tick(now) {
      const t=min(1,(now-start)/820);
      render(step,1-(1-t)**2);
      if(t<1)frame=requestAnimationFrame(tick);
    }
    frame=requestAnimationFrame(tick);
  }
  controls.forEach((b,index)=>{
    b.onclick=()=>choose(index);
    b.onkeydown=e=>{
      if(!['ArrowRight','ArrowLeft'].includes(e.key)) return;
      e.preventDefault();
      const next=(index+(e.key==='ArrowRight'?1:2))%3;
      controls[next].focus();
      choose(next);
    };
  });
  choose(0,false);
  if(!canvas.getContext('2d'))return;
  function fit(){
    if(!near||!canvas.clientWidth||!canvas.clientHeight)return;
    render=plate(canvas);
    choose(step,false);
  }
  new IntersectionObserver(([entry])=>{
    near=entry.isIntersecting;
    if(near)fit();
    else {cancelAnimationFrame(frame);render=null;canvas.width=0;}
  },{rootMargin:'200px'}).observe(canvas);
  new ResizeObserver(fit).observe(canvas);
  reduced.addEventListener('change',()=>choose(step,false));
}
