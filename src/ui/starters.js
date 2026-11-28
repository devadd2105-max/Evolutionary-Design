// Simple, deliberately heavy designs to give builders something to improve.
export function starterDesign(key, ch) {
  const nodes = ch.fixed.map(n => ({ ...n }));
  const members = [];
  const joint = (x, y) => nodes.push({ x, y }) - 1;
  const beam = (a, b, size = 6) => members.push({ a, b, size });
  for (const [a, b] of ch.required) beam(a, b);
  if (key === 'bridge') {
    const top = [2, 6, 10, 14, 18].map(x => joint(x, 3.5));
    top.forEach((t, i) => { beam(i, t); beam(t, i + 1); if (i) beam(top[i - 1], t); });
  } else if (key === 'tower') {
    let left = 0, right = 1;
    for (const [y, half] of [[5, 3.5], [10, 2.5], [15, 2]]) {
      const l = joint(-half, y), r = joint(half, y);
      beam(left, l, 7); beam(right, r, 7); beam(l, r); beam(left, r);
      left = l; right = r;
    }
    beam(left, 2, 7); beam(right, 3, 7); beam(left, 3);
  } else {
    const a = joint(4, 1.5), b = joint(8, 2.5), c = joint(4, 4), d = joint(8, 4);
    beam(0, a, 7); beam(a, b, 7); beam(b, 2, 7);
    beam(1, c); beam(c, d); beam(d, 2);
    beam(1, a); beam(a, c); beam(c, b); beam(b, d);
  }
  return { nodes, members };
}
