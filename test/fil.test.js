// The conversations of Claude Code and Codex, read from their own files (../src/main/fil.js).
const { test } = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Fil, question, tests, list, search, codexFile } = require('../src/main/fil');
const { fork } = require('../src/main/revenir');
const { claudeFolder } = require('../src/main/task-log');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'brique-fil-'));
const jsonl = (rows) => rows.map((r) => `${JSON.stringify(r)}\n`).join('');
const short = (fil) => fil.items.map((x) => [x.k, x.kind, x.what ?? x.text].filter(Boolean).join(' '));

test('Claude: requests, actions with their result, answers; the rest stays out', async () => {
  const dir = tmp();
  const file = path.join(dir, 'c.jsonl');
  const at = '2026-12-24T10:00:00.000Z';
  const ai = (...content) => ({ type: 'assistant', timestamp: at, message: { role: 'assistant', content } });
  const me = (content, more) => ({ type: 'user', timestamp: at, message: { role: 'user', content }, ...more });
  fs.writeFileSync(file, jsonl([
    { type: 'mode', mode: 'normal' },
    me('ajoute un calendrier'),
    me('<command-name>/clear</command-name>'),
    me('Base du skill', { isMeta: true }),
    ai({ type: 'thinking', thinking: 'secret' }, { type: 'text', text: 'Je regarde.' }),
    ai({ type: 'tool_use', id: 'a', name: 'Read', input: { file_path: path.join(dir, 'src', 'a.js') } }),
    ai({ type: 'tool_use', id: 'b', name: 'Edit', input: { file_path: path.join(dir, 'src', 'a.js'), old_string: 'un\ndeux', new_string: 'un\ntrois\nquatre' } }),
    me([{ type: 'tool_result', tool_use_id: 'a', content: 'le code' }]),
    ai({ type: 'tool_use', id: 'c', name: 'Bash', input: { command: 'npm test', description: 'Lancer les tests' } }),
    { ...ai({ type: 'text', text: 'dans une aide' }), isSidechain: true },
  ]));
  const fil = new Fil(file, { dir });
  await fil.read();
  assert.deepStrictEqual(short(fil), ['toi ajoute un calendrier', 'texte Je regarde.', 'action lire src/a.js', 'action modifier src/a.js', 'action lancer Lancer les tests']);
  assert.deepStrictEqual(fil.items.map((x) => x.ok), [undefined, undefined, true, null, null]);
  assert.strictEqual(fil.items[2].out, undefined, 'a file that was read is not sent to the page');

  const seen = fil.v;
  const [first, second] = [jsonl([me([{ type: 'tool_result', tool_use_id: 'b', content: 'ok' }], { toolUseResult: { structuredPatch: [{ lines: [' un', '-deux', '+trois', '+quatre'] }] } })]), jsonl([me([{ type: 'tool_result', tool_use_id: 'c', content: 'Tests: 1 failed, 3 passed, 4 total', is_error: true }]), ai({ type: 'text', text: 'Un test échoue.' })])];
  fs.appendFileSync(file, first + second.slice(0, 40));
  await fil.read();
  assert.deepStrictEqual(fil.since(seen).map((x) => [x.what, x.plus, x.minus]), [['src/a.js', 2, 1]], 'only what changed, a line being written waits');
  fs.appendFileSync(file, second.slice(40));
  await fil.read();
  assert.deepStrictEqual(fil.items[4].tests, { ok: 3, ko: 1 });
  assert.strictEqual(fil.items[4].ok, false);
  assert.strictEqual(fil.items[5].text, 'Un test échoue.');
});

test('how long each action took', async () => {
  const file = path.join(tmp(), 'c.jsonl');
  fs.writeFileSync(file, jsonl([
    { type: 'assistant', timestamp: '2026-12-24T10:00:00.000Z', message: { content: [{ type: 'tool_use', id: 'a', name: 'Bash', input: { command: 'npm test' } }] } },
    { type: 'user', timestamp: '2026-12-24T10:00:12.500Z', message: { content: [{ type: 'tool_result', tool_use_id: 'a', content: 'ok' }] } },
  ]));
  const fil = new Fil(file, {});
  await fil.read();
  assert.strictEqual(fil.items[0].ms, 12500);
});

test('a very long conversation starts further on', async () => {
  const file = path.join(tmp(), 'c.jsonl');
  fs.writeFileSync(file, jsonl(Array.from({ length: 100 }, (_, i) => ({ type: 'user', message: { content: `demande ${i}` } }))));
  const fil = new Fil(file, { max: 500 });
  await fil.read();
  assert.ok(fil.cut && fil.items.length < 12 && fil.items.at(-1).text === 'demande 99');
});

