// Saves live in IndexedDB. localStorage is shared by every game on the same address, so it is only a fallback and a last-second copy.
import { freshSave, type Save } from './career.ts';
const DB = 'engineer-it', STORE = 'kv', KEY = 'save', LS = 'engineer-it-save';
let db: IDBDatabase | null = null, last: Save | null = null, queue: Promise<unknown> = Promise.resolve();
export let status: 'ok' | 'fallback' | 'failed' = 'ok'; const subs = new Set<() => void>(); export const onStatus = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; }; const set = (s: typeof status) => { if (s !== status) { status = s; subs.forEach(f => f()); } };
const open = () => new Promise<IDBDatabase>((res, rej) => { if (typeof indexedDB === 'undefined' || !indexedDB) return rej(new Error('no indexedDB')); const r = indexedDB.open(DB, 1), t = setTimeout(() => rej(new Error('timeout')), 4000); r.onupgradeneeded = () => r.result.createObjectStore(STORE); r.onsuccess = () => { clearTimeout(t); res(r.result); }; r.onerror = () => { clearTimeout(t); rej(r.error); }; });
const put = (k: string, v: unknown) => new Promise<void>((res, rej) => { if (!db) return rej(new Error('closed')); const t = db.transaction(STORE, 'readwrite'); t.objectStore(STORE).put(v, k); t.oncomplete = () => res(); t.onerror = t.onabort = () => rej(t.error); });
const get = (k: string) => new Promise<unknown>((res, rej) => { if (!db) return res(undefined); const r = db.transaction(STORE).objectStore(STORE).get(k); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const ls = { get: () => { try { return JSON.parse(localStorage.getItem(LS) ?? 'null') as Save | null; } catch { return null; } }, set: (s: Save) => { try { localStorage.setItem(LS, JSON.stringify(slim(s))); return true; } catch { return false; } }, del: () => { try { localStorage.removeItem(LS); } catch { /* blocked */ } } };
const slim = (s: Save): Save => ({ ...s, career: s.career && { ...s.career, built: s.career.built.map(b => ({ ...b, thumb: undefined })) }, meta: { ...s.meta, legacy: s.meta.legacy.map(l => ({ ...l, best: l.best && { ...l.best, thumb: undefined } })) } });
export const valid = (s: unknown): s is Save => { const q = s as Save; return !!q && q.v === 1 && !!q.meta && Array.isArray(q.meta.known) && !!q.settings; };
const heal = (s: Save): Save => { const f = freshSave(); return { ...f, ...s, meta: { ...f.meta, ...s.meta }, settings: { ...f.settings, ...s.settings } }; };
/** the emergency copy has no pictures: put them back from the older full save */
const merge = (a: Save, full?: Save): Save => { if (!full?.career || !a.career) return a; return { ...a, career: { ...a.career, built: a.career.built.map((b, i) => ({ ...b, thumb: b.thumb ?? full.career!.built[i]?.thumb })) } }; };
export async function load(): Promise<Save> {
  let a: unknown; try { db = await open(); a = await get(KEY); } catch { db = null; set('fallback'); }
  const b = ls.get(), A = valid(a) ? a : undefined, Bv = valid(b) ? b : undefined; if (a && !A) await put('unreadable', a).catch(() => 0);
  let s = A && Bv ? (Bv.rev > A.rev ? merge(Bv, A) : A) : A ?? Bv ?? freshSave(); s = heal(s); last = s; if (db && Bv) { try { await put(KEY, s); ls.del(); } catch { set('failed'); } } return s;
}
export function store(s: Save): Save { const n = { ...s, rev: s.rev + 1, at: Date.now() }; last = n; queue = queue.then(async () => { if (last !== n) return; try { if (db) { await put(KEY, n); ls.del(); set('ok'); } else set(ls.set(n) ? 'fallback' : 'failed'); } catch { set(ls.set(n) ? 'fallback' : 'failed'); } }); return n; }
export const retry = () => { if (last) store(last); };
export const flush = () => queue;
/** called when the page hides: the database write may be cut off, so leave a synchronous copy until the next start */
export const panic = () => { if (last) ls.set(last); };
