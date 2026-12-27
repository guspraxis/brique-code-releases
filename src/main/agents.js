// The AI agents Brique can run. Each one is the real command-line tool from its maker,
// signed in with the person's own subscription, started inside the game folder.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { findOnPath, resolveCommand } = require('./paths');

// Claude Code tools re-sent with every action and never used here, and the ones that start runs outside Brique's sight.
const CLAUDE_OFF_TOOLS = ['Workflow', 'Artifact', 'SendFeedback', 'ScheduleWakeup', 'ReportFindings', 'RemoteTrigger', 'CronCreate', 'ListAgents'];
// Claude Code's own sub-agents: Brique's three (guide.js) take their place, with a budget.
const CLAUDE_OFF_AGENTS = ['general-purpose', 'Explore', 'Plan', 'claude-code-guide', 'statusline-setup', 'claude', 'web-fetch'].map((a) => `Agent(${a})`);
const CLAUDE_IDLE_TOOLS = ['CronDelete', 'CronList', 'DesignSync', 'EnterWorktree', 'ExitWorktree', 'PushNotification'];
// PowerShell goes too when Git's Bash is there: its text costs 3 700 tokens at every action.
function claudeOffTools({ bash = Boolean(require('./paths').gitBash()) } = {}) {
  return [...CLAUDE_OFF_TOOLS, ...CLAUDE_IDLE_TOOLS, ...CLAUDE_OFF_AGENTS, ...(bash ? ['PowerShell'] : [])];
}
// Written by projects.js: settings given on the command line, so a game folder's own settings cannot drop them.
const CLAUDE_FLAGS_FILE = '.brique/claude-settings.json';
const { RULES } = require('./linked');
const modeles = require('./modeles');
const claudeCanal = require('./canal-claude');

const AGENTS = [
  {
    id: 'claude',
    name: 'Claude Code',
    maker: 'Anthropic',
    color: '#e07a4f',
    bin: 'claude',
    // Anthropic's own installer (no Node.js needed): puts claude.exe in ~/.local/bin, which Brique searches.
    install: ['powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', 'irm https://claude.ai/install.ps1 | iex']],
    login: ['claude', ['auth', 'login']],
    status: ['claude', ['auth', 'status'], (out) => claudeStatus(out)],
    needs: ['git'],
    plan: 'Abonnement Claude Pro ou Max',
  },
  {
    id: 'codex',
    name: 'Codex',
    maker: 'OpenAI',
    color: '#4fa3e0',
    bin: 'codex',
    install: ['npm', ['install', '-g', '@openai/codex']],
    needs: ['node'],
    login: ['codex', ['login']],
    // When the browser cannot come back to the PC: a code typed on chatgpt.com (ChatGPT › Settings › Security must
    // allow « device code » sign-in).
    loginCode: ['codex', ['login', '--device-auth']],
    // `codex login` signs out first: Brique checks this before offering it.
    status: ['codex', ['login', 'status'], (out) => codexStatus(out)],
    plan: 'Abonnement ChatGPT Plus ou Pro',
  },
  {
    // Google's agent (successor of Gemini CLI for personal accounts): Google sign-in, Gemini models,
    // built-in generate_image (Nano Banana). Its app does not bring the command-line program: Google's own installer
    // puts agy.exe in %LOCALAPPDATA%\agy\bin, which Brique searches.
    id: 'agy',
    name: 'Antigravity',
    maker: 'Google',
    color: '#4f8ff7',
    bin: 'agy',
    install: ['powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', 'irm https://antigravity.google/cli/install.ps1 | iex']],
    login: ['agy', []],
    // Its models come from Google's servers: a list means a sign-in that works now (agents.js remember).
    status: ['agy', ['models'], (out) => agyStatus(out)],
    statusOnline: true,
    plan: 'Compte Google (Google AI Pro conseillé)',
  },
  {
    id: 'gemini',
    name: 'Gemini',
    maker: 'Google',
    color: '#8f7cf0',
    bin: 'gemini',
    install: ['npm', ['install', '-g', '@google/gemini-cli']],
    needs: ['node'],
    login: ['gemini', []],
    plan: 'Clé API Gemini (Google AI Studio)',
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    maker: 'SST',
    color: '#6cc48a',
    bin: 'opencode',
    // --allow-scripts: npm 12 blocks install scripts by default, and opencode-ai's postinstall puts the real program in place.
    install: ['npm', ['install', '-g', 'opencode-ai', '--allow-scripts=opencode-ai']],
    needs: ['node'],
    login: ['opencode', ['auth', 'login']],
    // « N credentials » (and « N environment variables ») of its providers: none means nothing it can work with.
    status: ['opencode', ['auth', 'list'], (out) => opencodeStatus(out)],
    plan: 'Plusieurs fournisseurs au choix',
  },
];

function byId(id) {
  return AGENTS.find((a) => a.id === id) || null;
}

// That agent's command-line tool is on this PC (« Connexions » says « Pas installé » otherwise).
function installed(agentId) {
  const a = byId(agentId);
  return Boolean(a && (process.env.BRIQUE_FAKE_AGENT || findOnPath(a.bin)));
}

