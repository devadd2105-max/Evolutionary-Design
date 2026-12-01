import test from 'node:test';
import assert from 'node:assert/strict';
import { loadDesign, saveDesign } from '../src/ui/storage.js';
import { CHALLENGES } from '../src/challenges/index.js';

const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };

test('saved designs load back, but oversized or duplicated ones are ignored', () => {
  const ch = CHALLENGES.bridge;
  const good = { nodes: ch.fixed.map(n => ({ ...n })), members: ch.required.map(([a, b]) => ({ a, b, size: 4 })) };
  saveDesign('bridge', good);
  assert.deepEqual(loadDesign('bridge', ch), good);
  saveDesign('bridge', { ...good, members: [...good.members, { a: 1, b: 0, size: 4 }] });
  assert.equal(loadDesign('bridge', ch), null);
  saveDesign('bridge', { ...good, members: Array.from({ length: 20000 }, () => ({ a: 0, b: 1, size: 4 })) });
  assert.equal(loadDesign('bridge', ch), null);
});
