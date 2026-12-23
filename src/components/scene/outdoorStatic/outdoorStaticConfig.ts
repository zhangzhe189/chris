/**
 * Pixel-calibrated configuration & responsive framing geometry for the
 * Outdoor Static Scene (Desktop 16:9 & Mobile 9:16 finalized masters).
 *
 * Every anchored dynamic layer (sky-masked aurora, chimney woodsmoke,
 * tree star glow, restrained local bulb breathing, subtle cabin window warmth)
 * shares the exact same locked-aspect stage rect as the background <img>,
 * guaranteeing 0px anchor drift across 1920x1080, 1440x900, ultrawide,
 * and 390x844 / 375x812 / 360x800 mobile viewports.
 */

export type OutdoorStaticVariant = 'desktop' | 'mobile';

export interface NormalizedPoint {
  x: number;
  y: number;
}

export interface OutdoorStaticTreeLight extends NormalizedPoint {
  strength: number;
}

export interface OutdoorStaticWindow extends NormalizedPoint {
  id: 'attic' | 'parlor';
  rx: number;
  ry: number;
}

export interface OutdoorStaticChimney extends NormalizedPoint {
  rimWidth: number;
}

export interface OutdoorStaticRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface OutdoorStaticVariantConfig {
  variant: OutdoorStaticVariant;
  width: number;
  height: number;
  aspect: number;
  imageSrc: string;
  skyMaskSrc: string;
  /** Alpha-channel sky mask PNG for universal CSS mask-image (iOS Safari / Android / Desktop) */
  skyAlphaMaskSrc: string;
  /** Exact sampled top/bottom edge hex colors for seamless tall-viewport blending */
  topEdgeHex: string;
  bottomEdgeHex: string;
  /** Calibrated focal point (0..1) keeping both tree and cabin uncropped across aspect ratios */
  focalX: number;
  focalY: number;
  objectPosition: string;
  star: NormalizedPoint;
  chimney: OutdoorStaticChimney;
  /** Pixel-calibrated wooden wreath front door hitbox for entering 1F Vintage Noel cabin */
  cabinDoor: OutdoorStaticRect;
  windows: OutdoorStaticWindow[];
  treeLights: OutdoorStaticTreeLight[];
}

export const OUTDOOR_STATIC_CONFIG: Record<OutdoorStaticVariant, OutdoorStaticVariantConfig> = {
  desktop: {
    variant: 'desktop',
    width: 1024,
    height: 576,
    aspect: 16 / 9,
    imageSrc: './scenes/outdoor_static/outdoor_desktop.webp',
    skyMaskSrc: './scenes/outdoor_static/sky_mask_desktop.png',
    skyAlphaMaskSrc: './scenes/outdoor_static/sky_alpha_desktop.png',
    topEdgeHex: '#010f1e',
    bottomEdgeHex: '#17384e',
    // Tree spans x=[0.10..0.425], Cabin spans x=[0.58..0.78] -> midpoint x=0.44 keeps BOTH intact even on 16:10 & 4:3!
    // Star at y=0.097, tree base at y=0.87 -> focalY=0.46 keeps star & cabin safely framed on 21:9 ultrawide.
    focalX: 0.44,
    focalY: 0.46,
    objectPosition: '44% 46%',
    star: { x: 0.2623, y: 0.0966 },
    chimney: { x: 0.709, y: 0.476, rimWidth: 0.022 },
    cabinDoor: { x0: 0.628, y0: 0.646, x1: 0.658, y1: 0.742 },
    windows: [
      { id: 'attic', x: 0.658, y: 0.582, rx: 0.015, ry: 0.028 },
      { id: 'parlor', x: 0.68, y: 0.677, rx: 0.018, ry: 0.028 },
    ],
    treeLights: [
      { x: 0.2227, y: 0.592, strength: 0.752 },
      { x: 0.2061, y: 0.7101, strength: 0.744 },
      { x: 0.2188, y: 0.5156, strength: 0.74 },
      { x: 0.2812, y: 0.5885, strength: 0.731 },
      { x: 0.3535, y: 0.7431, strength: 0.719 },
      { x: 0.3203, y: 0.4774, strength: 0.711 },
      { x: 0.332, y: 0.6094, strength: 0.707 },
      { x: 0.2344, y: 0.8125, strength: 0.699 },
      { x: 0.3203, y: 0.7691, strength: 0.696 },
      { x: 0.1914, y: 0.8299, strength: 0.69 },
      { x: 0.21, y: 0.4583, strength: 0.686 },
      { x: 0.2842, y: 0.4323, strength: 0.67 },
      { x: 0.2695, y: 0.2326, strength: 0.666 },
      { x: 0.2666, y: 0.4983, strength: 0.662 },
      { x: 0.2549, y: 0.625, strength: 0.662 },
      { x: 0.1904, y: 0.566, strength: 0.662 },
      { x: 0.3535, y: 0.8368, strength: 0.65 },
      { x: 0.3525, y: 0.6753, strength: 0.65 },
    ],
  },
  mobile: {
    variant: 'mobile',
    width: 576,
    height: 1024,
    aspect: 9 / 16,
    imageSrc: './scenes/outdoor_static/outdoor_mobile.webp',
    skyMaskSrc: './scenes/outdoor_static/sky_mask_mobile.png',
    skyAlphaMaskSrc: './scenes/outdoor_static/sky_alpha_mobile.png',
    topEdgeHex: '#020915',
    bottomEdgeHex: '#0b263d',
    // Tree spans x=[0.04..0.55], Cabin spans x=[0.605..0.952] -> centered horizontally, slightly biased vertically
    focalX: 0.5,
    focalY: 0.52,
    objectPosition: '50% 52%',
    star: { x: 0.2992, y: 0.3038 },
    chimney: { x: 0.83, y: 0.512, rimWidth: 0.036 },
    cabinDoor: { x0: 0.692, y0: 0.606, x1: 0.744, y1: 0.666 },
    windows: [
      { id: 'attic', x: 0.742, y: 0.574, rx: 0.024, ry: 0.017 },
      { id: 'parlor', x: 0.78, y: 0.629, rx: 0.028, ry: 0.018 },
    ],
    treeLights: [
      { x: 0.2083, y: 0.6445, strength: 0.772 },
      { x: 0.3333, y: 0.4473, strength: 0.764 },
      { x: 0.2309, y: 0.5371, strength: 0.756 },
      { x: 0.184, y: 0.5645, strength: 0.752 },
      { x: 0.2535, y: 0.7031, strength: 0.748 },
      { x: 0.3941, y: 0.6553, strength: 0.735 },
      { x: 0.3837, y: 0.4883, strength: 0.731 },
      { x: 0.3264, y: 0.5762, strength: 0.731 },
      { x: 0.2378, y: 0.5762, strength: 0.727 },
      { x: 0.375, y: 0.7021, strength: 0.719 },
      { x: 0.4097, y: 0.5898, strength: 0.715 },
      { x: 0.3125, y: 0.3789, strength: 0.714 },
      { x: 0.3368, y: 0.6719, strength: 0.711 },
      { x: 0.276, y: 0.5264, strength: 0.707 },
      { x: 0.2865, y: 0.5977, strength: 0.703 },
      { x: 0.2066, y: 0.5107, strength: 0.699 },
    ],
  },
};

