import { analyse } from '../sim/analyse.js';
import { simulate } from '../sim/dynamics.js';
import { DIAMETERS } from '../sim/truss.js';

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const MAX = DIAMETERS.length - 1;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const clone = d => ({ nodes: d.nodes.map(n => ({ ...n })), members: d.members.map(m => ({ ...m })) });
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const pick = (r, a) => a[Math.floor(r() * a.length)];

// Remove duplicates, restore required members, drop joints that hang loose.
export function repair(design, ch) {
  const { nodes } = design;
  const nf = ch.fixed.length, seen = new Set(), members = [];
  const add = m => {
    if (m.a === m.b || !nodes[m.a] || !nodes[m.b] || dist(nodes[m.a], nodes[m.b]) < 0.8) return;
    const k = Math.min(m.a, m.b) + ':' + Math.max(m.a, m.b);
    if (!seen.has(k)) { seen.add(k); members.push(m); }
  };
  design.members.forEach(add);
  for (const [a, b] of ch.required) add({ a, b, size: 4 });
  const degree = nodes.map(() => 0);
  for (const m of members) { degree[m.a]++; degree[m.b]++; }
  const loose = nodes.findIndex((_, i) => i >= nf && degree[i] < 2);
  if (loose >= 0) {
    const shift = i => (i > loose ? i - 1 : i);
    return repair({ nodes: nodes.filter((_, i) => i !== loose),
      members: members.filter(m => m.a !== loose && m.b !== loose)
        .map(m => ({ ...m, a: shift(m.a), b: shift(m.b) })) }, ch);
  }
  return { nodes, members };
}

const randomPoint = (ch, r) => ({
  x: ch.bounds.x0 + r() * (ch.bounds.x1 - ch.bounds.x0),
  y: ch.bounds.y0 + r() * (ch.bounds.y1 - ch.bounds.y0),
});
function nearest(nodes, i, k) {
  return nodes.map((n, j) => [dist(n, nodes[i]), j]).filter(([, j]) => j !== i)
    .sort((a, b) => a[0] - b[0]).slice(0, k).map(([, j]) => j);
}
export function randomDesign(ch, r) {
  const nodes = ch.fixed.map(n => ({ ...n }));
  const count = ch.free[0] + Math.floor(r() * (ch.free[1] - ch.free[0] + 1));
  for (let i = 0; i < count; i++) nodes.push(randomPoint(ch, r));
  const members = [], k = 3 + Math.floor(r() * 3);
  nodes.forEach((_, i) => nearest(nodes, i, k).forEach(j => members.push({ a: i, b: j, size: 4 + Math.floor(r() * 4) })));
  return repair({ nodes, members }, ch);
}

export function mutate(design, ch, r) {
  const d = clone(design);
  const nf = ch.fixed.length;
  const times = 1 + Math.floor(r() * 3);
  for (let t = 0; t < times; t++) {
    const roll = r();
    const free = d.nodes.length - nf;
    if (r() < 0.12 && d.members.length && d.nodes.length < nf + ch.free[1]) {
      // split a member and brace the new joint: shortens members that would buckle
      const i = Math.floor(r() * d.members.length), m = d.members[i], c = d.nodes.length;
      const p = d.nodes[m.a], q = d.nodes[m.b];
      d.nodes.push({ x: clamp((p.x + q.x) / 2 + (r() - 0.5), ch.bounds.x0, ch.bounds.x1),
        y: clamp((p.y + q.y) / 2 + (r() - 0.5) * 3, ch.bounds.y0, ch.bounds.y1) });
      d.members[i] = { a: m.a, b: c, size: m.size };
      d.members.push({ a: c, b: m.b, size: m.size });
      for (const j of nearest(d.nodes, c, 4)) d.members.push({ a: c, b: j, size: 1 });
      continue;
    }
    if (roll < 0.3 && d.nodes.length > nf) {
      const n = d.nodes[nf + Math.floor(r() * (d.nodes.length - nf))];
      if (!n) continue;
      const step = r() < 0.5 ? 0.4 : 2;
      n.x = clamp(n.x + (r() - 0.5) * step, ch.bounds.x0, ch.bounds.x1);
      n.y = clamp(n.y + (r() - 0.5) * step, ch.bounds.y0, ch.bounds.y1);
    } else if (roll < 0.55 && d.members.length) {
      const m = pick(r, d.members);
      m.size = clamp(m.size + (r() < 0.6 ? -1 : 1), 0, MAX);
    } else if (roll < 0.75 && d.members.length > 3) {
      d.members.splice(Math.floor(r() * d.members.length), 1);
    } else if (roll < 0.85) {
      const a = Math.floor(r() * d.nodes.length);
      d.members.push({ a, b: pick(r, nearest(d.nodes, a, 5)), size: 3 + Math.floor(r() * 3) });
    } else if (roll < 0.92 && free < ch.free[1]) {
      d.nodes.push(randomPoint(ch, r));
      const a = d.nodes.length - 1;
      for (const b of nearest(d.nodes, a, 3)) d.members.push({ a, b, size: 3 });
    } else if (free > 1) {
      const gone = nf + Math.floor(r() * free);
      d.nodes.splice(gone, 1);
      d.members = d.members.filter(m => m.a !== gone && m.b !== gone)
        .map(m => ({ ...m, a: m.a > gone ? m.a - 1 : m.a, b: m.b > gone ? m.b - 1 : m.b }));
    }
  }
  return repair(d, ch);
}

