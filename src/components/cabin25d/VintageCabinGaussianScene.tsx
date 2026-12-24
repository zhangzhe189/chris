import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import * as THREE from 'three';
import { SparkRenderer, SplatFileType, SplatMesh } from '@sparkjsdev/spark';
import type {
  CabinAmbienceState,
  CabinInteractiveTarget,
  CabinViewPreset,
  GalleryPhoto,
} from '../../types';
import { useFireAmbienceAudio } from '../../hooks/useFireAmbienceAudio';
import { createGpuFireMaterial, type GpuFireController } from './gpuFireMaterial';
import {
  CABIN_ARMCHAIR_OCCLUDER,
  CABIN_INTERACTIVE_ANCHORS,
  getAnchorById,
  type StockingId,
} from './cabinInteractiveData';
import {
  candleIdToIndex,
  createCabinLivingFeedbackController,
  isCandleTarget,
  isLivingTarget,
  isStockingTarget,
  LIVING_TARGET_LABELS,
  playCozyAcousticCue,
  type CabinLivingFeedbackController,
  type CabinLivingTargetId,
} from './cabinLivingFeedback';
import type { CabinGestureFrame } from './cabinGestureTypes';
import type { CabinLoadState } from './VintageCabinPostcardLoader';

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

interface AnchorBulb3D {
  pos: [number, number, number];
  r: number;
  w: number;
}

interface AnchorCandle3D {
  id: string;
  pos: [number, number, number];
  scale: number;
  haloR: number;
}

interface InteractiveAnchor3DData {
  pos3: [number, number, number];
  size3: [number, number, number];
}

interface GaussianAnchors {
  firebox: {
    planeDepthMeters: number;
    sootBackDepthMeters: number;
    cropRect: [number, number, number, number];
    boundsRect: [number, number, number, number];
  };
  window: {
    mullionDepthMeters: number;
    outdoorDepthMeters: number;
    snowDepthRange: [number, number];
    outdoorRect: [number, number, number, number];
    domeSector?: {
      azStart: number;
      azSpan: number;
      elStart: number;
      elSpan: number;
    };
  };
  treeBulbs3D: AnchorBulb3D[];
  candles3D: AnchorCandle3D[];
  cocoaSteam3D: {
    pos: [number, number, number];
    depthMeters: number;
    rect?: [number, number, number, number];
  };
  deskLamp3D: { pos: [number, number, number]; depthMeters: number };
  hearthBounce3D: {
    stoneLeft: [number, number, number];
    stoneRight: [number, number, number];
    hearthRug: [number, number, number];
    chairRim: [number, number, number];
  };
  interactiveAnchors3D?: Record<string, InteractiveAnchor3DData>;
  armchairOccluder3D?: InteractiveAnchor3DData;
}

interface GaussianSceneMeta {
  model: string;
  variant?: 'desktop' | 'mobile';
  inputSize: [number, number];
  focalLengthPx: number;
  fovYDeg: number;
  numGaussians: number;
  plySizeMB?: number;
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
  anchors?: GaussianAnchors;
}

const DEFAULT_META_DESKTOP: GaussianSceneMeta = {
  model: 'apple/ml-sharp',
  variant: 'desktop',
  inputSize: [1376, 768],
  focalLengthPx: 1092.633,
  fovYDeg: 38.728,
  numGaussians: 1107007,
  assetPath: './scenes/vintage25d/gaussian/cabin_v4_sharp.spz',
  zQuantilesMeters: { p02: 1.997, p10: 2.596, p25: 3.145, p50: 3.835, p75: 4.861, p90: 5.618, p98: 8.32 },
};

const DEFAULT_META_MOBILE: GaussianSceneMeta = {
  model: 'apple/ml-sharp',
  variant: 'mobile',
  inputSize: [576, 1024],
  focalLengthPx: 814.635,
  fovYDeg: 64.299,
  numGaussians: 820000,
  assetPath: './scenes/vintage25d/gaussian/cabin_v4_mobile_sharp.spz',
  zQuantilesMeters: { p02: 1.432, p10: 1.923, p25: 2.492, p50: 4.221, p75: 4.824, p90: 5.311, p98: 13.801 },
};

function easeInOutQuint(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 16 * x * x * x * x * x : 1 - Math.pow(-2 * x + 2, 5) / 2;
}

function computeCoverFovDeg(
  baseFovYDeg: number,
  viewAspect: number,
  overscan: number,
  artAspect: number
): number {
  const refTanV = Math.tan(THREE.MathUtils.degToRad(baseFovYDeg * 0.5));
  const refTanH = refTanV * artAspect;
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
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 1, 1]), 2));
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

const OUTDOOR_DOME_VERT = /* glsl */ `
  varying vec3 vLocalDir;
  void main() {
    vLocalDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Layer 0 (Behind carved 3DGS window glass): Seamless 3D Curved Painterly Winter Sky-Forest Dome
// Maps V4-matched 16:9 painterly panoramas in spherical coordinates with ZERO heavy blur smudge
// and seamless starry sky / moonlit snow continuation -> mathematically ZERO black borders at ANY angle!
const OUTDOOR_DOME_FRAG = /* glsl */ `
  uniform sampler2D uMoonTex;
  uniform sampler2D uAuroraTex;
  uniform float uAuroraMix;
  uniform float uTime;
  uniform vec4 uDomeSector; // (azStart, azSpan, elStart, elSpan)
  uniform vec4 uWindowMask; // (azLeft0, azLeft1, elBot0, elBot1)
  varying vec3 vLocalDir;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  void main() {
    vec3 d = normalize(vLocalDir);
    float az = atan(d.x, -d.z);
    float el = asin(clamp(d.y, -1.0, 1.0));

    float uRaw = (az - uDomeSector.x) / uDomeSector.y;
    float vRaw = (el - uDomeSector.z) / uDomeSector.w;

    // Seamless mirrored horizontal continuation outside primary sector (zero hard seam or black border!)
    float uTile = mod(uRaw, 2.0);
    float u = uTile <= 1.0 ? uTile : 2.0 - uTile;
    float v = clamp(vRaw, 0.002, 0.998);

    vec3 moonCol = texture2D(uMoonTex, vec2(u, v)).rgb;
    vec3 auroraCol = texture2D(uAuroraTex, vec2(u, v)).rgb;
    vec3 col = mix(moonCol, auroraCol, uAuroraMix);

    // Above top edge: seamlessly continue velvety midnight starry winter sky
    if (vRaw > 1.0) {
      float tSky = smoothstep(1.0, 1.35, vRaw);
      vec3 zenithCol = mix(vec3(0.006, 0.014, 0.032), vec3(0.006, 0.018, 0.036), uAuroraMix);
      col = mix(col, zenithCol, tSky);
      vec2 starGrid = floor(vec2(az, el) * 140.0);
      float s = hash21(starGrid);
      if (s > 0.992) {
        col += vec3(0.18, 0.21, 0.28) * smoothstep(0.992, 1.0, s) * tSky;
      }
    }
    // Below bottom edge: seamlessly continue soft moonlit snow mist
    if (vRaw < 0.0) {
      float tSnow = smoothstep(0.0, -0.35, vRaw);
      col = mix(col, vec3(0.042, 0.058, 0.088), tSnow);
    }

    // Subtle animated aurora shimmer veil ONLY in Aurora Night mode (unchanged when clicking window!)
    if (uAuroraMix > 0.01) {
      float wave = sin(u * 7.5 + uTime * 0.25 + sin(v * 4.5 - uTime * 0.16)) * 0.5 + 0.5;
      float ribbon = smoothstep(0.26, 0.92, wave) * smoothstep(0.42, 0.85, v) * smoothstep(1.15, 0.72, vRaw);
      vec3 veil = mix(vec3(0.03, 0.16, 0.14), vec3(0.05, 0.11, 0.22), u);
      col += veil * ribbon * uAuroraMix * 0.12;
    }

    // Gentle whisper of interior brass lamp warmth kissing lower-left glass pane without blurring snow detail
    float lampKiss = smoothstep(0.42, 0.0, length(vec2(uRaw - 0.18, vRaw - 0.12)));
    col += vec3(0.022, 0.013, 0.005) * lampKiss;

    // Restrict outdoor winter sky-dome strictly to the right-side window sector;
    // interior/left directions blend seamlessly into deep warm dark-walnut shadow so
    // single-image 3DGS edge disocclusions (e.g. behind the sofa) never leak cold blue sky!
    float azMask = smoothstep(uWindowMask.x, uWindowMask.y, az) * smoothstep(2.1, 1.35, az);
    float elMask = smoothstep(uWindowMask.z, uWindowMask.w, el);
    vec3 interiorShadow = vec3(0.0042, 0.0020, 0.0011);
    col = mix(interiorShadow, col, azMask * elMask);

    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

// Layer 0b (Behind carved 3DGS firebox cavity): Velvety soot-charred antique hearth masonry (linear color space!)
const SOOT_FIREBRICK_FRAG = /* glsl */ `
  uniform float uFireGlow;
  varying vec2 vUv;
  void main() {
    // Subtle weathered antique firebrick courses, heavily veiled by chimney soot
    vec2 brick = vec2(vUv.x * 5.8, vUv.y * 11.2);
    float row = floor(brick.y);
    brick.x += mod(row, 2.0) * 0.5;
    vec2 f = abs(fract(brick) - 0.5);
    float mortar = smoothstep(0.41, 0.48, max(f.x, f.y));
    float bVar = fract(sin(dot(vec2(floor(brick.x), row), vec2(12.9898, 78.233))) * 43758.5453);

    // Organic soot darkening toward the upper flue arch and side jamb edges (seamless blend with 3DGS stone!)
    float archShadow = smoothstep(0.96, 0.28, vUv.y) * smoothstep(0.02, 0.24, vUv.x) * smoothstep(0.98, 0.76, vUv.x);
    float sootNoise = 0.72 + 0.28 * sin(vUv.x * 13.0 + vUv.y * 7.0) * cos(vUv.y * 11.0 - vUv.x * 5.0);

    // Warm fire-lit hearth glow concentrated low and central right behind the oak flames
    float bottomWarm = exp(-pow(max(0.0, vUv.y - 0.14) / 0.36, 1.75));
    float centerGlow = exp(-pow((vUv.x - 0.50) / 0.34, 2.0));
    float emberAmb = bottomWarm * (0.30 + 0.70 * centerGlow) * archShadow * (0.28 + 0.92 * uFireGlow);

    // True linear values (before sRGB colorspace_fragment): deep charred charcoal + warm amber bounce
    vec3 sootBase = vec3(0.0038, 0.0020, 0.0013) * (0.65 + 0.35 * sootNoise);
    vec3 warmBrick = vec3(0.088, 0.024, 0.0048) * emberAmb * (0.86 + 0.24 * bVar);
    vec3 col = sootBase + warmBrick;
    // Mortar lines appear softly ONLY where firelight illuminates the backwall
    col *= (1.0 - mortar * (0.14 + 0.24 * emberAmb));
    gl_FragColor = vec4(clamp(col, 0.0015, 0.16), 1.0);
    #include <colorspace_fragment>
  }
`;

// 3D Tree Fairy Lights (supports smooth ON/OFF fade switch & topper star cascade)
const FAIRY_LIGHTS_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute float aWeight;
  uniform float uTime;
  uniform float uTwinkle;
  uniform float uBrightness;
  uniform float uPixelRatio;
  uniform float uTreeOnLevel;
  uniform float uCascadeY;
  uniform float uCascadeActive;
  varying float vAlpha;
  varying float vWarmth;
  void main() {
    float slowWave = sin(uTime * (0.95 + aWeight * 0.75) + aPhase) * 0.5 + 0.5;
    float microWave = sin(uTime * 2.1 + aPhase * 2.3) * 0.5 + 0.5;
    float twinkleMod = mix(1.0, 0.42 + 0.58 * (slowWave * 0.72 + microWave * 0.28), uTwinkle);

    // Top-to-bottom ceremonial illumination wave triggered by clicking the tree topper star
    float cascadeBand = exp(-pow((position.y - uCascadeY) / 0.28, 2.0)) * uCascadeActive;
    float cascadeTrail = smoothstep(uCascadeY - 0.14, uCascadeY + 0.26, position.y) * uCascadeActive * 0.34;
    float ritualBoost = cascadeBand * 0.85 + cascadeTrail;

    float brightScale = uBrightness * uTreeOnLevel + ritualBoost * 0.68;
    vAlpha = clamp(twinkleMod * brightScale * (0.45 + 0.55 * aWeight), 0.0, 1.38);
    vWarmth = clamp(aWeight + 0.28 * cascadeBand, 0.0, 1.0);

    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPos;
    float distScale = 3.8 / max(0.7, -mvPos.z);
    float sizeMod = (0.86 + 0.26 * twinkleMod) * (0.65 + 0.35 * uTreeOnLevel + 0.28 * cascadeBand);
    gl_PointSize = clamp(aSize * distScale * uPixelRatio * sizeMod, 2.0, 30.0);
  }
`;

// Independent Depth-Anchored Swaying Candle Flames (each of the 4 candles responds independently!)
const CANDLE_FLAME_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute float aWeight;
  attribute float aCandleIdx;
  uniform float uTime;
  uniform float uTwinkle;
  uniform float uBrightness;
  uniform float uPixelRatio;
  uniform vec4 uCandleBoost;
  varying float vAlpha;
  varying float vWarmth;
  void main() {
    float boost =
      aCandleIdx < 0.5 ? uCandleBoost.x :
      aCandleIdx < 1.5 ? uCandleBoost.y :
      aCandleIdx < 2.5 ? uCandleBoost.z : uCandleBoost.w;

    float calmWave = sin(uTime * (2.6 + aWeight * 0.8) + aPhase) * 0.5 + 0.5;
    float danceWave = sin(uTime * 11.2 + aPhase * 2.1) * 0.5 + 0.5;
    float flicker = mix(
      mix(1.0, 0.68 + 0.32 * calmWave, uTwinkle),
      0.78 + 0.42 * danceWave,
      boost
    );

    vAlpha = clamp(flicker * uBrightness * (1.0 + 0.48 * boost), 0.0, 1.45);
    vWarmth = clamp(0.72 + 0.26 * boost, 0.0, 1.0);

    vec3 pos = position;
    pos.x += sin(uTime * 9.8 + aPhase) * 0.008 * boost;
    pos.y += (0.009 + 0.006 * cos(uTime * 13.4 + aPhase)) * boost;

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;
    float distScale = 3.8 / max(0.7, -mvPos.z);
    gl_PointSize = clamp(aSize * distScale * uPixelRatio * (0.92 + 0.14 * calmWave + 0.36 * boost), 3.0, 32.0);
  }
`;

const FAIRY_LIGHTS_FRAG = /* glsl */ `
  varying float vAlpha;
  varying float vWarmth;
  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float r = length(p) * 2.0;
    if (r > 1.0) discard;
    float core = exp(-r * r * 11.5);
    float halo = exp(-r * r * 3.0) * 0.44;
    vec3 warmGold = mix(vec3(1.0, 0.75, 0.34), vec3(1.0, 0.88, 0.58), vWarmth);
    vec3 col = mix(warmGold, vec3(1.0, 0.98, 0.88), core) * (core + halo) * vAlpha;
    gl_FragColor = vec4(col, (core + halo) * vAlpha);
    #include <colorspace_fragment>
  }
`;

// Soft additive glow sprites (coupled warm firelight bounce onto stone/rug/armchair + warm desk lamp pool)
const RADIAL_GLOW_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r2 = dot(p, p);
    if (r2 > 1.0) discard;
    float w = exp(-r2 * 3.2) * (1.0 - r2);
    float a = w * uOpacity;
    if (a < 0.003) discard;
    gl_FragColor = vec4(uColor * a, a);
    #include <colorspace_fragment>
  }
`;

// Localized desk lamp dimming vignette (only visible when user toggles desk lamp OFF)
const LAMP_DIM_FRAG = /* glsl */ `
  uniform float uDimStrength;
  varying vec2 vUv;
  void main() {
    if (uDimStrength <= 0.005) discard;
    vec2 p = (vUv - 0.5) * 2.0;
    float r2 = dot(p, p);
    if (r2 > 1.0) discard;
    float w = exp(-r2 * 2.2) * (1.0 - r2);
    gl_FragColor = vec4(0.018, 0.013, 0.010, w * uDimStrength * 0.68);
  }
`;

// 3D Outdoor Falling Snow & Warm Dust Motes
const SOFT_PARTICLE_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  uniform float uPixelRatio;
  uniform float uScaleRef;
  varying float vAlpha;
  void main() {
    vAlpha = aAlpha;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPos;
    gl_PointSize = clamp(aSize * (uScaleRef / max(0.8, -mvPos.z)) * uPixelRatio, 1.5, 18.0);
  }
`;

const SOFT_PARTICLE_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vAlpha;
  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float r = length(p) * 2.0;
    if (r > 1.0) discard;
    float falloff = smoothstep(1.0, 0.08, r);
    float a = falloff * falloff * vAlpha * uOpacity;
    if (a < 0.005) discard;
    gl_FragColor = vec4(uColor * a, a);
    #include <colorspace_fragment>
  }
