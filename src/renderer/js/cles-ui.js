// « Clés »: the API keys the person gives once, used by their projects and never shown to an AI (main: cles.js).
import { h, icon, clear, toast, modal, moreMenu } from './ui.js';
import { state } from './store.js';

const api = window.brique.cles;
const SAFE = 'Elle est chiffrée sur ce PC. Tes IA ne la voient pas : Brique la donne seulement à ton projet, quand il le lance.';
const plain = (t) => String(t || '').trim().toLowerCase();
const nameOf = (text) => plain(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
const open = (url) => window.brique.openExternal(url).catch((err) => toast(err.message, 'error'));
const site = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };

let known = [];
const readKnown = async () => { if (!known.length) known = await api.known().catch(() => []); return known; };

// Kept first, then tried: a service that is slow or refuses never loses what was pasted.
async function said(id, name) {
  const { ok } = await api.check(id).catch(() => ({ ok: null }));
  if (ok === false) toast(`Clé enregistrée, mais ${name} la refuse. Vérifie que tu l’as copiée en entier, puis change-la dans Connexions › Clés.`, 'error', 12000);
  else toast(ok ? `Clé ${name} enregistrée, et elle marche.` : `Clé ${name} enregistrée.`, 'ok');
}

const pageButton = (page) => (page ? h('button', { class: 'btn small key-page', onclick: () => open(page) }, icon('external'), `Créer ma clé sur ${site(page)}`) : null);
const keyInput = () => h('input', { class: 'input key-value', type: 'password', placeholder: 'Colle ta clé ici', autocomplete: 'off', spellcheck: 'false' });
const asLines = (...c) => h('div', { class: 'key-form' }, c);

// A new key, or another value for one that is here. Resolves with its variable, or null.
export async function keyWindow({ key = null, value = '', projectId = state.project?.id || null } = {}) {
  await readKnown();
  let done = null;
  return new Promise((resolve) => {
    const service = h('input', { class: 'input key-service', list: 'key-services', placeholder: 'Service, ex. : ElevenLabs', autocomplete: 'off' });
    const variable = h('input', { class: 'input key-variable', placeholder: 'ELEVENLABS_API_KEY', spellcheck: 'false' });
    const box = keyInput();
    box.value = value;
    const where = h('div', { class: 'key-where' });
    let typed = false;
    const found = () => known.find((k) => plain(k.name) === plain(service.value));
    const follow = () => {
      const k = found();
      if (!typed) variable.value = k?.variable || (service.value.trim() ? `${nameOf(service.value)}_API_KEY` : '');
      where.replaceChildren(...(k ? [pageButton(k.page), k.hint ? h('span', { class: 'faint' }, k.hint) : ''].filter(Boolean) : []));
    };
    service.addEventListener('input', follow);
    variable.addEventListener('input', () => { typed = true; });
    const project = !key && state.project?.id === projectId ? h('input', { type: 'checkbox', checked: true }) : null;
    const go = h('button', { class: 'btn primary key-save', onclick: save }, 'Enregistrer');
    async function save() {
      go.disabled = true;
      try {
        const name = key?.name || found()?.name || service.value.trim() || variable.value.trim();
        const id = key ? (await api.replace(key.id, box.value), key.id) : await api.add({ nom: name, variable: variable.value }, box.value, project?.checked ? projectId : null);
        done = key?.variable || variable.value.trim();
        box.value = '';
        m.close();
        said(id, name);
      } catch (err) { toast(err.message, 'error', 8000); go.disabled = false; }
    }
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
    const m = modal({
      title: key ? `Changer la clé ${key.name}` : 'Ajouter une clé',
      body: asLines(
        key ? null : [service, h('datalist', { id: 'key-services' }, known.map((k) => h('option', { value: k.name }))), where],
        key ? pageButton(key.page) : null, box,
        key ? null : h('details', {}, h('summary', { class: 'faint' }, 'Nom dans le code'), variable),
        project ? h('label', { class: 'relay-toggle' }, project, h('span', {}, `La donner au projet « ${state.project.name} »`)) : null,
        h('p', { class: 'faint' }, SAFE)),
      footer: [h('div', { class: 'spacer' }), go],
      onClose: () => resolve(done),
    });
    setTimeout(() => (key ? box : service).focus(), 50);
  });
}

// ---- An AI needs a key for a project ----
const shown = new Map(); // ask id -> its window
const later = new Set(); // closed without an answer
let asks = [];

