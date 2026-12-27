// Stand-in for an AI CLI in UI tests: shows a prompt, "works" for 2 s after each line, can crash on demand.
// Like a real agent it can write files in the game folder:
// - "FICHIER <path> <content>" writes that file (team requests, proposals...);
// - a helper brief ("écris equipe/rapports/<nom>.md") gets a short report written when the work is done;
// - "FAIRE <path>" as a helper's task: it writes that file;
// - "EQUIPE <json>" calls Brique's MCP tool « equipe » with these arguments, through the project's own MCP server;
// - "APERCU <json>", "WEB <json>": the same for the tools « apercu » and « web »;
// - "IMAGE <path>" makes a small picture and looks at it; "SOUS-AGENT <s> <name>" starts one for that many seconds;
// - "ATTENDRE <s>" works that many seconds (a long task: Brique counts a task as finished after 8 s of work), also
//   inside a helper's brief;
// - "QUESTIONS" asks its terminal what CLIs ask: where the cursor is, what terminal it is, its status (ConPTY answers
//   those itself) and two palette colours (ConPTY passes these on to the pages; on this Windows it does not pass
//   their answers back), then says which answers came: never two for one question, whatever pages show it.
// - "DIRECT commande|choix|plan": writes an answer bit by bit and asks, through Brique's bridge like Claude Code's hooks do.
// - "PLANTER" in a helper's brief: the CLI stops at once with code 3 (a
//   crash, a usage limit…), before any report.
// - "LIMITE": its subscription's limit is reached, in the CLIs' words.
// - "PERDRE …": the first time, takes the line away and does nothing.
// - "DEMANDER": asks a permission question like Claude Code's (« Do you want to proceed? ❯ 1. Yes ») until « 1 » is
//   pressed, then takes the question off the screen; anything else typed meanwhile is shown after the answer
//   (« Tapé pendant la question : … »): Brique must type nothing there.
const fs = require('fs');
const path = require('path');
const name = process.argv[2] || 'agent';

// A review (relecture.js): the work on stdin; « BUG » in it is a problem.
if (process.argv.includes('--relecture')) {
  const work = fs.readFileSync(0, 'utf8');
  console.log(/^\+.*BUG/m.test(work) ? 'src/x.js : BUG laissé, enlève-le' : 'OK');
  process.exit(0);
}

const brique = () => JSON.parse(fs.readFileSync('.brique/mcp.json', 'utf8')).mcpServers.Brique;
// A tool of Brique, called like Claude Code does (over HTTP) or like the others (a program).
async function callTool(name, params) {
  const call = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: params } });
  if (process.env.BRIQUE_JETON) {
    const res = await fetch(brique().url, { method: 'POST', headers: { 'x-brique-pont': process.env.BRIQUE_JETON, 'x-brique-agent': process.env.BRIQUE_TAG }, body: call });
    return JSON.parse(/^data: (.+)$/m.exec(await res.text())[1]).result.content;
  }
  const { command, args, env } = JSON.parse(fs.readFileSync('.agents/mcp_config.json', 'utf8')).mcpServers.Brique;
  const child = require('child_process').spawn(command, args, { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'ignore'] });
  child.stdin.write(`${call}\n`);
  let got = '';
  for await (const d of child.stdout) { got += d; if (got.includes('\n')) break; }
  child.kill();
  return JSON.parse(got).result.content;
}

