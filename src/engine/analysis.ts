import { Fem, Mechanism, STN } from './fem.ts';
import { rates, jointCost, type Grades } from './sections.ts';
import { checkMember, type Mode } from './member.ts';
import type { Model, Check, Combo, Probe } from './model.ts';

export interface Soil { id: string; label: string; v: number; h: number; up: number; m: number }
/** price per kN of service reaction */
export const SOILS: Record<string, Soil> = {
  rock: { id: 'rock', label: 'Rock', v: 3, h: 6, up: 26, m: 2 },
  gravel: { id: 'gravel', label: 'Dense gravel', v: 7, h: 26, up: 38, m: 5 },
  clay: { id: 'clay', label: 'Soft clay', v: 15, h: 60, up: 60, m: 11 },
};
export interface CostLine { label: string; eur: number }
export interface Prices { steel?: number; joint?: number; found?: number; cable?: number }
export interface Result {
  ok: true; fem: Fem; util: Float32Array; gov: Int8Array; mode: Mode[]; maxU: number; worst: number;
  groupU: Record<string, number>; checks: Check[]; pass: boolean; cost: number; lines: CostLine[]; mass: number; carbon: number;
  freq: { f: number; kind: string; shape: Float64Array }[]; alpha: number; buckShape: Float64Array | null; buckCombo: number; amp: number; work: number;
}
export interface Failed { ok: false; node: number }

