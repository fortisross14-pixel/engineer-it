// A scheme is what the player designs; this turns it into a model and offers sizing helpers.
import { SYSTEMS, type Site, type P, type GroupDef, type ParamDef } from './systems/index.ts';
import { section, famSize, type Fam, type Grades } from './sections.ts';
import type { Model, V3 } from './model.ts';
import { STN } from './fem.ts';
import { analyse, SOILS, type Prices, type Result } from './analysis.ts';
import { checkMember } from './member.ts';
import { buildFree, freeDefaults, freeGroups, freeParams, kindOfParts, suggest, type Part } from './free.ts'; import { sketch, type Knobs } from './ideas.ts';

export interface Edits { del: string[]; add: [number, number, string][]; size: Record<string, number>; move: Record<number, V3> }
export interface Scheme { id: number; name: string; sys: string; p: P; sec: Record<string, { f: Fam; i: number }>; gr: Grades; edits: Edits; color: number; light: number; /** finishes, one choice for each row of `decoOf` */ deco?: number[]; /** what was drawn, when sys is 'free' */ parts?: Part[]; /** sizes the engineer chose by hand */ hand?: string[] }
export const noEdits = (): Edits => ({ del: [], add: [], size: {}, move: {} });
export const hasEdits = (e: Edits) => e.del.length + e.add.length + Object.keys(e.size).length + Object.keys(e.move).length > 0;

export const isFree = (s: Pick<Scheme, 'sys'>) => s.sys === 'free';
/** the known structure a design comes closest to */
export const kindOf = (site: Site, s: Pick<Scheme, 'sys' | 'parts'>): string => isFree(s) ? kindOfParts(site, s.parts ?? []) : s.sys;
export function groupsOf(site: Site, s: Pick<Scheme, 'sys' | 'p' | 'parts'>): GroupDef[] { return isFree(s) ? freeGroups(site, s.parts ?? [], s.p) : SYSTEMS[s.sys].groups(site, s.p); }
export function defaults(site: Site, sys: string): P { return Object.fromEntries(SYSTEMS[sys].params(site).map(d => [d.k, d.def])); }
/** an empty sheet, or one that starts from a known structure */
export function newSheet(site: Site, gr: Grades, id: number, name: string, idea?: string, k?: Knobs): Scheme { const q = idea ? sketch(site, idea, k) : { parts: [], p: freeDefaults(site) }, s: Scheme = { id, name, sys: 'free', p: q.p, sec: {}, gr: { ...gr }, edits: noEdits(), color: 0, light: 0, parts: q.parts }; for (const g of groupsOf(site, s)) s.sec[g.id] = { f: g.f, i: g.i }; return s; }
export const paramsOf = (site: Site, s: Pick<Scheme, 'sys'>): ParamDef[] => isFree(s) ? freeParams(site) : SYSTEMS[s.sys].params(site);
export function newScheme(site: Site, sys: string, gr: Grades, id: number, name: string): Scheme {
  const p = defaults(site, sys), sec = Object.fromEntries(groupsOf(site, { sys, p }).map(g => [g.id, { f: g.f, i: g.i }])); return { id, name, sys, p, sec, gr: { ...gr }, edits: noEdits(), color: 0, light: 0 };
}
/** section for a group, falling back to the system's own suggestion when the group just appeared */
export function secFor(site: Site, s: Scheme, g: string, groups = groupsOf(site, s)) { const d = groups.find(q => q.id === g), c = s.sec[g]; if (c && d?.fams.includes(c.f)) return c; return d ? { f: d.f, i: d.i } : { f: 'CHS' as Fam, i: 8 }; }

