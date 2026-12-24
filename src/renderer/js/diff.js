// A Git patch as a list of files that open on their lines, added in green and removed in red.
import { h } from './ui.js';

const OPEN_LINES = 400; // a longer file starts closed

export function diffView(patch, { cut = false, closed = false } = {}) {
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
      h('pre', {}, body.length ? body.map((l) => h('span', { class: l.startsWith('+') ? 'plus' : l.startsWith('-') ? 'minus' : l.startsWith('@@') ? 'at' : null }, `${l}\n`)) : 'Fichier sans texte (image…).'));
  }));
  if (!files.length) box.append(h('p', { class: 'faint' }, 'Aucun changement.'));
  if (cut) box.append(h('p', { class: 'faint' }, 'La suite est trop longue pour être montrée.'));
  return box;
}