// Take joints from one side of a cut line from each parent.
export function crossover(p, q, ch, r) {
  const nf = ch.fixed.length;
  const cut = ch.bounds.x0 + r() * (ch.bounds.x1 - ch.bounds.x0);
  const nodes = ch.fixed.map(n => ({ ...n }));
  const maps = [p, q].map((parent, side) => {
    const map = new Map(ch.fixed.map((_, i) => [i, i]));
    parent.nodes.forEach((n, i) => {
      if (i >= nf && (n.x < cut) === (side === 0) && nodes.length < nf + ch.free[1]) {
        map.set(i, nodes.length);
        nodes.push({ ...n });
      }
    });
    return map;
  });
  const members = [];
  [p, q].forEach((parent, side) => parent.members.forEach(m => {
    if (maps[side].has(m.a) && maps[side].has(m.b)) members.push({ a: maps[side].get(m.a), b: maps[side].get(m.b), size: m.size });
  }));
  for (let i = nf; i < nodes.length; i++) {
    for (const j of nearest(nodes, i, 2)) if (r() < 0.5) members.push({ a: i, b: j, size: 4 });
  }
  return repair({ nodes, members }, ch);
}

export function score(design, ch, cond) {
  const res = analyse(design, ch, cond);
  if (!res.stable) return { score: 1e12, res };
  const over = Math.max(0, res.maxUtil - 1) + Math.max(0, res.deflection / ch.limit - 1);
  return { score: res.mass * (1 + 4 * over) + (over > 0 ? 2000 : 0), res };
}

// Engineer's hint: thicken overstressed members and slim idle ones.
function resize(design, res, r) {
  const d = clone(design);
  d.members.forEach((m, i) => {
    const u = res.members[i].util;
    if (u > 1) m.size = clamp(m.size + (u > 2 ? 2 : 1), 0, MAX);
    else if (u < 0.5 && r() < 0.5) m.size = clamp(m.size - 1, 0, MAX);
  });
  return d;
}

// Drop one of the least-used members: idle steel is wasted mass.
function prune(design, res, ch, r) {
  const idle = res.members.map((m, i) => [m.util, i]).sort((a, b) => a[0] - b[0]);
  const gone = idle[Math.floor(r() * Math.min(4, idle.length))][1];
  const d = clone(design);
  d.members.splice(gone, 1);
  return repair(d, ch);
}

export function createEvolution(ch, cond, { seed = 1, size = 80 } = {}) {
  const r = rng(seed);
  const make = design => ({ design, ...score(design, ch, cond) });
  const populate = () => {
    const fresh = [];
    for (let tries = 0; fresh.length < size && tries < size * 20; tries++) {
      const s = make(randomDesign(ch, r));
      if (s.res.stable) fresh.push(s);
    }
    while (fresh.length < size) fresh.push(make(randomDesign(ch, r)));
    return fresh.sort((a, b) => a.score - b.score);
  };
  let pop = populate();
  // champion = best ever; mark = this lineage's last real improvement
  // A champion must also come through the time-stepping test with nothing broken.
  const proven = s => {
    if (simulate(s.design, ch, cond).broken === 0) return true;
    s.score = s.score * 3 + 2000;
    s.res = { ...s.res, passes: false };
    return false;
  };
  const firstProven = () => {
    while (pop[0].res.passes && !proven(pop[0])) pop.sort((a, b) => a.score - b.score);
    return pop[0];
  };
  let champion = firstProven(), mark = pop[0].score, stale = 0, lineage = 1;
  let generation = 0;
  const tournament = () => {
    let best = pick(r, pop);
    for (let i = 0; i < 2; i++) { const c = pick(r, pop); if (c.score < best.score) best = c; }
    return best;
  };
  return {
    get best() { return champion; },
    get lineage() { return lineage; },
    get generation() { return generation; },
    step() {
      const next = pop.slice(0, 4);
      if (pop[0].res.stable) next.push(make(resize(pop[0].design, pop[0].res, r)));
      while (next.length < size) {
        const a = tournament();
        let child;
        const dice = r();
        if (dice < 0.2 && a.res.stable) child = resize(a.design, a.res, r);
        else if (dice < 0.3 && a.res.stable) child = prune(a.design, a.res, ch, r);
        else child = mutate(r() < 0.35 ? crossover(a.design, tournament().design, ch, r) : a.design, ch, r);
        // diversity: a few fresh designs every generation
        if (r() < 0.04) child = randomDesign(ch, r);
        next.push(make(child));
      }
      pop = next.sort((a, b) => a.score - b.score);
      generation++;
      const top = pop[0];
      if (top.score < champion.score) {
        if (!top.res.passes) champion = top;
        // testing takes time, so only crown a passing design that is clearly lighter
        else if (!champion.res.passes || top.score < champion.score * 0.98) {
          if (proven(top)) champion = top;
          else pop.sort((a, b) => a.score - b.score);
        }
      }
      if (pop[0].score < mark * 0.995) { mark = pop[0].score; stale = 0; } else stale++;
      // Stuck: start a new family from scratch, but remember the champion.
      if (stale >= 250) {
        pop = populate();
        mark = pop[0].score; stale = 0; lineage++;
      }
      return champion;
    },
  };
}
