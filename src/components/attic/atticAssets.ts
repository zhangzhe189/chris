/**
 * Hidden Christmas Attic — Asset Registry & Render Engine Selection
 *
 * Rendering strategy:
 * - Default: Apple SHARP 3DGS (`gaussian` -> `@sparkjsdev/spark` + Three.js)
 * - Fallback: Photorealistic 2.5D (`2.5d`) when `?atticEngine=2.5d`, `?lite=1`, or WebGL/SPZ load fails.
 *
 * NOTE on Mobile 9:16 Master:
 * Currently only the final 16:9 Desktop master (`attic_desktop_master.jpg`) has been provided.
 * Mobile uses the exact unstretched 16:9 Gaussian / 2.5D scene with pan/orbit & curated viewpoint framing
 * until a dedicated 9:16 vertical attic master is provided.
 */

export type AtticEngineMode = 'gaussian' | '2.5d';

export const ATTIC_ASSETS = {
  gaussianSpz: './scenes/attic/gaussian/attic_desktop_sharp.spz',
  gaussianMeta: './scenes/attic/gaussian/attic_desktop_meta.json',
  base25dFull: './scenes/attic/attic_desktop_base.webp',
  base25dLite: './scenes/attic/attic_desktop_lite.webp',
  windowMask: './scenes/attic/attic_window_mask.png',
  loadingPostcard: './scenes/attic/loading/attic_postcard_desktop.jpg',
} as const;

export function detectAtticEngineMode(isLite: boolean): AtticEngineMode {
  if (typeof window === 'undefined') return isLite ? '2.5d' : 'gaussian';
  const params = new URLSearchParams(window.location.search);
  const explicit = params.get('atticEngine')?.trim().toLowerCase();
  if (explicit === '2.5d' || explicit === '25d') return '2.5d';
  if (explicit === 'gaussian' || explicit === '3dgs') return 'gaussian';
  if (isLite) return '2.5d';
  return 'gaussian';
}

let atticPostcardPreloaded = false;

export function preloadAtticPostcard(): void {
  if (typeof window === 'undefined' || atticPostcardPreloaded) return;
  atticPostcardPreloaded = true;
  const img = new Image();
  img.decoding = 'async';
  img.src = ATTIC_ASSETS.loadingPostcard;
}
