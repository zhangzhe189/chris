import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
import * as THREE from 'three';
import { SparkRenderer, SplatFileType, SplatMesh } from '@sparkjsdev/spark';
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
  getOutdoorCalibration,
  type OutdoorEdition,
  type OutdoorV2TreeCalibration,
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
  type OutdoorV3EnvEffectKey,
  type OutdoorV3EnvFlags,
  type OutdoorV3EnvParams,
} from './OutdoorV3Environment';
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

interface OutdoorV2GaussianSceneProps {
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
  onFallbackTo25D?: () => void;
  onGiftOpen?: (event: OutdoorV3GiftOpenEvent) => void;
  isLite: boolean;
  edition?: OutdoorEdition;
}

interface OutdoorGaussianMeta {
  variant: 'desktop' | 'mobile';
  inputSize: [number, number];
  focalLengthPx: number;
  fovYDeg: number;
  numGaussians: number;
  spzSizeMB: number;
  assetPath: string;
}

const DEFAULT_OUTDOOR_META: Record<
  OutdoorEdition,
  Record<'desktop' | 'mobile', OutdoorGaussianMeta>
> = {
  v3: {
    desktop: {
      variant: 'desktop',
      inputSize: [1024, 576],
      focalLengthPx: 814.635,
      fovYDeg: 38.94,
      numGaussians: 1020000,
      spzSizeMB: 14.72,
      assetPath: './scenes/outdoor_v3/gaussian/outdoor_v3_desktop_sharp.spz',
    },
    mobile: {
      variant: 'mobile',
      inputSize: [576, 1024],
      focalLengthPx: 814.635,
      fovYDeg: 64.299,
      numGaussians: 880000,
      spzSizeMB: 12.45,
      assetPath: './scenes/outdoor_v3/gaussian/outdoor_v3_mobile_sharp.spz',
    },
  },
  v2: {
    desktop: {
      variant: 'desktop',
      inputSize: [1024, 576],
      focalLengthPx: 814.635,
      fovYDeg: 38.94,
      numGaussians: 980000,
      spzSizeMB: 14.34,
      assetPath: './scenes/outdoor_v2/gaussian/outdoor_v2_desktop_sharp.spz',
    },
    mobile: {
      variant: 'mobile',
      inputSize: [576, 1024],
      focalLengthPx: 814.635,
      fovYDeg: 64.299,
      numGaussians: 760000,
      spzSizeMB: 10.84,
      assetPath: './scenes/outdoor_v2/gaussian/outdoor_v2_mobile_sharp.spz',
    },
  },
};

export type OutdoorV2ViewPreset = 'hero' | 'left' | 'right' | 'zoom' | 'cabin';

interface CameraOffsetPose {
  pos: [number, number, number];
  lookOffset: [number, number, number];
  overscan: number;
}

const V3_DESKTOP_VIEW_POSES: Record<OutdoorV2ViewPreset, CameraOffsetPose> = {
  hero: { pos: [0, 0, 0], lookOffset: [0, 0, 0], overscan: 1.07 },
  // Left orbit inside SHARP artifact-free depth cone (rich parallax across logs, lantern, bench & tree)
  left: { pos: [-0.66, 0.1, -0.14], lookOffset: [0.32, -0.04, 0], overscan: 1.11 },
  // Right orbit emphasizing Merry Christmas sign, stone path, cabin facade & right pine depth
  right: { pos: [0.68, 0.1, -0.14], lookOffset: [-0.28, -0.04, 0], overscan: 1.11 },
  // Push-in toward the left-of-center stardust tree clearing & grounded snow gifts
  zoom: { pos: [-0.52, -0.2, -2.15], lookOffset: [-1.1, -0.12, 0], overscan: 1.08 },
  // Rightward look-in inspecting the Vintage Noel cabin porch steps, windows & attic dormer
  cabin: { pos: [0.62, 0.14, -1.85], lookOffset: [2.65, -0.04, 0], overscan: 1.1 },
};

