import { describe, expect, it } from 'vitest';
import { BLOOM_DEFAULTS } from '../../src/render/effects';
import { MAP_PALETTES, type MapMood } from '../../src/render/sky';

describe('Graphics & lighting configuration (src/render)', () => {
  const moods: MapMood[] = ['urban', 'countryside', 'snow'];

  it('defines valid hex colors, exposure 1.0, and balanced lighting for all moods', () => {
    for (const mood of moods) {
      const palette = MAP_PALETTES[mood];
      const hexFields = [
        palette.zenithColor,
        palette.horizonColor,
        palette.fogColor,
        palette.sunColor,
        palette.skyFillColor,
        palette.groundBounceColor,
        palette.roadColor,
        palette.pavementColor,
        palette.groundColor,
      ];

      for (const hex of hexFields) {
        expect(Number.isInteger(hex)).toBe(true);
        expect(hex).toBeGreaterThanOrEqual(0x000000);
        expect(hex).toBeLessThanOrEqual(0xffffff);
      }

      expect(palette.exposure).toBe(1.0);
      expect(palette.fogDensity).toBeGreaterThan(0);
      expect(palette.sunIntensity).toBeGreaterThan(0);
      expect(palette.sunIntensity).toBeLessThanOrEqual(1.6);
      expect(palette.fillIntensity).toBeGreaterThan(0);
      expect(palette.fillIntensity).toBeLessThanOrEqual(0.5);
      expect(palette.environmentIntensity).toBeGreaterThan(0);
      expect(palette.environmentIntensity).toBeLessThanOrEqual(0.45);
      expect(palette.sunPosition).toHaveLength(3);

      // Road, pavement, and ground must be distinct colors
      expect(palette.roadColor).not.toBe(palette.pavementColor);
      expect(palette.roadColor).not.toBe(palette.groundColor);
      expect(palette.pavementColor).not.toBe(palette.groundColor);
    }
  });

  it('configures bloom with low strength and high threshold for lamps only', () => {
    expect(BLOOM_DEFAULTS.strength).toBeGreaterThan(0);
    expect(BLOOM_DEFAULTS.strength).toBeLessThanOrEqual(0.35);
    expect(BLOOM_DEFAULTS.threshold).toBeGreaterThanOrEqual(1.1);
  });
});
