// « Cerveau »: the files, the notes and the requests of a project as one brain, with their links and what the AIs touch
// now. A page of the project, or a panel kept beside any other page (compact).
import { h, icon, clear, toast, timeAgo, whileShown } from './ui.js';
import { state, update, agentInfo, newAgent } from './store.js';
import { openInFiles } from './files.js';
import { keepDraft, writeTo } from './composer.js';
import { projectGraph, understand, runningFiles, relation } from './brain-data.js';
import { cortex } from './cortex.js';

// A kind of point keeps its colour in every project.
const KINDS = [['Code', '#3987e5'], ['Demandes', '#d95926'], ['Tests', '#199e70'], ['Mémoire', '#c98500'], ['Interface', '#d55181'], ['Configuration', '#008300'], ['Documentation', '#9085e9']];
const COLOR = new Map(KINDS);
const num = (n) => n.toLocaleString('fr-FR');
const many = (n, word) => `${num(n)} ${word}${n > 1 ? 's' : ''}`;
const day = (at) => at.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });

async function read(pid) {
  const [graph, tasks, memory] = await Promise.all([window.brique.graph.read(pid), window.brique.history.list(pid, 1000), window.brique.memoire.read(pid)]);
  const { nodes, links } = projectGraph(graph, tasks);
  const byId = new Map(nodes.map((n) => [n.id, Object.assign(n, { color: COLOR.get(n.group), near: new Set() })]));
  for (const { from, to } of links) {
    const [a, b] = [byId.get(from), byId.get(to)];
    if (a && b) { a.near.add(b); b.near.add(a); }
  }
  for (const n of nodes) n.degree = n.near.size;
  return { nodes, links, tasks, memory, report: understand(nodes, links, memory) };
}

export function renderBrain(root) {
  const view = brainView();
  clear(root).append(view.el);
  return view.dispose;
}

