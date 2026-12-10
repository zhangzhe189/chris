import { useEffect, useMemo, useRef } from 'react';
import type { MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { AudioMetrics } from '../../../types';
import { TREE_BOTTOM_Y, TREE_HEIGHT, TREE_RADIUS, TREE_TOP_Y } from '../constants';
import type { OutdoorV2TreeCalibration } from './outdoorV2Shared';

/** Deterministic PRNG so the invisible spruce skeleton & stardust clusters are repeatable */
function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Optional URL override (?treeDensity=14200|25000|40000) for controlled density benchmarks */
function resolveStructuralDensity(isLite: boolean, isPortraitMobile: boolean): number {
  if (typeof window !== 'undefined') {
    const raw = new URLSearchParams(window.location.search).get('treeDensity');
    if (raw) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed >= 4000 && parsed <= 60000) {
        return Math.round(parsed);
      }
    }
  }
  if (isLite) return 9000;
  return isPortraitMobile ? 25000 : 40000;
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
  // Parent assembly rotates by -Math.PI/4 around Y:
  // wx = cx + s * (lx*cos(-45) + lz*sin(-45)) = cx + s * 0.70710678 * (lx - lz)
  // wz = cz + s * (-lx*sin(-45) + lz*cos(-45)) = cz + s * 0.70710678 * (lx + lz)
  const invSqrt2 = Math.SQRT1_2;
  const s = calibration.treeScale;
  const wx = calibration.treeCenter[0] + s * invSqrt2 * (lx - lz);
  const wz = calibration.treeCenter[2] + s * invSqrt2 * (lx + lz);
  const { a, b, c } = calibration.groundPlane;
  const wySnow = a * wx + b * wz + c;
  return (wySnow - calibration.treeCenter[1]) / s;
}

/**
 * Full-bodied, smooth alpine spruce radial envelope:
 * Generous conifer shoulders through mid-upper canopy with lush sweeping lower boughs
 * and a slender pointed crown beneath the 8-point starburst. Zero horizontal tier waves.
 */
function sampleSmoothSpruceRadius(hNorm: number): number {
  const h = THREE.MathUtils.clamp(hNorm, 0, 1);
  const bodyCurve = Math.pow(1 - h, 0.86);
  const lowerSweep = 1.0 + 0.11 * Math.pow(Math.max(0, 1 - h / 0.42), 1.6);
  const crownTaper = 1.0 - 0.13 * Math.pow(THREE.MathUtils.smoothstep(h, 0.74, 1.0), 1.4);
  return TREE_RADIUS * 1.18 * bodyCurve * lowerSweep * crownTaper;
}

