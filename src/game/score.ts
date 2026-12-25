import type { Site } from '../engine/systems/common.ts'; import type { Scheme } from '../engine/design.ts'; import { hasEdits, secFor, groupsOf, isFree, kindOf, decoFits, decoOf } from '../engine/design.ts'; import { uses, type Part } from '../engine/free.ts'; import { inWater } from '../engine/sheet.ts'; import { groundOf } from '../engine/ground.ts'; import { TPL } from './projects.ts'; import SKETCH from './sketches.json' with { type: 'json' }; import type { Check, Model } from '../engine/model.ts';
import type { Fam } from '../engine/sections.ts'; import BENCH from './benchmarks.json' with { type: 'json' };
export interface Ref { c: number; k: number; m: number; p: Record<string, number>; sec: Record<string, [Fam, number]>; gr: Scheme['gr']; /** drawn references carry their drawing */ parts?: Part[] }
type Refs = Record<string, Record<string, Ref>>;
/** references for the ready-made structures */
export const classic = (key: string): Record<string, Ref> => (BENCH as unknown as Refs)[key] ?? {};
/** structures that cannot be drawn in a side view, offered ready-made next to the sheet */
export const READY = ['spaceframe', 'vault'];
const made = new Map<string, Record<string, Ref>>();
/** every reference design for a site: drawn ones for bridges and halls, ready-made ones for the rest */
export function bench(key: string): Record<string, Ref> { let r = made.get(key); if (r) return r; const [t, v] = key.split('.'), site = TPL[t]?.v[+v], c = classic(key); r = site && uses(site) ? { ...(SKETCH as unknown as Refs)[key], ...Object.fromEntries(Object.entries(c).filter(([k]) => READY.includes(k))) } : c; made.set(key, r); return r; }
/** a wider road than asked needs more of everything, and the jury knows it */
export function scaled(site: Site, s: Scheme | null, r: Ref): Ref { const x = s && isFree(s) && site.fam === 'bridge' ? Math.max(0, (s.p.W ?? site.W) / site.W - 1) : 0; if (!x) return r; const k = 1 + 0.9 * x; return { ...r, c: r.c * k, k: r.k * k, m: r.m * k }; }
export const extra = (site: Site, s: Scheme): number => isFree(s) && site.fam === 'bridge' ? Math.min(6, 12 * Math.max(0, (s.p.W ?? site.W) / site.W - 1)) : 0;
/** benchmark = the cheapest reference among the systems this engineer knows */
export function parFor(key: string, known: (sys: string) => boolean): { sys: string; ref: Ref; best: { sys: string; ref: Ref } } | null {
  const all = Object.entries(bench(key)).sort((a, b) => a[1].c - b[1].c); if (!all.length) return null; const k = all.find(([s]) => known(s)) ?? all[0]; return { sys: k[0], ref: k[1], best: { sys: all[0][0], ref: all[0][1] } };
}
export const COLORS: { name: string; hex: string; fits: string[] }[] = [
  { name: 'Mill grey', hex: '#8d959b', fits: ['campus', 'airfield', 'canal'] }, { name: 'White', hex: '#eceeea', fits: ['estuary', 'strait', 'airfield', 'city', 'plaza', 'arena'] }, { name: 'Graphite', hex: '#3b4148', fits: ['city', 'campus', 'canal', 'arena'] },
  { name: 'Weathering steel', hex: '#8a4b2c', fits: ['gorge', 'park', 'field', 'river'] }, { name: 'Bridge green', hex: '#3f6b54', fits: ['park', 'river', 'field', 'gorge', 'canal'] }, { name: 'Harbour red', hex: '#b03a2a', fits: ['harbour', 'strait', 'field', 'river'] }, { name: 'Sky blue', hex: '#5d8fae', fits: ['estuary', 'harbour', 'airfield'] }, { name: 'Sand', hex: '#c9b48a', fits: ['plaza', 'city', 'gorge', 'arena'] },
];
const FIT: Record<string, string[]> = { park: ['girder', 'truss', 'arch'], field: ['girder', 'portal', 'archroof'], canal: ['girder', 'arch'], river: ['arch', 'girder', 'truss'], gorge: ['arch', 'stayed'], harbour: ['arch', 'stayed'], estuary: ['stayed', 'suspension'], strait: ['suspension', 'stayed'], campus: ['archroof', 'portal', 'rooftruss'], airfield: ['spaceframe', 'vault', 'archroof'], city: ['mframe', 'diagrid', 'outrigger', 'tube', 'core'], plaza: ['dome', 'ribdome'], arena: ['spokes', 'cantilever'] };
export interface Item { label: string; pts: number; note: string }
export interface Facts { cost: number; carbon: number; mass: number; maxU: number; work: number; checks: Check[]; groupU: Record<string, number> }

