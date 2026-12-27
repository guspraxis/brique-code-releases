// Terminals (agents, install and sign-in helpers), the requests waiting for an agent (../delivery.js) and the team
// (chief + helpers). Agents are started, closed and restarted here, never in one page only: every page (the PC
// window, tablets) learns it from 'term:started' / 'term:closed' / 'term:meta', and the chief's team requests are
// handled here once, whatever pages are open and whatever game they show. Each agent's record (role, team name,
// number, conversation) is kept here too, for « Reprendre » and « Relancer » (../agent-records.js).
const os = require('os');
const agents = require('../agents');
const projects = require('../projects');
const records = require('../agent-records');
const { helperBrief, nextTaskBrief, teamName, planRequest, goneMessage } = require('../team');
const orchestre = require('./orchestre');
const { leads, real, chiefSaid } = orchestre;
const { tagOf, writeBudget, claudeSettings } = require('../app-helpers');
const freshConversation = require('../fresh-conversation');
const { forgetSession, taskId } = require('../task-log');
const { typedText: lettersIn } = require('../terminals');
const log = require('../log');
const { placeOf } = require('../espaces');
const { relayBrief, carriesOn, usage } = require('../limites');
const modeles = require('../modeles');
const { isDroits, chosenDroits, PLAN_ASKED } = require('../droits');

// The kind of agent a helper gets when the one asked for is not installed, in this order.
const PREFERRED = ['claude', 'codex', 'gemini', 'opencode'];

// How long a « Reprendre » holds its game when its screen never says it is done (window closed, tablet offline).
const RESUME_WAIT = 30000;

// The same request for the same agent within this long of the last one is the same click, typed once (agent:ask).
const ASK_AGAIN_MS = 3000;

// These two act without asking: refused in a shared project not looked at yet (projects.untrustedImport).
const ASK_LESS = ['agy', 'opencode'];

// wanted: the number the agent had (« Reprendre », « Relancer »): its tag in request files and team messages stays the
// same, when no other agent of the game has it now.
function agentLabel(terminals, projectId, agentId, wanted = null) {
  const numbers = terminals.list((m) => m.projectId === projectId && m.kind === 'agent').map((s) => s.meta.number);
  const agent = agents.byId(agentId);
  const number = Number.isInteger(wanted) && wanted > 0 && !numbers.includes(wanted) ? wanted : Math.max(0, ...numbers) + 1;
  return { number, name: agent ? agent.name : agentId, color: agent ? agent.color : '#999' };
}

// Types a request into an agent like the person would, then writes its line in the history. A slash command (« /clear »)
// has no line, and « Reprendre » will not reopen the conversation it leaves. quiet: a note of Brique's (delivery.js).
// Resolves false when the agent is gone. stillOk: given by delivery.js, which gets 'plus-tard' while the project is in
// « Pause » or the person types there.
async function typeRequest(ctx, id, text, { quiet = false, stillOk = null } = {}) {
  const meta = ctx.terminals.snapshot(id, { buffer: false })?.meta;
  const paused = () => Boolean(stillOk && meta?.projectId && ctx.isPaused?.(meta.projectId));
  if (paused()) return 'plus-tard';
  used(ctx, id);
  if (/^\s*\//.test(String(text))) {
    if (meta && records.NEW_CHAT[meta.agentId] === String(text).trim()) records.cleared(projects, meta);
    return typeNow(ctx, id, text);
  }
  if (meta?.espace) await ctx.assemblage?.follow(meta);
  // Going on after a limit is still the same request; a note from Brique is not one.
  const shown = (carriesOn(text) && ctx.lastRequest?.get(id)) || String(text);
  if (!quiet || !ctx.lastRequest?.has(id)) ctx.lastRequest?.set(id, shown);
  if (stillOk && !stillOk()) return 'plus-tard';
  const task = quiet ? { id: taskId(id, { byBrique: true }), snapshot: null } : null;
  ctx.taskLog.noteRequest(id, shown, task);
  return typeNow(ctx, id, quiet ? text : `${text}${teamNews(ctx, meta, text)}`);
}

// Claude reads it from Brique's hooks; the other AIs at the end of the request (../equipe.js suite).
function teamNews(ctx, meta, text) {
  if (meta?.kind !== 'agent' || meta.agentId === 'claude' || !meta.projectId || projects.get(meta.projectId)?.nu) return '';
  const chief = chiefSaid(ctx, meta);
  const plan = `${meta.droits === 'plan' ? ` (Brique : ${PLAN_ASKED}.)` : ''}${chief && ` (Brique : ${chief}.)`}`;
  try { return `${plan}${ctx.equipe?.suite(meta.projectId, tagOf(meta), text) || ''}`; } catch { return plan; }
}

// true once the line and its Enter are really typed (terminals.js typeLine), false when the agent is gone or stopped
// before: the request then waits for « Relancer » (delivery.js) instead of being counted as sent.
async function typeNow(ctx, id, text) {
  const typed = ctx.terminals.typeLine ? ctx.terminals.typeLine(id, text) : ctx.terminals.send(id, text);
  return typed === false ? false : Boolean(await typed);
}

// What a page needs to show an agent (cols, rows: its real size, maybe another page's; asking: its CLI asks the person).
function view(ctx, s) {
  const snap = ctx.terminals.snapshot(s.id, { buffer: false });
  return {
    id: s.id, meta: s.meta, status: s.status, trust: Boolean(s.trust), asking: Boolean(s.asking), pending: ctx.delivery?.pending(s.id) || 0, queue: ctx.delivery?.waiting(s.id) || [],
    cols: snap?.cols, rows: snap?.rows,
  };
}

// Starts an agent in a game; team: the name of a helper (the chief asked for it, or « Reprendre » brings it back).
// slot + resume: an agent of the game's records brought back in its own conversation; role: its saved role.
// The chief is decided here: the first agent of a game is its chief (unless it is a team helper), and two pages
// starting agents at once never make two chiefs.
// « Garde-fou mémoire »: a new agent waits while the PC is short of memory (each agent's program takes a few hundred
// MB), and starts by itself once there is room again; after 3 minutes it starts anyway. The first agent never waits.
const memoryMin = (total = os.totalmem()) => Math.max(512 * 1024 * 1024, total * 0.05);
// Whether a new agent must wait now (false most of the time: then it starts at once, with no extra wait at all).
function shortOfMemory(ctx, { freemem = os.freemem, totalmem = os.totalmem } = {}) {
  // Brique's own tests (fake agents, node --test) start agents on purpose, whatever this PC has free.
  if ((process.env.BRIQUE_FAKE_AGENT || process.env.NODE_TEST_CONTEXT) && !ctx.testMemory) return false;
  if (typeof ctx.terminals?.list !== 'function') return false;
  const running = ctx.terminals.list((m) => m.kind === 'agent').filter((s) => s.status !== 'exited').length;
  return running > 0 && freemem() < memoryMin(totalmem());
}

