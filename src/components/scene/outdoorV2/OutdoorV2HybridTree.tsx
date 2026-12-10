import { useEffect, useMemo, useRef } from 'react';
import type { MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { AudioMetrics } from '../../../types';
import { TREE_BOTTOM_Y, TREE_HEIGHT, TREE_RADIUS, TREE_TOP_Y } from '../constants';
import type { OutdoorV2TreeCalibration } from './outdoorV2Shared';

/** Deterministic PRNG so the invisible spruce skeleton & dual-layer stardust are repeatable */
function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * V6 Visual Refinement Profiles (all strictly 40k pure particles, zero solid foliage, zero V4 yellow fog):
 * - 'v5': Exact V5 rollback baseline for apples-to-apples comparison
 * - 'a' : V6-A Clustered Crystal Sculpture (organic bough pockets, crisp snow-touching root, hugging ribbon)
 * - 'b' : V6-B Lush Layered Radiance (richer mid-lower fullness, stronger bough density rhythm, vibrant glints)
 * - 'c' : V6-C Ethereal Haute Filigree (tight calligraphic bough tufts, maximum airy crystal clarity, slender ribbon)
 */
type StardustV6Variant = 'v5' | 'a' | 'b' | 'c';

interface StardustV6Profile {
  id: StardustV6Variant;
  useClusteredInnerCore: boolean;
  midLowerFillBoost: number;
  boughClumpContrast: number;
  twigSpreadScale: number;
  lowerSkirtTightness: number;
  groundedRootRatio: number;
  snowRootFloorOffset: number;
  velvetSizeMin: number;
  velvetSizeRange: number;
  velvetOpacity: number;
  boughOpacity: number;
  outerSparkleOpacity: number;
  highlightCount: number;
  ribbonHStart: number;
  ribbonRScaleBottom: number;
  ribbonRScaleTop: number;
  ribbonROffset: number;
  ribbonWidthBottom: number;
  ribbonWidthTop: number;
  ribbonLumScale: number;
  ribbonEntryFade: number;
}

const STARDUST_V6_PROFILES: Record<StardustV6Variant, StardustV6Profile> = {
  v5: {
    id: 'v5',
    useClusteredInnerCore: false,
    midLowerFillBoost: 0.34,
    boughClumpContrast: 0.0,
    twigSpreadScale: 1.0,
    lowerSkirtTightness: 0.96,
    groundedRootRatio: 0.14,
    snowRootFloorOffset: 0.08,
    velvetSizeMin: 0.068,
    velvetSizeRange: 0.058,
    velvetOpacity: 0.45,
    boughOpacity: 0.81,
    outerSparkleOpacity: 0.84,
    highlightCount: 520,
    ribbonHStart: 0.12,
    ribbonRScaleBottom: 1.0,
    ribbonRScaleTop: 1.08,
    ribbonROffset: 0.10,
    ribbonWidthBottom: 0.29,
    ribbonWidthTop: 0.068,
    ribbonLumScale: 1.66,
    ribbonEntryFade: 0.14,
  },
  a: {
    id: 'a',
    useClusteredInnerCore: true,
    midLowerFillBoost: 0.56,
    boughClumpContrast: 0.72,
    twigSpreadScale: 0.84,
    lowerSkirtTightness: 0.87,
    groundedRootRatio: 0.20,
    snowRootFloorOffset: 0.015,
    velvetSizeMin: 0.064,
    velvetSizeRange: 0.054,
    velvetOpacity: 0.46,
    boughOpacity: 0.83,
    outerSparkleOpacity: 0.85,
    highlightCount: 540,
    ribbonHStart: 0.15,
    ribbonRScaleBottom: 0.92,
    ribbonRScaleTop: 1.03,
    ribbonROffset: 0.048,
    ribbonWidthBottom: 0.24,
    ribbonWidthTop: 0.058,
    ribbonLumScale: 1.56,
    ribbonEntryFade: 0.18,
  },
  b: {
    id: 'b',
    useClusteredInnerCore: true,
    midLowerFillBoost: 0.72,
    boughClumpContrast: 0.92,
    twigSpreadScale: 0.80,
    lowerSkirtTightness: 0.88,
    groundedRootRatio: 0.22,
    snowRootFloorOffset: 0.014,
    velvetSizeMin: 0.072,
    velvetSizeRange: 0.058,
    velvetOpacity: 0.52,
    boughOpacity: 0.86,
    outerSparkleOpacity: 0.88,
    highlightCount: 580,
    ribbonHStart: 0.17,
    ribbonRScaleBottom: 0.94,
    ribbonRScaleTop: 1.04,
    ribbonROffset: 0.055,
    ribbonWidthBottom: 0.25,
    ribbonWidthTop: 0.062,
    ribbonLumScale: 1.62,
    ribbonEntryFade: 0.25,
  },
  c: {
    id: 'c',
    useClusteredInnerCore: true,
    midLowerFillBoost: 0.50,
    boughClumpContrast: 1.08,
    twigSpreadScale: 0.72,
    lowerSkirtTightness: 0.85,
    groundedRootRatio: 0.19,
    snowRootFloorOffset: 0.015,
    velvetSizeMin: 0.056,
    velvetSizeRange: 0.046,
    velvetOpacity: 0.39,
    boughOpacity: 0.80,
    outerSparkleOpacity: 0.89,
    highlightCount: 550,
    ribbonHStart: 0.16,
    ribbonRScaleBottom: 0.91,
    ribbonRScaleTop: 1.02,
    ribbonROffset: 0.040,
    ribbonWidthBottom: 0.21,
    ribbonWidthTop: 0.052,
    ribbonLumScale: 1.50,
    ribbonEntryFade: 0.19,
  },
};

// Default variant updated after visual A/B/C acceptance review
const DEFAULT_V6_VARIANT: StardustV6Variant = 'b';

function resolveV6Variant(): StardustV6Variant {
  if (typeof window !== 'undefined') {
    const raw = new URLSearchParams(window.location.search).get('v6Variant')?.toLowerCase();
    if (raw === 'v5' || raw === 'a' || raw === 'b' || raw === 'c') {
      return raw;
    }
  }
  return DEFAULT_V6_VARIANT;
}

/** Optional deterministic animation timestamp (?freezeTime=4.0) strictly for identical-frame visual comparisons */
function resolveFreezeTime(): number | null {
  if (typeof window !== 'undefined') {
    const raw = new URLSearchParams(window.location.search).get('freezeTime');
    if (raw !== null && raw !== '') {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed >= 0) return parsed;
    }
  }
  return null;
}

/**
 * Fixed 40,000 structural particles across BOTH Desktop and Mobile for consistent
 * visual luxury & sculptural completeness (keeps ?treeDensity= diagnostic override).
 */
function resolveStructuralDensity(): number {
  if (typeof window !== 'undefined') {
    const raw = new URLSearchParams(window.location.search).get('treeDensity');
    if (raw) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed >= 4000 && parsed <= 60000) {
        return Math.round(parsed);
      }
    }
  }
  return 40000;
}

/**
 * Optional snow-settled stardust speck count (?depositMode=off or ?depositCount=0..6500).
 * Default 1,750: sparse, delicate pale-champagne & warm-white snow specks (zero sand pile!).
 */
function resolveDepositCount(): number {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const mode = params.get('depositMode')?.toLowerCase();
    if (mode === 'off' || mode === 'none' || mode === '0') return 0;
    const raw = params.get('depositCount');
    if (raw !== null && raw !== '') {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 6500) {
        return Math.round(parsed);
      }
    }
  }
  return 1750;
}

/**
 * Compute exact local-space snow surface Y at local tree coordinates (lx, lz),
 * accounting for parent group position, uniform scale, and -Math.PI/4 Y-rotation
 * against Apple SHARP's fitted metric `clearingPlane` (y = a*x + b*z + c).
 */
function sampleLocalSnowFloorY(
  lx: number,
  lz: number,
  calibration: OutdoorV2TreeCalibration
): number {
  const invSqrt2 = Math.SQRT1_2;
  const s = calibration.treeScale;
  const wx = calibration.treeCenter[0] + s * invSqrt2 * (lx - lz);
  const wz = calibration.treeCenter[2] + s * invSqrt2 * (lx + lz);
  const { a, b, c } = calibration.groundPlane;
  const wySnow = a * wx + b * wz + c;
  return (wySnow - calibration.treeCenter[1]) / s;
}

/**
 * Refined sculptural alpine spruce silhouette:
 * - Graceful, full mid-to-lower conifer shoulders
 * - Gently tucked, focused base root standing cleanly inside the gift ring (zero messy floor sprawl!)
 * - Slender tapered crown feeding smoothly into the 8-point celestial starburst
 */
function sampleSmoothSpruceRadius(hNorm: number): number {
  const h = THREE.MathUtils.clamp(hNorm, 0, 1);
  const bodyCurve = Math.pow(1 - h, 0.84);
  // Identical lush V6-B conifer silhouette for h >= 0.22; below h = 0.22 tapers smoothly & naturally
  // inward toward the snowy clearing instead of forming a flat vertical cylinder wall!
  const lowerFullness = 1.0 + 0.09 * Math.sin(THREE.MathUtils.clamp((h - 0.04) / 0.44, 0, 1) * Math.PI);
  const baseTuck = THREE.MathUtils.lerp(
    0.56,
    1.0,
    Math.pow(THREE.MathUtils.smoothstep(h, 0.0, 0.22), 0.78)
  );
  const crownTaper = 1.0 - 0.14 * Math.pow(THREE.MathUtils.smoothstep(h, 0.74, 1.0), 1.35);
  return TREE_RADIUS * 1.11 * bodyCurve * lowerFullness * baseTuck * crownTaper;
}

/** Subtle non-repeating organic 3D conifer bough relief (avoids stiff cone AND horizontal discs) */
function sampleOrganicConiferLobe(hNorm: number, theta: number): number {
  const waveA = Math.sin(theta * 5.0 + hNorm * 14.5) * 0.055;
  const waveB = Math.cos(theta * 8.0 - hNorm * 23.0) * 0.038;
  const waveC = Math.sin(theta * 3.0 + hNorm * 9.0 + 1.2) * 0.032;
  return 1.0 + (waveA + waveB + waveC) * (1.0 - hNorm * 0.35);
}

/**
 * Smooth asymptotic soft-knee taper for lower skirt particles (h < 0.22).
 * Replaces hard radius clamping so particles NEVER pile up along a vertical cylindrical boundary!
 */
function applySoftLowerSkirtTaper(pt: THREE.Vector3, hNorm: number, tightness: number) {
  if (hNorm >= 0.22) return;
  const curR = Math.hypot(pt.x, pt.z);
  if (curR < 0.001) return;
  const theta = Math.atan2(pt.z, pt.x);
  const lobe = sampleOrganicConiferLobe(hNorm, theta);
  const softLimit = sampleSmoothSpruceRadius(hNorm) * lobe * tightness;
  const kneeStart = softLimit * 0.76;
  if (curR > kneeStart) {
    const excess = curR - kneeStart;
    const headRoom = Math.max(0.18, softLimit * 0.36);
    const softR = kneeStart + headRoom * Math.tanh(excess / headRoom);
    const k = softR / curR;
    pt.x *= k;
    pt.z *= k;
  }
}

// ============================================================================
// Invisible Staggered Radial Drooping Spruce Skeleton (240 Boughs, Zero Solid Meshes!)
// ============================================================================

interface InvisibleFrondTwig {
  start: THREE.Vector3;
  end: THREE.Vector3;
  archY: number;
  pendantDrop: number;
  hNorm: number;
  length: number;
  radialT: number;
}

interface InvisibleRadialBough {
  hNorm: number;
  theta: number;
  length: number;
  startY: number;
  droop: number;
  tipLift: number;
  lateralCurve: number;
  twigs: InvisibleFrondTwig[];
}

interface InvisibleSpruceSkeleton {
  boughs: InvisibleRadialBough[];
  evalBoughPoint: (b: InvisibleRadialBough, t: number, out: THREE.Vector3) => THREE.Vector3;
}

function buildInvisibleSpruceSkeleton(calibration: OutdoorV2TreeCalibration): InvisibleSpruceSkeleton {
  const rnd = createSeededRandom(20261215);
  const boughs: InvisibleRadialBough[] = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  const evalBoughPoint = (b: InvisibleRadialBough, t: number, out: THREE.Vector3) => {
    const r = t * b.length;
    const yOff =
      Math.sin(t * Math.PI * 0.52) * 0.075 * b.length -
      b.droop * Math.pow(t, 1.46) +
      b.tipLift * Math.pow(t, 3.0);
    const angle = b.theta + b.lateralCurve * t * t;
    return out.set(Math.cos(angle) * r, b.startY + yOff, Math.sin(angle) * r);
  };

  const totalBoughs = 240;
  const tmpP = new THREE.Vector3();

  for (let i = 0; i < totalBoughs; i++) {
    const u = (i + 0.5) / totalBoughs;
    // Continuous phyllotaxis all the way up to 0.985 so the spire crown connects seamlessly to the starburst!
    const hBase = 0.04 + Math.pow(u, 0.87) * 0.945;
    const hNorm = THREE.MathUtils.clamp(hBase + (rnd() - 0.5) * 0.028, 0.035, 0.988);

    const theta = i * goldenAngle + (rnd() - 0.5) * 0.26;
    const baseR = sampleSmoothSpruceRadius(hNorm) * sampleOrganicConiferLobe(hNorm, theta);

    // Controlled natural cluster relief so the silhouette stays crisp, sculpted, and never straggly
    const clusterMod = 0.86 + 0.25 * Math.pow(rnd(), 0.9);
    const length = Math.max(0.24, baseR * clusterMod);
    const startY = TREE_BOTTOM_Y + hNorm * TREE_HEIGHT;

    const tipX = Math.cos(theta) * length;
    const tipZ = Math.sin(theta) * length;
    const snowFloorAtTip = sampleLocalSnowFloorY(tipX, tipZ, calibration) + 0.14;
    const maxSafeDroop = Math.max(0.06, (startY - snowFloorAtTip) * 0.86);
    const desiredDroop =
      THREE.MathUtils.lerp(0.38, -0.14, Math.pow(hNorm, 0.84)) * length * (0.84 + rnd() * 0.30);
    const droop = desiredDroop > 0 ? Math.min(desiredDroop, maxSafeDroop) : desiredDroop;
    const tipLift = THREE.MathUtils.lerp(0.11, 0.025, hNorm) * length;
    const lateralCurve = (rnd() - 0.5) * 0.20;

    const bough: InvisibleRadialBough = {
      hNorm,
      theta,
      length,
      startY,
      droop,
      tipLift,
      lateralCurve,
      twigs: [],
    };

    const pairCount = hNorm < 0.48 ? 6 : hNorm < 0.82 ? 5 : 3;
    for (let p = 0; p < pairCount; p++) {
      const bt = 0.14 + (p / Math.max(1, pairCount)) * 0.78 + (rnd() - 0.5) * 0.04;
      evalBoughPoint(bough, bt, tmpP);
      const twigSpan = length * (0.39 - bt * 0.20) * (0.80 + rnd() * 0.38);

      for (const side of [-1, 1]) {
        const fanAngle = theta + lateralCurve * bt + side * (0.40 + rnd() * 0.38);
        const endX = tmpP.x + Math.cos(fanAngle) * twigSpan;
        const endZ = tmpP.z + Math.sin(fanAngle) * twigSpan;
        const localSnowFloor = sampleLocalSnowFloorY(endX, endZ, calibration) + 0.12;
        const verticalDrape =
          (0.15 + rnd() * 0.22) * twigSpan * THREE.MathUtils.lerp(1.0, 0.24, hNorm);
        const endY = Math.max(localSnowFloor, tmpP.y - verticalDrape + (rnd() - 0.42) * 0.10);
        bough.twigs.push({
          start: tmpP.clone(),
          end: new THREE.Vector3(endX, endY, endZ),
          archY: (0.04 + rnd() * 0.075) * twigSpan,
          pendantDrop: (0.05 + rnd() * 0.085) * twigSpan * (1 - hNorm * 0.7),
          hNorm,
          length: twigSpan,
          radialT: bt,
        });
      }
    }

    boughs.push(bough);
  }

  return { boughs, evalBoughPoint };
}

// ============================================================================
// Refined Warm-Champagne 8-Point Celestial Starburst Topper
//   Jewel-like focal accent seamlessly anchored onto the dense stardust spire
// ============================================================================

function createCelestialStarburstTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const half = size / 2;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = (x - half + 0.5) / half;
        const dy = (y - half + 0.5) / half;
        const r = Math.hypot(dx, dy);

        const rayWindow = r >= 0.94 ? 0 : Math.pow(1 - Math.max(0, (r - 0.06) / 0.88), 2.8);
        const haloWindow = r >= 0.72 ? 0 : Math.pow(1 - r / 0.72, 3.2);

        // Restored V3 radiant celestial 8-point starburst brilliance (crisp pearl core -> champagne rays!)
        const core = Math.exp(-r * r * 124.0) * 1.42;
        const innerGlow = Math.exp(-r * r * 29.0) * 0.54 * haloWindow;
        const outerAura = Math.exp(-r * r * 10.8) * 0.14 * haloWindow;

        const ax = Math.abs(dx);
        const ay = Math.abs(dy);
        const hSpike = Math.exp(-ay * 98.0) * Math.exp(-ax * 2.4) * 1.0 * rayWindow;
        const vSpike = Math.exp(-ax * 98.0) * Math.exp(-ay * 2.3) * 1.0 * rayWindow;
        const d1 = Math.abs(dx + dy) * 0.7071;
        const d2 = Math.abs(dx - dy) * 0.7071;
        const diagA = Math.exp(-d1 * 106.0) * Math.exp(-d2 * 4.4) * 0.62 * rayWindow;
        const diagB = Math.exp(-d2 * 106.0) * Math.exp(-d1 * 4.4) * 0.62 * rayWindow;

        const intensity = Math.min(1, core + innerGlow + outerAura + hSpike + vSpike + diagA + diagB);
        const warmth = Math.min(1, Math.pow(r, 0.80) * 1.35);

        const idx = (y * size + x) * 4;
        // Crisp starlight pearl-white center -> delicate champagne gold rays (V3 sparkle!)
        data[idx] = Math.round(THREE.MathUtils.lerp(255, 246, warmth));
        data[idx + 1] = Math.round(THREE.MathUtils.lerp(252, 202, warmth));
        data[idx + 2] = Math.round(THREE.MathUtils.lerp(240, 122, warmth));
        data[idx + 3] = Math.round(intensity * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createStarCoreGeometry(): THREE.BufferGeometry {
  const geo = new THREE.OctahedronGeometry(0.23, 0);
  geo.scale(1.0, 1.36, 1.0);
  return geo;
}

// ============================================================================
// Procedural Luxury Gift Wrapping Textures (Fine Woven Satin / Foil Emboss)
// ============================================================================

function createGiftPaperTextures(): { bumpMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const size = 128;
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');

  if (bCtx && rCtx) {
    const bImg = bCtx.createImageData(size, size);
    const rImg = rCtx.createImageData(size, size);
    let seed = 882026;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        // Subtle woven linen paper fiber + delicate diagonal satin shimmer
        const weaveX = Math.sin(x * 0.7854) * 0.5 + 0.5;
        const weaveY = Math.sin(y * 0.7854) * 0.5 + 0.5;
        const diag = Math.sin((x + y) * 0.3927) * 0.5 + 0.5;
        const grain = (rnd() - 0.5) * 18;

        const bumpVal = Math.max(0, Math.min(255, Math.round(115 + weaveX * 18 + weaveY * 18 + diag * 12 + grain)));
        // Velvet-satin roughness range (~0.42..0.64) so edges catch crisp moonlight & warm tree bounce
        const roughVal = Math.max(95, Math.min(172, Math.round(134 + (0.5 - diag) * 26 + grain * 0.6)));

        const idx = (y * size + x) * 4;
        bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bumpVal;
        bImg.data[idx + 3] = 255;
        rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = roughVal;
        rImg.data[idx + 3] = 255;
      }
    }
    bCtx.putImageData(bImg, 0, 0);
    rCtx.putImageData(rImg, 0, 0);
  }

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2.5, 2.5);
  bumpMap.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(2.5, 2.5);
  roughnessMap.needsUpdate = true;

  return { bumpMap, roughnessMap };
}

// ============================================================================
// Dual-Layer Stardust Shaders:
//  1) Inner Sculpture Core Shader (NormalBlending, 28,000 dense warm-gold grains):
//     - High optical coverage drastically suppresses mountain/forest background bleed-through
//     - Luminous warm antique-gold -> champagne palette with alpha-driven 3D shading
//     - Identical linear->sRGB parity between Desktop EffectComposer and Mobile direct canvas!
//  2) Outer Magical Sparkle & Star-Glint Shader (AdditiveBlending, 12,000 ultra-fine grains):
//     - Light, crisp, lively diamond-gold twinkle draping over the sculpted core for magical airiness!
// ============================================================================

const STARDUST_INNER_CORE_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute vec3 aColor;
  attribute float aPhase;
  attribute float aSpeed;
  attribute float aBrightness;
  attribute float aBackDim;

  uniform float uTime;
  uniform float uPointScale;
  uniform float uTwinkleAmp;
  uniform float uAudioBoost;
  uniform float uBloom;
  uniform float uBloomLumBoost;
  uniform float uSwayAmp;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec3 pos = position;
    float radialDist = length(pos.xz);
    float sway = sin(uTime * 0.72 + aPhase + pos.y * 0.40) * uSwayAmp * (0.16 + radialDist * 0.11) * (1.0 - uBloom);
    pos.x += sway;
    pos.y += cos(uTime * 0.58 + aPhase) * uSwayAmp * 0.42 * (1.0 - uBloom);

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float wave = sin(uTime * aSpeed + aPhase);
    float twinkle = (1.0 - uTwinkleAmp) + uTwinkleAmp * (0.5 + 0.5 * wave);

    // Sculptural 3D lighting: front-facing ridges & bough rims gleam brighter champagne-gold;
    // recessed heart & back-facing depth stays deeper warm antique-gold while preserving high opacity!
    vec3 worldPos = (modelMatrix * vec4(pos, 1.0)).xyz;
    vec3 treeAxis = (modelMatrix * vec4(0.0, pos.y, 0.0, 1.0)).xyz;
    vec3 outward = normalize(worldPos - treeAxis + vec3(0.0001));
    vec3 toCam = normalize(cameraPosition - worldPos);
    float frontDot = dot(outward, toCam);
    float rimLift = 1.0 + 0.18 * (1.0 - abs(frontDot));
    float sideLight = mix(aBackDim, 1.0, smoothstep(-0.62, 0.58, frontDot)) * rimLift;

    // Color carries subtle warm 3D sculpting (never drops to dark mud!)
    float colTone = mix(0.76, 1.04, clamp(sideLight, 0.0, 1.0)) * (0.95 + 0.08 * twinkle);
    vColor = aColor * mix(colTone, uBloomLumBoost, uBloom);

    // Opacity remains rich & steady across the interior volume to block background bleed-through!
    float alphaWeight = aBrightness * mix(0.78, 1.04, smoothstep(-0.6, 0.6, frontDot)) * (1.0 + uAudioBoost * 0.10);
    vAlpha = clamp(alphaWeight * (0.86 + 0.14 * twinkle), 0.24, 0.96);

    float dist = max(1.4, -mvPos.z);
    float bloomSizeBoost = mix(1.0, 1.24, uBloom);
    float ptSize = aSize * (uPointScale / dist) * (0.95 + 0.09 * twinkle + uAudioBoost * 0.10) * bloomSizeBoost;
    gl_PointSize = clamp(ptSize, 1.6, 38.0);
  }
`;

const STARDUST_ROOT_DEPOSIT_FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;
  uniform float uDirectSrgb;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 p = (gl_PointCoord - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;

    // Delicate, airy snow-settled pale champagne & warm-white stardust specks (zero opaque sand pile!)
    float core = exp(-r * r * 7.4);
    float halo = exp(-r * r * 2.8) * 0.28;
    float mask = clamp(core + halo, 0.0, 1.0) * smoothstep(1.0, 0.34, r);
    float alpha = clamp(mask * vAlpha * uOpacity, 0.0, 0.56);
    if (alpha < 0.004) discard;

    // Restrained crystalline pale champagne-ivory ceiling (softer than main tree's 0.96, zero yellow-ochre mud!)
    vec3 col = min(vColor * (0.92 + 0.12 * core), vec3(0.86, 0.81, 0.70));
    if (uDirectSrgb > 0.5) {
      gl_FragColor = vec4(pow(max(col, vec3(0.0)), vec3(1.0 / 2.2)), alpha);
    } else {
      gl_FragColor = vec4(col, alpha);
      #include <colorspace_fragment>
    }
  }
`;

const STARDUST_VELVET_CORE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;
  uniform float uDirectSrgb;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 p = (gl_PointCoord - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;

    // Fine crystalline translucent inner stardust (replaces murky fog puffs -> crystal-clear volume!)
    float core = exp(-r * r * 4.4);
    float veil = exp(-r * r * 2.1) * 0.34;
    float mask = clamp(core + veil, 0.0, 1.0) * smoothstep(1.0, 0.28, r);
    float alpha = clamp(mask * vAlpha * uOpacity, 0.0, 0.56);
    if (alpha < 0.004) discard;

    // Clean luminous champagne-ivory ceiling (no blue-channel crushing -> zero muddy yellow sand!)
    vec3 col = min(vColor * (0.94 + 0.14 * core), vec3(0.95, 0.93, 0.88));
    if (uDirectSrgb > 0.5) {
      gl_FragColor = vec4(pow(max(col, vec3(0.0)), vec3(1.0 / 2.2)), alpha);
    } else {
      gl_FragColor = vec4(col, alpha);
      #include <colorspace_fragment>
    }
  }
`;

const STARDUST_STRUCTURAL_NORMAL_FRAGMENT_SHADER = /* glsl */ `
  uniform float uCoreSharpness;
  uniform float uGlowSoftness;
  uniform float uHaloWeight;
  uniform float uOpacity;
  uniform float uDirectSrgb;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 p = (gl_PointCoord - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;

    float core = exp(-r * r * uCoreSharpness);
    float halo = exp(-r * r * uGlowSoftness) * uHaloWeight;
    float edgeFade = smoothstep(1.0, 0.36, r);
    float mask = clamp(core + halo, 0.0, 1.0) * edgeFade;
    float alpha = clamp(mask * vAlpha * uOpacity, 0.0, 0.90);
    if (alpha < 0.004) discard;

    // Crystal-clear champagne & warm-white ceiling strictly below Bloom threshold (0.98) -> restores V3 sparkle!
    vec3 grainCol = min(vColor * (0.94 + 0.16 * core), vec3(0.96, 0.94, 0.90));
    if (uDirectSrgb > 0.5) {
      // Exact linear -> sRGB parity with Desktop NoToneMapping EffectComposer!
      gl_FragColor = vec4(pow(max(grainCol, vec3(0.0)), vec3(1.0 / 2.2)), alpha);
    } else {
      gl_FragColor = vec4(grainCol, alpha);
      #include <colorspace_fragment>
    }
  }
`;

const STARDUST_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute vec3 aColor;
  attribute float aPhase;
  attribute float aSpeed;
  attribute float aBrightness;
  attribute float aBackDim;

  uniform float uTime;
  uniform float uPointScale;
  uniform float uTwinkleAmp;
  uniform float uAudioBoost;
  uniform float uBloom;
  uniform float uBloomLumBoost;
  uniform float uSwayAmp;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec3 pos = position;
    float radialDist = length(pos.xz);
    float sway = sin(uTime * 0.88 + aPhase + pos.y * 0.48) * uSwayAmp * (0.2 + radialDist * 0.13) * (1.0 - uBloom);
    pos.x += sway;
    pos.y += cos(uTime * 0.70 + aPhase) * uSwayAmp * 0.50 * (1.0 - uBloom);

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float wave = sin(uTime * aSpeed + aPhase);
    float twinkle = (1.0 - uTwinkleAmp) + uTwinkleAmp * (0.5 + 0.5 * wave);

    vec3 worldPos = (modelMatrix * vec4(pos, 1.0)).xyz;
    vec3 treeAxis = (modelMatrix * vec4(0.0, pos.y, 0.0, 1.0)).xyz;
    vec3 outward = normalize(worldPos - treeAxis + vec3(0.0001));
    vec3 toCam = normalize(cameraPosition - worldPos);
    float frontDot = dot(outward, toCam);
    float rimGlow = 1.0 + 0.28 * (1.0 - abs(frontDot));
    float sideShade = mix(aBackDim, 1.0, smoothstep(-0.55, 0.55, frontDot)) * rimGlow;
    float finalShade = mix(sideShade, uBloomLumBoost, uBloom);

    float lum = aBrightness * twinkle * finalShade * (1.0 + uAudioBoost * 0.18);
    vColor = aColor * lum;
    vAlpha = clamp(0.60 + 0.40 * twinkle, 0.0, 1.0);

    float dist = max(1.4, -mvPos.z);
    float bloomSizeBoost = mix(1.0, 1.25, uBloom);
    float ptSize = aSize * (uPointScale / dist) * (0.90 + 0.16 * twinkle + uAudioBoost * 0.12) * bloomSizeBoost;
    gl_PointSize = clamp(ptSize, 1.15, 40.0);
  }
`;

const STARDUST_ADDITIVE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uCoreSharpness;
  uniform float uGlowSoftness;
  uniform float uHaloWeight;
  uniform float uSparkRayWeight;
  uniform float uOpacity;
  uniform float uDirectSrgb;
  uniform float uSrgbGain;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 p = (gl_PointCoord - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;

    float core = exp(-r * r * uCoreSharpness);
    float halo = exp(-r * r * uGlowSoftness) * uHaloWeight;

    float rays = 0.0;
    if (uSparkRayWeight > 0.01) {
      float ax = abs(p.x);
      float ay = abs(p.y);
      float hRay = exp(-ay * 18.0) * exp(-ax * 2.9);
      float vRay = exp(-ax * 18.0) * exp(-ay * 2.9);
      rays = (hRay + vRay) * uSparkRayWeight;
    }

    float edgeFade = smoothstep(1.0, 0.42, r);
    float mask = clamp(core + halo + rays, 0.0, 1.0) * edgeFade;
    float alpha = mask * vAlpha * uOpacity;
    if (alpha < 0.004) discard;

    if (uDirectSrgb > 0.5) {
      vec3 c = vColor * uSrgbGain * vec3(1.06, 0.96, 0.80);
      float lum = max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.0001);
      float mappedLum = lum / (1.0 + lum * 0.42);
      vec3 mapped = c * (mappedLum / lum);
      gl_FragColor = vec4(pow(max(mapped, vec3(0.0)), vec3(0.62)), alpha * 0.82);
    } else {
      gl_FragColor = vec4(vColor, alpha);
      #include <colorspace_fragment>
    }
  }
`;

const WARM_DEPTH_VEIL_FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;
  uniform float uBloom;
  uniform float uDirectSrgb;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 p = (gl_PointCoord - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;

    float cloud = exp(-r * r * 3.0) * smoothstep(1.0, 0.22, r);
    float quietVis = 1.0 - smoothstep(0.04, 0.48, uBloom);
    float alpha = cloud * vAlpha * uOpacity * quietVis;
    if (alpha < 0.003) discard;

    if (uDirectSrgb > 0.5) {
      gl_FragColor = vec4(pow(max(vColor, vec3(0.0)), vec3(1.0 / 2.2)), alpha);
    } else {
      gl_FragColor = vec4(vColor, alpha);
      #include <colorspace_fragment>
    }
  }
`;

// ============================================================================
// Component 1: Dual-Layer 40k Stardust-Sculpted Spruce & Harmonized Starburst
// ============================================================================

interface StardustTreeBuffers {
  count: number;
  positions: Float32Array;
  treePos: Float32Array;
  orbitRadius: Float32Array;
  orbitAngle0: Float32Array;
  orbitSpeed: Float32Array;
  orbitBandY: Float32Array;
  orbitTiltSin: Float32Array;
  orbitTiltCos: Float32Array;
  swirlSign: Float32Array;
  sizes: Float32Array;
  colors: Float32Array;
  phases: Float32Array;
  speeds: Float32Array;
  brightness: Float32Array;
  backDim: Float32Array;
}

function allocateBuffers(count: number): StardustTreeBuffers {
  return {
    count,
    positions: new Float32Array(count * 3),
    treePos: new Float32Array(count * 3),
    orbitRadius: new Float32Array(count),
    orbitAngle0: new Float32Array(count),
    orbitSpeed: new Float32Array(count),
    orbitBandY: new Float32Array(count),
    orbitTiltSin: new Float32Array(count),
    orbitTiltCos: new Float32Array(count),
    swirlSign: new Float32Array(count),
    sizes: new Float32Array(count),
    colors: new Float32Array(count * 3),
    phases: new Float32Array(count),
    speeds: new Float32Array(count),
    brightness: new Float32Array(count),
    backDim: new Float32Array(count),
  };
}

function assignOrbitParams(
  buf: StardustTreeBuffers,
  i: number,
  hNorm: number,
  theta: number,
  rnd: () => number
) {
  const orbitTilts = [0.24, -0.19, 0.12];
  const layer = i % 10 < 3 ? 0 : i % 10 < 7 ? 1 : 2;
  const armOffset = ((i % 3) / 3) * Math.PI * 2;
  const oR = (layer === 0 ? 5.2 : layer === 1 ? 8.2 : 11.8) + rnd() * (layer === 0 ? 2.8 : 4.2);
  buf.orbitRadius[i] = oR;
  buf.orbitAngle0[i] = armOffset + oR * 0.34 + theta * 0.15 + (rnd() - 0.5) * 0.6;
  buf.orbitSpeed[i] = layer === 0 ? 0.22 : layer === 1 ? 0.14 : 0.085;
  buf.orbitBandY[i] = (hNorm - 0.5) * (layer === 0 ? 4.2 : 3.4) + (rnd() - 0.5) * 0.85;
  const tilt = orbitTilts[layer];
  buf.orbitTiltSin[i] = Math.sin(tilt);
  buf.orbitTiltCos[i] = Math.cos(tilt);
  buf.swirlSign[i] = layer === 1 ? -1 : 1;
}

interface StardustSculptedBodyProps {
  skeleton: InvisibleSpruceSkeleton;
  calibration: OutdoorV2TreeCalibration;
  structuralCount: number;
  depositCount: number;
  profile: StardustV6Profile;
  freezeTime: number | null;
  bloomProgressRef: MutableRefObject<number>;
  audioMetricsRef: MutableRefObject<AudioMetrics>;
  color1: string;
  color2: string;
  starColor: string;
  twinkleIntensity: number;
  useBloomComposer: boolean;
}

