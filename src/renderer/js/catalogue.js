// Browse a page at a time. The editor stays independent of background refreshes.
import { h, icon, modal, toast } from './ui.js';
import { openInFiles } from './files.js';

const kinds = { info: 'Information', decision: 'Décision', piege: 'Piège', bug: 'Bug' };
const options = (values) => Object.entries(values).map(([value, name]) => h('option', { value }, name));
const select = (name, values) => h('select', { class: 'input', 'aria-label': name }, options(values));
const label = (name, input) => h('label', {}, name, input);
const split = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);
const error = (e) => toast(e.message, 'error');
const btn = (text, onclick, cls = '') => h('button', { class: 'btn small ' + cls, onclick,
  title: cls === 'card-favorite' ? (text === '★' ? 'Retirer des favoris' : 'Ajouter aux favoris') : null }, text);

function edit(card, save, modules) {
  const title = h('input', { class: 'input card-title', value: card.label, maxlength: 70, placeholder: 'Ex. Suivi des colis' });
  const part = h('input', { class: 'input card-module', value: card.module, placeholder: 'Interface/Navigation', list: 'memory-modules', maxlength: 100 });
  const kindsList = select('Type', kinds);
  kindsList.value = card.kind || 'info';
  const tags = h('input', { class: 'input card-tags', value: card.tags?.join(', '), placeholder: 'menu, mobile' });
  const files = h('input', { class: 'input card-files', value: card.files?.join(', '), placeholder: 'src/menu.js' });
  const text = h('textarea', { class: 'input card-text', rows: 4, maxlength: 300, value: card.text });
  const submit = btn('Enregistrer', async () => {
    if (!part.value.replaceAll('/', '').trim() || !text.value.trim()) return toast('Indique le module et la phrase à retenir.', 'error');
    if (text.value.length > 300 || split(tags.value).length > 12 || split(files.value).length > 8) return toast('300 caractères, 12 étiquettes et 8 fichiers au maximum.', 'error');
    submit.disabled = true;
    try {
      await save({ action: card.id ? 'modifier' : 'ajouter', id: card.id, revision: card.revision, titre: title.value, module: part.value,
        genre: kindsList.value, etiquettes: split(tags.value), fichiers: split(files.value), quoi: text.value });
      close();
    } catch (e) { error(e); } finally { submit.disabled = false; }
  }, 'primary card-save');
  const { close } = modal({ title: card.id ? 'Modifier la fiche' : 'Nouvelle fiche',
    body: h('div', { class: 'card-editor' }, label('Titre (facultatif)', title), label('Module ou sous-module', part), h('datalist', { id: 'memory-modules' }, modules.map((value) => h('option', { value }))),
      label('Type', kindsList), label('À retenir · 300 caractères maximum', text), label('Étiquettes, séparées par des virgules', tags),
      label('Fichiers, séparés par des virgules', files)),
    footer: [btn('Annuler', () => close()), submit] });
  text.focus();
}

