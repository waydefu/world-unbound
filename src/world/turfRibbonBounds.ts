import { CELL_SIZE, WORLD_MIN } from './constants';
import { HEIGHT_DIM } from './terrainTextures';

/**
 * Conservative height interval of a rectangle of potential (jittered) ribbon roots.
 * All touched lattice vertices must be included because either terrain triangle
 * interpolates a convex combination of its corners. The terminal row/column
 * already contain the authoritative outside-terrain (water) height.
 */
export function ribbonTileHeightRange(heights: Float32Array, minX: number, minZ: number,
  maxX: number, maxZ: number, out: Float64Array): void {
  const ix0 = Math.floor((minX - WORLD_MIN) / CELL_SIZE);
  const iz0 = Math.floor((minZ - WORLD_MIN) / CELL_SIZE);
  const ix1 = Math.ceil((maxX - WORLD_MIN) / CELL_SIZE);
  const iz1 = Math.ceil((maxZ - WORLD_MIN) / CELL_SIZE);
  const outside = ix0 < 0 || iz0 < 0 || ix1 >= HEIGHT_DIM || iz1 >= HEIGHT_DIM;
  let low = outside ? heights[HEIGHT_DIM - 1] : Infinity;
  let high = outside ? low : -Infinity;
  for (let iz = Math.max(0, iz0); iz <= Math.min(HEIGHT_DIM - 1, iz1); iz++) {
    const row = iz * HEIGHT_DIM;
    for (let ix = Math.max(0, ix0); ix <= Math.min(HEIGHT_DIM - 1, ix1); ix++) {
      const y = heights[row + ix];
      low = Math.min(low, y);
      high = Math.max(high, y);
    }
  }
  out[0] = low;
  out[1] = high;
}