function StardustSculptedBody({
  skeleton,
  calibration,
  structuralCount,
  depositCount,
  profile,
  freezeTime,
  bloomProgressRef,
  audioMetricsRef,
  color1,
  color2,
  starColor,
  twinkleIntensity,
  useBloomComposer,
}: StardustSculptedBodyProps) {
  const { gl, camera, size: viewportSize } = useThree();
  const depthVeilRef = useRef<THREE.Points | null>(null);
  const coreMistRef = useRef<THREE.Points | null>(null);
  const rootDepositRef = useRef<THREE.Points | null>(null);
  const velvetCoreRef = useRef<THREE.Points | null>(null);
  const innerBoughsRef = useRef<THREE.Points | null>(null);
  const outerSparkleRef = useRef<THREE.Points | null>(null);
  const highlightRef = useRef<THREE.Points | null>(null);
  const driftRef = useRef<THREE.Points | null>(null);
  const starCoreRef = useRef<THREE.Mesh | null>(null);
  const starFlareRef = useRef<THREE.Sprite | null>(null);
  const starLightRef = useRef<THREE.PointLight | null>(null);

  const starCoreGeo = useMemo(() => createStarCoreGeometry(), []);
  const starFlareTex = useMemo(() => createCelestialStarburstTexture(), []);

  useEffect(() => {
    return () => {
      starCoreGeo.dispose();
      starFlareTex.dispose();
    };
  }, [starCoreGeo, starFlareTex]);

  // Exact 40,000 structural partition:
  //  - 10,000 (25%) Smooth Velvety Inner Volume Core (silky non-grainy depth veiling background mountains/forest)
  //  - 18,000 (45%) Razor-Fine Sculpted Conifer Boughs (crisp layered drooping spruce contours)
  //  - 12,000 (30%) Ultra-Fine Airy Outer Sparkle Veil (delicate magical twinkling frost & stardust)
  const velvetCoreCount = Math.round(structuralCount * 0.25);
  const innerBoughCount = Math.round(structuralCount * 0.45);
  const outerSparkleCount = Math.max(1000, structuralCount - velvetCoreCount - innerBoughCount);

  // Shared weighted branch/twig samplers with rhythmic bough-clump density contrast (avoids uniform sprinkle!)
  const samplers = useMemo(() => {
    const { boughs } = skeleton;
    const allTwigs: InvisibleFrondTwig[] = [];
    const twigClumpFactor: number[] = [];

    const boughWeights: number[] = [];
    let totalBoughW = 0;
    for (let bi = 0; bi < boughs.length; bi++) {
      const b = boughs[bi];
      // Organic non-repeating spruce tuft density rhythm: creates dense gleaming bough pockets + airy gaps!
      const clumpWave =
        0.5 +
        0.5 *
          (Math.sin(bi * 1.93 + b.theta * 2.0) * 0.58 +
            Math.cos(b.hNorm * 29.0 + b.theta * 3.0) * 0.42);
      const clumpMul =
        profile.boughClumpContrast <= 0.01
          ? 1.0
          : THREE.MathUtils.lerp(
              Math.max(0.32, 1.0 - 0.52 * profile.boughClumpContrast),
              1.0 + 0.62 * profile.boughClumpContrast,
              Math.pow(clumpWave, 1.35)
            );
      // Focused mid-lower crown fullness + gentle base continuity (keeps V6-B lightness, zero cylindrical band!)
      const lowerMidPeak = Math.sin(THREE.MathUtils.clamp((b.hNorm - 0.04) / 0.72, 0, 1) * Math.PI);
      const midLowerFill = 1.0 + profile.midLowerFillBoost * Math.pow(lowerMidPeak, 0.85);
      const lowerGroundBoost = 1.0 + 0.14 * (1.0 - THREE.MathUtils.smoothstep(b.hNorm, 0.03, 0.22));
      const spireBoost = 1.0 + 0.45 * THREE.MathUtils.smoothstep(b.hNorm, 0.80, 0.98);
      const w = Math.pow(b.length, 0.92) * midLowerFill * lowerGroundBoost * spireBoost * clumpMul;
      totalBoughW += w;
      boughWeights.push(totalBoughW);

      for (const tw of b.twigs) {
        allTwigs.push(tw);
        twigClumpFactor.push(clumpMul);
      }
    }

    const twigWeights: number[] = [];
    let totalTwigW = 0;
    for (let ti = 0; ti < allTwigs.length; ti++) {
      const tw = allTwigs[ti];
      const lowerMidPeak = Math.sin(THREE.MathUtils.clamp((tw.hNorm - 0.04) / 0.72, 0, 1) * Math.PI);
      const midLowerFill = 1.0 + (profile.midLowerFillBoost + 0.04) * Math.pow(lowerMidPeak, 0.85);
      const lowerGroundBoost = 1.0 + 0.12 * (1.0 - THREE.MathUtils.smoothstep(tw.hNorm, 0.03, 0.22));
      const w = Math.pow(Math.max(0.22, tw.length), 0.88) * midLowerFill * lowerGroundBoost * twigClumpFactor[ti];
      totalTwigW += w;
      twigWeights.push(totalTwigW);
    }

    const pickBough = (rnd: () => number) => {
      const target = rnd() * totalBoughW;
      let lo = 0;
      let hi = boughs.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (boughWeights[mid] < target) lo = mid + 1;
        else hi = mid;
      }
      return boughs[lo];
    };

    const pickTwig = (rnd: () => number) => {
      const target = rnd() * totalTwigW;
      let lo = 0;
      let hi = allTwigs.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (twigWeights[mid] < target) lo = mid + 1;
        else hi = mid;
      }
      return allTwigs[lo];
    };

    return { pickBough, pickTwig };
  }, [skeleton, profile.boughClumpContrast, profile.midLowerFillBoost]);

  // --------------------------------------------------------------------------
  // Layer 0: Sky-Zone Warm Bronze Optical Core Veil (hNorm > 0.24 ONLY!)
  //   Softly absorbs moonlit snow-peak & dark pine see-through behind mid-upper crown
  //   while NEVER touching the bright snow clearing at the tree base!
  // --------------------------------------------------------------------------
  const depthVeilData = useMemo(() => {
    const count = 240;
    const rnd = createSeededRandom(7052036);
    const buf = allocateBuffers(count);

    const cDeepAmber = new THREE.Color('#6a4d28');
    const cWarmGold = new THREE.Color('#9a753c');
    const tmp = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const hNorm = 0.24 + Math.pow(rnd(), 0.92) * 0.68;
      const theta = rnd() * Math.PI * 2;
      const envR = sampleSmoothSpruceRadius(hNorm) * sampleOrganicConiferLobe(hNorm, theta);
      const r = envR * Math.pow(rnd(), 0.65) * 0.62;
      const tx = Math.cos(theta) * r;
      const ty = TREE_BOTTOM_Y + hNorm * TREE_HEIGHT + (rnd() - 0.5) * 0.24;
      const tz = Math.sin(theta) * r;

      buf.treePos[i * 3] = tx;
      buf.treePos[i * 3 + 1] = ty;
      buf.treePos[i * 3 + 2] = tz;
      buf.positions[i * 3] = tx;
      buf.positions[i * 3 + 1] = ty;
      buf.positions[i * 3 + 2] = tz;

      assignOrbitParams(buf, i, hNorm, theta, rnd);

      buf.sizes[i] = (0.58 + rnd() * 0.42) * THREE.MathUtils.lerp(0.95, 0.36, hNorm);
      tmp.copy(cDeepAmber).lerp(cWarmGold, 0.25 + rnd() * 0.55);
      buf.colors[i * 3] = tmp.r;
      buf.colors[i * 3 + 1] = tmp.g;
      buf.colors[i * 3 + 2] = tmp.b;

      buf.phases[i] = rnd() * Math.PI * 2;
      buf.speeds[i] = 0.35 + rnd() * 0.5;
      buf.brightness[i] = THREE.MathUtils.smoothstep(hNorm, 0.24, 0.42);
      buf.backDim[i] = 0.88;
    }

    return buf;
  }, []);

  // --------------------------------------------------------------------------
  // Layer A: Focused Inner Golden Energy Heart & Root Core (~300 low-glow clouds)
  //   Concentrates warm golden energy at the lower core & central spine for grounded weight
  // --------------------------------------------------------------------------
  const coreMistData = useMemo(() => {
    const count = 300;
    const rnd = createSeededRandom(7102036);
    const buf = allocateBuffers(count);

    const cAmberHeart = new THREE.Color('#e8a33e');
    const cChampagne = new THREE.Color('#fce2a2');
    const tmp = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const isRootEnergy = i < count * 0.28;
      const isAxis = !isRootEnergy && i < count * 0.56;
      const theta = rnd() * Math.PI * 2;
      let hNorm = 0.3;
      let tx = 0;
      let ty = 0;
      let tz = 0;

      if (isRootEnergy) {
        // Concentrated lower energy core giving the tree base unmistakable presence & gravity
        hNorm = 0.02 + Math.pow(rnd(), 1.25) * 0.22;
        const envR = sampleSmoothSpruceRadius(hNorm);
        const r = envR * Math.pow(rnd(), 0.72) * 0.46;
        tx = Math.cos(theta) * r;
        ty = TREE_BOTTOM_Y + 0.14 + hNorm * TREE_HEIGHT;
        tz = Math.sin(theta) * r;
      } else if (isAxis) {
        hNorm = 0.06 + Math.pow(rnd(), 0.92) * 0.88;
        const axisR = (0.16 + 0.38 * Math.pow(1 - hNorm, 1.35)) * Math.sqrt(rnd());
        tx = Math.cos(theta) * axisR;
        ty = TREE_BOTTOM_Y + 0.14 + hNorm * TREE_HEIGHT;
        tz = Math.sin(theta) * axisR;
      } else {
        hNorm = 0.12 + Math.pow(rnd(), 0.92) * 0.76;
        const envR = sampleSmoothSpruceRadius(hNorm);
        const r = envR * (0.12 + Math.pow(rnd(), 0.78) * 0.48);
        tx = Math.cos(theta) * r;
        ty = TREE_BOTTOM_Y + hNorm * TREE_HEIGHT + (rnd() - 0.5) * 0.28;
        tz = Math.sin(theta) * r;
      }

      const localSnowFloor = sampleLocalSnowFloorY(tx, tz, calibration) + 0.14;
      if (ty < localSnowFloor) ty = localSnowFloor + rnd() * 0.16;

      buf.treePos[i * 3] = tx;
      buf.treePos[i * 3 + 1] = ty;
      buf.treePos[i * 3 + 2] = tz;
      buf.positions[i * 3] = tx;
      buf.positions[i * 3 + 1] = ty;
      buf.positions[i * 3 + 2] = tz;

      assignOrbitParams(buf, i, hNorm, theta, rnd);

      buf.sizes[i] = (isRootEnergy ? 0.50 + rnd() * 0.38 : 0.44 + rnd() * 0.34) * THREE.MathUtils.lerp(1.0, 0.40, hNorm);
      tmp.copy(cAmberHeart).lerp(cChampagne, isRootEnergy ? 0.25 + rnd() * 0.35 : 0.42 + rnd() * 0.48);
      buf.colors[i * 3] = tmp.r;
      buf.colors[i * 3 + 1] = tmp.g;
      buf.colors[i * 3 + 2] = tmp.b;

      buf.phases[i] = rnd() * Math.PI * 2;
      buf.speeds[i] = 0.50 + rnd() * 0.75;
      // Restrained ethereal inner glow — zero heavy yellow base fog on Mobile or Desktop!
      const roleMul = isRootEnergy ? 0.62 : 0.78;
      buf.brightness[i] = (0.068 + rnd() * 0.036) * roleMul * THREE.MathUtils.lerp(0.86, 0.62, hNorm);
      buf.backDim[i] = 0.72;
    }

    return buf;
  }, [calibration]);

  // --------------------------------------------------------------------------
  // Layer A2 (DELICATE SNOW-RESTING STARDUST SPECKS — 1,750 sparse pale-champagne grains, 0 when off):
  //   Subtractive, airy ground connection: NO solid sand pile, NO dome mound, NO golden mist!
  //   Merely delicate, irregular, low-luminance pale champagne & warm-white starlight flecks
  //   gently resting on snow contours & 4 broken snow-surface drift trails.
  // --------------------------------------------------------------------------
  const rootDepositData = useMemo(() => {
    const count = depositCount;
    const buf = allocateBuffers(count);
    if (count === 0) return buf;

    const rnd = createSeededRandom(7142064);

    // Restored V6-B pale champagne-gold & warm-white snow-frost tone (ZERO yellow-ochre sand!)
    const cPaleChampagne = new THREE.Color('#e6d19e');
    const cSoftChampagne = new THREE.Color('#f4e4bc');
    const cWarmIvory = new THREE.Color('#fcf4e2');
    const tmp = new THREE.Color();

    // 4 broken, asymmetric drift trail angles (>60% open moonlit snow between trails — never a disc!)
    const driftAngles = [-2.52, -0.78, 0.64, 2.12];

    for (let i = 0; i < count; i++) {
      const isDriftTrail = i >= Math.floor(count * 0.52);
      let lx = 0;
      let lz = 0;
      let liftAboveSnow = 0.015;
      let hNorm = 0.012;
      let radialNorm = 0.4;

      if (!isDriftTrail) {
        // 52%: Sparse, irregular snow-resting stardust specks gently scattered under the root hollow
        //      Organic angular gaps let moonlit snow breathe everywhere — never a solid sand mound!
        let theta = rnd() * Math.PI * 2;
        const pocketWave = 0.5 + 0.5 * (Math.sin(theta * 3.0 + 0.5) * 0.55 + Math.cos(theta * 5.0 - 1.1) * 0.45);
        if (rnd() > 0.32 + 0.68 * pocketWave) {
          theta += (rnd() > 0.5 ? 1 : -1) * (0.55 + rnd() * 0.65);
        }
        const lobe = 1.0 + 0.24 * Math.sin(theta * 3.0 + 0.6) + 0.16 * Math.cos(theta * 5.0 - 0.9);
        const rFrac = Math.pow(rnd(), 0.68);
        const r = (0.18 + rFrac * 2.55) * lobe;
        lx = Math.cos(theta) * r;
        lz = Math.sin(theta) * r;
        // Hugs right onto the snow surface (0.5cm..6cm local — NO solid dome pile!)
        const heightCap = THREE.MathUtils.lerp(0.14, 0.035, rFrac);
        liftAboveSnow = 0.005 + Math.pow(rnd(), 1.85) * heightCap;
        radialNorm = rFrac;
        hNorm = THREE.MathUtils.clamp(liftAboveSnow / TREE_HEIGHT, 0.004, 0.03);
      } else {
        // 48%: 4 Delicate, Irregular, Broken Snow-Hugging Stardust Drift Trails ("星尘轻落雪面")
        const sIdx = Math.floor(rnd() * driftAngles.length);
        const baseAng = driftAngles[sIdx];
        const u = Math.pow(rnd(), 0.85);
        const lengthScale = sIdx === 0 ? 1.02 : sIdx === 1 ? 0.86 : sIdx === 2 ? 1.06 : 0.80;
        const sweep = (sIdx % 2 === 0 ? 1 : -1) * (0.45 * u + 0.20 * Math.sin(u * Math.PI * 1.4));
        const streamWidth = THREE.MathUtils.lerp(0.24, 0.10, u);
        const curveAng = baseAng + sweep + (rnd() - 0.5) * streamWidth;
        const r = 1.05 + u * 2.85 * lengthScale + (rnd() - 0.5) * 0.30;
        lx = Math.cos(curveAng) * r;
        lz = Math.sin(curveAng) * r;
        const heightCap = THREE.MathUtils.lerp(0.085, 0.024, u);
        liftAboveSnow = 0.004 + Math.pow(rnd(), 2.0) * heightCap;
        radialNorm = THREE.MathUtils.clamp(u, 0, 1);
        hNorm = THREE.MathUtils.clamp(liftAboveSnow / TREE_HEIGHT, 0.003, 0.02);
      }

      const snowY = sampleLocalSnowFloorY(lx, lz, calibration);
      const ty = snowY + liftAboveSnow;

      buf.treePos[i * 3] = lx;
      buf.treePos[i * 3 + 1] = ty;
      buf.treePos[i * 3 + 2] = lz;
      buf.positions[i * 3] = lx;
      buf.positions[i * 3 + 1] = ty;
      buf.positions[i * 3 + 2] = lz;

      const theta = Math.atan2(lz, lx);
      assignOrbitParams(buf, i, hNorm, theta, rnd);

      // Ultra-delicate pinpoint snow-resting stardust specks (0.026..0.052)
      buf.sizes[i] = 0.026 + Math.pow(rnd(), 1.9) * 0.026;

      // Translucent pale champagne & warm-ivory crystal palette (harmonizes cleanly with V6-B!)
      tmp.copy(cPaleChampagne).lerp(cSoftChampagne, 0.30 + rnd() * 0.45);
      if (rnd() > 0.52) tmp.lerp(cWarmIvory, 0.35 + rnd() * 0.45);
      buf.colors[i * 3] = tmp.r;
      buf.colors[i * 3 + 1] = tmp.g;
      buf.colors[i * 3 + 2] = tmp.b;

      buf.phases[i] = rnd() * Math.PI * 2;
      buf.speeds[i] = 0.75 + rnd() * 1.15;
      const edgeFeather = isDriftTrail
        ? Math.sin(THREE.MathUtils.clamp(radialNorm, 0.05, 0.95) * Math.PI) * 0.85 + 0.15
        : 1.0 - THREE.MathUtils.smoothstep(radialNorm, 0.45, 1.0);
      // Restrained low brightness so specks look delicate & grounded (never bright dust heap!)
      buf.brightness[i] = (0.38 + rnd() * 0.28) * (0.28 + 0.72 * edgeFeather);
      buf.backDim[i] = 0.78;
    }

    return buf;
  }, [calibration, depositCount]);

  // --------------------------------------------------------------------------
  // Layer B1A (VELVETY VOLUME CORE — 10,000 ultra-soft stardust-silk motes, 25% of 40k):
  //   Butter-smooth translucent warm-bronze/antique-gold volume inside the spruce cone.
  //   - Eliminates background mountain/forest see-through WITHOUT chunky yellow confetti!
  //   - Creates rich dark-to-light 3D shadow contrast so outer boughs & flowing silk ribbons shine!
  //   - Smoothly shifts to concentrated warm honey-gold energy at the snow base (zero mud!)
  // --------------------------------------------------------------------------
  const velvetCoreData = useMemo(() => {
    const count = velvetCoreCount;
    const rnd = createSeededRandom(7182042);
    const buf = allocateBuffers(count);

    // Crystal-clear luminous champagne & warm-ivory inner dust (restored V6-B crystal clarity, zero yellow sand!)
    const cInnerChampagne = new THREE.Color('#ecc670'); // warm luminous champagne depth
    const cChampagne = new THREE.Color('#fce29c');      // signature champagne stardust
    const cWarmIvory = new THREE.Color('#fff2cf');      // crisp warm-white inner shimmer
    const cBaseChampagne = new THREE.Color('#f7df9d');  // clean pale champagne transitioning gently into snow!
    const tmp = new THREE.Color();
    const pt = new THREE.Vector3();

    const { evalBoughPoint } = skeleton;

    for (let i = 0; i < count; i++) {
      const rChoice = rnd();
      let hNorm = 0.5;
      let theta = rnd() * Math.PI * 2;
      let radialFill = 0.5;
      let isBaseEnergy = false;

      if (rChoice < profile.groundedRootRatio) {
        // Crisp crystalline champagne-gold trunk root & snow-anchoring flare (eliminates floating gap without yellow fog!)
        const isSnowKiss = profile.useClusteredInnerCore && rnd() < 0.48;
        hNorm = isSnowKiss
          ? 0.004 + Math.pow(rnd(), 1.65) * 0.095
          : 0.02 + Math.pow(rnd(), 1.25) * 0.22;
        const envR = sampleSmoothSpruceRadius(hNorm);
        radialFill = isSnowKiss ? Math.pow(rnd(), 0.92) * 0.44 : Math.pow(rnd(), 0.72) * 0.50;
        const r = envR * radialFill;
        const yBase = isSnowKiss
          ? sampleLocalSnowFloorY(Math.cos(theta) * r, Math.sin(theta) * r, calibration) +
            profile.snowRootFloorOffset +
            Math.pow(rnd(), 1.45) * 0.42
          : TREE_BOTTOM_Y + hNorm * TREE_HEIGHT;
        pt.set(Math.cos(theta) * r, yBase, Math.sin(theta) * r);
        isBaseEnergy = true;
      } else if (profile.useClusteredInnerCore) {
        // V6 Clustered Inner Bough-Pocket Volume: anchors inner micro-dust inside organic drooping bough clumps!
        const b = samplers.pickBough(rnd);
        const u = 0.14 + Math.pow(rnd(), 0.82) * 0.74;
        evalBoughPoint(b, u, pt);
        // Tighter clumping around each weighted bough -> rich mid-lower fullness + genuine sparse/dense rhythm!
        const spread = (0.12 + 0.22 * (1 - u * 0.36)) * (0.58 + 0.42 * (1 - b.hNorm * 0.48)) * profile.twigSpreadScale;
        const a1 = rnd() * Math.PI * 2;
        const a2 = rnd() * Math.PI * 2;
        pt.x += Math.cos(a1) * spread * Math.sin(a2);
        pt.y += (rnd() - 0.58) * spread * 1.12;
        pt.z += Math.sin(a1) * spread * Math.sin(a2);
        hNorm = b.hNorm;
        theta = Math.atan2(pt.z, pt.x);
        radialFill = u;
      } else {
        // V5 Smooth organic volumetric conifer core
        const uH = rnd();
        hNorm = 0.04 + (1.0 - Math.pow(1.0 - uH, 0.72)) * 0.92;
        const envR = sampleSmoothSpruceRadius(hNorm) * sampleOrganicConiferLobe(hNorm, theta);
        radialFill = 0.06 + Math.pow(rnd(), 0.65) * 0.76;
        const r = envR * radialFill;
        const yDrape = -radialFill * radialFill * 0.26 * (1 - hNorm * 0.6) + (rnd() - 0.5) * 0.22;
        pt.set(Math.cos(theta) * r, TREE_BOTTOM_Y + hNorm * TREE_HEIGHT + yDrape, Math.sin(theta) * r);
      }

      // Smooth organic soft-knee taper below h = 0.22 (NEVER clamps onto a vertical cylinder wall!)
      applySoftLowerSkirtTaper(pt, hNorm, profile.lowerSkirtTightness);

      const localSnowFloor = sampleLocalSnowFloorY(pt.x, pt.z, calibration) + (isBaseEnergy ? profile.snowRootFloorOffset : 0.025);
      if (pt.y < localSnowFloor) pt.y = localSnowFloor + rnd() * (isBaseEnergy ? 0.06 : 0.12);

      buf.treePos[i * 3] = pt.x;
      buf.treePos[i * 3 + 1] = pt.y;
      buf.treePos[i * 3 + 2] = pt.z;
      buf.positions[i * 3] = pt.x;
      buf.positions[i * 3 + 1] = pt.y;
      buf.positions[i * 3 + 2] = pt.z;

      assignOrbitParams(buf, i, hNorm, theta, rnd);

      // Fine crystalline inner stardust grains (root anchor uses crisp fine grains -> zero yellow fog!)
      const hSizeTaper = THREE.MathUtils.lerp(1.04, 0.72, Math.pow(hNorm, 0.88));
      buf.sizes[i] = isBaseEnergy && profile.useClusteredInnerCore
        ? (0.044 + Math.pow(rnd(), 1.85) * 0.040)
        : (profile.velvetSizeMin + Math.pow(rnd(), 1.65) * profile.velvetSizeRange) * hSizeTaper;

      // Restored V6-B crystal-clear pale champagne-gold to warm-ivory gradient (zero yellow sand!)
      const snowBlend = 1.0 - THREE.MathUtils.smoothstep(hNorm, 0.04, 0.24);
      if (isBaseEnergy) {
        tmp.copy(cBaseChampagne).lerp(cWarmIvory, 0.24 + radialFill * 0.42 + rnd() * 0.18);
      } else {
        tmp.copy(cInnerChampagne).lerp(cChampagne, radialFill * 0.85 + rnd() * 0.25);
        if (radialFill > 0.56) tmp.lerp(cWarmIvory, (radialFill - 0.56) * 0.78);
        if (snowBlend > 0.01) tmp.lerp(cBaseChampagne, snowBlend * 0.58);
        if (hNorm > 0.74) tmp.lerp(cWarmIvory, THREE.MathUtils.smoothstep(hNorm, 0.74, 0.96) * 0.45);
      }
      buf.colors[i * 3] = tmp.r;
      buf.colors[i * 3 + 1] = tmp.g;
      buf.colors[i * 3 + 2] = tmp.b;

      buf.phases[i] = rnd() * Math.PI * 2;
      buf.speeds[i] = 0.65 + rnd() * 1.15;
      const innerWeight = THREE.MathUtils.lerp(0.92, 0.58, THREE.MathUtils.smoothstep(radialFill, 0.44, 0.86));
      // Soft radial feather near snow edge so lower body converges organically onto snow with zero hard edge
      const lowerEdgeSoft =
        hNorm < 0.14
          ? THREE.MathUtils.lerp(1.0, 0.55, THREE.MathUtils.smoothstep(radialFill, 0.52, 0.98) * (1.0 - hNorm / 0.14))
          : 1.0;
      const baseContinuity = isBaseEnergy
        ? profile.useClusteredInnerCore ? 0.74 : 0.62
        : THREE.MathUtils.lerp(0.84, 1.0, THREE.MathUtils.smoothstep(hNorm, 0.03, 0.22));
      buf.brightness[i] = 0.76 * innerWeight * baseContinuity * lowerEdgeSoft * (0.86 + rnd() * 0.24);
      buf.backDim[i] = 0.60;
    }

    return buf;
  }, [skeleton, calibration, velvetCoreCount, samplers, profile]);

  // --------------------------------------------------------------------------
  // Layer B1B (SCULPTED CONIFER BOUGHS — 18,000 razor-fine warm champagne grains, 45% of 40k):
  //   Crisp, fine, delicate micro-stardust tracing our 240 drooping radial boughs & ~2,400 twigs!
  //   - Sits directly over the darker velvety core -> sculpted conifer layers pop in 3D relief!
  //   - Zero chunky yellow sand dots; refined champagne-ivory outer tips & warm honey undersides!
  // --------------------------------------------------------------------------
  const innerBoughData = useMemo(() => {
    const count = innerBoughCount;
    const rnd = createSeededRandom(7202042);
    const buf = allocateBuffers(count);

    const cWarmChampagne = new THREE.Color('#f0ce7c'); // warm luminous champagne inner bough
    const cSnowChampagne = new THREE.Color('#f6dc96'); // clean pale champagne transitioning gently into snow
    const cChampagne = new THREE.Color('#fde7ad');     // crisp bright champagne conifer crest
    const cWarmIvory = new THREE.Color('#fff6e0');     // crystalline warm-white needle tips
    const cMoonFrost = new THREE.Color('#eef5ff');     // delicate winter frost accent on farthest tips
    const tmp = new THREE.Color();
    const pt = new THREE.Vector3();

    const { evalBoughPoint } = skeleton;

    for (let i = 0; i < count; i++) {
      const rChoice = rnd();
      let hNorm = 0.5;
      let theta = 0;
      let radialNorm = 0.5;
      let isSpireCrown = false;
      let isBaseEnergy = false;

      if (rChoice < 0.09) {
        // 9%: Snow-touching crystalline root anchor & delicate pinnacle neck connecting smoothly to the starburst
        if (rnd() < 0.56) {
          const isSnowTouch = profile.useClusteredInnerCore && rnd() < 0.48;
          hNorm = isSnowTouch ? 0.005 + Math.pow(rnd(), 1.6) * 0.085 : 0.02 + Math.pow(rnd(), 1.15) * 0.19;
          theta = rnd() * Math.PI * 2;
          const rRoot = sampleSmoothSpruceRadius(hNorm) * Math.pow(rnd(), isSnowTouch ? 0.90 : 0.76) * (isSnowTouch ? 0.44 : 0.50);
          const lx = Math.cos(theta) * rRoot;
          const lz = Math.sin(theta) * rRoot;
          const yRoot = isSnowTouch
            ? sampleLocalSnowFloorY(lx, lz, calibration) + profile.snowRootFloorOffset + Math.pow(rnd(), 1.4) * 0.36
            : TREE_BOTTOM_Y + hNorm * TREE_HEIGHT;
          pt.set(lx, yRoot, lz);
          radialNorm = 0.35;
          isBaseEnergy = true;
        } else {
          hNorm = 0.84 + Math.pow(rnd(), 0.85) * 0.16;
          theta = rnd() * Math.PI * 2;
          const rSpire = sampleSmoothSpruceRadius(hNorm) * Math.pow(rnd(), 0.58) * 0.94;
          pt.set(Math.cos(theta) * rSpire, TREE_BOTTOM_Y + hNorm * TREE_HEIGHT, Math.sin(theta) * rSpire);
          radialNorm = Math.min(1, rSpire / Math.max(0.10, sampleSmoothSpruceRadius(hNorm)));
          isSpireCrown = true;
        }
      } else if (rChoice < 0.44) {
        // 35%: Primary Sculpted Drooping Radial Boughs (tighter plume definition!)
        const b = samplers.pickBough(rnd);
        const u = Math.pow(rnd(), 0.74);
        evalBoughPoint(b, u, pt);
        const spread = (0.056 + 0.115 * (1 - u * 0.46)) * (0.48 + 0.52 * (1 - b.hNorm * 0.50)) * profile.twigSpreadScale;
        const a1 = rnd() * Math.PI * 2;
        const a2 = rnd() * Math.PI * 2;
        pt.x += Math.cos(a1) * spread * Math.sin(a2);
        pt.y += (rnd() - 0.52) * spread * 1.05;
        pt.z += Math.sin(a1) * spread * Math.sin(a2);
        hNorm = b.hNorm;
        theta = b.theta;
        radialNorm = u;
      } else {
        // 56%: Interlocking Lateral & Pendant Sub-Fronds (sculpted layered spruce plumes!)
        const tw = samplers.pickTwig(rnd);
        const u = Math.pow(rnd(), 0.72);
        pt.lerpVectors(tw.start, tw.end, u);
        pt.y += Math.sin(u * Math.PI) * tw.archY - u * u * tw.pendantDrop;
        const spread = (0.048 + 0.095 * (1 - u * 0.42)) * (0.50 + 0.50 * (1 - tw.hNorm * 0.48)) * profile.twigSpreadScale;
        pt.x += (rnd() - 0.5) * 1.8 * spread;
        pt.y += (rnd() - 0.52) * 1.55 * spread;
        pt.z += (rnd() - 0.5) * 1.8 * spread;
        hNorm = tw.hNorm;
        theta = Math.atan2(pt.z, pt.x);
        const envR = Math.max(0.22, sampleSmoothSpruceRadius(hNorm));
        radialNorm = THREE.MathUtils.clamp(Math.hypot(pt.x, pt.z) / envR, 0, 1);
      }

      // Smooth organic soft-knee taper below h = 0.22 (NEVER clamps onto a vertical cylinder wall!)
      applySoftLowerSkirtTaper(pt, hNorm, profile.lowerSkirtTightness);

      const localSnowFloor = sampleLocalSnowFloorY(pt.x, pt.z, calibration) + (isBaseEnergy ? profile.snowRootFloorOffset : 0.022);
      if (pt.y < localSnowFloor) pt.y = localSnowFloor + rnd() * (isBaseEnergy ? 0.06 : 0.12);

      buf.treePos[i * 3] = pt.x;
      buf.treePos[i * 3 + 1] = pt.y;
      buf.treePos[i * 3 + 2] = pt.z;
      buf.positions[i * 3] = pt.x;
      buf.positions[i * 3 + 1] = pt.y;
      buf.positions[i * 3 + 2] = pt.z;

      assignOrbitParams(buf, i, hNorm, theta, rnd);

      // RAZOR-FINE sculptural stardust grains (0.042..0.086) — zero chunky confetti dots!
      const hSizeTaper = THREE.MathUtils.lerp(1.02, 0.78, Math.pow(hNorm, 0.90));
      buf.sizes[i] = isSpireCrown
        ? 0.038 + Math.pow(rnd(), 1.9) * 0.036
        : (0.044 + Math.pow(rnd(), 2.0) * 0.044) * hSizeTaper;

      // Restored V6-B crystal-clear pale champagne-gold -> warm-white & pearl-frost conifer palette!
      const colRoll = rnd();
      const lowerSnowZone = 1.0 - THREE.MathUtils.smoothstep(hNorm, 0.02, 0.24);
      if (isBaseEnergy || lowerSnowZone > 0.18) {
        tmp.copy(cSnowChampagne).lerp(cChampagne, 0.28 + radialNorm * 0.42 + rnd() * 0.20);
        if (radialNorm > 0.62) tmp.lerp(cWarmIvory, (radialNorm - 0.62) * 1.15);
      } else if (isSpireCrown) {
        tmp.copy(cChampagne).lerp(cWarmIvory, 0.48 + rnd() * 0.40);
      } else if (radialNorm > 0.78 && colRoll < 0.14) {
        tmp.copy(cMoonFrost).lerp(cWarmIvory, 0.52);
      } else if (radialNorm > 0.66) {
        tmp.copy(cChampagne).lerp(cWarmIvory, 0.34 + (radialNorm - 0.66) * 1.45 + rnd() * 0.24);
      } else if (radialNorm > 0.38) {
        tmp.copy(cWarmChampagne).lerp(cChampagne, (radialNorm - 0.38) * 2.1 + rnd() * 0.26);
      } else {
        tmp.copy(cWarmChampagne).lerp(cChampagne, radialNorm * 0.8 + rnd() * 0.24);
      }
      buf.colors[i * 3] = tmp.r;
      buf.colors[i * 3 + 1] = tmp.g;
      buf.colors[i * 3 + 2] = tmp.b;

      buf.phases[i] = rnd() * Math.PI * 2;
      buf.speeds[i] = 0.82 + rnd() * 1.55;

      // Seamless natural transition into snow: gently feathers outermost bottom tips without abrupt drop-off
      const tipRim = THREE.MathUtils.smoothstep(radialNorm, 0.16, 0.92);
      const lowerEdgeSoft =
        hNorm < 0.14
          ? THREE.MathUtils.lerp(1.0, 0.52, THREE.MathUtils.smoothstep(radialNorm, 0.56, 0.98) * (1.0 - hNorm / 0.14))
          : 1.0;
      const baseContinuity = isBaseEnergy ? 0.80 : THREE.MathUtils.lerp(0.88, 1.0, THREE.MathUtils.smoothstep(hNorm, 0.03, 0.22));
      const spireRefine = THREE.MathUtils.lerp(1.0, 0.90, THREE.MathUtils.smoothstep(hNorm, 0.82, 0.99));
      buf.brightness[i] = THREE.MathUtils.lerp(0.36, 0.94, tipRim) * (0.85 + rnd() * 0.26) * baseContinuity * lowerEdgeSoft * spireRefine;
      buf.backDim[i] = THREE.MathUtils.lerp(0.56, 0.38, THREE.MathUtils.smoothstep(hNorm, 0.08, 0.34));
    }

    return buf;
  }, [skeleton, calibration, innerBoughCount, samplers, profile, color1, color2]);

  // --------------------------------------------------------------------------
  // Layer B2 (OUTER SPARKLE — 12,000 particles, 30% of 40k):
  //   Lighter, finer, livelier twinkling stardust veil draping over the outer sculpted shell
  //   for ethereal magical shimmer and breathing atmospheric edges (zero heavy blobs!)
  // --------------------------------------------------------------------------
  const outerSparkleData = useMemo(() => {
    const count = outerSparkleCount;
    const rnd = createSeededRandom(7252041);
    const buf = allocateBuffers(count);

    const cPearl = new THREE.Color('#fffdf8');
    const cChampagne = new THREE.Color('#ffecbc');
    const cWarmGold = new THREE.Color('#ffda88');
    const cMoonFrost = new THREE.Color('#e8f3ff');
    const tmp = new THREE.Color();
    const pt = new THREE.Vector3();

    const { evalBoughPoint } = skeleton;

    for (let i = 0; i < count; i++) {
      const rChoice = rnd();
      let hNorm = 0.5;
      let theta = 0;

      if (rChoice < 0.40) {
        // 40%: Outer sculpted primary bough tips & upper crests
        const b = samplers.pickBough(rnd);
        const u = 0.58 + Math.pow(rnd(), 0.72) * 0.46;
        evalBoughPoint(b, Math.min(1.04, u), pt);
        const spread = (0.045 + 0.095 * (1 - b.hNorm * 0.45));
        pt.x += (rnd() - 0.5) * 2.0 * spread;
        pt.y += (rnd() - 0.48) * 1.8 * spread;
        pt.z += (rnd() - 0.5) * 2.0 * spread;
        hNorm = b.hNorm;
        theta = b.theta;
      } else if (rChoice < 0.90) {
        // 50%: Outer pendant sub-frond sparkle veil
        const tw = samplers.pickTwig(rnd);
        const u = 0.48 + Math.pow(rnd(), 0.72) * 0.54;
        pt.lerpVectors(tw.start, tw.end, Math.min(1.05, u));
        pt.y += Math.sin(Math.min(1, u) * Math.PI) * tw.archY - u * u * tw.pendantDrop;
        const spread = (0.042 + 0.088 * (1 - tw.hNorm * 0.45));
        pt.x += (rnd() - 0.5) * 2.0 * spread;
        pt.y += (rnd() - 0.48) * 1.8 * spread;
        pt.z += (rnd() - 0.5) * 2.0 * spread;
        hNorm = tw.hNorm;
        theta = Math.atan2(pt.z, pt.x);
      } else {
        // 10%: Delicate tight airy stardust breath just off the silhouette edge (never widely scattered!)
        hNorm = 0.08 + Math.pow(rnd(), 0.88) * 0.89;
        theta = rnd() * Math.PI * 2;
        const envR = sampleSmoothSpruceRadius(hNorm) * sampleOrganicConiferLobe(hNorm, theta);
        const r = envR * (0.94 + rnd() * 0.14);
        pt.set(Math.cos(theta) * r, TREE_BOTTOM_Y + hNorm * TREE_HEIGHT + (rnd() - 0.5) * 0.20, Math.sin(theta) * r);
      }

      // Smooth organic soft-knee taper below h = 0.22 (eliminates cylindrical wall & wide hovering saucer!)
      applySoftLowerSkirtTaper(pt, hNorm, Math.min(0.94, profile.lowerSkirtTightness + 0.02));

      const localSnowFloor = sampleLocalSnowFloorY(pt.x, pt.z, calibration) + (profile.useClusteredInnerCore ? 0.045 : 0.10);
      if (pt.y < localSnowFloor) pt.y = localSnowFloor + rnd() * 0.12;

      buf.treePos[i * 3] = pt.x;
      buf.treePos[i * 3 + 1] = pt.y;
      buf.treePos[i * 3 + 2] = pt.z;
      buf.positions[i * 3] = pt.x;
      buf.positions[i * 3 + 1] = pt.y;
      buf.positions[i * 3 + 2] = pt.z;

      assignOrbitParams(buf, i, hNorm, theta, rnd);

      // Ultra-fine, delicate sparkling micro-dust (significantly finer & lighter than the sculpted boughs!)
      buf.sizes[i] = (0.030 + Math.pow(rnd(), 2.1) * 0.036) * THREE.MathUtils.lerp(1.02, 0.80, hNorm);

      const cRoll = rnd();
      if (cRoll < 0.08) tmp.copy(cMoonFrost).lerp(cPearl, 0.52);
      else if (cRoll < 0.54) tmp.copy(cPearl).lerp(cChampagne, 0.25 + rnd() * 0.48);
      else if (cRoll < 0.86) tmp.copy(cChampagne);
      else tmp.copy(cWarmGold);
      buf.colors[i * 3] = tmp.r;
      buf.colors[i * 3 + 1] = tmp.g;
      buf.colors[i * 3 + 2] = tmp.b;

      buf.phases[i] = rnd() * Math.PI * 2;
      buf.speeds[i] = 1.35 + rnd() * 2.35;
      // Gently calm additive flare right over bright snow while preserving V6-B crystal brilliance!
      const verticalCurve =
        THREE.MathUtils.lerp(0.64, 1.12, THREE.MathUtils.smoothstep(hNorm, 0.03, 0.32)) *
        THREE.MathUtils.lerp(1.0, 0.90, THREE.MathUtils.smoothstep(hNorm, 0.82, 0.99));
      buf.brightness[i] = (0.48 + Math.pow(rnd(), 1.45) * 0.58) * verticalCurve;
      buf.backDim[i] = 0.28;
    }

    return buf;
  }, [skeleton, calibration, outerSparkleCount, samplers, profile]);

  // --------------------------------------------------------------------------
  // Layer C: Curated Exquisite 4-Point Diamond Star-Glints
  // --------------------------------------------------------------------------
  const highlightData = useMemo(() => {
    const count = profile.highlightCount;
    const rnd = createSeededRandom(7302041);
    const buf = allocateBuffers(count);

    const cDiamond = new THREE.Color('#fffdf8');
    const cChampagne = new THREE.Color('#ffebb5');
    const cAmber = new THREE.Color('#ffd078');
    const tmp = new THREE.Color();
    const pt = new THREE.Vector3();

    const { boughs, evalBoughPoint } = skeleton;
    for (let i = 0; i < count; i++) {
      // Sample via clump-weighted boughs on V6 so jewel glints sit on dense gleaming spruce tufts!
      const b = profile.useClusteredInnerCore
        ? samplers.pickBough(rnd)
        : boughs[Math.min(boughs.length - 1, Math.floor(Math.pow(rnd(), 0.86) * boughs.length))];
      const hNorm = b.hNorm;

      if (rnd() < 0.52 && b.twigs.length > 0) {
        const tw = b.twigs[Math.floor(rnd() * b.twigs.length)];
        const tu = 0.74 + rnd() * 0.26;
        pt.lerpVectors(tw.start, tw.end, tu);
        pt.y += Math.sin(tu * Math.PI) * tw.archY - tu * tu * tw.pendantDrop;
      } else {
        const u = Math.min(1.01, 0.66 + Math.pow(rnd(), 0.75) * 0.35);
        evalBoughPoint(b, u, pt);
        pt.x += (rnd() - 0.5) * 0.10;
        pt.y += (rnd() - 0.5) * 0.10;
        pt.z += (rnd() - 0.5) * 0.10;
      }

      const localSnowFloor = sampleLocalSnowFloorY(pt.x, pt.z, calibration) + 0.14;
      if (pt.y < localSnowFloor) pt.y = localSnowFloor + rnd() * 0.12;

      buf.treePos[i * 3] = pt.x;
      buf.treePos[i * 3 + 1] = pt.y;
      buf.treePos[i * 3 + 2] = pt.z;
      buf.positions[i * 3] = pt.x;
      buf.positions[i * 3 + 1] = pt.y;
      buf.positions[i * 3 + 2] = pt.z;

      const theta = Math.atan2(pt.z, pt.x);
      assignOrbitParams(buf, i, hNorm, theta, rnd);

      buf.sizes[i] = (0.105 + Math.pow(rnd(), 1.9) * 0.120) * THREE.MathUtils.lerp(1.04, 0.76, hNorm);

      const pick = rnd();
      if (pick < 0.48) tmp.copy(cDiamond);
      else if (pick < 0.84) tmp.copy(cChampagne);
      else tmp.copy(cAmber);

      buf.colors[i * 3] = tmp.r;
      buf.colors[i * 3 + 1] = tmp.g;
      buf.colors[i * 3 + 2] = tmp.b;

      buf.phases[i] = rnd() * Math.PI * 2;
      buf.speeds[i] = 1.55 + rnd() * 2.2;
      const apexYield = THREE.MathUtils.lerp(1.0, 0.82, THREE.MathUtils.smoothstep(hNorm, 0.78, 0.96));
      const baseCalm = THREE.MathUtils.lerp(0.84, 1.0, THREE.MathUtils.smoothstep(hNorm, 0.06, 0.26));
      buf.brightness[i] = (1.16 + rnd() * 0.58) * apexYield * baseCalm;
      buf.backDim[i] = 0.40;
    }

    return buf;
  }, [skeleton, calibration, samplers, profile]);

  // --------------------------------------------------------------------------
  // Layer D: Tightly Contained Ambient Stardust Whisper (No Wide Bottom Scatter!)
  // --------------------------------------------------------------------------
  const driftData = useMemo(() => {
    const count = 84;
    const rnd = createSeededRandom(7402041);
    const positions = new Float32Array(count * 3);
    const baseR = new Float32Array(count);
    const baseAngle = new Float32Array(count);
    const baseH = new Float32Array(count);
    const riseSpeed = new Float32Array(count);
    const driftSpeed = new Float32Array(count);
    const sizes = new Float32Array(count);
    const colors = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const speeds = new Float32Array(count);
    const brightness = new Float32Array(count);
    const backDim = new Float32Array(count);

    const cGold = new THREE.Color('#f2d08e');
    const cIvory = new THREE.Color('#fff5e0');
    const tmp = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const hNorm = 0.14 + rnd() * 0.80;
      const theta = rnd() * Math.PI * 2;
      const envR = sampleSmoothSpruceRadius(hNorm);
      // Stays intimately close to the sculpted silhouette for dreamy airiness without muddying the base!
      const r = envR * (1.02 + rnd() * 0.16) + 0.12;

      baseR[i] = r;
      baseAngle[i] = theta;
      baseH[i] = hNorm;
      riseSpeed[i] = 0.012 + rnd() * 0.018;
      driftSpeed[i] = (rnd() > 0.5 ? 1 : -1) * (0.032 + rnd() * 0.06);

      positions[i * 3] = Math.cos(theta) * r;
      positions[i * 3 + 1] = TREE_BOTTOM_Y + 0.18 + hNorm * TREE_HEIGHT;
      positions[i * 3 + 2] = Math.sin(theta) * r;

      sizes[i] = 0.068 + rnd() * 0.078;
      tmp.copy(cGold).lerp(cIvory, rnd() * 0.6);
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;

      phases[i] = rnd() * Math.PI * 2;
      speeds[i] = 1.0 + rnd() * 1.7;
      brightness[i] = 0.30 + rnd() * 0.24;
      backDim[i] = 0.68;
    }

    return {
      count,
      positions,
      baseR,
      baseAngle,
      baseH,
      riseSpeed,
      driftSpeed,
      sizes,
      colors,
      phases,
      speeds,
      brightness,
      backDim,
    };
  }, []);

  // Materials
  const depthVeilMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPointScale: { value: 420 },
          uTwinkleAmp: { value: 0.04 },
          uAudioBoost: { value: 0 },
          uBloom: { value: 0 },
          uBloomLumBoost: { value: 0.0 },
          uSwayAmp: { value: 0.010 },
          uOpacity: { value: 0.045 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
        },
        vertexShader: STARDUST_VERTEX_SHADER,
        fragmentShader: WARM_DEPTH_VEIL_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.NormalBlending,
      }),
    [useBloomComposer]
  );

  const coreMistMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPointScale: { value: 420 },
          uTwinkleAmp: { value: 0.10 },
          uAudioBoost: { value: 0 },
          uBloom: { value: 0 },
          uBloomLumBoost: { value: 0.28 },
          uSwayAmp: { value: 0.014 },
          uCoreSharpness: { value: 2.8 },
          uGlowSoftness: { value: 1.55 },
          uHaloWeight: { value: 0.42 },
          uSparkRayWeight: { value: 0.0 },
          uOpacity: { value: 0.085 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
          uSrgbGain: { value: 0.58 },
        },
        vertexShader: STARDUST_VERTEX_SHADER,
        fragmentShader: STARDUST_ADDITIVE_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
      }),
    [useBloomComposer]
  );

  // Delicate Snow-Resting Stardust Specks Material (pale champagne-ivory, restrained opacity, zero sand pile!)
  const rootDepositMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPointScale: { value: 420 },
          uTwinkleAmp: { value: 0.14 },
          uAudioBoost: { value: 0 },
          uBloom: { value: 0 },
          uBloomLumBoost: { value: 1.15 },
          uSwayAmp: { value: 0.005 },
          uOpacity: { value: 0.46 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
        },
        vertexShader: STARDUST_INNER_CORE_VERTEX_SHADER,
        fragmentShader: STARDUST_ROOT_DEPOSIT_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.NormalBlending,
      }),
    [useBloomComposer]
  );

  // Sub-Layer 1A: Translucent Crystalline Inner Volume Dust (10,000 fine grains -> full volume, zero murky haze!)
  const velvetCoreMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPointScale: { value: 420 },
          uTwinkleAmp: { value: 0.14 },
          uAudioBoost: { value: 0 },
          uBloom: { value: 0 },
          uBloomLumBoost: { value: 1.28 },
          uSwayAmp: { value: 0.020 },
          uOpacity: { value: profile.velvetOpacity },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
        },
        vertexShader: STARDUST_INNER_CORE_VERTEX_SHADER,
        fragmentShader: STARDUST_VELVET_CORE_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.NormalBlending,
      }),
    [useBloomComposer, profile.velvetOpacity]
  );

  // Sub-Layer 1B: Razor-Fine Sculpted Conifer Boughs (18,000 crisp champagne & warm-white grains!)
  const innerBoughsMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPointScale: { value: 420 },
          uTwinkleAmp: { value: Math.min(0.24, twinkleIntensity * 0.72) },
          uAudioBoost: { value: 0 },
          uBloom: { value: 0 },
          uBloomLumBoost: { value: 1.32 },
          uSwayAmp: { value: 0.026 },
          uCoreSharpness: { value: 6.4 },
          uGlowSoftness: { value: 2.5 },
          uHaloWeight: { value: 0.40 },
          uOpacity: { value: profile.boughOpacity },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
        },
        vertexShader: STARDUST_INNER_CORE_VERTEX_SHADER,
        fragmentShader: STARDUST_STRUCTURAL_NORMAL_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.NormalBlending,
      }),
    [twinkleIntensity, useBloomComposer, profile.boughOpacity]
  );

  // Outer Sparkle (12k): ultra-fine, crystalline, lively twinkling diamond-gold & frost mist!
  const outerSparkleMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPointScale: { value: 420 },
          uTwinkleAmp: { value: Math.min(0.48, twinkleIntensity * 1.50) },
          uAudioBoost: { value: 0 },
          uBloom: { value: 0 },
          uBloomLumBoost: { value: 1.38 },
          uSwayAmp: { value: 0.044 },
          uCoreSharpness: { value: 10.6 },
          uGlowSoftness: { value: 3.3 },
          uHaloWeight: { value: 0.34 },
          uSparkRayWeight: { value: 0.0 },
          uOpacity: { value: profile.outerSparkleOpacity },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
          uSrgbGain: { value: 1.0 },
        },
        vertexShader: STARDUST_VERTEX_SHADER,
        fragmentShader: STARDUST_ADDITIVE_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
      }),
    [twinkleIntensity, useBloomComposer, profile.outerSparkleOpacity]
  );

  const highlightMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPointScale: { value: 420 },
          uTwinkleAmp: { value: Math.min(0.50, twinkleIntensity * 1.60) },
          uAudioBoost: { value: 0 },
          uBloom: { value: 0 },
          uBloomLumBoost: { value: 1.38 },
          uSwayAmp: { value: 0.038 },
          uCoreSharpness: { value: 24.0 },
          uGlowSoftness: { value: 3.8 },
          uHaloWeight: { value: 0.30 },
          uSparkRayWeight: { value: 1.02 },
          uOpacity: { value: 0.95 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
          uSrgbGain: { value: 1.02 },
        },
        vertexShader: STARDUST_VERTEX_SHADER,
        fragmentShader: STARDUST_ADDITIVE_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
      }),
    [twinkleIntensity, useBloomComposer]
  );

  const driftMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPointScale: { value: 420 },
          uTwinkleAmp: { value: 0.36 },
          uAudioBoost: { value: 0 },
          uBloom: { value: 0 },
          uBloomLumBoost: { value: 1.2 },
          uSwayAmp: { value: 0.02 },
          uCoreSharpness: { value: 7.2 },
          uGlowSoftness: { value: 2.5 },
          uHaloWeight: { value: 0.34 },
          uSparkRayWeight: { value: 0.0 },
          uOpacity: { value: 0.44 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
          uSrgbGain: { value: 0.76 },
        },
        vertexShader: STARDUST_VERTEX_SHADER,
        fragmentShader: STARDUST_ADDITIVE_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
      }),
    [useBloomComposer]
  );

  useEffect(() => {
    return () => {
      depthVeilMat.dispose();
      coreMistMat.dispose();
      rootDepositMat.dispose();
      velvetCoreMat.dispose();
      innerBoughsMat.dispose();
      outerSparkleMat.dispose();
      highlightMat.dispose();
      driftMat.dispose();
    };
  }, [depthVeilMat, coreMistMat, rootDepositMat, velvetCoreMat, innerBoughsMat, outerSparkleMat, highlightMat, driftMat]);

  const updateOrbitalLayer = (
    pts: THREE.Points | null,
    buf: StardustTreeBuffers,
    ease: number,
    transitArc: number,
    time: number
  ) => {
    if (!pts) return;
    const attr = pts.geometry.attributes.position as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    if (ease <= 0.0005) {
      if (pts.userData.wasBloomed) {
        arr.set(buf.treePos);
        attr.needsUpdate = true;
        pts.userData.wasBloomed = false;
      }
      return;
    }

    pts.userData.wasBloomed = true;
    const {
      count,
      treePos,
      orbitRadius,
      orbitAngle0,
      orbitSpeed,
      orbitBandY,
      orbitTiltSin,
      orbitTiltCos,
      swirlSign,
      phases,
    } = buf;
    for (let i = 0; i < count; i++) {
      const idx = i * 3;
      const tx = treePos[idx];
      const ty = treePos[idx + 1];
      const tz = treePos[idx + 2];

      const ang = orbitAngle0[i] + time * orbitSpeed[i] * swirlSign[i];
      const r = orbitRadius[i];
      const rawX = Math.cos(ang) * r;
      const rawZ = Math.sin(ang) * r;
      const rawY = orbitBandY[i] + Math.sin(time * 0.65 + phases[i]) * 0.25;

      const ox = rawX;
      const oy = rawY * orbitTiltCos[i] - rawZ * orbitTiltSin[i];
      const oz = rawY * orbitTiltSin[i] + rawZ * orbitTiltCos[i];

      const bx = tx + (ox - tx) * ease;
      const by = ty + (oy - ty) * ease;
      const bz = tz + (oz - tz) * ease;

      const swirl = transitArc * 0.92 * swirlSign[i];
      const cs = Math.cos(swirl);
      const sn = Math.sin(swirl);
      arr[idx] = bx * cs - bz * sn;
      arr[idx + 1] = by;
      arr[idx + 2] = bx * sn + bz * cs;
    }
    attr.needsUpdate = true;
  };

  useFrame((state, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const time = freezeTime !== null ? freezeTime : state.clock.getElapsedTime();
    const audioLevel = audioMetricsRef.current.level;
    const bass = audioMetricsRef.current.bassEnergy;
    const p = bloomProgressRef.current;
    const ease = p * p * (3 - 2 * p);
    const transitArc = Math.sin(ease * Math.PI);

    const pr = gl.getPixelRatio();
    const fovRad =
      camera instanceof THREE.PerspectiveCamera
        ? THREE.MathUtils.degToRad(camera.fov)
        : THREE.MathUtils.degToRad(45);
    const focalPixels = (viewportSize.height * pr) / (2 * Math.tan(fovRad * 0.5));
    const isPortraitViewport = viewportSize.width / Math.max(1, viewportSize.height) < 0.85;
    // Matched pixel footprint across Desktop & Mobile so 40k particles feel equally lush on both!
    const pointScale = focalPixels * (isPortraitViewport ? 0.47 : 0.40);

    depthVeilMat.uniforms.uTime.value = time;
    depthVeilMat.uniforms.uPointScale.value = pointScale;
    depthVeilMat.uniforms.uBloom.value = ease;
    depthVeilMat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;
    if (depthVeilRef.current) depthVeilRef.current.visible = ease < 0.52;

    for (const mat of [coreMistMat, rootDepositMat, velvetCoreMat, innerBoughsMat, outerSparkleMat, highlightMat, driftMat]) {
      mat.uniforms.uTime.value = time;
      mat.uniforms.uPointScale.value = pointScale;
      mat.uniforms.uAudioBoost.value = audioLevel + bass * 0.45;
      mat.uniforms.uBloom.value = ease;
      mat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;
    }

    updateOrbitalLayer(coreMistRef.current, coreMistData, ease, transitArc, time);
    updateOrbitalLayer(rootDepositRef.current, rootDepositData, ease, transitArc, time);
    updateOrbitalLayer(velvetCoreRef.current, velvetCoreData, ease, transitArc, time);
    updateOrbitalLayer(innerBoughsRef.current, innerBoughData, ease, transitArc, time);
    updateOrbitalLayer(outerSparkleRef.current, outerSparkleData, ease, transitArc, time);
    updateOrbitalLayer(highlightRef.current, highlightData, ease, transitArc, time);

    if (driftRef.current) {
      const attr = driftRef.current.geometry.attributes.position as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      const { count, baseR, baseAngle, baseH, riseSpeed, driftSpeed, phases } = driftData;
      const expand = 1.0 + ease * 1.45;
      for (let i = 0; i < count; i++) {
        const idx = i * 3;
        const h = 0.12 + ((baseH[i] - 0.12 + time * riseSpeed[i]) % 0.82);
        const ang = baseAngle[i] + time * driftSpeed[i];
        const r = baseR[i] * THREE.MathUtils.lerp(1.0, 0.58, h * 0.65) * expand;
        arr[idx] = Math.cos(ang) * r;
        arr[idx + 1] = TREE_BOTTOM_Y + 0.18 + h * TREE_HEIGHT + Math.sin(time * 0.9 + phases[i]) * 0.10;
        arr[idx + 2] = Math.sin(ang) * r;
      }
      attr.needsUpdate = true;
    }

    // Restored V3 radiant 8-Point Celestial Starburst seated seamlessly on V4's tapered spire
    const targetStarY = THREE.MathUtils.lerp(TREE_TOP_Y + 0.28, 0.35, ease);
    if (starCoreRef.current) {
      if (freezeTime !== null) {
        starCoreRef.current.rotation.y = freezeTime * 0.65;
        starCoreRef.current.position.y = targetStarY;
      } else {
        starCoreRef.current.rotation.y += delta * 0.65;
        starCoreRef.current.position.y += (targetStarY - starCoreRef.current.position.y) * Math.min(1, delta * 4.5);
      }
      const s = (0.94 + Math.sin(time * 2.2) * 0.06 + bass * 0.16) * (1 - ease * 0.1);
      starCoreRef.current.scale.setScalar(s);
    }
    if (starFlareRef.current) {
      starFlareRef.current.position.y = starCoreRef.current ? starCoreRef.current.position.y : targetStarY;
      const flareScale = (5.35 + 0.30 * Math.sin(time * 2.1) + bass * 0.50) * (1 - ease * 0.16);
      starFlareRef.current.scale.setScalar(flareScale);
    }
    if (starLightRef.current) {
      starLightRef.current.position.y = (starCoreRef.current ? starCoreRef.current.position.y : targetStarY) + 0.15;
      starLightRef.current.intensity = 9.8 + Math.sin(time * 2.3) * 1.5 + bass * 5.5;
    }
  });

  return (
    <group name="StardustSculptedSpruce">
      <pointLight
        ref={starLightRef}
        position={[0, TREE_TOP_Y + 0.44, 0]}
        distance={22}
        decay={2}
        color={starColor}
        intensity={9.8}
      />

      {/* Restored V3 Radiant Pearl-Champagne Star Core */}
      <mesh ref={starCoreRef} position={[0, TREE_TOP_Y + 0.28, 0]} geometry={starCoreGeo} renderOrder={4}>
        <meshStandardMaterial
          color="#fffdf6"
          emissive={starColor}
          emissiveIntensity={useBloomComposer ? 2.35 : 1.68}
          metalness={0.35}
          roughness={0.12}
          toneMapped={false}
        />
      </mesh>

      {/* Restored V3 Radiant 8-Point Celestial Starburst Flare */}
      <sprite ref={starFlareRef} position={[0, TREE_TOP_Y + 0.28, 0]} scale={5.35} renderOrder={7}>
        <spriteMaterial
          map={starFlareTex}
          color="#fff9ea"
          transparent
          opacity={0.95}
          depthWrite={false}
          depthTest
          blending={THREE.AdditiveBlending}
        />
      </sprite>

      {/* Layer 0: Sky-Zone Warm Bronze Optical Core Veil (suppresses mountain/pine bleed-through) */}
      <points ref={depthVeilRef} material={depthVeilMat} renderOrder={4} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[depthVeilData.positions, 3]} />
          <bufferAttribute attach="attributes-aSize" args={[depthVeilData.sizes, 1]} />
          <bufferAttribute attach="attributes-aColor" args={[depthVeilData.colors, 3]} />
          <bufferAttribute attach="attributes-aPhase" args={[depthVeilData.phases, 1]} />
          <bufferAttribute attach="attributes-aSpeed" args={[depthVeilData.speeds, 1]} />
          <bufferAttribute attach="attributes-aBrightness" args={[depthVeilData.brightness, 1]} />
          <bufferAttribute attach="attributes-aBackDim" args={[depthVeilData.backDim, 1]} />
        </bufferGeometry>
      </points>

      {/* Layer A: Focused Inner Golden Energy Heart & Base Core Shimmer */}
      <points ref={coreMistRef} material={coreMistMat} renderOrder={4} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[coreMistData.positions, 3]} />
          <bufferAttribute attach="attributes-aSize" args={[coreMistData.sizes, 1]} />
          <bufferAttribute attach="attributes-aColor" args={[coreMistData.colors, 3]} />
          <bufferAttribute attach="attributes-aPhase" args={[coreMistData.phases, 1]} />
          <bufferAttribute attach="attributes-aSpeed" args={[coreMistData.speeds, 1]} />
          <bufferAttribute attach="attributes-aBrightness" args={[coreMistData.brightness, 1]} />
          <bufferAttribute attach="attributes-aBackDim" args={[coreMistData.backDim, 1]} />
        </bufferGeometry>
      </points>

      {/* Layer A2: Delicate Irregular Pale-Champagne Snow-Resting Stardust Specks (0 when depositMode=off) */}
      {depositCount > 0 && (
        <points
          key={`root-deposit-${depositCount}`}
          ref={rootDepositRef}
          material={rootDepositMat}
          renderOrder={5}
          frustumCulled={false}
        >
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[rootDepositData.positions, 3]} />
            <bufferAttribute attach="attributes-aSize" args={[rootDepositData.sizes, 1]} />
            <bufferAttribute attach="attributes-aColor" args={[rootDepositData.colors, 3]} />
            <bufferAttribute attach="attributes-aPhase" args={[rootDepositData.phases, 1]} />
            <bufferAttribute attach="attributes-aSpeed" args={[rootDepositData.speeds, 1]} />
            <bufferAttribute attach="attributes-aBrightness" args={[rootDepositData.brightness, 1]} />
            <bufferAttribute attach="attributes-aBackDim" args={[rootDepositData.backDim, 1]} />
          </bufferGeometry>
        </points>
      )}

      {/* Layer B1A: Velvety Inner Volume Core (10,000 smooth non-grainy stardust-silk puffs) */}
      <points
        key={`velvet-core-${velvetCoreCount}`}
        ref={velvetCoreRef}
        material={velvetCoreMat}
        renderOrder={5}
        frustumCulled={false}
      >
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[velvetCoreData.positions, 3]} />
          <bufferAttribute attach="attributes-aSize" args={[velvetCoreData.sizes, 1]} />
          <bufferAttribute attach="attributes-aColor" args={[velvetCoreData.colors, 3]} />
          <bufferAttribute attach="attributes-aPhase" args={[velvetCoreData.phases, 1]} />
          <bufferAttribute attach="attributes-aSpeed" args={[velvetCoreData.speeds, 1]} />
          <bufferAttribute attach="attributes-aBrightness" args={[velvetCoreData.brightness, 1]} />
          <bufferAttribute attach="attributes-aBackDim" args={[velvetCoreData.backDim, 1]} />
        </bufferGeometry>
      </points>

      {/* Layer B1B: Sculpted Conifer Boughs (18,000 razor-fine warm champagne branch grains) */}
      <points
        key={`inner-boughs-${innerBoughCount}`}
        ref={innerBoughsRef}
        material={innerBoughsMat}
        renderOrder={5}
        frustumCulled={false}
      >
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[innerBoughData.positions, 3]} />
          <bufferAttribute attach="attributes-aSize" args={[innerBoughData.sizes, 1]} />
          <bufferAttribute attach="attributes-aColor" args={[innerBoughData.colors, 3]} />
          <bufferAttribute attach="attributes-aPhase" args={[innerBoughData.phases, 1]} />
          <bufferAttribute attach="attributes-aSpeed" args={[innerBoughData.speeds, 1]} />
          <bufferAttribute attach="attributes-aBrightness" args={[innerBoughData.brightness, 1]} />
          <bufferAttribute attach="attributes-aBackDim" args={[innerBoughData.backDim, 1]} />
        </bufferGeometry>
      </points>

      {/* Layer B2: Outer Magical Sparkle Veil (12,000 ultra-fine, airy, lively twinkling stardust) */}
      <points
        key={`outer-sparkle-${outerSparkleCount}`}
        ref={outerSparkleRef}
        material={outerSparkleMat}
        renderOrder={6}
        frustumCulled={false}
      >
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[outerSparkleData.positions, 3]} />
          <bufferAttribute attach="attributes-aSize" args={[outerSparkleData.sizes, 1]} />
          <bufferAttribute attach="attributes-aColor" args={[outerSparkleData.colors, 3]} />
          <bufferAttribute attach="attributes-aPhase" args={[outerSparkleData.phases, 1]} />
          <bufferAttribute attach="attributes-aSpeed" args={[outerSparkleData.speeds, 1]} />
          <bufferAttribute attach="attributes-aBrightness" args={[outerSparkleData.brightness, 1]} />
          <bufferAttribute attach="attributes-aBackDim" args={[outerSparkleData.backDim, 1]} />
        </bufferGeometry>
      </points>

      {/* Layer C: Curated Crisp 4-Point Diamond Star-Glints */}
      <points
        key={`highlights-${profile.id}-${profile.highlightCount}`}
        ref={highlightRef}
        material={highlightMat}
        renderOrder={7}
        frustumCulled={false}
      >
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[highlightData.positions, 3]} />
          <bufferAttribute attach="attributes-aSize" args={[highlightData.sizes, 1]} />
          <bufferAttribute attach="attributes-aColor" args={[highlightData.colors, 3]} />
          <bufferAttribute attach="attributes-aPhase" args={[highlightData.phases, 1]} />
          <bufferAttribute attach="attributes-aSpeed" args={[highlightData.speeds, 1]} />
          <bufferAttribute attach="attributes-aBrightness" args={[highlightData.brightness, 1]} />
          <bufferAttribute attach="attributes-aBackDim" args={[highlightData.backDim, 1]} />
        </bufferGeometry>
      </points>

      {/* Layer D: Tightly Contained Ambient Aura Whisper */}
      <points ref={driftRef} material={driftMat} renderOrder={7} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[driftData.positions, 3]} />
          <bufferAttribute attach="attributes-aSize" args={[driftData.sizes, 1]} />
          <bufferAttribute attach="attributes-aColor" args={[driftData.colors, 3]} />
          <bufferAttribute attach="attributes-aPhase" args={[driftData.phases, 1]} />
          <bufferAttribute attach="attributes-aSpeed" args={[driftData.speeds, 1]} />
          <bufferAttribute attach="attributes-aBrightness" args={[driftData.brightness, 1]} />
          <bufferAttribute attach="attributes-aBackDim" args={[driftData.backDim, 1]} />
        </bufferGeometry>
      </points>
    </group>
  );
}

