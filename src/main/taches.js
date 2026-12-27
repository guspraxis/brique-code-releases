// Autopilot: the free steps of the plan (memoire-ia/plan.md) go to AIs, each in its own copy, three at a time. The plan
// is the only list: a task here is one of its steps (etape), with who does it and what became of it.
// States: a-faire, en-cours, a-relire (the person decides), fini. hold: only the person starts it again.
const path = require('path');
const { randomUUID } = require('crypto');
const etapes = require('./plan-etapes');
const projects = require('./projects');
const log = require('./log');
const { readJson, writeJsonAtomic } = require('./json-file');
const { usage } = require('./limites');
const { loginInfo, AGENTS } = require('./agents');

const pilot = require('./pilot');
const MAX_STEPS = 50;
const STATES = ['a-faire', 'en-cours', 'a-relire', 'fini'];

const REASONS = {
  rien: 'L’IA n’a rien changé : regarde sa réponse.',
  'a-valider': 'À valider dans Historique.',
};

const { key, flat } = etapes;
const same = (a, b) => key(a) === key(b);
const closed = (m) => !m || ['done', 'stopped'].includes(m.status);
const agentOf = (name) => AGENTS.find((a) => same(a.name, name) || same(a.id, name))?.id || null;

const CUT = 'Interrompue. « Reprendre » la mission la continue, ou décide dans Historique › À valider.';

class Taches {
  constructor(ctx, { readUsage = usage, start = null, close = null } = {}) {
    this.ctx = ctx;
    this.readUsage = readUsage;
    // Usage is reported after finish, sometimes after the terminal has closed.
    this.meters = new Map();
    this.boards = new Map(); // project id -> { list, mission }
    this.starting = new Set(); // projects where agents are being started
    this.startAgent = start || (async (opts) => {
      const t = require('./ipc/terminals');
      await t.roomForAgent(ctx, opts.projectId);
      return t.startAgent(ctx, opts);
    });
    this.asks = (t) => { const s = t.term && this.ctx.terminals.snapshot(t.term, { buffer: false }); return Boolean(s && (s.asking || s.trust)); };
    this.closeAgent = close || ((id) => require('./ipc/terminals').closeAgent(ctx, id));
  }

  start() { this.timer = setInterval(() => { for (const id of this.boards.keys()) if (projects.get(id)) this.next(id); else this.boards.delete(id); }, 60000); this.timer.unref?.();
    this.watch = setInterval(() => {
      this.stayAwake();
      for (const [pid, b] of this.boards) {
        if (!pilot.running(b) || !projects.get(pid)) continue;
        if (this.check(pid) && (pilot.clock(b, this.asks) || (b.mission.since && Date.now() - b.mission.since >= 30000))) this.save(pid);
      }
    }, 1000);
    this.watch.unref?.(); }
  stop() { clearInterval(this.timer); clearInterval(this.watch); }

