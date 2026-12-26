// The person's own tools on a project: its files (../fichiers.js), its site (../apercu.js), its Git (../depot.js).
const { clipboard } = require('electron');
const projects = require('../projects');
const fichiers = require('../fichiers');
const depot = require('../depot');
const prereqs = require('../prereqs');
const { PICK, frameOf, studioScript } = require('../viser');
const { projectsRoot } = require('../paths');
const { GitHub, Accords, PAGE } = require('../github');
const { depotDe, surGithub, setAccepted } = require('../lieu');
const log = require('../log');
const { openPage } = require('../ouvrir');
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
  handle('fichiers:names', (id) => fichiers.names(project(id).dir));
  handle('fichiers:search', (id, words) => fichiers.search(project(id).dir, words));

  handle('apercu:state', (id) => ctx.apercu.state(id));
  handle('apercu:start', (id) => ctx.apercu.start(trusted(id)));
  handle('apercu:stop', (id) => { ctx.apercu.stop(id); return true; });
  handle('apercu:photo', (name) => ctx.yeux.photo(name));
  // « La main partout »: only the person turns it on, for their own projects (agents.js launchCommand).
  handle('apercu:partout', (on) => { if (typeof on === 'boolean') ctx.prefs.set('partout', on); return ctx.prefs.get('partout') === true; });
  handle('apercu:browser', async (id) => {
    const { url } = ctx.apercu.state(id);
    if (url) await openPage(url);
    return Boolean(url);
  });

  // « Modifier en cliquant »: the element the person clicks in the preview, null when they give up (viser.js).
  handle('apercu:viser', async (id) => {
    const { url } = ctx.apercu.state(id);
    const frame = url && frameOf(ctx.win, url);
    if (!frame) throw new Error('La page n’est pas encore affichée.');
    return frame.executeJavaScript(PICK).catch(() => null);
  });
  handle('apercu:studio', async (id, key, values) => {
    const { url } = ctx.apercu.state(id);
    const frame = url && frameOf(ctx.win, url);
    if (!frame) return false;
    return frame.executeJavaScript(studioScript(key, values)).catch(() => false);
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
    openPage(page).catch(() => {});
  });
  accords.on('change', (list) => tell('depot:asks', list));

  const suggest = async (p) => {
    const { versions = [] } = (await ctx.versions?.list(p).catch(() => null)) || {};
    return log.mask(await depot.suggest(p.dir, versions));
  };
  const send = async (p, message, who, files) => { await ctx.cles.guard(p.dir); return github.send(p.dir, p.name, message, who, files); };
  git('depot:info', (dir) => depot.info(dir));
  git('depot:connect', async (dir, url) => { await depot.start(dir); await depot.connect(dir, url); });
  git('depot:pull', (dir) => github.pull(dir));
  git('depot:online', (dir) => github.online(dir));
  git('depot:setPublic', (dir, isPublic) => github.setPublic(dir, isPublic === true));
  handle('depot:suggest', (id) => queue(id, suggest));
  handle('depot:send', (id, message, who, files) => queue(id, (p) => send(p, message, who, files)));
  git('depot:init', (dir) => depot.start(dir));
  git('depot:overview', (dir) => depot.overview(dir));
  git('depot:switch', (dir, branch, create) => depot.switchBranch(dir, branch, create === true));
  git('depot:collab', (dir, action, options) => github.collaboration(dir, action, options));
  git('depot:commit', async (dir, message, files, who) => {
    await ctx.cles.guard(dir);
    const account = await github.account();
    if (account) await depot.identity(dir, account);
    return depot.commit(dir, message, who || {}, files || null);
  });

  // « Mettre en ligne » (../site.js): { projectId: { repo, url, at } }.
  const sites = () => ctx.prefs.get('sites') || {};
  handle('site:state', (id) => sites()[id] || null);
  handle('site:publish', async (id) => {
    const p = trusted(id);
    const done = await site.publish(p, github, sites()[id], { say: (text) => tell('site:step', { projectId: id, text }), guard: (dir) => ctx.cles.guard(dir), ...(process.env.BRIQUE_FAKE_GH ? { pause: 100 } : {}) });
    ctx.prefs.set('sites', { ...sites(), [id]: { repo: done.repo, url: done.url, at: Date.now() } });
    return done;
  });
  handle('site:remove', async (id) => {
    const mine = sites()[id];
    if (!mine) return;
    await site.remove(github, mine);
    ctx.prefs.set('sites', { ...sites(), [id]: { repo: mine.repo } });
  });
  handle('depot:account', async () => ({ ...await github.state(), page: PAGE, git: prereqs.has('git'), winget: prereqs.status().winget, libre: accepte() }));
  handle('depot:signIn', () => github.signIn());
  handle('depot:cancelSignIn', () => github.cancel());
  handle('depot:signOut', () => github.signOut());
  handle('depot:repos', () => github.repos());
  handle('depot:libre', (oui) => {
    ctx.prefs.set('githubLibre', oui === true);
    if (oui !== true) ctx.prefs.set('githubPublics', []);
    return oui === true;
  });
  // The same repository again: the copy already here.
  handle('depot:clone', async (name) => {
    const here = projects.list().find((p) => surGithub(p) && depotDe(p.dir)?.toLowerCase() === String(name).toLowerCase());
    if (here) return { ...here, depot: depotDe(here.dir), surGithub: true };
    const { id } = projects.openFolder(await github.clone(name, `${projectsRoot()} - GitHub`));
    const made = projects.update(id, { surGithub: true });
    return { ...made, depot: depotDe(made.dir) };
  });
  handle('depot:surGithub', (id, on) => { projects.update(project(id).id, { surGithub: on === true }); return on === true; });
  // Opened again: what is new online comes first, when nothing here waits to be sent and no AI works.
  const suivre = (p) => {
    if (!surGithub(p) || projects.untrustedImport(p)) return;
    queue(p.id, async () => {
      if (!(await github.account())) return;
      const before = await depot.info(p.dir);
      if (before.total || before.ahead || ctx.agentSessions?.(p.id).some((s) => s.status === 'busy')) return;
      const head = await depot.git(p.dir, ['rev-parse', 'HEAD']);
      await github.pull(p.dir);
      if ((await depot.git(p.dir, ['rev-parse', 'HEAD'])).out !== head.out) tell('depot:done', { projectId: p.id, ok: true, text: `« ${p.name} » est à jour avec GitHub.` });
    }).catch((err) => log.warn('github', { etape: 'suivre', message: err.message }));
  };
  handle('depot:asks', () => accords.list());
  handle('depot:answer', (id, yes) => accords.answer(id, yes));

  // The AIs' tool « github » (mcp-bridge.js).
  // The person's one yes, in Brique's own settings, never in a project: for the private repositories, and for each public one.
  // githubProjets: the yes given project by project before.
  const before = Object.values(ctx.prefs.get('githubProjets') || {});
  const publics = () => ctx.prefs.get('githubPublics') || before.filter((x) => x?.public).map((x) => String(x.page).replace('https://github.com/', ''));
  const accepte = (slug = null) => (slug ? publics().some((x) => x.toLowerCase() === slug.toLowerCase()) : ctx.prefs.get('githubLibre') ?? before.length > 0);
  const accepter = (slug = null) => (slug ? ctx.prefs.set('githubPublics', [...new Set([...publics(), slug])]) : ctx.prefs.set('githubLibre', true));
  setAccepted(accepte);
  ctx.github = { queue, github, accords, suggest, send, trusted, accepte, accepter, suivre, done: (what) => tell('depot:done', what) };
}

module.exports = { register };
