// What was really checked after a request that changed code: said by what the AI ran, not by what it writes.
const TEXT = /\.(md|markdown|txt|rst|log)$|^(memoire-ia|equipe|\.brique|\.agents)\//i;
const RUNS = /^(?:\w+=\S+\s+)*(?:(?:node|python3?|py|php|ruby|java|deno run|bun run|tsc|eslint|ruff|mypy|make)(?!\s+(?:-|--version|-[ceVvp])(?:\s|$))|cargo (?:run|build|check|clippy)|go (?:run|build|vet)|dotnet (?:run|build)|(?:\.\/)?gradlew(?:\.bat)? \w+|mvn \w+|(?:npm|pnpm|yarn) (?:run [\w:-]+|start|build)|npx (?!skills|create)[\w@/-]+)(?=\s|$)/;
const runs = (text) => String(text || '').split(/&&|\|\||[;|\n]/).some((c) => RUNS.test(c.trim()));

const isCode = (what) => String(what || '').split(', ').some((f) => f && !TEXT.test(f));
const count = (n) => `${n} test${n > 1 ? 's' : ''}`;
const short = (text) => { const line = String(text || '').trim().split('\n')[0]; return line.length > 60 ? `${line.slice(0, 60)}…` : line; };

// { state: 'ok' | 'ko' | 'rien' | 'avant', text }, or null: nothing to say.
export function preuve(items) {
  const acts = items.filter((x) => x.k === 'action');
  const last = acts.findLastIndex((x) => x.kind === 'modifier' && x.ok !== false && isCode(x.what));
  const looked = (list) => {
    const tested = list.filter((x) => x.kind === 'lancer' && x.test && x.ok !== null && !x.refused && !(x.ok && x.tests && !x.tests.ok && !x.tests.ko)).at(-1);
    const seen = list.some((x) => x.kind === 'apercu' && x.ok);
    if (tested && (!tested.ok || tested.tests?.ko)) return { state: 'ko', text: tested.tests?.ko ? `${count(tested.tests.ko)} raté${tested.tests.ko > 1 ? 's' : ''}` : 'Les tests ne passent pas' };
    const said = [tested && (tested.tests ? `Testé : ${count(tested.tests.ok)} réussi${tested.tests.ok > 1 ? 's' : ''}` : 'Testé : tout passe'), seen && (tested ? 'vu dans l’aperçu' : 'Vu dans l’aperçu')].filter(Boolean);
    return said.length ? { state: 'ok', text: said.join(', ') } : null;
  };
  if (last < 0) return looked(acts.filter((x) => x.kind === 'lancer'));
  const after = acts.slice(last + 1);
  const got = looked(after);
  if (got) return got;
  const run = after.filter((x) => x.kind === 'lancer' && !x.test && x.ok !== null && !x.refused && runs(x.detail)).at(-1);
  if (run) return run.ok ? { state: 'ok', text: `Lancé sans erreur : ${short(run.detail)}` } : { state: 'ko', text: `Erreur en lançant : ${short(run.detail)}` };
  return looked(acts.slice(0, last)) ? { state: 'avant', text: 'Modifié depuis le dernier test' } : { state: 'rien', text: 'Rien n’a été testé' };
}

export const TESTER = 'Vérifie pour de vrai ce que tu viens de faire : lance les tests du projet qui le concernent, ou le programme lui-même, et regarde la page dans l’aperçu si c’en est une. '
  + 'Corrige ce qui ne va pas, puis dis simplement ce que tu as vérifié, et ce que tu n’as pas pu vérifier.';
export const REPARER = 'Ta dernière vérification a échoué. Trouve la cause, corrige-la dans le code (sans enlever ni affaiblir le test), relance la vérification, puis dis ce qui n’allait pas.';
