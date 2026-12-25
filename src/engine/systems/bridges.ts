import { B, PIN, ROLLX, FIXED, type Check, type Probe } from '../model.ts';
import { elastic, composite, section } from '../sections.ts';
import { type System, type Site, num, opt, pick, deckParam, deckOf, loadCrossbeams, windBridge, bridgeModel, slabEI, linspace, LIVE, type GroupDef } from './common.ts';

/** timber only where loads are light */ const noGL = (s: Site, g: GroupDef[]) => s.use === 'foot' || s.use === 'farm' ? g : g.map(q => ({ ...q, fams: q.fams.filter(f => f !== 'GL') }));
const fd = 0.62 * 275e3; // rough design stress for starting sizes
const lineLoad = (s: Site) => { const l = LIVE[s.use]; return s.W * (1.35 * (s.use === 'foot' ? 1 : 7) + 1.5 * l.q); };
/** cross-beam moment */ const xM = (s: Site, a: number) => (lineLoad(s) * a + 1.5 * LIVE[s.use].T * 0.8) * s.W / 8;
const totM = (s: Site, L: number) => lineLoad(s) * L * L / 8 + 1.5 * LIVE[s.use].T * L / 4;

export const girder: System = {
  id: 'girder', name: 'Girder bridge', fam: 'bridge', blurb: 'Beams side by side with a deck on top.', how: 'Bending does all the work, so the depth of the beams rules: twice as deep is about four times as strong for bending stiffness per kilo.',
  params: s => [num('n', 'Girders', 2, 8, 1, Math.max(2, Math.round(s.W / 2.6)), '', 'More girders share the load, fewer deeper ones use less steel.'),
    ...(s.maxPiers ? [num('piers', 'Piers', 0, s.maxPiers, 1, 0, '', 'Shorter spans, but piers cost money.')] : []),
    num('cross', 'Bracing lines per span', 2, 8, 1, 4, '', 'Cross-frames stop the girders rolling over sideways.'),
    ...(s.use === 'foot' || s.use === 'farm' ? [] : [opt('comp', 'Slab and girder', ['Separate', 'Composite'], 0, [null, 'composite'], 'Shear studs make the concrete slab part of the beam.')]),
    ...(s.use === 'foot' ? [opt('damper', 'Tuned damper', ['None', 'Fitted'], 0, [null, 'damper'], 'A sprung mass that cancels bounce.')] : []), deckParam(s)],
  groups: (s, p) => { const Lp = s.L / ((p.piers ?? 0) + 1), M = totM(s, Lp) / Math.min(p.n, 5); const f = Lp > 28 ? 'WG' : s.use === 'foot' || s.use === 'farm' ? (Lp < 18 ? 'GL' : 'HEB') : 'HEB'; return noGL(s, [
    { id: 'main', label: 'Main girders', fams: ['GL', 'IPE', 'HEB', 'WG', 'PC'], f, i: pick(f, M / (f === 'GL' ? 11e3 : fd)) + 1 }, { id: 'cross', label: 'Cross-frames', fams: ['IPE', 'HEB'], f: 'IPE', i: Lp > 20 ? 3 : 1 }]); },
  build(s, p, S, gr) {
    const b = new B(), np = p.piers ?? 0, sp = np + 1, per = Math.max(1, Math.ceil(8 / p.cross)), nseg = sp * p.cross * per, n = p.n, Lp = s.L / sp;
    const over = Math.min(1.1, s.W / n / 2), zs = linspace(-s.W / 2 + over, s.W / 2 - over, n - 1), gap = n > 1 ? zs[1] - zs[0] : s.W, d = deckOf(s, p.deck, gap);
    let main = S('main'); if (p.comp && d.id === 1 && main.mat === 'steel') main = composite(main, Math.min(gap, Lp / 4), d.t);
    const y = -main.h / 2, id = linspace(-s.L / 2, s.L / 2, nseg).map((x, i) => zs.map((z, j) => b.n(x, y, z, i % (p.cross * per) ? 0 : (i === 0 ? PIN : ROLLX))));
    const lv = LIVE[s.use], lb = Lp / p.cross * (d.id === 1 ? 0.7 : 1), Pt = lv.T * (n > 2 ? 1.35 / n : 0.6), dx = s.L / nseg;
    zs.forEach((_, j) => { const w = (j === 0 || j === n - 1 ? gap / 2 + over : gap) || s.W;
      for (let i = 0; i < nseg; i++) { const m = b.m(id[i][j], id[i + 1][j], 'main', main, { lb: Lp, lbw: lb, cont: i > 0, slab: slabEI(s.W, d.id) * 2 / n }), xm = -s.L / 2 + (i + 0.5) * dx;
        b.udl('G', m, [0, -d.g * w, 0]); b.udl('Q', m, [0, -lv.q * w, 0]); b.udl('Qh', m, [0, xm < 0 ? -lv.q * w : 0, 0]);
        if (lv.T) { const len = Math.max(dx * 2, 3), put = (c: string, x0: number) => { const o = Math.max(0, Math.min(xm + dx / 2, x0 + len / 2) - Math.max(xm - dx / 2, x0 - len / 2)); if (o > 0) b.udl(c, m, [0, -Pt * o / len / dx, 0]); }; put('T', sp % 2 ? 0 : -Lp / 2); put('Tq', -s.L / 2 + (sp > 1 ? Lp / 2 : s.L / 4)); } }
      b.case('T'); b.case('Tq'); });
    for (let i = 0; i <= nseg; i += per) for (let j = 0; j + 1 < n; j++) b.m(id[i][j], id[i][j + 1], 'cross', S('cross'), { slab: 0, lbw: 2.5 });
    for (let i = 0; i < nseg; i++) b.panels.push({ v: [id[i][0], id[i + 1][0], id[i + 1][n - 1], id[i][n - 1]].map(k => ({ a: k, b: k, t: 0 })), mat: d.mat });
    b.extras.push({ label: 'Deck', eur: s.L * s.W * d.eur, co2: s.L * s.W * d.co2 });
    if (np) b.extras.push({ label: 'Piers', eur: np * (9000 + s.W * 1700 + (s.depth ?? 5) * 900), co2: np * s.W * (s.depth ?? 5) * 260 }); if (p.damper) b.extras.push({ label: 'Tuned damper', eur: 16000, co2: 2500 });
    const dn = id.flat(); windBridge(b, s, dn, s.L); const h = main.h + d.t;
    return bridgeModel(b, s, dn, { span: Lp, damper: p.damper, props: [['Span ÷ depth', Lp / h, 18, 30]], piers: Array.from({ length: np }, (_, i) => ({ x: -s.L / 2 + Lp * (i + 1), y: -main.h, w: s.W * 0.85, d: 1 })) });
  },
};