  // The PC does not go to sleep while an AI of a mission works. The screen still can.
  stayAwake() {
    this.ctx.awake?.([...this.boards.values()].some((b) => pilot.running(b) && b.mission.since && b.list.some((t) => t.mission === b.mission.id && t.state === 'en-cours')));
  }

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
      // Brique was closed meanwhile: its agent is gone. Nothing starts by itself when a project opens.
      for (const t of list) if (t.state === 'en-cours') Object.assign(t, { state: 'a-faire', term: null, note: 'Interrompue : Brique a été fermé.' });
      for (const t of list) {
        t.term = null;
        if (t.after !== undefined && !Array.isArray(t.after)) t.after = [];
        // Boards saved before pending was introduced.
        t.pending ??= Boolean(t.copy && t.state === 'a-relire' && t.note !== REASONS.rien);
      }
      board = { list: this.adopt(project, list, data?.mission) };
      if (data?.mission?.id) {
        board.mission = data.mission;
        if (pilot.running(board)) {
          board.mission.since = null;
          pilot.pause(board, 'Interruption. « Reprendre » continue chaque étape là où elle en était.');
        }
        for (const task of pilot.members(board)) {
          if (task.state === 'a-faire' && task.copy && this.ctx.assemblage?.espaces.exists(project, task.copy)) {
            Object.assign(task, { state: 'a-relire', pending: true, cut: true, note: CUT });
          }
        }
      }
      this.boards.set(projectId, board);
      this.mark(projectId);
    }
    return board;
  }

  // Before 0.37, tasks and missions had lists of their own: what is left of them goes in the plan.
  adopt(project, list, mission) {
    const live = (t) => t.mission && t.mission === mission?.id && !closed(mission);
    const old = list.filter((t) => !t.etape && t.state !== 'fini' && (live(t) || !t.pending));
    if (old.length) {
      const name = (t) => flat(t.text, 4000);
      const has = () => etapes.parse(projects.readPlanOf(project)).filter((s) => s.state !== 'faite');
      const there = has();
      projects.editPlan(project, (text) => old.filter((t, i) => !there.some((s) => same(s.text, t.text)) && old.findIndex((x) => same(x.text, t.text)) === i)
        .reduce((out, t) => etapes.change(out, {
          quoi: 'ajouter', text: name(t), fini: t.critere, ia: AGENTS.find((a) => a.id === t.agentId)?.name,
          attend: old.filter((x) => t.after?.includes(x.id)).map(name).join(' ; ') || 'rien',
        }), text));
      const now = has();
      for (const t of old) if (now.some((s) => same(s.text, t.text))) t.etape = name(t);
    }
    return list.filter((t) => (t.mission && t.mission === mission?.id) || t.pending || (old.includes(t) && !t.etape));
  }

  steps(projectId) { return etapes.parse(projects.readPlanOf(this.project(projectId))); }

  // The plan says who has each step, and the ones that are done are ticked.
  mark(projectId) {
    const { list, mission } = this.boards.get(projectId);
    const state = (t) => (t.state === 'fini' ? 'faite' : t.pending && (!t.cut || closed(mission)) ? 'prete' : t.state === 'a-faire' || closed(mission) || !t.agent ? 'libre' : 'en-cours');
    const mark = (t) => `${state(t)} ${t.agent || ''}`.trim();
    const todo = list.filter((t) => t.etape && (t.mark || (state(t) === 'libre' ? mark(t) : '')) !== mark(t));
    if (!todo.length) return;
    const find = (text, t) => { const its = etapes.parse(text).filter((s) => same(s.text, t.etape)); return its.find((s) => s.by && s.by === t.agent) || its.find((s) => s.state !== 'faite') || its[0]; };
    const right = (s, t) => !s || (state(t) === 'libre' ? s.by !== t.agent || s.state === 'libre' : s.state === state(t) && (s.state === 'faite' || s.by === t.agent));
    projects.editPlan(this.project(projectId), (text) => todo.reduce((out, t) => {
      const s = find(out, t);
      return right(s, t) ? out : etapes.mark(out, s, state(t), t.agent || null);
    }, text));
    const now = projects.readPlanOf(this.project(projectId));
    for (const t of todo) if (right(find(now, t), t)) t.mark = mark(t);
  }

  // A step that Autopilot holds: no other AI takes it (equipe.js tidy).
  holds(projectId, text) {
    try { return this.board(projectId).list.some((t) => t.etape && same(t.etape, text) && /^(en-cours|prete)/.test(t.mark || '')); } catch { return false; }
  }

  // The tasks as the plan says them now. Returns the ones that are no longer in it.
  fit(projectId) {
    const group = pilot.members(this.board(projectId));
    const steps = this.steps(projectId);
    const stepOf = (t) => { const its = steps.filter((s) => same(s.text, t.etape)); return its.find((s) => s.state !== 'faite') || its[0]; };
    const gone = [];
    for (const t of group.filter((x) => x.etape && x.state === 'a-faire')) {
      const s = stepOf(t);
      if (!s) { if (!t.cut) gone.push(t); continue; }
      if (s.state === 'faite') { Object.assign(t, { state: 'fini', agent: s.by || t.agent, note: null }); continue; }
      const first = etapes.before(steps, s);
      const mine = (x) => group.find((y) => y.etape && same(y.etape, x.text));
      const other = first.find((x) => !mine(x) && x.state !== 'faite');
      Object.assign(t, {
        text: s.text, critere: s.fini || undefined, agentId: agentOf(s.ia),
        plus: [s.fichiers && 'Fichiers prévus : ' + s.fichiers, ...s.plus].filter(Boolean).join('\n') || undefined,
        after: first.map(mine).filter(Boolean).map((x) => x.id),
        other: other ? `« ${flat(other.text, 80)} » doit être faite avant.` : s.by && s.by !== t.agent ? `${s.by} s’occupe de « ${flat(s.text, 80)} ».` : undefined,
      });
    }
    return gone;
  }

  // Every free step of the plan is in the mission, and none that left it.
  gather(projectId) {
    const b = this.board(projectId);
    const m = b.mission;
    const inside = (s) => pilot.members(b).some((t) => t.etape && same(t.etape, s.text) && t.state !== 'fini');
    for (const s of this.steps(projectId)) {
      if (s.state !== 'libre' || inside(s)) continue;
      b.list.push({ id: randomUUID(), mission: m.id, etape: s.text, text: s.text, state: 'a-faire', at: Date.now() });
    }
    const gone = this.fit(projectId);
    b.list = b.list.filter((t) => !gone.includes(t));
    const left = pilot.members(b).filter((t) => t.state !== 'fini').length;
    if (left > MAX_STEPS) throw new Error('Autopilot fait ' + MAX_STEPS + ' étapes à la fois au plus. Regroupe les plus petites.');
    return left;
  }

  // What the person does with one step in « Plan » (plan-etapes.js change).
  step(projectId, what = {}) {
    const project = this.project(projectId);
    const b = this.board(projectId);
    const { quoi, was, faite } = what;
    const task = b.list.find((t) => t.etape && same(t.etape, was) && (t.pending || (t.mission === b.mission?.id && !closed(b.mission))));
    if (task && quoi !== 'deplacer') {
      if (task.state === 'en-cours') throw new Error('Une IA travaille dessus : attends la fin ou arrête-la.');
      if (task.pending) throw new Error('Accepte ou refuse le travail dans Historique › À valider.');
      if (quoi === 'cocher' && !faite) this.free(projectId, task);
    }
    projects.editPlan(project, (text) => etapes.change(text, what));
    if (!task) return;
    if (quoi === 'modifier') task.etape = flat(what.text, 4000);
    if (quoi === 'enlever') b.list = b.list.filter((t) => t !== task);
    if (quoi === 'cocher') {
      this.leave(task);
      Object.assign(task, { state: faite ? 'fini' : 'a-faire', hold: false, note: null, copy: null, cut: false });
      task.mark = [faite ? 'faite' : 'libre', task.agent].filter(Boolean).join(' ');
    }
    this.save(projectId);
    if (pilot.running(b)) this.next(projectId);
  }

  save(projectId) {
    const board = this.boards.get(projectId);
    if (pilot.running(board)) pilot.clock(board, this.asks);
    if (pilot.running(board) && board.mission.since) {
      const now = Date.now();
      board.mission.elapsed += Math.max(0, now - board.mission.since);
      board.mission.since = now;
    }
    const group = pilot.members(board);
    if (group.length && group.every((t) => t.state === 'fini') && board.mission.status !== 'stopped') pilot.pause(board, 'Toutes les étapes sont faites.', 'done');
    this.mark(projectId);
    try {
      writeJsonAtomic(path.join(this.project(projectId).dir, '.brique', 'taches.json'), { list: board.list, mission: board.mission });
    } catch (err) {
      log.warn('taches', { message: err.message });
      if (board.mission) pilot.pause(board, 'Sauvegarde impossible. Vérifie le disque.');
    }
    this.ctx.send('taches:changed', { projectId, ...board });
    if (board.mission) this.tell(projectId, board);
  }

  // The mission needs the person, or is over. Not when they just did it themselves; a question of an AI is told by itself.
  tell(projectId, board) {
    const m = board.mission;
    const review = m.waiting && pilot.members(board).some((t) => t.state === 'a-relire') ? m.waiting : '';
    const now = m.status === 'running' ? review : m.status;
    const changed = board.told !== undefined && board.told !== now;
    Object.defineProperty(board, 'told', { value: now, writable: true, configurable: true }); // never sent nor saved
    if (!changed || !now || this.byPerson) return;
    const text = now === 'done' ? `Autopilot a terminé : ${pilot.members(board).length} étape(s) du plan faites.` : now === 'paused' ? `Autopilot est en pause. ${m.reason || ''}` : review ? `Autopilot t’attend. ${review}` : null;
    if (text) this.ctx.notifyDesktop?.(text.trim(), 'taches:open', { projectId });
  }

  control(projectId, action, options) {
    this.byPerson = true;
    try { return this.act(projectId, action, options); } finally { this.byPerson = false; }
  }

  act(projectId, action, options = {}) {
    const b = this.board(projectId);
    const m = b.mission;
    if (action === 'launch') {
      if (!closed(m)) throw new Error('Arrête ou termine la mission actuelle.');
      if (this.running(projectId).length) throw new Error('Attends la fin des étapes en cours.');
      const project = this.project(projectId);
      const before = { list: b.list, mission: m };
      b.mission = pilot.create({ ...options, goal: flat(project.description, 600) || `mener à bien le plan du projet « ${project.name} »` });
      b.list = b.list.filter((t) => t.pending);
      try {
        if (!this.gather(projectId)) throw new Error('Il n’y a pas d’étape libre dans le plan.');
        this.arm(projectId);
      } catch (err) { Object.assign(b, before); throw err; }
    } else {
      if (!m || m.id !== options.id) throw new Error('Cette mission a changé.');
      if (action === 'limits' && m.status === 'paused') {
        const values = pilot.limits(options);
        m.minutes = values.minutes;
        m.budget = values.budget;
        m.reason = pilot.exceeded(m) || 'Limites mises à jour. Reprends quand tu es prêt.';
      } else if (action === 'start') {
        if (!['draft', 'paused'].includes(m.status)) throw new Error('Mission indisponible.');
        this.arm(projectId);
      } else if (action === 'pause' && pilot.running(b)) pilot.pause(b, 'En pause. Les travaux engagés peuvent finir.');
      else if (action === 'stop' && !['done', 'stopped'].includes(m.status)) {
        pilot.pause(b, 'Mission arrêtée.', 'stopped');
        for (const task of pilot.members(b)) if (task.state === 'en-cours' && task.term) this.closeAgent(task.term);
      } else throw new Error('Action indisponible.');
    }
    this.save(projectId);
    if (pilot.running(b)) this.next(projectId);
    return b.mission;
  }

  arm(projectId) {
    const b = this.board(projectId);
    const m = b.mission;
    const project = this.project(projectId);
    if (projects.untrustedImport(project)) throw new Error('Vérifie ce projet avant de le lancer.');
    if (pilot.exceeded(m)) throw new Error(pilot.exceeded(m));
    const group = pilot.members(b);
    const there = (t) => !this.ctx.assemblage || this.ctx.assemblage.espaces.exists(project, t.copy);
    // Interrupted steps go on in their copy, with what is already done there.
    for (const t of group) if (t.cut && ['a-relire', 'a-faire'].includes(t.state)) Object.assign(t, { state: 'a-faire', pending: false, note: null, ...(there(t) ? {} : { cut: false, copy: null }) });
    for (const t of group) {
      if (t.pending && t.copy && !there(t)) {
        Object.assign(t, { pending: false, state: 'a-faire', copy: null, note: 'Copie absente. Relis cette étape avant de reprendre.' });
        this.save(projectId);
        throw new Error(t.note);
      }
    }
    if (group.some((t) => t.pending)) throw new Error('Examine les copies en attente dans Historique.');
    for (const task of group) if (task.state === 'a-faire') task.hold = false;
    this.gather(projectId);
    Object.assign(m, { status: 'running', since: Date.now(), seen: Date.now(), reason: null });
  }

  check(pid) {
    const b = this.board(pid);
    if (!pilot.running(b)) return false;
    pilot.beat(b.mission);
    const reason = pilot.exceeded(b.mission);
    if (!reason) return true;
    pilot.pause(b, reason);
    this.save(pid);
    return false;
  }

  missionFor(id) {
    const found = id && this.of((t) => t.term === id);
    if (!found) return null;
    const m = this.board(found.projectId).mission;
    return m?.id === found.task.mission ? { ...found, m } : null;
  }

  tokens(id, tokens) {
    const meter = this.meters.get(id);
    if (!meter) return;
    const { m, task, projectId } = meter;
    if (this.boards.get(projectId)?.mission !== m) return;
    const total = (tokens.input || 0) + (tokens.output || 0);
    if (!Number.isSafeInteger(total) || total <= meter.last) return;
    const delta = total - meter.last;
    meter.last = total;
    m.used += delta;
    task.tokens = (task.tokens || 0) + delta;
    if (!pilot.running(this.board(projectId)) || this.check(projectId)) this.save(projectId);
  }

  find(projectId, id) {
    const task = this.board(projectId).list.find((t) => t.id === id);
    if (!task) throw new Error('Cette étape n’est plus dans la mission.');
    return task;
  }

  blocked(projectId, task) {
    return (task.after || []).some((id) => !this.board(projectId).list.some((x) => x.id === id && x.state === 'fini'));
  }

  // A step done again: not while the next one builds on it.
  free(projectId, task) {
    if (this.running(projectId).some((x) => x.after?.includes(task.id))) throw new Error('Une étape en cours attendait celle-ci.');
  }

  // « C’est bon » (fini) or « Refaire » (a-faire).
  change(projectId, id, { state } = {}) {
    const task = this.find(projectId, id);
    if (!['a-faire', 'fini'].includes(state)) throw new Error('Action indisponible.');
    if (task.state === 'en-cours') throw new Error('Une IA travaille dessus : attends la fin ou arrête-la.');
    if (task.pending) throw new Error('Accepte ou refuse le travail dans Historique › À valider.');
    if (state === 'a-faire') this.free(projectId, task);
    this.leave(task);
    Object.assign(task, { state, hold: false, note: null, copy: null, cut: false });
    this.save(projectId);
    if (pilot.running(this.board(projectId))) this.next(projectId);
  }

  running(projectId) { return this.board(projectId).list.filter((t) => t.state === 'en-cours'); }

  // The AI whose subscription has the most left, and that does not work here already.
  pick(projectId, task) {
    const ready = require('./ipc/terminals').relays(this.ctx, this.project(projectId), null);
    if (task.agentId) return ready.includes(task.agentId) ? task.agentId : null;
    if (task.cut && ready.includes(task.by)) return task.by;
    const used = this.readUsage();
    // The AI on this PC is weaker: it helps once the subscriptions are nearly used up.
    const weak = (id) => (id === 'opencode' && this.ctx.locale?.chosen() ? 75 : 0);
    const load = (id) => weak(id) + Math.max(used[id]?.five?.used || 0, used[id]?.week?.used || 0) + 40 * this.running(projectId).filter((t) => t.by === id).length;
    const preferred = ready.filter((id) => Math.max(used[id]?.five?.used || 0, used[id]?.week?.used || 0) < 90);
    return (preferred.length ? preferred : ready.slice()).sort((a, b) => load(a) - load(b))[0] || null;
  }

  async launch(projectId, id) {
    const task = this.find(projectId, id);
    if (task.state !== 'a-faire') return;
    const board = this.board(projectId);
    const m = board.mission;
    if (m?.id !== task.mission || !this.check(projectId)) throw new Error('Lance Autopilot pour faire cette étape.');
    const allowed = () => board.mission === m && this.check(projectId);
    let agentId = this.pick(projectId, task);
    // An AI never checked since Brique opened may be signed out.
    if (agentId && !process.env.BRIQUE_FAKE_AGENT && (await loginInfo(agentId)).ok === false) agentId = this.pick(projectId, task);
    // Recheck after login. Reserve the slot synchronously before starting the terminal.
    if (this.find(projectId, id) !== task || task.state !== 'a-faire') return;
    if (!allowed()) return;
    if (this.blocked(projectId, task)) throw new Error('Une étape doit être faite avant celle-ci.');
    if (agentId && task.agentId && task.agentId !== agentId) throw new Error('Vérifie l’IA sélectionnée.');
    if (this.running(projectId).length >= m.parallel) throw new Error('Limite d’agents atteinte.');
    if (!agentId) throw new Error(task.agentId ? 'Cette IA n’est pas prête (pas connectée, ou à sa limite).' : 'Aucune IA prête : connecte-en une dans « Connexions », ou attends la fin de sa limite.');
    // An interrupted step: the same AI in its conversation when it can, else another one, in the same copy.
    const back = task.cut && task.copy ? { copy: task.copy, ...(task.slot && task.by === agentId ? { slot: task.slot, resume: true } : {}) } : null;
    Object.assign(task, { state: 'en-cours', by: agentId, hold: false, note: null, term: null, copy: back?.copy || null });
    this.save(projectId);
    try {
      if (!allowed()) throw new Error('Lancement suspendu.');
      const s = await this.startAgent({ projectId, agentId, team: 'tache-' + task.id.slice(0, 4),
        seul: true, droits: 'auto', ...back });
      if (!allowed() || !s.meta.espace) {
        await this.closeAgent(s.id);
        throw new Error('Mission suspendue ou copie indisponible.');
      }
      // Its tokens are the total of the conversation: one that goes on is not counted twice.
      const before = s.meta.slot && this.ctx.taskLog?.tokens?.get(s.meta.slot);
      const meter = before && [...this.meters.values()].find((x) => x.task === task && x.slot === s.meta.slot);
      this.meters.set(s.id, meter || { m, projectId, task, slot: s.meta.slot, last: before ? before.input + before.output : 0 });
      if (this.meters.size > 500) this.meters.delete(this.meters.keys().next().value);
      Object.assign(task, { term: s.id, copy: s.meta.espace || null, slot: s.meta.slot, by: s.meta.agentId, agent: `${s.meta.name} #${s.meta.number}` });
      if (this.ctx.delivery.push(s.id, this.request(projectId, task, Boolean(back))) === false) throw new Error('Cette IA s’est arrêtée au démarrage.');
      this.save(projectId);
    } catch (err) {
      const failedId = task.term;
      Object.assign(task, { state: 'a-faire', note: err.message, term: null });
      if (back) Object.assign(task, { copy: back.copy, cut: true });
      if (failedId) this.closeAgent(failedId);
      if (pilot.running(board)) pilot.pause(board, err.message);
      this.save(projectId);
      throw err;
    }
  }

  request(projectId, task, back) {
    return [
      // First, for the name of its conversation; never read as a command of the CLI.
      (/^[/!#]/.test(task.text) ? 'Étape : ' : '') + task.text,
      '(Étape du plan, déjà prise pour toi. Réalise-la, et rien d’autre, sans publication ni délégation.)',
      task.plus,
      back && 'Cette étape a été interrompue. Regarde ce qui est déjà fait dans ton dossier (git status, git diff), puis termine-la.',
      'Objectif global : ' + this.board(projectId).mission.goal,
      this.before(projectId, task).trim(),
      '(Quand c’est fini et testé, arrête-toi : Brique ajoute ton travail au projet.)',
      task.critere ? pilot.remind(task) : 'Si cette étape ne demande aucun changement de fichier et que tout est bon, termine ta réponse par cette ligne seule : ' + pilot.CHECKED,
    ].filter(Boolean).join('\n');
  }

  before(projectId, task) {
    const done = task.after?.length ? this.ctx.taskLog?.list?.(projectId) || [] : [];
    return pilot.handoff(this.board(projectId), task, (id) => done.find((e) => e.id === id)?.fait);
  }

  async next(projectId) {
    if (this.starting.has(projectId)) return;
    this.starting.add(projectId);
    try {
      for (;;) {
        const board = this.board(projectId);
        const m = board.mission;
        if (!this.check(projectId) || this.running(projectId).length >= m.parallel) break;
        const [gone] = this.fit(projectId);
        if (gone) throw new Error(`« ${flat(gone.etape, 80)} » n’est plus dans le plan. « Reprendre » suit le plan d’aujourd’hui.`);
        const free = pilot.members(board).filter((t) => t.state === 'a-faire' && !t.hold && !this.blocked(projectId, t));
        const task = free.filter((t) => !t.other).find((t) => this.pick(projectId, t));
        if (!task) {
          if (!this.running(projectId).length && !pilot.members(board).some((t) => t.state === 'a-relire')) {
            if (pilot.members(board).some((t) => t.state !== 'fini')) pilot.pause(board, free.find((t) => t.other)?.other || 'Aucune étape disponible. Vérifie les agents et l’ordre des étapes.');
            this.save(projectId);
          }
          break;
        }
        await this.launch(projectId, task.id);
      }
    } catch (err) {
      log.warn('taches', { message: err.message });
      const b = this.boards.get(projectId);
      if (b && pilot.running(b)) { pilot.pause(b, err.message); this.save(projectId); }
    } finally { this.starting.delete(projectId); }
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
    if (found && result.entry) Object.assign(found.task, { entry: result.entry, ...(result.files ? { files: result.files.slice(0, 40) } : {}) });
    if (found && result.checked) this.settle(found, { state: 'verifie' });
    else if (found && result.state === 'rien') this.verify(id, found.task).catch(log.catcher('taches'));
    else if (found) this.settle(found, result);
    else if (copy) this.decided(projectId, copy, result);
  }

  // A step that changed nothing (a check): its answer says whether it is over. Its transcript may be written a moment later.
  async verify(id, task) {
    const ok = await this.confirmed(id);
    const found = this.of((t) => t === task && t.term === id && t.state === 'en-cours');
    this.settle(found, { state: ok ? 'verifie' : 'rien' });
  }

  // null: Brique cannot read the conversation of that AI.
  async confirmed(id) {
    let ok = false;
    for (let i = 0; i < 4 && !ok; i++) {
      if (i) await new Promise((r) => setTimeout(r, 500));
      const talk = await this.ctx.conversation?.(id)?.catch(() => null);
      if (talk?.lisible === false) return null;
      const items = talk?.items || [];
      const last = items.slice(items.findLastIndex((x) => x.k === 'toi') + 1).findLast((x) => x.k === 'texte');
      ok = pilot.checked(last?.text);
    }
    return ok;
  }

  decided(projectId, copy, result) {
    // History can be opened before the task board, or the copy resumed in a new terminal.
    const task = this.board(projectId).list.find((t) => t.copy === copy && (t.pending || t.cut || t.state === 'en-cours'));
    if (task) this.settle({ projectId, task }, result);
  }

  settle(found, { state, why, unmet, command, vide } = {}) {
    if (!found) return;
    const { projectId, task } = found;
    // vide: nothing to accept in its copy.
    task.pending = Boolean(task.copy && !vide && !['ajoute', 'refuse', 'rien', 'verifie'].includes(state));
    if (state === 'refuse') Object.assign(task, { state: 'a-faire', copy: null, hold: true, note: 'Travail refusé : précise l’étape, puis « Reprendre ».' });
    else if (state === 'ajoute' || state === 'verifie') Object.assign(task, { state: 'fini', note: null, end: Date.now() });
    else Object.assign(task, { state: 'a-relire', note: REASONS[state] || why || 'À décider dans Historique › À valider.' });
    Object.assign(task, { outcome: state, cut: false });
    if (unmet && state === 'a-valider') task.note = 'L’IA n’a pas confirmé le critère. À valider dans Historique.';
    if (state === 'tests') task.note = `${command ? `« ${command} » échoue.` : 'Tests échoués.'} ${vide ? 'Regarde sa réponse, puis relance l’étape ou valide-la.' : 'Vérifie la copie ou confie-la à une autre IA.'}`;
    if (state === 'tests' && pilot.running(this.board(projectId))) pilot.pause(this.board(projectId), 'Tests échoués. Vérifie le travail dans Historique.');
    if (state === 'refuse' && pilot.running(this.board(projectId))) pilot.pause(this.board(projectId), 'Travail refusé. Vérifie le plan.');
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
    const meter = this.meters.get(from);
    if (meter) {
      this.meters.delete(from);
      this.meters.set(to, meter);
    }
    Object.assign(found.task, { term: to, by: meta.agentId, agent: `${meta.name} #${meta.number}` });
    this.save(found.projectId);
  }

  // Closed by the person, or stopped by itself.
  gone(id) {
    const found = this.of((t) => t.term === id);
    if (!found) return;
    if (found.task.state === 'en-cours' && pilot.running(this.board(found.projectId))) {
      pilot.pause(this.board(found.projectId), 'Une IA s’est arrêtée. « Reprendre » continue l’étape là où elle en était.');
    }
    found.task.term = null;
    if (found.task.state === 'en-cours' && found.task.copy &&
        this.ctx.assemblage?.espaces.exists(this.project(found.projectId), found.task.copy)) {
      Object.assign(found.task, { state: 'a-relire', pending: true, cut: true, note: CUT });
    }
    if (found.task.state === 'en-cours') Object.assign(found.task, { state: 'a-faire', hold: true, note: 'L’IA s’est arrêtée avant la fin.' });
    this.save(found.projectId);
    this.next(found.projectId);
  }
}

module.exports = { Taches };
