// What Brique types into an agent: the person's requests (send bar, kits, map, plan...) and Brique's own notes (images
// placed, animation installed, a helper's brief, a helper's report...). One queue per terminal, here in the main
// process: whatever pages are open (the PC window, tablets, none), each request reaches its agent once, also for a
// game no page shows. A request goes when its agent is ready (not working, not asking about the folder, see
// terminals.js); Brique's notes waiting together go as one message, since each message re-sends the whole conversation.
const { EventEmitter } = require('events');
const log = require('./log');

// No sign of work this long after a request was typed (text lost, a very short answer): the next one may go.
const WATCHDOG_MS = 10000;
// A note for an agent with nothing to do waits a moment for the notes that follow it (a model inserted, then the
// next...), never longer than GATHER_MAX_MS after the first one, and never when a request of the person waits.
const GATHER_MS = 2500;
const GATHER_MAX_MS = 10000;
// The person is typing in the agent's terminal (terminals.js typing): Brique's notes wait (they would join the line);
// the person's own request from the send bar waits only while the line was touched in the last DRAFT_MS (a line left
// there does not hold it, and a file path dropped on the terminal then goes with it as one request).
const DRAFT_MS = 15000;
const RETRY_MS = 3000;
const CHECK_MS = 4000; // Claude Code did not say it took the request: Enter once more, then the person is told

// Several notes of Brique, as one message.
function joinNotes(texts) {
  if (texts.length === 1) return texts[0];
  return `Messages de Brique (${texts.length}) : ${texts.map((t, i) => `${i + 1}) ${t}`).join(' ')}`;
}

class Delivery extends EventEmitter {
  // terminals: Terminals (snapshot, 'status' events). send(id, text, { quiet }) → Promise of true / false (false: the
  // agent is gone), types the request with its history line and its copy of the scripts (ipc/terminals.js typeRequest;
  // quiet: Brique's notes, whose copies are kept apart from the person's). held(id): nothing is typed into that agent
  // for now (Brique's own Play test of its game runs, main.js): what waits stays « en attente » until deliver(id).
  constructor({ terminals, send, held = () => false, watchdogMs = WATCHDOG_MS, gatherMs = GATHER_MS, gatherMaxMs = GATHER_MAX_MS, draftMs = DRAFT_MS, retryMs = RETRY_MS, now = Date.now }) {
    super();
    Object.assign(this, { terminals, send, held, watchdogMs, gatherMs, gatherMaxMs, draftMs, retryMs, now });
    this.last = 0;
    this.queues = new Map(); // terminal id -> { items: [{ n, text, quiet, at }], sending, inFlight, watchdog, gather }
    // After the other listeners (fresh-conversation.js types /clear on "ready" first: a request then follows it).
    terminals.on('status', ({ id, status }) => setImmediate(() => this.onStatus(id, status)));
    // The person sent or erased their line: what waited for it goes now.
    terminals.on('typing', ({ id, typing }) => { if (!typing) setImmediate(() => this.deliver(id)); });
  }

  queue(id) {
    let q = this.queues.get(id);
    if (!q) {
      q = { items: [], sending: 0, inFlight: false, watchdog: null, gather: null };
      this.queues.set(id, q);
    }
    return q;
  }

  // What the pages show as « en attente »: also what is being prepared to be typed (Brique first copies the place's
  // scripts, up to ~8 s), so the pane never says « Prêt » with nothing to show meanwhile.
  pending(id) {
    const q = this.queues.get(id);
    return q ? q.items.length + q.sending : 0;
  }

  // The person's requests not typed yet: they can still be taken back.
  waiting(id) { return (this.queues.get(id)?.items || []).filter((i) => !i.quiet).map(({ n, text }) => ({ n, text })); }

  // Its text, or null: it already went.
  remove(id, n) {
    const items = this.queues.get(id)?.items || [];
    const i = items.findIndex((x) => x.n === n && !x.quiet);
    if (i < 0) return null;
    const [{ text }] = items.splice(i, 1);
    this.changed(id);
    this.deliver(id);
    return text;
  }