// ============================================================================
// Invisible Staggered Radial Drooping Spruce Skeleton (Zero Horizontal Discs!)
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
  const rnd = createSeededRandom(20261211);
  const boughs: InvisibleRadialBough[] = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  const evalBoughPoint = (b: InvisibleRadialBough, t: number, out: THREE.Vector3) => {
    const r = t * b.length;
    const yOff =
      Math.sin(t * Math.PI * 0.52) * 0.08 * b.length -
      b.droop * Math.pow(t, 1.48) +
      b.tipLift * Math.pow(t, 3.0);
    const angle = b.theta + b.lateralCurve * t * t;
    return out.set(Math.cos(angle) * r, b.startY + yOff, Math.sin(angle) * r);
  };

  const totalBoughs = 216;
  const tmpP = new THREE.Vector3();

  for (let i = 0; i < totalBoughs; i++) {
    const u = (i + 0.5) / totalBoughs;
    const hBase = 0.045 + Math.pow(u, 0.88) * 0.92;
    const hNorm = THREE.MathUtils.clamp(hBase + (rnd() - 0.5) * 0.032, 0.04, 0.975);

    const theta = i * goldenAngle + (rnd() - 0.5) * 0.30;
    const baseR = sampleSmoothSpruceRadius(hNorm);

    const clusterMod = 0.82 + 0.34 * Math.pow(rnd(), 0.85);
    const length = Math.max(0.36, baseR * clusterMod);
    const startY = TREE_BOTTOM_Y + hNorm * TREE_HEIGHT;

    // Respect exact sloped SHARP snow surface at the outer tip of this branch so front boughs never bury!
    const tipX = Math.cos(theta) * length;
    const tipZ = Math.sin(theta) * length;
    const snowFloorAtTip = sampleLocalSnowFloorY(tipX, tipZ, calibration) + 0.14;
    const maxSafeDroop = Math.max(0.08, (startY - snowFloorAtTip) * 0.88);
    const desiredDroop =
      THREE.MathUtils.lerp(0.42, -0.14, Math.pow(hNorm, 0.86)) * length * (0.82 + rnd() * 0.34);
    const droop = desiredDroop > 0 ? Math.min(desiredDroop, maxSafeDroop) : desiredDroop;
    const tipLift = THREE.MathUtils.lerp(0.13, 0.025, hNorm) * length;
    const lateralCurve = (rnd() - 0.5) * 0.22;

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

    const pairCount = hNorm < 0.44 ? 6 : hNorm < 0.78 ? 5 : 3;
    for (let p = 0; p < pairCount; p++) {
      const bt = 0.14 + (p / Math.max(1, pairCount)) * 0.78 + (rnd() - 0.5) * 0.045;
      evalBoughPoint(bough, bt, tmpP);
      const twigSpan = length * (0.42 - bt * 0.22) * (0.78 + rnd() * 0.44);

      for (const side of [-1, 1]) {
        const fanAngle = theta + lateralCurve * bt + side * (0.42 + rnd() * 0.40);
        const endX = tmpP.x + Math.cos(fanAngle) * twigSpan;
        const endZ = tmpP.z + Math.sin(fanAngle) * twigSpan;
        const localSnowFloor = sampleLocalSnowFloorY(endX, endZ, calibration) + 0.12;
        const verticalDrape =
          (0.16 + rnd() * 0.24) * twigSpan * THREE.MathUtils.lerp(1.0, 0.25, hNorm);
        const endY = Math.max(localSnowFloor, tmpP.y - verticalDrape + (rnd() - 0.4) * 0.12);
        bough.twigs.push({
          start: tmpP.clone(),
          end: new THREE.Vector3(endX, endY, endZ),
          archY: (0.04 + rnd() * 0.08) * twigSpan,
          pendantDrop: (0.055 + rnd() * 0.095) * twigSpan * (1 - hNorm * 0.7),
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
// Crisp 8-Point Celestial Starburst Topper (Preserved!)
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

        const core = Math.exp(-r * r * 120.0) * 1.45;
        const innerGlow = Math.exp(-r * r * 28.0) * 0.55 * haloWindow;
        const outerAura = Math.exp(-r * r * 10.5) * 0.14 * haloWindow;

        const ax = Math.abs(dx);
        const ay = Math.abs(dy);
        const hSpike = Math.exp(-ay * 96.0) * Math.exp(-ax * 2.4) * 1.0 * rayWindow;
        const vSpike = Math.exp(-ax * 96.0) * Math.exp(-ay * 2.3) * 1.0 * rayWindow;
        const d1 = Math.abs(dx + dy) * 0.7071;
        const d2 = Math.abs(dx - dy) * 0.7071;
        const diagA = Math.exp(-d1 * 104.0) * Math.exp(-d2 * 4.4) * 0.62 * rayWindow;
        const diagB = Math.exp(-d2 * 104.0) * Math.exp(-d1 * 4.4) * 0.62 * rayWindow;

        const intensity = Math.min(1, core + innerGlow + outerAura + hSpike + vSpike + diagA + diagB);
        const warmth = Math.min(1, Math.pow(r, 0.8) * 1.35);

        const idx = (y * size + x) * 4;
        data[idx] = Math.round(THREE.MathUtils.lerp(255, 245, warmth));
        data[idx + 1] = Math.round(THREE.MathUtils.lerp(252, 200, warmth));
        data[idx + 2] = Math.round(THREE.MathUtils.lerp(240, 118, warmth));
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
  const geo = new THREE.OctahedronGeometry(0.24, 0);
  geo.scale(1.0, 1.35, 1.0);
  return geo;
}

// ============================================================================
// Stardust Shaders:
//  1) Luminous Alpha-Shaded NormalBlending Structural Shader ->
//     Keeps RGB strictly in the luminous warm-gold-to-ivory band (NEVER mud/soot!)
//     while modulating ALPHA by 3D volumetric depth so:
//       - Over dark midnight sky: recessed inner micro-dust naturally darkens for rich 3D volume
//       - Over bright icy-blue Gaussian snow: every grain is BRIGHTER & WARMER than the snow
//         (eliminating BOTH additive blue wash-out AND dark muddy specks!)
//       - Scales cleanly to 25k/40k grains without Bloom inflation or additive whiteout!
//  2) Additive Sparkle Shader -> Used for diamond star-glints, warm inner core shimmer & flowing ribbons!
// ============================================================================

const STARDUST_STRUCTURAL_VERTEX_SHADER = /* glsl */ `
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
    float sway = sin(uTime * 0.82 + aPhase + pos.y * 0.45) * uSwayAmp * (0.2 + radialDist * 0.13) * (1.0 - uBloom);
    pos.x += sway;
    pos.y += cos(uTime * 0.65 + aPhase) * uSwayAmp * 0.48 * (1.0 - uBloom);

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float wave = sin(uTime * aSpeed + aPhase);
    float twinkle = (1.0 - uTwinkleAmp) + uTwinkleAmp * (0.5 + 0.5 * wave);

    // Volumetric 3D depth shading: modulate opacity (vAlpha) rather than crushing RGB to dark brown!
    vec3 worldPos = (modelMatrix * vec4(pos, 1.0)).xyz;
    vec3 treeAxis = (modelMatrix * vec4(0.0, pos.y, 0.0, 1.0)).xyz;
    vec3 outward = normalize(worldPos - treeAxis + vec3(0.0001));
    vec3 toCam = normalize(cameraPosition - worldPos);
    float frontDot = dot(outward, toCam);
    float rimGlow = 1.0 + 0.24 * (1.0 - abs(frontDot));
    float sideShade = mix(aBackDim, 1.0, smoothstep(-0.55, 0.55, frontDot)) * rimGlow;
    float shadeWeight = clamp(aBrightness * sideShade * (1.0 + uAudioBoost * 0.14), 0.12, 1.25);

    // Keep structural color strictly luminous warm champagne/ivory (0.86..1.05 * base) so NO grain ever darkens bright snow!
    float colBoost = mix(0.86, 1.04, clamp(shadeWeight, 0.0, 1.0)) * (0.94 + 0.10 * twinkle);
    vColor = aColor * mix(colBoost, uBloomLumBoost, uBloom);
    // Volumetric depth lives in alpha: inner/back grains stay wispy & translucent over night sky,
    // outer cascading bough tips gleam crisply over BOTH dark sky and bright snow!
    vAlpha = clamp(shadeWeight * (0.72 + 0.28 * twinkle), 0.14, 0.94);

    float dist = max(1.4, -mvPos.z);
    float bloomSizeBoost = mix(1.0, 1.25, uBloom);
    float ptSize = aSize * (uPointScale / dist) * (0.92 + 0.14 * twinkle + uAudioBoost * 0.12) * bloomSizeBoost;
    gl_PointSize = clamp(ptSize, 1.35, 36.0);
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
    float sway = sin(uTime * 0.82 + aPhase + pos.y * 0.45) * uSwayAmp * (0.2 + radialDist * 0.13) * (1.0 - uBloom);
    pos.x += sway;
    pos.y += cos(uTime * 0.65 + aPhase) * uSwayAmp * 0.48 * (1.0 - uBloom);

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
    vAlpha = clamp(0.64 + 0.36 * twinkle, 0.0, 1.0);

    float dist = max(1.4, -mvPos.z);
    float bloomSizeBoost = mix(1.0, 1.25, uBloom);
    float ptSize = aSize * (uPointScale / dist) * (0.92 + 0.14 * twinkle + uAudioBoost * 0.12) * bloomSizeBoost;
    gl_PointSize = clamp(ptSize, 1.2, 42.0);
  }
`;

/**
 * Luminous Alpha-Shaded Normal-Blended Structural Micro-Dust Shader:
 * - Renders radiant champagne-gold stardust cleanly over BOTH dark midnight sky AND bright icy-blue snow
 * - Zero muddy brown soot specks! Zero additive blue-snow wash-out! Strictly capped below Bloom threshold!
 */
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
    float alpha = clamp(mask * vAlpha * uOpacity, 0.0, 0.92);
    if (alpha < 0.004) discard;

    // Gentle radiant center pearl lift while remaining strictly below Bloom threshold (0.98)
    vec3 grainCol = min(vColor * (0.94 + 0.14 * core), vec3(0.95, 0.91, 0.78));
    if (uDirectSrgb > 0.5) {
      // Exact linear -> sRGB encoding matches Desktop EffectComposer ACES output cleanly on Mobile!
      vec3 mapped = grainCol / (grainCol * 0.14 + vec3(0.92));
      gl_FragColor = vec4(pow(max(mapped, vec3(0.0)), vec3(1.0 / 2.2)), alpha);
    } else {
      gl_FragColor = vec4(grainCol, alpha);
      #include <colorspace_fragment>
    }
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
      float hRay = exp(-ay * 16.0) * exp(-ax * 2.8);
      float vRay = exp(-ax * 16.0) * exp(-ay * 2.8);
      rays = (hRay + vRay) * uSparkRayWeight;
    }

    float edgeFade = smoothstep(1.0, 0.45, r);
    float mask = clamp(core + halo + rays, 0.0, 1.0) * edgeFade;
    float alpha = mask * vAlpha * uOpacity;
    if (alpha < 0.004) discard;

    if (uDirectSrgb > 0.5) {
      vec3 c = vColor * uSrgbGain * vec3(1.05, 0.97, 0.83);
      float lum = max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.0001);
      float mappedLum = lum / (1.0 + lum * 0.44);
      vec3 mapped = c * (mappedLum / lum);
      gl_FragColor = vec4(pow(max(mapped, vec3(0.0)), vec3(0.64)), alpha * 0.78);
    } else {
      gl_FragColor = vec4(vColor, alpha);
      #include <colorspace_fragment>
    }
  }
`;

const WARM_DEPTH_VEIL_FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;
  uniform float uBloom;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 p = (gl_PointCoord - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;

    float cloud = exp(-r * r * 3.8) * smoothstep(1.0, 0.25, r);
    float quietVis = 1.0 - smoothstep(0.04, 0.48, uBloom);
    float alpha = cloud * vAlpha * uOpacity * quietVis;
    if (alpha < 0.003) discard;

    gl_FragColor = vec4(vColor, alpha);
    #include <colorspace_fragment>
  }
`;

// ============================================================================
// Component 1: High-Density Pure-Particle Stardust-Sculpted Spruce & Starburst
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
  bloomProgressRef: MutableRefObject<number>;
  audioMetricsRef: MutableRefObject<AudioMetrics>;
  color1: string;
  color2: string;
  starColor: string;
  twinkleIntensity: number;
  useBloomComposer: boolean;
  isLite: boolean;
}

