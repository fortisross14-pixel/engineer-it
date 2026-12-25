// The ground a project stands on, and what it takes to put a foundation in it. Used by the drawing sheet, the 3D world and the price.
import type { Site } from './systems/common.ts';
export interface Ground {
  /** surface (or bed) from A to B, x from left to right */ pts: [number, number][];
  /** water between these two x, at this level */ wet: [number, number] | null; wy: number;
  /** a clear opening boats or floods need: this wide, up to this level */ nav: { w: number; top: number; boats: boolean } | null;
}
const cache = new Map<string, Ground>();
export function groundOf(s: Site): Ground {
  const key = [s.fam, s.env, s.L, s.depth, s.below].join(), hit = cache.get(key); if (hit) return hit;
  let g: Ground;
  if (s.fam !== 'bridge') g = { pts: [[-1e4, 0], [1e4, 0]], wet: null, wy: -1e9, nav: null };
  else {
    const h = s.L / 2, D = s.depth ?? 5, r = (v: number, k = 2) => Math.round(v * k) / k; let half: number, bed: number, left: [number, number][];
    switch (s.env) {
      case 'canal': half = r(s.L * 0.27); bed = D + 2.4; left = [[-h, 0], [-h + 0.3, -0.8], [-h + D * 0.45, -D + 0.6], [-half - 0.5, -D + 0.6], [-half, -bed]]; break;
      case 'gorge': half = r(Math.max(2.5, s.L * 0.06)); bed = D + 1; left = [[-h, 0], [-h * 0.93, -D * 0.1], [-h * 0.74, -D * 0.36], [-h * 0.62, -D * 0.4], [-h * 0.34, -D * 0.86], [-half, -D + 0.1], [-half * 0.5, -bed]]; break;
      case 'harbour': half = r(s.L * 0.4); bed = D + 8; left = [[-h, 0], [-h + 0.8, -2], [-h + D * 0.55, -D + 2.2], [-half - 1.5, -D + 2.2], [-half, -bed]]; break;
      case 'estuary': half = r(s.L * 0.43); bed = D + 16; left = [[-h, 0], [Math.min(-h + D * 0.7, -half - D * 0.15), -D * 0.7], [-half, -D], [-half * 0.72, -D - 4], [-half * 0.5, -D - 6], [-half * 0.3, -bed]]; break;
      case 'strait': half = r(s.L * 0.47); bed = D + 45; left = [[-h, 0], [-half, -D], [-half * 0.86, -D - 9], [-half * 0.76, -D - 14], [-half * 0.55, -bed]]; break;
      case 'river': half = r(s.L * 0.29); bed = D + 2.8; left = [[-h, 0], [-h + 0.4, -0.6], [-h + D * 0.9, -D + 0.9], [-half - 0.6, -D + 0.7], [-half + D * 0.25, -bed]]; break;
      default: half = r(s.L * 0.2, 4); bed = D + 0.7; left = [[-h, 0], [-h + 0.3, -0.5], [-half, -D], [-half * 0.6, -bed]];
    }
    const nw = { canal: 0.22, harbour: 0.36, estuary: 0.42, strait: 0.55, river: 0.24 }[s.env], low = s.below !== undefined && s.below < 90;
    g = { pts: [[-1e4, 0], ...left, ...left.map(([x, y]) => [-x, y] as [number, number]).reverse(), [1e4, 0]], wet: [-half, half], wy: -D, nav: low ? { w: nw ? Math.max(4, r(s.L * nw)) : r(half), top: -s.below!, boats: !!nw } : null };
  }
  cache.set(key, g); return g;
}
/** level of the ground, or of the bed under water */
export function groundY(g: Ground, x: number): number { const p = g.pts; let i = 1; while (i < p.length - 1 && p[i][0] < x) i++; const [a, y0] = p[i - 1], [b, y1] = p[i]; return b - a < 1e-9 ? y1 : y0 + (y1 - y0) * Math.max(0, Math.min(1, (x - a) / (b - a))); }
export const waterAt = (g: Ground, x: number) => g.wet && x > g.wet[0] && x < g.wet[1] ? Math.max(0, g.wy - groundY(g, x)) : 0;
/** where a structure can stand: the ground itself, or the top of a pier block that rises out of the water */
export const standY = (g: Ground, x: number) => waterAt(g, x) > 0.05 ? g.wy + 0.5 : groundY(g, x);

