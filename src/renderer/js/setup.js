// « Bien démarrer »: the first-launch guide, one step at a time. Each step checks by itself what is there, offers the one
// button that fixes what is missing (Brique installs Node.js, Git and the AI agent, then opens the
// agent's own sign-in), and goes on alone once it turns green. Every step but the last can be left for later.
import { h, icon, clear, toast } from './ui.js';
import { state, update, subscribe } from './store.js';
import { refreshCatalog } from './accounts.js';
import { installWhisper } from './voice-ui.js';
import { helperWindow as termWindow } from './helper-window.js';
import { connect } from './connect.js';

const STEPS = [
  { id: 'pc', title: 'Ton PC', short: 'Vérifier ton PC' },
  { id: 'ia', title: 'Ton IA', short: 'Installer et connecter ton IA' },
  { id: 'voice', title: 'Dictée', short: 'Parler au lieu d’écrire (facultatif)' },
  { id: 'ready', title: 'Prêt', short: 'Créer ton premier projet' },
];

// The three agents offered here; the others stay in Comptes IA.
const CHOICES = [
  { id: 'claude', tag: 'Recommandé', text: 'Conseillé pour le code.', plan: 'Abonnement Claude Pro ou Max' },
  { id: 'codex', tag: null, text: 'Si tu as déjà ChatGPT.', plan: 'Abonnement ChatGPT Plus ou Pro' },
  { id: 'agy', tag: null, text: 'Avec ton compte Google.', plan: 'Compte Google (Google AI Pro conseillé)' },
];


const pref = {
  get: (k) => { try { return localStorage.getItem(`brique.setup.${k}`); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(`brique.setup.${k}`, v); } catch { /* private window */ } },
};

