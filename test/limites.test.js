const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { tmpDir } = require('./tmp');
const { Limites, limitIn, resetTime, usage } = require('../src/main/limites');

const NOW = new Date(2026, 11, 23, 13, 0).getTime();
const at = (...a) => new Date(...a).getTime();

test('when a limit is over, as each CLI says it', () => {
  const cases = {
    'resets 3pm (Europe/Paris)': at(2026, 11, 23, 15),
    'resets 9:30am': at(2026, 11, 24, 9, 30),
    'resets Dec 25 at 3pm': at(2026, 11, 25, 15),
    'resets Jan 2, 10am': at(2027, 0, 2, 10),
    'or try again at 3:05 PM.': at(2026, 11, 23, 15, 5),
    'try again at Dec 26th, 2026 3:05 PM.': at(2026, 11, 26, 15, 5),
    'try again in 2 days 3 hours 5 minutes.': NOW + ((51 * 60) + 5) * 60000,
    'resets in 2h 5m': NOW + 125 * 60000,
    'Access resets at 12:00 AM GMT+1.': at(2026, 11, 24),
    'resets soon': null,
  };
  for (const [text, want] of Object.entries(cases)) assert.strictEqual(resetTime(text, NOW), want, text);
});

test('only the end of the screen counts', () => {
  const screen = 'fait\n  ⎿ You’ve hit your session limit · resets 3pm (Europe/Paris)\n\n> ';
  assert.strictEqual(limitIn('claude', screen, NOW).until, at(2026, 11, 23, 15));
  assert.strictEqual(limitIn('codex', "■ You've hit your usage limit. Upgrade to Plus to continue using Codex\n(https://chatgpt.com/explore/plus), or try again in 40 minutes.", NOW).until, NOW + 40 * 60000);
  assert.strictEqual(limitIn('claude', `${screen}${'\nligne'.repeat(20)}`, NOW), null);
  assert.strictEqual(limitIn('claude', 'J’ai ajouté la limite de 5 essais', NOW), null);
});

test('an agent at its limit waits, then goes on by itself', () => {
  let now = NOW;
  let screen = 'You’ve hit your session limit · resets 3pm\n❯ 1. Stop and wait for limit to reset';
  const s = { status: 'ready', meta: { kind: 'agent', agentId: 'claude' } };
  const typed = [];
  const l = new Limites({
    send() {}, delivery: { push: (_id, t) => typed.push(t) },
    terminals: { snapshot: () => s, screen: () => screen, write: (_id, k) => typed.push(k) },
  }, { now: () => now });
  assert.strictEqual(l.check('t1'), true);
  assert.ok(l.held('t1') && l.limited('claude') && !l.limited('codex'));
  assert.strictEqual(s.meta.limite.until, at(2026, 11, 23, 15));
  l.tick();
  assert.deepStrictEqual(typed, []);
  now = at(2026, 11, 23, 15, 2);
  l.tick();
  assert.strictEqual(typed[0], '\x1b');
  assert.match(typed[1], /Continue ta demande/);
  assert.ok(!l.held('t1') && !s.meta.limite);
  // The old message, further up the screen, is not a new limit.
  screen = 'You’ve hit your session limit · resets 3pm\n> continue\nfait\n>\n?';
  assert.strictEqual(l.check('t1'), false);
  screen = 'fini';
  assert.strictEqual(l.check('t1'), false);
});

test('how much of each subscription is used', (t) => {
  const saved = process.env.CODEX_HOME;
  delete process.env.CODEX_HOME;
  t.after(() => { if (saved !== undefined) process.env.CODEX_HOME = saved; });
  const home = tmpDir('brique-limites-');
  const day = path.join(home, '.codex', 'sessions', '2026', '12', '23');
  fs.mkdirSync(day, { recursive: true });
  const line = (used) => JSON.stringify({ type: 'event_msg', payload: { type: 'token_count', rate_limits: { primary: { used_percent: used, resets_at: NOW / 1000 + 600 }, secondary: { used_percent: 12, resets_at: NOW / 1000 - 60 } } } });
  fs.writeFileSync(path.join(day, 'rollout-a.jsonl'), `${line(30)}\n${line(41.6)}\n{"cut`);
  fs.writeFileSync(path.join(home, '.brique-limites.json'), JSON.stringify({ five: { used: 80, until: NOW / 1000 + 60 }, at: NOW }));
  const u = usage({ home, root: home, now: NOW });
  assert.strictEqual(u.codex.five.used, 42);
  assert.strictEqual(u.codex.week.used, 0); // over since
  assert.strictEqual(u.claude.five.used, 80);
  assert.strictEqual(u.claude.week, null);
});