export function analyse(M: Model, g: Grades, soil: Soil, pr: Prices = {}, opt: { modes?: boolean; buck?: boolean; alpha?: number } = {}): Result | Failed {
  let fem: Fem; try { fem = new Fem(M, g); } catch (e) { if (e instanceof Mechanism) return { ok: false, node: e.node }; throw e; }
  let alpha = opt.alpha ?? 999, buckShape: Float64Array | null = null, buckCombo = -1;
  if (opt.buck !== false) { alpha = 999; M.combos.forEach((c, i) => { if (!c.buck) return; const b = fem.buckle(c.f); if (b.alpha < alpha) { alpha = b.alpha; buckShape = b.shape; buckCombo = i; } }); }
  const amp = alpha < 10 ? 1 / (1 - 1 / Math.max(1.4, alpha)) : 1, nm = M.mems.length;
  const util = new Float32Array(nm), gov = new Int8Array(nm), mode: Mode[] = new Array(nm).fill('bending'), groupU: Record<string, number> = {};
  const F = new Float64Array(STN * 6);
  M.combos.forEach((c, ci) => {
    if (!c.uls) return; const U = fem.combine(c.f);
    M.mems.forEach((m, i) => { if (m.virt) return; fem.forces(i, U, c.f, F); const r = govern(M, i, fem.els[i].L, F, g, amp); if (r.u > util[i]) { util[i] = r.u; gov[i] = ci; mode[i] = r.mode; } });
  });
  let maxU = 0, worst = -1, vol = 0, volU = 0;
  M.mems.forEach((m, i) => { if (m.virt) return; if (util[i] > maxU) { maxU = util[i]; worst = i; } groupU[m.g] = Math.max(groupU[m.g] ?? 0, util[i]); const w = m.sec.A * fem.els[i].L * (m.mult ?? 1); vol += w; volU += w * Math.min(1, util[i]); });
  const freq = opt.modes === false || !M.modes ? [] : fem.modes(M.modes).map(q => ({ ...q, kind: classify(M, fem, q.shape) }));
  const { lines, cost, mass, carbon } = price(M, fem, g, soil, pr);
  const probe: Probe = { disp: f => fem.combine(f), freq, alpha, mass, reac: f => fem.reactions(fem.combine(f), f), N: (m, f) => fem.axial(m, fem.combine(f), f.G ?? 0) };
  const checks: Check[] = [{ id: 'str', label: 'Strength', val: maxU * 100, lim: 100, unit: '%', r: maxU, dp: 0, hint: 'The most stressed member, with load factors applied.' }];
  if (opt.buck !== false) checks.push({ id: 'stab', label: 'Stability factor', val: Math.min(alpha, 99), lim: M.alphaMin, unit: '×', r: M.alphaMin / alpha, dp: 1, more: true, hint: 'How many times the design load it takes to buckle the whole structure.' });
  if (M.fatigue) checks.push(fatigue(M, fem));
  checks.push(...M.checks(probe));
  return { ok: true, fem, util, gov, mode, maxU, worst, groupU, checks, pass: checks.every(c => c.info || c.r <= 1.0005), cost, lines, mass, carbon, freq, alpha, buckShape, buckCombo, amp, work: vol ? volU / vol : 0 };
}
/** worst station of a member */
export function govern(M: Model, i: number, L: number, F: Float64Array, g: Grades, amp: number, detail = false) {
  const m = M.mems[i], mu = m.mult ?? 1, lu = m.lump ?? 1, ls = (m.lb ?? L) / lu, lw = (m.lbw ?? m.lb ?? L) / lu;
  let best = { u: -1, mode: 'bending' as Mode, parts: [] as ReturnType<typeof checkMember>['parts'] }, at = 0;
  for (let s = 0; s < STN; s++) { const o = s * 6, r = checkMember(m.sec, g, F[o] / mu, Math.hypot(F[o + 1], F[o + 2]) / mu, F[o + 5] / mu / lu, (m.slab !== undefined ? 0 : F[o + 4] / mu / lu), ls, lw, amp); if (r.u > best.u) { best = r; at = s; } }
  if (detail) { const o = at * 6; best = checkMember(m.sec, g, F[o] / mu, Math.hypot(F[o + 1], F[o + 2]) / mu, F[o + 5] / mu / lu, (m.slab !== undefined ? 0 : F[o + 4] / mu / lu), ls, lw, amp, true); }
  return { ...best, at };
}
function fatigue(M: Model, fem: Fem): Check {
  const F = new Float64Array(STN * 6); let w = 0;
  for (const id of ['Q', 'Qh', 'T']) { if (!fem.U[id]) continue; const c = { [id]: 1 }; M.mems.forEach((m, i) => { if (m.virt || m.sec.mat !== 'steel') return; fem.forces(i, fem.U[id], c, F); for (let s = 0; s < STN; s++) w = Math.max(w, Math.abs(F[s * 6]) / m.sec.A + Math.abs(F[s * 6 + 5]) / (m.sec.Ws * (m.sec.comp?.W ?? 1)) + (m.slab !== undefined ? 0 : Math.abs(F[s * 6 + 4]) / m.sec.Ww)); }); }
  return { id: 'fat', label: 'Fatigue stress range', val: w / 1000, lim: M.fatigue!, unit: 'MPa', r: w / 1000 / M.fatigue!, dp: 0, hint: 'Stress swing each time a train passes. Thicker steel, not stronger steel, brings it down.' };
}
function classify(M: Model, fem: Fem, s: Float64Array): string {
  const e = [0, 0, 0]; let tw = 0, n = 0;
  M.nodes.forEach((nd, i) => { const m = fem.mass[i]; for (let k = 0; k < 3; k++) e[k] += m * s[i * 6 + k] ** 2; if (Math.abs(nd.p[2]) > 1e-3) { tw += m * s[i * 6 + 1] * Math.sign(nd.p[2]); n += m * Math.abs(s[i * 6 + 1]); } });
  // antisymmetric about the z = 0 plane at the same x: compare the two sides
  let sym = 0, anti = 0; const byX = new Map<string, number[]>();
  M.nodes.forEach((nd, i) => { if (Math.abs(nd.p[2]) < 1e-3) return; const k = `${Math.round(nd.p[0] * 50)},${Math.round(nd.p[1] * 50)},${Math.round(Math.abs(nd.p[2]) * 50)}`; const a = byX.get(k); if (a) a.push(i); else byX.set(k, [i]); });
  byX.forEach(a => { if (a.length === 2) { const u = s[a[0] * 6 + 1], v = s[a[1] * 6 + 1]; sym += (u + v) ** 2; anti += (u - v) ** 2; } });
  if (e[1] >= e[0] && e[1] >= e[2] * 0.5) return anti > sym * 1.5 ? 'torsional' : 'vertical';
  return e[0] > e[2] ? 'sway x' : 'sway z';
}
const ONE = { v: 1, h: 1, up: 1, m: 1 };
export function price(M: Model, fem: Fem, g: Grades, soil: Soil, pr: Prices) {
  const by: Record<string, number> = {}; let mass = 0, carbon = 0; const add = (k: string, v: number) => { by[k] = (by[k] ?? 0) + v; };
  M.mems.forEach((m, i) => {
    if (m.virt) return; const s = m.sec, mu = m.mult ?? 1, vol = s.A * fem.els[i].L * mu, r = rates(s, g), q = vol * r.m;
    const lab = s.mat === 'steel' ? 'Steelwork' : s.mat === 'cable' ? 'Cables' : s.mat === 'timber' ? 'Timber' : 'Concrete';
    add(lab, q * r.eur * (s.mat === 'steel' ? pr.steel ?? 1 : s.mat === 'cable' ? pr.cable ?? 1 : 1)); carbon += q * r.co2 / 1000; mass += vol * (s.mat === 'steel' ? 7.85 : s.mat === 'cable' ? 8.2 : s.mat === 'timber' ? 0.46 : 2.5);
    if (s.comp) add('Shear studs', 45 * fem.els[i].L * mu);
    if (!m.cont) add('Connections', 2 * jointCost(s) * mu * (pr.joint ?? 1));
  });
  // foundations: worst service reaction over all ULS combinations, divided back by ~1.4
  const worst = new Map<number, number>();
  for (const c of M.combos) { if (!c.uls) continue; for (const r of fem.reactions(fem.combine(c.f), c.f)) { const k = M.baseK?.get(r.n) ?? ONE, v = Math.max(0, r.f[1]) * soil.v * k.v + Math.max(0, -r.f[1]) * soil.up * k.up + Math.hypot(r.f[0], r.f[2]) * soil.h * k.h + r.m * soil.m * k.m; worst.set(r.n, Math.max(worst.get(r.n) ?? 0, v / 1.4)); } }
  let f = 0; worst.forEach(v => { f += v + 350; }); f *= pr.found ?? 1; add('Foundations', f); carbon += f * 0.0004;
  for (const e of M.extras) { add(e.label, e.eur); carbon += e.co2 / 1000; }
  const lines = Object.entries(by).map(([label, eur]) => ({ label, eur })).filter(l => l.eur > 0).sort((a, b) => b.eur - a.eur);
  return { lines, cost: lines.reduce((s, l) => s + l.eur, 0), mass, carbon };
}
export const comboById = (M: Model, id: string): Combo | undefined => M.combos.find(c => c.id === id);
