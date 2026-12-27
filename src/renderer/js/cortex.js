// The brain in three dimensions: a hologram of points where the data follows the links of the project (WebGL), and over it
// the files, the notes and the requests.
import { positions } from './brain-data.js';
import { brainShape, random } from './brain-shape.js';

const MAX = 2000; // things shown
const SPOTS = 8; // places lit by an agent at work
const LATELY = 24 * 3600 * 1000;
const STEM = { x: -0.3, y: -0.72, z: 0 };
const HOME = { yaw: 0.62, pitch: 0.2, far: 3, x: 0, y: 0, z: 0 };
const [NEAR, FAR] = [0.02, 20];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// The points of the brain, the furrows brighter. warm: worked on lately. A spot is a place where an agent works: it glows and sends waves.
const BRAIN = `#version 300 es
in vec3 p; in vec3 n; in float fold; in float warm;
uniform mat4 m; uniform vec3 eye; uniform float px, time, seen, within; uniform vec4 spots[${SPOTS}]; out vec4 tint;
void main() {
  float heat = 0., wave = 0.;
  for (int i = 0; i < ${SPOTS}; i++) {
    float d = distance(p, spots[i].xyz), t = fract(time * .45 + float(i) * .37);
    heat += spots[i].w * exp(-d * d * 22.);
    wave += spots[i].w * exp(-pow((d - t * .85) * 22., 2.)) * (1. - t);
  }
  vec3 at = p + n * wave * .035;
  float facing = dot(n, normalize(eye - at));
  float front = mix(smoothstep(-.15, .4, facing), .6, within);
  float line = step(1.5, fold), ridge = (1. - line) * (1. - smoothstep(.1, .9, fold)), light = .75 + .25 * n.y;
  float band = exp(-pow((p.x - 1.15 + 2.3 * seen) * 16., 2.));
  vec3 cold = mix(vec3(.10, .24, .38), vec3(.52, .76, .92), ridge * light * .55 + line * .9);
  vec3 c = mix(mix(cold, vec3(.78, .38, .12), warm), vec3(1., .55, .16), clamp(heat + wave, 0., 1.)) + band * vec3(.5, .7, .8);
  float a = mix(.05, .9, front) * (.07 + .74 * ridge * light + .9 * line) + heat * .6 + warm * .28 * front + wave * .7 * front + band * .4;
  tint = vec4(c, min(a, 1.) * step(1.15 - 2.3 * seen, p.x + .02));
  gl_Position = m * vec4(at, 1.);
  gl_PointSize = clamp((.0054 + .0024 * line * front + .005 * min(heat + wave, 1.)) * px / gl_Position.w, 1.2, 9.);
}`;
// The links, dotted, bending through the inside. q: where on the link, its start, its speed (0: a dot that stays), its heat.
const LINKS = `#version 300 es
in vec3 a; in vec3 b; in vec3 c; in vec4 q;
uniform mat4 m; uniform float px, time, seen, dim; out vec4 tint;
void main() {
  float head = fract(time * q.z + q.y) * 1.6, t = q.z > 0. ? head - q.x : q.x;
  float on = step(0., t) * step(t, 1.) * seen, fresh = 1. - q.x * 5.5;
  vec3 at = mix(mix(a, c, t), mix(c, b, t), t);
  vec3 cold = q.z > 0. ? vec3(.5, .8, 1.) : vec3(.3, .52, .7);
  tint = vec4(mix(cold, vec3(1., .58, .2), q.w), on * (q.z > 0. ? fresh * fresh : dim * (1. + q.w * 1.5)));
  gl_Position = m * vec4(at, 1.);
  gl_PointSize = clamp((q.z > 0. ? .004 + .007 * fresh * fresh : .0042) * px / gl_Position.w, 1., 12.);
}`;
const DOT = `#version 300 es
precision mediump float; in vec4 tint; out vec4 color;
void main() { float a = tint.a * smoothstep(.5, .22, length(gl_PointCoord - .5)); color = vec4(tint.rgb * a, a); }`;

const TRAIL = 14; // points behind a piece of data on its way
const DASHES = 26; // points of a link
// Where a link bends: towards the middle, more when its ends are far apart.
function bend(a, b) {
  const pull = 1 - Math.min(0.75, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) * 0.7);
  return { x: (a.x + b.x) / 2 * pull, y: (a.y + b.y) / 2 * pull, z: (a.z + b.z) / 2 * pull };
}

