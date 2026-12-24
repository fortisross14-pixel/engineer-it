// Things that move during construction and load tests.
import * as T from 'three';
import { kit, join } from './world.ts';
import type { Site } from '../engine/systems/common.ts';
const { box, cyl, tint } = kit;
const wheels = (xs: number[], w: number, r = 0.5) => xs.flatMap(x => [-1, 1].map(s => tint(new T.CylinderGeometry(r, r, 0.35, 12).rotateX(Math.PI / 2).translate(x, r, s * w / 2), '#24282a')));
/** vehicle geometry with its nose at x = 0, driving towards +x */
const lorry = (c: string) => join([box(2.3, 2.5, 2.4, -1.3, 1.95, 0, c), box(0.1, 0.9, 2.1, -0.13, 2.4, 0, '#26363d'), box(13.4, 2.9, 2.5, -9.6, 2.65, 0, '#e4e3da'), box(14, 0.3, 2.3, -9, 1.05, 0, '#3a3f42'), ...wheels([-1.4, -4.6, -11.5, -12.8, -14.1], 2.2)]);
const tractor = () => join([box(1.7, 0.9, 0.9, -1, 1.3, 0, '#3f7a45'), box(1.3, 1.5, 1.4, -2.5, 1.9, 0, '#33616b'), ...wheels([-0.9], 1.6, 0.45), ...wheels([-2.7], 1.8, 0.8), box(5, 1.6, 2.2, -6.6, 1.7, 0, '#a5502f'), ...wheels([-6, -7.2], 2, 0.5)]);
const loco = () => join([box(17, 2.7, 2.9, -8.9, 2.35, 0, '#a83b2c'), box(1.6, 1.9, 2.8, -0.9, 1.9, 0, '#a83b2c'), box(0.1, 0.8, 2.2, -0.08, 2.4, 0, '#22333b'), box(17, 0.5, 2.95, -8.9, 1.5, 0, '#e7e3d6'), ...wheels([-2.6, -4.8, -13, -15.2], 1.5, 0.48)]);
const coach = () => join([box(21, 2.8, 2.9, -11, 2.4, 0, '#d9dcd6'), box(19.5, 0.9, 2.95, -11, 2.8, 0, '#2b3a42'), box(21, 0.4, 2.96, -11, 1.4, 0, '#a83b2c'), ...wheels([-2.6, -4.8, -17.2, -19.4], 1.5, 0.48)]);
export interface Vehicle { g: T.BufferGeometry; x: number; z: number; len: number }
/** what crosses the bridge, and the axle loads it puts on the model (kN, whole width) */
export function convoy(site: Site, length: number): { cars: Vehicle[]; axles: { x: number; P: number }[]; what: string; speed: number } {
  if (site.use === 'farm') return { cars: [{ g: tractor(), x: 0, z: 0, len: 8.5 }], axles: [{ x: 0.9, P: 30 }, { x: 2.7, P: 60 }, { x: 6, P: 80 }, { x: 7.2, P: 80 }], what: 'A loaded tractor and trailer, 25 tonnes', speed: 1 };
  if (site.use === 'rail') { const n = Math.min(5, Math.max(1, Math.ceil((length - 18) / 22))), cars: Vehicle[] = [{ g: loco(), x: 0, z: 0, len: 18 }], axles = [2.6, 4.8, 13, 15.2].map(x => ({ x, P: 225 })); const c = coach(); for (let i = 0; i < n; i++) { cars.push({ g: c, x: 18.4 + i * 22, z: 0, len: 21 }); axles.push(...[2.6, 4.8, 17.2, 19.4].map(x => ({ x: x + 18.4 + i * 22, P: 130 }))); } return { cars, axles, what: `A locomotive and ${n} ${n === 1 ? 'coach' : 'coaches'}, ${Math.round(axles.reduce((t, a) => t + a.P, 0) / 9.81)} tonnes`, speed: 1 }; }
  const per = Math.min(8, Math.max(1, Math.round(length / 60) + 1)), gap = Math.max(20, Math.min(60, length / (per + 1))), cars: Vehicle[] = [], axles: { x: number; P: number }[] = [], cs = ['#2f6a80', '#b5532f', '#3f6b54', '#8d959b'], gs = cs.map(lorry);
  for (let i = 0; i < per; i++) for (const s of [-1, 1]) { const x = i * gap + (s > 0 ? 0 : 3); cars.push({ g: gs[(i * 2 + (s > 0 ? 1 : 0)) % 4], x, z: s * Math.min(site.W * 0.22, 4), len: 16.5 }); for (const [a, P] of [[1.4, 65], [4.6, 105], [11.5, 77], [12.8, 77], [14.1, 76]]) axles.push({ x: x + a, P }); }
  return { cars, axles, what: `${per * 2} loaded lorries, ${Math.round(per * 80)} tonnes`, speed: 1 };
}
export function crowd(n: number): T.InstancedMesh { const g = join([tint(new T.CapsuleGeometry(0.21, 0.62, 3, 8).translate(0, 1.05, 0), '#ffffff'), tint(new T.SphereGeometry(0.14, 8, 6).translate(0, 1.66, 0), '#c99c7c'), box(0.12, 0.75, 0.14, 0.06, 0.38, 0.09, '#3b4148'), box(0.12, 0.75, 0.14, -0.06, 0.38, -0.09, '#3b4148')]); const m = new T.InstancedMesh(g, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), n), c = new T.Color(); const cs = ['#b5532f', '#2f6a80', '#d8c27a', '#e4e3da', '#3f6b54', '#6d5a7d', '#8d959b']; for (let i = 0; i < n; i++) m.setColorAt(i, c.set(cs[(i * 5) % 7])); m.castShadow = true; m.frustumCulled = false; return m; }

