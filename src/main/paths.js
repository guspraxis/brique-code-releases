// Where things live on disk: projects, CLI programs.
const fs = require('fs');
const os = require('os');
const path = require('path');

const isWin = process.platform === 'win32';

function projectsRoot() {
  if (process.env.BRIQUE_PROJECTS_ROOT) return process.env.BRIQUE_PROJECTS_ROOT;
  const docs = path.join(os.homedir(), 'Documents');
  return path.join(fs.existsSync(docs) ? docs : os.homedir(), 'Brique Code');
}

// Makes `folder`, a folder inside the game folder `gameDir`, one level at a time and never the game folder itself:
// what ends after « Supprimer ce projet » (a map reading, a test, a copy of the scripts, a drawing) fails there instead
// of bringing back a folder of the game's name with only Brique's files in it. Throws (ENOENT) when the game is gone.
function mkdirInGame(gameDir, folder) {
  const rel = path.relative(gameDir, folder);
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) throw new Error(`${folder} n’est pas dans le dossier du projet.`);
  let dir = gameDir;
  for (const part of rel.split(path.sep).filter(Boolean)) {
    dir = path.join(dir, part);
    try { fs.mkdirSync(dir); } catch (err) { if (err.code !== 'EEXIST') throw err; }
  }
  if (!fs.statSync(dir).isDirectory()) throw new Error(`${folder} n’est pas un dossier.`);
  return dir;
}

