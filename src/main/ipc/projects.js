// Games: list, open, share with a friend, the « Carte » tab, the plan, and the task history.
const path = require('path');
const fs = require('fs');
const { app, shell, dialog } = require('electron');
const { resultats } = require('../resultats');
const projects = require('../projects');
const { depotDe, surGithub } = require('../lieu');
const etapes = require('../plan-etapes');
const { tagOf } = require('../app-helpers');

// The game as the window sees it: untrustedImport = a shared game not looked at yet, shown with « J’ai regardé ce projet,
// mes IA peuvent agir seules » (renderer shared-game.js; it sends { importTrusted: true } to projects:update).
// depot: its repository on GitHub, « moi/mon-projet ».
const where = (project) => ({ ...project, depot: depotDe(project.dir), surGithub: surGithub(project) });
const view = (project) => ({ ...where(project), untrustedImport: projects.untrustedImport(project) });

function register(ctx) {
  const { handle, listen, watchProject } = ctx;

  // The game a page shows (sent by the page once it opened it, and again when a tablet is back online): the automatic
  // tasks follow every project shown, on the PC and on each tablet (main.js showGame). null: none.
  listen('projects:shown', (from, id) => ctx.showGame?.(from, typeof id === 'string' && projects.get(id) ? id : null), { from: true });

  handle('projects:list', () => projects.list().map(where));
  handle('projects:create', (data) => view(projects.create(data || {})));
  handle('projects:open', (id) => {
    // Being deleted (ipc/delete-game.js): opening it would start its map and its watchers again.
    if (ctx.removing?.has(String(id))) throw new Error('Ce projet est en train d’être supprimé.');
    const project = projects.open(id);
    ctx.currentProjectId = project.id;
    watchProject(project.id);
    ctx.github?.suivre?.(project);
    return view(projects.get(project.id) || project);
  });
  // « Ouvrir un dossier »: a code folder of the person, where it is (linked.js). UI tests give the folder themselves. dir: one Brique found, or dropped on the page.
  handle('projects:openFolder', async (dir) => {
    if (dir) return view(projects.openFolder(String(dir)));
    const fake = process.env.BRIQUE_FAKE_FOLDER;
    const { canceled, filePaths } = fake ? { canceled: false, filePaths: [fake] } : await dialog.showOpenDialog(ctx.win, {
      title: 'Ouvrir un dossier de code', properties: ['openDirectory'],
    });
    if (canceled || !filePaths?.[0]) return null;
    return view(projects.openFolder(filePaths[0]));
  });
  // The game's agents (brique.json "agents") are the main process's own record (agent-records.js): never taken from a
  // window or a tablet, whose list would decide which files « Reprendre » writes or deletes.
  handle('projects:update', (id, changes) => {
    const rest = { ...(changes && typeof changes === 'object' ? changes : {}) };
    delete rest.agents;
    if ('name' in rest) {
      rest.name = String(rest.name || '').replace(/\s+/g, ' ').trim().slice(0, 60);
      if (!rest.name) throw new Error('Donne un nom à ton projet.');
    }
    if ('couleur' in rest) rest.couleur = /^[a-z]{1,12}$/.test(rest.couleur) ? rest.couleur : null;
    if ('range' in rest) rest.range = rest.range === true;
    const before = projects.get(id);
    const wasUntrusted = Boolean(before && projects.untrustedImport(before));
    const updated = projects.update(id, rest);
    // « J’ai regardé ce projet »: its request folders are watched from now on (never before: main.js watchProject).
    if (wasUntrusted && !projects.untrustedImport(updated)) watchProject(updated.id);
    return view(updated);
  });
  handle('projects:reveal', (id) => {
    const p = projects.get(id);
    if (!p) throw new Error('Projet introuvable.');
    return shell.openPath(p.dir);
  });
  // Share a game with a friend: a .zip of what the person made (no keys, no Brique files), and the way back in.
  // Written file by file without stopping the window; one share of a game at a time.
  const sharing = new Set();
  handle('projects:export', async (id) => {
    const p = projects.get(id);
    if (!p) throw new Error('Projet introuvable.');
    if (sharing.has(p.id)) throw new Error('Le fichier de ce projet est déjà en train d’être créé.');
    const { canceled, filePath } = await dialog.showSaveDialog(ctx.win, {
      title: 'Partager le projet', defaultPath: path.join(app.getPath('desktop'), `${p.id}.brique.zip`),
      filters: [{ name: 'Projet Brique', extensions: ['zip'] }],
    });
    if (canceled || !filePath) return null;
    sharing.add(p.id);
    try {
      await require('../share').exportGame(p.dir, filePath);
    } finally {
      sharing.delete(p.id);
    }
    shell.showItemInFolder(filePath);
    return filePath;
  });
  // « Exporter tous mes projets » (changing PC): one .zip per game in a folder the person chooses, the same as
  // « Partager » (never keys nor accounts). On the other PC: « Ouvrir un projet partagé », one file per game.
  handle('projects:exportAll', async () => {
    const all = projects.list();
    if (!all.length) throw new Error('Tu n’as pas encore de projet.');
    const { canceled, filePaths } = await dialog.showOpenDialog(ctx.win, {
      title: 'Où mettre tes projets ?', defaultPath: app.getPath('desktop'), properties: ['openDirectory', 'createDirectory'],
    });
    if (canceled || !filePaths?.[0]) return null;
    const folder = filePaths[0];
    const share = require('../share');
    const done = [];
    const failed = [];
    // One file per game: two games with the same name (or the same but for capitals, Windows sees one) get « (2) ».
    const used = new Set();
    for (const p of all) {
      const base = String(p.name || p.id).replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60) || p.id;
      let name = base;
      for (let n = 2; used.has(name.toLowerCase()); n += 1) name = `${base} (${n})`;
      used.add(name.toLowerCase());
      try { await share.exportGame(p.dir, path.join(folder, `${name}.brique.zip`)); done.push(p.name); } catch (err) { failed.push(`${p.name} (${err.message})`); }
    }
    shell.openPath(folder);
    return { folder, done: done.length, failed };
  });
  // What a share will contain (memory, saved place, size), shown before the file is made.
  handle('projects:shareInfo', (id) => {
    const p = projects.get(id);
    if (!p) throw new Error('Projet introuvable.');
    return require('../share').shareInfo(p.dir);
  });
  // Read from the file as it unpacks (never whole in memory); nothing is left behind when it is refused.
  // UI tests give the .zip themselves (BRIQUE_FAKE_SHARED_ZIP): no file window.
  handle('projects:import', async () => {
    const fake = process.env.BRIQUE_FAKE_SHARED_ZIP;
    const { canceled, filePaths } = fake ? { canceled: false, filePaths: [fake] } : await dialog.showOpenDialog(ctx.win, {
      title: 'Ouvrir un projet partagé', properties: ['openFile'], filters: [{ name: 'Projet Brique', extensions: ['zip'] }],
    });
    if (canceled || !filePaths || !filePaths[0]) return null;
    if ((await fs.promises.stat(filePaths[0])).size > 600 * 1024 * 1024) throw new Error('Ce fichier est trop gros pour un projet partagé.');
    return view(await projects.importShared(filePaths[0]));
  });
  handle('projects:getPlan', (id) => projects.readPlan(id));
  // « Le projet »: what the person typed, merged with what an agent changed since the window read the plan.
  handle('projects:etapes', (id) => etapes.parse(projects.readPlan(id)));
  // How far each project's plan is, for the projects page: { id: { done, all } }.
  handle('projects:avances', () => Object.fromEntries(projects.list().map((p) => {
    const steps = etapes.parse(projects.readPlan(p.id));
    return [p.id, { done: steps.filter((x) => x.state === 'faite').length, all: steps.length }];
  }).filter(([, x]) => x.all)));
  handle('projects:etape', (id, what) => { ctx.taches.step(id, what || {}); return etapes.parse(projects.readPlan(id)); });
  // A step given to an agent that was just opened for it.
  handle('projects:confier', (id, terminal, step) => {
    const { meta } = ctx.agentSessions(id).find((s) => s.id === terminal) || {};
    if (!meta) throw new Error('Agent introuvable.');
    const given = ctx.equipe.prendre(id, tagOf(meta), `${meta.name} #${meta.number}`, { quoi: step });
    if (!given.ok) throw new Error(given.pourquoi);
  });
  handle('projects:savePlan', (id, text, base, prefer) => projects.savePlan(id, text, base, prefer));

  // limit: the newest tasks only (« Historique » shows 200 at first: up to 5000 are kept, megabytes for a tablet).
  handle('history:list', (projectId, limit) => {
    const list = ctx.taskLog.list(projectId);
    const n = Number(limit);
    return Number.isSafeInteger(n) && n > 0 ? list.slice(0, n) : list;
  });
  // One project, or all of them.
  handle('history:resultats', (projectId) => resultats((projectId ? [projectId] : projects.list().map((p) => p.id)).flatMap((id) => ctx.taskLog.list(id))));
  // Since the game began: tasks done, tokens and API-price cost per model (game-totals.js).
  handle('history:totals', async (projectId) => {
    const p = projects.get(projectId);
    if (!p) throw new Error('Projet introuvable.');
    const list = ctx.taskLog.list(projectId);
    const totals = await ctx.gameTotals.totals(p.dir, p.id);
    // Claude and Codex requests come from their transcripts (all of them, even before the history existed); the other
    // agents only from Brique's history.
    const others = list.filter((e) => e.agentId !== 'claude' && e.agentId !== 'codex' && e.status !== 'running');
    const firstOther = others.length ? others[others.length - 1].at : null;
    return {
      ...totals,
      tasks: totals.requests + others.length,
      stopped: list.filter((e) => e.status === 'stopped').length,
      since: [totals.since, firstOther].filter(Boolean).sort((a, b) => a - b)[0] || null,
    };
  });
}

module.exports = { register };
