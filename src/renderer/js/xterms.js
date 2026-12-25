// One xterm.js instance per running terminal, kept alive while views change.
import { h, toast } from './ui.js';
import { fromClipboard, acceptDrops, mention } from './attach.js';

const terms = new Map(); // id -> { term, fit, el, observer, recent, trustPrompt, onTrust }

const THEME = {
  background: '#121315',
  foreground: '#e6e6e4',
  cursor: '#f26b2e',
  cursorAccent: '#121315',
  selectionBackground: 'rgba(242, 107, 46, 0.35)',
  black: '#1f2023', red: '#f07167', green: '#5ad68a', yellow: '#f3c64b',
  blue: '#5aa9f0', magenta: '#c08cf0', cyan: '#5ccfd6', white: '#dcdcda',
  brightBlack: '#81858b', brightRed: '#ff8f86', brightGreen: '#7be3a3', brightYellow: '#ffd76e',
  brightBlue: '#82bdf5', brightMagenta: '#d3a8f5', brightCyan: '#86dfe4', brightWhite: '#ffffff',
};

const ANSI = /\x1b\[[0-9;?]*[ -\/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\x1b[@-_]/g;

export function stripAnsi(text) {
  return String(text).replace(ANSI, '');
}

export function ensureTerm(id) {
  let entry = terms.get(id);
  if (entry) return entry;
  const term = new window.Terminal({
    fontFamily: '"Cascadia Mono", "Cascadia Code", Consolas, monospace',
    fontSize: 13,
    lineHeight: 1.15,
    // Not blinking: an animation that never stops keeps the processor awake.
    cursorBlink: false,
    allowProposedApi: true,
    scrollback: 5000,
    theme: THEME,
    windowsPty: { backend: 'conpty', buildNumber: 22631 },
  });
  const fit = new window.FitAddon.FitAddon();
  term.loadAddon(fit);
  const el = h('div', { class: 'xterm-host', style: { width: '100%', height: '100%' } });
  entry = { id, term, fit, el, opened: false, recent: '', trustPrompt: false, listeners: new Set(), sent: null };
  el.addEventListener('contextmenu', (e) => { e.preventDefault(); showMenu(entry, e.clientX, e.clientY); });
  // The person touches or clicks this terminal on this page: the agent takes this page's size (PC window or tablet).
  el.addEventListener('pointerdown', () => claim(entry), true);
  el.addEventListener('focusin', () => claim(entry));
  // Files dropped on a terminal: saved, then their path is typed (the person adds the question and presses Enter).
  acceptDrops(el, (files) => { term.paste(`${mention(files)} `); term.focus(); });
  // Copy / paste like Windows Terminal: Ctrl+C copies when text is selected (otherwise it stops the agent),
  // Ctrl+V pastes text, or an image / Explorer files (saved in the game folder, their path is typed for the agent).
  term.attachCustomKeyEventHandler((e) => {
    // F8 is « parler » (voice-ui.js listens on the page): not a key for the agent.
    if (e.key === 'F8') return false;
    if (e.type !== 'keydown' || !e.ctrlKey || e.altKey) return true;
    const key = e.key.toLowerCase();
    // On a tablet the clipboard is the tablet's own, not the PC's: let the browser copy and paste (xterm copies the
    // selection and types what is pasted).
    if (window.brique.web && (key === 'v' || (key === 'c' && term.hasSelection()))) return false;
    if (key === 'c' && (e.shiftKey || term.hasSelection())) {
      e.preventDefault();
      copySelection(entry);
      return false;
    }
    if (key === 'v') {
      e.preventDefault();
      pasteInto(entry);
      return false;
    }
    if (key === 'a' && e.shiftKey) {
      e.preventDefault();
      term.selectAll();
      return false;
    }
    return true;
  });
  term.onData((data) => {
    window.brique.term.write(id, data);
    // Only a real answer (Enter, arrows, a digit) closes the trust banner. xterm also sends
    // focus reports (ESC [ I / ESC [ O) and query replies on its own when panes are clicked.
    if (entry.trustPrompt && isAnswer(data)) { entry.trustAnswered = true; showTrust(entry, false); }
  });
  terms.set(id, entry);
  return entry;
}

// The pages showing an agent each have their size; the one the person uses gives its size to the agent (main
// terminals.js claim). Sent with this page's size, so the PC applies it at once.
function claim(entry) {
  if (!entry.opened || !entry.el.isConnected || !(entry.term.cols > 1)) return;
  window.brique.term.claim(entry.id, entry.term.cols, entry.term.rows);
}

export function claimTerm(id) {
  const entry = terms.get(id);
  if (entry) claim(entry);
}

// The agent's real size (main terminals.js), maybe another page's (the PC window, a tablet): then its text may be cut
// badly here, and the pane offers to take it (swarm.js).
const agentSizes = new Map(); // id -> { cols, rows }
const sizeListeners = new Set();
let sizeTimer = null;
function sizesChanged(now) {
  clearTimeout(sizeTimer);
  const run = () => { for (const fn of sizeListeners) fn(); };
  // After a resize, the PC's answer (the agent's new size) comes first when this page has the size.
  if (now) run(); else sizeTimer = setTimeout(run, 800);
}
export function setAgentSize(id, cols, rows) {
  if (!(cols > 1 && rows > 1)) return;
  agentSizes.set(id, { cols, rows });
  const entry = terms.get(id);
  if (entry?.sent && entry.sent.cols === cols && entry.sent.rows === rows) entry.asked = 0;
  sizesChanged(true);
}
export function onSizesChange(fn) {
  sizeListeners.add(fn);
  return () => sizeListeners.delete(fn);
}
export function otherSize(id) {
  const entry = terms.get(id);
  const real = agentSizes.get(id);
  if (!entry || !real || !entry.opened || !entry.el.isConnected) return false;
  // Just resized here: the PC's answer is on its way.
  if (entry.asked && Date.now() - entry.asked < 800) return false;
  return real.cols !== entry.term.cols || real.rows > entry.term.rows;
}

// Back to this page (window clicked, tablet tab shown again): the agents it shows take its size.
export function claimShown() {
  for (const entry of terms.values()) if (entry.el.isConnected && entry.el.clientWidth >= 20) claim(entry);
}

// On a tablet the PC's clipboard is out of reach (and must not be overwritten from there): copy in the page itself,
// inside the person's tap (http pages have no clipboard API). Also « Copier le journal » (accounts.js).
export function copyHere(text) {
  const area = h('textarea', { style: { position: 'fixed', left: '-9999px', top: '0' } });
  area.value = text;
  document.body.append(area);
  area.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* refused */ }
  area.remove();
  return ok;
}

export async function copySelection(entry) {
  const text = entry.term.getSelection();
  if (!text) return false;
  const clean = text.replace(/[ \t]+$/gm, '');
  if (window.brique.web) {
    const ok = copyHere(clean);
    entry.term.clearSelection();
    toast(ok ? 'Copié sur cet appareil.' : 'Copie refusée par le navigateur : sélectionne puis Ctrl+C.', ok ? 'ok' : 'error', 2200);
    return ok;
  }
  await window.brique.clipboard.write(clean);
  entry.term.clearSelection();
  toast('Copié. Ctrl+V pour coller dans un autre terminal.', 'ok', 1800);
  return true;
}

export async function pasteInto(entry) {
  // A tablet's clipboard cannot be read from an http page: say where pasting works (never the PC's clipboard).
  if (window.brique.web) {
    toast('Pour coller ici : Ctrl+V avec un clavier, ou colle ton texte dans la barre « Demande quelque chose… » en bas (appui long › Coller), puis Envoyer.', 'info', 9000);
    return;
  }
  const text = await window.brique.clipboard.read().catch(() => '');
  if (text) {
    entry.term.paste(text);
  } else {
    const files = await fromClipboard();
    if (files.length) {
      entry.term.paste(`${mention(files)} `);
      toast(files[0].kind === 'image' ? 'Image collée : écris ta demande et appuie sur Entrée.' : 'Fichier collé : écris ta demande et appuie sur Entrée.', 'ok', 3000);
    } else {
      window.brique.term.write(entry.id, '\x16');
    }
  }
  entry.term.focus();
}

// Right-click menu on a terminal: copy, paste, select all.
function showMenu(entry, x, y) {
  document.querySelector('.term-menu')?.remove();
  const close = () => { menu.remove(); document.removeEventListener('mousedown', outside, true); };
  const outside = (e) => { if (!menu.contains(e.target)) close(); };
  const item = (label, keys, fn, disabled = false) => h('button', { disabled, onclick: () => { close(); fn(); } }, h('span', {}, label), h('kbd', {}, keys));
  const menu = h('div', { class: 'term-menu', style: { left: `${x}px`, top: `${y}px` } },
    item('Copier', 'Ctrl+C', () => copySelection(entry), !entry.term.hasSelection()),
    item('Coller', 'Ctrl+V', () => pasteInto(entry)),
    item('Tout sélectionner', 'Ctrl+Maj+A', () => entry.term.selectAll()));
  document.body.append(menu);
  const r = menu.getBoundingClientRect();
  if (r.right > innerWidth) menu.style.left = `${innerWidth - r.width - 8}px`;
  if (r.bottom > innerHeight) menu.style.top = `${innerHeight - r.height - 8}px`;
  setTimeout(() => document.addEventListener('mousedown', outside, true), 0);
}

function isAnswer(data) {
  return data === '\r' || /^\x1b\[[AB]$/.test(data) || /^[0-9]$/.test(data);
}

function showTrust(entry, value) {
  if (entry.trustPrompt === value) return;
  entry.trustPrompt = value;
  for (const fn of entry.listeners) fn(value);
}

// CLIs ask "do you trust this folder?" on the first launch in a game folder.
// TUIs often move the cursor instead of printing spaces, so match with spaces removed.
const TRUST = /(trusteveryworktree|oneyoutrust|trustthisfolder|trust(this|the)(files|directory|contents)|doyoutrust)/i;

export function writeData(id, data) {
  const entry = ensureTerm(id);
  entry.term.write(data);
  entry.recent = (entry.recent + stripAnsi(data).replace(/\s+/g, '')).slice(-3000);
  if (!entry.trustAnswered && TRUST.test(entry.recent)) showTrust(entry, true);
}

// The PC reads the agent's screen too (main terminals.js): the question is there, or gone (answered on any page).
export function setTrust(id, on) {
  const entry = on ? ensureTerm(id) : terms.get(id);
  if (!entry) return;
  entry.trustAnswered = !on;
  showTrust(entry, on);
}

export function onTrustChange(id, fn) {
  const entry = ensureTerm(id);
  entry.listeners.add(fn);
  return () => entry.listeners.delete(fn);
}

export function hasTrustPrompt(id) {
  return terms.get(id)?.trustPrompt || false;
}

// Claude Code preselects "No, exit" in an unnumbered list; Antigravity preselects "Yes";
// the others number their choices.
export function answerTrust(id, agentId) {
  const entry = terms.get(id);
  if (!entry || entry.trustAnswered) return; // a second click would pick « No »
  entry.trustAnswered = true;
  showTrust(entry, false);
  const key = { claude: '\x1b[B', agy: '' }[agentId] ?? '1';
  const screen = () => {
    const { active } = entry.term.buffer;
    return Array.from({ length: entry.term.rows }, (_, i) => active.getLine(active.baseY + i)?.translateToString(true) || '').join('\n');
  };
  // Claude Code offers « No, exit » first: Enter only once the arrow is on « Yes ». Codex takes the digit alone: Enter
  // would answer its next question.
  const onYes = () => /❯\s*(\d\.\s*)?Yes/.test(screen());
  const press = (left) => {
    if (key && !(agentId === 'claude' && onYes())) window.brique.term.write(id, key);
    setTimeout(() => {
      if (agentId === 'claude' ? onYes() : TRUST.test(screen().replace(/\s/g, ''))) window.brique.term.write(id, '\r');
      else if (agentId === 'claude' && left) press(left - 1);
      else if (agentId === 'claude') { entry.trustAnswered = false; showTrust(entry, true); }
    }, 300);
  };
  press(10);
}

// Places the terminal into a pane body and keeps it sized to the pane.
export function mount(id, container) {
  const entry = ensureTerm(id);
  container.append(entry.el);
  if (!entry.opened) {
    entry.term.open(entry.el);
    entry.opened = true;
  }
  entry.observer?.disconnect();
  entry.observer = new ResizeObserver(() => refit(id));
  entry.observer.observe(container);
  requestAnimationFrame(() => refit(id));
  return entry;
}

// Touch scrolling (tablet): a finger drag scrolls the terminal's history by lines.
export function scrollTerm(id, lines) {
  terms.get(id)?.term.scrollLines(lines);
}

// Bigger letters for an agent shown alone (and more on a tablet), normal size back in the grid.
export function setBig(id, on) {
  const entry = terms.get(id);
  if (!entry) return;
  const size = on ? (window.brique.web ? 17 : 15) : 13;
  if (entry.term.options.fontSize !== size) entry.term.options.fontSize = size;
}

export function refit(id) {
  const entry = terms.get(id);
  if (!entry || !entry.opened || !entry.el.isConnected) return;
  if (entry.el.clientWidth < 20 || entry.el.clientHeight < 20) return;
  try {
    entry.fit.fit();
    const { cols, rows } = entry.term;
    // Only a real change goes to the PC: every re-render (each status change of any agent) used to resize again.
    if (entry.sent && entry.sent.cols === cols && entry.sent.rows === rows) return;
    entry.sent = { cols, rows };
    entry.asked = Date.now();
    window.brique.term.resize(id, cols, rows);
    // The PC answers with the agent's size if this page has it; else the pane says it shows another screen's size.
    sizesChanged(false);
  } catch { /* pane is hidden */ }
}

export function focusTerm(id) {
  terms.get(id)?.term.focus();
}

// This page's size of an agent's terminal (UI tests compare it with the agent's own size).
export function sizeOf(id) {
  const entry = terms.get(id);
  return entry ? { cols: entry.term.cols, rows: entry.term.rows } : null;
}

export function disposeTerm(id) {
  agentSizes.delete(id);
  const entry = terms.get(id);
  if (!entry) return;
  entry.observer?.disconnect();
  entry.term.dispose();
  entry.el.remove();
  terms.delete(id);
}
