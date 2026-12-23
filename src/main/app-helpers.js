// Small helpers shared by main.js and the window.brique handlers (src/main/ipc/).
const path = require('path');
const fs = require('fs');
const { projectsRoot } = require('./paths');

// Agents are named by a tag (claude-1, codex-2...) in request files and team messages.
const tagOf = (meta) => `${meta.agentId}-${meta.number}`;

// Which agent a note of Brique goes to (main.js sessionFor). sessions: the game's agent terminals, stopped ones too.
// The agent with that tag when it runs, else the chief. A chief that stopped by itself (crash, usage limit) and waits
// for « Relancer » keeps its notes (delivery.js waits, then moves them to the new terminal): a helper never gets a
// note meant for the chief. Nobody is chief: the first agent running.
function pickSession(sessions, tag) {
  const live = sessions.filter((s) => s.status !== 'exited');
  return live.find((s) => tagOf(s.meta) === tag)
    || live.find((s) => s.meta.role === 'main')
    || sessions.find((s) => s.status === 'exited' && s.meta.role === 'main')
    || live[0] || null;
}

// Claude settings: API key (yes / no only), daily limit in dollars (0 = none), automatic fresh conversation
// for long ones (on unless turned off, fresh-conversation.js).
// ctx: the context of context.js (its preferences and saved keys, read now).
function claudeSettings(ctx) {
  const { prefs, secrets } = ctx;
  return {
    key: secrets.has('anthropic'),
    limiteJour: Number(prefs.get('limiteJour')) || 0,
    fresh: prefs.get('claudeFresh') !== false,
    // The subscription Claude Code is signed in with ('pro', 'max20'…, null when unknown): Pro gets the settings that
    // make its limit last (accounts.js).
    plan: require('./claude-plan').claudePlan(),
  };
}

// The game hooks read the daily limit and the automatic fresh conversation from the folder of every game
// (agent-hook.js budget()) at each request: a change reaches the agents already running too. Written only when it
// changes, since those running agents read it at every request.
function writeBudget(ctx) {
  try {
    const { limiteJour, fresh } = claudeSettings(ctx);
    const file = path.join(projectsRoot(), '.brique-budget.json');
    const text = JSON.stringify({ limiteJour, fresh });
    try { if (fs.readFileSync(file, 'utf8') === text) return; } catch { /* first time */ }
    fs.mkdirSync(projectsRoot(), { recursive: true });
    fs.writeFileSync(file, text);
  } catch { /* no limit file: no limit */ }
}

module.exports = { tagOf, pickSession, claudeSettings, writeBudget };
