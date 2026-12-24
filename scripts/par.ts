// Finds a strong reference design for every project variant and writes src/game/benchmarks.json.
// usage: node scripts/par.ts [workerIndex workerCount] ; then node scripts/par.ts merge
import { writeFileSync, readFileSync, readdirSync, mkdirSync, existsSync } from 'node:fs';
import { TEMPLATES } from '../src/game/projects.ts'; import { SYSTEMS } from '../src/engine/systems/index.ts';
import { newScheme, autosize, satisfy, groupsOf, secFor, type Scheme } from '../src/engine/design.ts'; import type { Result } from '../src/engine/analysis.ts'; import type { Site } from '../src/engine/systems/common.ts';
const dir = process.env.PAR_DIR ?? '/tmp/par'; mkdirSync(dir, { recursive: true });
if (process.argv[2] === 'merge') { const o: Record<string, unknown> = {}; for (const f of readdirSync(dir).sort()) Object.assign(o, JSON.parse(readFileSync(`${dir}/${f}`, 'utf8'))); writeFileSync('src/game/benchmarks.json', JSON.stringify(o)); console.log(Object.keys(o).length, 'variants'); process.exit(); }
const fixing = process.argv[2] === 'fix'; if (fixing) process.argv.splice(2, 1);
const [wi, wc] = [+(process.argv[2] ?? 0), +(process.argv[3] ?? 1)], only = process.argv[4], round = (v: number, d = 3) => +v.toPrecision(d);
function tryIt(site: Site, s: Scheme): { s: Scheme; r: Result } | null { const a = autosize({ site }, s, 0.96, 8); return satisfy({ site }, a, 12); }
function search(site: Site, sys: string, level: number, budgetMs: number) {
  const gr = level >= 5 ? { steel: 'S355', conc: 'C50' } as const : { steel: level >= 3 ? 'S355' : 'S275', conc: 'C30' } as const, defs = SYSTEMS[sys].params(site), t0 = performance.now(); let best: { s: Scheme; r: Result } | null = null, evals = 0;
  const consider = (p: Record<string, number>, sec?: Scheme['sec']) => { const s = newScheme(site, sys, gr, 0, 'ref'); s.p = p; const gs = groupsOf(site, s); s.sec = Object.fromEntries(gs.map(g => [g.id, sec?.[g.id] && g.fams.includes(sec[g.id].f) ? sec[g.id] : secFor(site, { ...s, sec: {} }, g.id, gs)])); evals++; let q = null; try { q = tryIt(site, s); } catch (e) { console.error(sys, e instanceof Error ? e.message : e); } if (q && (!best || q.r.cost < best.r.cost)) { best = q; return true; } return false; };
  const base = Object.fromEntries(defs.map(d => [d.k, d.def])); if (site.L > 500 && "deck" in base) base.deck = 2; consider(base);
  let rs = 11; const rnd = () => (rs = rs * 16807 % 2147483647) / 2147483647, ok = (k: string, v: number) => { const d = defs.find(q => q.k === k)!; return v >= d.min && v <= d.max && !(d.needs?.[v] && level < 5); };
  for (let i = 0; i < 5 || (!best && i < 25 && performance.now() - t0 < budgetMs * 0.6); i++) { const p: Record<string, number> = {}; for (const d of defs) { const n = Math.round((d.max - d.min) / d.step); let v = d.min + d.step * Math.round(rnd() * n); if (!ok(d.k, v)) v = d.def; p[d.k] = +v.toFixed(3); } consider(p); }
  const step: Record<string, number> = Object.fromEntries(defs.map(d => [d.k, d.opts ? 1 : Math.max(d.step, Math.round((d.max - d.min) / d.step / 5) * d.step)]));
  while (best && performance.now() - t0 < budgetMs) {
    let moved = false; const cur = best as { s: Scheme; r: Result };
    for (const d of defs) for (const sg of [-1, 1]) { if (performance.now() - t0 > budgetMs) break; const b0 = (best as { s: Scheme }).s, v = +(b0.p[d.k] + sg * step[d.k]).toFixed(3); if (!ok(d.k, v)) continue; if (consider({ ...b0.p, [d.k]: v }, b0.sec)) moved = true; }
    for (const g of groupsOf(site, cur.s)) for (const f of g.fams) { const b0 = (best as { s: Scheme }).s; if (performance.now() - t0 > budgetMs || f === b0.sec[g.id]?.f || !b0.sec[g.id]) continue; if (consider(b0.p, { ...b0.sec, [g.id]: { f, i: f === 'GL' ? 9 : f === 'RC' ? 6 : f === 'PC' ? 4 : 10 } })) moved = true; }
    if (!moved) { let fine = false; for (const d of defs) if (step[d.k] > d.step) { step[d.k] = Math.max(d.step, Math.round(step[d.k] / 2 / d.step) * d.step); fine = true; } if (!fine) break; }
  }
  return { best: best as { s: Scheme; r: Result } | null, evals };
}
let n = 0;
// `fix i n`: re-check stored designs against today's engine and prices, into <dir>fix
if (fixing) { type Ref = { p: Scheme['p']; sec: Record<string, [string, number]>; gr: Scheme['gr'] }; const out = dir + 'fix'; mkdirSync(out, { recursive: true }); for (const f of readdirSync(dir).sort()) { if (n++ % wc !== wi) continue; const j = JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')) as Record<string, Record<string, Ref>>, key = Object.keys(j)[0], [id, v] = key.split('.'), site = TEMPLATES.find(t => t.id === id)!.v[+v], all: Record<string, unknown> = {}; for (const [sys, r] of Object.entries(j[key])) { const s = newScheme(site, sys, r.gr, 0, 'ref'); s.p = { ...s.p, ...r.p }; s.sec = Object.fromEntries(Object.entries(r.sec).map(([g, [a, i]]) => [g, { f: a as never, i }])); let b = satisfy({ site }, s, 12) ?? tryIt(site, s); const c = b && tryIt(site, b.s); if (c && b && c.r.cost < b.r.cost) b = c; if (b) all[sys] = { c: round(b.r.cost), k: round(b.r.carbon), m: round(b.r.mass), p: b.s.p, sec: Object.fromEntries(Object.entries(b.s.sec).map(([g, q]) => [g, [q.f, q.i]])), gr: b.s.gr }; } writeFileSync(`${out}/${f}`, JSON.stringify({ [key]: all })); console.log(key.padEnd(13), Object.entries(all).map(([k, q]) => `${k} ${((q as { c: number }).c / 1000).toFixed(0)}k`).join(' | ')); } process.exit(); }
for (const t of TEMPLATES) for (let v = 0; v < t.v.length; v++) {
  if (n++ % wc !== wi) continue; const key = `${t.id}.${v}`; if (only && !key.startsWith(only)) continue; const file = `${dir}/${key}.json`; if (existsSync(file) && !process.env.FORCE) continue;
  const all: Record<string, unknown> = {}; let top: { s: Scheme; r: Result } | null = null; const T = performance.now(), log: string[] = [];
  for (const sys of t.systems) { const { best, evals } = search(t.v[v], sys, t.level, +(process.env.BUDGET ?? (t.level < 5 ? 13000 : 30000))); if (best) { all[sys] = { c: round(best.r.cost), k: round(best.r.carbon), m: round(best.r.mass), p: best.s.p, sec: Object.fromEntries(Object.entries(best.s.sec).map(([g, q]) => [g, [q.f, q.i]])), gr: best.s.gr }; log.push(`${sys} ${(best.r.cost / 1000).toFixed(0)}k/${evals}`); if (!top || best.r.cost < top.r.cost) top = best; } else log.push(`${sys} none/${evals}`); }
  if (!top) { console.log(key, 'NO DESIGN', log.join(' ')); continue; }
  const { s, r } = top as { s: Scheme; r: Result }; writeFileSync(file, JSON.stringify({ [key]: all }));
  console.log(key.padEnd(14), ((performance.now() - T) / 1000).toFixed(0) + 's', log.join(' | '), '=>', JSON.stringify(s.p), Object.entries(s.sec).map(([k, q]) => k + ':' + q.f + q.i).join(' '), r.checks.map(c => `${c.id} ${c.r.toFixed(2)}`).join(' '));
}