const V3_MOBILE_VIEW_POSES: Record<OutdoorV2ViewPreset, CameraOffsetPose> = {
  hero: { pos: [0, 0, 0], lookOffset: [0, 0, 0], overscan: 1.06 },
  left: { pos: [-0.44, 0.08, -0.1], lookOffset: [0.18, -0.04, 0], overscan: 1.1 },
  right: { pos: [0.46, 0.08, -0.1], lookOffset: [-0.18, -0.04, 0], overscan: 1.1 },
  zoom: { pos: [-0.36, -0.16, -1.75], lookOffset: [-0.65, -0.12, 0], overscan: 1.08 },
  cabin: { pos: [0.44, 0.12, -1.55], lookOffset: [1.85, -0.04, 0], overscan: 1.1 },
};

const V2_DESKTOP_VIEW_POSES: Record<OutdoorV2ViewPreset, CameraOffsetPose> = {
  hero: { pos: [0, 0, 0], lookOffset: [0, 0, 0], overscan: 1.07 },
  // Left-side pan/orbit kept inside SHARP's artifact-free depth cone (rich 3D lantern parallax, zero fence disocclusion!)
  left: { pos: [-0.74, 0.12, -0.18], lookOffset: [0.28, -0.04, 0], overscan: 1.11 },
  // Right-side pan/orbit emphasizing the Vintage Noel cabin, snow depth & right frosted berries
  right: { pos: [0.84, 0.12, -0.15], lookOffset: [-0.28, -0.04, 0], overscan: 1.11 },
  // Cinematic push-in closer to the particle Christmas tree in the snowy clearing
  zoom: { pos: [0, -0.2, -2.5], lookOffset: [0, -0.08, 0], overscan: 1.06 },
  // Rightward look-in inspecting cabin windows, chimney smoke & lantern fence fidelity
  cabin: { pos: [0.76, 0.16, -2.2], lookOffset: [3.2, 0.05, 0], overscan: 1.10 },
};

const V2_MOBILE_VIEW_POSES: Record<OutdoorV2ViewPreset, CameraOffsetPose> = {
  hero: { pos: [0, 0, 0], lookOffset: [0, 0, 0], overscan: 1.06 },
  left: { pos: [-0.52, 0.10, -0.12], lookOffset: [0.18, -0.04, 0], overscan: 1.10 },
  right: { pos: [0.56, 0.10, -0.12], lookOffset: [-0.18, -0.04, 0], overscan: 1.10 },
  zoom: { pos: [0, -0.16, -1.95], lookOffset: [0, -0.1, 0], overscan: 1.05 },
  cabin: { pos: [0.52, 0.15, -1.7], lookOffset: [1.85, 0.15, 0], overscan: 1.09 },
};

