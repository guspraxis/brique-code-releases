// « Aperçu »: the person's site running on this PC, shown in Brique. Its own dev command, or its index.html.
const fs = require('fs');
const http = require('http');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');
const { place } = require('./fichiers');
const { projectCommands } = require('./commands');
const { cleanEnv, stopTree } = require('./espaces');

const TAIL = 20000;
const TYPES = { html: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', ico: 'image/x-icon', woff2: 'font/woff2', wasm: 'application/wasm', mp3: 'audio/mpeg', mp4: 'video/mp4' };
const ADDRESS = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):\d+[^\s'"<>)]*/;

function needs(dir) {
  try {
    const { dependencies, devDependencies } = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    return Object.keys({ ...dependencies, ...devDependencies }).length > 0;
  } catch { return false; }
}

// What to run: { command } or { folder } (a plain site), null when there is nothing to show.
function plan(dir) {
  const command = projectCommands(dir).find((c) => c.label === 'Lancer')?.command;
  if (command) {
    const tool = command.split(' ')[0];
    const missing = tool !== 'python' && !fs.existsSync(path.join(dir, 'node_modules')) && needs(dir);
    return { command: `${missing ? `${tool} install && ` : ''}${command}` };
  }
  const folder = ['', 'public', 'dist', 'site', 'src'].find((f) => fs.existsSync(path.join(dir, f, 'index.html')));
  return folder === undefined ? null : { folder: path.join(dir, folder) };
}

// An app made with Electron: the port that lets the AI see and use its window (yeux.js), on this PC only.
function electronApp(dir) {
  try {
    const { scripts = {} } = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    return /^electron(\s+\S+)*$/.test(scripts.dev || scripts.start || '');
  } catch { return false; }
}
const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

function serve(folder) {
  const server = http.createServer((req, res) => {
    // Another site open in a browser cannot read it under a name of its own.
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || '')) { res.writeHead(403).end(); return; }
    let file;
    try {
      file = place(folder, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, ''));
      if (path.relative(folder, file).split(path.sep).some((p) => p.startsWith('.') && p !== '..')) throw new Error('hidden');
      if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
      const data = fs.readFileSync(file);
      res.writeHead(200, { 'Content-Type': `${TYPES[path.extname(file).slice(1).toLowerCase()] || 'application/octet-stream'}; charset=utf-8`, 'Cache-Control': 'no-store' }).end(data);
    } catch { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Page introuvable'); }
  });
  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

class Apercu {
  // keys(project): the API keys its program gets (cles.js). hide(text): the same text without them.
  constructor({ send = () => {}, keys = () => ({}), hide = (t) => t } = {}) {
    Object.assign(this, { send, keys, hide });
    this.running = new Map(); // project id -> { url, command, output, child | server }
  }

  state(projectId) {
    const r = this.running.get(projectId);
    return r ? { on: !r.over, url: r.url || null, command: r.command || null, output: r.output || '', code: r.code, pid: r.child?.pid, port: r.port } : { on: false, output: '' };
  }

  changed(projectId) { this.send('apercu:changed', { projectId, ...this.state(projectId) }); }

  async start(project) {
    this.stop(project.id);
    const what = plan(project.dir);
    if (!what) throw new Error('Rien à montrer pour l’instant : il faut un index.html, ou une commande « dev » ou « start » dans package.json. Demande à une IA de la préparer.');
    const r = { command: what.command, output: '' };
    this.running.set(project.id, r);
    if (what.folder) {
      r.server = await serve(what.folder);
      r.url = `http://127.0.0.1:${r.server.address().port}/`;
    } else {
      if (/^npm run |&& npm run /.test(what.command) && electronApp(project.dir)) {
        r.port = await freePort();
        what.command += ` -- --remote-debugging-port=${r.port}`;
      }
      r.child = spawn(what.command, { cwd: project.dir, shell: true, windowsHide: true, env: { ...cleanEnv(), ...this.keys(project), BROWSER: 'none' }, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
      const said = (d) => {
        r.output = this.hide(r.output + String(d).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')).slice(-TAIL);
        if (!r.url) r.url = ADDRESS.exec(r.output)?.[0].replace(/\/\/(0\.0\.0\.0|\[::1?\])/, '//localhost') || null;
        clearTimeout(r.timer);
        r.timer = setTimeout(() => this.changed(project.id), 150);
      };
      r.child.stdout.on('data', said);
      r.child.stderr.on('data', said);
      r.child.on('error', (err) => said(err.message));
      r.child.on('close', (code) => { r.over = true; r.code = code; r.url = null; if (this.running.get(project.id) === r) this.changed(project.id); });
    }
    this.changed(project.id);
    return this.state(project.id);
  }

  stop(projectId) {
    const r = this.running.get(projectId);
    if (!r) return;
    this.running.delete(projectId);
    clearTimeout(r.timer);
    r.server?.close();
    r.server?.closeAllConnections?.();
    if (r.child && !r.over) stopTree(r.child);
    this.changed(projectId);
  }

  stopAll() { for (const id of [...this.running.keys()]) this.stop(id); }
}

module.exports = { Apercu, plan, ADDRESS };