export function renderSetup(root, { done }) {
  const facts = { prereqs: null, pc: null, version: '', logins: {}, comptes: {}, whisper: null, loaded: false };
  let step = null; // index in STEPS
  let moved = false; // the person chose a step: the end of the first checks never takes them elsewhere
  let chosen = pref.get('agent');
  let busy = false;
  let alive = true;
  let polling = false;
  const okBefore = {};

  const stepper = h('div', { class: 'setup-steps' });
  const card = h('div', { class: 'setup-card' });
  const footer = h('div', { class: 'row setup-foot' });

  const open = (url) => window.brique.openExternal(url).catch((err) => toast(err.message, 'error'));
  const agent = (id) => state.catalog.find((a) => a.id === id) || null;
  const signedIn = () => state.catalog.filter((a) => a.installed && facts.logins[a.id] === true);
  const missingPrereqs = (a) => (a?.needs || []).filter((p) => facts.prereqs && facts.prereqs[p] && !facts.prereqs[p].installed);

  function isOk(id) {
    if (id === 'pc') return Boolean(facts.pc) && facts.pc.verdict !== 'bad';
    if (id === 'ia') return signedIn().length > 0;
    if (id === 'voice') return Boolean(facts.whisper?.installed) || pref.get('voice') === 'non';
    return true;
  }

  const button = (label, ico, onclick, cls = 'primary') => h('button', { class: `btn ${cls}`, onclick, disabled: busy }, ico ? icon(ico) : null, label);
  const ok = (title, text) => h('div', { class: 'setup-ok' }, h('div', { class: 'setup-dot ok' }, icon('check')), h('div', {}, h('b', {}, title), text ? h('p', {}, text) : null));
  const waiting = (text) => h('div', { class: 'setup-wait' }, h('span', { class: 'spinner' }), text);

  // ---- the steps ----
  // Nothing to install here: what the PC has, in words, and the text to paste to whoever helps when it blocks.
  function pcStep() {
    const pc = facts.pc;
    if (!pc) return [waiting('Brique regarde ton PC…')];
    const verdict = { ok: 'Ce PC est prêt pour Brique', warn: 'Ce PC peut suffire', bad: 'Un point bloque' }[pc.verdict];
    return [
      h('div', { class: `setup-verdict ${pc.verdict}` }, h('div', { class: `setup-dot ${pc.verdict === 'ok' ? 'ok' : 'warn'}` }, pc.verdict === 'ok' ? icon('check') : '!'), h('b', {}, verdict)),
      h('div', { class: 'setup-pc' }, ...pc.lines.map((l) => h('div', { class: `setup-pc-line ${l.state}` },
        h('span', { class: `dot ${l.state === 'ok' ? 'green' : l.state === 'warn' ? 'yellow' : 'red'}` }), h('b', {}, l.label), h('span', {}, l.detail)))),
      h('p', { class: 'faint' }, 'Brique n’a pas besoin de machine virtuelle : un PC normal suffit. Il te faudra aussi un abonnement IA à toi (Claude Pro ou Max conseillé).'),
      h('div', { class: 'row' },
        button('Revérifier', 'refresh', async () => { await loadPrereqs(); render(); }, 'subtle small'),
        button('Copier le diagnostic', 'copy', copyDiagnostic, 'subtle small')),
    ];
  }

  async function copyDiagnostic() {
    const pc = facts.pc;
    const text = [`Brique ${facts.version || '?'}`, ...(pc?.lines || []).map((l) => `${l.label} : ${l.detail}`),
      `Node.js : ${facts.prereqs?.node?.installed ? 'oui' : 'non'} · Git : ${facts.prereqs?.git?.installed ? 'oui' : 'non'} · winget : ${facts.prereqs?.winget ? 'oui' : 'non'}`,
      `IA installées : ${state.catalog.filter((a) => a.installed).map((a) => `${a.name}${facts.logins[a.id] === true ? ' (connecté)' : facts.logins[a.id] === false ? ' (pas connecté)' : ''}`).join(', ') || 'aucune'}`].join('\n');
    try { await window.brique.clipboard.write(text); toast('Diagnostic copié : colle-le (Ctrl+V) dans ton message à la personne qui t’aide.', 'ok', 6000); } catch (err) { toast(err.message, 'error'); }
  }

  function iaStep() {
    const ready = signedIn();
    if (ready.length) {
      const names = ready.map((a) => `${a.name}${facts.comptes[a.id] ? ` (${facts.comptes[a.id]})` : ''}`).join(', ');
      return [ok(`${names} ${ready.length > 1 ? 'sont connectés' : 'est connecté'}`, 'Ton IA utilise ton propre abonnement : Brique ne voit jamais ton mot de passe.'),
        // A free Claude account signs in, but Claude Code works only with Pro or Max (or an API key).
        facts.comptes.claude === 'Claude gratuit'
          ? h('div', { class: 'setup-todo' }, h('b', {}, 'Claude Code demande un abonnement'), h('p', {}, 'Ton compte Claude est gratuit : Claude Code marche avec Claude Pro ou Max (ou une clé API, dans Comptes IA).'),
            h('div', { class: 'row' }, button('Voir les abonnements', 'external', () => open('https://claude.com/pricing'), 'subtle small')))
          : null,
        h('div', { class: 'row' }, button('Ajouter une autre IA', 'sparkles', () => update({ view: 'accounts' }), 'subtle small'))];
    }
    const a = agent(chosen);
    if (!a) {
      return [
        h('p', {}, 'Choisis ta première IA. Tu pourras en ajouter d’autres après. Elle marche avec ton abonnement à toi (pas de clé à copier).'),
        h('div', { class: 'setup-choices' }, ...CHOICES.map((c) => {
          const x = agent(c.id);
          return h('button', { class: `setup-choice ${c.tag ? 'best' : ''}`, onclick: () => { chosen = c.id; pref.set('agent', c.id); render(); next(c.id); } },
            c.tag ? h('span', { class: 'badge ok' }, c.tag) : null,
            h('b', {}, x?.name || c.id), h('span', { class: 'faint' }, x?.maker || ''),
            h('p', {}, c.text), h('p', { class: 'faint' }, c.plan),
            x?.installed ? h('span', { class: 'faint' }, 'Déjà installé') : null);
        })),
        h('p', { class: 'faint' }, 'Gemini (clé API) et OpenCode sont dans Comptes IA. Tu peux en ajouter d’autres plus tard.'),
      ];
    }
    const missing = missingPrereqs(a);
    const rows = [];
    for (const p of a.needs || []) {
      const info = facts.prereqs?.[p];
      if (!info) continue;
      rows.push(info.installed ? ok(`${info.name} est installé`)
        : h('div', { class: 'setup-todo' }, h('b', {}, `Installer ${info.name}`),
          h('p', {}, `${a.name} en a besoin. Brique l’installe depuis la source officielle (Windows peut demander ton autorisation : clique sur « Oui »).`),
          h('div', { class: 'row' }, facts.prereqs.winget ? button(`Installer ${info.name}`, 'download', () => installPrereq(p)) : null,
            button('Site officiel', 'external', () => open(info.url), facts.prereqs.winget ? 'subtle small' : 'primary'))));
    }
    if (!missing.length) {
      rows.push(a.installed ? ok(`${a.name} est installé`)
        : h('div', { class: 'setup-todo' }, h('b', {}, `Installer ${a.name}`),
          a.installUrl
            ? [h('p', {}, `Télécharge et installe ${a.name} depuis le site officiel, puis reviens ici.`),
              h('div', { class: 'row' }, button(`Télécharger ${a.name}`, 'external', () => open(a.installUrl)), button('C’est installé', 'refresh', recheck, 'subtle'))]
            : [h('p', {}, `Brique installe l’outil officiel de ${a.maker}. Une minute environ.`), h('div', { class: 'row' }, button(`Installer ${a.name}`, 'download', () => installAgent(a)))]));
    }
    if (!missing.length && a.installed) {
      rows.push(h('div', { class: 'setup-todo' }, h('b', {}, `Te connecter à ${a.name}`),
        h('p', {}, 'Ton navigateur s’ouvre sur la page d’autorisation : accepte, et Brique le voit tout seul.'),
        h('div', { class: 'row' }, button('Se connecter', 'key', () => login(a)),
          button('Revérifier', 'refresh', recheck, 'subtle small'))));
    }
    return [
      h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('p', { style: { margin: 0 } }, h('b', {}, a.name), h('span', { class: 'faint' }, ` · ${a.plan}`)),
        h('button', { class: 'btn subtle small', onclick: () => { chosen = null; pref.set('agent', ''); render(); } }, 'Changer d’IA')),
      ...rows,
    ];
  }

  function voiceStep() {
    if (facts.whisper?.installed) return [ok('Dictée vocale prête', `${facts.whisper.model}, sur ton PC. Clique sur le micro ou appuie sur F8 pour parler.`)];
    return [
      h('p', {}, `Parle à tes agents au lieu d’écrire. La voix est transcrite sur ton PC, rien ne part sur internet. Téléchargement unique d’environ ${facts.whisper?.downloadMb || 600} Mo.`),
      h('div', { class: 'row' }, button('Installer la dictée', 'mic', whisper), button('Pas maintenant', null, () => { pref.set('voice', 'non'); go(step + 1); }, 'subtle')),
    ];
  }

  function readyStep() {
    const lines = STEPS.slice(0, STEPS.length - 1).map((s, i) => h('div', { class: `setup-sum ${isOk(s.id) ? 'ok' : 'warn'}` },
      h('div', { class: `setup-dot ${isOk(s.id) ? 'ok' : 'warn'}` }, isOk(s.id) ? icon('check') : '!'),
      h('span', {}, s.short), isOk(s.id) ? null : h('button', { class: 'btn subtle small', onclick: () => go(i) }, 'Régler')));
    const all = isOk('pc') && isOk('ia');
    return [
      h('h2', { style: { margin: '0 0 6px' } }, all ? 'Tout est prêt !' : 'Presque prêt'),
      h('p', {}, all ? 'Décris ton projet, tes IA travaillent dessus ensemble.' : 'Tu peux commencer, et régler ce qui manque quand tu veux (accueil › « Vérifier mon installation »).'),
      ...lines,
      h('p', { class: 'faint', style: { marginTop: '12px' } }, 'Brique ne remplace pas ton abonnement IA : c’est lui qui fait travailler tes agents, payé chez son éditeur (Anthropic, OpenAI ou Google). Il n’y a aucun crédit à acheter dans Brique.'),
    ];
  }

  // ---- actions ----
  async function installPrereq(id) {
    const code = await helperWindow('prereq', id, `Installer ${facts.prereqs[id].name}`, 'Brique installe le programme officiel avec winget (outil de Windows). Si Windows demande l’autorisation, clique sur « Oui ».');
    await loadPrereqs();
    if (code === 0 && facts.prereqs[id]?.installed) toast(`${facts.prereqs[id].name} est installé.`, 'ok');
    render();
    next(chosen);
  }

  async function installAgent(a) {
    const code = await helperWindow('install', a.id, `Installer ${a.name}`, 'Brique installe l’outil officiel. Ça prend une minute.');
    await refreshCatalog();
    render();
    if (code === 0 && agent(a.id)?.installed) next(a.id);
  }

  async function login(a) {
    await connect(a.id);
    await recheck();
  }

  // Every installed agent's sign-in, checked side by side (one after another took up to a minute each), with the account
  // in a few words (« Claude Max 20x »).
  async function readLogins() {
    const list = state.catalog.filter((x) => x.installed);
    const got = await Promise.all(list.map((a) => window.brique.agents.loginInfo(a.id).catch(() => null)));
    list.forEach((a, i) => {
      facts.logins[a.id] = typeof got[i]?.ok === 'boolean' ? got[i].ok : null;
      if (got[i]?.compte) facts.comptes[a.id] = got[i].compte;
    });
  }

  async function recheck() {
    await refreshCatalog();
    await loadPrereqs();
    await readLogins();
    if (alive) render();
  }

  // After a choice or an install: the next missing install starts by itself. Signing in is always the person's click.
  function next(id) {
    const a = agent(id);
    if (!a || busy || !facts.loaded || facts.logins[a.id] === true) return;
    const missing = missingPrereqs(a);
    if (missing.length) return;
    if (!a.installed && !a.installUrl) installAgent(a);
  }

  async function whisper() {
    const status = await window.brique.whisper.status().catch(() => null);
    const ok = await installWhisper(status);
    facts.whisper = await window.brique.whisper.status().catch(() => facts.whisper);
    if (ok || facts.whisper?.installed) await window.brique.whisper.engine('whisper').catch(() => {});
    render();
  }

  // A terminal in a window, for an install or a sign-in (helper-window.js). Resolves with the exit code.
  function helperWindow(kind, id, title, hint) {
    return termWindow({ kind, id, title, hint, onBusy: (on) => { busy = on; if (on) render(); } });
  }

  // ---- navigation ----
  function go(i) {
    moved = true;
    step = Math.max(0, Math.min(STEPS.length - 1, i));
    render();
  }

  async function finish() {
    await window.brique.setup.done(true).catch(() => {});
    done();
  }

  function render() {
    if (!alive) return;
    if (step === null) {
      const todo = STEPS.findIndex((s) => !isOk(s.id) && s.id !== 'voice');
      step = todo < 0 ? STEPS.length - 1 : todo;
    }
    const current = STEPS[step];
    // Turned green while shown: go on by itself.
    const nowOk = isOk(current.id);
    if (facts.loaded && okBefore[current.id] === false && nowOk && current.id !== 'ready') {
      okBefore[current.id] = true;
      setTimeout(() => { if (alive && STEPS[step] === current) go(step + 1); }, 1400);
    }
    if (facts.loaded && okBefore[current.id] === undefined) okBefore[current.id] = nowOk;

    stepper.replaceChildren(...STEPS.map((s, i) => h('button', { class: `setup-step ${i === step ? 'current' : ''} ${isOk(s.id) && s.id !== 'ready' ? 'ok' : ''}`, onclick: () => go(i) },
      h('span', { class: 'setup-num' }, isOk(s.id) && s.id !== 'ready' ? icon('check') : String(i + 1)),
      h('span', {}, h('b', {}, s.title), h('small', {}, s.short)))));
    const body = { pc: pcStep, ia: iaStep, voice: voiceStep, ready: readyStep }[current.id]();
    card.replaceChildren(h('div', { class: 'setup-card-head' }, h('span', { class: 'faint' }, `Étape ${step + 1} sur ${STEPS.length}`), h('h2', {}, current.short)), ...[body].flat(2).filter(Boolean));
    footer.replaceChildren(
      step > 0 ? h('button', { class: 'btn subtle', onclick: () => go(step - 1) }, 'Retour') : '',
      h('div', { class: 'spacer' }),
      current.id === 'ready'
        ? h('button', { class: 'btn primary setup-finish', onclick: finish }, icon('play'), 'Créer mon premier projet')
        : nowOk
          ? h('button', { class: 'btn primary setup-next', onclick: () => go(step + 1) }, 'Continuer')
          : h('button', { class: 'btn subtle setup-skip', onclick: () => go(step + 1) }, 'Passer pour l’instant'),
    );
  }

  async function loadPrereqs() {
    const f = await window.brique.setup.facts().catch(() => ({}));
    facts.prereqs = f.prereqs || facts.prereqs;
    facts.pc = f.pc || facts.pc;
    facts.version = f.version || facts.version;
  }

  clear(root).append(h('div', { class: 'page' }, h('div', { class: 'wrap setup-wrap' },
    h('div', { class: 'view-head' }, h('div', {},
      h('h1', {}, 'Bien démarrer'),
      h('p', {}, 'Brique vérifie ton PC et installe ce qui manque. Clique sur le bouton de chaque étape : le reste se fait tout seul.'))),
    h('div', { class: 'setup-grid' }, stepper, h('div', {}, card, footer)))));

  render();
  (async () => {
    await refreshCatalog();
    await loadPrereqs();
    facts.whisper = await window.brique.whisper.status().catch(() => null);
    render();
    await readLogins();
    facts.loaded = true;
    if (!moved) step = null;
    render();
  })();
  // A sign-in made outside (or in its window) is seen here every 6 s.
  const timer = setInterval(async () => {
    if (!polling && alive && STEPS[step]?.id === 'voice' && !facts.whisper?.installed) {
      polling = true;
      const w = await window.brique.whisper.status().catch(() => null);
      polling = false;
      if (w?.installed) { facts.whisper = w; render(); }
      return;
    }
    if (polling || !alive || busy || STEPS[step]?.id !== 'ia' || !chosen || facts.logins[chosen] === true || !agent(chosen)?.installed) return;
    polling = true;
    facts.logins[chosen] = await window.brique.agents.loginStatus(chosen).catch(() => null);
    polling = false;
    render();
  }, 6000);
  const unsub = subscribe((_s, changes) => { if ('catalog' in changes) render(); });
  return () => { alive = false; clearInterval(timer); unsub?.(); };
}
