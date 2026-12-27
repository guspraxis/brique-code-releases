// The shared plan (memoire-ia/plan.md) as steps, and what Brique writes in it for the AIs. A step is a « - [ ] » line;
// its end says who has it:
//   - [ ] Panier (en cours : Codex #2)     taken
//   - [ ] Panier (prête : Codex #2)        done in its copy, not in the project yet
//   - [x] Panier (Codex #2)                done and in the project
// Under it, what makes it precise: « - Fini quand : … », « - Fichiers : … », « - Attend : … » (rien, or the steps before it,
// between « ; »; without it, all the steps above) and « - IA : … ».
// Only these ends, the box, a note under the step and the section EXTRA are Brique's: the rest is never touched.
const fs = require('fs');

const EXTRA = '## Demandes en plus';
const STEP_MAX = 4000;
const EXTRA_KEPT = 10; // finished steps kept in that section
const STEP = /^(\s*[-*+]\s+\[)([ xX])(\]\s+)(.*?)\s*$/;
const NAME = '[^():]{1,40} #\\d+';
const MARK = new RegExp(`\\s*\\((?:(en cours|prête) : )?(${NAME})\\)$`);
const NOTE = new RegExp(`^\\s+Note \\(${NAME}\\) : `);

const flat = (v, n) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const key = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const DETAIL = /^\s+(?:[-*+]\s+)?(Fini quand|Fichiers?|Attend|IA)\s*:\s*(.*?)\s*$/i;

// [{ line, end, n, text, by, state: 'libre' | 'en-cours' | 'prete' | 'faite', fini, fichiers, attend, ia, note, plus, titre }]; n: its number in
// the plan, from 1; end: the line after what is under it; titre: the section it is in.
function parse(text) {
  const out = [];
  let titre = '';
  let step = null;
  let comment = false;
  String(text || '').split('\n').forEach((raw, line) => {
    if (comment || /^\s*<!--/.test(raw)) { comment = !raw.includes('-->'); return; }
    const m = STEP.exec(raw);
    if (!m || !m[4]) {
      const head = /^#{2,}\s+(.*?)\s*$/.exec(raw);
      if (head) titre = head[1];
      if (/^\S/.test(raw)) step = null;
      if (!step || !raw.trim()) return;
      step.end = line + 1;
      const d = DETAIL.exec(raw);
      if (d) step[{ fi: d[1].toLowerCase() === 'fini quand' ? 'fini' : 'fichiers', at: 'attend', ia: 'ia' }[d[1].slice(0, 2).toLowerCase()]] = d[2];
      else if (NOTE.test(raw)) step.note = raw.replace(NOTE, '').trim();
      else step.plus.push(raw.trim().replace(/^[-*+]\s+/, '').slice(0, 300));
      return;
    }
    const mark = MARK.exec(m[4]);
    const state = m[2] !== ' ' ? 'faite' : mark?.[1] === 'en cours' ? 'en-cours' : mark?.[1] ? 'prete' : 'libre';
    const known = mark && (mark[1] || state === 'faite');
    step = { line, end: line + 1, n: out.length + 1, text: known ? m[4].slice(0, mark.index) : m[4], by: known ? mark[2] : null, state, fini: '', fichiers: '', attend: '', ia: '', note: '', plus: [], titre };
    out.push(step);
  });
  return out;
}

// The step an AI means: its number, its text, or the start of it.
function find(steps, wanted) {
  const asked = String(wanted || '').trim();
  const num = /^(?:étape\s*)?(\d+)\s*(?:$|[.:)]\s*)(.*)$/i.exec(asked);
  const byNumber = num && steps[Number(num[1]) - 1];
  if (byNumber && (!num[2] || key(byNumber.text).startsWith(key(num[2])) || key(num[2]).startsWith(key(byNumber.text)))) return byNumber;
  const k = key(num?.[2] || asked);
  if (!k) return null;
  const same = steps.filter((s) => key(s.text) === k);
  if (same.length) return same.find((s) => s.state !== 'faite') || same[0];
  const near = steps.filter((s) => s.state !== 'faite' && key(s.text).length > 5 && k.length > 5 && (key(s.text).startsWith(`${k} `) || k.startsWith(`${key(s.text)} `)));
  return near.length === 1 ? near[0] : null;
}

// The steps that must be done before that one: the ones it names, none (« rien »), else all the ones above it.
function before(steps, step) {
  const above = steps.slice(0, steps.indexOf(step)).filter((s) => s.titre !== EXTRA.slice(3));
  if (key(step.attend) === 'rien') return [];
  const names = step.attend.split(';').map(key).filter(Boolean);
  const named = names.map((n) => above.find((s) => key(s.text) === n));
  return names.length && named.every(Boolean) ? named : above;
}

