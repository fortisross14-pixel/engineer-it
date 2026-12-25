// What the pencil does: add, move and erase parts, with the supports and sizes that follow from it. No screen code here.
import type { Site, P } from './systems/common.ts'; import { section, famSize, rates, jointCost, type Fam, type Grades } from './sections.ts'; import { noEdits, type Scheme } from './design.ts';
import { type Part, type Pt, freeGroups, freeDefaults, needsBase, near, flip, onSeg, curve, isColumn, spanOf, lengthOf, instances, layout, rowsOf, wideOf, isHigh, suggest, famsFor, nameOf } from './free.ts'; import { groundOf, standY, footing, waterAt } from './ground.ts';
export const tidy = (p: Pt): Pt => [Math.round(p[0] * 1000) / 1000 + 0, Math.round(p[1] * 1000) / 1000 + 0];
const atEnd = (s: Site, c: Pt) => s.fam === 'bridge' && Math.abs(Math.abs(c[0]) - s.L / 2) < 0.05 && Math.abs(c[1]) < 0.05;
const nextId = (l: Part[]) => `p${1 + Math.max(0, ...l.map(q => +q.id.slice(1) || 0))}`;
/** sizes for every part: what was chosen before, or a sensible first guess */
export function withSizes(site: Site, s: Scheme): Scheme { const g = freeGroups(site, s.parts ?? [], { ...freeDefaults(site), ...s.p }); return { ...s, sec: Object.fromEntries(g.map(q => { const c = s.sec[q.id]; return [q.id, c && q.fams.includes(c.f) ? c : { f: q.f, i: q.i }]; })), edits: noEdits() }; }
/** a truss along the whole road works best when the cross-beams meet its joints */
export function meetJoints(site: Site, s: Scheme, q: Part): Scheme { return site.fam === 'bridge' && q.k === 'truss' && atEnd(site, q.a) && atEnd(site, q.b) ? { ...s, p: { ...s.p, a: +(site.L / Math.max(2, q.n ?? 8)).toFixed(3) } } : s; }
export function addPart(site: Site, s: Scheme, q: Omit<Part, 'id'>): { s: Scheme; id: string } {
  let parts = [...(s.parts ?? [])]; const id = nextId(parts), n: Part = { ...q, id, a: tidy(q.a), b: tidy(q.b) }, twin = parts.find(o => o.k === n.k && isColumn(o) === isColumn(n) && !!o.f === !!n.f); if (!n.mir) delete n.mir; parts.push(n);
  if (n.k !== 'base') parts = stand(site, parts, n); let r: Scheme = { ...s, parts }; if (twin) { const sec = { ...s.sec }; for (const k of ['', '.t', '.w', '.l', '.p', '.s']) if (sec[twin.id + k]) sec[id + k] = sec[twin.id + k]; r = { ...r, sec }; } r = meetJoints(site, r, n); return { s: withSizes(site, r), id };
}
/** put a support under every end that lands on the ground */
function stand(site: Site, parts: Part[], q: Part): Part[] { let l = parts; for (const c of [q.a, q.b]) if (needsBase(site, l, c)) l = [...l, { id: nextId(l), k: 'base', a: c, b: c, ...(q.mir && Math.abs(c[0]) > 0.05 ? { mir: true } : {}), fix: isColumn(q) && site.fam === 'bridge' }]; return l; }
const touched = (parts: Part[], b: Part) => { const I = instances(parts); return I.some(i => i.q.k !== 'base' && (near(i.a, b.a, 0.06) || near(i.b, b.a, 0.06))); };
export function removePart(site: Site, s: Scheme, id: string): Scheme { const was = s.parts ?? [], l = was.filter(q => q.id !== id); return withSizes(site, { ...s, parts: l.filter(q => q.k !== 'base' || !touched(was, q) || touched(l, q)) }); }
export function setPart(site: Site, s: Scheme, id: string, p: Partial<Part>): Scheme { const q = (s.parts ?? []).find(o => o.id === id); if (!q) return s; const n = { ...q, ...p }, r = { ...s, parts: s.parts!.map(o => o.id === id ? n : o) }; return withSizes(site, p.n && p.n !== q.n ? meetJoints(site, r, n) : r); }
const swap = (q: Part, f: (c: Pt) => Pt | null): Part => { const g = (c: Pt): Pt => { const d = f(c); if (d) return tidy(d); if (q.mir) { const e = f(flip(c)); if (e) return tidy(flip(e)); } return c; }, a = g(q.a), b = q.k === 'base' ? a : g(q.b); return a === q.a && b === q.b ? q : { ...q, a, b }; };
const settle = (site: Site, parts: Part[]) => { const g = groundOf(site); return parts.map(q => q.k === 'base' ? { ...q, a: tidy([q.a[0], standY(g, q.a[0])]), b: tidy([q.a[0], standY(g, q.a[0])]) } : q); };
/** drag one end. What is joined there comes along, except at A and B, where only this part lets go */
export function moveEnd(site: Site, s: Scheme, id: string, end: 'a' | 'b', to: Pt, alone = false): Scheme {
  const parts = s.parts ?? [], me = parts.find(q => q.id === id); if (!me) return s; const from = me[end], solo = alone || atEnd(site, from), t: Pt = me.mir && Math.abs(from[0]) < 0.05 && parts.some(q => q.mir && q.k !== 'base' && (near(q.a, from) || near(q.b, from))) && !solo ? [0, to[1]] : to;
  let l = parts.map(q => q.id === id ? { ...q, [end]: tidy(t), ...(q.k === 'base' ? { a: tidy(t), b: tidy(t) } : {}) } : solo && q.k !== 'base' ? q : swap(q, c => near(c, from, 0.05) ? t : null)); l = settle(site, l); const n = l.find(q => q.id === id)!; l = l.filter(q => q.k !== 'base' || !touched(parts, q) || touched(l, q)); l = stand(site, l, n); return withSizes(site, { ...s, parts: l });
}
/** slide a whole part. Whatever ends on it slides too */
export function movePart(site: Site, s: Scheme, id: string, dx: number, dy: number): Scheme {
  const parts = s.parts ?? [], q0 = parts.find(q => q.id === id); if (!q0) return s; const carrier = q0.k === 'base' ? parts.find(q => isColumn(q) && (near(q.a, q0.a, 0.06) || near(q.b, q0.a, 0.06))) : undefined, q = carrier ?? q0, g = groundOf(site);
  if (q.k !== 'base' && (atEnd(site, q.a) || atEnd(site, q.b))) return s; const onIt = (c: Pt) => !atEnd(site, c) && (near(c, q.a, 0.06) || near(c, q.b, 0.06) || (q.k === 'beam' && onSeg(c, { p: q.a, q: q.b }, 0.06) >= 0)), foot = (c: Pt) => Math.abs(c[1] - standY(g, c[0])) < 0.06, col = isColumn(q);
  const go = (c: Pt): Pt => { const x = c[0] + dx; return [x, foot(c) ? standY(g, x) : c[1] + (col ? 0 : dy)]; }; if (q.mir && (q.a[0] + dx) * q.a[0] < 0) return s;
  return withSizes(site, { ...s, parts: settle(site, parts.map(o => o.id === q.id ? { ...o, a: tidy(go(o.a)), b: tidy(go(o.b)) } : swap(o, c => onIt(c) ? go(c) : null))) });
}
export function setLength(site: Site, s: Scheme, id: string, L: number): Scheme { const q = (s.parts ?? []).find(o => o.id === id); if (!q || !(L > 0.2)) return s; const c = spanOf(q), up = isColumn(q) && q.b[1] < q.a[1], [f, t, end] = up ? [q.b, q.a, 'a' as const] : [q.a, q.b, 'b' as const]; return moveEnd(site, s, id, end, [f[0] + (t[0] - f[0]) * L / c, f[1] + (t[1] - f[1]) * L / c], true); }
export function copyPart(site: Site, s: Scheme, id: string): { s: Scheme; id: string } { const q = (s.parts ?? []).find(o => o.id === id)!, d = Math.max(1, Math.round(site.L / 12)), k = q.a[0] > 0 ? -1 : 1, g = groundOf(site), on = (c: Pt) => Math.abs(c[1] - standY(g, c[0])) < 0.06, mv = (c: Pt): Pt => [c[0] + d * k, on(c) ? standY(g, c[0] + d * k) : c[1]]; const { id: _, ...r } = q; void _; return addPart(site, s, { ...r, a: mv(q.a), b: mv(q.b) }); }

