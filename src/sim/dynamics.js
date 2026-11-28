// Time-stepping simulation used for the "Test it" animation. Unlike the linear solver it uses
// the real current geometry, so beams can yield, buckle, snap, and joints can fall.
import { STEEL, eulerLoad, prepare, firstFrequency } from './truss.js';
import { analyseCalm, buildLoads, capacity, timeStep } from './analyse.js';
import { groundMotion, CALM } from './conditions.js';

export const OK = 0, YIELDED = 1, SNAPPED = 2, BUCKLED = 3;
const RUPTURE_STRAIN = 0.04, RESIDUAL = 0.25, FRAME = 1 / 60;
// A slender beam can bow and spring back. Only shortening past this much leaves it damaged.
const CRUSH_SHORTENING = 0.002;
const BEARING_TRAVEL = 0.4;
export const RAMP = 1.5;
const smooth = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

// Advances the structure one animation frame at a time. `traffic` may hold extra downward
// load (N) and mass (kg) per joint, which the caller can change between frames.
export function createStepper(design, ch, cond) {
  const { nodes, members } = design;
  const calm = buildLoads(design, ch, { ...CALM });
  const event = buildLoads(design, ch, cond);
  const els = prepare(design).els;
  const n = nodes.length;
  const mass = Float64Array.from(calm.mass, m => Math.max(m, 20));
  const pos = new Float64Array(2 * n), vel = new Float64Array(2 * n), force = new Float64Array(2 * n);

  // start from the calm-day equilibrium so nothing bounces when the animation begins
  const rest = analyseCalm(design, ch);
  nodes.forEach((p, i) => {
    pos[2 * i] = p.x + (rest.stable ? rest.u[2 * i] : 0);
    pos[2 * i + 1] = p.y + (rest.stable ? rest.u[2 * i + 1] : 0);
  });

  const bars = els.map((e, i) => {
    const m = members[i];
    const EA = STEEL.E * e.A;
    return { a: m.a, b: m.b, L0: e.L, EA, Py: STEEL.fy * e.A, Pc: capacity(e, e.L),
      Pcr: eulerLoad(STEEL.E, e.I, e.L), c: 0.1 * Math.sqrt(EA / e.L * Math.min(mass[m.a], mass[m.b])), plastic: 0, state: OK };
  });
  const stiffness = new Float64Array(n);
  for (const b of bars) { stiffness[b.a] += b.EA / b.L0; stiffness[b.b] += b.EA / b.L0; }
  let dt = 5e-4;
  for (let i = 0; i < n; i++) if (stiffness[i]) dt = Math.min(dt, 0.5 * Math.sqrt(mass[i] / stiffness[i]));
  const perFrame = Math.ceil(FRAME / dt);
  dt = FRAME / perFrame;

  // same damping as the linear shaking check: 5% in the first sideways mode
  const model = calm.model, M = new Float64Array(model.n), xdir = new Float64Array(model.n);
  model.dofMap.forEach((d, i) => { if (d >= 0) { M[d] = mass[i >> 1]; xdir[d] = i % 2 ? 0 : 1; } });
  const damping = cond.pga ? 0.1 * (firstFrequency(model, M, xdir) || 6) : 1.2;
  const traffic = { load: new Float64Array(n), mass: new Float64Array(n) };
  const agStep = timeStep(cond);
  const ag = cond.pga ? groundMotion(cond, agStep) : null;
  const groundAt = t => {
    if (!ag) return 0;
    const k = t / agStep, i = Math.floor(k);
    return i >= ag.length - 1 ? 0 : ag[i] + (ag[i + 1] - ag[i]) * (k - i);
  };

  const events = [];
  let t = 0, f = 0;
  function advance() {
    f++;
    for (let s = 0; s < perFrame; s++) {
      t += dt;
      const ramp = smooth(t / RAMP), a = groundAt(t);
      for (let i = 0; i < 2 * n; i++) force[i] = calm.F[i] + ramp * (event.F[i] - calm.F[i]) - damping * mass[i >> 1] * vel[i];
      for (let i = 0; i < n; i++) force[2 * i + 1] -= traffic.load[i];
      if (a) for (let i = 0; i < n; i++) force[2 * i] -= mass[i] * a;
      for (let k = 0; k < bars.length; k++) {
        const b = bars[k];
        if (b.state === SNAPPED) continue;
        const p = 2 * b.a, q = 2 * b.b;
        const dx = pos[q] - pos[p], dy = pos[q + 1] - pos[p + 1];
        const L = Math.sqrt(dx * dx + dy * dy) || 1e-9;
        const cx = dx / L, cy = dy / L;
        const strain = (L - b.L0) / b.L0;
        let N = b.EA * (strain - b.plastic);
        if (N > b.Py) { // yield, then stretch plastically until it tears
          b.plastic = strain - b.Py / b.EA;
          N = b.Py;
          if (b.state === OK) b.state = YIELDED;
          if (b.plastic > RUPTURE_STRAIN) { b.state = SNAPPED; events.push({ frame: f, member: k }); continue; }
        } else if (b.state === BUCKLED) {
          // a crumpled strut stays shortened when the load comes off
          if (N < -RESIDUAL * b.Pc) {
            b.plastic = strain + RESIDUAL * b.Pc / b.EA;
            N = -RESIDUAL * b.Pc;
          }
        } else if (-N > b.Pc) {
          if (-N - b.Pc > CRUSH_SHORTENING * b.EA) {
            b.state = BUCKLED;
            events.push({ frame: f, member: k });
            N = -RESIDUAL * b.Pc;
          } else N = -b.Pc; // bowing: carries its buckling load and recovers
        }
        N += b.c * ((vel[q] - vel[p]) * cx + (vel[q + 1] - vel[p + 1]) * cy);
        force[p] += N * cx; force[p + 1] += N * cy;
        force[q] -= N * cx; force[q + 1] -= N * cy;
      }
      for (let i = 0; i < n; i++) {
        const sup = nodes[i].support, x = 2 * i, y = x + 1;
        if (sup !== 'pin') { vel[x] += dt * force[x] / (mass[i] + traffic.mass[i]); pos[x] += dt * vel[x]; }
        // a sliding bearing has end stops
        if (sup === 'roller' && Math.abs(pos[x] - nodes[i].x) > BEARING_TRAVEL) {
          pos[x] = nodes[i].x + Math.sign(pos[x] - nodes[i].x) * BEARING_TRAVEL;
          vel[x] = 0;
        }
        if (!sup) {
          vel[y] += dt * force[y] / (mass[i] + traffic.mass[i]); pos[y] += dt * vel[y];
          if (pos[y] < ch.groundY) { pos[y] = ch.groundY; vel[y] = 0; vel[x] *= 0.98; }
        }
      }
    }
  }
  return { advance, traffic, events, bars, positions: pos, get frame() { return f; },
    states: () => Uint8Array.from(bars, b => b.state) };
}

export function simulate(design, ch, cond, { seconds } = {}) {
  const sim = createStepper(design, ch, cond);
  const { events, positions } = sim;
  const total = seconds ?? (cond.pga ? cond.duration + 2 : 4.5);
  const frames = [];
  const record = t => frames.push({ t, pos: Float32Array.from(positions), state: sim.states() });
  record(0);
  let extraTime = 0;
  for (let f = 1; f * FRAME <= total + extraTime + 1e-9; f++) {
    sim.advance();
    // give a late collapse time to reach the ground
    if (events.length) extraTime = Math.max(extraTime, Math.min(2.5, events.at(-1).frame * FRAME + 2.5 - total));
    record(f * FRAME);
  }
  const final = sim.states().slice();
  return { frames, events, final: [...final], broken: final.filter(s => s >= SNAPPED).length,
    yielded: final.filter(s => s === YIELDED).length, positions };
}
