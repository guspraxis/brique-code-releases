// Temp folders for the tests, all removed when the test process ends, even after a failed test or Ctrl+C: runs used to
// leave whole game folders in %TEMP% (thousands of them, ~100 GB on one PC).
const fs = require('fs');
const os = require('os');
const path = require('path');

const made = [];

function tmpDir(prefix = 'brique-test-') {
  // The long name: GitHub's Windows gives a short one (RUNNER~1).
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  made.push(dir);
  return dir;
}

function cleanup() {
  while (made.length) {
    // A program a test started may still hold its folder for a moment.
    try { fs.rmSync(made.pop(), { recursive: true, force: true, maxRetries: 3 }); } catch { /* left for Windows to clean */ }
  }
}

process.on('exit', cleanup);
for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP']) {
  process.once(signal, () => { cleanup(); process.exit(130); });
}

module.exports = { tmpDir, cleanup };
