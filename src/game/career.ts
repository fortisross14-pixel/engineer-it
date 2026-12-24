import { TEMPLATES, TPL } from './projects.ts'; import { SYSTEMS } from '../engine/systems/index.ts'; import type { Scheme } from '../engine/design.ts'; import type { Prices } from '../engine/analysis.ts'; import type { Site } from '../engine/systems/common.ts';
import { CLIENTS, WISHES, GRADES, type Score } from './score.ts';
export const MAX_JOBS = 12, MAX_LEVEL = 10, COMPLETE_AT = 5;
export interface Offer { id: string; tpl: string; v: number; place: string; client: string; wishes: string[]; tag: 'match' | 'safe' | 'stretch' | 'teaser'; level: number }
export interface Built { tpl: string; v: number; place: string; client: string; scheme: Scheme; score: Score; cost: number; mass: number; carbon: number; fee: number; thumb?: string; year: number; insight: number }
export interface Current { offer: Offer; schemes: Scheme[]; active: number; attempts: number }
export interface Career { name: string; pro: string; seed: number; level: number; cash: number; rep: number; strikes: number; tools: string[]; built: Built[]; offers: Offer[]; current: Current | null; last: string | null; status: 'active' | 'done' | 'closed'; year: number }
export interface Legacy { name: string; pro: string; rank: string; jobs: number; avg: number; top: number; best?: { tpl: string; place: string; grade: string; thumb?: string }; works: { tpl: string; place: string; grade: string }[] }
export interface Meta { known: string[]; insight: number; quizzed: string[]; best: Record<string, string>; legacy: Legacy[]; careers: number; seen: string[] }
export interface Settings { sound: number; music: number; motion: boolean; quality: 'auto' | 'low' | 'high'; labels: boolean }
export interface Save { v: 1; rev: number; at: number; meta: Meta; career: Career | null; settings: Settings }
export const freshSave = (): Save => ({ v: 1, rev: 0, at: 0, meta: { known: [], insight: 2, quizzed: [], best: {}, legacy: [], careers: 0, seen: [] }, career: null, settings: { sound: 0.7, music: 0.4, motion: true, quality: 'auto', labels: true } });

export const RANKS = [{ rep: 0, t: 'Graduate engineer' }, { rep: 20, t: 'Project engineer' }, { rep: 55, t: 'Senior engineer' }, { rep: 110, t: 'Associate' }, { rep: 180, t: 'Principal' }, { rep: 270, t: 'Master builder' }];
export const rankOf = (rep: number) => [...RANKS].reverse().find(r => rep >= r.rep)!;
export interface Pro { id: string; name: string; text: string; need: string; open: (m: Meta) => boolean }
export const PROS: Pro[] = [
  { id: 'general', name: 'Generalist', text: 'Starts with 2 extra insight', need: '', open: () => true }, { id: 'bridge', name: 'Bridge specialist', text: 'Bridge connections cost 15% less', need: '', open: () => true },
  { id: 'building', name: 'Buildings specialist', text: 'Foundations cost 15% less on buildings', need: 'Finish a career with 5 projects', open: m => m.legacy.some(l => l.jobs >= COMPLETE_AT) },
  { id: 'form', name: 'Form-finder', text: '+5 elegance on every project', need: 'Earn an S grade', open: m => Object.values(m.best).includes('S') }, { id: 'veteran', name: 'Contractor turned engineer', text: 'All steelwork costs 5% less', need: 'Finish a career that reached level 8', open: m => m.legacy.some(l => l.top >= 8 && l.jobs >= COMPLETE_AT) }];
export interface Tool { id: string; name: string; text: string; price: number }
export const TOOLS: Tool[] = [
  { id: 'desk', name: 'Second drawing desk', text: 'Five schemes per project instead of three', price: 9000 }, { id: 'fab', name: 'Fabricator partnership', text: 'Connections cost 20% less', price: 14000 }, { id: 'soil', name: 'Ground investigation', text: 'Foundations cost 18% less', price: 18000 }, { id: 'review', name: 'Peer reviewer', text: 'One extra strike before the office closes', price: 15000 },
  { id: 'light', name: 'Lighting designer', text: '+4 elegance on every project', price: 20000 }, { id: 'steel', name: 'Steel framework contract', text: 'Steelwork costs 6% less', price: 28000 }, { id: 'mill', name: 'Electric-arc steel mill', text: 'Carbon counts 15% lower', price: 26000 }, { id: 'tunnel', name: 'Wind tunnel account', text: 'Tested shapes: wind loads 10% lower', price: 34000 }, { id: 'cable', name: 'Cable works alliance', text: 'Cables cost 18% less', price: 30000 }];

