import type { CabinViewPreset } from '../../types';
import type { Cabin25DArtRevision } from './cabin25dAssets';
import type { Cabin25DVariantLayout, CabinStoryContent } from './types';

/**
 * Pixel-calibrated 2.5D scene layouts verified directly against 5%/10% calibration grids
 * (`calib_desktop_grid.png` @ 1376x768 and `calib_mobile_grid.png` @ 768x1376).
 *
 * Every visual layer (Layer 01 Outdoor Window, Layer 02 Interior Base & Mullions,
 * Layer 03 Tree Mask, Layer 04 Lighting, Layer 05 Foreground Bokeh, Layer 06 Hotspots)
 * lives inside this single locked aspect coordinate frame — guaranteeing zero drift
 * across screen ratios, zoom focus transitions, and subtle parallax shifts.
 */
export const CABIN_25D_LAYOUTS: Record<'desktop' | 'mobile', Cabin25DVariantLayout> = {
  desktop: {
    variant: 'desktop',
    width: 2408,
    height: 1344,
    windowCrop: { x0: 0.78, y0: 0.0, x1: 1.0, y1: 0.58 },
    // Strictly inside V4 right window timber header, curtain curve, sloping sill & right jamb
    windowApertureClipPath: 'polygon(27% 7%, 56% 0%, 94% 0%, 94% 95%, 15% 90%, 15% 58%, 22% 28%)',
    treeMaskPolygon: [
      [0.533, 0.118],
      [0.576, 0.195],
      [0.620, 0.340],
      [0.668, 0.540],
      [0.664, 0.678],
      [0.592, 0.720],
      [0.478, 0.712],
      [0.402, 0.660],
      [0.402, 0.565],
      [0.448, 0.355],
      [0.490, 0.195],
    ],
    fireboxPolygon: [
      [0.270, 0.517],
      [0.296, 0.525],
      [0.314, 0.548],
      [0.322, 0.580],
      [0.322, 0.720],
      [0.270, 0.730],
      [0.275, 0.675],
      [0.265, 0.648],
      [0.246, 0.639],
      [0.222, 0.640],
      [0.220, 0.570],
      [0.238, 0.532],
    ],
    focusPresets: {
      overview: { id: 'overview', scale: 1.0, focalX: 0.5, focalY: 0.5 },
      tree: { id: 'tree', scale: 1.38, focalX: 0.53, focalY: 0.44 },
      fireplace: { id: 'fireplace', scale: 1.52, focalX: 0.24, focalY: 0.58 },
      memories: { id: 'memories', scale: 1.56, focalX: 0.87, focalY: 0.44 },
    },
    hotspots: [
      {
        id: 'fireplace',
        en: 'Hearth',
        zh: '暖炉壁火',
        hint: '木柴炉火轻燃 · 暖光微曳',
        rect: { x: 0.218, y: 0.515, w: 0.110, h: 0.228 },
        anchor: { x: 0.274, y: 0.622 },
        focusPreset: 'fireplace',
      },
      {
        id: 'stockings',
        en: 'Stockings',
        zh: '圣诞袜',
        hint: '壁炉祝福签（Phase 3 互动预留）',
        rect: { x: 0.256, y: 0.368, w: 0.114, h: 0.158 },
        anchor: { x: 0.312, y: 0.445 },
        focusPreset: 'fireplace',
      },
      {
        id: 'tree',
        en: 'Spruce Tree',
        zh: '圣诞树',
        hint: '自然云杉与暖白星灯',
        rect: { x: 0.402, y: 0.060, w: 0.272, h: 0.610 },
        anchor: { x: 0.534, y: 0.370 },
        focusPreset: 'tree',
      },
      {
        id: 'gifts',
        en: 'Vintage Gifts',
        zh: '树下礼盒',
        hint: '手包礼盒与复古泰迪熊（Phase 3 预留）',
        rect: { x: 0.350, y: 0.660, w: 0.326, h: 0.205 },
        anchor: { x: 0.510, y: 0.775 },
        focusPreset: 'tree',
      },
      {
        id: 'window',
        en: 'Winter Window',
        zh: '冬夜雪窗',
        hint: '轻触切换经典月夜 / 极光冬夜',
        rect: { x: 0.822, y: 0.020, w: 0.166, h: 0.505 },
        anchor: { x: 0.915, y: 0.265 },
        focusPreset: 'memories',
      },
      {
        id: 'letter',
        en: 'Desk Letter',
        zh: '书桌信纸',
        hint: '私人圣诞寄语（Phase 3 展信预留）',
        rect: { x: 0.824, y: 0.574, w: 0.095, h: 0.044 },
        anchor: { x: 0.876, y: 0.594 },
        focusPreset: 'memories',
      },
      {
        id: 'photoFrame',
        en: 'Memory Frame',
        zh: '复古相框',
        hint: '查看冬日珍藏相册',
        rect: { x: 0.840, y: 0.516, w: 0.044, h: 0.064 },
        anchor: { x: 0.861, y: 0.538 },
        focusPreset: 'memories',
      },
    ],
  },
  mobile: {
    variant: 'mobile',
    width: 768,
    height: 1376,
    windowCrop: { x0: 0.8, y0: 0.16, x1: 1.0, y1: 0.6 },
    windowApertureClipPath: 'polygon(34% 20%, 98% 8%, 98% 91%, 17% 91%, 17% 62%, 26% 36%)',
    treeMaskPolygon: [
      [0.535, 0.248],
      [0.625, 0.345],
      [0.715, 0.465],
      [0.775, 0.585],
      [0.715, 0.655],
      [0.335, 0.655],
      [0.305, 0.575],
      [0.385, 0.445],
      [0.465, 0.340],
    ],
    fireboxPolygon: [
      [0.065, 0.655],
      [0.065, 0.545],
      [0.115, 0.518],
      [0.185, 0.525],
      [0.215, 0.565],
      [0.215, 0.650],
    ],
    focusPresets: {
      overview: { id: 'overview', scale: 1.0, focalX: 0.5, focalY: 0.5 },
      tree: { id: 'tree', scale: 1.36, focalX: 0.52, focalY: 0.49 },
      fireplace: { id: 'fireplace', scale: 1.68, focalX: 0.18, focalY: 0.53 },
      memories: { id: 'memories', scale: 1.72, focalX: 0.86, focalY: 0.49 },
    },
    hotspots: [
      {
        id: 'fireplace',
        en: 'Hearth',
        zh: '暖炉壁火',
        hint: '炉火轻曳 · 切换暖光氛围',
        rect: { x: 0.045, y: 0.515, w: 0.185, h: 0.145 },
        anchor: { x: 0.132, y: 0.588 },
        focusPreset: 'fireplace',
      },
      {
        id: 'stockings',
        en: 'Stockings',
        zh: '圣诞袜',
        hint: '壁炉祝福签（Phase 3 互动预留）',
        rect: { x: 0.132, y: 0.442, w: 0.175, h: 0.102 },
        anchor: { x: 0.218, y: 0.492 },
        focusPreset: 'fireplace',
      },
      {
        id: 'tree',
        en: 'Spruce Tree',
        zh: '圣诞树',
        hint: '挪威云杉与暖白星灯',
        rect: { x: 0.315, y: 0.252, w: 0.445, h: 0.382 },
        anchor: { x: 0.538, y: 0.445 },
        focusPreset: 'tree',
      },
      {
        id: 'gifts',
        en: 'Vintage Gifts',
        zh: '树下礼盒',
        hint: '复古手包圣诞礼盒（Phase 3 开箱预留）',
        rect: { x: 0.238, y: 0.618, w: 0.398, h: 0.105 },
        anchor: { x: 0.455, y: 0.678 },
        focusPreset: 'tree',
      },
      {
        id: 'window',
        en: 'Winter Window',
        zh: '极光雪窗',
        hint: '冬夜星空与极光雪林',
        rect: { x: 0.835, y: 0.205, w: 0.16, h: 0.345 },
        anchor: { x: 0.922, y: 0.372 },
        focusPreset: 'memories',
      },
      {
        id: 'letter',
        en: 'Wax Letter',
        zh: '火漆信件',
        hint: '书桌私人圣诞寄语（Phase 3 展信预留）',
        rect: { x: 0.815, y: 0.592, w: 0.16, h: 0.044 },
        anchor: { x: 0.905, y: 0.620 },
        focusPreset: 'memories',
      },
      {
        id: 'photoFrame',
        en: 'Memory Frame',
        zh: '复古相框',
        hint: '查看冬日珍藏相册',
        rect: { x: 0.858, y: 0.554, w: 0.064, h: 0.048 },
        anchor: { x: 0.892, y: 0.558 },
        focusPreset: 'memories',
      },
    ],
  },
};

