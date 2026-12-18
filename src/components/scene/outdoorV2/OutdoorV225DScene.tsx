import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
import * as THREE from 'three';
import type {
  AppearanceConfig,
  AudioMetrics,
  GalleryPhoto,
  HandData,
  SceneConfig,
  SceneState,
  SnowBurstRequest,
} from '../../../types';
import { SnowBurstSystem } from '../SnowBurstSystem';
import {
  OutdoorV2ParticleTreeAssembly,
  OutdoorV2Snowfall,
  computeCoverFovDeg,
  getOutdoorAssetFolder,
  getOutdoorCalibration,
  resolveInitialOutdoorMasterRev,
  type OutdoorEdition,
  type OutdoorMasterRevision,
} from './outdoorV2Shared';
import {
  applyStageOverrideSnapshot,
  createInitialBloomChoreography,
  type OutdoorBloomChoreographyState,
} from './outdoorV2BloomChoreography';
import {
  DEFAULT_OUTDOOR_V3_ENV_FLAGS,
  OutdoorV3EnvDebugPanel,
  OutdoorV3Environment,
  resolveInitialEnvFlags,
  resolveInitialEnvParams,
  resolveShowEnvDebugPanel,
  type OutdoorUserMeteorRequest,
  type OutdoorV3EnvEffectKey,
  type OutdoorV3EnvFlags,
  type OutdoorV3EnvParams,
} from './OutdoorV3Environment';
import {
  OUTDOOR_LIVING_META,
  createOutdoorGaussianLivingController,
  getOutdoorLivingProfile,
  playOutdoorAcousticCue,
  type OutdoorGaussianLivingController,
  type OutdoorLanternRuntimeState,
  type OutdoorLivingTargetId,
  type OutdoorLivingTriggerId,
} from './outdoorV5Living';
import OutdoorV5LivingEffects from './OutdoorV5LivingEffects';
import {
  DEFAULT_OUTDOOR_V3_PROP_FLAGS,
  resolveInitialPropFlags,
  resolveInitialPropMode,
  resolveInitialTreeMode,
  resolveInitialV3Phase,
  type OutdoorV3GiftOpenEvent,
  type OutdoorV3PropFlags,
  type OutdoorV3PropKey,
  type OutdoorV3PropMode,
  type OutdoorV3PropTriggerBus,
  type OutdoorV4TreeMode,
  type OutdoorV4TreeTelemetry,
} from './outdoorV3PropsTypes';

const OutdoorV3InteractiveProps = lazy(() => import('./OutdoorV3InteractiveProps'));
const OutdoorV3LayeredProps = lazy(() => import('./OutdoorV3LayeredProps'));
const OutdoorV4HybridSpruce = lazy(() => import('./OutdoorV4HybridSpruce'));

interface OutdoorV225DSceneProps {
  sceneState: SceneState;
  appearance: AppearanceConfig;
  config: SceneConfig;
  photos: GalleryPhoto[];
  audioMetricsRef: MutableRefObject<AudioMetrics>;
  handDataRef: MutableRefObject<HandData>;
  burstQueueRef: MutableRefObject<SnowBurstRequest[]>;
  focusedPhotoId: string | null;
  onSelectPhoto: (id: string | null) => void;
  onTriggerSkyBurst: (nx: number, ny: number) => void;
  onGiftOpen?: (event: OutdoorV3GiftOpenEvent) => void;
  soundEnabled?: boolean;
  benchMode?: boolean;
  onBenchModeChange?: (active: boolean) => void;
  isLite: boolean;
  edition?: OutdoorEdition;
  masterRev?: OutdoorMasterRevision;
}

type View25DPreset = 'hero' | 'left' | 'right' | 'zoom' | 'bench';

interface ParallaxSharedState {
  /** Normalized pan/drag offset [-1..1] */
  px: number;
  py: number;
  /** Zoom factor [0..1] */
  zoom: number;
  preset: View25DPreset | null;
}

const PRESET_25D: Record<View25DPreset, { px: number; py: number; zoom: number }> = {
  hero: { px: 0, py: 0, zoom: 0 },
  left: { px: -0.82, py: 0.14, zoom: 0.12 },
  right: { px: 0.82, py: 0.14, zoom: 0.12 },
  zoom: { px: 0, py: -0.06, zoom: 0.72 },
  bench: { px: -0.58, py: 0.14, zoom: 0.44 },
};

/**
 * Synchronizes the 3D particle Christmas tree camera with the 2.5D stage's locked-aspect
 * cover framing, parallax shift, and smooth zoom — keeping the tree grounded onto the
 * central snowy clearing with zero horizontal/vertical drift!
 */
