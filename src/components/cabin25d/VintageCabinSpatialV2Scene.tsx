import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { CabinAmbienceState, CabinViewPreset, GalleryPhoto } from '../../types';
import { useFireAmbienceAudio } from '../../hooks/useFireAmbienceAudio';
import {
  V4_CANDLES_DESKTOP,
  V4_COCOA_STEAM_ORIGIN_DESKTOP,
  V4_TREE_BULBS_DESKTOP,
} from './v4SceneFeatures';

interface SpatialV2Manifest {
  version: string;
  depthSource: string;
  inpaintMode: string;
  nativeSize: [number, number];
  aspect: number;
  layerRects: {
    chair: [number, number, number, number];
    tree: [number, number, number, number];
    deskChair: [number, number, number, number];
  };
}

const DEFAULT_V2_MANIFEST: SpatialV2Manifest = {
  version: 'spatial-v2',
  depthSource: 'Hybrid (Depth Anything V2 Small fp32 CPU + Analytical Architectural Planes)',
  inpaintMode: 'local-inpaint',
  nativeSize: [2064, 1152],
  aspect: 1376 / 768,
  layerRects: {
    chair: [0.0, 0.43099, 0.30015, 1.0],
    tree: [0.34593, 0.03776, 0.68169, 0.8763],
    deskChair: [0.67515, 0.53646, 0.86628, 0.95443],
  },
};

const ART_ASPECT = 1376 / 768;
const PROJ_FOV_DEG = 40;
const TAN_HALF_PROJ_FOV = Math.tan(THREE.MathUtils.degToRad(PROJ_FOV_DEG * 0.5));

// Refined physical room depths (meters from home camera at origin looking down -Z)
const DEPTH_OUTDOOR = 10.6;
const DEPTH_ROOM_FAR = 6.55;
const DEPTH_ROOM_NEAR = 2.38;
// Firebox sparks sit physically inside recessed cavity (~5.86m, behind left stone arch & in front of brick wall)
const DEPTH_FIREBOX_SPARKS = 5.82;
// Layer 2 (Tree + Teddy + Gifts): hybrid AI relief spans 1.38m internal volume -> rich bough, teddy & gift relief!
const DEPTH_TREE_FAR = 4.72;
const DEPTH_TREE_NEAR = 3.34;
// Layer 3b (Right Wooden Desk Chair + Plaid Throw): AI relief across backrest, seat & front leg
const DEPTH_DESKCHAIR_FAR = 3.26;
const DEPTH_DESKCHAIR_NEAR = 2.74;
// Layer 3 (Foreground Left Armchair + Blanket + Plaid Cushion + Round Side Table & Hot Cocoa):
// AI hybrid depth cleanly separates the closest cocoa/table (-1.94m) from rolled armrest (-2.42m) & backrest (-3.12m)!
const DEPTH_CHAIR_FAR = 3.14;
const DEPTH_CHAIR_NEAR = 1.94;

interface SpatialCameraPreset {
  pos: [number, number, number];
  target: [number, number, number];
  overscan: number;
  parallaxScale: number;
  focusDist: number;
}

const SPATIAL_V2_PRESETS: Record<CabinViewPreset, SpatialCameraPreset> = {
  overview: {
    pos: [0.0, 0.0, 0.0],
    target: [0.0, 0.0, -4.75],
    overscan: 1.072,
    parallaxScale: 1.0,
    focusDist: 4.5,
  },
  tree: {
    pos: [0.18, 0.06, -1.44],
    target: [0.24, 0.14, -4.15],
    overscan: 1.06,
    parallaxScale: 0.58,
    focusDist: 2.55,
  },
  fireplace: {
    pos: [-0.16, -0.05, -1.18],
    target: [-0.74, -0.17, -4.85],
    overscan: 1.135,
    parallaxScale: 0.42,
    focusDist: 3.65,
  },
  memories: {
    pos: [0.44, 0.04, -1.38],
    target: [0.84, 0.05, -4.65],
    overscan: 1.14,
    parallaxScale: 0.44,
    focusDist: 3.35,
  },
};

interface DepthSampler {
  sample: (u: number, v: number) => number;
}

function easeInOutQuint(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 16 * x * x * x * x * x : 1 - Math.pow(-2 * x + 2, 5) / 2;
}

function projectImagePointTo3D(
  imgX: number,
  imgY: number,
  depthMeters: number
): [number, number, number] {
  const ndcX = imgX * 2 - 1;
  const ndcY = 1 - imgY * 2;
  const halfH = TAN_HALF_PROJ_FOV * depthMeters;
  const halfW = halfH * ART_ASPECT;
  return [ndcX * halfW, ndcY * halfH, -depthMeters];
}

function computeCoverFovDeg(viewAspect: number, overscan: number): number {
  const refTanV = TAN_HALF_PROJ_FOV;
  const refTanH = TAN_HALF_PROJ_FOV * ART_ASPECT;
  const camTanV =
    viewAspect >= ART_ASPECT ? refTanH / (overscan * viewAspect) : refTanV / overscan;
  return THREE.MathUtils.radToDeg(2 * Math.atan(camTanV));
}

function loadDepthSampler(url: string): Promise<DepthSampler> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const w = img.naturalWidth || 1;
      const h = img.naturalHeight || 1;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ sample: () => 0.5 });
        return;
      }
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, w, h).data;
      resolve({
        sample: (u: number, v: number) => {
          const cu = Math.max(0, Math.min(1, u));
          const cv = Math.max(0, Math.min(1, v));
          const fx = cu * (w - 1);
          const fy = cv * (h - 1);
          const x0 = Math.floor(fx);
          const y0 = Math.floor(fy);
          const x1 = Math.min(w - 1, x0 + 1);
          const y1 = Math.min(h - 1, y0 + 1);
          const tx = fx - x0;
          const ty = fy - y0;
          const v00 = data[(y0 * w + x0) * 4] / 255;
          const v10 = data[(y0 * w + x1) * 4] / 255;
          const v01 = data[(y1 * w + x0) * 4] / 255;
          const v11 = data[(y1 * w + x1) * 4] / 255;
          const top = v00 + (v10 - v00) * tx;
          const bot = v01 + (v11 - v01) * tx;
          return top + (bot - top) * ty;
        },
      });
    };
    img.onerror = () => resolve({ sample: () => 0.5 });
    img.src = url;
  });
}

interface ProjectedMeshOptions {
  rect: [number, number, number, number];
  segX: number;
  segY: number;
  farZ: number;
  nearZ: number;
  sampleDepth: (u: number, v: number) => number;
  bleed?: { left?: number; right?: number; top?: number; bottom?: number };
}

