// « Fichiers »: look at the project's files, search in them, change them (main: fichiers.js).
import { h, icon, clear, toast } from './ui.js';
import { state, update } from './store.js';
import { askAgent } from './agents.js';

const opened = new Map(); // project id -> { file, folders }

// From another tab: this file, open there.
let here = null; // the page shown now
export function openInFiles(path, line = null) {
  if (here?.pid === state.project.id) { here.open(path, line); return; }
  const pid = state.project.id;
  opened.set(pid, { folders: new Set(), ...opened.get(pid), file: path, line });
  update({ tab: 'files' });
}

export function renderFiles(root) {
  const api = window.brique.files;
  const pid = state.project.id;
  const memory = opened.get(pid) || { file: null, folders: new Set() };
  opened.set(pid, memory);
  let doc = null; // { path, text, at }

  const tree = h('div', { class: 'file-tree' });
  const search = h('input', { class: 'input file-search', placeholder: 'Chercher dans le projet' });
  const title = h('b', { class: 'file-name' });
  const save = h('button', { class: 'btn primary small file-save', onclick: () => store() }, icon('check'), 'Enregistrer');
  const ask = h('button', { class: 'btn small', onclick: () => question() }, icon('chat'), 'Demander à une IA');
  const lines = h('pre', { class: 'file-lines', 'aria-hidden': 'true' });
  const text = h('textarea', { class: 'file-text', spellcheck: 'false', wrap: 'off' });
  const why = h('div', { class: 'empty-state' }, 'Choisis un fichier à gauche.');
  const editor = h('div', { class: 'file-editor' }, lines, text);

  const dirty = () => Boolean(doc && text.value !== doc.text);
  function draw() {
    title.textContent = doc ? `${doc.path}${dirty() ? ' •' : ''}` : '';
    for (const b of [save, ask]) b.style.display = doc ? '' : 'none';
    save.disabled = !dirty();
    editor.style.display = doc ? '' : 'none';
    why.style.display = doc ? 'none' : '';
  }
  function number() {
    const n = text.value.split('\n').length;
    if (lines.dataset.n === String(n)) return;
    lines.dataset.n = String(n);
    lines.textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n');
  }
  text.addEventListener('input', () => { number(); draw(); });
  text.addEventListener('scroll', () => { lines.scrollTop = text.scrollTop; });
  text.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); store(); }
    if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); document.execCommand('insertText', false, '  '); }
  });

  async function store() {
    if (!dirty()) return;
    const { path } = doc;
    const now = text.value;
    try {
      const { at } = await api.write(pid, path, doc.crlf ? now.replace(/\n/g, '\r\n') : now, doc.at);
      if (doc?.path === path) Object.assign(doc, { text: now, at });
      draw();
      toast('Enregistré.', 'ok');
    } catch (err) { toast(err.message, 'error', 9000); }
  }

  async function open(path, line = 0) {
    if (dirty() && doc.path !== path && !confirm(`Tes changements dans ${doc.path} ne sont pas enregistrés. Les perdre ?`)) return;
    try {
      const r = await api.read(pid, path);
      memory.file = path;
      doc = r.text === null ? null : { path, text: r.text.replace(/\r\n/g, '\n'), at: r.at, crlf: r.text.includes('\r\n') };
      why.textContent = r.why || '';
      // What was being typed before going to another tab.
      const { draft } = memory;
      memory.draft = null;
      if (doc && draft?.path === path) Object.assign(doc, { at: draft.at });
      text.value = doc && draft?.path === path ? draft.text : doc?.text || '';
      number();
      draw();
      for (const el of tree.querySelectorAll('.on')) el.classList.remove('on');
      tree.querySelector(`[data-path="${CSS.escape(path)}"]`)?.classList.add('on');
      if (doc && line) {
        const start = text.value.split('\n').slice(0, line - 1).join('\n').length + (line > 1 ? 1 : 0);
        text.focus();
        text.setSelectionRange(start, start + (text.value.split('\n')[line - 1] || '').length);
        text.scrollTop = Math.max(0, (line - 8) * 18);
      } else text.scrollTop = 0;
    } catch (err) { toast(err.message, 'error'); }
  }

  async function question() {
    const from = text.value.slice(0, text.selectionStart).split('\n').length;
    const to = text.value.slice(0, text.selectionEnd).split('\n').length;
    const chosen = text.selectionStart !== text.selectionEnd;
    const box = h('input', { class: 'input file-ask', placeholder: chosen ? `Que faire des lignes ${from} à ${to} ? (Entrée)` : 'Que faire dans ce fichier ? (Entrée)' });
    box.addEventListener('keydown', async (e) => {
      if (e.key === 'Escape') box.remove();
      if (e.key !== 'Enter' || !box.value.trim()) return;
      const about = `Dans ${doc.path}${chosen ? ` (lignes ${from} à ${to})` : ''} : ${box.value.trim()}`;
      box.remove();
      if (await askAgent(about)) update({ tab: 'swarm' });
    });
    root.querySelector('.file-ask')?.remove();
    editor.before(box);
    box.focus();
  }

  // What Brique writes for the AIs, apart from the project's own files.
  const FOR_AIS = /^(\.agents|\.claude|\.codex|\.gemini|\.ignore|equipe|memoire-ia|AGENTS\.md|CLAUDE\.md|GEMINI\.md|opencode\.json)$/;
  let allShown = FOR_AIS.test(String(memory.file || '').split('/')[0]);

  async function folder(path, into, depth) {
    let list;
    try { list = await api.list(pid, path); } catch (err) { toast(err.message, 'error'); return; }
    const apart = path || allShown ? [] : list.filter((e) => FOR_AIS.test(e.name));
    into.replaceChildren(...list.filter((e) => !apart.includes(e)).map((e) => {
      const inside = h('div', {});
      const row = h('button', { class: `file-row${e.path === memory.file ? ' on' : ''}`, 'data-path': e.path, style: { paddingLeft: `${8 + depth * 14}px` },
        onclick: () => {
          if (!e.folder) { open(e.path); return; }
          if (memory.folders.delete(e.path)) inside.replaceChildren(); else { memory.folders.add(e.path); folder(e.path, inside, depth + 1); }
          row.classList.toggle('open', memory.folders.has(e.path));
        } }, h('span', { class: 'file-mark' }, e.folder ? '›' : ''), e.name);
      if (e.folder && memory.folders.has(e.path)) { row.classList.add('open'); folder(e.path, inside, depth + 1); }
      return h('div', {}, row, inside);
    }), apart.length ? h('button', { class: 'file-row file-ais', onclick: () => { allShown = true; folder('', tree, 0); } }, h('span', { class: 'file-mark' }, '›'), 'Fichiers des IA') : '');
  }

  let timer = null;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const words = search.value.trim();
      if (words.length < 2) { folder('', tree, 0); return; }
      try {
        const found = await api.search(pid, words);
        if (search.value.trim() !== words) return;
        tree.replaceChildren(...(found.length ? found.map((f) => h('button', { class: 'file-row found', title: f.path, onclick: () => open(f.path, f.line) },
          h('span', {}, f.line ? `${f.path}:${f.line}` : f.path), f.text ? h('small', {}, f.text) : null)) : [h('p', { class: 'faint' }, 'Rien trouvé.')]));
      } catch (err) { toast(err.message, 'error'); }
    }, 250);
  });

  clear(root).append(h('div', { class: 'files' },
    h('aside', {}, search, tree),
    h('section', {}, h('div', { class: 'row file-head' }, title, h('span', { class: 'spacer' }), ask, save), why, editor)));
  draw();
  folder('', tree, 0);
  here = { pid, open };
  if (memory.file) open(memory.file, memory.line);
  memory.line = null;
  // The project changed (an AI's work came in): the list, and the open file when nothing was typed in it.
  const off = window.brique.versions.onChanged((info) => {
    if (info?.projectId !== pid) return;
    if (!search.value) folder('', tree, 0);
    if (doc && !dirty()) open(doc.path);
  });
  return () => { here = null; if (dirty()) memory.draft = { path: doc.path, text: text.value, at: doc.at }; off?.(); clearTimeout(timer); };
}
