// Structural members as instanced, bendable solids with their true cross-section, plus floor, glass and roof panels.
import * as T from 'three';
import type { Model, Mem, V3 } from '../engine/model.ts';

export interface Uni { uAmp: T.IUniform<number>; uBuild: T.IUniform<number>; uDrop: T.IUniform<number> }
export const uniforms = (): Uni => ({ uAmp: { value: 0 }, uBuild: { value: 9 }, uDrop: { value: 6 } });

/** profile corner: y = kh·h/2 + kf·tf, z = kb·b/2 + kw·tw/2 */
type Corner = [number, number, number, number];
const I_: Corner[] = [[-1, 0, -1, 0], [-1, 0, 1, 0], [-1, 1, 1, 0], [-1, 1, 0, 1], [1, -1, 0, 1], [1, -1, 1, 0], [1, 0, 1, 0], [1, 0, -1, 0], [1, -1, -1, 0], [1, -1, 0, -1], [-1, 1, 0, -1], [-1, 1, -1, 0]];
const BOX_: Corner[] = [[-1, 0, -1, 0], [-1, 0, 1, 0], [1, 0, 1, 0], [1, 0, -1, 0]];
const ring = (n: number): Corner[] => Array.from({ length: n }, (_, i) => { const a = -2 * Math.PI * i / n; return [Math.cos(a), 0, Math.sin(-a), 0]; });
const guess = (c: Corner): [number, number] => [c[0] + c[1] * 0.15, c[2] + c[3] * 0.1];
function extrude(pr: Corner[], seg: number, smooth: boolean): T.InstancedBufferGeometry {
  const pos: number[] = [], sec: number[] = [], nor: number[] = [], idx: number[] = [], n = pr.length;
  for (let e = 0; e < n; e++) {
    const a = pr[e], b = pr[(e + 1) % n], [ay, az] = guess(a), [by, bz] = guess(b), l = Math.hypot(by - ay, bz - az), ny = -(bz - az) / l, nz = (by - ay) / l, s0 = pos.length / 3, sg = area(pr) > 0 ? -1 : 1;
    for (let s = 0; s <= seg; s++) for (const [c, y, z] of [[a, ay, az], [b, by, bz]] as [Corner, number, number][]) { pos.push(s / seg, 0, 0); sec.push(...c); if (smooth) { const r = Math.hypot(y, z); nor.push(0, y / r, z / r); } else nor.push(0, ny * sg, nz * sg); }
    for (let s = 0; s < seg; s++) { const o = s0 + s * 2; idx.push(o, o + 2, o + 1, o + 1, o + 2, o + 3); }
  }
  for (const end of [0, 1]) { const s0 = pos.length / 3; pr.forEach(c => { pos.push(end, 0, 0); sec.push(...c); nor.push(end ? 1 : -1, 0, 0); }); const tri = T.ShapeUtils.triangulateShape(pr.map(c => new T.Vector2(...guess(c))), []); tri.forEach(t => idx.push(s0 + t[0], s0 + t[1], s0 + t[2])); }
  const g = new T.InstancedBufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('sec', new T.Float32BufferAttribute(sec, 4)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setIndex(idx); return g;
}
const area = (p: Corner[]) => p.reduce((t, c, i) => { const [y, z] = guess(c), [v, w] = guess(p[(i + 1) % p.length]); return t + y * w - v * z; }, 0);

const VERT = /* glsl */`
attribute vec4 sec; attribute vec4 iA; attribute vec4 iB; attribute vec3 iY; attribute vec4 iDim; attribute vec3 iDA; attribute vec3 iDB; attribute vec3 iRA; attribute vec3 iRB; attribute vec4 iCol;
uniform float uAmp; uniform float uBuild; uniform float uDrop; varying vec4 vTint;
float eased(float k){ float c = 1.0 - k; return 1.0 - c * c * c; }
vec3 memberPos(){
  float t = position.x; vec3 ax = iB.xyz - iA.xyz; float L = length(ax); ax /= max(L, 1e-5); vec3 Y = iY, Z = cross(ax, Y);
  vec3 off = Y * (sec.x * iDim.x * 0.5 + sec.y * iDim.w) + Z * (sec.z * iDim.y * 0.5 + sec.w * iDim.z * 0.5);
  float t2 = t * t, t3 = t2 * t; vec3 d = mix(iDA, iDB, t);
  if (iA.w > 0.5) { d = iDA * (1.0 - 3.0 * t2 + 2.0 * t3) + iDB * (3.0 * t2 - 2.0 * t3) + L * (t - 2.0 * t2 + t3) * cross(iRA, ax) + L * (t3 - t2) * cross(iRB, ax); off += min(uAmp, 60.0) * cross(mix(iRA, iRB, t), off); }
  float k = clamp((uBuild - iB.w) / 0.05, 0.0, 1.0); vec3 p = iA.xyz + ax * L * t + off + d * uAmp; p.y += (1.0 - eased(k)) * uDrop; return k <= 0.0 ? iA.xyz : p;
}
vec3 memberNor(){ vec3 ax = normalize(iB.xyz - iA.xyz); return ax * normal.x + iY * normal.y + cross(ax, iY) * normal.z; }
`;
export function memberMaterial(u: Uni, o: T.MeshStandardMaterialParameters): T.MeshStandardMaterial {
  const m = new T.MeshStandardMaterial({ side: T.DoubleSide, ...o });
  m.onBeforeCompile = s => { Object.assign(s.uniforms, u); s.vertexShader = VERT + s.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 objectNormal = memberNor();').replace('#include <begin_vertex>', 'vec3 transformed = memberPos(); vTint = iCol;');
    s.fragmentShader = 'varying vec4 vTint;\n' + s.fragmentShader.replace('#include <color_fragment>', 'diffuseColor.rgb *= vTint.rgb;').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vTint.rgb * vec3(1.0, 0.86, 0.66) * max(vTint.a, 0.0); if (vTint.a < 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9), 0.75);'); };
  m.customProgramCacheKey = () => 'member'; return m;
}
export function memberDepth(u: Uni): T.MeshDepthMaterial { const m = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, side: T.DoubleSide }); m.onBeforeCompile = s => { Object.assign(s.uniforms, u); s.vertexShader = VERT + s.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = memberPos();'); }; m.customProgramCacheKey = () => 'member-depth'; return m; }

const shapeOf = (m: Mem) => { const f = m.sec.fam; return f === 'IPE' || f === 'HEB' || f === 'WG' || f === 'PC' ? 'I' : f === 'CHS' ? 'tube' : f === 'CAB' ? 'cable' : 'box'; };
let GEO: Record<string, T.InstancedBufferGeometry> | null = null;
const geos = () => (GEO ??= { I: extrude(I_, 6, false), box: extrude(BOX_, 6, false), tube: extrude(ring(10), 6, true), cable: extrude(ring(5), 1, true) });

export class Members {
  group = new T.Group(); meshes: { mesh: T.Mesh; ids: number[] }[] = []; at: ([number, number] | null)[] = []; ends: Float32Array; M: Model; u: Uni;
  constructor(M: Model, u: Uni, mats: Record<string, T.Material>, depth: T.Material, order?: Float32Array) {
    this.M = M; this.u = u; const by: Record<string, number[]> = {}; M.mems.forEach((m, i) => { this.at.push(null); if (!m.virt) (by[shapeOf(m) + '|' + m.sec.mat] ??= []).push(i); }); this.ends = new Float32Array(M.mems.length * 6);
    for (const key in by) {
      const ids = by[key], n = ids.length, src = geos()[key.split('|')[0]], g = new T.InstancedBufferGeometry(); g.index = src.index; for (const a of ['position', 'sec', 'normal']) g.setAttribute(a, src.getAttribute(a)); g.instanceCount = n;
      const F = (k: string, s: number, dyn = false) => { const b = new T.InstancedBufferAttribute(new Float32Array(n * s), s); if (dyn) b.setUsage(T.DynamicDrawUsage); g.setAttribute(k, b); return b; }, A = F('iA', 4), Bb = F('iB', 4), Y = F('iY', 3), D = F('iDim', 4); for (const k of ['iDA', 'iDB', 'iRA', 'iRB']) F(k, 3, true); F('iCol', 4, true);
      ids.forEach((i, j) => { const m = M.mems[i], p = M.nodes[m.a].p, q = M.nodes[m.b].p, s = m.sec; this.at[i] = [this.meshes.length, j]; this.ends.set([...p, ...q], i * 6); A.setXYZW(j, ...p, m.kind === 'beam' ? 1 : 0); Bb.setXYZW(j, ...q, order ? order[i] : -1); Y.setXYZ(j, ...yAxis(p, q, m.up)); D.setXYZW(j, s.h, s.b, s.tw, s.tf); });
      const mesh = new T.Mesh(g, mats[M.mems[ids[0]].sec.mat]); mesh.customDepthMaterial = depth as T.MeshDepthMaterial; mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true; this.group.add(mesh); this.meshes.push({ mesh, ids });
    }
  }
  attr(k: number, name: string) { return this.meshes[k].mesh.geometry.getAttribute(name) as T.InstancedBufferAttribute; }
  /** colours per member: r, g, b, glow (−1 fades a member out) */
  paint(f: (i: number) => [number, number, number, number]) { this.meshes.forEach(({ ids }, k) => { const c = this.attr(k, 'iCol'); ids.forEach((i, j) => c.setXYZW(j, ...f(i))); c.needsUpdate = true; }); }
  /** nodal movement, six numbers per node */
  bend(U: ArrayLike<number> | null) { this.meshes.forEach(({ ids }, k) => { const a = [this.attr(k, 'iDA'), this.attr(k, 'iDB'), this.attr(k, 'iRA'), this.attr(k, 'iRB')]; ids.forEach((i, j) => { const m = this.M.mems[i]; [m.a, m.b].forEach((n, e) => { const o = n * 6; if (U) { a[e].setXYZ(j, U[o], U[o + 1], U[o + 2]); a[e + 2].setXYZ(j, U[o + 3], U[o + 4], U[o + 5]); } else { a[e].setXYZ(j, 0, 0, 0); a[e + 2].setXYZ(j, 0, 0, 0); } }); }); a.forEach(q => { q.needsUpdate = true; }); }); }
  /** move one member's ends on their own (used when it has broken loose) */
  loose(i: number, a: V3, b: V3) { const q = this.at[i]; if (!q) return; const [k, j] = q; this.attr(k, 'iDA').setXYZ(j, ...a); this.attr(k, 'iDB').setXYZ(j, ...b); this.attr(k, 'iRA').setXYZ(j, 0, 0, 0); this.attr(k, 'iRB').setXYZ(j, 0, 0, 0); this.attr(k, 'iA').setW(j, 0); for (const n of ['iDA', 'iDB', 'iRA', 'iRB', 'iA']) this.attr(k, n).needsUpdate = true; }
  dispose() { this.meshes.forEach(m => m.mesh.geometry.dispose()); }
}
export function yAxis(p: V3, q: V3, up: V3): V3 { const x = new T.Vector3(q[0] - p[0], q[1] - p[1], q[2] - p[2]).normalize(), u = new T.Vector3(...up); let d = u.dot(x); if (Math.abs(d) > 0.999) { u.set(...(Math.abs(x.y) > 0.9 ? [1, 0, 0] : [0, 1, 0]) as V3); d = u.dot(x); } u.addScaledVector(x, -d).normalize(); return [u.x, u.y, u.z]; }

const PV = /* glsl */`
attribute vec3 disp; attribute float born; uniform float uAmp; uniform float uBuild; uniform float uDrop;
vec3 panelPos(){ float k = clamp((uBuild - born) / 0.05, 0.0, 1.0); float c = 1.0 - k; vec3 p = position + disp * uAmp; p.y += c * c * c * uDrop; return k <= 0.0 ? vec3(0.0, -9999.0, 0.0) : p; }
`;
export function panelMaterial<M extends T.Material>(m: M, u: Uni, key: string): M { m.onBeforeCompile = s => { Object.assign(s.uniforms, u); s.vertexShader = PV + s.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = panelPos();'); }; m.customProgramCacheKey = () => 'panel' + key; return m; }

/** flat pieces that follow the nodes */
export class Panels {
  group = new T.Group(); parts: { mesh: T.Mesh; src: { a: number; b: number; t: number }[] }[] = [];
  constructor(M: Model, mats: Record<string, T.Material>, depth: T.Material, o: { deckTop: number; deckT: number; W: number; born?: (y: number, x: number) => number }) {
    const by: Record<string, { p: number[]; s: { a: number; b: number; t: number }[]; n: number[] }> = {}, P = (v: { a: number; b: number; t: number }): V3 => { const a = M.nodes[v.a].p, b = M.nodes[v.b].p; return [a[0] + (b[0] - a[0]) * v.t, a[1] + (b[1] - a[1]) * v.t, a[2] + (b[2] - a[2]) * v.t]; };
    for (const pn of M.panels) {
      const deck = pn.mat === 'deck' || pn.mat === 'timber' || pn.mat === 'steel', g = (by[pn.mat] ??= { p: [], s: [], n: [] });
      const tri = (q: V3[], src: typeof pn.v) => { for (let i = 1; i + 1 < q.length; i++) for (const k of [0, i, i + 1]) { g.p.push(...q[k]); g.s.push(src[k]); } };
      if (deck) { const y1 = o.deckTop, y0 = y1 - o.deckT, w = o.W / 2, c = pn.v.map(v => { const p = P(v); return { x: p[0], z: Math.sign(p[2] || 1) * w, v }; }), q = (y: number) => c.map(k => [k.x, y, k.z] as V3), top = q(y1), bot = q(y0), src = c.map(k => k.v); tri(top, src); tri([...bot].reverse(), [...src].reverse()); for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; if (Math.abs(c[i].z - c[j].z) < 1e-3) tri([bot[i], bot[j], top[j], top[i]], [src[i], src[j], src[j], src[i]]); } }
      else if (pn.mat === 'slab') { const q = pn.v.map(P), c = q.reduce((t, v) => [t[0] + v[0] / q.length, 0, t[2] + v[2] / q.length], [0, 0, 0]), ord = q.map((_, i) => i).sort((i, j) => Math.atan2(q[i][2] - c[2], q[i][0] - c[0]) - Math.atan2(q[j][2] - c[2], q[j][0] - c[0])), t = ord.map(i => q[i]), s = ord.map(i => pn.v[i]), low = t.map(v => [v[0], v[1] - 0.32, v[2]] as V3); tri(t, s); tri(low, s); for (let i = 0; i < t.length; i++) { const j = (i + 1) % t.length; tri([low[i], low[j], t[j], t[i]], [s[i], s[j], s[j], s[i]]); } }
      else tri(pn.v.map(P), pn.v);
    }
    for (const k in by) { const g = new T.BufferGeometry(), { p, s } = by[k]; g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(new Float32Array(p.length).fill(0).map((_, i) => i % 3 === 1 ? 1 : 0), 3)); const d = new T.BufferAttribute(new Float32Array(p.length), 3); d.setUsage(T.DynamicDrawUsage); g.setAttribute('disp', d); const born = new Float32Array(p.length / 3).fill(-1); if (o.born) for (let i = 0; i < born.length; i += 3) { const b = o.born((p[i * 3 + 1] + p[i * 3 + 4] + p[i * 3 + 7]) / 3, (p[i * 3] + p[i * 3 + 3] + p[i * 3 + 6]) / 3); born[i] = born[i + 1] = born[i + 2] = b; } g.setAttribute('born', new T.BufferAttribute(born, 1));
      const mesh = new T.Mesh(g, mats[k]); mesh.name = k; mesh.frustumCulled = false; mesh.castShadow = k !== 'glass'; mesh.receiveShadow = true; mesh.customDepthMaterial = depth as T.MeshDepthMaterial; if (k === 'glass') mesh.renderOrder = 3; this.group.add(mesh); this.parts.push({ mesh, src: s }); }
  }
  bend(U: ArrayLike<number> | null) { for (const { mesh, src } of this.parts) { const d = mesh.geometry.getAttribute('disp') as T.BufferAttribute; if (!U) (d.array as Float32Array).fill(0); else src.forEach((v, i) => { const a = v.a * 6, b = v.b * 6; d.setXYZ(i, U[a] + (U[b] - U[a]) * v.t, U[a + 1] + (U[b + 1] - U[a + 1]) * v.t, U[a + 2] + (U[b + 2] - U[a + 2]) * v.t); }); d.needsUpdate = true; } }
  dispose() { this.parts.forEach(p => p.mesh.geometry.dispose()); }
}
