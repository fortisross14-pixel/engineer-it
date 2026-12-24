// Section catalogue. Units: m, kN. Is/Ws = strong axis (bending in the member's vertical plane), Iw/Ww = weak axis.
export type Fam = 'IPE' | 'HEB' | 'WG' | 'CHS' | 'BOX' | 'CAB' | 'GL' | 'RC' | 'RCH' | 'PC';
export type MatKind = 'steel' | 'cable' | 'timber' | 'concrete';
export interface Section {
  fam: Fam; i: number; name: string; mat: MatKind;
  h: number; b: number; tw: number; tf: number;
  A: number; Is: number; Iw: number; J: number; Ws: number; Ww: number; Av: number; Cw: number;
  /** composite slab on top: multiplies the sagging capacity */ comp?: { I: number; W: number };
}

const IPE: number[][] = [[100, 55, 4.1, 5.7], [140, 73, 4.7, 6.9], [180, 91, 5.3, 8], [200, 100, 5.6, 8.5], [240, 120, 6.2, 9.8], [270, 135, 6.6, 10.2], [300, 150, 7.1, 10.7], [330, 160, 7.5, 11.5], [360, 170, 8, 12.7], [400, 180, 8.6, 13.5], [450, 190, 9.4, 14.6], [500, 200, 10.2, 16], [550, 210, 11.1, 17.2], [600, 220, 12, 19]];
const HEB: number[][] = [[100, 100, 6, 10], [120, 120, 6.5, 11], [140, 140, 7, 12], [160, 160, 8, 13], [180, 180, 8.5, 14], [200, 200, 9, 15], [220, 220, 9.5, 16], [240, 240, 10, 17], [260, 260, 10, 17.5], [300, 300, 11, 19], [340, 300, 12, 21.5], [400, 300, 13.5, 24], [450, 300, 14, 26], [500, 300, 14.5, 28], [600, 300, 15.5, 30], [700, 300, 17, 32], [800, 300, 17.5, 33], [900, 300, 18.5, 35], [1000, 300, 19, 36]];
const WG = [600, 700, 800, 900, 1000, 1200, 1400, 1600, 1800, 2000, 2300, 2600, 3000, 3500, 4000, 4600];
const CHS: number[][] = [[48, 3.2], [60, 4], [76, 4], [89, 5], [114, 5], [140, 6.3], [168, 6.3], [194, 8], [219, 8], [245, 10], [273, 10], [324, 12.5], [356, 12.5], [406, 16], [457, 16], [508, 20], [610, 20], [711, 25], [813, 30], [914, 32], [1067, 36], [1219, 40], [1420, 50], [1620, 60]];
const BOX: number[][] = [[80, 5], [100, 6.3], [120, 8], [150, 8], [180, 10], [200, 12.5], [250, 12.5], [300, 16], [350, 16], [400, 20], [450, 25], [500, 25], [550, 30], [600, 35], [700, 40], [800, 45], [900, 50], [1000, 60], [1200, 70], [1400, 80], [1700, 90], [2000, 100], [2400, 110], [2800, 120]];
const CAB = [12, 16, 20, 26, 32, 40, 50, 62, 76, 92, 110, 130, 155, 185, 220, 270, 330, 400, 480, 570, 670, 780, 900, 1050, 1200];
const GL: number[][] = [[160, 100], [200, 120], [240, 140], [320, 140], [400, 160], [480, 180], [560, 200], [640, 200], [720, 220], [840, 240], [960, 240], [1120, 260], [1280, 280], [1480, 300], [1700, 320], [2000, 340]];
const RC: number[][] = [[300, 250], [350, 300], [400, 300], [450, 350], [500, 400], [600, 400], [600, 600], [700, 700], [800, 800], [900, 900], [1000, 1000], [1200, 1200], [1400, 1400], [1600, 1600], [1900, 1900], [2200, 2200], [2600, 2600]];
const RCH: number[][] = [[1500, 250], [2000, 300], [2500, 300], [3000, 350], [3600, 400], [4200, 450], [5000, 500], [6000, 600], [7000, 700], [8000, 800], [9500, 900], [11000, 1000], [13000, 1100], [15000, 1200], [18000, 1300], [21000, 1400]];
const PC = [700, 850, 1000, 1200, 1400, 1700, 2000, 2400, 2800, 3300, 3900, 4600];

