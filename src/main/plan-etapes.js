// The shared plan (memoire-ia/plan.md) as steps, and what Brique writes in it for the AIs. A step is a « - [ ] » line;
// its end says who has it:
//   - [ ] Panier (en cours : Codex #2)     taken
//   - [ ] Panier (prête : Codex #2)        done in its copy, not in the project yet
//   - [x] Panier (Codex #2)                done and in the project
// Only these ends, the box, a note under the step and the section EXTRA are Brique's: the rest is never touched.
const fs = require('fs');

const EXTRA = '## Demandes en plus';
const EXTRA_KEPT = 10; // finished steps kept in that section
const STEP = /^(\s*[-*+]\s+\[)([ xX])(\]\s+)(.*?)\s*$/;
const NAME = '[^():]{1,40} #\\d+';
const MARK = new RegExp(`\\s*\\((?:(en cours|prête) : )?(${NAME})\\)$`);
const NOTE = new RegExp(`^\\s+Note \\(${NAME}\\) : `);

const flat = (v, n) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const key = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// [{ line, n, text, by, state: 'libre' | 'en-cours' | 'prete' | 'faite' }]; n: its number in the plan, from 1.
function parse(text) {
  const out = [];
  String(text || '').split('\n').forEach((raw, line) => {
    const m = STEP.exec(raw);
    if (!m || !m[4]) return;
    const mark = MARK.exec(m[4]);
    const state = m[2] !== ' ' ? 'faite' : mark?.[1] === 'en cours' ? 'en-cours' : mark?.[1] ? 'prete' : 'libre';
    const known = mark && (mark[1] || state === 'faite');
    out.push({ line, n: out.length + 1, text: known ? m[4].slice(0, mark.index) : m[4], by: known ? mark[2] : null, state });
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
  lines.splice(step.line + 1, NOTE.test(lines[step.line + 1] || '') ? 1 : 0, line);
  return lines.join('\n');
}

function remove(text, step) {
  const lines = text.split('\n');
  lines.splice(step.line, NOTE.test(lines[step.line + 1] || '') ? 2 : 1);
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

module.exports = { parse, find, again, mark, note, add, remove, edit, free, split, ours, key, flat, EXTRA };
