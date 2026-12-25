// « Supprimer ce projet » (Accueil) and « Vider l’historique »: moved to the Windows Recycle Bin, never deleted for good
// (../delete-game.js). Deleting a game is decided on the PC only (remote.js PC_ONLY).
const fs = require('fs');
const path = require('path');
const { shell } = require('electron');
const projects = require('../projects');
const { projectsRoot } = require('../paths');
const { removeGame, clearHistory } = require('../delete-game');

// The Recycle Bin. UI tests use a plain folder instead: they must not fill the person's Recycle Bin. Moving into it
// fails like Windows does while a program still holds the folder.
function recycleBin() {
  const fake = process.env.BRIQUE_FAKE_TRASH;
  if (!fake) return (target) => shell.trashItem(target);
  return async (target) => {
    fs.mkdirSync(fake, { recursive: true });
    fs.renameSync(target, path.join(fake, `${Date.now().toString(36)}-${path.basename(target)}`));
  };
}

function register(ctx) {
  const { handle, send } = ctx;
  // The games being deleted now: no agent starts in them and they do not open meanwhile (ipc/terminals.js, projects.js).
  if (!ctx.removing) ctx.removing = new Set();

  handle('projects:remove', async (id, { dossier = false } = {}) => {
    // An opened folder stays, but the agents' copies go: work not added yet would be lost without a word.
    const project = projects.get(id);
    if (project?.linked && ctx.assemblage) {
      for (const n of ctx.assemblage.espaces.numbers(project)) {
        if ((await ctx.assemblage.espaces.pending(project, n)).touched) throw new Error('Un travail d’IA n’est pas encore dans ce projet : ajoute-le ou refuse-le dans Historique › À valider d’abord.');
      }
    }
    // Nothing may refresh this project while it goes.
    const wasCurrent = ctx.currentProjectId === id;
    if (wasCurrent) ctx.currentProjectId = null;
    const pages = ctx.hideGame?.(id) || [];
    const stopped = [];
    const key = String(id);
    ctx.removing.add(key);
    ctx.apercu?.stop(id);
    try {
      if (project) await ctx.assemblage?.gather(project);
      const done = await removeGame(id, {
        root: projectsRoot(),
        dossier: dossier === true,
        terminals: ctx.terminals,
        beforeStop: (sessionId) => {
          stopped.push(sessionId);
          ctx.taskLog?.finish(sessionId, 'stopped');
          ctx.awaitingReport.delete(sessionId);
          ctx.delivery?.drop(sessionId);
        },
        unwatch: (projectId) => ctx.unwatchProject(projectId),
        trash: recycleBin(),
      });
      // Every window (and the tablet) forgets the game and its agents.
      send('projects:removed', { id: done.id });
      await ctx.assemblage?.espaces.removeAll(done.id).catch(() => {});
      if (project?.linked && !dossier) await ctx.assemblage?.gather(project);
      // Its daily copies (up to ~2 GB, in Brique's own folder) go to the Recycle Bin too: nothing prunes them once the
      // game is gone. A failure keeps them (the game itself is deleted already).
      try {
        const copies = ctx.dailyCopies?.dir(done.id);
        if (copies && fs.existsSync(copies)) await recycleBin()(copies);
      } catch { /* left where they are */ }
      return done;
    } catch (err) {
      // The folder could not go (a program holds it): the project is still there, open where it was.
      if (wasCurrent && ctx.currentProjectId === null) ctx.currentProjectId = id;
      for (const page of pages) ctx.showGame?.(page, id, { onlyIfNone: true });
      throw err;
    } finally {
      ctx.removing.delete(key);
      // A stopped agent shows as stopped, also when the folder could not go (its pane offers « Relancer »).
      for (const sessionId of stopped) send('term:exit', { id: sessionId, exitCode: null });
    }
  });

  handle('history:clear', (projectId) => clearHistory(projectId, { root: projectsRoot(), trash: recycleBin() }));
}

module.exports = { register, recycleBin };