function catalog() {
  return AGENTS.map((a) => ({
    id: a.id,
    name: a.name,
    maker: a.maker,
    color: a.color,
    plan: a.plan,
    needs: a.needs || [],
    installed: installed(a.id),
  }));
}

// Codex reads MCP servers from -c overrides (each value is TOML: paths go through tomlString).
// MCP servers from the person's own ~/.codex/config.toml.
// Brique's agents switch them off: duplicate tools cost tokens and confuse the agent.
// Servers added by Codex plugins cannot be switched off this way (a bare `enabled=false`
// for them makes Codex refuse to start), so only config.toml entries are listed.
function userCodexServers(configFile = path.join(os.homedir(), '.codex', 'config.toml')) {
  let text = '';
  try { text = fs.readFileSync(configFile, 'utf8'); } catch { return []; }
  const names = new Set();
  for (const match of text.matchAll(/^\[mcp_servers\.(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+))/gm)) {
    names.add(match[1] || match[2] || match[3]);
  }
  return [...names].filter((n) => n !== 'Brique' && /^[A-Za-z0-9_-]+$/.test(n));
}

// One approval setting per tool. askFirst: the shared-game mode above ("prompt" = Codex asks the person each time).
function toolApprovals(server, tools, lookTools, askFirst) {
  return tools.flatMap((tool) => ['-c', `mcp_servers.${server}.tools.${tool}.approval_mode="${!askFirst || lookTools.includes(tool) ? 'approve' : 'prompt'}"`]);
}

// A text for a Codex -c value: a TOML basic string, escaped like JSON (\\, \", \uXXXX), so a Windows path keeps its
// backslashes and may hold an apostrophe (C:\Users\D'Angelo), which a TOML literal string ('…') cannot. DEL is the one
// control character JSON leaves as it is and TOML refuses.
function tomlString(value) {
  return JSON.stringify(String(value)).replace(/\x7f/g, '\\u007f');
}

// An MCP server's environment as a TOML inline table of strings (tomlString: Windows paths kept whole).
function tomlEnv(env = {}) {
  return `{${Object.entries(env).map(([k, v]) => `${k}=${tomlString(v)}`).join(',')}}`;
}

function codexArgs({ askFirst = false, project = null, droits = 'auto' } = {}) {
  const args = [];
  for (const name of userCodexServers()) args.push('-c', `mcp_servers.${name}.enabled=false`);
  // MCP Brique (mcp-bridge.js): the copy in the game folder, on Brique's own executable. Paths as TOML basic strings.
  if (project) {
    const { briqueServer, BRIQUE_TOOLS, BRIQUE_LOOK_TOOLS, BRIQUE_TOOL_TIMEOUT_MS } = require('./projects');
    const b = briqueServer(project);
    args.push('-c', `mcp_servers.Brique.command=${tomlString(b.command)}`, '-c', `mcp_servers.Brique.args=[${tomlString(b.args[0])}]`,
      '-c', `mcp_servers.Brique.env=${tomlEnv(b.env)}`,
      '-c', `mcp_servers.Brique.tool_timeout_sec=${Math.round(BRIQUE_TOOL_TIMEOUT_MS / 1000)}`, '-c', 'mcp_servers.Brique.startup_timeout_sec=30');
    args.push(...toolApprovals('Brique', BRIQUE_TOOLS, BRIQUE_LOOK_TOOLS, askFirst));
  }
  // Read by its terminal only: on its channel, Brique answers itself (droits.js).
  args.push('-c', 'windows.sandbox="unelevated"', '-s', { plan: 'read-only', bypass: 'danger-full-access' }[droits] || 'workspace-write', '-a', { demander: 'untrusted', bypass: 'never' }[droits] || 'on-request');
  // Installs without asking; outside the project folder it still asks.
  if (!askFirst) args.push('-c', 'sandbox_workspace_write.network_access=true');
  return args;
}

// Which conversation an agent opens. Claude: its own one, by id (--session-id for a new one, --resume to continue it),
// never the folder's latest (several agents of a game then continued one conversation). Codex: `resume <id>`.
// resume without an id = the folder's latest (--continue, resume --last): games saved before Brique kept ids, Antigravity.
function sessionArgs(agentId, { resume = false, sessionId = null } = {}) {
  const id = /^(?:ses_)?[0-9a-z-]{8,64}$/i.test(String(sessionId || '')) ? String(sessionId) : null;
  if (agentId === 'claude') return id ? [resume ? '--resume' : '--session-id', id] : resume ? ['--continue'] : [];
  if (agentId === 'codex') return resume ? ['resume', id || '--last'] : [];
  if (agentId === 'agy') return resume ? (id ? ['--conversation', id] : ['--continue']) : [];
  if (agentId === 'opencode') return resume && id ? ['--session', id] : [];
  return [];
}