function StardustSculptedBody({
  skeleton,
  calibration,
  structuralCount,
  bloomProgressRef,
  audioMetricsRef,
  color1,
  color2,
  starColor,
  twinkleIntensity,
  useBloomComposer,
  isLite,
}: StardustSculptedBodyProps) {
  const { gl, camera, size: viewportSize } = useThree();
  const depthVeilRef = useRef<THREE.Points | null>(null);
  const coreMistRef = useRef<THREE.Points | null>(null);
  const structureRef = useRef<THREE.Points | null>(null);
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

  // --------------------------------------------------------------------------
  // Layer 0: Sky-Zone Whisper Depth Veil (Strictly above hNorm > 0.34, NEVER over bright snow!)
  // --------------------------------------------------------------------------
  const depthVeilData = useMemo(() => {
    const count = isLite ? 90 : 160;
    const rnd = createSeededRandom(7052029);
    const buf = allocateBuffers(count);

    const cDeepAmber = new THREE.Color('#4a3115');
    const cWarmBronze = new THREE.Color('#785224');
    const tmp = new THREE.Color();
    const pt = new THREE.Vector3();
    const skyBoughs = skeleton.boughs.filter((b) => b.hNorm > 0.34);
    const { evalBoughPoint } = skeleton;

    for (let i = 0; i < count; i++) {
      const b = skyBoughs[Math.floor(rnd() * skyBoughs.length)] ?? skeleton.boughs[0];
      const u = 0.06 + rnd() * 0.52;
      evalBoughPoint(b, u, pt);
      pt.x += (rnd() - 0.5) * 0.30;
      pt.y += (rnd() - 0.5) * 0.24;
      pt.z += (rnd() - 0.5) * 0.30;

      buf.treePos[i * 3] = pt.x;
      buf.treePos[i * 3 + 1] = pt.y;
      buf.treePos[i * 3 + 2] = pt.z;
      buf.positions[i * 3] = pt.x;
      buf.positions[i * 3 + 1] = pt.y;
      buf.positions[i * 3 + 2] = pt.z;

      assignOrbitParams(buf, i, b.hNorm, b.theta, rnd);

      buf.sizes[i] = (0.48 + rnd() * 0.36) * THREE.MathUtils.lerp(0.86, 0.32, b.hNorm);
      tmp.copy(cDeepAmber).lerp(cWarmBronze, u * 0.7 + rnd() * 0.3);
      buf.colors[i * 3] = tmp.r;
      buf.colors[i * 3 + 1] = tmp.g;
      buf.colors[i * 3 + 2] = tmp.b;

      buf.phases[i] = rnd() * Math.PI * 2;
      buf.speeds[i] = 0.4 + rnd() * 0.6;
      buf.brightness[i] = THREE.MathUtils.smoothstep(b.hNorm, 0.34, 0.52);
      buf.backDim[i] = 0.85;
    }

    return buf;
  }, [skeleton, isLite]);

  // --------------------------------------------------------------------------
  // Layer A: Soft Luminous Golden Heart & Axis Shimmer (~300 gentle low-glow clouds)
  //   Gives the interior crown & lower skirt a dreamy glowing stardust core (never muddy, never overexposed!)
  // --------------------------------------------------------------------------
  const coreMistData = useMemo(() => {
    const count = isLite ? 160 : 300;
    const rnd = createSeededRandom(7102031);
    const buf = allocateBuffers(count);

    const cHoney = new THREE.Color('#e6a950');
    const cChampagne = new THREE.Color('#fae2a8');
    const tmp = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const isAxis = i < count * 0.32;
      const theta = rnd() * Math.PI * 2;
      const hNorm = isAxis ? 0.04 + Math.pow(rnd(), 0.94) * 0.88 : 0.06 + Math.pow(rnd(), 0.90) * 0.86;
      let tx = 0;
      let ty = 0;
      let tz = 0;

      if (isAxis) {
        const axisR = (0.16 + 0.42 * Math.pow(Math.max(0, 1 - hNorm / 0.28), 1.5)) * Math.sqrt(rnd());
        tx = Math.cos(theta) * axisR;
        ty = TREE_BOTTOM_Y + 0.14 + hNorm * TREE_HEIGHT;
        tz = Math.sin(theta) * axisR;
      } else {
        const envR = sampleSmoothSpruceRadius(hNorm);
        const r = envR * (0.10 + Math.pow(rnd(), 0.76) * 0.50);
        tx = Math.cos(theta) * r;
        ty = TREE_BOTTOM_Y + hNorm * TREE_HEIGHT + (rnd() - 0.5) * 0.32;
        tz = Math.sin(theta) * r;
      }

      const localSnowFloor = sampleLocalSnowFloorY(tx, tz, calibration) + 0.14;
      if (ty < localSnowFloor) ty = localSnowFloor + rnd() * 0.18;

      buf.treePos[i * 3] = tx;
      buf.treePos[i * 3 + 1] = ty;
      buf.treePos[i * 3 + 2] = tz;
      buf.positions[i * 3] = tx;
      buf.positions[i * 3 + 1] = ty;
      buf.positions[i * 3 + 2] = tz;

      assignOrbitParams(buf, i, hNorm, theta, rnd);

      buf.sizes[i] = (0.42 + rnd() * 0.36) * THREE.MathUtils.lerp(0.94, 0.42, hNorm);
      tmp.copy(cHoney).lerp(cChampagne, 0.35 + rnd() * 0.55);
      buf.colors[i * 3] = tmp.r;
      buf.colors[i * 3 + 1] = tmp.g;
      buf.colors[i * 3 + 2] = tmp.b;

      buf.phases[i] = rnd() * Math.PI * 2;
      buf.speeds[i] = 0.55 + rnd() * 0.85;
      const rootGentle = isAxis && hNorm < 0.22 ? 1.32 : 1.0;
      buf.brightness[i] = (0.105 + rnd() * 0.058) * rootGentle * THREE.MathUtils.lerp(1.0, 0.72, hNorm);
      buf.backDim[i] = 0.68;
    }

    return buf;
  }, [calibration, isLite]);

  // --------------------------------------------------------------------------
  // Layer B: 结构层 — High-Density Luminous Micro-Stardust (14.2k / 25k / 40k)
  //  - 68% Ultra-Fine Silky Micro-Dust (continuous inter-bough conifer volume, zero gaps or big dots!)
  //  - 32% Crisp Contoured Frond Grains (defines organic drooping spruce branch plumes)
  //  - Strictly luminous warm-gold-to-ivory palette with alpha-modulated 3D depth shading:
  //    glows cleanly over BOTH dark midnight sky AND bright Gaussian blue snow (zero muddy soot!)
  // --------------------------------------------------------------------------
  const structureData = useMemo(() => {
    const count = structuralCount;
    const rnd = createSeededRandom(7202035);
    const buf = allocateBuffers(count);

    // Strictly luminous, clean champagne-gold palette (linear r >= 0.88, NEVER muddy brown!)
    const cRadiantGold = new THREE.Color('#ffd369'); // vivid warm honey-gold for snow-backed lower skirt
    const cWarmGold = new THREE.Color('#f6ca70');    // rich luminous honey-gold (inner warmth)
    const cChampagne = new THREE.Color('#fce19c');   // signature champagne stardust
    const cSoftIvory = new THREE.Color('#ffefca');   // radiant pale champagne-ivory
    const cPearlWhite = new THREE.Color('#fff8e6');  // gleaming outer frond tips
    const cMoonFrost = new THREE.Color('#eef5ff');   // subtle winter frost kiss on farthest tips
    const tmp = new THREE.Color();
    const pt = new THREE.Vector3();

    const { boughs, evalBoughPoint } = skeleton;
    const allTwigs: InvisibleFrondTwig[] = [];
    for (const b of boughs) {
      for (const tw of b.twigs) allTwigs.push(tw);
    }

    // Surface-area-proportional branch weighting: lush continuous density from wide lower skirt to upper spire!
    const boughWeights: number[] = [];
    let totalBoughW = 0;
    for (const b of boughs) {
      const midUpperBoost = 1.0 + 0.24 * Math.sin(b.hNorm * Math.PI * 0.88);
      const w = Math.pow(b.length, 0.88) * midUpperBoost;
      totalBoughW += w;
      boughWeights.push(totalBoughW);
    }
    const pickWeightedBough = () => {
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

    const twigWeights: number[] = [];
    let totalTwigW = 0;
    for (const tw of allTwigs) {
      const midUpperBoost = 1.0 + 0.26 * Math.sin(tw.hNorm * Math.PI * 0.88);
      const w = Math.pow(Math.max(0.25, tw.length), 0.84) * midUpperBoost;
      totalTwigW += w;
      twigWeights.push(totalTwigW);
    }
    const pickWeightedTwig = () => {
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

    for (let i = 0; i < count; i++) {
      // 68% ultra-fine bridging micro-dust + 32% crisp contoured conifer-frond grains
      const isMicroDust = rnd() < 0.68;
      const rChoice = rnd();
      let hNorm = 0.5;
      let theta = 0;
      let radialNorm = 0.5;

      if (rChoice < 0.06) {
        // 6%: Slender luminous stardust trunk spine & root flare
        hNorm = 0.02 + Math.pow(rnd(), 0.94) * 0.96;
        theta = rnd() * Math.PI * 2;
        const rTrunk = (0.14 + 0.42 * Math.pow(Math.max(0, 1 - hNorm / 0.28), 1.5)) * Math.sqrt(rnd());
        pt.set(Math.cos(theta) * rTrunk, TREE_BOTTOM_Y + hNorm * TREE_HEIGHT, Math.sin(theta) * rTrunk);
        radialNorm = 0.22;
      } else if (rChoice < 0.16) {
        // 10%: Volumetric inner-canopy conifer bridging micro-dust (eliminates hollow sky holes!)
        const b = pickWeightedBough();
        const u = 0.16 + Math.pow(rnd(), 0.85) * 0.72;
        evalBoughPoint(b, u, pt);
        const envR = Math.max(0.25, sampleSmoothSpruceRadius(b.hNorm));
        const angJitter = (rnd() - 0.5) * 0.48;
        const cosJ = Math.cos(angJitter);
        const sinJ = Math.sin(angJitter);
        const rx = pt.x * cosJ - pt.z * sinJ;
        const rz = pt.x * sinJ + pt.z * cosJ;
        const rScale = 0.78 + rnd() * 0.26;
        pt.set(rx * rScale, pt.y + (rnd() - 0.54) * 0.42 * (1.0 - b.hNorm * 0.45), rz * rScale);
        hNorm = b.hNorm;
        theta = Math.atan2(pt.z, pt.x);
        radialNorm = THREE.MathUtils.clamp(Math.hypot(pt.x, pt.z) / envR, 0, 1);
      } else if (rChoice < 0.46) {
        // 30%: Radial curved drooping primary boughs
        const b = pickWeightedBough();
        const u = isMicroDust ? Math.pow(rnd(), 0.90) : Math.pow(rnd(), 0.76);
        evalBoughPoint(b, u, pt);
        const spreadMul = isMicroDust ? 1.44 : 0.84;
        const spread = (0.085 + 0.165 * (1 - u * 0.44)) * (0.50 + 0.50 * (1 - b.hNorm * 0.52)) * spreadMul;
        const a1 = rnd() * Math.PI * 2;
        const a2 = rnd() * Math.PI * 2;
        pt.x += Math.cos(a1) * spread * Math.sin(a2);
        pt.y += (rnd() - 0.55) * spread * 1.15;
        pt.z += Math.sin(a1) * spread * Math.sin(a2);
        hNorm = b.hNorm;
        theta = b.theta;
        radialNorm = u;
      } else {
        // 54%: Angled lateral & pendant sub-fronds (interlocking irregular spruce plumes)
        const tw = pickWeightedTwig();
        const u = isMicroDust ? Math.pow(rnd(), 0.86) : Math.pow(rnd(), 0.74);
        pt.lerpVectors(tw.start, tw.end, u);
        pt.y += Math.sin(u * Math.PI) * tw.archY - u * u * tw.pendantDrop;
        const spreadMul = isMicroDust ? 1.48 : 0.82;
        const spread = (0.068 + 0.125 * (1 - u * 0.40)) * (0.54 + 0.46 * (1 - tw.hNorm * 0.50)) * spreadMul;
        pt.x += (rnd() - 0.5) * 2.0 * spread;
        pt.y += (rnd() - 0.55) * 1.80 * spread;
        pt.z += (rnd() - 0.5) * 2.0 * spread;
        hNorm = tw.hNorm;
        theta = Math.atan2(pt.z, pt.x);
        const envR = Math.max(0.25, sampleSmoothSpruceRadius(hNorm));
        radialNorm = THREE.MathUtils.clamp(Math.hypot(pt.x, pt.z) / envR, 0, 1);
      }

      // Clamp every lower particle cleanly above the exact sloped SHARP snow surface!
      const localSnowFloor = sampleLocalSnowFloorY(pt.x, pt.z, calibration) + 0.08;
      if (pt.y < localSnowFloor) pt.y = localSnowFloor + rnd() * 0.22;

      buf.treePos[i * 3] = pt.x;
      buf.treePos[i * 3 + 1] = pt.y;
      buf.treePos[i * 3 + 2] = pt.z;
      buf.positions[i * 3] = pt.x;
      buf.positions[i * 3 + 1] = pt.y;
      buf.positions[i * 3 + 2] = pt.z;

      assignOrbitParams(buf, i, hNorm, theta, rnd);

      // 68% silky ultra-fine micro-dust (0.052..0.098) + 32% crisp frond grains (0.072..0.122)
      const hSizeBalance = THREE.MathUtils.lerp(1.04, 0.86, hNorm);
      buf.sizes[i] = isMicroDust
        ? (0.052 + Math.pow(rnd(), 1.8) * 0.046) * hSizeBalance
        : (0.072 + Math.pow(rnd(), 2.1) * 0.050) * hSizeBalance;

      // Pure luminous warm-gold -> champagne -> pearl-ivory palette (ZERO dark muddy browns, ZERO cool silvery base!)
      const colRoll = rnd();
      const lowerSnowLift = 1.0 - THREE.MathUtils.smoothstep(hNorm, 0.03, 0.36);
      if (lowerSnowLift > 0.16) {
        // Lower skirt over icy-blue snow uses rich radiant honey-champagne gold (high R, warm G, low B)
        // so NormalBlending neutralizes the cold snow blue into cohesive warm gold matching the mid-crown!
        tmp.copy(cRadiantGold).lerp(cChampagne, 0.22 + radialNorm * 0.46 + rnd() * 0.20);
      } else if (radialNorm < 0.45 && isMicroDust) {
        tmp.copy(cWarmGold).lerp(cChampagne, radialNorm * 1.1 + rnd() * 0.32);
      } else if (radialNorm > 0.82 && colRoll < 0.10) {
        tmp.copy(cMoonFrost).lerp(cPearlWhite, 0.55);
      } else if (radialNorm > 0.58 && colRoll < 0.56) {
        tmp.copy(cSoftIvory).lerp(cPearlWhite, rnd() * 0.48);
      } else if (colRoll < 0.80) {
        tmp.copy(cChampagne).lerp(cSoftIvory, rnd() * 0.45);
      } else {
        tmp.copy(cWarmGold).lerp(cChampagne, 0.35 + rnd() * 0.5);
      }
      buf.colors[i * 3] = tmp.r;
      buf.colors[i * 3 + 1] = tmp.g;
      buf.colors[i * 3 + 2] = tmp.b;

      buf.phases[i] = rnd() * Math.PI * 2;
      buf.speeds[i] = 0.85 + rnd() * 1.85;

      // Alpha-driven sculptural value hierarchy:
      // Inner micro-dust stays softly translucent (0.28..0.46) -> outer frond tips crisp & bright (0.72..1.05)!
      const tipRim = THREE.MathUtils.smoothstep(radialNorm, 0.12, 0.90);
      const grainRole = isMicroDust ? 0.66 : 1.05;
      const lowerVisibilityLift = THREE.MathUtils.lerp(1.16, 1.0, THREE.MathUtils.smoothstep(hNorm, 0.04, 0.34));
      const apexCalm = THREE.MathUtils.lerp(1.0, 0.90, THREE.MathUtils.smoothstep(hNorm, 0.84, 0.98));
      buf.brightness[i] =
        THREE.MathUtils.lerp(0.36, 0.98, tipRim) *
        (0.84 + rnd() * 0.28) *
        grainRole *
        lowerVisibilityLift *
        apexCalm;
      buf.backDim[i] = THREE.MathUtils.lerp(0.62, 0.42, THREE.MathUtils.smoothstep(hNorm, 0.06, 0.36));
    }

    return buf;
  }, [skeleton, calibration, structuralCount, color1, color2]);

  // --------------------------------------------------------------------------
  // Layer C: 高光层 — 480 Crisp Fine 4-Point Diamond Starlight Focus Sparks (Additive)
  // --------------------------------------------------------------------------
  const highlightData = useMemo(() => {
    const count = isLite ? 240 : 480;
    const rnd = createSeededRandom(7302035);
    const buf = allocateBuffers(count);

    const cDiamond = new THREE.Color('#fffbf2');
    const cChampagne = new THREE.Color('#ffe29c');
    const cAmber = new THREE.Color('#ffc76b');
    const tmp = new THREE.Color();
    const pt = new THREE.Vector3();

    const { boughs, evalBoughPoint } = skeleton;
    for (let i = 0; i < count; i++) {
      const bIdx = Math.min(boughs.length - 1, Math.floor(Math.pow(rnd(), 0.86) * boughs.length));
      const b = boughs[bIdx];
      const hNorm = b.hNorm;

      if (rnd() < 0.52 && b.twigs.length > 0) {
        const tw = b.twigs[Math.floor(rnd() * b.twigs.length)];
        const tu = 0.72 + rnd() * 0.28;
        pt.lerpVectors(tw.start, tw.end, tu);
        pt.y += Math.sin(tu * Math.PI) * tw.archY - tu * tu * tw.pendantDrop;
      } else {
        const u = Math.min(1.02, 0.62 + Math.pow(rnd(), 0.75) * 0.40);
        evalBoughPoint(b, u, pt);
        pt.x += (rnd() - 0.5) * 0.14;
        pt.y += (rnd() - 0.5) * 0.12;
        pt.z += (rnd() - 0.5) * 0.14;
      }

      const localSnowFloor = sampleLocalSnowFloorY(pt.x, pt.z, calibration) + 0.14;
      if (pt.y < localSnowFloor) pt.y = localSnowFloor + rnd() * 0.14;

      buf.treePos[i * 3] = pt.x;
      buf.treePos[i * 3 + 1] = pt.y;
      buf.treePos[i * 3 + 2] = pt.z;
      buf.positions[i * 3] = pt.x;
      buf.positions[i * 3 + 1] = pt.y;
      buf.positions[i * 3 + 2] = pt.z;

      const theta = Math.atan2(pt.z, pt.x);
      assignOrbitParams(buf, i, hNorm, theta, rnd);

      // Finer, crisper jewel-like diamond starlight beads (eliminates oversized chunky dots!)
      buf.sizes[i] = (0.105 + Math.pow(rnd(), 1.9) * 0.125) * THREE.MathUtils.lerp(1.04, 0.76, hNorm);

      const pick = rnd();
      if (pick < 0.44) tmp.copy(cDiamond);
      else if (pick < 0.80) tmp.copy(cChampagne);
      else tmp.copy(cAmber);

      buf.colors[i * 3] = tmp.r;
      buf.colors[i * 3 + 1] = tmp.g;
      buf.colors[i * 3 + 2] = tmp.b;

      buf.phases[i] = rnd() * Math.PI * 2;
      buf.speeds[i] = 1.4 + rnd() * 2.2;
      const apexYield = THREE.MathUtils.lerp(1.0, 0.80, THREE.MathUtils.smoothstep(hNorm, 0.78, 0.96));
      const baseSpark = THREE.MathUtils.lerp(0.95, 1.0, THREE.MathUtils.smoothstep(hNorm, 0.06, 0.24));
      buf.brightness[i] = (1.06 + rnd() * 0.54) * apexYield * baseSpark;
      buf.backDim[i] = 0.46;
    }

    return buf;
  }, [skeleton, calibration, isLite]);

  // --------------------------------------------------------------------------
  // Layer D: Restrained Ambient Stardust Aura Framing Silhouette
  // --------------------------------------------------------------------------
  const driftData = useMemo(() => {
    const count = isLite ? 64 : 120;
    const rnd = createSeededRandom(7402033);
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
      const isSnowSkirt = i < count * 0.24;
      const hNorm = isSnowSkirt ? 0.05 + rnd() * 0.14 : 0.15 + rnd() * 0.78;
      const theta = rnd() * Math.PI * 2;
      const envR = sampleSmoothSpruceRadius(hNorm);
      const r = isSnowSkirt ? envR * (0.94 + rnd() * 0.30) + 0.22 : envR * (1.06 + rnd() * 0.24) + 0.20;

      baseR[i] = r;
      baseAngle[i] = theta;
      baseH[i] = hNorm;
      riseSpeed[i] = isSnowSkirt ? 0.005 + rnd() * 0.009 : 0.014 + rnd() * 0.022;
      driftSpeed[i] = (rnd() > 0.5 ? 1 : -1) * (0.035 + rnd() * 0.07);

      positions[i * 3] = Math.cos(theta) * r;
      positions[i * 3 + 1] = TREE_BOTTOM_Y + 0.18 + hNorm * TREE_HEIGHT;
      positions[i * 3 + 2] = Math.sin(theta) * r;

      sizes[i] = 0.082 + rnd() * 0.10;
      tmp.copy(cGold).lerp(cIvory, rnd() * 0.6);
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;

      phases[i] = rnd() * Math.PI * 2;
      speeds[i] = 1.0 + rnd() * 1.8;
      brightness[i] = isSnowSkirt ? 0.32 + rnd() * 0.24 : 0.34 + rnd() * 0.26;
      backDim[i] = 0.72;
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
  }, [isLite]);

  // Density-compensated opacity so 14.2k / 25k / 40k share balanced peak brightness while clearly gaining volume!
  const densityOpacityScale = useMemo(
    () => THREE.MathUtils.clamp(Math.pow(14200 / Math.max(8000, structuralCount), 0.19), 0.78, 1.04),
    [structuralCount]
  );

  // Materials
  const depthVeilMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPointScale: { value: 420 },
          uTwinkleAmp: { value: 0.05 },
          uAudioBoost: { value: 0 },
          uBloom: { value: 0 },
          uBloomLumBoost: { value: 0.0 },
          uSwayAmp: { value: 0.012 },
          uOpacity: { value: 0.09 },
        },
        vertexShader: STARDUST_VERTEX_SHADER,
        fragmentShader: WARM_DEPTH_VEIL_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.NormalBlending,
      }),
    []
  );

  const coreMistMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPointScale: { value: 420 },
          uTwinkleAmp: { value: 0.12 },
          uAudioBoost: { value: 0 },
          uBloom: { value: 0 },
          uBloomLumBoost: { value: 0.28 },
          uSwayAmp: { value: 0.018 },
          uCoreSharpness: { value: 2.6 },
          uGlowSoftness: { value: 1.45 },
          uHaloWeight: { value: 0.48 },
          uSparkRayWeight: { value: 0.0 },
          uOpacity: { value: 0.17 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
          uSrgbGain: { value: 0.68 },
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

  // Luminous Alpha-Shaded NormalBlending structural dust: zero dark soot over bright snow + crisp volumetric depth!
  const structureMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPointScale: { value: 420 },
          uTwinkleAmp: { value: Math.min(0.28, twinkleIntensity * 0.88) },
          uAudioBoost: { value: 0 },
          uBloom: { value: 0 },
          uBloomLumBoost: { value: 1.32 },
          uSwayAmp: { value: 0.036 },
          uCoreSharpness: { value: 4.8 },
          uGlowSoftness: { value: 2.0 },
          uHaloWeight: { value: 0.46 },
          uOpacity: { value: 0.84 * densityOpacityScale },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
        },
        vertexShader: STARDUST_STRUCTURAL_VERTEX_SHADER,
        fragmentShader: STARDUST_STRUCTURAL_NORMAL_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.NormalBlending,
      }),
    [twinkleIntensity, densityOpacityScale, useBloomComposer]
  );

  const highlightMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPointScale: { value: 420 },
          uTwinkleAmp: { value: Math.min(0.46, twinkleIntensity * 1.55) },
          uAudioBoost: { value: 0 },
          uBloom: { value: 0 },
          uBloomLumBoost: { value: 1.35 },
          uSwayAmp: { value: 0.042 },
          uCoreSharpness: { value: 26.0 },
          uGlowSoftness: { value: 4.0 },
          uHaloWeight: { value: 0.28 },
          uSparkRayWeight: { value: 0.94 },
          uOpacity: { value: 0.94 },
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
          uCoreSharpness: { value: 6.4 },
          uGlowSoftness: { value: 2.3 },
          uHaloWeight: { value: 0.38 },
          uSparkRayWeight: { value: 0.0 },
          uOpacity: { value: 0.50 },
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
      structureMat.dispose();
      highlightMat.dispose();
      driftMat.dispose();
    };
  }, [depthVeilMat, coreMistMat, structureMat, highlightMat, driftMat]);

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
    const time = state.clock.getElapsedTime();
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
    const pointScale = focalPixels * (isPortraitViewport ? 0.43 : 0.38);

    depthVeilMat.uniforms.uTime.value = time;
    depthVeilMat.uniforms.uPointScale.value = pointScale;
    depthVeilMat.uniforms.uBloom.value = ease;
    if (depthVeilRef.current) depthVeilRef.current.visible = ease < 0.52;

    for (const mat of [coreMistMat, structureMat, highlightMat, driftMat]) {
      mat.uniforms.uTime.value = time;
      mat.uniforms.uPointScale.value = pointScale;
      mat.uniforms.uAudioBoost.value = audioLevel + bass * 0.45;
      mat.uniforms.uBloom.value = ease;
      mat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;
    }

    updateOrbitalLayer(coreMistRef.current, coreMistData, ease, transitArc, time);
    updateOrbitalLayer(structureRef.current, structureData, ease, transitArc, time);
    updateOrbitalLayer(highlightRef.current, highlightData, ease, transitArc, time);

    if (driftRef.current) {
      const attr = driftRef.current.geometry.attributes.position as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      const { count, baseR, baseAngle, baseH, riseSpeed, driftSpeed, phases } = driftData;
      const expand = 1.0 + ease * 1.45;
      for (let i = 0; i < count; i++) {
        const idx = i * 3;
        const isSkirt = i < count * 0.24;
        const maxH = isSkirt ? 0.18 : 0.94;
        const h = (baseH[i] + time * riseSpeed[i]) % maxH;
        const ang = baseAngle[i] + time * driftSpeed[i];
        const r = baseR[i] * (isSkirt ? 1.0 : THREE.MathUtils.lerp(1.0, 0.56, h * 0.65)) * expand;
        arr[idx] = Math.cos(ang) * r;
        arr[idx + 1] = TREE_BOTTOM_Y + 0.18 + h * TREE_HEIGHT + Math.sin(time * 0.9 + phases[i]) * 0.12;
        arr[idx + 2] = Math.sin(ang) * r;
      }
      attr.needsUpdate = true;
    }

    // Preserved 8-Point Celestial Starburst Topper
    const targetStarY = THREE.MathUtils.lerp(TREE_TOP_Y + 0.34, 0.35, ease);
    if (starCoreRef.current) {
      starCoreRef.current.rotation.y += delta * 0.65;
      const s = (0.94 + Math.sin(time * 2.2) * 0.06 + bass * 0.16) * (1 - ease * 0.1);
      starCoreRef.current.scale.setScalar(s);
      starCoreRef.current.position.y += (targetStarY - starCoreRef.current.position.y) * Math.min(1, delta * 4.5);
    }
    if (starFlareRef.current) {
      starFlareRef.current.position.y = starCoreRef.current ? starCoreRef.current.position.y : targetStarY;
      const flareScale = (5.6 + 0.32 * Math.sin(time * 2.1) + bass * 0.52) * (1 - ease * 0.16);
      starFlareRef.current.scale.setScalar(flareScale);
    }
    if (starLightRef.current) {
      starLightRef.current.position.y = (starCoreRef.current ? starCoreRef.current.position.y : targetStarY) + 0.15;
      starLightRef.current.intensity = 10.5 + Math.sin(time * 2.3) * 1.6 + bass * 6.0;
    }
  });

  return (
    <group name="StardustSculptedSpruce">
      <pointLight
        ref={starLightRef}
        position={[0, TREE_TOP_Y + 0.52, 0]}
        distance={22}
        decay={2}
        color={starColor}
        intensity={10.5}
      />

      <mesh ref={starCoreRef} position={[0, TREE_TOP_Y + 0.34, 0]} geometry={starCoreGeo} renderOrder={4}>
        <meshStandardMaterial
          color="#fffdf6"
          emissive={starColor}
          emissiveIntensity={useBloomComposer ? 2.45 : 1.7}
          metalness={0.35}
          roughness={0.12}
          toneMapped={false}
        />
      </mesh>

      <sprite ref={starFlareRef} position={[0, TREE_TOP_Y + 0.34, 0]} scale={5.6} renderOrder={7}>
        <spriteMaterial
          map={starFlareTex}
          transparent
          opacity={0.96}
          depthWrite={false}
          depthTest
          blending={THREE.AdditiveBlending}
        />
      </sprite>

      {/* Layer 0: Whisper-Light Inner Depth Veil */}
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

      {/* Layer A: Restrained Core Axis Shimmer */}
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

      {/* Layer B: High-Density Normal-Blended Structural Stardust (60% Ultra-Fine Micro-Dust + 40% Frond Grains) */}
      <points
        key={`struct-${structuralCount}`}
        ref={structureRef}
        material={structureMat}
        renderOrder={5}
        frustumCulled={false}
      >
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[structureData.positions, 3]} />
          <bufferAttribute attach="attributes-aSize" args={[structureData.sizes, 1]} />
          <bufferAttribute attach="attributes-aColor" args={[structureData.colors, 3]} />
          <bufferAttribute attach="attributes-aPhase" args={[structureData.phases, 1]} />
          <bufferAttribute attach="attributes-aSpeed" args={[structureData.speeds, 1]} />
          <bufferAttribute attach="attributes-aBrightness" args={[structureData.brightness, 1]} />
          <bufferAttribute attach="attributes-aBackDim" args={[structureData.backDim, 1]} />
        </bufferGeometry>
      </points>

      {/* Layer C: Highlight Diamond Star-Glints */}
      <points ref={highlightRef} material={highlightMat} renderOrder={6} frustumCulled={false}>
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

      {/* Layer D: Restrained Ambient Aura Dust */}
      <points ref={driftRef} material={driftMat} renderOrder={6} frustumCulled={false}>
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
// Component 2: Enhanced Flowing Champagne-Gold Stardust Ribbons
//   Soft width-tapering gossamer veil + 1,850 fine trailing stardust comet sparks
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

