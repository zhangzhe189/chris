import type { AppearanceConfig, AppearanceId, SceneConfig } from '../types';

const APPEARANCE_STORAGE_KEY = 'cw_appearance_v1';

export const APPEARANCE_LIST: AppearanceConfig[] = [
  {
    id: 'midnight-glow',
    name: '午夜星河',
    englishName: 'Midnight Glow',
    tagline: '极夜蓝星空、细腻香槟金与纤细螺旋光带',
    available: true,
    capabilities: {
      sceneType: 'starlight-tree',
      supportsBloom: true,
      supportsHandTracking: true,
      supportsStarlightSettings: true,
    },
    previewGradient:
      'radial-gradient(circle at 55% 60%, rgba(216,183,123,0.4) 0%, rgba(20,36,60,0.88) 46%, #050913 100%)',
    swatches: ['#050913', '#14243C', '#D8B77B', '#F5E8CF', '#762C40'],
    space: {
      skyZenith: '#050913',
      skyHorizon: '#14243C',
      farDustColor1: '#9fb4d4',
      farDustColor2: '#F5E8CF',
      farDustSpeed: 0.008,
      farDustOpacity: 0.55,
      nebulaPrimary: '#14243C',
      nebulaSecondary: '#1c3152',
      nebulaWarmCore: '#D8B77B',
      nebulaOpacity: 0.14,
      nebulaDriftSpeed: 0.022,
      nebulaBreathSpeed: 0.35,
      snowColor: '#eef4ff',
      bokehWarmColor: '#F5E8CF',
      snowFallMultiplier: 0.92,
      groundCoreColor: '#D8B77B',
      groundMidColor: '#14243C',
      groundEmberColor: '#F5E8CF',
      groundGlowOpacity: 0.32,
    },
    lighting: {
      ambientIntensity: 0.28,
      keyColor: '#f6d498',
      keyIntensity: 12.5,
      rimColor: '#98bce8',
      rimIntensity: 1.52,
      fillColor: '#567cb3',
      fillIntensity: 4.2,
      envWarmColor: '#e8c78d',
      envCoolColor: '#5c7fb3',
      exposure: 1.04,
      fogColor: '#071329',
      fogNear: 28,
      fogFar: 98,
      bloomThreshold: 0.66,
      bloomIntensity: 0.58,
      bloomRadius: 0.56,
      vignetteDarkness: 0.44,
      candleFlicker: false,
    },
    ui: {
      glassBg: 'rgba(8, 13, 27, 0.72)',
      glassBorder: 'rgba(216, 183, 123, 0.24)',
      dockBg: 'rgba(8, 13, 27, 0.58)',
      dockBorder: 'rgba(216, 183, 123, 0.24)',
      textPrimary: '#F5E8CF',
      textSecondary: 'rgba(245, 232, 207, 0.62)',
      accent: '#D8B77B',
      ivory: '#F5E8CF',
      velvetAccent: '#762C40',
      bloomIdleBg: 'rgba(216, 183, 123, 0.14)',
      bloomIdleBorder: 'rgba(216, 183, 123, 0.38)',
      bloomActiveBg: 'rgba(216, 183, 123, 0.26)',
      bloomActiveBorder: 'rgba(245, 232, 207, 0.62)',
    },
    motion: {
      treeRotationSpeed: 0.1,
      garlandFlowSpeed: 1.45,
      twinkleIntensity: 0.24,
      polaroidFloatAmp: 0.22,
    },
    features: {
      ornamentStyle: 'velvet',
      polaroidPaperTop: '#fbf7ee',
      polaroidPaperBottom: '#ede3cf',
      polaroidBorderTint: 'rgba(216, 183, 123, 0.42)',
      polaroidCaptionColor: '#473c32',
    },
    defaults: {
      bgColor: '#050913',
      accentColor: '#D8B77B',
      particleColor1: '#D8B77B',
      particleColor2: '#F5E8CF',
      starColor: '#F5E8CF',
      garlandColors: ['#D8B77B', '#F5E8CF', '#8eb0db'],
      boxColor1: '#762C40',
      boxColor2: '#14243C',
      ribbonColor: '#D8B77B',
      bellColor: '#D8B77B',
      boxCountDesktop: 56,
      boxCountLite: 28,
      bellCountDesktop: 112,
      bellCountLite: 54,
      particleCountDesktop: 4400,
      particleCountLite: 1600,
      boxMetalness: 0.36,
      boxRoughness: 0.42,
      bellMetalness: 0.9,
      bellRoughness: 0.16,
    },
  },
  {
    id: 'vintage-noel',
    name: '复古圣诞',
    englishName: 'Vintage Noel',
    tagline: '冬夜暖炉、写实松树、复古书房与窗外飘雪',
    available: true,
    capabilities: {
      sceneType: 'vintage-cabin',
      supportsBloom: false,
      supportsHandTracking: false,
      supportsStarlightSettings: false,
    },
    previewGradient:
      'radial-gradient(circle at 50% 58%, rgba(230,155,80,0.44) 0%, rgba(53,35,27,0.92) 50%, #160d09 100%)',
    swatches: ['#35231B', '#183D2D', '#B9975B', '#E8DCC4', '#681E2B'],
    space: {
      skyZenith: '#091B15',
      skyHorizon: '#183D2D',
      farDustColor1: '#9db3a2',
      farDustColor2: '#E8DCC4',
      farDustSpeed: 0.0055,
      farDustOpacity: 0.46,
      nebulaPrimary: '#183D2D',
      nebulaSecondary: '#234f3b',
      nebulaWarmCore: '#B9975B',
      nebulaOpacity: 0.15,
      nebulaDriftSpeed: 0.015,
      nebulaBreathSpeed: 0.48,
      snowColor: '#f3ede0',
      bokehWarmColor: '#E8DCC4',
      snowFallMultiplier: 0.78,
      groundCoreColor: '#B9975B',
      groundMidColor: '#183D2D',
      groundEmberColor: '#E8DCC4',
      groundGlowOpacity: 0.34,
    },
    lighting: {
      ambientIntensity: 0.36,
      keyColor: '#f2c785',
      keyIntensity: 12.2,
      rimColor: '#7ea68f',
      rimIntensity: 0.48,
      fillColor: '#9c5a3c',
      fillIntensity: 4.8,
      envWarmColor: '#e0b775',
      envCoolColor: '#2f5e48',
      exposure: 1.01,
      fogColor: '#091B15',
      fogNear: 19,
      fogFar: 60,
      bloomThreshold: 0.6,
      bloomIntensity: 0.46,
      bloomRadius: 0.5,
      vignetteDarkness: 0.72,
      candleFlicker: true,
    },
    ui: {
      glassBg: 'rgba(20, 16, 13, 0.58)',
      glassBorder: 'rgba(232, 220, 196, 0.14)',
      dockBg: 'rgba(20, 16, 13, 0.48)',
      dockBorder: 'rgba(232, 220, 196, 0.14)',
      textPrimary: '#F2E8D5',
      textSecondary: 'rgba(242, 232, 213, 0.82)',
      accent: '#C7A972',
      ivory: '#F4EBDC',
      velvetAccent: '#681E2B',
      bloomIdleBg: 'rgba(185, 151, 91, 0.12)',
      bloomIdleBorder: 'rgba(232, 220, 196, 0.22)',
      bloomActiveBg: 'rgba(104, 30, 43, 0.42)',
      bloomActiveBorder: 'rgba(232, 220, 196, 0.36)',
    },
    motion: {
      treeRotationSpeed: 0.075,
      garlandFlowSpeed: 1.15,
      twinkleIntensity: 0.2,
      polaroidFloatAmp: 0.18,
    },
    features: {
      ornamentStyle: 'vintage',
      polaroidPaperTop: '#f5ecdb',
      polaroidPaperBottom: '#e2d2b5',
      polaroidBorderTint: 'rgba(185, 151, 91, 0.5)',
      polaroidCaptionColor: '#4a3728',
    },
    defaults: {
      bgColor: '#120b08',
      accentColor: '#B9975B',
      particleColor1: '#B9975B',
      particleColor2: '#E8DCC4',
      starColor: '#E8DCC4',
      garlandColors: ['#B9975B', '#E8DCC4', '#9e3848'],
      // Vintage antique-gold & heritage emerald boxes wrapped in burgundy ribbons
      boxColor1: '#B9975B',
      boxColor2: '#183D2D',
      ribbonColor: '#681E2B',
      bellColor: '#B9975B',
      boxCountDesktop: 60,
      boxCountLite: 28,
      bellCountDesktop: 120,
      bellCountLite: 56,
      particleCountDesktop: 4400,
      particleCountLite: 1600,
      boxMetalness: 0.28,
      boxRoughness: 0.52,
      bellMetalness: 0.84,
      bellRoughness: 0.26,
    },
  },
];

