// The brain in three dimensions: its volume (WebGL), and over it the files, the notes and the requests with their links.
import { positions } from './brain-data.js';
import { brainShape, random } from './brain-shape.js';

const MAX = 2000; // things shown
const SPOTS = 8; // places lit by an agent at work
const HOME = { yaw: 0.62, pitch: 0.2, far: 3, x: 0, y: 0, z: 0 };
const [NEAR, FAR] = [0.02, 20];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const VERTEX = `#version 300 es
in vec3 p; in vec3 n; in float f; uniform mat4 m; out vec3 at; out vec3 up; out float fold;
void main() { at = p; up = n; fold = f; gl_Position = m * vec4(p, 1.); }`;
const PIXEL = `#version 300 es
precision highp float;
in vec3 at; in vec3 up; in float fold; uniform vec3 eye; uniform float within; uniform vec4 spots[${SPOTS}]; out vec4 color;
void main() {
  vec3 v = normalize(eye - at), n = normalize(up);
  if (within > .5 && abs(at.z) < .11) discard;
  float inside = max(within, step(dot(n, v), -.4));
  if (inside > .5) n = -n;
  float light = max(dot(n, normalize(v + vec3(.15, .8, .1))), 0.), edge = pow(1. - max(dot(n, v), 0.), 2.4);
  vec3 body = mix(vec3(.36, .37, .41), vec3(.1, .1, .115), fold);
  vec3 c = body * (.16 + .78 * light * light) + edge * vec3(.3, .31, .35) + fold * vec3(.13, .045, .015);
  c *= 1. - .35 * inside;
  for (int i = 0; i < ${SPOTS}; i++) { vec3 d = at - spots[i].xyz; c += spots[i].w * exp(-dot(d, d) * 26.) * vec3(.95, .42, .18); }
  color = vec4(c, 1.);
}`;

function volume(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: true, premultipliedAlpha: true });
  if (!gl) return null;
  const { points, normals, folds, faces } = brainShape();
  const program = gl.createProgram();
  for (const [kind, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, PIXEL]]) {
    const s = gl.createShader(kind);
    gl.shaderSource(s, text);
    gl.compileShader(s);
    gl.attachShader(program, s);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  for (const [name, data, size] of [['p', points, 3], ['n', normals, 3], ['f', folds, 1]]) {
    const at = gl.getAttribLocation(program, name);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, size, gl.FLOAT, false, 0, 0);
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, faces, gl.STATIC_DRAW);
  gl.enable(gl.DEPTH_TEST);
  const [m, eye, spots, within] = ['m', 'eye', 'spots', 'within'].map((x) => gl.getUniformLocation(program, x));
  return {
    draw(matrix, from, lit, inside) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix4fv(m, false, matrix);
      gl.uniform3fv(eye, from);
      gl.uniform4fv(spots, lit);
      gl.uniform1f(within, Number(inside));
      gl.drawElements(gl.TRIANGLES, faces.length, gl.UNSIGNED_INT, 0);
    },
    // A lost page keeps its graphics card's memory until this.
    destroy() { gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
}

