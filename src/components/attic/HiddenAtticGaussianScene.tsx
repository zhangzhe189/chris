import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import * as THREE from 'three';
import { SparkRenderer, SplatFileType, SplatMesh } from '@sparkjsdev/spark';
import type { CabinLoadState } from '../cabin25d/VintageCabinPostcardLoader';
import type { CabinGestureFrame } from '../cabin25d/cabinGestureTypes';
import {
  detectAtticVariant,
  getAtticAssets,
  type AtticViewportVariant,
} from './atticAssets';
import {
  ATTIC_CORE_ANCHORS,
  getAtticAnchorById,
  type AtticCoreTargetId,
  type AtticExtensionTargetId,
  type AtticViewPreset,
} from './atticInteractiveData';
import {
  ATTIC_LIVING_TARGETS,
  createAtticLivingController,
  getAtticLivingTargetById,
  isAtticLivingTarget,
  playAtticAcousticCue,
  type AtticLivingTargetId,
} from './atticLivingFeedback';
import {
  ATTIC_CAMERA_PRESETS_DESKTOP,
  ATTIC_CAMERA_PRESETS_MOBILE,
  ATTIC_SAFE_CAMERA_LIMITS,
  getAtticFocusPoseForTarget,
  type AtticCameraPresetPose,
} from './atticLayout';

async function fetchBinaryWithProgress(
  url: string,
  signal: AbortSignal,
  fallbackTotalBytes: number,
  onRatio: (ratio: number) => void
): Promise<Uint8Array> {
  const res = await fetch(url, { signal });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} loading ${url}`);
  }
  const lenHeader = res.headers.get('content-length');
  const parsedLen = lenHeader ? Number(lenHeader) : 0;
  const totalBytes = Number.isFinite(parsedLen) && parsedLen > 0 ? parsedLen : fallbackTotalBytes;

  if (!res.body) {
    const buf = await res.arrayBuffer();
    onRatio(1);
    return new Uint8Array(buf);
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loadedBytes = 0;

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      loadedBytes += value.byteLength;
      if (totalBytes > 0) {
        onRatio(Math.min(0.99, loadedBytes / totalBytes));
      }
    }
  }

  const merged = new Uint8Array(loadedBytes);
  let offset = 0;
  for (let i = 0; i < chunks.length; i++) {
    merged.set(chunks[i], offset);
    offset += chunks[i].byteLength;
  }
  onRatio(1);
  return merged;
}

interface AtticAnchor3DMeta {
  uvRect: [number, number, number, number];
  pos3: [number, number, number];
  size3: [number, number, number];
  depthMeters: number;
}

interface AtticLightMeta {
  uv: [number, number];
  pos: [number, number, number];
  depthMeters: number;
  haloRadius: number;
}

interface AtticBulbMeta {
  uv: [number, number];
  pos: [number, number, number];
  strength: number;
}

interface AtticGaussianMeta {
  edition: string;
  model: string;
  variant: AtticViewportVariant;
  inputSize: [number, number];
  focalLengthPx: number;
  fovYDeg: number;
  numGaussians: number;
  spzSizeMB?: number;
  assetPath: string;
  zQuantilesMeters: {
    p02: number;
    p10: number;
    p25: number;
    p50: number;
    p75: number;
    p90: number;
    p98: number;
  };
  window?: {
    rect: [number, number, number, number];
    maskPath: string;
    mullionDepthMeters: number;
    glassMedianDepthMeters: number;
    snowPlaneDepthMeters: number;
  };
  curtain?: {
    rect: [number, number, number, number];
    colorPath: string;
    maskPath: string;
    rgbaPath?: string;
    depthMeters: number;
    seamU?: number;
  } | null;
  interactiveAnchors3D?: Record<string, AtticAnchor3DMeta>;
  structuralRegions3D?: Record<string, AtticAnchor3DMeta>;
  lights3D?: Record<string, AtticLightMeta>;
  fairyBulbs3D?: AtticBulbMeta[];
}

const DEFAULT_ATTIC_META_DESKTOP: AtticGaussianMeta = {
  edition: 'hidden-attic-v1',
  model: 'apple/ml-sharp (sharp_2572gikvuh.pt)',
  variant: 'desktop',
  inputSize: [2000, 1125],
  focalLengthPx: 1591.085,
  fovYDeg: 38.94,
  numGaussians: 1020000,
  spzSizeMB: 13.43,
  assetPath: getAtticAssets('desktop').gaussianSpz,
  zQuantilesMeters: {
    p02: 2.027,
    p10: 2.42,
    p25: 2.822,
    p50: 3.429,
    p75: 4.149,
    p90: 5.432,
    p98: 8.141,
  },
};

const DEFAULT_ATTIC_META_MOBILE: AtticGaussianMeta = {
  edition: 'hidden-attic-v1',
  model: 'apple/ml-sharp (sharp_2572gikvuh.pt)',
  variant: 'mobile',
  inputSize: [1125, 2000],
  focalLengthPx: 1591.085,
  fovYDeg: 64.299,
  numGaussians: 880000,
  spzSizeMB: 11.69,
  assetPath: getAtticAssets('mobile').gaussianSpz,
  zQuantilesMeters: {
    p02: 2.395,
    p10: 2.997,
    p25: 3.541,
    p50: 4.578,
    p75: 6.069,
    p90: 8.172,
    p98: 8.755,
  },
};

function computeCoverFovDeg(
  baseFovYDeg: number,
  viewAspect: number,
  overscan: number,
  artAspect: number
): number {
  const refTanV = Math.tan(THREE.MathUtils.degToRad(baseFovYDeg * 0.5));
  const refTanH = refTanV * artAspect;
  // Never stretch! On portrait mobile, keep vertical framing faithful (overscan=1.0) so height fills naturally
  // while horizontal gaze/pan glides smoothly across desk <-> bed <-> right credenza.
  const camTanV =
    viewAspect >= artAspect ? refTanH / (overscan * viewAspect) : refTanV / overscan;
  return THREE.MathUtils.radToDeg(2 * Math.atan(camTanV));
}

function projectSharpRayToThreeJS(
  imgX: number,
  imgY: number,
  depthMeters: number,
  fPx: number,
  wPx: number,
  hPx: number
): [number, number, number] {
  const cx = ((imgX * wPx - wPx * 0.5) / fPx) * depthMeters;
  const cy = ((imgY * hPx - hPx * 0.5) / fPx) * depthMeters;
  return [cx, -cy, -depthMeters];
}

function buildSharpRectPlaneGeometry(
  rect: [number, number, number, number],
  depthMeters: number,
  fPx: number,
  wPx: number,
  hPx: number
): THREE.BufferGeometry {
  const [x0, y0, x1, y1] = rect;
  const tl = projectSharpRayToThreeJS(x0, y0, depthMeters, fPx, wPx, hPx);
  const tr = projectSharpRayToThreeJS(x1, y0, depthMeters, fPx, wPx, hPx);
  const bl = projectSharpRayToThreeJS(x0, y1, depthMeters, fPx, wPx, hPx);
  const br = projectSharpRayToThreeJS(x1, y1, depthMeters, fPx, wPx, hPx);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array([...tl, ...bl, ...br, ...tr]), 3)
  );
  geo.setAttribute(
    'uv',
    new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 1, 1]), 2)
  );
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  return geo;
}

const SIMPLE_UV_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RADIAL_GLOW_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    float d = length(vUv - vec2(0.5)) * 2.0;
    float falloff = exp(-d * d * 3.8) * smoothstep(1.0, 0.25, d);
    gl_FragColor = vec4(uColor * falloff * uOpacity, falloff * uOpacity);
  }
`;

const FAIRY_BULB_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute float aStrength;
  attribute float aOrder;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uReducedMotion;
  uniform float uBrightness;
  uniform float uWaveStrength;
  uniform float uPulseProgress;
  varying float vAlpha;
  void main() {
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPos;
    float depthScale = clamp(3.4 / max(1.2, -mvPos.z), 0.55, 1.45);
    // Gentle asynchronous breath (default) + optional dreamy traveling starlight chase wave
    float w1 = sin(uTime * 1.15 + aPhase);
    float w2 = sin(uTime * 2.05 + aPhase * 1.73);
    float baseWave = mix(0.62 + 0.26 * w1 + 0.12 * w2, 0.72, uReducedMotion);
    float chase = 0.50 + 0.50 * sin(uTime * 2.4 - aOrder * 9.5);
    float wave = mix(baseWave, 0.34 + 0.88 * chase, uWaveStrength * (1.0 - uReducedMotion));
    // Crisp left-to-right golden sweep pulse immediately on user click
    float pulse = 0.0;
    if (uPulseProgress >= 0.0 && uPulseProgress <= 1.0) {
      float dOrder = abs(aOrder - uPulseProgress * 1.15 + 0.075);
      pulse = exp(-dOrder * dOrder * 48.0) * 0.95;
    }
    vAlpha = clamp((wave * uBrightness) + pulse, 0.06, 1.65) * aStrength;
    gl_PointSize = aSize * depthScale * uPixelRatio * (0.86 + 0.16 * wave + pulse * 0.32);
  }
`;

const FAIRY_BULB_FRAG = /* glsl */ `
  varying float vAlpha;
  void main() {
    vec2 p = gl_PointCoord - vec2(0.5);
    float d = length(p) * 2.0;
    if (d > 1.0) discard;
    float halo = exp(-d * d * 4.2) * 0.42;
    float core = exp(-d * d * 18.0) * 0.36;
    vec3 col = mix(vec3(1.0, 0.76, 0.40), vec3(1.0, 0.94, 0.76), smoothstep(0.42, 0.0, d));
    float intensity = (halo + core) * vAlpha * 0.42;
    gl_FragColor = vec4(col * intensity, intensity);
  }
`;

// Strictly window-pane-masked procedural snowfall (never escapes the 4 blue glass panes!)
const WINDOW_SNOW_FRAG = /* glsl */ `
  uniform sampler2D uMaskTex;
  uniform float uTime;
  uniform float uOpacity;
  varying vec2 vUv;

  float hash21(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }

  float snowLayer(vec2 uv, float scale, float speedY, float driftX, float radius, float density) {
    vec2 st = uv * vec2(scale * 0.85, scale);
    st.y += uTime * speedY;
    st.x += sin(st.y * 0.55 + uTime * 0.32) * driftX;
    vec2 id = floor(st);
    vec2 gv = fract(st) - 0.5;
    float n = hash21(id);
    if (n < density) return 0.0;
    vec2 jitter = (vec2(hash21(id + 11.7), hash21(id + 29.3)) - 0.5) * 0.58;
    float d = length(gv - jitter);
    float flake = smoothstep(radius, radius * 0.22, d);
    float twinkle = 0.70 + 0.30 * sin(uTime * 1.4 + n * 40.0);
    return flake * twinkle;
  }

  void main() {
    float mask = texture2D(uMaskTex, vUv).r;
    if (mask < 0.04) discard;
    // Delicate, crisp multi-depth winter snow outside the attic panes (natural scale, zero oversized blobs)
    float farFlakes = snowLayer(vUv, 30.0, 0.16, 0.16, 0.088, 0.56) * 0.48;
    float midFlakes = snowLayer(vUv + vec2(0.37, 0.19), 19.5, 0.25, 0.22, 0.108, 0.62) * 0.74;
    float nearFlakes = snowLayer(vUv + vec2(0.71, 0.53), 13.5, 0.34, 0.28, 0.122, 0.76) * 0.70;
    float snow = clamp(farFlakes + midFlakes + nearFlakes, 0.0, 1.0) * mask * uOpacity;
    if (snow < 0.005) discard;
    vec3 col = vec3(0.87, 0.92, 1.0);
    gl_FragColor = vec4(col * snow, snow);
  }
`;

const GIFT_SPARKLE_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  uniform float uPixelRatio;
  varying float vAlpha;
  void main() {
    vAlpha = aAlpha;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPos;
    float scale = clamp(3.0 / max(0.8, -mvPos.z), 0.6, 2.0);
    gl_PointSize = aSize * scale * uPixelRatio;
  }
`;

const GIFT_SPARKLE_FRAG = /* glsl */ `
  varying float vAlpha;
  void main() {
    if (vAlpha <= 0.005) discard;
    float d = length(gl_PointCoord - vec2(0.5)) * 2.0;
    if (d > 1.0) discard;
    float glow = exp(-d * d * 4.5) * vAlpha;
    vec3 col = mix(vec3(1.0, 0.80, 0.44), vec3(1.0, 0.96, 0.82), smoothstep(0.5, 0.0, d));
    gl_FragColor = vec4(col * glow, glow);
  }
`;

/**
 * Dual-panel sliding burgundy velvet curtain shader:
 * - Draws smoothly from both left (`0 -> uSeamU`) and right (`1 -> uSeamU`) edges toward center seam
 * - Static pillow/knit-blanket foreground silhouette mask (`uMaskTex` sampled at stationary `vUv`)
 *   ensures the sliding velvet hem stays 100% BEHIND the bed pillows & blanket at every frame!
 * - Settles to 100% pure untouched `curtain_closed` artwork when `uClose = 1.0`.
 */