export function explorer(pid, refresh) {
  const api = window.brique.memoire;
  const search = h('input', { class: 'input memory-search', type: 'search', placeholder: 'Chercher un mot, une étiquette ou un fichier', 'aria-label': 'Chercher dans la mémoire' });
  const found = h('div', { class: 'memory-found' });
  const part = select('Module', { '': 'Tous les modules' });
  const tag = select('Étiquette', { '': 'Toutes les étiquettes' });
  const kind = select('Type', { '': 'Tous les types', ...kinds });
  const status = select('État', { active: 'Actives', favorites: 'Favoris', pins: 'Épinglées', review: 'À vérifier', archive: 'Archives', trash: 'Corbeille' });
  const budget = select('Taille des rappels', { 0: 'Désactivés', 240: 'Économique · 240 car.', 480: 'Équilibré · 480 car.', 900: 'Complet · 900 car.' });
  const pages = h('div', { class: 'row memory-pages' });
  let modules = [];
  let start = 0;
  let timer;
  let turn = 0;
  let last = '';
  let closed = false;

  const selected = new Map();
  const actions = h('div', { class: 'row memory-meta library-actions' });
  const targets = h('div', { class: 'memory-targets' });
  const manage = h('div', { class: 'row memory-meta' });
  const selection = () => [...selected.values()];
  let dragging = null;

  function ask(title, initial, action, refs) {
    const field = h('input', { class: 'input library-value', value: initial, maxlength: action === 'fusionner' || action === 'etiqueter' ? 36 : 100, list: 'library-choices' });
    const data = (action === 'fusionner' || action === 'etiqueter') ? [...tag.options].slice(1).map((t) => t.value) : modules;
    const submit = btn('Appliquer', async () => {
      if (!field.value.trim()) return;
      submit.disabled = true;
      try {
        await save({ action, selection: refs, value: field.value.trim(), old: initial });
        close();
      } catch (e) { error(e); } finally { submit.disabled = false; }
    }, 'primary library-submit');
    const { close } = modal({ title, body: [field, h('datalist', { id: 'library-choices' }, data.map((value) => h('option', { value })))],
      footer: [btn('Annuler', () => close()), submit] });
    field.select();
  }

  function toolbar() {
    const refs = selection();
    actions.replaceChildren();
    if (!refs.length) return;
    actions.append(h('b', {}, `${refs.length} sélectionnée(s)`),
      btn('Déplacer', () => ask('Module de destination', '', 'deplacer', refs), 'library-move'),
      btn('Étiqueter', () => ask('Ajouter une étiquette', '', 'etiqueter', refs)),
      btn('Archiver', () => save({ action: 'archiver', selection: refs }).catch(error)),
      btn('Désélectionner', () => { selected.clear(); last = ''; load(); }));
  }

  function folders() {
    const names = modules.map((value) => h('button', { class: 'memory-folder' + (part.value === value ? ' chosen' : ''),
      title: 'Filtrer ou déposer une fiche dans ' + value,
      onclick: () => { part.value = part.value === value ? '' : value; reset(); },
      ondragover: (e) => { if (dragging) e.preventDefault(); },
      ondrop: (e) => {
        e.preventDefault();
        if (dragging) save({ action: 'deplacer', selection: dragging, value }).catch(error);
        dragging = null;
      },
    }, icon('folder'), value));
    targets.replaceChildren(...names);
    manage.replaceChildren();
    if (part.value) manage.append(btn('Renommer le module', () => ask('Renommer le module et ses sous-modules', part.value, 'renommer')));
    if (tag.value) manage.append(btn('Renommer ou fusionner cette étiquette', () => ask('Étiquette de destination', tag.value, 'fusionner')));
  }

  async function resume() {
    try {
      const text = await api.resume(pid);
      if (closed) return;
      const body = h('textarea', { class: 'input library-resume', readOnly: true, rows: 14, value: text });
      const { close } = modal({ title: 'Reprendre le projet', body: [body, h('p', { class: 'faint' }, 'Relis cette synthèse locale avant de la transmettre à une autre IA.')],
        footer: [btn('Fermer', () => close()), btn('Copier la synthèse', async () => {
          try { await navigator.clipboard.writeText(text); toast('Synthèse copiée.', 'ok'); } catch { body.select(); }
        }, 'primary')] });
    } catch (e) { error(e); }
  }

  async function usage() {
    try {
      const data = await api.context(pid);
      if (closed) return;
      const metric = (name, value) => h('div', { class: 'row memory-item' }, name, h('span', { class: 'spacer' }), h('b', {}, value));
      const estimate = (n) => '≈ ' + Math.ceil(n / 4).toLocaleString('fr-FR') + ' tokens';
      modal({ title: 'Contexte des IA', body: [
        h('b', {}, 'Au démarrage, selon l’agent'),
        metric('Consignes', estimate(data.guide)), metric('Sommaire avec règles', estimate(data.index)),
        metric('Plafond du rappel par demande', data.budget + ' caractères'),
        h('h4', {}, 'Depuis l’ouverture de Brique'),
        metric('Réponses des outils MCP', estimate(data.tools)), metric('Messages joints par l’équipe', estimate(data.team)),
        h('h4', {}, '30 dernières tâches terminées'),
        metric('Entrées et sorties mesurées, hors cache', data.tokens ? data.tokens.toLocaleString('fr-FR') + ' tokens' : 'Indisponible'),
        h('p', { class: 'faint' }, 'Estimations à quatre caractères par token. Les conversations peuvent déjà inclure ces postes. Ne les additionne pas.'),
      ] });
    } catch (e) { error(e); }
  }

  async function save(args) {
    const result = await api.card(pid, args);
    selected.clear();
    last = '';
    if (result.deja) toast('Déjà dans la mémoire.', 'info');
    if (args.action === 'ajouter') {
      part.value = tag.value = kind.value = search.value = '';
      status.value = 'active';
      start = 0;
    }
    refresh();
    await load();
  }

  function row(card) {
    const { id, revision, from, archived } = card;
    const change = (action) => save({ action, id, revision }).catch(error);
    const remove = () => {
      const { close } = modal({ title: 'Supprimer définitivement cette fiche ?', body: h('p', {}, card.text),
        footer: [btn('Annuler', () => close()), btn('Supprimer', () => { close(); change('supprimer'); }, 'danger')] });
    };
    const source = from === 'fait' ? 'Déjà fait' : from === 'archive' ? 'Ancienne note' : card.kind === 'regle' ? 'Règle' : '';
    const ref = { id, revision };
    const selectable = !source && !archived;
    const checkbox = h('input', { type: 'checkbox', class: 'card-select', checked: selected.has(id), 'aria-label': 'Sélectionner ' + (card.label || card.text),
      onchange: () => { if (checkbox.checked) selected.set(id, ref); else selected.delete(id); toolbar(); } });
    return h('article', { class: 'memory-item', draggable: selectable, ondragstart: (e) => {
      if (!selectable) return;
      dragging = selected.has(id) ? selection() : [ref];
      e.dataTransfer.setData('text/plain', '#' + id);
    }, ondragend: () => { dragging = null; } },
      h('div', { class: 'row memory-meta' }, selectable ? checkbox : null, h('b', {}, source || card.label || card.module), card.label ? h('small', { class: 'faint' }, card.module) : null, source ? null : h('small', { class: 'faint' }, kinds[card.kind]),
        h('div', { class: 'spacer' }),
        source ? null : archived ? [btn('Restaurer', () => change('restaurer'), 'card-restore'), card.trashed ? btn('Supprimer', remove) : btn('Corbeille', () => change('corbeille'), 'card-trash')]
          : [btn(card.favorite ? '★' : '☆', () => change('favori'), 'card-favorite'),
            btn(card.pinned ? 'Détacher' : 'Épingler', () => change('epingler'), 'card-pin'), btn('Modifier', () => edit(card, save, modules), 'card-edit'), btn('Archiver', () => change('archiver'), 'card-archive')]),
      h('div', {}, card.text),
      selectable && card.stale.length ? h('div', { class: 'row memory-meta memory-wrong' },
        'À vérifier · ' + card.stale.join(', '), btn('J’ai vérifié', () => change('verifier'), 'card-verify')) : null,
      h('div', { class: 'row memory-meta' }, card.tags.map((t) => btn('#' + t, () => { tag.value = t; reset(); }, 'memory-tag')),
        card.files.length ? h('small', { class: 'faint' }, card.files.join(', ')) : null,
        h('small', { class: 'faint' }, '#' + id),
        !source ? h('button', { class: 'memory-source', onclick: () => openInFiles('memoire-ia/' + from) }, from) : null));
  }

  function choices(el, values) {
    const old = el.value;
    el.replaceChildren(el.options[0], ...values.map((v) => h('option', { value: v }, v)));
    if (values.includes(old)) el.value = old;
  }

  async function load() {
    if (closed) return;
    const mine = ++turn;
    const opts = { query: search.value, module: part.value, tag: tag.value, kind: kind.value, view: status.value, archived: status.value === 'archive', offset: start };
    try {
      const data = await api.browse(pid, opts);
      if (mine !== turn || closed) return;
      const key = JSON.stringify([opts, data]);
      if (last === key) return;
      last = key;
      modules = data.modules;
      choices(part, modules);
      choices(tag, data.tags);
      if (opts.module !== part.value || opts.tag !== tag.value) return reset();
      part.hidden = tree.hidden = !modules.length;
      tag.hidden = !data.tags.length;
      budget.value = data.budget;
      start = data.start;
      folders();
      toolbar();
      const end = start + data.cards.length;
      pages.replaceChildren(h('small', { class: 'faint' }, data.total ? `${start + 1}–${end} sur ${data.total}` : ''),
        h('div', { class: 'spacer' }));
      if (start) pages.append(btn('Précédent', () => { start -= 20; load(); }));
      if (end < data.total) pages.append(btn('Suivant', () => { start += 20; load(); }));
      found.replaceChildren(...data.cards.map(row));
      if (!data.total) found.append(h('p', { class: 'faint' }, opts.query ? 'Rien trouvé.' : modules.length ? 'Aucune fiche dans cette sélection.' : 'Pas encore de fiche. Les IA en écrivent une par partie du projet.'));
    } catch (e) { if (mine === turn) error(e); }
  }
  function reset() { selected.clear(); start = 0; load(); }
  for (const el of [part, tag, kind, status]) el.onchange = reset;
  search.oninput = () => { turn++; clearTimeout(timer); timer = setTimeout(reset, 180); };
  budget.onchange = async () => {
    try { await api.budget(pid, Number(budget.value)); } catch (e) { error(e); }
    last = '';
    load();
  };
  async function preview() {
    if (!search.value.trim()) { search.focus(); return toast('Écris une demande dans la recherche.', 'info'); }
    try {
      const notes = await api.preview(pid, search.value);
      const n = notes.join('\n- ').length;
      modal({ title: 'Aperçu du rappel automatique', body: h('div', {},
        h('p', { class: 'faint' }, 'Pour une nouvelle conversation, hors règles et sommaire. Les agents peuvent recevoir moins de notes.'),
        notes.map((s) => h('p', { class: 'memory-item' }, s)),
        h('b', {}, n ? `${n} caractères · environ ${Math.ceil(n / 4)} tokens` : 'Aucun rappel pour cette demande.')) });
    } catch (e) { error(e); }
  }
  const tree = h('details', { class: 'memory-tree' }, h('summary', {}, 'Modules · glisser une fiche pour la déplacer'), targets);
  const root = h('section', { class: 'memory-library' },
    h('div', { class: 'row memory-meta' }, h('h2', {}, 'Mémoire'), h('div', { class: 'spacer' }),
      btn('Reprendre le projet', resume, 'memory-resume'), btn('Contexte', usage, 'memory-usage'),
      h('button', { class: 'btn primary memory-new', onclick: () => edit({ module: part.value, tags: tag.value ? [tag.value] : [], kind: kind.value }, save, modules) }, icon('plus'), 'Nouvelle fiche')),
    search, h('div', { class: 'memory-filters' }, part, tag, kind, status), manage,
    tree,
    h('div', { class: 'row memory-meta' }, h('span', { class: 'faint' }, 'Rappels automatiques hors règles'), budget,
      btn('Voir ce que reçoit l’IA', preview, 'memory-preview')), actions, pages, found);
  return { root, load, stop: () => { closed = true; clearTimeout(timer); } };
}
