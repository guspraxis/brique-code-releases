// Voice dictation: runs voice/dictation.ps1 (Windows' own speech recognition, online like Win+H,
// offline as a fallback) and forwards what it hears. One listening session at a time.
const path = require('path');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');

// PowerShell cannot read files inside app.asar: the script is unpacked next to it (see package.json asarUnpack).
function scriptPath(file = path.join(__dirname, 'voice', 'dictation.ps1')) {
  return file.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
}

class Voice extends EventEmitter {
  constructor(spawnProcess = spawn) {
    super();
    this.spawnProcess = spawnProcess;
    this.proc = null;
  }

  get listening() {
    return Boolean(this.proc);
  }

  start(lang = 'fr-FR') {
    if (process.platform !== 'win32') throw new Error('La dictée vocale marche sur Windows.');
    if (this.proc) return true;
    const safeLang = /^[a-z]{2}(-[A-Z]{2})?$/.test(lang) ? lang : 'fr-FR';
    const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath(), '-Lang', safeLang];
    // Tests feed a recorded sentence instead of the microphone.
    if (process.env.BRIQUE_VOICE_WAV) args.push('-Wave', process.env.BRIQUE_VOICE_WAV);
    const proc = this.spawnProcess('powershell.exe', args,
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    this.proc = proc;
    let buf = '';
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        try { this.emit('event', JSON.parse(line)); } catch { /* PowerShell noise */ }
      }
    });
    proc.stderr.on('data', () => {});
    proc.on('error', (err) => this.emit('event', { type: 'error', code: 'failed', message: err.message }));
    proc.on('exit', () => {
      if (this.proc === proc) this.proc = null;
      this.emit('event', { type: 'stopped' });
    });
    return true;
  }

  // Asks the helper to stop (it finishes the current phrase), then makes sure it is gone.
  stop() {
    const proc = this.proc;
    if (!proc) return false;
    try { proc.stdin.write('stop\n'); proc.stdin.end(); } catch { /* already closed */ }
    setTimeout(() => { if (this.proc === proc) { try { proc.kill(); } catch { /* gone */ } } }, 4000);
    return true;
  }
}

module.exports = { Voice, scriptPath };
