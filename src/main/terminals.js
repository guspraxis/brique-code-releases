// Real terminals (node-pty) for the agents, plus the install and sign-in helpers.
// Output goes to the window through IPC in small batches; nothing uses HTTP.
const os = require('os');
const { execFile } = require('child_process');
const { EventEmitter } = require('events');

const { Terminal: Screen } = require('@xterm/headless');

const CANAUX = { claude: () => require('./canal-claude').CanalClaude, codex: () => require('./canal-codex').CanalCodex, acp: () => require('./canal-acp').CanalAcp };
const SCROLLBACK = 400 * 1024; // characters kept to redraw a pane after a view switch
// Output goes to the pages in batches, all the agents together (one redraw): soon after a quiet moment (keys typed show
// at once), then 20 times a second at most, once a second while nobody looks (away).
const SOON_MS = 8;
const FLUSH_MS = 50;
const AWAY_FLUSH_MS = 1000;
const BUSY_GRACE = 1500; // ms the working marker must be gone before an agent counts as "ready"
const SAID_GRACE = 250; // the same, once it said itself that it ended (says)
const ALIVE_MS = 4000; // while it works, a CLI draws its clock every second or so
const QUIET_MS = 2500; // how long it prints nothing before it counts as started
const LOOK_MS = 120; // its screen is read again that soon after it printed
// Claude Code's line under its box: started.
const BOX = /shift\+tabtocycle\)|\?forshortcuts/i;
// The person is typing in a terminal: text typed and not sent, touched less than this ago. Brique's own notes wait
// (renderer agents.js deliver), so they never land in the middle of the person's line.
const DRAFT_MS = 60000;
// Just after the person sends their line, the agent has not shown it works yet: Brique waits this long too.
const SUBMIT_SETTLE_MS = 2500;
const EXITED_KEEP_MS = 10 * 60 * 1000; // an agent that stopped by itself is forgotten after this (its output with it)
// While they work, the CLIs keep a status line on screen: Claude Code "✻ Vibing… (12s · esc to interrupt)",
// Codex "Working (5s • esc to interrupt)", Gemini "(esc to cancel, 4s)". Compared with whitespace removed,
// because the line can be cut by a narrow pane.
const WORKING = /esc(ape)?to(interrupt|cancel)|…\(\d+(m\d+)?s[·•]|Working\(\d+/i;
// The question CLIs ask the first time they start in a game folder ("do you trust this folder?"), same words as the
// window's banner (renderer xterms.js). While it shows, the agent cannot take a request: it stays "starting".
const TRUST = /(trusteveryworktree|oneyoutrust|trustthisfolder|trust(this|the)(files|directory|contents)|doyoutrust)/i;
// What a terminal answers by itself to the CLI's questions (cursor position, terminal kind, status, a mode, a setting,
// a colour). Windows' ConPTY answers most of them itself and passes the others on to the pages (which ones depends on
// the Windows version, e.g. the palette colours on Windows 11 25H2): then every page showing the agent answers, and the
// CLI must read one answer per question (a second one reads as typed keys, none makes it wait or give up). The
// questions are read in the CLI's output (queryKinds), the answers in what pages send (answerKind).
const ANSWER_MS = 2000; // a question waits this long for its answer (Codex's terminal library waits 2 s too)
const HOLD_MS = 300; // another page's answer waits this long for the size owner's (the cursor's place depends on the size)
const QUERY = /\x1b\[(\??)6n|\x1b\[5n|\x1b\[(>?)0?c|\x1b\[(\??)(\d+)\$p|\x1bP\$q[^\x1b\x07]*(?:\x1b\\|\x07)|\x1b\](4|1[0-2]);([^\x07\x1b]*)(?:\x07|\x1b\\)/g;
// A page's data in pieces: escape sequences (a bracketed paste is one piece: what was pasted) and the text between.
const PIECES = /\x1b\[200~[\s\S]*?\x1b\[201~|\x1b\[M[\s\S]{3}|\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1bP[^\x1b]*\x1b\\|\x1b[\s\S]?|[^\x1b]+/g;
// Said by a terminal by itself, never typed: focus reports (ConPTY turns them on), answers (CSI … R/c/n/y/t,
// CSI ? … u, OSC, DCS).
const AUTO = /^\x1b(\[[IO]|\[[0-?]*[ -/]*[Rcnyt]|\[\?[\d;]*u|\][^\x07\x1b]*(\x07|\x1b\\)|P[^\x1b]*\x1b\\)$/;
// Mouse reports: the person's, but not typing (a click already gives that page the size, renderer xterms.js).
const MOUSE = /^\x1b\[(M[\s\S]{3}|<\d+;\d+;\d+[Mm])$/;

// The CLI's questions in a piece of its output, named like the answers they wait for (answerKind).
function queryKinds(text) {
  const kinds = [];
  for (const [all, cpr, da, mode, num, osc, slots] of text.matchAll(QUERY)) {
    if (all.endsWith('6n')) kinds.push(`${cpr}R`);
    else if (all.endsWith('5n')) kinds.push('n');
    else if (all.endsWith('c')) kinds.push(da ? '>c' : 'c');
    else if (num) kinds.push(`${mode}y${Number(num)}`);
    else if (osc) kinds.push(...colourQueries(Number(osc), slots.split(';')));
    else kinds.push('$r');
  }
  return kinds;
}

// OSC 10;?;? asks for the colours 10 and 11, OSC 4;1;?;2;? for the palette colours 1 and 2: one answer each.
function colourQueries(ps, slots) {
  const kinds = [];
  if (ps === 4) {
    for (let i = 0; i + 1 < slots.length; i += 2) if (/^\d+$/.test(slots[i]) && slots[i + 1] === '?') kinds.push(`osc4;${Number(slots[i])}`);
  } else {
    slots.forEach((slot, i) => { if (slot === '?' && ps + i <= 12) kinds.push(`osc${ps + i}`); });
  }
  return kinds;
}

// The question a page's escape sequence answers (named like queryKinds), or null.
function answerKind(piece) {
  let m = /^\x1b\[(\??)\d+;\d+(;\d+)?R$/.exec(piece);
  if (m) return `${m[1]}R`;
  if ((m = /^\x1b\[([?>])[\d;]*c$/.exec(piece))) return m[1] === '>' ? '>c' : 'c';
  if (/^\x1b\[\d+n$/.test(piece)) return 'n';
  if ((m = /^\x1b\[(\??)(\d+);\d+\$y$/.exec(piece))) return `${m[1]}y${Number(m[2])}`;
  if (/^\x1bP[01]\$r/.test(piece)) return '$r';
  if ((m = /^\x1b\]((?:4;)?\d+);rgb:/i.exec(piece))) return `osc${m[1]}`;
  return null;
}

// A request Brique types into an agent goes PIECE_CHARS letters at a time (typeInPieces); Enter comes after the CLI
// had time to take it all in: longer for a long request (a few minutes of dictation), at most 2 s.
const PIECE_CHARS = 200;
const PIECE_MS = 5;
const enterDelay = (line) => 150 + Math.min(1850, Math.round(String(line).length / 4));

// Output can stop inside an escape sequence: its start is read again with the next piece (a question cut in two).
function unfinished(text) {
  const at = text.lastIndexOf('\x1b');
  if (at < 0 || text.length - at > 64) return '';
  const rest = text.slice(at);
  return /^\x1b(\[[0-?]*[ -/]*[@-~]|[\]P][^\x07]*\x07|[^[\]P])/.test(rest) ? '' : rest;
}

// Questions nobody answered in time (no page showed the agent): the CLI gave up on them.
function expire(asked, now) {
  while (asked.length && now - asked[0].at > ANSWER_MS) clearTimeout(asked.shift().held);
}

// A CLI asking the person whether it may do something (a tool, a command, an edit), in its own words: Claude Code
// "Do you want to proceed? ❯ 1. Yes", Codex "Allow for this session" / "Run the tool and continue." / "No, and tell Codex
// what to do differently", Gemini "Yes, allow once", Antigravity "Allow calling this tool?".
// The agent waits for the person: it counts as working, so Brique types nothing into the question (a digit or Enter
// would answer it) and does not call the task finished. Compared with whitespace removed, like WORKING.
const ASKING = /Doyouwantto[^?]{0,160}\?.{0,6}(1\.)?Yes|tell(Claude|Codex)whattododifferently|Runthetooland(continue|remember)|Cancelthistoolcall|Allowforthissession|Yes,allowonce|Allowcallingthistool|Wouldyouliketoproceed\?|entertoselect.{0,60}esctocancel|Hooksneedreview|Trynewmodel.{0,40}Useexistingmodel/i;

// Escape sequences a pane sends by itself or for special keys: arrows and other CSI keys, mouse reports, focus
// reports, answers to the CLI's queries (cursor position, colours: OSC), function keys (SS3).
const ESCAPES = /\x1b\[[0-9;?<>=]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1bP[^\x1b]*\x1b\\|\x1b[NO].|\x1b[@-_]/g;

// The letters really typed in some input from a pane (escape sequences and control keys left out).
function typedLetters(data) {
  return String(data).replace(ESCAPES, '').replace(/[\x00-\x1f\x7f]/g, '');
}

// Any letter in what was typed (keys and the terminal's own answers left out): text, not only keys.
function typedText(data) {
  return typedLetters(data).length > 0;
}

// The agent's current screen (not the scrollback): what a person would see right now.
function screenText(screen) {
  const buffer = screen.buffer.active;
  const lines = [];
  for (let i = 0; i < screen.rows; i++) lines.push(buffer.getLine(buffer.viewportY + i)?.translateToString(true) || '');
  return lines.join('\n');
}

// A terminal size a page asks for, kept within what a screen can show (a page bug or a device could ask 20000×20000).
function saneSize(cols, rows, fallback = { cols: 100, rows: 30 }) {
  const c = Number.isFinite(Number(cols)) && Number(cols) > 1 ? Math.floor(Number(cols)) : fallback.cols;
  const r = Number.isFinite(Number(rows)) && Number(rows) > 1 ? Math.floor(Number(rows)) : fallback.rows;
  return { cols: Math.min(500, c), rows: Math.min(300, r) };
}

class Terminals extends EventEmitter {
  // execFile: how taskkill is started (child_process.execFile; the tests pass a stand-in).
  constructor(spawnPty = require('node-pty').spawn, { execFile: runFile = execFile } = {}) {
    super();
    this.spawnPty = spawnPty;
    this.execFile = runFile;
    this.sessions = new Map();
    this.nextId = 1;
    this.flushTimer = null;
    this.flushDue = 0;
    this.flushedAt = -Infinity;
    this.rules = () => ({ ask: '' }); // main.js: what an AI on its official channel may do alone (accord.js)
    this.away = () => false; // main.js: the window is hidden and no tablet is connected
    this.timer = setInterval(() => this.tick(), 500);
    this.timer.unref?.();
  }

  start({ command, cwd, cols = 100, rows = 30, meta = {} }) {
    if (!command) throw new Error('Programme introuvable.');
    ({ cols, rows } = saneSize(cols, rows, { cols: 100, rows: 30 }));
    const id = `t${this.nextId++}`;
    const env = { ...process.env, FORCE_COLOR: '1', COLORTERM: 'truecolor', BRIQUE: '1' };
    delete env.ELECTRON_RUN_AS_NODE;
    // Never let markers from a parent Claude Code session leak into the agents (Brique's own settings below stay).
    for (const key of Object.keys(env)) if (/^CLAUDE_?CODE/i.test(key)) delete env[key];
    Object.assign(env, command.env || {});
    // Programs installed while Brique runs (Git, Node.js) are found by what it starts now.
    try { require('./paths').withFreshPath(env); } catch { /* PATH as it was */ }
    // Which Brique terminal runs it: the game hook names its flag files after it (fresh-conversation.js).
    env.BRIQUE_TERM_ID = id;
    const place = cwd || os.homedir();
    const terminal = () => this.spawnPty(command.file, command.args, { name: 'xterm-256color', cols, rows, cwd: place, env, useConptyDll: false });
    if (command.canal) meta.canal = true;
    const pty = command.canal
      ? new (CANAUX[command.canal.kind]())({ command, cwd: place, env, name: meta.name, terminal, rules: (action) => this.rules(id, action), held: () => Boolean(this.sessions.get(id)?.held) }) : terminal();
    const session = {
      id, pty, meta, env, chunks: [], size: 0, pending: '',
      status: 'starting', bornAt: Date.now(), startedAt: Date.now(), lastOutput: Date.now(), lastWorking: 0, lastInput: 0, busySince: 0, exitCode: null,
      draftChars: 0, typedAt: 0, submittedAt: 0, typing: false,
      screen: new Screen({ cols, rows, allowProposedApi: true, scrollback: 0 }),
      // Size: the pages showing it (PC window, tablets) each send theirs; the one the person uses owns it (resize).
      cols, rows, sizeOwner: null, sizes: new Map(),
      trust: false, trustDone: false,
      // The CLI's questions waiting for a page's answer, by kind (answer), and the end of a question cut in two.
      asked: new Map(), cut: '',
    };
    this.sessions.set(id, session);
    pty.onData((data) => { if (!session.killed) this.onData(session, data); });
    if (pty.ecoute) {
      const alive = (fn) => (...args) => (session.killed ? null : fn(...args));
      // Told once the screen has the last words (limites.js reads them there).
      pty.ecoute('etat', alive(() => { try { session.screen.write('', () => { if (!session.killed) this.look(session); }); } catch { /* closing */ } }));
      pty.ecoute('texte', alive((piece) => this.emit('texte', { id, ...piece })));
      pty.ecoute('conversation', alive((conversation) => { session.conversation = conversation; this.emit('conversation', { id, conversation }); }));
      pty.ecoute('terminal', alive(() => { delete meta.canal; this.emit('terminal', { id }); }));
      pty.ecoute('modele', alive((modele) => { meta.modele = modele; this.emit('modele', { id, meta }); }));
      pty.ecoute('modeles', alive((liste) => this.emit('modeles', { id, meta, liste })));
      pty.ecoute('pas', alive((files = []) => this.emit('pas', { id, files })));
      pty.ecoute('forfait', alive((limits) => this.emit('forfait', { id, limits })));
      pty.ecoute('permission', alive((body, done) => this.permission?.(id, body, done)));
      pty.ecoute('demande', alive((question, done) => this.question?.(id, question, done)));
    }
    pty.onExit(({ exitCode }) => {
      if (session.killed) return;
      this.flush(session);
      session.status = 'exited';
      session.exitCode = exitCode;
      session.exitedAt = Date.now();
      try { pty.kill(); } catch { /* already gone */ }
      // The screen parser may not have read the last lines yet (often why it stopped): told once it has, a moment at
      // most. Its last screen stays readable (a helper's last words for its chief), the screen itself is let go.
      let told = false;
      const tell = () => {
        if (told || session.killed) return;
        told = true;
        try { session.lastScreen = screenText(session.screen); } catch { /* already gone */ }
        this.emit('exit', { id, exitCode });
        this.emit('status', { id, status: 'exited' });
        this.freeScreen(session);
      };
      try { session.screen.write('', tell); } catch { tell(); }
      setTimeout(tell, 300).unref?.();
    });
    return { id, meta };
  }

  // The headless screen of a terminal that stopped or was closed: freed once (release is for a page that went away).
  freeScreen(session) {
    if (session.released) return;
    session.released = true;
    try { session.screen.dispose(); } catch { /* already gone */ }
  }

  // The output kept to redraw a pane: chunks joined on demand (one copy per redraw, not one per chunk).
  output(session) {
    if (session.chunks.length > 1) {
      const all = session.chunks.join('').slice(-SCROLLBACK);
      session.chunks = [all];
      session.size = all.length;
    }
    return session.chunks[0] || '';
  }

  onData(session, data) {
    session.chunks.push(data);
    session.size += data.length;
    // Trimmed once in a while (twice the scrollback), not at every chunk: a busy agent prints hundreds a second.
    if (session.size > 2 * SCROLLBACK) this.output(session);
    session.pending += data;
    session.lastOutput = Date.now();
    if (!session.released) session.screen.write(data);
    this.lookSoon(session);
    // A question of the CLI waits for a page's answer: never held back.
    this.flushSoon(this.noteQueries(session, data) || session.pending.length > SCROLLBACK);
  }

  flushSoon(now = false) {
    const at = performance.now(); // never the clock of the PC, which can be set back
    const wait = now ? 0 : Math.max(SOON_MS, this.flushedAt + (this.away() ? AWAY_FLUSH_MS : FLUSH_MS) - at);
    if (this.flushTimer && this.flushDue <= at + wait) return;
    clearTimeout(this.flushTimer);
    this.flushDue = at + wait;
    this.flushTimer = setTimeout(() => this.flushAll(), wait);
  }

  flushAll() {
    clearTimeout(this.flushTimer);
    this.flushTimer = null;
    this.flushedAt = performance.now();
    for (const s of this.sessions.values()) this.flush(s);
  }

  // The CLI asks its terminal something: every page showing it will answer (answer). True when it does.
  noteQueries(s, data) {
    const text = s.cut + data;
    s.cut = unfinished(text);
    const now = Date.now();
    const kinds = queryKinds(text);
    for (const kind of kinds) {
      if (!s.asked.has(kind)) s.asked.set(kind, []);
      const asked = s.asked.get(kind);
      expire(asked, now);
      asked.push({ at: now, held: null });
    }
    return kinds.length > 0;
  }

  flush(session) {
    if (!session.pending) return;
    const data = session.pending;
    session.pending = '';
    this.emit('data', { id: session.id, data });
  }

  // Busy = the agent's working line is on its screen.
  tick() { for (const s of [...this.sessions.values()]) this.look(s); }

  lookSoon(s, ms = LOOK_MS) {
    if (s.lookTimer || s.status === 'exited') return;
    s.lookTimer = setTimeout(() => { s.lookTimer = null; if (!s.killed && this.sessions.has(s.id)) this.look(s); }, ms);
    s.lookTimer.unref?.();
  }

  // Claude Code's own word (direct.js): a request starts, or ended.
  says(id, on) {
    const s = this.sessions.get(id);
    if (!s || s.killed || s.status === 'exited') return;
    s.told = on;
    s.heardAt = Date.now();
    s.stopping = false;
    s.endedAt = on ? 0 : Date.now();
    if (on) { s.lastWorking = Date.now(); s.trustDone = true; this.look(s); } else setTimeout(() => this.lookSoon(s), SAID_GRACE).unref?.();
  }

  look(s, now = Date.now()) {
    if (s.status === 'exited') {
      if (now - s.exitedAt > EXITED_KEEP_MS) this.sessions.delete(s.id);
      return;
    }
    // On its official channel it says so itself (canal.js); else its screen does.
    const own = s.pty.etat?.() || null;
    const shown = own ? '' : screenText(s.screen).replace(/\s+/g, '');
    // A permission question (ASKING) keeps the agent working; the folder question (TRUST) keeps it starting.
    const onScreen = ASKING.test(shown);
    const asking = onScreen || Boolean(s.held);
    // A question Brique has too (hold), answered in the terminal.
    if (s.held && s.heldSeen && !onScreen) { s.heldSeen = false; this.emit('answered', { id: s.id }); } else if (s.held && onScreen) s.heldSeen = true;
    // First: Claude Code's folder question says « esc to cancel », as when it works.
    const trust = this.asks(s, shown, now);
    const line = !own && WORKING.test(shown);
    // Its own word counts when its display changed and that line is not found any more: it works as long as it draws.
    if (line && s.told) s.lineKnown = true;
    const still = Boolean(s.told) && !s.lineKnown && now - s.lastOutput < ALIVE_MS;
    if (s.stopping && s.told && !line && now - s.lastOutput > SAID_GRACE * 4) s.told = false;
    s.working = !trust && (asking || (own ? own.occupe : line || still));
    if (s.working) {
      s.lastWorking = now;
      s.trustDone = true;
      if (now - s.endedAt > 1000) s.endedAt = 0; // it went on by itself
    }
    if (trust !== s.trust) {
      s.trust = trust;
      // Answered: the CLI now loads (MCP servers...). Ready only after it was quiet a moment, as at start.
      if (!trust) { s.trustDone = true; s.startedAt = now; s.lastOutput = now; }
      this.emit('trust', { id: s.id, on: trust });
    }
    const drawing = own ? s.working : now - s.lastWorking < (s.endedAt ? SAID_GRACE : BUSY_GRACE);
    const starting = own ? !own.pret : s.status === 'starting' && now - s.startedAt < 12000 && now - s.lastOutput < (BOX.test(shown) ? 500 : QUIET_MS);
    const next = s.trust || starting ? 'starting' : drawing ? 'busy' : 'ready';
    if (next === 'busy' && s.status !== 'busy') s.busySince = now;
    const askingChanged = asking !== Boolean(s.asking);
    s.asking = asking;
    // The keys typed into the question were answers, not the start of a request.
    if (askingChanged && !asking) { s.draftChars = 0; s.draft = false; }
    // asking goes with the status (« Attend ta réponse » in the window), always with the status of now.
    if (next !== s.status) {
      const longTask = s.status === 'busy' && now - s.busySince > 8000;
      s.status = next;
      if (next === 'ready') s.openedIn ??= now - s.bornAt;
      this.emit('status', { id: s.id, status: next, finished: next === 'ready' && longTask, asking });
    } else if (askingChanged) {
      this.emit('asking', { id: s.id, status: next, asking });
    }
    this.checkTyping(s, now);
  }

  // Brique has a question of this agent for the person (direct.js).
  hold(id, on) {
    const s = this.sessions.get(id);
    if (!s) return;
    if (on !== s.held) s.heldSeen = false;
    s.held = on;
    if (on) s.lastWorking = Date.now();
    if (s.pty.etat?.()) this.look(s);
  }

  // Another model for the next request, on its channel. False: it must start again.
  regler(id, reglage) { return Boolean(this.sessions.get(id)?.pty.regler?.(reglage)); }

  // Its conversation, when its channel is the only one to have it (canal-acp.js).
  fil(id) { const pty = this.sessions.get(id)?.pty; return (!pty?.inner && pty?.fil) || null; }
  conversation(id) { return this.sessions.get(id)?.conversation || null; }

  // Tells it something while it works, by its official channel. False: not possible, or it has just ended.
  async glisse(id, text) {
    const s = this.sessions.get(id);
    return Boolean(s && s.pty.etat?.() && await s.pty.glisse?.(text));
  }

  // The folder question is on its screen: looked for until it is answered or the agent worked once (its answers may
  // quote it). Answered with Enter but still shown a few seconds later (a CLI that does not clear it): not a question.
  asks(s, text = screenText(s.screen).replace(/\s+/g, ''), now = Date.now()) {
    if (s.trustDone || (s.trustEnter && now - s.trustEnter > 4000)) return false;
    return TRUST.test(text);
  }

  // The folder question, asked at once (the screen is read every 500 ms only): Brique's queue never types into it.
  // (A permission question is s.asking: the agent counts as working meanwhile.)
  folderQuestion(id) {
    const s = this.sessions.get(id);
    return Boolean(s && !s.killed && s.status !== 'exited' && this.asks(s));
  }

  // Is the person typing in this terminal? Text typed and not sent, touched in the last minute, or a line sent a
  // moment ago that the agent has not started on yet.
  isTyping(s, now = Date.now()) {
    return (s.draftChars > 0 && now - s.typedAt < DRAFT_MS) || now - s.submittedAt < SUBMIT_SETTLE_MS;
  }

  // Tells when that changes (event 'typing'): Brique's queued notes wait while it is true (delivery.js).
  checkTyping(s, now = Date.now()) {
    const typing = s.status !== 'exited' && this.isTyping(s, now);
    if (typing === s.typing) return;
    s.typing = typing;
    this.emit('typing', { id: s.id, status: s.status, typing });
  }

  typing(id) {
    const s = this.sessions.get(id);
    return Boolean(s) && this.isTyping(s);
  }

  // What the person types (keys from a pane; from: the page that typed it, 'pc:<window>' or 'web:<device>:<page>').
  // Text typed and not sent yet (no Enter) is a draft: Brique must not type its own command or note over it
  // (fresh-conversation.js, delivery.js). Backspace takes letters back off; Enter, Ctrl+C and Ctrl+U leave an empty line.
  write(id, data, from = null) {
    const s = this.sessions.get(id);
    if (!s || s.status === 'exited') return false;
    let person = true;
    if (from && typeof data === 'string') {
      ({ data, person } = this.fromPage(s, data, from));
      if (!data) return false;
    }
    if (data === '\x1b' || data === '\x03') s.stopping = true;
    // The terminal's own answers are not the person: they say nothing about a line being typed.
    if (person) {
      s.lastInput = Date.now();
      if (s.trust && typeof data === 'string' && data.includes('\r')) s.trustEnter = s.trustEnter || s.lastInput;
      if (typeof data === 'string') {
        const plain = data.replace(ESCAPES, '');
        const letters = typedLetters(plain).length;
        if (/[\r\x03\x15]/.test(plain)) {
          if (plain.includes('\r') && (s.draftChars > 0 || letters)) s.submittedAt = Date.now();
          s.draftChars = 0;
        } else {
          s.draftChars = Math.max(0, s.draftChars + letters - (plain.match(/[\x7f\b]/g) || []).length);
          if (letters) s.typedAt = Date.now();
        }
        s.draft = s.draftChars > 0;
        this.checkTyping(s);
      }
    }
    return this.type(s, data);
  }

  // Keys Brique types itself (send): no draft of the person, nor their last key.
  type(s, data) {
    s.pty.write(data);
    return true;
  }

  // What a page sends: the person's keys and its terminal's own answers, maybe together (a tablet sends in batches).
  // Only keys give that page the agent's size: answers come without anybody touching it. Returns what goes on now.
  fromPage(s, data, from) {
    const pieces = data.match(PIECES) || [];
    const auto = pieces.map((piece) => answerKind(piece) || (AUTO.test(piece) ? 'auto' : null));
    // The person types on that page: it sizes the agent from now on.
    if (from !== s.sizeOwner && pieces.some((piece, i) => !auto[i] && !MOUSE.test(piece))) this.claim(s.id, from);
    const owner = !s.sizeOwner || from === s.sizeOwner;
    let out = '';
    pieces.forEach((piece, i) => {
      if (!auto[i]) out += piece;
      // Focus reports and answers to questions not followed here: the size owner's only.
      else if (auto[i] === 'auto') out += owner ? piece : '';
      else out += this.answer(s, auto[i], piece, owner);
    });
    return { data: out, person: auto.some((kind) => !kind) };
  }

  // A page's answer to the CLI's question. The CLI reads one per question: the size owner's is the right one (the
  // cursor's place depends on the size), another page's waits HOLD_MS for it and goes alone if the owner says nothing
  // (a tablet asleep, a window in the background). An answer to no question is dropped: answered already, or one of
  // the old questions of the screen a page draws again (an agent shown again, a tablet back online).
  answer(s, kind, piece, owner) {
    const asked = s.asked.get(kind) || [];
    expire(asked, Date.now());
    if (owner) {
      const q = asked.shift();
      if (!q) return '';
      clearTimeout(q.held);
      return piece;
    }
    const q = asked.find((x) => !x.held);
    if (!q) return '';
    q.held = setTimeout(() => {
      const i = asked.indexOf(q);
      if (i < 0 || s.killed || s.status === 'exited') return;
      asked.splice(i, 1);
      try { s.pty.write(piece); } catch { /* closing */ }
    }, HOLD_MS);
    q.held.unref?.();
    return '';
  }

  // Sends a full request as if typed, then Enter. Line breaks would submit early, so we flatten.
  // settle: ms before the next request may be typed (after /clear the CLI redraws everything and may drop keys).
  // Returns false when there is no such agent, else a Promise: true once the line and its Enter are typed, false when
  // the agent stopped first (delivery.js then keeps the request for « Relancer » instead of counting it as sent).
  typeLine(id, text, { settle = 120 } = {}) {
    const s = this.sessions.get(id);
    if (!s || s.status === 'exited') return false;
    const taken = s.pty.demande?.(String(text).trim());
    if (typeof taken === 'boolean') return taken && Promise.resolve(true);
    const line = String(text).replace(/\s*\r?\n\s*/g, ' ').trim();
    let typed;
    const result = new Promise((resolve) => { typed = resolve; });
    const alive = () => !s.killed && s.status !== 'exited';
    // One request at a time per terminal: two sends close together must not mix their letters.
    s.sending = (s.sending || Promise.resolve()).then(() => new Promise((resolve) => {
      if (!alive()) { typed(false); resolve(); return; }
      // Typed in small pieces: one big write of a long request (a dictation) could reach the CLI cut. Enter waits a
      // little longer for a long request, while the CLI takes it all in.
      this.typeInPieces(s, line, alive).then((whole) => {
        if (!whole) { typed(false); resolve(); return; }
        setTimeout(() => {
          let ok = false;
          if (alive()) { try { ok = this.type(s, '\r'); } catch { ok = false; } }
          // Resolved at once, before any output of the agent is read: delivery.js marks it « sent » before its status
          // can say it works.
          typed(Boolean(ok));
          setTimeout(resolve, settle);
        }, enterDelay(line));
      });
    }));
    return result;
  }

  // Types a line PIECE_CHARS letters at a time, PIECE_MS apart (VS Code types into its terminals the same way: big
  // writes can lose letters on the way to the CLI). Resolves true once all is typed, false when the agent stopped.
  typeInPieces(s, line, alive) {
    const letters = Array.from(line); // never cuts an emoji or an accent in two
    return new Promise((resolve) => {
      let at = 0;
      const next = () => {
        if (!alive()) { resolve(false); return; }
        try { this.type(s, letters.slice(at, at + PIECE_CHARS).join('')); } catch { resolve(false); return; }
        at += PIECE_CHARS;
        if (at >= letters.length) resolve(true);
        else setTimeout(next, PIECE_MS);
      };
      next();
    });
  }

  // Did it take what was typed at that moment? Claude Code says so itself (says), else its screen shows it at work.
  heard(id, since) {
    const s = this.sessions.get(id);
    return !s || s.status !== 'ready' || Math.max(s.heardAt || 0, s.lastWorking || 0) >= since;
  }

  // The text is still in its box: Enter once more.
  enterAgain(id, text) {
    const s = this.sessions.get(id);
    if (!s || s.killed || s.status !== 'ready' || s.draftChars) return false;
    const shown = screenText(s.screen).replace(/\s+/g, '').slice(-1500);
    const end = String(text).replace(/\s+/g, '').slice(-24);
    if (end.length < 4 || !shown.includes(end) || ASKING.test(shown) || this.asks(s, shown)) return false;
    return this.type(s, '\r');
  }

  // The same, for callers that only need to know the agent is there (true: it will be typed in a moment).
  send(id, text, opts) {
    return this.typeLine(id, text, opts) !== false;
  }

  // The PC window and a tablet may show the same agent at two sizes: one page owns the size (the first to size it,
  // then the one the person last typed in or touched, see claim), the others' sizes are kept for when they take it.
  // Without that, each page's re-render resized the agent to its own width and the CLI redrew garbled for both.
  // Returns true when the agent's size changed.
  resize(id, cols, rows, from = null) {
    const s = this.sessions.get(id);
    if (!s || s.status === 'exited' || !(cols > 1 && rows > 1)) return false;
    const size = saneSize(cols, rows);
    if (from) {
      s.sizes.delete(from);
      s.sizes.set(from, size);
      if (!s.sizeOwner) s.sizeOwner = from;
      if (s.sizeOwner !== from) return false;
    }
    return this.applySize(s, size);
  }

  applySize(s, { cols, rows }) {
    // The same size again (several pages, every re-render) would make the CLI redraw for nothing.
    if (s.cols === cols && s.rows === rows) return false;
    try {
      s.pty.resize(cols, rows);
      s.screen.resize(cols, rows);
      s.cols = cols;
      s.rows = rows;
    } catch { return false; /* closing */ }
    this.emit('size', { id: s.id, cols, rows });
    return true;
  }

  // The person types in, touches or comes back to this terminal on one page: that page's size wins from now on.
  claim(id, from, cols, rows) {
    const s = this.sessions.get(id);
    if (!s || !from || s.status === 'exited') return false;
    if (cols > 1 && rows > 1) { s.sizes.delete(from); s.sizes.set(from, saneSize(cols, rows)); }
    s.sizeOwner = from;
    const size = s.sizes.get(from);
    return size ? this.applySize(s, size) : false;
  }

  // A page went away (tablet closed): its terminals take the size of the page that sized them last.
  release(from) {
    for (const s of this.sessions.values()) {
      s.sizes.delete(from);
      if (s.sizeOwner !== from) continue;
      const last = [...s.sizes.entries()].pop();
      s.sizeOwner = last ? last[0] : null;
      if (last && s.status !== 'exited') this.applySize(s, last[1]);
    }
  }

  // buffer: false for a status check (the watchdog of renderer agents.js): no copy of the 400 K of output.
  snapshot(id, { buffer = true } = {}) {
    const s = this.sessions.get(id);
    if (!s) return null;
    const own = s.pty.etat?.() || null;
    const snap = {
      status: s.status, meta: s.meta, draft: Boolean(s.draft), lastInput: s.lastInput, typing: this.isTyping(s), asking: Boolean(s.asking),
      trust: s.trust, cols: s.cols, rows: s.rows, exitCode: s.exitCode, openedIn: s.openedIn, canal: Boolean(own),
      quiet: s.status === 'busy' && !s.asking ? Date.now() - Math.max(s.lastOutput, s.busySince, own?.vu || 0) : 0,
    };
    // What it holds is not sent again after it.
    if (buffer) { this.flush(s); snap.buffer = this.output(s); }
    return snap;
  }

  list(filter = () => true) {
    return [...this.sessions.values()]
      .filter((s) => filter(s.meta))
      .map((s) => ({
        id: s.id, status: s.status, meta: s.meta, busySince: s.busySince, trust: s.trust, cols: s.cols, rows: s.rows,
        typing: this.isTyping(s), asking: Boolean(s.asking), openedIn: s.openedIn, canal: Boolean(s.pty.etat?.()),
      }));
  }

  // What the agent shows right now (plain text), e.g. to pass a helper's last words to its chief. Once it stopped by
  // itself: its last screen.
  screen(id) {
    const s = this.sessions.get(id);
    if (!s || s.killed) return '';
    if (s.lastScreen != null) return s.lastScreen;
    return s.released ? '' : screenText(s.screen);
  }

  // Stops one terminal and everything it started (an agent spawns its own MCP server).
  // Resolves once Windows has stopped them all: deleting a game waits for that, a program working in a folder holds it.
  // now: Brique is quitting (killAll) and may be gone before taskkill answers: once taskkill is started on the whole
  // tree, the terminal is closed at once too (the CLI and what shares its console stop with it).
  kill(id, { now = false } = {}) {
    const s = this.sessions.get(id);
    if (!s) return Promise.resolve();
    this.sessions.delete(id);
    s.killed = true;
    this.freeScreen(s);
    s.pending = '';
    for (const asked of s.asked.values()) for (const q of asked) clearTimeout(q.held);
    const pid = s.pty.pid;
    // Once only, also when taskkill answers after the terminal was closed at once.
    const close = () => {
      if (s.ptyClosed) return;
      s.ptyClosed = true;
      try { s.pty.kill(); } catch { /* already gone */ }
    };
    if (process.platform === 'win32' && pid && s.status !== 'exited') {
      return new Promise((resolve) => {
        this.execFile('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }, () => {
          close();
          resolve();
        });
        if (now) close();
      });
    }
    close();
    return Promise.resolve();
  }

  // Every terminal stopped (Brique quits). Resolves once each program is stopped, maxMs at most: Brique still quits
  // when Windows does not answer.
  killAll({ maxMs = 5000 } = {}) {
    clearInterval(this.timer);
    clearTimeout(this.flushTimer);
    const all = Promise.all([...this.sessions.keys()].map((id) => this.kill(id, { now: true })));
    let timer = null;
    const late = new Promise((resolve) => {
      timer = setTimeout(resolve, maxMs);
      timer.unref?.();
    });
    return Promise.race([all, late]).then(() => { clearTimeout(timer); });
  }
}

module.exports = { Terminals, WORKING, TRUST, ASKING, screenText, typedText, typedLetters, queryKinds, answerKind };
