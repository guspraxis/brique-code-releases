// « Plan »: the description every agent reads first, and the steps (plan.md), done one by one or by Autopilot.
import { h, icon, clear, toast, whileShown } from './ui.js';
import { state, update } from './store.js';
import { askAgent } from './agents.js';
import { planList, planAsk } from './plan-list.js';
import { pilotStrip, launchDialog, isOver } from './pilot.js';

export function renderGame(root) {
  const projectId = state.project.id;
  const saved = h('span', { class: 'faint' });
  const about = h('textarea', { class: 'textarea', rows: 3, placeholder: 'Ce que fait le projet, pour qui, et ce qu’il faut éviter.', value: state.project.description || '' });
  const short = h('span', { class: 'faint' });
  const excerpt = () => { short.textContent = about.value.trim().split('\n')[0] || 'Ce que chaque IA lit en premier.'; };
  excerpt();
  let timer = null;
  let dirty = false;
  about.addEventListener('input', () => {
    dirty = true;
    saved.textContent = 'Modifié…';
    excerpt();
    clearTimeout(timer);
    timer = setTimeout(save, 600);
  });

  // Into this project, also when another one is being opened.
  async function save() {
    if (!dirty) return;
    dirty = false;
    try {
      const project = await window.brique.projects.update(projectId, { description: about.value });
      if (state.project?.id === projectId) state.project = { ...state.project, description: project.description };
      saved.textContent = 'Enregistré · les prochaines IA le liront';
    } catch (err) {
      dirty = true;
      toast(err.message, 'error');
    }
  }

  // The plan of this game (kept even if another game is opened before the save). The agents tick its steps in
  // plan.md too: a save merges what the person typed with what an agent changed meanwhile (src/main/plan-merge.js).
  // When both changed the same lines, the text stays in the box and the person chooses; never thrown away.
  const plan = h('textarea', { class: 'textarea plan-editor', placeholder: 'Chargement…', disabled: true });
  const planSaved = h('span', { class: 'faint plan-saved' });
  const planBar = h('div', { class: 'plan-bar', hidden: true });
  let planTimer = null;
  let planRead = null; // plan.md as the text in the box was read or written: what a save merges from
  let planDirty = false;
  let planConflict = false;
  // One read or save of the plan at a time.
  let planChain = Promise.resolve();
  const inOrder = (fn) => {
    planChain = planChain.then(fn).catch((err) => toast(err.message, 'error'));
    return planChain;
  };
  // Text not saved because of an agent's change (tab left, Brique closed): offered back on the next visit.
  const draftKey = `plan-draft:${projectId}`;
  const draft = {
    read() { try { return JSON.parse(localStorage.getItem(draftKey) || 'null'); } catch { return null; } },
    write(text, base) { try { localStorage.setItem(draftKey, JSON.stringify({ text, base, at: Date.now() })); } catch { /* no storage here */ } },
    clear() { try { localStorage.removeItem(draftKey); } catch { /* no storage here */ } },
  };

  // New text in the box, the caret where it was (a tick keeps the length of its line).
  function showPlan(text) {
    if (plan.value === text) return;
    const focused = document.activeElement === plan;
    const { selectionStart, selectionEnd, scrollTop } = plan;
    plan.value = text;
    if (focused) plan.setSelectionRange(Math.min(selectionStart, text.length), Math.min(selectionEnd, text.length));
    plan.scrollTop = scrollTop;
  }

  function bar(text, ...buttons) {
    planBar.hidden = false;
    planBar.replaceChildren(h('span', {}, text), h('div', { class: 'row' }, buttons));
  }
  function settled() {
    planConflict = false;
    planBar.hidden = true;
    planBar.replaceChildren();
    draft.clear();
  }

  window.brique.projects.getPlan(projectId).then((t) => {
    planRead = t;
    plan.value = t;
    plan.placeholder = 'Les étapes du projet.';
    plan.disabled = false;
    offerDraft();
    if (!planBar.hidden) showText(true);
  }).catch((err) => { plan.placeholder = `Le plan n’a pas pu être lu : ${err.message}`; });

  function savePlan() {
    clearTimeout(planTimer);
    planTimer = null;
    return inOrder(saveNow);
  }
  async function saveNow() {
    if (!planDirty || planRead === null || planConflict) return;
    planDirty = false;
    const text = plan.value;
    const base = planRead;
    let res;
    try { res = await window.brique.projects.savePlan(projectId, text, base); } catch (err) { planDirty = true; throw err; }
    if (res.conflict !== undefined) {
      planDirty = true;
      conflict(text, base);
      return;
    }
    // Typed during the save: that text comes from `text`, so the next save merges the agent's lines from there.
    if (plan.value === text) { showPlan(res.text); planRead = res.text; } else planRead = text;
    draft.clear();
    steps.read();
    if (!planDirty) planSaved.textContent = 'Enregistré';
  }

  // Both changed the same lines: the person's text stays in the box (and aside, in case the tab is left). Their
  // answer counts for those lines only: every other change, theirs or the agent's, is kept.
  function conflict(text, base) {
    planConflict = true;
    draft.write(text, base);
    planSaved.textContent = 'Pas encore enregistré';
    bar('Une IA a changé les mêmes lignes du plan pendant que tu écrivais. Ton texte est toujours là. Pour ces lignes, lequel garder ?',
      h('button', { class: 'btn small primary', onclick: () => choose('mine') }, 'Garder mon texte'),
      h('button', { class: 'btn small', onclick: () => choose('theirs') }, 'Prendre la version de l’IA'));
  }
  function choose(prefer) {
    return inOrder(async () => {
      const text = plan.value;
      const res = await window.brique.projects.savePlan(projectId, text, planRead, prefer);
      if (typeof res.text !== 'string') throw new Error('Le plan n’a pas pu être enregistré : réessaie.');
      settled();
      planDirty = plan.value !== text;
      if (planDirty) planRead = text; else { showPlan(res.text); planRead = res.text; }
      planSaved.textContent = planDirty ? 'Modifié…' : 'Enregistré';
      if (planDirty) savePlan();
    });
  }

  // Text left by an earlier visit (an agent had changed the same lines): put back on request, merged like a save.
  function offerDraft() {
    const d = draft.read();
    if (!d || typeof d.text !== 'string') return;
    if (d.text === plan.value) { draft.clear(); return; }
    bar('Ton dernier changement du plan n’a pas été enregistré : une IA avait changé les mêmes lignes.',
      h('button', {
        class: 'btn small primary',
        // Kept aside until it is saved (a conflict again writes it again).
        onclick: () => {
          planBar.hidden = true;
          planBar.replaceChildren();
          showPlan(d.text);
          if (typeof d.base === 'string') planRead = d.base;
          planDirty = true;
          savePlan();
        },
      }, 'Remettre mon texte'),
      h('button', { class: 'btn small subtle', onclick: settled }, 'Laisser tomber'));
  }

  // An agent ticked a step while the person only reads: the box follows the plan (never over typed text). A failed
  // read (tablet offline) is tried again at the next round, without a message every 4 s.
  const idle = () => !planDirty && !planTimer && !planConflict && planRead !== null && planBar.hidden;
  function refreshPlan() {
    if (!idle()) return;
    inOrder(async () => {
      if (!idle()) return;
      const now = await window.brique.projects.getPlan(projectId).catch(() => null);
      if (now === null || !idle() || now === planRead) return;
      showPlan(now);
      planRead = now;
    });
  }
  const stopPoll = whileShown(plan, refreshPlan, 4000);
  plan.addEventListener('focus', refreshPlan);

  plan.addEventListener('input', () => {
    if (planConflict) {
      draft.write(plan.value, planRead);
      return;
    }
    planDirty = true;
    planSaved.textContent = 'Modifié…';
    clearTimeout(planTimer);
    planTimer = setTimeout(savePlan, 700);
  });

  const count = h('p', { class: 'plan-count' });
  const progress = h('i');
  let free = [];
  let board = { list: [] };
  const make = h('button', { class: 'btn small', onclick: () => askAgent(planAsk()) }, icon('chat'), 'Faire le plan par l’IA');
  const launch = window.brique.web ? null : h('button', { class: 'btn small primary pilot-launch', title: 'Des IA font les étapes libres dans l’ordre, et les cochent', onclick: () => launchDialog(projectId, free) }, icon('rocket'), 'Lancer avec Autopilot');
  const strip = h('div');
  const buttons = () => {
    make.classList.toggle('primary', !free.length && !planned);
    if (launch) launch.hidden = !free.length || !isOver(board.mission);
  };
  let planned = 0;
  const steps = planList(projectId, { onSteps: (all) => {
    const done = all.filter((s) => s.state === 'faite').length;
    planned = all.length;
    free = all.filter((s) => s.state === 'libre');
    count.textContent = all.length ? `${done} sur ${all.length} ${done > 1 ? 'faites' : 'faite'}` : 'Les étapes, dans l’ordre.';
    progress.style.width = `${all.length ? (100 * done) / all.length : 0}%`;
    buttons();
  } });
  function show(b) {
    board = b;
    strip.replaceChildren(pilotStrip(projectId, b) || '');
    steps.board(b);
    buttons();
  }
  let told = false; // a change that came before the first list is newer than it
  window.brique.taches.list(projectId).then((b) => { if (!told) show(b); }, (err) => toast(err.message, 'error'));
  const offBoard = window.brique.taches.onChanged((b) => { if (b.projectId === projectId) { told = true; show(b); } });
  // The text itself, for who prefers to write it all at once.
  const text = h('div', { class: 'plan-text', hidden: true }, plan);
  const toText = h('button', { class: 'btn small subtle plan-as-text', onclick: () => showText(text.hidden) }, 'Modifier le texte');
  function showText(on) {
    text.hidden = !on;
    steps.el.hidden = on;
    toText.textContent = on ? 'Revenir aux étapes' : 'Modifier le texte';
    if (on) refreshPlan(); else savePlan().then(() => steps.read());
  }

  const description = h('details', { class: 'plan-about', open: !about.value.trim() },
    h('summary', {}, h('b', {}, 'Description'), short, h('span', { class: 'spacer' }), saved), about);
  clear(root).append(h('div', { class: 'content plan-page' }, h('div', { class: 'wrap wide' },
    description,
    h('div', { class: 'view-head' }, h('div', {}, h('h1', {}, 'Plan'), count),
      h('div', { class: 'row' }, planSaved, toText, make, launch)),
    h('div', { class: 'plan-progress' }, progress),
    strip,
    planBar,
    steps.el,
    text)));
  // Leaving the tab: what was typed is saved now (into this game, even if another one is being opened). A conflict
  // found then keeps the text aside for the next visit (conflict → draft).
  return () => { clearTimeout(timer); stopPoll(); offBoard?.(); steps.stop(); save(); savePlan(); update({}); };
}