export const CABIN_25D_V4_MOBILE_LAYOUT: Cabin25DVariantLayout = {
  variant: 'mobile',
  width: 1152,
  height: 2048,
  windowCrop: { x0: 0.73, y0: 0.09, x1: 1.0, y1: 0.48 },
  // Strictly inside V4 mobile arched wooden window frame, emerald curtains & snow sill
  windowApertureClipPath: 'polygon(15% 13%, 42% 6%, 72% 4%, 81% 8%, 95% 92%, 13% 92%)',
  treeMaskPolygon: [
    [0.556, 0.218],
    [0.618, 0.296],
    [0.666, 0.392],
    [0.722, 0.495],
    [0.692, 0.585],
    [0.584, 0.596],
    [0.446, 0.593],
    [0.356, 0.564],
    [0.366, 0.482],
    [0.432, 0.375],
    [0.496, 0.286],
  ],
  fireboxPolygon: [
    [0.0, 0.456],
    [0.068, 0.453],
    [0.096, 0.464],
    [0.132, 0.464],
    [0.168, 0.457],
    [0.214, 0.467],
    [0.236, 0.486],
    [0.238, 0.586],
    [0.172, 0.592],
    [0.126, 0.578],
    [0.064, 0.572],
    [0.0, 0.571],
  ],
  focusPresets: {
    overview: { id: 'overview', scale: 1.0, focalX: 0.5, focalY: 0.5 },
    tree: { id: 'tree', scale: 1.46, focalX: 0.54, focalY: 0.44 },
    fireplace: { id: 'fireplace', scale: 1.72, focalX: 0.14, focalY: 0.47 },
    memories: { id: 'memories', scale: 1.66, focalX: 0.86, focalY: 0.36 },
  },
  hotspots: [
    {
      id: 'fireplace',
      en: 'Hearth',
      zh: '暖炉壁火',
      hint: '木柴炉火轻燃 · 暖光微曳',
      rect: { x: 0.005, y: 0.448, w: 0.242, h: 0.148 },
      anchor: { x: 0.118, y: 0.522 },
      focusPreset: 'fireplace',
    },
    {
      id: 'stockings',
      en: 'Stockings',
      zh: '圣诞袜',
      hint: '壁炉祝福签（Phase 3 互动预留）',
      rect: { x: 0.055, y: 0.33, w: 0.275, h: 0.135 },
      anchor: { x: 0.192, y: 0.396 },
      focusPreset: 'fireplace',
    },
    {
      id: 'tree',
      en: 'Spruce Tree',
      zh: '圣诞树',
      hint: '自然云杉与暖白星灯',
      rect: { x: 0.355, y: 0.215, w: 0.37, h: 0.382 },
      anchor: { x: 0.542, y: 0.41 },
      focusPreset: 'tree',
    },
    {
      id: 'gifts',
      en: 'Vintage Gifts',
      zh: '树下礼盒',
      hint: '手包礼盒与复古泰迪熊（Phase 3 预留）',
      rect: { x: 0.382, y: 0.576, w: 0.332, h: 0.112 },
      anchor: { x: 0.555, y: 0.635 },
      focusPreset: 'tree',
    },
    {
      id: 'window',
      en: 'Winter Window',
      zh: '冬夜雪窗',
      hint: '轻触切换经典月夜 / 极光冬夜',
      rect: { x: 0.765, y: 0.112, w: 0.218, h: 0.338 },
      anchor: { x: 0.875, y: 0.245 },
      focusPreset: 'memories',
    },
    {
      id: 'photoFrame',
      en: 'Memory Frame',
      zh: '墙上画框',
      hint: '查看冬日珍藏相册',
      rect: { x: 0.378, y: 0.162, w: 0.112, h: 0.095 },
      anchor: { x: 0.432, y: 0.208 },
      focusPreset: 'tree',
    },
    {
      id: 'letter',
      en: 'Desk Letter',
      zh: '书桌信纸',
      hint: '私人圣诞寄语（Phase 3 展信预留）',
      rect: { x: 0.81, y: 0.492, w: 0.175, h: 0.036 },
      anchor: { x: 0.895, y: 0.506 },
      focusPreset: 'memories',
    },
  ],
};

