// The task board: the person writes what is to do, each task goes to an AI in its own copy, three at a time.
// States: a-faire, en-cours, a-relire (the person decides), fini. hold: only the person starts it again.
const path = require('path');
const crypto = require('crypto');
const projects = require('./projects');
const log = require('./log');
const { readJson, writeJsonAtomic } = require('./json-file');
const { usage } = require('./limites');
const { loginInfo } = require('./agents');

const MAX_RUNNING = 3;
const MAX_DONE = 30;
const STATES = ['a-faire', 'en-cours', 'a-relire', 'fini'];

const REASONS = {
  rien: 'L’IA n’a rien changé : regarde sa réponse.',
  'a-valider': 'À valider dans Historique.',
};

class Taches {
  constructor(ctx, { readUsage = usage, start = null, close = null } = {}) {
    this.ctx = ctx;
    this.readUsage = readUsage;
    this.boards = new Map(); // project id -> { auto, list }
    this.starting = new Set(); // projects where agents are being started
    this.startAgent = start || (async (opts) => {
      const t = require('./ipc/terminals');
      await t.roomForAgent(ctx, opts.projectId);
      return t.startAgent(ctx, opts);
    });
    this.closeAgent = close || ((id) => require('./ipc/terminals').closeAgent(ctx, id));
  }

  start() { this.timer = setInterval(() => { for (const id of this.boards.keys()) if (projects.get(id)) this.next(id); else this.boards.delete(id); }, 60000); this.timer.unref?.(); }
  stop() { clearInterval(this.timer); }

  project(projectId) {
    const project = projects.get(projectId);
    if (!project) throw new Error('Projet introuvable.');
    return project;
  }

  alive(id) { const s = id && this.ctx.terminals.snapshot(id, { buffer: false }); return Boolean(s && s.status !== 'exited'); }

  board(projectId) {
    const project = this.project(projectId);
    let board = this.boards.get(projectId);
    if (!board) {
      const { data } = readJson(path.join(project.dir, '.brique', 'taches.json'), null);
      const list = Array.isArray(data?.list) ? data.list.filter((t) => t && t.id && t.text && STATES.includes(t.state)) : [];
      // Brique was closed meanwhile: its agent is gone. Tasks never start by themselves when a project opens.
      for (const t of list) if (t.state === 'en-cours') Object.assign(t, { state: 'a-faire', term: null, note: 'Interrompue : Brique a été fermé.' });
      for (const t of list) {
        t.term = null;
        if (t.after !== undefined && !Array.isArray(t.after)) { t.after = []; t.hold = true; t.note = 'Vérifie les prérequis.'; }
        // Boards saved before pending was introduced.
        t.pending ??= Boolean(t.copy && t.state === 'a-relire' && t.note !== REASONS.rien);
      }
      board = { auto: false, list };
      this.boards.set(projectId, board);
    }
    return board;
  }

  save(projectId) {
    const board = this.boards.get(projectId);
    const done = board.list.filter((t) => t.state === 'fini');
    const old = new Set(done.slice(0, -MAX_DONE));
    if (old.size) {
      const removed = new Set([...old].map((x) => x.id));
      for (const x of board.list) if (x.after) x.after = x.after.filter((key) => !removed.has(key));
      board.list = board.list.filter((t) => !old.has(t));
    }
    try { writeJsonAtomic(path.join(this.project(projectId).dir, '.brique', 'taches.json'), { list: board.list }); } catch (err) { log.warn('taches', { message: err.message }); }
    this.ctx.send('taches:changed', { projectId, ...board });
  }

