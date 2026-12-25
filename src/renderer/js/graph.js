// « Carte » › Fichiers: the project's notes and files as points, linked as in Obsidian, and what each AI touches now.
import { h, icon, clear, toast, whileShown } from './ui.js';
import { state } from './store.js';
import { openInFiles } from './files.js';

const COLORS = ['#3987e5', '#199e70', '#c98500'];
const OTHER = '#c3c6cb'; // from the 4th AI on: its number tells which one
const NOTE = '#ededeb';
const FILE = '#81858b';
const CLASH = '#ee6f66';
const FONT = '12px "Segoe UI", system-ui, sans-serif';
const places = new Map(); // project id -> { at: Map id -> { x, y }, view }

export function renderFiles(root) {
  const pid = state.project.id;
  const kept = places.get(pid) || { at: new Map(), view: null };
  places.set(pid, kept);
  const colors = new Map(); // an AI keeps its colour while the tab is open
  let data = { nodes: [], links: [] };
  let agents = [];
  let nodes = [];
  let links = [];
  let near = new Map(); // node -> its neighbours
  let clash = new Set();
  let heat = 0;
  let view = kept.view || { x: 0, y: 0, k: 1 };
  let placed = Boolean(kept.view);
  let hover = null;
  let chosen = null;
  let words = '';
  let everything = false;
  let gone = false;

  const canvas = h('canvas', { class: 'graph-canvas', tabindex: '0', 'aria-label': 'Carte du projet' });
  const legend = h('div', { class: 'graph-legend' });
  const panel = h('div', { class: 'graph-panel', hidden: true });
  const search = h('input', { class: 'input graph-search', placeholder: 'Chercher un fichier ou une fiche' });
  const all = h('button', { class: 'btn small graph-all', onclick: () => { everything = !everything; build(); } });
  const empty = h('div', { class: 'empty-state graph-empty', hidden: true }, 'Rien à montrer pour l’instant. Les points arrivent avec les premiers fichiers du projet.');
  const box = h('div', { class: 'graph-box' }, canvas, legend, panel, empty);
  clear(root).append(h('div', { class: 'graph' },
    h('div', { class: 'row graph-bar' }, search, all, h('span', { class: 'spacer' }),
      h('button', { class: 'btn small', onclick: () => fit() }, 'Tout voir'),
      h('button', { class: 'btn small', title: 'Le dossier memoire-ia s’ouvre aussi dans Obsidian : « Ouvrir un dossier comme coffre »', onclick: () => window.brique.graph.folder(pid).catch((e) => toast(e.message, 'error')) }, icon('folder'), 'Dossier de la mémoire')),
    box));

  const colorOf = (tag) => {
    if (!colors.has(tag)) colors.set(tag, COLORS.find((c) => ![...colors.values()].includes(c)) || OTHER);
    return colors.get(tag);
  };
  const inPart = (file, part) => part.some((p) => { const t = p.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/\**$/, '').toLowerCase(); const f = file.toLowerCase(); return f === t || f.startsWith(`${t}/`); });

  // The points and lines shown, those already there kept in place.
  function build() {
    const old = new Map(nodes.map((n) => [n.id, n]));
    const linked = new Set(data.links.flatMap((l) => [l.from, l.to]));
    const touched = new Map();
    for (const a of agents) {
      for (const f of new Set([...a.files, ...data.nodes.filter((n) => n.type === 'fichier' && inPart(n.id, a.part)).map((n) => n.id)])) touched.set(f, [...(touched.get(f) || []), a.tag]);
    }
    clash = new Set([...touched].filter(([, tags]) => tags.length > 1).map(([f]) => f));
    const known = new Set(data.nodes.map((n) => n.id));
    const list = [...data.nodes, ...[...touched.keys()].filter((f) => !known.has(f)).map((f) => ({ id: f, type: 'fichier', name: f.split('/').pop() }))];
    const shown = list.filter((n) => everything || n.type === 'fiche' || linked.has(n.id) || touched.has(n.id));
    const alone = list.length - list.filter((n) => n.type === 'fiche' || linked.has(n.id) || touched.has(n.id)).length;
    all.style.display = alone ? '' : 'none';
    all.textContent = everything ? 'Cacher les fichiers sans lien' : `+ ${alone} fichier${alone > 1 ? 's' : ''} sans lien`;
    const wanted = [...shown, ...agents.map((a) => ({ id: `ia:${a.tag}`, type: 'ia', name: a.name, number: a.number, tag: a.tag, busy: a.busy, said: a.request }))];
    const spread = 30 * Math.sqrt(wanted.length + 1);
    nodes = wanted.map((n, i) => {
      const was = old.get(n.id) || kept.at.get(n.id);
      const by = touched.get(n.id)?.map((t) => `ia:${t}`) || [];
      const beside = was || by.map((t) => old.get(t)).find(Boolean);
      const angle = i * 2.4;
      return { ...n, by: touched.get(n.id) || [], x: beside ? beside.x + (was ? 0 : 40 * Math.cos(angle)) : spread * Math.sqrt(i / wanted.length) * Math.cos(angle), y: beside ? beside.y + (was ? 0 : 40 * Math.sin(angle)) : spread * Math.sqrt(i / wanted.length) * Math.sin(angle), vx: 0, vy: 0 };
    });
    const byId = new Map(nodes.map((n) => [n.id, n]));
    links = [...data.links, ...[...touched].flatMap(([f, tags]) => tags.map((t) => ({ from: `ia:${t}`, to: f, type: 'ia', tag: t })))]
      .map((l) => ({ ...l, a: byId.get(l.from), b: byId.get(l.to) })).filter((l) => l.a && l.b);
    near = new Map(nodes.map((n) => [n, new Set()]));
    for (const l of links) { near.get(l.a).add(l.b); near.get(l.b).add(l.a); }
    for (const n of nodes) n.r = n.type === 'ia' ? 13 : n.type === 'fiche' ? 8 : Math.min(9, 4 + Math.sqrt(near.get(n).size));
    chosen = chosen && byId.get(chosen.id) || null;
    hover = null;
    empty.hidden = nodes.length > 0;
    const same = nodes.length === old.size && nodes.every((n) => old.has(n.id));
    heat = Math.max(heat, same ? 0.15 : old.size ? 0.5 : 1);
    if (!old.size && !kept.at.size) for (let i = 0; i < (nodes.length < 500 ? 250 : 60); i++) step();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) for (let i = 0; i < 300 && heat > 0.02; i++) step();
    if (!placed && nodes.length) { placed = true; fit(); }
    drawLegend();
    drawPanel();
    wake();
  }

  function step() {
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        const dx = a.x - b.x || 0.1;
        const dy = a.y - b.y || 0.1;
        const d = dx * dx + dy * dy;
        if (d > 90000) continue;
        const f = (900 / Math.max(d, 100)) * heat;
        a.vx += dx * f * 0.1; a.vy += dy * f * 0.1; b.vx -= dx * f * 0.1; b.vy -= dy * f * 0.1;
      }
      a.vx -= a.x * 0.012 * heat;
      a.vy -= a.y * 0.012 * heat;
    }
    for (const { a, b } of links) {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 1;
      const f = ((d - 70) / d) * 0.12 * heat;
      const share = near.get(a).size / (near.get(a).size + near.get(b).size);
      a.vx += dx * f * (1 - share); a.vy += dy * f * (1 - share); b.vx -= dx * f * share; b.vy -= dy * f * share;
    }
    for (const n of nodes) {
      if (n !== drag?.node) { n.x += n.vx; n.y += n.vy; }
      n.vx *= 0.6; n.vy *= 0.6;
    }
    heat *= 0.985;
  }

  function fit() {
    if (!nodes.length || !canvas.clientWidth) return;
    const xs = nodes.map((n) => n.x);
    const ys = nodes.map((n) => n.y);
    const w = Math.max(...xs) - Math.min(...xs) + 160;
    const t = Math.max(...ys) - Math.min(...ys) + 120;
    const k = Math.min(1.6, canvas.clientWidth / w, canvas.clientHeight / t);
    view = { k, x: canvas.clientWidth / 2 - ((Math.max(...xs) + Math.min(...xs)) / 2) * k, y: canvas.clientHeight / 2 - ((Math.max(...ys) + Math.min(...ys)) / 2) * k };
    wake();
  }

  const matches = (n) => words && `${n.id} ${n.name}`.toLowerCase().includes(words);
  function draw() {
    const ratio = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const t = canvas.clientHeight;
    if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(t * ratio)) { canvas.width = Math.round(w * ratio); canvas.height = Math.round(t * ratio); }
    const c = canvas.getContext('2d');
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.clearRect(0, 0, w, t);
    const px = (n) => n.x * view.k + view.x;
    const py = (n) => n.y * view.k + view.y;
    const focus = hover || chosen;
    const lit = (n) => (words ? matches(n) : !focus || n === focus || near.get(focus)?.has(n));
    for (const l of links) {
      const on = words ? matches(l.a) || matches(l.b) : !focus || l.a === focus || l.b === focus;
      c.globalAlpha = on ? (focus || l.type === 'ia' ? 0.95 : 0.55) : 0.1;
      c.strokeStyle = l.type === 'ia' ? (clash.has(l.to) ? CLASH : colorOf(l.tag)) : l.type === 'code' ? '#4a4e55' : '#a6a9ae';
      c.lineWidth = l.type === 'ia' ? 2 : 1;
      c.setLineDash(l.type === 'zone' ? [3, 4] : []);
      c.beginPath(); c.moveTo(px(l.a), py(l.a)); c.lineTo(px(l.b), py(l.b)); c.stroke();
    }
    c.setLineDash([]);
    c.font = FONT;
    c.textAlign = 'center';
    const scale = Math.max(0.6, Math.min(1.5, view.k));
    const labels = [];
    for (const n of nodes) {
      const x = px(n);
      const y = py(n);
      const r = n.r * scale;
      if (x < -80 || y < -40 || x > w + 80 || y > t + 40) continue;
      const on = lit(n);
      const red = clash.has(n.id);
      c.globalAlpha = on ? 1 : 0.18;
      c.fillStyle = n.type === 'ia' ? colorOf(n.tag) : n.type === 'fiche' ? NOTE : red ? CLASH : n.by.length ? colorOf(n.by[0]) : FILE;
      c.beginPath();
      if (n.type === 'fiche') { c.moveTo(x, y - r); c.lineTo(x + r, y); c.lineTo(x, y + r); c.lineTo(x - r, y); c.closePath(); } else c.arc(x, y, r, 0, 7);
      c.fill();
      c.lineWidth = 2;
      c.strokeStyle = '#18191b';
      c.stroke();
      if (n === chosen || (n.type === 'ia' && n.busy) || red) { c.strokeStyle = red ? CLASH : n.type === 'ia' ? colorOf(n.tag) : NOTE; c.lineWidth = 1.5; c.beginPath(); c.arc(x, y, r + 4, 0, 7); c.stroke(); }
      if (n.type === 'ia') { c.fillStyle = '#18191b'; c.font = `700 ${Math.round(12 * scale)}px "Segoe UI", system-ui, sans-serif`; c.fillText(String(n.number), x, y + 4 * scale); c.font = FONT; }
      const must = n === focus || n.type === 'ia' || red || (words && on);
      if (must || (on && (n.type === 'fiche' || n.by.length || focus || view.k > 1.15 || nodes.length < 40))) labels.push({ n, x, y: y + r + 14, must, text: `${red ? '⚠ ' : ''}${n.name}` });
    }
    // The most linked first: a name that would cover another waits for the zoom.
    const taken = [];
    for (const l of labels.sort((a, b) => b.must - a.must || (b.n.type === 'fiche') - (a.n.type === 'fiche') || near.get(b.n).size - near.get(a.n).size)) {
      const half = c.measureText(l.text).width / 2 + 3;
      const rect = [l.x - half, l.y - 12, l.x + half, l.y + 4];
      if (taken.some((o) => rect[0] < o[2] && rect[2] > o[0] && rect[1] < o[3] && rect[3] > o[1]) && l.n !== focus) continue;
      taken.push(rect);
      c.globalAlpha = 1;
      c.lineWidth = 3;
      c.strokeStyle = '#18191b';
      c.strokeText(l.text, l.x, l.y);
      c.fillStyle = l.n.type === 'fichier' && !l.n.by.length ? '#a6a9ae' : '#ededeb';
      c.fillText(l.text, l.x, l.y);
    }
    c.globalAlpha = 1;
  }

  let frame = 0;
  function wake() {
    if (frame || gone) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (gone) return;
      if (heat > 0.02) step();
      draw();
      if (heat > 0.02) wake();
    });
  }

  function drawLegend() {
    const mark = (kind, color, text, title = '') => h('span', { class: 'graph-key', title }, h('i', { class: kind, style: { background: color } }), text);
    legend.replaceChildren(mark('note', NOTE, 'Fiche de la mémoire'), mark('', FILE, 'Fichier'),
      ...agents.map((a) => mark('', colorOf(a.tag), `${a.name}${a.busy ? ' travaille' : ''}`, a.request)),
      ...(clash.size ? [mark('', CLASH, `⚠ ${clash.size} fichier${clash.size > 1 ? 's' : ''} pour deux IA`)] : []));
  }

  function choose(n) { chosen = n; drawPanel(); wake(); }
  function drawPanel() {
    panel.hidden = !chosen;
    if (!chosen) return;
    const n = chosen;
    const go = (m) => h('button', { class: 'file-row', title: m.id, onclick: () => choose(m) }, m.type === 'fichier' ? m.id : m.name);
    const part = (title, list) => (list.length ? [h('b', {}, title), ...list.slice(0, 40).map(go)] : []);
    const to = (type, side, other) => links.filter((l) => l.type === type && l[side] === n).map((l) => l[other]);
    panel.replaceChildren(
      h('div', { class: 'row' }, h('strong', {}, n.name), h('span', { class: 'spacer' }), h('button', { class: 'icon-btn', title: 'Fermer', onclick: () => choose(null) }, '×')),
      n.type === 'fichier' ? h('small', { class: 'faint' }, n.id) : n.said ? h('p', {}, n.said) : null,
      n.type === 'ia' ? null : h('button', { class: 'btn small primary graph-open', onclick: () => openInFiles(n.id) }, 'Ouvrir'),
      ...part(n.type === 'ia' ? 'Touche' : 'Utilise', to(n.type === 'ia' ? 'ia' : 'code', 'a', 'b')),
      ...part('Utilisé par', to('code', 'b', 'a')),
      ...part('IA dessus', to('ia', 'b', 'a')),
      ...part('Fiches liées', [...to('fiche', 'a', 'b'), ...to('fiche', 'b', 'a'), ...to('zone', 'b', 'a')]),
      ...part('Fichiers', to('zone', 'a', 'b')));
  }

  // Mouse: drag a point or the whole graph, wheel to zoom, click to choose, double click to open.
  let drag = null;
  const at = (e) => {
    const b = canvas.getBoundingClientRect();
    const x = e.clientX - b.left;
    const y = e.clientY - b.top;
    let best = null;
    let far = 14;
    for (const n of nodes) {
      const d = Math.hypot(n.x * view.k + view.x - x, n.y * view.k + view.y - y) - n.r * Math.min(1, view.k);
      if (d < far) { far = d; best = n; }
    }
    return { x, y, n: best };
  };
  canvas.addEventListener('pointerdown', (e) => {
    const { x, y, n } = at(e);
    drag = { node: n, x, y, moved: false };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    const { x, y, n } = at(e);
    if (!drag) {
      if (n !== hover) { hover = n; canvas.style.cursor = n ? 'pointer' : 'grab'; canvas.title = n ? n.said || n.id.replace(/^ia:.*/, n.name) : ''; wake(); }
      return;
    }
    if (!drag.moved && Math.hypot(x - drag.x, y - drag.y) < 4) return;
    drag.moved = true;
    if (drag.node) { drag.node.x = (x - view.x) / view.k; drag.node.y = (y - view.y) / view.k; heat = Math.max(heat, 0.25); } else { view.x += x - drag.x; view.y += y - drag.y; drag.x = x; drag.y = y; }
    wake();
  });
  canvas.addEventListener('pointerup', () => { if (drag && !drag.moved) choose(drag.node); drag = null; });
  canvas.addEventListener('pointercancel', () => { drag = null; });
  canvas.addEventListener('dblclick', (e) => { const { n } = at(e); if (n && n.type !== 'ia') openInFiles(n.id); });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const { x, y } = at(e);
    const k = Math.max(0.1, Math.min(5, view.k * Math.exp(-e.deltaY * 0.0015)));
    view = { k, x: x - ((x - view.x) * k) / view.k, y: y - ((y - view.y) * k) / view.k };
    wake();
  }, { passive: false });
  search.addEventListener('input', () => { words = search.value.trim().toLowerCase(); wake(); });
  search.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const found = nodes.find(matches);
    if (!found) { toast('Rien trouvé dans la carte.'); return; }
    view = { k: Math.max(1, view.k), x: canvas.clientWidth / 2 - found.x * Math.max(1, view.k), y: canvas.clientHeight / 2 - found.y * Math.max(1, view.k) };
    choose(found);
  });
  const sized = new ResizeObserver(() => { if (!placed && nodes.length) { placed = true; fit(); } wake(); });
  sized.observe(canvas);

  let turn = 0;
  let last = '';
  let reading = false;
  async function read() {
    if (reading || gone) return;
    reading = true;
    try {
      const [graph, live] = await Promise.all([turn++ % 5 ? null : window.brique.graph.read(pid), window.brique.graph.live(pid)]);
      const now = JSON.stringify([graph || data, live]);
      if (!gone && now !== last) { last = now; data = graph || data; agents = live; build(); } else if (!nodes.length) empty.hidden = false;
    } catch (err) { if (turn === 1) toast(err.message, 'error'); }
    reading = false;
  }
  read();
  const stop = whileShown(canvas, read, 3000);
  const off = window.brique.versions.onChanged((info) => { if (info?.projectId === pid) { turn = 0; read(); } });
  return () => {
    gone = true;
    stop();
    cancelAnimationFrame(frame);
    sized.disconnect();
    off();
    kept.at = new Map(nodes.map((n) => [n.id, { x: n.x, y: n.y }]));
    kept.view = placed ? view : null;
  };
}
