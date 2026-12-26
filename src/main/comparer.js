// « Comparer »: the same request to two or three AIs, each alone in its own copy. The person keeps one result, the
// others go. Only the summary is persisted: if Brique closes, the works wait in « À valider » like any other.
const projects = require('./projects');
const log = require('./log');
const { byId, loginInfo } = require('./agents');
const { dirOf } = require('./espaces');

const MAX = 3;
// Its tools that would tell it, or the project, about a work that is not chosen yet.
const ALONE = {
  equipe: 'Tu travailles seul, dans ta copie : rien à prendre ni à dire. Continue.',
  memoire: 'Pas maintenant : la personne compare ton travail à celui d’une autre IA. Continue.',
  github: 'Pas maintenant : la personne compare ton travail à celui d’une autre IA, rien ne part avant son choix. Continue.',
  cles: 'Pas maintenant : la personne compare ton travail à celui d’une autre IA. Lis la variable dans le code et continue.',
};

class Comparer {
  constructor(ctx, { start = null, close = null, archive = null } = {}) {
    this.ctx = ctx;
    this.archive = archive;
    const saved = archive && require('./json-file').readJson(archive, []).data;
    this.history = Array.isArray(saved) ? saved : [];
    this.all = new Map(); // project id -> { text, at, sides }
    this.startAgent = start || (async (opts) => {
      const t = require('./ipc/terminals');
      await t.roomForAgent(ctx, opts.projectId);
      return t.startAgent(ctx, opts);
    });
    this.closeAgent = close || ((id) => require('./ipc/terminals').closeAgent(ctx, id));
  }

  project(projectId) {
    const project = projects.get(projectId);
    if (!project) throw new Error('Projet introuvable.');
    return project;
  }

  state(projectId) { return this.all.get(projectId) || null; }
  record(projectId, outcome) {
    const now = this.state(projectId);
    if (!this.archive || !now) return;
    const sides = now.sides.map(({ name, tests, state, ms, files, answer }) =>
      ({ name, tests, state, ms, files: files?.length, answer: answer?.slice(0, 1500) }));
    const item = { projectId, at: now.at, text: now.text.slice(0, 1000), sides, outcome };
    this.history = [item, ...this.history.filter((x) => x.projectId !== projectId || x.at !== now.at)].slice(0, 30);
    try { require('./json-file').writeJsonAtomic(this.archive, this.history); }
    catch (err) { log.warn('comparer', { message: err.message }); }
  }

  changed(projectId) {
    this.record(projectId, null);
    this.ctx.send('comparer:changed', { projectId, now: this.state(projectId) });
    this.ctx.assemblage?.changed(projectId);
  }

  // The AIs that can take part now.
  ready(projectId) { return require('./ipc/terminals').relays(this.ctx, this.project(projectId), null); }

  // Its comparison and its side, for the terminal of an agent. null: an agent like the others.
  of(id) {
    for (const [projectId, now] of this.all) {
      const side = id && now.sides.find((s) => s.term === id);
      if (side) return { projectId, now, side };
    }
    return null;
  }

  copies(projectId) { return (this.state(projectId)?.sides || []).map((s) => s.copy).filter(Boolean); }

  refuses(id, tool, { action } = {}) {
    if (!this.of(id) || (tool === 'memoire' && !['retenir', 'modifier', 'archiver'].includes(action)) || (tool === 'github' && !['creer', 'envoyer', 'ecrire'].includes(action))) return null;
    return ALONE[tool] || null;
  }

