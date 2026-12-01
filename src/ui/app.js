import { CHALLENGES, withDuty } from '../challenges/index.js';
import { createTraffic, totalTonnes, TRAFFIC_PRESETS } from '../sim/traffic.js';
import { PRESETS, SLIDERS, CALM } from '../sim/conditions.js';
import { analyse, analyseCalm, timeStep } from '../sim/analyse.js';
import { eventEffect } from './effect.js';
import { DIAMETERS } from '../sim/truss.js';
import { createRenderer, drawChart } from './render.js';
import { SHAPES, fix, looseJoints } from './assist.js';
import { simulate, RAMP, SNAPPED, BUCKLED } from '../sim/dynamics.js';
import { createParticles } from './particles.js';
import { loadDesign, saveDesign } from './storage.js';

const $ = id => document.getElementById(id);
let duty = 1;
const canvas = $('view');
const renderer = createRenderer(canvas);
const MAX_JOINTS = 30;

let key = 'bridge', ch = CHALLENGES[key], cond = { ...CALM }, preset = 0;
let mode = 'evolve', tool = 'draw';
let evolved = null, evolvedFor = '', history = [], generation = 0, lineage = 1, run = 0, running = false;
let mine, undoStack = [], picked = null, pointer = null, drag = null;
let shaped = null;
let state = null, anim = null, snapshots = [], bestMass = Infinity;
const particles = createParticles();

const clone = d => structuredClone(d);
const blank = () => ({ nodes: ch.fixed.map(n => ({ ...n })), members: ch.required.map(([a, b]) => ({ a, b, size: 4 })) });
const current = () => (mode === 'evolve' ? evolved : mine);
const condName = () => (preset === null ? 'your own conditions' : preset === 0 ? 'a calm day' : `the ${PRESETS[preset].name} preset`);

// ---------- evolution worker ----------
let worker, workerFailed = '', painting = 0;
function makeWorker() {
  worker = new Worker(new URL('../workers/evolve.js', import.meta.url), { type: 'module' });
  worker.onerror = () => {
    workerFailed = 'Evolution could not run. Check your connection and reload the page, or try an up-to-date Chrome, Edge, Safari or Firefox.';
    run = 0;
    setRunning(false);
    hints();
  };
  worker.onmessage = ({ data }) => {
    if (data.run !== run) return;
    evolved = data.design;
    generation = data.generation;
    lineage = data.lineage;
    history.push(data.passes ? data.mass : null);
    // keep a snapshot whenever a passing design gets noticeably lighter, for the time-lapse
    if (data.passes && data.mass < bestMass * 0.985) {
      bestMass = data.mass;
      snapshots.push({ design: data.design, generation: data.generation, mass: data.mass });
      if (snapshots.length > 160) snapshots = snapshots.filter((_, i) => i % 2 === 0 || i > 150);
    }
    $('lapse').disabled = $('copy').disabled = false;
    // generations can arrive faster than the screen redraws, so draw at most once per frame
    painting ||= requestAnimationFrame(() => {
      painting = 0;
      drawChart($('chart'), history);
      describeChart();
      showGeneration();
      if (mode === 'evolve' && !anim) refresh();
    });
  };
}
makeWorker();
function showGeneration() {
  $('gen').textContent = generation.toLocaleString();
  $('status').textContent = run === 0 ? 'Not started' : running ? (lineage > 1 ? `Evolving… family ${lineage}` : 'Evolving…') : generation ? 'Paused' : 'Starting…';
}
function setRunning(on) {
  running = on;
  $('pause').disabled = run === 0;
  $('pause').textContent = on || run === 0 ? 'Pause' : 'Resume';
  $('start').textContent = run === 0 ? 'Start evolving' : 'Restart';
  showGeneration();
}
const pause = () => { if (running) { worker.postMessage({ type: 'pause' }); setRunning(false); } };
function resetEvolution() {
  // a fresh worker drops any slow generation still being computed
  if (run) { worker.terminate(); makeWorker(); }
  run = 0; evolved = null; evolvedFor = ''; history = []; generation = 0; lineage = 1;
  snapshots = []; bestMass = Infinity;
  $('lapse').disabled = $('copy').disabled = true;
  setRunning(false);
  drawChart($('chart'), history);
  describeChart();
}
function describeChart() {
  const best = history.filter(m => m !== null).at(-1);
  $('chart').setAttribute('aria-label', best === undefined ? 'Chart of steel mass by generation. No passing design yet.'
    : `Chart of steel mass by generation. Lightest passing design is ${Math.round(best).toLocaleString()} kg at generation ${generation.toLocaleString()}.`);
}
$('start').onclick = () => {
  stopAnim();
  // a worker that failed to load is dead, so try again with a new one
  if (workerFailed) { workerFailed = ''; worker.terminate(); makeWorker(); }
  resetEvolution();
  run = Date.now();
  evolvedFor = condName();
  const seed = Math.min(4294967295, Math.max(1, Math.floor(Number($('seed').value)) || 1));
  $('seed').value = seed;
  worker.postMessage({ type: 'start', run, challenge: key, duty, cond: { ...cond }, seed });
  setRunning(true);
  refresh();
};
$('pause').onclick = () => {
  stopAnim();
  worker.postMessage({ type: running ? 'pause' : 'resume' });
  setRunning(!running);
  refresh();
};

