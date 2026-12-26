// "Accès depuis la tablette": Brique's own window, served as a web page to the person's other devices.
// Safety, in layers:
// - off until the person turns it on, on the PC only;
// - listens only on the Tailscale address (private, encrypted network of the person's own devices), never on
//   the Wi-Fi or the internet, and drops any request that does not come from a Tailscale address;
// - a new device needs a one-time code shown on the PC (10 minutes; 5 wrong tries lock that device out for 15 minutes,
//   tries only count while a code is shown), then keeps a random token in an HttpOnly cookie; Brique stores only its
//   hash and the PC can remove any device at once;
// - Host and Origin checks plus a custom header against other sites and DNS rebinding;
// - PC-only actions (keys, clipboard, file windows, this very setting) are refused from a device.
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { EventEmitter } = require('events');

const PORT = 47625;
const CODE_MINUTES = 10;
const MAX_TRIES = 5;
const LOCK_MINUTES = 15;
const DEVICE_DAYS = 60;
const MAX_BODY = 40 * 1024 * 1024;
const COOKIE = 'brique_appareil';
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

// Channels a device may never call: they act on the PC itself (keys, clipboard, file windows, Explorer) or on
// this remote access.
const PC_ONLY = [
  // The PC's clipboard: never read from a device, nor written over (a device copies on itself, xterms.js copyHere).
  /^taches:(mission|propose)$/, /^remote:/, /^secrets:/, /^clipboard:/, /^attach:fromClipboard$/, /^app:openExternal$/,
  /^projects:(reveal|export|exportAll|import|openFolder)$/, /^agents:(locate|canal)$/, /^whisper:install$/,
  // Deleting a game stops its agents and fills the PC's Recycle Bin, clearing its history too: decided in front of the
  // PC (only its Recycle Bin gives them back).
  /^projects:remove$/, /^fil:supprimer$/, /^(graphe|fichiers|apercu|depot|site|locale|connexion|essai|banc|services|skills|cles|dossiers):/, /^history:clear$/,
  // Restarting Brique on a new version closes the PC's window and its agents: decided in front of the PC.
  /^update:install$/,
  // Installing programs on the PC (Node.js, Git, the agents) is decided in front of it.
  /^term:startHelper$/, /^comparer:(essayer|fermer)$/,
  // Windows dictation listens to the PC's own microphone: never switched on from another device.
  /^voice:/,
  // Opens Brique's log folder in the PC's Explorer (the log's text can be copied from anywhere: app:log).
  /^app:openLogs$/,
];
function pcOnly(channel, args = []) {
  if (PC_ONLY.some((re) => re.test(channel))) return true;
  // Claude's settings can be read from a device, not changed.
  if (channel === 'claude:settings') return Object.keys(args[0] || {}).length > 0;
  return false;
}
// A page that does not read its event stream (a tablet tab asleep, slow mobile data) is cut beyond this: Brique would
// else keep every agent's output for it in memory. The page reconnects and reads the state again.
const STREAM_MAX_BUFFER = 4 * 1024 * 1024;

// Tailscale gives each device an address in 100.64.0.0/10.
function isTailscaleIp(ip) {
  const m = /^(?:::ffff:)?100\.(\d+)\.\d+\.\d+$/.exec(String(ip || ''));
  return Boolean(m) && Number(m[1]) >= 64 && Number(m[1]) <= 127;
}
function isLoopback(ip) { return /^(?:::ffff:)?127\.|^::1$/.test(String(ip || '')); }

function tailscaleAddresses(ifaces = os.networkInterfaces()) {
  const out = [];
  for (const list of Object.values(ifaces)) {
    for (const a of list || []) if (a.family === 'IPv4' || a.family === 4) { if (isTailscaleIp(a.address)) out.push(a.address); }
  }
  return [...new Set(out)];
}

