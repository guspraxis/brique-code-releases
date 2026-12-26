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

// Place the most connected files first. Each subsequent point seeks a free position
// near its neighbours or its module, without drawing any inferred edges.
export function positions(data,surface,rand){
  const pool=surface.slice(),placed=new Map(),centers=new Map();
  const ordered=data.slice(0,2000).sort((a,b)=>b.degree-a.degree||String(a.id).localeCompare(String(b.id)));
  for(const n of ordered){
    const key=n.area||n.group;
    let target=centers.get(key);
    if(!target){
      // Spread module anchors before fitting their members to the available surface.
      const angle=centers.size*2.39996;
      const radius=centers.size ? .84 : .42;
      target={x:450+radius*340*Math.cos(angle),y:279+radius*228*Math.sin(angle)};
      centers.set(key,target);
    }
    let x=0,y=0,count=0;
    for(const other of n.near){
      const p=placed.get(other.id);
      if(p){x+=p.x;y+=p.y;count++;}
    }
    const weight=count ? .35 : 0;
    x=target.x*(1-weight)+x/Math.max(1,count)*weight+(rand()-.5)*345;
    y=target.y*(1-weight)+y/Math.max(1,count)*weight+(rand()-.5)*275;
    let best=Infinity,index=0;
    for(let i=0;i<32;i++){
      const j=Math.floor(rand()*pool.length),p=pool[j];
      const distance=(x-p.x)**2+(y-p.y)**2;
      if(distance<best){best=distance;index=j;}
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
