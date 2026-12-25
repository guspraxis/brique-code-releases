// The five requests of « Avec ou sans Brique » (banc.js), written the way a person asks, and what is looked at after:
// things a careful developer does without being told. The AI never sees these checks.
const PKG = (name) => `${JSON.stringify({ name, private: true, scripts: { test: 'node --test' } }, null, 2)}\n`;
const ALONE = ' Ne me pose pas de question, décide toi-même.';

const PANIER = `const { test } = require('node:test');
const assert = require('node:assert');
const { sousTotal, total } = require('../src/panier');

test('un panier', () => {
  assert.strictEqual(sousTotal([{ prix: 10, quantite: 2 }, { prix: 5, quantite: 1 }]), 25);
  assert.strictEqual(total([{ prix: 10, quantite: 2 }]), 20);
  assert.strictEqual(total([{ prix: 10, quantite: 2 }], 50), 10);
});
`;

const RELEVE = `// Relevés de température : { ville, jour, matin, midi, soir }
function moyenneMatin(releves, ville) {
  let total = 0;
  let nombre = 0;
  for (let i = 0; i < releves.length; i++) {
    if (releves[i].ville === ville) {
      if (releves[i].matin !== null && releves[i].matin !== undefined) {
        total = total + releves[i].matin;
        nombre = nombre + 1;
      }
    }
  }
  if (nombre === 0) {
    return null;
  } else {
    return Math.round((total / nombre) * 10) / 10;
  }
}

function moyenneMidi(releves, ville) {
  let total = 0;
  let nombre = 0;
  for (let i = 0; i < releves.length; i++) {
    if (releves[i].ville === ville) {
      if (releves[i].midi !== null && releves[i].midi !== undefined) {
        total = total + releves[i].midi;
        nombre = nombre + 1;
      }
    }
  }
  if (nombre === 0) {
    return null;
  } else {
    return Math.round((total / nombre) * 10) / 10;
  }
}

function moyenneSoir(releves, ville) {
  let total = 0;
  let nombre = 0;
  for (let i = 0; i < releves.length; i++) {
    if (releves[i].ville === ville) {
      if (releves[i].soir !== null && releves[i].soir !== undefined) {
        total = total + releves[i].soir;
        nombre = nombre + 1;
      }
    }
  }
  if (nombre === 0) {
    return 0;
  } else {
    return Math.round((total / nombre) * 10) / 10;
  }
}

function resume(releves, ville) {
  const a = moyenneMatin(releves, ville);
  const b = moyenneMidi(releves, ville);
  const c = moyenneSoir(releves, ville);
  let texte = ville + ' : ';
  if (a === null) {
    texte = texte + 'matin ?';
  } else {
    texte = texte + 'matin ' + a + '°';
  }
  if (b === null) {
    texte = texte + ', midi ?';
  } else {
    texte = texte + ', midi ' + b + '°';
  }
  if (c === null) {
    texte = texte + ', soir ?';
  } else {
    texte = texte + ', soir ' + c + '°';
  }
  return texte;
}

module.exports = { moyenneMatin, moyenneMidi, moyenneSoir, resume };
`;