// Git for Windows' bash.exe: what Claude Code's Bash tool runs on Windows (without it, PowerShell is its only shell).
// CLAUDE_CODE_GIT_BASH_PATH is Claude Code's own setting for it. Returns the file, or null. Elsewhere: /bin/bash.
function gitBash(env = process.env) {
  const isFile = (file) => { try { return Boolean(file) && fs.statSync(file).isFile(); } catch { return false; } };
  if (!isWin) return isFile('/bin/bash') ? '/bin/bash' : null;
  const candidates = [env.CLAUDE_CODE_GIT_BASH_PATH];
  const git = findOnPath('git');
  if (git) {
    // …\Git\cmd\git.exe, …\Git\bin\git.exe or …\Git\mingw64\bin\git.exe: bash.exe is in …\Git\bin.
    let dir = path.dirname(git);
    for (let i = 0; i < 3; i += 1) {
      candidates.push(path.join(dir, 'bin', 'bash.exe'));
      dir = path.dirname(dir);
    }
  }
  for (const root of [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs')]) {
    if (root) candidates.push(path.join(root, 'Git', 'bin', 'bash.exe'));
  }
  return candidates.find(isFile) || null;
}

// The PATH Windows has now (user + machine, from the registry): a program installed after Brique started is found
// without restarting Brique. Read at most every 15 s.
let registryPath = { at: 0, dirs: [] };
function currentWindowsPath() {
  if (!isWin) return [];
  if (Date.now() - registryPath.at < 15000) return registryPath.dirs;
  const dirs = [];
  const { execFileSync } = require('child_process');
  for (const key of ['HKCU\\Environment', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment']) {
    try {
      const out = execFileSync('reg', ['query', key, '/v', 'Path'], { encoding: 'utf8', windowsHide: true, timeout: 3000 });
      const m = out.match(/Path\s+REG_(?:EXPAND_)?SZ\s+(.*)/i);
      if (m) {
        for (const d of m[1].trim().split(';')) {
          const dir = d.replace(/%([^%]+)%/g, (all, v) => process.env[v] || all).trim();
          if (dir) dirs.push(dir);
        }
      }
    } catch { /* no such value */ }
  }
  registryPath = { at: Date.now(), dirs };
  return dirs;
}

// Usual install folders of the agents (npm, Scoop, Chocolatey, mise, WinGet, OpenCode's and Bun's own installers).
function searchDirs() {
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const home = os.homedir();
  const extra = [...currentWindowsPath(), path.join(home, '.local', 'bin'), path.join(home, '.opencode', 'bin'),
    path.join(home, 'scoop', 'shims'), path.join(home, '.bun', 'bin')];
  const local = process.env.LOCALAPPDATA;
  if (local) extra.push(path.join(local, 'agy', 'bin'), path.join(local, 'mise', 'shims'), path.join(local, 'Microsoft', 'WinGet', 'Links'));
  // Git installed « from Git Bash only » (not on PATH), Node.js just installed: their usual folders.
  for (const base of [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean)) extra.push(path.join(base, 'Git', 'cmd'), path.join(base, 'GitHub CLI'), path.join(base, 'nodejs'));
  if (process.env.APPDATA) extra.push(path.join(process.env.APPDATA, 'npm'));
  if (process.env.ProgramData) extra.push(path.join(process.env.ProgramData, 'chocolatey', 'bin'));
  for (const d of extra) if (!dirs.includes(d)) dirs.push(d);
  return dirs;
}

// Programs the person showed Brique by hand (« Je l'ai déjà : le trouver »): name -> full path.
const customPaths = {};
function setCustomPaths(map = {}) {
  for (const key of Object.keys(customPaths)) delete customPaths[key];
  Object.assign(customPaths, map);
}

// A real program, not a stub: npm's opencode-ai ships a 479-byte bin/opencode.exe that its postinstall replaces with
// the real one. npm 12 blocks install scripts by default, so the stub stays (« pas compatible avec cette version de
// Windows ») and Brique used to say « Pas installé » and install it again and again.
const REAL_EXE = 1024 * 1024;
function realExe(file) {
  try { const s = fs.statSync(file); return s.isFile() && s.size > REAL_EXE; } catch { return false; }
}

// OpenCode on Windows: its own installer's opencode.exe, else the npm package (its bin once the postinstall ran,
// else the platform package's binary, the baseline build that runs on every x64 CPU), else the desktop app's CLI.
// Never the npm .cmd shim: it starts bin/opencode.exe, the stub when the postinstall did not run.
function findOpencode(dirs) {
  for (const dir of dirs) {
    const file = path.join(dir, 'opencode.exe');
    if (realExe(file)) return file;
  }
  for (const dir of dirs) {
    const pkg = path.join(dir, 'node_modules', 'opencode-ai');
    const candidates = [path.join(pkg, 'bin', 'opencode.exe')];
    for (const variant of ['opencode-windows-x64-baseline', 'opencode-windows-x64']) {
      candidates.push(path.join(pkg, 'node_modules', variant, 'bin', 'opencode.exe'), path.join(dir, 'node_modules', variant, 'bin', 'opencode.exe'));
    }
    for (const file of candidates) if (realExe(file)) return file;
  }
  for (const file of bundledCli('opencode')) if (realExe(file)) return file;
  return null;
}

function findOnPath(name) {
  const exts = isWin ? ['.exe', '.cmd', '.bat', ''] : [''];
  try { if (customPaths[name] && !isDesktopApp(name, customPaths[name]) && fs.statSync(customPaths[name]).isFile()) return customPaths[name]; } catch { /* moved: search again */ }
  if (isWin && name === 'opencode') return findOpencode(searchDirs());
  for (const dir of searchDirs()) {
    for (const ext of exts) {
      const file = path.join(dir, name + ext);
      if (isDesktopApp(name, file)) continue;
      try { if (fs.statSync(file).isFile()) return file; } catch { /* keep looking */ }
    }
  }
  for (const file of bundledCli(name)) {
    try { if (fs.statSync(file).isFile()) return file; } catch { /* not installed */ }
  }
  return null;
}

// The window of an AI's desktop app, named like its command-line program: it cannot be driven.
function isDesktopApp(name, file) {
  if (name !== 'claude' && name !== 'codex') return false;
  return /[\\/](?:WindowsApps|AnthropicClaude|Programs[\\/](?:Claude|Codex))[\\/]/i.test(file) && !/[\\/]resources[\\/]/i.test(file);
}

const subfolders = (dir) => { try { return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => path.join(dir, d.name)); } catch { return []; } };
const written = (file) => { try { return fs.statSync(file).mtimeMs; } catch { return 0; } };

// Claude's app: claude-code/<version>[/<build>]/claude.exe, the newest version first.
function claudeInApp(local, roaming) {
  const packages = subfolders(path.join(local, 'Packages')).filter((d) => /^Claude_/i.test(path.basename(d)));
  const roots = [path.join(roaming, 'Claude'), ...subfolders(path.join(local, 'Claude-Data')), ...packages.map((d) => path.join(d, 'LocalCache', 'Roaming', 'Claude'))];
  const versions = roots.flatMap((root) => subfolders(path.join(root, 'claude-code'))).filter((d) => /^\d+(\.\d+)+$/.test(path.basename(d)));
  versions.sort((a, b) => path.basename(b).localeCompare(path.basename(a), 'en', { numeric: true }));
  return versions.flatMap((dir) => [dir, ...subfolders(dir)].map((d) => path.join(d, 'claude.exe'))).filter(realExe);
}

// Codex's app copies its program to OpenAI/Codex/bin/<build>, the last one written is the one it uses.
function codexInApp(local) {
  const packages = subfolders(path.join(local, 'Packages')).filter((d) => /^OpenAI\.Codex_/i.test(path.basename(d)));
  const roots = [local, ...packages.map((d) => path.join(d, 'LocalCache', 'Local'))].map((d) => path.join(d, 'OpenAI', 'Codex', 'bin'));
  return roots.flatMap((bin) => [bin, ...subfolders(bin)].map((d) => path.join(d, 'codex.exe'))).filter(realExe).sort((a, b) => written(b) - written(a));
}

// Command-line programs shipped inside a desktop app, not on PATH.
function bundledCli(name) {
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  if (name === 'claude') return claudeInApp(local, process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'));
  if (name === 'codex') return codexInApp(local);
  if (name === 'opencode') return [path.join(local, 'Programs', 'ai.opencode.desktop', 'resources', 'opencode-cli.exe')];
  return [];
}

// Turns a program name into something node-pty can start without a visible console.
// npm puts .cmd shims on Windows; we run the JavaScript file behind them with node.exe.
function resolveCommand(name, args) {
  const found = findOnPath(name);
  if (!found) return null;
  if (!isWin || found.toLowerCase().endsWith('.exe') || !/\.(cmd|bat)$/i.test(found)) {
    return { file: found, args };
  }
  try {
    const text = fs.readFileSync(found, 'utf8');
    const match = text.match(/"%(?:~)?dp0%?\\([^"]+\.(?:js|mjs|cjs))"/i);
    if (match) {
      const script = path.join(path.dirname(found), match[1]);
      const localNode = path.join(path.dirname(found), 'node.exe');
      const node = fs.existsSync(localNode) ? localNode : findOnPath('node');
      if (node && fs.existsSync(script)) return { file: node, args: [script, ...args] };
    }
  } catch { /* fall back to cmd.exe below */ }
  // No /s: node-pty quotes a path with a space ("C:\Program Files\nodejs\npm.cmd"), and /s would make cmd strip those
  // quotes (« 'C:\Program' n'est pas reconnu », seen on a real PC with npm: every npm install of an agent failed).
  return { file: process.env.ComSpec || 'cmd.exe', args: ['/d', '/c', found, ...args] };
}

// A program was just installed (Node.js, Git): the PATH Windows has now is read again at the next look.
function clearPathCache() { registryPath = { at: 0, dirs: [] }; }

// The PATH for the programs Brique starts: its own, plus what Windows has now (a program installed while Brique runs —
// Git for Claude Code's Git Bash, Node.js for the agents — is found without restarting Brique). env: the copy of the
// environment that will be given; its PATH key keeps its own spelling (Windows has « Path »).
function withFreshPath(env) {
  if (!isWin) return env;
  const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') || 'Path';
  const dirs = String(env[key] || '').split(';').filter(Boolean);
  const seen = new Set(dirs.map((d) => d.toLowerCase().replace(/\\+$/, '')));
  for (const d of searchDirs()) {
    const k = d.toLowerCase().replace(/\\+$/, '');
    if (seen.has(k)) continue;
    try { if (!fs.statSync(d).isDirectory()) continue; } catch { continue; }
    seen.add(k);
    dirs.push(d);
  }
  env[key] = dirs.join(';');
  return env;
}

module.exports = { bundledCli, isDesktopApp, isWin, projectsRoot, mkdirInGame, gitBash, findOnPath, findOpencode, resolveCommand, setCustomPaths, searchDirs, clearPathCache, withFreshPath };
