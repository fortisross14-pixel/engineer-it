// Loads that move, and pushing a design until it fails.
import { Fem, Mechanism, STN } from './fem.ts'; import { govern } from './analysis.ts'; import type { Mode } from './member.ts'; import type { Grades } from './sections.ts'; import type { Model, V3 } from './model.ts';
export interface Frames { n: number; /** per frame: 6 × nodes (moves and turns) */ d: Float32Array[]; x: number[]; peak: number; weight: number }
/** convoy (or train) crossing: displacement field at each step */
export function moving(M: Model, g: Grades, axles: { x: number; P: number }[], steps: number): Frames {
  const f = new Fem(M, g), dn = M.deckN!, xs = [...new Set(dn.map(n => Math.round(M.nodes[n].p[0] * 100) / 100))].sort((a, b) => a - b), at = new Map(xs.map(x => [x, dn.filter(n => Math.abs(M.nodes[n].p[0] - x) < 0.02)])), x0 = xs[0], x1 = xs[xs.length - 1], len = Math.max(...axles.map(a => a.x)), out: Frames = { n: steps, d: [], x: [], peak: 0, weight: axles.reduce((t, a) => t + a.P, 0) };
  for (let s = 0; s < steps; s++) {
    const head = x0 + (x1 - x0 + len) * s / (steps - 1), F = new Map<number, V3>(); const put = (x: number, P: number) => { const ns = at.get(x)!; for (const n of ns) { const o = F.get(n) ?? [0, 0, 0]; F.set(n, [0, o[1] - P / ns.length, 0]); } };
    for (const a of axles) { const x = head - a.x; if (x < x0 || x > x1) continue; let i = xs.findIndex(v => v >= x); if (i <= 0) i = 1; const t = (x - xs[i - 1]) / (xs[i] - xs[i - 1]); put(xs[i - 1], a.P * (1 - t)); put(xs[i], a.P * t); }
    const U = f.expand(f.K.solve(f.load('none', F))), d = Float32Array.from(U); for (const n of dn) out.peak = Math.max(out.peak, -d[n * 6 + 1]); out.d.push(d); out.x.push(head);
  } return out;
}
export interface Break { lam: number; first: { m: number; mode: Mode; lam: number } | null; events: { lam: number; ms: number[] }[]; how: 'members' | 'buckling'; combo: string; /** displacement at design load */ U: Float64Array }
/** Raise one design combination until the structure can carry no more. */
export function pushover(M: Model, g: Grades, alpha: number, amp: number, comboId: string): Break {
  const c = M.combos.find(q => q.id === comboId) ?? M.combos[0], dead = new Set(M.dead ?? []), events: Break['events'] = [], F = new Float64Array(STN * 6); let lam = 0, first: Break['first'] = null, U0: Float64Array = new Float64Array(0); const pre = M.mems.some(m => m.P0);
  for (let round = 0; round < 12; round++) {
    let f: Fem; try { f = new Fem(M, g, new Set(dead)); } catch (e) { if (e instanceof Mechanism) break; throw e; }
    const UG = f.combine({ G: 1 }), U = f.combine(c.f); if (!round) U0 = U; void UG;
    // utilisation at load factor L: dead load as built, everything else scaled (whole combination scaled when there is no pretension)
    const at = (L: number): [number, number, Mode] => { const q: Record<string, number> = {}; for (const id in c.f) q[id] = pre && id === 'G' ? 1 : c.f[id] * L; const u = f.combine(q); let w = 0, wi = -1, md: Mode = 'bending'; M.mems.forEach((m, i) => { if (m.virt || dead.has(i)) return; f.forces(i, u, q, F); const r = govern(M, i, f.els[i].L, F, g, amp); if (r.u > w) { w = r.u; wi = i; md = r.mode; } }); return [w, wi, md]; };
    let lo = Math.max(lam, 0.3), hi = lo; const now = at(lo); let hit = now; if (now[0] < 1) { while (hit[0] < 1 && hi < 12) { lo = hi; hi *= 1.35; hit = at(hi); } if (hit[0] < 1) break; for (let k = 0; k < 7; k++) { const mid = (lo + hi) / 2, r = at(mid); if (r[0] >= 1) { hi = mid; hit = r; } else lo = mid; } lam = hi; }
    if (alpha < lam) { return { lam: alpha, first, events, how: 'buckling', combo: c.label, U: U0 }; }
    if (!first) first = { m: hit[1], mode: hit[2], lam }; const key = (i: number) => { const p = M.nodes[M.mems[i].a].p, q = M.nodes[M.mems[i].b].p; return `${M.mems[i].g}${(Math.abs(p[0] + q[0])).toFixed(1)},${(p[1] + q[1]).toFixed(1)},${Math.abs(p[2] + q[2]).toFixed(1)}`; }, k0 = key(hit[1]), ms = M.mems.map((_, i) => i).filter(i => !M.mems[i].virt && !dead.has(i) && M.mems[i].g === M.mems[hit[1]].g && key(i) === k0).slice(0, 2);
    ms.forEach(i => dead.add(i)); events.push({ lam, ms }); if (events.length > 2 && lam > first.lam * 1.02 && round > 8) break;
  }
  return { lam: Math.max(lam, first?.lam ?? 0), first, events, how: 'members', combo: c.label, U: U0 };
}
