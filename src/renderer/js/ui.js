// Small DOM helpers shared by every view.

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'style' && typeof value === 'object') {
      for (const [prop, v] of Object.entries(value)) {
        if (prop.startsWith('--')) el.style.setProperty(prop, v);
        else el.style[prop] = v;
      }
    }
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'html') el.innerHTML = value;
    else if (key === 'value') el.value = value;
    else if (key in el && typeof value !== 'string') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

const PATHS = {
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 10h8M8 13h5"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  graph: '<circle cx="5" cy="6" r="2.5"/><circle cx="19" cy="8" r="2.5"/><circle cx="10" cy="18" r="2.5"/><path d="M7.4 6.4l9.1 1.2M6 8.3l3.2 7.4M17.4 9.9l-5.6 6.3"/>',
  swarm: '<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2"/>',
  box: '<path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>',
  plug: '<path d="M9 3v5M15 3v5"/><path d="M6 8h12v3a6 6 0 0 1-12 0z"/><path d="M12 17v4"/>',
  gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c.6-4.2 3.8-6.5 8-6.5s7.4 2.3 8 6.5"/>',
  book: '<path d="M5 4h12a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2z"/><path d="M5 18a2 2 0 0 1 2-2h12"/><path d="M9 8h6"/>',
  branch: '<circle cx="6" cy="5" r="2.2"/><circle cx="6" cy="19" r="2.2"/><circle cx="18" cy="8" r="2.2"/><path d="M6 7.2v9.6M18 10.2c0 4-6 3-11.5 6.800"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  plan: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/>',
  rocket: '<path d="M5 15c-1.5 1.5-2 5-2 5s3.5-.5 5-2"/><path d="M9 15l-3-3c1-4 4-8 12-9-1 8-5 11-9 12z"/><circle cx="14.5" cy="9.5" r="1.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  restart: '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>',
  send: '<path d="M4 12l16-8-6 16-3-7z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="M21 15l-5-5L5 21"/>',
  play: '<path d="M7 4l13 8-13 8z"/>',
  phone: '<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/>',
  monitor: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  external: '<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>',
  clip: '<path d="M21 11l-8.5 8.5a5 5 0 0 1-7-7L14 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L15 7"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/>',
  pencil: '<path d="M4 20l1-4L16 5l3 3L8 19z"/><path d="M14 7l3 3"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  dots: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  pause: '<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  shrink: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  columns: '<rect x="3" y="4" width="5" height="16" rx="1.5"/><rect x="9.5" y="4" width="5" height="16" rx="1.5"/><rect x="16" y="4" width="5" height="16" rx="1.5"/>',
  terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9l3 3-3 3M13 15h4"/>',
  brain: '<path d="M12 5C11 1.5 5 2.5 5 7c-3 1.5-3 7-1 8 0 5 5.5 6.5 8 3.5 2.5 3 8 1.5 8-3.5 2-1 2-6.5-1-8 0-4.5-6-5.5-7-2z"/><path d="M12 5v13.5M5 7c2.5 0 3.5 1.5 3 4M19 7c-2.5 0-3.5 1.5-3 4M4 15c2.5-1 4.5 0 5 2M20 15c-2.5-1-4.5 0-5 2"/>',
  pin: '<path d="M9 3h6l-1 7 4 4H6l4-4z"/><path d="M12 14v7"/>',
  bell: '<path d="M6 17V11a6 6 0 0 1 12 0v6l2 1H4z"/><path d="M10 21h4"/>',
  live: '<circle cx="12" cy="12" r="2.5"/><path d="M7.5 7.5a6.4 6.4 0 0 0 0 9M16.5 7.5a6.4 6.4 0 0 1 0 9M4.5 4.5a10.6 10.6 0 0 0 0 15M19.5 4.5a10.6 10.6 0 0 1 0 15"/>',
  minus: '<path d="M5 12h14"/>',
  warn: '<path d="M12 4L2.5 20h19z"/><path d="M12 10v4.5M12 17.2h.01"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7"/><path d="M12 17h.01"/>',
};

export function icon(name) {
  const span = document.createElement('span');
  span.style.display = 'inline-flex';
  span.innerHTML = `<svg viewBox="0 0 24 24">${PATHS[name] || ''}</svg>`;
  return span.firstChild;
}

// A « … » button and its menu. items: [label, icon, title, class, run].
export function moreMenu(items, title = 'Plus') {
  const menu = h('div', { class: 'pane-menu', role: 'menu', hidden: true }, items.filter(Boolean).map(([label, name, hint, cls, run]) => h('button', {
    role: 'menuitem', class: cls, title: hint, onclick: (e) => { close(); run(e); },
  }, icon(name), h('span', {}, label))));
  const button = h('button', { class: 'icon-btn', title, 'aria-haspopup': 'menu', onclick: () => (menu.hidden ? open() : close()) }, icon('dots'));
  const outside = (e) => { if (!el.contains(e.target)) close(); };
  const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); button.focus(); } };
  function close() {
    menu.hidden = true;
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', key, true);
  }
  function open() {
    menu.hidden = false;
    const r = button.getBoundingClientRect();
    menu.style.left = `${Math.max(8, r.right - menu.offsetWidth)}px`;
    menu.style.top = `${Math.min(r.bottom + 4, innerHeight - menu.offsetHeight - 8)}px`;
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', key, true);
  }
  const el = h('span', { class: 'more' }, button, menu);
  return { el, menu };
}

