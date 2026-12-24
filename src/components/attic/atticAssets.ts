/**
 * Hidden Christmas Attic — Dual-Variant Asset Registry & Render Engine Selection
 *
 * Rendering strategy:
 * - Default: Independent Apple SHARP 3DGS (`gaussian` -> `@sparkjsdev/spark` + Three.js)
 *   - Desktop (16:9): `attic_desktop_sharp.spz`
 *   - Mobile  (9:16): `attic_mobile_sharp.spz`
 * - Fallback: Independent Photorealistic 2.5D (`2.5d`) when `?atticEngine=2.5d`, `?lite=1`, or WebGL/SPZ fails.
 */

export type AtticEngineMode = 'gaussian' | '2.5d';
export type AtticViewportVariant = 'desktop' | 'mobile';

export interface AtticVariantAssets {
  variant: AtticViewportVariant;
  artAspect: number;
  gaussianSpz: string;
  gaussianMeta: string;
  base25dFull: string;
  base25dLite: string;
  windowMask: string;
  windowRect: [number, number, number, number];
  curtainClosedColor: string;
  curtainClosedMask: string;
  curtainClosedRgba: string;
  curtainRect: [number, number, number, number];
  curtainSeamU: number;
  loadingPostcard: string;
}

export const ATTIC_VARIANT_ASSETS: Record<AtticViewportVariant, AtticVariantAssets> = {
  desktop: {
    variant: 'desktop',
    artAspect: 2000 / 1125,
    gaussianSpz: './scenes/attic/gaussian/attic_desktop_sharp.spz',
    gaussianMeta: './scenes/attic/gaussian/attic_desktop_meta.json',
    base25dFull: './scenes/attic/attic_desktop_base.webp',
    base25dLite: './scenes/attic/attic_desktop_lite.webp',
    windowMask: './scenes/attic/attic_window_mask.png',
    windowRect: [0.415, 0.195, 0.588, 0.482],
    curtainClosedColor: './scenes/attic/attic_curtain_closed_desktop.webp',
    curtainClosedMask: './scenes/attic/attic_curtain_mask_desktop.png',
    curtainClosedRgba: './scenes/attic/attic_curtain_closed_desktop_rgba.webp',
    curtainRect: [0.386, 0.16178, 0.6145, 0.54311],
    curtainSeamU: 0.4989,
    loadingPostcard: './scenes/attic/loading/attic_postcard_desktop.jpg',
  },
  mobile: {
    variant: 'mobile',
    artAspect: 1125 / 2000,
    gaussianSpz: './scenes/attic/gaussian/attic_mobile_sharp.spz',
    gaussianMeta: './scenes/attic/gaussian/attic_mobile_meta.json',
    base25dFull: './scenes/attic/attic_mobile_base.webp',
    base25dLite: './scenes/attic/attic_mobile_lite.webp',
    windowMask: './scenes/attic/attic_window_mask_mobile.png',
    windowRect: [0.386, 0.412, 0.615, 0.562],
    curtainClosedColor: './scenes/attic/attic_curtain_closed_mobile.webp',
    curtainClosedMask: './scenes/attic/attic_curtain_mask_mobile.png',
    curtainClosedRgba: './scenes/attic/attic_curtain_closed_mobile_rgba.webp',
    curtainRect: [0.34933, 0.405, 0.65067, 0.585],
    curtainSeamU: 0.5015,
    loadingPostcard: './scenes/attic/loading/attic_postcard_mobile.jpg',
  },
};

/** @deprecated Back-compat alias pointing to desktop asset paths */
export const ATTIC_ASSETS = ATTIC_VARIANT_ASSETS.desktop;

export function detectAtticVariant(): AtticViewportVariant {
  if (typeof window === 'undefined') return 'desktop';
  const w = window.innerWidth;
  const h = Math.max(1, window.innerHeight);
  return w < 768 || w / h < 0.88 ? 'mobile' : 'desktop';
}

export function getAtticAssets(variant: AtticViewportVariant): AtticVariantAssets {
  return ATTIC_VARIANT_ASSETS[variant];
}

export function detectAtticEngineMode(isLite: boolean): AtticEngineMode {
  if (typeof window === 'undefined') return isLite ? '2.5d' : 'gaussian';
  const params = new URLSearchParams(window.location.search);
  const explicit = params.get('atticEngine')?.trim().toLowerCase();
  if (explicit === '2.5d' || explicit === '25d') return '2.5d';
  if (explicit === 'gaussian' || explicit === '3dgs') return 'gaussian';
  if (isLite) return '2.5d';
  return 'gaussian';
}

let preloadedAtticVariant: AtticViewportVariant | null = null;
let preloadedWrappingTile = false;

export const ATTIC_WRAPPING_PAPER_TILE = './scenes/attic/wrapping_paper_forest_tile.webp';

/** Quietly warms ONLY the viewport-matching attic loading preview card + seamless wrapping paper tile */
export function preloadAtticPostcard(): void {
  if (typeof window === 'undefined') return;
  if (!preloadedWrappingTile) {
    preloadedWrappingTile = true;
    const tileImg = new Image();
    tileImg.decoding = 'async';
    tileImg.src = ATTIC_WRAPPING_PAPER_TILE;
  }
  const variant = detectAtticVariant();
  if (preloadedAtticVariant === variant) return;
  preloadedAtticVariant = variant;
  const img = new Image();
  img.decoding = 'async';
  img.src = ATTIC_VARIANT_ASSETS[variant].loadingPostcard;
}