export function getCabin25DLayout(
  variant: 'desktop' | 'mobile',
  revision: Cabin25DArtRevision = 'v4'
): Cabin25DVariantLayout {
  if (variant === 'mobile' && revision === 'v4') {
    return CABIN_25D_V4_MOBILE_LAYOUT;
  }
  return CABIN_25D_LAYOUTS[variant];
}

export const DEFAULT_CABIN_STORY_CONTENT: CabinStoryContent = {
  letter: {
    salutation: 'Dearest Friend,',
    body: '愿壁炉的暖光与冬夜的星雪，伴你度过一个温柔、宁静而充满小确幸的圣诞夜。',
    signature: 'With warmth, Christmas Wonderland',
    dateLabel: 'DEC 25 · VINTAGE NOEL',
  },
  stockingNotes: [
    '愿这个冬天，所有温柔与惊喜都不期而遇。',
    '壁炉暖橙映雪夜，岁岁年年常相伴。',
    '把这一刻的星光与热可可，存进冬日记忆里。',
  ],
  giftMessages: [
    { id: 'gift-1', title: '冬夜来信', message: '愿你眼里有星辰，心中有暖火。' },
    { id: 'gift-2', title: '圣诞小确幸', message: '今天也值得一杯热可可和一首喜欢的歌。' },
  ],
};

