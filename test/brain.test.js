const test = require('node:test');
const assert = require('node:assert/strict');

test('Cerveau · données en lecture seule et chemins Windows normalisés', async () => {
  const { projectGraph } = await import('../src/renderer/js/brain-data.js');
  const file=Object.freeze({id:'src/app.js',name:'app.js',type:'fichier'});
  const graph={nodes:[file,{type:'fiche',id:'memoire-ia/app.md'}],links:[{from:'memoire-ia/app.md',to:file.id}]};
  const {nodes,links}=projectGraph(graph,[{request:'Navigation',fichiers:['src\\app.js',file.id,'absent']}]);
  assert.deepEqual(nodes.map(n=>n.group),['Demandes','Code','Mémoire']);
  assert.deepEqual(links,[...graph.links,{from:nodes[0].id,to:file.id}]);
  assert.equal(graph.links.length,1);
});
test('Cerveau · projet vide ou historique sans fichier',async()=>{
  const { projectGraph } = await import('../src/renderer/js/brain-data.js');
  const empty={nodes:[],links:[]};
  assert.deepEqual(projectGraph(empty,[]),empty);
  assert.equal(projectGraph(empty,[{request:'Analyse'}]).links.length,0);
});

test('0.35 · la fiche prime sur le dossier et les titres identiques sont signalés',async()=>{
  const { understand }=await import('../src/renderer/js/brain-data.js');
  const files=['src/orders/a.ts','src/billing/view.css'].map(path=>({id:path,path,degree:0,group:'Code'}));
  const result=understand(files,[],{fiches:[
    {name:'achat',title:'Panier',fichiers:['src\\orders\\a.ts']},
    {name:'autre',title:' PANIER ',fichiers:[]}
  ]});
  assert.deepEqual(result.duplicates,[['achat','autre']]);
  assert.deepEqual(result.tech,['CSS','TypeScript']);
  assert.deepEqual(files.map(n=>n.area),['Panier','billing']);
  assert.equal(result.isolated.length,2);
});
test('0.35 · seuls les fichiers déclarés par une IA occupée sont marqués',async()=>{
  const { runningFiles }=await import('../src/renderer/js/brain-data.js');
  const live=runningFiles([{tag:'A',busy:true,files:['./a\\b.js'],part:['src']},
    {tag:'B',busy:false,files:['c']},{tag:'C',busy:true,files:['a/b.js']}]);
  assert.equal(live.size,1);
  assert.deepEqual([...live.get('a/b.js')],['A','C']);
});
test('0.35 · une explication conserve le sens du lien sans inventer de relation',async()=>{
  const {relation}=await import('../src/renderer/js/brain-data.js');
  const a={id:1,path:'app.js'},b={id:2,path:'lib.js'};
  assert.equal(relation(b,a,[{from:1,to:2,type:'code'}]),'app.js utilise lib.js');
  assert.equal(relation(a,b,[]),'');
});
test('0.35 · placement déterministe, sensible aux liens, sans collision',async()=>{
  const {positions}=await import('../src/renderer/js/brain-data.js');
  const points=Array.from({length:3400},(_,i)=>({x:i%80/40-1,y:Math.floor(i/80)/21-1,z:i%7/7}));
  const nodes=Array.from({length:2100},(_,id)=>({id,degree:2100-id,area:id%5,near:new Set()}));
  function run(){
    let seed=42;
    return positions(nodes,points,()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296));
  }
  const result=run();
  assert.equal(new Set(result.values()).size,2000);
  assert.deepEqual(result,run());
  for(const n of nodes.slice(1,100))n.near.add(nodes[0]);
  assert.notDeepEqual(result,run());
});

test('Cerveau · la forme : des points, les sillons, et de la place dessus des deux côtés', async () => {
  const { brainShape } = await import('../src/renderer/js/brain-shape.js');
  const { points, normals, folds, surface } = brainShape();
  const count = points.length / 3;
  assert.equal(normals.length, points.length);
  assert.equal(folds.length, count);
  assert.ok([...points, ...normals].every(Number.isFinite));
  assert.ok(count > 25000 && count < 60000, String(count));
  assert.ok(folds.filter((f) => f === 2).length > 4000, 'the furrows');
  assert.ok(surface.length > 3000);
  assert.ok(surface.every((p) => Math.abs(Math.hypot(p.nx, p.ny, p.nz) - 1) < 1e-6 && Math.hypot(p.x, p.y, p.z) < 2));
  assert.ok(surface.some((p) => p.z > 0.2) && surface.some((p) => p.z < -0.2));
  assert.equal(brainShape().points, points);
});
