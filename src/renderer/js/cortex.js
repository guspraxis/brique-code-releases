import { positions } from './brain-data.js';
// Sagittal projection. The faint mesh is a backdrop, the selectable nodes are project data.
const outline = 'M59 314 Q40 266 71 228 Q65 194 108 171 Q117 128 177 114 Q201 76 251 78 Q284 41 342 52 Q378 26 425 45 Q474 22 525 54 Q583 39 624 79 Q679 72 713 122 Q767 130 779 177 Q827 192 824 237 Q866 268 841 315 Q869 357 833 391 Q839 433 788 439 Q765 468 718 450 Q694 429 648 433 Q606 418 563 452 Q523 462 492 490 Q464 519 417 508 Q388 535 339 509 Q288 517 279 471 Q254 451 282 415 Q246 393 215 412 Q176 432 132 401 Q78 403 77 363 Q42 349 59 314Z';
const cerebellum = 'M556 481 Q618 411 718 459 Q765 471 748 515 Q737 554 678 568 Q620 590 582 549 Q549 534 556 481Z';
const stem = 'M464 501 Q498 483 540 464 Q550 509 558 534 Q570 573 617 632 L583 640 Q546 603 521 557 Q483 546 464 501Z';
const folds = [
'M61 309 Q133 267 153 312 T276 338 Q325 343 343 314',
'M284 416 Q344 368 413 356 T493 326 Q545 280 643 326 T748 319',
'M279 466 Q324 408 438 397 T588 360',
'M335 508 Q363 450 437 445 T622 390',
'M394 41 C364 139 478 158 420 224 Q393 260 423 305',
'M493 40 C455 127 570 143 492 208 Q456 233 491 276',
'M279 66 Q259 124 330 149 T364 247',
'M107 171 C185 212 164 116 245 182 S299 251 241 274 Q190 289 204 328',
'M66 242 Q125 203 161 253',
'M205 403 Q230 372 176 359 T112 384',
'M621 79 Q586 145 635 180 T609 251 Q580 290 534 261',
'M714 120 Q677 159 699 205 T676 274',
'M826 239 Q743 216 749 269 T837 302',
'M829 390 Q751 347 730 394 T653 405',
'M589 547 Q655 499 744 505'
];
export function random(seed=37) {
  return () => {seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
}
const distance=(a,b)=>(a.x-b.x)**2+(a.y-b.y)**2;
function layout() {
  const rand=random(), c=document.createElement('canvas').getContext('2d');
  const points=[],shell=new Path2D([outline,cerebellum,stem].join(' ')),cuts=new Path2D(folds.join(' '));
  c.lineWidth=10;
  while(points.length<3400) {
    const x=42+rand()*820,y=22+rand()*620;
    if(!c.isPointInPath(shell,x,y)|| (c.isPointInStroke(cuts,x,y)&&rand()<.88)) continue;
    const heat=Math.exp(-((x-444)**2/41000+(y-314)**2/21000));
    points.push({x,y,heat,size:.3+rand()**4*1.35});
  }
  const lines=[];
  const bins=new Map();
  for(const a of points) {
    const i=Math.floor(a.x/36),j=Math.floor(a.y/36),k=i+j*100;
    const near=[];
    for(const n of [-101,-100,-99,-1,0,1,99,100,101]) for(const b of bins.get(k+n)||[]) if(distance(a,b)<1350)near.push(b);
    near.sort((u,v)=>distance(u,a)-distance(v,a));
    for(const b of near.slice(0,4))lines.push([a,b]);
    if(!bins.has(k)) bins.set(k,[]);
    bins.get(k).push(a);
  }
  return {points,lines,shell,cuts};
}
function glow(ctx,x,y,r,color) {
  const g=ctx.createRadialGradient(x,y,0,x,y,r);
  g.addColorStop(0,color);g.addColorStop(1,'transparent');
  ctx.fillStyle=g;ctx.fillRect(x-r,y-r,2*r,2*r);
}
function dot(c,x,y,r,color) {
  c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fillStyle=color;c.fill();
}
function stroke(c,a,b) {c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);}
export function cortex(canvas,onPick,onZoom) {
  const ctx=canvas.getContext('2d'),base=document.createElement('canvas'),c=base.getContext('2d');
  const {points,lines,shell,cuts}=layout();
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let visible=true,w=1,h=1,z=1,scale=1,dx=0,dy=0,drag,hover,focus,filter='',nodes=[],edges=[],paths=[],clock=0,prev=0,raf,paused=reduced.matches;
  const rand=random(123);
  const surface=points.slice().sort((a,b)=>a.y-b.y);
  const shimmers=points.filter(()=>rand()<.1);
  function paint() {
    c.setTransform(base.width/900,0,0,base.height/680,0,0);
    c.clearRect(0,0,900,680);
    glow(c,438,310,280,'#348a7950');
    glow(c,450,304,137,'#cfaa4854');
    c.save();c.clip(shell);
    c.beginPath();
    for(const [a,b] of lines)stroke(c,a,b);
    c.strokeStyle='#a4dace36';c.lineWidth=.67;c.stroke();
    c.strokeStyle='#98c8bc33';c.lineWidth=1;c.stroke(cuts);
    c.restore();
    for(const p of points)dot(c,p.x,p.y,p.size,p.heat>.5?'#eed692b8':'#bbe5db72');
    c.setLineDash([1,5]);c.lineWidth=1.6;c.strokeStyle='#a0cec27a';c.stroke(shell);c.setLineDash([]);
    for(const type of [false,true]) {
      c.beginPath();
      for(const [a,b] of edges)if((a.heat+b.heat>.85)===type)stroke(c,a,b);
      c.lineWidth=type?.8:.65;c.strokeStyle=type?'#e9cd8c30':'#a9d7c51c';c.stroke();
    }
    for(const n of nodes){
      const active=!filter || n.group===filter;
      if(!active)c.globalAlpha=.12;
      if(n.r>3)glow(c,n.x,n.y,n.r*4,n.heat>.4?'#ffc05e82':'#95dfc94d');
      dot(c,n.x,n.y,n.r,n.heat>.35?(n.r>3?'#ffca62':'#f2da96'):n.r>4?'#f7fff5':'#cce7dd');
      c.globalAlpha=1;
    }
  }
  let locations=new Map(),active=new Map();
  function load(data,links,domain='') {
    filter=domain;
    const randomPos=random(321);
    if(!locations.size)locations=positions(data,surface,random(321));
    const extra=data.slice(0,2000).filter(n=>!locations.has(n.id));
    if(extra.length){
      const taken=new Set(locations.values());
      const available=surface.filter(p=>!taken.has(p));
      if(extra.length>available.length)locations=positions(data,surface,random(321));
      else for(const [id,p] of positions(extra,available,random(17)))locations.set(id,p);
    }
    nodes=data.slice(0,2000).map(d=>{
      const p=locations.get(d.id);
      return {...p,...d,r:.68+randomPos()**4*3.65+Math.min(3,Math.sqrt(d.degree)*.48)};
    });
    const map=new Map(nodes.map(n=>[n.id,n]));
    edges=links.map(e=>[map.get(e.from),map.get(e.to)]).filter(([a,b])=>a&&b&&(!domain||a.group===domain||b.group===domain)).slice(0,6500);
    paths=edges.filter(([a,b])=>distance(a,b)>2500).slice(0,22);
    hover=focus=null;paint();draw();
  }
  function resize(){
    w=canvas.clientWidth;h=canvas.clientHeight;
    if(!w||!h)return;
    const d=Math.min(devicePixelRatio,2);
    canvas.width=w*d;canvas.height=h*d;
    base.width=1800;base.height=1360;
    ctx.setTransform(d,0,0,d,0,0);
    scale=Math.min(w/847,h/643);
    paint();draw();
  }
  function draw(){
    ctx.clearRect(0,0,w,h);ctx.save();
    ctx.translate(w/2+dx,h/2+dy);ctx.scale(scale*z,scale*z);ctx.translate(-450,-337);
    ctx.drawImage(base,0,0,900,680);
    for(let i=0;i<shimmers.length;i++){
      const n=shimmers[i];ctx.globalAlpha=(1+Math.sin(i*927+clock*.002))*.33;
      dot(ctx,n.x,n.y,n.size+1,'#fff6df');
    }
    ctx.globalAlpha=1;
    ctx.globalCompositeOperation='lighter';
    for(let i=0;i<paths.length;i++){
      const [a,b]=paths[i],t=(clock*(.00019+(i%6)*.000025)+i*.38196)%1;
      const x=a.x+(b.x-a.x)*t,y=a.y+(b.y-a.y)*t;
      ctx.globalAlpha=Math.sin(t*Math.PI);
      ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x-(b.x-a.x)*.065,y-(b.y-a.y)*.065);
      ctx.strokeStyle='#eed693b0';ctx.lineWidth=1.2;ctx.stroke();
      glow(ctx,x,y,9,'#ffdb87a0');dot(ctx,x,y,1.55,'#ffe196');
    }
    ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
    for(const item of nodes)if(active.has(item.id)&&(!filter||filter===item.group)){
      ctx.beginPath();ctx.arc(item.x,item.y,10+Math.sin(clock*.005)*2,0,Math.PI*2);
      ctx.strokeStyle='#7dffcf';ctx.lineWidth=2;ctx.stroke();
      dot(ctx,item.x,item.y,4,'#aaffda');
    }
    const n=hover||focus;
    if(n){
      ctx.beginPath();
      for(const [a,b] of edges)if(a===n||b===n)stroke(ctx,a,b);
      ctx.strokeStyle='#ffda8fbc';ctx.lineWidth=1.2;ctx.stroke();
      ctx.beginPath();ctx.arc(n.x,n.y,13+Math.sin(clock*.004)*2,0,Math.PI*2);ctx.strokeStyle='#ffcf71';ctx.stroke();
      glow(ctx,n.x,n.y,35,'#eab959cd');dot(ctx,n.x,n.y,6,'#fff2dc');
    }
    ctx.restore();
    const tag=canvas.parentElement.querySelector('.bc-tooltip');
    tag.hidden=!n;
    if(n){
      tag.textContent=n.name+(active.has(n.id)?' · '+[...active.get(n.id)].join(', '):'');
      tag.style.left=Math.max(86,Math.min(w-86,(n.x-450)*scale*z+w/2+dx))+'px';
      tag.style.top=Math.max(32,(n.y-337)*scale*z+h/2+dy-23)+'px';
    }
  }
  function frame(t){
    if(visible&&w&&h&&!paused&&!document.hidden&&t-prev>=32){clock+=Math.min(60,t-prev);prev=t;draw();}
    if(!paused)raf=requestAnimationFrame(frame);
  }
  function zoom(factor) {
    if(!factor){z=1;dx=dy=0;}else z=Math.min(3.2,Math.max(.7,z*factor));
    onZoom(Math.round(z*100));draw();
  }
  function hit(e){
    const box=canvas.getBoundingClientRect();
    const point={x:(e.clientX-box.left-w/2-dx)/(scale*z)+450,y:(e.clientY-box.top-h/2-dy)/(scale*z)+337};
    let best=(14/(scale*z))**2,found=null;
    for(const n of nodes)if(!filter||n.group===filter){
      const d=distance(point,n);if(d<best){best=d;found=n;}
    }
    return found;
  }
  canvas.onpointermove=e=>{
    if(drag){dx=drag.dx+e.clientX-drag.x;dy=drag.dy+e.clientY-drag.y;hover=null;}
    else hover=hit(e);
    canvas.style.cursor=drag?'grabbing':hover?'pointer':'grab';draw();
  };
  canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,dx,dy};};
  canvas.onpointerup=e=>{
    if(drag&&Math.hypot(drag.x-e.clientX,drag.y-e.clientY)<5){focus=hit(e);onPick(focus);}
    drag=null;draw();
  };
  canvas.onpointercancel=()=>{drag=null;};
  canvas.onpointerleave=()=>{hover=null;draw();};
  canvas.onwheel=e=>{e.preventDefault();zoom(e.deltaY<0?1.12:1/1.12);};
  const observer=new ResizeObserver(resize);observer.observe(canvas);resize();frame(0);
  return {load,zoom,live(files){active=files;draw();},visible(value){visible=value;},select(id){focus=nodes.find(n=>n.id===id);hover=null;draw();},
    get paused(){return paused;},toggle(){paused=!paused;draw();cancelAnimationFrame(raf);if(!paused)raf=requestAnimationFrame(frame);},
    destroy(){paused=true;cancelAnimationFrame(raf);observer.disconnect();}};
}