// A step again after the person reworded it: its text, else the only one that agent holds.
function again(steps, { text, by }) {
  const held = steps.filter((s) => s.by === by && s.state !== 'faite');
  return held.find((s) => key(s.text) === key(text)) || steps.find((s) => key(s.text) === key(text)) || (held.length === 1 ? held[0] : null);
}

function mark(text, step, state, by) {
  const lines = text.split('\n');
  const cr = lines[step.line].endsWith('\r') ? '\r' : '';
  const m = STEP.exec(lines[step.line]);
  const end = { libre: '', 'en-cours': ` (en cours : ${by})`, prete: ` (prête : ${by})`, faite: by ? ` (${by})` : '' }[state];
  lines[step.line] = `${m[1]}${state === 'faite' ? 'x' : ' '}${m[3]}${step.text}${end}${cr}`;
  return lines.join('\n');
}

function note(text, step, by, said) {
  const lines = text.split('\n');
  const indent = `${/^\s*/.exec(lines[step.line])[0]}  `;
  const line = `${indent}Note (${by}) : ${flat(said, 160)}`;
  const had = lines.findIndex((l, i) => i > step.line && i < step.end && NOTE.test(l));
  if (had > 0) lines[had] = line; else lines.splice(step.end, 0, line);
  return lines.join('\n');
}

function remove(text, step) {
  const lines = text.split('\n');
  lines.splice(step.line, step.end - step.line);
  return lines.join('\n');
}

