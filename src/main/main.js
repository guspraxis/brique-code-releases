// Brique Code: starts the app and wires the window to the projects, the agents' terminals and the team.
// The window.brique handlers are in ipc/ (one file per domain); they reach the services through context.js.
const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, shell, Notification, nativeTheme, safeStorage, session, powerSaveBlocker } = require('electron');
const projects = require('./projects');
const { Asks } = require('./asks');
const agents = require('./agents');
const { Terminals } = require('./terminals');
const { Secrets } = require('./secrets');
const { Voice } = require('./voice');
const { Whisper } = require('./whisper');
const { TaskLog } = require('./task-log');
const { McpBridge } = require('./mcp-bridge');
const { Equipe } = require('./equipe');
const { Vigie } = require('./vigie');
const memoire = require('./memoire');
const { Versions } = require('./versions');
const { Espaces, placeOf } = require('./espaces');
const { Assemblage } = require('./assemblage');
const { Limites, noteClaude } = require('./limites');
const { Modeles } = require('./modeles');
const { Taches } = require('./taches');
const { Comparer } = require('./comparer');
const { Services } = require('./services');
const { Apercu } = require('./apercu');
const { Yeux } = require('./yeux');
const { Web } = require('./web');
const { Direct } = require('./direct');
const { freeOutput, answer } = require('./agent-hook');
const { accord } = require('./accord');
const { apply: applyDroits } = require('./droits');
const { Locale } = require('./locale');
const { Team, noReportMessage } = require('./team');
const { Delivery } = require('./delivery');
const { RemoteServer } = require('./remote');
const { GameTotals } = require('./game-totals');
const { createContext } = require('./context');
const { registerAll } = require('./ipc');
const { tagOf, pickSession, claudeSettings } = require('./app-helpers');
const { stopWatching } = require('./delete-game');
const freshConversation = require('./fresh-conversation');
const agentRecords = require('./agent-records');
const { createPrefs } = require('./prefs');
const log = require('./log');
const { openPage } = require('./ouvrir');
const { Updater } = require('./updater');

const BG = '#18191b';
let win = null;
let terminals = null;
let delivery = null;
let secrets = null;
let voice = null;
let whisper = null;
let taskLog = null;
let mcpBridge = null;
let equipe = null;
let team = null;
let remote = null;
let updater = null;
let gameTotals = null;
let currentProjectId = null;
// The history of each project's code, with Git hidden in .brique/versions.
const versions = new Versions({ log });
// Helpers given a task and not reported yet: terminal id -> { projectId, name, chief }.
const awaitingReport = new Map();

// Tests run with their own settings folder, never the person's real one.
if (process.env.BRIQUE_USER_DATA) app.setPath('userData', process.env.BRIQUE_USER_DATA);

// One Brique at a time (per settings folder, so each test run has its own): a second one would bring the same
// conversations back again with « Reprendre » (two programs in one conversation, twice the cost), run its own tests and
// Stats rounds, and mark the first one's running tasks as stopped. It quits at once, before setting anything up (no
// log, no window.brique, no tablet server), and the first Brique's window comes to the front ('second-instance').
// A CommonJS module may return early.
if (!app.requestSingleInstanceLock()) {
  app.quit();
  return;
}

// Brique's log (log.js): what fails in the main process leaves a trace for « Copier le journal ». An exception nobody
// caught is only watched (Electron still shows its window); a promise nobody waited for is written down.
log.init(path.join(app.getPath('userData'), 'logs'));
// « MCP Brique » (mcp-bridge.js): where every agent's MCP server finds Brique (written in the agents' MCP configs).
process.env.BRIQUE_ESPACES = path.join(app.getPath('userData'), 'espaces');
process.env.BRIQUE_OUTILS = path.join(app.getPath('userData'), 'outils');
process.env.BRIQUE_PONT_FILE = path.join(app.getPath('userData'), 'pont-mcp.json');
process.on('uncaughtExceptionMonitor', (err) => log.error('exception', { error: err }));
process.on('unhandledRejection', (err) => log.error('promesse', { error: err instanceof Error ? err : String(err) }));

// Desktop app: sound may start without a click (voice mode started with F8).
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// Tests: the microphone plays a recorded sentence instead (Chromium fake capture device).
if (process.env.BRIQUE_FAKE_MIC) {
  app.commandLine.appendSwitch('use-fake-ui-for-media-stream');
  app.commandLine.appendSwitch('use-fake-device-for-media-stream');
  app.commandLine.appendSwitch('use-file-for-fake-audio-capture', process.env.BRIQUE_FAKE_MIC);
}

// Small app preferences (userData/preferences.json), written whole and atomically, with a backup (prefs.js).
const prefs = createPrefs(() => path.join(app.getPath('userData'), 'preferences.json'));

// The project each page shows ('projects:shown'): the PC window 'pc:<id>', each tablet page 'web:<device>:<page>'.
const shownBy = new Map(); // page -> project id
// onlyIfNone: put back only for a page that shows nothing else now.
function showGame(page, projectId, { onlyIfNone = false } = {}) {
  if (!page || (onlyIfNone && shownBy.has(page))) return;
  if (projectId) shownBy.set(page, projectId); else shownBy.delete(page);
}
// No page shows that game any more (it is being deleted): the pages that showed it, to put back if it stays.
function hideGame(projectId) {
  const pages = [...shownBy].filter(([, id]) => id === projectId).map(([page]) => page);
  for (const page of pages) shownBy.delete(page);
  return pages;
}
const isShown = (projectId) => Boolean(projectId) && [...shownBy.values()].includes(projectId);
const shownGames = () => [...new Set(shownBy.values())];

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
  remote?.broadcast(channel, payload);
}