// « La main partout »: the person's visible folders (Bureau, Documents, Téléchargements…), never the hidden ones where
// programs keep accounts and keys.
function personalFolders(home = os.homedir()) {
  try {
    return fs.readdirSync(home, { withFileTypes: true }).filter((e) => e.isDirectory() && !/^(\.|AppData$|node_modules$)/i.test(e.name)).map((e) => path.join(home, e.name)).slice(0, 40);
  } catch { return []; }
}

// Files of these folders only, without the question « Adding a new directory » of --add-dir, asked again in each session.
function withFolders(project, additionalDirectories) {
  let settings = {};
  try { settings = JSON.parse(fs.readFileSync(path.join(project.dir, CLAUDE_FLAGS_FILE), 'utf8')); } catch { /* the folders alone */ }
  const file = '.brique/claude-dossiers.json';
  fs.writeFileSync(path.join(project.dir, file), JSON.stringify({ ...settings, permissions: { ...settings.permissions, additionalDirectories } }, null, 2));
  return file;
}

// Command that starts an agent inside a project. Its files (.brique/) are written by projects.js before.
// fresh: « Remise à zéro automatique des longues conversations » (Réglages). reglage: modeles.js.
// By its channel, Claude Code does not ask whether the folder is trusted. Its terminal asks first when the folder has
// settings that can run programs (.claude).
function claudeTrusts(project, home = os.homedir()) {
  if (require('./projects').untrustedImport(project)) return false;
  if (!fs.existsSync(path.join(project.dir, '.claude'))) return true;
  const plain = (p) => path.resolve(p).split(path.sep).join('/');
  try {
    const { projects = {} } = JSON.parse(fs.readFileSync(path.join(process.env.CLAUDE_CONFIG_DIR || home, '.claude.json'), 'utf8'));
    const yes = Object.keys(projects).filter((p) => projects[p]?.hasTrustDialogAccepted).map((p) => p.replace(/\\/g, '/').replace(/\/$/, ''));
    return yes.some((p) => plain(project.dir) === p || plain(project.dir).startsWith(`${p}/`));
  } catch { return false; }
}

