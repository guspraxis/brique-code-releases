// The lists of models of the UI tests.
const one = (id, nom, efforts, more = {}) => ({ id, nom, vrai: `${id}-vrai`, detail: '', efforts, effort: null, defaut: false, ...more });
const all = (modeles) => async () => ({ modeles, compte: { modele: null, effort: null } });
module.exports = {
  claude: all([one('opus', 'Opus 9', ['low', 'medium', 'high', 'max'], { defaut: true }), one('haiku', 'Haiku 9', [])]),
  codex: all([one('gpt-a', 'GPT A', ['low', 'high'], { defaut: true, effort: 'low' })]),
};
