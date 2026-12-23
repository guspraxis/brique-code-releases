// Two AIs changing the same file at once, each in its copy: seen in their real changes (git status), whatever they
// said they would do. The second one is told once, with its next tool call or request (equipe.js prevenir): both works
// are put together at the end anyway (espaces.js), so nothing is typed to it for that.
const EVERY_MS = 45 * 1000;

class Vigie {
  // agents(projectId): [{ tag, agent, espace, status }]. changed(projectId, agent): its files not in the project yet.
  constructor({ equipe, agents, changed }) {
    Object.assign(this, { equipe, agents, changed });
    this.first = new Map(); // project id -> Map file -> the tag seen on it first
    this.told = new Set(); // `${project}|${tag}|${other}|${file}`
  }

  async look(projectId) {
    const list = this.agents(projectId).filter((a) => a.espace || a.status === 'busy');
    if (list.length < 2 || !list.some((a) => a.status === 'busy')) return [];
    const on = new Map(); // file -> tags
    for (const a of list) for (const f of await this.changed(projectId, a).catch(() => [])) on.set(f, [...(on.get(f) || []), a]);
    const before = this.first.get(projectId) || new Map();
    const first = new Map();
    const pairs = new Map(); // `${late}|${other}` -> { late, other, files }
    for (const [file, by] of on) {
      const owner = by.find((a) => this.equipe.holds(projectId, a.tag, file)) || by.find((a) => a.tag === before.get(file)) || by[0];
      first.set(file, owner.tag);
      for (const late of by.filter((a) => a !== owner)) {
        const id = `${projectId}|${late.tag}|${owner.tag}|${file}`;
        if (this.told.has(id)) continue;
        this.told.add(id);
        const key = `${late.tag}|${owner.tag}`;
        if (!pairs.has(key)) pairs.set(key, { late, other: owner, files: [] });
        pairs.get(key).files.push(file);
      }
    }
    this.first.set(projectId, first);
    // Settled: told again if it happens again later.
    for (const id of this.told) if (id.startsWith(`${projectId}|`) && !((on.get(id.split('|').slice(3).join('|')) || []).length > 1)) this.told.delete(id);
    for (const { late, other, files } of pairs.values()) {
      this.equipe.prevenir(projectId, late.tag, `${other.agent} change aussi ${files.slice(0, 5).join(', ')} en ce moment, dans sa copie. Ne touche là que ce qu’il faut pour ta demande : vos deux travaux seront réunis à la fin.`);
    }
    return [...pairs.values()];
  }

  start(projectIds) {
    let busy = false;
    this.timer = setInterval(async () => {
      if (busy) return;
      busy = true;
      try { for (const id of projectIds()) await this.look(id); } catch { /* next time */ } finally { busy = false; }
    }, EVERY_MS);
    this.timer.unref?.();
  }
}

module.exports = { Vigie };