async function fetchBinaryWithProgress(
  url: string,
  signal: AbortSignal,
  fallbackTotalBytes: number,
  onRatio: (r: number) => void
): Promise<Uint8Array> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status} loading ${url}`);
  const lenHeader = Number(res.headers.get('content-length') || 0);
  const totalBytes = lenHeader > 0 ? lenHeader : fallbackTotalBytes;
  if (!res.body) {
    const buf = await res.arrayBuffer();
    onRatio(1);
    return new Uint8Array(buf);
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      loaded += value.byteLength;
      if (totalBytes > 0) onRatio(Math.min(0.99, loaded / totalBytes));
    }
  }
  const merged = new Uint8Array(loaded);
  let offset = 0;
  for (const ch of chunks) {
    merged.set(ch, offset);
    offset += ch.byteLength;
  }
  onRatio(1);
  return merged;
}

interface SparkGaussianStageProps {
  edition: OutdoorEdition;
  variant: 'desktop' | 'mobile';
  calibration: OutdoorV2TreeCalibration;
  isMobileHardware: boolean;
  useBloomComposer: boolean;
  bloomChoreoRef: MutableRefObject<OutdoorBloomChoreographyState>;
  onProgress: (ratio: number) => void;
  onReady: (meta: OutdoorGaussianMeta) => void;
  onError: () => void;
  onSetShowTree: (show: boolean) => void;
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
  dragStateRef: MutableRefObject<{
    yaw: number;
    pitch: number;
    zoom: number;
    pointerX: number;
    pointerY: number;
    presetOverride: OutdoorV2ViewPreset | null;
  }>;
}

/**
 * Mounts SparkRenderer + Apple SHARP SplatMesh directly inside the shared R3F Three.js Scene
 * so the real-time Midnight Glow particle tree and 3D Gaussians share ONE exact camera,
 * coordinate system, and WebGL depth buffer (enabling automatic 3D foreground occlusion!).
 */
function SparkGaussianStage({
  edition,
  variant,
  calibration,
  isMobileHardware,
  useBloomComposer,
  bloomChoreoRef,
  onProgress,
  onReady,
  onError,
  onSetShowTree,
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
  dragStateRef,
}: SparkGaussianStageProps) {
  const { gl, scene, camera, size } = useThree();
  const metaRef = useRef<OutdoorGaussianMeta>(DEFAULT_OUTDOOR_META[edition][variant]);
  const sparkRef = useRef<SparkRenderer | null>(null);
  const sparkSortCountRef = useRef(0);
  const readyRef = useRef(false);
  const loadMetricsRef = useRef<{ fetchMs: number; initMs: number; totalMs: number }>({
    fetchMs: 0,
    initMs: 0,
    totalMs: 0,
  });

  // Smooth camera state
  const camCurPos = useRef(new THREE.Vector3(0, 0, 0));
  const camCurLook = useRef(new THREE.Vector3(0, 0, calibration.treeCenter[2]));
  const camCurFov = useRef(DEFAULT_OUTDOOR_META[edition][variant].fovYDeg);
  const tmpTargetPos = useMemo(() => new THREE.Vector3(), []);
  const tmpTargetLook = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => {
    let disposed = false;
    const abortCtrl = new AbortController();
    const defaultMeta = DEFAULT_OUTDOOR_META[edition][variant];
    metaRef.current = defaultMeta;
    readyRef.current = false;
    const tLoadStart = performance.now();

    const spark = new SparkRenderer({
      renderer: gl,
      maxStdDev: isMobileHardware ? Math.sqrt(6.6) : Math.sqrt(7.2),
      minAlpha: isMobileHardware ? 2 / 255 : 1 / 255,
      maxPixelRadius: isMobileHardware ? 256 : 384,
      clipXY: isMobileHardware ? 1.18 : 1.3,
      view: {
        sortRadial: true,
        // Higher sortDistance prevents idle micro-sway WASM re-sorting while keeping drag orbit crisp
        sortDistance: isMobileHardware ? 0.10 : 0.065,
      },
    });
    // Match linear HDR render target when EffectComposer is active, or direct sRGB canvas when off
    spark.defaultView.encodeLinear = useBloomComposer;
    // Render Gaussians right AFTER opaque/depth-writing tree geometry (renderOrder=0) so foreground splats
    // (lantern, top spruce boughs, frosted berries) naturally occlude the particle tree via hardware depth test!
    spark.renderOrder = 3;
    sparkRef.current = spark;
    scene.add(spark);

    // Non-invasive sort counter for thermal/performance telemetry
    const defaultViewAny = spark.defaultView as unknown as {
      driveSort?: (...args: unknown[]) => unknown;
    };
    if (typeof defaultViewAny?.driveSort === 'function') {
      const origDriveSort = defaultViewAny.driveSort.bind(defaultViewAny);
      defaultViewAny.driveSort = (...args: unknown[]) => {
        sparkSortCountRef.current += 1;
        return origDriveSort(...args);
      };
    }

    let splatMesh: SplatMesh | null = null;

    (async () => {
      try {
        const metaUrl = `./scenes/outdoor_${edition}/gaussian/outdoor_${edition}_${variant}_meta.json`;
        const metaRes = await fetch(metaUrl, { signal: abortCtrl.signal });
        const meta: OutdoorGaussianMeta = metaRes.ok
          ? { ...defaultMeta, ...(await metaRes.json()) }
          : defaultMeta;
        if (disposed) return;
        metaRef.current = meta;

        const spzBytes = await fetchBinaryWithProgress(
          meta.assetPath,
          abortCtrl.signal,
          Math.round((meta.spzSizeMB || 12) * 1024 * 1024),
          (r) => {
            if (!disposed) onProgress(r);
          }
        );
        if (disposed) return;
        const tFetchEnd = performance.now();

        splatMesh = new SplatMesh({
          fileBytes: spzBytes,
          fileType: SplatFileType.SPZ,
        });
        // Apple SHARP outputs OpenCV coordinates (+X right, +Y down, +Z forward);
        // rotating 180° around X maps cleanly to Three.js (+X right, +Y up, -Z forward)!
        splatMesh.rotation.x = Math.PI;
        scene.add(splatMesh);

        await splatMesh.initialized;
        if (disposed) return;
        const tInitEnd = performance.now();
        loadMetricsRef.current = {
          fetchMs: Math.round(tFetchEnd - tLoadStart),
          initMs: Math.round(tInitEnd - tFetchEnd),
          totalMs: Math.round(tInitEnd - tLoadStart),
        };

        readyRef.current = true;
        onReady(meta);
      } catch (err) {
        if (!disposed && !abortCtrl.signal.aborted) {
          console.error(`[Outdoor${edition.toUpperCase()}Gaussian] Failed to load SPZ:`, err);
          onError();
        }
      }
    })();

    return () => {
      disposed = true;
      abortCtrl.abort();
      if (splatMesh) {
        scene.remove(splatMesh);
        splatMesh.dispose();
      }
      scene.remove(spark);
      if (sparkRef.current === spark) sparkRef.current = null;
      spark.geometry?.dispose();
      if (Array.isArray(spark.material)) {
        spark.material.forEach((m) => m.dispose());
      } else {
        spark.material?.dispose();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl, scene, edition, variant, isMobileHardware, useBloomComposer]);

  // Expose lightweight visual QA & telemetry handle
  useEffect(() => {
    const engineId = edition === 'v3' ? 'v3-gaussian' : 'v2-gaussian';
    const handle = {
      engine: engineId,
      edition,
      variant,
      isReady: () => readyRef.current,
      setShowTree: (show: boolean) => {
        onSetShowTree(show);
      },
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
      setPreset: (preset: OutdoorV2ViewPreset) => {
        dragStateRef.current.presetOverride = preset;
        dragStateRef.current.yaw = 0;
        dragStateRef.current.pitch = 0;
        dragStateRef.current.zoom = 0;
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
      setDepthOcclusion: (opts: { sparkDepthTest?: boolean; treeDepthTest?: boolean }) => {
        const spark = sparkRef.current;
        if (spark && typeof opts.sparkDepthTest === 'boolean') {
          const mats = Array.isArray(spark.material) ? spark.material : [spark.material];
          mats.forEach((m) => {
            if (m) {
              m.depthTest = opts.sparkDepthTest!;
              m.needsUpdate = true;
            }
          });
        }
        if (typeof opts.treeDepthTest === 'boolean') {
          scene.traverse((obj) => {
            if (obj instanceof THREE.Points || obj.name === 'StardustLightStreams') {
              const mat = (obj as THREE.Points).material;
              if (mat && !Array.isArray(mat)) {
                mat.depthTest = opts.treeDepthTest!;
                mat.needsUpdate = true;
              }
            }
          });
        }
      },
      getStats: () => ({
        engine: engineId,
        edition,
        variant,
        ready: readyRef.current,
        v3Phase: v3PhaseRef.current,
        phase1Baseline: phase1BaselineRef.current,
        propMode: propModeRef.current,
        treeMode: treeModeRef.current,
        envFlags: { ...envFlagsRef.current },
        propFlags: { ...propFlagsRef.current },
        numGaussians: metaRef.current.numGaussians,
        spzSizeMB: metaRef.current.spzSizeMB,
        loadMetrics: loadMetricsRef.current,
        sparkSortCount: sparkSortCountRef.current,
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
    variant,
    gl,
    camera,
    size.width,
    size.height,
    dragStateRef,
    onSetShowTree,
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
  ]);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.getElapsedTime();
    const meta = metaRef.current;
    const artAspect = meta.inputSize[0] / Math.max(1, meta.inputSize[1]);
    const vpAspect = size.width / Math.max(1, size.height);

    const ds = dragStateRef.current;
    const presets =
      edition === 'v3'
        ? variant === 'mobile'
          ? V3_MOBILE_VIEW_POSES
          : V3_DESKTOP_VIEW_POSES
        : variant === 'mobile'
          ? V2_MOBILE_VIEW_POSES
          : V2_DESKTOP_VIEW_POSES;
    const pose = presets[ds.presetOverride ?? 'hero'];

    // Clamped 3D spatial exploration strictly inside SHARP's artifact-free depth cone
    const maxPanX =
      edition === 'v3'
        ? variant === 'mobile'
          ? 0.48
          : 0.72
        : variant === 'mobile'
          ? 0.56
          : 0.85;
    const maxPanY =
      edition === 'v3'
        ? variant === 'mobile'
          ? 0.3
          : 0.36
        : variant === 'mobile'
          ? 0.34
          : 0.44;
    const maxZoomIn = edition === 'v3' ? (variant === 'mobile' ? -1.85 : -2.35) : -2.85;
    const idleX = ds.presetOverride ? 0 : Math.sin(t * 0.24) * 0.05;
    const idleY = ds.presetOverride ? 0 : Math.cos(t * 0.19) * 0.028;
    // Restrained spatial camera breath during Bloom Galaxy (strictly inside SHARP depth cone; off during QA presets)
    const bloomBreath = ds.presetOverride ? 0 : bloomChoreoRef.current.cameraBreath;

    const tx = THREE.MathUtils.clamp(
      pose.pos[0] + ds.yaw * maxPanX + ds.pointerX * (variant === 'mobile' ? 0.12 : 0.22) + idleX,
      -maxPanX * 1.05,
      maxPanX * 1.05
    );
    const ty = THREE.MathUtils.clamp(
      pose.pos[1] + ds.pitch * maxPanY - ds.pointerY * (variant === 'mobile' ? 0.07 : 0.14) + idleY + bloomBreath * 0.04,
      -maxPanY,
      maxPanY * 1.1
    );
    const tz = THREE.MathUtils.clamp(
      pose.pos[2] - ds.zoom * (edition === 'v3' ? 2.1 : 2.6) + bloomBreath * 0.16,
      maxZoomIn,
      0.18
    );

    tmpTargetPos.set(tx, ty, tz);

    // Pivot cleanly around the courtyard clearing depth so orbiting reveals crisp foreground/midground 3D parallax
    const pivotZ = calibration.treeCenter[2];
    tmpTargetLook.set(
      pose.lookOffset[0] + ds.yaw * 0.42,
      pose.lookOffset[1] + ds.pitch * 0.32 + bloomBreath * 0.08,
      pivotZ + pose.lookOffset[2]
    );

    const baseOverscan = pose.overscan + (Math.abs(ds.yaw) * 0.05 + Math.abs(ds.pitch) * 0.03);
    const targetFov = computeCoverFovDeg(meta.fovYDeg, vpAspect, baseOverscan, artAspect);

    const k = ds.presetOverride ? Math.min(1, dt * 8.5) : Math.min(1, dt * 5.2);
    camCurPos.current.lerp(tmpTargetPos, k);
    camCurLook.current.lerp(tmpTargetLook, k);
    camCurFov.current += (targetFov - camCurFov.current) * k;

    camera.position.copy(camCurPos.current);
    camera.lookAt(camCurLook.current);
    if (camera instanceof THREE.PerspectiveCamera && Math.abs(camera.fov - camCurFov.current) > 0.01) {
      camera.fov = camCurFov.current;
      camera.updateProjectionMatrix();
    }
  });

  return null;
}

export function OutdoorV2GaussianScene({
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
  onFallbackTo25D,
  onGiftOpen,
  isLite,
  edition = 'v3',
}: OutdoorV2GaussianSceneProps) {
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 720,
  }));
  const [loadRatio, setLoadRatio] = useState(0);
  const [splatReady, setSplatReady] = useState(false);
  const [showTree, setShowTree] = useState(() => {
    if (typeof window === 'undefined') return true;
    const p = new URLSearchParams(window.location.search).get('pureGaussian');
    return !(p === '1' || p === 'true');
  });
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
  const baseCalibration = getOutdoorCalibration(edition, variant);
  const calibration = useMemo(
    () =>
      edition === 'v3' && phase1Baseline
        ? { ...baseCalibration, lowerVolumeBoost: 0 }
        : baseCalibration,
    [edition, phase1Baseline, baseCalibration]
  );

  const isMobileHardware = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia?.('(pointer: coarse)').matches ||
      /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      window.innerWidth < 768
    );
  }, []);

  // Desktop uses restrained selective HDR Bloom (threshold=0.98 so ONLY particle tree/star/garland bloom,
  // keeping SHARP photographic snow/cabin/lantern 100% crisp!). Mobile skips EffectComposer to eliminate thermal load.
  const useBloomComposer = !isLite && !isMobileHardware;

  const bloomProgressRef = useRef(sceneState === 'BLOOM' ? 1 : 0);
  const bloomChoreoRef = useRef<OutdoorBloomChoreographyState>(
    createInitialBloomChoreography(sceneState)
  );
  const dragStateRef = useRef<{
    yaw: number;
    pitch: number;
    zoom: number;
    pointerX: number;
    pointerY: number;
    presetOverride: OutdoorV2ViewPreset | null;
  }>({
    yaw: 0,
    pitch: 0,
    zoom: 0,
    pointerX: 0,
    pointerY: 0,
    presetOverride: null,
  });

  const dragStartRef = useRef<{
    x: number;
    y: number;
    yaw0: number;
    pitch0: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    setSplatReady(false);
    setLoadRatio(0);
  }, [variant]);

  const previewPosterUrl =
    variant === 'mobile'
      ? `./scenes/outdoor_${edition}/25d/outdoor_mobile_lite.webp`
      : `./scenes/outdoor_${edition}/25d/outdoor_desktop_lite.webp`;

  const dprMax = isLite ? 1.15 : isMobileHardware ? 1.3 : 1.5;

  return (
    <div
      className="w-full h-full relative overflow-hidden select-none touch-none"
      style={{ backgroundColor: '#050b18' }}
      data-outdoor-engine={edition === 'v3' ? 'v3-gaussian' : 'v2-gaussian'}
      data-outdoor-edition={edition}
      data-outdoor-variant={variant}
      onPointerDown={(e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        dragStateRef.current.presetOverride = null;
        dragStartRef.current = {
          x: e.clientX,
          y: e.clientY,
          yaw0: dragStateRef.current.yaw,
          pitch0: dragStateRef.current.pitch,
          moved: false,
        };
      }}
      onPointerMove={(e) => {
        const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
        const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
        if (e.pointerType !== 'touch') {
          dragStateRef.current.pointerX = THREE.MathUtils.clamp(nx, -1, 1);
          dragStateRef.current.pointerY = THREE.MathUtils.clamp(ny, -1, 1);
        }
        const st = dragStartRef.current;
        if (!st) return;
        const dx = e.clientX - st.x;
        const dy = e.clientY - st.y;
        if (Math.hypot(dx, dy) > 5) st.moved = true;
        dragStateRef.current.yaw = THREE.MathUtils.clamp(st.yaw0 - dx / 360, -1, 1);
        dragStateRef.current.pitch = THREE.MathUtils.clamp(st.pitch0 + dy / 340, -1, 1);
      }}
      onPointerUp={(e) => {
        const st = dragStartRef.current;
        dragStartRef.current = null;
        if (!st || st.moved) return;
        // Skip sky burst if the tap/click was consumed by an interactive 3D prop
        if (performance.now() - lastPropClickTsRef.current < 140) return;
        if (focusedPhotoId) {
          onSelectPhoto(null);
          return;
        }
        onTriggerSkyBurst(
          e.clientX / Math.max(1, window.innerWidth),
          e.clientY / Math.max(1, window.innerHeight)
        );
      }}
      onPointerCancel={() => {
        dragStartRef.current = null;
      }}
      onWheel={(e) => {
        dragStateRef.current.presetOverride = null;
        dragStateRef.current.zoom = THREE.MathUtils.clamp(
          dragStateRef.current.zoom - e.deltaY * 0.0008,
          -0.22,
          1.0
        );
      }}
    >
      {/* Instant Lightweight Master Preview Curtain while SPZ streams in (zero blank flash!) */}
      <div
        className="pointer-events-none absolute inset-0 z-10 transition-opacity duration-700"
        style={{ opacity: splatReady ? 0 : 1 }}
        aria-hidden={splatReady}
      >
        <img
          src={previewPosterUrl}
          alt=""
          className="w-full h-full object-cover"
          draggable={false}
        />
        <div
          className="absolute inset-x-0 bottom-20 flex flex-col items-center gap-2"
          style={{ textShadow: '0 2px 14px rgba(0,0,0,0.85)' }}
        >
          <span className="font-cinzel text-[10px] tracking-[0.26em] uppercase text-[#F5E8CF]/85">
            Reconstructing 3D Starlight Clearing · {Math.round(loadRatio * 100)}%
          </span>
          <div className="w-40 h-[2px] bg-white/15 overflow-hidden rounded-full">
            <div
              className="h-full bg-[#D8B77B] transition-all duration-200"
              style={{ width: `${Math.max(8, Math.round(loadRatio * 100))}%` }}
            />
          </div>
        </div>
      </div>

      <Canvas
        camera={{
          position: [0, 0, 0],
          fov: DEFAULT_OUTDOOR_META[edition][variant].fovYDeg,
          near: 0.1,
          far: 650,
        }}
        gl={{
          antialias: false, // Recommended by SparkRenderer for best 3DGS quality & performance
          toneMapping: THREE.NoToneMapping,
          outputColorSpace: THREE.SRGBColorSpace,
          powerPreference: 'high-performance',
        }}
        dpr={[1, dprMax]}
      >
        <color attach="background" args={['#050b18']} />

        {/* Harmonized lighting strictly for metallic/velvet ornaments & Polaroids inside the tree */}
        <ambientLight intensity={0.42} color="#b8d0f2" />
        <directionalLight position={[-10, 14, -8]} intensity={0.9} color="#9bc0f0" />
        <pointLight position={[2, 2, -10]} intensity={8.5} distance={24} decay={2} color="#f6d194" />

        <Environment resolution={128}>
          <group>
            <Lightformer
              intensity={2.2}
              position={[0, 4, 8]}
              scale={[10, 6, 1]}
              color="#f2cf94"
            />
            <Lightformer
              intensity={1.1}
              position={[-8, 5, -6]}
              rotation-y={Math.PI / 3}
              scale={[8, 6, 1]}
              color="#7ba3dc"
            />
          </group>
        </Environment>

        {/* Apple SHARP 3DGS World (SparkRenderer + SplatMesh) sharing exact camera & WebGL depth buffer */}
        <SparkGaussianStage
          edition={edition}
          variant={variant}
          calibration={calibration}
          isMobileHardware={isMobileHardware}
          useBloomComposer={useBloomComposer}
          bloomChoreoRef={bloomChoreoRef}
          onProgress={setLoadRatio}
          onReady={() => setSplatReady(true)}
          onError={() => onFallbackTo25D?.()}
          onSetShowTree={setShowTree}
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
          dragStateRef={dragStateRef}
        />

        {/* Complete Real-Time Midnight Glow Particle Christmas Tree + Ground Contact Illumination */}
        {showTree && (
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
            useBloomComposer={useBloomComposer}
            isLite={isLite}
            hideProceduralGifts={edition === 'v3' && (treeMode !== 'particle' || (v3Phase >= 3 && propFlags.gifts))}
            treeMode={edition === 'v3' ? treeMode : 'particle'}
          />
        )}

        {/* Outdoor V4 Experimental Hybrid Spruce Tree (?treeMode=image | hybrid; default remains 'particle') */}
        {edition === 'v3' && showTree && splatReady && treeMode !== 'particle' && (
          <Suspense fallback={null}>
            <OutdoorV4HybridSpruce
              mode={treeMode}
              variant={variant}
              calibration={calibration}
              bloomChoreoRef={bloomChoreoRef}
              useBloomComposer={useBloomComposer}
              isLite={isLite}
              freezeTime={freezeTime}
              telemetryRef={treeTelemetryRef}
            />
          </Suspense>
        )}

        {/* Outdoor V3 Phase 3 Lazy-Loaded Props: Layered Transparent PNG (Default) or GLB Fallback (?propMode=glb) */}
        {edition === 'v3' && v3Phase >= 3 && splatReady && (
          <Suspense fallback={null}>
            {propMode === 'layered' ? (
              <OutdoorV3LayeredProps
                variant={variant}
                calibration={calibration}
                bloomChoreoRef={bloomChoreoRef}
                propFlags={effectivePropFlags}
                useBloomComposer={useBloomComposer}
                enableFgDepthOccluder
                propBusRef={propBusRef}
              />
            ) : (
              <OutdoorV3InteractiveProps
                variant={variant}
                calibration={calibration}
                bloomChoreoRef={bloomChoreoRef}
                propFlags={effectivePropFlags}
                useBloomComposer={useBloomComposer}
                onPropInteract={handlePropInteract}
                onGiftOpen={handleGiftOpen}
                propBusRef={propBusRef}
              />
            )}
          </Suspense>
        )}

        {/* Outdoor V3 Phase 2 Dynamic Environment (or legacy / Phase 1 rollback snowfall) */}
        {edition === 'v3' && !phase1Baseline ? (
          <OutdoorV3Environment
            variant={variant}
            calibration={calibration}
            bloomChoreoRef={bloomChoreoRef}
            envFlags={envFlags}
            envParamsRef={envParamsRef}
            meteorTriggerRef={meteorTriggerRef}
            useBloomComposer={useBloomComposer}
            isLite={isLite}
          />
        ) : (
          showTree && <OutdoorV2Snowfall calibration={calibration} isLite={isLite} />
        )}
        <SnowBurstSystem
          burstQueueRef={burstQueueRef}
          primaryColor={appearance.ui.ivory}
          accentColor={config.accentColor}
          isLite={isLite}
        />

        {/* Selective High-Threshold Bloom (0.98) blooms ONLY HDR particle tree/star/garland, preserving 1:1 SHARP master fidelity */}
        {useBloomComposer && (
          <EffectComposer enableNormalPass={false} multisampling={0}>
            <Bloom
              luminanceThreshold={0.98}
              mipmapBlur
              intensity={0.44}
              radius={0.52}
            />
          </EffectComposer>
        )}
      </Canvas>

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

      {/* Whisper-soft bottom readability feather so editorial footer dock reads cleanly over bright sunlit snow */}
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 h-28 z-[5]"
        style={{
          background:
            'linear-gradient(to top, rgba(4, 10, 22, 0.56) 0%, rgba(4, 10, 22, 0.18) 54%, transparent 100%)',
        }}
        aria-hidden="true"
      />
    </div>
  );
}