export function elegance(site: Site, s: Scheme, M: Pick<Model, 'props'>, f: Facts, ref: Ref | null, bonus = 0): { score: number; items: Item[] } {
  const items: Item[] = [], cl = (v: number) => Math.max(0, Math.min(100, v));
  let pr = 0; const notes: string[] = []; for (const [l, v, lo, hi] of M.props) { const off = v < lo ? (lo - v) / lo : v > hi ? (v - hi) / hi : 0; pr += cl(100 - off * 170) / M.props.length; notes.push(`${l} ${v < 10 ? v.toFixed(v < 1 ? 2 : 1) : v.toFixed(0)}, the eye likes ${lo} to ${hi}`); }
  items.push({ label: 'Proportion', pts: pr, note: notes.join('. ') });
  const lr = ref ? f.mass / ref.m : 1.3; items.push({ label: 'Lightness', pts: cl(118 - lr * 24), note: `${lr.toFixed(1)} times the weight of the reference` });
  const gs = groupsOf(site, s), sizes = new Set(gs.map(g => { const c = secFor(site, s, g.id, gs); return c.f + c.i; })).size + Object.keys(s.edits.size).length, fams = new Set(gs.map(g => secFor(site, s, g.id, gs).f)).size; items.push({ label: 'Order', pts: cl(112 - Math.max(0, sizes - 3) * 7 - Math.max(0, fams - 2) * 9 - (hasEdits(s.edits) ? 4 : 0)), note: `${sizes} sizes from ${fams} ${fams === 1 ? 'family' : 'families'}. Fewer reads calmer` });
  const c = COLORS[s.color], col = c.fits.includes(site.env), sys = FIT[site.env]?.indexOf(kindOf(site, s)) ?? -1; items.push({ label: 'Fit with the place', pts: cl(30 + (col ? 30 : 6) + (sys === 0 ? 28 : sys > 0 ? 22 : 8) + (s.light === 2 ? 14 : s.light === 1 ? 10 : 0) + decoFits(site, s) * 5), note: `${c.name} ${col ? 'suits' : 'does not suit'} this place${s.light ? '' : '. Lighting would help'}${decoFits(site, s) ? `. ${decoFits(site, s)} of ${decoOf(site).length} finishes suit it too` : ''}` });
  const w = [0.34, 0.24, 0.18, 0.24], shape = site.fam === 'tower' ? Math.min(8, (s.p.twist ?? 0) / 12 + (s.p.taper ?? 0) / 10 + (s.p.round ?? 0) / 40) : (s.p.curve ?? 0) > 30 || s.p.net || s.p.shape ? 4 : 0;
  if (shape > 0.5) items.push({ label: 'Sculpting', pts: 100, note: `+${shape.toFixed(0)} for shaping the form` }); return { score: cl(items.slice(0, 4).reduce((t, i, k) => t + i.pts * w[k], 0) + shape + bonus), items };
}
const curve = (r: number) => { const P: [number, number][] = [[0.95, 100], [1, 96], [1.1, 82], [1.25, 62], [1.5, 38], [2, 14], [2.6, 0]]; if (r <= P[0][0]) return 100; for (let i = 1; i < P.length; i++) if (r <= P[i][0]) { const [a, x] = P[i - 1], [b, y] = P[i]; return x + (y - x) * (r - a) / (b - a); } return 0; };
export function performance(ch: Check[]): number { const c = ch.filter(q => !['str', 'clear', 'gfa', 'free'].includes(q.id) && !q.info); if (!c.length) return 70; return c.reduce((t, q) => t + Math.max(0, Math.min(100, q.r <= 0.45 ? 100 : 100 - (q.r - 0.45) * 73)), 0) / c.length; }

export interface Client { id: string; name: string; want: string; w: [number, number, number, number] }
export const CLIENTS: Client[] = [
  { id: 'council', name: 'City council', want: 'A bit of everything', w: [0.35, 0.2, 0.3, 0.15] }, { id: 'dev', name: 'Private developer', want: 'Low cost above all', w: [0.55, 0.15, 0.2, 0.1] }, { id: 'heritage', name: 'Heritage trust', want: 'It has to be beautiful', w: [0.25, 0.15, 0.48, 0.12] },
  { id: 'agency', name: 'Transport agency', want: 'Stiff, steady, reliable', w: [0.35, 0.4, 0.15, 0.1] }, { id: 'green', name: 'Climate fund', want: 'The lowest carbon that works', w: [0.25, 0.15, 0.2, 0.4] }];
export const CLIENT = Object.fromEntries(CLIENTS.map(c => [c.id, c]));