export const TRUSS_TYPES = ['Warren', 'Pratt', 'Howe'];
export const truss: System = {
  id: 'truss', name: 'Truss bridge', fam: 'bridge', need: 'truss', blurb: 'Triangles that turn bending into push and pull.', how: 'One chord is squeezed, the other stretched, and the diagonals carry the shear. More depth means less chord force but longer, more slender struts.',
  params: s => [opt('type', 'Pattern', TRUSS_TYPES, 0, undefined, 'Pratt diagonals pull, Howe diagonals push. Long struts dislike pushing.'), opt('pos', 'Position', ['Deck below, truss above', 'Truss under the deck'], 0),
    num('h', 'Truss depth', 1, Math.max(3, Math.round(s.L / 5)), 0.25, s.L / 9, 'm', 'Chord force is moment ÷ depth.', 2), num('n', 'Panels', 4, 18, 2, Math.min(16, Math.max(4, 2 * Math.round(s.L / 10))), '', 'Short panels mean stubby, efficient struts but more joints.'),
    num('curve', 'Curved chord', 0, 100, 10, 0, '%', 'Follows the bending moment: deep in the middle, shallow at the ends.'), ...(s.use === 'foot' ? [opt('damper', 'Tuned damper', ['None', 'Fitted'], 0, [null, 'damper'])] : []), deckParam(s)],
  groups: (s, p) => { const F = totM(s, s.L) / 2 / p.h, w = xM(s, s.L / p.n), V = lineLoad(s) * s.L / 4; const small = s.use === 'foot'; return noGL(s, [
    { id: 'press', label: 'Compression chord', fams: ['CHS', 'BOX', 'HEB', 'GL'], f: small ? 'CHS' : 'BOX', i: pick(small ? 'CHS' : 'BOX', 0, F / 150e3) + 1 }, { id: 'pull', label: 'Tension chord', fams: ['CHS', 'BOX', 'HEB', 'GL'], f: small ? 'CHS' : 'BOX', i: pick(small ? 'CHS' : 'BOX', 0, F / 170e3) + 1 },
    { id: 'diag', label: 'Diagonals', fams: ['CHS', 'BOX', 'HEB', 'GL'], f: small ? 'CHS' : 'BOX', i: pick(small ? 'CHS' : 'BOX', 0, V * 1.3 / 120e3) }, { id: 'post', label: 'Posts', fams: ['CHS', 'BOX', 'HEB', 'GL'], f: small ? 'CHS' : 'BOX', i: pick(small ? 'CHS' : 'BOX', 0, V / 130e3) },
    { id: 'cross', label: 'Cross-beams', fams: ['IPE', 'HEB', 'WG'], f: 'HEB', i: pick('HEB', w / fd) + 1 }, { id: 'lat', label: 'Lateral bracing', fams: ['CHS'], f: 'CHS', i: small ? 3 : 7 }].filter(g => g.id !== 'post' || p.type > 0) as GroupDef[]); },
  build(s, p, S) {
    const b = new B(), under = p.pos === 1, sg = under ? -1 : 1, n = p.n, a = s.L / n, d = deckOf(s, p.deck, a), z0 = under ? s.W * 0.36 : s.W / 2 + 0.35, warren = p.type === 0;
    const hAt = (x: number) => p.h * (1 - p.curve / 100 * 0.85 * (2 * x / s.L) ** 2), load = under ? 'press' : 'pull', other = under ? 'pull' : 'press', L: number[][] = [[], []], O: number[][] = [[], []];
    [-z0, z0].forEach((z, k) => {
      for (let i = 0; i <= n; i++) L[k].push(b.n(-s.L / 2 + i * a, 0, z, i === 0 ? PIN : i === n ? ROLLX : 0));
      const xs = warren ? Array.from({ length: n }, (_, i) => -s.L / 2 + (i + 0.5) * a) : Array.from({ length: n - 1 }, (_, i) => -s.L / 2 + (i + 1) * a);
      xs.forEach(x => O[k].push(b.n(x, sg * hAt(x), z)));
      for (let i = 0; i < n; i++) b.m(L[k][i], L[k][i + 1], load, S(load), { cont: i % 3 > 0, slab: slabEI(s.W, d.id) }); for (let i = 0; i + 1 < O[k].length; i++) b.m(O[k][i], O[k][i + 1], other, S(other), { cont: i % 3 > 0 });
      if (warren) for (let i = 0; i < n; i++) { b.m(L[k][i], O[k][i], 'diag', S('diag')); b.m(O[k][i], L[k][i + 1], 'diag', S('diag')); }
      else {
        b.m(L[k][0], O[k][0], other, S(other)); b.m(L[k][n], O[k][n - 2], other, S(other));
        for (let i = 1; i < n; i++) b.m(L[k][i], O[k][i - 1], 'post', S('post'));
        for (let i = 1; i < n - 1; i++) { const left = i < n / 2, pratt = p.type === 1; // panel i → i+1
          const topOuter = under ? !pratt : pratt; // diagonal starts at the 'other' chord on the outer side
          const [u, v] = left ? (topOuter ? [O[k][i - 1], L[k][i + 1]] : [L[k][i], O[k][i]]) : (topOuter ? [O[k][i], L[k][i]] : [L[k][i + 1], O[k][i - 1]]);
          b.m(u, v, 'diag', S('diag'), { kind: 'truss' }); }
      }
    });
    const xb = L[0].map((l, i) => ({ x: -s.L / 2 + i * a, ms: [b.m(l, L[1][i], 'cross', S('cross'), { slab: 0, lbw: 2.5 })], t: i === 0 || i === n ? a / 2 : a, w: 2 * z0 })); loadCrossbeams(b, s, xb, d.g);
    if (under || p.h >= 5) O[0].forEach((o, i) => { b.m(o, O[1][i], 'lat', S('lat')); if (i) { b.m(O[0][i - 1], O[1][i], 'lat', S('lat'), { kind: 'truss' }); b.m(O[1][i - 1], O[0][i], 'lat', S('lat'), { kind: 'truss' }); } });
    if (under) { b.m(L[0][0], O[1][0], 'lat', S('lat'), { kind: 'truss' }); b.m(L[1][0], O[0][0], 'lat', S('lat'), { kind: 'truss' }); const e = O[0].length - 1; b.m(L[0][n], O[1][e], 'lat', S('lat'), { kind: 'truss' }); b.m(L[1][n], O[0][e], 'lat', S('lat'), { kind: 'truss' }); }
    for (let i = 0; i < n; i++) b.panel([L[0][i], L[0][i + 1], L[1][i + 1], L[1][i]], d.mat);
    b.extras.push({ label: 'Deck', eur: s.L * s.W * d.eur, co2: s.L * s.W * d.co2 }); if (p.damper) b.extras.push({ label: 'Tuned damper', eur: 16000, co2: 2500 });
    const dn = L.flat(); windBridge(b, s, dn, s.L); const ang = Math.atan2(p.h, warren ? a / 2 : a) * 180 / Math.PI;
    return bridgeModel(b, s, dn, { span: s.L, damper: p.damper, props: [['Span ÷ depth', s.L / p.h, 8, 13], ['Diagonal angle', ang, 42, 62]] });
  },
};

