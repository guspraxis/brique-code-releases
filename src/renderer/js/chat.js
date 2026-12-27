// « Conversation »: what the person asked, what the AI does, its answers, and the files it changed after each request.
import { h, icon, clear, toast, timeAgo, modal } from './ui.js';
import { state, agentInfo } from './store.js';
import { markdown, codeBlock } from './md.js';
import { diffView } from './diff.js';
import { hasTrustPrompt, answerTrust } from './xterms.js';
import { pendingCount, queueOf, goBack, resumeAgents, restartAgent, askAgent } from './agents.js';
import { preuve, TESTER, REPARER } from './preuve.js';
import { undoLast, CHANGE } from './pane-menu.js';
import { pictureOf, shot } from './regard.js';

// The AIs whose conversation Brique can read (main ipc/fil.js); the others keep their terminal.
const FILES = ['claude', 'codex']; // their program keeps the conversation in a file
export const readable = (session) => FILES.includes(session?.meta.agentId) || Boolean(session?.meta.canal);

const known = new Map(); // terminal id -> what this page has of its conversation
const POLL_MS = window.brique.web ? 1500 : 600;
const SHOWN = 30; // requests shown at first

function talk(id) {
  if (!known.has(id)) known.set(id, { file: null, v: 0, items: new Map(), waiting: [], open: new Set(), shown: SHOWN, question: null });
  return known.get(id);
}

// What the person asked in this conversation, the last one at the end.
export function requestsOf(id) {
  const t = known.get(id);
  return t ? [...[...t.items.values()].filter((x) => x.k === 'toi' && !x.brique), ...t.waiting].map((x) => x.text) : [];
}

// What came since the last reading.
function keep(t, got) {
  if (got.file !== t.file) t.items = new Map();
  for (const k of ['file', 'v', 'cut', 'openedIn', 'asking', 'perdue', 'quiet', 'question']) t[k] = got[k];
  for (const x of got.items) {
    t.items.set(x.i, x);
    if (x.k === 'toi') t.waiting = t.waiting.filter((w) => x.at < w.at - 60000 || flat(w.text) !== flat(x.text));
  }
}

