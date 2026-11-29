import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three/webgpu';
import { vec2 } from 'three/tsl';
import {
  MOTHER_CANOPY_GREEN_SCALE, MOTHER_CONTACT_BY_LAYER, TURF_PHASE_AMPLITUDE_M, TURF_PHASE_CELL_M, turfAtlasPhase,
} from '../src/render/worldTurfCanopy';
import { CANOPY_AREA_RANGE, CANOPY_DIM } from '../src/render/worldTurfAssets';

// Numeric specification for the inverse shortest rotation used by the canopy TSL graph.
// Check against three's independently implemented quaternion rotation.
it('projects surface-frame canopy directions back into the authored mother frame', () => {
  const up = new Vector3(0, 1, 0);
  for (const normal of [up, new Vector3(.6, 1, -.2).normalize(), new Vector3(-2, 1, 3).normalize()]) {
    const inverse = new Quaternion().setFromUnitVectors(up, normal).invert();
    for (const sight of [normal, up, new Vector3(1, .03, -.2).normalize(), new Vector3(-.4, .5, .9).normalize()]) {
      const lateral = sight.y + (normal.x * sight.x + normal.z * sight.z) / (1 + normal.y);
      const local = new Vector3(sight.x - normal.x * lateral, normal.dot(sight), sight.z - normal.z * lateral);
      expect(local.distanceTo(sight.clone().applyQuaternion(inverse))).toBeLessThan(1e-10);
      expect(local.length()).toBeCloseTo(1, 10);
    }
  }
});

// Mixing expected passes has exact endpoints and cannot introduce the extra attenuation
// from mixing optical depths (whose exponential is their weighted geometric mean).
it('specifies an endpoint-preserving, non-extra-darkening transmittance handoff', () => {
  for (const [oldTau, rmsTau] of [[0, 0], [.9, .2], [.8, 1.4], [2, 5]]) {
    const oldPass = Math.exp(-oldTau), rmsPass = Math.exp(-rmsTau);
    for (const u of [0, .25, .5, .75, 1]) {
      const pass = (1 - u) * oldPass + u * rmsPass;
      expect(pass).toBeGreaterThanOrEqual(Math.min(oldPass, rmsPass) - 1e-12);
      expect(pass).toBeLessThanOrEqual(Math.max(oldPass, rmsPass) + 1e-12);
      expect(pass).toBeGreaterThanOrEqual(Math.exp(-((1 - u) * oldTau + u * rmsTau)) - 1e-12);
      if (u === 0) expect(pass).toBe(oldPass);
      if (u === 1) expect(pass).toBe(rmsPass);
    }
  }
});

