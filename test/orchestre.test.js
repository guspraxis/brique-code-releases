const test = require('node:test');
const assert = require('node:assert');
const o = require('../src/main/orchestre');

const one = (id, nom, efforts) => ({ id, nom, efforts });
const ALL = ['low', 'medium', 'high', 'xhigh'];
const LISTS = {
  claude: { modeles: [one('opus', 'Opus 5.6', ALL), one('fable', 'Fable 5.2', ALL), one('sonnet', 'Sonnet 5.6', ALL), one('haiku', 'Haiku 5.5', [])] },
  codex: { modeles: [one('gpt-6.3-astra', 'GPT-6.3 Astra', ALL), one('gpt-6.2-sol', 'GPT-6.2 Sol', ALL), one('gpt-6.2-astra', 'GPT-6.2 Astra', ALL), one('gpt-6-luna', 'GPT-6 Luna', ALL), one('gpt-5.6-luna', 'GPT-5.6 Luna', ALL)] },
  agy: { modeles: [one('gemini-4-carbon', 'Gemini 4 Carbon'), one('gemini-4-hydrogen', 'Gemini 4 Hydrogen'), one('gemini-3.1-pro', 'Gemini 3.1 Pro'), one('gemini-3.5-flash', 'Gemini 3.5 Flash')], efforts: ['low', 'medium', 'high'] },
};
const lists = (id) => LISTS[id] || null;
const best = (ready, more) => Object.fromEntries(o.TAILLES.map((t) => { const [c] = o.choices(t, { ready, lists, ...more }); return [t, c && `${c.modele}${c.effort ? ` ${c.effort}` : ''}`]; }));

test('each size goes to the right model of the AIs of this PC', () => {
  assert.deepStrictEqual(best(['claude', 'codex', 'agy']), { petite: 'gemini-4-hydrogen medium', moyenne: 'opus medium', grosse: 'gpt-6.3-astra high', enorme: 'fable high' });
  assert.deepStrictEqual(best(['claude']), { petite: 'sonnet medium', moyenne: 'opus medium', grosse: 'opus high', enorme: 'fable high' });
  assert.deepStrictEqual(best(['claude', 'agy']), { petite: 'gemini-4-hydrogen medium', moyenne: 'opus medium', grosse: 'opus high', enorme: 'fable high' });
  assert.deepStrictEqual(best(['agy']), { petite: 'gemini-4-hydrogen medium', moyenne: 'gemini-4-carbon medium', grosse: 'gemini-4-carbon high', enorme: 'gemini-4-carbon high' });
  assert.deepStrictEqual(best(['codex']), { petite: 'gpt-6-luna medium', moyenne: 'gpt-6.2-sol medium', grosse: 'gpt-6.3-astra high', enorme: 'gpt-6.3-astra xhigh' });
  assert.deepStrictEqual(o.choices('petite', { ready: [], lists }), []);
});

test('an account without the usual models, or a list not known yet', () => {
  const only = (...ids) => ({ modeles: ids.map((id) => one(id, id, ALL)) });
  assert.strictEqual(o.forSize('claude', 'enorme', only('opus', 'haiku')).modele, 'opus');
  assert.strictEqual(o.forSize('claude', 'petite', only('opus', 'haiku')).modele, 'haiku');
  assert.deepStrictEqual(o.forSize('claude', 'grosse', null), { modele: 'opus', effort: 'high', nom: 'Opus' });
  assert.strictEqual(o.forSize('codex', 'grosse', null).modele, null);
  assert.strictEqual(o.forSize('agy', 'petite', only('gemini-3.5-flash', 'gemini-3.5-flash-lite')).modele, 'gemini-3.5-flash');
  // The effort in the name.
  const named = only('gemini-4-hydrogen-low', 'gemini-4-hydrogen-medium', 'gemini-4-carbon-low', 'gemini-4-carbon-high');
  assert.deepStrictEqual(o.forSize('agy', 'petite', named), { modele: 'gemini-4-hydrogen-medium', effort: null, nom: 'gemini-4-hydrogen-medium' });
  assert.strictEqual(o.forSize('agy', 'enorme', named).modele, 'gemini-4-carbon-high');
});

test('a brand that is busy, nearly out or failing lets the others go first; the choice of the person wins', () => {
  const all = ['claude', 'codex', 'agy'];
  const first = (taille, more) => o.choices(taille, { ready: all, lists, ...more })[0];
  assert.strictEqual(first('petite', { live: ['agy', 'agy'] }).agentId, 'claude');
  assert.strictEqual(first('grosse', { used: (id) => (id === 'codex' ? 90 : 10) }).agentId, 'claude');
  assert.strictEqual(first('petite', { shaky: (id) => id === 'agy' }).agentId, 'claude');
  const pins = { petite: { agentId: 'claude', modele: 'haiku' } };
  assert.deepStrictEqual(first('petite', { pins }), { agentId: 'claude', modele: 'haiku', effort: null, nom: 'Haiku 5.5' });
  assert.strictEqual(first('petite', { pins, ready: ['codex'] }).agentId, 'codex');
});

test('the chief: its strong model, unless the person chose one', () => {
  assert.deepStrictEqual(o.real('claude', { orchestre: true }, LISTS.claude), { modele: 'opus', effort: 'high' });
  assert.deepStrictEqual(o.real('claude', { orchestre: true, modele: 'fable' }, LISTS.claude), { modele: 'fable', effort: null });
  assert.deepStrictEqual(o.real('claude', { modele: 'haiku' }, LISTS.claude), { modele: 'haiku', effort: null });
  assert.match(o.said({ petite: 'Haiku', grosse: 'Astra' }), /petite = Haiku, moyenne = aucune, grosse = Astra/);
});

test('reports are given together, a problem at once', () => {
  let open = ['« menu »'];
  const told = [];
  const box = new o.Rapports({ open: () => open, tell: (...a) => told.push(a), everyMs: 5000 });
  box.add('p', 'claude-1', 'Rapport A.');
  assert.strictEqual(told.length, 0);
  assert.ok(box.waits('p', 'claude-1'));
  open = [];
  box.add('p', 'claude-1', 'Rapport B.');
  assert.match(told[0][2], /^Rapport A\. Rapport B\. Toutes tes aides ont fini/);
  open = ['« menu »'];
  box.add('p', 'claude-1', 'Elle s’est arrêtée.', { now: true });
  assert.match(told[1][2], /Encore au travail : « menu »\.$/);
  assert.ok(!box.timer);
});
