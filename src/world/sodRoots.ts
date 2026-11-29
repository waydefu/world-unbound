import { WORLD_MIN } from './constants';

export const SOD_LEAVES_PER_CROWN = 9;
export const SOD_CROWNS_PER_M2 = 8_836;
export const SOD_LEAVES_PER_M2 = SOD_CROWNS_PER_M2 * SOD_LEAVES_PER_CROWN;
export const SOD_TRIANGLE_M = 2;
export const SOD_ROOT_INSET_M = 0.002;

/** Stable integer scrambling for a triangle and its progressive equal-area sample sequence. @hot */
export function sodHash(value: number): number {
  let n = value | 0;
  n = Math.imul(n ^ (n >>> 16), 0x21f0aaad);
  n = Math.imul(n ^ (n >>> 15), 0x735a2d97);
  return (n ^ (n >>> 15)) >>> 0;
}

/** An independent seed for each authoritative triangle, including negative map coordinates. @hot */
export function sodTriangleSeed(ix: number, iz: number, upper: number): number {
  return sodHash(Math.imul(ix, 73856093) ^ Math.imul(iz, 19349663) ^ (upper * 83492791));
}

/** Count crowns against surface area rather than the horizontal projection. @hot */
export function sodCrownCount(heightX: number, heightZ: number): number {
  return Math.round(2 * Math.hypot(1, heightX * 0.5, heightZ * 0.5) * SOD_CROWNS_PER_M2);
}

/** The uncentred affine transform (u, v, signed scale) for each base-four path. */
function triangleTransforms(depth: number): Float64Array {
  const count = 4 ** depth;
  const table = new Float64Array(count * 3);
  for (let code = 0; code < count; code++) {
    traverseTriangle(code, depth, table, code * 3, false);
  }
  return table;
}

/** @hot The generic traversal also builds the immutable transform tables once at module load. */
function traverseTriangle(code: number, depth: number, out: Float64Array, offset: number, centroid: boolean): void {
  let scale = 1;
  let u = 0;
  let v = 0;
  for (let level = 0; level < depth; level++) {
    const child = code & 3;
    code >>>= 2;
    const half = scale * 0.5;
    if (child === 1 || child === 3) u += half;
    if (child === 2 || child === 3) v += half;
    scale = child === 3 ? -half : half;
  }
  if (centroid) {
    out[offset] = u + scale / 3;
    out[offset + 1] = v + scale / 3;
  } else {
    out[offset] = u;
    out[offset + 1] = v;
    out[offset + 2] = scale;
  }
}

const PREFIX_TRANSFORMS = triangleTransforms(3);
const TAIL_TRANSFORMS = triangleTransforms(6);

/**
 * Basu–Owen-style base-four traversal of the four equal-area child triangles.
 * The least significant index digits select the coarsest children, so prefixes preserve coverage.
 * Returning the child centroid at depth 3 also supports rejecting subtrees outside the near range.
 * The common depth-9 path composes a three-digit prefix and six-digit tail. Their offsets
 * and scales are exact dyadic numbers; adding the final scale / 3 afterwards preserves
 * the original traversal's floating-point rounding and every authored root position.
 * @hot
 */
export function sodBarycentric(index: number, seed: number, out: Float64Array, depth = 9): void {
  const code = index ^ seed;
  const prefix = (code & 63) * 3;
  const scale = PREFIX_TRANSFORMS[prefix + 2];
  if (depth === 3) {
    out[0] = PREFIX_TRANSFORMS[prefix] + scale / 3;
    out[1] = PREFIX_TRANSFORMS[prefix + 1] + scale / 3;
  } else if (depth === 9) {
    const tail = ((code >>> 6) & 4095) * 3;
    const shift = scale * TAIL_TRANSFORMS[tail + 2] / 3;
    out[0] = (PREFIX_TRANSFORMS[prefix] + scale * TAIL_TRANSFORMS[tail]) + shift;
    out[1] = (PREFIX_TRANSFORMS[prefix + 1] + scale * TAIL_TRANSFORMS[tail + 1]) + shift;
  } else {
    traverseTriangle(code, depth, out, 0, true);
  }
}

/** Converts the same local triangle coordinates to either side of the terrain lattice diagonal. @hot */
export function sodWorldAxis(cell: number, fraction: number, upper: number): number {
  return WORLD_MIN + (cell + (upper ? 1 - fraction : fraction)) * SOD_TRIANGLE_M;
}