function launchCommand(agentId, project, { resume = false, sessionId = null, reglage = null, reglageChanged = false, fresh = true, espace = null, partout = false, droits = 'auto' } = {}) {
  const agent = byId(agentId);
  if (!agent) return null;
  const session = sessionArgs(agent.id, { resume, sessionId });
  // Tests replace every CLI with a small fake agent script (it shows the conversation it was asked for).
  if (process.env.BRIQUE_FAKE_AGENT) return resolveCommand('node', [process.env.BRIQUE_FAKE_AGENT, agent.name, ...session, ...modeles.args(agent.id, reglage, { changed: reglageChanged, own: () => modeles.clean(), takes: () => true })]);
  const strength = modeles.args(agent.id, reglage, { changed: reglageChanged });
  let args = [];
  let guard = null;
  let canal = null;
  const own = ['equipe', 'pieces-jointes', 'memoire-ia', '.brique/guides', 'node_modules'].map((d) => path.join(project.dir, d)).filter((d) => fs.existsSync(d));
  const shared = espace ? own : [];
  const open = partout && !require('./projects').untrustedImport(project) ? personalFolders() : [];
  const more = [...shared, ...open];
  if (agent.id === 'claude') {
    args = [
      '--setting-sources', 'project',
      // Settings a project file may not set (claudeMdExcludes): passed on the command line (projects.js writes them).
      '--settings', CLAUDE_FLAGS_FILE,
      ...(project.nu ? [] : ['--mcp-config', '.brique/mcp.json']),
      '--strict-mcp-config',
      '--permission-mode', 'acceptEdits',
    ];
    // Denied in the settings too: two locks, as a Workflow run can cost hundreds of dollars.
    // The project's CLAUDE.md is the person's: Brique's rules and skills are added on the side.
    if (!project.nu) args.push('--disallowedTools', claudeOffTools().join(','), '--append-system-prompt-file', RULES, '--plugin-dir', '.brique/claude');
    // Its own copy (espaces.js): these folders are links to the project's. A project not looked at yet: Claude asks for each.
    if (more.length && require('./projects').untrustedImport(project)) args.push('--add-dir', ...more);
    else if (more.length) args[args.indexOf('--settings') + 1] = withFolders(project, [...own, ...open]);
    args.push(...strength, ...session);
    if (claudeTrusts(project)) canal = { kind: 'claude', args: [...claudeCanal.ARGS, ...args], session, resume, id: sessionId, reglage: modeles.clean(reglage), env: claudeCanal.ENV };
  } else if (agent.id === 'codex') {
    const askFirst = require('./projects').untrustedImport(project);
    args = [...session, ...strength, ...codexArgs({ askFirst, project: project.nu ? null : project, droits })];
    if (more.length) args.push('-c', `sandbox_workspace_write.writable_roots=[${more.map(tomlString).join(',')}]`);
    const said = [`Lis ${RULES} avant de commencer.`, open.length && require('./agent-hook').PARTOUT].filter(Boolean).join(' ');
    if (!project.nu) args.push('-c', `developer_instructions=${tomlString(said)}`);
    for (const [name, { description }] of project.nu ? [] : Object.entries(require('./guide').CODEX_AGENTS)) {
      args.push('-c', `agents.${name}.description=${tomlString(description)}`, '-c', `agents.${name}.config_file=${tomlString(path.join(project.dir, '.brique', 'codex', `${name}.toml`))}`);
    }
    // Its official channel (canal-codex.js): no hook there, every command is asked to Brique.
    const plain = args.filter((x, i) => !['-s', '-a'].includes(x) && !['-s', '-a'].includes(args[i - 1])).slice(session.length + strength.length);
    canal = { kind: 'codex', args: ['app-server', ...plain], resume: Boolean(session.length), id: session[1] === '--last' ? null : session[1], reglage: modeles.clean(reglage) };
    // « Tester mes IA » does without: nobody is there to accept it.
    guard = project.essai ? null : require('./garde').codexGuard({ dir: project.dir, exe: require('./projects').scriptRunner() });
    if (guard) args.push('-c', `hooks.PreToolUse=[{matcher="Bash|PowerShell",hooks=[{type="command",command=${tomlString(guard.command)},timeout=${guard.wait}}]}]`);
  } else if (agent.id === 'agy') {
    args = ['--mode', 'accept-edits', ...strength, ...session];
    // Google allows a program of its own around it by this channel: https://antigravity.google/docs/faq/
    canal = { kind: 'acp', args: ['acp'], resume, id: session[1], steer: true, reglage: modeles.clean(reglage) };
  } else if (agent.id === 'opencode') {
    args = [...strength, ...session];
    canal = { kind: 'acp', args: ['acp'], resume, id: session[1], reglage: modeles.clean(reglage), env: { OPENCODE_PERMISSION: '{"bash":"ask","edit":"ask","external_directory":"ask"}' } };
  } else if (agent.id === 'gemini') {
    args = [...strength, '--approval-mode', { demander: 'default', plan: 'plan', bypass: 'yolo' }[droits] || 'auto_edit', '--allowed-mcp-server-names', 'Brique', '-e', 'none', ...(espace ? ['--include-directories', shared.join(',')] : [])];
  }
  const command = resolveCommand(agent.bin, args);
  if (command && canal) command.canal = { ...canal, args: resolveCommand(agent.bin, canal.args).args };
  if (command && agent.id === 'claude') {
    command.env = {
      MCP_TOOL_TIMEOUT: '180000', MCP_TIMEOUT: '30000', MAX_MCP_OUTPUT_TOKENS: '10000',
      // Read before Claude Code starts: no Workflow runs, and no memory of its own outside the game (memoire-ia/ is the
      // game's memory, read by every agent and carried by a shared game).
      CLAUDE_CODE_DISABLE_WORKFLOWS: '1', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
    };
    // Turned off: the game hook never asks for a new conversation (agent-hook.js freshAt).
    if (open.length) command.env.BRIQUE_PARTOUT = open.join(path.delimiter);
    if (!fresh) command.env.BRIQUE_FRESH_AT = '0';
  }
  if (command && guard) command.env = { ...guard.env, ...(open.length ? { BRIQUE_PARTOUT: open.join(path.delimiter) } : {}) };
  // OpenCode also reads Claude Code's files: the person's own ~/.claude/CLAUDE.md and skills, and the game's
  // .claude/skills (the same guides AGENTS.md names), all re-sent with every request (22 000 characters measured on
  // 2026-11-11, OpenCode 1.19.5). Off, as the person's CLAUDE.md is for Claude Code (claudeMdExcludes).
  // Its web search is off by itself with a provider of one's own; no key needed.
  if (command && agent.id === 'opencode') command.env = { ...(command.env || {}), OPENCODE_DISABLE_CLAUDE_CODE: '1', ...(require('./projects').untrustedImport(project) ? {} : { OPENCODE_ENABLE_EXA: '1' }) };
  if (command) {
    const file = (name) => path.join(project.dir, '.brique', name);
    if (agent.id === 'opencode' && !project.nu) command.env.OPENCODE_CONFIG = file('opencode.json');
    if (agent.id === 'gemini') command.env = { ...(command.env || {}), GEMINI_CLI_SYSTEM_SETTINGS_PATH: file('gemini.json') };
  }
  return command;
}

function loginCommand(agentId, { byCode = false } = {}) {
  const agent = byId(agentId);
  if (!agent) return null;
  if (process.env.BRIQUE_FAKE_SETUP) return require('./prereqs').fakeHelper('login', agentId);
  const how = byCode && agent.loginCode ? agent.loginCode : agent.login;
  return resolveCommand(how[0], how[1]);
}

// --- Sign-in: what each CLI says, in plain facts -------------------------------------------------------------------
// { ok: true | false | null (cannot tell), compte: a few words for the account (« Claude Max 20x », « ChatGPT ») | null }.
// Never the email or the organisation name (Claude's JSON has both): Brique shows and keeps only the plan words.
const NOBODY = { ok: null, compte: null };
const OFFLINE = /ENOTFOUND|ECONN|ETIMEDOUT|no such host|dial tcp|network|unreachable|timed?[\s-]*out|deadline exceeded|connection (?:refused|reset)/i;