export function buildModel(site: Site, s: Scheme): Model {
  const gs = groupsOf(site, s), get = (g: string) => { const c = secFor(site, s, g, gs); return section(c.f, c.i); }, M = isFree(s) ? buildFree(site, s.parts ?? [], { ...freeDefaults(site), ...s.p }, get, s.gr) : SYSTEMS[s.sys].build(site, s.p, get, s.gr), e = s.edits;
  if (!hasEdits(e)) { M.extras.push(...finish(s, M, site)); return M; }
  const byKey = new Map(M.mems.map((m, i) => [m.key, i]));
  for (const k in e.move) { const n = M.nodes[+k]; if (n && !n.fix) n.p = [n.p[0] + e.move[k][0], n.p[1] + e.move[k][1], n.p[2] + e.move[k][2]]; }
  const seen = new Set<string>(); for (const [a, b, g] of e.add) { if (!M.nodes[a] || !M.nodes[b] || a === b || !gs.some(q => q.id === g)) continue; const c = secFor(site, s, g, gs), sec = section(c.f, c.i), key = `+${a}-${b}`; if (seen.has(key)) continue; seen.add(key); byKey.set(key, M.mems.push({ a, b, g, sec, kind: sec.mat === 'cable' ? 'cable' : 'truss', up: [0, 1, 0], key }) - 1); }
  for (const k in e.size) { const i = byKey.get(k); if (i !== undefined && !M.mems[i].virt) { const m = M.mems[i], q = section(m.sec.fam, m.sec.i + e.size[k]); M.mems[i] = { ...m, sec: { ...m.sec, ...q, comp: m.sec.comp } }; } }
  for (const k of e.del) { const i = byKey.get(k); if (i !== undefined && !carries(M, i)) { (M.dead ??= new Set()).add(i); M.mems[i] = { ...M.mems[i], virt: true }; } }
  M.extras.push(...finish(s, M, site)); return M;
}
/** members that carry the deck, floor or roof directly cannot be removed */
export function carries(M: Model, i: number): boolean { for (const id in M.cases) if (id !== 'W' && id !== 'Wz' && id !== 'G' && M.cases[id].udl.has(i)) return true; return false; }
export const LIGHTS = [{ label: 'None', eur: 0 }, { label: 'Simple', eur: 9 }, { label: 'Feature', eur: 26 }];
/** finishes: looks and a little money, never strength. `fits` lists the places where the jury likes it */
export interface Deco { label: string; opts: { name: string; eur: number; fits: string[] }[] }
export const DECO: Record<string, Deco[]> = {
  bridge: [{ label: 'Railings', opts: [{ name: 'Plain', eur: 0, fits: [] }, { name: 'Slim bars', eur: 5, fits: ['park', 'canal', 'river', 'gorge', 'campus'] }, { name: 'Glass', eur: 15, fits: ['harbour', 'estuary', 'strait', 'city', 'plaza'] }] }, { label: 'Supports', opts: [{ name: 'Concrete', eur: 0, fits: [] }, { name: 'Pale stone', eur: 9, fits: ['river', 'estuary', 'park', 'strait', 'plaza'] }, { name: 'Brick', eur: 7, fits: ['canal', 'harbour', 'field', 'gorge'] }] }, { label: 'Road surface', opts: [{ name: 'Dark', eur: 0, fits: [] }, { name: 'Warm red', eur: 4, fits: ['park', 'canal', 'field', 'harbour'] }, { name: 'Pale', eur: 6, fits: ['estuary', 'gorge', 'river', 'strait', 'city'] }] }],
  hall: [{ label: 'Walls', opts: [{ name: 'Glass', eur: 0, fits: [] }, { name: 'Metal', eur: 0, fits: ['field', 'airfield', 'harbour'] }, { name: 'Milky', eur: 6, fits: ['campus', 'city', 'park', 'plaza'] }] }, { label: 'Roof', opts: [{ name: 'Silver', eur: 0, fits: [] }, { name: 'Dark', eur: 2, fits: ['campus', 'city', 'airfield'] }, { name: 'Green', eur: 9, fits: ['field', 'park', 'campus'] }] }] };
export const decoOf = (site: Site): Deco[] => DECO[site.fam] ?? [];
/** how many finishes suit the place */
export const decoFits = (site: Site, s: Scheme) => decoOf(site).filter((d, i) => d.opts[s.deco?.[i] ?? 0]?.fits.includes(site.env)).length;
const finish = (s: Scheme, M: Model, site: Site) => { const A = Math.min(M.area, 40000), out: Model['extras'] = s.light ? [{ label: 'Lighting', eur: LIGHTS[s.light].eur * A, co2: LIGHTS[s.light].eur * A * 0.05 }] : [], e = decoOf(site).reduce((t, d, i) => t + (d.opts[s.deco?.[i] ?? 0]?.eur ?? 0), 0) * A; if (e > 0) out.push({ label: 'Finishes', eur: e, co2: e * 0.1 }); return out; };

