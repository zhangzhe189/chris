import type { CabinViewPreset } from '../../types';

/** Interactive room object identifiers for the 2.5D Vintage Noel Cabin (Phase 0–3). */
export type Cabin25DHotspotId =
  | 'fireplace'
  | 'tree'
  | 'stockings'
  | 'gifts'
  | 'window'
  | 'letter'
  | 'photoFrame';

/** Outdoor window sky/backdrop preset (Layer 01, extensible in Phase 2–3). */
export type Cabin25DWindowBackdropMode = 'aurora-night' | 'classic-moon';

/** Normalized [0..1] rectangle relative to the locked scene artwork coordinate space. */
export interface NormalizedRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Normalized [0..1] 2D coordinate point. */
export type NormalizedPoint = readonly [number, number];

export interface Cabin25DHotspotDef {
  id: Cabin25DHotspotId;
  en: string;
  zh: string;
  /** Short poetic hint shown subtly on hover / hotspot reveal */
  hint: string;
  /** Bounding hit zone in [0..1] normalized stage coordinates */
  rect: NormalizedRect;
  /** Exact visual pin anchor inside the object in [0..1] normalized coordinates */
  anchor: { x: number; y: number };
  /** Which focus view best frames this object */
  focusPreset: CabinViewPreset;
}

export interface Cabin25DFocusPresetSpec {
  id: CabinViewPreset;
  /** Target zoom scale relative to the base cover stage (>= 1.0) */
  scale: number;
  /** Desired focal point in [0..1] normalized artwork coordinates */
  focalX: number;
  focalY: number;
}

export interface Cabin25DVariantLayout {
  variant: 'desktop' | 'mobile';
  /** Native artwork pixel dimensions (locks aspect ratio across every layer & hotspot) */
  width: number;
  height: number;
  /** Exact normalized crop rectangle matching `cabin_*_mullions.webp` */
  windowCrop: { x0: number; y0: number; x1: number; y1: number };
  /** Exact CSS polygon clip-path inside `windowCrop` constraining Layer 01 strictly inside the window opening */
  windowApertureClipPath: string;
  /** Normalized polygon outlining the Christmas tree foliage (pre-wired for Phase 2 twinkling lights) */
  treeMaskPolygon: NormalizedPoint[];
  /** Normalized polygon outlining the stone firebox interior (pre-wired for Phase 2 live fire/embers) */
  fireboxPolygon: NormalizedPoint[];
  /** Smooth clamped pan/zoom presets for Explore mode */
  focusPresets: Record<CabinViewPreset, Cabin25DFocusPresetSpec>;
  /** All 7 interactive object hotspots aligned to the artwork */
  hotspots: Cabin25DHotspotDef[];
}

/**
 * Unified personal storytelling content schema (pre-wired for Phase 3 interactive modals:
 * custom letter, stocking wishes, gift surprise cards & album photo integration).
 */
export interface CabinStoryContent {
  letter: {
    salutation: string;
    body: string;
    signature: string;
    dateLabel: string;
  };
  stockingNotes: string[];
  giftMessages: {
    id: string;
    title: string;
    message: string;
    photoId?: string;
  }[];
}