/** tower crane: mast that climbs, jib that swings */
export class Crane {
  group = new T.Group(); private mast: T.Mesh; private top = new T.Group(); private hook: T.Mesh; private rope: T.Mesh; s: number;
  constructor(reach: number) {
    this.s = Math.max(0.35, reach / 60); const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), y = '#d9a021', bars: T.BufferGeometry[] = []; for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) bars.push(box(0.28, 1, 0.28, x, 0.5, z, y)); this.mast = new T.Mesh(join(bars), m);
    const j: T.BufferGeometry[] = [box(66, 0.35, 0.35, 29, 1.2, -0.8, y), box(66, 0.35, 0.35, 29, 1.2, 0.8, y), box(62, 0.3, 0.3, 27, 3, 0, y), box(5, 3.4, 2.6, -16, 0, 0, '#8d8f8c'), box(0.5, 9, 0.5, 0, 5, 0, y), box(2.4, 2.6, 2, 1.6, -0.6, 1.9, '#e6e4da')]; for (let i = -2; i < 30; i++) j.push(tint(new T.BoxGeometry(0.16, 2.3, 0.16).rotateZ(i % 2 ? 0.55 : -0.55).translate(i * 2, 2.1, 0), y)); this.top.add(new T.Mesh(join(j), m));
    this.hook = new T.Mesh(join([box(1, 1, 1, 0, 0, 0, '#c8321f')]), m); this.rope = new T.Mesh(join([box(0.09, 1, 0.09, 0, -0.5, 0, '#222')]), m); this.top.add(this.hook, this.rope); this.group.add(this.mast, this.top); this.group.traverse(o => { o.castShadow = true; }); this.top.scale.setScalar(this.s); this.mast.scale.set(this.s, 1, this.s);
  }
  set(h: number, swing: number, out: number, drop: number) { this.mast.scale.y = h; this.top.position.y = h; this.top.rotation.y = swing; const x = 8 + out * 48, d = Math.max(2, drop / this.s); this.hook.position.set(x, 1 - d, 0); this.rope.position.set(x, 1, 0); this.rope.scale.y = d; }
}
/** falling snow or streaks of wind, in a box around the structure */
export class Weather {
  obj: T.LineSegments | T.Points; private v: Float32Array; private n: number; private kind: 'snow' | 'wind'; private b: T.Box3;
  constructor(kind: 'snow' | 'wind', b: T.Box3, n: number) { this.kind = kind; this.b = b; this.n = n; const s = b.getSize(new T.Vector3()), k = kind === 'snow' ? 1 : 2, p = new Float32Array(n * 3 * k); this.v = new Float32Array(n * 3); for (let i = 0; i < n; i++) { this.v.set([b.min.x + Math.random() * s.x, b.min.y + Math.random() * s.y, b.min.z + Math.random() * s.z], i * 3); } const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(p, 3)); this.obj = kind === 'snow' ? new T.Points(g, new T.PointsMaterial({ color: '#ffffff', size: Math.max(0.12, s.length() / 520), transparent: true, opacity: 0.9 })) : new T.LineSegments(g, new T.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.55 })); this.obj.frustumCulled = false; this.step(0); }
  step(dt: number, speed = 1) { const s = this.b.getSize(new T.Vector3()), p = (this.obj.geometry.getAttribute('position') as T.BufferAttribute), len = s.x * 0.05; for (let i = 0; i < this.n; i++) { const o = i * 3; if (this.kind === 'snow') { this.v[o + 1] -= dt * s.y * 0.22 * (0.7 + (i % 7) / 10) * speed; this.v[o] += dt * s.x * 0.02 * Math.sin(i + this.v[o + 1]); if (this.v[o + 1] < this.b.min.y) this.v[o + 1] = this.b.max.y; p.setXYZ(i, this.v[o], this.v[o + 1], this.v[o + 2]); } else { this.v[o] += dt * s.x * 0.55 * (0.7 + (i % 5) / 8) * speed; if (this.v[o] > this.b.max.x) this.v[o] = this.b.min.x; const y = this.v[o + 1] + Math.sin(this.v[o] / s.x * 9 + i) * s.y * 0.006; p.setXYZ(i * 2, this.v[o], y, this.v[o + 2]); p.setXYZ(i * 2 + 1, this.v[o] + len * (0.5 + (i % 3) / 3), y, this.v[o + 2]); } } p.needsUpdate = true; }
  dispose() { this.obj.geometry.dispose(); (this.obj.material as T.Material).dispose(); }
}