// ---------- challenge, presets, sliders ----------
const ICONS = {
  bridge: 'M3 28h48M3 28l12-14h24l12 14M15 14l6 14 6-14 6 14 6-14',
  tower: 'M18 36L24 3h6l6 33M21 20l14 16M33 20L19 36M22 12l11 8M32 12l-11 8',
  crane: 'M6 3v33M6 8h44L6 28M20 8v15M34 8v8M50 8v10',
};
for (const [k, c] of Object.entries(CHALLENGES)) {
  const b = document.createElement('button');
  b.dataset.key = k;
  b.innerHTML = `<svg viewBox="0 0 54 40" aria-hidden="true"><path d="${ICONS[k]}"/></svg><span><b>${c.name}</b><small>${c.brief}</small></span>`;
  b.onclick = () => selectChallenge(k);
  $('challenges').append(b);
}
const SHORT = ['Calm day', 'Tsunami 2004', 'Haiyan 2013', 'Mumbai 2005', 'Bhuj quake 2001', 'Ahmedabad 2001'];
PRESETS.forEach((p, i) => {
  const b = document.createElement('button');
  b.textContent = SHORT[i] ?? p.name;
  b.title = p.name;
  b.onclick = () => applyPreset(i);
  $('presets').append(b);
});
const GROUPS = [['Wind and rain', ['wind', 'rain']], ['Water', ['depth', 'flow']], ['Earthquake', ['pga', 'freq', 'duration']]];
for (const [title, keys] of GROUPS) {
  const set = document.createElement('fieldset');
  set.innerHTML = `<legend>${title}</legend>`;
  for (const k of keys) {
    const s = SLIDERS.find(x => x.key === k);
    const label = document.createElement('label');
    label.className = 'slider';
    label.innerHTML = `${s.label.replace('Shaking (peak ground acceleration)', 'Peak ground acceleration')} <output id="v_${k}"></output><input type="range" id="s_${k}" min="${s.min}" max="${s.max}" step="${s.step}">`;
    set.append(label);
    label.querySelector('input').setAttribute('aria-label', label.firstChild.textContent.trim());
    label.querySelector('input').oninput = e => {
      cond[k] = Number(e.target.value);
      preset = null;
      conditionsChanged();
    };
  }
  $('sliders').append(set);
}
function syncControls() {
  for (const s of SLIDERS) {
    $('s_' + s.key).value = cond[s.key];
    $('v_' + s.key).textContent = `${cond[s.key]} ${s.unit}`;
  }
  const off = { rain: !ch.deck.length, flow: !cond.depth, freq: !cond.pga, duration: !cond.pga };
  for (const [k, v] of Object.entries(off)) $('s_' + k).parentElement.classList.toggle('off', v);
  [...$('presets').children].forEach((b, i) => b.setAttribute('aria-pressed', i === preset));
  [...$('challenges').children].forEach(b => b.setAttribute('aria-pressed', b.dataset.key === key));
  const note = $('note');
  note.textContent = preset === null ? 'Your own values.' : `${PRESETS[preset].name}. ${PRESETS[preset].note} `;
  if (preset !== null && PRESETS[preset].source) {
    note.append(Object.assign(document.createElement('a'), { href: PRESETS[preset].source, textContent: 'Source', target: '_blank', rel: 'noopener' }));
  }
}
function applyPreset(i) {
  preset = i;
  cond = { ...CALM, ...PRESETS[i].set };
  conditionsChanged();
}
// Keep the evolved design on screen so it can be tested against the new conditions.
let pending = 0;
function conditionsChanged() {
  stopAnim();
  pause();
  syncControls();
  cancelAnimationFrame(pending);
  pending = requestAnimationFrame(refresh);
}
function selectChallenge(k) {
  stopAnim();
  key = k; ch = withDuty(CHALLENGES[k], duty);
  $('dutyBox').hidden = $('driveBtn').hidden = k !== 'bridge';
  if (k !== 'bridge') showDrive(false);
  mine = loadDesign(k, ch) ?? blank(); undoStack = []; picked = null; resetKeys(); $('undo').disabled = true;
  syncShapes();
  resetEvolution();
  syncControls();
  refresh();
}

$('duty').onchange = e => {
  duty = Number(e.target.value);
  stopAnim(); pause();
  ch = withDuty(CHALLENGES[key], duty);
  evolvedFor = evolved ? 'a different bridge load' : evolvedFor;
  refresh();
};

