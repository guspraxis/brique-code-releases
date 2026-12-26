// « Changements » (../assemblage.js): what each agent changed in its own copy, added to the project or refused.
const projects = require('../projects');
const { askAgent } = require('../espaces');

function register(ctx) {
  const { handle } = ctx;
  const game = (projectId) => {
    const p = projects.get(projectId);
    if (!p) throw new Error('Projet introuvable.');
    return p;
  };
  const copy = (projectId, n) => {
    const project = game(projectId);
    if (!ctx.assemblage.espaces.numbers(project).includes(Number(n))) throw new Error('Cette copie n’existe plus.');
    return { project, n: Number(n) };
  };
  const settings = () => ({ actif: ctx.prefs.get('espaces') !== false, valider: ctx.prefs.get('espacesValider') === true, relecture: ctx.assemblage.reads() });

  // One answer at a time for a copy, and nothing typed to its agent meanwhile.
  const decide = async (projectId, n, job) => {
    const c = copy(projectId, n);
    const { assemblage } = ctx;
    const s = assemblage.running(c.project.id, c.n);
    if (s && (assemblage.busy.has(s.id) || s.status === 'busy')) throw new Error('Cette IA travaille encore : attends qu’elle ait fini.');
    if (s) assemblage.busy.add(s.id);
    try { return await job(c.project, c.n, s); } finally {
      if (s) { assemblage.busy.delete(s.id); assemblage.asks.delete(s.id); ctx.delivery.deliver(s.id); }
      if (!s) await assemblage.leave(c.project, c.n);
      assemblage.changed(c.project.id);
    }
  };

  handle('espaces:list', (projectId) => ctx.assemblage.list(game(projectId)));
  handle('espaces:changes', (projectId, n) => { const c = copy(projectId, n); return ctx.assemblage.espaces.changes(c.project, c.n); });
  handle('espaces:accept', (projectId, n) => decide(projectId, n, async (project, number, s) => {
    const { espaces } = ctx.assemblage;
    const { message } = await espaces.pending(project, number);
    const done = await ctx.assemblage.add(project, number, espaces.state(project, number)?.message || message || 'Travail d’une IA', { force: true, meta: s?.meta });
    if (done.state === 'ajoute') { ctx.taches.decided(project.id, number, done); ctx.taskLog?.decide(project.id, number, 'ajoute'); }
    return done;
  }));
  handle('espaces:refuse', (projectId, n) => decide(projectId, n, async (project, number) => {
    const done = await ctx.assemblage.espaces.refuse(project, number);
    ctx.assemblage.told(project, number, null, 'refuse');
    ctx.taches.decided(project.id, number, done);
    ctx.taskLog?.decide(project.id, number, 'refuse');
    return done;
  }));
  // The agent (or a new one, when it is gone) goes on with the work of that copy.
  handle('espaces:resume', async (projectId, n) => {
    const c = copy(projectId, n);
    const { assemblage } = ctx;
    const state = assemblage.espaces.state(c.project, c.n) || {};
    const { message } = await assemblage.espaces.pending(c.project, c.n);
    let s = assemblage.running(c.project.id, c.n);
    if (!s) {
      const chief = ctx.agentSessions(c.project.id).find((x) => x.meta.role === 'main');
      const agentId = chief?.meta.agentId || records(c.project)[0] || 'claude';
      s = await require('./terminals').startAgent(ctx, { projectId: c.project.id, agentId, copy: c.n });
    }
    const text = askAgent(state) || `Un travail a commencé dans ton dossier et n’est pas fini${state.message || message ? ` (« ${state.message || message} »)` : ''}. Regarde ce qui a changé (git status, git diff), termine-le et teste-le.`;
    if (ctx.delivery.push(s.id, text) === false) throw new Error('Cette IA ne tourne plus.');
    return { id: s.id };
  });
  handle('espaces:settings', (changes) => {
    if (changes && 'actif' in changes) ctx.prefs.set('espaces', Boolean(changes.actif));
    if (changes && 'valider' in changes) ctx.prefs.set('espacesValider', Boolean(changes.valider));
    if (changes && 'relecture' in changes) ctx.prefs.set('espacesRelecture', Boolean(changes.relecture));
    return settings();
  });
  // The project's own tests, on what is in the project now.
  handle('espaces:test', async (projectId) => {
    const project = game(projectId);
    if (projects.untrustedImport(project)) throw new Error('Clique d’abord « J’ai regardé ce projet » : ses tests viennent d’une autre personne.');
    return ctx.assemblage.espaces.test(project, project.dir);
  });
}

const records = (project) => (require('../agent-records').read(project).map((r) => r.agentId));

module.exports = { register };