async function roomForAgent(ctx, projectId, { freemem = os.freemem, totalmem = os.totalmem, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), maxMs = 180000, now = Date.now, onWait = () => {} } = {}) {
  const enough = () => freemem() >= memoryMin(totalmem());
  if (!shortOfMemory(ctx, { freemem, totalmem })) return true;
  ctx.send('term:memory', { projectId, waiting: true, freeMb: Math.round(freemem() / 1048576) });
  const end = now() + maxMs;
  while (now() < end) {
    onWait();
    await sleep(3000);
    if (enough()) { ctx.send('term:memory', { projectId, waiting: false }); return true; }
  }
  ctx.send('term:memory', { projectId, waiting: false, late: true });
  return false;
}

function conversationOf(project, slot) {
  const record = project && records.read(project).find((r) => r.slot === slot);
  return record ? records.currentSessionId(project.dir, record) : null;
}

// An AI works in the project's folder. In its own copy (../assemblage.js): the ones that work side by side on tasks (team),
// all of them with manual approval, the one the person wants there (copie), and the one that takes over a copy left with
// work (copy). A promise only for these.
function startAgent(ctx, opts) {
  const project = projects.get(opts.projectId);
  // An old conversation opened again: it goes on in the project itself, where it was had.
  if (opts.conversation) {
    const open = ctx.agentSessions(opts.projectId).find((s) => s.meta.agentId === opts.agentId && s.status !== 'exited'
      && conversationOf(project, s.meta.slot) === opts.conversation);
    return open ? { ...view(ctx, open), reused: true } : startAgentFor(ctx, { ...opts, resume: true, slot: null });
  }
  const { assemblage } = ctx;
  if (!project || !assemblage || !agents.catalog().some((a) => a.id === opts.agentId && a.installed)) return startAgentFor(ctx, opts);
  const list = records.read(project);
  const known = opts.slot && opts.resume ? list.find((r) => r.slot === opts.slot && r.agentId === opts.agentId) : null;
  const wanted = opts.copy || known?.espace || null;
  const shared = !opts.team && !opts.seul && !opts.copie && !known?.copie && !assemblage.manual();
  if (!wanted && (shared || (known && !known.copie && !opts.seul && !assemblage.manual()))) return startAgentFor(ctx, opts);
  if (wanted && assemblage.running(project.id, wanted)) {
    if (opts.slot && ctx.agentSessions(project.id).some((s) => s.meta.slot === opts.slot && s.meta.espace === wanted)) return startAgentFor(ctx, opts);
    throw new Error('Une IA travaille déjà dans cette copie.');
  }
  if (shared && !opts.copy) return assemblage.leave(project, wanted).then((gone) => (gone ? startAgentFor(ctx, opts) : ownCopy(ctx, project, opts, wanted, list)));
  return ownCopy(ctx, project, opts, wanted, list);
}

function ownCopy(ctx, project, opts, wanted, list) {
  const known = opts.slot && list.find((r) => r.slot === opts.slot);
  projects.writeAgentFiles(project);
  return ctx.assemblage.place(project, { wanted, alone: opts.seul || opts.copie || known?.copie, used: list.map((r) => r.espace).filter(Boolean), agentId: opts.agentId })
    .then((espace) => startAgentFor(ctx, { ...opts, espace }));
}