function newCode() {
  let code = '';
  for (const b of crypto.randomBytes(8)) code += CODE_LETTERS[b % CODE_LETTERS.length];
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}
function cleanCode(text) { return String(text || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
function hash(token) { return crypto.createHash('sha256').update(token).digest('hex'); }
// Which page of a device sent something (web/pont.js makes up an id per opened page): 'web:<device>:<page>'.
function pageOf(device, page) {
  return `web:${device.id}:${String(page || '').replace(/[^\w-]/g, '').slice(0, 40) || '?'}`;
}
function sameText(a, b) {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// Reads preload.js with a stand-in Electron and records, for every window.brique function, the channel it uses
// and how ("call" waits for an answer, "send" does not, "on" listens). The web page builds the same object.
function apiMap(preloadSource) {
  let api = null;
  let last = null;
  const electron = {
    contextBridge: { exposeInMainWorld: (_name, value) => { api = value; } },
    ipcRenderer: {
      invoke: (channel, ...args) => { last = { kind: 'call', channel, args }; return new Promise(() => {}); },
      send: (channel, ...args) => { last = { kind: 'send', channel, args }; },
      on: (channel) => { last = { kind: 'on', channel, args: [] }; },
      removeListener: () => {},
    },
    // Answered in the page itself: nothing for a tablet.
    webUtils: { getPathForFile: () => { last = { kind: 'here' }; } },
  };
  vm.runInNewContext(preloadSource, { require: (m) => { if (m === 'electron') return electron; throw new Error(m); } });
  const map = {};
  const walk = (obj, prefix) => {
    for (const [key, value] of Object.entries(obj)) {
      const name = prefix ? `${prefix}.${key}` : key;
      if (typeof value !== 'function') { walk(value, name); continue; }
      const marks = Array.from({ length: value.length }, (_, i) => ({ mark: i }));
      last = null;
      value(...marks);
      if (!last) throw new Error(`${name} : aucun canal`);
      if (last.kind === 'here') continue;
      if (last.kind !== 'on' && (last.args.length !== marks.length || last.args.some((a, i) => a !== marks[i]))) {
        throw new Error(`${name} : les arguments ne passent pas tels quels`);
      }
      map[name] = [last.kind, last.channel];
    }
  };
  walk(api, '');
  return map;
}

// JSON with the few things IPC carries that JSON does not: undefined and bytes.
function encode(value) {
  return JSON.stringify(value, (_k, v) => {
    if (v === undefined) return { $u: 1 };
    if (v && v.type === 'Buffer' && Array.isArray(v.data)) return { $b: Buffer.from(v.data).toString('base64') };
    if (v instanceof Uint8Array) return { $b: Buffer.from(v).toString('base64') };
    return v;
  });
}
function decode(text) {
  return JSON.parse(text, (_k, v) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      if (v.$u === 1 && Object.keys(v).length === 1) return undefined;
      if (typeof v.$b === 'string' && Object.keys(v).length === 1) return Buffer.from(v.$b, 'base64');
    }
    return v;
  });
}

// What the app page loads besides itself (the window reads them from disk; test/remote.test.js checks every one).
const STATIC = [
  ['/src/renderer/', 'src/renderer/'],
  ['/node_modules/@xterm/xterm/', 'node_modules/@xterm/xterm/'],
  ['/node_modules/@xterm/addon-fit/', 'node_modules/@xterm/addon-fit/'],
  ['/src/main/library/apercus/', 'src/main/library/apercus/'],
  // The animated-texture gallery (ui-templates.js): each tile is one flipbook's own sheet.
  ['/src/main/library/flipbooks/', 'src/main/library/flipbooks/'],
  ['/build/icon.png', 'build/icon.png'],
];
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2', '.json': 'application/json' };
const CSP = "default-src 'self'; img-src 'self' data: blob: https:; media-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

class RemoteServer extends EventEmitter {
  // invoke(channel, args) → { ok, value | error }; fire(channel, args, from) for "send" channels (from: the page,
  // pageOf). Emits 'gone' (that page) when a page's event stream closes.
  // store: { get(), set(data) } keeps { devices: [{ id, name, hash, created, lastSeen, ip }] }.
  constructor({ appDir, preloadFile, invoke, fire, store, port = PORT, addresses = tailscaleAddresses, allowLocal = false, now = Date.now }) {
    super();
    Object.assign(this, { appDir, preloadFile, invoke, fire, store, port, addresses, allowLocal, now });
    this.servers = [];
    this.streams = new Set();
    this.code = null;
    this.tries = new Map(); // device address -> wrong codes it typed for the code shown now
    this.locks = new Map(); // device address -> until when it may not try any more
    this.pairing = new Set(); // device addresses whose pairing request is being read
    this.map = null;
    this.hosts = [];
  }

  devices() { return (this.store.get().devices || []).filter((d) => this.now() - d.created < DEVICE_DAYS * 864e5); }
  saveDevices(list) { this.store.set({ ...this.store.get(), devices: list }); }

  status() {
    return {
      on: this.servers.length > 0,
      addresses: this.hosts.filter((h) => !isLoopback(h)).map((h) => `http://${h}:${this.port}`),
      tailscale: this.addresses().length > 0,
      code: this.code && this.code.until > this.now() ? { text: this.code.text, until: this.code.until } : null,
      // A device locked out after too many wrong codes: until when (the latest one).
      locked: Math.max(0, ...[...this.locks.values()].filter((until) => until > this.now())),
      devices: this.devices().map(({ id, name, created, lastSeen, ip }) => ({ id, name, created, lastSeen, ip, online: [...this.streams].some((s) => s.device === id) })),
    };
  }

  async start() {
    if (this.servers.length) return this.status();
    const hosts = this.addresses();
    if (this.allowLocal) hosts.push('127.0.0.1');
    if (!hosts.length) throw new Error('Tailscale n’est pas allumé sur ce PC. Installe-le (tailscale.com), connecte-toi, puis réessaie.');
    this.map = apiMap(fs.readFileSync(this.preloadFile, 'utf8'));
    const started = [];
    try {
      for (const host of hosts) {
        const server = http.createServer((req, res) => this.route(req, res).catch((err) => this.fail(res, 500, err.message)));
        server.headersTimeout = 20000;
        // A request must be fully sent within 10 min (a big attachment on slow data); the event stream is a GET whose
        // request ends with its headers, so it stays open regardless.
        server.requestTimeout = 10 * 60 * 1000;
        await new Promise((resolve, reject) => { server.once('error', reject); server.listen(this.port, host, resolve); });
        started.push(server);
      }
    } catch (err) {
      for (const s of started) s.close();
      throw new Error(err.code === 'EADDRINUSE' ? `Le port ${this.port} est déjà pris sur ce PC.` : err.message);
    }
    this.servers = started;
    this.hosts = hosts;
    this.keepAlive = setInterval(() => { for (const s of [...this.streams]) this.write(s, ': ok\n\n'); }, 20000);
    this.emit('change');
    return this.status();
  }

  stop() {
    clearInterval(this.keepAlive);
    for (const s of this.streams) s.res.end();
    this.streams.clear();
    // « Couper l’accès » cuts the connections still open too (a tablet polling the live view kept its socket alive).
    for (const s of this.servers) { s.close(); s.closeAllConnections?.(); }
    this.servers = [];
    this.hosts = [];
    this.code = null;
    this.emit('change');
    return this.status();
  }

  newCode() {
    this.code = { text: newCode(), until: this.now() + CODE_MINUTES * 60000 };
    this.tries.clear();
    this.emit('change');
    return this.status();
  }

  revoke(id) {
    const keep = id === 'all' ? [] : this.devices().filter((d) => d.id !== id);
    this.saveDevices(keep);
    for (const s of [...this.streams]) if (!keep.some((d) => d.id === s.device)) { s.res.end(); this.streams.delete(s); }
    this.emit('change');
    return this.status();
  }

  broadcast(channel, payload) {
    if (!this.streams.size) return;
    const line = `data: ${encode({ c: channel, p: payload })}\n\n`;
    for (const s of [...this.streams]) this.write(s, line);
  }

  // One line to one page; a page too far behind is cut (it reconnects and reads the state again).
  write(stream, line) {
    if (stream.res.writableLength > STREAM_MAX_BUFFER) {
      this.streams.delete(stream);
      try { stream.res.destroy(); } catch { /* gone */ }
      return;
    }
    try { stream.res.write(line); } catch { this.streams.delete(stream); }
  }

  // --- requests ---

  headers(res, extra = {}) {
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', CSP);
    for (const [k, v] of Object.entries(extra)) res.setHeader(k, v);
  }

  fail(res, code, message) {
    if (res.headersSent) { res.end(); return; }
    this.headers(res, { 'Content-Type': 'application/json' });
    res.statusCode = code;
    res.end(JSON.stringify({ ok: false, error: message }));
  }

  // Host must be this PC as the person typed it: its Tailscale address, its name, or its Tailscale name.
  hostAllowed(hostHeader) {
    const m = /^([^:]+|\[[^\]]+\]):(\d+)$/.exec(String(hostHeader || ''));
    if (!m || Number(m[2]) !== this.port) return false;
    const name = m[1].toLowerCase();
    const pc = os.hostname().toLowerCase();
    return this.hosts.includes(name) || name === pc || (name.startsWith(`${pc}.`) && name.endsWith('.ts.net')) || (this.allowLocal && name === 'localhost');
  }

  device(req) {
    const cookie = String(req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`));
    if (!cookie) return null;
    const h = hash(cookie.slice(COOKIE.length + 1));
    return this.devices().find((d) => sameText(d.hash, h)) || null;
  }

  // max: a paired device sends up to 40 MB (an attached picture); the pairing request, from anyone, only a code.
  async body(req, max = MAX_BODY) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > max) throw new Error('trop gros');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString('utf8');
  }

  async route(req, res) {
    // Access switched off: nothing answers any more, even on a connection opened before.
    if (!this.servers.length) { req.socket.destroy(); return; }
    const ip = req.socket.remoteAddress;
    if (!(isTailscaleIp(ip) || (this.allowLocal && isLoopback(ip)))) { req.socket.destroy(); return; }
    if (!this.hostAllowed(req.headers.host)) return this.fail(res, 421, 'Adresse inconnue.');
    const url = new URL(req.url, 'http://x');
    const route = url.pathname;
    if (req.method === 'POST') {
      // Same-origin only: another site can neither send this header nor pass the Origin check.
      const origin = req.headers.origin;
      if (req.headers['x-brique'] !== '1' || (origin && origin !== `http://${req.headers.host}`)) return this.fail(res, 403, 'Refusé.');
    }

    if (route === '/connexion' || route === '/web/connexion.js' || route === '/web/web.css' || route === '/build/icon.png') return this.serveWeb(route, res);
    if (route === '/api/pair' && req.method === 'POST') return this.pair(req, res, ip);

    const device = this.device(req);
    if (!device) {
      if (route.startsWith('/api/')) return this.fail(res, 401, 'Appareil pas connecté.');
      res.statusCode = 302;
      res.setHeader('Location', '/connexion');
      return res.end();
    }
    this.seen(device, ip);

    if (route === '/' || route === '/index.html') { res.statusCode = 302; res.setHeader('Location', '/src/renderer/index.html'); return res.end(); }
    if (route === '/src/renderer/index.html') return this.serveIndex(res);
    if (route === '/web/pont.js') return this.serveBridge(res);
    if (route === '/api/events' && req.method === 'GET') return this.events(req, res, device);
    if (route === '/api/call' && req.method === 'POST') {
      const { channel, args } = decode(await this.body(req));
      if (typeof channel !== 'string' || !Array.isArray(args)) return this.fail(res, 400, 'Demande invalide.');
      if (!this.known(channel, 'call')) return this.fail(res, 404, 'Inconnu.');
      const out = pcOnly(channel, args) ? { ok: false, error: 'Ça se fait sur le PC, pas depuis un autre appareil.' } : await this.invoke(channel, args, { device: device.id });
      this.headers(res, { 'Content-Type': 'application/json' });
      return res.end(encode(out));
    }
    if (route === '/api/send' && req.method === 'POST') {
      const { items } = decode(await this.body(req));
      if (!Array.isArray(items)) return this.fail(res, 400, 'Demande invalide.');
      const from = pageOf(device, req.headers['x-brique-page']);
      for (const item of items) {
        if (Array.isArray(item) && typeof item[0] === 'string' && Array.isArray(item[1]) && this.known(item[0], 'send') && !pcOnly(item[0], item[1])) this.fire(item[0], item[1], from);
      }
      this.headers(res, { 'Content-Type': 'application/json' });
      return res.end('{"ok":true}');
    }
    if (route === '/api/deconnexion' && req.method === 'POST') {
      this.revoke(device.id);
      res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
      return res.end('{"ok":true}');
    }
    if (req.method === 'GET') return this.serveStatic(route, res);
    return this.fail(res, 404, 'Inconnu.');
  }

  known(channel, kind) { return Object.values(this.map).some(([k, c]) => k === kind && c === channel); }

  seen(device, ip) {
    if (this.now() - (device.lastSeen || 0) < 60000) return;
    this.saveDevices(this.devices().map((d) => (d.id === device.id ? { ...d, lastSeen: this.now(), ip } : d)));
  }

  // Wrong codes count per device address, and only while a code is shown on the PC: a device can lock out only itself,
  // never the pairing of the person's own tablet, and the PC is told once per lock.
  async pair(req, res, ip) {
    const fail = (message) => this.fail(res, 403, message);
    const until = this.locks.get(ip) || 0;
    if (until > this.now()) return fail(`Trop d’essais. Réessaie dans ${Math.ceil((until - this.now()) / 60000)} min, avec un nouveau code.`);
    this.locks.delete(ip);
    // One try at a time per address: tries sent side by side would each get a guess past the lock.
    if (this.pairing.has(ip)) return fail('Un essai est déjà en cours depuis cet appareil.');
    this.pairing.add(ip);
    let data;
    try { data = JSON.parse(await this.body(req, 4096)); } catch { this.pairing.delete(ip); return this.fail(res, 400, 'Demande invalide.'); }
    this.pairing.delete(ip);
    const lockedNow = this.locks.get(ip) || 0;
    if (lockedNow > this.now()) return fail(`Trop d’essais. Réessaie dans ${Math.ceil((lockedNow - this.now()) / 60000)} min, avec un nouveau code.`);
    if (!this.code || this.code.until <= this.now()) return fail('Pas de code en cours : crée-en un sur le PC (Comptes → Accès depuis la tablette).');
    if (!sameText(cleanCode(data.code), cleanCode(this.code.text))) {
      const tries = (this.tries.get(ip) || 0) + 1;
      this.tries.set(ip, tries);
      if (tries < MAX_TRIES) return fail('Code faux.');
      this.tries.delete(ip);
      this.locks.set(ip, this.now() + LOCK_MINUTES * 60000);
      this.emit('change');
      this.emit('alert', `Brique a bloqué un appareil qui a tapé ${MAX_TRIES} codes faux (${ip}) : il ne peut plus essayer pendant ${LOCK_MINUTES} min.`);
      return fail(`Trop d’essais. Réessaie dans ${LOCK_MINUTES} min, avec un nouveau code.`);
    }
    this.code = null;
    this.tries.clear();
    const token = crypto.randomBytes(32).toString('base64url');
    const name = String(data.name || 'Appareil').replace(/[^\p{L}\p{N} '_-]/gu, '').slice(0, 40) || 'Appareil';
    const device = { id: crypto.randomBytes(6).toString('hex'), name, hash: hash(token), created: this.now(), lastSeen: this.now(), ip };
    this.saveDevices([...this.devices(), device]);
    this.emit('change');
    this.emit('paired', device);
    this.headers(res, { 'Content-Type': 'application/json', 'Set-Cookie': `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${DEVICE_DAYS * 86400}` });
    return res.end('{"ok":true}');
  }

  events(req, res, device) {
    this.headers(res, { 'Content-Type': 'text/event-stream', Connection: 'keep-alive' });
    res.write(': ok\n\n');
    const page = pageOf(device, new URL(req.url, 'http://x').searchParams.get('page'));
    const stream = { res, device: device.id, page };
    this.streams.add(stream);
    this.emit('change');
    req.on('close', () => {
      this.streams.delete(stream);
      this.emit('change');
      // That page is gone (closed, reloaded, offline): what it held is free again (terminal sizes).
      if (![...this.streams].some((s) => s.page === page)) this.emit('gone', page);
    });
  }

  file(rel) { return path.join(this.appDir, rel); }

  send(res, type, content) {
    this.headers(res, { 'Content-Type': type });
    res.end(content);
  }

  serveWeb(route, res) {
    const files = { '/connexion': 'connexion.html', '/web/connexion.js': 'connexion.js', '/web/web.css': 'web.css' };
    if (route === '/build/icon.png') return this.serveStatic(route, res);
    const name = files[route];
    return this.send(res, TYPES[path.extname(name)], fs.readFileSync(this.file(path.join('src', 'main', 'web', name))));
  }

  // The app page with the web bridge before the app's own scripts, and the browser's CSP.
  serveIndex(res) {
    let html = fs.readFileSync(this.file('src/renderer/index.html'), 'utf8');
    html = html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '');
    html = html.replace('<head>', '<head>\n  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n  <meta name="apple-mobile-web-app-capable" content="yes">\n  <meta name="mobile-web-app-capable" content="yes">\n  <link rel="apple-touch-icon" href="/build/icon.png">\n  <script src="/web/pont.js"></script>');
    html = html.replace('</head>', '  <link rel="stylesheet" href="/web/web.css">\n</head>');
    return this.send(res, TYPES['.html'], html);
  }

  serveBridge(res) {
    const source = fs.readFileSync(this.file('src/main/web/pont.js'), 'utf8').replace('/*MAP*/{}', JSON.stringify(this.map));
    return this.send(res, TYPES['.js'], source);
  }

  serveStatic(route, res) {
    const entry = STATIC.find(([prefix]) => route === prefix || (prefix.endsWith('/') && route.startsWith(prefix)));
    if (!entry) return this.fail(res, 404, 'Inconnu.');
    let rest;
    try { rest = decodeURIComponent(route.slice(entry[0].length)); } catch { return this.fail(res, 400, 'Adresse invalide.'); }
    // The file must stay inside its own folder (no "..", no other folder of the app).
    const base = path.resolve(this.appDir, entry[1]);
    const full = path.resolve(base, rest);
    if (rest.includes('\0') || (full !== base && !full.startsWith(base + path.sep))) return this.fail(res, 404, 'Inconnu.');
    const type = TYPES[path.extname(full).toLowerCase()];
    if (!type) return this.fail(res, 404, 'Inconnu.');
    let content;
    try { content = fs.readFileSync(full); } catch { return this.fail(res, 404, 'Inconnu.'); }
    this.headers(res, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
    return res.end(content);
  }
}

module.exports = { RemoteServer, apiMap, isTailscaleIp, tailscaleAddresses, newCode, pcOnly, pageOf, encode, decode, PORT };
