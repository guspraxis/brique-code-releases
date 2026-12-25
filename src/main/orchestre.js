// « Orchestrateur »: the AI the person chose leads with a strong model, and gives each task to a helper of the right
// size, among the AIs of this PC. The chief cuts and sizes the work, Brique only picks the model.
const { EFFORTS, clean } = require('./modeles');

// The families of each brand, the best for that size first, and the effort.
const MODELES = {
  claude: { petite: [['sonnet', 'haiku', 'opus'], 'medium'], moyenne: [['opus', 'sonnet'], 'medium'], grosse: [['opus', 'sonnet'], 'high'], enorme: [['fable', 'opus'], 'high'] },
  codex: { petite: [['luna', 'terra', 'sol'], 'medium'], moyenne: [['sol', 'terra'], 'medium'], grosse: [['astra', 'sol'], 'high'], enorme: [['astra', 'sol'], 'xhigh'] },
  agy: { petite: [['hydrogen', 'flash'], 'medium'], moyenne: [['carbon', 'gemini.*pro', 'hydrogen'], 'medium'], grosse: [['carbon', 'gemini.*pro'], 'high'], enorme: [['carbon', 'gemini.*pro'], 'xhigh'] },
  gemini: { petite: [['flash'], null], moyenne: [['pro'], null], grosse: [['pro'], null], enorme: [['pro'], null] },
};
// Which brand first for each size.
const RANG = {
  petite: ['agy', 'claude', 'codex', 'gemini', 'opencode'],
  moyenne: ['claude', 'codex', 'agy', 'gemini', 'opencode'],
  grosse: ['codex', 'claude', 'agy', 'gemini', 'opencode'],
  enorme: ['claude', 'codex', 'agy', 'gemini', 'opencode'],
};
const TAILLES = Object.keys(RANG);
const FULL = 85; // % of a subscription
const TOGETHER = 2; // helpers of one brand, before the next one gets a turn

const SUFFIX = new RegExp(`-(${EFFORTS.join('|')})$`);
const textOf = (m) => `${m.id} ${m.vrai || ''} ${m.nom || ''}`.toLowerCase();
const version = (m) => { const [, a, b] = /(\d{1,2})(?:[.-](\d{1,2})(?!\d))?/.exec(`${m.vrai || m.id}`.replace(/\d{6,}/g, '')) || []; return a ? Number(a) + Number(b || 0) / 100 : 0; };

// The effort asked, or the nearest one below that this model has.
function effortOf(wanted, efforts) {
  if (!wanted || (efforts && !efforts.length)) return null;
  const at = EFFORTS.indexOf(wanted);
  if (!efforts) return EFFORTS[Math.min(at, EFFORTS.indexOf('high'))];
  return EFFORTS.slice(0, at + 1).reverse().find((e) => efforts.includes(e)) || efforts.find((e) => EFFORTS.includes(e)) || null;
}

// The newest model of the best family that this account has: { modele, effort, nom }. No list yet: Claude Code knows its
// families by their name, the others keep the model of the account.
function forSize(agentId, taille, liste = null) {
  const [families, effort] = MODELES[agentId]?.[taille] || [[], null];
  const all = liste?.modeles || [];
  for (const family of families) {
    const found = all.filter((m) => new RegExp(family).test(textOf(m)) && !/lite|\[1m\]/i.test(m.id));
    if (!found.length) continue;
    const newest = Math.max(...found.map(version));
    const last = found.filter((m) => version(m) === newest);
    // « gemini-4-hydrogen-high »: the effort is in its name.
    const named = last.filter((m) => SUFFIX.test(m.id));
    if (named.length) {
      const e = effortOf(effort, named.map((m) => SUFFIX.exec(m.id)[1]));
      const m = named.find((x) => x.id.endsWith(`-${e}`));
      return { modele: m.id, effort: null, nom: m.nom };
    }
    return { modele: last[0].id, effort: effortOf(effort, last[0].efforts || liste.efforts), nom: last[0].nom };
  }
  if (agentId === 'claude' && !all.length) return { modele: families[0], effort, nom: families[0][0].toUpperCase() + families[0].slice(1) };
  return { modele: null, effort: null, nom: null };
}

