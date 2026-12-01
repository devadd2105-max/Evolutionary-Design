// Remember each hand-built design in this browser. Anything unreadable is ignored.
const name = key => `evolve:design:${key}`;
export function saveDesign(key, design) {
  try { localStorage.setItem(name(key), JSON.stringify(design)); } catch { /* storage may be blocked */ }
}
export function loadDesign(key, ch) {
  try {
    const d = JSON.parse(localStorage.getItem(name(key)));
    const valid = Array.isArray(d?.nodes) && Array.isArray(d?.members) && d.nodes.length >= ch.fixed.length && d.nodes.length <= 40 && d.members.length <= 780
      && ch.fixed.every((n, i) => d.nodes[i].x === n.x && d.nodes[i].y === n.y && d.nodes[i].support === n.support)
      && d.nodes.every(n => Number.isFinite(n.x) && Number.isFinite(n.y))
      && d.members.every(m => d.nodes[m.a] && d.nodes[m.b] && m.a !== m.b && Number.isInteger(m.size) && m.size >= 0 && m.size <= 9)
      && new Set(d.members.map(m => `${Math.min(m.a, m.b)}-${Math.max(m.a, m.b)}`)).size === d.members.length;
    return valid ? d : null;
  } catch { return null; }
}
