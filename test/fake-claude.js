// A small « claude -p --input-format stream-json »: says what it got, asks before « COMMANDE … ».
const readline = require('readline');
const send = (m) => process.stdout.write(`${JSON.stringify(m)}\n`);
const args = process.argv.slice(2);
if (args.includes('muet')) process.exit(1);
let session = args[args.indexOf('--resume') + 1 || args.indexOf('--session-id') + 1];
let model = 'claude-usuel';
let effort = 'low';
let n = 0;
let stop = null;
const state = (s) => { if (process.env.CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS) send({ type: 'system', subtype: 'session_state_changed', state: s }); };
const write = (text) => {
  const id = `m${++n}`;
  send({ type: 'stream_event', event: { type: 'message_start', message: { id } } });
  for (const t of text.match(/.{1,5}/gs)) send({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: t } } });
  send({ type: 'assistant', message: { id, content: [{ type: 'text', text }] } });
};
const over = (more = {}) => { send({ type: 'result', subtype: 'success', is_error: false, result: '', ...more }); state('idle'); };
const waiting = new Map();

async function work(text) {
  state('running');
  if (text === '/clear') { session = `neuf-${++n}`; send({ type: 'system', subtype: 'init', session_id: session, model }); over({ local_command: 'clear' }); return; }
  send({ type: 'system', subtype: 'init', session_id: session, model });
  if (/TOMBE/.test(text)) process.exit(3);
  let cut = false;
  stop = () => { cut = true; };
  await new Promise((r) => { setTimeout(r, 60); });
  if (/LIMITE/.test(text)) {
    send({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: Math.floor(Date.now() / 1000) + 7200 } });
    over({ is_error: true, result: 'refusé' });
    return;
  }
  if (/LONG/.test(text)) { if (!cut) await new Promise((r) => { stop = r; }); over({ is_error: true }); return; }
  const command = /COMMANDE (.+)/.exec(text)?.[1];
  if (command) {
    const id = `q${++n}`;
    const said = await new Promise((r) => { waiting.set(id, r); send({ type: 'control_request', request_id: id, request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command } } }); if (/ANNULE/.test(text)) setTimeout(() => { send({ type: 'control_cancel_request', request_id: id }); r({ behavior: 'allow', par: 'le hook' }); }, 300); });
    write(`réponse ${JSON.stringify(said)}`);
  }
  write(`Reçu : ${text} (${session}, ${model}, ${effort})`);
  over();
}

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line);
  if (m.type === 'user') { work(m.message.content); return; }
  if (m.type === 'control_response') { waiting.get(m.response.request_id)?.(m.response.response); return; }
  const { subtype, ...r } = m.request;
  const reply = (response) => send({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response } });
  if (subtype === 'set_model') { model = r.model; reply({ model }); return; }
  if (subtype === 'apply_flag_settings') effort = r.settings.effortLevel;
  if (subtype === 'get_usage') { reply({ rate_limits: { five_hour: { utilization: 42, resets_at: '2030-01-01T00:00:00Z' } } }); return; }
  reply({});
  if (subtype === 'interrupt') stop?.();
});
