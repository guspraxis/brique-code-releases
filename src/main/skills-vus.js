// Which skills each installed AI really sees: asked to its own program (no request leaves, nothing is spent), in a small
// project of Brique's, with the options Brique starts it with.
const fs = require('fs');
const path = require('path');
const agents = require('./agents');
const competences = require('./competences');
const { SKILLS } = require('./guide');
const { run, talk, said } = require('./programme');

const VERSION = require('../../package.json').version;
const names = (text, wanted) => wanted.filter((id) => new RegExp(`(^|[^\\w-])${id.replace(/[.]/g, '\\.')}(?![\\w-])`, 'm').test(text));

const SEES = {
  claude: (dir, wanted, env) => talk(run('claude', ['-p', '--setting-sources', 'project', '--plugin-dir', '.brique/claude', '--no-session-persistence', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'], { cwd: dir, env }), (m) => {
    if (m.type !== 'control_response') return null;
    return names((m.response?.response?.commands || []).map((c) => c.name).join('\n'), wanted);
  }, [{ type: 'control_request', request_id: 'skills', request: { subtype: 'initialize' } }]),
  codex: (dir, wanted) => talk(run('codex', ['app-server'], { cwd: dir }), (m) => (m.id === 2 ? names((m.result?.data || []).flatMap((d) => d.skills || []).filter((s) => s.enabled !== false).map((s) => s.name).join('\n'), wanted) : null), [
    { id: 1, method: 'initialize', params: { clientInfo: { name: 'brique-code', title: 'Brique Code', version: VERSION }, capabilities: null } }, { method: 'initialized' },
    { id: 2, method: 'skills/list', params: { cwds: [dir] } },
  ]),
  gemini: async (dir, wanted, env) => names(await said(run('gemini', ['skills', 'list'], { cwd: dir, env: { ...env, GEMINI_CLI_TRUST_WORKSPACE: 'true' }, errors: true })), wanted),
  opencode: async (dir, wanted) => names(await said(run('opencode', ['debug', 'skill'], { cwd: dir, env: { OPENCODE_DISABLE_CLAUDE_CODE: '1' } })), wanted),
  // It has no command for that: the files are where it says it looks.
  agy: async (dir, wanted) => wanted.filter((id) => fs.existsSync(path.join(SKILLS[id] ? path.join(dir, '.agents', 'skills') : competences.agySkills(), id, 'SKILL.md'))),
};

// [{ id, name, vus, manque, erreur, fichiers }]
async function check(dir, { env = () => ({}), sees = SEES, installed = agents.catalog().filter((a) => a.installed) } = {}) {
  const mine = competences.list();
  const wanted = [...Object.keys(SKILLS), ...mine.map((s) => s.id)];
  // Its name may differ from its folder's.
  const called = new Map(mine.map((s) => [s.name, s.id]));
  return Promise.all(installed.filter((a) => sees[a.id]).map(async (a) => {
    const base = { id: a.id, name: a.name, fichiers: a.id === 'agy' };
    try {
      const got = await sees[a.id](dir, [...new Set([...wanted, ...called.keys()])], env(a.id));
      const vus = new Set(got.map((n) => called.get(n) || n));
      return { ...base, vus: wanted.filter((id) => vus.has(id)), manque: wanted.filter((id) => !vus.has(id)) };
    } catch (err) { return { ...base, vus: [], manque: [], erreur: err.message }; }
  }));
}

module.exports = { check, SEES, names };
