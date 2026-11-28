import { CHALLENGES } from '../challenges/index.js';
import { PRESETS, SLIDERS, CALM } from '../sim/conditions.js';
import { analyse } from '../sim/analyse.js';
import { DIAMETERS } from '../sim/truss.js';

const $ = id => document.getElementById(id);
const canvas = $('view'), g = canvas.getContext('2d');
let key = 'bridge', ch = CHALLENGES[key], cond = { ...CALM };
let mode = 'evolve', evolved = null, mine = blank(), picked = null;
let history = [], run = 0, running = false, anim = null, last = null;

function blank() {
  return { nodes: ch.fixed.map(n => ({ ...n })), members: ch.required.map(([a, b]) => ({ a, b, size: 4 })) };
}
const current = () => (mode === 'evolve' ? evolved : mine);

// ---------- worker ----------
const worker = new Worker(new URL('../workers/evolve.js', import.meta.url), { type: 'module' });
worker.onerror = e => { $('warn').textContent = 'The evolution worker failed to load: ' + e.message; };
worker.onmessage = ({ data }) => {
  if (data.run !== run) return;
  evolved = data.design;
  $('gen').textContent = `Generation ${data.generation}`;
  history.push(data.passes ? data.mass : null);
  drawChart();
  if (mode === 'evolve' && !anim) refresh();
};
function setRunning(on) {
  running = on;
  $('pause').disabled = run === 0;
  $('pause').textContent = on || run === 0 ? 'Pause' : 'Resume';
}
function stopEvolution() {
  worker.postMessage({ type: 'pause' });
  run = 0; evolved = null; history = []; $('gen').textContent = '';
  setRunning(false); drawChart();
}
$('start').onclick = () => {
  stopAnim(); stopEvolution();
  run = Date.now();
  worker.postMessage({ type: 'start', run, challenge: key, cond, seed: Number($('seed').value) || 1 });
  setRunning(true);
};
$('pause').onclick = () => {
  worker.postMessage({ type: running ? 'pause' : 'resume' });
  setRunning(!running);
};

// ---------- controls ----------
for (const [k, c] of Object.entries(CHALLENGES)) $('challenge').add(new Option(c.name, k));
PRESETS.forEach((p, i) => $('preset').add(new Option(p.name, i)));
$('preset').add(new Option('Custom', 'custom'));
DIAMETERS.forEach((d, i) => $('size').add(new Option(`${d * 1000} mm`, i, i === 4, i === 4)));
for (const s of SLIDERS) {
  const label = document.createElement('label');
  label.innerHTML = `${s.label}: <span id="v_${s.key}"></span><input type="range" id="s_${s.key}" min="${s.min}" max="${s.max}" step="${s.step}">`;
  $('sliders').append(label);
  label.querySelector('input').oninput = e => {
    cond[s.key] = Number(e.target.value);
    $('preset').value = 'custom';
    $('note').textContent = 'Your own values.';
    changed();
  };
}
function syncSliders() {
  for (const s of SLIDERS) {
    $('s_' + s.key).value = cond[s.key];
    $('v_' + s.key).textContent = `${cond[s.key]} ${s.unit}`;
  }
}
function applyPreset(i) {
  const p = PRESETS[i];
  cond = { ...CALM, ...p.set };
  $('note').textContent = p.note + ' ';
  if (p.source) {
    const a = Object.assign(document.createElement('a'), { href: p.source, textContent: 'Source', target: '_blank', rel: 'noopener' });
    $('note').append(a);
  }
  changed();
}
function changed() { stopAnim(); stopEvolution(); syncSliders(); refresh(); }
$('preset').onchange = e => { if (e.target.value !== 'custom') applyPreset(Number(e.target.value)); };
$('challenge').onchange = e => {
  key = e.target.value; ch = CHALLENGES[key]; mine = blank(); picked = null;
  $('brief').textContent = `${ch.brief} Maximum movement ${ch.limit * 1000} mm.`;
  changed();
};
function setMode(m) {
  mode = m; picked = null; stopAnim();
  if (m === 'build' && running) { worker.postMessage({ type: 'pause' }); setRunning(false); }
  $('modeEvolve').classList.toggle('on', m === 'evolve');
  $('modeBuild').classList.toggle('on', m === 'build');
  $('evolveBar').hidden = m !== 'evolve';
  $('buildBar').hidden = m !== 'build';
  refresh();
}
$('modeEvolve').onclick = () => setMode('evolve');
$('modeBuild').onclick = () => setMode('build');
$('clear').onclick = () => { mine = blank(); picked = null; stopAnim(); refresh(); };

