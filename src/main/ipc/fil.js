// The conversation of an agent, for the « Conversation » screen (../fil.js).
const fs = require('fs');
const projects = require('../projects');
const records = require('../agent-records');
const { placeOf } = require('../espaces');
const { sessionNote } = require('../task-log');
const { Fil, question, list, titleOf, codexFile } = require('../fil');
const { codexWriting, inside } = require('../direct');

const READS = ['claude', 'codex'];

function register(ctx) {
  const open = new Map(); // terminal id -> its conversation

  function agent(id) {
    const snap = ctx.terminals.snapshot(id, { buffer: false });
    if (snap?.meta?.kind !== 'agent') throw new Error('Agent introuvable.');
    return snap;
  }

  // The file of the conversation this agent is in now. null before its first message.
  function fileOf(id, meta) {
    const project = projects.get(meta.projectId);
    const all = project ? records.read(project) : [];
    const record = all.find((r) => r.slot === meta.slot);
    if (!record) return null;
    const dir = placeOf(project, record);
    if (meta.agentId === 'claude') {
      const session = records.currentSessionId(project.dir, record);
      const file = session && records.claudeTranscript(dir, session);
      if (file && fs.existsSync(file)) return { file, dir, started: record.startedAt };
      const noted = sessionNote(project.dir, id)?.transcript;
      return !record.clearedAt && noted && noted.endsWith('.jsonl') && fs.existsSync(noted) ? { file: noted, dir, started: record.startedAt } : null;
    }
    // Found once: Codex keeps its file until a new conversation.
    const known = open.get(id);
    if (known && known.started === record.startedAt) return { file: known.fil.file, dir, started: record.startedAt };
    const session = record.sessionId || records.codexSessionId(dir, record.startedAt || Date.now(), { claimed: all.filter((r) => r !== record).map((r) => r.sessionId).filter(Boolean) });
    const file = session && codexFile(session);
    return file ? { file, dir, started: record.startedAt } : null;
  }

  // Its program asks something: a permission, or a question of the AI itself, not one left by an earlier run.
  const asks = (snap, at, fil) => snap.status !== 'exited' && (snap.asking || Boolean(fil?.items.slice(-4).some((x) => x.wait && x.at >= (at.started || 0))));

  // v and file: what the page has already. Only what is new or changed comes back.
  ctx.conversation = async (id, { file: had = null, v = 0 } = {}) => {
    const snap = agent(id);
    if (!READS.includes(snap.meta.agentId)) return { lisible: false };
    const at = fileOf(id, snap.meta);
    let known = open.get(id);
    if (at && known?.fil.file !== at.file) {
      known = { fil: new Fil(at.file, { dir: at.dir, agentId: snap.meta.agentId }), started: at.started };
      open.set(id, known);
    } else if (!at && known) { open.delete(id); known = null; }
    for (const other of open.keys()) if (!ctx.terminals.snapshot(other, { buffer: false })) open.delete(other);
    await known?.fil.read();
    const fil = known?.fil;
    const asked = ctx.direct.question(id);
    const asking = Boolean(asked) || asks(snap, at, fil);
    const said = (fil?.items || []).slice(-12).filter((x) => x.k === 'texte').map((x) => x.text);
    let writing = ctx.direct.writing(id, said, snap.status === 'ready');
    if (snap.meta.agentId === 'codex' && snap.status === 'busy' && !asking) {
      writing = codexWriting(ctx.terminals.screen(id));
      if (inside(writing.replace(/^… /, ''), said)) writing = '';
    }
    // The page follows a conversation by a short name, never by its place on the PC.
    const name = fil ? fil.file.slice(-42) : null;
    const from = name && name === had ? v : 0;
    return {
      lisible: true, file: name, v: fil?.v || 0, items: fil?.since(from) || [], cut: Boolean(fil?.cut), openedIn: snap.openedIn,
      asking, question: asked || (asking ? question(ctx.terminals.screen(id)) : null), writing,
    };
  };
  ctx.handle('fil:lire', (id, had) => ctx.conversation(id, had));

  // The choice of the person in a question of the CLI, if it is still the one on its screen.
  ctx.handle('fil:repondre', (id, n, text) => {
    agent(id);
    const now = question(ctx.terminals.screen(id));
    if (!now || now.text !== text || !now.options.some((o) => o.n === n)) throw new Error('La question a changé : regarde de nouveau.');
    ctx.terminals.write(id, String(n));
    // Codex's start-up questions: the number only moves its cursor.
    if (/enter confirm|enter\/esc confirm/.test(ctx.terminals.screen(id))) setTimeout(() => { if (question(ctx.terminals.screen(id))?.text === text) ctx.terminals.write(id, '\r'); }, 400);
    return true;
  });

  // The same for a question the AI's program sent to Brique (direct.js).
  ctx.handle('fil:choisir', (id, key, choice) => { agent(id); ctx.direct.answer(id, String(key), choice || {}); });

  ctx.handle('fil:liste', async (projectId) => {
    const project = projects.get(projectId);
    if (!project) return [];
    const found = await list(project.dir);
    // The open ones, also those in an AI's own copy of the project: { terminal }.
    for (const s of ctx.agentSessions(projectId)) {
      const at = READS.includes(s.meta.agentId) ? fileOf(s.id, s.meta) : null;
      const mine = at && found.find((c) => at.file.endsWith(`${c.id}.jsonl`));
      if (mine) mine.terminal = s.id;
      else if (at) found.push({ id: s.id, agentId: s.meta.agentId, title: (await titleOf(at.file, s.meta.agentId)) || '', at: Date.now(), terminal: s.id });
    }
    return found;
  });
}

module.exports = { register, READS };
