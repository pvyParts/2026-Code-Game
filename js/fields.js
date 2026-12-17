// Scalar fields on an n x n grid over the square world, masked to the circular dish.
// Pure data: no DOM, so it runs in Node for the balance harness.

export class Field {
  constructor(n, worldSize, dishR, initial = 0) {
    this.n = n;
    this.worldSize = worldSize;
    this.cs = worldSize / n; // world units per square
    this.data = new Float32Array(n * n).fill(initial);
    this.tmp = new Float32Array(n * n);
    this.mask = new Uint8Array(n * n);
    const c = worldSize / 2;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = (i + 0.5) * this.cs - c;
        const y = (j + 0.5) * this.cs - c;
        const inside = x * x + y * y <= dishR * dishR;
        this.mask[j * n + i] = inside ? 1 : 0;
        if (!inside) this.data[j * n + i] = 0;
      }
    }
  }

  index(x, y) {
    const n = this.n;
    let i = Math.floor(x / this.cs), j = Math.floor(y / this.cs);
    if (i < 0) i = 0; else if (i >= n) i = n - 1;
    if (j < 0) j = 0; else if (j >= n) j = n - 1;
    return j * n + i;
  }

  // Bilinear sample at world coords.
  sample(x, y) {
    const n = this.n, d = this.data;
    let fx = x / this.cs - 0.5, fy = y / this.cs - 0.5;
    if (fx < 0) fx = 0; else if (fx > n - 1.001) fx = n - 1.001;
    if (fy < 0) fy = 0; else if (fy > n - 1.001) fy = n - 1.001;
    const i = fx | 0, j = fy | 0, tx = fx - i, ty = fy - j;
    const k = j * n + i;
    const a = d[k], b = d[k + 1], c = d[k + n], e = d[k + n + 1];
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + e * tx) * ty;
  }

  // Remove up to `amount` from the square under (x, y); returns what was taken.
  take(x, y, amount) {
    const k = this.index(x, y);
    const have = this.data[k];
    const t = amount < have ? amount : have;
    this.data[k] = have - t;
    return t;
  }

  // Area-aware uptake: average concentration over squares within `radius`, and a function to
  // remove `amount` from those squares in proportion to what each holds.
  areaMean(x, y, radius) {
    const n = this.n, cs = this.cs, d = this.data;
    const i0 = Math.max(0, Math.floor((x - radius) / cs)), i1 = Math.min(n - 1, Math.floor((x + radius) / cs));
    const j0 = Math.max(0, Math.floor((y - radius) / cs)), j1 = Math.min(n - 1, Math.floor((y + radius) / cs));
    let s = 0, cnt = 0;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { s += d[j * n + i]; cnt++; }
    return cnt ? s / cnt : 0;
  }

  takeArea(x, y, radius, amount) {
    const n = this.n, cs = this.cs, d = this.data;
    const i0 = Math.max(0, Math.floor((x - radius) / cs)), i1 = Math.min(n - 1, Math.floor((x + radius) / cs));
    const j0 = Math.max(0, Math.floor((y - radius) / cs)), j1 = Math.min(n - 1, Math.floor((y + radius) / cs));
    let total = 0;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) total += d[j * n + i];
    if (total <= 0) return 0;
    const t = Math.min(amount, total);
    const f = 1 - t / total;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) d[j * n + i] *= f;
    return t;
  }

  // Add a smooth blob. `amount` is the peak added at the centre.
  addBlob(x, y, radius, amount) {
    const n = this.n, cs = this.cs;
    const i0 = Math.max(0, Math.floor((x - radius) / cs)), i1 = Math.min(n - 1, Math.floor((x + radius) / cs));
    const j0 = Math.max(0, Math.floor((y - radius) / cs)), j1 = Math.min(n - 1, Math.floor((y + radius) / cs));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const k = j * n + i;
        if (!this.mask[k]) continue;
        const dx = (i + 0.5) * cs - x, dy = (j + 0.5) * cs - y;
        const r2 = (dx * dx + dy * dy) / (radius * radius);
        if (r2 >= 1) continue;
        const f = (1 - r2) * (1 - r2);
        this.data[k] += amount * f;
      }
    }
  }

  // Explicit diffusion; no flux across the dish edge.
  diffuse(rate, dt) {
    const n = this.n, d = this.data, t = this.tmp, m = this.mask;
    const a = Math.min(0.24, rate * dt);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const k = j * n + i;
        if (!m[k]) { t[k] = 0; continue; }
        const v = d[k];
        const l = i > 0 && m[k - 1] ? d[k - 1] : v;
        const r = i < n - 1 && m[k + 1] ? d[k + 1] : v;
        const u = j > 0 && m[k - n] ? d[k - n] : v;
        const w = j < n - 1 && m[k + n] ? d[k + n] : v;
        t[k] = v + a * (l + r + u + w - 4 * v);
      }
    }
    this.data = t;
    this.tmp = d;
  }

  // Relax toward a baseline value (regrowth for nutrients, return-to-ambient for temperature).
  relax(baseline, rate, dt) {
    const d = this.data, m = this.mask, a = Math.min(1, rate * dt);
    for (let k = 0; k < d.length; k++) {
      if (m[k]) d[k] += (baseline - d[k]) * a;
    }
  }

  // Relax toward a per-square target profile (same length as data).
  relaxTo(profile, rate, dt) {
    const d = this.data, m = this.mask, a = Math.min(1, rate * dt);
    for (let k = 0; k < d.length; k++) {
      if (m[k]) d[k] += (profile[k] - d[k]) * a;
    }
  }

  total() {
    let s = 0;
    for (let k = 0; k < this.data.length; k++) s += this.data[k];
    return s;
  }
}