// ---------- geometry ----------
function viewBox() {
  const xs = ch.fixed.map(n => n.x).concat(ch.bounds.x0, ch.bounds.x1);
  const ys = ch.fixed.map(n => n.y).concat(ch.bounds.y0, ch.bounds.y1, ch.groundY);
  const x0 = Math.min(...xs) - 2, x1 = Math.max(...xs) + 2, y0 = Math.min(...ys) - 1, y1 = Math.max(...ys) + 2;
  const k = Math.min(canvas.width / (x1 - x0), canvas.height / (y1 - y0));
  const ox = (canvas.width - k * (x1 - x0)) / 2, oy = (canvas.height - k * (y1 - y0)) / 2;
  return { k, X: x => ox + (x - x0) * k, Y: y => canvas.height - oy - (y - y0) * k,
    x: px => (px - ox) / k + x0, y: py => (canvas.height - oy - py) / k + y0 };
}

canvas.onclick = e => {
  if (mode !== 'build') return;
  stopAnim();
  const r = canvas.getBoundingClientRect(), v = viewBox();
  const px = (e.clientX - r.left) * canvas.width / r.width, py = (e.clientY - r.top) * canvas.height / r.height;
  const near = mine.nodes.findIndex(n => Math.hypot(v.X(n.x) - px, v.Y(n.y) - py) < 16);
  const tool = $('tool').value;
  if (tool === 'joint' && near < 0) {
    const snap = a => Math.round(a * 2) / 2, x = snap(v.x(px)), y = snap(v.y(py));
    const b = ch.bounds;
    if (x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) mine.nodes.push({ x, y });
  } else if (tool === 'member' && near >= 0) {
    if (picked === null) picked = near;
    else {
      if (picked !== near) {
        const i = mine.members.findIndex(m => (m.a === picked && m.b === near) || (m.b === picked && m.a === near));
        const required = ch.required.some(([a, b]) => (a === picked && b === near) || (b === picked && a === near));
        if (i < 0) mine.members.push({ a: picked, b: near, size: Number($('size').value) });
        else if (!required) mine.members.splice(i, 1);
        else mine.members[i].size = Number($('size').value);
      }
      picked = null;
    }
  } else if (tool === 'erase') {
    if (near >= ch.fixed.length) {
      mine.members = mine.members.filter(m => m.a !== near && m.b !== near)
        .map(m => ({ ...m, a: m.a > near ? m.a - 1 : m.a, b: m.b > near ? m.b - 1 : m.b }));
      mine.nodes.splice(near, 1);
    } else if (near < 0) {
      const d = m => {
        const a = mine.nodes[m.a], b = mine.nodes[m.b];
        const ax = v.X(a.x), ay = v.Y(a.y), dx = v.X(b.x) - ax, dy = v.Y(b.y) - ay;
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
        return Math.hypot(ax + t * dx - px, ay + t * dy - py);
      };
      const i = mine.members.findIndex((m, j) => j >= ch.required.length && d(m) < 8);
      if (i >= 0) mine.members.splice(i, 1);
    }
  }
  refresh();
};