export interface StaticStageRect {
  left: number;
  top: number;
  width: number;
  height: number;
  /** True on tall portrait phones (e.g. 390x844, 375x812, 360x800) where vertical edge feather blends seamlessly */
  featheredVerticalEdges: boolean;
  /** Effective object-position string for semantics/telemetry */
  objectPosition: string;
}

export function resolveStaticVariant(vw: number, vh: number): OutdoorStaticVariant {
  const aspect = vw / Math.max(1, vh);
  return aspect < 0.85 ? 'mobile' : 'desktop';
}

/**
 * Computes an exact aspect-ratio-locked rectangle for the background master & anchored effects.
 *
 * - Never stretches the image non-uniformly.
 * - Desktop (16:9, 16:10, 4:3, 21:9 ultrawide): true aspect-locked cover anchored around
 *   subject focal point (44%, 46%) so neither the Christmas tree nor the cabin gets cropped.
 * - Mobile standard/wide portrait (aspect >= 9:16): true aspect-locked cover anchored at (50%, 52%).
 * - Mobile tall full-screen phones (390x844, 375x812, 360x800 where aspect < 9:16):
 *   locks width to 104% of viewport (trimming at most 2% empty outer margin so BOTH the
 *   tree [x=0.04] and cabin [x=0.952] remain 100% uncropped!) while softly feathering top
 *   night sky and bottom shadowed snow into pixel-matched backdrop gradients.
 */
export function computeStaticStageRect(
  vw: number,
  vh: number,
  cfg: OutdoorStaticVariantConfig
): StaticStageRect {
  const safeW = Math.max(1, vw);
  const safeH = Math.max(1, vh);
  const vpAspect = safeW / safeH;

  if (cfg.variant === 'mobile' && vpAspect < cfg.aspect - 0.008) {
    // Tall phone protection: keep 96% of master width visible -> Tree (0.04) & Cabin (0.952) 100% intact!
    const width = safeW * 1.04;
    const height = width / cfg.aspect;
    const left = (safeW - width) * cfg.focalX;
    // Place slightly lower than exact center so the top masthead gets calm extra starry sky
    const extraY = Math.max(0, safeH - height);
    const top = extraY * 0.56;
    return {
      left,
      top,
      width,
      height,
      featheredVerticalEdges: extraY > 4,
      objectPosition: cfg.objectPosition,
    };
  }

  // Standard aspect-locked cover math (exact equivalent of object-fit: cover + object-position)
  let width: number;
  let height: number;
  if (vpAspect > cfg.aspect) {
    // Wider than master (e.g. 21:9 ultrawide or wider portrait) -> match width, pan Y by focalY
    width = safeW;
    height = safeW / cfg.aspect;
  } else {
    // Taller than master (e.g. 16:10, 4:3) -> match height, pan X by focalX
    height = safeH;
    width = safeH * cfg.aspect;
  }

  const left = (safeW - width) * cfg.focalX;
  let top = (safeH - height) * cfg.focalY;

  // Ultrawide desktop protection (e.g. 2560x1080): never clip the Christmas tree top star!
  if (cfg.variant === 'desktop' && height > safeH) {
    const starTopClearanceY = Math.max(0, cfg.star.y - 0.042);
    const minTopForStar = Math.min(0, 20 - starTopClearanceY * height);
    if (top < minTopForStar) {
      top = Math.max(safeH - height, minTopForStar);
    }
  }

  return {
    left,
    top,
    width,
    height,
    featheredVerticalEdges: false,
    objectPosition: cfg.objectPosition,
  };
}
