// « Ça marche pas ? »: one button that checks and repairs what it can (main diagnostic.js).
import { h, icon, toast } from './ui.js';
import { state } from './store.js';

const COLORS = { ok: 'green', warn: 'yellow', bad: 'red' };

export function diagnosticBox({ compact = false } = {}) {
  const result = h('div', { class: 'diagnostic-result', style: { display: 'grid', gap: '6px' } });
  const button = h('button', { class: 'btn small primary diagnostic-run', onclick: runIt }, icon('refresh'), 'Vérifier et réparer');
  async function runIt() {
    button.disabled = true;
    result.replaceChildren(h('span', { class: 'faint' }, 'Brique vérifie tout (jusqu’à 20 secondes)…'));
    try {
      const r = await window.brique.journal.diagnostic(state.project?.id || null);
      result.replaceChildren(
        h('b', { class: 'diagnostic-summary' }, r.summary),
        ...r.repaired.map((t) => h('div', { class: 'row', style: { gap: '8px' } }, icon('check'), h('span', {}, t))),
        ...r.checks.map((c) => h('div', { class: `row diagnostic-line diagnostic-${c.state}`, style: { gap: '8px', alignItems: 'flex-start' } },
          h('span', { class: `dot ${COLORS[c.state] || ''}`, style: { marginTop: '6px' } }),
          h('span', {}, h('b', {}, `${c.label} : `), c.detail))));
    } catch (err) {
      result.replaceChildren(h('span', {}, `La vérification a échoué : ${err.message}`));
      toast(err.message, 'error');
    } finally { button.disabled = false; }
  }
  return h('div', { class: 'form-card diagnostic', style: compact ? {} : { marginTop: '18px' } },
    h('b', {}, 'Ça marche pas ?'),
    h('p', { class: 'faint', style: { margin: 0 } }, 'Brique vérifie tes agents IA, internet, la place sur le disque et le dossier du projet. Il répare ce qu’il peut tout seul et te dit le reste.'),
    h('div', {}, button),
    result);
}