// ---------- drive ----------
let plan = { ...TRAFFIC_PRESETS.light };
const DRIVE = [
  ['cyclist', 'Cyclists', 0, 20, 1, ''], ['motorbike', 'Motorbikes', 0, 20, 1, ''], ['car', 'Cars', 0, 20, 1, ''], ['truck', 'Trucks', 0, 10, 1, ''],
  ['truckTonnes', 'Each truck weighs', 10, 60, 1, ' t'], ['speed', 'Speed', 5, 90, 5, ' km/h'], ['gap', 'Gap between vehicles', 1, 20, 1, ' m'], ['lanes', 'Lanes loaded', 1, 2, 1, ''],
];
for (const [k, label, min, max, step] of DRIVE) {
  const el = document.createElement('label');
  el.className = 'slider';
  el.innerHTML = `${label} <output id="d_${k}"></output><input type="range" id="r_${k}" min="${min}" max="${max}" step="${step}">`;
  $('driveSliders').append(el);
  el.querySelector('input').setAttribute('aria-label', label);
  el.querySelector('input').oninput = e => { stopAnim(); plan[k] = Number(e.target.value); plan.label = 'Custom'; syncDrive(); refresh(); };
}
for (const preset of Object.values(TRAFFIC_PRESETS)) {
  const b = document.createElement('button');
  b.textContent = preset.label;
  b.onclick = () => { stopAnim(); plan = { ...preset }; syncDrive(); refresh(); };
  $('trafficPresets').append(b);
}
function syncDrive() {
  for (const [k, , , , , unit] of DRIVE) { $('r_' + k).value = plan[k]; $('d_' + k).textContent = plan[k] + unit; }
  [...$('trafficPresets').children].forEach(b => b.setAttribute('aria-pressed', b.textContent === plan.label));
  $('driveInfo').textContent = `${totalTonnes(plan).toFixed(1)} t of traffic in total. This bridge is built to carry about ${20 * duty} t at once.`;
}
function showDrive(on) {
  $('drivePanel').hidden = !on;
  $('driveBtn').setAttribute('aria-expanded', on);
}
$('driveBtn').onclick = () => { stopAnim(); showDrive($('drivePanel').hidden); syncDrive(); refresh(); };

function drive() {
  if (anim) { stopAnim(); syncDrive(); refresh(); return; }
  pause();
  picked = null;
  state = evaluate(current());
  if (!state?.res.stable) { $('driveInfo').textContent = 'Build or evolve a stable bridge first.'; return; }
  if (!plan.cyclist && !plan.motorbike && !plan.car && !plan.truck) { $('driveInfo').textContent = 'Add at least one vehicle.'; return; }
  const { design } = state;
  const traffic = createTraffic(design, ch, cond, plan);
  const road = { ...ch, loads: [], pad: 6 };
  const rate = () => Number($('rate').value);
  const disp = new Float64Array(design.nodes.length * 2);
  let done = 0, owed = 0, last = null, scale = 8, seen = 0, status = traffic.status();
  const landed = new Set();
  $('go').textContent = 'Stop';
  $('tip').textContent = 'Traffic is on its way…';
  canvas.scrollIntoView({ block: 'nearest' });
  animate((t, elapsed) => {
    owed += last === null ? 1 : Math.min(0.1, elapsed - last) * 60 * (status.crashed ? 1 : rate());
    last = elapsed;
    for (; owed >= 1 && !status.finished; owed--) { status = traffic.step(); done++; }
    const damaged = status.crashed || status.failed || status.yielded;
    if (damaged) scale += (1 - scale) * (status.crashed ? 1 : 0.15);
    design.nodes.forEach((n, i) => { disp[2 * i] = status.positions[2 * i] - n.x; disp[2 * i + 1] = status.positions[2 * i + 1] - n.y; });
    const view = renderer.view(road);
    for (; seen < status.events.length; seen++) {
      const m = design.members[status.events[seen].member];
      particles.burst(view.X((status.positions[2 * m.a] + status.positions[2 * m.b]) / 2), view.Y((status.positions[2 * m.a + 1] + status.positions[2 * m.b + 1]) / 2 * scale), '#ffb020');
    }
    for (const v of status.vehicles) {
      v.drawY = v.falling ? v.y : v.y * scale;
      if (v.landed && !landed.has(v)) { landed.add(v); particles.burst(view.X(v.x - v.length / 2), view.Y(ch.groundY), cond.depth ? '#6f9bff' : '#a8946f', 30); }
    }
    renderer.draw({ ch: road, key, cond, t: done / 60, ramp: Math.min(1, done / 60 / RAMP), design, res: state.res, member: status.states,
      disp, scale, particles, vehicles: status.vehicles, road: true,
      ground: cond.pga && done / 60 < cond.duration ? Math.sin(2 * Math.PI * cond.freq * done / 60) * cond.pga * 10 : 0 });
    $('driveInfo').textContent = `On the bridge: ${status.onBridge.toFixed(1)} t · Peak: ${status.peak.toFixed(1)} t · Crossed: ${status.crossed} of ${status.total}`;
    $('tip').textContent = status.crashed ? 'The bridge is giving way!' : status.failed ? `${status.failed} beams have failed.` : status.yielded ? `${status.yielded} beams are stretching.` : 'Traffic is crossing…';
    return status.finished;
  }, () => {
    const s = status;
    const text = s.crashed ? `Collapsed with up to ${s.peak.toFixed(1)} t on it. ${s.fallen} vehicle${s.fallen === 1 ? '' : 's'} went down with it, ${s.crossed} of ${s.total} got across.`
      : s.failed ? `All ${s.total} got across, but ${s.failed} beam${s.failed > 1 ? 's' : ''} failed. Peak ${s.peak.toFixed(1)} t.`
      : s.yielded ? `All ${s.total} got across, but ${s.yielded} beam${s.yielded > 1 ? 's' : ''} stretched permanently. Peak ${s.peak.toFixed(1)} t.`
      : `All ${s.total} got across safely. Peak ${s.peak.toFixed(1)} t.`;
    const overDesign = (s.crashed || s.failed || s.yielded) && s.peak > 20 * duty;
    const advice = !overDesign ? '' : s.peak > 140 ? ' That is beyond even the heavy duty setting.'
      : ` This bridge is built for about ${20 * duty} t. For more, raise “Bridge built to carry”, then evolve again or press Fix it in Build your own.`;
    $('driveInfo').textContent = text + advice;
    $('tip').textContent = text;
  });
}
$('go').onclick = drive;

