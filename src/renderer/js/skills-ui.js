// « Skills »: what every AI knows how to do, and the person's rules for all their projects (main: competences.js).
import { h, icon, clear, toast, modal } from './ui.js';

const api = window.brique.skills;
// Known repositories, to start from.
const REPOS = [
  ['Anthropic', 'https://github.com/anthropics/skills', 'Word, Excel, PDF, design'],
  ['Vercel', 'https://github.com/vercel-labs/agent-skills', 'Sites et applis React'],
  ['Matt Pocock', 'https://github.com/mattpocock/skills', 'Bien coder, étape par étape'],
  ['Superpowers', 'https://github.com/obra/superpowers', 'Une méthode très complète, plutôt lourde'],
];
// One click each: { id of the skill once added, name, what for, its address }.
const IDEAS = [
  { id: 'docx', name: 'Word', description: 'Lire, écrire et corriger des documents Word.', url: 'https://github.com/anthropics/skills/tree/main/skills/docx' },
  { id: 'xlsx', name: 'Excel', description: 'Lire des tableaux, en créer avec leurs formules.', url: 'https://github.com/anthropics/skills/tree/main/skills/xlsx' },
  { id: 'pdf', name: 'PDF', description: 'Lire, remplir, découper et créer des PDF.', url: 'https://github.com/anthropics/skills/tree/main/skills/pdf' },
  { id: 'pptx', name: 'PowerPoint', description: 'Créer et modifier des présentations.', url: 'https://github.com/anthropics/skills/tree/main/skills/pptx' },
  { id: 'vercel-react-best-practices', name: 'React rapide', description: 'Les bonnes pratiques de Vercel pour un site React ou Next.js.', url: 'https://github.com/vercel-labs/agent-skills/tree/main/skills/react-best-practices' },
  { id: 'vercel-react-native-skills', name: 'Appli de téléphone', description: 'Les bonnes pratiques de Vercel pour React Native et Expo.', url: 'https://github.com/vercel-labs/agent-skills/tree/main/skills/react-native-skills' },
  { id: 'tdd', name: 'Tests d’abord', description: 'Écrire le test avant le code, par Matt Pocock.', url: 'https://github.com/mattpocock/skills/tree/main/skills/engineering/tdd' },
];
const LATER = 'Les IA déjà ouvertes le verront après « Relancer ».';