  async prepare(projectId, text, agentIds) {
    const project = this.project(projectId);
    const ask = String(text || '').trim();
    const ids = [...new Set(agentIds || [])];
    if (!ask) throw new Error('Écris d’abord ta demande.');
    if (ids.length < 2 || ids.length > MAX) throw new Error('Choisis deux ou trois IA.');
    if (process.env.BRIQUE_NO_VERSIONS) throw new Error('Impossible de comparer sans les copies du projet.');
    if (this.all.has(projectId)) throw new Error('Une comparaison est déjà ouverte : garde un résultat, ou laisse tomber.');
    const ready = this.ready(projectId);
    for (const id of ids) {
      if (!ready.includes(id) || (!process.env.BRIQUE_FAKE_AGENT && (await loginInfo(id)).ok === false)) throw new Error(`${byId(id)?.name || 'Cette IA'} n’est pas prête (pas connectée, ou à sa limite).`);
    }
    if (this.all.has(projectId)) throw new Error('Une comparaison est déjà ouverte.');
    const now = { text: ask, at: Date.now(), sides: ids.map((agentId) => ({ agentId, name: byId(agentId).name, state: 'demarre' })) };
    this.all.set(project.id, now);
    this.changed(projectId);
  }

  async run(projectId) {
    const project = this.project(projectId);
    const now = this.state(projectId);
    // One after the other: each copy is made from the same project.
    for (const side of now.sides) {
      if (this.state(projectId) !== now) return;
      try {
        const s = await this.startAgent({ projectId, agentId: side.agentId, team: 'comparaison', seul: true });
        Object.assign(side, { term: s.id, copy: s.meta.espace, name: `${s.meta.name} #${s.meta.number}`, state: 'en-cours', since: Date.now() });
        if (this.state(projectId) !== now) { await this.remove(project, side); return; }
        if (this.ctx.delivery.push(s.id, `${now.text}\n(Quand c’est fini et testé, arrête-toi et dis en quelques lignes ce que tu as fait. Tu travailles seul dans ta copie : n’écris rien dans memoire-ia.)`) === false) throw new Error('Cette IA s’est arrêtée au démarrage.');
      } catch (err) {
        log.warn('comparer', { jeu: projectId, message: err.message });
        Object.assign(side, { state: 'arrete', why: err.message });
      }
      this.changed(projectId);
    }
  }

  // The request of one side is over (assemblage.js): tested and shown, never added by itself.
  async finish(id, { project, entry }) {
    const { side } = this.of(id);
    const { assemblage } = this.ctx;
    side.ms = Date.now() - side.since;
    if (entry.status !== 'done') {
      Object.assign(side, { state: 'arrete', why: 'Elle s’est arrêtée avant la fin.' });
      this.changed(project.id);
      return 'compare';
    }
    side.state = 'verifie';
    assemblage.busy.add(id);
    this.changed(project.id);
    try {
      side.answer = await this.answer(id) || side.answer;
      const done = await assemblage.espaces.finish(project, side.copy, this.name(project.id, side), { manual: true, test: !projects.untrustedImport(project) });
      const { files } = done.state === 'rien' ? { files: [] } : await assemblage.espaces.changes(project, side.copy);
      Object.assign(side, { files, state: { rien: 'rien', conflit: 'conflit', attente: 'conflit' }[done.state] || 'fini', tests: done.state === 'tests' ? 'non' : done.tests || null, output: done.state === 'tests' ? done.output : null, why: done.why || null });
    } catch (err) {
      log.warn('comparer', { jeu: project.id, message: err.message });
      Object.assign(side, { state: 'arrete', why: err.message });
    } finally {
      assemblage.busy.delete(id);
      this.changed(project.id);
      this.ctx.delivery.deliver(id);
    }
    return 'compare';
  }

  name(projectId, side) { return `${side.name} : ${this.state(projectId).text.replace(/\s+/g, ' ').slice(0, 120)}`; }

  // The last thing it said.
  async answer(id) {
    const { items = [] } = await Promise.resolve(this.ctx.conversation?.(id)).catch(() => null) || {};
    return [...items].reverse().find((x) => x.k === 'texte')?.text.slice(0, 6000) || null;
  }

  side(projectId, n) {
    const now = this.state(projectId);
    const side = now?.sides.find((s) => s.copy === Number(n));
    if (!side) throw new Error('Cette comparaison est finie.');
    return { now, side };
  }

