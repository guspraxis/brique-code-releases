// Stand-in for an AI CLI in UI tests: shows a prompt, "works" for 2 s after each line, can crash on demand.
// Like a real agent it can write files in the game folder:
// - "FICHIER <path> <content>" writes that file (team requests, proposals...);
// - a helper brief ("écris equipe/rapports/<nom>.md") gets a short report written when the work is done;
// - "FAIRE <path>" as a helper's task: it writes that file;
// - "EQUIPE <json>" calls Brique's MCP tool « equipe » with these arguments, through the project's own MCP server;
// - "ATTENDRE <s>" works that many seconds (a long task: Brique counts a task as finished after 8 s of work), also
//   inside a helper's brief;
// - "QUESTIONS" asks its terminal what CLIs ask: where the cursor is, what terminal it is, its status (ConPTY answers
//   those itself) and two palette colours (ConPTY passes these on to the pages; on this Windows it does not pass
//   their answers back), then says which answers came: never two for one question, whatever pages show it.
// - "PLANTER" in a helper's brief: the CLI stops at once with code 3 (a
//   crash, a usage limit…), before any report.
// - "LIMITE": its subscription's limit is reached, in the CLIs' words.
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

function actLike(text) {
  const file = /^FICHIER (\S+) (.+)$/.exec(text);
  if (file) {
    fs.mkdirSync(path.dirname(path.resolve(file[1])), { recursive: true });
    fs.writeFileSync(path.resolve(file[1]), file[2]);
  }
  const tool = /^EQUIPE (\{.*?\})/.exec(text);
  if (tool) {
    const { command, args, env } = JSON.parse(fs.readFileSync('.brique/mcp.json', 'utf8')).mcpServers.Brique;
    const call = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'equipe', arguments: JSON.parse(tool[1]) } });
    const child = require('child_process').spawn(command, args, { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'ignore'] });
    child.stdout.on('data', (d) => { process.stdout.write(`\r\nOutil : ${JSON.parse(d).result.content.map((c) => c.text).join(' / ').replace(/\s+/g, ' ')}\r\n> `); child.kill(); });
    child.stdin.write(`${call}\n`);
  }
  const task = /Ta tâche : FAIRE (\S+)/.exec(text); // a helper that changes a file
  if (task) {
    fs.mkdirSync(path.dirname(path.resolve(task[1])), { recursive: true });
    fs.writeFileSync(path.resolve(task[1]), `${name}\n`);
  }
  const report = /(?:écris|réécris) (equipe\/rapports\/[a-z0-9-]+\.md)/.exec(text);
  if (report) fs.writeFileSync(path.resolve(report[1]), `Fait : travail de test (${name}).\nChemins : StarterGui.HUD`);
}
const out = (s) => process.stdout.write(s);
// The conversation Brique asked for, as the real CLIs get it (agents.js sessionArgs): its own one, new or resumed.
const args = process.argv.slice(3);
const after = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : null);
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
      // A new request while working: the old work line goes away, like a real CLI redraws its screen.
      if (working) { clearInterval(working); working = null; out('\r\x1b[2K'); }
      out('\r\n');
      if (text === 'crash' || /^Tu es une aide.*PLANTER/.test(text)) process.exit(3);
      if (text === 'QUESTIONS') { answers = []; out('\x1b]4;1;?\x07\x1b]4;2;?\x07\x1b[6n\x1b[c\x1b[5n'); }
      if (text === 'DEMANDER') {
        asking = true;
        out('\x1b7 Tool use\r\n   Roblox_Studio - execute_luau (MCP)\r\n\r\n Do you want to proceed?\r\n ❯ 1. Yes\r\n   2. No\r\n');
        continue;
      }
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
          if (text === 'QUESTIONS' && answers) { out(`\r\x1b[2KRéponses : ${answers.sort().join(',') || 'aucune'}\r\n`); answers = null; }
          if (text === 'LIMITE') out('\r\x1b[2KYou\'ve hit your usage limit. Try again in 2 hours.\r\n> ');
          else out(`\r\x1b[2KReçu : ${text}\r\n> `);
        }
      }, 700);
    } else if (ch === '\x7f') {
      line = line.slice(0, -1);
    } else {
      line += ch;
      // While "working", typed text is not echoed: a long echo would wrap and leave the old work line on screen
      // (real CLIs redraw their input box instead).
      if (!working) out(ch);
    }
  }
});
