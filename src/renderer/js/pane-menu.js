// On an agent's head: its tokens, and « … » with « Annuler son dernier travail », a new conversation and « Relancer ».
import { h, icon, toast, modal, timeAgo } from './ui.js';
import { state, update, agentInfo, onGameLeft } from './store.js';
import { markdown } from './md.js';

const short = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.', ',')} M` : n >= 1e3 ? `${Math.round(n / 1e3)} k` : String(n));
const full = (n) => n.toLocaleString('fr-FR');
const money = (n, unit) => `${n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${unit}`;

// t: from task-log.js; none for an AI that does not say what it uses.
export function showTokens(el, t) {
  el.style.display = t ? '' : 'none';
  if (!t) return;
  el.textContent = `${short(t.input + t.output)} tokens`;
  el.title = [
    `Tokens de cette IA depuis son lancement (${t.tasks} demande${t.tasks > 1 ? 's' : ''}) :`,
    `${full(t.input)} envoyés, ${full(t.output)} écrits, ${full(t.cached)} relus du cache.`,
    t.cost == null ? 'Prix : Codex ne le donne pas (compris dans un abonnement ChatGPT).' : `Au prix API : ${money(t.cost, '$')} (≈ ${money(t.cost * 0.86, '€')}). Avec un abonnement, ce n’est pas facturé.`,
    'Mis à jour à la fin de chaque demande.',
  ].join('\n');
}

export function paneMenu(session, { newConversation, restart }) {
  const api = window.brique.versions;
  let plan = null;
  const item = (label, name, title, run) => h('button', { role: 'menuitem', title, onclick: () => { close(); run(); } }, icon(name), h('span', {}, label));
  const undo = item('Annuler son dernier travail', 'undo', 'Défait ce que sa dernière demande a changé dans le projet, en gardant ce que les autres ont fait depuis', () => confirmUndo(session, plan));
  undo.classList.add('pane-undo');
  const used = h('p', { class: 'tokens-line' });
  const el = h('div', { class: 'pane-menu', role: 'menu', hidden: true },
    undo,
    item('Faire relire par une autre IA', 'search', 'Une autre IA (une autre marque si possible) cherche les erreurs dans son dernier travail. Elle ne change rien, et ça utilise son abonnement.', () => secondLook(session)),
    item('Nouvelle conversation', 'plus', 'Nouvelle conversation : l’agent oublie la conversation (pas le projet). Chaque action renvoie toute la conversation, donc une conversation neuve coûte beaucoup moins cher. À faire entre deux demandes sans rapport.', () => newConversation(session)),
    item('Relancer', 'restart', 'Relancer (reprend la conversation)', () => restart(session.id)),
    used);
  const button = h('button', { class: 'icon-btn pane-more', title: 'Plus : annuler son travail, nouvelle conversation, relancer', 'aria-haspopup': 'menu', onclick: () => (el.hidden ? open() : close()) }, icon('dots'));

  const outside = (e) => { if (!el.contains(e.target) && !button.contains(e.target)) close(); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); button.focus(); } };
  function close() {
    el.hidden = true;
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', close);
  }
  async function open() {
    const say = (text, on) => { undo.lastChild.textContent = text; undo.disabled = !on; };
    say('Annuler son dernier travail', false);
    showTokens(used, session.meta.tokens);
    el.hidden = false;
    const r = button.getBoundingClientRect();
    el.style.left = `${Math.max(8, r.right - el.offsetWidth)}px`;
    el.style.top = `${Math.min(r.bottom + 4, innerHeight - el.offsetHeight - 8)}px`;
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', close);
    try {
      plan = await api.undoPlan(session.id);
      if (!plan) say('Rien à annuler', false);
      else say(plan.does === 'remet' ? 'Remettre son travail' : 'Annuler son dernier travail', true);
    } catch (err) {
      say(/travaille/.test(err.message) ? 'Annuler (attends qu’elle ait fini)' : 'Annuler : impossible ici', false);
      undo.title = err.message;
    }
  }
  return { button, el };
}