  // « Garder »: this work goes into the project, the others go. Its AI goes on like any other.
  // anyway: even if its tests fail, once the person has seen that they do.
  async keep(projectId, n, anyway = false) {
    const project = this.project(projectId);
    const { now, side } = this.side(projectId, n);
    const { assemblage } = this.ctx;
    if (!['fini', 'conflit'].includes(side.state)) throw new Error('Cette IA n’a pas fini.');
    if (now.keeping) return null;
    now.keeping = true;
    this.changed(projectId);
    if (side.term) assemblage.busy.add(side.term);
    try {
      const meta = assemblage.meta(side.term);
      const done = await assemblage.add(project, side.copy, this.name(projectId, side), { force: anyway && side.tests === 'non', meta });
      if (done.state === 'tests') {
        Object.assign(side, { state: 'fini', tests: 'non', output: done.output, why: 'Les tests échouent. Corrige-les, ou garde ce résultat quand même.' });
        throw new Error(side.why);
      }
      if (done.state === 'conflit') {
        Object.assign(side, { state: 'conflit', why: null });
        return done;
      }
      if (done.state !== 'ajoute' && done.state !== 'rien') throw new Error(done.why || 'Pas ajouté : réessaie.');
      this.record(projectId, 'Gardé : ' + side.name);
      this.all.delete(projectId);
      if (meta) {
        delete meta.teamName;
        this.ctx.send('term:meta', { id: side.term, meta });
      }
      for (const other of now.sides) if (other !== side) await this.remove(project, other);
      return done;
    } finally {
      now.keeping = false;
      if (side.term) { assemblage.busy.delete(side.term); this.ctx.delivery.deliver(side.term); }
      if (!side.term && !this.all.has(projectId)) await assemblage.leave(project, side.copy);
      this.changed(projectId);
    }
  }

  // The same lines changed in the project meanwhile: that AI puts both together.
  repair(projectId, n) {
    const { side } = this.side(projectId, n);
    const ask = side.term && require('./espaces').askAgent(this.ctx.assemblage.espaces.state(this.project(projectId), side.copy) || {});
    if (!ask || this.ctx.delivery.push(side.term, ask, { quiet: true }) === false) throw new Error('Cette IA ne tourne plus.');
    Object.assign(side, { state: 'en-cours', since: Date.now() });
    this.changed(projectId);
  }

  // « Laisser tomber »: nothing of it goes into the project.
  async drop(projectId) {
    const project = this.project(projectId);
    const now = this.state(projectId);
    if (!now) return;
    if (now.keeping) throw new Error('Un résultat est en train d’être ajouté.');
    this.record(projectId, 'Abandonnée');
    this.all.delete(projectId);
    this.changed(projectId);
    for (const side of now.sides) await this.remove(project, side);
    this.changed(projectId);
  }

  // One side goes: its site, its AI, its copy.
  async remove(project, side) {
    const { espaces } = this.ctx.assemblage;
    this.ctx.apercu?.stop(this.place(project, side.copy).id);
    try {
      if (side.term) await this.closeAgent(side.term);
      if (!side.copy || !espaces.exists(project, side.copy)) return;
      await espaces.refuse(project, side.copy);
      await this.ctx.assemblage.leave(project, side.copy);
    } catch (err) { log.warn('comparer', { jeu: project.id, message: err.message }); }
  }

  // The site of one side runs from its copy.
  place(project, n) { return { id: `${project.id}/copie-${n}`, dir: dirOf(project.id, n) }; }

  moved(from, to, meta) {
    const found = this.of(from);
    if (!found) return;
    Object.assign(found.side, { term: to, name: `${meta.name} #${meta.number}` });
    this.changed(found.projectId);
  }

  // Closed by the person, or stopped by itself. What it made stays to choose.
  gone(id) {
    const found = this.of(id);
    if (!found) return;
    found.side.term = null;
    if (['demarre', 'en-cours'].includes(found.side.state)) Object.assign(found.side, { state: 'arrete', why: 'Elle s’est arrêtée avant la fin.' });
    this.changed(found.projectId);
  }
}

module.exports = { Comparer };
