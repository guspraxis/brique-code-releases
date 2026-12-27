// Between the agents and their copies of the project (espaces.js): assigns copies, puts its work
// in the project when a request ends, and asks it to repair what does not fit (twice at most, then the person decides).
const projects = require('./projects');
const log = require('./log');
const { byId } = require('./agents');
const { askAgent, dirOf, placeOf } = require('./espaces');
const relecture = require('./relecture');

const pilot = require('./pilot');
const MAX_ASKS = 2;
const AVIS_MS = 150 * 1000; // Claude Code gives a tool 3 minutes
const AVIS_COUNT = 3; // opinions an AI may ask for in an hour
const GUARDED = ['claude', 'codex']; // agent-hook.js sees their commands

// « Claude Code #2 (interface) : Construis le menu » for a version's name.
function label(entry, meta) {
  const text = String(entry.request || '').replace(/\s+/g, ' ');
  const task = /Ta tâche : (.+?)(?: Ta zone \(| D’autres IA |$)/.exec(text) || /^Nouvelle tâche du chef pour l’aide « [^»]+ » : (.+?)(?: Zone : | Quand tu as fini|$)/.exec(text);
  return `${entry.agent}${meta.teamName ? ` (${meta.teamName})` : ''} : ${(task ? task[1] : text).slice(0, 120)}`;
}

// What the chief reads after a helper's report.
function outcome(done) {
  if (done.state === 'ajoute') {
    const tests = done.tests === 'ok' ? ' Tests du projet : réussis.' : '';
    return `Brique a ajouté son travail au projet (${done.files.length} fichier${done.files.length > 1 ? 's' : ''}).${tests}${done.relu ? ` Relu par ${done.relu}.` : ''}${done.install ? ' Les dépendances ont changé : installe-les.' : ''}`;
  }
  if (done.state === 'a-valider') return 'Son travail attend que la personne le valide : il n’est pas encore dans le projet.';
  if (done.state === 'rien') return '';
  return 'Son travail n’est pas encore dans le projet : la personne décide dans Historique › À valider.';
}

class Assemblage {
  // ctx: the context of context.js (services read when used).
  constructor(ctx, espaces) {
    this.ctx = ctx;
    this.espaces = espaces;
    this.busy = new Set(); // terminals whose work is being put together: nothing is typed there
    this.taken = new Set(); // `${project id}/${n}` being made
    this.asks = new Map(); // terminal id -> { count, message }
    this.opinions = new Map(); // `${project id}/${tag}` -> when it asked for an opinion
    this.reports = new Map(); // terminal id -> tell(text), a helper's report that waits for its work
  }

  on() { return this.ctx.prefs.get('espaces') !== false && !process.env.BRIQUE_NO_VERSIONS; }
  reads() { return this.ctx.prefs.get('espacesRelecture') !== false; }
  manual() { return this.ctx.prefs.get('espacesValider') === true; }
  changed(projectId) { this.ctx.send('espaces:changed', { projectId }); }

  // The number of a copy ready for a new agent (or the one it had), null when it works in the project itself.
  async place(project, { wanted = null, used = [], alone = false, agentId = null } = {}) {
    if (!wanted && !alone && !this.manual() && !this.on()) return null;
    if (process.env.BRIQUE_NO_VERSIONS) throw new Error('Impossible de créer une copie sans les versions.');
    const no = new Set([...used, ...this.espaces.numbers(project)]);
    for (let tries = 1; ; tries += 1) {
      let n = wanted;
      if (!n) {
        n = 1;
        while (no.has(n) || this.taken.has(`${project.id}/${n}`)) n += 1;
      }
      try { return await this.make(project, n, agentId); } catch (err) {
        if (err.code !== 'OCCUPE' || tries >= 6) throw err;
        // A program still uses that folder: the next one.
        no.add(n);
        wanted = null;
      }
    }
  }

  async make(project, n, agentId) {
    const key = `${project.id}/${n}`;
    if (this.taken.has(key)) throw new Error('Cette copie est déjà en cours de préparation.');
    this.taken.add(key);
    try {
      await this.espaces.open(project, n, { guarded: !agentId || GUARDED.includes(agentId) });
      return n;
    } catch (err) {
      log.warn('espaces', { jeu: project.id, message: err.message });
      throw Object.assign(new Error(`Impossible de préparer la copie. L’IA n’a pas démarré. ${err.message}`), { code: err.code });
    } finally { this.taken.delete(key); }
  }

  // Its work is not in the project yet, or its report waits.
  holds(id) { return this.busy.has(id) || this.asks.has(id) || this.reports.has(id); }

  meta(id) { return this.ctx.terminals.snapshot(id, { buffer: false })?.meta || null; }

  // A request ended ('finish' of task-log.js). False: this agent works in the project itself. Else what became of its work.
  async finish(id, { project, entry }) {
    const meta = this.meta(id);
    if (!meta?.espace || !project) return false;
    if (this.ctx.comparer?.of(id)) return this.ctx.comparer.finish(id, { project, entry });
    if (entry.status !== 'done') {
      this.asks.delete(id);
      if (this.ctx.taches?.missionFor?.(id)) this.ctx.taches.gone(id);
      this.tell(id, 'Il s’est arrêté : son travail est resté dans sa copie.');
      this.changed(project.id);
      return 'arrete';
    }
    let state = 'attente';
    this.busy.add(id);
    this.ctx.send('espaces:state', { projectId: project.id, id, state: 'assemble' });
    let before = this.asks.get(id);
    try {
      // A step of Autopilot with a criterion: nothing goes in the project before its command succeeds, or its AI says that it is met.
      const step = this.ctx.taches?.missionFor?.(id);
      const check = pilot.command(step?.task);
      const met = !step?.task.critere || check || meta.droits === 'plan' || before?.met || await this.ctx.taches.confirmed(id);
      const unmet = !met;
      if (step?.task.critere) before = { count: 0, message: label(entry, meta), ...before, met: !unmet };
      if (met === false && !before.reminded && this.ctx.taches.check(project.id) && this.ctx.delivery.push(id, pilot.remind(step.task), { quiet: true }) !== false) {
        this.asks.set(id, { ...before, reminded: true });
        state = 'encore';
        return state;
      }
      const done = await this.add(project, meta.espace, before?.message || label(entry, meta), { check, manual: this.manual() || meta.droits === 'plan' || unmet, meta, review: meta.droits !== 'plan' && this.reads() && !before?.read && !meta.taille });
      state = done.state;
      this.ctx.taskLog?.bilan?.(project.id, entry, done.state, { suite: Boolean(before?.count), copie: meta.espace });
      if (done.state === 'ajoute') this.ctx.taskLog?.files?.(project.id, entry.id, done.files);
      const ask = askAgent(done);
      const count = (before?.count || 0) + 1;
      const mission = this.ctx.taches?.missionFor?.(id);
      const retries = meta.droits === 'plan' ? 0 : mission ? (this.ctx.taches.check(project.id) ? mission.m.retries : 0) : MAX_ASKS;
      if (mission) mission.task.repairs = Math.min(before?.count || 0, mission.m.retries);
      if (ask && count <= retries && this.ctx.delivery.push(id, ask, { quiet: true }) !== false) { this.asks.set(id, { ...before, count, message: done.message, read: before?.read || done.state === 'relecture' }); state = 'encore'; }
      else { this.asks.delete(id); this.tell(id, outcome(done)); this.ctx.taches?.done(id, { ...done, unmet, entry: entry.id }, project.id, meta.espace); }
    } catch (err) {
      this.asks.delete(id);
      log.warn('espaces', { jeu: project.id, message: err.message });
      this.espaces.set(project, meta.espace, { state: 'attente', why: err.message });
      this.tell(id, outcome({ state: 'attente' }));
      this.ctx.taches?.done(id, { state: 'attente', why: err.message });
    } finally {
      this.busy.delete(id);
      this.changed(project.id);
      this.ctx.delivery.deliver(id);
      if (!this.running(project.id, meta.espace)) this.leave(project, meta.espace);
    }
    return state;
  }

  // Also « Ajouter au projet » (force).
  async add(project, n, message, { manual = false, force = false, meta = null, review = false, check = null } = {}) {
    const trusted = !projects.untrustedImport(project);
    const done = await this.espaces.finish(project, n, message, {
      manual, force, check: trusted ? check : null, test: trusted, by: meta?.slot ? `${meta.slot} ${Date.now().toString(36)}` : null, review: review && trusted && meta ? (changes, task) => this.read(project, n, meta, changes, task) : null,
    });
    if (done.state === 'ajoute') {
      this.ctx.send('versions:changed', { projectId: project.id });
      const equipe = this.ctx.mcpBridge?.equipe;
      if (meta) for (const file of done.files.slice(0, 40)) equipe?.touche(project.id, `${meta.agentId}-${meta.number}`, `${meta.name} #${meta.number}`, file);
    }
    if (done.state === 'ajoute' || done.state === 'rien') this.told(project, n, meta, done.state);
    return done;
  }

  // The shared plan follows what became of the work (equipe.js travail).
  told(project, n, meta, state) {
    try { this.ctx.equipe?.travail(project.id, { espace: n, tag: meta ? `${meta.agentId}-${meta.number}` : null }, state); } catch (err) { log.warn('equipe', { jeu: project.id, message: err.message }); }
  }

  // The first other brand of AI that can read without changing anything, ready to work. same: else its own brand, which
  // reads it in a new conversation.
  reader(project, agentId, { same = false } = {}) {
    const { relays, keysFor } = require('./ipc/terminals');
    const by = relays(this.ctx, project, agentId).find((id) => relecture.HOW[id])
      || (same && relecture.HOW[agentId] && relays(this.ctx, project, null).find((id) => id === agentId));
    return by ? { by, env: keysFor(this.ctx, by) } : null;
  }

  // An AI asks for one: a single short answer from another brand, in a session of its own that ends there.
  async avis(project, meta, question) {
    if (!meta) throw new Error('Brique ne sait pas quel agent tu es : lance-toi depuis Brique.');
    const text = String(question || '').trim().slice(0, 1500);
    if (!text) throw new Error('Mets ta question dans "quoi", avec les choix possibles.');
    if (!this.reads() || projects.untrustedImport(project)) throw new Error('Pas d’avis ici : décide toi-même, ou demande à la personne.');
    const id = `${project.id}/${meta.agentId}-${meta.number}`;
    const recent = (this.opinions.get(id) || []).filter((at) => Date.now() - at < 60 * 60 * 1000);
    if (recent.length >= AVIS_COUNT) throw new Error(`Déjà ${AVIS_COUNT} avis en une heure : décide toi-même, ou demande à la personne.`);
    const reader = this.reader(project, meta.agentId);
    if (!reader) throw new Error('Aucune autre IA prête à donner son avis : décide toi-même.');
    this.opinions.set(id, [...recent, Date.now()]);
    const answer = await relecture.ask(reader.by, placeOf(project, meta), relecture.avisPrompt(text), { env: reader.env, timeout: AVIS_MS });
    if (answer == null) throw new Error(`${byId(reader.by).name} n’a pas répondu : décide toi-même.`);
    return { by: byId(reader.by).name, text: answer || 'D’accord avec ton choix.' };
  }

  // Another AI reads the changes: { by, remarks }, null when nobody can.
  async read(project, n, meta, { files, patch }, task) {
    if (!relecture.worthIt(files, patch)) return null;
    const { by, env } = this.reader(project, meta.agentId, { same: true }) || {};
    if (!by) return null;
    const remarks = await relecture.ask(by, dirOf(project.id, n), relecture.prompt(task, patch), { env });
    return remarks == null ? null : { by: `${byId(by).name}${by === meta.agentId ? ' (conversation neuve)' : ''}`, remarks };
  }

  // The report of a helper, told once its work is in the project.
  report(id, tell) {
    const meta = this.meta(id);
    if (!meta?.espace) { tell(''); return; }
    const log = this.ctx.taskLog;
    if (this.busy.has(id) || this.asks.has(id) || log.running.has(id) || log.pending?.has(id)) {
      this.reports.set(id, tell);
      return;
    }
    // The inbox can deliver the file after the merge has already finished.
    const last = this.espaces.state({ id: meta.projectId }, meta.espace);
    tell(last ? outcome(last) : '');
  }

  tell(id, text) {
    const tell = this.reports.get(id);
    this.reports.delete(id);
    tell?.(text);
  }

  // Before a request is typed: the newest code of the project.
  async follow(meta) {
    const project = meta?.projectId && projects.get(meta.projectId);
    if (meta?.espace && project) await this.espaces.follow(project, meta.espace).catch(() => {});
  }

  running(projectId, n) { return this.ctx.agentSessions(projectId).find((s) => s.meta.espace === n) || null; }

  // The agent is gone: its copy too, unless it holds work.
  leave(project, n) {
    return this.espaces.close(project, n).catch(() => false).then(async (gone) => {
      if (gone) { this.told(project, n, null, 'refuse'); await this.gather(project); }
      this.changed(project.id);
      return gone;
    });
  }

  async gather(project) {
    try { await this.espaces.gather(project); } catch (err) { log.warn('conversations', { jeu: project.id, message: err.message }); }
  }

  // Copies of agents that never came back. keep: the copies of agents « Reprendre » may bring back.
  async tidy(project, keep = []) {
    for (const n of this.espaces.numbers(project)) {
      if (!keep.includes(n) && !this.running(project.id, n) && !this.taken.has(`${project.id}/${n}`)) await this.leave(project, n);
    }
    await this.gather(project);
  }

  // For « Changements »: the copies of running agents and the ones that hold work.
  async list(project) {
    const out = [];
    const compared = this.ctx.comparer?.copies(project.id) || [];
    for (const n of this.espaces.numbers(project).filter((x) => !compared.includes(x))) {
      const s = this.running(project.id, n);
      const info = await this.espaces.pending(project, n);
      if (!s && !info.touched) continue;
      const state = this.espaces.state(project, n) || {};
      out.push({
        n, id: s?.id || null, agentId: s?.meta.agentId || null, agent: s ? `${s.meta.name} #${s.meta.number}` : null, team: s?.meta.teamName || null,
        status: s ? (this.busy.has(s.id) ? 'assemble' : s.status) : null, asked: Boolean(s && this.asks.has(s.id)),
        ...state, touched: info.touched, message: state.message || info.message, output: state.output?.slice(-1500),
      });
    }
    return out;
  }
}

module.exports = { Assemblage, label, outcome };