test('Codex: the same, from its own words', async () => {
  const home = tmp();
  const day = path.join(home, '.codex', 'sessions', '2026', '12', '24');
  const id = '0199c1a2-1111-7222-8333-444455556666';
  const file = path.join(day, `rollout-2026-12-24T10-00-00-${id}.jsonl`);
  const dir = path.join(home, 'site');
  fs.mkdirSync(day, { recursive: true });
  const item = (payload) => ({ timestamp: '2026-12-24T10:00:00.000Z', type: 'response_item', payload });
  const said = (role, text) => item({ type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }] });
  fs.writeFileSync(file, jsonl([
    { type: 'session_meta', payload: { id, cwd: dir, source: 'cli' } },
    said('developer', 'règles'),
    said('user', '# AGENTS.md instructions for /x'),
    said('user', '<environment_context>\n<cwd>/x</cwd>'),
    said('user', 'corrige le menu'),
    item({ type: 'reasoning', summary: [] }),
    item({ type: 'function_call', name: 'exec_command', call_id: '1', arguments: '{"cmd":"npm run test"}' }),
    item({ type: 'function_call_output', call_id: '1', output: 'Chunk ID: 1\nProcess exited with code 0\nOutput:\n3 passed' }),
    item({ type: 'function_call', name: 'shell', call_id: '2', arguments: JSON.stringify({ command: ['bash', '-lc', 'ls absent'] }) }),
    item({ type: 'function_call_output', call_id: '2', output: '{"output":"introuvable","metadata":{"exit_code":2}}' }),
    item({ type: 'custom_tool_call', name: 'apply_patch', call_id: '3', input: '*** Begin Patch\n*** Update File: menu.js\n@@\n-a\n+b\n+c\n*** End Patch' }),
    item({ type: 'custom_tool_call_output', call_id: '3', output: 'Done!' }),
    said('assistant', 'Le menu marche.'),
  ]));
  const fil = new Fil(file, { dir, agentId: 'codex' });
  await fil.read();
  assert.deepStrictEqual(short(fil), ['toi corrige le menu', 'action lancer npm run test', 'action lancer ls absent', 'action modifier menu.js', 'texte Le menu marche.']);
  assert.deepStrictEqual(fil.items.slice(1, 4).map((x) => x.ok), [true, false, true]);
  assert.deepStrictEqual([fil.items[1].tests, fil.items[1].out, fil.items[2].out, fil.items[3].plus, fil.items[3].minus], [{ ok: 3, ko: 0 }, '3 passed', 'introuvable', 2, 1]);

  const saved = [process.env.CODEX_HOME, process.env.CLAUDE_CONFIG_DIR];
  delete process.env.CODEX_HOME;
  delete process.env.CLAUDE_CONFIG_DIR;
  try {
    const folder = path.join(home, '.claude', 'projects', dir.replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, '11111111-2222-4333-8444-555555555555.jsonl'), jsonl([{ type: 'user', entrypoint: 'cli', message: { content: 'fais le site' } }]));
    fs.writeFileSync(path.join(folder, '22222222-2222-4333-8444-555555555555.jsonl'), jsonl([{ type: 'user', entrypoint: 'sdk-cli', message: { content: 'relis' } }]));
    assert.deepStrictEqual((await list(dir, { home })).map((c) => `${c.agentId} ${c.title}`).sort(), ['claude fais le site', 'codex corrige le menu']);
    assert.deepStrictEqual((await list(path.join(home, 'autre'), { home })), [], 'another project');
    assert.strictEqual(codexFile(id, home), file);
  } finally {
    for (const [i, key] of ['CODEX_HOME', 'CLAUDE_CONFIG_DIR'].entries()) if (saved[i] !== undefined) process.env[key] = saved[i];
  }
});

test('the question on a screen, and the results of tests', () => {
  assert.deepStrictEqual(question('● Bash(rm -rf src)\n\n Bash command\n   rm -rf src\n\n Do you want to proceed?\n ❯ 1. Yes\n   2. Yes, and don’t ask again\n   3. No (esc)\n'), {
    text: 'Bash command\nrm -rf src\nDo you want to proceed?', options: [{ n: 1, label: 'Yes' }, { n: 2, label: 'Yes, and don’t ask again' }, { n: 3, label: 'No (esc)' }],
  });
  assert.strictEqual(question('Voici :\n 1. un seul'), null);
  assert.strictEqual(question('rien'), null);
  assert.deepStrictEqual([tests('Tests:       2 failed, 12 passed, 14 total'), tests('# pass 7\n# fail 0'), tests('5 passing\n1 failing'), tests('== 3 passed in 0.1s =='), tests('ok')],
    [{ ok: 12, ko: 2 }, { ok: 7, ko: 0 }, { ok: 5, ko: 1 }, { ok: 3, ko: 0 }, null]);
});

test('a command said no to, and Brique’s own words in a request', async () => {
  const file = path.join(tmp(), 'c.jsonl');
  const item = (payload) => ({ type: 'response_item', timestamp: '2026-12-24T10:00:00.000Z', payload });
  fs.writeFileSync(file, jsonl([
    item({ type: 'message', role: 'user', content: [{ type: 'input_text', text: 'bonjour (Brique : lis d’abord memoire-ia/index.md.)' }] }),
    item({ type: 'function_call', name: 'exec_command', arguments: '{"cmd":"rm -rf vieux"}', call_id: 'c1' }),
    item({ type: 'function_call_output', call_id: 'c1', output: 'Command blocked by PreToolUse hook: La personne a répondu : garde-les' }),
  ]));
  const fil = new Fil(file, { agentId: 'codex' });
  await fil.read();
  assert.strictEqual(fil.items[0].text, 'bonjour');
  assert.ok(fil.items[1].refused && fil.items[1].ok === false && fil.items[1].out === 'La personne a répondu : garde-les', JSON.stringify(fil.items[1]));
});

