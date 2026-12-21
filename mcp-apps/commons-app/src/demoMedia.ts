/**
 * Pictures for the standalone demo, drawn rather than shipped: a night landscape made of exactly
 * 169 marks, a harmonic figure at rest, and the same figure alive as a small HTML piece.
 */

function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const asImage = (svg: string): string => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
const n = (value: number): string => value.toFixed(1);

/** One moon, seven ranges and 161 strokes of light on the water: 169 marks. */
export function landscapePlate(): string {
  const W = 1600;
  const H = 1000;
  const SHORE = 690;
  const MOON = 1090;
  const rand = seeded(169);
  const defs: string[] = [];
  const marks: string[] = [`<circle cx="${MOON}" cy="250" r="44" fill="url(#moon)"/>`];

  for (let i = 0; i < 7; i += 1) {
    const near = i / 6;
    const base = 486 + i * 30;
    const height = 52 + near * 40;
    const waves = Array.from({ length: 9 }, (_, k) => ({
      f: (1.1 + near * 1.5) * 1.83 ** k,
      p: rand() * Math.PI * 2,
      a: 0.55 ** k,
    }));
    let crest = "";
    let top = SHORE;
    for (let x = 0; x <= W; x += 4) {
      const u = (x / W) * Math.PI * 2;
      // Folding each wave keeps the crests sharp and the valleys soft, the way weather leaves them.
      const rise = waves.reduce((sum, w) => sum + (1 - Math.abs(Math.sin((u * w.f) / 2 + w.p)) * 1.6) * w.a, 0);
      const y = Math.min(SHORE - 4, base - rise * height);
      top = Math.min(top, y);
      crest += `${x ? "L" : "M"}${x} ${n(y)}`;
    }
    // Every range is darkest at its crest and dissolves into the mist standing in front of the next.
    const dark = Math.round(98 - near * 90);
    const mist = Math.round(166 - near * 128);
    defs.push(
      `<linearGradient id="r${i}" gradientUnits="userSpaceOnUse" x1="0" y1="${n(top)}" x2="0" y2="${n(Math.min(SHORE, top + 215))}"><stop stop-color="rgb(${dark},${dark},${dark + 1})"/><stop offset="1" stop-color="rgb(${mist},${mist},${mist + 1})"/></linearGradient>`,
    );
    marks.push(`<path d="${crest}V${SHORE}H0Z" fill="url(#r${i})"/>`);
  }

  for (let i = 0; i < 161; i += 1) {
    const depth = (i / 160) ** 1.35;
    const y = SHORE + 5 + depth * (H - SHORE - 14);
    const spread = 14 + depth * 128;
    const off = (rand() + rand() + rand() - 1.5) * spread;
    const half = (6 + rand() * 30) * (0.5 + depth * 1.5);
    const lift = 0.5 + depth * 1.5;
    const glow = Math.max(0.1, (1 - Math.abs(off) / (spread * 1.3)) * (0.95 - depth * 0.5));
    // Each stroke is a sliver that swells in the middle, like light lying on a small wave.
    marks.push(
      `<path d="M${n(MOON + off - half)} ${n(y)}q${n(half)} ${n(-lift)} ${n(half * 2)} 0q${n(-half)} ${n(lift)} ${n(-half * 2)} 0z" fill="#fff" fill-opacity="${glow.toFixed(2)}"/>`,
    );
  }

  return asImage(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><defs>` +
      `<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#050506"/><stop offset=".3" stop-color="#19191b"/><stop offset=".55" stop-color="#4b4b4e"/><stop offset=".72" stop-color="#8e8e91"/><stop offset="1" stop-color="#b4b4b7"/></linearGradient>` +
      `<linearGradient id="sea" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#2e2e31"/><stop offset=".3" stop-color="#151517"/><stop offset="1" stop-color="#050506"/></linearGradient>` +
      `<radialGradient id="halo" gradientUnits="userSpaceOnUse" cx="${MOON}" cy="250" r="520"><stop stop-color="#fff" stop-opacity=".26"/><stop offset=".3" stop-color="#fff" stop-opacity=".1"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>` +
      `<radialGradient id="moon" cx=".42" cy=".38"><stop stop-color="#fff"/><stop offset="1" stop-color="#dcdcdf"/></radialGradient>` +
      `<filter id="grain" x="0" y="0" width="1" height="1"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" seed="4"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  .5 0 0 0 -.2"/></filter>` +
      `${defs.join("")}</defs>` +
      `<rect width="${W}" height="${SHORE + 1}" fill="url(#sky)"/><rect width="${W}" height="${SHORE}" fill="url(#halo)"/>` +
      `<rect y="${SHORE}" width="${W}" height="${H - SHORE}" fill="url(#sea)"/>${marks.join("")}` +
      `<rect width="${W}" height="${H}" filter="url(#grain)" opacity=".22"/></svg>`,
  );
}

