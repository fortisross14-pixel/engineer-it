// Free drawing: the engineer draws beams, columns, arches, trusses, wires and supports in elevation.
// This turns the drawing into a 3D structure: the drawing is repeated side by side, tied together and loaded.
import { B, PIN, ROLLX, FIXED, type Model, type Mem, type Check, type BaseInfo, type Probe } from './model.ts';
import { section, elastic, composite, famSize, type Fam, type Section, type Grades } from './sections.ts';
import { groundOf, groundY, standY, waterAt, footing, footings } from './ground.ts';
import { type Site, type P, type GroupDef, type ParamDef, num, opt, pick, slim, maxAbs, deckParam, deckOf, bridgeModel, windBridge, slabEI, linspace, LIVE, loadCrossbeams, qp } from './systems/common.ts';
import { flutter, boxTwist } from './systems/bridges.ts';

export type Pt = [number, number];
export type PartKind = 'beam' | 'arch' | 'truss' | 'wire' | 'base';
export interface Part {
  id: string; k: PartKind; a: Pt; b: Pt;
  /** arch rise, truss depth (minus: below the line) or cable sag */ f?: number;
  /** truss: panels, pattern 0 Warren 1 Pratt 2 Howe, square ends, curved chord % */ n?: number; t?: number; sq?: boolean; cv?: number;
  /** arch and cable: tied to the road 0 no, 1 upright, 2 crossing */ link?: number;
  /** wire: pre-tension %, of the dead load it can carry */ pre?: number;
  /** support: how it is built, and whether it resists turning */ base?: string; fix?: boolean;
  /** drawn on both sides of the middle */ mir?: boolean;
  /** rows across the road this part stands in. Left out: every row, or the two edges when it rises above the road */ z?: number[];
  /** truss seen from its end: 0 flat, 1 triangle, 2 box, and how wide */ form?: number; wz?: number;
}
export const uses = (s: Site) => s.fam === 'bridge' || s.fam === 'hall';
export const near = (a: Pt, b: Pt, t = 0.02) => Math.hypot(a[0] - b[0], a[1] - b[1]) < t;
export const isColumn = (q: Pick<Part, 'k' | 'a' | 'b'>) => q.k === 'beam' && Math.abs(q.b[1] - q.a[1]) > 1.2 * Math.abs(q.b[0] - q.a[0]);
export const spanOf = (q: Pick<Part, 'a' | 'b'>) => Math.hypot(q.b[0] - q.a[0], q.b[1] - q.a[1]);
export function lengthOf(q: Part): number { if (q.k !== 'arch' && q.k !== 'wire' || !q.f) return spanOf(q); let t = 0, o = q.a; for (let i = 1; i <= 24; i++) { const p = curve(q, i / 24); t += Math.hypot(p[0] - o[0], p[1] - o[1]); o = p; } return t; }
/** a point on an arch (rising) or a hanging cable (sagging) */
export const curve = (q: Part, t: number): Pt => [q.a[0] + (q.b[0] - q.a[0]) * t, q.a[1] + (q.b[1] - q.a[1]) * t + (q.k === 'wire' ? -1 : 1) * (q.f ?? 0) * 4 * t * (1 - t)];

/** the side a truss grows to when its depth is positive: up, or left for an upright one */
export const normal = (q: Pick<Part, 'a' | 'b'>): Pt => { const L = spanOf(q) || 1, u: Pt = [(q.b[0] - q.a[0]) / L, (q.b[1] - q.a[1]) / L]; return Math.abs(u[0]) < 0.05 ? [Math.sign(u[1]) * -1, 0] : u[0] > 0 ? [-u[1], u[0]] : [u[1], -u[0]]; };

export const KIND_NAME: Record<string, string> = { beam: 'Beam', column: 'Column', arch: 'Arch', truss: 'Grid', wire: 'Wire', cable: 'Hanging cable', base: 'Support' };
const kindName = (q: Part) => KIND_NAME[isColumn(q) ? 'column' : q.k === 'wire' && (q.f ?? 0) > 0 ? 'cable' : q.k];
export function nameOf(parts: Part[], q: Part): string { const n = kindName(q), same = parts.filter(p => kindName(p) === n); return same.length > 1 ? `${n} ${same.findIndex(p => p.id === q.id) + 1}` : n; }

/** what the drawing amounts to, in the names of the known structures */
export function kindOfParts(site: Site, parts: Part[]): string {
  const h = site.L / 2, big = (k: PartKind) => parts.filter(q => q.k === k).reduce((t, q) => t + Math.abs(q.b[0] - q.a[0]) * (q.mir ? 2 : 1), 0), has = (k: PartKind) => parts.some(q => q.k === k);
  if (site.fam === 'hall') return big('arch') > site.L * 0.3 ? 'archroof' : big('truss') > site.L * 0.3 ? 'rooftruss' : 'portal';
  const stays = parts.filter(q => q.k === 'wire' && !q.f && Math.abs(q.a[1] - q.b[1]) > 0.5 && Math.min(Math.abs(q.a[1]), Math.abs(q.b[1])) < 0.3 && Math.min(Math.abs(q.a[0]), Math.abs(q.b[0])) < h);
  if (parts.some(q => q.k === 'wire' && (q.f ?? 0) > 0 && Math.abs(q.b[0] - q.a[0]) > h * 0.6)) return 'suspension';
  if (big('arch') > site.L * 0.3) return 'arch'; if (stays.length > 1 && parts.some(q => isColumn(q) && Math.max(q.a[1], q.b[1]) > 1)) return 'stayed'; return has('truss') && big('truss') > site.L * 0.3 ? 'truss' : 'girder';
}

// ---------------------------------------------------------------- choices that belong to the whole sheet
export const halfW = (s: Site) => s.W;
export function freeParams(s: Site): ParamDef[] {
  if (s.fam === 'hall') return [num('n', 'Frames', Math.max(3, Math.ceil(s.W / 14) + 1), Math.min(14, Math.ceil(s.W / 4) + 1), 1, Math.round(s.W / (s.L > 50 ? 11 : 7)) + 1, '', 'Your drawing is repeated along the building.'), num('a', 'Purlins every', 1.5, Math.max(4, Math.min(7, Math.round(s.L / 10))), 0.5, Math.max(2, Math.min(6, Math.round(s.L / 12))), 'm', 'They carry the roof sheets from frame to frame.', 1)];
  const st = s.L > 200 ? 2 : s.L > 60 ? 1 : 0.5, d = s.L < 25 ? 2 : s.L < 60 ? 3 : s.L < 200 ? 5 : s.L < 500 ? 10 : 16;
  return [num('W', 'Road width', s.W, Math.round(s.W * 1.7 * 2) / 2, 0.5, s.W, 'm', 'Wider carries more and earns points, but every metre has to be held up.', 1), num('n', 'Rows side by side', 2, 8, 1, 2, '', 'Your drawing is repeated across the road. Parts above the road stand at its edges.'),
    num('a', 'Cross-beams every', st, Math.max(4 * st, Math.min(24, Math.round(s.L / 6))), st, d, 'm', 'They bring the road’s load to your rows, and hangers hold the road there.', 1), opt('brace', 'Bracing between rows', ['None', 'Struts', 'Crosses'], 2, undefined, 'Stops the rows folding over sideways.'), opt('xf', 'Cross-frames between grids', ['None', 'Fitted'], 0, undefined, 'Crosses in the section, so grids under the road share a heavy lorry.'),
    ...(s.use === 'foot' || s.use === 'farm' ? [] : [opt('comp', 'Slab and beams', ['Separate', 'Joined'], 0, [null, 'composite'], 'Shear studs make a concrete slab part of the beams under it.')]), ...(s.use === 'foot' ? [opt('damper', 'Tuned damper', ['None', 'Fitted'], 0, [null, 'damper'], 'A sprung mass that cancels bounce.')] : []),
    opt('abut', 'Bearing at B', ['Slides', 'Held'], 0, undefined, 'Sliding lets steel grow on hot days. Held pushes back, and the bank pays for it.'), deckParam(s, s.L > 200)];
}
export const freeDefaults = (s: Site): P => Object.fromEntries(freeParams(s).map(d => [d.k, d.def]));
/** what fits on the road */
export function lanes(use: string, W: number, min: number): string { const x = W - min; if (use === 'rail') return x >= 3 ? 'track, walkways and a service lane' : x >= 1 ? 'track with walkways' : 'one track'; if (use === 'foot') return W >= 5 ? 'walkers, cyclists and benches' : W >= 3.5 ? 'walkers and cyclists' : 'two people side by side'; if (use === 'farm') return x >= 2 ? 'tractor and walkers' : 'one tractor'; const n = Math.max(1, Math.floor((min - 0.8) / 3)); return `${n} ${n > 1 ? 'lanes' : 'lane'}${x >= 3 ? ', a cycle path and a footpath' : x >= 1.5 ? ' and a footpath' : x >= 0.5 ? ' with wide edges' : ''}`; }

