// Éco, Normal, À fond: the model and the thinking of an agent, chosen at its start and changeable later.
// Only names each program keeps up to date itself (« sonnet », « flash »…), never a version. Normal: the account's own model.
const { execFileSync } = require('child_process');
const { resolveCommand } = require('./paths');

const MODES = ['eco', 'normal', 'fond'];
const isMode = (mode) => MODES.includes(mode);
// The agents that go on with their conversation when their mode changes (agent-records.js startSession).
const CHANGEABLE = ['claude', 'codex', 'agy'];

const ARGS = {
  claude: { eco: ['--model', 'sonnet', '--effort', 'low'], normal: [], fond: ['--model', 'opus', '--effort', 'xhigh'] },
  codex: { eco: ['-c', 'model_reasoning_effort="low"'], normal: ['-c', 'model_reasoning_effort="medium"'], fond: ['-c', 'model_reasoning_effort="high"'] },
  agy: { eco: ['--effort', 'low'], normal: [], fond: ['--effort', 'high'] },
  gemini: { eco: ['-m', 'flash'], normal: [], fond: ['-m', 'pro'] },
};

// Older Antigravity versions refuse to start with --effort.
let agyEffort = null;
function agyTakesEffort() {
  if (agyEffort === null) {
    const c = resolveCommand('agy', ['--help']);
    try { agyEffort = Boolean(c) && /--effort\b/.test(execFileSync(c.file, c.args, { encoding: 'utf8', timeout: 5000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })); } catch (err) {
      agyEffort = /--effort\b/.test(`${err.stdout || ''}${err.stderr || ''}`);
    }
  }
  return agyEffort;
}

// changed: the conversation was in another mode (Claude Code goes on with the model it had, unless told).
function modeArgs(agentId, mode, { changed = false, takesEffort = agyTakesEffort } = {}) {
  const args = ARGS[agentId]?.[isMode(mode) ? mode : 'normal'] || [];
  if (agentId === 'claude' && changed && !args.includes('--model')) return ['--model', 'default', ...args];
  if (agentId === 'agy' && args.length && !takesEffort()) return [];
  return args;
}

// The chief's helpers work one step below it: small, precise tasks, several at once.
const helperMode = (mode) => (mode === 'fond' ? 'normal' : 'eco');

const chosenMode = (prefs) => (isMode(prefs.get('mode')) ? prefs.get('mode') : 'normal');

module.exports = { MODES, CHANGEABLE, isMode, modeArgs, helperMode, chosenMode };