async function askWindow(a) {
  if (shown.has(a.id)) return;
  shown.set(a.id, null);
  later.delete(a.id);
  await readKnown();
  const same = (await api.list().catch(() => [])).filter((k) => k.variable === a.variable && !k.perdue);
  let over = false;
  const box = keyInput();
  const answer = async (given) => {
    try {
      const id = await api.answer(a.id, given);
      over = true;
      m.close();
      if (given?.value) said(id, a.name); else if (given) toast(`« ${a.project} » peut utiliser ta clé ${a.name}.`, 'ok');
    } catch (err) { toast(err.message, 'error', 8000); }
  };
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter') answer({ value: box.value }); });
  const typing = [pageButton(a.page), a.hint ? h('span', { class: 'faint' }, a.hint) : null, box];
  const m = modal({
    title: `Il faut ta clé ${a.name}`,
    body: asLines(h('p', {}, `${a.agent || 'Une IA'} en a besoin pour « ${a.project} »${a.pourquoi ? ` : ${a.pourquoi}` : '.'}`),
      same.length ? same.map((k) => h('button', { class: 'btn primary key-same', onclick: () => answer({ id: k.id }) }, icon('key'), `Utiliser ma clé ${k.name}${k.fin ? ` (…${k.fin})` : ''}`)) : typing,
      same.length ? h('details', {}, h('summary', { class: 'faint' }, 'En mettre une autre'), asLines(typing)) : null,
      known.some((k) => k.variable === a.variable) || !a.hosts?.length ? null : h('p', { class: 'faint' }, `Elle ne partira que vers ${a.hosts.join(', ')}. Vérifie que c’est bien ce service.`),
      h('p', { class: 'faint' }, SAFE)),
    footer: [h('button', { class: 'btn subtle key-no', onclick: () => answer(null) }, 'Faire sans'), h('div', { class: 'spacer' }),
      h('button', { class: `btn ${same.length ? '' : 'primary '}key-save`, onclick: () => answer({ value: box.value }) }, 'Enregistrer')],
    onClose: () => {
      shown.delete(a.id);
      if (over || !asks.some((x) => x.id === a.id)) return;
      later.add(a.id);
      toast('La demande t’attend dans Connexions › Clés.', 'info', 6000);
    },
  });
  shown.set(a.id, m);
}

const heard = new Set();
export const onAsks = (fn) => { heard.add(fn); fn(asks); return () => heard.delete(fn); };
function show(list) {
  asks = list;
  for (const [id, m] of shown) if (!list.some((a) => a.id === id)) m?.close();
  for (const a of list) if (!later.has(a.id)) askWindow(a);
  for (const fn of heard) fn(list);
}

// ---- A key pasted in a conversation: kept out of it ----
const LOOKS = [[/\bsk-ant-[\w-]{20,}/, 'Anthropic'], [/\bsk_[0-9a-f]{40,}\b/, 'ElevenLabs'], [/\bsk_(live|test)_\w{20,}/, 'Stripe'], [/\bsk-[\w-]{30,}/, 'OpenAI'], [/\bAIza[\w-]{33,}/, 'Google Gemini'], [/\bgsk_\w{30,}/, 'Groq'], [/\br8_\w{30,}/, 'Replicate'], [/\bre_\w{20,}/, 'Resend'], [/\b(ntn|secret)_\w{40,}/, 'Notion'], [/\b\d{8,10}:[\w-]{35}\b/, 'Telegram']];
export const keyIn = (text) => { for (const [re, name] of LOOKS) { const m = re.exec(text); if (m) return { value: m[0], name }; } return null; };

function onPaste(e) {
  const el = e.target;
  if (!(el instanceof HTMLTextAreaElement) || el.closest('.modal, .files')) return;
  const text = e.clipboardData?.getData('text/plain') || '';
  const found = text.length < 20000 && keyIn(text);
  if (!found) return;
  e.preventDefault();
  e.stopPropagation();
  const put = (t) => { el.focus(); el.setRangeText(t, el.selectionStart, el.selectionEnd, 'end'); el.dispatchEvent(new Event('input', { bubbles: true })); };
  const m = modal({
    title: 'C’est une clé, on dirait',
    body: h('p', { style: { margin: 0 } }, `Dans la conversation, ton IA la verrait et elle resterait écrite. Brique peut la ranger (${found.name}) : ton projet s’en sert, l’IA ne voit que son nom.`),
    footer: [h('button', { class: 'btn subtle', onclick: () => { m.close(); put(text); } }, 'La coller quand même'), h('div', { class: 'spacer' }),
      h('button', { class: 'btn primary key-hide', onclick: async () => {
        m.close();
        try {
          const { variable } = (await readKnown()).find((k) => k.name === found.name);
          said(await api.add({ nom: found.name, variable }, found.value, state.project?.id || null), found.name);
          put(text.replace(found.value, variable));
        } catch (err) { toast(err.message, 'error', 8000); }
      } }, 'La ranger')],
  });
}

if (api && !window.brique.web) {
  api.onAsks(show);
  api.asks().then(show).catch(() => {});
  document.addEventListener('paste', onPaste, true);
}