const ATTIC_CURTAIN_FRAG = /* glsl */ `
  uniform sampler2D uColorTex;
  uniform sampler2D uMaskTex;
  uniform float uClose;
  uniform float uSeamU;
  varying vec2 vUv;

  void main() {
    if (uClose <= 0.002) discard;
    float fgMask = texture2D(uMaskTex, vUv).r;
    if (fgMask <= 0.01) discard;

    float motionEnv = sin(clamp(uClose, 0.0, 1.0) * 3.14159265);
    float cover = 0.0;
    float castShadow = 0.0;
    float sampleU = vUv.x;
    float foldMod = 1.0;

    if (vUv.x < uSeamU) {
      float edgeL = uSeamU * uClose;
      cover = smoothstep(edgeL + 0.014, edgeL - 0.006, vUv.x);
      // Soft shadow cast onto window glass just ahead of the moving velvet leading edge
      castShadow = smoothstep(edgeL + 0.042, edgeL - 0.002, vUv.x) * (1.0 - cover) * motionEnv * 0.42;
      float slideU = uSeamU - (edgeL - vUv.x);
      float stretchU = vUv.x / max(0.002, uClose);
      sampleU = clamp(mix(stretchU, slideU, 0.56), 0.001, uSeamU - 0.001);
      // Subtle dynamic pleat shimmer while velvet is gliding across the rod (decays to 1.0 when settled)
      foldMod = 1.0 + sin((sampleU / max(0.01, uSeamU)) * 34.0 - uClose * 10.0) * 0.055 * motionEnv;
    } else {
      float spanR = max(0.001, 1.0 - uSeamU);
      float edgeR = 1.0 - spanR * uClose;
      cover = smoothstep(edgeR - 0.014, edgeR + 0.006, vUv.x);
      castShadow = smoothstep(edgeR - 0.042, edgeR + 0.002, vUv.x) * (1.0 - cover) * motionEnv * 0.42;
      float slideU = uSeamU + (vUv.x - edgeR);
      float stretchU = 1.0 - (1.0 - vUv.x) / max(0.002, uClose);
      sampleU = clamp(mix(stretchU, slideU, 0.56), uSeamU + 0.001, 0.999);
      foldMod = 1.0 + sin(((1.0 - sampleU) / spanR) * 34.0 - uClose * 10.0) * 0.055 * motionEnv;
    }

    float baseAlpha = cover * fgMask;
    float shadowAlpha = castShadow * fgMask;
    float outAlpha = clamp(baseAlpha + shadowAlpha, 0.0, 1.0);
    if (outAlpha <= 0.005) discard;

    vec3 velvetCol = texture2D(uColorTex, vec2(sampleU, vUv.y)).rgb * foldMod;
    // Slight warm darkening along the moving inner hem edge during glide
    vec3 col = mix(vec3(0.05, 0.02, 0.02), velvetCol, baseAlpha / max(0.001, outAlpha));
    gl_FragColor = vec4(col, outAlpha);
  }
`;

export interface HiddenAtticGaussianSceneProps {
  viewPreset: AtticViewPreset;
  onSelectViewPreset?: (preset: AtticViewPreset) => void;
  resetViewNonce: number;
  showHotspots: boolean;
  activeTarget: AtticCoreTargetId | 'pillow-pine' | null;
  interactionLocked: boolean;
  gestureFrameRef?: RefObject<CabinGestureFrame>;
  soundEnabled?: boolean;
  onTriggerCoreTarget: (targetId: AtticCoreTargetId) => void;
  onTriggerHiddenLetter?: () => void;
  /** Cycles the global background holiday soundtrack when user interacts with the attic music box */
  onCycleSoundtrack?: () => string;
  /** Returns downstairs to the 1F Vintage Noel cabin via the bed-front Persian rug floor hatch */
  onReturnDownstairs?: () => void;
  /** Reserved extension hook for future attic objects (bouquet, book, wreath, jewelry box, window) */
  onTriggerExtensionTarget?: (targetId: AtticExtensionTargetId) => void;
  onLoadProgress?: (state: CabinLoadState) => void;
  onFallbackTo25D?: () => void;
  isLite: boolean;
}

interface ProjectedPin {
  id: AtticCoreTargetId | 'floor-exit';
  x: number;
  y: number;
  visible: boolean;
}

/**
 * Hidden Christmas Attic — Apple SHARP 3DGS (`@sparkjsdev/spark` + Three.js) Scene
 *
 * Faithfully renders the untouched 16:9 attic master in metric 3D Gaussian space with:
 * - Bounded single-image camera exploration (zero 360° stretching or broken beams)
 * - Smooth camera focus glide to clicked letter, gifts & photo frames + clean return on close
 * - True 3D Raycaster picking with foreground furniture occluders (desk chair, bench, credenza)
 * - Authentic SHARP-aligned A-frame fairy light breath, subtle desk/lantern warmth,
 *   window-pane-masked gentle snowfall & warm champagne gift-open sparkles.
 */