export const arch: System = {
  id: 'arch', name: 'Arch bridge', fam: 'bridge', need: 'arch', blurb: 'A curve in compression pushing on the ground.', how: 'With even load a parabola feels almost no bending. Load on one half pushes it out of shape. A flat arch pushes harder on its foundations.',
  params: s => [opt('kind', 'Arch', s.env === 'gorge' ? ['Under the deck', 'Tied, over the deck'] : ['Tied, over the deck', 'Under the deck'], 0, undefined, 'A tie takes the thrust, so the ground does not have to.'),
    num('f', 'Rise', Math.round(s.L * 0.08), Math.round(s.L * 0.32), 0.5, s.L / 6, 'm', 'Thrust is wL² ÷ 8 × rise.', 1), num('n', 'Panels', 6, 20, 2, Math.min(18, Math.max(8, 2 * Math.round(s.L / 14))), ''),
    opt('net', 'Hangers', ['Vertical', 'Network'], 0, [null, 'network'], 'Crossing hangers turn a tied arch into something like a truss.'), deckParam(s)],
  groups: (s, p) => { const H = lineLoad(s) * s.L ** 2 / 8 / p.f / 2, w = xM(s, s.L / p.n), tied = (s.env === 'gorge') === (p.kind === 1); return noGL(s, [
    { id: 'rib', label: 'Arch ribs', fams: ['BOX', 'CHS', 'RCH', 'GL'], f: 'BOX', i: pick('BOX', 0, H / 105e3) + 1 }, { id: 'tie', label: tied ? 'Tie beams' : 'Deck beams', fams: ['HEB', 'BOX', 'WG', 'GL'], f: tied ? 'BOX' : 'HEB', i: tied ? pick('BOX', 0, H / 150e3) : 13 },
    { id: 'hang', label: tied ? 'Hangers' : 'Posts', fams: tied ? ['CAB'] : ['CHS', 'BOX', 'HEB'], f: tied ? 'CAB' : 'CHS', i: tied ? pick('CAB', 0, lineLoad(s) * s.L / p.n / 2 / 600e3) + 2 : 12 },
    { id: 'cross', label: 'Cross-beams', fams: ['IPE', 'HEB', 'WG'], f: 'HEB', i: pick('HEB', w / fd) + 1 }, { id: 'lat', label: 'Rib bracing', fams: ['CHS'], f: 'CHS', i: 9 }] as GroupDef[]); },
  build(s, p, S) {
    const b = new B(), tied = (s.env === 'gorge') === (p.kind === 1), n = p.n, a = s.L / n, d = deckOf(s, p.deck, a), z0 = tied ? s.W / 2 + 0.5 : s.W * 0.36, top = -1.2 - S('rib').h / 2;
    const y = (x: number) => { const v = p.f * (1 - (2 * x / s.L) ** 2); return tied ? v : top - p.f + v; }, D: number[][] = [[], []], A: number[][] = [[], []], net = tied && p.net === 1;
    [-z0, z0].forEach((z, k) => {
      for (let i = 0; i <= n; i++) { const x = -s.L / 2 + i * a, e = i === 0 || i === n; D[k].push(b.n(x, 0, z, e ? (tied ? (i ? ROLLX : PIN) : ROLLX) : 0)); A[k].push(tied && e ? D[k][i] : b.n(x, y(x), z, e ? FIXED : 0)); }
      for (let i = 0; i < n; i++) { b.m(A[k][i], A[k][i + 1], 'rib', S('rib'), { cont: i % 2 > 0, lb: a * 1.2 }); b.m(D[k][i], D[k][i + 1], 'tie', S('tie'), { cont: i % 2 > 0, slab: slabEI(s.W, d.id) }); }
      const h = (u: number, v: number) => b.m(u, v, 'hang', S('hang'), { kind: tied ? 'cable' : 'beam' });
      if (net) for (let i = 1; i < n; i++) { const t = Math.max(1, Math.round(n / 12)); if (i - t > 0) h(D[k][i], A[k][i - t]); if (i + t < n) h(D[k][i], A[k][i + t]); if (i - t <= 0 || i + t >= n) h(D[k][i], A[k][i]); }
      else for (let i = 1; i < n; i++) h(D[k][i], A[k][i]);
    });
    const xb = D[0].map((l, i) => ({ x: -s.L / 2 + i * a, ms: [b.m(l, D[1][i], 'cross', S('cross'), { slab: 0, lbw: 2.5 })], t: i === 0 || i === n ? a / 2 : a, w: 2 * z0 })); loadCrossbeams(b, s, xb, d.g);
    const ok = (i: number) => !tied || y(-s.L / 2 + i * a) > 4.8; for (let i = 1; i < n; i++) { if (ok(i)) b.m(A[0][i], A[1][i], 'lat', S('lat')); if (i < n - 1 && ok(i) && ok(i + 1)) { b.m(A[0][i], A[1][i + 1], 'lat', S('lat'), { kind: 'truss' }); b.m(A[1][i], A[0][i + 1], 'lat', S('lat'), { kind: 'truss' }); } }
    if (!tied) { for (const i of [0, n - 1]) { b.m(A[0][i], A[1][i + 1], 'lat', S('lat'), { kind: 'truss' }); b.m(A[1][i], A[0][i + 1], 'lat', S('lat'), { kind: 'truss' }); } }
    for (let i = 0; i < n; i++) b.panel([D[0][i], D[0][i + 1], D[1][i + 1], D[1][i]], d.mat);
    b.extras.push({ label: 'Deck', eur: s.L * s.W * d.eur, co2: s.L * s.W * d.co2 }); if (!tied && s.env !== 'gorge') b.extras.push({ label: 'Thrust blocks', eur: 30000 + s.L * 900, co2: s.L * 900 });
    if (s.env === 'estuary') b.extras.push({ label: 'Approach spans', eur: 0.8 * s.L * s.W * 1500, co2: 0.8 * s.L * s.W * 700 }); if (s.env === 'estuary' || s.env === 'harbour') b.extras.push({ label: 'Lifting over water', eur: (s.env === 'estuary' ? 6.5 : 2.2) * s.L * s.L * s.W, co2: 0.2 * s.L * s.L * s.W });
    const dn = D.flat(); windBridge(b, s, dn, s.L);
    return bridgeModel(b, s, dn, { span: s.L, props: [['Rise ÷ span', p.f / s.L, 0.13, 0.24], ['Span ÷ rib depth', s.L / S('rib').h, 60, 140]] });
  },
};

