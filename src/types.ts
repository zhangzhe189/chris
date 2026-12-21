/** Independent scene state: Quiet (complete tree) vs Bloom (ordered 3D orbital galaxy) */
export type SceneState = 'QUIET' | 'BLOOM';

export type GestureType = 'IDLE' | 'FIST' | 'OPEN' | 'PINCH' | 'POINT';

export type AppearanceId = 'midnight-glow' | 'vintage-noel';

/** @deprecated Alias kept for backward compatibility during incremental upgrades */
export type ThemeId = AppearanceId;

export type AppearanceSceneType = 'starlight-tree' | 'vintage-cabin';

export interface AppearanceCapabilities {
  /** Which independent 3D scene world this Appearance mounts */
  sceneType: AppearanceSceneType;
  /** Whether Quiet <-> Bloom particle/orbital transformation is supported */
  supportsBloom: boolean;
  /** Whether camera hand-tracking controls are enabled for this Appearance */
  supportsHandTracking: boolean;
  /** Whether particle / starlight customization sliders apply */
  supportsStarlightSettings: boolean;
}

/** Vintage Cabin render engine: default Apple SHARP 3DGS (`gaussian`) or photorealistic 2.5D fallback (`?lite` / `?cabinEngine=2.5d`) */
export type CabinEngineMode = 'gaussian' | '2.5d';

/** Outdoor Midnight Glow engine: Static master + lightweight effects (`static`, default), or opt-in legacy 3DGS/2.5D/3D engines */
export type OutdoorEngineMode =
  | 'static'
  | 'v3-gaussian'
  | 'v3-2.5d'
  | 'v2-gaussian'
  | 'v2-2.5d'
  | 'v1-3d';

/** Lightweight atmospheric effect controls for the default Outdoor Static Scene */
export interface OutdoorAtmosphereState {
  /** Soft blue-green aurora flowing strictly across the sky region */
  aurora: boolean;
  /** 3-depth snowfall density [0..100] */
  snowIntensity: number;
  /** Translucent woodsmoke rising from the cabin stone chimney */
  smoke: boolean;
  /** Restrained star-topper & sparse tree-light / cabin-window warm breathing */
  treeGlow: boolean;
}

/** Vintage Cabin cinematic viewpoints (Overview + focused Tree / Fireplace / Memories views) */
export type CabinViewPreset = 'overview' | 'tree' | 'fireplace' | 'memories';

/** Outdoor winter window backdrop mode for Vintage Noel cabin */
export type CabinWindowBackdropMode = 'classic-moon' | 'aurora-night';

/** Vintage Cabin ambient state (shared cleanly across Gaussian 3DGS and 2.5D fallback) */
export interface CabinAmbienceState {
  /** Fireplace flame & ember intensity [0..100] */
  fireIntensity: number;
  /** Christmas tree fairy light brightness [0..100] */
  treeLightBrightness: number;
  /** Christmas tree light behavior: gentle asynchronous twinkle vs warm steady */
  treeLightsMode: 'twinkle' | 'steady';
  /** Outdoor window sky backdrop: classic moonlit snowy pines vs aurora winter night */
  windowBackdrop: CabinWindowBackdropMode;
  /** Window snowfall intensity [0..100] (0 pauses snowfall cleanly) */
  snowIntensity: number;
  /** Independent fireplace crackling wood ambient audio switch */
  fireAmbienceEnabled: boolean;
  /** Independent fireplace crackling wood audio volume [0..100] */
  fireAmbienceVolume: number;
  /** Subtle clamped depth parallax toggle */
  parallaxEnabled: boolean;
  /** Study desk warm lamp toggle */
  deskLampOn: boolean;
}

/** Extensible Vintage Cabin interactive target IDs (Phase 2 immersive cabin interactions) */
export type CabinInteractiveTarget =
  | 'gift-1'
  | 'gift-2'
  | 'gift-3'
  | 'gift-4'
  | 'stocking-1'
  | 'stocking-2'
  | 'stocking-3'
  | 'desk-letter'
  | 'photo-frame'
  | 'tree-star';

/** Active immersive interaction overlay mounted over the live Vintage Noel cabin */
export type CabinInteractionState =
  | null
  | { kind: 'gift'; id: 'gift-1' | 'gift-2' | 'gift-3' | 'gift-4' }
  | { kind: 'stocking'; id: 'stocking-1' | 'stocking-2' | 'stocking-3' }
  | { kind: 'letter' }
  | { kind: 'album'; initialPhotoId?: string | null }
  | { kind: 'wishes' };

