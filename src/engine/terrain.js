// A regular grid of ground heights in local meters.
// The map layer fills it from DEM tiles; tests fill it from formulas.

export class TerrainGrid {
  /**
   * @param {object} p
   * @param {number} p.originE  east of the first cell's center, meters
   * @param {number} p.originN  north of the first cell's center, meters
   * @param {number} p.cellSizeM  spacing between cell centers, meters
   * @param {number} p.cols
   * @param {number} p.rows
   * @param {Float32Array|number[]} p.heightsM  row-major from south-west, ground height above sea level
   * @param {string} [p.sourceLabel]  shown in the assumptions panel, e.g. "SRTM 30 m"
   */
  constructor({ originE, originN, cellSizeM, cols, rows, heightsM, sourceLabel = 'unknown' }) {
    if (heightsM.length !== cols * rows) throw new Error('heightsM length must equal cols * rows');
    this.originE = originE;
    this.originN = originN;
    this.cellSizeM = cellSizeM;
    this.cols = cols;
    this.rows = rows;
    this.heightsM = Float32Array.from(heightsM);
    this.sourceLabel = sourceLabel;
  }

  /**
   * Build a grid covering a box by calling sampleGroundM(e, n) at each cell center.
   * The box is grown to a whole number of cells.
   */
  static fromSampler({ minE, minN, maxE, maxN, cellSizeM, sampleGroundM, sourceLabel }) {
    const cols = Math.max(2, Math.ceil((maxE - minE) / cellSizeM) + 1);
    const rows = Math.max(2, Math.ceil((maxN - minN) / cellSizeM) + 1);
    const heightsM = new Float32Array(cols * rows);
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        heightsM[j * cols + i] = sampleGroundM(minE + i * cellSizeM, minN + j * cellSizeM);
      }
    }
    return new TerrainGrid({ originE: minE, originN: minN, cellSizeM, cols, rows, heightsM, sourceLabel });
  }

  get cellCount() {
    return this.cols * this.rows;
  }

  get cellAreaM2() {
    return this.cellSizeM * this.cellSizeM;
  }

  /** Center of cell (i, j) as a point. */
  cellCenter(i, j) {
    return { e: this.originE + i * this.cellSizeM, n: this.originN + j * this.cellSizeM };
  }

  /** Index of the cell containing a point, or -1 when outside. */
  indexAt(e, n) {
    const i = Math.round((e - this.originE) / this.cellSizeM);
    const j = Math.round((n - this.originN) / this.cellSizeM);
    if (i < 0 || j < 0 || i >= this.cols || j >= this.rows) return -1;
    return j * this.cols + i;
  }

  /** Ground height at any point, bilinear between cell centers, clamped at the edges. */
  groundAt(e, n) {
    const x = Math.min(Math.max((e - this.originE) / this.cellSizeM, 0), this.cols - 1);
    const y = Math.min(Math.max((n - this.originN) / this.cellSizeM, 0), this.rows - 1);
    const i0 = Math.min(Math.floor(x), this.cols - 2);
    const j0 = Math.min(Math.floor(y), this.rows - 2);
    const fx = x - i0;
    const fy = y - j0;
    const h = this.heightsM;
    const c = this.cols;
    const south = h[j0 * c + i0] * (1 - fx) + h[j0 * c + i0 + 1] * fx;
    const north = h[(j0 + 1) * c + i0] * (1 - fx) + h[(j0 + 1) * c + i0 + 1] * fx;
    return south * (1 - fy) + north * fy;
  }
}
