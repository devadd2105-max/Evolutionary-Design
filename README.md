# Evolve: evolutionary structure design

Breed bridges, towers and crane arms with a genetic algorithm, then test them against wind, rain, moving water and shaking. Or build your own and compare.

## Features
- Own 2D truss solver (direct stiffness), Euler buckling, yield and deflection checks
- Time-history shaking analysis (Newmark)
- Genetic algorithm with crossover, mutation, member splitting and resizing, run in a Web Worker
- Sliders for every condition, plus presets inspired by real incidents
- No libraries and no build step

## Run it
Serve the folder (opening `index.html` directly will not work):

    python3 -m http.server 8000

Then open http://localhost:8000. Tests (Node 20 or newer): `npm test`.

## Limitations
2D, pin joints, small elastic deflections, unbreakable supports, steady wind and flow, synthetic horizontal shaking. Presets are simplified and are not reconstructions of the disasters. Each design must also pass on a calm day. Not an engineering design tool.

## Not built yet
Family-tree replay, no-build zones and material budgets, parallel workers, roofs, and moving machines (catapults, walkers).
