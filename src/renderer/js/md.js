// An AI's answer, written in Markdown, as page elements. Built piece by piece, never as HTML text.
import { h, icon, toast } from './ui.js';

const INLINE = /(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)|\*\*([\s\S]+?)\*\*|__([^_]+?)__|~~([^~]+?)~~|(?<![\w*])\*([^\s*](?:[^*]*?[^\s*])?)\*(?![\w*])|(?<!\w)_([^\s_](?:[^_]*?[^\s_])?)_(?!\w)|\[([^\]]+)\]\(([^()\s]*(?:\([^()\s]*\)[^()\s]*)*)[^)]*\)|<?(https?:\/\/[^\s<>)\]]+[^\s<>)\].,;:!?'"»])>?/;

function link(label, url) {
  if (!/^https?:\/\//i.test(url)) return h('code', { title: url }, label);
  return h('a', { href: url, title: url, onclick: (e) => { e.preventDefault(); if (window.brique.web) window.open(url, '_blank', 'noopener'); else window.brique.openExternal(url); } }, label);
}

export function inline(text) {
  const out = [];
  let rest = String(text);
  while (rest) {
    const m = INLINE.exec(rest);
    if (!m) { out.push(rest); break; }
    if (m.index) out.push(rest.slice(0, m.index));
    if (m[1]) out.push(h('code', {}, m[2].trim()));
    else if (m[3] || m[4]) out.push(h('b', {}, inline(m[3] || m[4])));
    else if (m[5]) out.push(h('s', {}, inline(m[5])));
    else if (m[6] || m[7]) out.push(h('i', {}, inline(m[6] || m[7])));
    else if (m[8]) out.push(link(inline(m[8]), m[9]));
    else out.push(link(m[10], m[10]));
    rest = rest.slice(m.index + m[0].length);
  }
  return out;
}

export function codeBlock(text, lang = '') {
  return h('div', { class: 'md-code' },
    h('div', { class: 'md-code-head' }, h('span', {}, lang || 'texte'),
      h('button', { class: 'icon-btn', title: 'Copier', onclick: () => navigator.clipboard.writeText(text).then(() => toast('Copié.', 'ok', 1500), () => toast('Impossible de copier.', 'error')) }, icon('copy'))),
    h('pre', {}, text));
}

const ITEM = /^(\s*)([-*+•]|\d+[.)])\s+(.*)$/;
const cells = (line) => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));

// The lines of a list, sub-lists included. Returns the element and the line after it.
function listAt(rows, start) {
  const [, space, mark] = ITEM.exec(rows[start]);
  const depth = space.length;
  const numbered = /\d/.test(mark);
  const el = h(numbered ? 'ol' : 'ul', numbered && parseInt(mark, 10) !== 1 ? { start: parseInt(mark, 10) } : {});
  let i = start;
  let li = null;
  while (i < rows.length) {
    const m = ITEM.exec(rows[i]);
    if (m && m[1].length < depth) break;
    if (m && m[1].length >= depth + 2 && li) {
      const [sub, next] = listAt(rows, i);
      li.append(sub);
      i = next;
    } else if (m) {
      if (/\d/.test(m[2]) !== numbered) break;
      const box = /^\[([ xX])\]\s+(.*)$/.exec(m[3]);
      li = h('li', { class: box ? 'todo' : null }, box ? h('span', { class: `box${box[1] === ' ' ? '' : ' on'}` }) : null, inline(box ? box[2] : m[3]));
      el.append(li);
      i++;
    } else if (rows[i].trim() && /^\s{2,}/.test(rows[i]) && li && !/^\s*```/.test(rows[i])) {
      li.append(' ', ...inline(rows[i].trim()));
      i++;
    } else if (!rows[i].trim() && ITEM.test(rows[i + 1] || '') && ITEM.exec(rows[i + 1])[1].length >= depth) i++;
    else break;
  }
  return [el, i];
}

export function markdown(text) {
  const rows = String(text || '').replace(/\r/g, '').split('\n');
  const out = h('div', { class: 'md' });
  let i = 0;
  while (i < rows.length) {
    const row = rows[i];
    const fence = /^\s*(```+|~~~+)\s*([\w+#.-]*)/.exec(row);
    if (fence) {
      const code = [];
      for (i++; i < rows.length && !rows[i].trim().startsWith(fence[1]); i++) code.push(rows[i]);
      i++;
      out.append(codeBlock(code.join('\n'), fence[2]));
      continue;
    }
    const title = /^(#{1,6})\s+(.*?)\s*#*$/.exec(row);
    if (title) { out.append(h(`h${Math.min(6, title[1].length + 2)}`, {}, inline(title[2]))); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(row)) { out.append(h('hr')); i++; continue; }
    if (/^\s*>/.test(row)) {
      const said = [];
      for (; i < rows.length && /^\s*>/.test(rows[i]); i++) said.push(rows[i].replace(/^\s*>\s?/, ''));
      out.append(h('blockquote', {}, ...markdown(said.join('\n')).childNodes));
      continue;
    }
    if (row.includes('|') && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(rows[i + 1] || '') && rows[i + 1].includes('-')) {
      const table = h('table', {}, h('thead', {}, h('tr', {}, cells(row).map((c) => h('th', {}, inline(c))))));
      const body = h('tbody');
      for (i += 2; i < rows.length && rows[i].includes('|'); i++) body.append(h('tr', {}, cells(rows[i]).map((c) => h('td', {}, inline(c)))));
      table.append(body);
      out.append(h('div', { class: 'md-table' }, table));
      continue;
    }
    if (ITEM.test(row)) {
      const [el, next] = listAt(rows, i);
      out.append(el);
      i = next;
      continue;
    }
    if (!row.trim()) { i++; continue; }
    const para = [];
    for (; i < rows.length && rows[i].trim() && !/^\s*(```|~~~|#{1,6}\s|>)/.test(rows[i]) && !(para.length && ITEM.test(rows[i])); i++) para.push(rows[i].trim());
    if (!para.length) { para.push(row.trim()); i++; }
    const p = h('p');
    para.forEach((line, n) => { if (n) p.append(h('br')); p.append(...inline(line)); });
    out.append(p);
  }
  return out;
}
