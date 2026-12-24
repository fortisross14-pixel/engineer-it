import type { Req, Answer, Outcome } from '../engine/worker.ts'; import type { Scheme, Site } from '../engine/design.ts'; import type { Prices } from '../engine/analysis.ts'; import type { Frames, Break } from '../engine/simulate.ts';
export type { Answer, Outcome, Frames, Break };
type Bare<T> = T extends unknown ? Omit<T, 'id'> : never;
class Client { w = new Worker(new URL('../engine/worker.ts', import.meta.url), { type: 'module' }); n = 0; wait = new Map<number, { ok: (v: unknown) => void; no: (e: Error) => void }>();
  constructor() { this.w.onmessage = e => { const p = this.wait.get(e.data.id); this.wait.delete(e.data.id); if (!p) return; if (e.data.err) p.no(new Error(e.data.err)); else p.ok(e.data.r); }; }
  ask<T>(q: Bare<Req>): Promise<T> { const id = ++this.n; return new Promise<T>((ok, no) => { this.wait.set(id, { ok: ok as (v: unknown) => void, no }); this.w.postMessage({ ...q, id }); }); } }
let main: Client | null = null, side: Client | null = null; const A = () => (main ??= new Client()), S = () => (side ??= new Client());
export const run = (site: Site, s: Scheme, prices?: Prices, ck?: number) => A().ask<Answer>({ t: 'run', site, s, prices, ck });
export const runSide = (site: Site, s: Scheme, prices?: Prices, ck?: number) => S().ask<Answer>({ t: 'run', site, s, prices, ck });
export const auto = (site: Site, s: Scheme, target: number, prices?: Prices) => S().ask<Scheme>({ t: 'auto', site, s, target, prices });
export const move = (site: Site, s: Scheme, axles: { x: number; P: number }[], steps = 48) => S().ask<Frames>({ t: 'move', site, s, axles, steps });
export const breakIt = (site: Site, s: Scheme, alpha: number, amp: number, combo: string) => S().ask<Break>({ t: 'break', site, s, alpha, amp, combo });