const LINE: Fam[] = ['IPE', 'HEB', 'WG', 'BOX', 'CHS', 'GL', 'PC', 'RC'], COL: Fam[] = ['HEB', 'CHS', 'BOX', 'RC', 'RCH', 'GL', 'WG'], RIB: Fam[] = ['BOX', 'CHS', 'HEB', 'WG', 'GL', 'RCH', 'RC'], CHORD: Fam[] = ['CHS', 'BOX', 'HEB', 'GL'];
export const famsFor = (q: Part): Fam[] => q.k === 'wire' ? ['CAB'] : q.k === 'arch' ? RIB : q.k === 'truss' ? CHORD : isColumn(q) ? COL : LINE;
const M0 = (s: Site, W: number, L: number) => { const l = LIVE[s.use] ?? { q: 1.2, T: 0 }; return W * (1.35 * (s.use === 'foot' ? 1 : 7) + 1.5 * l.q) * L * L / 8 + 1.5 * l.T * L / 4; };
/** a sensible first size, on the heavy side of nothing in particular: the engineer refines it */
export function suggest(s: Site, q: Part, p: P, fam?: Fam, parts?: Part[]): { f: Fam; i: number } {
  const L = parts && q.k === 'beam' && !isColumn(q) ? Math.max(1, bare(parts, q, p)) : Math.max(1, spanOf(q)), hall = s.fam === 'hall', fs = famsFor(q), light = s.use === 'foot' || s.use === 'farm', big = L > 45;
  const depth = (f: Fam, h: number) => { let i = 0; while (i < famSize(f) - 1 && section(f, i).h < h) i++; return i; };
  let f: Fam = fam && fs.includes(fam) ? fam : q.k === 'wire' ? 'CAB' : q.k === 'arch' ? (hall ? 'GL' : big || !light ? 'BOX' : 'CHS') : q.k === 'truss' ? (light || (hall && L < 45) ? 'CHS' : 'BOX') : isColumn(q) ? (hall ? 'HEB' : L > 30 ? 'RCH' : light ? 'HEB' : 'RC') : Math.max(L, spanOf(q) / 3) > 24 && !hall ? 'WG' : hall ? 'IPE' : light && L < 14 ? 'IPE' : 'HEB';
  if (!fs.includes(f)) f = fs[0];
  const k = f === 'RC' || f === 'GL' || f === 'PC' ? 1.5 : 1;
  if (f === 'CAB') return { f, i: q.f ? Math.min(24, pick('CAB', 0, M0(s, p.W ?? s.W, L) / 2 / q.f / 600e3)) : Math.min(16, 3 + Math.round(s.L / 40)) };
  if (q.k === 'arch') return { f, i: depth(f, L / 62 * k) }; if (q.k === 'truss') return { f, i: depth(f, L / 130 * k) }; if (isColumn(q)) { const l = LIVE[s.use] ?? { q: 1.2, T: 0 }, W = p.W ?? s.W, N = hall ? 0 : (W * (1.35 * (s.use === 'foot' ? 1 : 7.5) + 1.5 * l.q) * s.L * 0.55 + 1.5 * l.T) / Math.max(2, Math.max(q.a[1], q.b[1]) > 0.3 ? 2 : p.n ?? 2); let i = depth(f, f === 'RCH' ? L / 14 : L / 24 * k); const conc = f === 'RC' || f === 'RCH', cap = conc ? 9e3 : f === 'GL' ? 9e3 : 120e3; while (i < famSize(f) - 1 && section(f, i).A * cap < N) i++; return { f, i }; } return { f, i: f === 'WG' || f === 'PC' ? depth(f, L / 24) : depth(f, L / 27 * k) };
}
/** the longest stretch of a beam that nothing else holds */
function bare(parts: Part[], q: Part, p: P): number {
  const L = spanOf(q), at = [0, L], u: Pt = [(q.b[0] - q.a[0]) / L, (q.b[1] - q.a[1]) / L]; for (const i of instances(parts)) { if (i.q.id === q.id) continue; for (const c of [i.a, i.b]) if (onSeg(c, { p: q.a, q: q.b }, 0.06) >= 0) at.push((c[0] - q.a[0]) * u[0] + (c[1] - q.a[1]) * u[1]); if (i.q.link) { const x0 = Math.min(i.a[0], i.b[0]), x1 = Math.max(i.a[0], i.b[0]), d = Math.max(4, (p.a ?? 4) * 2, (x1 - x0) * 0.32); for (let x = x0; x <= x1; x += d) { const t = (x - q.a[0]) * u[0]; if (t > 0 && t < L) at.push(t); } } }
  at.sort((a, b) => a - b); let m = 0; for (let i = 1; i < at.length; i++) m = Math.max(m, at[i] - at[i - 1]); return m;
}
/** every size the engineer has to choose: one or more for each part, plus the pieces the sheet adds by itself */
export function freeGroups(s: Site, parts: Part[], p: P): GroupDef[] {
  const out: GroupDef[] = [], W = p.W ?? s.W, light = s.use === 'foot' || s.use === 'farm', noGL = (f: Fam[]) => s.fam === 'bridge' && !light ? f.filter(x => x !== 'GL') : f;
  for (const q of parts) { if (q.k === 'base') continue; const n = nameOf(parts, q), d = suggest(s, q, p, undefined, parts);
    if (q.k === 'truss') { const w = { f: d.f, i: Math.max(0, d.i - 2) }, up = (q.f ?? 1) > 0; out.push({ id: q.id, label: `${n}, ${up ? 'bottom' : 'top'} chord`, fams: noGL(CHORD), ...d }, { id: q.id + '.t', label: `${n}, ${up ? 'top' : 'bottom'} chord`, fams: noGL(CHORD), ...d }, { id: q.id + '.w', label: `${n}, web`, fams: noGL(CHORD), ...w }); if (q.form) out.push({ id: q.id + '.s', label: `${n}, ties across`, fams: ['CHS'], f: 'CHS', i: Math.min(16, slim(wideOf(q) * 1.3) + 3) }); }
    else out.push({ id: q.id, label: n, fams: noGL(famsFor(q)), ...d });
    if (q.link) { const lo = Math.min(q.a[1], q.b[1], curve(q, 0.5)[1]), hi = Math.max(q.a[1], q.b[1], curve(q, 0.5)[1]); if (s.fam === 'hall' || hi > 0.5) out.push({ id: q.id + '.l', label: `${n}, hangers`, fams: ['CAB', 'CHS'], ...(s.fam === 'hall' ? { f: 'CHS' as Fam, i: 2 + Math.round(s.L / 25) } : { f: 'CAB' as Fam, i: Math.min(12, 2 + Math.round(s.L / 45)) }) }); if (s.fam === 'bridge' && lo < -0.5) { const H = -lo; out.push({ id: q.id + '.p', label: `${n}, posts`, fams: ['CHS', 'HEB', 'BOX', 'RC'], f: 'CHS', i: Math.min(20, slim(H * 0.8) + 1) }); } } }
  if (s.fam === 'hall') { const sp = s.W / ((p.n ?? 5) - 1); out.push({ id: 'purlin', label: 'Purlins', fams: ['IPE', 'HEB', 'GL', 'CHS'], f: 'IPE', i: pick('IPE', (1.35 * 0.6 + 1.5 * snowOf(s)) * (p.a ?? 3) * sp * sp / 8 / 170e3) + 1 }, { id: 'brace', label: 'Wall and roof bracing', fams: ['CHS'], f: 'CHS', i: slim(sp * 1.2) }); return out; }
  const g = layout(s, parts, p), direct = g.gap <= 3.6; out.push({ id: 'cross', label: 'Cross-beams', fams: ['IPE', 'HEB', 'WG'], f: direct ? 'IPE' : W > 11 ? 'WG' : 'HEB', i: direct ? 1 : pick(W > 11 ? 'WG' : 'HEB', M0({ ...s, use: s.use }, p.a ?? 4, g.gap) * 0.45 / 170e3) + 1 });
  if (p.brace || p.xf) out.push({ id: 'lat', label: 'Bracing between rows', fams: ['CHS'], f: 'CHS', i: Math.min(16, slim(g.gap * (s.L > 60 ? 1.2 : 0.8)) + 2) });
  return out;
}
const snowOf = (s: Site) => Math.max(0.4, s.snow * 0.8);

// ---------------------------------------------------------------- from parts to lines
export interface Inst { q: Part; a: Pt; b: Pt }
export const flip = (p: Pt): Pt => [-p[0], p[1]];
/** every part, plus its twin on the other side of the middle */
export function instances(parts: Part[]): Inst[] { const out: Inst[] = []; for (const q of parts) { out.push({ q, a: q.a, b: q.b }); if (!q.mir) continue; const a = flip(q.a), b = flip(q.b); if (q.k === 'base' ? near(a, q.a, 0.05) : (near(a, q.a, 0.05) && near(b, q.b, 0.05)) || (near(a, q.b, 0.05) && near(b, q.a, 0.05))) continue; out.push({ q, a: b, b: a }); } return out; }
/** parts that rise above the road cannot stand in the traffic, so they go to its edges unless told otherwise */
export const isHigh = (q: Part) => q.k !== 'base' && (Math.max(q.a[1], q.b[1]) > 0.3 || (q.k === 'arch' && curve(q, 0.5)[1] > 0.3) || (q.k === 'truss' && (q.f ?? 0) > 0));
export const wideOf = (q: Part) => q.wz ?? Math.max(0.5, Math.round(Math.abs(q.f ?? 1) * 3.2) / 4);
/** which chords of a truss come in pairs, and how far from the middle */
const formOf = (q: Part) => q.k === 'truss' && q.form ? { w: wideOf(q) / 2, lo: q.form === 2 || (q.f ?? 1) < 0, up: q.form === 2 || (q.f ?? 1) > 0 } : null;
const spread = (i: Inst, c: Pt): number => { const F = formOf(i.q); return F && (onSeg(c, { p: i.a, q: i.b }, 0.05) >= 0 ? F.lo : F.up) ? F.w : 0; };
/** the rows one part stands in */
export function rowsOf(s: Site, parts: Part[], p: P, q: Part, n = layout(s, parts, p).zs.length): number[] { const all = Array.from({ length: n }, (_, j) => j); if (s.fam === 'hall') return all; const z = q.z?.filter(j => j >= 0 && j < n); if (z?.length) return [...new Set(z)].sort((a, b) => a - b); return isHigh(q) ? [0, n - 1] : all; }
/** where the copies of the drawing stand across the road */
export function layout(s: Site, parts: Part[], p: P): { zs: number[]; above: boolean; gap: number; own: boolean } {
  const W = p.W ?? s.W, low = parts.some(q => q.k !== 'base' && !isHigh(q)), n = low || !parts.length || parts.some(q => q.z) ? p.n ?? 2 : 2, edge = parts.filter(q => isHigh(q) && (!q.z || q.z.includes(0))), above = edge.length > 0;
  const z0 = above ? W / 2 + 0.45 + Math.max(0, ...edge.map(q => formOf(q)?.w ?? 0)) : n === 2 ? W * 0.36 : W / 2 - Math.min(1.1, W / n / 2); let zs = linspace(-z0, z0, n - 1); const t = zs.map((_, j) => p[`t${j}`]), own = t.every(v => Number.isFinite(v));
  if (own) { const lim = above ? z0 : Math.max(z0, W / 2 - 0.2); zs = t.map((v, j) => above && (j === 0 || j === n - 1) ? (j ? z0 : -z0) : Math.max(-lim, Math.min(lim, v * W / 2))); for (let j = 1; j < n; j++) if (zs[j] - zs[j - 1] < 0.25) { zs = linspace(-z0, z0, n - 1); break; } }
  const held = zs.filter((_, j) => !parts.some(q => q.z) || parts.some(q => q.k !== 'base' && rowsOf(s, parts, p, q, n).includes(j))); let gap = 0; for (let j = 1; j < held.length; j++) gap = Math.max(gap, held[j] - held[j - 1]); if (parts.some(q => q.z) && held.length) gap = Math.max(gap, 2 * (W / 2 - Math.max(...held))); return { zs, above, gap: gap || W, own };
}
export interface Seg { p: Pt; q: Pt; g: string; id: string; inst: number; kind: Mem['kind']; solid: boolean; role: 'line' | 'rib' | 'web' | 'link' | 'wire' | 'deck'; high: boolean; run: number; P0?: number; first?: boolean }
export interface Lines { segs: Seg[]; joints: { p: Pt; inst: number; order: number; high: boolean; brace: boolean }[]; xs: number[] }

