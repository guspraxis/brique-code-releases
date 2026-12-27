// Snapshot only. Never infer a dependency from proximity on the canvas.
function group(node) {
  if(node.type==='fiche')return 'Mémoire';
  if(/(^|\/)(__tests__|tests?|spec)\/|\.(test|spec)\./i.test(node.id))return 'Tests';
  if(/\.(css|scss|html|vue|jsx|tsx|svelte)$/i.test(node.id))return 'Interface';
  if(/\.(md|txt|rst)$/i.test(node.id))return 'Documentation';
  if(/\.(json|toml|ini|ya?ml)$/i.test(node.id))return 'Configuration';
  return 'Code';
}
export function projectGraph(graph,tasks) {
  const files=graph.nodes.map(n=>({...n,path:n.id,group:group(n),said:n.said||n.id}));
  const known=new Set(files.map(n=>n.id));
  const links=graph.links.filter(e=>known.has(e.from)&&known.has(e.to));
  const requests=tasks.map((t,i)=>{
    const id='task:'+i;
    for(const to of new Set((t.fichiers||[]).map(f=>f.replaceAll('\\','/')))){
      if(known.has(to))links.push({from:id,to});
    }
    return {id,group:'Demandes',task:true,at:t.at,name:t.request||'Demande',said:[t.agent,t.fait].filter(Boolean).join(' · ')};
  });
  return {nodes:[...requests,...files],links};
}

const cleanPath = s => s.replaceAll('\\','/').replace(/^\.\//,'');
function moduleName(n) {
  const parts=cleanPath(n.path||'').split('/');
  parts.pop();
  while(parts.length>1 && /^(src|app|lib|features|modules|packages)$/i.test(parts[0]))parts.shift();
  return parts[0]||n.group;
}

// Prefer a documented feature to a folder. A shared file can belong to multiple notes.
export function understand(nodes,links,memory) {
  const notes=new Map(),titles=new Map(),duplicates=[];
  for(const f of memory.fiches){
    const title=f.title||f.name;
    const key=title.trim().toLowerCase().replace(/\s+/g,' ');
    if(key&&titles.has(key))duplicates.push([titles.get(key),f.name]);
    else titles.set(key,f.name);
    for(const path of f.fichiers||[]){
      const id=cleanPath(path);
      if(!notes.has(id))notes.set(id,new Set());
      notes.get(id).add(title);
    }
  }
  const modules=new Map(),tech=new Set();
  const formats={js:'JavaScript',mjs:'JavaScript',cjs:'JavaScript',jsx:'JSX',ts:'TypeScript',tsx:'TSX',py:'Python',rs:'Rust',go:'Go',vue:'Vue',css:'CSS',html:'HTML',cs:'C#',java:'Java',php:'PHP',swift:'Swift',rb:'Ruby',svelte:'Svelte'};
  for(const n of nodes){
    if(n.task)continue;
    const names=notes.get(cleanPath(n.path||''))||[n.type==='fiche'?n.name:moduleName(n)];
    n.area=[...names][0];
    if(n.type==='fiche')continue;
    const ext=n.path?.split('.').pop().toLowerCase();
    if(Object.hasOwn(formats,ext))tech.add(formats[ext]);
    for(const name of names){
      if(!modules.has(name))modules.set(name,[]);
      modules.get(name).push(n);
    }
  }
  for(const n of nodes)if(n.task)n.area=[...n.near].find(x=>x.area)?.area||n.group;
  const rank=(a,b)=>b.degree-a.degree||String(a.id).localeCompare(String(b.id));
  const files=nodes.filter(n=>!n.task&&n.type!=='fiche').sort(rank);
  const areas=[...modules].map(([name,items])=>({name,items:items.sort(rank)})).sort((a,b)=>b.items.length-a.items.length);
  return {areas,tech:[...tech].sort(),files,duplicates,isolated:files.filter(n=>!n.degree),imports:links.filter(e=>e.type==='code').length};
}

// Place the most connected files first: each one near its neighbours and its part of the project, on a free point of
// the surface. No link is drawn that is not known.
export function positions(data,surface,rand){
  const pool=surface.slice(),placed=new Map(),centers=new Map();
  const ordered=data.slice(0,2000).sort((a,b)=>b.degree-a.degree||String(a.id).localeCompare(String(b.id)));
  const spread=.16+Math.min(.34,ordered.length/2500);
  const far=(a,b)=>(a.x-b.x)**2+(a.y-b.y)**2+(a.z-b.z)**2;
  // The parts stand as far from each other as they can.
  const anchor=()=>{
    const taken=[...centers.values()];
    if(!taken.length)return pool[Math.floor(rand()*pool.length)];
    let best=null,room=-1;
    for(let i=0;i<90;i++){
      const p=pool[Math.floor(rand()*pool.length)],d=Math.min(...taken.map(c=>far(c,p)));
      if(d>room){room=d;best=p;}
    }
    return best;
  };
  for(const n of ordered){
    const key=n.area||n.group;
    if(!centers.has(key))centers.set(key,anchor());
    const center=centers.get(key),near=[...n.near].map(o=>placed.get(o.id)).filter(Boolean);
    const weight=near.length ? .25 : 0;
    const wish={};
    for(const k of ['x','y','z']){
      const mean=near.reduce((sum,p)=>sum+p[k],0)/Math.max(1,near.length);
      wish[k]=center[k]*(1-weight)+mean*weight+(rand()-.5)*2*spread;
    }
    let best=Infinity,index=0;
    for(let i=0;i<150;i++){
      const j=Math.floor(rand()*pool.length),d=far(wish,pool[j]);
      if(d<best){best=d;index=j;}
    }
    placed.set(n.id,pool[index]);
    pool[index]=pool[pool.length-1];pool.pop();
  }
  return placed;
}

export function runningFiles(agents){
  const files=new Map();
  for(const a of agents)if(a.busy)for(const path of a.files||[]){
    const id=cleanPath(path);
    if(!files.has(id))files.set(id,new Set());
    files.get(id).add(a.tag||a.name);
  }
  return files;
}

export function relation(a,b,links){
  const edge=links.find(e=>(e.from===a.id&&e.to===b.id)||(e.to===a.id&&e.from===b.id));
  if(!edge)return '';
  const [from,to]=edge.from===a.id?[a,b]:[b,a];
  const verb=from.task?'a concerné':edge.type==='code'?'utilise':from.type==='fiche'?'référence':'est lié à';
  return [from.path||from.name,verb,to.path||to.name].join(' ');
}