function claudeCompte(j) {
  const method = String(j.authMethod || '').toLowerCase();
  if (method && !/claude\.ai|oauth|subscription/.test(method)) return 'Console Anthropic (clé API)';
  const tier = String(j.planTier || '').toLowerCase();
  const sub = String(j.subscriptionType || '').toLowerCase();
  if (/max/.test(`${tier} ${sub}`)) return /20x/.test(tier) ? 'Claude Max 20x' : /5x/.test(tier) ? 'Claude Max 5x' : 'Claude Max';
  if (/enterprise/.test(sub)) return 'Claude Enterprise';
  if (/team/.test(sub)) return 'Claude Team';
  if (/\bpro\b/.test(sub)) return 'Claude Pro';
  if (/free/.test(sub)) return 'Claude gratuit';
  return 'Claude';
}

// `claude auth status` prints JSON ({ "loggedIn": true, "authMethod": "claude.ai", "subscriptionType": "max",
// "planTier": "max_20x", ... }, Claude Code 2.1.322); older ones printed words.
function claudeStatus(out) {
  const text = String(out || '');
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  let j = null;
  if (start >= 0 && end > start) { try { j = JSON.parse(text.slice(start, end + 1)); } catch { j = null; } }
  if (!j || typeof j !== 'object') {
    if (/"loggedIn"\s*:\s*true/.test(text)) return { ok: true, compte: null };
    return { ok: /"loggedIn"\s*:\s*false|not logged in|not signed in/i.test(text) ? false : null, compte: null };
  }
  if (j.loggedIn !== true) return { ok: j.loggedIn === false ? false : null, compte: null };
  return { ok: true, compte: claudeCompte(j) };
}

// `codex login status`: « Logged in using ChatGPT », « Logged in using an API key », « Not logged in ».
function codexStatus(out) {
  const text = String(out || '');
  if (/not logged in/i.test(text)) return { ok: false, compte: null };
  if (/logged in/i.test(text)) return { ok: true, compte: /api key/i.test(text) ? 'clé API OpenAI' : /chatgpt/i.test(text) ? 'ChatGPT' : null };
  return NOBODY;
}

// `agy models`: the models, or why there are none. No internet says nothing about the account.
function agyStatus(out) {
  const text = String(out || '');
  if (/^(gemini|claude|gpt)[-\w.]*\t/im.test(text)) return { ok: true, compte: 'Google' };
  if (OFFLINE.test(text)) return NOBODY;
  return { ok: /sign(?:ed)?[\s-]*in|log(?:ged)?[\s-]*in|authenticat|unauthori[sz]ed|\b401\b/i.test(text) ? false : null, compte: null };
}

// `opencode auth list`: « N credentials » (and « N environment variables » found in the environment), with colours.
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;
function opencodeStatus(out) {
  const text = String(out || '').replace(ANSI, '');
  const creds = /(\d+)\s+credentials?\b/i.exec(text);
  const envs = /(\d+)\s+environment variables?\b/i.exec(text);
  if (!creds && !envs) return NOBODY;
  const n = Number(creds ? creds[1] : 0) + Number(envs ? envs[1] : 0);
  return { ok: n > 0, compte: n > 0 ? `${n} fournisseur${n > 1 ? 's' : ''}` : null };
}

// A status reader's answer as { ok, compte } (they may still answer a plain true / false).
function normal(r) {
  if (r && typeof r === 'object') return { ok: typeof r.ok === 'boolean' ? r.ok : null, compte: r.compte || null };
  return { ok: typeof r === 'boolean' ? r : null, compte: null };
}

// A positive answer stays valid 5 minutes: the checks take from 0.4 s (Claude) to 5 s (agy models) and run before each
// drawing and each agent start.
const signedInCache = new Map();
// The last answer of each agent's check (« Connexions », « Connecte ton IA »...), « not signed in » too, kept until the
// next check: a chief's helper of another kind does not start into its sign-in menu (ipc/terminals.js teamRequest), and
// the pages show it at once while they check again. agentId -> { ok, compte, at, perdu? }
const lastLogin = new Map();
// One check per agent at a time: the pages, the guide and an agent start asking together share it.
const checking = new Map();
const signedAt = new Map(); // agentId -> when a sign-in ended: a check begun before it says nothing any more
const loginEvents = new (require('events').EventEmitter)();

// agent kind -> until when an agent's words about a lost sign-in are not told again (watchSignIns).
const quietUntil = new Map();

// A sign-in lost while an agent worked stays lost this long at most, unless a sign-in window ends well (signInDone):
// Claude's and Codex's own status read only the sign-in kept on this PC and cannot tell that a refused one works again.
// Antigravity's lists its models from Google's servers (statusOnline): its « yes » is believed at once.
const LOST_MS = 30 * 60 * 1000;