function Synced25DCamera({
  edition,
  masterRev,
  variant,
  sharedRef,
  bloomChoreoRef,
  bgLayerRef,
  fgLayerRef,
  v3PhaseRef,
  onSetV3Phase,
  phase1BaselineRef,
  onSetPhase1Baseline,
  envFlagsRef,
  onSetEnvFlags,
  onSetEnvSolo,
  envParamsRef,
  onTriggerMeteor,
  propModeRef,
  onSetPropMode,
  treeModeRef,
  onSetTreeMode,
  treeTelemetryRef,
  propFlagsRef,
  onSetPropFlags,
  onSetPropSolo,
  propBusRef,
  livingCtrl,
  lanternStateRef,
  signSnowBurstNonceRef,
  benchModeRef,
  benchGlideRemainingRef,
  onSetBenchMode,
  onTriggerLiving,
  getLivingSnapshot,
}: {
  edition: OutdoorEdition;
  masterRev: OutdoorMasterRevision;
  variant: 'desktop' | 'mobile';
  sharedRef: MutableRefObject<ParallaxSharedState>;
  bloomChoreoRef: MutableRefObject<OutdoorBloomChoreographyState>;
  bgLayerRef: MutableRefObject<HTMLDivElement | null>;
  fgLayerRef: MutableRefObject<HTMLDivElement | null>;
  v3PhaseRef: MutableRefObject<1 | 2 | 3>;
  onSetV3Phase: (phase: 1 | 2 | 3) => void;
  phase1BaselineRef: MutableRefObject<boolean>;
  onSetPhase1Baseline: (enabled: boolean) => void;
  envFlagsRef: MutableRefObject<OutdoorV3EnvFlags>;
  onSetEnvFlags: (patch: Partial<OutdoorV3EnvFlags>) => void;
  onSetEnvSolo: (key: OutdoorV3EnvEffectKey | 'all' | 'none') => void;
  envParamsRef: MutableRefObject<OutdoorV3EnvParams>;
  onTriggerMeteor: () => void;
  propModeRef: MutableRefObject<OutdoorV3PropMode>;
  onSetPropMode: (mode: OutdoorV3PropMode) => void;
  treeModeRef: MutableRefObject<OutdoorV4TreeMode>;
  onSetTreeMode: (mode: OutdoorV4TreeMode) => void;
  treeTelemetryRef: MutableRefObject<OutdoorV4TreeTelemetry>;
  propFlagsRef: MutableRefObject<OutdoorV3PropFlags>;
  onSetPropFlags: (patch: Partial<OutdoorV3PropFlags>) => void;
  onSetPropSolo: (key: OutdoorV3PropKey | 'all' | 'none') => void;
  propBusRef: MutableRefObject<OutdoorV3PropTriggerBus | null>;
  livingCtrl: OutdoorGaussianLivingController;
  lanternStateRef: MutableRefObject<OutdoorLanternRuntimeState>;
  signSnowBurstNonceRef: MutableRefObject<number>;
  benchModeRef: MutableRefObject<boolean>;
  benchGlideRemainingRef: MutableRefObject<number>;
  onSetBenchMode: (active: boolean) => void;
  onTriggerLiving: (id: OutdoorLivingTriggerId, opts?: { nx?: number; ny?: number }) => boolean;
  getLivingSnapshot: () => Record<string, unknown>;
}) {
  const { camera, size, gl } = useThree();
  const curPx = useRef(0);
  const curPy = useRef(0);
  const curZoom = useRef(0);
  const nativeFovY = variant === 'mobile' ? 64.299 : 38.94;
  const artAspect = variant === 'mobile' ? 576 / 1024 : 1024 / 576;
  const calibration = getOutdoorCalibration(edition, variant, masterRev);

  useEffect(() => {
    const engineId = edition === 'v3' ? 'v3-2.5d' : 'v2-2.5d';
    const activeAssetKB =
      edition === 'v3'
        ? masterRev === 'v5_1'
          ? variant === 'mobile'
            ? 411.2
            : 489.0
          : variant === 'mobile'
            ? 434.7
            : 512.5
        : variant === 'mobile'
          ? 452.6
          : 491.5;
    const handle = {
      engine: engineId,
      edition,
      masterRev,
      variant,
      isReady: () => true,
      setV3Phase: (phase: 1 | 2 | 3) => {
        onSetV3Phase(phase);
      },
      getV3Phase: () => v3PhaseRef.current,
      setPhase1Baseline: (enabled: boolean) => {
        onSetPhase1Baseline(enabled);
      },
      getPhase1Baseline: () => phase1BaselineRef.current,
      setEnvFlags: (patch: Partial<OutdoorV3EnvFlags>) => {
        onSetEnvFlags(patch);
      },
      getEnvFlags: () => ({ ...envFlagsRef.current }),
      setEnvSolo: (key: OutdoorV3EnvEffectKey | 'all' | 'none') => {
        onSetEnvSolo(key);
      },
      setEnvParams: (patch: Partial<OutdoorV3EnvParams>) => {
        Object.assign(envParamsRef.current, patch);
      },
      getEnvParams: () => ({ ...envParamsRef.current }),
      triggerMeteor: () => {
        onTriggerMeteor();
      },
      setPropMode: (mode: OutdoorV3PropMode) => {
        onSetPropMode(mode);
      },
      getPropMode: () => propModeRef.current,
      setTreeMode: (mode: OutdoorV4TreeMode) => {
        onSetTreeMode(mode);
      },
      getTreeMode: () => treeModeRef.current,
      getTreeTelemetry: () => ({ ...treeTelemetryRef.current, mode: treeModeRef.current }),
      setPropFlags: (patch: Partial<OutdoorV3PropFlags>) => {
        onSetPropFlags(patch);
      },
      getPropFlags: () => ({ ...propFlagsRef.current }),
      setPropSolo: (key: OutdoorV3PropKey | 'all' | 'none') => {
        onSetPropSolo(key);
      },
      triggerProp: (target: 'snowman' | 'sled' | number | string) => {
        const bus = propBusRef.current;
        if (!bus) return false;
        if (target === 'snowman') bus.triggerSnowman();
        else if (target === 'sled') bus.triggerSled();
        else bus.triggerGift(target);
        return true;
      },
      getPropTelemetry: () => propBusRef.current?.getTelemetry() ?? null,
      triggerLiving: (id: OutdoorLivingTriggerId, opts?: { nx?: number; ny?: number }) =>
        onTriggerLiving(id, opts),
      setBenchMode: (active: boolean) => {
        onSetBenchMode(active);
      },
      getLivingState: () => getLivingSnapshot(),
      setPreset: (preset: View25DPreset) => {
        sharedRef.current.preset = preset;
      },
      setBloomStage: (stage: number | null) => {
        if (stage === null) {
          bloomChoreoRef.current.stageOverride = null;
        } else {
          applyStageOverrideSnapshot(bloomChoreoRef.current, stage);
        }
      },
      getBloomState: () => {
        const c = bloomChoreoRef.current;
        return {
          u: Number(c.u.toFixed(4)),
          stageName: c.stageName,
          returnCue: Number(c.returnCue.toFixed(3)),
          wAwaken: Number(c.wAwaken.toFixed(3)),
          wDeconstruct: Number(c.wDeconstruct.toFixed(3)),
          wGalaxy: Number(c.wGalaxy.toFixed(3)),
          wMemories: Number(c.wMemories.toFixed(3)),
          stageOverride: c.stageOverride,
        };
      },
      getStats: () => ({
        engine: engineId,
        edition,
        masterRev,
        variant,
        ready: true,
        v3Phase: v3PhaseRef.current,
        phase1Baseline: phase1BaselineRef.current,
        propMode: propModeRef.current,
        treeMode: treeModeRef.current,
        envFlags: { ...envFlagsRef.current },
        propFlags: { ...propFlagsRef.current },
        activeAssetKB,
        geometries: gl.info.memory.geometries,
        textures: gl.info.memory.textures,
        pixelRatio: gl.getPixelRatio(),
        viewport: [size.width, size.height],
        cameraPos: [
          Number(camera.position.x.toFixed(3)),
          Number(camera.position.y.toFixed(3)),
          Number(camera.position.z.toFixed(3)),
        ],
        fov: camera instanceof THREE.PerspectiveCamera ? Number(camera.fov.toFixed(2)) : 45,
      }),
    };
    (window as unknown as Record<string, unknown>).__outdoorV2Debug = handle;
    return () => {
      delete (window as unknown as Record<string, unknown>).__outdoorV2Debug;
    };
  }, [
    edition,
    masterRev,
    variant,
    gl,
    camera,
    size.width,
    size.height,
    sharedRef,
    v3PhaseRef,
    onSetV3Phase,
    phase1BaselineRef,
    onSetPhase1Baseline,
    envFlagsRef,
    onSetEnvFlags,
    onSetEnvSolo,
    envParamsRef,
    onTriggerMeteor,
    propModeRef,
    onSetPropMode,
    treeModeRef,
    onSetTreeMode,
    treeTelemetryRef,
    propFlagsRef,
    onSetPropFlags,
    onSetPropSolo,
    propBusRef,
    onSetBenchMode,
    onTriggerLiving,
    getLivingSnapshot,
  ]);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.getElapsedTime();

    if (edition === 'v3') {
      const ls = livingCtrl.update(dt);
      lanternStateRef.current.leftOn = ls.lanterns.leftOn;
      lanternStateRef.current.rightOn = ls.lanterns.rightOn;
      lanternStateRef.current.leftLevel = ls.lanterns.leftLevel;
      lanternStateRef.current.rightLevel = ls.lanterns.rightLevel;
      lanternStateRef.current.leftFlare = ls.lanterns.leftFlare;
      lanternStateRef.current.rightFlare = ls.lanterns.rightFlare;
      signSnowBurstNonceRef.current = ls.signSnowBurstNonce;
    }

    if (benchGlideRemainingRef.current > 0) {
      benchGlideRemainingRef.current = Math.max(0, benchGlideRemainingRef.current - dt);
    }

    const st = sharedRef.current;
    const isBench = benchModeRef.current && !st.preset;

    const tgt = st.preset
      ? PRESET_25D[st.preset]
      : isBench
        ? {
            px: PRESET_25D.bench.px + Math.sin(t * 0.22) * 0.02,
            py: PRESET_25D.bench.py + Math.cos(t * 0.18) * 0.014,
            zoom: PRESET_25D.bench.zoom,
          }
        : {
            px: st.px + Math.sin(t * 0.25) * 0.04,
            py: st.py + Math.cos(t * 0.2) * 0.025,
            zoom: st.zoom,
          };

    const k = st.preset
      ? Math.min(1, dt * 8.5)
      : benchGlideRemainingRef.current > 0 || isBench
        ? Math.min(1, dt * 2.5)
        : Math.min(1, dt * 5.8);
    curPx.current += (tgt.px - curPx.current) * k;
    curPy.current += (tgt.py - curPy.current) * k;
    curZoom.current += (tgt.zoom - curZoom.current) * k;

    const bloomBreath = st.preset ? 0 : bloomChoreoRef.current.cameraBreath;
    const overscan = 1.07 + curZoom.current * 0.16 - bloomBreath * 0.014;
    const bgShiftX = -curPx.current * (variant === 'mobile' ? 14 : 26);
    const bgShiftY = -curPy.current * (variant === 'mobile' ? 10 : 14);
    const fgShiftX = -curPx.current * (variant === 'mobile' ? 28 : 54);
    const fgShiftY = -curPy.current * (variant === 'mobile' ? 18 : 26);

    if (bgLayerRef.current) {
      bgLayerRef.current.style.transform = `translate3d(${bgShiftX.toFixed(2)}px, ${bgShiftY.toFixed(2)}px, 0) scale(${overscan.toFixed(4)})`;
    }
    if (fgLayerRef.current) {
      const fgScale = overscan * 1.015;
      fgLayerRef.current.style.transform = `translate3d(${fgShiftX.toFixed(2)}px, ${fgShiftY.toFixed(2)}px, 0) scale(${fgScale.toFixed(4)})`;
    }

    // Couple 3D camera shift smoothly to mid-depth parallax between bg & fg layers
    const vpAspect = size.width / Math.max(1, size.height);
    const fov = computeCoverFovDeg(nativeFovY, vpAspect, overscan, artAspect);
    const camX = curPx.current * (variant === 'mobile' ? 0.55 : 0.95);
    const camY = -curPy.current * (variant === 'mobile' ? 0.28 : 0.38) + bloomBreath * 0.04;
    camera.position.set(camX, camY, bloomBreath * 0.15);
    camera.lookAt(camX * 0.32, camY * 0.28 + bloomBreath * 0.08, calibration.treeCenter[2]);

    if (camera instanceof THREE.PerspectiveCamera && Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  });

  return null;
}

