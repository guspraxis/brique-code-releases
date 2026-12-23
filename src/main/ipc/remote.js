// « Accès depuis la tablette » (../remote.js): turned on and off, pairing codes and paired devices, on the PC only.
function register(ctx) {
  const { handle, prefs } = ctx;

  handle('remote:status', () => ctx.remote.status());
  handle('remote:enable', async (on) => {
    prefs.set('remote', { ...(prefs.get('remote') || {}), on: Boolean(on) });
    if (!on) return ctx.remote.stop();
    await ctx.remote.start();
    return ctx.remote.status().devices.length ? ctx.remote.status() : ctx.remote.newCode();
  });
  handle('remote:newCode', () => {
    if (!ctx.remote.servers.length) throw new Error('Allume d’abord l’accès.');
    return ctx.remote.newCode();
  });
  handle('remote:revoke', (id) => ctx.remote.revoke(String(id)));
}

module.exports = { register };