// ============================================================================
// Component 2: Graceful, Slender Contour-Hugging Champagne Stardust Ribbons
//   Light, airy gossamer silk ribbon gently embracing the outer spruce boughs
//   (never thick, never detached/floating over the empty left snow!)
// ============================================================================

interface RibbonStrandConfig {
  hStart: number;
  hEnd: number;
  turns: number;
  phase0: number;
  rScaleBottom: number;
  rScaleTop: number;
  rOffset: number;
  widthBottom: number;
  widthTop: number;
  gapFreq: number;
  lumScale: number;
  trailSparks: number;
}

function buildRibbonStrands(profile: StardustV6Profile): RibbonStrandConfig[] {
  const lumRatio = profile.ribbonLumScale / 1.66;
  const widthRatio = profile.ribbonWidthBottom / 0.29;
  return [
    // Primary luminous champagne-ivory silk ribbon hugging the sculpted spruce contour
    {
      hStart: profile.ribbonHStart,
      hEnd: 0.91,
      turns: 2.45,
      phase0: 0.68,
      rScaleBottom: profile.ribbonRScaleBottom,
      rScaleTop: profile.ribbonRScaleTop,
      rOffset: profile.ribbonROffset,
      widthBottom: profile.ribbonWidthBottom,
      widthTop: profile.ribbonWidthTop,
      gapFreq: 2.5,
      lumScale: profile.ribbonLumScale,
      trailSparks: 980,
    },
    // Secondary airy counter-phase champagne silk ribbon carving spiral flow across mid-canopy
    {
      hStart: Math.min(0.22, profile.ribbonHStart + 0.05),
      hEnd: 0.86,
      turns: 1.95,
      phase0: Math.PI * 1.46,
      rScaleBottom: profile.ribbonRScaleBottom,
      rScaleTop: Math.max(0.99, profile.ribbonRScaleTop - 0.01),
      rOffset: profile.ribbonROffset * 0.82,
      widthBottom: 0.21 * widthRatio,
      widthTop: 0.054 * widthRatio,
      gapFreq: 2.3,
      lumScale: 1.28 * lumRatio,
      trailSparks: 640,
    },
    // Delicate sparkling high-spire stardust wisp rising smoothly toward the radiant 8-point starburst
    {
      hStart: 0.56,
      hEnd: 0.96,
      turns: 1.65,
      phase0: Math.PI * 0.78,
      rScaleBottom: profile.ribbonRScaleTop + 0.01,
      rScaleTop: profile.ribbonRScaleTop + 0.14,
      rOffset: profile.ribbonROffset * 0.80,
      widthBottom: 0.13 * widthRatio,
      widthTop: 0.036 * widthRatio,
      gapFreq: 3.0,
      lumScale: 0.98 * lumRatio,
      trailSparks: 340,
    },
  ];
}

