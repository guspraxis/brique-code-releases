// Which file of the project uses which, read in the code itself (imports, tags, includes). No AI, nothing sent.
const fs = require('fs');
const path = require('path');

const MAX_FILES = 1500;
const MAX_SIZE = 400 * 1024;
const SKIP = new Set(['node_modules', 'venv', '__pycache__', 'dist', 'build', 'out', 'coverage', 'vendor', 'target', 'equipe', 'pieces-jointes', 'memoire-ia']);
const CODE = /\.(?:[cm]?[jt]sx?|vue|svelte|py|html?|css|scss|less|php|[ch]|cpp|hpp|cc)$/i;
const SHOWN = /\.(?:json|sql|md|ya?ml|toml|go|rs|java|kt|rb|cs|sh|swift|dart|lua)$/i;
const BRIQUE = /^(?:CLAUDE|AGENTS|GEMINI|MEMOIRE|PLAN)\.md$|^opencode\.json$|^brique\.json|package-lock\.json$/;
const TRY = ['', '.js', '.ts', '.jsx', '.tsx', '.mjs', '.cjs', '.vue', '.svelte', '.css', '.scss', '.json', '/index.js', '/index.ts', '/index.jsx', '/index.tsx'];

function files(dir) {
  const out = [];
  const walk = (rel) => {
    let list = [];
    try { list = fs.readdirSync(path.join(dir, rel), { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      if (out.length >= MAX_FILES) return;
      if (e.name.startsWith('.') || SKIP.has(e.name)) continue;
      const name = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(name);
      else if (e.isFile() && !BRIQUE.test(e.name) && (CODE.test(e.name) || SHOWN.test(e.name))) out.push(name);
    }
  };
  walk('');
  return out;
}

// What a text asks for, as it is written.
function wanted(name, text) {
  const all = (re) => [...text.matchAll(re)].map((m) => m[1]);
  if (/\.py$/i.test(name)) {
    const out = [];
    for (const m of text.matchAll(/^\s*from\s+(\.*[\w.]*)\s+import\s+\(?([\w ,]+)/gm)) out.push(m[1], ...m[2].split(',').map((x) => `${m[1]}${/^\.*$/.test(m[1]) ? '' : '.'}${x.trim().split(' ')[0]}`));
    for (const m of text.matchAll(/^\s*import\s+([\w., ]+)/gm)) out.push(...m[1].split(',').map((x) => x.trim().split(' ')[0]));
    return out;
  }
  if (/\.(?:[ch]|cpp|hpp|cc)$/i.test(name)) return all(/^\s*#include\s+"([^"]+)"/gm);
  if (/\.php$/i.test(name)) return all(/\b(?:require|include)(?:_once)?\b[^;'"]*['"]\/?([^'"]+)['"]/g);
  const css = all(/@(?:import|use|forward)\s+(?:url\()?['"]([^'"]+)['"]/g);
  if (/\.(?:css|scss|less)$/i.test(name)) return css;
  const js = [...all(/\b(?:from|import)\s*['"]([^'"\n]+)['"]/g), ...all(/\b(?:import|require)\s*\(\s*['"]([^'"\n]+)['"]\s*\)/g)];
  return /\.(?:html?|vue|svelte)$/i.test(name) ? [...js, ...css, ...all(/<(?:script|link|a|iframe)\b[^>]*?\b(?:src|href)=["']([^"'#?]+)/gi)] : js;
}

// The file of the project it names, null for a package or a site.
function find(from, spec, has) {
  const here = path.posix.dirname(from);
  const first = (list) => list.map((p) => path.posix.normalize(p)).find((p) => has(p)) || null;
  if (/\.py$/i.test(from)) {
    const dots = /^\.*/.exec(spec)[0].length;
    const rest = spec.slice(dots).replace(/\./g, '/');
    const bases = dots ? [path.posix.join(here, ...Array(dots - 1).fill('..'))] : ['', 'src', here];
    return rest ? first(bases.flatMap((b) => [path.posix.join(b, `${rest}.py`), path.posix.join(b, rest, '__init__.py')])) : null;
  }
  if (/^[a-z][\w+.-]*:|^\/\//i.test(spec)) return null;
  const bases = /^[@~]\//.test(spec) ? [path.posix.join('src', spec.slice(2)), spec.slice(2)]
    : spec.startsWith('/') ? [spec.slice(1), path.posix.join('public', spec.slice(1)), path.posix.join(here, spec.slice(1))]
      : /^\./.test(spec) || !/\.[cm]?[jt]sx?$|\.vue$|\.svelte$|\.py$/i.test(from) ? [path.posix.join(here, spec)] : [];
  // A TypeScript import names the .js it will become.
  return first(bases.flatMap((b) => [...TRY.map((t) => b + t), b.replace(/\.js(x?)$/, '.ts$1')]));
}

const seen = new Map(); // path -> { at, size, specs }
function specsOf(dir, name) {
  const full = path.join(dir, name);
  let st;
  try { st = fs.statSync(full); } catch { return []; }
  if (st.size > MAX_SIZE) return [];
  const known = seen.get(full);
  if (known && known.at === st.mtimeMs && known.size === st.size) return known.specs;
  let specs = [];
  try { specs = [...new Set(wanted(name, fs.readFileSync(full, 'utf8')))]; } catch { /* gone */ }
  if (seen.size > 20000) seen.clear();
  seen.set(full, { at: st.mtimeMs, size: st.size, specs });
  return specs;
}

// { files: [name], uses: Map name -> [names it uses] }
function read(dir) {
  const list = files(dir);
  const has = new Set(list);
  const uses = new Map();
  for (const name of list.filter((f) => CODE.test(f))) {
    const to = [...new Set(specsOf(dir, name).map((s) => find(name, s, (p) => has.has(p))).filter((f) => f && f !== name))];
    if (to.length) uses.set(name, to);
  }
  return { files: list, uses };
}

module.exports = { read, wanted, find };