// What an agent is doing, for its card on the project's page.
export async function glance(session) {
  const { id } = session;
  const t = talk(id);
  if (readable(session)) {
    const got = await window.brique.fil.read(id, { file: t.file, v: t.v }).catch(() => null);
    if (got?.lisible) keep(t, got);
  }
  const items = [...t.items.values()];
  const from = items.findLastIndex((x) => x.k === 'toi' && !x.brique);
  const mine = items.slice(from + 1);
  const last = mine.findLast((x) => ['texte', 'erreur'].includes(x.k) || (x.k === 'action' && x.kind !== 'plan'));
  const line = last?.k === 'action' ? lineOf([last]) : null;
  const pic = items.findLast((x) => pictureOf(id, x));
  const waiting = t.waiting.at(-1);
  return {
    asked: waiting?.text || items[from]?.text || '', since: waiting?.at || items[from]?.at || 0, at: items.at(-1)?.at || 0,
    icon: line?.icon || 'chat', now: line ? line.text : last ? last.text.split('\n').find((l) => l.trim())?.replace(/[*_`#>|]/g, '').trim() || '' : '',
    question: t.question?.text || t.question?.title || '',
    subs: mine.filter((x) => x.kind === 'aide').map((x) => ({ name: x.what || 'Sous-agent', done: x.ok !== null })),
    picture: pic ? pictureOf(id, pic) : null,
  };
}

// A request that just left: shown at once, until the conversation itself has it.
export function noteSent(id, text) {
  talk(id).waiting.push({ text, at: Date.now() });
}

const flat = (text) => text.replace(/\s+/g, '').slice(0, 80);
const count = (n, one, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;
const clock = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')}`; };
const hour = (at) => (at ? new Date(at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '');

const DOES = {
  lire: ['search', 'A lu', 'Lit'], chercher: ['search', 'A cherché', 'Cherche'], modifier: ['plan', 'A modifié', 'Modifie'], lancer: ['play', 'A lancé', 'Lance'],
  web: ['external', 'A regardé sur Internet', 'Regarde sur Internet'], aide: ['swarm', 'A confié à une aide', 'Confie à une aide'], github: ['send', 'GitHub', 'GitHub'],
  apercu: ['monitor', 'A testé', 'Teste'], memoire: ['book', 'Mémoire du projet', 'Mémoire du projet'], question: ['help', 'T’a demandé', 'Te demande'], outil: ['bolt', 'A utilisé', 'Utilise'],
};

// Consecutive readings on one line, and consecutive changes of one file.
function grouped(actions) {
  const out = [];
  for (const a of actions) {
    const last = out[out.length - 1];
    const quiet = (x) => ['lire', 'chercher'].includes(x.kind) && x.ok !== false;
    if (last && ((quiet(last[0]) && quiet(a)) || (a.kind === 'modifier' && last[0].kind === 'modifier' && last[0].what === a.what && a.ok !== false && last[0].ok !== false))) last.push(a);
    else out.push([a]);
  }
  return out;
}

function lineOf(list) {
  const [a] = list;
  const running = list.some((x) => x.ok === null);
  const failed = list.some((x) => x.ok === false);
  const [name, did, does] = DOES[a.kind] || DOES.outil;
  const refused = list.some((x) => x.refused);
  let text = [`${running ? does : refused ? 'Refusé :' : did} `, h('b', {}, a.what || (a.kind === 'apercu' ? 'le site ou l’appli' : ''))];
  const side = [];
  if (list.length > 1 && a.kind !== 'modifier') {
    const read = list.filter((x) => x.kind === 'lire').length;
    const looked = list.length - read;
    text = [[read && `A lu ${count(new Set(list.filter((x) => x.kind === 'lire').map((x) => x.what)).size, 'fichier')}`, looked && `${read ? 'a' : 'A'} fait ${count(looked, 'recherche')}`].filter(Boolean).join(', ')];
  }
  if (a.kind === 'modifier') side.push(h('span', { class: 'plus' }, `+${list.reduce((n, x) => n + (x.plus || 0), 0)}`), h('span', { class: 'minus' }, `−${list.reduce((n, x) => n + (x.minus || 0), 0)}`));
  if (a.tests) side.push(h('span', { class: a.tests.ko ? 'minus' : 'plus' }, a.tests.ko ? `${count(a.tests.ko, 'test raté', 'tests ratés')}` : `${count(a.tests.ok, 'test réussi', 'tests réussis')}`));
  else if (failed && !refused) side.push(h('span', { class: 'minus' }, a.kind === 'lancer' ? 'erreur' : 'refusé ou raté'));
  const slow = Math.max(0, ...list.map((x) => x.ms || 0));
  if (slow >= 3000) side.push(h('span', { class: 'faint' }, clock(slow)));
  return { icon: refused ? 'x' : name, text, side, running, failed };
}

const colored = (rows) => h('pre', { class: 'chat-lines' }, rows.map((l) => h('span', { class: l[0] === '+' ? 'plus' : l[0] === '-' ? 'minus' : null }, `${l}\n`)));

function detailOf(list) {
  const box = h('div', { class: 'act-detail' });
  if (list.length > 1 && list[0].kind !== 'modifier') {
    box.append(h('ul', {}, list.map((x) => h('li', {}, x.kind === 'lire' ? x.what : `Recherche : ${x.what}`))));
    return box;
  }
  for (const a of list) {
    if (a.lines?.length) box.append(colored(a.lines));
    if (a.detail && a.kind !== 'question') box.append(codeBlock(a.detail, a.kind === 'lancer' ? 'commande' : 'demande'));
    if (a.detail && a.kind === 'question') box.append(markdown(a.detail));
    if (a.out) box.append(codeBlock(a.out, 'résultat'));
  }
  return box;
}

function actionLine(list, open) {
  const key = list[0].i;
  const line = lineOf(list);
  const has = list.length > 1 || list[0].lines?.length || list[0].detail || list[0].out;
  const head = [h('span', { class: `act-icon${line.failed ? ' bad' : ''}` }, line.running ? h('span', { class: 'spinner' }) : icon(line.icon)), h('span', { class: 'act-text' }, line.text), ...line.side];
  if (!has) return h('div', { class: 'act' }, h('div', { class: 'act-line' }, head));
  const el = h('details', { class: 'act', open: open.has(key) || (list[0].kind === 'github' && Boolean(list[0].out)) }, h('summary', { class: 'act-line' }, head));
  const fill = () => { if (el.open && el.children.length === 1) el.append(detailOf(list)); };
  el.addEventListener('toggle', () => { if (el.open) open.add(key); else open.delete(key); fill(); });
  fill();
  return el;
}

function planOf(a) {
  if (!a.steps?.length) return a.what ? h('div', { class: 'act' }, h('div', { class: 'act-line' }, h('span', { class: 'act-icon' }, icon('plan')), h('span', { class: 'act-text' }, 'Étape prévue : ', h('b', {}, a.what)))) : null;
  return h('ul', { class: 'chat-plan' }, a.steps.map((s) => h('li', { class: /completed|done/.test(s.state) ? 'done' : /progress/.test(s.state) ? 'now' : '' }, h('span', { class: 'box' }), s.text)));
}

// What it looked at, in view. An image read twice is shown once.
function shotsOf(id, items, max = 6) {
  const pics = new Map(items.map((a) => pictureOf(id, a)).filter(Boolean).map((p) => [p.same, p]));
  return pics.size ? h('div', { class: 'shots' }, [...pics.values()].slice(-max).map(shot)) : null;
}

// The parts of an answer: its texts, its lines of actions, its last plan.
function partsOf(id, items, open) {
  const out = [];
  const lastPlan = [...items].reverse().find((x) => x.kind === 'plan' && x.steps);
  let actions = [];
  const flush = () => { if (actions.length) out.push(h('div', { class: 'acts' }, grouped(actions).map((g) => actionLine(g, open))), shotsOf(id, actions) || ''); actions = []; };
  for (const x of items) {
    if (x.k === 'action' && x.kind !== 'plan') { actions.push(x); continue; }
    if (x.kind === 'plan') { if (x === lastPlan || !x.steps) { flush(); const p = planOf(x); if (p) out.push(p); } continue; }
    flush();
    if (x.k === 'texte') out.push(markdown(x.text));
    else if (x.k === 'erreur') out.push(h('div', { class: 'chat-error' }, x.text));
    else if (x.k === 'note') out.push(h('div', { class: 'chat-note' }, x.text));
  }
  flush();
  return out;
}

// Where the time of an answer went: commands, files, waiting for the person, and the rest is the AI itself.
function timesOf(items, me, openedIn) {
  const end = Math.max(0, ...items.map((x) => (x.at || 0) + (x.ms || 0)));
  if (!me?.at || end <= me.at) return null;
  // Actions done side by side count once.
  const covered = (list) => {
    let sum = 0;
    let to = 0;
    for (const x of list.filter((a) => a.ms).sort((a, b) => a.at - b.at)) { sum += Math.max(0, x.at + x.ms - Math.max(to, x.at)); to = Math.max(to, x.at + x.ms); }
    return sum;
  };
  const acts = items.filter((x) => x.k === 'action');
  const files = acts.filter((x) => ['lire', 'chercher', 'modifier'].includes(x.kind));
  const asked = acts.filter((x) => x.kind === 'question');
  const runs = acts.filter((x) => !files.includes(x) && !asked.includes(x));
  const longest = runs.reduce((m, x) => ((x.ms || 0) > (m?.ms || 0) ? x : m), null);
  const total = end - me.at;
  const rows = [
    openedIn ? ['Démarrage (une seule fois)', openedIn] : null,
    ['L’IA réfléchit et écrit', Math.max(0, total - covered(acts))],
    ['Commandes', covered(runs), longest?.ms >= 1000 ? `la plus longue : ${longest.what || longest.kind}, ${clock(longest.ms)}` : ''],
    ['Fichiers lus et modifiés', covered(files)],
    ['Attendait ta réponse', covered(asked)],
  ].filter((r) => r && r[1] >= 500);
  return { total, rows };
}

function timesBox(items, me, openedIn, open) {
  const t = timesOf(items, me, openedIn);
  if (!t) return null;
  const key = `s${me.i}`;
  const most = Math.max(...t.rows.map((r) => r[1]), 1);
  const el = h('details', { class: 'chat-times', open: open.has(key) }, h('summary', { title: 'Voir où le temps est passé' }, clock(t.total)),
    h('div', {}, t.rows.map(([label, ms, note]) => h('div', { class: 'time-row' }, h('span', {}, label), h('span', { class: 'time-bar' }, h('i', { style: { width: `${Math.max(2, (ms / most) * 100)}%` } })), h('b', {}, clock(ms)), note ? h('small', { class: 'faint' }, note) : null))));
  el.addEventListener('toggle', () => { if (el.open) open.add(key); else open.delete(key); });
  return el;
}

// « A lu 4 fichiers, modifié 2 fichiers · 1 min 12 »
function summary(items, me) {
  const by = (kind) => items.filter((x) => x.kind === kind);
  const files = new Set(by('modifier').map((x) => x.what)).size;
  const said = [by('lire').length && `${count(new Set(by('lire').map((x) => x.what)).size, 'fichier lu', 'fichiers lus')}`, files && count(files, 'fichier modifié', 'fichiers modifiés'), by('lancer').length && count(by('lancer').length, 'commande')].filter(Boolean);
  const last = items[items.length - 1]?.at;
  if (me?.at && last > me.at) said.push(clock(last - me.at));
  const acts = items.filter((x) => x.k === 'action').length;
  return said.join(' · ') || (acts ? count(acts, 'action') : '');
}

// calm(): true when it can be read less often (another conversation is in use beside it).
export function chatView({ onTerminal, onFix, onAgain, onPlan, onKeepPlan, onTakenBack, calm = () => false }) {
  const list = h('div', { class: 'chat-list' });
  const live = h('div', { class: 'chat-live' });
  const writing = h('div', { class: 'chat-writing', hidden: true });
  const inner = h('div', { class: 'chat-inner' }, list, writing, live);
  const scroll = h('div', { class: 'chat-scroll' }, inner);
  const down = h('button', { class: 'btn small chat-down', hidden: true, onclick: () => { stick = true; toEnd(); } }, '↓ Aller en bas');
  const el = h('div', { class: 'chat', style: { display: 'none' } }, scroll, down);
  let id = null;
  let timer = null;
  let stick = true;
  let versions = [];
  let drawn = new Map(); // first item of a turn -> { sign, el }

  const toEnd = () => { scroll.scrollTop = scroll.scrollHeight; };
  // Only the person going up lets go of the end: a page that just grew has not moved.
  let was = 0;
  scroll.addEventListener('scroll', () => {
    if (scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 60) stick = true;
    else if (scroll.scrollTop < was - 2) stick = false;
    was = scroll.scrollTop;
    down.hidden = stick;
  });
  // Opening a line, a picture of the page that grows: the end stays in view if it was.
  new ResizeObserver(() => { if (stick) toEnd(); }).observe(inner);

  function show(session) {
    if (id === session.id) { drawLive(); return; }
    id = session.id;
    stick = true;
    drawn = new Map();
    clear(list);
    drawWriting('');
    draw();
    loadVersions();
    tick();
  }
  function hide() { id = null; clearTimeout(timer); }

  async function tick() {
    clearTimeout(timer);
    const mine = id;
    if (!mine) return;
    if (!document.hidden && el.isConnected) {
      try {
        const t = talk(mine);
        const got = await window.brique.fil.read(mine, { file: t.file, v: t.v });
        if (id !== mine) return;
        take(t, got);
      } catch { /* the agent was closed, or the PC is away: again soon */ }
    }
    if (id === mine) timer = setTimeout(tick, (session()?.status === 'busy' ? POLL_MS / 2 : POLL_MS) * (calm() ? 3 : 1));
  }

  function take(t, got) {
    if (!got.lisible) return;
    if (got.file !== t.file) { drawn = new Map(); clear(list); }
    const said = () => JSON.stringify([t.perdue, t.quiet, t.question]);
    const was = said();
    keep(t, got);
    const news = said() !== was;
    if (got.items.length) draw(); else drawLive(news);
    drawWriting(got.writing || '');
  }

  function turns(t) {
    const out = [];
    for (const x of t.items.values()) {
      if (x.k === 'toi' || !out.length) out.push({ me: x.k === 'toi' ? x : null, items: x.k === 'toi' ? [] : [x] });
      else out[out.length - 1].items.push(x);
    }
    return out;
  }

  const session = () => state.sessions.get(id);
  const working = () => ['busy', 'starting'].includes(session()?.status);

  function draw() {
    const t = talk(id);
    const all = turns(t);
    const from = Math.max(0, all.length - t.shown);
    const keep = new Map();
    const els = [];
    if (from || t.cut) els.push(h('button', { class: 'btn subtle small chat-more', disabled: !from, onclick: () => { t.shown += SHOWN; stick = false; const was = scroll.scrollHeight; draw(); scroll.scrollTop += scroll.scrollHeight - was; } }, from ? `Voir les ${from} demandes d’avant` : 'Le tout début est trop long pour être montré'));
    all.slice(from).forEach((turn, i, shown) => {
      const last = i === shown.length - 1;
      const next = shown[i + 1]?.me?.at || Infinity;
      const done = !last || !working();
      if (turn.me) turn.me.first = !from && i === 0;
      const made = done && turn.me ? versionsOf(turn.me.at, next) : [];
      const key = turn.me?.i ?? turn.items[0].i;
      const sign = [turn.items.length, Math.max(0, ...turn.items.map((x) => x.v)), last, done, made.map((v) => v.hash).join()].join('|');
      let entry = drawn.get(key);
      if (!entry || entry.sign !== sign) entry = { sign, el: turnEl(turn, { last, done, made, open: t.open }) };
      keep.set(key, entry);
      els.push(entry.el);
    });
    drawn = keep;
    if (!all.length && !t.waiting.length) els.push(welcome());
    // Only what changed moves: a text being selected stays selected.
    els.forEach((x, i) => { if (list.children[i] !== x) list.insertBefore(x, list.children[i] || null); });
    while (list.children.length > els.length) list.lastChild.remove();
    drawLive(true);
  }

  function welcome() {
    const info = agentInfo(session()?.meta.agentId);
    return h('div', { class: 'chat-welcome' }, h('h2', {}, `Nouvel agent ${info.name}`),
      h('p', { class: 'muted' }, 'Écris ce que tu veux en dessous, avec tes mots.'),
      session()?.meta.prete && state.project?.agents?.length ? h('button', { class: 'btn small', onclick: resumeAgents }, icon('history'), 'Reprendre là où j’en étais') : null);
  }

  function turnEl({ me, items }, { last, done, made, open }) {
    const box = h('div', { class: 'turn' });
    if (me) box.append(me.brique ? h('details', { class: 'chat-brique' }, h('summary', {}, 'Message de Brique à l’IA'), h('p', {}, me.text)) : h('div', { class: 'me-line' }, FILES.includes(session()?.meta.agentId) && h('button', { class: 'icon-btn me-back', title: 'Revenir ici', 'aria-label': 'Revenir ici', onclick: () => askBack(me) }, icon('undo')), h('div', { class: 'me', title: hour(me.at) }, me.text)));
    if (last || !done) box.append(...partsOf(id, items, open));
    else {
      // An earlier request: its answer, the way there folded.
      let end = items.length;
      while (end && items[end - 1].k !== 'action') end--;
      const before = items.slice(0, end);
      if (before.length) {
        const key = `t${before[0].i}`;
        const way = h('details', { class: 'chat-way', open: open.has(key) }, h('summary', {}, summary(items, me) || 'Étapes'));
        const fill = () => { if (way.open && way.children.length === 1) way.append(...partsOf(id, before, open)); };
        way.addEventListener('toggle', () => { if (way.open) open.add(key); else open.delete(key); fill(); });
        fill();
        box.append(way);
        const pics = shotsOf(id, before, 3);
        if (pics) box.append(pics);
      }
      box.append(...partsOf(id, items.slice(end), open));
    }
    if (done) {
      if (made.length) box.append(review(made, last));
      const checked = me && !me.brique && preuve(items);
      if (checked) box.append(proof(checked, last));
      const answer = [...items].reverse().find((x) => x.k === 'texte');
      if (answer && me) box.append(h('div', { class: 'chat-foot' },
        h('button', { class: 'icon-btn', title: 'Copier la réponse', onclick: () => navigator.clipboard.writeText(answer.text).then(() => toast('Copié.', 'ok', 1500), () => {}) }, icon('copy')),
        h('span', { class: 'faint' }, [last && summary(items), timeAgo(answer.at)].filter(Boolean).join(' · ')),
        timesBox(items, me, me.first ? talk(id).openedIn : 0, open)));
    }
    return box;
  }

  function proof({ state: how, text }, last) {
    const ask = (label, words) => h('button', { class: 'btn small', onclick: (e) => { e.currentTarget.disabled = true; askAgent(words, { sessionId: id, stay: true }); } }, label);
    return h('div', { class: `chat-proof ${how}` }, icon(how === 'ok' ? 'check' : how === 'ko' ? 'x' : 'help'), h('span', {}, text),
      last && how === 'ko' ? ask('Faire corriger', REPARER) : last && how !== 'ok' ? ask('Faire tester', TESTER) : null);
  }

  // « Revenir ici »: the conversation, and the files, as they were before that message.
  async function askBack(me) {
    const mine = id;
    try {
      const { files } = await window.brique.fil.before(mine, me.i);
      const too = h('input', { type: 'checkbox', checked: true });
      const go = h('button', { class: 'btn primary back-yes', onclick: async () => {
        go.disabled = true;
        try { const text = await goBack(mine, me.i, files.length ? too.checked : false); m.close(); onAgain(text); } catch (err) { go.disabled = false; toast(err.message, 'error', 9000); }
      } }, icon('undo'), 'Revenir ici');
      const m = modal({
        title: 'Revenir à ce message ?',
        body: [
          h('p', { style: { margin: 0 } }, 'L’IA oublie ce qui a été dit depuis. Ton message revient dans la zone d’écriture : change-le, puis renvoie-le.'),
          files.length ? h('label', { class: 'relay-toggle' }, too, h('span', {}, h('b', {}, `Remettre aussi les fichiers (${files.length})`), h('span', { class: 'faint' }, 'Tout ce qui a changé dans le projet depuis ce message, aussi par toi ou une autre IA.'))) : h('p', { class: 'faint', style: { margin: 0 } }, 'Aucun fichier n’a changé depuis.'),
          files.length ? h('ul', { class: 'undo-files' }, files.slice(0, 100).map((f) => h('li', {}, f.file, h('span', { class: 'faint' }, ` ${CHANGE[f.change] || CHANGE.M}`)))) : null,
          h('p', { class: 'faint', style: { margin: 0 } }, 'Rien n’est perdu : l’ancienne conversation reste à gauche, les fichiers d’aujourd’hui dans l’historique.'),
        ].filter(Boolean),
        footer: [h('div', { class: 'spacer' }), h('button', { class: 'btn subtle', onclick: () => m.close() }, 'Annuler'), go],
      });
    } catch (err) { toast(err.message, 'error', 9000); }
  }

  // ---- After a request: the files changed ----
  function versionsOf(from, to) {
    const slot = session()?.meta.slot;
    return versions.filter((v) => {
      const [who, task] = (v.by || '').split(' ');
      const at = parseInt(String(task).split('-')[0], 36); // when it began (main task-log.js taskId)
      return who === slot && v.files && at >= from - 4000 && at < to - 4000;
    });
  }

  let loading = null;
  async function loadVersions() {
    if (loading) return;
    const pid = session()?.meta.projectId;
    if (!pid) return;
    loading = window.brique.versions.list(pid).then((r) => { versions = r.versions; if (id) draw(); }, () => {}).finally(() => { loading = null; });
  }

  function review(made, last) {
    const pid = session().meta.projectId;
    const total = (k) => made.reduce((n, v) => n + v[k], 0);
    const shown = h('div', { class: 'review-diff', hidden: true });
    const see = h('button', { class: 'btn small review-see', onclick: async () => {
      if (!shown.hidden) { shown.hidden = true; see.lastChild.textContent = 'Voir les changements'; return; }
      see.disabled = true;
      try {
        if (!shown.children.length) for (const v of made) { const { patch } = await window.brique.versions.changes(pid, v.hash); shown.append(diffView(patch, { closed: total('files') > 3, to: () => id })); }
        shown.hidden = false;
        see.lastChild.textContent = 'Cacher';
      } catch (err) { toast(err.message, 'error'); } finally { see.disabled = false; }
    } }, icon('search'), h('span', {}, 'Voir les changements'));
    return h('div', { class: 'review' },
      h('div', { class: 'review-head' }, h('b', {}, count(total('files'), 'fichier modifié', 'fichiers modifiés')), h('span', { class: 'plus' }, `+${total('plus')}`), h('span', { class: 'minus' }, `−${total('minus')}`), h('span', { class: 'spacer' }),
        see,
        last ? h('button', { class: 'btn small review-fix', title: 'Dire à l’IA ce qui ne va pas', onclick: onFix }, icon('chat'), 'Corriger') : null,
        last ? h('button', { class: 'btn small review-undo', onclick: () => undoLast(session()) }, icon('undo'), 'Annuler') : null),
      shown);
  }

  // The answer while it is written, then the conversation has it.
  let written = '';
  function drawWriting(text) {
    if (text === written) return;
    written = text;
    writing.hidden = !text;
    writing.replaceChildren(...(text ? [markdown(text)] : []));
    if (stick) toEnd();
  }

  // ---- What happens now ----
  let liveKey = '';
  let answered = { text: '', at: 0 }; // its screen takes a moment to change: a second click would answer something else
  function drawLive(force = false) {
    const s = session();
    if (!s) return;
    const t = talk(id);
    const info = agentInfo(s.meta.agentId);
    const queued = pendingCount(id);
    const queue = queueOf(id);
    const waiting = t.waiting.filter((w) => Date.now() - w.at < 30 * 60000 && !queue.some((q) => q.text === w.text.trim()));
    const just = t.question && !t.question.key && t.question.text === answered.text && Date.now() - answered.at < 2500;
    const asks = just ? '' : t.question ? 'question' : t.asking ? 'terminal' : hasTrustPrompt(id) ? 'dossier' : '';
    const items = [...t.items.values()];
    const now = [...items].reverse().find((x) => x.k === 'action' && x.ok === null);
    const lastMe = [...items].reverse().find((x) => x.k === 'toi');
    const since = Math.max(lastMe?.at || 0, waiting[0]?.at || 0);
    const key = JSON.stringify([s.status, asks, t.question, queued, waiting, queue, now?.i, s.meta.limite?.until, s.meta.droits, t.perdue, t.quiet]);
    if (key === liveKey && !force) { const c = live.querySelector('.chat-clock'); if (c && since) c.textContent = clock(Date.now() - since); return; }
    const wasBusy = liveKey && /^\["(busy|starting)"/.test(liveKey);
    liveKey = key;
    live.replaceChildren(...waiting.map((w) => h('div', { class: 'me sending' }, w.text)), ...queue.map((q) => h('div', { class: 'me-line waits' },
      h('button', { class: 'icon-btn wait-edit', title: 'Modifier', 'aria-label': 'Modifier', onclick: () => takeBack(q, true) }, icon('pencil')),
      h('button', { class: 'icon-btn wait-drop', title: 'Ne pas envoyer', 'aria-label': 'Ne pas envoyer', onclick: () => takeBack(q, false) }, icon('x')),
      h('div', { class: 'me sending', title: 'Partira dès que l’IA est prête' }, q.text))));
    if (asks === 'question') live.append(questionBox(t.question, info));
    else if (asks) live.append(h('div', { class: 'chat-ask' }, h('b', {}, asks === 'dossier' ? `${info.name} demande s’il peut travailler dans ce dossier` : `${info.name} attend ta réponse`), h('div', { class: 'row' },
      asks === 'dossier' ? h('button', { class: 'btn primary small', onclick: () => { answerTrust(id, s.meta.agentId); drawLive(); } }, icon('check'), 'Oui, je fais confiance') : h('button', { class: 'btn primary small', onclick: onTerminal }, 'Répondre dans son terminal'))));
    else if (working()) {
      const [, , does] = (now && DOES[now.kind]) || [];
      const said = s.status === 'starting' ? `${info.name} démarre…` : now ? `${does} ${now.what || ''}` : 'Réfléchit…';
      live.append(h('div', { class: 'chat-now' }, h('span', { class: 'spinner' }), h('span', { class: 'chat-doing' }, said), since && s.status === 'busy' ? h('span', { class: 'faint chat-clock' }, clock(Date.now() - since)) : null, h('span', { class: 'spacer' }),
        s.status === 'busy' ? h('button', { class: 'btn subtle small chat-stop', title: 'Arrête ce qu’il fait (Échap dans son terminal)', onclick: () => window.brique.term.write(id, '\x1b') }, icon('stop'), 'Arrêter') : h('button', { class: 'btn subtle small', onclick: onTerminal }, 'Voir son terminal')));
      if (t.quiet && s.status === 'busy') {
        live.append(h('div', { class: 'chat-ask chat-quiet' }, h('span', {}, `Rien de nouveau depuis ${t.quiet} min. Une commande longue peut en être la cause. Si ça dure, relance-la : elle garde la conversation.`),
          h('div', { class: 'row' }, h('button', { class: 'btn small', onclick: () => restartAgent(id) }, icon('restart'), 'Relancer'), h('button', { class: 'btn small subtle', onclick: onTerminal }, 'Voir son terminal'))));
      }
    } else if (t.perdue) {
      const again = (e) => { e.currentTarget.disabled = true; window.brique.fil.again(id).catch((err) => toast(err.message, 'error')); };
      live.append(h('div', { class: 'chat-ask chat-lost' }, h('b', {}, `${info.name} n’a pas reçu ta demande`),
        h('div', { class: 'row' }, h('button', { class: 'btn primary small', onclick: again }, icon('restart'), 'Renvoyer'), h('button', { class: 'btn small', onclick: onTerminal }, 'Voir son terminal'))));
    }
    // « Plan »: read, then done with one click.
    else if (s.meta.droits === 'plan' && s.status === 'ready' && !waiting.length && items.at(-1)?.k === 'texte') {
      live.append(h('div', { class: 'chat-ask plan-ready' }, h('b', {}, 'Le plan te va ?'), h('div', { class: 'row' }, h('button', { class: 'btn primary small plan-go', onclick: (e) => { e.currentTarget.disabled = true; onPlan(); } }, icon('check'), 'Faire ce plan'), h('button', { class: 'btn small plan-keep', title: 'L’IA écrit les tâches dans l’onglet Tâches : à lancer une par une, ou avec Autopilot', onclick: (e) => { e.currentTarget.disabled = true; onKeepPlan(); } }, icon('plan'), 'L’écrire dans Tâches'), h('span', { class: 'faint' }, 'Sinon, écris ce qu’il faut changer. L’IA passe en Auto pour le faire.'))));
    }
    if (wasBusy && !working()) { draw(); loadVersions(); }
    if (stick) toEnd();
  }

  // A request that still waits: back in the box to be changed, or dropped.
  async function takeBack(q, edit) {
    const from = id;
    const text = await window.brique.term.takeBack(from, q.n).catch(() => null);
    if (text === null) { toast('Trop tard : elle est déjà partie.', 'error'); return; }
    const t = talk(from);
    t.waiting = t.waiting.filter((w) => w.text.trim() !== text);
    drawLive(true);
    if (edit) onTakenBack(text);
  }

  function questionBox(q, info) {
    if (q.key) return asked(q, info);
    if (/^Hooks need review/.test(q.text) && /\b1 hook is\b/.test(q.text)) {
      const [yes, no] = [q.options.find((o) => /^Trust all/.test(o.label)), q.options.find((o) => /^Continue without/.test(o.label))];
      if (yes && no) q = { text: 'Brique ajoute un garde-fou à Codex : avant une commande dangereuse, il s’arrête et te demande. Codex veut ton accord, une seule fois.', real: q.text, options: [{ ...yes, label: 'Oui, l’ajouter' }, { ...no, label: 'Continuer sans' }] };
    }
    const label = (text) => (/^yes\b/i.test(text) ? (/don.t ask|always|allow all|during this session/i.test(text) ? 'Oui, et ne plus demander' : 'Oui') : /^no\b/i.test(text) ? 'Non' : text);
    const pick = (o) => async (e) => {
      for (const b of e.currentTarget.parentElement.children) b.disabled = true;
      try {
        await window.brique.fil.answer(id, o.n, q.real || q.text);
        answered = { text: q.real || q.text, at: Date.now() };
        drawLive();
      } catch (err) { toast(err.message, 'error'); drawLive(true); }
    };
    return h('div', { class: 'chat-ask' }, h('b', {}, `${info.name} te demande`), h('pre', {}, q.text),
      h('div', { class: 'row chat-choices' }, q.options.filter((o) => !/^(Type something|Chat about this)/i.test(o.label)).map((o, i) => h('button', { class: `btn small${i ? '' : ' primary'}`, title: o.label, onclick: pick(o) }, label(o.label)))),
      h('button', { class: 'link-btn', onclick: onTerminal }, 'Répondre autrement, dans son terminal'));
  }

  // A question its program sent to Brique (main direct.js): the exact command, plan or choices.
  let box = null; // the one shown, kept with what the person typed in it
  let boxKey = '';
  function asked(q, info) {
    if (boxKey === `${id} ${q.key}`) return box;
    boxKey = `${id} ${q.key}`;
    box = h('div', { class: 'chat-ask' }, h('b', {}, `${info.name} ${q.title}`));
    const answer = async (choice) => {
      for (const b of box.querySelectorAll('button')) b.disabled = true;
      try { await window.brique.fil.choose(id, q.key, choice); } catch (err) { toast(err.message, 'error'); boxKey = ''; drawLive(true); }
    };
    const field = (hint) => h('input', { class: 'input', placeholder: hint, onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.closest('.chat-ask').querySelector('.ask-send')?.click(); } } });
    if (q.questions) {
      const picks = q.questions.map(() => new Set());
      const others = q.questions.map(() => field('Ou écris ta réponse'));
      const send = () => {
        const answers = {};
        q.questions.forEach((x, i) => { answers[x.question] = [...picks[i], others[i].value.trim()].filter(Boolean).join(', '); });
        if (Object.values(answers).some((a) => !a)) { toast('Réponds à chaque question.', 'error'); return; }
        answer({ answers });
      };
      const direct = q.questions.length === 1 && !q.questions[0].multi;
      q.questions.forEach((x, i) => box.append(h('p', { class: 'ask-what' }, x.question), h('div', { class: 'ask-options' }, x.options.map((o) => h('button', { class: 'ask-option', onclick: (e) => {
        if (direct) { answer({ answers: { [x.question]: o.label } }); return; }
        if (!x.multi) { picks[i].clear(); for (const b of e.currentTarget.parentElement.children) b.classList.remove('on'); }
        if (!picks[i].delete(o.label)) picks[i].add(o.label);
        e.currentTarget.classList.toggle('on', picks[i].has(o.label));
      } }, h('b', {}, o.label), o.detail ? h('span', {}, o.detail) : null))), others[i]));
      box.append(h('div', { class: 'row' }, h('button', { class: 'btn primary small ask-send', onclick: send }, 'Répondre')));
      return box;
    }
    if (q.why) box.append(h('p', { class: 'ask-what' }, q.why.replace(/^Brique : c/, 'C')));
    if (q.detail) box.append(q.plan ? h('div', { class: 'ask-plan' }, markdown(q.detail)) : h('pre', {}, q.detail));
    const why = field(q.plan ? 'Ce qu’il faut changer dans le plan' : 'Dis-lui quoi faire à la place (facultatif)');
    const last = q.options[q.options.length - 1];
    box.append(h('div', { class: 'row chat-choices' }, q.options.slice(0, -1).map(([option, text], i) => h('button', { class: `btn small${i ? '' : ' primary'}`, onclick: () => answer({ option }) }, text)),
      h('button', { class: 'btn small ask-send', onclick: () => answer({ option: last[0], text: why.value.trim() }) }, last[1]), why));
    return box;
  }

  const off = window.brique.versions.onChanged((info) => { if (id && info?.projectId === session()?.meta.projectId) loadVersions(); });
  const onVisible = () => { if (!document.hidden) tick(); };
  document.addEventListener('visibilitychange', onVisible);
  for (const old of known.keys()) if (!state.sessions.has(old)) known.delete(old);
  return { el, show, hide, dispose: () => { hide(); off?.(); document.removeEventListener('visibilitychange', onVisible); } };
}