export function rng(seed: number) { let s = seed >>> 0; return () => { s += 0x6D2B79F5; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const shuffle = <T,>(r: () => number, a: T[]) => { const o = [...a]; for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; } return o; };
export const knows = (m: Meta, sys: string) => { const n = SYSTEMS[sys]?.need; return !n || m.known.includes(n); };
export const doable = (m: Meta, tpl: string) => TPL[tpl].systems.some(s => knows(m, s));
export const siteOf = (o: Pick<Offer, 'tpl' | 'v'>, c?: Career | null): Site => { const s = TPL[o.tpl].v[o.v]; return c?.tools.includes('tunnel') ? { ...s, qb: s.qb * 0.9 } : s; };
export function pricesOf(c: Career | null, fam: string): Prices { if (!c) return {}; const t = (x: string) => c.tools.includes(x); return { steel: (t('steel') ? 0.94 : 1) * (c.pro === 'veteran' ? 0.95 : 1), joint: (t('fab') ? 0.8 : 1) * (c.pro === 'bridge' && fam === 'bridge' ? 0.85 : 1), found: (t('soil') ? 0.82 : 1) * (c.pro === 'building' && fam !== 'bridge' ? 0.85 : 1), cable: t('cable') ? 0.82 : 1 }; }
export const eleganceBonus = (c: Career | null) => (c?.pro === 'form' ? 5 : 0) + (c?.tools.includes('light') ? 4 : 0);
export const maxStrikes = (c: Career) => 3 + (c.tools.includes('review') ? 1 : 0), maxSchemes = (c: Career | null) => c?.tools.includes('desk') ? 5 : 3;
export const feeFor = (level: number) => 3000 + level * 2200;

export function newCareer(m: Meta, name: string, pro: string, seed: number): Career { const c: Career = { name, pro, seed, level: 1, cash: 4000, rep: 0, strikes: 0, tools: [], built: [], offers: [], current: null, last: null, status: 'active', year: 1 }; c.offers = makeOffers(c, m); return c; }
export function makeOffers(c: Career, m: Meta): Offer[] {
  const r = rng(c.seed + c.built.length * 7919 + c.strikes * 101), out: Offer[] = [], used = new Set<string>(), lastFam = c.built.length ? TPL[c.built[c.built.length - 1].tpl].fam : '';
  const mk = (id: string, tag: Offer['tag']): Offer => { const t = TPL[id], done = c.built.filter(b => b.tpl === id).length, v = c.built.length === 0 ? 0 : (Math.floor(r() * t.v.length) + done) % t.v.length, n = c.built.length === 0 ? 0 : t.level <= 3 ? 1 : 2, site = t.v[v], ws = shuffle(r, WISHES.filter(w => w.fits(site))).slice(0, n).map(w => w.id); used.add(id); return { id: `${id}-${c.built.length}-${out.length}`, tpl: id, v, place: t.place[v], client: c.built.length === 0 ? 'council' : CLIENTS[Math.floor(r() * CLIENTS.length)].id, wishes: ws.includes('white') && ws.includes('red') ? ws.slice(0, 1) : ws, tag, level: t.level }; };
  const take = (L: number, tag: Offer['tag'], must = false): boolean => { for (const d of [0, -1, 1, -2, -3, -4, 2]) { const pool = shuffle(r, TEMPLATES.filter(t => t.level === L + d && !used.has(t.id) && (!must || doable(m, t.id)))); if (!pool.length) continue; const fresh = pool.filter(t => !c.built.some(b => b.tpl === t.id)), pick = fresh.find(t => t.fam !== lastFam && !out.some(o => TPL[o.tpl].fam === t.fam)) ?? fresh[0] ?? pool[0]; out.push(mk(pick.id, tag)); return true; } return false; };
  if (!c.built.length) { for (const t of TEMPLATES.filter(t => t.level === 1).sort((a, b) => (a.fam === 'bridge' ? 0 : 99) + a.v[0].L - (b.fam === 'bridge' ? 0 : 99) - b.v[0].L)) out.push(mk(t.id, 'match')); return out; }
  take(c.level, 'match', true); take(c.level, 'match'); if (c.last && 'SA'.includes(c.last) && c.level < MAX_LEVEL) take(c.level + 1, 'stretch'); else take(Math.max(1, c.level - 1), 'safe', true);
  if (c.level + 2 <= MAX_LEVEL) take(c.level + 2, 'teaser'); return out;
}
export interface Finish { save: Save; built: Built; passed: boolean; insight: number; fromLevel: number; toLevel: number; rankUp: string | null; over: boolean }
export function completeJob(save: Save, scheme: Scheme, sc: Score, f: { cost: number; mass: number; carbon: number }, thumb?: string): Finish {
  const c = save.career!, o = c.current!.offer, g = GRADES.find(q => q.id === sc.grade)!, first = !save.meta.best[o.tpl], passed = sc.grade !== 'F', insight = passed ? ({ S: 4, A: 3, B: 2, C: 1 } as Record<string, number>)[sc.grade] + (first ? 1 : 0) : 1;
  const fee = passed ? Math.round(feeFor(o.level) * ({ S: 1.6, A: 1.25, B: 1, C: 0.7 } as Record<string, number>)[sc.grade] / 100) * 100 : 0, built: Built = { tpl: o.tpl, v: o.v, place: o.place, client: o.client, scheme, score: sc, cost: f.cost, mass: f.mass, carbon: f.carbon, fee, thumb, year: c.year, insight };
  const meta: Meta = { ...save.meta, insight: save.meta.insight + insight, best: { ...save.meta.best } }; if (passed && (first || 'SABC'.indexOf(sc.grade) < 'SABC'.indexOf(meta.best[o.tpl]))) meta.best[o.tpl] = sc.grade;
  if (!passed) { const strikes = c.strikes + 1, over = strikes >= maxStrikes(c); return { save: { ...save, meta, career: { ...c, strikes, status: over ? 'closed' : 'active', current: { ...c.current!, attempts: c.current!.attempts + 1 } } }, built, passed, insight, fromLevel: c.level, toLevel: c.level, rankUp: null, over }; }
  const rep = c.rep + Math.round((sc.total - 40) / 5 * (1 + o.level * 0.35)), toLevel = Math.min(MAX_LEVEL, Math.max(c.level, o.level + g.climb)), nc: Career = { ...c, rep, cash: c.cash + fee, level: toLevel, last: sc.grade, built: [...c.built, built], current: null, year: c.year + 1 };
  const over = nc.built.length >= MAX_JOBS; if (over) nc.status = 'done'; else nc.offers = makeOffers(nc, meta); return { save: { ...save, meta, career: nc }, built, passed, insight, fromLevel: c.level, toLevel, rankUp: rankOf(rep).t !== rankOf(c.rep).t ? rankOf(rep).t : null, over };
}
export function archive(save: Save): Save { const c = save.career; if (!c) return save; const b = c.built, best = [...b].sort((x, y) => y.score.total - x.score.total)[0]; const l: Legacy = { name: c.name, pro: c.pro, rank: rankOf(c.rep).t, jobs: b.length, avg: b.length ? Math.round(b.reduce((t, x) => t + x.score.total, 0) / b.length) : 0, top: Math.max(0, ...b.map(x => TPL[x.tpl].level)), best: best && { tpl: best.tpl, place: best.place, grade: best.score.grade, thumb: best.thumb }, works: b.map(x => ({ tpl: x.tpl, place: x.place, grade: x.score.grade })) }; return { ...save, career: null, meta: { ...save.meta, careers: save.meta.careers + 1, legacy: b.length ? [l, ...save.meta.legacy].slice(0, 30) : save.meta.legacy } }; }
