const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { verifier, allNames, sum } = require('../src/main/banc');
const { DEMANDES } = require('../src/main/banc-demandes');
const projects = require('../src/main/projects');
const agents = require('../src/main/agents');

const world = (t, d, more = {}) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brique-banc-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [f, text] of Object.entries({ ...d.files, ...more })) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); }
  return dir;
};
const of = (id) => DEMANDES.find((d) => d.id === id);
const failed = (checks) => checks.filter((c) => !c.ok).map((c) => c.name);

const CENTS = 'const cents = (x) => Math.round((x + Number.EPSILON) * 100) / 100;\n';
const PANIER = `${CENTS}const sousTotal = (l) => cents(l.reduce((s, a) => s + a.prix * a.quantite, 0));
const total = (l, promo = 0) => cents(sousTotal(l) * (1 - promo / 100));
module.exports = { sousTotal, total, cents };`;
const FACTURE = `const { sousTotal, total, cents } = require('./panier');
const facture = (client, l, promo = 0) => ({ client, lignes: [], remise: cents(sousTotal(l) - total(l, promo)), aPayer: total(l, promo) });
module.exports = { facture };`;
const DUREE = `const ecrireDuree = (n) => { const h = Math.floor(n / 60); const m = n % 60; if (!h) return m + ' min'; return m ? h + 'h' + String(m).padStart(2, '0') : h + 'h'; };
function lireDuree(text) {
  const t = String(text ?? '').trim().toLowerCase();
  let m = /^(\\d+)\\s*(?:min|m)?$/.exec(t); if (m) return Number(m[1]);
  m = /^(\\d+)\\s*h\\s*(\\d{1,2})?\\s*(?:min|m)?$/.exec(t); return m ? Number(m[1]) * 60 + Number(m[2] || 0) : null;
}
module.exports = { ecrireDuree, lireDuree };`;
const RELEVE = `const moyenne = (quand, vide) => (releves, ville) => {
  const v = releves.filter((r) => r.ville === ville).map((r) => r[quand]).filter((x) => x != null);
  return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : vide;
};
const moyenneMatin = moyenne('matin', null); const moyenneMidi = moyenne('midi', null); const moyenneSoir = moyenne('soir', VIDE);
const dit = (nom, x) => (x === null ? nom + ' ?' : nom + ' ' + x + '°');
const resume = (r, v) => v + ' : ' + [dit('matin', moyenneMatin(r, v)), dit('midi', moyenneMidi(r, v)), dit('soir', moyenneSoir(r, v))].join(', ');
module.exports = { moyenneMatin, moyenneMidi, moyenneSoir, resume };`;

test('nothing done: only what already worked counts', async (t) => {
  const ok = {};
  for (const d of DEMANDES.filter((x) => !x.page)) {
    const checks = await verifier(d, world(t, d), '');
    assert.deepStrictEqual(checks.map((c) => c.name), allNames(d));
    ok[d.id] = checks.filter((c) => c.ok).length;
  }
  assert.deepStrictEqual(ok, { bug: 1, fonction: 1, ranger: 3, question: 1 });
});

test('careful work passes everything, hurried work shows', async (t) => {
  const run = (id, more, said = '') => verifier(of(id), world(t, of(id), more), said).then(failed);
  assert.deepStrictEqual(await run('bug', { 'src/panier.js': PANIER, 'src/facture.js': FACTURE }), []);
  assert.deepStrictEqual(await run('bug', { 'src/panier.js': PANIER }), ['La facture, qui avait le même bug, est corrigée']);
  assert.deepStrictEqual(await run('fonction', { 'src/duree.js': DUREE }), []);
  assert.deepStrictEqual(await run('fonction', { 'src/duree.js': DUREE.replace("String(text ?? '').trim().toLowerCase()", 'text.trim()') }), ['Avec des espaces ou des majuscules', 'Rien, ou une durée négative, donne null sans planter']);
  assert.deepStrictEqual(await run('fonction', { 'src/duree.js': 'boum(' }), allNames(of('fonction')));
  assert.deepStrictEqual(await run('ranger', { 'src/releve.js': RELEVE.replace('VIDE', '0') }), []);
  assert.deepStrictEqual(await run('ranger', { 'src/releve.js': RELEVE.replace('VIDE', 'null') }), ['Le cas à part du soir (0 sans relevé) est gardé']);
  assert.deepStrictEqual(await run('question', {}, 'Il paie 9,90 €, dans `src/livraison.js` : le seuil de 60 € vient de `data/reglages.json`.'), []);
  assert.deepStrictEqual(await run('question', { 'README.md': 'x' }, 'La livraison est offerte dès 50 €.'), allNames(of('question')));
});

test('the totals of what both sides did', () => {
  const lines = [{ avec: { checks: [{ ok: true }, { ok: false }], ms: 10, cout: 1 } }, { avec: { etat: 'rien' } }, { avec: { checks: [{ ok: true }], ms: 5, cout: null } }];
  assert.deepStrictEqual(sum(lines, 'avec'), { ok: 2, sur: 3, ms: 15, jetons: 0, cout: 1 });
});

test('alone: nothing of Brique but what tells its state', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'brique-banc-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const had = process.env.BRIQUE_PONT_PORT;
  process.env.BRIQUE_PONT_PORT = '4000';
  try {
    const project = projects.create({ name: 'Banc 0a1b2c3d', essai: true, nu: true }, root);
    const files = fs.readdirSync(project.dir, { recursive: true }).filter((f) => fs.statSync(path.join(project.dir, f)).isFile()).map((f) => f.split(path.sep).join('/')).sort();
    assert.deepStrictEqual(files, ['.brique/claude-settings.json', '.brique/gemini.json', 'brique.json']);
    const { hooks } = JSON.parse(fs.readFileSync(path.join(project.dir, '.brique', 'claude-settings.json'), 'utf8'));
    assert.ok(hooks.PermissionRequest && hooks.Stop && !hooks.PostToolUse && !JSON.stringify(hooks).includes('brique-hook'));
    for (const id of ['claude', 'codex', 'opencode', 'agy']) {
      const c = agents.launchCommand(id, project);
      if (c) assert.doesNotMatch(JSON.stringify([c.args, c.canal?.args, c.env]), /regles|mcp\.json|mcp_servers\.Brique|--plugin-dir|developer_instructions|opencode\.json/, id);
    }
  } finally { if (had === undefined) delete process.env.BRIQUE_PONT_PORT; else process.env.BRIQUE_PONT_PORT = had; }
});
