import { h, modal, toast } from './ui.js';
import { state, update, onGameLeft } from './store.js';

const labels = { draft: 'Plan à valider', running: 'En cours', paused: 'En pause', stopped: 'Arrêtée', done: 'Terminée' };
const button = (text, fn, primary = false) => h('button', { class: 'btn small ' + (primary ? 'primary' : 'subtle'), onclick: async (e) => {
  const b = e.currentTarget;
  b.disabled = true;
  try { await fn(); } catch (err) { toast(err.message, 'error', 8000); }
  finally { b.disabled = false; }
} }, text);

export async function planConversation(pid, goal, agentId, discussion) {
  const id = await window.brique.taches.propose(pid, { goal, agentId, discussion });
  if (state.project?.id === pid) update({ tab: 'swarm', nouvelle: false, focusedId: id });
  return true;
}

export function editor(pid, initial = '', agentId = null) {
  return new Promise((resolve) => {
    const goal = h('textarea', { class: 'input', rows: 3, value: initial, placeholder: 'Que veux-tu construire ?' });
    const plan = h('textarea', { class: 'input', rows: 7, placeholder: 'Créer le modèle de données\nCréer le formulaire | fini quand : un champ vide est refusé\n[1,2] Relier et tester les deux modules' });
    const limits = {};
    const field = (key, label, value, min, max) => {
      const input = h('input', { class: 'input', type: 'number', min, max, value, style: { width: '100%' } });
      limits[key] = input;
      return h('label', {}, label, input);
    };
    const status = h('p', { class: 'muted', role: 'status' });
    let planner = null;
    let saved = false;
    const generate = button('Proposer un plan avec une IA', async () => {
      status.textContent = 'Démarrage du chef de projet…';
      try {
        planner = await window.brique.taches.propose(pid, { goal: goal.value, agentId, limit: limits.limit.valueAsNumber });
        generate.hidden = true;
        read.hidden = false;
        view.hidden = false;
        status.textContent = 'Plan en préparation. Récupère la réponse une fois prête ou consulte la conversation.';
      } catch (err) { status.textContent = err.message; }
    });
    const view = button('Voir la conversation', () => {
      m.close();
      update({ tab: 'swarm', nouvelle: false, focusedId: planner });
    });
    const read = button('Récupérer la réponse', async () => {
      if (state.sessions.get(planner)?.status === 'busy') { status.textContent = 'L’IA prépare encore le plan. Vérifie si elle attend une autorisation.'; return; }
      const reply = await window.brique.fil.read(planner);
      const answer = [...(reply.items || [])].reverse().find((x) => x.k === 'texte')?.text;
      if (!answer) { status.textContent = 'Pas encore de réponse. Vérifie si l’IA attend une autorisation.'; return; }
      plan.value = answer.trim().replace(/^```[^\n]*\n|\n```$/g, '');
      status.textContent = 'Relis et modifie les étapes avant de préparer la mission.';
    });
    read.hidden = view.hidden = true;
    const focused = state.focusedId;
    const importLast = focused && state.sessions.get(focused)?.meta.projectId === pid ? button('Dernière réponse de la discussion', async () => {
      const reply = await window.brique.fil.read(focused);
      const answer = [...(reply.items || [])].reverse().find((x) => x.k === 'texte')?.text;
      if (answer) plan.value = answer.trim();
      else status.textContent = 'Aucune réponse à importer.';
    }) : null;
    const m = modal({ title: 'Autopilot · Préparer la mission', body: [
      h('label', {}, 'Objectif', goal),
      h('div', { class: 'row', style: { flexWrap: 'wrap' } }, generate, read, view, importLast), status,
      h('label', {}, 'Étapes · une par ligne', plan),
      h('p', { class: 'faint' }, 'Sans préfixe, les étapes sont indépendantes. [1,2] attend les deux premières. « | fini quand : … » donne le critère à vérifier avant d’ajouter le travail. La planification utilise une conversation séparée, hors budget.'),
      h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(130px,1fr))', gap: '12px' } },
        field('parallel', 'IA simultanées', 3, 1, 3), field('minutes', 'Minutes', 60, 1, 1440),
        field('retries', 'Corrections par étape', 3, 0, 3), field('limit', 'Étapes max.', 20, 1, 50),
        field('budget', 'Tokens · 0 = libre', 0, 0, 1000000000)),
      h('p', { class: 'faint' }, 'Chaque IA travaille en mode Auto dans sa copie : elle te demande seulement ce qui est risqué. Le temps s’arrête quand la mission t’attend.'),
      h('p', { class: 'faint' }, 'Les seuils suspendent les nouveaux départs et corrections. Les agents actifs peuvent finir. Seuls les tokens signalés par les IA sont comptés.'),
    ], footer: button('Préparer sans lancer', async () => {
      const options = Object.fromEntries(Object.entries(limits).map(([k, el]) => [k, el.valueAsNumber]));
      await window.brique.taches.mission(pid, 'prepare', { goal: goal.value, plan: plan.value, ...options });
      saved = true;
      m.close();
      if (state.project?.id === pid) update({ tab: 'tasks' });
    }, true), onClose: () => { off(); resolve(saved); } });
    const off = onGameLeft(pid, m.close);
  });
}

