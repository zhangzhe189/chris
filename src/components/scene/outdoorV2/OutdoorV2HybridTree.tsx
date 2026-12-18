import { useEffect, useMemo, useRef } from 'react';
import type { MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { AudioMetrics } from '../../../types';
import { TREE_BOTTOM_Y, TREE_HEIGHT, TREE_RADIUS, TREE_TOP_Y } from '../constants';
import {
  GALAXY_CENTER_X,
  projectCameraGalaxyToTreeLocal,
  type OutdoorBloomChoreographyState,
} from './outdoorV2BloomChoreography';
import type { OutdoorV2TreeCalibration } from './outdoorV2Shared';
import type { OutdoorV4TreeMode } from './outdoorV3PropsTypes';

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

/**
 * Sculptural 8-Point Bethlehem Starburst exclusively for Bloom Galaxy Heart (Stage 3/4).
 * Uses tapered diamond blades + luminous pearl-gold heart + soft breathing halo so the central star
 * reads as an unmistakable iconic focal centerpiece (never visible in Quiet Stage 0 -> zero V6-B regression!).
 */
function createGalaxyCenterStarburstTexture(): THREE.CanvasTexture {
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

        const rayWindow = r >= 0.96 ? 0 : Math.pow(1 - Math.max(0, (r - 0.02) / 0.94), 1.65);
        const haloWindow = r >= 0.62 ? 0 : Math.pow(1 - r / 0.62, 3.0);

        // Crisp geometric tapered diamond blades combined via Math.max() so star valleys stay razor-clean (zero white-orb blowout!)
        const ax = Math.abs(dx);
        const ay = Math.abs(dy);
        const vTaper = Math.max(0.006, (1.0 - Math.min(1.0, ay * 1.06)) * 0.068);
        const hTaper = Math.max(0.006, (1.0 - Math.min(1.0, ax * 1.24)) * 0.060);
        const vBlade = Math.exp(-Math.pow(ax / vTaper, 1.85)) * Math.exp(-ay * 1.18) * 1.0 * rayWindow;
        const hBlade = Math.exp(-Math.pow(ay / hTaper, 1.85)) * Math.exp(-ax * 1.48) * 0.94 * rayWindow;

        // Crisp 45-degree secondary diamond blades (~58% reach of primary Bethlehem spikes)
        const d1 = Math.abs(dx + dy) * 0.7071;
        const d2 = Math.abs(dx - dy) * 0.7071;
        const diagTaperA = Math.max(0.005, (1.0 - Math.min(1.0, d2 * 1.68)) * 0.044);
        const diagTaperB = Math.max(0.005, (1.0 - Math.min(1.0, d1 * 1.68)) * 0.044);
        const diagA = Math.exp(-Math.pow(d1 / diagTaperA, 1.85)) * Math.exp(-d2 * 2.25) * 0.80 * rayWindow;
        const diagB = Math.exp(-Math.pow(d2 / diagTaperB, 1.85)) * Math.exp(-d1 * 2.25) * 0.80 * rayWindow;

        const blades = Math.max(vBlade, hBlade, diagA, diagB);
        const core = Math.exp(-r * r * 280.0) * 1.0;
        const starShape = Math.max(blades, core);
        // Subtle champagne breathing mist strictly behind the blades (never fills the dark inter-ray valleys!)
        const softHalo = Math.exp(-r * r * 18.0) * 0.22 * haloWindow;
        const intensity = Math.min(1.0, starShape + softHalo * (1.0 - starShape * 0.72));
        const warmth = Math.min(1.0, Math.pow(r, 0.54) * 1.38);

        const idx = (y * size + x) * 4;
        // Crisp pearl-ivory pinpoint heart -> warm refined champagne-gold 8-point silhouette
        data[idx] = Math.round(THREE.MathUtils.lerp(255, 248, warmth));
        data[idx + 1] = Math.round(THREE.MathUtils.lerp(248, 200, warmth));
        data[idx + 2] = Math.round(THREE.MathUtils.lerp(226, 108, warmth));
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

// ============================================================================
// Shared GPU 5-Stage Bloom Vertex Choreography (Zero CPU Per-Frame Particle Loops!)
//   Stage 1 (Awakening): descending energy wave along tree height + gentle tip tremor
//   Stage 2 (Deconstruction): outer-tip staggered helical peel + weakened vertical spine
//   Stage 3/4 (Galaxy Bloom): volumetric 3D tilted 3-arm spiral galaxy with depth thickness
//   Stage 5 (Return): smooth converging spiral reconstruction (zero snap on mid-flight reversal)
// ============================================================================

const STARDUST_GPU_CHOREO_GLSL = /* glsl */ `
  attribute vec4 aOrbitVec;   // x: radius, y: angle0, z: speed, w: bandY
  attribute vec4 aOrbitMeta;  // x: releaseOrder (0=tip..1=core), y: spiralCurl, z: swirlSign, w: armWaveAmp

  uniform float uAwaken;
  uniform float uAwakenWaveH;
  uniform float uDeconstruct;
  uniform float uGalaxy;
  uniform float uReturnCue;
  uniform float uGalaxySpin;
  uniform float uGalaxyScaleXZ;
  uniform float uGalaxyScaleY;
  uniform float uGalaxyRollBoost;
  uniform float uGalaxyCenterX;
  uniform float uGalaxyCenterYOff;

  vec3 projectGalaxyToLocal(vec3 g) {
    // Matches GALAXY_CENTER_X (scene-calibrated, default -0.52), GALAXY_CENTER_Y (0.18), GALAXY_ROLL_RAD (0.245 + boost), GALAXY_PITCH_RAD (0.375)
    float roll = 0.245 + uGalaxyRollBoost;
    float cosR = cos(roll);
    float sinR = sin(roll);
    const float COS_P = 0.930508;
    const float SIN_P = 0.366273;
    const float INV_SQRT2 = 0.70710678;

    float x1 = g.x * cosR - g.y * sinR + uGalaxyCenterX * uGalaxyScaleXZ;
    float y1 = g.x * sinR + g.y * cosR;
    float y2 = y1 * COS_P - g.z * SIN_P;
    float z2 = y1 * SIN_P + g.z * COS_P;
    return vec3(INV_SQRT2 * (x1 + z2), y2 + 0.18 + uGalaxyCenterYOff, INV_SQRT2 * (-x1 + z2));
  }

  void computeStardustBloomMotion(
    vec3 treePos,
    float radialDist,
    float phase,
    float tNow,
    float swayAmp,
    float swayFreqX,
    float swayFreqY,
    out vec3 outPos,
    out float outLocalT,
    out float outAwakenGlow,
    out float outSpineCalm
  ) {
    float quietMask = 1.0 - smoothstep(0.0, 0.22, uDeconstruct);
    float swayX = sin(tNow * swayFreqX + phase + treePos.y * 0.42) * swayAmp * (0.16 + radialDist * 0.11) * quietMask;
    float swayY = cos(tNow * swayFreqY + phase) * swayAmp * 0.44 * quietMask;

    // Stage 1: Descending energy wave from spire apex (1) -> snow base (0)
    float hNorm = clamp((treePos.y + 6.75) / 13.5, 0.0, 1.0);
    float waveBand = exp(-pow(hNorm - uAwakenWaveH, 2.0) * 24.0) * uAwaken;
    float tipMask = 1.0 - smoothstep(0.04, 0.54, aOrbitMeta.x);
    float quiver = sin(tNow * 8.2 + phase * 3.1) * 0.030 * waveBand * tipMask;
    outAwakenGlow = waveBand * (0.50 + 0.50 * tipMask);

    if (uDeconstruct <= 0.0001) {
      outPos = vec3(treePos.x + swayX + quiver, treePos.y + swayY, treePos.z);
      outLocalT = 0.0;
      outSpineCalm = 1.0;
      return;
    }

    // Stage 2 / Stage 5 staggered release (outer tips peel first; inner spire condenses first on return)
    float fwdDelay = aOrbitMeta.x * 0.44;
    float revDelay = (1.0 - aOrbitMeta.x) * 0.34;
    float delay = mix(fwdDelay, revDelay, uReturnCue);
    float tLocal = smoothstep(delay, min(1.0, delay + 0.56), uDeconstruct);
    outLocalT = tLocal;

    vec3 pStart = vec3(treePos.x + swayX + quiver, treePos.y + swayY, treePos.z);
    if (tLocal <= 0.0001) {
      outPos = pStart;
      outSpineCalm = 1.0;
      return;
    }

    // Stage 3/4: Organic sculptural 3-arm tilted spiral galaxy (compact, clear of cabin, zero flat Saturn ring!)
    float swirlSign = aOrbitMeta.z;
    float ang = aOrbitVec.y + tNow * aOrbitVec.z * swirlSign + uGalaxySpin;
    float armBreath = 1.0 + 0.048 * sin(ang * 2.0 - tNow * 0.30 + phase * 0.65);
    float r = aOrbitVec.x * armBreath;
    float gx = cos(ang) * r * uGalaxyScaleXZ * 1.16;
    float gz = sin(ang) * r * uGalaxyScaleXZ * 0.86;
    float tidalWave = sin(ang * 2.0 - tNow * 0.40 + aOrbitMeta.y * 4.2) * aOrbitMeta.w;
    float gy = (aOrbitVec.w + tidalWave + sin(tNow * 0.60 + phase) * 0.14) * uGalaxyScaleY;
    vec3 galaxyPos = projectGalaxyToLocal(vec3(gx, gy, gz));

    // Graceful curved helical transition path (strictly NO straight-line radial explosion!)
    vec3 blended = mix(pStart, galaxyPos, tLocal);
    float arcSin = sin(tLocal * 3.14159265);
    float helicalAngle = arcSin * (1.24 + aOrbitMeta.y * 0.86) * swirlSign * mix(1.0, -0.80, uReturnCue);
    float cs = cos(helicalAngle);
    float sn = sin(helicalAngle);
    vec3 twisted = vec3(
      blended.x * cs - blended.z * sn,
      blended.y + arcSin * (0.38 + 0.48 * aOrbitMeta.y),
      blended.x * sn + blended.z * cs
    );

    // Weaken central vertical light pillar during mid-deconstruction so spine dissolves organically
    float axisProx = 1.0 - smoothstep(0.0, 1.22, radialDist);
    float midDecon = sin(uDeconstruct * 3.14159265);
    float softPush = axisProx * midDecon * 0.52;
    twisted.xz += vec2(cos(aOrbitVec.y + helicalAngle), sin(aOrbitVec.y + helicalAngle)) * softPush;
    outSpineCalm = 1.0 - 0.40 * axisProx * midDecon;

    // Keep transitioning stardust gracefully above snow surface
    twisted.y = max(twisted.y, -6.48);
    outPos = twisted;
  }
`;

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

  ${STARDUST_GPU_CHOREO_GLSL}

  varying vec3 vColor;
  varying float vAlpha;
  varying float vLocalT;

  void main() {
    float radialDist = length(position.xz);
    vec3 pos;
    float localT;
    float awakenGlow;
    float spineCalm;
    computeStardustBloomMotion(
      position,
      radialDist,
      aPhase,
      uTime,
      uSwayAmp,
      0.72,
      0.58,
      pos,
      localT,
      awakenGlow,
      spineCalm
    );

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

    // Color carries subtle warm 3D sculpting in Quiet + restores pure crystalline champagne-gold in Bloom (zero grey mist!)
    float colTone = mix(0.76, 1.04, clamp(sideLight, 0.0, 1.0)) * (0.95 + 0.08 * twinkle);
    float bloomTone = mix(colTone, uBloomLumBoost, localT) * (1.0 + awakenGlow * 0.24) * spineCalm;
    vec3 bloomGoldWarmth = mix(vec3(1.0), vec3(1.16, 0.96, 0.66), localT);
    vColor = aColor * bloomTone * bloomGoldWarmth;
    vLocalT = localT;

    // Opacity remains rich & steady in tree mode, clarifying into crisp champagne stardust in Stage 3/4
    float depthFadeGalaxy = mix(1.0, clamp(1.16 - (-mvPos.z - 10.0) * 0.036, 0.46, 1.08), uGalaxy);
    float alphaWeight = aBrightness * mix(0.78, 1.04, smoothstep(-0.6, 0.6, frontDot)) * (1.0 + uAudioBoost * 0.10);
    vAlpha = clamp(alphaWeight * (0.86 + 0.14 * twinkle) * spineCalm * depthFadeGalaxy * mix(1.0, 0.80, localT), 0.14, 0.96);

    float dist = max(1.4, -mvPos.z);
    // Slightly refine point size in Bloom so 40k grains stay gem-like & crisp instead of chalky/misty!
    float bloomSizeBoost = mix(1.0, 0.76, localT) * (1.0 + awakenGlow * 0.14);
    float ptSize = aSize * (uPointScale / dist) * (0.95 + 0.09 * twinkle + uAudioBoost * 0.10) * bloomSizeBoost;
    gl_PointSize = clamp(ptSize, 1.35, 34.0);
  }
`;

const STARDUST_ROOT_DEPOSIT_FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;
  uniform float uDirectSrgb;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vLocalT;

  void main() {
    vec2 p = (gl_PointCoord - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;

    // Delicate, airy snow-settled pale champagne & warm-white stardust specks (zero opaque sand pile!)
    float core = exp(-r * r * mix(7.4, 12.0, vLocalT));
    float halo = exp(-r * r * mix(2.8, 4.4, vLocalT)) * mix(0.28, 0.14, vLocalT);
    float mask = clamp(core + halo, 0.0, 1.0) * smoothstep(1.0, 0.34, r);
    float alpha = clamp(mask * vAlpha * uOpacity * mix(1.0, 0.38, vLocalT), 0.0, 0.56);
    if (alpha < 0.004) discard;

    // Restrained crystalline pale champagne-ivory ceiling (warms gently in Bloom so zero chalky sky specks!)
    vec3 ceiling = mix(vec3(0.86, 0.81, 0.70), vec3(0.96, 0.84, 0.62), vLocalT);
    vec3 col = min(vColor * (0.92 + 0.12 * core), ceiling);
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
  varying float vLocalT;

  void main() {
    vec2 p = (gl_PointCoord - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;

    // Quiet: soft silky inner volume; Bloom: tightens into crisp, low-haze warm champagne stardust!
    float core = exp(-r * r * mix(4.4, 13.5, vLocalT));
    float veil = exp(-r * r * mix(2.1, 5.0, vLocalT)) * mix(0.34, 0.09, vLocalT);
    float mask = clamp(core + veil, 0.0, 1.0) * smoothstep(1.0, 0.28, r);
    float alpha = clamp(mask * vAlpha * uOpacity * mix(1.0, 0.30, vLocalT), 0.0, 0.56);
    if (alpha < 0.004) discard;

    // Clean luminous champagne-ivory ceiling in Quiet -> rich warm champagne gold in Bloom (zero grey fog!)
    vec3 ceiling = mix(vec3(0.95, 0.93, 0.88), vec3(1.0, 0.89, 0.66), vLocalT);
    vec3 col = min(vColor * (0.94 + 0.14 * core), ceiling);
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
  varying float vLocalT;

  void main() {
    vec2 p = (gl_PointCoord - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;

    float core = exp(-r * r * (uCoreSharpness * mix(1.0, 1.58, vLocalT)));
    float halo = exp(-r * r * (uGlowSoftness * mix(1.0, 1.45, vLocalT))) * (uHaloWeight * mix(1.0, 0.62, vLocalT));
    float edgeFade = smoothstep(1.0, 0.36, r);
    float mask = clamp(core + halo, 0.0, 1.0) * edgeFade;
    float alpha = clamp(mask * vAlpha * uOpacity * mix(1.0, 0.78, vLocalT), 0.0, 0.90);
    if (alpha < 0.004) discard;

    // Crystal-clear champagne & warm-white ceiling in Quiet -> luminous golden champagne pinpoints in Bloom!
    vec3 ceiling = mix(vec3(0.96, 0.94, 0.90), vec3(1.0, 0.91, 0.70), vLocalT);
    vec3 grainCol = min(vColor * (0.94 + 0.16 * core), ceiling);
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

  ${STARDUST_GPU_CHOREO_GLSL}

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float radialDist = length(position.xz);
    vec3 pos;
    float localT;
    float awakenGlow;
    float spineCalm;
    computeStardustBloomMotion(
      position,
      radialDist,
      aPhase,
      uTime,
      uSwayAmp,
      0.88,
      0.70,
      pos,
      localT,
      awakenGlow,
      spineCalm
    );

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
    float finalShade = mix(sideShade, uBloomLumBoost, localT);

    float depthFadeGalaxy = mix(1.0, clamp(1.22 - (-mvPos.z - 10.0) * 0.038, 0.46, 1.15), uGalaxy);
    float lum = aBrightness * twinkle * finalShade * (1.0 + uAudioBoost * 0.18 + awakenGlow * 0.34) * spineCalm * depthFadeGalaxy;
    vec3 bloomSparkleGold = mix(vec3(1.0), vec3(1.10, 0.95, 0.72), localT);
    vColor = aColor * lum * bloomSparkleGold;
    vAlpha = clamp((0.60 + 0.40 * twinkle) * spineCalm, 0.0, 1.0);

    float dist = max(1.4, -mvPos.z);
    float bloomSizeBoost = mix(1.0, 0.95, localT) * (1.0 + awakenGlow * 0.18);
    float ptSize = aSize * (uPointScale / dist) * (0.90 + 0.16 * twinkle + uAudioBoost * 0.12) * bloomSizeBoost;
    gl_PointSize = clamp(ptSize, 1.15, 36.0);
  }
`;

const STARDUST_DRIFT_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute vec3 aColor;
  attribute float aPhase;
  attribute float aSpeed;
  attribute float aBrightness;
  attribute float aBackDim;
  attribute vec4 aDriftMeta; // x: baseR, y: baseAngle, z: baseH, w: riseSpeed
  attribute float aDriftSpeed;

  uniform float uTime;
  uniform float uPointScale;
  uniform float uTwinkleAmp;
  uniform float uAudioBoost;
  uniform float uBloom;
  uniform float uBloomLumBoost;
  uniform float uGalaxyScaleXZ;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float h = 0.12 + mod(aDriftMeta.z - 0.12 + uTime * aDriftMeta.w, 0.82);
    float ang = aDriftMeta.y + uTime * aDriftSpeed;
    float expand = mix(1.0, 1.22 * uGalaxyScaleXZ, uBloom);
    float r = aDriftMeta.x * mix(1.0, 0.58, h * 0.65) * expand;
    vec3 pos = vec3(
      cos(ang) * r,
      -6.57 + h * 13.5 + sin(uTime * 0.9 + aPhase) * 0.10,
      sin(ang) * r
    );

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float wave = sin(uTime * aSpeed + aPhase);
    float twinkle = (1.0 - uTwinkleAmp) + uTwinkleAmp * (0.5 + 0.5 * wave);
    float lum = aBrightness * twinkle * mix(1.0, uBloomLumBoost, uBloom) * (1.0 + uAudioBoost * 0.16);
    vColor = aColor * lum;
    vAlpha = clamp(0.60 + 0.40 * twinkle, 0.0, 1.0);

    float dist = max(1.4, -mvPos.z);
    float ptSize = aSize * (uPointScale / dist) * (0.90 + 0.16 * twinkle);
    gl_PointSize = clamp(ptSize, 1.15, 36.0);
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
  orbitVec: Float32Array; // vec4: radius, angle0, speed, bandY
  orbitMeta: Float32Array; // vec4: releaseOrder, spiralCurl, swirlSign, armWaveAmp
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
    orbitVec: new Float32Array(count * 4),
    orbitMeta: new Float32Array(count * 4),
    sizes: new Float32Array(count),
    colors: new Float32Array(count * 3),
    phases: new Float32Array(count),
    speeds: new Float32Array(count),
    brightness: new Float32Array(count),
    backDim: new Float32Array(count),
  };
}

