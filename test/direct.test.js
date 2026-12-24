// What an AI writes and asks, live (../src/main/direct.js), and Codex's guard (../src/main/garde.js).
const { test } = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { Direct, codexWriting } = require('../src/main/direct');
const { codexGuard } = require('../src/main/garde');
const { McpBridge } = require('../src/main/mcp-bridge');

test('the text comes line by line, and leaves once the conversation has it', () => {
  const d = new Direct();
  const wrote = (message_id, delta, final) => d.hook('t1', { hook_event_name: 'MessageDisplay', message_id, delta, final }, () => {});
  wrote('a', 'Voici **un** plan.\n');
  wrote('a', '- le premier point\n', true);
  assert.strictEqual(d.writing('t1', ['Voici un autre texte']), 'Voici **un** plan.\n- le premier point\n');
  assert.strictEqual(d.writing('t1', ['Voici **un** plan.\n\n- le premier point']), '');
  wrote('a', 'début');
  wrote('b', 'suite');
  assert.strictEqual(d.writing('t1'), 'suite', 'a new message');
  d.hook('t1', { hook_event_name: 'MessageDisplay', message_id: 'c', delta: 'aide', agent_id: 'x' }, () => {});
  assert.strictEqual(d.writing('t1'), 'suite', 'a sub-agent stays out');
});

test('questions: one after the other, the first answer counts', () => {
  const held = [];
  const d = new Direct({ hold: (id, on) => held.push(on) });
  const got = [];
  const ask = (command, rules) => d.hook('t1', { hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command }, permission_suggestions: rules }, (x) => got.push(x));
  ask('npm i', [{ type: 'addRules', rules: [], behavior: 'allow', destination: 'localSettings' }]);
  const gone = ask('ls /');
  const q = d.question('t1');
  assert.deepStrictEqual(q.options.map((o) => o[0]), ['oui', 'toujours', 'non']);
  d.answer('t1', q.key, { option: 'toujours' });
  assert.strictEqual(got[0].hookSpecificOutput.decision.updatedPermissions[0].destination, 'session');
  assert.throws(() => d.answer('t1', q.key, { option: 'oui' }), /n’attend plus/);
  assert.strictEqual(d.question('t1').detail, 'ls /');
  gone();
  assert.strictEqual(d.question('t1'), null);
  assert.strictEqual(got.length, 1, 'answered in its terminal: nothing to say');
  assert.deepStrictEqual(held, [true, true, true, false]);
  ask('ls');
  d.forget('t1');
  assert.strictEqual(got[1], null, 'closed: the hook is let go');
});

test('Codex: what it is writing, read on its screen', () => {
  const foot = '\n\n› Ask Codex to do anything\n\n  GPT · ~/site\n  ← for agents · esc to interrupt';
  assert.strictEqual(codexWriting(`› bonjour\n\n• Voici une réponse assez\n  longue.\n\n  • un point\n  • un autre${foot}`), 'Voici une réponse assez longue.\n\n- un point\n- un autre');
  assert.strictEqual(codexWriting(`› bonjour\n\n• Ran npm test\n  └ ok${foot}`), '');
  assert.strictEqual(codexWriting(`› bonjour${foot}`), '');
  assert.strictEqual(codexWriting(`  la suite d’un long\n  texte${foot}`), '… la suite d’un long texte');
  assert.strictEqual(codexWriting('• Fini.\n\n› Ask Codex to do anything\n\n  ? for shortcuts'), '');
});

test('Codex: a dangerous command waits for the person, the others go', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brique garde é-'));
  const file = path.join(dir, 'pont-mcp.json');
  const direct = new Direct();
  const bridge = new McpBridge({ projects: {}, direct, file });
  await bridge.start();
  try {
    const guard = codexGuard({ dir, exe: process.execPath, bridge: file });
    const run = (command) => new Promise((resolve) => {
      // The way Codex starts a hook: its command line, in the shell.
      const child = process.platform === 'win32'
        ? spawn(process.env.ComSpec, ['/C', `"${guard.command}"`], { cwd: dir, env: { ...process.env, ...guard.env, BRIQUE_TERM_ID: 't7' }, windowsVerbatimArguments: true })
        : spawn('/bin/sh', ['-c', guard.command], { cwd: dir, env: { ...process.env, ...guard.env, BRIQUE_TERM_ID: 't7' } });
      let out = '';
      child.stdout.on('data', (d) => { out += d; });
      child.stderr.on('data', (d) => { out += d; });
      child.on('close', () => resolve(out));
      child.stdin.end(JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, cwd: dir }));
    });
    assert.strictEqual(await run('npm test'), '');
    const click = async (choice) => {
      while (!direct.question('t7')) await new Promise((r) => setTimeout(r, 20));
      const q = direct.question('t7');
      direct.answer('t7', q.key, choice);
      return q;
    };
    const [yes, q] = await Promise.all([run('rm -rf photos-été'), click({ option: 'oui' })]);
    assert.strictEqual(yes, '');
    assert.ok(q.detail === 'rm -rf photos-été' && /supprime un dossier entier/.test(q.why), JSON.stringify(q));
    const [no] = await Promise.all([run('rm -rf photos-été'), click({ option: 'non', text: 'garde-les' })]);
    const said = JSON.parse(no).hookSpecificOutput;
    assert.ok(said.permissionDecision === 'deny' && said.permissionDecisionReason.includes('garde-les'), no);
    fs.rmSync(file);
    assert.match(await run('rm -rf photos'), /"deny".*Personne n’a pu répondre/, 'Brique away: refused');
  } finally {
    bridge.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('what Brique starts: Claude’s live hooks, Codex’s guard, none for « Tester mes IA »', (t) => {
  const { hooks } = JSON.parse(JSON.stringify({ hooks: require('../src/main/projects').liveHooks(4321) }));
  assert.strictEqual(hooks.PermissionRequest[0].hooks[0].url, 'http://127.0.0.1:4321/direct');
  assert.ok(!JSON.stringify(hooks).includes('token') && hooks.MessageDisplay[0].hooks[0].headers['x-brique-pont'] === '$BRIQUE_JETON', 'no secret in the project');
  assert.deepStrictEqual(require('../src/main/projects').liveHooks(''), {});
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brique-garde-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const [one, two] = ['a', 'b'].map((p) => codexGuard({ dir: path.join(dir, p), exe: `/x/${p}`, bridge: path.join(dir, 'pont.json') }));
  assert.strictEqual(one.command, two.command, 'one trust for every project');
  assert.strictEqual(codexGuard({ dir, exe: 'x', bridge: '' }), null);
});