function lines(s: Site, parts: Part[], p: P): Lines {
  const h = s.L / 2, br = s.fam === 'bridge', segs: Seg[] = [], joints: Lines['joints'] = [], nd = Math.max(2, Math.round(s.L / (p.a ?? 4))), xs = br ? linspace(-h, h, nd) : [], I = instances(parts);
  I.forEach(({ q, a, b }, k) => {
    if (q.k === 'base') return; const r = { ...q, a, b }, L = spanOf(r); if (L < 0.05) return;
    const high = Math.max(a[1], b[1]) > 0.3 || (q.k === 'arch' && curve(r, 0.5)[1] > 0.3) || (q.k === 'truss' && (q.f ?? 0) > 0), put = (u: Pt, v: Pt, g: string, kind: Mem['kind'], role: Seg['role'], solid: boolean, run = L) => { if (!near(u, v, 0.03)) segs.push({ p: u, q: v, g, id: q.id, inst: k, kind, solid, role, high, run }); }, J = (pt: Pt, order: number, brace = true) => joints.push({ p: pt, inst: k, order, high, brace });
    if (q.k === 'beam') { put(a, b, q.id, 'beam', 'line', true); J(a, 0); J(b, 1); return; }
    if (q.k === 'truss') {
      const n = Math.max(2, Math.round(q.n ?? 8)), f = q.f ?? L / 10, nx = normal(r), ty = q.t ?? 0, at = (t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], off = (t: number): Pt => { const c = at(t), d = f * (1 - (q.cv ?? 0) / 100 * 0.85 * (2 * t - 1) ** 2); return [c[0] + nx[0] * d, c[1] + nx[1] * d]; };
      const lo = Array.from({ length: n + 1 }, (_, i) => at(i / n)); lo.forEach((c, i) => J(c, i / n, false)); for (let i = 0; i < n; i++) put(lo[i], lo[i + 1], q.id, 'beam', 'rib', true, L / n);
      const W = (u1: Pt, v1: Pt, tr = true) => put(u1, v1, q.id + '.w', tr ? 'truss' : 'beam', 'web', false);
      if (ty === 0) { const ts = Array.from({ length: n }, (_, i) => (i + 0.5) / n), up = ts.map(off); if (q.sq) { up.unshift(off(0)); up.push(off(1)); W(lo[0], up[0], false); W(lo[n], up[n + 1], false); } up.forEach((c, i) => { J(c, i / up.length); if (i) put(up[i - 1], c, q.id + '.t', 'beam', 'rib', true, L / n); }); const o = q.sq ? 1 : 0; for (let i = 0; i < n; i++) { W(lo[i], up[i + o], false); W(up[i + o], lo[i + 1], false); } }
      else { const i0 = q.sq ? 0 : 1, up = Array.from({ length: n + 1 - 2 * i0 }, (_, i) => off((i + i0) / n)), U = (i: number) => up[i - i0]; up.forEach((c, i) => { J(c, i / up.length); if (i) put(up[i - 1], c, q.id + '.t', 'beam', 'rib', true, L / n); }); if (!q.sq) { put(lo[0], U(1), q.id + '.t', 'beam', 'rib', true); put(lo[n], U(n - 1), q.id + '.t', 'beam', 'rib', true); } for (let i = i0; i <= n - i0; i++) W(lo[i], U(i), false);
        for (let i = i0; i < n - i0; i++) { const left = i < n / 2, toLow = (ty === 1) === (f > 0); /* Pratt: diagonals pull */ if (left === toLow) W(U(i), lo[i + 1]); else W(lo[i], U(i + 1)); } }
      return;
    }
    if (q.k === 'wire' && !(q.f ?? 0)) { put(a, b, q.id, 'cable', 'wire', false); return; }
    // arch or hanging cable: pieces between the points where the road is held
    const dx = b[0] - a[0], lo = Math.min(a[0], b[0]), hi = Math.max(a[0], b[0]), wire = q.k === 'wire'; let ts: number[];
    if (br && q.link && Math.abs(dx) > 1) { ts = [0, 1, ...xs.filter(x => x > lo + 0.05 && x < hi - 0.05).map(x => (x - a[0]) / dx)].sort((x, y) => x - y); const gaps = 6 / Math.max(1, ts.length - 1); if (gaps > 1) { const e: number[] = []; ts.forEach((t, i) => { e.push(t); if (i + 1 < ts.length) for (let j = 1; j < Math.ceil(gaps); j++) e.push(t + (ts[i + 1] - t) * j / Math.ceil(gaps)); }); ts = e; } } else ts = linspace(0, 1, wire ? 16 : 12);
    const pts = ts.map(t => curve(r, t)); pts.forEach((c, i) => { J(c, i, !wire); if (i) put(pts[i - 1], c, q.id, wire ? 'cable' : 'beam', wire ? 'wire' : 'rib', !wire, L); });
    if (q.link && (br || I.some(o => o.q.id !== q.id && o.q.k !== 'wire' && o.q.k !== 'arch' && [a, b].every(c => onSeg(c, { p: o.a, q: o.b }, 0.06) >= 0)))) {
      const net = q.link === 2 && !wire, V = pts.map((c, i) => ({ c, t: ts[i], y: br ? 0 : a[1] + (b[1] - a[1]) * ts[i] })).filter((v, i) => i > 0 && i < pts.length - 1 && (!br || xs.some(x => Math.abs(x - v.c[0]) < 0.03)));
      const L1 = (u: Pt, v: Pt) => { const up = u[1] > v[1]; put(u, v, q.id + (!br || up ? '.l' : '.p'), up || !br ? 'cable' : 'beam', 'link', false); };
      if (net) { const d = Math.max(1, Math.round(V.length / 12)); V.forEach((v, i) => { const foot: Pt = [v.c[0], v.y]; let k2 = 0; for (const j of [i - d, i + d]) if (V[j] && V[j].c[1] - V[j].y > 0.5) { L1(V[j].c, foot); k2++; } if (k2 < 2 && Math.abs(v.c[1] - v.y) > 0.5) L1(v.c, foot); }); }
      else { const every = br ? 1 : 2; V.forEach((v, i) => { if (Math.abs(v.c[1] - v.y) > 0.4 && i % every === every - 1) L1(v.c, [v.c[0], v.y]); }); }
    }
  });
  return { segs, joints, xs };
}
export const onSeg = (c: Pt, s: { p: Pt; q: Pt }, tol: number): number => { const dx = s.q[0] - s.p[0], dy = s.q[1] - s.p[1], L2 = dx * dx + dy * dy, t = ((c[0] - s.p[0]) * dx + (c[1] - s.p[1]) * dy) / L2; if (t < 0 || t > 1) return -1; return Math.hypot(c[0] - s.p[0] - dx * t, c[1] - s.p[1] - dy * t) < tol ? t : -1; };
function cross(a: Seg, b: Seg): Pt | null { const r = [a.q[0] - a.p[0], a.q[1] - a.p[1]], s = [b.q[0] - b.p[0], b.q[1] - b.p[1]], d = r[0] * s[1] - r[1] * s[0]; if (Math.abs(d) < 1e-6) return null; const w = [b.p[0] - a.p[0], b.p[1] - a.p[1]], t = (w[0] * s[1] - w[1] * s[0]) / d, u = (w[0] * r[1] - w[1] * r[0]) / d; return t > 0.001 && t < 0.999 && u > 0.001 && u < 0.999 ? [a.p[0] + r[0] * t, a.p[1] + r[1] * t] : null; }

/** cut every line where another one meets it, and hand back the pieces with shared joints */
function joinUp(L: Lines, extra: Pt[]): { segs: Seg[]; bases: Pt[] } {
  const pts: Pt[] = [], key = new Map<string, Pt>(), add = (c: Pt): Pt => { const kx = Math.round(c[0] * 20), ky = Math.round(c[1] * 20); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const o = key.get(`${kx + i},${ky + j}`); if (o && near(o, c, 0.045)) return o; } pts.push(c); key.set(`${kx},${ky}`, c); return c; };
  const bases = extra.map(add), segs = L.segs.map(s => ({ ...s, p: add(s.p), q: add(s.q) })).filter(s => s.p !== s.q), solid = segs.filter(s => s.solid);
  for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) { const a = solid[i], b = solid[j]; if (a.inst === b.inst) continue; if (Math.max(a.p[0], a.q[0]) < Math.min(b.p[0], b.q[0]) || Math.max(b.p[0], b.q[0]) < Math.min(a.p[0], a.q[0])) continue; const c = cross(a, b); if (c) add(c); }
  const sorted = [...pts].sort((a, b) => a[0] - b[0]), out: Seg[] = [];
  for (const s of segs) {
    if (s.role === 'web' || s.role === 'link') { out.push({ ...s, first: true }); continue; }
    const lo = Math.min(s.p[0], s.q[0]) - 0.05, hi = Math.max(s.p[0], s.q[0]) + 0.05, cuts: [number, Pt][] = []; let i = lower(sorted, lo); for (; i < sorted.length && sorted[i][0] <= hi; i++) { const c = sorted[i]; if (c === s.p || c === s.q) continue; const t = onSeg(c, s, 0.045); if (t > 0 && t < 1) cuts.push([t, c]); }
    cuts.sort((a, b) => a[0] - b[0]); const chain = [s.p, ...cuts.map(c => c[1]), s.q]; for (let k = 0; k + 1 < chain.length; k++) if (chain[k] !== chain[k + 1]) out.push({ ...s, p: chain[k], q: chain[k + 1], first: k === 0 });
  }
  return { segs: out, bases };
}
const lower = (a: Pt[], x: number) => { let l = 0, r = a.length; while (l < r) { const m = (l + r) >> 1; if (a[m][0] < x) l = m + 1; else r = m; } return l; };

