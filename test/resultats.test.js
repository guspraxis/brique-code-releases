const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { tmpDir } = require('./tmp');
const { TaskLog, claudeFolder } = require('../src/main/task-log');
const { resultats } = require('../src/main/resultats');

test('results per AI and model: first tries, middle request, nothing invented', () => {
  const e = (more) => ({ agentId: 'claude', modele: 'claude-opus-5-5', status: 'done', seconds: 10, usage: { input: 100, output: 20 }, ...more });
  const rows = resultats([
    e({ bilan: 'ajoute' }), e({ bilan: 'tests', usage: { input: 1000, output: 0 }, seconds: 90 }), e({ bilan: 'ajoute', suite: true }), e({ bilan: 'a-valider' }), e({}),
    e({ status: 'stopped' }), e({ status: 'running' }),
    { agentId: 'gemini', status: 'done', seconds: 5 },
  ]);
  assert.deepEqual(rows, [
    { agentId: 'claude', modele: 'Opus 5.5', demandes: 6, finies: 5, essais: 2, reussis: 1, tokens: 120, secondes: 10 },
    { agentId: 'gemini', modele: null, demandes: 1, finies: 1, essais: 0, reussis: 0, tokens: null, secondes: 5 },
  ]);
  assert.deepEqual(resultats([]), []);
});

test('what the person decides about a copy counts', () => {
  const dir = tmpDir('brique-bilan-');
  const log = new TaskLog(() => ({ id: 'p', dir }), {});
  log.bilan('p', { id: 'a', at: 1, agentId: 'claude', status: 'done' }, 'a-valider', { copie: 3 });
  log.decide('p', 2, 'refuse');
  assert.equal(resultats(log.list('p'))[0].essais, 0);
  log.decide('p', 3, 'refuse');
  assert.deepEqual(resultats(log.list('p')).map((r) => [r.essais, r.reussis]), [[1, 0]]);
  log.decide('p', 3, 'ajoute');
  assert.equal(log.list('p')[0].bilan, 'refuse'); // decided once
});

test('the model of a request comes from the transcript of its AI', async () => {
  const home = tmpDir('brique-modele-');
  const dir = path.join(home, 'jeu');
  fs.mkdirSync(dir);
  const log = new TaskLog(() => ({ id: 'p', dir }), { home, usageDelay: 1 });
  const day = new Date();
  const codex = path.join(home, '.codex', 'sessions', String(day.getFullYear()), String(day.getMonth() + 1).padStart(2, '0'), String(day.getDate()).padStart(2, '0'), 'rollout-a.jsonl');
  const claude = path.join(home, '.claude', 'projects', claudeFolder(dir), 'a.jsonl');
  const write = (file, lines) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.appendFileSync(file, lines.map((l) => `${JSON.stringify({ timestamp: new Date().toISOString(), ...l })}\n`).join('')); };
  for (const [id, agentId] of [['t1', 'claude'], ['t2', 'codex']]) {
    const meta = { kind: 'agent', projectId: 'p', agentId, name: agentId, number: 1, slot: id };
    log.noteRequest(id, 'x');
    log.onStatus(id, 'busy', meta);
    await log.running.get(id).marks; // the sizes of the transcripts before this request
    if (agentId === 'claude') write(claude, [{ requestId: 'r', message: { model: 'claude-opus-5-5', usage: { input_tokens: 5, output_tokens: 7 } } }]);
    else write(codex, [{ type: 'session_meta', payload: { cwd: dir } }, { type: 'turn_context', payload: { model: 'gpt-x' } }, { type: 'event_msg', payload: { type: 'token_count', info: { last_token_usage: { input_tokens: 4, output_tokens: 2 } } } }]);
    log.onStatus(id, 'ready', meta);
  }
  for (let i = 0; i < 100 && log.list('p').filter((e) => e.usage).length < 2; i++) await new Promise((r) => setTimeout(r, 50));
  await log.idle();
  assert.deepEqual(log.list('p').map((e) => [e.agentId, e.modele, e.usage?.modele]).sort(), [['claude', 'claude-opus-5-5', undefined], ['codex', 'gpt-x', undefined]]);
});
