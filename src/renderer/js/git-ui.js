// The « GitHub » box: the account and the project's repository (main: github.js, depot.js), and the AIs' requests.
import { h, icon, toast, modal } from './ui.js';
import { copyHere } from './xterms.js';
import { helperWindow } from './helper-window.js';
import { state, update } from './store.js';

const api = window.brique.depot;
const s = (n) => (n > 1 ? 's' : '');

const open = (url) => window.brique.openExternal(url).catch((err) => toast(err.message, 'error'));
const row = (...c) => h('div', { class: 'row' }, ...c);
const button = (draw) => (label, name, job, done, cls = 'subtle') => {
  const b = h('button', { class: `btn small ${cls}`, onclick: async () => {
    b.disabled = true;
    try { const said = await job(); if (done) toast(done(said), 'ok', 9000); } catch (err) { toast(err.message, 'error', 12000); }
    draw();
  } }, icon(name), label);
  return b;
};

// Signing in: a code to paste on GitHub's page.
function signIn(a, act, cls = 'primary') {
  const c = a.connexion;
  if (c?.etat === 'outil') return [row(h('span', { class: 'muted' }, `Brique prépare la connexion (une seule fois)… ${c.part || 0} %`), act('Annuler', 'x', api.cancelSignIn))];
  if (c?.etat === 'ouverture') return [row(h('span', { class: 'muted' }, 'GitHub prépare ton code…'), act('Annuler', 'x', api.cancelSignIn))];
  if (c?.etat === 'code') {
    return [h('span', {}, 'La page de GitHub s’ouvre. Colle ce code (déjà copié), puis accepte. Brique le verra tout seul.'),
      h('b', { class: 'connect-code' }, c.code),
      row(h('button', { class: 'btn small primary', onclick: async () => { await copyHere(c.code); open(a.page); } }, icon('external'), 'Copier et rouvrir la page'), act('Annuler', 'x', api.cancelSignIn))];
  }
  return [c?.message ? h('span', { class: 'git-bad' }, c.message) : null,
    row(act('Se connecter à GitHub', 'key', api.signIn, null, cls), h('span', { class: 'faint' }, 'Ton navigateur s’ouvre. Brique ne voit jamais ton mot de passe.'))];
}

// Drawn again when the account changes, until the page is left.
function follow(box, draw) {
  let seen = false;
  const off = api.onAccount(() => {
    if (box.isConnected) seen = true;
    else if (seen) { off?.(); return; }
    draw();
  });
  draw();
}

// « Connexions » › GitHub: the account, and what the AIs may do with it.
export function accountBox() {
  const box = h('div', { class: 'form-card git-account', style: { marginTop: '14px' } }, h('b', {}, 'GitHub'));
  let drawn = 0;
  const act = button(draw);
  async function draw() {
    const turn = drawn += 1;
    const a = await api.account().catch((err) => ({ connexion: { message: err.message } }));
    if (turn !== drawn) return;
    const free = h('input', { type: 'checkbox', checked: a.libre });
    free.addEventListener('change', () => api.setFree(free.checked).catch((err) => { free.checked = !free.checked; toast(err.message, 'error'); }));
    box.replaceChildren(...[
      row(h('b', {}, 'GitHub'), h('span', { class: 'spacer' }), a.login ? h('span', { class: 'badge ok' }, icon('check'), a.login) : null),
      ...(a.login ? [
        h('label', { class: 'relay-toggle' }, free, h('span', {}, h('b', {}, 'Tes IA peuvent écrire sur GitHub'),
          h('span', { class: 'faint' }, 'Un seul oui, valable tout le temps. Brique te demande encore avant de supprimer un dépôt, de le rendre public, de donner un accès ou d’effacer un historique, et une fois par dépôt public.'))),
        row(act('Se déconnecter', 'x', api.signOut, () => 'Déconnecté de GitHub sur ce PC.')),
      ] : a.installed === false ? [row(h('button', { class: 'btn small primary', onclick: () => open('https://cli.github.com') }, icon('external'), 'Installer l’outil de GitHub'))] : signIn(a, act)),
    ].filter(Boolean));
  }
  follow(box, draw);
  return box;
}

