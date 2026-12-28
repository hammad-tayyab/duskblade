import { describe, expect, it } from 'vitest';
import { MAP_PALETTES, type MapMood } from '../../src/render/sky';

describe('Map palettes (src/render/sky)', () => {
  const moods: MapMood[] = ['urban', 'countryside', 'snow'];

  it('defines valid hex colors and positive lighting/fog parameters for all moods', () => {
    for (const mood of moods) {
      const palette = MAP_PALETTES[mood];
      const hexFields = [
        palette.zenithColor,
        palette.horizonColor,
        palette.fogColor,
        palette.sunColor,
        palette.skyFillColor,
        palette.groundBounceColor,
        palette.groundColor,
      ];

      for (const hex of hexFields) {
        expect(Number.isInteger(hex)).toBe(true);
        expect(hex).toBeGreaterThanOrEqual(0x000000);
        expect(hex).toBeLessThanOrEqual(0xffffff);
      }

      expect(palette.fogDensity).toBeGreaterThan(0);
      expect(palette.sunIntensity).toBeGreaterThan(0);
      expect(palette.fillIntensity).toBeGreaterThan(0);
      expect(palette.exposure).toBeGreaterThan(0);
      expect(palette.sunPosition).toHaveLength(3);
    }
  });
});
