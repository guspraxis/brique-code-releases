// « Carte »: the parts of the project and which one uses which (main: parties.js). « Fichiers » shows every file (graph.js).
import { h, icon, clear, toast, whileShown } from './ui.js';
import { state } from './store.js';
import { askAgent } from './agents.js';
import { openInFiles } from './files.js';
import { noteAsk } from './memory.js';
import { renderFiles } from './graph.js';

const SVG = 'http://www.w3.org/2000/svg';
let view = 'parties';

export function renderCarte(root) {
  const box = h('div', { class: 'graph-inner' });
  let off = null;
  const tab = (id, label) => h('button', { class: 'btn small subtle', 'data-view': id, onclick: () => show(id) }, label);
  const bar = h('div', { class: 'row graph-views' }, tab('parties', 'Parties'), tab('fichiers', 'Fichiers'));
  function show(id) {
    view = id;
    off?.();
    for (const b of bar.children) b.classList.toggle('on', b.dataset.view === id);
    off = (id === 'parties' ? renderParts : renderFiles)(box);
  }
  clear(root).append(h('div', { class: 'graph-page' }, bar, box));
  show(view);
  return () => off?.();
}

// What starts the project first, what everything uses last (parties.js rang).
function rows(parts) {
  const out = [...new Set(parts.map((p) => p.rang))].sort((a, b) => a - b).map((n) => parts.filter((p) => p.rang === n));
  // Under what uses it: fewer lines cross.
  const spot = new Map();
  for (const row of out) {
    const wanted = new Map(row.map((p) => { const at = p.par.map((id) => spot.get(id)).filter((x) => x !== undefined); return [p.id, at.length ? at.reduce((n, x) => n + x, 0) / at.length : 0.5]; }));
    row.sort((a, b) => wanted.get(a.id) - wanted.get(b.id));
    row.forEach((p, i) => spot.set(p.id, (i + 0.5) / row.length));
  }
  return out;
}

