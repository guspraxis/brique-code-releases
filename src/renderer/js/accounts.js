// « Connexions › IA »: the AIs, with the person's own subscriptions.
import { h, icon, clear, toast, modal, moreMenu, whenIs } from './ui.js';
import { state, update } from './store.js';
import { essaiBox } from './essai-ui.js';
import { bancBox } from './banc-ui.js';
import { localBox } from './local-ui.js';
import { connect } from './connect.js';
import { plug, geminiKey } from './brancher.js';

export function renderAccounts(root) {
  const list = h('div', { class: 'accounts' });
  const signedIn = {}; // agentId -> true / false / null (unknown)
  const comptes = {}; // agentId -> the account in a few words (« Claude Max 20x », « ChatGPT »), never the email
  const perdus = {}; // agentId -> true: an agent said, while it worked, that this sign-in expired or was refused
  const checking = new Set(); // agents whose sign-in is being read now
  const busy = new Set(); // being installed or signed in

  function badge(a) {
    if (!a.installed) return null;
    if (perdus[a.id]) return h('span', { class: 'badge bad', title: 'Une IA a dit que sa connexion a expiré ou a été refusée' }, 'À reconnecter');
    if (signedIn[a.id] === true) return h('span', { class: 'badge ok' }, icon('check'), a.id === 'gemini' ? 'Clé enregistrée' : 'Connecté');
    if (signedIn[a.id] === false) return null;
    if (checking.has(a.id)) return h('span', { class: 'badge' }, 'Vérification…');
    return h('span', { class: 'badge ok' }, icon('check'), 'Installé');
  }

  // One button when something is missing, the rest behind « … ».
  function action(a) {
    const byKey = a.id === 'claude' && claude.key;
    const ready = a.installed && (signedIn[a.id] === true || byKey) && !perdus[a.id];
    const known = signedIn[a.id] != null || !checking.has(a.id);
    const main = ready || (a.installed && !known) ? null
      : h('button', { class: 'btn primary small plug', disabled: busy.has(a.id), onclick: () => (perdus[a.id] && byKey ? claudeKey() : signIn(a)) }, icon('key'), perdus[a.id] ? 'Reconnecter' : 'Connecter');
    const items = [
      a.installed ? null : ['Je l’ai déjà', 'search', `Montre à Brique où est ${a.bin}.exe`, '', () => locate(a)],
      a.id === 'gemini' && a.installed ? [signedIn.gemini ? 'Changer la clé' : 'Ajouter ma clé', 'key', '', '', () => geminiKey(signedIn.gemini).then(() => checkLogins({ fresh: ['gemini'] }))] : null,
      a.id === 'claude' && a.installed ? [claude.key ? 'Clé API enregistrée' : 'Utiliser une clé API', 'key', 'Payer à l’usage avec une clé API Anthropic au lieu d’un abonnement', '', () => claudeKey()] : null,
      ready && a.id !== 'gemini' && !byKey ? [a.id === 'codex' ? 'Changer de compte' : 'Reconnecter', 'refresh', '', '', () => signIn(a)] : null,
    ].filter(Boolean);
    return [main, items.length ? moreMenu(items).el : h('span', { class: 'more-none' })];
  }

  async function locate(a) {
    try {
      update({ catalog: await window.brique.agents.locate(a.id) });
      const found = state.catalog.find((x) => x.id === a.id)?.installed;
      if (found) toast(`${a.name} est trouvé.`, 'ok');
      renderList();
      checkLogins();
    } catch (err) { toast(err.message, 'error'); }
  }

  // How much of each subscription is used, as its CLI says it.
  let used = {};
  window.brique.agents.limits().then((r) => { used = r.usage; renderList(); }).catch(() => {});
  const gauge = (label, w) => (w ? h('div', { class: 'usage', title: w.until ? `Remis à zéro ${whenIs(w.until)}` : '' },
    h('span', {}, label), h('div', { class: 'usage-bar' }, h('i', { class: w.used >= 80 ? 'high' : '', style: { width: `${Math.min(100, w.used)}%` } })), h('span', {}, `${w.used} %`)) : null);

  function renderList() {
    list.replaceChildren(...state.catalog.map((a) => h('div', { class: 'account', style: { '--agent': a.color } },
      h('span', { class: 'mark' }),
      // The account it is signed in with, in a few words (« Claude Max 20x »), else what it needs.
      h('div', { class: 'meta' }, h('b', {}, a.name), h('span', {}, `${a.maker} · ${a.installed && signedIn[a.id] === true && comptes[a.id] ? comptes[a.id] : a.plan}`),
        a.installed || !['claude', 'codex', 'agy'].includes(a.id) ? null : h('span', { class: 'faint' }, 'Tu as déjà l’appli ? Clique quand même : elle reste, Brique ajoute l’outil qu’il lui faut.'),
        used[a.id] ? h('div', { class: 'usages' }, gauge('5 h', used[a.id].five), gauge('Semaine', used[a.id].week)) : null),
      h('div', { class: 'spacer' }),
      badge(a),
      action(a))));
  }

  let claude = { key: false };

  // Pay-as-you-go: an Anthropic API key, kept encrypted on this PC, used instead of the subscription.
  function claudeKey() {
    const input = h('input', { class: 'input', type: 'password', placeholder: 'Colle ta clé ici (sk-ant-…)', autocomplete: 'off' });
    const m = modal({
      title: 'Clé API Claude',
      body: [
        h('p', { style: { margin: 0 } }, 'Avec une clé API, tu paies chaque demande au prix Anthropic au lieu d’un abonnement. Crée la clé sur console.anthropic.com › API Keys, copie-la, colle-la ici. Elle reste chiffrée sur ce PC : elle ne va jamais dans les dossiers des projets, ni dans un projet partagé.'),
        h('p', { class: 'faint', style: { margin: 0 } }, 'La première fois, Claude Code demande s’il doit utiliser cette clé : réponds « Yes ». Une limite de 5 $ par jour est mise d’office (à changer dans « Réglages avancés »).'),
        h('button', { class: 'btn small', onclick: () => window.brique.openExternal('https://console.anthropic.com/settings/keys') }, icon('external'), 'Ouvrir la console Anthropic'),
        input,
      ],
      footer: [
        claude.key ? h('button', { class: 'btn subtle danger', onclick: () => save('') }, 'Supprimer la clé (revenir à l’abonnement)') : null,
        h('div', { class: 'spacer' }),
        h('button', { class: 'btn primary', onclick: () => save(input.value) }, 'Enregistrer'),
      ].filter(Boolean),
    });
    async function save(value) {
      try {
        claude = await window.brique.agents.setAnthropicKey(value);
        // With a key, the row says so; without one, the subscription's sign-in is read again.
        const info = claude.key ? { ok: true, compte: 'clé API Anthropic' } : await window.brique.agents.loginInfo('claude', { fresh: true }).catch(() => null);
        delete comptes.claude;
        perdus.claude = false;
        applySignIn('claude', info);
        m.close();
        toast(claude.key ? 'Clé Claude enregistrée. Relance tes Claude.' : 'Clé Claude supprimée.', 'ok');
        renderList();
      } catch (err) { toast(err.message, 'error'); }
    }
    setTimeout(() => input.focus(), 50);
  }

  async function checkLogins({ fresh = [] } = {}) {
    try { claude = await window.brique.agents.claudeSettings(); } catch { /* defaults */ }
    // Every installed agent's sign-in: what Brique already knows at once, then all of them read again side by side (one
    // after another, Antigravity's 5 s held the others back). fresh: agents read again now, even if signed in lately.
    const installed = state.catalog.filter((x) => x.installed);
    try {
      const known = await window.brique.agents.known();
      for (const a of installed) if (known?.[a.id] && signedIn[a.id] == null) applySignIn(a.id, known[a.id]);
    } catch { /* nothing known yet */ }
    installed.forEach((a) => checking.add(a.id));
    renderList();
    await Promise.all(installed.map(async (a) => {
      const info = await window.brique.agents.loginInfo(a.id, { fresh: fresh.includes(a.id) }).catch(() => null);
      checking.delete(a.id);
      applySignIn(a.id, info);
      if (a.id === 'gemini') { if (!signedIn.gemini) signedIn.gemini = false; else perdus.gemini = false; }
      renderList();
    }));
  }

  // { ok, compte, perdu } from a check, or from Brique's news: a check that could not tell keeps what was known.
  function applySignIn(id, info) {
    if (!info) return;
    if (typeof info.ok === 'boolean') {
      signedIn[id] = info.ok;
      perdus[id] = Boolean(info.perdu);
    } else if (info.perdu === false) perdus[id] = false;
    if (info.compte) comptes[id] = info.compte;
  }

  const essai = window.brique.web ? null : essaiBox();
  const banc = window.brique.web ? null : bancBox();
  clear(root).append(
    h('p', { class: 'muted' }, 'Tes propres abonnements. « Connecter » installe ce qu’il faut et ouvre la page de ton compte : une seule IA suffit pour commencer.'),
    list, essai || '', banc || '',
    window.brique.web ? '' : localBox({ installed: () => state.catalog.find((a) => a.id === 'opencode')?.installed, onChange: () => checkLogins() }));
  renderList();
  checkLogins();
  // A sign-in changed while this page is open (a sign-in window, an agent that lost its sign-in): shown at once.
  const offLogin = window.brique.agents.onLogin?.((c) => {
    if (!list.isConnected) { offLogin?.(); return; }
    applySignIn(c.agentId, { ok: c.ok, compte: c.compte, perdu: Boolean(c.perdu) });
    renderList();
  });
  return () => { essai?.dispose(); banc?.dispose(); offLogin?.(); };

  async function signIn(a) {
    if (busy.has(a.id)) return;
    busy.add(a.id);
    renderList();
    try { if (a.installed) await (a.id === 'gemini' ? geminiKey() : connect(a.id)); else await plug(a.id, { onStep: renderList }); } finally { busy.delete(a.id); }
    checkLogins({ fresh: [a.id] });
  }
}
