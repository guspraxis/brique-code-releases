// What a command printed, without what teaches nothing: colours, progress bars, repeated lines, the list of tests that
// pass. Every later call of the AI reads it again. An error, a warning, a file: never touched.
const fs = require('fs');

const MAX_FILE = 5 * 1024 * 1024;
const MAX_WHOLE = 8000;
const COLOURS = /\x1b(?:\[[0-9;?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[()][A-Z0-9]|[=>])/g;
// Their output is what was asked: kept to the letter.
const READS = /^(?:cat|bat|type|more|less|head|tail|sed|awk|cut|sort|uniq|nl|wc|grep|egrep|rg|ag|find|fd|ls|dir|tree|stat|jq|yq|xxd|od|diff|cmp|echo|printf|curl|wget|sqlite3|psql|mysql|git|gh|Get-\w+|Select-\w+)$/i;
const PASSED = /^\s*(?:[✓✔√]|ok \d+\b(?!.*# (?:TODO|SKIP))|PASS\b|--- PASS|.* \.\.\. ok$)|\bPASSED\b(?:\s+\[\s*\d+%\])?\s*$/;
const AROUND = /^\s*(?:---|\.\.\.|duration_ms: .*|type: '\w+'|# Subtest: .*)?\s*$/;
const STEPS = /^\s*(?:npm (?:http|timing|sill|verb|warn deprecated)\b|Requirement already satisfied|(?:Downloading|Downloaded|Collecting|Using cached|Compiling|Unpacking|Selecting previously|Preparing to unpack|Setting up|Fetching|Installing|Resolving|Extracting|Pulling)\b|(?:Get|Hit|Ign):\d+ |\[\s*\d+%\]|.*[█▓░#=]{4}.*\d\s?%|.*\d\s?%.*[█▓░#=]{4})/;
const WRONG = /\b(?:errors?|erreurs?|fail(?:ed|ure|s)?|fatal|exception|panic|denied|not found|vulnerabilit)/i;
const ENOUGH = 4;

function firstWords(command) {
  return String(command || '').split(/&&|\|\||[;\n]/).map((part) => part.trim().replace(/^(?:\w+=\S*\s+)+/, '').split('|')[0].trim().split(/\s+/)[0]).filter((w) => w && !/^(?:cd|export|set|sleep|true)$/.test(w));
}

function shorter(command, text) {
  const first = firstWords(command);
  if (!text || !first.length || first.some((w) => READS.test(w.replace(/^.*[\\/]/, '').replace(/\.exe$/i, '')))) return text;
  const lines = text.replace(COLOURS, '').split('\n').map((l) => l.replace(/\s+$/, '').split('\r').pop());
  const out = [];
  let i = 0;
  // The lines from i that follow each other and pass the test; those that count, and where they end.
  const run = (is, beside = () => false) => {
    let n = 0;
    let end = i;
    for (let k = i; k < lines.length; k += 1) {
      if (is(lines[k])) { n += 1; end = k + 1; } else if (!beside(lines[k])) break;
      else if (n) end = k + 1;
    }
    return { n, end };
  };
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { if (out.length && out[out.length - 1] !== '') out.push(''); i += 1; continue; }
    const passed = PASSED.test(line) || AROUND.test(line) ? run((l) => PASSED.test(l) && !WRONG.test(l.split(/[✓✔√]|ok \d+/)[0]), (l) => AROUND.test(l)) : { n: 0 };
    const steps = STEPS.test(line) ? run((l) => STEPS.test(l) && !WRONG.test(l)) : { n: 0 };
    const same = run((l) => l === line);
    if (passed.n >= ENOUGH) { out.push(`[Brique : ${passed.n} tests réussis]`); i = passed.end; }
    else if (steps.n >= ENOUGH) { out.push(line, `[Brique : ${steps.n - 2} lignes d’avancement]`, lines[steps.end - 1]); i = steps.end; }
    else if (same.n >= ENOUGH) { out.push(line, `[Brique : la même ligne ${same.n} fois]`); i = same.end; }
    else { out.push(line); i += 1; }
  }
  const made = out.join('\n').replace(/\n+$/, '');
  return made.length < text.length * 0.85 && text.length - made.length > 200 ? made : text;
}

// Claude Code's hook after a command (projects.js liveHooks). null: left as it is.
function afterCommand({ tool_input: input = {}, tool_response: got }) {
  if (!got || typeof got.stdout !== 'string' || got.isImage || got.backgroundTaskId) return null;
  const { persistedOutputPath: file, persistedOutputSize: size, ...rest } = got;
  let printed = got.stdout;
  // Too long, Claude Code only shows its start, never how it ended: given whole when it is short once sorted.
  if (file) try { printed = size < MAX_FILE ? fs.readFileSync(file, 'utf8') : printed; } catch { return null; }
  const stdout = shorter(input.command, printed);
  const stderr = shorter(input.command, String(got.stderr || ''));
  if (stdout === printed && stderr === String(got.stderr || '')) return null;
  if (file && stdout.length > MAX_WHOLE) return null;
  return { hookSpecificOutput: { hookEventName: 'PostToolUse', updatedToolOutput: { ...rest, stdout, stderr } } };
}

module.exports = { shorter, afterCommand };
