// The model and the effort of each AI: the ones of the person's own account unless they choose others, and the lists to
// choose from, asked to each program itself (no request leaves, nothing is spent).
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { resolveCommand } = require('./paths');
const { writeJsonAtomic } = require('./json-file');
const { run, talk, said } = require('./programme');
const log = require('./log');

const EFFORTS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
const OLD_MS = 60 * 60 * 1000;

// { modele, effort }, null where the account decides. orchestre: it leads helpers (orchestre.js).
function clean(reglage) {
  const { modele, effort, orchestre } = reglage || {};
  return {
    modele: typeof modele === 'string' && /^[\w.:/@[\]()-]{1,120}$/.test(modele) && !modele.startsWith('-') ? modele : null,
    effort: typeof effort === 'string' && /^[a-z]{2,16}$/.test(effort) ? effort : null,
    ...(orchestre === true && { orchestre }),
  };
}
const same = (a, b) => { const [x, y] = [clean(a), clean(b)]; return x.modele === y.modele && x.effort === y.effort && x.orchestre === y.orchestre; };

const chosen = (prefs, agentId) => clean(prefs.get('reglages')?.[agentId]);
function choose(prefs, agentId, reglage) {
  const next = clean(reglage);
  prefs.set('reglages', { ...(prefs.get('reglages') || {}), [agentId]: next });
  return next;
}

// The chief's helpers: its model, one step less of effort when it has one (several work at once).
function helper(reglage) {
  const { modele, effort } = clean(reglage);
  const at = EFFORTS.indexOf(effort);
  return { modele, effort: effort && at < 0 ? 'high' : at > 1 ? EFFORTS[at - 1] : effort };
}

// What the person chose in Claude Code itself: Brique starts it without their settings file (projects.js).
function claudeOwn(home = os.homedir()) {
  try {
    const { model, effortLevel } = JSON.parse(fs.readFileSync(path.join(process.env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), 'settings.json'), 'utf8'));
    return clean({ modele: model, effort: effortLevel });
  } catch { return clean(); }
}

// Older Antigravity versions refuse to start with an option they do not know.
let agyHelp = null;
function agyTakes(option) {
  if (agyHelp === null) {
    const c = resolveCommand('agy', ['--help']);
    try { agyHelp = c ? execFileSync(c.file, c.args, { encoding: 'utf8', timeout: 5000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }) : ''; } catch (err) { agyHelp = `${err.stdout || ''}${err.stderr || ''}`; }
  }
  return new RegExp(`${option}\\b`).test(agyHelp);
}

// changed: the conversation had another choice (Claude Code goes on with the model it had, unless told).
function args(agentId, reglage, { changed = false, own = claudeOwn, takes = agyTakes } = {}) {
  let { modele, effort } = clean(reglage);
  if (agentId === 'claude') {
    const mine = own();
    modele ||= mine.modele || (changed ? 'default' : null);
    effort ||= mine.effort;
  }
  switch (agentId) {
    case 'claude': return [...(modele ? ['--model', modele] : []), ...(effort ? ['--effort', effort] : [])];
    case 'codex': return [...(modele ? ['-c', `model="${modele}"`] : []), ...(effort ? ['-c', `model_reasoning_effort="${effort}"`] : [])];
    case 'agy': return [...(modele && takes('--model') ? ['--model', modele] : []), ...(effort && takes('--effort') ? ['--effort', effort] : [])];
    case 'gemini': return modele ? ['-m', modele] : [];
    case 'opencode': return modele ? ['--model', modele] : [];
    default: return [];
  }
}

// ---- The lists ----
// { modeles: [{ id, nom, vrai, detail, efforts, effort, defaut }], compte: { modele, effort } }
const FAMILY = { opus: 'Pour le travail difficile et tous les jours', fable: 'Pour les problèmes les plus durs', sonnet: 'Rapide, pour les demandes simples', haiku: 'Le plus rapide et le plus léger' };

// « claude-opus-5-6 » → « Opus 5.6 »
function nameOf({ resolvedModel, displayName, value }) {
  const name = require('./game-totals').modelName(resolvedModel || '');
  return name && name !== resolvedModel ? `${name}${/\[1m\]/i.test(value) ? ' (1M)' : ''}` : displayName || value;
}

function fromClaude(models = [], own = clean()) {
  const def = models.find((m) => m.value === 'default');
  const list = models.filter((m) => m.value !== 'default').map((m) => ({
    id: m.value, nom: nameOf(m), vrai: m.resolvedModel || null,
    detail: FAMILY[m.value] || '', efforts: m.supportsEffort === false ? [] : m.supportedEffortLevels || [], effort: null, defaut: Boolean(def?.resolvedModel) && m.resolvedModel === def.resolvedModel,
  }));
  // Two names of the same model: the default one once.
  const first = list.find((m) => m.defaut);
  for (const m of list) if (m !== first) m.defaut = false;
  return { modeles: list, compte: { modele: own.modele, effort: own.effort } };
}

function fromCodex(models = [], config = {}) {
  return {
    modeles: models.filter((m) => !m.hidden).map((m) => ({
      id: m.model || m.id, nom: m.displayName || m.id, vrai: m.model || m.id, detail: '',
      efforts: (m.supportedReasoningEfforts || []).map((e) => e.reasoningEffort || e).filter((e) => typeof e === 'string'), effort: m.defaultReasoningEffort || null, defaut: Boolean(m.isDefault),
    })),
    compte: clean({ modele: config?.model, effort: config?.model_reasoning_effort }),
  };
}

