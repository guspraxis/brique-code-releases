// « Résultats par IA » (Historique): what each AI and model gave, from the finished requests (task-log.js).
const { modelName } = require('./game-totals');

const FAILED = ['tests', 'conflit', 'relecture', 'refuse'];
const median = (list) => {
  if (!list.length) return null;
  const sorted = [...list].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return Math.round(sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2);
};

function resultats(entries) {
  const groups = new Map();
  for (const e of entries) {
    if (e.status === 'running') continue;
    const modele = e.modele ? modelName(e.modele) : null;
    const key = `${e.agentId} ${modele}`;
    if (!groups.has(key)) groups.set(key, { agentId: e.agentId, modele, all: [] });
    groups.get(key).all.push(e);
  }
  return [...groups.values()].map(({ agentId, modele, all }) => {
    const done = all.filter((e) => e.status === 'done');
    // Only the work done in a copy was tested before it was added: the first try of each.
    const tries = done.filter((e) => !e.suite && (e.bilan === 'ajoute' || FAILED.includes(e.bilan)));
    return {
      agentId, modele, demandes: all.length, finies: done.length,
      essais: tries.length, reussis: tries.filter((e) => e.bilan === 'ajoute').length,
      tokens: median(done.filter((e) => e.usage).map((e) => e.usage.input + e.usage.output)),
      secondes: median(done.map((e) => e.seconds).filter(Number.isFinite)),
    };
  }).sort((a, b) => b.demandes - a.demandes);
}

module.exports = { resultats };
