/** Pure zoom math shared by the Markdown image/diagram lightbox. */

export const LIGHTBOX_MIN_ZOOM = 0.1;
export const LIGHTBOX_MAX_ZOOM = 4;
export const LIGHTBOX_ZOOM_STEP = 1.25;

/** Keep zoom finite and inside the supported 10%–400% range. */
export function clampZoom(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(LIGHTBOX_MAX_ZOOM, Math.max(LIGHTBOX_MIN_ZOOM, value));
}

/** One button/keyboard zoom step in or out. */
export function stepZoom(current: number, direction: 1 | -1): number {
  return clampZoom(current * (direction > 0 ? LIGHTBOX_ZOOM_STEP : 1 / LIGHTBOX_ZOOM_STEP));
}

/**
 * Largest zoom (never above 100%) that fits the item inside the available
 * viewport. Invalid or zero measurements fall back to 100%.
 */
export function fitZoom(
  naturalWidth: number,
  naturalHeight: number,
  viewportWidth: number,
  viewportHeight: number,
): number {
  if (
    !Number.isFinite(naturalWidth) ||
    !Number.isFinite(naturalHeight) ||
    naturalWidth <= 0 ||
    naturalHeight <= 0 ||
    viewportWidth <= 0 ||
    viewportHeight <= 0
  ) {
    return 1;
  }
  return clampZoom(Math.min(1, viewportWidth / naturalWidth, viewportHeight / naturalHeight));
}

/** Convert a wheel delta into a smooth, bounded zoom factor. */
export function wheelZoom(current: number, deltaY: number): number {
  const bounded = Math.max(-160, Math.min(160, Number.isFinite(deltaY) ? deltaY : 0));
  return clampZoom(current * Math.exp(-bounded * 0.0015));
}

/** Human-readable zoom label, e.g. 100%, 47%. */
export function zoomPercent(zoom: number): string {
  return `${Math.round(clampZoom(zoom) * 100)}%`;
}