// ---------- modes and tools ----------
function setMode(m) {
  stopAnim();
  if (m === 'build') pause();
  mode = m; picked = null; pointer = null; resetKeys();
  $('modeEvolve').setAttribute('aria-pressed', m === 'evolve');
  $('modeBuild').setAttribute('aria-pressed', m === 'build');
  $('evolveBar').hidden = m !== 'evolve';
  $('buildBar').hidden = $('shapeBar').hidden = m !== 'build';
  canvas.classList.toggle('build', m === 'build');
  if (m === 'build') {
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'application');
    canvas.setAttribute('aria-describedby', 'kbdHelp');
  } else {
    canvas.removeAttribute('tabindex');
    canvas.setAttribute('role', 'img');
    canvas.removeAttribute('aria-describedby');
  }
  $('kbdHint').hidden = m !== 'build';
  refresh();
}
$('modeEvolve').onclick = () => setMode('evolve');
$('modeBuild').onclick = () => setMode('build');
function setTool(t) {
  tool = t; picked = null; kfrom = null; held = null;
  $('toolDraw').setAttribute('aria-pressed', t === 'draw');
  $('toolMove').setAttribute('aria-pressed', t === 'move');
  $('toolErase').setAttribute('aria-pressed', t === 'erase');
  refresh();
}
$('toolDraw').onclick = () => setTool('draw');
$('toolErase').onclick = () => setTool('erase');
$('toolMove').onclick = () => setTool('move');
DIAMETERS.forEach((d, i) => $('size').add(new Option(`${Math.round(d * 1000)} mm`, i, i === 5, i === 5)));
function remember(snapshot = clone(mine)) {
  shaped = null;
  undoStack.push(snapshot);
  if (undoStack.length > 100) undoStack.shift();
  $('undo').disabled = false;
}
function undo() {
  if (!undoStack.length) return;
  stopAnim();
  mine = undoStack.pop(); picked = null; shaped = null; kfrom = null; held = null;
  $('undo').disabled = !undoStack.length;
  refresh();
}
$('undo').onclick = undo;
$('clear').onclick = () => { stopAnim(); remember(); mine = blank(); picked = null; kfrom = null; held = null; refresh(); };
$('fix').onclick = () => {
  stopAnim();
  picked = null;
  const out = fix(mine, ch, cond);
  if (!out) { refresh(); flash('Add a joint or two away from the marked points first, or pick a shape.'); return; }
  const changed = JSON.stringify(out.design) !== JSON.stringify(mine);
  if (changed) { remember(); mine = out.design; }
  refresh();
  flash(!out.passes ? 'Braced and thickened, but it still fails here. Try another shape or height.'
    : changed ? 'Fixed: braces added and weak beams thickened. Undo brings yours back.' + lighterShape(out.design) : 'Nothing to fix: it already passes.');
};

// ---------- ready-made shapes ----------
const heightNow = () => Number($('height').value);
// Fix it only braces the joints it is given, which can be wasteful. Say so when a ready-made shape is far lighter.
function lighterShape(design) {
  const shape = SHAPES[key][0];
  const other = fix(shape.make(ch, heightNow()), ch, cond);
  if (!other?.passes) return '';
  const ours = evaluate(design).res.mass, theirs = evaluate(other.design).res.mass;
  return ours > 1.4 * theirs ? ` It is heavy, though: the ${shape.name} shape needs about ${kg(theirs)}, this one ${kg(ours)}.` : '';
}
function useShape(shape) {
  const made = shape.make(ch, heightNow());
  mine = fix(made, ch, cond)?.design ?? made;
  picked = null;
  refresh();
}
function syncShapes() {
  shaped = null;
  $('heightBox').hidden = key !== 'bridge';
  $('shapes').replaceChildren(...SHAPES[key].map((shape, i) => {
    const b = Object.assign(document.createElement('button'), { textContent: shape.name, id: i ? '' : 'starter' });
    b.onclick = () => { stopAnim(); remember(); shaped = shape; useShape(shape); };
    return b;
  }));
}
$('height').oninput = () => {
  $('heightOut').textContent = `${heightNow()} m`;
  // reshape only while the design is still exactly the ready-made one
  if (shaped) { stopAnim(); useShape(shaped); }
};
$('helpBtn').onclick = () => {
  $('help').hidden = !$('help').hidden;
  $('helpBtn').setAttribute('aria-expanded', !$('help').hidden);
};
$('copy').onclick = () => {
  if (!evolved) return;
  stopAnim(); remember(); mine = clone(evolved); setMode('build');
};
$('lapse').onclick = timelapse;
addEventListener('keydown', e => {
  if (e.target.matches('input,select,button,summary,a')) return;
  if (e.target === canvas && mode === 'build' && buildKey(e)) { e.preventDefault(); return; }
  if (e.code === 'Space' && !$('replay').disabled) { e.preventDefault(); replay(); return; }
  if (mode !== 'build') return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
  else if (e.key === 'Escape') {
    if (held) { Object.assign(mine, held.before); held = null; }
    picked = null; kfrom = null; refresh();
  }
});

