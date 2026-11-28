import test from 'node:test';
import assert from 'node:assert/strict';
import { rng, randomDesign, mutate, crossover } from '../src/evolve/ga.js';
import { CHALLENGES } from '../src/challenges/index.js';
import { CALM, SLIDERS } from '../src/sim/conditions.js';
import { analyse } from '../src/sim/analyse.js';
import { starterDesign } from '../src/ui/starters.js';

for (const [key, ch] of Object.entries(CHALLENGES)) {
  test(`${key}: 500 random designs and conditions give finite results within limits`, () => {
    const r = rng(11);
    let d = randomDesign(ch, r);
    for (let i = 0; i < 500; i++) {
      d = i % 25 === 0 ? randomDesign(ch, r) : i % 7 === 0 ? crossover(d, randomDesign(ch, r), ch, r) : mutate(d, ch, r);
      assert.ok(d.nodes.length <= ch.fixed.length + ch.free[1], `too many joints: ${d.nodes.length}`);
      for (const [a, b] of ch.required) assert.ok(d.members.some(m => (m.a === a && m.b === b) || (m.a === b && m.b === a)));
      const cond = { ...CALM };
      for (const s of SLIDERS) cond[s.key] = s.min + Math.round(r() * (s.max - s.min) / s.step) * s.step;
      if (i % 5) cond.pga = 0;
      const res = analyse(d, ch, cond);
      if (!res.stable) continue;
      for (const v of [res.mass, res.maxUtil, res.deflection]) assert.ok(Number.isFinite(v));
      if (res.passes) assert.ok(res.maxUtil <= 1 && res.deflection <= ch.limit);
    }
  });
  test(`${key}: starter design is stable and passes on a calm day`, () => {
    const res = analyse(starterDesign(key, ch), ch, CALM);
    assert.ok(res.stable);
    assert.ok(res.passes, `util ${res.maxUtil} deflection ${res.deflection}`);
  });
}
