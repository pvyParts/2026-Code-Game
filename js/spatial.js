// Uniform-grid spatial hash for neighbour queries. Rebuilt every step.

export class SpatialHash {
  constructor(worldSize, cellSize) {
    this.cellSize = cellSize;
    this.cols = Math.ceil(worldSize / cellSize);
    this.buckets = Array.from({ length: this.cols * this.cols }, () => []);
  }

  build(items) {
    for (const b of this.buckets) b.length = 0;
    for (const it of items) this.buckets[this.key(it.x, it.y)].push(it);
  }

  key(x, y) {
    const c = this.cols;
    let i = Math.floor(x / this.cellSize), j = Math.floor(y / this.cellSize);
    if (i < 0) i = 0; else if (i >= c) i = c - 1;
    if (j < 0) j = 0; else if (j >= c) j = c - 1;
    return j * c + i;
  }

  // Calls fn(item) for items in buckets overlapping the circle (x, y, r).
  query(x, y, r, fn) {
    const c = this.cols, s = this.cellSize;
    const i0 = Math.max(0, Math.floor((x - r) / s)), i1 = Math.min(c - 1, Math.floor((x + r) / s));
    const j0 = Math.max(0, Math.floor((y - r) / s)), j1 = Math.min(c - 1, Math.floor((y + r) / s));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const b = this.buckets[j * c + i];
        for (let k = 0; k < b.length; k++) fn(b[k]);
      }
    }
  }
}