// ---------- drawing your own ----------
const at = e => {
  const r = canvas.getBoundingClientRect();
  return { px: e.clientX - r.left, py: e.clientY - r.top };
};
const nearJoint = ({ px, py }, skip = -1) => {
  const v = renderer.view(ch);
  let best = -1, dist = 22;
  mine.nodes.forEach((n, i) => {
    const d = Math.hypot(v.X(n.x) - px, v.Y(n.y) - py);
    if (i !== skip && d < dist) { best = i; dist = d; }
  });
  return best;
};
const snapPoint = ({ px, py }) => {
  const v = renderer.view(ch), b = ch.bounds;
  const x = Math.round(v.x(px) * 2) / 2, y = Math.round(v.y(py) * 2) / 2;
  return x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1 ? { x, y } : null;
};
const nearBeam = ({ px, py }) => {
  const v = renderer.view(ch);
  let best = -1, dist = 10;
  mine.members.forEach((m, i) => {
    const a = mine.nodes[m.a], b = mine.nodes[m.b];
    const ax = v.X(a.x), ay = v.Y(a.y), dx = v.X(b.x) - ax, dy = v.Y(b.y) - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    const d = Math.hypot(ax + t * dx - px, ay + t * dy - py);
    if (d < dist) { best = i; dist = d; }
  });
  return best;
};
const same = (m, a, b) => (m.a === a && m.b === b) || (m.a === b && m.b === a);
function connect(a, b) {
  if (a === b) return;
  const size = Number($('size').value);
  const found = mine.members.find(m => same(m, a, b));
  if (!found) mine.members.push({ a, b, size });
  else found.size = size;
}
function erase(p) {
  const j = nearJoint(p);
  eraseItem(j, j >= ch.fixed.length ? -1 : nearBeam(p));
}
function eraseItem(j, i) {
  if (j >= ch.fixed.length) {
    remember();
    mine.members = mine.members.filter(m => m.a !== j && m.b !== j)
      .map(m => ({ ...m, a: m.a > j ? m.a - 1 : m.a, b: m.b > j ? m.b - 1 : m.b }));
    mine.nodes.splice(j, 1);
  } else {
    if (i < 0) return;
    const m = mine.members[i];
    if (ch.required.some(([a, b]) => same(m, a, b))) { flash('That beam is the deck, so it has to stay.'); return; }
    remember();
    mine.members.splice(i, 1);
  }
}
function flash(text) { $('tip').textContent = text; }
// What a press at p would attach to: an existing joint, or a new grid point.
function target(p) {
  const j = nearJoint(p);
  if (j >= 0) return { j, ...mine.nodes[j] };
  const point = snapPoint(p);
  return point && { j: mine.nodes.findIndex(n => n.x === point.x && n.y === point.y), ...point };
}
// Dragging draws a whole beam, adding joints at either end as needed.
function drawBeam(from, to) {
  join(target(from), target(to));
}
function join(a, b) {
  picked = null;
  if (!a || !b) { refresh(); flash('Stay inside the dotted build area.'); return; }
  if (a.x === b.x && a.y === b.y) { refresh(); return; }
  if (mine.nodes.length + (a.j < 0) + (b.j < 0) > MAX_JOINTS) { refresh(); flash(`The limit is ${MAX_JOINTS} joints.`); return; }
  remember();
  const add = t => (t.j >= 0 ? t.j : mine.nodes.push({ x: t.x, y: t.y }) - 1);
  connect(add(a), add(b));
  refresh();
}
function ghostBeam() {
  if (mode !== 'build' || tool !== 'draw' || !pointer) return null;
  const from = drag?.moved ? target(drag.start) : picked !== null ? mine.nodes[picked] : null;
  const to = from && target(pointer);
  return to ? { from: { x: from.x, y: from.y }, to: { x: to.x, y: to.y } } : null;
}
// ---------- building from the keyboard ----------
// A cursor moves on the same half-metre grid the pointer snaps to.
let kcursor = null, kfrom = null, held = null;
function resetKeys() { kcursor = null; kfrom = null; held = null; }
const jointAt = ({ x, y }) => mine.nodes.findIndex(n => n.x === x && n.y === y);
const inBounds = ({ x, y }) => x >= ch.bounds.x0 && x <= ch.bounds.x1 && y >= ch.bounds.y0 && y <= ch.bounds.y1;
function startCursor() {
  const b = ch.bounds;
  return { x: Math.round((b.x0 + b.x1)) / 2, y: Math.max(b.y0, Math.min(b.y1, Math.round(b.y0 + b.y1) / 2)) };
}
function say(text) {
  $('tip').textContent = text;
  $('announce').textContent = text;
}
function where() {
  const j = jointAt(kcursor);
  return `${kcursor.x} m across, ${kcursor.y} m up${j < 0 ? '' : j < ch.fixed.length ? ', on a fixed joint' : ', on a joint'}`;
}
function buildKey(e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  const step = e.shiftKey ? 2 : 0.5;
  const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
  if (!move && !['Enter', 'Delete', 'Backspace'].includes(e.key)) return false;
  stopAnim();
  kcursor ??= startCursor();
  if (move) {
    // fixed joints can sit just outside the build area, so let the cursor reach them too
    const xs = ch.fixed.map(n => n.x).concat(ch.bounds.x0, ch.bounds.x1), ys = ch.fixed.map(n => n.y).concat(ch.bounds.y0, ch.bounds.y1);
    const next = { x: Math.max(Math.min(...xs), Math.min(Math.max(...xs), kcursor.x + move[0])), y: Math.max(Math.min(...ys), Math.min(Math.max(...ys), kcursor.y + move[1])) };
    if (held) {
      const taken = jointAt(next);
      if (!inBounds(next) || (taken >= 0 && taken !== held.joint)) { say('The joint cannot go there.'); return true; }
      Object.assign(mine.nodes[held.joint], next);
    }
    kcursor = next;
    refresh();
    say(where());
    return true;
  }
  const j = jointAt(kcursor);
  if (e.key !== 'Enter' || tool === 'erase') {
    let beam = -1;
    if (j < 0) {
      const v = renderer.view(ch);
      beam = nearBeam({ px: v.X(kcursor.x), py: v.Y(kcursor.y) });
    }
    const before = mine.members.length + mine.nodes.length;
    eraseItem(j, beam);
    refresh();
    say(before === mine.members.length + mine.nodes.length ? `Nothing to remove at ${where()}.` : `Removed. ${where()}`);
  } else if (tool === 'move') {
    if (held) {
      if (JSON.stringify(held.before) !== JSON.stringify(mine)) remember(held.before);
      held = null;
      refresh();
      say(`Joint dropped at ${where()}`);
    } else if (j >= ch.fixed.length) {
      held = { joint: j, before: clone(mine) };
      say('Joint picked up. Use the arrows, then press Enter to drop it.');
    } else say(j < 0 ? 'No joint here to move.' : 'Fixed joints cannot move.');
  } else if (j < 0 && !inBounds(kcursor)) say('Stay inside the dotted build area.');
  else if (!kfrom) {
    kfrom = { ...kcursor };
    refresh();
    say(`Beam starts at ${where()}. Move, then press Enter to finish.`);
  } else {
    const from = { j: jointAt(kfrom), ...kfrom }, to = { j, ...kcursor }, count = mine.members.length;
    kfrom = null;
    join(from, to);
    say(mine.members.length > count ? `Beam added. ${where()}` : `No new beam. ${$('tip').textContent}`);
  }
  return true;
}
canvas.addEventListener('focus', () => {
  if (mode !== 'build' || !canvas.matches(':focus-visible')) return;
  kcursor ??= startCursor();
  paint();
  say(`Build area. Arrows move, Enter places, Delete removes. ${where()}`);
});
canvas.addEventListener('blur', () => {
  if (held) { remember(held.before); held = null; }
  kfrom = null;
  if (!anim) paint();
});

