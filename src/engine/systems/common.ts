import { section, famSize, type Fam, type Section, type Grades } from '../sections.ts';
import { B, type Model, type V3, type Combo, type Check, type Probe } from '../model.ts';

export type SiteFam = 'bridge' | 'hall' | 'tower' | 'dome' | 'stadium';
export interface Site {
  fam: SiteFam; use: 'farm' | 'foot' | 'road' | 'rail' | 'hall' | 'office' | 'home' | 'dome' | 'stadium';
  /** main span, diameter or plot width, m */ L: number; /** deck width or building length */ W: number;
  /** storeys, or clear height inside */ H: number;
  qb: number; snow: number; ag: number; soil: string; env: string;
  /** bridges: structure allowed below the deck (m), ground level below it, piers allowed */ below?: number; depth?: number; maxPiers?: number;
  /** towers: floor area wanted, m² */ gfa?: number; /** roofs: column-free width wanted */ free?: number;
}
export interface ParamDef { k: string; label: string; min: number; max: number; step: number; unit?: string; def: number; opts?: string[]; needs?: (string | null)[]; hint?: string; dp?: number; need?: string }
export interface GroupDef { id: string; label: string; fams: Fam[]; f: Fam; i: number }
export type P = Record<string, number>;
export type SecOf = (g: string) => Section;
export interface System {
  id: string; name: string; fam: SiteFam; need?: string; blurb: string; how: string;
  params(s: Site): ParamDef[]; groups(s: Site, p: P): GroupDef[]; build(s: Site, p: P, S: SecOf, gr: Grades): Model;
}
/** smallest section of a family with at least this strong-axis modulus (m³) and area (m²) */
export function pick(f: Fam, W = 0, A = 0): number { for (let i = 0; i < famSize(f); i++) { const s = section(f, i); if (s.Ws >= W && s.A >= A) return i; } return famSize(f) - 1; }
/** a tube stocky enough for its length */ export const slim = (L: number) => { for (let i = 0; i < famSize('CHS'); i++) if (section('CHS', i).h >= L / 52) return i; return famSize('CHS') - 1; };
export const num = (k: string, label: string, min: number, max: number, step: number, def: number, unit = 'm', hint?: string, dp?: number): ParamDef => ({ k, label, min, max, step, unit, def: Math.min(max, Math.max(min, Math.round(def / step) * step)), hint, dp });
export const opt = (k: string, label: string, opts: string[], def = 0, needs?: (string | null)[], hint?: string): ParamDef => ({ k, label, min: 0, max: opts.length - 1, step: 1, def, opts, needs, hint });
export const maxAbs = (U: Float64Array, ns: number[], k: number) => { let m = 0; for (const n of ns) m = Math.max(m, Math.abs(U[n * 6 + k])); return m; };
export const VIRT = section('BOX', 9), VSTIFF = section('BOX', 20);