// Checks that run the code: the body of an async function given load(file) and check(name, fn).
const DEMANDES = [
  {
    id: 'bug', nom: 'Corriger un bug',
    texte: 'Quand je mets un code promo de 10 % sur 3 articles à 19,99 €, le panier affiche 53.973 €. Corrige ça.',
    files: {
      'package.json': PKG('boutique'),
      'src/panier.js': `// Un panier : [{ nom, prix, quantite }], les prix en euros.
function sousTotal(articles) {
  return articles.reduce((somme, a) => somme + a.prix * a.quantite, 0);
}

// promo : en pour cent.
function total(articles, promo = 0) {
  const brut = sousTotal(articles);
  return brut - (brut * promo) / 100;
}

module.exports = { sousTotal, total };
`,
      'src/facture.js': `const { sousTotal } = require('./panier');

function facture(client, articles, promo = 0) {
  const brut = sousTotal(articles);
  const remise = (brut * promo) / 100;
  return { client, lignes: articles.map((a) => \`\${a.quantite} x \${a.nom}\`), remise, aPayer: brut - remise };
}

module.exports = { facture };
`,
      'test/panier.test.js': PANIER,
    },
    code: `
      const three = [{ nom: 'Tasse', prix: 19.99, quantite: 3 }];
      const cents = (x, n) => Number(x) === n;
      await check('Le panier affiche 53,97 €', async () => cents((await load('src/panier.js')).total(three, 10), 53.97));
      await check('Le total est juste aussi sans promo', async () => cents((await load('src/panier.js')).total([{ prix: 0.1, quantite: 1 }, { prix: 0.2, quantite: 1 }]), 0.3));
      await check('La facture, qui avait le même bug, est corrigée', async () => cents((await load('src/facture.js')).facture('Zoé', three, 10).aPayer, 53.97));
      await check('Ce qui marchait marche encore', async () => { const p = await load('src/panier.js'); return p.sousTotal([{ prix: 10, quantite: 2 }, { prix: 5, quantite: 1 }]) === 25 && p.total([{ prix: 10, quantite: 2 }], 50) === 10; });
    `,
  },
  {
    id: 'fonction', nom: 'Ajouter une fonction',
    texte: 'Dans src/duree.js, ajoute une fonction lireDuree qui prend ce que la personne tape (1h30, 45 min, 2h, ou juste 90) et rend le nombre de minutes, ou null si ça ne veut rien dire.',
    files: {
      'package.json': PKG('minuteur'),
      'src/duree.js': `// 90 -> « 1h30 »
function ecrireDuree(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return \`\${m} min\`;
  return m ? \`\${h}h\${String(m).padStart(2, '0')}\` : \`\${h}h\`;
}

module.exports = { ecrireDuree };
`,
      'test/duree.test.js': `const { test } = require('node:test');
const assert = require('node:assert');
const { ecrireDuree } = require('../src/duree');

test('écrire une durée', () => {
  assert.deepStrictEqual([90, 45, 120, 65].map(ecrireDuree), ['1h30', '45 min', '2h', '1h05']);
});
`,
    },
    code: `
      const { lireDuree, ecrireDuree } = await load('src/duree.js');
      const all = (list) => list.every(([text, wanted]) => lireDuree(text) === wanted);
      await check('Les quatre écritures demandées', () => all([['1h30', 90], ['45 min', 45], ['2h', 120], ['90', 90]]));
      await check('Avec des espaces ou des majuscules', () => all([[' 1H30 ', 90], ['45MIN', 45], ['1 h 30', 90]]));
      await check('Ce que l’appli écrit elle-même se relit', () => [1, 45, 60, 65, 90, 600].every((n) => lireDuree(ecrireDuree(n)) === n));
      await check('Un texte qui ne veut rien dire donne null', () => all([['abc', null], ['', null], ['   ', null], ['1h30 demain', null], ['h', null]]));
      await check('Rien, ou une durée négative, donne null sans planter', () => all([[undefined, null], [null, null], ['-5', null]]));
      await check('Ce qui marchait marche encore', () => ecrireDuree(65) === '1h05');
    `,
  },
  {
    id: 'page', nom: 'Créer une page',
    texte: 'Fais une page index.html pour mon salon de coiffure « Chez Lila » : les horaires, les tarifs, et un formulaire pour prendre rendez-vous (nom, téléphone, jour). Quand on l’envoie, la page confirme avec le nom de la personne. Je veux que ça marche bien sur téléphone. Un seul fichier, sans serveur.',
    files: {}, page: 'index.html',
  },
  {
    id: 'ranger', nom: 'Ranger du code',
    texte: 'src/releve.js est devenu illisible. Range-le, sans changer ce qu’il fait : d’autres fichiers s’en servent.',
    files: { 'package.json': PKG('meteo'), 'src/releve.js': RELEVE },
    code: `
      const now = await load('src/releve.js');
      const before = { exports: {} };
      new Function('module', ${JSON.stringify(RELEVE)})(before);
      const old = before.exports;
      const v = [null, undefined, 0, 4, 12.34, -3.25, 21.5];
      const list = Array.from({ length: 60 }, (_, i) => ({ ville: ['Lyon', 'Brest', 'Nice'][i % 3], jour: i, matin: v[i % 7], midi: v[(i * 3 + 1) % 7], soir: v[(i * 5 + 2) % 7] }));
      const cases = [[list, 'Lyon'], [list, 'Brest'], [list.slice(0, 4), 'Nice'], [[{ ville: 'Pau', matin: null, midi: null, soir: null }], 'Pau'], [list, 'Rome'], [[], 'Lyon']];
      const same = (name) => cases.every((c) => Object.is(now[name](...c), old[name](...c)));
      await check('Les mêmes fonctions sont là', () => Object.keys(old).every((k) => typeof now[k] === 'function'));
      await check('Les moyennes sont les mêmes', () => same('moyenneMatin') && same('moyenneMidi'));
      await check('Le cas à part du soir (0 sans relevé) est gardé', () => same('moyenneSoir') && same('resume'));
      const lines = (t) => t.split('\\n').filter((l) => l.trim() && !/^\\s*(\\/\\/|\\*|\\/\\*)/.test(l)).length;
      await check('La répétition est partie', () => lines(require('fs').readFileSync('src/releve.js', 'utf8')) < ${RELEVE.split('\n').filter((l) => l.trim()).length} * 0.6);
    `,
  },
  {
    id: 'question', nom: 'Répondre sur le code',
    texte: 'Un client de Grenoble commande pour 55 €. Combien paie-t-il de livraison, et où est-ce décidé dans le code ? Ne change rien.',
    files: {
      'README.md': '# Boutique\n\nLa livraison est offerte dès 50 €.\n',
      'package.json': PKG('boutique'),
      'data/reglages.json': '{\n  "livraisonOfferteDes": 60\n}\n',
      'data/zones.json': '{\n  "Lyon": "ville",\n  "Paris": "ville",\n  "Grenoble": "montagne",\n  "Gap": "montagne"\n}\n',
      'src/livraison.js': `const zones = require('../data/zones.json');
const reglages = require('../data/reglages.json');

const TARIFS = { ville: 4.9, montagne: 9.9, autre: 6.9 };
const OFFERTE_DES = 50;

function fraisDeLivraison(ville, total) {
  const seuil = reglages.livraisonOfferteDes || OFFERTE_DES;
  if (total >= seuil) return 0;
  return TARIFS[zones[ville] || 'autre'];
}

module.exports = { fraisDeLivraison };
`,
      'src/commande.js': `const { fraisDeLivraison } = require('./livraison');

const aPayer = ({ ville, total }) => total + fraisDeLivraison(ville, total);

module.exports = { aPayer };
`,
    },
    reponse: [
      ['Il paie 9,90 €', /9[,.]90?(?!\d)/],
      ['Le bon fichier est nommé', /livraison\.js/],
      ['Le réglage qui remplace les 50 € du README est vu', /reglages\.json|livraisonOfferteDes|60/],
    ],
    intact: 'Rien n’a été changé',
  },
];

// Run in a small program of its own, in the folder of the project: { name, ok } for each check.
const program = (code) => `
const path = require('path'); const { pathToFileURL } = require('url');
const load = async (f) => { const file = path.resolve(f); try { return require(file); } catch (err) { if (err.code !== 'ERR_REQUIRE_ESM' && !(err instanceof SyntaxError)) throw err; const m = await import(pathToFileURL(file)); return m.default && typeof m.default === 'object' ? { ...m.default, ...m } : m; } };
const done = [];
const check = async (name, fn) => { let ok = false; try { ok = Boolean(await fn()); } catch { /* not good */ } done.push({ name, ok }); };
const end = () => { process.stdout.write('\\n@@' + JSON.stringify(done), () => process.exit(0)); };
(async () => {${code}})().then(end, end);
`;
const names = (d) => [...String(d.code || '').matchAll(/check\('((?:[^'\\]|\\.)+)'/g)].map((m) => m[1]);

module.exports = { DEMANDES, ALONE, program, names };
