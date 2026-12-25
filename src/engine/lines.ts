// Reading the results: follow a beam, chord or arch from end to end, sample its diagrams, and find where each value peaks.
import type { Model } from './model.ts'; import { STN, type Fem } from './fem.ts';
export type Quantity = 'util' | 'force' | 'shear' | 'bend' | 'sway' | 'buckle' | 'vibe';
export interface Line { mems: { i: number; rev: boolean; s: number; L: number }[]; L: number; g: string }
export interface Sample { s: number; v: number; lo: number; hi: number; i: number }
export interface Shape { util: ArrayLike<number>; buckShape: Float64Array | null; freq: { shape: Float64Array }[] }
/** pieces the sheet adds by itself */
export const isHelper = (g: string) => /^(cross|lat|purlin|brace|slab|bracing)$|\.[slp]$/.test(g);

/** the whole run of pieces that continue each other in the same part, through the given one. `any` follows other parts too, such as a column that changes size */
export function chain(M: Model, i0: number, any = false): Line {
  const g = M.mems[i0].g, at = new Map<number, number[]>(), len = (i: number) => { const p = M.nodes[M.mems[i].a].p, q = M.nodes[M.mems[i].b].p; return Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]); };
  M.mems.forEach((m, i) => { if ((!any && m.g !== g) || m.virt) return; for (const n of [m.a, m.b]) { const l = at.get(n); if (l) l.push(i); else at.set(n, [i]); } });
  const dir = (from: number, i: number) => { const m = M.mems[i], p = M.nodes[from].p, q = M.nodes[m.a === from ? m.b : m.a].p, L = len(i) || 1; return [0, 1, 2].map(k => (q[k] - p[k]) / L); }, used = new Set([i0]), walk = (n0: number, d0: number[]) => { const out: { i: number; from: number }[] = []; let n = n0, d = d0; for (; ;) { let best = -1, c = 0.8; for (const j of at.get(n) ?? []) { if (used.has(j)) continue; const e = dir(n, j), k = e[0] * d[0] + e[1] * d[1] + e[2] * d[2]; if (k > c) { c = k; best = j; } } if (best < 0) return out; used.add(best); out.push({ i: best, from: n }); d = dir(n, best); n = M.mems[best].a === n ? M.mems[best].b : M.mems[best].a; } };
  const m0 = M.mems[i0], fwd = walk(m0.b, dir(m0.a, i0)), back = walk(m0.a, dir(m0.b, i0)); let run = [...back.reverse().map(q => ({ i: q.i, rev: M.mems[q.i].a === q.from })), { i: i0, rev: false }, ...fwd.map(q => ({ i: q.i, rev: M.mems[q.i].b === q.from }))];
  const end = (r: { i: number; rev: boolean }, last: boolean) => M.nodes[r.rev === last ? M.mems[r.i].a : M.mems[r.i].b].p, A = end(run[0], false), Z = end(run.at(-1)!, true), up = Math.abs(Z[1] - A[1]) > Math.hypot(Z[0] - A[0], Z[2] - A[2]); if (up ? Z[1] < A[1] : Z[0] < A[0] - 1e-6 || (Math.abs(Z[0] - A[0]) < 1e-6 && Z[2] < A[2])) run = run.reverse().map(r => ({ i: r.i, rev: !r.rev }));
  let s = 0; const mems = run.map(r => { const L = len(r.i), o = { ...r, s, L }; s += L; return o; }); return { mems, L: s, g };
}
/** the direction in which a line moves most: 0 along, 1 up, 2 across */
const axis = (M: Model, l: Line, U: Float64Array) => { const m = [0, 0, 0]; for (const r of l.mems) for (const n of [M.mems[r.i].a, M.mems[r.i].b]) for (let k = 0; k < 3; k++) m[k] = Math.max(m[k], Math.abs(U[n * 6 + k])); return m[1] >= Math.max(m[0], m[2]) * 0.6 ? 1 : m[0] >= m[2] ? 0 : 2; };
/** values along a line, each with the range it covers over every strength case */
export function sample(M: Model, fem: Fem, res: Shape, l: Line, what: Quantity, combo: string, no = 0): Sample[] {
  const c = M.combos.find(q => q.id === combo) ?? M.combos[0], F = new Float64Array(STN * 6), out: Sample[] = [];
  if (what === 'util') { for (const r of l.mems) for (const s of [r.s, r.s + r.L]) out.push({ s, v: res.util[r.i] * 100, lo: 0, hi: res.util[r.i] * 100, i: r.i }); return out; }
  if (what === 'sway' || what === 'buckle' || what === 'vibe') { const U = what === 'sway' ? fem.combine(c.f) : what === 'buckle' ? res.buckShape : res.freq[no]?.shape ?? null; if (!U) return out; const k = axis(M, l, U); let big = 1e-12; if (what !== 'sway') for (const r of l.mems) for (const n of [M.mems[r.i].a, M.mems[r.i].b]) big = Math.max(big, Math.abs(U[n * 6 + k])); const f = what === 'sway' ? 1000 : 1 / big; l.mems.forEach((r, j) => { const m = M.mems[r.i], [a, b] = r.rev ? [m.b, m.a] : [m.a, m.b]; if (!j) out.push({ s: 0, v: U[a * 6 + k] * f, lo: 0, hi: 0, i: r.i }); out.push({ s: r.s + r.L, v: U[b * 6 + k] * f, lo: 0, hi: 0, i: r.i }); }); return out; }
  const o = what === 'force' ? 0 : what === 'shear' ? 1 : 5, all = [c, ...M.combos.filter(q => q.uls && q !== c)].map(q => ({ f: q.f, U: fem.combine(q.f), uls: q.uls }));
  for (const r of l.mems) { const mu = M.mems[r.i].mult ?? 1, sg = o === 1 && r.rev ? -1 : 1, rows = all.map(q => { fem.forces(r.i, q.U, q.f, F); return Array.from({ length: STN }, (_, k) => F[(r.rev ? STN - 1 - k : k) * 6 + o] * sg / mu); }); for (let k = 0; k < STN; k++) { const e = rows.filter((_, j) => all[j].uls).map(q => q[k]); out.push({ s: r.s + r.L * k / (STN - 1), v: rows[0][k], lo: Math.min(...e), hi: Math.max(...e), i: r.i }); } }
  return out;
}
/** the line that shows a movement best: the one that changes most from end to end */
export function telling(M: Model, fem: Fem, res: Shape, what: Quantity, combo: string, no = 0): number { const l = peaks(M, fem, res, 'sway', combo).filter(p => !isHelper(p.g)); let best = l[0]?.i ?? -1, d = 0; for (const p of l) { const v = sample(M, fem, res, chain(M, p.i, true), what, combo, no).map(q => q.v), w = v.length ? Math.max(...v) - Math.min(...v) : 0; if (w > d * 1.05) { d = w; best = p.i; } } return best; }
export interface Peak { g: string; v: number; i: number }
/** the largest value in each part, hardest first */
export function peaks(M: Model, fem: Fem, res: Shape, what: Quantity, combo: string): Peak[] {
  const c = M.combos.find(q => q.id === combo) ?? M.combos[0], U = what === 'buckle' ? res.buckShape : fem.combine(c.f), F = new Float64Array(STN * 6), by = new Map<string, Peak>(); if (!U) return [];
  M.mems.forEach((m, i) => { if (m.virt) return; let v = 0; if (what === 'util') v = res.util[i] * 100; else if (what === 'sway' || what === 'buckle' || what === 'vibe') { for (const n of [m.a, m.b]) v = Math.max(v, Math.hypot(U[n * 6], U[n * 6 + 1], U[n * 6 + 2]) * 1000); } else { fem.forces(i, U, c.f, F); const o = what === 'force' ? 0 : what === 'shear' ? 1 : 5; for (let k = 0; k < STN; k++) { const w = F[k * 6 + o] / (m.mult ?? 1); if (Math.abs(w) > Math.abs(v)) v = w; } } const was = by.get(m.g); if (!was || Math.abs(v) > Math.abs(was.v)) by.set(m.g, { g: m.g, v, i }); });
  return [...by.values()].sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
}
/** the load case a check is judged by, so that the picture shows the same thing as the number */
export function caseOf(M: Model, id: string): string { const pick = (k: string) => M.combos.filter(q => q.f[k]).sort((a, b) => Object.keys(a.f).length - Object.keys(b.f).length)[0]?.id; return (/^edrift/.test(id) ? M.combos.find(q => q.id === 'ex')?.id ?? pick('Ex') : /^(drift|side|lift|defl\dW)/.test(id) ? pick('W') : /Sh$/.test(id) ? pick('Sh') : /S$/.test(id) ? pick('S') : /^defl/.test(id) ? M.combos.find(q => q.id === 'live')?.id : undefined) ?? ''; }
export interface Rest { x: number; y: number; up: number; side: number; turn: number; n: number }
/** what each support has to hold, all rows together */
export function rests(M: Model, fem: Fem, combo: string): Rest[] { const c = M.combos.find(q => q.id === combo) ?? M.combos[0], by = new Map<string, Rest>(); for (const r of fem.reactions(fem.combine(c.f), c.f)) { const p = M.nodes[r.n].p, k = `${p[0].toFixed(1)},${p[1].toFixed(1)}`, o = by.get(k) ?? { x: p[0], y: p[1], up: 0, side: 0, turn: 0, n: 0 }; o.up += r.f[1]; o.side += r.f[0]; o.turn += r.m; o.n++; by.set(k, o); } return [...by.values()].sort((a, b) => a.x - b.x); }