// ---------- bridges ----------
export const DECKS = ['Timber planks', 'Concrete slab', 'Orthotropic steel', 'Streamlined steel box'];
export function deckParam(s: Site, box = false): ParamDef {
  if (s.use === 'foot') return opt('deck', 'Deck', ['Timber planks', 'Concrete slab'], 0, undefined, 'Concrete is heavier, which costs steel but calms vibration.');
  if (s.use === 'rail') return opt('deck', 'Deck', ['Concrete trough', 'Orthotropic steel'], 0, undefined, 'Steel is lighter but dearer.');
  return opt('deck', 'Deck', box ? ['Concrete slab', 'Orthotropic steel', 'Streamlined steel box'] : ['Concrete slab', 'Orthotropic steel'], 0, undefined, box ? 'The streamlined box resists twisting, the cure for flutter.' : 'Steel is lighter but dearer.');
}
export function deckOf(s: Site, i: number, span: number) {
  const id = s.use === 'foot' ? i : i + 1, surf = s.use === 'road' ? 1.9 : s.use === 'rail' ? 5 : s.use === 'farm' ? 0.6 : 0.4;
  if (id === 0) { const t = Math.max(0.05, span / 32); return { id, g: t * 6 + surf, eur: 70 + 900 * t, co2: 60 * t, t, mat: 'timber' as const }; }
  if (id === 1) { const t = Math.min(0.55, Math.max(s.use === 'foot' ? 0.14 : 0.2, span / 24)); return { id, g: t * 25 + surf, eur: 40 + 430 * t, co2: 330 * t, t, mat: 'deck' as const }; }
  const h = 0.12 + span * 0.02; return id === 2 ? { id, g: 1.5 + span * 0.16 + surf * 0.6, eur: 470 + 28 * span, co2: 250 + 20 * span, t: h, mat: 'steel' as const } : { id, g: 2 + span * 0.18 + surf * 0.6, eur: 640 + 32 * span, co2: 330 + 24 * span, t: h, mat: 'steel' as const };
}
export const LIVE: Record<string, { q: number; T: number; defl: number }> = { farm: { q: 4, T: 180, defl: 300 }, foot: { q: 4.5, T: 0, defl: 350 }, road: { q: 5.5, T: 560, defl: 500 }, rail: { q: 17, T: 320, defl: 800 } };

