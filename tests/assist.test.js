import test from 'node:test';
import assert from 'node:assert/strict';
import { SHAPES, fix, looseJoints } from '../src/ui/assist.js';
import { CHALLENGES, withDuty } from '../src/challenges/index.js';
import { CALM } from '../src/sim/conditions.js';
import { analyse } from '../src/sim/analyse.js';

test('every ready-made shape can be made to pass at any height', () => {
  for (const [key, shapes] of Object.entries(SHAPES)) for (const shape of shapes) for (const h of [2, 3.5, 6]) {
    const ch = CHALLENGES[key];
    const out = fix(shape.make(ch, h), ch, CALM);
    assert.ok(out?.passes, `${key} ${shape.name} ${h}`);
  }
});

test('fix braces a half-built bridge without changing the original', () => {
  const ch = CHALLENGES.bridge;
  const design = { nodes: [...ch.fixed.map(n => ({ ...n })), { x: 6, y: 3 }, { x: 14, y: 3 }, { x: 10, y: 6 }],
    members: ch.required.map(([a, b]) => ({ a, b, size: 4 })) };
  design.members.push({ a: 0, b: 6, size: 4 });
  const before = structuredClone(design);
  const out = fix(design, ch, CALM);
  assert.deepEqual(design, before);
  assert.ok(analyse(out.design, ch, CALM).stable);
  assert.equal(looseJoints(out.design, ch).length, 0);
});

test('fix says so when the joints cannot make a shape', () => {
  const ch = CHALLENGES.bridge;
  assert.equal(fix({ nodes: ch.fixed.map(n => ({ ...n })), members: ch.required.map(([a, b]) => ({ a, b, size: 4 })) }, ch, CALM), null);
});

test('fix copes with a heavy duty bridge', () => {
  const ch = withDuty(CHALLENGES.bridge, 4);
  const out = fix(SHAPES.bridge[0].make(ch, 3.5), ch, CALM);
  assert.ok(out.design.members.length > 0);
});

test('the event effect says when a disaster adds nothing and when it does', async () => {
  const { eventEffect } = await import('../src/ui/effect.js');
  const calm = { stable: true, maxUtil: 0.29, members: [{ util: 0.29 }, { util: 0.1 }] };
  assert.match(eventEffect(calm, calm), /no beam works noticeably harder/);
  assert.match(eventEffect(calm, { stable: true, maxUtil: 0.9, members: [{ util: 0.9 }, { util: 0.1 }] }), /1 beam works harder.*29% to 90%/);
  assert.match(eventEffect(calm, { stable: true, maxUtil: 0.29, members: [{ util: 0.29 }, { util: 0.2 }] }), /stays at 29%/);
});
