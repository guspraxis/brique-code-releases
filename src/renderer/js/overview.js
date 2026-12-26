import { h, modal } from './ui.js';
import { state, projectSessions, onGameLeft } from './store.js';

function sessionRow(s) {
  const t = s.meta.tokens;
  const usage = t ? [t.tasks + ' demandes', (t.input + t.output).toLocaleString('fr-FR') + ' tokens',
    (t.cached || 0).toLocaleString('fr-FR') + ' relus du cache'].join(' · ') : 'Consommation indisponible';
  const channel = s.meta.canal ? 'Canal structuré' : 'Terminal';
  const status = { starting: 'Démarrage', busy: 'Travaille', ready: 'Prêt', exited: 'Arrêté' }[s.status];
  return h('div', { class: 'form-card' },
    h('b', {}, s.meta.name + ' #' + s.meta.number),
    h('p', {}, [status, channel, s.meta.modele].filter(Boolean).join(' · ')),
    h('small', {}, usage));
}

function comparison(x, active) {
  const outcome = x.outcome || (active?.at === x.at ? 'En cours' : 'Interrompue');
  return h('details', { class: 'form-card' },
    h('summary', {}, new Date(x.at).toLocaleString('fr-FR') + ' · ' + outcome),
    h('p', {}, x.text),
    x.sides.map((s) => h('div', {},
      h('b', {}, s.name),
      h('p', {}, [s.files == null ? null : s.files + ' fichiers', s.ms == null ? null : Math.round(s.ms / 1000) + ' s',
        s.tests === 'ok' ? 'Tests réussis' : s.tests === 'non' ? 'Tests échoués' : 'Tests non confirmés'].filter(Boolean).join(' · ')),
      h('small', {}, s.answer || 'Aucune réponse enregistrée'))));
}

export function overview() {
  const pid = state.project.id;
  const sessions = h('div');
  const accounts = h('div');
  const history = h('div');
  const refresh = () => {
    const list = projectSessions();
    sessions.replaceChildren(...(list.length ? list.map(sessionRow) : ['Aucune session ouverte.']));
    Promise.all([window.brique.comparer.history(pid), window.brique.comparer.state(pid)])
      .then(([rows, active]) => history.replaceChildren(...(rows.length ? rows.map((x) => comparison(x, active)) : ['Aucune comparaison enregistrée.'])))
      .catch(() => { history.textContent = 'Historique indisponible.'; });
  };
  const check = h('button', { class: 'btn small', onclick: async () => {
    check.disabled = true;
    const checks = [];
    accounts.replaceChildren(...state.catalog.map((a) => {
      const result = h('small', {}, a.installed ? 'Vérification…' : 'Non installé');
      if (a.installed) checks.push(window.brique.agents.loginStatus(a.id, { fresh: true }).then((ok) => {
        result.textContent = ok === true ? 'Connecté' : ok === false ? 'Déconnecté' : 'État inconnu';
      }).catch(() => { result.textContent = 'Vérification impossible'; }));
      return h('p', {}, h('b', {}, a.name + ' · '), result);
    }));
    await Promise.all(checks);
    check.disabled = false;
    refresh();
  } }, 'Vérifier les connexions et actualiser');
  const m = modal({ title: 'Suivi du projet', body: [
    h('h4', {}, 'Consommation depuis le lancement de chaque IA'), sessions, check, accounts,
    h('h4', {}, 'Comparaisons enregistrées'), h('p', { class: 'faint' }, 'Résumés locaux en lecture seule. Après une interruption, retrouve les copies dans À valider.'), history,
  ], onClose: () => leave() });
  const leave = onGameLeft(pid, m.close);
  refresh();
}
