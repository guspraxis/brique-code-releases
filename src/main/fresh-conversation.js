// « Remise à zéro automatique des longues conversations » (Comptes IA › Claude). Every action re-sends the whole
// conversation, so a long one costs a lot at each step. The game hook (agent-hook.js, stop) asks a long Claude
// conversation for a short note in the shared memory and leaves .brique/nouvelle-conversation/<terminal id>: "memoire" while
// the agent writes it, "pret" once it has answered. When that agent is ready again, Brique types the CLI's own command
// for a new conversation. The game, the plan and the memory stay.
const fs = require('fs');
const path = require('path');
const log = require('./log');

// Only Claude Code has the hook for now.
const CLEAR = { claude: '/clear' };
// Not now (the screen can turn "ready" a moment before the hook marks the note answered, or the person is typing):
// look again after this. A note being written: once, then at the next time the agent is ready. A text being typed: until
// it is gone, as a very short answer to it may never show the agent at work.
const RETRY_MS = 3000;
// Claude Code redraws its whole screen after /clear: a request queued for this agent waits this long to be typed.
const SETTLE_MS = 1500;

function flagFile(dir, termId) {
  return path.join(dir, '.brique', 'nouvelle-conversation', String(termId));
}

// Terminal ids start again at t1 with each Brique: a flag left by an earlier run must not clear a new agent. Also
// called once a flag was used. True when there was one (said in the journal, « Copier le journal »).
function forget(dir, termId) {
  const file = flagFile(dir, termId);
  try {
    if (!fs.existsSync(file)) return false;
    fs.rmSync(file, { force: true });
  } catch { return false; }
  log.info('nouvelle-conversation-drapeau-retire', { terminal: String(termId), dossier: path.basename(String(dir)) });
  return true;
}

function readFlag(dir, termId) {
  try { return JSON.parse(fs.readFileSync(flagFile(dir, termId), 'utf8')); } catch { return null; }
}

// That agent is ready. { answer } = /clear sent (answer: its last words before the note), { wait } = not now ('note':
// still being written, 'texte': the person is typing in the terminal), null = nothing to do.
// draft: text typed in the terminal and not sent. on: the setting, read now (turned off = the flag is dropped).
function onReady({ terminals, dir, id, meta, draft = false, on = true }) {
  const command = meta && meta.kind === 'agent' ? CLEAR[meta.agentId] : null;
  const flag = command && dir ? readFlag(dir, id) : null;
  if (!flag) return null;
  if (flag.etape === 'memoire') return { wait: 'note' };
  if (flag.etape !== 'pret') return null;
  // /clear would land in the middle of the person's next request: keep the flag for the next time it is ready.
  if (draft && on) return { wait: 'texte' };
  forget(dir, id);
  if (!on || !terminals.send(id, command, { settle: SETTLE_MS })) return null;
  return { answer: typeof flag.reponse === 'string' ? flag.reponse.slice(0, 4000) : '' };
}

// Wires it to the terminals' status changes. send(channel, payload) tells the windows (toast).
// busy(id): a request on its way to that agent (delivery.js): /clear never goes right behind it.
function watch({ terminals, getProject, enabled, send, retryMs = RETRY_MS, busy = () => false, now = Date.now }) {
  const next = new Map(); // terminal id -> its next look
  const check = (id, look = 1) => {
    clearTimeout(next.get(id));
    next.delete(id);
    const snap = terminals.snapshot(id, { buffer: false });
    if (!snap || snap.status !== 'ready' || !snap.meta || !snap.meta.projectId) return;
    const project = getProject(snap.meta.projectId);
    if (!project) return;
    // A line being typed, one sent a moment ago (the status says « ready » before the agent shows it works), or a
    // request Brique is typing: /clear waits (the next look, then the next time it is ready).
    const draft = Boolean(snap.draft) || now() - (snap.lastInput || 0) < 3000 || Boolean(busy(id));
    const done = onReady({ terminals, dir: project.dir, id, meta: snap.meta, draft, on: enabled() });
    if (done && done.wait) {
      // In the journal (« Copier le journal »): why the conversation is not started again yet, at each look.
      if (look < 3) log.info('nouvelle-conversation-attend', { jeu: snap.meta.projectId, terminal: id, raison: done.wait, regard: look });
      if (look === 1 || done.wait === 'texte') { const timer = setTimeout(() => check(id, look + 1), retryMs); timer.unref?.(); next.set(id, timer); }
      return;
    }
    if (!done) return;
    // A team helper no longer knows the team rules: its next task comes with the whole brief (ipc/terminals.js).
    snap.meta.newConversation = true;
    // /clear blanked its screen: a helper that wrote no report gets this answer passed to its chief (main.js
    // checkReport) instead of a blank screen. Dropped when it gets its next task.
    if (snap.meta.teamName) snap.meta.lastWords = done.answer;
    const { projectId, name, number } = snap.meta;
    send('conversation:reset', { projectId, sessionId: id, name, number, answer: done.answer });
  };
  terminals.on('status', ({ id, status }) => { if (status === 'ready') check(id); });
}

module.exports = { CLEAR, flagFile, forget, onReady, watch };