export function renderSkills(root) {
  const mine = h('div', { class: 'accounts skills-mine' });
  const given = h('div', { class: 'accounts skills-given' });
  const others = h('div', { class: 'accounts skills-others' });
  const othersHead = h('div', { class: 'view-head', style: { marginTop: '28px' } }, h('div', {}, h('h2', {}, 'Une seule IA les a'), h('p', {}, 'Déjà sur ton PC. Partage-les pour que toutes tes IA s’en servent.')));
  const ideas = h('div', { class: 'accounts skills-ideas' });
  const seen = h('div', { class: 'skills-seen' });
  const verify = h('button', { class: 'btn skill-verify', onclick: seeAll }, icon('check'), 'Vérifier sur mes IA');
  const rules = h('div', { class: 'memory-rules' });
  const add = h('input', { class: 'input memory-add', maxlength: '300', placeholder: 'Exemple : réponds court, jamais de tableau' });

  function draw(page) {
    mine.replaceChildren(...(page.skills.length ? page.skills.map((s) => row(s, h('button', { class: 'btn small', onclick: () => edit(s.id) }, 'Ouvrir'), h('button', { class: 'icon-btn', title: 'Enlever', onclick: () => remove(s) }, icon('trash'))))
      : [h('p', { class: 'muted' }, 'Aucun skill à toi pour l’instant.')]));
    given.replaceChildren(...page.brique.map((s) => row(s, h('button', { class: 'btn small', onclick: () => modal({ title: s.name, body: h('pre', { class: 'skill-read' }, s.text) }) }, 'Lire'))));
    const has = new Set(page.skills.map((s) => s.id));
    ideas.replaceChildren(...IDEAS.filter((s) => !has.has(s.id)).map((s) => row(s, h('button', { class: 'btn small', onclick: (e) => addIdea(s, e.currentTarget) }, 'Ajouter'))));
    others.replaceChildren(...page.ailleurs.map((s) => row({ ...s, name: `${s.name} (${s.from})` }, h('button', { class: 'btn small', onclick: () => run(api.share(s.id), `« ${s.name} » est pour toutes tes IA. ${LATER}`) }, 'Partager'))));
    others.hidden = othersHead.hidden = !page.ailleurs.length;
    rules.replaceChildren(...(page.regles.length ? page.regles.map((r) => h('div', { class: 'row memory-rule' }, h('span', { class: 'memory-text' }, r), h('button', { class: 'icon-btn', title: 'Enlever cette règle', onclick: () => run(api.unrule(r)) }, '×')))
      : [h('p', { class: 'faint' }, 'Aucune règle.')]));
  }
  const row = (s, ...acts) => h('div', { class: 'account', 'data-id': s.id }, h('div', { class: 'meta' }, h('b', {}, s.name), h('span', { class: 'skill-about', title: s.description }, s.description)), h('div', { class: 'spacer' }), ...acts);
  const run = (promise, said = null) => promise.then((page) => { draw(page); if (said) toast(said, 'ok', 6000); return page; }, (err) => { toast(err.message, 'error', 8000); return null; });

  async function addIdea(s, button) {
    button.disabled = true;
    button.textContent = 'Ajoute…';
    try {
      const [found] = await api.look(s.url);
      await run(api.take(s.url, [found.at]), `« ${s.name} » est pour toutes tes IA. ${LATER}`);
    } catch (err) { toast(err.message, 'error', 8000); } finally { button.disabled = false; button.textContent = 'Ajouter'; }
  }

  // Asked to each program itself: does it see them all?
  async function seeAll() {
    verify.disabled = true;
    seen.replaceChildren(h('p', { class: 'faint' }, 'Demande à chaque IA ce qu’elle voit…'));
    try {
      const all = await api.vus();
      seen.replaceChildren(...(all.length ? all.map((a) => h('div', { class: 'skill-seen', 'data-id': a.id }, h('span', { class: `dot ${a.manque.length ? 'red' : a.erreur || a.fichiers ? '' : 'green'}` }), h('b', {}, a.name), h('span', {},
        a.erreur ? `N’a pas répondu (${a.erreur}).` : a.manque.length ? `Ne voit pas : ${a.manque.join(', ')}.` : a.fichiers ? `Les ${a.vus.length} skills sont dans son dossier (elle n’a pas de commande pour le confirmer).` : `Voit les ${a.vus.length} skills.`))) : [h('p', { class: 'faint' }, 'Aucune IA installée.')]));
    } catch (err) { seen.replaceChildren(); toast(err.message, 'error'); } finally { verify.disabled = false; }
  }

  function remove(s) {
    const m = modal({
      title: `Enlever « ${s.name} » ?`,
      body: h('p', { style: { margin: 0 } }, 'Tes IA ne s’en serviront plus. Il va dans la corbeille de Windows.'),
      footer: [h('div', { class: 'spacer' }), h('button', { class: 'btn subtle', onclick: () => m.close() }, 'Annuler'), h('button', { class: 'btn danger strong skill-off', onclick: () => { m.close(); run(api.remove(s.id)); } }, 'Enlever')],
    });
  }

  async function edit(id = null) {
    const now = id ? await api.read(id).catch((err) => { toast(err.message, 'error'); return null; }) : { name: '', description: '', text: '', files: [] };
    if (!now) return;
    const name = h('input', { class: 'input', placeholder: 'Nom, ex. : écrire une page de vente', value: now.name, disabled: Boolean(id) });
    const when = h('textarea', { class: 'input', rows: '2', placeholder: 'Quand s’en servir, ex. : quand je demande une page qui vend quelque chose' });
    const text = h('textarea', { class: 'input skill-text', rows: '12', placeholder: 'Ce que l’IA doit faire, étape par étape, avec tes mots.' });
    when.value = now.description;
    text.value = now.text;
    const m = modal({
      title: id ? now.name : 'Nouveau skill',
      body: [name, when, text, now.files.length ? h('p', { class: 'faint', style: { margin: 0 } }, `Avec lui : ${now.files.slice(0, 12).join(', ')}${now.files.length > 12 ? '…' : ''}`) : null],
      footer: [h('div', { class: 'spacer' }), h('button', { class: 'btn primary skill-save', onclick: async () => { if (await run(api.save({ id, name: name.value, description: when.value, text: text.value }), `Enregistré. ${LATER}`)) m.close(); } }, 'Enregistrer')],
    });
    setTimeout(() => (id ? text : name).focus(), 50);
  }

  function github() {
    const where = h('input', { class: 'input skill-address', value: REPOS[0][1] });
    const known = h('div', { class: 'row skill-repos' }, REPOS.map(([name, url, about]) => h('button', { class: 'btn small', title: about, onclick: () => { where.value = url; look(); } }, name)));
    const found = h('div', { class: 'skill-found' });
    const go = h('button', { class: 'btn skill-look', onclick: look }, 'Chercher');
    const take = h('button', { class: 'btn primary skill-take', disabled: true, onclick: async () => {
      const chosen = [...found.querySelectorAll('input:checked')].map((x) => x.value);
      if (await run(api.take(where.value, chosen), `${chosen.length > 1 ? `${chosen.length} skills ajoutés` : 'Skill ajouté'}. ${LATER}`)) m.close();
    } }, 'Ajouter');
    async function look() {
      go.disabled = take.disabled = true;
      found.replaceChildren(h('p', { class: 'faint' }, 'Cherche…'));
      try {
        const list = await api.look(where.value);
        found.replaceChildren(...list.map((s) => h('label', { class: 'skill-pick' },
          h('input', { type: 'checkbox', value: s.at, disabled: s.deja, onchange: () => { take.disabled = !found.querySelector('input:checked'); } }),
          h('div', {}, h('b', {}, s.name), h('span', { class: 'faint' }, s.deja ? ' · tu l’as déjà' : s.files ? ` · ${s.files} fichier${s.files > 1 ? 's' : ''} avec lui` : ''), h('div', { class: 'skill-about' }, s.description),
            h('details', {}, h('summary', {}, 'Lire'), h('pre', {}, s.text))))));
      } catch (err) { found.replaceChildren(h('p', { class: 'faint' }, err.message)); }
      go.disabled = false;
    }
    where.addEventListener('keydown', (e) => { if (e.key === 'Enter') look(); });
    const m = modal({
      title: 'Prendre sur GitHub',
      body: [known, h('div', { class: 'row' }, where, go), h('p', { class: 'faint', style: { margin: 0 } }, 'Un skill dit à tes IA quoi faire et peut contenir des programmes. Prends-les chez des gens que tu connais, et lis-les avant.'), found],
      footer: [h('div', { class: 'spacer' }), take],
    });
    look();
  }

  const addRule = async () => { if (add.value.trim() && await run(api.rule(add.value))) add.value = ''; };
  add.addEventListener('keydown', (e) => { if (e.key === 'Enter') addRule(); });
  clear(root).append(h('div', { class: 'page' }, h('div', { class: 'wrap', style: { maxWidth: '820px' } },
    h('div', { class: 'view-head' }, h('div', {}, h('h1', {}, 'Skills'), h('p', {}, 'Des façons de faire, écrites une fois. Toutes tes IA les ont, dans tous tes projets, et s’en servent quand il faut.'))),
    h('div', { class: 'row skill-new' }, h('button', { class: 'btn primary skill-write', onclick: () => edit() }, icon('plus'), 'Écrire un skill'), h('button', { class: 'btn skill-github', onclick: github }, icon('download'), 'Prendre sur GitHub'),
      h('button', { class: 'btn skill-folder', onclick: () => run(api.folder()).then((p) => p?.done?.length && toast(`Ajouté. ${LATER}`, 'ok', 6000)) }, icon('folder'), 'Depuis un dossier'), verify), seen,
    h('div', { class: 'view-head' }, h('div', {}, h('h2', {}, 'À toi'))), mine, othersHead, others,
    h('div', { class: 'view-head', style: { marginTop: '28px' } }, h('div', {}, h('h2', {}, 'De base'), h('p', {}, 'Tes IA les lisent toutes seules, seulement quand il faut. Rien à faire.'))), given,
    h('div', { class: 'view-head', style: { marginTop: '28px' } }, h('div', {}, h('h2', {}, 'À ajouter'), h('p', {}, 'Des skills connus, pris sur GitHub chez ceux qui les font. Un clic, et toutes tes IA les ont.'))), ideas,
    h('div', { class: 'view-head', style: { marginTop: '28px' } }, h('div', {}, h('h2', {}, 'Tes règles partout'), h('p', {}, 'Suivies par toutes tes IA, dans tous tes projets. Celles d’un seul projet sont dans sa « Mémoire ».'))),
    rules, h('div', { class: 'row' }, add, h('button', { class: 'btn memory-save', onclick: addRule }, icon('plus'), 'Ajouter')))));
  api.page().then(draw, (err) => toast(err.message, 'error'));
}
