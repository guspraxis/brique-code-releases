// "Comptes IA": install the agents and sign in with the person's own subscriptions.
import { h, icon, clear, toast, modal, whenIs } from './ui.js';
import { state, update } from './store.js';
import { copyHere } from './xterms.js';
import { essaiBox } from './essai-ui.js';
import { diagnosticBox } from './diagnostic-ui.js';
import { updateBox } from './update-ui.js';
import { localBox } from './local-ui.js';
import { accountBox } from './git-ui.js';
import { helpers, helperWindow } from './helper-window.js';
import { connect } from './connect.js';

export async function refreshCatalog() {
  try { update({ catalog: await window.brique.agents.catalog() }); } catch (err) { toast(err.message, 'error'); }
}

export function renderAccounts(root) {
  const list = h('div', { class: 'accounts' });
  const signedIn = {}; // agentId -> true / false / null (unknown)
  const comptes = {}; // agentId -> the account in a few words (« Claude Max 20x », « ChatGPT »), never the email
  const perdus = {}; // agentId -> true: an agent said, while it worked, that this sign-in expired or was refused
  const checking = new Set(); // agents whose sign-in is being read now

  function badge(a) {
    if (!a.installed) return h('span', { class: 'badge' }, 'Pas installé');
    if (perdus[a.id]) return h('span', { class: 'badge bad', title: 'Un agent a dit que sa connexion a expiré ou a été refusée' }, 'À reconnecter');
    if (signedIn[a.id] === true) return h('span', { class: 'badge ok' }, icon('check'), a.id === 'gemini' ? 'Clé enregistrée' : 'Connecté');
    if (signedIn[a.id] === false) return h('span', { class: 'badge warn' }, 'À connecter');
    if (checking.has(a.id)) return h('span', { class: 'badge' }, 'Vérification…');
    return h('span', { class: 'badge ok' }, icon('check'), 'Installé');
  }
  // The words of an agent's sign-in button: what it does now.
  const signWord = (a) => (perdus[a.id] ? 'Me reconnecter' : signedIn[a.id] === true ? (a.id === 'codex' ? 'Changer de compte' : 'Reconnecter') : 'Se connecter');
  const signClass = (a) => `btn small${perdus[a.id] || signedIn[a.id] === false ? ' primary' : signedIn[a.id] === true ? ' subtle' : ''}`;

  function action(a) {
    if (!a.installed) {
      return h('div', { class: 'row', style: { gap: '6px' } },
        h('button', { class: 'btn subtle small', onclick: () => locate(a), title: `Déjà installé ? Montre à Brique où est ${a.bin}.exe` }, icon('search'), 'Je l’ai déjà'),
        h('button', { class: 'btn primary small', onclick: () => install(a) }, icon('download'), 'Installer'));
    }
    if (a.id === 'gemini') return h('button', { class: 'btn small', onclick: () => geminiKey() }, icon('key'), signedIn.gemini ? 'Changer la clé' : 'Ajouter ma clé');
    if (a.id === 'claude' && claude.key) return h('button', { class: 'btn small', onclick: () => claudeKey() }, icon('key'), 'Clé API enregistrée');
    if (a.id === 'claude') {
      return h('div', { class: 'row', style: { gap: '6px' } },
        h('button', { class: 'btn subtle small', onclick: () => claudeKey(), title: 'Payer à l’usage avec une clé API Anthropic au lieu d’un abonnement' }, icon('key'), 'Clé API'),
        h('button', { class: signClass(a), onclick: () => signIn(a) }, icon('key'), signWord(a)));
    }
    return h('button', { class: signClass(a), onclick: () => signIn(a) }, icon('key'), signWord(a));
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
  const relay = h('input', { type: 'checkbox' });
  let used = {};
  window.brique.agents.limits().then((r) => { used = r.usage; relay.checked = r.relais; renderList(); }).catch(() => {});
  relay.addEventListener('change', () => window.brique.agents.setRelay(relay.checked).catch((err) => toast(err.message, 'error')));
  const ahead = h('input', { type: 'checkbox' });
  window.brique.term.ahead().then((on) => { ahead.checked = on; }, () => {});
  ahead.addEventListener('change', () => window.brique.term.ahead(ahead.checked).catch((err) => toast(err.message, 'error')));
  const gauge = (label, w) => (w ? h('div', { class: 'usage', title: w.until ? `Remis à zéro ${whenIs(w.until)}` : '' },
    h('span', {}, label), h('div', { class: 'usage-bar' }, h('i', { class: w.used >= 80 ? 'high' : '', style: { width: `${Math.min(100, w.used)}%` } })), h('span', {}, `${w.used} %`)) : null);

  function renderList() {
    list.replaceChildren(...state.catalog.map((a) => h('div', { class: 'account', style: { '--agent': a.color } },
      h('span', { class: 'mark' }),
      // The account it is signed in with, in a few words (« Claude Max 20x »), else what it needs.
      h('div', { class: 'meta' }, h('b', {}, a.name), h('span', {}, `${a.maker} · ${a.installed && signedIn[a.id] === true && comptes[a.id] ? comptes[a.id] : a.plan}`),
        a.installed || !['claude', 'codex', 'agy'].includes(a.id) ? null : h('span', { class: 'faint' }, 'Tu as déjà l’appli ? Clique quand même sur « Installer » : elle reste, Brique ajoute l’outil qu’il lui faut.'),
        used[a.id] ? h('div', { class: 'usages' }, gauge('5 h', used[a.id].five), gauge('Semaine', used[a.id].week)) : null),
      h('div', { class: 'spacer' }),
      badge(a),
      action(a))));
  }

  // « Réglages avancés »: long conversations started again and, with an API key, the daily limit and what was paid.
  let claude = { key: false, limiteJour: 0, fresh: false };
  const advanced = h('div', { style: { display: 'grid', gap: '14px', marginTop: '12px' } });
  const dollars = (n) => `${(n || 0).toFixed(2).replace('.', ',')} $`;
  async function renderAdvanced() {
    // Every action re-sends the whole conversation: a long one is noted in the game memory, then started again.
    const fresh = h('input', { type: 'checkbox', checked: claude.fresh === true });
    fresh.addEventListener('change', async () => {
      try {
        claude = await window.brique.agents.claudeSettings({ fresh: fresh.checked });
        // Off reaches the agents already open (their hook reads it at once); an agent started while it was off
        // keeps it off until it is started again.
        toast(fresh.checked ? 'Choix enregistré : relance tes agents Claude pour l’appliquer.'
          : 'Choix enregistré : plus aucune remise à zéro, même pour les agents déjà ouverts.', 'ok');
      } catch (err) { fresh.checked = !fresh.checked; toast(err.message, 'error'); }
    });
    const rows = [h('label', { class: 'fresh-toggle' }, fresh,
      h('span', {}, h('b', {}, 'Remise à zéro automatique des longues conversations'),
        h('span', { class: 'faint' }, 'Éteint : ta conversation reste. Allumé : quand elle devient longue, Claude note l’essentiel dans la mémoire du projet et repart à neuf, ce qui use moins ta limite.')))];
    const canal = h('input', { type: 'checkbox', checked: await window.brique.agents.canal().catch(() => true) });
    canal.addEventListener('change', () => window.brique.agents.canal(canal.checked).then(() => toast('Choix enregistré, pour les prochaines IA ouvertes.', 'ok'), (err) => toast(err.message, 'error')));
    if (!window.brique.web) rows.push(h('label', { class: 'fresh-toggle' }, canal, h('span', {}, h('b', {}, 'Parler à Codex, Antigravity et OpenCode par leur canal officiel'),
      h('span', { class: 'faint' }, 'Plus rapide et plus fiable. Si l’une d’elles se comporte mal, décoche : elle s’ouvre dans son terminal, comme avant.'))));
    if (claude.key) {
      const costs = await window.brique.agents.costs().catch(() => ({}));
      const limit = h('input', { class: 'input', type: 'number', min: '0', max: '1000', step: '0.5', value: String(claude.limiteJour || 0), style: { width: '90px' } });
      limit.addEventListener('change', async () => {
        try { claude = await window.brique.agents.claudeSettings({ limiteJour: Number(limit.value) || 0 }); toast(claude.limiteJour ? `Limite : ${dollars(claude.limiteJour)} par jour.` : 'Pas de limite par jour.', 'ok'); } catch (err) { toast(err.message, 'error'); }
      });
      rows.push(h('div', { class: 'day-limit', style: { display: 'grid', gap: '6px' } },
        h('div', { class: 'row', style: { flexWrap: 'wrap' } }, h('b', {}, 'Limite par jour de ta clé API Claude'), limit, h('span', { class: 'faint' }, '$ (0 = pas de limite)')),
        h('span', { class: 'faint' }, `Arrivé à la limite, Claude s’arrête jusqu’au lendemain. Facturé par Anthropic : ${dollars(costs.today)} aujourd’hui, ${dollars(costs.week)} en 7 jours, ${dollars(costs.month)} en 30 jours.`)));
    }
    advanced.replaceChildren(...rows);
  }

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
        toast(claude.key ? 'Clé Claude enregistrée. Relance tes agents Claude.' : 'Clé Claude supprimée.', 'ok');
        renderList();
        renderAdvanced();
      } catch (err) { toast(err.message, 'error'); }
    }
    setTimeout(() => input.focus(), 50);
  }

  // Unlike h(), the DOM's replaceChildren writes a left-out line (null) as the text « null »: the cards go through this.
  const fill = (el, ...children) => el.replaceChildren(...children.filter((c) => c != null && c !== false));

  // Brique's log: what went wrong (an agent that stopped), copied as text to paste to whoever helps.
  async function copyJournal() {
    try {
      // With the agents' logs of the game this page shows (the PC window and a tablet may show different games).
      const text = await window.brique.journal.text(state.project?.id || null);
      // On the tablet, its own clipboard (the PC's would be of no use there, and is never written from a tablet).
      if (window.brique.web) {
        if (navigator.clipboard) await navigator.clipboard.writeText(text);
        else if (!copyHere(text)) throw new Error('le navigateur a refusé la copie');
      } else await window.brique.clipboard.write(text);
      toast('Journal copié : colle-le (Ctrl+V) dans ton message à Claude ou à la personne qui t’aide.', 'ok', 6000);
    } catch (err) { toast(`Journal pas copié : ${err.message}`, 'error'); }
  }
  const journalBox = h('div', { class: 'form-card', style: { marginTop: '18px' } },
    h('b', {}, 'Journal de Brique'),
    h('p', { class: 'faint', style: { margin: 0 } }, 'Ce qui n’a pas marché, à coller dans ton message à la personne qui t’aide. Tes clés et tes mots de passe n’y sont jamais.'),
    h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap' } },
      h('button', { class: 'btn small', onclick: copyJournal }, icon('copy'), 'Copier le journal'),
      window.brique.web ? null : h('button', { class: 'btn subtle small', onclick: () => window.brique.journal.open().catch((err) => toast(err.message, 'error')) }, icon('folder'), 'Ouvrir le dossier')));

  // "Accès depuis la tablette": Brique as a web page on the person's own devices, through Tailscale.
  const remoteBox = h('div', { class: 'form-card', style: { marginTop: '18px' } });
  const when = (t) => (t ? new Date(t).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
  async function renderRemote(s) {
    if (window.brique.web) {
      remoteBox.replaceChildren(h('b', {}, 'Cet appareil'),
        h('p', { class: 'faint', style: { margin: 0 } }, 'Tu utilises Brique à distance : ton PC fait le travail. Les clés, le presse-papiers et les fenêtres de fichiers se règlent sur le PC.'),
        h('div', {}, h('button', { class: 'btn small danger', onclick: () => window.brique.deconnecter() }, 'Déconnecter cet appareil')));
      return;
    }
    try { s = s || await window.brique.remote.status(); } catch (err) { s = { on: false, devices: [], addresses: [] }; }
    const act = (fn, done) => async () => {
      try { renderRemote(await fn()); if (done) toast(done, 'ok'); } catch (err) { toast(err.message, 'error'); }
    };
    const code = s.code ? h('div', { class: 'remote-code' },
      h('span', {}, 'Code (valable jusqu’à ', when(s.code.until).split(' ').pop(), ', une seule fois)'),
      h('b', {}, s.code.text)) : null;
    fill(remoteBox,
      h('b', {}, 'Accès depuis la tablette'),
      h('p', { class: 'faint', style: { margin: 0 } }, 'Utilise Brique dans le navigateur de ta tablette ou de ton téléphone, même loin de chez toi. Le PC reste allumé avec Brique ouvert. Passe par Tailscale (gratuit, tailscale.com) : un réseau privé et chiffré entre tes appareils, rien n’est ouvert sur internet.'),
      !s.on
        ? h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap' } },
          h('button', { class: 'btn primary small', onclick: act(() => window.brique.remote.enable(true), 'Accès allumé.') }, icon('monitor'), 'Allumer l’accès'),
          s.tailscale === false ? h('span', { class: 'faint' }, 'Tailscale n’est pas encore allumé sur ce PC.') : null,
          h('button', { class: 'btn subtle small', onclick: () => window.brique.openExternal('https://tailscale.com/download') }, icon('external'), 'Installer Tailscale'))
        : h('div', { style: { display: 'grid', gap: '10px' } },
          h('div', {}, 'Sur la tablette (Tailscale allumé), ouvre : ', ...s.addresses.map((a) => h('b', { class: 'remote-url' }, a))),
          code,
          h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap' } },
            h('button', { class: 'btn small', onclick: act(() => window.brique.remote.newCode()) }, icon('key'), 'Nouveau code'),
            h('button', { class: 'btn small danger', onclick: act(() => window.brique.remote.enable(false), 'Accès coupé.') }, 'Couper l’accès'))),
      s.locked ? h('p', { style: { margin: 0, color: 'var(--red)' } }, `Un appareil a tapé trop de codes faux : il est bloqué jusqu’à ${when(s.locked)}. Tes autres appareils peuvent toujours se connecter avec un code.`) : null,
      s.devices.length ? h('div', { class: 'remote-devices' },
        h('span', { class: 'faint' }, 'Appareils autorisés'),
        ...s.devices.map((d) => h('div', { class: 'row', style: { gap: '8px' } },
          h('span', { class: `dot ${d.online ? 'green' : 'red'}` }), h('b', {}, d.name),
          h('span', { class: 'faint' }, `vu ${when(d.lastSeen)}`), h('div', { class: 'spacer' }),
          h('button', { class: 'btn subtle small danger', onclick: act(() => window.brique.remote.revoke(d.id), `${d.name} retiré.`) }, 'Retirer'))),
        s.devices.length > 1 ? h('button', { class: 'btn subtle small danger', onclick: act(() => window.brique.remote.revoke('all'), 'Tous les appareils sont retirés.') }, 'Retirer tous les appareils') : null) : null);
  }
  // Removed when the page is left (the return below), not only at the next status news.
  let offRemote = null;
  if (!window.brique.web) {
    offRemote = window.brique.remote.onStatus((s) => { if (!remoteBox.isConnected) { offRemote?.(); return; } renderRemote(s); });
  }

  async function checkLogins({ fresh = [] } = {}) {
    renderRemote();
    try { claude = await window.brique.agents.claudeSettings(); } catch { /* defaults */ }
    renderAdvanced();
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
      if (a.id === 'gemini' && !signedIn[a.id]) signedIn[a.id] = false;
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

  // Google stopped personal sign-in for Gemini CLI: it needs a free API key from Google AI Studio.
  function geminiKey() {
    const input = h('input', { class: 'input', type: 'password', placeholder: 'Colle ta clé ici (AQ.… ou AIza…)', autocomplete: 'off' });
    const m = modal({
      title: 'Clé Gemini',
      body: [
        h('p', { style: { margin: 0 } }, 'Gemini CLI demande maintenant une clé API (gratuite pour commencer). Crée-la sur Google AI Studio, copie-la, puis colle-la ici. Elle reste chiffrée sur ce PC.'),
        h('button', { class: 'btn small', onclick: () => window.brique.openExternal('https://aistudio.google.com/apikey') }, icon('external'), 'Ouvrir Google AI Studio'),
        input,
      ],
      footer: [
        signedIn.gemini ? h('button', { class: 'btn subtle danger', onclick: () => save('') }, 'Supprimer la clé') : null,
        h('div', { class: 'spacer' }),
        h('button', { class: 'btn primary', onclick: () => save(input.value) }, 'Enregistrer'),
      ].filter(Boolean),
    });
    async function save(value) {
      try {
        signedIn.gemini = await window.brique.agents.setGeminiKey(value);
        // A new key: a key an agent said refused is over (agents.js forgetLost).
        perdus.gemini = false;
        m.close();
        toast(signedIn.gemini ? 'Clé Gemini enregistrée.' : 'Clé Gemini supprimée.', 'ok');
        renderList();
      } catch (err) { toast(err.message, 'error'); }
    }
    setTimeout(() => input.focus(), 50);
  }

  const updates = updateBox();
  const essai = window.brique.web ? null : essaiBox();
  clear(root).append(h('div', { class: 'page' }, h('div', { class: 'wrap', style: { maxWidth: '820px' } },
    h('div', { class: 'view-head' },
      h('div', {}, h('h1', {}, 'Comptes IA'),
        h('p', {}, 'Brique utilise tes propres abonnements (Claude, ChatGPT, Google…).')),
      h('div', { class: 'row', style: { gap: '8px' } },
        window.brique.web ? null : h('button', { class: 'btn subtle replay-setup', onclick: () => update({ view: 'setup' }), title: 'Revoir les étapes : ton PC, ton IA, la dictée' }, icon('play'), 'Rejouer « Bien démarrer »'),
        )),
    list,
    h('div', { class: 'form-card' }, h('label', { class: 'relay-toggle' }, ahead,
      h('span', {}, h('b', {}, 'IA prête d’avance'),
        h('span', { class: 'faint' }, 'Ta dernière IA démarre quand tu ouvres un projet : ton premier message part tout de suite. Ça n’use pas l’abonnement, juste un peu de mémoire du PC.'))),
    h('label', { class: 'relay-toggle' }, relay,
      h('span', {}, h('b', {}, 'Passer la suite à une autre IA'),
        h('span', { class: 'faint' }, 'Quand une IA atteint la limite de son abonnement, une autre IA connectée continue son travail avec un court résumé. Sinon, elle attend et reprend toute seule.')))),
    essai,
    window.brique.web ? null : accountBox(),
    window.brique.web ? null : localBox({ installed: () => state.catalog.find((a) => a.id === 'opencode')?.installed, onChange: () => checkLogins() }),
    remoteBox,
    diagnosticBox(),
    updates,
    journalBox,
    h('details', { class: 'advanced', style: { marginTop: '18px' } }, h('summary', {}, 'Réglages avancés'), advanced),
    h('p', { class: 'hint', style: { marginTop: '18px' } },
      'Une seule IA suffit pour commencer. Avec un compte Google, prends ', h('b', {}, 'Antigravity'), ' (Gemini CLI demande une clé API).'),
    h('p', { class: 'faint legal' }, 'Brique est une application indépendante. Elle n’est ni affiliée ni approuvée par Anthropic, OpenAI ou Google.'))));
  renderList();
  checkLogins();
  // A sign-in changed while this page is open (a sign-in window, an agent that lost its sign-in): shown at once.
  const offLogin = window.brique.agents.onLogin?.((c) => {
    if (!list.isConnected) { offLogin?.(); return; }
    applySignIn(c.agentId, { ok: c.ok, compte: c.compte, perdu: Boolean(c.perdu) });
    renderList();
  });
  // Page left: its update listener goes at once.
  return () => { updates.dispose?.(); essai?.dispose(); offRemote?.(); offLogin?.(); };

  async function signIn(a) {
    await connect(a.id);
    checkLogins({ fresh: [a.id] });
  }

  async function install(a) {
    await helperWindow({ kind: 'install', id: a.id, title: `Installer ${a.name}`, hint: 'Brique installe l’outil officiel. Ça prend une minute.' });
    await refreshCatalog();
    renderList();
    checkLogins({ fresh: [a.id] });
  }
}

// Exit callbacks for the helper terminals shown in the modal (kept in helper-window.js, shared with the guide).
export { helpers };
