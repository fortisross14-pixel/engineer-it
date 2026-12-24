// 3D direct stiffness method: Euler–Bernoulli beams, axial-only trusses and prestressed cables with geometric stiffness.
import { Skyline, rcm, jacobi } from './solver.ts';
import { elastic, type Grades } from './sections.ts';
import type { Model, V3, Mem } from './model.ts';

export const STN = 5; // stations along a beam where internal forces are reported
interface El { m: Mem; L: number; R: Float64Array; EA: number; EIs: number; EIw: number; GJ: number; gam: number; map: Int32Array; K: Float64Array }

function local(e: El): Float64Array { // 12×12 local stiffness, row-major
  const k = new Float64Array(144), { L, EA, EIs, EIw, GJ } = e, s = (i: number, j: number, v: number) => { k[i * 12 + j] = v; k[j * 12 + i] = v; };
  const ax = EA / L; s(0, 0, ax); s(6, 6, ax); s(0, 6, -ax);
  if (e.m.kind !== 'beam') return k;
  const t = GJ / L; s(3, 3, t); s(9, 9, t); s(3, 9, -t);
  const f = (v1: number, r1: number, v2: number, r2: number, EI: number, sg: number) => {
    const a = 12 * EI / L ** 3, b = sg * 6 * EI / L ** 2, c = 4 * EI / L, d = 2 * EI / L;
    s(v1, v1, a); s(v2, v2, a); s(v1, v2, -a); s(v1, r1, b); s(v1, r2, b); s(v2, r1, -b); s(v2, r2, -b); s(r1, r1, c); s(r2, r2, c); s(r1, r2, d);
  };
  f(1, 5, 7, 11, EIs, 1);  // local y deflection, bending about z (strong axis)
  f(2, 4, 8, 10, EIw, -1); // local z deflection, bending about y (weak axis)
  return k;
}
function geo(e: El, N: number): Float64Array {
  const k = new Float64Array(144), L = e.L, s = (i: number, j: number, v: number) => { k[i * 12 + j] = v; k[j * 12 + i] = v; };
  if (e.m.kind !== 'beam') { const g = N / L; for (const i of [1, 2]) { s(i, i, g); s(i + 6, i + 6, g); s(i, i + 6, -g); } return k; }
  const f = (v1: number, r1: number, v2: number, r2: number, sg: number) => {
    const a = 6 * N / (5 * L), b = sg * N / 10, c = 2 * N * L / 15, d = -N * L / 30;
    s(v1, v1, a); s(v2, v2, a); s(v1, v2, -a); s(v1, r1, b); s(v1, r2, b); s(v2, r1, -b); s(v2, r2, -b); s(r1, r1, c); s(r2, r2, c); s(r1, r2, d);
  };
  f(1, 5, 7, 11, 1); f(2, 4, 8, 10, -1);
  return k;
}
function toGlobal(k: Float64Array, R: Float64Array): Float64Array { // Tᵀ k T with T = diag(R,R,R,R)
  const out = new Float64Array(144), tmp = new Float64Array(144);
  for (let i = 0; i < 12; i++) for (let b = 0; b < 4; b++) for (let c = 0; c < 3; c++) {
    let s = 0; for (let r = 0; r < 3; r++) s += k[i * 12 + b * 3 + r] * R[r * 3 + c]; tmp[i * 12 + b * 3 + c] = s;
  }
  for (let j = 0; j < 12; j++) for (let b = 0; b < 4; b++) for (let c = 0; c < 3; c++) {
    let s = 0; for (let r = 0; r < 3; r++) s += tmp[(b * 3 + r) * 12 + j] * R[r * 3 + c]; out[(b * 3 + c) * 12 + j] = s;
  }
  return out;
}

const DONE = new Float64Array(1);
export class Mechanism extends Error { node: number; constructor(node: number) { super('mechanism'); this.node = node; } }

