// « Comparer » (../comparer.js).
const projects = require('../projects');
const log = require('../log');

function register(ctx) {
  const { handle } = ctx;
  const place = (projectId, n) => {
    const project = projects.get(projectId);
    ctx.comparer.side(projectId, n);
    if (projects.untrustedImport(project)) throw new Error('Ce projet vient d’une autre personne : clique d’abord « J’ai regardé ce projet ».');
    return ctx.comparer.place(project, Number(n));
  };
  handle('comparer:historique', (projectId) => ctx.comparer.history.filter((x) => x.projectId === projectId));
  handle('comparer:etat', (projectId) => ctx.comparer.state(projectId));
  handle('comparer:pretes', (projectId) => ctx.comparer.ready(projectId));
  handle('comparer:lancer', async (projectId, text, agentIds) => { await ctx.comparer.prepare(projectId, text, agentIds); ctx.comparer.run(projectId).catch(log.catcher('comparer')); });
  handle('comparer:garder', (projectId, n, anyway) => ctx.comparer.keep(projectId, n, anyway === true));
  handle('comparer:reparer', (projectId, n) => ctx.comparer.repair(projectId, n));
  handle('comparer:laisser', (projectId) => ctx.comparer.drop(projectId));
  handle('comparer:essayer', (projectId, n) => { const p = place(projectId, n); return ctx.apercu.start(p).then((s) => ({ ...s, projectId: p.id })); });
  handle('comparer:fermer', (projectId, n) => { ctx.apercu.stop(place(projectId, n).id); });
}

module.exports = { register };