// What Claude Code's own hooks send (projects.js liveHooks).
async function direct(kind) {
  const hook = async (body) => (await fetch(new URL('/direct', brique().url), { method: 'POST', headers: { 'x-brique-pont': process.env.BRIQUE_JETON, 'x-brique-terminal': process.env.BRIQUE_TERM_ID }, body: JSON.stringify(body) })).text();
  const answer = ['Je prépare la page **Contact**.\n\n', '- un formulaire simple\n', '- une carte\n', '- les horaires\n'];
  for (const [index, delta] of answer.entries()) { await hook({ hook_event_name: 'MessageDisplay', message_id: 'm1', index, delta, final: index === 3 }); await new Promise((r) => setTimeout(r, 700)); }
  says(answer.join(''));
  const asks = {
    commande: ['Bash', { command: 'rm -rf anciennes-photos' }],
    choix: ['AskUserQuestion', { questions: [{ question: 'Quelle couleur pour le bouton ?', header: 'Couleur', multiSelect: false, options: [{ label: 'Orange', description: 'Comme le logo' }, { label: 'Noir', description: 'Plus sobre' }] }, { question: 'Quels jours ouvrir ?', header: 'Jours', multiSelect: true, options: [{ label: 'Lundi', description: '' }, { label: 'Samedi', description: '' }] }] }],
    plan: ['ExitPlanMode', { plan: '## Page Contact\n\n1. Le formulaire\n2. La carte' }],
  };
  const [tool_name, tool_input] = asks[kind];
  const got = await hook({ hook_event_name: 'PermissionRequest', tool_name, tool_input, permission_suggestions: [{ type: 'addRules', rules: [{ toolName: 'Bash' }], behavior: 'allow', destination: 'localSettings' }] });
  says(`Réponse reçue : ${got}`);
}