/** the usual shape of a new part between two points */
export function shapeOf(site: Site, k: Part['k'], a: Pt, b: Pt, hang = false): Pick<Part, 'f' | 'n' | 't' | 'link' | 'pre'> {
  const L = Math.max(0.1, Math.hypot(b[0] - a[0], b[1] - a[1])), br = site.fam === 'bridge', r = (v: number) => { const q = L > 60 ? 1 : L > 12 ? 0.5 : 0.25; return Math.max(q, Math.round(v / q) * q); };
  if (k === 'arch') { const y = (a[1] + b[1]) / 2, under = br && y < -1 ? -y - 0.8 : 0; return { f: under / L > 0.09 ? r(under) : r(L * (br ? 0.18 : 0.17)), link: br ? 1 : 0 }; }
  if (k === 'truss') { const f = r(L / (br ? 9 : 13)), n = Math.max(2, Math.min(16, 2 * Math.round(L / f / 2.4))); return { f, n, t: n > 6 ? 1 : 0 }; }
  if (k === 'wire') { if (hang) return { f: r(L * 0.1), link: br ? 1 : 0, pre: 100 }; const road = br && (Math.abs(a[1]) < 0.05 || Math.abs(b[1]) < 0.05); return { pre: road ? 80 : 0 }; } return {};
}
/** material and joints for one part in all its copies, before anything else */
export function quote(site: Site, s: Scheme, q: Part): { eur: number; t: number; L: number } {
  const p: P = { ...freeDefaults(site), ...s.p }, one = instances([q]).length, L = lengthOf(q); if (q.k === 'base') return { eur: footing(site, q.a[0], p.W ?? 1, q.base).eur * one, t: 0, L: 0 };
  const parts = (s.parts ?? []).some(o => o.id === q.id) ? s.parts! : [...(s.parts ?? []), q], n = site.fam === 'hall' ? p.n : rowsOf(site, parts, p, q).length; let eur = 0, t = 0;
  const add = (id: string, len: number, nodes: number) => { const c = s.sec[id] ?? suggest(site, q, p), x = section(c.f, c.i), r = rates(x, s.gr); eur += (x.A * len * r.m * r.eur + nodes * jointCost(x)) * n * one; t += x.A * len * (x.mat === 'steel' ? 7.85 : x.mat === 'cable' ? 8.2 : x.mat === 'timber' ? 0.46 : 2.5) * n * one; };
  if (q.k === 'truss') { const m = q.n ?? 8, f = Math.abs(q.f ?? 1); const up = (q.f ?? 1) > 0, two = (on: boolean) => q.form === 2 || (q.form === 1 && on) ? 2 : 1; add(q.id, L * two(!up), 2); add(q.id + '.t', L * two(up), 2); add(q.id + '.w', m * (q.form ? 4 : 2) * Math.hypot(f, L / m / 2), m * (q.form ? 8 : 4)); if (q.form) add(q.id + '.s', m * wideOf(q) * 2.6 * q.form, m * 4 * q.form); } else add(q.id, L, 2); return { eur, t, L };
}
export const inWater = (site: Site, parts: Part[]) => instances(parts).filter(i => i.q.k === 'base' && waterAt(groundOf(site), i.a[0]) > 0.05).length;
export function bigger(f: Fam, i: number, to: Fam): number { const was = section(f, i); let k = 0; while (k < famSize(to) - 1 && section(to, k).h < was.h) k++; return k; }
export { famsFor, nameOf, type Grades };