const N: Record<Fam, number> = { IPE: IPE.length, HEB: HEB.length, WG: WG.length, CHS: CHS.length, BOX: BOX.length, CAB: CAB.length, GL: GL.length, RC: RC.length, RCH: RCH.length, PC: PC.length };
export const famSize = (f: Fam) => N[f];
export const FAM_LABEL: Record<Fam, string> = { IPE: 'IPE beam', HEB: 'HEB column', WG: 'Plate girder', CHS: 'Round tube', BOX: 'Steel box', CAB: 'Strand cable', GL: 'Glulam timber', RC: 'Reinforced concrete', RCH: 'Hollow concrete', PC: 'Prestressed girder' };

function iShape(h: number, b: number, tw: number, tf: number) {
  const hw = h - 2 * tf, A = 2 * b * tf + hw * tw;
  const Is = (b * h ** 3 - (b - tw) * hw ** 3) / 12, Iw = (2 * tf * b ** 3 + hw * tw ** 3) / 12;
  const Ws = b * tf * (h - tf) + tw * hw * hw / 4, Ww = tf * b * b / 2 + hw * tw * tw / 4;
  return { A, Is, Iw, Ws, Ww, J: (2 * b * tf ** 3 + hw * tw ** 3) / 3, Av: h * tw, Cw: Iw * (h - tf) ** 2 / 4 };
}
function boxShape(h: number, b: number, t: number, tw = t) {
  const hi = h - 2 * t, bi = b - 2 * tw, A = h * b - hi * bi, Am = (h - t) * (b - tw);
  return { A, Is: (b * h ** 3 - bi * hi ** 3) / 12, Iw: (h * b ** 3 - hi * bi ** 3) / 12, Ws: (b * h * h - bi * hi * hi) / 4, Ww: (h * b * b - hi * bi * bi) / 4, J: 4 * Am * Am / (2 * (h - t) / tw + 2 * (b - tw) / t), Av: 2 * h * tw, Cw: 0 };
}
const cache = new Map<string, Section>();
export function section(fam: Fam, i: number): Section {
  i = Math.max(0, Math.min(N[fam] - 1, Math.round(i)));
  const key = fam + i, hit = cache.get(key);
  if (hit) return hit;
  let s: Section;
  const base = { fam, i, tw: 0, tf: 0, Cw: 0 };
  switch (fam) {
    case 'IPE': case 'HEB': {
      const [h, b, tw, tf] = (fam === 'IPE' ? IPE : HEB)[i].map(v => v / 1000);
      s = { ...base, name: `${fam} ${(fam === 'IPE' ? IPE : HEB)[i][0]}`, mat: 'steel', h, b, tw, tf, ...iShape(h, b, tw, tf) }; break;
    }
    case 'WG': {
      const h = WG[i] / 1000, b = Math.min(0.9, 0.22 + h * 0.2), tf = 0.016 + h * 0.013, tw = 0.009 + h * 0.0045;
      s = { ...base, name: `Girder ${WG[i]}`, mat: 'steel', h, b, tw, tf, ...iShape(h, b, tw, tf) }; break;
    }
    case 'CHS': {
      const [d, t] = CHS[i].map(v => v / 1000), di = d - 2 * t;
      const I = Math.PI * (d ** 4 - di ** 4) / 64, A = Math.PI * (d * d - di * di) / 4, W = (d ** 3 - di ** 3) / 6;
      s = { ...base, name: `CHS ${CHS[i][0]}×${CHS[i][1]}`, mat: 'steel', h: d, b: d, tw: t, tf: t, A, Is: I, Iw: I, J: 2 * I, Ws: W, Ww: W, Av: 2 * A / Math.PI }; break;
    }
    case 'BOX': {
      const [h, t] = BOX[i].map(v => v / 1000);
      s = { ...base, name: `Box ${BOX[i][0]}×${BOX[i][1]}`, mat: 'steel', h, b: h, tw: t, tf: t, ...boxShape(h, h, t) }; break;
    }
    case 'CAB': {
      const d = CAB[i] / 1000, A = Math.PI * d * d / 4 * 0.77, I = A * d * d / 200;
      s = { ...base, name: `Cable ⌀${CAB[i]}`, mat: 'cable', h: d, b: d, A, Is: I, Iw: I, J: I, Ws: 1, Ww: 1, Av: A }; break;
    }
    case 'GL': case 'RC': {
      const [h, b] = (fam === 'GL' ? GL : RC)[i].map(v => v / 1000), lo = Math.min(h, b), hi = Math.max(h, b);
      s = { ...base, name: `${fam === 'GL' ? 'Glulam' : 'RC'} ${h * 1000}×${b * 1000}`, mat: fam === 'GL' ? 'timber' : 'concrete', h, b, A: h * b, Is: b * h ** 3 / 12, Iw: h * b ** 3 / 12, J: hi * lo ** 3 * (1 / 3 - 0.21 * lo / hi), Ws: b * h * h / 6, Ww: h * b * b / 6, Av: h * b * 0.83 }; break;
    }
    case 'RCH': {
      const [h, t] = RCH[i].map(v => v / 1000);
      s = { ...base, name: `RC tube ${h.toFixed(1)} m`, mat: 'concrete', h, b: h, tw: t, tf: t, ...boxShape(h, h, t) }; break;
    }
    case 'PC': {
      const h = PC[i] / 1000, b = 0.45 + h * 0.3, tw = 0.16 + h * 0.045, tf = 0.12 + h * 0.06;
      s = { ...base, name: `PC girder ${PC[i]}`, mat: 'concrete', h, b, tw, tf, ...iShape(h, b, tw, tf) }; break;
    }
  }
  cache.set(key, s);
  return s;
}

