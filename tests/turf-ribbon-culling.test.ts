import { DataTexture, Group, PerspectiveCamera, type InstancedBufferAttribute } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { TURF_SITES } from '../src/app/cameras';
import { BUDGET_BALANCED, MemoryRegistry } from '../src/perf/memoryRegistry';
import { createGrassWind } from '../src/render/grassWind';
import { TurfRibbonLod } from '../src/render/turfRibbonLod';
import { WorldTurf } from '../src/render/worldTurf';
import { CELL_SIZE, WORLD_MAX, WORLD_MIN } from '../src/world/constants';
import { heightAt, interpolateCell } from '../src/world/heightField';
import { buildHeightTexture, HEIGHT_DIM, materialDim, type TerrainTextureData } from '../src/world/terrainTextures';
import { turfVisible } from '../src/world/turfPopulation';
import { ribbonTileHeightRange } from '../src/world/turfRibbonBounds';

const index = (x: number, z: number) => (z - WORLD_MIN) / CELL_SIZE * HEIGHT_DIM + (x - WORLD_MIN) / CELL_SIZE;

describe('ribbon resident window', () => {
  it('bounds every jittered root, including terrain cells missed by the centre lookup', () => {
    const heights = new Float32Array(HEIGHT_DIM * HEIGHT_DIM);
    // A 16-position ribbon tile can span more than one 2 m height cell.
    // Jitter reaches the next triangle beyond its nominal centre positions.
    heights[index(4, 2)] = 100;
    heights[index(-2, 0)] = -25;
    const minX = -.0725, maxX = 2.2475, minZ = -.0725, maxZ = 2.2475;
    const bounds = new Float64Array(2);
    ribbonTileHeightRange(heights, minX, minZ, maxX, maxZ, bounds);
    expect(Array.from(bounds)).toEqual([-25, 100]);

    // An upward-facing frustum boundary that rejected the old central cell,
    // even though a steep-edge root is within the per-root padding.
    const planes = new Float32Array(24);
    planes.set([0, 1, 0, -15]);
    const rootX = maxX, rootZ = 2;
    const rootHeight = interpolateCell(heights[index(2, 2)], heights[index(4, 2)],
      heights[index(2, 4)], heights[index(4, 4)], (rootX - 2) / 2, 0);
    const padding = 6;
    const xHalf = (maxX - minX) / 2, zHalf = (maxZ - minZ) / 2;
    expect(turfVisible(planes, rootX, rootHeight, rootZ, padding)).toBe(true);
    expect(turfVisible(planes, (minX + maxX) / 2, 0, (minZ + maxZ) / 2,
      padding + Math.hypot(xHalf, 1.2, zHalf))).toBe(false);
    expect(turfVisible(planes, (minX + maxX) / 2, (bounds[0] + bounds[1]) / 2, (minZ + maxZ) / 2,
      padding + Math.hypot(xHalf, (bounds[1] - bounds[0]) / 2, zHalf))).toBe(true);
  });

  it('includes the terminal and outside-terrain heights at both edges', () => {
    const heights = new Float32Array(HEIGHT_DIM * HEIGHT_DIM);
    const bounds = new Float64Array(2);
    heights[HEIGHT_DIM - 1] = -55;
    heights[index(WORLD_MIN, 0)] = 600;
    heights[index(WORLD_MAX, 0)] = -55;
    heights[index(WORLD_MAX - 2, 0)] = 80;
    ribbonTileHeightRange(heights, WORLD_MIN - .03, 0, WORLD_MIN + .03, .15, bounds);
    expect(Array.from(bounds)).toEqual([-55, 600]);
    ribbonTileHeightRange(heights, WORLD_MAX - .15, 0, WORLD_MAX + .03, .15, bounds);
    expect(Array.from(bounds)).toEqual([-55, 80]);
  });

  it('rebuilds only when a moving camera can expose an omitted root after a detail shrink', async () => {
    const dim = materialDim(2);
    const vegetation = new Uint8Array(dim * dim * 4);
    for (let i = 0; i < vegetation.length; i += 4) vegetation[i] = 255;
    const terrain: TerrainTextureData = {
      height: buildHeightTexture(), material: new Uint8Array(), normal: new Uint8Array(),
      materialStep: 2, pyramid: new Float32Array(), ms: 0,
      masks: { vegetation, windChannel: new Float32Array(), wetness: new Uint8Array(), openness: new Uint8Array(), ms: 0 },
    };
    const height = new DataTexture();
    const wind = createGrassWind();
    const native = new WorldTurf(new Group(), terrain, { master: [], height, water: height, wind, shadows: false },
      null, false, null, new MemoryRegistry(BUDGET_BALANCED), 'canopy');
    const lod = await TurfRibbonLod.load(height, terrain, 20, native, wind, false, true, 'solid');
    const camera = new PerspectiveCamera(50, 16 / 9, .008, 18_000);
    camera.lookAt(0, -.03, -1);
    camera.updateMatrixWorld(true);
    const { x, z } = TURF_SITES.lowland;
    const y = heightAt(x, z) + .055;
    const attr = lod.mesh.geometry.getAttribute('ribbonRoot') as InstancedBufferAttribute;
    const keys = () => {
      const set = new Set<string>();
      for (let i = 0; i < lod.mesh.geometry.instanceCount; i++) set.add([attr.getX(i), attr.getZ(i)].join(','));
      return set;
    };
    native.detailReach.value.set(3, 4);
    lod.update(x, y, z, camera);
    expect(lod.mesh.geometry.instanceCount).toBeGreaterThan(0);
    const original = keys();
    const version = attr.version;

    // Reducing detail at rest, or moving a small amount, is safe without a rebuild.
    native.detailReach.value.set(2.6, 2.6 * 4 / 3);
    lod.update(x, y, z, camera);
    lod.update(x + .1, y, z, camera);
    expect(attr.version).toBe(version);

    // 0.89 m is below the 0.9 m normal rebuild threshold, but the former
    // 1.8 m hidden sphere can now extend to a visible distance beyond 2.6 m.
    lod.update(x + .89, y, z, camera);
    expect(attr.version).toBeGreaterThan(version);
    let restored = 0;
    for (let i = 0; i < lod.mesh.geometry.instanceCount; i++) {
      const rx = attr.getX(i), ry = attr.getY(i), rz = attr.getZ(i);
      if (Math.hypot(rx - x, ry - y, rz - z) <= 1.8 && Math.hypot(rx - x - .89, ry - y, rz - z) > 2.6) {
        expect(original.has([rx, rz].join(','))).toBe(false);
        restored++;
      }
    }
    expect(restored).toBeGreaterThan(0);
    const rebuiltVersion = attr.version;
    lod.update(x + .90, y, z, camera);
    expect(attr.version).toBe(rebuiltVersion);
    lod.mesh.geometry.dispose();
    lod.mesh.material.dispose();
    height.dispose();
  });
});