// Keeps what a check said and answers what is true now: { ok, compte, perdu? }.
function remember(agentId, r, extra = {}) {
  const before = lastLogin.get(agentId);
  const lost = before?.perdu && Date.now() - before.at < LOST_MS;
  if (lost && r.ok !== false && !extra.confirme && !byId(agentId)?.statusOnline) {
    return { ok: false, compte: before.compte || null, perdu: true };
  }
  // Signed in again after a loss: the old error lines its agents may print again (a resumed conversation redrawn)
  // are old news for an hour.
  if (r.ok === true && before?.perdu) quietUntil.set(agentId, Date.now() + 60 * 60 * 1000);
  if (r.ok === true) signedInCache.set(agentId, Date.now());
  if (r.ok === false) signedInCache.delete(agentId);
  if (typeof r.ok !== 'boolean') return { ok: null, compte: r.compte || null };
  const { confirme, ...kept } = extra;
  const now = { ok: r.ok, compte: r.compte || (r.ok ? before?.compte || null : null), at: Date.now(), ...kept };
  lastLogin.set(agentId, now);
  if (!before || before.ok !== now.ok || before.compte !== now.compte || Boolean(before.perdu) !== Boolean(now.perdu)) {
    loginEvents.emit('change', { agentId, ...now });
  }
  return { ok: now.ok, compte: now.compte, ...(now.perdu ? { perdu: true } : {}) };
}

// OpenCode with an AI on this PC (locale.js) needs no account: () => its model's name, or null.
let localModel = () => null;
function setLocalModel(fn) { localModel = fn; }
const local = (agentId) => (agentId === 'opencode' && localModel() ? { ok: true, compte: `${localModel()} sur ce PC` } : null);

// { ok, compte, perdu? } for that agent, from its own status command. fresh: the 5-minute positive answer is not trusted
// (a sign-in window watching for the end of the sign-in, « Revérifier »).
function loginInfo(agentId, { fresh = false, confirme = false } = {}) {
  const agent = byId(agentId);
  if (!agent || !agent.status) return Promise.resolve(NOBODY);
  if (local(agentId)) return Promise.resolve(local(agentId));
  if (!fresh && Date.now() - (signedInCache.get(agentId) || 0) < 5 * 60 * 1000) {
    return Promise.resolve({ ok: true, compte: lastLogin.get(agentId)?.compte || null });
  }
  if (checking.has(agentId) && !confirme) return checking.get(agentId);
  const mark = signedAt.get(agentId);
  const run = new Promise((resolve) => {
    const command = resolveCommand(agent.status[0], agent.status[1]);
    if (!command) { resolve({ ok: false, compte: null }); return; }
    execFile(command.file, command.args, { windowsHide: true, timeout: 60000 }, (err, stdout, stderr) => {
      const out = `${stdout || ''}${stderr || ''}`;
      // Killed by the timeout (busy machine, another session running): unknown, not "signed out".
      if (err && (err.killed || err.signal)) return resolve(NOBODY);
      resolve(out.trim() ? normal(agent.status[2](out)) : NOBODY);
    });
  }).then((r) => {
    if (signedAt.get(agentId) === mark) return remember(agentId, r, confirme ? { confirme: true } : {});
    const now = lastLogin.get(agentId);
    return now ? { ok: now.ok, compte: now.compte } : NOBODY;
  }).finally(() => { if (checking.get(agentId) === run) checking.delete(agentId); });
  checking.set(agentId, run);
  return run;
}

// A sign-in lost earlier is over (a new key, a sign-in window that ended well): its agents' old error lines are old
// news for an hour.
function forgetLost(agentId) {
  const before = lastLogin.get(agentId);
  if (!before?.perdu) return;
  lastLogin.delete(agentId);
  signedInCache.delete(agentId);
  quietUntil.set(agentId, Date.now() + 60 * 60 * 1000);
  loginEvents.emit('change', { agentId, ok: null, compte: before.compte || null, at: Date.now() });
}

// A sign-in window of that agent ended well (its CLI said so by ending with code 0): a sign-in lost earlier is over,
// and the account is read again. check: false in the UI tests (no real CLI), with known: what their fakes say.
function signInDone(agentId, { check = true, known = null } = {}) {
  forgetLost(agentId);
  signedInCache.delete(agentId);
  signedAt.set(agentId, {});
  if (check) return loginInfo(agentId, { fresh: true, confirme: true });
  return Promise.resolve(typeof known === 'boolean' ? remember(agentId, { ok: known, compte: null }, { confirme: true }) : NOBODY);
}

// true / false when the CLI can tell, null when it cannot.
function loginStatus(agentId, opts) {
  return loginInfo(agentId, opts).then((r) => r.ok);
}

// What the last check of that agent said, without checking again: true, false (not signed in), or null (never checked,
// or its CLI could not tell).
function knownLoginStatus(agentId) {
  if (local(agentId)) return true;
  return lastLogin.has(agentId) ? lastLogin.get(agentId).ok : null;
}

// Every agent's last known sign-in, for a page to show at once: { claude: { ok, compte, at, perdu? } }.
function knownLogins() {
  return { ...Object.fromEntries(lastLogin), ...(local('opencode') ? { opencode: local('opencode') } : {}) };
}

