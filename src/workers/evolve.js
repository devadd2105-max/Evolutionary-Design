import { createEvolution } from '../evolve/ga.js';
import { CHALLENGES } from '../challenges/index.js';

let evo = null, running = false, run = 0;
function tick(id) {
  if (!running || id !== run) return;
  const best = evo.step();
  postMessage({ run: id, generation: evo.generation, lineage: evo.lineage, design: best.design,
    passes: !!best.res.passes, mass: best.res.mass ?? null });
  setTimeout(() => tick(id));
}
onmessage = ({ data }) => {
  if (data.type === 'start') {
    run = data.run;
    evo = createEvolution(CHALLENGES[data.challenge], data.cond, { seed: data.seed });
    running = true;
    tick(run);
  } else if (data.type === 'pause') running = false;
  else if (data.type === 'resume' && evo && !running) { running = true; tick(run); }
};
