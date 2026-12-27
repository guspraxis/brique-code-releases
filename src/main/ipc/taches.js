// Autopilot (../taches.js).
function register(ctx) {
  const { handle } = ctx;
  handle('taches:mission', (pid, action, options) => ctx.taches.control(pid, action, options));
  handle('taches:list', (projectId) => ctx.taches.board(projectId));
  handle('taches:change', (projectId, id, changes) => ctx.taches.change(projectId, id, changes || {}));
}

module.exports = { register };
