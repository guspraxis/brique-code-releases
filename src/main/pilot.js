// A mission: Autopilot doing the steps of the plan (memoire-ia/plan.md). Only an explicit user action can arm one.
const { randomUUID } = require('crypto');

function integer(value, fallback, min, max) {
  const x = value ?? fallback;
  if (!Number.isSafeInteger(x) || x < min || x > max) throw new Error('Choisis un entier entre ' + min + ' et ' + max + '.');
  return x;
}
const limits = ({ minutes, budget } = {}) => ({ minutes: integer(minutes, 60, 1, 1440), budget: integer(budget, 0, 0, 1000000000) });

function create({ goal, parallel, retries, ...rest } = {}) {
  return { id: randomUUID(), goal, status: 'draft', used: 0, elapsed: 0, at: Date.now(),
    parallel: integer(parallel, 3, 1, 3), retries: integer(retries, 3, 0, 3), ...limits(rest) };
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
    : review ? name(review) + (review.pending ? ' : à valider dans Historique.' : ' : à relire, puis « C’est bon » ou « Refaire ».') : null;
  const stopped = Boolean(waiting) && asking.length === active.length;
  if ((m.waiting || null) === waiting && stopped === !m.since) return false;
  if (stopped && m.since) { m.elapsed += Math.max(0, Date.now() - m.since); m.since = null; }
  if (!stopped && !m.since) m.since = Date.now();
  m.waiting = waiting;
  return true;
}
function running(board) { return board.mission?.status === 'running'; }

// A criterion that is only a command between backquotes: Brique runs it.
const command = (task) => /^`([^`\r\n]+)`\.?$/.exec(task?.critere?.trim() || '')?.[1].trim() || null;

// What the steps before this one did, so that its AI does not look for it again. fait(id): the last words of a request.
function handoff(board, task, fait = () => '') {
  const lines = board.list.filter((t) => task.after?.includes(t.id) && t.state === 'fini').map((t) => {
    const said = String(fait(t.entry) || '').replaceAll(CHECKED, '').replace(/\s+/g, ' ').trim().slice(0, 300);
    const files = t.files || [];
    return '- ' + t.text.slice(0, 160) + (said ? ' → ' + said : '') + (files.length ? ' (fichiers : ' + files.slice(0, 12).join(', ') + (files.length > 12 ? '…' : '') + ')' : '');
  });
  return lines.length ? 'Déjà fait avant toi, à vérifier dans le code si tu en dépends :\n' + lines.join('\n') + '\n' : '';
}
// A step without any change is over only when its AI ends its answer with this line.
const CHECKED = 'ÉTAPE VALIDÉE';
const checked = (text) => String(text || '').trim().split('\n').at(-1).replace(/[*_`#.\s]+/g, ' ').trim() === CHECKED;

// The criterion of a step, asked once more when the answer of its AI does not say that it is met.
const remind = (task) => command(task) ? 'Critère de réussite de cette étape : la commande ' + task.critere + ' réussit dans ton dossier. Brique la lancera lui-même : lance-la avant de finir.' : 'Critère de réussite de cette étape : « ' + task.critere + ' ». Vérifie-le pour de vrai et corrige s’il le faut. S’il est rempli, termine ta réponse par cette ligne seule : ' + CHECKED + '. Sinon, dis ce qui manque.';

module.exports = { create, limits, members, pause, exceeded, running, clock, beat, checked, command, handoff, remind, CHECKED };