`;

// Foreground Hot Cocoa Curling Steam (smoothly integrated phase = zero speed jump, lush volume > mug width!)
const STEAM_FRAG = /* glsl */ `
  uniform float uSteamPhase;
  uniform float uSteamBoost;
  varying vec2 vUv;
  void main() {
    float ph = uSteamPhase;
    // Slow, languid curling wisps that widen gently above the mug rim (slightly wider than the mug!)
    float spread = 1.0 + 0.48 * uSteamBoost;
    float sway = sin(vUv.y * 4.4 - ph * 1.15) * (0.14 + 0.06 * uSteamBoost) * vUv.y;
    float swirl = cos(vUv.y * 6.8 - ph * 1.55) * (0.04 + 0.055 * uSteamBoost) * vUv.y;
    float xC = vUv.x - 0.5;

    float w1 = exp(-pow((xC - sway - swirl) / ((0.14 + 0.17 * vUv.y) * spread), 2.0));
    float w2 = exp(-pow((xC + sway * 0.72 - 0.11 * sin(vUv.y * 3.4 - ph * 0.85)) / ((0.13 + 0.18 * vUv.y) * spread), 2.0));
    float w3 = exp(-pow((xC - sway * 0.55 + swirl * 1.35 + 0.13 * cos(vUv.y * 4.1 - ph * 0.95)) / ((0.15 + 0.22 * vUv.y) * spread), 2.0)) * uSteamBoost;

    // Soft fuller steam plume hugging & rising slightly wider than the cocoa mug rim
    float plume =
      exp(-pow((xC - sway * 0.4) / (0.35 + 0.16 * vUv.y), 2.0)) *
      smoothstep(0.0, 0.24, vUv.y) *
      smoothstep(0.98, 0.18, vUv.y) *
      (0.10 + 0.42 * uSteamBoost);

    float topReach = mix(0.24, 0.06, uSteamBoost);
    float verticalEnv = smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, topReach, vUv.y);
    float edgeMask = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
    float pulse = 0.74 + 0.26 * sin(vUv.y * 5.2 - ph * 1.35);
    float alpha = (w1 * 0.50 + w2 * 0.44 + w3 * 0.40 + plume) * verticalEnv * edgeMask * pulse * (0.14 + 0.24 * uSteamBoost);
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(vec3(0.97, 0.91, 0.82), alpha);
    #include <colorspace_fragment>
  }
