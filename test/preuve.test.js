const test = require('node:test');
const assert = require('node:assert');

const edit = (what = 'src/a.js', more = {}) => ({ k: 'action', kind: 'modifier', what, ok: true, ...more });
const run = (detail, more = {}) => ({ k: 'action', kind: 'lancer', detail, ok: true, ...more });
const tested = (ok, ko, more = {}) => run('npm test', { test: true, ok: !ko, tests: { ok, ko }, ...more });
const page = { k: 'action', kind: 'apercu', ok: true };

test('what was checked after the last change, and nothing invented', async () => {
  const { preuve } = await import('../src/renderer/js/preuve.js');
  const says = (...items) => { const p = preuve(items); return p && `${p.state} ${p.text}`; };
  assert.strictEqual(says(edit()), 'rien Rien n’a été testé');
  assert.strictEqual(says(edit(), { k: 'texte', text: 'Tous les tests passent.' }), 'rien Rien n’a été testé');
  assert.strictEqual(says(edit(), tested(12, 0)), 'ok Testé : 12 tests réussis');
  assert.strictEqual(says(edit(), tested(1, 0), page), 'ok Testé : 1 test réussi, vu dans l’aperçu');
  assert.strictEqual(says(edit(), page), 'ok Vu dans l’aperçu');
  assert.strictEqual(says(edit(), tested(3, 2)), 'ko 2 tests ratés');
  // « npm test | tail » ends well even when tests fail.
  assert.strictEqual(says(edit(), tested(3, 1, { ok: true })), 'ko 1 test raté');
  assert.strictEqual(says(edit(), tested(3, 2), edit(), tested(5, 0)), 'ok Testé : 5 tests réussis');
  assert.strictEqual(says(edit(), tested(5, 0), edit('b.css')), 'avant Modifié depuis le dernier test');
  assert.strictEqual(says(edit(), tested(5, 0), edit('README.md')), 'ok Testé : 5 tests réussis');
  assert.strictEqual(says(edit(), tested(0, 0)), 'rien Rien n’a été testé');
  assert.strictEqual(says(edit(), run('npm test', { test: true, ok: false, refused: true })), 'rien Rien n’a été testé');
  assert.strictEqual(says(edit(), run('npm run build')), 'ok Lancé sans erreur : npm run build');
  assert.strictEqual(says(edit(), run('cd app && node index.js', { ok: false })), 'ko Erreur en lançant : cd app && node index.js');
  for (const c of ['git status', 'npm install', 'npm i left-pad', 'ls node_modules', 'cat python.txt', 'grep -rn node src', "python3 - <<'E'\nopen('a')\nE", 'node --version', 'node -e 1']) assert.strictEqual(says(edit(), run(c)), 'rien Rien n’a été testé', c);
  assert.strictEqual(says(edit(), run('npm test', { test: true, ok: false, tests: { ok: 0, ko: 0 } })), 'ko Les tests ne passent pas');
  // Nothing changed: only tests are worth a word.
  assert.strictEqual(says(run('node a.js')), null);
  assert.strictEqual(says(edit('notes.md'), edit('src/a.js', { ok: false })), null);
  assert.strictEqual(says(tested(4, 0)), 'ok Testé : 4 tests réussis');
});
