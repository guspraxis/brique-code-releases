// « Mémoire »: the person's rules, what was done, the notes, and a search in all of it.
import { h, icon, clear, toast, whileShown } from './ui.js';
import { state } from './store.js';
import { openInFiles } from './files.js';
import { askAgent } from './agents.js';

const SHAPE = '« # Titre », une phrase qui dit à quoi sert la partie, « Fichiers : … », puis si besoin « ## Choix », « ## Pièges » et « ## À savoir », en lignes courtes, 25 lignes au plus';
export const noteAsk = (name, files) => `Lis la partie « ${name} » du projet (${files.slice(0, 12).join(', ')}) et écris sa fiche dans memoire-ia, un fichier .md au nom court : ${SHAPE}. N’écris que ce que tu as vérifié dans le code. Ne change rien d’autre.`;
const tidyAsk = (wrong) => `Corrige ces fiches de memoire-ia en vérifiant dans le code. Ne change rien d’autre.\n${wrong.map((n) => `- ${n.name}.md : ${n.soucis.join(', ')}`).join('\n')}\nForme d’une fiche : ${SHAPE}. Deux fiches sur le même sujet deviennent une seule, sans rien perdre d’utile.`;
const FROM = { fait: 'Déjà fait', archive: 'Ancienne note' };
const when = (at) => new Date(at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

// Said to an AI and sounding like a rule: one click keeps it for all of them.
export function initIdeas() {
  window.brique.memoire.onIdea(({ projectId, text }) => {
    if (projectId !== state.project?.id) return;
    const keep = () => window.brique.memoire.rule(projectId, text)
      .then(() => { box.closest('.toast')?.remove(); toast('Règle gardée pour toutes tes IA.', 'ok'); }).catch((err) => toast(err.message, 'error'));
    const box = h('div', { class: 'fresh-toast idea-toast' }, h('span', {}, `En faire une règle pour toutes tes IA ? « ${text} »`), h('button', { class: 'btn small', onclick: keep }, 'Garder'));
    toast(box, 'info', 12000);
  });
}

export function renderMemory(root) {
  const pid = state.project.id;
  let last = '';
  const rules = h('div', { class: 'memory-rules' });
  const ideas = h('div', { class: 'memory-ideas' });
  const found = h('div', { class: 'memory-found' });
  const done = h('div');
  const notes = h('div');
  const tidy = h('div');
  const add = h('input', { class: 'input memory-add', maxlength: '300', placeholder: 'Exemple : toujours des boutons verts, jamais de tableau' });
  const search = h('input', { class: 'input memory-search', placeholder: 'Chercher dans la mémoire' });

  function show(page) {
    const now = JSON.stringify(page);
    if (now === last) return;
    last = now;
    rules.replaceChildren(...(page.regles.length ? page.regles.map((r) => h('div', { class: 'row memory-rule' }, h('span', { class: 'memory-text' }, r),
      h('button', { class: 'icon-btn', title: 'Enlever cette règle', onclick: () => change(window.brique.memoire.forget(pid, r)) }, '×')))
      : [h('p', { class: 'faint' }, 'Aucune règle. Écris ce que tes IA doivent toujours faire, ou jamais.')]));
    ideas.replaceChildren(...(page.idees.length ? [h('p', { class: 'faint' }, 'Tu l’as dit à une IA. En faire une règle ?'),
      ...page.idees.map((text) => h('div', { class: 'row memory-idea' }, h('span', { class: 'memory-text' }, text),
        h('button', { class: 'btn small', onclick: () => change(window.brique.memoire.rule(pid, text)) }, 'Garder'),
        h('button', { class: 'icon-btn', title: 'Ne plus proposer', onclick: () => change(window.brique.memoire.ignore(pid, text)) }, '×')))] : []));
    done.replaceChildren(...(page.faites.length ? page.faites.map((e) => h('div', { class: 'memory-item' },
      h('small', { class: 'faint' }, `${when(e.at)} · ${e.agent}`), h('div', {}, e.request), e.fait ? h('p', { class: 'faint' }, e.fait) : null,
      e.fichiers.length ? h('small', { class: 'faint' }, e.fichiers.join(', ')) : null))
      : [h('p', { class: 'faint' }, 'Rien encore. Brique note ici chaque demande terminée, tout seul.')]));
    const wrong = page.fiches.filter((n) => n.soucis.length);
    tidy.replaceChildren(...(wrong.length ? [h('div', { class: 'row steps-vague' }, h('span', {}, wrong.length > 1 ? `${wrong.length} fiches sont à revoir.` : 'Une fiche est à revoir.'),
      h('button', { class: 'btn small memory-tidy', onclick: () => askAgent(tidyAsk(wrong)) }, wrong.length > 1 ? 'Les faire corriger' : 'La faire corriger'))] : []));
    notes.replaceChildren(...(page.fiches.length ? page.fiches.map((n) => h('button', { class: 'memory-note', onclick: () => openInFiles(`memoire-ia/${n.name}.md`) }, h('b', {}, n.title), n.said ? h('span', { class: 'faint' }, n.said) : null,
      n.fichiers.length ? h('small', { class: 'faint' }, n.fichiers.join(', ')) : null, n.soucis.length ? h('small', { class: 'memory-wrong' }, `À revoir : ${n.soucis.join(', ')}`) : null))
      : [h('p', { class: 'faint' }, 'Aucune fiche. Les IA en écrivent une par partie du projet.')]));
  }
  const change = (promise) => promise.then((page) => { show(page); return true; }).catch((err) => { toast(err.message, 'error'); return false; });
  const read = () => window.brique.memoire.read(pid).then(show).catch((err) => toast(err.message, 'error'));
  async function addRule() {
    const text = add.value.trim();
    if (text && await change(window.brique.memoire.rule(pid, text))) add.value = '';
  }

  let timer = null;
  let turn = 0;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const mine = ++turn;
      const words = search.value.trim();
      const hits = words ? await window.brique.memoire.search(pid, words).catch(() => []) : [];
      if (mine !== turn) return;
      found.replaceChildren(...hits.map((x) => h('div', { class: 'memory-item' }, h('small', { class: 'faint' }, FROM[x.from] || x.from), h('div', {}, x.text))),
        ...(words && !hits.length ? [h('p', { class: 'faint' }, 'Rien trouvé.')] : []));
    }, 200);
  });
  add.addEventListener('keydown', (e) => { if (e.key === 'Enter') addRule(); });

  const part = (title, text, ...body) => [h('div', { class: 'view-head memory-head' }, h('div', {}, h('h2', {}, title), h('p', {}, text))), ...body];
  clear(root).append(h('div', { class: 'content' }, h('div', { class: 'wrap memory', style: { maxWidth: '980px' } },
    search, found,
    ...part('Tes règles', 'Données à toutes tes IA, dans ce projet. Pour tous tes projets : page « Skills ».', rules, h('div', { class: 'row' }, add, h('button', { class: 'btn primary memory-save', onclick: addRule }, icon('plus'), 'Ajouter')), ideas),
    ...part('Fiches', 'Ce que les IA savent de chaque partie. Clique pour lire ou corriger.', tidy, notes),
    ...part('Déjà fait', 'Noté par Brique. Une IA retrouve ici ce qu’une autre a fait.', done))));
  read();
  const stop = whileShown(search, read, 4000);
  return () => { clearTimeout(timer); turn += 1; stop(); };
}
