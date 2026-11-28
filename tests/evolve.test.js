import test from 'node:test';
import { analyse } from '../src/sim/analyse.js';
import assert from 'node:assert/strict';
import { createEvolution } from '../src/evolve/ga.js';
import { CHALLENGES } from '../src/challenges/index.js';
import { CALM, PRESETS } from '../src/sim/conditions.js';

for (const [key, ch] of Object.entries(CHALLENGES)) {
  test(`${key}: finds a passing design that gets lighter`, () => {
    for (const seed of [1, 2, 3]) {
      const evo = createEvolution(ch, CALM, { seed });
      let early;
      for (let i = 0; i < 150; i++) { evo.step(); if (i === 20) early = evo.best.score; }
      assert.ok(evo.best.res.passes, `seed ${seed} did not pass`);
      assert.ok(evo.best.score <= early);
    }
  });
}

test('same seed gives the same result', () => {
  const run = () => { const e = createEvolution(CHALLENGES.bridge, CALM, { seed: 7 }); for (let i = 0; i < 10; i++) e.step(); return e.best.score; };
  assert.equal(run(), run());
});

test('an event never makes a design look safer than a calm day', () => {
  const ch = CHALLENGES.bridge;
  const d = createEvolution(ch, CALM, { seed: 3, size: 20 }).best.design;
  const calm = analyse(d, ch, CALM);
  for (const p of PRESETS) assert.ok(analyse(d, ch, { ...CALM, ...p.set }).maxUtil >= calm.maxUtil - 1e-9, p.name);
});

test('every preset evaluates without errors', () => {
  for (const p of PRESETS) {
    const e = createEvolution(CHALLENGES.tower, { ...CALM, ...p.set }, { seed: 2, size: 20 });
    e.step();
    assert.ok(Number.isFinite(e.best.score), p.name);
  }
});