// Work the person asked for that is no step of the plan: a line of its own section, the oldest finished ones leave.
function add(text, said, by) {
  let out = text;
  if (!out.split('\n').some((l) => l.trim() === EXTRA)) out = `${out.replace(/\s*$/, '')}\n\n${EXTRA}\n`;
  const bounds = () => {
    const lines = out.split('\n');
    const from = lines.findIndex((l) => l.trim() === EXTRA);
    const next = lines.findIndex((l, i) => i > from && /^#{1,2} /.test(l));
    return { lines, from, to: next < 0 ? lines.length : next };
  };
  for (;;) {
    const { from, to } = bounds();
    const done = parse(out).filter((s) => s.line > from && s.line < to && s.state === 'faite');
    if (done.length < EXTRA_KEPT) break;
    out = remove(out, done[0]);
  }
  const { lines, from, to } = bounds();
  let at = to;
  while (at > from + 1 && !lines[at - 1].trim()) at--;
  lines.splice(at, 0, ...(at === from + 1 ? [''] : []), `- [ ] ${flat(said, 110)} (en cours : ${by})`);
  if (at === lines.length - 1 || lines[lines.length - 1].trim()) lines.push('');
  return lines.join('\n');
}

// What the person does with one step in « Plan ». was: its text when the page showed it.
function change(text, { quoi, was = '', text: said = '', fini = '', fichiers = '', attend = '', ia = '', faite = false, vers = 0 } = {}) {
  const steps = parse(text);
  if (quoi === 'ajouter') {
    // Several lines: a step each.
    const wanted = String(said).split('\n').map((l) => flat(l.replace(/^\s*(?:[-*•]|\d+[.)])\s+(?:\[[ x]?\]\s*)?/i, ''), STEP_MAX)).filter(Boolean);
    if (!wanted.length) throw new Error('Écris l’étape.');
    if (wanted.length > 50) throw new Error('50 étapes à la fois au plus. Aucune étape ajoutée.');
    const known = new Set(steps.filter((s) => s.state !== 'faite').map((s) => key(s.text)));
    for (const w of wanted) { if (known.has(key(w))) throw new Error(`« ${w} » est déjà dans le plan.`); known.add(key(w)); }
    const block = wanted.flatMap((w) => [`- [ ] ${w}`, ...details({ fini, fichiers, attend, ia })]);
    const last = steps.filter((s) => s.titre !== EXTRA.slice(3)).pop();
    const lines = String(text || '').trimEnd().split('\n');
    if (last) lines.splice(last.end, 0, ...block);
    else {
      const extra = lines.findIndex((l) => l.trim() === EXTRA);
      const head = lines.some((l) => /^##\s+Étapes\s*$/.test(l)) ? [] : ['', '## Étapes'];
      const at = head.length ? (extra < 0 ? lines.length : extra) : lines.findIndex((l) => /^##\s+Étapes\s*$/.test(l)) + 1;
      lines.splice(at, 0, ...head, '', ...block, ...(extra >= 0 ? [''] : []));
    }
    return `${lines.join('\n').trimEnd()}\n`;
  }
  const step = steps.find((s) => s.text === was) || steps.find((s) => key(s.text) === key(was));
  if (!step) throw new Error('Cette étape a changé entre-temps : regarde de nouveau.');
  const lines = text.split('\n');
  if (quoi === 'cocher') return mark(text, step, faite ? 'faite' : 'libre', faite ? step.by : null);
  if (quoi === 'enlever') { lines.splice(step.line, step.end - step.line); return lines.join('\n'); }
  if (quoi === 'deplacer') {
    const near = steps.filter((s) => s.titre === step.titre);
    const other = near[near.indexOf(step) + (vers < 0 ? -1 : 1)];
    if (!other) return text;
    const [a, b] = step.line < other.line ? [step, other] : [other, step];
    return [...lines.slice(0, a.line), ...lines.slice(b.line, b.end), ...lines.slice(a.end, b.line), ...lines.slice(a.line, a.end), ...lines.slice(b.end)].join('\n');
  }
  if (quoi === 'modifier') {
    const clean = flat(said, STEP_MAX);
    if (!clean) throw new Error('Écris l’étape.');
    const indent = `${/^\s*/.exec(lines[step.line])[0]}  `;
    if (steps.some((s) => s !== step && s.state !== 'faite' && key(s.text) === key(clean))) throw new Error('Une autre étape porte déjà ce nom.');
    const rest = lines.slice(step.line + 1, step.end).filter((l) => !DETAIL.test(l));
    // The steps that wait for it keep waiting for it under its new name.
    for (const s of steps) {
      if (s === step || !s.attend.split(';').some((n) => key(n) === key(step.text))) continue;
      const at = lines.findIndex((l, i) => i > s.line && i < s.end && /^attend$/i.test(DETAIL.exec(l)?.[1] || ''));
      lines[at] = `${/^\s*/.exec(lines[at])[0]}- Attend : ${s.attend.split(';').map((n) => (key(n) === key(step.text) ? clean : n.trim())).join(' ; ')}`;
    }
    const head = mark(text, { ...step, text: clean }, step.state, step.by).split('\n')[step.line];
    lines.splice(step.line, step.end - step.line, head, ...details({ fini, fichiers, attend, ia }, indent), ...rest);
    return lines.join('\n');
  }
  throw new Error('Action inconnue.');
}
const details = ({ fini, fichiers, attend, ia }, indent = '  ') => [['Fini quand', fini], ['Fichiers', fichiers], ['Attend', attend], ['IA', ia]]
  .filter(([, v]) => flat(v, 1000)).map(([name, v]) => `${indent}- ${name} : ${flat(v, 1000)}`);

// Serialize Brique writers across processes. A crashed writer can leave a temporary file.
// Readers only see the old or the new plan, even when Windows temporarily blocks rename.
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
function edit(file, change) {
  const tmp = `${file}.edit.tmp`;
  for (let i = 0; i < 30; i++) {
    if (i) pause(10);
    let fd, published = false;
    try { fd = fs.openSync(tmp, 'wx'); } catch (err) {
      if (err.code === 'ENOENT') return false;
      if (!['EEXIST', 'EBUSY', 'EPERM', 'EACCES'].includes(err.code)) throw err;
      try {
        if (Date.now() - fs.statSync(tmp).mtimeMs > 60000) fs.unlinkSync(tmp);
      } catch { /* another writer finished */ }
      continue;
    }
    try {
      let before;
      try { before = fs.readFileSync(file, 'utf8'); } catch { return false; }
      const after = change(before);
      if (after == null || after === before) return false;
      fs.writeFileSync(fd, after);
      fs.closeSync(fd);
      fd = undefined;
      // An editor outside Brique may have changed the plan meanwhile.
      if (fs.readFileSync(file, 'utf8') !== before) continue;
      fs.renameSync(tmp, file);
      published = true;
      return true;
    } catch (err) {
      if (!['EBUSY', 'EPERM', 'EACCES'].includes(err.code)) throw err;
    } finally {
      if (fd !== undefined) fs.closeSync(fd);
      // A successful rename immediately frees the name for the next writer.
      if (!published) fs.rmSync(tmp, { force: true, maxRetries: 3 });
    }
  }
  return false;
}

const free = (steps, max = 4) => steps.filter((s) => s.state === 'libre').slice(0, max).map((s) => `${s.n}. ${flat(s.text, 70)}`);

// For plan-merge.js: a line as the person knows it (no end of Brique's), and that end alone.
function split(line) {
  const m = STEP.exec(line);
  const end = m && MARK.exec(m[4]);
  if (!m) return null;
  return { box: m[2], bare: `${m[1]}${m[2]}${m[3]}${end ? m[4].slice(0, end.index) : m[4]}`, end: end ? end[0].trim() : '' };
}
const ours = (line) => !line.trim() || line.trim() === EXTRA || NOTE.test(line) || Boolean(split(line)?.end);

module.exports = { parse, find, before, again, mark, note, add, remove, change, edit, free, split, ours, key, flat, EXTRA };
