// The plan (plan.md) is written by the person in « Le projet » and by the agents (they tick the steps they built). A save
// from the window starts from the version the window read (base): the agent's changes since then and what the person
// typed both go in, as long as they touch different lines. Only lines both changed are a real conflict: then the
// person chooses (game-view.js), nothing is merged by guess. What Brique itself writes for the AIs (who has a step, the
// extra requests: plan-etapes.js) is never a conflict: it goes on the person's line.
const { split, ours } = require('./plan-etapes');

// Above this (lines of the base × lines of a version, once the common start and end are set aside), the two texts are
// too far apart to compare line by line: it counts as a conflict.
const MAX_CELLS = 4e6;

const lines = (text) => String(text ?? '').replace(/\r\n?/g, '\n').split('\n');

// The changes from a to b as hunks of a: a.slice(start, end) becomes `lines`. Longest common run of whole lines.
// null: too big to compare.
function hunks(a, b) {
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  const A = a.slice(pre, a.length - suf);
  const B = b.slice(pre, b.length - suf);
  const n = A.length;
  const m = B.length;
  if (!n && !m) return [];
  if (n * m > MAX_CELLS) return null;
  // common[i][j]: how many lines A[i..] and B[j..] have in common, in order.
  const common = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) common[i][j] = A[i] === B[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1]);
  }
  const out = [];
  let i = 0;
  let j = 0;
  let open = null;
  // A block of lines replaced by as many lines is each line changed in place (two steps ticked one under the other
  // are two changes): the person's answer to a conflict then never drops the agent's line next to it.
  const close = () => {
    if (!open) return;
    if (i - open.i === j - open.j) {
      for (let k = 0; k < i - open.i; k++) {
        if (A[open.i + k] !== B[open.j + k]) out.push({ start: pre + open.i + k, end: pre + open.i + k + 1, lines: [B[open.j + k]] });
      }
    } else {
      out.push({ start: pre + open.i, end: pre + i, lines: B.slice(open.j, j) });
    }
    open = null;
  };
  while (i < n || j < m) {
    if (i < n && j < m && A[i] === B[j]) { close(); i++; j++; continue; }
    if (!open) open = { i, j };
    if (j < m && (i >= n || common[i][j + 1] >= common[i + 1][j])) j++; else i++;
  }
  close();
  return out;
}

// Two changes of the same lines of the base, or two additions at the same place: only the person can choose.
function clash(x, y) {
  if (x.start === x.end && y.start === y.end) return x.start === y.start;
  return x.start < y.end && y.start < x.end;
}

const sameHunk = (x, y) => x.start === y.start && x.end === y.end && x.lines.join('\n') === y.lines.join('\n');

// Brique's marks of `agent` set apart from what the person changed at the same place.
function withMarks(b, own, agent) {
  const left = [];
  const one = (x) => x.end === x.start + 1 && x.lines.length === 1;
  for (const y of agent) {
    const x = own.find((o) => clash(o, y));
    const [was, now, typed] = x && one(x) && one(y) ? [b[y.start], y.lines[0], x.lines[0]].map(split) : [];
    if (was && now && typed && was.bare === now.bare) x.lines = [`${typed.bare}${now.end ? ` ${now.end}` : ''}`];
    else if (x && x.start === x.end && y.start === y.end && y.lines.every(ours)) x.lines = [...x.lines, ...y.lines];
    else left.push(y);
  }
  return left;
}

// mine: the person's text, theirs: plan.md now, both made from base. Returns the plan with both, or null when they
// changed the same lines. prefer ('mine' | 'theirs'): the person chose whose lines win where both changed the same
// ones; every other change of both still goes in. Line ends come back as "\n" (the window's text box has no other).
function mergePlan(base, mine, theirs, { prefer = null } = {}) {
  const b = lines(base);
  const m = lines(mine);
  const t = lines(theirs);
  const [bt, mt, tt] = [b, m, t].map((x) => x.join('\n'));
  if (tt === bt || mt === tt) return mt;
  if (mt === bt) return tt;
  let own = hunks(b, m);
  let agent = hunks(b, t);
  if (!own || !agent) return prefer === 'mine' ? mt : prefer === 'theirs' ? tt : null;
  // The same change on both sides goes in once.
  agent = agent.filter((y) => !own.some((x) => sameHunk(x, y)));
  agent = withMarks(b, own, agent);
  if (prefer === 'mine') agent = agent.filter((y) => !own.some((x) => clash(x, y)));
  else if (prefer === 'theirs') own = own.filter((x) => !agent.some((y) => clash(x, y)));
  else if (agent.some((y) => own.some((x) => clash(x, y)))) return null;
  // In the base's order; lines added just before a changed line come first.
  const all = [...own, ...agent].sort((x, y) => x.start - y.start || (x.end - x.start) - (y.end - y.start));
  const out = [];
  let at = 0;
  for (const x of all) {
    out.push(...b.slice(at, x.start), ...x.lines);
    at = x.end;
  }
  out.push(...b.slice(at));
  return out.join('\n');
}

module.exports = { mergePlan };