const STARDUST_RIBBONS: RibbonStrandConfig[] = [
  // Primary hero flowing champagne-gold ribbon (hugs sculpted spruce boughs gracefully + rich comet stardust wake!)
  {
    hStart: 0.10,
    hEnd: 0.91,
    turns: 2.35,
    phase0: 0.52,
    rScaleBottom: 0.94,
    rScaleTop: 1.04,
    rOffset: 0.09,
    widthBottom: 0.42,
    widthTop: 0.085,
    gapFreq: 2.5,
    lumScale: 1.42,
    trailSparks: 980,
  },
  // Secondary counter-phase flowing champagne ribbon carving soft volume across mid-canopy
  {
    hStart: 0.15,
    hEnd: 0.86,
    turns: 1.9,
    phase0: Math.PI * 1.30,
    rScaleBottom: 0.95,
    rScaleTop: 1.04,
    rOffset: 0.08,
    widthBottom: 0.32,
    widthTop: 0.070,
    gapFreq: 2.2,
    lumScale: 1.18,
    trailSparks: 720,
  },
  // Airy high-spire stardust veil circling gently beneath the 8-point starburst
  {
    hStart: 0.56,
    hEnd: 0.96,
    turns: 1.65,
    phase0: Math.PI * 0.68,
    rScaleBottom: 1.12,
    rScaleTop: 1.38,
    rOffset: 0.12,
    widthBottom: 0.16,
    widthTop: 0.044,
    gapFreq: 3.1,
    lumScale: 0.88,
    trailSparks: 400,
  },
];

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
    const theta = strand.phase0 + Math.pow(u, 0.94) * strand.turns * Math.PI * 2;
    const smoothR = sampleSmoothSpruceRadius(hNorm);
    const taper = THREE.MathUtils.lerp(1.0, 0.34, Math.pow(hNorm, 0.82));
    const rScale = THREE.MathUtils.lerp(strand.rScaleBottom, strand.rScaleTop, u);
    const r = smoothR * rScale + strand.rOffset * taper;
    const cx = Math.cos(theta) * r;
    const cz = Math.sin(theta) * r;
    const snowClearY = sampleLocalSnowFloorY(cx, cz, calibration) + 0.30;
    const yWave = Math.sin(u * Math.PI * 3.8) * 0.16 * taper;
    const y = Math.max(snowClearY, TREE_BOTTOM_Y + hNorm * TREE_HEIGHT + yWave);

    const widthBreath = 0.78 + 0.22 * Math.sin(u * Math.PI * 5.0 + strand.phase0);
    const halfW =
      THREE.MathUtils.lerp(strand.widthBottom, strand.widthTop, Math.pow(u, 0.76)) * 0.5 * widthBreath;

    const nx = Math.cos(theta) * halfW * 0.34;
    const nz = Math.sin(theta) * halfW * 0.34;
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
  bloomProgressRef: MutableRefObject<number>;
  audioMetricsRef: MutableRefObject<AudioMetrics>;
  colors: [string, string, string];
  flowSpeed: number;
  useBloomComposer: boolean;
  isLite: boolean;
}

