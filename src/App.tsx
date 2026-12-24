import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import {
  createSceneConfigFromAppearance,
  getAppearance,
  loadSavedAppearanceId,
  saveAppearanceId,
} from './config/appearances';
import {
  BUILTIN_SOUNDTRACKS,
  getDefaultTrackIdForAppearance,
  getSoundtrackById,
  loadSavedSoundtrackId,
  resolveSoundtrackUrl,
  saveSoundtrackId,
  type BuiltinTrackId,
} from './config/soundtracks';
import { DEFAULT_POSTCARDS } from './utils/defaultPostcards';
import {
  compressImageBlob,
  deleteStoredPhoto,
  formatCaptionFromFilename,
  getRemovedDefaultIds,
  isAcceptedImageFile,
  loadStoredPhotos,
  persistRemovedDefaultIds,
  saveStoredPhoto,
} from './utils/photoStorage';
import { useAudioEngine } from './hooks/useAudioEngine';
import { setCozyInteractionSoundEnabled } from './utils/cozyInteractionAudio';
import { OutdoorStaticScene } from './components/scene/outdoorStatic/OutdoorStaticScene';
import { HudOverlay } from './components/HudOverlay';
import { HandTracker } from './components/HandTracker';
import {
  GestureGuideModal,
  loadGestureGuideDismissed,
  type GestureGuideMode,
} from './components/GestureGuideModal';
import { CabinInteractionLayer } from './components/cabin25d/interactions/CabinInteractionLayer';
import { AtticFloorEnvelope } from './components/cabin25d/interactions/AtticFloorEnvelope';
import { AtticSecretLetterModal } from './components/cabin25d/interactions/AtticSecretLetterModal';
import { CabinGestureOverlay } from './components/cabin25d/CabinGestureOverlay';
import type { CabinLivingTargetId } from './components/cabin25d/cabinLivingFeedback';
import {
  ATTIC_RITUAL_SEQUENCE,
  loadAtticUnlocked,
  persistAtticUnlocked,
  playSecretRitualStepCue,
} from './utils/atticSecretVault';
import {
  INITIAL_CABIN_LOAD_STATE,
  preloadVintagePostcard,
  VintageCabinPostcardLoader,
  type CabinLoadState,
} from './components/cabin25d/VintageCabinPostcardLoader';
import {
  detectAtticEngineMode,
  preloadAtticPostcard,
  type AtticEngineMode,
} from './components/attic/atticAssets';
import {
  AtticTransitionCurtain,
  INITIAL_ATTIC_LOAD_STATE,
} from './components/attic/AtticTransitionCurtain';
import { AtticHudOverlay } from './components/attic/AtticHudOverlay';
import { AtticInteractionLayer } from './components/attic/interactions/AtticInteractionLayer';
import {
  SceneTransitionVeil,
  type SceneTransitionDirection,
  type SceneTransitionState,
} from './components/SceneTransitionVeil';
import type {
  AtticCoreTargetId,
  AtticGiftId,
  AtticInteractionState,
  AtticViewPreset,
} from './components/attic/atticInteractiveData';
import {
  createEmptyCabinGestureFrame,
  type CabinGestureFrame,
} from './components/cabin25d/cabinGestureTypes';
import type { GiftId } from './components/cabin25d/cabinInteractiveData';
import { createWishRecord, loadStoredWishes, persistWishes } from './utils/wishStorage';
import type {
  AppearanceId,
  CabinAmbienceState,
  CabinEngineMode,
  CabinInteractionState,
  CabinInteractiveTarget,
  CabinViewPreset,
  ChristmasWish,
  GalleryPhoto,
  GestureType,
  HandData,
  OutdoorAtmosphereState,
  OutdoorEngineMode,
  SceneConfig,
  SceneState,
  SnowBurstRequest,
} from './types';

const VintageCabin25DScene = lazy(() =>
  import('./components/cabin25d/VintageCabin25DScene').then((m) => ({
    default: m.VintageCabin25DScene,
  }))
);

const VintageCabinGaussianScene = lazy(() =>
  import('./components/cabin25d/VintageCabinGaussianScene').then((m) => ({
    default: m.VintageCabinGaussianScene,
  }))
);

const HiddenAtticGaussianScene = lazy(() =>
  import('./components/attic/HiddenAtticGaussianScene').then((m) => ({
    default: m.HiddenAtticGaussianScene,
  }))
);

const HiddenAttic25DScene = lazy(() =>
  import('./components/attic/HiddenAttic25DScene').then((m) => ({
    default: m.HiddenAttic25DScene,
  }))
);

const OutdoorV2GaussianScene = lazy(() =>
  import('./components/scene/outdoorV2/OutdoorV2GaussianScene').then((m) => ({
    default: m.OutdoorV2GaussianScene,
  }))
);

const OutdoorV225DScene = lazy(() =>
  import('./components/scene/outdoorV2/OutdoorV225DScene').then((m) => ({
    default: m.OutdoorV225DScene,
  }))
);

const ChristmasScene = lazy(() =>
  import('./components/scene/ChristmasScene').then((m) => ({
    default: m.ChristmasScene,
  }))
);

function detectLiteMode(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  if (!params.has('lite')) return false;
  const raw = (params.get('lite') ?? '').trim().toLowerCase();
  return raw !== '0' && raw !== 'false' && raw !== 'off';
}

function detectOutdoorEngineMode(): OutdoorEngineMode {
  if (typeof window === 'undefined') return 'static';
  const params = new URLSearchParams(window.location.search);
  const engine = params.get('outdoorEngine')?.toLowerCase();
  if (engine === 'v1' || engine === 'v1-3d' || engine === '3d') {
    return 'v1-3d';
  }
  if (engine === 'v2-2.5d' || engine === 'v2-legacy-2.5d') {
    return 'v2-2.5d';
  }
  if (engine === 'v2-gaussian' || engine === 'v2' || engine === 'v2-legacy') {
    return 'v2-gaussian';
  }
  if (engine === 'v3-2.5d' || engine === '2.5d' || engine === 'v5.0-2.5d' || engine === 'v3-legacy-2.5d') {
    return 'v3-2.5d';
  }
  if (engine === 'v3-gaussian' || engine === 'v3' || engine === 'gaussian' || engine === 'v5.0-gaussian' || engine === 'v3-legacy') {
    return 'v3-gaussian';
  }
  // Default: Complete static outdoor snow-night master + lightweight 2D atmospheric effects
  return 'static';
}

function detectCabinEngineMode(): CabinEngineMode {
  if (typeof window === 'undefined') return 'gaussian';
  const params = new URLSearchParams(window.location.search);
  const engine = params.get('cabinEngine');
  if (engine === '2.5d') {
    return '2.5d';
  }
  if (engine === 'gaussian') {
    return 'gaussian';
  }
  // Default: Apple SHARP 3DGS on both desktop (landscape) & mobile (portrait); fall back to 2.5D on ?lite
  if (detectLiteMode()) {
    return '2.5d';
  }
  return 'gaussian';
}

const OUTDOOR_ATMOSPHERE_STORAGE_KEY = 'christmas-wonderland:outdoor-atmosphere:v2';

