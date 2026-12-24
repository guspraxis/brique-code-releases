// Codex's guard: the stop Claude Code already has before a dangerous command (agent-hook.js askReason). Codex's hooks can only
// refuse, so the hook itself asks the person in Brique. Codex wants the person's trust for a hook, once: its command
// and its place never change, whatever the project.
const fs = require('fs');
const path = require('path');

const WAIT_S = 3600;

function put(file, text, mode) {
  try { if (fs.readFileSync(file, 'utf8') === text) return; } catch { /* new */ }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, { mode });
}

// { command, env } for agents.js, or null when Brique's bridge is not there.
function codexGuard({ dir, exe, bridge = process.env.BRIQUE_PONT_FILE, windows = process.platform === 'win32' }) {
  if (!bridge) return null;
  const home = path.join(path.dirname(bridge), 'garde');
  put(path.join(home, 'brique-hook.js'), fs.readFileSync(path.join(__dirname, 'agent-hook.js'), 'utf8'));
  // Brique's own program is only Node.js with this variable, which Codex's commands must not get. The path comes by a
  // variable too: a .cmd file cannot hold an accent.
  const file = path.join(home, windows ? 'garde.cmd' : 'garde.sh');
  put(file, windows ? '@set ELECTRON_RUN_AS_NODE=1\r\n@"%BRIQUE_NODE%" "%~dp0brique-hook.js" codex\r\n' : '#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec "$BRIQUE_NODE" "$(dirname "$0")/brique-hook.js" codex\n', 0o755);
  return { command: `"${file}"`, wait: WAIT_S, env: { BRIQUE_PONT: bridge, BRIQUE_NODE: exe, BRIQUE_DOSSIER: dir } };
}

module.exports = { codexGuard, WAIT_S };
