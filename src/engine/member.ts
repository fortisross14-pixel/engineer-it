// Member design checks, Eurocode style: resistance, flexural and lateral-torsional buckling, shear.
import { STEEL, CONC, FCAB, elastic, type Section, type Grades } from './sections.ts';
export interface Part { t: string; d: number; c: number; u: string }
export interface MemberCheck { u: number; mode: Mode; parts: Part[] }
export type Mode = 'tension' | 'buckling' | 'bending' | 'shear' | 'slack' | 'lateral buckling' | 'crushing';

export function chi(lam: number, al: number) { if (lam <= 0.2) return 1; const p = 0.5 * (1 + al * (lam - 0.2) + lam * lam); return Math.min(1, 1 / (p + Math.sqrt(p * p - lam * lam))); }
const PI2 = Math.PI ** 2;

/** N tension positive, Ms strong-axis moment, Mw weak-axis moment, lbs / lbw buckling lengths, amp second-order factor */
export function checkMember(s: Section, g: Grades, N: number, V: number, Ms: number, Mw: number, lbs: number, lbw: number, amp = 1, detail = false): MemberCheck {
  const parts: Part[] = detail ? [] : NONE, { E, G } = elastic(s, g), C = Math.max(0, -N), T = Math.max(0, N); Ms = Math.abs(Ms) * amp; Mw = Math.abs(Mw) * amp;
  const put = (t: string, d: number, c: number, u: string) => { if (detail) parts.push({ t, d, c, u }); };
  if (s.mat === 'cable') {
    const cap = s.A * FCAB; if (N < -0.5) { put('Cable goes slack', N, 0, 'kN'); return { u: 1.1 + Math.min(1, C / cap), mode: 'slack', parts }; }
    put('Tension', T, cap, 'kN'); return { u: T / cap, mode: 'tension', parts };
  }
  const Ncs = PI2 * E * s.Is / lbs ** 2, Ncw = PI2 * E * s.Iw / lbw ** 2; let u: number, mode: Mode, uv: number;
  if (s.mat === 'steel') {
    const fy = STEEL[g.steel].fy, Np = s.A * fy, I = s.fam === 'IPE' || s.fam === 'HEB' || s.fam === 'WG', a = s.fam === 'CHS' ? 0.21 : s.fam === 'BOX' ? 0.34 : 0;
    let xlt = 1; const Ws = s.Ws * (s.comp?.W ?? 1);
    if (I && Ms > 0 && !s.comp) { const Mcr = 1.13 * Math.sqrt(PI2 * E * s.Iw / lbw ** 2 * (G * s.J + PI2 * E * s.Cw / lbw ** 2)); xlt = chi(Math.sqrt(s.Ws * fy / Mcr), 0.34); }
    const Mrs = xlt * Ws * fy, Mrw = s.Ww * fy; let n: number, k = 1;
    if (C > 0) {
      const x = Math.min(chi(Math.sqrt(Np / Ncs), a || 0.34), chi(Math.sqrt(Np / Ncw), a || 0.49)), Nb = x * Np / 1.1; n = C / Nb; k = 1 / Math.max(0.15, 1 - C / Math.min(Ncs, 1e12)); k = Math.min(k, 4);
      put('Buckling resistance', C, Nb, 'kN');
    } else { n = T / Np; put('Tension', T, Np, 'kN'); }
    const m = k * (Ms / Mrs + Mw / Mrw);
    if (Ms > 0.5) put(xlt < 0.98 ? 'Bending, with lateral buckling' : 'Bending', Ms * k, Mrs, 'kNm'); if (Mw > 0.5) put('Sideways bending', Mw * k, Mrw, 'kNm');
    u = n + m; mode = n > m ? (C > 0 ? 'buckling' : 'tension') : xlt < 0.8 ? 'lateral buckling' : 'bending';
    const Vr = s.Av * fy / Math.sqrt(3); uv = V / Vr; put('Shear', V, Vr, 'kN');
  } else if (s.mat === 'timber') {
    const fc = 15.4e3, fm = 15.4e3, ft = 12.3e3, E05 = 9.6e6, rel = (I: number, L: number) => Math.sqrt(s.A * 24e3 / (PI2 * E05 * I / L ** 2));
    const kc = (l: number) => { if (l < 0.3) return 1; const k = 0.5 * (1 + 0.1 * (l - 0.3) + l * l); return 1 / (k + Math.sqrt(k * k - l * l)); };
    const x = Math.min(kc(rel(s.Is, lbs)), kc(rel(s.Iw, lbw))), Nr = C > 0 ? x * s.A * fc : s.A * ft;
    const lm = Math.sqrt(24e3 / (0.78 * s.b ** 2 * E05 / (s.h * lbw))), kcr = lm <= 0.75 ? 1 : lm <= 1.4 ? 1.56 - 0.75 * lm : 1 / lm ** 2;
    const Mrs = kcr * s.Ws * fm, Mrw = s.Ww * fm, n = (C || T) / Nr, m = Ms / Mrs + 0.7 * Mw / Mrw;
    put(C > 0 ? 'Buckling resistance' : 'Tension', C || T, Nr, 'kN'); put('Bending', Ms, Mrs, 'kNm'); if (Mw > 0.5) put('Sideways bending', Mw, Mrw, 'kNm');
    u = n + m; mode = n > m ? (C > 0 ? 'buckling' : 'tension') : 'bending'; const Vr = s.A * 0.67 * 0.67 * 2.24e3; uv = V / Vr; put('Shear', V, Vr, 'kN');
  } else {
    const fcd = CONC[g.conc].fck / 1.5, fyd = 435e3, pc = s.fam === 'PC', rho = 0.02, Nr = 0.85 * fcd * s.A + (pc ? 0 : rho * s.A * fyd);
    const lever = s.fam === 'RCH' ? 0.36 : 0.42, M0s = pc ? Math.min(0.0065 * s.A * 1400e3 * 0.85 * s.h, 0.75 * fcd * s.b * s.tf * 1.6 * 0.85 * s.h) : rho * s.A * fyd * lever * s.h, M0w = pc ? M0s * 0.3 : rho * s.A * fyd * lever * s.b;
    const ks = C > 0 ? 1 / Math.max(0.1, 1 - C / Ncs) : 1, kw = C > 0 ? 1 / Math.max(0.1, 1 - C / Ncw) : 1;
    const ms = (Ms + C * lbs / 400) * ks, mw = (Mw + C * lbw / 400) * kw, n = C > 0 ? C / Nr : T / (rho * s.A * fyd);
    const m = ms / (M0s + 0.38 * s.h * C) + (mw - (C * lbw / 400) * kw > 0 || kw > ks ? mw / (M0w + 0.38 * s.b * C) : 0);
    put(C > 0 ? 'Compression' : 'Tension (bars only)', C || T, C > 0 ? Nr : rho * s.A * fyd, 'kN'); put('Bending', ms, M0s + 0.38 * s.h * C, 'kNm'); if (Mw > 0.5) put('Sideways bending', mw, M0w + 0.38 * s.b * C, 'kNm');
    u = n + m; mode = n > m ? (C > 0 ? 'crushing' : 'tension') : 'bending'; const Vr = s.Av * 0.17 * fcd; uv = V / Vr; put('Shear', V, Vr, 'kN');
  }
  if (uv > u) { u = uv; mode = 'shear'; }
  return { u, mode, parts };
}
const NONE: Part[] = [];
