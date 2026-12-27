// « Réglages »: the tablet, the updates, the log, what Brique does by itself.
import { h, icon, clear, toast } from './ui.js';
import { state, update } from './store.js';
import { copyHere } from './xterms.js';
import { diagnosticBox } from './diagnostic-ui.js';
import { updateBox } from './update-ui.js';
import { essaiBox } from './essai-ui.js';
import { bancBox } from './banc-ui.js';

export function renderSettings(root) {
  const relay = h('input', { type: 'checkbox' });
  window.brique.agents.limits().then((r) => { relay.checked = r.relais; }).catch(() => {});
  relay.addEventListener('change', () => window.brique.agents.setRelay(relay.checked).catch((err) => toast(err.message, 'error')));
  const ahead = h('input', { type: 'checkbox' });
  window.brique.term.ahead().then((on) => { ahead.checked = on; }, () => {});
  ahead.addEventListener('change', () => window.brique.term.ahead(ahead.checked).catch((err) => toast(err.message, 'error')));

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
        toast(fresh.checked ? 'Choix enregistré : relance tes Claude pour l’appliquer.'
          : 'Choix enregistré : plus aucune remise à zéro, même pour les IA déjà ouvertes.', 'ok');
      } catch (err) { fresh.checked = !fresh.checked; toast(err.message, 'error'); }
    });
    const rows = [h('label', { class: 'fresh-toggle' }, fresh,
      h('span', {}, h('b', {}, 'Remise à zéro automatique des longues conversations'),
        h('span', { class: 'faint' }, 'Éteint : ta conversation reste. Allumé : quand elle devient longue, Claude note l’essentiel dans la mémoire du projet et repart à neuf, ce qui use moins ta limite.')))];
    const canal = h('input', { type: 'checkbox', checked: await window.brique.agents.canal().catch(() => true) });
    canal.addEventListener('change', () => window.brique.agents.canal(canal.checked).then(() => toast('Choix enregistré, pour les prochaines IA ouvertes.', 'ok'), (err) => toast(err.message, 'error')));
    if (!window.brique.web) rows.push(h('label', { class: 'fresh-toggle' }, canal, h('span', {}, h('b', {}, 'Parler à Claude, Codex, Antigravity et OpenCode par leur canal officiel'),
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

  const updates = updateBox();
  const essai = window.brique.web ? null : essaiBox();
  const banc = window.brique.web ? null : bancBox();
  clear(root).append(h('div', { class: 'page' }, h('div', { class: 'wrap' },
    h('div', { class: 'view-head' }, h('h1', {}, 'Réglages'),
      window.brique.web ? null : h('button', { class: 'btn subtle replay-setup', onclick: () => update({ view: 'setup' }), title: 'Revoir les étapes : ton PC, ton IA, GitHub, la dictée' }, icon('play'), 'Rejouer « Bien démarrer »')),
    updates,
    h('div', { class: 'form-card', style: { marginTop: '18px' } }, h('label', { class: 'relay-toggle' }, ahead,
      h('span', {}, h('b', {}, 'IA prête d’avance'),
        h('span', { class: 'faint' }, 'Ta dernière IA démarre quand tu ouvres un projet : ton premier message part tout de suite. Ça n’use pas l’abonnement, juste un peu de mémoire du PC.'))),
    h('label', { class: 'relay-toggle' }, relay,
      h('span', {}, h('b', {}, 'Passer la suite à une autre IA'),
        h('span', { class: 'faint' }, 'Quand une IA atteint la limite de son abonnement, une autre IA connectée continue son travail avec un court résumé. Sinon, elle attend et reprend toute seule.')))),
    remoteBox,
    h('h2', { class: 'part-title' }, 'Ça marche pas ?'),
    diagnosticBox(),
    essai,
    journalBox,
    h('details', { class: 'advanced', style: { marginTop: '18px' } }, h('summary', {}, 'Réglages avancés'), advanced, banc),
    h('p', { class: 'faint legal' }, 'Brique est une application indépendante. Elle n’est ni affiliée ni approuvée par Anthropic, OpenAI ou Google.'))));
  renderRemote();
  window.brique.agents.claudeSettings().then((c) => { claude = c; }, () => {}).then(renderAdvanced);
  return () => { essai?.dispose(); banc?.dispose(); updates.dispose?.(); offRemote?.(); };
}