function startAgentFor(ctx, { projectId, agentId, resume = false, slot = null, role: wantedRole = null, team = null, espace = null, reglage: wantedReglage = null, droits: wantedDroits = null, conversation = null, prete = false, seul = false, copie = false, cols, rows }) {
  // « Supprimer ce projet » is stopping its agents (ipc/delete-game.js): a new one would hold the folder.
  if (ctx.removing?.has(String(projectId))) throw new Error('Ce projet est en train d’être supprimé.');
  const project = projects.get(projectId);
  if (!project) throw new Error('Projet introuvable.');
  // A shared game not looked at yet: they wait for « J’ai regardé ce projet ».
  if (ASK_LESS.includes(agentId) && projects.untrustedImport(project)) {
    throw new Error(`${agents.byId(agentId).name} peut agir sans te demander. Ce projet vient d’une autre personne : lance plutôt Claude Code, Codex ou Gemini, qui te demandent avant d’agir, ou clique d’abord « J’ai regardé ce projet » en haut.`);
  }
  // That agent already runs (« Reprendre » pressed twice, or on the PC and the tablet together): the same one again,
  // never a second program in its conversation (twice the cost). reused: the page shows it as it is.
  const running = slot ? ctx.terminals.list((m) => m.kind === 'agent' && m.projectId === projectId && m.slot === slot)
    .find((s) => s.status !== 'exited') : null;
  if (running) return { ...view(ctx, running), reused: true };
  if (!espace && ctx.assemblage?.manual()) throw new Error('La validation manuelle exige une copie. Relance cette IA.');
  projects.writeAgentFiles(project);
  const { prefs } = ctx;
  const list = records.read(project);
  const known = slot ? list.find((r) => r.slot === slot && r.agentId === agentId) || null : null;
  if (conversation && !/^[0-9a-f-]{8,64}$/i.test(conversation)) throw new Error('Conversation inconnue.');
  const record = { ...(known || { slot: records.newSlot(), agentId, sessionId: conversation || undefined }), espace: espace || undefined, ...(copie ? { copie: true } : {}) };
  const hasChief = ctx.agentSessions(projectId).some((s) => s.meta.role === 'main');
  const role = hasChief ? 'helper' : wantedRole ? (wantedRole === 'main' ? 'main' : 'helper') : team ? 'helper' : 'main';
  const start = records.startSession(project, { ...record, role }, { resume: Boolean(resume), all: list });
  const reglage = modeles.clean(wantedReglage || known?.reglage || modeles.chosen(prefs, agentId));
  // Nobody reads the plan of a helper or of a task: they do the work.
  if (team || seul || project.essai) delete reglage.orchestre;
  const asked = [wantedDroits, known?.droits].find(isDroits) || chosenDroits(prefs);
  const droits = asked === 'plan' && (team || seul) ? 'auto' : asked;
  const command = agents.launchCommand(agentId, project, {
    droits: projects.untrustedImport(project) ? 'demander' : droits,
    resume: start.resume, sessionId: start.sessionId, reglage: real(ctx, agentId, reglage), reglageChanged: Boolean(known?.reglage && !modeles.same(known.reglage, reglage)), fresh: claudeSettings(ctx).fresh, espace, partout: prefs.get('partout') === true,
  });
  if (!command) throw new Error(`${agents.byId(agentId)?.name || 'Cet agent'} n’est pas installé. Va dans « Connexions ».`);
  if (agentId === 'gemini' && !process.env.BRIQUE_FAKE_AGENT) {
    // Google no longer accepts personal sign-in for Gemini CLI ("IneligibleTierError ... migrate to Antigravity"):
    // only the saved API key works (also as GOOGLE_API_KEY, which wins over GEMINI_API_KEY if set elsewhere). The game folder is Brique's own: trust it, or Gemini CLI ignores its
    // .gemini/settings.json (API key auth) and falls back to the refused Google sign-in.
    if (!ctx.secrets.get('gemini')) throw new Error('Gemini a besoin de ta clé API : « Connexions » › Gemini › Ajouter ma clé (gratuite sur Google AI Studio). Avec ton compte Google, Antigravity marche sans clé.');
    command.env = { ...(command.env || {}), ...keysFor(ctx, 'gemini') };
  }
  if (agentId === 'opencode') command.env = { ...(command.env || {}), ...ctx.locale?.env() };
  if (agentId === 'claude' && !process.env.BRIQUE_FAKE_AGENT) {
    // With a saved API key, Claude Code bills the key instead of a subscription. Claude Code asks once whether to use it.
    command.env = { ...(command.env || {}), ...keysFor(ctx, 'claude') };
    writeBudget(ctx);
  }
  const meta = { kind: 'agent', projectId, agentId, role, reglage, droits, slot: record.slot, ...agentLabel(ctx.terminals, projectId, agentId, known?.number) };
  meta.tag = tagOf(meta);
  // « Relancer »: the same agent goes on counting its tokens.
  if (ctx.taskLog?.tokens?.has(record.slot)) meta.tokens = ctx.taskLog.tokens.get(record.slot);
  if (team) meta.teamName = teamName(team);
  if (team && known?.taille) Object.assign(meta, { taille: known.taille, modeleNom: known.modeleNom, chef: known.chef });
  if (espace) meta.espace = espace;
  if (seul) meta.seul = true;
  if (prefs.get('canal') === false) delete command.canal;
  // BRIQUE_SLOT: the game hook notes there which conversation this agent is in (agent-hook.js noteSession).
  // BRIQUE_TAG: the hook gives it to the agent, which signs its requests with it (agent-hook.js noteTerminal).
  command.env = { ...(command.env || {}), BRIQUE_SLOT: record.slot, BRIQUE_TAG: meta.tag, ...(seul ? { BRIQUE_SEUL: '1' } : {}), ...(agentId === 'claude' ? { BRIQUE_JETON: ctx.mcpBridge?.token || '' } : {}) };
  // Codex gives its MCP servers only the variables of their config: the tag goes in Brique's server env too (its MCP
  // copy sends it, Brique shows « Codex #1 » in the queue).
  if (Array.isArray(command.args) && /^[\w-]+$/.test(meta.tag)) {
    const key = 'mcp_servers.Brique.env={';
    const tagged = (args) => args.map((a) => (typeof a === 'string' && a.startsWith(key) ? a.replace(key, `${key}BRIQUE_TAG='${meta.tag}',`) : a));
    command.args = tagged(command.args);
    if (command.canal) command.canal.args = tagged(command.canal.args);
  }
  const started = ctx.terminals.start({ command, cwd: placeOf(project, record), cols, rows, meta });
  freshConversation.forget(project.dir, started.id);
  // Terminal ids start again with each Brique: a transcript note of an earlier run is not this agent's (task-log.js).
  forgetSession(project.dir, started.id);
  if (agentId === 'claude') records.noteStart(project.dir, record, start.sessionId);
  const startedAt = Date.now();
  // Saved once it started (a CLI that cannot start leaves the list as it was). A new agent, not a resumed one: the
  // agents of an earlier run that were not brought back are gone for good, as « Reprendre » no longer applies.
  const save = () => {
    const here = new Set(ctx.terminals.list((m) => m.projectId === projectId && m.kind === 'agent').map((s) => s.meta.slot));
    records.change(projects, projectId, (saved) => [
    // A paused session (« Pause ») stays until « Reprendre la session » or « Supprimer », even when an agent starts.
    // While « Reprendre » starts its agents, a helper the chief asks for meanwhile never drops the ones still to start.
    ...saved.filter((r) => r.slot !== record.slot && (slot || here.has(r.slot) || r.pausedAt || ctx.isResuming?.(projectId))),
    {
      ...(known || {}), slot: record.slot, agentId, role, reglage: meta.reglage, droits: meta.droits, teamName: meta.teamName || undefined, number: meta.number, espace: record.espace, copie: record.copie,
      sessionId: ctx.terminals.conversation?.(started.id) || start.sessionId || (agentId === 'codex' && start.resume ? record.sessionId : undefined) || undefined,
      startedAt, endedAt: undefined, closedAt: undefined, clearedAt: undefined, legacy: undefined, pausedAt: undefined,
    },
    ]);
  };
  // Ready before it is needed: in no list until its first request.
  if (prete) { meta.prete = true; ctx.pretes.set(started.id, save); } else save();
  const shown = view(ctx, { ...started, status: 'starting' });
  ctx.send('term:started', shown);
  return shown;
}

// The person's own API key for that AI, when there is one.
function keysFor(ctx, agentId) {
  const key = process.env.BRIQUE_FAKE_AGENT ? null : ctx.secrets.get({ gemini: 'gemini', claude: 'anthropic' }[agentId]);
  if (!key) return {};
  if (agentId === 'claude') return { ANTHROPIC_API_KEY: key };
  return { GEMINI_API_KEY: key, GOOGLE_API_KEY: key, GEMINI_DEFAULT_AUTH_TYPE: 'gemini-api-key', GEMINI_CLI_TRUST_WORKSPACE: 'true' };
}

// The AIs that can take over from that kind: installed, signed in, not at their own limit.
function relays(ctx, project, agentId) {
  const ready = agents.catalog().filter((a) => a.installed && a.id !== agentId && (a.id !== 'gemini' || process.env.BRIQUE_FAKE_AGENT || ctx.secrets.has('gemini')) && agents.knownLoginStatus(a.id) !== false
    && !ctx.limites.limited(a.id) && !(ASK_LESS.includes(a.id) && project && projects.untrustedImport(project))).map((a) => a.id);
  return [...PREFERRED.filter((id) => ready.includes(id)), ...ready.filter((id) => !PREFERRED.includes(id))];
}

