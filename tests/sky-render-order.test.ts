import { LessDepth, type MeshBasicNodeMaterial, PerspectiveCamera, Vector3, WebGLCoordinateSystem, WebGPUCoordinateSystem } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { parseInspectionPose } from '../src/app/inspectionPose';
import { waveSet } from '../src/env/ocean';
import { Ocean } from '../src/render/ocean';
import { createNoiseTexture } from '../src/render/noiseTextures';
import { SkyDome } from '../src/render/sky';
import { WORLD_MAX, WORLD_MIN } from '../src/world/constants';

describe('sky dome opaque depth ordering', () => {
  it('draws after opaque ocean without writing or overwriting equal depth', () => {
    const sky = new SkyDome();
    const ocean = new Ocean(sky, createNoiseTexture().texture);
    const material = sky.mesh.material as MeshBasicNodeMaterial;
    const water = ocean.mesh.material as MeshBasicNodeMaterial;
    expect(material.transparent).toBe(false);
    expect(water.transparent).toBe(false);
    expect(water.depthWrite).toBe(true);
    expect(sky.mesh.renderOrder).toBeGreaterThan(ocean.mesh.renderOrder);
    expect(material.depthTest).toBe(true);
    expect(material.depthWrite).toBe(false);
    expect(material.depthFunc).toBe(LessDepth);
  });

  it('encloses the world and ocean at all valid inspection elevations and stays within the far plane', () => {
    const sky = new SkyDome();
    const geometry = sky.mesh.geometry;
    const position = geometry.getAttribute('position');
    const indices = geometry.index;
    if (!indices) throw new Error('Sky sphere must be indexed');
    const a = new Vector3(), b = new Vector3(), c = new Vector3(), normal = new Vector3();
    let inradius = Infinity;
    let radius = 0;
    for (let i = 0; i < indices.count; i += 3) {
      a.fromBufferAttribute(position, indices.getX(i));
      b.fromBufferAttribute(position, indices.getX(i + 1));
      c.fromBufferAttribute(position, indices.getX(i + 2));
      normal.crossVectors(b.sub(a), c.sub(a)).normalize();
      inradius = Math.min(inradius, Math.abs(normal.dot(a)));
      radius = Math.max(radius, a.length());
    }
    const span = WORLD_MAX - WORLD_MIN;
    // Horizontal world span, plus conservative 2000 m vertical allowance covering supported eye heights,
    // signed Int16 terrain heights, grass and the far terrain skin.
    expect(inradius).toBeGreaterThan(Math.hypot(span, 2000, span));
    // Ocean grid extends 3500 m from the snapped eye, with <1.5 m snap remainder and storm displacement.
    const amplitude = waveSet('storm').reduce((total, wave) => total + wave.amplitude, 0);
    expect(inradius).toBeGreaterThan(Math.hypot(3501.5 + amplitude, 1500 + amplitude, 3501.5 + amplitude));
    expect(radius).toBeLessThan(7000);
  });

  it('retains depth room for the sky with the smallest accepted near plane on both backends', () => {
    const pose = parseInspectionPose('0,1,0,0,0,55,.005');
    if (!pose) throw new Error('Expected supported inspection pose');
    const geometry = new SkyDome().mesh.geometry;
    geometry.computeBoundingSphere();
    const radius = geometry.boundingSphere?.radius ?? Infinity;
    const camera = new PerspectiveCamera(pose.fov, 1, pose.near, 7000);
    const f32 = Math.fround;
    for (const system of [WebGLCoordinateSystem, WebGPUCoordinateSystem]) {
      camera.coordinateSystem = system;
      camera.updateProjectionMatrix();
      const m = camera.projectionMatrix.elements;
      // Worst view-space depth is at most the sphere radius. Model rounded clip projection and
      // a 24-bit normalized depth surface; LessDepth must still pass the depth clear value of one.
      const clipW = f32(radius);
      const clipZ = f32(f32(-clipW * f32(m[10])) + f32(m[14]));
      const ndc = f32(clipZ / clipW);
      const depth = system === WebGLCoordinateSystem ? f32(f32(ndc * 0.5) + 0.5) : ndc;
      expect(Math.round(depth * (2 ** 24 - 1))).toBeLessThan(2 ** 24 - 1);
    }
  });
});
