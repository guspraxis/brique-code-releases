// « Mettre en ligne »: the project's site on the web, from the « Aperçu » tab (main: site.js).
import { h, icon, toast, modal, timeAgo } from './ui.js';
import { update } from './store.js';

const working = new Map(); // project id -> what is being done

export function siteButton(pid) {
  const api = window.brique.site;
  const el = h('span', { class: 'row site-button' });
  let now = null;

  function draw() {
    const step = working.get(pid);
    if (step) { el.replaceChildren(h('span', { class: 'site-steps muted' }, h('span', { class: 'spinner' }), step)); return; }
    if (now?.url) {
      el.replaceChildren(h('button', { class: 'btn small site-open', title: now.url, onclick: () => window.brique.openExternal(now.url) }, icon('external'), 'Voir en ligne'),
        h('button', { class: 'btn small site-again', title: `En ligne ${timeAgo(now.at)}`, onclick: put }, icon('up'), 'Mettre à jour'),
        h('button', { class: 'icon-btn site-remove', title: 'Retirer du web', onclick: takeOff }, icon('x')));
    } else el.replaceChildren(h('button', { class: 'btn small site-put', onclick: ask }, icon('up'), 'Mettre en ligne'));
  }
  const load = async () => { now = await api.state(pid).catch(() => null); draw(); };

  async function ask() {
    const { login } = await window.brique.depot.account().catch(() => ({}));
    const go = h('button', { class: 'btn primary site-yes', onclick: () => { m.close(); if (login) put(); else update({ view: 'accounts', branche: 'github' }); } }, login ? 'Mettre en ligne' : 'Ouvrir Connexions');
    const m = modal({
      title: 'Mettre ce site en ligne ?',
      body: login ? [
        h('p', { style: { margin: 0 } }, h('b', {}, 'Tout le monde pourra le voir'), ', avec son adresse. C’est gratuit, sur ton compte GitHub ', h('b', {}, login), '.'),
        h('p', { class: 'faint', style: { margin: 0 } }, 'Brique y envoie le site fini, dans un dépôt public à part. Ton projet, ta mémoire et tes conversations n’y vont pas. Une app qui a besoin d’un serveur ou d’une base de données ne marchera pas.'),
      ] : h('p', { style: { margin: 0 } }, 'Le site va sur ton compte GitHub, gratuitement. Connecte-toi d’abord à GitHub dans « Connexions ».'),
      footer: [h('div', { class: 'spacer' }), h('button', { class: 'btn subtle', onclick: () => m.close() }, 'Annuler'), go],
    });
  }

  async function put() {
    if (working.has(pid)) return;
    working.set(pid, 'Préparation…');
    draw();
    try {
      const done = await api.publish(pid);
      toast(done.ready ? `En ligne : ${done.url}` : `Envoyé. GitHub met le site en ligne, attends quelques minutes : ${done.url}`, 'ok', 12000);
    } catch (err) { toast(err.message, 'error', 15000); }
    working.delete(pid);
    load();
  }

  function takeOff() {
    const m = modal({
      title: 'Retirer ce site du web ?',
      body: h('p', { style: { margin: 0 } }, 'L’adresse ne marchera plus. Ton projet ne change pas, et tu pourras le remettre en ligne.'),
      footer: [h('div', { class: 'spacer' }), h('button', { class: 'btn subtle', onclick: () => m.close() }, 'Annuler'),
        h('button', { class: 'btn danger strong', onclick: async () => {
          m.close();
          try { await api.remove(pid); toast('Le site n’est plus en ligne.', 'ok'); } catch (err) { toast(err.message, 'error', 9000); }
          load();
        } }, 'Retirer')],
    });
  }

  const off = api.onStep((s) => { if (s.projectId === pid && working.has(pid)) { working.set(pid, s.text); draw(); } });
  draw();
  load();
  return { el, dispose: () => off?.() };
}
