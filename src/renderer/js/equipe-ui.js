// « Orchestrateur »: the helpers at work for the conversation shown, above the request bar.
import { h } from './ui.js';
import { state, update } from './store.js';
import { hasTrustPrompt, answerTrust } from './xterms.js';

export const TAILLE = { petite: 'Petite', moyenne: 'Moyenne', grosse: 'Grosse', enorme: 'Énorme' };
const tagOf = (meta) => `${meta.agentId}-${meta.number}`;
const beside = (s) => [...state.sessions.values()].filter((x) => x.meta.kind === 'agent' && x.meta.projectId === s.meta.projectId && x.status !== 'exited').sort((a, b) => a.meta.number - b.meta.number);
export const helpersOf = (s) => beside(s).filter((x) => x.meta.taille && x.meta.chef === tagOf(s.meta));
export const chiefOf = (s) => (s.meta.taille ? beside(s).find((x) => tagOf(x.meta) === s.meta.chef) : null) || null;

export function helperSays(s) {
  if (hasTrustPrompt(s.id)) return ['yellow pulse', 'attend ton accord'];
  if (s.asking) return ['yellow pulse', 'attend ta réponse'];
  if (s.meta.limite) return ['yellow', 'limite atteinte'];
  return { busy: ['orange pulse', 'travaille'], starting: ['yellow pulse', 'démarre'] }[s.status] || ['green', 'a fini'];
}

export function teamLine() {
  const el = h('div', { class: 'team-line', hidden: true });
  const open = (id) => update({ focusedId: id, maximizedId: null });
  let last = null;
  const off = window.brique.term.onTrust(() => setTimeout(() => show(last)));
  function show(s) {
    last = s;
    const helpers = s ? helpersOf(s) : [];
    const chief = s ? chiefOf(s) : null;
    el.hidden = !helpers.length && !chief;
    if (chief) {
      el.replaceChildren(h('span', { class: 'muted' }, `Sous-agent « ${s.meta.teamName} », tâche ${TAILLE[s.meta.taille].toLowerCase()}`), h('span', { class: 'spacer' }),
        h('button', { class: 'btn small', onclick: () => open(chief.id) }, 'Revenir à son agent'));
    } else if (helpers.length) {
      const ask = helpers.filter((x) => hasTrustPrompt(x.id));
      el.replaceChildren(...helpers.map((x) => {
        const [dot, says] = helperSays(x);
        return h('button', { class: 'team-one', title: 'Voir ce que fait ce sous-agent', 'data-id': x.id, onclick: () => open(x.id) },
          h('span', { class: `dot ${dot}` }), h('b', {}, x.meta.teamName), h('span', { class: 'muted' }, `${TAILLE[x.meta.taille]} · ${x.meta.modeleNom} · ${says}`));
      }), ask.length ? h('button', { class: 'btn primary small', title: 'Chaque aide travaille dans sa copie du projet. Elle demande une fois si tu lui fais confiance.', onclick: () => { for (const x of ask) answerTrust(x.id, x.meta.agentId); show(last); } }, 'Oui, je fais confiance') : '');
    }
  }
  return { el, show, dispose: () => off?.() };
}