/**
 * Outdoor V2 — High-Res 2.5D Layered Comparison Edition:
 * - Layer 1 (Back): Lanczos-3 sharpened HD master plate (`outdoor_{desktop,mobile}_hd.webp`, ~430 KB)
 * - Layer 2 (Mid 3D): Transparent Three.js R3F Canvas hosting the full Midnight Glow Particle Christmas Tree,
 *   Snow Contact Glow Proxy, Volumetric Snowfall & Polaroid Gallery
 * - Layer 3 (Front): SHARP-depth-extracted Foreground Parallax Cutout (`outdoor_{desktop,mobile}_fg.webp`)
 *   so the left antique lantern, top framing spruce boughs & bottom-right holly berries naturally occlude the tree!
 */
export function OutdoorV225DScene({
  sceneState,
  appearance,
  config,
  photos,
  audioMetricsRef,
  handDataRef,
  burstQueueRef,
  focusedPhotoId,
  onSelectPhoto,
  onTriggerSkyBurst,
  onGiftOpen,
  soundEnabled = true,
  benchMode = false,
  onBenchModeChange,
  isLite,
  edition = 'v3',
  masterRev: masterRevProp,
}: OutdoorV225DSceneProps) {
  const masterRev = useMemo<OutdoorMasterRevision>(
    () => masterRevProp ?? resolveInitialOutdoorMasterRev(),
    [masterRevProp]
  );
  const assetFolder = getOutdoorAssetFolder(edition, masterRev);
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 720,
  }));

  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const [v3Phase, setV3Phase] = useState<1 | 2 | 3>(() => resolveInitialV3Phase());
  const v3PhaseRef = useRef<1 | 2 | 3>(v3Phase);
  v3PhaseRef.current = v3Phase;
  const phase1Baseline = v3Phase === 1;
  const phase1BaselineRef = useRef(phase1Baseline);
  phase1BaselineRef.current = phase1Baseline;
  const setPhase1Baseline = useCallback((enabled: boolean) => {
    setV3Phase(enabled ? 1 : 3);
  }, []);

  const [envFlags, setEnvFlags] = useState<OutdoorV3EnvFlags>(() => resolveInitialEnvFlags());
  const envFlagsRef = useRef(envFlags);
  envFlagsRef.current = envFlags;
  const envParamsRef = useRef<OutdoorV3EnvParams>(resolveInitialEnvParams());
  const meteorTriggerRef = useRef(0);

  const [propMode, setPropMode] = useState<OutdoorV3PropMode>(() => resolveInitialPropMode());
  const propModeRef = useRef<OutdoorV3PropMode>(propMode);
  propModeRef.current = propMode;

  const [treeMode, setTreeMode] = useState<OutdoorV4TreeMode>(() => resolveInitialTreeMode());
  const treeModeRef = useRef<OutdoorV4TreeMode>(treeMode);
  treeModeRef.current = treeMode;
  const treeTelemetryRef = useRef<OutdoorV4TreeTelemetry>({
    mode: treeMode,
    loaded: treeMode === 'particle',
    loadMs: 0,
    dissolve: 0,
    bulbCount: 0,
    ribbonTurns: 0,
  });
  const freezeTime = useMemo(() => {
    if (typeof window === 'undefined') return null;
    const raw = new URLSearchParams(window.location.search).get('freezeTime');
    if (raw === null) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }, []);

  const [propFlags, setPropFlags] = useState<OutdoorV3PropFlags>(() => resolveInitialPropFlags());
  const propFlagsRef = useRef(propFlags);
  propFlagsRef.current = propFlags;
  // Outdoor V4.1: remove tree-base gift cluster cleanly in Hybrid/Image modes while keeping Snowman, Sled & Particle rollback intact
  const effectivePropFlags = useMemo<OutdoorV3PropFlags>(
    () => (edition === 'v3' && treeMode !== 'particle' ? { ...propFlags, gifts: false } : propFlags),
    [edition, treeMode, propFlags]
  );
  const propBusRef = useRef<OutdoorV3PropTriggerBus | null>(null);
  const lastPropClickTsRef = useRef(0);

  const showEnvDebugPanel = useMemo(
    () => edition === 'v3' && resolveShowEnvDebugPanel(),
    [edition]
  );

  const handleSetPropFlags = useCallback((patch: Partial<OutdoorV3PropFlags>) => {
    setPropFlags((prev) => ({ ...prev, ...patch }));
  }, []);
  const handleSetPropSolo = useCallback((key: OutdoorV3PropKey | 'all' | 'none') => {
    if (key === 'all') {
      setPropFlags({ ...DEFAULT_OUTDOOR_V3_PROP_FLAGS });
      return;
    }
    setPropFlags({
      snowman: key === 'snowman',
      sled: key === 'sled',
      gifts: key === 'gifts',
    });
  }, []);
  const handlePropInteract = useCallback(() => {
    lastPropClickTsRef.current = performance.now();
  }, []);
  const handleGiftOpen = useCallback(
    (ev: OutdoorV3GiftOpenEvent) => {
      onGiftOpen?.(ev);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('outdoor-v3-gift-open', { detail: ev }));
      }
    },
    [onGiftOpen]
  );
  const handleTriggerPropFromPanel = useCallback((target: 'snowman' | 'sled' | number) => {
    const bus = propBusRef.current;
    if (!bus) return;
    if (target === 'snowman') bus.triggerSnowman();
    else if (target === 'sled') bus.triggerSled();
    else bus.triggerGift(target);
  }, []);

  const handleSetEnvFlags = useMemo(
    () => (patch: Partial<OutdoorV3EnvFlags>) => {
      setEnvFlags((prev) => ({ ...prev, ...patch }));
    },
    []
  );
  const handleSetEnvSolo = useMemo(
    () => (key: OutdoorV3EnvEffectKey | 'all' | 'none') => {
      if (key === 'all') {
        setEnvFlags({ ...DEFAULT_OUTDOOR_V3_ENV_FLAGS });
        return;
      }
      const next: OutdoorV3EnvFlags = {
        aurora: false,
        smoke: false,
        snow: false,
        bulbs: false,
        lanterns: false,
        windows: false,
        meteors: false,
      };
      if (key !== 'none') next[key] = true;
      setEnvFlags(next);
    },
    []
  );
  const handleTriggerMeteor = useMemo(
    () => () => {
      meteorTriggerRef.current += 1;
    },
    []
  );

  const isPortrait = viewport.w / Math.max(1, viewport.h) < 0.85;
  const variant: 'desktop' | 'mobile' = isPortrait ? 'mobile' : 'desktop';
  const baseCalibration = getOutdoorCalibration(edition, variant, masterRev);
  const calibration = useMemo(
    () =>
      edition === 'v3' && phase1Baseline
        ? { ...baseCalibration, lowerVolumeBoost: 0 }
        : baseCalibration,
    [edition, phase1Baseline, baseCalibration]
  );

  const isMobileHardware = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth < 768;
  }, []);

  const bgUrl =
    variant === 'mobile'
      ? isLite
        ? `./scenes/${assetFolder}/25d/outdoor_mobile_lite.webp`
        : `./scenes/${assetFolder}/25d/outdoor_mobile_hd.webp`
      : isLite
        ? `./scenes/${assetFolder}/25d/outdoor_desktop_lite.webp`
        : `./scenes/${assetFolder}/25d/outdoor_desktop_hd.webp`;

  const fgUrl =
    variant === 'mobile'
      ? `./scenes/${assetFolder}/25d/outdoor_mobile_fg.webp`
      : `./scenes/${assetFolder}/25d/outdoor_desktop_fg.webp`;

  const bgLayerRef = useRef<HTMLDivElement | null>(null);
  const fgLayerRef = useRef<HTMLDivElement | null>(null);
  const bloomProgressRef = useRef(sceneState === 'BLOOM' ? 1 : 0);
  const bloomChoreoRef = useRef<OutdoorBloomChoreographyState>(
    createInitialBloomChoreography(sceneState)
  );
  const sharedRef = useRef<ParallaxSharedState>({
    px: 0,
    py: 0,
    zoom: 0,
    preset: null,
  });
  const dragStartRef = useRef<{ x: number; y: number; px0: number; py0: number; moved: boolean } | null>(
    null
  );

  // Locked-aspect cover stage geometry matching exact master proportions so bg & fg stay 100% pixel-locked!
  const artAspect = variant === 'mobile' ? 576 / 1024 : 1024 / 576;
  const vpAspect = viewport.w / Math.max(1, viewport.h);
  const stageW = vpAspect >= artAspect ? viewport.w : viewport.h * artAspect;
  const stageH = vpAspect >= artAspect ? viewport.w / artAspect : viewport.h;

  const useBloom = !isLite && !isMobileHardware;

  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const prefersReducedMotion = useMemo(
    () =>
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches),
    []
  );
  const livingCtrl = useMemo(
    () => createOutdoorGaussianLivingController(variant, masterRev),
    [variant, masterRev]
  );
  const lanternStateRef = useRef<OutdoorLanternRuntimeState>({
    leftOn: true,
    rightOn: true,
    leftLevel: 1,
    rightLevel: 1,
    leftFlare: 0,
    rightFlare: 0,
  });
  const [lanternStatusUi, setLanternStatusUi] = useState({ leftOn: true, rightOn: true });
  const signSnowBurstNonceRef = useRef(0);
  const userMeteorRequestRef = useRef<OutdoorUserMeteorRequest | null>(null);
  const lastUserMeteorAtRef = useRef(0);
  const userMeteorCountRef = useRef(0);

  const [hoveredTarget, setHoveredTarget] = useState<OutdoorLivingTargetId | null>(null);
  const hoveredLabelWorldPosRef = useRef<THREE.Vector3 | null>(null);
  const hoverOverlayRef = useRef<HTMLDivElement | null>(null);

  const benchModeRef = useRef(benchMode);
  benchModeRef.current = benchMode;
  const prevBenchModeRef = useRef(benchMode);
  const benchGlideRemainingRef = useRef(0);
  const savedCamBeforeBenchRef = useRef<{ px: number; py: number; zoom: number } | null>(null);

  useEffect(() => {
    const prev = prevBenchModeRef.current;
    prevBenchModeRef.current = benchMode;
    if (prev === benchMode) return;
    if (benchMode) {
      savedCamBeforeBenchRef.current = {
        px: sharedRef.current.px,
        py: sharedRef.current.py,
        zoom: sharedRef.current.zoom,
      };
      sharedRef.current.preset = null;
      benchGlideRemainingRef.current = 1.95;
      setHoveredTarget(null);
      hoveredLabelWorldPosRef.current = null;
      playOutdoorAcousticCue('bench-enter', soundEnabledRef.current);
    } else {
      const saved = savedCamBeforeBenchRef.current;
      savedCamBeforeBenchRef.current = null;
      sharedRef.current.preset = null;
      sharedRef.current.px = saved?.px ?? 0;
      sharedRef.current.py = saved?.py ?? 0;
      sharedRef.current.zoom = saved?.zoom ?? 0;
      benchGlideRemainingRef.current = 1.85;
      playOutdoorAcousticCue('bench-exit', soundEnabledRef.current);
    }
  }, [benchMode]);

  useEffect(() => {
    if (sceneState === 'BLOOM') {
      setHoveredTarget(null);
      hoveredLabelWorldPosRef.current = null;
    }
  }, [sceneState]);

  useEffect(() => {
    setLanternStatusUi({ leftOn: true, rightOn: true });
    lanternStateRef.current = {
      leftOn: true,
      rightOn: true,
      leftLevel: 1,
      rightLevel: 1,
      leftFlare: 0,
      rightFlare: 0,
    };
  }, [variant]);

  const handleSetBenchMode = useCallback(
    (active: boolean) => {
      if (active && sceneState === 'BLOOM') return;
      onBenchModeChange?.(active);
    },
    [onBenchModeChange, sceneState]
  );

  const handleHoverTargetChange = useCallback(
    (target: OutdoorLivingTargetId | null, labelPos?: [number, number, number]) => {
      if (isMobileHardware || sceneState === 'BLOOM') {
        setHoveredTarget(null);
        hoveredLabelWorldPosRef.current = null;
        return;
      }
      setHoveredTarget(target);
      hoveredLabelWorldPosRef.current =
        target && labelPos ? new THREE.Vector3(labelPos[0], labelPos[1], labelPos[2]) : null;
    },
    [isMobileHardware, sceneState]
  );

  const triggerShootingStar = useCallback((nx: number, ny: number): boolean => {
    const now = performance.now();
    if (now - lastUserMeteorAtRef.current < 950) return false;
    lastUserMeteorAtRef.current = now;
    userMeteorCountRef.current += 1;
    const nonce = userMeteorCountRef.current;
    userMeteorRequestRef.current = { nonce, nx, ny };
    playOutdoorAcousticCue('shooting-star', soundEnabledRef.current, 0.95 + (nonce % 3) * 0.04);
    return true;
  }, []);

  const handleLivingHit = useCallback(
    (target: 'lantern-left' | 'lantern-right' | 'sign' | 'bench') => {
      lastPropClickTsRef.current = performance.now();
      if (sceneState === 'BLOOM') return;
      if (target === 'lantern-left') {
        const nextOn = livingCtrl.toggleLantern('left', soundEnabledRef.current, prefersReducedMotion);
        setLanternStatusUi((prev) => ({ ...prev, leftOn: nextOn }));
      } else if (target === 'lantern-right') {
        const nextOn = livingCtrl.toggleLantern('right', soundEnabledRef.current, prefersReducedMotion);
        setLanternStatusUi((prev) => ({ ...prev, rightOn: nextOn }));
      } else if (target === 'sign') {
        livingCtrl.triggerSign(soundEnabledRef.current, prefersReducedMotion);
      } else if (target === 'bench') {
        handleSetBenchMode(!benchModeRef.current);
      }
    },
    [livingCtrl, prefersReducedMotion, sceneState, handleSetBenchMode]
  );

  const handleTriggerLiving = useCallback(
    (id: OutdoorLivingTriggerId, opts?: { nx?: number; ny?: number }): boolean => {
      if (id === 'snowman') {
        propBusRef.current?.triggerSnowman();
        return true;
      }
      if (id === 'sled') {
        propBusRef.current?.triggerSled();
        return true;
      }
      if (id === 'shooting-star') {
        return triggerShootingStar(opts?.nx ?? 0.36, opts?.ny ?? 0.22);
      }
      handleLivingHit(id);
      return true;
    },
    [handleLivingHit, triggerShootingStar]
  );

  const getLivingSnapshot = useCallback(
    () => ({
      benchMode: benchModeRef.current,
      hoveredTarget,
      userMeteorCount: userMeteorCountRef.current,
      ...livingCtrl.getSnapshot(),
      props: propBusRef.current?.getTelemetry() ?? null,
    }),
    [hoveredTarget, livingCtrl]
  );

  const hoveredMeta = hoveredTarget ? OUTDOOR_LIVING_META[hoveredTarget] : null;
  const hoveredHint = useMemo(() => {
    if (!hoveredTarget || !hoveredMeta) return '';
    if (hoveredTarget === 'lantern-left') {
      return lanternStatusUi.leftOn ? '轻触熄灭灯火' : '轻触重新点亮';
    }
    if (hoveredTarget === 'lantern-right') {
      return lanternStatusUi.rightOn ? '轻触熄灭灯火' : '轻触重新点亮';
    }
    if (hoveredTarget === 'bench') {
      return benchMode ? '退出静谧观赏' : hoveredMeta.hintZh;
    }
    return hoveredMeta.hintZh;
  }, [hoveredTarget, hoveredMeta, lanternStatusUi.leftOn, lanternStatusUi.rightOn, benchMode]);

  return (
    <div
      className="w-full h-full relative overflow-hidden select-none touch-none"
      style={{
        backgroundColor: '#050b18',
        cursor: hoveredTarget ? 'pointer' : undefined,
      }}
      data-outdoor-engine={edition === 'v3' ? 'v3-2.5d' : 'v2-2.5d'}
      data-outdoor-edition={edition}
      data-outdoor-master={masterRev}
      data-outdoor-variant={variant}
      data-outdoor-bench-mode={benchMode ? 'true' : 'false'}
      onPointerDown={(e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        sharedRef.current.preset = null;
        dragStartRef.current = {
          x: e.clientX,
          y: e.clientY,
          px0: sharedRef.current.px,
          py0: sharedRef.current.py,
          moved: false,
        };
      }}
      onPointerMove={(e) => {
        const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
        const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
        const st = dragStartRef.current;
        if (st) {
          const dx = e.clientX - st.x;
          const dy = e.clientY - st.y;
          if (Math.hypot(dx, dy) > 5) st.moved = true;
          sharedRef.current.px = THREE.MathUtils.clamp(st.px0 - dx / 300, -1, 1);
          sharedRef.current.py = THREE.MathUtils.clamp(st.py0 - dy / 300, -1, 1);
        } else if (e.pointerType !== 'touch') {
          sharedRef.current.px = THREE.MathUtils.clamp(nx * 0.48, -0.55, 0.55);
          sharedRef.current.py = THREE.MathUtils.clamp(ny * 0.38, -0.45, 0.45);
        }
      }}
      onPointerUp={(e) => {
        const st = dragStartRef.current;
        dragStartRef.current = null;
        if (!st || st.moved) return;
        if (performance.now() - lastPropClickTsRef.current < 160) return;
        if (focusedPhotoId) {
          onSelectPhoto(null);
          return;
        }
        if (handDataRef.current.isPresent && handDataRef.current.gesture !== 'IDLE') return;
        const nx = e.clientX / Math.max(1, window.innerWidth);
        const ny = e.clientY / Math.max(1, window.innerHeight);
        if (edition === 'v3' && !phase1Baseline && sceneState !== 'BLOOM') {
          if (ny <= getOutdoorLivingProfile(variant, masterRev).skyMaxScreenV) {
            triggerShootingStar(nx, ny);
          }
          return;
        }
        onTriggerSkyBurst(nx, ny);
      }}
      onPointerCancel={() => {
        dragStartRef.current = null;
      }}
      onWheel={(e) => {
        sharedRef.current.preset = null;
        sharedRef.current.zoom = THREE.MathUtils.clamp(
          sharedRef.current.zoom - e.deltaY * 0.0008,
          0,
          1
        );
      }}
    >
      {/* Layer 1: High-Res Background Master Plate */}
      <div
        ref={bgLayerRef}
        className="pointer-events-none absolute left-1/2 top-1/2 will-change-transform"
        style={{
          width: `${stageW}px`,
          height: `${stageH}px`,
          marginLeft: `${-stageW * 0.5}px`,
          marginTop: `${-stageH * 0.5}px`,
          transform: 'translate3d(0px, 0px, 0) scale(1.07)',
          zIndex: 1,
        }}
      >
        <img
          src={bgUrl}
          alt="Midnight Glow Outdoor Clearing"
          className="w-full h-full object-fill"
          draggable={false}
          decoding="async"
          fetchPriority="high"
        />
      </div>

      {/* Layer 2: Transparent Real-Time 3D Canvas Hosting Midnight Glow Particle Tree & Snowfall */}
      <div className="absolute inset-0" style={{ zIndex: 2 }}>
        <Canvas
          camera={{
            position: [0, 0, 0],
            fov: variant === 'mobile' ? 64.299 : 38.94,
            near: 0.1,
            far: 650,
          }}
          gl={{
            alpha: true,
            antialias: !useBloom,
            toneMapping: THREE.NoToneMapping,
            outputColorSpace: THREE.SRGBColorSpace,
            powerPreference: 'high-performance',
          }}
          dpr={isLite ? [1, 1.25] : [1, 1.75]}
        >
          <ambientLight intensity={0.44} color="#b8d0f2" />
          <directionalLight position={[-10, 14, -8]} intensity={0.95} color="#9bc0f0" />
          <pointLight position={[2, 2, -10]} intensity={8.5} distance={24} decay={2} color="#f6d194" />

          <Environment resolution={128}>
            <group>
              <Lightformer intensity={2.2} position={[0, 4, 8]} scale={[10, 6, 1]} color="#f2cf94" />
              <Lightformer
                intensity={1.1}
                position={[-8, 5, -6]}
                rotation-y={Math.PI / 3}
                scale={[8, 6, 1]}
                color="#7ba3dc"
              />
            </group>
          </Environment>

          <Synced25DCamera
            edition={edition}
            masterRev={masterRev}
            variant={variant}
            sharedRef={sharedRef}
            bloomChoreoRef={bloomChoreoRef}
            bgLayerRef={bgLayerRef}
            fgLayerRef={fgLayerRef}
            v3PhaseRef={v3PhaseRef}
            onSetV3Phase={setV3Phase}
            phase1BaselineRef={phase1BaselineRef}
            onSetPhase1Baseline={setPhase1Baseline}
            envFlagsRef={envFlagsRef}
            onSetEnvFlags={handleSetEnvFlags}
            onSetEnvSolo={handleSetEnvSolo}
            envParamsRef={envParamsRef}
            onTriggerMeteor={handleTriggerMeteor}
            propModeRef={propModeRef}
            onSetPropMode={setPropMode}
            treeModeRef={treeModeRef}
            onSetTreeMode={setTreeMode}
            treeTelemetryRef={treeTelemetryRef}
            propFlagsRef={propFlagsRef}
            onSetPropFlags={handleSetPropFlags}
            onSetPropSolo={handleSetPropSolo}
            propBusRef={propBusRef}
            livingCtrl={livingCtrl}
            lanternStateRef={lanternStateRef}
            signSnowBurstNonceRef={signSnowBurstNonceRef}
            benchModeRef={benchModeRef}
            benchGlideRemainingRef={benchGlideRemainingRef}
            onSetBenchMode={handleSetBenchMode}
            onTriggerLiving={handleTriggerLiving}
            getLivingSnapshot={getLivingSnapshot}
          />

          <OutdoorV2ParticleTreeAssembly
            sceneState={sceneState}
            bloomProgressRef={bloomProgressRef}
            bloomChoreoRef={bloomChoreoRef}
            calibration={calibration}
            appearance={appearance}
            config={config}
            photos={photos}
            audioMetricsRef={audioMetricsRef}
            handDataRef={handDataRef}
            focusedPhotoId={focusedPhotoId}
            onSelectPhoto={onSelectPhoto}
            useBloomComposer={useBloom}
            isLite={isLite}
            hideProceduralGifts={edition === 'v3' && (treeMode !== 'particle' || (v3Phase >= 3 && propFlags.gifts))}
            treeMode={edition === 'v3' ? treeMode : 'particle'}
          />

          {edition === 'v3' && treeMode !== 'particle' && (
            <Suspense fallback={null}>
              <OutdoorV4HybridSpruce
                mode={treeMode}
                variant={variant}
                calibration={calibration}
                bloomChoreoRef={bloomChoreoRef}
                useBloomComposer={useBloom}
                isLite={isLite}
                freezeTime={freezeTime}
                telemetryRef={treeTelemetryRef}
              />
            </Suspense>
          )}

          {edition === 'v3' && v3Phase >= 3 && (
            <Suspense fallback={null}>
              {propMode === 'layered' ? (
                <OutdoorV3LayeredProps
                  variant={variant}
                  masterRev={masterRev}
                  calibration={calibration}
                  bloomChoreoRef={bloomChoreoRef}
                  propFlags={effectivePropFlags}
                  useBloomComposer={useBloom}
                  enableFgDepthOccluder={false}
                  soundEnabled={soundEnabled}
                  onPropInteract={handlePropInteract}
                  onHoverTargetChange={handleHoverTargetChange}
                  propBusRef={propBusRef}
                />
              ) : (
                <OutdoorV3InteractiveProps
                  variant={variant}
                  calibration={calibration}
                  bloomChoreoRef={bloomChoreoRef}
                  propFlags={effectivePropFlags}
                  useBloomComposer={useBloom}
                  onPropInteract={handlePropInteract}
                  onGiftOpen={handleGiftOpen}
                  propBusRef={propBusRef}
                />
              )}
            </Suspense>
          )}

          {edition === 'v3' && !phase1Baseline && sceneState !== 'BLOOM' && (
            <OutdoorV5LivingEffects
              variant={variant}
              masterRev={masterRev}
              groundNormal={calibration.groundNormal}
              is25D={true}
              useBloomComposer={useBloom}
              lanternStateRef={lanternStateRef}
              signSnowBurstNonceRef={signSnowBurstNonceRef}
              hoveredLabelWorldPosRef={hoveredLabelWorldPosRef}
              hoverOverlayRef={hoverOverlayRef}
              onInteractHit={handleLivingHit}
              onHoverTargetChange={handleHoverTargetChange}
            />
          )}

          {edition === 'v3' && !phase1Baseline ? (
            <OutdoorV3Environment
              variant={variant}
              masterRev={masterRev}
              calibration={calibration}
              bloomChoreoRef={bloomChoreoRef}
              envFlags={envFlags}
              envParamsRef={envParamsRef}
              meteorTriggerRef={meteorTriggerRef}
              lanternStateRef={lanternStateRef}
              userMeteorRequestRef={userMeteorRequestRef}
              useBloomComposer={useBloom}
              isLite={isLite}
            />
          ) : (
            <OutdoorV2Snowfall calibration={calibration} isLite={isLite} />
          )}
          <SnowBurstSystem
            burstQueueRef={burstQueueRef}
            primaryColor={appearance.ui.ivory}
            accentColor={config.accentColor}
            isLite={isLite}
          />

          {useBloom && (
            <EffectComposer enableNormalPass={false} multisampling={0}>
              <Bloom luminanceThreshold={0.96} mipmapBlur intensity={0.46} radius={0.54} />
            </EffectComposer>
          )}
        </Canvas>
      </div>

      {showEnvDebugPanel && (
        <OutdoorV3EnvDebugPanel
          v3Phase={v3Phase}
          onSetV3Phase={setV3Phase}
          phase1Baseline={phase1Baseline}
          onTogglePhase1Baseline={setPhase1Baseline}
          envFlags={envFlags}
          onSetEnvFlags={handleSetEnvFlags}
          onSetEnvSolo={handleSetEnvSolo}
          envParamsRef={envParamsRef}
          onTriggerMeteor={handleTriggerMeteor}
          treeMode={treeMode}
          onSetTreeMode={setTreeMode}
          propMode={propMode}
          onSetPropMode={setPropMode}
          propFlags={propFlags}
          onSetPropFlags={handleSetPropFlags}
          onTriggerProp={handleTriggerPropFromPanel}
        />
      )}

      {/* Layer 3: SHARP-Depth-Extracted Foreground Parallax Occlusion Cutout (Lantern, Top Boughs, Frosted Berries) */}
      <div
        ref={fgLayerRef}
        className="pointer-events-none absolute left-1/2 top-1/2 will-change-transform"
        style={{
          width: `${stageW}px`,
          height: `${stageH}px`,
          marginLeft: `${-stageW * 0.5}px`,
          marginTop: `${-stageH * 0.5}px`,
          transform: 'translate3d(0px, 0px, 0) scale(1.086)',
          zIndex: 3,
        }}
        aria-hidden="true"
      >
        <img
          src={fgUrl}
          alt=""
          className="w-full h-full object-fill"
          draggable={false}
          decoding="async"
        />
      </div>

      {/* Whisper-soft editorial hover label (desktop pointer hover only) */}
      <div
        ref={hoverOverlayRef}
        className="pointer-events-none fixed left-0 top-0 z-20 transition-opacity duration-200 will-change-transform"
        style={{ opacity: 0, transform: 'translate3d(-9999px, -9999px, 0)' }}
        aria-hidden="true"
      >
        {hoveredMeta && (
          <div
            className="flex items-center gap-2 px-3 py-1.5 rounded-full border backdrop-blur-md shadow-[0_8px_28px_rgba(3,8,20,0.58)] whitespace-nowrap"
            style={{
              background: 'rgba(8, 16, 32, 0.72)',
              borderColor: 'rgba(232, 208, 158, 0.34)',
            }}
          >
            <span
              className="w-1.5 h-1.5 rotate-45 shrink-0"
              style={{
                backgroundColor: hoveredMeta.accentHex,
                boxShadow: `0 0 8px ${hoveredMeta.accentHex}`,
              }}
            />
            <span className="text-[11.5px] tracking-[0.12em] text-[#F7EEDB]">
              {hoveredMeta.labelZh}
            </span>
            <span className="w-px h-2.5 bg-white/20" />
            <span className="text-[10.5px] tracking-[0.06em] text-[#E6D1A5]/85">
              {hoveredHint}
            </span>
          </div>
        )}
      </div>

      {/* Whisper-soft bottom readability feather matching Gaussian edition */}
      <div
        className={`pointer-events-none absolute inset-x-0 bottom-0 h-28 transition-opacity duration-700 ${
          benchMode ? 'opacity-20' : 'opacity-100'
        }`}
        style={{
          zIndex: 4,
          background:
            'linear-gradient(to top, rgba(4, 10, 22, 0.56) 0%, rgba(4, 10, 22, 0.18) 54%, transparent 100%)',
        }}
        aria-hidden="true"
      />
    </div>
  );
}