/** The interactive piece at rest: the same rings its first frame draws. */
export function harmonicPlate(): string {
  let rings = "";
  for (let i = 1; i <= 34; i += 1) {
    let d = "";
    for (let k = 0; k <= 200; k += 1) {
      const a = (k / 200) * Math.PI * 2;
      const r = i * 11.4 * (1 + 0.17 * Math.sin(5 * a + i * 0.13) + 0.08 * Math.sin(8 * a - i * 0.21));
      d += `${k ? "L" : "M"}${n(800 + r * Math.cos(a))} ${n(500 + r * Math.sin(a))}`;
    }
    rings += `<path d="${d}Z" stroke-opacity="${(0.16 + 0.6 * Math.sin((i / 34) * Math.PI)).toFixed(2)}"/>`;
  }
  return asImage(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" width="1600" height="1000"><rect width="1600" height="1000" fill="#050506"/><g fill="none" stroke="#fff" stroke-width="1.5">${rings}</g></svg>`,
  );
}

/** A complete, self-contained page, as a mind would publish it. It only ever runs in the sealed frame. */
export const HARMONIC_HTML = `<!doctype html><html><head><title>Standing wave, five and eight</title>
<style>html,body{margin:0;height:100%;background:#050506;overflow:hidden}canvas{display:block;width:100%;height:100%;touch-action:none}</style></head>
<body><canvas></canvas><script>
const c=document.querySelector("canvas"),g=c.getContext("2d"),calm=matchMedia("(prefers-reduced-motion: reduce)").matches;
let w,h,t=0,x=.5,y=.5,tx=.5,ty=.5,last=0;
function size(){const d=Math.min(devicePixelRatio||1,2);w=innerWidth;h=innerHeight;c.width=w*d;c.height=h*d;g.setTransform(d,0,0,d,0,0);if(calm)draw()}
function draw(){
  g.fillStyle="#050506";g.fillRect(0,0,w,h);g.strokeStyle="#fff";g.lineWidth=1;
  const s=Math.min(w/1600,h/1000)*11.4,a=.06+y*.22,b=.02+x*.12;
  for(let i=1;i<=34;i++){
    g.globalAlpha=.16+.6*Math.sin(i/34*Math.PI);g.beginPath();
    for(let k=0;k<=200;k++){
      const q=k/200*Math.PI*2,r=i*s*(1+a*Math.sin(5*q+i*.13+t)+b*Math.sin(8*q-i*.21-t*1.6));
      g.lineTo(w/2+r*Math.cos(q+t*.08),h/2+r*Math.sin(q+t*.08));
    }
    g.stroke();
  }
}
function tick(now){const dt=Math.min(.05,(now-last)/1000);last=now;t+=dt*.7;const e=1-Math.exp(-dt*4);x+=(tx-x)*e;y+=(ty-y)*e;draw();requestAnimationFrame(tick)}
addEventListener("resize",size);
addEventListener("pointermove",e=>{tx=e.clientX/w;ty=e.clientY/h;if(calm){x=tx;y=ty;draw()}});
size();if(!calm)requestAnimationFrame(tick);
</script></body></html>`;
