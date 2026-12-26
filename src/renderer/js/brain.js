import { understand, runningFiles, relation } from './brain-data.js';
import { cortex } from './cortex.js';

const icons={
  recent:'M4 5H20M4 12H20M4 19H14',
  network:'M9 6A3 3 0 1 1 3 6A3 3 0 1 1 9 6M21 7A3 3 0 1 1 15 7A3 3 0 1 1 21 7M14 18A3 3 0 1 1 8 18A3 3 0 1 1 14 18M7 9L10 15M13 15L17 10M9 6L15 7',
  adjust:'M3 7H8M12 7H21M3 17H13M17 17H21M8 5H12V9H8ZM13 15H17V19H13Z',
  brain:'M12 5C11 1 5 2 5 7C1 8 1 14 4 15C3 20 9 23 12 19C15 23 21 20 20 15C23 14 23 8 19 7C19 2 13 1 12 5V19M5 7Q9 7 8 11M19 7Q15 7 16 11M4 15Q8 13 9 17M20 15Q16 13 15 17',
  stack:'M2 7L12 2L22 7L12 12ZM2 12L12 17L22 12M2 17L12 22L22 17',
  pulse:'M2 12H7L10 3L14 21L17 12H22',time:'M3 5V10H8M3 10A9 9 0 1 1 4 17M12 7V12L16 14',
  search:'M18 10A7.5 7.5 0 1 1 3 10A7.5 7.5 0 1 1 18 10M16 16L22 22',
  file:'M5 2H14L19 7V22H5ZM14 2V8H19M9 13H15M9 17H13',
  chat:'M3 4H21V17H10L3 22ZM7 9H17M7 13H12',
  close:'M6 6L18 18M6 18L18 6',plus:'M4 12H20M12 4V20',minus:'M4 12H20',
  fit:'M8 3H3V8M16 3H21V8M3 16V21H8M21 16V21H16',wide:'M3 4H21V20H3ZM8 4V20M16 4V20',
  pause:'M8 5V19H10V5ZM15 5V19H17V5Z',play:'M7 4L20 12L7 20Z',calendar:'M3 5H21V21H3ZM7 3V7M17 3V7M3 10H21',
  right:'M9 6L15 12L9 18',link:'M9 15L15 9M6 12L4 14A4 4 0 0 0 10 20L13 17M11 7L14 4A4 4 0 0 1 20 10L18 12'
};
const svg=k=>`<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${icons[k]}"/></svg>`;
const escape=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const num=n=>n.toLocaleString('fr-FR');
const many=(n,word)=>num(n)+' '+word+(n>1?'s':'');
const day=t=>new Date(t).toLocaleDateString('fr-FR',{day:'numeric',month:'short'});
const btn=(id,label,k='',cls='')=>`<button class="bc-btn ${cls}" data-action="${id}" title="${escape(label)}">${k?svg(k):''}${cls==='solo'?'':escape(label)}</button>`;
const section=s=>`<div class="bc-section">${s}</div>`;
const card=(title,s)=>`<div class="bc-card"><h3>${escape(title)}</h3>${s}</div>`;
const line=(a,b)=>`<div class="bc-line">${a}${b}</div>`;
const palette=['#e8c274','#94c7b5','#adbccd','#c1997e','#879b8a','#ccb6ab','#dd9255'];
function activity(tasks){
  const count=new Map(),agents=new Map();
  let tokens=0;
  for(const t of tasks){
    const d=new Date(t.at).toDateString(),a=t.agentId||t.agent||'Autre';
    count.set(d,(count.get(d)||0)+1);
    agents.set(a,(agents.get(a)||0)+1);
    tokens+=(t.usage?.input||0)+(t.usage?.output||0);
  }
  const days=Array.from({length:126},(_,i)=>{
    const date=new Date();date.setDate(date.getDate()+i-125);
    return {n:count.get(date.toDateString())||0,date};
  });
  const max=list=>Math.max(1,...list.map(d=>d.n)),recent=days.slice(-14);
  const heat=['#24312f','#304943','#477967','#87bba3','#e8c274'];
  const tile=(i,title='')=>`<i title="${title}" style="background:${heat[i]}"></i>`;
  const stat=(k,label,v)=>`<div class="bc-stat">${svg(k)}${label}<b>${v}</b></div>`;
  return section(line('<h2>Activité IA</h2>','<span class="hot">'+svg('pulse')+'</span>')+
    `<div class="bc-chart"><small>Aujourd’hui</small><div><span class="bc-num">${recent.at(-1).n}</span> demande${recent.at(-1).n>1?'s':''}</div>
    <div class="bc-bars">${recent.map(d=>`<i title="${day(d.date)} · ${d.n}" style="height:${100*d.n/max(recent)}%"></i>`).join('')}</div>
    ${line('<small>'+day(recent[0].date)+'</small>','<small>Aujourd’hui</small>')}</div>`)+
    section(stat('chat','Demandes',num(tasks.length))+stat('calendar','Jours actifs',count.size)+stat('stack','Tokens mesurés',tokens?num(tokens):'—'))+
    section(line('<h3>Rythme de travail</h3>','<small>18 semaines</small>')+
      '<div class="bc-heat">'+days.map(d=>tile(Math.ceil(4*d.n/max(days)),day(d.date)+' · '+d.n)).join('')+'</div><div class="bc-key"><small>Moins</small>'+heat.map((_,i)=>tile(i)).join('')+'<small>Plus</small></div>')+
    section('<h3>Demandes par IA</h3>'+([...agents].sort((a,b)=>b[1]-a[1]).map(([a,n],i)=>{
      const p=100*n/tasks.length;
      return `<div class="bc-agent">${line('<span>'+escape(a[0].toUpperCase()+a.slice(1))+'</span>','<small>'+num(+p.toFixed(1))+' %</small>')}<div class="bc-meter"><i style="width:${p}%;background:${palette[i%6]}"></i></div></div>`;
    }).join('')||'<p>Aucune demande enregistrée</p>'));
}

