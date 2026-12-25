// Ready sketches: the known structures, laid out for a site with ordinary parts that can all be changed. Also the seeds for the reference designs.
import type { Site, P } from './systems/common.ts'; import type { Part, Pt } from './free.ts'; import { freeDefaults } from './free.ts'; import { groundOf, groundY, standY } from './ground.ts';
export interface Sketch { parts: Part[]; p: P }
export type Knobs = Record<string, number>;
const r = (v: number, k = 0.5) => Math.round(v / k) * k;
/** numbers each sketch can be tried with, first one is the usual choice */
export const KNOBS: Record<string, (s: Site) => Record<string, number[]>> = {
  girder: s => ({ n: [s.W < 4 ? 2 : Math.max(2, Math.round(s.W / 2.6)), 2, 3, 4], piers: [0, 1, 2], a: [0] }),
  truss: s => ({ pos: s.below && s.below < 3 ? [0] : [0, 1], d: [9, 7, 11, 13], n: [8, 6, 10, 12], piers: [0, 1] }),
  arch: s => ({ kind: s.env === 'gorge' ? [1, 0] : [0, 1], f: [6, 5, 7.5], n: [10, 8, 14], net: [0, 1], ...(s.env === 'gorge' ? { foot: [68, 74, 62] } : {}) }),
  stayed: s => s.L > 320 ? { h: [0.24, 0.2, 0.3], n: [0, 1, -1], in: [0.18, 0.1, 0.24], pre: [80, 95] } : { h: [0.24, 0.2, 0.3], n: [1, 0, -1], in: [0.24, 0.18, 0.1], pre: [95, 80] }, suspension: () => ({ sag: [10, 9, 11.5], in: [0, 0.12], a: [0, 1] }),
  portal: () => ({ pitch: [6, 10, 3], n: [0, 1, 2], fix: [0, 1] }), rooftruss: () => ({ d: [14, 11, 17], m: [10, 8, 12], n: [0, 1, 2], fix: [1, 0] }), archroof: () => ({ f: [0.17, 0.13, 0.22], n: [0, 1, 2], fix: [1, 0], tie: [1, 0] }),
};
export const ideasFor = (s: Site): string[] => s.fam === 'hall' ? ['portal', 'rooftruss', 'archroof'] : ['girder', 'truss', 'arch', ...(s.L >= 70 ? ['stayed'] : []), ...(s.L >= 250 ? ['suspension'] : [])];
export function sketch(s: Site, id: string, k: Knobs = {}): Sketch {
  const K: Knobs = { ...Object.fromEntries(Object.entries(KNOBS[id](s)).map(([q, v]) => [q, v[0]])), ...k }, p = freeDefaults(s), h = s.L / 2, g = groundOf(s), parts: Part[] = [], id2 = () => `p${parts.length + 1}`, add = (q: Omit<Part, 'id'>) => { parts.push({ ...q, id: id2() }); }, G = (x: number): Pt => [x, standY(g, x)], base = (x: number, fix = false) => add({ k: 'base', a: G(x), b: G(x), mir: Math.abs(x) > 0.01, fix });
  if (s.fam === 'bridge') {
    /** a spot on dry land inside the gap, as far out as is useful */ const dry = g.wet ? Math.max(g.wet[1] + 0.8, h * 0.4) : h * 0.4, col = (x: number) => { base(x, true); add({ k: 'beam', a: G(x), b: [x, 0], mir: Math.abs(x) > 0.01 }); };
    if (id === 'girder') { p.n = K.n; add({ k: 'beam', a: [-h, 0], b: [h, 0] }); if (K.piers === 1) col(0); if (K.piers === 2) col(r(dry)); p.a = Math.max(p.a, r(s.L / 8)); }
    if (id === 'truss') { const n = K.n, L = s.L; p.a = L / n; const f = r(L / (K.piers ? 1.7 : 1) / K.d, 0.25); add({ k: 'truss', a: [-h, 0], b: [h, 0], f: K.pos ? -f : Math.max(f, 1.2), n, t: K.pos ? 0 : n > 6 ? 1 : 0 }); if (K.piers) col(r(dry)); }
    if (id === 'arch') { const n = K.n; p.a = s.L / n; if (K.kind === 0) { add({ k: 'arch', a: [-h, 0], b: [h, 0], f: r(s.L / K.f), link: K.net ? 2 : 1 }); add({ k: 'beam', a: [-h, 0], b: [h, 0] }); } else { const x = s.env === 'gorge' ? r(h * K.foot / 100) : r(h * 0.96), y = groundY(g, -x); base(-x); add({ k: 'arch', a: [-x, y], b: [x, y], f: Math.max(1, r(-y - 1.2)), link: 1 }); add({ k: 'beam', a: [-h, 0], b: [h, 0] }); } }
    if (id === 'stayed') { const t = r(h * (1 - 2 * K.in), 1), H = r(2 * t * K.h, 1), m = Math.max(2, Math.round(t / (s.L > 250 ? 18 : 12)) + K.n), sp = t / (m + 0.5); if (s.L > 250) p.deck = 2; base(-t, true); add({ k: 'beam', a: G(-t), b: [-t, H], mir: true }); add({ k: 'beam', a: [-h, 0], b: [h, 0] }); p.a = s.L / Math.max(4, Math.round(s.L / Math.min(sp, 20))); const an = h + Math.max(6, t - (h - t)) * 0.45; base(-an);
      for (let i = 1; i <= m; i++) { const y = r(H * (1 - 0.1 * (m - i) / m * 2), 0.5), xi = -t + i * sp, xo = -t - i * sp; add({ k: 'wire', a: [-t, y], b: [r(xi, p.a / 2) || -0.5 * p.a, 0], mir: true, pre: K.pre }); if (xo > -h + sp * 0.4) add({ k: 'wire', a: [-t, y], b: [xo, 0], mir: true, pre: K.pre }); } add({ k: 'wire', a: [-t, H], b: G(-an), mir: true, pre: 0 }); if (m > 3) add({ k: 'wire', a: [-t, r(H * 0.92)], b: G(-an), mir: true, pre: 0 }); }
    if (id === 'suspension') { const x = r(h * (1 - 2 * K.in) + (K.in ? 0 : 4), 1), sag = r(2 * x / K.sag), top = sag + 3, an = x + r(2 * x * 0.24, 1); p.deck = 2; p.a = s.L / (2 * Math.round(s.L / (K.a ? 16 : 22) / 2)); base(-x, true); base(-an); add({ k: 'beam', a: G(-x), b: [-x, top], mir: true }); add({ k: 'beam', a: [-h, 0], b: [h, 0] }); add({ k: 'wire', a: [-x, top], b: [x, top], f: sag, link: 1, pre: 100 }); add({ k: 'wire', a: [-x, top], b: G(-an), mir: true, pre: 0 }); }
    return { parts, p };
  }
  p.n = Math.max(3, p.n + (K.n ?? 0)); const H = s.H + (id === 'portal' ? 0.6 : 0.4); base(-h, !!K.fix); add({ k: 'beam', a: [-h, 0], b: [-h, H], mir: true });
  if (id === 'portal') add({ k: 'beam', a: [-h, H], b: [0, r(H + h * Math.tan(K.pitch * Math.PI / 180), 0.1)], mir: true });
  if (id === 'rooftruss') { add({ k: 'truss', a: [-h, H], b: [h, H], f: r(s.L / K.d, 0.25), n: K.m, t: 1, sq: true}); p.a = Math.max(1.5, s.L / K.m); }
  if (id === 'archroof') { add({ k: 'arch', a: [-h, H], b: [h, H], f: r(s.L * K.f), link: K.tie ? 1 : 0 }); add({ k: 'beam', a: [-h, H], b: [h, H] }); }
  return { parts, p };
}
