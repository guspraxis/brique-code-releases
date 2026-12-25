const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const projects = require('../src/main/projects');
const memoire = require('../src/main/memoire');
const liens = require('../src/main/liens');
const etapes = require('../src/main/plan-etapes');
const hook = require('../src/main/agent-hook');

const tmpDir = require('./tmp').tmpDir;
const put = (dir, name, text) => { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), text); };
const read = (dir, name) => fs.readFileSync(path.join(dir, name), 'utf8');

const CODE = {
  'src/app.js': "import { login } from './auth/login.js';\nimport React from 'react';\nconst Cart = () => import('./cart');\n",
  'src/auth/login.js': "const db = require('../db');\n",
  'src/cart/index.ts': "import db from '@/db';\nimport { total } from './total.js';\n",
  'src/cart/total.ts': 'export const total = 1;\n',
  'src/db.js': 'module.exports = {};\n',
  'index.html': '<script src="/src/app.js"></script><link href="style.css"><a href="https://x.fr/a.js">x</a>',
  'style.css': '@import "base.css";',
  'base.css': '',
  'api/main.py': 'from .models import User\nfrom api import tools\nimport os\n',
  'api/models.py': '',
  'api/tools.py': '',
};

test('les liens entre fichiers sont lus dans le code, sans les paquets ni les sites', () => {
  const dir = tmpDir('brique-liens-');
  for (const [name, text] of Object.entries(CODE)) put(dir, name, text);
  put(dir, 'node_modules/react/index.js', "require('../../src/db')");
  const { files, uses } = liens.read(dir);
  assert.ok(!files.some((f) => f.includes('node_modules')));
  assert.deepStrictEqual(Object.fromEntries([...uses].sort()), {
    'api/main.py': ['api/models.py', 'api/tools.py'],
    'index.html': ['src/app.js', 'style.css'],
    'src/app.js': ['src/auth/login.js', 'src/cart/index.ts'],
    'src/auth/login.js': ['src/db.js'],
    'src/cart/index.ts': ['src/db.js', 'src/cart/total.ts'],
    'style.css': ['base.css'],
  });
});