export function mount(root,data,actions={}){
  const {nodes,links,tasks,memory,context,versions}=data;
  const groups=[...new Set(nodes.map(n=>n.group))];
  const byId=new Map(nodes.map((n,i)=>[n.id,Object.assign(n,{i,groupIndex:groups.indexOf(n.group),color:palette[groups.indexOf(n.group)%palette.length],near:new Set()})]));
  for(const {from,to} of links){
    if(byId.has(from)&&byId.has(to)){byId.get(from).near.add(byId.get(to));byId.get(to).near.add(byId.get(from));}
  }
  nodes.forEach(n=>n.degree=n.near.size);
  const report=understand(nodes,links,memory);
  const tabs=['Cerveau','Contexte','Diagnostic','Historique'];
  const row=n=>`<button class="bc-row" data-action="node-${n.i}">${svg(n.task?'chat':'file')}<span class="bc-trunc"><strong>${escape(n.name)}</strong><small>${escape(n.group)}${n.at?' · '+day(n.at):''}</small></span>${svg('right')}</button>`;
  const list=groups.map((name,i)=>({name,i,size:nodes.filter(n=>n.group===name).length})).sort((a,b)=>b.size-a.size);
  const groupsHTML=list.map(g=>`<button class="bc-row" data-action="filter-${g.i}"><i class="bc-dot" style="--hue:${palette[g.i%palette.length]}"></i><span class="bc-trunc">${escape(g.name)}</span><small>${num(g.size)}</small></button>`).join('');
  const recent=nodes.filter(n=>n.at).sort((a,b)=>b.at-a.at);
  const library=section('<h3>Domaines</h3>'+groupsHTML)+section('<h3>'+(recent.length?'Éléments récents':'Éléments du projet')+'</h3><div class="bc-recent">'+(recent.length?recent:nodes).slice(0,8).map(row).join('')+'</div>');
  root.innerHTML=`<div class="bc">
   <div class="bc-top">
    <div class="bc-group bc-brand"><svg viewBox="0 0 32 34"><path fill="#fce4a7" d="M1 8L16 0L31 8L16 16Z"/><path fill="#ecc263" d="M1 12L16 20L31 12V18L16 26L1 18Z"/><path fill="#cb973a" d="M1 22L16 30L31 22V27L16 34L1 27Z"/></svg>Brique<span class="bc-slash">/</span><span class="bc-project">${escape(data.name)}</span></div>
   <div class="bc-nav">${tabs.map((t,i)=>btn('tab-'+i,t,['brain','stack','pulse','time'][i])).join('')}</div>
    <div class="bc-group"><span class="bc-badge bc-group ${data.demo?'demo':''}"><i class="bc-dot"></i>${data.demo?'Démo':'Projet local'}</span>${btn('activity','Activité','pulse')}${actions.close?btn('close','Fermer','close','solo'):''}</div>
   </div>
   <div class="bc-map">
    <div class="bc-stage">
    <div class="bc-tools">    <div class="bc-search">${svg('search')}<input type="search" aria-label="Rechercher" placeholder="Rechercher dans le projet"><kbd>/</kbd><div class="bc-results" hidden></div></div>
<div class="bc-group">${btn('library','Explorer','adjust')}${btn('wide','Mode immersion','wide','solo')}</div></div>
    <div class="bc-graphic"><canvas aria-label="Réseau du projet. Utilise la recherche pour sélectionner un élément."></canvas><div hidden class="bc-tooltip"></div></div>
    ${!nodes.length?'<div class="bc-empty">Aucune fiche ni demande dans ce projet.</div>':''}
    <div class="bc-bottom">
      <div class="bc-time">${btn('pause','Animation','pause','solo')}<span class="bc-motion"></span>${btn('linked','Points reliés','link')}</div>

      <span class="bc-count" aria-live="polite"></span><div class="bc-zoom">${btn('minus','Réduire','minus','solo')}<small>100 %</small>${btn('plus','Agrandir','plus','solo')}<i></i>${btn('fit','Recentrer','fit','solo')}</div>
    </div>
    </div>
    <div class="bc-panel bc-summary">
      <div class="bc-section"><div class="bc-kicker">Mémoire</div><h2>${escape(data.name)}</h2>
      <div class="bc-totals"><div><div class="bc-num">${num(nodes.length)}</div><small>Nœuds</small></div><div><div class="bc-num">${num(links.length)}</div><small>Connexions</small></div></div></div>
      <div class="bc-learn">${btn('learn','Comprendre le projet','stack')}<div class="bc-running" hidden></div></div>
      <div class="bc-section"><h3>Domaines</h3><div class="bc-segments">${list.map(g=>`<i style="flex:${g.size};background:${palette[g.i]}"></i>`).join('')}</div>${groupsHTML}</div>
      <div class="bc-section"><h3>Récents</h3><div class="bc-recent">${(recent.length?recent:nodes).slice(0,5).map(row).join('')}</div></div>
    </div>
    <div hidden class="bc-panel bc-focus"></div>
   </div><div class="bc-page" hidden><div class="bc-sheet"></div></div></div>`;
  const q=s=>root.querySelector(s),map=q('.bc-map'),side=q('.bc-focus'),search=q('input'),results=q('.bc-results'),sheet=q('.bc-sheet');
  const chart=activity(tasks)+(data.demo?'':'<p class="bc-muted">Activité des demandes chargées, dans la limite des 1 000 dernières.</p>'),graph=cortex(q('canvas'),pick,p=>q('.bc-zoom small').textContent=p+' %');
  let domain='',tab=0,filtered=false;
  function show(n){
    if(tab)page(0);
    domain='';linked=false;q('.bc-count').textContent='';q('[data-action=linked]').setAttribute('aria-pressed','false');
    root.querySelectorAll('.bc-active').forEach(b=>b.classList.remove('bc-active'));
    if(n.i>=2000||filtered)graph.load(n.i>=2000?[n,...nodes]:nodes,links);
    filtered=n.i>=2000;
    graph.zoom(0);pick(n);
  }
  let selected=null;
  function pick(n){
    selected=n;
    side.hidden=!n;
    graph.select(n?.id);
    side.innerHTML=n?section(line('<div class="bc-kicker">'+escape(n.group)+'</div>',btn('back','Fermer la fiche','close','solo'))+
      '<h2>'+escape(n.name)+'</h2><p>'+escape(n.said)+'</p>'+(actions.open&&n.path?btn('open-'+n.i,'Ouvrir le fichier','file','bc-primary'):''))+
      section('<h3>Connexions · '+n.degree+'</h3>'+Array.from(n.near,other=>
        '<div class="bc-edge">'+row(other)+btn('why-'+other.i,'Expliquer')+'</div>').join('')):'';
    side.scrollTop=0;
  }
  function immersion(on){
    map.classList.toggle('bc-zen',on);
    const b=q('[data-action=wide]');
    b.setAttribute('aria-pressed',String(on));
    b.title=on?'Quitter le mode immersion':'Mode immersion';
  }
  function drawer(content,title){
    if(tab)page(0);
    graph.select();
    side.hidden=false;
    side.innerHTML=line('<div class="bc-kicker">'+title+'</div>',btn('back','Fermer','close','solo'))+content;
    side.scrollTop=0;
  }
  function learn(){
    const {areas,tech,files,isolated,duplicates,imports}=report;
    const important=files.filter(n=>n.degree).slice(0,5);
    const warning=issues.length+duplicates.length;
    const parts=areas.map(a=>'<details><summary>'+escape(a.name)+' · '+a.items.length+'</summary>'+
      a.items.slice(0,30).map(row).join('')+(a.items.length>30?'<small>30 premiers fichiers par nombre de liens</small>':'')+'</details>').join('');
    drawer(section('<h2>'+escape(data.name)+'</h2><p>'+many(files.length,'fichier')+' · '+many(imports,'lien')+' de code · '+many(memory.fiches.length,'fiche')+'</p>'+
      '<small>'+escape(tech.join(' · ')||'Technologies non identifiées')+'</small>')+
      section('<h3>Organisation</h3><p>Regroupement par fiche, puis par dossier ou type de fichier. Un fichier partagé peut apparaître plusieurs fois.</p>'+ (parts||'<small>Aucun fichier indexé.</small>'))+
      section('<h3>Fichiers les plus reliés</h3>'+ (important.map(n=>line(row(n),'<small>'+n.degree+'</small>')).join('')||'<p>Aucun lien enregistré.</p>'))+
      section('<h3>À vérifier</h3><p>'+many(isolated.length,'fichier')+' sans lien connu. '+many(issues.length,'fiche')+' à relire. '+many(duplicates.length,'titre')+' en double.</p>'+
        (warning?btn('tab-2','Voir le diagnostic','pulse'):'')+isolated.slice(0,3).map(row).join(''))+
      section('<h3>Recommandation</h3><p>'+(warning?'Vérifie les fiches signalées avant de transmettre le contexte.':isolated.length?'Vérifie si les fichiers isolés méritent une fiche. Un fichier sans lien peut être utile.':important.length?'Commence la revue par '+escape(important[0].path||important[0].name)+', le fichier ayant le plus de liens connus.':'Ajoute une première fiche décrivant le point d’entrée du projet.')+'</p>'+
      btn('tab-3','Voir l’évolution','time')), 'Comprendre le projet');
  }
  let stopped=false,timer;
  async function poll(){
    if(stopped)return;
    const bar=q('.bc-running');
    if(!document.hidden&&!tab){
      try{
        const files=runningFiles(await actions.live());
        if(stopped)return;
        graph.live(files);
        const here=nodes.filter(n=>files.has(n.id));
        bar.hidden=!here.length;
        bar.innerHTML=here.length?'<small>IA actives · '+here.length+' fichier(s) sur la carte</small>'+
          here.slice(0,4).map(n=>row({...n,group:[...files.get(n.id)].join(', ')})).join(''):'';
      }catch{
        if(stopped)return;
        graph.live(new Map());bar.hidden=false;bar.textContent='Activité en direct indisponible';
      }
    }
    timer=setTimeout(poll,3000);
  }
  function animation(){
    const b=q('[data-action=pause]');
    q('.bc-motion').textContent=graph.paused?'En pause':'Impulsions';
    b.title=graph.paused?'Animer':'Suspendre les impulsions';
    b.innerHTML=svg(graph.paused?'play':'pause');
  }
  graph.load(nodes,links);pick(null);animation();
  let linked=false;
  function refresh(){
    const visible=linked?nodes.filter(n=>n.degree>0):nodes;
    const displayed=domain&&visible.length>2000?[...visible.filter(x=>x.group===domain),...visible.filter(x=>x.group!==domain)]:visible;
    filtered=linked||!!domain;
    graph.load(displayed,links,domain);
    graph.zoom(0);pick(null);
    const count=visible.filter(n=>!domain||n.group===domain).length;
    q('.bc-count').textContent=filtered?(domain||'Points reliés')+' · '+num(count):'';
    q('[data-action=linked]').setAttribute('aria-pressed',String(linked));
    root.querySelectorAll('[data-action^=filter]').forEach(x=>x.classList.toggle('bc-active',!!domain&&x.dataset.action==='filter-'+groups.indexOf(domain)));
  }
  search.oninput=search.onfocus=()=>{
    const word=search.value.toLowerCase().trim();
    results.innerHTML=nodes.filter(n=>(n.name+' '+(n.said||'')).toLowerCase().includes(word)).slice(0,25).map(row).join('')||'Aucun résultat';
    results.hidden=false;
  };
  search.onkeydown=e=>{if(e.key==='Enter')results.querySelector('button')?.click();};
  function keys(e){
    if(e.key==='Escape'){
      e.preventDefault();
      if(!results.hidden){results.hidden=true;search.blur();}
      else if(!side.hidden)pick(null);
      else if(map.classList.contains('bc-zen'))immersion(false);
      else actions.close?.();
    }else if(e.key==='/'&&!/INPUT|TEXTAREA/.test(e.target.tagName)){e.preventDefault();search.focus();}
    e.stopPropagation();
  }
  root.addEventListener('keydown',keys);
  let draft=data.summary;
  const issues=memory.fiches.filter(n=>n.soucis?.length);
  const failed=tasks.filter(t=>/err|fail|échec|stopped/i.test(t.status));
  function page(i){
    if(tab===1)draft=q('textarea').value;
    side.hidden=true;tab=i;
    graph.visible(!i);
    map.hidden=!!i;q('.bc-page').hidden=!i;
    q('.bc-page').scrollTop=0;
    root.querySelectorAll('.bc-nav button').forEach((b,j)=>{
      b.classList.toggle('bc-on',j===i);
      b.setAttribute('aria-pressed',String(j===i));
    });
    if(!i)return;
    const options=(items,selected)=>items.map(([v,label])=>`<option value="${escape(v)}" ${selected===v?'selected':''}>${escape(label)}</option>`).join('');
    sheet.innerHTML='<h2>'+tabs[i]+'</h2>';
    if(i===1)sheet.innerHTML+=card('Contexte transmis aux IA',`<p>Guide · ${num(context.guide)} caractères &nbsp; / &nbsp; Index · ${num(context.index)} caractères</p>
    <label>Budget des rappels facultatifs<select>${options([0,240,480,900].map(v=>[v,v?v+' caractères':'Désactivé']),context.budget)}</select></label>${btn('budget','Enregistrer le budget')}`)+
    card('Suggestions de mémoire',memory.idees.map((idea,j)=>!idea?'':`<div><p>${escape(idea)}</p><div class="bc-group">${btn('keep-'+j,'Garder')}${btn('ignore-'+j,'Ignorer')}</div></div>`).join('')||'<p>Aucune suggestion en attente.</p>')+
    card('Passer le relais','<p>Relis le résumé avant de l’envoyer dans une nouvelle conversation.</p><textarea aria-label="Résumé" rows="8">'+escape(draft)+'</textarea><select aria-label="Assistant">'+options(data.agents)+'</select>'+ (data.agents.length?btn('send','Envoyer à l’IA sélectionnée','chat'):'<p>Aucune IA installée.</p>'));
    if(i===2)sheet.innerHTML+=card('Vérification du projet',btn('test',data.demo?'Simuler les tests':'Lancer les tests du projet','pulse')+'<pre></pre>'+btn('review','Préparer une demande de correction'))+
      card('Fiches à vérifier · '+issues.length,issues.map(n=>'<p>'+escape(n.title||n.name)+' — '+escape(n.soucis)+'</p>').join(''))+
      card('Titres de fiches identiques · '+report.duplicates.length,report.duplicates.map(pair=>'<p>'+escape(pair.join(' et '))+'</p>').join(''))+
      card('Demandes interrompues ou en échec · '+failed.length,failed.slice(0,15).map(t=>'<p>'+escape(t.request)+'</p>').join(''));
    if(i===3&&versions.length){
      const buckets=new Map();
      for(const v of versions){
        const date=new Date(v.at).toLocaleDateString('fr-FR',{month:'short',year:'numeric'});
        buckets.set(date,(buckets.get(date)||0)+1);
      }
      const peak=Math.max(...buckets.values());
      sheet.innerHTML+=card('Évolution · versions enregistrées par mois',[...buckets].map(([month,total])=>
        '<div class="bc-agent">'+line('<span>'+escape(month)+'</span>','<small>'+total+'</small>')+
        '<div class="bc-meter"><i style="width:'+100*total/peak+'%"></i></div></div>').join(''));
    }
    if(i===3)sheet.innerHTML+=(actions.history?btn('history','Ouvrir l’historique et les options de restauration','time'):'')+
      (versions.map((v,j)=>card(v.message,'<p>'+escape(new Date(v.at).toLocaleString('fr-FR'))+' · '+escape(v.hash.slice(0,8))+'</p>'+btn('diff-'+j,'Voir les modifications')+'<pre></pre>')).join('')||'<p>Aucune version enregistrée.</p>');
  }
  page(0);
  if(actions.live)poll();
  root.onclick=async e=>{
    const b=e.target.closest('button');
    if(e.target!==search)results.hidden=true;
    if(!b||!b.dataset.action)return;
    const [key,id]=b.dataset.action.split('-'),n=nodes[id];
    if(['keep','ignore','send','budget','test','diff'].includes(key))b.disabled=true;
    try{
      switch(key){
        case 'tab': page(+id);break;
        case 'close': actions.close();break;
        case 'learn':learn();break;
        case 'why':{
          if(!selected?.near.has(n))break;
          const detail=relation(selected,n,links);
          drawer(section('<h2>Pourquoi ce lien ?</h2><p>'+escape(detail)+'</p><small>La proximité visuelle ne crée aucun lien.</small>')+
            section(row(selected)+row(n)+btn('ask-'+n.i,'Préparer une question','chat')),'Connexion');
          break;
        }
        case 'ask':{
          if(!selected?.near.has(n))break;
          const detail=relation(selected,n,links);
          page(1);
          const input=q('textarea');
          input.value+=(input.value?'\n\n':'')+'Explique ce lien en vérifiant les sources du projet. Cite les fichiers concernés et précise ce qui reste incertain. Ne modifie rien.\n'+detail;
          input.focus();input.scrollTop=input.scrollHeight;break;
        }
        case 'activity':drawer(chart,'Statistiques');break;
        case 'library':drawer(library+'<p class="bc-muted">La trame de fond est décorative. La carte affiche jusqu’à 2 000 points et 6 500 liens.</p>','Explorer le projet');break;
        case 'wide':pick(null);immersion(!map.classList.contains('bc-zen'));break;
        case 'pause': graph.toggle();animation();break;
        case 'plus': graph.zoom(1.2);break;
        case 'minus': graph.zoom(1/1.2);break;
        case 'fit': graph.zoom(0);break;
        case 'back': pick(null);break;
        case 'node': show(n);break;
        case 'filter':
          domain=domain===groups[id]?'':groups[id];
          refresh();break;
        case 'linked':linked=!linked;refresh();break;
        case 'open': actions.open(n.path);break;
        case 'history': actions.history();break;
        case 'budget':
          await actions.budget(+sheet.querySelector('select').value);
          context.budget=+sheet.querySelector('select').value;b.textContent='Budget enregistré';break;
        case 'keep':case 'ignore':
          await actions[key](memory.idees[id]);memory.idees[id]=null;
          if(memory.idees.some(Boolean))b.parentElement.parentElement.remove();
          else b.parentElement.parentElement.innerHTML='<p>Aucune suggestion en attente.</p>';break;
        case 'send':
          if(!q('textarea').value.trim())throw Error('Résumé vide');
          await actions.send(q('textarea').value,q('textarea + select').value);b.textContent='Envoi simulé';break;
        case 'review':{
          const output=b.previousElementSibling.textContent;
          page(1);
          q('textarea').value='Vérifie les problèmes signalés et propose une correction ciblée.\n'+
            issues.map(n=>n.name+' · '+n.soucis.join(', ')).join('\n')+'\n'+output.slice(-3000);
          q('textarea').focus();break;
        }
        case 'test':case 'diff':
          b.nextElementSibling.textContent='Chargement…';
          b.nextElementSibling.textContent=await actions[key](versions[id]?.hash);break;
      }
    }catch(error){b.title=error.message;b.textContent=error.message;}
    finally{b.disabled=false;}
  };
  return ()=>{stopped=true;clearTimeout(timer);graph.destroy();root.onclick=null;root.removeEventListener('keydown',keys);root.replaceChildren();};
}
