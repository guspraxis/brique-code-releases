// In the request box: « @ » picks a file of the project, ↑ brings back what was asked before.
import { h } from './ui.js';

const SHOWN = 8;

// The best first: the name starts like that, the name holds it, then the folders.
export function bestFiles(files, typed, max = SHOWN) {
  const wanted = typed.toLowerCase();
  const rank = (path) => {
    const p = path.toLowerCase();
    const name = p.slice(p.lastIndexOf('/') + 1);
    return name.startsWith(wanted) ? 0 : name.includes(wanted) ? 1 : p.includes(wanted) ? 2 : 3;
  };
  return files.map((f) => [rank(f), f]).filter(([r]) => r < 3).sort((a, b) => a[0] - b[0] || a[1].length - b[1].length).slice(0, max).map(([, f]) => f);
}

export function filePicker(input, projectId) {
  const el = h('div', { class: 'file-pick', role: 'listbox', hidden: true });
  let files = null; // read again each time the list opens
  let found = [];
  let on = 0;
  const typed = () => /(?:^|\s)@([^\s@]*)$/.exec(input.value.slice(0, input.selectionStart))?.[1];
  const close = () => { el.hidden = true; files = null; };

  function draw() {
    el.replaceChildren(...found.map((f, i) => {
      const cut = f.lastIndexOf('/') + 1;
      return h('button', { role: 'option', 'aria-selected': String(i === on), class: i === on ? 'on' : '', onmousedown: (e) => { e.preventDefault(); pick(f); } }, h('b', {}, f.slice(cut)), h('small', {}, f.slice(0, cut)));
    }));
    el.hidden = !found.length;
  }
  async function look() {
    if (window.brique.web || typed() === undefined) { close(); return; }
    files ||= window.brique.files.names(projectId).catch(() => []);
    const all = await files;
    const now = typed();
    if (now === undefined) { close(); return; }
    found = bestFiles(all, now);
    on = 0;
    draw();
  }
  function pick(file) {
    const at = input.selectionStart;
    const start = at - typed().length - 1;
    input.setRangeText(`${/\s/.test(file) ? `"${file}"` : file} `, start, at, 'end');
    close();
    input.dispatchEvent(new Event('input'));
  }
  // True: this key was for the list.
  function key(e) {
    if (el.hidden) return false;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { on = (on + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length; draw(); }
    else if (e.key === 'Enter' || e.key === 'Tab') pick(found[on]);
    else if (e.key === 'Escape') close();
    else return false;
    e.preventDefault();
    return true;
  }
  input.addEventListener('input', look);
  input.addEventListener('click', look);
  input.addEventListener('blur', close);
  return { el, key };
}

// requests(): what was asked, the last one at the end.
export function recall(input, requests, onChange) {
  let back = 0;
  let shown = null;
  return (e) => {
    if (!['ArrowUp', 'ArrowDown'].includes(e.key) || e.shiftKey || (input.value && input.value !== shown)) return false;
    if (!input.value) back = 0;
    const all = requests().filter((x, i, list) => x !== list[i + 1]);
    const next = back + (e.key === 'ArrowUp' ? 1 : -1);
    if (next < 0 || next > all.length || (!next && !back)) return false;
    back = next;
    shown = back ? all[all.length - back] : '';
    input.value = shown;
    onChange();
    e.preventDefault();
    return true;
  };
}