  // Something is on its way to that agent: waiting, being prepared, or typed and not shown as work yet.
  active(id) {
    const q = this.queues.get(id);
    return Boolean(q && (q.items.length || q.sending || q.inFlight));
  }

  // quiet: a note from Brique (it may go together with other notes). Returns how many wait before it can be typed
  // (0: it is being typed now), or false when there is no such agent running. evenStopped: an agent whose CLI stopped
  // by itself (still listed, not closed) keeps the note until « Relancer » (move) or its closing (drop).
  push(id, text, { quiet = false, evenStopped = false, first = false } = {}) {
    // The status only: never a copy of the agent's whole output (terminals.js snapshot).
    const snap = this.terminals.snapshot(id, { buffer: false });
    const clean = String(text ?? '').trim();
    if (!snap || (snap.status === 'exited' && !evenStopped) || snap.meta?.kind !== 'agent' || !clean) return false;
    // first: before what waits already.
    this.queue(id).items[first ? 'unshift' : 'push']({ n: ++this.last, text: clean, quiet: Boolean(quiet), at: this.now() });
    this.changed(id);
    this.deliver(id);
    return this.queues.get(id)?.items.length || 0;
  }

  onStatus(id, status) {
    const q = this.queues.get(id);
    if (!q) return;
    // It shows it works: what was typed arrived.
    if (status === 'busy' && q.inFlight) this.settled(q);
    if (status === 'exited') { this.settled(q); clearTimeout(q.gather); q.gather = null; }
    if (status === 'ready') this.deliver(id);
  }

  settled(q) {
    q.inFlight = false;
    clearTimeout(q.watchdog);
    q.watchdog = null;
  }

  later(id, q, wait) {
    clearTimeout(q.gather);
    q.gather = setTimeout(() => { q.gather = null; this.deliver(id); }, wait);
  }

  // Something that must not get a text typed into it right now: Brique's test plays the game, the agent works or asks
  // a question (its status is not « ready »), the folder question, or the person is typing a line. Asked before
  // typing, and again right before the text goes (the copy of the scripts before a request takes a few seconds).
  blockedNow(id, head) {
    if (this.held(id)) return true;
    const snap = this.terminals.snapshot(id, { buffer: false });
    if (!snap || snap.status !== 'ready') return true;
    if (this.terminals.folderQuestion?.(id)) return true;
    const recent = this.now() - (snap.lastInput || 0) < this.draftMs;
    const typing = this.terminals.typing ? this.terminals.typing(id) : snap.draft && recent;
    return Boolean(typing && (head.quiet || recent));
  }

