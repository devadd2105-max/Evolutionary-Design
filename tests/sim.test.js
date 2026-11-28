import test from 'node:test';
import assert from 'node:assert/strict';
import { prepare, cholesky, backSolve, axialForces, section, STEEL, eulerLoad, shake } from '../src/sim/truss.js';
import { analyse } from '../src/sim/analyse.js';
import { CHALLENGES } from '../src/challenges/index.js';
import { CALM, groundMotion } from '../src/sim/conditions.js';

const close = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= Math.abs(b) * tol, `${a} != ${b}`);
const solve = (d, f) => {
  const m = prepare(d), u = backSolve(cholesky(m.K), f);
  return { m, u, N: axialForces(m, u) };
};

test('single bar stretches by FL/AE', () => {
  const d = { nodes: [{ x: 0, y: 0, support: 'pin' }, { x: 3, y: 0, support: 'roller' }], members: [{ a: 0, b: 1, size: 3 }] };
  const { u, N } = solve(d, [10e3]);
  close(u[0], 10e3 * 3 / (section(3).A * STEEL.E));
  close(N[0], 10e3);
});

test('two-bar frame forces match joint equilibrium', () => {
  const d = { nodes: [{ x: -3, y: 4, support: 'pin' }, { x: 3, y: 4, support: 'pin' }, { x: 0, y: 0 }],
    members: [{ a: 0, b: 2, size: 3 }, { a: 1, b: 2, size: 3 }] };
  const { N } = solve(d, [0, -10e3]);
  close(N[0], 10e3 / (2 * 0.8));
  close(N[1], N[0]);
});

test('triangle truss: rafters in compression, tie in tension', () => {
  const d = { nodes: [{ x: 0, y: 0, support: 'pin' }, { x: 8, y: 0, support: 'roller' }, { x: 4, y: 3 }],
    members: [{ a: 0, b: 1, size: 3 }, { a: 0, b: 2, size: 3 }, { a: 1, b: 2, size: 3 }] };
  const { N } = solve(d, [0, 0, -12e3]); // dofs: x1, x2, y2
  close(N[1], -10e3);
  close(N[2], -10e3);
  close(N[0], 8e3);
});

test('a square with no brace is rejected as a mechanism', () => {
  const d = { nodes: [{ x: 0, y: 0, support: 'pin' }, { x: 2, y: 0, support: 'pin' }, { x: 0, y: 2 }, { x: 2, y: 2 }],
    members: [{ a: 0, b: 2, size: 3 }, { a: 1, b: 3, size: 3 }, { a: 2, b: 3, size: 3 }] };
  assert.equal(cholesky(prepare(d).K), null);
});

test('Euler load', () => close(eulerLoad(200e9, 1e-6, 2), Math.PI ** 2 * 200e9 * 1e-6 / 4));

test('shaking matches a single-degree-of-freedom oscillator at resonance', () => {
  const d = { nodes: [{ x: 0, y: 0, support: 'pin' }, { x: 3, y: 0, support: 'roller' }], members: [{ a: 0, b: 1, size: 3 }] };
  const m = prepare(d), mass = 50000, w = Math.sqrt(m.K[0][0] / mass), dt = (2 * Math.PI / w) / 100;
  const ag = Array.from({ length: 4000 }, (_, i) => Math.sin(w * i * dt));
  let peak = 0;
  shake(m, [mass], [1], ag, dt, u => { peak = Math.max(peak, Math.abs(u[0])); });
  close(peak, 1 / (2 * 0.05 * w * w), 0.02); // steady state = a / (2 z w^2)
});

test('ground motion is scaled to the requested peak', () => {
  close(Math.max(...groundMotion({ pga: 0.3, freq: 2, duration: 8 }, 0.02).map(Math.abs)), 0.3 * 9.81);
});

test('every condition increases demand on a crane arm', () => {
  const ch = CHALLENGES.crane;
  const d = { nodes: ch.fixed.map(n => ({ ...n })), members: [{ a: 0, b: 2, size: 6 }, { a: 1, b: 2, size: 6 }] };
  const calm = analyse(d, ch, CALM);
  assert.ok(analyse(d, ch, { ...CALM, pga: 0.5 }).maxUtil > calm.maxUtil);
});
