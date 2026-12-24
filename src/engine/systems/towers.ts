import { B, FIXED, type Case, type Combo, type Check, type Model, type Mem } from '../model.ts';
import { section, type Section } from '../sections.ts';
import { type System, type Site, type P, type GroupDef, num, opt, pick, slim, maxAbs, linspace, qp } from './common.ts';

const LINK: Section = { ...section('BOX', 16) }, h0 = 3.7;
export interface TowerInfo { levels: number[]; mod: number }
type Kind = 'frame' | 'braced' | 'core' | 'outrigger' | 'tube' | 'diagrid';
/** behaviour factor q for earthquakes: ductile frames shed more force */
const DUCT: Record<Kind, number> = { frame: 4, braced: 3, core: 3, outrigger: 3, tube: 3.5, diagrid: 2 };

function shape(p: P) { // point on the plan outline, u in 0..1 going round, corners rounded by p.round
  const r = (p.round ?? 0) / 100;
  return (u: number): [number, number] => { u = ((u % 1) + 1) % 1; const s = Math.floor(u * 4), t = u * 4 - s - 0.5, a = [[0.5, t], [-t, 0.5], [-0.5, -t], [t, -0.5]][s], th = 2 * Math.PI * (u - 0.125), c = [0.5 * Math.cos(th), 0.5 * Math.sin(th)]; return [a[0] * (1 - r) + c[0] * r, a[1] * (1 - r) + c[1] * r]; };
}
function tower(id: string, name: string, kind: Kind, need: string | undefined, blurb: string, how: string): System {
  const tall = kind !== 'frame' && kind !== 'braced';
  return {
    id, name, fam: 'tower', need, blurb, how,
    params: s => {
      const B0 = Math.sqrt((s.gfa ?? s.L * s.L * s.H * 0.8) / s.H) * 1.06;
      return [num('w', 'Width of each side', Math.round(s.L * 0.6), s.L, 1, tall ? B0 : B0, 'm', 'Wider is stiffer, but catches more wind and must fit the plot.'),
        num('bays', kind === 'diagrid' ? 'Diamonds per side' : kind === 'tube' ? 'Columns per side' : 'Bays per side', kind === 'tube' ? 5 : 2, kind === 'tube' ? 9 : kind === 'diagrid' ? 6 : tall ? 5 : 5, 1, kind === 'tube' ? 7 : kind === 'diagrid' ? 4 : Math.round(B0 / 7.5), ''),
        ...(kind === 'braced' ? [opt('br', 'Bracing', ['X', 'Single diagonal', 'Chevron'], 0), num('bb', 'Braced bays per face', 1, 3, 1, 1, '')] : []),
        ...(kind === 'outrigger' ? [num('out', 'Outrigger floors', 1, 4, 1, 1, '', 'Arms that make the outer columns help the core.'), num('at', 'First outrigger height', 30, 95, 5, 60, '%', 'About 45 to 60% up is best for one.')] : []),
        ...(tall ? [num('taper', 'Taper', 0, 50, 5, 0, '%', 'Less sail area up high, where the wind is strongest.'), num('round', 'Rounded plan', 0, 100, 10, 0, '%', 'A rounder tower sheds wind.'), num('twist', 'Twist', 0, 90, 10, 0, '°', 'Confuses the wind and costs façade.'), opt('damper', 'Tuned mass damper', ['None', 'Fitted'], 0, [null, 'damper'], 'A great weight near the top that swings against the building.')] : []),
        ...(s.ag > 0 ? [opt('iso', 'Base isolation', ['None', 'Rubber bearings'], 0, [null, 'isolation'], 'Lets the ground move under the building.')] : [])];
    },
    groups: (s, p) => {
      const n = s.H, sp = p.w / p.bays, A = p.w * p.w * n * 11 / (tall ? 8 * p.bays : (p.bays + 1) ** 2), g: GroupDef[] = [], H = n * h0;
      if (kind !== 'diagrid') g.push({ id: 'col', label: tall ? 'Lower outer columns' : 'Lower columns', fams: ['HEB', 'BOX', 'RC'], f: n > 6 ? 'BOX' : 'HEB', i: pick(n > 6 ? 'BOX' : 'HEB', 0, A / 170e3) + 1 }, { id: 'colu', label: tall ? 'Upper outer columns' : 'Upper columns', fams: ['HEB', 'BOX', 'RC'], f: n > 6 ? 'BOX' : 'HEB', i: pick(n > 6 ? 'BOX' : 'HEB', 0, A / 330e3) + 1 });
      else g.push({ id: 'dia', label: 'Lower diagrid', fams: ['CHS', 'BOX'], f: 'CHS', i: pick('CHS', 0, A / 200e3) + 2 }, { id: 'diau', label: 'Upper diagrid', fams: ['CHS', 'BOX'], f: 'CHS', i: pick('CHS', 0, A / 420e3) + 2 });
      g.push({ id: 'beam', label: kind === 'tube' ? 'Spandrel beams' : tall ? 'Edge beams' : 'Floor beams', fams: ['IPE', 'HEB', 'WG', 'RC', 'GL'], f: 'IPE', i: pick('IPE', 13 * sp * sp * sp / 10 / fd) + 1 });
      if (tall) g.push({ id: 'floor', label: 'Floor girders', fams: ['IPE', 'HEB', 'WG'], f: 'HEB', i: 13 });
      if (tall) g.push({ id: 'core', label: 'Concrete core', fams: ['RCH'], f: 'RCH', i: Math.min(14, Math.round(2 + H / 28)) });
      if (kind === 'braced') g.push({ id: 'brace', label: 'Braces', fams: ['CHS', 'BOX', 'HEB'], f: 'CHS', i: slim(sp * 1.2) + 1 });
      if (kind === 'outrigger') g.push({ id: 'out', label: 'Outriggers and belt', fams: ['BOX', 'CHS'], f: 'BOX', i: 11 });
      return g;
    },
    build(s, p, S) {
      const b = new B(), n = s.H, m = tall ? Math.max(1, Math.ceil(n / 13)) : 1, K = Math.ceil(n / m), H = n * h0, ys = linspace(0, H, K), mh = H / K, fl = n / K, q = s.use === 'home' ? 2 : 3, red = n > 10 ? 0.7 : 1, gF = 4.6 + (s.use === 'home' ? 0.8 : 0), out = shape(p);
      const wAt = (y: number) => p.w * (1 - (p.taper ?? 0) / 100 * y / H), pt = (u: number, y: number): [number, number] => { const [x, z] = out(u), w = wAt(y), a = (p.twist ?? 0) * Math.PI / 180 * y / H, c = Math.cos(a), d = Math.sin(a); return [(x * c - z * d) * w, (x * d + z * c) * w]; };
      const T: Partial<Mem> = { kind: 'truss' }, V: Partial<Mem> = { kind: 'truss', virt: true }, lev: number[][] = [], mass: number[] = []; let gfa = 0, facade = 0;
      const half = (k: number, lo: string, up: string) => (k < K / 2 ? lo : up);
      if (!tall) {
        const nb = p.bays, sp = p.w / nb, g = ys.map((y, k) => linspace(-p.w / 2, p.w / 2, nb).map(x => linspace(-p.w / 2, p.w / 2, nb).map(z => b.n(x, y, z, k ? 0 : FIXED))));
        for (let k = 1; k <= K; k++) { for (let i = 0; i <= nb; i++) for (let j = 0; j <= nb; j++) {
          b.m(g[k - 1][i][j], g[k][i][j], half(k - 1, 'col', 'colu'), S(half(k - 1, 'col', 'colu')), { up: [i === 0 || i === nb || (i + j) % 2 ? 1 : 0, 0, i === 0 || i === nb || (i + j) % 2 ? 0 : 1], cont: k % 2 === 0, lb: mh * (kind === 'frame' ? 1.2 : 1) });
          for (const [i2, j2] of [[i + 1, j], [i, j + 1]]) { if (i2 > nb || j2 > nb) continue; const e = b.m(g[k][i][j], g[k][i2][j2], 'beam', S('beam'), { kind: kind === 'braced' ? 'truss' : 'beam', slab: 0, lbw: 2 }), edge = i2 > i ? j === 0 || j === nb : i === 0 || i === nb, w = sp / 2 * (edge ? 0.5 : 1); b.udl('G', e, [0, -gF * w - (edge ? 0.7 * mh : 0), 0]); b.udl('Q', e, [0, -q * w * red, 0]); }
          if (i < nb && j < nb) { b.m(g[k][i][j], g[k][i + 1][j + 1], 'v', LINK, V); if ((i + j) % 2) b.m(g[k][i + 1][j], g[k][i][j + 1], 'v', LINK, V); } }
          if (kind === 'braced') { const mid = Math.floor((nb - p.bb) / 2); for (let f = 0; f < 4; f++) for (let t = 0; t < Math.min(p.bb, nb); t++) { const at = (kk: number, i: number) => f === 0 ? g[kk][0][i] : f === 1 ? g[kk][nb][i] : f === 2 ? g[kk][i][0] : g[kk][i][nb], i = Math.max(0, mid) + t, br = (u: number, v: number) => b.m(u, v, 'brace', S('brace'), T);
            if (p.br === 0) { br(at(k - 1, i), at(k, i + 1)); br(at(k - 1, i + 1), at(k, i)); } else if (p.br === 1) { (k + t) % 2 ? br(at(k - 1, i), at(k, i + 1)) : br(at(k - 1, i + 1), at(k, i)); } else { const a = b.nodes[at(k, i)].p, c = b.nodes[at(k, i + 1)].p, md = b.n((a[0] + c[0]) / 2, a[1], (a[2] + c[2]) / 2); b.m(at(k, i), md, 'v', LINK, { virt: true }); b.m(md, at(k, i + 1), 'v', LINK, { virt: true }); br(at(k - 1, i), md); br(at(k - 1, i + 1), md); } } }
          lev.push([g[k][0][0], g[k][nb][0], g[k][nb][nb], g[k][0][nb], ...g[k][0].slice(1, -1), ...g[k][nb].slice(1, -1)]); mass.push(p.w * p.w * (gF + 0.3 * q + 1.2)); gfa += p.w * p.w; facade += 4 * p.w * mh; b.panel([g[k][0][0], g[k][nb][0], g[k][nb][nb], g[k][0][nb]], 'slab'); }
        for (let k = 0; k < K; k++) for (let i = 0; i < nb; i++) for (const f of [0, 1, 2, 3]) { const at = (kk: number, t: number) => f === 0 ? g[kk][0][t] : f === 1 ? g[kk][nb][t] : f === 2 ? g[kk][t][0] : g[kk][t][nb]; b.panel([at(k, i), at(k, i + 1), at(k + 1, i + 1), at(k + 1, i)], 'glass'); }
      } else {
        const np = kind === 'diagrid' ? 4 * p.bays : 4 * p.bays, cs = S('core').h, core = ys.map((y, k) => b.n(0, y, 0, k ? 0 : FIXED)), shift = (k: number) => kind === 'diagrid' && k % 2 ? 0.5 : 0, per = ys.map((y, k) => Array.from({ length: np }, (_, j) => { const [x, z] = pt((j + shift(k)) / np, y); return b.n(x, y, z, k ? 0 : FIXED); }));
        const outs = kind === 'outrigger' ? new Set(Array.from({ length: p.out }, (_, i) => Math.max(1, Math.min(K, Math.round(K * (p.at / 100 + (p.out > 1 ? i * (0.97 - p.at / 100) / (p.out - 1) : 0))))))) : new Set<number>();
        for (let k = 1; k <= K; k++) {
          b.m(core[k - 1], core[k], 'core', S('core'), { cont: true, lb: H * 0.9 > 60 ? 60 : H, up: [1, 0, 0] });
          const w = wAt(ys[k]), P = per[k], area = areaOf(P.map(i => b.nodes[i].p)), cr = Math.min(cs, w * 0.6), cor = Array.from({ length: 4 }, (_, i) => { const a = Math.PI / 4 + i * Math.PI / 2; return b.n(cr / Math.SQRT2 * Math.cos(a), ys[k], cr / Math.SQRT2 * Math.sin(a)); });
          cor.forEach(c => b.m(core[k], c, 'v', LINK, { virt: true, mult: 8 }));
          const net = Math.max(area * 0.5, area - cr * cr), perim = P.reduce((t, i, j) => t + b.len(i, P[(j + 1) % np]), 0); gfa += area * fl; facade += perim * mh * (1 + (p.twist ?? 0) / 260 + (p.round ?? 0) / 500);
          P.forEach((i, j) => { const x = b.nodes[i].p, c = cor.reduce((a, d) => b.len(d, i) < b.len(a, i) ? d : a), rig = outs.has(k) && kind === 'outrigger' && j % Math.max(1, Math.round(p.bays / 2)) === 0;
            const f = b.m(i, c, rig ? 'out' : 'floor', S(rig ? 'out' : 'floor'), { kind: 'truss', mult: rig ? 1 : fl, lbw: 2, lb: b.len(i, c) }), L = b.len(i, c), tr = net / np / L; b.udl('G', f, [0, -gF * tr * fl, 0]); b.udl('Q', f, [0, -q * red * tr * fl, 0]);
            const i2 = P[(j + 1) % np], e = b.m(i, i2, 'beam', S('beam'), { mult: fl, slab: 0, lbw: 2, kind: kind === 'tube' ? 'beam' : 'beam' }); b.udl('G', e, [0, -0.8 * mh, 0]); b.m(i, core[k], 'v', LINK, V);
            if (kind === 'diagrid') { const g = half(k - 1, 'dia', 'diau'), o = shift(k) ? [j, j + 1] : [j - 1, j]; for (const t of o) b.m(per[k - 1][(t + np) % np], i, g, S(g), { cont: true }); }
            else { const g = half(k - 1, 'col', 'colu'), r = Math.hypot(x[0], x[2]); b.m(per[k - 1][j], i, g, S(g), { lump: fl, cont: k % 2 === 0, lb: mh, up: kind === 'tube' ? [-x[2] / r, 0, x[0] / r] : [x[0] / r, 0, x[2] / r] }); }
            if (outs.has(k)) { if (rig) { const c0 = b.nodes[c].p; b.m(b.n(c0[0], ys[k - 1], c0[2]), i, 'out', S('out'), T); b.m(per[k - 1][j], c, 'out', S('out'), T); } b.m(per[k - 1][j], i2, 'out', S('out'), T); b.m(i, per[k - 1][(j + 1) % np], 'out', S('out'), T); }
            const a = per[k - 1]; if (kind === 'diagrid') { const o = shift(k) ? [j, j + 1] : [j - 1, j]; b.panel([a[(o[0] + np) % np], a[(o[1] + np) % np], i], 'glass'); b.panel([i, P[(j + 1) % np], a[(o[1] + np) % np]], 'glass'); } else b.panel([a[j], a[(j + 1) % np], P[(j + 1) % np], i], 'glass');
          });
          cor.forEach((c, i) => { if (k === 1 || outs.has(k)) { const c0 = b.nodes[c].p, d = b.n(c0[0], ys[k - 1], c0[2]); if (k > 1 || true) { if (ys[k - 1] === 0) b.nodes[d].fix = FIXED; else b.m(core[k - 1], d, 'v', LINK, { virt: true, mult: 8 }); } void i; } });
          for (let f = 0; f < Math.round(fl); f++) { const t = (f + 1) / Math.round(fl); b.panels.push({ mat: 'slab', v: P.map((i, j) => kind === 'diagrid' ? { a: i, b: i, t: 0 } : { a: per[k - 1][j], b: i, t }) }); if (kind === 'diagrid') break; }
          lev.push(P); mass.push(area * fl * (gF + 0.3 * q + 2.2));
        }
      }
      // wind on each level, both directions; shape and twist lower the drag
      const Cf = (1.35 - 0.55 * (p.round ?? 0) / 100) * (1 - 0.12 * (p.twist ?? 0) / 90), W = (id: string, dir: 0 | 2) => lev.forEach((L, k) => { const y = ys[k + 1], w = wAt(y), F = qp(s, y) * Cf * w * mh * (k === lev.length - 1 ? 0.5 : 1) * 0.95; for (const i of L) b.nodal(id, i, dir ? [0, 0, F / L.length] : [F / L.length, 0, 0]); }); W('W', 0); W('Wz', 2);
      // earthquake: equivalent static forces, code spectrum on ground type C
      const Tn = Math.max(0.1, (kind === 'frame' ? 0.085 : 0.05) * H ** 0.75), z = s.ag * 1.15 * 2.5 / DUCT[kind], Sd = (Tn < 0.6 ? z : Math.max(z * 0.6 / Tn, 0.2 * s.ag)) * (p.iso ? 0.38 : 1), tot = mass.reduce((a, c) => a + c, 0), Fb = Sd * tot * 0.85, mz = mass.reduce((a, c, k) => a + c * ys[k + 1], 0);
      if (s.ag) for (const [id, d] of [['E', 0], ['Ez', 2]] as const) lev.forEach((L, k) => { const F = Fb * mass[k] * ys[k + 1] / mz; for (const i of L) b.nodal(id, i, d ? [0, 0, F / L.length] : [F / L.length, 0, 0]); });
      b.case('Q');
      const combos: Combo[] = [{ id: 'full', label: '1.35 dead + 1.5 floors', f: { G: 1.35, Q: 1.5 }, uls: true, buck: true }, { id: 'wx', label: '1.35 dead + 1.5 wind + floors', f: { G: 1.35, W: 1.5, Q: 1.05 }, uls: true, buck: tall }, { id: 'wz', label: '1.35 dead + 1.5 cross wind + floors', f: { G: 1.35, Wz: 1.5, Q: 1.05 }, uls: true }, { id: 'up', label: 'Dead + 1.5 wind', f: { G: 1, W: 1.5 }, uls: true },
        ...(s.ag ? [{ id: 'ex', label: 'Earthquake + dead + 30% floors', f: { G: 1, Q: 0.3, E: 1 }, uls: true }, { id: 'ez', label: 'Cross earthquake + dead + 30% floors', f: { G: 1, Q: 0.3, Ez: 1 }, uls: true }] : []), { id: 'live', label: 'Wind only, for sway', f: { W: 1 }, uls: false }];
      b.extras.push({ label: 'Floors', eur: gfa * 105, co2: gfa * 62 }, { label: 'Façade', eur: facade * 480, co2: facade * 65 }); if (p.damper) b.extras.push({ label: 'Mass damper', eur: 900000 + gfa * 9, co2: 260000 }); if (p.iso) b.extras.push({ label: 'Isolation bearings', eur: 60000 + tot * 5.5, co2: tot * 0.25 });
      const roof = lev[lev.length - 1], info: Partial<Model> = { notes: [`Base shear in wind ${Math.round(sum(b.cases.W))} kN`, ...(s.ag ? [`Earthquake base shear ${Math.round(Fb)} kN`] : [])] };
      return { nodes: b.nodes, mems: b.mems, cases: b.cases, panels: b.panels, extras: b.extras, combos, alphaMin: 3, massQ: 0.3, modes: 3, area: gfa, test: s.ag ? 'quake' : 'wind', props: [['Height ÷ width', H / p.w, tall ? 4.5 : 0.7, tall ? 8 : 3.5]], ...info,
        checks: pr => { const c: Check[] = [], dx = Math.max(maxAbs(pr.disp({ W: 1 }), roof, 0), maxAbs(pr.disp({ Wz: 1 }), roof, 2)), lim = H / 500; c.push({ id: 'drift', label: 'Sway at the top, wind', val: dx * 1000, lim: lim * 1000, unit: 'mm', r: dx / lim, dp: 0, hint: 'Limit is height / 500.' });
          if (s.ag) { const de = Math.max(maxAbs(pr.disp({ E: 1 }), roof, 0), maxAbs(pr.disp({ Ez: 1 }), roof, 2)) * DUCT[kind], l = H * 0.0125; c.push({ id: 'edrift', label: 'Sway in the earthquake', val: de * 1000, lim: l * 1000, unit: 'mm', r: de / l, dp: 0, hint: 'Plastic sway, limit 1.25% of the height.' }); }
          if (H > 70) { const f = Math.min(...pr.freq.filter(x => x.kind.startsWith('sway')).map(x => x.f), 9), w = p.w * (1 - (p.taper ?? 0) / 300), V = Math.sqrt(2 * qp(s, H) / 2.4 / 0.00125 * 0.45), ar = 78.5e-3 * (V / (f * w)) ** 3.3 * (1 - 0.35 * (p.round ?? 0) / 100) * (1 - 0.3 * (p.twist ?? 0) / 90) * (1 - 0.4 * (p.taper ?? 0) / 50), rho = pr.mass / (w * w * H) * 1000, a = f * f * 3.8 * w * ar / (rho * 9.81 * Math.sqrt(p.damper ? 0.05 : 0.013)) / 9.81 * 1000, l = s.use === 'home' ? 15 : 22; c.push({ id: 'acc', label: 'Motion felt at the top', val: a, lim: l, unit: 'mg', r: a / l, dp: 1, hint: 'Peak acceleration in a yearly storm. People feel sick above this. Stiffen, reshape or fit a damper.' }); }
          if (s.gfa) c.push({ id: 'gfa', label: 'Floor area', val: gfa, lim: s.gfa, unit: 'm²', r: s.gfa / gfa, dp: 0, more: true, hint: 'The client needs this much space. Taper and rounding cost area.' }); return c; } };
    },
  };
}
const fd = 0.62 * 275e3;
const sum = (c: Case) => { let t = 0; c.nodal.forEach(f => { t += f[0]; }); return t; };
const areaOf = (P: [number, number, number][]) => { let a = 0; P.forEach((p, i) => { const q = P[(i + 1) % P.length]; a += p[0] * q[2] - q[0] * p[2]; }); return Math.abs(a) / 2; };