// An agent Brique stops for good: a closed terminal says no 'exit' (terminals.js kill), so its part of the team's work
// is freed here (equipe.js), never kept against the other agents' edits.
function teamGone(ctx, meta) {
  if (meta?.kind !== 'agent' || !meta.projectId) return;
  const tag = tagOf(meta);
  ctx.yeux?.leave(`${meta.projectId}/${tag}`);
  ctx.web?.leave(`${meta.projectId}/${tag}`);
  try { ctx.mcpBridge?.equipe?.parti(meta.projectId, tag); } catch { /* the game is gone */ }
}

// One agent stopped for good (closed by the person, or by its chief's {"fermer": true}): what waited for it goes,
// every page forgets it, and a chief that leaves hands its role to the oldest agent left (one of the person's own
// first, then the lowest number), so requesterTag and sessionFor follow the same chief as the pages. Its record goes
// too, except a chief left alone (its conversation is the one to resume).
function closeAgent(ctx, id) {
  const snap = ctx.terminals.snapshot(id, { buffer: false });
  // The helpers it leads go with it.
  if (snap?.meta?.kind === 'agent' && !snap.meta.teamName) for (const s of ctx.agentSessions(snap.meta.projectId)) if (s.meta.taille && s.meta.chef === tagOf(snap.meta)) closeAgent(ctx, s.id);
  ctx.taskLog.finish(id, 'stopped');
  ctx.delivery.drop(id);
  ctx.awaitingReport.delete(id);
  ctx.limites?.clear(id);
  ctx.taches?.gone(id);
  ctx.comparer?.gone(id);
  ctx.direct?.forget(id);
  ctx.pretes?.delete(id);
  const killed = ctx.terminals.kill(id);
  ctx.send('term:closed', { id });
  if (snap?.meta?.kind === 'agent') {
    teamGone(ctx, snap.meta);
    const { projectId } = snap.meta;
    let heir = null;
    if (snap.meta.role === 'main') {
      heir = ctx.agentSessions(projectId).filter((s) => s.id !== id)
        .sort((a, b) => Boolean(a.meta.teamName) - Boolean(b.meta.teamName) || a.meta.number - b.meta.number)[0] || null;
      if (heir) {
        // The new chief is no helper any more: no report owed to the old chief, no name a {"fermer": true} could close.
        heir.meta.role = 'main';
        delete heir.meta.teamName;
        ctx.awaitingReport.delete(heir.id);
        ctx.send('term:meta', { id: heir.id, meta: heir.meta });
      }
    }
    records.closed(projects, snap.meta, heir?.meta || null);
    const project = snap.meta.espace && projects.get(projectId);
    if (project && ctx.assemblage) Promise.resolve(killed).catch(() => {}).then(() => ctx.assemblage.leave(project, snap.meta.espace));
  }
  return killed;
}

// ---- An AI started before it is needed (« IA prête d'avance ») ----
// Used for the first time: an agent like the others from now on.
function used(ctx, id) {
  const save = ctx.pretes?.get(id);
  if (!save) return;
  ctx.pretes.delete(id);
  const meta = ctx.terminals.snapshot(id, { buffer: false })?.meta;
  if (!meta) return;
  delete meta.prete;
  save();
  ctx.send('term:meta', { id, meta });
}

// Never used: closed when another project opens, or another AI is chosen in this one.
async function putAway(ctx, which) {
  for (const id of [...ctx.pretes.keys()]) {
    const meta = ctx.terminals.snapshot(id, { buffer: false })?.meta;
    if (meta && !which(meta)) continue;
    ctx.pretes.delete(id);
    if (meta) await closeAgent(ctx, id);
  }
}

// Without their channel, they start again in their conversation to change.
const AGAIN = ['claude', 'codex', 'agy'];
const ROOM = 1.5 * 1024 * 1024 * 1024;
// The AIs that can be ready in a project: the last one that was its chief, else the usual ones.
function toPrepare(ctx, project) {
  if (ctx.prefs.get('avance') === false || ctx.isPaused(project.id) || ctx.isResuming(project.id)) return null;
  if (process.env.BRIQUE_FAKE_AGENT ? !process.env.BRIQUE_AVANCE : os.freemem() < ROOM) return null;
  if (projects.untrustedImport(project) || ctx.assemblage?.manual() || ctx.agentSessions(project.id).length) return null;
  const list = records.read(project);
  if (list.some((r) => r.pausedAt)) return null;
  const last = [...list].reverse().find((r) => r.role === 'main')?.agentId;
  return (last ? [last] : ['claude', 'codex']).filter((id) => ['claude', 'codex'].includes(id) && agents.catalog().some((a) => a.id === id && a.installed));
}

async function prepare(ctx, project, size) {
  for (const id of toPrepare(ctx, project) || []) {
    const signed = process.env.BRIQUE_FAKE_AGENT || (id === 'claude' && ctx.secrets.has('anthropic')) || (await agents.loginInfo(id).catch(() => null))?.ok === true;
    // Meanwhile the person may have started one, or left.
    if (signed && ctx.isShown(project.id) && toPrepare(ctx, project)) return startAgent(ctx, { ...size, projectId: project.id, agentId: id, prete: true });
  }
  return null;
}

