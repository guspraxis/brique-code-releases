import { mount } from './brain.js';
import { projectGraph } from './brain-data.js';
import { state, update, onGameLeft } from './store.js';
import { openInFiles } from './files.js';
import { askAgent } from './agents.js';
import { toast } from './ui.js';

const unsent=new Map(); // project id -> a text that did not go to an AI

export async function openIntelligence() {
  const project=state.project,api=window.brique;
  if(!project||api.web||document.querySelector('.bc-dialog'))return;
  const pid=project.id,dialog=document.createElement('dialog');
  dialog.className='bc-dialog';
  dialog.setAttribute('aria-label','Cerveau du projet');
  dialog.textContent='Lecture de la mémoire du projet…';
  document.body.append(dialog);
  let dispose;
  const stop=onGameLeft(pid,close);
  function close(){
    if(!dialog.isConnected)return;
    stop();dispose?.();dialog.close();dialog.remove();
  }
  dialog.oncancel=close;
  dialog.showModal();
  try{
    const m=api.memoire;
    const [graph,tasks,memory,context,summary,history]=await Promise.all([
      api.graph.read(pid),api.history.list(pid,1000),m.read(pid),m.context(pid),m.resume(pid),
      api.versions.list(pid).catch(()=>({versions:[]}))
    ]);
    if(!dialog.isConnected)return;
    const agents=state.catalog.filter(a=>a.installed).map(a=>[a.id,a.name]);
    dispose=mount(dialog,{
      ...projectGraph(graph,tasks),name:project.name,tasks,agents,summary:unsent.get(pid)||summary,
      memory:{...memory,idees:[...memory.idees]},context:{...context},versions:history.versions||[]
    },{
      live:api.graph.live?()=>api.graph.live(pid):null,
      close,open(path){close();openInFiles(path);},
      history(){close();update({tab:'history'});},
      budget:n=>m.budget(pid,n),keep:t=>m.rule(pid,t),ignore:t=>m.ignore(pid,t),
      async send(text,agentId){
        close();
        unsent.set(pid,text);
        if(await askAgent(text,{fresh:true,agentId,copie:true}))unsent.delete(pid);
        else toast('Ton texte est gardé dans Cerveau › Contexte.');
      },
      async test(){
        const r=await api.espaces.test(pid);
        return [r.command,!r.ran?'Tests non exécutés':r.ok?'Tests réussis':'Échec des tests',r.output].filter(Boolean).join('\n');
      },
      async diff(hash){return (await api.versions.changes(pid,hash)).patch||'Aucune différence textuelle.';}
    });
    dialog.querySelector('button').focus();
  }catch(error){close();toast(error.message,'error');}
}
