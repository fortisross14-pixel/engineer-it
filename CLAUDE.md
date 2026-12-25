# Engineer-It

Vite, TypeScript, React for the interface, three.js for the scene. `npm run dev`, `npm run check`, `npm test`, `npm run build`. Pushing to `main` deploys to GitHub Pages.

## Map
- `src/engine/`: pure calculation, no DOM. `fem.ts` 3D frame solver with cables and geometric stiffness, `analysis.ts` checks and cost, `design.ts` schemes and automatic sizing, `simulate.ts` moving loads and collapse, `systems/` one builder per structural system, `worker.ts` runs it off the main thread.
- Drawing (bridges and halls, `Scheme.sys === 'free'`, `Scheme.parts`): `engine/ground.ts` ground profile and foundation methods with prices, `engine/free.ts` parts to analysis model, `engine/sheet.ts` what the pencil does (add, move, erase, auto supports), `engine/ideas.ts` ready sketches, `game/advice.ts` the one-line tip, `ui/Board.tsx` the sheet, `ui/Parts.tsx` the part panel. `kindOf(site, scheme)` names a drawing after the structure it comes closest to: use it instead of `scheme.sys`.
- `src/game/`: `projects.ts` (briefs), `knowledge.ts` (topics, formulas, questions, labs), `score.ts`, `career.ts`, `people.ts` (the engineer: country, age, skills), `press.ts` (contracts, papers, interviews, letters), `dictionary.ts` (178 entries and what each control links to), `save.ts` (IndexedDB `engineer-it`, localStorage only as a fallback), `benchmarks.json` (reference designs, generated), `sketches.json` (drawn references for bridges and halls, generated), `refs.ts` (reference to scheme).
- `src/view/`: `stage.ts` owns the only WebGL context, shared by all screens. Members bend on the GPU from the analysis result.
- `src/engine/lines.ts` follows a beam from end to end and samples its diagrams; `src/game/trial.ts` runs lorries, crowds, snow, storms and earthquakes, before building and on opening day.
- `src/ui/`: Title, Profile, Office, Learn, Dictionary, Studio, SiteWork, Press. The Studio has four stages: Design (`Board.tsx` side view, `Cut.tsx` cross-section and plan, `Parts.tsx` panels and the list of what you have), Analysis (`Analysis.tsx` views, results, chart), Finish (`DECO` in `design.ts`), Test and build. `Info` is the round “i” button, `Drawing.tsx` draws sections and landmarks to scale. One stylesheet.
- `src/pwa.ts`, `src/sw.js`: install and offline copy. The file list is filled in by `vite.config.ts` at build time.

## Rules
- Every new system, check, member label, parameter and topic needs a dictionary entry, and every new project a story in `press.ts`. `tests/story.test.ts` checks it.
- An offer must be solvable with what the engineer knows: `solvable()` looks for a reference design.
- Drawing tools and analysis views are never locked. Knowledge unlocks ready sketches, grades, helpers and extras inside the views.
- A drawing is repeated in rows across the road: `rowsOf()` says where a part stands (`Part.z`), `Part.form` makes a truss flat, triangular or a box.
- Old saves must open: extend `healSave` when `Career` or `Meta` changes.
- Units: metres, kN, tonnes. y up, x along the span, z across.
- Node runs the `.ts` files directly in tests and scripts: keep `.ts` in imports, no enums, no parameter properties.
- After any change to loads, checks, prices or systems, refresh the references: `node scripts/par.ts I N` (search, slow), `fix I N` (re-check only, needs the search files), then `merge`. `polish I N farm,rail` searches on from the current references. The tests fail when prices have moved. Drawn references: `node scripts/sketches.ts I N` (search, slow, delete or change `SK_DIR` first), `fix I N`, `merge`. `node scripts/draw.ts canal gorge.1` tries the ready sketches.
- `node scripts/start.ts 0 1 0.48` shows the grade of an untouched first scheme. It should leave room to improve (F to B).
- Career balance: `node scripts/play.ts I N` (three test players, slow, run 3 in parallel), then `node scripts/balance.ts`.
- Identity: engineer's green calculation pad, Barlow and STIX, red checking pen for what fails. Blue is tension, orange is compression. Keep it different from Built-It.
- Text: a headline and one short line, details one tap away. Laptop first, phones must work.
- Never clear storage keys that belong to other games on the same domain.