function actLike(text) {
  const live = /^DIRECT (\w+)$/.exec(text);
  if (live) direct(live[1]).catch((err) => says(`Raté : ${err.message}`));
  const file = /^FICHIER (\S+) (.+)$/s.exec(text) || /^Crée le fichier (\S+) avec juste le mot (\S+)/.exec(text);
  if (file) {
    fs.mkdirSync(path.dirname(path.resolve(file[1])), { recursive: true });
    fs.writeFileSync(path.resolve(file[1]), file[2]);
  }
  // One of the requests of « Avec ou sans Brique ».
  if (/salon de coiffure/.test(text)) {
    fs.writeFileSync('index.html', `<!doctype html><html lang="fr"><meta name="viewport" content="width=device-width"><title>Chez Lila</title><h1>Chez Lila</h1><p>Mardi 9h à 19h. Coupe 25 €.</p>
<form><label>Nom <input name="nom" required></label><label>Téléphone <input type="tel" name="tel" required></label><label>Jour <input type="date" name="jour" required></label><button>Réserver</button></form><p id="ok"></p>
<script>document.querySelector('form').onsubmit = (e) => { e.preventDefault(); document.querySelector('#ok').textContent = 'Merci ' + e.target.nom.value; };</script></html>`);
  }
  const tool = /^(EQUIPE|APERCU|WEB) ([{[].*[}\]])/.exec(text);
  for (const input of tool ? [JSON.parse(tool[2])].flat() : []) {
    callTool(tool[1].toLowerCase(), input).then((content) => {
      if (tool[1] !== 'EQUIPE') { uses('z', `mcp__Brique__${tool[1].toLowerCase()}`, input); gives('z', content); }
      process.stdout.write(`\r\nOutil : ${content.map((c) => c.text || c.type).join(' / ').replace(/\s+/g, ' ')}\r\n> `);
    });
  }
  const image = /^IMAGE (\S+)/.exec(text)?.[1];
  if (image) {
    fs.writeFileSync(path.resolve(image), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==', 'base64'));
    uses('i', 'Read', { file_path: path.resolve(image) }); gives('i', 'vu');
  }
  const sub = /^SOUS-AGENT (\d+) (.+)/.exec(text);
  if (sub) {
    const now = turn;
    uses('s', 'Task', { description: sub[2], prompt: sub[2] });
    setTimeout(() => { const then = turn; turn = now; gives('s', 'fait'); turn = then; }, sub[1] * 1000);
  }
  const task = /Ta tâche : FAIRE (\S+)/.exec(text); // a helper that changes a file
  if (task) {
    fs.mkdirSync(path.dirname(path.resolve(task[1])), { recursive: true });
    fs.writeFileSync(path.resolve(task[1]), `${name}\n`);
  }
  const report = /(?:écris|réécris) (equipe\/rapports\/[a-z0-9-]+\.md)/.exec(text);
  if (report) fs.writeFileSync(path.resolve(report[1]), `Fait : travail de test (${name}).\nChemins : StarterGui.HUD`);
}
// The conversation Brique asked for, as the real CLIs get it (agents.js sessionArgs): its own one, new or resumed.
const args = process.argv.slice(3);
const after = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : null);
// BRIQUE_FAKE_FIL: the conversation is also written like Claude Code writes it, with a few actions (« Conversation » test).
let turn = 0;
function record(type, message, more = {}) {
  const id = after('--session-id') || after('--resume');
  if (!process.env.BRIQUE_FAKE_FIL || !id) return;
  const file = path.join(process.env.CLAUDE_CONFIG_DIR, 'projects', process.cwd().replace(/[^a-zA-Z0-9]/g, '-'), `${id}.jsonl`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, `${JSON.stringify({ type, cwd: process.cwd(), timestamp: new Date().toISOString(), message, ...more })}\n`);
}
const uses = (id, tool, input) => record('assistant', { role: 'assistant', content: [{ type: 'tool_use', id: `${turn}${id}`, name: tool, input }] });
const gives = (id, content, more, bad) => record('user', { role: 'user', content: [{ type: 'tool_result', tool_use_id: `${turn}${id}`, content, is_error: bad || undefined }] }, more);
const says = (text) => record('assistant', { role: 'assistant', content: [{ type: 'text', text }] });
function converse(text) {
  if (!process.env.BRIQUE_FAKE_FIL) return;
  // A step of Autopilot that changes nothing.
  if (/^Critère de réussite/.test(text)) { says(/impossible/.test(text) ? 'Il manque le total.' : 'C’est bon.\n\nÉTAPE VALIDÉE'); return; }
  const step = /^(VERIFIER|REGARDER) .*Étape du plan/s.exec(text);
  if (step) { says(step[1] === 'VERIFIER' ? 'Tout marche.\n\nÉTAPE VALIDÉE' : 'Je ne suis pas sûre.'); return; }
  const dir = process.cwd();
  turn++;
  says('Je regarde comment le site est fait, puis j’ajoute la réservation.');
  uses('a', 'Read', { file_path: path.join(dir, 'index.html') }); gives('a', '<h1>Guitare</h1>');
  uses('b', 'Grep', { pattern: 'réserver' }); gives('b', 'index.html');
  uses('c', 'Edit', { file_path: path.join(dir, 'calendrier.js'), old_string: 'x', new_string: 'y' });
  fs.writeFileSync('calendrier.js', `// Les jours libres\nexport const jours = ['lundi', 'mercredi'];\nexport function reserver(jour) {\n  return jours.includes(jour); // ${turn}\n}\n`);
  gives('c', 'ok', { toolUseResult: { structuredPatch: [{ lines: [" export const jours = ['lundi'];", '-export function reserver() {}', '+export function reserver(jour) {', '+  return jours.includes(jour);', '+}'] }] } });
  uses('d', 'Bash', { command: 'npm test', description: 'Lancer les tests' }); gives('d', 'Tests:       12 passed, 12 total');
  says(`Tu as demandé : ${text.slice(0, 60)}\n\n## Ce qui a changé\n\nLe calendrier accepte maintenant une **réservation par jour** :\n\n- on choisit un jour libre dans \`calendrier.js\`\n- un jour déjà pris est refusé\n\n| Jour | Libre |\n|---|---|\n| Lundi | oui |\n| Mardi | non |\n\n\`\`\`js\nreserver('lundi'); // true\n\`\`\`\n\nPour essayer, ouvre [la page](http://localhost:3000) et clique sur un jour.`);
}
const out = (s) => process.stdout.write(s);
const session = after('--resume') ? `reprise ${after('--resume')}`
  : after('--session-id') ? `nouvelle ${after('--session-id')}`
    : args.includes('--continue') || args.includes('--last') ? 'reprise de la dernière'
      : args[0] === 'resume' ? `reprise ${args[1]}` : 'sans id';