function renderParts(root) {
  const pid = state.project.id;
  let data = null;
  let agents = [];
  let chosen = null;
  let over = null;
  let last = '';
  let gone = false;
  let lines = [];
  const cards = new Map();
  const svg = document.createElementNS(SVG, 'svg');
  const map = h('div', { class: 'parts-map' });
  const loose = h('div', { class: 'parts-loose' });
  const parts = h('div', { class: 'parts' }, map, loose);
  const panel = h('div', { class: 'graph-panel', hidden: true });
  clear(root).append(h('div', { class: 'graph-box' }, parts, panel));

  const inPart = (file, zones) => zones.some((z) => { const t = z.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/\**$/, '').toLowerCase(); const f = file.toLowerCase(); return f === t || f.startsWith(`${t}/`); });
  const on = (p) => agents.map((a) => ({ a, files: p.fichiers.filter((f) => a.files.includes(f) || inPart(f, a.part)) })).filter((x) => x.files.length);
  const both = (p) => { const seen = new Set(); return [...new Set(on(p).flatMap(({ files }) => files.filter((f) => seen.has(f) || !seen.add(f))))]; };
  const count = (n) => `${n} fichier${n > 1 ? 's' : ''}`;

  function card(p) {
    const here = on(p);
    const clash = both(p);
    const el = h('button', {
      class: `part${p.fiche ? '' : ' bare'}${clash.length ? ' clash' : ''}`, 'data-id': p.id, title: p.fichiers.slice(0, 20).join('\n'),
      onclick: () => choose(p.id === chosen ? null : p.id), onpointerenter: () => { over = p.id; light(); }, onpointerleave: () => { over = null; light(); },
    }, h('b', {}, p.nom), p.said ? h('span', {}, p.said) : null, h('small', {}, count(p.fichiers.length)),
    ...here.map(({ a }) => h('small', { class: 'part-ia' }, `${a.name}${a.busy ? ' travaille ici' : ' a changé des fichiers'}`)),
    clash.length ? h('small', { class: 'essai-wrong' }, `Deux IA sur ${clash.length > 1 ? count(clash.length) : clash[0].split('/').pop()}`) : null);
    cards.set(p.id, el);
    return el;
  }

  function draw() {
    cards.clear();
    const tied = data.filter((p) => p.utilise.length || p.par.length);
    const alone = data.filter((p) => !tied.includes(p));
    map.replaceChildren(svg, ...rows(tied).map((row) => h('div', { class: 'parts-row' }, ...row.map(card))));
    map.style.display = tied.length ? '' : 'none';
    loose.replaceChildren(...(alone.length ? [h('p', {}, tied.length ? 'Sans lien avec le reste' : 'Les parties du projet'), h('div', {}, ...alone.map(card))] : []),
      ...(data.length ? [h('p', { class: 'parts-help' }, tied.length ? 'En haut, ce qu’on lance. Une flèche va vers une partie dont l’autre a besoin. Clique sur une partie pour voir ses fichiers et tous ses liens.' : 'Clique sur une partie pour voir ses fichiers.')]
        : [h('div', { class: 'empty-state' }, 'Rien à montrer pour l’instant. Les parties arrivent avec les premiers fichiers du projet.')]));
    drawLines();
    drawPanel();
  }

  function drawLines() {
    const base = map.getBoundingClientRect();
    svg.innerHTML = '<defs><marker id="fleche" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M1 1l6 3-6 3" style="fill:none;stroke:context-stroke;stroke-width:1.4"/></marker></defs>';
    lines = [];
    const by = new Map(data.map((p) => [p.id, p]));
    // Already told by a longer way down: shown only when its part is looked at.
    const further = (from, to) => {
      const next = by.get(from).utilise.filter((id) => id !== to && by.get(id).rang > by.get(from).rang);
      const seen = new Set();
      while (next.length) {
        const id = next.pop();
        if (id === to) return true;
        if (!seen.has(id)) { seen.add(id); next.push(...by.get(id).utilise.filter((x) => by.get(x).rang > by.get(id).rang)); }
      }
      return false;
    };
    for (const p of data) {
      for (const id of p.utilise) {
        const [a, b] = [p.id, id].map((x) => cards.get(x).getBoundingClientRect());
        const [x1, x2] = [a.left + a.width / 2 - base.left, b.left + b.width / 2 - base.left];
        const line = document.createElementNS(SVG, 'path');
        const down = b.top >= a.bottom;
        const beside = !down && Math.abs(b.top - a.top) < 4;
        const [y1, y2] = down ? [a.bottom - base.top, b.top - base.top - 2] : beside ? [a.bottom - base.top, b.bottom - base.top + 2] : [a.top - base.top, b.bottom - base.top + 2];
        const bend = Math.max(26, Math.abs(y2 - y1) / 2) * (down || beside ? 1 : -1);
        line.setAttribute('d', `M${x1} ${y1}C${x1} ${y1 + bend} ${x2} ${y2 + (beside ? bend : -bend)} ${x2} ${y2}`);
        line.setAttribute('marker-end', 'url(#fleche)');
        if (p.rang < by.get(id).rang && further(p.id, id)) line.classList.add('far');
        svg.append(line);
        lines.push({ from: p.id, to: id, line });
      }
    }
    light();
  }

  // The part under the mouse, else the one chosen, with what it touches.
  function light() {
    const id = over || chosen;
    const near = new Set([id]);
    for (const l of lines) { const mine = l.from === id || l.to === id; l.line.classList.toggle('on', mine); if (mine) near.add(l.from).add(l.to); }
    map.classList.toggle('focus', Boolean(id) && near.size > 1);
    for (const [key, el] of cards) { el.classList.toggle('near', near.has(key)); el.classList.toggle('chosen', key === chosen); }
  }

  function choose(id) { chosen = id; light(); drawPanel(); }
  function drawPanel() {
    const p = data.find((x) => x.id === chosen);
    panel.hidden = !p;
    parts.style.paddingRight = p ? '280px' : '';
    if (!p) return;
    const by = new Map(data.map((x) => [x.id, x]));
    const go = (id) => h('button', { class: 'file-row', onclick: () => choose(id) }, by.get(id).nom);
    const part = (title, list) => (list.length ? [h('b', {}, title), ...list] : []);
    panel.replaceChildren(...[
      h('div', { class: 'row' }, h('strong', {}, p.nom), h('span', { class: 'spacer' }), h('button', { class: 'icon-btn', title: 'Fermer', onclick: () => choose(null) }, '×')),
      p.said ? h('p', {}, p.said) : null,
      p.fiche ? h('button', { class: 'btn small primary graph-open', onclick: () => openInFiles(`memoire-ia/${p.fiche}.md`) }, 'Ouvrir la fiche')
        : h('button', { class: 'btn small graph-open', title: 'Une IA lit cette partie et note à quoi elle sert', onclick: () => askAgent(noteAsk(p.nom, p.fichiers)) }, icon('chat'), 'Faire écrire sa fiche'),
      ...part('Utilise', p.utilise.map(go)), ...part('Utilisé par', p.par.map(go)),
      ...part('Fichiers', p.fichiers.slice(0, 60).map((f) => h('button', { class: 'file-row', title: f, onclick: () => openInFiles(f) }, p.zones.length === 1 && f.startsWith(`${p.zones[0]}/`) ? f.slice(p.zones[0].length + 1) : f))),
      p.fichiers.length > 60 ? h('small', { class: 'faint' }, `et ${p.fichiers.length - 60} autres`) : null].filter(Boolean));
  }

  let turn = 0;
  async function read() {
    try {
      const [graph, live] = await Promise.all([turn++ % 5 ? null : window.brique.graph.read(pid), window.brique.graph.live(pid)]);
      const now = JSON.stringify([graph?.parties || data, live]);
      if (gone || now === last) return;
      last = now;
      data = graph?.parties || data;
      agents = live;
      if (data) draw();
    } catch (err) { if (turn === 1) toast(err.message, 'error'); }
  }
  read();
  const sized = new ResizeObserver(() => { if (data) drawLines(); });
  sized.observe(map);
  const stop = whileShown(parts, read, 3000);
  const off = window.brique.versions.onChanged((info) => { if (info?.projectId === pid) { turn = 0; read(); } });
  return () => { gone = true; stop(); sized.disconnect(); off(); };
}
