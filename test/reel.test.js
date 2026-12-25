// The real Codex and OpenCode by their official channel, with a small model of our own instead of an account.
// Only where BRIQUE_REEL names a folder where npm put them (the Windows tests do).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const http = require('http');
const path = require('path');

const REEL = process.env.BRIQUE_REEL && path.resolve(process.env.BRIQUE_REEL);
const PORT = 4577;
const URL = `http://127.0.0.1:${PORT}/v1`;
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

// « CMD<…> »: it runs that command, then answers « C’est fait. ».
function model() {
  let n = 0;
  return http.createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => { raw += d; });
    req.on('end', () => {
      const chat = /chat\/completions/.test(req.url);
      if (!chat && !/responses/.test(req.url)) { res.setHeader('content-type', 'application/json'); res.end('{"object":"list","data":[],"models":[]}'); return; }
      const body = JSON.parse(raw);
      const last = (chat ? body.messages : body.input).at(-1);
      const said = typeof last.content === 'string' ? last.content : (last.content || []).map((c) => c.text || '').join(' ');
      const command = last.role === 'user' && /CMD<(.*?)>/.exec(said)?.[1];
      const id = `r${++n}`;
      res.setHeader('content-type', 'text/event-stream');
      if (chat) {
        const send = (delta, reason = null) => res.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created: 1, model: 'essai', choices: [{ index: 0, delta, finish_reason: reason }] })}\n\n`);
        if (command && body.tools?.length) { send({ role: 'assistant', tool_calls: [{ index: 0, id, type: 'function', function: { name: 'bash', arguments: JSON.stringify({ command, description: 'essai' }) } }] }); send({}, 'tool_calls'); } else { send({ role: 'assistant', content: 'C’est fait.' }); send({}, 'stop'); }
        res.end('data: [DONE]\n\n');
        return;
      }
      const send = (type, more) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...more })}\n\n`);
      const shell = (body.tools || []).some((t) => t.name === 'shell_command');
      send('response.created', { response: { id } });
      send('response.output_item.done', { output_index: 0, item: command
        ? { type: 'function_call', id: `f${n}`, call_id: `c${n}`, name: shell ? 'shell_command' : 'exec_command', arguments: JSON.stringify(shell ? { command } : { cmd: command }) }
        : { type: 'message', role: 'assistant', id: `m${n}`, content: [{ type: 'output_text', text: 'C’est fait.' }] } });
      send('response.completed', { response: { id, usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } } } });
      res.end();
    });
  });
}

for (const agentId of ['codex', 'opencode']) {
  test(`${agentId}, the real one, by its official channel`, { skip: !REEL && 'BRIQUE_REEL is not set', timeout: 120000 }, async (t) => {
    const home = fs.mkdtempSync(path.join(REEL, 'essai-')); // not the temp folder: Codex's sandbox on Windows refuses to work there
    fs.mkdirSync(path.join(home, 'codex'));
    fs.writeFileSync(path.join(home, 'codex', 'config.toml'), `model="gpt-6-sol"\nmodel_provider="essai"\n[model_providers.essai]\nname="essai"\nbase_url="${URL}"\nwire_api="responses"\n`);
    fs.writeFileSync(path.join(home, 'codex', 'auth.json'), '{"OPENAI_API_KEY":"faux"}');
    Object.assign(process.env, {
      PATH: [REEL, path.join(REEL, 'bin'), path.join(REEL, 'node_modules', '.bin'), process.env.PATH].join(path.delimiter), NO_PROXY: '127.0.0.1', CODEX_HOME: path.join(home, 'codex'), XDG_DATA_HOME: path.join(home, 'data'),
      OPENCODE_CONFIG_CONTENT: JSON.stringify({ model: 'essai/essai', provider: { essai: { npm: '@ai-sdk/openai-compatible', name: 'Essai', options: { baseURL: URL, apiKey: 'x' }, models: { essai: { name: 'Essai', tool_call: true } } } } }),
    });
    const projects = require('../src/main/projects');
    const { Terminals } = require('../src/main/terminals');
    const { accord } = require('../src/main/accord');
    const server = model();
    await new Promise((r) => { server.listen(PORT, '127.0.0.1', r); });
    const project = projects.create({ name: 'Essai' }, path.join(home, 'projets'));
    const command = require('../src/main/agents').launchCommand(agentId, project, {});
    assert.ok(command, `${agentId} is not installed`);
    const terminals = new Terminals(() => { throw new Error('the old terminal took over'); });
    const asked = [];
    terminals.rules = (_id, action) => { asked.push(action); return accord({ dir: project.dir, tag: 'essai-1' }, action); };
    t.after(async () => { terminals.killAll(); server.close(); server.closeAllConnections(); await wait(1500); try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 }); } catch { /* still closing */ } });
    const { id } = terminals.start({ command, cwd: project.dir, meta: { name: agentId, kind: 'agent' } });
    const screen = () => terminals.screen(id);
    const until = async (what, fn, ms = 40000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (fn()) return; await wait(50); } assert.fail(`${what}\n${screen()}\n${JSON.stringify(asked)}`); };
    await until('not ready', () => terminals.snapshot(id).status === 'ready');
    assert.ok(terminals.conversation(id));
    terminals.typeLine(id, 'CMD<mkdir dossier-essai>');
    await until('no answer', () => /C’est fait/.test(screen()) && terminals.snapshot(id).status === 'ready');
    assert.strictEqual(asked[0].command, 'mkdir dossier-essai');
    assert.ok(fs.existsSync(path.join(project.dir, 'dossier-essai')), screen());
    // Brique's no is not followed by the command.
    terminals.typeLine(id, 'CMD<git push origin main>');
    await until('not refused', () => asked.length > 1 && (screen().match(/C’est fait/g) || []).length > 1 && terminals.snapshot(id).status === 'ready');
    assert.strictEqual(asked[1].command, 'git push origin main');
    assert.doesNotMatch(screen(), /not a git repository|does not appear/);
  });
}