function buildGossamerRibbonGeometry(
  strand: RibbonStrandConfig,
  calibration: OutdoorV2TreeCalibration,
  segs = 180
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const hNorm = THREE.MathUtils.lerp(strand.hStart, strand.hEnd, u);
    const theta = strand.phase0 + Math.pow(u, 0.95) * strand.turns * Math.PI * 2;
    const smoothR = sampleSmoothSpruceRadius(hNorm);
    const taper = THREE.MathUtils.lerp(1.0, 0.34, Math.pow(hNorm, 0.82));
    const rScale = THREE.MathUtils.lerp(strand.rScaleBottom, strand.rScaleTop, u);
    const r = smoothR * rScale + strand.rOffset * taper;
    const cx = Math.cos(theta) * r;
    const cz = Math.sin(theta) * r;
    const snowClearY = sampleLocalSnowFloorY(cx, cz, calibration) + 0.34;
    const yWave = Math.sin(u * Math.PI * 3.6) * 0.12 * taper;
    const y = Math.max(snowClearY, TREE_BOTTOM_Y + hNorm * TREE_HEIGHT + yWave);

    const widthBreath = 0.82 + 0.18 * Math.sin(u * Math.PI * 4.8 + strand.phase0);
    const halfW =
      THREE.MathUtils.lerp(strand.widthBottom, strand.widthTop, Math.pow(u, 0.78)) * 0.5 * widthBreath;

    const nx = Math.cos(theta) * halfW * 0.30;
    const nz = Math.sin(theta) * halfW * 0.30;
    positions.push(cx - nx, y - halfW, cz - nz);
    positions.push(cx + nx, y + halfW, cz + nz);
    uvs.push(u, 0);
    uvs.push(u, 1);

    if (i < segs) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

interface StardustLightStreamsProps {
  calibration: OutdoorV2TreeCalibration;
  profile: StardustV6Profile;
  freezeTime: number | null;
  bloomProgressRef: MutableRefObject<number>;
  audioMetricsRef: MutableRefObject<AudioMetrics>;
  colors: [string, string, string];
  flowSpeed: number;
  useBloomComposer: boolean;
}

function StardustLightStreams({
  calibration,
  profile,
  freezeTime,
  bloomProgressRef,
  audioMetricsRef,
  colors,
  flowSpeed,
  useBloomComposer,
}: StardustLightStreamsProps) {
  const { gl, camera, size: viewportSize } = useThree();
  const ptsRef = useRef<THREE.Points | null>(null);
  const meshGroupRef = useRef<THREE.Group | null>(null);

  const ribbons = useMemo(() => buildRibbonStrands(profile), [profile]);

  const streamGeos = useMemo(
    () => ribbons.map((st) => buildGossamerRibbonGeometry(st, calibration, 180)),
    [ribbons, calibration]
  );

  const streamMaterials = useMemo(() => {
    const cGold = new THREE.Color(colors[0]);
    const cIvory = new THREE.Color(colors[1]);
    return ribbons.map((st, sIdx) => {
      const baseCol =
        sIdx === 2
          ? cIvory.clone().lerp(new THREE.Color('#fff6e0'), 0.50)
          : cGold.clone().lerp(new THREE.Color('#ffecba'), 0.58);
      return new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: baseCol },
          uBloom: { value: 0 },
          uGapFreq: { value: st.gapFreq },
          uSeed: { value: sIdx * 2.15 + 0.5 },
          uLumScale: { value: st.lumScale },
          uFlowSpeed: { value: flowSpeed },
          uEntryFade: { value: profile.ribbonEntryFade },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
        },
        side: THREE.DoubleSide,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying vec3 vWorldPos;
          varying vec3 vAxisPos;
          void main() {
            vUv = uv;
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            vAxisPos = (modelMatrix * vec4(0.0, position.y, 0.0, 1.0)).xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform vec3 uColor;
          uniform float uBloom;
          uniform float uGapFreq;
          uniform float uSeed;
          uniform float uLumScale;
          uniform float uFlowSpeed;
          uniform float uEntryFade;
          uniform float uDirectSrgb;

          varying vec2 vUv;
          varying vec3 vWorldPos;
          varying vec3 vAxisPos;

          void main() {
            float u = vUv.x;
            float v = abs(vUv.y - 0.5) * 2.0;

            // Luminous sparkling champagne-ivory silk ribbon (lively V3 fluidity hugging V4 contour!)
            float softCore = exp(-v * v * 4.4) * 0.68;
            float veil = exp(-v * v * 1.50) * 0.38;
            float grain = 0.74 + 0.26 * sin(u * 150.0 - uTime * uFlowSpeed * 3.4 + v * 6.0);
            float crossMask = (softCore + veil) * smoothstep(1.0, 0.22, v) * grain;

            float gapWave = sin(u * 3.14159 * uGapFreq + uSeed) * 0.64
                          + cos(u * 3.14159 * (uGapFreq * 1.7) - uSeed * 0.8) * 0.36;
            float continuity = smoothstep(-0.38, 0.20, gapWave);

            // Graceful fade-in/out + organic broken emergence near base (prevents a complete hovering ring!)
            float baseBreak = mix(
              smoothstep(-0.08, 0.56, sin(u * 18.0 + uSeed * 1.9) * 0.58 + cos(u * 29.0 - uSeed) * 0.42),
              1.0,
              smoothstep(0.06, 0.30, u)
            );
            float ends = smoothstep(0.0, uEntryFade, u) * baseBreak * (1.0 - smoothstep(0.86, 1.0, u));
            float upperAiry = mix(0.98, 0.66, pow(u, 1.0));

            vec3 outward = normalize(vWorldPos - vAxisPos + vec3(0.0001));
            vec3 toCam = normalize(cameraPosition - vWorldPos);
            float wrapDepth = mix(0.20, 1.0, smoothstep(-0.34, 0.46, dot(outward, toCam)));

            float travel = 0.64 + 0.36 * (0.5 + 0.5 * sin(uTime * uFlowSpeed - u * 10.2 + uSeed));
            float quietVis = 1.0 - smoothstep(0.04, 0.42, uBloom);

            float alpha = crossMask * continuity * ends * upperAiry * wrapDepth * quietVis * 0.80;
            if (alpha < 0.004) discard;

            vec3 col = uColor * uLumScale * travel * (0.90 + 0.60 * softCore);
            if (uDirectSrgb > 0.5) {
              vec3 c = col * vec3(1.06, 0.97, 0.82);
              float lum = max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.0001);
              float mappedLum = lum / (1.0 + lum * 0.42);
              vec3 mapped = c * (mappedLum / lum);
              gl_FragColor = vec4(pow(max(mapped, vec3(0.0)), vec3(0.62)), alpha * 0.82);
            } else {
              gl_FragColor = vec4(col, alpha);
              #include <colorspace_fragment>
            }
          }
        `,
      });
    });
  }, [ribbons, colors, flowSpeed, useBloomComposer, profile.ribbonEntryFade]);

  useEffect(() => {
    return () => {
      streamGeos.forEach((g) => g.dispose());
      streamMaterials.forEach((m) => m.dispose());
    };
  }, [streamGeos, streamMaterials]);

  const sparkData = useMemo(() => {
    const rnd = createSeededRandom(4402041);
    const total = ribbons.reduce((acc, st) => acc + st.trailSparks, 0);
    const buf = allocateBuffers(total);

    const cGold = new THREE.Color(colors[0]);
    const cIvory = new THREE.Color(colors[1]);
    const cWarm = new THREE.Color('#ffe29c');
    const tmp = new THREE.Color();

    let cursor = 0;
    ribbons.forEach((st, sIdx) => {
      const n = st.trailSparks;
      const seed = sIdx * 2.15 + 0.5;
      for (let i = 0; i < n; i++) {
        const u = i / Math.max(1, n - 1);
        const hNorm = THREE.MathUtils.lerp(st.hStart, st.hEnd, u);
        const theta = st.phase0 + Math.pow(u, 0.95) * st.turns * Math.PI * 2;
        const smoothR = sampleSmoothSpruceRadius(hNorm);
        const taper = THREE.MathUtils.lerp(1.0, 0.34, Math.pow(hNorm, 0.82));
        const rScale = THREE.MathUtils.lerp(st.rScaleBottom, st.rScaleTop, u);

        const gapWave =
          Math.sin(u * Math.PI * st.gapFreq + seed) * 0.64 +
          Math.cos(u * Math.PI * (st.gapFreq * 1.7) - seed * 0.8) * 0.36;
        const continuity = THREE.MathUtils.smoothstep(gapWave, -0.34, 0.24);

        const isWakeDrift = rnd() > 0.46;
        const wakeSpan = (isWakeDrift ? 0.34 : 0.08) * THREE.MathUtils.lerp(1.08, 0.34, Math.pow(u, 0.78));
        const wakeAngle = theta - (isWakeDrift ? rnd() * 0.14 : 0);

        const r =
          smoothR * rScale +
          st.rOffset * taper +
          (rnd() - 0.5) * 2.0 * wakeSpan * (isWakeDrift ? 1.05 : 0.62);
        const tx = Math.cos(wakeAngle) * r;
        const tz = Math.sin(wakeAngle) * r;
        const snowClearY = sampleLocalSnowFloorY(tx, tz, calibration) + 0.28;
        const yWave = Math.sin(u * Math.PI * 3.6) * 0.12 * taper;
        const yWakeDrop = isWakeDrift ? -Math.pow(rnd(), 1.45) * wakeSpan * 1.0 : (rnd() - 0.5) * wakeSpan;
        const ty = Math.max(snowClearY, TREE_BOTTOM_Y + hNorm * TREE_HEIGHT + yWave + yWakeDrop);

        buf.treePos[cursor * 3] = tx;
        buf.treePos[cursor * 3 + 1] = ty;
        buf.treePos[cursor * 3 + 2] = tz;
        buf.positions[cursor * 3] = tx;
        buf.positions[cursor * 3 + 1] = ty;
        buf.positions[cursor * 3 + 2] = tz;

        buf.orbitRadius[cursor] = 6.2 + u * 7.0 + sIdx * 0.85;
        buf.orbitAngle0[cursor] = theta * 0.58 + sIdx * 1.05;
        buf.orbitSpeed[cursor] = 0.16;
        buf.orbitBandY[cursor] = Math.sin(u * Math.PI * 2.5 + sIdx) * 1.8;
        buf.orbitTiltSin[cursor] = Math.sin(0.18);
        buf.orbitTiltCos[cursor] = Math.cos(0.18);
        buf.swirlSign[cursor] = 1;

        const baseBreak = THREE.MathUtils.lerp(
          THREE.MathUtils.smoothstep(
            Math.sin(u * 18.0 + seed * 1.9) * 0.58 + Math.cos(u * 29.0 - seed) * 0.42,
            -0.08,
            0.56
          ),
          1.0,
          THREE.MathUtils.smoothstep(u, 0.06, 0.30)
        );
        const ends =
          THREE.MathUtils.smoothstep(u, 0.0, profile.ribbonEntryFade) *
          baseBreak *
          (1.0 - THREE.MathUtils.smoothstep(u, 0.84, 1.0));
        const vis = (0.26 + 0.74 * continuity) * ends;
        buf.sizes[cursor] =
          (isWakeDrift ? 0.036 + rnd() * 0.048 : 0.056 + rnd() * 0.068) *
          THREE.MathUtils.lerp(1.06, 0.54, hNorm);

        if (sIdx === 2) tmp.copy(cIvory).lerp(cWarm, 0.42);
        else tmp.copy(cGold).lerp(cWarm, (isWakeDrift ? 0.40 : 0.58) + rnd() * 0.24);

        buf.colors[cursor * 3] = tmp.r;
        buf.colors[cursor * 3 + 1] = tmp.g;
        buf.colors[cursor * 3 + 2] = tmp.b;

        buf.phases[cursor] = -u * 10.0 + seed + (isWakeDrift ? rnd() * 1.4 : 0);
        buf.speeds[cursor] = flowSpeed * 1.15;
        buf.brightness[cursor] =
          st.lumScale * vis * (isWakeDrift ? 0.44 + rnd() * 0.26 : 0.82 + rnd() * 0.34);
        buf.backDim[cursor] = 0.20;
        cursor++;
      }
    });

    return buf;
  }, [ribbons, calibration, colors, flowSpeed, profile.ribbonEntryFade]);

  const sparkMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPointScale: { value: 420 },
          uTwinkleAmp: { value: 0.38 },
          uAudioBoost: { value: 0 },
          uBloom: { value: 0 },
          uBloomLumBoost: { value: 1.4 },
          uSwayAmp: { value: 0.024 },
          uCoreSharpness: { value: 9.2 },
          uGlowSoftness: { value: 2.8 },
          uHaloWeight: { value: 0.34 },
          uSparkRayWeight: { value: 0.0 },
          uOpacity: { value: 0.86 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
          uSrgbGain: { value: 0.98 },
        },
        vertexShader: STARDUST_VERTEX_SHADER,
        fragmentShader: STARDUST_ADDITIVE_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
      }),
    [useBloomComposer]
  );

  useEffect(() => () => sparkMat.dispose(), [sparkMat]);

  useFrame((state) => {
    const time = freezeTime !== null ? freezeTime : state.clock.getElapsedTime();
    const audioLevel = audioMetricsRef.current.level;
    const p = bloomProgressRef.current;
    const ease = p * p * (3 - 2 * p);
    const transitArc = Math.sin(ease * Math.PI);

    const pr = gl.getPixelRatio();
    const fovRad =
      camera instanceof THREE.PerspectiveCamera
        ? THREE.MathUtils.degToRad(camera.fov)
        : THREE.MathUtils.degToRad(45);
    const isPortraitViewport = viewportSize.width / Math.max(1, viewportSize.height) < 0.85;
    const pointScale =
      ((viewportSize.height * pr) / (2 * Math.tan(fovRad * 0.5))) * (isPortraitViewport ? 0.47 : 0.40);

    for (const mat of streamMaterials) {
      mat.uniforms.uTime.value = time;
      mat.uniforms.uBloom.value = ease;
      mat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;
    }
    if (meshGroupRef.current) {
      meshGroupRef.current.visible = ease < 0.45;
    }

    sparkMat.uniforms.uTime.value = time;
    sparkMat.uniforms.uPointScale.value = pointScale;
    sparkMat.uniforms.uAudioBoost.value = audioLevel;
    sparkMat.uniforms.uBloom.value = ease;
    sparkMat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;

    const pts = ptsRef.current;
    if (!pts) return;
    const attr = pts.geometry.attributes.position as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    if (ease <= 0.0005) {
      if (pts.userData.wasBloomed) {
        arr.set(sparkData.treePos);
        attr.needsUpdate = true;
        pts.userData.wasBloomed = false;
      }
      return;
    }

    pts.userData.wasBloomed = true;
    const { count, treePos, orbitRadius, orbitAngle0, orbitBandY, orbitTiltSin, orbitTiltCos } = sparkData;
    for (let i = 0; i < count; i++) {
      const idx = i * 3;
      const tx = treePos[idx];
      const ty = treePos[idx + 1];
      const tz = treePos[idx + 2];

      const ang = orbitAngle0[i] + time * 0.16;
      const r = orbitRadius[i];
      const rx = Math.cos(ang) * r;
      const rz = Math.sin(ang) * r;
      const ry = orbitBandY[i];

      const ox = rx;
      const oy = ry * orbitTiltCos[i] - rz * orbitTiltSin[i];
      const oz = ry * orbitTiltSin[i] + rz * orbitTiltCos[i];

      const bx = tx + (ox - tx) * ease;
      const by = ty + (oy - ty) * ease;
      const bz = tz + (oz - tz) * ease;

      const swirl = transitArc * 0.72;
      const cs = Math.cos(swirl);
      const sn = Math.sin(swirl);
      arr[idx] = bx * cs - bz * sn;
      arr[idx + 1] = by;
      arr[idx + 2] = bx * sn + bz * cs;
    }
    attr.needsUpdate = true;
  });

  return (
    <group name="StardustLightStreams">
      <group ref={meshGroupRef}>
        {streamGeos.map((geo, idx) => (
          <mesh key={idx} geometry={geo} material={streamMaterials[idx]} renderOrder={7} />
        ))}
      </group>
      <points ref={ptsRef} material={sparkMat} renderOrder={7} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[sparkData.positions, 3]} />
          <bufferAttribute attach="attributes-aSize" args={[sparkData.sizes, 1]} />
          <bufferAttribute attach="attributes-aColor" args={[sparkData.colors, 3]} />
          <bufferAttribute attach="attributes-aPhase" args={[sparkData.phases, 1]} />
          <bufferAttribute attach="attributes-aSpeed" args={[sparkData.speeds, 1]} />
          <bufferAttribute attach="attributes-aBrightness" args={[sparkData.brightness, 1]} />
          <bufferAttribute attach="attributes-aBackDim" args={[sparkData.backDim, 1]} />
        </bufferGeometry>
      </points>
    </group>
  );
}

// ============================================================================
// Component 3: Tailored 2-Piece Luxury Snow-Base Gifts (Zero 3DGS Slicing!)
//   - Fitted overhanging lids + procedural woven linen/satin paper bump & roughness
//   - Curated Midnight-Noel luxury palette (deep burgundy, brushed champagne, midnight sapphire, ivory)
//   - Tightly tucked around the focused tree base on SHARP's exact sloped snow plane with AO shadows
// ============================================================================

interface AdaptedBaseGiftsProps {
  calibration: OutdoorV2TreeCalibration;
  bloomProgressRef: MutableRefObject<number>;
  boxColor1: string;
  boxColor2: string;
  ribbonColor: string;
}

interface GroundGiftSpec {
  basePos: THREE.Vector3;
  snowY: number;
  size: [number, number, number];
  yaw: number;
  slopeQuat: THREE.Quaternion;
  bodyColor: THREE.Color;
  lidColor: THREE.Color;
  orbitRadius: number;
  orbitAngle0: number;
  orbitSpeed: number;
  orbitY: number;
  orbitTilt: number;
  swirlSign: number;
}

function AdaptedBaseGifts({
  calibration,
  bloomProgressRef,
  boxColor1,
  boxColor2,
  ribbonColor,
}: AdaptedBaseGiftsProps) {
  const giftBodyRef = useRef<THREE.InstancedMesh | null>(null);
  const giftLidRef = useRef<THREE.InstancedMesh | null>(null);
  const giftRibARef = useRef<THREE.InstancedMesh | null>(null);
  const giftRibBRef = useRef<THREE.InstancedMesh | null>(null);
  const giftBowRef = useRef<THREE.InstancedMesh | null>(null);
  const giftShadowRef = useRef<THREE.InstancedMesh | null>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const tmpQYaw = useMemo(() => new THREE.Quaternion(), []);
  const tmpQFinal = useMemo(() => new THREE.Quaternion(), []);
  const upVec = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const shadowUniforms = useMemo(() => ({ uOpacity: { value: 0.58 } }), []);

  const paperTextures = useMemo(() => createGiftPaperTextures(), []);
  useEffect(() => {
    return () => {
      paperTextures.bumpMap.dispose();
      paperTextures.roughnessMap.dispose();
    };
  }, [paperTextures]);

  const baseGifts = useMemo<GroundGiftSpec[]>(() => {
    const rnd = createSeededRandom(6602041);
    // Rich, cohesive Midnight-Noel luxury gift palette harmonizing with midnight snow & warm lantern gold
    const cBurgundy = new THREE.Color('#6b1b2b');
    const cChampagne = new THREE.Color('#cfa86e');
    const cMidnight = new THREE.Color('#162b4a');
    const cIvorySatin = new THREE.Color('#e0cba4');
    const palette = [cBurgundy, cChampagne, cMidnight, cIvorySatin];

    // Rotate world snow normal into local tree coordinates (inverse of parent rotation.y = -Math.PI/4 -> +Math.PI/4)
    const localSnowNormal = new THREE.Vector3(...calibration.groundNormal)
      .normalize()
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 4);
    const slopeQuat = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      localSnowNormal
    );

    // Intimately clustered around the newly tightened tree base so gifts & tree feel like one composition
    const frontCenter = Math.PI / 4;
    const curated: Array<{ angOffset: number; r: number; w: number; h: number; d: number; colIdx: number }> = [
      { angOffset: -0.92, r: 3.92, w: 0.88, h: 0.72, d: 0.82, colIdx: 0 },
      { angOffset: -0.62, r: 4.18, w: 0.66, h: 0.50, d: 0.64, colIdx: 1 },
      { angOffset: -0.38, r: 3.58, w: 0.76, h: 0.60, d: 0.72, colIdx: 3 },
      { angOffset: 0.40, r: 3.64, w: 0.90, h: 0.74, d: 0.82, colIdx: 0 },
      { angOffset: 0.68, r: 4.18, w: 0.68, h: 0.52, d: 0.64, colIdx: 1 },
      { angOffset: 0.96, r: 3.88, w: 0.76, h: 0.58, d: 0.72, colIdx: 2 },
      { angOffset: 1.56, r: 3.72, w: 0.78, h: 0.62, d: 0.74, colIdx: 1 },
      { angOffset: -1.56, r: 3.72, w: 0.80, h: 0.64, d: 0.74, colIdx: 2 },
    ];

    // Slightly nestle bottom ~2.2cm of each gift box into fresh powdery snow (real contact, zero 3DGS mid-box slicing!)
    const snowCrestClearanceLocal = -0.003 / calibration.treeScale;

    return curated.map((item, i) => {
      const angle = frontCenter + item.angOffset;
      const lx = Math.cos(angle) * item.r;
      const lz = Math.sin(angle) * item.r;
      const localSnowY = sampleLocalSnowFloorY(lx, lz, calibration);
      const y = localSnowY + snowCrestClearanceLocal + item.h * 0.415;
      const bodyColor = palette[item.colIdx % palette.length].clone().offsetHSL(0, 0, (rnd() - 0.5) * 0.02);
      // Fitted lid has a subtle tailored tonal shift (+4% lightness) so the overhanging edge reads crisply!
      const lidColor = bodyColor.clone().offsetHSL(0, -0.02, 0.045);
      return {
        basePos: new THREE.Vector3(lx, y, lz),
        snowY: localSnowY,
        size: [item.w, item.h, item.d],
        yaw: angle + (rnd() - 0.5) * 0.48,
        slopeQuat,
        bodyColor,
        lidColor,
        orbitRadius: 6.4 + rnd() * 4.5,
        orbitAngle0: angle,
        orbitSpeed: i % 2 === 0 ? 0.14 : -0.1,
        orbitY: -1.6 + rnd() * 3.6,
        orbitTilt: i % 2 === 0 ? 0.18 : -0.14,
        swirlSign: i % 2 === 0 ? 1 : -1,
      };
    });
  }, [calibration, boxColor1, boxColor2]);

  useEffect(() => {
    if (giftBodyRef.current) {
      baseGifts.forEach((g, i) => giftBodyRef.current!.setColorAt(i, g.bodyColor));
      if (giftBodyRef.current.instanceColor) giftBodyRef.current.instanceColor.needsUpdate = true;
    }
    if (giftLidRef.current) {
      baseGifts.forEach((g, i) => giftLidRef.current!.setColorAt(i, g.lidColor));
      if (giftLidRef.current.instanceColor) giftLidRef.current.instanceColor.needsUpdate = true;
    }
    if (giftShadowRef.current) {
      const qFlat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
      const d = new THREE.Object3D();
      const snowLiftLocal = 0.024 / calibration.treeScale;
      baseGifts.forEach((g, i) => {
        // Place contact shadow + powdery snow-collar right at the visible snow crest around the buried box base
        const shadowY = g.snowY + snowLiftLocal;
        d.position.set(g.basePos.x, shadowY, g.basePos.z);
        tmpQYaw.setFromAxisAngle(upVec, g.yaw);
        d.quaternion.copy(g.slopeQuat).multiply(tmpQYaw).multiply(qFlat);
        d.scale.set(g.size[0] * 1.62, g.size[2] * 1.62, 1);
        d.updateMatrix();
        giftShadowRef.current!.setMatrixAt(i, d.matrix);
      });
      giftShadowRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [baseGifts, calibration.treeScale, tmpQYaw, upVec]);

  useFrame((state) => {
    const time = state.clock.getElapsedTime();
    const p = bloomProgressRef.current;
    const ease = p * p * (3 - 2 * p);
    const transitArc = Math.sin(ease * Math.PI);
    shadowUniforms.uOpacity.value = 0.58 * Math.max(0, 1.0 - ease * 2.2);
    if (giftShadowRef.current) giftShadowRef.current.visible = ease < 0.48;

    if (!giftBodyRef.current) return;
    for (let i = 0; i < baseGifts.length; i++) {
      const g = baseGifts[i];
      let px = g.basePos.x;
      let py = g.basePos.y;
      let pz = g.basePos.z;

      if (ease > 0.0005) {
        const ang = g.orbitAngle0 + time * g.orbitSpeed;
        const ox0 = Math.cos(ang) * g.orbitRadius;
        const oz0 = Math.sin(ang) * g.orbitRadius;
        const oy0 = g.orbitY + Math.sin(time * 0.65 + g.orbitAngle0) * 0.24;
        const sinT = Math.sin(g.orbitTilt);
        const cosT = Math.cos(g.orbitTilt);
        const ox = ox0;
        const oy = oy0 * cosT - oz0 * sinT;
        const oz = oy0 * sinT + oz0 * cosT;

        const bx = px + (ox - px) * ease;
        const by = py + (oy - py) * ease;
        const bz = pz + (oz - pz) * ease;
        const sw = transitArc * 0.85 * g.swirlSign;
        const cs = Math.cos(sw);
        const sn = Math.sin(sw);
        px = bx * cs - bz * sn;
        py = by;
        pz = bx * sn + bz * cs;

        dummy.rotation.set(
          ease * Math.sin(time * 0.5 + i) * 0.42,
          g.yaw + ease * time * 0.25,
          ease * Math.cos(time * 0.45 + i) * 0.30
        );
      } else {
        tmpQYaw.setFromAxisAngle(upVec, g.yaw);
        tmpQFinal.copy(g.slopeQuat).multiply(tmpQYaw);
        dummy.quaternion.copy(tmpQFinal);
      }

      const scaleMul = THREE.MathUtils.lerp(1.0, 0.36, ease);
      const sx = g.size[0] * scaleMul;
      const sy = g.size[1] * scaleMul;
      const sz = g.size[2] * scaleMul;

      // 1. Lower velvet-satin box body
      dummy.position.set(px, py - sy * 0.04, pz);
      dummy.scale.set(sx, sy * 0.88, sz);
      dummy.updateMatrix();
      giftBodyRef.current.setMatrixAt(i, dummy.matrix);

      // 2. Fitted overhanging boutique gift lid (gives crisp architectural silhouette!)
      if (giftLidRef.current) {
        dummy.position.set(px, py + sy * 0.39, pz);
        dummy.scale.set(sx * 1.06, sy * 0.22, sz * 1.06);
        dummy.updateMatrix();
        giftLidRef.current.setMatrixAt(i, dummy.matrix);
      }

      // 3. Satin champagne cross ribbons wrapping cleanly over body + lid
      dummy.position.set(px, py + sy * 0.01, pz);
      dummy.scale.set(sx * 1.072, sy * 1.02, sz * 1.072);
      dummy.updateMatrix();
      giftRibARef.current?.setMatrixAt(i, dummy.matrix);
      giftRibBRef.current?.setMatrixAt(i, dummy.matrix);

      // 4. Sculpted satin rosette bow centered on top of the lid
      if (giftBowRef.current) {
        const bowY = sy * 0.56;
        dummy.position.set(px, py + bowY * (1 - ease * 0.45), pz);
        if (ease <= 0.0005) {
          tmpQYaw.setFromAxisAngle(upVec, g.yaw + Math.PI / 4);
          tmpQFinal.copy(g.slopeQuat).multiply(tmpQYaw);
          dummy.quaternion.copy(tmpQFinal);
        }
        const bowS = Math.min(g.size[0], g.size[2]) * 0.25 * scaleMul;
        dummy.scale.set(bowS * 1.48, bowS * 0.72, bowS * 0.96);
        dummy.updateMatrix();
        giftBowRef.current.setMatrixAt(i, dummy.matrix);
      }
    }
    giftBodyRef.current.instanceMatrix.needsUpdate = true;
    if (giftLidRef.current) giftLidRef.current.instanceMatrix.needsUpdate = true;
    if (giftRibARef.current) giftRibARef.current.instanceMatrix.needsUpdate = true;
    if (giftRibBRef.current) giftRibBRef.current.instanceMatrix.needsUpdate = true;
    if (giftBowRef.current) giftBowRef.current.instanceMatrix.needsUpdate = true;
  });

  const satinGold = ribbonColor || '#e2c07a';

  return (
    <group name="AdaptedSnowBaseGifts">
      {/* Grounded winter snow contact shadow beneath each box (drawn after Spark splats, behind gifts via depthTest!) */}
      <instancedMesh
        key={`stardust-gift-shadow-${baseGifts.length}`}
        ref={giftShadowRef}
        args={[undefined, undefined, baseGifts.length]}
        renderOrder={4}
        frustumCulled={false}
      >
        <planeGeometry args={[1, 1]} />
        <shaderMaterial
          transparent
          depthWrite={false}
          depthTest
          uniforms={shadowUniforms}
          vertexShader={/* glsl */ `
            varying vec2 vUv;
            void main() {
              vUv = uv;
              gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
            }
          `}
          fragmentShader={/* glsl */ `
            uniform float uOpacity;
            varying vec2 vUv;
            void main() {
              vec2 p = (vUv - 0.5) * 2.0;
              float r2 = dot(p, p);
              if (r2 > 1.0) discard;
              float r = sqrt(r2);
              // 1) Deeper tight cool-indigo contact AO directly under the settled box footprint
              float ao = exp(-r2 * 4.0) * smoothstep(1.0, 0.24, r) * uOpacity;
              // 2) Subtle powdery moonlit snow-collar bank hugging the buried lower rim of the box!
              float collarRing = exp(-pow(r - 0.66, 2.0) * 32.0) * smoothstep(0.96, 0.72, r);
              float frontLight = clamp(0.55 + p.y * 0.45 - p.x * 0.20, 0.25, 1.0);
              float snowCollar = collarRing * frontLight * uOpacity * 0.52;

              vec3 shadowCol = vec3(0.03, 0.055, 0.14);
              vec3 snowCol = vec3(0.76, 0.82, 0.96);
              float outAlpha = clamp(ao + snowCollar, 0.0, 0.62);
              vec3 outCol = mix(shadowCol, snowCol, clamp(snowCollar / max(outAlpha, 0.001), 0.0, 0.68));
              gl_FragColor = vec4(outCol, outAlpha);
            }
          `}
        />
      </instancedMesh>

      {/* 1. Velvet-Satin Woven Gift Box Bodies */}
      <instancedMesh
        key={`stardust-gift-body-${baseGifts.length}`}
        ref={giftBodyRef}
        args={[undefined, undefined, baseGifts.length]}
        renderOrder={2}
        frustumCulled={false}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial
          roughness={0.58}
          roughnessMap={paperTextures.roughnessMap}
          bumpMap={paperTextures.bumpMap}
          bumpScale={0.014}
          metalness={0.14}
          emissive="#4a2e10"
          emissiveIntensity={0.07}
          envMapIntensity={1.15}
        />
      </instancedMesh>

      {/* 2. Tailored Overhanging Gift Box Lids */}
      <instancedMesh
        key={`stardust-gift-lid-${baseGifts.length}`}
        ref={giftLidRef}
        args={[undefined, undefined, baseGifts.length]}
        renderOrder={2}
        frustumCulled={false}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial
          roughness={0.50}
          roughnessMap={paperTextures.roughnessMap}
          bumpMap={paperTextures.bumpMap}
          bumpScale={0.012}
          metalness={0.18}
          emissive="#4f3314"
          emissiveIntensity={0.08}
          envMapIntensity={1.25}
        />
      </instancedMesh>

      {/* 3. Brushed Champagne Metallic Satin Ribbons */}
      <instancedMesh
        key={`stardust-gift-riba-${baseGifts.length}`}
        ref={giftRibARef}
        args={[undefined, undefined, baseGifts.length]}
        renderOrder={2}
        frustumCulled={false}
      >
        <boxGeometry args={[1.008, 1.008, 0.115]} />
        <meshStandardMaterial
          color={satinGold}
          emissive={satinGold}
          emissiveIntensity={0.22}
          metalness={0.84}
          roughness={0.22}
          envMapIntensity={1.45}
        />
      </instancedMesh>

      <instancedMesh
        key={`stardust-gift-ribb-${baseGifts.length}`}
        ref={giftRibBRef}
        args={[undefined, undefined, baseGifts.length]}
        renderOrder={2}
        frustumCulled={false}
      >
        <boxGeometry args={[0.115, 1.008, 1.008]} />
        <meshStandardMaterial
          color={satinGold}
          emissive={satinGold}
          emissiveIntensity={0.22}
          metalness={0.84}
          roughness={0.22}
          envMapIntensity={1.45}
        />
      </instancedMesh>

      {/* 4. Sculpted Champagne Satin Rosette Bows */}
      <instancedMesh
        key={`stardust-gift-bow-${baseGifts.length}`}
        ref={giftBowRef}
        args={[undefined, undefined, baseGifts.length]}
        renderOrder={2}
        frustumCulled={false}
      >
        <torusKnotGeometry args={[0.56, 0.17, 28, 6, 2, 3]} />
        <meshStandardMaterial
          color={satinGold}
          emissive={satinGold}
          emissiveIntensity={0.24}
          metalness={0.86}
          roughness={0.20}
          envMapIntensity={1.5}
        />
      </instancedMesh>
    </group>
  );
}

// ============================================================================
// Unified Outdoor V2 Stardust-Sculpted Christmas Tree Export (40k Desktop & Mobile)
// ============================================================================

export interface OutdoorV2HybridTreeProps {
  bloomProgressRef: MutableRefObject<number>;
  audioMetricsRef: MutableRefObject<AudioMetrics>;
  calibration: OutdoorV2TreeCalibration;
  color1: string;
  color2: string;
  starColor: string;
  garlandColors: [string, string, string];
  boxColor1: string;
  boxColor2: string;
  ribbonColor: string;
  bellColor: string;
  twinkleIntensity: number;
  garlandFlowSpeed: number;
  useBloomComposer: boolean;
  isLite: boolean;
}

export function OutdoorV2HybridTree({
  bloomProgressRef,
  audioMetricsRef,
  calibration,
  color1,
  color2,
  starColor,
  garlandColors,
  boxColor1,
  boxColor2,
  ribbonColor,
  twinkleIntensity,
  garlandFlowSpeed,
  useBloomComposer,
}: OutdoorV2HybridTreeProps) {
  const structuralCount = useMemo(() => resolveStructuralDensity(), []);
  const depositCount = useMemo(() => resolveDepositCount(), []);
  const v6Variant = useMemo(() => resolveV6Variant(), []);
  const v6Profile = STARDUST_V6_PROFILES[v6Variant];
  const freezeTime = useMemo(() => resolveFreezeTime(), []);

  useEffect(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__outdoorV2TreeDensity = structuralCount;
    w.__outdoorV2DepositCount = depositCount;
    w.__outdoorV2V6Variant = v6Variant;
  }, [structuralCount, depositCount, v6Variant]);

  const invisibleSkeleton = useMemo(
    () => buildInvisibleSpruceSkeleton(calibration),
    [calibration]
  );

  return (
    <group name="OutdoorV2StardustSculptedTree">
      <StardustSculptedBody
        skeleton={invisibleSkeleton}
        calibration={calibration}
        structuralCount={structuralCount}
        depositCount={depositCount}
        profile={v6Profile}
        freezeTime={freezeTime}
        bloomProgressRef={bloomProgressRef}
        audioMetricsRef={audioMetricsRef}
        color1={color1}
        color2={color2}
        starColor={starColor}
        twinkleIntensity={twinkleIntensity}
        useBloomComposer={useBloomComposer}
      />
      <StardustLightStreams
        calibration={calibration}
        profile={v6Profile}
        freezeTime={freezeTime}
        bloomProgressRef={bloomProgressRef}
        audioMetricsRef={audioMetricsRef}
        colors={garlandColors}
        flowSpeed={garlandFlowSpeed}
        useBloomComposer={useBloomComposer}
      />
      <AdaptedBaseGifts
        calibration={calibration}
        bloomProgressRef={bloomProgressRef}
        boxColor1={boxColor1}
        boxColor2={boxColor2}
        ribbonColor={ribbonColor}
      />
    </group>
  );
}
