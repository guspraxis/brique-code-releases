// The person's own tools on a project: its files (../fichiers.js), its site (../apercu.js), its Git (../depot.js).
const { shell, clipboard } = require('electron');
const projects = require('../projects');
const fichiers = require('../fichiers');
const depot = require('../depot');
const prereqs = require('../prereqs');
const { PICK, frameOf } = require('../viser');
const { projectsRoot } = require('../paths');
const { GitHub, Accords, PAGE } = require('../github');
const { mask } = require('../log');
const site = require('../site');

function register(ctx) {
  const { handle } = ctx;
  const project = (id) => {
    const p = projects.get(id);
    if (!p) throw new Error('Projet introuvable.');
    return p;
  };
  const trusted = (id) => {
    const p = project(id);
    if (projects.untrustedImport(p)) throw new Error('Ce projet vient d’une autre personne : clique d’abord « J’ai regardé ce projet ».');
    return p;
  };

  handle('fichiers:list', (id, rel) => fichiers.list(project(id).dir, rel));
  handle('fichiers:read', (id, rel) => fichiers.read(project(id).dir, rel));
  handle('fichiers:write', (id, rel, text, at) => fichiers.write(project(id).dir, rel, text, at));
  handle('fichiers:search', (id, words) => fichiers.search(project(id).dir, words));

  handle('apercu:state', (id) => ctx.apercu.state(id));
  handle('apercu:start', (id) => ctx.apercu.start(trusted(id)));
  handle('apercu:stop', (id) => { ctx.apercu.stop(id); return true; });
  handle('apercu:photo', (name) => ctx.yeux.photo(name));
  // « La main partout »: only the person turns it on, for their own projects (agents.js launchCommand).
  handle('apercu:partout', (on) => { if (typeof on === 'boolean') ctx.prefs.set('partout', on); return ctx.prefs.get('partout') === true; });
  handle('apercu:browser', (id) => {
    const { url } = ctx.apercu.state(id);
    if (url) shell.openExternal(url);
    return Boolean(url);
  });

  // « Modifier en cliquant »: the element the person clicks in the preview, null when they give up (viser.js).
  handle('apercu:viser', async (id) => {
    const { url } = ctx.apercu.state(id);
    const frame = url && frameOf(ctx.win, url);
    if (!frame) throw new Error('La page n’est pas encore affichée.');
    return frame.executeJavaScript(PICK).catch(() => null);
  });
  handle('apercu:viserFin', (id) => {
    const { url } = ctx.apercu.state(id);
    if (url) frameOf(ctx.win, url)?.executeJavaScript('window.__briqueViser?.()').catch(() => {});
    return true;
  });

  // « Montrer »: a picture of the preview, and the page it shows.
  handle('apercu:montrer', async (id, zone = {}) => {
    const { url } = ctx.apercu.state(id);
    const frame = url && frameOf(ctx.win, url);
    if (!frame) throw new Error('La page n’est pas encore affichée.');
    const zoom = ctx.win.webContents.getZoomFactor();
    const [x, y, width, height] = ['x', 'y', 'width', 'height'].map((k) => Math.round(Number(zone[k]) * zoom));
    if (!(width > 0 && height > 0)) throw new Error('La page n’est pas encore affichée.');
    const image = await ctx.win.webContents.capturePage({ x, y, width, height });
    if (image.isEmpty()) throw new Error('La photo n’a pas pu être prise.');
    const at = new URL(frame.url);
    return { image: image.toDataURL(), page: `${at.pathname}${at.search}${at.hash}`.slice(0, 300) };
  });

  // One Git job at a time in a repository.
  const jobs = new Map();
  const queue = (id, job) => {
    const p = trusted(id);
    const next = (jobs.get(id) || Promise.resolve()).catch(() => {}).then(() => job(p));
    jobs.set(id, next.catch(() => {}));
    return next;
  };
  const git = (channel, job) => handle(channel, (id, ...args) => queue(id, (p) => job(p.dir, ...args)));
  const github = new GitHub();
  const accords = new Accords();
  // The PC's window only, never a tablet.
  const tell = (channel, payload) => { if (ctx.win && !ctx.win.isDestroyed()) ctx.win.webContents.send(channel, payload); };
  github.on('change', () => tell('depot:account', github.connexion));
  github.on('code', (code, page) => {
    if (process.env.BRIQUE_FAKE_GH) return;
    clipboard.writeText(code);
    shell.openExternal(page).catch(() => {});
  });
  accords.on('change', (list) => tell('depot:asks', list));

  const suggest = async (p) => {
    const { versions = [] } = (await ctx.versions?.list(p).catch(() => null)) || {};
    return mask(await depot.suggest(p.dir, versions));
  };
  const send = (p, message, who) => github.send(p.dir, p.name, message, who);
  git('depot:info', (dir) => depot.info(dir));
  git('depot:connect', async (dir, url) => { await depot.start(dir); await depot.connect(dir, url); });
  git('depot:pull', (dir) => github.pull(dir));
  git('depot:online', (dir) => github.online(dir));
  git('depot:setPublic', (dir, isPublic) => github.setPublic(dir, isPublic === true));
  handle('depot:suggest', (id) => queue(id, suggest));
  handle('depot:send', (id, message, who) => queue(id, (p) => send(p, message, who)));

  // « Mettre en ligne » (../site.js): { projectId: { repo, url, at } }.
  const sites = () => ctx.prefs.get('sites') || {};
  handle('site:state', (id) => sites()[id] || null);
  handle('site:publish', async (id) => {
    const p = trusted(id);
    const done = await site.publish(p, github, sites()[id], { say: (text) => tell('site:step', { projectId: id, text }), ...(process.env.BRIQUE_FAKE_GH ? { pause: 100 } : {}) });
    ctx.prefs.set('sites', { ...sites(), [id]: { repo: done.repo, url: done.url, at: Date.now() } });
    return done;
  });
  handle('site:remove', async (id) => {
    const mine = sites()[id];
    if (!mine) return;
    await site.remove(github, mine);
    ctx.prefs.set('sites', { ...sites(), [id]: { repo: mine.repo } });
  });
  handle('depot:account', async () => ({ ...await github.state(), page: PAGE, git: prereqs.has('git'), winget: prereqs.status().winget, libre: ctx.prefs.get('githubLibre') === true }));
  handle('depot:signIn', () => github.signIn());
  handle('depot:cancelSignIn', () => github.cancel());
  handle('depot:signOut', () => github.signOut());
  handle('depot:repos', () => github.repos());
  handle('depot:libre', (oui) => { ctx.prefs.set('githubLibre', oui === true); return oui === true; });
  handle('depot:clone', async (name) => projects.openFolder(await github.clone(name, `${projectsRoot()} - GitHub`)));
  handle('depot:asks', () => accords.list());
  handle('depot:answer', (id, yes) => accords.answer(id, yes));

  // The AIs' tool « github » (mcp-bridge.js).
  // yes: what the person allowed for a project, once: { page, public }. Kept in Brique's own settings, never in the project.
  const yes = (id) => (ctx.prefs.get('githubProjets') || {})[id] || null;
  const allow = (id, what) => {
    const all = { ...(ctx.prefs.get('githubProjets') || {}) };
    if (what) all[id] = what; else delete all[id];
    ctx.prefs.set('githubProjets', all);
  };
  handle('depot:allowed', (id) => Boolean(yes(id)));
  handle('depot:forget', (id) => { allow(id, null); return true; });
  ctx.github = { queue, github, accords, suggest, send, trusted, libre: () => ctx.prefs.get('githubLibre') === true, yes, allow, done: (what) => tell('depot:done', what) };
}

module.exports = { register };
