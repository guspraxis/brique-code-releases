// The shape of the brain: two folded hemispheres, a cerebellum and a stem. x: front, y: up, z: right. Made once.
export function random(seed = 37) {
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
}

const SIDE = 60; // points along one face of the cube each part is inflated from
const smooth = (t) => t * t * (3 - 2 * t);
const bump = (d, width) => Math.exp(-(d * d) / (width * width));
const unit = ([x, y, z]) => { const n = Math.hypot(x, y, z) || 1; return [x / n, y / n, z / n]; };

function noise3(seed) {
  const rand = random(seed);
  const slopes = Array.from({ length: 512 }, () => unit([rand() - 0.5, rand() - 0.5, rand() - 0.5]));
  const at = (i, j, k, x, y, z) => { const g = slopes[(i * 73 + j * 179 + k * 283) & 511]; return g[0] * x + g[1] * y + g[2] * z; };
  const mix = (a, b, t) => a + (b - a) * t;
  return (x, y, z) => {
    const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
    const [a, b, c] = [x - i, y - j, z - k];
    const [u, v] = [smooth(a), smooth(b)];
    const plane = (n) => mix(mix(at(i, j, k + n, a, b, c - n), at(i + 1, j, k + n, a - 1, b, c - n), u), mix(at(i, j + 1, k + n, a, b - 1, c - n), at(i + 1, j + 1, k + n, a - 1, b - 1, c - n), u), v);
    return mix(plane(0), plane(1), smooth(c));
  };
}

// Each part gives, for a direction, its point and how deep in a fold it is.
function hemisphere(side) {
  const noise = noise3(side > 0 ? 11 : 29);
  return ([dx, dy, dz]) => {
    const out = dz * side;
    let x = dx;
    let y = dy * (dy < 0 ? 0.5 : 0.68);
    let z = out > 0 ? out * 0.7 : out * 0.1;
    // Narrower in front, and the temporal lobe under its furrow.
    z *= 1 - 0.16 * Math.max(0, dx) ** 2;
    const lateral = Math.max(0, out);
    const temporal = bump(dx - 0.22, 0.42) * bump(dy + 0.55, 0.4) * lateral;
    y -= 0.2 * temporal;
    z += 0.1 * temporal;
    const furrow = bump(dy - (0.02 - 0.42 * (dx - 0.05)) , 0.075) * bump(dx - 0.15, 0.42) * smooth(Math.min(1, lateral * 1.6));
    // Folds that wander, rounded between two of them.
    const [a, b, c] = [dx * 3.4, dy * 3.1, dz * 3.1 + side * 7];
    const wave = noise(a + 1.1 * noise(b, c, a + 5), b + 1.1 * noise(c + 9, a, b), c + 1.1 * noise(a, b + 3, c)) + 0.3 * noise(a * 2.1 + 40, b * 2.1, c * 2.1);
    const round = Math.min(1, Math.abs(wave) / 0.2) ** 0.55;
    const fold = Math.min(1, 1 - round + furrow);
    const r = 1 - 0.075 * (1 - round) - 0.08 * furrow;
    return { p: [x * r, y * r + 0.08, side * (0.035 + z * r)], fold };
  };
}
const cerebellum = ([dx, dy, dz]) => {
  const fold = 0.5 + 0.5 * Math.sin(dy * 30 + dx * 5);
  const waist = 1 - 0.22 * bump(dz, 0.16);
  const r = waist * (1 - 0.035 * fold);
  return { p: [-0.6 + dx * 0.34 * r, -0.4 + dy * 0.23 * r, dz * 0.5 * r], fold: fold * 0.8 };
};
const stem = ([dx, dy, dz]) => ({ p: [-0.24 - 0.16 * (1 - dy) / 2 + dx * 0.12, -0.6 + dy * 0.4, dz * 0.13], fold: 0.25 });

const FACES = [[0, 1, 2, 1], [0, 1, 2, -1], [1, 2, 0, 1], [1, 2, 0, -1], [2, 0, 1, 1], [2, 0, 1, -1]];
let shape = null;
// { points, normals, folds, faces } for the drawing, and the surface where things can be placed: [{ x, y, z, nx, ny, nz }]
export function brainShape() {
  if (shape) return shape;
  const points = []; const normals = []; const folds = []; const faces = []; const places = [];
  const add = (part, n, open) => {
    for (const [a, b, c, sign] of FACES) {
      const from = points.length / 3;
      for (let i = 0; i <= n; i += 1) {
        for (let j = 0; j <= n; j += 1) {
          const cube = [0, 0, 0];
          cube[a] = Math.tan((i / n - 0.5) * Math.PI / 2);
          cube[b] = Math.tan((j / n - 0.5) * Math.PI / 2);
          cube[c] = sign;
          const d = unit(cube);
          // Its slope, from two neighbours.
          const t = unit(Math.abs(d[1]) < 0.9 ? [d[2], 0, -d[0]] : [0, -d[2], d[1]]);
          const s = [d[1] * t[2] - d[2] * t[1], d[2] * t[0] - d[0] * t[2], d[0] * t[1] - d[1] * t[0]];
          const near = (v) => part(unit(d.map((x, k) => x + v[k] * 0.012))).p;
          const { p, fold } = part(d);
          const u = near(t).map((x, k) => x - p[k]);
          const v = near(s).map((x, k) => x - p[k]);
          let normal = unit([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]);
          if (normal[0] * d[0] + normal[1] * d[1] + normal[2] * d[2] < 0) normal = normal.map((x) => -x);
          points.push(...p); normals.push(...normal); folds.push(fold);
          if (open?.(d) && fold < 0.35) places.push({ x: p[0], y: p[1], z: p[2], nx: normal[0], ny: normal[1], nz: normal[2] });
          if (i < n && j < n) { const k = from + i * (n + 1) + j; faces.push(k, k + 1, k + n + 1, k + 1, k + n + 2, k + n + 1); }
        }
      }
    }
  };
  // Nothing is placed between the two halves, nor under them.
  for (const side of [1, -1]) add(hemisphere(side), SIDE, (d) => d[2] * side > 0.12 && d[1] > -0.75);
  add(cerebellum, 28);
  add(stem, 12);
  const rand = random();
  for (let i = places.length - 1; i > 0; i -= 1) { const j = Math.floor(rand() * (i + 1)); [places[i], places[j]] = [places[j], places[i]]; }
  shape = { points: new Float32Array(points), normals: new Float32Array(normals), folds: new Float32Array(folds), faces: new Uint32Array(faces), surface: places.slice(0, 3400) };
  return shape;
}
