// « aide » (MCP Brique): the agents read the app's manual (docs/aide.md) to answer the person instead of guessing.
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, 'docs', 'aide.md');
const fold = (t) => String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// The manual cut in pieces: each bullet (« - **Essaim** : … ») with its lines, under its section.
function pieces(text = read()) {
  const out = [];
  let section = '';
  let current = null;
  for (const line of String(text).split('\n')) {
    if (/^## /.test(line)) { section = line.slice(3).trim(); current = null; continue; }
    const bullet = /^- \*\*(.+?)\*\*\s*:?\s*(.*)$/.exec(line);
    if (bullet) { current = { section, titre: bullet[1].replace(/\*\*/g, ''), lines: [line] }; out.push(current); continue; }
    if (current && /^\s{2,}\S/.test(line)) current.lines.push(line);
    else if (/^- /.test(line)) { current = { section, titre: line.slice(2, 60), lines: [line] }; out.push(current); } else current = null;
  }
  return out.map((p) => ({ ...p, text: p.lines.join('\n') }));
}

function read() {
  try { return fs.readFileSync(FILE, 'utf8'); } catch { return ''; }
}

// The pieces that best answer the question (words in the title count more), at most n.
function search(question, { n = 4, text = read() } = {}) {
  const words = fold(question).split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w));
  const all = pieces(text).map((p) => ({ ...p, ft: fold(p.titre), fb: fold(p.text) }));
  if (!words.length || !all.length) return [];
  // A word found everywhere (« projet ») says little; a rare one (« limite ») says a lot.
  const idf = Object.fromEntries(words.map((w) => [w, Math.log((all.length + 1) / (1 + all.filter((p) => p.fb.includes(w)).length))]));
  return all.map((p) => {
    let score = 0;
    for (const w of words) {
      const hits = p.fb.split(w).length - 1;
      score += idf[w] * ((p.ft.includes(w) ? 4 : 0) + Math.min(hits, 4));
    }
    // A part whose whole title is in the question (« Publier » for « publier le projet ») comes before a part that only
    // has the word in a longer title (« Prêt à publier ? »).
    const titleWords = p.ft.split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w));
    if (score > 0 && titleWords.length && titleWords.every((t) => words.includes(t))) score += 6 * titleWords.reduce((sum, t) => sum + (idf[t] || 0), 0);
    return { section: p.section, titre: p.titre, text: p.text, score };
  }).filter((p) => p.score > 0).sort((a, b) => b.score - a.score).slice(0, n);
}

const STOP = new Set(['les', 'des', 'une', 'pour', 'dans', 'est', 'que', 'qui', 'comment', 'avec', 'sur', 'pas', 'mon', 'mes', 'ton', 'tes', 'faire', 'quoi', 'elle', 'ils', 'aux', 'par', 'the']);

// The answer for the agent.
function aideText(question) {
  const text = read();
  if (!text) return 'L’aide de Brique est introuvable dans cette version.';
  if (!String(question || '').trim()) {
    const titles = pieces(text).map((p) => `- ${p.titre}`);
    return ['Parties de l’aide de Brique (demande avec « question ») :', ...titles.slice(0, 80)].join('\n');
  }
  const found = search(question, { text });
  if (!found.length) return `Rien dans l’aide de Brique sur « ${question} ». Dis à la personne que tu ne sais pas, ou propose d’ouvrir Aide (en haut de Brique).`;
  return [`Aide de Brique sur « ${question} » :`, ...found.map((p) => `\n[${p.section}]\n${p.text.slice(0, 1600)}`)].join('\n');
}

module.exports = { pieces, search, aideText, FILE };
