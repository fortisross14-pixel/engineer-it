// Install and offline use. The worker file is written by vite.config.ts at build time.
interface Ask extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> }
let ask: Ask | null = null; const subs = new Set<() => void>(), tell = () => subs.forEach(f => f());
export const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1), mac = /Macintosh/.test(navigator.userAgent) && !ios && /Safari/.test(navigator.userAgent) && !/Chrome|Chromium|Edg/.test(navigator.userAgent);
export type How = 'ask' | 'ios' | 'mac' | 'menu' | 'done';
export const how = (): How => standalone() ? 'done' : ask ? 'ask' : ios ? 'ios' : mac ? 'mac' : 'menu';
export const HOW: Record<How, string> = { ask: '', done: 'The game is installed.', ios: 'Tap the Share button, then “Add to Home Screen”.', mac: 'In the Safari menu choose File, then “Add to Dock”.', menu: 'Open the browser menu and choose “Install” or “Add to Home screen”.' };
export const onInstall = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export async function install() { if (!ask) return; const a = ask; await a.prompt(); if ((await a.userChoice).outcome === 'accepted') ask = null; tell(); }
addEventListener('beforeinstallprompt', e => { e.preventDefault(); ask = e as Ask; tell(); }); addEventListener('appinstalled', () => { ask = null; tell(); });
if (import.meta.env.PROD && 'serviceWorker' in navigator) addEventListener('load', () => { void navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' }).catch(() => 0); });