export function brainView({ compact = false, onClose = null } = {}) {
  const pid = state.project.id;
  let data = null;
  let shown = [];
  let kind = '';
  let linked = false;
  let selected = null;
  let area = ''; // the part of the project looked at
  let running = new Map();
  let gone = false;

  const back = h('canvas', { class: 'brain-volume', 'aria-hidden': 'true' });
  const canvas = h('canvas', { title: '', 'aria-label': 'Le cerveau du projet. La recherche permet de choisir un élément.' });
  const tip = h('div', { class: 'brain-tip', hidden: true });
  const search = h('input', { type: 'search', class: 'input', placeholder: 'Un fichier, une fiche, une demande', 'aria-label': 'Chercher dans le cerveau' });
  const results = h('div', { class: 'brain-results', hidden: true });
  const says = h('div', { class: 'brain-says faint' }, 'Lecture du projet…');
  const level = h('small', {}, '100 %');
  const tool = (name, title, onclick, cls = '') => h('button', { class: `icon-btn ${cls}`, title, 'aria-label': title, onclick }, icon(name));
  const pauseBtn = tool('pause', 'Suspendre l’animation', () => { graph.toggle(); drawPause(); });
  const linkedBtn = h('button', { class: 'btn small subtle', 'aria-pressed': 'false', title: 'Cacher les éléments sans lien', onclick: () => { linked = !linked; load(); } }, 'Reliés seulement');
  const side = h('div', { class: 'brain-side' });
  const el = h('div', { class: `brain${compact ? ' compact' : ''}` },
    compact ? h('div', { class: 'brain-head' }, icon('brain'), h('b', {}, 'Cerveau'), h('span', { class: 'spacer' }),
      tool('expand', 'Ouvrir en grand', () => update({ tab: 'brain' })), tool('x', 'Fermer (Ctrl+B)', onClose)) : null,
    h('div', { class: 'brain-stage' }, back, canvas, tip,
      h('div', { class: 'brain-search' }, icon('search'), search, results), says,
      compact ? null : h('div', { class: 'brain-key' }, h('span', {}, h('i', { class: 'now' }), 'Un agent y travaille'), h('span', {}, h('i'), 'Modifié depuis 24 h')),
      h('div', { class: 'brain-tools' }, compact ? null : [pauseBtn, linkedBtn, h('small', { class: 'brain-how' }, 'Glisser : tourner · Molette : entrer dedans · Clic droit : déplacer')], h('span', { class: 'spacer' }), level,
        tool('minus', 'Réduire', () => graph.zoom(1 / 1.2)), tool('plus', 'Agrandir', () => graph.zoom(1.2)), tool('shrink', 'Recentrer', () => graph.zoom(0)))),
    side);
  const graph = cortex(back, canvas, tip, { onPick: (n) => pick(n), onArea: (name) => showArea(name), onZoom: (n) => { level.textContent = `${n} %`; }, quiet: compact });
  function drawPause() {
    pauseBtn.replaceChildren(icon(graph.paused ? 'play' : 'pause'));
    pauseBtn.title = graph.paused ? 'Animer' : 'Suspendre l’animation';
  }

  function load() {
    const some = linked ? data.nodes.filter((n) => n.degree) : data.nodes;
    // The map holds 2 000 points: the ones asked for go first.
    shown = kind ? [...some.filter((n) => n.group === kind), ...some.filter((n) => n.group !== kind)] : some;
    if (selected && !shown.slice(0, 2000).includes(selected)) shown = [selected, ...shown.filter((n) => n !== selected)];
    graph.load(shown, data.links, kind);
    graph.live(running);
    graph.select(selected?.id);
    linkedBtn.setAttribute('aria-pressed', String(linked));
    const n = some.filter((x) => !kind || x.group === kind).length;
    says.textContent = !data.nodes.length ? 'Le cerveau se remplit avec les premiers fichiers et les premières demandes.' : kind || linked ? `${kind || 'Reliés'} · ${num(n)}` : '';
  }

  function pick(n) {
    selected = n || null;
    area = '';
    if (n && !shown.slice(0, 2000).includes(n)) load(); else graph.select(n?.id);
    drawSide();
    side.scrollTop = 0;
  }

  const row = (n, note = n.group) => h('button', { class: 'brain-row', title: n.path || n.name, onclick: () => pick(n) },
    h('i', { style: { background: n.color } }), h('span', {}, h('b', {}, n.name), note ? h('small', {}, note) : null));
  const part = (title, ...body) => h('section', {}, title ? h('h3', {}, title) : null, ...body);

  function drawSide() {
    if (!data) return;
    side.replaceChildren(...(selected ? focus(selected) : area ? region() : summary()).filter(Boolean));
  }

  function showArea(name) {
    graph.select(null);
    selected = null;
    area = name;
    graph.goTo(name);
    drawSide();
    side.scrollTop = 0;
  }

  // Beside a conversation: in its box. Else a new agent, its request begun for the person.
  const talk = (text) => { if (compact && state.tab === 'swarm') { writeTo(pid, text); return; } keepDraft(pid, text); newAgent(); };
  const partOf = (name) => data.report.areas.find((a) => a.name === name);
  const busyIn = (items) => [...new Set(items.flatMap((n) => [...(running.get(n.id) || [])]))];

  function region() {
    const items = partOf(area)?.items || [];
    const who = busyIn(items);
    return [
      h('div', { class: 'brain-focus' }, h('small', {}, 'Une partie du projet'), h('h2', {}, area),
        h('div', { class: 'row' }, h('button', { class: 'btn small primary brain-ask', onclick: () => talk(`Sur la partie « ${area} » (${items.slice(0, 6).map((n) => n.path).join(', ')}${items.length > 6 ? '…' : ''}) : `) }, icon('play'), 'Demander à un agent'),
          h('span', { class: 'spacer' }), tool('x', 'Revenir au résumé', () => { area = ''; drawSide(); }))),
      who.length ? part('', h('p', { class: 'brain-now' }, h('span', { class: 'dot orange pulse' }), `${who.join(', ')} y travaille${who.length > 1 ? 'nt' : ''}`)) : null,
      part(many(items.length, 'fichier'), ...items.slice(0, 60).map((n) => row(n, running.has(n.id) ? [...running.get(n.id)].join(', ') : n.degree ? many(n.degree, 'lien') : n.group)), items.length > 60 ? h('small', { class: 'faint' }, `et ${items.length - 60} autres`) : null),
    ];
  }

  function focus(n) {
    const near = [...n.near];
    return [
      h('div', { class: 'brain-focus' }, h('small', {}, n.group, n.at ? ` · ${timeAgo(n.at)}` : ''), h('h2', {}, n.name), n.said && n.said !== n.name ? h('p', {}, n.said) : null,
        h('div', { class: 'row' },
          h('button', { class: 'btn small primary brain-ask', onclick: () => talk(n.task ? `À propos de ta demande « ${n.name.slice(0, 200)} » : ` : `À propos de ${n.path || n.name} : `) }, icon('play'), 'Demander à un agent'),
          n.path ? h('button', { class: 'btn small brain-open', onclick: () => openInFiles(n.path) }, icon('file'), 'Ouvrir') : null,
          h('span', { class: 'spacer' }), tool('x', 'Revenir au résumé', () => pick(null)))),
      running.get(n.id) ? part('', h('p', { class: 'brain-now' }, h('span', { class: 'dot orange pulse' }), `${[...running.get(n.id)].join(', ')} y travaille`)) : null,
      part(near.length ? `Relié à ${many(near.length, 'élément')}` : 'Aucun lien connu', ...near.slice(0, 60).map((x) => h('div', { class: 'brain-edge' }, row(x, relation(n, x, data.links)),
        tool('help', 'Demander à un agent d’expliquer ce lien', () => talk(`Explique ce lien en vérifiant les sources du projet. Cite les fichiers concernés et précise ce qui reste incertain. Ne modifie rien.\n${relation(n, x, data.links)}`)))),
      near.length > 60 ? h('small', { class: 'faint' }, `et ${near.length - 60} autres`) : null),
    ];
  }

  function summary() {
    const { nodes, links, tasks, memory, report } = data;
    const here = nodes.filter((n) => running.has(n.id));
    const recent = nodes.filter((n) => n.at).sort((a, b) => b.at - a.at).slice(0, 5);
    const top = report.files.filter((n) => n.degree).slice(0, 5);
    const wrong = memory.fiches.filter((n) => n.soucis?.length).length + report.duplicates.length;
    return [
      compact ? null : part('', h('div', { class: 'brain-totals' }, ...[[report.files.length, 'fichier'], [memory.fiches.length, 'fiche'], [tasks.length, 'demande'], [links.length, 'lien']].map(([n, word]) => h('div', {}, h('b', {}, num(n)), h('small', {}, `${word}${n > 1 ? 's' : ''}`)))),
        report.tech.length ? h('small', { class: 'faint' }, report.tech.join(' · ')) : null),
      here.length ? part('En ce moment', ...here.slice(0, 6).map((n) => row(n, [...running.get(n.id)].join(', '))), here.length > 6 ? h('small', { class: 'faint' }, `et ${here.length - 6} autres`) : null) : null,
      report.areas.length > 1 ? part('Les parties du projet', h('div', { class: 'brain-kinds' }, ...report.areas.slice(0, compact ? 6 : 12).map((a) => h('button', { class: `brain-kind brain-area${busyIn(a.items).length ? ' busy' : ''}`, title: 'La voir sur le cerveau', onclick: () => showArea(a.name) },
        busyIn(a.items).length ? h('span', { class: 'dot orange pulse' }) : null, a.name, h('small', {}, num(a.items.length)))))) : null,
      part('Ce qu’il contient', h('div', { class: 'brain-kinds' }, ...KINDS.map(([name, color]) => [name, color, nodes.filter((n) => n.group === name).length]).filter(([,, n]) => n)
        .map(([name, color, n]) => h('button', { class: `brain-kind${kind === name ? ' on' : ''}`, 'aria-pressed': String(kind === name), title: kind === name ? 'Tout revoir' : `Ne montrer que : ${name}`, onclick: () => { kind = kind === name ? '' : name; load(); drawSide(); } },
          h('i', { style: { background: color } }), name, h('small', {}, num(n)))))),
      wrong ? part('', h('button', { class: 'brain-warn', onclick: () => update({ tab: 'check' }) }, icon('warn'), `${many(wrong, 'point')} à vérifier dans la mémoire`)) : null,
      recent.length ? part('Dernières demandes', ...recent.map((n) => row(n, timeAgo(n.at)))) : null,
      top.length ? part('Les fichiers les plus reliés', ...top.map((n) => row(n, many(n.degree, 'lien')))) : null,
      compact || !tasks.length ? null : activity(tasks),
    ];
  }

  function find() {
    const words = search.value.toLowerCase().trim();
    results.hidden = !words;
    if (!words || !data) return;
    const found = data.nodes.filter((n) => `${n.name} ${n.said || ''}`.toLowerCase().includes(words)).slice(0, 25);
    results.replaceChildren(...(found.length ? found.map((n) => row(n)) : [h('p', { class: 'faint' }, 'Rien trouvé.')]));
  }
  search.addEventListener('input', find);
  search.addEventListener('focus', find);
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') results.querySelector('button')?.click();
    if (e.key === 'Escape') { search.value = ''; results.hidden = true; search.blur(); e.stopPropagation(); }
  });
  el.addEventListener('click', (e) => { if (e.target !== search) results.hidden = true; });

  async function reload() {
    try {
      const now = await read(pid);
      if (gone) return;
      const kept = selected?.id;
      data = now;
      selected = kept ? data.nodes.find((n) => n.id === kept) || null : null;
      load();
      drawSide();
      live();
    } catch (err) { if (!gone) { says.textContent = ''; toast(err.message, 'error'); } }
  }
  async function live() {
    const files = runningFiles(await window.brique.graph.live(pid).catch(() => []));
    if (gone || !data) return;
    const key = (m) => JSON.stringify([...m].map(([id, who]) => [id, ...who]));
    if (key(files) === key(running)) return;
    running = files;
    graph.live(files);
    drawSide();
  }
  reload();
  drawPause();
  const stop = whileShown(el, live, 3000);
  let soon = null;
  const off = window.brique.versions.onChanged((info) => { if (info?.projectId === pid) { clearTimeout(soon); soon = setTimeout(reload, 1500); } });
  return { el, dispose() { gone = true; stop(); off?.(); clearTimeout(soon); graph.destroy(); } };
}

