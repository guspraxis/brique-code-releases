// Autopilot: the free steps of the plan done one after the other, or side by side (main: taches.js).
import { h, icon, modal, toast } from './ui.js';
import { onGameLeft } from './store.js';

const MANY = 8;
const LABELS = { running: 'En cours', paused: 'En pause', stopped: 'Arrêté', done: 'Terminé' };
export const isOver = (m) => !m || ['done', 'stopped'].includes(m.status);
export const progress = ({ mission, list }) => {
  const its = list.filter((t) => t.mission === mission.id);
  return { done: its.filter((t) => t.state === 'fini').length, all: its.length };
};
export const count = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.', ',')} M` : n >= 1e3 ? `${Math.round(n / 1e3)} k` : String(n));

const button = (name, text, fn, cls = 'subtle') => h('button', { class: `btn small ${cls}`, onclick: async (e) => {
  const b = e.currentTarget;
  b.disabled = true;
  try { await fn(); } catch (err) { toast(err.message, 'error', 8000); } finally { b.disabled = false; }
} }, icon(name), text);
const number = (label, value, min, max) => {
  const input = h('input', { class: 'input', type: 'number', min, max, value });
  return { el: h('label', { class: 'field' }, h('span', { class: 'label' }, label), input), get: () => input.valueAsNumber };
};

// steps: the free ones of the plan.
export function launchDialog(pid, steps) {
  const fields = { parallel: number('IA en même temps', 3, 1, 3), minutes: number('Minutes', 60, 1, 1440), retries: number('Corrections par tâche', 3, 0, 3), budget: number('Tokens (0 = libre)', 0, 0, 1000000000) };
  const vague = steps.filter((s) => !s.fini).length;
  const m = modal({ title: 'Lancer avec Autopilot', body: [
    h('p', {}, h('b', {}, steps.length > 1 ? `${steps.length} tâches` : 'Une tâche'), ' à faire. Chaque IA travaille dans sa copie, en mode Auto. Son travail entre dans ton projet une fois les tests passés, puis la tâche est cochée.'),
    vague ? h('p', { class: 'note' }, vague > 1 ? `${vague} tâches ne disent pas quand elles sont finies : leur IA en jugera seule.` : 'Une tâche ne dit pas quand elle est finie : son IA en jugera seule.') : null,
    steps.length > MANY ? h('p', { class: 'note many' }, 'Chaque tâche démarre une nouvelle IA qui relit le projet. Regroupe les petites tâches pour dépenser moins.') : null,
    h('details', { class: 'limits' }, h('summary', {}, 'Limites'), h('div', { class: 'fields' }, Object.values(fields).map((f) => f.el)),
      h('p', { class: 'hint' }, 'À la limite, plus rien ne démarre, et ce qui est commencé se termine. Le temps ne compte pas quand Autopilot t’attend. Seuls les tokens que les IA donnent sont comptés.')),
  ].filter(Boolean), footer: button('play', 'Lancer', async () => {
    await window.brique.taches.mission(pid, 'launch', Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, f.get()])));
    m.close();
  }, 'primary pilot-go'), onClose: () => off() });
  const off = onGameLeft(pid, m.close);
}

function adjust(pid, mission) {
  const minutes = number('Minutes, temps déjà passé compris', mission.minutes, 1, 1440);
  const budget = number('Tokens, déjà utilisés compris (0 = libre)', mission.budget, 0, 1000000000);
  const m = modal({ title: 'Limites d’Autopilot', body: h('div', { class: 'fields' }, minutes.el, budget.el), footer: button('check', 'Enregistrer', async () => {
    await window.brique.taches.mission(pid, 'limits', { id: mission.id, minutes: minutes.get(), budget: budget.get() });
    m.close();
  }, 'primary') });
}

function stop(pid, mission) {
  const m = modal({ title: 'Arrêter Autopilot ?', body: h('p', {}, 'Les IA qui travaillent sur le plan seront fermées. Les tâches finies restent cochées. Un travail commencé reste dans Historique › À valider.'),
    footer: button('stop', 'Arrêter', async () => { await window.brique.taches.mission(pid, 'stop', { id: mission.id }); m.close(); }, 'danger') });
}

// Where Autopilot is, above the plan. On a tablet: to read only.
export function pilotStrip(pid, board) {
  const m = board.mission;
  if (!m) return null;
  const run = (action) => window.brique.taches.mission(pid, action, { id: m.id });
  const { done, all } = progress(board);
  const waits = Boolean(m.waiting);
  const dot = waits ? 'yellow pulse' : { running: 'orange pulse', done: 'green', paused: 'yellow' }[m.status] || '';
  const minutes = Math.floor(m.elapsed / 60000);
  const facts = isOver(m) ? [`${minutes} min`, `${count(m.used)} tokens`] : [`${minutes} / ${m.minutes} min`, `${count(m.used)}${m.budget ? ` / ${count(m.budget)}` : ''} tokens`, `${m.parallel} IA au plus`];
  const says = m.waiting || (m.status === 'done' ? null : m.reason);
  return h('section', { class: `pilot ${m.status}` },
    h('div', { class: 'pilot-line' }, h('span', { class: `dot ${dot}` }), h('b', {}, `Autopilot · ${waits ? 'T’attend' : LABELS[m.status]} · ${done}/${all}`), h('span', { class: 'faint' }, facts.join(' · ')), h('span', { class: 'spacer' }),
      window.brique.web || isOver(m) ? null : [
        m.status === 'running' ? button('pause', 'Pause', () => run('pause')) : button('play', 'Reprendre', () => run('start'), 'primary'),
        m.status === 'paused' ? button('gear', 'Limites', () => adjust(pid, m)) : null,
        button('stop', 'Arrêter', () => stop(pid, m))]),
    says ? h('p', {}, says) : null);
}