export class Fem {
  M: Model; els: El[] = []; dof: Int32Array; nd = 0; K!: Skyline; private K0!: Skyline; g: Grades;
  U: Record<string, Float64Array> = {}; mass: Float64Array;
  private first!: Int32Array;
  constructor(M: Model, g: Grades, dead: Set<number> | undefined = M.dead, given?: Record<string, Float64Array>) {
    this.M = M; this.g = g; const nn = M.nodes.length;
    const rot = new Uint8Array(nn), used = new Uint8Array(nn), adj: Set<number>[] = M.nodes.map(() => new Set());
    M.mems.forEach((m, i) => {
      const p = M.nodes[m.a].p, q = M.nodes[m.b].p, d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], L = Math.hypot(d[0], d[1], d[2]);
      const x = d.map(v => v / L); let u = m.up as number[], dt = u[0] * x[0] + u[1] * x[1] + u[2] * x[2];
      if (Math.abs(dt) > 0.999) { u = Math.abs(x[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]; dt = u[0] * x[0] + u[1] * x[1] + u[2] * x[2]; }
      let y = u.map((v, k) => v - dt * x[k]); const ny = Math.hypot(y[0], y[1], y[2]); y = y.map(v => v / ny);
      const z = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
      const el = elastic(m.sec, g), mu = m.mult ?? 1, lu = (m.lump ?? 1) ** 2, s = m.sec;
      const e: El = { m, L, R: Float64Array.from([...x, ...y, ...z]), EA: el.E * s.A * mu, EIs: el.E * s.Is * (s.comp?.I ?? 1) * mu * lu, EIw: el.E * s.Iw * mu * lu + (m.slab ?? 0), GJ: el.G * s.J * mu, gam: m.virt ? 0 : el.gam * s.A * mu, map: new Int32Array(12), K: new Float64Array(0) };
      this.els.push(e);
      if (dead?.has(i)) return;
      used[m.a] = used[m.b] = 1; adj[m.a].add(m.b); adj[m.b].add(m.a);
      if (m.kind === 'beam') rot[m.a] = rot[m.b] = 1;
    });
    if (given) { this.U = given; this.els.forEach((e, i) => { if (!dead?.has(i)) e.K = DONE; }); this.addSelfWeight(dead); this.mass = this.lump(); this.dof = new Int32Array(nn * 6); return; }
    const pos = rcm(adj.map(s => [...s])), inv = new Int32Array(nn); pos.forEach((p, i) => { inv[p] = i; });
    this.dof = new Int32Array(nn * 6).fill(-1);
    for (let r = 0; r < nn; r++) { const i = inv[r]; if (!used[i]) continue; for (let k = 0; k < (rot[i] ? 6 : 3); k++) if (!(M.nodes[i].fix >> k & 1)) this.dof[i * 6 + k] = this.nd++; }
    this.els.forEach(e => { for (let k = 0; k < 6; k++) { e.map[k] = this.dof[e.m.a * 6 + k]; e.map[k + 6] = this.dof[e.m.b * 6 + k]; } });
    this.first = Int32Array.from({ length: this.nd }, (_, i) => i);
    this.els.forEach((e, i) => { if (dead?.has(i)) return; let lo = Infinity; for (const d of e.map) if (d >= 0 && d < lo) lo = d; for (const d of e.map) if (d >= 0 && lo < this.first[d]) this.first[d] = lo; });
    this.K = new Skyline(this.first);
    this.els.forEach((e, i) => {
      if (dead?.has(i)) return;
      let k = local(e); if (e.m.P0) { const kg = geo(e, e.m.P0); k = k.map((v, j) => v + kg[j]); }
      e.K = toGlobal(k, e.R); this.scatter(this.K, e, e.K);
    });
    this.addSelfWeight(dead);
    this.K0 = this.K; this.K = new Skyline(this.first); this.K.a.set(this.K0.a); this.K.d.set(this.K0.d);
    const bad = this.K.factor();
    if (bad >= 0) throw new Mechanism(this.dof.indexOf(bad) / 6 | 0);
    for (const id in M.cases) this.U[id] = this.expand(this.K.solve(this.load(id)));
    this.mass = this.lump();
  }
  private scatter(S: Skyline, e: El, k: Float64Array) { for (let i = 0; i < 12; i++) { const a = e.map[i]; if (a < 0) continue; for (let j = 0; j < 12; j++) { const b = e.map[j]; if (b >= 0 && b <= a) S.add(a, b, k[i * 12 + j]); } } }
  private addSelfWeight(dead?: Set<number>) {
    const c = (this.M.cases.G ??= { nodal: new Map(), udl: new Map() });
    if ((c as { sw?: boolean }).sw) return;
    this.els.forEach((e, i) => { if (e.gam && !dead?.has(i)) { const o = c.udl.get(i); c.udl.set(i, o ? [o[0], o[1] - e.gam, o[2]] : [0, -e.gam, 0]); } });
    Object.defineProperty(c, 'sw', { value: true, enumerable: false });
  }
  /** local uniform load */
  lq(e: El, q: V3): V3 { const R = e.R; return [0, 1, 2].map(r => R[r * 3] * q[0] + R[r * 3 + 1] * q[1] + R[r * 3 + 2] * q[2]) as V3; }
  load(id: string, extra?: Map<number, V3>): Float64Array {
    const F = new Float64Array(this.nd), c = this.M.cases[id], D = this.dof;
    const add = (n: number, f: V3) => { for (let k = 0; k < 3; k++) { const d = D[n * 6 + k]; if (d >= 0) F[d] += f[k]; } };
    c?.nodal.forEach((f, n) => add(n, f)); extra?.forEach((f, n) => add(n, f));
    c?.udl.forEach((q, i) => this.addUdl(F, i, q));
    if (id === 'G') this.els.forEach(e => { if (e.m.P0 && e.K.length) { const x = e.R, P = e.m.P0; add(e.m.a, [x[0] * P, x[1] * P, x[2] * P]); add(e.m.b, [-x[0] * P, -x[1] * P, -x[2] * P]); } });
    return F;
  }
  addUdl(F: Float64Array, i: number, q: V3) {
    const e = this.els[i], L = e.L; if (!e.K.length) return;
    const D = this.dof, add = (n: number, f: V3, o = 0) => { for (let k = 0; k < 3; k++) { const d = D[n * 6 + k + o]; if (d >= 0) F[d] += f[k]; } };
    const h: V3 = [q[0] * L / 2, q[1] * L / 2, q[2] * L / 2]; add(e.m.a, h); add(e.m.b, h);
    if (e.m.kind === 'beam') { // fixed-end moments
      const l = this.lq(e, q), mz = l[1] * L * L / 12, my = -l[2] * L * L / 12, R = e.R;
      const g: V3 = [R[3] * my + R[6] * mz, R[4] * my + R[7] * mz, R[5] * my + R[8] * mz]; add(e.m.a, g, 3); add(e.m.b, [-g[0], -g[1], -g[2]], 3);
    }
  }
  expand(x: Float64Array): Float64Array { const U = new Float64Array(this.dof.length); for (let i = 0; i < U.length; i++) if (this.dof[i] >= 0) U[i] = x[this.dof[i]]; return U; }
  combine(f: Record<string, number>): Float64Array { const U = new Float64Array(this.dof.length); for (const id in f) { const u = this.U[id]; if (u && f[id]) for (let i = 0; i < U.length; i++) U[i] += u[i] * f[id]; } return U; }
  /** internal forces at STN stations: N, Vy, Vz, T, My(weak), Mz(strong); tension positive */
  forces(i: number, U: Float64Array, f: Record<string, number>, out: Float64Array, extraQ?: V3) {
    const e = this.els[i], { a, b } = e.m, R = e.R, L = e.L; out.fill(0); if (!e.K.length) return;
    const l = (n: number, o: number, r: number) => R[r * 3] * U[n * 6 + o] + R[r * 3 + 1] * U[n * 6 + o + 1] + R[r * 3 + 2] * U[n * 6 + o + 2];
    const q: V3 = extraQ ? [...extraQ] : [0, 0, 0]; for (const id in f) { const c = this.M.cases[id]?.udl.get(i); if (c) for (let k = 0; k < 3; k++) q[k] += c[k] * f[id]; }
    const w = this.lq(e, q), N = e.EA / L * (l(b, 0, 0) - l(a, 0, 0)) + (e.m.P0 ?? 0) * (f.G ?? 0);
    if (e.m.kind !== 'beam') { for (let s = 0; s < STN; s++) out[s * 6] = N; if (e.m.kind === 'truss') { const M = Math.hypot(w[1], w[2]) * L * L / 8; out[2 * 6 + 5] = M; } return; }
    const va = l(a, 0, 1), vb = l(b, 0, 1), wa = l(a, 0, 2), wb = l(b, 0, 2), ry1 = l(a, 3, 1), ry2 = l(b, 3, 1), rz1 = l(a, 3, 2), rz2 = l(b, 3, 2);
    const T = e.GJ / L * (l(b, 3, 0) - l(a, 3, 0));
    // end forces on the member at a: shear and moment = k d − equivalent loads
    const Fy = 12 * e.EIs / L ** 3 * (va - vb) + 6 * e.EIs / L ** 2 * (rz1 + rz2) - w[1] * L / 2;
    const Mz = 6 * e.EIs / L ** 2 * (va - vb) + e.EIs / L * (4 * rz1 + 2 * rz2) - w[1] * L * L / 12;
    const Fz = 12 * e.EIw / L ** 3 * (wa - wb) - 6 * e.EIw / L ** 2 * (ry1 + ry2) - w[2] * L / 2;
    const My = -6 * e.EIw / L ** 2 * (wa - wb) + e.EIw / L * (4 * ry1 + 2 * ry2) + w[2] * L * L / 12;
    for (let s = 0; s < STN; s++) {
      const x = L * s / (STN - 1), o = s * 6;
      out[o] = N + w[0] * (L / 2 - x); out[o + 1] = Fy + w[1] * x; out[o + 2] = Fz + w[2] * x; out[o + 3] = T;
      out[o + 5] = -Mz + Fy * x + w[1] * x * x / 2;   // sagging (tension at the bottom) positive
      out[o + 4] = My + Fz * x + w[2] * x * x / 2;
    }
  }
  axial(i: number, U: Float64Array, g = 1): number { const e = this.els[i], { a, b } = e.m, R = e.R; if (!e.K.length) return 0; let s = 0; for (let k = 0; k < 3; k++) s += R[k] * (U[b * 6 + k] - U[a * 6 + k]); return s * e.EA / e.L + (e.m.P0 ?? 0) * g; }
  private lump(): Float64Array { // tonnes, from permanent (plus a share of live) load
    const m = new Float64Array(this.M.nodes.length), add = (id: string, k: number) => { const c = this.M.cases[id]; if (!c || !k) return; c.nodal.forEach((f, n) => { m[n] += Math.max(0, -f[1]) * k / 9.81; }); c.udl.forEach((q, i) => { const e = this.els[i], v = Math.max(0, -q[1]) * k * e.L / 2 / 9.81; m[e.m.a] += v; m[e.m.b] += v; }); };
    add('G', 1); add('Q', this.M.massQ ?? 0); return m;
  }
  reactions(U: Float64Array, f: Record<string, number>): { n: number; f: V3; m: number }[] {
    const R = new Map<number, Float64Array>(); this.M.nodes.forEach((n, i) => { if (n.fix) R.set(i, new Float64Array(6)); });
    const ff = new Float64Array(STN * 6);
    this.els.forEach((e, i) => {
      if (!e.K.length || (!R.has(e.m.a) && !R.has(e.m.b))) return; this.forces(i, U, f, ff);
      const x = e.R, put = (n: number, o: number, s: number) => { const r = R.get(n); if (!r) return; const N = ff[o], Vy = ff[o + 1], Vz = ff[o + 2]; for (let k = 0; k < 3; k++) r[k] += s * (-N * x[k] + Vy * x[3 + k] + Vz * x[6 + k]); r[3] += Math.hypot(ff[o + 4], ff[o + 5]); };
      put(e.m.a, 0, 1); put(e.m.b, (STN - 1) * 6, -1);
      if (e.m.kind !== 'beam') for (const id in f) { const q = this.M.cases[id]?.udl.get(i); if (q) for (const n of [e.m.a, e.m.b]) { const r = R.get(n); if (r) for (let k = 0; k < 3; k++) r[k] -= q[k] * f[id] * e.L / 2; } } // bars hand half their own weight to each end
      if (e.m.P0) { // a tensioned member that has swung sideways also pulls sideways
        const kg = toGlobal(geo(e, e.m.P0), e.R), d = (j: number) => U[(j < 6 ? e.m.a : e.m.b) * 6 + j % 6];
        for (const [n, o] of [[e.m.a, 0], [e.m.b, 6]]) { const r = R.get(n); if (r) for (let k = 0; k < 3; k++) for (let j = 0; j < 12; j++) r[k] += kg[(o + k) * 12 + j] * d(j); }
      }
    });
    for (const id in f) this.M.cases[id]?.nodal.forEach((v, n) => { const r = R.get(n); if (r) for (let k = 0; k < 3; k++) r[k] -= v[k] * f[id]; });
    return [...R].map(([n, r]) => ({ n, f: [r[0], r[1], r[2]] as V3, m: r[3] }));
  }
  private starts(k: number): Float64Array[] {
    let s = 7; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647 - 0.5, X: Float64Array[] = [];
    for (let j = 0; j < k; j++) { const v = new Float64Array(this.nd); for (let i = 0; i < this.M.nodes.length; i++) for (let d = 0; d < 3; d++) { const q = this.dof[i * 6 + d]; if (q >= 0) v[q] = this.mass[i] * (j < 3 ? (j === d ? 1 : 0.02 * rnd()) : rnd()); } X.push(v); }
    return X;
  }
  /** lowest natural frequencies by subspace iteration on lumped mass */
  modes(count: number): { f: number; shape: Float64Array }[] {
    if (!count) return [];
    const n = this.nd, k = Math.min(count + 4, n), md = new Float64Array(n);
    for (let i = 0; i < this.M.nodes.length; i++) for (let d = 0; d < 3; d++) { const q = this.dof[i * 6 + d]; if (q >= 0) md[q] = this.mass[i]; }
    let F = this.starts(k), val: number[] = [], X: Float64Array[] = [], prev = 0;
    for (let it = 0; it < 14; it++) {
      const Y = F.map(f => this.K.solve(f)), Kr = Y.map((_, a) => Y.map((y, b) => { let s = 0; for (let i = 0; i < n; i++) s += F[a][i] * y[i]; return b < 0 ? 0 : s; }));
      const Mr = Y.map(a => Y.map(b => { let s = 0; for (let i = 0; i < n; i++) s += a[i] * md[i] * b[i]; return s; }));
      const r = reduced(Kr, Mr); val = r.val; X = r.vec.map(c => { const v = new Float64Array(n); for (let j = 0; j < k; j++) { const cj = c[j], y = Y[j]; for (let i = 0; i < n; i++) v[i] += cj * y[i]; } return v; });
      F = X.map(x => { const f = new Float64Array(n); for (let i = 0; i < n; i++) f[i] = md[i] * x[i]; return f; });
      const s = val.slice(0, count).reduce((a, b) => a + b, 0); if (it > 3 && Math.abs(s - prev) < 1e-4 * s) break; prev = s;
    }
    return val.slice(0, count).map((v, i) => ({ f: v > 0 ? 1 / (2 * Math.PI * Math.sqrt(v)) : Infinity, shape: unit(this.expand(X[i])) }));
  }
  /** critical load factor of a combination (linear buckling) */
  buckle(f: Record<string, number>): { alpha: number; shape: Float64Array } {
    const U = this.combine(f), n = this.nd, G = new Skyline(this.first);
    this.els.forEach((e, i) => { if (!e.K.length) return; const N = this.axial(i, U, f.G ?? 0) - (e.m.P0 ?? 0); if (Math.abs(N) > 1e-6) this.scatter(G, e, toGlobal(geo(e, -N), e.R)); });
    // shift-invert: factorise K − σG just below the critical factor, so tension-stiffened modes cannot hide the real one
    let A = this.K, sig = 0;
    for (const t of [3, 1.2, 0.4]) { const B = new Skyline(this.first); for (let i = 0; i < B.a.length; i++) B.a[i] = this.K0.a[i] - t * G.a[i]; for (let i = 0; i < n; i++) B.d[i] = this.K0.d[i] - t * G.d[i]; if (B.factor() < 0) { A = B; sig = t; break; } }
    // subspace iteration on A⁻¹G + sI; s keeps tension (negative) modes from crowding out compression modes. W tracks A·X.
    const k = Math.min(5, n); let W = this.starts(k), X = W.map(x => A.solve(x)), val: number[] = [], prev = 0, s = 0; const tmp = new Float64Array(n);
    const dot = (a: Float64Array, b: Float64Array) => { let t = 0; for (let i = 0; i < n; i++) t += a[i] * b[i]; return t; }, mix = (Q: Float64Array[], c: number[]) => { const v = new Float64Array(n); for (let j = 0; j < k; j++) { const cj = c[j], y = Q[j]; if (cj) for (let i = 0; i < n; i++) v[i] += cj * y[i]; } return v; };
    for (let it = 0; it < 24; it++) {
      const GX = X.map(x => { G.mul(x, tmp); return Float64Array.from(tmp); }), Z = GX.map((g, j) => { const y = A.solve(g), x = X[j]; if (s) for (let i = 0; i < n; i++) y[i] += s * x[i]; return y; }), AZ = GX.map((g, j) => { const w = W[j]; if (s) for (let i = 0; i < n; i++) g[i] += s * w[i]; return g; });
      const Kr = Z.map(a => AZ.map(b => dot(a, b))), Gr = Z.map(a => { G.mul(a, tmp); return Z.map(b => dot(tmp, b)); }), r = reduced(Kr, Gr); val = r.val;
      X = r.vec.map(c => mix(Z, c)); W = r.vec.map(c => mix(AZ, c)); s = Math.max(0, -Math.min(...val.filter(v => v > -1e20))) / 2;
      if (it > 3 && Math.abs(val[0] - prev) < 5e-4 * Math.abs(val[0])) break; prev = val[0];
    }
    return { alpha: val[0] > 1e-3 ? sig + 1 / val[0] : 999, shape: unit(this.expand(X[0])) };
  }
}
/** solve A v = μ K v for small matrices (K positive), sorted by μ descending; vec[i] is the i-th vector */
function reduced(K: number[][], A: number[][]): { val: number[]; vec: number[][] } {
  const n = K.length, sc = K.map((r, i) => 1 / Math.sqrt(Math.max(r[i], 1e-300)));
  const Ks = K.map((r, i) => r.map((v, j) => (v + K[j][i]) / 2 * sc[i] * sc[j])), e = jacobi(Ks), keep: number[] = [];
  e.val.forEach((v, i) => { if (v > 1e-11) keep.push(i); });
  const T = keep.map(i => e.vec.map(r => r[i] / Math.sqrt(e.val[i]))); // rows: whitening vectors
  const As = A.map((r, i) => r.map((v, j) => (v + A[j][i]) / 2 * sc[i] * sc[j]));
  const H = T.map(a => { const t = As.map(r => r.reduce((s, v, j) => s + v * a[j], 0)); return T.map(b => b.reduce((s, v, j) => s + v * t[j], 0)); });
  const r = jacobi(H), ord = r.val.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]);
  const val = ord.map(o => o[0]), vec = ord.map(([, i]) => { const v = new Array(n).fill(0); keep.forEach((_, q) => { const c = r.vec[q][i]; for (let j = 0; j < n; j++) v[j] += c * T[q][j] * sc[j]; }); return v; });
  while (val.length < n) { val.push(-1e30); vec.push(new Array(n).fill(0)); }
  return { val, vec };
}
function unit(U: Float64Array) { let m = 0; for (let i = 0; i < U.length; i += 6) m = Math.max(m, Math.hypot(U[i], U[i + 1], U[i + 2])); if (m > 0) for (let i = 0; i < U.length; i++) U[i] /= m; return U; }