// ---- The page ----
export function renderKeys(root) {
  const list = h('div', { class: 'accounts keys' });
  const wanted = h('div');
  const env = h('div');
  let games = [];
  const run = (p, ok = null) => p.then(() => ok && toast(ok, 'ok'), (err) => toast(err.message, 'error', 8000));

  function remove(k) {
    const m = modal({
      title: `Supprimer la clé ${k.name} ?`,
      body: h('p', { style: { margin: 0 } }, 'Tes projets qui s’en servent ne marcheront plus sans elle. Elle reste valable chez le service.'),
      footer: [h('div', { class: 'spacer' }), h('button', { class: 'btn subtle', onclick: () => m.close() }, 'Annuler'),
        h('button', { class: 'btn danger strong key-off', onclick: () => { m.close(); run(api.remove(k.id)); } }, 'Supprimer')],
    });
  }

  function row(k) {
    const pid = state.project?.id;
    const here = k.projets.includes(pid);
    const uses = k.projets.map((id) => games.find((g) => g.id === id)?.name).filter(Boolean);
    return h('div', { class: 'account', 'data-id': k.id },
      h('div', { class: 'meta' }, h('b', {}, k.name), h('span', {}, h('code', {}, k.variable), k.fin ? ` ····${k.fin}` : '', uses.length ? ` · ${uses.join(', ')}` : ' · aucun projet')),
      h('div', { class: 'spacer' }),
      k.perdue ? h('button', { class: 'btn primary small', onclick: () => keyWindow({ key: k }) }, 'À remettre') : null,
      pid && !here && !k.perdue ? h('button', { class: 'btn small key-give', onclick: () => run(api.link(k.id, pid, true), 'Donnée à ce projet. Relance-le pour qu’il la prenne.') }, `Donner à « ${state.project.name} »`) : null,
      moreMenu([
        here ? ['Retirer de ce projet', 'x', '', '', () => run(api.link(k.id, pid, false))] : null,
        ['Vérifier', 'check', 'Demande au service si elle marche', '', async () => { const { ok } = await api.check(k.id).catch(() => ({ ok: null })); toast(ok ? `${k.name} accepte cette clé.` : ok === false ? `${k.name} refuse cette clé.` : `Pas de réponse claire de ${k.name}.`, ok ? 'ok' : ok === false ? 'error' : 'info'); }],
        ['Copier', 'copy', 'Pour la mettre chez ton hébergeur. Effacée du presse-papiers après une minute', '', () => run(api.copy(k.id), 'Copiée, pour une minute.')],
        ['Changer', 'pencil', '', '', () => keyWindow({ key: k })],
        ['Supprimer', 'trash', '', 'danger', () => remove(k)],
      ]).el);
  }

  function draw(keys) {
    list.replaceChildren(...keys.map(row));
    list.hidden = !keys.length;
  }

  async function lookEnv() {
    const p = state.project;
    const names = p ? await api.env(p.id).catch(() => []) : [];
    env.replaceChildren(...(names.length ? [h('div', { class: 'key-note' }, h('div', {}, h('b', {}, `« ${p.name} » a ${names.length > 1 ? `${names.length} clés` : 'une clé'} dans son fichier .env`),
      h('span', { class: 'faint' }, `${names.join(', ')}. Tes IA peuvent les lire. À l’abri, elles n’existent plus que dans Brique : le projet marche quand Brique le lance.`)),
      h('button', { class: 'btn primary small key-shelter', onclick: () => run(api.shelter(p.id), 'Clés à l’abri. Relance ton projet.').then(lookEnv) }, 'Mettre à l’abri'))] : []));
  }

  clear(root).append(
    h('div', { class: 'view-head' }, h('p', {}, 'Colle une clé une fois. Tes projets s’en servent, tes IA ne voient que son nom.'),
      h('button', { class: 'btn small key-add', onclick: () => keyWindow() }, icon('plus'), 'Ajouter une clé')),
    wanted, env, list,
    h('p', { class: 'faint' }, 'Pas besoin de tout préparer : quand un projet a besoin d’une clé, l’IA te la demande dans une fenêtre, avec le lien pour la créer.'));
  window.brique.projects.list().then((g) => { games = g; return api.list(); }).then(draw, (err) => toast(err.message, 'error'));
  lookEnv();
  const offs = [api.onChange(draw), onAsks((all) => wanted.replaceChildren(...all.map((a) => h('div', { class: 'key-note' }, h('div', {}, h('b', {}, `« ${a.project} » attend ta clé ${a.name}`), h('span', { class: 'faint' }, a.pourquoi)),
    h('button', { class: 'btn primary small', onclick: () => askWindow(a) }, 'Répondre')))))];
  return () => offs.forEach((off) => off?.());
}
