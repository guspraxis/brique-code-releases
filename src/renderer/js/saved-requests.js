// « Demandes enregistrées »: the requests the person makes often, sent again in one click.
import { h, icon, toast } from './ui.js';

// text(): what is written in the box. onSend(text): sends one. onEdit(text): puts it in the box.
export function savedRequests({ text, onSend, onEdit }) {
  const api = window.brique.demandes;
  const menu = h('div', { class: 'pane-menu saved-menu', role: 'menu', hidden: true });
  const button = h('button', { class: 'icon-btn saved-btn', title: 'Demandes enregistrées', 'aria-haspopup': 'menu', onclick: () => (menu.hidden ? open() : close()) }, icon('bolt'));
  const el = h('span', { class: 'more' }, button, menu);
  const outside = (e) => { if (!el.contains(e.target)) close(); };
  const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); button.focus(); } };

  function close() {
    menu.hidden = true;
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', key, true);
  }
  const change = (what) => what.then(draw, (err) => toast(err.message, 'error'));
  function draw(list) {
    const typed = text().trim();
    menu.replaceChildren(...list.map((t) => h('div', { class: 'saved-row' },
      h('button', { role: 'menuitem', class: 'saved-send', title: `${t}\n\nUn clic l’envoie.`, onclick: () => { close(); onSend(t); } }, h('span', {}, t)),
      h('button', { class: 'icon-btn', title: 'La changer avant de l’envoyer', onclick: () => { close(); onEdit(t); } }, icon('chat')),
      h('button', { class: 'icon-btn saved-off', title: 'La retirer de la liste', onclick: () => change(api.remove(t)) }, icon('x')))),
    typed && !list.includes(typed) ? h('button', { role: 'menuitem', class: 'saved-add', onclick: () => change(api.add(typed)) }, icon('plus'), h('span', {}, 'Enregistrer ce que j’ai écrit'))
      : h('p', { class: 'faint' }, 'Écris une demande puis reviens ici pour l’enregistrer.'));
    place();
  }
  function place() {
    const r = button.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - menu.offsetWidth - 8))}px`;
    menu.style.top = `${Math.max(8, r.top - menu.offsetHeight - 6)}px`;
  }
  async function open() {
    let list;
    try { list = await api.list(); } catch (err) { toast(err.message, 'error'); return; }
    menu.hidden = false;
    draw(list);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', key, true);
  }
  return { el, dispose: close };
}