// fn({ agentId, ok, compte, at, perdu? }) when an agent's sign-in changes (checked, or lost while it worked).
function onLoginChange(fn) {
  loginEvents.on('change', fn);
  return () => loginEvents.off('change', fn);
}

// An agent said its sign-in expired or was refused: signed out until a check says otherwise.
function markSignedOut(agentId) {
  remember(agentId, { ok: false, compte: lastLogin.get(agentId)?.compte || null }, { perdu: true });
}

// --- A sign-in window that stopped: what its last lines mean, in plain French ---------------------------------------
// Checked in this order (a network time-out is about the network, not about the browser).
const ADVICE = [
  [/address already in use|os error 10048|EADDRINUSE|port \d+ (?:is )?(?:already )?(?:in use|busy)/i, (id) => (id === 'codex'
    ? 'Une autre connexion Codex est déjà ouverte (son port est pris). Ferme les autres fenêtres de connexion, ou prends « Connexion par code ».'
    : 'Une autre connexion est déjà ouverte (son port est pris). Ferme les autres fenêtres de connexion, puis réessaie.')],
  [/device[\s_-]*(?:code|auth)[\s\S]{0,120}(?:not enabled|disabled|not allowed)|enable device code/i,
    () => 'ChatGPT refuse la connexion par code : active « Connexion par code d’appareil » dans les réglages de sécurité de ChatGPT, puis réessaie.'],
  [/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH|getaddrinfo|network error|unable to connect|failed to fetch|fetch failed/i,
    () => 'Pas de connexion à internet, ou un pare-feu bloque la connexion : vérifie internet, puis réessaie.'],
  [/timed?\s*out|timeout/i, () => 'Le navigateur n’est pas revenu à temps. Réessaie : connecte-toi dans la page qui s’ouvre, puis clique sur « Autoriser ».'],
  [/invalid[\s_-]*(?:code|grant|authorization code)|code (?:is )?(?:invalid|expired)|expired code/i,
    () => 'Le code n’est pas le bon ou a expiré : recommence et recopie le nouveau code en entier.'],
  [/access[\s_-]*denied|user (?:denied|cancel+ed)|authorization (?:was )?(?:denied|cancel+ed)/i,
    () => 'La connexion a été refusée ou annulée dans le navigateur. Recommence et clique sur « Autoriser ».'],
  [/requires? (?:an? )?(?:claude )?(?:pro|max)|subscription (?:is )?required|not included in your plan/i,
    () => 'Ce compte n’a pas l’abonnement qu’il faut (Claude Code demande Claude Pro ou Max). Connecte un compte abonné, ou mets une clé API.'],
];
function loginAdvice(agentId, text) {
  const t = String(text || '').replace(TUI_ESCAPES, '');
  for (const [re, say] of ADVICE) if (re.test(t)) return say(agentId);
  return null;
}

