import { describe, expect, it } from 'vitest';
import { sodBarycentric, sodHash } from '../src/world/sodRoots';

// Independent reference: the original one-child-at-a-time sampling algorithm.
function original(index: number, seed: number, out: Float64Array, depth: number): void {
  let scale = 1;
  let u = 0;
  let v = 0;
  for (let level = 0; level < depth; level++) {
    const child = (index ^ seed) & 3;
    index >>>= 2;
    seed >>>= 2;
    const half = scale * 0.5;
    if (child === 1 || child === 3) u += half;
    if (child === 2 || child === 3) v += half;
    scale = child === 3 ? -half : half;
  }
  out[0] = u + scale / 3;
  out[1] = v + scale / 3;
}

describe('grass barycentric sampling', () => {
  for (const depth of [3, 9]) {
    it(`matches every depth-${depth} path bit for bit, including signed seeds`, () => {
      const expected = new Float64Array(2);
      const actual = new Float64Array(2);
      for (let code = 0; code < 4 ** depth; code++) {
        const seed = sodHash(code) | 0;
        const index = code ^ seed; // Enumerates every effective traversal, exercising all seed bits.
        original(index, seed, expected, depth);
        sodBarycentric(index, seed, actual, depth);
        if (!Object.is(actual[0], expected[0]) || !Object.is(actual[1], expected[1])) {
          throw new Error(`Changed root at depth ${depth}, path ${code}: ${actual} instead of ${expected}`);
        }
      }
      expect(actual).toEqual(expected);
    });
  }

  it('preserves arbitrary-depth traversal and the default depth', () => {
    const expected = new Float64Array(2);
    const actual = new Float64Array(2);
    for (const index of [0, 1, -1, 0x7fffffff, 0x80000000, 0xffffffff]) {
      for (const seed of [0, 1, -1, 0x12345678, 0x80000000, 0xffffffff]) {
        for (const depth of [0, 1, 2, 4, 5, 6, 7, 8, 10, 12, 16, 17]) {
          original(index, seed, expected, depth);
          sodBarycentric(index, seed, actual, depth);
          expect(actual).toEqual(expected);
        }
        original(index, seed, expected, 9);
        sodBarycentric(index, seed, actual);
        expect(actual).toEqual(expected);
      }
    }
  });
});
