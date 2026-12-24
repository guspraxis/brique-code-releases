// « Revenir ici »: a conversation goes on from one of its older messages. Its file is copied up to that message under a
// new id, and the AI's own program resumes the copy: the first conversation stays as it is.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Fil } = require('./fil');

const parse = (line) => { try { return JSON.parse(line); } catch { return null; } };

// What Codex writes just before a message belongs to it.
const opens = (e) => e?.type === 'turn_context' || (e?.type === 'event_msg' && /^(task_started|turn_started|user_message)$/.test(e.payload?.type))
  || (e?.type === 'response_item' && e.payload?.type === 'message' && /^(user|developer)$/.test(e.payload.role));

// The lines before that message ({ at, text }): null when it is not there, [] when it is the first one.
function before(text, agentId, message) {
  const fil = new Fil('', { agentId });
  const lines = text.split('\n').filter((l) => l.trim());
  let asked = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const n = fil.items.length;
    const e = parse(lines[i]);
    if (!e) continue;
    try { if (agentId === 'codex') fil.codex(e); else fil.claude(e); } catch { /* a line of a newer version */ }
    const mine = fil.items.slice(n).filter((x) => x.k === 'toi');
    if (mine.some((x) => x.at === message.at && x.text === message.text)) {
      if (!asked) return [];
      let end = i;
      if (agentId === 'codex') while (end > 1 && opens(parse(lines[end - 1]))) end -= 1;
      return lines.slice(0, end);
    }
    asked += mine.length;
  }
  return null;
}

// The new conversation's id, null when nothing comes before that message.
function fork(file, agentId, message) {
  const kept = before(fs.readFileSync(file, 'utf8'), agentId, message);
  if (!kept) throw new Error('Ce message n’est plus dans la conversation.');
  if (!kept.length) return null;
  const id = crypto.randomUUID();
  let copy;
  if (agentId === 'codex') {
    const first = parse(kept[0]);
    if (first?.type !== 'session_meta') throw new Error('Cette conversation ne peut pas être reprise ici.');
    for (const k of ['id', 'session_id']) if (first.payload[k]) first.payload[k] = id;
    kept[0] = JSON.stringify(first);
    copy = file.replace(/[0-9a-f-]{36}\.jsonl$/i, `${id}.jsonl`);
  } else {
    kept.forEach((l, i) => { const e = parse(l); if (e?.sessionId) kept[i] = JSON.stringify({ ...e, sessionId: id }); });
    copy = path.join(path.dirname(file), `${id}.jsonl`);
  }
  fs.writeFileSync(copy, `${kept.join('\n')}\n`, { flag: 'wx', mode: 0o600 });
  return id;
}

module.exports = { before, fork };