function createWindow() {
  nativeTheme.themeSource = 'dark';
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1000,
    minHeight: 640,
    backgroundColor: BG,
    title: 'Brique Code',
    icon: path.join(__dirname, '..', '..', 'build', 'icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: BG, symbolColor: '#a6a9ae', height: 43 },
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Screenshot test mode renders in a hidden window: keep it painting and animating.
      backgroundThrottling: !process.env.BRIQUE_SCREENSHOT,
    },
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  for (const back of ['show', 'restore']) win.on(back, () => terminals?.flushAll());
  win.once('ready-to-show', () => { if (!process.env.BRIQUE_SCREENSHOT) win.show(); });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  watchScreen(win);
  if (process.env.BRIQUE_SCREENSHOT) screenshotMode();
}

// What goes wrong on the screen is in the log. A screen that died comes back by itself: the AIs run here, not in it.
const RELOADS = { max: 3, ms: 5 * 60000 };
function watchScreen(w) {
  const reloads = [];
  w.webContents.on('console-message', ({ level, message, lineNumber, sourceId }) => {
    if (level === 'error') log.error('ecran', { message, ou: `${path.basename(String(sourceId || ''))}:${lineNumber}` });
  });
  w.webContents.on('unresponsive', () => log.warn('ecran-bloque'));
  w.webContents.on('responsive', () => log.info('ecran-debloque'));
  w.webContents.on('render-process-gone', (_e, { reason, exitCode }) => {
    if (reason === 'clean-exit') return;
    log.error('ecran-arrete', { raison: reason, code: exitCode });
    const now = Date.now();
    while (reloads.length && now - reloads[0] > RELOADS.ms) reloads.shift();
    setTimeout(() => { if (!w.isDestroyed()) w.webContents.reload(); }, reloads.length < RELOADS.max ? 300 : 60000);
    reloads.push(now);
  });
}

// Test helper: BRIQUE_SCREENSHOT=out.png [BRIQUE_SCRIPT=js] renders, saves a capture and quits.
function screenshotMode() {
  win.webContents.once('did-finish-load', async () => {
    try {
      const delay = Number(process.env.BRIQUE_DELAY || 1500);
      await new Promise((r) => setTimeout(r, 600));
      if (process.env.BRIQUE_SCRIPT) {
        // A real click of the mouse, for what a page inside the page gets (« Modifier en cliquant » test).
        win.webContents.on('console-message', async (e) => {
          const [, x, y] = /^brique-clic (\d+) (\d+)$/.exec(e.message) || [];
          if (!x) return;
          if (!win.webContents.debugger.isAttached()) win.webContents.debugger.attach();
          const mouse = (type, more) => win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type, x: Number(x), y: Number(y), ...more });
          await mouse('mouseMoved');
          await mouse('mousePressed', { button: 'left', clickCount: 1 });
          await mouse('mouseReleased', { button: 'left', clickCount: 1 });
        });
        const result = await win.webContents.executeJavaScript(fs.readFileSync(process.env.BRIQUE_SCRIPT, 'utf8'));
        if (result !== undefined) console.log('SCRIPT:', JSON.stringify(result));
      }
      await new Promise((r) => setTimeout(r, delay));
      // Hidden windows may keep an old frame: force a repaint before capturing.
      win.webContents.invalidate();
      await new Promise((r) => setTimeout(r, 400));
      const image = await win.webContents.capturePage();
      fs.writeFileSync(process.env.BRIQUE_SCREENSHOT, image.toPNG());
    } catch (err) {
      console.error('SCREENSHOT FAILED', err);
    }
    app.quit();
  });
}

function agentSessions(projectId) {
  return terminals.list((m) => m.kind === 'agent' && m.projectId === projectId).filter((s) => s.status !== 'exited');
}

// Who probably wrote a request file that does not say: the agent working right now (the latest to start), else the
// chief. Team helpers are told to sign every request ("agent", team.js helperBrief): an unsigned one is never theirs,
// even when a helper started working after the chief.
function requesterTag(projectId) {
  const live = agentSessions(projectId);
  const busy = live.filter((s) => s.status === 'busy').sort((a, b) => b.busySince - a.busySince);
  const pick = busy.find((s) => !s.meta.teamName) || live.find((s) => s.meta.role === 'main') || busy[0] || live[0];
  return pick ? tagOf(pick.meta) : null;
}

function sessionFor(projectId, tag) {
  return pickSession(terminals.list((m) => m.kind === 'agent' && m.projectId === projectId), tag);
}

// Hands a note of Brique to an agent (tag: the one that asked, else the chief): it waits in that agent's queue here
// (delivery.js) until the agent is ready, whatever pages are open. Nobody running: nobody to tell.
function tellAgent(projectId, tag, text) {
  const s = sessionFor(projectId, tag);
  // A chief stopped by itself: the note waits for « Relancer » (or goes when it is closed).
  if (s) delivery.push(s.id, text, { quiet: true, evenStopped: true });
}