`;

interface GaussianPresetSpec {
  posFrac: [number, number, number];
  targetFrac: [number, number, number];
  overscan: number;
  parallaxScale: number;
}

const GAUSSIAN_PRESETS_DESKTOP: Record<CabinViewPreset, GaussianPresetSpec> = {
  overview: {
    posFrac: [0.0, 0.0, 0.0],
    targetFrac: [0.0, 0.0, -1.0],
    overscan: 1.05,
    parallaxScale: 1.0,
  },
  tree: {
    posFrac: [0.04, 0.01, -0.32],
    targetFrac: [0.04, 0.02, -0.95],
    overscan: 1.04,
    parallaxScale: 0.65,
  },
  fireplace: {
    posFrac: [-0.04, -0.02, -0.26],
    targetFrac: [-0.20, -0.05, -0.98],
    overscan: 1.08,
    parallaxScale: 0.55,
  },
  memories: {
    posFrac: [0.11, 0.01, -0.28],
    targetFrac: [0.22, 0.01, -0.98],
    overscan: 1.08,
    parallaxScale: 0.55,
  },
};

const GAUSSIAN_PRESETS_MOBILE: Record<CabinViewPreset, GaussianPresetSpec> = {
  overview: {
    posFrac: [0.0, 0.0, 0.0],
    targetFrac: [0.0, 0.0, -1.0],
    overscan: 1.04,
    parallaxScale: 0.85,
  },
  tree: {
    posFrac: [0.02, 0.04, -0.25],
    targetFrac: [0.03, 0.05, -0.96],
    overscan: 1.05,
    parallaxScale: 0.55,
  },
  fireplace: {
    posFrac: [-0.08, 0.0, -0.24],
    targetFrac: [-0.22, -0.02, -0.98],
    overscan: 1.06,
    parallaxScale: 0.5,
  },
  memories: {
    posFrac: [0.10, 0.05, -0.26],
    targetFrac: [0.22, 0.06, -0.98],
    overscan: 1.06,
    parallaxScale: 0.5,
  },
};

interface VintageCabinGaussianSceneProps {
  photos: GalleryPhoto[];
  ambience: CabinAmbienceState;
  onAmbiencePatch?: (patch: Partial<CabinAmbienceState>) => void;
  viewPreset: CabinViewPreset;
  onSelectViewPreset?: (view: CabinViewPreset) => void;
  resetViewNonce?: number;
  showHotspots?: boolean;
  onTriggerInteractiveTarget?: (target: CabinInteractiveTarget) => void;
  onLivingInteract?: (target: CabinLivingTargetId) => void;
  activeInteractionTarget?: CabinInteractiveTarget | null;
  interactionLocked?: boolean;
  gestureFrameRef?: RefObject<CabinGestureFrame>;
  onExitToOutdoor?: () => void;
  onLoadProgress?: (state: CabinLoadState) => void;
  onFallbackTo25D?: () => void;
  isLite: boolean;
}

/**
 * Vintage Noel — Integrated Apple SHARP 3D Gaussian Splatting Cabin (Desktop Default)
 *
 * Combines Apple SHARP's continuous metric 3DGS room reconstruction (`@sparkjsdev/spark`) with
 * ALL Phase 1/2 dynamic atmosphere & immersive 3D object interaction modules:
 *  - renderOrder 0: Painterly Outdoor Winter Vista (`Classic Moonlit` <-> `Aurora Night` + bokeh)
 *                   & recessed dark soot firebrick hearth backing behind carved 3DGS openings
 *  - renderOrder 1: 3D Multi-Depth Falling Snow behind 3DGS window mullions & curtain +
 *                   Original Procedural 3-Octave FBM Wood Fire + Embers + Sparks
 *                   naturally occluded by 3DGS stone arch, charred oak logs & leather armchair!
 *  - renderOrder 2: SparkRenderer (1.11M Apple SHARP 3D Gaussians with carved window & firebox)
 *  - renderOrder 3: 118 3D-anchored V4 fairy lights, 4 swaying candle flames, foreground hot cocoa
 *                   steam, live fire-coupled warm stone/rug/armchair light bounce, desk lamp
 *                   pool/dimming toggle, warm dust motes, and subtle 3D object hover auras
 *  - 3D Proxy Colliders + Armchair Occluder: exact Apple SHARP metric Raycaster for Gifts,
 *                   Stockings, Desk Letter, Memory Frame, and Tree Topper Star!
 */
export function VintageCabinGaussianScene({
  ambience,
  onAmbiencePatch,
  viewPreset,
  onSelectViewPreset,
  resetViewNonce = 0,
  showHotspots = false,
  onTriggerInteractiveTarget,
  onLivingInteract,
  activeInteractionTarget = null,
  interactionLocked = false,
  gestureFrameRef,
  onExitToOutdoor,
  onLoadProgress,
  onFallbackTo25D,
  isLite,
}: VintageCabinGaussianSceneProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const pinRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const livingHoverRef = useRef<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hoveredTarget, setHoveredTarget] = useState<
    CabinInteractiveTarget | CabinLivingTargetId | null
  >(null);
  const [profileVariant, setProfileVariant] = useState<'desktop' | 'mobile'>(() => {
    if (typeof window === 'undefined') return 'desktop';
    return window.innerWidth < 768 || window.innerWidth / Math.max(1, window.innerHeight) < 0.88
      ? 'mobile'
      : 'desktop';
  });

  const ambienceRef = useRef(ambience);
  ambienceRef.current = ambience;
  const onAmbiencePatchRef = useRef(onAmbiencePatch);
  onAmbiencePatchRef.current = onAmbiencePatch;
  const onExitToOutdoorRef = useRef(onExitToOutdoor);
  onExitToOutdoorRef.current = onExitToOutdoor;
  const viewPresetRef = useRef(viewPreset);
  viewPresetRef.current = viewPreset;
  const onSelectViewPresetRef = useRef(onSelectViewPreset);
  onSelectViewPresetRef.current = onSelectViewPreset;
  const resetNonceRef = useRef(resetViewNonce);
  resetNonceRef.current = resetViewNonce;
  const showHotspotsRef = useRef(showHotspots);
  showHotspotsRef.current = showHotspots;
  const onTriggerRef = useRef(onTriggerInteractiveTarget);
  onTriggerRef.current = onTriggerInteractiveTarget;
  const onLivingInteractRef = useRef(onLivingInteract);
  onLivingInteractRef.current = onLivingInteract;
  const triggerTargetRef = useRef<(id: CabinInteractiveTarget | CabinLivingTargetId) => void>(
    (id) => {
      if (!isLivingTarget(id)) {
        onTriggerRef.current?.(id);
      }
    }
  );
  const activeTargetRef = useRef<CabinInteractiveTarget | null>(activeInteractionTarget);
  activeTargetRef.current = activeInteractionTarget;
  const interactionLockedRef = useRef(interactionLocked);
  interactionLockedRef.current = interactionLocked;
  const gestureInputRef = useRef(gestureFrameRef);
  gestureInputRef.current = gestureFrameRef;
  const onLoadProgressRef = useRef(onLoadProgress);
  onLoadProgressRef.current = onLoadProgress;
  const onFallbackRef = useRef(onFallbackTo25D);
  onFallbackRef.current = onFallbackTo25D;
  const isLiteRef = useRef(isLite);
  isLiteRef.current = isLite;

  // Independent wood-burning crackling audio synced to Ambience controls
  useFireAmbienceAudio({
    enabled: ambience.fireAmbienceEnabled,
    volume: ambience.fireAmbienceVolume,
    fireIntensity: ambience.fireIntensity,
  });

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let disposed = false;
    const loadAbort = new AbortController();
    let rafId = 0;
    let readyFrameRaf1 = 0;
    let readyFrameRaf2 = 0;
    let reportedProgress = 0;
    let lastProgressReportAt = 0;
    const reportLoad = (
      status: CabinLoadState['status'],
      progress: number,
      stageLabel: string,
      force = false,
      errorMessage?: string
    ) => {
      if (disposed) return;
      const clamped = Math.max(0, Math.min(1, progress));
      const nextProgress = status === 'loading' ? Math.max(reportedProgress, clamped) : clamped;
      const now = performance.now();
      if (
        !force &&
        status === 'loading' &&
        nextProgress - reportedProgress < 0.01 &&
        now - lastProgressReportAt < 40
      ) {
        return;
      }
      reportedProgress = nextProgress;
      lastProgressReportAt = now;
      onLoadProgressRef.current?.({
        status,
        progress: nextProgress,
        stageLabel,
        errorMessage,
      });
    };
    let paused = document.hidden;
    let prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const initW = Math.max(1, container.clientWidth || window.innerWidth);
    const initH = Math.max(1, container.clientHeight || window.innerHeight);
    const isMobileProfile = initW < 768 || initW / Math.max(1, initH) < 0.88;
    const variant: 'desktop' | 'mobile' = isMobileProfile ? 'mobile' : 'desktop';
    // Detect real mobile/tablet hardware even when user requests the full desktop site on a phone!
    const isMobileHardware =
      isMobileProfile ||
      (typeof navigator !== 'undefined' &&
        (/Android|iPhone|iPad|iPod|Mobile|HarmonyOS|OpenHarmony/i.test(navigator.userAgent) ||
          (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1))) ||
      (typeof window !== 'undefined' &&
        Boolean(window.matchMedia?.('(pointer: coarse)').matches));
    setProfileVariant(variant);

    const activeDefaultMeta = isMobileProfile ? DEFAULT_META_MOBILE : DEFAULT_META_DESKTOP;
    const activePresets = isMobileProfile ? GAUSSIAN_PRESETS_MOBILE : GAUSSIAN_PRESETS_DESKTOP;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: false,
        alpha: false,
        powerPreference: isMobileHardware ? 'default' : 'high-performance',
      });
    } catch {
      onFallbackRef.current?.();
      return;
    }
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setClearColor(0x0b0806, 1);

    const getDpr = () => {
      const raw = Math.max(1, window.devicePixelRatio || 1);
      if (isLiteRef.current) return Math.min(1.15, raw);
      if (isMobileHardware) {
        // Cap real phone/tablet GPU fill rate cleanly even when viewing the full desktop 1.11M scene
        return Math.min(isMobileProfile ? 1.25 : 1.2, raw);
      }
      return Math.min(1.5, raw);
    };

    let artAspect = activeDefaultMeta.inputSize[0] / activeDefaultMeta.inputSize[1];
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      computeCoverFovDeg(
        activeDefaultMeta.fovYDeg,
        initW / initH,
        activePresets.overview.overscan,
        artAspect
      ),
      initW / initH,
      0.05,
      100
    );
    camera.position.set(0, 0, 0);
    camera.lookAt(0, 0, -activeDefaultMeta.zQuantilesMeters.p50);

    renderer.setPixelRatio(getDpr());
    renderer.setSize(initW, initH, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    const disposables: Array<{ dispose: () => void }> = [];
    const track = <T extends { dispose: () => void }>(res: T): T => {
      disposables.push(res);
      return res;
    };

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
      view: {
        sortRadial: true,
        // Idle camera breathing moves ~1.6cm; raising sortDistance past idle sway eliminates
        // continuous background WASM depth re-sorting & GPU readbacks while preserving sharp orbit sorting!
        sortDistance: sparkSortDistance,
      },
    });
    spark.renderOrder = 2;
    scene.add(spark);

    // Non-invasive sort counter for thermal/performance verification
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

    const texLoader = new THREE.TextureLoader();
    const loadTex = (url: string) =>
      new Promise<THREE.Texture>((resolve, reject) => {
        texLoader.load(
          url,
          (t) => {
            t.colorSpace = THREE.SRGBColorSpace;
            t.minFilter = THREE.LinearMipmapLinearFilter;
            t.magFilter = THREE.LinearFilter;
            t.anisotropy = Math.min(isMobileHardware ? 2 : 4, renderer.capabilities.getMaxAnisotropy());
            t.wrapS = THREE.ClampToEdgeWrapping;
            t.wrapT = THREE.ClampToEdgeWrapping;
            resolve(track(t));
          },
          undefined,
          reject
        );
      });

    // Pure GPU Fragment Shader fireplace controller (created once firebox anchors load; 0 CPU pixel loops!)
    let gpuFire: GpuFireController | null = null;

    // Unified Living Scene Feedback Controller (Stockings, Teddy Bear, Tree Lights, Star Ritual, Fireplace, Window, Candles, Hot Cocoa)
    const livingCtrl: CabinLivingFeedbackController = createCabinLivingFeedbackController(
      variant,
      getDpr()
    );
    for (const d of livingCtrl.disposables) track(d);

    const STOCKING_SWING_HANDOFF_MS = 1120;
    const STAR_RITUAL_HANDOFF_MS = 1480;
    let pendingHandoffTimer: number | null = null;
    let ceremonialTargetId: StockingId | 'tree-star' | null = null;
    let fireEnergyCur = 0.62;
    let treeTopY = isMobileProfile ? 1.55 : 1.18;
    let treeBotY = isMobileProfile ? -0.68 : -0.78;
    // Activity timestamp drives ProMotion-style adaptive frame pacing on mobile (60fps active -> 30fps calm -> 15fps modal)
    let lastActivityAt = performance.now();
    const markActive = (boostMs = 0) => {
      const stamp = performance.now() + boostMs;
      if (stamp > lastActivityAt) {
        lastActivityAt = stamp;
      }
    };

    const triggerSceneTarget = (id: CabinInteractiveTarget | CabinLivingTargetId) => {
      if (interactionLockedRef.current || disposed) return;
      markActive(400);

      // 1. Living / Ambient Scene Feedback Objects (respond in-place without opening a modal!)
      if (isLivingTarget(id)) {
        if (id === 'teddy-bear') {
          livingCtrl.triggerTeddyBear(prefersReducedMotion);
        } else if (id === 'tree-lights') {
          livingCtrl.toggleTreeLights(prefersReducedMotion);
        } else if (id === 'fireplace-hearth') {
          livingCtrl.triggerFireplace(prefersReducedMotion);
        } else if (id === 'snowy-window') {
          livingCtrl.triggerWindow(prefersReducedMotion);
          if (onExitToOutdoorRef.current) {
            if (pendingHandoffTimer !== null) {
              window.clearTimeout(pendingHandoffTimer);
            }
            pendingHandoffTimer = window.setTimeout(
              () => {
                pendingHandoffTimer = null;
                if (!disposed && !interactionLockedRef.current) {
                  onExitToOutdoorRef.current?.();
                }
              },
              prefersReducedMotion ? 40 : 240
            );
          }
        } else if (id === 'hot-cocoa') {
          livingCtrl.triggerHotCocoa(prefersReducedMotion);
        } else if (id === 'desk-lamp') {
          const nextLampOn = !ambienceRef.current.deskLampOn;
          onAmbiencePatchRef.current?.({ deskLampOn: nextLampOn });
          if (!prefersReducedMotion) {
            playCozyAcousticCue('lamp', nextLampOn ? 1.08 : 0.88);
          }
        } else if (isCandleTarget(id)) {
          livingCtrl.triggerCandle(candleIdToIndex(id), prefersReducedMotion);
        }
        if (id !== 'snowy-window') {
          onLivingInteractRef.current?.(id);
        }
        return;
      }

      // 2. Stockings: natural GPU 3DGS damped swing first, then hand off to StockingCardModal
      if (isStockingTarget(id) && !prefersReducedMotion) {
        livingCtrl.triggerStocking(id, false);
        ceremonialTargetId = id;
        if (pendingHandoffTimer !== null) {
          window.clearTimeout(pendingHandoffTimer);
        }
        pendingHandoffTimer = window.setTimeout(() => {
          pendingHandoffTimer = null;
          ceremonialTargetId = null;
          if (!disposed && !interactionLockedRef.current) {
            onTriggerRef.current?.(id);
          }
        }, STOCKING_SWING_HANDOFF_MS);
        return;
      }

      // 3. Tree Topper Star: ceremonial top-to-bottom全树依次点亮 wave, then hand off to ChristmasWishesModal
      if (id === 'tree-star' && !prefersReducedMotion) {
        livingCtrl.triggerStarCascade(false);
        ceremonialTargetId = 'tree-star';
        if (pendingHandoffTimer !== null) {
          window.clearTimeout(pendingHandoffTimer);
        }
        pendingHandoffTimer = window.setTimeout(() => {
          pendingHandoffTimer = null;
          ceremonialTargetId = null;
          if (!disposed && !interactionLockedRef.current) {
            onTriggerRef.current?.('tree-star');
          }
        }, STAR_RITUAL_HANDOFF_MS);
        return;
      }

      // 4. All other existing Phase 2 content objects (gifts, desk letter, photo frame) pass straight through!
      onTriggerRef.current?.(id);
    };
    triggerTargetRef.current = triggerSceneTarget;

    let splatMesh: SplatMesh | null = null;
    let sceneMeta: GaussianSceneMeta = activeDefaultMeta;
    let sceneDepthZ0 = activeDefaultMeta.zQuantilesMeters.p50;
    let isLoaded = false;

    // Dynamic shader material & mesh refs updated per frame (meshes with opacity <= 0.003 are culled via visible=false)
    let outdoorMat: THREE.ShaderMaterial | null = null;
    let sootMat: THREE.ShaderMaterial | null = null;
    let fairyMat: THREE.ShaderMaterial | null = null;
    let candleMat: THREE.ShaderMaterial | null = null;
    let steamMat: THREE.ShaderMaterial | null = null;
    let snowMat: THREE.ShaderMaterial | null = null;
    let dustMat: THREE.ShaderMaterial | null = null;
    let lampGlowMat: THREE.ShaderMaterial | null = null;
    let lampGlowMeshRef: THREE.Mesh | null = null;
    let lampDimMat: THREE.ShaderMaterial | null = null;
    let lampDimMeshRef: THREE.Mesh | null = null;
    let treeCanopyGlowMat: THREE.ShaderMaterial | null = null;
    let treeCanopyGlowMeshRef: THREE.Mesh | null = null;
    let starTopHaloMat: THREE.ShaderMaterial | null = null;
    let starTopHaloMeshRef: THREE.Mesh | null = null;
    const bounceMats: Array<{ mat: THREE.ShaderMaterial; mesh: THREE.Mesh; baseOpacity: number }> = [];
    const roomWarmMats: Array<{ mat: THREE.ShaderMaterial; mesh: THREE.Mesh; peakOpacity: number }> = [];
    const candleHaloMats: Array<{ mat: THREE.ShaderMaterial; mesh: THREE.Mesh }> = [];

    // 3D Snow particle buffers (pre-allocated base + temporary gust bonus flakes, zero runtime GC!)
    const SNOW_COUNT_BASE = isMobileProfile || isLiteRef.current ? 110 : 210;
    const SNOW_COUNT_BONUS = isMobileProfile || isLiteRef.current ? 55 : 110;
    const SNOW_COUNT = SNOW_COUNT_BASE + SNOW_COUNT_BONUS;
    const snowPos = new Float32Array(SNOW_COUNT * 3);
    const snowSizes = new Float32Array(SNOW_COUNT);
    const snowBaseAlphas = new Float32Array(SNOW_COUNT);
    const snowAlphas = new Float32Array(SNOW_COUNT);
    const snowVel = new Float32Array(SNOW_COUNT * 3);
    const snowPhase = new Float32Array(SNOW_COUNT);
    let snowPosAttr: THREE.BufferAttribute | null = null;
    let snowAlphaAttr: THREE.BufferAttribute | null = null;
    let snowDepthMin = isMobileProfile ? 6.5 : 5.4;
    let snowDepthMax = isMobileProfile ? 10.5 : 8.4;
    let snowRect: [number, number, number, number] = isMobileProfile
      ? [0.72, 0.06, 1.06, 0.48]
      : [0.785, -0.02, 1.07, 0.60];

    // Ultra-sparse 3D Warm Dust Motes drifting softly in hearth & desk lamp shafts
    const DUST_COUNT = isMobileProfile || isLiteRef.current ? 12 : 24;
    const dustPos = new Float32Array(DUST_COUNT * 3);
    const dustSizes = new Float32Array(DUST_COUNT);
    const dustAlphas = new Float32Array(DUST_COUNT);
    const dustMeta = new Float32Array(DUST_COUNT * 4); // [baseX, baseY, baseZ, phase]
    let dustPosAttr: THREE.BufferAttribute | null = null;

    const resetSnowFlake = (i: number, randomY: boolean, fPx: number, wPx: number, hPx: number) => {
      const zDepth = snowDepthMin + Math.random() * Math.max(0.5, snowDepthMax - snowDepthMin);
      const [sx0, sy0, sx1, sy1] = snowRect;
      const imgX = sx0 + Math.random() * (sx1 - sx0);
      const imgY = randomY ? sy0 + Math.random() * (sy1 - sy0) : sy0 - 0.03 - Math.random() * 0.07;
      const [wx, wy, wz] = projectSharpRayToThreeJS(imgX, imgY, zDepth, fPx, wPx, hPx);
      snowPos[i * 3] = wx;
      snowPos[i * 3 + 1] = wy;
      snowPos[i * 3 + 2] = wz;
      const nearFactor = 1 - (zDepth - snowDepthMin) / Math.max(0.5, snowDepthMax - snowDepthMin);
      snowSizes[i] = 3.0 + nearFactor * 4.6 + Math.random() * 1.5;
      const baseA = 0.42 + nearFactor * 0.50;
      snowBaseAlphas[i] = baseA;
      snowAlphas[i] = i < SNOW_COUNT_BASE ? baseA : 0;
      snowVel[i * 3] = -0.11 - Math.random() * 0.12;
      snowVel[i * 3 + 1] = -(0.36 + nearFactor * 0.38 + Math.random() * 0.18);
      snowVel[i * 3 + 2] = 0;
      snowPhase[i] = Math.random() * Math.PI * 2;
    };

    // Camera transition + free orbit/truck/dolly state
    let activePreset: CabinViewPreset = viewPresetRef.current;
    let lastResetNonce = resetNonceRef.current;
    let transProgress = 1.0;
    const TRANS_DURATION = 1.25;

    const basePosStart = new THREE.Vector3(0, 0, 0);
    const basePosCur = new THREE.Vector3(0, 0, 0);
    const basePosEnd = new THREE.Vector3(0, 0, 0);
    const baseLookStart = new THREE.Vector3(0, 0, -sceneDepthZ0);
    const baseLookCur = new THREE.Vector3(0, 0, -sceneDepthZ0);
    const baseLookEnd = new THREE.Vector3(0, 0, -sceneDepthZ0);
    let overscanStart = activePresets[activePreset].overscan;
    let overscanCur = overscanStart;
    let overscanEnd = overscanStart;
    let parallaxScaleCur = activePresets[activePreset].parallaxScale;

    const applyPresetTargets = (presetId: CabinViewPreset, instant: boolean) => {
      const p = activePresets[presetId];
      const z0 = sceneDepthZ0;
      basePosStart.copy(basePosCur);
      baseLookStart.copy(baseLookCur);
      overscanStart = overscanCur;
      basePosEnd.set(p.posFrac[0] * z0, p.posFrac[1] * z0, p.posFrac[2] * z0);
      baseLookEnd.set(p.targetFrac[0] * z0, p.targetFrac[1] * z0, p.targetFrac[2] * z0);
      overscanEnd = p.overscan;
      if (instant) {
        basePosCur.copy(basePosEnd);
        baseLookCur.copy(baseLookEnd);
        overscanCur = overscanEnd;
        transProgress = 1.0;
      } else {
        transProgress = 0.0;
      }
    };

    const pointerTarget = { nx: 0, ny: 0 };
    const pointerCurrent = { nx: 0, ny: 0 };
    const freeTarget = { yaw: 0, pitch: 0, truckX: 0, truckY: 0, dolly: 0 };
    const freeCurrent = { yaw: 0, pitch: 0, truckX: 0, truckY: 0, dolly: 0 };
    let isDragging = false;
    let dragMode: 'orbit' | 'pan' = 'orbit';
    let lastDragX = 0;
    let lastDragY = 0;
    let auroraMixCur = ambienceRef.current.windowBackdrop === 'aurora-night' ? 1 : 0;
    let deskLampCur = ambienceRef.current.deskLampOn ? 1 : 0;

    const resetFreeControls = () => {
      freeTarget.yaw = 0;
      freeTarget.pitch = 0;
      freeTarget.truckX = 0;
      freeTarget.truckY = 0;
      freeTarget.dolly = 0;
    };

    // Active 3D anchor coordinates map (updated from mobile metadata when running on portrait phones!)
    const activeAnchorPosMap = new Map<CabinInteractiveTarget, [number, number, number]>();
    for (const a of CABIN_INTERACTIVE_ANCHORS) {
      activeAnchorPosMap.set(a.id, a.pos3);
    }
    const livingAnchorPosMap = new Map<CabinLivingTargetId, [number, number, number]>();
    const livingColliderMeshes: THREE.Mesh[] = [];
    const livingHoverAuraMap = new Map<
      CabinLivingTargetId,
      { mat: THREE.ShaderMaterial; mesh: THREE.Mesh; currentOpacity: number }
    >();
    const raycastTargets: THREE.Object3D[] = [];

    // Proxy colliders & hover aura refs populated below and synced to loaded desktop/mobile meta
    const proxyMat = track(
      new THREE.MeshBasicMaterial({
        colorWrite: false,
        depthWrite: false,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
      })
    );
    const armchairOccMesh = new THREE.Mesh(
      track(new THREE.BoxGeometry(1, 1, 1)),
      proxyMat
    );
    armchairOccMesh.position.set(...CABIN_ARMCHAIR_OCCLUDER.pos3);
    armchairOccMesh.scale.set(...CABIN_ARMCHAIR_OCCLUDER.size3);
    armchairOccMesh.userData = { occluder: true };
    scene.add(armchairOccMesh);

    const colliderMeshMap = new Map<CabinInteractiveTarget, THREE.Mesh>();
    const colliderMeshes: THREE.Mesh[] = [];
    const hoverAuraMap = new Map<
      CabinInteractiveTarget,
      { mat: THREE.ShaderMaterial; mesh: THREE.Mesh; currentOpacity: number }
    >();

    for (const anchor of CABIN_INTERACTIVE_ANCHORS) {
      const boxMesh = new THREE.Mesh(track(new THREE.BoxGeometry(1, 1, 1)), proxyMat);
      boxMesh.position.set(...anchor.pos3);
      boxMesh.scale.set(...anchor.size3);
      boxMesh.userData = { targetId: anchor.id };
      scene.add(boxMesh);
      colliderMeshes.push(boxMesh);
      colliderMeshMap.set(anchor.id, boxMesh);

      const auraGeo = track(new THREE.PlaneGeometry(1, 1));
      const auraMat = track(
        new THREE.ShaderMaterial({
          vertexShader: SIMPLE_UV_VERT,
          fragmentShader: RADIAL_GLOW_FRAG,
          uniforms: {
            uColor: {
              value:
                anchor.kind === 'gift'
                  ? new THREE.Color(1.0, 0.78, 0.36)
                  : anchor.kind === 'stocking'
                    ? new THREE.Color(1.0, 0.66, 0.34)
                    : new THREE.Color(1.0, 0.84, 0.48),
            },
            uOpacity: { value: 0.0 },
          },
          transparent: true,
          depthTest: false,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      const auraMesh = new THREE.Mesh(auraGeo, auraMat);
      auraMesh.position.set(anchor.pos3[0], anchor.pos3[1], anchor.pos3[2] + 0.14);
      auraMesh.scale.set(
        Math.max(anchor.size3[0] * 1.9, 0.36),
        Math.max(anchor.size3[1] * 1.9, 0.36),
        1
      );
      auraMesh.renderOrder = 3;
      auraMesh.visible = false;
      scene.add(auraMesh);
      hoverAuraMap.set(anchor.id, { mat: auraMat, mesh: auraMesh, currentOpacity: 0 });
    }

    const loadGaussianScene = async () => {
      try {
        const metaUrl = isMobileProfile
          ? './scenes/vintage25d/gaussian/gaussian_mobile_meta.json'
          : './scenes/vintage25d/gaussian/gaussian_meta.json';

        reportLoad('loading', 0.02, '正在读取小屋空间配置', true);
        let initStepsDone = 0;
        const markInitStep = () => {
          initStepsDone += 1;
          reportLoad(
            'loading',
            0.02 + (initStepsDone / 3) * 0.09,
            initStepsDone < 3 ? '正在加载冬夜窗景与光影' : '正在加载圣诞小屋 3D 空间',
            true
          );
        };

        const [meta, moonTex, auroraTex] = await Promise.all([
          fetch(metaUrl, { signal: loadAbort.signal })
            .then((r) => (r.ok ? r.json() : activeDefaultMeta))
            .catch(() => activeDefaultMeta)
            .then((m) => {
              markInitStep();
              return m as GaussianSceneMeta;
            }),
          loadTex('./scenes/vintage25d/gaussian/outdoor_painterly_moonlit.webp').then((t) => {
            markInitStep();
            return t;
          }),
          loadTex('./scenes/vintage25d/gaussian/outdoor_painterly_aurora.webp').then((t) => {
            markInitStep();
            return t;
          }),
        ]);

        if (disposed) return;
        sceneMeta = meta;
        const fPx = meta.focalLengthPx || activeDefaultMeta.focalLengthPx;
        const [wPx, hPx] = meta.inputSize || activeDefaultMeta.inputSize;
        artAspect = wPx / Math.max(1, hPx);
        sceneDepthZ0 = Math.max(
          1.8,
          Math.min(8.5, meta.zQuantilesMeters?.p50 || activeDefaultMeta.zQuantilesMeters.p50)
        );
        applyPresetTargets(activePreset, true);
        camera.fov = computeCoverFovDeg(sceneMeta.fovYDeg, camera.aspect, overscanCur, artAspect);
        camera.updateProjectionMatrix();

        const anchors = meta.anchors;

        // Sync 3D interactive colliders & armchair occluder to loaded profile (mobile portrait or desktop!)
        if (anchors?.armchairOccluder3D) {
          armchairOccMesh.position.set(...anchors.armchairOccluder3D.pos3);
          armchairOccMesh.scale.set(...anchors.armchairOccluder3D.size3);
        }
        if (anchors?.interactiveAnchors3D) {
          for (const anchor of CABIN_INTERACTIVE_ANCHORS) {
            const override = anchors.interactiveAnchors3D[anchor.id];
            if (!override) continue;
            activeAnchorPosMap.set(anchor.id, override.pos3);
            const boxMesh = colliderMeshMap.get(anchor.id);
            if (boxMesh) {
              boxMesh.position.set(...override.pos3);
              boxMesh.scale.set(...override.size3);
            }
            const aura = hoverAuraMap.get(anchor.id);
            if (aura) {
              aura.mesh.position.set(override.pos3[0], override.pos3[1], override.pos3[2] + 0.14);
              aura.mesh.scale.set(
                Math.max(override.size3[0] * 1.9, 0.36),
                Math.max(override.size3[1] * 1.9, 0.36),
                1
              );
            }
          }
        }

        // ---------------------------------------------------------------------
        // PASS 0 (renderOrder 0): Seamless 3D Curved Painterly Winter Sky-Dome & Firebox Soot
        // Replaces flat plane with spherical dome -> ZERO black borders from ANY orbit/pan/dolly angle!
        // ---------------------------------------------------------------------
        const ds = anchors?.window.domeSector ?? {
          azStart: -0.02,
          azSpan: 0.78,
          elStart: -0.10,
          elSpan: 0.44,
        };
        const outdoorGeo = track(new THREE.SphereGeometry(18, 48, 32));
        outdoorMat = track(
          new THREE.ShaderMaterial({
            vertexShader: OUTDOOR_DOME_VERT,
            fragmentShader: OUTDOOR_DOME_FRAG,
            uniforms: {
              uMoonTex: { value: moonTex },
              uAuroraTex: { value: auroraTex },
              uAuroraMix: { value: auroraMixCur },
              uTime: { value: 0 },
              uDomeSector: { value: new THREE.Vector4(ds.azStart, ds.azSpan, ds.elStart, ds.elSpan) },
              uWindowMask: {
                value: isMobileProfile
                  ? new THREE.Vector4(-0.14, 0.02, -0.08, 0.01)
                  : new THREE.Vector4(-0.20, -0.04, -0.24, -0.10),
              },
            },
            side: THREE.BackSide,
            depthTest: false,
            depthWrite: false,
          })
        );
        const outdoorMesh = new THREE.Mesh(outdoorGeo, outdoorMat);
        outdoorMesh.position.set(0, 0, -0.4);
        outdoorMesh.renderOrder = 0;
        scene.add(outdoorMesh);

        // Dark soot firebrick cavity behind the procedural fire (widened slightly so no straight plane edge ever shows!)
        const sootDepth = anchors?.firebox.sootBackDepthMeters ?? 5.15;
        const fireCropRect = anchors?.firebox.cropRect ?? [0.205, 0.495, 0.34, 0.745];
        const sootRect: [number, number, number, number] = [
          fireCropRect[0] - 0.025,
          fireCropRect[1] - 0.015,
          fireCropRect[2] + 0.025,
          fireCropRect[3] + 0.015,
        ];
        const sootGeo = track(buildSharpRectPlaneGeometry(sootRect, sootDepth, fPx, wPx, hPx));
        sootMat = track(
          new THREE.ShaderMaterial({
            vertexShader: SIMPLE_UV_VERT,
            fragmentShader: SOOT_FIREBRICK_FRAG,
            uniforms: { uFireGlow: { value: 0.62 } },
            depthTest: false,
            depthWrite: false,
          })
        );
        const sootMesh = new THREE.Mesh(sootGeo, sootMat);
        sootMesh.renderOrder = 0;
        scene.add(sootMesh);

        // ---------------------------------------------------------------------
        // PASS 1 (renderOrder 1): 3D Outdoor Falling Snow + Original Procedural Fire
        // Both render strictly BEHIND SparkRenderer (renderOrder 2) so 3DGS mullions,
        // curtain, stone fireplace arch, charred oak logs & leather armchair naturally occlude them!
        // ---------------------------------------------------------------------
        snowDepthMin = anchors?.window.snowDepthRange[0] ?? (isMobileProfile ? 6.5 : 5.4);
        snowDepthMax = anchors?.window.snowDepthRange[1] ?? (isMobileProfile ? 10.5 : 8.4);
        if (anchors?.window.outdoorRect) {
          snowRect = anchors.window.outdoorRect;
        }
        for (let i = 0; i < SNOW_COUNT; i++) {
          resetSnowFlake(i, true, fPx, wPx, hPx);
        }
        const snowGeo = track(new THREE.BufferGeometry());
        snowPosAttr = new THREE.BufferAttribute(snowPos, 3);
        snowAlphaAttr = new THREE.BufferAttribute(snowAlphas, 1);
        snowGeo.setAttribute('position', snowPosAttr);
        snowGeo.setAttribute('aSize', new THREE.BufferAttribute(snowSizes, 1));
        snowGeo.setAttribute('aAlpha', snowAlphaAttr);
        snowMat = track(
          new THREE.ShaderMaterial({
            vertexShader: SOFT_PARTICLE_VERT,
            fragmentShader: SOFT_PARTICLE_FRAG,
            uniforms: {
              uPixelRatio: { value: getDpr() },
              uScaleRef: { value: 6.8 },
              uColor: { value: new THREE.Color(0.84, 0.91, 1.0) },
              uOpacity: { value: ambienceRef.current.snowIntensity / 100 },
            },
            transparent: true,
            depthTest: false,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          })
        );
        const snowPoints = new THREE.Points(snowGeo, snowMat);
        snowPoints.renderOrder = 1;
        scene.add(snowPoints);

        // Pure GPU Fragment Shader Wood-Fire recessed cleanly inside firebox cavity (0 CPU pixel loops!)
        const firePlaneDepth = anchors?.firebox.planeDepthMeters ?? 4.78;
        const fireGeo = track(buildSharpRectPlaneGeometry(fireCropRect, firePlaneDepth, fPx, wPx, hPx));
        gpuFire = track(
          createGpuFireMaterial(variant, fireCropRect, anchors?.firebox.boundsRect)
        );
        const fireMesh = new THREE.Mesh(fireGeo, gpuFire.material);
        fireMesh.renderOrder = 1;
        scene.add(fireMesh);

        // ---------------------------------------------------------------------
        // PASS 1b (renderOrder 1): Recessed shadow backings for swinging stockings & waving bear (hidden when idle!)
        // ---------------------------------------------------------------------
        scene.add(livingCtrl.stockingBackingMesh);
        scene.add(livingCtrl.bearBackingMesh);

        // ---------------------------------------------------------------------
        // PASS 2 (renderOrder 2): Apple SHARP 3DGS SplatMesh (streamed with real byte-level progress!)
        // ---------------------------------------------------------------------
        const assetUrl = meta.assetPath || './scenes/vintage25d/gaussian/cabin_v4_sharp.spz';
        const fallbackSpzBytes = Math.round(
          (meta.spzSizeMB ?? (isMobileProfile ? 10.69 : 14.89)) * 1024 * 1024
        );
        const spzBytes = await fetchBinaryWithProgress(
          assetUrl,
          loadAbort.signal,
          fallbackSpzBytes,
          (ratio) => {
            reportLoad('loading', 0.11 + ratio * 0.77, '正在加载圣诞小屋 3D 空间');
          }
        );
        if (disposed) return;

        reportLoad('loading', 0.90, '正在点亮小屋暖光与雪景', true);
        const mesh = new SplatMesh({
          fileBytes: spzBytes,
          fileType: SplatFileType.SPZ,
          fileName: assetUrl.split('/').pop() || 'cabin_v4_sharp.spz',
          worldModifier: livingCtrl.worldModifier,
        });
        mesh.quaternion.set(1, 0, 0, 0);
        scene.add(mesh);
        splatMesh = mesh;
        await mesh.initialized;
        if (disposed) return;
        reportLoad('loading', 0.96, '小屋光影显影中…', true);

        // ---------------------------------------------------------------------
        // PASS 3 (renderOrder 3): Exact 3D-Anchored Living Atmosphere Details
        // ---------------------------------------------------------------------
        scene.add(livingCtrl.bearSparklesPoints);

        // Helper to register a 3D proxy collider + subtle hover aura for a living scene object
        const registerLivingCollider = (
          id: CabinLivingTargetId,
          pos3: [number, number, number],
          size3: [number, number, number],
          isBackgroundSurface = false
        ) => {
          const boxMesh = new THREE.Mesh(track(new THREE.BoxGeometry(1, 1, 1)), proxyMat);
          boxMesh.position.set(...pos3);
          boxMesh.scale.set(...size3);
          boxMesh.userData = { targetId: id, isLiving: true, isBackgroundSurface };
          scene.add(boxMesh);
          livingColliderMeshes.push(boxMesh);
          raycastTargets.push(boxMesh);
          livingAnchorPosMap.set(id, pos3);

          const metaLabel = LIVING_TARGET_LABELS[id];
          const auraGeo = track(new THREE.PlaneGeometry(1, 1));
          const auraMat = track(
            new THREE.ShaderMaterial({
              vertexShader: SIMPLE_UV_VERT,
              fragmentShader: RADIAL_GLOW_FRAG,
              uniforms: {
                uColor: { value: new THREE.Color(...metaLabel.auraColor) },
                uOpacity: { value: 0.0 },
              },
              transparent: true,
              depthTest: false,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            })
          );
          const auraMesh = new THREE.Mesh(auraGeo, auraMat);
          auraMesh.position.set(pos3[0], pos3[1], pos3[2] + 0.14);
          const auraScale = isBackgroundSurface ? 0.55 : Math.max(Math.min(size3[0], size3[1]) * 1.6, 0.34);
          auraMesh.scale.set(auraScale, auraScale, 1);
          auraMesh.renderOrder = 3;
          auraMesh.visible = false;
          scene.add(auraMesh);
          livingHoverAuraMap.set(id, { mat: auraMat, mesh: auraMesh, currentOpacity: 0 });
        };

        // Register Teddy Bear 3D collider directly over the real 3DGS bear
        registerLivingCollider(
          'teddy-bear',
          livingCtrl.bearProfile.colliderPos,
          livingCtrl.bearProfile.colliderSize,
          false
        );

        // 3A. Authentic V4 Tree Fairy Lights locked onto exact Apple SHARP 3D spruce branches!
        if (anchors?.treeBulbs3D && anchors.treeBulbs3D.length > 0) {
          const nB = anchors.treeBulbs3D.length;
          const bPos = new Float32Array(nB * 3);
          const bSize = new Float32Array(nB);
          const bPhase = new Float32Array(nB);
          const bWeight = new Float32Array(nB);
          let minX = Infinity, maxX = -Infinity;
          let minY = Infinity, maxY = -Infinity;
          let sumZ = 0;
          for (let i = 0; i < nB; i++) {
            const b = anchors.treeBulbs3D[i];
            bPos[i * 3] = b.pos[0];
            bPos[i * 3 + 1] = b.pos[1];
            bPos[i * 3 + 2] = b.pos[2];
            bSize[i] = 8.4 + b.r * 1600;
            bPhase[i] = i * 2.39996 + b.pos[0] * 11.3;
            bWeight[i] = b.w;
            if (b.pos[0] < minX) minX = b.pos[0];
            if (b.pos[0] > maxX) maxX = b.pos[0];
            if (b.pos[1] < minY) minY = b.pos[1];
            if (b.pos[1] > maxY) maxY = b.pos[1];
            sumZ += b.pos[2];
          }
          treeTopY = maxY + 0.18;
          treeBotY = minY - 0.10;
          const treeCx = (minX + maxX) * 0.5;
          const treeCy = (minY + maxY) * 0.52;
          const treeCz = sumZ / nB;

          const fairyGeo = track(new THREE.BufferGeometry());
          fairyGeo.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
          fairyGeo.setAttribute('aSize', new THREE.BufferAttribute(bSize, 1));
          fairyGeo.setAttribute('aPhase', new THREE.BufferAttribute(bPhase, 1));
          fairyGeo.setAttribute('aWeight', new THREE.BufferAttribute(bWeight, 1));
          fairyMat = track(
            new THREE.ShaderMaterial({
              vertexShader: FAIRY_LIGHTS_VERT,
              fragmentShader: FAIRY_LIGHTS_FRAG,
              uniforms: {
                uTime: { value: 0 },
                uTwinkle: { value: ambienceRef.current.treeLightsMode === 'twinkle' ? 1 : 0 },
                uBrightness: { value: (ambienceRef.current.treeLightBrightness / 100) * 0.78 },
                uPixelRatio: { value: getDpr() },
                uTreeOnLevel: { value: 1.0 },
                uCascadeY: { value: treeTopY + 0.5 },
                uCascadeActive: { value: 0.0 },
              },
              transparent: true,
              depthTest: false,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            })
          );
          const fairyPoints = new THREE.Points(fairyGeo, fairyMat);
          fairyPoints.renderOrder = 3;
          scene.add(fairyPoints);

          // Soft champagne canopy glow (only blooms when tree lights are boosted or during star ritual!)
          const canopyGeo = track(
            new THREE.PlaneGeometry((maxX - minX) * 1.25, (maxY - minY) * 1.15)
          );
          treeCanopyGlowMat = track(
            new THREE.ShaderMaterial({
              vertexShader: SIMPLE_UV_VERT,
              fragmentShader: RADIAL_GLOW_FRAG,
              uniforms: {
                uColor: { value: new THREE.Color(1.0, 0.80, 0.42) },
                uOpacity: { value: 0.0 },
              },
              transparent: true,
              depthTest: false,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            })
          );
          const canopyMesh = new THREE.Mesh(canopyGeo, treeCanopyGlowMat);
          canopyMesh.position.set(treeCx, treeCy, treeCz + 0.08);
          canopyMesh.renderOrder = 3;
          canopyMesh.visible = false;
          treeCanopyGlowMeshRef = canopyMesh;
          scene.add(canopyMesh);

          // Tree topper star ceremonial golden halo (ignites on clicking tree-star!)
          const starPos = activeAnchorPosMap.get('tree-star') ?? [treeCx, treeTopY, treeCz];
          const starHaloGeo = track(new THREE.PlaneGeometry(0.76, 0.76));
          starTopHaloMat = track(
            new THREE.ShaderMaterial({
              vertexShader: SIMPLE_UV_VERT,
              fragmentShader: RADIAL_GLOW_FRAG,
              uniforms: {
                uColor: { value: new THREE.Color(1.0, 0.89, 0.58) },
                uOpacity: { value: 0.0 },
              },
              transparent: true,
              depthTest: false,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            })
          );
          const starHaloMesh = new THREE.Mesh(starHaloGeo, starTopHaloMat);
          starHaloMesh.position.set(starPos[0], starPos[1], starPos[2] + 0.14);
          starHaloMesh.renderOrder = 3;
          starHaloMesh.visible = false;
          starTopHaloMeshRef = starHaloMesh;
          scene.add(starHaloMesh);

          // Register Christmas Tree Lights 3D collider cleanly across middle canopy (leaving star & gifts free!)
          const canopyW = Math.max(0.65, (maxX - minX) * 0.78);
          const canopyH = Math.max(0.75, (maxY - minY) * 0.68);
          registerLivingCollider(
            'tree-lights',
            [treeCx, minY + (maxY - minY) * 0.54, treeCz - 0.05],
            [canopyW, canopyH, 0.34],
            true
          );
        }

        // 3B. 4 Independent Depth-Anchored Swaying Candle Flames + Per-Candle Warm Halos & Colliders
        if (anchors?.candles3D && anchors.candles3D.length > 0) {
          const nC = Math.min(4, anchors.candles3D.length);
          const cPos = new Float32Array(nC * 3);
          const cSize = new Float32Array(nC);
          const cPhase = new Float32Array(nC);
          const cWeight = new Float32Array(nC);
          const cIdx = new Float32Array(nC);
          for (let i = 0; i < nC; i++) {
            const c = anchors.candles3D[i];
            cPos[i * 3] = c.pos[0];
            cPos[i * 3 + 1] = c.pos[1];
            cPos[i * 3 + 2] = c.pos[2];
            cSize[i] = c.id === 'side-table-votive' ? 17 : 14;
            cPhase[i] = i * 3.1 + 0.4;
            cWeight[i] = 0.86;
            cIdx[i] = i;

            // Per-candle localized warm wall/table halo (invisible at rest, blooms on clicking this candle!)
            const hGeo = track(new THREE.PlaneGeometry(0.42, 0.42));
            const hMat = track(
              new THREE.ShaderMaterial({
                vertexShader: SIMPLE_UV_VERT,
                fragmentShader: RADIAL_GLOW_FRAG,
                uniforms: {
                  uColor: { value: new THREE.Color(1.0, 0.72, 0.30) },
                  uOpacity: { value: 0.0 },
                },
                transparent: true,
                depthTest: false,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
              })
            );
            const hMesh = new THREE.Mesh(hGeo, hMat);
            hMesh.position.set(c.pos[0], c.pos[1], c.pos[2] + 0.06);
            hMesh.renderOrder = 3;
            hMesh.visible = false;
            scene.add(hMesh);
            candleHaloMats.push({ mat: hMat, mesh: hMesh });

            const isNearVotive = c.id === 'side-table-votive';
            const cColliderSize: [number, number, number] = isMobileProfile
              ? isNearVotive
                ? [0.16, 0.18, 0.16]
                : [0.24, 0.30, 0.22]
              : isNearVotive
                ? [0.14, 0.18, 0.14]
                : [0.22, 0.28, 0.20];
            registerLivingCollider(
              `candle-${i}` as CabinLivingTargetId,
              [c.pos[0], c.pos[1] - 0.02, c.pos[2] + 0.03],
              cColliderSize,
              false
            );
          }
          const candleGeo = track(new THREE.BufferGeometry());
          candleGeo.setAttribute('position', new THREE.BufferAttribute(cPos, 3));
          candleGeo.setAttribute('aSize', new THREE.BufferAttribute(cSize, 1));
          candleGeo.setAttribute('aPhase', new THREE.BufferAttribute(cPhase, 1));
          candleGeo.setAttribute('aWeight', new THREE.BufferAttribute(cWeight, 1));
          candleGeo.setAttribute('aCandleIdx', new THREE.BufferAttribute(cIdx, 1));
          candleMat = track(
            new THREE.ShaderMaterial({
              vertexShader: CANDLE_FLAME_VERT,
              fragmentShader: FAIRY_LIGHTS_FRAG,
              uniforms: {
                uTime: { value: 0 },
                uTwinkle: { value: 0.44 },
                uBrightness: { value: 0.74 },
                uPixelRatio: { value: getDpr() },
                uCandleBoost: { value: new THREE.Vector4(0, 0, 0, 0) },
              },
              transparent: true,
              depthTest: false,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            })
          );
          const candlePoints = new THREE.Points(candleGeo, candleMat);
          candlePoints.renderOrder = 3;
          scene.add(candlePoints);
        }

        // 3C. Foreground Hot Cocoa Rising Steam Ribbon (generously wider than the mug rim!) + Clickable Mug Collider
        const cocoaZ = anchors?.cocoaSteam3D.depthMeters ?? 2.07;
        const steamRect: [number, number, number, number] = isMobileProfile
          ? [0.035, 0.575, 0.295, 0.795]
          : [0.062, 0.562, 0.180, 0.790];
        const steamGeo = track(
          buildSharpRectPlaneGeometry(steamRect, Math.max(1.1, cocoaZ - 0.03), fPx, wPx, hPx)
        );
        steamMat = track(
          new THREE.ShaderMaterial({
            vertexShader: SIMPLE_UV_VERT,
            fragmentShader: STEAM_FRAG,
            uniforms: {
              uSteamPhase: { value: 0 },
              uSteamBoost: { value: 0.0 },
            },
            transparent: true,
            depthTest: false,
            depthWrite: false,
          })
        );
        const steamMesh = new THREE.Mesh(steamGeo, steamMat);
        steamMesh.renderOrder = 3;
        scene.add(steamMesh);

        if (anchors?.cocoaSteam3D.pos) {
          const cp = anchors.cocoaSteam3D.pos;
          registerLivingCollider(
            'hot-cocoa',
            [
              cp[0] + (isMobileProfile ? 0.0 : 0.035),
              cp[1] - (isMobileProfile ? 0.045 : 0.04),
              cp[2] + 0.06,
            ],
            isMobileProfile ? [0.24, 0.26, 0.22] : [0.24, 0.25, 0.20],
            false
          );
        }

        // Register Fireplace Hearth & Snowy Window 3D colliders cleanly in world space
        {
          const fbBounds = anchors?.firebox.boundsRect ?? [0.218, 0.516, 0.324, 0.732];
          // Center cleanly inside the visible open flames (clear of the foreground armchair armrest)
          const fbCx = isMobileProfile
            ? fbBounds[0] * 0.42 + fbBounds[2] * 0.58
            : fbBounds[0] * 0.24 + fbBounds[2] * 0.76;
          const fbCy = (fbBounds[1] + fbBounds[3]) * 0.51;
          const fbDepth = firePlaneDepth - 0.14;
          const fbCenter = projectSharpRayToThreeJS(fbCx, fbCy, fbDepth, fPx, wPx, hPx);
          const fbTL = projectSharpRayToThreeJS(fbBounds[0], fbBounds[1], fbDepth, fPx, wPx, hPx);
          const fbBR = projectSharpRayToThreeJS(fbBounds[2], fbBounds[3], fbDepth, fPx, wPx, hPx);
          registerLivingCollider(
            'fireplace-hearth',
            fbCenter,
            [
              Math.max(0.42, Math.abs(fbBR[0] - fbTL[0]) * 0.85),
              Math.max(0.45, Math.abs(fbTL[1] - fbBR[1]) * 0.88),
              0.38,
            ],
            true
          );

          const winU0 = isMobileProfile ? 0.76 : 0.75;
          const winU1 = isMobileProfile ? 0.96 : 0.99;
          const winV0 = isMobileProfile ? 0.10 : 0.04;
          const winV1 = isMobileProfile ? 0.44 : 0.50;
          const winDepth = (anchors?.window.mullionDepthMeters ?? 4.21) + 0.08;
          const winCenter = projectSharpRayToThreeJS(
            (winU0 + winU1) * 0.5,
            (winV0 + winV1) * 0.5,
            winDepth,
            fPx,
            wPx,
            hPx
          );
          const winTL = projectSharpRayToThreeJS(winU0, winV0, winDepth, fPx, wPx, hPx);
          const winBR = projectSharpRayToThreeJS(winU1, winV1, winDepth, fPx, wPx, hPx);
          registerLivingCollider(
            'snowy-window',
            winCenter,
            [
              Math.max(0.55, Math.abs(winBR[0] - winTL[0]) * 0.92),
              Math.max(0.75, Math.abs(winTL[1] - winBR[1]) * 0.90),
              0.30,
            ],
            true
          );
        }

        // 3D. Live Fire-Coupled Warm Light Bounce Sprites + Ephemeral Room-Wide Hearth Surge Washes
        if (anchors?.hearthBounce3D) {
          const addBounceQuad = (
            pos: [number, number, number],
            w: number,
            h: number,
            col: THREE.Color,
            baseOpacity: number
          ) => {
            const g = track(new THREE.PlaneGeometry(w, h));
            const m = track(
              new THREE.ShaderMaterial({
                vertexShader: SIMPLE_UV_VERT,
                fragmentShader: RADIAL_GLOW_FRAG,
                uniforms: {
                  uColor: { value: col },
                  uOpacity: { value: baseOpacity },
                },
                transparent: true,
                depthTest: false,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
              })
            );
            const q = new THREE.Mesh(g, m);
            q.position.set(...pos);
            q.renderOrder = 3;
            scene.add(q);
            bounceMats.push({ mat: m, mesh: q, baseOpacity });
          };
          const addRoomWarmWash = (
            pos: [number, number, number],
            w: number,
            h: number,
            col: THREE.Color,
            peakOpacity: number
          ) => {
            const g = track(new THREE.PlaneGeometry(w, h));
            const m = track(
              new THREE.ShaderMaterial({
                vertexShader: SIMPLE_UV_VERT,
                fragmentShader: RADIAL_GLOW_FRAG,
                uniforms: {
                  uColor: { value: col },
                  uOpacity: { value: 0.0 },
                },
                transparent: true,
                depthTest: false,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
              })
            );
            const q = new THREE.Mesh(g, m);
            q.position.set(...pos);
            q.renderOrder = 3;
            q.visible = false;
            scene.add(q);
            roomWarmMats.push({ mat: m, mesh: q, peakOpacity });
          };
          const hb = anchors.hearthBounce3D;
          addBounceQuad(hb.stoneLeft, 0.85, 1.15, new THREE.Color(1.0, 0.44, 0.12), 0.11);
          addBounceQuad(hb.stoneRight, 0.95, 1.25, new THREE.Color(1.0, 0.46, 0.13), 0.12);
          addBounceQuad(hb.hearthRug, 1.45, 0.78, new THREE.Color(1.0, 0.42, 0.11), 0.11);
          addBounceQuad(hb.chairRim, 0.72, 0.95, new THREE.Color(1.0, 0.48, 0.15), 0.09);

          // Broad soft room-wide warmth washes (opacity 0 at rest; warmly illuminate stone, armchair, rug & gifts on fireplace click!)
          addRoomWarmWash(
            [hb.hearthRug[0] + (isMobileProfile ? 0.25 : 0.55), hb.hearthRug[1] + 0.12, hb.hearthRug[2] + 0.25],
            isMobileProfile ? 2.1 : 3.2,
            isMobileProfile ? 1.4 : 1.75,
            new THREE.Color(1.0, 0.48, 0.16),
            0.15
          );
          addRoomWarmWash(
            [hb.stoneRight[0] - 0.12, hb.stoneRight[1] + 0.22, hb.stoneRight[2] + 0.45],
            isMobileProfile ? 1.85 : 2.6,
            isMobileProfile ? 1.95 : 2.3,
            new THREE.Color(1.0, 0.52, 0.18),
            0.13
          );
        }

        // 3E. Study Desk Brass Lamp Warm Pool & Off-State Localized Dimming
        if (anchors?.deskLamp3D) {
          const lp = anchors.deskLamp3D.pos;
          const lampGlowGeo = track(new THREE.PlaneGeometry(1.15, 1.15));
          lampGlowMat = track(
            new THREE.ShaderMaterial({
              vertexShader: SIMPLE_UV_VERT,
              fragmentShader: RADIAL_GLOW_FRAG,
              uniforms: {
                uColor: { value: new THREE.Color(1.0, 0.72, 0.32) },
                uOpacity: { value: 0.14 },
              },
              transparent: true,
              depthTest: false,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            })
          );
          const lampGlowMesh = new THREE.Mesh(lampGlowGeo, lampGlowMat);
          lampGlowMesh.position.set(lp[0], lp[1], lp[2] + 0.05);
          lampGlowMesh.renderOrder = 3;
          lampGlowMesh.visible = deskLampCur > 0.01;
          lampGlowMeshRef = lampGlowMesh;
          scene.add(lampGlowMesh);

          const lampDimGeo = track(new THREE.PlaneGeometry(1.75, 1.65));
          lampDimMat = track(
            new THREE.ShaderMaterial({
              vertexShader: SIMPLE_UV_VERT,
              fragmentShader: LAMP_DIM_FRAG,
              uniforms: { uDimStrength: { value: 1 - deskLampCur } },
              transparent: true,
              depthTest: false,
              depthWrite: false,
            })
          );
          const lampDimMesh = new THREE.Mesh(lampDimGeo, lampDimMat);
          lampDimMesh.position.set(lp[0] + 0.08, lp[1] - 0.06, lp[2] + 0.04);
          lampDimMesh.renderOrder = 3;
          lampDimMesh.visible = 1 - deskLampCur > 0.005;
          lampDimMeshRef = lampDimMesh;
          scene.add(lampDimMesh);

          // Clickable brass study desk lamp switch (foreground priority over snowy-window behind it!)
          registerLivingCollider(
            'desk-lamp',
            [lp[0], lp[1] + 0.01, lp[2] + 0.12],
            isMobileProfile ? [0.36, 0.48, 0.30] : [0.32, 0.42, 0.28],
            false
          );
        }

        // 3F. Ultra-Sparse Floating Warm Dust Motes in Hearth & Lamp Light Shafts
        for (let i = 0; i < DUST_COUNT; i++) {
          const inLamp = i % 3 === 0;
          const imgX = inLamp ? 0.72 + Math.random() * 0.18 : 0.18 + Math.random() * 0.24;
          const imgY = inLamp ? 0.36 + Math.random() * 0.24 : 0.44 + Math.random() * 0.32;
          const zD = inLamp ? 3.1 + Math.random() * 0.9 : 2.6 + Math.random() * 1.4;
          const [wx, wy, wz] = projectSharpRayToThreeJS(imgX, imgY, zD, fPx, wPx, hPx);
          dustMeta[i * 4] = wx;
          dustMeta[i * 4 + 1] = wy;
          dustMeta[i * 4 + 2] = wz;
          dustMeta[i * 4 + 3] = Math.random() * Math.PI * 2;
          dustPos[i * 3] = wx;
          dustPos[i * 3 + 1] = wy;
          dustPos[i * 3 + 2] = wz;
          dustSizes[i] = 2.0 + Math.random() * 2.2;
          dustAlphas[i] = 0.2 + Math.random() * 0.28;
        }
        const dustGeo = track(new THREE.BufferGeometry());
        dustPosAttr = new THREE.BufferAttribute(dustPos, 3);
        dustGeo.setAttribute('position', dustPosAttr);
        dustGeo.setAttribute('aSize', new THREE.BufferAttribute(dustSizes, 1));
        dustGeo.setAttribute('aAlpha', new THREE.BufferAttribute(dustAlphas, 1));
        dustMat = track(
          new THREE.ShaderMaterial({
            vertexShader: SOFT_PARTICLE_VERT,
            fragmentShader: SOFT_PARTICLE_FRAG,
            uniforms: {
              uPixelRatio: { value: getDpr() },
              uScaleRef: { value: 3.5 },
              uColor: { value: new THREE.Color(1.0, 0.85, 0.56) },
              uOpacity: { value: 0.48 },
            },
            transparent: true,
            depthTest: false,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          })
        );
        const dustPoints = new THREE.Points(dustGeo, dustMat);
        dustPoints.renderOrder = 3;
        scene.add(dustPoints);

        // Prime initial GPU fire uniforms immediately (zero CPU pixel work!)
        if (gpuFire) {
          fireEnergyCur = gpuFire.update(0.016, ambienceRef.current.fireIntensity, prefersReducedMotion);
        }

        isLoaded = true;
        lastActivityAt = performance.now() + 900; // keep initial 2.3s postcard reveal silky 60fps!
        setReady(true);
        // Wait 2 live WebGL frames so the real 3DGS cabin is fully painted before developing the postcard away
        readyFrameRaf1 = window.requestAnimationFrame(() => {
          if (disposed) return;
          readyFrameRaf2 = window.requestAnimationFrame(() => {
            if (disposed) return;
            reportLoad('ready', 1, '圣诞小屋已就绪', true);
          });
        });
      } catch (err) {
        if (disposed || loadAbort.signal.aborted) return;
        console.error('[VintageCabinGaussianScene] Failed to load integrated 3DGS scene:', err);
        if (onFallbackRef.current) {
          reportLoad('loading', Math.max(reportedProgress, 0.25), '正在切换至轻量小屋画卷…', true);
          onFallbackRef.current();
        } else {
          const msg = '无法加载 3D 圣诞小屋资源，请检查网络后重试';
          setLoadError(msg);
          reportLoad('error', reportedProgress, '场景加载失败', true, msg);
        }
      }
    };

    loadGaussianScene();

    const onResize = () => {
      if (!container || disposed) return;
      markActive();
      const w = Math.max(1, container.clientWidth || window.innerWidth);
      const h = Math.max(1, container.clientHeight || window.innerHeight);
      const dpr = getDpr();
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.fov = computeCoverFovDeg(sceneMeta.fovYDeg, camera.aspect, overscanCur, artAspect);
      camera.updateProjectionMatrix();
      if (fairyMat) fairyMat.uniforms.uPixelRatio.value = dpr;
      if (candleMat) candleMat.uniforms.uPixelRatio.value = dpr;
      if (snowMat) snowMat.uniforms.uPixelRatio.value = dpr;
      if (dustMat) dustMat.uniforms.uPixelRatio.value = dpr;
      livingCtrl.setPixelRatio(dpr);
    };

    raycastTargets.push(armchairOccMesh, ...colliderMeshes);
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const occRayDir = new THREE.Vector3();
    const projVec = new THREE.Vector3();
    let hoveredTargetCur: CabinInteractiveTarget | CabinLivingTargetId | null = null;
    const screenPositionsCache: Record<
      string,
      { x: number; y: number; visible: boolean; occluded: boolean }
    > = {};

    const pickInteractiveTarget = (
      clientX: number,
      clientY: number
    ): CabinInteractiveTarget | CabinLivingTargetId | null => {
      if (!isLoaded || interactionLockedRef.current) return null;
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(raycastTargets, false);
      if (hits.length === 0) return null;

      // Respect foreground leather armchair occlusion while still allowing closer foreground objects (cocoa/votive)
      let occluderDist = Infinity;
      let bestForeground: { id: CabinInteractiveTarget | CabinLivingTargetId; dist: number } | null = null;
      let bestBackground: { id: CabinInteractiveTarget | CabinLivingTargetId; dist: number } | null = null;

      for (let i = 0; i < hits.length; i++) {
        const hit = hits[i];
        const ud = hit.object.userData;
        if (ud?.occluder) {
          occluderDist = Math.min(occluderDist, hit.distance);
          continue;
        }
        if (hit.distance > occluderDist) continue;
        const tid = ud?.targetId as CabinInteractiveTarget | CabinLivingTargetId | undefined;
        if (!tid) continue;
        if (ud?.isBackgroundSurface) {
          if (!bestBackground || hit.distance < bestBackground.dist) {
            bestBackground = { id: tid, dist: hit.distance };
          }
        } else {
          if (!bestForeground || hit.distance < bestForeground.dist) {
            bestForeground = { id: tid, dist: hit.distance };
          }
        }
      }

      // Specific foreground objects (gifts, stockings, teddy bear, desk letter, topper star, candles, cocoa)
      // ALWAYS take priority over broad background surfaces (tree canopy, fireplace arch, snowy window)!
      if (bestForeground) return bestForeground.id;
      if (bestBackground) return bestBackground.id;
      return null;
    };

    const setHoveredTargetState = (next: CabinInteractiveTarget | CabinLivingTargetId | null) => {
      if (hoveredTargetCur !== next) {
        hoveredTargetCur = next;
        setHoveredTarget(next);
      }
    };

    let downX = 0;
    let downY = 0;
    let pointerDragged = false;
    let isPointerDown = false;

    const onPointerDown = (e: PointerEvent) => {
      if (interactionLockedRef.current || e.pointerType === 'touch') return;
      markActive();
      isPointerDown = true;
      pointerDragged = false;
      downX = e.clientX;
      downY = e.clientY;
      isDragging = true;
      dragMode = e.button === 2 || e.shiftKey ? 'pan' : 'orbit';
      lastDragX = e.clientX;
      lastDragY = e.clientY;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      markActive();
      if (interactionLockedRef.current) {
        isDragging = false;
        isPointerDown = false;
        setHoveredTargetState(null);
        return;
      }
      if (isPointerDown && Math.hypot(e.clientX - downX, e.clientY - downY) > 6) {
        pointerDragged = true;
      }
      if (isDragging) {
        const dx = e.clientX - lastDragX;
        const dy = e.clientY - lastDragY;
        lastDragX = e.clientX;
        lastDragY = e.clientY;
        if (dragMode === 'orbit') {
          freeTarget.yaw = THREE.MathUtils.clamp(freeTarget.yaw - dx * 0.0018, -0.28, 0.28);
          freeTarget.pitch = THREE.MathUtils.clamp(freeTarget.pitch - dy * 0.0014, -0.14, 0.14);
        } else {
          freeTarget.truckX = THREE.MathUtils.clamp(
            freeTarget.truckX - dx * 0.0014 * sceneDepthZ0,
            -0.14 * sceneDepthZ0,
            0.14 * sceneDepthZ0
          );
          freeTarget.truckY = THREE.MathUtils.clamp(
            freeTarget.truckY + dy * 0.0012 * sceneDepthZ0,
            -0.07 * sceneDepthZ0,
            0.07 * sceneDepthZ0
          );
        }
        return;
      }

      const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
      pointerTarget.nx = Math.max(-1, Math.min(1, nx));
      pointerTarget.ny = Math.max(-1, Math.min(1, ny));

      gestureHoverOwned = false;
      const hitId = pickInteractiveTarget(e.clientX, e.clientY);
      setHoveredTargetState(hitId);
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const wasClick = isPointerDown && !pointerDragged && !interactionLockedRef.current;
      isDragging = false;
      isPointerDown = false;
      if (wasClick) {
        const hitId = pickInteractiveTarget(e.clientX, e.clientY);
        if (hitId) {
          triggerSceneTarget(hitId);
        }
      }
    };

    // Native Mobile Touch Controls: 1-finger tap raycast, 1-finger drag 3D orbit, 2-finger pinch dolly, double-tap reset!
    let touchStartX = 0;
    let touchStartY = 0;
    let touchLastX = 0;
    let touchLastY = 0;
    let touchDragged = false;
    let touchPinching = false;
    let lastPinchDist = 0;
    let lastTapTime = 0;
    let lastTapX = 0;
    let lastTapY = 0;

    const onTouchStart = (e: TouchEvent) => {
      if (interactionLockedRef.current) return;
      markActive();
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
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        lastPinchDist = Math.hypot(dx, dy);
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (interactionLockedRef.current) return;
      markActive();
      if (e.touches.length === 1 && !touchPinching) {
        const t = e.touches[0];
        if (Math.hypot(t.clientX - touchStartX, t.clientY - touchStartY) > 10) {
          touchDragged = true;
        }
        if (touchDragged) {
          e.preventDefault();
          const dx = t.clientX - touchLastX;
          const dy = t.clientY - touchLastY;
          const maxYaw = isMobileProfile ? 0.15 : 0.26;
          const maxPitch = isMobileProfile ? 0.10 : 0.13;
          freeTarget.yaw = THREE.MathUtils.clamp(freeTarget.yaw - dx * 0.0022, -maxYaw, maxYaw);
          freeTarget.pitch = THREE.MathUtils.clamp(freeTarget.pitch - dy * 0.0016, -maxPitch, maxPitch);
        }
        touchLastX = t.clientX;
        touchLastY = t.clientY;
      } else if (e.touches.length === 2) {
        e.preventDefault();
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.hypot(dx, dy);
        if (lastPinchDist > 0) {
          const delta = dist - lastPinchDist;
          freeTarget.dolly = THREE.MathUtils.clamp(
            freeTarget.dolly + delta * 0.0035 * sceneDepthZ0,
            -0.08 * sceneDepthZ0,
            0.34 * sceneDepthZ0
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
          const hitId = pickInteractiveTarget(t.clientX, t.clientY);
          if (hitId) {
            // Suppress synthetic mobile ghost click so it doesn't hit the newly opened modal backdrop
            if (e.cancelable) e.preventDefault();
            triggerSceneTarget(hitId);
          } else {
            const nowTs = performance.now();
            if (
              nowTs - lastTapTime < 320 &&
              Math.hypot(t.clientX - lastTapX, t.clientY - lastTapY) < 34
            ) {
              if (e.cancelable) e.preventDefault();
              resetFreeControls();
              lastTapTime = 0;
            } else {
              lastTapTime = nowTs;
              lastTapX = t.clientX;
              lastTapY = t.clientY;
            }
          }
        }
        touchPinching = false;
        lastPinchDist = 0;
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (interactionLockedRef.current) return;
      markActive();
      e.preventDefault();
      const step = -Math.sign(e.deltaY) * 0.045 * sceneDepthZ0;
      freeTarget.dolly = THREE.MathUtils.clamp(
        freeTarget.dolly + step,
        -0.1 * sceneDepthZ0,
        0.36 * sceneDepthZ0
      );
    };

    const onDoubleClick = () => {
      if (interactionLockedRef.current) return;
      markActive();
      resetFreeControls();
    };
    const onPointerLeave = () => {
      isDragging = false;
      isPointerDown = false;
      pointerTarget.nx = 0;
      pointerTarget.ny = 0;
      setHoveredTargetState(null);
    };
    const onContextMenu = (e: MouseEvent) => e.preventDefault();
    const onVisibility = () => {
      paused = document.hidden;
    };

    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const onReducedMotion = (ev: MediaQueryListEvent) => {
      prefersReducedMotion = ev.matches;
    };
    mq?.addEventListener('change', onReducedMotion);

    const dom = renderer.domElement;
    window.addEventListener('resize', onResize, { passive: true });
    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('pointerleave', onPointerLeave, { passive: true });
    dom.addEventListener('touchstart', onTouchStart, { passive: true });
    dom.addEventListener('touchmove', onTouchMove, { passive: false });
    dom.addEventListener('touchend', onTouchEnd, { passive: false });
    dom.addEventListener('wheel', onWheel, { passive: false });
    dom.addEventListener('dblclick', onDoubleClick);
    dom.addEventListener('contextmenu', onContextMenu);
    document.addEventListener('visibilitychange', onVisibility);

    let lastTime = performance.now();
    let elapsed = 0;
    let steamPhase = 0;
    let fpsFrames = 0;
    let fpsLast = performance.now();
    let currentFps = 60;
    let avgFrameMs = 16.6;
    let fireBounceAccum = 0;

    // Adaptive frame pacing & idle-culling telemetry
    let renderedFrames = 0;
    let skippedFrames = 0;
    let raycastSkips = 0;
    let lastTargetFps = isMobileHardware ? 60 : 0;
    let livingActivePrev = false;
    let prevLocked = interactionLockedRef.current;
    let prevAmbienceRef = ambienceRef.current;
    let prevShowHotspots = showHotspotsRef.current;
    let focusDollyTargetCur = 0;

    // Camera-pose cache for skipping redundant 20x armchair occlusion raycasts when camera is nearly still
    const lastProjCamPos = new THREE.Vector3(Infinity, Infinity, Infinity);
    const lastProjCamQuat = new THREE.Quaternion();
    let lastProjVw = -1;
    let lastProjVh = -1;
    let lastProjStateSig = '';
    const anchorVisCache = new Map<string, { sx: number; sy: number; visible: boolean }>();

    // Decoupled MediaPipe hand-gesture bridge state (consumed inside existing tick, zero extra loops!)
    let gestureWasActive = false;
    let gestureHoverOwned = false;
    let lastGestureTimestamp = 0;
    let lastPinchSequence = 0;
    let lastGestureHoverId: CabinInteractiveTarget | CabinLivingTargetId | null = null;
    let lastGestureHoverAt = 0;
    let magnetTargetId: CabinInteractiveTarget | CabinLivingTargetId | null = null;
    let fistOverviewHoldStart = 0;
    let fistOverviewTriggered = false;
    let palmHoldStart = 0;
    let palmAdjustedSinceSnap = false;
    let palmSnappedThisHold = false;
    const BACKGROUND_LIVING_IDS = new Set<string>([
      'tree-lights',
      'fireplace-hearth',
      'snowy-window',
    ]);

    const resolveGestureTargetWithMagnet = (
      localX: number,
      localY: number,
      rect: DOMRect,
      holdCurrentLock = false
    ): {
      hitId: CabinInteractiveTarget | CabinLivingTargetId | null;
      snappedX: number;
      snappedY: number;
      isMagnetSnapped: boolean;
    } => {
      const rw = Math.max(1, rect.width);
      const rh = Math.max(1, rect.height);

      // While thumb & index are closing (Pinch Lock), keep the currently magnetized target hard-locked!
      if (holdCurrentLock && magnetTargetId) {
        const lockedPos = screenPositionsCache[magnetTargetId];
        if (lockedPos && lockedPos.visible) {
          return {
            hitId: magnetTargetId,
            snappedX: (localX + (lockedPos.x - localX) * 0.84) / rw,
            snappedY: (localY + (lockedPos.y - localY) * 0.84) / rh,
            isMagnetSnapped: true,
          };
        }
      }

      const directHit = pickInteractiveTarget(rect.left + localX, rect.top + localY);
      const directIsForeground = Boolean(directHit && !BACKGROUND_LIVING_IDS.has(directHit));

      const enterR = isMobileProfile ? 66 : Math.round(Math.max(88, Math.min(118, rw * 0.056)));
      const exitR = isMobileProfile ? 92 : Math.round(enterR * 1.38);

      if (directIsForeground && directHit) {
        magnetTargetId = directHit;
        const pos = screenPositionsCache[directHit];
        if (pos && pos.visible) {
          return {
            hitId: directHit,
            snappedX: (localX + (pos.x - localX) * 0.62) / rw,
            snappedY: (localY + (pos.y - localY) * 0.62) / rh,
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

      let bestId: CabinInteractiveTarget | CabinLivingTargetId | null = null;
      let bestDist = Infinity;
      let bestX = localX;
      let bestY = localY;
      let bestLimit = enterR;

      const consider = (id: CabinInteractiveTarget | CabinLivingTargetId) => {
        const pos = screenPositionsCache[id];
        if (!pos || !pos.visible) return;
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

      for (let i = 0; i < CABIN_INTERACTIVE_ANCHORS.length; i++) {
        consider(CABIN_INTERACTIVE_ANCHORS[i].id);
      }
      livingAnchorPosMap.forEach((_, livingId) => {
        if (!BACKGROUND_LIVING_IDS.has(livingId)) {
          consider(livingId);
        }
      });

      if (bestId) {
        magnetTargetId = bestId;
        const closeness = 1 - Math.min(1, bestDist / Math.max(1, bestLimit));
        const pull = 0.58 + 0.34 * closeness;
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

    const debugHandle = {
      version: 'gaussian-sharp-integrated',
      getReady: () => !disposed && isLoaded,
      getFps: () => currentFps,
      getFrameTimeMs: () => Number(avgFrameMs.toFixed(2)),
      getPerfStats: () => ({
        isMobileHardware,
        variant,
        dpr: Number(renderer.getPixelRatio().toFixed(2)),
        targetFps: lastTargetFps,
        renderedFrames,
        skippedFrames,
        sortCount: sparkSortCount,
        raycastSkips,
        fireEngine: 'gpu-shader' as const,
        sparkConfig: {
          maxStdDev: Number(sparkMaxStdDev.toFixed(3)),
          minAlpha: Number(sparkMinAlpha.toFixed(5)),
          maxPixelRadius: sparkMaxPixelRadius,
          clipXY: sparkClipXY,
          sortDistance: sparkSortDistance,
        },
      }),
      getMeta: () => sceneMeta,
      getCamera: () => ({
        x: Number(camera.position.x.toFixed(3)),
        y: Number(camera.position.y.toFixed(3)),
        z: Number(camera.position.z.toFixed(3)),
        fov: Number(camera.fov.toFixed(2)),
      }),
      getFreeOrbitDeg: () => ({
        yaw: Number(THREE.MathUtils.radToDeg(freeCurrent.yaw).toFixed(2)),
        pitch: Number(THREE.MathUtils.radToDeg(freeCurrent.pitch).toFixed(2)),
        targetYaw: Number(THREE.MathUtils.radToDeg(freeTarget.yaw).toFixed(2)),
        targetPitch: Number(THREE.MathUtils.radToDeg(freeTarget.pitch).toFixed(2)),
      }),
      getHoveredTarget: () => hoveredTargetCur,
      setPointerNormalized: (nx: number, ny: number) => {
        markActive();
        pointerTarget.nx = Math.max(-1, Math.min(1, nx));
        pointerTarget.ny = Math.max(-1, Math.min(1, ny));
      },
      setOrbit: (yawDeg: number, pitchDeg = 0, truckX = 0, truckY = 0, dolly = 0) => {
        markActive();
        freeTarget.yaw = THREE.MathUtils.degToRad(yawDeg);
        freeTarget.pitch = THREE.MathUtils.degToRad(pitchDeg);
        freeTarget.truckX = truckX;
        freeTarget.truckY = truckY;
        freeTarget.dolly = dolly;
      },
      resetView: () => {
        markActive();
        resetFreeControls();
        pointerTarget.nx = 0;
        pointerTarget.ny = 0;
      },
      getInteractiveScreenPositions: () => ({ ...screenPositionsCache }),
      getStockingAngles: () => livingCtrl.getDebugState().stockingAnglesDeg,
      getLivingState: () => ({
        ...livingCtrl.getDebugState(),
        deskLampOn: ambienceRef.current.deskLampOn,
      }),
      triggerObject: (id: CabinInteractiveTarget | CabinLivingTargetId) => {
        triggerSceneTarget(id);
      },
    };
    (window as unknown as Record<string, unknown>).__vintageGaussianDebug = debugHandle;
    (window as unknown as Record<string, unknown>).__vintageSpatialDebug = debugHandle;

    const tmpOffset = new THREE.Vector3();
    const tmpPos = new THREE.Vector3();
    const tmpLook = new THREE.Vector3();
    const focusOffsetCur = new THREE.Vector3();
    const focusOffsetTarget = new THREE.Vector3();
    let focusDollyCur = 0;

    const tick = (now: number) => {
      rafId = window.requestAnimationFrame(tick);
      if (paused || disposed) {
        lastTime = now;
        return;
      }

      const amb = ambienceRef.current;
      const locked = interactionLockedRef.current;
      const nextPreset = viewPresetRef.current;

      // Wake full frame rate instantaneously on any UI/preset/modal/ambience state transition
      if (
        locked !== prevLocked ||
        amb !== prevAmbienceRef ||
        showHotspotsRef.current !== prevShowHotspots ||
        nextPreset !== activePreset ||
        resetNonceRef.current !== lastResetNonce
      ) {
        prevLocked = locked;
        prevAmbienceRef = amb;
        prevShowHotspots = showHotspotsRef.current;
        markActive();
      }

      const gfPeek = gestureInputRef.current?.current;
      const gestureTrackedNow = Boolean(gfPeek && gfPeek.enabled && gfPeek.isPresent && !locked);
      if (gestureTrackedNow) {
        markActive();
      }

      const cameraSettling =
        transProgress < 1.0 ||
        Math.abs(freeTarget.yaw - freeCurrent.yaw) > 0.002 ||
        Math.abs(freeTarget.pitch - freeCurrent.pitch) > 0.002 ||
        Math.abs(freeTarget.truckX - freeCurrent.truckX) > 0.002 ||
        Math.abs(freeTarget.truckY - freeCurrent.truckY) > 0.002 ||
        Math.abs(freeTarget.dolly - freeCurrent.dolly) > 0.002 ||
        focusOffsetCur.distanceToSquared(focusOffsetTarget) > 0.0001 ||
        Math.abs(focusDollyCur - focusDollyTargetCur) > 0.002;

      const targetAuroraCheck = amb.windowBackdrop === 'aurora-night' ? 1 : 0;
      const targetLampCheck = amb.deskLampOn ? 1 : 0;
      const shaderSettling =
        Math.abs(auroraMixCur - targetAuroraCheck) > 0.004 ||
        Math.abs(deskLampCur - targetLampCheck) > 0.004;

      const recentlyActive =
        now - lastActivityAt < 1400 || cameraSettling || livingActivePrev || shaderSettling;

      // ProMotion-style adaptive frame pacing:
      // - Mobile active interaction/animation: 60fps cap (prevents 120Hz phones burning 2x GPU power!)
      // - Mobile calm idle viewing: 30fps (cinematic cozy fire/snow with ~50–75% lower GPU thermal load)
      // - Modal open & settled: 15fps on mobile / 24fps on desktop (background stays softly alive while cooling down)
      const targetFps = !isLoaded
        ? 30
        : locked
          ? cameraSettling
            ? 45
            : isMobileHardware
              ? 15
              : 24
          : isMobileHardware
            ? recentlyActive
              ? 60
              : 30
            : 0;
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

      fpsFrames++;
      if (now - fpsLast >= 600) {
        const span = now - fpsLast;
        currentFps = Math.round((fpsFrames * 1000) / span);
        avgFrameMs = span / Math.max(1, fpsFrames);
        fpsFrames = 0;
        fpsLast = now;
      }

      const activeObjId = activeTargetRef.current;
      if (nextPreset !== activePreset || resetNonceRef.current !== lastResetNonce) {
        activePreset = nextPreset;
        lastResetNonce = resetNonceRef.current;
        resetFreeControls();
        applyPresetTargets(activePreset, prefersReducedMotion);
      }

      if (transProgress < 1.0) {
        transProgress = Math.min(1.0, transProgress + dt / TRANS_DURATION);
        const e = easeInOutQuint(transProgress);
        basePosCur.lerpVectors(basePosStart, basePosEnd, e);
        baseLookCur.lerpVectors(baseLookStart, baseLookEnd, e);
        overscanCur = THREE.MathUtils.lerp(overscanStart, overscanEnd, e);
      } else {
        basePosCur.copy(basePosEnd);
        baseLookCur.copy(baseLookEnd);
        overscanCur = overscanEnd;
      }

      const targetPScale = activePresets[activePreset].parallaxScale;
      parallaxScaleCur += (targetPScale - parallaxScaleCur) * Math.min(1, dt * 4.5);

      // Consume decoupled local MediaPipe hand-gesture state (POINT hover, PINCH click, OPEN_PALM orbit, FIST stop)
      const gf = gestureInputRef.current?.current;
      const inModalCloseCooldown = Boolean(gf && now < gf.sceneCooldownUntil);
      const gestureActive = Boolean(
        gf && gf.enabled && gf.isPresent && !locked && !inModalCloseCooldown && isLoaded
      );
      if (gestureActive && gf) {
        gestureWasActive = true;
        const isNewSample = gf.timestamp !== lastGestureTimestamp;
        if (isNewSample) {
          lastGestureTimestamp = gf.timestamp;
        }

        if (gf.gesture === 'FIST') {
          // Fist: immediately halt camera movement; holding 0.42s returns cleanly to Overview (全景)!
          freeTarget.yaw = freeCurrent.yaw;
          freeTarget.pitch = freeCurrent.pitch;
          if (gestureHoverOwned || hoveredTargetCur !== null) {
            setHoveredTargetState(null);
            gestureHoverOwned = false;
          }
          gf.hoveredTargetId = null;
          gf.isMagnetSnapped = false;
          magnetTargetId = null;
          lastGestureHoverId = null;
          lastPinchSequence = gf.pinchSequence;
          palmHoldStart = 0;
          palmAdjustedSinceSnap = false;
          palmSnappedThisHold = false;
          if (fistOverviewHoldStart === 0) {
            fistOverviewHoldStart = now;
          } else if (!fistOverviewTriggered && now - fistOverviewHoldStart >= 420) {
            fistOverviewTriggered = true;
            if (activePreset !== 'overview' || Math.abs(freeCurrent.yaw) > 0.02 || Math.abs(freeCurrent.pitch) > 0.02) {
              activePreset = 'overview';
              resetFreeControls();
              applyPresetTargets('overview', prefersReducedMotion);
              onSelectViewPresetRef.current?.('overview');
            }
          }
        } else if (gf.gesture === 'OPEN_PALM') {
          fistOverviewHoldStart = 0;
          fistOverviewTriggered = false;
          // Open Palm: smooth camera yaw/pitch control; holding steady (0.62s) snaps to nearest visual anchor!
          if (gestureHoverOwned) {
            setHoveredTargetState(null);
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
            const yawSens = isMobileProfile ? 1.15 : 1.48;
            const pitchSens = isMobileProfile ? 0.72 : 0.88;
            const maxYaw =
              activePreset === 'overview'
                ? isMobileProfile
                  ? 0.14
                  : 0.22
                : isMobileProfile
                  ? 0.08
                  : 0.13;
            const maxPitch =
              activePreset === 'overview'
                ? isMobileProfile
                  ? 0.09
                  : 0.11
                : isMobileProfile
                  ? 0.05
                  : 0.07;
            freeTarget.yaw = THREE.MathUtils.clamp(
              freeTarget.yaw - gf.palmDx * yawSens,
              -maxYaw,
              maxYaw
            );
            freeTarget.pitch = THREE.MathUtils.clamp(
              freeTarget.pitch - gf.palmDy * pitchSens,
              -maxPitch,
              maxPitch
            );
          }
          if (
            palmAdjustedSinceSnap &&
            !palmSnappedThisHold &&
            palmHoldStart > 0 &&
            now - palmHoldStart >= 620
          ) {
            palmSnappedThisHold = true;
            palmAdjustedSinceSnap = false;
            const curLookX =
              activePresets[activePreset].targetFrac[0] - Math.sin(freeCurrent.yaw) * 0.95;
            const nearest: CabinViewPreset =
              curLookX < -0.07
                ? 'fireplace'
                : curLookX > 0.085
                  ? 'memories'
                  : 'tree';
            activePreset = nearest;
            resetFreeControls();
            applyPresetTargets(nearest, prefersReducedMotion);
            onSelectViewPresetRef.current?.(nearest);
          }
          // Softly neutralize idle mouse parallax so hand orbit stays smooth & centered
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
            const res = resolveGestureTargetWithMagnet(
              gf.pointerX * rect.width,
              gf.pointerY * rect.height,
              rect,
              gf.pinchLockPhase !== 'FREE'
            );
            setHoveredTargetState(res.hitId);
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
          // Single-shot Pinch edge: triggers magnetized or directly pointed 3D object ONCE
          if (gf.pinchSequence !== lastPinchSequence) {
            lastPinchSequence = gf.pinchSequence;
            if (gf.pinchSequence > gf.consumedPinchSequence) {
              const pinchRes = resolveGestureTargetWithMagnet(
                gf.pinchX * rect.width,
                gf.pinchY * rect.height,
                rect,
                true
              );
              let pinchHit = pinchRes.hitId;
              if (!pinchHit && lastGestureHoverId && now - lastGestureHoverAt < 460) {
                pinchHit = lastGestureHoverId;
              }
              if (pinchHit) {
                triggerSceneTarget(pinchHit);
              }
            }
          }
        }
      } else if (gestureWasActive) {
        // Hand left camera frame, gesture disabled, or modal opened: stop camera & clear gesture hover cleanly
        gestureWasActive = false;
        freeTarget.yaw = freeCurrent.yaw;
        freeTarget.pitch = freeCurrent.pitch;
        if (gestureHoverOwned) {
          setHoveredTargetState(null);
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

      const allowMotion = amb.parallaxEnabled && !prefersReducedMotion && !locked;
      const ptrDamp = 1 - Math.exp(-dt * 4.6);
      if (!locked) {
        pointerCurrent.nx += ((allowMotion ? pointerTarget.nx : 0) - pointerCurrent.nx) * ptrDamp;
        pointerCurrent.ny += ((allowMotion ? pointerTarget.ny : 0) - pointerCurrent.ny) * ptrDamp;
      }

      const freeDamp = 1 - Math.exp(-dt * 6.0);
      freeCurrent.yaw += (freeTarget.yaw - freeCurrent.yaw) * freeDamp;
      freeCurrent.pitch += (freeTarget.pitch - freeCurrent.pitch) * freeDamp;
      freeCurrent.truckX += (freeTarget.truckX - freeCurrent.truckX) * freeDamp;
      freeCurrent.truckY += (freeTarget.truckY - freeCurrent.truckY) * freeDamp;
      freeCurrent.dolly += (freeTarget.dolly - freeCurrent.dolly) * freeDamp;

      const z0 = sceneDepthZ0;
      // Subtle intimate camera focus nudge toward opened 3D object; restores cleanly to exact prior state on close!
      const activeAnchor = activeObjId ? getAnchorById(activeObjId) : undefined;
      if (activeAnchor && locked) {
        focusOffsetTarget.set(
          activeAnchor.focusLookOffset[0] * z0 * 0.55,
          activeAnchor.focusLookOffset[1] * z0 * 0.55,
          0
        );
      } else {
        focusOffsetTarget.set(0, 0, 0);
      }
      const focusDamp = 1 - Math.exp(-dt * 4.2);
      focusOffsetCur.lerp(focusOffsetTarget, focusDamp);
      const focusDollyTarget = activeAnchor && locked ? Math.abs(activeAnchor.focusLookOffset[2]) * z0 * 0.55 : 0;
      focusDollyTargetCur = focusDollyTarget;
      focusDollyCur += (focusDollyTarget - focusDollyCur) * focusDamp;

      const breathX = allowMotion ? Math.sin(elapsed * 0.42) * 0.004 * z0 : 0;
      const breathY = allowMotion ? Math.cos(elapsed * 0.31) * 0.002 * z0 : 0;

      const ptrYaw = -(pointerCurrent.nx * 0.054 + breathX / z0) * parallaxScaleCur;
      const ptrPitch = -(pointerCurrent.ny * 0.022 + breathY / z0) * parallaxScaleCur;

      const totalYaw = ptrYaw + freeCurrent.yaw;
      const totalPitch = ptrPitch + freeCurrent.pitch;

      tmpLook.set(
        baseLookCur.x + freeCurrent.truckX + focusOffsetCur.x,
        baseLookCur.y + freeCurrent.truckY + focusOffsetCur.y,
        baseLookCur.z
      );

      tmpOffset.subVectors(basePosCur, baseLookCur);
      const radius = Math.max(0.35 * z0, tmpOffset.length() - freeCurrent.dolly - focusDollyCur);
      tmpOffset.normalize().multiplyScalar(radius);

      const cosY = Math.cos(totalYaw);
      const sinY = Math.sin(totalYaw);
      const rx = tmpOffset.x * cosY + tmpOffset.z * sinY;
      const rz = -tmpOffset.x * sinY + tmpOffset.z * cosY;
      const cosP = Math.cos(totalPitch);
      const sinP = Math.sin(totalPitch);
      const ry = tmpOffset.y * cosP - rz * sinP;
      const rz2 = tmpOffset.y * sinP + rz * cosP;

      tmpPos.set(tmpLook.x + rx, tmpLook.y + ry, tmpLook.z + rz2);
      camera.position.copy(tmpPos);
      camera.lookAt(tmpLook);
      camera.updateMatrixWorld();

      const nextFov = computeCoverFovDeg(sceneMeta.fovYDeg, camera.aspect, overscanCur, artAspect);
      if (Math.abs(nextFov - camera.fov) > 0.01) {
        camera.fov = nextFov;
        camera.updateProjectionMatrix();
      }

      // Project 3D object anchors to live screen coordinates (skip redundant 20x raycasts when camera & UI are steady!)
      if (isLoaded) {
        const vw = Math.max(1, container.clientWidth || window.innerWidth);
        const vh = Math.max(1, container.clientHeight || window.innerHeight);
        const showAllPins = showHotspotsRef.current && !locked;
        const projStateSig = `${showAllPins ? 1 : 0}|${locked ? 1 : 0}|${hoveredTargetCur ?? ''}|${ceremonialTargetId ?? ''}|${activeObjId ?? ''}`;
        const camMovedForProj =
          lastProjCamPos.distanceToSquared(camera.position) > 0.000009 ||
          Math.abs(lastProjCamQuat.dot(camera.quaternion)) < 0.999998 ||
          vw !== lastProjVw ||
          vh !== lastProjVh;
        const stateChangedForProj = projStateSig !== lastProjStateSig;

        if (camMovedForProj || stateChangedForProj) {
          lastProjCamPos.copy(camera.position);
          lastProjCamQuat.copy(camera.quaternion);
          lastProjVw = vw;
          lastProjVh = vh;
          lastProjStateSig = projStateSig;

          for (let i = 0; i < CABIN_INTERACTIVE_ANCHORS.length; i++) {
            const anchor = CABIN_INTERACTIVE_ANCHORS[i];
            let cached = anchorVisCache.get(anchor.id);
            if (camMovedForProj || !cached) {
              const [ax, ay, az] = activeAnchorPosMap.get(anchor.id) ?? anchor.pos3;
              projVec.set(ax, ay, az);
              const distToCam = projVec.distanceTo(camera.position);
              occRayDir.copy(projVec).sub(camera.position).normalize();
              raycaster.set(camera.position, occRayDir);
              raycaster.far = Math.max(0.1, distToCam - 0.16);
              const occHit = raycaster.intersectObject(armchairOccMesh, false);
              raycaster.far = Infinity;
              const occluded = occHit.length > 0;

              projVec.project(camera);
              const inFrustum =
                projVec.z >= -1 &&
                projVec.z <= 1 &&
                Math.abs(projVec.x) <= 0.96 &&
                Math.abs(projVec.y) <= 0.94;
              const visible = inFrustum && !occluded;
              const sx = (projVec.x * 0.5 + 0.5) * vw;
              const sy = (-projVec.y * 0.5 + 0.5) * vh;

              screenPositionsCache[anchor.id] = {
                x: Math.round(sx),
                y: Math.round(sy),
                visible,
                occluded,
              };
              cached = { sx, sy, visible };
              anchorVisCache.set(anchor.id, cached);
            }

            const isHovered = !locked && !ceremonialTargetId && hoveredTargetCur === anchor.id;
            const pinEl = pinRefs.current[i];
            if (pinEl) {
              const pinVisible =
                cached.visible && !locked && !ceremonialTargetId && (isHovered || showAllPins);
              if (pinVisible || stateChangedForProj) {
                pinEl.style.transform = `translate3d(${cached.sx.toFixed(1)}px, ${cached.sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
              }
              pinEl.style.opacity = pinVisible ? '1' : '0';
              pinEl.style.pointerEvents = pinVisible && showAllPins ? 'auto' : 'none';
              pinEl.dataset.hovered = isHovered ? 'true' : 'false';
            }
          }

          let hoveredLivingPos: { x: number; y: number } | null = null;
          livingAnchorPosMap.forEach((pos3, livingId) => {
            let cached = anchorVisCache.get(livingId);
            if (camMovedForProj || !cached) {
              projVec.set(pos3[0], pos3[1], pos3[2]);
              const distToCam = projVec.distanceTo(camera.position);
              occRayDir.copy(projVec).sub(camera.position).normalize();
              raycaster.set(camera.position, occRayDir);
              raycaster.far = Math.max(0.1, distToCam - 0.16);
              const occHit = raycaster.intersectObject(armchairOccMesh, false);
              raycaster.far = Infinity;
              const occluded = occHit.length > 0;

              projVec.project(camera);
              const inFrustum =
                projVec.z >= -1 &&
                projVec.z <= 1 &&
                Math.abs(projVec.x) <= 0.98 &&
                Math.abs(projVec.y) <= 0.96;
              const visible = inFrustum && !occluded;
              const sx = (projVec.x * 0.5 + 0.5) * vw;
              const sy = (-projVec.y * 0.5 + 0.5) * vh;

              screenPositionsCache[livingId] = {
                x: Math.round(sx),
                y: Math.round(sy),
                visible,
                occluded,
              };
              cached = { sx, sy, visible };
              anchorVisCache.set(livingId, cached);
            }

            if (!locked && !ceremonialTargetId && hoveredTargetCur === livingId && cached.visible) {
              hoveredLivingPos = { x: cached.sx, y: cached.sy };
            }
          });

          const lhEl = livingHoverRef.current;
          if (lhEl) {
            if (hoveredLivingPos) {
              const hp = hoveredLivingPos as { x: number; y: number };
              const clampedX = Math.max(88, Math.min(vw - 88, hp.x));
              const clampedY = Math.max(64, Math.min(vh - 96, hp.y - 18));
              lhEl.style.transform = `translate3d(${clampedX.toFixed(1)}px, ${clampedY.toFixed(1)}px, 0) translate(-50%, -100%)`;
              lhEl.style.opacity = '1';
            } else {
              lhEl.style.opacity = '0';
            }
          }
        } else {
          raycastSkips += 1;
        }

        // Update hover/active auras & aggressively cull zero-opacity meshes from WebGL draw list!
        for (let i = 0; i < CABIN_INTERACTIVE_ANCHORS.length; i++) {
          const anchor = CABIN_INTERACTIVE_ANCHORS[i];
          const auraEntry = hoverAuraMap.get(anchor.id);
          if (!auraEntry) continue;
          const visible = anchorVisCache.get(anchor.id)?.visible ?? false;
          const isCeremonialThis = ceremonialTargetId === anchor.id;
          const isHovered = !locked && !ceremonialTargetId && hoveredTargetCur === anchor.id;
          const isActive = activeObjId === anchor.id;
          const targetAuraOp = !visible
            ? 0
            : isActive
              ? 0.42 + 0.06 * Math.sin(elapsed * 3.8)
              : isCeremonialThis
                ? 0.09
                : isHovered
                  ? 0.28 + 0.06 * Math.sin(elapsed * 3.2)
                  : showAllPins
                    ? 0.08 + 0.025 * Math.sin(elapsed * 2.2 + i)
                    : 0;
          if (targetAuraOp === 0 && auraEntry.currentOpacity <= 0.003) {
            if (auraEntry.mesh.visible) {
              auraEntry.currentOpacity = 0;
              auraEntry.mat.uniforms.uOpacity.value = 0;
              auraEntry.mesh.visible = false;
            }
            continue;
          }
          auraEntry.currentOpacity += (targetAuraOp - auraEntry.currentOpacity) * Math.min(1, dt * 8.5);
          if (auraEntry.currentOpacity <= 0.003 && targetAuraOp === 0) {
            auraEntry.currentOpacity = 0;
            auraEntry.mat.uniforms.uOpacity.value = 0;
            auraEntry.mesh.visible = false;
          } else {
            auraEntry.mesh.visible = true;
            auraEntry.mat.uniforms.uOpacity.value = auraEntry.currentOpacity;
            auraEntry.mesh.lookAt(camera.position);
          }
        }

        livingHoverAuraMap.forEach((auraEntry, livingId) => {
          const visible = anchorVisCache.get(livingId)?.visible ?? false;
          const isHoveredLiving =
            !locked && !ceremonialTargetId && hoveredTargetCur === livingId && visible;
          const targetOp = isHoveredLiving ? 0.16 + 0.04 * Math.sin(elapsed * 3.0) : 0;
          if (targetOp === 0 && auraEntry.currentOpacity <= 0.003) {
            if (auraEntry.mesh.visible) {
              auraEntry.currentOpacity = 0;
              auraEntry.mat.uniforms.uOpacity.value = 0;
              auraEntry.mesh.visible = false;
            }
            return;
          }
          auraEntry.currentOpacity += (targetOp - auraEntry.currentOpacity) * Math.min(1, dt * 8.5);
          if (auraEntry.currentOpacity <= 0.003 && targetOp === 0) {
            auraEntry.currentOpacity = 0;
            auraEntry.mat.uniforms.uOpacity.value = 0;
            auraEntry.mesh.visible = false;
          } else {
            auraEntry.mesh.visible = true;
            auraEntry.mat.uniforms.uOpacity.value = auraEntry.currentOpacity;
            auraEntry.mesh.lookAt(camera.position);
          }
        });
      }

      if (locked && pendingHandoffTimer !== null) {
        window.clearTimeout(pendingHandoffTimer);
        pendingHandoffTimer = null;
        ceremonialTargetId = null;
      }

      // Advance Unified Living Scene Feedback Controller (Stockings, Teddy Bear, Tree, Star, Fire, Window, Candles, Cocoa)
      const ls = livingCtrl.update(dt, fireEnergyCur, prefersReducedMotion);
      livingActivePrev =
        ls.splatDirty ||
        ls.teddyActive ||
        ls.anyStockingActive ||
        ls.starCascadeActive > 0.005 ||
        ls.starTopGlow > 0.005 ||
        ls.fireSurge > 0.005 ||
        ls.windowGust > 0.005 ||
        ls.cocoaBoost > 0.005 ||
        ls.candleBoosts.lengthSq() > 0.0001;
      if (isLoaded && splatMesh && ls.splatDirty) {
        splatMesh.updateVersion();
      }

      // Pure GPU Fragment Shader Wood Fire (0 CPU pixel loops, 0 CanvasTexture uploads!)
      if (isLoaded && gpuFire) {
        fireEnergyCur = gpuFire.update(
          dt,
          amb.fireIntensity,
          prefersReducedMotion,
          ls.fireSurge
        );
        fireBounceAccum += dt;
        if (fireBounceAccum >= 0.04) {
          fireBounceAccum = 0;
          if (sootMat) sootMat.uniforms.uFireGlow.value = fireEnergyCur * (1.0 + ls.fireSurge * 0.42);
          for (const b of bounceMats) {
            const op = b.baseOpacity * fireEnergyCur * (1.0 + ls.fireSurge * 0.78);
            b.mat.uniforms.uOpacity.value = op;
            b.mesh.visible = op > 0.003;
          }
        }
      }
      for (const rw of roomWarmMats) {
        const op = rw.peakOpacity * ls.fireSurge * (0.85 + 0.15 * fireEnergyCur);
        rw.mat.uniforms.uOpacity.value = op;
        rw.mesh.visible = op > 0.003;
      }

      // Smooth ambience + living feedback shader updates
      const targetAurora = amb.windowBackdrop === 'aurora-night' ? 1 : 0;
      auroraMixCur += (targetAurora - auroraMixCur) * Math.min(1, dt * 2.6);
      const targetLamp = amb.deskLampOn ? 1 : 0;
      deskLampCur += (targetLamp - deskLampCur) * Math.min(1, dt * 4.5);

      if (outdoorMat) {
        outdoorMat.uniforms.uAuroraMix.value = auroraMixCur;
        outdoorMat.uniforms.uTime.value = elapsed;
      }
      if (lampGlowMat) {
        const op = 0.17 * deskLampCur;
        lampGlowMat.uniforms.uOpacity.value = op;
        if (lampGlowMeshRef) lampGlowMeshRef.visible = op > 0.003;
      }
      if (lampDimMat) {
        const dim = 1 - deskLampCur;
        lampDimMat.uniforms.uDimStrength.value = dim;
        if (lampDimMeshRef) lampDimMeshRef.visible = dim > 0.005;
      }
      if (fairyMat) {
        fairyMat.uniforms.uTime.value = elapsed;
        fairyMat.uniforms.uTwinkle.value =
          amb.treeLightsMode === 'twinkle' && !prefersReducedMotion ? 1 : 0;
        fairyMat.uniforms.uBrightness.value = (amb.treeLightBrightness / 100) * 0.78;
        fairyMat.uniforms.uTreeOnLevel.value = ls.treeOnLevel;
        fairyMat.uniforms.uCascadeActive.value = ls.starCascadeActive;
        fairyMat.uniforms.uCascadeY.value = THREE.MathUtils.lerp(
          treeTopY + 0.15,
          treeBotY - 0.15,
          ls.starCascadeProgress
        );
      }
      if (treeCanopyGlowMat) {
        const op = 0.115 * ls.starCascadeActive;
        treeCanopyGlowMat.uniforms.uOpacity.value = op;
        if (treeCanopyGlowMeshRef) treeCanopyGlowMeshRef.visible = op > 0.003;
      }
      if (starTopHaloMat) {
        const op = 0.52 * ls.starTopGlow;
        starTopHaloMat.uniforms.uOpacity.value = op;
        if (starTopHaloMeshRef) starTopHaloMeshRef.visible = op > 0.003;
      }
      if (candleMat) {
        candleMat.uniforms.uTime.value = elapsed;
        candleMat.uniforms.uTwinkle.value = prefersReducedMotion ? 0 : 0.44;
        candleMat.uniforms.uCandleBoost.value.copy(ls.candleBoosts);
      }
      for (let ci = 0; ci < candleHaloMats.length; ci++) {
        const op = 0.25 * ls.candleBoosts.getComponent(ci);
        candleHaloMats[ci].mat.uniforms.uOpacity.value = op;
        candleHaloMats[ci].mesh.visible = op > 0.003;
      }
      if (!prefersReducedMotion) {
        // Monotonic phase integration keeps steam curl slow & buttery-smooth with zero speed jump!
        steamPhase += dt * (0.74 + 0.14 * ls.cocoaBoost);
      }
      if (steamMat) {
        steamMat.uniforms.uSteamPhase.value = steamPhase;
        steamMat.uniforms.uSteamBoost.value = ls.cocoaBoost;
      }

      // Advance 3D Outdoor Falling Snow behind 3DGS wooden mullions (+ temporary winter gust on window click!)
      const snowNorm = amb.snowIntensity / 100;
      const effectiveSnowVis = Math.min(1.0, snowNorm + ls.windowGust * 0.35);
      if (snowMat && snowPosAttr) {
        snowMat.uniforms.uOpacity.value = effectiveSnowVis * (0.92 + 0.14 * ls.windowGust);
        if (effectiveSnowVis > 0.01 && !prefersReducedMotion) {
          const fPx = sceneMeta.focalLengthPx || 1092.633;
          const [wPx, hPx] = sceneMeta.inputSize || [1376, 768];
          const speedScale = (0.55 + snowNorm * 0.95) * (1.0 + 0.62 * ls.windowGust);
          const windX = -0.32 * ls.windowGust;
          const activeSnowCount = ls.windowGust > 0.005 ? SNOW_COUNT : SNOW_COUNT_BASE;
          for (let i = 0; i < activeSnowCount; i++) {
            const idx = i * 3;
            snowPos[idx] +=
              (snowVel[idx] + windX + Math.sin(elapsed * 1.15 + snowPhase[i]) * (0.09 + 0.06 * ls.windowGust)) *
              dt *
              speedScale;
            snowPos[idx + 1] += snowVel[idx + 1] * dt * speedScale;
            if (snowPos[idx + 1] < -0.65) {
              resetSnowFlake(i, false, fPx, wPx, hPx);
            }
          }
          snowPosAttr.needsUpdate = true;
        }
        if (snowAlphaAttr) {
          if (ls.windowGust > 0.002) {
            for (let i = 0; i < SNOW_COUNT; i++) {
              snowAlphas[i] =
                i < SNOW_COUNT_BASE
                  ? snowBaseAlphas[i] * (1.0 + 0.22 * ls.windowGust)
                  : snowBaseAlphas[i] * ls.windowGust;
            }
            snowAlphaAttr.needsUpdate = true;
          } else if (snowAlphas[SNOW_COUNT_BASE] > 0) {
            for (let i = 0; i < SNOW_COUNT; i++) {
              snowAlphas[i] = i < SNOW_COUNT_BASE ? snowBaseAlphas[i] : 0;
            }
            snowAlphaAttr.needsUpdate = true;
          }
        }
      }

      // Advance gentle warm floating dust motes
      if (dustPosAttr && !prefersReducedMotion) {
        for (let i = 0; i < DUST_COUNT; i++) {
          const m = i * 4;
          const ph = dustMeta[m + 3];
          dustPos[i * 3] = dustMeta[m] + Math.sin(elapsed * 0.35 + ph) * 0.08;
          dustPos[i * 3 + 1] = dustMeta[m + 1] + Math.cos(elapsed * 0.28 + ph * 1.3) * 0.06;
        }
        dustPosAttr.needsUpdate = true;
      }

      renderer.render(scene, camera);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      disposed = true;
      loadAbort.abort();
      if (readyFrameRaf1) window.cancelAnimationFrame(readyFrameRaf1);
      if (readyFrameRaf2) window.cancelAnimationFrame(readyFrameRaf2);
      if (pendingHandoffTimer !== null) {
        window.clearTimeout(pendingHandoffTimer);
        pendingHandoffTimer = null;
      }
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointerleave', onPointerLeave);
      dom.removeEventListener('touchstart', onTouchStart);
      dom.removeEventListener('touchmove', onTouchMove);
      dom.removeEventListener('touchend', onTouchEnd);
      dom.removeEventListener('wheel', onWheel);
      dom.removeEventListener('dblclick', onDoubleClick);
      dom.removeEventListener('contextmenu', onContextMenu);
      document.removeEventListener('visibilitychange', onVisibility);
      mq?.removeEventListener('change', onReducedMotion);
      delete (window as unknown as Record<string, unknown>).__vintageGaussianDebug;
      delete (window as unknown as Record<string, unknown>).__vintageSpatialDebug;
      if (splatMesh) {
        scene.remove(splatMesh);
        splatMesh.dispose();
      }
      scene.remove(spark);
      for (const item of disposables) {
        item.dispose();
      }
      renderer.dispose();
      if (dom.parentNode === container) {
        container.removeChild(dom);
      }
    };
  }, []);

  return (
    <div
      ref={mountRef}
      className={`relative w-full h-full overflow-hidden bg-[#0b0806] select-none ${
        interactionLocked
          ? 'cursor-default'
          : hoveredTarget
            ? 'cursor-pointer'
            : 'cursor-grab active:cursor-grabbing'
      }`}
      data-cabin-engine="gaussian"
      data-cabin-variant={profileVariant}
      data-gaussian-ready={ready ? 'true' : 'false'}
      data-hovered-target={hoveredTarget ?? ''}
    >
      {/* 3D-Projected Restrained Interactive Pin & Hover Label Layer (ref-driven at 60fps, zero clutter by default!) */}
      <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
        {CABIN_INTERACTIVE_ANCHORS.map((anchor, idx) => {
          const isHovered = hoveredTarget === anchor.id && !interactionLocked;
          return (
            <button
              key={anchor.id}
              ref={(el) => {
                pinRefs.current[idx] = el;
              }}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (!interactionLocked) {
                  triggerTargetRef.current(anchor.id);
                }
              }}
              aria-label={`${anchor.labelZh} (${anchor.labelEn})`}
              data-anchor-id={anchor.id}
              className="absolute left-0 top-0 flex flex-col items-center transition-opacity duration-250 focus:outline-none cursor-pointer"
              style={{ opacity: 0 }}
            >
              {/* Restrained Champagne-Gold Diamond Shimmer Cue */}
              <span
                className="relative flex items-center justify-center w-4 h-4"
                aria-hidden="true"
              >
                <span
                  className="absolute w-3.5 h-3.5 rounded-full transition-transform duration-300"
                  style={{
                    background: 'radial-gradient(circle, rgba(236, 200, 128, 0.52) 0%, transparent 72%)',
                    transform: isHovered ? 'scale(1.65)' : 'scale(1.1)',
                  }}
                />
                <span
                  className="w-2 h-2 rotate-45 border transition-all duration-250"
                  style={{
                    borderColor: '#F4EBDC',
                    backgroundColor: isHovered ? '#E5C380' : 'rgba(110, 30, 43, 0.85)',
                    boxShadow: isHovered
                      ? '0 0 14px rgba(240, 204, 130, 0.85)'
                      : '0 0 8px rgba(216, 183, 123, 0.55)',
                    transform: isHovered ? 'rotate(45deg) scale(1.2)' : 'rotate(45deg) scale(1)',
                  }}
                />
              </span>

              {/* Delicate Editorial Label (shown cleanly ONLY when hovered so scene stays serene!) */}
              <span
                className="mt-1.5 px-2.5 py-1 rounded-[2px] border sm:backdrop-blur-md whitespace-nowrap transition-all duration-250 shadow-[0_6px_20px_rgba(0,0,0,0.45)]"
                style={{
                  opacity: isHovered ? 1 : 0,
                  transform: isHovered ? 'translateY(0px)' : 'translateY(4px)',
                  backgroundColor: 'rgba(22, 14, 10, 0.84)',
                  borderColor: 'rgba(216, 183, 123, 0.48)',
                  color: '#F4EBDC',
                }}
              >
                <span className="font-cinzel text-[8px] uppercase tracking-[0.2em] text-[#D8B77B] mr-1.5">
                  {anchor.labelEn}
                </span>
                <span className="text-[11px] tracking-[0.12em]">{anchor.labelZh}</span>
              </span>
            </button>
          );
        })}

        {/* Restrained Single-Line Whisper Cue shown ONLY when hovering a living ambient scene object */}
        <div
          ref={livingHoverRef}
          className="pointer-events-none absolute left-0 top-0 transition-opacity duration-200"
          style={{ opacity: 0 }}
        >
          {hoveredTarget && isLivingTarget(hoveredTarget) && !interactionLocked && (
            <span
              className="inline-flex items-center px-2.5 py-1 rounded-[2px] border sm:backdrop-blur-md whitespace-nowrap shadow-[0_6px_20px_rgba(0,0,0,0.45)]"
              style={{
                backgroundColor: 'rgba(22, 14, 10, 0.82)',
                borderColor: 'rgba(216, 183, 123, 0.44)',
                color: '#F4EBDC',
              }}
            >
              <span className="font-cinzel text-[8px] uppercase tracking-[0.2em] text-[#D8B77B] mr-1.5">
                {LIVING_TARGET_LABELS[hoveredTarget].labelEn}
              </span>
              <span className="text-[11px] tracking-[0.12em]">
                {LIVING_TARGET_LABELS[hoveredTarget].labelZh}
              </span>
            </span>
          )}
        </div>
      </div>

      {!ready && !loadError && !onLoadProgress && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center font-editorial italic text-base tracking-[0.18em] text-[#f4ebdc]/75 animate-pulse">
          Entering Vintage Noel Cabin...
        </div>
      )}
      {loadError && !onLoadProgress && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm tracking-wider text-amber-200/80">
          {loadError}
        </div>
      )}
    </div>
  );
}