/** Deck area loads carried by cross-beams (list of [x, members, tributary length, width]). */
export function loadCrossbeams(b: B, s: Site, xb: { x: number; ms: number[]; t: number; w: number }[], g: number) {
  const lv = LIVE[s.use], q = lv.q, near = (x: number) => { const o = [...xb].sort((a, c) => Math.abs(a.x - x) - Math.abs(c.x - x)); return o; };
  for (const c of xb) for (const m of c.ms) { b.udl('G', m, [0, -g * c.t, 0]); b.udl('Q', m, [0, -q * c.t, 0]); b.udl('Qh', m, [0, -q * c.t * (c.x < -1e-6 ? 1 : c.x > 1e-6 ? 0 : 0.5), 0]); }
  if (lv.T) for (const [id, x] of [['T', 0], ['Tq', -s.L / 4]] as const) { const o = near(x), k = Math.abs(o[0].x - x) < 1e-3 || !o[1] ? [o[0]] : [o[0], o[1]]; for (const c of k) for (const m of c.ms) b.udl(id, m, [0, -lv.T / k.length / c.w, 0]); }
  b.case('T'); b.case('Tq'); b.case('Qh');
}
export function windBridge(b: B, s: Site, deckN: number[], len: number, drag = 1) {
  b.mems.forEach((m, i) => { if (!m.virt) b.udl('W', i, [0, 0, s.qb * 1.35 * (m.sec.mat === 'cable' ? 0.9 : m.sec.fam === 'CHS' ? 0.7 : 1) * m.sec.h * 1.1]); });
  for (const n of deckN) b.nodal('W', n, [0, 0, s.qb * 1.8 * drag * len / deckN.length]);
}
export function bridgeModel(b: B, s: Site, deckN: number[], o: Partial<Model> & { span: number; props: Model['props']; defl?: number; damper?: number; checks2?: (p: Probe) => Check[]; lowest?: () => number }): Model {
  const lv = LIVE[s.use], tf = lv.T ? 1.5 : 0, combos: Combo[] = [
    { id: 'full', label: '1.35 dead + 1.5 traffic', f: { G: 1.35, Q: 1.5, T: tf }, uls: true, buck: true },
    { id: 'half', label: '1.35 dead + 1.5 traffic on one half', f: { G: 1.35, Qh: 1.5, Tq: tf }, uls: true, buck: true },
    { id: 'wind', label: '1.35 dead + 1.5 wind + traffic', f: { G: 1.35, W: 1.5, Q: 0.9 }, uls: true },
    { id: 'windo', label: 'Dead + 1.5 wind', f: { G: 1, W: 1.5 }, uls: true },
    { id: 'live', label: 'Traffic only, for deflection', f: { Q: 1, T: lv.T ? 1 : 0 }, uls: false },
    { id: 'dead', label: 'Dead load only', f: { G: 1 }, uls: false }];
  const lim = o.span / (o.defl ?? lv.defl);
  const checks = (p: Probe): Check[] => {
    const d = Math.max(maxAbs(p.disp({ Q: 1, T: 1 }), deckN, 1), maxAbs(p.disp({ Qh: 1, Tq: 1 }), deckN, 1)), out: Check[] = [
      { id: 'defl', label: 'Deflection under traffic', val: d * 1000, lim: lim * 1000, unit: 'mm', r: d / lim, dp: 0, hint: `Limit is span / ${o.defl ?? lv.defl}.` }];
    const dz = maxAbs(p.disp({ W: 1 }), deckN, 2), lz = s.L / 300; out.push({ id: 'side', label: 'Sideways sway in wind', val: dz * 1000, lim: lz * 1000, unit: 'mm', r: dz / lz, dp: 0, hint: 'Limit is span / 300.' });
    if (s.below !== undefined && s.below < 90) { const low = lowest(b, s); out.push({ id: 'clear', label: 'Depth below the deck', val: low, lim: s.below, unit: 'm', r: low / s.below, dp: 2, hint: 'Boats, trains or floods need the room underneath.' }); }
    if (s.use === 'foot') { const v = p.freq.find(q => q.kind === 'vertical' || q.kind === 'torsional')?.f ?? 9, l = o.damper ? 1.5 : 3, y = p.freq.find(q => q.kind === 'sway z')?.f ?? 9; out.push({ id: 'freq', label: 'Bounce frequency', val: v, lim: l, unit: 'Hz', r: l / v, dp: 2, more: true, hint: 'People walk at about 2 steps a second. Stay well above it, or fit a damper.' }, { id: 'lat', label: 'Sideways frequency', val: y, lim: 1.3, unit: 'Hz', r: 1.3 / y, dp: 2, more: true, hint: 'Crowds lock into a slow sideways sway, as on the Millennium Bridge.' }); }
    return [...out, ...(o.checks2?.(p) ?? [])];
  };
  const { checks2: _c, span: _s, defl: _d, damper: _p, lowest: _l, ...rest } = o;
  return { nodes: b.nodes, mems: b.mems, cases: b.cases, panels: b.panels, extras: b.extras, combos, alphaMin: 3, modes: s.use === 'foot' ? 5 : 3, checks, test: s.use === 'rail' ? 'train' : s.use === 'foot' ? 'crowd' : 'convoy', deckN, lane: { y: 0, x0: -s.L / 2, x1: s.L / 2, w: s.W }, area: s.L * s.W, fatigue: s.use === 'rail' ? 95 : undefined, ...rest };
}
function lowest(b: B, s: Site) { let y = 0; const zone = s.L * 0.42; for (const m of b.mems) { if (m.virt || m.g === 'pylon' || m.g === 'pier') continue; const p = b.nodes[m.a].p, q = b.nodes[m.b].p; if (Math.min(Math.abs(p[0]), Math.abs(q[0])) > zone) continue; const vert = Math.abs(p[1] - q[1]) > 0.8 * b.len(m.a, m.b); y = Math.min(y, Math.min(p[1], q[1]) - (vert ? 0 : m.sec.h / 2)); } return -y; }
/** in-plane bending stiffness the deck lends to each of its two edge members */
export const slabEI = (W: number, deckId: number) => 33e6 * 0.2 * W ** 3 / 24 * (deckId === 0 ? 0.04 : 1);
export const linspace = (a: number, b: number, n: number) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);

// ---------- buildings ----------
/** peak velocity pressure, suburban terrain, kN/m² */
export function qp(s: Site, z: number) { z = Math.max(5, z); const l = Math.log(z / 0.2), kr = 0.21; return s.qb * (kr * l) ** 2 * (1 + 7 / l); }
export type { V3 };