/** Local persisted Christmas wish keepsake card */
export interface ChristmasWish {
  id: string;
  text: string;
  tag: string;
  sealColor: 'burgundy' | 'gold' | 'pine';
  createdAt: number;
  updatedAt: number;
}

export type OrnamentStyle = 'velvet' | 'vintage';

export interface HandData {
  /** Normalized 0..1 mirrored screen X */
  x: number;
  /** Normalized 0..1 screen Y */
  y: number;
  /** Smoothed frame delta X for inertial galaxy exploration */
  vx: number;
  /** Smoothed frame delta Y for subtle pitch exploration */
  vy: number;
  gesture: GestureType;
  isPresent: boolean;
  source: 'camera' | 'mouse';
}

export interface SnowBurstRequest {
  id: number;
  /** Normalized screen X in [0..1] */
  nx: number;
  /** Normalized screen Y in [0..1] */
  ny: number;
}

export interface AudioMetrics {
  /** 0..255 average frequency bin energy */
  averageFrequency: number;
  /** 0..1 normalized low-mid energy for beat pulse */
  bassEnergy: number;
  /** 0..1 normalized overall amplitude */
  level: number;
}

export interface AppearanceSpaceConfig {
  skyZenith: string;
  skyHorizon: string;
  farDustColor1: string;
  farDustColor2: string;
  farDustSpeed: number;
  farDustOpacity: number;
  nebulaPrimary: string;
  nebulaSecondary: string;
  nebulaWarmCore: string;
  nebulaOpacity: number;
  nebulaDriftSpeed: number;
  nebulaBreathSpeed: number;
  snowColor: string;
  bokehWarmColor: string;
  snowFallMultiplier: number;
  groundCoreColor: string;
  groundMidColor: string;
  groundEmberColor: string;
  groundGlowOpacity: number;
}

export interface AppearanceLightingConfig {
  ambientIntensity: number;
  keyColor: string;
  keyIntensity: number;
  rimColor: string;
  rimIntensity: number;
  fillColor: string;
  fillIntensity: number;
  envWarmColor: string;
  envCoolColor: string;
  exposure: number;
  fogColor: string;
  fogNear: number;
  fogFar: number;
  bloomThreshold: number;
  bloomIntensity: number;
  bloomRadius: number;
  vignetteDarkness: number;
  candleFlicker: boolean;
}

export interface AppearanceUIConfig {
  glassBg: string;
  glassBorder: string;
  dockBg: string;
  dockBorder: string;
  textPrimary: string;
  textSecondary: string;
  accent: string;
  ivory: string;
  velvetAccent: string;
  bloomIdleBg: string;
  bloomIdleBorder: string;
  bloomActiveBg: string;
  bloomActiveBorder: string;
}

export interface AppearanceMotionConfig {
  treeRotationSpeed: number;
  garlandFlowSpeed: number;
  twinkleIntensity: number;
  polaroidFloatAmp: number;
}

export interface AppearanceFeaturesConfig {
  ornamentStyle: OrnamentStyle;
  polaroidPaperTop: string;
  polaroidPaperBottom: string;
  polaroidBorderTint: string;
  polaroidCaptionColor: string;
}

export interface AppearanceConfig {
  id: AppearanceId;
  name: string;
  englishName: string;
  tagline: string;
  available: boolean;
  capabilities: AppearanceCapabilities;
  previewGradient: string;
  swatches: [string, string, string, string, string];
  space: AppearanceSpaceConfig;
  lighting: AppearanceLightingConfig;
  ui: AppearanceUIConfig;
  motion: AppearanceMotionConfig;
  features: AppearanceFeaturesConfig;
  defaults: {
    bgColor: string;
    accentColor: string;
    particleColor1: string;
    particleColor2: string;
    starColor: string;
    garlandColors: [string, string, string];
    boxColor1: string;
    boxColor2: string;
    ribbonColor: string;
    bellColor: string;
    boxCountDesktop: number;
    boxCountLite: number;
    bellCountDesktop: number;
    bellCountLite: number;
    particleCountDesktop: number;
    particleCountLite: number;
    boxMetalness: number;
    boxRoughness: number;
    bellMetalness: number;
    bellRoughness: number;
  };
}

export interface SceneConfig {
  appearanceId: AppearanceId;
  bgColor: string;
  accentColor: string;
  particleCount: number;
  particleColor1: string;
  particleColor2: string;
  boxCount: number;
  bellCount: number;
  boxColor1: string;
  boxColor2: string;
  ribbonColor: string;
  bellColor: string;
  garlandColors: [string, string, string];
  snowGroundColor: string;
  ringColor: string;
  starColor: string;
}

export interface GalleryPhoto {
  id: string;
  url: string;
  caption: string;
  isDefault: boolean;
}
