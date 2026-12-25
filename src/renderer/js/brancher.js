// One button to have an AI ready: what it needs, its program, then its maker's sign-in page.
import { h, icon, toast, modal } from './ui.js';
import { state, update } from './store.js';
import { helperWindow } from './helper-window.js';
import { connect } from './connect.js';

export async function refreshCatalog() {
  try { update({ catalog: await window.brique.agents.catalog() }); } catch (err) { toast(err.message, 'error'); }
}

const agent = (id) => state.catalog.find((a) => a.id === id);

// Resolves true once the AI is ready. onStep: the page draws again.
export async function plug(id, { onStep = () => {} } = {}) {
  const a = agent(id);
  if (!a) return false;
  const { prereqs = {} } = await window.brique.setup.facts().catch(() => ({}));
  for (const need of (a.needs || []).filter((n) => prereqs[n] && !prereqs[n].installed)) {
    const { name, url } = prereqs[need];
    if (!prereqs.winget) {
      toast(`${a.name} a besoin de ${name} : installe-le depuis la page qui s’ouvre, puis reclique ici.`, 'info', 10000);
      window.brique.openExternal(url).catch((err) => toast(err.message, 'error'));
      return false;
    }
    await helperWindow({ kind: 'prereq', id: need, title: `Installer ${name}`, hint: `${a.name} en a besoin. Si Windows demande l’autorisation, clique sur « Oui ».` });
    const now = await window.brique.setup.facts().catch(() => ({}));
    onStep(now);
    if (!now.prereqs?.[need]?.installed) return false;
  }
  if (!a.installed) {
    await helperWindow({ kind: 'install', id, title: `Installer ${a.name}`, hint: 'Brique installe l’outil officiel. Ça prend une minute. Si tu as déjà l’appli, elle reste.' });
    await refreshCatalog();
    onStep();
    if (!agent(id)?.installed) return false;
    // Installed, and signed in already from another time.
    if ((await window.brique.agents.loginInfo(id, { fresh: true }).catch(() => null))?.ok) return true;
  }
  return id === 'gemini' ? geminiKey() : connect(id);
}

// Google stopped personal sign-in for Gemini CLI: it needs a free API key from Google AI Studio.
export function geminiKey(has = false) {
  return new Promise((resolve) => {
    let saved = false;
    const input = h('input', { class: 'input', type: 'password', placeholder: 'Colle ta clé ici (AQ.… ou AIza…)', autocomplete: 'off' });
    const m = modal({
      title: 'Clé Gemini',
      body: [
        h('p', { style: { margin: 0 } }, 'Gemini CLI demande une clé API (gratuite pour commencer). Crée-la sur Google AI Studio, copie-la, puis colle-la ici. Elle reste chiffrée sur ce PC.'),
        h('button', { class: 'btn small', onclick: () => window.brique.openExternal('https://aistudio.google.com/apikey').catch((err) => toast(err.message, 'error')) }, icon('external'), 'Ouvrir Google AI Studio'),
        input,
      ],
      footer: [
        has ? h('button', { class: 'btn subtle danger', onclick: () => save('') }, 'Supprimer la clé') : null,
        h('div', { class: 'spacer' }),
        h('button', { class: 'btn primary', onclick: () => save(input.value) }, 'Enregistrer'),
      ].filter(Boolean),
      onClose: () => resolve(saved),
    });
    async function save(value) {
      try {
        saved = Boolean(await window.brique.agents.setGeminiKey(value));
        toast(saved ? 'Clé Gemini enregistrée.' : 'Clé Gemini supprimée.', 'ok');
        m.close();
      } catch (err) { toast(err.message, 'error'); }
    }
    setTimeout(() => input.focus(), 50);
  });
}
