// Every window.brique channel, one file per domain. A new feature adds its handlers in its domain's file
// (or a new file listed here) with ctx.handle / ctx.listen; ctx is the context of ../context.js.
const domains = [
  require('./app'),
  require('./projects'),
  require('./files'),
  require('./agents'),
  require('./terminals'),
  require('./remote'),
  require('./delete-game'),
  require('./versions'),
  require('./espaces'),
  require('./taches'),
  require('./comparer'),
  require('./services'),
  require('./cles'),
  require('./dossiers'),
  require('./competences'),
  require('./outils'),
  require('./graphe'),
  require('./fil'),
];

function registerAll(ctx) {
  for (const domain of domains) domain.register(ctx);
}

module.exports = { registerAll };
