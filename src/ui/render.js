import { DIAMETERS } from '../sim/truss.js';

function fit(canvas) {
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  const w = canvas.clientWidth || 800, h = canvas.clientHeight || 500;
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
  }
  const g = canvas.getContext('2d');
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  return { g, w, h };
}

const isDark = () => document.documentElement.dataset.theme === 'dark';

export function createRenderer(canvas) {
  // World (metres) to CSS pixels.
  function view(ch) {
    const W = canvas.clientWidth || 800, H = canvas.clientHeight || 500;
    const xs = ch.fixed.map(n => n.x).concat(ch.bounds.x0, ch.bounds.x1);
    const ys = ch.fixed.map(n => n.y).concat(ch.bounds.y0, ch.bounds.y1, ch.groundY);
    const pad = ch.pad ?? 1.2;
    const x0 = Math.min(...xs) - pad, x1 = Math.max(...xs) + pad, y0 = Math.min(...ys) - 1.2, y1 = Math.max(...ys) + 2;
    const k = Math.min(W / (x1 - x0), H / (y1 - y0));
    const ox = (W - k * (x1 - x0)) / 2, oy = (H - k * (y1 - y0)) / 2;
    return { k, W, H, X: x => ox + (x - x0) * k, Y: y => H - oy - (y - y0) * k,
      x: px => (px - ox) / k + x0, y: py => (H - oy - py) / k + y0 };
  }

  function draw({ ch, key, cond, design, res, build, picked, ghost, loose = [], disp, scale, t = 0, ground = 0, ramp = 1, member, particles, vehicles, road, cursor }) {
    const { g, w: W, h: H } = fit(canvas);
    const v = view(ch);
    const line = (x1, y1, x2, y2) => { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); };
    // night scene for dark mode: pick the second colour
    const dark = isDark();
    const tone = (day, night) => (dark ? night : day);
    const ink = tone('#0d1b4c', '#c9d4ff');

    const sky = g.createLinearGradient(0, 0, 0, H);
    const storm = Math.min(1, cond.wind / 320 + cond.rain / 1500);
    sky.addColorStop(0, tone(`hsl(222 ${90 - 55 * storm}% ${94 - 20 * storm}%)`, `hsl(228 ${48 - 30 * storm}% ${9 + 7 * storm}%)`));
    sky.addColorStop(1, tone('#fbfcff', '#18213f'));
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H);

    g.strokeStyle = tone('#2346d812', '#8fa6ff14'); g.lineWidth = 1;
    for (let x = Math.ceil(v.x(0) / 2) * 2; v.X(x) < W; x += 2) line(v.X(x), 0, v.X(x), H);
    for (let y = Math.ceil(v.y(H) / 2) * 2; v.Y(y) > 0; y += 2) line(0, v.Y(y), W, v.Y(y));

    if (build) {
      const b = ch.bounds;
      g.setLineDash([3, 5]); g.strokeStyle = tone('#2346d877', '#8fa6ff88');
      g.strokeRect(v.X(b.x0), v.Y(b.y1), (b.x1 - b.x0) * v.k, (b.y1 - b.y0) * v.k);
      g.setLineDash([]);
      g.fillStyle = tone('#2346d833', '#8fa6ff44');
      for (let x = Math.ceil(b.x0); x <= b.x1; x++) for (let y = Math.ceil(b.y0); y <= b.y1; y++) g.fillRect(v.X(x) - 1, v.Y(y) - 1, 2, 2);
    }

    const floorY = v.Y(ch.groundY);
    // sun (a moon at night) and clouds fade out as the weather worsens
    g.globalAlpha = 1 - storm * 0.85;
    g.fillStyle = tone('#ffd23f', '#e8ecff');
    g.beginPath(); g.arc(W - 62, 62, 22, 0, 7); g.fill();
    g.globalAlpha = 1;
    g.fillStyle = storm > 0.3 ? tone('#8e99b8aa', '#3b466baa') : tone('#ffffffcc', '#8fa6ff22');
    for (let i = 0; i < 4; i++) {
      const x = ((i * 0.29 * W + t * (6 + cond.wind / 6)) % (W + 160)) - 80, y = 38 + (i % 3) * 30;
      g.beginPath();
      for (const [dx, dy, r] of [[0, 0, 17], [20, -9, 21], [42, 0, 16], [21, 4, 19]]) { g.moveTo(x + dx + r, y + dy); g.arc(x + dx, y + dy, r, 0, 7); }
      g.fill();
    }
    // distant city skyline
    g.fillStyle = tone('#2346d814', '#8fa6ff1c');
    for (let i = 0, x = 0; x < W; i++) {
      const bw = 22 + (i * 37) % 30, bh = 20 + (i * 53) % 70;
      g.fillRect(x + ground * 0.3, floorY - bh, bw - 4, bh);
      x += bw;
    }
    const earth = g.createLinearGradient(0, floorY, 0, H);
    earth.addColorStop(0, tone('#c9b48c', '#5a4c38')); earth.addColorStop(1, tone('#8f7a58', '#33291d'));
    g.fillStyle = earth;
    g.fillRect(0, floorY, W, H);
    g.fillStyle = tone('#5f8f55', '#3d6b3f');
    g.fillRect(0, floorY - 2, W, 5);
    if (key === 'crane') {
      const wall = v.X(0) + ground;
      g.fillStyle = tone('#6d7690', '#3d4663'); g.fillRect(0, 0, wall, floorY);
      g.strokeStyle = '#ffffff22'; g.lineWidth = 1;
      for (let y = 18; y < floorY; y += 22) line(0, y, wall, y);
    }
    if (key === 'bridge') {
      for (const x of [ch.fixed[0].x, ch.fixed.at(-1).x]) {
        const px = v.X(x) + ground, top = v.Y(0) + 15;
        g.fillStyle = tone('#8d96ae', '#4d5878'); g.fillRect(px - 12, top, 24, floorY - top);
        g.fillStyle = '#6d7690'; g.fillRect(px - 17, top, 34, 7);
      }
    }

    if (cond.rain > 0) {
      g.strokeStyle = '#5b7ee599'; g.lineWidth = 1.2;
      const floor = Math.max(1, v.Y(ch.groundY));
      for (let i = 0; i < Math.min(240, 30 + cond.rain / 4); i++) {
        const x = (i * 137.5) % W, y = (i * 71.3 + t * 620) % floor;
        line(x, y, x - 2 - cond.wind / 40, y + 11);
      }
    }
    if (cond.wind > 0) {
      g.strokeStyle = tone('#47558a55', '#a9b8ee55'); g.lineWidth = 1.5;
      for (let i = 0; i < Math.ceil(cond.wind / 22); i++) {
        const y = (i * 97.7) % Math.max(1, v.Y(ch.groundY) - 20) + 10;
        const x = (i * 211.3 + t * cond.wind * 2.5) % (W + 80) - 60;
        line(x, y, x + 20 + cond.wind / 8, y);
      }
    }

    if (design) {
      const point = i => {
        const n = design.nodes[i];
        return [v.X(n.x + (disp ? disp[2 * i] * scale : 0)) + ground, v.Y(n.y + (disp ? disp[2 * i + 1] * scale : 0))];
      };
      const P = point;
      g.lineCap = 'round';
      design.members.forEach((m, i) => {
        const info = res?.members[i];
        const status = member?.[i] ?? 0;
        const over = !member && info && info.util > 1;
        const [ax, ay] = P(m.a), [bx, by] = P(m.b);
        const width = Math.max(2.5, 1.8 + DIAMETERS[m.size] * v.k * 0.55);
        const colour = status ? '#f59e0b' : !info ? tone('#4b5675', '#8d98bd') : over ? '#f59e0b'
          : info.force >= 0 ? `hsl(227 72% ${70 - 30 * Math.min(1, info.util)}%)` : `hsl(350 76% ${72 - 28 * Math.min(1, info.util)}%)`;
        // dark edge, body, then a highlight so each beam reads as a tube
        const tube = path => {
          for (const [w, c] of [[width + 2, '#0d1b4c55'], [width, colour], [width * 0.28, '#ffffff66']]) {
            g.lineWidth = w; g.strokeStyle = c;
            path(); g.stroke();
          }
        };
        const from = (x1, y1, x2, y2) => () => { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); };
        if (status === 2) {
          // snapped: two stubs
          tube(from(ax, ay, ax + (bx - ax) * 0.4, ay + (by - ay) * 0.4));
          tube(from(bx, by, bx + (ax - bx) * 0.4, by + (ay - by) * 0.4));
        } else if (status === 3) {
          // buckled: bowed sideways
          const L = Math.hypot(bx - ax, by - ay) || 1, bow = Math.min(26, L * 0.18);
          tube(() => { g.beginPath(); g.moveTo(ax, ay); g.quadraticCurveTo((ax + bx) / 2 - (by - ay) / L * bow, (ay + by) / 2 + (bx - ax) / L * bow, bx, by); });
        } else {
          if (over) g.setLineDash([9, width + 5]);
          tube(from(ax, ay, bx, by));
          g.setLineDash([]);
        }
      });
      design.nodes.forEach((n, i) => {
        const [x, y] = P(i);
        if (n.support) {
          g.fillStyle = ink;
          g.beginPath(); g.moveTo(x, y); g.lineTo(x - 11, y + 16); g.lineTo(x + 11, y + 16); g.fill();
        }
        g.beginPath(); g.arc(x, y, build ? 6 : 4, 0, 7);
        g.fillStyle = i === picked ? '#ffd23f' : '#fff'; g.fill();
        g.lineWidth = 2; g.strokeStyle = '#0d1b4c'; g.stroke();
      });
      g.strokeStyle = '#e0334b'; g.lineWidth = 2.5;
      for (const i of loose) {
        if (!design.nodes[i]) continue;
        const [x, y] = P(i);
        g.beginPath(); g.arc(x, y, 11, 0, 7); g.stroke();
      }
    } else {
      for (const n of ch.fixed) {
        g.beginPath(); g.arc(v.X(n.x), v.Y(n.y), 6, 0, 7);
        g.fillStyle = '#ffd23f'; g.fill(); g.strokeStyle = '#0d1b4c'; g.lineWidth = 2; g.stroke();
      }
    }

    // the beam about to be drawn, snapped to where it will land
    if (ghost) {
      const x1 = v.X(ghost.from.x), y1 = v.Y(ghost.from.y), x2 = v.X(ghost.to.x), y2 = v.Y(ghost.to.y);
      g.setLineDash([6, 6]); g.strokeStyle = tone('#2346d8', '#8fa6ff'); g.lineWidth = 2.5;
      line(x1, y1, x2, y2);
      g.setLineDash([]);
      for (const [x, y] of [[x1, y1], [x2, y2]]) { g.beginPath(); g.arc(x, y, 7, 0, 7); g.fillStyle = '#ffd23f'; g.fill(); g.stroke(); }
      const long = Math.hypot(ghost.to.x - ghost.from.x, ghost.to.y - ghost.from.y);
      g.font = '700 12px system-ui'; g.textAlign = 'center';
      g.fillStyle = '#0d1b4c'; g.beginPath(); g.roundRect(x2 - 25, y2 - 34, 50, 18, 6); g.fill();
      g.fillStyle = '#fff'; g.fillText(`${long.toFixed(1)} m`, x2, y2 - 21);
      g.textAlign = 'left';
    }

    // where the keyboard is pointing
    if (cursor) {
      const x = v.X(cursor.x), y = v.Y(cursor.y);
      g.strokeStyle = '#f59e0b'; g.lineWidth = 3;
      g.beginPath(); g.arc(x, y, 12, 0, 7); g.stroke();
      line(x - 19, y, x - 8, y); line(x + 8, y, x + 19, y); line(x, y - 19, x, y - 8); line(x, y + 8, x, y + 19);
    }

    if (road) {
      const y = v.Y(0), left = v.X(ch.fixed[0].x), right = v.X(ch.fixed.at(-1).x);
      g.fillStyle = tone('#3d4663', '#6a7598');
      g.fillRect(0, y - 1, left, 7);
      g.fillRect(right, y - 1, W - right, 7);
    }
    if (vehicles) for (const car of vehicles) drawVehicle(g, v, car);

    g.font = `700 ${W < 500 ? 10 : 12}px system-ui`; g.textAlign = 'center';
    for (const l of ch.loads) {
      const n = ch.fixed[l.node];
      // the label rides with its joint, including when it falls
      const moved = design && disp && design.nodes[l.node];
      const x = v.X(n.x + (moved ? disp[2 * l.node] * scale : 0)) + ground;
      const y = v.Y(n.y + (moved ? disp[2 * l.node + 1] * scale : 0)) - 12;
      const text = `↓ ${-l.fy / 1000} kN`;
      const width = g.measureText(text).width + 10;
      // keep neighbouring tower labels apart
      const dx = key === 'tower' ? (l.node === 2 ? -width / 2 : width / 2) : 0;
      g.fillStyle = '#0d1b4cdd';
      g.beginPath(); g.roundRect(x + dx - width / 2, y - 14, width, 18, 6); g.fill();
      g.fillStyle = '#ffd23f'; g.fillText(text, x + dx, y - 1);
    }
    g.textAlign = 'left';

    if (cond.depth > 0 && ramp > 0) {
      // during a test the water rises with the load
      const level = ramp * ramp * (3 - 2 * ramp);
      const top = v.Y(ch.groundY + cond.depth * level);
      const wave = (x, shift, amp) => top + (cond.flow ? Math.sin(x / 30 - t * cond.flow * 2 + shift) * amp : 0);
      for (const [shift, amp, colour] of [[0, 2 + cond.flow / 2, '#2f6bff30'], [2.4, 1 + cond.flow / 3, '#1747c428']]) {
        g.fillStyle = colour;
        g.beginPath(); g.moveTo(0, H);
        for (let x = 0; x <= W + 12; x += 12) g.lineTo(x, wave(x, shift, amp));
        g.lineTo(W, H); g.fill();
      }
      g.strokeStyle = '#ffffffbb'; g.lineWidth = 2; g.beginPath();
      for (let x = 0; x <= W + 12; x += 12) g.lineTo(x, wave(x, 0, 2 + cond.flow / 2));
      g.stroke();
    }
    particles?.draw(g);
    g.fillStyle = tone('#34406b', '#c9d4ff'); g.font = '600 12px system-ui';
    const labels = [cond.wind && `Wind ${cond.wind} km/h →`, cond.depth && `Water ${cond.depth} m`, cond.rain && `Rain ${cond.rain} mm`, cond.pga && `Shaking ${cond.pga} g`].filter(Boolean);
    labels.forEach((s, i) => g.fillText(s, 12, 20 + i * 16));
    if (disp && scale > 1.5) { g.textAlign = 'right'; g.fillText(`Movement drawn ×${Math.round(scale)}`, W - 12, 20); g.textAlign = 'left'; }
  }

  return { view, draw, resize: () => fit(canvas) };
}

