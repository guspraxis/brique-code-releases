// « Outils »: the services connected once for every AI (main: services.js).
import { h, icon, clear, toast, modal } from './ui.js';

const api = window.brique.services;

export function renderServices(root) {
  const mine = h('div', { class: 'accounts services-mine' });
  const more = h('div', { class: 'accounts services-more' });
  const none = h('p', { class: 'muted' }, 'Rien de branché pour l’instant.');

  async function connect(spec, name) {
    try {
      await api.connect(spec);
      toast(`${name} est branché. Les IA déjà ouvertes le verront après « Relancer ».`, 'ok', 7000);
      return true;
    } catch (err) { toast(err.message, 'error', 10000); return false; }
  }

  function remove(s) {
    const m = modal({
      title: `Débrancher ${s.name} ?`,
      body: h('p', { style: { margin: 0 } }, 'Tes IA ne pourront plus s’en servir. Brique oublie la connexion ; rien ne change dans le service.'),
      footer: [h('div', { class: 'spacer' }), h('button', { class: 'btn subtle', onclick: () => m.close() }, 'Annuler'),
        h('button', { class: 'btn danger strong service-off', onclick: () => { m.close(); api.remove(s.id).catch((err) => toast(err.message, 'error')); } }, 'Débrancher')],
    });
  }

  function other() {
    const name = h('input', { class: 'input', placeholder: 'Nom, ex. : Airtable' });
    const where = h('input', { class: 'input', placeholder: 'https://… ou une commande comme npx …' });
    const key = h('input', { class: 'input', type: 'password', placeholder: 'Clé, seulement si le service t’en donne une', autocomplete: 'off' });
    const go = h('button', { class: 'btn primary service-go', onclick: async () => {
      const at = where.value.trim();
      go.disabled = true;
      const ok = await connect({ name: name.value, key: key.value, ...(/^https?:/i.test(at) ? { url: at } : { command: at }) }, name.value);
      go.disabled = false;
      if (ok) m.close();
    } }, 'Brancher');
    const m = modal({
      title: 'Autre service',
      body: [h('p', { style: { margin: 0 } }, 'Cherche « MCP » dans l’aide du service : il donne une adresse, ou une commande à lancer sur ton PC.'), name, where, key,
        h('p', { class: 'faint', style: { margin: 0 } }, 'N’ajoute que des services que tu connais. Avec une commande, écris la clé sous la forme NOM=valeur. Elle reste chiffrée sur ce PC, tes IA ne la voient pas.')],
      footer: [h('div', { class: 'spacer' }), go],
    });
    setTimeout(() => name.focus(), 50);
  }

  function row(s) {
    const act = s.signing ? [h('span', { class: 'faint' }, 'Termine dans ton navigateur…'), h('button', { class: 'btn subtle small', onclick: () => api.cancel() }, 'Annuler')]
      : s.on ? [s.again ? h('button', { class: 'btn primary small', onclick: () => connect({ id: s.id }, s.name) }, 'Reconnecter') : h('span', { class: 'badge ok' }, icon('check'), 'Branché'),
        h('button', { class: 'btn subtle small', onclick: () => remove(s) }, 'Débrancher')]
        : [h('button', { class: 'btn small', onclick: () => connect({ id: s.id }, s.name) }, 'Brancher')];
    return h('div', { class: 'account', 'data-id': s.id }, h('div', { class: 'meta' }, h('b', {}, s.name), h('span', {}, s.what)), h('div', { class: 'spacer' }), act);
  }

  const draw = (list) => {
    const on = list.filter((s) => s.on);
    mine.replaceChildren(...(on.length ? on.map(row) : []));
    mine.hidden = !on.length;
    none.hidden = Boolean(on.length);
    more.replaceChildren(...list.filter((s) => !s.on).map(row));
  };

  clear(root).append(h('div', { class: 'page' }, h('div', { class: 'wrap', style: { maxWidth: '820px' } },
    h('div', { class: 'view-head' }, h('div', {}, h('h1', {}, 'Outils'),
      h('p', {}, 'Branche un service une fois : toutes tes IA peuvent s’en servir. Elles te demandent avant d’effacer ou d’envoyer quelque chose.'))),
    none, mine,
    h('div', { class: 'view-head', style: { marginTop: '28px' } }, h('h2', {}, 'À brancher'), h('button', { class: 'btn small service-other', onclick: other }, icon('plus'), 'Autre service')),
    more)));
  api.list().then(draw, (err) => toast(err.message, 'error'));
  return api.onChange(draw);
}