export function getAppearance(id: AppearanceId): AppearanceConfig {
  return APPEARANCE_LIST.find((a) => a.id === id) ?? APPEARANCE_LIST[0];
}

export function loadSavedAppearanceId(): AppearanceId {
  try {
    if (typeof window !== 'undefined') {
      const fromUrl = new URLSearchParams(window.location.search).get(
        'appearance'
      ) as AppearanceId | null;
      if (fromUrl && APPEARANCE_LIST.some((a) => a.id === fromUrl && a.available)) {
        return fromUrl;
      }
    }
    const raw = localStorage.getItem(APPEARANCE_STORAGE_KEY) as AppearanceId | null;
    if (raw && APPEARANCE_LIST.some((a) => a.id === raw && a.available)) {
      return raw;
    }
  } catch {
    // Ignore private mode / storage errors
  }
  return 'midnight-glow';
}

export function saveAppearanceId(id: AppearanceId): void {
  try {
    localStorage.setItem(APPEARANCE_STORAGE_KEY, id);
  } catch {
    // Ignore storage errors
  }
}

export function createSceneConfigFromAppearance(
  appearance: AppearanceConfig,
  isLite: boolean
): SceneConfig {
  const d = appearance.defaults;
  return {
    appearanceId: appearance.id,
    bgColor: d.bgColor,
    accentColor: d.accentColor,
    particleCount: isLite ? d.particleCountLite : d.particleCountDesktop,
    particleColor1: d.particleColor1,
    particleColor2: d.particleColor2,
    boxCount: isLite ? d.boxCountLite : d.boxCountDesktop,
    bellCount: isLite ? d.bellCountLite : d.bellCountDesktop,
    boxColor1: d.boxColor1,
    boxColor2: d.boxColor2,
    ribbonColor: d.ribbonColor,
    bellColor: d.bellColor,
    garlandColors: d.garlandColors,
    snowGroundColor: appearance.space.groundMidColor,
    ringColor: appearance.space.groundCoreColor,
    starColor: d.starColor,
  };
}
