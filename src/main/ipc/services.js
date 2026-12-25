// « Services » (../services.js).
function register(ctx) {
  const { handle } = ctx;
  handle('services:list', () => ctx.services.list());
  handle('services:connect', (spec) => ctx.services.connect(spec || {}));
  handle('services:cancel', () => { ctx.services.cancel(); });
  handle('services:remove', (id) => ctx.services.remove(id));
}

module.exports = { register };
