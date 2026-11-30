// Moving traffic on a bridge. Each axle's weight is shared between the two deck joints beside it
// and fed into the time-stepping simulation. SI units; masses are entered in tonnes.
import { createStepper, SNAPPED, BUCKLED, YIELDED } from './dynamics.js';
import { rng } from '../evolve/ga.js';

const G = 9.81, FRAME = 1 / 60, FALL_DEPTH = 1.2;
// axles: [distance behind the front, share of the weight]
export const VEHICLES = {
  cyclist: { name: 'Cyclists', tonnes: 0.09, length: 1.8, axles: [[0.3, 0.5], [1.4, 0.5]] },
  motorbike: { name: 'Motorbikes', tonnes: 0.25, length: 2.2, axles: [[0.4, 0.5], [1.8, 0.5]] },
  car: { name: 'Cars', tonnes: 1.6, length: 4.4, axles: [[0.8, 0.5], [3.5, 0.5]] },
  truck: { name: 'Trucks', tonnes: 20, length: 8.5, axles: [[1.1, 0.2], [5.9, 0.4], [7.3, 0.4]] },
};
export const TRAFFIC_PRESETS = {
  light: { label: 'Light traffic', cyclist: 2, motorbike: 2, car: 3, truck: 0, truckTonnes: 12, speed: 40, gap: 8, lanes: 1 },
  rush: { label: 'Rush hour jam', cyclist: 0, motorbike: 4, car: 14, truck: 2, truckTonnes: 18, speed: 15, gap: 1, lanes: 2 },
  convoy: { label: 'Truck convoy', cyclist: 0, motorbike: 0, car: 0, truck: 6, truckTonnes: 30, speed: 30, gap: 3, lanes: 1 },
  overload: { label: 'Overloaded trucks', cyclist: 0, motorbike: 0, car: 2, truck: 4, truckTonnes: 60, speed: 20, gap: 2, lanes: 2 },
};

export function buildQueue(plan, seed = 1) {
  const list = [];
  for (const type of Object.keys(VEHICLES)) {
    for (let i = 0; i < plan[type]; i++) list.push({ type, tonnes: type === 'truck' ? plan.truckTonnes : VEHICLES[type].tonnes });
  }
  const r = rng(seed);
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

export function createTraffic(design, ch, cond, plan) {
  // the fixed design load is removed: the vehicles are the load now
  const bare = { ...ch, loads: [] };
  const sim = createStepper(design, bare, cond);
  const deck = ch.deck;
  const xs = deck.map(i => design.nodes[i].x), x0 = xs[0], x1 = xs.at(-1);
  const deckBar = deck.slice(1).map((b, k) => design.members.findIndex(m =>
    (m.a === deck[k] && m.b === b) || (m.b === deck[k] && m.a === b)));
  const speed = plan.speed / 3.6;
  let front = x0 - 0.5;
  const vehicles = buildQueue(plan).map(v => {
    const spec = VEHICLES[v.type];
    const car = { ...v, length: spec.length, axles: spec.axles, x: front, y: 0, angle: 0, vy: 0, falling: false, done: false, landed: false };
    front -= spec.length + plan.gap;
    return car;
  });

  const deckY = x => {
    for (let k = 0; k < deck.length - 1; k++) {
      if (x <= xs[k + 1] || k === deck.length - 2) {
        const f = Math.max(0, Math.min(1, (x - xs[k]) / (xs[k + 1] - xs[k])));
        const a = sim.positions[2 * deck[k] + 1], b = sim.positions[2 * deck[k + 1] + 1];
        return { k, f, y: a + (b - a) * f };
      }
    }
    return null;
  };
  let crashed = false, peak = 0, onBridge = 0, crossed = 0, time = 0, afterCrash = 0;

  function place() {
    const { load, mass } = sim.traffic;
    load.fill(0); mass.fill(0);
    onBridge = 0;
    for (const v of vehicles) {
      if (v.falling || v.done) continue;
      for (const [back, share] of v.axles) {
        const x = v.x - back;
        if (x < x0 || x > x1) continue;
        const { k, f } = deckY(x);
        const kg = v.tonnes * 1000 * share * plan.lanes;
        for (const [node, part] of [[deck[k], 1 - f], [deck[k + 1], f]]) {
          mass[node] += kg * part;
          load[node] += kg * part * G;
        }
        onBridge += kg / 1000;
      }
    }
    peak = Math.max(peak, onBridge);
  }

  // lowest a tilted vehicle's middle may go without an end passing through the ground
  const floor = v => ch.groundY + Math.max(0.6, v.length / 2 * Math.abs(Math.sin(v.angle)));
  function step() {
    time += FRAME;
    // after a collapse, vehicles not yet on the bridge brake and stay on the road
    for (const v of vehicles) {
      if (v.done) continue;
      if (v.falling) {
        if (!v.landed) {
          v.vy -= G * FRAME;
          v.y += v.vy * FRAME;
          v.angle = Math.max(-1, Math.min(1, v.angle + (v.spin ?? 0.9) * FRAME));
          if (v.y <= floor(v)) { v.y = floor(v); v.landed = true; }
        }
        continue;
      }
      const rear = v.x - v.length;
      // once the bridge gives way, only vehicles already clear of it keep moving
      const onSpan = v.x > x0 && rear < x1;
      if (crashed && onSpan) v.stuck = true;
      if (!v.stuck && !(crashed && v.x <= x0)) v.x += speed * FRAME;
      if (rear > x1) { v.done = true; crossed++; }
    }
    place();
    sim.advance();
    const states = sim.states();
    for (const v of vehicles) {
      if (v.falling || v.done) continue;
      const at = x => (x < x0 || x > x1 ? { y: 0 } : deckY(x));
      const back = at(v.x - v.length + 0.5), nose = at(v.x - 0.5);
      v.y = (back.y + nose.y) / 2;
      v.angle = Math.atan2(nose.y - back.y, v.length - 1);
      v.y = Math.max(v.y, floor(v) - 0.6);
      // a vehicle drops only when the deck under it tears; on a sagging deck it stays and keeps loading it
      const under = v.axles.map(([d]) => v.x - d).filter(x => x > x0 && x < x1).map(deckY);
      if (under.some(p => states[deckBar[p.k]] === SNAPPED)) { v.falling = true; v.spin = v.angle < 0 ? -0.9 : 0.9; crashed = true; }
      else if (under.some(p => p.y < -FALL_DEPTH)) { v.stuck = true; crashed = true; }
    }
    // the bridge can also give way with nothing left on it to fall
    if (!crashed && deck.some(i => sim.positions[2 * i + 1] < -FALL_DEPTH)) crashed = true;
    if (crashed) afterCrash += FRAME;
    return status(states);
  }

  function status(states = sim.states()) {
    const failed = states.filter(s => s === SNAPPED || s === BUCKLED).length;
    const yielded = states.filter(s => s === YIELDED).length;
    const waiting = !crashed && crossed < vehicles.length;
    return { time, states, vehicles, positions: sim.positions, events: sim.events, onBridge, peak, crossed,
      total: vehicles.length, fallen: vehicles.filter(v => v.falling || v.stuck).length, failed, yielded, crashed,
      finished: crashed ? afterCrash > 3.5 : !waiting && time > 0.5 };
  }

  return { step, status, vehicles };
}

export const totalTonnes = plan => buildQueue(plan).reduce((sum, v) => sum + v.tonnes, 0) * plan.lanes;