test('la mémoire commune : sommaire court, carte des fichiers et graphe', () => {
  const p = projects.create({ name: 'Boutique' }, tmpDir());
  for (const [name, text] of Object.entries(CODE)) put(p.dir, name, text);
  put(p.dir, 'memoire-ia/connexion.md', '# Connexion\n\nLa personne entre avec son email.\nFichiers : `src/auth/` (entrée), src/db.js\n\n- Mot de passe : 8 lettres. Voir [[panier]] et [[absente]].\n');
  put(p.dir, 'memoire-ia/panier.md', '# Panier\nCe que la personne achète.\n**Fichiers :** src/cart\n');
  const plan = path.join(p.dir, 'memoire-ia', 'plan.md');
  assert.doesNotMatch(read(p.dir, 'memoire-ia/index.md'), /Plan/);
  fs.writeFileSync(plan, etapes.change(etapes.change(fs.readFileSync(plan, 'utf8'), { quoi: 'ajouter', text: 'Décrire' }), { quoi: 'ajouter', text: 'Payer', fini: 'le total est bon' }));
  memoire.refresh(p, [{ agent: 'Claude Code #1', statut: 'busy', demande: 'Ajoute\nle paiement', part: { quoi: 'Paiement par carte', cibles: ['src/cart'] } }]);
  const index = read(p.dir, 'memoire-ia/index.md');
  assert.match(index, /- Claude Code #1 : Paiement par carte \(src\/cart\)/);
  assert.match(index, /0 étape sur 2 faite\. Libres : 1\. Décrire/);
  assert.match(index, /- connexion\.md : La personne entre avec son email\. → src\/auth, src\/db\.js/);
  assert.match(index, /- panier\.md : Ce que la personne achète\. → src\/cart/);
  const carte = read(p.dir, 'memoire-ia/carte.md');
  assert.match(carte, /^src\/db\.js \| utilisé par src\/auth\/login\.js, src\/cart\/index\.ts \| fiche connexion\.md$/m);
  const g = memoire.graph(p);
  const has = (from, to, type) => g.links.some((l) => l.from === from && l.to === to && l.type === type);
  assert.ok(has('memoire-ia/connexion.md', 'memoire-ia/panier.md', 'fiche'));
  assert.ok(has('memoire-ia/panier.md', 'src/cart/total.ts', 'zone'));
  assert.ok(has('src/app.js', 'src/auth/login.js', 'code'));
  assert.ok(g.links.every((l) => g.nodes.some((n) => n.id === l.from) && g.nodes.some((n) => n.id === l.to)));

  // Many notes: the index stays under 500 tokens or so, every note still named.
  for (let i = 0; i < 40; i++) put(p.dir, `memoire-ia/partie-${i}.md`, `# Partie ${i}\n${'Une phrase longue sur cette partie. '.repeat(6)}\nFichiers : src/app.js\n`);
  memoire.refresh(p);
  const long = read(p.dir, 'memoire-ia/index.md');
  assert.ok(long.length < 1950, String(long.length));
  for (let i = 0; i < 40; i++) assert.ok(long.includes(`partie-${i}`), `partie-${i}`);
});

test('un ancien projet garde son plan et sa mémoire, à leur nouvelle place', () => {
  const root = tmpDir();
  const p = projects.create({ name: 'Vieux' }, root);
  fs.rmSync(path.join(p.dir, 'memoire-ia'), { recursive: true });
  put(p.dir, 'PLAN.md', '# Plan\n- [x] Base\n- [ ] Suite\n');
  put(p.dir, 'MEMOIRE.md', '# Mémoire\n- Les prix sont en euros.\n');
  projects.open(p.id, root);
  assert.match(read(p.dir, 'memoire-ia/plan.md'), /Suite/);
  assert.match(read(p.dir, 'memoire-ia/decisions.md'), /euros/);
  assert.match(read(p.dir, 'memoire-ia/index.md'), /1 étape sur 2 faite\. Libres : 2\. Suite/);
  assert.ok(!fs.existsSync(path.join(p.dir, 'PLAN.md')) && !fs.existsSync(path.join(p.dir, 'MEMOIRE.md')));
});

test('deux IA qui écrivent dans la mémoire ne se bloquent pas', () => {
  const p = projects.create({ name: 'Deux' }, tmpDir());
  const file = path.join(p.dir, 'memoire-ia', 'decisions.md');
  const code = path.join(p.dir, 'src', 'a.js');
  const now = Date.now();
  for (const f of [file, code]) hook.sharedEditNote(f, { env: { BRIQUE_TAG: 'claude-1' }, dir: p.dir, now });
  const other = (f) => hook.sharedEditNote(f, { env: { BRIQUE_TAG: 'claude-2' }, dir: p.dir, now: now + 1000 });
  assert.strictEqual(other(file), null);
  assert.match(other(code), /claude-1 a aussi modifié/);
});

test('les fiches à revoir sont trouvées sans IA', () => {
  const p = projects.create({ name: 'Fiches' }, tmpDir());
  put(p.dir, 'src/a.js', '');
  put(p.dir, 'src/b.js', '');
  put(p.dir, 'memoire-ia/bonne.md', '# Bonne\n\nElle va bien.\n\nFichiers : src/b.js\n');
  put(p.dir, 'memoire-ia/perdue.md', '# Perdue\n\nUne partie.\n\nFichiers : src/a.js, src/vieux.js\n');
  put(p.dir, 'memoire-ia/double.md', '# Double\n\nLa même.\n\nFichiers : src/a.js\n');
  const old = new Date(Date.now() - 30 * 24 * 3600 * 1000);
  fs.utimesSync(path.join(p.dir, 'memoire-ia/perdue.md'), old, old);
  const wrong = Object.fromEntries(memoire.page(p).fiches.map((n) => [n.name, n.soucis.join(', ')]));
  assert.strictEqual(wrong.bonne, '');
  assert.match(wrong.perdue, /src\/vieux\.js n’existe pas, ses fichiers ont changé depuis, mêmes fichiers que « Double »/);
  memoire.refresh(p);
  assert.match(read(p.dir, 'memoire-ia/index.md'), /perdue\.md.*\(à corriger : src\/vieux\.js n’existe pas/);
});

test('les parties : une fiche et ses fichiers, sinon un dossier, et qui utilise quoi', () => {
  const p = projects.create({ name: 'Parties' }, tmpDir());
  for (const [name, text] of Object.entries(CODE)) put(p.dir, name, text);
  put(p.dir, 'memoire-ia/panier.md', '# Panier\nCe que la personne achète.\nFichiers : src/cart\n');
  put(p.dir, 'memoire-ia/plan.md', '# Plan\n\n- [ ] Payer\n  - Fichiers : src/db.js\n');
  const { parties } = memoire.graph(p);
  const by = (nom) => parties.find((x) => x.nom === nom);
  assert.deepStrictEqual(by('Panier').fichiers, ['src/cart/index.ts', 'src/cart/total.ts']);
  assert.deepStrictEqual(by('Panier').utilise, [by('src').id]);
  assert.ok(by('À la racine').rang < by('Panier').rang);
  assert.strictEqual(new Set(parties.flatMap((x) => x.fichiers)).size, Object.keys(CODE).length);
  memoire.refresh(p);
  assert.match(read(p.dir, 'memoire-ia/carte.md'), /## Parties[\s\S]*- Panier \(panier\.md : src\/cart\), 2 fichiers\. Utilise : src\n/);
});