function buildProjectedDepthGeometry(opts: ProjectedMeshOptions): THREE.BufferGeometry {
  const { rect, segX, segY, farZ, nearZ, sampleDepth, bleed } = opts;
  const [rx0, ry0, rx1, ry1] = rect;
  const bx0 = rx0 - (bleed?.left ?? 0);
  const by0 = ry0 - (bleed?.top ?? 0);
  const bx1 = rx1 + (bleed?.right ?? 0);
  const by1 = ry1 + (bleed?.bottom ?? 0);
  const rw = Math.max(1e-5, rx1 - rx0);
  const rh = Math.max(1e-5, ry1 - ry0);

  const vertCount = (segX + 1) * (segY + 1);
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const imgCoords = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  let ptr = 0;
  let uvPtr = 0;
  for (let iy = 0; iy <= segY; iy++) {
    const ty = iy / segY;
    const imgY = by0 + (by1 - by0) * ty;
    const vRect = Math.max(0, Math.min(1, (imgY - ry0) / rh));
    for (let ix = 0; ix <= segX; ix++) {
      const tx = ix / segX;
      const imgX = bx0 + (bx1 - bx0) * tx;
      const uRect = Math.max(0, Math.min(1, (imgX - rx0) / rw));

      const dNorm = sampleDepth(uRect, vRect);
      const depthMeters = THREE.MathUtils.lerp(farZ, nearZ, dNorm);
      const [wx, wy, wz] = projectImagePointTo3D(imgX, imgY, depthMeters);

      positions[ptr] = wx;
      positions[ptr + 1] = wy;
      positions[ptr + 2] = wz;
      ptr += 3;

      uvs[uvPtr] = Math.max(0.001, Math.min(0.999, uRect));
      uvs[uvPtr + 1] = 1 - Math.max(0.001, Math.min(0.999, vRect));
      imgCoords[uvPtr] = imgX;
      imgCoords[uvPtr + 1] = imgY;
      uvPtr += 2;
    }
  }

  const stride = segX + 1;
  for (let iy = 0; iy < segY; iy++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iy * stride + ix;
      const b = (iy + 1) * stride + ix;
      const c = (iy + 1) * stride + (ix + 1);
      const d = iy * stride + (ix + 1);
      indices.push(a, b, c, a, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aImgCoord', new THREE.BufferAttribute(imgCoords, 2));
  geo.setIndex(indices);
  return geo;
}

function configureColorTexture(tex: THREE.Texture, maxAniso: number): THREE.Texture {
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAniso);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

const COMMON_PROJ_VERT = /* glsl */ `
  attribute vec2 aImgCoord;
  varying vec2 vUv;
  varying vec2 vImgCoord;
  void main() {
    vUv = uv;
    vImgCoord = aImgCoord;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Layer 0: Deep outdoor winter vista (Classic Moonlit <-> Aurora Night crossfade + gentle northern lights veil)
const OUTDOOR_FRAG = /* glsl */ `
  uniform sampler2D uMoonTex;
  uniform sampler2D uAuroraTex;
  uniform float uAuroraMix;
  uniform float uTime;
  varying vec2 vUv;
  void main() {
    vec3 moonCol = texture2D(uMoonTex, vUv).rgb;
    vec3 auroraCol = texture2D(uAuroraTex, vUv).rgb;
    vec3 col = mix(moonCol, auroraCol, uAuroraMix);
    if (uAuroraMix > 0.01) {
      float wave = sin(vUv.x * 8.5 + uTime * 0.28 + sin(vUv.y * 5.0 - uTime * 0.18)) * 0.5 + 0.5;
      float ribbon = smoothstep(0.22, 0.92, wave) * smoothstep(0.32, 0.88, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
      vec3 veil = mix(vec3(0.06, 0.34, 0.28), vec3(0.10, 0.24, 0.42), vUv.x);
      col += veil * ribbon * uAuroraMix * 0.16;
    }
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

// Layer 1: Continuous hybrid-depth room shell + physically coupled firelight bounce + contact AO shadows
const ROOM_SHELL_V2_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uFireGlow;
  uniform float uDeskLamp;
  varying vec2 vUv;
  varying vec2 vImgCoord;
  void main() {
    vec4 tex = texture2D(uMap, vUv);
    if (tex.a < 0.01) discard;
    vec3 col = tex.rgb;

    // 1. Physically grounded furniture contact AO pools on Persian rug & floor (prevents floating feel!)
    vec2 chairAoD = (vImgCoord - vec2(0.20, 0.90)) / vec2(0.16, 0.11);
    float chairAo = exp(-dot(chairAoD, chairAoD) * 1.65) * 0.24;

    vec2 treeAoD = (vImgCoord - vec2(0.515, 0.835)) / vec2(0.175, 0.065);
    float treeAo = exp(-dot(treeAoD, treeAoD) * 1.85) * 0.26;

    vec2 deskChairAoD = (vImgCoord - vec2(0.765, 0.895)) / vec2(0.09, 0.065);
    float deskChairAo = exp(-dot(deskChairAoD, deskChairAoD) * 2.1) * 0.20;

    col *= 1.0 - clamp(chairAo + treeAo + deskChairAo, 0.0, 0.34);

    // 2. Coupled real-video hearth firelight bounce onto stone pilasters, hearth step & nearby Persian carpet
    vec2 stoneDelta = (vImgCoord - vec2(0.275, 0.625)) / vec2(0.155, 0.215);
    float stoneGlow = exp(-dot(stoneDelta, stoneDelta) * 1.45);
    vec2 rugDelta = (vImgCoord - vec2(0.31, 0.815)) / vec2(0.21, 0.13);
    float rugGlow = exp(-dot(rugDelta, rugDelta) * 1.6);
    float bounce = clamp(stoneGlow * 0.85 + rugGlow * 0.52, 0.0, 1.15);
    col *= 1.0 + vec3(0.27, 0.125, 0.032) * bounce * uFireGlow;

    // 3. Localized desk lamp warm pool toggle
    vec2 lampDelta = (vImgCoord - vec2(0.84, 0.52)) / vec2(0.19, 0.24);
    float lampZone = exp(-dot(lampDelta, lampDelta) * 1.6);
    col *= mix(1.0 - 0.34 * lampZone, 1.0, uDeskLamp);

    gl_FragColor = vec4(col, tex.a);
    #include <colorspace_fragment>
  }
`;

// Layer 1b: Licensed CC BY 3.0 Real Hearth Fire VideoTexture composited cleanly inside V4 arched firebox
const VIDEO_FIRE_FRAG = /* glsl */ `
  uniform sampler2D uVideoTex;
  uniform float uIntensity;
  uniform float uTime;
  uniform float uVideoReady;
  varying vec2 vUv;

  void main() {
    if (uIntensity <= 0.01) discard;
    // Arched stone firebox aperture mask (matches exact V4 stone arch curve tightly)
    float archX = (vUv.x - 0.5) * 2.0;
    float archTop = 0.94 - 0.38 * archX * archX;
    float archMask = smoothstep(archTop, archTop - 0.16, vUv.y)
      * smoothstep(0.03, 0.18, vUv.x)
      * smoothstep(0.97, 0.84, vUv.x)
      * smoothstep(0.02, 0.11, vUv.y);

    // Slight gentle vertical stretch responsive to Ambience fire intensity slider
    vec2 fireUv = vec2(vUv.x, clamp((vUv.y - 0.02) / (0.86 + 0.18 * uIntensity), 0.0, 1.0));
    vec3 vidCol = texture2D(uVideoTex, fireUv).rgb * uVideoReady;

    // Warm breathing crimson-amber coal bed beneath the oak logs
    float ember = exp(-pow((vUv.y - 0.15) / 0.075, 2.0)) * smoothstep(0.88, 0.18, abs(archX));
    float emberPulse = 0.80 + 0.20 * sin(uTime * 2.1 + vUv.x * 7.5);
    vec3 coalGlow = vec3(0.72, 0.13, 0.012) * ember * emberPulse * (0.28 + 0.38 * uIntensity);

    // Combine authentic real-video flames (additive warmth!) with coal bed
    float energy = (0.48 + 0.82 * uIntensity);
    vec3 col = (vidCol * energy + coalGlow) * archMask;
    float luma = dot(col, vec3(0.299, 0.587, 0.114));
    if (luma < 0.004) discard;

    gl_FragColor = vec4(col, clamp(luma * 1.45, 0.0, 1.0));
    #include <colorspace_fragment>
  }
`;

// Layer 2 / Layer 3 / Layer 3b: Separated hybrid-depth layers + real-video firelight rim graze + optional micro focus softness
const LAYER_FG_V2_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec2 uTexelSize;
  uniform float uFireGlow;
  uniform vec2 uGrazeCenter;
  uniform vec2 uGrazeRadius;
  uniform float uGrazeStrength;
  uniform float uMicroBlur;
  varying vec2 vUv;
  varying vec2 vImgCoord;

  void main() {
    vec4 tex = texture2D(uMap, vUv);
    if (tex.a < 0.015) discard;
    vec3 col = tex.rgb;

    // Ultra-subtle optical near-field DoF ONLY when camera dollies deep past extreme foreground edge (uMicroBlur <= 0.35)
    if (uMicroBlur > 0.01) {
      vec2 off = uTexelSize * uMicroBlur * 1.25;
      vec4 s1 = texture2D(uMap, vUv + vec2(off.x, 0.0));
      vec4 s2 = texture2D(uMap, vUv - vec2(off.x, 0.0));
      vec4 s3 = texture2D(uMap, vUv + vec2(0.0, off.y));
      vec4 s4 = texture2D(uMap, vUv - vec2(0.0, off.y));
      float wSum = tex.a + (s1.a + s2.a + s3.a + s4.a) * 0.25;
      vec3 blurred = (tex.rgb * tex.a + (s1.rgb * s1.a + s2.rgb * s2.a + s3.rgb * s3.a + s4.rgb * s4.a) * 0.25) / max(0.001, wSum);
      col = mix(col, blurred, clamp(uMicroBlur, 0.0, 0.45));
    }

    // Real-time coupled hearth warm rim light on nearby leather armrest, knit blanket, teddy & lower spruce
    if (uGrazeStrength > 0.001) {
      vec2 d = (vImgCoord - uGrazeCenter) / uGrazeRadius;
      float w = exp(-dot(d, d) * 1.45);
      col *= 1.0 + vec3(0.26, 0.115, 0.028) * w * uFireGlow * uGrazeStrength;
    }

    gl_FragColor = vec4(col, tex.a);
    #include <colorspace_fragment>
  }
`;

// 3D Tree Fairy Lights & Depth-Anchored Candles
const FAIRY_LIGHTS_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute float aWeight;
  uniform float uTime;
  uniform float uTwinkle;
  uniform float uBrightness;
  uniform float uPixelRatio;
  varying float vAlpha;
  varying float vWarmth;
  void main() {
    float slowWave = sin(uTime * (0.95 + aWeight * 0.75) + aPhase) * 0.5 + 0.5;
    float microWave = sin(uTime * 2.1 + aPhase * 2.3) * 0.5 + 0.5;
    float twinkleMod = mix(1.0, 0.44 + 0.56 * (slowWave * 0.72 + microWave * 0.28), uTwinkle);
    vAlpha = clamp(twinkleMod * uBrightness * (0.45 + 0.55 * aWeight), 0.0, 1.25);
    vWarmth = aWeight;

    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPos;
    float distScale = 4.2 / max(0.8, -mvPos.z);
    gl_PointSize = clamp(aSize * distScale * uPixelRatio * (0.86 + 0.26 * twinkleMod), 2.0, 26.0);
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
    float halo = exp(-r * r * 3.1) * 0.42;
    vec3 warmGold = mix(vec3(1.0, 0.76, 0.36), vec3(1.0, 0.88, 0.58), vWarmth);
    vec3 col = mix(warmGold, vec3(1.0, 0.98, 0.88), core) * (core + halo) * vAlpha;
    gl_FragColor = vec4(col, (core + halo) * vAlpha);
    #include <colorspace_fragment>
  }
`;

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

const STEAM_FRAG = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  void main() {
    float sway = sin(vUv.y * 5.2 - uTime * 1.15) * 0.16 * vUv.y;
    float dx = abs((vUv.x - 0.5) - sway);
    float wisp1 = exp(-pow(dx / (0.14 + 0.18 * vUv.y), 2.0));
    float wisp2 = exp(-pow((dx - 0.09 * sin(vUv.y * 3.8 - uTime * 0.85)) / (0.12 + 0.16 * vUv.y), 2.0));
    float verticalEnv = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.28, vUv.y);
    float pulse = 0.65 + 0.35 * sin(vUv.y * 7.0 - uTime * 1.65);
    float alpha = (wisp1 * 0.55 + wisp2 * 0.45) * verticalEnv * pulse * 0.13;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(vec3(0.95, 0.88, 0.78), alpha);
    #include <colorspace_fragment>
  }
`;

interface VintageCabinSpatialV2SceneProps {
  photos: GalleryPhoto[];
  ambience: CabinAmbienceState;
  onAmbiencePatch?: (patch: Partial<CabinAmbienceState>) => void;
  viewPreset: CabinViewPreset;
  onSelectViewPreset?: (view: CabinViewPreset) => void;
  showHotspots?: boolean;
  isLite: boolean;
}

/**
 * Vintage Noel — Spatial V2 Hybrid-Depth Refined Engine (`?cabinEngine=spatial-v2`)
 *
 * Refines Spatial MVE without altering V4's approved warm editorial palette or layout:
 *  - Hybrid Depth Fusion: Depth Anything V2 Small (CPU fp32) + analytical architectural planes
 *  - AI-Guided Sub-Pixel Mattes + Photorealistic Empty-Room Local Background Inpainting
 *  - Legally Licensed Real Hearth Fire Video (`CC BY 3.0`) via Three.js `VideoTexture`
 *    layered physically behind V4's charred foreground oak logs & iron grate
 *  - Live video-luminance coupled hearth lighting, grounded furniture contact AO,
 *    quintic-eased cinematic Explore dolly paths, and restrained focus micro-softness
 */
export function VintageCabinSpatialV2Scene({
  ambience,
  viewPreset,
  isLite,
}: VintageCabinSpatialV2SceneProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);

  const ambienceRef = useRef(ambience);
  ambienceRef.current = ambience;
  const viewPresetRef = useRef(viewPreset);
  viewPresetRef.current = viewPreset;
  const isLiteRef = useRef(isLite);
  isLiteRef.current = isLite;

  useFireAmbienceAudio({
    enabled: ambience.fireAmbienceEnabled,
    volume: ambience.fireAmbienceVolume,
    fireIntensity: ambience.fireIntensity,
  });

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let disposed = false;
    let rafId = 0;
    let paused = document.hidden;
    let prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setClearColor(0x0b0806, 1);
    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    const getDpr = () =>
      Math.min(isLiteRef.current ? 1.25 : 2, Math.max(1, window.devicePixelRatio || 1));

    const scene = new THREE.Scene();
    const initW = Math.max(1, container.clientWidth || window.innerWidth);
    const initH = Math.max(1, container.clientHeight || window.innerHeight);
    const initPreset = SPATIAL_V2_PRESETS[viewPresetRef.current];
    const camera = new THREE.PerspectiveCamera(
      computeCoverFovDeg(initW / initH, initPreset.overscan),
      initW / initH,
      0.2,
      40
    );
    camera.position.set(...initPreset.pos);
    camera.lookAt(...initPreset.target);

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

    const texLoader = new THREE.TextureLoader();
    const loadTex = (url: string) =>
      new Promise<THREE.Texture>((resolve, reject) => {
        texLoader.load(
          url,
          (t) => resolve(track(configureColorTexture(t, maxAniso))),
          undefined,
          reject
        );
      });

    // Real CC BY 3.0 Hearth Fire <video> + VideoTexture + tiny 8x8 luminance meter for real firelight coupling
    const fireVideo = document.createElement('video');
    fireVideo.src = './scenes/vintage25d/spatial-v2/hearth_fire_loop.mp4';
    fireVideo.loop = true;
    fireVideo.muted = true;
    fireVideo.playsInline = true;
    fireVideo.crossOrigin = 'anonymous';
    fireVideo.preload = 'auto';
    let fireVideoReady = false;
    fireVideo.addEventListener('loadeddata', () => {
      fireVideoReady = true;
      if (!paused && !prefersReducedMotion) {
        fireVideo.play().catch(() => {});
      }
    });
    fireVideo.load();
    fireVideo.play().catch(() => {});

    const fireVideoTex = track(new THREE.VideoTexture(fireVideo));
    fireVideoTex.colorSpace = THREE.SRGBColorSpace;
    fireVideoTex.minFilter = THREE.LinearFilter;
    fireVideoTex.magFilter = THREE.LinearFilter;
    fireVideoTex.generateMipmaps = false;

    const meterCanvas = document.createElement('canvas');
    meterCanvas.width = 8;
    meterCanvas.height = 8;
    const meterCtx = meterCanvas.getContext('2d', { willReadFrequently: true });
    let lastMeterSample = 0;
    let videoLumaNorm = 0.78;

    // Cinematic quintic Hermite dolly trajectory state
    let activePreset: CabinViewPreset = viewPresetRef.current;
    let transProgress = 1.0;
    const TRANS_DURATION = 1.32;
    const basePosStart = new THREE.Vector3(...initPreset.pos);
    const basePosCur = new THREE.Vector3(...initPreset.pos);
    const basePosEnd = new THREE.Vector3(...initPreset.pos);
    const baseLookStart = new THREE.Vector3(...initPreset.target);
    const baseLookCur = new THREE.Vector3(...initPreset.target);
    const baseLookEnd = new THREE.Vector3(...initPreset.target);
    let overscanStart = initPreset.overscan;
    let overscanCur = initPreset.overscan;
    let overscanEnd = initPreset.overscan;
    let parallaxScaleCur = initPreset.parallaxScale;

    const pointerTarget = { nx: 0, ny: 0 };
    const pointerCurrent = { nx: 0, ny: 0 };
    let auroraMixCur = ambienceRef.current.windowBackdrop === 'aurora-night' ? 1 : 0;
    let deskLampCur = ambienceRef.current.deskLampOn ? 1 : 0;

    let outdoorMat: THREE.ShaderMaterial | null = null;
    let roomMat: THREE.ShaderMaterial | null = null;
    let fireMat: THREE.ShaderMaterial | null = null;
    let treeMat: THREE.ShaderMaterial | null = null;
    let chairMat: THREE.ShaderMaterial | null = null;
    let deskChairMat: THREE.ShaderMaterial | null = null;
    let fairyMat: THREE.ShaderMaterial | null = null;
    let candleMat: THREE.ShaderMaterial | null = null;
    let steamMat: THREE.ShaderMaterial | null = null;
    let snowMat: THREE.ShaderMaterial | null = null;
    let sparkMat: THREE.ShaderMaterial | null = null;

    // 3D Snow particles (Z-occluded strictly behind window mullions!)
    const SNOW_COUNT = isLiteRef.current ? 88 : 175;
    const snowPositions = new Float32Array(SNOW_COUNT * 3);
    const snowSizes = new Float32Array(SNOW_COUNT);
    const snowAlphas = new Float32Array(SNOW_COUNT);
    const snowVel = new Float32Array(SNOW_COUNT * 3);
    const snowPhase = new Float32Array(SNOW_COUNT);
    let snowPosAttr: THREE.BufferAttribute | null = null;

    // 3D Rising Hearth Sparks inside firebox arch
    const SPARK_COUNT = isLiteRef.current ? 8 : 18;
    const sparkPositions = new Float32Array(SPARK_COUNT * 3);
    const sparkSizes = new Float32Array(SPARK_COUNT);
    const sparkAlphas = new Float32Array(SPARK_COUNT);
    const sparkMeta = new Float32Array(SPARK_COUNT * 4);
    let sparkPosAttr: THREE.BufferAttribute | null = null;
    let sparkAlphaAttr: THREE.BufferAttribute | null = null;

    const resetSnowFlake = (i: number, randomY: boolean) => {
      const zDepth = 7.7 + Math.random() * 2.55;
      const imgX = 0.785 + Math.random() * 0.235;
      const imgY = randomY ? -0.02 + Math.random() * 0.62 : -0.04 - Math.random() * 0.08;
      const [wx, wy, wz] = projectImagePointTo3D(imgX, imgY, zDepth);
      snowPositions[i * 3] = wx;
      snowPositions[i * 3 + 1] = wy;
      snowPositions[i * 3 + 2] = wz;
      const nearFactor = (10.3 - zDepth) / 2.6;
      snowSizes[i] = 2.6 + nearFactor * 4.2 + Math.random() * 1.4;
      snowAlphas[i] = 0.30 + nearFactor * 0.46;
      snowVel[i * 3] = -0.14 - Math.random() * 0.14;
      snowVel[i * 3 + 1] = -(0.44 + nearFactor * 0.42 + Math.random() * 0.22);
      snowVel[i * 3 + 2] = 0;
      snowPhase[i] = Math.random() * Math.PI * 2;
    };

    const resetSpark = (i: number, randomAge: boolean) => {
      const imgX = 0.244 + Math.random() * 0.062;
      const imgY = 0.672 + Math.random() * 0.032;
      const [wx, wy, wz] = projectImagePointTo3D(imgX, imgY, DEPTH_FIREBOX_SPARKS);
      sparkPositions[i * 3] = wx;
      sparkPositions[i * 3 + 1] = wy;
      sparkPositions[i * 3 + 2] = wz;
      sparkSizes[i] = 2.2 + Math.random() * 2.4;
      const life = 1.15 + Math.random() * 1.35;
      sparkMeta[i * 4] = randomAge ? Math.random() * life : 0;
      sparkMeta[i * 4 + 1] = life;
      sparkMeta[i * 4 + 2] = wx;
      sparkMeta[i * 4 + 3] = (Math.random() - 0.5) * 0.14;
      sparkAlphas[i] = 0;
    };

    const buildScene = async () => {
      const manifest: SpatialV2Manifest = await fetch(
        './scenes/vintage25d/spatial-v2/spatial_v2_manifest.json'
      )
        .then((r) => (r.ok ? r.json() : DEFAULT_V2_MANIFEST))
        .catch(() => DEFAULT_V2_MANIFEST);

      const [
        moonTex,
        auroraTex,
        roomTex,
        logsTex,
        treeTex,
        chairTex,
        deskChairTex,
        roomDepth,
        treeDepth,
        chairDepth,
        deskChairDepth,
      ] = await Promise.all([
        loadTex('./scenes/vintage25d/outdoor_moonlit_vista.webp'),
        loadTex('./scenes/vintage25d/outdoor_aurora_vista.webp'),
        loadTex('./scenes/vintage25d/spatial-v2/spatial_v2_room_bg.webp'),
        loadTex('./scenes/vintage25d/spatial-v2/spatial_v2_firebox_logs.webp'),
        loadTex('./scenes/vintage25d/spatial-v2/spatial_v2_tree_fg.webp'),
        loadTex('./scenes/vintage25d/spatial-v2/spatial_v2_chair_fg.webp'),
        loadTex('./scenes/vintage25d/spatial-v2/spatial_v2_deskchair_fg.webp'),
        loadDepthSampler('./scenes/vintage25d/spatial-v2/spatial_v2_room_depth.png'),
        loadDepthSampler('./scenes/vintage25d/spatial-v2/spatial_v2_tree_depth.png'),
        loadDepthSampler('./scenes/vintage25d/spatial-v2/spatial_v2_chair_depth.png'),
        loadDepthSampler('./scenes/vintage25d/spatial-v2/spatial_v2_deskchair_depth.png'),
      ]);

      if (disposed) return;

      // Layer 0 (-10.6m): Deep Outdoor Winter Vista
      const outdoorGeo = track(
        buildProjectedDepthGeometry({
          rect: [0.74, -0.05, 1.07, 0.62],
          segX: 8,
          segY: 8,
          farZ: DEPTH_OUTDOOR,
          nearZ: DEPTH_OUTDOOR,
          sampleDepth: () => 0.5,
        })
      );
      outdoorMat = track(
        new THREE.ShaderMaterial({
          vertexShader: COMMON_PROJ_VERT,
          fragmentShader: OUTDOOR_FRAG,
          uniforms: {
            uMoonTex: { value: moonTex },
            uAuroraTex: { value: auroraTex },
            uAuroraMix: { value: auroraMixCur },
            uTime: { value: 0 },
          },
          depthWrite: false,
        })
      );
      const outdoorMesh = new THREE.Mesh(outdoorGeo, outdoorMat);
      outdoorMesh.renderOrder = 0;
      scene.add(outdoorMesh);

      // Layer 0b: 3D Falling Winter Snow strictly behind window mullions
      for (let i = 0; i < SNOW_COUNT; i++) resetSnowFlake(i, true);
      const snowGeo = track(new THREE.BufferGeometry());
      snowPosAttr = new THREE.BufferAttribute(snowPositions, 3);
      snowGeo.setAttribute('position', snowPosAttr);
      snowGeo.setAttribute('aSize', new THREE.BufferAttribute(snowSizes, 1));
      snowGeo.setAttribute('aAlpha', new THREE.BufferAttribute(snowAlphas, 1));
      snowMat = track(
        new THREE.ShaderMaterial({
          vertexShader: SOFT_PARTICLE_VERT,
          fragmentShader: SOFT_PARTICLE_FRAG,
          uniforms: {
            uPixelRatio: { value: getDpr() },
            uScaleRef: { value: 8.8 },
            uColor: { value: new THREE.Color(0.84, 0.91, 1.0) },
            uOpacity: { value: ambienceRef.current.snowIntensity / 100 },
          },
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      const snowPoints = new THREE.Points(snowGeo, snowMat);
      snowPoints.renderOrder = 1;
      scene.add(snowPoints);

      // Layer 1 (-6.55m .. -2.38m): Continuous Hybrid-Depth Room Shell + AI Inpainted Empty Room
      const roomGeo = track(
        buildProjectedDepthGeometry({
          rect: [0, 0, 1, 1],
          segX: isLiteRef.current ? 76 : 136,
          segY: isLiteRef.current ? 44 : 76,
          farZ: DEPTH_ROOM_FAR,
          nearZ: DEPTH_ROOM_NEAR,
          sampleDepth: roomDepth.sample,
          bleed: { left: 0.05, right: 0.05, top: 0.04, bottom: 0.05 },
        })
      );
      roomMat = track(
        new THREE.ShaderMaterial({
          vertexShader: COMMON_PROJ_VERT,
          fragmentShader: ROOM_SHELL_V2_FRAG,
          uniforms: {
            uMap: { value: roomTex },
            uFireGlow: { value: 0.6 },
            uDeskLamp: { value: deskLampCur },
          },
          transparent: true,
          depthWrite: true,
        })
      );
      const roomMesh = new THREE.Mesh(roomGeo, roomMat);
      roomMesh.renderOrder = 2;
      scene.add(roomMesh);

      // Layer 1b: Licensed CC BY 3.0 Real Hearth Fire VideoTexture conformed strictly inside recessed firebox cavity
      // (sits 0.05m in front of recessed firebox brick wall & strictly behind surrounding -5.71m stone pilasters!)
      const fbRect: [number, number, number, number] = [0.220, 0.520, 0.320, 0.728];
      const fireGeo = track(
        buildProjectedDepthGeometry({
          rect: fbRect,
          segX: 12,
          segY: 16,
          farZ: DEPTH_ROOM_FAR - 0.06,
          nearZ: DEPTH_ROOM_NEAR - 0.06,
          sampleDepth: (u, v) =>
            roomDepth.sample(
              fbRect[0] + u * (fbRect[2] - fbRect[0]),
              fbRect[1] + v * (fbRect[3] - fbRect[1])
            ),
        })
      );
      fireMat = track(
        new THREE.ShaderMaterial({
          vertexShader: COMMON_PROJ_VERT,
          fragmentShader: VIDEO_FIRE_FRAG,
          uniforms: {
            uVideoTex: { value: fireVideoTex },
            uIntensity: { value: ambienceRef.current.fireIntensity / 100 },
            uTime: { value: 0 },
            uVideoReady: { value: fireVideoReady ? 1 : 0 },
          },
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      const fireMesh = new THREE.Mesh(fireGeo, fireMat);
      fireMesh.renderOrder = 3;
      scene.add(fireMesh);

      // Layer 1c: V4 Foreground Charred Oak Logs & Iron Grate Occlusion Strip (0.04m in front of fire plane!)
      const logRect: [number, number, number, number] = [0.214, 0.514, 0.326, 0.734];
      const logsGeo = track(
        buildProjectedDepthGeometry({
          rect: logRect,
          segX: 10,
          segY: 12,
          farZ: DEPTH_ROOM_FAR - 0.10,
          nearZ: DEPTH_ROOM_NEAR - 0.10,
          sampleDepth: (u, v) =>
            roomDepth.sample(
              logRect[0] + u * (logRect[2] - logRect[0]),
              logRect[1] + v * (logRect[3] - logRect[1])
            ),
        })
      );
      const logsMat = track(
        new THREE.MeshBasicMaterial({
          map: logsTex,
          transparent: true,
          depthWrite: false,
        })
      );
      const logsMesh = new THREE.Mesh(logsGeo, logsMat);
      logsMesh.renderOrder = 4;
      scene.add(logsMesh);

      // 3D Rising Hearth Sparks
      for (let i = 0; i < SPARK_COUNT; i++) resetSpark(i, true);
      const sparkGeo = track(new THREE.BufferGeometry());
      sparkPosAttr = new THREE.BufferAttribute(sparkPositions, 3);
      sparkAlphaAttr = new THREE.BufferAttribute(sparkAlphas, 1);
      sparkGeo.setAttribute('position', sparkPosAttr);
      sparkGeo.setAttribute('aSize', new THREE.BufferAttribute(sparkSizes, 1));
      sparkGeo.setAttribute('aAlpha', sparkAlphaAttr);
      sparkMat = track(
        new THREE.ShaderMaterial({
          vertexShader: SOFT_PARTICLE_VERT,
          fragmentShader: SOFT_PARTICLE_FRAG,
          uniforms: {
            uPixelRatio: { value: getDpr() },
            uScaleRef: { value: 4.8 },
            uColor: { value: new THREE.Color(1.0, 0.64, 0.2) },
            uOpacity: { value: ambienceRef.current.fireIntensity / 100 },
          },
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      const sparkPoints = new THREE.Points(sparkGeo, sparkMat);
      sparkPoints.renderOrder = 4;
      scene.add(sparkPoints);

      // Layer 2 (-4.72m .. -3.34m): Hybrid AI-Sculpted Christmas Tree + Teddy Bear + Gifts
      const treeRect = manifest.layerRects.tree;
      const treeGeo = track(
        buildProjectedDepthGeometry({
          rect: treeRect,
          segX: isLiteRef.current ? 52 : 84,
          segY: isLiteRef.current ? 64 : 112,
          farZ: DEPTH_TREE_FAR,
          nearZ: DEPTH_TREE_NEAR,
          sampleDepth: treeDepth.sample,
        })
      );
      treeMat = track(
        new THREE.ShaderMaterial({
          vertexShader: COMMON_PROJ_VERT,
          fragmentShader: LAYER_FG_V2_FRAG,
          uniforms: {
            uMap: { value: treeTex },
            uTexelSize: {
              value: new THREE.Vector2(
                1 / Math.max(1, treeTex.image?.width || 700),
                1 / Math.max(1, treeTex.image?.height || 960)
              ),
            },
            uFireGlow: { value: 0.6 },
            uGrazeCenter: { value: new THREE.Vector2(0.375, 0.73) },
            uGrazeRadius: { value: new THREE.Vector2(0.165, 0.24) },
            uGrazeStrength: { value: 0.64 },
            uMicroBlur: { value: 0 },
          },
          transparent: true,
          depthWrite: true,
        })
      );
      const treeMesh = new THREE.Mesh(treeGeo, treeMat);
      treeMesh.renderOrder = 5;
      scene.add(treeMesh);

      // 118 Authentic V4 Fairy Lights projected onto exact hybrid 3D tree surface!
      const [tx0, ty0, tx1, ty1] = treeRect;
      const tw = Math.max(1e-5, tx1 - tx0);
      const th = Math.max(1e-5, ty1 - ty0);
      const bulbCount = V4_TREE_BULBS_DESKTOP.length;
      const bulbPos = new Float32Array(bulbCount * 3);
      const bulbSize = new Float32Array(bulbCount);
      const bulbPhase = new Float32Array(bulbCount);
      const bulbWeight = new Float32Array(bulbCount);
      for (let i = 0; i < bulbCount; i++) {
        const b = V4_TREE_BULBS_DESKTOP[i];
        const u = Math.max(0, Math.min(1, (b.x - tx0) / tw));
        const v = Math.max(0, Math.min(1, (b.y - ty0) / th));
        const dNorm = treeDepth.sample(u, v);
        const depthMeters = THREE.MathUtils.lerp(DEPTH_TREE_FAR, DEPTH_TREE_NEAR, dNorm) - 0.028;
        const [wx, wy, wz] = projectImagePointTo3D(b.x, b.y, depthMeters);
        bulbPos[i * 3] = wx;
        bulbPos[i * 3 + 1] = wy;
        bulbPos[i * 3 + 2] = wz;
        bulbSize[i] = 8.4 + b.r * 1620;
        bulbPhase[i] = i * 2.39996 + b.x * 13.7;
        bulbWeight[i] = b.w;
      }
      const fairyGeo = track(new THREE.BufferGeometry());
      fairyGeo.setAttribute('position', new THREE.BufferAttribute(bulbPos, 3));
      fairyGeo.setAttribute('aSize', new THREE.BufferAttribute(bulbSize, 1));
      fairyGeo.setAttribute('aPhase', new THREE.BufferAttribute(bulbPhase, 1));
      fairyGeo.setAttribute('aWeight', new THREE.BufferAttribute(bulbWeight, 1));
      fairyMat = track(
        new THREE.ShaderMaterial({
          vertexShader: FAIRY_LIGHTS_VERT,
          fragmentShader: FAIRY_LIGHTS_FRAG,
          uniforms: {
            uTime: { value: 0 },
            uTwinkle: { value: ambienceRef.current.treeLightsMode === 'twinkle' ? 1 : 0 },
            uBrightness: { value: (ambienceRef.current.treeLightBrightness / 100) * 0.78 },
            uPixelRatio: { value: getDpr() },
          },
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      const fairyPoints = new THREE.Points(fairyGeo, fairyMat);
      fairyPoints.renderOrder = 6;
      scene.add(fairyPoints);

      // Layer 3b (-3.26m .. -2.74m): Hybrid AI-Sculpted Right Wooden Desk Chair & Plaid Throw
      const deskChairGeo = track(
        buildProjectedDepthGeometry({
          rect: manifest.layerRects.deskChair,
          segX: 28,
          segY: 36,
          farZ: DEPTH_DESKCHAIR_FAR,
          nearZ: DEPTH_DESKCHAIR_NEAR,
          sampleDepth: deskChairDepth.sample,
        })
      );
      deskChairMat = track(
        new THREE.ShaderMaterial({
          vertexShader: COMMON_PROJ_VERT,
          fragmentShader: LAYER_FG_V2_FRAG,
          uniforms: {
            uMap: { value: deskChairTex },
            uTexelSize: {
              value: new THREE.Vector2(
                1 / Math.max(1, deskChairTex.image?.width || 400),
                1 / Math.max(1, deskChairTex.image?.height || 480)
              ),
            },
            uFireGlow: { value: 0 },
            uGrazeCenter: { value: new THREE.Vector2(0.75, 0.75) },
            uGrazeRadius: { value: new THREE.Vector2(0.2, 0.2) },
            uGrazeStrength: { value: 0 },
            uMicroBlur: { value: 0 },
          },
          transparent: true,
          depthWrite: true,
        })
      );
      const deskChairMesh = new THREE.Mesh(deskChairGeo, deskChairMat);
      deskChairMesh.renderOrder = 7;
      scene.add(deskChairMesh);

      // Layer 3 (-3.14m .. -1.94m): Hybrid AI-Sculpted Foreground Armchair, Blanket, Side Table & Hot Cocoa
      const chairRect = manifest.layerRects.chair;
      const chairGeo = track(
        buildProjectedDepthGeometry({
          rect: chairRect,
          segX: isLiteRef.current ? 44 : 76,
          segY: isLiteRef.current ? 44 : 76,
          farZ: DEPTH_CHAIR_FAR,
          nearZ: DEPTH_CHAIR_NEAR,
          sampleDepth: chairDepth.sample,
          bleed: { left: 0.06, bottom: 0.06 },
        })
      );
      chairMat = track(
        new THREE.ShaderMaterial({
          vertexShader: COMMON_PROJ_VERT,
          fragmentShader: LAYER_FG_V2_FRAG,
          uniforms: {
            uMap: { value: chairTex },
            uTexelSize: {
              value: new THREE.Vector2(
                1 / Math.max(1, chairTex.image?.width || 620),
                1 / Math.max(1, chairTex.image?.height || 660)
              ),
            },
            uFireGlow: { value: 0.6 },
            uGrazeCenter: { value: new THREE.Vector2(0.255, 0.675) },
            uGrazeRadius: { value: new THREE.Vector2(0.115, 0.22) },
            uGrazeStrength: { value: 0.92 },
            uMicroBlur: { value: 0 },
          },
          transparent: true,
          depthWrite: true,
        })
      );
      const chairMesh = new THREE.Mesh(chairGeo, chairMat);
      chairMesh.renderOrder = 8;
      scene.add(chairMesh);

      // 4 Depth-Anchored V4 Candles (side-table votive @ -1.97m, 3 bookcase candles @ -6.20m)
      const cCount = V4_CANDLES_DESKTOP.length;
      const cPos = new Float32Array(cCount * 3);
      const cSize = new Float32Array(cCount);
      const cPhase = new Float32Array(cCount);
      const cWeight = new Float32Array(cCount);
      for (let i = 0; i < cCount; i++) {
        const c = V4_CANDLES_DESKTOP[i];
        const isVotive = c.id === 'side-table-votive';
        const zDepth = isVotive ? DEPTH_CHAIR_NEAR + 0.02 : DEPTH_ROOM_FAR - 0.35;
        const [wx, wy, wz] = projectImagePointTo3D(c.x, c.y, zDepth);
        cPos[i * 3] = wx;
        cPos[i * 3 + 1] = wy;
        cPos[i * 3 + 2] = wz;
        cSize[i] = isVotive ? 18 : 14;
        cPhase[i] = i * 3.1 + 0.4;
        cWeight[i] = 0.85;
      }
      const candleGeo = track(new THREE.BufferGeometry());
      candleGeo.setAttribute('position', new THREE.BufferAttribute(cPos, 3));
      candleGeo.setAttribute('aSize', new THREE.BufferAttribute(cSize, 1));
      candleGeo.setAttribute('aPhase', new THREE.BufferAttribute(cPhase, 1));
      candleGeo.setAttribute('aWeight', new THREE.BufferAttribute(cWeight, 1));
      candleMat = track(
        new THREE.ShaderMaterial({
          vertexShader: FAIRY_LIGHTS_VERT,
          fragmentShader: FAIRY_LIGHTS_FRAG,
          uniforms: {
            uTime: { value: 0 },
            uTwinkle: { value: 0.42 },
            uBrightness: { value: 0.75 },
            uPixelRatio: { value: getDpr() },
          },
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      const candlePoints = new THREE.Points(candleGeo, candleMat);
      candlePoints.renderOrder = 9;
      scene.add(candlePoints);

      // Subtle rising hot-cocoa steam ribbon locked to closest cocoa mug depth (-1.96m)
      const steamGeo = track(
        buildProjectedDepthGeometry({
          rect: [
            V4_COCOA_STEAM_ORIGIN_DESKTOP.x - 0.022,
            V4_COCOA_STEAM_ORIGIN_DESKTOP.y - 0.095,
            V4_COCOA_STEAM_ORIGIN_DESKTOP.x + 0.022,
            V4_COCOA_STEAM_ORIGIN_DESKTOP.y + 0.005,
          ],
          segX: 4,
          segY: 8,
          farZ: DEPTH_CHAIR_NEAR + 0.02,
          nearZ: DEPTH_CHAIR_NEAR + 0.02,
          sampleDepth: () => 0.5,
        })
      );
      steamMat = track(
        new THREE.ShaderMaterial({
          vertexShader: COMMON_PROJ_VERT,
          fragmentShader: STEAM_FRAG,
          uniforms: { uTime: { value: 0 } },
          transparent: true,
          depthWrite: false,
        })
      );
      const steamMesh = new THREE.Mesh(steamGeo, steamMat);
      steamMesh.renderOrder = 9;
      scene.add(steamMesh);

      setReady(true);
    };

    buildScene().catch((err) => {
      console.error('[VintageCabinSpatialV2Scene] Failed to initialize Spatial V2:', err);
    });

    const onResize = () => {
      if (!container || disposed) return;
      const w = Math.max(1, container.clientWidth || window.innerWidth);
      const h = Math.max(1, container.clientHeight || window.innerHeight);
      const dpr = getDpr();
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.fov = computeCoverFovDeg(camera.aspect, overscanCur);
      camera.updateProjectionMatrix();
      if (fairyMat) fairyMat.uniforms.uPixelRatio.value = dpr;
      if (candleMat) candleMat.uniforms.uPixelRatio.value = dpr;
      if (snowMat) snowMat.uniforms.uPixelRatio.value = dpr;
      if (sparkMat) sparkMat.uniforms.uPixelRatio.value = dpr;
    };

    const ensureVideoPlay = () => {
      if (!paused && !prefersReducedMotion && fireVideo.paused) {
        fireVideo.play().catch(() => {});
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      ensureVideoPlay();
      if (e.pointerType === 'touch') return;
      const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
      pointerTarget.nx = Math.max(-1, Math.min(1, nx));
      pointerTarget.ny = Math.max(-1, Math.min(1, ny));
    };

    const onPointerLeave = () => {
      pointerTarget.nx = 0;
      pointerTarget.ny = 0;
    };

    const onVisibility = () => {
      paused = document.hidden;
      if (paused) {
        fireVideo.pause();
      } else if (!prefersReducedMotion) {
        fireVideo.play().catch(() => {});
      }
    };

    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const onReducedMotion = (ev: MediaQueryListEvent) => {
      prefersReducedMotion = ev.matches;
      if (prefersReducedMotion) fireVideo.pause();
      else if (!paused) fireVideo.play().catch(() => {});
    };
    mq?.addEventListener('change', onReducedMotion);

    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', ensureVideoPlay, { passive: true });
    window.addEventListener('pointerleave', onPointerLeave, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);

    let lastTime = performance.now();
    let elapsed = 0;
    let fpsFrames = 0;
    let fpsLast = performance.now();
    let currentFps = 60;
    let avgFrameMs = 16.6;

    const debugHandle = {
      version: 'spatial-v2',
      getReady: () => !disposed && roomMat !== null && fireVideoReady,
      getFps: () => currentFps,
      getFrameTimeMs: () => Number(avgFrameMs.toFixed(2)),
      getVideoState: () => ({
        ready: fireVideoReady,
        playing: !fireVideo.paused && fireVideo.readyState >= 2,
        currentTime: Number((fireVideo.currentTime || 0).toFixed(2)),
      }),
      getCamera: () => ({
        x: Number(camera.position.x.toFixed(3)),
        y: Number(camera.position.y.toFixed(3)),
        z: Number(camera.position.z.toFixed(3)),
        fov: Number(camera.fov.toFixed(2)),
      }),
      setPointerNormalized: (nx: number, ny: number) => {
        pointerTarget.nx = Math.max(-1, Math.min(1, nx));
        pointerTarget.ny = Math.max(-1, Math.min(1, ny));
      },
    };
    (window as unknown as Record<string, unknown>).__vintageSpatialV2Debug = debugHandle;
    (window as unknown as Record<string, unknown>).__vintageSpatialDebug = debugHandle;

    const tick = (now: number) => {
      rafId = window.requestAnimationFrame(tick);
      if (paused || disposed) {
        lastTime = now;
        return;
      }

      const rawDtMs = now - lastTime;
      const dt = Math.min(0.05, Math.max(0.001, rawDtMs / 1000));
      lastTime = now;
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

      const amb = ambienceRef.current;
      const nextPresetId = viewPresetRef.current;

      // Launch smooth quintic Hermite dolly trajectory whenever Explore view preset changes
      if (nextPresetId !== activePreset) {
        activePreset = nextPresetId;
        const p = SPATIAL_V2_PRESETS[activePreset];
        basePosStart.copy(basePosCur);
        baseLookStart.copy(baseLookCur);
        overscanStart = overscanCur;
        basePosEnd.set(...p.pos);
        baseLookEnd.set(...p.target);
        overscanEnd = p.overscan;
        transProgress = prefersReducedMotion ? 1.0 : 0.0;
      }

      if (transProgress < 1.0) {
        transProgress = Math.min(1.0, transProgress + dt / TRANS_DURATION);
        const e = easeInOutQuint(transProgress);
        basePosCur.lerpVectors(basePosStart, basePosEnd, e);
        // Gentle subtle forward cinema arc along the dolly track
        const arc = Math.sin(e * Math.PI) * 0.04;
        basePosCur.y += arc * 0.35;
        baseLookCur.lerpVectors(baseLookStart, baseLookEnd, e);
        overscanCur = THREE.MathUtils.lerp(overscanStart, overscanEnd, e);
      } else {
        basePosCur.copy(basePosEnd);
        baseLookCur.copy(baseLookEnd);
        overscanCur = overscanEnd;
      }

      const targetParallaxScale = SPATIAL_V2_PRESETS[activePreset].parallaxScale;
      parallaxScaleCur += (targetParallaxScale - parallaxScaleCur) * Math.min(1, dt * 4.5);

      const allowMotion = amb.parallaxEnabled && !prefersReducedMotion;
      const ptrDamp = 1 - Math.exp(-dt * 4.6);
      const tgtNx = allowMotion ? pointerTarget.nx : 0;
      const tgtNy = allowMotion ? pointerTarget.ny : 0;
      pointerCurrent.nx += (tgtNx - pointerCurrent.nx) * ptrDamp;
      pointerCurrent.ny += (tgtNy - pointerCurrent.ny) * ptrDamp;

      // Restrained natural handheld presence + clamped pointer orbit
      const breathX = allowMotion ? Math.sin(elapsed * 0.42) * 0.018 : 0;
      const breathY = allowMotion ? Math.cos(elapsed * 0.31) * 0.009 : 0;
      const orbitX = (pointerCurrent.nx * 0.245 + breathX) * parallaxScaleCur;
      const orbitY = (-pointerCurrent.ny * 0.095 + breathY) * parallaxScaleCur;

      camera.position.set(basePosCur.x + orbitX, basePosCur.y + orbitY, basePosCur.z);
      camera.lookAt(
        baseLookCur.x + orbitX * 0.14,
        baseLookCur.y + orbitY * 0.14,
        baseLookCur.z
      );

      const nextFov = computeCoverFovDeg(camera.aspect, overscanCur);
      if (Math.abs(nextFov - camera.fov) > 0.01) {
        camera.fov = nextFov;
        camera.updateProjectionMatrix();
      }

      // Measure real live luminance from playing CC BY 3.0 hearth fire video (~12 Hz, <0.05ms)
      if (meterCtx && fireVideoReady && !fireVideo.paused && now - lastMeterSample > 85) {
        lastMeterSample = now;
        try {
          meterCtx.drawImage(fireVideo, 0, 0, 8, 8);
          const pixels = meterCtx.getImageData(0, 0, 8, 8).data;
          let sum = 0;
          for (let i = 0; i < pixels.length; i += 4) {
            sum += pixels[i] * 0.5 + pixels[i + 1] * 0.5;
          }
          const avg = sum / (64 * 255);
          const norm = Math.max(0.55, Math.min(1.25, 0.52 + avg * 2.15));
          videoLumaNorm += (norm - videoLumaNorm) * 0.38;
        } catch {
          // Ignore canvas readback fallback
        }
      }

      const targetAurora = amb.windowBackdrop === 'aurora-night' ? 1 : 0;
      auroraMixCur += (targetAurora - auroraMixCur) * Math.min(1, dt * 2.5);
      const targetLamp = amb.deskLampOn ? 1 : 0;
      deskLampCur += (targetLamp - deskLampCur) * Math.min(1, dt * 4.5);

      const fireNorm = amb.fireIntensity / 100;
      const fireFlicker =
        fireNorm *
        videoLumaNorm *
        (0.92 + 0.06 * Math.sin(elapsed * 5.2) + 0.03 * Math.cos(elapsed * 9.7));

      // Ultra-restrained optical DoF evaluation: ZERO blur at Overview; micro-softness ONLY on near-field
      // armchair edge when camera physically dollies past it toward the distant Tree or Fireplace!
      const dollyForward = Math.max(0, -camera.position.z / 1.44); // 0 at overview -> 1 at dolly
      const chairMicroBlur = activePreset === 'fireplace' ? dollyForward * 0.22 : dollyForward * 0.30;
      const deskChairMicroBlur = activePreset === 'memories' ? dollyForward * 0.16 : 0.0;

      if (outdoorMat) {
        outdoorMat.uniforms.uAuroraMix.value = auroraMixCur;
        outdoorMat.uniforms.uTime.value = elapsed;
      }
      if (roomMat) {
        roomMat.uniforms.uFireGlow.value = fireFlicker;
        roomMat.uniforms.uDeskLamp.value = deskLampCur;
      }
      if (fireMat) {
        fireMat.uniforms.uTime.value = elapsed;
        fireMat.uniforms.uIntensity.value = fireNorm;
        fireMat.uniforms.uVideoReady.value = fireVideoReady ? 1 : 0;
      }
      if (treeMat) {
        treeMat.uniforms.uFireGlow.value = fireFlicker;
        treeMat.uniforms.uMicroBlur.value = 0; // Always razor sharp!
      }
      if (chairMat) {
        chairMat.uniforms.uFireGlow.value = fireFlicker;
        chairMat.uniforms.uMicroBlur.value = chairMicroBlur;
      }
      if (deskChairMat) {
        deskChairMat.uniforms.uMicroBlur.value = deskChairMicroBlur;
      }
      if (fairyMat) {
        fairyMat.uniforms.uTime.value = elapsed;
        fairyMat.uniforms.uTwinkle.value =
          amb.treeLightsMode === 'twinkle' && !prefersReducedMotion ? 1 : 0;
        fairyMat.uniforms.uBrightness.value = (amb.treeLightBrightness / 100) * 0.78;
      }
      if (candleMat) {
        candleMat.uniforms.uTime.value = elapsed;
        candleMat.uniforms.uTwinkle.value = prefersReducedMotion ? 0 : 0.42;
      }
      if (steamMat) {
        steamMat.uniforms.uTime.value = elapsed;
      }

      // Advance 3D outdoor falling snow
      const snowNorm = amb.snowIntensity / 100;
      if (snowMat && snowPosAttr) {
        snowMat.uniforms.uOpacity.value = snowNorm * 0.92;
        if (snowNorm > 0.01 && !prefersReducedMotion) {
          const speedScale = 0.55 + snowNorm * 0.95;
          for (let i = 0; i < SNOW_COUNT; i++) {
            const idx = i * 3;
            snowPositions[idx] +=
              (snowVel[idx] + Math.sin(elapsed * 1.15 + snowPhase[i]) * 0.12) * dt * speedScale;
            snowPositions[idx + 1] += snowVel[idx + 1] * dt * speedScale;
            if (snowPositions[idx + 1] < -0.95) {
              resetSnowFlake(i, false);
            }
          }
          snowPosAttr.needsUpdate = true;
        }
      }

      // Advance 3D rising hearth sparks
      if (sparkMat && sparkPosAttr && sparkAlphaAttr) {
        sparkMat.uniforms.uOpacity.value = fireNorm;
        if (fireNorm > 0.02 && !prefersReducedMotion) {
          for (let i = 0; i < SPARK_COUNT; i++) {
            const m = i * 4;
            sparkMeta[m] += dt;
            const age = sparkMeta[m];
            const life = sparkMeta[m + 1];
            if (age >= life) {
              resetSpark(i, false);
              continue;
            }
            const t = age / life;
            const idx = i * 3;
            sparkPositions[idx] =
              sparkMeta[m + 2] + Math.sin(age * 4.5 + i) * 0.028 + sparkMeta[m + 3] * t;
            sparkPositions[idx + 1] += (0.28 + 0.24 * fireNorm) * dt;
            sparkAlphas[i] = Math.sin(t * Math.PI) * (0.42 + 0.52 * fireNorm);
          }
          sparkPosAttr.needsUpdate = true;
          sparkAlphaAttr.needsUpdate = true;
        }
      }

      renderer.render(scene, camera);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      fireVideo.pause();
      fireVideo.removeAttribute('src');
      fireVideo.load();
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', ensureVideoPlay);
      window.removeEventListener('pointerleave', onPointerLeave);
      document.removeEventListener('visibilitychange', onVisibility);
      mq?.removeEventListener('change', onReducedMotion);
      delete (window as unknown as Record<string, unknown>).__vintageSpatialV2Debug;
      delete (window as unknown as Record<string, unknown>).__vintageSpatialDebug;
      for (const item of disposables) {
        item.dispose();
      }
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={mountRef}
      className="relative w-full h-full overflow-hidden bg-[#0b0806] select-none"
      data-cabin-engine="spatial-v2"
      data-spatial-ready={ready ? 'true' : 'false'}
    >
      {!ready && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center font-editorial italic text-base tracking-[0.18em] text-[#f4ebdc]/70 animate-pulse">
          Calibrating Spatial V2 Hybrid Room...
        </div>
      )}
    </div>
  );
}