let blocker = null;
function awake(on) {
  if (on === (blocker !== null)) return;
  if (on) blocker = powerSaveBlocker.start('prevent-app-suspension');
  else { powerSaveBlocker.stop(blocker); blocker = null; }
}

function notifyDesktop(body, channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send('activity:item', { body, channel, payload, at: Date.now() });
  if (win && !win.isFocused() && Notification.isSupported()) {
    const n = new Notification({ title: 'Brique Code', body });
    // The click opens the thing on the PC only: the tablet stays where the person is on it.
    n.on('click', () => {
      if (!win || win.isDestroyed()) return;
      win.show();
      win.focus();
      if (channel) win.webContents.send(channel, payload);
    });
    n.show();
  }
}

// A helper ended its turn without a report: pass its last words to the chief so the team never stalls.
function checkReport(id) {
  const waiting = awaitingReport.get(id);
  if (!waiting) return;
  setTimeout(() => {
    const still = awaitingReport.get(id);
    const snap = terminals.snapshot(id, { buffer: false });
    if (!still || still !== waiting || snap?.status !== 'ready' || ctx.limites.held(id)) return;
    awaitingReport.delete(id);
    // Its conversation was started again meanwhile (fresh-conversation.js): its answer from before the /clear.
    const { lastWords } = snap.meta;
    delete snap.meta.lastWords;
    ctx.tellReport(waiting.projectId, waiting.chief, noReportMessage({ name: waiting.name, tag: tagOf(snap.meta), lastWords, screen: terminals.screen(id) }));
    // Its turn is over and the chief knows: no task to bring back with « Reprendre ».
    agentRecords.patch(projects, waiting.projectId, snap.meta.slot, { pending: false });
  }, 20000);
}

function notifyFinished(id, meta) {
  if (!meta || meta.kind !== 'agent' || ctx.chef?.atWork(meta)) return;
  send('agent:finished', { ...meta, id });
  notifyDesktop(`${meta.name} #${meta.number} a terminé sa tâche.`, 'agent:open', { id, projectId: meta.projectId });
}

// The team requests of a project, read while it is open. Not in a shared project the person has not looked at yet: a
// request file from someone else would start an agent by itself.
function watchProject(projectId) {
  const project = projects.get(projectId);
  if (!project || projects.untrustedImport(project)) return;
  team.watch(projectId, requesterTag);
  // The history starts now, before the first task (quietly when Git is missing).
  if (process.env.BRIQUE_NO_VERSIONS) return;
  versions.open(project);
  ctx.assemblage.tidy(project, agentRecords.read(project).filter((r) => r.teamName).map((r) => r.espace).filter(Boolean)).catch(log.catcher('espaces'));
}

// Before the folder goes to the Recycle Bin: what Brique watches inside holds it.
function unwatchProject(projectId) {
  stopWatching(projectId, [team?.inboxes]);
}

// Getters: the services are made later (app.whenReady, startRemote), so a handler reads them when it runs.
const ctx = createContext({
  get win() { return win; },
  get terminals() { return terminals; },
  get delivery() { return delivery; },
  get secrets() { return secrets; },
  get voice() { return voice; },
  get whisper() { return whisper; },
  get taskLog() { return taskLog; },
  get mcpBridge() { return mcpBridge; },
  get versions() { return versions; },
  get equipe() { return equipe; },
  get team() { return team; },
  get remote() { return remote; },
  get updater() { return updater; },
  get gameTotals() { return gameTotals; },
  get currentProjectId() { return currentProjectId; },
  set currentProjectId(id) { currentProjectId = id; },
  showGame,
  hideGame,
  isShown,
  shownGames,
  prefs,
  awaitingReport,
  // The projects being deleted now (ipc/delete-game.js): no agent starts there, they do not open.
  removing: new Set(),
  send,
  tellAgent,
  requesterTag,
  notifyDesktop,
  awake,
  agentSessions,
  sessionFor,
  watchProject,
  unwatchProject,
});