/**
 * Computes organic 3D volumetric 3-arm spiral galaxy orbit parameters + branch-tip-first peel order.
 * Avoids flat Saturn rings or concentric discs via sweeping logarithmic arms, trailing comet wakes,
 * vertical tidal thickness, and differential orbital velocities.
 */
function assignOrbitParams(
  buf: StardustTreeBuffers,
  i: number,
  hNorm: number,
  theta: number,
  rnd: () => number,
  layerDelayBias = 0.0
) {
  const px = buf.positions[i * 3];
  const pz = buf.positions[i * 3 + 2];
  const envR = Math.max(0.35, sampleSmoothSpruceRadius(hNorm));
  const radialNorm = THREE.MathUtils.clamp(Math.hypot(px, pz) / envR, 0, 1);

  // Outer branch tips & upper outer crown peel FIRST (low releaseOrder ~0.0..0.28);
  // inner core & snow root follow smoothly layer by layer (0.45..0.88).
  const tipFirst = 1.0 - radialNorm;
  const topBias = (1.0 - hNorm) * 0.16;
  const releaseOrder = THREE.MathUtils.clamp(
    tipFirst * 0.54 + topBias + layerDelayBias + (rnd() - 0.5) * 0.10,
    0.0,
    0.92
  );

  // 3 sculptural sweeping champagne spiral arms (97.5%) + whisper-light confined sparkles (2.5%)
  // Strong main-vein clustering with clean dark midnight-blue valleys between arms (ordered, crystalline, never flat!)
  const isHaloWisp = rnd() < 0.025;
  const armIdx = i % 3;
  const armPhases = [0.28, 2.38, 4.47];
  const armMaxR = [7.65, 6.95, 5.85];
  const armTurns = [1.58, 1.52, 1.42];
  const armBase = armPhases[armIdx];
  const maxArmSpan = armMaxR[armIdx] - 1.54;
  let oR = 5.0;
  let oAng = 0;
  let bandY = 0;
  let armWaveAmp = 0.30;

  if (!isHaloWisp) {
    const isSpine = rnd() < 0.76;
    const rawS = Math.pow(rnd(), isSpine ? 0.90 : 0.84);
    // Natural rhythmic clumping along each spiral arm creates luminous stardust pockets & breathing intervals
    const s = THREE.MathUtils.clamp(
      rawS + 0.048 * Math.sin(rawS * 16.0 + armIdx * 2.15),
      0.0,
      1.0
    );
    const radialSpread = isSpine ? 0.15 + s * 0.32 : 0.42 + s * 0.68;
    oR = 1.54 + s * maxArmSpan + (rnd() - 0.5) * radialSpread;
    // Sleek asymmetric comet-tail wake peeling gently behind each luminous spiral ridge
    const wakeDrag = isSpine
      ? -Math.pow(rnd(), 2.15) * (0.28 + s * 0.42) + (rnd() - 0.5) * 0.09
      : -Math.pow(rnd(), 1.55) * (0.46 + s * 0.66) + (rnd() - 0.5) * 0.16;
    oAng = armBase + s * Math.PI * 2.0 * armTurns[armIdx] + wakeDrag + theta * 0.03;
    // Sculpted 3D volumetric thickness: crisp ribbon core + soft feathery 3D wake (clean dark sky gaps!)
    const thickness = isSpine ? 0.16 + s * 0.34 : 0.38 + s * 0.64;
    bandY = (rnd() - 0.5) * 2.0 * thickness * (0.64 + 0.36 * Math.abs(hNorm - 0.5) * 2.0);
    armWaveAmp = isSpine ? 0.20 + s * 0.34 : 0.26 + s * 0.42;
  } else {
    // Whisper-light confined stardust sparkles weaving softly around the spiral heart
    const s = Math.pow(rnd(), 0.85);
    oR = 1.85 + s * 5.2;
    oAng = rnd() * Math.PI * 2;
    bandY = (rnd() - 0.5) * 2.0 * (0.48 + s * 0.58);
    armWaveAmp = 0.18 + s * 0.28;
  }

  // Differential Keplerian-like drift speed: inner currents glide gracefully faster than outer spiral tails
  const rNorm = THREE.MathUtils.clamp((oR - 1.54) / 6.6, 0, 1);
  const oSpeed = THREE.MathUtils.lerp(0.22, 0.085, Math.pow(rNorm, 0.78));
  const swirlSign = 1.0; // Unified serene counterclockwise celestial drift (no chaotic colliding bands!)
  const spiralCurl = 0.45 + rnd() * 0.75;

  const vIdx = i * 4;
  buf.orbitVec[vIdx] = oR;
  buf.orbitVec[vIdx + 1] = oAng;
  buf.orbitVec[vIdx + 2] = oSpeed;
  buf.orbitVec[vIdx + 3] = bandY;

  buf.orbitMeta[vIdx] = releaseOrder;
  buf.orbitMeta[vIdx + 1] = spiralCurl;
  buf.orbitMeta[vIdx + 2] = swirlSign;
  buf.orbitMeta[vIdx + 3] = armWaveAmp;
}