// A choice kept in view: the button says what is chosen, the list says what each one does. items(): what it holds when it
// opens, [{ icon, label, hint, on, cls, run }], null for a line between two.
export function pickMenu({ title, cls = '', items }) {
  const p = popover({
    title, cls,
    draw: (menu, close) => menu.replaceChildren(...items().map((x) => (x ? h('button', { role: 'menuitem', class: `${x.cls || ''}${x.on ? ' on' : ''}`, onclick: () => { close(); x.run(); } },
      icon(x.icon), h('span', {}, h('b', {}, x.label), x.hint ? h('small', {}, x.hint) : null), x.on ? icon('check') : null) : h('hr')))),
  });
  return { el: p.el, button: p.button, show: (name, text) => p.button.replaceChildren(icon(name), h('span', {}, text), h('i', { class: 'pick-arrow' })) };
}

// A button and what it opens, above it when there is room. onClose(kept): false after Échap.
export function popover({ title, cls = '', draw, onClose = () => {} }) {
  const menu = h('div', { class: 'pane-menu pick-menu', role: 'menu', hidden: true });
  const button = h('button', { class: `pick-btn ${cls}`, title, 'aria-haspopup': 'menu', onclick: () => (menu.hidden ? open() : close()) });
  const el = h('span', { class: 'more' }, button, menu);
  const outside = (e) => { if (!el.contains(e.target)) close(); };
  const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(false); button.focus(); } };
  function close(kept = true) {
    if (menu.hidden) return;
    menu.hidden = true;
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', key, true);
    onClose(kept !== false);
  }
  function place() {
    const r = button.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - menu.offsetWidth - 8))}px`;
    menu.style.top = `${r.top - menu.offsetHeight - 6 > 8 ? r.top - menu.offsetHeight - 6 : Math.max(8, Math.min(r.bottom + 6, innerHeight - menu.offsetHeight - 8))}px`;
  }
  function redraw() { if (menu.hidden) return; draw(menu, close); place(); }
  function open() {
    menu.hidden = false;
    redraw();
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', key, true);
  }
  return { el, button, menu, open, close, redraw };
}

export function toast(message, kind = 'info', ms = 4200) {
  const el = h('div', { class: `toast ${kind}` }, message);
  document.getElementById('toasts').append(el);
  setTimeout(() => el.remove(), ms);
}

export function modal({ title, body, footer, onClose, wide = false }) {
  const root = document.getElementById('modal-root');
  // Once: the X, Échap, a click outside and the caller's own close() may all come.
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    backdrop.remove();
    document.removeEventListener('keydown', onKey);
    onClose?.();
  };
  // Échap closes the window on top only (« Ajouter ma clé » over the sound maker keeps the one below and its text),
  // never one under something that already took the key (the Ctrl+K palette closes itself).
  const onKey = (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || root.lastElementChild !== backdrop) return;
    e.preventDefault();
    close();
  };
  const box = h('div', { class: 'modal', style: wide ? { width: 'min(980px, calc(100vw - 40px))' } : null },
    h('div', { class: 'modal-head' }, h('h3', {}, title), h('div', { class: 'spacer' }),
      h('button', { class: 'icon-btn', onclick: close, title: 'Fermer' }, icon('x'))),
    h('div', { class: 'modal-body' }, body),
    footer ? h('div', { class: 'modal-foot' }, footer) : null);
  const backdrop = h('div', { class: 'modal-backdrop', onmousedown: (e) => { if (e.target === backdrop) close(); } }, box);
  root.append(backdrop);
  document.addEventListener('keydown', onKey);
  return { close, box };
}

// short: « 3 min », « 2 h », « 5 j », for a narrow list.
export function timeAgo(ms, short = false) {
  if (!ms) return '';
  const s = Math.round((Date.now() - ms) / 1000);
  if (short) return s < 60 ? 'maint.' : s < 3600 ? `${Math.floor(s / 60)} min` : s < 86400 ? `${Math.floor(s / 3600)} h` : `${Math.floor(s / 86400)} j`;
  if (s < 60) return 'à l’instant';
  const m = Math.round(s / 60);
  if (m < 60) return `il y a ${m} min`;
  const hr = Math.round(m / 60);
  if (hr < 24) return `il y a ${hr} h`;
  const d = Math.round(hr / 24);
  return d === 1 ? 'hier' : `il y a ${d} jours`;
}

// A moment to come: « à 15:05 », « jeudi à 09:00 ». sure false: Brique only guesses it.
export function whenIs(ms, sure = true) {
  if (!sure) return 'dès que possible';
  const d = new Date(ms);
  const hour = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? `à ${hour}`
    : `${d.toLocaleDateString('fr-FR', ms - Date.now() < 6 * 86400000 ? { weekday: 'long' } : { day: 'numeric', month: 'long' })} à ${hour}`;
}

// Calls fn every ms while el can be seen (its screen shown, the window not hidden or minimised), and as soon as the
// window is back when a call was missed. Returns the function that stops it.
export function whileShown(el, fn, ms) {
  let last = Date.now();
  const run = () => {
    if (document.hidden || !el.checkVisibility()) return;
    last = Date.now();
    fn();
  };
  const timer = setInterval(run, ms);
  const back = () => { if (Date.now() - last > ms) run(); };
  document.addEventListener('visibilitychange', back);
  return () => { clearInterval(timer); document.removeEventListener('visibilitychange', back); };
}

export function clear(el) {
  while (el.firstChild) el.firstChild.remove();
  return el;
}
