// What a game agent costs and which conversation it continues: the skill router's word boundaries, the cost line
// (compaction summaries, notifications, long requests, Workflow sub-agents), the memory gauge, the tools and files
// Brique switches off, each agent's own conversation for « Reprendre » / « Relancer », and the bounded MEMOIRE.md.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');


const hook = require('../src/main/agent-hook');
const projects = require('../src/main/projects');
const agents = require('../src/main/agents');
const records = require('../src/main/agent-records');
const { claudeFolder } = require('../src/main/task-log');

// Removed when the test process ends (test/tmp.js), even after a failed test.
function tmpDir() {
  return require('./tmp').tmpDir('brique-cost-');
}
const jsonl = (rows) => rows.map((r) => JSON.stringify(r)).join('\n');

test('cost line: a request keeps its cost across a summary, notifications add to it, long requests and Workflow agents count', () => {
  const dir = tmpDir();
  const t0 = Date.now() - 120000;
  const at = (s) => new Date(t0 + s * 1000).toISOString();
  const answer = (id, s, usage) => ({ type: 'assistant', timestamp: at(s), message: { id, model: 'claude-opus-5-5', usage, content: [] } });
  const human = (uuid, s, text) => ({ type: 'user', uuid, timestamp: at(s), origin: { kind: 'human' }, promptId: uuid, message: { content: text } });
  const transcript = path.join(dir, 'sess.jsonl');
  fs.writeFileSync(transcript, jsonl([
    human('p1', 0, 'avant'),
    answer('a0', 1, { output_tokens: 1e6 }),
    human('p2', 10, 'fais un donjon'),
    answer('a1', 11, { output_tokens: 1000 }), // 0.02 $ before the summary
    { type: 'system', subtype: 'compact_boundary', timestamp: at(12) },
    { type: 'user', uuid: 'sum', timestamp: at(12), isCompactSummary: true, isVisibleInTranscriptOnly: true, promptId: 'p2', message: { content: 'This session is being continued from a previous conversation…' } },
    answer('a2', 13, { output_tokens: 2000 }), // 0.04 $ after it
  ]));
  let cost = hook.lastRequestCost(transcript);
  assert.strictEqual(cost.id, 'p2', 'logged under the real request, not the summary');
  assert.ok(Math.abs(cost.usd - 0.06) < 1e-9, String(cost.usd));

  // A background task's notification after the Stop: same request, larger total (readLog keeps the last row per id).
  fs.appendFileSync(transcript, `\n${jsonl([
    { type: 'user', uuid: 'n1', timestamp: at(20), origin: { kind: 'task-notification' }, message: { content: '<task-notification>\n<task-id>b1</task-id>\n</task-notification>' } },
    answer('a3', 21, { output_tokens: 1000 }),
  ])}`);
  cost = hook.lastRequestCost(transcript);
  assert.strictEqual(cost.id, 'p2');
  assert.ok(Math.abs(cost.usd - 0.08) < 1e-9, String(cost.usd));
  // Older transcripts without origin: content decides (a notification or a command output is not a request).
  assert.strictEqual(hook.isPrompt({ type: 'user', message: { content: '<local-command-stdout>ok</local-command-stdout>' } }), false);
  assert.strictEqual(hook.isPrompt({ type: 'user', message: { content: [{ type: 'text', text: 'ajoute un pnj' }] } }), true);
  assert.strictEqual(hook.isPrompt({ type: 'user', message: { content: [{ type: 'tool_result', content: 'x' }] } }), false);

  // A Workflow run keeps its agents in subagents/workflows/<run>/: they count.
  const wf = path.join(dir, 'sess', 'subagents', 'workflows', 'wf_abc123');
  fs.mkdirSync(wf, { recursive: true });
  fs.writeFileSync(path.join(wf, 'agent-1.jsonl'), jsonl([answer('w0', 5, { output_tokens: 1e6 }), answer('w1', 15, { output_tokens: 500 })]));
  cost = hook.lastRequestCost(transcript);
  assert.ok(Math.abs(cost.usd - 0.09) < 1e-9, `workflow agent counted after the request only: ${cost.usd}`);

  // A request spanning more than the old 8 MB tail: still found and counted.
  const big = path.join(dir, 'big.jsonl');
  const filler = JSON.stringify({ type: 'api-request-blob', timestamp: at(30), blob: 'x'.repeat(1024 * 1024) });
  fs.writeFileSync(big, `${jsonl([human('p9', 30, 'grosse demande'), answer('b1', 31, { output_tokens: 1000 })])}\n${Array(9).fill(filler).join('\n')}\n${jsonl([answer('b2', 40, { output_tokens: 1000 })])}`);
  cost = hook.lastRequestCost(big);
  assert.ok(cost, 'found past 8 MB');
  assert.strictEqual(cost.id, 'p9');
  assert.ok(Math.abs(cost.usd - 0.04) < 1e-9, String(cost.usd));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('status line: the memory gauge counts against the summary point, the 5-hour allowance is shown', () => {
  assert.strictEqual(hook.contextGauge({ total_input_tokens: 120000, context_window_size: 1000000 }, {}), 72);
  assert.strictEqual(hook.contextGauge({ total_input_tokens: 50000, context_window_size: 1000000 }, {}), 30);
  // From the usage of the last answer when the total is missing; nothing used yet (fresh, just summarized): no gauge.
  assert.strictEqual(hook.contextGauge({ current_usage: { input_tokens: 10, cache_read_input_tokens: 83490 }, context_window_size: 1000000 }, {}), 50);
  assert.strictEqual(hook.contextGauge({ current_usage: null, context_window_size: 1000000 }, {}), null);
  // A smaller cap set for Claude Code is followed.
  assert.strictEqual(hook.contextGauge({ total_input_tokens: 67000, context_window_size: 1000000 }, { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '100000' }), 100);
  const line = hook.statusLine({ model: { display_name: 'Opus 5.5' }, context_window: { current_usage: null }, rate_limits: { five_hour: { used_percentage: 41.6 } } });
  assert.match(line, /^Opus 5\.5 · jour .*forfait 5 h 42 %/);
  assert.doesNotMatch(line, /mémoire/);
});

test('Claude settings: tools, skills and memory a game never needs are off; the person\'s own CLAUDE.md files are left out', () => {
  const home = tmpDir();
  const root = path.join(home, 'Documents', 'Brique');
  const p = projects.create({ name: 'Couts' }, root);
  projects.writeAgentFiles(p, home);
  const settings = JSON.parse(fs.readFileSync(path.join(p.dir, '.brique', 'claude-settings.json'), 'utf8'));
  for (const tool of ['Workflow', 'Artifact', 'SendFeedback', 'ScheduleWakeup', 'ReportFindings']) assert.ok(settings.permissions.deny.includes(tool), tool);
  for (const kept of ['Agent', 'Skill', 'Bash', 'ToolSearch', 'AskUserQuestion']) assert.ok(!settings.permissions.deny.includes(kept), kept);
  assert.strictEqual(settings.enableArtifact, false);
  assert.strictEqual(settings.disableBundledSkills, true);
  assert.strictEqual(settings.autoMemoryEnabled, false);
  assert.strictEqual(settings.env.CLAUDE_CODE_DISABLE_AUTO_MEMORY, '1');
  assert.match(settings.hooks.SessionStart[0].hooks[0].command, /brique-hook\.js" session$/);
  assert.strictEqual(settings.hooks.PreToolUse[0].matcher, 'Agent|Task|Bash|PowerShell|Edit|Write|MultiEdit');
  assert.match(settings.hooks.PreToolUse[0].hooks[0].command, /brique-hook\.js" agent$/);

  // claudeMdExcludes, given on the command line: every folder above the game, ~/.claude, both drive-letter cases,
  // never the game's own CLAUDE.md.
  const flags = JSON.parse(fs.readFileSync(path.join(p.dir, ...agents.CLAUDE_FLAGS_FILE.split('/')), 'utf8'));
  assert.strictEqual(flags.autoCompactWindow, 160000, 'the summary cap also as a setting');
  const slash = (f) => f.split('\\').join('/');
  for (const f of [path.join(home, 'CLAUDE.md'), path.join(home, 'Documents', 'CLAUDE.md'), path.join(root, 'CLAUDE.local.md'),
    path.join(home, '.claude', 'CLAUDE.md'), path.join(home, '.claude', 'rules', '**'), path.join(home, 'Documents', '.claude', 'rules', '**')]) {
    assert.ok(flags.claudeMdExcludes.includes(slash(f)), f);
  }
  const own = slash(path.join(p.dir, 'CLAUDE.md'));
  assert.ok(!flags.claudeMdExcludes.includes(own) && !flags.claudeMdExcludes.includes(own[0].toLowerCase() + own.slice(1)));
  if (/^[A-Z]:/.test(slash(home))) assert.ok(flags.claudeMdExcludes.includes(slash(home)[0].toLowerCase() + slash(path.join(home, 'CLAUDE.md')).slice(1)));
  fs.rmSync(home, { recursive: true, force: true });
});

test('Claude launch: its own conversation by id, Workflow and the other tools disallowed, settings file given', () => {
  assert.deepStrictEqual(agents.sessionArgs('claude', { sessionId: '11111111-2222-4333-8444-555555555555' }), ['--session-id', '11111111-2222-4333-8444-555555555555']);
  assert.deepStrictEqual(agents.sessionArgs('claude', { resume: true, sessionId: '11111111-2222-4333-8444-555555555555' }), ['--resume', '11111111-2222-4333-8444-555555555555']);
  assert.deepStrictEqual(agents.sessionArgs('claude', { resume: true }), ['--continue'], 'old games without ids');
  assert.deepStrictEqual(agents.sessionArgs('codex', { resume: true, sessionId: '01a19da8-831f-7091-a63b-4c51f2b5746f' }), ['resume', '01a19da8-831f-7091-a63b-4c51f2b5746f']);
  assert.deepStrictEqual(agents.sessionArgs('codex', { resume: true }), ['resume', '--last']);
  assert.deepStrictEqual(agents.sessionArgs('codex', { sessionId: 'x' }), []);
  assert.deepStrictEqual(agents.sessionArgs('gemini', { resume: true }), []);
  assert.deepStrictEqual(agents.sessionArgs('claude', { sessionId: 'bad id; rm' }), [], 'only real ids reach the command line');
  // The fake agent of the UI tests gets the same arguments.
  const saved = process.env.BRIQUE_FAKE_AGENT;
  process.env.BRIQUE_FAKE_AGENT = path.join(__dirname, 'fake-agent.js');
  try {
    const fake = agents.launchCommand('claude', { name: 'Jeu', dir: os.tmpdir() }, { resume: true, sessionId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee' });
    if (fake) assert.deepStrictEqual(fake.args.slice(-2), ['--resume', 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee']);
    delete process.env.BRIQUE_FAKE_AGENT;
    const cmd = agents.launchCommand('claude', { name: 'Jeu', dir: os.tmpdir() }, { sessionId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee' });
    if (!cmd) return; // Claude Code not installed on this PC
    const args = cmd.args.join(' ');
    assert.match(args, /--disallowedTools Workflow,Artifact,/);
    assert.match(args, /--settings \.brique\/claude-settings\.json/);
    assert.match(args, /--session-id aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee$/);
    // In its copy: the project's folders by its settings, --add-dir would ask at each start.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brique-dossiers-'));
    for (const d of ['.brique', 'equipe']) fs.mkdirSync(path.join(dir, d));
    fs.writeFileSync(path.join(dir, '.brique', 'claude-settings.json'), '{"permissions":{"allow":["mcp__Brique"]}}');
    const copy = agents.launchCommand('claude', { name: 'Jeu', dir }, { espace: 1 }).args;
    assert.ok(!copy.includes('--add-dir'));
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(dir, copy[copy.indexOf('--settings') + 1]), 'utf8')).permissions, { allow: ['mcp__Brique'], additionalDirectories: [path.join(dir, 'equipe')] });
    fs.rmSync(dir, { recursive: true });
    assert.doesNotMatch(args, /--continue/);
    assert.strictEqual(cmd.env.CLAUDE_CODE_DISABLE_WORKFLOWS, '1');
    assert.strictEqual(cmd.env.CLAUDE_CODE_DISABLE_AUTO_MEMORY, '1');
  } finally {
    if (saved) process.env.BRIQUE_FAKE_AGENT = saved; else delete process.env.BRIQUE_FAKE_AGENT;
  }
});

test('terminals: Brique\'s own Claude settings reach the agent, a parent Claude Code session\'s markers do not', () => {
  const { Terminals } = require('../src/main/terminals');
  const opened = [];
  const t = new Terminals((_file, _args, options) => { opened.push(options); return { pid: 0, onData() {}, onExit() {}, write() {}, resize() {}, kill() {} }; });
  const old = process.env.CLAUDE_CODE_ENTRYPOINT;
  process.env.CLAUDE_CODE_ENTRYPOINT = 'cli';
  try {
    t.start({ command: { file: 'x', args: [], env: { CLAUDE_CODE_DISABLE_WORKFLOWS: '1', BRIQUE_SLOT: 'abc' } }, meta: {} });
    assert.strictEqual(opened[0].env.CLAUDE_CODE_DISABLE_WORKFLOWS, '1');
    assert.strictEqual(opened[0].env.BRIQUE_SLOT, 'abc');
    assert.strictEqual(opened[0].env.CLAUDE_CODE_ENTRYPOINT, undefined);
  } finally {
    if (old === undefined) delete process.env.CLAUDE_CODE_ENTRYPOINT; else process.env.CLAUDE_CODE_ENTRYPOINT = old;
    t.killAll();
  }
});

test('guide: short, sub-agents have a budget, general-purpose is refused', () => {
  const { agentGuide, CLAUDE_AGENTS, CODEX_AGENTS, GUIDES } = require('../src/main/guide');
  const text = agentGuide({ name: 'X', description: '' });
  assert.ok(text.length < 3800, `read at every start: ${text.length}`);
  assert.match(text, /équipe|équipe\.md|equipe\.md/);
  for (const [name, agent] of Object.entries(CLAUDE_AGENTS)) {
    assert.match(agent, /^---\nname: /, name);
    assert.match(agent, /\nmaxTurns: \d+\n/, name);
    assert.doesNotMatch(agent, /undefined/, name);
  }
  for (const [name, agent] of Object.entries(CODEX_AGENTS)) assert.match(agent.config, /developer_instructions = "/, name);
  assert.match(GUIDES['equipe.md'], /equipe\/demandes\/<nom>\.json/);
  const refused = JSON.parse(hook.run('agent', JSON.stringify({ tool_name: 'Agent', tool_input: { subagent_type: 'general-purpose', prompt: 'x' } })));
  assert.strictEqual(refused.hookSpecificOutput.permissionDecision, 'deny');
  for (const name of Object.keys(CLAUDE_AGENTS)) assert.ok(refused.hookSpecificOutput.permissionDecisionReason.includes(name), name);
  assert.strictEqual(JSON.parse(hook.run('agent', JSON.stringify({ tool_name: 'Agent', tool_input: { prompt: 'x' } }))).hookSpecificOutput.permissionDecision, 'deny', 'no type = general-purpose');
  assert.strictEqual(hook.run('agent', JSON.stringify({ tool_name: 'Agent', tool_input: { subagent_type: 'brique:explorateur' } })), '');
  assert.strictEqual(hook.run('agent', JSON.stringify({ tool_name: 'TaskStop', tool_input: { task_id: 'x' } })), '', 'other tools untouched');
});

test('which conversation: the hook notes the id per agent, only when it changes', () => {
  const dir = tmpDir();
  const env = { BRIQUE_SLOT: 'case1' };
  const file = path.join(dir, '.brique', 'sessions', 'case1.json');
  assert.strictEqual(hook.noteSession({ session_id: '11111111-2222-4333-8444-555555555555', source: 'startup' }, { env, dir, now: 1 }), true);
  assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).sessionId, '11111111-2222-4333-8444-555555555555');
  assert.strictEqual(hook.noteSession({ session_id: '11111111-2222-4333-8444-555555555555' }, { env, dir, now: 2 }), false, 'unchanged');
  // /clear: a new conversation, a new id.
  hook.noteSession({ session_id: '99999999-2222-4333-8444-555555555555', source: 'clear' }, { env, dir, now: 3 });
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { sessionId: '99999999-2222-4333-8444-555555555555', at: 3, source: 'clear' });
  assert.strictEqual(hook.noteSession({ session_id: '11111111-2222-4333-8444-555555555555' }, { env: {}, dir }), false, 'outside Brique: nothing');
  assert.strictEqual(hook.noteSession({ session_id: '11111111-2222-4333-8444-555555555555' }, { env: { BRIQUE_SLOT: '../x' }, dir }), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('« Reprendre »: the chief and the helpers with unfinished work, each in its own conversation; old games resume one agent', () => {
  const home = tmpDir();
  const dir = path.join(home, 'Documents', 'Brique', 'jeu');
  fs.mkdirSync(path.join(dir, '.brique', 'sessions'), { recursive: true });
  const claudeDir = path.join(home, '.claude', 'projects', claudeFolder(path.resolve(dir)));
  fs.mkdirSync(claudeDir, { recursive: true });
  const id = (n) => `${String(n).repeat(8)}-2222-4333-8444-555555555555`;
  for (const n of [1, 2, 4, 5]) fs.writeFileSync(path.join(claudeDir, `${id(n)}.jsonl`), '{}\n');
  const oldCodex = process.env.CLAUDE_CONFIG_DIR;
  delete process.env.CLAUDE_CONFIG_DIR;
  try {
    const project = {
      dir,
      agents: [
        { slot: 'chef', agentId: 'claude', role: 'main', sessionId: id(1), startedAt: 10 },
        { slot: 'ui', agentId: 'claude', role: 'helper', teamName: 'interface', pending: true, sessionId: id(2), startedAt: 11 },
        { slot: 'fini', agentId: 'claude', role: 'helper', teamName: 'map', sessionId: id(3), startedAt: 12 },
        { slot: 'jamais', agentId: 'claude', role: 'helper', pending: true, sessionId: id(6), startedAt: 13 },
        { slot: 'crash', agentId: 'claude', role: 'helper', pending: true, sessionId: id(5), startedAt: 14, endedAt: 20 },
      ],
    };
    // After /clear the chief is in another conversation: the hook's note wins.
    fs.writeFileSync(path.join(dir, '.brique', 'sessions', 'chef.json'), JSON.stringify({ sessionId: id(4), at: 30 }));
    const { plan, keep } = records.resumePlan(project, { home });
    assert.deepStrictEqual(plan, [
      { slot: 'chef', agentId: 'claude', role: 'main', teamName: null },
      { slot: 'ui', agentId: 'claude', role: 'helper', teamName: 'interface' },
    ], 'reported, never-written and crashed helpers do not come back');
    assert.strictEqual(keep.length, 2);
    assert.deepStrictEqual(records.startSession(project, keep[0], { resume: true, home }), { resume: true, sessionId: id(4) });
    assert.deepStrictEqual(records.startSession(project, keep[1], { resume: true, home }), { resume: true, sessionId: id(2) });
    // A conversation Claude Code never wrote, or one Brique cleared without the hook seeing the new one: a new one.
    const fresh = records.startSession(project, project.agents[3], { resume: true, home });
    assert.strictEqual(fresh.resume, false);
    assert.match(fresh.sessionId, /^[0-9a-f-]{36}$/);
    assert.strictEqual(records.startSession(project, { ...keep[1], clearedAt: 40 }, { resume: true, home }).resume, false);
    assert.strictEqual(records.currentSessionId(dir, { slot: 'chef', clearedAt: 25 }), id(4), 'the note came after the clear');
    // Antigravity continues the folder's latest conversation: the chief only.
    assert.deepStrictEqual(records.startSession(project, { slot: 'a', agentId: 'agy', role: 'helper' }, { resume: true }), { resume: false, sessionId: null });
    assert.deepStrictEqual(records.startSession(project, { slot: 'a', agentId: 'agy', role: 'main' }, { resume: true }), { resume: true, sessionId: null });
    assert.deepStrictEqual(records.startSession(project, { slot: 'a', agentId: 'agy', role: 'helper', espace: 2 }, { resume: true }), { resume: true, sessionId: null });

    // A game saved by an older Brique (names only): one chief, continuing the latest conversation as before.
    const old = records.resumePlan({ dir, agents: ['claude', 'claude', 'claude', 'codex'] }, { home });
    assert.strictEqual(old.plan.length, 1);
    assert.strictEqual(old.plan[0].role, 'main');
    assert.match(old.plan[0].slot, /^[0-9a-f]{10}$/);
    assert.deepStrictEqual(records.startSession({ dir }, old.keep[0], { resume: true, home }), { resume: true, sessionId: null });
  } finally {
    if (oldCodex !== undefined) process.env.CLAUDE_CONFIG_DIR = oldCodex;
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('Codex: its own conversation is the first one begun in the game folder after it started, not claimed by another agent', () => {
  const home = tmpDir();
  const dir = path.join(home, 'jeu');
  const start = new Date(2026, 10, 2, 20, 7, 0).getTime();
  const day = path.join(home, '.codex', 'sessions', '2026', '11', '02');
  fs.mkdirSync(day, { recursive: true });
  const rollout = (hms, id, cwd) => fs.writeFileSync(path.join(day, `rollout-2026-11-02T${hms}-${id}.jsonl`),
    `${JSON.stringify({ type: 'session_meta', payload: { id, cwd } })}\n{"type":"event_msg"}\n`);
  const a = '01a19da8-831f-7091-a63b-4c51f2b5746f';
  const b = '01a19da9-0000-7091-a63b-4c51f2b5746f';
  rollout('20-06-00', '01a19d00-0000-7091-a63b-4c51f2b5746f', dir); // before it started
  rollout('20-07-02', a, dir);
  rollout('20-07-03', '01a19daa-0000-7091-a63b-4c51f2b5746f', path.join(home, 'autre')); // another folder
  rollout('20-07-09', b, dir);
  const oldHome = process.env.CODEX_HOME;
  delete process.env.CODEX_HOME;
  try {
    assert.strictEqual(records.codexSessionId(dir, start, { until: start + 60000, home }), a);
    assert.strictEqual(records.codexSessionId(dir, start, { until: start + 60000, claimed: [a], home }), b);
    assert.strictEqual(records.codexSessionId(dir, start + 3600000, { until: start + 7200000, home }), null);
    const project = { dir };
    assert.deepStrictEqual(records.startSession(project, { slot: 's', agentId: 'codex', role: 'helper', startedAt: start }, { resume: true, home, all: [] }), { resume: true, sessionId: a });
  } finally {
    if (oldHome !== undefined) process.env.CODEX_HOME = oldHome;
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('records follow the agents: closed helpers leave, a lone closed chief stays, crashes and new conversations are noted', () => {
  const root = tmpDir();
  const p = projects.create({ name: 'Equipe' }, root);
  const store = { get: (id) => projects.get(id, root), update: (id, changes) => projects.update(id, changes, root) };
  records.save(store, p.id, [
    { slot: 'chef', agentId: 'claude', role: 'main', sessionId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee' },
    { slot: 'aide', agentId: 'codex', role: 'helper', sessionId: '01a19da8-831f-7091-a63b-4c51f2b5746f' },
  ]);
  fs.mkdirSync(path.join(p.dir, '.brique', 'sessions'), { recursive: true });
  fs.writeFileSync(path.join(p.dir, '.brique', 'sessions', '0123456789.json'), '{}');
  records.patch(store, p.id, 'aide', { pending: true });
  assert.strictEqual(projects.get(p.id, root).agents[1].pending, true);
  assert.ok(!fs.existsSync(path.join(p.dir, '.brique', 'sessions', '0123456789.json')), 'notes of agents no longer listed are removed');
  // « Nouvelle conversation » on Codex: its next conversation file is the one.
  records.cleared(store, { kind: 'agent', projectId: p.id, agentId: 'codex', slot: 'aide' }, 500);
  assert.strictEqual(projects.get(p.id, root).agents[1].sessionId, undefined);
  assert.strictEqual(projects.get(p.id, root).agents[1].startedAt, 500);
  records.cleared(store, { kind: 'agent', projectId: p.id, agentId: 'claude', slot: 'chef' }, 600);
  assert.strictEqual(projects.get(p.id, root).agents[0].clearedAt, 600);
  // A crash keeps the record, ended.
  records.ended(store, { kind: 'agent', projectId: p.id, slot: 'aide' }, 700);
  assert.strictEqual(projects.get(p.id, root).agents[1].endedAt, 700);
  // A closed helper leaves; the chief closed while another agent runs passes the role on; a lone chief stays.
  records.closed(store, { kind: 'agent', projectId: p.id, slot: 'chef', role: 'main' }, { slot: 'aide' });
  assert.deepStrictEqual(projects.get(p.id, root).agents.map((r) => [r.slot, r.role]), [['aide', 'main']]);
  records.closed(store, { kind: 'agent', projectId: p.id, slot: 'aide', role: 'main' }, null, 800);
  assert.strictEqual(projects.get(p.id, root).agents[0].closedAt, 800);
  records.save(store, p.id, [...projects.get(p.id, root).agents, { slot: 'h2', agentId: 'claude', role: 'helper' }]);
  records.closed(store, { kind: 'agent', projectId: p.id, slot: 'h2', role: 'helper' });
  assert.deepStrictEqual(projects.get(p.id, root).agents.map((r) => r.slot), ['aide']);
  fs.rmSync(root, { recursive: true, force: true });
});

test('decisions.md stays short and nothing is lost: long lines and the oldest ones go whole to the archive', () => {
  const dir = tmpDir();
  const file = path.join(dir, 'memoire-ia', 'decisions.md');
  const archive = path.join(dir, '.brique', 'memoire-archive.md');
  fs.mkdirSync(path.dirname(file));
  const gotcha = `Attention : quand Brique installe une animation, ${'le rig doit être R15 et la racine ancrée pendant le film, '.repeat(8)}fin.`;
  fs.writeFileSync(file, `# Mémoire du jeu\n\nDécisions importantes, une par ligne.\n- La monnaie s'appelle Gemmes.\n- ${gotcha}\n`);
  assert.strictEqual(hook.rotateMemory(dir), true);
  let text = fs.readFileSync(file, 'utf8');
  assert.ok(text.split('\n').every((l) => l.length <= hook.MEMORY_LINE), 'every line short');
  assert.match(text, /^# Mémoire du jeu\n\nDécisions importantes/);
  assert.match(text, /La monnaie s'appelle Gemmes\./);
  assert.match(text, /- Attention : quand Brique installe une animation, .*… \(détail : \.brique\/memoire-archive\.md\)/);
  assert.ok(fs.readFileSync(archive, 'utf8').includes(gotcha), 'the whole line is in the archive');
  assert.strictEqual(hook.rotateMemory(dir), false, 'nothing more to do');

  // Too long: the oldest entries leave first, the newest stay.
  const entries = Array.from({ length: 400 }, (_, i) => `- Décision numéro ${i} : la porte ${i} s'ouvre avec la clé ${i}.`);
  fs.writeFileSync(file, `# Mémoire du jeu\n\nDécisions importantes, une par ligne.\n${entries.join('\n')}\n`);
  assert.strictEqual(hook.rotateMemory(dir), true);
  text = fs.readFileSync(file, 'utf8');
  assert.ok(text.length <= hook.MEMORY_MAX, String(text.length));
  assert.match(text, /Décision numéro 399 /);
  assert.doesNotMatch(text, /Décision numéro 0 /);
  assert.match(text, /\(Entrées plus anciennes et détails : \.brique\/memoire-archive\.md\)/);
  const all = fs.readFileSync(archive, 'utf8') + text;
  assert.ok(entries.every((e) => all.includes(e)), 'every entry is somewhere');
  // A game without a memory: nothing created.
  const empty = tmpDir();
  assert.strictEqual(hook.rotateMemory(empty), false);
  assert.ok(!fs.existsSync(path.join(empty, 'memoire-ia')));
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(empty, { recursive: true, force: true });
});

test('Claude Code\'s own memory of a game goes once into the memory, whole, and its files stay', () => {
  const home = tmpDir();
  const root = path.join(home, 'Documents', 'Brique');
  const p = projects.create({ name: 'Jexu' }, root);
  const memory = path.join(home, '.claude', 'projects', claudeFolder(path.resolve(p.dir)), 'memory');
  fs.mkdirSync(memory, { recursive: true });
  fs.writeFileSync(path.join(memory, 'MEMORY.md'), '- [Pas de 3D IA](pas-de-3d-ia-roblox.md)\n');
  fs.writeFileSync(path.join(memory, 'pas-de-3d-ia-roblox.md'), '---\nname: pas de 3D IA\ndescription: jamais generate_mesh\ntype: feedback\n---\n\nJamais generate_mesh pour le hub.\n\n**How to apply:** place 92954344949431, utiliser le Constructeur.\n');
  const old = process.env.CLAUDE_CONFIG_DIR;
  delete process.env.CLAUDE_CONFIG_DIR;
  try {
    // create() looked once already (in this PC's real home, where this test game has no memory): look again here.
    fs.rmSync(path.join(p.dir, '.brique', 'memoire-claude-importee'));
    projects.writeAgentFiles(p, home);
    const text = fs.readFileSync(path.join(p.dir, 'memoire-ia', 'decisions.md'), 'utf8');
    assert.match(text, /## Venu de Claude\n\n### pas-de-3d-ia-roblox\n\nJamais generate_mesh pour le hub\.\n\n\*\*How to apply:\*\* place 92954344949431/);
    assert.doesNotMatch(text, /description: jamais/, 'frontmatter left out');
    assert.doesNotMatch(text, /\[Pas de 3D IA\]/, 'the index is not copied');
    projects.writeAgentFiles(p, home);
    assert.strictEqual((fs.readFileSync(path.join(p.dir, 'memoire-ia', 'decisions.md'), 'utf8').match(/Venu de Claude/g) || []).length, 1, 'once');
    assert.ok(fs.existsSync(path.join(memory, 'pas-de-3d-ia-roblox.md')), 'the original stays');
  } finally {
    if (old !== undefined) process.env.CLAUDE_CONFIG_DIR = old;
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('the hook copied into a game notes the conversation at its start and keeps decisions.md short; elsewhere it leaves files alone', () => {
  const { spawnSync } = require('child_process');
  const root = tmpDir();
  const p = projects.create({ name: 'Hook' }, root);
  const long = `- ${'Une règle très détaillée sur la boutique et ses prix. '.repeat(10)}`;
  fs.appendFileSync(path.join(p.dir, 'memoire-ia', 'decisions.md'), `${long}\n`);
  const installed = path.join(p.dir, '.brique', 'hooks', 'brique-hook.js');
  const run = (file, mode, input, cwd) => spawnSync(process.execPath, [file, mode], {
    input: JSON.stringify(input), encoding: 'utf8', cwd, env: { ...process.env, BRIQUE_SLOT: 'case9', CLAUDE_PROJECT_DIR: '' },
  });
  const out = run(installed, 'session', { session_id: '12345678-2222-4333-8444-555555555555', source: 'clear' }, p.dir);
  assert.strictEqual(out.status, 0);
  assert.match(JSON.parse(out.stdout).hookSpecificOutput.additionalContext, /memoire-ia\/index\.md[\s\S]*decisions\.md/, 'the memory is given at the start');
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(p.dir, '.brique', 'sessions', 'case9.json'), 'utf8')).sessionId, '12345678-2222-4333-8444-555555555555');
  assert.ok(!fs.readFileSync(path.join(p.dir, 'memoire-ia', 'decisions.md'), 'utf8').includes(long), 'the long line went to the archive');
  assert.ok(fs.readFileSync(path.join(p.dir, '.brique', 'memoire-archive.md'), 'utf8').includes(long));
  // The same hook run from Brique's sources, in a folder with its own memory: nothing touched there.
  const other = tmpDir();
  fs.mkdirSync(path.join(other, 'memoire-ia'));
  fs.writeFileSync(path.join(other, 'memoire-ia', 'decisions.md'), `${long}\n`);
  run(path.join(__dirname, '..', 'src', 'main', 'agent-hook.js'), 'session', { session_id: '12345678-2222-4333-8444-555555555555' }, other);
  assert.strictEqual(fs.readFileSync(path.join(other, 'memoire-ia', 'decisions.md'), 'utf8'), `${long}\n`);
  assert.ok(!fs.existsSync(path.join(other, '.brique')), 'no note written outside a game');
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(other, { recursive: true, force: true });
});

test('share: the memory archive travels with the game', () => {
  const share = require('../src/main/share');
  assert.strictEqual(share.skipped('.brique/memoire-archive.md'), false);
  assert.strictEqual(share.skipped('.brique/sessions/x.json'), true);
  assert.strictEqual(share.skipped('.brique/claude-settings.json'), true);
});

// The window.brique terminal handlers on real Terminals, with a fake program behind each terminal (nothing runs).
function terminalHandlers(options = {}) {
  const { Terminals } = require('../src/main/terminals');
  const exits = [];
  const t = new Terminals(() => ({ pid: 0, onData() {}, onExit(fn) { exits.push(fn); }, write() {}, resize() {}, kill() {} }));
  const handlers = new Map();
  require('../src/main/ipc/terminals').register({
    handle: (channel, fn) => handlers.set(channel, fn),
    listen: () => {},
    prefs: { get: () => undefined },
    secrets: { get: () => null, has: () => false },
    send: () => {},
    tellAgent: () => {},
    terminals: t,
    ...options,
    mapper: { refresh: async () => {} },
    agentSessions: (projectId) => t.list((m) => m.kind === 'agent' && m.projectId === projectId).filter((s) => s.status !== 'exited'),
  });
  return { t, exits, handlers };
}

// Games in a test folder (BRIQUE_PROJECTS_ROOT), never the person's; fake agents only.
function withTestGames(root) {
  const saved = { root: process.env.BRIQUE_PROJECTS_ROOT, fake: process.env.BRIQUE_FAKE_AGENT };
  process.env.BRIQUE_PROJECTS_ROOT = root;
  process.env.BRIQUE_FAKE_AGENT = path.join(__dirname, 'fake-agent.js');
  return () => {
    for (const [key, value] of [['BRIQUE_PROJECTS_ROOT', saved.root], ['BRIQUE_FAKE_AGENT', saved.fake]]) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  };
}

test('« Reprendre » twice (double click, the PC and the tablet together): each agent starts once, never twice in its conversation', async () => {
  const root = tmpDir();
  const restore = withTestGames(root);
  const { t, exits, handlers } = terminalHandlers();
  try {
    const p = projects.create({ name: 'Donjon' }, root);
    const store = { get: (id) => projects.get(id, root), update: (id, changes) => projects.update(id, changes, root) };
    records.save(store, p.id, [
      { slot: 'chef', agentId: 'claude', role: 'main', number: 1, startedAt: 10 },
      { slot: 'aide', agentId: 'codex', role: 'helper', number: 2, teamName: 'interface', pending: true, sessionId: '01a19da8-831f-7091-a63b-4c51f2b5746f', startedAt: 11 },
    ]);
    const start = handlers.get('term:startAgent');
    const plan = handlers.get('term:resumePlan');
    const here = () => t.list((m) => m.kind === 'agent' && m.projectId === p.id);
    const soon = (promise) => Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve('attend'), 50))]);

    // The other screen asks while this one starts the agents (none is listed yet): it waits, then has nothing to start.
    const mine = await plan(p.id);
    const other = plan(p.id);
    assert.deepStrictEqual(mine.map((r) => r.slot), ['chef', 'aide']);
    assert.strictEqual(await soon(other), 'attend');
    const chief = start({ projectId: p.id, agentId: 'claude', resume: true, slot: 'chef', role: 'main' });
    // The same record started again: the agent that runs, not a second program in its conversation.
    const again = start({ projectId: p.id, agentId: 'claude', resume: true, slot: 'chef', role: 'main' });
    assert.strictEqual(again.id, chief.id);
    assert.strictEqual(again.reused, true);
    assert.strictEqual(again.status, 'starting');
    start({ projectId: p.id, agentId: 'codex', resume: true, slot: 'aide', role: 'helper', team: 'interface' });
    assert.strictEqual(here().length, 2);
    assert.strictEqual(exits.length, 2, 'two programs started');
    assert.strictEqual(handlers.get('term:resumeDone')(p.id), true);
    assert.strictEqual(await other, null);
    assert.strictEqual(here().length, 2, 'nothing started twice');
    assert.deepStrictEqual(projects.get(p.id, root).agents.map((r) => r.slot).sort(), ['aide', 'chef']);

    // An agent that stopped by itself (crash, /exit) is no longer there: its record starts again.
    exits[0]({ exitCode: 1 });
    const back = start({ projectId: p.id, agentId: 'claude', resume: true, slot: 'chef', role: 'main' });
    assert.notStrictEqual(back.id, chief.id);
    assert.ok(!back.reused);

    // All closed and the hold ended with its screen: « Reprendre » gives a plan again, right away.
    for (const s of here()) await t.kill(s.id);
    assert.ok(Array.isArray(await soon(plan(p.id))));
    handlers.get('term:resumeDone')(p.id);
    assert.strictEqual(handlers.get('term:resumeDone')('autre'), true, 'nothing held: nothing to do');
    await assert.rejects(plan('inconnu'), /Projet introuvable/);
  } finally {
    t.killAll();
    restore();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a record\'s slot never leads out of the game: dropped when read, never a path for notes; windows cannot set the agents', () => {
  const root = tmpDir();
  const dir = path.join(root, 'jeu');
  const other = path.join(root, 'autre', 'brique.json');
  fs.mkdirSync(path.dirname(other), { recursive: true });
  const otherText = JSON.stringify({ name: 'Autre', sessionId: 'bbbbbbbb-2222-4333-8444-555555555555', at: 5 });
  fs.writeFileSync(other, otherText);
  const out = '../../../autre/brique';
  // What a paired tablet could save through projects:update: a chief whose slot climbs out of .brique/sessions.
  const list = records.read({ agents: [
    { slot: '..\\..\\..\\autre\\brique', agentId: 'claude', legacy: true, role: 'main' },
    { slot: out, agentId: 'claude', role: 'main' },
    { slot: 'a/b', agentId: 'claude' },
    { slot: '..', agentId: 'claude' },
    { agentId: 'claude' },
    { slot: 'bon-1', agentId: 'codex', role: 'helper' },
    'claude',
  ] });
  assert.deepStrictEqual(list.map((r) => r.slot), ['bon-1', 'ancien-6']);
  // Even a record that was not read from the list never reads, writes or deletes a file out of the sessions folder.
  records.noteStart(dir, { slot: out }, null);
  records.noteStart(dir, { slot: out }, 'cccccccc-2222-4333-8444-555555555555');
  assert.strictEqual(fs.readFileSync(other, 'utf8'), otherText);
  assert.strictEqual(records.currentSessionId(dir, { slot: out, sessionId: 'aaaaaaaa-2222-4333-8444-555555555555' }), 'aaaaaaaa-2222-4333-8444-555555555555');
  // Notes of agents no longer listed go; a folder in there stays and does not stop the others from going.
  const sessions = path.join(dir, '.brique', 'sessions');
  fs.mkdirSync(path.join(sessions, 'dossier'), { recursive: true });
  for (const f of ['garde.json', '0123456789.json', 'ancien-3.json']) fs.writeFileSync(path.join(sessions, f), '{}');
  records.cleanSessions(dir, [{ slot: 'garde' }, { slot: out }]);
  assert.deepStrictEqual(fs.readdirSync(sessions).sort(), ['dossier', 'garde.json']);
  assert.strictEqual(fs.readFileSync(other, 'utf8'), otherText);

  // projects:update (the window and the tablet) never sets the agents: the main process alone writes them.
  const restore = withTestGames(root);
  try {
    const p = projects.create({ name: 'Donjon' }, root);
    const store = { get: (id) => projects.get(id, root), update: (id, changes) => projects.update(id, changes, root) };
    records.save(store, p.id, [{ slot: 'chef', agentId: 'claude', role: 'main' }]);
    const handlers = new Map();
    require('../src/main/ipc/projects').register({ handle: (channel, fn) => handlers.set(channel, fn), listen: () => {}, watchProject: () => {} });
    const update = handlers.get('projects:update');
    const updated = update(p.id, { description: 'Un donjon', agents: [{ slot: out, agentId: 'claude', legacy: true, role: 'main' }] });
    assert.strictEqual(updated.description, 'Un donjon');
    assert.deepStrictEqual(projects.get(p.id, root).agents.map((r) => r.slot), ['chef']);
    assert.strictEqual(update(p.id, null).id, p.id);
    assert.strictEqual(update(p.id, 'agents').id, p.id);
  } finally {
    restore();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('the AIs opened work in the project, a helper in its copy; an old copy without work is left', async () => {
  const root = tmpDir();
  const restore = withTestGames(root);
  const prefs = { get: () => undefined };
  const { Assemblage } = require('../src/main/assemblage');
  const closed = [];
  let all = null;
  const assemblage = new Assemblage({ prefs, send() {}, agentSessions: (id) => all.list((m) => m.kind === 'agent' && m.projectId === id) }, { numbers: () => [], open: async () => {}, close: async (_p, n) => { closed.push(n); return n !== 7; }, gather: async () => {} });
  const { t, handlers } = terminalHandlers({ prefs, assemblage });
  all = t;
  try {
    const p = projects.create({ name: 'Ensemble' }, root);
    const start = handlers.get('term:startAgent');
    const espace = async (opts) => (await start({ projectId: p.id, agentId: 'claude', ...opts })).meta.espace;
    assert.strictEqual(await espace({}), undefined);
    assert.strictEqual(await espace({ agentId: 'codex' }), undefined);
    assert.strictEqual(await espace({ team: 'interface' }), 1);
    records.change(projects, p.id, (list) => [...list, { slot: 'vieux', agentId: 'claude', role: 'helper', espace: 5, pausedAt: 1 }, { slot: 'encours', agentId: 'claude', role: 'helper', espace: 7, pausedAt: 1 }]);
    assert.strictEqual(await espace({ slot: 'vieux', resume: true }), undefined);
    assert.strictEqual(await espace({ slot: 'encours', resume: true }), 7);
    assert.deepStrictEqual(closed, [5, 7]);
    t.killAll();
  } finally { restore(); }
});

test('manual approval isolates the chief even with copies disabled and never falls back on failure', async () => {
  const root = tmpDir();
  const restore = withTestGames(root);
  const old = process.env.BRIQUE_ESPACES;
  process.env.BRIQUE_ESPACES = path.join(root, 'copies');
  const { Assemblage } = require('../src/main/assemblage');
  const prefs = { get: (k) => k === 'espacesValider' };
  const assemblage = new Assemblage({ prefs }, {
    numbers: () => [],
    open: async (_project, n) => { if (n !== 1) throw new Error('Git indisponible'); },
  });
  const { t, handlers } = terminalHandlers({ prefs, assemblage });
  try {
    const p = projects.create({ name: 'Validation' }, root);
    const start = handlers.get('term:startAgent');
    const chief = await start({ projectId: p.id, agentId: 'claude' });
    assert.strictEqual(chief.meta.espace, 1);
    await assert.rejects(start({ projectId: p.id, agentId: 'codex' }), /Git indisponible/);
    assert.strictEqual(t.list(() => true).length, 1);
    t.kill(chief.id);
  } finally {
    restore();
    if (old === undefined) delete process.env.BRIQUE_ESPACES; else process.env.BRIQUE_ESPACES = old;
  }
});
