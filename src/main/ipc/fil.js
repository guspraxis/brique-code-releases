// The conversation of an agent, for the « Conversation » screen (../fil.js).
const fs = require('fs');
const path = require('path');
const projects = require('../projects');
const records = require('../agent-records');
const { placeOf } = require('../espaces');
const { sessionNote } = require('../task-log');
const { Fil, question, list, search, titleOf, codexFile } = require('../fil');
const { fork } = require('../revenir');
const { tagOf } = require('../app-helpers');
const { startAgent, closeAgent } = require('./terminals');
const { codexWriting, inside } = require('../direct');
const { toRecycleBin } = require('../delete-game');
const { recycleBin } = require('./delete-game');
const { preview } = require('./files');

const READS = ['claude', 'codex'];
const QUIET_MS = 5 * 60 * 1000;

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
    const told = ctx.terminals.fil?.(id);
    if (!READS.includes(snap.meta.agentId) && !told) return { lisible: false };
    const at = told ? { file: told.file, started: 0 } : fileOf(id, snap.meta);
    let known = open.get(id);
    if (told && known?.fil !== told) { known = { fil: told, started: 0 }; open.set(id, known); }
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
    if (snap.meta.agentId === 'codex' && snap.status === 'busy' && !asking && !snap.canal) {
      writing = codexWriting(ctx.terminals.screen(id));
      if (inside(writing.replace(/^… /, ''), said)) writing = '';
    }
    // The page follows a conversation by a short name, never by its place on the PC.
    const name = fil ? fil.file.slice(-42) : null;
    const from = name && name === had ? v : 0;
    return {
      lisible: true, file: name, v: fil?.v || 0, items: fil?.since(from) || [], cut: Boolean(fil?.cut), openedIn: snap.openedIn,
      asking, question: asked || (asking ? question(ctx.terminals.screen(id)) : null), writing,
      perdue: !asking && Boolean(ctx.perdues?.has(id)), quiet: snap.quiet > QUIET_MS ? Math.round(snap.quiet / 60000) : 0,
    };
  };
  // An image this AI looked at, as its conversation names it.
  ctx.handle('fil:image', (id, file) => {
    agent(id);
    const { fil } = open.get(id) || {};
    if (!fil?.items.some((x) => x.kind === 'lire' && x.what === file)) throw new Error('Cette image n’est pas dans la conversation.');
    return preview(path.resolve(fil.dir, file), 1280);
  });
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

  // A request it never took (delivery.js): its box emptied, then typed again.
  ctx.handle('fil:renvoyer', (id) => {
    agent(id);
    const text = ctx.perdues?.get(id);
    if (!text) throw new Error('Cette demande est déjà partie.');
    ctx.perdues.delete(id);
    ctx.terminals.write(id, '\x15');
    setTimeout(() => ctx.delivery.push(id, text, { first: true }), 300);
    return true;
  });

  // The same for a question the AI's program sent to Brique (direct.js).
  ctx.handle('fil:choisir', (id, key, choice) => { agent(id); ctx.direct.answer(id, String(key), choice || {}); });

  // « Revenir ici »: the message it is about, and the version of the files from just before it.
  async function place(id, i) {
    const snap = agent(id);
    const { meta } = snap;
    if (meta.espace) throw new Error('Cette IA travaille dans sa copie du projet : on ne peut pas revenir en arrière ici.');
    if (snap.status === 'busy') throw new Error('Cette IA travaille : attends qu’elle ait fini, ou arrête-la.');
    const known = open.get(id);
    const message = known?.fil.items.find((x) => x.i === i && x.k === 'toi');
    if (!message) throw new Error('Ce message n’est plus dans la conversation.');
    const project = projects.get(meta.projectId);
    return { meta, project, message, file: known.fil.file, back: await ctx.versions.before(project, message.at).catch(() => null) };
  }
  ctx.handle('fil:avant', async (id, i) => ({ files: (await place(id, i)).back?.files || [] }));
  ctx.handle('fil:revenir', async (id, i, { files = true, cols, rows } = {}) => {
    const { meta, project, message, file, back } = await place(id, i);
    const others = ctx.agentSessions(project.id).filter((s) => s.id !== id);
    if (files && back && others.some((s) => s.status === 'busy')) throw new Error('Une autre IA travaille dans ce projet : attends qu’elle ait fini.');
    const conversation = fork(file, meta.agentId, message);
    if (files && back) {
      await ctx.versions.restore(project, back.hash, 'avant ta demande');
      ctx.send('versions:changed', { projectId: project.id });
      const names = back.files.slice(0, 8).map((f) => f.file).join(', ');
      for (const s of others) ctx.equipe?.prevenir(project.id, tagOf(s.meta), `La personne est revenue en arrière : ${names} ont changé. Relis ces fichiers avant de les modifier.`);
    }
    await closeAgent(ctx, id);
    const started = await startAgent(ctx, { projectId: project.id, agentId: meta.agentId, mode: meta.mode, droits: meta.droits, role: meta.role, conversation, cols, rows });
    if (back && !files) ctx.equipe?.prevenir(project.id, tagOf(started.meta), 'La personne est revenue à un message plus ancien et a gardé les fichiers d’aujourd’hui : relis-les avant de les modifier.');
    return { session: started, text: message.text };
  });

  // A phrase, in the conversations of every project.
  ctx.handle('fil:chercher', async (words) => {
    const until = Date.now() + 4000;
    const found = [];
    for (const p of projects.list()) {
      if (Date.now() > until) break;
      found.push(...(await search(p.dir, words, { until })).map((c) => ({ ...c, projectId: p.id, project: p.name })));
    }
    return found.sort((a, b) => b.at - a.at).slice(0, 30);
  });

  // « Supprimer cette conversation »: to the Recycle Bin (delete-game.js). ids: its terminal when it is open, else its own.
  ctx.handle('fil:supprimer', async (projectId, id) => {
    const project = projects.get(projectId);
    if (!project) throw new Error('Projet introuvable.');
    const open = ctx.agentSessions(projectId).find((s) => s.id === id);
    let file = null;
    if (open) {
      file = (READS.includes(open.meta.agentId) && fileOf(id, open.meta)?.file) || null;
      await closeAgent(ctx, id);
      records.change(projects, projectId, (all) => all.filter((r) => r.slot !== open.meta.slot));
    } else {
      // Only a conversation of this project, found again here: the page never gives a place on the PC.
      const found = (await list(project.dir, { max: 300, files: true })).find((c) => c.id === id);
      if (!found) throw new Error('Cette conversation n’existe plus.');
      file = found.file;
      records.change(projects, projectId, (all) => all.filter((r) => r.sessionId !== id));
    }
    if (file && fs.existsSync(file)) await toRecycleBin(file, recycleBin(), 'conversation');
    return true;
  });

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