// One of the person's repositories, copied on this PC: its project, or null.
export async function pickRepo() {
  if (!(await api.account()).login && !(await signInHere())) return null;
  let picked = null;
  let done;
  const closed = new Promise((resolve) => { done = resolve; });
  const list = h('div', { class: 'git-repos' }, h('span', { class: 'muted' }, 'Lecture de tes dépôts…'));
  const search = h('input', { class: 'input', placeholder: 'Chercher un dépôt' });
  const m = modal({ title: 'Choisis un dépôt', body: [search, list], onClose: () => done() });
  setTimeout(() => search.focus(), 50);
  let busy = false;
  const pick = async (r) => {
    if (busy) return;
    busy = true;
    list.replaceChildren(h('span', { class: 'muted' }, `Copie de ${r.name} sur ce PC…`));
    try { picked = await api.clone(r.name); m.close(); } catch (err) { busy = false; toast(err.message, 'error', 9000); show(); }
  };
  let repos = [];
  const show = () => {
    if (busy) return;
    const found = repos.filter((r) => r.name.toLowerCase().includes(search.value.trim().toLowerCase()));
    list.replaceChildren(...(found.length ? found.map((r) => h('button', { class: 'btn subtle git-repo', onclick: () => pick(r) }, r.name, h('span', { class: 'spacer' }), h('span', { class: 'faint' }, r.private ? 'Privé' : 'Public')))
      : [h('span', { class: 'muted' }, 'Aucun dépôt.')]));
  };
  search.addEventListener('input', show);
  api.repos().then((all) => { repos = all; show(); }).catch((err) => list.replaceChildren(h('span', { class: 'git-bad' }, err.message)));
  await closed;
  return picked;
}

// GitHub's sign-in in a window, closed by itself once it is done.
function signInHere() {
  return new Promise((resolve) => {
    let ok = false;
    const box = h('div', { class: 'git-account' });
    const act = button(draw);
    const m = modal({ title: 'Connecte-toi à GitHub', body: box, onClose: () => { if (!ok) api.cancelSignIn().catch(() => {}); resolve(ok); } });
    async function draw() {
      const a = await api.account().catch((err) => ({ connexion: { message: err.message } }));
      if (a.login) { ok = true; m.close(); return; }
      box.replaceChildren(...signIn(a, act).filter(Boolean));
    }
    follow(box, draw);
  });
}

// Where the project stands with GitHub, in a few words. to: what to do about it.
export async function gitNews(pid) {
  const [g, a] = await Promise.all([api.info(pid), api.account()]);
  const sent = g.total + (g.remote ? g.ahead : 0);
  const [dot, text, to] = !a.login ? ['', g.remote ? 'Relié à un dépôt, mais ton compte n’est pas connecté' : 'Pas connecté', 'connecter']
    : !g.remote ? ['yellow', 'Ce projet n’est pas encore sur GitHub', 'relier']
      : g.behind ? ['yellow', `${g.behind} changement${s(g.behind)} à récupérer`, 'recuperer']
        : sent ? ['yellow', g.total ? `${g.total} fichier${s(g.total)} à envoyer` : `${g.ahead} changement${s(g.ahead)} à envoyer`, 'envoyer']
          : ['green', 'À jour', null];
  return { g, a, dot, text, to };
}