// Simple side views, drawn in metres with the front of the vehicle at x = 0.
function drawVehicle(g, v, car) {
  if (car.done || v.X(car.x) < -20 || v.X(car.x - car.length) > v.W + 20) return;
  const k = v.k, L = car.length;
  g.save();
  g.translate(v.X(car.x - L / 2), v.Y(car.drawY));
  g.rotate(-car.angle);
  g.translate(L / 2 * k, 0);
  const box = (x, y, w, h, colour, r = 0.2) => {
    g.fillStyle = colour;
    g.beginPath(); g.roundRect(x * k, -(y + h) * k - 3, w * k, h * k, r * k); g.fill();
  };
  const wheel = (back, r) => {
    g.beginPath(); g.arc(-back * k, -r * k - 3, r * k, 0, 7);
    g.fillStyle = '#10162e'; g.fill();
    g.beginPath(); g.arc(-back * k, -r * k - 3, r * k * 0.4, 0, 7);
    g.fillStyle = '#cfd6ea'; g.fill();
  };
  if (car.type === 'truck') {
    const heavy = Math.min(1, (car.tonnes - 10) / 50);
    box(-L, 0.7, L - 2.5, 2.1, `hsl(${45 - 40 * heavy} 90% ${60 - 12 * heavy}%)`, 0.15);
    box(-2.35, 0.5, 2.35, 1.9, '#2346d8', 0.35);
    box(-1.05, 1.45, 0.85, 0.7, '#bfe0ff', 0.12);
    for (const [back] of car.axles) wheel(back, 0.55);
    g.fillStyle = '#10162e'; g.font = `800 ${Math.max(9, 0.8 * k)}px system-ui`; g.textAlign = 'center';
    g.fillText(`${car.tonnes} t`, -(L + 2.5) / 2 * k, -1.5 * k - 3);
    g.textAlign = 'left';
  } else if (car.type === 'car') {
    box(-3.3, 0.9, 2.2, 0.75, '#e0334b', 0.35);
    box(-L, 0.35, L, 0.75, '#e0334b', 0.35);
    box(-2.9, 1.05, 0.75, 0.45, '#bfe0ff', 0.08);
    box(-2, 1.05, 0.75, 0.45, '#bfe0ff', 0.08);
    for (const [back] of car.axles) wheel(back, 0.38);
  } else {
    const bike = car.type === 'motorbike';
    for (const [back] of car.axles) wheel(back, bike ? 0.36 : 0.4);
    g.strokeStyle = bike ? '#ff8a00' : '#0f9d6c'; g.lineWidth = Math.max(2, (bike ? 0.28 : 0.1) * k);
    const line = points => {
      g.beginPath();
      points.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x * k, -y * k - 3));
      g.stroke();
    };
    const [a, b] = car.axles.map(([back]) => -back);
    line([[b, 0.4], [(a + b) / 2, 0.75], [a, 0.4]]);
    g.strokeStyle = isDark() ? '#c9d4ff' : '#0d1b4c'; g.lineWidth = Math.max(1.5, 0.16 * k);
    line([[(a + b) / 2, 0.8], [(a + b) / 2 + 0.15, 1.45], [a - 0.1, 1.05]]);
    g.beginPath(); g.arc(((a + b) / 2 + 0.28) * k, -1.7 * k - 3, 0.24 * k, 0, 7);
    g.fillStyle = bike ? '#2346d8' : '#ffd23f'; g.fill();
  }
  g.restore();
}

