// Saves live in IndexedDB. localStorage is shared by every game on the same address, so it is only a fallback and a last-second copy.
import { freshSave, healSave, type Save } from './career.ts';
const DB = 'engineer-it', STORE = 'kv', KEY = 'save', PREV = 'before', LS = 'engineer-it-save';
let db: IDBDatabase | null = null, last: Save | null = null, queue: Promise<unknown> = Promise.resolve(), kept = -1;
/** ok: in the database. fallback: only the small copy. failed: nowhere. other: a second window has gone further than this one */
export type Status = 'ok' | 'fallback' | 'failed' | 'other';
export let status: Status = 'ok'; const subs = new Set<() => void>(); export const onStatus = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; }; const set = (s: Status) => { if (s !== status) { status = s; subs.forEach(f => f()); } };
const open = () => new Promise<IDBDatabase>((res, rej) => { if (typeof indexedDB === 'undefined' || !indexedDB) return rej(new Error('no indexedDB')); const r = indexedDB.open(DB, 1), t = setTimeout(() => rej(new Error('timeout')), 4000); r.onupgradeneeded = () => r.result.createObjectStore(STORE); r.onsuccess = () => { clearTimeout(t); r.result.onclose = () => { db = null; }; res(r.result); }; r.onerror = () => { clearTimeout(t); rej(r.error); }; });
const put = (k: string, v: unknown) => new Promise<void>((res, rej) => { if (!db) return rej(new Error('closed')); const t = db.transaction(STORE, 'readwrite'); t.objectStore(STORE).put(v, k); t.oncomplete = () => res(); t.onerror = t.onabort = () => rej(t.error); });
const get = (k: string) => new Promise<unknown>((res, rej) => { if (!db) return res(undefined); const r = db.transaction(STORE).objectStore(STORE).get(k); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const ls = { get: () => { try { return JSON.parse(localStorage.getItem(LS) ?? 'null') as Save | null; } catch { return null; } }, set: (s: Save) => { try { localStorage.setItem(LS, JSON.stringify(slim(s))); return true; } catch { return false; } }, del: () => { try { localStorage.removeItem(LS); } catch { /* blocked */ } } };
const slim = (s: Save): Save => ({ ...s, career: s.career && { ...s.career, built: s.career.built.map(b => ({ ...b, thumb: undefined })) }, meta: { ...s.meta, legacy: s.meta.legacy.map(l => ({ ...l, best: l.best && { ...l.best, thumb: undefined } })) } });
export const valid = (s: unknown): s is Save => { const q = s as Save; return !!q && q.v === 1 && !!q.meta && Array.isArray(q.meta.known) && !!q.settings && typeof q.settings === 'object'; };
/** the emergency copy has no pictures: put them back from the older full save */
const merge = (a: Save, full?: Save): Save => { if (!full) return a; const same = a.career && full.career && a.career.seed === full.career.seed; return { ...a, career: same ? { ...a.career!, built: a.career!.built.map((b, i) => ({ ...b, thumb: b.thumb ?? full.career!.built[i]?.thumb })) } : a.career, meta: { ...a.meta, legacy: (a.meta.legacy ?? []).map((l, i) => { const f = full.meta.legacy?.[(full.meta.legacy.length - a.meta.legacy.length) + i]; return l.best && !l.best.thumb && f?.best && f.name === l.name ? { ...l, best: { ...l.best, thumb: f.best.thumb } } : l; }) } }; };
const wire = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('engineer-it'); if (wire) { wire.onmessage = e => { const r = (e.data as { rev?: number })?.rev; if (typeof r === 'number' && last && r >= last.rev && r > 0) set('other'); }; (wire as { unref?: () => void }).unref?.(); }
export async function load(): Promise<Save> {
  let a: unknown; try { db = await open(); a = await get(KEY); } catch { db = null; set('fallback'); }
  const b = ls.get(), A = valid(a) ? a : undefined, Bv = valid(b) ? b : undefined; let p: Save | undefined; if (!A && db) { if (a) await put('unreadable', a).catch(() => 0); const q = await get(PREV).catch(() => undefined); if (valid(q)) p = q; }
  let s = A && Bv ? (Bv.rev > A.rev ? merge(Bv, A) : A) : A ?? (Bv && p ? (Bv.rev >= p.rev ? merge(Bv, p) : p) : Bv ?? p) ?? freshSave(); s = healSave(s); last = s; kept = done(s); if (db && (Bv || !A)) { try { if (s.rev > 0) await put(KEY, s); if (Bv) ls.del(); } catch { set('failed'); } } if (db && status !== 'failed') set('ok'); return s;
}
const done = (s: Save) => s.meta.careers * 100 + (s.career ? 1 + s.career.built.length : 0);
export function store(s: Save): Save {
  if (status === 'other') return s; const n = { ...s, rev: s.rev + 1, at: Date.now() }; last = n; wire?.postMessage({ rev: n.rev });
  queue = queue.then(async () => { if (last !== n) return; try { if (!db) db = await open().catch(() => null); if (db) { await put(KEY, n); ls.del(); if (status !== 'other') set('ok'); if (done(n) !== kept) { kept = done(n); await put(PREV, n).catch(() => 0); } } else set(ls.set(n) ? 'fallback' : 'failed'); } catch { set(ls.set(n) ? 'fallback' : 'failed'); } }); return n;
}
export const retry = () => { if (last) store(last); };
export const flush = () => queue;
/** called when the page hides: the database write may be cut off, so leave a synchronous copy until the next start */
export const panic = () => { if (last && last.rev > 0 && status !== 'other') ls.set(last); };
/** ask the browser not to clear the save when it needs room */
export const keep = async () => { try { return await navigator.storage?.persist?.() ?? false; } catch { return false; } };
export const isKept = async () => { try { return await navigator.storage?.persisted?.() ?? false; } catch { return false; } };
