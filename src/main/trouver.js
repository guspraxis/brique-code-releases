// The code folders of this PC, found by Brique so the person does not have to look for them. Only names and dates are read.
const fs = require('fs');
const os = require('os');
const path = require('path');

const SKIP = /^(\..*|\$.*|node_modules|AppData|Application Data|Program Files.*|ProgramData|Windows|Library|Music|Musique|Pictures|Images|Videos|Vidéos|Saved Games|Searches|Links|Contacts|venv|dist|build|target|vendor|__pycache__)$/i;
const MARKS = new Set(['.git', 'package.json', 'pyproject.toml', 'requirements.txt', 'cargo.toml', 'go.mod', 'composer.json', 'index.html', 'project.godot', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'cmakelists.txt', 'platformio.ini', 'gemfile', 'pubspec.yaml', 'main.py', 'app.py', 'manifest.json']);
const ENDS = /\.(sln|csproj|uproject|rbxl|rbxlx|ino|xcodeproj)$/i;
// They hold projects, and are none.
const WIDE = /^(Documents|Desktop|Bureau|Downloads|Téléchargements|OneDrive.*)$/i;
const isProject = (names) => names.some((n) => MARKS.has(n.toLowerCase()) || ENDS.test(n));
const MAX = 300;

// { folders: [{ dir, name, at }], all }, the last changed first. all: false when the time ran out before the end.
async function find({ home = os.homedir(), disks = process.platform === 'win32' ? ['D:\\', 'E:\\'] : [], skip = [], depth = 4, ms = 5000 } = {}) {
  const end = Date.now() + ms;
  const found = [];
  const seen = new Set(skip.map((d) => path.resolve(d).toLowerCase()));
  let level = [home, ...disks].map((dir) => ({ dir, left: depth, root: true }));
  while (level.length && Date.now() < end && found.length < MAX) {
    const next = [];
    const batch = level.splice(0, 32);
    await Promise.all(batch.map(async ({ dir, left, root }) => {
      if (seen.has(dir.toLowerCase())) return;
      seen.add(dir.toLowerCase());
      // A disk that sleeps or is gone never holds the others.
      const entries = await Promise.race([fs.promises.readdir(dir, { withFileTypes: true }).catch(() => []), new Promise((r) => { setTimeout(r, Math.max(0, end - Date.now()), []).unref?.(); })]);
      if (!root && !WIDE.test(path.basename(dir)) && isProject(entries.map((e) => e.name))) {
        const times = await Promise.all([dir, path.join(dir, '.git', 'index')].map((f) => fs.promises.stat(f).then((s) => s.mtimeMs, () => 0)));
        found.push({ dir, name: path.basename(dir), at: Math.max(...times) });
        return;
      }
      if (left > 0) for (const e of entries) if (e.isDirectory() && !SKIP.test(e.name)) next.push({ dir: path.join(dir, e.name), left: left - 1 });
    }));
    level.push(...next);
  }
  return { folders: found.sort((a, b) => b.at - a.at).slice(0, MAX), all: !level.length };
}

module.exports = { find };