function StardustLightStreams({
  calibration,
  bloomProgressRef,
  audioMetricsRef,
  colors,
  flowSpeed,
  useBloomComposer,
  isLite,
}: StardustLightStreamsProps) {
  const { gl, camera, size: viewportSize } = useThree();
  const ptsRef = useRef<THREE.Points | null>(null);
  const meshGroupRef = useRef<THREE.Group | null>(null);

  const streamGeos = useMemo(
    () => STARDUST_RIBBONS.map((st) => buildGossamerRibbonGeometry(st, calibration, isLite ? 112 : 180)),
    [calibration, isLite]
  );

  const streamMaterials = useMemo(() => {
    const cGold = new THREE.Color(colors[0]);
    const cIvory = new THREE.Color(colors[1]);
    return STARDUST_RIBBONS.map((st, sIdx) => {
      const baseCol =
        sIdx === 2
          ? cIvory.clone().lerp(cGold, 0.45)
          : cGold.clone().lerp(new THREE.Color('#ffdf94'), 0.52);
      return new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: baseCol },
          uBloom: { value: 0 },
          uGapFreq: { value: st.gapFreq },
          uSeed: { value: sIdx * 2.15 + 0.5 },
          uLumScale: { value: st.lumScale },
          uFlowSpeed: { value: flowSpeed },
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
          uniform float uDirectSrgb;

          varying vec2 vUv;
          varying vec3 vWorldPos;
          varying vec3 vAxisPos;

          void main() {
            float u = vUv.x;
            float v = abs(vUv.y - 0.5) * 2.0;

            // Soft feathered champagne-gold silk ribbon (velvety flowing presence, never a hard wire!)
            float softCore = exp(-v * v * 3.4) * 0.68;
            float veil = exp(-v * v * 1.35) * 0.44;
            float grain = 0.74 + 0.26 * sin(u * 140.0 - uTime * uFlowSpeed * 3.5 + v * 6.0);
            float crossMask = (softCore + veil) * smoothstep(1.0, 0.22, v) * grain;

            float gapWave = sin(u * 3.14159 * uGapFreq + uSeed) * 0.64
                          + cos(u * 3.14159 * (uGapFreq * 1.7) - uSeed * 0.8) * 0.36;
            float continuity = smoothstep(-0.42, 0.18, gapWave);

            float ends = smoothstep(0.0, 0.14, u) * (1.0 - smoothstep(0.86, 1.0, u));
            float upperAiry = mix(1.0, 0.64, pow(u, 1.05));

            vec3 outward = normalize(vWorldPos - vAxisPos + vec3(0.0001));
            vec3 toCam = normalize(cameraPosition - vWorldPos);
            float wrapDepth = mix(0.20, 1.0, smoothstep(-0.36, 0.45, dot(outward, toCam)));

            float travel = 0.62 + 0.38 * (0.5 + 0.5 * sin(uTime * uFlowSpeed - u * 10.5 + uSeed));
            float quietVis = 1.0 - smoothstep(0.04, 0.42, uBloom);

            float alpha = crossMask * continuity * ends * upperAiry * wrapDepth * quietVis * 0.70;
            if (alpha < 0.004) discard;

            vec3 col = uColor * uLumScale * travel * (0.78 + 0.56 * softCore);
            if (uDirectSrgb > 0.5) {
              vec3 c = col * vec3(1.06, 0.97, 0.82);
              float lum = max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.0001);
              float mappedLum = lum / (1.0 + lum * 0.40);
              vec3 mapped = c * (mappedLum / lum);
              gl_FragColor = vec4(pow(max(mapped, vec3(0.0)), vec3(0.62)), alpha * 0.86);
            } else {
              gl_FragColor = vec4(col, alpha);
              #include <colorspace_fragment>
            }
          }
        `,
      });
    });
  }, [colors, flowSpeed, useBloomComposer]);

  useEffect(() => {
    return () => {
      streamGeos.forEach((g) => g.dispose());
      streamMaterials.forEach((m) => m.dispose());
    };
  }, [streamGeos, streamMaterials]);

  const sparkData = useMemo(() => {
    const rnd = createSeededRandom(4402034);
    const total = STARDUST_RIBBONS.reduce(
      (acc, st) => acc + Math.round(st.trailSparks * (isLite ? 0.55 : 1)),
      0
    );
    const buf = allocateBuffers(total);

    const cGold = new THREE.Color(colors[0]);
    const cIvory = new THREE.Color(colors[1]);
    const cWarm = new THREE.Color('#ffe29c');
    const tmp = new THREE.Color();

    let cursor = 0;
    STARDUST_RIBBONS.forEach((st, sIdx) => {
      const n = Math.round(st.trailSparks * (isLite ? 0.55 : 1));
      const seed = sIdx * 2.15 + 0.5;
      for (let i = 0; i < n; i++) {
        const u = i / Math.max(1, n - 1);
        const hNorm = THREE.MathUtils.lerp(st.hStart, st.hEnd, u);
        const theta = st.phase0 + Math.pow(u, 0.94) * st.turns * Math.PI * 2;
        const smoothR = sampleSmoothSpruceRadius(hNorm);
        const taper = THREE.MathUtils.lerp(1.0, 0.34, Math.pow(hNorm, 0.82));
        const rScale = THREE.MathUtils.lerp(st.rScaleBottom, st.rScaleTop, u);

        const gapWave =
          Math.sin(u * Math.PI * st.gapFreq + seed) * 0.64 +
          Math.cos(u * Math.PI * (st.gapFreq * 1.7) - seed * 0.8) * 0.36;
        const continuity = THREE.MathUtils.smoothstep(gapWave, -0.38, 0.20);

        const isWakeDrift = rnd() > 0.50;
        const wakeSpan = (isWakeDrift ? 0.44 : 0.11) * THREE.MathUtils.lerp(1.18, 0.36, Math.pow(u, 0.78));
        const wakeAngle = theta - (isWakeDrift ? rnd() * 0.15 : 0);

        const r =
          smoothR * rScale +
          st.rOffset * taper +
          (rnd() - 0.5) * 2.0 * wakeSpan * (isWakeDrift ? 1.15 : 0.68);
        const tx = Math.cos(wakeAngle) * r;
        const tz = Math.sin(wakeAngle) * r;
        const snowClearY = sampleLocalSnowFloorY(tx, tz, calibration) + 0.24;
        const yWave = Math.sin(u * Math.PI * 3.8) * 0.16 * taper;
        const yWakeDrop = isWakeDrift ? -Math.pow(rnd(), 1.4) * wakeSpan * 1.1 : (rnd() - 0.5) * wakeSpan;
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

        const ends = THREE.MathUtils.smoothstep(u, 0.0, 0.14) * (1.0 - THREE.MathUtils.smoothstep(u, 0.88, 1.0));
        const vis = (0.28 + 0.72 * continuity) * ends;
        buf.sizes[cursor] =
          (isWakeDrift ? 0.048 + rnd() * 0.064 : 0.072 + rnd() * 0.088) *
          THREE.MathUtils.lerp(1.12, 0.56, hNorm);

        if (sIdx === 2) tmp.copy(cIvory).lerp(cWarm, 0.42);
        else tmp.copy(cGold).lerp(cWarm, (isWakeDrift ? 0.40 : 0.58) + rnd() * 0.24);

        buf.colors[cursor * 3] = tmp.r;
        buf.colors[cursor * 3 + 1] = tmp.g;
        buf.colors[cursor * 3 + 2] = tmp.b;

        buf.phases[cursor] = -u * 10.5 + seed + (isWakeDrift ? rnd() * 1.4 : 0);
        buf.speeds[cursor] = flowSpeed * 1.15;
        buf.brightness[cursor] =
          st.lumScale * vis * (isWakeDrift ? 0.50 + rnd() * 0.28 : 0.96 + rnd() * 0.40);
        buf.backDim[cursor] = 0.24;
        cursor++;
      }
    });

    return buf;
  }, [calibration, isLite, colors, flowSpeed]);

  const sparkMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPointScale: { value: 420 },
          uTwinkleAmp: { value: 0.36 },
          uAudioBoost: { value: 0 },
          uBloom: { value: 0 },
          uBloomLumBoost: { value: 1.4 },
          uSwayAmp: { value: 0.026 },
          uCoreSharpness: { value: 8.4 },
          uGlowSoftness: { value: 2.6 },
          uHaloWeight: { value: 0.38 },
          uSparkRayWeight: { value: 0.0 },
          uOpacity: { value: 0.84 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
          uSrgbGain: { value: 0.94 },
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
    const time = state.clock.getElapsedTime();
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
      ((viewportSize.height * pr) / (2 * Math.tan(fovRad * 0.5))) * (isPortraitViewport ? 0.43 : 0.38);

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
          <mesh key={idx} geometry={geo} material={streamMaterials[idx]} renderOrder={5} />
        ))}
      </group>
      <points ref={ptsRef} material={sparkMat} renderOrder={6} frustumCulled={false}>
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
// Component 3: Sloped-Snow-Plane-Seated Grounded Gifts (Zero 3DGS Snow Slicing!)
//   Every gift box evaluates SHARP's exact local clearingPlane height y(wx, wz)
//   so front gifts sit cleanly ON the rising foreground snow drift with depthTest=true!
// ============================================================================

interface AdaptedBaseGiftsProps {
  calibration: OutdoorV2TreeCalibration;
  bloomProgressRef: MutableRefObject<number>;
  boxColor1: string;
  boxColor2: string;
  ribbonColor: string;
  isLite: boolean;
}

interface GroundGiftSpec {
  basePos: THREE.Vector3;
  size: [number, number, number];
  yaw: number;
  slopeQuat: THREE.Quaternion;
  color: THREE.Color;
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
  isLite,
}: AdaptedBaseGiftsProps) {
  const giftBodyRef = useRef<THREE.InstancedMesh | null>(null);
  const giftRibARef = useRef<THREE.InstancedMesh | null>(null);
  const giftRibBRef = useRef<THREE.InstancedMesh | null>(null);
  const giftBowRef = useRef<THREE.InstancedMesh | null>(null);
  const giftShadowRef = useRef<THREE.InstancedMesh | null>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const tmpQYaw = useMemo(() => new THREE.Quaternion(), []);
  const tmpQFinal = useMemo(() => new THREE.Quaternion(), []);
  const upVec = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const shadowUniforms = useMemo(() => ({ uOpacity: { value: 0.34 } }), []);

  const baseGifts = useMemo<GroundGiftSpec[]>(() => {
    const rnd = createSeededRandom(6602030);
    const cBurgundy = new THREE.Color('#8a2437');
    const cChampagne = new THREE.Color('#ddc091');
    const cMidnight = new THREE.Color('#1d3556');
    const cIvoryGold = new THREE.Color('#ead9b8');
    const palette = [cBurgundy, cChampagne, cMidnight, cIvoryGold];

    // Rotate world snow normal into local tree coordinates (inverse of parent rotation.y = -Math.PI/4 -> +Math.PI/4)
    const localSnowNormal = new THREE.Vector3(...calibration.groundNormal)
      .normalize()
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 4);
    const slopeQuat = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      localSnowNormal
    );

    const frontCenter = Math.PI / 4;
    const curated: Array<{ angOffset: number; r: number; w: number; h: number; d: number; colIdx: number }> = [
      { angOffset: -0.90, r: 4.35, w: 0.90, h: 0.68, d: 0.84, colIdx: 0 },
      { angOffset: -0.62, r: 4.66, w: 0.68, h: 0.50, d: 0.66, colIdx: 1 },
      { angOffset: -0.40, r: 4.10, w: 0.78, h: 0.60, d: 0.74, colIdx: 3 },
      { angOffset: 0.42, r: 4.15, w: 0.92, h: 0.70, d: 0.84, colIdx: 0 },
      { angOffset: 0.68, r: 4.68, w: 0.70, h: 0.52, d: 0.66, colIdx: 1 },
      { angOffset: 0.94, r: 4.32, w: 0.78, h: 0.58, d: 0.74, colIdx: 2 },
      { angOffset: 1.60, r: 4.15, w: 0.80, h: 0.60, d: 0.76, colIdx: 1 },
      { angOffset: -1.60, r: 4.15, w: 0.82, h: 0.62, d: 0.76, colIdx: 2 },
    ];

    const slice = isLite ? curated.slice(0, 6) : curated;
    // Snug +2.2cm world snow clearance: clears 3DGS foreground splat variance (zero slicing!) without floating!
    const snowCrestClearanceLocal = 0.022 / calibration.treeScale;

    return slice.map((item, i) => {
      const angle = frontCenter + item.angOffset;
      const lx = Math.cos(angle) * item.r;
      const lz = Math.sin(angle) * item.r;
      // Evaluate EXACT sloped SHARP clearingPlane height directly underneath THIS gift box!
      const localSnowY = sampleLocalSnowFloorY(lx, lz, calibration);
      const y = localSnowY + snowCrestClearanceLocal + item.h * 0.47;
      return {
        basePos: new THREE.Vector3(lx, y, lz),
        size: [item.w, item.h, item.d],
        yaw: angle + (rnd() - 0.5) * 0.52,
        slopeQuat,
        color: palette[item.colIdx % palette.length].clone().offsetHSL(0, 0, (rnd() - 0.5) * 0.03),
        orbitRadius: 6.4 + rnd() * 4.5,
        orbitAngle0: angle,
        orbitSpeed: i % 2 === 0 ? 0.14 : -0.1,
        orbitY: -1.6 + rnd() * 3.6,
        orbitTilt: i % 2 === 0 ? 0.18 : -0.14,
        swirlSign: i % 2 === 0 ? 1 : -1,
      };
    });
  }, [calibration, isLite, boxColor1, boxColor2]);

  useEffect(() => {
    if (giftBodyRef.current) {
      baseGifts.forEach((g, i) => giftBodyRef.current!.setColorAt(i, g.color));
      if (giftBodyRef.current.instanceColor) giftBodyRef.current.instanceColor.needsUpdate = true;
    }
    if (giftShadowRef.current) {
      const qFlat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
      const d = new THREE.Object3D();
      baseGifts.forEach((g, i) => {
        // Place soft elliptical AO contact shadow directly beneath each box on the sloped snow surface
        const shadowY = g.basePos.y - g.size[1] * 0.46;
        d.position.set(g.basePos.x, shadowY, g.basePos.z);
        tmpQYaw.setFromAxisAngle(upVec, g.yaw);
        d.quaternion.copy(g.slopeQuat).multiply(tmpQYaw).multiply(qFlat);
        d.scale.set(g.size[0] * 1.42, g.size[2] * 1.42, 1);
        d.updateMatrix();
        giftShadowRef.current!.setMatrixAt(i, d.matrix);
      });
      giftShadowRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [baseGifts, tmpQYaw, upVec]);

  useFrame((state) => {
    const time = state.clock.getElapsedTime();
    const p = bloomProgressRef.current;
    const ease = p * p * (3 - 2 * p);
    const transitArc = Math.sin(ease * Math.PI);
    shadowUniforms.uOpacity.value = 0.34 * Math.max(0, 1.0 - ease * 2.2);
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
      dummy.position.set(px, py, pz);
      dummy.scale.set(g.size[0] * scaleMul, g.size[1] * scaleMul, g.size[2] * scaleMul);
      dummy.updateMatrix();

      giftBodyRef.current.setMatrixAt(i, dummy.matrix);
      giftRibARef.current?.setMatrixAt(i, dummy.matrix);
      giftRibBRef.current?.setMatrixAt(i, dummy.matrix);

      if (giftBowRef.current) {
        const bowY = g.size[1] * 0.52 * scaleMul;
        dummy.position.set(px, py + bowY * (1 - ease * 0.5), pz);
        if (ease <= 0.0005) {
          tmpQYaw.setFromAxisAngle(upVec, g.yaw + Math.PI / 4);
          tmpQFinal.copy(g.slopeQuat).multiply(tmpQYaw);
          dummy.quaternion.copy(tmpQFinal);
        }
        const bowS = Math.min(g.size[0], g.size[2]) * 0.24 * scaleMul;
        dummy.scale.set(bowS * 1.4, bowS * 0.72, bowS * 0.9);
        dummy.updateMatrix();
        giftBowRef.current.setMatrixAt(i, dummy.matrix);
      }
    }
    giftBodyRef.current.instanceMatrix.needsUpdate = true;
    if (giftRibARef.current) giftRibARef.current.instanceMatrix.needsUpdate = true;
    if (giftRibBRef.current) giftRibBRef.current.instanceMatrix.needsUpdate = true;
    if (giftBowRef.current) giftBowRef.current.instanceMatrix.needsUpdate = true;
  });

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
              float ao = exp(-r2 * 3.6) * smoothstep(1.0, 0.25, sqrt(r2)) * uOpacity;
              gl_FragColor = vec4(0.03, 0.055, 0.13, ao);
            }
          `}
        />
      </instancedMesh>

      <instancedMesh
        key={`stardust-gift-body-${baseGifts.length}`}
        ref={giftBodyRef}
        args={[undefined, undefined, baseGifts.length]}
        renderOrder={2}
        frustumCulled={false}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial
          roughness={0.62}
          metalness={0.12}
          emissive="#4a2e10"
          emissiveIntensity={0.08}
          envMapIntensity={0.95}
        />
      </instancedMesh>

      <instancedMesh
        key={`stardust-gift-riba-${baseGifts.length}`}
        ref={giftRibARef}
        args={[undefined, undefined, baseGifts.length]}
        renderOrder={2}
        frustumCulled={false}
      >
        <boxGeometry args={[1.028, 1.028, 0.14]} />
        <meshStandardMaterial
          color={ribbonColor}
          emissive={ribbonColor}
          emissiveIntensity={0.26}
          metalness={0.82}
          roughness={0.24}
          envMapIntensity={1.4}
        />
      </instancedMesh>

      <instancedMesh
        key={`stardust-gift-ribb-${baseGifts.length}`}
        ref={giftRibBRef}
        args={[undefined, undefined, baseGifts.length]}
        renderOrder={2}
        frustumCulled={false}
      >
        <boxGeometry args={[0.14, 1.028, 1.028]} />
        <meshStandardMaterial
          color={ribbonColor}
          emissive={ribbonColor}
          emissiveIntensity={0.26}
          metalness={0.82}
          roughness={0.24}
          envMapIntensity={1.4}
        />
      </instancedMesh>

      <instancedMesh
        key={`stardust-gift-bow-${baseGifts.length}`}
        ref={giftBowRef}
        args={[undefined, undefined, baseGifts.length]}
        renderOrder={2}
        frustumCulled={false}
      >
        <torusKnotGeometry args={[0.55, 0.18, 24, 6, 2, 3]} />
        <meshStandardMaterial
          color={ribbonColor}
          emissive={ribbonColor}
          emissiveIntensity={0.28}
          metalness={0.85}
          roughness={0.22}
        />
      </instancedMesh>
    </group>
  );
}

