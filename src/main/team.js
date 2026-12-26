// The chief agent's team: it drops equipe/demandes/<nom>.json to get a helper agent (a real terminal, started by the
// main process whatever pages are open: ipc/terminals.js) with a task; helpers drop equipe/rapports/<nom>.md when
// done, and Brique hands it to the chief.
const path = require('path');
const { EventEmitter } = require('events');
const { Inbox } = require('./inbox');

const AGENTS = ['auto', 'claude', 'codex', 'agy', 'gemini', 'opencode'];
const TAILLES = ['petite', 'moyenne', 'grosse', 'enorme']; // orchestre.js
const MAX_HELPERS = 4;

function teamName(text) {
  const s = String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24);
  return s || null;
}

function normalize(request = {}) {
  const nom = teamName(request.nom || request.name);
  if (!nom) throw new Error('il manque "nom" (ex. "interface", "map", "scripts").');
  const agent = AGENTS.includes(String(request.agent || 'auto').toLowerCase()) ? String(request.agent || 'auto').toLowerCase() : 'auto';
  const fermer = request.fermer === true || request.close === true;
  const tache = String(request.tache || request.tâche || request.task || '').trim().slice(0, 4000);
  if (!fermer && !tache) throw new Error('il manque "tache" : ce que l’aide doit faire.');
  const taille = String(request.taille || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const fiches = [...new Set((Array.isArray(request.fiches) ? request.fiches : []).map((s) => String(s).replace(/^#/, '').toLowerCase()).filter((s) => /^[0-9a-f]{12}$/.test(s)))].slice(0, 6);
  return { nom, agent, tache, ...(fiches.length && { fiches }), ...(TAILLES.includes(taille) && { taille }), zone: String(request.zone || '').trim().slice(0, 400), fermer };
}

// The chief's tag (claude-1…) when the request names it: in "chef", or in "agent" when it holds a tag. "agent" is
// otherwise the helper's AI (auto, codex…), never the chief: then main.js guesses the chief (requesterTag).
function chiefTag(data = {}) {
  for (const value of [data.chef, data.agent]) {
    const tag = String(value || '').trim().toLowerCase();
    if (/^[a-z]+-\d+$/.test(tag)) return tag;
  }
  return null;
}

const references = (request) => request.fiches?.length ? 'Mémoire à consulter si utile (outil memoire, lire par id) : ' + request.fiches.map((s) => '#' + s).join(', ') : '';

// The first message a helper gets: who it is, what it owns, how to report.
function helperBrief(request, { tag, chief }) {
  return [
    `Tu es une aide de l’équipe Brique. Ton nom d’équipe : « ${request.nom} » (identifiant ${tag}). Ton chef : ${chief}.`,
    `Ta tâche : ${request.tache}`,
    references(request),
    request.zone ? `Ta zone (ne modifie rien en dehors) : ${request.zone}.` : '',
    'D’autres IA travaillent en même temps : relis un fichier juste avant de le modifier. Fais la tâche jusqu’au bout et teste-la. Ne lance pas d’autres aides.',
    `Quand tu as fini, écris equipe/rapports/${request.nom}.md en 3 à 8 lignes : ce qui est fait, ce que tu as testé, les fichiers créés ou changés, ce que le chef doit relier ou savoir. Brique le donne au chef. Puis arrête-toi.`,
  ].filter(Boolean).join(' ');
}

function nextTaskBrief(request) {
  return [
    `Nouvelle tâche du chef pour l’aide « ${request.nom} » : ${request.tache}`,
    references(request),
    request.zone ? `Zone : ${request.zone}.` : '',
    `Quand tu as fini, réécris equipe/rapports/${request.nom}.md (3 à 8 lignes).`,
  ].filter(Boolean).join(' ');
}

// A helper ended its turn without its report: what its chief is told instead, so the team never stalls (main.js
// checkReport). lastWords: its answer kept when Brique started its conversation again (fresh-conversation.js), as
// /clear blanked its screen and its last line there is « Mémoire à jour. »; otherwise the end of its screen.
function noReportMessage({ name, tag, lastWords, screen = '' }) {
  const end = typeof lastWords === 'string'
    ? `Sa dernière réponse : ${lastWords.length > 900 ? `…${lastWords.slice(-900)}` : lastWords || '(sans texte)'}`
    : `La fin de son écran : ${String(screen).split('\n').map((l) => l.trimEnd()).filter((l) => l.trim()).slice(-14).join('\n').slice(-900)}`;
  return `L’aide « ${name} » (${tag}) a fini son tour sans écrire equipe/rapports/${name}.md. ${end.replace(/\s*\n\s*/g, ' / ')}`;
}

// A helper stopped before its report (its CLI crashed or quit, with exitCode; or the person closed its pane): what its
// chief is told at once (ipc/terminals.js helperGone), so it gives the task again instead of waiting for a report that
// never comes. lastWords: its answer kept when Brique started its conversation again; otherwise the end of its screen.
function goneMessage({ name, tag, exitCode = null, closed = false, lastWords, screen = '' }) {
  const how = closed ? 'a été fermée par la personne' : `s’est arrêtée${exitCode != null ? ` (code ${exitCode})` : ' toute seule'}`;
  const end = typeof lastWords === 'string' && lastWords
    ? ` Sa dernière réponse : ${lastWords.length > 600 ? `…${lastWords.slice(-600)}` : lastWords}`
    : (() => {
      const lines = String(screen).split('\n').map((l) => l.trim()).filter(Boolean).slice(-14).join(' / ').slice(-900);
      return lines ? ` La fin de son écran : ${lines}` : '';
    })();
  return `L’aide « ${name} » (${tag}) ${how} avant d’écrire equipe/rapports/${name}.md : sa tâche n’est peut-être pas finie.${end.replace(/\s*\n\s*/g, ' / ')} `
    + 'Vérifie dans les fichiers ce qui est fait, puis redonne la tâche (même "nom" : Brique relance une aide) ou fais-la toi-même.';
}

// What to do with a team request, from the game's running agents (live: [{ id, meta }]) and its chief (or null):
// { close } that helper, { reuse } it, { full } (what to tell the chief), { start, missing } a new helper of that kind
// (missing: the kind asked for is not installed, or not signed in), { error } or { none }. installed(agentId) → boolean;
// preferred: agent kinds to fall back on, in order; signedOut(agentId) → true when that agent is known not to be signed
// in (its brief would be typed into its sign-in menu). The chief's own kind runs already: never held back.
function planRequest(request, { live, chief = null, installed, preferred = [], signedOut = () => false }) {
  // A helper only (never the chief, even one that was a helper before its chief left).
  const helper = live.find((s) => s.meta.role !== 'main' && s.meta.teamName === request.nom);
  if (request.fermer) return helper ? { close: helper } : { none: true };
  if (helper) return { reuse: helper };
  const helpers = live.filter((s) => s.meta.role !== 'main');
  if (helpers.length >= MAX_HELPERS) {
    const names = helpers.map((s) => s.meta.teamName || `${s.meta.name} #${s.meta.number}`).join(', ');
    return { full: `L’équipe est pleine (${MAX_HELPERS} aides : ${names}). Pour « ${request.nom} », donne la tâche à une aide existante (même "nom") ou ferme-en une ({"nom": "…", "fermer": true}).` };
  }
  const wanted = request.agent === 'auto' ? chief?.meta.agentId : request.agent;
  const kinds = [wanted, chief?.meta.agentId, ...preferred];
  const start = kinds.find((id) => id && installed(id) && (id === chief?.meta.agentId || !signedOut(id)));
  if (!start) {
    return { error: kinds.some((id) => id && installed(id))
      ? 'Aucun agent IA connecté pour aider le chef : la personne doit en connecter un dans « Connexions ».'
      : 'Aucun agent IA installé pour aider le chef.' };
  }
  return { start, missing: wanted && wanted !== start ? wanted : null };
}

class Team extends EventEmitter {
  constructor({ projects }) {
    super();
    this.projects = projects;
    this.inboxes = new Map(); // projectId -> [Inbox, Inbox]
    this.chiefs = new Map(); // `${projectId}/${nom}` -> chief tag
  }

  watch(projectId, requester = () => null) {
    if (this.inboxes.has(projectId)) return;
    const project = this.projects.get(projectId);
    if (!project) return;
    const root = path.join(project.dir, 'equipe');
    const onError = (error) => this.emit('error', { projectId, error: `Équipe : ${error}` });
    const requests = new Inbox(path.join(root, 'demandes'), {
      onError,
      onItem: (_file, data) => {
        const request = normalize(data);
        const chief = chiefTag(data) || requester(projectId);
        this.chiefs.set(`${projectId}/${request.nom}`, chief);
        this.emit('request', { projectId, request, chief });
      },
    });
    const reports = new Inbox(path.join(root, 'rapports'), {
      ext: '.md',
      archive: path.join(root, 'rapports', 'lus'),
      onError,
      onItem: (name, text) => this.emit('report', {
        projectId, name, chief: this.chiefs.get(`${projectId}/${name}`) || null, text: String(text).trim().slice(0, 1800),
      }),
    });
    this.inboxes.set(projectId, [requests.start(), reports.start()]);
  }

  stop() {
    for (const boxes of this.inboxes.values()) boxes.forEach((b) => b.stop());
    this.inboxes.clear();
  }
}

module.exports = { Team, normalize, helperBrief, nextTaskBrief, noReportMessage, goneMessage, planRequest, teamName, chiefTag, MAX_HELPERS };