// ---------------------------------------------------------------- is it one structure?
export interface Issue { at: Pt; text: string; part?: string }
/** things a pencil can do but a structure cannot. The first one is the most useful to fix */
export function issues(s: Site, parts: Part[], p: P): Issue[] {
  const real = parts.filter(q => q.k !== 'base'), out: Issue[] = [], g = groundOf(s), I = instances(parts), bases = I.filter(i => i.q.k === 'base'), h = s.L / 2, br = s.fam === 'bridge'; if (!real.length) return out;
  const { segs } = joinUp(withDeck(s, lines(s, parts, p)), bases.map(b => b.a)), id = new Map<Pt, number>(), up: number[] = [], find = (i: number): number => up[i] === i ? i : (up[i] = find(up[i])), n = (c: Pt) => { let i = id.get(c); if (i === undefined) { i = up.push(up.length) - 1; id.set(c, i); } return i; };
  for (const e of segs) up[find(n(e.p))] = find(n(e.q)); const held = new Set<number>(); id.forEach((i, c) => { if (bases.some(b => near(b.a, c, 0.05)) || (br && Math.abs(Math.abs(c[0]) - h) < 0.05 && Math.abs(c[1]) < 0.05)) held.add(find(i)); });
  for (const { q, a, b } of I) { if (q.k === 'base') { if (!segs.some(e => near(e.p, a, 0.05) || near(e.q, a, 0.05))) out.push({ at: a, text: 'Nothing stands on this support yet', part: q.id }); continue; } const e = segs.find(x => x.id === q.id && (near(x.p, a, 0.05) || near(x.q, a, 0.05) || near(x.p, b, 0.05))); if (e && !held.has(find(n(e.p)))) { out.unshift({ at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], text: `${nameOf(parts, q)} touches nothing. Join it to the ${br ? 'road or a support' : 'rest or a support'}`, part: q.id }); continue; }
    for (const c of [a, b]) if (c[1] < groundY(g, c[0]) - 0.4) { out.push({ at: c, text: `${nameOf(parts, q)} ends below the ground`, part: q.id }); break; } }
  const seen = new Set<string>(); return out.filter(o => { const k = o.text + (o.part ?? ''); if (seen.has(k)) return false; seen.add(k); return true; });
}
const withDeck = (s: Site, l: Lines): Lines => { if (s.fam !== 'bridge') return l; l.xs.forEach((x, i) => { if (i) l.segs.push({ p: [l.xs[i - 1], 0], q: [x, 0], g: 'deck', id: '', inst: -1, kind: 'beam', solid: true, role: 'deck', high: false, run: 0 }); }); return l; };

export function buildFree(site: Site, parts: Part[], p: P, S: (g: string) => Section, gr: Grades): Model { return site.fam === 'hall' ? hall(site, parts, p, S) : bridge(site, parts, p, S, gr); }