/** Selberg flutter speed for a flat deck, m/s */
export function flutter(p: Probe, s: Site, m: number, box: boolean): Check[] {
  const v = p.freq.find(q => q.kind === 'vertical')?.f, t = p.freq.find(q => q.kind === 'torsional')?.f; const lim = 28 + 45 * s.qb; if (!v) return [];
  const Bw = s.W + 2, r = 0.33 * Bw, ft = t ?? (p.freq.at(-1)?.f ?? v) * 1.1, ratio = Math.min(0.97, v / ft), U = 3.7 * ft * Bw * Math.sqrt(m * r / (0.00125 * Bw ** 3) * (1 - ratio ** 2)) * (box ? 1 : 0.62);
  return [{ id: 'flut', label: 'Flutter wind speed', val: U, lim, unit: 'm/s', r: lim / U, dp: 0, more: true, hint: 'The wind at which twisting and bending feed each other, as at Tacoma Narrows. Raise twisting stiffness.' }];
}
export const boxTwist = (sec: ReturnType<typeof section>, W: number, box: boolean) => box ? { ...sec, J: sec.J + 2 * (W * Math.max(1.2, sec.h)) ** 2 / (2 * W / 0.014) / 2, name: sec.name } : sec;

export const stayed: System = {
  id: 'stayed', name: 'Cable-stayed bridge', fam: 'bridge', need: 'stay', blurb: 'Straight cables hang the deck from towers.', how: 'Each stay lifts the deck and squeezes it towards the tower. Tension the stays to carry the dead load and the deck barely bends.',
  params: s => [num('h', 'Tower height above deck', Math.round(s.L * 0.12), Math.round(s.L * 0.4), 1, s.L * 0.22, 'm', 'Taller towers mean steeper, more efficient stays.'), num('n', 'Stays per side', 3, Math.max(12, Math.min(22, Math.round(s.L / 22))), 1, Math.round(s.L / 24), '', 'Closer stays allow a thinner deck.'),
    num('lay', 'Layout: fan to harp', 0, 100, 10, 20, '%', 'Fan gathers stays at the top, harp keeps them parallel.'), num('side', 'Side span ÷ main', 30, 50, 2, 42, '%', 'Short side spans hold the tower back better but lift off their bearings.'),
    num('pre', 'Stay tension, share of dead load', 40, 120, 5, 80, '%', '100% leaves the deck almost unbent before traffic arrives.'), opt('shape', 'Tower', ['Portal', 'A-frame'], 0), deckParam(s, true)],
  groups: (s, p) => { const sp = s.L / (2 * p.n + 1), w = lineLoad(s) / 2, w2 = xM(s, sp); return [
    { id: 'deck', label: 'Deck edge girders', fams: ['WG', 'BOX', 'PC'], f: 'WG', i: Math.min(10, pick('WG', w * sp * sp * 2.4 / 10 / fd * 2) + 3) }, { id: 'stay', label: 'Stays', fams: ['CAB'], f: 'CAB', i: pick('CAB', 0, w * sp * 2 / 600e3) + 1 }, { id: 'back', label: 'Back stays', fams: ['CAB'], f: 'CAB', i: pick('CAB', 0, w * sp * 5 / 600e3) + 1 },
    { id: 'pylon', label: 'Towers', fams: ['RCH', 'BOX'], f: 'RCH', i: Math.min(12, Math.round(s.L / 45) + 1) }, { id: 'cross', label: 'Cross-beams', fams: ['HEB', 'WG', 'BOX'], f: 'WG', i: pick('WG', w2 / fd) + 1 }]; },
  build(s, p, S, gr) {
    const b = new B(), M = s.L, sd = M * p.side / 100, n = p.n, sm = M / (2 * n + 1), ss = sd / n, z0 = s.W / 2 + 0.8, dep = s.depth ?? 20, box = p.deck === 2, d = deckOf(s, p.deck, sm), ds = boxTwist(S('deck'), s.W, box);
    const xs: number[] = []; for (let i = n; i > 0; i--) xs.push(-M / 2 - i * ss); xs.push(-M / 2); for (let i = 1; i <= n; i++) xs.push(-M / 2 + i * sm); xs.push(...xs.slice().reverse().map(x => -x));
    const D = [-z0, z0].map(z => xs.map(x => b.n(x, 0, z, Math.abs(Math.abs(x) - (M / 2 + sd)) < 1e-6 ? (x < 0 ? 6 : 6) : 0)));
    const wd = (s.W * d.g + 2 * ds.A * elastic(ds, gr).gam) / 2 + S('cross').A * elastic(S('cross'), gr).gam * z0 / sm, tz = (y: number) => p.shape === 1 ? (z0 + 1.6) * (1 - 0.86 * Math.max(0, y) / p.h) + (y < 0 ? -y * 0.05 : 0) : z0 + 1.6;
    const lay = p.lay / 100, ay = (i: number) => p.h * (1 - lay * 0.72 * (n - i) / n) - (1 - lay) * (n - i) * Math.min(1.6, p.h * 0.03);
    for (const sx of [-1, 1]) { const X = sx * M / 2, ys = [...new Set([-dep, -dep / 2, 0, ...Array.from({ length: n }, (_, i) => Math.round(ay(i + 1) * 100) / 100)])].sort((a, c) => a - c); if (ys[3] > p.h * 0.45) ys.splice(3, 0, ys[3] / 2);
      const legs = [-1, 1].map(k => ys.map((y, i) => b.n(X, y, k * tz(y), i ? 0 : FIXED)));
      legs.forEach((l, k) => { for (let i = 0; i + 1 < l.length; i++) b.m(l[i], l[i + 1], 'pylon', S('pylon'), { lb: ys[i + 1] <= 0 ? dep : p.h * 0.7, lbw: ys[i + 1] <= 0 ? dep : p.h * 0.5, cont: true });
        b.m(D[k][xs.findIndex(x => Math.abs(x - X) < 1e-6)], l[ys.indexOf(0)], 'v', section('HEB', 18), { virt: true });
        for (let i = 1; i <= n; i++) { const at = l[ys.indexOf(Math.round(ay(i) * 100) / 100)]; for (const [dir, sp, g] of [[-sx, sm, 'stay'], [sx, ss, i === n ? 'back' : 'stay']] as const) { const dn = D[k][xs.findIndex(x => Math.abs(x - (X + dir * i * sp)) < 1e-6)], L = b.len(at, dn), trib = g === 'back' ? 0 : sp, Pv = wd * trib * p.pre / 100;
          let P0 = Pv * L / ay(i); if (g === 'back') { const Hm = wd * sm * p.pre / 100 * (i * sm) / ay(i); let bal = 0; for (let q = 1; q < n; q++) bal += wd * p.pre / 100 * (sm * q * sm - ss * q * ss) / ay(q); P0 = Math.max(0, (Hm + bal) / (i * ss) * L); }
          b.m(at, dn, g, S(g), { kind: 'cable', P0 }); } } });
      for (const y of [-dep / 2, ys[ys.length - 1]]) if (tz(y) > 1 || p.shape === 0) b.m(legs[0][ys.indexOf(y)], legs[1][ys.indexOf(y)], 'pylon', S('pylon'), { up: [0, 1, 0] });
    }
    D.forEach(l => { for (let i = 0; i + 1 < l.length; i++) b.m(l[i], l[i + 1], 'deck', ds, { cont: i % 2 > 0, slab: slabEI(s.W, d.id) }); });
    const xb = xs.map((x, i) => ({ x, ms: [b.m(D[0][i], D[1][i], 'cross', S('cross'), { slab: 0, lbw: 2.5 })], t: ((xs[i + 1] ?? x) - (xs[i - 1] ?? x)) / 2, w: 2 * z0 })); loadCrossbeams(b, s, xb, d.g);
    for (let i = 0; i + 1 < xs.length; i++) b.panel([D[0][i], D[0][i + 1], D[1][i + 1], D[1][i]], d.mat);
    const tot = M + 2 * sd; b.extras.push({ label: 'Deck', eur: tot * s.W * d.eur, co2: tot * s.W * d.co2 }); const dn = D.flat(), ends = [D[0][0], D[1][0], D[0].at(-1)!, D[1].at(-1)!]; windBridge(b, s, dn, tot, box ? 0.5 : 1);
    const mdl = bridgeModel(b, s, dn, { span: M, defl: 400, modes: 8, props: [['Tower ÷ span', p.h / M, 0.18, 0.27], ['Span ÷ deck depth', M / ds.h, 90, 220]],
      checks2: pr => { const up = Math.max(0, ...['full', 'half'].map(k => Math.max(...pr.reac(k === 'full' ? { G: 1, Q: 0.4 } : { G: 1, Qh: 0.4 }).filter(r => ends.includes(r.n)).map(r => -r.f[1])))); void up; return [...flutter(pr, s, 2 * wd / 9.81, box)]; } });
    mdl.lane = { y: 0, x0: xs[0], x1: xs.at(-1)!, w: s.W }; mdl.half = M / 2 + sd; return mdl;
  },
};