export const mframe = tower('mframe', 'Moment frame', 'frame', undefined, 'Stiff corners between beams and columns, no diagonals.', 'Sideways load bends every beam and column. Flexible and open, forgiving in earthquakes, costly in steel when tall.');
export const braced = tower('braced', 'Braced frame', 'braced', 'brace', 'Diagonals in the façade take the sideways load.', 'The braces turn wind into push and pull. Very stiff for its weight, but the braced columns want to lift off.');
export const coreT = tower('core', 'Concrete core', 'core', 'core', 'A hollow concrete mast does the standing up.', 'The core is one big cantilever: double its width and it is about eight times stiffer. The frame only carries floors.');
export const outrigger = tower('outrigger', 'Core and outriggers', 'outrigger', 'outrig', 'Arms link the core to the outer columns, like ski poles.', 'The arms use the full width of the tower to resist tipping. The first one helps most.');
export const tube = tower('tube', 'Framed tube', 'tube', 'tube', 'Close columns and deep beams make the façade the structure.', 'The whole perimeter works as a hollow box. Corners work hardest, a habit called shear lag.');
export const diagrid = tower('diagrid', 'Diagrid', 'diagrid', 'diagrid', 'A net of diagonals with no vertical columns.', 'Diagonals take gravity and wind at once. Steep ones suit tall slender towers, flat ones suit squat towers.');
