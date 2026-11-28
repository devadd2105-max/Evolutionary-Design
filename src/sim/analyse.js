import { prepare, cholesky, backSolve, axialForces, shake, eulerLoad, STEEL } from './truss.js';
import { groundMotion, CALM } from './conditions.js';

export const SAFETY = 1.5;
// Rankine-Gordon column strength: blends squashing (short struts) with Euler buckling (slender ones).
export function capacity(section, L) {
  return 1 / (1 / (STEEL.fy * section.A) + 1 / eulerLoad(STEEL.E, section.I, L));
}
export const analyseCalm = (design, ch) => analyseCase(design, ch, { ...CALM });
export const timeStep = cond => Math.min(0.02, 1 / (cond.freq * 20));
const G = 9.81, AIR = 1.225, WATER = 1000, DECK_THICK = 0.5;

// Nodal forces [fx0, fy0, fx1, fy1, ...] and nodal masses for the chosen conditions.
export function buildLoads(design, ch, cond) {
  const { nodes, members } = design;
  const F = new Float64Array(nodes.length * 2), mass = new Float64Array(nodes.length);
  const model = prepare(design);
  const surface = ch.groundY + cond.depth;
  const v = cond.wind / 3.6;
  members.forEach((m, i) => {
    const e = model.els[i], a = nodes[m.a], b = nodes[m.b];
    const lo = Math.min(a.y, b.y), hi = Math.max(a.y, b.y);
    let wet = 0;
    if (cond.depth > 0) wet = hi <= surface ? 1 : lo >= surface ? 0 : (surface - lo) / (hi - lo);
    const rise = Math.abs(b.y - a.y);
    const wind = 0.5 * AIR * v * v * 1.2 * e.d * rise * (1 - wet);
    const water = 0.5 * WATER * cond.flow ** 2 * 2.0 * e.d * rise * wet;
    const buoy = WATER * G * Math.PI / 4 * e.d ** 2 * e.L * wet;
    for (const n of [m.a, m.b]) {
      F[2 * n] += (wind + water) / 2;
      F[2 * n + 1] += (buoy - e.mass * G) / 2;
      mass[n] += e.mass / 2;
    }
  });
  for (const l of ch.loads) { F[2 * l.node + 1] += l.fy; mass[l.node] += -l.fy / G; }
  // Deck or platform: rain ponding, side pressure from wind and water, uplift when submerged.
  if (ch.deck.length) {
    const xs = ch.deck.map(i => nodes[i].x), len = Math.max(...xs) - Math.min(...xs);
    const each = 1 / ch.deck.length;
    for (const n of ch.deck) {
      const wet = cond.depth > 0 ? Math.max(0, Math.min(1, (surface - nodes[n].y) / DECK_THICK)) : 0;
      const area = len * ch.deckWidth * each;
      F[2 * n + 1] -= WATER * G * (cond.rain / 1000) * area;
      F[2 * n + 1] += WATER * G * area * DECK_THICK * wet * 0.5;
      // side face, in the plane of the model
      const face = ch.deckWidth * DECK_THICK * each * 2;
      F[2 * n] += 0.5 * AIR * v * v * 1.3 * face * (1 - wet) + 0.5 * WATER * cond.flow ** 2 * 2 * face * wet;
    }
  }
  return { F, mass, model };
}

// A structure must survive an ordinary day AND the chosen event, so report the worse of the two.
export function analyse(design, ch, cond, opts = {}) {
  const event = analyseCase(design, ch, cond, opts);
  const eventful = cond.wind || cond.rain || cond.depth || cond.pga;
  if (!event.stable || !eventful) return event;
  const calm = analyseCase(design, ch, { ...cond, wind: 0, rain: 0, depth: 0, flow: 0, pga: 0 });
  const members = event.members.map((m, i) => (calm.members[i].util > m.util ? calm.members[i] : m));
  const maxUtil = Math.max(event.maxUtil, calm.maxUtil);
  const deflection = Math.max(event.deflection, calm.deflection);
  return { ...event, members, maxUtil, deflection, passes: maxUtil <= 1 && deflection <= ch.limit };
}

function analyseCase(design, ch, cond, { frames = false } = {}) {
  const { F, mass, model } = buildLoads(design, ch, cond);
  const { dofMap, n } = model;
  const L = n ? cholesky(model.K) : null;
  if (!L) return { stable: false };
  const f = new Float64Array(n), M = new Float64Array(n), xdir = new Float64Array(n);
  dofMap.forEach((d, i) => {
    if (d < 0) return;
    f[d] = F[i];
    M[d] = Math.max(mass[i >> 1], 1);
    xdir[d] = i % 2 === 0 ? 1 : 0;
  });
  const u = backSolve(L, f);
  const forces = axialForces(model, u);
  const maxT = forces.map(x => Math.max(0, x)), maxC = forces.map(x => Math.max(0, -x));
  const full = x => dofMap.map(d => (d >= 0 ? x[d] : 0));
  const deflect = x => {
    const a = full(x);
    let m = 0;
    for (let i = 0; i < a.length; i += 2) m = Math.max(m, Math.hypot(a[i], a[i + 1]));
    return m;
  };
  let deflection = deflect(u);
  // other positions of the working load, solved with the same stiffness factorisation
  for (const pattern of ch.cases ?? []) {
    const g = Float64Array.from(f);
    for (const l of ch.loads) { const d = dofMap[2 * l.node + 1]; if (d >= 0) g[d] -= l.fy; }
    for (const [node, weight] of pattern) { const d = dofMap[2 * node + 1]; if (d >= 0) g[d] -= weight; }
    const w = backSolve(L, g);
    axialForces(model, w).forEach((x, i) => {
      if (x > maxT[i]) maxT[i] = x;
      if (-x > maxC[i]) maxC[i] = -x;
    });
    deflection = Math.max(deflection, deflect(w));
  }
  const history = [];
  const nodeDofs = dofMap;
  if (cond.pga > 0) {
    const dt = timeStep(cond);
    const now = new Array(model.els.length);
    const total = new Float64Array(n);
    shake(model, M, xdir, groundMotion(cond, dt), dt, (du, step) => {
      for (let i = 0; i < n; i++) total[i] = u[i] + du[i];
      axialForces(model, total, now);
      for (let i = 0; i < now.length; i++) {
        if (now[i] > maxT[i]) maxT[i] = now[i];
        if (-now[i] > maxC[i]) maxC[i] = -now[i];
      }
      for (let i = 0; i < nodeDofs.length; i += 2) {
        const p = nodeDofs[i], q = nodeDofs[i + 1];
        const d2 = (p >= 0 ? total[p] ** 2 : 0) + (q >= 0 ? total[q] ** 2 : 0);
        if (d2 > deflection * deflection) deflection = Math.sqrt(d2);
      }
      if (frames && step % 3 === 0) history.push(full(total));
    });
  }
  const members = model.els.map((e, i) => {
    const tension = maxT[i] / (e.A * STEEL.fy);
    const strut = maxC[i] / capacity(e, e.L);
    const util = Math.max(tension, strut) * SAFETY;
    const slender = eulerLoad(STEEL.E, e.I, e.L) < STEEL.fy * e.A;
    const mode = tension >= strut ? 'tension' : slender ? 'buckling' : 'crushing';
    return { force: forces[i], util, mode };
  });
  const maxUtil = Math.max(...members.map(m => m.util));
  const weight = model.els.reduce((s, e) => s + e.mass, 0);
  return { stable: true, members, maxUtil, deflection, mass: weight, u: full(u), history,
    passes: maxUtil <= 1 && deflection <= ch.limit };
}