export interface Ctx { site: Site; prices?: Prices }
/** Fully stressed design: smallest size per group that stays under `target`. */
export function autosize(c: Ctx, s: Scheme, target = 0.95, iters = 8, alpha = 999): Scheme {
  let cur: Scheme = { ...s, sec: { ...s.sec } }; const gs = groupsOf(c.site, cur); for (const g of gs) cur.sec[g.id] = secFor(c.site, cur, g.id, gs);
  const F = new Float64Array(STN * 6); let settled = false;
  for (let it = 0; it < iters && !settled; it++) {
    const M = buildModel(c.site, cur), r = analyse(M, cur.gr, SOILS[c.site.soil], c.prices, { modes: false, buck: it === 2 || it === 5, alpha }); if (!r.ok) return cur; if (it === 2 || it === 5) alpha = r.alpha;
    const next = { ...cur.sec }, uls = M.combos.filter(q => q.uls), Us = uls.map(q => r.fem.combine(q.f)); settled = true;
    for (const g of gs) {
      const ids = M.mems.map((m, i) => i).filter(i => M.mems[i].g === g.id && !M.mems[i].virt && !(M.mems[i].key in cur.edits.size)).sort((a, b) => r.util[b] - r.util[a]).slice(0, 7); if (!ids.length) continue;
      const at = cur.sec[g.id], u = at.f === 'CAB' ? 2 : r.util[ids[0]]; if (u <= target && u > target * 0.9) continue;
      const fs = ids.flatMap(i => uls.map((q, k) => { r.fem.forces(i, Us[k], q.f, F); return { i, F: Float64Array.from(F) }; }));
      const worst = (ix: number) => { let w = 0; for (const { i, F } of fs) { const m = { ...M.mems[i] }, q = section(at.f, ix), sec = m.sec.comp ? { ...q, comp: m.sec.comp } : q, mu = m.mult ?? 1, lu = m.lump ?? 1, L = r.fem.els[i].L; if (q.mat === 'cable') { w = Math.max(w, checkMember(sec, cur.gr, Math.max(0, F[0]), 0, 0, 0, 1, 1).u); continue; } for (let t = 0; t < STN; t++) { const o = t * 6; w = Math.max(w, checkMember(sec, cur.gr, F[o] / mu, Math.hypot(F[o + 1], F[o + 2]) / mu, F[o + 5] / mu / lu, m.slab !== undefined ? 0 : F[o + 4] / mu / lu, (m.lb ?? L) / lu, (m.lbw ?? m.lb ?? L) / lu, r.amp).u); } } return w; };
      let ix = at.i; const lim = it < 4 ? 7 : 2, tl = it < 5 ? target : 0.99; if (at.f === 'CAB') { while (ix < famSize('CAB') - 1 && worst(ix) > 0.93) ix++; while (ix > 0 && worst(ix - 1) <= 0.93) ix--; } else if (u > tl) { while (ix < famSize(at.f) - 1 && ix < at.i + lim && worst(ix) > tl) ix++; } else { while (ix > 0 && ix > at.i - lim && worst(ix - 1) <= target) ix--; if (it >= 5) ix = at.i; }
      if (ix !== at.i) { next[g.id] = { f: at.f, i: ix }; settled = false; }
    }
    cur = { ...cur, sec: next };
  }
  for (let k = 0; k < 3; k++) { // nudge anything still just over
    const r = analyse(buildModel(c.site, cur), cur.gr, SOILS[c.site.soil], c.prices, { modes: false }); if (!r.ok || r.maxU <= 1) break;
    const sec = { ...cur.sec }; for (const g in sec) if ((r.groupU[g] ?? 0) > 1 && sec[g].f !== 'CAB' && sec[g].i < famSize(sec[g].f) - 1) sec[g] = { f: sec[g].f, i: sec[g].i + 1 }; cur = { ...cur, sec };
  }
  return cur;
}
export function evaluate(c: Ctx, s: Scheme): Result | null { const r = analyse(buildModel(c.site, s), s.gr, SOILS[c.site.soil], c.prices); return r.ok ? r : null; }
const over = (r: Result) => r.checks.reduce((t, q) => t + (q.info ? 0 : Math.max(0, Math.min(q.r, 20) - 1)), 0);
/** after strength, add stiffness where it buys the most until every check passes */
export function satisfy(c: Ctx, s: Scheme, steps = 14): { s: Scheme; r: Result } | null {
  let cur = s, r = evaluate(c, s); if (!r) return null;
  for (let k = 0; k < steps && !r.pass; k++) {
    let best: { s: Scheme; r: Result; v: number } | null = null; const o = over(r);
    for (const g in cur.sec) { const at = cur.sec[g]; for (const d of k < 3 ? [2] : [1]) { if (at.i + d >= famSize(at.f)) continue; const t: Scheme = { ...cur, sec: { ...cur.sec, [g]: { f: at.f, i: at.i + d } } }, q = evaluate(c, t); if (!q) continue; const gain = o - over(q); if (gain <= 1e-4) continue; const v: number = gain / Math.max(q.cost - r.cost, r.cost * 0.0005); if (!best || v > best.v) best = { s: t, r: q, v }; } }
    if (!best) return null; cur = best.s; r = best.r;
  }
  return r.pass ? { s: cur, r } : null;
}
export type { Site, ParamDef };
export { suggest, type Part };
