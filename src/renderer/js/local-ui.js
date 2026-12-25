// « IA sur ton PC » in « Connexions » (main: locale.js).
import { h, icon, toast } from './ui.js';

export function localBox({ installed, onChange }) {
  const api = window.brique.locale;
  const box = h('div', { class: 'form-card local-box', style: { marginTop: '18px' } });

  const act = (label, name, job, main = false) => {
    const b = h('button', { class: `btn small${main ? ' primary' : ' subtle'}`, onclick: async () => {
      b.disabled = true;
      try { await job(); } catch (err) { toast(err.message, 'error', 10000); }
      draw();
      onChange();
    } }, icon(name), label);
    return b;
  };
  const progress = ({ model, percent }) => h('div', { class: 'usage local-progress' }, h('span', {}, `Téléchargement de ${model}`), h('div', { class: 'usage-bar' }, h('i', { style: { width: `${percent}%` } })), h('span', {}, `${percent} %`));

  async function draw() {
    let info;
    try { info = await api.info(); } catch (err) { box.replaceChildren(h('b', {}, 'IA sur ton PC'), h('span', { class: 'muted' }, err.message)); return; }
    const { servers, chosen, advised, pulling } = info;
    const rows = [];
    if (chosen) {
      const off = !servers.some((s) => s.id === chosen.server);
      rows.push(h('div', { class: 'row' }, h('span', {}, 'OpenCode travaille avec ', h('b', {}, chosen.model), off ? '. Ouvre son programme avant de le lancer.' : '.'), h('span', { class: 'spacer' }), act('Ne plus l’utiliser', 'x', () => api.choose(null))));
    }
    if (!installed()) rows.push(h('p', { class: 'faint', style: { margin: 0 } }, 'Il faut aussi OpenCode : installe-le dans la liste au-dessus.'));
    if (!servers.length) {
      rows.push(h('div', { class: 'row' }, h('span', { class: 'muted' }, 'Installe Ollama, ouvre-le, puis revérifie.'), h('span', { class: 'spacer' }),
        h('button', { class: 'btn small', onclick: () => window.brique.openExternal('https://ollama.com/download') }, icon('download'), 'Télécharger Ollama'), act('Revérifier', 'refresh', async () => {})));
    }
    for (const s of servers) {
      if (!s.models.length) { if (s.id !== 'ollama') rows.push(h('span', { class: 'muted' }, `${s.name} est ouvert, mais sans modèle.`)); continue; }
      const pick = h('select', { class: 'input local-model' }, ...s.models.map((m) => h('option', { value: m }, m)));
      if (chosen?.server === s.id && s.models.includes(chosen.model)) pick.value = chosen.model;
      rows.push(h('div', { class: 'row' }, h('span', {}, s.name), pick, act('Utiliser', 'check', () => api.choose(s.id, pick.value).then((c) => toast(`OpenCode utilisera ${c.model}.`, 'ok')), true)));
    }
    if (pulling) rows.push(progress(pulling));
    else if (servers.some((s) => s.id === 'ollama')) {
      const have = servers.find((s) => s.id === 'ollama').models;
      for (const a of advised.filter((x) => !have.includes(x.model))) {
        rows.push(h('div', { class: 'row' }, h('span', {}, h('b', {}, a.model), h('span', { class: 'faint' }, ` ${a.size} Go · ${a.text}`)), h('span', { class: 'spacer' }), act('Télécharger', 'download', () => api.pull(a.model))));
      }
    }
    box.replaceChildren(h('b', {}, 'IA sur ton PC'), h('span', { class: 'faint' }, 'Gratuite et sans limite, sur ta carte graphique. Moins forte que Claude ou Codex : bien pour les petites tâches.'), ...rows);
  }

  const off = api.onProgress((p) => {
    if (!box.isConnected) { off?.(); return; }
    const old = box.querySelector('.local-progress');
    if (p && old) old.replaceWith(progress(p)); else draw();
  });
  draw();
  return box;
}