const DEFAULT_OUTDOOR_ATMOSPHERE: OutdoorAtmosphereState = {
  aurora: true,
  snowIntensity: 100,
  smoke: true,
  treeGlow: true,
};

function loadInitialOutdoorAtmosphere(): OutdoorAtmosphereState {
  const base: OutdoorAtmosphereState = { ...DEFAULT_OUTDOOR_ATMOSPHERE };
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(OUTDOOR_ATMOSPHERE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<OutdoorAtmosphereState>;
        if (typeof parsed.aurora === 'boolean') base.aurora = parsed.aurora;
        if (typeof parsed.smoke === 'boolean') base.smoke = parsed.smoke;
        if (typeof parsed.treeGlow === 'boolean') base.treeGlow = parsed.treeGlow;
        if (typeof parsed.snowIntensity === 'number' && Number.isFinite(parsed.snowIntensity)) {
          base.snowIntensity = Math.max(0, Math.min(100, parsed.snowIntensity));
        }
      }
    } catch {
      // Ignore unavailable storage
    }
  }
  return base;
}

function detectInitialAtticSpace(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  const space = params.get('space')?.trim().toLowerCase();
  if (space === 'attic' || space === 'secret-attic') return true;
  const attic = params.get('attic')?.trim().toLowerCase();
  return attic === '1' || attic === 'true';
}

function detectInitialCabinView(): CabinViewPreset {
  if (typeof window === 'undefined') return 'overview';
  const param = new URLSearchParams(window.location.search).get('cabinView');
  if (param === 'overview' || param === 'tree' || param === 'fireplace' || param === 'memories') {
    return param;
  }
  return 'overview';
}

const CABIN_AMBIENCE_STORAGE_KEY = 'christmas-wonderland:cabin-ambience:v3';

const DEFAULT_CABIN_AMBIENCE: CabinAmbienceState = {
  fireIntensity: 55,
  treeLightBrightness: 100,
  treeLightsMode: 'twinkle',
  windowBackdrop: 'classic-moon',
  snowIntensity: 100,
  fireAmbienceEnabled: true,
  fireAmbienceVolume: 100,
  parallaxEnabled: true,
  deskLampOn: true,
};

function loadInitialCabinAmbience(): CabinAmbienceState {
  let base: CabinAmbienceState = { ...DEFAULT_CABIN_AMBIENCE };
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(CABIN_AMBIENCE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<CabinAmbienceState>;
        base = {
          ...base,
          ...parsed,
          fireIntensity:
            typeof parsed.fireIntensity === 'number'
              ? Math.max(0, Math.min(100, parsed.fireIntensity))
              : base.fireIntensity,
          treeLightBrightness:
            typeof parsed.treeLightBrightness === 'number'
              ? Math.max(0, Math.min(100, parsed.treeLightBrightness))
              : base.treeLightBrightness,
          snowIntensity:
            typeof parsed.snowIntensity === 'number'
              ? Math.max(0, Math.min(100, parsed.snowIntensity))
              : base.snowIntensity,
          fireAmbienceVolume:
            typeof parsed.fireAmbienceVolume === 'number'
              ? Math.max(0, Math.min(100, parsed.fireAmbienceVolume))
              : base.fireAmbienceVolume,
          windowBackdrop:
            parsed.windowBackdrop === 'aurora-night' || parsed.windowBackdrop === 'classic-moon'
              ? parsed.windowBackdrop
              : base.windowBackdrop,
        };
      }
    } catch {
      // Ignore unavailable storage
    }

    // Optional URL query overrides for rapid preview & verification
    const params = new URLSearchParams(window.location.search);
    const wm = params.get('windowMode');
    if (wm === 'aurora-night' || wm === 'classic-moon') {
      base.windowBackdrop = wm;
    }
    const snowParam = params.get('snow');
    if (snowParam !== null && !Number.isNaN(Number(snowParam))) {
      base.snowIntensity = Math.max(0, Math.min(100, Number(snowParam)));
    }
    const fireParam = params.get('fire');
    if (fireParam !== null && !Number.isNaN(Number(fireParam))) {
      base.fireIntensity = Math.max(0, Math.min(100, Number(fireParam)));
    }
  }
  return base;
}

