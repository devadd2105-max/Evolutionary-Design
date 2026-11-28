import test from 'node:test';
import assert from 'node:assert/strict';
import { simulate, SNAPPED, BUCKLED, YIELDED, OK } from '../src/sim/dynamics.js';
import { analyse, capacity } from '../src/sim/analyse.js';
import { section, STEEL, eulerLoad } from '../src/sim/truss.js';
import { CHALLENGES } from '../src/challenges/index.js';
import { CALM, PRESETS } from '../src/sim/conditions.js';
import { starterDesign } from '../src/ui/starters.js';

const frame = (loads, extra = {}) => ({ fixed: [], required: [], loads, deck: [], deckWidth: 0, groundY: -10, limit: 1, ...extra });
const twoBar = size => ({ nodes: [{ x: -3, y: 4, support: 'pin' }, { x: 3, y: 4, support: 'pin' }, { x: 0, y: 0 }],
  members: [{ a: 0, b: 2, size }, { a: 1, b: 2, size }] });

test('Rankine strength is below both squash load and Euler load', () => {
  for (const L of [0.5, 2, 5, 12]) {
    const s = section(4), c = capacity(s, L);
    assert.ok(c < STEEL.fy * s.A && c < eulerLoad(STEEL.E, s.I, L));
  }
});

test('the time-stepping result settles to the linear static solution', () => {
  const ch = frame([{ node: 2, fy: -50e3 }]), d = twoBar(5);
  const linear = analyse(d, ch, CALM), sim = simulate(d, ch, CALM, { seconds: 3 });
  assert.ok(Math.abs((sim.positions[5] - 0) / linear.u[5] - 1) < 0.03, `${sim.positions[5]} vs ${linear.u[5]}`);
  assert.deepEqual(sim.final, [OK, OK]);
});

test('an overloaded hanger yields, snaps and its joint falls', () => {
  const ch = frame([{ node: 2, fy: -900e3 }]);
  const sim = simulate(twoBar(0), ch, CALM, { seconds: 2 });
  assert.ok(sim.final.includes(SNAPPED));
  assert.ok(sim.positions[5] < -3);
});

test('a moderately overloaded hanger yields without breaking', () => {
  const A = section(3).A, P = 2 * 0.8 * STEEL.fy * A * 1.001;
  const sim = simulate(twoBar(3), frame([{ node: 2, fy: -P }]), CALM, { seconds: 2 });
  assert.ok(sim.final.every(s => s === YIELDED), String(sim.final));
});

test('an overloaded slender strut buckles', () => {
  const d = { nodes: [{ x: -3, y: -4, support: 'pin' }, { x: 3, y: -4, support: 'pin' }, { x: 0, y: 0 }],
    members: [{ a: 0, b: 2, size: 1 }, { a: 1, b: 2, size: 1 }] };
  const sim = simulate(d, frame([{ node: 2, fy: -400e3 }]), CALM, { seconds: 2 });
  assert.ok(sim.frames.some(f => f.state.includes(BUCKLED)));
});

test('every starter design under every preset simulates with finite positions', () => {
  for (const [key, ch] of Object.entries(CHALLENGES)) for (const p of PRESETS) {
    const d = starterDesign(key, ch), cond = { ...CALM, ...p.set };
    const sim = simulate(d, ch, cond, { seconds: 3 });
    assert.ok(sim.frames.every(f => f.pos.every(Number.isFinite)), `${key} ${p.name}`);
    // nothing may break if the linear check says every beam keeps its safety margin
    if (analyse(d, ch, cond).passes) assert.equal(sim.broken, 0, `${key} ${p.name} broke despite passing`);
  }
});

test('evolved designs that pass do not break in the time-stepping test', async () => {
  const { createEvolution } = await import('../src/evolve/ga.js');
  for (const [key, ch] of Object.entries(CHALLENGES)) for (const p of PRESETS) {
    const cond = { ...CALM, ...p.set };
    const evo = createEvolution(ch, cond, { seed: 4, size: 50 });
    for (let i = 0; i < 40; i++) {
      evo.step();
      if (evo.best.res.passes && i % 10 === 9) assert.equal(simulate(evo.best.design, ch, cond).broken, 0, `${key} ${p.name} gen ${i}`);
    }
  }
});

test('a collapsing bridge stays within its bearing travel and above the ground', () => {
  const ch = CHALLENGES.bridge;
  const d = starterDesign('bridge', ch);
  d.members.forEach(m => { m.size = 0; });
  const sim = simulate(d, ch, { ...CALM, rain: 1000 });
  assert.ok(sim.broken + sim.yielded > 0);
  for (const f of sim.frames) {
    assert.ok(Math.abs(f.pos[10] - 20) <= 0.41);
    d.nodes.forEach((n, i) => assert.ok(f.pos[2 * i + 1] >= ch.groundY - 1e-4 && Number.isFinite(f.pos[2 * i])));
  }
});
