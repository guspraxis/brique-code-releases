// Live with an AI: what it is writing, and what it asks the person. Claude Code's own hooks send both here
// (projects.js liveHooks, through mcp-bridge.js); Codex's guard (garde.js) asks here too.
// Claude's question also stays in its terminal: the first answer counts.
const { afterCommand } = require('./tri');
const { hookRule, actionOf, keyOf, TALKS } = require('./droits');

const NO = 'La personne a dit non. Ne contourne pas : propose autre chose, ou demande-lui ce qu’elle veut.';
const MAX_TEXT = 200000;
const cut = (s, n) => (s.length > n ? `${s.slice(0, n)}\n…` : s);
const permission = (decision) => ({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } });
const bare = (s) => String(s || '').replace(/[^\p{L}\p{N}]+/gu, '');

class Direct {
  // hold(id, on): its terminal counts as waiting for the person. asked(id): a new question.
  // reason(id, request): why Brique's guard wants a yes for this command, or null.
  // rules(id, mode, body): what Brique answers before an action or a request (agent-hook.js). works(id, on): it started, or ended.
  // droits(id): Demander, Plan, Auto or Bypass (droits.js). canal(id): its channel gives what it writes.
  constructor({ hold = () => {}, asked = () => {}, reason = () => null, rules = () => null, works = () => {}, droits = () => 'auto', canal = () => false } = {}) {
    Object.assign(this, { hold, asked, reason, rules, works, droits, canal });
    this.kept = new Map(); // terminal id -> what the person said not to ask again, with « Demander »
    this.texts = new Map(); // terminal id -> { message, text, final, at }
    this.waiting = new Map(); // terminal id -> its questions, oldest first
    this.next = 1;
  }

  // One request of a hook. done(output): what the hook answers. Gives back what to call if the hook goes away.
  hook(id, body, done) {
    if (body.hook_event_name === 'MessageDisplay') {
      if (!body.agent_id && !this.canal(id)) this.wrote(id, body);
      done(null);
    } else if (body.hook_event_name === 'PermissionRequest') {
      if (this.droits(id) === 'bypass' && !TALKS.test(body.tool_name)) done(permission({ behavior: 'allow' }));
      else return this.ask(id, this.fromClaude(id, body), done);
    } else if (body.hook_event_name === 'PostToolUse') done(afterCommand(body));
    else if (body.hook_event_name === 'PreToolUse') done(hookRule(this.droits(id), body, this.rules(id, 'agent', body), this.kept.get(id)));
    else if (body.hook_event_name === 'UserPromptSubmit') { done(hookRule(this.droits(id), body, this.rules(id, 'prompt', body))); this.works(id, true); } else if (/^Stop(Failure)?$/.test(body.hook_event_name)) { done(null); this.works(id, false); }
    else if (body.garde && this.droits(id) === 'bypass') done({ oui: true });
    else if (body.garde) return this.ask(id, guarded(body), done);
    else done(null);
    return () => {};
  }

  wrote(id, { message_id: message, delta = '', final = false }) {
    const now = this.texts.get(id);
    const text = now?.message === message ? now.text : '';
    this.texts.set(id, { message, text: (text + delta).slice(0, MAX_TEXT), final, at: Date.now() });
  }

  // The answer being written, until the conversation itself has it (said: its last texts).
  writing(id, said = [], ready = false) {
    const now = this.texts.get(id);
    if (!now) return '';
    if (inside(now.text, said) || (ready && Date.now() - now.at > 3000)) { this.texts.delete(id); return ''; }
    return now.text;
  }

  ask(id, question, done) {
    const q = { ...question, key: `q${this.next++}`, done };
    const list = this.waiting.get(id) || [];
    this.waiting.set(id, [...list, q]);
    this.hold(id, true);
    this.asked(id, q);
    return () => this.drop(id, q);
  }

  question(id) {
    const q = this.waiting.get(id)?.[0];
    if (!q) return null;
    const { key, title, detail, why, plan, options, questions } = q;
    return { key, title, detail, why, plan, options, questions };
  }

  // The person's click: { option, text, answers }.
  answer(id, key, choice = {}) {
    const q = this.waiting.get(id)?.find((x) => x.key === key);
    if (!q) throw new Error('Cette question n’attend plus de réponse.');
    const output = q.reply(choice);
    this.drop(id, q);
    q.done(output);
  }

  // Answered elsewhere (its terminal), or its program stopped.
  drop(id, q = null) {
    const list = this.waiting.get(id) || [];
    const gone = q ? list.filter((x) => x === q) : list.slice(0, 1);
    const left = list.filter((x) => !gone.includes(x));
    if (left.length) this.waiting.set(id, left); else this.waiting.delete(id);
    if (gone.length) this.hold(id, Boolean(left.length));
    if (!q) for (const x of gone) x.done(null);
  }

  keep(id, key) { this.kept.set(id, (this.kept.get(id) || new Set()).add(key)); }

