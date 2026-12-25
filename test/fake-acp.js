// A small ACP agent, as « agy acp » or « opencode acp »: says what it got, asks before « COMMANDE … » and « FICHIER … ».
const readline = require('readline');
if (process.argv[2] === 'deconnecte') process.env.DECONNECTE = '1';
const send = (m) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`);
let sessionId = null;
let n = 0;
let stop = null;
const set = { model: 'usuel', effort: 'low' };
const options = () => [{ id: 'm', category: 'model', currentValue: set.model, options: [{ value: 'usuel', name: 'Usuel' }, { value: 'fort', name: 'Fort' }] }, { id: 'e', category: 'thought_level', currentValue: set.effort, options: [{ value: 'low' }, { value: 'high' }] }];
const waiting = new Map();
const tell = (update) => send({ method: 'session/update', params: { sessionId, update } });
const write = (text) => { const messageId = `m${++n}`; for (const t of text.match(/.{1,5}/gs)) tell({ sessionUpdate: 'agent_message_chunk', messageId, content: { type: 'text', text: t } }); };
const ask = (method, params) => new Promise((resolve) => { const id = 1000 + ++n; waiting.set(id, resolve); send({ id, method, params: { sessionId, ...params } }); });
const YESNO = [{ optionId: 'a', kind: 'allow_once', name: 'Allow' }, { optionId: 'b', kind: 'allow_always', name: 'Always' }, { optionId: 'c', kind: 'reject_once', name: 'Reject' }];

async function permission(toolCall, options = YESNO) {
  const { outcome } = await ask('session/request_permission', { toolCall, options });
  return outcome.outcome === 'selected' ? outcome.optionId : outcome.outcome;
}

async function work(text) {
  const command = /COMMANDE (.+)/.exec(text)?.[1];
  const file = /FICHIER (.+)/.exec(text)?.[1];
  if (/TOMBE/.test(text)) process.exit(3);
  if (/ERREUR/.test(text)) throw new Error('quota exceeded');
  if (/LONG/.test(text)) { await new Promise((r) => { stop = r; }); return 'cancelled'; }
  const c = `c${++n}`;
  if (command) {
    tell({ sessionUpdate: 'tool_call', toolCallId: c, title: 'run_command', kind: 'execute', status: 'pending' });
    const said = await permission({ toolCallId: c, title: `\`${command}\``, kind: 'execute' });
    tell({ sessionUpdate: 'tool_call_update', toolCallId: c, status: said === 'a' ? 'completed' : 'failed', content: [{ type: 'content', content: { type: 'text', text: `sortie ${said}` } }] });
  }
  if (file) {
    const toolCall = { toolCallId: 'f1', title: file, kind: 'edit', locations: [{ path: file }], content: [{ type: 'diff', path: file, oldText: 'a\n', newText: 'b\nc\n' }] };
    tell({ sessionUpdate: 'tool_call', toolCallId: 'f1', title: 'edit', kind: 'edit', status: 'pending' });
    write(await permission(toolCall));
    write(await permission(toolCall));
    tell({ sessionUpdate: 'tool_call_update', toolCallId: 'f1', status: 'completed' });
  }
  if (/CHOIX/.test(text)) write(`choisi ${await permission({ toolCallId: 'q1', title: 'Quelle couleur ?' }, [{ optionId: 'r', kind: 'allow_once', name: 'Rouge' }, { optionId: 'v', kind: 'allow_once', name: 'Vert' }])}`);
  if (/FORMULAIRE/.test(text)) write(JSON.stringify(await ask('elicitation/create', { mode: 'form', message: 'Combien ?', requestedSchema: { type: 'object', properties: { n: { type: 'integer' } } } })));
  if (/MODELE/.test(text)) write(`${set.model}/${set.effort} `);
  write(`Reçu : ${text}`);
  return 'end_turn';
}

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params, result } = JSON.parse(line);
  if (!method) { waiting.get(id)?.(result); return; }
  const reply = (r) => send({ id, result: r });
  const no = (code, message) => send({ id, error: { code, message } });
  if (method === 'initialize') reply({ protocolVersion: 1, agentInfo: { name: 'Essai', version: '1' }, agentCapabilities: { loadSession: true, sessionCapabilities: { list: {} } } });
  else if (method === 'session/new') { if (process.env.DECONNECTE) no(-32000, 'Authentication required'); else { sessionId = `ses_essai${++n}`; reply({ sessionId, modes: { currentModeId: 'auto', availableModes: [{ id: 'auto' }, { id: 'default' }] }, configOptions: options() }); } } else if (method === 'session/set_mode') { reply({}); write(`mode ${params.modeId}`); } else if (method === 'session/list') reply({ sessions: [{ sessionId: 'ses_dernier', cwd: params.cwd }] });
  else if (method === 'session/set_config_option') { set[params.configId === 'm' ? 'model' : 'effort'] = params.value; reply({ configOptions: options() }); }
  else if (method === 'session/load') {
    if (params.sessionId === 'perdu') { no(-32002, 'not found'); return; }
    sessionId = params.sessionId;
    tell({ sessionUpdate: 'user_message_chunk', messageId: 'u', content: { type: 'text', text: 'avant' } });
    write('la réponse d’avant');
    reply({});
  } else if (method === 'session/prompt') work(params.prompt[0].text).then((stopReason) => reply({ stopReason }), (err) => no(-32603, err.message));
  else if (method === 'session/cancel') { for (const r of waiting.values()) r({ outcome: { outcome: 'cancelled' } }); stop?.(); } else no(-32601, 'inconnu');
});