test('« Revenir ici »: a copy of the conversation, cut before that message', async () => {
  const dir = tmp();
  const at = (s) => `2026-12-24T10:00:0${s}.000Z`;
  const read = async (file, agentId) => { const f = new Fil(file, { agentId }); await f.read(); return f.items; };
  const claude = path.join(dir, '11111111-1111-4111-8111-111111111111.jsonl');
  const rows = [
    { type: 'user', timestamp: at(1), sessionId: 'x', message: { content: 'un' } }, { type: 'assistant', timestamp: at(2), sessionId: 'x', message: { content: [{ type: 'text', text: 'fait' }] } },
    { type: 'user', timestamp: at(3), sessionId: 'x', message: { content: 'deux' } }, { type: 'assistant', timestamp: at(4), sessionId: 'x', message: { content: [{ type: 'text', text: 'fait aussi' }] } },
  ];
  fs.writeFileSync(claude, jsonl(rows));
  const [un, , deux] = await read(claude, 'claude');
  const id = fork(claude, 'claude', deux);
  const copy = path.join(dir, `${id}.jsonl`);
  assert.deepStrictEqual(short({ items: await read(copy, 'claude') }), ['toi un', 'texte fait']);
  assert.ok(fs.readFileSync(copy, 'utf8').trim().split('\n').every((l) => JSON.parse(l).sessionId === id));
  assert.strictEqual(fs.readFileSync(claude, 'utf8'), jsonl(rows), 'the first conversation does not change');
  assert.strictEqual(fork(claude, 'claude', un), null, 'nothing before the first message: a new conversation');
  assert.throws(() => fork(claude, 'claude', { at: 1, text: 'autre' }), /plus dans la conversation/);

  const codex = path.join(dir, 'rollout-2026-12-24T10-00-00-22222222-2222-4222-8222-222222222222.jsonl');
  const said = (s, role, text) => ({ timestamp: at(s), type: 'response_item', payload: { type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }] } });
  const event = (type) => ({ timestamp: at(1), type: 'event_msg', payload: { type } });
  fs.writeFileSync(codex, jsonl([{ type: 'session_meta', payload: { id: '22222222-2222-4222-8222-222222222222', cwd: dir } },
    event('task_started'), { type: 'turn_context', payload: {} }, said(1, 'user', 'un'), said(2, 'assistant', 'fait'), event('task_complete'),
    event('task_started'), { type: 'turn_context', payload: {} }, said(3, 'user', 'deux'), said(4, 'assistant', 'fait aussi')]));
  const later = (await read(codex, 'codex')).find((x) => x.text === 'deux');
  const other = fork(codex, 'codex', later);
  const lines = fs.readFileSync(path.join(dir, `rollout-2026-12-24T10-00-00-${other}.jsonl`), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.strictEqual(lines[0].payload.id, other);
  assert.strictEqual(lines.length, 6);
  assert.strictEqual(lines.at(-1).payload.type, 'task_complete');
});

test('a phrase is found in the conversations of a folder, whatever the accents', async () => {
  const home = tmp();
  const dir = tmp();
  const folder = path.join(home, '.claude', 'projects', claudeFolder(path.resolve(dir)));
  fs.mkdirSync(folder, { recursive: true });
  const talk = (n, me, ai) => fs.writeFileSync(path.join(folder, `${String(n).repeat(8)}-1111-4111-8111-111111111111.jsonl`), jsonl([
    { type: 'user', cwd: dir, timestamp: '2026-12-24T10:00:00.000Z', message: { content: me } }, { type: 'assistant', timestamp: '2026-12-24T10:00:01.000Z', message: { content: [{ type: 'text', text: ai }] } }]));
  talk(1, 'ajoute un calendrier', 'Le bouton Réserver marche.');
  talk(2, 'change le titre', 'Fait.');
  const found = await search(dir, 'reserver', { home });
  assert.deepStrictEqual(found.map((c) => [c.title, c.me, c.text]), [['ajoute un calendrier', false, 'Le bouton Réserver marche.']]);
  assert.deepStrictEqual(await search(dir, 're', { home }), [], 'too short');
});

test('the conversation of a task has the name of the task', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'brique-tache-')), 'a.jsonl');
  const text = 'Fais cette tâche du plan : « Paiement ». Elle est finie quand : un achat passe.';
  fs.writeFileSync(file, `${JSON.stringify({ type: 'user', cwd: '/x', message: { role: 'user', content: text } })}\n`);
  assert.equal(await require('../src/main/fil').titleOf(file, 'claude'), 'Paiement');
});