// --- Agents that say, while they work, that their sign-in is gone -------------------------------------------------
// Each agent's own words, compared with escapes and whitespace removed (a TUI may move the cursor between words).
// Only an agent's own kind is read with its words: a game that handles HTTP 401 is no sign-in of Codex's.
const SIGNED_OUT = {
  claude: /Pleaserun\/login|InvalidAPIkey|OAuthtoken(?:has)?expired|"type":"authentication_error"|APIError:401\b/i,
  codex: /accesstokencouldnotberefreshed|pleaselogoutandsigninagain|refresh_token_(?:expired|reused|invalidated)|unexpectedstatus401/i,
  gemini: /APIkeynotvalid|API_KEY_INVALID/i,
  agy: /Pleasesignin(?:again)?\b|Notsignedin\b/i,
};
const TUI_ESCAPES = /\x1b\[[0-9;?<>=]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1bP[^\x1b]*\x1b\\|\x1b[NO].|\x1b[@-_]/g;
const squeezed = (s) => String(s).replace(TUI_ESCAPES, '').replace(/\s+/g, '');

// Does this text, printed by an agent of that kind, say its sign-in is gone?
function signedOutIn(agentId, text) {
  const re = SIGNED_OUT[agentId];
  return Boolean(re && re.test(squeezed(text)));
}

// The first seconds of an agent's terminal: a resumed conversation prints its old messages again, old errors too.
// (UI tests shorten it: BRIQUE_REDRAW_MS.)
const REDRAW_MS = () => Number(process.env.BRIQUE_REDRAW_MS) || 20000;

// Watches the agents' terminals (terminals.js 'data'): an agent that says its sign-in is gone is marked signed out at
// once, and onLost({ agentId, terminalId, name, number, projectId }) is called once per kind of agent per 10 minutes
// (three Claude helpers of a team failing together make one box).
function watchSignIns(terminals, onLost, { now = Date.now, pause = 2000 } = {}) {
  const waiting = new Set();
  const tails = new Map(); // terminal id -> the end of what it printed (a phrase cut between two chunks)
  terminals.on('data', ({ id, data }) => {
    const session = terminals.sessions?.get(id);
    const meta = session?.meta;
    if (!meta || meta.kind !== 'agent' || !SIGNED_OUT[meta.agentId]) return;
    const text = `${tails.get(id) || ''}${squeezed(data)}`;
    if (!SIGNED_OUT[meta.agentId].test(text)) { tails.set(id, text.slice(-300)); return; }
    tails.set(id, '');
    if (session.startedAt && now() - session.startedAt < REDRAW_MS()) return;
    if (now() < (quietUntil.get(meta.agentId) || 0) || waiting.has(id)) return;
    waiting.add(id);
    setTimeout(() => stopped(id), pause).unref?.();
  });
  // An AI may only be reading or writing these words: lost once it stops with them at the end of its screen.
  function stopped(id) {
    const session = terminals.sessions?.get(id);
    if (session?.status === 'busy') { setTimeout(() => stopped(id), pause).unref?.(); return; }
    waiting.delete(id);
    if (!session) return;
    const { meta } = session;
    const end = String(terminals.screen(id) || '').split('\n').filter((l) => l.trim()).slice(-14).join('\n');
    if (!signedOutIn(meta.agentId, end) || now() < (quietUntil.get(meta.agentId) || 0)) return;
    quietUntil.set(meta.agentId, now() + 10 * 60 * 1000);
    markSignedOut(meta.agentId);
    try { onLost({ agentId: meta.agentId, terminalId: id, name: meta.name || null, number: meta.number || null, projectId: meta.projectId || null }); } catch { /* the pages are told next time */ }
  }
  terminals.on('exit', ({ id }) => { tails.delete(id); });
}

function installCommand(agentId) {
  const agent = byId(agentId);
  if (!agent || !agent.install) return null;
  if (process.env.BRIQUE_FAKE_SETUP) return require('./prereqs').fakeHelper('install', agentId);
  return resolveCommand(agent.install[0], agent.install[1]);
}

module.exports = {
  claudeTrusts,  personalFolders,
  userCodexServers, codexArgs, AGENTS, byId, installed, catalog, launchCommand,
  loginCommand, installCommand, loginStatus, knownLoginStatus, sessionArgs, CLAUDE_OFF_TOOLS, CLAUDE_IDLE_TOOLS, claudeOffTools, CLAUDE_FLAGS_FILE,
  // Sign-in (Connexions, « Bien démarrer », « Connecte ton IA », an agent whose sign-in is gone).
  loginInfo, knownLogins, onLoginChange, markSignedOut, signInDone, forgetLost, loginAdvice, signedOutIn, watchSignIns,
  claudeStatus, codexStatus, agyStatus, opencodeStatus, setLocalModel,
};

// Gemini API keys: "AIza…" (old) or "AQ.…" (AI Studio's auth keys since May 2026, with a dot).
function looksLikeGeminiKey(key) {
  return /^(AIza[A-Za-z0-9_-]{30,}|AQ\.[A-Za-z0-9._-]{20,})$/.test(String(key || '').trim());
}

// Asks Google whether the key works (lists the models). { ok: true } / { ok: false, error } / { ok: null } when offline.
async function checkGeminiKey(key, fetchImpl = fetch) {
  try {
    const res = await fetchImpl('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', {
      headers: { 'x-goog-api-key': String(key).trim() },
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) return { ok: true };
    let reason = '';
    try { const body = await res.json(); reason = body?.error?.message || ''; } catch { /* not JSON */ }
    if (res.status === 429) return { ok: true }; // valid key, quota reached for now
    return { ok: false, error: `Google refuse cette clé (${res.status}${reason ? ` : ${reason.slice(0, 160)}` : ''}). Vérifie-la dans Google AI Studio ou crée-en une nouvelle.` };
  } catch {
    return { ok: null };
  }
}

module.exports.looksLikeGeminiKey = looksLikeGeminiKey;
module.exports.checkGeminiKey = checkGeminiKey;

// Anthropic API keys: "sk-ant-api03-…" (console.anthropic.com).
function looksLikeAnthropicKey(key) {
  return /^sk-ant-[A-Za-z0-9_-]{20,}$/.test(String(key || '').trim());
}

// Asks Anthropic whether the key works (lists the models; free). { ok: true } / { ok: false, error } / { ok: null } offline.
async function checkAnthropicKey(key, fetchImpl = fetch) {
  try {
    const res = await fetchImpl('https://api.anthropic.com/v1/models?limit=1', {
      headers: { 'x-api-key': String(key).trim(), 'anthropic-version': '2023-06-01' },
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok || res.status === 429) return { ok: true };
    if (res.status === 401 || res.status === 403) return { ok: false, error: 'Anthropic refuse cette clé. Vérifie-la sur console.anthropic.com (API Keys) ou crée-en une nouvelle.' };
    return { ok: null };
  } catch {
    return { ok: null };
  }
}

module.exports.looksLikeAnthropicKey = looksLikeAnthropicKey;
module.exports.checkAnthropicKey = checkAnthropicKey;
