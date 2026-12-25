import * as Br from './bridges.ts'; import * as Bu from './buildings.ts'; import * as To from './towers.ts'; import type { System } from './common.ts';
/** drawn by hand: its shape lives in the scheme, see free.ts */
const free: System = { id: 'free', name: 'Own design', fam: 'bridge', blurb: 'Drawn from a blank sheet.', how: 'Every part of it was your decision.', params: () => [], groups: () => [], build: () => { throw new Error('drawn designs are built from their parts'); } };
export const SYSTEMS: Record<string, System> = Object.fromEntries([Br.girder, Br.truss, Br.arch, Br.stayed, Br.suspension, Bu.portal, Bu.roofTruss, Bu.archRoof, Bu.spaceframe, Bu.vault, Bu.dome, Bu.domeRib, Bu.cantilever, Bu.spokes, To.mframe, To.braced, To.coreT, To.outrigger, To.tube, To.diagrid, free].map(s => [s.id, s]));
export type { System, Site, ParamDef, GroupDef, P } from './common.ts';
