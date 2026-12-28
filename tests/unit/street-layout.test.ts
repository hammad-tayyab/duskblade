import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadUrbanStreetLayout } from '../../src/data';

describe('Urban street layout & CC0 GLB assets (Sprint 2)', () => {
  const publicDir = path.resolve(process.cwd(), 'public');

  it('validates layout manifest and confirms all 9 GLB files and colormap texture exist with valid magic headers', () => {
    const layout = loadUrbanStreetLayout();
    expect(layout.models).toHaveLength(9);
    expect(layout.placements.length).toBeGreaterThanOrEqual(50);
    expect(layout.streetLamps.length).toBeGreaterThanOrEqual(16);

    for (const model of layout.models) {
      const diskPath = path.join(publicDir, model.path.replace(/^\//, ''));
      expect(fs.existsSync(diskPath), `Missing GLB file: ${diskPath}`).toBe(true);
      const buf = fs.readFileSync(diskPath);
      expect(buf.byteLength).toBeGreaterThan(1024);
      expect(buf.subarray(0, 4).toString('ascii')).toBe('glTF');
    }

    const colormapPath = path.join(publicDir, 'models', 'urban', 'Textures', 'colormap.png');
    expect(fs.existsSync(colormapPath), `Missing colormap texture: ${colormapPath}`).toBe(true);
    const pngBuf = fs.readFileSync(colormapPath);
    expect(pngBuf[0]).toBe(0x89);
    expect(pngBuf[1]).toBe(0x50);
    expect(pngBuf[2]).toBe(0x4e);
    expect(pngBuf[3]).toBe(0x47);
  });

  it('keeps the spawn area at (0, 0) clear of all street colliders', () => {
    const layout = loadUrbanStreetLayout();

    for (const placement of layout.placements) {
      if (!placement.collider) {
        continue;
      }
      const hx =
        placement.collider.halfExtents?.[0] ??
        (placement.collider.mode === 'fountain'
          ? placement.scale * 0.28
          : placement.collider.mode === 'tree_grove'
            ? placement.scale * 0.16
            : placement.scale * 0.55);
      const hz =
        placement.collider.halfExtents?.[2] ??
        (placement.collider.mode === 'fountain'
          ? placement.scale * 0.28
          : placement.collider.mode === 'tree_grove'
            ? placement.scale * 0.16
            : placement.scale * 0.55);
      const dx = Math.max(Math.abs(placement.position[0]) - hx, 0);
      const dz = Math.max(Math.abs(placement.position[2]) - hz, 0);
      expect(Math.hypot(dx, dz)).toBeGreaterThanOrEqual(2.5);
    }

    for (const item of layout.streetFurniture) {
      if (!item.collider) {
        continue;
      }
      const dx = Math.max(Math.abs(item.position[0]) - item.size[0] / 2, 0);
      const dz = Math.max(Math.abs(item.position[1]) - item.size[2] / 2, 0);
      expect(Math.hypot(dx, dz)).toBeGreaterThanOrEqual(2.5);
    }
  });
});
