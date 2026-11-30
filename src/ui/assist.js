// Help for people building their own: ready-made shapes and a "fix it for me".
import { analyse } from '../sim/analyse.js';
import { DIAMETERS } from '../sim/truss.js';
import { CALM } from '../sim/conditions.js';
import { starterDesign } from './starters.js';

const joined = (members, a, b) => members.some(m => (m.a === a && m.b === b) || (m.a === b && m.b === a));
const length = (nodes, a, b) => Math.hypot(nodes[a].x - nodes[b].x, nodes[a].y - nodes[b].y);

function build(ch, fn) {
  const nodes = ch.fixed.map(n => ({ ...n })), members = [];
  const joint = (x, y) => nodes.push({ x, y }) - 1;
  const beam = (a, b, size = 5) => { if (!joined(members, a, b)) members.push({ a, b, size }); };
  for (const [a, b] of ch.required) beam(a, b);
  fn(joint, beam);
  return { nodes, members };
}

// Bridge shapes put one joint above (or below) each of the inner deck joints 1 to 4.
function chorded(ch, heights, diagonal) {
  return build(ch, (joint, beam) => {
    const top = heights.map((y, i) => joint((i + 1) * 4, y));
    beam(0, top[0]); beam(top[3], 5);
    top.forEach((t, i) => { beam(i + 1, t); if (i) beam(top[i - 1], t); });
    for (let i = 0; i < 3; i++) diagonal(i) ? beam(top[i], i + 2) : beam(i + 1, top[i + 1]);
  });
}
export const SHAPES = {
  bridge: [
    { name: 'Triangles', make: (ch, h) => build(ch, (joint, beam) => {
      const top = [2, 6, 10, 14, 18].map(x => joint(x, h));
      top.forEach((t, i) => { beam(i, t); beam(t, i + 1); if (i) beam(top[i - 1], t); });
    }) },
    { name: 'Braced box', make: (ch, h) => chorded(ch, [h, h, h, h], i => i < 2) },
    { name: 'Arch', make: (ch, h) => chorded(ch, [0.7 * h, h, h, 0.7 * h], i => i < 2) },
    { name: 'Under-deck', make: (ch, h) => chorded(ch, [0.7, 1, 1, 0.7].map(f => -f * Math.min(h, -ch.bounds.y0)), i => i >= 2) },
  ],
  tower: [{ name: 'Tapered', make: (ch) => starterDesign('tower', ch) }],
  crane: [{ name: 'Truss jib', make: (ch) => starterDesign('crane', ch) }],
};

// Joints that cannot hold anything yet: a free joint needs two beams, a marked one needs one.
export function looseJoints(design, ch) {
  const degree = design.nodes.map(() => 0);
  for (const m of design.members) { degree[m.a]++; degree[m.b]++; }
  return degree.flatMap((d, i) => (d < (i < ch.fixed.length ? 1 : 2) ? [i] : []));
}

function brace(design, ch) {
  const { nodes } = design;
  // whether a shape can fold does not depend on the weather, so test it on a calm day
  const stable = members => analyse({ nodes, members }, ch, CALM).stable;
  if (looseJoints(design, ch).length === 0 && stable(design.members)) return design.members;
  for (const reach of [5, 7, 10, 25]) {
    const extra = [];
    for (let a = 0; a < nodes.length; a++) for (let b = a + 1; b < nodes.length; b++) {
      const L = length(nodes, a, b);
      if (L >= 0.8 && L <= reach && !joined(design.members, a, b)) extra.push({ a, b, size: 4, L });
    }
    let members = [...design.members, ...extra];
    const loose = list => looseJoints({ nodes, members: list }, ch).length > 0;
    if (loose(members) || !stable(members)) continue;
    // take the added braces away again, longest first, wherever the shape still holds
    for (const e of extra.sort((p, q) => q.L - p.L)) {
      const without = members.filter(m => m !== e);
      if (!loose(without) && stable(without)) members = without;
    }
    return members.map(({ a, b, size }) => ({ a, b, size }));
  }
  return null;
}

// Adds missing braces, then thickens whatever is over its limit. Returns null if the
// joints given cannot make a stable shape at all. The input is not changed.
export function fix(input, ch, cond) {
  // drop joints that have no beams at all
  const used = new Set(input.members.flatMap(m => [m.a, m.b]));
  const map = new Map();
  const nodes = input.nodes.filter((n, i) => (i < ch.fixed.length || used.has(i)) && map.set(i, map.size)).map(n => ({ ...n }));
  const start = { nodes, members: input.members.map(m => ({ ...m, a: map.get(m.a), b: map.get(m.b) })) };
  const members = brace(start, ch)?.map(m => ({ ...m }));
  if (!members) return null;
  const design = { nodes, members };
  const top = DIAMETERS.length - 1;
  let res = analyse(design, ch, cond);
  for (let round = 0; round < 2 * DIAMETERS.length && !res.passes; round++) {
    let grew = false;
    const over = res.members.some(m => m.util > 1);
    members.forEach((m, i) => {
      if (m.size < top && (!over || res.members[i].util > 1)) { m.size++; grew = true; }
    });
    if (!grew) break;
    res = analyse(design, ch, cond);
  }
  return { design, passes: res.passes, added: members.length - input.members.length };
}
