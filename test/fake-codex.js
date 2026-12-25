// A small « codex app-server »: says what it got, asks before « COMMANDE … » and « FICHIER … ».
const readline = require('readline');
const mode = process.argv[2];
if (mode === 'vieux') { process.stderr.write('error: unrecognized subcommand'); process.exit(2); }
const send = (m) => process.stdout.write(`${JSON.stringify(m)}\n`);
const tell = (method, params) => send({ method, params: { threadId, ...params } });
let threadId = null;
let turn = null;
let n = 0;
const waiting = new Map();
const write = (text) => {
  const itemId = `m${++n}`;
  tell('item/started', { item: { type: 'agentMessage', id: itemId, text: '' } });
  for (const delta of text.match(/.{1,5}/gs)) tell('item/agentMessage/delta', { itemId, delta });
  tell('item/completed', { item: { type: 'agentMessage', id: itemId, text } });
};
const end = (status = 'completed', error = null) => { const id = turn; turn = null; tell('turn/completed', { turn: { id, status, error } }); };
const ask = (method, params) => new Promise((resolve) => { const id = 1000 + ++n; waiting.set(id, resolve); send({ id, method, params: { threadId, turnId: turn, ...params } }); });

async function work(text) {
  const command = /COMMANDE (.+)/.exec(text)?.[1];
  const file = /FICHIER (.+)/.exec(text)?.[1];
  if (/LIMITE/.test(text)) { end('failed', { message: 'You’ve hit your usage limit. Try again in 2 hours.' }); return; }
  if (/LONG/.test(text)) return; // until it is steered or stopped
  if (/TOMBE/.test(text)) process.exit(3);
  if (command) {
    tell('item/started', { item: { type: 'commandExecution', id: 'c1', command: `/bin/bash -lc '${command}'` } });
    const { decision } = await ask('item/commandExecution/requestApproval', { itemId: 'c1', command: `/bin/bash -lc '${command}'`, cwd: process.cwd(), proposedExecpolicyAmendment: command.split(' ') });
    tell('item/completed', { item: { type: 'commandExecution', id: 'c1', command, aggregatedOutput: decision } });
  }
  if (file) {
    tell('item/started', { item: { type: 'fileChange', id: 'f1', changes: [{ path: file, kind: { type: 'update' } }] } });
    const { decision } = await ask('item/fileChange/requestApproval', { itemId: 'f1' });
    tell('item/completed', { item: { type: 'fileChange', id: 'f1', status: decision === 'accept' ? 'completed' : 'declined', changes: [{ path: file, kind: { type: 'update' } }] } });
    write(decision);
  }
  setTimeout(() => { write(`Reçu : ${text}`); end(); }, 50);
}

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params, result } = JSON.parse(line);
  if (!method) { waiting.get(id)?.(result); return; }
  const reply = (r) => send({ id, result: r });
  if (method === 'initialize') reply({});
  else if (method === 'account/read') reply({ account: { type: 'chatgpt' }, requiresOpenaiAuth: true });
  else if (method === 'model/list') reply({ data: [{ id: 'usuel', model: 'usuel', displayName: 'Usuel', isDefault: true, defaultReasoningEffort: 'low', supportedReasoningEfforts: [{ reasoningEffort: 'low' }, { reasoningEffort: 'high' }] }, { id: 'fort', model: 'fort', displayName: 'Fort', supportedReasoningEfforts: [] }] });
  else if (method === 'config/read') reply({ config: { model: null, model_reasoning_effort: null } });
  else if (method === 'thread/start') { threadId = `neuf-${++n}`; reply({ thread: { id: threadId }, model: 'essai' }); } else if (method === 'thread/resume') {
    if (params.threadId === 'perdu') { send({ id, error: { code: -32600, message: 'no rollout found' } }); return; }
    threadId = params.threadId;
    reply({ thread: { id: threadId }, model: 'essai' });
  } else if (method === 'turn/start') {
    turn = `t${++n}`;
    reply({ turn: { id: turn } });
    tell('turn/started', { turn: { id: turn } });
    work(`${params.input[0].text}${/MODELE/.test(params.input[0].text) ? ` ${params.model}/${params.effort}` : ''}`);
  } else if (method === 'turn/steer') {
    if (!turn || params.expectedTurnId !== turn) { send({ id, error: { code: -32600, message: 'no active turn' } }); return; }
    reply({ turnId: turn });
    write(`En plus : ${params.input[0].text}`);
    if (/FINIS/.test(params.input[0].text)) end();
  } else if (method === 'turn/interrupt') { reply({}); end('interrupted'); } else if (id !== undefined) send({ id, error: { code: -32601, message: 'inconnu' } });
});