// What a session of the Agent Client Protocol says of itself: configOptions, or the older « models ».
function fromAcp({ configOptions, models } = {}) {
  const flat = (o) => (o?.options || []).flatMap((x) => x.options || [x]);
  const model = (configOptions || []).find((o) => o.category === 'model');
  const effort = (configOptions || []).find((o) => o.category === 'thought_level');
  const list = model ? flat(model).map((x) => ({ id: x.value, nom: x.name || x.value })) : (models?.availableModels || []).map((x) => ({ id: x.modelId, nom: x.name || x.modelId }));
  const now = model ? model.currentValue : models?.currentModelId || null;
  if (!list.length) return null;
  return {
    modeles: list.map((m) => ({ ...m, vrai: m.id, detail: '', efforts: null, effort: null, defaut: false })),
    efforts: flat(effort).map((x) => x.value), modele: now, effort: effort?.currentValue || null,
  };
}

// One line a model, its name first: « agy models », « opencode models ».
function fromLines(text) {
  const ids = String(text || '').replace(/\x1b\[[0-9;]*m/g, '').split('\n').map((l) => l.trim().replace(/^[*•>-]\s+/, '').split(/\s{2,}|\t/)[0].trim()).filter((l) => /^[\w.:/@-]{3,120}$/.test(l) && /[-/]/.test(l));
  return [...new Set(ids)].map((id) => ({ id, nom: id, vrai: id, detail: '', efforts: null, effort: null, defaut: false }));
}

// An older Claude Code that does not give its list.
const CLAUDE = [['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku']].map(([id, nom]) => ({ id, nom, vrai: null, detail: FAMILY[id], efforts: ['low', 'medium', 'high'], effort: null, defaut: false }));
const GEMINI = [['pro', 'Pro'], ['flash', 'Flash'], ['flash-lite', 'Flash Lite']].map(([id, nom]) => ({ id, nom, vrai: null, detail: '', efforts: [], effort: null, defaut: false }));

const ASK = {
  // The question the Agent SDK asks to know the models; the program is stopped before any request.
  claude: (env) => talk(run('claude', ['-p', '--safe-mode', '--no-session-persistence', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'], { env }), (m) => {
    if (m.type !== 'control_response') return null;
    if (!m.response?.response?.models) throw new Error(m.response?.error || 'pas de liste');
    return fromClaude(m.response.response.models, claudeOwn());
  }, [{ type: 'control_request', request_id: 'modeles', request: { subtype: 'initialize' } }]),
  codex: () => {
    const got = {};
    const child = run('codex', ['app-server']);
    return talk(child, (m) => {
      if (m.id === 2) got.models = m.result?.data || [];
      if (m.id === 3) got.config = m.result?.config || {};
      return got.models && got.config && fromCodex(got.models, got.config);
    }, [
      { id: 1, method: 'initialize', params: { clientInfo: { name: 'brique-code', title: 'Brique Code', version: require('../../package.json').version }, capabilities: null } }, { method: 'initialized' },
      { id: 2, method: 'model/list', params: {} }, { id: 3, method: 'config/read', params: { includeLayers: false } },
    ]);
  },
  agy: async () => ({ modeles: fromLines(await said(run('agy', ['models']))), compte: clean() }),
  opencode: async () => ({ modeles: fromLines(await said(run('opencode', ['models']))), compte: clean() }),
  gemini: async () => ({ modeles: GEMINI, compte: clean() }),
};

class Modeles {
  // changed(agentId): its list is new.
  constructor({ file = null, changed = () => {}, env = () => ({}), ask = ASK } = {}) {
    Object.assign(this, { file, changed, env, ask, asking: new Map() });
    try { this.lists = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { this.lists = {}; }
  }

  // At once what is known; asked again behind when it is old.
  list(agentId) {
    const known = this.lists[agentId] || null;
    if (!known || Date.now() - known.at > OLD_MS) this.refresh(agentId);
    return known ? { ...known, compte: agentId === 'claude' ? claudeOwn() : known.compte } : { modeles: [], compte: clean(), attend: this.asking.has(agentId) };
  }

  refresh(agentId) {
    if (!this.ask[agentId] || this.asking.has(agentId)) return this.asking.get(agentId) || Promise.resolve();
    const going = Promise.resolve().then(() => this.ask[agentId](this.env(agentId))).then((got) => {
      this.asking.delete(agentId);
      // Its open channel knows better than a list of names (told).
      if (got.modeles.length && !(this.lists[agentId]?.canal && !got.modeles[0].efforts)) this.keep(agentId, got); else this.changed(agentId);
    }, (err) => {
      this.asking.delete(agentId);
      log.warn('modeles', { ia: agentId, message: String(err.message).slice(0, 200) });
      if (agentId === 'claude' && !this.lists.claude) this.lists.claude = { modeles: CLAUDE, compte: clean(), at: Date.now() };
      this.changed(agentId);
    });
    this.asking.set(agentId, going);
    return going;
  }

  // From a session that just opened (canal-acp.js, canal-codex.js).
  told(agentId, got) {
    const had = this.lists[agentId];
    const next = { modeles: got.modeles, efforts: got.efforts, compte: had?.compte || clean(), canal: true };
    if (had && JSON.stringify([had.modeles, had.efforts]) === JSON.stringify([next.modeles, next.efforts])) { had.at = Date.now(); return; }
    this.keep(agentId, next);
  }

  keep(agentId, got) {
    this.lists[agentId] = { ...got, at: Date.now() };
    if (this.file) try { writeJsonAtomic(this.file, this.lists); } catch { /* asked again next time */ }
    this.changed(agentId);
  }
}

module.exports = { EFFORTS, clean, same, chosen, choose, helper, args, claudeOwn, fromClaude, fromCodex, fromAcp, fromLines, Modeles, ASK };