// ============================================================================
// Unified Outdoor V2 Stardust-Sculpted Christmas Tree Export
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
  isLite,
}: OutdoorV2HybridTreeProps) {
  const { size } = useThree();
  const isPortraitMobile = size.width / Math.max(1, size.height) < 0.85;
  const structuralCount = useMemo(
    () => resolveStructuralDensity(isLite, isPortraitMobile),
    [isLite, isPortraitMobile]
  );

  // Expose active structural particle count for QA telemetry
  useEffect(() => {
    (window as unknown as Record<string, unknown>).__outdoorV2TreeDensity = structuralCount;
  }, [structuralCount]);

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
        bloomProgressRef={bloomProgressRef}
        audioMetricsRef={audioMetricsRef}
        color1={color1}
        color2={color2}
        starColor={starColor}
        twinkleIntensity={twinkleIntensity}
        useBloomComposer={useBloomComposer}
        isLite={isLite}
      />
      <StardustLightStreams
        calibration={calibration}
        bloomProgressRef={bloomProgressRef}
        audioMetricsRef={audioMetricsRef}
        colors={garlandColors}
        flowSpeed={garlandFlowSpeed}
        useBloomComposer={useBloomComposer}
        isLite={isLite}
      />
      <AdaptedBaseGifts
        calibration={calibration}
        bloomProgressRef={bloomProgressRef}
        boxColor1={boxColor1}
        boxColor2={boxColor2}
        ribbonColor={ribbonColor}
        isLite={isLite}
      />
    </group>
  );
}
