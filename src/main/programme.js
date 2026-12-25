// Asks an AI's program something about itself, then stops it: no request leaves.
const { spawn } = require('child_process');
const os = require('os');
const { resolveCommand } = require('./paths');

const ASK_MS = 25000;

function run(bin, params, { cwd = os.tmpdir(), env = {}, errors = false } = {}) {
  const c = resolveCommand(bin, params);
  if (!c) throw new Error('pas installé');
  const child = spawn(c.file, c.args, { cwd, env: { ...process.env, ...env }, windowsHide: true, stdio: ['pipe', 'pipe', errors ? 'pipe' : 'ignore'] });
  child.stdin.on('error', () => {});
  return child;
}

function end(child) {
  if (process.platform === 'win32' && child.pid) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => {}); else child.kill();
}

// Sends lines to a program, and gives its JSON answers to `take` until it returns something.
function talk(child, take, lines) {
  return new Promise((resolve, reject) => {
    let rest = '';
    let over = false;
    const done = (fn, x) => { if (over) return; over = true; clearTimeout(late); end(child); fn(x); };
    const late = setTimeout(() => done(reject, new Error('pas de réponse')), ASK_MS);
    child.on('error', (err) => done(reject, err));
    child.on('close', () => done(reject, new Error('arrêté')));
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d) => {
      const all = (rest + d).split('\n');
      rest = all.pop();
      for (const l of all) {
        let m;
        try { m = JSON.parse(l); } catch { continue; }
        try { const got = take(m); if (got) done(resolve, got); } catch (err) { done(reject, err); }
      }
    });
    child.stdin.write(lines.map((l) => `${JSON.stringify(l)}\n`).join(''));
  });
}

// All it writes.
const said = (child) => new Promise((resolve) => {
  let out = '';
  const late = setTimeout(() => end(child), ASK_MS);
  child.stdin.end();
  for (const s of [child.stdout, child.stderr]) s?.on('data', (d) => { out = (out + d).slice(-2000000); });
  child.on('error', () => { clearTimeout(late); resolve(''); });
  child.on('close', () => { clearTimeout(late); resolve(out); });
});

module.exports = { run, talk, said };
