// Memory-only restore through the actual history view, including the preload/IPC round trip.
(async () => {
  const b = window.__brique;
  const api = window.brique;
  const waitFor = async (fn) => {
    const until = Date.now() + 20000;
    while (Date.now() < until) {
      const result = await fn();
      if (result) return result;
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    throw new Error('Délai dépassé : ' + String(fn));
  };
  await b.openProject(await api.projects.create({ name: 'Retour mémoire' }), { tab: 'swarm' });
  const pid = b.state.project.id;
  await api.versions.list(pid);
  const write = async (file, value) => api.files.write(pid, file, value, await api.files.read(pid, file).then((f) => f.at, () => null));
  const read = async (file) => (await api.files.read(pid, file)).text;
  const note = 'memoire-ia/essai.md';
  await write(note, '# Essai\n- Ancienne phrase\n');
  await write('exemple.js', '1');
  await api.versions.save(pid, 'Avant essai');
  await write(note, '# Essai\n- Nouvelle phrase\n');
  await write('exemple.js', '2');
  await api.versions.save(pid, 'Après essai');
  b.update({ tab: 'history' });
  const button = await waitFor(() => [...document.querySelectorAll('.version-row')].find((r) => r.textContent.includes('Avant essai'))?.querySelector('.version-restore'));
  button.click();
  const scope = document.querySelector('.version-scope');
  if (scope.options.length !== 3) throw new Error('Options de restauration absentes');
  scope.value = 'memory';
  document.querySelector('.versions-confirm').click();
  await waitFor(async () => (await api.versions.list(pid)).versions[0]?.message.includes('Mémoire restaurée'));
  const errors = [];
  if (!(await read(note)).includes('Ancienne phrase')) errors.push('ancienne note non restaurée');
  if ((await read('exemple.js')) !== '2') errors.push('code changé');
  if ((await api.memoire.browse(pid, { query: 'ancienne' })).total !== 1) errors.push('catalogue non restauré');
  return { ok: !errors.length, errors };
})()
