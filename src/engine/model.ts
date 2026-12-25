import type { Section } from './sections.ts';
export type V3 = [number, number, number];
export interface Nd { p: V3; fix: number }
/** fix bits: 1 x, 2 y, 4 z, 8 rx, 16 ry, 32 rz */
export const PIN = 7, FIXED = 63, ROLLX = 6, VERT = 2;
export interface Mem {
  a: number; b: number; g: string; sec: Section; kind: 'beam' | 'truss' | 'cable';
  /** direction of the section's height */ up: V3;
  /** buckling length, strong and weak axis (defaults to the element length) */ lb?: number; lbw?: number;
  /** built-in tension, kN */ P0?: number;
  /** stiffness only: no weight, cost, check or drawing */ virt?: boolean;
  /** identical members lumped in one element */ mult?: number;
  /** storeys lumped in one column element */ lump?: number;
  /** in-plane stiffness of the deck slab this member is fixed to (kNm²); sideways bending is then the slab's job */ slab?: number;
  /** joined to its neighbour in the factory: no joint cost */ cont?: boolean;
  key: string;
}
export interface Case { nodal: Map<number, V3>; udl: Map<number, V3> }
export interface Combo { id: string; label: string; f: Record<string, number>; uls: boolean; buck?: boolean }
export interface PanelVert { a: number; b: number; t: number }
export interface Panel { v: PanelVert[]; mat: 'deck' | 'timber' | 'steel' | 'glass' | 'membrane' | 'slab' | 'metal'; }
export interface Check { id: string; label: string; val: number; lim: number; unit: string; /** demand / capacity */ r: number; dp?: number; more?: boolean; hint?: string; info?: boolean }
export interface Extra { label: string; eur: number; co2: number }
export interface Probe {
  /** nodal displacement for a combination */ disp(combo: Record<string, number>): Float64Array;
  freq: { f: number; kind: string; shape: Float64Array }[];
  alpha: number; mass: number; reac(combo: Record<string, number>): { n: number; f: V3; m: number }[];
  N(m: number, combo: Record<string, number>): number;
}
export interface Model {
  nodes: Nd[]; mems: Mem[]; cases: Record<string, Case>; combos: Combo[]; panels: Panel[];
  alphaMin: number; massQ?: number; modes: number;
  extras: Extra[]; checks: (p: Probe) => Check[];
  /** proportions the jury looks at: [label, value, ideal low, ideal high] */ props: [string, number, number, number][];
  /** test animation */ test: TestKind; deckN?: number[]; lane?: { y: number; x0: number; x1: number; w: number };
  /** drawn but not analysed */ piers?: { x: number; y: number; w: number; d: number }[];
  /** half length of the whole crossing, side spans included */ half?: number;
  notes?: string[]; /** members the player removed */ dead?: Set<number>;
  /** plan area or span × width, for normalising */ area: number;
  /** drawn designs: how each foundation joint changes the ground price */ baseK?: Map<number, { v: number; h: number; up: number; m: number }>;
  /** drawn designs: what stands under the joints, and the top of the road */ bases?: BaseInfo[]; top?: number; /** width of the drawn road */ W?: number;
  /** allowed live-load stress range, MPa */ fatigue?: number;
}
export interface BaseInfo { x: number; y: number; bed: number; wet: number; w: number; t: number; method: string; h: number }
export type TestKind = 'convoy' | 'train' | 'crowd' | 'snow' | 'wind' | 'quake';

export class B {
  nodes: Nd[] = []; mems: Mem[] = []; cases: Record<string, Case> = {}; panels: Panel[] = []; extras: Extra[] = [];
  private seen = new Map<string, number>();
  n(x: number, y: number, z: number, fix = 0): number {
    const k = `${Math.round(x * 200)},${Math.round(y * 200)},${Math.round(z * 200)}`; let i = this.seen.get(k);
    if (i === undefined) { i = this.nodes.push({ p: [x, y, z], fix }) - 1; this.seen.set(k, i); } else this.nodes[i].fix |= fix;
    return i;
  }
  m(a: number, b: number, g: string, sec: Section, o: Partial<Mem> = {}): number {
    if (a === b) return -1;
    const [p, q] = [this.nodes[a].p, this.nodes[b].p], vert = Math.hypot(q[0] - p[0], q[2] - p[2]) < 1e-3;
    return this.mems.push({ a, b, g, sec, kind: 'beam', up: vert ? [1, 0, 0] : [0, 1, 0], key: `${a}-${b}`, ...o }) - 1;
  }
  case(id: string): Case { return (this.cases[id] ??= { nodal: new Map(), udl: new Map() }); }
  nodal(id: string, n: number, f: V3) { const c = this.case(id).nodal, o = c.get(n); c.set(n, o ? [o[0] + f[0], o[1] + f[1], o[2] + f[2]] : f); }
  udl(id: string, m: number, f: V3) { if (m < 0) return; const c = this.case(id).udl, o = c.get(m); c.set(m, o ? [o[0] + f[0], o[1] + f[1], o[2] + f[2]] : f); }
  panel(ids: number[], mat: Panel['mat']) { this.panels.push({ v: ids.map(n => ({ a: n, b: n, t: 0 })), mat }); }
  len(a: number, b: number) { const p = this.nodes[a].p, q = this.nodes[b].p; return Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]); }
  /** area load on a polygon of nodes, shared equally; dir is per horizontal m² when plan=true, else along the normal */
  area(id: string, ids: number[], q: number, mode: 'plan' | 'true' | 'normal') {
    const P = ids.map(i => this.nodes[i].p); let nx = 0, ny = 0, nz = 0;
    for (let i = 1; i + 1 < P.length; i++) {
      const u = [0, 1, 2].map(k => P[i][k] - P[0][k]), v = [0, 1, 2].map(k => P[i + 1][k] - P[0][k]);
      nx += (u[1] * v[2] - u[2] * v[1]) / 2; ny += (u[2] * v[0] - u[0] * v[2]) / 2; nz += (u[0] * v[1] - u[1] * v[0]) / 2;
    }
    if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const A = Math.hypot(nx, ny, nz), k = q / ids.length;
    const f: V3 = mode === 'plan' ? [0, -ny * k, 0] : mode === 'true' ? [0, -A * k, 0] : [nx * k, ny * k, nz * k];
    for (const i of ids) this.nodal(id, i, f);
  }
}