export function App() {
  const isLite = useMemo(() => detectLiteMode(), []);
  const [cabinEngine, setCabinEngine] = useState<CabinEngineMode>(() => detectCabinEngineMode());
  const [outdoorEngine, setOutdoorEngine] = useState<OutdoorEngineMode>(() =>
    detectOutdoorEngineMode()
  );

  // Appearance and SceneState are strictly independent
  const [appearanceId, setAppearanceId] = useState<AppearanceId>(() =>
    detectInitialAtticSpace() ? 'vintage-noel' : loadSavedAppearanceId()
  );
  const appearance = useMemo(() => getAppearance(appearanceId), [appearanceId]);
  const [cabinFloor, setCabinFloor] = useState<'main' | 'attic'>(() =>
    detectInitialAtticSpace() ? 'attic' : 'main'
  );
  const [atticEngine, setAtticEngine] = useState<AtticEngineMode>(() =>
    detectAtticEngineMode(isLite)
  );
  const [atticView, setAtticView] = useState<AtticViewPreset>('overview');
  const [atticResetViewNonce, setAtticResetViewNonce] = useState(0);
  const [showAtticHotspots, setShowAtticHotspots] = useState(false);
  const [atticInteraction, setAtticInteraction] = useState<AtticInteractionState>(null);
  const [atticOpenedGiftIds, setAtticOpenedGiftIds] = useState<AtticGiftId[]>([]);
  const [atticLoadState, setAtticLoadState] = useState<CabinLoadState>(INITIAL_ATTIC_LOAD_STATE);
  const [atticLoadSessionKey, setAtticLoadSessionKey] = useState(0);
  const [atticUnlocked, setAtticUnlocked] = useState<boolean>(() => loadAtticUnlocked());
  const [atticFloorEnvelope, setAtticFloorEnvelope] = useState<'hidden' | 'dropping' | 'resting'>(
    'hidden'
  );
  const [atticSecretLetterOpen, setAtticSecretLetterOpen] = useState(false);
  const cabinGestureBeforeLetterRef = useRef(false);
  const atticRitualStepRef = useRef(0);
  const atticRitualLastAtRef = useRef(0);
  const atticSecretDropTimerRef = useRef<number | null>(null);
  const [sceneState, setSceneState] = useState<SceneState>('QUIET');
  const [outdoorBenchMode, setOutdoorBenchMode] = useState(false);
  const [sceneTransition, setSceneTransition] = useState<SceneTransitionState | null>(null);
  const transitionTimersRef = useRef<number[]>([]);
  const transitionNonceRef = useRef(0);
  const transitionBusyRef = useRef(false);
  const [outdoorAtmosphere, setOutdoorAtmosphere] = useState<OutdoorAtmosphereState>(
    loadInitialOutdoorAtmosphere
  );

  // Extensible Vintage Cabin ambient state (shared cleanly across Gaussian 3DGS & 2.5D fallback)
  const [cabinAmbience, setCabinAmbience] = useState<CabinAmbienceState>(loadInitialCabinAmbience);
  const [cabinView, setCabinView] = useState<CabinViewPreset>(() => detectInitialCabinView());
  const [cabinResetViewNonce, setCabinResetViewNonce] = useState(0);
  const [showCabinHotspots, setShowCabinHotspots] = useState(false);
  const [cabinInteraction, setCabinInteraction] = useState<CabinInteractionState>(null);
  const [openedGiftIds, setOpenedGiftIds] = useState<string[]>([]);
  const [wishes, setWishes] = useState<ChristmasWish[]>(() => loadStoredWishes());
  const [cabinLoadState, setCabinLoadState] = useState<CabinLoadState>(INITIAL_CABIN_LOAD_STATE);
  const [cabinLoadSessionKey, setCabinLoadSessionKey] = useState(0);

  const [config, setConfig] = useState<SceneConfig>(() =>
    createSceneConfigFromAppearance(getAppearance(loadSavedAppearanceId()), isLite)
  );

  // Audio state (theme-curated built-in holiday tracks + optional local audio upload)
  const [isPlaying, setIsPlaying] = useState(true);
  const [savedTrackId, setSavedTrackId] = useState<BuiltinTrackId | null>(() =>
    loadSavedSoundtrackId()
  );
  const [customAudioUrl, setCustomAudioUrl] = useState<string | null>(null);
  const [customAudioName, setCustomAudioName] = useState('');

  const activeTrackId: BuiltinTrackId =
    savedTrackId ?? getDefaultTrackIdForAppearance(appearanceId);
  const activeTrack = useMemo(() => getSoundtrackById(activeTrackId), [activeTrackId]);
  const resolvedAudioUrl = useMemo(
    () => customAudioUrl ?? resolveSoundtrackUrl(activeTrack),
    [customAudioUrl, activeTrack]
  );
  const audioName = customAudioUrl ? customAudioName : activeTrack.titleZh;

  // Gallery photos (user uploaded in IndexedDB + removable default festive Polaroids)
  const [userPhotos, setUserPhotos] = useState<GalleryPhoto[]>([]);
  const [removedDefaultIds, setRemovedDefaultIds] = useState<string[]>(() =>
    getRemovedDefaultIds()
  );
  const [focusedPhotoId, setFocusedPhotoId] = useState<string | null>(null);

  // Hand tracking state (Starlight themes) + Vintage Noel 1F & 2F Hidden Attic local gesture control
  const [handTrackingEnabled, setHandTrackingEnabled] = useState(false);
  const [cabinGestureEnabled, setCabinGestureEnabled] = useState(false);
  const cabinGestureFrameRef = useRef<CabinGestureFrame>(createEmptyCabinGestureFrame(false));
  const [atticGestureEnabled, setAtticGestureEnabled] = useState(
    () => detectInitialAtticSpace() && detectAtticEngineMode(isLite) === 'gaussian'
  );
  const atticGestureFrameRef = useRef<CabinGestureFrame>(createEmptyCabinGestureFrame(false));
  const [gestureGuideMode, setGestureGuideMode] = useState<GestureGuideMode | null>(null);
  const [hudGesture, setHudGesture] = useState<GestureType>('IDLE');
  const [isHandPresent, setIsHandPresent] = useState(false);

  const handDataRef = useRef<HandData>({
    x: 0.5,
    y: 0.5,
    vx: 0,
    vy: 0,
    gesture: 'IDLE',
    isPresent: false,
    source: 'mouse',
  });
  const burstQueueRef = useRef<SnowBurstRequest[]>([]);
  const nextBurstIdRef = useRef(1);
  const lastTapBurstAtRef = useRef(0);
  const cursorElRef = useRef<HTMLDivElement | null>(null);
  const customAudioUrlRef = useRef<string | null>(null);

  const { audioMetricsRef, autoplayBlocked, unlockAudio } = useAudioEngine({
    isPlaying,
    audioUrl: resolvedAudioUrl,
    enableSpectrum: appearance.capabilities.sceneType !== 'vintage-cabin',
  });

  // Sync document title and body void background smoothly with active Appearance
  useEffect(() => {
    document.title = `Christmas Wonderland · ${appearance.name}`;
    document.body.style.backgroundColor = appearance.defaults.bgColor;
  }, [appearance]);

  // Load persisted photos from IndexedDB on mount (never wipes user data)
  useEffect(() => {
    let active = true;
    const createdUrls: string[] = [];

    loadStoredPhotos()
      .then((records) => {
        if (!active) return;
        const loaded: GalleryPhoto[] = records.map((rec) => {
          const url = URL.createObjectURL(rec.blob);
          createdUrls.push(url);
          return {
            id: rec.id,
            url,
            caption: formatCaptionFromFilename(rec.name),
            isDefault: false,
          };
        });
        setUserPhotos(loaded);
      })
      .catch(() => {
        // Ignore IndexedDB unavailability
      });

    return () => {
      active = false;
      createdUrls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  useEffect(() => {
    return () => {
      if (customAudioUrlRef.current) {
        URL.revokeObjectURL(customAudioUrlRef.current);
      }
      transitionTimersRef.current.forEach((id) => window.clearTimeout(id));
      transitionTimersRef.current = [];
      if (atticSecretDropTimerRef.current !== null) {
        window.clearTimeout(atticSecretDropTimerRef.current);
        atticSecretDropTimerRef.current = null;
      }
    };
  }, []);

  // Escape closes focused Polaroid; Space toggles Quiet <-> Bloom ONLY for Appearances that support Bloom
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFocusedPhotoId(null);
        setOutdoorBenchMode(false);
      } else if (e.code === 'Space' && e.target === document.body) {
        if (!appearance.capabilities.supportsBloom) return;
        e.preventDefault();
        setSceneState((prev) => {
          const next = prev === 'QUIET' ? 'BLOOM' : 'QUIET';
          if (next === 'QUIET') setFocusedPhotoId(null);
          if (next === 'BLOOM') setOutdoorBenchMode(false);
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [appearance.capabilities.supportsBloom]);

  // Ensure hand-tracking state cleanly disengages when entering a theme without hand tracking
  useEffect(() => {
    if (!appearance.capabilities.supportsHandTracking && handTrackingEnabled) {
      setHandTrackingEnabled(false);
      handDataRef.current = {
        x: 0.5,
        y: 0.5,
        vx: 0,
        vy: 0,
        gesture: 'IDLE',
        isPresent: false,
        source: 'mouse',
      };
      if (cursorElRef.current) cursorElRef.current.style.opacity = '0';
      setHudGesture('IDLE');
      setIsHandPresent(false);
    }
  }, [appearance.capabilities.supportsHandTracking, handTrackingEnabled]);

  // Quietly preload viewport-matching Vintage Noel postcard on idle so theme switches never flash blank
  useEffect(() => {
    const id = window.setTimeout(() => preloadVintagePostcard(), 600);
    return () => window.clearTimeout(id);
  }, []);

  // Quietly preload Hidden Attic preview card while exploring 1F Vintage Noel cabin
  useEffect(() => {
    if (appearance.capabilities.sceneType !== 'vintage-cabin') return;
    const id = window.setTimeout(() => preloadAtticPostcard(), 900);
    return () => window.clearTimeout(id);
  }, [appearance.capabilities.sceneType]);

  // Automatically disengage & release camera when leaving Vintage Noel 1F or 2F Hidden Attic Gaussian scenes
  useEffect(() => {
    const canUseCabinGesture =
      appearance.capabilities.sceneType === 'vintage-cabin' &&
      cabinFloor === 'main' &&
      cabinEngine === 'gaussian';
    if (!canUseCabinGesture && cabinGestureEnabled) {
      setCabinGestureEnabled(false);
    }
    const canUseAtticGesture =
      appearance.capabilities.sceneType === 'vintage-cabin' &&
      cabinFloor === 'attic' &&
      atticEngine === 'gaussian';
    if (!canUseAtticGesture && atticGestureEnabled) {
      setAtticGestureEnabled(false);
    }
  }, [
    appearance.capabilities.sceneType,
    cabinFloor,
    cabinEngine,
    cabinGestureEnabled,
    atticEngine,
    atticGestureEnabled,
  ]);

  const galleryPhotos = useMemo<GalleryPhoto[]>(() => {
    const activeDefaults = DEFAULT_POSTCARDS.filter((p) => !removedDefaultIds.includes(p.id));
    return [...userPhotos, ...activeDefaults];
  }, [userPhotos, removedDefaultIds]);

  useEffect(() => {
    if (focusedPhotoId && !galleryPhotos.some((p) => p.id === focusedPhotoId)) {
      setFocusedPhotoId(null);
    }
  }, [focusedPhotoId, galleryPhotos]);

  const commitAppearanceSwitch = useCallback(
    (nextId: AppearanceId) => {
      const next = getAppearance(nextId);
      setAppearanceId(next.id);
      saveAppearanceId(next.id);
      setCabinFloor('main');
      setAtticInteraction(null);
      setAtticFloorEnvelope('hidden');
      setAtticSecretLetterOpen(false);
      atticRitualStepRef.current = 0;
      setCabinInteraction(null);
      setGestureGuideMode(null);
      setOutdoorBenchMode(false);
      if (next.capabilities.sceneType === 'vintage-cabin') {
        setCabinLoadState(INITIAL_CABIN_LOAD_STATE);
        setCabinLoadSessionKey((k) => k + 1);
      }
      // Switching into a non-Bloom world (e.g. Vintage Noel cabin) cleanly disengages Bloom & Polaroid focus
      if (!next.capabilities.supportsBloom) {
        setSceneState('QUIET');
        setFocusedPhotoId(null);
      }
      setConfig((prev) => ({
        ...createSceneConfigFromAppearance(next, isLite),
        particleCount: prev.particleCount,
        boxCount: prev.boxCount,
        bellCount: prev.bellCount,
      }));
    },
    [isLite]
  );

  const handleSelectAppearance = useCallback(
    (nextId: AppearanceId) => {
      const current = getAppearance(appearanceId);
      const next = getAppearance(nextId);
      if (current.id === next.id && cabinFloor === 'main') return;

      const crossingBoundary =
        current.capabilities.sceneType !== next.capabilities.sceneType &&
        (current.capabilities.sceneType === 'vintage-cabin' ||
          next.capabilities.sceneType === 'vintage-cabin');

      if (!crossingBoundary) {
        commitAppearanceSwitch(nextId);
        return;
      }

      if (transitionBusyRef.current) return;
      transitionBusyRef.current = true;
      transitionTimersRef.current.forEach((id) => window.clearTimeout(id));
      transitionTimersRef.current = [];

      const direction: SceneTransitionDirection =
        next.capabilities.sceneType === 'vintage-cabin' ? 'to-cabin' : 'to-outdoor';
      const reducedMotion =
        typeof window !== 'undefined' &&
        Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

      const enterMs = reducedMotion ? 200 : 420;
      const holdMs = direction === 'to-outdoor' ? (reducedMotion ? 80 : 160) : 40;
      const revealMs = reducedMotion ? 220 : direction === 'to-cabin' ? 460 : 760;
      const nonce = ++transitionNonceRef.current;

      setSceneTransition({ direction, phase: 'entering', nonce });

      const tSwap = window.setTimeout(() => {
        commitAppearanceSwitch(nextId);
        setSceneTransition({ direction, phase: 'holding', nonce });

        const tReveal = window.setTimeout(() => {
          setSceneTransition({ direction, phase: 'revealing', nonce });
          transitionBusyRef.current = false;

          const tDone = window.setTimeout(() => {
            setSceneTransition((cur) => (cur && cur.nonce === nonce ? null : cur));
          }, revealMs + 40);
          transitionTimersRef.current.push(tDone);
        }, holdMs);
        transitionTimersRef.current.push(tReveal);
      }, enterMs);
      transitionTimersRef.current.push(tSwap);
    },
    [appearanceId, cabinFloor, commitAppearanceSwitch]
  );

  const handleConfigPatch = useCallback((patch: Partial<SceneConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleOutdoorAtmospherePatch = useCallback((patch: Partial<OutdoorAtmosphereState>) => {
    setOutdoorAtmosphere((prev) => {
      const next: OutdoorAtmosphereState = { ...prev, ...patch };
      try {
        window.localStorage.setItem(OUTDOOR_ATMOSPHERE_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  }, []);

  const handleCabinAmbiencePatch = useCallback((patch: Partial<CabinAmbienceState>) => {
    setCabinAmbience((prev) => {
      const next: CabinAmbienceState = { ...prev, ...patch };
      try {
        window.localStorage.setItem(CABIN_AMBIENCE_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  }, []);

  const handleResetCabinView = useCallback(() => {
    setCabinView('overview');
    setCabinResetViewNonce((n) => n + 1);
  }, []);

  const handleRetryCabinLoad = useCallback(() => {
    setCabinEngine(detectCabinEngineMode());
    setCabinLoadState(INITIAL_CABIN_LOAD_STATE);
    setCabinLoadSessionKey((k) => k + 1);
  }, []);

  const handleEnterAttic = useCallback(() => {
    const nextAtticEngine = detectAtticEngineMode(isLite);
    setCabinInteraction(null);
    setAtticFloorEnvelope('hidden');
    setAtticSecretLetterOpen(false);
    setCabinGestureEnabled(false);
    setAtticInteraction(null);
    setAtticView('overview');
    setAtticResetViewNonce((n) => n + 1);
    setAtticEngine(nextAtticEngine);
    setAtticGestureEnabled(nextAtticEngine === 'gaussian');
    setGestureGuideMode(null);
    setAtticLoadState(INITIAL_ATTIC_LOAD_STATE);
    setAtticLoadSessionKey((k) => k + 1);
    setCabinFloor('attic');
  }, [isLite]);

  const handleCabinLivingInteract = useCallback((targetId: CabinLivingTargetId) => {
    const now = performance.now();
    // Reset stale partial sequence after 22 seconds of inactivity
    if (atticRitualStepRef.current > 0 && now - atticRitualLastAtRef.current > 22_000) {
      atticRitualStepRef.current = 0;
    }

    const expected = ATTIC_RITUAL_SEQUENCE[atticRitualStepRef.current];
    if (targetId === expected) {
      const completedStep = atticRitualStepRef.current;
      atticRitualStepRef.current = completedStep + 1;
      atticRitualLastAtRef.current = now;
      playSecretRitualStepCue(completedStep);

      if (atticRitualStepRef.current >= ATTIC_RITUAL_SEQUENCE.length) {
        atticRitualStepRef.current = 0;
        if (atticSecretDropTimerRef.current !== null) {
          window.clearTimeout(atticSecretDropTimerRef.current);
        }
        atticSecretDropTimerRef.current = window.setTimeout(() => {
          atticSecretDropTimerRef.current = null;
          setCabinInteraction(null);
          setAtticSecretLetterOpen(false);
          // Keep 1F hand-gesture tracking ACTIVE so the user can point & pinch the fallen envelope on the rug!
          setAtticFloorEnvelope('dropping');
        }, 360);
      }
    } else if (targetId === ATTIC_RITUAL_SEQUENCE[0]) {
      // Restart cleanly at step 1 if user taps fireplace again
      atticRitualStepRef.current = 1;
      atticRitualLastAtRef.current = now;
      playSecretRitualStepCue(0);
    } else {
      atticRitualStepRef.current = 0;
    }
  }, []);

  const handleSecretAtticUnlock = useCallback(() => {
    persistAtticUnlocked();
    setAtticUnlocked(true);
    setAtticFloorEnvelope('hidden');
    setAtticSecretLetterOpen(false);
    handleEnterAttic();
  }, [handleEnterAttic]);

  const handleExitAttic = useCallback(() => {
    setAtticInteraction(null);
    setAtticGestureEnabled(false);
    setGestureGuideMode(null);
    setShowAtticHotspots(false);
    setCabinLoadState(INITIAL_CABIN_LOAD_STATE);
    setCabinLoadSessionKey((k) => k + 1);
    setCabinFloor('main');
  }, []);

  const handleRetryAtticLoad = useCallback(() => {
    setAtticEngine(detectAtticEngineMode(isLite));
    setAtticLoadState(INITIAL_ATTIC_LOAD_STATE);
    setAtticLoadSessionKey((k) => k + 1);
  }, [isLite]);

  const handleSelectAtticView = useCallback((preset: AtticViewPreset) => {
    setAtticView(preset);
    setAtticResetViewNonce((n) => n + 1);
  }, []);

  const handleTriggerAtticTarget = useCallback((target: AtticCoreTargetId) => {
    if (target === 'desk-letter') {
      setAtticInteraction({ kind: 'letter' });
    } else if (
      target === 'gift-cabinet-top' ||
      target === 'gift-cabinet-front' ||
      target === 'gift-floor'
    ) {
      setAtticInteraction({ kind: 'gift', id: target });
    } else if (target === 'photo-frame-main' || target === 'photo-frame-portrait') {
      setAtticInteraction({ kind: 'memory', frameId: target });
    }
  }, []);

  const handleMarkAtticGiftOpened = useCallback((id: AtticGiftId) => {
    setAtticOpenedGiftIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  }, []);

  const handleToggleCabinHotspots = useCallback(() => {
    setShowCabinHotspots((prev) => !prev);
  }, []);

  const handleSelectCabinView = useCallback((view: CabinViewPreset) => {
    setCabinView(view);
    setCabinResetViewNonce((n) => n + 1);
  }, []);

  const handleTriggerCabinTarget = useCallback((target: CabinInteractiveTarget) => {
    if (
      target === 'gift-1' ||
      target === 'gift-2' ||
      target === 'gift-3' ||
      target === 'gift-4'
    ) {
      setCabinInteraction({ kind: 'gift', id: target });
    } else if (target === 'stocking-1' || target === 'stocking-2' || target === 'stocking-3') {
      setCabinInteraction({ kind: 'stocking', id: target });
    } else if (target === 'desk-letter') {
      setCabinInteraction({ kind: 'letter' });
    } else if (target === 'photo-frame') {
      setCabinInteraction({ kind: 'album' });
    } else if (target === 'tree-star') {
      setCabinInteraction({ kind: 'wishes' });
    }
  }, []);

  const handleMarkGiftOpened = useCallback((id: GiftId) => {
    setOpenedGiftIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  }, []);

  const handleAddWish = useCallback(
    (text: string, tag: string, sealColor: ChristmasWish['sealColor']) => {
      setWishes((prev) => {
        const next = [createWishRecord(text, tag, sealColor), ...prev];
        persistWishes(next);
        return next;
      });
    },
    []
  );

  const handleUpdateWish = useCallback((id: string, text: string, tag: string) => {
    setWishes((prev) => {
      const next = prev.map((w) =>
        w.id === id ? { ...w, text: text.trim(), tag, updatedAt: Date.now() } : w
      );
      persistWishes(next);
      return next;
    });
  }, []);

  const handleDeleteWish = useCallback((id: string) => {
    setWishes((prev) => {
      const next = prev.filter((w) => w.id !== id);
      persistWishes(next);
      return next;
    });
  }, []);

  const handleToggleBloom = useCallback(() => {
    if (!appearance.capabilities.supportsBloom) return;
    setSceneState((prev) => {
      const next = prev === 'QUIET' ? 'BLOOM' : 'QUIET';
      if (next === 'QUIET') setFocusedPhotoId(null);
      if (next === 'BLOOM') setOutdoorBenchMode(false);
      return next;
    });
  }, [appearance.capabilities.supportsBloom]);

  const handleSceneStateChange = useCallback(
    (nextState: SceneState) => {
      if (!appearance.capabilities.supportsBloom) {
        setSceneState('QUIET');
        setFocusedPhotoId(null);
        setOutdoorBenchMode(false);
        return;
      }
      if (nextState === 'QUIET') setFocusedPhotoId(null);
      if (nextState === 'BLOOM') setOutdoorBenchMode(false);
      setSceneState(nextState);
    },
    [appearance.capabilities.supportsBloom]
  );

  const queueSnowBurst = useCallback((nx: number, ny: number) => {
    const now = performance.now();
    if (now - lastTapBurstAtRef.current < 160) return;
    lastTapBurstAtRef.current = now;
    if (burstQueueRef.current.length < 6) {
      burstQueueRef.current.push({
        id: nextBurstIdRef.current++,
        nx,
        ny,
      });
    }
  }, []);

  const handlePhotoUpload = useCallback(async (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    const validFiles = Array.from(fileList).filter((file) => {
      if (isAcceptedImageFile(file)) return true;
      window.alert(`「${file.name}」格式暂不支持，请选择 JPG、PNG 或 WebP 图片。`);
      return false;
    });

    const added: GalleryPhoto[] = [];
    for (const file of validFiles) {
      const compressed = await compressImageBlob(file);
      if (!compressed) continue;
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      await saveStoredPhoto({
        id,
        name: file.name,
        blob: compressed,
        createdAt: Date.now(),
      }).catch(() => {});
      added.push({
        id,
        url: URL.createObjectURL(compressed),
        caption: formatCaptionFromFilename(file.name),
        isDefault: false,
      });
    }

    if (added.length > 0) {
      setUserPhotos((prev) => [...added, ...prev]);
    }
    e.target.value = '';
  }, []);

  const handleRemovePhoto = useCallback((photo: GalleryPhoto) => {
    if (photo.isDefault) {
      setRemovedDefaultIds((prev) => {
        const next = prev.includes(photo.id) ? prev : [...prev, photo.id];
        persistRemovedDefaultIds(next);
        return next;
      });
    } else {
      deleteStoredPhoto(photo.id).catch(() => {});
      URL.revokeObjectURL(photo.url);
      setUserPhotos((prev) => prev.filter((p) => p.id !== photo.id));
    }
  }, []);

  const handleRestoreDefaultPhotos = useCallback(() => {
    setRemovedDefaultIds([]);
    persistRemovedDefaultIds([]);
  }, []);

  const handleSelectTrack = useCallback((id: BuiltinTrackId) => {
    if (customAudioUrlRef.current) {
      URL.revokeObjectURL(customAudioUrlRef.current);
      customAudioUrlRef.current = null;
    }
    setCustomAudioUrl(null);
    setCustomAudioName('');
    setSavedTrackId(id);
    saveSoundtrackId(id);
    setIsPlaying(true);
  }, []);

  const handleCycleSoundtrack = useCallback((): string => {
    const curIdx = BUILTIN_SOUNDTRACKS.findIndex((t) => t.id === activeTrackId);
    const nextTrack = BUILTIN_SOUNDTRACKS[(curIdx + 1) % BUILTIN_SOUNDTRACKS.length];
    handleSelectTrack(nextTrack.id);
    return nextTrack.titleZh;
  }, [activeTrackId, handleSelectTrack]);

  const handleAudioUpload = useCallback((e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (customAudioUrlRef.current) {
      URL.revokeObjectURL(customAudioUrlRef.current);
    }
    const url = URL.createObjectURL(file);
    customAudioUrlRef.current = url;
    setCustomAudioUrl(url);
    setCustomAudioName(file.name.replace(/\.[^.]+$/, ''));
    setIsPlaying(true);
    e.target.value = '';
  }, []);

  const handleResetAudio = useCallback(() => {
    if (customAudioUrlRef.current) {
      URL.revokeObjectURL(customAudioUrlRef.current);
      customAudioUrlRef.current = null;
    }
    setCustomAudioUrl(null);
    setCustomAudioName('');
  }, []);

  const handleHandUpdate = useCallback((data: HandData) => {
    handDataRef.current = data;

    if (cursorElRef.current) {
      cursorElRef.current.style.left = `${data.x * 100}%`;
      cursorElRef.current.style.top = `${data.y * 100}%`;
      cursorElRef.current.style.opacity = data.isPresent ? '1' : '0';
    }

    setHudGesture((prev) => (prev === data.gesture ? prev : data.gesture));
    setIsHandPresent((prev) => (prev === data.isPresent ? prev : data.isPresent));
  }, []);

  const maybeOpenGestureGuide = useCallback((mode: GestureGuideMode, force = false) => {
    if (force || !loadGestureGuideDismissed()) {
      setGestureGuideMode(mode);
    }
  }, []);

  const handleToggleCabinGesture = useCallback(() => {
    setCabinGestureEnabled((prev) => {
      const next = !prev;
      if (next) {
        maybeOpenGestureGuide('cabin');
      } else {
        setGestureGuideMode(null);
      }
      return next;
    });
  }, [maybeOpenGestureGuide]);

  const handleToggleAtticGesture = useCallback(() => {
    setAtticGestureEnabled((prev) => {
      const next = !prev;
      if (next) {
        maybeOpenGestureGuide('cabin');
      } else {
        setGestureGuideMode(null);
      }
      return next;
    });
  }, [maybeOpenGestureGuide]);

  const handleToggleHandTracking = useCallback(() => {
    setHandTrackingEnabled((prev) => {
      const next = !prev;
      if (next) {
        maybeOpenGestureGuide('outdoor');
      } else {
        setGestureGuideMode(null);
        handDataRef.current = {
          x: 0.5,
          y: 0.5,
          vx: 0,
          vy: 0,
          gesture: 'IDLE',
          isPresent: false,
          source: 'mouse',
        };
        if (cursorElRef.current) cursorElRef.current.style.opacity = '0';
        setHudGesture('IDLE');
        setIsHandPresent(false);
      }
      return next;
    });
  }, [maybeOpenGestureGuide]);

  const effectiveSceneState: SceneState = appearance.capabilities.supportsBloom
    ? sceneState
    : 'QUIET';
  const effectiveHandTracking =
    appearance.capabilities.supportsHandTracking && handTrackingEnabled;
  const isVintageCabin = appearance.capabilities.sceneType === 'vintage-cabin';
  const isHiddenAttic = isVintageCabin && cabinFloor === 'attic';
  const showVintagePostcardLoader = isVintageCabin && !isHiddenAttic;
  const activeAtticTarget: AtticCoreTargetId | 'pillow-pine' | null = useMemo(() => {
    if (!atticInteraction) return null;
    if (atticInteraction.kind === 'letter') return 'desk-letter';
    if (atticInteraction.kind === 'hidden-letter') return 'pillow-pine';
    if (atticInteraction.kind === 'gift') return atticInteraction.id;
    if (atticInteraction.kind === 'memory') return atticInteraction.frameId;
    return null;
  }, [atticInteraction]);
  const atticInteractionLocked =
    isHiddenAttic && (atticInteraction !== null || gestureGuideMode !== null);
  const activeCabinTarget: CabinInteractiveTarget | null = useMemo(() => {
    if (!cabinInteraction) return null;
    if (cabinInteraction.kind === 'gift') return cabinInteraction.id;
    if (cabinInteraction.kind === 'stocking') return cabinInteraction.id;
    if (cabinInteraction.kind === 'letter') return 'desk-letter';
    if (cabinInteraction.kind === 'album') return 'photo-frame';
    if (cabinInteraction.kind === 'wishes') return 'tree-star';
    return null;
  }, [cabinInteraction]);
  const cabinInteractionLocked =
    isVintageCabin &&
    (cabinInteraction !== null || atticSecretLetterOpen || gestureGuideMode !== null);
  const interactiveSoundEnabled = isPlaying;

  useEffect(() => {
    setCozyInteractionSoundEnabled(interactiveSoundEnabled);
  }, [interactiveSoundEnabled]);

  return (
    <div
      className="fixed inset-0 w-full h-[100dvh] text-white overflow-hidden transition-colors duration-700"
      style={{ background: config.bgColor }}
    >
      {!isHiddenAttic ? (
        <HudOverlay
          sceneState={effectiveSceneState}
          onSceneStateChange={handleSceneStateChange}
          appearance={appearance}
          onSelectAppearance={handleSelectAppearance}
          config={config}
          onConfigPatch={handleConfigPatch}
          outdoorEngine={outdoorEngine}
          outdoorAtmosphere={outdoorAtmosphere}
          onOutdoorAtmospherePatch={handleOutdoorAtmospherePatch}
          onToggleBloom={handleToggleBloom}
          outdoorBenchMode={outdoorBenchMode}
          onExitOutdoorBenchMode={() => setOutdoorBenchMode(false)}
          cabinAmbience={cabinAmbience}
          onCabinAmbiencePatch={handleCabinAmbiencePatch}
          cabinEngine={cabinEngine}
          cabinView={cabinView}
          onSelectCabinView={handleSelectCabinView}
          onResetCabinView={handleResetCabinView}
          showCabinHotspots={showCabinHotspots}
          onToggleCabinHotspots={handleToggleCabinHotspots}
          cabinInteraction={cabinInteraction}
          onOpenCabinAlbum={() => setCabinInteraction({ kind: 'album' })}
          onOpenCabinWishes={() => setCabinInteraction({ kind: 'wishes' })}
          onCloseCabinInteraction={() => setCabinInteraction(null)}
          wishCount={wishes.length}
          isPlaying={isPlaying}
          onTogglePlay={() => setIsPlaying((p) => !p)}
          audioName={audioName}
          activeTrackId={activeTrackId}
          onSelectTrack={handleSelectTrack}
          hasCustomAudio={customAudioUrl !== null}
          onAudioUpload={handleAudioUpload}
          onResetAudio={handleResetAudio}
          autoplayBlocked={autoplayBlocked}
          onUnlockAudio={unlockAudio}
          photos={galleryPhotos}
          focusedPhotoId={focusedPhotoId}
          onSelectPhoto={setFocusedPhotoId}
          onPhotoUpload={handlePhotoUpload}
          onRemovePhoto={handleRemovePhoto}
          onRestoreDefaultPhotos={handleRestoreDefaultPhotos}
          hasRemovedDefaults={removedDefaultIds.length > 0}
          handTrackingEnabled={effectiveHandTracking}
          onToggleHandTracking={handleToggleHandTracking}
          cabinGestureEnabled={cabinGestureEnabled}
          onToggleCabinGesture={handleToggleCabinGesture}
          atticUnlocked={atticUnlocked}
          onEnterAttic={handleEnterAttic}
          gesture={hudGesture}
          isHandPresent={isHandPresent}
          cursorRef={cursorElRef}
        />
      ) : (
        <AtticHudOverlay
          viewPreset={atticView}
          onSelectViewPreset={handleSelectAtticView}
          showHotspots={showAtticHotspots}
          onToggleHotspots={() => setShowAtticHotspots((prev) => !prev)}
          interaction={atticInteraction}
          canUseGesture={atticEngine === 'gaussian'}
          gestureEnabled={atticGestureEnabled}
          onToggleGesture={handleToggleAtticGesture}
          isPlaying={isPlaying}
          autoplayBlocked={autoplayBlocked}
          onTogglePlay={() => setIsPlaying((p) => !p)}
          onUnlockAudio={unlockAudio}
        />
      )}

      {isVintageCabin && !isHiddenAttic && cabinEngine === 'gaussian' && cabinGestureEnabled && (
        <CabinGestureOverlay
          gestureFrameRef={cabinGestureFrameRef}
          interactionLocked={cabinInteractionLocked}
          onDismissModal={() => {
            if (gestureGuideMode !== null) {
              setGestureGuideMode(null);
            } else {
              setCabinInteraction(null);
            }
          }}
          onOpenGuide={() => maybeOpenGestureGuide('cabin', true)}
          onClose={() => {
            setCabinGestureEnabled(false);
            setGestureGuideMode(null);
          }}
        />
      )}

      {isHiddenAttic && atticEngine === 'gaussian' && atticGestureEnabled && (
        <CabinGestureOverlay
          gestureFrameRef={atticGestureFrameRef}
          interactionLocked={atticInteractionLocked || atticLoadState.status !== 'ready'}
          onDismissModal={() => {
            if (gestureGuideMode !== null) {
              setGestureGuideMode(null);
            } else {
              setAtticInteraction(null);
            }
          }}
          onOpenGuide={() => maybeOpenGestureGuide('cabin', true)}
          onClose={() => {
            setAtticGestureEnabled(false);
            setGestureGuideMode(null);
          }}
        />
      )}

      {gestureGuideMode && (
        <GestureGuideModal
          mode={gestureGuideMode}
          onClose={() => setGestureGuideMode(null)}
        />
      )}

      {isVintageCabin && !isHiddenAttic && cabinInteraction && (
        <CabinInteractionLayer
          interaction={cabinInteraction}
          onChangeInteraction={setCabinInteraction}
          openedGiftIds={openedGiftIds}
          onMarkGiftOpened={handleMarkGiftOpened}
          photos={galleryPhotos}
          hasRemovedDefaults={removedDefaultIds.length > 0}
          onPhotoUpload={handlePhotoUpload}
          onRemovePhoto={handleRemovePhoto}
          onRestoreDefaultPhotos={handleRestoreDefaultPhotos}
          wishes={wishes}
          onAddWish={handleAddWish}
          onUpdateWish={handleUpdateWish}
          onDeleteWish={handleDeleteWish}
        />
      )}

      {isVintageCabin &&
        !isHiddenAttic &&
        !atticSecretLetterOpen &&
        atticFloorEnvelope !== 'hidden' && (
          <AtticFloorEnvelope
            animateDrop={atticFloorEnvelope === 'dropping'}
            onLanded={() =>
              setAtticFloorEnvelope((cur) => (cur === 'dropping' ? 'resting' : cur))
            }
            onPickUp={() => {
              // Yield 1F webcam stream ONLY when opening the passcode letter modal so its 5-1-4 camera starts cleanly
              cabinGestureBeforeLetterRef.current = cabinGestureEnabled;
              if (cabinGestureEnabled) {
                setCabinGestureEnabled(false);
              }
              setAtticFloorEnvelope('resting');
              setAtticSecretLetterOpen(true);
            }}
          />
        )}

      {isVintageCabin && !isHiddenAttic && atticSecretLetterOpen && (
        <AtticSecretLetterModal
          onClose={() => {
            setAtticSecretLetterOpen(false);
            if (cabinGestureBeforeLetterRef.current) {
              cabinGestureBeforeLetterRef.current = false;
              setCabinGestureEnabled(true);
            }
          }}
          onUnlockSuccess={() => {
            cabinGestureBeforeLetterRef.current = false;
            handleSecretAtticUnlock();
          }}
        />
      )}

      {isHiddenAttic && atticInteraction && (
        <AtticInteractionLayer
          interaction={atticInteraction}
          onChangeInteraction={setAtticInteraction}
          openedGiftIds={atticOpenedGiftIds}
          onMarkGiftOpened={handleMarkAtticGiftOpened}
        />
      )}

      {effectiveHandTracking && (
        <HandTracker
          onHandUpdate={handleHandUpdate}
          onRequestSceneState={handleSceneStateChange}
          onPointBurst={queueSnowBurst}
          onOpenGuide={() => maybeOpenGestureGuide('outdoor', true)}
          accentColor={config.accentColor}
        />
      )}

      {showVintagePostcardLoader && (
        <VintageCabinPostcardLoader
          key={cabinLoadSessionKey}
          loadState={cabinLoadState}
          onRetry={handleRetryCabinLoad}
        />
      )}

      {isHiddenAttic && (
        <AtticTransitionCurtain
          key={atticLoadSessionKey}
          loadState={atticLoadState}
          onRetry={handleRetryAtticLoad}
        />
      )}

      <SceneTransitionVeil transition={sceneTransition} />

      <div
        className="w-full h-full"
        style={
          sceneTransition
            ? {
                transform:
                  sceneTransition.phase === 'entering'
                    ? 'scale(1.045)'
                    : sceneTransition.phase === 'holding'
                      ? 'scale(1.028)'
                      : 'scale(1)',
                transition:
                  sceneTransition.phase === 'entering'
                    ? 'transform 440ms cubic-bezier(0.22, 1, 0.36, 1)'
                    : 'transform 760ms cubic-bezier(0.22, 1, 0.36, 1)',
              }
            : undefined
        }
      >
        <Suspense
          fallback={
            showVintagePostcardLoader || isHiddenAttic ? null : (
              <div
                className="absolute inset-0 flex items-center justify-center font-editorial italic text-xl tracking-[0.16em] animate-pulse"
                style={{ color: appearance.ui.ivory }}
              >
                {isVintageCabin
                  ? 'Entering Vintage Noel Cabin...'
                  : 'Entering Christmas Wonderland...'}
              </div>
            )
          }
        >
          {isHiddenAttic ? (
            atticEngine === 'gaussian' ? (
              <HiddenAtticGaussianScene
                key={`attic-gaussian-${atticLoadSessionKey}`}
                viewPreset={atticView}
                onSelectViewPreset={handleSelectAtticView}
                resetViewNonce={atticResetViewNonce}
                showHotspots={showAtticHotspots}
                activeTarget={activeAtticTarget}
                interactionLocked={atticInteractionLocked}
                gestureFrameRef={atticGestureFrameRef}
                soundEnabled={interactiveSoundEnabled}
                onTriggerCoreTarget={handleTriggerAtticTarget}
                onTriggerHiddenLetter={() => setAtticInteraction({ kind: 'hidden-letter' })}
                onCycleSoundtrack={handleCycleSoundtrack}
                onReturnDownstairs={handleExitAttic}
                onLoadProgress={setAtticLoadState}
                onFallbackTo25D={() => setAtticEngine('2.5d')}
                isLite={isLite}
              />
            ) : (
              <HiddenAttic25DScene
                key={`attic-25d-${atticLoadSessionKey}`}
                viewPreset={atticView}
                showHotspots={showAtticHotspots}
                activeTarget={activeAtticTarget}
                interactionLocked={atticInteractionLocked}
                soundEnabled={interactiveSoundEnabled}
                onTriggerCoreTarget={handleTriggerAtticTarget}
                onTriggerHiddenLetter={() => setAtticInteraction({ kind: 'hidden-letter' })}
                onCycleSoundtrack={handleCycleSoundtrack}
                onReturnDownstairs={handleExitAttic}
                onLoadProgress={setAtticLoadState}
                isLite={isLite}
              />
            )
          ) : isVintageCabin ? (
            cabinEngine === 'gaussian' ? (
              <VintageCabinGaussianScene
                key={`gaussian-${cabinLoadSessionKey}`}
                photos={galleryPhotos}
                ambience={cabinAmbience}
                onAmbiencePatch={handleCabinAmbiencePatch}
                viewPreset={cabinView}
                onSelectViewPreset={handleSelectCabinView}
                resetViewNonce={cabinResetViewNonce}
                showHotspots={showCabinHotspots}
                onTriggerInteractiveTarget={handleTriggerCabinTarget}
                onLivingInteract={handleCabinLivingInteract}
                activeInteractionTarget={activeCabinTarget}
                interactionLocked={cabinInteractionLocked}
                gestureFrameRef={cabinGestureFrameRef}
                onExitToOutdoor={() => handleSelectAppearance('midnight-glow')}
                onLoadProgress={setCabinLoadState}
                onFallbackTo25D={() => setCabinEngine('2.5d')}
                isLite={isLite}
              />
            ) : (
              <VintageCabin25DScene
                key={`25d-${cabinLoadSessionKey}`}
                photos={galleryPhotos}
                ambience={cabinAmbience}
                onAmbiencePatch={handleCabinAmbiencePatch}
                viewPreset={cabinView}
                onSelectViewPreset={handleSelectCabinView}
                showHotspots={showCabinHotspots}
                onTriggerInteractiveTarget={handleTriggerCabinTarget}
                onLivingInteract={handleCabinLivingInteract}
                activeInteractionTarget={activeCabinTarget}
                interactionLocked={cabinInteractionLocked}
                onExitToOutdoor={() => handleSelectAppearance('midnight-glow')}
                onLoadProgress={setCabinLoadState}
                isLite={isLite}
              />
            )
          ) : outdoorEngine === 'static' ? (
            <OutdoorStaticScene
              sceneState={effectiveSceneState}
              appearance={appearance}
              atmosphere={outdoorAtmosphere}
              photos={galleryPhotos}
              handDataRef={handDataRef}
              burstQueueRef={burstQueueRef}
              focusedPhotoId={focusedPhotoId}
              onSelectPhoto={setFocusedPhotoId}
              onTriggerSkyBurst={queueSnowBurst}
              onEnterCabin={() => handleSelectAppearance('vintage-noel')}
              soundEnabled={interactiveSoundEnabled}
              isLite={isLite}
            />
          ) : outdoorEngine === 'v3-gaussian' || outdoorEngine === 'v2-gaussian' ? (
            <OutdoorV2GaussianScene
              key={outdoorEngine}
              edition={outdoorEngine === 'v2-gaussian' ? 'v2' : 'v3'}
              sceneState={effectiveSceneState}
              appearance={appearance}
              config={config}
              photos={galleryPhotos}
              audioMetricsRef={audioMetricsRef}
              handDataRef={handDataRef}
              burstQueueRef={burstQueueRef}
              focusedPhotoId={focusedPhotoId}
              onSelectPhoto={setFocusedPhotoId}
              onTriggerSkyBurst={queueSnowBurst}
              onFallbackTo25D={() =>
                setOutdoorEngine(outdoorEngine === 'v2-gaussian' ? 'v2-2.5d' : 'v3-2.5d')
              }
              soundEnabled={interactiveSoundEnabled}
              benchMode={outdoorBenchMode}
              onBenchModeChange={setOutdoorBenchMode}
              isLite={isLite}
            />
          ) : outdoorEngine === 'v3-2.5d' || outdoorEngine === 'v2-2.5d' ? (
            <OutdoorV225DScene
              key={outdoorEngine}
              edition={outdoorEngine === 'v2-2.5d' ? 'v2' : 'v3'}
              sceneState={effectiveSceneState}
              appearance={appearance}
              config={config}
              photos={galleryPhotos}
              audioMetricsRef={audioMetricsRef}
              handDataRef={handDataRef}
              burstQueueRef={burstQueueRef}
              focusedPhotoId={focusedPhotoId}
              onSelectPhoto={setFocusedPhotoId}
              onTriggerSkyBurst={queueSnowBurst}
              soundEnabled={interactiveSoundEnabled}
              benchMode={outdoorBenchMode}
              onBenchModeChange={setOutdoorBenchMode}
              isLite={isLite}
            />
          ) : (
            <ChristmasScene
              sceneState={effectiveSceneState}
              appearance={appearance}
              config={config}
              photos={galleryPhotos}
              audioMetricsRef={audioMetricsRef}
              handDataRef={handDataRef}
              burstQueueRef={burstQueueRef}
              focusedPhotoId={focusedPhotoId}
              onSelectPhoto={setFocusedPhotoId}
              onTriggerSkyBurst={queueSnowBurst}
              isLite={isLite}
            />
          )}
        </Suspense>
      </div>
    </div>
  );
}

export default App;
