// « Comparer »: the same request made by two or three AIs, their results side by side, one is kept (main: comparer.js).
import { h, icon, clear, toast, modal } from './ui.js';
import { state, update, agentInfo, onGameLeft } from './store.js';
import { diffView } from './diff.js';
import { markdown } from './md.js';

const api = window.brique.comparer;
const SAYS = { demarre: 'Démarre…', 'en-cours': 'Travaille…', verifie: 'Brique teste…', fini: 'Fini', rien: 'N’a rien changé', conflit: 'Mêmes lignes changées dans le projet', arrete: 'Arrêtée' };
const WORKING = ['demarre', 'en-cours', 'verifie'];
const failed = (err) => toast(err.message, 'error', 9000);
const minutes = (ms) => (ms < 60000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.round(ms / 60000)} min`);

// Which AIs take part, asked when they are not given; resolves true once it started.
export async function askCompare(text, ids = null) {
  const pid = state.project.id;
  if (ids) {
    try { await api.launch(pid, text, ids); } catch (err) { failed(err); return false; }
    update({ tab: 'compare' });
    return true;
  }
  let ready;
  try { ready = await api.ready(pid); } catch (err) { failed(err); return false; }
  if (ready.length < 2) { toast('Il faut deux IA prêtes. Connecte-en une autre dans « Connexions ».', 'error', 7000); return false; }
  return new Promise((resolve) => {
    const boxes = ready.map((id, i) => h('input', { type: 'checkbox', value: id, checked: i < 2 }));
    const go = h('button', { class: 'btn primary compare-go', onclick: async () => {
      go.disabled = true;
      try {
        await api.launch(pid, text, boxes.filter((b) => b.checked).map((b) => b.value));
        done = true;
        m.close();
        update({ tab: 'compare' });
      } catch (err) { failed(err); go.disabled = false; }
    } }, 'Comparer');
    let done = false;
    const m = modal({
      title: 'Comparer deux IA',
      body: [h('p', { style: { margin: 0 } }, 'Chacune fait ta demande dans sa copie du projet. Tu gardes le meilleur résultat, l’autre est effacé.'),
        h('div', { class: 'compare-picks' }, ready.map((id, i) => h('label', { class: 'switch' }, boxes[i], h('span', {}, agentInfo(id).name)))),
        h('p', { class: 'faint', style: { margin: 0 } }, 'La demande compte sur l’abonnement de chaque IA cochée.')],
      footer: [h('div', { class: 'spacer' }), h('button', { class: 'btn subtle', onclick: () => m.close() }, 'Annuler'), go],
      onClose: () => { left(); resolve(done); },
    });
    const left = onGameLeft(pid, () => m.close());
  });
}

// Above the request bar while a comparison is open.
export function compareLine() {
  const pid = state.project?.id;
  const el = h('button', { class: 'compare-line', hidden: true, onclick: () => update({ tab: 'compare' }) });
  const draw = (now) => {
    el.hidden = !now;
    if (!now) return;
    const busy = now.sides.filter((s) => WORKING.includes(s.state)).length;
    el.replaceChildren(h('b', {}, 'Comparaison'), h('span', { class: 'muted' }, busy ? now.sides.map((s) => `${agentInfo(s.agentId).name} : ${SAYS[s.state].toLowerCase()}`).join(' · ') : 'À toi de choisir'),
      h('span', { class: 'spacer' }), h('span', {}, 'Voir'));
  };
  api.state(pid).then(draw, () => {});
  const off = api.onChanged((info) => { if (info.projectId === pid) draw(info.now); });
  return { el, dispose: off };
}

export function renderCompare(root) {
  const pid = state.project.id;
  const pc = !window.brique.web;
  let now = null;
  const sites = new Map(); // copy -> { state, frame }
  const top = h('div', { class: 'compare-top' });
  const columns = h('div', { class: 'compare-columns' });

  const act = (label, name, fn, cls = '') => h('button', { class: `btn small ${cls}`, onclick: async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    try { await fn(); } catch (err) { failed(err); }
    b.disabled = false;
  } }, name ? icon(name) : null, label);

  async function see(s) {
    const { patch, cut } = await window.brique.espaces.changes(pid, s.copy);
    const m = modal({ title: s.name, wide: true, body: diffView(patch, { cut, to: s.term && state.sessions.has(s.term) ? () => s.term : null }), onClose: () => leave() });
    const leave = onGameLeft(pid, () => m.close());
  }

  async function keep(s, anyway = false) {
    const done = await api.keep(pid, s.copy, anyway);
    if (!done || done.state === 'conflit') return;
    toast(`Le travail de ${s.name} est dans ton projet.`, 'ok', 6000);
    update({ tab: 'swarm', ...(s.term && state.sessions.has(s.term) ? { focusedId: s.term } : {}) });
  }

  function drop() {
    const m = modal({
      title: 'Laisser tomber la comparaison ?',
      body: h('p', { style: { margin: 0 } }, 'Aucun de ces résultats n’est gardé. Ton projet ne change pas.'),
      footer: [h('div', { class: 'spacer' }), h('button', { class: 'btn subtle', onclick: () => m.close() }, 'Annuler'),
        h('button', { class: 'btn danger strong compare-drop', onclick: async () => { m.close(); try { await api.drop(pid); update({ tab: 'swarm' }); } catch (err) { failed(err); } } }, 'Laisser tomber')],
      onClose: () => leave(),
    });
    const leave = onGameLeft(pid, () => m.close());
  }

  async function show(s) {
    if (sites.has(s.copy)) { sites.delete(s.copy); draw(); await api.hide(pid, s.copy); return; }
    sites.set(s.copy, { on: true });
    draw();
    try { got(await api.show(pid, s.copy)); } catch (err) { sites.delete(s.copy); draw(); throw err; }
  }

  // The site of one side: its page, or what its program says.
  function got(info) {
    const n = Number(/\/copie-(\d+)$/.exec(info.projectId || '')?.[1]);
    const site = sites.get(n);
    if (!site || !info.projectId.startsWith(`${pid}/`)) return;
    if (info.url && info.url !== site.url) site.frame = h('iframe', { title: 'Ce résultat', src: info.url, sandbox: 'allow-scripts allow-same-origin allow-forms allow-modals' });
    Object.assign(site, info);
    draw();
  }

  function column(s) {
    const info = agentInfo(s.agentId);
    const busy = WORKING.includes(s.state);
    const site = sites.get(s.copy);
    const files = s.files || [];
    const said = s.tests === 'ok' ? h('span', { class: 'badge ok' }, 'Tests réussis') : s.tests === 'non' ? h('span', { class: 'badge bad' }, 'Des tests échouent') : s.state === 'fini' ? h('span', { class: 'badge' }, 'Tests non exécutés') : null;
    const body = site ? site.url ? site.frame : h('pre', { class: 'test-output' }, site.output || 'Démarrage…')
      : h('div', { class: 'compare-said' }, s.why ? h('p', { class: 'muted' }, s.why) : null,
        s.answer ? h('div', { class: 'md' }, markdown(s.answer)) : busy ? h('p', { class: 'faint' }, 'Son résultat arrive ici.') : null,
        files.length ? h('ul', { class: 'compare-files' }, files.slice(0, 12).map((f) => h('li', {}, h('span', {}, f.file), h('span', { class: 'plus' }, `+${f.plus}`), h('span', { class: 'minus' }, `−${f.minus}`))),
          files.length > 12 ? h('li', { class: 'faint' }, `et ${files.length - 12} autres`) : null) : null,
        s.output ? h('pre', { class: 'test-output' }, s.output.slice(-1500)) : null);
    return h('section', { class: 'compare-column', 'data-agent': s.agentId, style: { '--agent': info.color } },
      h('header', {}, h('span', { class: 'mark' }), h('b', {}, info.name), h('span', { class: `compare-state ${busy ? 'faint' : 'muted'}` }, SAYS[s.state], s.ms && !busy ? ` · ${minutes(s.ms)}` : ''), said,
        h('span', { class: 'spacer' }), s.term ? act('Sa conversation', '', () => update({ tab: 'swarm', focusedId: s.term }), 'subtle') : null),
      body,
      files.length ? h('footer', {}, act('Changements', 'search', () => see(s), 'subtle compare-see'), pc ? act(site ? 'Fermer le site' : 'Voir le site', 'monitor', () => show(s), 'subtle compare-site') : null, h('span', { class: 'spacer' }),
        s.state === 'conflit' && s.term ? act('Régler par l’IA', 'chat', () => api.repair(pid, s.copy)) : null,
        s.state === 'fini' && s.tests === 'non' ? act('Garder quand même', '', () => keep(s, true), 'subtle compare-anyway') : null,
        s.state === 'fini' ? act(s.tests === 'non' ? 'Retester avant de garder' : 'Garder celui-ci', 'check', () => keep(s), 'primary compare-keep') : null) : null);
  }

  function draw() {
    if (!now) {
      top.replaceChildren();
      columns.replaceChildren(h('div', { class: 'empty-state compare-none' }, 'Écris une demande, puis choisis « Comparer deux IA » à côté du bouton d’envoi.'));
      return;
    }
    top.replaceChildren(h('p', { title: now.text }, now.text), h('button', { class: 'btn subtle small', disabled: Boolean(now.keeping), onclick: drop }, 'Laisser tomber'));
    // A page already shown keeps running: its column is only drawn again when something else in it changed.
    now.sides.forEach((s, i) => {
      const site = sites.get(s.copy);
      const key = JSON.stringify([s, site?.url || site?.output, sites.has(s.copy)]);
      const was = columns.children[i];
      if (was?.key === key) return;
      const el = column(s);
      el.key = key;
      if (was) was.replaceWith(el); else columns.append(el);
    });
    while (columns.children.length > now.sides.length) columns.lastChild.remove();
  }

  clear(root).append(h('div', { class: 'compare' }, top, columns));
  api.state(pid).then((s) => { now = s; draw(); }, failed);
  const offs = [api.onChanged((info) => { if (info.projectId === pid) { now = info.now; draw(); } }), window.brique.apercu?.onChanged(got)];
  return () => {
    offs.forEach((f) => f?.());
    for (const n of sites.keys()) api.hide(pid, n).catch(() => {});
  };
}