// On the project's page: connected or not, up to date or not, and the one button that goes with it.
export function gitCard(pid) {
  const body = h('div', { class: 'git-now' }, h('span', { class: 'faint' }, 'Lecture…'));
  const el = h('section', { class: 'side-card git-card' }, h('div', { class: 'side-card-head' }, h('h2', {}, 'GitHub'), h('button', { class: 'link-btn', onclick: () => update({ tab: 'github' }) }, 'Détails')), body);
  const act = button(draw);
  // Everything, but what looks like a key.
  async function send(g) {
    const files = g.files.filter((f) => !f.sensitive).map((f) => f.file);
    if (g.total && !files.length) throw new Error('Il ne reste que des fichiers qui ressemblent à des clés : ouvre « Détails » pour choisir.');
    return api.send(pid, g.total ? await api.suggest(pid) : '', null, files.length === g.files.length ? null : files);
  }
  let drawn = 0;
  async function draw() {
    const turn = drawn += 1;
    const now = await gitNews(pid).catch((err) => ({ text: err.message }));
    if (turn !== drawn) return;
    const { g, a, dot, text, to } = now;
    const name = g?.page?.replace(/^https:\/\/[^/]+\//, '');
    const go = {
      connecter: () => act('Connecter mon compte', 'key', signInHere, null, 'primary git-connect'),
      relier: () => h('button', { class: 'btn small primary git-relier', onclick: () => update({ tab: 'github' }) }, icon('branch'), 'Mettre sur GitHub'),
      recuperer: () => act('Récupérer', 'download', () => api.pull(pid), () => 'À jour avec GitHub.', 'primary git-pull'),
      envoyer: () => act('Envoyer', 'send', () => send(g), () => `Envoyé sur ${name || 'GitHub'}.`, 'primary git-push'),
    }[to];
    body.replaceChildren(...[
      h('div', { class: 'git-says' }, h('span', { class: `dot ${dot || ''}` }), h('b', {}, text)),
      a?.login ? h('small', { class: 'muted' }, `Connecté en tant que ${a.login}`) : null,
      name ? h('button', { class: 'link-btn git-name', title: 'Ouvrir sur GitHub', onclick: () => open(g.page) }, name) : null,
      go?.() || null,
    ].filter(Boolean));
  }
  follow(el, draw);
  return { el, draw };
}

export function gitBox(pid) {
  const box = h('div', { class: 'form-card git-box' }, h('b', {}, 'GitHub'));
  let typed = null; // the message being written, kept when the box is drawn again
  const choice = new Map(); // file -> ticked or not, kept too
  let drawn = 0;

  const act = button(draw);

  function install(id, name, url, winget) {
    if (!winget) return h('button', { class: 'btn small primary', onclick: () => open(url) }, icon('external'), `Télécharger ${name}`);
    return act(`Installer ${name}`, 'download', () => helperWindow({ kind: 'prereq', id, title: `Installer ${name}`, hint: 'Brique installe le programme officiel. Si Windows demande l’autorisation, clique sur « Oui ».' }), null, 'primary');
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
      else if (!a.login) body.push(...signIn(a, act, g.remote ? 'subtle' : 'primary'));
      if (!g.git) body.push(row(act('Initialiser Git pour choisir les fichiers', 'plus', () => api.init(pid))));
      if (g.git && g.commits) body.push(advanced(g, a));
      if (g.remote ? waiting : a.login || g.total) body.push(...sending(g, a));
      if (!g.remote) body.push(link(a));
      if (g.page) {
        const on = h('input', { type: 'checkbox', class: 'git-lieu', checked: Boolean(state.project?.id === pid && state.project.surGithub) });
        on.addEventListener('change', () => api.setOnGitHub(pid, on.checked).then(() => { if (state.project?.id === pid) update({ project: { ...state.project, surGithub: on.checked } }); }, (err) => { on.checked = !on.checked; toast(err.message, 'error'); }));
        body.push(h('label', { class: 'relay-toggle' }, on, h('span', {}, h('b', {}, 'Travailler sur GitHub'), h('span', { class: 'faint' }, 'Tes IA envoient chaque travail fini et testé. Éteint : elles travaillent sur ton PC et n’envoient que si tu le demandes.'))));
      }
      if (a.login) more.append(h('span', { class: 'faint' }, `Connecté : ${a.login}`), act('Se déconnecter', 'x', api.signOut, () => 'Déconnecté de GitHub sur ce PC.'));
      if (a.login) body.push(more);
    }
    box.replaceChildren(head, ...body.filter(Boolean));
    if (g.remote && a.login) drawOnline({ badge, more });
  }

  function advanced(g, a) {
    const body = h('div', { class: 'form-card' });
    const details = h('details', {}, h('summary', {}, 'Branche ' + g.branch + ' · Historique et collaboration'), body);
    const action = (label, job) => h('button', { class: 'btn small subtle', onclick: async (event) => {
      const b = event.currentTarget;
      b.disabled = true;
      try { await job(b); } catch (err) { toast(err.message, 'error', 9000); }
      finally { b.disabled = false; }
    } }, label);
    details.ontoggle = async () => {
      if (!details.open) return;
      body.textContent = 'Lecture du dépôt…';
      try {
        const { branches, history } = await api.overview(pid);
        const select = h('select', { class: 'input', title: 'Branche locale' }, branches.map((b) => h('option', { value: b }, b)));
        select.value = g.branch;
        const name = h('input', { class: 'input', placeholder: 'Nouvelle branche' });
        const change = async (value, create) => { await api.switchBranch(pid, value, create); await draw(); };
        body.replaceChildren(row(select, action('Changer', () => change(select.value, false))),
          row(name, action('Créer et ouvrir', () => change(name.value.trim(), true))),
          h('details', {}, h('summary', {}, 'Derniers commits'), history.map((line) => h('p', {}, line))));
        if (!g.page || !a.login) return;
        const base = h('input', { class: 'input', placeholder: 'Branche cible (ex. main)' });
        const title = h('input', { class: 'input', placeholder: 'Titre de la pull request' });
        const result = h('div');
        const showRuns = async () => {
          const runs = await api.collab(pid, 'runs');
          result.replaceChildren(...(runs.length ? runs.map((r) => action(r.name + ' · ' + (r.conclusion || r.status), () => open(r.url))) : ['Aucune exécution sur cette branche.']));
        };
        const issues = async () => {
          const items = await api.collab(pid, 'issues');
          result.replaceChildren(...(items.length ? items.map((x) => row(h('span', {}, '#' + x.number + ' ' + x.title),
            action('Mettre dans le plan', () => {
              const input = h('textarea', { class: 'input', rows: 4, value: '#' + x.number + ' ' + x.title.replace(/[\r\n]+/g, ' ') });
              const m = modal({ title: 'Vérifier la demande GitHub', body: [input, h('p', {}, 'Relis le texte avant de l’ajouter au plan. Rien ne démarre tout seul.')],
                footer: action('Ajouter au plan', async () => {
                  await window.brique.projects.step(pid, { quoi: 'ajouter', text: input.value.replace(/[\r\n]+/g, ' '), attend: 'rien' });
                  m.close();
                  toast('Étape ajoutée au plan.', 'ok');
                }) });
            }))) : ['Aucune issue ouverte.']));
        };
        body.append(h('details', {}, h('summary', {}, 'Pull request depuis ' + g.branch), base, title,
          action('Créer la pull request', async () => {
            const url = await api.collab(pid, 'pr', { title: title.value, base: base.value, head: g.branch });
            result.replaceChildren(action('Ouvrir la pull request', () => open(url)));
            toast('Pull request créée.', 'ok');
          })), row(action('GitHub Actions', showRuns), action('Issues ouvertes', issues)), result);
      } catch (err) { body.textContent = err.message; }
    };
    return details;
  }

  function sending(g, a) {
    const picks = (g.files || []).map((f) => {
      const never = Boolean(f.sensitive && f.state === 'nouveau');
      const check = h('input', { type: 'checkbox', checked: !never && (choice.get(f.file) ?? !f.sensitive), disabled: never, onchange: () => { choice.set(f.file, check.checked); count(); } });
      return { ...f, never, check };
    });
    const all = () => picks.every((f) => f.never || f.check.checked);
    // null: everything, also what the list does not show.
    const selected = () => (all() ? null : picks.filter((f) => f.check.checked).map((f) => f.file));
    const title = h('summary', { class: 'faint' });
    const hidden = h('p', { class: 'faint' });
    function count() {
      const more = g.total - picks.length;
      title.textContent = `Choisir les fichiers (${picks.filter((f) => f.check.checked).length + (all() ? more : 0)} sur ${g.total})`;
      hidden.textContent = !more ? '' : all() ? `${more} autre${s(more)} fichier${s(more)}, non affiché${s(more)}, part${more > 1 ? 'ent' : ''} aussi.` : `${more} autre${s(more)} fichier${s(more)}, non affiché${s(more)}, reste${more > 1 ? 'nt' : ''} sur ce PC : coche tout pour les envoyer.`;
    }
    count();
    const text = h('input', { class: 'input git-text', placeholder: 'Ce qui a changé, en quelques mots', value: typed ?? '', oninput: () => { typed = text.value; } });
    if (typed === null) api.suggest(pid).then((t) => { if (typed === null) text.value = t; }).catch(() => {});
    const name = h('input', { class: 'input', placeholder: 'Ton nom sur GitHub' });
    const email = h('input', { class: 'input', placeholder: 'Ton adresse (visible dans le dépôt)' });
    const who = !a.login && (!g.name || !g.email);
    const send = async () => {
      const r = await api.send(pid, text.value, who ? { name: name.value.trim(), email: email.value.trim() } : null, selected());
      typed = null;
      return r;
    };
    const said = (r) => `${r.created ? `Dépôt privé créé : ${r.created}. ` : ''}Envoyé.${r.secrets.length ? ` Gardé ici, car ça ressemble à une clé : ${r.secrets.join(', ')}` : ''}`;
    return [
      who && g.total ? row(name, email) : null,
      row(g.total || !g.git ? text : null, act('Envoyer sur GitHub', 'send', send, said, 'primary git-send'), g.remote ? null : h('span', { class: 'faint' }, 'Un dépôt privé est créé tout seul.')),
      g.total ? h('details', {}, title,
        h('div', { class: 'git-files' }, picks.map((f) => h('label', { class: 'row' }, f.check, h('span', { class: 'faint' }, f.never ? 'Exclu · sensible' : f.sensitive ? `${f.state} · sensible` : f.state), f.file))), hidden,
        act('Commit local', 'check', async () => { const r = await api.commit(pid, text.value, selected(), who ? { name: name.value.trim(), email: email.value.trim() } : null); typed = null; return r; }, (r) => (r.done ? 'Commit créé sur ce PC.' : 'Rien à enregistrer.'))) : null,
    ];
  }

  follow(box, draw);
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
      title: a.titre,
      body: [h('p', { style: { margin: 0 } }, `${a.agent || 'Une IA'} te demande, pour le projet « ${a.project} » :`), h('p', { style: { margin: 0 } }, h('b', {}, a.texte)), a.detail ? h('pre', { class: 'test-output' }, a.detail) : null, a.unefois ? h('p', { class: 'muted', style: { margin: 0 } }, a.unefois) : null].filter(Boolean),
      footer: [h('button', { class: 'btn', onclick: () => m.close() }, 'Non'), h('div', { class: 'spacer' }),
        h('button', { class: 'btn primary git-yes', onclick: () => { yes = true; m.close(); } }, icon('check'), 'Oui')],
      onClose: () => { shown.delete(a.id); api.answer(a.id, yes).catch(() => {}); },
    });
    shown.set(a.id, m);
  }
}
if (api && !window.brique.web) {
  api.onDone(({ ok, text, page }) => toast(h('span', {}, ok ? '' : 'GitHub : ', text, page ? h('button', { class: 'btn small', style: { marginLeft: '10px' }, onclick: () => open(page) }, 'Ouvrir') : null), ok ? 'ok' : 'error', 12000));
  api.onAsks(showAsks);
  api.asks().then(showAsks).catch(() => {});
}