export type Method = 'pad' | 'pile' | 'coffer' | 'divert' | 'caisson' | 'barge';
export interface Footing { id: Method; name: string; text: string; /** why it cannot be used here */ no?: string; items: { label: string; eur: number }[]; eur: number; /** how the ground price changes: down, sideways, pulling up, turning */ k: { v: number; h: number; up: number; m: number }; /** width of river closed while building, and for good */ shut: number; pier: number; word: string }
const K = (v: number, h: number, up: number, m: number) => ({ v, h, up, m });
/** the ways to build a foundation at x for a structure this wide, with what each one costs before any load is on it */
export function footings(s: Site, x: number, W: number): Footing[] {
  const g = groundOf(s), d = waterAt(g, x), soft = s.soil === 'clay', rock = s.soil === 'rock', br = s.fam === 'bridge', wide = br ? W : 1, y = groundY(g, x);
  const out: Footing[] = [], add = (f: Omit<Footing, 'eur'>) => out.push({ ...f, items: f.items.map(i => ({ ...i, eur: Math.round(i.eur / 100) * 100 })), eur: f.items.reduce((t, i) => t + Math.round(i.eur / 100) * 100, 0) });
  if (d <= 0.05) {
    const slope = br ? Math.abs(groundY(g, x + 1) - groundY(g, x - 1)) / 2 : 0, dig = br ? 300 * wide * (1 + Math.min(2, slope) * 1.5) + (y < -8 ? 900 * Math.min(40, -y) : 0) : 0;
    add({ id: 'pad', name: 'Spread footing', text: 'A concrete slab that spreads the load on the ground.', items: [{ label: 'Digging and access', eur: dig }], k: K(1, 1, 1, 1), shut: 0, pier: 0, word: 'footing' });
    add({ id: 'pile', name: 'Piles', text: 'Long columns that reach firmer ground.', no: rock ? 'Not needed on rock' : undefined, items: [{ label: 'Digging and access', eur: dig }, { label: 'Piling rig', eur: br ? 9000 + 900 * wide : 2200 }], k: soft ? K(0.55, 0.4, 0.4, 0.4) : K(0.9, 0.7, 0.55, 0.6), shut: 0, pier: 0, word: 'piles' }); return out;
  }
  const flow = s.env === 'strait' || s.env === 'estuary' ? 1.6 : s.env === 'river' || s.env === 'harbour' ? 1.25 : 1, t = Math.max(1, Math.min(9, 0.7 + s.L / 90)), len = wide + 1.5, ww = g.wet![1] - g.wet![0], pier = { label: 'Pier base in the water', eur: 520 * t * len * (d + 1.8) }, armour = { label: 'Rock against scour', eur: (900 + 140 * len) * flow * (0.6 + d * 0.25) }, boat = { label: 'Work barge and crane', eur: d < 1.2 ? 0 : 9000 + 1100 * Math.min(d, 30) * flow }, P = 2 * (len + 3 + t + 3), sheet = (n: number) => 330 * P * (n * 1.7 + 2.5);
  const small = ww <= 18 && d <= 3;
  add({ id: 'coffer', name: 'Cofferdam', text: 'A ring of steel sheets, pumped dry, so you can work on the bed.', no: d > 10 ? `Too deep, the limit is 10 m and this is ${d.toFixed(0)} m` : undefined, items: [{ label: 'Steel sheet ring', eur: sheet(d) }, { label: 'Pumping it dry', eur: (1800 + 1500 * d) * flow }, boat, pier, armour], k: K(1, 1, 1, 1), shut: t + 3, pier: t, word: 'cofferdam' });
  add({ id: 'divert', name: 'Turn the river aside', text: 'Dam it on both sides and lead the water around the site.', no: small ? undefined : 'Too much water to lead around', items: [{ label: 'Bypass channel', eur: 420 * ww * (d + 1) ** 1.4 + 3000 }, { label: 'Two earth dams', eur: 700 * ww * d }, pier, armour], k: K(1, 1, 1, 1), shut: 0, pier: t, word: 'diversion' });
  add({ id: 'caisson', name: 'Caisson', text: 'A concrete box floated out and sunk to the bed.', no: d < 4 ? 'Not enough water to float it' : undefined, items: [{ label: 'Caisson, floated and sunk', eur: 90000 + 1500 * t * len * (d + 5) }, { label: 'Tugs and divers', eur: (26000 + 1400 * d) * flow }, armour], k: K(0.8, 0.7, 0.6, 0.6), shut: t + 2, pier: t + 1, word: 'caisson' });
  add({ id: 'barge', name: 'Piles from a barge', text: 'Steel piles driven through the water. No dry pit, but poor against sideways push.', no: rock ? 'Piles cannot be driven into rock' : d > 28 ? 'Too deep for the piling barge' : undefined, items: [{ label: 'Piling barge', eur: 16000 + 900 * d }, { label: 'Steel piles', eur: (2 + len / 2.5) * (d + 14) * 620 }, { ...pier, eur: 520 * t * len * 1.6 }, { ...armour, eur: armour.eur * 0.5 }], k: K(0.8, 2.6, 0.6, 2), shut: 1.5, pier: t * 0.7, word: 'bargepiles' });
  return out;
}
export function footing(s: Site, x: number, W: number, id?: string): Footing { const l = footings(s, x, W); return l.find(f => f.id === id && !f.no) ?? l.filter(f => !f.no).sort((a, b) => a.eur - b.eur)[0] ?? l[0]; }
