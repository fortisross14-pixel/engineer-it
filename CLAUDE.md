# Engineer-It

Vite, TypeScript, React for the interface, three.js for the scene. `npm run dev`, `npm run check`, `npm test`, `npm run build`. Pushing to `main` deploys to GitHub Pages.

## Map
- `src/engine/`: pure calculation, no DOM. `fem.ts` 3D frame solver with cables and geometric stiffness, `analysis.ts` checks and cost, `design.ts` schemes and automatic sizing, `simulate.ts` moving loads and collapse, `systems/` one builder per structural system, `worker.ts` runs it off the main thread.
- `src/game/`: `projects.ts` (briefs), `knowledge.ts` (topics, formulas, questions, labs), `score.ts`, `career.ts`, `save.ts` (IndexedDB `engineer-it`, localStorage only as a fallback), `benchmarks.json` (reference designs, generated).
- `src/view/`: `stage.ts` owns the only WebGL context, shared by all screens. Members bend on the GPU from the analysis result.
- `src/ui/`: Title, Office, Learn, Studio, SiteWork. One stylesheet.

## Rules
- Units: metres, kN, tonnes. y up, x along the span, z across.
- Node runs the `.ts` files directly in tests and scripts: keep `.ts` in imports, no enums, no parameter properties.
- After any change to loads, checks, prices or systems, refresh the references: `node scripts/par.ts I N` (search, slow), `fix I N` (re-check only, needs the search files), then `merge`. The tests fail when prices have moved.
- `node scripts/start.ts 0 1 0.48` shows the grade of an untouched first scheme. It should leave room to improve (F to B).
- Identity: engineer's green calculation pad, Barlow and STIX, red checking pen for what fails. Blue is tension, orange is compression. Keep it different from Built-It.
- Text: a headline and one short line, details one tap away. Laptop first, phones must work.
- Never clear storage keys that belong to other games on the same domain.