export function missionPanel(pid, board) {
  const m = board.mission;
  if (!m) return button('Nouvelle mission Autopilot', () => editor(pid));
  const group = board.list.filter((x) => x.mission === m.id);
  const completed = group.filter((x) => x.state === 'fini').length;
  const closed = ['done', 'stopped'].includes(m.status);
  const run = (action) => window.brique.taches.mission(pid, action, { id: m.id });
  const adjust = () => {
    const minutes = h('input', { class: 'input', type: 'number', min: 1, max: 1440, value: m.minutes });
    const budget = h('input', { class: 'input', type: 'number', min: 0, value: m.budget });
    const dialog = modal({ title: 'Limites totales de la mission', body: [
      h('label', {}, 'Minutes, temps déjà utilisé compris', minutes),
      h('label', {}, 'Tokens, consommation comprise (0 = libre)', budget),
    ], footer: button('Enregistrer sans reprendre', async () => {
      await window.brique.taches.mission(pid, 'limits', { id: m.id, minutes: minutes.valueAsNumber, budget: budget.valueAsNumber });
      dialog.close();
    }, true) });
  };
  const stop = () => {
    const dialog = modal({ title: 'Arrêter la mission ?', body: 'Les agents de cette mission seront fermés. Vérifie les copies restantes dans Historique.',
      footer: button('Arrêter les agents', async () => { await run('stop'); dialog.close(); }) });
  };
  return h('section', { class: 'form-card' },
    h('b', {}, 'Autopilot · ' + (m.waiting ? 'T’attend' : labels[m.status]) + ' · ' + completed + '/' + group.length),
    h('p', {}, m.goal),
    h('progress', { max: group.length || 1, value: completed, style: { width: '100%' } }),
    h('small', {}, m.parallel + ' IA max. · ' + Math.floor(m.elapsed / 60000) + '/' + m.minutes + ' min · ' + m.used.toLocaleString('fr-FR') + (m.budget ? ' / ' + m.budget : '') + ' tokens signalés'),
    m.reason || m.waiting ? h('p', {}, m.reason || m.waiting) : null,
    h('details', { open: closed }, h('summary', {}, 'Bilan de la mission'), group.map((x, i) =>
      h('p', {}, (i + 1) + '. ' + x.text + ' · ' + (x.agent || x.agentId || 'Auto') + ' · ' + x.state +
        ' · ' + (x.tokens || 0) + ' tokens · ' + (x.repairs || 0) + ' correction(s)' + (x.note ? ' · ' + x.note : '')))),
    h('div', { class: 'row' }, closed ? button('Nouvelle mission', () => editor(pid)) :
      [m.status === 'running' ? button('Pause', () => run('pause')) : button(m.status === 'draft' ? 'Valider et démarrer' : 'Reprendre', () => run('start'), true),
        m.status === 'paused' ? button('Ajuster les limites', adjust) : null,
        button('Arrêter', stop)]));
}
