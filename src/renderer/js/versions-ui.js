// « Versions du code » in Historique (main: versions.js): every version of the project's files, the published ones
// numbered, see what one changed, go back to one, and « Corriger la version en ligne ».
import { h, icon, toast, modal, timeAgo } from './ui.js';
import { state, onGameLeft, projectSessions } from './store.js';
import { diffView } from './diff.js';

const SHOWN = 12;

// The AI in front, else the first one of the project.
function reader() {
  const open = projectSessions().filter((s) => s.status !== 'exited');
  return (open.find((s) => s.id === state.focusedId) || open[0])?.id;
}

function when(at) {
  const d = new Date(at);
  const today = new Date().toDateString() === d.toDateString();
  return today ? `${timeAgo(at)}` : d.toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function versionsBox() {
  const api = window.brique.versions;
  const box = h('div', { class: 'form-card versions-box', style: { marginBottom: '14px' } });
  if (!api) return box;
  let all = [];
  let mode = { mode: 'normal' };
  let more = false;
  let error = null;
  // The box belongs to the game it was drawn for: a confirm window left open acts on that game, never on the one
  // opened after (and it closes when another game opens).
  const pid = state.project?.id;
  const projectId = () => pid;
  const closeOnLeave = (m) => { const leave = onGameLeft(pid, () => m.close()); return leave; };

  async function load() {
    try {
      const res = await api.list(projectId());
      all = res.versions || [];
      mode = res.state || { mode: 'normal' };
      error = null;
    } catch (err) { error = err.message; }
    draw();
  }

  function draw() {
    const head = h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap' } },
      h('b', {}, 'Versions du code'), h('span', { class: 'spacer' }),
      h('button', { class: 'btn subtle small versions-publish', title: 'À cliquer quand tu mets cette version en ligne : tu pourras la corriger plus tard sans tes nouveautés', onclick: publish }, icon('rocket'), 'Marquer comme publiée'),
      h('button', { class: 'btn subtle small versions-save', onclick: saveNow }, icon('check'), 'Sauvegarder une version'));
    const intro = h('p', { class: 'faint', style: { margin: 0 } },
      'Brique garde une version de tes fichiers après chaque tâche d’une IA, et toutes les 15 min quand tu modifies toi-même. Revenir en arrière ne supprime rien.');
    const banner = mode.mode === 'correctif'
      ? h('div', { class: 'versions-fix', style: { borderLeft: '3px solid var(--yellow)', background: 'var(--panel-2)', borderRadius: '8px', padding: '10px 12px', display: 'grid', gap: '8px' } },
        h('b', {}, `Tu corriges la version publiée ${mode.n}`),
        h('span', {}, 'Les fichiers sont revenus à cette version (les nouveautés sont mises de côté, rien n’est perdu). Corrige le bug (toi ou ton IA), mets en ligne, puis termine : les nouveautés reviennent avec la correction.'),
        h('div', {}, h('button', { class: 'btn primary small versions-finish', onclick: finishFix }, icon('check'), 'Terminer le correctif')))
      : null;
    if (error) { box.replaceChildren(head, h('p', { style: { margin: 0, color: 'var(--yellow)' } }, error)); return; }
    const list = (more ? all : all.slice(0, SHOWN)).map((v) => h('div', { class: 'row version-row', style: { gap: '10px', alignItems: 'center', padding: '6px 0', borderTop: '1px solid var(--border)' } },
      h('span', { class: 'faint', style: { width: '120px', flexShrink: 0, fontSize: '12px' } }, when(v.at)),
      h('span', { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: v.message }, v.message),
      v.published ? h('span', { class: 'badge ok' }, `Publiée ${v.publishedAll.join(', ')}`) : null,
      v.memory ? h('span', { class: 'badge' }, 'Mémoire') : null,
      v.current ? h('span', { class: 'badge' }, 'actuelle') : null,
      v.files ? h('span', { class: 'faint', style: { fontSize: '12px' }, title: `${v.plus} lignes ajoutées, ${v.minus} enlevées` }, `${v.files} fichier${v.files > 1 ? 's' : ''}`) : null,
      h('button', { class: 'btn subtle small version-see', onclick: () => see(v) }, 'Voir'),
      (!v.current || v.memory) && mode.mode !== 'correctif' ? h('button', { class: 'btn subtle small version-restore', onclick: () => restore(v) }, v.current ? 'Restaurer' : 'Revenir ici') : null,
      v.published && mode.mode !== 'correctif' ? h('button', { class: 'btn small version-fix', onclick: () => startFix(v) }, 'Corriger cette version') : null));
    box.replaceChildren(head, intro, ...(banner ? [banner] : []),
      ...(all.length ? list : [h('p', { class: 'faint', style: { margin: 0 } }, 'Pas encore de version : la première arrive après la prochaine tâche d’une IA.')]),
      all.length > SHOWN ? h('button', { class: 'btn subtle small', onclick: () => { more = !more; draw(); } }, more ? 'Moins' : `Voir les ${all.length} versions`) : '');
  }

  async function publish() {
    try {
      const done = await api.publish(projectId());
      toast(`${done.label} : c’est noté.`, 'ok');
      load();
    } catch (err) { toast(err.message, 'error', 10000); }
  }

  async function saveNow() {
    const input = h('input', { class: 'input', placeholder: 'Nom de la version (ex. Boutique finie)', maxlength: 120 });
    let leave = () => {};
    const m = modal({
      title: 'Sauvegarder une version',
      onClose: () => leave(),
      body: [h('p', { style: { margin: 0 } }, 'Sauvegarde le code, le plan, les règles du projet et les fiches, même si seule la mémoire a changé.'), input],
      footer: [h('div', { class: 'spacer' }), h('button', { class: 'btn primary', onclick: async () => {
        try {
          const v = await api.save(projectId(), input.value);
          toast(v ? `Version « ${v.message} » sauvegardée.` : 'Rien n’a changé depuis la dernière version.', 'ok');
          m.close();
          load();
        } catch (err) { toast(err.message, 'error', 10000); }
      } }, 'Sauvegarder')],
    });
    leave = closeOnLeave(m);
    setTimeout(() => input.focus(), 50);
  }

  async function see(v) {
    try {
      const { patch } = await api.changes(projectId(), v.hash);
      modal({
        title: `Ce que « ${v.message} » a changé`, wide: true,
        body: h('div', { class: 'version-patch' }, diffView(patch, { to: reader })),
      });
    } catch (err) { toast(err.message, 'error'); }
  }

  function confirm(title, lines, go, label) {
    let leave = () => {};
    const m = modal({
      title,
      onClose: () => leave(),
      body: lines.map((t) => h('p', { style: { margin: '0 0 6px' } }, t)),
      footer: [h('div', { class: 'spacer' }), h('button', { class: 'btn primary versions-confirm', onclick: async () => { m.close(); await go(); } }, label)],
    });
    leave = closeOnLeave(m);
  }

  function restore(v) {
    const scope = h('select', { class: 'input version-scope', 'aria-label': 'Éléments à restaurer' },
      h('option', { value: 'code' }, 'Code seul'),
      v.memory ? [h('option', { value: 'both' }, 'Code et mémoire'), h('option', { value: 'memory' }, 'Mémoire seule')] : []);
    scope.value = v.memory ? 'both' : 'code';
    confirm(`Revenir à « ${v.message} » ?`, [
      scope, v.memory ? 'La mémoire comprend les fiches, les règles du projet, le plan et le profil de rappel.' : 'Cette ancienne version ne contient que le code.',
      'Brique sauvegarde d’abord les changements en cours. Les tâches passées, les clés et les fichiers ignorés restent en place.',
    ], async () => {
      try {
        const done = await api.restore(projectId(), v.hash, v.message, scope.value);
        toast(done.message, 'ok', 8000);
        load();
      } catch (err) { toast(err.message, 'error', 12000); }
    }, 'Revenir ici');
  }

  function startFix(v) {
    confirm(`Corriger la version publiée ${v.published} ?`, [
      `Les fichiers reviennent à la version publiée ${v.published}, celle qui est en ligne. Tes nouveautés sont mises de côté (rien n’est perdu).`,
      'Corrige le bug (ou demande-le à ton IA), mets en ligne, puis clique « Terminer le correctif » : les nouveautés reviennent avec la correction.',
    ], async () => {
      try {
        await api.startFix(projectId(), v.published);
        toast(`Tu corriges la version publiée ${v.published}. Mets en ligne quand c’est corrigé, puis « Terminer le correctif ».`, 'ok', 10000);
        load();
      } catch (err) { toast(err.message, 'error', 12000); }
    }, 'Corriger cette version');
  }

  async function finishFix() {
    try {
      const done = await api.finishFix(projectId());
      if (done.empty) toast('Correctif terminé (rien n’avait changé). Tes nouveautés sont revenues.', 'ok', 8000);
      else if (done.merged) toast('Correctif terminé : tes nouveautés sont revenues, avec la correction.', 'ok', 9000);
      else toast(done.toldAgent ? 'Tes nouveautés sont revenues. La correction touchait les mêmes lignes : ton IA la reporte à la main.' : 'Tes nouveautés sont revenues. La correction touchait les mêmes lignes : lance un agent pour la reporter.', 'ok', 12000);
      load();
    } catch (err) { toast(err.message, 'error', 12000); }
  }

  load();
  const off = api.onChanged((info) => { if (info.projectId === projectId()) load(); });
  box.dispose = () => off?.();
  return box;
}