export interface StageGeometry {
  /** Base locked-aspect cover box pixel width & height BEFORE focus zoom */
  stageW: number;
  stageH: number;
  /** Final CSS translate3d(tx, ty, 0) scale(scale) keeping stage strictly covering viewport */
  tx: number;
  ty: number;
  scale: number;
  /** Safe max pixel parallax amplitude guaranteed never to expose black canvas edge */
  maxParallaxX: number;
  maxParallaxY: number;
}

/**
 * Computes exact locked-aspect `cover` stage geometry + strictly clamped pan/zoom transform.
 * Guarantees ZERO exposed black borders on any screen ratio (21:9, 16:9, 4:3, 9:16, 9:19.5)
 * while keeping all 7 layers & normalized hotspots mathematically pixel-locked!
 */
export function computeStageGeometry(
  viewportW: number,
  viewportH: number,
  layout: Cabin25DVariantLayout,
  viewPreset: CabinViewPreset,
  allowParallax: boolean
): StageGeometry {
  const safeVW = Math.max(1, viewportW);
  const safeVH = Math.max(1, viewportH);
  const artAspect = layout.width / layout.height;
  const vpAspect = safeVW / safeVH;

  // Overscan provides guaranteed breathing room for subtle 2.5D parallax without revealing edges
  const overscan = allowParallax ? 1.035 : 1.0;

  let baseW: number;
  let baseH: number;
  if (vpAspect >= artAspect) {
    baseW = safeVW * overscan;
    baseH = baseW / artAspect;
  } else {
    baseH = safeVH * overscan;
    baseW = baseH * artAspect;
  }
  // Snap stage box to even integer CSS pixels so centered half-offsets never trigger subpixel image blur!
  baseW = Math.ceil(baseW / 2) * 2;
  baseH = Math.ceil(baseH / 2) * 2;

  const preset = layout.focusPresets[viewPreset] ?? layout.focusPresets.overview;
  // When a portrait mobile viewport renders a landscape 16:9 stage (e.g. V4 awaiting dedicated 9:16 art),
  // cover height already provides generous horizontal pan range, so keep focus zoom gentle & uncropped!
  const portraitOnLandscape = vpAspect < 0.88 && artAspect > 1.25;
  const effectiveScale = portraitOnLandscape
    ? viewPreset === 'overview'
      ? 1.0
      : Math.min(1.16, 1.0 + (preset.scale - 1.0) * 0.28)
    : preset.scale;
  const scale = Math.max(1, effectiveScale);

  // Desired offset bringing (focalX, focalY) to viewport center
  const focalX = portraitOnLandscape && viewPreset === 'overview' ? 0.50 : preset.focalX;
  const focalY = portraitOnLandscape && viewPreset === 'overview' ? 0.50 : preset.focalY;
  const desiredTx = (0.5 - focalX) * baseW * scale;
  const desiredTy = (0.5 - focalY) * baseH * scale;

  // Hard clamp so scaled stage ALWAYS covers 100% of viewport with small parallax reserve
  const reserveX = allowParallax ? Math.min(18, safeVW * 0.014) : 0;
  const reserveY = allowParallax ? Math.min(12, safeVH * 0.012) : 0;
  const maxTx = Math.max(0, (baseW * scale - safeVW) * 0.5 - reserveX);
  const maxTy = Math.max(0, (baseH * scale - safeVH) * 0.5 - reserveY);

  const tx = Math.max(-maxTx, Math.min(maxTx, desiredTx));
  const ty = Math.max(-maxTy, Math.min(maxTy, desiredTy));

  const actualMarginX = Math.max(0, (baseW * scale - safeVW) * 0.5 - Math.abs(tx));
  const actualMarginY = Math.max(0, (baseH * scale - safeVH) * 0.5 - Math.abs(ty));

  return {
    stageW: baseW,
    stageH: baseH,
    tx,
    ty,
    scale,
    maxParallaxX: Math.min(14, actualMarginX * 0.78),
    maxParallaxY: Math.min(9, actualMarginY * 0.78),
  };
}
