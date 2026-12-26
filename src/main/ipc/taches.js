// « Tâches » (../taches.js).
function register(ctx) {
  const { handle } = ctx;
  handle('taches:mission', (pid, action, options) => ctx.taches.control(pid, action, options));
  handle('taches:propose', (pid, options) => ctx.taches.propose(pid, options));
  handle('taches:list', (projectId) => ctx.taches.board(projectId));
  handle('taches:add', (projectId, text, agentId) => ctx.taches.add(projectId, text, agentId));
  handle('taches:change', (projectId, id, changes) => ctx.taches.change(projectId, id, changes || {}));
  handle('taches:remove', (projectId, id) => ctx.taches.remove(projectId, id));
  handle('taches:launch', (projectId, id) => ctx.taches.launch(projectId, id));
  handle('taches:auto', (projectId, on) => ctx.taches.auto(projectId, on));
}

module.exports = { register };
