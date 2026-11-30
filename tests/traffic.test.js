import test from 'node:test';
import assert from 'node:assert/strict';
import { createTraffic, buildQueue, totalTonnes, TRAFFIC_PRESETS, VEHICLES } from '../src/sim/traffic.js';
import { CHALLENGES } from '../src/challenges/index.js';
import { CALM, PRESETS } from '../src/sim/conditions.js';
import { starterDesign } from '../src/ui/starters.js';

const ch = CHALLENGES.bridge;
const none = { cyclist: 0, motorbike: 0, car: 0, truck: 0, truckTonnes: 20, speed: 40, gap: 5, lanes: 1 };
const run = (design, plan, cond = CALM, watch = () => {}) => {
  const t = createTraffic(design, ch, cond, plan);
  let s;
  for (let i = 0; i < 60 * 600; i++) { s = t.step(); watch(s); if (s.finished) return s; }
  throw new Error('traffic never finished');
};
const strong = () => starterDesign('bridge', ch);
const weak = () => { const d = strong(); d.members.forEach(m => { m.size = 0; }); return d; };

test('queue holds the requested vehicles and total weight counts both lanes', () => {
  const plan = { ...none, car: 3, truck: 2, lanes: 2 };
  assert.equal(buildQueue(plan).length, 5);
  assert.ok(Math.abs(totalTonnes(plan) - 2 * (3 * 1.6 + 40)) < 1e-9);
});

test('one truck wholly on the bridge counts its full weight, never more', () => {
  let most = 0;
  const s = run(strong(), { ...none, truck: 1 }, CALM, x => { most = Math.max(most, x.onBridge); });
  assert.ok(Math.abs(most - 20) < 1e-9);
  assert.equal(s.crossed, 1);
});

test('light traffic crosses a strong bridge with nothing damaged', () => {
  const s = run(strong(), TRAFFIC_PRESETS.light);
  assert.equal(s.crossed, s.total);
  assert.equal(s.crashed, false);
  assert.equal(s.failed + s.yielded, 0);
});

test('overloaded trucks bring down a thin bridge', () => {
  const s = run(weak(), TRAFFIC_PRESETS.overload);
  assert.ok(s.crashed && s.fallen > 0 && s.failed > 0);
  assert.ok(s.crossed < s.total);
});

test('a few cyclists do not break even the thin bridge', () => {
  assert.equal(run(weak(), { ...none, cyclist: 3 }).crashed, false);
});

test('every traffic preset stays finite under every incident', () => {
  for (const plan of Object.values(TRAFFIC_PRESETS)) for (const p of PRESETS) {
    const s = run(strong(), plan, { ...CALM, ...p.set });
    assert.ok(s.positions.every(Number.isFinite) && Number.isFinite(s.peak), `${plan.label} ${p.name}`);
    assert.ok(s.vehicles.every(v => Number.isFinite(v.y) && v.y >= ch.groundY - 1e-6));
  }
});

test('extremes: empty road, maximum traffic, fastest and slowest', () => {
  assert.equal(run(strong(), none).total, 0);
  const max = { cyclist: 20, motorbike: 20, car: 20, truck: 10, truckTonnes: 60, speed: 90, gap: 1, lanes: 2 };
  assert.ok(run(strong(), max).positions.every(Number.isFinite));
  assert.equal(run(strong(), { ...none, car: 2, speed: 5, gap: 20 }).crossed, 2);
  assert.ok(Object.values(VEHICLES).every(v => Math.abs(v.axles.reduce((a, [, w]) => a + w, 0) - 1) < 1e-9));
});

test('a collapsed bridge does not spring back', () => {
  const d = strong();
  const s = run(d, TRAFFIC_PRESETS.overload);
  assert.ok(s.crashed);
  const lowest = Math.min(...ch.deck.map(i => s.positions[2 * i + 1]));
  assert.ok(lowest < -0.8, `deck recovered to ${lowest}`);
});

test('no vehicle passes through the ground', () => {
  const ch = CHALLENGES.bridge;
  const traffic = createTraffic(starterDesign('bridge', ch), ch, CALM, TRAFFIC_PRESETS.overload);
  let s;
  do {
    s = traffic.step();
    for (const v of s.vehicles) assert.ok(v.y - v.length / 2 * Math.abs(Math.sin(v.angle)) > ch.groundY - 0.35, `${v.type} ${v.y}`);
  } while (!s.finished);
});
