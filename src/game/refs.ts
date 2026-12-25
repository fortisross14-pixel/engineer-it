// Turns a stored reference design back into a scheme that can be drawn and analysed.
import type { Site } from '../engine/systems/common.ts'; import { newScheme, newSheet, type Scheme } from '../engine/design.ts'; import type { Ref } from './score.ts';
export function refScheme(site: Site, sys: string, r: Ref): Scheme {
  const s = r.parts ? { ...newSheet(site, r.gr, 0, 'ref'), parts: r.parts } : newScheme(site, sys, r.gr, 0, 'ref');
  return { ...s, p: { ...s.p, ...r.p }, sec: Object.fromEntries(Object.entries(r.sec).map(([g, [f, i]]) => [g, { f, i }])) };
}
