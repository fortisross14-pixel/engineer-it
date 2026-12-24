import type { Site } from '../engine/systems/common.ts'; import { newScheme, buildModel, type Scheme } from '../engine/design.ts'; import { Fem } from '../engine/fem.ts'; import type { Model } from '../engine/model.ts'; import type { Outcome } from '../engine/worker.ts'; import type { Lab } from './knowledge.ts';
export const labSite = (l: Lab): Site => ({ qb: 0.42, snow: 0.8, ag: 0, soil: 'gravel', depth: 6, maxPiers: 0, ...l.site });
export function labScheme(l: Lab, v: number, site = labSite(l)): Scheme { const s = newScheme(site, l.sys, { steel: 'S355', conc: 'C50' }, 1, 'lab'), base = { ...s.p, ...l.p, [l.k]: l.vals[Math.floor(l.vals.length / 2)] }, sized = newScheme(site, l.sys, s.gr, 1, 'lab'); sized.p = base; return { ...sized, p: { ...base, [l.k]: v } }; }
/** the one number a lab is about */
export function measure(l: Lab, M: Model, r: Outcome, fem: Fem): number {
  const id = (k: string) => r.checks.find(c => c.id === k || c.id.startsWith(k))?.val ?? 0, c0 = M.combos[0].f, peak = (f: Record<string, number>, ns?: number[]) => { const U = fem.combine(f); let m = 0; for (const n of ns ?? M.nodes.map((_, i) => i)) m = Math.max(m, Math.abs(U[n * 6 + 1])); return m * 1000; };
  switch (l.metric) {
    case 'N:pull': { const U = fem.combine(c0); let m = 0; M.mems.forEach((q, i) => { if (q.g === 'pull') m = Math.max(m, Math.abs(fem.axial(i, U, c0.G ?? 0))); }); return m; }
    case 'thrust': return fem.reactions(fem.combine(c0), c0).filter(q => M.nodes[q.n].p[0] < 0).reduce((t, q) => t + q.f[0], 0);
    case 'defl': return l.k === 'net' ? peak({ Qh: 1 }, M.deckN) : id('defl'); case 'dead': return peak({ G: 1 }, M.deckN); case 'sway': return id('drift'); case 'acc': return id('acc'); case 'edrift': return id('edrift'); case 'alpha': return Math.min(99, r.alpha); case 'util': return r.maxU * 100; case 'freq': return r.freq.find(f => f.kind === 'vertical')?.f ?? r.freq[0]?.f ?? 0;
  } return 0;
}
export const labModel = (l: Lab, v: number) => { const site = labSite(l), s = labScheme(l, v, site); return { site, s, M: buildModel(site, s) }; };
