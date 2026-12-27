// The AIs: their badge, the one picked for a new agent, and the list that opens one more beside the others.
import { h, icon, popover } from './ui.js';
import { state, update, agentInfo, liveSessions, vue, setVue } from './store.js';
import { startAgent } from './agents.js';

const LETTERS = { claude: 'Cl', codex: 'Cx', agy: 'Ag', gemini: 'Ge', opencode: 'Op' };
const installed = () => state.catalog.filter((a) => a.installed);

// dot: its state, on the corner.
export function badge(agentId, dot = null) {
  const info = agentInfo(agentId);
  return h('span', { class: 'ai-badge', style: { '--agent': info.color }, 'aria-hidden': 'true' }, LETTERS[agentId] || info.name.slice(0, 2), dot ? h('i', { class: `dot ${dot}` }) : null);
}

const connect = (close) => h('button', { role: 'menuitem', class: 'crew-connect', onclick: () => { close(); update({ view: 'accounts', branche: 'ia' }); } }, icon('plug'), h('span', {}, 'Connecter une autre IA'));
const nameOf = (a) => h('span', {}, h('b', {}, a.name), h('small', {}, a.plan));

// Which AI the next agent is.
export function agentPick({ onChange = () => {} } = {}) {
  let id = null;
  const pop = popover({ title: 'L’IA de cet agent', cls: 'ai-pick', draw: (menu, close) => menu.replaceChildren(...installed().map((a) => h('button', {
    role: 'menuitemradio', 'aria-checked': String(a.id === id), class: a.id === id ? 'on' : '', 'data-ia': a.id, onclick: () => { close(); set(a.id); onChange(a.id); },
  }, badge(a.id), nameOf(a), a.id === id ? icon('check') : null)), h('hr'), connect(close)) });
  function set(value) {
    id = value;
    pop.el.hidden = !id;
    if (id) pop.button.replaceChildren(badge(id), h('span', {}, agentInfo(id).name), h('i', { class: 'pick-arrow' }));
  }
  // usual: the one to propose when the one picked is gone.
  return { el: pop.el, id: () => id, set, keep(usual) { set(id && agentInfo(id).installed ? id : usual); } };
}

// Several agents are best seen together.
export function showBeside() { if (vue() === 'conversation' && window.innerWidth >= 1100) setVue('cote'); }

// One more agent in the open project, at once. copies(): false when each work has its own copy anyway.
export function addAgent({ copies = () => true } = {}) {
  let copie = false;
  let busy = false;
  const pop = popover({ title: 'Ouvrir un autre agent dans ce projet', cls: 'add-ai', draw(menu, close) {
    const open = (agentId) => liveSessions().filter((s) => s.meta.agentId === agentId).length;
    menu.replaceChildren(...[h('h4', {}, 'Quelle IA ?'), ...installed().map((a) => h('button', {
      role: 'menuitem', 'data-ia': a.id, onclick: async () => {
        close();
        if (busy) return;
        busy = true;
        try { if (await startAgent(a.id, { copie: copie && copies(), beside: true })) showBeside(); } finally { busy = false; }
      },
    }, badge(a.id), nameOf(a), open(a.id) ? h('small', { class: 'crew-open' }, `${open(a.id)} ouvert${open(a.id) > 1 ? 's' : ''}`) : null)),
    copies() ? h('label', { class: 'switch crew-copy' }, h('input', { type: 'checkbox', checked: copie, onchange: (e) => { copie = e.currentTarget.checked; } }),
      h('span', {}, 'Dans sa copie du projet', h('small', {}, 'Il ne gêne pas les autres. Brique teste son travail, puis l’ajoute.'))) : null,
    h('hr'), connect(close)].filter(Boolean));
  } });
  pop.button.append(icon('plus'), h('span', {}, 'Nouvel agent'));
  return pop;
}