// ---------- results ----------
function evaluate(design, frames = false) {
  if (!design) return null;
  // unused joints would make the stiffness matrix singular, so leave them out
  const used = new Set(design.members.flatMap(m => [m.a, m.b]));
  const map = new Map();
  const nodes = design.nodes.filter((n, i) => used.has(i) && map.set(i, map.size));
  const loadsOk = ch.loads.every(l => map.get(l.node) === l.node);
  if (!design.members.length || !loadsOk || ch.fixed.some((_, i) => !used.has(i))) {
    return { res: { stable: false }, design };
  }
  const compact = { nodes, members: design.members.map(m => ({ ...m, a: map.get(m.a), b: map.get(m.b) })) };
  return { res: analyse(compact, ch, cond, { frames }), design: compact };
}
function describe(res) {
  return `${Math.round(res.mass).toLocaleString()} kg, ${res.passes ? 'passes' : 'fails'}`;
}
function refresh() {
  const design = current();
  last = evaluate(design);
  const box = $('result');
  if (!design) box.textContent = 'Press "Start evolving" to breed designs for these conditions.';
  else if (!last.res.stable) box.innerHTML = '<b class="fail">Not stable yet.</b> Connect every marked joint, and triangulate so nothing can fold.';
  else {
    const r = last.res, worst = r.members.reduce((a, b) => (b.util > a.util ? b : a));
    box.innerHTML = `<b class="${r.passes ? 'pass' : 'fail'}">${r.passes ? 'Survives' : 'Fails'}</b><br>
      Steel mass: ${Math.round(r.mass).toLocaleString()} kg<br>
      Hardest-worked member: ${Math.round(r.maxUtil * 100)}% of the limit (${worst.mode}, safety factor 1.5 included)<br>
      Largest joint movement: ${(r.deflection * 1000).toFixed(1)} mm of ${ch.limit * 1000} mm allowed`;
    const other = mode === 'build' ? evaluate(evolved) : evaluate(mine);
    if (other?.res.stable) box.innerHTML += `<br>${mode === 'build' ? 'Evolution' : 'Your design'}: ${describe(other.res)}`;
  }
  const dry = cond.depth > 0 && ch.groundY + cond.depth <= ch.bounds.y0;
  $('warn').textContent = dry ? 'The water stays below this structure, so it has no effect here. Raise the depth to reach it.' : '';
  $('replay').disabled = !last?.res.stable;
  draw(last);
}

// ---------- drawing ----------
function draw(state, disp = null, scale = 0, t = 0) {
  const v = viewBox(), W = canvas.width;
  g.clearRect(0, 0, W, canvas.height);
  const shift = anim?.ground ? anim.ground(t) : 0;
  g.fillStyle = '#d6d3d1';
  g.fillRect(0, v.Y(ch.groundY), W, canvas.height);
  if (key === 'crane') { g.fillRect(0, 0, v.X(0) + shift, canvas.height); }
  if (cond.rain > 0) {
    g.strokeStyle = '#93c5fd'; g.lineWidth = 1;
    for (let i = 0; i < Math.min(220, 20 + cond.rain / 4); i++) {
      const x = (i * 137.5) % W, y = (i * 71.3 + t * 600) % v.Y(ch.groundY);
      g.beginPath(); g.moveTo(x, y); g.lineTo(x - cond.wind / 40, y + 10); g.stroke();
    }
  }
  if (cond.wind > 0) {
    g.fillStyle = '#64748b'; g.font = '16px system-ui';
    g.fillText(`wind ${cond.wind} km/h →`, 14, 26);
  }
  const pos = i => {
    const n = state.design.nodes[i];
    return [v.X(n.x + (disp ? disp[2 * i] * scale : 0)) + shift, v.Y(n.y + (disp ? disp[2 * i + 1] * scale : 0))];
  };
  const design = mode === 'build' ? mine : state?.design;
  if (design) {
    const analysed = state?.res.stable ? state : null;
    const shown = analysed ? analysed.design : design;
    const P = i => (analysed ? pos(i) : [v.X(design.nodes[i].x), v.Y(design.nodes[i].y)]);
    shown.members.forEach((m, i) => {
      const info = analysed?.res.members[i];
      const over = info && info.util > 1;
      g.strokeStyle = !info ? '#64748b' : over ? '#f59e0b'
        : `hsl(${info.force >= 0 ? 224 : 0} 75% ${75 - 35 * info.util}%)`;
      g.lineWidth = 2 + DIAMETERS[m.size] * 22;
      g.setLineDash(over ? [8, 6] : []);
      g.beginPath(); g.moveTo(...P(m.a)); g.lineTo(...P(m.b)); g.stroke();
    });
    g.setLineDash([]);
    // while building, also show joints not yet connected
    const joints = mode === 'build' ? mine.nodes.map(n => [v.X(n.x), v.Y(n.y)]) : shown.nodes.map((_, i) => P(i));
    joints.forEach(([x, y], i) => {
      const n = (mode === 'build' ? mine : shown).nodes[i];
      g.fillStyle = i === picked && mode === 'build' ? '#f59e0b' : '#0f172a';
      if (mode === 'build' || !analysed) { g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); }
      else { g.beginPath(); g.arc(x, y, 3.5, 0, 7); g.fill(); }
      if (n.support) { g.beginPath(); g.moveTo(x, y); g.lineTo(x - 11, y + 17); g.lineTo(x + 11, y + 17); g.fill(); }
    });
  } else {
    g.fillStyle = '#0f172a';
    for (const n of ch.fixed) { g.beginPath(); g.arc(v.X(n.x), v.Y(n.y), 5, 0, 7); g.fill(); }
  }
  g.fillStyle = '#b91c1c'; g.font = '14px system-ui';
  for (const l of ch.loads) {
    const n = ch.fixed[l.node], x = v.X(n.x) + shift, y = v.Y(n.y);
    g.fillText(`↓${-l.fy / 1000} kN`, x - 22, y - 10);
  }
  if (cond.depth > 0) {
    const top = v.Y(ch.groundY + cond.depth);
    g.fillStyle = 'rgba(59,130,246,.22)';
    g.beginPath(); g.moveTo(0, canvas.height);
    for (let x = 0; x <= W; x += 12) g.lineTo(x, top + (cond.flow ? Math.sin(x / 35 - t * cond.flow * 2) * 4 : 0));
    g.lineTo(W, canvas.height); g.fill();
  }
  if (disp && scale > 1) { g.fillStyle = '#475569'; g.fillText(`movement drawn ×${Math.round(scale)}`, W - 170, 22); }
}

