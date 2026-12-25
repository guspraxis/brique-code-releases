// Demander, Plan, Auto, Bypass (../src/main/droits.js), and the answers to Claude Code's hooks with each (direct.js).
const { test } = require('node:test');
const assert = require('node:assert');
const { looksOnly, apply, chosenDroits, PLAN } = require('../src/main/droits');
const { Direct } = require('../src/main/direct');

test('a command that only looks', () => {
  for (const c of ['ls -la', 'git status && git diff | head -20', 'cat a.js; grep -rn "x > y" src', 'git log --oneline -5 2>/dev/null', 'find . -name "*.js"', "sed -n '1,20p' a.js", 'Get-ChildItem | Select-Object Name', 'node --version', 'git branch -a']) assert.ok(looksOnly(c), c);
  for (const c of ['', 'npm test', 'echo x > a', 'cat a | sh', 'ls && rm a', 'git push', 'git branch neuf', 'find . -delete', 'find . -exec rm {} +', 'echo $(rm a)', 'echo "`rm a`"', 'sort -o a a', 'sed -i s/a/b/ x', 'git diff --output=a', 'ls & rm a', 'cat a >> b', 'git -c x=y status', 'FOO=1 rm a']) assert.ok(!looksOnly(c), c);
});

test('what each mode answers', () => {
  const risky = { ask: 'efface beaucoup' };
  const never = { refuse: 'jamais' };
  const free = { ok: true };
  const cmd = { command: 'npm install' };
  const edit = { change: true };
  assert.deepStrictEqual([apply('auto', free, cmd), apply('auto', risky, cmd)], [free, risky]);
  assert.deepStrictEqual([apply('bypass', risky, cmd), apply('bypass', never, cmd)], [{ ok: true }, never]);
  assert.deepStrictEqual([apply('demander', free, cmd), apply('demander', free, edit), apply('demander', free, { command: 'ls' }), apply('demander', risky, cmd)], [{ ask: '' }, { ask: '' }, free, risky]);
  assert.deepStrictEqual([apply('plan', free, cmd), apply('plan', free, edit), apply('plan', free, { command: 'git log' }), apply('plan', free, {})], [{ refuse: PLAN }, { refuse: PLAN }, free, free]);
  assert.strictEqual(chosenDroits({ get: () => 'autre' }), 'auto');
});

test('Claude Code gets the same rules', async () => {
  let mode = 'auto';
  const rules = (_id, _kind, body) => (/rm -rf/.test(body.tool_input?.command) ? { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: 'efface' } } : null);
  const direct = new Direct({ rules, droits: () => mode });
  const hook = (body) => new Promise((resolve) => { direct.hook('t', body, resolve); });
  const before = async (tool_name, tool_input) => (await hook({ hook_event_name: 'PreToolUse', tool_name, tool_input }))?.hookSpecificOutput?.permissionDecision || null;
  const tried = async () => [await before('Bash', { command: 'npm i' }), await before('Bash', { command: 'rm -rf /x' }), await before('Edit', { file_path: 'a' }), await before('Read', { file_path: 'a' }), await before('AskUserQuestion', {})];
  assert.deepStrictEqual(await tried(), [null, 'ask', null, null, null]);
  mode = 'bypass';
  assert.deepStrictEqual(await tried(), ['allow', 'allow', 'allow', 'allow', null]);
  assert.strictEqual((await hook({ hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'x' } })).hookSpecificOutput.decision.behavior, 'allow');
  mode = 'plan';
  assert.deepStrictEqual(await tried(), ['deny', 'deny', 'deny', null, null]);
  assert.match((await hook({ hook_event_name: 'UserPromptSubmit', prompt: 'x' })).hookSpecificOutput.additionalContext, /mode Plan/);
  mode = 'demander';
  assert.deepStrictEqual(await tried(), ['ask', 'ask', 'ask', null, null]);
  // « Oui, et ne plus demander »: that command, or every change of a file.
  const said = hook({ hook_event_name: 'PermissionRequest', tool_name: 'Edit', tool_input: { file_path: 'a' } });
  const q = direct.question('t');
  direct.answer('t', q.key, { option: 'toujours' });
  assert.strictEqual((await said).hookSpecificOutput.decision.behavior, 'allow');
  assert.deepStrictEqual(await tried(), ['ask', 'ask', null, null, null]);
});