// back: the canvas of the volume. canvas: the one drawn over it, that takes the mouse. quiet: still until an agent works.
export function cortex(back, canvas, tag, { onPick, onArea, onZoom, quiet = false }) {
  const ctx = canvas.getContext('2d');
  let solid = volume(back); // null without a graphics card: points then
  back.addEventListener('webglcontextlost', () => { solid = null; if (paused) draw(); });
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
    draw();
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
  function sign(text, x, y, color, border) {
    const wide = ctx.measureText(text).width + 14;
    const box = { x: x - wide / 2, y: y - 10, w: wide, h: 20 };
    ctx.beginPath();
    ctx.roundRect(box.x, box.y, box.w, box.h, 6);
    ctx.fillStyle = '#18191bd9';
    ctx.fill();
    if (border) { ctx.strokeStyle = border; ctx.lineWidth = 1; ctx.stroke(); }
    ctx.fillStyle = color;
    ctx.fillText(text, x, y + 0.5);
    return box;
  }

  function draw() {
    if (!w || !h || gone) return;
    look();
    const pulse = 0.5 + 0.5 * Math.sin(clock * 0.004);
    const working = nodes.filter((n) => active.has(n.id) && (!filter || n.group === filter));
    if (solid) {
      const lit = new Float32Array(SPOTS * 4);
      working.slice(0, SPOTS).forEach((n, i) => lit.set([n.x, n.y, n.z, 0.35 + 0.35 * pulse], i * 4));
      solid.draw(matrix(), view.eye, lit, view.inside);
    }
    ctx.clearRect(0, 0, w, h);
    if (!solid) for (const p of surface) { const s = see(p); if (s) { ctx.fillStyle = inFront(p) ? '#c3c6cb80' : '#c3c6cb1f'; ctx.fillRect(s.x, s.y, 1.6, 1.6); } }
    for (const n of nodes) { n.s = see(n); n.front = inFront(n); n.k = n.s ? clamp(2.6 / n.s.depth, 0.6, 3) : 0; }
    // The links go through the brain, those of the thing looked at stand out.
    const chosen = hover || focus;
    const line = (list, color, width) => {
      ctx.beginPath();
      for (const [a, b] of list) if (a.s && b.s) { ctx.moveTo(a.s.x, a.s.y); ctx.lineTo(b.s.x, b.s.y); }
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
    };
    line(edges.filter(([a, b]) => a.front && b.front), chosen ? '#ededeb1a' : '#ededeb3d', 0.8);
    line(edges.filter(([a, b]) => !(a.front && b.front)), '#ededeb12', 0.7);
    for (const pass of [false, true]) {
      for (const n of nodes) {
        if (!n.s || n.front !== pass) continue;
        ctx.globalAlpha = filter && n.group !== filter ? 0.08 : n.front ? 1 : 0.2;
        if (n.front) disc(n.s.x, n.s.y, n.r * n.k + 1.3, '#121315');
        disc(n.s.x, n.s.y, n.r * n.k, n.color);
      }
    }
    ctx.globalAlpha = 1;
    if (chosen?.s) {
      line(edges.filter(([a, b]) => a === chosen || b === chosen), '#ff935fd0', 1.4);
      for (const n of chosen.near || []) { const o = nodes.find((x) => x.id === n.id); if (o?.s) disc(o.s.x, o.s.y, o.r * o.k + 1, o.color); }
      disc(chosen.s.x, chosen.s.y, chosen.r * chosen.k + 4, '#ededeb');
      disc(chosen.s.x, chosen.s.y, chosen.r * chosen.k + 2, chosen.color);
    }
    ctx.font = '600 12px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // Two names never cover each other: the agents at work go first.
    const boxes = [];
    const write = (n, text, color, border) => {
      const wide = ctx.measureText(text).width + 14;
      const [x, y] = [n.s.x, n.s.y - n.r * n.k - 17];
      if (boxes.some((o) => Math.abs(o.x + o.w / 2 - x) < (o.w + wide) / 2 + 4 && Math.abs(o.y + 10 - y) < 23)) return null;
      const box = sign(text, x, y, color, border);
      boxes.push(box);
      return box;
    };
    for (const n of working) {
      if (!n.s) continue;
      ctx.beginPath();
      ctx.arc(n.s.x, n.s.y, n.r * n.k + 5 + pulse * 4, 0, Math.PI * 2);
      ctx.strokeStyle = '#ff935f';
      ctx.globalAlpha = n.front ? 1 : 0.4;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.globalAlpha = 1;
      if (n !== chosen) write(n, `${[...active.get(n.id)].join(', ')} · ${n.name}`, '#ffd0b8', '#f26b2e');
    }
    for (const a of areas) a.box = a.at.front && a.at.s && a.at !== chosen && !quiet ? write(a.at, a.name, '#ededeb', '#ffffff24') : null;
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
      if (goal) {
        let left = 0;
        for (const k of Object.keys(goal)) { const d = goal[k] - cam[k]; cam[k] += reduced.matches ? d : d * Math.min(1, dt * 0.008); left += Math.abs(goal[k] - cam[k]); }
        if (left < 0.004) goal = null;
        said();
      } else if (!paused && !drag && !hover && !focus && t - touched > 3000) cam.yaw += dt * 0.00009;
      draw();
    }
    if (!paused || goal) wake();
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
    live(files) { active = files; if (quiet && !reduced.matches && paused === files.size > 0) toggle(); draw(); },
    select(id) { const n = nodes.find((x) => x.id === id) || null; if (n && n !== focus) face(n); focus = n; hover = null; draw(); },
    goTo(name) { const a = areas.find((x) => x.name === name)?.at || nodes.find((n) => n.area === name); if (a) face(a); },
    // Where a thing is on the page, for a test.
    at: (id) => { const n = nodes.find((x) => x.id === id); return n?.s && { ...n.s, front: n.front, yaw: cam.yaw, far: cam.far }; },
    get paused() { return paused; },
    destroy() { gone = true; cancelAnimationFrame(raf); observer.disconnect(); solid?.destroy(); },
  };
}
