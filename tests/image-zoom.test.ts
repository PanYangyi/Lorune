import { describe, expect, it } from 'vitest';
import {
  LIGHTBOX_MAX_ZOOM,
  LIGHTBOX_MIN_ZOOM,
  clampZoom,
  fitZoom,
  stepZoom,
  wheelZoom,
  zoomPercent,
} from '../src/lib/utils/image-zoom';

describe('image / diagram lightbox zoom math', () => {
  it('clamps zoom to the supported range and repairs non-finite input', () => {
    expect(clampZoom(0.001)).toBe(LIGHTBOX_MIN_ZOOM);
    expect(clampZoom(99)).toBe(LIGHTBOX_MAX_ZOOM);
    expect(clampZoom(1.5)).toBe(1.5);
    expect(clampZoom(Number.NaN)).toBe(1);
  });

  it('steps in and out symmetrically without leaving the range', () => {
    expect(stepZoom(1, 1)).toBeCloseTo(1.25);
    expect(stepZoom(1.25, -1)).toBeCloseTo(1);
    expect(stepZoom(LIGHTBOX_MAX_ZOOM, 1)).toBe(LIGHTBOX_MAX_ZOOM);
    expect(stepZoom(LIGHTBOX_MIN_ZOOM, -1)).toBe(LIGHTBOX_MIN_ZOOM);
  });

  it('fits wide and tall items into the viewport without upscaling', () => {
    expect(fitZoom(3967, 500, 1800, 800)).toBeCloseTo(1800 / 3967);
    expect(fitZoom(394, 1756, 1800, 800)).toBeCloseTo(800 / 1756);
    expect(fitZoom(512, 512, 1800, 800)).toBe(1);
    expect(fitZoom(512, 512, 0, 800)).toBe(1);
  });

  it('smoothly zooms with wheel deltas in the right direction', () => {
    expect(wheelZoom(1, -100)).toBeGreaterThan(1);
    expect(wheelZoom(1, 100)).toBeLessThan(1);
    // One wheel event is capped at exp(±0.24); repeated steps still hit the global limits.
    expect(wheelZoom(1, -100000)).toBeCloseTo(Math.exp(0.24));
    expect(wheelZoom(1, 100000)).toBeCloseTo(Math.exp(-0.24));
    let zoomedIn = 1;
    let zoomedOut = 1;
    for (let i = 0; i < 20; i += 1) {
      zoomedIn = wheelZoom(zoomedIn, -160);
      zoomedOut = wheelZoom(zoomedOut, 160);
    }
    expect(zoomedIn).toBe(LIGHTBOX_MAX_ZOOM);
    expect(zoomedOut).toBe(LIGHTBOX_MIN_ZOOM);
    expect(wheelZoom(1, 0)).toBe(1);
  });

  it('formats zoom as a rounded percentage', () => {
    expect(zoomPercent(0.226)).toBe('23%');
    expect(zoomPercent(1)).toBe('100%');
    expect(zoomPercent(1.25)).toBe('125%');
  });
});