  add(projectId, text, agentId = null) {
    // One task per line.
    const lines = String(text || '').split('\n').map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()).filter(Boolean);
    if (lines.length > 50) throw new Error('Ajoute au maximum 50 tâches à la fois. Aucune tâche ajoutée.');
    if (lines.some((line) => line.length > 4000)) throw new Error('Limite de 4 000 caractères par tâche. Aucune tâche ajoutée.');
    if (!lines.length) throw new Error('Écris ce qu’il y a à faire.');
    const board = this.board(projectId);
    for (const line of lines) board.list.push({ id: crypto.randomBytes(5).toString('hex'), text: line, agentId: agentId || null, state: 'a-faire', at: Date.now() });
    this.save(projectId);
    this.next(projectId);
    return board;
  }

  find(projectId, id) {
    const task = this.board(projectId).list.find((t) => t.id === id);
    if (!task) throw new Error('Cette tâche n’existe plus.');
    return task;
  }

  blocked(projectId, task) {
    return (task.after || []).some((id) => !this.board(projectId).list.some((x) => x.id === id && x.state === 'fini'));
  }

  change(projectId, id, { text, agentId, state, priority, after } = {}) {
    const task = this.find(projectId, id);
    if (task.state === 'en-cours') throw new Error('Une IA travaille dessus : attends la fin ou arrête-la.');
    if (task.pending) throw new Error('Accepte ou refuse le travail dans Historique › À valider.');
    if (priority !== undefined && ![0, 1, 2].includes(priority)) throw new Error('Priorité inconnue.');
    if (after !== undefined) {
      if (task.state !== 'a-faire' || !Array.isArray(after)) throw new Error('Modifie les dépendances avant le lancement.');
      const seen = new Set();
      const visit = (key) => {
        if (key === id) throw new Error('Dépendance circulaire entre les tâches.');
        if (seen.has(key)) return;
        seen.add(key);
        for (const dep of this.find(projectId, key).after || []) visit(dep);
      };
      after.forEach(visit);
    }
    if (state === 'fini' && this.blocked(projectId, { after: after ?? task.after })) throw new Error('Termine les prérequis.');
    if (typeof text === 'string' && text.trim().length > 4000) throw new Error('Limite de 4 000 caractères par tâche.');
    if (typeof text === 'string' && text.trim()) task.text = text.trim();
    if (after !== undefined) task.after = [...new Set(after)];
    if (priority !== undefined) task.priority = priority;
    if (agentId !== undefined) task.agentId = agentId || null;
    if (state === 'a-faire' || state === 'fini') {
      this.leave(task);
      Object.assign(task, { state, hold: false, note: null });
    }
    this.save(projectId);
  }

  remove(projectId, id) {
    const task = this.find(projectId, id);
    if (task.pending) throw new Error('Accepte ou refuse le travail dans Historique › À valider.');
    if (task.state === 'en-cours') throw new Error('Une IA travaille dessus : arrête-la d’abord.');
    const board = this.board(projectId);
    if (board.list.some((x) => x.after?.includes(id))) throw new Error('Retire d’abord cette dépendance des autres tâches.');
    board.list = board.list.filter((t) => t.id !== id);
    this.save(projectId);
  }

  auto(projectId, on) {
    this.board(projectId).auto = Boolean(on);
    this.save(projectId);
    this.next(projectId);
  }

  running(projectId) { return this.board(projectId).list.filter((t) => t.state === 'en-cours'); }

  // The AI whose subscription has the most left, and that does not work here already.
  pick(projectId, task) {
    const ready = require('./ipc/terminals').relays(this.ctx, this.project(projectId), null);
    if (task.agentId) return ready.includes(task.agentId) ? task.agentId : null;
    const used = this.readUsage();
    // The AI on this PC is weaker: it helps once the subscriptions are nearly used up.
    const weak = (id) => (id === 'opencode' && this.ctx.locale?.chosen() ? 75 : 0);
    const load = (id) => weak(id) + Math.max(used[id]?.five?.used || 0, used[id]?.week?.used || 0) + 40 * this.running(projectId).filter((t) => t.by === id).length;
    return [...ready].sort((a, b) => load(a) - load(b))[0] || null;
  }

  async launch(projectId, id) {
    const task = this.find(projectId, id);
    if (task.state !== 'a-faire') return;
    let agentId = this.pick(projectId, task);
    // An AI never checked since Brique opened may be signed out.
    if (agentId && !process.env.BRIQUE_FAKE_AGENT && (await loginInfo(agentId)).ok === false) agentId = this.pick(projectId, task);
    // Recheck after login. Reserve the slot synchronously before starting the terminal.
    if (this.find(projectId, id) !== task || task.state !== 'a-faire') return;
    if (this.blocked(projectId, task)) throw new Error('Termine les prérequis avant de lancer cette tâche.');
    if (agentId && task.agentId && task.agentId !== agentId) throw new Error('Vérifie l’IA sélectionnée.');
    if (this.running(projectId).length >= MAX_RUNNING) throw new Error('Trois tâches sont déjà en cours. Attends qu’une se termine.');
    if (!agentId) throw new Error(task.agentId ? 'Cette IA n’est pas prête (pas connectée, ou à sa limite).' : 'Aucune IA prête : connecte-en une dans « Connexions », ou attends la fin de sa limite.');
    Object.assign(task, { state: 'en-cours', by: agentId, hold: false, note: null, term: null, copy: null });
    this.save(projectId);
    try {
      const s = await this.startAgent({ projectId, agentId, team: `tache-${task.id.slice(0, 4)}` });
      Object.assign(task, { term: s.id, copy: s.meta.espace || null, by: s.meta.agentId, agent: `${s.meta.name} #${s.meta.number}` });
      if (this.ctx.delivery.push(s.id, `${task.text}\n(Quand c’est fini et testé, arrête-toi : Brique ajoute ton travail au projet.)`) === false) throw new Error('Cette IA s’est arrêtée au démarrage.');
      this.save(projectId);
    } catch (err) {
      Object.assign(task, { state: 'a-faire', note: err.message, term: null });
      this.boards.get(projectId).auto = false;
      this.save(projectId);
      throw err;
    }
  }

  async next(projectId) {
    if (this.starting.has(projectId)) return;
    this.starting.add(projectId);
    try {
      for (;;) {
        const board = this.board(projectId);
        if (!board.auto || this.running(projectId).length >= MAX_RUNNING) break;
        const task = board.list.filter((t) => t.state === 'a-faire' && !t.hold && !this.blocked(projectId, t))
          .sort((a, b) => (b.priority ?? 1) - (a.priority ?? 1)).find((t) => this.pick(projectId, t));
        if (!task) break;
        await this.launch(projectId, task.id);
      }
    } catch (err) { log.warn('taches', { message: err.message }); } finally { this.starting.delete(projectId); }
  }

  // The task of a terminal, or of a copy whose agent is gone.
  of(find) {
    for (const [projectId, { list }] of this.boards) {
      const task = list.find((t) => t.state !== 'fini' && t.state !== 'a-faire' && find(t, projectId));
      if (task) return { projectId, task };
    }
    return null;
  }

  // The request of that agent is over (assemblage.js, or main.js for an agent without a copy).
  done(id, result, projectId, copy) {
    const found = this.of((t) => t.term === id);
    if (found) this.settle(found, result);
    else if (copy) this.decided(projectId, copy, result);
  }

  decided(projectId, copy, result) {
    // History can be opened before the task board, or the copy resumed in a new terminal.
    const task = this.board(projectId).list.find((t) => t.copy === copy && (t.pending || t.state === 'en-cours'));
    if (task) this.settle({ projectId, task }, result);
  }

  settle(found, { state, why } = {}) {
    if (!found) return;
    const { projectId, task } = found;
    task.pending = Boolean(task.copy && !['ajoute', 'refuse', 'rien'].includes(state));
    if (state === 'refuse') Object.assign(task, { state: 'a-faire', hold: true, note: 'Travail refusé : précise la demande, puis relance-la.' });
    else if (state === 'ajoute') Object.assign(task, { state: 'fini', note: null, end: Date.now() });
    else Object.assign(task, { state: 'a-relire', note: REASONS[state] || why || 'À décider dans Historique › À valider.' });
    if (task.state !== 'a-relire') this.leave(task);
    this.save(projectId);
    this.next(projectId);
  }

  // A finished task's agent goes: the next task starts with a short conversation, cheaper.
  leave(task) {
    const { term } = task;
    task.term = null;
    if (term) setTimeout(() => { if (this.alive(term)) this.closeAgent(term); }, 1500);
  }

  moved(from, to, meta) {
    const found = this.of((t) => t.term === from);
    if (!found) return;
    Object.assign(found.task, { term: to, by: meta.agentId, agent: `${meta.name} #${meta.number}` });
    this.save(found.projectId);
  }

  // Closed by the person, or stopped by itself.
  gone(id) {
    const found = this.of((t) => t.term === id);
    if (!found) return;
    found.task.term = null;
    if (found.task.state === 'en-cours') Object.assign(found.task, { state: 'a-faire', hold: true, note: 'L’IA s’est arrêtée avant la fin.' });
    this.save(found.projectId);
    this.next(found.projectId);
  }
}

module.exports = { Taches, MAX_RUNNING };
