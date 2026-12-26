// « Versions » (../versions.js): the history of a project's code in Historique.
const { tagOf } = require('../app-helpers');
const fs = require('fs');
const path = require('path');
const projects = require('../projects');
const { portRequest } = require('../versions');
const { byId } = require('../agents');
const relecture = require('../relecture');

function register(ctx) {
  const { handle } = ctx;
  const game = (projectId) => {
    const p = projects.get(projectId || ctx.currentProjectId);
    if (!p) throw new Error('Projet introuvable.');
    return p;
  };
  const versions = () => {
    if (!ctx.versions) throw new Error('Les versions ne sont pas prêtes.');
    return ctx.versions;
  };
  const changed = (projectId) => ctx.send('versions:changed', { projectId });
  // The agents read the mode in .brique/versions.json (guide: during a correctif, only the fix).
  // A fix to carry into the newest work (« aReporter ») stays in the file until an agent does it, even with no agent
  // open when the correctif ended: the next one finds it.
  const tellAgents = (project, state, aReporter = undefined) => {
    try {
      const file = path.join(project.dir, '.brique', 'versions.json');
      let pending = null;
      try { pending = JSON.parse(fs.readFileSync(file, 'utf8')).aReporter || null; } catch { /* none */ }
      if (aReporter !== undefined) pending = aReporter;
      const text = state.mode === 'correctif'
        ? { mode: 'correctif', version: state.n, explication: `La personne corrige la version publiée ${state.n} : ne fais que la correction demandée, rien de nouveau. Les nouveautés reviendront quand elle cliquera « Terminer le correctif ».` }
        : { mode: 'normal' };
      if (pending) text.aReporter = pending;
      fs.writeFileSync(file, JSON.stringify(text, null, 2));
    } catch { /* the folder is going */ }
  };

  handle('versions:list', async (projectId) => versions().list(game(projectId)));
  handle('versions:changes', async (projectId, hash) => versions().changes(game(projectId), hash));
  handle('versions:save', async (projectId, name) => {
    const done = await versions().save(game(projectId), String(name || '').trim() || 'Version enregistrée à la main');
    changed(projectId);
    return done;
  });
  handle('versions:restore', async (projectId, hash, label, scope = 'code') => {
    const project = game(projectId);
    if (ctx.agentSessions(project.id).some((s) => s.status === 'busy' || ctx.assemblage?.busy.has(s.id))) throw new Error('Attends la fin du travail des IA avant de restaurer.');
    const done = await versions().restore(project, hash, label, scope);
    if (scope !== 'code') {
      require('../memoire').refresh(project, ctx.equipe.board(project.id).agents);
      for (const s of ctx.agentSessions(project.id)) ctx.equipe.prevenir(project.id, tagOf(s.meta), 'La mémoire du projet a été restaurée. Relis memoire-ia/index.md et vérifie tes références.');
    }
    changed(projectId);
    return done;
  });
  // « Annuler son dernier travail » (or put it back), for the agent of a terminal.
  const agentOf = (id) => {
    const snap = ctx.terminals.snapshot(id, { buffer: false });
    if (snap?.meta.kind !== 'agent') throw new Error('Cette IA n’est plus là.');
    if (snap.status === 'busy' || ctx.taskLog.running.has(id) || ctx.assemblage.busy.has(id)) throw new Error('Cette IA travaille : attends qu’elle ait fini.');
    return snap.meta;
  };
  // « Faire relire par une autre IA »: its last request's changes, read once by another AI that changes nothing.
  handle('versions:relire', async (id) => {
    const meta = agentOf(id);
    const project = game(meta.projectId);
    if (projects.untrustedImport(project)) throw new Error('Ce projet vient d’une autre personne : clique d’abord « J’ai regardé ce projet ».');
    const work = await versions().lastWork(project, meta.slot);
    if (work?.does !== 'annule') throw new Error('Rien à relire : cette IA n’a rien changé dans le projet.');
    const reader = ctx.assemblage.reader(project, meta.agentId, { same: true });
    if (!reader) throw new Error('Aucune IA prête à relire : connecte-en une autre dans « Connexions » (Claude, Codex ou Gemini).');
    const patches = [];
    for (const hash of [...work.commits].reverse()) patches.push((await versions().changes(project, hash)).patch);
    const by = `${byId(reader.by).name}${reader.by === meta.agentId ? ' (conversation neuve)' : ''}`;
    const remarks = await relecture.ask(reader.by, project.dir, relecture.prompt(work.message, patches.join('\n')), { env: reader.env });
    if (remarks == null) throw new Error(`${by} n’a pas répondu : essaie « Tester mes IA » dans « Connexions ».`);
    return { by, remarks };
  });
  handle('versions:undoPlan', async (id) => {
    const meta = agentOf(id);
    return versions().undoPlan(game(meta.projectId), meta.slot);
  });
  handle('versions:undo', async (id, hash) => {
    const meta = agentOf(id);
    const done = await versions().undo(game(meta.projectId), meta.slot, String(hash));
    if (done.conflict) return done;
    changed(meta.projectId);
    // Read with its next request: no message, no tokens for that alone.
    const files = done.files.slice(0, 8).join(', ');
    if (files) {
      ctx.equipe?.prevenir(meta.projectId, tagOf(meta), done.does === 'annule'
        ? `La personne a annulé ton dernier travail (${files}) : ne le refais pas de toi-même, et relis ces fichiers avant de les changer.`
        : `La personne a remis ton travail annulé (${files}) : relis ces fichiers avant de les changer.`);
    }
    return done;
  });
  // « Marquer comme publiée »: the version that is online now gets its number.
  handle('versions:publish', async (projectId) => {
    const done = await versions().publish(game(projectId));
    changed(projectId);
    return done;
  });
  handle('versions:startFix', async (projectId, n) => {
    const project = game(projectId);
    const state = await versions().startFix(project, n);
    tellAgents(project, state);
    changed(projectId);
    return state;
  });
  handle('versions:finishFix', async (projectId) => {
    const project = game(projectId);
    const done = await versions().finishFix(project);
    // Same lines changed on both sides: the chief carries the fix into the newest work (now, or the next agent).
    const port = !done.merged && done.patch ? portRequest(done.n, done.patch) : null;
    tellAgents(project, { mode: 'normal' }, port ? { version: done.n, demande: port } : undefined);
    if (port) ctx.tellAgent(project.id, null, port);
    changed(projectId);
    return { merged: done.merged, empty: Boolean(done.empty), n: done.n, toldAgent: !done.merged && Boolean(done.patch) && ctx.agentSessions(project.id).length > 0 };
  });
}

module.exports = { register };