  deliver(id) {
    const q = this.queues.get(id);
    if (!q || !q.items.length || q.sending || q.inFlight) return;
    // Held for now (deliver is called again at the end).
    if (this.held(id)) return;
    const snap = this.terminals.snapshot(id, { buffer: false });
    if (!snap || snap.status !== 'ready') return;
    // The folder question just came up (the status follows within half a second): it gets no text typed into it.
    if (this.terminals.folderQuestion?.(id)) { this.later(id, q, this.retryMs); return; }
    const head = q.items[0];
    // A line the person is typing in the terminal (or has just sent): Brique's text would join it and send it.
    const recent = this.now() - (snap.lastInput || 0) < this.draftMs;
    const typing = this.terminals.typing ? this.terminals.typing(id) : snap.draft && recent;
    if (typing && (head.quiet || recent)) { this.later(id, q, this.retryMs); return; }
    if (head.quiet && this.gatherMs > 0 && q.items.every((i) => i.quiet)) {
      const due = Math.min(q.items[q.items.length - 1].at + this.gatherMs, head.at + this.gatherMaxMs);
      const wait = due - this.now();
      if (wait > 0) { this.later(id, q, wait); return; }
    }
    clearTimeout(q.gather);
    q.gather = null;
    // The person's request goes alone; Brique's notes at the front go together.
    const batch = head.quiet ? [] : [q.items.shift()];
    while (head.quiet && q.items.length && q.items[0].quiet) batch.push(q.items.shift());
    q.sending = batch.length;
    // Not typed: back in front, for this agent or the new terminal « Relancer » gave it; closed, it goes with it.
    const back = () => {
      const home = q.movedTo || (q.closed ? null : id);
      if (!home) return null;
      this.queue(home).items.unshift(...batch);
      this.changed(home);
      return home;
    };
    Promise.resolve()
      .then(() => this.send(id, joinNotes(batch.map((b) => b.text)), { quiet: Boolean(head.quiet), stillOk: () => !this.blockedNow(id, head) }))
      .then((ok) => {
        q.sending = 0;
        // Something changed during the copy of the scripts (the person typed, a question came, a test started): the
        // text waits and is tried again a little later.
        if (ok === 'plus-tard') {
          const home = back();
          if (home === id) this.later(id, q, this.retryMs); else if (home) this.deliver(home);
          return;
        }
        // The agent stopped meanwhile: the requests wait for « Relancer » (move) or go with it (drop).
        if (ok === false) { const home = back(); if (home && home !== id) this.deliver(home); return; }
        if (q.movedTo || q.closed) return;
        this.changed(id);
        q.inFlight = true;
        clearTimeout(q.watchdog);
        const text = joinNotes(batch.map((b) => b.text));
        const at = this.now();
        const sure = !this.terminals.heard || snap.meta?.agentId !== 'claude' || text.startsWith('/');
        const taken = () => sure || this.terminals.heard(id, at - 1000);
        const last = () => { const missed = !taken(); this.settled(q); if (missed) this.emit('perdue', { id, text }); this.deliver(id); };
        const check = Math.min(CHECK_MS, this.watchdogMs / 2);
        q.watchdog = sure ? setTimeout(last, this.watchdogMs) : setTimeout(() => {
          if (!taken()) this.terminals.enterAgain(id, text);
          q.watchdog = setTimeout(last, this.watchdogMs - check);
        }, check);
      }, (err) => {
        q.sending = 0;
        const home = back();
        const error = err?.message || String(err);
        // The retry first: what is said after never keeps the request waiting for good.
        const again = home ? this.queues.get(home) : null;
        if (again) {
          clearTimeout(again.watchdog);
          again.watchdog = setTimeout(() => { again.watchdog = null; this.deliver(home); }, this.watchdogMs);
        }
        // Nothing listens in the app (main.js): an 'error' with no listener throws, so it goes to Brique's log there.
        if (this.listenerCount('error') > 0) this.emit('error', { id, error });
        else log.warn('demande-agent', { id, error });
      });
  }

  // « Relancer »: the new terminal of that agent takes what was still waiting for the old one.
  move(fromId, toId) {
    const old = this.queues.get(fromId);
    if (!old) return;
    old.movedTo = toId;
    this.forget(fromId);
    if (!old.items.length) return;
    const q = this.queue(toId);
    q.items = [...old.items, ...q.items];
    this.changed(toId);
    this.deliver(toId);
  }

  // The agent was closed: what waited for it goes with it.
  drop(id) {
    const q = this.queues.get(id);
    if (!q) return;
    q.closed = true;
    this.forget(id);
  }

  forget(id) {
    const q = this.queues.get(id);
    clearTimeout(q.watchdog);
    clearTimeout(q.gather);
    this.queues.delete(id);
    this.emit('queue', { id, count: 0, items: [] });
  }

  changed(id) {
    this.emit('queue', { id, count: this.pending(id), items: this.waiting(id) });
  }

  stop() {
    for (const q of this.queues.values()) { clearTimeout(q.watchdog); clearTimeout(q.gather); }
  }
}

module.exports = { Delivery, joinNotes, WATCHDOG_MS, GATHER_MS };
