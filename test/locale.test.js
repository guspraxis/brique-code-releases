const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { Locale } = require('../src/main/locale');

const listen = (fn) => new Promise((resolve) => {
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; }).on('end', () => fn(req.url, body && JSON.parse(body), res));
  }).listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` }));
});

test('Ollama: found, downloaded, given to OpenCode with a long enough memory', async () => {
  const made = [];
  const { server, url } = await listen((route, body, res) => {
    if (route === '/api/tags') res.end(JSON.stringify({ models: [{ name: 'gpt-oss:20b' }, { name: 'brique-gpt-oss-20b' }, { name: 'nomic-embed-text' }] }));
    else if (route === '/api/pull') res.end(body.model === 'absent' ? '{"error":"pull model manifest: file does not exist"}\n' : '{"status":"a","total":10,"completed":4}\n{"status":"b","total":10,"completed":10}\n{"status":"success"}\n');
    else if (route === '/api/create') { made.push(body); res.end('{"status":"success"}'); } else res.writeHead(404).end('{}');
  });
  const saved = {};
  const said = [];
  const locale = new Locale({ prefs: { get: (k) => saved[k], set: (k, v) => { saved[k] = v; } }, send: (_c, p) => said.push(p?.percent ?? null), servers: { ollama: { name: 'Ollama', url }, lmstudio: { name: 'LM Studio', url: 'http://127.0.0.1:9' } } });
  assert.deepStrictEqual(locale.env(), {});
  const { servers } = await locale.info();
  assert.deepStrictEqual(servers, [{ id: 'ollama', name: 'Ollama', models: ['gpt-oss:20b'] }]);
  await locale.pull('gpt-oss:20b');
  assert.deepStrictEqual(said, [0, 40, 100, null]);
  assert.strictEqual(made[0].parameters.num_ctx, 32768);
  const config = JSON.parse(locale.env().OPENCODE_CONFIG_CONTENT);
  assert.strictEqual(config.model, 'pc/brique-gpt-oss-20b');
  assert.strictEqual(config.provider.pc.options.baseURL, `${url}/v1`);
  await assert.rejects(locale.pull('absent'), /does not exist/);
  await assert.rejects(locale.choose('ollama', '../x y'), /inconnu/);
  await locale.choose(null);
  assert.deepStrictEqual(locale.env(), {});
  server.close();
});