// Another AI reads the last work of this one: it changes nothing, the person decides what to do with its remarks.
async function secondLook(session) {
  const pid = session.meta.projectId;
  const name = agentInfo(session.meta.agentId).name;
  toast('Une autre IA relit ce travail. Ça prend une à quatre minutes, tu peux continuer.', 'ok', 6000);
  try {
    const { by, remarks } = await window.brique.versions.secondLook(session.id);
    if (state.project?.id !== pid) { toast(`Relecture par ${by} : ${remarks ? 'il y a des remarques, relance-la depuis le projet' : 'rien à corriger'}.`, 'ok', 8000); return; }
    if (!remarks) { toast(`${by} a relu : rien à corriger.`, 'ok', 8000); return; }
    const m = modal({
      title: `Relu par ${by}`,
      body: [h('div', { class: 'second-look' }, markdown(remarks)), h('p', { class: 'faint', style: { margin: 0 } }, 'Une IA peut se tromper en relisant : rien n’a été changé.')],
      footer: [h('div', { class: 'spacer' }), h('button', { class: 'btn subtle', onclick: () => m.close() }, 'Fermer'),
        h('button', { class: 'btn primary second-fix', onclick: async () => {
          m.close();
          const { askAgent } = await import('./agents.js');
          askAgent(`${by} a relu ton dernier travail. Vérifie chaque remarque dans le code, corrige celles qui sont vraies, et dis pourquoi pour les autres :\n\n${remarks}`, { sessionId: session.id });
        } }, icon('chat'), `Donner à ${name}`)],
      onClose: () => leave(),
    });
    const leave = onGameLeft(pid, () => m.close());
  } catch (err) { toast(err.message, 'error', 9000); }
}

// The same from the conversation.
export async function undoLast(session) {
  if (!session) return;
  try {
    const plan = await window.brique.versions.undoPlan(session.id);
    if (plan) confirmUndo(session, plan);
    else toast('Rien à annuler.');
  } catch (err) { toast(err.message, 'error'); }
}

export const CHANGE = { A: 'revient', D: 'est supprimé', M: 'est modifié' };

function confirmUndo(session, plan) {
  const who = `${session.meta.name} #${session.meta.number}`;
  const back = plan.does === 'remet';
  if (plan.conflict) { showConflict(who, plan.conflict, back); return; }
  if (!plan.files.length) { toast('Rien à changer : ce travail n’est déjà plus dans le projet.'); return; }
  const go = h('button', { class: 'btn primary undo-yes', onclick: yes }, icon('undo'), back ? 'Remettre' : 'Annuler ce travail');
  const many = plan.files.length > 1;
  const m = modal({
    title: back ? `Remettre le travail de ${who} ?` : `Annuler le dernier travail de ${who} ?`,
    body: [
      h('p', { style: { margin: '0 0 8px' } }, h('b', {}, plan.message), h('span', { class: 'faint' }, ` ${timeAgo(plan.at)}`)),
      h('p', { style: { margin: '0 0 6px' } }, `${plan.files.length} fichier${many ? 's changent' : ' change'} :`),
      h('ul', { class: 'undo-files' }, plan.files.slice(0, 100).map((f) => h('li', {}, f.file, h('span', { class: 'faint' }, ` ${CHANGE[f.change] || CHANGE.M}`)))),
      h('p', { class: 'faint', style: { margin: '10px 0 0' } }, back ? 'Ce que les autres ont fait depuis est gardé.' : 'Ce que les autres ont fait depuis est gardé. Tu pourras le remettre au même endroit.'),
    ],
    footer: [h('div', { class: 'spacer' }), h('button', { class: 'btn subtle', onclick: () => m.close() }, 'Fermer'), go],
  });
  async function yes() {
    go.disabled = true;
    try {
      const done = await window.brique.versions.undo(session.id, plan.hash);
      m.close();
      if (done.conflict) showConflict(who, done.conflict, back);
      else toast(back ? `Travail de ${who} remis dans le projet.` : `Travail de ${who} annulé. Pour le remettre : le même bouton.`, 'ok', 7000);
    } catch (err) { m.close(); toast(err.message, 'error', 9000); }
  }
}

function showConflict(who, files, back) {
  const m = modal({
    title: 'Les mêmes lignes ont changé depuis',
    body: [
      h('p', { style: { margin: '0 0 8px' } }, `Le travail de ${who} ne peut pas être ${back ? 'remis' : 'annulé'} tout seul : un autre travail a changé les mêmes lignes. Brique n’a touché à rien.`),
      h('ul', { class: 'undo-files undo-conflict' }, files.slice(0, 100).map((f) => h('li', {}, f))),
      h('p', { class: 'faint', style: { margin: '10px 0 0' } }, 'Dans l’historique, tu peux voir chaque version et revenir à celle que tu veux. Ou demande à une IA de le défaire à la main.'),
    ],
    footer: [h('div', { class: 'spacer' }), h('button', { class: 'btn subtle', onclick: () => m.close() }, 'Fermer'),
      h('button', { class: 'btn primary', onclick: () => { m.close(); update({ tab: 'history' }); } }, icon('history'), 'Ouvrir l’historique')],
  });
}
