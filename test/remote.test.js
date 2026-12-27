const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const http = require('http');

const { RemoteServer, apiMap, isTailscaleIp, tailscaleAddresses, newCode, pcOnly, encode, decode } = require('../src/main/remote');

const ROOT = path.join(__dirname, '..');
const PRELOAD = path.join(ROOT, 'src', 'main', 'preload.js');

test('remote: every window.brique function maps to its channel, arguments passed as they are', () => {
  const map = apiMap(fs.readFileSync(PRELOAD, 'utf8'));
  assert.deepStrictEqual(map['projects.list'], ['call', 'projects:list']);
  assert.deepStrictEqual(map['agents.setGeminiKey'], ['call', 'secrets:setGemini']);
  assert.deepStrictEqual(map['term.write'], ['send', 'term:write']);
  assert.deepStrictEqual(map['term.onData'], ['on', 'term:data']);
  assert.ok(Object.keys(map).length > 100);
});

test('remote: Tailscale addresses only, codes, PC-only channels, bytes and undefined survive', () => {
  assert.ok(isTailscaleIp('100.101.5.9'));
  assert.ok(isTailscaleIp('::ffff:100.64.0.1'));
  assert.ok(!isTailscaleIp('100.63.0.1'));
  assert.ok(!isTailscaleIp('100.128.0.1'));
  assert.ok(!isTailscaleIp('192.168.1.20'));
  assert.deepStrictEqual(tailscaleAddresses({ Wifi: [{ family: 'IPv4', address: '192.168.1.4' }], Tailscale: [{ family: 'IPv4', address: '100.88.1.2' }, { family: 'IPv6', address: 'fd7a::1' }] }), ['100.88.1.2']);
  assert.match(newCode(), /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  // A device never reads the PC's clipboard nor writes over it (it copies on itself), nor clears a game's history.
  for (const c of ['taches:mission', 'secrets:setAnthropic', 'clipboard:read', 'clipboard:write', 'remote:enable', 'projects:export', 'agents:locate', 'app:openExternal', 'history:clear', 'cles:list', 'services:connect', 'depot:send', 'nouveau:canal']) assert.ok(pcOnly(c), c);
  for (const c of ['projects:list', 'term:send', 'history:list']) assert.ok(!pcOnly(c), c);
  const back = decode(encode({ a: undefined, b: Buffer.from('hé'), c: [1, undefined] }));
  assert.ok('a' in back === false || back.a === undefined);
  assert.strictEqual(Buffer.from(back.b).toString(), 'hé');
  assert.strictEqual(back.c.length, 2);
  assert.strictEqual(back.c[1], undefined);
});

function request(port, { method = 'GET', route = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: route, headers: { Host: `127.0.0.1:${port}`, ...headers } }, (res) => {
      let text = '';
      res.on('data', (d) => { text += d; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

test('remote: pairing, cookie, calls, PC-only refusal, wrong host and other sites refused, lock after 5 wrong codes', async () => {
  let data = {};
  const calls = [];
  const fired = [];
  const port = 47700 + Math.floor(Math.random() * 200);
  const server = new RemoteServer({
    appDir: ROOT, preloadFile: PRELOAD, port, allowLocal: true, addresses: () => [],
    invoke: async (channel, args) => { calls.push([channel, args]); return { ok: true, value: { channel, args } }; },
    fire: (channel, args) => fired.push([channel, args]),
    store: { get: () => data, set: (d) => { data = d; } },
  });
  await server.start();
  try {
    const post = (route, body, headers = {}) => request(port, { method: 'POST', route, body, headers: { 'Content-Type': 'application/json', 'X-Brique': '1', ...headers } });
    // Not paired: the app redirects to the pairing page, the API refuses.
    assert.strictEqual((await request(port, { route: '/src/renderer/index.html' })).status, 302);
    assert.strictEqual((await post('/api/call', encode({ channel: 'projects:list', args: [] }))).status, 401);
    assert.strictEqual((await request(port, { route: '/connexion' })).status, 200);
    // Another name for this PC (DNS rebinding) is refused.
    assert.strictEqual((await request(port, { route: '/connexion', headers: { Host: `evil.example:${port}` } })).status, 421);
    // No code yet: refused, and never counted (a device could lock everyone's pairing and fill the PC with alerts).
    const alerts = [];
    server.on('alert', (text) => alerts.push(text));
    for (let i = 0; i < 6; i += 1) assert.strictEqual((await post('/api/pair', JSON.stringify({ code: 'AAAA-AAAA' }))).status, 403);
    assert.strictEqual(server.status().locked, 0);
    assert.deepStrictEqual(alerts, []);
    // Then a wrong code, then the right one.
    const { code } = server.newCode();
    assert.strictEqual((await post('/api/pair', JSON.stringify({ code: 'ZZZZ-ZZZZ' }))).status, 403);
    // Without the custom header (a form from another site) it never reaches the code check.
    assert.strictEqual((await request(port, { method: 'POST', route: '/api/pair', body: JSON.stringify({ code: code.text }) })).status, 403);
    assert.strictEqual((await post('/api/pair', JSON.stringify({ code: code.text }), { Origin: 'http://evil.example' })).status, 403);
    const ok = await post('/api/pair', JSON.stringify({ code: code.text.toLowerCase(), name: 'iPad <b>' }));
    assert.strictEqual(ok.status, 200);
    const cookie = ok.headers['set-cookie'][0].split(';')[0];
    assert.match(ok.headers['set-cookie'][0], /HttpOnly; SameSite=Strict/);
    assert.strictEqual(data.devices.length, 1);
    assert.strictEqual(data.devices[0].name, 'iPad b');
    assert.ok(!JSON.stringify(data).includes(cookie.split('=')[1]), 'only the hash is stored');
    // The code works once.
    assert.strictEqual((await post('/api/pair', JSON.stringify({ code: code.text }))).status, 403);

    const app = await request(port, { route: '/src/renderer/index.html', headers: { Cookie: cookie } });
    assert.strictEqual(app.status, 200);
    assert.match(app.text, /<script src="\/web\/pont.js"><\/script>/);
    assert.match(app.headers['content-security-policy'], /connect-src 'self'/);
    const bridge = await request(port, { route: '/web/pont.js', headers: { Cookie: cookie } });
    assert.match(bridge.text, /"projects.list":\["call","projects:list"\]/);
    assert.strictEqual((await request(port, { route: '/node_modules/@xterm/xterm/lib/xterm.js', headers: { Cookie: cookie } })).status, 200);
    assert.strictEqual((await request(port, { route: '/src/main/main.js', headers: { Cookie: cookie } })).status, 404);
    assert.strictEqual((await request(port, { route: '/src/renderer/..%2f..%2fpackage.json', headers: { Cookie: cookie } })).status, 404);
    assert.strictEqual((await request(port, { route: '/src/renderer/..%2fmain%2fmain.js', headers: { Cookie: cookie } })).status, 404);
    assert.strictEqual((await request(port, { route: '/src/renderer/styles.css', headers: { Cookie: cookie } })).status, 200);

    const called = decode((await post('/api/call', encode({ channel: 'projects:list', args: [undefined, 2] }), { Cookie: cookie })).text);
    assert.strictEqual(called.value.args.length, 2);
    assert.strictEqual(called.value.args[1], 2);
    const refused = decode((await post('/api/call', encode({ channel: 'secrets:setAnthropic', args: ['sk-ant-x'] }), { Cookie: cookie })).text);
    assert.strictEqual(refused.ok, false);
    assert.ok(!calls.some(([c]) => c === 'secrets:setAnthropic'));
    assert.strictEqual((await post('/api/call', encode({ channel: 'not:real', args: [] }), { Cookie: cookie })).status, 404);
    await post('/api/send', encode({ items: [['term:write', ['t1', 'ls\r']], ['remote:enable', [true]]] }), { Cookie: cookie });
    assert.deepStrictEqual(fired, [['term:write', ['t1', 'ls\r']]]);

    // Removed on the PC: the cookie stops working at once.
    server.revoke(data.devices[0].id);
    assert.strictEqual((await post('/api/call', encode({ channel: 'projects:list', args: [] }), { Cookie: cookie })).status, 401);

    // Five wrong codes lock that device out, even for the right code afterwards; the PC is told once.
    const second = server.newCode().code;
    for (let i = 0; i < 5; i += 1) await post('/api/pair', JSON.stringify({ code: 'WRNG-CODE' }));
    assert.ok(server.status().locked > Date.now());
    assert.strictEqual((await post('/api/pair', JSON.stringify({ code: second.text }))).status, 403);
    for (let i = 0; i < 5; i += 1) await post('/api/pair', JSON.stringify({ code: 'WRNG-CODE' }));
    assert.strictEqual(alerts.length, 1, 'one alert per lock');
    assert.match(alerts[0], /5 codes faux \(127\.0\.0\.1\)/);
    // The person's own tablet (another address) still pairs with the code shown on the PC.
    const { Readable } = require('stream');
    const answer = () => { const r = { statusCode: 200, headersSent: false, setHeader() {}, end(text) { r.text = String(text); } }; return r; };
    const tablet = answer();
    await server.pair(Readable.from([Buffer.from(JSON.stringify({ code: second.text, name: 'Tablette' }))]), tablet, '100.101.5.9');
    assert.strictEqual(tablet.statusCode, 200, tablet.text);
    assert.ok(data.devices.some((d) => d.name === 'Tablette' && d.ip === '100.101.5.9'));
    const locked = answer();
    await server.pair(Readable.from([Buffer.from(JSON.stringify({ code: 'AAAA-AAAA' }))]), locked, '127.0.0.1');
    assert.match(locked.text, /Trop d’essais/, 'the locked device still waits');
  } finally {
    server.stop();
  }
});

test('remote: refuses to start without Tailscale', async () => {
  const server = new RemoteServer({ appDir: ROOT, preloadFile: PRELOAD, addresses: () => [], invoke: async () => ({}), fire: () => {}, store: { get: () => ({}), set: () => {} } });
  await assert.rejects(server.start(), /Tailscale/);
});

test('remote: every file the app page loads from outside src/renderer reaches the tablet', () => {
  const server = new RemoteServer({ appDir: ROOT, preloadFile: PRELOAD, addresses: () => [], invoke: async () => ({}), fire: () => {}, store: { get: () => ({}), set: () => {} } });
  const status = (route) => {
    const res = { statusCode: 200, headersSent: false, setHeader() {}, end() {} };
    server.serveStatic(route, res);
    return res.statusCode;
  };
  const files = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) walk(path.join(dir, e.name));
      else if (/\.(js|html|css)$/.test(e.name)) files.push(path.join(dir, e.name));
    }
  })(path.join(ROOT, 'src', 'renderer'));
  const refs = [];
  for (const file of files) {
    // A stylesheet's url() is relative to the stylesheet, everything else to the page (src/renderer/index.html).
    const base = file.endsWith('.css') ? `http://x/${path.relative(ROOT, file).split(path.sep).join('/')}` : 'http://x/src/renderer/index.html';
    for (const [ref] of fs.readFileSync(file, 'utf8').matchAll(/(?:\.\.\/)+[^'"`)\s]+/g)) {
      const fixed = ref.split('${')[0]; // a name the page makes (`${f.id}.jpg`): its folder and its start
      const route = new URL(fixed, base).pathname;
      if (!route.startsWith('/src/renderer/')) refs.push({ file: path.basename(file), ref, route, made: fixed !== ref });
    }
  }
  assert.ok(refs.some((r) => r.route.startsWith('/node_modules/@xterm/xterm/')), 'the terminal script is among them');
  for (const r of refs) {
    let route = r.route;
    if (r.made) {
      // One real file of that folder whose name starts the same way.
      const folder = route.slice(0, route.lastIndexOf('/') + 1);
      const start = route.slice(folder.length);
      const real = fs.readdirSync(path.join(ROOT, ...folder.split('/').filter(Boolean))).find((n) => n.startsWith(start) && !n.startsWith('.'));
      assert.ok(real, `${r.file}: no file for ${r.ref}`);
      route = folder + real;
    }
    assert.strictEqual(status(route), 200, `${r.file}: ${r.ref} (${route}) not served to the tablet`);
  }
});

test('share: the game memory (task history) goes in, Brique files stay out, summary of what is shared', async () => {
  const share = require('../src/main/share');
  const dir = require('./tmp').tmpDir('brique-share-');
  const put = (name, text = 'x') => { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), text); };
  put('brique.json', '{"name":"Jeu"}'); put('MEMOIRE.md'); put('PLAN.md'); put('.brique/historique.json', '[]');
  put('.brique/guides/x.md'); put('graphify-out/graph.json'); put('CLAUDE.md'); put('logo.png', 'png');
  // Tool folders deep inside the game (a game kept thousands of files in tools/images/node_modules).
  put('tools/images/node_modules/a/index.js'); put('outils/.git/HEAD'); put('docs/graphify-out/graph.json');
  const list = (await share.shareList(dir)).sort();
  assert.deepStrictEqual(list, ['.brique/historique.json', 'MEMOIRE.md', 'PLAN.md', 'brique.json', 'logo.png']);
  const info = await share.shareInfo(dir);
  assert.deepStrictEqual(info.memory, ['Mémoire des décisions', 'Plan du projet', 'Historique des tâches']);
  const zipFile = path.join(require('./tmp').tmpDir('brique-share-zip-'), 'jeu.zip');
  await share.exportGame(dir, zipFile);
  const back = path.join(dir, 'retour');
  await share.importGame(zipFile, back);
  assert.ok(fs.existsSync(path.join(back, '.brique', 'historique.json')));
  assert.ok(!fs.existsSync(path.join(back, '.brique', 'guides')));
  // A picture is stored as it is (already compressed), the rest deflated.
  const methods = Object.fromEntries((await (async () => { const z = await require('../src/main/unzip').openZip(zipFile); await z.close(); return z.entries; })()).map((e) => [e.name, e.method]));
  assert.strictEqual(methods['logo.png'], 0);
  assert.strictEqual(methods['MEMOIRE.md'], 8);
});
