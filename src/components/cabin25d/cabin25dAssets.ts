import { V4_HAS_DEDICATED_MOBILE_ART } from './v4SceneFeatures';

/**
 * Relative static asset URL resolver for the Vintage Noel 2.5D layered scene.
 * Compatible with Vite dev/preview and GitHub Pages (`base: './'`).
 * Default is approved V4 Natural Lived-In edition; preserves instant rollback to v1, v2 & v3 via `?cabinArt=v1|v2|v3`!
 */
export type Cabin25DArtRevision = 'v4' | 'v3' | 'v2' | 'v1';

export function resolveCabin25DAssetUrl(filename: string, revision: Cabin25DArtRevision = 'v4'): string {
  if (revision === 'v1') return `./scenes/vintage25d/v1/${filename}`;
  if (revision === 'v2') return `./scenes/vintage25d/v2/${filename}`;
  if (revision === 'v3') return `./scenes/vintage25d/v3/${filename}`;
  return `./scenes/vintage25d/${filename}`;
}

export interface Cabin25DAssetSet {
  baseFull: string;
  baseLite: string;
  mullionsOverlay: string;
  outdoorAurora: string;
  /** Inpainted mullion-free Classic Moonlit snowy pine vista (available in V4; falls back cleanly on V1–V3) */
  outdoorMoonlit: string | null;
  /** Foreground bokeh pine corner (used on V1–V3; omitted on V4 to keep the lived-in corner uncluttered) */
  foregroundBokeh: string | null;
  /** Whether the selected revision has a dedicated 9:16 portrait master asset */
  hasDedicatedMobileArt: boolean;
}

export function getCabin25DAssets(
  variant: 'desktop' | 'mobile',
  revision: Cabin25DArtRevision = 'v4'
): Cabin25DAssetSet {
  const hasDedicatedMobileArt = revision === 'v4' ? V4_HAS_DEDICATED_MOBILE_ART : true;
  const effectiveVariant = variant === 'mobile' && hasDedicatedMobileArt ? 'mobile' : 'desktop';

  const outdoorMoonlit =
    revision === 'v4'
      ? resolveCabin25DAssetUrl(
          effectiveVariant === 'mobile'
            ? 'outdoor_mobile_moonlit.webp'
            : 'outdoor_moonlit_vista.webp',
          revision
        )
      : null;
  const foregroundBokeh =
    revision === 'v4' ? null : resolveCabin25DAssetUrl('fg_bokeh_pine.webp', revision);

  if (effectiveVariant === 'mobile') {
    return {
      baseFull: resolveCabin25DAssetUrl('cabin_mobile_base.webp', revision),
      baseLite: resolveCabin25DAssetUrl('cabin_mobile_lite.webp', revision),
      mullionsOverlay: resolveCabin25DAssetUrl('cabin_mobile_mullions.webp', revision),
      outdoorAurora: resolveCabin25DAssetUrl('outdoor_aurora_vista.webp', revision),
      outdoorMoonlit,
      foregroundBokeh,
      hasDedicatedMobileArt,
    };
  }

  return {
    baseFull: resolveCabin25DAssetUrl('cabin_desktop_base.webp', revision),
    baseLite: resolveCabin25DAssetUrl('cabin_desktop_lite.webp', revision),
    mullionsOverlay: resolveCabin25DAssetUrl('cabin_desktop_mullions.webp', revision),
    outdoorAurora: resolveCabin25DAssetUrl('outdoor_aurora_vista.webp', revision),
    outdoorMoonlit,
    foregroundBokeh,
    hasDedicatedMobileArt,
  };
}