function stopAnim() { if (anim) cancelAnimationFrame(anim.id); anim = null; }
$('replay').onclick = () => {
  stopAnim();
  if (running) { worker.postMessage({ type: 'pause' }); setRunning(false); }
  const state = evaluate(current(), true);
  if (!state?.res.stable) return;
  const { res } = state, v = viewBox();
  const scale = Math.max(1, Math.min(200, 25 / v.k / (res.deflection || 1)));
  const dt = Math.min(0.02, 1 / (cond.freq * 25)) * 3;
  const seconds = res.history.length ? res.history.length * dt : 3;
  anim = { id: 0, ground: null };
  if (cond.pga > 0) anim.ground = t => Math.sin(2 * Math.PI * cond.freq * t) * cond.pga * 14;
  const start = performance.now();
  const frame = now => {
    const t = (now - start) / 1000;
    if (t >= seconds) { stopAnim(); draw(state, res.u, scale); return; }
    const disp = res.history.length ? res.history[Math.min(res.history.length - 1, Math.floor(t / dt))]
      : res.u.map(x => x * Math.min(1, t / 1.5));
    draw(state, disp, scale, t);
    anim.id = requestAnimationFrame(frame);
  };
  anim.id = requestAnimationFrame(frame);
};

function drawChart() {
  const c = $('chart'), x = c.getContext('2d');
  x.clearRect(0, 0, c.width, c.height);
  const vals = history.filter(m => m !== null);
  x.font = '13px system-ui'; x.fillStyle = '#475569';
  if (!vals.length) { x.fillText(history.length ? 'No passing design yet.' : 'Nothing to chart yet.', 14, 24); return; }
  const max = Math.max(...vals);
  x.strokeStyle = '#1d4ed8'; x.lineWidth = 2; x.beginPath();
  let pen = false;
  history.forEach((m, i) => {
    if (m === null) { pen = false; return; }
    const px = 10 + i / Math.max(1, history.length - 1) * (c.width - 20), py = c.height - 10 - m / max * (c.height - 40);
    pen ? x.lineTo(px, py) : x.moveTo(px, py);
    pen = true;
  });
  x.stroke();
  x.fillText(`start of passing designs: ${Math.round(vals[0]).toLocaleString()} kg   now: ${Math.round(vals.at(-1)).toLocaleString()} kg`, 14, 18);
}

$('challenge').onchange({ target: { value: 'bridge' } });
applyPreset(0);
drawChart();