// How much the project was worked on.
function activity(tasks) {
  const perDay = new Map();
  const perAgent = new Map();
  let tokens = 0;
  for (const t of tasks) {
    const d = new Date(t.at).toDateString();
    const who = t.agentId || t.agent || 'Autre';
    perDay.set(d, (perDay.get(d) || 0) + 1);
    perAgent.set(who, (perAgent.get(who) || 0) + 1);
    tokens += (t.usage?.input || 0) + (t.usage?.output || 0);
  }
  const days = Array.from({ length: 14 }, (_, i) => { const at = new Date(); at.setDate(at.getDate() + i - 13); return { at, n: perDay.get(at.toDateString()) || 0 }; });
  const max = Math.max(1, ...days.map((d) => d.n));
  return h('details', { class: 'brain-activity' }, h('summary', {}, 'Activité des 14 derniers jours'),
    h('div', { class: 'brain-bars' }, ...days.map((d) => h('span', { title: `${day(d.at)} : ${many(d.n, 'demande')}` }, h('i', { style: { height: `${(100 * d.n) / max}%` } })))),
    h('div', { class: 'row faint' }, h('small', {}, day(days[0].at)), h('span', { class: 'spacer' }), h('small', {}, 'Aujourd’hui')),
    ...[...perAgent].sort((a, b) => b[1] - a[1]).map(([id, n]) => h('p', {}, agentInfo(id).name || id, h('b', {}, many(n, 'demande')))),
    h('p', {}, 'Jours actifs', h('b', {}, num(perDay.size))),
    tokens ? h('p', {}, 'Tokens mesurés', h('b', {}, num(tokens))) : null);
}