// ---------------------------------------------------------------- across: rows side by side
/** more or fewer rows. Parts that were told where to stand keep their place as well as they can */
export function setRows(site: Site, s: Scheme, n: number): Scheme {
  const d = freeDefaults(site), was = layout(site, s.parts ?? [], { ...d, ...s.p }).zs.length, p = Object.fromEntries(Object.entries(s.p).filter(([k]) => !/^t\d+$/.test(k))) as P; p.n = n; if (site.fam === 'hall') return withSizes(site, { ...s, p });
  const only = !(s.parts ?? []).some(q => q.k !== 'base' && !isHigh(q)), to = (j: number) => Math.round(j / Math.max(1, was - 1) * (n - 1)), parts = (s.parts ?? []).map(q => { if (q.k === 'base' || !q.z) return q; const edge = q.z.length === 2 && q.z[0] === 0 && q.z[1] === was - 1, all = q.z.length === was; const z = all ? Array.from({ length: n }, (_, j) => j) : edge ? [0, n - 1] : [...new Set(q.z.flatMap(j => [to(j), n - 1 - to(was - 1 - (was - 1 - j))]))].sort((a, b) => a - b); return { ...q, z }; });
  // when everything stands above the road, a new row has to be asked for by the parts themselves
  return withSizes(site, { ...s, p, parts: only && n > 2 && !parts.some(q => q.z) ? parts.map(q => q.k === 'base' ? q : { ...q, z: Array.from({ length: n }, (_, j) => j) }) : parts });
}
/** put a part in a row or take it out. Its mirror row follows, so the section stays balanced */
export function toggleRow(site: Site, s: Scheme, id: string, j: number): Scheme {
  const parts = s.parts ?? [], q = parts.find(o => o.id === id); if (!q || q.k === 'base') return s; const p = { ...freeDefaults(site), ...s.p }, n = Math.max(p.n, layout(site, parts, p).zs.length), now = rowsOf(site, parts, p, q, n), m = n - 1 - j, z = now.includes(j) ? now.filter(k => k !== j && k !== m) : [...new Set([...now, j, m])].sort((a, b) => a - b); if (!z.length) return s;
  return withSizes(site, { ...s, parts: parts.map(o => o.id === id ? { ...o, z } : o) });
}
/** slide a row across the road, its mirror row too */
export function moveRow(site: Site, s: Scheme, j: number, z: number): Scheme {
  const d = { ...freeDefaults(site), ...s.p }, { zs, above } = layout(site, s.parts ?? [], d), n = zs.length, W = d.W ?? site.W, m = n - 1 - j; if (j === m || (above && (j === 0 || m === 0))) return s; const lo = Math.min(j, m), k = -Math.abs(z), G = Math.max(0.6, ...(s.parts ?? []).map(q => q.form ? wideOf(q) + 0.3 : 0)), a = lo ? zs[lo - 1] + G : -W / 2 + 0.2, b = lo + 1 === m ? -G / 2 : lo + 1 === n - 1 - (lo + 1) ? -G : zs[lo + 1] - G; if (a > b) return s; const v = Math.round(Math.max(a, Math.min(b, k)) * 20) / 20;
  const out = [...zs]; out[lo] = v; out[n - 1 - lo] = -v; return { ...s, p: { ...s.p, ...Object.fromEntries(out.map((q, i) => [`t${i}`, +(q / (W / 2)).toFixed(4)])) }, edits: noEdits() };
}
export const evenRows = (site: Site, s: Scheme): Scheme => setRows(site, s, layout(site, s.parts ?? [], { ...freeDefaults(site), ...s.p }).zs.length);