export const suspension: System = {
  id: 'suspension', name: 'Suspension bridge', fam: 'bridge', need: 'susp', blurb: 'One great cable in pure tension.', how: 'The cable takes the shape of its load. Its own tension is what makes it stiff, so a heavier bridge is a steadier one.',
  params: s => [num('sag', 'Cable sag', Math.round(s.L * 0.06), Math.round(s.L * 0.15), 1, s.L / 10, 'm', 'Less sag, more tension, stiffer bridge, bigger anchorages.'), num('n', 'Hangers', 24, 64, 4, s.L / 18, ''), num('side', 'Side span ÷ main', 20, 45, 5, 30, '%'), deckParam(s, true)],
  groups: (s, p) => { const w = lineLoad(s) / 2, H = w * s.L ** 2 / 8 / p.sag, sp = s.L / p.n; return [
    { id: 'cable', label: 'Main cables', fams: ['CAB'], f: 'CAB', i: pick('CAB', 0, H * 1.25 / 800e3) + 1 }, { id: 'hang', label: 'Hangers', fams: ['CAB'], f: 'CAB', i: pick('CAB', 0, w * sp / 450e3) + 1 }, { id: 'deck', label: 'Stiffening girders', fams: ['WG', 'BOX'], f: 'WG', i: pick('WG', w * sp * sp / 9 / fd) + 1 },
    { id: 'pylon', label: 'Towers', fams: ['RCH', 'BOX'], f: 'RCH', i: Math.min(12, Math.round(s.L / 160) + 2) }, { id: 'cross', label: 'Cross-beams', fams: ['WG', 'BOX'], f: 'WG', i: pick('WG', xM(s, sp) / fd) + 1 }]; },
  build(s, p, S, gr) {
    const b = new B(), M = s.L, n = p.n, a = M / n, z0 = s.W / 2 + 1, low = 3, top = low + p.sag, dep = s.depth ?? 30, box = p.deck === 2, d = deckOf(s, p.deck, Math.min(a, 12)), ds = boxTwist(S('deck'), s.W, box), sd = M * p.side / 100;
    const cg = S('cable').A * elastic(S('cable'), gr).gam, wd = (s.W * d.g) / 2 + ds.A * elastic(ds, gr).gam + S('cross').A * elastic(S('cross'), gr).gam * z0 / a, w = wd + cg, H = w * M * M / 8 / p.sag, y = (x: number) => low + p.sag * (2 * x / M) ** 2, xs = linspace(-M / 2, M / 2, n);
    const D: number[][] = [[], []];
    [-z0, z0].forEach((z, k) => {
      const C = xs.map(x => b.n(x, y(x), z)); xs.forEach((x, i) => D[k].push(b.n(x, 0, z, i === 0 ? 7 : i === n ? 6 : 0)));
      for (let i = 0; i < n; i++) { const L = b.len(C[i], C[i + 1]); b.m(C[i], C[i + 1], 'cable', S('cable'), { kind: 'cable', P0: H * L / a, cont: true }); b.m(D[k][i], D[k][i + 1], 'deck', ds, { cont: i % 2 > 0, slab: slabEI(s.W, d.id) }); }
      for (let i = 1; i < n; i++) b.m(C[i], D[k][i], 'hang', S('hang'), { kind: 'cable', P0: wd * a });
      for (const [i, sx] of [[0, -1], [n, 1]] as const) { const an = b.n(sx * (M / 2 + sd), 0, z, PIN), L = b.len(C[i], an); b.m(C[i], an, 'cable', S('cable'), { kind: 'cable', P0: H * L / sd, cont: true });
        const ys = [-dep, -dep / 2, 0.02, top / 2]; let prev = b.n(sx * M / 2, ys[0], z + Math.sign(z) * 0.01, FIXED); for (const yy of [...ys.slice(1), top]) { const q = yy === top ? C[i] : b.n(sx * M / 2 + sx * 0.02, yy, z); b.m(prev, q, 'pylon', S('pylon'), { lb: (top + dep) * 0.7, lbw: (top + dep) / 3, cont: true }); prev = q; } }
    });
    for (const sx of [-1, 1]) for (const yy of [-dep / 2, top / 2]) b.m(b.n(sx * M / 2 + sx * 0.02, yy, -z0), b.n(sx * M / 2 + sx * 0.02, yy, z0), 'pylon', S('pylon'), { up: [0, 1, 0] }); b.m(b.n(-M / 2, top, -z0), b.n(-M / 2, top, z0), 'pylon', S('pylon'), { up: [0, 1, 0] }); b.m(b.n(M / 2, top, -z0), b.n(M / 2, top, z0), 'pylon', S('pylon'), { up: [0, 1, 0] });
    const xb = xs.map((x, i) => ({ x, ms: [b.m(D[0][i], D[1][i], 'cross', S('cross'), { slab: 0, lbw: 2.5 })], t: i === 0 || i === n ? a / 2 : a, w: 2 * z0 })); loadCrossbeams(b, s, xb, d.g);
    for (let i = 0; i < n; i++) b.panel([D[0][i], D[0][i + 1], D[1][i + 1], D[1][i]], d.mat);
    b.extras.push({ label: 'Deck', eur: M * s.W * d.eur, co2: M * s.W * d.co2 }, { label: 'Side spans', eur: 2 * sd * s.W * 420, co2: 2 * sd * s.W * 180 }); const dn = D.flat(); windBridge(b, s, dn, M, box ? 0.5 : 1);
    const m = bridgeModel(b, s, dn, { span: M, defl: 180, modes: 9, props: [['Sag ÷ span', p.sag / M, 0.085, 0.115], ['Span ÷ deck depth', M / ds.h, 160, 420]], checks2: pr => flutter(pr, s, 2 * w / 9.81, box) }); m.lane = { y: 0, x0: -M / 2, x1: M / 2, w: s.W }; m.half = M / 2 + sd; return m;
  },
};