function tap(p) {
  if (tool === 'move') return;
  if (tool === 'erase') { erase(p); picked = null; refresh(); return; }
  let j = nearJoint(p);
  if (j < 0) {
    const point = snapPoint(p);
    if (!point) { picked = null; refresh(); flash('Stay inside the dotted build area.'); return; }
    j = mine.nodes.findIndex(n => n.x === point.x && n.y === point.y);
    if (j < 0) {
      if (mine.nodes.length >= MAX_JOINTS) { flash(`The limit is ${MAX_JOINTS} joints.`); return; }
      remember();
      mine.nodes.push(point);
      j = mine.nodes.length - 1;
      if (picked !== null) connect(picked, j);
      picked = picked === null ? null : j;
      refresh();
      return;
    }
  }
  if (picked === null) picked = j;
  else if (picked === j) picked = null;
  else { remember(); connect(picked, j); picked = null; }
  refresh();
}
canvas.addEventListener('pointerdown', e => {
  if (mode !== 'build' || e.button > 0) return;
  stopAnim();
  resetKeys();
  const p = at(e), j = nearJoint(p);
  drag = { start: p, joint: tool === 'move' && j >= ch.fixed.length ? j : -1, moved: false, before: clone(mine) };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', e => {
  if (mode !== 'build') return;
  pointer = at(e);
  if (drag && Math.hypot(pointer.px - drag.start.px, pointer.py - drag.start.py) > 8) drag.moved = true;
  if (drag?.moved && drag.joint >= 0) {
    const point = snapPoint(pointer);
    if (point && !mine.nodes.some((n, i) => i !== drag.joint && n.x === point.x && n.y === point.y)) {
      Object.assign(mine.nodes[drag.joint], point);
      refresh();
    }
  } else if (tool === 'draw' && (drag?.moved || picked !== null) && !anim) paint();
});
canvas.addEventListener('pointerup', e => {
  if (mode !== 'build' || !drag) return;
  const d = drag;
  drag = null;
  if (!d.moved || tool === 'erase') tap(at(e));
  else if (tool === 'draw') drawBeam(d.start, at(e));
  else {
    if (d.joint >= 0 && JSON.stringify(d.before) !== JSON.stringify(mine)) remember(d.before);
    refresh();
  }
});
canvas.addEventListener('pointercancel', () => { drag = null; if (!anim) refresh(); });
canvas.addEventListener('pointerleave', () => { pointer = null; if (picked !== null && !anim) paint(); });