export interface Wish { id: string; text: string; ok: (s: Scheme, f: Facts, ref: Ref | null, site: Site) => boolean; fits: (site: Site) => boolean }
const fam = (s: Scheme, f: Fam) => Object.values(s.sec).some(q => q.f === f), rOf = (f: Facts, id: string) => f.checks.find(c => c.id.startsWith(id))?.r ?? 0;
export const WISHES: Wish[] = [
  { id: 'light', text: 'Lighter than 1.2 × the reference', fits: () => true, ok: (_s, f, r) => !r || f.mass <= r.m * 1.2 }, { id: 'carbon', text: 'Carbon under 1.1 × the reference', fits: () => true, ok: (_s, f, r) => !r || f.carbon <= r.k * 1.1 }, { id: 'reserve', text: 'No member above 85%', fits: () => true, ok: (_s, f) => f.maxU <= 0.85 },
  { id: 'few', text: 'At most 3 different section sizes', fits: s => s.fam !== 'tower', ok: (s, _f, _r, site) => { const g = groupsOf(site, s); return new Set(g.map(q => { const c = secFor(site, s, q.id, g); return c.f + c.i; })).size <= 3; } },
  { id: 'lit', text: 'Feature lighting at night', fits: s => s.use !== 'farm', ok: s => s.light === 2 }, { id: 'white', text: 'Painted white', fits: s => ['estuary', 'strait', 'airfield', 'plaza', 'city'].includes(s.env), ok: s => s.color === 1 }, { id: 'red', text: 'Harbour red, visible from the sea', fits: s => ['harbour', 'strait'].includes(s.env), ok: s => s.color === 5 },
  { id: 'timber', text: 'Visible timber in the structure', fits: s => ['foot', 'farm', 'hall'].includes(s.use) && s.L < 90, ok: (s, _f, _r, site) => { const g = groupsOf(site, s); return g.some(q => secFor(site, s, q.id, g).f === 'GL') || fam(s, 'GL'); } },
  { id: 'nopier', text: 'No supports in the water', fits: s => uses(s) && s.L >= 20 && !!groundOf(s).wet, ok: (s, _f, _r, site) => isFree(s) ? !inWater(site, s.parts!) : !s.p.piers }, { id: 'wide', text: 'A road at least 20% wider than asked', fits: s => s.fam === 'bridge' && s.L < 300, ok: (s, _f, _r, site) => (s.p.W ?? site.W) >= site.W * 1.2 - 1e-6 }, { id: 'stiff', text: 'Use at most 60% of the deflection limit', fits: s => s.fam !== 'tower', ok: (_s, f) => rOf(f, 'defl') <= 0.6 }, { id: 'calm', text: 'Bounce frequency above 5 Hz', fits: s => s.use === 'foot', ok: (_s, f) => (f.checks.find(c => c.id === 'freq')?.val ?? 0) >= 5 },
  { id: 'twist', text: 'A twist of 30° or more', fits: s => s.fam === 'tower' && s.H > 20, ok: s => (s.p.twist ?? 0) >= 30 }, { id: 'round', text: 'A rounded plan, 50% or more', fits: s => s.fam === 'tower' && s.H > 20, ok: s => (s.p.round ?? 0) >= 50 }, { id: 'taper', text: 'Tapered by 15% or more', fits: s => s.fam === 'tower' && s.H > 20, ok: s => (s.p.taper ?? 0) >= 15 },
  { id: 'still', text: 'Use at most 70% of the sway limit', fits: s => s.fam === 'tower', ok: (_s, f) => rOf(f, 'drift') <= 0.7 }];
export const WISH = Object.fromEntries(WISHES.map(w => [w.id, w]));

export const GRADES = [{ id: 'S', min: 90, climb: 2, text: 'Published in the journals' }, { id: 'A', min: 80, climb: 1, text: 'Excellent work' }, { id: 'B', min: 67, climb: 1, text: 'A sound structure' }, { id: 'C', min: 50, climb: 0, text: 'It stands' }, { id: 'F', min: 0, climb: 0, text: 'The client walked away' }];
export interface Score { total: number; grade: string; economy: number; perf: number; elegance: number; carbon: number; items: Item[]; wishes: { id: string; ok: boolean }[]; ratio: number; checks?: string[] }
export function score(site: Site, s: Scheme, M: Pick<Model, 'props'>, f: Facts, ref0: Ref | null, client: Client, wishes: string[], bonus = 0): Score {
  const ref = ref0 && scaled(site, s, ref0);
  const economy = ref ? curve(f.cost / ref.c) : 70, carbon = ref ? curve(0.55 + 0.45 * f.carbon / ref.k) : 70, perf = performance(f.checks), el = elegance(site, s, M, f, ref, bonus), ws = wishes.map(id => ({ id, ok: WISH[id].ok(s, f, ref, site) }));
  let t = economy * client.w[0] + perf * client.w[1] + el.score * client.w[2] + carbon * client.w[3]; for (const w of ws) t += w.ok ? 3 : -5; t += extra(site, s); t = Math.max(0, Math.min(100, t)); return { total: t, grade: GRADES.find(g => t >= g.min)!.id, economy, perf, elegance: el.score, carbon, items: el.items, wishes: ws, ratio: ref ? f.cost / ref.c : 1, checks: f.checks.map(q => q.id) };
}
