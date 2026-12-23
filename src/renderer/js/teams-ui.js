// « Équipes » (préréglages): a team of agents saved once — the chief and its helpers, each with its job — started again
// in one click on any game. « Enregistrer cette équipe » keeps the agents running now; « Nouvelle équipe » builds one.
import { h, icon, toast, modal } from './ui.js';
import { state, liveSessions, agentInfo } from './store.js';
import { startAgent } from './agents.js';
import { modeName } from './modes.js';

const label = (a, i) => `${agentInfo(a.agentId).name}${i === 0 ? ' (chef)' : a.equipe ? ` (${a.equipe})` : ''}${a.mode && a.mode !== 'normal' ? ` ${modeName(a.mode)}` : ''}`;

// Starts the team's agents in this game: the first as chief (or as a helper when a chief already runs).
// One team start at a time; it stops if another game is opened meanwhile (the next agents would start there).
let launching = false;
export async function launchTeam(team) {
  if (!state.project || launching) return;
  const pid = state.project.id;
  launching = true;
  try {
    let chief = liveSessions().some((s) => s.meta.role === 'main');
    for (const [i, a] of team.agents.entries()) {
      if (state.project?.id !== pid) {
        toast(`L’équipe « ${team.nom} » n’a pas été lancée en entier : un autre projet a été ouvert.`, 'error', 9000);
        return;
      }
      const role = !chief ? 'main' : 'helper';
      const id = await startAgent(a.agentId, { role, team: role === 'helper' ? (a.equipe || null) : null, mode: a.mode || null, focus: i === 0 });
      if (id && role === 'main') chief = true;
    }
  } finally { launching = false; }
}

export async function showTeams() {
  let teams = [];
  try { teams = await window.brique.agents.teams(); } catch (err) { toast(err.message, 'error'); }
  const body = h('div', { class: 'teams' });
  const m = modal({ title: 'Mes équipes d’agents', wide: true, body, footer: [h('div', { class: 'spacer' }), h('button', { class: 'btn', onclick: () => m.close() }, 'Fermer')] });
  const installed = state.catalog.filter((a) => a.installed);
  const draft = { nom: '', agents: [] };

  function draw() {
    const live = liveSessions().slice().sort((a, b) => (b.meta.role === 'main') - (a.meta.role === 'main') || a.meta.number - b.meta.number);
    const name = h('input', { class: 'input', placeholder: 'Nom de l’équipe (ex. Gros chantier)', value: draft.nom, oninput: (e) => { draft.nom = e.target.value; } });
    const saveLive = h('input', { class: 'input', placeholder: 'Nom de cette équipe' });
    body.replaceChildren(
      h('p', { class: 'faint', style: { margin: '0 0 10px' } }, 'Une équipe se relance en un clic sur n’importe quel projet. Le premier agent est le chef ; les autres sont ses aides, chacun avec son travail. Les conversations ne sont pas gardées : pour reprendre un travail en cours, utilise Pause.'),
      teams.length ? h('div', { class: 'team-list' }, teams.map((t) => h('div', { class: 'team-row' },
        h('div', {}, h('b', {}, t.nom), h('div', { class: 'faint' }, t.agents.map(label).join(' · '))),
        h('div', { class: 'spacer' }),
        h('button', { class: 'btn primary small', disabled: !state.project, onclick: async () => { m.close(); await launchTeam(t); } }, icon('play'), 'Lancer'),
        h('button', { class: 'btn subtle small danger', title: 'Supprimer cette équipe', onclick: async () => {
          try { teams = await window.brique.agents.deleteTeam(t.id); draw(); } catch (err) { toast(err.message, 'error'); }
        } }, icon('trash'))))) : h('p', { class: 'faint' }, 'Pas encore d’équipe enregistrée.'),
      live.length ? h('div', { class: 'form-card', style: { marginTop: '14px' } },
        h('b', {}, 'Enregistrer l’équipe qui tourne'),
        h('div', { class: 'faint' }, live.map((s, i) => label({ agentId: s.meta.agentId, equipe: s.meta.teamName, mode: s.meta.mode }, i)).join(' · ')),
        h('div', { class: 'row', style: { gap: '8px', marginTop: '6px' } }, saveLive,
          h('button', { class: 'btn small', onclick: async () => {
            try {
              teams = await window.brique.agents.saveTeam({ nom: saveLive.value, agents: live.map((s) => ({ agentId: s.meta.agentId, equipe: s.meta.teamName || null, mode: s.meta.mode })) });
              toast('Équipe enregistrée.', 'ok');
              draw();
            } catch (err) { toast(err.message, 'error'); }
          } }, 'Enregistrer'))) : null,
      h('div', { class: 'form-card', style: { marginTop: '14px' } },
        h('b', {}, 'Nouvelle équipe'),
        name,
        h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap', margin: '6px 0' } }, installed.map((a) => h('button', {
          class: 'agent-add', style: { '--agent': a.color }, onclick: () => { if (draft.agents.length < 8) { draft.agents.push({ agentId: a.id, equipe: '' }); draw(); } },
        }, h('span', { class: 'plus' }, '+'), a.name))),
        ...draft.agents.map((a, i) => h('div', { class: 'row team-draft', style: { gap: '8px', alignItems: 'center' } },
          h('span', { style: { minWidth: '150px' } }, agentInfo(a.agentId).name, i === 0 ? h('b', {}, ' · chef') : null),
          i === 0 ? h('span', { class: 'faint' }, 'Il découpe le travail et le confie aux aides.') : h('input', { class: 'input', placeholder: 'Son travail (ex. interface, map, effets)', value: a.equipe, oninput: (e) => { a.equipe = e.target.value; } }),
          h('button', { class: 'icon-btn', title: 'Retirer', onclick: () => { draft.agents.splice(i, 1); draw(); } }, icon('x')))),
        h('button', { class: 'btn small primary', style: { marginTop: '8px' }, disabled: !draft.agents.length, onclick: async () => {
          try {
            teams = await window.brique.agents.saveTeam(draft);
            draft.nom = ''; draft.agents = [];
            toast('Équipe enregistrée.', 'ok');
            draw();
          } catch (err) { toast(err.message, 'error'); }
        } }, 'Enregistrer l’équipe')));
  }
  draw();
}
