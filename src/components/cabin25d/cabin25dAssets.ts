/**
 * Relative static asset URL resolver for the Vintage Noel 2.5D layered scene (V4 HD).
 * Compatible with Vite dev/preview and GitHub Pages (`base: './'`).
 */
export function resolveCabin25DAssetUrl(filename: string): string {
  return `./scenes/vintage25d/${filename}`;
}

export interface Cabin25DAssetSet {
  baseFull: string;
  baseLite: string;
  mullionsOverlay: string;
  outdoorAurora: string;
  /** Inpainted mullion-free Classic Moonlit snowy pine vista */
  outdoorMoonlit: string;
}

export function getCabin25DAssets(variant: 'desktop' | 'mobile'): Cabin25DAssetSet {
  if (variant === 'mobile') {
    return {
      baseFull: resolveCabin25DAssetUrl('cabin_mobile_base.webp'),
      baseLite: resolveCabin25DAssetUrl('cabin_mobile_lite.webp'),
      mullionsOverlay: resolveCabin25DAssetUrl('cabin_mobile_mullions.webp'),
      outdoorAurora: resolveCabin25DAssetUrl('outdoor_aurora_vista.webp'),
      outdoorMoonlit: resolveCabin25DAssetUrl('outdoor_mobile_moonlit.webp'),
    };
  }

  return {
    baseFull: resolveCabin25DAssetUrl('cabin_desktop_base.webp'),
    baseLite: resolveCabin25DAssetUrl('cabin_desktop_lite.webp'),
    mullionsOverlay: resolveCabin25DAssetUrl('cabin_desktop_mullions.webp'),
    outdoorAurora: resolveCabin25DAssetUrl('outdoor_aurora_vista.webp'),
    outdoorMoonlit: resolveCabin25DAssetUrl('outdoor_moonlit_vista.webp'),
  };
}
