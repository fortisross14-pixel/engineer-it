import test from 'node:test'; import assert from 'node:assert/strict';
import { B, PIN, FIXED } from '../src/engine/model.ts'; import type { Model } from '../src/engine/model.ts';
import { Fem, STN } from '../src/engine/fem.ts'; import { section, elastic } from '../src/engine/sections.ts';
const g = { steel: 'S355', conc: 'C30' } as const;
const near = (a: number, b: number, tol: number, m = '') => assert.ok(Math.abs(a - b) <= tol * Math.abs(b), `${m} got ${a}, expected ${b}`);
const mk = (b: B, o: Partial<Model> = {}): Model => ({ nodes: b.nodes, mems: b.mems, cases: b.cases, panels: [], combos: [], alphaMin: 3, modes: 0, extras: [], checks: () => [], props: [], test: 'wind', area: 1, ...o });
const s = section('HEB', 9), { E } = elastic(s, g), L = 8;
function beam(n: number) { const b = new B(); for (let i = 0; i <= n; i++) b.n(L * i / n, 0, 0, i === 0 ? 15 : i === n ? 14 : 0); for (let i = 0; i < n; i++) b.udl('Q', b.m(i, i + 1, 'g', s), [0, -10, 0]); return b; }

test('simply supported beam: deflection and moment', () => {
  const f = new Fem(mk(beam(4)), g), F = new Float64Array(STN * 6);
  near(-f.U.Q[2 * 6 + 1], 5 * 10 * L ** 4 / (384 * E * s.Is), 1e-6, 'deflection');
  f.forces(1, f.U.Q, { Q: 1 }, F); near(F[4 * 6 + 5], 10 * L * L / 8, 1e-6, 'moment');
  const r = f.reactions(f.U.Q, { Q: 1 }); near(r.reduce((a, x) => a + x.f[1], 0), 80, 1e-6, 'reactions');
});
test('fixed beam end moment and weak-axis bending', () => {
  const b = new B(); b.n(0, 0, 0, FIXED); b.n(L / 2, 0, 0); b.n(L, 0, 0, FIXED); b.udl('Q', b.m(0, 1, 'g', s), [0, 0, 6]); b.udl('Q', b.m(1, 2, 'g', s), [0, 0, 6]);
  const f = new Fem(mk(b), g), F = new Float64Array(STN * 6); f.forces(0, f.U.Q, { Q: 1 }, F); near(Math.abs(F[4]), 6 * L * L / 12, 1e-6); near(f.U.Q[6 + 2], 6 * L ** 4 / (384 * E * s.Iw), 1e-6);
});
test('Euler buckling of a pinned column', () => {
  const b = new B(), n = 6; for (let i = 0; i <= n; i++) b.n(0, L * i / n, 0, i === 0 ? 7 + 16 : i === n ? 5 : 0); for (let i = 0; i < n; i++) b.m(i, i + 1, 'c', s); b.nodal('Q', n, [0, -100, 0]);
  const f = new Fem(mk(b), g), r = f.buckle({ Q: 1 }); near(r.alpha, Math.PI ** 2 * E * s.Iw / L ** 2 / 100, 0.002);
});
test('first frequency of a simply supported beam', () => {
  const f = new Fem(mk(beam(16)), g), m = f.modes(4), mu = s.A * 7.85; // t/m
  const th = Math.PI / 2 * Math.sqrt(E * s.Is / (mu * L ** 4)), v = m.find(q => Math.abs(q.shape[8 * 6 + 1]) > 0.9)!; near(v.f, th, 0.01);
});
test('three-bar truss and prestressed cable stiffness', () => {
  const b = new B(), t = section('CHS', 5); b.n(-3, 4, 0, PIN); b.n(3, 4, 0, PIN); b.n(0, 0, 0, 4); b.m(0, 2, 't', t, { kind: 'truss' }); b.m(1, 2, 't', t, { kind: 'truss' }); b.nodal('Q', 2, [0, -100, 0]);
  const f = new Fem(mk(b), g); near(f.axial(0, f.U.Q, 0), 100 / 2 / 0.8, 1e-9);
  const c = new B(), cs = section('CAB', 5); c.n(-10, 0, 0, PIN); c.n(0, 0, 0, 4); c.n(10, 0, 0, PIN); for (const [i, j] of [[0, 1], [1, 2]]) c.m(i, j, 'c', cs, { kind: 'cable', P0: 200 }); c.nodal('Q', 1, [0, -4, 0]);
  const h = new Fem(mk(c), g); near(-h.U.Q[6 + 1], 4 / (2 * 200 / 10), 1e-6);
});
test('a panel without a diagonal is reported as a mechanism', () => {
  const b = new B(), t = section('CHS', 5); b.n(0, 0, 0, 7); b.n(4, 0, 0, 6); b.n(0, 3, 0, 4); b.n(4, 3, 0, 4); for (const [i, j] of [[0, 2], [2, 3], [1, 3]]) b.m(i, j, 't', t, { kind: 'truss' }); b.nodal('Q', 2, [1, 0, 0]);
  assert.throws(() => new Fem(mk(b), g), /mechanism/);
});
