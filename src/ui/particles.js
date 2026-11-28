// Sparks, dust and splashes. Purely visual.
export function createParticles() {
  let list = [];
  return {
    burst(x, y, colour, count = 14) {
      if (list.length > 400) return;
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2, v = 30 + Math.random() * 140;
        list.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, life: 0.5 + Math.random() * 0.6, size: 1.5 + Math.random() * 2.5, colour });
      }
    },
    update(dt) {
      for (const p of list) { p.life -= dt; p.vy += 320 * dt; p.x += p.vx * dt; p.y += p.vy * dt; }
      list = list.filter(p => p.life > 0);
    },
    draw(g) {
      for (const p of list) {
        g.globalAlpha = Math.min(1, p.life * 2);
        g.fillStyle = p.colour;
        g.beginPath(); g.arc(p.x, p.y, p.size, 0, 7); g.fill();
      }
      g.globalAlpha = 1;
    },
    clear() { list = []; },
    get count() { return list.length; },
  };
}