// Integer PCG + 12-bit channels are the reference for both backend's phase graph.
// Check the C1 interpolation in grid coordinates, where the unit rotation does not
// change the Jacobian bound. No visual or GPU parity claim follows from this test.
it('specifies a bounded, world-fixed C1 phase without folding or lattice seams', () => {
  const corner = (x: number, z: number) => {
    const seed = (x + 1024) + (z + 1024) * 4096;
    const state = (Math.imul(seed, 747796405) + 2891336453) >>> 0;
    const word = Math.imul((state >>> ((state >>> 28) + 4)) ^ state, 277803737) >>> 0;
    const bits = (word ^ (word >>> 22)) >>> 0;
    return [bits >>> 20, (bits >>> 8) & 4095].map(n => n / 4096);
  };
  const phase = (x: number, z: number) => {
    const gx = x / TURF_PHASE_CELL_M, gz = z / TURF_PHASE_CELL_M;
    const ix = Math.floor(gx), iz = Math.floor(gz);
    const fx = gx - ix, fz = gz - iz;
    const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
    const a = corner(ix, iz), b = corner(ix + 1, iz), c = corner(ix, iz + 1), d = corner(ix + 1, iz + 1);
    return a.map((p, k) => ((p * (1 - u) + b[k] * u) * (1 - v) + (c[k] * (1 - u) + d[k] * u) * v) * 2 - 1)
      .map(p => p * TURF_PHASE_AMPLITUDE_M);
  };
  const analyticJacobianBound = 2 * (2 * TURF_PHASE_AMPLITUDE_M * 1.5 / TURF_PHASE_CELL_M);
  expect(analyticJacobianBound).toBeLessThan(1);
  const e = 1e-4;
  for (const x of [-2800, -12, -4, -1.75, 0, 1.5, 4, 21.4, 2800]) {
    for (const z of [-2800, -12.5, -4, 0, 1.5, 8, 2800]) {
      const p = phase(x, z), xp = phase(x + e, z), xm = phase(x - e, z), zp = phase(x, z + e), zm = phase(x, z - e);
      expect(Math.max(...p.map(Math.abs))).toBeLessThanOrEqual(TURF_PHASE_AMPLITUDE_M);
      const dx = xp.map((a, k) => (a - xm[k]) / (2 * e));
      const dz = zp.map((a, k) => (a - zm[k]) / (2 * e));
      expect(Math.hypot(...dx, ...dz)).toBeLessThanOrEqual(analyticJacobianBound + 1e-5);
      if (x % TURF_PHASE_CELL_M === 0) expect(Math.hypot(...dx)).toBeLessThan(.0001);
      if (z % TURF_PHASE_CELL_M === 0) expect(Math.hypot(...dz)).toBeLessThan(.0001);
    }
  }
  expect(turfAtlasPhase(vec2(-4, 4)).isNode).toBe(true);
});


// Use the actual packed 3-layer atlas, rather than synthetic green constants, to check
// the contact-weighted albedo specification on overhead and oblique views. This is not
// a GPU shader evaluation or an irradiance/BRDF parity assertion.
it('bounds the native-contact proxy against visible layer albedos without a universal darkening multiplier', () => {
  const asset = readFileSync(fileURLToPath(new URL('../assets/grass/sod-world-canopy.bin', import.meta.url)));
  const texels = CANOPY_DIM * CANOPY_DIM;
  const layers = MOTHER_CONTACT_BY_LAYER.map((contact, layerIndex) => {
    const area = new Vector3();
    let weightedGreen = 0;
    let totalArea = 0;
    for (let i = 0; i < texels; i++) {
      const start = 16 + (layerIndex * texels + i) * 4;
      const xyz = new Vector3(asset[start], asset[start + 1], asset[start + 2]);
      const weight = xyz.length();
      weightedGreen += weight * asset[start + 3] / 255;
      totalArea += weight;
      area.add(xyz);
    }
    return { area: area.multiplyScalar(CANOPY_AREA_RANGE / (texels * 255)), g: weightedGreen / totalArea, contact };
  });
  const toneRatios = [];
  for (const sight of [new Vector3(0, 1, 0), new Vector3(1, 1, 0).normalize(), new Vector3(.7, .16, .7).normalize()]) {
    const pass = layers.map(layer => Math.exp(-layer.area.clone().multiply(sight).length() / Math.max(.16, sight.y)));
    const weights = [(1 - pass[0]) * pass[1] * pass[2], (1 - pass[1]) * pass[2], 1 - pass[2]];
    const total = weights.reduce((a, b) => a + b);
    const contactBase = layers.reduce((sum, layer, i) => sum + weights[i] * layer.g * layer.contact, 0) / Math.max(total, .15);
    const nativeBase = contactBase * MOTHER_CANOPY_GREEN_SCALE;
    const oldBase = layers.reduce((sum, layer, i) => sum + weights[i] * layer.g * [.62, 1, 1.36][i], 0) / Math.max(total, .15) * 3.74;
    expect(nativeBase * .105).toBeCloseTo(contactBase * .34, 10);
    expect(nativeBase).toBeGreaterThan(.30);
    expect(nativeBase).toBeLessThan(oldBase);
    expect(.105 * nativeBase).toBeLessThan(.105);
    toneRatios.push(nativeBase / oldBase);
  }
  expect(Math.max(...toneRatios) - Math.min(...toneRatios)).toBeGreaterThan(.01);
});
