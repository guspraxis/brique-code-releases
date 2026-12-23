// « Remise à zéro automatique des longues conversations »: Brique started a new conversation for a long one. Says
// so, and keeps the agent's last answer one click away (the new conversation clears its screen).
import { h, toast, modal } from './ui.js';
import { state } from './store.js';

function showAnswer({ name, number, answer }) {
  modal({ title: `Dernière réponse de ${name} #${number}`, body: h('div', { class: 'fresh-answer' }, answer) });
}

export function initFreshConversation() {
  window.brique.conversation.onReset((info) => {
    if (info.projectId !== state.project?.id) return;
    toast(h('div', { class: 'fresh-toast' },
      h('span', {}, h('b', {}, `${info.name} #${info.number}`), ' · Conversation remise à zéro pour coûter moins cher (la mémoire du projet est gardée).'),
      info.answer ? h('button', { class: 'btn small', onclick: () => showAnswer(info) }, 'Revoir sa dernière réponse') : null), 'ok', 10000);
  });
}