export function HiddenAtticGaussianScene({
  viewPreset,
  onSelectViewPreset,
  resetViewNonce,
  showHotspots,
  activeTarget,
  interactionLocked,
  gestureFrameRef,
  soundEnabled = true,
  onTriggerCoreTarget,
  onTriggerHiddenLetter,
  onCycleSoundtrack,
  onReturnDownstairs,
  onLoadProgress,
  onFallbackTo25D,
  isLite,
}: HiddenAtticGaussianSceneProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hoveredTarget, setHoveredTarget] = useState<
    AtticCoreTargetId | AtticLivingTargetId | null
  >(null);
  const [floorExitGlowVisible, setFloorExitGlowVisible] = useState(false);
  const [curtainsClosedUi, setCurtainsClosedUi] = useState(false);
  const [livingToast, setLivingToast] = useState<string | null>(null);
  const [projectedPins, setProjectedPins] = useState<ProjectedPin[]>([]);
  const [isReady, setIsReady] = useState(false);

  const viewPresetRef = useRef(viewPreset);
  viewPresetRef.current = viewPreset;
  const onSelectViewPresetRef = useRef(onSelectViewPreset);
  onSelectViewPresetRef.current = onSelectViewPreset;
  const showHotspotsRef = useRef(showHotspots);
  showHotspotsRef.current = showHotspots;
  const activeTargetRef = useRef(activeTarget);
  activeTargetRef.current = activeTarget;
  const interactionLockedRef = useRef(interactionLocked);
  interactionLockedRef.current = interactionLocked;
  const gestureInputRef = useRef(gestureFrameRef);
  gestureInputRef.current = gestureFrameRef;
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const onTriggerRef = useRef(onTriggerCoreTarget);
  onTriggerRef.current = onTriggerCoreTarget;
  const onTriggerHiddenLetterRef = useRef(onTriggerHiddenLetter);
  onTriggerHiddenLetterRef.current = onTriggerHiddenLetter;
  const onCycleSoundtrackRef = useRef(onCycleSoundtrack);
  onCycleSoundtrackRef.current = onCycleSoundtrack;
  const onReturnDownstairsRef = useRef(onReturnDownstairs);
  onReturnDownstairsRef.current = onReturnDownstairs;
  const onLoadProgressRef = useRef(onLoadProgress);
  onLoadProgressRef.current = onLoadProgress;
  const onFallbackRef = useRef(onFallbackTo25D);
  onFallbackRef.current = onFallbackTo25D;

  const controlApiRef = useRef<{
    applyPreset: (preset: AtticViewPreset) => void;
    resetView: () => void;
    focusTarget: (id: AtticCoreTargetId | 'pillow-pine' | null) => void;
    burstGiftSparkles: (id: AtticCoreTargetId) => void;
  } | null>(null);

  useEffect(() => {
    controlApiRef.current?.applyPreset(viewPreset);
  }, [viewPreset, resetViewNonce]);

  useEffect(() => {
    controlApiRef.current?.focusTarget(activeTarget);
    if (activeTarget && activeTarget.startsWith('gift-')) {
      controlApiRef.current?.burstGiftSparkles(activeTarget as AtticCoreTargetId);
    }
  }, [activeTarget]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let disposed = false;
    let rafId = 0;
    let readyRaf1 = 0;
    let readyRaf2 = 0;
    const loadAbort = new AbortController();
    const disposables: Array<{ dispose: () => void }> = [];
    const track = <T extends { dispose: () => void }>(res: T): T => {
      disposables.push(res);
      return res;
    };

    const activeVariant: AtticViewportVariant = detectAtticVariant();
    const isMobileProfile = activeVariant === 'mobile';
    // Detect real mobile/tablet hardware even when user requests the desktop site on a phone
    const isMobileHardware =
      isMobileProfile ||
      (typeof navigator !== 'undefined' &&
        (/Android|iPhone|iPad|iPod|Mobile|HarmonyOS|OpenHarmony/i.test(navigator.userAgent) ||
          (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1))) ||
      (typeof window !== 'undefined' &&
        Boolean(window.matchMedia?.('(pointer: coarse)').matches));

    const getDpr = () => {
      const raw = Math.max(1, window.devicePixelRatio || 1);
      if (isLite) return Math.min(1.15, raw);
      if (isMobileHardware) {
        return Math.min(isMobileProfile ? 1.25 : 1.2, raw);
      }
      return Math.min(1.5, raw);
    };

    let reportedProgress = 0;
    const reportLoad = (
      status: CabinLoadState['status'],
      progress: number,
      stageLabel: string,
      force = false,
      errorMessage?: string
    ) => {
      if (disposed) return;
      const clamped = Math.max(reportedProgress, Math.min(1, progress));
      if (!force && status === 'loading' && clamped - reportedProgress < 0.025) return;
      reportedProgress = clamped;
      onLoadProgressRef.current?.({ status, progress: clamped, stageLabel, errorMessage });
    };

    reportLoad('loading', 0.04, '正在初始化阁楼空间引擎', true);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: false,
        powerPreference: isMobileHardware ? 'default' : 'high-performance',
        alpha: false,
      });
    } catch (err) {
      console.error('[HiddenAtticGaussianScene] WebGL init failed, switching to 2.5D:', err);
      onFallbackRef.current?.();
      return;
    }

    const initW = Math.max(1, container.clientWidth || window.innerWidth);
    const initH = Math.max(1, container.clientHeight || window.innerHeight);
    renderer.setPixelRatio(getDpr());
    renderer.setSize(initW, initH, false);
    renderer.setClearColor(0x120a07, 1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x120a07);

    const variantAssets = getAtticAssets(activeVariant);
    const defaultMeta =
      activeVariant === 'mobile' ? DEFAULT_ATTIC_META_MOBILE : DEFAULT_ATTIC_META_DESKTOP;

    // Activity timestamp drives ProMotion-style adaptive frame pacing (60fps active -> 30fps calm -> 15/24fps modal)
    let lastActivityAt = performance.now();
    const markActive = (boostMs = 0) => {
      const stamp = performance.now() + boostMs;
      if (stamp > lastActivityAt) {
        lastActivityAt = stamp;
      }
    };

    // Unified Living Feedback Controller (3 Bed Pillows + Wall Wreath + Lamp/Lantern Dimming + Music Box + Book + Window Flurry)
    const livingCtrl = createAtticLivingController(activeVariant);
    let hiddenLetterTimer: number | null = null;
    let toastTimer: number | null = null;
    const showWhisperToast = (msg: string) => {
      if (!msg || disposed) return;
      setLivingToast(msg);
      if (toastTimer !== null) window.clearTimeout(toastTimer);
      toastTimer = window.setTimeout(() => {
        toastTimer = null;
        if (!disposed) setLivingToast(null);
      }, 2400);
    };

    let sceneMeta: AtticGaussianMeta = defaultMeta;
    let artAspect = variantAssets.artAspect;
    // Bed-centered 3D orbital pivot depth (updated from SHARP's measured `bed-center` structural region!)
    let bedPivotZ = activeVariant === 'mobile' ? 5.55 : 3.55;

    const camera = new THREE.PerspectiveCamera(
      computeCoverFovDeg(
        sceneMeta.fovYDeg,
        initW / initH,
        activeVariant === 'mobile' ? 1.025 : 1.045,
        artAspect
      ),
      initW / initH,
      0.08,
      80
    );
    camera.position.set(0, 0, 0);
    camera.lookAt(0, 0, -bedPivotZ);

    // Match 1F Vintage Noel's lossless Spark overdraw culling & idle sort elimination
    const sparkMaxStdDev = isMobileHardware ? Math.sqrt(5.6) : Math.sqrt(7.2);
    const sparkMinAlpha = isMobileHardware ? 3 / 255 : 1 / 255;
    const sparkMaxPixelRadius = isMobileHardware ? 192 : 384;
    const sparkClipXY = isMobileHardware ? 1.15 : 1.3;
    const sparkSortDistance = isMobileHardware ? 0.09 : 0.06;

    const spark = new SparkRenderer({
      renderer,
      maxStdDev: sparkMaxStdDev,
      minAlpha: sparkMinAlpha,
      maxPixelRadius: sparkMaxPixelRadius,
      clipXY: sparkClipXY,
      focalAdjustment: 1.0,
      view: {
        sortRadial: true,
        // Idle bed-centered camera breath moves ~1.4-2.2cm; raising sortDistance past idle sway
        // eliminates continuous background WASM depth re-sorting & GPU readbacks while preserving sharp orbit sorting!
        sortDistance: sparkSortDistance,
      },
    });
    spark.renderOrder = 2;
    scene.add(spark);

    // Non-invasive sort counter for thermal/power verification
    let sparkSortCount = 0;
    const defaultViewAny = spark.defaultView as unknown as {
      driveSort?: (...args: unknown[]) => unknown;
    };
    if (typeof defaultViewAny?.driveSort === 'function') {
      const origDriveSort = defaultViewAny.driveSort.bind(defaultViewAny);
      defaultViewAny.driveSort = (...args: unknown[]) => {
        sparkSortCount += 1;
        return origDriveSort(...args);
      };
    }

    let splatMesh: SplatMesh | null = null;
    let fairyMat: THREE.ShaderMaterial | null = null;
    let windowSnowMat: THREE.ShaderMaterial | null = null;
    let curtainMat: THREE.ShaderMaterial | null = null;
    let curtainMesh: THREE.Mesh | null = null;
    let giftSparkleMat: THREE.ShaderMaterial | null = null;
    let giftSparklePosAttr: THREE.BufferAttribute | null = null;
    let giftSparkleAlphaAttr: THREE.BufferAttribute | null = null;

    const lightHalos: Array<{
      id: string;
      mat: THREE.ShaderMaterial;
      baseOpacity: number;
      flickerAmp: number;
      phase: number;
    }> = [];

    // 3D Proxy Colliders + Foreground Furniture Occluders + Subtle Warm Hover Auras
    const proxyMat = track(
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.0, depthWrite: false })
    );
    const colliderMap = new Map<AtticCoreTargetId, THREE.Mesh>();
    const activePosMap = new Map<AtticCoreTargetId | AtticLivingTargetId, [number, number, number]>();
    const hoverAuraMap = new Map<
      AtticCoreTargetId | AtticLivingTargetId,
      { mat: THREE.ShaderMaterial; mesh: THREE.Mesh; curOpacity: number }
    >();
    const raycastTargets: THREE.Object3D[] = [];
    const occluderMeshes: THREE.Mesh[] = [];

    // Only activate core anchors physically present in the active composition (e.g., no phantom floor gift on 9:16)
    const activeCoreAnchors = ATTIC_CORE_ANCHORS.filter((a) =>
      activeVariant === 'mobile' ? a.mobileUvRect !== null : true
    );

    for (const anchor of activeCoreAnchors) {
      const box = new THREE.Mesh(track(new THREE.BoxGeometry(1, 1, 1)), proxyMat);
      box.position.set(...anchor.fallbackPos3);
      box.scale.set(...anchor.fallbackSize3);
      box.userData = { targetId: anchor.id, isBackgroundSurface: false };
      scene.add(box);
      colliderMap.set(anchor.id, box);
      activePosMap.set(anchor.id, anchor.fallbackPos3);
      raycastTargets.push(box);

      const auraMat = track(
        new THREE.ShaderMaterial({
          vertexShader: SIMPLE_UV_VERT,
          fragmentShader: RADIAL_GLOW_FRAG,
          uniforms: {
            uColor: { value: new THREE.Color(...anchor.auraColor) },
            uOpacity: { value: 0.0 },
          },
          transparent: true,
          depthTest: false,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      const auraMesh = new THREE.Mesh(track(new THREE.PlaneGeometry(1, 1)), auraMat);
      auraMesh.position.set(
        anchor.fallbackPos3[0],
        anchor.fallbackPos3[1],
        anchor.fallbackPos3[2] + 0.12
      );
      auraMesh.scale.set(
        Math.max(anchor.fallbackSize3[0] * 1.65, 0.34),
        Math.max(anchor.fallbackSize3[1] * 1.65, 0.34),
        1
      );
      auraMesh.renderOrder = 4;
      auraMesh.visible = false;
      scene.add(auraMesh);
      hoverAuraMap.set(anchor.id, { mat: auraMat, mesh: auraMesh, curOpacity: 0 });
    }

    // Register Attic Living Light-Interaction 3D Colliders & Restrained Hover Auras
    for (const living of ATTIC_LIVING_TARGETS) {
      const col = livingCtrl.profile.colliders[living.id];
      if (!col) continue;
      const box = new THREE.Mesh(track(new THREE.BoxGeometry(1, 1, 1)), proxyMat);
      box.position.set(...col.pos3);
      box.scale.set(...col.size3);
      box.userData = {
        targetId: living.id,
        isBackgroundSurface: Boolean(living.isBackgroundSurface),
      };
      scene.add(box);
      activePosMap.set(living.id, col.pos3);
      raycastTargets.push(box);

      const auraMat = track(
        new THREE.ShaderMaterial({
          vertexShader: SIMPLE_UV_VERT,
          fragmentShader: RADIAL_GLOW_FRAG,
          uniforms: {
            uColor: { value: new THREE.Color(...living.auraColor) },
            uOpacity: { value: 0.0 },
          },
          transparent: true,
          depthTest: false,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      const auraMesh = new THREE.Mesh(track(new THREE.PlaneGeometry(1, 1)), auraMat);
      auraMesh.position.set(col.pos3[0], col.pos3[1], col.pos3[2] + 0.12);
      const auraScaleMul = living.isBackgroundSurface ? 1.15 : living.id === 'fairy-lights' ? 1.1 : 1.52;
      auraMesh.scale.set(
        Math.max(col.size3[0] * auraScaleMul, 0.32),
        Math.max(col.size3[1] * auraScaleMul, 0.32),
        1
      );
      auraMesh.renderOrder = 4;
      auraMesh.visible = false;
      scene.add(auraMesh);
      hoverAuraMap.set(living.id, { mat: auraMat, mesh: auraMesh, curOpacity: 0 });
    }

    // Extra invisible raycast spans along the A-frame fairy light strands so clicking any eave responds
    for (const extra of livingCtrl.profile.fairyExtraColliders) {
      const eBox = new THREE.Mesh(track(new THREE.BoxGeometry(1, 1, 1)), proxyMat);
      eBox.position.set(...extra.pos3);
      eBox.scale.set(...extra.size3);
      eBox.userData = { targetId: 'fairy-lights', isBackgroundSurface: false };
      scene.add(eBox);
      raycastTargets.push(eBox);
    }

    // Subtle Gift-Open Warm Sparkle Burst Pool (20 gentle rising golden motes at clicked gift 3D anchor)
    const SPARKLE_COUNT = 20;
    const spPos = new Float32Array(SPARKLE_COUNT * 3);
    const spVel = new Float32Array(SPARKLE_COUNT * 3);
    const spSize = new Float32Array(SPARKLE_COUNT);
    const spAlpha = new Float32Array(SPARKLE_COUNT);
    const spLife = new Float32Array(SPARKLE_COUNT);
    const spMaxLife = new Float32Array(SPARKLE_COUNT);

    const spGeo = track(new THREE.BufferGeometry());
    giftSparklePosAttr = new THREE.BufferAttribute(spPos, 3);
    giftSparkleAlphaAttr = new THREE.BufferAttribute(spAlpha, 1);
    spGeo.setAttribute('position', giftSparklePosAttr);
    spGeo.setAttribute('aSize', new THREE.BufferAttribute(spSize, 1));
    spGeo.setAttribute('aAlpha', giftSparkleAlphaAttr);
    giftSparkleMat = track(
      new THREE.ShaderMaterial({
        vertexShader: GIFT_SPARKLE_VERT,
        fragmentShader: GIFT_SPARKLE_FRAG,
        uniforms: { uPixelRatio: { value: getDpr() } },
        transparent: true,
        depthTest: false,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    const giftSparklesPoints = new THREE.Points(spGeo, giftSparkleMat);
    giftSparklesPoints.renderOrder = 5;
    giftSparklesPoints.frustumCulled = false;
    giftSparklesPoints.visible = false;
    scene.add(giftSparklesPoints);

    const triggerSparklesAtPos = (p: [number, number, number], count = SPARKLE_COUNT) => {
      markActive(900);
      giftSparklesPoints.visible = true;
      const n = Math.min(SPARKLE_COUNT, Math.max(4, count));
      for (let i = 0; i < n; i++) {
        const ang = (i / n) * Math.PI * 2 + Math.random() * 0.5;
        const rad = 0.03 + Math.random() * 0.14;
        spPos[i * 3] = p[0] + Math.cos(ang) * rad;
        spPos[i * 3 + 1] = p[1] + 0.03 + Math.random() * 0.06;
        spPos[i * 3 + 2] = p[2] + 0.08 + Math.sin(ang) * 0.05;
        spVel[i * 3] = Math.cos(ang) * (0.04 + Math.random() * 0.06);
        spVel[i * 3 + 1] = 0.14 + Math.random() * 0.16;
        spVel[i * 3 + 2] = 0.02 + Math.random() * 0.04;
        spSize[i] = 6.5 + Math.random() * 6.5;
        spMaxLife[i] = 0.85 + Math.random() * 0.55;
        spLife[i] = spMaxLife[i];
        spAlpha[i] = 0.85;
      }
      if (giftSparklePosAttr) giftSparklePosAttr.needsUpdate = true;
      if (giftSparkleAlphaAttr) giftSparkleAlphaAttr.needsUpdate = true;
    };

    const triggerGiftSparklesAt = (targetId: AtticCoreTargetId) => {
      const p = activePosMap.get(targetId);
      if (!p) return;
      triggerSparklesAtPos(p, SPARKLE_COUNT);
    };

    // Camera Rig State: True bed-centered 3D spherical orbit matching 1F Vintage Noel's tree-centered feel!
    const getPresetPose = (preset: AtticViewPreset): AtticCameraPresetPose =>
      (activeVariant === 'mobile' ? ATTIC_CAMERA_PRESETS_MOBILE : ATTIC_CAMERA_PRESETS_DESKTOP)[
        preset
      ];

    const clonePose = (p: AtticCameraPresetPose): AtticCameraPresetPose => ({
      posFrac: [...p.posFrac] as [number, number, number],
      targetFrac: [...p.targetFrac] as [number, number, number],
      overscan: p.overscan,
      parallaxScale: p.parallaxScale,
    });

    const presetTarget: AtticCameraPresetPose = clonePose(getPresetPose(viewPresetRef.current));
    const presetCur: AtticCameraPresetPose = clonePose(presetTarget);
    const freeTarget = { yaw: 0, pitch: 0, truckX: 0, truckY: 0, dolly: 0 };
    const freeCur = { yaw: 0, pitch: 0, truckX: 0, truckY: 0, dolly: 0 };
    const pointerTarget = { nx: 0, ny: 0 };
    const pointerCur = { nx: 0, ny: 0 };

    // Reusable Three.js scratch vectors for zero-GC spherical orbit math
    const basePosVec = new THREE.Vector3();
    const baseLookVec = new THREE.Vector3();
    const orbitLookVec = new THREE.Vector3();
    const orbitOffsetVec = new THREE.Vector3();

    // Saved pre-focus pose so closing a letter/gift/memory modal smoothly restores exact original camera!
    let savedBeforeFocus: {
      preset: AtticCameraPresetPose;
      free: { yaw: number; pitch: number; truckX: number; truckY: number; dolly: number };
    } | null = null;

    const copyPoseInto = (dst: AtticCameraPresetPose, src: AtticCameraPresetPose) => {
      dst.posFrac[0] = src.posFrac[0];
      dst.posFrac[1] = src.posFrac[1];
      dst.posFrac[2] = src.posFrac[2];
      dst.targetFrac[0] = src.targetFrac[0];
      dst.targetFrac[1] = src.targetFrac[1];
      dst.targetFrac[2] = src.targetFrac[2];
      dst.overscan = src.overscan;
      dst.parallaxScale = src.parallaxScale;
    };

    const applyPresetPose = (preset: AtticViewPreset) => {
      markActive(900);
      savedBeforeFocus = null;
      copyPoseInto(presetTarget, getPresetPose(preset));
      freeTarget.yaw = 0;
      freeTarget.pitch = 0;
      freeTarget.truckX = 0;
      freeTarget.truckY = 0;
      freeTarget.dolly = 0;
    };

    const focusOnTarget = (targetId: AtticCoreTargetId | 'pillow-pine' | null) => {
      markActive(900);
      if (targetId) {
        if (!savedBeforeFocus) {
          savedBeforeFocus = {
            preset: clonePose(presetTarget),
            free: { ...freeTarget },
          };
        }
        copyPoseInto(presetTarget, getAtticFocusPoseForTarget(targetId, activeVariant));
        freeTarget.yaw = 0;
        freeTarget.pitch = 0;
        freeTarget.truckX = 0;
        freeTarget.truckY = 0;
        freeTarget.dolly = 0;
      } else if (savedBeforeFocus) {
        copyPoseInto(presetTarget, savedBeforeFocus.preset);
        Object.assign(freeTarget, savedBeforeFocus.free);
        savedBeforeFocus = null;
      }
    };

    controlApiRef.current = {
      applyPreset: applyPresetPose,
      resetView: () => applyPresetPose('overview'),
      focusTarget: focusOnTarget,
      burstGiftSparkles: triggerGiftSparklesAt,
    };

    let isLoaded = false;
    let paused = document.hidden;
    let prefersReducedMotion =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

    const loadTex = (url: string) =>
      new Promise<THREE.Texture>((resolve, reject) => {
        const loader = new THREE.TextureLoader();
        loader.load(
          url,
          (tex) => {
            tex.colorSpace = THREE.NoColorSpace;
            tex.minFilter = THREE.LinearFilter;
            tex.magFilter = THREE.LinearFilter;
            track(tex);
            resolve(tex);
          },
          undefined,
          reject
        );
      });

    const loadAtticGaussian = async () => {
      const tStart = performance.now();
      try {
        reportLoad('loading', 0.08, '正在读取阁楼空间标定信息', true);
        const [meta, winMaskTex, curtainColorTex, curtainMaskTex] = await Promise.all([
          fetch(variantAssets.gaussianMeta, { signal: loadAbort.signal })
            .then((r) => (r.ok ? r.json() : defaultMeta))
            .catch(() => defaultMeta) as Promise<AtticGaussianMeta>,
          loadTex(variantAssets.windowMask).catch(() => null),
          loadTex(variantAssets.curtainClosedColor).catch(() => null),
          loadTex(variantAssets.curtainClosedMask).catch(() => null),
        ]);
        if (disposed) return;

        sceneMeta = meta;
        const [wPx, hPx] = meta.inputSize || defaultMeta.inputSize;
        const fPx = meta.focalLengthPx || defaultMeta.focalLengthPx;
        artAspect = wPx / Math.max(1, hPx);

        // Lock orbital pivot depth directly to the measured 3D front-middle of the central bed
        // (mirrors 1F Vintage Noel orbiting around the central Christmas tree!)
        const bedRegion = meta.structuralRegions3D?.['bed-center'];
        if (bedRegion && Number.isFinite(bedRegion.depthMeters)) {
          // Place pivot on the plush center of the bed slightly forward of the rear headboard
          bedPivotZ = THREE.MathUtils.clamp(
            bedRegion.depthMeters * 0.92,
            2.6,
            6.0
          );
        } else {
          bedPivotZ = THREE.MathUtils.clamp(
            meta.zQuantilesMeters?.p50 || defaultMeta.zQuantilesMeters.p50,
            2.6,
            6.0
          );
        }

        // Update 3D proxy colliders from exact Apple SHARP metric measurements
        if (meta.interactiveAnchors3D) {
          for (const anchor of activeCoreAnchors) {
            const m = meta.interactiveAnchors3D[anchor.id];
            if (!m) continue;
            activePosMap.set(anchor.id, m.pos3);
            const box = colliderMap.get(anchor.id);
            if (box) {
              box.position.set(...m.pos3);
              box.scale.set(
                Math.max(m.size3[0], activeVariant === 'mobile' ? 0.28 : 0.22),
                Math.max(m.size3[1], activeVariant === 'mobile' ? 0.24 : 0.18),
                Math.max(m.size3[2], 0.24)
              );
            }
            const aura = hoverAuraMap.get(anchor.id);
            if (aura) {
              aura.mesh.position.set(m.pos3[0], m.pos3[1], m.pos3[2] + 0.12);
              aura.mesh.scale.set(
                Math.max(m.size3[0] * 1.75, 0.36),
                Math.max(m.size3[1] * 1.75, 0.36),
                1
              );
            }
          }
        }

        // Register foreground furniture occluders so raycasts NEVER click through desk chair / bench / credenza front
        if (meta.structuralRegions3D) {
          for (const occKey of ['occ-desk-chair', 'occ-bed-bench', 'occ-credenza-front']) {
            const o = meta.structuralRegions3D[occKey];
            if (!o) continue;
            const occBox = new THREE.Mesh(track(new THREE.BoxGeometry(1, 1, 1)), proxyMat);
            // Keep desk chair occluder cleanly below/right of tabletop letter, and bed bench occluder cleanly below top bench book
            if (occKey === 'occ-desk-chair') {
              occBox.position.set(o.pos3[0] + o.size3[0] * 0.14, o.pos3[1] - o.size3[1] * 0.12, o.pos3[2] + 0.04);
              occBox.scale.set(o.size3[0] * 0.72, o.size3[1] * 0.74, Math.min(o.size3[2], 0.32));
            } else if (occKey === 'occ-bed-bench') {
              occBox.position.set(o.pos3[0], o.pos3[1] - o.size3[1] * 0.16, o.pos3[2] + 0.02);
              occBox.scale.set(o.size3[0] * 0.88, o.size3[1] * 0.62, Math.min(o.size3[2], 0.28));
            } else {
              occBox.position.set(o.pos3[0], o.pos3[1], o.pos3[2] + 0.04);
              occBox.scale.set(o.size3[0] * 0.90, o.size3[1] * 0.88, Math.min(o.size3[2], 0.34));
            }
            occBox.userData = { occluder: true, occluderId: occKey };
            scene.add(occBox);
            occluderMeshes.push(occBox);
            raycastTargets.push(occBox);
          }
        }

        // Stream Apple SHARP SPZ asset with real byte progress (desktop 16:9 OR mobile 9:16 only!)
        const assetUrl = meta.assetPath || variantAssets.gaussianSpz;
        const fallbackBytes = Math.round(
          (meta.spzSizeMB ?? defaultMeta.spzSizeMB ?? 12.5) * 1024 * 1024
        );
        const spzBytes = await fetchBinaryWithProgress(
          assetUrl,
          loadAbort.signal,
          fallbackBytes,
          (ratio) => {
            reportLoad('loading', 0.12 + ratio * 0.76, '正在加载阁楼 3D 高斯空间');
          }
        );
        if (disposed) return;

        reportLoad('loading', 0.90, '正在点亮阁楼暖灯与冬夜窗景', true);
        const mesh = new SplatMesh({
          fileBytes: spzBytes,
          fileType: SplatFileType.SPZ,
          fileName: assetUrl.split('/').pop() || 'attic_desktop_sharp.spz',
          worldModifier: livingCtrl.worldModifier,
        });
        mesh.quaternion.set(1, 0, 0, 0);
        scene.add(mesh);
        splatMesh = mesh;
        await mesh.initialized;
        if (disposed) return;

        // -------------------------------------------------------------------
        // PASS 3A: Window-Pane-Masked 3D Falling Snow (strictly inside 4 blue glass panes)
        // Zero Gaussian carving -> zero broken window splats; depth-locked to real 3D window pane!
        // -------------------------------------------------------------------
        if (winMaskTex && meta.window) {
          const winDepth = Math.max(
            meta.window.mullionDepthMeters + 0.04,
            Math.min(meta.window.snowPlaneDepthMeters, meta.window.mullionDepthMeters + 0.25)
          );
          const winGeo = track(
            buildSharpRectPlaneGeometry(meta.window.rect, winDepth, fPx, wPx, hPx)
          );
          windowSnowMat = track(
            new THREE.ShaderMaterial({
              vertexShader: SIMPLE_UV_VERT,
              fragmentShader: WINDOW_SNOW_FRAG,
              uniforms: {
                uMaskTex: { value: winMaskTex },
                uTime: { value: 0 },
                uOpacity: { value: isLite ? 0.42 : 0.60 },
              },
              transparent: true,
              depthTest: false,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            })
          );
          const winSnowMesh = new THREE.Mesh(winGeo, windowSnowMat);
          winSnowMesh.renderOrder = 3;
          scene.add(winSnowMesh);
        }

        // -------------------------------------------------------------------
        // PASS 3A-2: SHARP-Depth-Aligned Dual-Panel Sliding Velvet Curtain Overlay
        // Hidden at idle (`visible = false`) when default Open; draws smoothly from
        // left & right behind the bed pillows when user clicks the window/curtains!
        // -------------------------------------------------------------------
        if (curtainColorTex && curtainMaskTex) {
          const cRect = meta.curtain?.rect ?? variantAssets.curtainRect;
          const cSeam = meta.curtain?.seamU ?? variantAssets.curtainSeamU;
          const fallbackDepth = meta.window ? meta.window.mullionDepthMeters - 0.10 : 4.7;
          const cDepth = meta.curtain?.depthMeters ?? fallbackDepth;
          const curtainGeo = track(buildSharpRectPlaneGeometry(cRect, cDepth, fPx, wPx, hPx));
          curtainMat = track(
            new THREE.ShaderMaterial({
              vertexShader: SIMPLE_UV_VERT,
              fragmentShader: ATTIC_CURTAIN_FRAG,
              uniforms: {
                uColorTex: { value: curtainColorTex },
                uMaskTex: { value: curtainMaskTex },
                uClose: { value: 0.0 },
                uSeamU: { value: cSeam },
              },
              transparent: true,
              depthTest: false,
              depthWrite: false,
            })
          );
          curtainMesh = new THREE.Mesh(curtainGeo, curtainMat);
          curtainMesh.renderOrder = 4;
          curtainMesh.visible = false;
          scene.add(curtainMesh);
        }

        // -------------------------------------------------------------------
        // PASS 3B: Restrained Authentic A-Frame Fairy String Lights Breath (44 real bulbs)
        // -------------------------------------------------------------------
        if (meta.fairyBulbs3D && meta.fairyBulbs3D.length > 0) {
          const n = meta.fairyBulbs3D.length;
          const bPos = new Float32Array(n * 3);
          const bSize = new Float32Array(n);
          const bPhase = new Float32Array(n);
          const bStr = new Float32Array(n);
          const bOrder = new Float32Array(n);
          for (let i = 0; i < n; i++) {
            const b = meta.fairyBulbs3D[i];
            bPos[i * 3] = b.pos[0];
            bPos[i * 3 + 1] = b.pos[1];
            bPos[i * 3 + 2] = b.pos[2];
            bSize[i] = 11.5 + b.strength * 6.5;
            bPhase[i] = i * 2.39996 + b.pos[0] * 7.1;
            bStr[i] = b.strength;
            bOrder[i] = THREE.MathUtils.clamp(b.uv[0], 0, 1);
          }
          const fairyGeo = track(new THREE.BufferGeometry());
          fairyGeo.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
          fairyGeo.setAttribute('aSize', new THREE.BufferAttribute(bSize, 1));
          fairyGeo.setAttribute('aPhase', new THREE.BufferAttribute(bPhase, 1));
          fairyGeo.setAttribute('aStrength', new THREE.BufferAttribute(bStr, 1));
          fairyGeo.setAttribute('aOrder', new THREE.BufferAttribute(bOrder, 1));
          fairyMat = track(
            new THREE.ShaderMaterial({
              vertexShader: FAIRY_BULB_VERT,
              fragmentShader: FAIRY_BULB_FRAG,
              uniforms: {
                uTime: { value: 0 },
                uPixelRatio: { value: getDpr() },
                uReducedMotion: { value: prefersReducedMotion ? 1 : 0 },
                uBrightness: { value: 1.0 },
                uWaveStrength: { value: 0.0 },
                uPulseProgress: { value: -1.0 },
              },
              transparent: true,
              depthTest: false,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            })
          );
          const fairyPts = new THREE.Points(fairyGeo, fairyMat);
          fairyPts.renderOrder = 5;
          scene.add(fairyPts);
        }

        // -------------------------------------------------------------------
        // PASS 3C: Whisper-Subtle Warm Desk Lamp & Sill Candle / Lantern Glows
        // (Steady desk lamp + ultra-gentle candle breath; never pumps whole room brightness!)
        // -------------------------------------------------------------------
        if (meta.lights3D) {
          const specs: Record<string, { base: number; flicker: number; scale: number }> = {
            'desk-lamp': { base: 0.14, flicker: 0.008, scale: 0.72 },
            'sill-candle': { base: 0.22, flicker: 0.055, scale: 0.28 },
            'sill-lantern': { base: 0.18, flicker: 0.032, scale: 0.42 },
            'right-lantern': { base: 0.16, flicker: 0.028, scale: 0.46 },
            'left-nook-candle': { base: 0.16, flicker: 0.042, scale: 0.26 },
          };
          let idx = 0;
          for (const [lid, ldata] of Object.entries(meta.lights3D)) {
            const sp = specs[lid];
            if (!sp) continue;
            const hMat = track(
              new THREE.ShaderMaterial({
                vertexShader: SIMPLE_UV_VERT,
                fragmentShader: RADIAL_GLOW_FRAG,
                uniforms: {
                  uColor: { value: new THREE.Color(1.0, 0.78, 0.42) },
                  uOpacity: { value: sp.base },
                },
                transparent: true,
                depthTest: false,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
              })
            );
            const hMesh = new THREE.Mesh(track(new THREE.PlaneGeometry(sp.scale, sp.scale)), hMat);
            hMesh.position.set(ldata.pos[0], ldata.pos[1], ldata.pos[2] + 0.05);
            hMesh.renderOrder = 3;
            scene.add(hMesh);
            lightHalos.push({
              id: lid,
              mat: hMat,
              baseOpacity: sp.base,
              flickerAmp: sp.flicker,
              phase: idx++ * 2.17 + 0.5,
            });
          }
        }

        isLoaded = true;
        markActive(800);
        setIsReady(true);
        const loadMs = Math.round(performance.now() - tStart);
        (window as unknown as { __atticLoadMs?: number }).__atticLoadMs = loadMs;

        readyRaf1 = window.requestAnimationFrame(() => {
          if (disposed) return;
          readyRaf2 = window.requestAnimationFrame(() => {
            if (disposed) return;
            reportLoad('ready', 1, '秘密阁楼已就绪', true);
          });
        });
      } catch (err) {
        if (disposed || loadAbort.signal.aborted) return;
        console.error('[HiddenAtticGaussianScene] Load failed:', err);
        if (onFallbackRef.current) {
          reportLoad('loading', Math.max(reportedProgress, 0.25), '正在切换至 2.5D 阁楼画卷…', true);
          onFallbackRef.current();
        } else {
          reportLoad('error', reportedProgress, '阁楼加载失败', true, '无法加载阁楼 3D 资源');
        }
      }
    };

    loadAtticGaussian();

    // Raycaster + Foreground Occlusion + Living Priority + Touch Proximity Assist
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const projVec = new THREE.Vector3();
    let hoveredCur: AtticCoreTargetId | AtticLivingTargetId | null = null;
    const FLOOR_EXIT_DWELL_MS = 680;
    let floorExitHoverStartMs = 0;
    let floorExitGlowShown = false;

    const setHoveredState = (next: AtticCoreTargetId | AtticLivingTargetId | null) => {
      if (hoveredCur !== next) {
        hoveredCur = next;
        if (next === 'floor-exit') {
          floorExitHoverStartMs = performance.now();
          if (floorExitGlowShown) {
            floorExitGlowShown = false;
            setFloorExitGlowVisible(false);
          }
        } else {
          floorExitHoverStartMs = 0;
          if (floorExitGlowShown) {
            floorExitGlowShown = false;
            setFloorExitGlowVisible(false);
          }
        }
        setHoveredTarget(next);
      }
    };

    const pickTargetAt = (
      clientX: number,
      clientY: number,
      isTouch = false
    ): AtticCoreTargetId | AtticLivingTargetId | null => {
      if (!isLoaded || interactionLockedRef.current) return null;
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;

      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(raycastTargets, false);

      let occDist = Infinity;
      let bestFg: { id: AtticCoreTargetId | AtticLivingTargetId; dist: number } | null = null;
      let bestBg: { id: AtticCoreTargetId | AtticLivingTargetId; dist: number } | null = null;
      for (let i = 0; i < hits.length; i++) {
        const hit = hits[i];
        const ud = hit.object.userData;
        if (ud?.occluder) {
          occDist = Math.min(occDist, hit.distance);
          continue;
        }
        if (hit.distance > occDist) continue;
        const tid = ud?.targetId as AtticCoreTargetId | AtticLivingTargetId | undefined;
        if (!tid) continue;
        // When the heavy velvet curtains are drawn shut, sill candle & lantern sit behind the curtain
        if (livingCtrl.isCurtainClosed() && (tid === 'sill-candle' || tid === 'sill-lantern')) {
          continue;
        }
        if (ud?.isBackgroundSurface) {
          if (!bestBg || hit.distance < bestBg.dist) bestBg = { id: tid, dist: hit.distance };
        } else if (!bestFg || hit.distance < bestFg.dist) {
          bestFg = { id: tid, dist: hit.distance };
        }
      }
      if (bestFg) return bestFg.id;
      if (bestBg) return bestBg.id;

      // Mobile touch 44px+ ergonomics: if touch finger lands within 30px of a visible foreground anchor
      if (isTouch) {
        let nearestId: AtticCoreTargetId | AtticLivingTargetId | null = null;
        let nearestDistPx = 30;
        const touchCandidates: Array<AtticCoreTargetId | AtticLivingTargetId> = [
          ...activeCoreAnchors.map((a) => a.id),
          ...ATTIC_LIVING_TARGETS.filter(
            (t) =>
              !t.isBackgroundSurface &&
              !(livingCtrl.isCurtainClosed() && (t.id === 'sill-candle' || t.id === 'sill-lantern'))
          ).map((t) => t.id),
        ];
        for (const cid of touchCandidates) {
          const p = activePosMap.get(cid);
          if (!p) continue;
          projVec.set(p[0], p[1], p[2]).project(camera);
          if (projVec.z < -1 || projVec.z > 1) continue;
          const sx = rect.left + (projVec.x * 0.5 + 0.5) * rect.width;
          const sy = rect.top + (-projVec.y * 0.5 + 0.5) * rect.height;
          const d = Math.hypot(clientX - sx, clientY - sy);
          if (d < nearestDistPx) {
            nearestDistPx = d;
            nearestId = cid;
          }
        }
        return nearestId;
      }

      return null;
    };

    const handleSceneTargetClick = (hit: AtticCoreTargetId | AtticLivingTargetId) => {
      if (interactionLockedRef.current || disposed) return;
      markActive(900);
      if (isAtticLivingTarget(hit)) {
        const sfxOn = soundEnabledRef.current;
        const pos = livingCtrl.profile.colliders[hit]?.pos3;
        if (hit === 'pillow-pine') {
          livingCtrl.triggerPillow('pillow-pine', prefersReducedMotion, sfxOn);
          if (pos) triggerSparklesAtPos(pos, 16);
          if (hiddenLetterTimer !== null) window.clearTimeout(hiddenLetterTimer);
          hiddenLetterTimer = window.setTimeout(
            () => {
              hiddenLetterTimer = null;
              if (!disposed && !interactionLockedRef.current) {
                onTriggerHiddenLetterRef.current?.();
              }
            },
            prefersReducedMotion ? 40 : 460
          );
        } else if (hit === 'pillow-burgundy-left' || hit === 'pillow-burgundy-right') {
          livingCtrl.triggerPillow(hit, prefersReducedMotion, sfxOn);
          if (pos) triggerSparklesAtPos(pos, 6);
          showWhisperToast(
            hit === 'pillow-burgundy-right'
              ? '右侧丝绒抱枕 · 轻轻拍松了床尾靠枕'
              : '酒红丝绒抱枕 · 轻轻拍松了床头靠枕'
          );
        } else if (hit === 'wall-wreath') {
          livingCtrl.triggerWreath(prefersReducedMotion, sfxOn);
          if (pos) triggerSparklesAtPos(pos, 10);
        } else if (hit === 'fairy-lights') {
          const nextMode = livingCtrl.cycleFairyLights(prefersReducedMotion, sfxOn);
          if (pos) triggerSparklesAtPos(pos, 12);
          showWhisperToast(
            nextMode === 'wave'
              ? '暖黄灯带 · 切换为星光流波'
              : nextMode === 'dim'
                ? '暖黄灯带 · 调至静谧微亮'
                : '暖黄灯带 · 恢复柔和呼吸'
          );
        } else if (hit === 'desk-lamp') {
          const isNowOn = livingCtrl.toggleDeskLamp(prefersReducedMotion, sfxOn);
          showWhisperToast(isNowOn ? '黄铜台灯 · 暖光已点亮' : '黄铜台灯 · 调至柔和微光');
        } else if (hit === 'sill-lantern') {
          const isNowOn = livingCtrl.toggleSillLantern(prefersReducedMotion, sfxOn);
          showWhisperToast(isNowOn ? '窗台煤油灯 · 烛火柔和摇曳' : '窗台煤油灯 · 调至静谧微火');
        } else if (
          hit === 'sill-candle' ||
          hit === 'left-nook-candle' ||
          hit === 'right-lantern'
        ) {
          const isNowOn = livingCtrl.toggleCandle(hit, prefersReducedMotion, sfxOn);
          if (pos) triggerSparklesAtPos(pos, isNowOn ? 12 : 6);
          const label =
            hit === 'sill-candle'
              ? '窗台蜡烛'
              : hit === 'left-nook-candle'
                ? '壁龛暖烛'
                : '柜角风灯';
          showWhisperToast(isNowOn ? `${label} · 温暖烛火重新燃起` : `${label} · 轻吹熄灭烛火`);
        } else if (hit === 'jewelry-box') {
          livingCtrl.triggerMusicBox(sfxOn);
          if (pos) triggerSparklesAtPos(pos, 14);
          const nextTrackTitle = onCycleSoundtrackRef.current?.();
          showWhisperToast(
            nextTrackTitle
              ? `复古唱片音乐盒 · 已切换《${nextTrackTitle}》`
              : (getAtticLivingTargetById('jewelry-box').toastZh ?? '')
          );
        } else if (hit === 'bench-book') {
          livingCtrl.triggerBook(sfxOn);
          if (pos) triggerSparklesAtPos(pos, 8);
          showWhisperToast(getAtticLivingTargetById('bench-book').toastZh ?? '');
        } else if (hit === 'window-view') {
          const isNowClosed = livingCtrl.toggleCurtain(prefersReducedMotion, sfxOn);
          setCurtainsClosedUi(isNowClosed);
          showWhisperToast(
            isNowClosed
              ? '酒红窗帘 · 轻轻合上，阁楼更显私密温暖'
              : '酒红窗帘 · 缓缓拉开，窗外冬夜飞雪静谧'
          );
        } else if (hit === 'floor-exit') {
          playAtticAcousticCue('floor-exit', sfxOn);
          onReturnDownstairsRef.current?.();
        }
        return;
      }
      onTriggerRef.current(hit);
    };

    // Mouse / Pointer controls (strict >6px drag vs click separation!)
    let isPointerDown = false;
    let isDragging = false;
    let pointerDragged = false;
    let dragMode: 'orbit' | 'pan' = 'orbit';
    let downX = 0;
    let downY = 0;
    let lastX = 0;
    let lastY = 0;
    let lastHoverRaycastAt = 0;

    const getLimits = () =>
      activeVariant === 'mobile' ? ATTIC_SAFE_CAMERA_LIMITS.mobile : ATTIC_SAFE_CAMERA_LIMITS.desktop;

    const onPointerDown = (e: PointerEvent) => {
      if (interactionLockedRef.current || e.pointerType === 'touch') return;
      markActive(600);
      isPointerDown = true;
      isDragging = true;
      pointerDragged = false;
      downX = e.clientX;
      downY = e.clientY;
      lastX = e.clientX;
      lastY = e.clientY;
      dragMode = e.button === 2 || e.shiftKey ? 'pan' : 'orbit';
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      if (interactionLockedRef.current) {
        isDragging = false;
        isPointerDown = false;
        setHoveredState(null);
        return;
      }
      markActive(600);
      if (isPointerDown && Math.hypot(e.clientX - downX, e.clientY - downY) > 6) {
        pointerDragged = true;
      }
      if (isDragging) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        const lim = getLimits();
        if (dragMode === 'orbit') {
          freeTarget.yaw = THREE.MathUtils.clamp(
            freeTarget.yaw - dx * 0.0018,
            -lim.maxYawRad,
            lim.maxYawRad
          );
          freeTarget.pitch = THREE.MathUtils.clamp(
            freeTarget.pitch - dy * 0.0013,
            -lim.maxPitchRad,
            lim.maxPitchRad
          );
        } else {
          freeTarget.truckX = THREE.MathUtils.clamp(
            freeTarget.truckX - dx * 0.0012 * bedPivotZ,
            -lim.maxTruckXFrac * bedPivotZ,
            lim.maxTruckXFrac * bedPivotZ
          );
          freeTarget.truckY = THREE.MathUtils.clamp(
            freeTarget.truckY + dy * 0.0011 * bedPivotZ,
            -lim.maxTruckYFrac * bedPivotZ,
            lim.maxTruckYFrac * bedPivotZ
          );
        }
        return;
      }

      pointerTarget.nx = THREE.MathUtils.clamp((e.clientX / Math.max(1, window.innerWidth)) * 2 - 1, -1, 1);
      pointerTarget.ny = THREE.MathUtils.clamp((e.clientY / Math.max(1, window.innerHeight)) * 2 - 1, -1, 1);
      const nowMs = performance.now();
      if (nowMs - lastHoverRaycastAt >= 32) {
        lastHoverRaycastAt = nowMs;
        setHoveredState(pickTargetAt(e.clientX, e.clientY, false));
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      markActive(400);
      const wasClick = isPointerDown && !pointerDragged && !interactionLockedRef.current;
      isDragging = false;
      isPointerDown = false;
      if (wasClick) {
        const hit = pickTargetAt(e.clientX, e.clientY, false);
        if (hit) {
          handleSceneTargetClick(hit);
        }
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (interactionLockedRef.current) return;
      e.preventDefault();
      markActive(600);
      const lim = getLimits();
      const step = -Math.sign(e.deltaY) * 0.04 * bedPivotZ;
      freeTarget.dolly = THREE.MathUtils.clamp(
        freeTarget.dolly + step,
        lim.minDollyFrac * bedPivotZ,
        lim.maxDollyFrac * bedPivotZ
      );
    };

    const onDoubleClick = () => {
      if (interactionLockedRef.current) return;
      markActive(800);
      applyPresetPose('overview');
    };

    const onPointerLeave = () => {
      isDragging = false;
      isPointerDown = false;
      pointerTarget.nx = 0;
      pointerTarget.ny = 0;
      setHoveredState(null);
    };

    // Mobile Touch controls: strict swipe vs tap distinction (>10px = pan/orbit, tap = raycast pick)
    let touchStartX = 0;
    let touchStartY = 0;
    let touchLastX = 0;
    let touchLastY = 0;
    let touchDragged = false;
    let touchPinching = false;
    let lastPinchDist = 0;

    const onTouchStart = (e: TouchEvent) => {
      if (interactionLockedRef.current) return;
      markActive(700);
      if (e.touches.length === 1) {
        const t = e.touches[0];
        touchStartX = t.clientX;
        touchStartY = t.clientY;
        touchLastX = t.clientX;
        touchLastY = t.clientY;
        touchDragged = false;
        touchPinching = false;
      } else if (e.touches.length === 2) {
        touchPinching = true;
        touchDragged = true;
        lastPinchDist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (interactionLockedRef.current) return;
      markActive(700);
      const lim = getLimits();
      if (e.touches.length === 1 && !touchPinching) {
        const t = e.touches[0];
        if (Math.hypot(t.clientX - touchStartX, t.clientY - touchStartY) > 10) {
          touchDragged = true;
        }
        if (touchDragged) {
          e.preventDefault();
          const dx = t.clientX - touchLastX;
          const dy = t.clientY - touchLastY;
          freeTarget.yaw = THREE.MathUtils.clamp(
            freeTarget.yaw - dx * 0.0022,
            -lim.maxYawRad,
            lim.maxYawRad
          );
          freeTarget.pitch = THREE.MathUtils.clamp(
            freeTarget.pitch - dy * 0.0014,
            -lim.maxPitchRad,
            lim.maxPitchRad
          );
        }
        touchLastX = t.clientX;
        touchLastY = t.clientY;
      } else if (e.touches.length === 2) {
        e.preventDefault();
        const dist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        if (lastPinchDist > 0) {
          freeTarget.dolly = THREE.MathUtils.clamp(
            freeTarget.dolly + (dist - lastPinchDist) * 0.003 * bedPivotZ,
            lim.minDollyFrac * bedPivotZ,
            lim.maxDollyFrac * bedPivotZ
          );
        }
        lastPinchDist = dist;
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (interactionLockedRef.current) return;
      if (e.touches.length === 0) {
        if (!touchDragged && !touchPinching && e.changedTouches.length > 0) {
          const t = e.changedTouches[0];
          const hit = pickTargetAt(t.clientX, t.clientY, true);
          if (hit) {
            if (e.cancelable) e.preventDefault();
            handleSceneTargetClick(hit);
          }
        }
        touchPinching = false;
        lastPinchDist = 0;
      }
    };

    const onResize = () => {
      if (!container || disposed) return;
      markActive(500);
      const w = Math.max(1, container.clientWidth || window.innerWidth);
      const h = Math.max(1, container.clientHeight || window.innerHeight);
      const dpr = getDpr();
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.fov = computeCoverFovDeg(sceneMeta.fovYDeg, camera.aspect, presetCur.overscan, artAspect);
      camera.updateProjectionMatrix();
      if (fairyMat) fairyMat.uniforms.uPixelRatio.value = dpr;
      if (giftSparkleMat) giftSparkleMat.uniforms.uPixelRatio.value = dpr;
    };

    const onVisibility = () => {
      paused = document.hidden;
    };

    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const onReducedMotion = (ev: MediaQueryListEvent) => {
      prefersReducedMotion = ev.matches;
      if (fairyMat) fairyMat.uniforms.uReducedMotion.value = ev.matches ? 1 : 0;
    };
    mq?.addEventListener('change', onReducedMotion);

    const dom = renderer.domElement;
    const onContextMenu = (e: MouseEvent) => e.preventDefault();
    window.addEventListener('resize', onResize, { passive: true });
    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('pointerleave', onPointerLeave, { passive: true });
    dom.addEventListener('wheel', onWheel, { passive: false });
    dom.addEventListener('dblclick', onDoubleClick);
    dom.addEventListener('contextmenu', onContextMenu);
    dom.addEventListener('touchstart', onTouchStart, { passive: true });
    dom.addEventListener('touchmove', onTouchMove, { passive: false });
    dom.addEventListener('touchend', onTouchEnd, { passive: false });
    document.addEventListener('visibilitychange', onVisibility);

    let lastTime = performance.now();
    let elapsed = 0;
    let snowElapsed = 0;
    let fpsFrames = 0;
    let fpsLast = performance.now();
    let currentFps = 60;
    let lastPinUpdateAt = 0;
    let renderedFrames = 0;
    let skippedFrames = 0;
    let lastTargetFps = 60;
    let livingActivePrev = false;
    let anySparklePrev = false;
    let anyAuraSettlingPrev = false;

    // Decoupled MediaPipe hand-gesture bridge state (mirrors 1F Vintage Noel: zero extra loops!)
    let gestureWasActive = false;
    let gestureHoverOwned = false;
    let lastGestureTimestamp = 0;
    let lastPinchSequence = 0;
    let lastGestureHoverId: AtticCoreTargetId | AtticLivingTargetId | null = null;
    let lastGestureHoverAt = 0;
    let magnetTargetId: AtticCoreTargetId | AtticLivingTargetId | null = null;
    let fistOverviewHoldStart = 0;
    let fistOverviewTriggered = false;
    let palmHoldStart = 0;
    let palmAdjustedSinceSnap = false;
    let palmSnappedThisHold = false;
    const ATTIC_PRESET_LABELS: Record<AtticViewPreset, string> = {
      overview: '阁楼全景',
      desk: '左侧书桌',
      bed: '窗前床榻',
      memories: '礼物与相框',
    };
    const ATTIC_BG_SURFACE_IDS = new Set<string>(['window-view', 'floor-exit']);

    const resolveAtticGestureTargetWithMagnet = (
      localX: number,
      localY: number,
      rect: DOMRect
    ): {
      hitId: AtticCoreTargetId | AtticLivingTargetId | null;
      snappedX: number;
      snappedY: number;
      isMagnetSnapped: boolean;
    } => {
      const rw = Math.max(1, rect.width);
      const rh = Math.max(1, rect.height);
      const directHit = pickTargetAt(rect.left + localX, rect.top + localY, false);
      const directIsForeground = Boolean(directHit && !ATTIC_BG_SURFACE_IDS.has(directHit));

      const projectAnchor = (id: AtticCoreTargetId | AtticLivingTargetId) => {
        const p = activePosMap.get(id);
        if (!p) return null;
        projVec.set(p[0], p[1], p[2]).project(camera);
        if (projVec.z < -1 || projVec.z > 1) return null;
        return {
          x: (projVec.x * 0.5 + 0.5) * rw,
          y: (-projVec.y * 0.5 + 0.5) * rh,
        };
      };

      const enterR = isMobileProfile ? 44 : 54;
      const exitR = isMobileProfile ? 56 : 68;

      if (directIsForeground && directHit) {
        magnetTargetId = directHit;
        const pos = projectAnchor(directHit);
        if (pos) {
          return {
            hitId: directHit,
            snappedX: (localX + (pos.x - localX) * 0.28) / rw,
            snappedY: (localY + (pos.y - localY) * 0.28) / rh,
            isMagnetSnapped: true,
          };
        }
        return {
          hitId: directHit,
          snappedX: localX / rw,
          snappedY: localY / rh,
          isMagnetSnapped: false,
        };
      }

      let bestId: AtticCoreTargetId | AtticLivingTargetId | null = null;
      let bestDist = Infinity;
      let bestX = localX;
      let bestY = localY;
      let bestLimit = enterR;

      const consider = (id: AtticCoreTargetId | AtticLivingTargetId) => {
        if (
          livingCtrl.isCurtainClosed() &&
          (id === 'sill-candle' || id === 'sill-lantern')
        ) {
          return;
        }
        const pos = projectAnchor(id);
        if (!pos) return;
        const limit = id === magnetTargetId ? exitR : enterR;
        const d = Math.hypot(pos.x - localX, pos.y - localY);
        if (d <= limit && d < bestDist) {
          bestDist = d;
          bestId = id;
          bestX = pos.x;
          bestY = pos.y;
          bestLimit = limit;
        }
      };

      for (let i = 0; i < activeCoreAnchors.length; i++) {
        consider(activeCoreAnchors[i].id);
      }
      for (let i = 0; i < ATTIC_LIVING_TARGETS.length; i++) {
        const liv = ATTIC_LIVING_TARGETS[i];
        if (!liv.isBackgroundSurface) {
          consider(liv.id);
        }
      }

      if (bestId) {
        magnetTargetId = bestId;
        const closeness = 1 - Math.min(1, bestDist / Math.max(1, bestLimit));
        const pull = 0.34 + 0.42 * closeness;
        return {
          hitId: bestId,
          snappedX: (localX + (bestX - localX) * pull) / rw,
          snappedY: (localY + (bestY - localY) * pull) / rh,
          isMagnetSnapped: true,
        };
      }

      magnetTargetId = null;
      return {
        hitId: directHit,
        snappedX: localX / rw,
        snappedY: localY / rh,
        isMagnetSnapped: false,
      };
    };

    // Expose deterministic QA & thermal/power telemetry cleanly on window
    const debugHandle = {
      getStats: () => ({
        engine: 'gaussian',
        variant: activeVariant,
        isMobileHardware,
        dpr: +renderer.getPixelRatio().toFixed(2),
        loaded: isLoaded,
        fps: Math.round(currentFps * 10) / 10,
        targetFps: lastTargetFps,
        renderedFrames,
        skippedFrames,
        sortCount: sparkSortCount,
        sparkConfig: {
          maxStdDev: +sparkMaxStdDev.toFixed(3),
          minAlpha: +sparkMinAlpha.toFixed(5),
          maxPixelRadius: sparkMaxPixelRadius,
          clipXY: sparkClipXY,
          sortDistance: sparkSortDistance,
        },
        loadMs: (window as unknown as { __atticLoadMs?: number }).__atticLoadMs ?? null,
        numGaussians: sceneMeta.numGaussians,
        spzSizeMB: sceneMeta.spzSizeMB ?? null,
        cameraPos: camera.position.toArray().map((n) => +n.toFixed(3)),
        orbitPivotZ: +bedPivotZ.toFixed(3),
        cameraFov: +camera.fov.toFixed(2),
        isPortrait: activeVariant === 'mobile',
        hoveredTarget: hoveredCur,
        activeTarget: activeTargetRef.current,
        locked: interactionLockedRef.current,
        living: livingCtrl.getDebugState(),
      }),
      setOrbit: (yawRad: number, pitchRad: number, dollyFrac = 0) => {
        markActive(800);
        const lim = getLimits();
        freeTarget.yaw = THREE.MathUtils.clamp(yawRad, -lim.maxYawRad, lim.maxYawRad);
        freeTarget.pitch = THREE.MathUtils.clamp(pitchRad, -lim.maxPitchRad, lim.maxPitchRad);
        freeTarget.dolly = THREE.MathUtils.clamp(
          dollyFrac * bedPivotZ,
          lim.minDollyFrac * bedPivotZ,
          lim.maxDollyFrac * bedPivotZ
        );
      },
      getAnchorScreenPositions: () => {
        const rect = renderer.domElement.getBoundingClientRect();
        const out: Record<string, { x: number; y: number; visible: boolean }> = {};
        for (const anchor of activeCoreAnchors) {
          const p = activePosMap.get(anchor.id);
          if (!p) continue;
          projVec.set(p[0], p[1], p[2]).project(camera);
          out[anchor.id] = {
            x: Math.round(rect.left + (projVec.x * 0.5 + 0.5) * rect.width),
            y: Math.round(rect.top + (-projVec.y * 0.5 + 0.5) * rect.height),
            visible: projVec.z >= -1 && projVec.z <= 1,
          };
        }
        return out;
      },
      getLivingAnchorScreenPositions: () => {
        const rect = renderer.domElement.getBoundingClientRect();
        const out: Record<string, { x: number; y: number; visible: boolean }> = {};
        for (const t of ATTIC_LIVING_TARGETS) {
          const p = activePosMap.get(t.id);
          if (!p) continue;
          projVec.set(p[0], p[1], p[2]).project(camera);
          out[t.id] = {
            x: Math.round(rect.left + (projVec.x * 0.5 + 0.5) * rect.width),
            y: Math.round(rect.top + (-projVec.y * 0.5 + 0.5) * rect.height),
            visible: projVec.z >= -1 && projVec.z <= 1,
          };
        }
        return out;
      },
      triggerTarget: (id: AtticCoreTargetId) => {
        onTriggerRef.current(id);
      },
      triggerLivingTarget: (id: AtticLivingTargetId) => {
        handleSceneTargetClick(id);
      },
      toggleCurtain: () => {
        handleSceneTargetClick('window-view');
      },
    };
    (window as unknown as { __atticDebug?: typeof debugHandle }).__atticDebug = debugHandle;

    const tick = (now: number) => {
      if (disposed) return;
      rafId = window.requestAnimationFrame(tick);
      if (paused) {
        lastTime = now;
        return;
      }

      const locked = interactionLockedRef.current;
      const gf = gestureInputRef.current?.current ?? null;
      const gestureTrackingNow = Boolean(gf && gf.enabled && gf.isPresent && !locked && isLoaded);
      if (gestureTrackingNow) {
        markActive(350);
      }

      const pxGoal = locked || prefersReducedMotion ? 0 : pointerTarget.nx;
      const pyGoal = locked || prefersReducedMotion ? 0 : pointerTarget.ny;
      const cameraSettling =
        Math.abs(presetTarget.posFrac[0] - presetCur.posFrac[0]) > 0.001 ||
        Math.abs(presetTarget.posFrac[1] - presetCur.posFrac[1]) > 0.001 ||
        Math.abs(presetTarget.posFrac[2] - presetCur.posFrac[2]) > 0.001 ||
        Math.abs(presetTarget.targetFrac[0] - presetCur.targetFrac[0]) > 0.001 ||
        Math.abs(presetTarget.targetFrac[1] - presetCur.targetFrac[1]) > 0.001 ||
        Math.abs(presetTarget.targetFrac[2] - presetCur.targetFrac[2]) > 0.001 ||
        Math.abs(freeTarget.yaw - freeCur.yaw) > 0.0015 ||
        Math.abs(freeTarget.pitch - freeCur.pitch) > 0.0015 ||
        Math.abs(freeTarget.truckX - freeCur.truckX) > 0.002 ||
        Math.abs(freeTarget.truckY - freeCur.truckY) > 0.002 ||
        Math.abs(freeTarget.dolly - freeCur.dolly) > 0.002 ||
        Math.abs(pxGoal - pointerCur.nx) > 0.008 ||
        Math.abs(pyGoal - pointerCur.ny) > 0.008;

      const recentlyActive =
        now - lastActivityAt < 1400 ||
        cameraSettling ||
        livingActivePrev ||
        anySparklePrev ||
        anyAuraSettlingPrev;

      // ProMotion-style adaptive frame pacing (mirrors 1F Vintage Noel + cools high-refresh 120Hz/144Hz screens!):
      // - Active interaction / living animation: 60fps cap (prevents 120Hz/144Hz displays burning 2x GPU power)
      // - Calm idle viewing: 30fps (slow fairy light breath & sparse window snow stay silky at ~50-75% lower GPU load)
      // - Modal open & settled: 15fps on mobile / 24fps on desktop (blurred background stays softly alive while cooling)
      const targetFps = !isLoaded
        ? 30
        : locked
          ? cameraSettling
            ? 45
            : isMobileHardware
              ? 15
              : 24
          : recentlyActive
            ? 60
            : 30;
      lastTargetFps = targetFps;

      const rawDtMs = now - lastTime;
      if (targetFps > 0 && rawDtMs < 1000 / targetFps - 1.5) {
        skippedFrames += 1;
        return;
      }

      const dt = Math.min(0.08, Math.max(0.001, rawDtMs / 1000));
      lastTime = now;
      renderedFrames += 1;
      if (!prefersReducedMotion) {
        elapsed += dt;
      }

      // Consume decoupled local MediaPipe hand-gesture frame (Open Palm orbit, Point+Magnet hover, Pinch click)
      const gestureActiveNow = Boolean(
        gf && gf.enabled && gf.isPresent && !locked && isLoaded && now >= gf.sceneCooldownUntil
      );
      if (gestureActiveNow && gf) {
        gestureWasActive = true;
        const isNewSample = gf.timestamp !== lastGestureTimestamp;
        lastGestureTimestamp = gf.timestamp;

        if (gf.gesture === 'FIST') {
          if (gestureHoverOwned) {
            setHoveredState(null);
            gestureHoverOwned = false;
          }
          gf.hoveredTargetId = null;
          gf.isMagnetSnapped = false;
          magnetTargetId = null;
          palmHoldStart = 0;
          palmAdjustedSinceSnap = false;
          palmSnappedThisHold = false;
          // Hold FIST briefly (0.42s) -> smoothly return to Overview (阁楼全景)!
          if (fistOverviewHoldStart === 0) {
            fistOverviewHoldStart = now;
          } else if (!fistOverviewTriggered && now - fistOverviewHoldStart >= 420) {
            fistOverviewTriggered = true;
            applyPresetPose('overview');
            onSelectViewPresetRef.current?.('overview');
            showWhisperToast('手势视角 · 已切换至阁楼全景');
          }
        } else if (gf.gesture === 'IDLE') {
          fistOverviewHoldStart = 0;
          fistOverviewTriggered = false;
          palmHoldStart = 0;
          palmAdjustedSinceSnap = false;
          palmSnappedThisHold = false;
          if (gestureHoverOwned) {
            setHoveredState(null);
            gestureHoverOwned = false;
          }
          gf.hoveredTargetId = null;
          gf.isMagnetSnapped = false;
          magnetTargetId = null;
        } else if (gf.gesture === 'OPEN_PALM') {
          fistOverviewHoldStart = 0;
          fistOverviewTriggered = false;
          if (gestureHoverOwned) {
            setHoveredState(null);
            gestureHoverOwned = false;
          }
          gf.hoveredTargetId = null;
          gf.isMagnetSnapped = false;
          magnetTargetId = null;
          if (isNewSample && !prefersReducedMotion) {
            const moveMag = Math.hypot(gf.palmDx, gf.palmDy);
            if (moveMag > 0.0042) {
              palmAdjustedSinceSnap = true;
              palmSnappedThisHold = false;
              palmHoldStart = now;
            } else if (palmHoldStart === 0) {
              palmHoldStart = now;
            }
            const limG = getLimits();
            const yawSens = isMobileProfile ? 1.15 : 1.45;
            const pitchSens = isMobileProfile ? 0.72 : 0.88;
            freeTarget.yaw = THREE.MathUtils.clamp(
              freeTarget.yaw - gf.palmDx * yawSens,
              -limG.maxYawRad,
              limG.maxYawRad
            );
            freeTarget.pitch = THREE.MathUtils.clamp(
              freeTarget.pitch - gf.palmDy * pitchSens,
              -limG.maxPitchRad,
              limG.maxPitchRad
            );
          }
          // Hold open palm steady (0.62s) after adjusting -> snap smoothly to the nearest visual anchor!
          if (
            palmAdjustedSinceSnap &&
            !palmSnappedThisHold &&
            palmHoldStart > 0 &&
            now - palmHoldStart >= 620
          ) {
            palmSnappedThisHold = true;
            palmAdjustedSinceSnap = false;
            const curLookX =
              presetCur.targetFrac[0] - Math.sin(freeCur.yaw) * 0.95;
            const nearest: AtticViewPreset =
              curLookX < -0.075
                ? 'desk'
                : curLookX > 0.075
                  ? 'memories'
                  : 'bed';
            applyPresetPose(nearest);
            onSelectViewPresetRef.current?.(nearest);
            showWhisperToast(`手势视角 · 已切换至${ATTIC_PRESET_LABELS[nearest]}`);
          }
          pointerTarget.nx *= 0.88;
          pointerTarget.ny *= 0.88;
        } else if (gf.gesture === 'POINT' || gf.gesture === 'PINCH') {
          fistOverviewHoldStart = 0;
          fistOverviewTriggered = false;
          palmHoldStart = 0;
          palmAdjustedSinceSnap = false;
          palmSnappedThisHold = false;
          const rect = renderer.domElement.getBoundingClientRect();
          if (gf.gesture === 'POINT') {
            const res = resolveAtticGestureTargetWithMagnet(
              gf.pointerX * rect.width,
              gf.pointerY * rect.height,
              rect
            );
            setHoveredState(res.hitId);
            gestureHoverOwned = true;
            gf.hoveredTargetId = res.hitId;
            gf.snappedX = res.snappedX;
            gf.snappedY = res.snappedY;
            gf.isMagnetSnapped = res.isMagnetSnapped;
            if (res.hitId) {
              lastGestureHoverId = res.hitId;
              lastGestureHoverAt = now;
            }
          }
          if (gf.pinchSequence !== lastPinchSequence) {
            lastPinchSequence = gf.pinchSequence;
            if (gf.pinchSequence > gf.consumedPinchSequence) {
              const pinchRes = resolveAtticGestureTargetWithMagnet(
                gf.pinchX * rect.width,
                gf.pinchY * rect.height,
                rect
              );
              let pinchHit = pinchRes.hitId;
              if (!pinchHit && lastGestureHoverId && now - lastGestureHoverAt < 280) {
                pinchHit = lastGestureHoverId;
              }
              if (pinchHit) {
                handleSceneTargetClick(pinchHit);
              }
            }
          }
        }
      } else if (gestureWasActive) {
        gestureWasActive = false;
        freeTarget.yaw = freeCur.yaw;
        freeTarget.pitch = freeCur.pitch;
        if (gestureHoverOwned) {
          setHoveredState(null);
          gestureHoverOwned = false;
        }
        if (gf) {
          gf.hoveredTargetId = null;
          gf.isMagnetSnapped = false;
          lastPinchSequence = gf.pinchSequence;
        }
        magnetTargetId = null;
        lastGestureHoverId = null;
        fistOverviewHoldStart = 0;
        fistOverviewTriggered = false;
        palmHoldStart = 0;
        palmAdjustedSinceSnap = false;
        palmSnappedThisHold = false;
      } else if (gf) {
        gf.isMagnetSnapped = false;
        magnetTargetId = null;
        lastPinchSequence = gf.pinchSequence;
      }

      fpsFrames++;
      if (now - fpsLast >= 600) {
        currentFps = (fpsFrames * 1000) / (now - fpsLast);
        fpsFrames = 0;
        fpsLast = now;
      }

      // Smooth damped preset & user orbit interpolation
      const camLerp = 1 - Math.exp(-dt * 5.2);
      for (let i = 0; i < 3; i++) {
        presetCur.posFrac[i] += (presetTarget.posFrac[i] - presetCur.posFrac[i]) * camLerp;
        presetCur.targetFrac[i] += (presetTarget.targetFrac[i] - presetCur.targetFrac[i]) * camLerp;
      }
      presetCur.overscan += (presetTarget.overscan - presetCur.overscan) * camLerp;
      presetCur.parallaxScale += (presetTarget.parallaxScale - presetCur.parallaxScale) * camLerp;

      const freeLerp = 1 - Math.exp(-dt * 6.2);
      freeCur.yaw += (freeTarget.yaw - freeCur.yaw) * freeLerp;
      freeCur.pitch += (freeTarget.pitch - freeCur.pitch) * freeLerp;
      freeCur.truckX += (freeTarget.truckX - freeCur.truckX) * freeLerp;
      freeCur.truckY += (freeTarget.truckY - freeCur.truckY) * freeLerp;
      freeCur.dolly += (freeTarget.dolly - freeCur.dolly) * freeLerp;

      const ptrLerp = 1 - Math.exp(-dt * 4.6);
      const pxT = interactionLockedRef.current || prefersReducedMotion ? 0 : pointerTarget.nx;
      const pyT = interactionLockedRef.current || prefersReducedMotion ? 0 : pointerTarget.ny;
      pointerCur.nx += (pxT - pointerCur.nx) * ptrLerp;
      pointerCur.ny += (pyT - pointerCur.ny) * ptrLerp;

      // True bed-centered 3D spherical orbit (identical orbital math to 1F Vintage Noel's tree-centered rig):
      // Pivot sits right on the central bed (`z = -bedPivotZ`) while the camera swings in a 3D arc around it!
      const lim = getLimits();
      const allowBreath = !interactionLockedRef.current && !prefersReducedMotion;
      const breathYaw = allowBreath ? Math.sin(elapsed * 0.42) * 0.004 : 0;
      const breathPitch = allowBreath ? Math.cos(elapsed * 0.31) * 0.002 : 0;

      const ptrYaw = -(pointerCur.nx * lim.parallaxYawRad + breathYaw) * presetCur.parallaxScale;
      const ptrPitch = -(pointerCur.ny * lim.parallaxPitchRad + breathPitch) * presetCur.parallaxScale;

      const totalYaw = ptrYaw + freeCur.yaw;
      const totalPitch = ptrPitch + freeCur.pitch;

      basePosVec.set(
        presetCur.posFrac[0] * bedPivotZ,
        presetCur.posFrac[1] * bedPivotZ,
        presetCur.posFrac[2] * bedPivotZ
      );
      baseLookVec.set(
        presetCur.targetFrac[0] * bedPivotZ,
        presetCur.targetFrac[1] * bedPivotZ,
        presetCur.targetFrac[2] * bedPivotZ
      );

      orbitLookVec.set(
        baseLookVec.x + freeCur.truckX,
        baseLookVec.y + freeCur.truckY,
        baseLookVec.z
      );

      orbitOffsetVec.subVectors(basePosVec, baseLookVec);
      const radius = Math.max(0.45 * bedPivotZ, orbitOffsetVec.length() - freeCur.dolly);
      orbitOffsetVec.normalize().multiplyScalar(radius);

      const cosY = Math.cos(totalYaw);
      const sinY = Math.sin(totalYaw);
      const rx = orbitOffsetVec.x * cosY + orbitOffsetVec.z * sinY;
      const rz = -orbitOffsetVec.x * sinY + orbitOffsetVec.z * cosY;

      const cosP = Math.cos(totalPitch);
      const sinP = Math.sin(totalPitch);
      const ry = orbitOffsetVec.y * cosP - rz * sinP;
      const rz2 = orbitOffsetVec.y * sinP + rz * cosP;

      camera.position.set(orbitLookVec.x + rx, orbitLookVec.y + ry, orbitLookVec.z + rz2);
      camera.lookAt(orbitLookVec);
      camera.updateMatrixWorld();

      const desiredFov = computeCoverFovDeg(
        sceneMeta.fovYDeg,
        camera.aspect,
        presetCur.overscan,
        artAspect
      );
      if (Math.abs(camera.fov - desiredFov) > 0.015) {
        camera.fov = desiredFov;
        camera.updateProjectionMatrix();
      }

      // Update real-time GPU 3DGS living deformations (3 bed pillows + wall wreath + lamp/lantern dimming)
      const ls = livingCtrl.update(dt);
      livingActivePrev = ls.splatDirty || ls.anyAnimating;
      if (isLoaded && splatMesh && ls.splatDirty) {
        splatMesh.updateVersion();
      }
      if (!prefersReducedMotion) {
        snowElapsed += dt * (1.0 + ls.windowFlurry * 1.45);
      }

      // Update dual-panel sliding burgundy velvet curtains (0 GPU cost when open!)
      if (curtainMat && curtainMesh) {
        const closeAmt = ls.curtainCloseAmount;
        curtainMat.uniforms.uClose.value = closeAmt;
        curtainMesh.visible = closeAmt > 0.002;
      }

      // Fade window snowfall & sill candle/lantern halos cleanly behind the closing velvet drapes
      const snowCurtainFade = 1 - THREE.MathUtils.smoothstep(ls.curtainCloseAmount, 0.22, 0.86);
      const sillCurtainFade = 1 - THREE.MathUtils.smoothstep(ls.curtainCloseAmount, 0.16, 0.78);

      // Update restrained atmospheric shaders
      if (fairyMat) {
        fairyMat.uniforms.uTime.value = elapsed;
        fairyMat.uniforms.uBrightness.value = ls.fairyBrightness;
        fairyMat.uniforms.uWaveStrength.value = ls.fairyWaveStrength;
        fairyMat.uniforms.uPulseProgress.value = ls.fairyPulseProgress;
      }
      if (windowSnowMat) {
        windowSnowMat.uniforms.uTime.value = snowElapsed;
        const baseSnowOp = isLite ? 0.42 : 0.60;
        windowSnowMat.uniforms.uOpacity.value =
          Math.min(0.92, baseSnowOp + ls.windowFlurry * 0.28) * snowCurtainFade;
      }
      for (let i = 0; i < lightHalos.length; i++) {
        const h = lightHalos[i];
        const flicker = prefersReducedMotion
          ? 0
          : Math.sin(elapsed * 2.6 + h.phase) * 0.6 + Math.sin(elapsed * 5.1 + h.phase * 1.4) * 0.4;
        let dimMul = 1;
        let surgeAdd = 0;
        if (h.id === 'desk-lamp') {
          dimMul = 1 - ls.deskLampDim * 0.82;
        } else if (h.id === 'sill-lantern') {
          dimMul = (1 - ls.sillLanternDim * 0.82) * sillCurtainFade;
        } else if (h.id === 'sill-candle') {
          dimMul = (1 - ls.sillCandleDim * 0.94) * sillCurtainFade;
          surgeAdd = ls.sillCandleSurge * 0.24 * sillCurtainFade;
        } else if (h.id === 'left-nook-candle') {
          dimMul = 1 - ls.nookCandleDim * 0.94;
          surgeAdd = ls.nookCandleSurge * 0.22;
        } else if (h.id === 'right-lantern') {
          dimMul = 1 - ls.rightLanternDim * 0.92;
          surgeAdd = ls.rightLanternSurge * 0.22;
        }
        h.mat.uniforms.uOpacity.value = Math.max(
          0,
          (h.baseOpacity + flicker * h.flickerAmp) * dimMul + surgeAdd
        );
      }

      // Delayed warm micro-glow on the bed-front Persian rug floor exit (emerges ONLY after dwelling >= 680ms!)
      if (!interactionLockedRef.current && hoveredCur === 'floor-exit') {
        markActive(250);
        if (
          !floorExitGlowShown &&
          floorExitHoverStartMs > 0 &&
          now - floorExitHoverStartMs >= FLOOR_EXIT_DWELL_MS
        ) {
          floorExitGlowShown = true;
          setFloorExitGlowVisible(true);
        }
      } else if (floorExitGlowShown) {
        floorExitGlowShown = false;
        setFloorExitGlowVisible(false);
      }

      // Subtle warm/cool hover aura updates (aggressively culled via visible=false when idle!)
      let anyAuraSettling = false;
      hoverAuraMap.forEach((aura, id) => {
        const isFloorExit = id === 'floor-exit';
        const active =
          !interactionLockedRef.current &&
          (isFloorExit
            ? floorExitGlowShown
            : hoveredCur === id || activeTargetRef.current === id);
        const goal = active
          ? isFloorExit
            ? 0.24 + (prefersReducedMotion ? 0 : Math.sin(elapsed * 2.4) * 0.04)
            : id === 'window-view'
              ? 0.14
              : 0.32
          : 0.0;
        if (goal === 0 && aura.curOpacity <= 0.008) {
          if (aura.mesh.visible) {
            aura.curOpacity = 0;
            aura.mat.uniforms.uOpacity.value = 0;
            aura.mesh.visible = false;
          }
          return;
        }
        aura.curOpacity += (goal - aura.curOpacity) * (1 - Math.exp(-dt * (isFloorExit ? 4.5 : 9.0)));
        if (Math.abs(goal - aura.curOpacity) > 0.01) {
          anyAuraSettling = true;
        }
        aura.mesh.visible = aura.curOpacity > 0.008;
        if (aura.mesh.visible) {
          aura.mat.uniforms.uOpacity.value = aura.curOpacity;
        }
      });
      anyAuraSettlingPrev = anyAuraSettling;

      // Update gift-open rising golden sparkles if active (culled via visible=false when idle!)
      let anySparkle = false;
      for (let i = 0; i < SPARKLE_COUNT; i++) {
        if (spLife[i] <= 0) continue;
        anySparkle = true;
        spLife[i] -= dt;
        if (spLife[i] <= 0) {
          spAlpha[i] = 0;
        } else {
          spPos[i * 3] += spVel[i * 3] * dt;
          spPos[i * 3 + 1] += spVel[i * 3 + 1] * dt;
          spPos[i * 3 + 2] += spVel[i * 3 + 2] * dt;
          const frac = spLife[i] / spMaxLife[i];
          spAlpha[i] = Math.sin(frac * Math.PI) * 0.85;
        }
      }
      anySparklePrev = anySparkle;
      giftSparklesPoints.visible = anySparkle;
      if (anySparkle && giftSparklePosAttr && giftSparkleAlphaAttr) {
        giftSparklePosAttr.needsUpdate = true;
        giftSparkleAlphaAttr.needsUpdate = true;
      }

      renderer.render(scene, camera);

      // Update projected hotspot pins at ~15Hz ONLY when user toggles hotspot hints
      if (isLoaded && showHotspotsRef.current && now - lastPinUpdateAt > 65) {
        lastPinUpdateAt = now;
        const rect = renderer.domElement.getBoundingClientRect();
        const padX = Math.min(62, rect.width * 0.16);
        const padY = 54;
        const nextPins: ProjectedPin[] = [];
        for (const anchor of activeCoreAnchors) {
          const p = activePosMap.get(anchor.id);
          if (!p) continue;
          projVec.set(p[0], p[1], p[2]).project(camera);
          const rawX = (projVec.x * 0.5 + 0.5) * rect.width;
          const rawY = (-projVec.y * 0.5 + 0.5) * rect.height;
          const visible =
            projVec.z >= -1 &&
            projVec.z <= 1 &&
            rawX >= -26 &&
            rawX <= rect.width + 26 &&
            rawY >= padY &&
            rawY <= rect.height - padY;
          nextPins.push({
            id: anchor.id,
            x: Math.max(padX, Math.min(rect.width - padX, rawX)),
            y: Math.max(padY, Math.min(rect.height - padY, rawY)),
            visible,
          });
        }
        const floorPos = activePosMap.get('floor-exit');
        if (floorPos) {
          projVec.set(floorPos[0], floorPos[1], floorPos[2]).project(camera);
          const rawX = (projVec.x * 0.5 + 0.5) * rect.width;
          const rawY = (-projVec.y * 0.5 + 0.5) * rect.height;
          const visible =
            projVec.z >= -1 &&
            projVec.z <= 1 &&
            rawX >= -26 &&
            rawX <= rect.width + 26 &&
            rawY >= padY &&
            rawY <= rect.height - 28;
          nextPins.push({
            id: 'floor-exit',
            x: Math.max(padX, Math.min(rect.width - padX, rawX)),
            y: Math.max(padY, Math.min(rect.height - 44, rawY)),
            visible,
          });
        }
        setProjectedPins(nextPins);
      }
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      disposed = true;
      loadAbort.abort();
      if (hiddenLetterTimer !== null) window.clearTimeout(hiddenLetterTimer);
      if (toastTimer !== null) window.clearTimeout(toastTimer);
      window.cancelAnimationFrame(rafId);
      window.cancelAnimationFrame(readyRaf1);
      window.cancelAnimationFrame(readyRaf2);
      controlApiRef.current = null;
      delete (window as unknown as { __atticDebug?: unknown }).__atticDebug;

      window.removeEventListener('resize', onResize);
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointerleave', onPointerLeave);
      dom.removeEventListener('wheel', onWheel);
      dom.removeEventListener('dblclick', onDoubleClick);
      dom.removeEventListener('contextmenu', onContextMenu);
      dom.removeEventListener('touchstart', onTouchStart);
      dom.removeEventListener('touchmove', onTouchMove);
      dom.removeEventListener('touchend', onTouchEnd);
      document.removeEventListener('visibilitychange', onVisibility);
      mq?.removeEventListener('change', onReducedMotion);

      if (splatMesh) {
        scene.remove(splatMesh);
        splatMesh.dispose();
        splatMesh = null;
      }
      scene.remove(spark);
      for (const r of disposables) {
        r.dispose();
      }
      renderer.dispose();
      if (dom.parentNode) {
        dom.parentNode.removeChild(dom);
      }
    };
  }, [isLite]);

  const effectiveHoveredTarget =
    hoveredTarget === 'floor-exit' && !floorExitGlowVisible ? null : hoveredTarget;

  const hoveredDef = effectiveHoveredTarget
    ? effectiveHoveredTarget === 'window-view'
      ? {
          ...getAtticLivingTargetById('window-view'),
          hintZh: curtainsClosedUi
            ? '拉开酒红窗帘，重赏冬夜雪林'
            : '轻拉酒红窗帘，收起冬夜雪景',
        }
      : isAtticLivingTarget(effectiveHoveredTarget)
        ? getAtticLivingTargetById(effectiveHoveredTarget)
        : getAtticAnchorById(effectiveHoveredTarget)
    : null;

  return (
    <div
      ref={containerRef}
      data-attic-scene="gaussian"
      data-attic-variant={detectAtticVariant()}
      data-attic-ready={isReady}
      data-attic-floor-exit-glow={floorExitGlowVisible ? 'true' : 'false'}
      className="relative w-full h-full overflow-hidden select-none"
      style={{
        backgroundColor: '#120a07',
        cursor: effectiveHoveredTarget && !interactionLocked ? 'pointer' : 'grab',
      }}
    >
      {/* Optional Discreet 3D-Projected Hotspot Pins (ONLY rendered when user toggles Hints on!) */}
      {showHotspots && !interactionLocked && (
        <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
          {projectedPins.map((pin) => {
            if (!pin.visible) return null;
            const isFloorExitPin = pin.id === 'floor-exit';
            const def = isFloorExitPin
              ? getAtticLivingTargetById('floor-exit')
              : getAtticAnchorById(pin.id as AtticCoreTargetId);
            return (
              <button
                key={pin.id}
                type="button"
                onClick={() => {
                  if (isFloorExitPin) {
                    playAtticAcousticCue('floor-exit', soundEnabled);
                    onReturnDownstairs?.();
                  } else {
                    onTriggerCoreTarget(pin.id as AtticCoreTargetId);
                  }
                }}
                data-attic-pin={pin.id}
                className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 group flex items-center gap-1.5 min-w-[44px] min-h-[44px] justify-center cursor-pointer"
                style={{ left: `${pin.x}px`, top: `${pin.y}px` }}
                aria-label={`${def.labelZh}：${def.hintZh}`}
              >
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border backdrop-blur-md shadow-[0_6px_18px_rgba(0,0,0,0.55)] transition-transform duration-200 group-hover:scale-105 bg-[#1b100b]/78 border-[#d8b77b]/48 text-[#f4ebdc]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#e6c585] shadow-[0_0_8px_rgba(230,197,133,0.9)]" />
                  <span className="text-[10.5px] tracking-[0.1em] whitespace-nowrap">
                    {isFloorExitPin ? '返回一楼' : def.labelZh}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Restrained Desktop Hover Tooltip (only when hovering a real 3D interactive object) */}
      {hoveredDef && !interactionLocked && !showHotspots && !livingToast && (
        <div
          className="pointer-events-none fixed bottom-24 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 rounded-full border backdrop-blur-md shadow-[0_10px_28px_rgba(0,0,0,0.52)] animate-editorial-panel"
          style={{
            background: 'rgba(22, 13, 9, 0.78)',
            borderColor: 'rgba(216, 183, 123, 0.36)',
          }}
        >
          <div className="flex items-center gap-2 text-[11px] tracking-[0.12em] text-[#f4ebdc]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#e5c585]" />
            <span>{hoveredDef.labelZh}</span>
            <span className="opacity-35">·</span>
            <span className="text-[#f4ebdc]/68">{hoveredDef.hintZh}</span>
          </div>
        </div>
      )}

      {/* Subtle Whisper Feedback Toast for Living Interactions (lamp, music box, book, snow gust) */}
      {livingToast && !interactionLocked && (
        <div
          data-attic-living-toast="true"
          className="pointer-events-none fixed bottom-24 left-1/2 -translate-x-1/2 z-20 px-4 py-1.5 rounded-full border backdrop-blur-md shadow-[0_10px_28px_rgba(0,0,0,0.55)] animate-editorial-panel"
          style={{
            background: 'rgba(20, 12, 8, 0.84)',
            borderColor: 'rgba(229, 197, 133, 0.44)',
          }}
        >
          <div className="flex items-center gap-2 text-[11.5px] tracking-[0.1em] text-[#f6eee0] whitespace-nowrap">
            <span className="w-1.5 h-1.5 rounded-full bg-[#e5c585] shadow-[0_0_8px_rgba(229,197,133,0.85)]" />
            <span>{livingToast}</span>
          </div>
        </div>
      )}
    </div>
  );
}
