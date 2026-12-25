// Demander, Plan, Auto, Bypass: what an AI may do alone, the same for every AI and changed while it works.
// Auto is Brique's own rule (accord.js, agent-hook.js): free in the project, a yes for what is risky.
const DROITS = ['demander', 'plan', 'auto', 'bypass'];
const isDroits = (d) => DROITS.includes(d);
const chosenDroits = (prefs) => (isDroits(prefs?.get('droits')) ? prefs.get('droits') : 'auto');

const PLAN = 'Brique : mode Plan. La personne veut d’abord un plan : ne change rien, lis ce qu’il faut, puis propose ton plan dans ta réponse. Elle te dira de le faire.';
const PLAN_ASKED = 'mode Plan : ne modifie rien et ne lance rien qui change quelque chose. Lis ce qu’il faut, puis réponds avec un plan clair, étape par étape. Tu le feras quand je te le dirai';

// A command that only looks: every part of it is known for that.
const LOOKS = /^(ls|dir|cat|type|head|tail|less|more|grep|egrep|rg|findstr|pwd|cd|echo|wc|tree|stat|file|sort|cut|nl|du|df|which|where|whoami|jq|diff|cmp|test|true|basename|dirname|realpath|Get-ChildItem|Get-Content|Get-Item|Get-Location|Set-Location|Select-String|Select-Object|Sort-Object|Where-Object|Measure-Object|Test-Path|Resolve-Path|Format-Table|Format-List|Out-String|gci|gc|sls)$/i;
const GIT_LOOKS = /^git\s+(status|log|diff|show|rev-parse|ls-files|blame|shortlog|describe|branch(\s+(-a|-r|-v|-vv|--list|--show-current))*\s*$|remote(\s+-v)?\s*$)/i;
const OTHER_LOOKS = /^(find\s(?!.*-(delete|exec|execdir|ok|okdir|fprint\w*|fls)\b)|sed\s+-n\s+[\d,$]+p(\s|$)|(node|npm|pnpm|yarn|bun|python3?|git|cargo|go|java|dotnet)\s+(-v|--version|version)\s*$|npm\s+(ls|list|view|outdated)\b)/i;
function looksOnly(command) {
  const text = String(command || '').replace(/\d?>\s*(&\d|\/dev\/null|\$null|nul\b)/gi, ' ').replace(/\bsed\s+-n\s+(['"])([\d,$]+p)\1/g, 'sed -n $2').trim();
  if (!text) return false;
  // What is in quotes neither splits a command nor writes; what runs another command inside does.
  if (/`|\$\(|<\(|\b(sort|tree|git)\b.*\s(-o|--output)\b/i.test(text)) return false;
  const bare = text.replace(/'[^']*'|"[^"]*"/g, (q) => q[0] + 'x'.repeat(q.length - 2) + q[0]);
  if (/[>{}&](?!&)/.test(bare.replace(/&&/g, ';'))) return false;
  return bare.split(/&&|\|\||[;|\n]/).map((p) => p.trim()).filter(Boolean)
    .every((p) => LOOKS.test(p.split(/\s+/)[0]) || GIT_LOOKS.test(p) || OTHER_LOOKS.test(p));
}

// said: what Brique's own rule answers, { ok }, { ask: why } or { refuse: why }. what: { command }, { change: true } or {}.
function apply(droits, said, { command = null, change = false } = {}) {
  if (said.refuse) return said;
  if (droits === 'bypass') return { ok: true };
  if (droits !== 'plan' && droits !== 'demander') return said;
  if (!change && (command === null || looksOnly(command))) return said;
  return droits === 'plan' ? { refuse: PLAN } : 'ask' in said ? said : { ask: '' };
}

const CHANGES = /^(Edit|Write|MultiEdit|NotebookEdit)$/;
const TALKS = /^(AskUserQuestion|ExitPlanMode|EnterPlanMode)$/; // to the person, never answered for them
const actionOf = ({ tool_name: tool, tool_input: input = {} }) => ({ command: /^(Bash|PowerShell)$/.test(tool) ? String(input?.command || '') : null, change: CHANGES.test(tool) });
// What « Oui, et ne plus demander » remembers with « Demander »: every change of a file, or that command.
const keyOf = ({ command, change }) => (change ? 'fichiers' : command);

// The same for Claude Code's hooks. said: what Brique's hook answers already, or null. kept: the « ne plus demander ».
function hookRule(droits, body, said, kept = new Set()) {
  const out = said?.hookSpecificOutput || {};
  if (body.hook_event_name === 'UserPromptSubmit') {
    return droits === 'plan' ? { ...said, hookSpecificOutput: { ...out, hookEventName: 'UserPromptSubmit', additionalContext: [out.additionalContext, `Brique : ${PLAN_ASKED}.`].filter(Boolean).join('\n') } } : said;
  }
  if (body.hook_event_name !== 'PreToolUse' || droits === 'auto' || TALKS.test(body.tool_name)) return said;
  const why = out.permissionDecisionReason;
  const before = { deny: { refuse: why }, ask: { ask: why } }[out.permissionDecision] || { ok: true };
  const action = actionOf(body);
  let now = apply(droits, before, action);
  if (now.ask === '' && kept.has(keyOf(action))) now = before;
  if (now === before) return said;
  const [permissionDecision, reason] = now.refuse ? ['deny', now.refuse] : now.ok ? ['allow', ''] : ['ask', now.ask];
  return { ...said, hookSpecificOutput: { ...out, hookEventName: 'PreToolUse', permissionDecision, permissionDecisionReason: reason || (now.ok ? 'Brique : mode Bypass.' : 'Brique : la personne veut dire oui à chaque étape.') } };
}

module.exports = { hookRule, actionOf, keyOf, TALKS, DROITS, isDroits, chosenDroits, looksOnly, apply, PLAN, PLAN_ASKED };