export function drawChart(canvas, history) {
  const { g, w, h } = fit(canvas);
  g.clearRect(0, 0, w, h);
  g.font = '600 12px system-ui';
  const text = isDark() ? '#a3adcb' : '#5b6477';
  const vals = history.filter(m => m !== null);
  if (!vals.length) {
    g.fillStyle = text; g.textAlign = 'center';
    g.fillText(history.length ? 'No design has passed yet.' : 'Start evolving to see the weight fall.', w / 2, h / 2);
    g.textAlign = 'left';
    return;
  }
  const max = Math.max(...vals), left = 56, top = 10, bottom = h - 20;
  const X = i => left + i / Math.max(1, history.length - 1) * (w - left - 8);
  const Y = m => bottom - m / max * (bottom - top);
  g.fillStyle = text; g.strokeStyle = isDark() ? '#2b3558' : '#e3e8f4'; g.lineWidth = 1;
  for (const f of [0, 0.5, 1]) {
    g.beginPath(); g.moveTo(left, Y(max * f)); g.lineTo(w - 8, Y(max * f)); g.stroke();
    g.textAlign = 'right'; g.fillText(`${Math.round(max * f).toLocaleString()}`, left - 8, Y(max * f) + 4);
  }
  g.textAlign = 'left'; g.fillText('kg of steel', left + 4, top + 12);
  g.fillText('generation 1', left, h - 4);
  g.textAlign = 'right'; g.fillText(`generation ${history.length.toLocaleString()}`, w - 8, h - 4); g.textAlign = 'left';
  // draw at most one point per pixel so very long runs stay fast
  const stride = Math.max(1, Math.floor(history.length / w));
  g.strokeStyle = isDark() ? '#7c96ff' : '#2346d8'; g.lineWidth = 2.5; g.beginPath();
  let pen = false;
  for (let i = 0; i < history.length; i += stride) {
    if (history[i] === null) { pen = false; continue; }
    pen ? g.lineTo(X(i), Y(history[i])) : g.moveTo(X(i), Y(history[i]));
    pen = true;
  }
  if (history.at(-1) !== null) g.lineTo(X(history.length - 1), Y(history.at(-1)));
  g.stroke();
  g.fillStyle = '#ffd23f'; g.strokeStyle = '#0d1b4c'; g.lineWidth = 2;
  g.beginPath(); g.arc(X(history.length - 1) - 2, Y(vals.at(-1)), 5, 0, 7); g.fill(); g.stroke();
}