// ---------- results ----------
function evaluate(design, frames = false) {
  if (!design) return null;
  // joints with no beams would make the stiffness matrix singular, so leave them out
  const used = new Set(design.members.flatMap(m => [m.a, m.b]));
  const map = new Map();
  const nodes = design.nodes.filter((n, i) => used.has(i) && map.set(i, map.size));
  const complete = design.members.length && ch.fixed.every((_, i) => used.has(i));
  if (!complete) return { res: { stable: false }, design };
  const compact = { nodes, members: design.members.map(m => ({ ...m, a: map.get(m.a), b: map.get(m.b) })) };
  return { res: analyse(compact, ch, cond, { frames }), design: compact };
}
const kg = m => `${Math.round(m).toLocaleString()} kg`;
function meter(id, ratio) {
  $(id).style.width = `${Math.min(100, ratio * 100)}%`;
  $(id).classList.toggle('bad', ratio > 1);
}
function unstableWhy() {
  const loose = mode === 'build' ? looseJoints(mine, ch).length : 0;
  return loose ? `${loose} joint${loose > 1 ? 's need' : ' needs'} more beams (ringed in red). Or press Fix it.`
    : 'The shape can still fold. Make triangles, or press Fix it.';
}
function stats() {
  const res = state?.res, ok = res?.stable;
  $('tVerdict').className = 'tile verdict' + (ok ? (res.passes ? ' pass' : ' fail') : '');
  $('verdict').textContent = !res ? 'Ready' : !ok ? 'Unstable' : res.passes ? 'Survives' : 'Fails';
  const over = ok ? res.members.filter(m => m.util > 1).length : 0;
  $('why').textContent = !res ? 'Start evolving, or build your own.'
    : !ok ? unstableWhy()
    : res.passes ? `Under ${condName()}.`
    : over ? `${over} beam${over > 1 ? 's' : ''} over the limit.` : 'It bends more than allowed.';
  $('mass').textContent = ok ? kg(res.mass) : '–';
  $('stress').textContent = ok ? `${Math.round(res.maxUtil * 100).toLocaleString()}%` : '–';
  $('mode').textContent = ok ? `of its limit, by ${res.members.reduce((a, b) => (b.util > a.util ? b : a)).mode}` : 'of its limit';
  $('move').textContent = ok ? `${(res.deflection * 1000).toFixed(res.deflection < 0.1 ? 1 : 0)} mm` : '–';
  $('moveLimit').textContent = `${ch.limit * 1000} mm allowed`;
  meter('stressBar', ok ? res.maxUtil : 0);
  meter('moveBar', ok ? res.deflection / ch.limit : 0);

  const other = evaluate(mode === 'build' ? evolved : mine);
  let versus = 'Safety factor of 1.5 applies';
  if (ok && other?.res.stable) {
    const label = mode === 'build' ? 'Evolution' : 'Your design';
    versus = `${label}: ${kg(other.res.mass)}, ${other.res.passes ? 'survives' : 'fails'}`;
    if (res.passes && other.res.passes) {
      const mineMass = mode === 'build' ? res.mass : other.res.mass, evoMass = mode === 'build' ? other.res.mass : res.mass;
      versus += mineMass < evoMass ? '. You are winning!' : '. Evolution is ahead.';
    }
  }
  $('versus').textContent = versus;
}
function hints() {
  const messages = workerFailed ? [workerFailed] : [];
  if (cond.depth > 0 && ch.groundY + cond.depth <= ch.bounds.y0) messages.push('The water stays below this structure, so it has no effect here.');
  if (cond.rain > 0 && !ch.deck.length) messages.push('The crane arm has no deck, so rain has no effect.');
  if (mode === 'evolve' && evolved && evolvedFor !== condName()) messages.push(`This design was evolved for ${evolvedFor} and is now being tested under ${condName()}. Press Restart to evolve for these conditions.`);
  $('warn').textContent = messages.join(' ');
  const eventful = cond.wind || cond.rain || cond.depth || cond.pga;
  $('effect').textContent = eventful && state?.res.stable ? eventEffect(analyseCalm(state.design, ch), state.res) : '';
  let tip = '';
  if (mode === 'build') {
    if (tool === 'erase') tip = 'Tap a beam or a joint to remove it.';
    else if (tool === 'move') tip = 'Drag a joint to move it.';
    else if (picked !== null) tip = 'Tap another joint or empty space to add a beam. Tap the same joint to stop.';
    else tip = 'Drag to draw a beam. Triangles hold their shape.';
  } else if (workerFailed) tip = 'Evolution is unavailable. Reload the page to try again.';
  else if (!evolved) tip = run ? 'Breeding the first generation…' : 'Press “Start evolving”.';
  $('tip').textContent = tip;
}
function paint(disp = null, scale = 0, t = 0, extra = {}) {
  const cursor = mode === 'build' && document.activeElement === canvas ? kcursor : null;
  const ghost = cursor && kfrom ? { from: kfrom, to: cursor } : ghostBeam();
  const loose = mode === 'build' ? looseJoints(mine, ch) : [];
  // an unstable or hand-drawn design is shown as drawn, including loose joints
  const analysed = state?.res.stable && (mode === 'evolve' || mine.nodes.length === state.design.nodes.length);
  renderer.draw({ ch, key, cond, t, disp, scale, ghost, loose: disp ? [] : loose, picked: mode === 'build' ? picked : null, build: mode === 'build',
    design: analysed ? state.design : current(), res: analysed ? state.res : null, particles, cursor, ...extra });
}
function refresh() {
  if (mode === 'build' && !drag) saveDesign(key, mine);
  state = evaluate(current());
  stats();
  hints();
  $('replay').disabled = !state?.res.stable;
  describe();
  if (!anim) paint();
}
// Keep a text description of the picture and announce the verdict only when it changes.
let spoken = '';
function describe() {
  const design = current(), res = state?.res;
  const over = res?.stable ? res.members.filter(m => m.util > 1).length : 0;
  const text = design ? `Structure view: ${ch.name}, ${design.nodes.length} joints, ${design.members.length} beams${res?.stable ? `, ${over} over the limit` : ', not stable'}.` : `Structure view: ${ch.name}, no design yet.`;
  if (canvas.getAttribute('aria-label') !== text) canvas.setAttribute('aria-label', text);
  const verdict = res ? `Verdict: ${$('verdict').textContent}` : '';
  // while the keyboard is building, its own messages take priority
  if (verdict !== spoken && document.activeElement !== canvas) $('verdictLive').textContent = verdict;
  spoken = verdict;
}

