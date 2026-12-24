// « Graphe » (../memoire.js graph): the notes, the files, and what each AI touches now.
const path = require('path');
const { shell } = require('electron');
const projects = require('../projects');
const memoire = require('../memoire');
const souvenirs = require('../souvenirs');
const { tagOf } = require('../app-helpers');

function register(ctx) {
  const project = (id) => {
    const p = projects.get(id);
    if (!p) throw new Error('Projet introuvable.');
    return p;
  };

  ctx.handle('graphe:lire', (id) => memoire.graph(project(id)));
  ctx.handle('graphe:direct', async (id) => {
    const p = project(id);
    const board = ctx.equipe.board(id).agents;
    return Promise.all(ctx.agentSessions(id).map(async (s) => {
      const tag = tagOf(s.meta);
      const mine = board.find((a) => a.tag === tag);
      const files = s.meta.espace || s.status === 'busy' ? await ctx.assemblage.espaces.changedFiles(p, s.meta.espace || null).catch(() => []) : [];
      return {
        tag, name: `${s.meta.name} #${s.meta.number}`, number: s.meta.number, busy: s.status === 'busy', request: mine?.demande || '',
        files: [...new Set([...files, ...(mine?.modifie || []).map((m) => m.cible)])].slice(0, 60), part: mine?.part?.cibles || [],
      };
    }));
  });
  ctx.handle('memoire:lire', (id) => memoire.page(project(id)));
  ctx.handle('memoire:chercher', (id, mots) => souvenirs.search(project(id).dir, String(mots || '').slice(0, 300), { max: 20 }).map(({ from, text }) => ({ from, text })));
  ctx.handle('memoire:regle', (id, texte) => { const p = project(id); memoire.retenir(p, { quoi: texte, genre: 'regle' }); memoire.refresh(p, ctx.equipe.board(id).agents); return memoire.page(p); });
  ctx.handle('memoire:ignorer', (id, texte) => { const p = project(id); memoire.ignorer(p, texte); return memoire.page(p); });
  ctx.handle('memoire:oublier', (id, texte) => { const p = project(id); memoire.oublierRegle(p, String(texte)); memoire.refresh(p, ctx.equipe.board(id).agents); return memoire.page(p); });
  ctx.handle('graphe:dossier', (id) => shell.openPath(path.join(project(id).dir, memoire.DIR)));
}

module.exports = { register };
