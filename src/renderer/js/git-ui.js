// The « GitHub » box: the account and the project's repository (main: github.js, depot.js), and the AIs' requests.
import { h, icon, toast, modal } from './ui.js';
import { copyHere } from './xterms.js';
import { helperWindow } from './helper-window.js';

const api = window.brique.depot;
const s = (n) => (n > 1 ? 's' : '');

export function gitBox(pid) {
  const box = h('div', { class: 'form-card git-box' }, h('b', {}, 'GitHub'));
  let typed = null; // the message being written, kept when the box is drawn again
  let drawn = 0;

  const act = (label, name, job, done, cls = 'subtle') => {
    const b = h('button', { class: `btn small ${cls}`, onclick: async () => {
      b.disabled = true;
      try { const said = await job(); if (done) toast(done(said), 'ok', 9000); } catch (err) { toast(err.message, 'error', 12000); }
      draw();
    } }, icon(name), label);
    return b;
  };
  const row = (...c) => h('div', { class: 'row' }, ...c);
  const open = (url) => window.brique.openExternal(url).catch((err) => toast(err.message, 'error'));

  function install(id, name, url, winget) {
    if (!winget) return h('button', { class: 'btn small primary', onclick: () => open(url) }, icon('external'), `Télécharger ${name}`);
    return act(`Installer ${name}`, 'download', () => helperWindow({ kind: 'prereq', id, title: `Installer ${name}`, hint: 'Brique installe le programme officiel. Si Windows demande l’autorisation, clique sur « Oui ».' }), null, 'primary');
  }

  // Signing in: a code to paste on GitHub's page.
  function signIn(a, cls = 'primary') {
    const c = a.connexion;
    if (c?.etat === 'ouverture') return [row(h('span', { class: 'muted' }, 'GitHub prépare ton code…'), act('Annuler', 'x', api.cancelSignIn))];
    if (c?.etat === 'code') {
      return [h('span', {}, 'La page de GitHub s’ouvre. Colle ce code (déjà copié), puis accepte. Brique le verra tout seul.'),
        h('b', { class: 'connect-code' }, c.code),
        row(h('button', { class: 'btn small primary', onclick: async () => { await copyHere(c.code); open(a.page); } }, icon('external'), 'Copier et rouvrir la page'), act('Annuler', 'x', api.cancelSignIn))];
    }
    return [c?.message ? h('span', { class: 'git-bad' }, c.message) : null,
      row(act('Se connecter à GitHub', 'key', api.signIn, null, cls), h('span', { class: 'faint' }, 'Ton navigateur s’ouvre. Brique ne voit jamais ton mot de passe.'))];
  }

  function link(a) {
    const url = h('input', { class: 'input git-url', placeholder: 'https://github.com/moi/mon-projet' });
    const mine = h('select', { class: 'input git-mine', onchange: () => { url.value = mine.value; } }, h('option', { value: '' }, 'Choisis un de tes dépôts'));
    const el = h('details', { class: 'git-link' }, h('summary', { class: 'faint' }, 'Utiliser un dépôt qui existe déjà'),
      row(a.login ? mine : null, url, act('Relier', 'check', () => api.connect(pid, url.value), () => 'Dépôt relié.')));
    el.addEventListener('toggle', async () => {
      if (!el.open || !a.login || mine.options.length > 1) return;
      try { mine.append(...(await api.repos()).map((r) => h('option', { value: r.url }, `${r.name}${r.private ? '' : ' (public)'}`))); } catch (err) { toast(err.message, 'error'); }
    });
    return el;
  }

  function askPublic(name) {
    return new Promise((resolve) => {
      let yes = false;
      const m = modal({
        title: 'Rendre ce projet public ?',
        body: h('p', { style: { margin: 0 } }, `Tout le monde pourra lire et copier le code de ${name}, avec tout son historique et la mémoire du projet.`),
        footer: [h('button', { class: 'btn subtle', onclick: () => m.close() }, 'Le garder privé'), h('div', { class: 'spacer' }),
          h('button', { class: 'btn git-public', onclick: () => { yes = true; m.close(); } }, 'Rendre public')],
        onClose: () => resolve(yes),
      });
    });
  }

  async function drawOnline(place) {
    const o = await api.online(pid).catch(() => null);
    if (!o) return;
    const change = act(o.private ? 'Rendre public' : 'Rendre privé', o.private ? 'external' : 'key', async () => {
      if (o.private && !(await askPublic(o.name))) return null;
      return api.setPublic(pid, o.private);
    }, (r) => (!r || r.private ? 'Le dépôt est privé.' : 'Le dépôt est public.'));
    place.badge.replaceChildren(h('span', { class: `badge${o.private ? '' : ' warn'}` }, o.private ? 'Privé' : 'Public'));
    if (o.admin) place.more.prepend(change);
  }

  async function draw() {
    const turn = drawn += 1;
    let g;
    let a;
    try { [g, a] = await Promise.all([api.info(pid), api.account()]); } catch (err) { box.replaceChildren(h('b', {}, 'GitHub'), h('span', { class: 'muted' }, err.message)); return; }
    if (turn !== drawn) return;
    const badge = h('span');
    const more = h('div', { class: 'row' });
    const waiting = g.total || g.ahead;
    const news = [g.total ? `${g.total} fichier${s(g.total)} changé${s(g.total)}` : '', g.remote && g.ahead ? `${g.ahead} à envoyer` : '', g.behind ? `${g.behind} à récupérer` : ''].filter(Boolean).join(' · ');
    const head = row(h('b', {}, 'GitHub'), badge,
      h('span', { class: 'muted' }, news || (g.remote ? 'Tout est en ligne' : 'Garde ton projet en ligne.')), h('span', { class: 'spacer' }),
      g.remote ? act('Récupérer', 'download', () => api.pull(pid), () => 'À jour.') : null,
      g.page ? h('button', { class: 'btn subtle small', onclick: () => open(g.page) }, icon('external'), 'Ouvrir') : null);
    const body = [];

    if (!a.git) body.push(row(install('git', 'Git', 'https://git-scm.com/download/win', a.winget), h('span', { class: 'faint' }, 'Il faut Git pour envoyer un projet.')));
    else {
      if (!a.installed) body.push(row(install('gh', 'l’outil de GitHub', 'https://cli.github.com', a.winget), h('span', { class: 'faint' }, 'Le programme officiel : il te connecte et crée le dépôt pour toi.')));
      else if (!a.login) body.push(...signIn(a, g.remote ? 'subtle' : 'primary'));
      if (g.remote ? waiting : a.login) body.push(...sending(g, a));
      if (!g.remote) body.push(link(a));
      if (a.login) more.append(h('span', { class: 'faint' }, `Connecté : ${a.login}`), act('Se déconnecter', 'x', api.signOut, () => 'Déconnecté de GitHub sur ce PC.'));
      if (a.login) body.push(more);
    }
    box.replaceChildren(head, ...body.filter(Boolean));
    if (g.remote && a.login) drawOnline({ badge, more });
  }

  function sending(g, a) {
    const text = h('input', { class: 'input git-text', placeholder: 'Ce qui a changé, en quelques mots', value: typed ?? '', oninput: () => { typed = text.value; } });
    if (typed === null) api.suggest(pid).then((t) => { if (typed === null) text.value = t; }).catch(() => {});
    const name = h('input', { class: 'input', placeholder: 'Ton nom sur GitHub' });
    const email = h('input', { class: 'input', placeholder: 'Ton adresse (visible dans le dépôt)' });
    const who = !a.login && (!g.name || !g.email);
    const send = async () => {
      const r = await api.send(pid, text.value, who ? { name: name.value.trim(), email: email.value.trim() } : null);
      typed = null;
      return r;
    };
    const said = (r) => `${r.created ? `Dépôt privé créé : ${r.created}. ` : ''}Envoyé.${r.secrets.length ? ` Gardé ici, car ça ressemble à une clé : ${r.secrets.join(', ')}` : ''}`;
    return [
      who && g.total ? row(name, email) : null,
      row(g.total || !g.git ? text : null, act('Envoyer sur GitHub', 'send', send, said, 'primary git-send'), g.remote ? null : h('span', { class: 'faint' }, 'Un dépôt privé est créé tout seul.')),
      g.total ? h('details', {}, h('summary', { class: 'faint' }, 'Voir les fichiers'), h('div', { class: 'git-files' }, ...g.files.map((f) => h('div', {}, h('span', { class: 'faint' }, f.state), ' ', f.file)))) : null,
    ];
  }

  let seen = false;
  const off = api.onAccount(() => {
    if (box.isConnected) seen = true;
    else if (seen) { off?.(); return; }
    draw();
  });
  draw();
  return box;
}

// An AI wants to use GitHub: nothing leaves without this yes.
const shown = new Map();
function showAsks(list) {
  for (const [id, m] of shown) if (!list.some((a) => a.id === id)) m.close();
  for (const a of list) {
    if (shown.has(a.id)) continue;
    let yes = false;
    const m = modal({
      title: 'Ton accord pour GitHub',
      body: [h('p', { style: { margin: 0 } }, `${a.agent || 'Une IA'} te demande, pour le projet « ${a.project} » :`), h('p', { style: { margin: 0 } }, h('b', {}, a.texte))],
      footer: [h('button', { class: 'btn', onclick: () => m.close() }, 'Non'), h('div', { class: 'spacer' }),
        h('button', { class: 'btn primary git-yes', onclick: () => { yes = true; m.close(); } }, icon('check'), 'Oui')],
      onClose: () => { shown.delete(a.id); api.answer(a.id, yes).catch(() => {}); },
    });
    shown.set(a.id, m);
  }
}
if (api && !window.brique.web) {
  api.onAsks(showAsks);
  api.asks().then(showAsks).catch(() => {});
}
