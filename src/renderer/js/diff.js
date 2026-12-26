// A Git patch as a list of files that open on their lines, added in green and removed in red. A click on a line writes a
// remark; all the remarks go to the AI in one request.
import { h, icon } from './ui.js';
import { state, agentInfo } from './store.js';

const OPEN_LINES = 400; // a longer file starts closed

const written = new Map(); // patch -> its remarks not sent yet, kept when it is closed and opened again

// Each line with its number in the file: the new one, or the old one for a removed line.
export function numbered(body) {
  let [old, now] = [0, 0];
  return body.map((text) => {
    const at = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(text);
    if (at) { [old, now] = [Number(at[1]), Number(at[2])]; return { text }; }
    if (text.startsWith('-')) return { text, line: old++ };
    if (text.startsWith('+')) return { text, line: now++ };
    if (text.startsWith('\\')) return { text };
    old++;
    return { text, line: now++ };
  });
}

export function remarksText(notes) {
  return `Mes remarques sur les changements, à corriger :\n${notes.map((n) => `\n${n.file}, ligne ${n.line}${n.text.startsWith('-') ? ' (supprimée)' : ''} : ${n.text.slice(1).trim().slice(0, 200)}\n→ ${n.said.trim()}`).join('\n')}`;
}

// to: the agent the remarks go to (its id, or null for the one in front). Without it, the lines are only read.
export function diffView(patch, { cut = false, closed = false, to = null } = {}) {
  if (to && !written.has(patch)) written.set(patch, new Map());
  const notes = to ? written.get(patch) : null; // « file:index » -> { file, line, text, said, open }
  const bar = h('div', { class: 'diff-bar', hidden: true });
  const ready = () => [...notes.values()].filter((n) => n.said.trim());
  const drawBar = () => {
    const n = ready().length;
    bar.hidden = !n;
    if (!n) return;
    const s = state.sessions.get(to());
    const go = h('button', { class: 'btn small primary diff-send', onclick: send }, icon('send'), `Envoyer à ${s ? agentInfo(s.meta.agentId).name : 'l’IA'}`);
    bar.replaceChildren(h('b', {}, `${n} remarque${n > 1 ? 's' : ''}`), h('span', { class: 'spacer' }), go);
  };
  async function send(e) {
    e.currentTarget.disabled = true;
    const { askAgent } = await import('./agents.js');
    if (await askAgent(remarksText(ready()), { sessionId: to(), stay: true })) {
      notes.clear();
      box.querySelectorAll('.diff-note').forEach((x) => x.remove());
    }
    drawBar();
  }
  // The remark under its line: being written, or done (a click opens it again).
  function note(row, key) {
    const n = notes.get(key);
    if (row.nextSibling?.className === 'diff-note') row.nextSibling.remove();
    if (!n) return;
    const el = h('div', { class: 'diff-note' });
    if (n.open) {
      const close = (keep) => { if (keep && n.said.trim()) n.open = false; else notes.delete(key); note(row, key); drawBar(); };
      const input = h('textarea', { rows: 2, placeholder: 'Ce qui ne va pas sur cette ligne', value: n.said, oninput: () => { n.said = input.value; drawBar(); }, onkeydown: (e) => {
        if (e.key === 'Escape') { e.preventDefault(); close(true); }
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); close(true); }
      } });
      el.append(input, h('div', { class: 'row' }, h('button', { class: 'btn small', onclick: () => close(true) }, 'Ajouter'), h('button', { class: 'btn small subtle', onclick: () => close(false) }, 'Supprimer')));
      setTimeout(() => input.focus(), 0);
    } else el.append(h('button', { class: 'diff-said', title: 'Modifier', onclick: () => { n.open = true; note(row, key); } }, n.said));
    row.after(el);
  }
  function lineRow(l, file, i) {
    const cls = l.text.startsWith('+') ? 'plus' : l.text.startsWith('-') ? 'minus' : l.text.startsWith('@@') ? 'at' : null;
    if (!notes || !l.line) return h('span', { class: cls }, `${l.text}\n`);
    const key = `${file}:${i}`;
    const row = h('span', { class: `can ${cls || ''}`, title: 'Écrire une remarque', onclick: () => {
      if (String(window.getSelection())) return; // text being copied
      if (!notes.has(key)) notes.set(key, { file, line: l.line, text: l.text, said: '' });
      notes.get(key).open = true;
      note(row, key);
    } }, `${l.text}\n`);
    if (notes.has(key)) queueMicrotask(() => note(row, key));
    return row;
  }
  const files = String(patch || '').split(/^(?=diff --git )/m).filter((p) => p.trim());
  const box = h('div', { class: 'diff' }, files.map((text) => {
    const lines = text.replace(/\n$/, '').split('\n');
    const at = lines.findIndex((l) => l.startsWith('@@'));
    const body = at < 0 ? [] : lines.slice(at);
    const path = (re) => lines.slice(0, at < 0 ? undefined : at).map((l) => re.exec(l)?.[1]).find((x) => x && x !== '/dev/null');
    const name = path(/^\+\+\+ (?:b\/)?(.+?)\t?$/) || path(/^--- (?:a\/)?(.+?)\t?$/) || / b\/(.+)$/.exec(lines[0])?.[1] || lines[0];
    const gone = lines.some((l) => l.startsWith('deleted file'));
    const count = (sign) => body.filter((l) => l.startsWith(sign)).length;
    return h('details', { class: 'diff-file', open: !closed && body.length <= OPEN_LINES },
      h('summary', {}, h('b', {}, name), gone ? h('span', { class: 'badge bad' }, 'supprimé') : lines.some((l) => l.startsWith('new file')) ? h('span', { class: 'badge ok' }, 'nouveau') : null,
        h('span', { class: 'plus' }, `+${count('+')}`), h('span', { class: 'minus' }, `−${count('-')}`)),
      h('pre', {}, body.length ? numbered(body).map((l, i) => lineRow(l, name, i)) : 'Fichier sans texte (image…).'));
  }));
  if (!files.length) box.append(h('p', { class: 'faint' }, 'Aucun changement.'));
  if (cut) box.append(h('p', { class: 'faint' }, 'La suite est trop longue pour être montrée.'));
  if (to) { box.append(bar); drawBar(); }
  return box;
}