  forget(id) {
    while (this.waiting.has(id)) this.drop(id);
    this.texts.delete(id);
    this.kept.delete(id);
  }

  fromClaude(id, { tool_name: tool, tool_input: input = {}, permission_suggestions: rules }) {
    const say = permission;
    const no = (text) => say({ behavior: 'deny', message: text ? `La personne a répondu : ${text}` : NO });
    if (tool === 'AskUserQuestion' && Array.isArray(input.questions)) {
      return {
        title: 'te demande',
        questions: input.questions.map((q) => ({ question: String(q.question), multi: Boolean(q.multiSelect), options: (q.options || []).map((o) => ({ label: String(o.label), detail: String(o.description || '') })) })),
        reply: ({ answers, text }) => (answers ? say({ behavior: 'allow', updatedInput: { ...input, answers } }) : no(text)),
      };
    }
    if (tool === 'ExitPlanMode') {
      return {
        title: 'propose ce plan', detail: cut(String(input.plan || ''), 40000), plan: true, options: [['oui', 'Faire ce plan'], ['non', 'Revoir le plan']],
        reply: ({ option, text }) => (option === 'oui' ? say({ behavior: 'allow', updatedInput: input, updatedPermissions: [{ type: 'setMode', mode: 'acceptEdits', destination: 'session' }] }) : no(text || 'Revois le plan avec moi avant de commencer.')),
      };
    }
    const why = this.reason(id, { tool_name: tool, tool_input: input });
    // Brique's own guard asks each time, whatever was said before.
    const mine = !why && this.droits(id) === 'demander' ? keyOf(actionOf({ tool_name: tool, tool_input: input })) : null;
    const always = mine || (!why && Array.isArray(rules) && rules.length);
    return {
      ...described(tool, input), why, options: [['oui', 'Oui'], always && ['toujours', 'Oui, et ne plus demander'], ['non', 'Non']].filter(Boolean),
      reply: ({ option, text }) => (option === 'oui' ? say({ behavior: 'allow' })
        : option === 'toujours' && mine ? (this.keep(id, mine), say({ behavior: 'allow' })) : option === 'toujours' && always ? say({ behavior: 'allow', updatedPermissions: rules.map((r) => ({ ...r, destination: 'session' })) }) : no(text)),
    };
  }
}

const inside = (text, said) => { const mine = bare(text); return !mine || said.some((t) => bare(t).includes(mine)); };

function described(tool, input) {
  if (/^(Bash|PowerShell)$/.test(tool)) return { title: 'veut lancer cette commande', detail: cut(String(input.command || ''), 8000) };
  if (input.file_path) return { title: tool === 'Read' ? 'veut lire ce fichier' : 'veut modifier ce fichier', detail: String(input.file_path) };
  if (input.url) return { title: 'veut ouvrir cette page', detail: String(input.url) };
  return { title: `veut utiliser « ${tool.replace(/^mcp__/, '').replace(/__/g, ' › ')} »`, detail: cut(JSON.stringify(input, null, 1), 4000) };
}

const guarded = ({ command, why }) => ({
  title: 'veut lancer cette commande', detail: cut(String(command || ''), 8000), why, options: [['oui', 'Oui'], ['non', 'Non']],
  reply: ({ option, text }) => (option === 'oui' ? { oui: true } : { oui: false, message: text ? `La personne a répondu : ${text}` : NO }),
});

// What Codex is writing, read on its screen: the text after its last « • » that is not an action, down to its input box.
const ACTION = /^(Working|Ran|Running|Explor|Edit|Add|Delet|Called|Calling|Search|Updated|Update|Viewed|Blocked|Waiting|Waited|Interacted|Spawn|Context|Model changed|Starting|Booting|You |✔|⚠|■)/;
function codexWriting(screen) {
  const rows = String(screen || '').split('\n').map((l) => l.trimEnd());
  let end = rows.length - 1;
  while (end >= 0 && !/^›/.test(rows[end])) end--;
  if (end < 0 || !/esc to interrupt/.test(rows.slice(Math.max(0, end - 4)).join('\n'))) return '';
  let from = end - 1;
  while (from >= 0 && !/^[•›▸]/.test(rows[from])) from--;
  if (from >= 0 && (rows[from][0] !== '•' || ACTION.test(rows[from].slice(2)))) return '';
  const lines = rows.slice(Math.max(0, from), end).map((l, i) => (i === 0 && from >= 0 ? l.slice(2) : l.replace(/^ {2}/, '')));
  // A long line was cut to the width of the screen: put back together.
  const text = lines.reduce((all, l) => (!l.trim() ? `${all}\n\n` : /^\s*([•\-*]|\d+[.)])\s/.test(l) ? `${all}\n${l.replace(/^(\s*)•/, '$1-')}` : /\n$|^$/.test(all) ? all + l : `${all} ${l.trim()}`), '').replace(/\n{3,}/g, '\n\n').trim();
  return from < 0 && text ? `… ${text}` : text;
}

module.exports = { Direct, codexWriting, inside };
