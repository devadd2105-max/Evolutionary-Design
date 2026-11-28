// A static challenge is fully described here. groundY is where water is measured from.
const line = (n, f) => Array.from({ length: n }, (_, i) => f(i));
export const CHALLENGES = {
  bridge: {
    name: 'Bridge', brief: 'Cross a 20 m gap carrying 200 kN of traffic, spread out or bunched up.',
    fixed: line(6, i => ({ x: i * 4, y: 0, support: i === 0 ? 'pin' : i === 5 ? 'roller' : null })),
    required: line(5, i => [i, i + 1]),
    loads: [1, 2, 3, 4].map(node => ({ node, fy: -50e3 })),
    // traffic is rarely spread evenly, so every design is also checked with it bunched up
    cases: [[[1, 75e3], [2, 75e3]], [[3, 75e3], [4, 75e3]], [[2, 75e3], [3, 75e3]], [[1, 100e3]], [[2, 100e3]], [[3, 100e3]], [[4, 100e3]]],
    deck: [0, 1, 2, 3, 4, 5], deckWidth: 4, bounds: { x0: 0, x1: 20, y0: -3, y1: 7 },
    groundY: -4, free: [3, 7], limit: 20 / 200,
  },
  tower: {
    name: 'Tower', brief: 'Hold a 100 kN platform 20 m above the ground.',
    fixed: [{ x: -4, y: 0, support: 'pin' }, { x: 4, y: 0, support: 'pin' },
      { x: -1, y: 20 }, { x: 1, y: 20 }],
    required: [[2, 3]],
    loads: [{ node: 2, fy: -50e3 }, { node: 3, fy: -50e3 }],
    deck: [2, 3], deckWidth: 3, bounds: { x0: -4, x1: 4, y0: 1, y1: 19 },
    groundY: 0, free: [6, 12], limit: 20 / 100,
  },
  crane: {
    name: 'Crane arm', brief: 'Reach 12 m from a wall and hold 60 kN at the tip.',
    fixed: [{ x: 0, y: 0, support: 'pin' }, { x: 0, y: 4, support: 'pin' }, { x: 12, y: 4 }],
    required: [],
    loads: [{ node: 2, fy: -60e3 }],
    deck: [], deckWidth: 0, bounds: { x0: 1, x1: 11, y0: -1, y1: 7 },
    groundY: -6, free: [2, 6], limit: 12 / 100,
  },
};

// The same challenge asked to carry a heavier or lighter working load.
export function withDuty(ch, factor) {
  if (!ch.cases || factor === 1) return ch;
  return { ...ch, loads: ch.loads.map(l => ({ ...l, fy: l.fy * factor })),
    cases: ch.cases.map(c => c.map(([node, weight]) => [node, weight * factor])) };
}
