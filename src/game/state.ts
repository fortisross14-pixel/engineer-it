import { useSyncExternalStore } from 'react'; import { freshSave, siteOf, type Save, type Current, type Career } from './career.ts'; import { store, panic } from './save.ts'; import type { Scheme } from '../engine/design.ts';
export type Screen = 'title' | 'office' | 'studio' | 'site';
export interface UI { ready: boolean; save: Save; screen: Screen; tab: 'board' | 'learn' | 'shop' | 'works'; settings: boolean; node: string | null; toast: { id: number; text: string; bad?: boolean } | null; back: Screen }
let st: UI = { ready: false, save: freshSave(), screen: 'title', tab: 'board', settings: false, node: null, toast: null, back: 'office' }; const subs = new Set<() => void>();
export const get = () => st; export function set(p: Partial<UI>) { st = { ...st, ...p }; subs.forEach(f => f()); }
export const useUI = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f); }; }, () => st);
export function commit(f: (s: Save) => Save) { const n = store(f(st.save)); set({ save: n }); }
export const career = (f: (c: Career) => Career) => commit(s => s.career ? { ...s, career: f(s.career) } : s);
export const current = (f: (c: Current) => Current) => career(c => c.current ? { ...c, current: f(c.current) } : c);
export const putScheme = (s: Scheme) => current(c => ({ ...c, schemes: c.schemes.map(q => q.id === s.id ? s : q) }));
let tid = 0; export function toast(text: string, bad = false) { const id = ++tid; set({ toast: { id, text, bad } }); setTimeout(() => { if (st.toast?.id === id) set({ toast: null }); }, 3600); }
export const site = () => { const c = st.save.career; return c?.current ? siteOf(c.current.offer, c) : null; };
addEventListener('pagehide', panic); document.addEventListener('visibilitychange', () => { if (document.hidden) panic(); });
if (import.meta.env?.DEV) Object.assign(window, { __state: { get, set, commit } });