function hologram(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: true });
  if (!gl) return null;
  function layer(vertex, fields) {
    const program = gl.createProgram();
    for (const [kind, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, DOT]]) {
      const s = gl.createShader(kind);
      gl.shaderSource(s, text);
      gl.compileShader(s);
      gl.attachShader(program, s);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    const array = gl.createVertexArray();
    const buffers = {};
    const places = {};
    let count = 0;
    gl.bindVertexArray(array);
    for (const [name, size] of Object.entries(fields)) {
      const at = gl.getAttribLocation(program, name);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffers[name] = gl.createBuffer());
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, 0, 0);
    }
    return {
      fill(data) {
        for (const [name, list] of Object.entries(data)) {
          gl.bindBuffer(gl.ARRAY_BUFFER, buffers[name]);
          gl.bufferData(gl.ARRAY_BUFFER, list, gl.DYNAMIC_DRAW);
          count = list.length / fields[name];
        }
      },
      draw(values) {
        gl.useProgram(program);
        gl.bindVertexArray(array);
        for (const [name, v] of Object.entries(values)) {
          const at = places[name] ??= gl.getUniformLocation(program, name);
          if (name === 'm') gl.uniformMatrix4fv(at, false, v);
          else if (name === 'spots') gl.uniform4fv(at, v);
          else if (name === 'eye') gl.uniform3fv(at, v);
          else gl.uniform1f(at, v);
        }
        gl.drawArrays(gl.POINTS, 0, count);
      },
    };
  }
  const brain = layer(BRAIN, { p: 3, n: 3, fold: 1, warm: 1 });
  const links = layer(LINKS, { a: 3, b: 3, c: 3, q: 4 });
  if (!brain || !links) return null;
  const { points, normals, folds } = brainShape();
  brain.fill({ p: points, n: normals, fold: folds, warm: new Float32Array(folds.length) });
  // Light adds up, as in a hologram.
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  return {
    // places: worked on lately.
    warm(places) {
      const list = new Float32Array(folds.length);
      if (places.length) for (let i = 0; i < list.length; i += 1) for (const o of places) list[i] = Math.max(list[i], Math.exp(-20 * ((points[i * 3] - o.x) ** 2 + (points[i * 3 + 1] - o.y) ** 2 + (points[i * 3 + 2] - o.z) ** 2)));
      brain.fill({ warm: list });
    },
    // list: [from, to, hot]
    links(list) {
      const [a, b, c, q] = [[], [], [], []];
      const rand = random(5);
      const step = Math.ceil(list.length / 260); // enough on the move
      list.forEach(([from, to, hot], i) => {
        const mid = bend(from, to);
        const put = (...how) => { a.push(from.x, from.y, from.z); b.push(to.x, to.y, to.z); c.push(mid.x, mid.y, mid.z); q.push(...how, hot ? 1 : 0); };
        for (let k = 1; k < DASHES; k += 1) put(k / DASHES, 0, 0);
        if (!hot && i % step) return;
        for (let n = 0; n < (hot ? 3 : 1); n += 1) {
          const [start, speed] = [rand(), (hot ? 0.3 : 0.08) + rand() * 0.06];
          for (let k = 0; k < TRAIL; k += 1) put(k * 0.013, start, speed);
        }
      });
      links.fill({ a: new Float32Array(a), b: new Float32Array(b), c: new Float32Array(c), q: new Float32Array(q) });
    },
    draw({ m, eye, px, time, seen, inside, spots, dim }) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      links.draw({ m, px, time, seen, dim });
      brain.draw({ m, eye, px, time, seen, within: Number(inside), spots });
    },
    // A lost page keeps its graphics card's memory until this.
    destroy() { gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
}