app.whenReady().then(() => {
  // The UI tests on Linux have no keyring.
  if (process.platform === 'linux' && (process.env.BRIQUE_FAKE_AGENT || process.env.BRIQUE_SCRIPT)) safeStorage.setUsePlainTextEncryption(true);
  secrets = new Secrets(app.getPath('userData'), safeStorage);
  require('./paths').setCustomPaths(prefs.get('agentPaths') || {});
  voice = new Voice();
  voice.on('event', (event) => send('voice:event', event));
  whisper = new Whisper(process.env.BRIQUE_WHISPER_DIR || path.join(app.getPath('userData'), 'whisper'));
  whisper.on('progress', (p) => send('whisper:progress', p));
  // The window may use the microphone (voice mode) and nothing else.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback, details) => {
    callback(permission === 'media' && String(details.requestingUrl || '').startsWith('file:') && (details.mediaTypes || []).every((t) => t === 'audio'));
  });
  session.defaultSession.setPermissionCheckHandler((_wc, permission, origin) => permission === 'media' && String(origin || '').startsWith('file:'));
  terminals = new Terminals();
  terminals.away = () => !process.env.BRIQUE_SCREENSHOT && !remote?.streams.size && (!win || win.isDestroyed() || !win.isVisible() || win.isMinimized());
  ctx.lastRequest = new Map(); // terminal id -> the last request typed there
  ctx.modeles = new Modeles({ file: path.join(app.getPath('userData'), 'modeles.json'), changed: (agentId) => send('modeles:changed', agentId), env: (agentId) => require('./ipc/terminals').keysFor(ctx, agentId), ...(process.env.BRIQUE_FAKE_AGENT ? { ask: process.env.BRIQUE_FAKE_MODELES ? require(process.env.BRIQUE_FAKE_MODELES) : {} } : {}) });
  ctx.limites = new Limites(ctx, { onLimit: atLimit });
  ctx.limites.start();
  ctx.taches = new Taches(ctx);
  ctx.taches.start();
  ctx.comparer = new Comparer(ctx, { archive: path.join(app.getPath('userData'), 'comparaisons.json') });
  ctx.apercu = new Apercu({
    send, hide: (text) => ctx.cles?.hide(text) ?? text,
    // An AI's copy (« projet/claude-2 ») gets the keys of its project.
    keys: ({ id }) => { const p = projects.get(String(id).split('/')[0]); return p && !projects.untrustedImport(p) ? ctx.cles?.env(p.id) || {} : {}; },
  });
  ctx.yeux = new Yeux({ apercu: ctx.apercu, dir: path.join(app.getPath('userData'), 'photos-ia'), send });
  ctx.web = new Web({ keep: (jpeg) => ctx.yeux.keep(jpeg), send });
  // A shared project not looked at yet always asks (accord.js).
  const droitsOf = (id) => {
    const meta = terminals.snapshot(id, { buffer: false })?.meta;
    const droits = meta?.droits || 'auto';
    const project = meta && projects.get(meta.projectId);
    return droits !== 'plan' && project && projects.untrustedImport(project) ? 'auto' : droits;
  };
  ctx.direct = new Direct({
    droits: droitsOf,
    canal: (id) => Boolean(terminals.snapshot(id, { buffer: false })?.canal),
    hold: (id, on) => terminals.hold(id, on),
    works: (id, on) => terminals.says(id, on),
    rules: (id, mode, body) => {
      const s = terminals.sessions.get(id);
      const project = s && projects.get(s.meta.projectId);
      if (!project) return null;
      if (project.nu) { const no = mode === 'agent' && freeOutput(body, { env: s.env, dir: project.dir, own: project.dir }); return no ? JSON.parse(no) : null; }
      const said = answer(mode, body, { dir: project.dir, env: { ...s.env, BRIQUE_COUTS: projects.costsDir(project), CLAUDE_PROJECT_DIR: placeOf(project, s.meta) } });
      const out = said ? JSON.parse(said) : null;
      const chief = mode === 'prompt' && ctx.chef.said(s.meta);
      if (!chief) return out;
      const more = out?.hookSpecificOutput;
      return { ...out, hookSpecificOutput: { ...more, hookEventName: 'UserPromptSubmit', additionalContext: [more?.additionalContext, `Brique : ${chief}.`].filter(Boolean).join('\n') } };
    },
    asked: (id, q) => { const s = terminals.snapshot(id, { buffer: false }); if (s) notifyDesktop(`${s.meta.name} #${s.meta.number} ${q.title}.`, 'agent:open', { id, projectId: s.meta.projectId }); },
    reason: (id, request) => {
      const s = terminals.snapshot(id, { buffer: false });
      const project = s && projects.get(s.meta.projectId);
      if (!project) return null;
      const place = placeOf(project, s.meta);
      const open = prefs.get('partout') === true && !projects.untrustedImport(project) ? agents.personalFolders() : [];
      const said = freeOutput(request, { env: { BRIQUE_PARTOUT: open.join(path.delimiter) }, dir: project.dir, own: place });
      return said ? JSON.parse(said).hookSpecificOutput.permissionDecisionReason : null;
    },
  });
  terminals.on('answered', ({ id }) => ctx.direct.drop(id));
  terminals.question = (id, question, done) => ctx.direct.ask(id, question, done);
  terminals.permission = (id, body, done) => ctx.direct.hook(id, body, done);
  terminals.on('forfait', ({ limits }) => noteClaude(limits));
  terminals.on('terminal', ({ id }) => { const meta = terminals.snapshot(id, { buffer: false })?.meta; if (meta) send('term:meta', { id, meta }); });
  terminals.on('modele', ({ id, meta }) => send('term:meta', { id, meta }));
  terminals.on('modeles', ({ meta, liste }) => ctx.modeles.told(meta.agentId, liste));
  terminals.on('conversation', ({ id, conversation }) => {
    const meta = terminals.snapshot(id, { buffer: false })?.meta;
    if (meta?.slot) agentRecords.patch(projects, meta.projectId, meta.slot, { sessionId: conversation });
  });
  // Between two actions: the others learn what it changed, and it learns what they said (Claude Code: from its hooks).
  terminals.on('pas', async ({ id, files }) => {
    const meta = terminals.snapshot(id, { buffer: false })?.meta;
    const place = meta && !meta.espace && projects.get(meta.projectId)?.dir;
    const changed = place ? files.slice(0, 40).map((f) => path.relative(place, path.resolve(place, f))) : [];
    for (const f of changed) if (!f.startsWith('..') && !path.isAbsolute(f)) ctx.equipe?.touche(meta.projectId, tagOf(meta), `${meta.name} #${meta.number}`, f);
    const lines = (meta?.projectId && ctx.equipe?.news(meta.projectId, tagOf(meta))) || [];
    if (lines.length && !(await terminals.glisse(id, lines.join('\n')))) delivery.push(id, lines.join(' '), { quiet: true });
  });
  terminals.on('texte', ({ id, ...piece }) => ctx.direct.wrote(id, piece));
  terminals.rules = (id, action) => {
    const meta = terminals.snapshot(id, { buffer: false })?.meta;
    const project = meta && projects.get(meta.projectId);
    if (!project) return { ask: '' };
    const askFirst = projects.untrustedImport(project);
    const said = accord({ dir: project.dir, place: placeOf(project, meta), tag: tagOf(meta), alone: Boolean(meta.seul), open: prefs.get('partout') === true && !askFirst ? agents.personalFolders() : [], askFirst }, action);
    return applyDroits(droitsOf(id), said, { command: action.command ?? null, change: Boolean(action.files && !action.lire) });
  };
  ctx.locale = new Locale({ prefs, send });
  require('./agents').setLocalModel(() => ctx.locale.chosen()?.model || null);
  ctx.assemblage = new Assemblage(ctx, new Espaces({ versions }));
  terminals.on('data', (payload) => send('term:data', payload));
  // An agent that says its sign-in expired or was refused (« Please run /login », a 401…): marked signed out, and every
  // page offers to sign it in again. The journal gets its name only (never the account).
  agents.watchSignIns(terminals, (info) => {
    log.warn('connexion-perdue', { agent: `${info.name || info.agentId}${info.number ? ` #${info.number}` : ''}`, jeu: info.projectId });
    send('agents:perdu', { ...info, parCle: info.agentId === 'gemini' || (info.agentId === 'claude' && Boolean(secrets?.has?.('anthropic'))) });
  });
  terminals.on('exit', (payload) => {
    ctx.direct.forget(payload.id);
    send('term:exit', payload);
    // An agent's CLI that stops by itself (crash, usage limit, sign-in error): its code and its last lines go to the
    // log, its record keeps the conversation it was in (agent-records.js), and a helper's chief is told at once
    // (ipc/terminals.js helperGone; its screen is still readable now).
    const snap = terminals.snapshot(payload.id, { buffer: false });
    if (snap?.meta.kind === 'agent') {
      if (payload.exitCode) notifyDesktop(snap.meta.name + ' s’est arrêté (code ' + payload.exitCode + ').', 'agent:open', { id: payload.id, projectId: snap.meta.projectId });
      log.warn('agent-arrete', { agent: `${snap.meta.name} #${snap.meta.number}`, jeu: snap.meta.projectId, code: payload.exitCode, ecran: terminals.screen(payload.id).split('\n').filter((l) => l.trim()).slice(-20).join('\n') });
    }
    agentRecords.ended(projects, snap?.meta);
    ctx.helperGone?.(payload.id, { exitCode: payload.exitCode });
    if (snap?.meta.kind === 'agent' && snap.meta.projectId) {
      try { equipe?.parti(snap.meta.projectId, tagOf(snap.meta)); } catch { /* the project is gone */ }
    }
  });
  terminals.on('trust', (payload) => send('term:trust', payload));
  terminals.on('size', (payload) => send('term:size', payload));
  // An agent asks the person (or stopped asking) while it works: « Attend ta réponse » on its pane, on every page.
  terminals.on('asking', (payload) => send('term:status', payload));
  // The requests waiting for each agent (delivery.js): the pages only show how many.
  delivery = new Delivery({ terminals, send: (id, text, opts) => require('./ipc/terminals').typeRequest(ctx, id, text, opts), held: (id) => ctx.assemblage.busy.has(id) || ctx.limites.held(id) });
  delivery.on('queue', (payload) => send('agent:queue', payload));
  // Typed, and never taken: the conversation says so and offers to send it again (ipc/fil.js).
  ctx.perdues = new Map();
  delivery.on('perdue', ({ id, text }) => { log.warn('demande-perdue', { id, ecran: log.mask(terminals.screen(id)).split('\n').filter((l) => l.trim()).slice(-6).join(' ⏎ ') }); ctx.perdues.set(id, text); });
  terminals.on('status', ({ id, status }) => { if (status !== 'ready') ctx.perdues.delete(id); });
  taskLog = new TaskLog((id) => projects.get(id));
  // An AI at its limit: another one takes over when the person chose so, else its chief knows when it comes back.
  function atLimit(id, meta, limite) {
    const { projectId } = meta;
    const hour = new Date(limite.until).toLocaleString('fr-FR', { weekday: 'long', hour: '2-digit', minute: '2-digit' });
    const wait = () => {
      const owes = awaitingReport.get(id);
      if (owes) {
        const next = meta.taille ? 'Confie-la à nouveau avec le même nom : une autre IA la prendra.' : `Elle reprend seule ${limite.said ? hour : 'dès que possible'}. Continue ce qui ne dépend pas d’elle.`;
        ctx.tellReport(projectId, owes.chief, `L’aide « ${owes.name} » a atteint la limite de son abonnement. ${next}`, { now: true });
      }
      notifyDesktop(`${meta.name} #${meta.number} a atteint sa limite${limite.said ? `, reprise ${hour}` : ''}.`, 'agent:open', { id, projectId });
    };
    if (prefs.get('relais') !== true) { wait(); return; }
    ctx.relay(id).catch((err) => { log.warn('relais', { message: err.message }); wait(); });
  }
  taskLog.on('tokens', ({ id, tokens }) => {
    ctx.taches.tokens(id, tokens);
    const meta = terminals.snapshot(id, { buffer: false })?.meta;
    if (!meta) return;
    meta.tokens = tokens;
    send('term:meta', { id, meta });
  });
  // The requests being done right in the project (no copy), until their version is saved: a version made meanwhile (another
  // agent's work arrives) holds their changes, and is signed for « Annuler » when only one is at work.
  const versionName = (entry) => `${entry.agent} : ${String(entry.request || '').replace(/\s+/g, ' ').slice(0, 120)}`;
  const direct = new Map(); // terminal id -> { projectId, by, name }
  taskLog.on('start', ({ projectId, entry, id }) => {
    const { espace, slot } = taskLog.running.get(id) || {};
    if (!espace && slot) direct.set(id, { projectId, by: `${slot} ${entry.id}`, name: versionName(entry) });
  });
  versions.working = (project) => {
    const at = [...direct].filter(([id, d]) => d.projectId === project.id && terminals.sessions.has(id));
    return at.length === 1 ? at[0][1] : null;
  };
  // A version of the game's code after each agent task, named after it (versions.js).
  const versionErrorsTold = new Set();
  taskLog.on('finish', ({ projectId, entry, id }) => {
    const project = projects.get(projectId);
    const mine = direct.get(id);
    const over = () => { if (direct.get(id) === mine) direct.delete(id); };
    // At its subscription's limit: the request is not over (limites.js).
    if (entry.status === 'done' && ctx.limites.held(id)) return;
    // An agent in its own copy: its work goes to the project from there.
    if (terminals.snapshot(id, { buffer: false })?.meta.espace) {
      const tag = tagOf(terminals.snapshot(id, { buffer: false }).meta);
      ctx.assemblage.finish(id, { project, entry }).then((state) => state !== 'encore' && mcpBridge?.workDone(project, tag, state === 'ajoute' || state === 'rien')).catch(log.catcher('github'));
      return;
    }
    if (entry.status === 'done') {
      ctx.taches.done(id, { state: 'ajoute' });
      equipe?.travail(projectId, { tag: tagOf(terminals.snapshot(id, { buffer: false })?.meta || {}) }, 'ajoute');
    }
    if (!project || process.env.BRIQUE_NO_VERSIONS) { over(); return; }
    versions.save(project, versionName(entry), mine?.by)
      .then((v) => {
        if (!v) return null;
        send('versions:changed', { projectId });
        return entry.status === 'done' ? versions.files(project, v.hash).then((files) => taskLog.files(projectId, entry.id, files)) : null;
      })
      .catch((err) => {
        log.warn('versions', { jeu: projectId, message: err.message });
        // Said to the person (once per game and session): a history that stops silently would surprise them later.
        if (!versionErrorsTold.has(projectId)) { versionErrorsTold.add(projectId); send('versions:error', { projectId, name: project.name, message: err.message }); }
      })
      .finally(over);
  });
  // The person's own edits too: a version every 15 minutes of the projects shown.
  setInterval(() => {
    if (process.env.BRIQUE_NO_VERSIONS) return;
    for (const project of shownGames().map((id) => projects.get(id)).filter(Boolean)) {
      versions.save(project, 'Modifications à la main').then((v) => { if (v) send('versions:changed', { projectId: project.id }); }).catch(() => {});
    }
  }, 15 * 60 * 1000).unref();
  gameTotals = new GameTotals({ cacheDir: path.join(app.getPath('userData'), 'totaux') });
  taskLog.on('update', (info) => send('history:update', info));
  // « L’équipe » (equipe.js): who does what among each game's agents, on a board every agent reads; written again a
  // moment after an agent starts or ends a task, takes or gives back its part, or takes a file.
  equipe = new Equipe({
    projects,
    // The ones being compared work alone: neither told of the others, nor shown to them.
    team: (projectId) => agentSessions(projectId).filter((s) => !ctx.comparer.of(s.id)).map((s) => ({
      tag: tagOf(s.meta), agent: `${s.meta.name} #${s.meta.number}`, status: s.status, since: s.busySince || null, espace: s.meta.espace || null,
      request: taskLog.running.get(s.id)?.entry?.request || '',
    })),
    onChange: (projectId) => boardLater(projectId),
    onBoard: (projectId, agents) => { const p = projects.get(projectId); if (p) memoire.refresh(p, agents); },
  });
  equipe.pilots = (projectId, text) => ctx.taches.holds(projectId, text);

  const vigie = new Vigie({
    equipe,
    agents: (projectId) => equipe.team(projectId),
    changed: (projectId, a) => ctx.assemblage.espaces.changedFiles(projects.get(projectId), a.espace),
  });
  if (!process.env.BRIQUE_NO_VERSIONS) vigie.start(() => [...new Set(terminals.list((m) => m.kind === 'agent').filter((s) => s.status === 'busy').map((s) => s.meta.projectId))]);
  const boardTimers = new Map();
  function boardLater(projectId) {
    if (!projectId || boardTimers.has(projectId)) return;
    const timer = setTimeout(() => {
      boardTimers.delete(projectId);
      try { equipe.write(projectId); } catch (err) { log.warn('equipe', { jeu: projectId, message: err.message }); }
    }, 1500);
    timer.unref?.();
    boardTimers.set(projectId, timer);
  }
  taskLog.on('start', ({ projectId }) => boardLater(projectId));
  taskLog.on('finish', ({ projectId, entry }) => {
    boardLater(projectId);
    const project = projects.get(projectId);
    const [text] = project && entry.status === 'done' ? memoire.ideas(project, [entry]) : [];
    if (text) send('memoire:idee', { projectId, text });
  });
  terminals.on('status', (payload) => {
    send('term:status', payload);
    ctx.limites.onStatus(payload.id, payload.status);
    if (payload.status === 'exited') { ctx.taches.gone(payload.id); ctx.comparer.gone(payload.id); }
    taskLog.onStatus(payload.id, payload.status, terminals.snapshot(payload.id, { buffer: false })?.meta);
    const statusMeta = terminals.snapshot(payload.id, { buffer: false })?.meta;
    if (statusMeta?.kind === 'agent') boardLater(statusMeta.projectId);
    if (payload.finished) {
      const meta = terminals.snapshot(payload.id, { buffer: false })?.meta;
      notifyFinished(payload.id, meta);
      if (meta?.teamName) checkReport(payload.id);
    }
    if (payload.status === 'ready' && !payload.asking) ctx.chef.over(payload.id);
  });

  // A long Claude conversation whose memory note is written starts again (Réglages). Brique typed /clear:
  // « Reprendre » must not reopen the long conversation (agent-records.js cleared).
  freshConversation.watch({
    terminals, getProject: (id) => projects.get(id), enabled: () => claudeSettings(ctx).fresh, busy: (id) => Boolean(delivery?.active(id)),
    send: (channel, payload) => {
      if (channel === 'conversation:reset') agentRecords.cleared(projects, terminals.snapshot(payload.sessionId, { buffer: false })?.meta);
      send(channel, payload);
    },
  });

  team = new Team({ projects });
  // Handled here once (ipc/terminals.js), not by the pages: each open page used to start its own helper. A helper the
  // chief closes itself ({"fermer": true}) no longer owes a report: closed without a « gone » note (closeAgent).
  team.on('request', (info) => ctx.teamRequest(info));
  team.on('report', ({ projectId, name, chief: asked, text }) => {
    const helper = agentSessions(projectId).find((s) => s.meta.teamName === name);
    const chief = (helper && awaitingReport.get(helper.id)?.chief) || asked;
    if (helper) awaitingReport.delete(helper.id);
    // Reported: no unfinished task for « Reprendre » to bring back.
    if (helper) agentRecords.patch(projects, projectId, helper.meta.slot, { pending: false });
    const tell = (more) => ctx.tellReport(projectId, chief, `Rapport de l’aide « ${name} »${helper ? ` (${helper.meta.name} #${helper.meta.number})` : ''} : ${text}${more ? ` ${more}` : ''}`);
    if (helper) ctx.assemblage.report(helper.id, tell);
    else tell('');
    send('team:report', { projectId, name, helperId: helper?.id || null });
  });
  team.on('error', ({ projectId, error }) => {
    send('team:error', { projectId, error });
    log.warn('equipe', { jeu: projectId, message: error });
    tellAgent(projectId, requesterTag(projectId), `Brique n’a pas pu lire ta demande d’équipe : ${error} Corrige le fichier (voir .brique/guides/equipe.md).`);
  });

  // Only the installed app updates itself, never a test run.
  const updates = app.isPackaged && !process.env.BRIQUE_SCREENSHOT;
  updater = new Updater({ load: () => require('electron-updater').autoUpdater, enabled: updates, log, currentVersion: app.getVersion(), beforeInstall: () => shutdown() });
  updater.on('state', (s) => send('update:state', s));

  ctx.asks = new Asks({ projects });
  ctx.asks.on('update', ({ projectId }) => send('asks:update', { projectId }));
  registerAll(ctx);
  ctx.services = new Services({
    prefs, secrets, send, open: openPage, onList: () => mcpBridge?.write(),
    ask: (asked) => {
      const yes = ctx.github.accords.ask(asked);
      notifyDesktop(`${asked.agent || 'Une IA'} attend ton accord.`);
      return yes;
    },
  });
  ctx.cles.on('asked', (a) => notifyDesktop(`${a.agent || 'Une IA'} a besoin de ta clé ${a.name}.`));
  mcpBridge = new McpBridge({
    projects, equipe, log, services: ctx.services, cles: ctx.cles, yeux: ctx.yeux, web: ctx.web, direct: ctx.direct, asks: ctx.asks, github: ctx.github, file: process.env.BRIQUE_PONT_FILE,
    agentName: (projectId, tag) => {
      const s = terminals.list((m) => m.kind === 'agent' && m.projectId === projectId).find((x) => tagOf(x.meta) === tag);
      return s ? `${s.meta.name} #${s.meta.number}` : null;
    },
    // An AI that does not pass its tag to its MCP servers: known by the folder it works in, when it is alone there.
    agentIn: (project, dir) => {
      const there = agentSessions(project.id).filter((s) => path.resolve(placeOf(project, s.meta)) === path.resolve(dir));
      return there.length === 1 ? tagOf(there[0].meta) : null;
    },
    agentDir: (project, tag) => { const s = agentSessions(project.id).find((x) => tagOf(x.meta) === tag); return s?.meta.espace ? placeOf(project, s.meta) : null; },
    terminalOf: (projectId, tag) => agentSessions(projectId).find((x) => tagOf(x.meta) === tag)?.id,
    droits: (projectId, tag) => agentSessions(projectId).find((x) => tagOf(x.meta) === tag)?.meta.droits,
    confier: (project, tag, args) => ctx.chef.confier(project, tag, args),
    refuses: (projectId, tag, tool, args) => {
      const id = agentSessions(projectId).find((x) => tagOf(x.meta) === tag)?.id;
      if (ctx.taches.missionFor(id) && ['github', 'equipe'].includes(tool)) return 'Autopilot : garde le travail dans ta copie. La personne décide de la publication.';
      return ctx.comparer.refuses(id, tool, args);
    },
    said: (project, tag, text) => { const s = agentSessions(project.id).find((x) => tagOf(x.meta) === tag); if (s) taskLog.said(s.id, text); },
    onMemory: (project) => boardLater(project.id),
    notifyGithub: (texte) => notifyDesktop(texte),
    avis: (project, tag, question) => ctx.assemblage.avis(project, agentSessions(project.id).find((x) => tagOf(x.meta) === tag)?.meta, question),
    notify: (ask, project) => notifyDesktop(`À valider : ${ask.question}`, 'asks:open', { projectId: project?.id, id: ask.id }),
  });
  mcpBridge.start().catch(log.catcher('mcp-brique'));
  createWindow();
  startRemote();
  setTimeout(() => updater.start(), 8000).unref();
});

// "Accès depuis la tablette" (remote.js): off until turned on in Réglages, remembered across restarts.
function startRemote() {
  remote = new RemoteServer({
    appDir: app.getAppPath(),
    preloadFile: path.join(__dirname, 'preload.js'),
    invoke: async (channel, args) => {
      // An install or sign-in terminal is the PC's: a device neither reads, types into nor closes it.
      if (/^term:(snapshot|send|kill)$/.test(channel)) {
        const s = terminals.sessions?.get(args[0]);
        if (s && s.meta?.kind !== 'agent') return { ok: false, error: 'Ça se fait sur le PC, pas depuis un autre appareil.' };
      }
      return (ctx.channels.get(channel) || (async () => ({ ok: false, error: 'Inconnu.' })))(...args);
    },
    fire: (channel, args, from) => ctx.sendChannels.get(channel)?.(args, from),
    store: { get: () => prefs.get('remote') || {}, set: (data) => prefs.set('remote', data) },
    allowLocal: Boolean(process.env.BRIQUE_REMOTE_LOCAL),
    port: Number(process.env.BRIQUE_REMOTE_PORT) || undefined,
  });
  remote.on('change', () => { if (win && !win.isDestroyed()) win.webContents.send('remote:status', remote.status()); });
  // A tablet page closed: the agents it sized take the size of a page still showing them, and its game is no longer
  // shown there (the page says it again once back online).
  remote.on('gone', (page) => {
    terminals?.release(page);
    shownBy.delete(page);
  });
  const tell = (body) => {
    if (Notification.isSupported()) new Notification({ title: 'Brique Code', body }).show();
  };
  remote.on('paired', (device) => tell(`Nouvel appareil connecté à Brique : ${device.name}. Si ce n’est pas toi, retire-le dans Réglages.`));
  remote.on('alert', tell);
  // Tailscale may start after Brique: keep trying while the setting is on.
  const tryStart = () => {
    if (!(prefs.get('remote') || {}).on || remote.servers.length) return;
    remote.start().catch(log.catcher('tablette'));
  };
  tryStart();
  setInterval(tryStart, 30000).unref();
}

// A second Brique was started (double click on the shortcut again): it quit at once, this one comes to the front.
app.on('second-instance', () => {
  log.info('deuxieme-brique', { message: 'Brique a été lancée une deuxième fois : elle s’est fermée, celle-ci passe devant.' });
  // Screenshot tests keep their window hidden.
  if (!win || win.isDestroyed() || process.env.BRIQUE_SCREENSHOT) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
});

// Everything Brique runs, stopped (once): when its window closes, and before an update's installer quits it.
let shuttingDown = null;
function shutdown() {
  if (!shuttingDown) shuttingDown = shutdownSteps();
  return shuttingDown;
}

async function shutdownSteps() {
  taskLog?.stopAll();
  team?.stop();
  delivery?.stop();
  voice?.stop();
  remote?.stop();
  whisper?.stopServer();
  terminals?.killAll();
  ctx.yeux?.closeAll();
  ctx.web?.closeAll();
  ctx.apercu?.stopAll();
  mcpBridge?.stop();
  ctx.services?.stop();
}

app.on('window-all-closed', async () => {
  await shutdown();
  app.quit();
});