// ---------- animations ----------
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function stopAnim() {
  if (!anim) return;
  cancelAnimationFrame(anim.id);
  anim = null;
  particles.clear();
  $('go').textContent = 'Start driving';
  $('replay').textContent = '▶ Test it';
}
// Runs step(seconds) every frame until it returns true.
function animate(step, done) {
  const start = performance.now();
  let last = start;
  anim = { id: 0 };
  $('replay').textContent = '■ Stop';
  const frame = now => {
    particles.update(Math.min(0.05, (now - last) / 1000));
    last = now;
    const elapsed = Math.max(0, now - start) / 1000;
    if (step(still() ? Infinity : elapsed, elapsed)) { stopAnim(); done(); return; }
    anim.id = requestAnimationFrame(frame);
  };
  anim.id = requestAnimationFrame(frame);
}
function replay() {
  if (anim) { stopAnim(); refresh(); return; }
  pause();
  picked = null;
  state = evaluate(current(), true);
  if (!state?.res.stable) return;
  stats();
  const { res, design } = state;
  const sim = simulate(design, ch, cond);
  const damaged = sim.broken > 0 || sim.yielded > 0;
  const v = renderer.view(ch);
  // sound structures move very little, so exaggerate; damaged ones are shown at true scale
  const scale = damaged ? 1 : Math.max(1, Math.min(150, 20 / v.k / (res.deflection || 1)));
  const length = sim.frames.at(-1).t;
  const disp = new Float64Array(design.nodes.length * 2);
  let seen = 0;
  const landed = new Set();
  $('tip').textContent = cond.pga ? 'Shaking…' : damaged ? 'Applying the conditions…' : 'Loading up…';
  animate(t => {
    const index = Math.min(sim.frames.length - 1, Math.round(Math.min(t, length) * 60));
    const f = sim.frames[index];
    design.nodes.forEach((n, i) => { disp[2 * i] = f.pos[2 * i] - n.x; disp[2 * i + 1] = f.pos[2 * i + 1] - n.y; });
    const view = renderer.view(ch);
    const X = i => view.X(design.nodes[i].x + disp[2 * i] * scale), Y = i => view.Y(design.nodes[i].y + disp[2 * i + 1] * scale);
    for (; seen < sim.events.length && sim.events[seen].frame <= index; seen++) {
      const m = design.members[sim.events[seen].member];
      particles.burst((X(m.a) + X(m.b)) / 2, (Y(m.a) + Y(m.b)) / 2, f.state[sim.events[seen].member] === SNAPPED ? '#ffb020' : '#e0334b');
    }
    design.nodes.forEach((n, i) => {
      if (!n.support && !landed.has(i) && f.pos[2 * i + 1] <= ch.groundY + 0.02 && n.y > ch.groundY + 0.5) {
        landed.add(i);
        particles.burst(X(i), view.Y(ch.groundY), cond.depth ? '#6f9bff' : '#a8946f');
      }
    });
    const ramp = Math.min(1, t / RAMP);
    const ground = cond.pga && t < cond.duration ? Math.sin(2 * Math.PI * cond.freq * t) * cond.pga * 14 * Math.min(1, t) : 0;
    paint(disp, scale, Math.min(t, length + 5), { ground, ramp, member: f.state });
    return t >= length;
  }, () => {
    const gave = sim.final.filter(s => s === SNAPPED || s === BUCKLED).length;
    $('tip').textContent = gave ? `${gave} beam${gave > 1 ? 's' : ''} buckled or snapped.`
      : sim.yielded ? `${sim.yielded} beam${sim.yielded > 1 ? 's' : ''} stretched permanently, but nothing broke.`
      : res.passes ? 'It survived with its safety margin intact.'
      : 'It held this time, but without the required safety margin.';
  });
}
$('replay').onclick = replay;

function timelapse() {
  if (anim) { stopAnim(); refresh(); return; }
  if (!snapshots.length) return;
  pause();
  const list = [...snapshots];
  const each = Math.max(0.12, Math.min(0.6, 9 / list.length));
  animate(t => {
    const i = Math.min(list.length - 1, Math.floor(t / each));
    const s = list[i];
    renderer.draw({ ch, key, cond, design: s.design, res: evaluate(s.design).res, particles });
    $('tip').textContent = `Generation ${s.generation.toLocaleString()} · ${kg(s.mass)}`;
    return t >= list.length * each + 0.8;
  }, () => refresh());
}

// the canvases are painted by hand, so redraw them when the colours change
addEventListener('themechange', () => {
  if (!anim) paint();
  drawChart($('chart'), history);
});

new ResizeObserver(() => {
  renderer.resize();
  if (mine && !anim) paint();
  drawChart($('chart'), history);
}).observe(canvas);

mine = loadDesign(key, ch) ?? blank();
syncShapes();
syncControls();
syncDrive();
renderer.resize();
refresh();
drawChart($('chart'), history);
