// Mission records live alongside tasks. Only an explicit user action can arm a mission.
const { randomUUID } = require('crypto');

function integer(value, fallback, min, max) {
  const x = value ?? fallback;
  if (!Number.isSafeInteger(x) || x < min || x > max) throw new Error('Choisis un entier entre ' + min + ' et ' + max + '.');
  return x;
}

const MAX_CRITERE = 1000;

function prepare({ goal, plan, parallel, minutes, retries, budget, limit } = {}) {
  const title = String(goal || '').trim();
  if (!title || title.length > 4000) throw new Error('Décris la mission en 4 000 caractères maximum.');
  const mission = {
    id: randomUUID(), goal: title, status: 'draft', used: 0, elapsed: 0,
    parallel: integer(parallel, 3, 1, 3), minutes: integer(minutes, 60, 1, 1440),
    retries: integer(retries, 3, 0, 3), budget: integer(budget, 0, 0, 1000000000),
    limit: integer(limit, 20, 1, 50), at: Date.now(),
  };
  // An AI often numbers its lines, or puts bullets.
  const lines = String(plan || '').split('\n').map((x) => x.trim().replace(/^(?:[-*•]|\d+[.)])\s+/, '')).filter(Boolean);
  if (!lines.length || lines.length > mission.limit) throw new Error('Prévois de 1 à ' + mission.limit + ' tâches.');
  const tasks = [];
  for (const line of lines) {
    const match = /^\[([\d, ]*)\]\s*(.*)$/.exec(line);
    if (!match && line.startsWith('[')) throw new Error('Prérequis invalides à la ligne ' + (tasks.length + 1));
    const [, text, critere = ''] = /^(.*?)(?:\s*\|\s*fini quand\s*:?\s*(.*))?$/i.exec((match ? match[2] : line).trim());
    if (critere.length > MAX_CRITERE) throw new Error('Un critère contient 1 000 caractères au maximum.');
    if (!text || text.length > 4000) throw new Error('Chaque tâche doit contenir 1 à 4 000 caractères.');
    const deps = match?.[1].trim() ? match[1].split(',').map(Number) : [];
    if (deps.some((n) => !Number.isInteger(n) || n < 1 || n > tasks.length)) throw new Error('Les prérequis doivent désigner des lignes précédentes.');
    tasks.push({ id: randomUUID(), mission: mission.id, text, ...(critere ? { critere } : {}), state: 'a-faire', at: mission.at,
      after: [...new Set(deps)].map((n) => tasks[n - 1].id) });
  }
  return { mission, tasks };
}

function members(board) {
  return board.mission ? board.list.filter((t) => t.mission === board.mission.id) : [];
}
// The PC was asleep (no sign for a minute): that time does not count.
const ASLEEP_MS = 60000;
function beat(m, now = Date.now()) {
  if (m.since && m.seen) {
    const gap = now - Math.max(m.seen, m.since);
    if (gap > ASLEEP_MS) m.since += gap;
  }
  m.seen = now;
}
function pause(board, reason, status = 'paused') {
  const m = board.mission;
  beat(m);
  if (m.since) m.elapsed += Math.max(0, Date.now() - m.since);
  Object.assign(m, { since: null, status, reason, waiting: null });
}
function exceeded(m) {
  if (m.budget && m.used >= m.budget) return 'Budget de tokens atteint.';
  if (m.elapsed + (m.since ? Math.max(0, Date.now() - m.since) : 0) >= m.minutes * 60000) return 'Temps écoulé.';
  return null;
}
// The clock stops while the mission only waits for the person. waits(task): its AI asks something. True when it changed.
function clock(board, waits) {
  const m = board.mission;
  beat(m);
  const group = members(board);
  const active = group.filter((t) => t.state === 'en-cours');
  const asking = active.filter(waits);
  const review = group.find((t) => t.state === 'a-relire');
  const name = (t) => '« ' + (t.text.length > 80 ? t.text.slice(0, 79) + '…' : t.text) + ' »';
  const waiting = asking.length ? name(asking[0]) + ' : l’IA attend ta réponse.'
    : review ? name(review) + (review.pending ? ' : à valider dans Historique.' : ' : à relire, puis « C’est bon » ou « Remettre à faire ».') : null;
  const stopped = Boolean(waiting) && asking.length === active.length;
  if ((m.waiting || null) === waiting && stopped === !m.since) return false;
  if (stopped && m.since) { m.elapsed += Math.max(0, Date.now() - m.since); m.since = null; }
  if (!stopped && !m.since) m.since = Date.now();
  m.waiting = waiting;
  return true;
}
function running(board) { return board.mission?.status === 'running'; }

function prompt(goal, limit, memory) {
  return [
    'Prépare un plan sans modifier de fichier. Consulte le code et vérifie ces repères de mémoire :', memory,
    'Objectif : ' + goal,
    'Réponds uniquement avec une tâche concrète par ligne, sans titres ni puces, au maximum ' + limit + ' lignes.',
    'Commence chaque ligne par les numéros des prérequis entre crochets, [] si aucun. Exemple de troisième ligne : [1,2] Tester les deux modules.',
    'Finis chaque ligne par « | fini quand : » et un critère de réussite que l’on peut vérifier. Exemple : [1] Ajouter le panier | fini quand : ajouter deux articles affiche le bon total.',
    'Prévois la vérification finale. Ne publie rien.',
  ].join('\n');
}
// A step without any change is over only when its AI ends its answer with this line.
const CHECKED = 'ÉTAPE VALIDÉE';
const checked = (text) => String(text || '').trim().split('\n').at(-1).replace(/[*_`#.\s]+/g, ' ').trim() === CHECKED;

// The criterion of a step, asked once more when the answer of its AI does not say that it is met.
const remind = (task) => 'Critère de réussite de cette étape : « ' + task.critere + ' ». Vérifie-le pour de vrai et corrige s’il le faut. S’il est rempli, termine ta réponse par cette ligne seule : ' + CHECKED + '. Sinon, dis ce qui manque.';

module.exports = { prepare, members, pause, exceeded, running, prompt, clock, beat, checked, remind, CHECKED, MAX_CRITERE };