// ---------------------------------------------------------------- bridges
function bridge(site: Site, parts: Part[], p: P, S: (g: string) => Section, gr: Grades): Model {
  const W = p.W, s: Site = { ...site, W, below: undefined }, b = new B(), h = s.L / 2, g = groundOf(site), { zs, gap, own } = layout(site, parts, p), n = zs.length, direct = gap <= 3.6, lv = LIVE[s.use];
  const I = instances(parts), baseI = I.filter(i => i.q.k === 'base'), L = withDeck(s, lines(site, parts, p)), J = joinUp(L, baseI.map(i => i.a)), d = deckOf(s, p.deck, direct ? gap : p.a), box = p.deck === 2;
  const stand = new Map<Pt, Part>(); baseI.forEach((i, k) => stand.set(J.bases[k], i.q));
  const node = (c: Pt, z: number) => { const q = stand.get(c), end = Math.abs(Math.abs(c[0]) - h) < 0.05 && Math.abs(c[1]) < 0.05; return b.n(c[0], c[1], z, (q ? (q.fix ? FIXED : PIN | 24) : 0) | (end ? (c[0] < 0 || p.abut ? PIN : ROLLX) : 0)); };
  // the road line: which pieces already have a real member along them
  const isDeck = (e: Seg) => Math.abs(e.p[1]) < 0.01 && Math.abs(e.q[1]) < 0.01 && Math.max(Math.abs(e.p[0]), Math.abs(e.q[0])) <= h + 0.05, dk = (e: Seg) => `${Math.min(e.p[0], e.q[0]).toFixed(2)}|${Math.max(e.p[0], e.q[0]).toFixed(2)}`;
  const dseg = J.segs.filter(e => e.role === 'deck'), dx = [...new Set(dseg.flatMap(e => [e.p[0], e.q[0]]))].sort((x, y) => x - y), carry = new Map<string, number[]>(), rows = I.map(i => rowsOf(site, parts, p, i.q, n));
  // lines across at road level: every row, and both chords of a truss that comes in pairs
  const Z = [...zs]; I.forEach((i, k) => { const F = formOf(i.q); if (!F) return; if (J.segs.some(e => e.inst === k && [e.p, e.q].some(c => Math.abs(c[1]) < 0.01 && spread(i, c) > 0))) for (const j of rows[k]) for (const sd of [-1, 1]) if (!Z.some(z => Math.abs(z - zs[j] - sd * F.w) < 0.004)) Z.push(zs[j] + sd * F.w); }); Z.sort((x, y) => x - y); const N = Z.length, zi = (z: number) => Z.findIndex(v => Math.abs(v - z) < 0.004), odd = own || N > n || parts.some(q => q.z);
  // wires: how much of the road each one can hold before traffic comes
  const P0 = tension(site, parts, p, J.segs, dx, (W * d.g) / 2 + S('cross').A * 78.5 * W / 2 / p.a, S, gr, zs.length);
  J.segs.forEach((e, k) => { const q = I[e.inst]?.q; if (q?.k === 'wire' && q.z && P0.has(k)) P0.set(k, P0.get(k)! * 2 / rows[e.inst].length); });
  const wd: number[] = []; let topBeam = 0;
  J.segs.forEach((e, k) => {
    if (e.role === 'deck') return; const along = isDeck(e) && e.kind === 'beam', len = Math.hypot(e.q[0] - e.p[0], e.q[1] - e.p[1]); let sec = S(e.g);
    if (along) { if (e.role === 'line' && !e.high) topBeam = Math.max(topBeam, sec.h); if (p.comp && d.id === 1 && sec.mat === 'steel' && e.role === 'line') sec = composite(sec, Math.min(gap, s.L / 4), d.t); if (box) sec = boxTwist(sec, W, true); if (!wd.length) wd.push(sec.A * elastic(sec, gr).gam); }
    for (const j of rows[e.inst]) for (const [o1, o2] of strands(I[e.inst], e)) {
      const z1 = zs[j] + o1, u = node(e.p, z1), v = node(e.q, zs[j] + o2); if (u === v) continue;
      const parts3 = e.role === 'line' && !along && len > 6 ? 3 : 1, ids = [u]; for (let i = 1; i < parts3; i++) ids.push(b.n(e.p[0] + (e.q[0] - e.p[0]) * i / parts3, e.p[1] + (e.q[1] - e.p[1]) * i / parts3, z1)); ids.push(v);
      for (let i = 0; i + 1 < ids.length; i++) { const kind = e.role === 'link' && e.kind === 'cable' && sec.mat !== 'cable' ? 'truss' : e.kind, m = b.m(ids[i], ids[i + 1], e.g, sec, { kind, cont: e.role === 'web' || e.role === 'link' ? false : !(e.first && i === 0) || (e.role === 'rib' && k % 3 > 0), ...(along ? { slab: slabEI(W, d.id) * 2 / N, lb: len, lbw: Math.min(len, p.a) * (d.id === 1 ? 0.7 : 1) } : e.role === 'line' ? { lb: len, lbw: len } : {}), ...(P0.get(k) ? { P0: P0.get(k) } : {}) });
        if (along) { const c = `${dk(e)}|${zi(z1)}`; if (!carry.has(c)) carry.set(c, [m]); } }
    }
  });
  const D = dx.map(x => Z.map(z => node(pt(J, x), z))), weak = { ...section('HEB', 12), Is: d.id === 0 ? 2e-6 : 3e-5, J: 1e-5 };
  for (let i = 0; i + 1 < dx.length; i++) for (let j = 0; j < N; j++) { const c = `${dx[i].toFixed(2)}|${dx[i + 1].toFixed(2)}|${j}`; if (!carry.has(c)) carry.set(c, [b.m(D[i][j], D[i + 1][j], 'slab', weak, { virt: true, slab: slabEI(W, d.id) * 2 / N })]); }
  const xb = dx.map((x, i) => ({ x, t: ((dx[i + 1] ?? x) - (dx[i - 1] ?? x)) / 2, w: Z[N - 1] - Z[0], ms: Array.from({ length: N - 1 }, (_, j) => b.m(D[i][j], D[i][j + 1], 'cross', S('cross'), { slab: 0, lbw: 2.5 })) }));
  for (const id of ['G', 'Q', 'Qh', 'Qr', 'T', 'Tq', 'Tr', 'W']) b.case(id);
  const heavy: [string, number][] = [['T', 0], ['Tq', -s.L / 4], ['Tr', s.L / 4]];
  if (direct) for (let i = 0; i + 1 < dx.length; i++) { const len = dx[i + 1] - dx[i], xm = dx[i] + len / 2; for (let j = 0; j < N; j++) { const w = ((Z[j + 1] ?? Z[j]) - (Z[j - 1] ?? Z[j])) / 2 + (j === 0 || j === N - 1 ? W / 2 - Z[N - 1] : 0), hv = !odd ? n > 2 ? 1.35 / n : 0.6 : N > 2 ? Math.min(0.75, 1.35 * w / W) : 0.6, m = carry.get(`${dx[i].toFixed(2)}|${dx[i + 1].toFixed(2)}|${j}`)![0]; b.udl('G', m, [0, -d.g * w, 0]); b.udl('Q', m, [0, -lv.q * w, 0]); if (xm < 0) b.udl('Qh', m, [0, -lv.q * w, 0]); else b.udl('Qr', m, [0, -lv.q * w, 0]);
    if (lv.T) for (const [id, x0] of heavy) { const l = 3, o = Math.max(0, Math.min(dx[i + 1], x0 + l / 2) - Math.max(dx[i], x0 - l / 2)); if (o > 0) b.udl(id, m, [0, -lv.T * hv * o / l / len, 0]); } } }
  else { loadCrossbeams(b, s, xb, d.g); for (const c of xb) for (const m of c.ms) b.udl('Qr', m, [0, -lv.q * c.t * (c.x > 1e-6 ? 1 : c.x < -1e-6 ? 0 : 0.5), 0]); if (lv.T) { const o = [...xb].sort((a, c) => Math.abs(a.x - s.L / 4) - Math.abs(c.x - s.L / 4)).slice(0, 2); for (const c of o) for (const m of c.ms) b.udl('Tr', m, [0, -lv.T / o.length / c.w, 0]); } }
  tieUp(b, J.segs, I, k => rows[k].map(j => zs[j]), g2 => S(g2), node, c => stand.has(c), c => Math.abs(c[1]) < 0.01 && Math.abs(c[0]) <= h + 0.05, 1 / 3, 6);
  if (p.brace || p.xf) brace(b, L, J, I, rows, zs, p.brace, p.xf ?? 0, S('lat'), stand, node, (y, x) => y < -0.6 || y > 4.8 || Math.abs(x) > h + 0.5);
  // ---- what it stands on
  const baseK: Model['baseK'] = new Map(), bases: BaseInfo[] = [], shut: [number, number][] = [], ex = new Map<string, number>(), used = new Set(b.nodes.map((q, i) => q.fix && b.mems.some(m => m.a === i || m.b === i) ? `${q.p[0].toFixed(2)},${q.p[1].toFixed(2)}` : ''));
  let blocked = 0; for (const { q, a } of baseI) { const f = footing(site, a[0], W, q.base), wet = waterAt(g, a[0]), top = Math.max(0, ...b.mems.filter(m => !m.virt && [m.a, m.b].some(i => near([b.nodes[i].p[0], b.nodes[i].p[1]], a, 0.05))).map(m => m.sec.h)); void used; b.nodes.forEach((nd, i) => { if (nd.fix && near([nd.p[0], nd.p[1]], a, 0.05)) baseK.set(i, f.k); }); f.items.forEach(i => ex.set(i.label, (ex.get(i.label) ?? 0) + i.eur)); bases.push({ x: a[0], y: a[1], bed: groundY(g, a[0]), wet, w: Math.max(0.5, ...b.nodes.filter(q2 => q2.fix && near([q2.p[0], q2.p[1]], a, 0.05)).map(q2 => Math.abs(q2.p[2]))) * 2, t: f.pier || 1, method: f.id, h: top }); if (wet > 0.05) { blocked += f.shut; shut.push([a[0] - (f.pier || 1) / 2, a[0] + (f.pier || 1) / 2]); } }
  const lifted = I.filter(i => i.q.k !== 'base' && i.q.k !== 'wire' && !isColumn(i.q)).reduce((t, { q, a, b: e }) => { const c = Math.abs(e[0] - a[0]), over = g.wet && Math.min(a[0], e[0]) < g.wet[1] && Math.max(a[0], e[0]) > g.wet[0]; return t + (c > 12 ? c * c * W * (over ? 1 : 0.4) * (q.k === 'arch' ? 1.7 : q.k === 'truss' ? 0.9 : 0.7) : 0); }, 0);
  b.extras.push({ label: 'Deck', eur: s.L * W * d.eur, co2: s.L * W * d.co2 }); if (lifted > 500) b.extras.push({ label: 'Lifting into place', eur: lifted, co2: lifted * 0.08 }); ex.forEach((eur, label) => b.extras.push({ label, eur, co2: eur * (label.startsWith('Pier') || label.startsWith('Caisson') ? 0.55 : 0.25) })); if (p.damper) b.extras.push({ label: 'Tuned damper', eur: 16000, co2: 2500 });
  // ---- the room it leaves
  const cs = S('cross'), top = Math.max(direct ? 0 : cs.h / 2, topBeam / 2, 0.05) + d.t * 0.5, open = opening(site, b, shut, top), low = d.mat, dn = D.flat(), ds = gaps(J.segs, dx, stand, h), kind = kindOfParts(site, parts), sag = kind === 'suspension', stay = kind === 'stayed', room = roomOn(site, parts, p, W, zs);
  for (let i = 0; i + 1 < dx.length; i++) for (let j = 0; j + 1 < N; j++) b.panel([D[i][j], D[i + 1][j], D[i + 1][j + 1], D[i][j + 1]], low);
  windBridge(b, s, dn, s.L, box ? 0.5 : 1); const m2 = (W * d.g + (wd[0] ?? 0) * 2) / 9.81;
  const M = bridgeModel(b, s, dn, { span: ds, defl: sag ? 180 : stay ? 400 : undefined, damper: p.damper, modes: s.use === 'foot' ? 5 : s.L > 200 ? 9 : 3, props: proportions(site, parts, S, ds, kind), checks2: pr => { const out: Check[] = [];
    if (room) out.push({ id: 'lane', label: 'Room on the road', val: room.val, lim: site.W, unit: 'm', r: site.W / Math.max(0.1, room.val), dp: 1, more: true, hint: site.use === 'road' ? 'What stands inside the road takes a strip of it. Widen the road or move that row to the edge.' : 'One clear strip has to be this wide. Widen the road or move that row to the edge.' });
    if (g.nav) out.push({ id: 'open', label: g.nav.boats ? 'Opening for boats' : 'Opening for floods', val: open, lim: g.nav.w, unit: 'm', r: open > 0.05 ? g.nav.w / open : 9.99, dp: 1, more: true, hint: `Keep one gap this wide, clear up to ${(-g.nav.top).toFixed(1)} m below the road.` });
    if (blocked > 0) { const w = g.wet![1] - g.wet![0], v = blocked / w; out.push({ id: 'flow', label: 'River closed while building', val: v * 100, lim: 45, unit: '%', r: v / 0.45, dp: 0, hint: 'The water still has to pass. Use fewer or slimmer works, or turn the river aside.' }); }
    if (s.L > 200) out.push(...flutter(pr as Probe, s, m2, box)); return out; } });
  M.combos.splice(2, 0, { id: 'right', label: '1.35 dead + 1.5 traffic on the other half', f: { G: 1.35, Qr: 1.5, Tr: lv.T ? 1.5 : 0 }, uls: true });
  M.top = top; M.W = W; M.baseK = baseK; M.bases = bases; return M;
}
const pt = (J: { segs: Seg[] }, x: number): Pt => { for (const e of J.segs) if (e.role === 'deck') { if (e.p[0] === x) return e.p; if (e.q[0] === x) return e.q; } return [x, 0]; };
/** the longest piece of road between two things standing under it */
function gaps(segs: Seg[], dx: number[], stand: Map<Pt, Part>, h: number): number {
  const at = [-h, h], feet = new Set([...stand.keys()]), adj = new Map<Pt, Pt[]>(), add = (a: Pt, b: Pt) => { const l = adj.get(a); if (l) l.push(b); else adj.set(a, [b]); };
  for (const e of segs) if (e.role === 'line' && Math.abs(e.q[1] - e.p[1]) > 1.2 * Math.abs(e.q[0] - e.p[0])) { add(e.p, e.q); add(e.q, e.p); }
  feet.forEach(f => { const seen = new Set([f]), todo = [f]; while (todo.length) { const c = todo.pop()!; if (Math.abs(c[1]) < 0.05 && Math.abs(c[0]) < h) at.push(c[0]); for (const o of adj.get(c) ?? []) if (!seen.has(o)) { seen.add(o); todo.push(o); } } }); void dx;
  at.sort((a, b) => a - b); let m = 0; for (let i = 1; i < at.length; i++) m = Math.max(m, at[i] - at[i - 1]); return m;
}
/** widest clear gap over the water, below the level boats or floods need */
function opening(site: Site, b: B, shut: [number, number][], top: number): number {
  const g = groundOf(site); if (!g.nav || !g.wet) return 0; const lim = g.nav.top + top, [w0, w1] = g.wet, N = 240, bad = new Uint8Array(N + 1), step = (w1 - w0) / N, mark = (x0: number, x1: number) => { for (let i = Math.max(0, Math.ceil((x0 - w0) / step - 1e-6)); i <= Math.min(N, Math.floor((x1 - w0) / step + 1e-6)); i++) bad[i] = 1; };
  shut.forEach(([a, c]) => mark(a, c)); for (const m of b.mems) { if (m.virt || m.g === 'cross') continue; const p = b.nodes[m.a].p, q = b.nodes[m.b].p, dx = q[0] - p[0], steep = Math.abs(q[1] - p[1]) > Math.hypot(dx, q[2] - p[2]), hh = steep ? 0 : m.sec.h / 2; if (Math.min(p[1], q[1]) - hh >= lim - 1e-6) continue; if (Math.abs(dx) < 1e-3) { mark(p[0] - m.sec.h / 2, p[0] + m.sec.h / 2); continue; } // the stretch where it hangs too low
    const yl = lim + hh, t = (yl - p[1]) / (q[1] - p[1] || 1e-9), xs = p[1] < yl && q[1] < yl ? [p[0], q[0]] : p[1] < yl ? [p[0], p[0] + dx * t] : [p[0] + dx * t, q[0]]; mark(Math.min(...xs), Math.max(...xs)); }
  let best = 0, run = 0; for (let i = 0; i <= N; i++) { if (bad[i]) run = 0; else { run++; best = Math.max(best, run); } } return Math.max(0, Math.min(w1 - w0, (best - 1) * step + (best > N ? step : 0)));
}
/** what is left of the road between things that stand inside it */
function roomOn(s: Site, parts: Part[], p: P, W: number, zs: number[]): { val: number } | null {
  const at = [...new Set(parts.filter(isHigh).flatMap(q => rowsOf(s, parts, p, q, zs.length).map(j => zs[j]).filter(z => Math.abs(z) < W / 2 + 0.2).map(z => `${z.toFixed(2)}|${Math.max(0.5, formOf(q)?.w ?? 0)}`)))].map(k => k.split('|').map(Number)).sort((a, b) => a[0] - b[0]); if (!at.length) return null;
  const gaps: number[] = []; let x = -W / 2; for (const [z, w] of at) { gaps.push(Math.max(0, z - w - x)); x = Math.max(x, z + w); } gaps.push(Math.max(0, W / 2 - x)); return { val: s.use === 'road' ? gaps.filter(v => v > 2.4).reduce((t, v) => t + v, 0) : Math.max(...gaps) };
}
/** a piece of a paired truss is drawn twice, once on each side of its row */
const strands = (i: Inst, e: Seg): [number, number][] => { const u = spread(i, e.p), v = spread(i, e.q); return u || v ? [[-u, -v], [u, v]] : [[0, 0]]; };
/** struts, zigzags and section crosses that turn paired chords into one stiff beam */
function tieUp(b: B, segs: Seg[], I: Inst[], zs: (inst: number) => number[], S: (g: string) => Section, node: (c: Pt, z: number) => number, mid: (c: Pt) => boolean, road: (c: Pt) => boolean, cut: number, min: number): void {
  // a column under paired chords opens into a Y
  const arm = (c: Pt, k: number): Pt | null => { for (const e of segs) if (e.inst !== k && e.role === 'line' && Math.abs(e.q[1] - e.p[1]) > 1.2 * Math.abs(e.q[0] - e.p[0])) { const o = e.p === c ? e.q : e.q === c ? e.p : null; if (o && Math.hypot(o[0] - c[0], o[1] - c[1]) > min) return [c[0] + (o[0] - c[0]) * cut, c[1] + (o[1] - c[1]) * cut]; } return null; };
  I.forEach((i, k) => { const F = formOf(i.q); if (!F) return; const g = i.q.id + '.s', sec = S(g), mine = segs.filter(e => e.inst === k), pts = new Set(mine.flatMap(e => [e.p, e.q])), shared = new Set(segs.filter(e => e.inst !== k && e.role !== 'deck').flatMap(e => [e.p, e.q]));
    for (const z of zs(k)) { for (const c of pts) { const w = spread(i, c); if (!w || road(c)) continue; if (mid(c) || shared.has(c)) { const o = node(c, z); b.m(node(c, z - w), o, g, sec); b.m(o, node(c, z + w), g, sec); const y = arm(c, k); if (y) for (const d of [-w, w]) b.m(node(y, z), node(c, z + d), g, sec, { kind: 'truss' }); } else b.m(node(c, z - w), node(c, z + w), g, sec); }
      let t = 0, u = 0; for (const e of mine) { const w1 = spread(i, e.p), w2 = spread(i, e.q); if (e.role === 'rib' && w1 && w2 && !(road(e.p) && road(e.q))) { const o = t++ % 2 ? 1 : -1; b.m(node(e.p, z - o * w1), node(e.q, z + o * w2), g, sec, { kind: 'truss' }); } if (e.role === 'web' && i.q.form === 2 && w1 && w2 && (i.q.t ? upright(i, e) : u++ % 4 === 0)) b.m(node(e.p, z - w1), node(e.q, z + w2), g, sec, { kind: 'truss' }); } } });
}
/** a web piece square to the truss it belongs to */
const upright = (i: Inst, e: Seg) => { const L = spanOf(i) || 1, l = Math.hypot(e.q[0] - e.p[0], e.q[1] - e.p[1]) || 1; return Math.abs((i.b[0] - i.a[0]) * (e.q[0] - e.p[0]) + (i.b[1] - i.a[1]) * (e.q[1] - e.p[1])) < 0.12 * L * l; };
/** ties between the copies of the drawing: struts at the joints, crosses between them, frames in the section */
function brace(b: B, L: Lines, J: { segs: Seg[] }, I: Inst[], rows: number[][], zs: number[], how: number, xf: number, sec: Section, stand: Map<Pt, Part>, node: (c: Pt, z: number) => number, ok: (y: number, x: number) => boolean) {
  const by = new Map<number, Pt[]>(), done = new Set<string>(), strut = new Set<string>();
  L.joints.forEach(j => { if (!j.brace) return; const l = by.get(j.inst) ?? []; l.push(j.p); by.set(j.inst, l); });
  // joints that appeared where parts meet belong to the line as well
  J.segs.forEach(e => { if (e.role !== 'line') return; const l = by.get(e.inst); if (l) for (const c of [e.p, e.q]) if (!l.some(o => near(o, c, 0.05))) l.push(c); });
  const find = (c: Pt) => { for (const e of J.segs) { if (near(e.p, c, 0.05)) return e.p; if (near(e.q, c, 0.05)) return e.q; } return c; }, pairs = (k: number) => rows[k].slice(1).map((j, i) => [rows[k][i], j]), at = (k: number, c: Pt, j: number, to: number) => node(c, zs[j] + Math.sign(zs[to] - zs[j]) * spread(I[k], c)), free = (c: Pt) => ok(c[1], c[0]) && Math.abs(c[1]) > 0.05, tie = (k: number, c: Pt, j: number, o: number) => { const id = `${c[0].toFixed(2)},${c[1].toFixed(2)},${j}`; if (free(c) && !stand.has(c) && !strut.has(id)) { strut.add(id); b.m(at(k, c, j, o), at(k, c, o, j), 'lat', sec); } return id; };
  if (how) by.forEach((l, inst) => {
    const e = L.segs.find(x => x.inst === inst && x.role !== 'deck'); if (!e) return; const js = pairs(inst), P = l.map(find), dir = Math.abs(l.at(-1)![0] - l[0][0]) > Math.abs(l.at(-1)![1] - l[0][1]) ? 0 : 1; P.sort((a, c) => a[dir] - c[dir]);
    P.forEach((c, i) => { for (const [j, k] of js) { const id = tie(inst, c, j, k);
      if (how < 2 || i === 0) continue; const o = P[i - 1], mid = (o[1] + c[1]) / 2; if (o === c || !ok(o[1], o[0]) && !stand.has(o) && Math.abs(o[1]) > 0.05 || !ok(c[1], c[0]) && Math.abs(c[1]) > 0.05 || !ok(mid, (o[0] + c[0]) / 2) || (Math.abs(o[1]) < 0.05 && Math.abs(c[1]) < 0.05)) continue; const kx = `${id}|${o[0].toFixed(2)},${o[1].toFixed(2)}`; if (done.has(kx)) continue; done.add(kx); const dz = Math.abs(zs[k] - zs[j]), len = Math.hypot(c[0] - o[0], c[1] - o[1]); if (len > dz * 5) continue; b.m(at(inst, o, j, k), at(inst, c, k, j), 'lat', sec, { kind: 'truss' }); b.m(at(inst, o, k, j), at(inst, c, j, k), 'lat', sec, { kind: 'truss' }); } });
  });
  if (xf) I.forEach((q, k) => { if (q.q.k !== 'truss' || isHigh(q.q)) return; let u = 0; for (const e of J.segs) { if (e.inst !== k || e.role !== 'web' || !(q.q.t ? upright(q, e) : u++ % 4 === 0)) continue; for (const [i, j] of pairs(k)) { tie(k, e.p, i, j); tie(k, e.q, i, j); b.m(at(k, e.p, i, j), at(k, e.q, j, i), 'lat', sec, { kind: 'truss' }); b.m(at(k, e.q, i, j), at(k, e.p, j, i), 'lat', sec, { kind: 'truss' }); } } });
}
/** built-in pull for wires: enough to hold their share of the dead load, and for back stays enough to keep the tower upright */
function tension(s: Site, parts: Part[], p: P, segs: Seg[], dx: number[], w0: number, S: (g: string) => Section, gr: Grades, n: number): Map<number, number> {
  const out = new Map<number, number>(), h = s.L / 2, onRoad = (c: Pt) => Math.abs(c[1]) < 0.05 && Math.abs(c[0]) < h - 0.05, pull = new Map<string, { H: number }>(), key = (c: Pt) => `${c[0].toFixed(1)}`; void gr; void n;
  const beam = parts.find(q => q.k === 'beam' && !isColumn(q) && Math.abs(q.a[1]) < 0.05 && Math.abs(q.b[1]) < 0.05), sb = beam ? S(beam.id) : null, w = w0 + (sb ? sb.A * elastic(sb, gr).gam : 0), wires = segs.map((e, i) => ({ e, i, q: parts.find(q => q.id === e.id) })).filter(o => o.q?.k === 'wire' && o.e.role !== 'link'), I = instances(parts);
  const towers = I.filter(i => isColumn(i.q)), tower = (c: Pt) => towers.find(t => onSeg(c, { p: t.a, q: t.b }, 0.08) >= 0), lean = (c: Pt, H: number) => { const t = tower(c); if (!t) return; const base = Math.min(t.a[1], t.b[1]), top = Math.max(t.a[1], t.b[1]), k = key(t.a), o = pull.get(k) ?? { H: 0 }; void base; o.H += H * Math.max(0.05, c[1]) / Math.max(1, top); pull.set(k, o); };
  const held = [...new Set([-h, h, ...wires.filter(o => !(o.q!.f)).flatMap(o => [o.e.p, o.e.q]).filter(onRoad).map(c => c[0]), ...towers.filter(t => Math.min(t.a[1], t.b[1]) < 0.1 && Math.max(t.a[1], t.b[1]) > -0.1).map(t => t.a[0]).filter(x => Math.abs(x) < h)])].sort((a, b) => a - b), trib = (x: number) => { const i = held.findIndex(v => Math.abs(v - x) < 0.05); return i < 0 ? 0 : ((held[i + 1] ?? held[i]) - (held[i - 1] ?? held[i])) / 2; };
  // the hanging cables: H = wL² ÷ 8f
  const cab = new Map<number, number>(); for (const o of wires) if (o.q!.f) { const r = I[o.e.inst], L = Math.abs(r.b[0] - r.a[0]), linked = !!o.q!.link, cg = S(o.q!.id).A * 82; let H = cab.get(o.e.inst); if (H === undefined) { const load = linked ? w + cg : cg; H = load * L * L / 8 / o.q!.f! * (o.q!.pre ?? 100) / 100; cab.set(o.e.inst, H); const sl = (r.b[1] - r.a[1]) / L; void sl; lean(r.a, H * Math.sign(r.b[0] - r.a[0])); lean(r.b, H * Math.sign(r.a[0] - r.b[0])); } const l = Math.hypot(o.e.q[0] - o.e.p[0], o.e.q[1] - o.e.p[1]); out.set(o.i, H * l / Math.max(0.01, Math.abs(o.e.q[0] - o.e.p[0]))); }
  const cabH = segs.map((e, i) => ({ e, i, q: parts.find(q => q.id === e.id) })).filter(o => o.e.role === 'link' && o.q?.k === 'wire'); for (const o of cabH) out.set(o.i, w * p.a * (o.q!.pre ?? 100) / 100);
  const back: typeof wires = []; const share = new Map<number, number>(); for (const o of wires) if (!o.q!.f) { const c = onRoad(o.e.p) ? o.e.p : onRoad(o.e.q) ? o.e.q : null; if (c) share.set(Math.round(c[0] * 20), (share.get(Math.round(c[0] * 20)) ?? 0) + 1); }
  for (const o of wires) { if (o.q!.f) continue; const { p: a, q: b } = o.e, c = onRoad(a) ? a : onRoad(b) ? b : null, t = c === a ? b : a, pre = o.q!.pre ?? 0; if (!pre) { if (!c && (tower(a) || tower(b))) back.push(o); continue; } if (c && t[1] > 0.5) { const V = w * trib(c[0]) * pre / 100 / (share.get(Math.round(c[0] * 20)) ?? 1), l = Math.hypot(a[0] - b[0], a[1] - b[1]); out.set(o.i, V * l / t[1]); lean(t, V * (c[0] - t[0]) / t[1]); } else if (tower(a) || tower(b)) back.push(o); else out.set(o.i, S(o.q!.id).A * 1000e3 * 0.2 * pre / 100); }
  // back stays share what is left
  for (const o of back) { const { p: a, q: b } = o.e, [t, f] = a[1] > b[1] ? [a, b] : [b, a], T = tower(t); if (!T) continue; const u = pull.get(key(T.a)), dirx = Math.sign(f[0] - t[0]); if (!u || u.H * dirx >= 0) continue; const mates = back.filter(x => { const q = x.e.p[1] > x.e.q[1] ? [x.e.p, x.e.q] : [x.e.q, x.e.p]; return tower(q[0]) === T && Math.sign(q[1][0] - q[0][0]) === dirx; }).length, top = Math.max(T.a[1], T.b[1]), H = Math.abs(u.H) / mates * top / Math.max(1, t[1]), l = Math.hypot(a[0] - b[0], a[1] - b[1]); out.set(o.i, H * l / Math.max(0.5, Math.abs(a[0] - b[0]))); }
  return out;
}
function proportions(s: Site, parts: Part[], S: (g: string) => Section, span: number, kind: string): Model['props'] {
  const big = (k: PartKind) => parts.filter(q => q.k === k && !isColumn(q)).sort((a, b) => Math.abs(b.b[0] - b.a[0]) - Math.abs(a.b[0] - a.a[0]))[0];
  if (kind === 'arch' || kind === 'archroof') { const q = big('arch'), L = Math.abs(q.b[0] - q.a[0]) || 1; return [['Rise ÷ span', Math.abs(q.f ?? 0) / L, 0.13, 0.25], ['Span ÷ rib depth', L / S(q.id).h, s.fam === 'hall' ? 38 : 55, 140]]; }
  if (kind === 'truss' || kind === 'rooftruss') { const q = big('truss'); return [['Span ÷ depth', Math.max(span * (kind === 'truss' ? 1 : 0), Math.abs(q.b[0] - q.a[0])) / Math.abs(q.f || 1), 8, 16]]; }
  if (kind === 'suspension') { const q = parts.filter(x => x.k === 'wire' && x.f).sort((a, b) => spanOf(b) - spanOf(a))[0]; return [['Sag ÷ span', q.f! / spanOf(q), 0.085, 0.125]]; }
  if (kind === 'stayed') { const top = Math.max(...parts.filter(isColumn).map(q => Math.max(q.a[1], q.b[1]))), xs = instances(parts).filter(i => isColumn(i.q) && Math.max(i.a[1], i.b[1]) > 1).map(i => i.a[0]), m = xs.length > 1 ? Math.max(...xs) - Math.min(...xs) : s.L * 0.8; return [['Tower ÷ span', top / m, 0.18, 0.32]]; }
  const q = big('beam'); return q ? [['Span ÷ beam depth', (s.fam === 'hall' ? s.L : span) / S(q.id).h, 17, s.fam === 'hall' ? 55 : 32]] : [['Something to see', 1, 2, 3]];
}