/** Steel girder acting together with the concrete slab above it (full shear connection, n = 9). */
export function composite(s: Section, beff: number, t: number): Section {
  const n = 9, As = beff * t / n, yc = s.h + t / 2, yb = (s.A * s.h / 2 + As * yc) / (s.A + As);
  const I = s.Is + s.A * (yb - s.h / 2) ** 2 + beff * t ** 3 / 12 / n + As * (yc - yb) ** 2;
  return { ...s, name: s.name + ' + slab', comp: { I: I / s.Is, W: Math.max(1, I / yb / s.Ws * 1.12) } };
}

export interface Grades { steel: 'S275' | 'S355' | 'S460'; conc: 'C30' | 'C50' | 'C80' }
export const STEEL = { S275: { fy: 275e3, cost: 1, co2: 1 }, S355: { fy: 355e3, cost: 1.07, co2: 1.02 }, S460: { fy: 460e3, cost: 1.24, co2: 1.06 } };
export const CONC = { C30: { fck: 30e3, E: 33e6, cost: 1, co2: 1 }, C50: { fck: 50e3, E: 37e6, cost: 1.16, co2: 1.2 }, C80: { fck: 80e3, E: 42e6, cost: 1.42, co2: 1.42 } };
export const FCAB = 1000e3; // design strength of locked-coil / parallel strand, kN/m²

export function elastic(s: Section, g: Grades) {
  switch (s.mat) {
    case 'steel': return { E: 210e6, G: 81e6, gam: 78.5 };
    case 'cable': return { E: 185e6, G: 70e6, gam: 82 };
    case 'timber': return { E: 11.6e6, G: 0.65e6, gam: 4.6 };
    case 'concrete': { const E = CONC[g.conc].E * (s.fam === 'PC' ? 1 : 0.7); return { E, G: E / 2.4, gam: 25 }; }
  }
}
/** Installed price per kg (steel, cable) or per m³, and embodied carbon per the same unit. */
export function rates(s: Section, g: Grades) {
  switch (s.fam) {
    case 'IPE': return { m: 7850, eur: 3.1 * STEEL[g.steel].cost, co2: 1.5 * STEEL[g.steel].co2 };
    case 'HEB': return { m: 7850, eur: 3.2 * STEEL[g.steel].cost, co2: 1.5 * STEEL[g.steel].co2 };
    case 'WG': return { m: 7850, eur: 3.9 * STEEL[g.steel].cost, co2: 2.1 * STEEL[g.steel].co2 };
    case 'CHS': return { m: 7850, eur: 4.3 * STEEL[g.steel].cost, co2: 2.0 * STEEL[g.steel].co2 };
    case 'BOX': return { m: 7850, eur: 4.5 * STEEL[g.steel].cost, co2: 2.2 * STEEL[g.steel].co2 };
    case 'CAB': return { m: 8200, eur: s.h > 0.3 ? 8.5 : 13, co2: 2.9 };
    case 'GL': return { m: 1, eur: 1750, co2: 105 };
    case 'RC': return { m: 1, eur: 720 * CONC[g.conc].cost, co2: 430 * CONC[g.conc].co2 };
    case 'RCH': return { m: 1, eur: 820 * CONC[g.conc].cost, co2: 440 * CONC[g.conc].co2 };
    case 'PC': return { m: 1, eur: 1250 * CONC[g.conc].cost, co2: 520 * CONC[g.conc].co2 };
  }
}
/** Shop and site cost of one member end. */
export function jointCost(s: Section) {
  switch (s.mat) {
    case 'steel': return 40 + 21000 * s.A;
    case 'cable': return 400 + 90000 * s.A;
    case 'timber': return 70 + 700 * s.A;
    case 'concrete': return 0;
  }
}
