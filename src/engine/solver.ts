// Sparse symmetric solver: reverse Cuthill–McKee ordering + skyline LDLᵀ.
export class Skyline {
  n: number; first: Int32Array; ptr: Int32Array; a: Float64Array; d: Float64Array;
  /** row i stores columns first[i]..i-1 */
  constructor(first: Int32Array) {
    this.n = first.length; this.first = first; this.ptr = new Int32Array(this.n + 1);
    for (let i = 0; i < this.n; i++) this.ptr[i + 1] = this.ptr[i] + (i - first[i]);
    this.a = new Float64Array(this.ptr[this.n]); this.d = new Float64Array(this.n);
  }
  add(i: number, j: number, v: number) {
    if (i === j) this.d[i] += v;
    else if (i > j) this.a[this.ptr[i] + j - this.first[i]] += v;
  }
  /** y = A x (before factorising) */
  mul(x: Float64Array, y: Float64Array) {
    const { n, first, ptr, a, d } = this;
    y.fill(0);
    for (let i = 0; i < n; i++) {
      let s = d[i] * x[i]; const xi = x[i];
      for (let j = first[i], k = ptr[i]; j < i; j++, k++) { const v = a[k]; s += v * x[j]; y[j] += v * xi; }
      y[i] += s;
    }
  }
  /** In-place factorisation. Returns -1 on success or the row of the first (near) zero or negative pivot. */
  factor(): number {
    const { n, first, ptr, a, d } = this;
    for (let i = 0; i < n; i++) {
      const fi = first[i], pi = ptr[i] - fi, di0 = d[i];
      for (let j = fi; j < i; j++) {
        const fj = first[j], pj = ptr[j] - fj; let s = a[pi + j];
        for (let k = fi > fj ? fi : fj; k < j; k++) s -= a[pi + k] * a[pj + k];
        a[pi + j] = s;
      }
      let di = di0;
      for (let j = fi; j < i; j++) { const w = a[pi + j], l = w / d[j]; di -= w * l; a[pi + j] = l; }
      if (!(di > di0 * 1e-10) || di <= 0) return i;
      d[i] = di;
    }
    return -1;
  }
  solve(b: Float64Array): Float64Array {
    const { n, first, ptr, a, d } = this, x = Float64Array.from(b);
    for (let i = 0; i < n; i++) { let s = x[i]; for (let j = first[i], k = ptr[i]; j < i; j++, k++) s -= a[k] * x[j]; x[i] = s; }
    for (let i = 0; i < n; i++) x[i] /= d[i];
    for (let i = n - 1; i >= 0; i--) { const xi = x[i]; if (xi !== 0) for (let j = first[i], k = ptr[i]; j < i; j++, k++) x[j] -= a[k] * xi; }
    return x;
  }
}
export function rcm(adj: number[][]): Int32Array {
  const n = adj.length, order: number[] = [], seen = new Uint8Array(n);
  const byDeg = [...adj.keys()].sort((a, b) => adj[a].length - adj[b].length);
  const bfs = (s: number) => { const dist = new Map([[s, 0]]), q = [s]; for (let h = 0; h < q.length; h++) for (const v of adj[q[h]]) if (!dist.has(v)) { dist.set(v, dist.get(q[h])! + 1); q.push(v); } return q[q.length - 1]; };
  for (const s0 of byDeg) {
    if (seen[s0]) continue;
    const s = bfs(bfs(s0)); const q = [s]; seen[s] = 1;
    for (let h = 0; h < q.length; h++) {
      const u = q[h]; order.push(u);
      for (const v of adj[u].filter(v => !seen[v]).sort((a, b) => adj[a].length - adj[b].length)) { seen[v] = 1; q.push(v); }
    }
  }
  const pos = new Int32Array(n); order.reverse().forEach((u, i) => { pos[u] = i; });
  return pos;
}
/** Jacobi eigen-solver for small symmetric matrices. Returns values and column vectors. */
export function jacobi(A: number[][]): { val: number[]; vec: number[][] } {
  const n = A.length, V: number[][] = A.map((_, i) => A.map((_, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 40; sweep++) {
    let off = 0, dg = 0;
    for (let i = 0; i < n; i++) { dg += A[i][i] ** 2; for (let j = 0; j < i; j++) off += A[i][j] ** 2; }
    if (off < 1e-22 * dg) break;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
      if (Math.abs(A[p][q]) < 1e-300) continue;
      const th = (A[q][q] - A[p][p]) / (2 * A[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < n; k++) { const a = A[k][p], b = A[k][q]; A[k][p] = c * a - s * b; A[k][q] = s * a + c * b; }
      for (let k = 0; k < n; k++) { const a = A[p][k], b = A[q][k]; A[p][k] = c * a - s * b; A[q][k] = s * a + c * b; }
      for (let k = 0; k < n; k++) { const a = V[k][p], b = V[k][q]; V[k][p] = c * a - s * b; V[k][q] = s * a + c * b; }
    }
  }
  return { val: A.map((r, i) => r[i]), vec: V };
}
