# Evolve: evolutionary structure design

Breed bridges, towers and crane arms with a genetic algorithm, then test them against wind, rain, moving water and shaking. Or build your own and compare.

## Features
- Own 2D truss solver (direct stiffness), Euler buckling, yield and deflection checks
- Time-history shaking analysis (Newmark), Rankine-Gordon column strength
- Non-linear collapse simulation: yielding, buckling, rupture and falling joints. Evolved winners must pass it too
- Evolution time-lapse and "edit a copy" of any evolved design
- Genetic algorithm with crossover, mutation, member splitting, pruning and resizing, run in a Web Worker. A stalled run starts a new family and keeps the champion
- Build your own (draw, drag, erase, undo) and compare with evolution
- Your own designs are saved in your browser
- Dark mode: follows your device, or choose with the button at the top
- Sliders for every condition, plus presets inspired by real incidents
- No libraries and no build step

## Building your own

Pick a ready-made shape (and a height for bridges), or drag across the canvas to draw beams. Joints that need more support are ringed in red. **Fix it** adds missing braces and thickens weak beams, and **Undo** brings your version back.

You can also build with the keyboard: Tab to the picture, move with the arrow keys (Shift for bigger steps), press Enter to start and finish a beam (or to pick up and drop a joint with the Move tool), Delete to remove, Escape to cancel.

## Drive mode (bridge)
Send cyclists, motorbikes, cars and trucks across any stable bridge. Set the numbers, truck weight, speed, spacing and lanes, and watch the moving load deflect, damage or collapse it. Bridges can be evolved to carry 20, 40, 80 or 140 t.

## Run it
Serve the folder (opening `index.html` directly will not work):

    python3 -m http.server 8000

Then open http://localhost:8000. Tests (Node 20 or newer): `npm test`.

## Limitations
2D, pin joints, small elastic deflections, unbreakable supports, steady wind and flow, synthetic horizontal shaking. Presets are simplified and are not reconstructions of the disasters. Each design must also pass on a calm day. Not an engineering design tool.

## Not built yet
Family-tree replay, no-build zones and material budgets, parallel workers, roofs, and moving machines (catapults, walkers).