function createChoreoUniforms() {
  return {
    uAwaken: { value: 0 },
    uAwakenWaveH: { value: 1 },
    uDeconstruct: { value: 0 },
    uGalaxy: { value: 0 },
    uReturnCue: { value: 0 },
    uGalaxySpin: { value: 0 },
    uGalaxyScaleXZ: { value: 1 },
    uGalaxyScaleY: { value: 1 },
    uGalaxyRollBoost: { value: 0 },
    uGalaxyCenterX: { value: GALAXY_CENTER_X },
    uGalaxyCenterYOff: { value: 0 },
  };
}

interface StardustSculptedBodyProps {
  skeleton: InvisibleSpruceSkeleton;
  calibration: OutdoorV2TreeCalibration;
  structuralCount: number;
  depositCount: number;
  profile: StardustV6Profile;
  freezeTime: number | null;
  bloomChoreoRef: MutableRefObject<OutdoorBloomChoreographyState>;
  galaxySpinRef: MutableRefObject<number>;
  audioMetricsRef: MutableRefObject<AudioMetrics>;
  color1: string;
  color2: string;
  starColor: string;
  twinkleIntensity: number;
  useBloomComposer: boolean;
  treeMode?: OutdoorV4TreeMode;
}

function StardustSculptedBody({
  skeleton,
  calibration,
  structuralCount,
  depositCount,
  profile,
  freezeTime,
  bloomChoreoRef,
  galaxySpinRef,
  audioMetricsRef,
  color1,
  color2,
  starColor,
  twinkleIntensity,
  useBloomComposer,
  treeMode = 'particle',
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
  const starCoreMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const starFlareRef = useRef<THREE.Sprite | null>(null);
  const starFlareMatRef = useRef<THREE.SpriteMaterial | null>(null);
  const galaxyStarFlareRef = useRef<THREE.Sprite | null>(null);
  const galaxyStarMatRef = useRef<THREE.SpriteMaterial | null>(null);
  const starLightRef = useRef<THREE.PointLight | null>(null);
  const tmpGalaxyCenterLocal = useMemo(() => new THREE.Vector3(), []);

  const starCoreGeo = useMemo(() => createStarCoreGeometry(), []);
  const starFlareTex = useMemo(() => createCelestialStarburstTexture(), []);
  const galaxyStarFlareTex = useMemo(() => createGalaxyCenterStarburstTexture(), []);

  useEffect(() => {
    return () => {
      starCoreGeo.dispose();
      starFlareTex.dispose();
      galaxyStarFlareTex.dispose();
    };
  }, [starCoreGeo, starFlareTex, galaxyStarFlareTex]);

  // Exact 40,000 structural partition:
  //  - 10,000 (25%) Smooth Velvety Inner Volume Core (silky non-grainy depth veiling background mountains/forest)
  //  - 18,000 (45%) Razor-Fine Sculpted Conifer Boughs (crisp layered drooping spruce contours)
  //  - 12,000 (30%) Ultra-Fine Airy Outer Sparkle Veil (delicate magical twinkling frost & stardust)
  const velvetCoreCount = Math.round(structuralCount * 0.25);
  const innerBoughCount = Math.round(structuralCount * 0.45);
  const outerSparkleCount = Math.max(1000, structuralCount - velvetCoreCount - innerBoughCount);

  const lowerVol = calibration.lowerVolumeBoost ?? 0.0;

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
      // V3 subtle lower-third volume weight (redistributes existing 40k particles to veil dark background fence naturally)
      const lowerBandFocus =
        1.0 +
        lowerVol *
          0.32 *
          THREE.MathUtils.smoothstep(b.hNorm, 0.05, 0.16) *
          (1.0 - THREE.MathUtils.smoothstep(b.hNorm, 0.36, 0.58));
      const lowerGroundBoost = 1.0 + 0.14 * (1.0 - THREE.MathUtils.smoothstep(b.hNorm, 0.03, 0.22));
      const spireBoost = 1.0 + 0.45 * THREE.MathUtils.smoothstep(b.hNorm, 0.80, 0.98);
      const w =
        Math.pow(b.length, 0.92) * midLowerFill * lowerBandFocus * lowerGroundBoost * spireBoost * clumpMul;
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
      const lowerBandFocus =
        1.0 +
        lowerVol *
          0.56 *
          THREE.MathUtils.smoothstep(tw.hNorm, 0.05, 0.15) *
          (1.0 - THREE.MathUtils.smoothstep(tw.hNorm, 0.34, 0.56));
      const lowerGroundBoost = 1.0 + 0.12 * (1.0 - THREE.MathUtils.smoothstep(tw.hNorm, 0.03, 0.22));
      const w =
        Math.pow(Math.max(0.22, tw.length), 0.88) *
        midLowerFill *
        lowerBandFocus *
        lowerGroundBoost *
        twigClumpFactor[ti];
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
  }, [skeleton, profile.boughClumpContrast, profile.midLowerFillBoost, lowerVol]);

  // --------------------------------------------------------------------------
  // Layer 0: Warm Bronze Optical Core Veil (NormalBlending, zero Bloom!)
  //   Softly absorbs background mountain/pine/fence contrast inside the stardust cone
  //   without introducing solid geometry or raising overall tree luminance.
  // --------------------------------------------------------------------------
  const depthVeilData = useMemo(() => {
    const count = lowerVol > 0 ? 540 : 240;
    const rnd = createSeededRandom(7052036);
    const buf = allocateBuffers(count);

    // Rich deep nocturnal warm-amber-pine dusk core (low luminance -> softens dark fence behind tree WITHOUT mud or bright fog!)
    const cDeepAmber = new THREE.Color(lowerVol > 0 ? '#322616' : '#6a4d28');
    const cWarmGold = new THREE.Color(lowerVol > 0 ? '#684e26' : '#9a753c');
    const tmp = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const hStart = lowerVol > 0 ? 0.065 : 0.24;
      const hSpan = lowerVol > 0 ? 0.80 : 0.68;
      // Concentrate 58% inside the lower-mid volume (0.07..0.44) right where the wooden rail fence crosses behind the tree
      const hNorm =
        lowerVol > 0 && i < count * 0.58
          ? 0.07 + Math.pow(rnd(), 0.92) * 0.36
          : hStart + Math.pow(rnd(), 0.92) * hSpan;
      const theta = rnd() * Math.PI * 2;
      const envR = sampleSmoothSpruceRadius(hNorm) * sampleOrganicConiferLobe(hNorm, theta);
      const r = envR * Math.pow(rnd(), 0.58) * (lowerVol > 0 ? 0.76 : 0.62);
      const tx = Math.cos(theta) * r;
      const ty = TREE_BOTTOM_Y + hNorm * TREE_HEIGHT + (rnd() - 0.5) * 0.26;
      const tz = Math.sin(theta) * r;

      buf.positions[i * 3] = tx;
      buf.positions[i * 3 + 1] = ty;
      buf.positions[i * 3 + 2] = tz;

      assignOrbitParams(buf, i, hNorm, theta, rnd, 0.24);

      const lowerRadiusLift =
        lowerVol > 0 ? THREE.MathUtils.lerp(1.42, 0.92, THREE.MathUtils.smoothstep(hNorm, 0.08, 0.54)) : 1.0;
      buf.sizes[i] = (0.64 + rnd() * 0.46) * THREE.MathUtils.lerp(1.0, 0.36, hNorm) * lowerRadiusLift;
      tmp.copy(cDeepAmber).lerp(cWarmGold, 0.20 + rnd() * 0.50);
      buf.colors[i * 3] = tmp.r;
      buf.colors[i * 3 + 1] = tmp.g;
      buf.colors[i * 3 + 2] = tmp.b;

      buf.phases[i] = rnd() * Math.PI * 2;
      buf.speeds[i] = 0.35 + rnd() * 0.5;
      buf.brightness[i] =
        lowerVol > 0
          ? THREE.MathUtils.smoothstep(hNorm, 0.05, 0.14) *
            (1.0 - 0.45 * THREE.MathUtils.smoothstep(hNorm, 0.44, 0.84))
          : THREE.MathUtils.smoothstep(hNorm, 0.24, 0.42);
      buf.backDim[i] = 0.88;
    }

    return buf;
  }, [lowerVol]);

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

      buf.positions[i * 3] = tx;
      buf.positions[i * 3 + 1] = ty;
      buf.positions[i * 3 + 2] = tz;

      assignOrbitParams(buf, i, hNorm, theta, rnd, 0.24);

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

      buf.positions[i * 3] = lx;
      buf.positions[i * 3 + 1] = ty;
      buf.positions[i * 3 + 2] = lz;

      const theta = Math.atan2(lz, lx);
      assignOrbitParams(buf, i, hNorm, theta, rnd, 0.28);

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

    // Crystal-clear luminous champagne & warm-ivory inner dust (subtle richer antique-gold core depth when lowerVol > 0)
    const cInnerChampagne = new THREE.Color(lowerVol > 0 ? '#d8ad56' : '#ecc670');
    const cChampagne = new THREE.Color(lowerVol > 0 ? '#f6d88e' : '#fce29c');
    const cWarmIvory = new THREE.Color('#fff2cf');      // crisp warm-white inner shimmer
    const cBaseChampagne = new THREE.Color(lowerVol > 0 ? '#efd186' : '#f7df9d');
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

      buf.positions[i * 3] = pt.x;
      buf.positions[i * 3 + 1] = pt.y;
      buf.positions[i * 3 + 2] = pt.z;

      assignOrbitParams(buf, i, hNorm, theta, rnd, isBaseEnergy ? 0.22 : 0.14);

      // Fine crystalline inner stardust grains (subtle lower-canopy fullness boost on V3 without raising luminance!)
      const hSizeTaper = THREE.MathUtils.lerp(1.04 + lowerVol * 0.16, 0.72, Math.pow(hNorm, 0.84));
      buf.sizes[i] = isBaseEnergy && profile.useClusteredInnerCore
        ? (0.044 + lowerVol * 0.008 + Math.pow(rnd(), 1.85) * 0.042)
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
  }, [skeleton, calibration, velvetCoreCount, samplers, profile, lowerVol]);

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

      buf.positions[i * 3] = pt.x;
      buf.positions[i * 3 + 1] = pt.y;
      buf.positions[i * 3 + 2] = pt.z;

      assignOrbitParams(buf, i, hNorm, theta, rnd, isBaseEnergy ? 0.18 : 0.0);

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

      buf.positions[i * 3] = pt.x;
      buf.positions[i * 3 + 1] = pt.y;
      buf.positions[i * 3 + 2] = pt.z;

      assignOrbitParams(buf, i, hNorm, theta, rnd, -0.10);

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

      buf.positions[i * 3] = pt.x;
      buf.positions[i * 3 + 1] = pt.y;
      buf.positions[i * 3 + 2] = pt.z;

      const theta = Math.atan2(pt.z, pt.x);
      assignOrbitParams(buf, i, hNorm, theta, rnd, -0.08);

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
  // Layer D: Tightly Contained Ambient Stardust Whisper (100% GPU Vertex Shader!)
  // --------------------------------------------------------------------------
  const driftData = useMemo(() => {
    const count = 84;
    const rnd = createSeededRandom(7402041);
    const positions = new Float32Array(count * 3);
    const driftMeta = new Float32Array(count * 4); // baseR, baseAngle, baseH, riseSpeed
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

      driftMeta[i * 4] = r;
      driftMeta[i * 4 + 1] = theta;
      driftMeta[i * 4 + 2] = hNorm;
      driftMeta[i * 4 + 3] = 0.012 + rnd() * 0.018;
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
      driftMeta,
      driftSpeed,
      sizes,
      colors,
      phases,
      speeds,
      brightness,
      backDim,
    };
  }, []);

  // Materials (All 5-stage Bloom kinematics computed 100% on GPU!)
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
          uOpacity: { value: 0.045 + lowerVol * 0.235 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
          ...createChoreoUniforms(),
        },
        vertexShader: STARDUST_VERTEX_SHADER,
        fragmentShader: WARM_DEPTH_VEIL_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.NormalBlending,
      }),
    [useBloomComposer, lowerVol]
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
          uBloomLumBoost: { value: 0.26 },
          uSwayAmp: { value: 0.014 },
          uCoreSharpness: { value: 2.8 },
          uGlowSoftness: { value: 1.55 },
          uHaloWeight: { value: 0.42 },
          uSparkRayWeight: { value: 0.0 },
          uOpacity: { value: 0.085 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
          uSrgbGain: { value: 0.58 },
          ...createChoreoUniforms(),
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
          uBloomLumBoost: { value: 1.12 },
          uSwayAmp: { value: 0.005 },
          uOpacity: { value: 0.46 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
          ...createChoreoUniforms(),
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
          uBloomLumBoost: { value: 1.18 },
          uSwayAmp: { value: 0.020 },
          uOpacity: { value: profile.velvetOpacity + lowerVol * 0.21 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
          ...createChoreoUniforms(),
        },
        vertexShader: STARDUST_INNER_CORE_VERTEX_SHADER,
        fragmentShader: STARDUST_VELVET_CORE_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.NormalBlending,
      }),
    [useBloomComposer, profile.velvetOpacity, lowerVol]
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
          uBloomLumBoost: { value: 1.24 },
          uSwayAmp: { value: 0.026 },
          uCoreSharpness: { value: 6.4 },
          uGlowSoftness: { value: 2.5 },
          uHaloWeight: { value: 0.40 },
          uOpacity: { value: Math.min(0.92, profile.boughOpacity + lowerVol * 0.05) },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
          ...createChoreoUniforms(),
        },
        vertexShader: STARDUST_INNER_CORE_VERTEX_SHADER,
        fragmentShader: STARDUST_STRUCTURAL_NORMAL_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.NormalBlending,
      }),
    [twinkleIntensity, useBloomComposer, profile.boughOpacity, lowerVol]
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
          uBloomLumBoost: { value: 1.48 },
          uSwayAmp: { value: 0.044 },
          uCoreSharpness: { value: 10.6 },
          uGlowSoftness: { value: 3.3 },
          uHaloWeight: { value: 0.34 },
          uSparkRayWeight: { value: 0.0 },
          uOpacity: { value: profile.outerSparkleOpacity },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
          uSrgbGain: { value: 1.0 },
          ...createChoreoUniforms(),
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
          uBloomLumBoost: { value: 1.58 },
          uSwayAmp: { value: 0.038 },
          uCoreSharpness: { value: 24.0 },
          uGlowSoftness: { value: 3.8 },
          uHaloWeight: { value: 0.30 },
          uSparkRayWeight: { value: 1.02 },
          uOpacity: { value: 0.95 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
          uSrgbGain: { value: 1.02 },
          ...createChoreoUniforms(),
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
          uBloomLumBoost: { value: 1.18 },
          uGalaxyScaleXZ: { value: 1.0 },
          uCoreSharpness: { value: 7.2 },
          uGlowSoftness: { value: 2.5 },
          uHaloWeight: { value: 0.34 },
          uSparkRayWeight: { value: 0.0 },
          uOpacity: { value: 0.44 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
          uSrgbGain: { value: 0.76 },
        },
        vertexShader: STARDUST_DRIFT_VERTEX_SHADER,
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

  useFrame((state, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const time = freezeTime !== null ? freezeTime : state.clock.getElapsedTime();
    const audioLevel = audioMetricsRef.current.level;
    const bass = audioMetricsRef.current.bassEnergy;
    const choreo = bloomChoreoRef.current;
    const galaxySpin = galaxySpinRef.current;

    const pr = gl.getPixelRatio();
    const fovRad =
      camera instanceof THREE.PerspectiveCamera
        ? THREE.MathUtils.degToRad(camera.fov)
        : THREE.MathUtils.degToRad(45);
    const focalPixels = (viewportSize.height * pr) / (2 * Math.tan(fovRad * 0.5));
    const isPortraitViewport = viewportSize.width / Math.max(1, viewportSize.height) < 0.85;
    // Matched pixel footprint across Desktop & Mobile so 40k particles feel equally lush on both!
    const pointScale = focalPixels * (isPortraitViewport ? 0.47 : 0.40);
    // Independent Mobile portrait composition: taller vertical spread + steeper diagonal sweep for 9:16 immersion!
    const galaxyScaleXZ = isPortraitViewport ? 0.78 : 1.0;
    const galaxyScaleY = isPortraitViewport ? 1.52 : 1.0;
    const galaxyRollBoost = isPortraitViewport ? 0.22 : 0.0;
    const galaxyCenterX = calibration.galaxyCenterX ?? GALAXY_CENTER_X;
    const galaxyCenterYOff =
      typeof calibration.galaxyCenterYOff === 'number'
        ? calibration.galaxyCenterYOff
        : isPortraitViewport
          ? 0.45
          : 0.0;

    depthVeilMat.uniforms.uTime.value = time;
    depthVeilMat.uniforms.uPointScale.value = pointScale;
    depthVeilMat.uniforms.uBloom.value = choreo.wDeconstruct;
    depthVeilMat.uniforms.uAwaken.value = choreo.wAwaken;
    depthVeilMat.uniforms.uAwakenWaveH.value = choreo.awakenWaveH;
    depthVeilMat.uniforms.uDeconstruct.value = choreo.wDeconstruct;
    depthVeilMat.uniforms.uGalaxy.value = choreo.wGalaxy;
    depthVeilMat.uniforms.uReturnCue.value = choreo.returnCue * Math.sin(choreo.u * Math.PI);
    depthVeilMat.uniforms.uGalaxySpin.value = galaxySpin;
    depthVeilMat.uniforms.uGalaxyScaleXZ.value = galaxyScaleXZ;
    depthVeilMat.uniforms.uGalaxyScaleY.value = galaxyScaleY;
    depthVeilMat.uniforms.uGalaxyRollBoost.value = galaxyRollBoost;
    depthVeilMat.uniforms.uGalaxyCenterX.value = galaxyCenterX;
    depthVeilMat.uniforms.uGalaxyCenterYOff.value = galaxyCenterYOff;
    depthVeilMat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;

    // Outdoor V4 treeMode coordination:
    // - 'particle' (default): 100% untouched V6-B pure particle tree
    // - 'image'             : hides all Quiet particle layers; seamlessly takes over during Bloom Stage 1+
    // - 'hybrid'            : suppresses dense opaque hologram core so real spruce needles lead Quiet state,
    //                         retaining restrained fairy dust/glints/snow-deposit, and ramps full 40K back in Bloom!
    const isParticleMode = treeMode === 'particle';
    const isHybridMode = treeMode === 'hybrid';
    const bloomTakeover = isParticleMode ? 1.0 : THREE.MathUtils.smoothstep(choreo.u, 0.04, 0.32);

    const baseDepthVeilOp = 0.045 + lowerVol * 0.235;
    const baseVelvetOp = profile.velvetOpacity + lowerVol * 0.21;
    const baseBoughOp = Math.min(0.92, profile.boughOpacity + lowerVol * 0.05);

    const coreScale = isParticleMode ? 1.0 : bloomTakeover;
    // Outdoor V4.1: restrain base micro-stardust on open clean snow in Hybrid Quiet so snow & warm bounce stay crisp
    const rootScale = isParticleMode ? 1.0 : isHybridMode ? THREE.MathUtils.lerp(0.24, 1.0, bloomTakeover) : bloomTakeover;
    const outerScale = isParticleMode ? 1.0 : isHybridMode ? THREE.MathUtils.lerp(0.06, 1.0, bloomTakeover) : bloomTakeover;
    const glintScale = isParticleMode ? 1.0 : isHybridMode ? THREE.MathUtils.lerp(0.18, 1.0, bloomTakeover) : bloomTakeover;
    const driftScale = isParticleMode ? 1.0 : isHybridMode ? THREE.MathUtils.lerp(0.72, 1.0, bloomTakeover) : bloomTakeover;

    depthVeilMat.uniforms.uOpacity.value = baseDepthVeilOp * coreScale;
    coreMistMat.uniforms.uOpacity.value = 0.085 * coreScale;
    velvetCoreMat.uniforms.uOpacity.value = baseVelvetOp * coreScale;
    innerBoughsMat.uniforms.uOpacity.value = baseBoughOp * coreScale;
    rootDepositMat.uniforms.uOpacity.value = 0.46 * rootScale;
    outerSparkleMat.uniforms.uOpacity.value = profile.outerSparkleOpacity * outerScale;
    highlightMat.uniforms.uOpacity.value = 0.95 * glintScale;
    driftMat.uniforms.uOpacity.value = 0.44 * driftScale;

    if (depthVeilRef.current) depthVeilRef.current.visible = choreo.wDeconstruct < 0.48 && coreScale > 0.005;
    if (coreMistRef.current) coreMistRef.current.visible = coreScale > 0.005;
    if (velvetCoreRef.current) velvetCoreRef.current.visible = coreScale > 0.005;
    if (innerBoughsRef.current) innerBoughsRef.current.visible = coreScale > 0.005;
    if (rootDepositRef.current) rootDepositRef.current.visible = rootScale > 0.005;
    if (outerSparkleRef.current) outerSparkleRef.current.visible = outerScale > 0.005;
    if (highlightRef.current) highlightRef.current.visible = glintScale > 0.005;
    if (driftRef.current) driftRef.current.visible = driftScale > 0.005;

    const returnEnv = choreo.returnCue * Math.sin(choreo.u * Math.PI);
    for (const mat of [coreMistMat, rootDepositMat, velvetCoreMat, innerBoughsMat, outerSparkleMat, highlightMat]) {
      mat.uniforms.uTime.value = time;
      mat.uniforms.uPointScale.value = pointScale;
      mat.uniforms.uAudioBoost.value = audioLevel + bass * 0.45;
      mat.uniforms.uBloom.value = choreo.wDeconstruct;
      mat.uniforms.uAwaken.value = choreo.wAwaken;
      mat.uniforms.uAwakenWaveH.value = choreo.awakenWaveH;
      mat.uniforms.uDeconstruct.value = choreo.wDeconstruct;
      mat.uniforms.uGalaxy.value = choreo.wGalaxy;
      mat.uniforms.uReturnCue.value = returnEnv;
      mat.uniforms.uGalaxySpin.value = galaxySpin;
      mat.uniforms.uGalaxyScaleXZ.value = galaxyScaleXZ;
      mat.uniforms.uGalaxyScaleY.value = galaxyScaleY;
      mat.uniforms.uGalaxyRollBoost.value = galaxyRollBoost;
      mat.uniforms.uGalaxyCenterX.value = galaxyCenterX;
      mat.uniforms.uGalaxyCenterYOff.value = galaxyCenterYOff;
      mat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;
    }

    driftMat.uniforms.uTime.value = time;
    driftMat.uniforms.uPointScale.value = pointScale;
    driftMat.uniforms.uAudioBoost.value = audioLevel + bass * 0.45;
    driftMat.uniforms.uBloom.value = choreo.wGalaxy;
    driftMat.uniforms.uGalaxyScaleXZ.value = galaxyScaleXZ;
    driftMat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;

    // 8-Point Celestial Starburst: Stage 1 awakening flare -> Stage 2 lift -> Stage 3/4 razor-sharp 8-point heart -> Stage 5 return
    projectCameraGalaxyToTreeLocal(
      0,
      0,
      0,
      tmpGalaxyCenterLocal,
      galaxyScaleXZ,
      galaxyRollBoost,
      galaxyCenterYOff,
      galaxyCenterX
    );
    const targetStarX = THREE.MathUtils.lerp(0, tmpGalaxyCenterLocal.x, choreo.starCenterT);
    const targetStarY =
      THREE.MathUtils.lerp(TREE_TOP_Y + 0.28, tmpGalaxyCenterLocal.y, choreo.starCenterT) + choreo.starLiftY;
    const targetStarZ = THREE.MathUtils.lerp(0, tmpGalaxyCenterLocal.z, choreo.starCenterT);
    const breathWave = Math.sin(time * 1.55);

    if (starCoreRef.current) {
      starCoreRef.current.visible = bloomTakeover > 0.01;
      if (freezeTime !== null || choreo.stageOverride !== null) {
        starCoreRef.current.rotation.y = time * 0.65;
        starCoreRef.current.position.set(targetStarX, targetStarY, targetStarZ);
      } else {
        starCoreRef.current.rotation.y += delta * 0.65;
        const starLerp = Math.min(1, delta * 7.5);
        starCoreRef.current.position.x += (targetStarX - starCoreRef.current.position.x) * starLerp;
        starCoreRef.current.position.y += (targetStarY - starCoreRef.current.position.y) * starLerp;
        starCoreRef.current.position.z += (targetStarZ - starCoreRef.current.position.z) * starLerp;
      }
      const awakenBoost = 1.0 + choreo.wAwaken * 0.22;
      // Keep 3D octahedron gem compact & below HDR bloom blowout threshold in Galaxy so 8 sharp points shine cleanly!
      const galaxyPresence = THREE.MathUtils.lerp(1.0, 0.56 + 0.05 * breathWave, choreo.wGalaxy);
      const s = (0.94 + Math.sin(time * 2.2) * 0.06 + bass * 0.16) * awakenBoost * galaxyPresence * bloomTakeover;
      starCoreRef.current.scale.setScalar(s);
      if (starCoreMatRef.current) {
        const quietEmissive = useBloomComposer ? 2.35 : 1.68;
        starCoreMatRef.current.emissiveIntensity = THREE.MathUtils.lerp(quietEmissive, 0.88, choreo.wGalaxy);
      }
    }
    const curStarPos = starCoreRef.current?.position;
    const sx = curStarPos ? curStarPos.x : targetStarX;
    const sy = curStarPos ? curStarPos.y : targetStarY;
    const sz = curStarPos ? curStarPos.z : targetStarZ;

    if (starFlareRef.current) {
      starFlareRef.current.visible = bloomTakeover > 0.01;
      starFlareRef.current.position.set(sx, sy, sz);
      const awakenFlare = 1.0 + choreo.wAwaken * 0.26;
      const flareScale = (5.35 + 0.30 * Math.sin(time * 2.1) + bass * 0.50) * awakenFlare;
      starFlareRef.current.scale.setScalar(flareScale);
      if (starFlareMatRef.current) {
        // Complete clean handoff from V6-B tree topper flare -> sculpted 8-point Bethlehem star (zero round white orb!)
        starFlareMatRef.current.opacity =
          THREE.MathUtils.lerp(
            0.95,
            0.0,
            THREE.MathUtils.smoothstep(choreo.wGalaxy, 0.04, 0.62)
          ) * bloomTakeover;
      }
    }
    if (galaxyStarFlareRef.current && galaxyStarMatRef.current) {
      const galStarOp = THREE.MathUtils.smoothstep(choreo.wGalaxy, 0.04, 0.78);
      galaxyStarFlareRef.current.visible = galStarOp > 0.004;
      galaxyStarFlareRef.current.position.set(sx, sy, sz);
      const baseGalSize = isPortraitViewport ? 5.8 : 7.2;
      const breathScale = 1.0 + 0.075 * breathWave + bass * 0.12;
      galaxyStarFlareRef.current.scale.setScalar(baseGalSize * THREE.MathUtils.lerp(0.68, 1.0, galStarOp) * breathScale);
      galaxyStarMatRef.current.opacity = galStarOp * (0.94 + 0.06 * (0.5 + 0.5 * breathWave));
    }
    if (starLightRef.current) {
      starLightRef.current.position.set(sx, sy + 0.15, sz);
      starLightRef.current.intensity =
        (9.8 + Math.sin(time * 2.3) * 1.5 + bass * 5.5) * (1.0 + choreo.wAwaken * 0.35 + choreo.wGalaxy * 0.28);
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
          ref={starCoreMatRef}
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
          ref={starFlareMatRef}
          map={starFlareTex}
          color="#fff9ea"
          transparent
          opacity={0.95}
          depthWrite={false}
          depthTest
          blending={THREE.AdditiveBlending}
        />
      </sprite>

      {/* Bloom-Exclusive Sculpted 8-Point Bethlehem Star Centerpiece (0 opacity in Quiet -> zero V6-B regression!) */}
      <sprite
        ref={galaxyStarFlareRef}
        position={[0, TREE_TOP_Y + 0.28, 0]}
        scale={7.3}
        visible={false}
        renderOrder={8}
      >
        <spriteMaterial
          ref={galaxyStarMatRef}
          map={galaxyStarFlareTex}
          color="#fff6dc"
          transparent
          opacity={0}
          depthWrite={false}
          depthTest
          blending={THREE.AdditiveBlending}
        />
      </sprite>

      {/* Layer 0: Sky-Zone Warm Bronze Optical Core Veil (suppresses mountain/pine bleed-through) */}
      <points ref={depthVeilRef} material={depthVeilMat} renderOrder={4} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[depthVeilData.positions, 3]} />
          <bufferAttribute attach="attributes-aOrbitVec" args={[depthVeilData.orbitVec, 4]} />
          <bufferAttribute attach="attributes-aOrbitMeta" args={[depthVeilData.orbitMeta, 4]} />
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
          <bufferAttribute attach="attributes-aOrbitVec" args={[coreMistData.orbitVec, 4]} />
          <bufferAttribute attach="attributes-aOrbitMeta" args={[coreMistData.orbitMeta, 4]} />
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
            <bufferAttribute attach="attributes-aOrbitVec" args={[rootDepositData.orbitVec, 4]} />
            <bufferAttribute attach="attributes-aOrbitMeta" args={[rootDepositData.orbitMeta, 4]} />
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
          <bufferAttribute attach="attributes-aOrbitVec" args={[velvetCoreData.orbitVec, 4]} />
          <bufferAttribute attach="attributes-aOrbitMeta" args={[velvetCoreData.orbitMeta, 4]} />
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
          <bufferAttribute attach="attributes-aOrbitVec" args={[innerBoughData.orbitVec, 4]} />
          <bufferAttribute attach="attributes-aOrbitMeta" args={[innerBoughData.orbitMeta, 4]} />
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
          <bufferAttribute attach="attributes-aOrbitVec" args={[outerSparkleData.orbitVec, 4]} />
          <bufferAttribute attach="attributes-aOrbitMeta" args={[outerSparkleData.orbitMeta, 4]} />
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
          <bufferAttribute attach="attributes-aOrbitVec" args={[highlightData.orbitVec, 4]} />
          <bufferAttribute attach="attributes-aOrbitMeta" args={[highlightData.orbitMeta, 4]} />
          <bufferAttribute attach="attributes-aSize" args={[highlightData.sizes, 1]} />
          <bufferAttribute attach="attributes-aColor" args={[highlightData.colors, 3]} />
          <bufferAttribute attach="attributes-aPhase" args={[highlightData.phases, 1]} />
          <bufferAttribute attach="attributes-aSpeed" args={[highlightData.speeds, 1]} />
          <bufferAttribute attach="attributes-aBrightness" args={[highlightData.brightness, 1]} />
          <bufferAttribute attach="attributes-aBackDim" args={[highlightData.backDim, 1]} />
        </bufferGeometry>
      </points>

      {/* Layer D: Tightly Contained Ambient Aura Whisper (100% GPU Vertex Shader) */}
      <points ref={driftRef} material={driftMat} renderOrder={7} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[driftData.positions, 3]} />
          <bufferAttribute attach="attributes-aDriftMeta" args={[driftData.driftMeta, 4]} />
          <bufferAttribute attach="attributes-aDriftSpeed" args={[driftData.driftSpeed, 1]} />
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
  strandIndex: number,
  calibration: OutdoorV2TreeCalibration,
  segs = 180
): THREE.BufferGeometry {
  const positions: number[] = [];
  const galaxyPolar: number[] = []; // vec4: r, angle0, speed, bandY
  const ribbonEdge: number[] = [];  // vec3: halfW, edgeSign (-1/+1), heightNorm
  const uvs: number[] = [];
  const indices: number[] = [];

  // Target 3D tilted galaxy main-vein parameters aligned directly with the 3 contracted spiral stardust arms
  const veinConfigs = [
    { r0: 1.52, r1: 7.65, turns: 1.58, phase: 0.28, speed: 0.14, waveAmp: 0.40, yBias: -0.06 },
    { r0: 1.62, r1: 6.95, turns: 1.52, phase: 2.38, speed: 0.155, waveAmp: 0.44, yBias: 0.12 },
    { r0: 1.42, r1: 5.85, turns: 1.42, phase: 4.47, speed: 0.18, waveAmp: 0.32, yBias: 0.04 },
  ];
  const vc = veinConfigs[strandIndex % veinConfigs.length];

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

    // Sweeping spiral galaxy main vein polar target (smooth u=0 inner -> u=1 outer or reverse)
    const galU = 1.0 - u; // apex u=1 flows to inner galaxy heart, base u=0 sweeps to outer arm!
    const galR = THREE.MathUtils.lerp(vc.r0, vc.r1, Math.pow(galU, 0.90));
    const galAng0 = vc.phase + galU * vc.turns * Math.PI * 2;
    const galBandY = vc.yBias + Math.sin(galU * Math.PI * 2.4 + strandIndex * 1.4) * vc.waveAmp;
    const galHalfW = THREE.MathUtils.lerp(0.11, 0.24, Math.sin(u * Math.PI));

    galaxyPolar.push(galR, galAng0, vc.speed, galBandY);
    galaxyPolar.push(galR, galAng0, vc.speed, galBandY);
    ribbonEdge.push(galHalfW, -1.0, hNorm);
    ribbonEdge.push(galHalfW, 1.0, hNorm);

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
  geo.setAttribute('aGalaxyPolar', new THREE.Float32BufferAttribute(galaxyPolar, 4));
  geo.setAttribute('aRibbonEdge', new THREE.Float32BufferAttribute(ribbonEdge, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

interface StardustLightStreamsProps {
  calibration: OutdoorV2TreeCalibration;
  profile: StardustV6Profile;
  freezeTime: number | null;
  bloomChoreoRef: MutableRefObject<OutdoorBloomChoreographyState>;
  galaxySpinRef: MutableRefObject<number>;
  audioMetricsRef: MutableRefObject<AudioMetrics>;
  colors: [string, string, string];
  flowSpeed: number;
  useBloomComposer: boolean;
  treeMode?: OutdoorV4TreeMode;
}

function StardustLightStreams({
  calibration,
  profile,
  freezeTime,
  bloomChoreoRef,
  galaxySpinRef,
  audioMetricsRef,
  colors,
  flowSpeed,
  useBloomComposer,
  treeMode = 'particle',
}: StardustLightStreamsProps) {
  const { gl, camera, size: viewportSize } = useThree();
  const ptsRef = useRef<THREE.Points | null>(null);
  const meshGroupRef = useRef<THREE.Group | null>(null);

  const ribbons = useMemo(() => buildRibbonStrands(profile), [profile]);

  const streamGeos = useMemo(
    () => ribbons.map((st, sIdx) => buildGossamerRibbonGeometry(st, sIdx, calibration, 180)),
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
          uAwaken: { value: 0 },
          uAwakenWaveH: { value: 1 },
          uRibbonGalaxyT: { value: 0 },
          uReturnCue: { value: 0 },
          uGalaxySpin: { value: 0 },
          uGalaxyScaleXZ: { value: 1 },
          uGalaxyScaleY: { value: 1 },
          uGalaxyRollBoost: { value: 0 },
          uGalaxyCenterX: { value: GALAXY_CENTER_X },
          uGalaxyCenterYOff: { value: 0 },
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
          attribute vec4 aGalaxyPolar; // r, ang0, speed, bandY
          attribute vec3 aRibbonEdge;  // galHalfW, edgeSign, heightNorm

          uniform float uTime;
          uniform float uRibbonGalaxyT;
          uniform float uReturnCue;
          uniform float uGalaxySpin;
          uniform float uGalaxyScaleXZ;
          uniform float uGalaxyScaleY;
          uniform float uGalaxyRollBoost;
          uniform float uGalaxyCenterX;
          uniform float uGalaxyCenterYOff;

          varying vec2 vUv;
          varying vec3 vWorldPos;
          varying vec3 vAxisPos;
          varying float vHeightNorm;

          vec3 projectGalaxyToLocal(vec3 g) {
            float roll = 0.245 + uGalaxyRollBoost;
            float cosR = cos(roll);
            float sinR = sin(roll);
            const float COS_P = 0.930508;
            const float SIN_P = 0.366273;
            const float INV_SQRT2 = 0.70710678;

            float x1 = g.x * cosR - g.y * sinR + uGalaxyCenterX * uGalaxyScaleXZ;
            float y1 = g.x * sinR + g.y * cosR;
            float y2 = y1 * COS_P - g.z * SIN_P;
            float z2 = y1 * SIN_P + g.z * COS_P;
            return vec3(INV_SQRT2 * (x1 + z2), y2 + 0.18 + uGalaxyCenterYOff, INV_SQRT2 * (-x1 + z2));
          }

          void main() {
            vUv = uv;
            vHeightNorm = aRibbonEdge.z;

            vec3 pos = position;
            if (uRibbonGalaxyT > 0.0001) {
              float ang = aGalaxyPolar.y + uTime * aGalaxyPolar.z + uGalaxySpin;
              float r = aGalaxyPolar.x * (1.0 + 0.042 * sin(ang * 2.0 - uTime * 0.30));
              float gx = cos(ang) * r * uGalaxyScaleXZ * 1.16;
              float gz = sin(ang) * r * uGalaxyScaleXZ * 0.86;
              float tidal = sin(ang * 2.0 - uTime * 0.40) * 0.34;
              float gy = (aGalaxyPolar.w + tidal) * uGalaxyScaleY;

              // Ribbon edge ribbon width aligned vertically + subtly radially in galaxy plane
              float hw = aRibbonEdge.x * aRibbonEdge.y;
              vec3 gPt = vec3(gx + cos(ang) * hw * 0.35, gy + hw, gz + sin(ang) * hw * 0.35);
              vec3 galPos = projectGalaxyToLocal(gPt);

              // Smooth staggered flow along ribbon length so outer coils peel smoothly into galaxy veins
              float segDelay = mix((1.0 - uv.x) * 0.22, uv.x * 0.22, uReturnCue);
              float tSeg = smoothstep(segDelay, min(1.0, segDelay + 0.78), uRibbonGalaxyT);
              vec3 blended = mix(position, galPos, tSeg);
              float arcSin = sin(tSeg * 3.14159265);
              float twist = arcSin * 1.05 * mix(1.0, -0.78, uReturnCue);
              float cs = cos(twist);
              float sn = sin(twist);
              pos = vec3(
                blended.x * cs - blended.z * sn,
                max(-6.45, blended.y + arcSin * 0.35),
                blended.x * sn + blended.z * cs
              );
            }

            vec4 wp = modelMatrix * vec4(pos, 1.0);
            vWorldPos = wp.xyz;
            vAxisPos = (modelMatrix * vec4(0.0, pos.y, 0.0, 1.0)).xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform vec3 uColor;
          uniform float uBloom;
          uniform float uAwaken;
          uniform float uAwakenWaveH;
          uniform float uRibbonGalaxyT;
          uniform float uGapFreq;
          uniform float uSeed;
          uniform float uLumScale;
          uniform float uFlowSpeed;
          uniform float uEntryFade;
          uniform float uDirectSrgb;

          varying vec2 vUv;
          varying vec3 vWorldPos;
          varying vec3 vAxisPos;
          varying float vHeightNorm;

          void main() {
            float u = vUv.x;
            float v = abs(vUv.y - 0.5) * 2.0;

            // Luminous sparkling champagne-ivory silk ribbon -> gossamer stardust galaxy main vein
            float coreExp = mix(4.4, 3.2, uRibbonGalaxyT);
            float softCore = exp(-v * v * coreExp) * mix(0.68, 0.44, uRibbonGalaxyT);
            float veil = exp(-v * v * mix(1.50, 1.35, uRibbonGalaxyT)) * mix(0.38, 0.46, uRibbonGalaxyT);
            float grain = 0.74 + 0.26 * sin(u * 150.0 - uTime * uFlowSpeed * 3.4 + v * 6.0);
            float crossMask = (softCore + veil) * smoothstep(1.0, 0.16, v) * grain;

            float gapWave = sin(u * 3.14159 * uGapFreq + uSeed) * 0.64
                          + cos(u * 3.14159 * (uGapFreq * 1.7) - uSeed * 0.8) * 0.36;
            float continuity = mix(smoothstep(-0.38, 0.20, gapWave), 0.18 + 0.82 * smoothstep(-0.42, 0.42, gapWave), uRibbonGalaxyT);

            // Graceful fade-in/out + organic broken emergence near base in tree mode; smooth feathered veins in galaxy
            float baseBreak = mix(
              smoothstep(-0.08, 0.56, sin(u * 18.0 + uSeed * 1.9) * 0.58 + cos(u * 29.0 - uSeed) * 0.42),
              1.0,
              smoothstep(0.06, 0.30, u)
            );
            float treeEnds = smoothstep(0.0, uEntryFade, u) * baseBreak * (1.0 - smoothstep(0.86, 1.0, u));
            float galaxyEnds = smoothstep(0.0, 0.14, u) * (1.0 - smoothstep(0.84, 1.0, u));
            float ends = mix(treeEnds, galaxyEnds, uRibbonGalaxyT);
            float upperAiry = mix(mix(0.98, 0.66, pow(u, 1.0)), 0.88, uRibbonGalaxyT);

            vec3 outward = normalize(vWorldPos - vAxisPos + vec3(0.0001));
            vec3 toCam = normalize(cameraPosition - vWorldPos);
            float wrapDepth = mix(
              mix(0.20, 1.0, smoothstep(-0.34, 0.46, dot(outward, toCam))),
              mix(0.46, 1.0, smoothstep(-0.50, 0.55, dot(outward, toCam))),
              uRibbonGalaxyT
            );

            // Stage 1 descending golden awakening energy wave (flows top -> bottom along ribbon!)
            float awakenWave = exp(-pow(vHeightNorm - uAwakenWaveH, 2.0) * 16.0) * uAwaken;
            float awakenTail = smoothstep(uAwakenWaveH - 0.08, uAwakenWaveH + 0.26, vHeightNorm) *
                               (1.0 - smoothstep(uAwakenWaveH + 0.26, uAwakenWaveH + 0.58, vHeightNorm)) *
                               uAwaken * 0.35;
            float awakenBoost = awakenWave + awakenTail;

            float travel = 0.64 + 0.36 * (0.5 + 0.5 * sin(uTime * uFlowSpeed - u * 10.2 + uSeed));
            float veinFlow = 0.70 + 0.30 * sin(uTime * 1.85 - u * 15.0 + uSeed * 1.7);
            float mobileVeinLift = mix(1.0, 1.48, uDirectSrgb * uRibbonGalaxyT);
            float baseOpacity = mix(0.80, 0.44 * veinFlow * mobileVeinLift, uRibbonGalaxyT);
            float alpha = crossMask * continuity * ends * upperAiry * wrapDepth * baseOpacity * (1.0 + awakenBoost * 0.65);
            if (alpha < 0.004) discard;

            vec3 galaxyWarmCol = mix(vec3(1.0), vec3(1.12, 0.96, 0.72), uRibbonGalaxyT);
            vec3 col = uColor * galaxyWarmCol * uLumScale * travel * (0.90 + 0.60 * softCore) * (1.0 + awakenBoost * 1.05);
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

    const veinConfigs = [
      { r0: 1.52, r1: 7.65, turns: 1.58, phase: 0.28, speed: 0.14, waveAmp: 0.40, yBias: -0.06 },
      { r0: 1.62, r1: 6.95, turns: 1.52, phase: 2.38, speed: 0.155, waveAmp: 0.44, yBias: 0.12 },
      { r0: 1.42, r1: 5.85, turns: 1.42, phase: 4.47, speed: 0.18, waveAmp: 0.32, yBias: 0.04 },
    ];

    let cursor = 0;
    ribbons.forEach((st, sIdx) => {
      const n = st.trailSparks;
      const seed = sIdx * 2.15 + 0.5;
      const vc = veinConfigs[sIdx % veinConfigs.length];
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

        buf.positions[cursor * 3] = tx;
        buf.positions[cursor * 3 + 1] = ty;
        buf.positions[cursor * 3 + 2] = tz;

        // Bind each ribbon trail spark directly to its host ribbon's sweeping 3D galaxy vein (GPU-driven!)
        const galU = 1.0 - u;
        const galR = THREE.MathUtils.lerp(vc.r0, vc.r1, Math.pow(galU, 0.90)) + (rnd() - 0.5) * (isWakeDrift ? 1.15 : 0.42);
        const galAng0 = vc.phase + galU * vc.turns * Math.PI * 2 - (isWakeDrift ? rnd() * 0.28 : (rnd() - 0.5) * 0.12);
        const galBandY = vc.yBias + Math.sin(galU * Math.PI * 2.4 + sIdx * 1.4) * vc.waveAmp + (rnd() - 0.5) * (isWakeDrift ? 0.85 : 0.34);

        const vIdx = cursor * 4;
        buf.orbitVec[vIdx] = galR;
        buf.orbitVec[vIdx + 1] = galAng0;
        buf.orbitVec[vIdx + 2] = vc.speed * (0.92 + rnd() * 0.16);
        buf.orbitVec[vIdx + 3] = galBandY;

        buf.orbitMeta[vIdx] = THREE.MathUtils.clamp((1.0 - u) * 0.34 + (isWakeDrift ? 0.04 : 0.14), 0, 0.72);
        buf.orbitMeta[vIdx + 1] = 0.55 + rnd() * 0.55;
        buf.orbitMeta[vIdx + 2] = 1.0;
        buf.orbitMeta[vIdx + 3] = 0.42 + galU * 0.38;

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
          uBloomLumBoost: { value: 1.54 },
          uSwayAmp: { value: 0.024 },
          uCoreSharpness: { value: 9.2 },
          uGlowSoftness: { value: 2.8 },
          uHaloWeight: { value: 0.34 },
          uSparkRayWeight: { value: 0.0 },
          uOpacity: { value: 0.86 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
          uSrgbGain: { value: 0.98 },
          ...createChoreoUniforms(),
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
    const choreo = bloomChoreoRef.current;
    const galaxySpin = galaxySpinRef.current;
    const returnEnv = choreo.returnCue * Math.sin(choreo.u * Math.PI);

    const pr = gl.getPixelRatio();
    const fovRad =
      camera instanceof THREE.PerspectiveCamera
        ? THREE.MathUtils.degToRad(camera.fov)
        : THREE.MathUtils.degToRad(45);
    const isPortraitViewport = viewportSize.width / Math.max(1, viewportSize.height) < 0.85;
    const pointScale =
      ((viewportSize.height * pr) / (2 * Math.tan(fovRad * 0.5))) * (isPortraitViewport ? 0.47 : 0.40);
    const galaxyScaleXZ = isPortraitViewport ? 0.78 : 1.0;
    const galaxyScaleY = isPortraitViewport ? 1.52 : 1.0;
    const galaxyRollBoost = isPortraitViewport ? 0.22 : 0.0;
    const galaxyCenterX = calibration.galaxyCenterX ?? GALAXY_CENTER_X;
    const galaxyCenterYOff =
      typeof calibration.galaxyCenterYOff === 'number'
        ? calibration.galaxyCenterYOff
        : isPortraitViewport
          ? 0.45
          : 0.0;

    for (const mat of streamMaterials) {
      mat.uniforms.uTime.value = time;
      mat.uniforms.uBloom.value = choreo.wDeconstruct;
      mat.uniforms.uAwaken.value = choreo.wAwaken;
      mat.uniforms.uAwakenWaveH.value = choreo.awakenWaveH;
      mat.uniforms.uRibbonGalaxyT.value = choreo.ribbonGalaxyT;
      mat.uniforms.uReturnCue.value = returnEnv;
      mat.uniforms.uGalaxySpin.value = galaxySpin;
      mat.uniforms.uGalaxyScaleXZ.value = galaxyScaleXZ;
      mat.uniforms.uGalaxyScaleY.value = galaxyScaleY;
      mat.uniforms.uGalaxyRollBoost.value = galaxyRollBoost;
      mat.uniforms.uGalaxyCenterX.value = galaxyCenterX;
      mat.uniforms.uGalaxyCenterYOff.value = galaxyCenterYOff;
      mat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;
    }

    sparkMat.uniforms.uTime.value = time;
    sparkMat.uniforms.uPointScale.value = pointScale;
    sparkMat.uniforms.uAudioBoost.value = audioLevel;
    sparkMat.uniforms.uBloom.value = choreo.wDeconstruct;
    sparkMat.uniforms.uAwaken.value = choreo.wAwaken;
    sparkMat.uniforms.uAwakenWaveH.value = choreo.awakenWaveH;
    sparkMat.uniforms.uDeconstruct.value = choreo.wDeconstruct;
    sparkMat.uniforms.uGalaxy.value = choreo.wGalaxy;
    sparkMat.uniforms.uReturnCue.value = returnEnv;
    sparkMat.uniforms.uGalaxySpin.value = galaxySpin;
    sparkMat.uniforms.uGalaxyScaleXZ.value = galaxyScaleXZ;
    sparkMat.uniforms.uGalaxyScaleY.value = galaxyScaleY;
    sparkMat.uniforms.uGalaxyRollBoost.value = galaxyRollBoost;
    sparkMat.uniforms.uGalaxyCenterX.value = galaxyCenterX;
    sparkMat.uniforms.uGalaxyCenterYOff.value = galaxyCenterYOff;
    sparkMat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;

    // In 'image'/'hybrid' Quiet mode, defer to OutdoorV4HybridSpruce's depth-occluded spiral ribbon,
    // and smoothly hand back to V6-B's sweeping galaxy ribbons as Bloom unfolds!
    const streamTakeover =
      treeMode === 'particle' ? 1.0 : THREE.MathUtils.smoothstep(choreo.u, 0.04, 0.28);
    sparkMat.uniforms.uOpacity.value = 0.86 * streamTakeover;
    if (meshGroupRef.current) meshGroupRef.current.visible = streamTakeover > 0.01;
    if (ptsRef.current) ptsRef.current.visible = streamTakeover > 0.01;
  });

  return (
    <group name="StardustLightStreams">
      <group ref={meshGroupRef}>
        {streamGeos.map((geo, idx) => (
          <mesh key={idx} geometry={geo} material={streamMaterials[idx]} renderOrder={7} frustumCulled={false} />
        ))}
      </group>
      <points ref={ptsRef} material={sparkMat} renderOrder={7} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[sparkData.positions, 3]} />
          <bufferAttribute attach="attributes-aOrbitVec" args={[sparkData.orbitVec, 4]} />
          <bufferAttribute attach="attributes-aOrbitMeta" args={[sparkData.orbitMeta, 4]} />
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
  bloomChoreoRef: MutableRefObject<OutdoorBloomChoreographyState>;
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
}

function AdaptedBaseGifts({
  calibration,
  bloomChoreoRef,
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
  const bodyMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const lidMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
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

    return curated.map((item) => {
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
      };
    });
  }, [calibration, boxColor1, boxColor2]);

  // All 8 gift boxes remain permanently nestled on the snow across all 5 Bloom stages (zero per-frame matrix churn!)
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

    if (giftBodyRef.current) {
      for (let i = 0; i < baseGifts.length; i++) {
        const g = baseGifts[i];
        const px = g.basePos.x;
        const py = g.basePos.y;
        const pz = g.basePos.z;
        const [sx, sy, sz] = g.size;

        tmpQYaw.setFromAxisAngle(upVec, g.yaw);
        tmpQFinal.copy(g.slopeQuat).multiply(tmpQYaw);
        dummy.quaternion.copy(tmpQFinal);

        // 1. Lower velvet-satin box body
        dummy.position.set(px, py - sy * 0.04, pz);
        dummy.scale.set(sx, sy * 0.88, sz);
        dummy.updateMatrix();
        giftBodyRef.current.setMatrixAt(i, dummy.matrix);

        // 2. Fitted overhanging boutique gift lid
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
          dummy.position.set(px, py + sy * 0.56, pz);
          tmpQYaw.setFromAxisAngle(upVec, g.yaw + Math.PI / 4);
          tmpQFinal.copy(g.slopeQuat).multiply(tmpQYaw);
          dummy.quaternion.copy(tmpQFinal);
          const bowS = Math.min(sx, sz) * 0.25;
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
    }
  }, [baseGifts, calibration.treeScale, dummy, tmpQYaw, tmpQFinal, upVec]);

  useFrame(() => {
    const reflect = bloomChoreoRef.current.snowStarlightReflect;
    // Gently catch overhead warm champagne galaxy reflection while remaining grounded in snow
    shadowUniforms.uOpacity.value = 0.58;
    if (bodyMatRef.current) bodyMatRef.current.emissiveIntensity = 0.07 + reflect * 0.055;
    if (lidMatRef.current) lidMatRef.current.emissiveIntensity = 0.08 + reflect * 0.075;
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
          ref={bodyMatRef}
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
          ref={lidMatRef}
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
  bloomChoreoRef: MutableRefObject<OutdoorBloomChoreographyState>;
  galaxySpinRef: MutableRefObject<number>;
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
  hideProceduralGifts?: boolean;
  treeMode?: OutdoorV4TreeMode;
}

export function OutdoorV2HybridTree({
  bloomChoreoRef,
  galaxySpinRef,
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
  hideProceduralGifts = false,
  treeMode = 'particle',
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
        bloomChoreoRef={bloomChoreoRef}
        galaxySpinRef={galaxySpinRef}
        audioMetricsRef={audioMetricsRef}
        color1={color1}
        color2={color2}
        starColor={starColor}
        twinkleIntensity={twinkleIntensity}
        useBloomComposer={useBloomComposer}
        treeMode={treeMode}
      />
      <StardustLightStreams
        calibration={calibration}
        profile={v6Profile}
        freezeTime={freezeTime}
        bloomChoreoRef={bloomChoreoRef}
        galaxySpinRef={galaxySpinRef}
        audioMetricsRef={audioMetricsRef}
        colors={garlandColors}
        flowSpeed={garlandFlowSpeed}
        useBloomComposer={useBloomComposer}
        treeMode={treeMode}
      />
      {!hideProceduralGifts && (
        <AdaptedBaseGifts
          calibration={calibration}
          bloomChoreoRef={bloomChoreoRef}
          boxColor1={boxColor1}
          boxColor2={boxColor2}
          ribbonColor={ribbonColor}
        />
      )}
    </group>
  );
}