function register(ctx) {
  const { handle, listen, send, tellAgent } = ctx;
  ctx.failed = new Map(); // AI -> when one of its helpers stopped by itself
  ctx.pretes = new Map(); // terminal id -> what puts it in its project's list

  // A helper stopped before its report (closed: by the person; else its CLI stopped by itself, with exitCode, main.js):
  // its chief is told at once, with its last answer or the end of its screen (read before the terminal goes), instead
  // of waiting for a report that never comes. A helper its chief closed itself ({"fermer": true}) owes no report.
  ctx.helperGone = (id, { exitCode = null, closed = false } = {}) => {
    const waiting = ctx.awaitingReport.get(id);
    if (!waiting) return;
    ctx.awaitingReport.delete(id);
    const meta = ctx.terminals.snapshot(id, { buffer: false })?.meta;
    log.warn('aide-arretee', { aide: waiting.name, terminal: id, code: exitCode, fermee: closed });
    if (!closed && meta) ctx.failed.set(meta.agentId, Date.now());
    ctx.tellReport(waiting.projectId, waiting.chief, goneMessage({
      name: waiting.name, tag: meta ? tagOf(meta) : id, exitCode, closed, lastWords: meta?.lastWords, screen: ctx.terminals.screen(id),
    }), { now: true });
  };

  // « Pause » of a game: when it was asked (an agent start that waited for memory since before it does not start), and
  // while it lasts no helper asked by a chief starts (the chief stops too). Cleared by « Reprendre », « Supprimer », or
  // an agent the person starts.
  const pausedAt = new Map(); // projectId -> time of the « Pause »
  ctx.isPaused = (projectId) => pausedAt.has(projectId);
  handle('term:prepare', async (projectId, size = {}) => {
    await putAway(ctx, (meta) => meta.projectId !== projectId && !ctx.isShown(meta.projectId));
    const project = projects.get(projectId);
    return project ? prepare(ctx, project, size) : null;
  });
  handle('term:avance', (on) => {
    if (typeof on === 'boolean') { ctx.prefs.set('avance', on); if (!on) putAway(ctx, () => true); }
    return ctx.prefs.get('avance') !== false;
  });
  const startOne = (opts) => {
    const asked = Date.now();
    const spare = [...ctx.pretes.keys()].map((id) => ctx.agentSessions(opts?.projectId).find((s) => s.id === id)).find(Boolean);
    if (spare && opts.beside) used(ctx, spare.id);
    else if (spare) {
      // The same AI, nothing else asked: that one.
      if (spare.meta.agentId === opts.agentId && spare.status !== 'exited' && !opts.team && !opts.resume && !opts.conversation && !opts.reglage) return { ...view(ctx, spare), reused: true };
      return putAway(ctx, (meta) => meta.projectId === opts.projectId).then(() => startOne(opts));
    }
    if (!shortOfMemory(ctx)) { pausedAt.delete(opts?.projectId); return startAgent(ctx, opts || {}); }
    return roomForAgent(ctx, opts?.projectId, { onWait: () => resuming.get(opts?.projectId)?.extend?.() }).then(() => {
      // A « Pause » came while this agent waited for memory (and it is not part of « Reprendre »): it does not start.
      if ((pausedAt.get(opts?.projectId) || 0) > asked && !opts?.resume) throw new Error('La session a été mise en pause pendant que cet agent attendait : il ne démarre pas.');
      if (!opts?.resume) pausedAt.delete(opts?.projectId);
      return startAgent(ctx, opts || {});
    });
  };
  handle('term:startAgent', startOne);

  // A « Reprendre » under way, per game: from its plan until its screen has started the agents (term:resumeDone), or
  // RESUME_WAIT. No agent is listed before the first one has started (a few hundred ms), so without it a double click,
  // or the PC and the tablet together, got the same plan twice: each agent twice, in one conversation.
  const resuming = new Map(); // projectId -> { done, end }
  function holdResume(projectId, token = null) {
    let release;
    const lock = { token, done: new Promise((resolve) => { release = resolve; }) };
    lock.end = () => {
      clearTimeout(lock.timer);
      if (resuming.get(projectId) === lock) resuming.delete(projectId);
      release();
    };
    lock.timer = setTimeout(lock.end, RESUME_WAIT);
    lock.timer.unref?.();
    // An agent waiting for memory (roomForAgent) keeps « Reprendre » held: the other screen must not start them too.
    lock.extend = () => {
      clearTimeout(lock.timer);
      lock.timer = setTimeout(lock.end, RESUME_WAIT);
      lock.timer.unref?.();
    };
    resuming.set(projectId, lock);
    return lock;
  }
  ctx.isResuming = (projectId) => resuming.has(projectId);

  // « Reprendre » : which agents come back (agent-records.js resumePlan); the others are dropped from the game's list.
  // null: agents of this game already run (the other window or the tablet resumed them), nothing to start. While the
  // other screen resumes them, this waits for it: its agents are then the ones to show.
  // token: the screen's own mark for this « Reprendre » (term:resumeDone ends only its own hold).
  handle('term:resumePlan', async (projectId, token = null) => {
    while (resuming.has(projectId)) await resuming.get(projectId).done;
    const project = projects.get(projectId);
    if (!project) throw new Error('Projet introuvable.');
    await putAway(ctx, (meta) => meta.projectId === projectId);
    if (ctx.agentSessions(projectId).length) return null;
    pausedAt.delete(projectId);
    const lock = holdResume(projectId, token);
    try {
      const { plan, keep } = records.resumePlan(project);
      records.save(projects, projectId, keep);
      return plan;
    } catch (err) {
      lock.end();
      throw err;
    }
  });
  // « Pause »: every agent of the game keeps its conversation and stops; « Reprendre » brings them all back. wait: let
  // the agents that are working finish their turn first (10 minutes at most).
  handle('term:pause', async (projectId, { wait = false } = {}) => {
    await putAway(ctx, (meta) => meta.projectId === projectId);
    let live = ctx.agentSessions(projectId);
    if (!live.length) return { paused: 0 };
    pausedAt.set(projectId, Date.now());
    if (wait) {
      const end = Date.now() + 10 * 60 * 1000;
      while (Date.now() < end && ctx.agentSessions(projectId).some((s) => s.status === 'busy' || s.status === 'starting')) await new Promise((r) => setTimeout(r, 1000));
      live = ctx.agentSessions(projectId);
    }
    records.paused(projects, projectId, live.map((s) => s.meta.slot).filter(Boolean));
    const kills = [];
    for (const s of live) {
      // No « helper stopped » note to a chief that stops too, no task left open in the history.
      ctx.awaitingReport.delete(s.id);
      ctx.taskLog.finish(s.id, 'stopped');
      ctx.delivery.drop(s.id);
      kills.push(Promise.resolve(ctx.terminals.kill(s.id)).catch(() => null));
      teamGone(ctx, s.meta);
      send('term:closed', { id: s.id });
    }
    // Each program really stopped before « Reprendre » can open the same conversations again.
    await Promise.all(kills);
    return { paused: live.length, project: projects.get(projectId) };
  });
  // « Supprimer » the paused session: the next start is fresh.
  handle('term:dropPause', (projectId) => {
    pausedAt.delete(projectId);
    records.dropPause(projects, projectId);
    return projects.get(projectId);
  });
  // The screen that got the plan has started its agents (or could not): « Reprendre » may run again. With its token,
  // only its own hold ends: a slow screen whose hold ran out never ends the hold the other screen got since.
  handle('term:resumeDone', (projectId, token = null) => {
    const lock = resuming.get(projectId);
    if (lock && (!token || !lock.token || lock.token === token)) lock.end();
    return true;
  });

  handle('term:startHelper', ({ kind, agentId, cols, rows }) => {
    // kind 'prereq': Node.js or Git through winget (prereqs.js); agentId is then the prerequisite's id.
    if (kind === 'prereq') {
      const prereqs = require('../prereqs');
      const p = prereqs.PREREQS[agentId];
      const command = p && prereqs.installCommand(agentId);
      if (!command) throw new Error(`Installe ${p?.name || 'ce programme'} depuis son site (${p?.url || ''}), puis reviens ici.`);
      const started = ctx.terminals.start({ command, cols, rows, meta: { kind, agentId, name: p.name } });
      // Installed: the PATH Windows has now is read again at once (it was kept 15 s), so the next check sees it.
      const onExit = ({ id }) => {
        if (id !== started.id) return;
        ctx.terminals.off('exit', onExit);
        require('../paths').clearPathCache();
      };
      ctx.terminals.on('exit', onExit);
      return started;
    }
    if (kind !== 'install') throw new Error('Action inconnue.');
    const command = agents.installCommand(agentId);
    if (!command) throw new Error('Node.js est nécessaire pour installer les agents. Installe-le depuis nodejs.org puis relance Brique.');
    const started = ctx.terminals.start({ command, cols, rows, meta: { kind, agentId, name: agents.byId(agentId)?.name || agentId } });
    return started;
  });

  // A task typed in the terminal itself = some text, then Enter (a bare Enter, e.g. answering a
  // start-up question, is not a task). Answers the pane sends by itself (colours, cursor position) are no text.
  const typedText = new Set();
  listen('term:write', (from, id, data) => {
    if (String(from || '').startsWith('web:') && ctx.terminals.sessions?.get(id)?.meta?.kind !== 'agent') return;
    if (typeof data === 'string') {
      if (lettersIn(data)) { typedText.add(id); used(ctx, id); }
      if (data.includes('\r') && typedText.has(id)) { typedText.delete(id); ctx.taskLog.noteTyped(id); }
    }
    ctx.terminals.write(id, data, from);
  }, { from: true });
  listen('term:resize', (from, id, cols, rows) => ctx.terminals.resize(id, cols, rows, from), { from: true });
  // The person touched this terminal, or came back to the page showing it.
  listen('term:claim', (from, id, cols, rows) => ctx.terminals.claim(id, from, cols, rows), { from: true });
  // Typed at once, not queued (« Nouvelle conversation »'s /clear, tests).
  handle('term:send', (id, text) => typeRequest(ctx, id, text));
  // Closed by the person: a helper that had not reported yet is reported gone to its chief (end of its screen, read
  // before it goes).
  handle('term:kill', (id) => { ctx.helperGone(id, { closed: true }); return closeAgent(ctx, id); });
  // « Relancer »: the same agent again, in its own conversation, with its role, team name and number (not the folder's
  // latest conversation, and a relaunched chief stays the chief). Waits for the old one to be gone: two programs must
  // never continue one conversation. What waited for it and the report its chief waits for follow it to the new
  // terminal. A page passes its copy of the agent for one the PC no longer has.
  handle('term:restart', async ({ id, projectId, agentId, slot, role, teamName: team, cols, rows } = {}) => {
    const snap = ctx.terminals.snapshot(id, { buffer: false });
    // An install or sign-in terminal is the PC's (a tablet neither types into nor closes one: term:write here, main.js
    // startRemote): « Relancer » is for agents only, never a way to close one. A handler cannot tell which page asks,
    // and no page relaunches one: refused for all.
    if (snap && snap.meta?.kind !== 'agent') throw new Error('Seul un agent peut être relancé.');
    used(ctx, id);
    const meta = snap?.meta?.kind === 'agent' ? snap.meta : { projectId, agentId, slot, role, teamName: team };
    if (!meta.projectId || !meta.agentId) throw new Error('Agent introuvable.');
    return replace(id, meta, { agentId: meta.agentId, resume: true, slot: meta.slot || null, cols, rows });
  });

  const known = (agentId) => { if (!agents.byId(agentId)) throw new Error('IA inconnue.'); return agentId; };
  handle('modeles:list', (agentId) => ({ ...ctx.modeles.list(known(agentId)), choix: modeles.chosen(ctx.prefs, agentId) }));
  // id: the open conversation it is for; it stays the choice of that AI's next ones. Gives the session that replaces it,
  // when its program had to start again.
  handle('modeles:choose', async (agentId, wanted, { id = null, cols, rows } = {}) => {
    known(agentId);
    const reglage = modeles.clean(wanted);
    const snap = id && ctx.terminals.snapshot(id, { buffer: false });
    const open = snap?.meta?.kind === 'agent' && snap.meta.agentId === agentId && !snap.meta.prete ? snap : null;
    const live = open && open.status !== 'exited';
    // Only what it does with a request changes: its program goes on.
    const sameModel = open && modeles.same(real(ctx, agentId, open.meta.reglage), real(ctx, agentId, reglage));
    const again = live && !sameModel && !open.canal && AGAIN.includes(agentId);
    if (again && (open.status === 'busy' || open.asking)) throw new Error('Attends la fin de sa demande pour changer de modèle.');
    modeles.choose(ctx.prefs, agentId, reglage);
    send('modeles:changed', agentId);
    await freshSpare(agentId, reglage, { cols, rows });
    if (!open || modeles.same(open.meta.reglage, reglage)) return null;
    if (again) return replace(id, open.meta, { agentId, resume: true, slot: open.meta.slot || null, reglage, cols, rows });
    if (live && !sameModel && !ctx.terminals.regler(id, real(ctx, agentId, reglage))) return { plusTard: true };
    open.meta.reglage = reglage;
    records.patch(projects, open.meta.projectId, open.meta.slot, { reglage });
    send('term:meta', { id, meta: open.meta });
    return null;
  });
  // The one ready before its first request takes the choice too.
  async function freshSpare(agentId, reglage, size) {
    for (const id of [...ctx.pretes.keys()]) {
      const meta = ctx.terminals.snapshot(id, { buffer: false })?.meta;
      if (meta?.agentId !== agentId || modeles.same(meta.reglage, reglage)) continue;
      if (modeles.same(real(ctx, agentId, meta.reglage), real(ctx, agentId, reglage)) || ctx.terminals.regler(id, real(ctx, agentId, reglage))) { meta.reglage = reglage; send('term:meta', { id, meta }); continue; }
      await putAway(ctx, (m) => m === meta || m.slot === meta.slot);
      const project = projects.get(meta.projectId);
      if (project) prepare(ctx, project, size).catch(log.catcher('avance'));
    }
  }
  // What the AIs may do alone (../droits.js): the next ones, then one that runs, at once and without stopping it.
  handle('droits:next', (droits = null) => {
    if (droits !== null) {
      if (!isDroits(droits)) throw new Error('Mode inconnu.');
      ctx.prefs.set('droits', droits);
      for (const id of ctx.pretes.keys()) setDroits(id, droits);
    }
    return chosenDroits(ctx.prefs);
  });
  handle('droits:change', (id, droits) => {
    if (!isDroits(droits)) throw new Error('Mode inconnu.');
    const meta = ctx.terminals.snapshot(id, { buffer: false })?.meta;
    if (meta?.kind !== 'agent') throw new Error('Agent introuvable.');
    if (meta.agentId === 'gemini') throw new Error('Gemini garde son mode jusqu’à la fin : choisis-le avant une nouvelle conversation.');
    setDroits(id, droits);
    records.patch(projects, meta.projectId, meta.slot, { droits });
    return droits;
  });
  function setDroits(id, droits) {
    const meta = ctx.terminals.snapshot(id, { buffer: false })?.meta;
    if (!meta) return;
    meta.droits = droits;
    send('term:meta', { id, meta });
  }

  // Another agent in the place of this one: its role, its team name, what waited for it and the report it owes.
  async function replace(id, meta, opts) {
    ctx.taskLog.finish(id, 'stopped');
    const waiting = ctx.awaitingReport.get(id);
    ctx.awaitingReport.delete(id);
    await ctx.terminals.kill(id);
    let started;
    try {
      started = await startAgent(ctx, { projectId: meta.projectId, role: meta.role || null, team: meta.teamName || null, reglage: meta.reglage || null, droits: meta.droits || null, ...opts });
    } catch (err) {
      ctx.delivery.drop(id);
      send('term:closed', { id });
      throw err;
    }
    ctx.delivery.move(id, started.id);
    if (waiting) ctx.awaitingReport.set(started.id, waiting);
    ctx.chef.moved(meta, started.meta);
    ctx.taches?.moved(id, started.id, started.meta);
    ctx.comparer?.moved(id, started.id, started.meta);
    send('term:closed', { id, replacedBy: started.id });
    return { ...started, pending: ctx.delivery.pending(started.id) };
  }

  // An AI at its limit hands its task to one of another brand, in the same folder (limites.js). agentId: the one the
  // person chose, else the first one ready to work.
  ctx.relay = async (id, agentId = null) => {
    const meta = ctx.terminals.snapshot(id, { buffer: false })?.meta;
    const project = meta?.kind === 'agent' && projects.get(meta.projectId);
    if (!project) throw new Error('Agent introuvable.');
    let next = agentId;
    for (const other of agentId ? [] : relays(ctx, project, meta.agentId)) {
      if (process.env.BRIQUE_FAKE_AGENT || (await agents.loginInfo(other)).ok !== false) { next = other; break; }
    }
    if (!next || next === meta.agentId) throw new Error('Aucune autre IA connectée pour prendre la suite.');
    let files = [];
    if (meta.espace) try { files = (await ctx.assemblage.espaces.changes(project, meta.espace)).files.map((f) => f.file); } catch { /* seen by the next one */ }
    const brief = relayBrief({
      from: `${meta.name} #${meta.number}`, request: ctx.lastRequest.get(id), files, screen: ctx.terminals.screen(id), team: meta.teamName, own: Boolean(meta.espace),
    });
    teamGone(ctx, meta);
    ctx.limites.clear(id);
    const request = ctx.lastRequest.get(id);
    const started = await replace(id, meta, { agentId: next, copy: meta.espace || null });
    if (ctx.awaitingReport.has(started.id)) records.patch(projects, project.id, started.meta.slot, { pending: true });
    records.closed(projects, meta, meta.role === 'main' ? started.meta : null);
    if (request) ctx.lastRequest.set(started.id, request);
    ctx.delivery.push(started.id, brief, { quiet: true, first: true });
    send('team:news', { projectId: project.id, text: `${started.meta.name} #${started.meta.number} prend la suite de ${meta.name} #${meta.number}.` });
    return started;
  };
  handle('agent:relay', (id, agentId = null) => ctx.relay(id, agentId));
  handle('agent:relays', (id) => {
    const meta = ctx.terminals.snapshot(id, { buffer: false })?.meta;
    const project = meta && projects.get(meta.projectId);
    return project ? relays(ctx, project, meta.agentId) : [];
  });
  handle('agent:goOn', (id) => { ctx.limites.resume(id); return true; });
  handle('limites:info', () => ({ usage: usage(), relais: ctx.prefs.get('relais') === true }));
  handle('limites:relais', (on) => { ctx.prefs.set('relais', Boolean(on)); return true; });
  // { buffer: false }: only the status, not the 400 K of output a page redraws a pane with.
  handle('term:snapshot', (id, opts) => ctx.terminals.snapshot(id, { buffer: opts?.buffer !== false }));
  handle('term:list', (projectId) => ctx.terminals.list((m) => m.projectId === projectId).map((s) => view(ctx, s)));

  // The AIs of every project, for the list on the left.
  handle('term:partout', () => ctx.terminals.list((m) => m.kind === 'agent' && !m.prete).filter((s) => s.status !== 'exited').map((s) => {
    const project = projects.get(s.meta.projectId);
    return project && !project.essai ? { id: s.id, projectId: project.id, project: project.name, agentId: s.meta.agentId, number: s.meta.number, teamName: s.meta.teamName || null, status: s.status, asking: Boolean(s.asking) } : null;
  }).filter(Boolean));
  // A request not typed yet, taken back by the person.
  handle('agent:retirer', (id, n) => {
    const text = ctx.delivery.remove(id, n);
    if (text) for (const key of lastAsks.keys()) if (key.endsWith(`\n${id}\n${text}`)) lastAsks.delete(key);
    return text;
  });

  // A request for one agent (the page picked it: focused, chosen in the send bar...): it waits in that agent's queue
  // here, and goes when the agent is ready. quiet: a note from Brique (it may go together with other notes).
  // Answers { ahead: requests to type before it (0: it goes now or as soon as the agent is ready), pending: what the
  // pane shows waiting, status }. The same text for the same agent again within ASK_AGAIN_MS of the last time (a double
  // click, a second click while the first agent starts, the PC and the tablet together) is queued once: answered like
  // the first one, with duplicate: true.
  const lastAsks = new Map(); // `${projectId}\n${id}\n${text}` -> { at, ahead }
  handle('agent:ask', (id, text, opts) => {
    const clean = String(text ?? '').slice(0, 8000);
    const snap = ctx.terminals.snapshot(id, { buffer: false });
    const now = Date.now();
    for (const [key, seen] of lastAsks) if (now - seen.at > ASK_AGAIN_MS) lastAsks.delete(key);
    const key = `${snap?.meta?.projectId || ''}\n${id}\n${clean.trim()}`;
    const seen = lastAsks.get(key);
    if (seen && snap && snap.status !== 'exited') {
      seen.at = now;
      return { ahead: seen.ahead, pending: ctx.delivery.pending(id), status: snap.status, duplicate: true };
    }
    const ahead = ctx.delivery.push(id, clean, { quiet: Boolean(opts?.quiet) });
    if (ahead === false) throw new Error('Cet agent ne tourne plus : relance-le ou choisis-en un autre.');
    lastAsks.set(key, { at: now, ahead });
    return { ahead, pending: ctx.delivery.pending(id), status: ctx.terminals.snapshot(id, { buffer: false })?.status || 'exited' };
  });
  // Remarks typed in a gallery go to the agent that made the thing (not to whoever has the focus).
  handle('agent:tell', (projectId, tag, text) => { tellAgent(projectId, tag, String(text || '').slice(0, 4000)); return true; });

  // A helper gets its task: its team name, the report its chief waits for, and its brief (the whole brief the first
  // time, or once Brique started its conversation again, fresh-conversation.js: it forgot the team rules).
  function assign({ projectId, helperId, request, chief, reused }) {
    const helper = ctx.terminals.snapshot(helperId, { buffer: false });
    if (!helper) throw new Error('Aide introuvable.');
    helper.meta.teamName = request.nom;
    ctx.awaitingReport.set(helperId, { projectId, name: request.nom, chief: chief ? tagOf(chief.meta) : null });
    // Unfinished team work: « Reprendre » brings this helper back in its own conversation (agent-records.js).
    records.patch(projects, projectId, helper.meta.slot, { pending: true, teamName: request.nom });
    // The answer kept from that reset is not its last word for this new task.
    const knowsTeam = reused && !helper.meta.newConversation;
    delete helper.meta.newConversation;
    delete helper.meta.lastWords;
    const text = knowsTeam ? nextTaskBrief(request)
      : helperBrief(request, { tag: tagOf(helper.meta), chief: chief ? `${chief.meta.name} #${chief.meta.number}` : 'l’IA générale' });
    ctx.delivery.push(helperId, text, { quiet: true });
    send('term:meta', { id: helperId, meta: helper.meta });
  }

  // The chief asked for a helper (equipe/demandes/<nom>.json, team.js): reuse the helper with that name, else start
  // one; or close it. chief: the tag of the agent that wrote the file.
  async function teamRequest({ projectId, request, chief: chiefTag }) {
    // The session is in « Pause »: a request the chief wrote just before stopping starts nobody.
    if (pausedAt.has(projectId)) { log.info('equipe', { jeu: projectId, aide: request?.nom, ignoree: 'pause' }); return 'La personne a mis la session en pause.'; }
    const live = ctx.agentSessions(projectId);
    const chief = ctx.sessionFor(projectId, chiefTag);
    if (leads(chief?.meta) && !request.fermer) return ctx.chef.give({ projectId, request: { ...request, taille: request.taille || 'moyenne' }, chief });
    const toChief = (text) => tellAgent(projectId, chief ? tagOf(chief.meta) : chiefTag, text);
    const catalog = agents.catalog();
    // A shared game not looked at yet: no Antigravity or OpenCode helper (startAgentFor says why).
    const waits = (id) => ASK_LESS.includes(id) && projects.untrustedImport(projects.get(projectId));
    const isInstalled = (id) => catalog.some((a) => a.id === id && a.installed);
    // Its last sign-in check said « not signed in » (agents.js; a saved Anthropic key signs Claude Code in): its brief
    // would be typed into its sign-in menu, and its chief would wait for a report that never comes.
    const signedOut = (id) => agents.knownLoginStatus(id) === false && !(id === 'claude' && ctx.secrets?.has?.('anthropic'));
    // At its limit: another brand helps, unless none is left.
    const others = catalog.some((a) => a.installed && !waits(a.id) && !signedOut(a.id) && !ctx.limites?.limited(a.id));
    const limited = (id) => others && Boolean(ctx.limites?.limited(id));
    const plan = planRequest(request, { live, chief, installed: (id) => isInstalled(id) && !waits(id) && !limited(id), preferred: PREFERRED, signedOut });
    if (plan.none) return;
    if (plan.close) {
      await closeAgent(ctx, plan.close.id);
      send('team:news', { projectId, text: `Aide « ${request.nom} » fermée.` });
      return;
    }
    if (plan.full) { toChief(plan.full); return; }
    if (plan.error) throw new Error(plan.error);
    if (!plan.reuse && shortOfMemory(ctx)) await roomForAgent(ctx, projectId);
    if (pausedAt.has(projectId)) return; // paused while it waited for memory
    const helper = plan.reuse || await startAgent(ctx, { projectId, agentId: plan.start, team: request.nom, reglage: modeles.helper(chief?.meta.agentId === plan.start ? chief.meta.reglage : modeles.chosen(ctx.prefs, plan.start)), droits: chief?.meta.droits });
    if (plan.missing) {
      const why = waits(plan.missing) ? 'ne démarre pas dans ce projet partagé tant que la personne ne l’a pas regardé'
        : !isInstalled(plan.missing) ? 'n’est pas installé'
          : limited(plan.missing) ? 'a atteint la limite de son abonnement'
          : 'n’est pas connecté à son compte sur ce PC (la personne le connecte dans « Connexions »)';
      toChief(`${agents.byId(plan.missing)?.name || plan.missing} ${why} : l’aide « ${request.nom} » est ${helper.meta.name} #${helper.meta.number}.`);
    }
    assign({ projectId, helperId: helper.id, request, chief, reused: Boolean(plan.reuse) });
    send('team:news', { projectId, text: `${chief ? `${chief.meta.name} #${chief.meta.number}` : 'Le chef'} confie « ${request.nom} » à ${helper.meta.name} #${helper.meta.number}.` });
  }

  // One request at a time per game: several files dropped together never pass the helper limit, nor start two
  // helpers with the same name. A request that cannot be done is said to the chief (its file is already gone).
  const chains = new Map(); // project id -> { last, going }
  function inTurn(info) {
    const line = chains.get(info.projectId) || { last: Promise.resolve(), going: 0 };
    chains.set(info.projectId, line);
    line.going += 1;
    const run = line.last.then(() => teamRequest(info));
    line.last = run.catch(() => {}).finally(() => { line.going -= 1; });
    return run;
  }
  ctx.teamRequest = (info) => inTurn(info).catch((err) => {
    send('team:error', { projectId: info.projectId, error: `Équipe : ${err.message}` });
    log.warn('equipe', { jeu: info.projectId, message: err.message });
    tellAgent(info.projectId, info.chief, `Brique n’a pas pu lancer l’aide « ${info.request?.nom} » : ${err.message}`);
  });
  orchestre.register(ctx, { assign, inTurn, paused: (id) => pausedAt.has(id), going: (id) => Boolean(chains.get(id)?.going) });
}

module.exports = { register, typeRequest, startAgent, startAgentFor, closeAgent, relays, keysFor, roomForAgent, shortOfMemory, memoryMin };