// ---------------------------------------------------------------- halls: the drawing is one frame, repeated along the building
function hall(s: Site, parts: Part[], p: P, S: (g: string) => Section): Model {
  const b = new B(), h = s.L / 2, n = p.n, sp = s.W / (n - 1), zs = linspace(-s.W / 2, s.W / 2, n - 1), I = instances(parts), baseI = I.filter(i => i.q.k === 'base'), L = lines(s, parts, p), np = 2 * Math.max(2, Math.round(s.L / p.a / 2)), rx = linspace(-h, h, np);
  // the roof lies on whatever is highest
  const first = joinUp(L, baseI.map(i => i.a)), roofAt = (x: number): Pt | null => { let y = -1; for (const e of first.segs) { if (!e.solid) continue; const x0 = Math.min(e.p[0], e.q[0]), x1 = Math.max(e.p[0], e.q[0]); if (x < x0 - 0.02 || x > x1 + 0.02 || x1 - x0 < 0.05) { if (x1 - x0 < 0.05 && Math.abs(x - x0) < 0.05) y = Math.max(y, e.p[1], e.q[1]); continue; } y = Math.max(y, e.p[1] + (e.q[1] - e.p[1]) * (x - e.p[0]) / (e.q[0] - e.p[0])); } return y > s.H * 0.6 ? [x, y] : null; };
  const over = rx.map(roofAt), okR = over.filter((c): c is Pt => !!c), J = joinUp(L, [...baseI.map(i => i.a), ...okR]), stand = new Map<Pt, Part>(); baseI.forEach((i, k) => stand.set(J.bases[k], i.q)); const R = J.bases.slice(baseI.length); let c = 0; const roof: (Pt | null)[] = over.map(o => o ? R[c++] : null);
  const paired = new Map<Pt, number>(), cen = new Set<Pt>(stand.keys()); J.segs.forEach(e => { for (const c2 of [e.p, e.q]) { const w = spread(I[e.inst], c2); if (w) paired.set(c2, Math.max(w, paired.get(c2) ?? 0)); if (!formOf(I[e.inst].q)) cen.add(c2); } });
  const put = (q: Pt, z: number) => { const t = stand.get(q); return b.n(q[0], q[1], z, t ? (t.fix ? FIXED : PIN | 16) : 0); }, node = (q: Pt, k: number, side = k === 0 ? -1 : 1) => put(q, zs[k] + (cen.has(q) ? 0 : side * (paired.get(q) ?? 0))), tall = Math.max(s.H, ...okR.map(q => q[1])), q0 = qp(s, tall), sn = snowOf(s), low = lowIn(s, J.segs, S);
  zs.forEach((_, k) => {
    const t = k === 0 || k === n - 1 ? sp / 2 : sp;
    J.segs.forEach((e, i) => { for (const [o1, o2] of strands(I[e.inst], e)) { const u = put(e.p, zs[k] + o1), v = put(e.q, zs[k] + o2), sec = S(e.g), len = Math.hypot(e.q[0] - e.p[0], e.q[1] - e.p[1]), steep = e.role === 'line' && Math.abs(e.q[1] - e.p[1]) > 1.2 * Math.abs(e.q[0] - e.p[0]), pc = steep && len > 3 ? 2 : 1; if (u === v) continue; const mid = pc > 1 ? [u, b.n((e.p[0] + e.q[0]) / 2, (e.p[1] + e.q[1]) / 2, zs[k]), v] : [u, v]; for (let j = 0; j + 1 < mid.length; j++) { const kind = e.kind === 'cable' && sec.mat !== 'cable' ? 'truss' : e.kind, m = b.m(mid[j], mid[j + 1], e.g, sec, { kind, cont: e.role === 'web' || e.role === 'link' ? false : !(e.first && j === 0) || (e.role === 'rib' && i % 3 > 0), ...(steep ? { lb: len * 1.4, lbw: len / 2 } : e.role === 'line' ? { lb: Math.max(len, e.run / 3), lbw: len } : {}) });
      if (steep && Math.abs(Math.abs(e.p[0]) - h) < 0.6 && kind === 'beam') b.udl('W', m, [q0 * t * (e.p[0] < 0 ? 0.8 : 0.5), 0, 0]); } } });
    if (k < n - 1) for (let i = 0; i < roof.length; i++) { const r = roof[i]; if (!r) continue; const w0 = ((rx[i + 1] ?? rx[i]) - (rx[i - 1] ?? rx[i])) / 2, u = node(r, k, 1), v = node(r, k + 1, -1), m = b.m(u, v, 'purlin', S('purlin'), { kind: 'truss' }), x = r[0], w = w0 * sp / b.len(u, v); b.udl('G', m, [0, -0.5 * w, 0]); b.udl('S', m, [0, -sn * w, 0]); b.udl('Sh', m, [0, -sn * w * (x < -0.01 ? 1 : x > 0.01 ? 0.25 : 0.6), 0]); b.udl('W', m, [0, 0.65 * q0 * w, 0]); }
  });
  tieUp(b, J.segs, I, () => zs, S, put, q => cen.has(q), () => false, 0.5, 3);
  // stability along the building: crosses in the end bays
  const cols = I.filter(i => isColumn(i.q)).map(i => i.a[1] < i.b[1] ? [i.a, i.b] : [i.b, i.a]), near2 = (c2: Pt) => { for (const e of J.segs) { if (near(e.p, c2, 0.06)) return e.p; if (near(e.q, c2, 0.06)) return e.q; } return c2; }, X = (a: Pt, d: Pt, k: number) => { b.m(node(a, k, 1), node(d, k + 1, -1), 'brace', S('brace'), { kind: 'truss' }); b.m(node(d, k, 1), node(a, k + 1, -1), 'brace', S('brace'), { kind: 'truss' }); };
  for (let k = 0; k < n - 1; k++) { const br = k === 0 || k === n - 2 || (n > 8 && k === Math.floor(n / 2)); for (const [a, d] of cols) { const u = near2(a), v = near2(d); if (!roof.includes(v)) b.m(node(v, k, 1), node(v, k + 1, -1), 'brace', S('brace'), { kind: 'truss' }); if (br) X(u, v, k); const e = roof.find(q => q && Math.abs(q[0] - v[0]) < 0.7 && q[1] > v[1] + 0.3); if (br && e) X(v, e, k); } if (br) for (let i = 0; i + 1 < roof.length; i++) if (roof[i] && roof[i + 1]) X(roof[i]!, roof[i + 1]!, k);
    // a second layer of truss chords and ribs must not flap
    for (const j of L.joints) { const c2 = near2(j.p); if (!j.brace && br && !roof.includes(c2) && c2[1] > s.H * 0.5 && Math.abs(c2[0]) < h - 0.1 && !stand.has(c2) && Math.round(j.order * 4 + 1e-6) % 2 === 0 && Math.abs(j.order * 4 - Math.round(j.order * 4)) < 0.13) { let r: Pt | null = null, d = 1e9; for (const q of roof) if (q && Math.hypot(q[0] - c2[0], q[1] - c2[1]) < d) { d = Math.hypot(q[0] - c2[0], q[1] - c2[1]); r = q; } if (r && d > 0.2) X(c2, r, k); } } }
  const ends = [roof[0], roof.at(-1)].map(q => q ?? null); for (const id of ['S', 'Sh', 'W', 'Wz', 'G']) b.case(id); ends.forEach((e, i) => { if (!e || cols.some(([a, d]) => Math.abs(a[0] - e[0]) < 0.7 && Math.abs(d[0] - e[0]) < 0.7)) return; zs.forEach((_, k) => b.nodal('W', node(e, k), [q0 * tall * 0.5 * (k === 0 || k === n - 1 ? sp / 2 : sp) * (i ? 0.5 : 0.8), 0, 0])); });
  const rn = roof.filter((q): q is Pt => !!q); for (const k of [0, n - 1]) rn.forEach(q => b.nodal('Wz', node(q, k), [0, 0, 0.9 * q0 * s.L * tall * 0.55 / rn.length]));
  for (let k = 0; k < n - 1; k++) for (let i = 0; i + 1 < roof.length; i++) if (roof[i] && roof[i + 1]) b.panel([node(roof[i]!, k, k ? 1 : -1), node(roof[i + 1]!, k, k ? 1 : -1), node(roof[i + 1]!, k + 1, 1), node(roof[i]!, k + 1, 1)], 'metal');
  for (let k = 0; k < n - 1; k++) for (const e of ends) { if (!e) continue; const f = cols.find(([a, d]) => Math.abs(a[0] - e[0]) < 0.7 && a[1] < 0.5 && Math.abs(d[0] - e[0]) < 0.7); if (f) b.panel([node(near2(f[0]), k), node(e, k), node(e, k + 1), node(near2(f[0]), k + 1)], 'glass'); }
  const baseK: Model['baseK'] = new Map(), bases: BaseInfo[] = [], ex = new Map<string, number>(); for (const { q, a } of baseI) { const f = footing(s, a[0], 1, q.base); b.nodes.forEach((nd, i) => { if (nd.fix && near([nd.p[0], nd.p[1]], a, 0.05)) baseK.set(i, f.k); }); f.items.forEach(i => { if (i.eur) ex.set(i.label, (ex.get(i.label) ?? 0) + i.eur * n * 0.5); }); bases.push({ x: a[0], y: a[1], bed: 0, wet: 0, w: s.W, t: 1, method: f.id, h: 0.4 }); }
  const area = s.L * s.W; b.extras.push({ label: 'Roof and walls', eur: area * 62 + 2 * (s.L + s.W) * tall * 55, co2: area * 24 }); ex.forEach((eur, label) => b.extras.push({ label, eur, co2: eur * 0.25 }));
  const cover = rn.length / roof.length, Rn = [...new Set(rn.flatMap(q => zs.flatMap((_, k) => [node(q, k, -1), node(q, k, 1)])))], kind = kindOfParts(s, parts), eave = Math.max(s.H, Math.min(ends[0]?.[1] ?? s.H, ends[1]?.[1] ?? s.H)), free = Math.min(s.free ?? s.L * 0.8, s.L);
  let supp = 0, prev = -h; const cx = [...new Set(cols.filter(([a, d]) => a[1] < 0.5 && d[1] > s.H * 0.6).map(([a]) => a[0]))].sort((x, y) => x - y); for (const x of [...cx, h]) { supp = Math.max(supp, x - prev); prev = x; } const lim = (cx.length > 1 ? supp : s.L) / 250;
  return { nodes: b.nodes, mems: b.mems, cases: b.cases, panels: b.panels, extras: b.extras, alphaMin: 3, modes: 2, test: 'snow', area, props: proportions(s, parts, S, supp, kind), baseK, bases,
    combos: [{ id: 'snow', label: '1.35 dead + 1.5 snow', f: { G: 1.35, S: 1.5 }, uls: true, buck: true }, { id: 'half', label: '1.35 dead + 1.5 snow on one side', f: { G: 1.35, Sh: 1.5 }, uls: true, buck: true }, { id: 'swind', label: '1.35 dead + 1.5 wind + snow', f: { G: 1.35, W: 1.5, S: 0.75 }, uls: true }, { id: 'up', label: 'Dead + 1.5 wind uplift', f: { G: 1, W: 1.5 }, uls: true }, { id: 'gable', label: '1.35 dead + 1.5 wind on the gable', f: { G: 1.35, Wz: 1.5, S: 0.75 }, uls: true }, { id: 'live', label: 'Snow only, for deflection', f: { S: 1 }, uls: false }],
    checks: pr => { const d1 = maxAbs(pr.disp({ S: 1 }), Rn, 1), d0 = maxAbs(pr.disp({ W: 1 }), Rn, 0), l0 = eave / 150; return [{ id: 'cover', label: 'Roof covers the plan', val: cover * 100, lim: 100, unit: '%', r: cover > 0.999 ? 1 : 1 / Math.max(0.1, cover), dp: 0, more: true, hint: 'Something has to hold the roof over every metre, from wall to wall.' },
      { id: 'defl1S', label: 'Roof sag under snow', val: d1 * 1000, lim: lim * 1000, unit: 'mm', r: d1 / lim, dp: 0, hint: 'Limit is span / 250.' }, { id: 'defl0W', label: 'Sway in wind', val: d0 * 1000, lim: l0 * 1000, unit: 'mm', r: d0 / l0, dp: 0, hint: 'Limit is height / 150.' },
      { id: 'clear', label: 'Clear height', val: low, lim: s.H, unit: 'm', r: low > 0.05 ? s.H / low : 9.99, dp: 1, more: true, hint: `Nothing may stand or hang in the middle ${free.toFixed(0)} m below this height.` }]; } };
}
/** lowest thing over the part of the floor that has to stay free */
function lowIn(s: Site, segs: Seg[], S: (g: string) => Section): number { const z = Math.min(s.free ?? s.L * 0.8, s.L) / 2 - 0.05; let y = 99; for (const e of segs) { const [a, b] = e.p[0] < e.q[0] ? [e.p, e.q] : [e.q, e.p]; if (b[0] < -z || a[0] > z) continue; const at = (x: number) => b[0] - a[0] < 1e-6 ? Math.min(a[1], b[1]) : a[1] + (b[1] - a[1]) * (Math.max(a[0], Math.min(b[0], x)) - a[0]) / (b[0] - a[0]); y = Math.min(y, Math.min(at(-z), at(z), ...[a, b].filter(c => Math.abs(c[0]) <= z).map(c => c[1])) - (Math.abs(b[1] - a[1]) > b[0] - a[0] ? 0 : S(e.g).h / 2)); } return y === 99 ? 0 : Math.max(0, y); }

/** a joint has to stand on something: the support a new part needs at this end, if any */
export function needsBase(s: Site, parts: Part[], c: Pt): boolean { const g = groundOf(s), h = s.L / 2; if (s.fam === 'bridge' && Math.abs(Math.abs(c[0]) - h) < 0.05 && Math.abs(c[1]) < 0.05) return false; if (Math.abs(c[1] - standY(g, c[0])) > 0.06) return false; return !instances(parts).some(i => i.q.k === 'base' && near(i.a, c, 0.06)); }
export { footings };
/** every line of the drawing before it is cut, for the sheet */
export const outline = (s: Site, parts: Part[], p: P): Lines => lines(s, parts, { ...freeDefaults(s), ...p });
