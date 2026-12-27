// A project's colour and initials, the same everywhere it is shown.
import { h } from './ui.js';

export const COLORS = { orange: '#f26b2e', jaune: '#d9a62e', vert: '#46b37c', turquoise: '#33a9b0', bleu: '#5b93ea', violet: '#957df0', rose: '#df6da6', gris: '#8b9097' };
const NAMES = Object.keys(COLORS).slice(0, 7);
const SMALL = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'un', 'une', 'mon', 'ma', 'mes', 'et', 'a', 'à']);

export function colorOf(p) {
  if (COLORS[p.couleur]) return p.couleur;
  let n = 0;
  for (const c of String(p.id)) n = (n * 31 + c.codePointAt(0)) % 9973;
  return NAMES[n % NAMES.length];
}

export function tile(p) {
  const words = String(p.name).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const main = words.filter((w) => !SMALL.has(w.toLowerCase()));
  const [a = '?', b = ''] = main.length ? main : words;
  return h('span', { class: 'tile', style: { '--c': COLORS[colorOf(p)] }, 'aria-hidden': 'true' }, `${[...a][0]}${b ? [...b][0] : ''}`.toUpperCase());
}