// What the person fixed for that size: { agentId, modele }.
function fixed(pin, taille, lists) {
  const liste = lists(pin.agentId);
  const m = liste?.modeles?.find((x) => x.id === pin.modele);
  const effort = MODELES[pin.agentId]?.[taille][1];
  return { modele: pin.modele, effort: SUFFIX.test(pin.modele) ? null : effortOf(effort, m?.efforts || liste?.efforts), nom: m?.nom || pin.modele };
}

// The AIs that could do a task of that size, the best first: [{ agentId, modele, effort, nom }]. ready: the ones that can
// work now. live: the brand of each helper at work. used(id): how much of its subscription is gone. shaky(id): it just failed.
function choices(taille, { ready, lists = () => null, pins = {}, live = [], used = () => 0, shaky = () => false }) {
  // One whose right model is not known would use the one of the account, often the biggest.
  const rank = ({ agentId: id, modele }) => RANG[taille].indexOf(id) + (live.filter((x) => x === id).length >= TOGETHER ? 5 : 0) + (modele ? 0 : 8) + (used(id) >= FULL ? 20 : 0) + (shaky(id) ? 40 : 0);
  const out = ready.filter((id) => RANG[taille].includes(id)).map((agentId) => ({ agentId, ...forSize(agentId, taille, lists(agentId)) })).sort((a, b) => rank(a) - rank(b));
  const pin = pins?.[taille];
  return pin && ready.includes(pin.agentId) ? [{ agentId: pin.agentId, ...fixed(pin, taille, lists) }, ...out.filter((c) => c.agentId !== pin.agentId)] : out;
}

// What an AI is really started with. The chief: its strong model, unless the person chose one.
function real(agentId, reglage, liste = null) {
  const { modele, effort, orchestre } = clean(reglage);
  if (!orchestre || modele) return { modele, effort };
  const strong = forSize(agentId, 'grosse', liste);
  return { modele: strong.modele, effort: effort || strong.effort };
}

// Told to the chief with each request.
const said = (names) => `mode orchestrateur, tu es le chef : suis .brique/guides/orchestrateur.md. Aides : ${TAILLES.map((t) => `${t} = ${names[t] || 'aucune'}`).join(', ')}`;

// The reports of a chief's helpers, given together: each one alone would make it read its whole conversation again.
// open(projectId, chief): the helpers still at work. tell(projectId, chief, text).
class Rapports {
  constructor({ open, tell, everyMs = 2000, maxMs = 10 * 60 * 1000 }) {
    Object.assign(this, { open, tell, everyMs, maxMs, boxes: new Map(), timer: null });
  }

  // now: it cannot wait (a helper that stopped).
  add(projectId, chief, text, { now = false } = {}) {
    const key = `${projectId}\n${chief}`;
    const box = this.boxes.get(key) || { projectId, chief, texts: [], at: Date.now() };
    box.texts.push(text);
    box.now ||= now;
    this.boxes.set(key, box);
    this.check();
  }

  waits(projectId, chief) { return this.boxes.has(`${projectId}\n${chief}`); }

  check() {
    for (const [key, box] of this.boxes) {
      const left = this.open(box.projectId, box.chief);
      if (left.length && !box.now && Date.now() - box.at < this.maxMs) continue;
      this.boxes.delete(key);
      this.tell(box.projectId, box.chief, `${box.texts.join(' ')} ${left.length ? `Encore au travail : ${left.join(', ')}.` : 'Toutes tes aides ont fini : relis ce qui a changé, teste l’ensemble, puis corrige, confie la suite ou réponds à la personne.'}`);
    }
    if (this.boxes.size && !this.timer) { this.timer = setInterval(() => this.check(), this.everyMs); this.timer.unref?.(); }
    if (!this.boxes.size && this.timer) { clearInterval(this.timer); this.timer = null; }
  }
}

module.exports = { TAILLES, forSize, choices, real, said, Rapports };