// back: the canvas of the hologram. canvas: the one drawn over it, that takes the mouse. quiet: still until an agent works.
export function cortex(back, canvas, tag, { onPick, onArea, onZoom, quiet = false }) {
  const ctx = canvas.getContext('2d');
  let holo = hologram(back); // null without a graphics card: plain points then
  back.addEventListener('webglcontextlost', () => { holo = null; if (paused) draw(); });
  const { surface } = brainShape();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const cam = { ...HOME };
  let goal = null; // where the view is going
  let view = null;
  let [w, h] = [0, 0];
  let nodes = [];
  let edges = [];
  let areas = [];
  let places = new Map();
  let active = new Map();
  let filter = '';
  let hover = null;
  let focus = null;
  let drag = null;
  let touched = 0;
  let paused = reduced.matches || quiet;
  let clock = 0;
  let seen = reduced.matches ? 1 : 0; // it appears from front to back
  let last = 0;
  let raf = null;
  let gone = false;

  function look() {
    const [cy, sy, cp, sp] = [Math.cos(cam.yaw), Math.sin(cam.yaw), Math.cos(cam.pitch), Math.sin(cam.pitch)];
    const toEye = [sy * cp, sp, cy * cp];
    const right = [cy, 0, -sy];
    const up = [-sy * sp, cp, -cy * sp];
    const at = [cam.x, cam.y, cam.z];
    const dot = (a) => a[0] * at[0] + a[1] * at[1] + a[2] * at[2];
    // A wider eye once inside.
    const zoom = (0.46 + 0.76 * clamp((cam.far - 0.4) / 1.4, 0, 1)) * Math.min(w, h * 1.25);
    view = { toEye, right, up, zoom, off: [dot(right), dot(up), dot(toEye)], eye: at.map((x, i) => x + toEye[i] * cam.far) };
    const [ex, ey, ez] = view.eye;
    view.inside = ex * ex + ((ey - 0.1) / 0.62) ** 2 + (ez / 0.74) ** 2 < 0.92;
  }
  // On the page: { x, y, depth }, or null behind the eye.
  function see(p) {
    const { toEye: b, right: r, up: u, off, zoom } = view;
    const depth = cam.far - (b[0] * p.x + b[1] * p.y + b[2] * p.z - off[2]);
    if (depth < 0.05) return null;
    return { x: w / 2 + zoom * (r[0] * p.x + r[1] * p.y + r[2] * p.z - off[0]) / depth, y: h / 2 - zoom * (u[0] * p.x + u[1] * p.y + u[2] * p.z - off[1]) / depth, depth };
  }
  // From inside, everything around is in view.
  const inFront = (p) => view.inside || p.nx * (view.eye[0] - p.x) + p.ny * (view.eye[1] - p.y) + p.nz * (view.eye[2] - p.z) > 0;
  function matrix() {
    const { toEye: b, right: r, up: u, off, zoom } = view;
    const [sx, sy, k, c] = [2 * zoom / w, 2 * zoom / h, (FAR + NEAR) / (FAR - NEAR), -2 * FAR * NEAR / (FAR - NEAR)];
    const far = cam.far + off[2];
    return new Float32Array([0, 1, 2].flatMap((i) => [r[i] * sx, u[i] * sy, -b[i] * k, -b[i]]).concat([-off[0] * sx, -off[1] * sy, far * k + c, far]));
  }

  function load(data, links, domain = '') {
    filter = domain;
    const some = data.slice(0, MAX);
    if (some.some((n) => !places.has(n.id))) {
      const taken = new Set(places.values());
      const free = surface.filter((p) => !taken.has(p));
      const news = some.filter((n) => !places.has(n.id));
      if (!places.size || news.length > free.length) places = positions(data, surface, random(321));
      else for (const [id, p] of positions(news, free, random(17))) places.set(id, p);
    }
    const size = data.length < 60 ? 1.7 : data.length < 300 ? 1.3 : 1;
    nodes = some.map((d) => ({ ...places.get(d.id), ...d, r: size * (2 + Math.min(3.2, Math.sqrt(d.degree) * 0.75)) }));
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const shown = (n) => !domain || n.group === domain;
    edges = links.map((e) => [byId.get(e.from), byId.get(e.to)]).filter(([a, b]) => a && b && (shown(a) || shown(b))).slice(0, 6000);
    // The name of a part of the project, on the file nearest to its middle.
    const groups = new Map();
    for (const n of nodes) if (n.area && !n.task && n.type !== 'fiche' && shown(n)) groups.set(n.area, [...(groups.get(n.area) || []), n]);
    areas = [...groups].filter(([, its]) => its.length > 1).sort((a, b) => b[1].length - a[1].length).slice(0, 9).map(([name, its]) => {
      const mid = ['x', 'y', 'z'].map((k) => its.reduce((sum, n) => sum + n[k], 0) / its.length);
      const near = (n) => Math.hypot(n.x - mid[0], n.y - mid[1], n.z - mid[2]);
      return { name, at: its.reduce((a, b) => (near(b) < near(a) ? b : a)) };
    });
    hover = null;
    focus = focus && byId.get(focus.id) || null;
    const since = Date.now() - LATELY;
    const recent = new Set(edges.filter(([a]) => a.task && a.at > since).map(([, b]) => b));
    holo?.warm([...recent].slice(0, 60));
    flow();
    draw();
  }

  // What moves: along the links, and between the stem and the files an agent has in hand.
  function flow() {
    const busy = nodes.filter((n) => active.has(n.id));
    holo?.links([...busy.slice(0, 40).flatMap((n) => [[STEM, n, true], [n, STEM, true]]), ...edges.slice(0, 1500).map(([a, b]) => [a, b, active.has(a.id) || active.has(b.id)])]);
  }

  function resize() {
    [w, h] = [canvas.clientWidth, canvas.clientHeight];
    if (!w || !h) return;
    const d = Math.min(devicePixelRatio, 2);
    for (const c of [canvas, back]) { c.width = w * d; c.height = h * d; }
    ctx.setTransform(d, 0, 0, d, 0, 0);
    draw();
  }

  const disc = (x, y, r, color) => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill(); };
  const ring = (x, y, r, color, from = 0, to = Math.PI * 2, width = 1) => { ctx.beginPath(); ctx.arc(x, y, r, from, to); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(); };

  function draw() {
    if (!w || !h || gone) return;
    look();
    const pulse = 0.5 + 0.5 * Math.sin(clock * 0.004);
    const working = nodes.filter((n) => active.has(n.id) && (!filter || n.group === filter));
    if (holo) {
      const spots = new Float32Array(SPOTS * 4);
      working.slice(0, SPOTS).forEach((n, i) => spots.set([n.x, n.y, n.z, 0.75 + 0.25 * pulse], i * 4));
      holo.draw({ m: matrix(), eye: view.eye, px: view.zoom * back.width / w, time: clock / 1000, seen, inside: view.inside, spots, dim: clamp(9 / Math.sqrt(edges.length + 1), 0.16, 0.6) });
    }
    ctx.clearRect(0, 0, w, h);
    if (!holo) for (const p of surface) { const s = see(p); if (s) { ctx.fillStyle = inFront(p) ? '#85c2eb90' : '#85c2eb1c'; ctx.fillRect(s.x, s.y, 1.6, 1.6); } }
    for (const n of nodes) { n.s = see(n); n.front = inFront(n); n.k = n.s ? clamp(2.6 / n.s.depth, 0.6, 3) * clamp(Math.min(w, h) / 480, 0.5, 1) : 0; }
    // The links of the thing looked at stand out.
    const chosen = hover || focus;
    const line = (list, color, width) => {
      ctx.beginPath();
      for (const [a, b] of list) {
        const mid = see(bend(a, b));
        if (a.s && b.s && mid) { ctx.moveTo(a.s.x, a.s.y); ctx.quadraticCurveTo(mid.x, mid.y, b.s.x, b.s.y); }
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
    };
    if (!holo) line(edges, '#85c2eb24', 0.8);
    for (const pass of [false, true]) {
      for (const n of nodes) {
        if (!n.s || n.front !== pass) continue;
        ctx.globalAlpha = (filter && n.group !== filter ? 0.08 : n.front ? 1 : 0.2) * (n.x > 1.15 - 2.3 * seen);
        disc(n.s.x, n.s.y, n.r * n.k * 0.62, n.color);
        if (n.front) ring(n.s.x, n.s.y, n.r * n.k + 1.5, `${n.color}90`);
      }
    }
    ctx.globalAlpha = 1;
    if (chosen?.s) {
      line(edges.filter(([a, b]) => a === chosen || b === chosen), '#d8eefbb0', 1.2);
      for (const n of chosen.near || []) { const o = nodes.find((x) => x.id === n.id); if (o?.s) disc(o.s.x, o.s.y, o.r * o.k + 1, o.color); }
      disc(chosen.s.x, chosen.s.y, chosen.r * chosen.k, chosen.color);
      for (let i = 0; i < 4; i += 1) ring(chosen.s.x, chosen.s.y, chosen.r * chosen.k + 7, '#e8f4fb', i * Math.PI / 2 + 0.35, (i + 1) * Math.PI / 2 - 0.35, 1.5);
    }
    ctx.font = '600 12px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // A name stands at the end of a line, away from the middle. Two names never cover each other: the agents at work go first.
    const boxes = [];
    const write = (n, text, color) => {
      const wide = ctx.measureText(text).width + 12;
      const out = n.s.x < w / 2 ? -1 : 1;
      const [x, y] = [n.s.x + out * 20, n.s.y - 20 - n.r * n.k];
      const box = { x: out > 0 ? x : x - wide, y: y - 20, w: wide, h: 20 };
      if (box.x < 4 || box.x + wide > w - 4 || boxes.some((o) => box.x < o.x + o.w + 6 && o.x < box.x + box.w + 6 && Math.abs(o.y - box.y) < 25)) return null;
      ctx.fillStyle = '#0b0d10b8';
      ctx.fillRect(box.x, box.y, box.w, box.h);
      ctx.beginPath();
      ctx.moveTo(n.s.x + out * (n.r * n.k + 2), n.s.y - n.r * n.k - 2);
      ctx.lineTo(x, y);
      ctx.lineTo(x + out * wide, y);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.fillText(text, box.x + wide / 2, y - 9.5);
      boxes.push(box);
      return box;
    };
    for (const n of working) {
      if (!n.s) continue;
      const [r, turn] = [n.r * n.k + 6, clock * 0.0012];
      ctx.globalAlpha = n.front ? 1 : 0.4;
      disc(n.s.x, n.s.y, n.r * n.k * 0.8, '#ffd9a8');
      for (const from of [0, 2.1, 4.2]) ring(n.s.x, n.s.y, r, '#ffa04a', turn + from, turn + from + 1.3, 2);
      ring(n.s.x, n.s.y, r + 5 + pulse * 3, '#ffa04a80');
      ctx.globalAlpha = 1;
      if (n !== chosen) write(n, `${[...active.get(n.id)].join(', ')} · ${n.name}`, '#ffc07a');
    }
    for (const a of areas) a.box = a.at.front && a.at.s && a.at !== chosen && !quiet && seen === 1 ? write(a.at, a.name, '#b9dcf0') : null;
    tag.hidden = !chosen?.s;
    if (chosen?.s) {
      tag.textContent = chosen.name + (active.has(chosen.id) ? ` · ${[...active.get(chosen.id)].join(', ')}` : '');
      tag.style.left = `${clamp(chosen.s.x, 90, w - 90)}px`;
      tag.style.top = `${canvas.offsetTop + clamp(chosen.s.y - chosen.r * chosen.k - 9, 32, h)}px`;
    }
  }

  function frame(t) {
    raf = null;
    if (gone) return;
    const dt = Math.min(60, t - last);
    if (t - last >= 30 && !document.hidden && w) {
      last = t;
      if (!paused) clock += dt;
      seen = Math.min(1, seen + dt / 1400);
      if (goal) {
        let left = 0;
        for (const k of Object.keys(goal)) { const d = goal[k] - cam[k]; cam[k] += reduced.matches ? d : d * Math.min(1, dt * 0.008); left += Math.abs(goal[k] - cam[k]); }
        if (left < 0.004) goal = null;
        said();
      } else if (!paused && !drag && !hover && !focus && t - touched > 3000) cam.yaw += dt * 0.00009;
      draw();
    }
    if (!paused || goal || seen < 1) wake();
  }
  function wake() { if (raf === null && !gone) raf = requestAnimationFrame(frame); }
  const said = () => onZoom(Math.round(100 * HOME.far / cam.far));
  function moved() { touched = performance.now(); goal = null; said(); if (paused) draw(); }
  function fly(to) { goal = to; wake(); }
  // The side of the brain where it is, facing the person.
  function face(n) {
    let yaw = Math.atan2(n.x * 0.7 + n.nx, n.z * 0.9 + n.nz);
    yaw += Math.round((cam.yaw - yaw) / (2 * Math.PI)) * 2 * Math.PI;
    fly({ yaw, pitch: clamp(Math.asin(clamp((n.y + n.ny) / 1.7, -0.9, 0.9)), -1.2, 1.2), far: Math.min(cam.far, 2.3), x: 0, y: 0, z: 0 });
  }
  function slide(dx, dy, ahead = 0) {
    const { right, up, toEye } = view;
    ['x', 'y', 'z'].forEach((k, i) => { cam[k] = clamp(cam[k] + right[i] * dx + up[i] * dy - toEye[i] * ahead, -2, 2); });
    moved();
  }
  function zoom(factor) {
    if (!factor) { fly({ ...HOME, yaw: HOME.yaw + Math.round((cam.yaw - HOME.yaw) / (2 * Math.PI)) * 2 * Math.PI }); return; }
    cam.far = clamp(cam.far / factor, 0.3, 6);
    moved();
  }

  const spot = (e) => { const box = canvas.getBoundingClientRect(); return { x: e.clientX - box.left, y: e.clientY - box.top }; };
  function hit(e) {
    const m = spot(e);
    let best = 15;
    let found = null;
    for (const n of nodes) {
      if (!n.s || !n.front || (filter && n.group !== filter)) continue;
      const d = Math.hypot(n.s.x - m.x, n.s.y - m.y) - n.r * n.k * 0.5;
      if (d < best) { best = d; found = n; }
    }
    return found;
  }
  const area = (e) => { const m = spot(e); return areas.find((a) => a.box && m.x > a.box.x && m.x < a.box.x + a.box.w && m.y > a.box.y && m.y < a.box.y + a.box.h); };
  canvas.oncontextmenu = (e) => e.preventDefault();
  canvas.onpointerdown = (e) => { canvas.setPointerCapture(e.pointerId); canvas.focus({ preventScroll: true }); drag = { x: e.clientX, y: e.clientY, from: [e.clientX, e.clientY], slide: e.button !== 0 || e.shiftKey }; };
  canvas.onpointermove = (e) => {
    if (!drag) {
      const name = area(e);
      const now = name ? null : hit(e);
      canvas.style.cursor = name || now ? 'pointer' : 'grab';
      if (now !== hover) { hover = now; if (paused) draw(); }
      return;
    }
    const [dx, dy] = [e.clientX - drag.x, e.clientY - drag.y];
    [drag.x, drag.y] = [e.clientX, e.clientY];
    canvas.style.cursor = 'grabbing';
    hover = null;
    if (drag.slide) { slide(-dx * cam.far / view.zoom, dy * cam.far / view.zoom); return; }
    cam.yaw -= dx * 0.0065;
    cam.pitch = clamp(cam.pitch + dy * 0.0065, -1.45, 1.45);
    moved();
  };
  canvas.onpointerup = (e) => {
    const still = drag && Math.hypot(drag.from[0] - e.clientX, drag.from[1] - e.clientY) < 5;
    drag = null;
    if (!still) return;
    const name = area(e);
    if (name) { face(name.at); onArea(name.name); return; }
    focus = hit(e);
    onPick(focus);
    draw();
  };
  canvas.onpointercancel = () => { drag = null; };
  canvas.onpointerleave = () => { if (hover) { hover = null; draw(); } };
  canvas.onwheel = (e) => { e.preventDefault(); zoom(Math.exp(-clamp(e.deltaY, -120, 120) * 0.0016)); };
  const KEYS = { ArrowLeft: () => { cam.yaw -= 0.12; moved(); }, ArrowRight: () => { cam.yaw += 0.12; moved(); }, ArrowUp: () => { cam.pitch = clamp(cam.pitch + 0.1, -1.45, 1.45); moved(); }, ArrowDown: () => { cam.pitch = clamp(cam.pitch - 0.1, -1.45, 1.45); moved(); },
    KeyW: () => slide(0, 0, 0.09), KeyS: () => slide(0, 0, -0.09), KeyA: () => slide(-0.07, 0), KeyD: () => slide(0.07, 0), KeyE: () => slide(0, 0.07), KeyQ: () => slide(0, -0.07), Home: () => zoom(0) };
  canvas.onkeydown = (e) => { if (KEYS[e.code] && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); KEYS[e.code](); } };
  canvas.tabIndex = 0;

  function toggle() { paused = !paused; draw(); wake(); }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  wake();
  return {
    load, zoom, toggle,
    live(files) { active = files; flow(); if (quiet && !reduced.matches && paused === files.size > 0) toggle(); draw(); },
    select(id) { const n = nodes.find((x) => x.id === id) || null; if (n && n !== focus) face(n); focus = n; hover = null; draw(); },
    goTo(name) { const a = areas.find((x) => x.name === name)?.at || nodes.find((n) => n.area === name); if (a) face(a); },
    // Where a thing is on the page, for a test.
    at: (id) => { const n = nodes.find((x) => x.id === id); return n?.s && { ...n.s, front: n.front, yaw: cam.yaw, far: cam.far }; },
    get paused() { return paused; },
    destroy() { gone = true; cancelAnimationFrame(raf); observer.disconnect(); holo?.destroy(); },
  };
}