// The terminal id shows that Brique passes BRIQUE_TERM_ID (the game hook names its flag files after it), the slot that
// it passes BRIQUE_SLOT (the agent's record in brique.json).
out(`\x1b[1m${name}\x1b[0m faux agent prêt (pid ${process.pid}, session ${session}, case ${process.env.BRIQUE_SLOT || '?'}, terminal ${process.env.BRIQUE_TERM_ID || '?'})\r\n> `);

let line = '';
let working = null;
let answers = null;
const ANSWERS = /\x1b\]4;(\d+);rgb:[0-9a-fA-F/]+(?:\x07|\x1b\\)|\x1b\[\d+;\d+R|\x1b\[\?[\d;]*c|\x1b\[0n/g;
const answerName = (seq, index) => (index ? `couleur${index}` : seq.endsWith('R') ? 'position' : seq.endsWith('c') ? 'terminal' : 'etat');
let asking = false;
let lost = false;
let typedInQuestion = '';
if (process.stdin.isTTY) process.stdin.setRawMode(true);
process.stdin.on('data', (buf) => {
  let data = buf.toString();
  if (answers) data = data.replace(ANSWERS, (seq, index) => { answers.push(answerName(seq, index)); return ''; });
  for (const ch of data) {
    if (asking) {
      if (ch !== '1') { typedInQuestion += ch === '\r' ? '⏎' : ch; continue; }
      asking = false;
      // Back where the question began, and everything below it erased.
      out(`\x1b8\x1b[J${typedInQuestion ? `Tapé pendant la question : ${typedInQuestion}\r\n` : ''}Réponse : oui\r\n> `);
      typedInQuestion = '';
      continue;
    }
    if (ch === '\r') {
      const text = line;
      line = '';
      if (/^PERDRE/.test(text) && !lost) { lost = true; out('\r\x1b[2K> '); continue; }
      // A new request while working: the old work line goes away, like a real CLI redraws its screen.
      if (working) { clearInterval(working); working = null; out('\r\x1b[2K'); }
      out('\r\n');
      if (/^TOMBER/.test(text) && !/interrompue/.test(text)) { fs.writeFileSync('moitie.js', 'à moitié'); process.exit(3); }
      if (text === 'crash' || /^Tu es une aide.*PLANTER/.test(text)) process.exit(3);
      if (text === 'QUESTIONS') { answers = []; out('\x1b]4;1;?\x07\x1b]4;2;?\x07\x1b[6n\x1b[c\x1b[5n'); }
      if (text === 'DEMANDER') {
        asking = true;
        out('\x1b7 Tool use\r\n   Roblox_Studio - execute_luau (MCP)\r\n\r\n Do you want to proceed?\r\n ❯ 1. Yes\r\n   2. No\r\n');
        continue;
      }
      record('user', { role: 'user', content: text });
      let n = 0;
      const long = /(?:^|Ta tâche : )ATTENDRE (\d+)/.exec(text);
      const ticks = long ? Math.ceil((Number(long[1]) * 1000) / 700) : 2;
      clearInterval(working);
      working = setInterval(() => {
        out(`\r✻ Working (${n++}s · esc to interrupt)`);
        if (n > ticks) {
          clearInterval(working);
          working = null;
          actLike(text);
          if (!/^DIRECT/.test(text)) converse(text);
          if (text === 'QUESTIONS' && answers) { out(`\r\x1b[2KRéponses : ${answers.sort().join(',') || 'aucune'}\r\n`); answers = null; }
          if (text === 'LIMITE') out('\r\x1b[2KYou\'ve hit your usage limit. Try again in 2 hours.\r\n> ');
          else out(`\r\x1b[2KReçu : ${text}\r\n> `);
        }
      }, 700);
    } else if (ch === '\x15') { line = ''; } else if (ch === '\x7f') {
      line = line.slice(0, -1);
    } else {
      line += ch;
      // While "working", typed text is not echoed: a long echo would wrap and leave the old work line on screen
      // (real CLIs redraw their input box instead).
      if (!working) out(ch);
    }
  }
});
